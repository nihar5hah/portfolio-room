import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const source = (path) =>
    fs.readFileSync(new URL(path, import.meta.url), 'utf8');
function load(path, dependencies) {
    const exports = {};
    const code = require('typescript').transpileModule(source(path), {
        compilerOptions: {
            module: require('typescript').ModuleKind.CommonJS,
        },
    }).outputText;
    new Function('require', 'exports', code)((name) => {
        assert.ok(
            Object.hasOwn(dependencies, name),
            `Unexpected dependency: ${name}`,
        );
        return dependencies[name];
    }, exports);
    return exports;
}
const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise(setImmediate);
};

/** A minimal HTMLAudioElement: enough to observe what the room plays. */
class Media {
    attrs = {};
    paused = true;
    ended = false;
    currentTime = 0;
    volume = 1;
    loop = false;
    preload = '';
    playbackRate = 1;
    defaultPlaybackRate = 1;
    preservesPitch = true;
    plays = 0;
    pauses = 0;
    set src(value) {
        this.attrs.src = value;
        this.paused = true;
        this.ended = false;
    }
    get src() {
        return this.attrs.src ?? '';
    }
    removeAttribute(name) {
        delete this.attrs[name];
    }
    load() {}
    cloneNode() {
        const copy = new Media();
        copy.attrs = { ...this.attrs };
        copy.preload = this.preload;
        copy.loop = this.loop;
        return copy;
    }
    play() {
        this.paused = false;
        this.plays++;
        this.onplaying?.();
        return Promise.resolve();
    }
    pause() {
        this.paused = true;
        this.pauses++;
        this.onpause?.();
    }
}

function room(dataSaver = false) {
    const listeners = new Map();
    const bus = {
        on(name, callback) {
            listeners.set(name, [...(listeners.get(name) || []), callback]);
        },
        dispatch(name, value) {
            for (const callback of listeners.get(name) || []) callback(value);
        },
    };
    const docEvents = {},
        winEvents = {};
    const elements = [];
    const saved = Object.fromEntries(
        ['window', 'document', 'location', 'fetch'].map((key) => [
            key,
            globalThis[key],
        ]),
    );
    const forbidden = class {
        constructor() {
            throw new Error('Room audio must not create an AudioContext');
        }
    };
    globalThis.window = {
        AudioContext: forbidden,
        webkitAudioContext: forbidden,
        OfflineAudioContext: forbidden,
        addEventListener: (type, cb) =>
            (winEvents[type] = [...(winEvents[type] || []), cb]),
    };
    globalThis.document = {
        hidden: false,
        createElement(tag) {
            assert.equal(tag, 'audio', 'only <audio> elements make sound');
            const el = new Media();
            elements.push(el);
            return el;
        },
        body: { append() {} },
        addEventListener: (type, cb) =>
            (docEvents[type] = [...(docEvents[type] || []), cb]),
    };
    globalThis.location = { origin: 'http://localhost:5181' };
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({
            tracks: [
                { title: 'Track', album: 'mbdtf', src: '/audio/mbdtf/1.m4a' },
            ],
        }),
    });
    const volume = load('../src/Application/Audio/Volume.ts', {});
    const albumModule = load('../src/Application/Audio/AlbumAudio.ts', {
        '../UI/EventBus': { default: bus },
        './Volume': volume,
        '../Utils/Quality': { savesData: () => dataSaver },
        '../../../config/audio-library.json': {
            default: JSON.parse(source('../config/audio-library.json')),
        },
    });
    const Manager = load('../src/Application/Audio/AudioManager.ts', {
        './AlbumAudio': albumModule,
        '../UI/EventBus': { default: bus },
        './Volume': volume,
    }).default;
    const fire = (type, event = {}) =>
        (docEvents[type] || []).forEach((cb) => cb(event));
    const fireWindow = (type) => (winEvents[type] || []).forEach((cb) => cb());
    const restore = () => {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    };
    return { Manager, bus, fire, fireWindow, elements, restore };
}

test('room ambience and effects play on <audio> elements, never Web Audio', async () => {
    const r = room();
    try {
        const manager = new r.Manager();
        await flush();
        const { dry, wet, album } = manager;
        const music = album.audio;
        assert.match(dry.src, /\/audio\/atmosphere\/office\.mp3$/);
        assert.match(wet.src, /\/audio\/atmosphere\/office-muffled\.mp3$/);
        assert.ok(dry.loop && wet.loop);
        assert.equal(Object.keys(manager.templates.keyboardKeydown).length, 6);

        // Nothing plays before Enter, even with input.
        r.fire('mousedown', { inComputer: true });
        assert.ok(r.elements.every((el) => el.paused));
        assert.equal(manager.playing.size, 0);

        assert.equal(dry.preload, 'none', 'nothing is fetched while silent');
        assert.ok(
            Object.values(manager.templates)
                .flat()
                .every((el) => el.preload === 'none'),
        );
        r.bus.dispatch('loadingScreenDone');
        assert.equal(dry.paused, false, 'office ambience plays');
        assert.equal(dry.preload, 'auto', 'fetched once sound is on');
        assert.ok(wet.paused, 'the muffled copy waits until it can be heard');
        assert.equal(music.paused, false, 'music plays');
        const [startup] = manager.playing;
        assert.match(startup.src, /startup\.mp3$/);
        assert.equal(startup.volume, 0.25);

        // The camera drives the mix, volume only.
        for (let frame = 0; frame < 2000; frame++) {
            manager.update(800 + ((Math.sin(frame / 15) + 1) / 2) * 20000);
            for (const el of [dry, wet])
                assert.ok(el.volume >= 0 && el.volume <= 0.075);
            assert.ok(Math.abs(dry.volume + wet.volume - manager.level) < 1e-9);
        }
        for (const bad of [NaN, Infinity, -Infinity]) manager.update(bad);
        assert.ok(Number.isFinite(dry.volume) && Number.isFinite(wet.volume));
        manager.update(1000);
        assert.equal(dry.volume, 0, 'fully muffled at the Mac');
        assert.equal(wet.volume, 0.0375, 'and quieter');
        manager.update(20000);
        assert.equal(dry.volume, 0.075, 'open across the room');
        assert.equal(wet.volume, 0);

        // Clicks and keys: subtle, capped, released.
        for (let i = 0; i < 30; i++) {
            r.fire('mousedown', { inComputer: true });
            r.fire('keydown', { inComputer: true, key: `k${i}` });
        }
        assert.equal(manager.playing.size, 4, 'overlap capped at four');
        for (const el of [...manager.playing]) el.onended();
        assert.equal(manager.playing.size, 0);
        r.fire('keydown', { inComputer: true, key: 'a' });
        r.fire('keydown', { inComputer: true, key: 'a' });
        assert.equal(manager.playing.size, 1, 'held keys do not repeat');
        const [click] = manager.playing;
        assert.equal(click.volume, 0.16);
        r.fire('keydown', { key: 'x_AUTO_' });
        const typed = [...manager.playing].at(-1);
        assert.ok(typed.playbackRate > 3 && typed.preservesPitch === false);
        r.fire('mousedown', { inComputer: false });
        assert.equal(
            manager.playing.size,
            2,
            'clicks outside the Mac are silent',
        );

        // Sound off silences everything; on brings the room back, in step.
        r.bus.dispatch('muteToggle', true);
        assert.ok(dry.paused && wet.paused && music.paused);
        assert.equal(manager.playing.size, 0);
        assert.equal(click.src, '', 'released effects free their player');
        r.fire('mousedown', { inComputer: true });
        assert.equal(manager.playing.size, 0, 'muted input is silent');
        dry.currentTime = 7.5;
        manager.update(1000);
        r.bus.dispatch('muteToggle', false);
        assert.ok(!dry.paused && !wet.paused && !music.paused);
        assert.equal(wet.currentTime, 7.5, 'copies realigned');
    } finally {
        r.restore();
    }
});

test('media the browser paused resumes when the page returns; a chosen pause does not', async () => {
    const r = room();
    try {
        const manager = new r.Manager();
        await flush();
        r.bus.dispatch('loadingScreenDone');
        manager.update(1000); // at the Mac: both loops can be heard
        const music = manager.album.audio;
        // Browser-initiated pause (hidden page / back-forward cache).
        for (const el of [manager.dry, manager.wet, music]) el.paused = true;
        r.fireWindow('pageshow');
        assert.ok(!manager.dry.paused && !manager.wet.paused && !music.paused);
        for (const el of [manager.dry, music]) el.paused = true;
        r.fire('visibilitychange');
        assert.ok(!manager.dry.paused && !music.paused);
        for (const el of [manager.wet, music]) el.paused = true;
        r.fire('resume'); // a frozen page wakes
        assert.ok(!manager.wet.paused && !music.paused);
        // The visitor pauses the music: returning keeps it paused.
        manager.album.toggle();
        assert.equal(music.paused, true);
        r.fireWindow('pageshow');
        assert.equal(music.paused, true, 'a chosen pause is respected');
        assert.equal(manager.dry.paused, false, 'ambience still resumes');
        manager.album.toggle();
        assert.equal(music.paused, false);
        // Sound off stays off.
        r.bus.dispatch('muteToggle', true);
        r.fireWindow('pageshow');
        assert.ok(manager.dry.paused && music.paused);
    } finally {
        r.restore();
    }
});

test('Enter fetches only what can be heard; the rest waits for the Mac or a storm', async () => {
    const r = room();
    try {
        const manager = new r.Manager();
        await flush();
        const { dry, wet, templates } = manager;
        const waiting = () => {
            const names = Object.keys(templates).filter((name) =>
                templates[name].every((el) => el.preload === 'none'),
            );
            if (wet.preload === 'none') names.push('wet');
            return names.sort();
        };
        const mac = ['ccType', 'keyboardKeydown', 'mouseDown', 'mouseUp'];
        r.bus.dispatch('loadingScreenDone');
        manager.update(20000);
        assert.equal(dry.preload, 'auto');
        assert.deepEqual(waiting(), [
            'ccType',
            'finale',
            ...mac.slice(1),
            'startup',
            'thunder',
            'wet',
        ]);
        assert.equal(wet.plays, 0);
        r.bus.dispatch('weather', { rain: 1, storm: true });
        assert.deepEqual(waiting(), [
            'ccType',
            'finale',
            ...mac.slice(1),
            'startup',
            'wet',
        ]);
        r.bus.dispatch('enterMonitor');
        assert.deepEqual(waiting(), ['finale', 'startup']);
        assert.equal(wet.plays, 0, 'still too far away to hear it');

        // The muffled loop takes a second to arrive: it must join the dry
        // loop where that is by then, not where it was when asked for.
        const { play } = wet;
        wet.play = function () {
            this.paused = false;
            this.plays++;
            return Promise.resolve();
        };
        dry.currentTime = 5;
        manager.update(6000);
        assert.equal(wet.plays, 1);
        dry.currentTime = 6.2;
        wet.onplaying();
        assert.equal(wet.currentTime, 6.2, 'in step once it starts');
        wet.play = play;
        manager.update(20000);
        assert.equal(wet.paused, false, 'and it stays in step from then on');
        assert.equal(wet.plays, 1);
    } finally {
        r.restore();
    }
});

test('with data saver on, Enter stays silent until the visitor asks for sound', async () => {
    const r = room(true);
    try {
        const manager = new r.Manager();
        await flush();
        r.bus.dispatch('loadingScreenDone');
        assert.ok(r.elements.every((el) => el.paused));
        const sounds = r.elements.filter((el) => el.src);
        assert.ok(sounds.length > 10);
        assert.ok(sounds.every((el) => el.preload === 'none'));
        r.bus.dispatch('muteToggle', false);
        assert.ok(!manager.dry.paused && !manager.album.audio.paused);
    } finally {
        r.restore();
    }
});

test('laptop open/close and input never interrupt music or ambience', async () => {
    const r = room();
    try {
        const manager = new r.Manager();
        await flush();
        r.bus.dispatch('loadingScreenDone');
        const music = manager.album.audio;
        const url = music.src;
        for (let cycle = 0; cycle < 100; cycle++) {
            r.bus.dispatch('enterMonitor');
            manager.update(1600);
            r.fire('keydown', { inComputer: true, key: `k${cycle}` });
            r.fire('mousedown', { inComputer: true });
            for (const el of [...manager.playing]) el.onended?.();
            r.bus.dispatch('leftMonitor');
            manager.update(19000);
            music.currentTime++;
            assert.ok(
                !music.paused && !manager.dry.paused && !manager.wet.paused,
            );
            assert.equal(music.src, url);
        }
        assert.equal(music.plays, 1, 'no transition-triggered restarts');
        assert.equal(music.pauses, 0, 'no transition-triggered pauses');
        assert.equal(manager.dry.pauses + manager.wet.pauses, 0);
        assert.equal(music.volume, 0.06);
    } finally {
        r.restore();
    }
});

test('no Web Audio anywhere in room audio, and the muffled loop ships', () => {
    for (const file of [
        '../src/Application/Audio/AudioManager.ts',
        '../src/Application/Audio/AlbumAudio.ts',
        '../src/Application/Utils/Resources.ts',
    ])
        assert.doesNotMatch(
            source(file),
            /new\s+\w*AudioContext|createBiquadFilter|decodeAudioData|AudioLoader|AudioListener/,
            file,
        );
    assert.doesNotMatch(
        source('../src/Application/Audio/AudioManager.ts'),
        /from 'three'/,
    );
    const muffled = new URL(
        '../static/audio/atmosphere/office-muffled.mp3',
        import.meta.url,
    );
    assert.ok(fs.statSync(muffled).size > 100_000);
    const { default: resources } = load('../src/Application/sources.ts', {
        './Audio/AlbumAudio': { ALBUMS: { mbdtf: 'MBDTF' } },
    });
    assert.ok(resources.every((r) => r.type !== 'audio'));
    assert.match(
        source('../src/Application/World/World.ts'),
        /audioManager\.update\(\s*this\.application\.camera\.instance\.position\.length\(\)/,
    );
});

test('rain plays on its own loop only while it rains, eased by volume, and thunder follows lightning', async () => {
    const r = room();
    const timers = [];
    const setTimeoutSaved = globalThis.setTimeout;
    try {
        const manager = new r.Manager();
        await flush();
        const { rain } = manager;
        assert.match(rain.src, /\/audio\/atmosphere\/rain\.mp3$/);
        assert.ok(
            rain.loop && rain.preload === 'none',
            'fetched only once it rains',
        );
        r.bus.dispatch('loadingScreenDone');
        assert.ok(rain.paused, 'dry: silent');
        r.bus.dispatch('weather', { rain: 1 });
        assert.equal(rain.paused, false, 'raining: plays');
        manager.update(20000, 1 / 60);
        assert.ok(rain.volume < 0.01, 'fades in rather than starting loud');
        for (let i = 0; i < 600; i++) manager.update(20000, 1 / 60);
        assert.ok(
            rain.volume > 0.12 && rain.volume <= 0.16,
            'soft, under the music',
        );
        manager.update(1000, 1 / 60);
        assert.ok(rain.volume < 0.08, 'quieter at the Mac');
        r.bus.dispatch('muteToggle', true);
        assert.ok(rain.paused, 'Sound off silences it');
        r.bus.dispatch('muteToggle', false);
        assert.equal(rain.paused, false);
        r.bus.dispatch('weather', { rain: 0 });
        for (let i = 0; i < 900; i++) manager.update(20000, 1 / 60);
        assert.equal(rain.volume, 0);
        assert.ok(rain.paused, 'stops once it has faded out');
        // Lightning: thunder a moment later, as a capped one-shot.
        globalThis.setTimeout = (fn, ms) => timers.push([fn, ms]);
        r.bus.dispatch('lightning', {});
        assert.equal(timers.length, 1);
        assert.ok(timers[0][1] >= 900 && timers[0][1] <= 3100);
        timers[0][0]();
        const thunder = [...manager.playing].at(-1);
        assert.match(thunder.src, /thunder\.mp3$/);
        assert.ok(thunder.volume <= 0.3);
    } finally {
        globalThis.setTimeout = setTimeoutSaved;
        r.restore();
    }
});

test('iOS ignores element volume: there the same levels apply through a plain gain node', () => {
    const saved = { window: globalThis.window, document: globalThis.document };
    const savedNavigator = Object.getOwnPropertyDescriptor(
        globalThis,
        'navigator',
    );
    const device = (userAgent, platform = '', maxTouchPoints = 0) =>
        Object.defineProperty(globalThis, 'navigator', {
            value: { userAgent, platform, maxTouchPoints },
            configurable: true,
            writable: true,
        });
    try {
        const docEvents = {};
        const contexts = [];
        class Context {
            state = 'suspended';
            destination = { name: 'speakers' };
            nodes = [];
            constructor() {
                contexts.push(this);
            }
            resume() {
                this.state = 'running';
                return Promise.resolve();
            }
            createMediaElementSource(el) {
                const node = {
                    kind: 'source',
                    el,
                    to: [],
                    connect: (n) => node.to.push(n),
                    disconnect: () => (node.to = []),
                };
                this.nodes.push(node);
                return node;
            }
            createGain() {
                const node = {
                    kind: 'gain',
                    gain: { value: 1 },
                    to: [],
                    connect: (n) => node.to.push(n),
                    disconnect: () => (node.to = []),
                };
                this.nodes.push(node);
                return node;
            }
        }
        // Current iOS reads back whatever is set, yet plays at full level:
        // so the iPhone must be recognised, not probed.
        class FixedMedia {
            volume = 1;
        }
        globalThis.window = { AudioContext: Context };
        globalThis.document = {
            hidden: false,
            createElement: () => new FixedMedia(),
            addEventListener: (type, cb) =>
                (docEvents[type] = [...(docEvents[type] || []), cb]),
        };
        const loadVolume = () => load('../src/Application/Audio/Volume.ts', {});
        device(
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
            'MacIntel',
            0,
        );
        assert.equal(loadVolume().volumeIsFixed(), false, 'a Mac sets volume');
        device(
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
            'MacIntel',
            5,
        );
        assert.equal(
            loadVolume().volumeIsFixed(),
            true,
            'an iPad that says Mac',
        );
        device(
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/128 Mobile Safari/537.36',
            'Linux armv8l',
            5,
        );
        assert.equal(
            loadVolume().volumeIsFixed(),
            false,
            'Android sets volume',
        );
        device(
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1',
            'iPhone',
            5,
        );
        const { setVolume, releaseVolume, volumeIsFixed, describeVolume } =
            loadVolume();
        assert.equal(
            volumeIsFixed(),
            true,
            'an iPhone, though volume reads back',
        );
        const music = new FixedMedia();
        setVolume(music, 0.06);
        assert.equal(contexts.length, 1, 'one context for the whole room');
        const [ctx] = contexts;
        const gain = ctx.nodes.find((n) => n.kind === 'gain');
        assert.equal(gain.gain.value, 0.06, 'the music at 6%, not 100%');
        const source = ctx.nodes.find((n) => n.kind === 'source');
        assert.deepEqual(source.to, [gain]);
        assert.deepEqual(
            gain.to,
            [ctx.destination],
            'gain straight to the speakers',
        );
        setVolume(music, 0.03);
        assert.equal(gain.gain.value, 0.03, 'later changes (fades) reuse it');
        assert.equal(ctx.nodes.length, 2);
        setVolume(music, 7);
        assert.equal(gain.gain.value, 1, 'clamped');
        assert.equal(
            ctx.state,
            'suspended',
            'silent, never loud, before a tap',
        );
        docEvents.pointerdown.forEach((cb) => cb());
        assert.equal(ctx.state, 'running', 'the first tap (Enter) starts it');
        ctx.state = 'interrupted'; // a call, or the phone locked
        document.hidden = false;
        docEvents.visibilitychange.forEach((cb) => cb());
        assert.equal(ctx.state, 'running', 'back when the page returns');
        const click = new FixedMedia();
        setVolume(click, 0.16);
        const clickGain = ctx.nodes.at(-1);
        releaseVolume(click);
        assert.deepEqual(clickGain.to, [], 'a finished click lets go');
        assert.match(describeVolume(), /levels by: gain node/);
        assert.match(describeVolume(), /audio context: running/);
    } finally {
        globalThis.window = saved.window;
        globalThis.document = saved.document;
        if (savedNavigator)
            Object.defineProperty(globalThis, 'navigator', savedNavigator);
    }
});

test('the volume helper is a gain and nothing else: no filters, no decoding', () => {
    const volume = source('../src/Application/Audio/Volume.ts');
    assert.doesNotMatch(
        volume,
        /createBiquadFilter|createConvolver|createDynamicsCompressor|decodeAudioData|OfflineAudioContext|requestAnimationFrame/,
    );
    assert.match(
        source('../src/Application/Audio/AlbumAudio.ts'),
        /crossOrigin = 'anonymous'/,
    );
    for (const file of [
        '../src/Application/Audio/AudioManager.ts',
        '../src/Application/Audio/AlbumAudio.ts',
    ])
        assert.doesNotMatch(
            source(file).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''),
            /\.volume\s*=/,
            `${file} sets levels through Volume.ts`,
        );
});
