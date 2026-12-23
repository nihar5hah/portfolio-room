import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(file) {
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL(`../src/Application/${file}`, import.meta.url),
                'utf8',
            ),
            {
                compilerOptions: {
                    module: ts.ModuleKind.CommonJS,
                    target: ts.ScriptTarget.ES2022,
                },
            },
        ).outputText,
    )((name) => (name === 'three' ? THREE : require(name)), exports);
    return exports;
}

const device = (over) => ({
    touch: false,
    screen: 1440,
    devicePixelRatio: 2,
    webgl2: true,
    ...over,
});

test('the starting tier fits the device: budget phones low, phones and laptops medium, strong desktops high', () => {
    const { detectTier } = load('Utils/Quality.ts');
    const cases = [
        // Budget Android: Mali-G52, 4 cores, 3 GB.
        [
            {
                touch: true,
                screen: 393,
                cores: 4,
                memory: 3,
                gpu: 'Mali-G52 MC2',
            },
            'low',
        ],
        // 2 GB of memory, whatever the GPU.
        [{ touch: true, screen: 400, cores: 8, memory: 2 }, 'low'],
        [{ gpu: 'Google SwiftShader' }, 'low'],
        [{ saveData: true, gpu: 'Apple M4' }, 'low'],
        [{ webgl2: false }, 'low'],
        // Mid-range Android: Adreno 640, 8 cores.
        [
            {
                touch: true,
                screen: 412,
                cores: 8,
                memory: 8,
                gpu: 'Adreno (TM) 640',
            },
            'medium',
        ],
        // iPhone: masked GPU, no deviceMemory.
        [{ touch: true, screen: 390, cores: 6, gpu: 'Apple GPU' }, 'medium'],
        // Laptop on integrated Intel graphics.
        [
            {
                cores: 8,
                memory: 8,
                gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)',
            },
            'medium',
        ],
        [
            {
                cores: 10,
                memory: 16,
                gpu: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)',
            },
            'high',
        ],
        [
            {
                cores: 16,
                memory: 32,
                gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)',
            },
            'high',
        ],
    ];
    for (const [info, tier] of cases)
        assert.equal(detectTier(device(info)), tier, JSON.stringify(info));
});

test('each tier trades resolution, shadows, lights and effects', () => {
    const { settingsFor } = load('Utils/Quality.ts');
    const phone = device({ touch: true, screen: 390, devicePixelRatio: 3 });
    const low = settingsFor('low', phone);
    assert.equal(low.antialias, false);
    assert.ok(low.maxPixelRatio <= 1 && low.minPixelRatio < low.maxPixelRatio);
    assert.equal(low.shadowInterval, 0, 'shadows drawn once and kept');
    assert.equal(low.dynamicShadows, false);
    assert.equal(low.lights, 'minimal');
    assert.equal(low.preloadDesktop, false);
    const medium = settingsFor('medium', phone);
    assert.ok(medium.maxPixelRatio <= 1.25);
    assert.equal(medium.lights, 'key');
    const high = settingsFor('high', device({ devicePixelRatio: 1.25 }));
    assert.equal(high.antialias, true);
    assert.equal(high.lights, 'all');
    // Retina laptops: the screen's own density instead of MSAA.
    const retina = settingsFor('high', device({ devicePixelRatio: 2 }));
    assert.equal(retina.antialias, false);
    assert.equal(retina.maxPixelRatio, 2);
    const retinaMedium = settingsFor('medium', device({ devicePixelRatio: 2 }));
    assert.equal(retinaMedium.antialias, false);
    assert.equal(retinaMedium.maxPixelRatio, 1.5);
    // Phones keep MSAA (resolved on-chip) at a capped density.
    const highPhone = settingsFor('high', phone);
    assert.equal(highPhone.antialias, true);
    assert.equal(highPhone.maxPixelRatio, 1.5);
    assert.ok(high.shadowMapSize >= low.shadowMapSize);
    // Never above the screen's own density.
    assert.equal(
        settingsFor('high', device({ devicePixelRatio: 1 })).maxPixelRatio,
        1,
    );
});

test('the governor lowers resolution first, then the tier, and recovers slowly', () => {
    const { Governor, settingsFor } = load('Utils/Quality.ts');
    const settings = settingsFor('high', device({ devicePixelRatio: 2 }));
    const governor = new Governor(settings.maxPixelRatio, settings);
    const run = (ms, seconds) => {
        const changes = [];
        for (let t = 0; t < seconds * 1000; t += ms) {
            const change = governor.frame(ms);
            if (change) changes.push(change);
        }
        return changes;
    };
    // Hitches and tab switches are not load.
    assert.deepEqual(run(400, 20), []);
    const slow = run(40, 30);
    const ratios = slow.filter((c) => c.pixelRatio).map((c) => c.pixelRatio);
    assert.ok(ratios.length >= 2, 'steps resolution down');
    for (let i = 1; i < ratios.length; i++)
        assert.ok(ratios[i] < ratios[i - 1]);
    assert.equal(ratios.at(-1), settings.minPixelRatio);
    assert.ok(
        slow.findIndex((c) => c.tier) > slow.findIndex((c) => c.pixelRatio),
        'only then asks for a lower tier',
    );
    // A fast device: up again, but only after several good windows.
    governor.retier(settings);
    const before = governor.pixelRatio;
    assert.deepEqual(run(10, 5), [], 'no instant see-saw');
    const up = run(10, 30);
    assert.ok(up.length && governor.pixelRatio > before);
    assert.ok(governor.pixelRatio <= settings.maxPixelRatio);
    // Steady 60 fps: nothing changes.
    governor.retier(settings);
    governor.pixelRatio = settings.maxPixelRatio;
    assert.deepEqual(run(16.7, 20), []);
});

test('a browser capped at 30 fps keeps its resolution; a slow GPU still gives some up', () => {
    const { Governor, lowerTier, settingsFor } = load('Utils/Quality.ts');
    /**
     * A visit as Quality.ts runs it: `cost` is the GPU's time (ms) for a
     * given pixel ratio, `cap` the shortest frame the browser allows.
     */
    const visit = (info, tier, cost) => {
        let settings = settingsFor(tier, info);
        const governor = new Governor(settings.maxPixelRatio, settings);
        const run = (seconds, cap = 1000 / 60) => {
            for (let t = 0; t < seconds * 1000; ) {
                // Frames wait for the next screen refresh.
                const ms =
                    Math.ceil(cost(governor.pixelRatio) / cap - 1e-9) * cap;
                t += ms;
                if (governor.frame(ms)?.tier && settings.tier !== 'low') {
                    settings = settingsFor(lowerTier(settings.tier), info);
                    governor.retier(settings);
                }
            }
            return [governor.pixelRatio, settings.tier];
        };
        return { run, governor };
    };
    const capped = 1000 / 30;
    const retina = device({ devicePixelRatio: 2 });
    const monitor = device({ devicePixelRatio: 1 });
    const phone = device({ touch: true, screen: 390, devicePixelRatio: 3 });
    for (const [info, tier] of [
        [retina, 'high'],
        [monitor, 'high'],
        [phone, 'medium'],
        [phone, 'low'],
    ]) {
        const start = settingsFor(tier, info).maxPixelRatio;
        const quick = visit(info, tier, () => 5);
        assert.deepEqual(quick.run(10, capped), [start, tier], 'soon back');
        assert.deepEqual(quick.run(60, capped), [start, tier], 'and stays');
        assert.deepEqual(quick.run(60), [start, tier], 'the cap ends');
        // The cap ends halfway through the test: it climbs back up.
        const cut = visit(info, tier, () => 5);
        cut.run(4, capped);
        assert.ok(cut.governor.pixelRatio < start, 'being tested');
        assert.deepEqual(cut.run(120), [start, tier]);
    }
    // 30 ms of pixels at full resolution, shown every other refresh: the
    // same 33.3 ms, but fewer pixels help.
    const slow = visit(retina, 'high', (r) => 30 * (r / 2) ** 2);
    const [ratio, tier] = slow.run(60);
    assert.ok(ratio < 1.7 && tier === 'high', `${ratio} ${tier}`);
    // Even a GPU with a large fixed cost is not mistaken for a cap.
    const fixed = visit(retina, 'high', (r) => 8 + 22 * (r / 2) ** 2);
    assert.ok(fixed.run(60)[0] < 1.7);
    // A 1x screen has little to give: it goes to its floor, then a tier down.
    const old = visit(monitor, 'high', (r) => 30 * r ** 2);
    assert.notEqual(old.run(60)[1], 'high');
    // Capped, and then too slow even for that: it steps down after all.
    let work = 5;
    const later = visit(retina, 'high', () => work);
    later.run(20, capped);
    work = 60;
    assert.ok(later.run(20, capped)[0] < 2);
});

test('quality honours ?quality=, reports changes and never drops below low', () => {
    const { default: Quality } = load('Utils/Quality.ts');
    const strong = device({ cores: 16, memory: 32, gpu: 'NVIDIA GeForce' });
    const forced = new Quality(strong, '?quality=low');
    assert.equal(forced.tier, 'low');
    const q = new Quality(strong, '');
    assert.equal(q.tier, 'high');
    const seen = [];
    q.onChange((s) => seen.push(s.tier));
    for (let i = 0; i < 60 * 120; i++) q.frame(60);
    assert.ok(seen.includes('medium') && seen.includes('low'));
    assert.equal(q.tier, 'low');
    const pinned = new Quality(strong, '?quality=high');
    for (let i = 0; i < 60 * 60; i++) pinned.frame(60);
    assert.equal(pinned.tier, 'high', 'a forced tier stays put');
    assert.ok(pinned.pixelRatio < pinned.settings.maxPixelRatio);
});

test('static batching merges a group’s unnamed pieces per material and keeps everything else', () => {
    const { batchStatic } = load('Utils/StaticBatch.ts');
    const wood = new THREE.MeshStandardMaterial();
    const brass = new THREE.MeshStandardMaterial();
    const glass = new THREE.MeshStandardMaterial({ transparent: true });
    const room = new THREE.Group();
    const shelf = new THREE.Group();
    shelf.name = 'Bookshelf';
    shelf.position.set(1000, 0, 0);
    room.add(shelf);
    const box = (material, x, name = '') => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(100, 20, 100),
            material,
        );
        mesh.position.set(x, 50, 0);
        mesh.castShadow = true;
        mesh.name = name;
        shelf.add(mesh);
        return mesh;
    };
    for (let i = 0; i < 5; i++) box(wood, i * 150);
    const label = box(wood, 900, 'Shelf label');
    box(brass, 1100);
    box(glass, 1300);
    box(glass, 1500);
    const mirrored = box(wood, 1700);
    mirrored.scale.x = -1;
    room.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(shelf);
    const result = batchStatic(room);
    assert.deepEqual(result, { merged: 5, batches: 1, saved: 4 });
    room.updateMatrixWorld(true);
    assert.equal(shelf.children.length, 6, '5 → 1, the rest untouched');
    assert.ok(shelf.children.includes(label), 'named pieces are kept');
    assert.ok(shelf.children.includes(mirrored), 'mirrored pieces are kept');
    const batch = shelf.children.find((c) => c.userData.batched === 5);
    assert.equal(batch.material, wood);
    assert.ok(batch.castShadow);
    assert.ok(
        new THREE.Box3().setFromObject(shelf).equals(bounds),
        'nothing moved',
    );
    // A click on a merged piece still lands in its group.
    const ray = new THREE.Raycaster(
        new THREE.Vector3(1000 + 300, 1000, 0),
        new THREE.Vector3(0, -1, 0),
    );
    const hit = ray.intersectObject(room, true)[0];
    assert.equal(hit.object, batch);
    assert.equal(hit.object.parent, shelf);
});

test('every shader is asked for at once, none is waited for, and a lost or broken GPU is noticed', async () => {
    const events = [];
    const exports = {};
    const source = fs.readFileSync(
        new URL('../src/Application/Renderer.ts', import.meta.url),
        'utf8',
    );
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    });
    new Function('require', 'exports', outputText)(
        (name) =>
            name === 'three'
                ? { ...THREE, ShaderChunk: { ...THREE.ShaderChunk } }
                : name.endsWith('EventBus')
                  ? { default: { on() {}, dispatch: (e) => events.push(e) } }
                  : { default: class {}, CSS3DRenderer: class {} },
        exports,
    );
    const UNIFORMS = 35718,
        BUILT = 37297;
    let waited = 0;
    const gl = {
        ACTIVE_UNIFORMS: UNIFORMS,
        flush() {},
        getExtension: () => ({ COMPLETION_STATUS_KHR: BUILT }),
        getProgramParameter: (program, what) => {
            if (what === BUILT) return ++program.asked > 2;
            if (program.asked <= 2) waited++; // the driver would block here
            return 3;
        },
    };
    // three.js's own: reads the uniforms once, as soon as it is linked.
    class Uniforms {
        constructor(gl, program) {
            const count = gl.getProgramParameter(program, UNIFORMS);
            this.seq = Array.from({ length: count }, (_, id) => ({ id }));
        }
        static seqWithValue = (seq, values) =>
            seq.filter(({ id }) => id in values);
    }
    const scene = new THREE.Scene();
    const programs = [];
    const own = new Map();
    for (let i = 0; i < 5; i++)
        scene.add(
            new THREE.Mesh(
                new THREE.BufferGeometry(),
                new THREE.MeshBasicMaterial(),
            ),
        );
    let drawn = 0;
    const room = Object.create(exports.default.prototype);
    Object.assign(room, {
        scene,
        camera: {},
        ready: false,
        instance: {
            shadowMap: {},
            info: { programs },
            properties: { get: (material) => own.get(material) ?? {} },
            getContext: () => gl,
            initTexture() {},
            compile: () =>
                scene.children.forEach(({ material }) => {
                    const uniforms = new Uniforms(gl, { asked: 0 });
                    const program = {
                        program: { asked: 0 },
                        getUniforms: () => uniforms,
                    };
                    programs.push(program);
                    own.set(material, {
                        currentProgram: program,
                        uniforms: { 0: {}, 2: {} },
                        uniformsList: [],
                    });
                }),
            render: () => {
                drawn++;
                for (const { uniformsList } of own.values())
                    assert.equal(uniformsList.length, 2, 'real by now');
            },
        },
    });
    await room.warmUp();
    assert.equal(waited, 0);
    assert.equal(drawn, 1);
    assert.deepEqual([room.ready, events], [true, ['roomReady']]);

    // The GPU is lost halfway: everything again, once it is back.
    Object.assign(room, { ready: false, losses: 0 });
    room.instance.render = () => {
        if (room.losses++ === 0) {
            room.lost = true;
            setTimeout(() => (room.lost = false), 10);
        } else room.losses--;
        drawn++;
    };
    drawn = 0;
    await room.warmUp();
    assert.deepEqual([drawn, room.ready], [2, true]);

    // A room that cannot be drawn says so instead of letting anyone in.
    Object.assign(room, { ready: false });
    room.instance.render = () => {
        throw new Error('no');
    };
    const log = console.error;
    console.error = () => undefined;
    await room.warmUp();
    console.error = log;
    assert.equal(room.ready, false);
    assert.equal(events.at(-1), 'resourceError');
});
