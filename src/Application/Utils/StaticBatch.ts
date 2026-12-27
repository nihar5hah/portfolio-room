import * as THREE from 'three';
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Fewer draw calls: within each group, merge the unnamed pieces that share
 * a material (and shadow flags) into one mesh. The room is built from
 * hundreds of boxes and cylinders — slats, bookshelf boards, speaker parts,
 * record grooves — each of which was its own draw call, twice with the
 * shadow pass.
 *
 * Merging happens per parent, in the parent's space, so every group keeps
 * its name, bounds and transform: groups that move (the spinning record,
 * a lamp) move their merged pieces with them, and clicking a merged piece
 * still resolves to the group it belongs to. Named meshes are never merged
 * (code looks them up or changes them), nor are skinned, instanced,
 * transparent, multi-material, mirrored or custom-raycast meshes.
 */
export function batchStatic(root: THREE.Object3D, minimum = 2) {
    const parents: THREE.Object3D[] = [];
    root.traverse((object) => {
        if (object.children.length >= minimum && !object.userData.noBatch)
            parents.push(object);
    });
    let merged = 0,
        batches = 0;
    for (const parent of parents) {
        const groups = new Map<string, THREE.Mesh[]>();
        for (const child of parent.children) {
            const mesh = child as THREE.Mesh;
            if (!eligible(mesh)) continue;
            const key = keyOf(mesh);
            const list = groups.get(key);
            if (list) list.push(mesh);
            else groups.set(key, [mesh]);
        }
        for (const meshes of groups.values()) {
            if (meshes.length < minimum) continue;
            const geometries = meshes.map((mesh) => {
                mesh.updateMatrix();
                const geometry = mesh.geometry.clone();
                geometry.clearGroups();
                geometry.applyMatrix4(mesh.matrix);
                return geometry;
            });
            const geometry = mergeBufferGeometries(geometries, false);
            geometries.forEach((g) => g.dispose());
            if (!geometry) continue;
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();
            const first = meshes[0];
            const batch = new THREE.Mesh(geometry, first.material);
            batch.castShadow = first.castShadow;
            batch.receiveShadow = first.receiveShadow;
            batch.renderOrder = first.renderOrder;
            batch.frustumCulled = first.frustumCulled;
            batch.layers.mask = first.layers.mask;
            batch.userData.batched = meshes.length;
            // Static from here on: no per-frame matrix recomposition.
            batch.matrixAutoUpdate = false;
            batch.updateMatrix();
            parent.add(batch);
            for (const mesh of meshes) parent.remove(mesh);
            merged += meshes.length;
            batches++;
        }
    }
    return { merged, batches, saved: merged - batches };
}

/**
 * For a model whose parts nothing looks up after set-up (the MacBook: 60
 * named glTF nodes, one draw call each): merge every eligible mesh under
 * `source`, at any depth, into one mesh per material in `target`'s space.
 * Subtrees `skip` returns true for are left alone (a lid that rotates is
 * merged separately, into its hinge). `transparent` also merges see-through
 * parts that share a material: one colour blends the same in any order.
 */
export function mergeModel(
    source: THREE.Object3D,
    target: THREE.Object3D,
    skip: (object: THREE.Object3D) => boolean = () => false,
    transparent = false,
) {
    source.updateWorldMatrix(true, true);
    target.updateWorldMatrix(true, false);
    const inverse = target.matrixWorld.clone().invert();
    const groups = new Map<
        string,
        { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]
    >();
    const visit = (object: THREE.Object3D) => {
        if (object !== source && skip(object)) return;
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh && eligible(mesh, true, transparent)) {
            const matrix = inverse.clone().multiply(mesh.matrixWorld);
            if (matrix.determinant() > 0) {
                const key = keyOf(mesh);
                const list = groups.get(key) ?? [];
                list.push({ mesh, matrix });
                groups.set(key, list);
            }
        }
        object.children.slice().forEach(visit);
    };
    visit(source);
    let before = 0,
        after = 0;
    for (const parts of groups.values()) {
        before += parts.length;
        if (parts.length < 2) {
            after++;
            continue;
        }
        const geometries = parts.map(({ mesh, matrix }) => {
            const geometry = mesh.geometry.clone();
            geometry.clearGroups();
            geometry.applyMatrix4(matrix);
            return geometry;
        });
        const geometry = mergeBufferGeometries(geometries, false);
        geometries.forEach((g) => g.dispose());
        if (!geometry) {
            after += parts.length;
            continue;
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const first = parts[0].mesh;
        const batch = new THREE.Mesh(geometry, first.material);
        batch.castShadow = first.castShadow;
        batch.receiveShadow = first.receiveShadow;
        batch.renderOrder = first.renderOrder;
        batch.userData.batched = parts.length;
        batch.matrixAutoUpdate = false;
        target.add(batch);
        for (const { mesh } of parts) mesh.removeFromParent();
        after++;
    }
    return { before, after };
}

/** Where pieces go that a batch draws for them: rays look there, cameras not. */
export const STILL = 1;

/**
 * Furniture that never moves (`userData.still`), across the whole room: what
 * shares a material in the same part of it is drawn at once, and so are
 * finishes that share their pictures (`userData.finish`): every brass, black
 * and lacquer in one go, every dye of wool in another. `light` hands such a
 * mixed material the room's light. A phone pays for every draw. The pieces
 * stay where they are for clicks, sight lines and names, on a layer no camera
 * draws. What moves, or stands alone, is mixed in place: two shaders fewer
 * for every one of these a first visitor waits for. `lines`: where the room is cut into parts, or a look at the bed
 * would draw the whole of it. `spare`: let go of what only drawing needed.
 */
export function batchRoom(
    root: THREE.Object3D,
    lines: { x: number[]; z: number[] },
    spare = true,
    light?: (material: THREE.MeshStandardMaterial) => void,
) {
    root.updateMatrixWorld(true);
    const groups = new Map<string, THREE.Mesh[]>();
    const alone: THREE.Mesh[] = [];
    const made = new Map<string, Finish>();
    /** One material for all that share pictures, wherever they are. */
    const mixture = (mesh: THREE.Mesh) => {
        const key = kindOf(mesh.material as Finish);
        if (!made.has(key)) made.set(key, mix(mesh.material as Finish, light));
        return made.get(key)!;
    };
    const centre = new THREE.Vector3();
    const visit = (object: THREE.Object3D, inherited: boolean) => {
        if (!object.visible) return;
        const still: boolean = object.userData.still ?? inherited;
        const mesh = object as THREE.Mesh;
        if (
            still &&
            mesh.isMesh &&
            eligible(mesh, true, false, true) &&
            mesh.matrixWorld.determinant() > 0
        ) {
            const { geometry } = mesh;
            if (!geometry.boundingSphere) geometry.computeBoundingSphere();
            centre
                .copy(geometry.boundingSphere!.center)
                .applyMatrix4(mesh.matrixWorld);
            const part = (['x', 'z'] as const).map(
                (axis) => lines[axis].filter((at) => centre[axis] > at).length,
            );
            const key = `${part}|${keyOf(mesh, true)}`;
            const list = groups.get(key);
            if (list) list.push(mesh);
            else groups.set(key, [mesh]);
        } else if (mesh.isMesh && eligible(mesh, true, false, true))
            alone.push(mesh);
        for (const child of object.children) visit(child, still);
    };
    visit(root, false);
    let saved = 0;
    for (const meshes of groups.values()) {
        if (meshes.length < 2) {
            alone.push(...meshes);
            continue;
        }
        const mixed = (meshes[0].material as Finish).userData.finish;
        const parts = meshes.map((mesh) => {
            const part = mixed ? finished(mesh) : mesh.geometry.clone();
            part.clearGroups();
            return part.applyMatrix4(mesh.matrixWorld);
        });
        const geometry = mergeBufferGeometries(parts, false);
        parts.forEach((part) => part.dispose());
        if (!geometry) continue;
        geometry.computeBoundingSphere();
        const [first] = meshes;
        const batch = new THREE.Mesh(
            geometry,
            mixed ? mixture(first) : first.material,
        );
        batch.castShadow = first.castShadow;
        batch.receiveShadow = first.receiveShadow;
        batch.renderOrder = first.renderOrder;
        batch.userData.whole = true;
        batch.matrixAutoUpdate = false;
        batch.raycast = () => undefined;
        root.add(batch);
        for (const mesh of meshes) {
            mesh.layers.set(STILL);
            // Or its old one is still compiled, for nothing.
            mesh.material = batch.material;
            if (!spare) continue;
            const { index, attributes, boundingBox, boundingSphere } =
                mesh.geometry;
            mesh.geometry = new THREE.BufferGeometry();
            mesh.geometry.index = index;
            mesh.geometry.setAttribute('position', attributes.position);
            mesh.geometry.boundingBox = boundingBox;
            mesh.geometry.boundingSphere = boundingSphere;
        }
        saved += meshes.length - 1;
    }
    for (const mesh of alone) {
        if (!(mesh.material as Finish).userData.finish) continue;
        const { boundingBox, boundingSphere } = mesh.geometry;
        mesh.geometry = finished(mesh);
        mesh.geometry.boundingBox = boundingBox;
        mesh.geometry.boundingSphere = boundingSphere;
        mesh.material = mixture(mesh);
    }
    return saved;
}

type Finish = THREE.MeshStandardMaterial;

/** What a finish's shader reads of a mesh; the rest is left behind. */
const read = ({ material, geometry: { attributes } }: THREE.Mesh) =>
    [
        'position',
        'normal',
        (material as Finish).map && 'uv',
        (material as Finish).userData.baked === 'page' && 'page',
    ].filter((name): name is string => !!name && name in attributes);

/** A piece that carries its material's colour, gloss and depth of relief. */
function finished(mesh: THREE.Mesh) {
    const { index, attributes } = mesh.geometry;
    const { color, roughness, metalness, normalScale, vertexColors, userData } =
        mesh.material as Finish;
    const part = new THREE.BufferGeometry();
    part.index = index;
    for (const name of read(mesh))
        part.setAttribute(name, attributes[name].clone());
    const { count } = attributes.position;
    const tint = new Float32Array(count * 3);
    const finish = new Uint8Array(count * 4);
    const own = [roughness, metalness, userData.grain ?? 0, normalScale.x / 4];
    for (let i = 0; i < count; i++) {
        const tone = vertexColors ? attributes.color.getX(i) : 1;
        tint.set([color.r * tone, color.g * tone, color.b * tone], i * 3);
        finish.set(
            own.map((v) => Math.round(v * 255)),
            i * 4,
        );
    }
    part.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    part.setAttribute('finish', new THREE.BufferAttribute(finish, 4, true));
    return part;
}

/** A picture of no relief at all, for a finish that has none of its own. */
let flat: THREE.DataTexture | undefined;

/** One material for all of them: it takes what `finished` put in the mesh. */
function mix(first: Finish, light?: (material: Finish) => void) {
    const material = first.clone();
    material.name = 'Mixed finishes';
    material.color.set('#ffffff');
    material.roughness = material.metalness = 1;
    material.normalScale.set(4, -4);
    material.vertexColors = true;
    if (material.map && !material.normalMap) {
        if (!flat) {
            flat = new THREE.DataTexture(
                new Uint8Array([128, 128, 255, 255]),
                1,
                1,
            );
            flat.needsUpdate = true;
        }
        material.normalMap = flat;
    }
    material.userData = { ...first.userData, mixed: true };
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                '#include <common>\nattribute vec4 finish;\nvarying vec4 vFinish;',
            )
            .replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\nvFinish = finish;',
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec4 vFinish;',
            )
            .replace(
                '#include <roughnessmap_fragment>',
                '#include <roughnessmap_fragment>\nroughnessFactor *= vFinish.x;',
            )
            .replace(
                '#include <metalnessmap_fragment>',
                '#include <metalnessmap_fragment>\nmetalnessFactor *= vFinish.y;',
            )
            .replace(
                '#include <normal_fragment_maps>',
                THREE.ShaderChunk.normal_fragment_maps.replace(
                    'mapN.xy *= normalScale;',
                    'mapN.xy *= normalScale * vFinish.w;',
                ),
            );
    };
    material.customProgramCacheKey = () => 'mixed';
    light?.(material);
    return material;
}

function eligible(
    mesh: THREE.Mesh,
    named = false,
    transparent = false,
    /** What hangs on it: only if the mesh itself stays where it is. */
    parent = false,
) {
    if (!mesh.isMesh || (!named && mesh.name !== '')) return false;
    if (mesh.children.length && !parent) return false;
    if (
        (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
        (mesh as THREE.InstancedMesh).isInstancedMesh ||
        !mesh.visible ||
        mesh.userData.noBatch
    )
        return false;
    const material = mesh.material;
    if (
        !material ||
        Array.isArray(material) ||
        (material.transparent && !transparent)
    )
        return false;
    // Custom behaviour attached to this particular object.
    if (
        mesh.raycast !== THREE.Mesh.prototype.raycast ||
        mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
    )
        return false;
    const geometry = mesh.geometry;
    if (!geometry?.attributes?.position) return false;
    if (Object.keys(geometry.morphAttributes).length) return false;
    for (const name of Object.keys(geometry.attributes)) {
        const attribute = geometry.attributes[name] as THREE.BufferAttribute;
        if ((attribute as any).isInterleavedBufferAttribute) return false;
        // Still quantized (not run through Utils/Dequantize.ts): baking a
        // transform into packed integers would wreck the geometry.
        if (attribute.normalized) return false;
    }
    // A mirrored piece would turn inside out once baked into the batch.
    mesh.updateMatrix();
    if (mesh.matrix.determinant() <= 0) return false;
    return true;
}

/** What finishes must have in common to be mixed. */
const kindOf = ({ map, normalMap, roughnessMap, side, userData }: Finish) =>
    [map, normalMap, roughnessMap].map((t) => t?.uuid).join() +
    side +
    userData.baked;

/** What can be drawn together; `mixing`: finishes that share pictures too. */
function keyOf(mesh: THREE.Mesh, mixing = false) {
    const material = mesh.material as THREE.Material;
    const geometry = mesh.geometry;
    const finish = mixing && material.userData.finish;
    const attributes = (finish ? read(mesh) : Object.keys(geometry.attributes))
        .sort()
        .map((name) => {
            const a = geometry.attributes[name] as THREE.BufferAttribute;
            return `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`;
        })
        .join(',');
    return [
        finish ? kindOf(material as Finish) : material.uuid,
        mesh.castShadow,
        mesh.receiveShadow,
        mesh.renderOrder,
        mesh.frustumCulled,
        mesh.layers.mask,
        geometry.index ? 'indexed' : 'flat',
        attributes,
    ].join('|');
}
