import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const cache = {};
function load(file) {
    if (cache[file]) return cache[file];
    const exports = (cache[file] = {});
    const source = fs.readFileSync(
        new URL(`../src/Application/${file}`, import.meta.url),
        'utf8',
    );
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    });
    new Function('require', 'exports', outputText)((name) => {
        if (name === 'three') return THREE;
        if (name === './DayNight') return load('World/DayNight.ts');
        return { default: class {} };
    }, exports);
    return exports;
}
const { ROAM } = load('Camera/Camera.ts');
const { default: WindowView, sight, row, column } = load('World/WindowView.ts');
const OPENING = { y: 2215, z: 6200, w: 9900, h: 6369 };

test('every line of sight out of the window lands on the picture or the sky', () => {
    const steps = (lo, hi, n) =>
        Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
    const { x, y, z } = ROAM.camera;
    // Where the lines cross the hole in the wall.
    const across = steps(-OPENING.w / 2, OPENING.w / 2, 8);
    const up = steps(-OPENING.h / 2, OPENING.h / 2, 8);
    let low = 90,
        high = -90,
        side = 0,
        count = 0;
    for (const ex of steps(...x, 6))
        for (const ey of steps(...y, 8))
            for (const ez of steps(...z, 8))
                for (const a of across)
                    for (const b of up) {
                        const eye = new THREE.Vector3(ex, ey, ez);
                        const hole = new THREE.Vector3(
                            -18000,
                            OPENING.y + b,
                            OPENING.z + a,
                        );
                        const s = sight(eye, hole, OPENING);
                        // The lining hides what would pass beside the pane.
                        if (
                            Math.abs(s.pane.y - OPENING.y) > OPENING.h / 2 ||
                            Math.abs(s.pane.z - OPENING.z) > OPENING.w / 2
                        )
                            continue;
                        count++;
                        low = Math.min(low, s.up);
                        high = Math.max(high, s.up);
                        side = Math.max(side, Math.abs(s.bearing));
                        assert.ok(s.u > 0 && s.u < 1, `bearing ${s.bearing}`);
                        // Above the picture's top there is sky.
                        assert.ok(s.v < 1, `down to ${s.up}`);
                    }
    assert.ok(count > 10000);
    assert.ok(low < -70 && high > 60 && side > 70, 'the steep ones too');
});

test('the picture is finest ahead, and joins up', () => {
    assert.deepEqual([row(14), row(-86)], [0, 1]);
    assert.ok(Math.abs(row(-30) - row(-30.0001)) < 1e-5);
    assert.deepEqual([column(-90), column(0), column(90)], [0, 0.5, 1]);
    assert.ok(column(1) - column(0) > 2 * (column(89) - column(88)));
});

test('the view follows the hour and the weather, and lives without its files', () => {
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    const { skyState } = load('World/DayNight.ts');
    const at = (h, m = 0) =>
        skyState(new Date(Date.UTC(2026, 11, 23, h, m) - 5.5 * 3600e3));
    const view = new WindowView(OPENING, {});
    const [pane, streaks, beads] = view.group.children;
    const u = pane.material.uniforms;
    assert.equal(u.there.value, 0, 'no picture: sky, not black');
    const dry = { overcast: 0, rain: 0 };
    view.set(at(17, 15), dry);
    assert.ok(u.sun.value.x < -0.8 && u.sun.value.z > 0, 'south of west');
    assert.ok(u.westSun.value.r > 5 * u.eastSun.value.r);
    view.set(at(8, 30), dry);
    assert.ok(u.sun.value.x > 0.5 && u.eastSun.value.r > u.westSun.value.r);
    const morning = u.eastSun.value.r;
    view.set(at(8, 30), { overcast: 1, rain: 1 });
    assert.ok(u.eastSun.value.r < 0.01 * morning, 'no sun through rain');
    view.set(at(21), dry);
    assert.ok(u.lit.value > 1 && u.night.value > 0.9);
    // Neither rain sheet stops inside the frame.
    for (const { geometry, material } of [streaks, beads]) {
        assert.ok(geometry.parameters.width >= OPENING.w);
        assert.ok(geometry.parameters.height >= OPENING.h);
        assert.equal(material.opacity, 0);
    }
});
