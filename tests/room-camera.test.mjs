import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import layout, { world } from './layout.mjs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { dequantize } from './dequantize.mjs';
const require = createRequire(import.meta.url);

// The shipped Dune GLB (geometry only; Meshopt-compressed, quantized).
// The shipped Poly Haven lounge props, geometry only: Node cannot decode
// their WebP textures, so images and texture references are dropped.
async function texturelessModel(file) {
    const bytes = fs.readFileSync(
        new URL(`../static/models/${file}`, import.meta.url),
    );
    const length = bytes.readUInt32LE(12);
    const json = JSON.parse(bytes.subarray(20, 20 + length));
    json.buffers[0].uri = `data:application/octet-stream;base64,${bytes.subarray(28 + length).toString('base64')}`;
    for (const key of ['images', 'textures', 'samplers']) delete json[key];
    // Node cannot decode the WebP textures; keep the geometry extensions.
    const geometry = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
    for (const key of ['extensionsUsed', 'extensionsRequired'])
        if (json[key])
            json[key] = json[key].filter((e) => geometry.includes(e));
    for (const m of json.materials ?? []) {
        delete m.extensions;
        delete m.normalTexture;
        delete m.occlusionTexture;
        delete m.emissiveTexture;
        if (m.pbrMetallicRoughness) {
            delete m.pbrMetallicRoughness.baseColorTexture;
            delete m.pbrMetallicRoughness.metallicRoughnessTexture;
        }
    }
    globalThis.ProgressEvent ??= class extends Event {};
    const gltf = await new Promise((resolve, reject) =>
        new GLTFLoader()
            .setMeshoptDecoder(MeshoptDecoder)
            .parse(JSON.stringify(json), '', resolve, reject),
    );
    // As Resources does on load (the models ship quantized).
    dequantize(gltf.scene);
    return gltf;
}

async function duneModel() {
    const bytes = fs.readFileSync(
        new URL('../static/models/Dune/dune-sofa.glb', import.meta.url),
    );
    const length = bytes.readUInt32LE(12);
    const json = JSON.parse(bytes.subarray(20, 20 + length));
    json.buffers[0].uri = `data:application/octet-stream;base64,${bytes.subarray(28 + length).toString('base64')}`;
    globalThis.ProgressEvent ??= class extends Event {};
    const gltf = await new Promise((resolve, reject) =>
        new GLTFLoader()
            .setMeshoptDecoder(MeshoptDecoder)
            .parse(JSON.stringify(json), '', resolve, reject),
    );
    dequantize(gltf.scene);
    return gltf;
}

test('idle camera follows the original automatic sweep and respects reduced motion', () => {
    globalThis.document = { hidden: false };
    const app = { time: { elapsed: 0 }, reducedMotion: { matches: false } };
    const compiled = require('typescript').transpileModule(
        fs.readFileSync(
            new URL(
                '../src/Application/Camera/CameraKeyframes.ts',
                import.meta.url,
            ),
            'utf8',
        ),
        {
            compilerOptions: {
                module: require('typescript').ModuleKind.CommonJS,
            },
        },
    ).outputText;
    const exports = {};
    new Function('require', 'exports', compiled)(
        (name) =>
            name === 'three'
                ? THREE
                : {
                      default: class {
                          constructor() {
                              return app;
                          }
                      },
                  },
        exports,
    );
    const idle = new exports.IdleKeyframe();
    const origin = idle.origin.clone();
    // Recorded positions from the camera path before V12's subtle-yaw change.
    for (const [time, x, y] of [
        [0, -13482.58694367037, 5515.999957333367],
        [10000, -9885.12449440839, 5675.9432161636205],
        [20000, -291.47817230229543, 5835.605003380563],
        [40000, 13499.60899045533, 6153.063322693516],
        [60000, -496.88609524866337, 6466.344265388547],
    ]) {
        app.time.elapsed = time;
        idle.update();
        assert.ok(
            idle.position.distanceTo(new THREE.Vector3(x, y, 14500)) < 1e-6,
            `original automatic camera position at ${time}ms`,
        );
    }
    app.reducedMotion.matches = true;
    app.time.elapsed = 5000;
    idle.update();
    assert.ok(idle.position.distanceTo(origin) < 1e-8);
    app.reducedMotion.matches = false;
    document.hidden = true;
    idle.update();
    assert.ok(
        idle.position.distanceTo(origin) < 1e-8,
        'hidden tab freezes drift',
    );
});

test('Look Around keeps every orbit and zoom inside the walls, floor and ceiling', () => {
    globalThis.document = {};
    const compiled = require('typescript').transpileModule(
        fs.readFileSync(
            new URL('../src/Application/Camera/Camera.ts', import.meta.url),
            'utf8',
        ),
        {
            compilerOptions: {
                module: require('typescript').ModuleKind.CommonJS,
            },
        },
    ).outputText;
    const exports = {};
    const busHandlers = {};
    const sent = {};
    new Function('require', 'exports', compiled)((name) => {
        if (name === 'three') return THREE;
        if (name.includes('OrbitControls')) return { OrbitControls };
        if (name.endsWith('/Layout')) return layout;
        if (name.endsWith('/EventBus'))
            return {
                default: {
                    on: (event, fn) => (busHandlers[event] = fn),
                    dispatch: (event, detail) => (sent[event] = detail),
                },
            };
        if (name.endsWith('/blueprint')) return { phone: () => true };
        if (name.startsWith('.')) return { default: class {} };
        return require(name);
    }, exports);
    const camera = Object.create(exports.default.prototype);
    const dom = {
        style: {},
        addEventListener() {},
        removeEventListener() {},
        getRootNode() {
            return this;
        },
    };
    camera.application = { renderer: { instance: { domElement: dom } } };
    camera.instance = new THREE.PerspectiveCamera(35, 16 / 9, 100, 900000);
    camera.position = new THREE.Vector3();
    camera.focalPoint = new THREE.Vector3();
    camera.keyframes = {
        orbitControlsStart: {
            position: new THREE.Vector3(-15000, 10000, 15000),
            focalPoint: new THREE.Vector3(-100, 1250, 0),
        },
    };
    camera.createControls();
    camera.freeCam = true;
    for (const distance of [50000, 15000, 4000, 500])
        for (let angle = -Math.PI; angle < Math.PI; angle += Math.PI / 12)
            for (const polar of [0.7, 0.01, 1.56]) {
                camera.instance.position
                    .setFromSphericalCoords(distance, polar, angle)
                    .add(camera.orbitControls.target);
                for (let frame = 0; frame < 8; frame++) {
                    camera.update();
                    const p = camera.instance.position;
                    assert.ok(
                        p.x > -17500 && p.x < 17500,
                        `side wall at ${p.x}`,
                    );
                    assert.ok(
                        p.z > -6000 && p.z < 18000,
                        `back/front wall at ${p.z}`,
                    );
                    assert.ok(
                        p.y > -2200 && p.y < 10500,
                        `floor/ceiling at ${p.y}`,
                    );
                    assert.ok(
                        camera.position.distanceTo(p) < 0.001,
                        'transition must start from the constrained camera',
                    );
                    const direction = new THREE.Vector3();
                    camera.instance.getWorldDirection(direction);
                    assert.ok(
                        direction.dot(
                            camera.orbitControls.target
                                .clone()
                                .sub(p)
                                .normalize(),
                        ) > 0.9999,
                        'clamping must preserve the look-at target',
                    );
                }
            }
    // Roaming: the orbit point slides across the floor, anywhere in the room
    // but never through a wall, and the camera can come in close.
    assert.ok(
        camera.orbitControls.enablePan &&
            !camera.orbitControls.screenSpacePanning,
        'Look Around pans across the floor',
    );
    assert.ok(camera.orbitControls.minDistance <= 1500, 'can come in close');
    camera.orbitControls.target.set(60000, -9000, 90000);
    camera.update();
    const roam = camera.orbitControls.target;
    assert.ok(
        roam.x <= 15800 && roam.y >= -3000 && roam.z <= 17000,
        `orbit point stays inside the room (${roam.toArray()})`,
    );
    // Double-click flies to what was clicked: the shoes by the bean bag.
    const scene = new THREE.Scene();
    const shoes = new THREE.Mesh(new THREE.BoxGeometry(1000, 400, 400));
    shoes.position.set(10000, -2815, 15300);
    scene.add(shoes);
    scene.updateMatrixWorld(true);
    camera.scene = scene;
    camera.application.reducedMotion = { matches: true };
    dom.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 1600,
        height: 900,
    });
    camera.orbitControls.target.set(-100, 1250, 0);
    camera.instance.position.set(4000, 4000, 9000);
    camera.instance.lookAt(shoes.position);
    camera.instance.updateMatrixWorld(true);
    camera.instance.updateProjectionMatrix();
    camera.focusOn({ clientX: 800, clientY: 450 });
    for (let frame = 0; frame < 3; frame++) camera.update();
    assert.ok(
        camera.orbitControls.target.distanceTo(shoes.position) < 400,
        'double-click flies to the shoes',
    );
    assert.ok(
        camera.instance.position.distanceTo(camera.orbitControls.target) < 5400,
        'and comes in close to them',
    );
    assert.equal(sent.cameraNear, true, 'a phone offers the way back');
    // Straight before the desk monitor's picture, all of it on the screen.
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(2560, 1440));
    picture.position.set(2040, 774, -5300);
    picture.rotation.y = -0.38;
    picture.updateMatrixWorld(true);
    camera.instance.aspect = 0.56;
    camera.face(picture, 2560, 1440);
    for (let frame = 0; frame < 3; frame++) camera.update();
    camera.instance.updateMatrixWorld(true);
    const [left, right] = [-1280, 1280].map(
        (x) =>
            new THREE.Vector3(x, 0, 0)
                .applyMatrix4(picture.matrixWorld)
                .project(camera.instance).x,
    );
    assert.ok(left > -1 && left < -0.8 && right < 1 && right > 0.8);
    camera.home();
    for (let frame = 0; frame < 3; frame++) camera.update();
    assert.equal(sent.cameraNear, false, 'home again');
    camera.instance.aspect = 16 / 9;
    // A film (Finale.ts) is laid over the visitor's view, and leaves it be.
    const view = camera.instance.position.clone();
    camera.film = {
        position: new THREE.Vector3(0, 5000, 9000),
        target: new THREE.Vector3(0, 0, -5000),
        weight: 1,
    };
    for (let frame = 0; frame < 5; frame++) camera.update();
    assert.ok(camera.instance.position.distanceTo(camera.film.position) < 1);
    camera.film = null;
    camera.update();
    assert.ok(camera.instance.position.distanceTo(view) < 1, 'as it was');
    // Arrow keys walk around, except behind the TV or the PS5.
    let onKey;
    camera.orbitControls.listenToKeyEvents({
        addEventListener: (_type, fn) => (onKey = fn),
        removeEventListener() {},
    });
    camera.setFreeCamListeners();
    dom.clientWidth = dom.clientHeight = 900;
    const walked = () => {
        camera.orbitControls.target.set(0, 1250, 0);
        camera.instance.position.set(4000, 4000, 9000);
        camera.update();
        const before = camera.orbitControls.target.clone();
        onKey({ code: 'ArrowRight', preventDefault() {} });
        for (let frame = 0; frame < 3; frame++) camera.update();
        return camera.orbitControls.target.distanceTo(before) > 10;
    };
    assert.ok(walked());
    for (let frame = 0; frame < 400; frame++) camera.update(); // glide to rest
    for (const covered of ['full', 'most']) {
        busHandlers.roomCovered(covered);
        assert.ok(!walked(), `${covered}: the room stays put`);
    }
    busHandlers.roomCovered(false);
    assert.ok(walked(), 'and they work again after');
    camera.orbitControls.dispose();
});

test('surfaceAt finds exactly what a full three.js raycast finds', () => {
    const { surfaceAt } = world('Lounge.ts');
    const material = (side) => new THREE.MeshBasicMaterial({ side });
    const support = new THREE.Group();
    const tilted = new THREE.Mesh(
        new THREE.BoxGeometry(900, 300, 700),
        material(THREE.FrontSide),
    );
    tilted.position.set(-300, 500, 200);
    tilted.rotation.set(0.4, 0.7, 0.25);
    // Mirrored (negative scale) one-sided slope: culling must follow the
    // mesh's own winding.
    const mirrored = new THREE.Mesh(
        new THREE.PlaneGeometry(1200, 1000, 6, 5),
        material(THREE.FrontSide),
    );
    mirrored.rotation.x = -Math.PI / 2.4;
    mirrored.scale.set(-1, 1, 1);
    mirrored.position.set(500, 250, -300);
    const dome = new THREE.Mesh(
        new THREE.SphereGeometry(350, 16, 12),
        material(THREE.BackSide),
    );
    dome.position.set(-700, 200, -600);
    // One material per face group, alternating sides.
    const cube = new THREE.Mesh(
        new THREE.BoxGeometry(500, 500, 500),
        [0, 1, 2, 3, 4, 5].map((i) =>
            material(
                [THREE.FrontSide, THREE.DoubleSide, THREE.BackSide][i % 3],
            ),
        ),
    );
    cube.position.set(600, 300, 600);
    cube.rotation.set(0.9, 0.3, 0.5);
    const nested = new THREE.Group();
    nested.position.set(0, 100, -900);
    nested.rotation.y = 0.6;
    nested.add(
        new THREE.Mesh(
            new THREE.PlaneGeometry(800, 400).rotateX(-1.2),
            material(THREE.DoubleSide),
        ),
    );
    // Things a raycast skips or handles its own way.
    const optOut = new THREE.Mesh(
        new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2),
        material(THREE.DoubleSide),
    );
    optOut.position.y = 2000;
    optOut.raycast = () => {};
    const elsewhere = optOut.clone();
    elsewhere.raycast = THREE.Mesh.prototype.raycast;
    elsewhere.layers.set(1);
    const instanced = new THREE.InstancedMesh(
        new THREE.BoxGeometry(300, 900, 300),
        material(THREE.FrontSide),
        2,
    );
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-900, 0, 900));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(900, 0, -900));
    support.add(
        tilted,
        mirrored,
        dome,
        cube,
        nested,
        optOut,
        elsewhere,
        instanced,
    );

    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    let seed = 7;
    const random = () =>
        ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2600 - 1300;
    const compare = () => {
        support.updateMatrixWorld(true);
        let hits = 0;
        for (let i = 0; i < 1500; i++) {
            const x = random(),
                z = random();
            ray.set(new THREE.Vector3(x, 4000, z), down);
            const hit = ray.intersectObjects([support], true)[0];
            if (hit) hits++;
            assert.equal(
                surfaceAt([support], x, z, 0, 4000),
                hit ? Math.max(hit.point.y, 0) : 0,
                `height at (${x}, ${z})`,
            );
        }
        assert.ok(hits > 400, 'most rays land on something');
    };
    compare();
    // Moving a mesh must not reuse its old triangle positions.
    tilted.position.x += 250;
    cube.rotation.y += 0.8;
    compare();
});

test('room furnishings align, stand on the floor and leave clear routes', async () => {
    const { RoundedBoxGeometry } = await import(
        'three/examples/jsm/geometries/RoundedBoxGeometry.js'
    );
    const { Reflector } = await import(
        'three/examples/jsm/objects/Reflector.js'
    );
    const ctx = {
        createRadialGradient: () => ({ addColorStop() {} }),
        createLinearGradient: () => ({ addColorStop() {} }),
        fillText() {},
        fillRect() {},
        drawImage() {},
        measureText: () => ({ width: 9 }),
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
        beginPath() {},
        arc() {},
        fill() {},
        strokeRect() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        arcTo() {},
        closePath() {},
        translate() {},
        rotate() {},
        save() {},
        restore() {},
        scale() {},
    };
    globalThis.Path2D = class {};
    globalThis.document = {
        addEventListener() {},
        createElement: () => ({ getContext: () => ctx }),
    };
    const app = {
        reducedMotion: { matches: false },
        time: { delta: 16 },
        resources: {
            items: {
                gltfModel: {
                    duneModel: await duneModel(),
                    loungeProps: await texturelessModel(
                        'Lounge/lounge-props.glb',
                    ),
                    spezialModel: await texturelessModel(
                        'Spezial/spezial-night-indigo.glb',
                    ),
                    roomProps: await texturelessModel('Room/room-props.glb'),
                    ps5Model: await texturelessModel('PS5/ps5.glb'),
                    dualSenseModel: await texturelessModel('PS5/dualsense.glb'),
                    furniture: await texturelessModel('Room/furniture.glb'),
                    scans: await texturelessModel('Room/scans.glb'),
                },
                texture: {
                    ...Object.fromEntries(
                        [
                            'plaster-normal',
                            'wool-color',
                            'wool-normal',
                            'walnut-color',
                            'walnut-normal',
                        ].map((name) => [name, new THREE.Texture()]),
                    ),
                    messiJersey: new THREE.Texture(),
                    argentinaJersey: new THREE.Texture(),
                    barcaCrest: new THREE.Texture(),
                    graduationRug: new THREE.Texture(),
                    ...Object.fromEntries(
                        [
                            'mbdtf',
                            'jackboys',
                            'rodeo',
                            'tlop',
                            '808s',
                            'graduation',
                            'yeezus',
                            'melodicblue',
                            'blonde',
                            'currents',
                            'longlive',
                            'honestly',
                            'livelove',
                            'atlonglast',
                            'utopia',
                            'thankmelater',
                            'astroworld',
                            'collegedropout',
                            'fouryou',
                        ].flatMap((slug) => [
                            [`poster_${slug}`, new THREE.Texture()],
                            [`${slug}Vinyl`, new THREE.Texture()],
                        ]),
                    ),
                },
            },
        },
    };
    const compiled = require('typescript').transpileModule(
        fs.readFileSync(
            new URL('../src/Application/World/Environment.ts', import.meta.url),
            'utf8',
        ),
        {
            compilerOptions: {
                module: require('typescript').ModuleKind.CommonJS,
            },
        },
    ).outputText;
    const exports = {};
    const busHandlers = {};
    new Function('require', 'exports', compiled)((name) => {
        if (name === 'three') return THREE;
        if (name.includes('AlbumAudio'))
            return {
                ALBUMS: Object.fromEntries(
                    [
                        'mbdtf',
                        'jackboys',
                        'rodeo',
                        'tlop',
                        '808s',
                        'graduation',
                        'yeezus',
                        'melodicblue',
                        'blonde',
                        'currents',
                        'longlive',
                        'honestly',
                        'livelove',
                        'atlonglast',
                        'utopia',
                        'thankmelater',
                        'astroworld',
                        'collegedropout',
                        'fouryou',
                    ].map((slug) => [slug, slug]),
                ),
            };
        if (name.includes('RoundedBoxGeometry')) return { RoundedBoxGeometry };
        if (name.includes('Reflector')) return { Reflector };
        if (name.includes('EventBus'))
            return {
                default: {
                    on: (event, fn) => (
                        (busHandlers[event] ??= []).push(fn),
                        () => {}
                    ),
                    dispatch: (event, data) =>
                        busHandlers[event]?.forEach((fn) => fn(data)),
                },
            };
        if (name === './Layout') return layout;
        if (
            /^\.\/(DuneSofa|Lounge|DayNight|Fixtures|Furniture|DeskMonitor|Prints|LightLayout|BakedLight|WindowView)$/.test(
                name,
            )
        )
            return world(`${name.slice(2)}.ts`);
        if (name === './MatchBoard')
            return {
                default: class {
                    map = new THREE.Texture();
                    update() {}
                },
            };
        return {
            default: class {
                constructor() {
                    return app;
                }
            },
        };
    }, exports);
    const environment = Object.create(exports.default.prototype);
    const room = environment.buildRoom();
    room.updateMatrixWorld(true);
    const bounds = (name) =>
        new THREE.Box3().setFromObject(room.getObjectByName(name), true);
    const kreo = room.getObjectByName('Kreo monitor');
    const shown = kreo.getObjectByName('Picture on the Kreo monitor');
    let front = -Infinity;
    const corner = new THREE.Vector3();
    kreo.traverse((part) => {
        if (part.material?.name !== 'black_glass') return;
        const { position } = part.geometry.attributes;
        for (let i = 0; i < position.count; i++) {
            corner.fromBufferAttribute(position, i);
            kreo.worldToLocal(part.localToWorld(corner));
            front = Math.max(front, corner.z);
        }
    });
    assert.ok(
        shown.position.z - front > 3 && shown.position.z - front < 12,
        'the picture lies on the glass, not in it (they would flicker)',
    );
    // The arm holds the desk's edge, above and below, and the screen's back.
    const [arm, table] = [bounds('Monitor arm'), bounds('Walnut studio desk')];
    const board = bounds('Desk mat').min.y;
    assert.ok(arm.min.z < table.min.z && arm.max.z > table.min.z + 100);
    assert.ok(arm.min.y < board - 112 && arm.max.y > board + 1000);
    const held = new THREE.Vector3(0, 0.377 * 3300, -0.0163 * 3300);
    assert.ok(arm.distanceToPoint(kreo.localToWorld(held)) < 20);
    assert.ok(
        arm.min.z > bounds('Slat wall').max.z,
        'and its elbow keeps off the wall',
    );
    const neon = bounds('Confido Health neon sign');
    const tvFrame = bounds('Wall mounted TV frame');
    assert.ok(
        neon.min.y > tvFrame.max.y && neon.max.y < bounds('Picture rail').min.y,
        'the Confido neon sign hangs between the TV and the picture rail',
    );
    assert.ok(
        neon.min.z > tvFrame.min.z && neon.max.z < 18500,
        'the neon sign sits flat on the wall behind the TV face',
    );
    const flagBounds = bounds('FC Barcelona flag');
    assert.ok(
        flagBounds.min.z > bounds('Slat wall').max.z,
        'deepest flag fold clears the slats behind it',
    );
    const sleeves = room.children.filter((part) =>
        part.name.startsWith('Album sleeve:'),
    );
    assert.equal(
        sleeves.length,
        11,
        'only the original sleeves are left out; new albums stay in the shuffle pool',
    );
    for (let i = 0; i < sleeves.length; i++) {
        assert.ok(
            bounds(sleeves[i].name).getSize(new THREE.Vector3()).y < 800,
            'sleeves stay find-me sized, not wall art',
        );
        const art = sleeves[i].children.find(
            (part) => part.material?.map && !part.material.transparent,
        );
        assert.ok(art.material.map, 'every sleeve carries its cover');
        for (let j = i + 1; j < sleeves.length; j++)
            assert.ok(
                !bounds(sleeves[i].name).intersectsBox(bounds(sleeves[j].name)),
                'sleeves are scattered, never stacked in one spot',
            );
    }
    const lamp = room.getObjectByName('Warm floor lamp');
    // No shadow by design: a point-light shadow costs six full-scene passes.
    assert.ok(lamp.isPointLight && !lamp.castShadow && lamp.decay === 2);
    assert.equal(lamp.color.getHexString(), 'ffb877');
    assert.ok(lamp.position.x > 32, 'emitter clears the lamp pole');
    const surfaceOf = (name) => {
        let found;
        room.getObjectByName(name).traverse((part) => {
            if (part.isMesh) found ??= part.material;
        });
        return found;
    };
    assert.ok(surfaceOf('Warm linen lampshade').emissiveIntensity > 0);
    assert.ok(room.getObjectByName('Wood floor').receiveShadow);
    assert.ok(surfaceOf('Back wall').normalMap, 'wall has plaster relief');
    const metre = 3300;
    // The lamp is there to read by: over the lounge chair's shoulder, its
    // back to the wall, out of the way of the wardrobe's doors.
    const reading = bounds('Lounge chair'),
        stand = bounds('Floor lamp'),
        wardrobe = bounds('Walnut wardrobe');
    const away = Math.hypot(
        (stand.min.x + stand.max.x - reading.min.x - reading.max.x) / 2,
        (stand.min.z + stand.max.z - reading.min.z - reading.max.z) / 2,
    );
    assert.ok(away < 1.1 * metre, `lamp serves the chair (${away})`);
    assert.ok(
        stand.min.z - -6500 < 0.2 * metre && stand.min.z > -6500,
        'lamp stands against the wall',
    );
    assert.ok(
        stand.max.x < wardrobe.min.x && reading.max.x < wardrobe.min.x,
        'nothing stands before the wardrobe',
    );
    // Whatever stands on the floor stands on it: nothing hovers, nothing sinks.
    for (const name of [
        'Walnut studio desk',
        'Bookshelf',
        'Display cabinet',
        'Record crate',
        'Reading table',
        'Lounge chair',
        'Floor lamp',
        'Walnut wardrobe',
        'Bedside table',
        'Second bedside table',
        'Window seat',
        'Media console',
        'Begu bowl',
        'Entry door',
        'Bed frame',
    ]) {
        const { y } = bounds(name).min;
        assert.ok(
            y > -3015 - 10 && y < -3015 + 0.02 * metre,
            `${name} stands on the floor (${Math.round(y + 3015)})`,
        );
    }
    // Real furniture sizes, metres.
    for (const [name, axis, low, high] of [
        ['Walnut wardrobe', 'z', 0.55, 0.65], // a hanger's width deep
        ['Bed frame', 'x', 2.1, 2.3],
        ['Display cabinet', 'y', 0.7, 0.9],
        ['Walnut studio desk', 'y', 0.7, 0.82],
        ['Lounge chair', 'y', 1, 1.25],
        ['Floor lamp', 'y', 1.4, 1.75],
    ]) {
        const size = bounds(name).getSize(new THREE.Vector3())[axis] / metre;
        assert.ok(size > low && size < high, `${name} ${axis}: ${size} m`);
    }
    // The bed is made of cloth, not boxes: the duvet lies on the mattress,
    // drapes off its sides toward the frame, and is rumpled on top.
    const duvet = [];
    room.getObjectByName('Duvet').traverse((part) => {
        if (!part.isMesh) return;
        const p = part.geometry.attributes.position;
        for (let i = 0; i < p.count; i++)
            duvet.push(
                new THREE.Vector3()
                    .fromBufferAttribute(p, i)
                    .applyMatrix4(part.matrixWorld).y,
            );
    });
    const mattressTop = bounds('Mattress').max.y;
    const heights = duvet;
    const top = heights.filter((y) => y > mattressTop - 20);
    assert.ok(top.length > duvet.length * 0.4, 'duvet lies on the mattress');
    assert.ok(
        Math.min(...heights) < mattressTop - 300,
        'duvet drapes over the edges',
    );
    assert.ok(
        Math.max(...top) - Math.min(...top) > 40,
        'duvet has visible rumpling',
    );
    // Real furniture in place of boxes.
    for (const name of [
        'Tower speaker (left)',
        'Tower speaker (right)',
        'Window corner plant',
        'Ledge plant',
    ])
        assert.ok(room.getObjectByName(name), `${name} in the room`);
    for (const side of ['left', 'right']) {
        const tower = bounds(`Tower speaker (${side})`);
        assert.ok(
            Math.abs(tower.min.y + 3015) < 2 &&
                tower.max.y - tower.min.y > 0.8 * metre &&
                !tower.intersectsBox(bounds('Media console')),
            `${side} tower stands on the floor beside the console`,
        );
    }
    const plant = bounds('Window corner plant');
    assert.ok(
        Math.abs(plant.min.y + 3015) < 5 &&
            plant.max.y - plant.min.y > 1.1 * metre,
        'floor plant stands on the floor, real size',
    );
    const fan = bounds('Ceiling fan');
    assert.ok(
        fan.max.x - fan.min.x < 1.6 * metre &&
            fan.max.y > bounds('Ceiling').min.y - 50,
        'ceiling fan is real size and hangs from the ceiling',
    );
    const ps5 = bounds('Match night game console');
    const consoleTop = bounds('Media console').max.y;
    assert.ok(
        Math.abs(ps5.min.y - consoleTop) < 5 &&
            ps5.max.y < bounds('Wall mounted TV frame').min.y &&
            ps5.max.x - ps5.min.x > 0.35 * metre,
        'PS5 lies flat on the console, under the TV',
    );
    environment.update();
    const motes = environment.dust.geometry.attributes.position.array.slice();
    environment.update();
    assert.notDeepEqual(
        environment.dust.geometry.attributes.position.array,
        motes,
        'dust drifts through lamp light',
    );
    app.reducedMotion.matches = true;
    environment.update();
    assert.equal(
        environment.dust.visible,
        false,
        'reduced motion disables dust',
    );
    app.reducedMotion.matches = false;
    const mirror = room.getObjectByName('Standing full length mirror');
    const sleeveBounds = bounds('Current album sleeve');
    assert.ok(
        sleeveBounds.getSize(new THREE.Vector3()).y < 80,
        'album sleeve lies flat',
    );
    assert.ok(
        Math.abs(sleeveBounds.min.y - bounds('Display cabinet').max.y) < 1,
        'sleeve rests directly on cabinet',
    );
    assert.ok(
        bounds(mirror.name).min.y >= -3015,
        'mirror cannot penetrate the floor',
    );
    assert.ok(
        new THREE.Vector3(0, 1, 0).applyQuaternion(mirror.quaternion).y >
            0.99999,
        'mirror stands upright',
    );
    const barca = bounds('Barcelona jersey frame'),
        argentina = bounds('Argentina jersey frame'),
        flag = bounds('FC Barcelona flag');
    for (const edge of ['min', 'max'])
        assert.ok(
            Math.abs(barca[edge].y - argentina[edge].y) < 0.1,
            'matching frame baseline',
        );
    const center = (box) => box.getCenter(new THREE.Vector3());
    const tv = bounds('Wall mounted TV frame');
    assert.ok(
        Math.abs(center(barca).x + center(argentina).x - center(tv).x * 2) <
            0.1,
        'frames flank the TV symmetrically',
    );
    assert.ok(
        Math.abs(barca.max.y - tv.max.y) < 30,
        'the tops of the frames and the TV line up',
    );
    assert.ok(
        argentina.max.x < tv.min.x && barca.min.x > tv.max.x,
        'jerseys sit outside the screen',
    );
    assert.ok(
        Math.abs(center(flag).x + 550) < 30,
        'flag centered behind the studio desk',
    );
    assert.ok(
        Math.abs(center(bounds('Desk flag accent light')).x + 550) < 5,
        'accent light shares the desk centerline',
    );
    assert.ok(
        flag.getSize(new THREE.Vector3()).x > 7000 &&
            flag.min.y > bounds('Walnut studio desk').max.y - 80,
        'a big flag, hung clear of the desk',
    );
    for (const name of ['Barcelona', 'Argentina']) {
        const shirt = bounds(`${name} Messi 10 jersey`),
            frame = bounds(`${name} jersey frame`);
        assert.ok(
            shirt.min.x > frame.min.x && shirt.max.x < frame.max.x,
            'shirt fits inside its frame',
        );
        assert.equal(
            room.getObjectByName(`${name} Messi 10 jersey`).geometry.type,
            'ShapeGeometry',
            'photograph rectangles are trimmed to garment outlines',
        );
    }
    for (const name of [
        'Blue match night bean bag',
        'Burgundy match night bean bag',
    ]) {
        const bag = room.getObjectByName(name),
            extents = bounds(name);
        assert.ok(
            extents.min.y > -3015 - 0.1 && extents.min.y < -3015 + 0.03 * metre,
            'bean bag rests on floor or rug',
        );
        assert.ok(
            extents.min.z > 5000 &&
                extents.max.z < bounds('Media console').min.z,
            'seating clears desk and media console',
        );
        assert.ok(
            !extents.intersectsBox(bounds('Graduation album rug')),
            'bean bags flank the lounge rug instead of sitting on it',
        );
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(
            bag.quaternion,
        );
        const target = new THREE.Vector3(0, -3015, 18100)
            .sub(bag.position)
            .normalize();
        // Roughly toward the TV, but shoved around: never squared up.
        const facing = forward.dot(target);
        assert.ok(
            facing > 0.85 && facing < 0.999,
            `${name} faces the TV, askew`,
        );
    }
    // Lived in, not staged: the bags are not mirrored across the TV axis.
    const blue = room.getObjectByName('Blue match night bean bag');
    const red = room.getObjectByName('Burgundy match night bean bag');
    assert.ok(
        Math.abs(blue.position.x + red.position.x) > 500 ||
            Math.abs(blue.position.z - red.position.z) > 500,
        'bean bags are placed asymmetrically',
    );
    assert.ok(
        Math.abs(blue.rotation.y + red.rotation.y) > 0.1,
        'bean bags are turned differently',
    );
    // The downloaded Dune model sunk into a conversation pit sized to it:
    // boards stop at the opening, the hem stands on the pit floor, crests
    // just clear the floor, and a leather tatami on the TV side carries the
    // round table clear of every cushion.
    const lounge = bounds('Dune sofa');
    const { PIT, TATAMI, DUNE_SIZE } = layout;
    const pitFloor = -3015 - PIT.drop;
    const opening = new THREE.Box3(
        new THREE.Vector3(PIT.x - PIT.width / 2, -3100, PIT.z),
        new THREE.Vector3(PIT.x + PIT.width / 2, -3000, PIT.z + PIT.length),
    );
    for (const part of room.children.filter((p) => p.name === 'Wood floor'))
        assert.ok(
            !new THREE.Box3().setFromObject(part).intersectsBox(opening),
            'no floor board spans the pit opening',
        );
    assert.ok(
        Math.abs(bounds('Pit surround').min.y - pitFloor) < 1,
        'carpeted pit floor at pit depth',
    );
    const loungeSize = lounge.getSize(new THREE.Vector3());
    assert.ok(
        Math.abs(loungeSize.x - DUNE_SIZE.x) < 2 &&
            Math.abs(loungeSize.z - DUNE_SIZE.z) < 2 &&
            Math.abs(loungeSize.y - DUNE_SIZE.y) < 2,
        'model keeps its authored footprint at 90% (2.51 × 2.53 m), lying flat',
    );
    assert.ok(
        Math.abs(lounge.min.y - pitFloor) < 1,
        'Dune stands on the pit floor',
    );
    assert.ok(
        lounge.max.y > -3015 && lounge.max.y < -3015 + 0.05 * metre,
        'backrests crest just above the room floor',
    );
    const tatami = bounds('Dune tatami');
    assert.ok(
        lounge.min.x >= opening.min.x + 30 &&
            lounge.max.x <= opening.max.x - 30 &&
            lounge.min.z >= opening.min.z + 30 &&
            lounge.max.z <= tatami.min.z - 20,
        'Dune fills the pit with clearance to the walls and the tatami',
    );
    assert.equal(
        room.getObjectByName('Dune tatami').children.length,
        4,
        'one tatami per Dune column',
    );
    assert.ok(
        Math.abs(tatami.max.y - (pitFloor + TATAMI.height)) < 3 &&
            Math.abs(tatami.max.z - (PIT.z + PIT.length)) < 10,
        'tatami lines the TV side at seat height',
    );
    // The backrest runs along the desk side: the highest cushions sit there.
    const positions = [];
    room.getObjectByName('Dune sofa').traverse((part) => {
        if (!part.isMesh) return;
        const p = part.geometry.getAttribute('position');
        const v = new THREE.Vector3();
        for (let i = 0; i < p.count; i += 7) {
            v.fromBufferAttribute(p, i);
            positions.push(v.clone().applyMatrix4(part.matrixWorld));
        }
    });
    const crest = (inZone) =>
        Math.max(...positions.filter(inZone).map((v) => v.y));
    const EDGE = 0.15 * metre;
    const deskEdge = crest((v) => v.z < lounge.min.z + EDGE);
    const windowEdge = crest((v) => v.x < lounge.min.x + EDGE);
    // The whole TV edge past the window backrest (the TV-side corner pair is
    // mirrored so its back no longer faces the screen), and the bed edge
    // past the back corner.
    const tvEdge = crest(
        (v) => v.z > lounge.max.z - EDGE && v.x > lounge.min.x + 0.25 * metre,
    );
    const bedEdge = crest(
        (v) => v.x > lounge.max.x - EDGE && v.z > lounge.min.z + 0.5 * metre,
    );
    assert.ok(
        deskEdge > -3015 && windowEdge > -3015,
        'backrests line the desk and window sides',
    );
    assert.ok(tvEdge < pitFloor + 0.35 * metre, 'seats open toward the TV');
    assert.ok(bedEdge < pitFloor + 0.35 * metre, 'seats open toward the bed');
    // Begu's walk (Husky.ts) stays on the boards, a clear margin from the edge.
    assert.ok(
        PIT.z - 150 > layout.DESK_Z + 4201 + 1500,
        'pit edge clears Begu',
    );
    for (const name of [
        'Blue match night bean bag',
        'Burgundy match night bean bag',
        'Graduation album rug',
        'Bed and walnut headboard',
        'Bangalore window',
    ])
        assert.ok(
            !bounds(name).intersectsBox(opening.clone().expandByScalar(150)),
            `${name} clears the pit`,
        );
    // The lived-in lounge: real props and everyday mess, all resting on
    // something, none in the pit, the console, the bed, the doorway or walls.
    const livedIn = room.getObjectByName('Lived-in lounge');
    const items = livedIn.children.map((c) => c.name);
    for (const expected of [
        'Jute rug',
        'Drum table',
        'Lounge side table',
        'Side table succulent',
        'Half-drunk coffee mug',
        'Pillow on the burgundy bean bag',
        'Kicked-off Spezial (left)',
        'Kicked-off Spezial (right)',
    ])
        assert.ok(items.includes(expected), `${expected} in the lounge`);
    const keepOut = ['Media console', 'Bed and walnut headboard', 'Entry door'];
    const pitArea = opening.clone().expandByScalar(150);
    for (const item of livedIn.children) {
        const b = new THREE.Box3().setFromObject(item, true);
        assert.ok(
            b.min.y >= -3015 - 1,
            `${item.name} is not sunk into the floor`,
        );
        assert.ok(
            b.min.x > -17800 && b.max.x < 17700 && b.max.z < 18000,
            `${item.name} stays inside the walls`,
        );
        for (const other of keepOut)
            assert.ok(
                !b.intersectsBox(bounds(other)),
                `${item.name} clears ${other}`,
            );
        assert.ok(
            !b.intersectsBox(pitArea),
            `${item.name} stays out of the pit`,
        );
    }
    const on = (name, support, tolerance = 15) =>
        Math.abs(bounds(name).min.y - bounds(support).max.y) < tolerance;
    assert.ok(
        on('Half-drunk coffee mug', 'Lounge side table'),
        'mug on the table',
    );
    assert.ok(
        on('Side table succulent', 'Lounge side table'),
        'plant on the table',
    );
    for (const name of ['one', 'two', 'three']) {
        const cushion = bounds(`Pit cushion ${name}`);
        assert.ok(
            cushion.min.y > pitFloor + 0.15 * metre &&
                cushion.max.y < -3015 + 0.4 * metre &&
                pitArea.containsPoint(
                    cushion.getCenter(new THREE.Vector3()).setY(-3015),
                ),
            `cushion ${name} lies on the sofa`,
        );
    }
    const bagPillow = bounds('Pillow on the burgundy bean bag');
    assert.ok(
        bagPillow.min.y > -3015 + 0.1 * metre &&
            bagPillow.intersectsBox(bounds('Burgundy match night bean bag')),
        'pillow sits in the burgundy bag',
    );
    // The kicked-off pair: real UK 9 size, mirrored left, both on the floor.
    const leftShoe = room.getObjectByName('Kicked-off Spezial (left)');
    const rightModel = room.getObjectByName('Kicked-off Spezial (right)');
    const shoeGeometry = rightModel.children[0].geometry;
    shoeGeometry.computeBoundingBox();
    const shoeLength =
        (shoeGeometry.boundingBox.max.x - shoeGeometry.boundingBox.min.x) *
        rightModel.scale.x;
    assert.ok(
        shoeLength > 0.26 * metre && shoeLength < 0.34 * metre,
        `Spezial is shoe-sized (${(shoeLength / metre).toFixed(2)} m)`,
    );
    assert.ok(leftShoe.scale.z < 0, 'left Spezial mirrors the right scan');
    const [one, other] = [rightModel, leftShoe].map((shoe) =>
        new THREE.Box3().setFromObject(shoe, true),
    );
    assert.ok(one.max.z < other.min.z, 'side by side, not one in the other');
    for (const shoe of [
        'Kicked-off Spezial (left)',
        'Kicked-off Spezial (right)',
    ])
        assert.ok(
            Math.abs(bounds(shoe).min.y + 3015) < 2,
            `${shoe} rests on the floor`,
        );
    assert.equal(
        room.getObjectByName('Wicker blanket basket'),
        undefined,
        'the wicker basket is gone',
    );
    assert.equal(
        room.getObjectByName('Kicked-off slide (left)'),
        undefined,
        'the slides are gone',
    );
    assert.equal(
        room.getObjectByName('Throw dragged off the blue bean bag'),
        undefined,
        'blue bean bag stays uncovered',
    );
    const covers = [
        'Pillow on the burgundy bean bag',
        'Pit cushion one',
        'Pit cushion two',
        'Pit cushion three',
    ].map((name) => {
        let map = null;
        room.getObjectByName(name).traverse((o) => {
            if (o.isMesh) map = o.material.color.getHexString();
        });
        return map;
    });
    assert.equal(new Set(covers).size, 4, 'no two cushions alike');
    const bag = surfaceOf('Blue match night bean bag');
    assert.ok(bag.roughness >= 0.95, 'bean bags are matte canvas, not glossy');
    // The seating starts right under the screen: the pit's TV-side nosing
    // meets the console's doors, with no walkway between.
    const consoleFront = bounds('Media console').min.z;
    const pitFront = PIT.z + PIT.length + 150;
    assert.ok(
        consoleFront - pitFront >= 0 && consoleFront - pitFront < 160,
        `pit meets the media console (gap ${consoleFront - pitFront})`,
    );
    assert.ok(
        bounds('Match night media wall').min.z - lounge.max.z < 1.5 * metre,
        'front row sits close under the screen',
    );
    const [cushions] = room.getObjectByName('Dune sofa').children;
    assert.ok(cushions.geometry.getAttribute('uv2'), 'a page of traced light');
    assert.ok(cushions.geometry.getAttribute('color'), 'crease shading');
    const fabric = cushions.material;
    assert.ok(
        fabric.map && fabric.normalMap && fabric.vertexColors,
        'woven, crease-shaded upholstery',
    );
    // The round table stands wholly on the tatami, clear of the cushions and
    // pit walls, its top in reach from the front row.
    const oasis = bounds('Pit table');
    assert.ok(
        !oasis.intersectsBox(lounge),
        'table stands clear of the cushions',
    );
    assert.ok(
        oasis.min.x > tatami.min.x &&
            oasis.max.x < tatami.max.x &&
            oasis.min.z > tatami.min.z &&
            oasis.max.z < tatami.max.z,
        'table footprint sits on the tatami',
    );
    assert.ok(
        Math.abs(oasis.min.y - tatami.max.y) < 2,
        'table stands on the tatami',
    );
    const tableHeight = (oasis.max.y - oasis.min.y) / metre;
    assert.ok(
        tableHeight > 0.28 && tableHeight < 0.43,
        `pit table is real height (${tableHeight.toFixed(2)} m)`,
    );
    for (const pad of room.children.filter(
        (p) => p.name === 'Match night gamepad',
    )) {
        const b = new THREE.Box3().setFromObject(pad, true);
        assert.ok(
            b.min.y >= oasis.max.y - 5 && b.min.y < oasis.max.y + 20,
            `controllers rest on the tabletop (${Math.round(b.min.y - oasis.max.y)})`,
        );
        assert.ok(
            b.min.x > oasis.min.x && b.max.x < oasis.max.x,
            'controllers stay on the tabletop',
        );
    }
    const cabinet = bounds('Display cabinet'),
        player = bounds('Walnut record player');
    assert.ok(
        player.min.y >= cabinet.max.y - 1 && player.min.y < cabinet.max.y + 1,
        'turntable feet rest on cabinet',
    );
    assert.ok(
        player.min.x > cabinet.min.x &&
            player.max.x < cabinet.max.x &&
            player.min.z > cabinet.min.z &&
            player.max.z < cabinet.max.z,
        'turntable fits its surface',
    );
    const startAngle = environment.record.rotation.y;
    environment.update();
    assert.ok(
        Math.abs(
            environment.record.rotation.y -
                startAngle +
                (0.016 * Math.PI * 10) / 9,
        ) < 1e-10,
        'record spins clockwise at 33 1/3 rpm',
    );
    const animatedAngle = environment.record.rotation.y;
    app.reducedMotion.matches = true;
    environment.update();
    assert.equal(
        environment.record.rotation.y,
        animatedAngle,
        'reduced motion freezes record',
    );
    app.reducedMotion.matches = false;
    document.hidden = true;
    environment.update();
    assert.equal(
        environment.record.rotation.y,
        animatedAngle,
        'hidden tab freezes record',
    );
    document.hidden = false;
    app.world = {
        audioManager: {
            album: { tracks: [{}], audio: { paused: true }, error: false },
        },
    };
    environment.update();
    assert.equal(
        environment.record.rotation.y,
        animatedAngle,
        'paused album stops the record',
    );
    app.world.audioManager.album.audio.paused = false;
    environment.update();
    assert.ok(
        environment.record.rotation.y < animatedAngle,
        'playing album turns the record',
    );
    const music = app.world.audioManager.album;
    music.tracks = ['mbdtf', 'jackboys', 'rodeo', 'mbdtf'].map((album) => ({
        album,
    }));
    for (let index = 0; index < music.tracks.length; index++) {
        music.index = index;
        environment.update();
        const id = music.tracks[index].album;
        const art = environment.recordArtwork[id];
        assert.equal(environment.recordAlbum, id);
        assert.equal(
            environment.sleeveCover.material.map,
            art.sleeve,
            'sleeve follows the active song',
        );
        assert.equal(
            environment.recordLabel.material.map,
            art.label,
            'physical vinyl label follows the active song',
        );
        assert.equal(
            environment.recordMaterial.color.getHex(),
            new THREE.Color(art.color).convertSRGBToLinear().getHex(),
            'pressing color follows the album',
        );
    }
    assert.equal(
        environment.recordArtwork.rodeo.sleeve,
        app.resources.items.texture.poster_rodeo,
    );
    assert.equal(
        environment.recordArtwork.jackboys.sleeve,
        app.resources.items.texture.poster_jackboys,
    );
    assert.equal(
        new Set(
            Object.values(environment.recordArtwork).map((art) => art.label),
        ).size,
        19,
        'each release has its own physical label',
    );
    const playingAngle = environment.record.rotation.y;
    app.world.audioManager.album.error = true;
    environment.update();
    assert.equal(
        environment.record.rotation.y,
        playingAngle,
        'playback error stops the record',
    );
    for (const name of [
        'Bangalore window',
        'Match night media wall',
        'Display cabinet',
        'Entry door',
        'Front wall',
        'Back wall',
        'Ceiling',
        'Bed and walnut headboard',
        'Standing full length mirror',
        'Travel suitcase',
        'Graduation album rug',
        'Blue match night bean bag',
        'Burgundy match night bean bag',
        'Current album sleeve',
        'Walnut record player',
        'Match night game console',
    ])
        assert.ok(room.getObjectByName(name), name);
    const rug = room.getObjectByName('Graduation album rug');
    const [rugPrint, rugBinding] = rug.material;
    assert.ok(rugPrint.bumpMap, 'rug has tufted pile relief');
    assert.ok(
        rugBinding && !rugBinding.map,
        'rug edge is a plain bound fabric',
    );
    const rugUv = rug.geometry.getAttribute('uv');
    const rugPrintFaces = rug.geometry.groups.find(
        (g) => g.materialIndex === 0,
    );
    let uMin = 1,
        uMax = 0,
        vMin = 1,
        vMax = 0;
    for (
        let i = rugPrintFaces.start;
        i < rugPrintFaces.start + rugPrintFaces.count;
        i++
    ) {
        const index = rug.geometry.index ? rug.geometry.index.getX(i) : i;
        uMin = Math.min(uMin, rugUv.getX(index));
        uMax = Math.max(uMax, rugUv.getX(index));
        vMin = Math.min(vMin, rugUv.getY(index));
        vMax = Math.max(vMax, rugUv.getY(index));
    }
    assert.ok(
        uMin < 0.01 && uMax > 0.99 && vMin < 0.01 && vMax > 0.99,
        'rug shows the complete, uncropped print',
    );
    const rugHeight = bounds('Graduation album rug').getSize(
        new THREE.Vector3(),
    ).y;
    assert.ok(rugHeight > 25 && rugHeight < 60, 'rug is a thin printed mat');
    assert.equal(
        room.getObjectByName('Woven rug fringe'),
        undefined,
        'no fringe, like the real rug',
    );
    const flagLight = environment.flagLights[0];
    busHandlers.enterMonitor.forEach((fn) => fn());
    assert.ok(
        environment.flagLightTarget === 0.25,
        'flag lights ease down while the visitor is on the Mac',
    );
    busHandlers.leftMonitor.forEach((fn) => fn());
    assert.equal(environment.flagLightTarget, 1, 'and come back after');
    assert.ok(flagLight.full > 0);
    // The window and the room's light follow Bangalore time, whatever the
    // visitor's own time zone (IST is UTC+5:30).
    const { skyState } = world('DayNight.ts');
    const ist = (h, m = 0) =>
        new Date(Date.UTC(2026, 8, 26, h, m) - 5.5 * 3600e3);
    const noon = skyState(ist(12)),
        nine = skyState(ist(21)),
        sunset = skyState(ist(18, 10));
    assert.ok(Math.abs(nine.hour - 21) < 0.01, '9 pm in Bangalore is 21:00');
    assert.ok(noon.day > 0.99 && noon.sun.elevation > 60, 'midday sun high');
    assert.ok(nine.day < 0.01 && nine.night > 0.99, '9 pm is dark');
    assert.ok(sunset.golden > 0.5, 'around 6 pm the sky turns golden');
    assert.ok(nine.cityLights > 0.5 && noon.cityLights < 0.05, 'city lights');
    // Good Night: every practical light and glow fades to nothing without
    // any light changing visibility (that recompiled every shader: the
    // freeze), the blind comes down, and the room keeps only a faint leak.
    const now = Date.now;
    environment.now = () => ist(21);
    environment.sky = undefined;
    app.time.delta = 100;
    for (let frame = 0; frame < 5; frame++) environment.update();
    const lit = environment.practicals.map(({ light }) => light.intensity);
    assert.ok(
        lit.some((v) => v > 1),
        'lamps are on at 9 pm',
    );
    // The floor and walls get the same evening from traced light.
    const traced = {};
    environment.baked = {
        set: (tile, _color, strength) => (traced[tile] = strength),
        render: () => undefined,
        uniforms: {
            bakedWindow: { value: new THREE.Color() },
            bakedScreen: { value: new THREE.Color() },
        },
    };
    const TRACED_LAMPS =
        'screen floorLamp deskLamp picture glow bedside tv neon'.split(' ');
    environment.lightingKey = '';
    environment.update();
    for (const tile of TRACED_LAMPS) assert.ok(traced[tile] > 0.2, tile);
    assert.equal(traced.sunLow + traced.sunMid < 0.4, true, 'no sun at 9 pm');
    const visible = [];
    room.traverse((o) => o.isLight && visible.push(o.visible));
    busHandlers.goodNight.forEach((fn) => fn(true));
    for (let frame = 0; frame < 40; frame++) environment.update();
    assert.ok(
        environment.practicals.every(({ light }) => light.intensity < 0.01),
        'Good Night switches every lamp, strip and screen glow off',
    );
    assert.ok(
        // The hall behind the fanlight is not ours to switch off.
        environment.glows.every(({ material, group }) =>
            group === 'hall'
                ? material.emissiveIntensity < 0.8
                : material.isMeshStandardMaterial
                  ? material.emissiveIntensity < 0.01
                  : material.color.r < 0.05,
        ),
        'glowing strips, lampshade and TV go dark',
    );
    assert.ok(
        environment.moon.intensity < 0.3,
        'the blind shuts out most of the moon',
    );
    for (const tile of TRACED_LAMPS) assert.ok(traced[tile] < 0.01, tile);
    assert.ok(environment.blind.scale.y > 0.98, 'the blind is down');
    const { WINDOW } = layout;
    const blind = bounds('Window blind');
    assert.ok(
        blind.max.y > WINDOW.y + WINDOW.h / 2 - 300 &&
            blind.min.y < WINDOW.y - WINDOW.h / 2 + 150 &&
            blind.max.z - blind.min.z > WINDOW.w - 300,
        'the blind covers the window',
    );
    assert.ok(blind.max.x < -18000 + 5, 'inside its reveal');
    const stillVisible = [];
    room.traverse((o) => o.isLight && stillVisible.push(o.visible));
    assert.deepEqual(stillVisible, visible, 'no light toggles visibility');
    busHandlers.goodNight.forEach((fn) => fn(false));
    for (let frame = 0; frame < 40; frame++) environment.update();
    assert.ok(
        environment.practicals.some(({ light }) => light.intensity > 1),
        'waking up turns them back on',
    );
    // Reflections: the flag's lamp has no shape in them, so they wait for the
    // end of its fade and are redrawn once. A lamp that shows can't wait.
    let reflected = 0;
    const shapes = {};
    for (const name of 'window tv neon hall floorLamp cove'.split(' '))
        shapes[name] = new THREE.MeshBasicMaterial();
    environment.reflection = Object.assign(
        Object.create(world('RoomReflection.ts').default.prototype),
        { shapes, render: () => ++reflected },
    );
    environment.baked.render = () => true;
    app.renderer = { instance: {} };
    app.scene = new THREE.Scene();
    environment.lightingKey = '';
    environment.update();
    assert.equal(reflected, 1, 'at once the first time, or after a lost GPU');
    environment.flagLightTarget = 0.25;
    let steps = 0;
    for (; environment.flagLightScale !== 0.25; steps++) {
        assert.equal(reflected, 1, 'not on every step');
        environment.update();
    }
    assert.ok(steps > 10);
    for (let frame = 0; frame < 3; frame++) environment.update();
    assert.equal(reflected, 2, 'once it has settled');
    environment.switches = Object.fromEntries(
        ['floorLamp', 'deskLamp', 'bedside'].map((lamp) => [
            lamp,
            { manual: null, level: 1 },
        ]),
    );
    environment.toggleLamp('floorLamp');
    environment.update();
    assert.equal(reflected, 3, 'a clicked lamp shows straight away');
    environment.switches = undefined;
    environment.flagLightTarget = 1;
    app.renderer = app.scene = undefined;
    // By day the blind is mostly down: the lamps stay on, and a low sun gets
    // in under it.
    environment.now = () => ist(15);
    environment.sky = undefined;
    for (let frame = 0; frame < 3; frame++) environment.update();
    assert.ok(
        environment.practicals
            .filter(({ group }) => /Lamp$|^bedside$/.test(group))
            .every(({ light }) => light.intensity > 0.5),
        'lamps are on in the afternoon',
    );
    assert.ok(
        environment.moon.intensity > 2,
        'afternoon sun through the window',
    );
    assert.ok(traced.sunMid > 2, 'and on the floor');
    const { scale, userData } = environment.blind;
    assert.ok(Math.abs(scale.y - userData.byDay) < 0.01, 'shaded');
    environment.now = () => ist(17, 15);
    environment.sky = undefined;
    environment.update();
    assert.ok(traced.sunLow > traced.sunMid, 'low and long before sunset');
    Date.now = now;
    for (const name of [
        'Walnut record player',
        'Bookshelf',
        'Graduation album rug',
    ])
        assert.ok(
            room.getObjectByName(name),
            `${name} is named so it can be clicked`,
        );
    assert.equal(
        room.getObjectByName('Wall mounted TV frame').castShadow,
        false,
        'wall frame must not cast the detached floor triangle',
    );
    assert.ok(
        bounds('Bed and walnut headboard').min.x > 8900,
        'bed clears the dog and desk area',
    );
    assert.ok(
        bounds('Bed and walnut headboard').max.x < 18000,
        'headboard stays inside the wall',
    );
    assert.ok(
        bounds('Graduation album rug').min.y > -3015,
        'rug clears the floor without z fighting',
    );
    assert.ok(
        bounds('Graduation album rug').max.x <
            bounds('Bed and walnut headboard').min.x,
        'rug is visible beside the bed',
    );
    assert.ok(
        bounds('Back wall').min.z < -6000 && bounds('Front wall').max.z > 18000,
        'camera limits sit within the rendered walls',
    );
    assert.ok(
        bounds('Ceiling').min.y > 10300 + 400,
        'camera ceiling limit has clearance',
    );

    // The plan in Layout.ts is the room: every piece is as big as it says and
    // stands where it says, or the framed drawing of it would be wrong.
    const { SPOTS } = layout;
    const corners = ({ x, z, turn = 0, size }) => {
        if (typeof size === 'number')
            return Array.from({ length: 16 }, (_, i) => [
                x + (Math.cos((i * Math.PI) / 8) * size * metre) / 2,
                z + (Math.sin((i * Math.PI) / 8) * size * metre) / 2,
            ]);
        const [w, d] = size.map((metres) => (metres * metre) / 2);
        const [c, k] = [Math.cos(turn), Math.sin(turn)];
        return [
            [-w, -d],
            [w, -d],
            [w, d],
            [-w, d],
        ].map(([a, b]) => [x + a * c + b * k, z - a * k + b * c]);
    };
    const standing = Object.entries(SPOTS).filter(([, spot]) => spot.size);
    for (const [name, spot] of standing) {
        // Only their pots are on the plan; a bag slumps as it likes, a lamp
        // trails its lead, and the bed's tables are not in its size.
        if (/plant|palm|bean bag|lamp|^Bed and/.test(name)) continue;
        // Measured square on, then turned back.
        const piece = room.getObjectByName(name);
        const turned = piece.rotation.y;
        assert.ok(Math.abs(turned - (spot.turn ?? 0)) < 1e-6, `${name} turn`);
        piece.rotation.y = 0;
        const box = bounds(name);
        piece.rotation.y = turned;
        piece.updateMatrixWorld(true);
        const [w, d] = [spot.size].flat();
        for (const [axis, long] of [
            ['x', w],
            ['z', d ?? w],
        ])
            assert.ok(
                Math.abs((box.max[axis] - box.min[axis]) / metre - long) <
                    0.07 &&
                    Math.abs((box.max[axis] + box.min[axis]) / 2 - spot[axis]) <
                        0.07 * metre,
                `${name} is where the plan has it, ${axis}: ${Math.round(box.min[axis])}..${Math.round(box.max[axis])}, ${long} m about ${spot[axis]}`,
            );
    }
    /** The outline of a piece from above, up to chest height. */
    const outlineOf = (name) => {
        const points = new Map(),
            v = new THREE.Vector3();
        room.getObjectByName(name).traverse((part) => {
            if (!part.isMesh) return;
            const p = part.geometry.attributes.position;
            for (let i = 0; i < p.count; i++) {
                v.fromBufferAttribute(p, i).applyMatrix4(part.matrixWorld);
                if (v.y > -3015 + 1.2 * metre) continue;
                const [x, z] = [
                    Math.round(v.x / 5) * 5,
                    Math.round(v.z / 5) * 5,
                ];
                points.set(`${x},${z}`, [x, z]);
            }
        });
        // Andrew's monotone chain.
        const all = [...points.values()].sort(
            (a, b) => a[0] - b[0] || a[1] - b[1],
        );
        const half = (list) => {
            const hull = [];
            for (const [x, z] of list) {
                while (hull.length > 1) {
                    const [[x0, z0], [x1, z1]] = hull.slice(-2);
                    if ((x1 - x0) * (z - z0) - (z1 - z0) * (x - x0) > 0) break;
                    hull.pop();
                }
                hull.push([x, z]);
            }
            return hull.slice(0, -1);
        };
        return [...half(all), ...half([...all].reverse())];
    };
    // Nothing stands in anything else (convex outlines: some side of one of
    // them has the whole of the other beyond it).
    const flat = / rug$| mat$/;
    const apart = (a, b) =>
        [
            [a, b],
            [b, a],
        ].some(([one, other]) =>
            one.some(([x0, z0], i) => {
                const [x1, z1] = one[(i + 1) % one.length];
                return other.every(
                    ([x, z]) => (x - x0) * (z1 - z0) - (z - z0) * (x1 - x0) > 0,
                );
            }),
        );
    const things = standing
        .filter(([name]) => !flat.test(name))
        // At the desk the chair is drawn up to it; the pit has its own floor.
        .filter(([name]) => name !== 'Pit table')
        .map(([name, spot]) => [
            name,
            // Leaves may lean over things; their pots may not.
            /plant|palm/.test(name) ? corners(spot) : outlineOf(name),
        ]);
    for (const side of ['left', 'right'])
        things.push([side, outlineOf(`Tower speaker (${side})`)]);
    for (const [i, [name, outline]] of things.entries())
        for (const [other, its] of things.slice(i + 1))
            assert.ok(
                apart(outline, its) ||
                    // It slips a hand's width under the chair's arm.
                    (name === 'Lounge chair' && other === 'Reading table'),
                `${name} stands clear of ${other}`,
            );
    // Rugs lie side by side, a hand's width of floor between them.
    const rugs = [...standing, ['Graduation album rug']]
        .filter(([name]) => flat.test(name))
        .map(([name]) => [name, outlineOf(name)]);
    assert.equal(rugs.length, 6);
    for (const [i, [name, outline]] of rugs.entries())
        for (const [other, its] of rugs.slice(i + 1))
            assert.ok(apart(outline, its), `${name} overlaps ${other}`);
    // A clear way, 0.8 m wide, from the door to everything worth walking to.
    const step = 150,
        wide = 0.4 * metre;
    const pit = corners({
        x: PIT.x,
        z: PIT.z + PIT.length / 2,
        size: [PIT.width / metre, PIT.length / metre],
    });
    const distance = (x, z, outline) => {
        let near = Infinity,
            inside = 0;
        outline.forEach(([x0, z0], i) => {
            const [x1, z1] = outline[(i + 1) % outline.length];
            const [dx, dz] = [x1 - x0, z1 - z0];
            const t = THREE.MathUtils.clamp(
                ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz),
                0,
                1,
            );
            near = Math.min(near, Math.hypot(x - x0 - t * dx, z - z0 - t * dz));
            inside += Math.sign((x - x0) * dz - (z - z0) * dx);
        });
        return Math.abs(inside) === outline.length ? 0 : near;
    };
    const cells = new Map();
    const free = (i, j) => {
        const key = `${i},${j}`;
        if (!cells.has(key)) {
            const [x, z] = [i * step, j * step];
            cells.set(
                key,
                Math.abs(x) < 18000 - wide &&
                    z > -6500 + wide &&
                    z < 18500 - wide &&
                    [pit, ...things.map(([, outline]) => outline)].every(
                        (outline) => distance(x, z, outline) > wide,
                    ),
            );
        }
        return cells.get(key);
    };
    const from = [16000, 12400].map((v) => Math.round(v / step));
    assert.ok(free(...from), 'the doorway is clear');
    const reached = new Set([from.join()]);
    for (const queue = [from]; queue.length; ) {
        const [i, j] = queue.pop();
        for (const [a, b] of [
            [i + 1, j],
            [i - 1, j],
            [i, j + 1],
            [i, j - 1],
        ])
            if (!reached.has(`${a},${b}`) && free(a, b)) {
                reached.add(`${a},${b}`);
                queue.push([a, b]);
            }
    }
    for (const [to, x, z] of [
        ['the desk', -1800, 300],
        ['the reading chair', 7200, 200],
        ['the wardrobe', 14600, -2700],
        ['the window seat', -14900, 6200],
        ['the library', -14600, -3200],
        ['the records', -8700, -2700],
        ['the bed', 11400, -900],
        ['the far side of the bed', 13000, 8200],
        ['the blue bean bag', -8000, 10200],
    ])
        assert.ok(
            [...reached].some((cell) => {
                const [i, j] = cell.split(',');
                return Math.hypot(i * step - x, j * step - z) < 0.3 * metre;
            }),
            `a clear way from the door to ${to}`,
        );
    // What hangs on a wall hangs before it: no part of it lost inside.
    for (const [names, axis, end, wall] of [
        [
            [
                'Slat wall',
                'Record ledge',
                'Framed print',
                'Flag pole',
                'Poster: graduation',
                'Poster: yeezus',
                'Record and sleeve on the wall',
            ],
            'z',
            'min',
            -6500,
        ],
        [
            [
                'Barcelona jersey frame',
                'Argentina jersey frame',
                'Wall mounted TV frame',
                'Confido Health neon sign',
            ],
            'z',
            'max',
            18500,
        ],
        [
            ['Standing full length mirror', 'Bed ledge', 'Hook rail'],
            'x',
            'max',
            18000,
        ],
        [['Curtain rod', 'Curtain left', 'Curtain right'], 'x', 'min', -18000],
    ])
        for (const name of names) {
            const past = (bounds(name)[end][axis] - wall) * Math.sign(wall);
            assert.ok(past <= 1, `${name} is ${past} inside its wall`);
        }
    for (const name of Object.keys(SPOTS)) {
        if (/^(Entry door|Doorway transom)$/.test(name)) continue;
        const box = bounds(name);
        assert.ok(
            box.min.x > -18001 &&
                box.max.x < 18001 &&
                box.min.z > -6501 &&
                box.max.z < 18501,
            `${name} stays in the room (${[box.min.x, box.max.x, box.min.z, box.max.z].map(Math.round)})`,
        );
    }
    room.traverse((object) => {
        if (object.name !== 'Wall plate') return;
        const box = new THREE.Box3().setFromObject(object, true);
        assert.ok(
            box.min.z >= -6501 && box.max.z <= 18501 && box.max.x <= 18001,
            'wall plates show',
        );
    });
    for (const name of ['Skirting', 'Picture rail']) {
        const box = bounds(name);
        assert.ok(
            box.max.y - box.min.y > 100 && box.max.x > 17900,
            `${name} runs round the room`,
        );
    }
    // Whatever grows, grows in something.
    for (const name of [
        'Window corner plant',
        'Ledge plant',
        'Rubber plant',
        'Tall palm',
    ]) {
        let soil = false;
        room.getObjectByName(name).traverse((part) => {
            soil ||= part.material?.name === 'soil';
        });
        assert.ok(soil, `${name} stands in soil`);
    }
    // The traced light (static/room/light-*.webp) belongs to this very room:
    // after moving anything, trace it again (scripts/bake-light-export.js).
    const BakedLight = world('BakedLight.ts').default;
    const picture = () => Object.assign(new THREE.Texture(), { image: {} });
    const traced2 = BakedLight.create(
        {
            capabilities: { isWebGL2: true, maxTextureSize: 16384 },
            extensions: { has: () => true },
        },
        picture(),
        picture(),
    );
    traced2.furnish(room);
    assert.deepEqual(
        traced2.plan,
        JSON.parse(
            fs.readFileSync(
                new URL(
                    '../src/Application/World/light-plan.json',
                    import.meta.url,
                ),
                'utf8',
            ),
        ),
        'furniture moved since its light was traced',
    );
    // One stray pixel would light a whole plant: their leaves have no page.
    assert.ok(
        !traced2.plan.some((piece) => / (plant|palm) \d/.test(piece)),
        'plants take their light from the air',
    );
});
