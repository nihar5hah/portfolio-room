import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = (path) =>
    fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const exports = {};
new Function(
    'exports',
    ts.transpileModule(
        source('../desktop/src/components/applications/beguLinks.ts'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
)(exports);
const { linked, safeBeguLink } = exports;

test("Begu's replies link only to Nihar's own pages", () => {
    for (const ok of [
        'https://www.niharshah.me/desktop/?app=resume',
        'https://niharshah.in',
        'https://github.com/nihar5hah/KalExam',
        'https://github.com/nihar5hah',
        'https://linkedin.com/in/niharshah0405/',
        'https://www.linkedin.com/in/niharshah0405',
        'mailto:niharshah0405@gmail.com',
        '/resume.pdf',
    ])
        assert.ok(safeBeguLink(ok), ok);
    for (const bad of [
        'https://evil.example/niharshah.me',
        'https://niharshah.me.evil.example/',
        'https://github.com/someone-else',
        'https://github.com/nihar5hahh',
        'https://linkedin.com/in/someone',
        'http://niharshah.me',
        'https://user:pw@niharshah.me',
        'javascript:alert(1)',
        'data:text/html,hi',
        'mailto:attacker@example.com',
        '//evil.example',
        '/\\evil.example',
        'vbscript:x',
        '',
        undefined,
    ])
        assert.equal(safeBeguLink(bad), null, String(bad));
});

test('addresses Begu writes out plainly become links, and only the allowed ones', () => {
    const mail = '[niharshah0405@gmail.com](mailto:niharshah0405@gmail.com)';
    for (const [said, shown] of [
        ['Write to niharshah0405@gmail.com.', `Write to ${mail}.`],
        [
            'T3 Swap: https://t3swap.vercel.app (code: https://github.com/nihar5hah/t3swap)',
            'T3 Swap: [https://t3swap.vercel.app](https://t3swap.vercel.app) (code: [https://github.com/nihar5hah/t3swap](https://github.com/nihar5hah/t3swap))',
        ],
        [
            'at linkedin.com/in/niharshah0405, or niharshah.me/resume.pdf',
            'at [linkedin.com/in/niharshah0405](https://linkedin.com/in/niharshah0405), or [niharshah.me/resume.pdf](https://niharshah.me/resume.pdf)',
        ],
        // Already a link, or not his: as it was.
        ['[Code](https://github.com/nihar5hah)', null],
        ['See https://evil.example/x and me@evil.example', null],
        ['github.com/someone-else', null],
    ])
        assert.equal(linked(said), shown ?? said);
});

test("Begu may link every project's own pages", () => {
    const { projects } = JSON.parse(source('../desktop/src/data/content.json'));
    for (const { links } of projects)
        for (const url of Object.values(links))
            assert.ok(safeBeguLink(url), url);
});

test('the chat renders model Markdown through the link filter, no raw HTML, no images', () => {
    const begu = source('../desktop/src/components/applications/Begu.tsx');
    assert.match(begu, /<ReactMarkdown\s+skipHtml\s+components=\{MARKDOWN\}/);
    assert.match(begu, /const safe = safeBeguLink\(href\)/);
    assert.match(begu, /img: \(\{ alt \}/);
    assert.doesNotMatch(begu, /rehype-raw|dangerouslySetInnerHTML/);
});
