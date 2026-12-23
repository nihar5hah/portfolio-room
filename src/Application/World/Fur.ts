import * as THREE from 'three';
import type { Tier } from '../Utils/Quality';

/**
 * Begu's coat: shell fur. A stack of thin shells of his body, each a little
 * further out along the hair, and each keeping only the pixels where a
 * strand still reaches that high. The shells share the body's geometry and
 * skeleton, so they follow every clip.
 *
 * Two instanced draw calls: the first only cuts the strands out (depth, no
 * colour), the second lights whatever ended up in front. Lighting then runs
 * once per pixel instead of once per shell.
 *
 * The model carries the plan of the coat per vertex:
 * `furPlan` = dark marking, bare skin, hair length, light that gets in;
 * `furComb` = which way the hair lies, and how grey it is.
 */
export const SHELLS: Record<Tier, number> = { high: 18, medium: 9, low: 0 };

/** Hair length for a full `furPlan.z`, in the mesh's own units. */
const LENGTH = '0.003';

/** A tile of strands gathered in tufts (R), and how each one varies (G). */
function strands() {
    const n = 64;
    const data = new Uint8Array(n * n * n * 2);
    // The same strands every visit.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Tufts: random heights every eighth of the tile, eased in between.
    const c = 8;
    const coarse = Float32Array.from({ length: c * c * c }, random);
    const ease = Float32Array.from({ length: c }, (_, i) => {
        const t = i / c;
        return t * t * (3 - 2 * t);
    });
    for (let z = 0, i = 0; z < n; z++)
        for (let y = 0; y < n; y++) {
            // One row of tufts, already blended across y and z.
            const row = new Float32Array(c + 1);
            for (let k = 0; k < 4; k++) {
                const dy = k & 1,
                    dz = k >> 1;
                const v = ease[y % c],
                    w = ease[z % c];
                const share = (dy ? v : 1 - v) * (dz ? w : 1 - w);
                const from =
                    ((((y >> 3) + dy) % c) + (((z >> 3) + dz) % c) * c) * c;
                for (let x = 0; x <= c; x++)
                    row[x] += coarse[from + (x % c)] * share;
            }
            for (let x = 0; x < n; x++, i += 2) {
                const t = ease[x % c];
                const tuft = row[x >> 3] * (1 - t) + row[(x >> 3) + 1] * t;
                data[i] = (random() * 0.6 + tuft * 0.4) * 255;
                data[i + 1] = random() * 255;
            }
        }
    const texture = new THREE.DataTexture3D(data, n, n, n);
    texture.format = THREE.RGFormat;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    // (These typings have wrapR as a boolean.)
    (texture as { wrapR: unknown }).wrapR = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

const VERTEX = /* glsl */ `
    attribute vec4 furPlan;
    attribute vec4 furComb;
    varying vec3 vFurAt;
    varying vec4 vFurPlan;
    varying vec4 vFurComb;
    varying vec3 vFurLean;
    #ifdef FUR_SHELL
        attribute float furShell;
        uniform float furCount;
        uniform float furPixels;
        uniform vec4 furTune;
        varying float vFurHeight;
        varying float vFurLod;
        varying float vFurFar;
        varying vec2 vFurCut;
        // Both passes must land on exactly the same depth.
        invariant gl_Position;
    #endif`;

const NOISE = /* glsl */ `
    varying vec3 vFurAt;
    varying vec4 vFurPlan;
    varying vec4 vFurComb;
    varying vec3 vFurLean;
    uniform vec4 furTune;
    uniform float furCount;
    uniform float furLids;
    #ifdef FUR_SHELL
        varying float vFurHeight;
        varying float vFurLod;
        varying float vFurFar;
        varying vec2 vFurCut;
    #else
        const float vFurLod = 0.5;
        const float vFurFar = 0.0;
    #endif
    #if __VERSION__ >= 300
        precision mediump sampler3D;
        uniform sampler3D furNoise;
        vec2 furSample(vec3 p, float lod) { return textureLod(furNoise, p, lod).rg; }
    #else
        vec2 furSample(vec3 p, float lod) { return vec2(0.5); }
    #endif
    vec2 furHair = vec2(0.5);
    // Long along the hair, fine across it: back along the body, or down.
    vec2 furStrands(vec3 p, float down) {
        // The muzzle's hair is much finer than the rest.
        p *= furTune.x * (p.y < -1.98 ? 1.9 : 1.0);
        float turn = clamp((down - 0.42) * 6.0, 0.0, 1.0);
        vec2 hair = vec2(0.0);
        if (turn < 1.0) hair += (1.0 - turn) * furSample(vec3(p.x, p.z * 0.94 + p.y * 0.34, (p.y * 0.94 - p.z * 0.34) * furTune.y), vFurLod);
        if (turn > 0.0) hair += turn * furSample(vec3(p.x, p.y * 0.97 + p.z * 0.24, (p.z * 0.97 - p.y * 0.24) * furTune.y) + 0.37, vFurLod);
        // Hairs thinner than a pixel would survive as dark specks. The tile's
        // smaller sizes gather them into tufts a pixel or two wide, paler
        // for the averaging: this gives those their contrast back.
        return 0.5 + (hair - 0.5) * exp2(min(vFurLod, 2.0) * 0.85);
    }
    // How far up a strand reaches here; far off, tufts stir the outline less.
    float furReach(vec2 hair) {
        return 0.5 + (hair.r - 0.5) * mix(1.2, 0.5, vFurFar);
    }`;

/** The first pass: does a strand reach this shell here? */
const CUT = /* glsl */ `
    // A little noise per pixel, so the shells never show as lines.
    float furGrain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (furReach(furStrands(vFurAt, abs(vFurComb.z))) < vFurCut.x + (furGrain - 0.5) * vFurCut.y) discard;
    gl_FragColor = vec4(0.0);
    return;
    #include <clipping_planes_fragment>`;

const COAT = /* glsl */ `
    #include <color_fragment>
    {
        furHair = furStrands(vFurAt, abs(vFurComb.z));
        float reach = furReach(furHair);
        #ifdef FUR_SHELL
            float furH = mix(vFurHeight, 0.85, 0.6 * vFurFar);
        #else
            float furH = 0.0;
        #endif
        // Without shells the body shows the hair's tips, not its roots.
        float furTip = furCount > 0.0 ? furH : 0.8;
        // Markings meet in single hairs, not along a line.
        float furDark = smoothstep(0.36, 0.64, vFurPlan.x + (reach - 0.5) * 0.55);
// Dark guard hairs run pale again at the very tip.
        vec3 furBlack = mix(vec3(0.060, 0.058, 0.060), vec3(0.016, 0.016, 0.018), smoothstep(0.0, 0.7, furTip));
        #ifdef FUR_SHELL
            // Seen edge-on they catch the light: a soft outline, not needles.
            float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
            furBlack += vec3(0.050, 0.048, 0.047) * smoothstep(0.55, 1.0, furTip) * (0.06 + rim * rim);
        #endif
        vec3 furWhite = mix(vec3(0.43, 0.395, 0.345), vec3(0.55, 0.52, 0.475), furHair.g);
        vec3 furGrey = mix(vec3(0.30, 0.262, 0.215), vec3(0.105, 0.098, 0.092), furHair.g);
        vec3 furColor = mix(furWhite, furBlack, furDark);
        furColor = mix(furColor, furGrey, clamp(vFurComb.w * (0.35 + furHair.g * 0.8), 0.0, 1.0));
        furColor *= (0.80 + 0.40 * furHair.g) * (1.0 + (furHair.r - 0.5) * 0.9 * vFurFar);
        // Little light reaches the roots; pale hair passes more of it on.
        float furRoot = mix(0.30, 0.55, 1.0 - furDark);
        furColor *= furCount > 0.0 ? mix(furRoot, 1.0, smoothstep(0.0, 0.85, furH)) : 0.72 + 0.36 * reach;
        vec3 furSkin = vec3(0.020, 0.017, 0.017);
        // His mouth: a soft fold lifting at the corners. The lip above throws
        // its shade on the jaw below, and a crease runs up to the nose.
        float lip = vFurAt.z - 2.385 + 0.006 * smoothstep(-2.32, -2.20, vFurAt.y) - 0.062 * smoothstep(-2.20, -1.98, vFurAt.y);
        float front = smoothstep(-1.96, -2.12, vFurAt.y);
        float crease = smoothstep(0.009, 0.001, abs(vFurAt.x)) * smoothstep(-2.22, -2.28, vFurAt.y) * step(0.0, lip) * smoothstep(0.13, 0.10, lip);
        float shade = lip > 0.0 ? exp(-lip * 95.0) : exp(lip * 26.0);
        furColor *= 1.0 - front * max(0.62 * shade, 0.45 * crease);
        furColor = mix(furColor, vec3(0.045, 0.034, 0.032), front * 0.8 * smoothstep(0.010, 0.002, abs(lip)));
        diffuseColor.rgb = mix(furColor, furSkin, smoothstep(0.25, 0.75, vFurPlan.y)) * mix(0.30, 1.0, vFurPlan.w);
    }`;

/**
 * How light meets hair: softly, some of it passing round the far side, and
 * no gloss. Three's glossy highlights cost most of his frame time (strands
 * are a few pixels wide, so each pixel is lit several times) and fur shows
 * none of them.
 */
const SOFT = /* glsl */ `
    #include <lights_physical_pars_fragment>
    void furDirect(const in IncidentLight directLight, const in GeometricContext geometry, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        float facing = saturate((dot(geometry.normal, directLight.direction) + 0.25) / 1.25);
        reflectedLight.directDiffuse += facing * directLight.color * BRDF_Lambert(material.diffuseColor);
    }
    void furIndirect(const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in GeometricContext geometry, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
    }
    #undef RE_Direct
    #undef RE_IndirectSpecular
    #define RE_Direct furDirect
    #define RE_IndirectSpecular furIndirect`;

/** One look at the shadow map, scattered per pixel: hair hides the grain. */
const SHADE = /* glsl */ `
    #include <shadowmap_pars_fragment>
    #ifdef USE_SHADOWMAP
        float furShadow(sampler2D map, vec2 size, float bias, float radius, vec4 at) {
            at.xyz /= at.w;
            vec2 grain = fract(vec2(52.98, 38.27) * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) - 0.5;
            at.xy += grain * 3.0 * radius / size;
            return at.z > 1.0 || any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))
                ? 1.0 : texture2DCompare(map, at.xy, at.z + bias);
        }
        #define getShadow furShadow
    #endif`;

const FEATURES = /* glsl */ `
    #include <color_fragment>
    float furNose = step(0.6, vFurPlan.x);
    float furEye = 1.0 - step(0.2, vFurPlan.x);
    {
        furHair = furSample(vFurAt * 1.1, 0.0);
        // Lids and claws; the nose, with its nostrils.
        vec3 furBare = mix(vec3(0.016, 0.014, 0.015), vec3(0.020, 0.019, 0.021) * (0.7 + 0.6 * furHair.r), furNose);
        furBare *= 1.0 - 0.96 * vFurPlan.y;
        // The eye, seen down its own axis.
        vec3 eye = normalize(vFurComb.xyz);
        float r = eye.z > 0.0 ? length(eye.xy) : 1.0;
        float ray = 0.75 + 0.5 * furSample(vec3(eye.xy / max(r, 0.01) * 0.12, 0.3), 0.0).r;
        vec3 iris = mix(vec3(0.15, 0.29, 0.41) * ray, vec3(0.045, 0.12, 0.21), smoothstep(0.44, 0.68, r));
        iris = mix(vec3(0.003), iris, smoothstep(0.35, 0.43, r));
        iris = mix(iris, vec3(0.005), smoothstep(0.62, 0.74, r));
        // The lid shades the top of it, and the window glints.
        iris *= 1.0 - 0.5 * smoothstep(0.1, 0.6, eye.y);
        iris = mix(iris, vec3(1.0, 0.90, 0.76), 1.0 - smoothstep(0.07, 0.12, length(eye.xy - vec2(0.17, 0.25))));
        // The lids: the upper one comes down to meet the lower.
        float lids = smoothstep(-0.05, 0.05, eye.y + 1.35 * furLids - 0.85 + 0.25 * eye.x * eye.x);
        iris = mix(iris, vec3(0.030, 0.026, 0.026), lids);
        furEye *= 1.0 - lids;
        diffuseColor.rgb = mix(furBare, iris, max(furEye, step(vFurPlan.x, 0.2)));
    }`;

type Part = 'body' | 'cut' | 'shells' | 'features';

function material(part: Part, uniforms: Record<string, THREE.IUniform>) {
    const made = new THREE.MeshStandardMaterial({
        roughness: 0.92,
        envMapIntensity: 0.75,
        metalness: 0,
    });
    made.name = `Begu ${part}`;
    // His visible pixels are marked, so the soft shadows under him (Paws.ts,
    // Decor.ts) leave them out and never cut across his paws. Not the first
    // pass: hair that reaches into the floor would mark the boards too.
    if (part !== 'cut') {
        made.stencilWrite = true;
        made.stencilRef = 1;
        made.stencilZPass = THREE.ReplaceStencilOp;
    }
    made.userData.linearColor = true;
    if (part === 'cut' || part === 'shells')
        made.defines = { ...made.defines, FUR_SHELL: '' };
    if (part === 'cut') made.colorWrite = false;
    if (part === 'shells') {
        made.depthFunc = THREE.EqualDepth;
        made.depthWrite = false;
    }
    const features = part === 'features';
    made.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${VERTEX}`)
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                vFurAt = position * 100.0;
                vFurPlan = furPlan;
                vFurComb = furComb;
                #ifdef FUR_SHELL
                    // Hair leaves the skin upright, then lies down.
                    vFurHeight = 1.0 - furShell / furCount;
                    transformed += (normal * vFurHeight * (1.0 - 0.45 * vFurHeight)
                        + furComb.xyz * vFurHeight * vFurHeight * 0.75) * furPlan.z * ${LENGTH};
                #endif`,
            )
            .replace(
                '#include <fog_vertex>',
                `#include <fog_vertex>
                #ifdef FUR_SHELL
                    // Strands finer than a pixel blur together instead of flickering.
                    float furThin = log2(furTune.x * 64.0 * -mvPosition.z / furPixels);
                    vFurFar = smoothstep(0.0, 1.7, furThin);
                    vFurLod = max(0.0, furThin + mix(furTune.w, 0.1, vFurFar));
                    // How far a strand must reach to be seen here: tips taper,
                    // and seen edge-on they close up.
                    float furEdge = 1.0 - abs(dot(normalize(vNormal), normalize(mvPosition.xyz)));
                    vFurCut = vec2(furPlan.z < 0.01 ? 9.0 : mix(0.30 - 0.18 * vFurFar, furTune.z, vFurHeight) - 0.16 * furEdge * vFurHeight, (0.06 + 0.16 * furEdge) * (1.0 - vFurFar));
                #endif`,
            )
            .replace(
                '#include <skinning_vertex>',
                `#include <skinning_vertex>
                #ifdef USE_SKINNING
                    vFurLean = normalMatrix * (skinMatrix * vec4(furComb.xyz, 0.0)).xyz;
                #else
                    vFurLean = normalMatrix * furComb.xyz;
                #endif`,
            );
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${NOISE}`)
            .replace(
                '#include <clipping_planes_fragment>',
                part === 'cut' ? CUT : '#include <clipping_planes_fragment>',
            )
            .replace('#include <color_fragment>', features ? FEATURES : COAT)
            .replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
                ${features ? 'roughnessFactor = mix(mix(0.9, 0.46, furNose), 0.08, furEye);' : ''}`,
            )
            .replace(
                '#include <lights_physical_pars_fragment>',
                features ? '#include <lights_physical_pars_fragment>' : SOFT,
            )
            .replace(
                '#include <shadowmap_pars_fragment>',
                features ? '#include <shadowmap_pars_fragment>' : SHADE,
            )
            .replace(
                '#include <normal_fragment_maps>',
                `#include <normal_fragment_maps>
                ${
                    features
                        ? 'normal = normalize(normal + vec3(furHair - 0.5, 0.0) * 0.45 * furNose);'
                        : 'normal = normalize(normal + (normalize(vFurLean + 1e-4) * (furHair.r - 0.35) * 1.1 + vec3(furHair - 0.5, 0.0) * 0.5) * (1.0 - vFurPlan.y) * smoothstep(-0.03, 0.12, vFurPlan.z));'
                }`,
            );
    };
    made.customProgramCacheKey = () => `fur:${part}`;
    return made;
}

/**
 * His body in about a tenth of the triangles, over the same vertices:
 * pointing at him tests every one of them, posed, on each mouse move.
 */
function outline(geometry: THREE.BufferGeometry) {
    const points = geometry.getAttribute('position');
    const cells = new Map<number, number>();
    const cell = (v: number) => Math.round(v / 0.0013) + 64;
    const keep = new Uint16Array(points.count);
    for (let i = 0; i < points.count; i++) {
        const key =
            (cell(points.getX(i)) << 14) |
            (cell(points.getY(i)) << 7) |
            cell(points.getZ(i));
        if (!cells.has(key)) cells.set(key, i);
        keep[i] = cells.get(key)!;
    }
    const all = geometry.index!.array;
    const index: number[] = [];
    for (let i = 0; i < all.length; i += 3) {
        const a = keep[all[i]],
            b = keep[all[i + 1]],
            c = keep[all[i + 2]];
        if (a !== b && b !== c && c !== a) index.push(a, b, c);
    }
    return new THREE.Uint16BufferAttribute(index, 1);
}

const size = new THREE.Vector4();
const place = new THREE.Vector3();
const around = new THREE.Sphere();
const seen = new THREE.Frustum();
const sight = new THREE.Matrix4();

/**
 * Dress the model for a quality tier. Call it as often as the tier changes:
 * the first call builds the coat, later ones only set how many shells are
 * drawn (nothing recompiles).
 */
export function groom(model: THREE.Object3D, tier: Tier) {
    const found: THREE.SkinnedMesh[] = [];
    model.traverse((part) => {
        if ((part as THREE.SkinnedMesh).isSkinnedMesh)
            found.push(part as THREE.SkinnedMesh);
    });
    let coat = found.filter((mesh) => mesh.name.startsWith('Begu fur'));
    if (!coat.length) {
        const uniforms = {
            furNoise: { value: strands() },
            furCount: { value: 0 },
            // His eyes: 0 open, 1 shut.
            furLids: { value: 0 },
            furPixels: { value: 1 },
            // Strands per unit, their length to width, tip width, blur.
            furTune: { value: new THREE.Vector4(3, 0.1, 0.72, -0.5) },
        };
        for (const mesh of found) {
            const { geometry } = mesh;
            geometry.setAttribute('furPlan', geometry.getAttribute('_fur'));
            geometry.setAttribute('furComb', geometry.getAttribute('_comb'));
            geometry.deleteAttribute('_fur').deleteAttribute('_comb');
            const { name } = mesh.material as THREE.Material;
            mesh.material = material(
                name === 'Features' ? 'features' : 'body',
                uniforms,
            );
            // After the floor (BakedLight.ts draws it late), so he marks
            // only what is seen of him; before his lit coat.
            mesh.renderOrder = 0.75;
        }
        const body = found.find(
            (mesh) => (mesh.material as THREE.Material).name === 'Begu body',
        )!;
        const simple = outline(body.geometry);
        body.raycast = (ray, hits) => {
            const { index } = body.geometry;
            body.geometry.index = simple;
            THREE.SkinnedMesh.prototype.raycast.call(body, ray, hits);
            body.geometry.index = index;
        };
        for (const mesh of found)
            if (mesh !== body) mesh.raycast = () => undefined;
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = body.geometry.index;
        Object.assign(geometry.attributes, body.geometry.attributes);
        geometry.boundingBox = body.geometry.boundingBox;
        geometry.boundingSphere = body.geometry.boundingSphere;
        // Outermost first: it hides most of what lies under it.
        geometry.setAttribute(
            'furShell',
            new THREE.InstancedBufferAttribute(
                Float32Array.from({ length: SHELLS.high }, (_, i) => i),
                1,
            ),
        );
        coat = (['cut', 'shells'] as const).map((part, i) => {
            const mesh = new THREE.SkinnedMesh(
                geometry,
                material(part, uniforms),
            );
            mesh.name = `Begu fur ${part}`;
            mesh.bind(body.skeleton, body.bindMatrix);
            mesh.frustumCulled = false;
            mesh.receiveShadow = body.receiveShadow;
            mesh.renderOrder = i ? 1 : -1;
            // Clicks land on the body, and only the body casts a shadow,
            // whatever sweeps over his meshes switching shadows on.
            mesh.raycast = () => undefined;
            Object.defineProperty(mesh, 'castShadow', {
                get: () => false,
                set: () => undefined,
            });
            body.parent!.add(mesh);
            return mesh;
        });
        // Fewer shells the smaller he is on screen: about one every six
        // pixels of his flank's hair looks as full as all of them. Asked
        // before each pass: the mirror draws him in between, for itself.
        const count: THREE.Mesh['onBeforeRender'] = (
            renderer,
            _scene,
            camera,
        ) => {
            const pixels =
                renderer.getCurrentViewport(size).w *
                0.5 *
                camera.projectionMatrix.elements[5] *
                0.01 *
                coat[0].matrixWorld.getMaxScaleOnAxis();
            uniforms.furPixels.value = pixels;
            const at = place.setFromMatrixPosition(
                body.skeleton.bones[0].matrixWorld,
            );
            // Out of the picture: a metre round his middle covers any pose.
            around.set(at, 3300);
            seen.setFromProjectionMatrix(
                sight.multiplyMatrices(
                    camera.projectionMatrix,
                    camera.matrixWorldInverse,
                ),
            );
            if (!seen.intersectsSphere(around)) {
                geometry.instanceCount = 0;
                return;
            }
            const away = at.applyMatrix4(camera.matrixWorldInverse).z;
            const most = coat[0].userData.shells as number;
            // Never so few that he looks thin; phones settle for less.
            const least = most > SHELLS.medium ? 6 : 3;
            geometry.instanceCount = uniforms.furCount.value = Math.round(
                THREE.MathUtils.clamp(
                    (0.12 * pixels) / Math.max(1, -away) / 6,
                    Math.min(least, most),
                    most,
                ),
            );
        };
        for (const mesh of coat) mesh.onBeforeRender = count;
        coat[0].userData.uniforms = uniforms;
        coat[0].userData.body = body;
    }
    const count = SHELLS[tier];
    coat[0].userData.shells = coat[0].userData.uniforms.furCount.value = count;
    (coat[0].geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    for (const mesh of coat) mesh.visible = count > 0;
    // Under a coat, the hair does the marking (see `material`).
    coat[0].userData.body.material.stencilWrite = count === 0;
    return coat[0].userData.uniforms.furLids as THREE.IUniform<number>;
}
