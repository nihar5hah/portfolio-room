import * as THREE from 'three';
import Application from '../Application';
import bus from '../UI/EventBus';
import { initialTheme } from '../../../desktop/src/hooks/useTheme';
import wallpaper from '../../../desktop/src/assets/wallpaper-960.webp';
import wideWallpaper from '../../../desktop/src/assets/wallpaper-1920.webp';
import { LAPTOP_SCREEN } from './Computer';

/** When each part of the way in happens (seconds). */
export const BEATS = {
    /** The lid starts to lift... */
    lid: 0.2,
    /** ...the camera stands before it... */
    there: 1.65,
    /** ...having already started to go in... */
    dive: 0.95,
    /** ...and a window opens on the screen, and grows into the page. */
    window: 2.05,
    end: 2.6,
};
/** The way back out is known already: quicker. */
const BACK = 1.5;
/** A second tap this soon is still the first one (s). */
const TAP = 0.6;
/** Told to the page, which then comes up gently (desktop/src/index.tsx). */
export const ARRIVED_KEY = 'nihar-from-mac';

const ease = (t: number, from: number, to: number) =>
    THREE.MathUtils.smootherstep(t, from, to);

/** How far from the screen, and how much of the view is this shot's. */
export function shot(t: number, near: number, far: number) {
    return {
        // By ratio, not by length: the screen grows at an even pace.
        distance: far * (near / far) ** ease(t, BEATS.dive, BEATS.end),
        weight: ease(t, 0, BEATS.there),
    };
}

/** From how far a `width` × `height` picture just covers the whole view. */
export function covering(
    width: number,
    height: number,
    fov: number,
    aspect: number,
) {
    const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    return Math.min(height / 2 / half, width / 2 / (half * aspect));
}

/**
 * A phone's way into the Mac. The desktop runs on the Mac's own screen; a
 * phone opens the same pages full size, too small to be read on a desk. So
 * the camera goes there, the lid opens, and it dives into the screen until
 * that is all there is. A window grows out of it into the page's own first
 * sight, and only then is the page gone to. Back again, it all runs backwards.
 */
export default class IntoMac {
    app = new Application();
    /** Seconds into it. */
    t = 0;
    /** 1 on the way in, -1 on the way out, 0 not at all. */
    way = 0;
    url = '';
    gone = false;
    centre = new THREE.Vector3();
    out = new THREE.Vector3();
    size = new THREE.Vector2();
    window = document.createElement('div');
    screen: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

    constructor() {
        const material = new THREE.MeshBasicMaterial({
            color: 0x000000,
            map: new THREE.Texture(),
            toneMapped: false,
        });
        material.map!.encoding = THREE.sRGBEncoding;
        material.userData.linearColor = true;
        this.screen = new THREE.Mesh(
            new THREE.PlaneGeometry(LAPTOP_SCREEN.width, LAPTOP_SCREEN.height),
            material,
        );
        this.screen.name = 'MacBook screen on a phone';
        this.screen.visible = false;
        this.app.world.computerSetup.screenAnchor.add(this.screen);

        this.window.id = 'mac-window';
        this.window.setAttribute('aria-hidden', 'true');
        this.window.innerHTML = '<i></i><i></i><i></i>';
        document.body.append(this.window);

        bus.on('roomEntered', () => this.light());
        // Kept by the browser, and come back to.
        window.addEventListener('pageshow', (event) => {
            if (event.persisted && this.way) this.leave();
        });
    }

    /** The lid is up, or on its way (Computer.ts). */
    get lid() {
        return (
            (this.way > 0 && this.t > BEATS.lid) ||
            // Down again before the visitor is all the way back.
            (this.way < 0 && this.t > BEATS.dive + 0.4)
        );
    }

    /** The picture on the screen, before it is needed. */
    private light() {
        const { map } = this.screen.material;
        if (map!.image) return;
        const image = new Image();
        image.onload = () => {
            map!.image = image;
            map!.needsUpdate = true;
        };
        image.src = wallpaper;
    }

    /** True if it takes the visitor there; false if they should just go. */
    open(url: string) {
        const { app } = this;
        if (this.way === 1) return this.t < TAP;
        if (
            app.reducedMotion.matches ||
            !app.renderer.ready ||
            app.renderer.lost ||
            app.renderer.covered ||
            app.world.finale?.playing
        )
            return false;
        this.url = url;
        this.way = 1;
        this.light();
        this.measure();
        fetchAhead(url);
        // On its side the page has the wallpaper too, its own larger copy.
        if (innerWidth > 700) new Image().src = wideWallpaper;
        app.camera.orbitControls.autoRotate = false;
        bus.dispatch('intoMac', true);
        return true;
    }

    /** Where the screen will be with the lid up. */
    private measure() {
        const { hinge, screenAnchor } = this.app.world.computerSetup;
        const angle = hinge.rotation.x;
        hinge.rotation.x = 0;
        screenAnchor.updateWorldMatrix(true, false);
        const scale = new THREE.Vector3();
        const turn = new THREE.Quaternion();
        screenAnchor.matrixWorld.decompose(this.centre, turn, scale);
        this.out.set(0, 0, 1).applyQuaternion(turn);
        this.size.set(
            LAPTOP_SCREEN.width * scale.x,
            LAPTOP_SCREEN.height * scale.y,
        );
        hinge.rotation.x = angle;
        screenAnchor.updateWorldMatrix(true, false);
    }

    private leave() {
        this.gone = false;
        this.app.renderer.covered = false;
        this.way = -1;
        this.t = Math.min(this.t, BEATS.end);
    }

    update(dt: number) {
        if (!this.way) return;
        const { camera, renderer, world } = this.app;
        // A page come back to has been away for a while.
        this.t += Math.min(dt, 0.05) * (this.way > 0 ? 1 : -BACK);
        const { openness } = world.computerSetup;
        this.screen.visible = openness > 0.02;
        this.screen.material.color.setScalar(ease(openness, 0.25, 0.85));
        // On its side a phone has the whole desktop, wallpaper and all.
        const opens = this.t > BEATS.window && innerWidth <= 700;
        if (opens !== 'open' in this.window.dataset) {
            this.window.style.background =
                initialTheme() === 'dark' ? '#0f0c0a' : '#fff';
            this.window.toggleAttribute('data-open', opens);
        }
        if (this.way < 0 && this.t <= 0) {
            this.t = this.way = 0;
            camera.film = null;
            // The lid is still coming down: until then the screen is there.
            this.screen.visible = false;
            bus.dispatch('intoMac', false);
            return;
        }
        const { fov, aspect } = camera.instance;
        const near = 0.97 * covering(this.size.x, this.size.y, fov, aspect);
        const far = Math.max(
            2.2 * near,
            // All of the Mac, with some desk about it.
            (1.75 *
                covering(this.size.x, this.size.y, fov, aspect) *
                this.size.x) /
                Math.min(this.size.x, this.size.y * aspect),
        );
        const { distance, weight } = shot(this.t, near, far);
        camera.film = {
            position: this.out
                .clone()
                .multiplyScalar(distance)
                .add(this.centre),
            target: this.centre,
            weight,
        };
        if (this.way > 0 && this.t >= BEATS.end && !this.gone) {
            this.gone = true;
            try {
                sessionStorage.setItem(ARRIVED_KEY, '1');
            } catch {
                // Storage blocked: the page is simply there.
            }
            // The phone's to load the page with.
            renderer.covered = 'full';
            location.assign(this.url);
        }
    }
}

/** The page and what it needs, while the camera is on its way there. */
function fetchAhead(url: string) {
    fetch(url.replace(/[?#].*/, ''))
        .then((page) => page.text())
        .then((html) => {
            for (const [, file] of html.matchAll(
                /(?:src|href)="?(\/[^"\s>]+\.(?:js|css|webp))/g,
            ))
                fetch(file).catch(() => undefined);
        })
        .catch(() => undefined);
}
