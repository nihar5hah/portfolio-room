import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);

const source = fs.readFileSync(
    new URL('../src/Application/Utils/Occlusion.ts', import.meta.url),
    'utf8',
);
const ts = require('typescript');
const exports = {};
new Function('require', 'exports', ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(() => THREE, exports);

test('floating labels hide only when something else blocks their object', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 1000);
    const dog = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100));
    scene.add(dog);
    scene.updateMatrixWorld(true);
    const point = new THREE.Vector3(0, 0, 0);
    assert.equal(exports.occluded(scene, camera, point, dog), false, 'its own mesh never hides it');

    const glass = new THREE.Mesh(
        new THREE.BoxGeometry(400, 400, 10),
        new THREE.MeshBasicMaterial({ transparent: true }),
    );
    glass.position.z = 500;
    scene.add(glass);
    scene.updateMatrixWorld(true);
    assert.equal(exports.occluded(scene, camera, point, dog), false, 'transparent surfaces do not hide it');

    // Nothing beyond the point, and no part of the object itself, is worth
    // testing triangle by triangle.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(400, 400, 10));
    wall.position.z = -500;
    wall.raycast = dog.raycast = () => assert.fail('tested for nothing');
    scene.add(wall);
    scene.updateMatrixWorld(true);
    assert.equal(exports.occluded(scene, camera, point, dog), false, 'a wall behind does not hide it');

    const desk = new THREE.Mesh(new THREE.BoxGeometry(400, 400, 10));
    desk.position.z = 400;
    scene.add(desk);
    scene.updateMatrixWorld(true);
    assert.equal(exports.occluded(scene, camera, point, dog), true, 'furniture in between hides it');
});

test('a thing of many triangles hides exactly what three.js says, for a tenth of the work', () => {
    const camera = new THREE.PerspectiveCamera();
    const scene = new THREE.Scene();
    // Odd shapes: a knot, one without an index, one of two materials.
    const knot = new THREE.TorusKnotGeometry(300, 60, 300, 12);
    const parts = new THREE.SphereGeometry(200, 60, 40);
    parts.addGroup(0, 3000, 0);
    parts.addGroup(3000, parts.index.count - 3000, 1);
    const plain = new THREE.MeshBasicMaterial();
    const things = [
        new THREE.Mesh(knot, plain),
        new THREE.Mesh(knot.toNonIndexed(), plain),
        new THREE.Mesh(parts, [plain, plain]),
    ];
    let read = 0;
    for (const { geometry } of things) {
        const { position } = geometry.attributes;
        const { getX } = position;
        position.getX = function (i) {
            read++;
            return getX.call(this, i);
        };
    }
    const ray = new THREE.Raycaster();
    let hidden = 0;
    let [ours, theirs] = [0, 0];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let turn = 0; turn < 300; turn++) {
        const thing = things[turn % things.length];
        scene.clear();
        scene.add(thing);
        thing.position.set(random() * 300, random() * 300, 0);
        thing.rotation.set(random() * 6, random() * 6, 0);
        thing.scale.set(1 + random(), 1, 1.5);
        scene.updateMatrixWorld(true);
        camera.position.set(random() * 500, random() * 500, 2000);
        camera.updateMatrixWorld();
        const point = new THREE.Vector3(random() * 500, random() * 500, -900);
        ray.set(camera.position, point.clone().sub(camera.position).normalize());
        ray.far = point.distanceTo(camera.position) - 60;
        read = 0;
        const expected = ray.intersectObject(thing).length > 0;
        theirs += read;
        // The boxes are made once, the first time each is asked.
        exports.occluded(scene, camera, point, null);
        read = 0;
        assert.equal(exports.occluded(scene, camera, point, null), expected, `turn ${turn}`);
        ours += read;
        assert.deepEqual(thing.geometry.drawRange, { start: 0, count: Infinity }, 'drawn whole');
        if (expected) hidden++;
    }
    assert.ok(hidden > 50 && hidden < 250, `${hidden} of 300 hidden`);
    assert.ok(ours < theirs / 10, `${ours} of ${theirs}`);
});

test('Begu’s label asks what hides him between the Mac’s turns, and never with an old answer', () => {
    let asked = 0;
    const app = {
        time: { delta: 16, elapsed: 0 },
        reducedMotion: { matches: false },
        camera: { instance: new THREE.PerspectiveCamera(44, 16 / 9, 100, 9e5) },
        renderer: { covered: false },
    };
    app.camera.instance.position.set(0, 1000, 9000);
    app.camera.instance.updateMatrixWorld();
    const label = { style: {}, querySelector: () => null };
    globalThis.document = { getElementById: () => label };
    globalThis.innerWidth = 1280;
    globalThis.innerHeight = 720;
    const made = {};
    new Function('require', 'exports', ts.transpileModule(
        fs.readFileSync(new URL('../src/Application/World/Decor.ts', import.meta.url), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText)(
        (name) =>
            name === 'three'
                ? THREE
                : name.endsWith('Occlusion')
                  ? { occluded: () => !++asked }
                  : {},
        made,
    );
    const decor = Object.assign(Object.create(made.default.prototype), {
        app,
        floaters: [],
        shoes: [],
        labelBeat: -1,
        husky: { mood: 'idle', update: () => false },
        dog: new THREE.Group(),
    });
    const at = (elapsed) => {
        const before = asked;
        app.time.elapsed = elapsed;
        decor.update();
        return asked - before;
    };
    assert.deepEqual([6010, 6050, 6110, 6250, 6310].map(at), [1, 0, 1, 0, 1], 'on the half beat');
    // Entering the room starts the clock again.
    assert.equal(at(16), 1, 'not frozen until the old time comes round');
    app.renderer.covered = 'full';
    assert.equal(at(900), 0, 'nothing to ask behind the game');
    app.renderer.covered = false;
    app.camera.currentKeyframe = 'monitor';
    assert.equal(at(1500), 0, 'nor while it is hidden anyway');
    app.camera.currentKeyframe = 'loading';
    assert.equal(at(1505), 0, 'nor behind the loading screen');
    app.camera.currentKeyframe = 'idle';
    assert.equal(at(1510), 1, 'but the moment it can show');
    assert.equal(label.hidden, false);
});
