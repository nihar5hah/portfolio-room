import * as THREE from 'three';
import type NavGrid from './NavGrid';

/**
 * Foot bones, how high each rides when its paw is planted, and how far ahead
 * of it the middle of the paw is (room units).
 */
const FEET = [
    ['FF.L', 41.6, 50],
    ['FF.R', 41.6, 50],
    ['FFB.L', 39.9, 30],
    ['FFB.R', 39.9, 30],
] as const;
/** Gone by this much lift: 20 mm. */
const LIFT = 66;
/**
 * Half the shadow's length and width before `spread`. Planted, its dark
 * middle is about 50 by 34 mm and it has faded out by 135 by 90: his paw
 * (about 90 by 60) would hide anything smaller.
 */
const LONG = 149;
const WIDE = 99;
/** He sinks this far into a rug (Decor.ts, PILE). */
const PILE = 20;

/**
 * Where his paws meet the floor: a small soft shadow under each, dark while
 * the paw is planted and gone once it is 20 mm up. Four quads, one draw
 * call, in his group's own space.
 */
export default class Paws {
    mesh: THREE.Mesh;
    private bones: THREE.Object3D[];
    private at = new THREE.Vector3();

    constructor(
        private group: THREE.Object3D,
        model: THREE.Object3D,
    ) {
        this.bones = FEET.map(
            ([name]) =>
                model.getObjectByName(
                    THREE.PropertyBinding.sanitizeNodeName(name),
                )!,
        );
        const size = 32;
        const data = new Uint8Array(size * size * 4);
        for (let i = 0; i < size * size; i++) {
            const r = Math.hypot(
                ((i % size) + 0.5) / (size / 2) - 1,
                (Math.floor(i / size) + 0.5) / (size / 2) - 1,
            );
            // Flat under the pad, then a soft edge.
            const t = Math.min(1, Math.max(0, (1 - r) / 0.62));
            data[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
        }
        const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
        map.magFilter = map.minFilter = THREE.LinearFilter;
        map.needsUpdate = true;
        const geometry = new THREE.BufferGeometry();
        const moving = (width: number) => {
            const attribute = new THREE.BufferAttribute(
                new Float32Array(16 * width),
                width,
            );
            attribute.usage = THREE.DynamicDrawUsage;
            return attribute;
        };
        geometry.setAttribute('position', moving(3));
        geometry.setAttribute('color', moving(4));
        geometry.setAttribute(
            'uv',
            new THREE.Float32BufferAttribute(
                FEET.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1]),
                2,
            ),
        );
        geometry.setIndex(
            FEET.flatMap((_, i) => [0, 2, 1, 0, 3, 2].map((k) => k + i * 4)),
        );
        // Not part of his size.
        geometry.boundingBox = new THREE.Box3();
        geometry.boundingSphere = new THREE.Sphere();
        this.mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshBasicMaterial({
                map,
                vertexColors: true,
                transparent: true,
                depthWrite: false,
                // Not over his paws (Fur.ts marks his pixels).
                stencilWrite: true,
                stencilFunc: THREE.NotEqualStencilFunc,
                stencilRef: 1,
            }),
        );
        // The room's shadow passes know to leave this name alone.
        this.mesh.name = 'Contact shadow';
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 1;
        this.mesh.raycast = () => undefined;
        group.add(this.mesh);
    }

    /** After his bones have moved. */
    update(nav: NavGrid | null) {
        if (!this.mesh.visible) return;
        const { position, color } = this.mesh.geometry.attributes;
        const { at, group } = this;
        const sin = Math.sin(group.rotation.y),
            cos = Math.cos(group.rotation.y);
        this.bones.forEach((bone, i) => {
            bone.updateWorldMatrix(true, false);
            at.setFromMatrixPosition(bone.matrixWorld);
            const lift = at.y - group.position.y - FEET[i][1];
            const near = 1 - Math.min(1, Math.max(0, lift / LIFT));
            // The surface under this paw: he may stand half on a rug.
            const floor = nav?.heightAt(at.x, at.z) ?? group.position.y;
            const y =
                floor +
                (nav && floor > nav.floor ? PILE : 0) +
                4 -
                group.position.y;
            const dx = at.x - group.position.x,
                dz = at.z - group.position.z;

            // Along the foot, which its bone's Y axis follows.
            const e = bone.matrixWorld.elements;
            const heading = Math.atan2(e[4], e[6]) - group.rotation.y;
            const fx = Math.sin(heading),
                fz = Math.cos(heading);
            const x = dx * cos - dz * sin + fx * FEET[i][2],
                z = dx * sin + dz * cos + fz * FEET[i][2];
            // Softer and wider as it leaves the ground.
            const spread = 1.5 + 0.35 * (1 - near);
            for (let k = 0; k < 4; k++) {
                const a = (k === 1 || k === 2 ? 1 : -1) * WIDE * spread,
                    b = (k > 1 ? 1 : -1) * LONG * spread;
                position.setXYZ(
                    i * 4 + k,
                    x + fz * a + fx * b,
                    y,
                    z - fx * a + fz * b,
                );
                color.setW(i * 4 + k, 0.9 * near * near);
            }
        });
        position.needsUpdate = color.needsUpdate = true;
    }
}
