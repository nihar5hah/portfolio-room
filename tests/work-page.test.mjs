import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) =>
    fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the 30-second page needs no scripts, and everything it points to exists', () => {
    const page = read('dist/work/index.html');
    assert.equal(page.match(/<script/g).length, 1, 'page views only');
    const local = [...page.matchAll(/(?:href|src|poster)="?(\/[^"\s>#?]*)/g)];
    for (const [, path] of local) {
        if (path.startsWith('/_vercel/')) continue;
        const file = path.endsWith('/') ? `${path}index.html` : path;
        assert.ok(
            fs.existsSync(new URL(`../dist${file}`, import.meta.url)),
            path,
        );
    }
    assert.ok(local.length > 5);
});

test('PatchCage leads as a jailbreak/guardrail harness with a sandbox and ARTEX', () => {
    const page = read('static/work/index.html');
    const patchcage = page.indexOf('id="patchcage"');
    for (const later of [
        'id="t3lood"',
        'id="t3-swap"',
        'id="farside"',
        'id="loopmedic"',
    ]) {
        assert.ok(patchcage !== -1 && page.indexOf(later) > patchcage, later);
    }
    const section = page.slice(
        patchcage,
        page.indexOf('<div class="project pair">'),
    );
    for (const phrase of [
        'Version 0.1.0 is public',
        'jailbreaks',
        'guardrail',
        '120 probes',
        'ARTEX',
        'red-team',
        '/projects/patchcage-ui.webp',
        '/projects/patchcage-cli.webp',
    ])
        assert.ok(section.includes(phrase), phrase);
    assert.doesNotMatch(
        section,
        /Rejects an AI’s patch|person approves|In progress/,
    );

    const { projects } = JSON.parse(read('desktop/src/data/content.json'));
    const card = projects.find((p) => p.id === 'patchcage');
    assert.match(card.summary, /jailbreak/i);
    assert.match(card.summary, /ARTEX/);
    assert.match(card.summary, /sandbox/);
    assert.doesNotMatch(section + card.outcome, /only on my machine/);
    assert.match(card.outcome, /unsandboxed/);
    assert.doesNotMatch(card.work, /A person approves/);
    assert.deepEqual(
        card.screenshots.map((s) => s.src),
        ['/projects/patchcage-ui.webp', '/projects/patchcage-cli.webp'],
    );
});

test('every story a project or the 30-second page points to is there', () => {
    const { projects } = JSON.parse(read('desktop/src/data/content.json'));
    const notes = JSON.parse(read('desktop/src/data/notes.json'));
    const linked = [
        ...projects.flatMap((p) =>
            Array.isArray(p.story) ? p.story.map((s) => s.id) : (p.story ?? []),
        ),
        ...[
            ...read('static/work/index.html').matchAll(/#\/notes\/([\w-]+)/g),
        ].map((m) => m[1]),
    ];
    assert.equal(linked.length, 10);
    for (const id of linked)
        assert.ok(
            notes.some((n) => n.id === id),
            id,
        );
});
