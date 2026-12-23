import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
    // The shipped pictures: VP8 frame header, 14-bit width and height.
    for (const [name, sheet, columns, rows] of [
        ['room', ROOM, 3, 4],
        ['things', THINGS, 4, 3],
    ]) {
        const file = fs.readFileSync(
            new URL(`../static/room/light-${name}.webp`, import.meta.url),
        );
        const at = file.indexOf('VP8 ') + 14;
        assert.deepEqual(
            [
                file.readUInt16LE(at) & 0x3fff,
                file.readUInt16LE(at + 2) & 0x3fff,
            ],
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
        { isWebGL2: true, maxTextureSize: 4096 },
    ])
        assert.equal(create({ capabilities, extensions }), null);
    // Nothing to draw a half-float map into.
    assert.equal(create({ ...webgl2, extensions: { has: () => false } }), null);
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
    const cloth = add({}, new THREE.MeshStandardMaterial({ roughness: 1 }));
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
    // Only varnished boards mirror the window; only cloth has no glints.
    const has = (mesh, text) =>
        compile(mesh.material).fragmentShader.includes(text);
    assert.ok(has(floor, 'bakedReflections(vBakedAt'));
    assert.ok(!has(wall, 'bakedReflections(vBakedAt'));
    assert.ok(
        has(desk, 'bakedLampLight[i]') && !has(cloth, 'bakedLampLight[i]'),
    );
    // The two pieces have pages of their own, and the plan says where.
    assert.equal(baked.plan.length, 2);
    const span = (mesh, axis) => {
        const { page } = mesh.geometry.attributes;
        const at = Array.from({ length: page.count }, (_, i) =>
            page[axis](i),
        );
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
