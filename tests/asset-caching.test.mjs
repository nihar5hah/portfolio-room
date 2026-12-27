import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const root = new URL('../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');

/** Transpile one of the room's modules; `stubs` answers its imports. */
function load(path, stubs = {}, globals = {}) {
    const compiled = ts.transpileModule(read(path), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText;
    const exports = {};
    new Function('require', 'exports', ...Object.keys(globals), compiled)(
        (name) => stubs[name] ?? (name === 'three' ? THREE : require(name)),
        exports,
        ...Object.values(globals),
    );
    return exports;
}

/** The room's sources, with the real album list. */
function sources() {
    const slugs = [
        ...read('src/Application/Audio/AlbumAudio.ts')
            .match(/export const ALBUMS = \{([\s\S]*?)\};/)[1]
            .matchAll(/^\s{4}(\w+|'808s'):/gm),
    ].map((m) => m[1].replaceAll("'", ''));
    assert.ok(slugs.length > 10);
    const ALBUMS = Object.fromEntries(slugs.map((slug) => [slug, slug]));
    return load('src/Application/sources.ts', {
        './Audio/AlbumAudio': { ALBUMS },
    }).default;
}

/** What the build defines as __ASSET_VERSIONS__ (bundler/webpack.common.js). */
function versions() {
    const config = require('../bundler/webpack.common.js');
    const define = config.plugins.find(
        (plugin) => plugin.definitions?.__ASSET_VERSIONS__,
    );
    return JSON.parse(define.definitions.__ASSET_VERSIONS__);
}

test('models and textures are asked for by content hash; other paths pass through', () => {
    const { default: assetUrl } = load(
        'src/Application/Utils/assetUrl.ts',
        {},
        {
            __ASSET_VERSIONS__: {
                'models/a.glb': 'abc123',
                'room/b.webp': 'f00',
            },
        },
    );
    assert.equal(assetUrl('models/a.glb'), 'models/a.glb?v=abc123');
    assert.equal(assetUrl('/room/b.webp'), '/room/b.webp?v=f00');
    assert.equal(assetUrl('fonts/x.woff2'), 'fonts/x.woff2');
    // Tests and tools without the build's table: plain paths.
    const { default: plain } = load('src/Application/Utils/assetUrl.ts');
    assert.equal(plain('models/a.glb'), 'models/a.glb');
});

test('every file the room loads exists, ships, and has a content hash', () => {
    const table = versions();
    for (const source of sources()) {
        const file = new URL(`static/${source.path}`, root);
        assert.ok(fs.existsSync(file), `${source.path} is missing`);
        assert.match(
            table[source.path] ?? '',
            /^[0-9a-f]{10}$/,
            `${source.path} has no content hash`,
        );
    }
    for (const path of [
        'room/blueprint.webp', // the loading screen
        'room/blueprint-small.webp', // and on phones
        'models/Bear/dropout-bear.glb', // Reward.ts, once he is earned
    ])
        assert.ok(table[path], `${path} ships with a content hash`);
    // The JPEG originals stay as sources: never shipped, never hashed.
    assert.ok(
        !Object.keys(table).some((path) => /albums\/\w+\.jpg$/.test(path)),
    );
    assert.ok(!('room/messi-10.jpg' in table));
});

/** Width and height of a WebP or a JPEG. */
function size(path) {
    const file = fs.readFileSync(new URL(`static/${path}`, root));
    if (file.toString('latin1', 0, 4) === 'RIFF') {
        // Lossless: 14 bits each, less one, after the chunk's signature.
        if (file.toString('latin1', 12, 16) === 'VP8L') {
            const bits = file.readUInt32LE(21);
            return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
        }
        assert.equal(file.toString('latin1', 12, 16), 'VP8 ', path);
        return [26, 28].map((at) => file.readUInt16LE(at) & 0x3fff);
    }
    let at = 2;
    while (![0xc0, 0xc2].includes(file[at + 1]))
        at += 2 + file.readUInt16BE(at + 2);
    return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
}

test('the low tier asks for 512 px copies of the big pictures, and only that tier', () => {
    const table = versions();
    const small = sources().filter((source) => source.small);
    assert.equal(small.length, 9);
    for (const { path } of small) {
        const copy = path.replace('.webp', '-512.webp');
        assert.ok(table[copy], `${copy} ships with a content hash`);
        const [width, height] = size(path);
        const [w, h] = size(copy);
        assert.equal(Math.max(w, h), 512, copy);
        assert.ok(Math.abs(w - (h * width) / height) <= 1, `${copy}: shape`);
    }
    // Every other picture asked for up front is that small already.
    for (const { path, type, lazy, small, half } of sources()) {
        if (type !== 'texture' || lazy || small || /light-|svg/.test(path))
            continue;
        if (half) {
            const copy = path.replace('.webp', '-half.webp');
            assert.ok(table[copy], `${copy} ships with a content hash`);
            assert.equal(Math.max(...size(copy)), 1536, copy);
        } else if (!/clouds/.test(path))
            assert.ok(Math.max(...size(path)) <= 512, path);
    }

    const { default: Resources } = load('src/Application/Utils/Resources.ts', {
        'three/examples/jsm/loaders/GLTFLoader.js': {},
        'three/examples/jsm/libs/meshopt_decoder.module.js': {},
        '../Application': {},
        '../UI/EventBus': {},
        '../UI/blueprint': {},
        './EventEmitter': { default: class {} },
        './Dequantize': {},
        './assetUrl': { default: (path) => path },
    });
    const asked = (tier, device) => {
        const paths = [];
        const resources = Object.create(Resources.prototype);
        Object.assign(resources, {
            application: { quality: { tier, device } },
            sources: [
                { type: 'texture', path: 'room/a.webp', small: true },
                { type: 'texture', path: 'room/b.webp' },
                { type: 'texture', path: 'room/c.webp', half: true },
            ],
            on() {},
            loaders: { textureLoader: { load: (path) => paths.push(path) } },
        });
        resources.startLoading();
        return paths;
    };
    assert.deepEqual(asked('low'), [
        'room/a-512.webp',
        'room/b.webp',
        'room/c-half.webp',
    ]);
    const whole = ['room/a.webp', 'room/b.webp', 'room/c.webp'];
    assert.deepEqual(asked('medium'), whole);
    assert.deepEqual(asked('medium', { touch: true, screen: 820 }), whole);
    assert.deepEqual(asked('medium', { touch: true, screen: 390 }), [
        'room/a.webp',
        'room/b.webp',
        'room/c-half.webp',
    ]);
});

test('hashed requests are cached for a year; everything else revalidates', () => {
    const { headers } = JSON.parse(read('vercel.json'));
    const rule = headers.find((h) => h.source === '/(models|room)/(.*)');
    assert.ok(rule, 'a rule for models and room textures');
    assert.deepEqual(rule.has, [{ type: 'query', key: 'v' }]);
    assert.match(
        rule.headers.find((h) => h.key === 'Cache-Control').value,
        /max-age=31536000, immutable/,
    );
    // Fonts never change under their names; small sounds might, rarely. The
    // playlist changes with the library, so it still revalidates.
    const caching = (path) =>
        headers
            .filter((h) => !h.has && new RegExp(`^${h.source}$`).test(path))
            .flatMap((h) => h.headers)
            .filter((h) => h.key === 'Cache-Control')
            .map((h) => h.value);
    assert.deepEqual(caching('/fonts/manrope-latin-400-normal.woff2'), [
        'public, max-age=31536000, immutable',
    ]);
    for (const path of ['atmosphere/office', 'startup/startup', 'cc/type'])
        assert.deepEqual(caching(`/audio/${path}.mp3`), [
            'public, max-age=604800',
        ]);
    for (const path of ['projects/a-960', 'room/albums/thumbs/a-96'])
        assert.deepEqual(caching(`/${path}.webp`), ['public, max-age=604800']);
    assert.deepEqual(caching('/audio/playlist.json'), []);
    // The local server agrees (server/index.mjs).
    assert.match(read('server/index.mjs'), /searchParams\.has\('v'\)/);
});

test('the built page preloads the very drawing the loading screen will ask for', () => {
    const links = [
        ...read('dist/index.html').matchAll(/<link rel="?preload[^>]*>/g),
    ].map(([tag]) => ({
        href: tag.match(/href="([^"]+)"/)[1],
        media: tag.match(/media="([^"]+)"/)[1],
    }));
    assert.equal(links.length, 3);
    const assetUrl = load(
        'src/Application/Utils/assetUrl.ts',
        {},
        { __ASSET_VERSIONS__: versions() },
    );
    for (const [width, height] of [
        [390, 844],
        [844, 390],
        [744, 1133],
        [767, 900],
        [768, 1024],
        [1440, 900],
    ])
        for (const pointer of ['coarse', 'fine', 'none'])
            for (const hover of ['hover', 'none']) {
                const matches = (query) =>
                    query.split(', ').some((part) =>
                        part.split(' and ').every((feature) => {
                            const [name, value] = feature
                                .slice(1, -1)
                                .split(': ');
                            if (name === 'min-width')
                                return width >= parseFloat(value);
                            if (name === 'max-width')
                                return width <= parseFloat(value);
                            if (name === 'min-height')
                                return height >= parseFloat(value);
                            if (name === 'max-height')
                                return height <= parseFloat(value);
                            return value === { pointer, hover }[name];
                        }),
                    );
                const { blueprintUrl } = load(
                    'src/Application/UI/blueprint.ts',
                    { '../Utils/assetUrl': assetUrl },
                    {
                        window: { innerWidth: width },
                        matchMedia: (query) => ({ matches: matches(query) }),
                    },
                );
                assert.deepEqual(
                    links.filter((l) => matches(l.media)).map((l) => l.href),
                    [blueprintUrl()],
                    `${width}px, pointer ${pointer}, hover ${hover}`,
                );
            }
});

test('the warm-up uploads real images, not placeholders still waiting for theirs', () => {
    const { texturesIn } = load('src/Application/Renderer.ts', {
        'three/examples/jsm/renderers/CSS3DRenderer.js': {
            CSS3DRenderer: class {},
        },
        './Application': { default: class {} },
        './UI/EventBus': { default: { on() {} } },
        './Utils/Rehearsal': {},
    });
    const image = (width) => ({ width, height: width });
    const real = new THREE.Texture(image(512));
    real.needsUpdate = true;
    const normal = new THREE.Texture(image(256));
    normal.needsUpdate = true;
    const unset = new THREE.Texture(image(64)); // never marked for upload
    const empty = new THREE.Texture(undefined);
    empty.needsUpdate = true;
    const view = new THREE.Texture(image(1024));
    view.needsUpdate = true;
    const scene = new THREE.Scene();
    scene.add(
        new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.ShaderMaterial({
                uniforms: { city: { value: view }, gain: { value: 1 } },
            }),
        ),
        new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.MeshStandardMaterial({ map: real, normalMap: normal }),
        ),
        new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.MeshStandardMaterial({ map: real, emissiveMap: unset }),
        ),
        new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.MeshBasicMaterial({ map: empty }),
        ),
    );
    const found = texturesIn(scene);
    assert.equal(found.length, 3, 'each texture once');
    assert.ok(found.includes(real) && found.includes(normal));
    assert.ok(found.includes(view), 'the window view, before it is looked at');
});

test('both pages send anonymous page views to Vercel Web Analytics', () => {
    for (const page of ['src/index.html', 'desktop/public/index.html']) {
        const html = read(page);
        assert.doesNotMatch(
            html.replace(/<!--[\s\S]*?-->/g, ''),
            // A JSON-LD block is data: never run, so the CSP allows it.
            /<script(?![^>]*(\bsrc=|type="application\/ld\+json"))[^>]*>/,
            `${page}: no inline scripts (CSP)`,
        );
        assert.match(
            html,
            /<script defer src="\/_vercel\/insights\/script\.js"><\/script>/,
            `${page}: the script, deferred`,
        );
    }
});

test('no phone number anywhere the site ships, and no authoring metadata in the résumé', async () => {
    const { execFileSync } = await import('node:child_process');
    const digits = /(\+?91[\s-]*)?9925[\s-]*016026|99250[\s-]*16026/;
    for (const file of [
        'static/resume-preview.html',
        'desktop/src/data/content.json',
        'server/profile-context.txt',
    ])
        assert.doesNotMatch(read(file), digits, file);
    assert.doesNotMatch(read('desktop/src/data/content.json'), /"tel:/);
    const pdf = new URL('../static/resume.pdf', import.meta.url).pathname;
    let text;
    try {
        text = execFileSync('pdftotext', [pdf, '-'], {
            stdio: ['ignore', 'pipe', 'ignore'],
        }).toString();
    } catch (error) {
        if (error.code === 'ENOENT') return; // Poppler not installed
        throw error;
    }
    assert.doesNotMatch(text, digits, 'résumé PDF text');
    assert.match(text, /niharshah0405@gmail\.com/, 'email stays');
    const raw = fs.readFileSync(pdf, 'latin1');
    assert.doesNotMatch(
        raw,
        /pdfTeX|PTEX\.Fullbanner|TeX Live|LaTeX with hyperref/,
    );
});

test('debug tools (?debug, #debug, ?audiodebug) are compiled out of production builds', () => {
    const gate = "typeof __DEBUG_TOOLS__ !== 'undefined' && __DEBUG_TOOLS__";
    for (const [file, marker] of [
        ['src/Application/Application.ts', "urlParams.has('debug')"],
        ['src/Application/Utils/Debug.ts', "'#debug'"],
        ['src/Application/UI/components/LoadingScreen.tsx', ".has('debug')"],
        ['src/Application/Audio/Volume.ts', 'audiodebug\\b'],
    ]) {
        const source = read(file).replace(/\s+/g, ' ').replace(/\( /g, '(');
        assert.ok(source.includes(marker), `${file}: ${marker}`);
        assert.ok(source.includes(gate), `${file} is gated`);
        // The switch sits after the gate (same statement or block).
        assert.ok(
            source.lastIndexOf(gate, source.indexOf(marker)) > -1,
            `${file}: gate before ${marker}`,
        );
    }
    const prod = read('bundler/webpack.prod.js');
    assert.match(
        prod,
        /__DEBUG_TOOLS__: JSON\.stringify\(process\.env\.DEBUG_TOOLS === '1'\)/,
    );
    assert.doesNotMatch(read('vercel.json'), /DEBUG_TOOLS/);
});

test('robots, sitemap, security.txt and the 404 page ship; dead upstream files are gone', () => {
    const security = read('static/.well-known/security.txt');
    assert.match(security, /^Contact: mailto:niharshah0405@gmail\.com$/m);
    const expires = Date.parse(security.match(/^Expires: (.+)$/m)[1]);
    assert.ok(expires > Date.now(), 'security.txt has not expired');
    assert.ok(expires - Date.now() < 366 * 864e5, 'and is due within a year');
    assert.match(read('static/robots.txt'), /^Disallow: \/api\/$/m);
    assert.match(read('static/sitemap.xml'), /https:\/\/www\.niharshah\.me\/</);
    const notFound = read('static/404.html');
    assert.match(notFound, /href="\/"/);
    assert.doesNotMatch(notFound, /<script/, 'CSP: no scripts');
    for (const gone of [
        'server/index.ts',
        'buildspec.yaml',
        'desktop/public/manifest.json',
        'desktop/public/js-dos',
        'desktop/public/doom.jsdos',
        'desktop/src/assets/resume',
    ])
        assert.ok(!fs.existsSync(new URL(gone, root)), `${gone} removed`);
});
