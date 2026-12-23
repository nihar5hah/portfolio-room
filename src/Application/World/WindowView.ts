import * as THREE from 'three';
import { BANGALORE, smoothstep, type SkyState } from './DayNight';

/**
 * What is outside the window: a neighbourhood in Bengaluru, traced once in
 * separate lights (scripts/view) and put under the sky of the moment here.
 *
 * It is one pane the size of the opening, and its shader asks where each line
 * of sight goes. So the view has no edge to find, whichever way you look
 * through; it slides behind the frame as you walk, in the mirror too; and it
 * costs only the pixels of the window itself.
 *
 * Bearings are degrees from straight out (west), north positive: to the right,
 * seen from the room. In the scene west is -X and north is -Z.
 */
export interface Opening {
    /** The middle of the hole in the wall at x -18000, and its size. */
    y: number;
    z: number;
    w: number;
    h: number;
}
const WALL = -18000;
/** How far outside the wall things are: the view, the rain, the wet glass. */
const VIEW = 670,
    RAIN = 640,
    GLASS = 512;
/**
 * The town stands on a globe this wide around the window. 60 m is about where
 * the houses over the road are, which is what gives distance away.
 */
const RADIUS = 60 * 3300;
/** The picture's top and bottom, degrees up; the bottom gets fewer rows. */
export const TOP = 14,
    BEND = -30,
    BOTTOM = -86,
    SHARE = 0.625;

/** Where in the picture a bearing is: finer ahead than out to the sides. */
export const column = (bearing: number) => {
    const t = bearing / 90;
    return 0.5 + 0.5 * t * (1.5 - 0.5 * Math.abs(t));
};
/** Where in the picture a height is, from the top. scripts/view/pack.py. */
export const row = (up: number) =>
    up > BEND
        ? ((TOP - up) / (TOP - BEND)) * SHARE
        : SHARE + ((BEND - up) / (BEND - BOTTOM)) * (1 - SHARE);

/** The shader's sum, for the test: what an eye sees through a point. */
export function sight(eye: THREE.Vector3, through: THREE.Vector3, o: Opening) {
    const ray = through.clone().sub(eye).normalize();
    const pane = eye
        .clone()
        .addScaledVector(ray, (WALL - VIEW - eye.x) / ray.x);
    const q = pane
        .clone()
        .sub(new THREE.Vector3(WALL - VIEW, o.y, o.z))
        .divideScalar(RADIUS);
    const b = q.dot(ray);
    const g = q
        .clone()
        .addScaledVector(ray, -b + Math.sqrt(b * b - q.lengthSq() + 1));
    const bearing = THREE.MathUtils.radToDeg(Math.atan2(-g.z, -g.x));
    const up = THREE.MathUtils.radToDeg(Math.asin(g.y));
    return { pane, bearing, up, u: column(bearing), v: row(up) };
}

/** Which way a thing in the sky is, from Bengaluru (DayNight.ts). */
function towards(hourAngle: number, declination: number, latitude: number) {
    const [h, d, l] = [hourAngle, declination, latitude].map(
        THREE.MathUtils.degToRad,
    );
    const north =
        Math.sin(d) * Math.cos(l) - Math.cos(d) * Math.cos(h) * Math.sin(l);
    const up =
        Math.sin(d) * Math.sin(l) + Math.cos(d) * Math.cos(h) * Math.cos(l);
    return new THREE.Vector3(-Math.cos(d) * Math.sin(h), up, -north);
}

const vertexShader = /* glsl */ `
    varying vec3 at;
    void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        at = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
    }`;

const fragmentShader = /* glsl */ `
    uniform sampler2D city, suns, lamps, near, clouds;
    uniform vec3 middle, top, low, air, ambient, eastSun, westSun;
    uniform vec3 sun, sunGlow, ember, moon, cloudLit, cloudShade;
    uniform float there, lit, haze, cover, drift, gain, night, moonlit;
    varying vec3 at;

    float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
    }

    /** What is left of the day along the horizon, brightest over the sun. */
    vec3 afterglow(vec3 ray) {
        float along = dot(normalize(ray.xz), normalize(sun.xz));
        float up = max(ray.y, 0.0);
        return ember * pow(0.5 + 0.5 * along, 4.0) * exp(-up * 9.0);
    }

    vec3 heavens(vec3 ray) {
        float up = max(ray.y, 0.0);
        vec3 sky = mix(low, top, pow(min(up / 0.6, 1.0), 0.6)) + afterglow(ray);
        // By the ray itself: the sky is further off than the town's globe.
        vec2 spot = vec2(atan(-ray.z, -ray.x), asin(up));
        vec2 on = vec2(0.5 * spot.x / PI + drift, 1.0 - spot.y / (0.5 * PI));
        vec2 cloud = texture2D(clouds, on).rg;
        float wisp = texture2D(clouds, on * vec2(3.1, 2.3) + drift).r;
        float d = cloud.r + (wisp - 0.4) * 0.35 * cloud.r;
        d = smoothstep(0.62 - 0.75 * cover, 1.25 - 0.95 * cover, d + 0.12);
        d *= smoothstep(-0.01, 0.12, up) * 0.5 + 0.5;
        float clear = 1.0 - d;
        float glare = max(dot(ray, sun), 0.0);
        sky += sunGlow * (pow(glare, 9.0) * 0.14 + pow(glare, 90.0) * 0.5 + pow(glare, 1500.0));
        if (night > 0.0) {
            vec2 grid = spot * vec2(34.0, 36.0);
            vec2 cell = floor(grid);
            float who = hash(cell);
            vec2 off = fract(grid) - 0.2 - 0.6 * vec2(hash(cell + 7.0), hash(cell + 19.0));
            // The town's glow hides all but the brightest, and those low down.
            float star = (1.0 - smoothstep(0.0, 0.04, length(off))) * step(0.8, who);
            sky += star * pow(who, 12.0) * night * clear * smoothstep(0.03, 0.4, up) * vec3(0.75, 0.8, 0.95);
        }
        if (moonlit > 0.0) {
            // A ball lit by the sun, wherever that is by now. Twice its real
            // width: the eye makes the moon big, a lens does not.
            vec3 off = (ray - moon * dot(ray, moon)) / 0.0092;
            float r = dot(off, off);
            float ahead = step(0.0, dot(ray, moon));
            vec3 face = off - moon * sqrt(max(0.0, 1.0 - r));
            float seas = texture2D(clouds, off.zy * 0.11 + 0.3).r;
            float bright = smoothstep(-0.02, 0.18, dot(face, sun)) * (1.0 - 0.45 * seas);
            float disc = ahead * (1.0 - smoothstep(0.9, 1.0, r));
            sky = mix(sky, sky + bright * vec3(0.95, 0.9, 0.78), disc * clear * moonlit);
            sky += ahead * 0.05 * moonlit * clear / (1.0 + r * 0.06) * vec3(0.7, 0.78, 1.0);
        }
        vec3 puff = mix(cloudShade, cloudLit, cloud.g);
        puff += sunGlow * pow(glare, 14.0) * 0.18 + 1.3 * afterglow(ray);
        sky = mix(sky, puff, d);
        return sky + (1.0 - 0.8 * d) * sunGlow * smoothstep(0.99989, 0.99994, glare) * 2.5;
    }

    void main() {
        vec3 ray = normalize(at - cameraPosition);
        vec3 q = (at - middle) / ${RADIUS.toFixed(1)};
        float b = dot(q, ray);
        vec3 g = q + ray * (-b + sqrt(b * b - dot(q, q) + 1.0));
        float t = atan(-g.z, -g.x) / (0.5 * PI);
        float up = degrees(asin(clamp(g.y, -1.0, 1.0)));
        vec2 on = vec2(
            0.5 + 0.5 * t * (1.5 - 0.5 * abs(t)),
            up > ${BEND.toFixed(1)}
                ? (${TOP.toFixed(1)} - up) * ${(SHARE / (TOP - BEND)).toFixed(6)}
                : ${SHARE} + (${BEND.toFixed(1)} - up) * ${((1 - SHARE) / (BEND - BOTTOM)).toFixed(6)}
        );
        float close = texture2D(near, on).r * there;
        float town = up > ${TOP.toFixed(1)} ? 0.0 : smoothstep(0.03, 0.11, close);
        vec3 seen = vec3(0.0);
        if (town < 1.0) seen = heavens(ray);
        if (town > 0.0) {
            vec2 sunned = texture2D(suns, on).rg;
            sunned *= sunned * 8.0;
            vec3 c = texture2D(city, on).rgb
                * (ambient + sunned.r * eastSun + sunned.g * westSun);
            float far = 1.0 - clamp((close - 0.12) / 0.88, 0.0, 1.0);
            c = mix(c, air + 0.7 * afterglow(ray), far * haze);
            if (lit > 0.0)
                c += texture2D(lamps, on).rgb * lit * (1.0 - 0.6 * far * haze);
            seen = mix(seen, c, town);
        }
        gl_FragColor = vec4(seen * gain, 1.0);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
    }`;

const clamp = THREE.MathUtils.clamp;
const color = (hex: string) => new THREE.Color(hex);
/** Colours are mixed as the eye does, and handed on in linear light. */
const mix = (a: THREE.Color, b: THREE.Color, t: number) =>
    a.clone().lerp(b, clamp(t, 0, 1));
const NIGHT = { top: color('#090f18'), low: color('#2a282b') };
const DUSK = { top: color('#1b3a66'), low: color('#5a7083') };
const DAY = { top: color('#3a78cc'), low: color('#c9deef') };
const GOLD = { top: color('#4876b4'), low: color('#eea45c') };
const GREY = { top: color('#8f9ba8'), low: color('#c3cad0') };
const GREY_NIGHT = { top: color('#1a1b26'), low: color('#3b3339') };

type Pictures = Record<string, THREE.Texture | undefined>;

export default class WindowView {
    readonly group = new THREE.Group();
    private uniforms: Record<string, THREE.IUniform>;
    private streaks: THREE.MeshBasicMaterial;
    private beads: THREE.MeshBasicMaterial;
    private beadCanvas = document.createElement('canvas');
    private runs: { x: number; y: number; speed: number; r: number }[];
    private drawn = -1;
    private gain = 1;

    constructor(opening: Opening, pictures: Pictures, webgl2 = true) {
        const { w, h } = opening;
        /** A picture that never came is a stand-in (Utils/Resources.ts). */
        const missing = (t?: THREE.Texture) =>
            !t || !!(t as THREE.DataTexture).isDataTexture;
        const black = new THREE.DataTexture(new Uint8Array(4), 1, 1);
        black.needsUpdate = true;
        const picture = (name: string, format?: THREE.PixelFormat) => {
            const texture = pictures[name];
            if (missing(texture)) return black;
            // Row 0 is the top one, as in the file.
            texture!.flipY = false;
            texture!.anisotropy = 4;
            // What is not a colour needs one or two channels, not four.
            if (format) {
                texture!.encoding = THREE.LinearEncoding;
                if (webgl2) texture!.format = format;
            }
            return texture!;
        };
        const clouds = picture('viewClouds', THREE.RGFormat);
        clouds.wrapS = THREE.RepeatWrapping;
        // The wisps are read past its top.
        clouds.wrapT = THREE.MirroredRepeatWrapping;
        const v3 = () => new THREE.Vector3();
        const values = {
            city: picture('viewColor'),
            suns: picture('viewSuns', THREE.RGFormat),
            lamps: picture('viewNight'),
            near: picture('viewDepth', THREE.RedFormat),
            clouds,
            middle: new THREE.Vector3(WALL - VIEW, opening.y, opening.z),
            // Without its picture there is haze below the sky, not a hole.
            there: missing(pictures.viewColor) ? 0 : 1,
            top: new THREE.Color(),
            low: new THREE.Color(),
            air: new THREE.Color(),
            ambient: new THREE.Color(),
            eastSun: new THREE.Color(),
            westSun: new THREE.Color(),
            cloudLit: new THREE.Color(),
            cloudShade: new THREE.Color(),
            sunGlow: new THREE.Color(),
            ember: new THREE.Color(),
            sun: v3(),
            moon: v3(),
            lit: 0,
            haze: 0,
            cover: 0,
            drift: 0,
            gain: 1,
            night: 0,
            moonlit: 0,
        };
        this.uniforms = Object.fromEntries(
            Object.entries(values).map(([name, value]) => [name, { value }]),
        );
        const sheet = (name: string, out: number, material: THREE.Material) => {
            // A finger wider than the hole: its rim is behind the lining.
            const mesh = new THREE.Mesh(
                new THREE.PlaneGeometry(w + 40, h + 40),
                material,
            );
            mesh.name = name;
            mesh.position.z = -out;
            mesh.raycast = () => undefined;
            this.group.add(mesh);
        };
        // The light's exporter skips it by this name.
        sheet(
            'Bangalore',
            VIEW,
            new THREE.ShaderMaterial({
                uniforms: this.uniforms,
                defines: { PI: Math.PI },
                vertexShader,
                fragmentShader,
            }),
        );

        // Rain: a sheet of falling streaks just beyond the glass, and beads
        // on it, a few running down.
        const streakMap = new THREE.CanvasTexture(paintStreaks());
        streakMap.wrapS = streakMap.wrapT = THREE.RepeatWrapping;
        streakMap.repeat.set(w / 3000, h / 3180);
        this.beadCanvas.width = 768;
        this.beadCanvas.height = Math.round((768 * h) / w);
        const wet = (map: THREE.Texture) =>
            new THREE.MeshBasicMaterial({
                map,
                transparent: true,
                opacity: 0,
                depthWrite: false,
            });
        this.streaks = wet(streakMap);
        this.beads = wet(new THREE.CanvasTexture(this.beadCanvas));
        sheet('Rain outside the window', RAIN, this.streaks);
        sheet('Raindrops on the glass', GLASS, this.beads);
        this.runs = Array.from({ length: 20 }, () => ({
            x: Math.random() * 768,
            y: Math.random() * this.beadCanvas.height,
            speed: 25 + Math.random() * 60,
            r: 1.6 + Math.random() * 1.6,
        }));
    }

    /** The sky, the light on the town and its lamps, for this minute. */
    set(sky: SkyState, weather: { overcast: number; rain: number }) {
        const { day, night, sun, moon } = sky;
        const { rain } = weather;
        const cloud = clamp(weather.overcast + 0.3 * rain, 0, 1);
        const clear = 1 - cloud;
        // Sunset is straight ahead; sunrise is behind the house, and only
        // blushes on this side.
        const evening = sun.hourAngle > 0;
        const gold =
            sky.golden *
            (evening ? smoothstep(sun.elevation, -7, 1) : 0.4) *
            clear;
        const at = (k: 'top' | 'low') =>
            mix(
                mix(
                    mix(mix(NIGHT[k], DUSK[k], 1 - night), DAY[k], day),
                    GOLD[k],
                    gold * 0.95,
                ),
                mix(GREY_NIGHT[k], GREY[k], Math.max(day, 0.55 * (1 - night))),
                cloud,
            ).convertSRGBToLinear();
        const u = Object.fromEntries(
            Object.entries(this.uniforms).map(([k, v]) => [k, v.value]),
        );
        const top: THREE.Color = u.top.copy(at('top'));
        const low: THREE.Color = u.low.copy(at('low'));
        const grey = (c: THREE.Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;
        // The whole sky lights the town: half its tint, or dusk is all orange.
        const both = top.clone().add(low).multiplyScalar(0.5);
        const level = grey(both);
        u.ambient
            .setScalar(level)
            .lerp(both, 0.5)
            .multiplyScalar(1 + 0.35 * day)
            .add(
                // A town at night lights itself a little from below.
                color('#ffd9b0')
                    .convertSRGBToLinear()
                    .multiplyScalar(0.02 * (1 - day)),
            );
        u.air.copy(low).lerp(top, 0.25 * day);
        const high = smoothstep(sun.elevation, 4, 24);
        const sunColor = mix(color('#ff9a4a'), color('#fff1dc'), high)
            .convertSRGBToLinear()
            .multiplyScalar(smoothstep(sun.elevation, -1, 9) * clear * clear);
        const west = smoothstep(sun.hourAngle, -12, 22);
        u.eastSun.copy(sunColor).multiplyScalar(2.6 * (1 - west));
        u.westSun.copy(sunColor).multiplyScalar(2.6 * west);
        u.sun.copy(towards(sun.hourAngle, sun.declination, BANGALORE.lat));
        u.sunGlow
            .copy(mix(color('#ff8a3c'), color('#fff3dd'), high))
            .convertSRGBToLinear()
            .multiplyScalar(smoothstep(sun.elevation, -7, 0) * clear * clear);
        // Longest just after sunset; at sunrise it is behind the house.
        u.ember
            .set('#ff8a30')
            .convertSRGBToLinear()
            .multiplyScalar(
                1.1 *
                    clear *
                    clear *
                    (evening ? 1 : 0.35) *
                    smoothstep(sun.elevation, -13, -3) *
                    (1 - smoothstep(sun.elevation, -1, 8)),
            );
        u.moon.copy(towards(moon.hourAngle, 0, BANGALORE.lat));
        u.moonlit = smoothstep(moon.elevation, -1, 3) * (1 - 0.8 * day) * clear;
        u.cloudLit
            .copy(low)
            .lerp(new THREE.Color().setScalar(grey(low) * 1.15), 0.55)
            .lerp(new THREE.Color(0.3, 0.32, 0.35), 0.3 * day * cloud);
        u.cloudShade.copy(both).multiplyScalar(0.8 - 0.2 * cloud);
        u.cover = cloud;
        u.night = night * clear;
        u.lit = 1.9 * sky.cityLights;
        u.haze = clamp(0.5 + 0.15 * gold + 0.4 * rain + 0.2 * cloud, 0, 1);
        // By day a camera set for the room sees the street too bright.
        this.gain =
            1.2 + (2.4 + 1.6 * cloud) * day ** 4 + (evening ? 0.2 : 2) * gold;
        for (const [name, uniform] of Object.entries(this.uniforms))
            uniform.value = u[name];
    }

    /** Clouds, rain and lightning, each frame; `still` for reduced motion. */
    update(
        dt: number,
        now: number,
        weather: { rain: number; flash: number },
        still: boolean,
        every: number,
    ) {
        const { streaks, beads, uniforms } = this;
        const { rain, flash } = weather;
        uniforms.gain.value = this.gain * (1 + 1.8 * flash);
        if (!still)
            uniforms.drift.value = (uniforms.drift.value + dt * 0.0003) % 20;
        streaks.opacity = rain * (0.5 + 0.3 * flash);
        beads.opacity = Math.min(1, rain * 1.3);
        // Two sheets the size of the window, mixed in pixel by pixel.
        streaks.visible = beads.visible = rain > 0;
        if (rain <= 0 || document.hidden) return;
        if (!still) {
            streaks.map!.offset.y += dt * (1.1 + 0.9 * rain);
            streaks.map!.offset.x += dt * 0.15;
        }
        // A few of the beads run: redrawn ~12 times a second.
        if (this.drawn >= 0 && (still || now - this.drawn < every)) return;
        const since = this.drawn < 0 ? 0 : (now - this.drawn) / 1000;
        this.drawn = now;
        const ctx = this.beadCanvas.getContext('2d');
        if (!ctx) return;
        const { width: W, height: H } = this.beadCanvas;
        ctx.clearRect(0, 0, W, H);
        const bead = (x: number, y: number, r: number) => {
            ctx.fillStyle = 'rgba(160,175,195,0.32)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath();
            ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.35, 0, Math.PI * 2);
            ctx.fill();
        };
        const count = Math.round(140 + 380 * rain);
        for (let i = 0; i < count; i++) {
            const s = Math.sin(i * 91.7 + 13.1) * 43758.5453;
            const u = s - Math.floor(s);
            const v = Math.sin(i * 37.3 + 71.9) * 12543.1;
            bead(u * W, (v - Math.floor(v)) * H, 0.9 + ((i * 7) % 5) * 0.35);
        }
        ctx.strokeStyle = 'rgba(190,205,225,0.3)';
        for (const run of this.runs) {
            run.y += run.speed * since * (0.6 + rain);
            run.x += Math.sin(run.y * 0.05 + run.speed) * 0.4;
            if (run.y > H + 10) {
                run.y = -10;
                run.x = Math.random() * W;
            }
            ctx.lineWidth = run.r * 0.9;
            ctx.beginPath();
            ctx.moveTo(run.x, Math.max(0, run.y - 40 - run.speed * 0.4));
            ctx.lineTo(run.x, run.y);
            ctx.stroke();
            bead(run.x, run.y, run.r * 1.3);
        }
        beads.map!.needsUpdate = true;
    }
}

function paintStreaks() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    for (let i = 0; i < 320; i++) {
        const x = Math.random() * 512,
            y = Math.random() * 512,
            length = 18 + Math.random() * 42;
        ctx.strokeStyle = `rgba(215,225,238,${0.18 + Math.random() * 0.4})`;
        ctx.lineWidth = 0.8 + Math.random() * 1.1;
        // Again a tile up and across: it repeats without a seam.
        for (const [dx, dy] of [
            [0, 0],
            [0, -512],
            [512, 0],
            [512, -512],
        ]) {
            ctx.beginPath();
            ctx.moveTo(x + dx, y + dy);
            ctx.lineTo(x + dx - length * 0.12, y + dy + length);
            ctx.stroke();
        }
    }
    return canvas;
}
