import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(Application = {}, component = 'LoadingScreen') {
    const exports = {};
    const source = fs.readFileSync(
        new URL(
            `../src/Application/UI/components/${component}.tsx`,
            import.meta.url,
        ),
        'utf8',
    );
    new Function(
        'require',
        'exports',
        ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                jsx: ts.JsxEmit.React,
                esModuleInterop: true,
            },
        }).outputText,
    )(
        (name) =>
            name === 'react'
                ? React
                : name === '../blueprint'
                  ? { handheld: () => false, blueprintUrl: () => '/b.webp' }
                  : { __esModule: true, default: Application },
        exports,
    );
    return exports;
}

test('the drawing starts blank even though album-art placeholders count at once', () => {
    const { drafted } = load();
    // 58 sources, 38 of them lazy placeholders counted immediately.
    assert.equal(drafted(38, 58, 38), 0);
    assert.equal(drafted(48, 58, 38), 0.5);
    assert.equal(drafted(58, 58, 38), 1);
    assert.equal(drafted(0, 0, 0), 1, 'nothing to load is done');
});

test('the plate lines up with the camera on wide, laptop and portrait screens', () => {
    const { visibleSpan, PLATE_ASPECT } = load();
    // Exactly the plate's aspect: all of it.
    assert.deepEqual(visibleSpan(2400, 1000), [0, 1]);
    // 16:10 laptop: the middle two-thirds (the camera keeps its vertical angle).
    const [a, b] = visibleSpan(1280, 800);
    assert.ok(Math.abs(b - a - 1.6 / PLATE_ASPECT) < 1e-9);
    assert.ok(Math.abs(a + b - 1) < 1e-9, 'centred');
    // Portrait phone: the horizontal angle is kept, so 1/2.4 of the plate.
    const [c, d] = visibleSpan(390, 844);
    assert.ok(Math.abs(d - c - 1 / PLATE_ASPECT) < 1e-9);
});

test('progress stays within the display range', () => {
    const { drafted } = load();
    assert.equal(drafted(0, 58, 38), 0);
    assert.equal(drafted(59, 58, 38), 1);
});

test('the loader keeps the device advice without cards or object labels', () => {
    const source = fs.readFileSync(
        new URL(
            '../src/Application/UI/components/LoadingScreen.tsx',
            import.meta.url,
        ),
        'utf8',
    );
    assert.match(source, /Best experienced on a laptop or desktop\./);
    assert.doesNotMatch(source, /bp-callout|bp-title|bp-sheet-head|CALLOUTS/);
    assert.match(source, /if \(leaving \|\| gone\) return/);
});

test('the blueprint the screen draws is shipped and small', () => {
    const file = new URL('../static/room/blueprint.webp', import.meta.url);
    assert.ok(fs.existsSync(file), 'scripts/render-blueprint.js makes it');
    assert.ok(fs.statSync(file).size < 250_000);
});

test('the page itself holds the first frame, so it is not blank until the scripts run', () => {
    const { default: LoadingScreen } = load(
        class {
            resources = { loaded: 0, toLoad: 1, failed: false };
            reducedMotion = { matches: true };
        },
    );
    Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
    let drawn;
    try {
        drawn = renderToStaticMarkup(React.createElement(LoadingScreen));
    } finally {
        delete globalThis.innerWidth;
        delete globalThis.innerHeight;
    }
    const page = fs.readFileSync(
        new URL('../src/index.html', import.meta.url),
        'utf8',
    );
    const plain = (html) =>
        html
            .replaceAll('&#x27;', "'")
            .replaceAll('=""', '')
            .replace(/\s+/g, ' ')
            .replace(/ ?([<>]) ?/g, '$1');
    assert.equal(
        plain(page.match(/<div id="ui">([\s\S]*?<\/main>)/)[1]),
        plain(
            drawn
                // The drawing arrives with the scripts, still undrawn.
                .replace(/<div class="bp-plate"[\s\S]*?<\/div>/, '')
                .replace(/ data-\w+="\w+"/g, ''),
        ),
    );
});

test('a room that fails to load says so and offers another try', () => {
    const { default: LoadingScreen } = load(
        class {
            resources = { loaded: 0, toLoad: 1, failed: true };
            reducedMotion = { matches: false };
        },
    );
    Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 });
    let html;
    try {
        html = renderToStaticMarkup(React.createElement(LoadingScreen));
    } finally {
        delete globalThis.innerWidth;
        delete globalThis.innerHeight;
    }
    assert.match(html, /role="alert">The room didn’t load\./);
    assert.match(html, /<button class="bp-enter">Try again<\/button>/);
    assert.doesNotMatch(html, /Best experienced|Loading|bp-plotter/);
});

test('a phone opens the desktop full screen, upright or on its side; tablets and small windows use the Mac', () => {
    const source = fs.readFileSync(
        new URL('../src/Application/UI/blueprint.ts', import.meta.url),
        'utf8',
    );
    const [, query] = source.match(
        /tooSmallForMac[\s\S]*?matchMedia\('([^']+)'\)/,
    );
    const matches = (width, height, touch) =>
        query.split(',').some((part) =>
            part.split(' and ').every((rule) => {
                const [, what, value] = rule.match(/\(([\w-]+): (\w+)\)/);
                if (what === 'pointer') return touch;
                const size = what === 'max-width' ? width : height;
                return size <= parseInt(value);
            }),
        );
    assert.ok(matches(393, 852, true), 'upright');
    assert.ok(matches(852, 393, true), 'on its side');
    assert.ok(!matches(744, 1133, true), 'iPad mini');
    assert.ok(!matches(1280, 480, false), 'a flat window with a mouse');
});

test('a phone’s first frame is whole without any script: a picture, a name and a way in', () => {
    const { default: PhoneScreen } = load(
        class {
            resources = {};
        },
        'PhoneScreen',
    );
    const page = fs.readFileSync(
        new URL('../src/index.html', import.meta.url),
        'utf8',
    );
    const plain = (html) =>
        html
            .replace(/ (data-\w+|style)="[^"]*"/g, '')
            .replaceAll(' /', '/')
            .replaceAll('=""', '')
            .replace(/\s+/g, ' ')
            .replace(/ ?([<>]) ?/g, '$1');
    const [, still] = page.match(
        /(<main class="phone-screen">[\s\S]*?<\/main>)/,
    );
    assert.equal(
        plain(still),
        plain(renderToStaticMarkup(React.createElement(PhoneScreen))),
    );
    assert.match(still, /<a href="\/desktop\/">/, 'the work, at once');
    assert.match(still, /disabled>[\s\S]*Loading my 3D room/);
    assert.match(page, /<picture id="cover">[\s\S]*?cover\.webp/);
    const cover = new URL('../static/room/cover.webp', import.meta.url);
    assert.ok(fs.statSync(cover).size < 80_000, 'it is what a phone waits for');
});
