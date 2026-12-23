import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import * as gltf from 'three/examples/jsm/loaders/GLTFLoader.js';
const require = createRequire(import.meta.url);
const ts = require('typescript');

function load(path, stubs = {}) {
    const exports = {};
    new Function(
        'require',
        'exports',
        ts.transpileModule(
            fs.readFileSync(
                new URL(`../src/Application/${path}`, import.meta.url),
                'utf8',
            ),
            {
                compilerOptions: {
                    module: ts.ModuleKind.CommonJS,
                    target: ts.ScriptTarget.ES2022,
                },
            },
        ).outputText,
    )(
        (name) =>
            name === 'three' ? THREE : (stubs[name] ?? { default: class {} }),
        exports,
    );
    return exports;
}

class Bitmap {
    closed = false;
    constructor(width, height = width) {
        Object.assign(this, { width, height });
    }
    close() {
        this.closed = true;
    }
}

test('phones get smaller pictures; tablets and desktops keep every pixel', () => {
    globalThis.ImageBitmap = Bitmap;
    globalThis.document = {
        createElement: () => ({ getContext: () => ({ drawImage() {} }) }),
    };
    const { shrinkTextures } = load('World/World.ts');
    const sizes = (tier, device) => {
        const texture = (image, still) => {
            const map = new THREE.Texture(image);
            map.anisotropy = 8;
            map.userData.still = still;
            return map;
        };
        const books = new Bitmap(2048);
        const maps = {
            map: texture(books),
            normalMap: texture(new Bitmap(1024, 512)),
            roughnessMap: texture(new Bitmap(256)),
        };
        const dial = texture({ width: 1024, height: 1024 }, true);
        const tv = texture({ width: 1024, height: 576 });
        const root = new THREE.Group();
        for (const material of [
            new THREE.MeshStandardMaterial(maps),
            new THREE.MeshBasicMaterial({ map: dial }),
            new THREE.MeshBasicMaterial({ map: tv }),
        ])
            root.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
        shrinkTextures(root, { tier, device });
        assert.equal(books.closed, maps.map.image !== books);
        return [
            ...[...Object.values(maps), dial, tv].map(
                ({ image }) => `${image.width}x${image.height}`,
            ),
            maps.map.anisotropy,
        ].join(' ');
    };
    const full = '2048x2048 1024x512 256x256 1024x1024 1024x576 8';
    const phone = { touch: true, screen: 390 };
    assert.equal(
        sizes('medium', phone),
        '1024x1024 512x256 256x256 512x512 1024x576 8',
    );
    assert.equal(
        sizes('low', phone),
        '512x512 256x128 256x256 512x512 1024x576 1',
    );
    assert.equal(sizes('medium', { touch: true, screen: 834 }), full, 'iPad');
    // A small laptop at 125% also has under 700 px of height.
    assert.equal(sizes('medium', { touch: false, screen: 614 }), full);
    assert.equal(sizes('high', { touch: false, screen: 900 }), full);
});

test('once uploaded, a model’s bitmap gives way to an <img> three.js can upload again', async () => {
    const bitmap = new Bitmap(4);
    const order = [];
    globalThis.self = globalThis;
    globalThis.ProgressEvent ??= class extends Event {};
    globalThis.createImageBitmap = async () => bitmap;
    globalThis.Image = class {
        complete = true;
        naturalWidth = 4;
        set src(url) {
            assert.match(url, /^blob:/);
            setTimeout(() => {
                order.push('still');
                this.onload();
            }, 20);
        }
    };
    const { default: Resources } = load('Utils/Resources.ts', {
        'three/examples/jsm/loaders/GLTFLoader.js': gltf,
        './assetUrl': { default: (path) => path },
        './Dequantize': { dequantize() {} },
    });
    const resources = Object.create(Resources.prototype);
    resources.setLoaders();
    const { gltfLoader } = resources.loaders;
    const bytes = Buffer.alloc(40);
    const model = {
        asset: { version: '2.0' },
        buffers: [
            {
                byteLength: 40,
                uri: `data:application/octet-stream;base64,${bytes.toString('base64')}`,
            },
        ],
        bufferViews: [
            { buffer: 0, byteLength: 36 },
            { buffer: 0, byteOffset: 36, byteLength: 4 },
        ],
        accessors: [
            { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
        ],
        images: [{ bufferView: 1, mimeType: 'image/webp' }],
        textures: [{ source: 0 }],
        materials: [
            { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
        ],
        meshes: [
            { primitives: [{ attributes: { POSITION: 0 }, material: 0 }] },
        ],
        nodes: [{ mesh: 0 }],
        scenes: [{ nodes: [0] }],
        scene: 0,
    };
    gltfLoader.load = (_url, done, _progress, failed) =>
        gltfLoader.parse(JSON.stringify(model), '', done, failed);
    const file = await new Promise((resolve, reject) => {
        Object.assign(resources, {
            sources: [{ name: 'mac', type: 'gltfModel', path: 'mac.glb' }],
            on() {},
            sourceFailed: reject,
            sourceLoaded: (_source, loaded) => resolve(loaded),
        });
        resources.startLoading();
    });
    assert.deepEqual(order, ['still'], 'loaded before its URL is revoked');
    assert.equal(file.parser, undefined, 'the file’s bytes are let go');
    const { map } = file.scene.children[0].material;
    const { version } = map;
    assert.equal(map.image, bitmap, 'the first upload is the bitmap');
    // What three.js calls at the end of an upload.
    map.onUpdate(map);
    assert.ok(bitmap.closed && map.image.complete && map.image !== bitmap);
    assert.equal(map.version, version, 'and it is not uploaded twice');
});
