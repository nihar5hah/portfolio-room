// Shrinks the room's glTF models for the web (see docs/PERFORMANCE.md):
// welded and deduplicated, simplified where a model carries far more
// triangles than its size on screen needs, textures resized to WebP, and
// Meshopt-compressed with quantized attributes. The room expands quantized
// attributes back to floats on load (Utils/Dequantize.ts).
//
// `--again` is for the files that already ship: everything but making them
// simpler, which would wear them down a little more each time.
//
// Run from a folder with @gltf-transform/core, @gltf-transform/extensions,
// @gltf-transform/functions, meshoptimizer and sharp installed:
//   node optimize-models.mjs [--again] <static/models dir> [model ...]
import { NodeIO } from '@gltf-transform/core';
import {
    ALL_EXTENSIONS,
    EXTMeshoptCompression,
} from '@gltf-transform/extensions';
import {
    dedup,
    weld,
    simplify,
    prune,
    textureCompress,
    reorder,
    quantize,
    resample,
    simplifyPrimitive,
} from '@gltf-transform/functions';
import {
    MeshoptSimplifier,
    MeshoptEncoder,
    MeshoptDecoder,
} from 'meshoptimizer';
import sharp from 'sharp';

/**
 * Per model: simplify ratio and error, texture size, animation resample.
 * `floatPositions`: keep positions unquantized. Quantizing them moves a
 * dequantization scale into the node transform, and the room reuses some
 * scanned props' geometry without their nodes (Lounge.ts `prop`).
 */
export const PLAN = {
    // 112k triangles for a laptop on a desk; keys and ports survive at 40%.
    'MacBook/macbook-pro-m3.glb': { ratio: 0.4, error: 0.0008, texture: 1024 },
    // Two palm-sized controllers at 24.5k triangles each.
    'PS5/dualsense.glb': {
        ratio: 0.3,
        error: 0.001,
        texture: 256,
        floatPositions: true,
    },
    'PS5/ps5.glb': { ratio: 0.6, error: 0.0008, floatPositions: true },
    // The furniture (scripts/assets/build.py): already as light as it should be.
    // Its maps come from the site, so nothing in the file seems to use its UVs.
    // But for small things nobody holds in their hands.
    'Room/furniture.glb': {
        keepAttributes: true,
        each: {
            Backpack: 0.5,
            'Travel suitcase': 0.5,
            'Cane basket': 0.6,
            'Desk plant': 0.6,
            'Tower speaker': 0.6,
            'Blue bean bag': 0.6,
            'Burgundy bean bag': 0.6,
            'FC Barcelona flag': 0.6,
            'Record player deck': 0.7,
            Pillows: 0.7,
        },
    },
    // scripts/assets/dune.py: its second UV set is the site's page of light.
    'Dune/dune-sofa.glb': { keepAttributes: true },
    'Room/scans.glb': {
        texture: 768,
        quality: 78,
        keepAttributes: true,
        each: { 'Embody chair': 0.75 },
    },
    'Lounge/lounge-props.glb': {
        ratio: 0.6,
        error: 0.0008,
        texture: 256,
        floatPositions: true,
    },
    'Spezial/spezial-night-indigo.glb': {
        ratio: 0.6,
        error: 0.0008,
        texture: 384,
        floatPositions: true,
    },
    'Begu/husky.glb': { resample: true, floatPositions: true },
    'Bear/dropout-bear.glb': { ratio: 0.7, error: 0.0006 },
    // A palm-sized ball: 1024² colour and normal maps were 11 MB of GPU
    // memory and half the file; 384² is sharp at any distance in the room.
    'Football/brazuca.glb': { texture: 384 },
    'Room/room-props.glb': { texture: 256, floatPositions: true },
};

const again = process.argv[2] === '--again';
const [dir, ...only] = process.argv.slice(again ? 3 : 2);
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'meshopt.encoder': MeshoptEncoder,
        'meshopt.decoder': MeshoptDecoder,
    });
const count = (doc) => {
    let tris = 0;
    for (const mesh of doc.getRoot().listMeshes())
        for (const p of mesh.listPrimitives())
            tris +=
                (p.getIndices()?.getCount() ??
                    p.getAttribute('POSITION').getCount()) / 3;
    return Math.round(tris);
};
for (const [file, plan] of Object.entries(PLAN)) {
    if (only.length && !only.includes(file)) continue;
    const path = `${dir}/${file}`;
    const doc = await io.read(path);
    const before = count(doc);
    const tidy = () => prune({ keepAttributes: !!plan.keepAttributes });
    // Two materials may differ in nothing but their name, which is what the
    // site dresses them by.
    const steps = [dedup({ keepUniqueNames: true }), tidy()];
    if (plan.resample) steps.push(resample());
    steps.push(weld());
    if (plan.ratio && !again)
        steps.push(
            simplify({
                simplifier: MeshoptSimplifier,
                ratio: plan.ratio,
                error: plan.error,
            }),
        );
    if (plan.texture)
        steps.push(
            textureCompress({
                encoder: sharp,
                targetFormat: 'webp',
                resize: [plan.texture, plan.texture],
                quality: plan.quality ?? 82,
            }),
        );
    steps.push(
        tidy(),
        reorder({ encoder: MeshoptEncoder }),
        quantize(
            plan.floatPositions
                ? {
                      pattern:
                          /^(NORMAL|TANGENT|TEXCOORD|COLOR|JOINTS|WEIGHTS)(_\d+)?$/,
                  }
                : {},
        ),
    );
    for (const mesh of doc.getRoot().listMeshes())
        for (const primitive of mesh.listPrimitives()) {
            // The traced light works out which way a picture runs by itself.
            primitive.setAttribute('TANGENT', null);
            // Repeating pictures' coordinates stay floats. A two-thousandth
            // is plenty, and packs to half.
            const uv = primitive.getAttribute('TEXCOORD_0');
            if (uv?.getArray() instanceof Float32Array)
                uv.setArray(
                    uv.getArray().map((v) => Math.round(v * 2048) / 2048),
                );
        }
    if (plan.each)
        steps.splice(-3, 0, (document) => {
            for (const node of document.getRoot().listNodes()) {
                const ratio = plan.each[node.getName()];
                for (const primitive of (ratio &&
                    node.getMesh()?.listPrimitives()) ||
                    [])
                    simplifyPrimitive(primitive, {
                        simplifier: MeshoptSimplifier,
                        ratio,
                        error: 0.0012,
                    });
            }
        });
    await doc.transform(...steps);
    doc.createExtension(EXTMeshoptCompression)
        .setRequired(true)
        .setEncoderOptions({
            method: EXTMeshoptCompression.EncoderMethod.FILTER,
        });
    await io.write(path, doc);
    console.log(file, before, '→', count(doc), 'triangles');
}
