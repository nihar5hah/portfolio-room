import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as geometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import layout from './layout.mjs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { dequantize } from './dequantize.mjs';
const require = createRequire(import.meta.url);

async function loadDog() {
    const bytes = fs.readFileSync(
        new URL('../static/models/Begu/husky.glb', import.meta.url),
    );
    await MeshoptDecoder.ready;
    const gltf = await new Promise((resolve, reject) =>
        new GLTFLoader()
            .setMeshoptDecoder(MeshoptDecoder)
            .parse(
                bytes.buffer.slice(
                    bytes.byteOffset,
                    bytes.byteOffset + bytes.length,
                ),
                '',
                resolve,
                reject,
            ),
    );
    dequantize(gltf.scene); // as Resources does on load
    const source = fs.readFileSync(
        new URL('../src/Application/World/Husky.ts', import.meta.url),
        'utf8',
    );
    const compiled = require('typescript').transpileModule(source, {
        compilerOptions: { module: require('typescript').ModuleKind.CommonJS },
    }).outputText;
    const exports = {};
    new Function('require', 'exports', compiled)(
        (name) =>
            name === 'three'
                ? THREE
                : name === './Layout'
                  ? layout
                  : geometryUtils,
        exports,
    );
    const authored = new Map();
    gltf.scene.traverse((part) => {
        if (!part.isMesh) return;
        const points = part.geometry.attributes.position;
        const vertices = new Set();
        for (let i = 0; i < points.count; i++)
            vertices.add(
                [points.getX(i), points.getY(i), points.getZ(i)].join(','),
            );
        authored.set(part.name, vertices);
    });
    const dog = new exports.default(gltf);
    return { gltf, dog, authored };
}

test('Begu preserves the authored coat and tail mesh without splitting bone boundaries', async () => {
    const { gltf, authored } = await loadDog();
    let displaced = 0;
    gltf.scene.traverse((part) => {
        if (!part.isMesh) return;
        const points = part.geometry.attributes.position;
        for (let i = 0; i < points.count; i++)
            if (
                !authored
                    .get(part.name)
                    .has(
                        [points.getX(i), points.getY(i), points.getZ(i)].join(
                            ',',
                        ),
                    )
            )
                displaced++;
    });
    assert.equal(
        displaced,
        0,
        'coat and tail vertices must stay attached to their authored rig',
    );
});

test('Begu walks with his skeleton, stays clear of furniture, greets once and respects reduced motion', async () => {
    const { gltf, dog } = await loadDog();
    assert.ok(gltf.scene.getObjectByProperty('isSkinnedMesh', true));
    for (const clip of ['Walk', 'Idle_2', 'Idle_2_HeadLow', 'Jump_ToIdle'])
        assert.ok(dog.actions[clip]);
    const start = dog.group.position.clone();
    const head = gltf.scene.getObjectByName('Head');
    const headStart = head.quaternion.clone();
    for (let i = 0; i < 640; i++) {
        dog.update(1 / 60, false);
        assert.equal(dog.group.position.y, dog.floor);
        assert.ok(
            dog.group.position.x >= -4001 && dog.group.position.x <= -1199,
        );
        const { DESK_Z } = layout;
        assert.ok(
            dog.group.position.z >= 2799 + DESK_Z &&
                dog.group.position.z <= 4201 + DESK_Z,
        );
    }
    assert.equal(dog.current.getClip().name, 'Walk');
    assert.ok(start.distanceTo(dog.group.position) > 500);
    assert.ok(
        head.quaternion.angleTo(headStart) > 0.01,
        'walk must animate the bones',
    );
    const still = dog.group.position.clone(),
        pose = head.quaternion.clone();
    for (let i = 0; i < 180; i++) dog.update(1 / 60, true);
    assert.deepEqual(dog.group.position, still);
    assert.deepEqual(head.quaternion.toArray(), pose.toArray());
    dog.greet(new THREE.Vector3(0, 5000, 12000), false);
    assert.equal(dog.current.getClip().name, 'Jump_ToIdle');
    let opened = 0;
    for (let i = 0; i < 300; i++) opened += Number(dog.update(1 / 60, false));
    assert.equal(opened, 1, 'one click must produce one chat-opening event');
    dog.greet(new THREE.Vector3(0, 5000, 12000), true);
    assert.equal(dog.update(1 / 60, true), true);
    assert.equal(dog.update(1 / 60, true), false);
});

function loadNav() {
    const ts = require('typescript');
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL('../src/Application/World/NavGrid.ts', import.meta.url),
                'utf8',
            ),
            { compilerOptions: { module: ts.ModuleKind.CommonJS } },
        ).outputText,
    )(require, exports);
    return exports.default;
}

test('Begu roams, naps in his bed, eats, does rare tricks, loves being petted and sleeps at Good Night', async () => {
    const { dog } = await loadDog();
    const NavGrid = loadNav();
    const FLOOR = -3015;
    const nav = new NavGrid(
        { minX: -8000, maxX: 8000, minZ: -8000, maxZ: 8000 },
        150,
        FLOOR,
    );
    // A sofa in the middle of the room.
    nav.block({ minX: -2000, maxX: 2000, minZ: -1000, maxZ: 1000 }, 380);
    const bed = { x: -6000, z: -6000 };
    nav.surface(
        { minX: -6600, maxX: -5400, minZ: -6600, maxZ: -5400 },
        FLOOR + 230,
    );
    dog.nav = nav;
    dog.spots = {
        bed,
        bowl: { x: 6000, z: -6000 },
        haunts: [
            { x: 5000, z: 5000 },
            { x: -5000, z: 5000 },
            { x: 0, z: -5000 },
        ],
        looks: [null, null, null],
        shoes: { x: 4000, z: 0 },
        window: { stand: { x: -7000, z: 0 }, look: { x: -8000, z: 0 } },
        door: { stand: { x: 7000, z: 0 }, look: { x: 8000, z: 0 } },
    };
    let seed = 7;
    dog.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    dog.group.position.set(0, FLOOR, 5000);
    const moods = new Set();
    const clips = new Set();
    let inFurniture = 0;
    for (let i = 0; i < 20 * 600; i++) {
        dog.update(1 / 20, false);
        const p = dog.group.position;
        if (!nav.free(p.x, p.z) && !dog.lying) {
            inFurniture++;
        }
        moods.add(dog.mood);
        clips.add(dog.current.getClip().name);
    }
    assert.equal(inFurniture, 0, 'never walks through furniture');
    for (const mood of ['wandering', 'idle']) assert.ok(moods.has(mood), mood);
    assert.ok(clips.has('Walk'));
    // Each routine plays through to the end.
    const finish = (start, limit = 120) => {
        dog.interrupt(false);
        dog.lying = dog.asleep = false;
        start();
        const seen = new Set();
        for (
            let t = 0;
            t < limit && (dog.queue.length || dog.step);
            t += 1 / 20
        ) {
            dog.update(1 / 20, false);
            if (dog.step)
                seen.add(
                    dog.step.kind + (dog.step.clip ? ':' + dog.step.clip : ''),
                );
        }
        return seen;
    };
    const eating = finish(() => dog.eat());
    assert.ok(eating.has('pose:Eating'), 'eats from his bowl');
    const bowl = dog.spots.bowl;
    assert.ok(
        Math.hypot(
            dog.group.position.x - bowl.x,
            dog.group.position.z - bowl.z,
        ) < 1200,
        'standing at the bowl',
    );
    const nap = finish(() => dog.goToBed(3));
    assert.ok(
        nap.has('lie') && nap.has('spin') && nap.has('rise'),
        'turns, lies down, gets up',
    );
    assert.ok(
        Math.hypot(dog.group.position.x - bed.x, dog.group.position.z - bed.z) <
            200,
        'in his bed',
    );
    assert.ok(dog.group.position.y > FLOOR + 150, 'up on the cushion');
    for (const [name, start, clip] of [
        ['zoomies', () => dog.zoomies(), 'pose:Gallop_Jump'],
        ['tail chase', () => dog.chaseTail(), 'spin'],
        ['play dead', () => dog.playDead(), 'lie'],
        ['shoe pounce', () => dog.pounceShoes(), 'pose:Attack'],
        ['window', () => dog.watchWindow(), 'pose:Idle'],
        ['door', () => dog.waitAtDoor(), 'pose:Idle'],
    ])
        assert.ok(finish(start).has(clip), `${name} plays`);
    // The shoes: his paws land on one, then the other; a click sets him on
    // them at a run, but not twice at once.
    const hits = [];
    dog.onShoe = (which) => hits.push(which);
    finish(() => dog.pounceShoes());
    assert.deepEqual(hits, [0, 1]);
    finish(() => {
        assert.equal(dog.teaseShoes(), true);
        assert.ok(dog.queue.some((step) => step.gallop));
        dog.mood = 'playing';
        assert.equal(dog.teaseShoes(), false);
    });
    assert.equal(hits.length, 4);
    assert.equal(dog.lying, false, 'back on his feet after playing dead');
    // Petting: tail wags and he leans in; five pets in a row set off zoomies.
    const camera = new THREE.Vector3(0, 5000, 12000);
    const tail = dog.tail[1];
    const before = tail.quaternion.clone();
    assert.equal(dog.pet(camera, false), 'lean');
    dog.update(1 / 20, false);
    dog.update(1 / 20, false);
    assert.ok(tail.quaternion.angleTo(before) > 0.01, 'tail wags');
    assert.ok(dog.petting > 0);
    for (let i = 0; i < 3; i++) dog.pet(camera, false);
    assert.equal(dog.pet(camera, false), 'zoomies', 'five quick pets: zoomies');
    // Good Night: he goes to bed and stays asleep; petting him there only
    // gets a sleepy wag; morning gets him up.
    dog.goodNight(true);
    for (let t = 0; t < 60 && !dog.asleep; t += 1 / 20)
        dog.update(1 / 20, false);
    assert.ok(dog.asleep && dog.lying, 'asleep at Good Night');
    assert.ok(
        Math.hypot(dog.group.position.x - bed.x, dog.group.position.z - bed.z) <
            200,
    );
    assert.equal(dog.pet(camera, false), 'sleepy');
    for (let t = 0; t < 30; t += 1 / 20) dog.update(1 / 20, false);
    assert.ok(dog.asleep, 'stays asleep until the room wakes');
    dog.hop(false);
    assert.ok(dog.lying, 'music does not make him hop out of bed');
    dog.goodNight(false);
    // He uncurls, then stands: about three seconds.
    for (let t = 0; t < 4; t += 1 / 20) dog.update(1 / 20, false);
    assert.ok(!dog.lying && !dog.asleep && !dog.down, 'up in the morning');
    // Chat still opens from his name label, once.
    dog.greet(camera, false);
    let opened = 0;
    for (let i = 0; i < 300; i++) opened += Number(dog.update(1 / 60, false));
    assert.equal(opened, 1);
});

test('Begu fetches the kicked football and noses it back without crossing furniture', async () => {
    const { dog } = await loadDog();
    const NavGrid = loadNav();
    const FLOOR = -3015;
    const nav = new NavGrid(
        { minX: -8000, maxX: 8000, minZ: -8000, maxZ: 8000 },
        150,
        FLOOR,
    );
    nav.block({ minX: -2000, maxX: 2000, minZ: -1000, maxZ: 1000 }, 380);
    dog.nav = nav;
    dog.spots = {
        bed: { x: -6000, z: -6000 },
        bowl: { x: 6000, z: -6000 },
        haunts: [],
    };
    dog.group.position.set(-4000, FLOOR, 4000);
    // A stand-in ball that rolls to a stop at a far spot.
    const ball = {
        at: { x: -3000, z: 3000 },
        speed: 0,
        rolling: 0,
        carried: false,
        dropped: null,
        get position() {
            return { ...this.at };
        },
        carry(to) {
            this.carried = true;
            this.at = { ...to };
        },
        drop(dx = 0, dz = 0) {
            this.carried = false;
            this.dropped = { dx, dz };
        },
    };
    const home = { ...ball.at };
    assert.ok(dog.fetch(ball, home), 'awake, he goes for it');
    // The kick: over two seconds the ball rolls behind the sofa.
    const moods = new Set();
    const kinds = new Set();
    let inFurniture = 0;
    for (let t = 0; t < 60 && (dog.queue.length || dog.step); t += 1 / 20) {
        if (t < 2) {
            const k = t / 2;
            ball.at = { x: -3000 + 6000 * k, z: 3000 - 6500 * k };
            ball.speed = 3000 * (1 - k);
        } else if (!ball.carried) ball.speed = 0;
        dog.update(1 / 20, false);
        moods.add(dog.mood);
        if (dog.step) kinds.add(dog.step.kind);
        const p = dog.group.position;
        if (!nav.free(p.x, p.z)) inFurniture++;
    }
    assert.equal(inFurniture, 0, 'never runs through the sofa');
    assert.ok(moods.has('fetching'));
    for (const kind of ['chase', 'walk'])
        assert.ok(kinds.has(kind), `${kind} step`);
    assert.ok(ball.dropped, 'lets go of it at the end');
    assert.ok(
        Math.hypot(ball.at.x - home.x, ball.at.z - home.z) < 2000,
        'brought back to where it was kicked from',
    );
    // At Good Night he stays in bed.
    dog.goodNight(true);
    assert.equal(dog.fetch(ball, home), false);
});

/** His posed skin, in room units around the spot he stands on. */
function posed(dog) {
    dog.group.updateMatrixWorld(true);
    const points = [];
    dog.model.traverse((mesh) => {
        if (!mesh.isSkinnedMesh) return;
        mesh.skeleton.update();
        const { count } = mesh.geometry.attributes.position;
        const v = new THREE.Vector3();
        for (let i = 0; i < count; i += 3) {
            v.fromBufferAttribute(mesh.geometry.attributes.position, i);
            mesh.boneTransform(i, v);
            points.push(dog.group.worldToLocal(mesh.localToWorld(v)).clone());
        }
    });
    return points;
}

test('Begu lies down, curls up in his bed and gets up again without a jump', async () => {
    const { dog } = await loadDog();
    dog.nav = {
        heightAt: () => dog.floor,
        free: () => true,
        path: () => [],
        clearance: () => 9999,
    };
    const dt = 1 / 30;
    // Every frame of a routine: how far the fastest point of him moves.
    let last = null;
    const run = (seconds, until = () => false) => {
        let fastest = 0;
        for (let t = 0; t < seconds && !until(); t += dt) {
            dog.update(dt, false);
            const now = posed(dog);
            if (last)
                now.forEach((p, i) => {
                    fastest = Math.max(fastest, p.distanceTo(last[i]));
                });
            last = now;
        }
        return fastest;
    };
    const low = () => Math.min(...last.map((p) => p.y));
    dog.queue = [{ kind: 'lie', seconds: Infinity }];
    assert.ok(run(3) < 230, 'down smoothly');
    assert.equal(dog.current.getClip().name, 'Lie_Idle');
    assert.ok(dog.lying && !dog.asleep && dog.down === 1);
    assert.ok(dog.headPosition().y - dog.group.position.y > 700, 'head up');
    assert.ok(low() > -80, `rests on the floor, not in it (${low()})`);
    // Asleep: curled round his spot, small enough for his bed (0.65 m).
    dog.step = { kind: 'lie', seconds: Infinity, sleep: true };
    assert.ok(run(4) < 230, 'curls up smoothly');
    assert.equal(dog.current.getClip().name, 'Sleep');
    assert.ok(dog.asleep && dog.down === 2);
    const size = new THREE.Box3().setFromPoints(last);
    const middle = size.getCenter(new THREE.Vector3());
    assert.ok(Math.hypot(middle.x, middle.z) < 60, 'in the middle of it');
    const wide = size.getSize(new THREE.Vector3());
    assert.ok(wide.x < 0.65 * 3300 && wide.z < 0.65 * 3300, 'fits his bed');
    assert.ok(size.max.y < 800 && low() > -80, 'flat out on it');
    // Woken, he gets up; changing his mind halfway, he goes back down.
    dog.step = { kind: 'rise' };
    assert.ok(run(0.6) < 230);
    assert.ok(dog.down > 1 && dog.down < 2);
    dog.step = { kind: 'lie', seconds: Infinity, sleep: true };
    assert.ok(run(1.5) < 230, 'turns round halfway without a jump');
    assert.equal(dog.down, 2);
    dog.step = { kind: 'rise' };
    assert.ok(run(5, () => !dog.lying) < 230, 'gets up smoothly');
    assert.equal(dog.down, 0);
    // The shadow under him: narrow standing, round and dark curled up.
    const standing = dog.contact();
    dog.down = 2;
    const curled = dog.contact();
    assert.ok(standing.width < standing.length / 2);
    assert.equal(curled.width, curled.length);
    assert.ok(curled.dark > standing.dark);
});
