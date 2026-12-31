// React's development build warns about layout effects on every server render.
process.env.NODE_ENV = 'production';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { decodeHTML } = require('entities');
const babel = require('@babel/core');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { MemoryRouter, Routes, Route } = require('react-router-dom');
const data = require('../desktop/src/data/content.json');
const notes = require('../desktop/src/data/notes.json');
const root = path.resolve(__dirname, '..');
const digest = (p) =>
    crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('upstream source assets remain available for provenance', () => {
    const upstream = require('../docs/upstream-assets.json');
    for (const [file, hash] of Object.entries(upstream))
        assert.equal(digest(path.join(root, file)), hash, file);
});

// The desktop's pages, compiled as webpack does, so tests can render them.
require.extensions['.tsx'] = (module, filename) =>
    module._compile(
        babel.transformSync(fs.readFileSync(filename, 'utf8'), {
            filename,
            babelrc: false,
            configFile: false,
            presets: [
                ['@babel/preset-env', { targets: { node: 'current' } }],
                '@babel/preset-react',
                '@babel/preset-typescript',
            ],
        }).code,
        filename,
    );
const page = (name) =>
    require(`../desktop/src/components/showcase/${name}.tsx`);
const PAGES = {
    '/': 'Home',
    '/about': 'About',
    '/experience': 'Experience',
    '/projects': 'Projects',
    '/projects/:id': 'Projects',
    '/notes': 'Notes',
    '/notes/:id': 'Notes',
    '/contact': 'Contact',
};
const render = (url) =>
    renderToStaticMarkup(
        React.createElement(
            MemoryRouter,
            { initialEntries: [url] },
            React.createElement(
                Routes,
                null,
                Object.entries(PAGES).map(([path, name]) =>
                    React.createElement(Route, {
                        key: path,
                        path,
                        element: React.createElement(page(name).default),
                    }),
                ),
            ),
        ),
    );
const projectById = (id) => data.projects.find((p) => p.id === id);

/** Width and height of a WebP file, from its header. */
function webpSize(file) {
    const b = fs.readFileSync(file);
    const chunk = b.toString('ascii', 12, 16);
    if (chunk === 'VP8X')
        return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (chunk === 'VP8 ')
        return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    const bits = b.readUInt32LE(21); // VP8L
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
}

test('Nihar content is complete and public destinations are safe', () => {
    assert.equal(data.siteConfig.name, 'Nihar Shah');
    assert.ok(data.projects.length >= 7);
    assert.equal(
        new Set(data.projects.map((p) => p.id)).size,
        data.projects.length,
    );
    assert.ok(data.projects.filter((p) => p.featured).length >= 2);
    for (const project of data.projects) {
        for (const key of ['name', 'role', 'summary'])
            assert.ok(project[key], `${project.id}: ${key}`);
        assert.match(project.year, /^20\d\d$/, project.id);
        for (const url of Object.values(project.links))
            assert.equal(new URL(url).protocol, 'https:');
    }
    assert.ok(data.experiences.length >= 2);
    for (const company of data.experiences)
        for (const role of company.roles)
            assert.ok(role.role && role.period, company.id);
    assert.ok(data.skillCategories.length >= 6);
    assert.ok(notes.length >= 2);
    for (const note of notes) assert.ok(note.body.length > 1000);
    const dates = notes.map((n) => n.date);
    assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');
});

test('no placeholder text is left in the content', () => {
    const left = JSON.stringify([data, notes]).match(/@@\w*(@@)?/g) ?? [];
    assert.deepEqual(left, []);
});

test('project pictures exist and reserve their real shape', () => {
    for (const p of data.projects) {
        if (!p.image) continue;
        assert.ok(p.imageAlt, `${p.id}: imageAlt`);
        const file = path.join(root, 'static', p.image);
        assert.ok(fs.existsSync(file), `static${p.image} is missing`);
        const [, width, height] = render('/projects/' + p.id).match(
            /<(?:img|video)[^>]* width="(\d+)" height="(\d+)"/,
        );
        assert.deepEqual(
            [Number(width), Number(height)],
            webpSize(file),
            `${p.image}: list its size in SIZES (ProjectCard.tsx)`,
        );
    }
});

test('picture cards show the 960 px copy, and wait to load it', () => {
    const pictures = (url) =>
        [...render(url).matchAll(/<img[^>]*>/g)].map(([tag]) => tag);
    const cards = pictures('/projects');
    assert.equal(
        cards.length,
        data.projects.filter((p) => p.featured && !p.clip).length,
    );
    for (const tag of cards)
        assert.match(tag, /loading="lazy" decoding="async" src=/);
    for (const tag of cards)
        assert.match(tag, /src="\/projects\/[\w-]+-960\.webp"/);
    for (const { id, image, clip } of data.projects) {
        if (!image || clip) continue;
        assert.ok(render('/projects/' + id).includes(`src="${image}"`), id);
        const copy = image.replace('.webp', '-960.webp');
        assert.equal(
            webpSize(path.join(root, 'static', copy))[0],
            960,
            `${copy}: node desktop/scripts/optimize-images.mjs`,
        );
    }
});

test('the desktop plays the clips the work page has', () => {
    const clips = (html) =>
        [...html.matchAll(/src="(\/projects\/[\w-]+\.mp4)"/g)].map((m) => m[1]);
    const work = clips(
        fs.readFileSync(path.join(root, 'static/work/index.html'), 'utf8'),
    );
    assert.ok(work.length >= 4);
    assert.deepEqual(clips(render('/projects')), work);
    for (const { id, clip } of data.projects) {
        if (!clip) continue;
        assert.ok(fs.existsSync(path.join(root, 'static', clip)), clip);
        const [tag] = render('/projects/' + id).match(/<video[^>]*>/);
        assert.match(tag, /preload="none".* controls="" aria-label="/);
    }
});

test('every page renders its data, with one heading and nothing undefined', () => {
    const urls = [
        ...Object.keys(PAGES).filter((path) => !path.includes(':')),
        ...data.projects.map((p) => '/projects/' + p.id),
        ...notes.map((n) => '/notes/' + n.id),
    ];
    for (const url of urls) {
        const html = render(url);
        assert.doesNotMatch(html, /undefined|\[object|NaN|Invalid Date/, url);
        assert.doesNotMatch(html, /<(h\d|p|li|section|ul)[^>]*><\/\1>/, url);
        assert.equal(html.match(/<h1[ >]/g)?.length, 1, `${url}: one h1`);
        // In the room the desktop is a frame that may only show this site.
        for (const [link] of html.matchAll(/<a [^>]*href="https?:[^>]*>/g))
            assert.match(link, /target="_blank"/, url);
        for (const [, id] of html.matchAll(/href="\/projects\/([^"]+)"/g))
            assert.ok(projectById(id), `${url} links to project ${id}`);
    }
});

test('a project page shows only the sections it has text for', () => {
    for (const p of data.projects) {
        const html = render('/projects/' + p.id);
        const told = p.problem || p.outcome;
        assert.deepEqual(
            [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]),
            [
                p.problem && 'Problem',
                p.work && (told ? 'What I did' : 'How it works'),
                p.outcome && 'Result',
            ].filter(Boolean),
            p.id,
        );
        assert.equal(
            html.includes('Ask me about this project'),
            !Object.keys(p.links).length,
            p.id,
        );
    }
    const last = data.projects[data.projects.length - 1];
    assert.ok(
        decodeHTML(render('/projects/' + last.id)).includes(
            'Next: ' + data.projects[0].name,
        ),
        'the last project leads back to the first',
    );
});

test('project search covers name, year, role, summary and technology', () => {
    const { searchProjects } = page('Projects');
    const ids = (query) => searchProjects(query).map((p) => p.id);
    assert.equal(ids('  ').length, data.projects.length);
    assert.deepEqual(ids('kalexam'), ['kalexam']);
    assert.ok(ids('2025').length && !ids('2025').includes('kalexam'));
    assert.ok(ids('hackathon').includes('hireai'), 'role');
    assert.ok(ids('restaurants').includes('voiceserve'), 'summary');
    assert.deepEqual(ids('python 2025 faces'), ['faceattend'], 'every word');
    assert.deepEqual(ids('no such thing'), []);
});

test('both pages describe Nihar the same way without JavaScript', () => {
    for (const file of ['src/index.html', 'desktop/public/index.html']) {
        const html = fs.readFileSync(path.join(root, file), 'utf8');
        const text = html.replace(/\s+/g, ' ');
        assert.ok(
            text.includes(
                'Product Engineer Intern at Confido Health, working on agentic AI for healthcare operations.',
            ),
            file,
        );
        assert.doesNotMatch(text, /building agentic|Applied AI/i, file);
        for (const id of [
            't3lood',
            't3-swap',
            'farside',
            'kalexam',
            'patchcage',
            'loopmedic',
            'mission-control',
            'voiceserve',
            'hireai',
        ])
            for (const url of Object.values(projectById(id).links))
                assert.ok(html.includes(`href="${url}"`), `${file}: ${url}`);
        assert.match(
            html,
            /<link rel="canonical" href="https:\/\/www\.niharshah\.me\//,
        );
    }
    const person = JSON.parse(
        fs
            .readFileSync(path.join(root, 'src/index.html'), 'utf8')
            .match(
                /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
            )[1],
    );
    assert.equal(person['@type'], 'Person');
});

test('text, links and filled buttons keep 4.5:1 contrast in both themes', () => {
    const css = fs.readFileSync(
        path.join(root, 'desktop/src/index.css'),
        'utf8',
    );
    const light = (hex) => {
        const full = hex.length === 4 ? hex.replace(/\w/g, '$&$&') : hex;
        const [r, g, b] = full
            .match(/\w\w/g)
            .map((v) => parseInt(v, 16) / 255)
            .map((v) =>
                v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            );
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => {
        const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
        return (high + 0.05) / (low + 0.05);
    };
    const tokens = (rule) =>
        Object.fromEntries(
            [...css.matchAll(rule)].flatMap(([, body]) =>
                [...body.matchAll(/--mac-([\w-]+): (#\w+);/g)].map((m) => [
                    m[1],
                    m[2],
                ]),
            ),
        );
    const base = tokens(/^:root \{([\s\S]*?)\n\}/gm);
    const dark = tokens(/^html\[data-theme='dark'\] \{([\s\S]*?)\n\}/gm);
    for (const [name, t] of [
        ['light', base],
        ['dark', { ...base, ...dark }],
    ]) {
        for (const ink of ['text', 'muted', 'link', 'red'])
            for (const paper of ['window', 'card'])
                assert.ok(
                    ratio(t[ink], t[paper]) >= 4.5,
                    `${name}: ${ink} on ${paper}`,
                );
        for (const fill of ['blue', 'blue-hover'])
            assert.ok(ratio('#ffffff', t[fill]) >= 4.5, `${name}: ${fill}`);
    }
});

test('production room and desktop include resolvable entry assets and original resume', () => {
    for (const entry of ['index.html', 'desktop/index.html']) {
        const html = fs.readFileSync(path.join(root, 'dist', entry), 'utf8');
        for (const [, asset] of html.matchAll(/(?:src|href)="(\/[^"#]+)"/g))
            assert.ok(
                fs.existsSync(path.join(root, 'dist', asset.split('?')[0])),
                asset,
            );
        assert.doesNotMatch(html, /googletagmanager|os\.henryheffernan\.com/);
    }
    assert.equal(
        digest(path.join(root, 'dist/resume.pdf')),
        require('../docs/upstream-assets.json')['static/resume.pdf'],
    );
});

test('readable resume preview stays paired with the downloadable PDF', () => {
    const preview = fs.readFileSync(
        path.join(root, 'static/resume-preview.html'),
        'utf8',
    );
    assert.ok(
        preview.includes(
            `Source PDF SHA-256: ${digest(path.join(root, 'static/resume.pdf'))}`,
        ),
        'Run python3 scripts/render-resume.py after updating the PDF',
    );
    // The page as the PDF has it, and every link where it is in the PDF.
    assert.match(preview, /<img src="\/resume-page\.svg"/);
    assert.ok(fs.existsSync(path.join(root, 'static/resume-page.svg')));
    assert.equal(preview.match(/<a /g).length, 10);
    const content = (html) =>
        decodeHTML(
            html
                .match(/<main\b[^>]*>([\s\S]*?)<\/main>/)[1]
                .replace(/<[^>]*>/g, ' '),
        )
            .replace(/\s+/g, ' ')
            .trim();
    assert.equal(
        content(
            fs.readFileSync(
                path.join(root, 'dist/resume-preview.html'),
                'utf8',
            ),
        ),
        content(preview),
        'production HTML minification preserves the complete résumé',
    );
});

test('sidebar icons stay visible in dark mode and the laptop screen avoids blur seams', () => {
    const css = fs.readFileSync(
        path.join(__dirname, '../desktop/src/index.css'),
        'utf8',
    );
    // Icons are drawn in currentColor; inverting them turned light strokes black.
    assert.doesNotMatch(css, /\.nav-links svg[^{]*\{[^}]*invert\(/);
    assert.match(css, /\.nav-links svg \{[^}]*color: #007aff/);
    assert.match(
        css,
        /html\[data-theme='dark'\] \.nav-links svg \{[^}]*color: #0a84ff/,
    );
    // On the room's 3D-tilted laptop, backdrop-filter left light seams.
    assert.match(
        css,
        /html\[data-embedded\] \*,[\s\S]*?backdrop-filter: none !important/,
    );
    assert.match(
        css,
        /html\[data-embedded\]\[data-theme='dark'\] \.os-window \{\s*background: #1e1e1e/,
    );
    const entry = fs.readFileSync(
        path.join(__dirname, '../desktop/src/index.tsx'),
        'utf8',
    );
    assert.match(
        entry,
        /if \(window\.parent !== window\) \{[\s\S]*?dataset\.embedded = 'room'/,
    );
});

test('“The room” goes back out through the Mac, however many pages in; else it opens the room', (t) => {
    const {
        backToRoom,
    } = require('../desktop/src/components/showcase/VerticalNavbar.tsx');
    const went = [];
    const { document: before, history: past } = globalThis;
    t.after(() => {
        globalThis.document = before;
        globalThis.history = past;
    });
    const dataset = {};
    globalThis.document = { documentElement: { dataset } };
    globalThis.history = { go: (n) => went.push(n), state: { idx: 2 } };
    let stopped = 0;
    const event = { preventDefault: () => stopped++ };
    backToRoom(event);
    assert.deepEqual([went, stopped], [[], 0], 'the link itself');
    dataset.arrived = '';
    backToRoom(event);
    history.state = null;
    backToRoom(event);
    assert.deepEqual([went, stopped], [[-3, -1], 2]);
});
