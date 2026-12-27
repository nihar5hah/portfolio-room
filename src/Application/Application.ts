import * as THREE from 'three';

import Debug from './Utils/Debug';
import Sizes from './Utils/Sizes';
import Time from './Utils/Time';
import Camera from './Camera/Camera';
import Renderer from './Renderer';
import Mouse from './Utils/Mouse';

//@ts-ignore
import World from './World/World';
import Resources from './Utils/Resources';

import sources from './sources';

import Loading from './Utils/Loading';
import Quality from './Utils/Quality';

import UI from './UI';
import UIEventBus from './UI/EventBus';

/** Debug tools: dev builds and `DEBUG_TOOLS=1 npm run build` only (webpack). */
declare const __DEBUG_TOOLS__: boolean | undefined;

let instance: Application | null = null;

export default class Application {
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    debug: Debug;
    sizes: Sizes;
    time: Time;
    scene: THREE.Scene;
    cssScene: THREE.Scene;
    overlayScene: THREE.Scene;
    resources: Resources;
    camera: Camera;
    renderer: Renderer;
    world: World;
    mouse: Mouse;
    loading: Loading;
    ui: UI;
    stats: { begin(): void; end(): void; dom: HTMLElement } | undefined;
    quality: Quality;

    constructor() {
        // Singleton
        if (instance) {
            return instance;
        }

        instance = this;

        // Setup
        this.debug = new Debug();
        // Before the renderer: the tier decides antialiasing and resolution.
        this.quality = new Quality();
        const showTier = () =>
            (document.documentElement.dataset.quality = this.quality.tier);
        showTier();
        this.quality.onChange(showTier);
        this.sizes = new Sizes(() => this.quality.pixelRatio);
        this.mouse = new Mouse();
        this.loading = new Loading();
        this.time = new Time();
        this.scene = new THREE.Scene();
        this.cssScene = new THREE.Scene();
        this.overlayScene = new THREE.Scene();
        this.camera = new Camera();
        this.renderer = new Renderer();
        // After the renderer: without WebGL it throws, and nothing downloads.
        this.resources = new Resources(sources);
        this.renderer.rehearse();
        this.camera.createControls();
        this.world = new World();

        this.ui = new UI();

        const urlParams = new URLSearchParams(window.location.search);
        // Compiled out of production (bundler/webpack.prod.js): no __app,
        // no FPS meter, no skipped entry screen for visitors.
        if (
            typeof __DEBUG_TOOLS__ !== 'undefined' &&
            __DEBUG_TOOLS__ &&
            urlParams.has('debug')
        ) {
            (window as any).__app = this;
            // `?debug&gold`: the first tap in the room finds every record
            // (browsers want a tap before there is sound). Not saved.
            if (urlParams.has('gold')) {
                const find = (short: number) => {
                    const hunt = this.world.interactables;
                    const albums = [...hunt.sleeveAlbums];
                    for (const album of albums.slice(short))
                        hunt.found.add(album);
                    hunt.publish();
                };
                UIEventBus.on('loadingScreenDone', () =>
                    setTimeout(() => {
                        find(1);
                        const tap = (event: MouseEvent) => {
                            if ((event.target as Element).closest('button, a'))
                                return;
                            window.removeEventListener('click', tap);
                            UIEventBus.dispatch('muteToggle', false);
                            find(0);
                        };
                        window.addEventListener('click', tap);
                    }, 1500),
                );
            }
            // Debug-only: loaded on demand, never in a visitor's bundle.
            void import(/* webpackChunkName: "debug" */ 'stats.js').then(
                ({ default: Stats }) => {
                    const stats = new Stats();
                    stats.showPanel(0);
                    document.body.appendChild(stats.dom);
                    this.stats = stats;
                },
            );
        }

        // Resize event
        this.sizes.on('resize', () => {
            this.resize();
        });

        // Time tick event
        this.time.on('tick', () => {
            this.update();
        });
        for (const type of ['touchstart', 'touchend', 'touchcancel'] as const)
            window.addEventListener(
                type,
                (event) =>
                    (this.touched = event.touches.length
                        ? Infinity
                        : event.timeStamp),
                { capture: true, passive: true },
            );
        // The governor judges frame times once the room is on screen and
        // the first shaders and textures have settled.
        UIEventBus.on('loadingScreenDone', () =>
            setTimeout(() => (this.measuring = true), 2000),
        );
    }

    /** Feeding frame times to the quality governor (after the intro). */
    measuring = false;

    /** When the last finger was lifted (page time, ms); Infinity: not yet. */
    touched = -Infinity;
    /** When the last frame was drawn (page time, ms). */
    drawn = -Infinity;
    /** Time (ms) in the refreshes skipped since then. */
    skipped = 0;

    /**
     * Phones and tablets at 120 Hz draw every second refresh, so they stay
     * cool. While a finger moves the room, and as it glides to a stop, they
     * draw them all. Screens up to 90 Hz never skip.
     */
    skips() {
        // The frame's own time: the clock's jitter would skip at 90 Hz.
        const now = Number(document.timeline?.currentTime ?? performance.now());
        const skip =
            this.quality.device.touch &&
            this.quality.tier !== 'high' &&
            now - this.touched > 1000 &&
            now - this.drawn < 10;
        if (!skip) this.drawn = now;
        return skip;
    }

    resize() {
        this.camera.resize();
        this.renderer.resize();
        // That cleared the canvas: don't skip the next refresh.
        this.drawn = -Infinity;
    }

    update() {
        if (this.skips()) {
            this.skipped += this.time.delta;
            return;
        }
        this.time.delta += this.skipped;
        this.skipped = 0;
        if (this.stats) this.stats.begin();
        this.camera.update();
        this.world.update();
        // Covered, behind the Mac's screen or without a GPU, the room draws
        // fewer frames or none: nothing to judge by. Before drawing: a new
        // resolution clears the canvas.
        if (
            this.measuring &&
            !document.hidden &&
            this.renderer.ready &&
            !this.renderer.lost &&
            !this.renderer.covered &&
            !this.world.finale?.playing &&
            !this.renderer.monitor
        )
            this.quality.frame(this.time.delta);
        this.renderer.update();
        if (this.stats) this.stats.end();
    }

    destroy() {
        this.sizes.off('resize');
        this.time.off('tick');

        // Traverse the whole scene
        this.scene.traverse((child) => {
            // Test if it's a mesh
            if (child instanceof THREE.Mesh) {
                child.geometry.dispose();

                // Loop through the material properties
                for (const key in child.material) {
                    const value = child.material[key];

                    // Test if there is a dispose function
                    if (value && typeof value.dispose === 'function') {
                        value.dispose();
                    }
                }
            }
        });

        this.renderer.instance.dispose();

        if (this.debug.active) this.debug.ui?.destroy();
    }
}
