import * as THREE from 'three';
import Application from '../Application';
import type { Action, Target } from './Interactables';
import { occluded } from '../Utils/Occlusion';

/** No more than this many at once: the room is what is being looked at. */
const MOST = 3;
/** How often one of them is asked whether something stands before it (ms). */
const BEAT = 120;
/** Clear space round each (px). */
const ROOM = 14;

type Sign = Target & {
    element: HTMLElement;
    /** Over the thing's top, from where it stands. */
    over: THREE.Vector3;
    /** How far the thing itself reaches: it does not hide its own sign. */
    reach: number;
    text: string;
    width: number;
    x: number;
    y: number;
    /** Where it was at the last beat: nothing new comes up in a fast turn. */
    lastX: number;
    seen: boolean;
    hidden: boolean;
    shown: boolean;
};

/**
 * A phone has no mouse to find things with: a few words over what is in
 * sight say what a tap there does.
 */
export default class Signs {
    app = new Application();
    signs: Sign[] = [];
    root = document.createElement('div');
    on = false;
    private beat = -1;
    private turn = 0;

    constructor(targets: Target[]) {
        this.root.id = 'signs';
        // For a screen reader the same are buttons (InterfaceUI.tsx).
        this.root.setAttribute('aria-hidden', 'true');
        document.body.append(this.root);
        const box = new THREE.Box3();
        const size = new THREE.Vector3();
        const at = new THREE.Vector3();
        for (const target of targets) {
            const { sign, signOver } = target.action(target.object);
            if (!sign) continue;
            box.setFromObject(target.object);
            box.getSize(size);
            box.getCenter(at);
            // Over small things; on the face of what is taller than a chair.
            if (size.y < 2600) at.y = box.max.y + 120;
            const place = target.object.getWorldPosition(new THREE.Vector3());
            if (signOver) at.set(place.x, place.y + signOver, place.z);
            const element = document.createElement('span');
            this.root.append(element);
            this.signs.push({
                ...target,
                element,
                over: at.clone().sub(place),
                reach: Math.min(1500, size.length() / 2),
                text: '',
                width: 0,
                x: 0,
                y: 0,
                lastX: 0,
                seen: false,
                hidden: true,
                shown: false,
            });
        }
    }

    /** Whether the thing's own sign is up: it has said what a tap does. */
    shows(object: THREE.Object3D) {
        return this.signs.some((s) => s.shown && s.object === object);
    }

    /** What the sign under a finger does. */
    at(x: number, y: number): Action | null {
        const sign = this.signs.find(
            (s) =>
                s.shown &&
                Math.abs(x - s.x) < s.width / 2 + 6 &&
                y > s.y - 40 &&
                y < s.y + 10,
        );
        if (!sign) return null;
        const action = sign.action(sign.object);
        return {
            label: action.label,
            run: action.signRun ?? action.run,
            instant: true,
        };
    }

    update() {
        const { camera, renderer, time, scene, world } = this.app;
        const on = this.on && !renderer.covered && !world.finale?.playing;
        this.root.hidden = !on;
        if (!on) return;
        const point = new THREE.Vector3();
        const eye = camera.instance.position;
        for (const s of this.signs) {
            s.object.getWorldPosition(point).add(s.over);
            point.project(camera.instance);
            s.x = ((point.x + 1) / 2) * innerWidth;
            s.y = ((1 - point.y) / 2) * innerHeight;
            s.seen =
                point.z < 1 &&
                s.x > s.width / 2 + 10 &&
                s.x < innerWidth - s.width / 2 - 10 &&
                s.y > 96 &&
                s.y < innerHeight - 70;
            s.element.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
        }
        const beat = Math.floor(time.elapsed / BEAT);
        if (beat === this.beat) return;
        this.beat = beat;
        for (const s of this.signs) {
            const text = s.action(s.object).sign ?? '';
            if (text !== s.text) {
                s.text = text;
                if (text) {
                    s.element.textContent = text;
                    s.width = s.element.offsetWidth;
                }
            }
        }
        const inView = this.signs.filter((s) => s.seen && s.text);
        // One look through the room a beat, each in its turn.
        const next = inView[this.turn++ % inView.length];
        if (next) {
            next.object.getWorldPosition(point).add(next.over);
            const away = eye.clone().sub(point);
            point.addScaledVector(
                away.normalize(),
                Math.min(next.reach, eye.distanceTo(point) / 2),
            );
            next.hidden = occluded(scene, camera.instance, point, next.object);
        }
        const far = (s: Sign) =>
            Math.hypot(s.x - innerWidth / 2, s.y - innerHeight / 2);
        const up: Sign[] = [];
        for (const s of inView
            .filter(
                (s) => !s.hidden && (s.shown || Math.abs(s.x - s.lastX) < 24),
            )
            // Those that are up stay up; then the nearest to the middle.
            .sort((a, b) => +b.shown - +a.shown || far(a) - far(b)))
            if (
                up.length < MOST &&
                up.every(
                    (o) =>
                        o.text !== s.text &&
                        (Math.abs(o.x - s.x) > (o.width + s.width) / 2 + ROOM ||
                            Math.abs(o.y - s.y) > 30 + ROOM),
                )
            )
                up.push(s);
        for (const s of this.signs) {
            s.lastX = s.x;
            s.shown = up.includes(s);
            s.element.toggleAttribute('data-on', s.shown);
        }
    }
}
