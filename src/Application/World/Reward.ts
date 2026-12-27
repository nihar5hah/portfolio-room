import * as THREE from 'three';
import bus from '../UI/EventBus';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import assetUrl from '../Utils/assetUrl';
import { dequantize } from '../Utils/Dequantize';
import { SPOTS } from './Layout';

/**
 * The reward for finding every hidden record sleeve: a framed gold record
 * goes up over the leather chair, where the framed plan was, and the
 * Graduation-era Dropout Bear turns up on the window bench beside the
 * Graduation rug, with a lamp of his own.
 * Both appear only once the count is complete (and stay for returning
 * visitors, whose finds are saved). Clicking the gold record plays the
 * moment again (Finale.ts);
 * clicking the bear lights his shades. His model is fetched only then, so
 * he turns up a moment after the record; if it fails, the record is enough.
 */
const BEAR_MODEL = 'models/Bear/dropout-bear.glb';

const FLOOR = -3015;
const BACK = -6500;

const standard = (color: string, roughness = 0.8, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

function shaded<T extends THREE.Object3D>(o: T) {
    o.traverse((part) => (part.castShadow = part.receiveShadow = true));
    return o;
}

function canvasTexture(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D) => void,
) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx);
    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    return map;
}

/** The frame, room units: as big as the framed plan it replaces. */
const FRAME = { w: 2480, h: 3100, rim: 90 };
/** The disc, and how it catches light: long streaks across its grooves. */
const DISC = 860;
const discMaterial = () =>
    new THREE.ShaderMaterial({
        uniforms: { lit: { value: 1 } },
        vertexShader: /* glsl */ `
            varying vec3 vAt, vView;
            void main() {
                vAt = position;
                vView = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform float lit;
            varying vec3 vAt, vView;
            // A groove shines all along the half-way line, as a thread does.
            float streak(vec3 along, vec3 view, vec3 to, float tight) {
                float across = dot(along, normalize(view + normalize(to - vAt)));
                return pow(max(0.0, 1.0 - across * across), tight);
            }
            void main() {
                float r = length(vAt.xy) / ${DISC.toFixed(1)};
                vec3 along = vec3(-vAt.y, vAt.x, 0.0) / max(1.0, length(vAt.xy));
                vec3 view = normalize(vView);
                float ring = r * 210.0, fine = fwidth(ring);
                float groove = mix(0.5 + 0.5 * sin(ring * 6.2832), 0.5, smoothstep(0.25, 0.8, fine));
                // Wide, smooth bands between the songs, and a polished rim.
                float gap = 0.0;
                for (int i = 0; i < 5; i++)
                    gap += 1.0 - smoothstep(0.003, 0.007, abs(r - 0.43 - 0.108 * float(i)));
                float rim = smoothstep(0.965, 0.98, r);
                float lamp = streak(along, view, vec3(0.0, 2600.0, 900.0), 90.0);
                float side = streak(along, view, vec3(2900.0, -1500.0, 1900.0), 60.0);
                float wide = streak(along, view, vec3(-2600.0, 700.0, 5200.0), 14.0);
                float shine = 0.1 + lamp * 1.5 + side * 0.85 + wide * 0.32;
                shine *= mix(0.72 + 0.5 * groove, 1.25, min(1.0, gap + rim));
                vec3 gold = mix(vec3(0.62, 0.27, 0.035), vec3(1.0, 0.62, 0.2), min(1.0, shine * 0.7));
                gl_FragColor = vec4(gold * shine * 1.15 * lit, 1.0);
                #include <tonemapping_fragment>
                #include <encodings_fragment>
            }`,
    });

/** Lamplight falling on something, painted: warm, and gone at the edges. */
function pool(width: number, height: number, strength: number, high = 0.5) {
    const map = canvasTexture(128, 128, (ctx) => {
        const fade = ctx.createRadialGradient(
            64,
            128 * (1 - high),
            0,
            64,
            128 * (1 - high),
            64 / Math.max(high, 1 - high) / 1.02,
        );
        for (const [at, alpha] of [
            [0, 1],
            [0.25, 0.62],
            [0.5, 0.26],
            [0.75, 0.07],
            [1, 0],
        ])
            fade.addColorStop(at, `rgba(255,190,105,${alpha})`);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, 128, 128);
        // Never a hard edge, wherever the middle is.
        const edge = ctx.createLinearGradient(0, 0, 128, 0);
        edge.addColorStop(0, 'rgba(0,0,0,1)');
        edge.addColorStop(0.25, 'rgba(0,0,0,0)');
        edge.addColorStop(0.75, 'rgba(0,0,0,0)');
        edge.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = edge;
        ctx.fillRect(0, 0, 128, 128);
    });
    const light = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({
            map,
            transparent: true,
            opacity: strength,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }),
    );
    light.userData.strength = strength;
    light.name = 'Lamplight';
    light.renderOrder = 1;
    light.raycast = () => undefined;
    return light;
}

/**
 * A framed gold record, as the labels give them: black lacquer with a brass
 * lip, the disc, the covers of the records found, an engraved plate, and a
 * picture light of its own.
 */
export function goldRecord(found: number, covers: CanvasImageSource[] = []) {
    const plaque = new THREE.Group();
    plaque.name = 'Gold record';
    const { w, h, rim } = FRAME;
    const lacquer = standard('#14110f', 0.38);
    const brass = standard('#b98d4a', 0.34, 0.85);
    const matte = standard('#17140f', 0.95);
    const add = (
        geometry: THREE.BufferGeometry,
        material: THREE.Material | THREE.Material[],
        x: number,
        y: number,
        z: number,
        into: THREE.Object3D = plaque,
    ) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        into.add(mesh);
        return mesh;
    };
    const slab = (a: number, b: number, c: number) =>
        new THREE.BoxGeometry(a, b, c);
    for (const side of [-1, 1]) {
        add(slab(rim, h, 130), lacquer, (side * (w - rim)) / 2, 0, 65);
        add(slab(w, rim, 130), lacquer, 0, (side * (h - rim)) / 2, 65);
        const [iw, ih] = [w - 2 * rim, h - 2 * rim];
        add(slab(14, ih, 20), brass, side * (iw / 2 - 7), 0, 78);
        add(slab(iw, 14, 20), brass, 0, side * (ih / 2 - 7), 78);
    }
    add(slab(w - rim, h - rim, 40), matte, 0, 0, 25);

    const disc = new THREE.Group();
    disc.name = 'Gold disc';
    disc.position.set(0, 415, 74);
    add(new THREE.CircleGeometry(DISC, 128), discMaterial(), 0, 0, 0, disc);
    add(
        new THREE.CylinderGeometry(DISC, DISC, 14, 96, 1, true).rotateX(
            Math.PI / 2,
        ),
        brass,
        0,
        0,
        -7,
        disc,
    );
    const labelMap = canvasTexture(512, 512, (ctx) => {
        ctx.fillStyle = '#efe6d2';
        ctx.fillRect(0, 0, 512, 512);
        ctx.fillStyle = '#8d1235';
        ctx.fillRect(0, 300, 512, 86);
        ctx.fillStyle = '#1b1c20';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 58px -apple-system, Helvetica, Arial, sans-serif';
        ctx.fillText('NIHAR’S', 256, 150);
        ctx.font = '500 38px -apple-system, Helvetica, Arial, sans-serif';
        ctx.fillText('ROOM RECORDS', 256, 208);
        ctx.fillStyle = '#efe6d2';
        ctx.font = '600 40px -apple-system, Helvetica, Arial, sans-serif';
        ctx.fillText('GOLD', 256, 344);
        ctx.fillStyle = '#1b1c20';
        ctx.beginPath();
        ctx.arc(256, 256, 17, 0, 7);
        ctx.fill();
    });
    const label = add(
        new THREE.CircleGeometry(275, 64),
        new THREE.MeshStandardMaterial({ map: labelMap, roughness: 0.7 }),
        0,
        0,
        5,
        disc,
    );
    label.name = 'Gold record label';
    plaque.add(disc);

    // The covers, in a row under the disc: one picture for all of them.
    if (covers.length) {
        const cell = 128;
        const step = cell + 14;
        const row = canvasTexture(step * covers.length - 14, cell, (ctx) => {
            ctx.fillStyle = '#17140f';
            ctx.fillRect(0, 0, step * covers.length, cell);
            covers.forEach((cover, i) =>
                ctx.drawImage(cover, i * step, 0, cell, cell),
            );
        });
        row.anisotropy = 4;
        const wide = 1960;
        add(
            new THREE.PlaneGeometry(
                wide,
                (wide * cell) / (step * covers.length - 14),
            ),
            new THREE.MeshStandardMaterial({ map: row, roughness: 0.6 }),
            0,
            -690,
            50,
        ).name = 'Records found';
    }
    const plateMap = canvasTexture(1024, 256, (ctx) => {
        const sheen = ctx.createLinearGradient(0, 0, 1024, 256);
        sheen.addColorStop(0, '#a97f3c');
        sheen.addColorStop(0.35, '#e3bf77');
        sheen.addColorStop(0.55, '#c79b52');
        sheen.addColorStop(1, '#8f6829');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, 1024, 256);
        ctx.strokeStyle = 'rgba(43,33,22,0.55)';
        ctx.lineWidth = 3;
        ctx.strokeRect(16, 16, 992, 224);
        ctx.fillStyle = '#231a10';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 54px Georgia, serif';
        ctx.fillText('Presented to a very good listener', 512, 100);
        ctx.font = '400 40px Georgia, serif';
        ctx.fillText(`for finding all ${found} records in the room`, 512, 172);
    });
    add(
        new THREE.PlaneGeometry(1500, 375),
        new THREE.MeshStandardMaterial({
            map: plateMap,
            metalness: 0.25,
            roughness: 0.4,
        }),
        0,
        -1125,
        52,
    ).name = 'Plate';

    // Its own picture light, like the flag's.
    const bar = new THREE.CylinderGeometry(52, 52, 1150, 20).rotateZ(
        Math.PI / 2,
    );
    add(bar, brass, 0, h / 2 + 170, 430);
    for (const x of [-330, 330])
        add(slab(26, 26, 420), brass, x, h / 2 + 170, 215);
    shaded(plaque);
    plaque.add(pool(w - 2 * rim, h - 2 * rim, 0.5, 0.86));
    plaque.children[plaque.children.length - 1].position.z = 92;
    const wall = pool(5200, 5400, 0.4, 0.7);
    wall.position.set(0, 300, 3);
    plaque.add(wall);
    return plaque;
}

const GLOBE = new THREE.Color('#ffe0ad').convertSRGBToLinear();
/** A little globe lamp for the bear, like the one by the record player. */
function bearLamp() {
    const lamp = new THREE.Group();
    lamp.name = 'Bear’s lamp';
    const brass = standard('#b98d4a', 0.34, 0.85);
    brass.color.convertSRGBToLinear();
    brass.userData.linearColor = true;
    const base = new THREE.Mesh(
        new THREE.CylinderGeometry(150, 165, 60, 32),
        brass,
    );
    base.position.y = 30;
    const globe = new THREE.Mesh(
        new THREE.SphereGeometry(235, 32, 20),
        new THREE.MeshBasicMaterial({ color: GLOBE, toneMapped: false }),
    );
    globe.name = 'Bear’s globe';
    globe.position.y = 280;
    lamp.add(base, globe);
    const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: haloTexture(),
            color: '#ff9d45',
            transparent: true,
            opacity: 0.8,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        }),
    );
    halo.userData.strength = 0.8;
    halo.position.y = 280;
    halo.scale.set(2500, 2500, 1);
    halo.raycast = () => undefined;
    halo.renderOrder = 2;
    lamp.add(halo);
    // On the cushion under them both.
    const seat = pool(4200, 1900, 0.8);
    seat.rotation.x = -Math.PI / 2;
    seat.position.set(0, 12, 250);
    lamp.add(seat);
    return lamp;
}

/** Seated height of the bear, room units (about 35 cm). */
const BEAR_HEIGHT = 1150;

/**
 * The Dropout Bear in his Graduation-era form (Takashi Murakami's cartoon
 * redesign: shutter shades, camo varsity jacket, blue pants, white
 * sneakers), from the supplied Blender model, posed sitting and baked to
 * static meshes (static/models/Bear/dropout-bear.glb). Stands on its origin,
 * facing +Z, sized to a shelf plush.
 */
export function graduationBear(model: THREE.Object3D) {
    const bear = new THREE.Group();
    bear.name = 'Graduation Bear';
    // Unpacked to floats, or clicks (raycasts) miss him.
    const copy = dequantize(model).clone(true);
    copy.traverse((part) => {
        const mesh = part as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
        for (const m of materials as THREE.MeshStandardMaterial[]) {
            // glTF colours are already linear (World.ts converts the rest).
            m.userData.linearColor = true;
            m.envMapIntensity = 0.12;
            // Cut-out eyes and patches: no sorting against the shades.
            if (m.transparent) {
                m.transparent = false;
                m.alphaTest = 0.5;
            }
        }
    });
    const box = new THREE.Box3().setFromObject(copy, true);
    const size = box.getSize(new THREE.Vector3());
    copy.scale.setScalar(BEAR_HEIGHT / size.y);
    const centre = box.getCenter(new THREE.Vector3());
    copy.position.set(
        -centre.x * copy.scale.x,
        -box.min.y * copy.scale.y,
        -centre.z * copy.scale.z,
    );
    bear.add(copy);
    return shaded(bear);
}

/**
 * The shutter shades' glow (click the bear): the shades light up like LED
 * party glasses, drifting through the Graduation cover's pinks, violets
 * and blues, with a soft halo standing in for bloom. Their materials are
 * the bear's own shades only (cloned: the arms share the white).
 */
const GRADUATION_GLOW = ['#ff4fa3', '#a46bff', '#3fd2ff', '#ffc94d'];
export function shadesGlow(bear: THREE.Object3D) {
    const parts = ['glasses', 'glasssesline']
        .map((name) => bear.getObjectByName(name) as THREE.Mesh | undefined)
        .filter((mesh): mesh is THREE.Mesh => !!mesh?.isMesh);
    if (!parts.length) return null;
    const materials = parts.map((mesh) => {
        const glow = (mesh.material as THREE.MeshStandardMaterial).clone();
        glow.emissive = new THREE.Color(0, 0, 0);
        glow.emissiveIntensity = 0;
        mesh.material = glow;
        return glow;
    });
    // A halo in front of the lenses (the room has no bloom pass).
    bear.updateMatrixWorld(true);
    const lenses = new THREE.Box3();
    for (const mesh of parts) lenses.expandByObject(mesh, true);
    const inverse = bear.matrixWorld.clone().invert();
    lenses.applyMatrix4(inverse);
    const size = lenses.getSize(new THREE.Vector3());
    const centre = lenses.getCenter(new THREE.Vector3());
    const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: haloTexture(),
            color: GRADUATION_GLOW[0],
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        }),
    );
    halo.name = 'Shutter shades halo';
    halo.position.copy(centre).add(new THREE.Vector3(0, 0, size.z * 0.6));
    halo.scale.set(size.x * 1.9, size.x * 1.1, 1);
    halo.visible = false;
    halo.raycast = () => undefined;
    halo.renderOrder = 2;
    bear.add(halo);
    const base = materials.map((m) => m.color.clone());
    return { materials, base, halo, on: false, level: 0, time: 0 };
}

let haloMap: THREE.CanvasTexture | null = null;
function haloTexture() {
    if (haloMap) return haloMap;
    haloMap = canvasTexture(128, 128, (ctx) => {
        const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        fade.addColorStop(0, 'rgba(255,255,255,0.9)');
        fade.addColorStop(0.35, 'rgba(255,255,255,0.35)');
        fade.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, 128, 128);
    });
    return haloMap;
}

export default class RecordsReward {
    plaque: THREE.Group | null = null;
    bear: THREE.Group | null = null;
    glow: ReturnType<typeof shadesGlow> = null;
    lamp: THREE.Group | null = null;
    /** Its face, and the label that turns on it. */
    disc: THREE.Object3D | null = null;
    /** Seconds into the finale at which each comes. */
    waits = { record: 0, bear: 0 };
    /** Seconds since each reveal started (for the pop-in). */
    age = Infinity;
    bearAge = Infinity;
    complete = false;

    constructor(
        public room: THREE.Object3D,
        found: number,
        total: number,
        /** Called for each as it appears, the other one null. */
        public onShow: (
            plaque: THREE.Object3D | null,
            bear: THREE.Object3D | null,
        ) => void,
        public loader: Pick<GLTFLoader, 'load'> | null = null,
        /** Gives what arrives late the room's light. */
        public light: (thing: THREE.Object3D) => void = () => undefined,
        /** The covers of the records, as they are by then. */
        public covers: () => CanvasImageSource[] = () => [],
        /** One to go: something new to draw, too small yet to see. */
        public onNearly: () => void = () => undefined,
    ) {
        // Returning visitors who already found them all: just there.
        if (total > 0 && found >= total) this.show(total, false);
        bus.on('recordsFound', ({ found, total }) => {
            if (!this.complete && total > 0 && found === total - 1) {
                this.hang(total);
                this.fetchBear();
                this.onNearly();
            }
            if (!this.complete && total > 0 && found >= total) {
                this.show(total, true);
                bus.dispatch('recordsComplete', { total });
            }
        });
    }

    /**
     * Made and hung, too small to see. Drawing it for the first time takes
     * a moment, which is better spent before the big one.
     */
    private hang(total: number) {
        if (this.plaque) return;
        this.plaque = goldRecord(total, this.covers());
        this.disc = this.plaque.getObjectByName('Gold disc') ?? null;
        // It takes the place of the framed plan of the room.
        this.plaque.position.set(
            SPOTS['Framed print'].x,
            FLOOR + 5810,
            BACK + 4,
        );
        // The room converts every material's colour to linear once, at load
        // (World.ts); these arrive later, so they convert themselves.
        const converted = new Set<THREE.Material>();
        for (const part of [this.plaque])
            part.traverse((o) => {
                const m = (o as THREE.Mesh).material;
                for (const material of Array.isArray(m) ? m : m ? [m] : [])
                    if (
                        material instanceof THREE.MeshStandardMaterial &&
                        !converted.has(material)
                    ) {
                        material.color.convertSRGBToLinear();
                        material.userData.linearColor = true;
                        converted.add(material);
                    }
            });
        this.light(this.plaque);
        this.room.add(this.plaque);
        this.pose(0);
    }

    show(total: number, animate: boolean) {
        this.complete = true;
        this.hang(total);
        const plan = this.room.getObjectByName('Framed print');
        if (plan) plan.visible = false;
        this.age = animate ? -this.waits.record : Infinity;
        this.pose(animate ? 0 : 1);
        this.onShow(this.plaque, null);
        this.wanted = animate;
        if (this.bear) this.showBear(animate);
        else this.fetchBear();
    }

    /** Whether he pops in when he arrives; null: not wanted yet. */
    private wanted: boolean | null = null;
    private asked = false;
    private fetchBear() {
        if (this.asked) return;
        this.asked = true;
        this.loader?.load(
            assetUrl(BEAR_MODEL),
            ({ scene }) => {
                this.seat(scene);
                if (this.wanted === null) this.onNearly();
                else this.showBear(this.wanted);
            },
            undefined,
            () => undefined, // no bear, then: the gold record stays
        );
    }

    /** Both go away and come again, as when they were won. */
    replay(record: number, bear: number) {
        this.age = -record;
        this.bearAge = -bear;
        if (this.glow) this.glow.on = false;
        this.pose(0);
        this.poseBear(0);
    }

    /** Whatever is still to come, now. */
    hurry() {
        this.age = Math.max(0, this.age);
        this.bearAge = Math.max(0, this.bearAge);
    }

    /** On his bench, too small to see. */
    private seat(model: THREE.Object3D) {
        this.bear = graduationBear(model);
        // On the window bench's cushion, turned to the room.
        this.bear.position.set(-16900, FLOOR + 1470, 5700);
        this.bear.rotation.y = Math.PI / 2 - 0.3;
        // Before the glow: the room may swap his materials for simpler ones.
        this.onShow(null, this.bear);
        this.lamp = bearLamp();
        this.lamp.position.set(-17150, FLOOR + 1470, 6780);
        this.lamp.rotation.y = Math.PI / 2;
        this.light(this.lamp);
        this.room.add(this.lamp);
        this.glow = shadesGlow(this.bear);
        this.light(this.bear);
        this.room.add(this.bear);
        // His lamp is not in the room's traced light: he wears it (`dim`).
        const own = new Set<THREE.Material>(this.glow?.materials);
        this.bear.traverse((part) => {
            for (const m of [(part as THREE.Mesh).material ?? []].flat())
                if (m instanceof THREE.MeshStandardMaterial && !own.has(m)) {
                    own.add(m);
                    this.worn.push([m.color, m.color.clone()]);
                }
        });
        for (const base of this.glow?.base ?? [])
            this.worn.push([base, base.clone()]);
        this.dim(...this.lit, true);
        this.poseBear(0);
    }

    private showBear(animate: boolean) {
        // Never before his turn, however soon he is here.
        this.bearAge = animate
            ? Math.min(0, this.age + this.waits.record - this.waits.bear)
            : Infinity;
        this.poseBear(animate ? 0 : 1);
    }

    /** 0 → 1: the plaque swings up onto its hook. */
    pose(t: number) {
        if (!this.plaque) return;
        const ease = 1 - (1 - THREE.MathUtils.clamp(t, 0, 1)) ** 3;
        this.plaque.scale.setScalar(Math.max(0.001, ease));
        this.plaque.rotation.z = (1 - ease) * 0.25;
    }

    /** 0 → 1: the bear pops in. */
    poseBear(t: number) {
        const pop = THREE.MathUtils.clamp(t * 1.4, 0, 1);
        const overshoot = 1 + Math.sin(pop * Math.PI) * 0.12;
        this.bear?.scale.setScalar(Math.max(0.001, pop * overshoot));
        this.lamp?.scale.setScalar(Math.max(0.001, pop));
    }

    /** Click the bear: his shades light up; click again, they go out. */
    toggleGlow() {
        if (!this.glow) return false;
        this.glow.on = !this.glow.on;
        return this.glow.on;
    }

    /** The shades warm up and fade over ~0.3 s, and drift through colours. */
    updateGlow(seconds: number, reducedMotion: boolean) {
        const glow = this.glow;
        if (!glow || (!glow.on && glow.level === 0)) return;
        const target = glow.on ? 1 : 0;
        glow.level += (target - glow.level) * Math.min(1, seconds * 8);
        if (Math.abs(target - glow.level) < 0.005) glow.level = target;
        glow.time += reducedMotion ? 0 : seconds;
        // Through the palette every ~6 s, with a slow LED-like pulse.
        const t = (glow.time / 1.5) % GRADUATION_GLOW.length;
        const i = Math.floor(t);
        const colour = new THREE.Color(GRADUATION_GLOW[i]).lerp(
            new THREE.Color(GRADUATION_GLOW[(i + 1) % GRADUATION_GLOW.length]),
            t - i,
        );
        const pulse = reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(glow.time * 3);
        const linear = colour.clone().convertSRGBToLinear();
        glow.materials.forEach((material, k) => {
            // The white frames darken as they light, so the neon colour
            // reads instead of washing out to white.
            material.color
                .copy(glow.base[k])
                .multiplyScalar(1 - 0.8 * glow.level);
            material.emissive.copy(linear);
            material.emissiveIntensity = 2.4 * glow.level * pulse;
        });
        const halo = glow.halo.material as THREE.SpriteMaterial;
        halo.color.copy(linear);
        halo.opacity = 0.55 * glow.level * pulse;
        glow.halo.visible = glow.level > 0;
    }

    /** Colours his lamp falls on, and what they are without it. */
    private worn: [THREE.Color, THREE.Color][] = [];
    private lit: [level: number, night: number] = [1, 1];
    /** What the two lamps give: less when the room sleeps, or by day. */
    dim(level: number, night: number, now = false) {
        const [l, n] = this.lit;
        if (!now && Math.abs(level - l) + Math.abs(night - n) < 0.004) return;
        this.lit = [level, night];
        const warm = new THREE.Color(1.5, 1.05, 0.6)
            .multiplyScalar(level * night)
            .add(new THREE.Color(1, 1, 1))
            .multiplyScalar(0.35 + 0.65 * level);
        for (const [colour, plain] of this.worn)
            colour.copy(plain).multiply(warm);
        this.glow?.materials.forEach((m, k) => {
            if (!this.glow!.level) m.color.copy(this.glow!.base[k]);
        });
        const shine = level * (0.35 + 0.65 * night);
        for (const thing of [this.plaque, this.lamp])
            thing?.traverse((part) => {
                const { strength } = part.userData;
                const { material } = part as THREE.Mesh;
                if (strength)
                    (material as THREE.Material).opacity = strength * shine;
                if (part.name === 'Bear’s globe')
                    (material as THREE.MeshBasicMaterial).color
                        .copy(GLOBE)
                        .multiplyScalar(0.02 + 0.98 * level * level);
                const { uniforms } = (material ?? {}) as THREE.ShaderMaterial;
                if (uniforms?.lit)
                    uniforms.lit.value = 0.03 + 0.97 * level * level;
            });
    }

    update(seconds: number, reducedMotion: boolean, level = 1, night = 1) {
        this.updateGlow(seconds, reducedMotion);
        this.dim(level, night);
        const step = reducedMotion ? 10 : seconds;
        // Two turns a minute: only its label shows it.
        const label = this.disc?.getObjectByName('Gold record label');
        if (label && !reducedMotion) label.rotation.z -= seconds * 0.21;
        if (this.age < 0.9) this.pose((this.age += step) / 0.9);
        if (this.bearAge < 0.9) this.poseBear((this.bearAge += step) / 0.9);
    }
}
