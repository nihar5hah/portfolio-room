import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(path, stubs = {}) {
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL(`../src/Application/${path}`, import.meta.url),
                'utf8',
            ),
            {
                compilerOptions: {
                    module: ts.ModuleKind.CommonJS,
                    target: ts.ScriptTarget.ES2022,
                },
            },
        ).outputText,
    )((name) => (name === 'three' ? THREE : (stubs[name] ?? {})), exports);
    return exports;
}
const seeded = (s) => () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
};
const context = () => {
    const drawn = [];
    const ctx = new Proxy(
        { drawn },
        {
            get: (t, key) =>
                key in t
                    ? t[key]
                    : (...args) => {
                          drawn.push([key, ...args]);
                          if (key === 'measureText') return { width: 9 };
                          if (key === 'getImageData')
                              return { data: [90, 40, 120, 255] };
                      },
        },
    );
    return ctx;
};
const page = () => {
    const keys = [];
    globalThis.document = {
        addEventListener: (type, fn) => type === 'keydown' && keys.push(fn),
        createElement: () => {
            const ctx = context();
            return { ctx, getContext: () => ctx };
        },
    };
    return keys;
};

test('Begu can always get past what comes, and does run into it', () => {
    const { BeguRun } = load('World/DeskMonitor.ts');
    for (let seed = 1; seed <= 20; seed++) {
        const run = new BeguRun(seeded(seed * 977));
        let most = 0;
        // Two minutes of someone who jumps in time.
        for (let i = 0; i < 7200 && !run.over; i++) {
            const next = run.things.find(({ x, w }) => x + w > 44);
            if (next && next.x - 72 < run.speed * 0.1) run.jump();
            run.step(1 / 60);
            most = Math.max(most, run.things.length);
        }
        assert.ok(!run.over, `seed ${seed}: over at ${run.metres} m`);
        assert.ok(run.metres > 500 && most > 0);
        const idle = new BeguRun(seeded(seed * 977));
        for (let i = 0; i < 1200; i++) idle.step(1 / 60);
        assert.ok(idle.over, 'standing still is no way to win');
    }
});

test('the desk monitor shows code, plays when asked, and goes back', () => {
    globalThis.matchMedia = () => ({ matches: false });
    const keys = page();
    const code = new THREE.Texture();
    const { default: DeskMonitor } = load('World/DeskMonitor.ts', {
        './Prints': { codeScreen: () => code },
    });
    const material = new THREE.MeshBasicMaterial();
    const monitor = new DeskMonitor(material);
    const space = (target) => {
        let taken = false;
        keys[0]({
            code: 'Space',
            target,
            preventDefault: () => (taken = true),
        });
        return taken;
    };
    monitor.update(16);
    assert.equal(material.map, code);
    assert.equal(space(), false, 'space is not its key until it plays');
    // Clicked in the Mac before: its page has the keyboard, and would scroll.
    let let_go = 0;
    document.activeElement = { tagName: 'IFRAME', blur: () => let_go++ };
    monitor.start();
    assert.equal(let_go, 1, 'the game takes the keyboard');
    document.activeElement = { tagName: 'BODY', blur: () => let_go++ };
    monitor.jump();
    assert.equal(let_go, 1);
    assert.ok(monitor.playing && material.map !== code);
    assert.equal(space({ closest: () => true }), false, 'nor while typing');
    monitor.update(16);
    assert.equal(space(), true);
    monitor.update(16);
    assert.ok(monitor.run.up > 0, 'space jumps');
    monitor.run.over = true;
    monitor.update(16);
    monitor.start();
    assert.ok(!monitor.playing, 'a late jump does not start it again');
    for (let i = 0; i < 180; i++) monitor.update(50);
    assert.equal(material.map, code, 'left alone, it is a monitor again');
    assert.equal(monitor.run, null);
});

test('a poster keeps its size on a phone, so its cover fits', () => {
    page();
    const { albumPoster } = load('World/Prints.ts');
    const cover = new THREE.Texture();
    const { map, paint } = albumPoster('yeezus', cover);
    const { shrinkTextures } = load('World/World.ts', {
        '../Application': { default: class {} },
    });
    const room = new THREE.Group();
    room.add(
        new THREE.Mesh(
            new THREE.PlaneGeometry(),
            new THREE.MeshStandardMaterial({ map }),
        ),
    );
    shrinkTextures(room, {
        tier: 'medium',
        device: { touch: true, screen: 393 },
    });
    assert.equal(paint(), false, 'its cover is still on its way');
    cover.image = { width: 600, height: 600 };
    assert.equal(paint(), true);
    const { width, height, ctx } = map.image;
    const art = ctx.drawn.filter(([what]) => what === 'drawImage').pop();
    const [, , x, y, w, h] = art;
    assert.ok(
        x + w < width && y + h < height,
        `a cover of ${w} on a sheet of ${width}`,
    );
});

test('the steam rises from the mug, wherever that stands', () => {
    const scene = new THREE.Scene();
    const mug = new THREE.Object3D();
    mug.name = 'Desk mug';
    mug.position.set(120, -450, -4000);
    scene.add(mug);
    const app = { scene, resources: {}, time: {} };
    const { default: CoffeeSteam } = load('World/CoffeeSteam.ts', {
        '../Application': {
            default: class {
                constructor() {
                    return app;
                }
            },
        },
    });
    const { mesh } = new CoffeeSteam().model;
    assert.deepEqual([mesh.position.x, mesh.position.z], [120, -4000]);
    const foot = mesh.position.y - 350;
    assert.ok(foot > -450 && foot < -100, 'out of its mouth');
});
