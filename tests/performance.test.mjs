import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(file, stub = require) {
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
    )((name) => (name === 'three' ? THREE : stub(name)), exports);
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
        // iPhone: masked GPU, no deviceMemory, and Safari says 4 cores.
        [{ touch: true, screen: 390, cores: 4, gpu: 'Apple GPU' }, 'medium'],
        // Pixel 9 and a UHD 770 desktop, as Firefox names them.
        [
            {
                touch: true,
                screen: 412,
                cores: 8,
                gpu: 'Mali-T760, or similar',
            },
            'medium',
        ],
        [
            {
                cores: 16,
                gpu: 'ANGLE (Intel, Intel(R) HD Graphics 400 Direct3D11 vs_5_0 ps_5_0), or similar',
            },
            'medium',
        ],
        // Pixel 10, and the old chips that share its maker.
        [
            {
                touch: true,
                screen: 412,
                cores: 8,
                memory: 8,
                gpu: 'PowerVR D-Series DXT-48-1536',
            },
            'medium',
        ],
        [
            { touch: true, screen: 360, cores: 8, gpu: 'PowerVR Rogue GE8320' },
            'low',
        ],
        // Macs: Safari hides the chip, Firefox calls them all M1.
        [{ cores: 8, gpu: 'Apple GPU', astc: true }, 'high'],
        [{ cores: 8, gpu: 'Apple GPU', astc: false }, 'medium'],
        [{ cores: 10, gpu: 'Apple M1, or similar' }, 'high'],
        [
            {
                cores: 8,
                gpu: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
            },
            'medium',
        ],
        // Ryzen laptops' built-in graphics, and a real Radeon.
        [
            {
                cores: 12,
                memory: 8,
                gpu: 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)',
            },
            'medium',
        ],
        [
            {
                cores: 12,
                memory: 8,
                gpu: 'ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
            },
            'high',
        ],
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
    assert.equal(low.antialias, true, 'phones smooth edges on-chip');
    assert.equal(settingsFor('low', device({})).antialias, false);
    assert.ok(low.maxPixelRatio <= 1 && low.minPixelRatio < low.maxPixelRatio);
    assert.equal(low.shadowInterval, 0, 'shadows drawn once and kept');
    assert.equal(low.dynamicShadows, false);
    assert.equal(low.lights, 'minimal');
    assert.equal(low.preloadDesktop, false);
    const medium = settingsFor('medium', phone);
    // Smooth edges, and no climbing: it only warms the phone.
    assert.equal(medium.antialias, true);
    assert.equal(medium.maxPixelRatio, 1.5);
    assert.equal(medium.lights, 'key');
    // A 1080p laptop at 125% is not a phone.
    const laptop = settingsFor(
        'medium',
        device({ screen: 864, devicePixelRatio: 1.25 }),
    );
    assert.equal(laptop.antialias, true);
    assert.equal(laptop.preloadDesktop, true);
    assert.equal(laptop.maxPixelRatio, 1.25);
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
    // Hitches and tab switches are not load...
    for (let i = 0; i < 40; i++)
        assert.deepEqual([...run(400, 0.4), ...run(16.7, 0.4)], []);
    // ...but nothing else than that is: a browser without a GPU.
    const software = new Governor(settings.maxPixelRatio, settings);
    let least = settings.maxPixelRatio;
    for (let i = 0; i < 120; i++)
        least = software.frame(400)?.pixelRatio ?? least;
    assert.equal(least, settings.minPixelRatio);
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

/**
 * A visit as Quality.ts runs it: `cost` is the GPU's time (ms) for a
 * given pixel ratio, `cap` the shortest frame the browser allows.
 */
function visit(info, tier, cost) {
    const { Governor, lowerTier, settingsFor } = load('Utils/Quality.ts');
    let settings = settingsFor(tier, info);
    const governor = new Governor(settings.maxPixelRatio, settings);
    const changes = [];
    let now = 0;
    const run = (seconds, cap = 1000 / 60) => {
        for (const end = now + seconds * 1000; now < end; ) {
            // Frames wait for the next screen refresh.
            const ms = Math.ceil(cost(governor.pixelRatio) / cap - 1e-9) * cap;
            // Time.ts reads the clock in whole milliseconds.
            const change = governor.frame(
                Math.floor(now + ms) - Math.floor(now),
            );
            now += ms;
            if (change) changes.push(now / 1000);
            if (change?.tier && settings.tier !== 'low') {
                settings = settingsFor(lowerTier(settings.tier), info);
                governor.retier(settings);
            }
        }
        return [governor.pixelRatio, settings.tier];
    };
    return { run, governor, changes };
}

test('a browser capped at 30 fps keeps its resolution; a slow GPU still gives some up', () => {
    const { settingsFor } = load('Utils/Quality.ts');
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
        const { maxPixelRatio: max } = settingsFor(tier, info);
        const full = (now, message) =>
            assert.deepEqual(now, [max, tier], message);
        // 48 Hz: a laptop's screen saving power. 50 Hz is never quite 50.
        for (const cap of [capped, 1000 / 48, 1000 / 49.95]) {
            const quick = visit(info, tier, () => 5);
            assert.deepEqual(quick.run(10, cap), [max, tier], 'soon back');
            assert.deepEqual(quick.run(60, cap), [max, tier], 'and stays');
            full(quick.run(60), 'the cap ends');
        }
        // The cap ends halfway through the test: it climbs back up.
        const cut = visit(info, tier, () => 5);
        cut.run(4, capped);
        assert.ok(cut.governor.pixelRatio < max, 'being tested');
        full(cut.run(120), 'climbs back');
    }
    // It begins, or ends, partway through a window.
    for (const seconds of [10, 10.5, 11, 11.5]) {
        const late = visit(retina, 'high', () => 5);
        late.run(seconds);
        assert.deepEqual(late.run(seconds, capped), [2, 'high']);
        assert.deepEqual(late.run(20), [2, 'high']);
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

test('the governor settles at the highest resolution that holds 60 fps', () => {
    const { settingsFor } = load('Utils/Quality.ts');
    const retina = device({ devicePixelRatio: 2 });
    const phone = device({ touch: true, screen: 390, devicePixelRatio: 3 });
    let tried = 0;
    for (const [info, tier] of [
        [retina, 'high'],
        [retina, 'medium'],
        [phone, 'medium'],
    ])
        for (let fixed = 2; fixed <= 10; fixed += 2)
            for (let full = 14; full <= 50; full += 2) {
                // `full` ms at 2x, of which `fixed` whatever the resolution.
                const { minPixelRatio: min, maxPixelRatio: max } = settingsFor(
                    tier,
                    info,
                );
                const share = (full - fixed) / 4;
                const holds = Math.sqrt((1000 / 60 - fixed) / share);
                if (holds < min) continue; // a lower tier's job
                tried++;
                const { run, changes } = visit(
                    info,
                    tier,
                    (ratio) => fixed + share * ratio ** 2,
                );
                const [ratio, now] = run(180);
                const best = Math.min(holds, max);
                const what = `${tier} ${fixed}+${full}: ${ratio}, best ${best}`;
                assert.equal(now, tier, what);
                assert.ok(ratio > best / 1.11 && ratio < best * 1.11, what);
                assert.ok(changes.filter((t) => t > 120).length <= 2, what);
            }
    assert.ok(tried > 100);
});

test('one long frame in three is too slow, though most frames are quick', () => {
    const { Governor, settingsFor } = load('Utils/Quality.ts');
    const settings = settingsFor('high', device());
    const governor = new Governor(settings.maxPixelRatio, settings);
    for (let i = 0; i < 300; i++) governor.frame(i % 3 ? 16.7 : 33.3);
    assert.ok(governor.pixelRatio < settings.maxPixelRatio);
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

/** The room's Application with stand-ins for everything it starts. */
function application(parts = {}) {
    globalThis.window = {
        matchMedia: () => ({ matches: false }),
        addEventListener: (type, fn) => (window[type] = fn),
        location: { search: '' },
    };
    globalThis.document = {
        documentElement: { dataset: {} },
        timeline: { currentTime: 0 },
    };
    const made = [];
    const ticks = [];
    const calls = [];
    const { default: Application } = load('Application.ts', (name) => {
        const part = name.split('/').at(-1);
        return {
            default: class {
                static on() {}
                constructor() {
                    made.push(part);
                    Object.assign(
                        this,
                        { on() {}, update() {}, resize() {} },
                        parts[part],
                    );
                    if (part === 'Time') this.on = (_, fn) => ticks.push(fn);
                    if (part === 'Quality') {
                        this.onChange = () => undefined;
                        this.frame = (ms) => calls.push(['judge', ms]);
                    }
                    if (part === 'Camera')
                        this.createControls = () => undefined;
                    if (part === 'Renderer') {
                        if (parts.webgl === false) throw new Error('no WebGL');
                        this.ready = true;
                        this.rehearse = () => undefined;
                        this.update = () => calls.push(['draw']);
                    }
                }
            },
        };
    });
    const start = () => {
        const app = new Application();
        app.measuring = true;
        /** One refresh of the screen, `ms` after the last. */
        const tick = (ms) => {
            document.timeline.currentTime += ms;
            app.time.delta = ms;
            ticks.forEach((fn) => fn());
        };
        return { app, tick };
    };
    return { start, made, calls };
}

test('without WebGL nothing of the room is downloaded', () => {
    const { start, made } = application({ webgl: false });
    assert.throws(start, /no WebGL/);
    assert.ok(!made.includes('Resources'));
});

test('a frame is judged before it is drawn, and not at all while seated at the Mac', () => {
    const { start, calls } = application({
        Quality: { tier: 'high', device: { touch: false } },
    });
    const { app, tick } = start();
    tick(16);
    // A new resolution clears the canvas: the drawing has to come after.
    assert.deepEqual(calls.splice(0), [['judge', 16], ['draw']]);
    app.renderer.monitor = true;
    tick(16);
    assert.deepEqual(calls.splice(0), [['draw']]);
    // Nor while a lost GPU is away, or the room is being built again.
    app.renderer.monitor = false;
    for (const state of [{ lost: true }, { lost: false, ready: false }]) {
        Object.assign(app.renderer, state);
        tick(400);
        assert.deepEqual(calls.splice(0), [['draw']]);
    }
});

test('phones at 120 Hz draw 60 frames a second, and all of them under a finger', () => {
    const drawn = (hz, touch, tier, finger) => {
        const { start, calls } = application({
            Quality: { tier, device: { touch } },
        });
        const { tick } = start();
        const second = () => {
            calls.length = 0;
            for (let i = 0; i < hz; i++) tick(1000 / hz);
            return calls.filter(([what]) => what === 'draw').length;
        };
        if (!finger) {
            const frames = second();
            // The time that passed is all accounted for.
            const judged = calls.filter(([what]) => what === 'judge');
            const total = judged.reduce((sum, [, ms]) => sum + ms, 0);
            assert.ok(Math.abs(total - 1000) < 20, `${total}`);
            return frames;
        }
        window.touchstart({ touches: [1], timeStamp: 0 });
        assert.equal(second(), hz, 'finger down');
        window.touchend({
            touches: [],
            timeStamp: document.timeline.currentTime,
        });
        assert.ok(second() > hz - 2, 'gliding to a stop');
        return second();
    };
    assert.equal(drawn(120, true, 'medium'), 60);
    assert.equal(drawn(120, true, 'medium', true), 60);
    assert.equal(drawn(90, true, 'medium'), 90);
    assert.equal(drawn(60, true, 'low'), 60);
    assert.equal(drawn(120, true, 'high'), 120);
    assert.equal(drawn(120, false, 'medium'), 120);
    // A resize clears the canvas: the next refresh is not skipped.
    const { start, calls } = application({
        Quality: { tier: 'medium', device: { touch: true } },
    });
    const { app, tick } = start();
    tick(1000 / 120);
    app.resize();
    calls.length = 0;
    tick(1000 / 120);
    assert.ok(calls.some(([what]) => what === 'draw'));
});

test('a phone redraws the mirror every third frame, but never shows a part it has not drawn', () => {
    const { default: Mirror } = load('World/Mirror.ts');
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1000, 3000));
    const scene = new THREE.Scene().add(glass);
    scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(35, 0.46, 40, 90000);
    let drawn = 0;
    let eye;
    const renderer = {
        outputEncoding: THREE.sRGBEncoding,
        shadowMap: {},
        getRenderTarget: () => null,
        setRenderTarget() {},
        getDrawingBufferSize: (size) => size.set(590, 1278),
        render: (_, from) => {
            drawn++;
            eye = from;
        },
    };
    /** Which of these frames redraw it, looking this far (radians) aside. */
    const frames = (mirror, turns) =>
        turns.map((turn) => {
            camera.position.set(0, 0, 9000);
            camera.rotation.y = turn;
            camera.updateMatrixWorld();
            drawn = 0;
            mirror.draw(scene, camera);
            return drawn;
        });
    const inView = [0, 0.01, 0.02, 0.03, 0.04, 0.05];
    const phone = new Mirror(glass, renderer, true, true);
    assert.deepEqual(frames(phone, inView), [1, 0, 0, 1, 0, 0]);
    // The screen ends 0.14 to either side: the glass runs off it. What comes
    // into view before the next picture is in this one already.
    frames(phone, [1, 0.17]);
    const shown = (x) =>
        Math.abs(
            new THREE.Vector3(x, 0, 0)
                .applyMatrix4(eye.matrixWorldInverse)
                .applyMatrix4(eye.projectionMatrix).x,
        ) <= 1;
    /** The last of the glass on screen, this far aside. */
    const last = (turn) => 9000 * Math.tan(-turn + 0.144);
    assert.ok(shown(last(0.17)) && shown(last(0.15)), 'ahead of the edge');
    assert.ok(!shown(last(0.1)), 'and no more than that');
    assert.deepEqual(frames(phone, [1, 1.1, 0]), [0, 0, 1], 'back at once');
    assert.deepEqual(frames(phone, [2, 0]), [0, 1], 'every time');
    const computer = new Mirror(glass, renderer, false, true);
    assert.deepEqual(frames(computer, inView), [1, 1, 1, 1, 1, 1]);
    const rest = frames(computer, [0.05, 0.05, 0.05, 0.05]);
    assert.equal(rest.filter(Boolean).length, 2, 'half of them at rest');
});

test('still furniture is drawn a quarter of the room at a time, and clicked piece by piece', () => {
    const { batchRoom, STILL } = load('Utils/StaticBatch.ts');
    const scene = new THREE.Scene();
    const brass = new THREE.MeshStandardMaterial();
    const add = (name, x, still = true) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), brass);
        mesh.name = name;
        mesh.position.x = x;
        mesh.userData.still = still;
        scene.add(mesh);
        return mesh;
    };
    const lamp = add('Lamp', 100);
    const handle = add('Handle', 150);
    const far = add('Far handle', -100);
    const moving = add('Record', 120, false);
    assert.equal(batchRoom(scene, { x: [0], z: [0] }), 1);
    const drawn = scene.children.filter((mesh) => mesh.layers.mask & 1);
    const whole = drawn.filter((mesh) => mesh.userData.whole);
    assert.deepEqual(
        drawn.filter((mesh) => !mesh.userData.whole),
        [far, moving],
    );
    assert.equal(whole.length, 1);
    assert.equal(whole[0].geometry.attributes.position.count, 48);
    // Rays that look for them find the piece, never the batch.
    const ray = new THREE.Raycaster(
        new THREE.Vector3(150, 0, 100),
        new THREE.Vector3(0, 0, -1),
    );
    scene.updateMatrixWorld(true);
    assert.equal(ray.intersectObjects(scene.children).length, 0);
    ray.layers.enable(STILL);
    assert.equal(ray.intersectObjects(scene.children)[0].object, handle);
    assert.ok(lamp.parent && !lamp.geometry.attributes.normal);
});

test('finishes that share their pictures are one draw, each in its own colour', () => {
    const { batchRoom, batchStatic } = load('Utils/StaticBatch.ts');
    const finish = (color, roughness, more = {}) => {
        const material = new THREE.MeshStandardMaterial({
            color,
            roughness,
            ...more,
        });
        material.userData.finish = true;
        return material;
    };
    const map = new THREE.Texture();
    const scene = new THREE.Scene();
    const add = (material) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
        mesh.userData.still = true;
        scene.add(mesh);
    };
    const lit = [];
    add(finish('#ff0000', 0.2, { metalness: 1 }));
    add(finish('#0000ff', 0.8));
    add(finish('#00ff00', 0.4, { map }));
    // Merging within a piece knows one material only.
    assert.equal(batchStatic(scene).merged, 0);
    assert.equal(
        batchRoom(scene, { x: [9], z: [9] }, true, (m) => lit.push(m)),
        1,
    );
    const [batch] = scene.children.filter((mesh) => mesh.userData.whole);
    assert.equal(lit[0], batch.material, 'and it gets the room’s light');
    // The odd one out is mixed where it stands: no shader of its own.
    const alone = scene.children.find((mesh) => mesh.material.map === map);
    assert.equal(alone.material, lit[1]);
    assert.ok(alone.material.userData.mixed && alone.material.normalMap);
    assert.equal(alone.geometry.attributes.finish.getX(0), 102);
    const { color, finish: own, uv } = batch.geometry.attributes;
    assert.equal(uv, undefined, 'no picture, no place in it');
    const at = (i) => [color.getX(i), color.getZ(i), own.getX(i), own.getY(i)];
    assert.deepEqual(at(0), [1, 0, 51, 255]);
    assert.deepEqual(at(24), [0, 1, 204, 0]);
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

test('a new resolution or window size is drawn at once, seated too', () => {
    const exports = load('Renderer.ts', () => ({ default: class {} }));
    const room = Object.create(exports.default.prototype);
    let cleared = 0;
    const instance = {
        getPixelRatio: () => 2,
        setPixelRatio: () => cleared++,
        setSize: () => cleared++,
    };
    Object.assign(room, {
        frame: 7,
        sizes: {},
        instance,
        cssInstance: instance,
        application: { quality: { pixelRatio: 2 } },
    });
    room.applyQuality({});
    assert.deepEqual([room.frame, cleared], [7, 0], 'nothing to do');
    room.application.quality.pixelRatio = 1.5;
    room.applyQuality({});
    assert.deepEqual([room.frame, cleared], [0, 1]);
    room.frame = 7;
    room.resize();
    assert.equal(room.frame, 0);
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
    const properties = { get: (material) => own.get(material) ?? {} };
    // A material's program, asked for the way three.js does.
    const ask = (material) => {
        const uniforms = new Uniforms(gl, { asked: 0 });
        const program = {
            program: { asked: 0 },
            getUniforms: () => uniforms,
            getAttributes: () => (program.read = true),
        };
        programs.push(program);
        own.set(material, {
            currentProgram: program,
            uniforms: { 0: {}, 2: {} },
            uniformsList: [],
        });
        properties.get(material);
    };
    for (let i = 0; i < 5; i++)
        scene.add(
            new THREE.Mesh(
                new THREE.BufferGeometry(),
                new THREE.MeshBasicMaterial(),
            ),
        );
    let drawn = 0;
    const order = [];
    const maps = new THREE.MeshBasicMaterial();
    const room = Object.create(exports.default.prototype);
    Object.assign(room, {
        scene,
        camera: { instance: new THREE.PerspectiveCamera() },
        ready: false,
        application: {
            world: {
                environment: {
                    prepare: () => ask(maps),
                    studio: () => order.push('studio'),
                    lighting() {
                        assert.equal(own.get(maps).uniformsList.length, 2);
                        order.push('light');
                    },
                },
            },
        },
        instance: {
            resetState() {},
            shadowMap: {},
            info: { programs },
            properties,
            getContext: () => gl,
            initTexture() {},
            setRenderTarget() {},
            compile: () =>
                scene.children.forEach(({ material }) => ask(material)),
            render: (_, camera) => {
                drawn++;
                for (const { uniformsList } of own.values())
                    assert.equal(uniformsList.length, 2, 'real by now');
                assert.ok(programs.every(({ read }) => read));
                const shown = scene.children.filter((mesh) =>
                    mesh.layers.test(camera.layers),
                );
                order.push(shown.length);
            },
        },
    });
    await room.warmUp();
    assert.equal(waited, 0);
    // One shader, then two, then the rest; and the whole room at the end.
    assert.deepEqual(order, ['studio', 'light', 1, 2, 2, 5]);
    assert.ok(scene.children.every((mesh) => mesh.frustumCulled));
    assert.ok(scene.children.every((mesh) => mesh.layers.mask === 1));
    assert.deepEqual([room.ready, events], [true, ['roomReady']]);

    // The GPU is lost: everything again, once it is back. Before the start...
    const again = async (lose) => {
        Object.assign(room, { ready: false, lost: false });
        order.length = 0;
        const losses = room.losses;
        const back = () => (room.lost = false);
        lose(() => {
            room.lost = true;
            room.losses++;
            return back;
        });
        await room.warmUp();
        assert.ok(room.ready && !room.lost && room.losses > losses);
        assert.equal(order.at(-1), 5, 'the whole room was drawn');
        return order.filter((step) => step === 'light').length;
    };
    room.losses = 0;
    room.instance.render = (_, camera) =>
        order.push(
            scene.children.filter((mesh) => mesh.layers.test(camera.layers))
                .length,
        );
    assert.equal(await again((lose) => setTimeout(lose(), 10)), 1);
    // ...and gone and back between two looks at the shaders.
    const { compile } = room.instance;
    assert.equal(
        await again((lose) => {
            room.instance.compile = (...all) => {
                room.instance.compile = compile;
                compile(...all);
                setTimeout(() => lose()(), 5);
            };
        }),
        2,
    );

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
