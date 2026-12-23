import * as THREE from 'three';
import specs from '../../../scripts/assets/materials.json';
import { METRE } from './Layout';

interface Spec {
    /** A scan in static/room/materials, and how many metres it covers. */
    map?: string;
    metres?: number;
    color: string;
    roughness: number;
    metalness?: number;
    /** How deep the scan's relief reads. */
    normal?: number;
    sheen?: number;
    opacity?: number;
    emissive?: string;
    twoSided?: boolean;
}
export type Surface = keyof typeof specs;

/** The models' grain maps hold 32 m in 0..1 (scripts/assets/build.py). */
const GRAIN = 32;

/**
 * The room's furniture: models built by scripts/assets, whose materials are
 * only names. The site brings the scans and tints of materials.json, which
 * the models were previewed with.
 */
export default class Furniture {
    private models = new Map<string, THREE.Object3D>();
    private made = new Map<string, THREE.MeshStandardMaterial>();

    constructor(
        private textures: Record<string, THREE.Texture | undefined>,
        scenes: (THREE.Object3D | undefined)[],
    ) {
        for (const scene of scenes)
            for (const model of scene?.children ?? []) {
                this.models.set(model.userData.name ?? model.name, model);
                model.traverse((part) => this.dress(part as THREE.Mesh));
            }
    }

    /** A material by name; the same one every time. */
    material(name: Surface) {
        const known = this.made.get(name);
        if (known) return known;
        const spec: Spec = specs[name];
        const linear = (hex: string) =>
            new THREE.Color(hex).convertSRGBToLinear();
        const scan = (kind: string, encoding = THREE.LinearEncoding) => {
            const texture = this.textures[`${spec.map}-${kind}`];
            if (!texture || (texture as THREE.DataTexture).isDataTexture)
                return null;
            if (!texture.userData.ready) {
                texture.userData.ready = true;
                texture.encoding = encoding;
                texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
                texture.anisotropy = 8;
                // The models count pictures from the top, as glTF does.
                texture.flipY = false;
                texture.needsUpdate = true;
            }
            return texture;
        };
        const settings: THREE.MeshPhysicalMaterialParameters = {
            name,
            color: linear(spec.color),
            roughness: spec.roughness,
            metalness: spec.metalness ?? 0,
            side: spec.twoSided ? THREE.DoubleSide : THREE.FrontSide,
        };
        if (spec.map) {
            settings.map = scan('color', THREE.sRGBEncoding);
            settings.normalMap = scan('normal');
            const deep = spec.normal ?? 1;
            settings.normalScale = new THREE.Vector2(deep, -deep);
        }
        if (spec.opacity !== undefined) {
            settings.transparent = true;
            settings.opacity = spec.opacity;
            settings.depthWrite = false;
        }
        if (spec.emissive) settings.emissive = linear(spec.emissive);
        let material: THREE.MeshStandardMaterial;
        if (spec.sheen) {
            const physical = new THREE.MeshPhysicalMaterial(settings);
            physical.sheen = spec.sheen;
            physical.sheenRoughness = 0.7;
            physical.sheenColor = linear(spec.color).lerp(
                new THREE.Color(1, 1, 1),
                0.35,
            );
            material = physical;
        } else material = new THREE.MeshStandardMaterial(settings);
        material.userData.linearColor = true;
        this.made.set(name, material);
        return material;
    }

    /**
     * A piece of furniture in room units, origin where it stands (or hangs),
     * front to +Z, with its own page in the traced light.
     */
    piece(model: string, name = model, paged = true) {
        const group = new THREE.Group();
        group.name = name;
        const source = this.models.get(model);
        if (source) {
            const copy = source.clone(true);
            copy.name = '';
            copy.position.multiplyScalar(METRE);
            copy.scale.multiplyScalar(METRE);
            copy.traverse((part) => {
                if ((part as THREE.Mesh).isMesh) {
                    part.name = '';
                    part.castShadow = part.receiveShadow = true;
                }
            });
            group.add(copy);
            group.userData.page = !paged
                ? null
                : source.userData.scan
                  ? 'uv'
                  : 'uv2';
        }
        return group;
    }

    /** Give the parts of `piece` in this material one of their own. */
    own(piece: THREE.Object3D, name: Surface) {
        const material = this.material(name).clone();
        material.userData = { linearColor: true };
        piece.traverse((part) => {
            const mesh = part as THREE.Mesh;
            if (mesh.isMesh && mesh.material === this.material(name))
                mesh.material = material;
        });
        return material;
    }

    private dress(mesh: THREE.Mesh) {
        if (!mesh.isMesh) return;
        const material = mesh.material as THREE.MeshStandardMaterial;
        const { name } = material;
        if (!(name in specs)) {
            // A scan, with maps of its own.
            material.userData.linearColor = true;
            for (let o: THREE.Object3D | null = mesh; o; o = o.parent)
                o.userData.scan = true;
            return;
        }
        const spec: Spec = specs[name as Surface];
        mesh.material = this.material(name as Surface);
        const { uv } = mesh.geometry.attributes;
        if (!uv || uv.count === 0) return;
        if (name === 'flag') {
            // One picture across the whole cloth.
            const [low, high] = [
                new THREE.Vector2(Infinity, Infinity),
                new THREE.Vector2(-Infinity, -Infinity),
            ];
            const at = new THREE.Vector2();
            for (let i = 0; i < uv.count; i++) {
                at.fromBufferAttribute(uv as THREE.BufferAttribute, i);
                low.min(at);
                high.max(at);
            }
            for (let i = 0; i < uv.count; i++)
                uv.setXY(
                    i,
                    (uv.getX(i) - low.x) / (high.x - low.x),
                    (uv.getY(i) - low.y) / (high.y - low.y),
                );
        } else if (spec.map && name !== 'books')
            for (let i = 0; i < uv.count; i++)
                uv.setXY(
                    i,
                    (uv.getX(i) * GRAIN) / spec.metres!,
                    (uv.getY(i) * GRAIN) / spec.metres!,
                );
    }
}
