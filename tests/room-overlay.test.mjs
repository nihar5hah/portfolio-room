import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const read = (path) =>
    fs.readFileSync(
        new URL(`../src/Application/${path}`, import.meta.url),
        'utf8',
    );

/** Transpile one of the room's modules; `stubs` answers its imports. */
function load(path, stubs) {
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(read(path), {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                jsx: ts.JsxEmit.React,
            },
        }).outputText,
    )((name) => {
        assert.ok(name in stubs, `Unexpected dependency: ${name}`);
        return stubs[name];
    }, exports);
    return exports;
}

/** Just enough DOM: a tree, `inert`, and focus that respects it. */
class Element {
    children = [];
    attributes = new Set();
    isConnected = true;
    constructor(parent) {
        this.parentElement = parent;
        parent?.children.push(this);
    }
    hasAttribute(name) {
        return this.attributes.has(name);
    }
    setAttribute(name) {
        this.attributes.add(name);
    }
    removeAttribute(name) {
        this.attributes.delete(name);
    }
    focus() {
        for (let el = this; el; el = el.parentElement)
            if (el.hasAttribute('inert')) return;
        document.activeElement = this;
    }
}

/** Just enough React to run one component's hooks for real. */
function mount(createComponent, attach) {
    const hooks = [];
    let at = 0,
        dirty = false;
    const same = (a, b) => a && b && a.every((v, i) => Object.is(v, b[i]));
    const React = {
        createElement: (type, props, ...children) => ({
            type,
            props,
            children,
        }),
        useState(initial) {
            const hook = (hooks[at++] ??= {
                value: typeof initial === 'function' ? initial() : initial,
            });
            return [
                hook.value,
                (value) => {
                    if (Object.is(value, hook.value)) return;
                    hook.value = value;
                    dirty = true;
                },
            ];
        },
        useRef: (current) => (hooks[at++] ??= { current }),
        useEffect(run, deps) {
            const hook = (hooks[at++] ??= { effect: true });
            hook.next = same(deps, hook.deps) ? null : run;
            hook.deps = deps;
        },
    };
    React.default = React;
    const component = createComponent(React);
    const view = {
        render() {
            do {
                dirty = false;
                at = 0;
                view.tree = component();
                attach(view.tree);
                const changed = hooks.filter((h) => h.effect && h.next);
                for (const h of changed) h.cleanup?.();
                for (const h of changed) h.cleanup = h.next();
            } while (dirty);
        },
        unmount: () => hooks.forEach((h) => h.cleanup?.()),
    };
    view.render();
    return view;
}

test('the TV is a modal dialog: the room behind is inert and told, the focus comes back, and it redraws only when the board does', () => {
    const saved = [
        'document',
        'window',
        'requestAnimationFrame',
        'cancelAnimationFrame',
    ].map((key) => [key, globalThis[key]]);
    const css = new Element();
    globalThis.document = {
        body: new Element(),
        getElementById: (id) => (id === 'css' ? css : null),
    };
    document.activeElement = document.body;
    const keys = new Set();
    globalThis.window = {
        addEventListener: (_type, fn) => keys.add(fn),
        removeEventListener: (_type, fn) => keys.delete(fn),
    };
    let frames = new Map(),
        id = 0;
    globalThis.requestAnimationFrame = (fn) => (frames.set(++id, fn), id);
    globalThis.cancelAnimationFrame = (n) => frames.delete(n);
    try {
        const room = new Element(document.body);
        const footer = new Element(room);
        const button = new Element(footer);
        const already = new Element(room);
        already.setAttribute('inert');
        let draws = 0;
        const board = {
            data: { state: 'in' },
            map: { version: 1 },
            canvas: {},
            describe: () => 'Live: Levante 0, Barcelona 2. LALIGA.',
        };
        const listeners = {},
            covered = [];
        const bus = {
            on: (name, fn) => ((listeners[name] = fn), () => {}),
            dispatch: (name, value) => {
                if (name === 'roomCovered')
                    covered.push([value, footer.hasAttribute('inert')]);
            },
        };
        let dialog;
        const attach = (tree) => {
            if (!tree)
                return (
                    dialog &&
                    (room.children.splice(room.children.indexOf(dialog), 1),
                    (dialog = null))
                );
            if (dialog) return;
            dialog = new Element(room);
            const visit = (node) => {
                if (!node?.props) return;
                if (node.props.ref)
                    node.props.ref.current =
                        node === tree
                            ? dialog
                            : node.type === 'canvas'
                              ? {
                                    getContext: () => ({
                                        drawImage: () => draws++,
                                    }),
                                }
                              : new Element(dialog);
                node.children.forEach(visit);
            };
            visit(tree);
        };
        const view = mount((react) => {
            const stubs = { react, './EventBus': { default: bus } };
            return load('UI/components/TvView.tsx', {
                react,
                '../../Application': {
                    default: class {
                        world = { environment: { matchBoard: board } };
                    },
                },
                '../EventBus': { default: bus },
                '../useOverlay': load('UI/useOverlay.ts', stubs),
                '../../config': { MATCH_STREAM_URL: '' },
            }).default;
        }, attach);
        const tick = () => {
            const due = frames;
            frames = new Map();
            due.forEach((fn) => fn());
            view.render();
        };
        const open = () => {
            button.focus();
            listeners.openTv();
            view.render();
        };

        assert.equal(view.tree, null);
        open();
        assert.equal(view.tree.props['aria-modal'], 'true');
        const words = view.tree.children.find(
            (c) => c.props?.id === 'tv-score',
        );
        const text = words.children[0];
        assert.match(
            text,
            /Live: Levante 0, Barcelona 2/,
            'the score, in words',
        );
        assert.deepEqual(covered, [['most', true]]);
        assert.ok(css.hasAttribute('inert'), 'the Mac is out of reach too');
        assert.equal(document.activeElement.parentElement, dialog);
        button.focus();
        assert.notEqual(document.activeElement, button, 'nothing behind it');

        assert.equal(draws, 1);
        for (let i = 0; i < 60; i++) tick();
        assert.equal(draws, 1, 'an unchanged board is not copied again');
        board.map.version++;
        tick();
        assert.equal(draws, 2);

        keys.forEach((fn) => fn({ key: 'Escape' }));
        view.render();
        assert.equal(view.tree, null);
        assert.equal(document.activeElement, button, 'back where it was');
        assert.deepEqual(covered.at(-1), [false, false]);
        assert.ok(!css.hasAttribute('inert') && !footer.hasAttribute('inert'));
        assert.ok(already.hasAttribute('inert'), 'what was inert stays so');
        assert.equal(frames.size, 0, 'no loop left running');

        open();
        view.unmount();
        assert.deepEqual(covered.at(-1), [false, false], 'and on unmount');
    } finally {
        for (const [key, value] of saved) globalThis[key] = value;
    }
});

test('the PS5 covers the room completely, through the same modal behaviour', () => {
    const source = read('UI/components/Ps5View.tsx');
    assert.match(source, /useOverlay\(view, open, 'full'\)/);
    assert.match(source, /ref=\{view\}\s+className="ps5-view"/);
});

test('phones load the room’s picture, tablets the small blueprint, the rest the full one', () => {
    const saved = [globalThis.window, globalThis.matchMedia];
    const { blueprintUrl } = load('UI/blueprint.ts', {
        '../Utils/assetUrl': { default: (path) => `${path}?v=1` },
    });
    const on = (innerWidth, touch) => {
        const fits = (query) =>
            query
                .split(', ')
                .some(
                    (part) =>
                        part.includes('coarse') === touch &&
                        (!part.includes('max-width: 700px') ||
                            innerWidth <= 700) &&
                        !part.includes('max-height'),
                );
        globalThis.window = { innerWidth };
        globalThis.matchMedia = (query) => ({
            matches: fits(query),
        });
        return blueprintUrl();
    };
    try {
        assert.equal(on(1440, false), '/room/blueprint.webp?v=1');
        assert.equal(on(390, true), '/room/cover.webp?v=1');
        assert.equal(on(1024, true), '/room/blueprint-small.webp?v=1');
    } finally {
        [globalThis.window, globalThis.matchMedia] = saved;
    }
});

test('room labels stay readable over a white wall, and phones never blur the room', () => {
    const css = read('UI/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const linear = (c) =>
        c / 255 <= 0.03928
            ? c / 255 / 12.92
            : ((c / 255 + 0.055) / 1.055) ** 2.4;
    const luminance = ([r, g, b]) =>
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    const contrast = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };
    const over = ([r, g, b, a = 1], under) =>
        [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
    const parse = (color) =>
        color.startsWith('#')
            ? (color.length === 4
                  ? [...color.slice(1)].map((c) => c + c)
                  : color.slice(1).match(/../g)
              ).map((c) => parseInt(c, 16))
            : color.match(/[\d.]+/g).map(Number);
    /** The last value `property` gets in rules with exactly this selector. */
    const value = (selector, property) => {
        let found;
        for (const [, selectors, body] of css.matchAll(
            /([^{}]+)\{([^{}]*)\}/g,
        )) {
            const own = selectors.split(',').map((s) => s.trim());
            const set = new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`).exec(
                body,
            );
            if (own.includes(selector) && set) found = set[1].trim();
        }
        assert.ok(found, `${selector} sets ${property}`);
        return found;
    };
    const wall = [255, 255, 255];
    const readable = (text, background, what) => {
        const behind = over(parse(background), wall);
        const ratio = contrast(over(parse(text), behind), behind);
        assert.ok(ratio >= 4.5, `${what}: ${ratio.toFixed(2)}`);
    };
    const mac = '.room-controls .enter-computer';
    readable(value(mac, 'color'), value(mac, 'background'), 'Use the Mac');
    readable(value(mac, 'color'), value(`${mac}:hover`, 'background'), 'hover');
    const pills = [...css.matchAll(/--pill:\s*([^;]+)/g)].map((m) => m[1]);
    assert.equal(pills.length, 2, 'solid, and frosted');
    for (const pill of pills) {
        readable(value('#begu-label', 'color'), pill, 'buttons');
        readable(value('#begu-label span', 'color'), pill, 'Say hi');
    }
    readable(
        value('.album-controls small', 'color'),
        value('.album-controls button', 'background').replace(
            'var(--pill)',
            pills[1],
        ),
        'the album',
    );
    for (const plain of [
        '.room-name',
        '.room-caption p',
        '.records-found',
        '.look-hint',
    ])
        readable(value(plain, 'color'), value(plain, 'background'), plain);

    // Touch: "Look around" is gone only while already looking around, so it
    // is there to press again after the Mac.
    assert.equal(
        value(".room-controls .look-around[data-on='true']", 'display'),
        'none',
    );
    assert.throws(() => value('.room-controls .look-around', 'display'));

    // Every blur sits in the one block for wide screens with a mouse, and
    // not on the low tier.
    const start = css.indexOf('@media (min-width: 701px) and (hover: hover)');
    const end = css.indexOf('\n}', start);
    assert.ok(start > 0);
    const outside = css.slice(0, start) + css.slice(end);
    assert.doesNotMatch(outside, /backdrop-filter/);
    for (const [, selector] of css
        .slice(css.indexOf('{', start) + 1, end)
        .matchAll(/([^{}]+)\{/g))
        assert.match(selector.trim(), /^html:not\(\[data-quality='low'\]\)/);
});
