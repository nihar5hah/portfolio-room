import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);

/** IntoMac in a room of its own; `went` lists the pages gone to. */
function room({ reduced = false, width = 393 } = {}) {
    const went = [];
    const sent = [];
    const on = {};
    const anchor = new THREE.Object3D();
    const hinge = new THREE.Group();
    hinge.rotation.x = 1.9;
    anchor.position.set(0, 800, 0);
    hinge.add(anchor);
    const app = {
        reducedMotion: { matches: reduced },
        renderer: { ready: true, covered: false },
        camera: {
            film: null,
            instance: { fov: 82, aspect: 393 / 852 },
            orbitControls: { autoRotate: true },
        },
        world: { computerSetup: { hinge, screenAnchor: anchor, openness: 0 } },
    };
    const element = () => ({
        dataset: {},
        style: {},
        setAttribute() {},
        toggleAttribute(_, open) {
            if (open) this.dataset.open = '';
            else delete this.dataset.open;
        },
    });
    const globals = {
        document: { createElement: element, body: { append() {} } },
        window: { addEventListener: (name, fn) => (on[name] = fn) },
        innerWidth: width,
        Image: class {},
        fetch: () => Promise.reject(new Error('offline')),
        location: { assign: (url) => went.push(url) },
        sessionStorage: { setItem() {} },
    };
    const exports = {};
    const { outputText } = require('typescript').transpileModule(
        fs.readFileSync(
            new URL('../src/Application/World/IntoMac.ts', import.meta.url),
            'utf8',
        ),
        {
            compilerOptions: {
                module: require('typescript').ModuleKind.CommonJS,
                target: require('typescript').ScriptTarget.ES2020,
            },
        },
    );
    const dependencies = {
        three: THREE,
        '../Application': {
            default: class {
                constructor() {
                    return app;
                }
            },
        },
        '../UI/EventBus': {
            default: { on() {}, dispatch: (...event) => sent.push(event) },
        },
        './Computer': { LAPTOP_SCREEN: { width: 1512, height: 982 } },
        '../../../desktop/src/hooks/useTheme': { initialTheme: () => 'dark' },
    };
    new Function('require', 'exports', ...Object.keys(globals), outputText)(
        (name) => dependencies[name] ?? { default: '/wallpaper.webp' },
        exports,
        ...Object.values(globals),
    );
    const mac = new exports.default();
    app.world.intoMac = mac;
    const run = (seconds) => {
        for (let i = 0; i < seconds * 60; i++) mac.update(1 / 60);
    };
    return { ...exports, mac, app, went, sent, on, run, hinge };
}

test('a phone goes to the Mac, in through its screen, and only then to the page', () => {
    const { mac, app, went, sent, run, BEATS, hinge } = room();
    assert.equal(mac.open('/desktop/#/notes'), true);
    assert.equal(hinge.rotation.x, 1.9, 'measured, and put back');
    assert.deepEqual(sent, [['intoMac', true]]);
    let last = Infinity;
    for (let t = 0; t < BEATS.end - 0.05; t += 0.1) {
        run(0.1);
        const { position, target, weight } = app.camera.film;
        const distance = position.distanceTo(target);
        assert.ok(distance <= last + 1e-6, 'never backs off');
        assert.ok(weight >= 0 && weight <= 1);
        last = distance;
    }
    assert.ok(mac.lid, 'the lid is up');
    assert.ok('open' in mac.window.dataset, 'the window has opened');
    run(0.2);
    assert.deepEqual(went, ['/desktop/#/notes'], 'once');
    assert.equal(app.renderer.covered, 'full', 'the room rests meanwhile');
    // At the end the screen is all there is to see.
    const half = Math.tan(THREE.MathUtils.degToRad(41));
    const { position, target } = app.camera.film;
    const seen = 2 * position.distanceTo(target) * half;
    assert.ok(seen < 982 && seen * (393 / 852) < 1512);
});

test('back from the page, the way out ends where the visitor stood', () => {
    const { mac, app, sent, on, run, BEATS } = room();
    mac.open('/desktop/');
    run(BEATS.end + 0.2);
    on.pageshow({ persisted: false });
    assert.equal(mac.way, 1, 'a page loaded anew has nothing to go back from');
    on.pageshow({ persisted: true });
    assert.equal(app.renderer.covered, false, 'the room is drawn again');
    run(3);
    assert.equal(app.camera.film, null, 'the view is theirs');
    assert.equal(mac.way, 0);
    assert.ok(!mac.lid && !('open' in mac.window.dataset));
    assert.deepEqual(sent.at(-1), ['intoMac', false]);
    assert.equal(mac.open('/desktop/'), true, 'and in again');
});

test('whoever is in a hurry, or wants no motion, goes straight to the page', () => {
    assert.equal(room({ reduced: true }).mac.open('/desktop/'), false);
    const { mac, run } = room();
    mac.open('/desktop/');
    assert.equal(mac.open('/desktop/'), true, 'a double tap is one tap');
    run(1);
    assert.equal(mac.open('/desktop/'), false, 'a second one skips the rest');
    const busy = room();
    busy.app.renderer.covered = 'most';
    assert.equal(busy.mac.open('/desktop/'), false, 'behind the TV');
});
