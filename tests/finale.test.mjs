import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(file, stubs) {
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL(`../src/Application/${file}`, import.meta.url),
                'utf8',
            ),
            { compilerOptions: { module: ts.ModuleKind.CommonJS } },
        ).outputText,
    )((name) => {
        if (name === 'three') return THREE;
        const stub = Object.keys(stubs).find((end) => name.endsWith(end));
        return stub ? stubs[stub] : { default: class {} };
    }, exports);
    return exports;
}

/** A finale in an empty room, a step of 50 ms at a time. */
function scene(calm = false) {
    const heard = [];
    const said = [];
    const camera = new THREE.PerspectiveCamera(44, 1.6, 100, 900000);
    const ducks = [];
    const app = {
        scene: new THREE.Scene(),
        camera: { instance: camera, film: null },
        reducedMotion: { matches: calm },
        world: {
            audioManager: {
                album: { duck: (part) => ducks.push(part) },
                play: (name) => (heard.push(name), {}),
                release: () => heard.push('released'),
                expect() {},
            },
        },
    };
    const plaque = new THREE.Group();
    plaque.position.set(8800, 2795, -6496);
    const reward = {
        plaque,
        disc: plaque,
        glow: { on: false },
        replay() {},
        hurry: () => heard.push('hurried'),
        toggleGlow: () => (reward.glow.on = true),
    };
    const { default: Finale, BEATS } = load('World/Finale.ts', {
        '/Application': {
            default: class {
                constructor() {
                    return app;
                }
            },
        },
        '/EventBus': {
            default: { dispatch: (name, detail) => said.push([name, detail]) },
        },
    });
    const finale = new Finale(reward);
    const run = (until) => {
        while (finale.playing && finale.t < until) finale.update(0.05);
    };
    return { app, finale, reward, said, heard, ducks, run, BEATS };
}

test('every record found: a film of a few seconds that gives everything back', async () => {
    const { app, finale, reward, said, heard, ducks, run, BEATS } = scene();
    finale.start(new THREE.Vector3());
    await null;
    assert.deepEqual(heard, ['finale'], 'heard, after the record’s own song');
    run(BEATS.reveal - 0.1);
    assert.equal(app.camera.film.weight, 1);
    assert.ok(ducks.at(-1) < 0.3, 'the song waits');
    // The gold record is on the screen when the room comes back out of it.
    const shot = app.camera.instance.clone();
    shot.position.copy(app.camera.film.position);
    shot.lookAt(app.camera.film.target);
    shot.updateMatrixWorld(true);
    const at = reward.plaque.position.clone().project(shot);
    assert.ok(Math.abs(at.x) < 0.6 && Math.abs(at.y) < 0.4 && at.z < 1);
    run(BEATS.home);
    assert.ok(reward.glow.on, 'the bear’s shades');
    assert.equal(ducks.at(-1), 1);
    // The camera never leaves the room, nor jumps.
    run(99);
    assert.equal(finale.playing, false);
    assert.equal(app.camera.film, null);
    assert.deepEqual(said.at(-1), ['finale', { on: false }]);
    assert.equal(
        said.filter(([name, words]) => name === 'finaleWords' && words).length,
        3,
    );
    assert.ok(BEATS.end < 16);
});

test('the film’s camera stays in the room and never jumps', () => {
    const { app, finale } = scene();
    finale.start(new THREE.Vector3());
    let last = null;
    while (finale.playing) {
        finale.update(1 / 60);
        const { film } = app.camera;
        if (!film) break;
        const { x, y, z } = film.position;
        assert.ok(Math.abs(x) < 17500 && y > -2500 && y < 10500, `${x}, ${y}`);
        assert.ok(z > -6200 && z < 18200, `${z}`);
        if (last)
            assert.ok(film.position.distanceTo(last) < 400, `${finale.t}`);
        last = film.position.clone();
    }
});

test('a tap ends it; reduced motion never starts it', () => {
    const { app, finale, run, heard } = scene();
    finale.start(new THREE.Vector3());
    run(3);
    finale.skip();
    const { t } = finale;
    run(99);
    assert.ok(finale.t - t < 1.2, 'back within a moment');
    assert.equal(app.camera.film, null);
    assert.ok(heard.includes('hurried'), 'both rewards are there by then');
    const calm = scene(true);
    calm.finale.start(new THREE.Vector3());
    assert.equal(calm.finale.playing, false);
});
