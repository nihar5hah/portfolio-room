import * as THREE from 'three';
import Application from '../Application';
import bus from '../UI/EventBus';
import type RecordsReward from './Reward';

/** When each part begins (seconds). The sound is cut to these (scripts/make-finale.py). */
export const BEATS = {
    lines: 0.7,
    record: 3.5,
    reveal: 5.6,
    back: 7,
    room: 8.2,
    bear: 10.1,
    shades: 12.5,
    home: 14.1,
    end: 15.7,
};
const WORDS: [number, number, string, string][] = [
    [0.9, 3.5, 'All eleven.', 'Every record in the room.'],
    [6.2, 8.9, 'That’s gold.', 'It hangs above the leather chair now.'],
    [12.5, 14.5, 'You have company.', 'He’s on the window bench. Say hello.'],
];
/** What is drawn as lines: a layer of its own (Renderer.ts uses 31). */
const LAYER = 30;
/** Farther than any corner of the room from any other. */
const ACROSS = 47000;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
/** 0 to 1 between two moments, eased. */
const between = (t: number, from: number, to: number) =>
    smooth((t - from) / (to - from));

/** Which way each surface faces, facet by facet; how far off is the depth. */
const FACES = {
    vertexShader: /* glsl */ `
        #include <common>
        #include <skinning_pars_vertex>
        varying vec3 vAt;
        void main() {
            #include <begin_vertex>
            #include <skinbase_vertex>
            #include <skinning_vertex>
            vec4 at = modelMatrix * vec4(transformed, 1.0);
            vAt = at.xyz;
            gl_Position = projectionMatrix * viewMatrix * at;
        }`,
    fragmentShader: /* glsl */ `
        varying vec3 vAt;
        void main() {
            gl_FragColor = vec4(normalize(cross(dFdx(vAt), dFdy(vAt))) * 0.5 + 0.5, 1.0);
        }`,
};
const SCREEN = /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PLACE = /* glsl */ `
    uniform sampler2D faces, depths;
    uniform mat4 unproject;
    uniform vec2 pixel;
    varying vec2 vUv;
    vec3 place(vec2 uv) {
        vec4 at = unproject * vec4(vec3(uv, texture2D(depths, uv).x) * 2.0 - 1.0, 1.0);
        return at.xyz / at.w;
    }`;
/** The room as glowing lines: where facets meet, and a grid over them. */
const LINES = /* glsl */ `
    ${PLACE}
    uniform vec3 eye, from;
    uniform float reach;
    vec3 facing(vec2 uv) { return texture2D(faces, uv).xyz * 2.0 - 1.0; }
    float ruled(vec2 at, float step) {
        vec2 wide = fwidth(at / step) * 1.1;
        vec2 to = abs(fract(at / step - 0.5) - 0.5);
        vec2 line = (1.0 - smoothstep(vec2(0.0), wide, to)) * (1.0 - smoothstep(0.08, 0.3, wide));
        return max(line.x, line.y);
    }
    void main() {
        vec4 here = texture2D(faces, vUv);
        vec3 at = place(vUv), n = facing(vUv);
        float away = distance(at, eye), edge = 0.0;
        for (int i = 0; i < 4; i++) {
            vec2 to = vUv + pixel * (i == 0 ? vec2(1, 0) : i == 1 ? vec2(0, 1) : i == 2 ? vec2(-1, 0) : vec2(0, -1));
            vec3 next = place(to);
            edge += smoothstep(0.015, 0.22, 1.0 - dot(n, facing(to)));
            edge += smoothstep(0.0025, 0.012, abs(dot(n, next - at)) / away);
        }
        vec3 flat_ = abs(n);
        vec2 on = flat_.y > 0.6 ? at.xz : flat_.x > flat_.z ? at.zy : at.xy;
        float grid = here.a * max(ruled(on, 1650.0) * 0.5, ruled(on, 330.0) * 0.13);
        float line = max(min(1.0, edge * 0.45), grid) * mix(1.0, 0.45, smoothstep(9000.0, 32000.0, away));
        // White-hot where the wave has just been, then gold.
        float since = reach - distance(at, from);
        float hot = exp(-max(since, 0.0) / 2600.0);
        vec3 gold = mix(vec3(1.0, 0.62, 0.2), vec3(1.0, 0.93, 0.78), hot);
        float front = exp(-abs(since) / 260.0) * here.a;
        gl_FragColor = vec4(gold * (line * (0.75 + hot) + front * 0.55), 1.0);
    }`;
/** The room, out of focus; the lines, once they have come; the room again. */
const WHOLE = /* glsl */ `
    ${PLACE}
    uniform sampler2D room, lines;
    uniform vec3 from, gold;
    uniform float reach, back, blur, flash, tall;
    vec3 soft(vec2 uv, float radius) {
        if (radius < 0.0006) return texture2D(room, uv).rgb;
        float lod = max(0.0, log2(radius * tall * 0.42));
        vec3 sum = vec3(0.0);
        float all = 0.0;
        for (int i = 0; i < 20; i++) {
            float r = sqrt((float(i) + 0.5) / 20.0), a = float(i) * 2.39996;
            float w = exp(-r * r * 2.0);
            vec2 to = uv + vec2(cos(a) * pixel.x / pixel.y, sin(a)) * r * radius;
            sum += textureLod(room, to, lod).rgb * w;
            all += w;
        }
        return sum / all;
    }
    void main() {
        vec3 at = place(vUv);
        float drawn = smoothstep(-160.0, 160.0, reach - distance(at, from));
        float since = back - distance(at, gold);
        float real = smoothstep(-160.0, 160.0, since);
        // Only where it shows: twenty looks at the picture.
        vec3 was = drawn < 1.0 && real < 1.0
            ? soft(vUv, blur) * (1.0 - 0.35 * min(1.0, blur * 40.0)) : vec3(0.0);
        vec3 glow = texture2D(lines, vUv).rgb + textureLod(lines, vUv, 2.0).rgb * 0.55
            + textureLod(lines, vUv, 4.0).rgb * 0.6 + textureLod(lines, vUv, 5.5).rgb * 0.7;
        vec3 wire = vec3(0.012, 0.009, 0.007) + dot(textureLod(room, vUv, 3.0).rgb, vec3(0.3)) * vec3(0.1, 0.065, 0.03) + glow;
        vec3 now = texture2D(room, vUv).rgb;
        // Gold pours over each thing as it turns real, and drains away.
        float wet = exp(-max(since, 0.0) / 3000.0) * step(0.001, back) * flash;
        now += vec3(1.0, 0.66, 0.24) * wet * (0.12 + 0.75 * dot(now, vec3(0.33)));
        vec3 seen = mix(mix(was, wire, drawn), now, real);
        seen += vec3(1.0, 0.78, 0.42) * exp(-abs(since) / 420.0) * step(0.001, back) * flash * 0.9;
        seen += vec3(1.0, 0.7, 0.32) * exp(-abs(reach - distance(at, from)) / 380.0) * step(0.001, reach) * (1.0 - real) * 0.4;
        gl_FragColor = vec4(seen, 1.0);
    }`;
const SPARKS = {
    vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform float age, dot_;
        varying float vLit;
        void main() {
            float t = max(0.0, age - seed.w * 0.25);
            float angle = seed.x * 6.2832, slow = 1.0 - exp(-t * 1.9);
            vec3 to = vec3(cos(angle) * (0.35 + seed.y), sin(angle) * (0.35 + seed.y) + 0.25, 0.5 + 1.5 * seed.z);
            vec3 at = vec3(cos(angle), sin(angle), 0.0) * 840.0 + to * slow * 3300.0;
            at.y -= 420.0 * t * t * (0.4 + 0.6 * seed.y);
            at.x += sin(t * 3.0 + seed.x * 40.0) * 90.0 * slow;
            // They tumble: each catches the light now and then.
            vLit = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(1.6, 3.4, t))
                * (0.25 + 0.75 * pow(abs(sin(t * (3.0 + 6.0 * seed.z) + seed.x * 60.0)), 6.0));
            vec4 view = modelViewMatrix * vec4(at, 1.0);
            gl_Position = projectionMatrix * view;
            gl_PointSize = dot_ * (14.0 + 30.0 * seed.z) / -view.z;
        }`,
    fragmentShader: /* glsl */ `
        varying float vLit;
        void main() {
            float off = length(gl_PointCoord - 0.5) * 2.0;
            gl_FragColor = vec4(vec3(1.0, 0.74, 0.34) * vLit * (exp(-off * off * 5.0) - 0.007) * 1.6, 1.0);
        }`,
};

type Pose = [position: THREE.Vector3, target: THREE.Vector3];

/**
 * Every hidden record found. The room goes out of focus; a wave runs out from
 * the last one and leaves only glowing lines behind it; the camera flies to
 * the gold record as it goes up, and the real room bursts back out of it.
 * Then to the bear, and back to where the visitor stood. A tap ends it early.
 *
 * All of it is laid over the finished picture, so none of the room's shaders
 * are built again: two passes over the screen, and one plain one of the room.
 */
export default class Finale {
    app = new Application();
    playing = false;
    t = 0;
    private from = new THREE.Vector3();
    private skipped = 0;
    private said = -1;
    private screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    private flat = new THREE.Scene();
    private lens = new THREE.Camera();
    private faces = new THREE.ShaderMaterial({
        ...FACES,
        side: THREE.DoubleSide,
    });
    private shared = {
        faces: { value: null as THREE.Texture | null },
        depths: { value: null as THREE.Texture | null },
        unproject: { value: new THREE.Matrix4() },
        pixel: { value: new THREE.Vector2() },
        from: { value: this.from },
        reach: { value: 0 },
    };
    private lines = this.pass(LINES, { eye: { value: new THREE.Vector3() } });
    private whole = this.pass(WHOLE, {
        room: { value: null },
        lines: { value: null },
        gold: { value: new THREE.Vector3() },
        back: { value: 0 },
        blur: { value: 0 },
        flash: { value: 0 },
        tall: { value: 1 },
    });
    private sparks: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    private pictures:
        | {
              room: THREE.FramebufferTexture;
              shape: THREE.WebGLRenderTarget;
              lines: THREE.WebGLRenderTarget;
          }
        | undefined;
    private sound: HTMLAudioElement | undefined;

    constructor(private reward: RecordsReward) {
        this.screen.frustumCulled = false;
        this.flat.add(this.screen);
        const seeds = new Float32Array(700 * 4).map(() => Math.random());
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(new Float32Array(700 * 3), 3),
        );
        geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
        this.sparks = new THREE.Points(
            geometry,
            new THREE.ShaderMaterial({
                ...SPARKS,
                uniforms: { age: { value: 0 }, dot_: { value: 1 } },
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
            }),
        );
        this.sparks.name = 'Gold sparks';
        this.sparks.frustumCulled = false;
        this.sparks.visible = false;
        this.sparks.raycast = () => undefined;
        this.app.scene.add(this.sparks);
    }

    private pass(
        fragmentShader: string,
        uniforms: Record<string, THREE.IUniform>,
    ) {
        return new THREE.ShaderMaterial({
            vertexShader: SCREEN,
            fragmentShader,
            uniforms: { ...this.shared, ...uniforms },
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            extensions: { shaderTextureLOD: true, derivatives: true },
        });
    }

    /**
     * One record to go: draw all of it once, unseen, or its first sight
     * would hold up the big moment (a third of a second each, on a phone).
     */
    prepare() {
        const { renderer, camera, world } = this.app;
        world.audioManager.expect('finale');
        if (!renderer.ready || renderer.lost) return;
        const { plaque, bear, lamp } = this.reward;
        const culled: THREE.Object3D[] = [];
        for (const thing of [plaque, bear, lamp])
            thing?.traverse((part) => {
                if (part.frustumCulled) culled.push(part);
                part.frustumCulled = false;
            });
        this.sparks.visible = true;
        renderer.instance.render(this.app.scene, camera.instance);
        this.draw(renderer.instance, camera.instance);
        this.sparks.visible = false;
        for (const part of culled) part.frustumCulled = true;
    }

    /** `from`: where the last record was. */
    start(from: THREE.Vector3) {
        if (this.playing || !this.reward.plaque) return;
        if (this.app.reducedMotion.matches) return;
        this.playing = true;
        this.t = this.skipped = 0;
        this.said = -1;
        this.from.copy(from);
        this.reward.replay(BEATS.record, BEATS.bear + 1.6);
        this.mark();
        bus.dispatch('finale', { on: true });
        // Within the tap that found it, or an iPhone plays nothing; and after
        // the record's own song has turned the sound on.
        queueMicrotask(() => {
            this.sound = this.app.world.audioManager.play('finale', 0.55);
        });
    }

    /** Enough: back to the visitor's own view, and the room as it is. */
    skip() {
        if (this.playing && !this.skipped && this.t > 0.4) {
            this.skipped = this.t;
            this.reward.hurry();
            this.app.world.audioManager.album.duck(1);
            if (this.sound) this.app.world.audioManager.release(this.sound);
            bus.dispatch('finaleWords', null);
        }
    }

    /** What can be drawn as lines: solid things, not light, glass or fur. */
    private mark() {
        this.app.scene.traverse((object) => {
            const mesh = object as THREE.InstancedMesh;
            const material = [mesh.material].flat()[0];
            if (
                mesh.isMesh &&
                mesh.layers.mask & 1 &&
                !mesh.isInstancedMesh &&
                !(mesh.geometry as THREE.InstancedBufferGeometry)
                    .isInstancedBufferGeometry &&
                !material.transparent
            )
                mesh.layers.enable(LAYER);
        });
    }

    /** Where the camera is at `t`: the whole room, the record, the bear. */
    private pose(t: number): Pose {
        const { aspect } = this.app.camera.instance;
        const upright = aspect < 1;
        const lens = Math.tan(THREE.MathUtils.degToRad(22));
        const v = (x: number, y: number, z: number) =>
            new THREE.Vector3(x, y, z);
        const drift = t * 130;
        const wide: Pose = [
            v(-12500 + drift, 7300 - drift * 0.6, 15300 - drift),
            v(-350, -600, 200),
        ];
        const record = this.reward.plaque!.getWorldPosition(v(0, 0, 0));
        const close =
            (upright ? 2480 / 0.76 : 3100 / 0.62) / 2 / lens -
            (t - BEATS.reveal) * 110;
        const gold: Pose = [
            record.clone().add(v(-close * 0.2, -close * 0.1, close * 0.97)),
            // On the right, clear of the words; upright, over them.
            record.clone().add(v(upright ? 0 : -1150, upright ? -350 : 0, 0)),
        ];
        const seat = v(-16900, -850, 5700);
        const near = (upright ? 4300 : 3500) - (t - BEATS.bear) * 130;
        const bear: Pose = [
            seat.clone().add(v(near * 0.94, near * 0.2, near * 0.1)),
            seat.clone().add(v(0, upright ? -200 : -80, upright ? 250 : 780)),
        ];
        const fly = (a: Pose, b: Pose, over: THREE.Vector3, k: number): Pose =>
            [0, 1].map((i) => {
                const [p, q] = [a[i], b[i]];
                if (i) return p.clone().lerp(q, k);
                // By way of the middle of the room.
                return p
                    .clone()
                    .multiplyScalar((1 - k) ** 2)
                    .addScaledVector(over, 2 * k * (1 - k))
                    .addScaledVector(q, k * k);
            }) as Pose;
        if (t < BEATS.reveal)
            return fly(
                wide,
                gold,
                v(1500, 4200, 6500),
                between(t, BEATS.record - 0.4, BEATS.reveal),
            );
        // Back, to see the whole room come alive; and down to the bear.
        const whole: Pose = [
            v(-3200 - (t - BEATS.room) * 420, 5600, 13400),
            v(1200 - (t - BEATS.room) * 700, -300, -3200),
        ];
        if (t < BEATS.bear)
            return fly(
                gold,
                whole,
                v(4500, 3800, 5200),
                between(t, BEATS.back, BEATS.room + 1.1),
            );
        return fly(
            whole,
            bear,
            v(-7500, 2600, 8200),
            between(t, BEATS.bear, BEATS.shades - 0.1),
        );
    }

    update(seconds: number) {
        if (!this.playing) return;
        const { camera, world } = this.app;
        this.t += Math.min(seconds, 0.05);
        const { t, skipped } = this;
        const over = skipped ? (t - skipped) / 0.9 : 0;
        const album = world.audioManager.album;
        if (!skipped) {
            // The song waits for the reveal.
            album.duck(
                1 -
                    0.85 *
                        between(t, 0, 0.6) *
                        (1 - between(t, BEATS.reveal, BEATS.reveal + 1.2)),
            );
            const word = WORDS.findIndex(([a, b]) => t >= a && t < b);
            if (word !== this.said) {
                this.said = word;
                bus.dispatch(
                    'finaleWords',
                    word < 0
                        ? null
                        : { title: WORDS[word][2], line: WORDS[word][3] },
                );
            }
            if (t > BEATS.shades && this.reward.glow && !this.reward.glow.on)
                this.reward.toggleGlow();
        }
        const [position, target] = this.pose(skipped || t);
        const away = 1 - between(t, BEATS.home, BEATS.end);
        camera.film = {
            position,
            target,
            weight:
                between(skipped || t, 0.35, 2.9) *
                (skipped ? 1 - smooth(over) : away),
        };
        const { uniforms } = this.whole;
        const run = (from: number, long: number) =>
            ACROSS * clamp((t - from) / long) ** 1.7;
        this.shared.reach.value = run(BEATS.lines, 2.5);
        uniforms.back.value = skipped
            ? Math.max(uniforms.back.value, ACROSS * clamp(over) ** 1.4)
            : // The wall round the record first; then all the rest.
              5600 * clamp((t - BEATS.reveal) / 1.7) ** 1.5 +
              run(BEATS.room, 2.3);
        uniforms.blur.value = 0.035 * between(t, 0, 0.75);
        uniforms.flash.value = skipped ? 0.4 : 1;
        const disc = this.reward.disc;
        this.sparks.visible =
            !skipped && t > BEATS.reveal && t < BEATS.reveal + 4;
        if (this.sparks.visible && disc) {
            disc.getWorldPosition(this.sparks.position);
            this.sparks.material.uniforms.age.value = t - BEATS.reveal;
        }
        if (skipped ? over >= 1 : t >= BEATS.end) this.stop();
    }

    private stop() {
        this.playing = false;
        this.app.camera.film = null;
        this.sparks.visible = false;
        this.whole.uniforms.back.value = 0;
        this.app.world.audioManager.album.duck(1);
        this.pictures?.room.dispose();
        for (const at of ['shape', 'lines'] as const)
            this.pictures?.[at].dispose();
        this.pictures = undefined;
        bus.dispatch('finale', { on: false });
    }

    private sized(width: number, height: number) {
        const image = this.pictures?.room.image;
        if (image?.width === width && image.height === height)
            return this.pictures!;
        this.pictures?.room.dispose();
        this.pictures?.shape.dispose();
        this.pictures?.lines.dispose();
        const room = new THREE.FramebufferTexture(
            width,
            height,
            THREE.RGBAFormat,
        );
        room.magFilter = THREE.LinearFilter;
        room.minFilter = THREE.LinearMipmapLinearFilter;
        room.generateMipmaps = true;
        const shape = new THREE.WebGLRenderTarget(width, height, {
            magFilter: THREE.NearestFilter,
            minFilter: THREE.NearestFilter,
        });
        shape.depthTexture = new THREE.DepthTexture(
            width,
            height,
            THREE.UnsignedIntType,
        );
        const lines = new THREE.WebGLRenderTarget(width, height, {
            minFilter: THREE.LinearMipmapLinearFilter,
            generateMipmaps: true,
            depthBuffer: false,
        });
        return (this.pictures = { room, shape, lines });
    }

    /** Over the room just drawn (Renderer.ts). */
    draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
        const { uniforms } = this.whole;
        // The room is back everywhere: nothing left to lay over it.
        if (this.playing && uniforms.back.value >= ACROSS) return;
        const { scene } = this.app;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const { room, shape, lines } = this.sized(
            gl.drawingBufferWidth,
            gl.drawingBufferHeight,
        );
        const { width, height } = room.image;
        renderer.copyFramebufferToTexture(new THREE.Vector2(), room);
        renderer.state.bindTexture(
            gl.TEXTURE_2D,
            renderer.properties.get(room).__webglTexture,
        );
        gl.generateMipmap(gl.TEXTURE_2D);
        renderer.state.unbindTexture();

        const { mask } = camera.layers;
        camera.layers.set(LAYER);
        scene.overrideMaterial = this.faces;
        renderer.setRenderTarget(shape);
        renderer.render(scene, camera);
        scene.overrideMaterial = null;
        camera.layers.mask = mask;

        const { shared } = this;
        shared.faces.value = shape.texture;
        shared.depths.value = shape.depthTexture;
        shared.pixel.value.set(1 / width, 1 / height);
        shared.unproject.value
            .copy(camera.matrixWorld)
            .multiply(camera.projectionMatrixInverse);
        camera.getWorldPosition(this.lines.uniforms.eye.value);
        this.screen.material = this.lines;
        renderer.setRenderTarget(lines);
        renderer.render(this.flat, this.lens);
        uniforms.room.value = room;
        uniforms.lines.value = lines.texture;
        uniforms.tall.value = height;
        this.reward.disc?.getWorldPosition(uniforms.gold.value);
        this.sparks.material.uniforms.dot_.value = height;
        this.screen.material = this.whole;
        renderer.setRenderTarget(null);
        const { autoClear } = renderer;
        renderer.autoClear = false;
        renderer.render(this.flat, this.lens);
        renderer.autoClear = autoClear;
    }
}
