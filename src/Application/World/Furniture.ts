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
 * How bright each wood's scan is on average (linear green): what is darker
 * is a pore, and rougher (BakedLight.ts).
 */
const PORES: Record<string, number> = { walnut: 0.255, oak: 0.212 };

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
        const settings: THREE.MeshStandardMaterialParameters = {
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
            // Glass adds its reflection and leaves the view behind it alone.
            settings.blending = THREE.AdditiveBlending;
        }
        if (spec.emissive) settings.emissive = linear(spec.emissive);
        const material = new THREE.MeshStandardMaterial(settings);
        material.userData = {
            linearColor: true,
            grain: PORES[spec.map!],
            // A colour and a gloss, no more: a batch may mix it with others
            // that share its pictures (Utils/StaticBatch.ts).
            finish: !spec.emissive && spec.opacity === undefined,
        };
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
            // Leaves are too many and too thin for a page: plants take
            // their light from the air.
            group.userData.page =
                !paged || /plant$|palm$/.test(model)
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
        material.userData = { ...this.material(name).userData, finish: false };
        piece.traverse((part) => {
            const mesh = part as THREE.Mesh;
            if (!mesh.isMesh) return;
            const shared = mesh.material as THREE.MeshStandardMaterial;
            if (shared.name !== name) return;
            material.vertexColors = shared.vertexColors;
            material.color.copy(shared.color);
            mesh.material = material;
        });
        return material;
    }

    /** The same, darker where the model says so: folds, seams, joints. */
    private toned(plain: THREE.MeshStandardMaterial) {
        const key = `${plain.name}, toned`;
        const known = this.made.get(key);
        if (known) return known;
        const material = plain.clone();
        material.userData = { ...plain.userData };
        material.vertexColors = true;
        // Unshaded is 0.8 (kit.py, TONE), to leave room for lighter boards.
        material.color.multiplyScalar(1 / 0.8);
        this.made.set(key, material);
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
        const plain = this.material(name as Surface);
        const { uv, color } = mesh.geometry.attributes;
        // Glass shows no tone, and would be a shader of its own.
        mesh.material = color && name !== 'glass' ? this.toned(plain) : plain;
        if (!uv || uv.count === 0) return;
        if (name === 'flag' || name === 'art') {
            // One picture across the whole cloth or sheet.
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
