import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import layout from './layout.mjs';
import { dequantize } from './dequantize.mjs';
const ts = createRequire(import.meta.url)('typescript');

function load(name, modules) {
    const exports = {};
    const source = fs.readFileSync(
        new URL(`../src/Application/World/${name}.ts`, import.meta.url),
        'utf8',
    );
    new Function(
        'require',
        'exports',
        ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
            },
        }).outputText,
    )((id) => modules[id], exports);
    return exports;
}
const fur = load('Fur', { three: THREE });
const paws = load('Paws', { three: THREE });
const Husky = load('Husky', {
    three: THREE,
    './Layout': layout,
    './Fur': fur,
    './Paws': paws,
}).default;

async function begu() {
    const bytes = fs.readFileSync(
        new URL('../static/models/Begu/husky.glb', import.meta.url),
    );
    await MeshoptDecoder.ready;
    const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(new Uint8Array(bytes).buffer, '');
    dequantize(gltf.scene); // as Resources does on load
    return { gltf, dog: new Husky(gltf) };
}
const meshes = (dog) => {
    const all = [];
    dog.group.traverse((part) => part.isSkinnedMesh && all.push(part));
    return all;
};
const shells = (dog) =>
    meshes(dog).filter((mesh) => mesh.name.startsWith('Begu fur'));

test('each tier draws its number of shells, and changing tier never rebuilds the coat', async () => {
    const { dog } = await begu();
    const { high, medium, low } = fur.SHELLS;
    assert.ok(high >= 16 && high <= 24 && medium >= 8 && medium <= 10);
    assert.equal(low, 0);
    dog.groom('high');
    const before = meshes(dog);
    const versions = before.map((mesh) => mesh.material.version);
    for (const tier of ['high', 'medium', 'low', 'high']) {
        dog.groom(tier);
        assert.equal(shells(dog).length, 2, 'two draw calls');
        for (const shell of shells(dog)) {
            assert.equal(shell.geometry.instanceCount, fur.SHELLS[tier]);
            assert.equal(shell.visible, tier !== 'low');
        }
    }
    assert.deepEqual(meshes(dog), before);
    assert.deepEqual(
        before.map((mesh) => mesh.material.version),
        versions,
        'nothing recompiles',
    );
    // Far away he gets fewer shells, close up all of them, never more.
    const [cut] = shells(dog);
    const camera = new THREE.PerspectiveCamera(35, 1.6, 10, 90000);
    dog.group.updateMatrixWorld(true);
    const drawn = (distance) => {
        camera.position.copy(dog.group.position);
        camera.position.z += distance;
        camera.updateMatrixWorld(true);
        const renderer = { getCurrentViewport: (v) => v.set(0, 0, 2560, 1600) };
        cut.onBeforeRender(renderer, null, camera);
        return cut.geometry.instanceCount;
    };
    assert.equal(drawn(1000), high);
    assert.ok(drawn(5000) < high);
    assert.equal(drawn(60000), 6);
    dog.groom('medium');
    assert.equal(drawn(60000), 3, 'a phone draws half as many');
    assert.equal(drawn(1000), medium);
});

test('the coat leaves his size, his clicks and his shadow alone', async () => {
    const { dog } = await begu();
    dog.group.updateMatrixWorld(true);
    const bounds = () => new THREE.Box3().setFromObject(dog.group);
    const before = bounds();
    dog.groom('high');
    dog.group.updateMatrixWorld(true);
    assert.deepEqual(bounds(), before);
    // His stride is measured against his size in the original model.
    assert.ok(
        Math.abs(dog.model.scale.y - 1850 / 3.19107) < 0.2,
        `scale ${dog.model.scale.y}`,
    );
    // As World.applyQuality does.
    for (const mesh of meshes(dog)) mesh.castShadow = true;
    for (const shell of shells(dog)) assert.equal(shell.castShadow, false);
    assert.ok(meshes(dog).some((mesh) => mesh.castShadow));
    // A click through his flank, mid-stride, lands on the body only.
    dog.play('Walk');
    dog.mixer.update(0.4);
    dog.group.updateMatrixWorld(true);
    const from = dog.group.localToWorld(new THREE.Vector3(5000, 1050, 0));
    const to = dog.group.localToWorld(new THREE.Vector3(0, 1050, 0));
    const hits = new THREE.Raycaster(
        from,
        to.sub(from).normalize(),
    ).intersectObject(dog.group, true);
    assert.ok(hits.length >= 1);
    for (const { object } of hits)
        assert.equal(object.material.name, 'Begu body');
    const full = hits[0].object.geometry.index.count;
    assert.ok(full > 30000, 'the full mesh is put back after a click');
});

test('his materials keep every anchor the room’s lighting patches', async () => {
    const { dog } = await begu();
    dog.groom('high');
    const anchors = {
        vertexShader: ['common', 'project_vertex'],
        fragmentShader: [
            'common',
            'lights_fragment_begin',
            'lights_fragment_maps',
            'lights_fragment_end',
        ],
    };
    const keys = new Set();
    for (const { material } of meshes(dog)) {
        assert.ok(material.isMeshStandardMaterial);
        assert.ok(material.userData.linearColor, 'colours are already linear');
        keys.add(material.customProgramCacheKey());
        const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
        const shader = { uniforms: {}, vertexShader, fragmentShader };
        material.onBeforeCompile(shader);
        for (const [stage, names] of Object.entries(anchors))
            for (const name of names)
                assert.equal(
                    shader[stage].split(`#include <${name}>`).length,
                    2,
                    `${material.name}: ${name}`,
                );
        // Every insertion found its place.
        for (const added of ['vFurAt = position', 'vFurLean = normalMatrix'])
            assert.ok(shader.vertexShader.includes(added), added);
        assert.ok(shader.fragmentShader.includes('furHair = fur'));
        assert.ok(shader.uniforms.furNoise.value.isDataTexture3D);
    }
    assert.equal(keys.size, 4, 'one program each');
});

test('the shells follow the same skeleton through every clip', async () => {
    const { gltf, dog } = await begu();
    dog.groom('high');
    const [body] = meshes(dog).filter((m) => m.material.name === 'Begu body');
    for (const shell of shells(dog)) {
        assert.equal(shell.skeleton, body.skeleton);
        assert.equal(shell.geometry.index, body.geometry.index);
        assert.equal(
            shell.geometry.attributes.position,
            body.geometry.attributes.position,
        );
    }
    assert.equal(body.skeleton.bones.length, 49);
    for (const clip of 'Attack Death Eating Gallop Gallop_Jump Idle Idle_2 Idle_2_HeadLow Idle_HitReact_Left Idle_HitReact_Right Jump_ToIdle Walk'.split(
        ' ',
    ))
        assert.ok(
            gltf.animations.some(({ name }) => name === clip),
            clip,
        );
    // No torn seams: each vertex is held fully, by bones that exist.
    const { skinWeight, skinIndex } = body.geometry.attributes;
    for (let i = 0; i < skinWeight.count; i++) {
        const sum = [0, 1, 2, 3].reduce(
            (total, k) => total + skinWeight.array[i * 4 + k],
            0,
        );
        assert.ok(Math.abs(sum - 1) < 0.01, `vertex ${i}: ${sum}`);
        assert.ok(skinIndex.array[i * 4] < 49);
    }
});

test('each planted paw has a shadow under it, and a lifted one has none', async () => {
    const { dog } = await begu();
    dog.groom('high');
    const { mesh } = dog.paws;
    assert.equal(mesh.name, 'Contact shadow', 'left out of the shadow passes');
    const { position, color } = mesh.geometry.attributes;
    const feet = ['FF.L', 'FF.R', 'FFB.L', 'FFB.R'].map((name) =>
        dog.model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)),
    );
    const at = (i) =>
        mesh.localToWorld(
            [0, 1, 2, 3]
                .reduce(
                    (sum, k) =>
                        sum.add(
                            new THREE.Vector3().fromBufferAttribute(
                                position,
                                i * 4 + k,
                            ),
                        ),
                    new THREE.Vector3(),
                )
                .divideScalar(4),
        );
    const dark = (i) => color.getW(i * 4);
    dog.group.rotation.y = 0.7;
    dog.play('Idle_2');
    dog.animate(1);
    for (let i = 0; i < 4; i++) assert.ok(dark(i) > 0.8, `paw ${i} planted`);
    // Through a whole stride and a whole bound: dark exactly when down.
    for (const clip of ['Walk', 'Gallop']) {
        dog.play(clip);
        dog.animate(1);
        const seen = feet.map(() => ({ down: 0, up: 0 }));
        for (let t = 0; t < 1.1; t += 1 / 60) {
            dog.animate(1 / 60);
            dog.group.updateMatrixWorld(true);
            feet.forEach((bone, i) => {
                const foot = bone.getWorldPosition(new THREE.Vector3());
                const lift = foot.y - dog.group.position.y - 42;
                if (lift < 12) assert.ok(dark(i) > 0.55, `${clip} ${i} down`);
                if (lift > 66) assert.equal(dark(i), 0, `${clip} ${i} up`);
                seen[i][lift > 66 ? 'up' : lift < 12 ? 'down' : 'between']++;
                const under = at(i);
                assert.ok(
                    Math.hypot(under.x - foot.x, under.z - foot.z) < 60,
                    'stays under its paw',
                );
                assert.ok(Math.abs(under.y - dog.group.position.y) < 10);
            });
        }
        for (const { down, up } of seen)
            assert.ok(down && up, `${clip}: every paw comes down and lifts`);
    }
    // On a rug he sinks into the pile, but the shadow lies on top of it.
    dog.nav = { floor: 0, heightAt: () => 100 };
    dog.play('Idle_2');
    for (let i = 0; i < 90; i++) dog.animate(1 / 30);
    dog.group.updateMatrixWorld(true);
    assert.ok(Math.abs(at(0).y - 124) < 2, `on the pile (${at(0).y})`);
    // The broad shadow gives way to them, and a low tier has it alone.
    const faint = dog.contact().dark;
    dog.groom('low');
    assert.equal(mesh.visible, false);
    assert.ok(faint < dog.contact().dark);
});

test('only hair that shows keeps the shadows off his paws', async () => {
    const { dog } = await begu();
    const marks = () =>
        Object.fromEntries(
            meshes(dog).map(({ material }) => [
                material.name.replace('Begu ', ''),
                material.stencilWrite,
            ]),
        );
    dog.groom('high');
    assert.deepEqual(marks(), {
        body: false,
        features: true,
        cut: false,
        shells: true,
    });
    dog.groom('low');
    assert.equal(marks().body, true, 'without a coat, his skin does it');
    // The floor is drawn at 0.5 (BakedLight.ts): what it hides of him must
    // not be marked. His lit coat comes last.
    for (const { name, renderOrder } of meshes(dog))
        assert.ok(
            name === 'Begu fur cut'
                ? renderOrder < 0
                : name === 'Begu fur shells'
                  ? renderOrder === 1
                  : renderOrder > 0.5 && renderOrder < 1,
            name,
        );
});

test('a mirror drawn halfway through the picture does not take his coat off', async () => {
    const { dog } = await begu();
    dog.groom('high');
    dog.group.updateMatrixWorld(true);
    const [cut, lit] = shells(dog);
    const renderer = { getCurrentViewport: (v) => v.set(0, 0, 2560, 1600) };
    const at = dog.group.getWorldPosition(new THREE.Vector3());
    const look = (toward) => {
        const camera = new THREE.PerspectiveCamera(35, 1.6, 40, 90000);
        camera.position.set(at.x, at.y + 1500, at.z + 5000);
        camera.lookAt(at.x, at.y + 1500, at.z + 5000 + toward);
        camera.updateMatrixWorld(true);
        return camera;
    };
    const visitor = look(-1),
        mirror = look(1);
    const drawn = (mesh, camera) => {
        mesh.onBeforeRender(renderer, null, camera);
        return mesh.geometry.instanceCount;
    };
    const full = drawn(cut, visitor);
    assert.ok(full >= 6);
    assert.equal(drawn(cut, mirror), 0, 'behind the camera: not drawn');
    assert.equal(drawn(lit, visitor), full, 'the second pass counts again');
});
