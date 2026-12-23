import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { world } from './layout.mjs';

const BakedLight = world('BakedLight.ts').default;
const read = (path) =>
    fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const extensions = { has: (name) => name === 'EXT_color_buffer_float' };
const webgl2 = {
    capabilities: { isWebGL2: true, maxTextureSize: 4096 },
    extensions,
};
const atlas = () => Object.assign(new THREE.Texture(), { image: {} });

test('the site and the bake scripts agree on the atlas', () => {
    const site = read('src/Application/World/BakedLight.ts');
    const bake = read('scripts/bake-light.py');
    const pack = read('scripts/bake-light-pack.py');
    const tiles = [
        ...site.match(/const TILES = \[([\s\S]*?)\]/)[1].matchAll(/'(\w+)'/g),
    ].map((m) => m[1]);
    assert.deepEqual(
        [...pack.match(/TILES = \{([\s\S]*?)\}/)[1].matchAll(/"(\w+)"/g)].map(
            (m) => m[1],
        ),
        tiles,
        'same lights, same order',
    );
    for (const tile of tiles) assert.match(bake, new RegExp(`"${tile}"`));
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
    // Lossy WebP: VP8 frame header, 14-bit width and height.
    const file = fs.readFileSync(
        new URL('../static/room/light-atlas.webp', import.meta.url),
    );
    const at = file.indexOf('VP8 ') + 14;
    assert.deepEqual(
        [file.readUInt16LE(at) & 0x3fff, file.readUInt16LE(at + 2) & 0x3fff],
        [3 * 1024, 4 * 704],
    );
});

test('without WebGL 2, room for the atlas, or the atlas itself, the lights stay live', () => {
    assert.ok(BakedLight.create(webgl2, atlas()));
    assert.equal(BakedLight.create(webgl2, undefined), null);
    // The stand-in for a download that failed (Resources.ts sourceFailed).
    assert.equal(
        BakedLight.create(webgl2, new THREE.DataTexture(null, 1, 1)),
        null,
    );
    for (const capabilities of [
        { isWebGL2: false, maxTextureSize: 4096 },
        { isWebGL2: true, maxTextureSize: 2048 },
    ])
        assert.equal(
            BakedLight.create({ capabilities, extensions }, atlas()),
            null,
        );
    // Nothing to draw a half-float map into.
    assert.equal(
        BakedLight.create(
            { ...webgl2, extensions: { has: () => false } },
            atlas(),
        ),
        null,
    );
});

test('a lit surface takes its light from the map and nothing else', () => {
    const baked = BakedLight.create(webgl2, atlas());
    for (const [surface, varnish] of [
        ['floor', true],
        ['floor', false],
        ['walls', false],
    ]) {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshStandardMaterial(),
        );
        baked.apply(mesh, surface, varnish);
        assert.ok(!mesh.receiveShadow && !mesh.castShadow);
        const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
        const shader = { uniforms: {}, vertexShader, fragmentShader };
        mesh.material.onBeforeCompile(shader);
        assert.match(shader.vertexShader, /vBakedUv = st/);
        assert.match(shader.fragmentShader, /irradiance \+= baked \* PI/);
        assert.match(shader.fragmentShader, /iblIrradiance = vec3\(0\.0\)/);
        assert.doesNotMatch(shader.fragmentShader, /< NUM_\w+_LIGHTS/);
        assert.equal(
            /bakedReflections\(vBakedAt/.test(shader.fragmentShader),
            varnish,
        );
        assert.equal(shader.uniforms.bakedMap.value, baked.target.texture);
    }
});

test('the map is redrawn only when a light really changes, and after a lost context', () => {
    const baked = BakedLight.create(webgl2, atlas());
    let drawn = 0;
    const renderer = {
        getRenderTarget: () => null,
        setRenderTarget: () => undefined,
        render: () => drawn++,
    };
    const warm = new THREE.Color('#ffaa66');
    baked.set('floorLamp', warm, 1);
    baked.render(renderer);
    baked.set('floorLamp', warm, 1);
    baked.render(renderer);
    assert.equal(drawn, 1, 'same light, same map');
    baked.set('floorLamp', warm, 0.5);
    baked.render(renderer);
    assert.equal(drawn, 2);
    baked.restore();
    baked.render(renderer);
    assert.equal(drawn, 3);
});
