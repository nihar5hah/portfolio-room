import * as THREE from 'three';
import { CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import Application from './Application';
import Sizes from './Utils/Sizes';
import Camera from './Camera/Camera';
import UIEventBus from './UI/EventBus';
import Time from './Utils/Time';
import { rehearse } from './Utils/Rehearsal';
import type { QualitySettings } from './Utils/Quality';

/**
 * How a camera would see the room: AgX (Troy Sobotka's, in Benjamin
 * Wrensch's short form, with a touch more contrast and colour). Bright
 * things lose their colour gently instead of turning into neon, which is
 * what made lamp light on wood look orange.
 */
THREE.ShaderChunk.tonemapping_pars_fragment =
    THREE.ShaderChunk.tonemapping_pars_fragment.replace(
        'vec3 CustomToneMapping( vec3 color ) { return color; }',
        /* glsl */ `
        vec3 CustomToneMapping(vec3 color) {
            const mat3 toLog = mat3(
                0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                0.0784335999999992, 0.878468636469772, 0.0784336,
                0.0792237451477643, 0.0791661274605434, 0.879142973793104);
            const mat3 fromLog = mat3(
                1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
            vec3 x = toLog * max(color * toneMappingExposure, vec3(1e-10));
            x = clamp((log2(x) + 12.47393) / 16.5, 0.0, 1.0);
            vec3 x2 = x * x;
            vec3 x4 = x2 * x2;
            x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x
                + 0.4298 * x2 + 0.1191 * x - 0.00232;
            x = pow(max(x, vec3(0.0)), vec3(1.10));
            float grey = dot(x, vec3(0.2126, 0.7152, 0.0722));
            x = fromLog * (grey + 1.10 * (x - grey));
            return pow(clamp(x, 0.0, 1.0), vec3(2.2));
        }`,
    );

/** Debug tools: dev builds and `DEBUG_TOOLS=1 npm run build` only (webpack). */
declare const __DEBUG_TOOLS__: boolean | undefined;

/**
 * The room's WebGL renderer and the CSS3D layer the Mac's screen lives on.
 * Performance-critical choices (see docs/PERFORMANCE.md):
 *
 * - Antialiasing, resolution and shadows follow the quality tier
 *   (Utils/Quality.ts), and the resolution follows the frame-time governor.
 * - The shadow map is redrawn only when something under the key light
 *   moves (Begu, the ball, the blind), at most every few frames.
 * - Seated at the Mac, the room behind the screen is drawn at a quarter of
 *   the frame rate: the desktop in the screen gets the GPU.
 */
export default class Renderer {
    application: Application;
    sizes: Sizes;
    scene: THREE.Scene;
    cssScene: THREE.Scene;
    time: Time;
    camera: Camera;
    instance: THREE.WebGLRenderer;
    cssInstance: CSS3DRenderer;

    constructor() {
        this.application = new Application();
        this.time = this.application.time;
        this.sizes = this.application.sizes;
        this.scene = this.application.scene;
        this.cssScene = this.application.cssScene;
        this.camera = this.application.camera;

        this.setInstance();
    }

    setInstance() {
        const quality = this.application.quality;
        const settings = quality.settings;
        this.instance = new THREE.WebGLRenderer({
            antialias: settings.antialias,
            alpha: true,
            powerPreference: 'high-performance',
        });
        // Settings
        this.instance.outputEncoding = THREE.sRGBEncoding;
        this.instance.shadowMap.enabled = settings.shadowMapSize > 0;
        this.instance.shadowMap.type = THREE.PCFShadowMap;
        // Shadow maps are re-rendered on our own cadence (see update()), not
        // on every render() call.
        this.instance.shadowMap.autoUpdate = false;
        this.instance.shadowMap.needsUpdate = true;
        this.instance.toneMapping = THREE.CustomToneMapping;
        this.instance.toneMappingExposure = 0.85;
        this.instance.setSize(this.sizes.width, this.sizes.height);
        this.instance.setPixelRatio(this.sizes.pixelRatio);
        this.instance.setClearColor(0x000000, 0.0);

        // Reading a shader's log back stalls the driver: only when debugging.
        this.instance.debug.checkShaderErrors =
            typeof __DEBUG_TOOLS__ !== 'undefined' && !!__DEBUG_TOOLS__;

        // Style
        this.instance.domElement.style.position = 'absolute';
        this.instance.domElement.style.zIndex = '1px';
        this.instance.domElement.style.top = '0px';

        document.querySelector('#webgl')?.appendChild(this.instance.domElement);

        this.cssInstance = new CSS3DRenderer();
        this.cssInstance.setSize(this.sizes.width, this.sizes.height);
        this.cssInstance.domElement.style.position = 'absolute';
        this.cssInstance.domElement.style.top = '0px';

        document
            .querySelector('#css')
            ?.appendChild(this.cssInstance.domElement);

        quality.onChange((next) => this.applyQuality(next));

        // Dim the room (not the CSS3D screen) while the visitor is on the Mac.
        // The room's own level (time of day, Good Night) is set by the
        // Environment's lighting.
        UIEventBus.on('enterMonitor', () => {
            this.monitor = true;
            this.targetExposure = 0.5 * this.roomExposure;
        });
        UIEventBus.on('leftMonitor', () => {
            this.monitor = false;
            this.targetExposure = this.roomExposure;
        });
        // The PS5 game hides the room completely, the TV view nearly so.
        UIEventBus.on(
            'roomCovered',
            (how: 'full' | 'most' | false) => (this.covered = how),
        );
        // The GPU dropped the context (memory pressure on phones): stop
        // drawing until it is back, then redraw the shadows.
        const canvas = this.instance.domElement;
        canvas.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            this.lost = true;
            this.losses++;
        });
        canvas.addEventListener('webglcontextrestored', () => {
            this.lost = false;
            this.shadowFrames = 3;
            const environment = this.application.world?.environment;
            environment?.baked?.restore();
            if (environment) environment.lightingKey = '';
            // Every shader again, side by side. While loading, that is what
            // `warmUp` does by itself.
            if (this.ready) {
                this.ready = false;
                // In the dark: nobody should see it come back in pieces.
                canvas.style.filter = 'brightness(0)';
                void this.warmUp().finally(() => (canvas.style.filter = ''));
            }
        });
    }

    /** A new tier or resolution from the quality governor. */
    applyQuality(settings: QualitySettings) {
        const ratio = this.application.quality.pixelRatio;
        this.sizes.pixelRatio = ratio;
        if (Math.abs(this.instance.getPixelRatio() - ratio) > 0.001) {
            this.instance.setPixelRatio(ratio);
            // That cleared the canvas: draw the very next frame.
            this.frame = 0;
        }
        this.application.world?.applyQuality?.(settings);
        this.shadowFrames = 2;
    }

    /**
     * Do the first-sight work while the loading screen is up, not when the
     * visitor first turns towards something. three.js only prepares what is
     * in view, so turning to the lounge compiled shaders, uploaded textures
     * and (on Macs and iPhones, where WebGL runs on Metal) built GPU
     * pipelines mid-visit: a 456 ms freeze on an M4, far longer on a phone.
     * Compiling alone does not cover Metal's pipelines, which are built at
     * the first real draw, so draw everything once, off-screen parts and
     * the shadow pass included (the picture is the same, off-screen parts
     * are just clipped). `ready`, and `roomReady` for the loading screen,
     * follow once the GPU is through with it.
     */
    async warmUp() {
        try {
            await this.rehearsal;
            // Its draws went past three.js.
            this.instance.resetState();
            do {
                while (this.lost) await pause(100);
                this.attempt = this.losses;
                const { environment, computerSetup } = this.application.world;
                computerSetup?.showInside();
                // The light comes first: what the room reflects is part of
                // how its materials are built.
                await Promise.all([
                    this.buildPrograms(() => environment.prepare()),
                    this.uploadTextures(environment.baked?.pictures ?? []),
                ]);
                // Without traced light, shiny things reflect a photo studio.
                if (!environment.baked) environment.studio();
                environment.lighting();
                await pause(0);
                await Promise.all([
                    this.buildPrograms(() => {
                        try {
                            this.instance.compile(
                                this.scene,
                                this.camera.instance,
                            );
                        } catch {
                            // A material the driver rejects shows its error
                            // when drawn.
                        }
                    }),
                    this.uploadTextures(texturesIn(this.scene)),
                ]);
                await this.drawAll();
                // The GPU dropped everything meanwhile: once more.
            } while (this.broken);
        } catch (error) {
            console.error(error);
            UIEventBus.dispatch('resourceError', {});
            return;
        }
        this.ready = true;
        UIEventBus.dispatch('roomReady', {});
    }

    private rehearsal: Promise<void> | undefined;

    /**
     * Start on the shaders at once, before there is a room to draw
     * (Utils/Rehearsal.ts). Only the two ways most visitors see it are
     * recorded.
     */
    rehearse() {
        const { tier, device } = this.application.quality;
        const shape =
            tier === 'medium' && device.touch
                ? 'phone'
                : tier === 'high' && !device.touch
                  ? 'high'
                  : null;
        if (!shape) return;
        this.rehearsal = rehearse(
            this.instance.getContext() as WebGL2RenderingContext,
            `/room/shaders-${shape}.json`,
            (done) => until(done, 8),
        ).catch(() => undefined);
    }

    /** Resolves when the GPU has done everything asked of it so far. */
    private async settled() {
        const gl = this.instance.getContext() as WebGL2RenderingContext;
        const fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (fence)
            await until(
                () =>
                    this.broken ||
                    gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED,
                4,
            );
    }

    /**
     * Every thing in the room once, a few shaders at a time, on the screen
     * and in the mirror (its picture needs pipelines of its own). All at
     * once, Safari holds the page until the last is built: 4.5 s.
     */
    private async drawAll() {
        const renderer = this.instance;
        const LAYER = 31;
        const camera = this.camera.instance.clone();
        camera.layers.set(LAYER);
        const byShader = new Map<unknown, THREE.Object3D[]>();
        this.scene.traverse((object) => {
            // Lights count towards every shader.
            if ((object as THREE.Light).isLight) object.layers.enable(LAYER);
            const { material } = object as THREE.Mesh;
            // What a batch draws for it is never drawn itself.
            if (!material || !(object.layers.mask & 1)) return;
            const { currentProgram } = renderer.properties.get(
                [material].flat()[0],
            );
            const group = byShader.get(currentProgram);
            if (group) group.push(object);
            else byShader.set(currentProgram, [object]);
        });
        const { reflector } = this.application.world.environment;
        const groups = [...byShader.values()];
        // One shader to begin with; more at a time where they come easily.
        let size = this.rehearsal ? 8 : 1;
        while (groups.length && !this.broken) {
            const start = performance.now();
            const batch = groups.splice(0, size).flat();
            const culled = batch.filter((object) => object.frustumCulled);
            for (const object of batch) object.layers.enable(LAYER);
            for (const object of culled) object.frustumCulled = false;
            try {
                renderer.render(this.scene, camera);
                reflector?.picture(this.scene, camera);
            } finally {
                for (const object of batch) object.layers.disable(LAYER);
                for (const object of culled) object.frustumCulled = true;
            }
            await this.settled();
            const took = performance.now() - start;
            if (took < 60) size *= 2;
            else if (took > 150) size = 1;
        }
        // And once as the visitor will see it, with the shadows.
        renderer.shadowMap.needsUpdate = !!renderer.shadowMap.enabled;
        renderer.render(this.scene, this.camera.instance);
        await this.settled();
    }

    /**
     * Have the driver build every shader side by side while the loading
     * screen keeps moving. three.js asks a program for its uniforms as soon
     * as it is linked, and the answer waits until it is built: 80 programs,
     * one after another, froze a first visit for 7 s on an M4. Told for now
     * that there are none, it asks for the next program instead; the real
     * uniforms are filled in once all are done.
     */
    private async buildPrograms(compile: () => void) {
        const renderer = this.instance;
        const gl = renderer.getContext();
        const parallel = gl.getExtension('KHR_parallel_shader_compile');
        const ask = gl.getProgramParameter;
        const { properties } = renderer;
        const { get } = properties;
        const seen = new Set<unknown>();
        properties.get = (thing: unknown) => {
            seen.add(thing);
            return get(thing);
        };
        gl.getProgramParameter = (program, what) =>
            what === gl.ACTIVE_UNIFORMS ? 0 : ask.call(gl, program, what);
        try {
            compile();
        } finally {
            gl.getProgramParameter = ask;
            properties.get = get;
        }
        const programs = renderer.info.programs ?? [];
        if (parallel)
            await until(
                () =>
                    this.broken ||
                    programs.every(({ program }) =>
                        gl.getProgramParameter(
                            program,
                            parallel.COMPLETION_STATUS_KHR,
                        ),
                    ),
            );
        // three.js keeps this class to itself.
        type Uniforms = { seq: unknown[] };
        type UniformsClass = {
            new (gl: WebGLRenderingContext, program: WebGLProgram): Uniforms;
            seqWithValue(seq: unknown[], values: unknown): unknown[];
        };
        const classOf = (uniforms: Uniforms) =>
            uniforms.constructor as unknown as UniformsClass;
        for (const program of programs) {
            const uniforms = program.getUniforms() as unknown as Uniforms;
            // Firefox cannot say when one is done: wait for each in turn,
            // and let the page breathe in between.
            if (!parallel) await pause(0);
            // These went with the GPU that made them; `warmUp` starts over.
            if (this.broken) return;
            if (!uniforms.seq.length)
                Object.assign(
                    uniforms,
                    new (classOf(uniforms))(gl, program.program),
                );
            // Asked at the first draw instead, each would wait for all that
            // was drawn before it: 5 s in Safari.
            program.getAttributes();
        }
        for (const material of seen) {
            const own = get(material);
            const uniforms: Uniforms | undefined =
                own.currentProgram?.getUniforms();
            if (uniforms)
                own.uniformsList = classOf(uniforms).seqWithValue(
                    uniforms.seq,
                    own.uniforms,
                );
        }
    }

    /** A few milliseconds' worth at a time. */
    private async uploadTextures(textures: THREE.Texture[]) {
        let start = performance.now();
        for (const texture of textures) {
            if (this.broken) return;
            this.instance.initTexture(texture);
            if (performance.now() - start < 8) continue;
            await pause(0);
            start = performance.now();
        }
    }

    /** The room has been drawn once: every shader is built. */
    ready = false;

    monitor = false;
    lost = false;
    losses = 0;
    /** How many losses there had been when `warmUp` last started. */
    private attempt = 0;
    /** What it has built since is gone. */
    private get broken() {
        return this.lost || this.losses !== this.attempt;
    }
    covered: 'full' | 'most' | false = false;
    roomExposure = 0.85;
    targetExposure = 0.85;
    /** Frames that must redraw the shadow map (start-up, changes). */
    shadowFrames = 3;

    resize() {
        this.instance.setSize(this.sizes.width, this.sizes.height);
        this.instance.setPixelRatio(this.sizes.pixelRatio);
        // Seated or covered too, when only every fourth frame is drawn.
        this.frame = 0;

        this.cssInstance.setSize(this.sizes.width, this.sizes.height);
    }

    frame = 0;

    /** Whether this frame should redraw the shadow map. */
    shadowTick() {
        const settings = this.application.quality.settings;
        if (!settings.shadowMapSize) return false;
        if (this.shadowFrames > 0) {
            this.shadowFrames--;
            return true;
        }
        const world = this.application.world;
        // The blind, the gold record going up: on every tier.
        if (world?.shadowsChanged?.(false)) return true;
        if (
            world?.environment?.baked ||
            !settings.shadowInterval ||
            this.frame % settings.shadowInterval
        )
            return false;
        // Begu and the ball, on tiers where they cast real shadows.
        return !!world?.shadowsChanged?.(true);
    }

    update() {
        const frame = this.frame++;
        if (!this.ready || this.lost || this.covered === 'full') return;
        const camera = this.application.camera;
        camera.instance.updateProjectionMatrix();
        this.instance.toneMappingExposure +=
            (this.targetExposure - this.instance.toneMappingExposure) * 0.06;
        // At the Mac (and settled there) the room is a dim frame around the
        // screen: a quarter of the frame rate is plenty.
        const seated =
            this.monitor &&
            camera.currentKeyframe === 'monitor' &&
            !camera.targetKeyframe &&
            Math.abs(this.targetExposure - this.instance.toneMappingExposure) <
                0.01;
        if ((!seated && !this.covered) || frame % 4 === 0) {
            this.instance.shadowMap.needsUpdate = this.shadowTick();
            camera.instance.updateMatrixWorld();
            // Once for both pictures.
            this.scene.updateMatrixWorld();
            this.scene.autoUpdate = false;
            // Before the room, not in the middle of it: changing pictures
            // halfway makes a phone put the first one down and pick it up.
            this.application.world?.environment?.reflector?.draw(
                this.scene,
                camera.instance,
            );
            this.instance.render(this.scene, camera.instance);
            const finale = this.application.world?.finale;
            if (finale?.playing) finale.draw(this.instance, camera.instance);
            this.scene.autoUpdate = true;
        }
        // The CSS3D screen only shows while the lid is open. It is rendered
        // once up front regardless: that puts the screen's element (and its
        // iframe, so a preload can start) into the page.
        const lid = this.application.world?.computerSetup?.openness ?? 1;
        if (lid > 0.08 || !this.cssPrimed) {
            this.cssInstance.render(this.cssScene, camera.instance);
            if (this.application.world?.monitorScreen) this.cssPrimed = true;
        }
    }
    cssPrimed = false;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait without blocking; not every driver keeps its promise, so not forever. */
async function until(done: () => boolean, every = 30) {
    const start = performance.now();
    while (!done() && performance.now() - start < 20000) await pause(every);
}

/**
 * Every texture a material in the scene uses that has image data ready to
 * upload (lazy album art is still a placeholder until it arrives).
 */
export function texturesIn(scene: THREE.Object3D) {
    const found = new Set<THREE.Texture>();
    scene.traverse((object) => {
        const material = (object as THREE.Mesh).material;
        if (!material) return;
        for (const m of Array.isArray(material) ? material : [material]) {
            // A shader of our own keeps its pictures in its uniforms.
            const { uniforms = {} } = m as THREE.ShaderMaterial;
            const own = Object.values(uniforms).map(({ value }) => value);
            for (const value of [...Object.values(m), ...own])
                if (
                    value instanceof THREE.Texture &&
                    value.version > 0 &&
                    (value.image as { width?: number } | undefined)?.width
                )
                    found.add(value);
        }
    });
    return [...found];
}
