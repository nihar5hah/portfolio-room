import * as THREE from 'three';

/**
 * Path-traced light for the room's shell (floor, walls, ceiling, rugs).
 *
 * Each light in the room was traced on its own in Blender, with soft shadows
 * and bounces, into one grey tile of `static/room/light-atlas.webp`
 * (scripts/bake-light.py). Here the tiles are tinted, weighted and added up
 * into a single light map, and only when the lighting changes: a lamp
 * clicked, Good Night, the time of day. The shell then reads that one map
 * instead of running every light for every pixel, which is both the better
 * picture and the cheaper one (docs/LIGHTING.md).
 *
 * Move or add furniture and its shadow stays behind until the light is baked
 * again.
 */
const TILES = [
    'ceiling',
    'floorLamp',
    'deskLamp',
    'picture',
    'cove',
    'bedStrip',
    'tv',
    'neon',
    'sky',
    'sunLow',
    'sunMid',
    'fill',
] as const;
export type BakedTile = (typeof TILES)[number];

const COLUMNS = 3;
const ROWS = 4;
/** One tile, and where each surface sits in it (pixels, from the top left). */
const TILE = { width: 1024, height: 704 };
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

const rect = (name: keyof typeof RECTS) => {
    const [x, y, w, h] = RECTS[name];
    // Half a pixel in, so filtering never reaches a neighbouring surface.
    return `vec4(${[
        (x + 0.5) / TILE.width,
        (y + 0.5) / TILE.height,
        (w - 1) / TILE.width,
        (h - 1) / TILE.height,
    ]
        .map((v) => v.toFixed(6))
        .join(', ')})`;
};
const f = (v: number) => v.toFixed(1);

/** Things bright enough to show in the floor's varnish. */
const REFLECTIONS = /* glsl */ `
    // A lit rectangle seen in the floor, softer the further it is.
    float bakedPane(vec2 hit, vec2 centre, vec2 size, float blur) {
        vec2 d = abs(hit - centre) - size;
        vec2 edge = 1.0 - smoothstep(vec2(-blur), vec2(blur), d);
        return edge.x * edge.y;
    }
    vec3 bakedReflections(vec3 p, vec3 ray) {
        vec3 sum = vec3(0.0);
        if (ray.x < -0.02) {
            float t = (-17900.0 - p.x) / ray.x;
            vec3 hit = p + ray * t;
            sum += bakedWindow * bakedPane(hit.zy, vec2(6200.0, 2900.0), vec2(3450.0, 2700.0), 260.0 + t * 0.12);
        }
        if (ray.z > 0.02) {
            float t = (18000.0 - p.z) / ray.z;
            vec3 hit = p + ray * t;
            // The media console stands in front of the lower rays.
            float over = p.y + ray.y * (16225.0 - p.z) / ray.z;
            sum += bakedScreen * bakedPane(hit.xy, vec2(0.0, 1900.0), vec2(4400.0, 2400.0), 260.0 + t * 0.12)
                * smoothstep(-1900.0, -900.0, over);
        }
        return sum;
    }`;

/** Lights three.js would loop over: none of them reach the shell. */
const unlit = (chunk: string) =>
    chunk.replace(/NUM_(DIR|POINT|SPOT|HEMI|RECT_AREA)_LIGHTS/g, '0');

export default class BakedLight {
    target: THREE.WebGLRenderTarget;
    tints = TILES.map(() => new THREE.Color(0));
    uniforms = {
        bakedMap: { value: null as THREE.Texture | null },
        bakedWindow: { value: new THREE.Color(0) },
        bakedScreen: { value: new THREE.Color(0) },
    };
    private scene = new THREE.Scene();
    private camera = new THREE.Camera();
    private stale = true;

    /**
     * Null where the device can't hold the atlas, or it didn't arrive
     * (Resources puts a 1×1 data texture in its place): the lights stay live.
     */
    static create(renderer: THREE.WebGLRenderer, atlas?: THREE.Texture) {
        const { isWebGL2, maxTextureSize } = renderer.capabilities ?? {};
        const halfFloat = [
            'EXT_color_buffer_float',
            'EXT_color_buffer_half_float',
        ];
        return atlas &&
            !(atlas as THREE.DataTexture).isDataTexture &&
            isWebGL2 &&
            maxTextureSize >= COLUMNS * TILE.width &&
            halfFloat.some((name) => renderer.extensions.has(name))
            ? new BakedLight(atlas)
            : null;
    }

    constructor(atlas: THREE.Texture) {
        atlas.format = THREE.RedFormat;
        atlas.encoding = THREE.LinearEncoding;
        atlas.flipY = false;
        atlas.generateMipmaps = false;
        atlas.minFilter = THREE.LinearFilter;
        atlas.needsUpdate = true;
        this.target = new THREE.WebGLRenderTarget(TILE.width, TILE.height, {
            // Half floats keep a dim wall free of banding.
            type: THREE.HalfFloatType,
            depthBuffer: false,
            generateMipmaps: false,
        });
        this.uniforms.bakedMap.value = this.target.texture;
        this.scene.add(
            new THREE.Mesh(
                new THREE.PlaneGeometry(2, 2),
                new THREE.ShaderMaterial({
                    depthTest: false,
                    depthWrite: false,
                    toneMapped: false,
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
                    // Tiles hold square roots: 8 bits, spent in the shadows.
                    fragmentShader: /* glsl */ `
                        uniform sampler2D atlas;
                        uniform vec3 tints[${TILES.length}];
                        varying vec2 at;
                        void main() {
                            vec3 sum = vec3(0.0);
                            for (int i = 0; i < ${TILES.length}; i++) {
                                vec2 tile = vec2(float(i % ${COLUMNS}), float(i / ${COLUMNS}));
                                float v = texture2D(atlas, (tile + at) / vec2(${f(COLUMNS)}, ${f(ROWS)})).r;
                                sum += tints[i] * v * v;
                            }
                            gl_FragColor = vec4(sum, 1.0);
                        }`,
                }),
            ),
        );
        (this.scene.children[0] as THREE.Mesh).frustumCulled = false;
    }

    /** One light's colour and strength; the map is redone at `render`. */
    set(tile: BakedTile, color: THREE.Color, strength: number) {
        const tint = this.tints[TILES.indexOf(tile)];
        const { r, g, b } = tint;
        tint.copy(color).multiplyScalar(Math.max(0, strength));
        if (tint.r !== r || tint.g !== g || tint.b !== b) this.stale = true;
    }

    render(renderer: THREE.WebGLRenderer) {
        if (!this.stale) return;
        this.stale = false;
        const before = renderer.getRenderTarget();
        renderer.setRenderTarget(this.target);
        renderer.render(this.scene, this.camera);
        renderer.setRenderTarget(before);
    }

    /** The GPU lost its memory: the map has to be drawn again. */
    restore() {
        this.stale = true;
    }

    /**
     * Light `mesh` from the map instead of the room's lights. A `floor` is
     * anything lying on the ground (rugs too); `varnish` adds the window and
     * the TV mirrored in the boards.
     */
    apply(mesh: THREE.Mesh, surface: 'floor' | 'walls', varnish = false) {
        mesh.receiveShadow = mesh.castShadow = false;
        const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
        for (const material of materials)
            this.patch(material, surface, varnish);
    }

    private patch(
        material: THREE.Material,
        surface: 'floor' | 'walls',
        varnish: boolean,
    ) {
        // Dark, smooth gradients band in 8 bits without it.
        material.dithering = true;
        const [x0, x1] = SHELL.x,
            [y0, y1] = SHELL.y,
            [z0, z1] = SHELL.z;
        const across = `(bakedAt.x - ${f(x0)}) / ${f(x1 - x0)}`;
        const along = `(bakedAt.z - ${f(z0)}) / ${f(z1 - z0)}`;
        const down = `1.0 - (bakedAt.y - ${f(y0)}) / ${f(y1 - y0)}`;
        const place =
            surface === 'floor'
                ? `vec4 area = ${rect('floor')}; vec2 st = vec2(${across}, ${along});`
                : `vec3 facing = mat3(modelMatrix) * objectNormal;
                   vec4 area; vec2 st;
                   if (abs(facing.y) > 0.5) { area = ${rect('ceiling')}; st = vec2(${across}, ${along}); }
                   else if (abs(facing.z) > 0.5) { area = facing.z > 0.0 ? ${rect('back')} : ${rect('front')}; st = vec2(${across}, ${down}); }
                   else { area = facing.x > 0.0 ? ${rect('left')} : ${rect('right')}; st = vec2(${along}, ${down}); }`;
        material.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, this.uniforms);
            shader.vertexShader = shader.vertexShader
                .replace(
                    '#include <common>',
                    `#include <common>
                    varying vec2 vBakedUv;
                    varying vec4 vBakedArea;
                    varying vec3 vBakedAt;`,
                )
                .replace(
                    '#include <project_vertex>',
                    `#include <project_vertex>
                    {
                        vec3 bakedAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
                        ${place}
                        vBakedAt = bakedAt;
                        vBakedArea = area;
                        vBakedUv = st;
                    }`,
                );
            shader.fragmentShader = shader.fragmentShader
                .replace(
                    '#include <common>',
                    `#include <common>
                    uniform sampler2D bakedMap;
                    uniform vec3 bakedWindow;
                    uniform vec3 bakedScreen;
                    varying vec2 vBakedUv;
                    varying vec4 vBakedArea;
                    varying vec3 vBakedAt;
                    ${varnish ? REFLECTIONS : ''}`,
                )
                .replace(
                    '#include <lights_fragment_begin>',
                    `${unlit(THREE.ShaderChunk.lights_fragment_begin)}
                    // Clamped here, not per corner: walls and floor run on past the room.
                    // Charcoal paint gives back almost nothing, so walls get more light.
                    vec3 baked = texture2D(bakedMap, vBakedArea.xy + clamp(vBakedUv, 0.0, 1.0) * vBakedArea.zw).rgb${
                        surface === 'walls' ? ' * 2.6' : ''
                    };
                    irradiance += baked * PI;`,
                )
                .replace(
                    '#include <lights_fragment_maps>',
                    // The studio reflections only gleam where there is light.
                    `#include <lights_fragment_maps>
                    iblIrradiance = vec3(0.0);
                    radiance *= min(1.0, dot(baked, vec3(0.6)));`,
                )
                .replace(
                    '#include <lights_fragment_end>',
                    `#include <lights_fragment_end>
                    ${
                        varnish
                            ? `{
                        vec3 bakedEye = normalize(vBakedAt - cameraPosition);
                        // The grain breaks the reflection up a little.
                        vec3 bakedUp = normalize(vec3((diffuseColor.r - diffuseColor.b * 2.0) * 0.12, 1.0, 0.0));
                        float bakedGraze = pow(1.0 - clamp(-bakedEye.y, 0.0, 1.0), 4.0);
                        reflectedLight.indirectSpecular += bakedReflections(vBakedAt, reflect(bakedEye, bakedUp)) * (0.035 + 0.5 * bakedGraze);
                    }`
                            : ''
                    }`,
                );
        };
        material.customProgramCacheKey = () => `baked:${surface}:${varnish}`;
        material.needsUpdate = true;
    }
}
