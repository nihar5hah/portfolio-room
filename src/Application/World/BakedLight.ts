import * as THREE from 'three';
import {
    AIR,
    AIR_ACROSS,
    LAMPS,
    PAGES,
    ROOM,
    SHARE,
    SMALLEST,
    THINGS,
    layPages,
    squareMetres,
} from './LightLayout';
import { DOOR, RAIL, WINDOW } from './Layout';
import whites from './light-whites.json';

/**
 * Path-traced light for the whole room.
 *
 * Each light was traced on its own in Blender, with soft shadows and
 * bounces, into one grey tile of two pictures (LightLayout.ts): the room's
 * shell, and the things in it. Here the tiles are tinted, weighted and added
 * up into one light map for each picture, and only when the lighting
 * changes: a lamp clicked, Good Night, the time of day. Every material then
 * reads its light from there instead of running every light for every
 * pixel: the better picture, and the cheaper one (docs/LIGHTING.md).
 *
 * Move or add furniture and its shadow stays behind until the light is
 * traced again; `tests/baked-light.test.mjs` notices.
 */
export const TILES = [
    'screen',
    'floorLamp',
    'deskLamp',
    'picture',
    'glow',
    'bedside',
    'tv',
    'neon',
    'sky',
    'sunLow',
    'sunMid',
    'fill',
] as const;
export type BakedTile = (typeof TILES)[number];

/** How bright each tile's white is, from the trace (bake-light-pack.py). */
const WHITE: Record<string, number> = whites;

const SHEETS = {
    room: { ...ROOM, columns: 3, rows: 4 },
    things: { ...THINGS, columns: 4, rows: 3 },
} as const;
type Sheet = keyof typeof SHEETS;

const RECTS = {
    floor: [0, 0, 720, 500],
    ceiling: [728, 0, 288, 200],
    left: [728, 208, 288, 160],
    right: [728, 376, 288, 160],
    back: [0, 508, 508, 196],
    front: [516, 544, 508, 160],
} as const;
/** The shell in room units: x, height (floor to ceiling), z. */
const SHELL = { x: [-18000, 18000], y: [-3015, 10885], z: [-6500, 18500] };

/**
 * What the shell is painted, near enough (linear, blended from the scans),
 * for its picture in the reflections: Environment.ts has the real paint.
 */
const PAINT = {
    below: [0.024, 0.026, 0.032],
    above: [0.014, 0.014, 0.018],
    ceiling: [0.019, 0.02, 0.024],
    floor: [0.055, 0.024, 0.011],
    door: [0.05, 0.028, 0.017],
};

/** Spans along the wall and up it. */
const around = (z: number, width: number, y: number, height: number) => ({
    z: [z - width / 2, z + width / 2],
    y: [y, y + height],
});

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : v.toFixed(6));
const vec = (values: readonly number[]) =>
    `vec${values.length}(${values.map(f).join(', ')})`;
const rect = (name: keyof typeof RECTS) => {
    const [x, y, w, h] = RECTS[name];
    // Half a pixel in, so filtering never reaches a neighbouring surface.
    return `vec4(${[
        (x + 0.5) / ROOM.width,
        (y + 0.5) / ROOM.height,
        (w - 1) / ROOM.width,
        (h - 1) / ROOM.height,
    ]
        .map(f)
        .join(', ')})`;
};

/** Things bright enough to show in the floor's varnish. */
const REFLECTIONS = /* glsl */ `
    // A lit rectangle seen in the floor, softer the further it is, and
    // drawn out towards whoever looks: gloss smears more along the view.
    float bakedPane(vec2 hit, vec2 centre, vec2 size, vec2 blur) {
        vec2 d = abs(hit - centre) - size;
        // As a bar thinner than its blur fades, it does not grow.
        vec2 edge = 1.0 - smoothstep(-blur, blur, d);
        edge *= min(vec2(1.0), size / blur);
        return edge.x * edge.y;
    }
    vec3 bakedReflections(vec3 p, vec3 ray) {
        vec3 sum = vec3(0.0);
        if (ray.x < -0.02) {
            float t = (-18000.0 - p.x) / ray.x;
            vec3 hit = p + ray * t;
            vec2 blur = vec2(110.0 + t * 0.045, 200.0 + t * 0.15);
            vec2 middle = ${vec([WINDOW.z, WINDOW.y])};
            vec2 size = ${vec([WINDOW.w / 2 - 480, WINDOW.h / 2 - 180])};
            // The drapes take the ends. Three casements, two mullions.
            vec2 bar = vec2(abs(hit.z - middle.x), hit.y);
            sum += bakedWindow * bakedPane(hit.zy, middle, size, blur)
                * (1.0 - 0.9 * bakedPane(bar, vec2(${f(WINDOW.w / 6)}, middle.y), vec2(190.0, size.y), blur));
        }
        if (ray.z > 0.02) {
            float t = (18280.0 - p.z) / ray.z;
            vec3 hit = p + ray * t;
            // The media console stands in front of the lower rays.
            float over = p.y + ray.y * (16225.0 - p.z) / ray.z;
            sum += bakedScreen * bakedPane(hit.xy, vec2(0.0, 1400.0), vec2(3950.0, 2230.0), vec2(140.0 + t * 0.045, 220.0 + t * 0.15))
                * smoothstep(-1900.0, -900.0, over);
        }
        return sum;
    }`;

/** Light through the air at a point, for a surface facing `n`. */
const THROUGH_AIR = /* glsl */ `
    uniform sampler2D bakedThings;
    vec4 bakedSlice(float slice, vec2 at) {
        vec2 cell = vec2(mod(slice, ${f(AIR_ACROSS)}), floor(slice / ${f(AIR_ACROSS)}));
        vec2 pixel = vec2(0.0, ${f(PAGES.height)}) + cell * vec2(${f(AIR.counts[0])}, ${f(AIR.counts[2])}) + at;
        // No mipmaps to choose from; saying so lets bakedBoth skip reads.
        return textureLod(bakedThings, pixel / vec2(${f(THINGS.width)}, ${f(THINGS.height)}), 0.0);
    }
    vec4 bakedFrom(float side, vec3 at) {
        float level = clamp(at.y - 0.5, 0.0, ${f(AIR.counts[1] - 1)});
        float low = floor(level);
        vec2 flat2 = clamp(at.xz, vec2(0.5), vec2(${f(AIR.counts[0] - 0.5)}, ${f(AIR.counts[2] - 0.5)}));
        float page = side * ${f(AIR.counts[1])};
        return mix(bakedSlice(page + low, flat2), bakedSlice(page + min(low + 1.0, ${f(AIR.counts[1] - 1)}), flat2), level - low);
    }
    vec3 bakedCell(vec3 p) {
        return (p - vec3(${AIR.from.map(f).join(', ')})) / vec3(${AIR.to
            .map((v, k) => f(v - AIR.from[k]))
            .join(', ')}) * vec3(${AIR.counts.map(f).join(', ')});
    }
    vec4 bakedAir(vec3 p, vec3 n) {
        vec3 at = bakedCell(p);
        vec3 w = n * n;
        return bakedFrom(n.x > 0.0 ? 0.0 : 1.0, at) * w.x
            + bakedFrom(n.y > 0.0 ? 2.0 : 3.0, at) * w.y
            + bakedFrom(n.z > 0.0 ? 4.0 : 5.0, at) * w.z;
    }
    // How bright bakedAir is facing n, and facing plain, mostly for the
    // reads of one: plain borrows the sides n looks at. Deep relief on a
    // curve can turn n to another side; plain then reads its own, unless it
    // hardly faces that way.
    vec2 bakedBoth(vec3 p, vec3 n, vec3 plain) {
        vec3 at = bakedCell(p);
        vec3 grey = vec3(0.3, 0.6, 0.1);
        vec3 sides = vec3(
            dot(bakedFrom(n.x > 0.0 ? 0.0 : 1.0, at).rgb, grey),
            dot(bakedFrom(n.y > 0.0 ? 2.0 : 3.0, at).rgb, grey),
            dot(bakedFrom(n.z > 0.0 ? 4.0 : 5.0, at).rgb, grey));
        vec3 w = plain * plain;
        vec3 own = sides;
        if ((n.x > 0.0) != (plain.x > 0.0) && w.x > 0.004)
            own.x = dot(bakedFrom(plain.x > 0.0 ? 0.0 : 1.0, at).rgb, grey);
        if ((n.y > 0.0) != (plain.y > 0.0) && w.y > 0.004)
            own.y = dot(bakedFrom(plain.y > 0.0 ? 2.0 : 3.0, at).rgb, grey);
        if ((n.z > 0.0) != (plain.z > 0.0) && w.z > 0.004)
            own.z = dot(bakedFrom(plain.z > 0.0 ? 4.0 : 5.0, at).rgb, grey);
        return vec2(dot(n * n, sides), dot(w, own));
    }`;

/** Whatever is fixed to a wall shares its light: the nearest one's. */
const TRIM = /* glsl */ `
    vec4 bakedTrim(vec3 p) {
        vec4 far = vec4(p.z - ${f(SHELL.z[0])}, ${f(SHELL.z[1])} - p.z, p.x - ${f(SHELL.x[0])}, ${f(SHELL.x[1])} - p.x);
        float across = (p.x - ${f(SHELL.x[0])}) / ${f(SHELL.x[1] - SHELL.x[0])};
        float along = (p.z - ${f(SHELL.z[0])}) / ${f(SHELL.z[1] - SHELL.z[0])};
        float down = 1.0 - (p.y - ${f(SHELL.y[0])}) / ${f(SHELL.y[1] - SHELL.y[0])};
        float near = min(min(far.x, far.y), min(far.z, far.w));
        vec4 area = ${rect('back')}; vec2 st = vec2(across, down);
        if (near == far.y) area = ${rect('front')};
        else if (near == far.z) { area = ${rect('left')}; st = vec2(along, down); }
        else if (near == far.w) { area = ${rect('right')}; st = vec2(along, down); }
        return texture2D(bakedRoom, area.xy + clamp(st, 0.0, 1.0) * area.zw);
    }`;

/**
 * Lamps small and bright enough to glint in leather, brass and varnish. The
 * traced map says how much light arrives; where it came from, and so where
 * the highlight sits, is worked out here from the lamp itself.
 */
const SHINING = (
    ['floorLamp', 'deskLamp', 'picture', 'bedside'] as const
).flatMap((tile) =>
    LAMPS[tile]
        // Not the shade itself, nor a line of light hidden from view.
        .filter(({ kind }) => kind === 'bulb' || tile === 'picture')
        .map(({ at, size, watts }) => ({
            tile: tile as BakedTile,
            lamp: {
                at,
                radius: typeof size === 'number' ? size : size[0] / 6,
                // As Blender counts watts: what a card a unit away gives back.
                power: (watts * 3300 * 3300) / (4 * Math.PI * Math.PI),
            },
        })),
);
/** The first is the reading lamp, the one that shows most. */
const glints = (lamps: number) => /* glsl */ `
    {
        vec3 bakedGrey = vec3(0.3, 0.6, 0.1);
        float bakedHere = dot(baked.rgb, bakedGrey);
        // How many times brighter a highlight's middle is, over what shows.
        float bakedKeen = mix(0.04, 1.0, metalnessFactor) / (0.01 * pow(material.roughness, 4.0) + 1e-6);
        for (int i = 0; i < ${lamps}; i++) {
            vec3 way = bakedLamps[i].xyz - vBakedAt;
            float far = length(way);
            way /= far;
            vec3 arrives = bakedLampLight[i] * saturate(dot(bakedUp, way)) / (far * far);
            // Off, behind the surface, or too far for its highlight to show in
            // the light that is there: nothing below would add to it.
            if (dot(arrives, bakedGrey) * bakedKeen <= bakedHere) continue;
            // In its shadow the map is darker than the lamp alone would make it.
            float seen = smoothstep(0.2, 0.75, bakedHere / (dot(arrives, bakedGrey) + 0.0002));
            // A lamp is not a point: near it, the highlight has its size.
            float soft = min(1.0, material.roughness + bakedLamps[i].w / (far * 3.0));
            // Metal has nothing but its highlights to show for itself.
            reflectedLight.directSpecular += arrives * PI * mix(0.35, 0.9, metalnessFactor) * seen
                * BRDF_GGX(transformDirection(way, viewMatrix), geometry.viewDir, geometry.normal, material.specularColor, material.specularF90, soft);
        }
    }`;

/**
 * The floor's scan: nine boards across, each cut once, this far up the
 * picture. Every board of the room gets a tone of its own, or the same 1.7 m
 * would show thirty times over.
 */
const JOINTS = [
    0.0864, 0.2944, 0.6294, 0.084, 0.3071, 0.6274, 0.8647, 0.0347, 0.6055,
];
/** How bright its grain is on average (linear green), and how matt. */
const BOARDS = { grain: 0.237, roughness: 0.47 };
const PLANKS = /* glsl */ `
    {
        const float joints[9] = float[9](${JOINTS.map(f).join(', ')});
        float board = floor(vUv.x * 9.0);
        float plank = floor(vUv.y - joints[int(mod(board, 9.0))]);
        vec2 own = fract(sin(board * vec2(12.9898, 39.3461) + plank * vec2(78.233, 11.1351)) * 43758.5453);
        diffuseColor.rgb *= (0.87 + 0.24 * own.x) * (1.0 + (own.y - 0.5) * vec3(0.07, 0.0, -0.09));
    }`;
/** Limewash: soft clouds in the paint, 3.4 m to a repeat (one read). */
const CLOUDS = /* glsl */ `
    {
        // Along whichever wall this is; the ceiling lies in x and z.
        vec2 spot = vec2(vBakedAt.x + vBakedAt.z, vBakedAt.y > ${f(SHELL.y[1] - 5)} ? vBakedAt.x : vBakedAt.y);
        float cloud = texture2D(bakedClouds, spot / ${f(3.4 * 3300)}).r / 0.752;
        diffuseColor.rgb *= cloud;
        // Thicker lime is chalkier.
        bakedChalk = 0.4 + 0.6 * cloud;
    }`;

/**
 * three.js's reflections, but only where they show: matt things (most of the
 * room: cloth, walls, ceiling) give back the light around them instead.
 */
const mirrored = THREE.ShaderChunk.lights_fragment_maps
    .replace('iblIrradiance += getIBLIrradiance( geometry.normal );', '')
    .replace(
        'radiance += getIBLRadiance( geometry.viewDir, geometry.normal, material.roughness );',
        `float bakedMatt = smoothstep(0.78, 0.9, material.roughness);
        radiance = baked.rgb;
        if (bakedMatt < 1.0) radiance = mix(getIBLRadiance(geometry.viewDir, geometry.normal, material.roughness), radiance, bakedMatt);`,
    );

/** Lights three.js would loop over: none of them reach a traced surface. */
const unlit = (chunk: string) =>
    chunk.replace(/NUM_(DIR|POINT|SPOT|HEMI|RECT_AREA)_LIGHTS/g, '0');

/** Where a material finds its light. */
type Source = 'floor' | 'walls' | 'trim' | 'page' | 'air';

export default class BakedLight {
    targets: Record<Sheet, THREE.WebGLRenderTarget>;
    tints = TILES.map(() => new THREE.Color(0));
    uniforms = {
        bakedRoom: { value: null as THREE.Texture | null },
        bakedThings: { value: null as THREE.Texture | null },
        bakedWindow: { value: new THREE.Color(0) },
        bakedScreen: { value: new THREE.Color(0) },
        bakedLamps: {
            value: SHINING.map(
                ({ lamp }) => new THREE.Vector4(...lamp.at, lamp.radius),
            ),
        },
        bakedLampLight: { value: SHINING.map(() => new THREE.Color(0)) },
        bakedClouds: { value: null as THREE.Texture | null },
    };
    /** Every lamp, for the tracer. */
    readonly lamps = LAMPS;
    /** And where its walls open and change colour. */
    readonly shell = {
        openings: {
            window: around(
                WINDOW.z,
                WINDOW.w,
                WINDOW.y - WINDOW.h / 2,
                WINDOW.h,
            ),
            door: around(DOOR.z, DOOR.w, SHELL.y[0], DOOR.top - SHELL.y[0]),
        },
        rail: RAIL,
    };
    /** What to send to the GPU ahead of time. */
    readonly pictures: THREE.Texture[];
    /** One line per piece: what stood where when the light was traced. */
    plan: string[] = [];
    private scenes: Record<Sheet, THREE.Scene>;
    private camera = new THREE.Camera();
    private stale = true;
    private dressed = new Map<string, THREE.Material>();

    /**
     * Null where the device can't hold the pictures, or one didn't arrive
     * (Resources puts a 1×1 data texture in its place): the lights stay live.
     */
    static create(
        renderer: THREE.WebGLRenderer,
        room?: THREE.Texture,
        things?: THREE.Texture,
        plain = false,
    ) {
        const { isWebGL2, maxTextureSize } = renderer.capabilities ?? {};
        const halfFloat = [
            'EXT_color_buffer_float',
            'EXT_color_buffer_half_float',
        ];
        const arrived = (picture?: THREE.Texture) =>
            !!picture && !(picture as THREE.DataTexture).isDataTexture;
        return arrived(room) &&
            arrived(things) &&
            isWebGL2 &&
            maxTextureSize >= SHEETS.things.columns * THINGS.width &&
            halfFloat.some((name) => renderer.extensions.has(name))
            ? new BakedLight(
                  room!,
                  things!,
                  maxTextureSize < SHEETS.things.rows * THINGS.height,
                  plain,
              )
            : null;
    }

    /**
     * `plain` guesses the relief and leaves out all glints but the reading
     * lamp's: phones, and the low tier. Most of the screen is cloth and wall, and a phone's GPU pays
     * for the whole shader on every pixel, taken branch or not.
     */
    constructor(
        room: THREE.Texture,
        things: THREE.Texture,
        tooTall = false,
        private plain = false,
    ) {
        const pictures = { room, things };
        this.pictures = tooTall ? [room] : [room, things];
        this.targets = {} as Record<Sheet, THREE.WebGLRenderTarget>;
        this.scenes = {} as Record<Sheet, THREE.Scene>;
        for (const sheet of ['room', 'things'] as const) {
            const atlas = pictures[sheet];
            const { width, height, columns, rows } = SHEETS[sheet];
            // The room's square roots have 16 bits, in red and green: 8 leave
            // steps on a smooth wall. Cloth and grain hide them.
            atlas.format = sheet === 'room' ? THREE.RGFormat : THREE.RedFormat;
            atlas.encoding = THREE.LinearEncoding;
            atlas.flipY = false;
            atlas.generateMipmaps = false;
            atlas.minFilter = THREE.LinearFilter;
            atlas.needsUpdate = true;
            this.targets[sheet] = new THREE.WebGLRenderTarget(width, height, {
                // Half floats keep a dim wall free of banding.
                type: THREE.HalfFloatType,
                depthBuffer: false,
                generateMipmaps: false,
            });
            const quad = new THREE.Mesh(
                new THREE.PlaneGeometry(2, 2),
                new THREE.ShaderMaterial({
                    depthTest: false,
                    depthWrite: false,
                    toneMapped: false,
                    blending: THREE.NoBlending,
                    uniforms: {
                        atlas: { value: atlas },
                        tints: { value: this.tints },
                    },
                    vertexShader: /* glsl */ `
                        varying vec2 at;
                        void main() {
                            at = position.xy * 0.5 + 0.5;
                            gl_Position = vec4(position.xy, 0.0, 1.0);
                        }`,
                    // Tiles hold square roots: bits spent in the shadows.
                    // The last is how open each spot is: kept as alpha.
                    fragmentShader: /* glsl */ `
                        uniform sampler2D atlas;
                        uniform vec3 tints[${TILES.length}];
                        varying vec2 at;
                        void main() {
                            vec3 sum = vec3(0.0);
                            float v = 0.0;
                            for (int i = 0; i < ${TILES.length}; i++) {
                                // A light that is off needs no reading.
                                if (i < ${TILES.length - 1} && tints[i] == vec3(0.0)) continue;
                                vec2 tile = vec2(float(i % ${columns}), float(i / ${columns}));
                                v = ${
                                    sheet === 'room'
                                        ? `dot(texture2D(atlas, (tile + at) / vec2(${f(columns)}, ${f(rows)})).rg, vec2(256.0, 1.0) / 257.0)`
                                        : `texture2D(atlas, (tile + at) / vec2(${f(columns)}, ${f(rows)})).r`
                                };
                                v *= v;
                                sum += tints[i] * v;
                            }
                            gl_FragColor = vec4(sum, v);
                        }`,
                }),
            );
            if (tooTall && sheet === 'things') this.halve(quad.material, atlas);
            quad.frustumCulled = false;
            this.scenes[sheet] = new THREE.Scene().add(quad);
        }
        this.uniforms.bakedRoom.value = this.targets.room.texture;
        this.uniforms.bakedThings.value = this.targets.things.texture;
    }

    /**
     * Chrome on Android 13 and older stops at 4096 pixels; the things are
     * 5073 tall. There the same pixels go up as two textures, rows 0 and 1
     * and row 2, one after the other through one canvas that is let go.
     */
    private halve(material: THREE.ShaderMaterial, atlas: THREE.Texture) {
        const [upper, lower] = [atlas.clone(), atlas.clone()];
        material.uniforms.atlas.value = upper;
        material.uniforms.lower = { value: lower };
        material.fragmentShader = material.fragmentShader
            .replace(/texture2D\(atlas, /g, 'halves(')
            .replace(
                'uniform sampler2D atlas;',
                /* glsl */ `uniform sampler2D atlas;
                        uniform sampler2D lower;
                        vec4 halves(vec2 at) {
                            float row = at.y * ${f(SHEETS.things.rows)};
                            return row < 2.0
                                ? texture2D(atlas, vec2(at.x, row / 2.0))
                                : texture2D(lower, vec2(at.x, row - 2.0));
                        }`,
            );
        this.upload = (renderer) => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d')!;
            for (const [half, from, rows] of [
                [upper, 0, 2],
                [lower, 2, 1],
            ] as const) {
                canvas.width = SHEETS.things.columns * THINGS.width;
                canvas.height = rows * THINGS.height;
                ctx.drawImage(atlas.image, 0, -from * THINGS.height);
                half.image = canvas;
                half.needsUpdate = true;
                renderer.initTexture(half);
            }
            canvas.width = canvas.height = 0;
        };
    }
    private upload: ((renderer: THREE.WebGLRenderer) => void) | undefined;
    private uploaded = false;

    /** The limewash on the walls (scripts/assets/textures.py). */
    clouds(texture: THREE.Texture) {
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.encoding = THREE.sRGBEncoding;
        texture.anisotropy = 4;
        this.pictures.push(texture);
        this.uniforms.bakedClouds.value = texture;
    }

    /** One light's colour and strength; the maps are redone at `render`. */
    set(tile: BakedTile, color: THREE.Color, strength: number) {
        const tint = this.tints[TILES.indexOf(tile)];
        const { r, g, b } = tint;
        tint.copy(color).multiplyScalar(
            Math.max(0, strength) * (WHITE[tile] ?? 1),
        );
        if (tint.r === r && tint.g === g && tint.b === b) return;
        this.stale = true;
        SHINING.forEach((shining, i) => {
            if (shining.tile === tile)
                this.uniforms.bakedLampLight.value[i]
                    .copy(color)
                    .multiplyScalar(Math.max(0, strength) * shining.lamp.power);
        });
    }

    /** Ask for the maps' shaders, and with them whatever else draws light. */
    compile(renderer: THREE.WebGLRenderer, others: () => void) {
        // What a shader writes to is part of it.
        renderer.setRenderTarget(this.targets.room);
        try {
            for (const scene of Object.values(this.scenes))
                renderer.compile(scene, this.camera);
            others();
        } finally {
            renderer.setRenderTarget(null);
        }
    }

    /** Redo the maps if a light changed; whether they were. */
    render(renderer: THREE.WebGLRenderer) {
        if (!this.stale) return false;
        this.stale = false;
        if (!this.uploaded) this.upload?.(renderer);
        this.uploaded = true;
        const before = renderer.getRenderTarget();
        for (const sheet of ['room', 'things'] as const) {
            renderer.setRenderTarget(this.targets[sheet]);
            renderer.render(this.scenes[sheet], this.camera);
        }
        renderer.setRenderTarget(before);
        return true;
    }

    /** The GPU lost its memory: the maps have to be drawn again. */
    restore() {
        this.stale = true;
        this.uploaded = false;
    }

    /** The lit shell by itself, for the room's reflections (RoomReflection.ts). */
    shellPicture() {
        const [x0, x1] = SHELL.x,
            [y0, y1] = SHELL.y,
            [z0, z1] = SHELL.z;
        return new THREE.ShaderMaterial({
            side: THREE.BackSide,
            toneMapped: false,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                varying vec3 at;
                varying vec3 facing;
                void main() {
                    at = (modelMatrix * vec4(position, 1.0)).xyz;
                    facing = normal;
                    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform sampler2D bakedRoom;
                varying vec3 at;
                varying vec3 facing;
                void main() {
                    float across = (at.x - ${f(x0)}) / ${f(x1 - x0)};
                    float along = (at.z - ${f(z0)}) / ${f(z1 - z0)};
                    float down = 1.0 - (at.y - ${f(y0)}) / ${f(y1 - y0)};
                    vec4 area; vec2 st;
                    vec3 paint = at.y < ${f(RAIL)} ? ${vec(PAINT.below)} : ${vec(PAINT.above)};
                    if (facing.y < -0.5) { area = ${rect('floor')}; st = vec2(across, along); paint = ${vec(PAINT.floor)}; }
                    else if (facing.y > 0.5) { area = ${rect('ceiling')}; st = vec2(across, along); paint = ${vec(PAINT.ceiling)}; }
                    else if (facing.z < -0.5) { area = ${rect('back')}; st = vec2(across, down); }
                    else if (facing.z > 0.5) { area = ${rect('front')}; st = vec2(across, down); }
                    else if (facing.x < -0.5) { area = ${rect('left')}; st = vec2(along, down); }
                    else {
                        area = ${rect('right')}; st = vec2(along, down);
                        // The doorway has the light of the wall around it.
                        if (abs(at.z - ${f(DOOR.z)}) < ${f(DOOR.w / 2)} && at.y < ${f(DOOR.top)}) paint = ${vec(PAINT.door)};
                    }
                    gl_FragColor = vec4(texture2D(bakedRoom, area.xy + clamp(st, 0.0, 1.0) * area.zw).rgb * paint, 1.0);
                }`,
        });
    }

    /**
     * Light everything under `root`. Pieces marked `userData.page` get a
     * page of the light map; meshes marked `userData.shell` lie on the floor
     * or a wall and share its light; the rest takes the light in the air
     * around it. So does whatever glows: it stands aside for the real lamp
     * when the light is traced, and its page would be black. Run once, when
     * the room is furnished.
     */
    furnish(root: THREE.Object3D) {
        root.updateMatrixWorld(true);
        const pieces: { root: THREE.Object3D; meshes: THREE.Mesh[] }[] = [];
        root.traverse((object) => {
            if (!object.userData.page) return;
            const meshes: THREE.Mesh[] = [];
            // A piece inside another (books in their case) has its own page,
            // or none (`null`: slats finer than a pixel).
            const gather = (part: THREE.Object3D) => {
                if (part !== object && part.userData.page !== undefined) return;
                const mesh = part as THREE.Mesh;
                if (mesh.isMesh && lightUv(mesh) && !glows(mesh))
                    meshes.push(mesh);
                part.children.forEach(gather);
            };
            gather(object);
            if (meshes.length && meshes.every(fits))
                pieces.push({ root: object, meshes });
        });
        const sized = pieces
            .map((piece) => ({
                ...piece,
                area: squareMetres(
                    piece.meshes.reduce((sum, mesh) => sum + areaOf(mesh), 0),
                ),
            }))
            .filter(({ area }) => area >= SMALLEST)
            .map((piece) => ({
                ...piece,
                area: piece.area * (SHARE[piece.root.name] ?? 1),
            }));
        const pages = layPages(sized.map(({ area }) => area));
        this.plan = sized.map(({ root: piece }, i) => {
            const { x, y, size } = pages[i];
            const at = piece.getWorldPosition(new THREE.Vector3());
            return `${piece.name || piece.parent?.name} ${x},${y},${size} @${[at.x, at.y, at.z].map((v) => Math.round(v / 10) * 10)}`;
        });
        const paged = new Set<THREE.Mesh>();
        sized.forEach(({ meshes }, i) => {
            const { x, y, size } = pages[i];
            for (const mesh of meshes) {
                const uv = lightUv(mesh)!;
                const page = new Float32Array(uv.count * 2);
                for (let k = 0; k < uv.count; k++) {
                    page[k * 2] = (x + uv.getX(k) * size) / THINGS.width;
                    page[k * 2 + 1] = (y + uv.getY(k) * size) / THINGS.height;
                }
                // Copies of a model share everything but their page.
                const geometry = new THREE.BufferGeometry();
                geometry.index = mesh.geometry.index;
                for (const name of Object.keys(mesh.geometry.attributes))
                    if (name !== 'uv2')
                        geometry.setAttribute(
                            name,
                            mesh.geometry.attributes[name],
                        );
                geometry.setAttribute(
                    'page',
                    new THREE.BufferAttribute(page, 2),
                );
                geometry.boundingBox = mesh.geometry.boundingBox;
                geometry.boundingSphere = mesh.geometry.boundingSphere;
                mesh.geometry = geometry;
                paged.add(mesh);
            }
        });
        root.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const source: Source =
                mesh.userData.shell ?? (paged.has(mesh) ? 'page' : 'air');
            this.apply(mesh, source, !!mesh.userData.varnish);
        });
    }

    /** Light one mesh from the maps instead of the room's lights. */
    apply(mesh: THREE.Mesh, source: Source, varnish = false) {
        mesh.receiveShadow = mesh.castShadow = false;
        // After the furniture, which hides much of them: three.js sorts by
        // material before depth, so they would often be drawn for nothing.
        if (source === 'floor' || source === 'walls' || source === 'trim')
            mesh.renderOrder = 0.5;
        const dress = (raw: THREE.Material) => {
            if (!(raw instanceof THREE.MeshStandardMaterial)) return raw;
            // Grooves and tufts too fine for a phone, each a shader more.
            if (this.plain) raw.bumpMap = null;
            const material =
                (source === 'air' || (source === 'floor' && !varnish)) &&
                !(mesh as THREE.SkinnedMesh).isSkinnedMesh
                    ? alike(raw, mesh, this.plain)
                    : raw;
            const key = `${material.uuid}|${source}|${varnish}`;
            let lit = this.dressed.get(key);
            if (!lit) {
                // The first user keeps the material itself: code that holds
                // on to it (the record's colour, a lamp's glow) still works.
                const taken = material.userData.baked;
                lit = taken ? clone(material) : material;
                lit.userData.baked = source;
                this.patch(
                    lit as THREE.MeshStandardMaterial,
                    source,
                    varnish,
                    taken
                        ? (material.userData.before as Before)
                        : {
                              compile: material.onBeforeCompile,
                              key: material.customProgramCacheKey,
                          },
                );
                this.dressed.set(key, lit);
            }
            return lit;
        };
        mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(dress)
            : dress(mesh.material);
    }

    /** The light of the first of them, for a batch of many finishes. */
    mixed(material: THREE.MeshStandardMaterial) {
        this.patch(material, material.userData.baked, false, {
            compile: material.onBeforeCompile,
            key: material.customProgramCacheKey,
        });
    }

    private patch(
        material: THREE.MeshStandardMaterial,
        source: Source,
        varnish: boolean,
        before: Before,
    ) {
        material.userData.before = before;
        // Dark, smooth gradients band in 8 bits without it.
        material.dithering = true;
        material.envMapIntensity = material.userData.reflect ?? 1;
        const [x0, x1] = SHELL.x,
            [y0, y1] = SHELL.y,
            [z0, z1] = SHELL.z;
        const across = `(vBakedAt.x - ${f(x0)}) / ${f(x1 - x0)}`;
        const along = `(vBakedAt.z - ${f(z0)}) / ${f(z1 - z0)}`;
        const down = `1.0 - (vBakedAt.y - ${f(y0)}) / ${f(y1 - y0)}`;
        const place: Partial<Record<Source, string>> = {
            floor: `vBakedArea = ${rect('floor')}; vBakedUv = vec2(${across}, ${along});`,
            walls: `vec3 facing = mat3(modelMatrix) * objectNormal;
                if (abs(facing.y) > 0.8) { vBakedArea = ${rect('ceiling')}; vBakedUv = vec2(${across}, ${along}); }
                else if (abs(facing.z) > 0.5) { vBakedArea = facing.z > 0.0 ? ${rect('back')} : ${rect('front')}; vBakedUv = vec2(${across}, ${down}); }
                else { vBakedArea = facing.x > 0.0 ? ${rect('left')} : ${rect('right')}; vBakedUv = vec2(${along}, ${down}); }`,
            page: 'vBakedUv = page;',
        };
        const shell =
            source === 'floor' || source === 'walls' || source === 'trim';
        const relief = !!(material.normalMap || material.bumpMap);
        const boards = varnish && !!material.map;
        const clouds = source === 'walls' && !!this.uniforms.bakedClouds.value;
        if (source === 'walls' && material.normalMap)
            material.normalScale.setScalar(1.1);
        // Dark pores are rough, clear wood is smooth: a wood's own picture
        // says where, so a roughness map would be a read for nothing.
        const grain: number = material.map
            ? boards
                ? BOARDS.grain
                : (material.userData.grain ?? 0)
            : 0;
        if (boards) material.roughness = BOARDS.roughness;
        // A lamp seen through its shade is brightest where the bulb is, a
        // bulb in its middle; the hall behind reeded glass is neither.
        const glow = !material.emissive.getHex()
            ? ''
            : material.userData.shade
              ? 'shade'
              : material.name === 'bulb'
                ? 'bulb'
                : '';
        // In a batch of many finishes each corner has its own.
        const { mixed } = material.userData;
        const pores = mixed ? 'vFinish.z' : 'bakedGrain';
        // Clamped here, not per corner: walls and floor run on past the room.
        const read =
            source === 'trim'
                ? 'bakedTrim(vBakedAt)'
                : shell
                  ? 'texture2D(bakedRoom, vBakedArea.xy + clamp(vBakedUv, 0.0, 1.0) * vBakedArea.zw)'
                  : source === 'page'
                    ? 'texture2D(bakedThings, vBakedUv)'
                    : 'bakedAir(vBakedAt + bakedFlat * 330.0, bakedUp)';
        material.onBeforeCompile = (shader, renderer) => {
            before.compile?.call(material, shader, renderer);
            Object.assign(shader.uniforms, this.uniforms, {
                bakedGrain: { value: grain },
                bakedShade: { value: material.userData.shade ?? null },
            });
            const varyings = `
                varying vec3 vBakedAt;
                ${source === 'air' || source === 'trim' ? '' : 'varying vec2 vBakedUv;'}
                ${source === 'floor' || source === 'walls' ? 'varying vec4 vBakedArea;' : ''}`;
            shader.vertexShader = shader.vertexShader
                .replace(
                    '#include <common>',
                    `#include <common>
                    ${source === 'page' ? 'attribute vec2 page;' : ''}
                    ${varyings}`,
                )
                .replace(
                    '#include <project_vertex>',
                    `#include <project_vertex>
                    {
                        vBakedAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
                        ${place[source] ?? ''}
                    }`,
                );
            shader.fragmentShader = shader.fragmentShader
                .replace(
                    '#include <common>',
                    `#include <common>
                    uniform sampler2D bakedRoom;
                    uniform vec3 bakedWindow;
                    uniform vec3 bakedScreen;
                    uniform vec4 bakedLamps[${SHINING.length}];
                    uniform vec3 bakedLampLight[${SHINING.length}];
                    ${clouds ? 'uniform sampler2D bakedClouds; float bakedChalk;' : ''}
                    uniform float bakedGrain;
                    ${glow === 'shade' ? 'uniform vec2 bakedShade;' : ''}
                    ${varyings}
                    ${THROUGH_AIR}
                    ${source === 'trim' ? TRIM : ''}
                    ${varnish ? REFLECTIONS : ''}`,
                )
                .replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                    ${boards ? PLANKS : ''}
                    ${clouds ? CLOUDS : ''}`,
                )
                .replace(
                    '#include <roughnessmap_fragment>',
                    `#include <roughnessmap_fragment>
                    #ifdef USE_MAP
                    if (${pores} > 0.0) roughnessFactor *= clamp(1.9 - 0.9 * sampledDiffuseColor.g / ${pores}, 0.7, 1.5);
                    #endif
                    ${clouds ? 'roughnessFactor *= bakedChalk;' : ''}`,
                )
                .replace(
                    '#include <emissivemap_fragment>',
                    `#include <emissivemap_fragment>
                    ${
                        glow
                            ? `float bakedFacing = abs(dot(geometryNormal, normalize(vViewPosition)));
                    totalEmissiveRadiance *= ${
                        glow === 'shade'
                            ? `mix(0.3, 1.25, bakedFacing * bakedFacing * exp(-pow((vBakedAt.y - bakedShade.x) / bakedShade.y, 2.0)))`
                            : 'mix(0.5, 1.15, bakedFacing)'
                    };`
                            : ''
                    }`,
                )
                .replace(
                    '#include <lights_fragment_begin>',
                    `${unlit(THREE.ShaderChunk.lights_fragment_begin)}
                    vec3 bakedUp = inverseTransformDirection(normal, viewMatrix);
                    vec3 bakedFlat = inverseTransformDirection(geometryNormal, viewMatrix);
                    vec4 baked = ${read};
                    ${
                        source === 'page'
                            ? `// A sliver between two cushions or drawers can be too thin
                    // for a pixel: black, unless the air lends it some light.
                    float bakedLost = 1.0 - smoothstep(0.0, 0.06, baked.a);
                    if (bakedLost > 0.0) baked.rgb = max(baked.rgb, 0.3 * bakedLost * bakedAir(vBakedAt + bakedFlat * 330.0, bakedFlat).rgb);`
                            : ''
                    }
                    ${
                        !relief || source === 'air'
                            ? ''
                            : this.plain
                              ? `// Light comes from above, near enough, or from the room's
                    // middle: no reads, where a phone would feel twelve more.
                    baked.rgb *= clamp(1.0 + dot(bakedUp - bakedFlat, vec3(0.0, 0.9, 0.0) - 0.6 * sign(vBakedAt) * vec3(1.0, 0.0, 1.0)), 0.45, 1.7);`
                              : `// The map knows how much light arrives, the air which way it comes:
                    // together they show the weave and the grain.
                    // Far off, or on a smooth stretch, there is none to show.
                    if (dot(bakedUp, bakedFlat) < 0.9999) {
                        vec2 bakedWeave = bakedBoth(vBakedAt + bakedFlat * 330.0, bakedUp, bakedFlat) + 0.004;
                        baked.rgb *= clamp(bakedWeave.x / bakedWeave.y, 0.45, 1.7);
                    }`
                    }
                    ${
                        source === 'floor' || source === 'page'
                            ? `// Right where two things meet it is darker than the map has pixels for.
                    baked.rgb *= mix(${source === 'floor' ? '0.72' : '0.85'}, 1.0, smoothstep(0.0, 0.6, baked.a));`
                            : ''
                    }`,
                )
                .replace(
                    '#include <lights_fragment_maps>',
                    `${mirrored}
                    iblIrradiance = baked.rgb * PI;
                    // Deep in a shelf or under a table there is no view of
                    // the room to reflect, only the gloom around.
                    float bakedOpen = smoothstep(0.0, 0.75, baked.a);
                    radiance = mix(baked.rgb * 0.25, radiance, bakedOpen);
`,
                );
            // Matt ones skip it as they run: one shader fewer to build.
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                    #ifndef USE_ROUGHNESSMAP
                    if (${mixed ? 'vFinish.x' : 'roughness'} < 0.9)
                    #endif
                    ${glints(this.plain ? 1 : SHINING.length)}`,
            );
            if (varnish)
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <lights_fragment_end>',
                    `#include <lights_fragment_end>
                    {
                        vec3 bakedEye = normalize(vBakedAt - cameraPosition);
                        // The grain breaks the reflection up a little.
                        vec3 bakedMirror = normalize(mix(vec3(0.0, 1.0, 0.0), bakedUp, 0.5));
                        float bakedGraze = pow(1.0 - clamp(-bakedEye.y, 0.0, 1.0), 5.0);
                        reflectedLight.indirectSpecular += bakedReflections(vBakedAt, reflect(bakedEye, bakedMirror)) * (0.04 + 0.6 * bakedGraze) * bakedOpen
                            * clamp(1.6 - 1.4 * roughnessFactor, 0.3, 1.0);
                    }`,
                );
        };
        const own = `${source}:${varnish}:${relief}:${this.plain}:${boards}:${clouds}:${glow}`;
        material.customProgramCacheKey = () =>
            `${before.key?.call(material) ?? ''}|baked:${own}`;
        material.needsUpdate = true;
    }
}

interface Before {
    compile?: THREE.Material['onBeforeCompile'];
    key?: () => string;
}

/** One pixel, for a picture a scan does not have. */
const blank = (color: number[], encoding: THREE.TextureEncoding) => {
    const texture = new THREE.DataTexture(new Uint8Array(color), 1, 1);
    texture.encoding = encoding;
    texture.needsUpdate = true;
    return texture;
};
const ONES = [255, 255, 255, 255];
let blanks: Record<string, THREE.Texture> | undefined;

/**
 * Scans and small things come with every mix of pictures, and each mix is
 * another shader for a first visitor to wait for. With blanks for what they
 * lack, the solid ones all share one, and the clear ones another. Lamps and
 * the furniture (Utils/StaticBatch.ts mixes it) have their own.
 */
function alike(
    material: THREE.MeshStandardMaterial,
    mesh: THREE.Mesh,
    phone: boolean,
) {
    // A vase's far side, seen down its neck: not on a phone.
    if (phone && !material.alphaTest) material.side = THREE.FrontSide;
    if (
        material.bumpMap ||
        material.vertexColors ||
        material.userData.finish ||
        material.alphaTest ||
        material.side !== THREE.FrontSide
    )
        return material;
    let plain = material;
    if (material instanceof THREE.MeshPhysicalMaterial) {
        plain =
            material.userData.plain ??
            THREE.MeshStandardMaterial.prototype.copy.call(
                new THREE.MeshStandardMaterial(),
                material,
            );
        material.userData.plain = plain;
    }
    blanks ??= {
        map: blank(ONES, THREE.sRGBEncoding),
        emissiveMap: blank(ONES, THREE.sRGBEncoding),
        roughnessMap: blank(ONES, THREE.LinearEncoding),
        metalnessMap: blank(ONES, THREE.LinearEncoding),
        normalMap: blank([128, 128, 255, 255], THREE.LinearEncoding),
    };
    for (const name of Object.keys(blanks) as (keyof typeof blanks)[])
        (plain as unknown as Record<string, THREE.Texture>)[name] ??=
            blanks[name];
    // The traced light has these shadows.
    plain.aoMap = null;
    mesh.geometry.deleteAttribute('tangent');
    return plain;
}

/** `Material.copy` leaves the shader hooks behind. */
function clone(material: THREE.MeshStandardMaterial) {
    const copy = material.clone();
    copy.userData = { ...material.userData };
    return copy;
}

/** A bulb, a lampshade, lit glass; switched on or not. */
const glows = (mesh: THREE.Mesh) =>
    [mesh.material]
        .flat()
        .some((material) =>
            (material as THREE.MeshStandardMaterial).emissive?.getHex(),
        );

/** The unwrap a mesh's page is drawn from. */
function lightUv(mesh: THREE.Mesh) {
    const { uv, uv2 } = mesh.geometry.attributes;
    let from = mesh as THREE.Object3D | null;
    while (from && !from.userData.page) from = from.parent;
    // Most scans have one unwrap for everything; the rest a second for the
    // light.
    return (from?.userData.page === 'uv' ? (uv2 ?? uv) : uv2) as
        | THREE.BufferAttribute
        | undefined;
}

/** False for a scan whose cloth repeats: its unwrap is no page. */
function fits(mesh: THREE.Mesh) {
    const uv = lightUv(mesh)!;
    for (let i = 0; i < uv.count; i++)
        for (const v of [uv.getX(i), uv.getY(i)])
            if (v < -0.01 || v > 1.01) return false;
    return true;
}

function areaOf(mesh: THREE.Mesh) {
    const { position } = mesh.geometry.attributes;
    const { index } = mesh.geometry;
    const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
    const count = index ? index.count : position.count;
    // Corners are shared: place each once.
    const placed = new Float64Array(position.count * 3);
    for (let i = 0; i < position.count; i++)
        a.fromBufferAttribute(position, i)
            .applyMatrix4(mesh.matrixWorld)
            .toArray(placed, i * 3);
    const at = (v: THREE.Vector3, i: number) =>
        v.fromArray(placed, (index ? index.getX(i) : i) * 3);
    let sum = 0;
    for (let i = 0; i < count; i += 3) {
        at(a, i);
        b.subVectors(at(b, i + 1), a);
        c.subVectors(at(c, i + 2), a);
        sum += b.cross(c).length() / 2;
    }
    return sum;
}
