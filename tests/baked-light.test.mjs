import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as THREE from 'three';
import { world } from './layout.mjs';

const { default: BakedLight, TILES } = world('BakedLight.ts');
const { AIR, AIR_ACROSS, LAMPS, PAGES, ROOM, THINGS, layPages } =
    world('LightLayout.ts');
const read = (path) =>
    fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const extensions = { has: (name) => name === 'EXT_color_buffer_float' };
const webgl2 = {
    capabilities: { isWebGL2: true, maxTextureSize: 8192 },
    extensions,
};
const atlas = () => Object.assign(new THREE.Texture(), { image: {} });
const create = (renderer = webgl2) =>
    BakedLight.create(renderer, atlas(), atlas());

test('the site and the bake scripts agree on where everything is', () => {
    const site = read('src/Application/World/BakedLight.ts');
    const bake = read('scripts/bake-light.py');
    const pack = read('scripts/bake-light-pack.py');
    assert.deepEqual(
        [...pack.match(/TILES = \[([\s\S]*?)\]/)[1].matchAll(/"(\w+)"/g)].map(
            (m) => m[1],
        ),
        [...TILES],
        'same lights, same order',
    );
    // Every tile but the last (how open each spot is) has its lamps.
    assert.deepEqual(Object.keys(LAMPS).sort(), TILES.slice(0, -1).sort());
    const rects = (source, pattern) =>
        Object.fromEntries(
            [...source.matchAll(pattern)].map((m) => [
                m[1],
                m[2].split(',').map(Number),
            ]),
        );
    const placed = rects(site, /^ {4}(\w+): \[([\d, ]+)\],$/gm);
    assert.equal(Object.keys(placed).length, 6);
    assert.deepEqual(
        rects(bake, /^ {4}"(\w+)": \(([\d, ]+)\),$/gm),
        placed,
        'each surface sits in the same place',
    );
    const number = (source, name) =>
        Number(source.match(new RegExp(`^${name} = (\\d+)$`, 'm'))[1]);
    assert.equal(number(bake, 'PAGES'), PAGES.height);
    assert.equal(number(pack, 'PAGES'), PAGES.height);
    const counts = `(${AIR.counts.join(', ')})`;
    assert.ok(bake.includes(`AIR_COUNTS = ${counts}`));
    assert.ok(pack.includes(`AIR = ${counts}`));
    for (const corner of [AIR.from, AIR.to])
        assert.ok(bake.includes(`(${corner.join(', ')})`));
    assert.equal(AIR_ACROSS, Math.floor(1024 / AIR.counts[0]));
    assert.equal(
        read('scripts/assets/kit.py').match(/^DENSITY = (\d+)$/m)[1],
        '80',
    );
    // The shipped pictures: 14-bit width and height after the frame header. The
    // room's is lossless (VP8L): its 16 bits lie across two channels.
    for (const [name, sheet, columns, rows, frame] of [
        ['room', ROOM, 3, 4, 'VP8L'],
        ['things', THINGS, 4, 3, 'VP8 '],
    ]) {
        const file = fs.readFileSync(
            new URL(`../static/room/light-${name}.webp`, import.meta.url),
        );
        const at = file.indexOf(frame);
        assert.ok(at > 0, `${name} is ${frame}`);
        const bits =
            frame === 'VP8L'
                ? file.readUInt32LE(at + 9)
                : file.readUInt32LE(at + 14);
        const more = frame === 'VP8L' ? 1 : 0;
        const second = frame === 'VP8L' ? 14 : 16;
        assert.deepEqual(
            [(bits & 0x3fff) + more, ((bits >>> second) & 0x3fff) + more],
            [columns * sheet.width, rows * sheet.height],
            name,
        );
    }
});

test('pages never overlap, never leave the sheet, and grow with the piece', () => {
    const areas = [6, 0.5, 12, 3, 3, 0.45, 25, 1.2, 9, 9, 2, 0.8, 30, 14];
    const pages = layPages(areas);
    const inside = (p) =>
        p.x >= 0 &&
        p.y >= 0 &&
        p.x + p.size <= PAGES.width &&
        p.y + p.size <= PAGES.height;
    assert.ok(pages.every(inside));
    pages.forEach((a, i) =>
        pages.slice(i + 1).forEach((b) => {
            const apart =
                a.x + a.size <= b.x ||
                b.x + b.size <= a.x ||
                a.y + a.size <= b.y ||
                b.y + b.size <= a.y;
            assert.ok(apart);
        }),
    );
    assert.ok(pages[12].size > pages[0].size && pages[0].size > pages[1].size);
    // Ten times the furniture still fits.
    assert.ok(layPages(Array(140).fill(12)).every(inside));
});

test('without WebGL 2, room for the pictures, or a picture itself, the lights stay live', () => {
    assert.ok(create());
    assert.equal(BakedLight.create(webgl2, atlas(), undefined), null);
    // The stand-in for a download that failed (Resources.ts sourceFailed).
    const failed = new THREE.DataTexture(null, 1, 1);
    assert.equal(BakedLight.create(webgl2, atlas(), failed), null);
    assert.equal(BakedLight.create(webgl2, failed, atlas()), null);
    for (const capabilities of [
        { isWebGL2: false, maxTextureSize: 8192 },
        { isWebGL2: true, maxTextureSize: 2048 },
    ])
        assert.equal(create({ capabilities, extensions }), null);
    // Nothing to draw a half-float map into.
    assert.equal(create({ ...webgl2, extensions: { has: () => false } }), null);
});

test('a device that stops at 4096 px gets the tall picture in two halves', () => {
    const drawn = [];
    const uploads = [];
    const sent = [];
    globalThis.document = {
        createElement: () => ({
            getContext: () => ({
                drawImage: (_image, x, y) => drawn.push([x, y]),
            }),
        }),
    };
    const renderer = {
        capabilities: { isWebGL2: true, maxTextureSize: 4096 },
        extensions,
        getRenderTarget: () => null,
        setRenderTarget() {},
        render() {},
        initTexture: (half) => {
            const { image, format, flipY } = half;
            sent.push(half);
            uploads.push([image.width, image.height, format, flipY]);
        },
    };
    const shader = (baked) => baked.scenes.things.children[0].material;
    const whole = shader(create());
    assert.doesNotMatch(whole.fragmentShader, /halves|lower/);
    const baked = create(renderer);
    const { fragmentShader, uniforms } = shader(baked);
    assert.match(fragmentShader, /halves\(\(tile \+ at\)/);
    // Rows 0 and 1 come from the first upload below, row 2 from the second.
    assert.match(
        fragmentShader,
        /row = at\.y \* 3\.0;\s+return row < 2\.0\s+\? texture2D\(atlas, vec2\(at\.x, row \/ 2\.0\)\)\s+: texture2D\(lower, vec2\(at\.x, row - 2\.0\)\);/,
    );
    assert.ok(uniforms.lower.value !== uniforms.atlas.value);
    baked.render(renderer);
    assert.deepEqual(uploads, [
        [4096, 2 * THINGS.height, THREE.RedFormat, false],
        [4096, THINGS.height, THREE.RedFormat, false],
    ]);
    assert.ok(sent[0] === uniforms.atlas.value);
    assert.ok(sent[1] === uniforms.lower.value);
    assert.deepEqual(drawn, [
        [0, -0],
        [0, -2 * THINGS.height],
    ]);
    assert.equal(uniforms.atlas.value.image.width, 0, 'the canvas is let go');
    baked.set('floorLamp', new THREE.Color('#ffaa66'), 1);
    baked.render(renderer);
    assert.equal(uploads.length, 2, 'a lamp does not upload it again');
    baked.restore();
    baked.render(renderer);
    assert.equal(uploads.length, 4, 'a lost context does');
});

const compile = (material) => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
};

test('every surface takes its light from the traced maps and nothing else', () => {
    const baked = create();
    const room = new THREE.Group();
    const add = (
        mark,
        material = new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    ) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(3300, 3300, 3300),
            material,
        );
        mesh.geometry.setAttribute('uv2', mesh.geometry.attributes.uv);
        Object.assign(mesh.userData, mark);
        room.add(mesh);
        return mesh;
    };
    const floor = add({ shell: 'floor', varnish: true });
    const wall = add({ shell: 'walls' });
    const rail = add({ shell: 'trim' });
    const desk = add({ page: 'uv2' });
    const ball = add({});
    const cloth = add({}, new THREE.MeshStandardMaterial());
    const nested = add({ page: 'uv2' });
    desk.add(nested);
    baked.furnish(room);
    for (const mesh of [floor, wall, rail, desk, ball, cloth, nested]) {
        assert.ok(!mesh.receiveShadow && !mesh.castShadow);
        const shader = compile(mesh.material);
        assert.doesNotMatch(shader.fragmentShader, /< NUM_\w+_LIGHTS/);
        assert.match(shader.fragmentShader, /iblIrradiance = baked\.rgb \* PI/);
        assert.equal(
            shader.uniforms.bakedRoom.value,
            baked.targets.room.texture,
        );
        assert.equal(
            shader.uniforms.bakedThings.value,
            baked.targets.things.texture,
        );
    }
    const light = (mesh) =>
        compile(mesh.material).fragmentShader.match(/vec4 baked = (\w+)/)[1];
    assert.deepEqual([floor, wall, rail, desk, ball].map(light), [
        'texture2D',
        'texture2D',
        'bakedTrim',
        'texture2D',
        'bakedAir',
    ]);
    // Only varnished boards mirror the window.
    const has = (mesh, text) =>
        compile(mesh.material).fragmentShader.includes(text);
    assert.ok(has(floor, 'bakedReflections(vBakedAt'));
    assert.ok(!has(wall, 'bakedReflections(vBakedAt'));
    // Matt paint and cloth share the shiny shader, and skip them as it runs.
    assert.ok(
        has(desk, 'bakedLampLight[i]') && has(cloth, 'bakedLampLight[i]'),
    );
    assert.match(
        compile(desk.material).fragmentShader,
        /#ifndef USE_ROUGHNESSMAP\s+if \(roughness < 0\.9\)\s+#endif\s+\{\s+vec3 bakedGrey/,
    );
    // Drawn after the furniture that hides much of it.
    assert.deepEqual(
        [floor, wall, rail, desk, ball].map((mesh) => mesh.renderOrder),
        [0.5, 0.5, 0.5, 0, 0],
    );
    // The two pieces have pages of their own, and the plan says where.
    assert.equal(baked.plan.length, 2);
    const span = (mesh, axis) => {
        const { page } = mesh.geometry.attributes;
        const at = Array.from({ length: page.count }, (_, i) => page[axis](i));
        return [Math.min(...at), Math.max(...at)];
    };
    assert.ok(
        ['getX', 'getY'].some((axis) => {
            const [a, b] = [span(desk, axis), span(nested, axis)];
            return a[1] <= b[0] || b[1] <= a[0];
        }),
        'side by side, not on top of each other',
    );
});

test('the weave costs one look through the air, and phones guess it, with one lamp’s glints', () => {
    const dress = (plain) => {
        const material = new THREE.MeshStandardMaterial({
            roughness: 0.5,
            normalMap: new THREE.Texture(),
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
        BakedLight.create(webgl2, atlas(), atlas(), plain).apply(mesh, 'walls');
        const { fragmentShader } = compile(material);
        return {
            key: material.customProgramCacheKey(),
            looks: fragmentShader.match(/baked(Air|Both)\(vBakedAt/g) ?? [],
            glints: +fragmentShader.match(
                /i < (\d+); i\+\+\) \{\s+vec3 way/,
            )[1],
            fragmentShader,
        };
    };
    const full = dress(false),
        low = dress(true);
    assert.deepEqual(full.looks, ['bakedBoth(vBakedAt']);
    // The bumped normal over the smooth one: the same twice shows no weave.
    for (const line of [
        'bakedBoth(vBakedAt + bakedFlat * 330.0, bakedUp, bakedFlat)',
        'vec3 w = plain * plain;',
        'return vec2(dot(n * n, sides), dot(w, own));',
        'bakedWeave.x / bakedWeave.y',
    ])
        assert.ok(full.fragmentShader.includes(line), line);
    // Where relief turns to another side, the smooth one reads its own.
    for (const axis of ['x', 'y', 'z'])
        assert.ok(
            full.fragmentShader.includes(
                `if ((n.${axis} > 0.0) != (plain.${axis} > 0.0) && w.${axis} > 0.004)`,
            ),
        );
    assert.ok(full.glints > 1);
    assert.deepEqual(low.looks, []);
    assert.ok(low.fragmentShader.includes('dot(bakedUp - bakedFlat'));
    assert.equal(low.glints, 1);
    assert.notEqual(full.key, low.key, 'two programs, never mixed up');
});

test('phones, and a room that starts on the low tier, are dressed plain', () => {
    const { outputText } = ts.transpileModule(
        read('src/Application/World/Environment.ts'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    );
    const plain = (tier, touch = false) => {
        const app = {
            quality: { tier, device: { touch } },
            renderer: { instance: {} },
            resources: { items: { texture: {} } },
            scene: {},
        };
        const seen = [];
        const exports = {};
        new Function('require', 'exports', outputText)((name) => {
            if (name === 'three')
                return {
                    ...THREE,
                    PMREMGenerator: class {
                        fromScene = () => ({});
                        dispose() {}
                    },
                };
            if (name.endsWith('RoomEnvironment.js'))
                return { RoomEnvironment: THREE.Group };
            if (name === '../Application')
                return {
                    default: class {
                        constructor() {
                            return app;
                        }
                    },
                };
            if (name === './Weather') return { default: class {} };
            if (name === './BakedLight')
                return {
                    default: {
                        create: (...args) => {
                            seen.push(args[3]);
                            throw new Error('seen enough');
                        },
                    },
                };
            return name === './LightLayout' ? world('LightLayout.ts') : {};
        }, exports);
        assert.throws(() => new exports.default(), /seen enough/);
        return seen[0];
    };
    assert.deepEqual(
        ['low', 'medium', 'high'].map((tier) => plain(tier)),
        [true, false, false],
    );
    assert.equal(plain('medium', true), true);
});

test('lamps that are off are skipped, but never the tile kept as alpha', () => {
    const { fragmentShader } = create().scenes.room.children[0].material;
    assert.ok(
        fragmentShader.includes(
            `if (i < ${TILES.length - 1} && tints[i] == vec3(0.0)) continue;`,
        ),
    );
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    );
    create().apply(mesh, 'air');
    assert.match(
        compile(mesh.material).fragmentShader,
        /if \(dot\(arrives, bakedGrey\) \* bakedKeen <= bakedHere\) continue;/,
    );
});

test('three.js still words its reflections as the shader expects', () => {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial(),
    );
    create().apply(mesh, 'air');
    const { fragmentShader } = compile(mesh.material);
    assert.match(
        fragmentShader,
        /if \(bakedMatt < 1\.0\) radiance = mix\(getIBL/,
    );
    assert.ok(!fragmentShader.includes('iblIrradiance += getIBLIrradiance('));
});

test('scans with different pictures share one shader; the rest keep theirs', () => {
    const picture = () => new THREE.Texture();
    const scan = (settings) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.MeshStandardMaterial(settings),
        );
        create().apply(mesh, 'air');
        const { map, normalMap, roughnessMap, metalnessMap, emissiveMap } =
            mesh.material;
        return [map, normalMap, roughnessMap, metalnessMap, emissiveMap].map(
            Boolean,
        );
    };
    const full = Array(5).fill(true);
    assert.deepEqual(scan({ normalMap: picture() }), full);
    assert.deepEqual(scan({ map: picture(), roughnessMap: picture() }), full);
    assert.deepEqual(scan({ map: picture() }), full, 'and small plain things');
    assert.deepEqual(scan({}), full);
    // Clear ones share one too, which is another: three.js sees to that.
    assert.deepEqual(scan({ map: picture(), transparent: true }), full);
    // Folds and grooves are shaders of their own whatever they carry.
    for (const own of [{ vertexColors: true }, { bumpMap: picture() }])
        assert.ok(scan({ map: picture(), ...own }).includes(false));
});

test('16 bits of light come back from two channels, only for the room', () => {
    const source = (sheet) =>
        create().scenes[sheet].children[0].material.fragmentShader;
    const [, high, low, whole] = source('room')
        .match(/\.rg, vec2\(([\d.]+), ([\d.]+)\) \/ ([\d.]+)\)/)
        .map(Number);
    // bake-light-pack.py: the high byte in red, the low one in green.
    for (const code of [0, 1, 255, 256, 40000, 65535])
        assert.ok(
            Math.abs(
                (((code >> 8) / 255) * high + ((code & 255) / 255) * low) /
                    whole -
                    code / 65535,
            ) < 1e-9,
        );
    assert.doesNotMatch(source('things'), /\.rg/);
});

test('what glows has no page of light, switched on or not', () => {
    const baked = create();
    const lamp = new THREE.Group();
    lamp.userData.page = 'uv2';
    for (const emissive of ['#000000', '#ffd9a0']) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(3300, 3300, 3300),
            new THREE.MeshStandardMaterial({ emissive, emissiveIntensity: 0 }),
        );
        mesh.geometry.setAttribute('uv2', mesh.geometry.attributes.uv);
        lamp.add(mesh);
    }
    baked.furnish(lamp);
    assert.deepEqual(
        lamp.children.map((mesh) => !!mesh.geometry.attributes.page),
        [true, false],
    );
});

test('a scan whose cloth repeats takes the air, not a page', () => {
    const baked = create();
    const scan = (repeat) => {
        const object = new THREE.Group();
        object.userData.page = 'uv';
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(3300, 3300, 3300),
            new THREE.MeshStandardMaterial(),
        );
        const { uv } = mesh.geometry.attributes;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeat);
        object.add(mesh);
        baked.furnish(object);
        return !!mesh.geometry.attributes.page;
    };
    assert.deepEqual([scan(1), scan(3)], [true, false]);
});

test('boards have a tone each, and limewash is read on walls alone', () => {
    const baked = create();
    baked.clouds(new THREE.Texture());
    const dressed = (source, varnish) => {
        const material = new THREE.MeshStandardMaterial({
            map: new THREE.Texture(),
            roughnessMap: new THREE.Texture(),
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
        baked.apply(mesh, source, varnish);
        return compile(material).fragmentShader;
    };
    const [floor, wall] = [dressed('floor', true), dressed('walls', false)];
    assert.match(floor, /const float joints\[9\]/);
    assert.match(floor, /sampledDiffuseColor\.g \/ bakedGrain/);
    assert.doesNotMatch(floor, /texture2D\(bakedClouds/);
    assert.match(wall, /texture2D\(bakedClouds/);
    assert.doesNotMatch(wall, /joints/);
});

test('a material shared by two kinds of surface is split, hooks and all', () => {
    const baked = create();
    const shared = new THREE.MeshStandardMaterial();
    let called = 0;
    shared.onBeforeCompile = () => called++;
    shared.customProgramCacheKey = () => 'fur';
    const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), shared);
    const [first, second, third] = [mesh(), mesh(), mesh()];
    baked.apply(first, 'air');
    baked.apply(second, 'floor');
    baked.apply(third, 'air');
    assert.equal(first.material, shared, 'the first keeps its own');
    assert.notEqual(second.material, shared);
    assert.equal(third.material, shared);
    for (const { material } of [first, second]) {
        compile(material);
        assert.match(material.customProgramCacheKey(), /^fur\|baked:/);
    }
    assert.equal(called, 2, 'what the material did before still happens, once');
});

test('the maps are redrawn only when a light really changes, and after a lost context', () => {
    const baked = create();
    let drawn = 0;
    const renderer = {
        getRenderTarget: () => null,
        setRenderTarget: () => undefined,
        render: () => drawn++,
    };
    const warm = new THREE.Color('#ffaa66');
    baked.set('floorLamp', warm, 1);
    assert.equal(baked.render(renderer), true);
    baked.set('floorLamp', warm, 1);
    assert.equal(baked.render(renderer), false);
    assert.equal(drawn, 2, 'same light, same two maps');
    baked.set('floorLamp', warm, 0.5);
    baked.render(renderer);
    assert.equal(drawn, 4);
    baked.restore();
    baked.render(renderer);
    assert.equal(drawn, 6);
});

test('the shaders recorded for a first visit are the ones of today', () => {
    // Else a visitor waits for them twice as long (Utils/Rehearsal.ts).
    for (const [shape, plain] of [
        ['phone', true],
        ['high', false],
    ]) {
        const { lines, programs } = JSON.parse(
            read(`static/room/shaders-${shape}.json`),
        );
        assert.ok(programs.length > 30 && programs.length < 45);
        const known = new Set(lines);
        for (const source of ['page', 'air', 'walls'])
            for (const pictures of [
                { map: new THREE.Texture(), normalMap: new THREE.Texture() },
                source === 'walls' ? { normalMap: new THREE.Texture() } : {},
            ]) {
                const material = new THREE.MeshStandardMaterial(pictures);
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
                const light = BakedLight.create(
                    webgl2,
                    atlas(),
                    atlas(),
                    plain,
                );
                if (source === 'walls') light.clouds(new THREE.Texture());
                light.apply(mesh, source);
                const { vertexShader, fragmentShader } = compile(mesh.material);
                for (const line of `${vertexShader}\n${fragmentShader}`.split(
                    '\n',
                ))
                    if (/baked|vBaked/.test(line))
                        assert.ok(
                            known.has(line),
                            `scripts/record-shaders.js again (${shape}): ${line.trim()}`,
                        );
            }
    }
});
