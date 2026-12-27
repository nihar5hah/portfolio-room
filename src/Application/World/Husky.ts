import * as THREE from 'three';
import { DESK_Z } from './Layout';
import type NavGrid from './NavGrid';
import type { Point } from './NavGrid';
import { groom } from './Fur';
import Paws from './Paws';
import type { Tier } from '../Utils/Quality';

/** Places in the room Begu has opinions about (room units, XZ). */
export interface Spots {
    /** His bed: where he curls up. */
    bed: Point;
    /** His water/food bowl, and the side he eats from. */
    bowl: Point;
    /** Places worth wandering to: the window, the door, by the pit… */
    haunts: Point[];
    /** Something to look at from each haunt (optional, same order). */
    looks?: (Point | null)[];
    /** The kicked-off Spezials, for a rare pounce. */
    shoes?: Point;
    /** The window, for a rare long look outside. */
    window?: { stand: Point; look: Point };
    /** The front door, for a rare wait for someone to come home. */
    door?: { stand: Point; look: Point };
}

/** Something he can chase and nose back: the football (Football.ts). */
export interface Fetchable {
    readonly position: Point;
    readonly speed: number;
    carry(to: Point): void;
    drop(dx?: number, dz?: number): void;
}

type Step =
    | {
          kind: 'walk';
          to: Point;
          gallop?: boolean;
          path?: Point[];
          /** Pushing the ball along in front of his nose. */
          carry?: Fetchable;
      }
    | {
          kind: 'chase';
          ball: Fetchable;
          path?: Point[];
          replan?: number;
      }
    | { kind: 'drop'; ball: Fetchable }
    | { kind: 'face'; at: Point }
    | {
          kind: 'pose';
          clip: string;
          /** What his paws do, partway into it. */
          hit?: () => void;
          seconds: number;
          once?: boolean;
          speed?: number;
      }
    | { kind: 'lie'; seconds: number; sleep?: boolean; speed?: number }
    | { kind: 'rise' }
    | { kind: 'spin'; turns: number }
    | { kind: 'mood'; mood: Mood };

export type Mood =
    | 'idle'
    | 'wandering'
    | 'eating'
    | 'napping'
    | 'asleep'
    | 'zoomies'
    | 'playing'
    | 'fetching'
    | 'watching';

/** Paw speed of each gait, measured from the clips (no foot sliding). */
const WALK = 1300;
const GALLOP = 4000;
/** Body centre sits this far behind the model origin's +Z (nose at +1128). */
const CENTRE = 272;
/** Lying down: up, down on his elbows, or curled up; and the way there. */
const POSTURES = [
    { into: '', stay: '' },
    { into: 'Lie', stay: 'Lie_Idle' },
    { into: 'Curl', stay: 'Sleep' },
] as const;

/** The ball rides this far ahead of his body centre while he noses it. */
const NOSE = 1200;
/** Close enough to grab it. */
const REACH = 1250;

const angleTo = (from: THREE.Vector3, to: Point) =>
    Math.atan2(to.x - from.x, to.z - from.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Begu: the Quaternius husky's authored clips, driven by a small routine.
 * He idles, sniffs, wanders the room on a navigation grid (no walking
 * through furniture or into the pit), naps in his bed, eats from his bowl,
 * and, rarely, gets the zoomies, chases his tail, plays dead, pounces on the
 * kicked-off Spezials, watches the window or waits by the door. Click him to
 * pet him (tail wag, ears back, a lean into your hand); click his name to
 * chat. At Good Night he goes to bed until the room wakes.
 */
export default class Husky {
    group = new THREE.Group();
    mixer: THREE.AnimationMixer;
    actions: Record<string, THREE.AnimationAction> = {};
    current: THREE.AnimationAction;
    elapsed = 0;
    phase = 0;
    greeting = 0;
    cheer = 0; // a hop that does not open chat (music started, record found)
    /** While set (the visitor is at the Mac), Begu stops and faces this point. */
    watching: THREE.Vector3 | null = null;
    readonly floor = -2970;

    /** Floor plan and favourite places; without them he pads a small loop. */
    nav: NavGrid | null = null;
    spots: Spots | null = null;
    random: () => number = Math.random;
    queue: Step[] = [];
    step: Step | null = null;
    stepTime = 0;
    mood: Mood = 'idle';
    lying = false;
    asleep = false;
    /** Good Night: he stays in bed until the room wakes. */
    bedtime = false;
    /** Seconds of petting left (tail wag, ears back). */
    petting = 0;
    pets: number[] = [];
    wag = 0;
    blinks = 1;
    lastRare = -60;
    cooldowns: Record<string, number> = {};
    tail: THREE.Object3D[] = [];
    ears: THREE.Object3D[] = [];
    head: THREE.Object3D | undefined;
    y: number;
    /** Tail and ear angles added last frame, undone before the clips run. */
    extra = { tail: 0, ears: 0 };
    model: THREE.Object3D;
    /**
     * How far down he is: 0 standing, 1 on his elbows, 2 curled up, and
     * anything between while he gets there (seconds into the clip / its
     * length).
     */
    down = 0;

    constructor(model: {
        scene: THREE.Group;
        animations: THREE.AnimationClip[];
    }) {
        const bounds = new THREE.Box3().setFromObject(model.scene);
        const scale = 1850 / bounds.getSize(new THREE.Vector3()).y;
        const center = bounds.getCenter(new THREE.Vector3());
        model.scene.scale.multiplyScalar(scale);
        // Origin at the middle of his body, so turning pivots on the hips
        // and the grid's padding fits him nose to tail.
        model.scene.position.set(
            -center.x * scale,
            -bounds.min.y * scale,
            -CENTRE,
        );
        model.scene.updateMatrixWorld(true);
        model.scene.traverse((part) => {
            if (!(part instanceof THREE.Mesh)) return;
            part.castShadow = true;
            part.receiveShadow = true;
            part.frustumCulled = false;
        });
        const bone = (name: string) =>
            model.scene.getObjectByName(
                THREE.PropertyBinding.sanitizeNodeName(name),
            );
        this.tail = ['Tail1', 'Tail2', 'Tail3', 'Tail4']
            .map(bone)
            .filter(Boolean) as THREE.Object3D[];
        this.ears = ['Ear1.L', 'Ear1.R']
            .map(bone)
            .filter(Boolean) as THREE.Object3D[];
        this.head = bone('Head');
        this.group.name = 'Begu — animated Siberian husky';
        this.group.add(model.scene);
        this.model = model.scene;
        this.group.position.set(-2600, this.floor, 4200 + DESK_Z);
        this.y = this.floor;
        this.group.rotation.y = Math.PI / 2;
        this.mixer = new THREE.AnimationMixer(model.scene);
        for (const clip of model.animations) {
            if (clip.name.includes('|')) continue;
            this.actions[clip.name] = this.mixer.clipAction(clip);
        }
        this.play('Idle_2');
        this.mixer.update(0);
    }

    /** His coat, at a quality tier; again whenever the tier changes. */
    groom(tier: Tier) {
        this.lids = groom(this.model, tier);
        // The shadow under each paw; a low tier has the broad one alone.
        if (tier !== 'low') this.paws ??= new Paws(this.group, this.model);
        if (this.paws) this.paws.mesh.visible = tier !== 'low';
    }

    /** How far his eyes are shut, 0 to 1; set by his coat. */
    lids = { value: 0 };
    paws: Paws | null = null;

    play(name: string, once = false, speed = 1) {
        const next = this.actions[name];
        if (!next) return;
        if (next === this.current && !once) {
            next.setEffectiveTimeScale(speed);
            return;
        }
        if (next === this.current) {
            // Replaying the pose he is in (getting up is lying down backwards):
            // no fade, or he would blend through the bind pose.
            next.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed);
            next.setLoop(THREE.LoopOnce, 1);
            next.clampWhenFinished = true;
            if (speed < 0) next.time = next.getClip().duration;
            next.play();
            return;
        }
        next.reset().setEffectiveWeight(1).setEffectiveTimeScale(speed);
        next.setLoop(
            once ? THREE.LoopOnce : THREE.LoopRepeat,
            once ? 1 : Infinity,
        );
        next.clampWhenFinished = once;
        // Played backwards (getting up), a one-shot starts from its end.
        if (speed < 0) next.time = next.getClip().duration;
        if (this.current && this.current !== next) this.current.fadeOut(0.3);
        next.fadeIn(0.3).play();
        this.current = next;
    }

    /** Head position in the room, for hearts and Zzz. */
    headPosition(target = new THREE.Vector3()) {
        if (this.head) return this.head.getWorldPosition(target);
        return target
            .copy(this.group.position)
            .add(new THREE.Vector3(0, 1500, 0));
    }

    greet(camera: THREE.Vector3, reducedMotion: boolean) {
        if (this.greeting > 0) return;
        this.interrupt();
        this.group.rotation.y = Math.atan2(
            camera.x - this.group.position.x,
            camera.z - this.group.position.z,
        );
        this.greeting = reducedMotion ? 0.01 : 2.6;
        // Lying down, he gets up first (see update).
        if (this.down && !reducedMotion) return;
        this.play(reducedMotion ? 'Idle_2' : 'Jump_ToIdle', !reducedMotion);
    }

    hop(reducedMotion: boolean) {
        if (
            this.greeting > 0 ||
            this.cheer > 0 ||
            reducedMotion ||
            this.lying ||
            this.bedtime
        )
            return;
        this.interrupt();
        this.cheer = 2.2;
        this.play('Jump_ToIdle', true);
    }

    /**
     * Petted. Returns what he did: 'lean' (awake: he turns to you, leans
     * into the hand and wags), 'sleepy' (asleep or lying: a sleepy wag, he
     * stays put) or 'zoomies' (petted five times in quick succession).
     */
    pet(camera: THREE.Vector3, reducedMotion: boolean) {
        const now = this.elapsed;
        this.pets = this.pets.filter((t) => now - t < 8);
        this.pets.push(now);
        this.petting = 2.4;
        if (reducedMotion || this.greeting > 0) return 'lean';
        if (this.lying) return 'sleepy';
        if (this.pets.length >= 5 && !this.bedtime) {
            this.pets = [];
            this.interrupt();
            this.zoomies();
            return 'zoomies';
        }
        this.interrupt();
        const toCamera = Math.atan2(
            camera.x - this.group.position.x,
            camera.z - this.group.position.z,
        );
        const side = wrap(toCamera - this.group.rotation.y);
        this.queue.push(
            { kind: 'mood', mood: 'idle' },
            {
                kind: 'face',
                at: {
                    x: this.group.position.x + Math.sin(toCamera) * 1000,
                    z: this.group.position.z + Math.cos(toCamera) * 1000,
                },
            },
            {
                kind: 'pose',
                clip: side > 0 ? 'Idle_HitReact_Left' : 'Idle_HitReact_Right',
                seconds: 0.65,
                once: true,
                speed: 0.8,
            },
            { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 2.2 },
        );
        return 'lean';
    }

    /** Good Night (true): go to bed and sleep. Morning (false): get up. */
    goodNight(asleep: boolean) {
        this.bedtime = asleep;
        if (asleep) {
            this.interrupt();
            this.goToBed(Infinity);
        } else {
            const down = this.lying;
            this.interrupt(false);
            if (down)
                this.queue.push(
                    { kind: 'rise' },
                    { kind: 'mood', mood: 'idle' },
                    { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 2.5 },
                );
        }
    }

    /** Drop whatever he was doing. Lying down, he stays down unless told. */
    interrupt(keepLying = true) {
        // Whatever he was pushing, he lets go of.
        if (this.step?.kind === 'walk' && this.step.carry)
            this.step.carry.drop();
        this.queue = [];
        this.step = null;
        this.stepTime = 0;
        if (!keepLying) return;
        if (this.lying) this.queue.push({ kind: 'rise' });
    }

    // --- Routines --------------------------------------------------------

    /** Choose the next thing to do. */
    decide() {
        const r = this.random();
        const spots = this.spots;
        const nav = this.nav;
        const ready = (name: string, gap: number) =>
            this.elapsed - (this.cooldowns[name] ?? -Infinity) > gap;
        const used = (name: string) => (this.cooldowns[name] = this.elapsed);
        if (!nav || !spots) {
            // No floor plan: a gentle loop on the rug, as before.
            this.queue.push({ kind: 'pose', clip: 'Idle_2', seconds: 6 });
            return;
        }
        // The shoes by the door, early on: every visitor should see that.
        if (!('shoes' in this.cooldowns) && this.elapsed > 12 && r < 0.4) {
            used('shoes');
            this.lastRare = this.elapsed;
            if (this.pounceShoes()) return;
        }
        // Rare Easter eggs: at most one every 45 s or so.
        if (this.elapsed - this.lastRare > 45 && r < 0.11) {
            const eggs = [
                ['zoomies', () => this.zoomies()],
                ['tail', () => this.chaseTail()],
                ['dead', () => this.playDead()],
                ['shoes', () => this.pounceShoes()],
                ['window', () => this.watchWindow()],
                ['door', () => this.waitAtDoor()],
            ] as const;
            const open = eggs.filter(([name]) => ready(name, 240));
            if (open.length) {
                const [name, run] =
                    open[Math.floor(this.random() * open.length)];
                used(name);
                this.lastRare = this.elapsed;
                run();
                return;
            }
        }
        if (r < 0.2 && ready('eat', 100)) {
            used('eat');
            return this.eat();
        }
        if (r < 0.28 && ready('nap', 180)) {
            used('nap');
            return this.goToBed(25 + this.random() * 20);
        }
        if (r < 0.32 && ready('rest', 60)) {
            // Lie down where he is for a while, head up, watching the room.
            const { x, z } = this.group.position;
            if (nav.clearance(x, z) > 1100) {
                used('rest');
                this.queue.push(
                    { kind: 'mood', mood: 'idle' },
                    { kind: 'lie', seconds: 12 + this.random() * 10 },
                    { kind: 'rise' },
                    { kind: 'pose', clip: 'Idle_2', seconds: 1.5 },
                );
                return;
            }
        }
        if (r < 0.4) {
            // Stand about: look around or sniff the floor.
            this.queue.push(
                { kind: 'mood', mood: 'idle' },
                {
                    kind: 'pose',
                    clip: this.random() < 0.5 ? 'Idle' : 'Idle_2_HeadLow',
                    seconds: 3 + this.random() * 4,
                },
            );
            return;
        }
        // Wander: mostly to a favourite place, sometimes anywhere roomy.
        const haunt = this.random() < 0.65 && spots.haunts.length;
        let to: Point | null = null;
        let look: Point | null = null;
        if (haunt) {
            const i = Math.floor(this.random() * spots.haunts.length);
            to = spots.haunts[i];
            look = spots.looks?.[i] ?? null;
        } else {
            for (let tries = 0; tries < 20 && !to; tries++) {
                const p = nav.randomFree(this.random);
                if (p && nav.clearance(p.x, p.z) > 1100) to = p;
            }
        }
        if (!to)
            return this.queue.push({ kind: 'pose', clip: 'Idle', seconds: 3 });
        this.queue.push(
            { kind: 'mood', mood: 'wandering' },
            { kind: 'walk', to },
        );
        if (look) this.queue.push({ kind: 'face', at: look });
        this.queue.push(
            { kind: 'mood', mood: 'idle' },
            {
                kind: 'pose',
                clip: this.random() < 0.55 ? 'Idle_2_HeadLow' : 'Idle_2',
                seconds: 2.5 + this.random() * 5,
            },
        );
    }

    /**
     * Fetch: gallop after the kicked ball, catch up with it once it slows,
     * and nose it back to `home` (where it was kicked from), then a happy
     * hop. He gives up if it ends somewhere he cannot reach.
     */
    fetch(ball: Fetchable, home: Point) {
        if (this.bedtime) return false;
        this.interrupt();
        const back = this.nav?.nearestFree(home) ?? home;
        // Faces the ball where it stopped, not where it was kicked from.
        const face = { kind: 'face' } as { kind: 'face'; at: Point };
        Object.defineProperty(face, 'at', { get: () => ball.position });
        this.queue.push(
            { kind: 'mood', mood: 'fetching' },
            { kind: 'pose', clip: 'Idle_2', seconds: 0.35 },
            { kind: 'chase', ball },
            face,
            { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 0.6 },
            { kind: 'walk', to: back, carry: ball },
            { kind: 'drop', ball },
            { kind: 'mood', mood: 'idle' },
            { kind: 'pose', clip: 'Jump_ToIdle', seconds: 1.3, once: true },
            { kind: 'pose', clip: 'Idle_2', seconds: 2.5 },
        );
        return true;
    }

    goToBed(seconds: number) {
        const bed = this.spots?.bed;
        if (!bed) return;
        this.queue.push(
            { kind: 'mood', mood: 'wandering' },
            { kind: 'walk', to: bed },
            // A turn on the spot before settling, as dogs do.
            { kind: 'spin', turns: 1 },
            // Curled up from here, his face is to the room.
            { kind: 'face', at: { x: bed.x - 7e4, z: bed.z - 7e4 } },
            { kind: 'mood', mood: seconds === Infinity ? 'asleep' : 'napping' },
            { kind: 'lie', seconds, sleep: true },
        );
        if (seconds !== Infinity)
            this.queue.push(
                { kind: 'rise' },
                { kind: 'mood', mood: 'idle' },
                { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 2 },
            );
    }

    eat() {
        const bowl = this.spots?.bowl;
        if (!bowl || !this.nav) return;
        // Stand with his mouth over the bowl, approaching from the roomiest side.
        let best: Point | null = null,
            room = -1;
        for (let a = 0; a < 8; a++) {
            const angle = (a / 8) * Math.PI * 2;
            const p = {
                x: bowl.x + Math.sin(angle) * 980,
                z: bowl.z + Math.cos(angle) * 980,
            };
            // Stand on the boards, not with his back feet in his bed.
            const floor = this.nav.floor + 40;
            const onFloor =
                this.nav.heightAt(p.x, p.z) < floor &&
                this.nav.heightAt(
                    p.x + (p.x - bowl.x) * 0.9,
                    p.z + (p.z - bowl.z) * 0.9,
                ) < floor;
            const c =
                this.nav.free(p.x, p.z) && onFloor
                    ? this.nav.clearance(p.x, p.z)
                    : -1;
            if (c > room) {
                room = c;
                best = p;
            }
        }
        if (!best) return;
        this.queue.push(
            { kind: 'mood', mood: 'wandering' },
            { kind: 'walk', to: best },
            { kind: 'face', at: bowl },
            { kind: 'mood', mood: 'eating' },
            { kind: 'pose', clip: 'Eating', seconds: 2.67 * 3 },
            { kind: 'mood', mood: 'idle' },
            { kind: 'pose', clip: 'Idle_2', seconds: 2 },
        );
    }

    zoomies() {
        const nav = this.nav;
        const loop: Point[] = [];
        if (nav)
            for (let tries = 0; tries < 60 && loop.length < 4; tries++) {
                const p = nav.randomFree(this.random);
                if (p && nav.clearance(p.x, p.z) > 1500) loop.push(p);
            }
        this.queue.push({ kind: 'mood', mood: 'zoomies' });
        for (const to of loop)
            this.queue.push({ kind: 'walk', to, gallop: true });
        this.queue.push(
            { kind: 'pose', clip: 'Gallop_Jump', seconds: 0.9, once: true },
            { kind: 'mood', mood: 'idle' },
            { kind: 'pose', clip: 'Idle_2', seconds: 3 },
        );
    }

    chaseTail() {
        this.queue.push(
            { kind: 'mood', mood: 'playing' },
            { kind: 'spin', turns: 3 },
            { kind: 'pose', clip: 'Jump_ToIdle', seconds: 1.3, once: true },
            { kind: 'mood', mood: 'idle' },
            { kind: 'pose', clip: 'Idle_2', seconds: 2 },
        );
    }

    playDead() {
        this.queue.push(
            { kind: 'mood', mood: 'playing' },
            { kind: 'lie', seconds: 2.8, speed: 1.6 },
            { kind: 'pose', clip: 'Jump_ToIdle', seconds: 1.3, once: true },
            { kind: 'mood', mood: 'idle' },
        );
        // He pops back up from the floor.
        this.queue.splice(2, 0, { kind: 'rise' });
    }

    /** Each time his paws land on a shoe: the first one, then the other. */
    onShoe: (which: 0 | 1) => void = () => undefined;

    /** Set on the shoes by the visitor: at once, and at a run. */
    teaseShoes() {
        if (this.bedtime || this.mood === 'playing') return false;
        this.interrupt();
        this.cooldowns.shoes = this.elapsed;
        return this.pounceShoes(true);
    }

    pounceShoes(gallop = false) {
        const shoes = this.spots?.shoes;
        if (!shoes || !this.nav) return false;
        const stand = this.nav.nearestFree({ x: shoes.x - 1500, z: shoes.z });
        if (!stand) return false;
        this.queue.push(
            { kind: 'mood', mood: 'playing' },
            { kind: 'walk', to: stand, gallop },
            { kind: 'face', at: shoes },
            { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 1.2 },
            {
                kind: 'pose',
                clip: 'Attack',
                seconds: 1.15,
                once: true,
                hit: () => this.onShoe(0),
            },
            { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 0.7 },
            {
                kind: 'pose',
                clip: 'Attack',
                seconds: 1.15,
                once: true,
                hit: () => this.onShoe(1),
            },
            {
                kind: 'pose',
                clip: 'Idle_HitReact_Left',
                seconds: 0.7,
                once: true,
            },
            { kind: 'mood', mood: 'idle' },
            { kind: 'pose', clip: 'Idle_2', seconds: 2 },
        );
        return true;
    }

    watchWindow() {
        const w = this.spots?.window;
        if (!w) return;
        this.queue.push(
            { kind: 'mood', mood: 'wandering' },
            { kind: 'walk', to: w.stand },
            { kind: 'face', at: w.look },
            { kind: 'mood', mood: 'watching' },
            { kind: 'pose', clip: 'Idle', seconds: 12 },
            { kind: 'mood', mood: 'idle' },
        );
    }

    waitAtDoor() {
        const d = this.spots?.door;
        if (!d) return;
        this.queue.push(
            { kind: 'mood', mood: 'wandering' },
            { kind: 'walk', to: d.stand },
            { kind: 'face', at: d.look },
            { kind: 'mood', mood: 'watching' },
            { kind: 'pose', clip: 'Idle', seconds: 6 },
            { kind: 'pose', clip: 'Idle_2_HeadLow', seconds: 4 },
            { kind: 'mood', mood: 'idle' },
        );
    }

    // --- Running steps ---------------------------------------------------

    /** Turn toward `heading` at up to `rate` rad/s; returns what is left. */
    turn(heading: number, dt: number, rate: number) {
        const left = wrap(heading - this.group.rotation.y);
        const by = Math.sign(left) * Math.min(Math.abs(left), rate * dt);
        this.group.rotation.y = wrap(this.group.rotation.y + by);
        return Math.abs(left - by);
    }

    /** Walk (or gallop) a planned route; true on arrival. */
    stride(step: Extract<Step, { kind: 'walk' }>, dt: number): boolean {
        const p = this.group.position;
        if (!step.path) {
            step.path = this.nav?.path({ x: p.x, z: p.z }, step.to) ?? [];
            if (!step.path.length) return true;
        }
        const next = step.path[0];
        const dx = next.x - p.x,
            dz = next.z - p.z;
        const far = Math.hypot(dx, dz);
        if (far < 60) {
            step.path.shift();
            return !step.path.length;
        }
        const off = this.turn(Math.atan2(dx, dz), dt, step.gallop ? 4.5 : 3.2);
        // Slow right down to turn sharp corners; never walk sideways.
        const pace =
            (step.gallop ? GALLOP : WALK) *
            Math.max(0, Math.cos(Math.min(off, Math.PI / 2)));
        const move = Math.min(far, pace * dt);
        const nx = p.x + (dx / far) * move,
            nz = p.z + (dz / far) * move;
        // Never step onto furniture: if the corner is tighter than the
        // path assumed, re-plan from here.
        if (this.nav && !this.nav.free(nx, nz) && this.nav.free(p.x, p.z)) {
            step.path = this.nav.path({ x: p.x, z: p.z }, step.to) ?? [];
            if (!step.path.length) return true;
            return false;
        }
        p.x = nx;
        p.z = nz;
        if (step.carry) {
            // The ball trails into place ahead of his nose as he turns.
            const h = this.group.rotation.y;
            const ball = step.carry.position;
            const k = Math.min(1, dt * 7);
            step.carry.carry({
                x: ball.x + (p.x + Math.sin(h) * NOSE - ball.x) * k,
                z: ball.z + (p.z + Math.cos(h) * NOSE - ball.z) * k,
            });
        }
        const gait = pace < WALK * 0.35 ? 0.6 : 1;
        this.play(step.gallop ? 'Gallop' : 'Walk', false, gait);
        return false;
    }

    /**
     * Lie down, curl up or get up, a clip at a time and from wherever he is
     * (getting up is lying down backwards, even halfway). True once there.
     */
    settle(to: 0 | 1 | 2, dt: number, speed = 1) {
        if (this.down === to) {
            if (to) this.play(POSTURES[to].stay);
            return true;
        }
        const way = Math.sign(to - this.down);
        const level =
            way > 0 ? Math.floor(this.down) : Math.ceil(this.down) - 1;
        const { into } = POSTURES[level + 1];
        const action = this.actions[into];
        if (!action) {
            this.down = to;
            return true;
        }
        if (this.current !== action) this.play(into, true);
        const length = action.getClip().duration;
        // One clip hands over to the next at a whole number, no further.
        const next = this.down + (way * dt * speed) / length;
        this.down = Math.min(level + 1, Math.max(level, next));
        // Held here: the clip shows exactly how far down he is.
        action.setEffectiveTimeScale(0);
        action.time = (this.down - level) * length;
        return false;
    }

    /**
     * The soft shadow under him (room units): how wide and long, how far
     * ahead of his middle, and how dark. Narrow and faint between a
     * standing dog's paws, round and dark under a curled one.
     */
    contact() {
        const at = [
            [800, 1950, -185, this.paws?.mesh.visible ? 0.45 : 0.8],
            [1050, 2150, -190, 0.9],
            [1800, 1800, 0, 1],
        ];
        const i = Math.min(1, Math.floor(this.down));
        const t = this.down - i;
        const [width, length, ahead, dark] = at[i].map(
            (v, k) => v + (at[i + 1][k] - v) * t,
        );
        return { width, length, ahead, dark };
    }

    /** Advance the current step; true when it is finished. */
    run(step: Step, dt: number): boolean {
        this.stepTime += dt;
        const p = this.group.position;
        switch (step.kind) {
            case 'mood':
                this.mood = step.mood;
                return true;
            case 'walk':
                return this.stride(step, dt);
            case 'chase': {
                const ball = step.ball;
                const at = ball.position;
                const far = Math.hypot(at.x - p.x, at.z - p.z);
                // Caught up with it once it has (nearly) stopped rolling.
                if (far < REACH && ball.speed < 900) return true;
                if (this.stepTime > 25) {
                    this.queue = [{ kind: 'mood', mood: 'idle' }];
                    return true; // lost it: never mind
                }
                // Re-plan toward where the ball is now, a few times a second.
                step.replan = (step.replan ?? 0) - dt;
                if (!step.path?.length || step.replan <= 0) {
                    step.replan = 0.35;
                    step.path = this.nav?.path({ x: p.x, z: p.z }, at) ?? [];
                }
                if (!step.path.length) {
                    // Nowhere to go: close enough, or out of reach.
                    if (far < REACH * 1.6) return true;
                    this.queue = [{ kind: 'mood', mood: 'idle' }];
                    return true;
                }
                // Gallop, easing to a trot as he closes in.
                const walk = {
                    kind: 'walk' as const,
                    to: at,
                    path: step.path,
                    gallop: far > 2200,
                };
                this.stride(walk, dt);
                if (!walk.path.length && far < REACH * 1.6) return true;
                return false;
            }
            case 'drop': {
                // A nudge with his nose sends it rolling a little way on.
                const h = this.group.rotation.y;
                step.ball.drop(Math.sin(h) * 700, Math.cos(h) * 700);
                return true;
            }
            case 'face': {
                const left = this.turn(angleTo(p, step.at), dt, 2.6);
                this.play(left > 0.05 ? 'Walk' : 'Idle_2', false, 0.7);
                return left < 0.05;
            }
            case 'pose':
                if (this.stepTime <= dt)
                    this.play(step.clip, !!step.once, step.speed ?? 1);
                if (step.hit && this.stepTime > 0.45) {
                    step.hit();
                    step.hit = undefined;
                }
                return this.stepTime >= step.seconds;
            case 'spin': {
                // Tail chasing: tight gallop circles on the spot.
                this.play(
                    step.turns > 1 ? 'Gallop' : 'Walk',
                    false,
                    step.turns > 1 ? 1 : 0.8,
                );
                const rate = step.turns > 1 ? 7 : 3.4;
                this.group.rotation.y = wrap(this.group.rotation.y + rate * dt);
                return this.stepTime * rate >= step.turns * Math.PI * 2;
            }
            case 'lie': {
                this.lying = true;
                const there = this.settle(
                    step.sleep ? 2 : 1,
                    dt,
                    step.speed ?? 1,
                );
                this.asleep = !!step.sleep && there;
                return this.stepTime >= step.seconds;
            }
            case 'rise':
                this.asleep = false;
                if (this.lying && !this.settle(0, dt, 1.15)) return false;
                this.lying = false;
                return true;
        }
    }

    /** Returns true once the visible greeting has finished and chat can open. */
    update(seconds: number, reducedMotion: boolean) {
        const dt = Math.min(Math.max(seconds, 0), 0.05);
        if (this.greeting > 0) {
            this.greeting -= reducedMotion ? 1 : dt;
            if (!reducedMotion) {
                if (this.down && this.settle(0, dt, 2.2)) this.play('Idle_2');
                this.animate(dt);
            }
            if (this.greeting <= 0) {
                this.greeting = 0;
                this.lying = this.asleep = false;
                this.down = 0;
                this.play('Idle_2');
                return true;
            }
            return false;
        }
        if (reducedMotion) return false;
        this.elapsed += dt;
        if (this.cheer > 0) {
            this.cheer -= dt;
            this.animate(dt);
            if (this.cheer <= 0) {
                this.cheer = 0;
                this.play('Idle_2');
            }
            return false;
        }
        if (this.watching && !this.lying && !this.bedtime) {
            this.turn(angleTo(this.group.position, this.watching), dt, 3);
            this.play('Idle_2');
            this.animate(dt);
            return false;
        }
        if (!this.nav) {
            this.loop(dt);
            this.animate(dt);
            return false;
        }
        if (!this.step) {
            if (!this.queue.length) {
                if (this.bedtime) {
                    if (!this.lying) this.goToBed(Infinity);
                    else
                        this.queue.push({
                            kind: 'lie',
                            seconds: Infinity,
                            sleep: true,
                        });
                } else this.decide();
            }
            this.step = this.queue.shift() ?? null;
            this.stepTime = 0;
        }
        if (this.step && this.run(this.step, dt)) {
            this.step = null;
            this.stepTime = 0;
        }
        this.animate(dt);
        return false;
    }

    /** Fallback without a floor plan: the old small loop by the desk. */
    loop(dt: number) {
        const step = this.elapsed % 26;
        const walking = step >= 8 && step < 22;
        this.play(walking ? 'Walk' : step >= 22 ? 'Idle_2_HeadLow' : 'Idle_2');
        if (!walking) return;
        this.phase += (dt * Math.PI * 2) / 14;
        this.group.position.set(
            -2600 + Math.sin(this.phase) * 1400,
            this.floor,
            3500 + DESK_Z + Math.cos(this.phase) * 700,
        );
        const heading = Math.atan2(
            Math.cos(this.phase) * 1400,
            -Math.sin(this.phase) * 700,
        );
        this.turn(heading, dt, 8);
    }

    /** Clips, then the extras layered on top: height, tail wag, ears. */
    animate(dt: number) {
        // Undo last frame's extras: bones a clip does not animate would
        // otherwise keep turning.
        this.tail.forEach((bone, i) =>
            bone.rotateY(-Math.sin(this.wag - i * 0.5) * this.extra.tail),
        );
        this.ears.forEach((ear) => ear.rotateX(this.extra.ears));
        this.mixer.update(dt);
        if (this.nav) {
            // Step up onto rugs and his bed, down onto the boards.
            const target = this.nav.heightAt(
                this.group.position.x,
                this.group.position.z,
            );
            this.y += (target - this.y) * Math.min(1, dt * 10);
            this.group.position.y = this.y;
        }
        // A blink every few seconds; shut while he sleeps.
        const blink = this.blinks % 4.3 < 0.16 || this.blinks % 11.7 < 0.16;
        this.blinks += dt;
        this.lids.value +=
            ((this.asleep || blink ? 1 : 0) - this.lids.value) *
            Math.min(1, dt * (this.asleep ? 3 : 25));
        this.petting = Math.max(0, this.petting - dt);
        // Happy tail: a quick wag while petted, a lazy one when moving.
        const happy = this.petting > 0 ? (this.lying ? 0.45 : 1) : 0;
        const moving = this.current === this.actions.Walk ? 0.25 : 0;
        const amount = Math.max(happy, moving);
        this.wag += dt * (this.petting > 0 ? 15 : 7);
        this.extra.tail = 0.22 * amount;
        this.tail.forEach((bone, i) =>
            bone.rotateY(Math.sin(this.wag - i * 0.5) * this.extra.tail),
        );
        // Ears back while petted.
        this.extra.ears = 0.5 * happy;
        this.ears.forEach((ear) => ear.rotateX(-this.extra.ears));
        this.paws?.update(this.nav);
    }
}
