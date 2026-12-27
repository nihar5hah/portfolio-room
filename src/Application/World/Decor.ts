import * as THREE from 'three';
import Application from '../Application';
import Husky from './Husky';
import bus from '../UI/EventBus';
import { occluded } from '../Utils/Occlusion';
import { DESK_Z, DOOR, PIT, RUG_AT, SPOTS, WINDOW } from './Layout';
import NavGrid, { Point } from './NavGrid';
import Football, { BALL_RADIUS } from './Football';
/** Face of the back wall (the flag wall), room units. */
const BACK_WALL = -6500;

/** How far, and how much round, each shoe goes when Begu gets at it. */
const SHOES = [
    ['right', -260, -560, 1.05],
    ['left', 60, 560, -0.95],
] as const;

/** How far paws sink into a rug: shadows under them have to clear this. */
const PILE = 20;

export default class Decor {
    app = new Application();
    dog: THREE.Group;
    husky: Husky;
    labelBlocked = false;
    labelBeat = -1;
    nav: NavGrid;
    football: Football | undefined;
    /** Hearts and Zzz floating up from Begu. */
    floaters: {
        sprite: THREE.Sprite;
        age: number;
        life: number;
        drift: THREE.Vector3;
        still: boolean;
    }[] = [];
    heart: THREE.SpriteMaterial;
    zzz: THREE.SpriteMaterial;
    zzzTimer = 0;
    constructor() {
        this.makeBegu();
    }
    makeBegu() {
        this.husky = new Husky(this.app.resources.items.gltfModel.beguModel);
        // His coat is made here, before the traced light dresses the room.
        this.husky.groom(this.app.quality.tier);
        this.dog = this.husky.group;
        // The floor plan is read from the furnished room before he joins it.
        this.nav = this.floorPlan();
        this.husky.nav = this.nav;
        this.husky.spots = this.spots();
        this.husky.onShoe = (which) => this.knock(which);
        this.shoes = SHOES.flatMap(([side, x, z, turn]) => {
            const thing = this.app.scene.getObjectByName(
                `Kicked-off Spezial (${side})`,
            );
            if (!thing) return [];
            const neat = [
                thing.position.x,
                thing.position.z,
                thing.rotation.y,
            ] as const;
            const tossed = [neat[0] + x, neat[1] + z, neat[2] + turn] as const;
            const floor = thing.position.y;
            return [{ thing, ends: [neat, tossed], floor, to: 0, t: 1 }];
        });
        // The football rolls on its own plan: furniture padded by its radius,
        // and his bed is an obstacle (its rim), not somewhere to lie.
        const ballNav = this.floorPlan(BALL_RADIUS, BALL_RADIUS, false);
        this.football = new Football(
            ballNav,
            ballNav.nearestFree({ x: 3500, z: -2100 }) ?? { x: 3500, z: -2100 },
            undefined,
            this.app.resources.items.gltfModel.footballModel?.scene,
        );
        this.app.scene.add(this.football.group);
        this.app.scene.add(this.dog);
        this.heart = this.floaterMaterial((ctx) => {
            ctx.fillStyle = '#ff5d7a';
            ctx.beginPath();
            ctx.moveTo(64, 108);
            ctx.bezierCurveTo(12, 70, 8, 34, 36, 22);
            ctx.bezierCurveTo(52, 16, 62, 26, 64, 38);
            ctx.bezierCurveTo(66, 26, 76, 16, 92, 22);
            ctx.bezierCurveTo(120, 34, 116, 70, 64, 108);
            ctx.fill();
        });
        this.zzz = this.floaterMaterial((ctx) => {
            ctx.fillStyle = '#dfe8ff';
            ctx.font = 'bold 84px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('z', 64, 64);
        });
        bus.on('goodNight', (asleep: boolean) => this.husky.goodNight(asleep));
        // Begu keeps you company: he sits facing the desk while you use the Mac,
        // and hops when a record starts from the room.
        const desk = new THREE.Vector3(-350, 0, 480 + DESK_Z);
        bus.on('enterMonitor', () => (this.husky.watching = desk));
        bus.on('leftMonitor', () => (this.husky.watching = null));
        bus.on('albumPicked', () =>
            this.husky.hop(this.app.reducedMotion.matches),
        );
    }
    /**
     * Begu's floor plan: every piece of furniture (anything standing up
     * between the boards and his head height) blocked out and padded for his
     * body, the pit fenced off, rugs and his bed as surfaces he steps onto.
     */
    floorPlan(PAD = 380, LOW_PAD = 120, openBed = true) {
        const FLOOR = -3015;
        const nav = new NavGrid(
            { minX: -17900, maxX: 17900, minZ: -6450, maxZ: 18400 },
            150,
            FLOOR,
        );
        // PAD: half his body width plus a little: he fits between furniture
        // a real husky would squeeze through.
        const box = new THREE.Box3();
        const shown = (o: THREE.Object3D | null): boolean =>
            !o || (o.visible && shown(o.parent));
        const scene = this.app.scene;
        scene.updateMatrixWorld(true);
        const bed: { box: THREE.Box3; y: number }[] = [];
        scene.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh || !shown(mesh)) return;
            const material = Array.isArray(mesh.material)
                ? mesh.material[0]
                : mesh.material;
            // Floating labels and glows are not furniture.
            if (material?.transparent && !material.depthWrite) return;
            box.setFromObject(mesh);
            if (box.isEmpty()) return;
            const size = box.getSize(new THREE.Vector3());
            if (size.x > 20000 || size.z > 20000) return; // walls, floor, ceiling
            const rect = {
                minX: box.min.x,
                maxX: box.max.x,
                minZ: box.min.z,
                maxZ: box.max.z,
            };
            if (openBed && mesh.name.startsWith('Begu bed')) {
                if (mesh.userData.surface !== undefined)
                    bed.push({ box: box.clone(), y: mesh.userData.surface });
                return;
            }
            if (box.max.y < FLOOR + 130) {
                // Rugs: something to stand on (sinking a little into the pile).
                if (box.max.y > FLOOR + 5 && box.min.y > FLOOR - 60)
                    nav.surface(rect, box.max.y - PILE);
                return;
            }
            if (box.min.y > FLOOR + 1700) return; // above his head
            // Floor clutter (shoes, a mug, a dropped cushion, books) he steps
            // around closely; furniture gets his full body's clearance.
            const low =
                box.max.y < FLOOR + 800 && size.x < 2600 && size.z < 2600;
            const pad = low ? LOW_PAD : PAD;
            // Big, organic shapes (bean bags, cloth) block their
            // real footprint below his head height, not their bounding box.
            const position = mesh.geometry.getAttribute('position');
            if (size.x * size.z > 1.5e6 && position && position.count > 200) {
                const xs: number[] = [],
                    zs: number[] = [];
                const v = new THREE.Vector3();
                const every = Math.max(1, Math.floor(position.count / 6000));
                for (let i = 0; i < position.count; i += every) {
                    v.fromBufferAttribute(position, i).applyMatrix4(
                        mesh.matrixWorld,
                    );
                    if (v.y > FLOOR + 1700 || v.y < FLOOR - 50) continue;
                    xs.push(v.x);
                    zs.push(v.z);
                }
                nav.blockPoints(xs, zs, pad + nav.cell / 2);
                return;
            }
            nav.block(rect, pad);
        });
        // The pit is a drop, not furniture.
        nav.block(
            {
                minX: PIT.x - PIT.width / 2,
                maxX: PIT.x + PIT.width / 2,
                minZ: PIT.z,
                maxZ: PIT.z + PIT.length,
            },
            PAD + 150,
        );
        // The ball also bounces off the walls, a radius from the skirting.
        if (!openBed) {
            const { minX, maxX, minZ, maxZ } = {
                minX: -17960,
                maxX: 17960,
                minZ: BACK_WALL,
                maxZ: 18460,
            };
            for (const rect of [
                { minX, maxX, minZ, maxZ: minZ },
                { minX, maxX, minZ: maxZ, maxZ },
                { minX, maxX: minX, minZ, maxZ },
                { minX: maxX, maxX, minZ, maxZ },
            ])
                nav.block(rect, PAD);
        }
        // His bed is his: walkable, and he lies on the cushion.
        for (const { box: b, y } of openBed ? bed : []) {
            const rect = {
                minX: b.min.x + 250,
                maxX: b.max.x - 250,
                minZ: b.min.z + 250,
                maxZ: b.max.z - 250,
            };
            nav.open(rect);
            nav.surface(rect, y);
        }
        return nav;
    }

    /** Where things are, from the room itself. */
    spots() {
        const at = (name: string): Point | null => {
            const o = this.app.scene.getObjectByName(name);
            if (!o) return null;
            const c = new THREE.Box3()
                .setFromObject(o)
                .getCenter(new THREE.Vector3());
            return { x: c.x, z: c.z };
        };
        const free = (p: Point) => this.nav.nearestFree(p) ?? p;
        const bed = at('Begu bed') ?? SPOTS['Begu bed'];
        const player = SPOTS['Walnut record player'];
        const bench = SPOTS['Bed bench'];
        const pair = SPOTS['Entry bench'];
        const [one, two] = ['right', 'left'].map((side) =>
            at(`Kicked-off Spezial (${side})`),
        );
        const shoes =
            one && two
                ? { x: (one.x + two.x) / 2, z: (one.z + two.z) / 2 }
                : undefined;
        // Favourite places, each with something to look at.
        const haunts: [Point, Point | null][] = [
            [
                { x: -14700, z: WINDOW.z },
                { x: -18000, z: WINDOW.z },
            ], // by the window
            [RUG_AT, null], // on the Graduation rug
            [
                { x: -6300, z: 10800 },
                { x: 0, z: 17500 },
            ], // by the blue bean bag, TV
            [
                { x: 5600, z: 9200 },
                { x: 0, z: 17500 },
            ], // pit side, TV
            [
                { x: bench.x - 1500, z: bench.z - 1000 },
                { x: 12500, z: bench.z },
            ], // by the bed
            [
                { x: -600, z: -1300 },
                { x: -350, z: -4200 },
            ], // by the desk chair
            [
                { x: player.x + 600, z: -2800 },
                { x: player.x, z: -6000 },
            ], // by the record player
            [{ x: -2500, z: 2400 }, null], // middle of the room
            [
                { x: pair.x - 2700, z: pair.z - 900 },
                { x: pair.x - 1000, z: pair.z - 700 },
            ], // by the shoes
        ];
        return {
            bed,
            bowl: at('Begu bowl') ?? SPOTS['Begu bowl'],
            haunts: haunts.map(([p]) => free(p)),
            looks: haunts.map(([, look]) => look),
            shoes,
            window: {
                stand: free({ x: -14900, z: WINDOW.z }),
                look: { x: -18000, z: WINDOW.z },
            },
            door: {
                stand: free({ x: 15800, z: DOOR.z }),
                look: { x: 18000, z: DOOR.z },
            },
        };
    }

    floaterMaterial(draw: (ctx: CanvasRenderingContext2D) => void) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        draw(canvas.getContext('2d')!);
        const map = new THREE.CanvasTexture(canvas);
        map.encoding = THREE.sRGBEncoding;
        return new THREE.SpriteMaterial({
            map,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        });
    }

    float(
        material: THREE.SpriteMaterial,
        size: number,
        life: number,
        spread: number,
    ) {
        const still = this.app.reducedMotion.matches;
        const sprite = new THREE.Sprite(material.clone());
        sprite.scale.setScalar(size);
        sprite.position
            .copy(this.husky.headPosition())
            .add(
                new THREE.Vector3(
                    (Math.random() - 0.5) * spread,
                    350,
                    (Math.random() - 0.5) * spread,
                ),
            );
        sprite.renderOrder = 10;
        sprite.raycast = () => undefined; // never in the way of a click
        this.app.scene.add(sprite);
        this.floaters.push({
            sprite,
            age: 0,
            life,
            still,
            drift: new THREE.Vector3(
                (Math.random() - 0.5) * 250,
                520,
                (Math.random() - 0.5) * 250,
            ),
        });
    }

    shadowBlob: THREE.Mesh | undefined;
    ballShadow: THREE.Mesh | undefined;
    /**
     * Soft contact shadows under Begu and the ball, where the shadow map is
     * drawn once and kept (they would otherwise leave their shadows behind)
     * or never reaches the floor (traced light, BakedLight.ts).
     */
    contactShadow(on: boolean) {
        if (!this.dog) return;
        if (!this.shadowBlob && on) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 64;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
                fade.addColorStop(0, 'rgba(0,0,0,0.85)');
                fade.addColorStop(0.5, 'rgba(0,0,0,0.42)');
                fade.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = fade;
                ctx.fillRect(0, 0, 64, 64);
            }
            const blob = new THREE.Mesh(
                new THREE.PlaneGeometry(1, 1),
                new THREE.MeshBasicMaterial({
                    map: new THREE.CanvasTexture(canvas),
                    transparent: true,
                    depthWrite: false,
                    // Not over his paws (Fur.ts marks them).
                    stencilWrite: true,
                    stencilFunc: THREE.NotEqualStencilFunc,
                    stencilRef: 1,
                }),
            );
            blob.name = 'Contact shadow';
            blob.rotation.x = -Math.PI / 2;
            blob.position.y = PILE + 8;
            blob.raycast = () => undefined;
            blob.renderOrder = 1;
            this.dog.add(blob);
            this.shadowBlob = blob;
            if (this.football) {
                // Beside the ball, not in it: the ball spins as it rolls.
                const under = blob.clone();
                under.material = blob.material.clone();
                under.scale.set(880, 880, 1);
                this.app.scene.add(under);
                this.ballShadow = under;
            }
        }
        for (const blob of [this.shadowBlob, this.ballShadow])
            if (blob) blob.visible = on;
    }

    /**
     * Click the football: it is kicked out into the room, away from the
     * visitor, and Begu gives chase and brings it back here.
     */
    kick() {
        const ball = this.football;
        if (!ball || ball.carried) return;
        const camera = this.app.camera.instance;
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        const from = ball.position;
        const target = ball.target(
            { x: forward.x, z: forward.z },
            Math.random,
            // Somewhere he can get to (cheap: close to his own free floor).
            (p) => {
                const q = this.nav.nearestFree(p);
                return !!q && Math.hypot(q.x - p.x, q.z - p.z) < 900;
            },
        );
        if (!target) return;
        if (this.app.reducedMotion.matches) return ball.place(target);
        ball.kick(target);
        this.app.world.audioManager?.play('mouseDown', 0.3, -900);
        if (this.husky.fetch(ball, from)) this.float(this.heart, 200, 1.2, 300);
    }

    shoes: {
        thing: THREE.Object3D;
        /** As they were left, and as he leaves them: x, z and turn. */
        ends: (readonly [number, number, number])[];
        floor: number;
        to: number;
        t: number;
    }[] = [];

    /** Begu's paws land on a shoe: off it flies; next time, back again. */
    knock(which: number) {
        const shoe = this.shoes[which];
        if (!shoe) return;
        shoe.to = 1 - shoe.to;
        shoe.t = 0;
        this.app.world.audioManager?.play('mouseDown', 0.22, -1200);
    }

    private fly(dt: number) {
        for (const shoe of this.shoes) {
            if (shoe.t >= 1) continue;
            shoe.t = Math.min(1, shoe.t + dt / 0.6);
            const { thing, t } = shoe;
            const [from, to] = [shoe.ends[1 - shoe.to], shoe.ends[shoe.to]];
            const k = 1 - (1 - t) ** 2;
            const [x, z, turn] = from.map((a, i) => a + (to[i] - a) * k);
            // Up, over, and one small bounce.
            const up =
                t < 0.7
                    ? Math.sin((t / 0.7) * Math.PI) * 420
                    : Math.sin(((t - 0.7) / 0.3) * Math.PI) * 70;
            thing.position.set(x, shoe.floor + up, z);
            thing.rotation.set(up / 900, turn, up / 700);
        }
    }

    shoeLabel() {
        return this.husky.bedtime
            ? 'My Spezials · Begu’s asleep'
            : 'Let Begu at my shoes';
    }

    kickLabel() {
        if (this.football?.carried) return 'Begu’s bringing it back';
        if (this.husky.bedtime) return 'Kick the ball · Begu’s asleep';
        return 'Kick the ball for Begu';
    }

    /** Clicking Begu pets him. */
    /** When he was last petted (ms of the room's clock). */
    petted = -Infinity;

    pet() {
        this.petted = this.app.time.elapsed;
        const result = this.husky.pet(
            this.app.camera.instance.position,
            this.app.reducedMotion.matches,
        );
        const hearts = result === 'zoomies' ? 6 : result === 'sleepy' ? 1 : 3;
        for (let i = 0; i < hearts; i++)
            setTimeout(() => this.float(this.heart, 230, 1.5, 420), i * 170);
    }

    /** What the hover label says over Begu. */
    petLabel() {
        return this.husky.asleep ? 'Pet Begu · he’s asleep' : 'Pet Begu';
    }

    openBegu() {
        this.husky.greet(
            this.app.camera.instance.position,
            this.app.reducedMotion.matches,
        );
    }
    update() {
        const dt = this.app.time.delta / 1000;
        for (const f of this.floaters) {
            f.age += dt;
            const t = f.age / f.life;
            if (!f.still)
                f.sprite.position.addScaledVector(f.drift, dt / f.life);
            f.sprite.material.opacity = Math.min(1, t * 6) * (1 - t) ** 1.5;
            if (t >= 1) {
                this.app.scene.remove(f.sprite);
                f.sprite.material.dispose();
            }
        }
        this.floaters = this.floaters.filter((f) => f.age < f.life);
        this.fly(dt);
        if (!this.app.reducedMotion.matches) this.football?.update(dt);
        else if (this.football) this.football.velocity.set(0, 0);
        if (this.ballShadow && this.football) {
            const { x, y, z } = this.football.group.position;
            this.ballShadow.position.set(x, y - BALL_RADIUS + PILE + 9, z);
        }
        // Zzz while he sleeps.
        if (this.husky.asleep) {
            this.zzzTimer -= dt;
            if (this.zzzTimer <= 0) {
                this.zzzTimer = 1.6;
                this.float(this.zzz, 200 + Math.random() * 90, 3, 120);
            }
        }
        if (
            this.husky.update(
                this.app.time.delta / 1000,
                this.app.reducedMotion.matches,
            )
        ) {
            this.app.camera.trigger('enterMonitor', ['begu']);
            document
                .querySelector<HTMLIFrameElement>('#computer-screen')
                ?.contentWindow?.postMessage(
                    { type: 'openBegu' },
                    location.origin,
                );
        }
        // Narrow under him standing, round and darker as he lies down.
        if (this.shadowBlob) {
            const { width, length, ahead, dark } = this.husky.contact();
            this.shadowBlob.scale.set(width, length, 1);
            this.shadowBlob.position.z = ahead;
            (this.shadowBlob.material as THREE.Material).opacity = dark;
        }
        const label = document.getElementById('begu-label');
        if (label) {
            const point = this.dog.position
                .clone()
                .add(new THREE.Vector3(0, 2000, 0))
                .project(this.app.camera.instance);
            const x = ((point.x + 1) * innerWidth) / 2,
                y = ((-point.y + 1) * innerHeight) / 2;
            label.style.left = Math.round(x) + 'px';
            label.style.top = Math.round(y) + 'px';
            const mood = {
                idle: 'Chat',
                wandering: 'Chat',
                watching: 'Chat',
                eating: 'Eating',
                napping: 'Napping',
                asleep: 'Asleep',
                zoomies: 'Zoomies!',
                playing: 'Playing',
                fetching: 'Fetch!',
            }[this.husky.mood];
            const span = label.querySelector('span');
            if (span && span.textContent !== mood) span.textContent = mood;
            const hidden =
                this.app.camera.currentKeyframe === 'loading' ||
                this.app.camera.currentKeyframe === 'monitor' ||
                this.app.camera.targetKeyframe === 'monitor' ||
                point.z > 1 ||
                x < 60 ||
                x > innerWidth - 60 ||
                y < 70 ||
                y > innerHeight - (innerWidth <= 650 ? 130 : 100);
            // As for the Mac's (Computer.ts), half a beat later: never both
            // in one frame.
            const beat = Math.floor(this.app.time.elapsed / 200 + 0.5);
            if (hidden || this.app.renderer?.covered) this.labelBeat = -1;
            else if (beat !== this.labelBeat) {
                this.labelBeat = beat;
                this.labelBlocked = occluded(
                    this.app.scene,
                    this.app.camera.instance,
                    this.dog.position.clone().add(new THREE.Vector3(0, 500, 0)),
                    this.dog,
                );
            }
            label.hidden = hidden || this.labelBlocked;
        }
    }
}
