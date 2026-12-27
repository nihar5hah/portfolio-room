import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

test('on a phone the things in sight say what a tap does: three at most, none on another', () => {
    const saved = [globalThis.document, globalThis.innerWidth];
    const element = () => ({
        style: {},
        offsetWidth: 90,
        setAttribute() {},
        append() {},
        toggleAttribute(name, on) {
            this[name] = on;
        },
    });
    globalThis.document = { createElement: element, body: { append() {} } };
    globalThis.innerWidth = 400;
    globalThis.innerHeight = 800;
    const camera = new THREE.PerspectiveCamera(70, 0.5, 1, 90000);
    camera.position.set(0, 0, 10000);
    camera.updateMatrixWorld(true);
    const behind = new Set();
    const app = {
        camera: { instance: camera },
        renderer: { covered: false },
        world: {},
        time: { elapsed: 0 },
        scene: {},
    };
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL('../src/Application/World/Signs.ts', import.meta.url),
                'utf8',
            ),
            { compilerOptions: { module: ts.ModuleKind.CommonJS } },
        ).outputText,
    )((name) => {
        if (name === 'three') return THREE;
        if (name.endsWith('/Occlusion'))
            return { occluded: (_s, _c, _p, thing) => behind.has(thing.name) };
        return { default: class { constructor() { return app; } } }; // prettier-ignore
    }, exports);

    const done = [];
    const thing = (name, x, y, more = {}) => {
        const object = new THREE.Mesh(new THREE.BoxGeometry(200, 200, 200));
        object.name = name;
        object.position.set(x, y, 0);
        object.updateMatrixWorld(true);
        return {
            object,
            action: () => ({
                label: name,
                sign: name,
                run: () => done.push(name),
                ...more,
            }),
        };
    };
    const dog = thing('Dog', 0, 0, { signRun: () => done.push('chat') });
    const signs = new exports.default([
        dog,
        thing('On the dog', 200, 100),
        thing('Shelf', 0, 2500),
        thing('Lamp', 0, -2500),
        thing('Clock', 0, 4000),
        thing('Hidden', 0, 1300),
        thing('Record', 0, -1300, { sign: undefined }),
        thing('Next door', 30000, 0),
    ]);
    behind.add('Hidden');
    const up = (beats = 20) => {
        for (let i = 0; i < beats; i++) {
            app.time.elapsed += 120;
            signs.update();
        }
        return signs.signs.filter((s) => s.shown).map((s) => s.text);
    };
    assert.deepEqual(up(), [], 'nothing before the visitor is inside');
    signs.on = true;
    assert.deepEqual(up(), ['Dog', 'Shelf', 'Lamp']);
    assert.ok(signs.shows(dog.object), 'so one tap on him is enough');

    const { x, y } = signs.signs[0];
    signs.at(x, y - 20).run();
    assert.deepEqual(done, ['chat'], 'the words may do something of their own');
    assert.equal(signs.at(x, y - 200), null);

    behind.add('Dog');
    assert.ok(!up().includes('Dog'), 'gone when something stands before him');
    app.renderer.covered = 'most';
    signs.update();
    assert.equal(signs.root.hidden, true, 'and all of them behind the TV');
    [globalThis.document, globalThis.innerWidth] = saved;
});
