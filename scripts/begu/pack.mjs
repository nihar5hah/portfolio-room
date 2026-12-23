// node pack.mjs original.glb sculpt.json husky.glb clips.json — swaps the mesh, keeps the skeleton and every clip byte for byte.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
await MeshoptEncoder.ready;
const [src, data, out] = process.argv.slice(2);
const b = readFileSync(src), n = b.readUInt32LE(12), g = JSON.parse(b.slice(20, 20 + n)), bin = b.slice(28 + n);
const s = JSON.parse(readFileSync(data));
const nodeOf = Object.fromEntries(g.skins[0].joints.map((x, i) => [g.nodes[x].name, i]));
const joint = s.bones.map((name) => { if (!(name in nodeOf)) throw Error(name); return nodeOf[name]; });
const chunks = []; let at = 0; const views = [], old = new Map();
const add = (buf) => { while (at % 4) { chunks.push(Buffer.alloc(1)); at++; } const o = at; chunks.push(Buffer.from(buf)); at += buf.length; return o; };
const meshAcc = new Set(g.meshes.flatMap((m) => m.primitives.flatMap((p) => [p.indices, ...Object.values(p.attributes)])));
// keep the other accessors
const accessors = [], map = new Map();
g.accessors.forEach((a, i) => { if (meshAcc.has(i)) return; map.set(i, accessors.length); const c = { ...a };
  if (!old.has(a.bufferView)) { const v = JSON.parse(JSON.stringify(g.bufferViews[a.bufferView])); const m = v.extensions?.EXT_meshopt_compression; const from = m ?? v;
    if (from.buffer !== 0) throw Error('buffer'); const o = add(bin.subarray(from.byteOffset ?? 0, (from.byteOffset ?? 0) + from.byteLength)); from.byteOffset = o; old.set(a.bufferView, views.length); views.push(v); }
  c.bufferView = old.get(a.bufferView); accessors.push(c); });
let fallback = 0; const animBytes = at;
const view = (bytes, count, stride, mode, target) => { const enc = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode); const o = add(enc);
  views.push({ buffer: 1, byteOffset: 0, byteLength: count * stride, ...(mode === 'ATTRIBUTES' && target ? { byteStride: stride } : {}), ...(target ? { target } : {}), extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: o, byteLength: enc.length, mode, byteStride: stride, count } } });
  return views.length - 1; };
const prim = (m, material) => {
  let idx = new Uint32Array(m.t.flat());
  const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, true);
  const place = (rows, w, Type, f) => { const a = new Type(unique * w); rows.forEach((r, i) => { if (remap[i] === 0xffffffff) return; for (let c = 0; c < w; c++) a[remap[i] * w + c] = f(r[c] ?? 0, r, c); }); return a; };
  // positions: floats in the mesh's own space (1/100), low bits cleared so they pack
  const q = (v) => Math.round(v / 100 * 2 ** 21) / 2 ** 21;
  const P = place(m.p, 3, Float32Array, (v) => q(v)), J = place(m.j, 4, Uint8Array, (v) => joint[v]);
  const W = place(m.w.map((r) => { const e = r.map((v) => Math.round(v * 255)); e[0] += 255 - e.reduce((a, b) => a + b); return e; }), 4, Uint8Array, (v) => v);
  J.forEach((_, i) => { if (!W[i]) J[i] = 0; });
  const F = place(m.fur, 4, Uint8Array, (v) => Math.round(v * 255)), C = place(m.comb, 4, Int8Array, (v) => Math.round(v * 127));
  const N = place(m.n.map((r) => [...r, 0]), 4, Int8Array, (v) => Math.round(v * 127));
  const acc = (a, type, componentType, count, extra, stride, mode = 'ATTRIBUTES', target = 34962) => { accessors.push({ type, componentType, count, ...extra, bufferView: view(new Uint8Array(a.buffer), count, stride, mode, target) }); return accessors.length - 1; };
  const min = [0, 1, 2].map((c) => Math.min(...P.filter((_, i) => i % 3 === c))), max = [0, 1, 2].map((c) => Math.max(...P.filter((_, i) => i % 3 === c)));
  const I = new Uint16Array(idx); if (unique > 65535) throw Error('big');
  return { mode: 4, material, attributes: { POSITION: acc(P, 'VEC3', 5126, unique, { min, max }, 12), NORMAL: acc(N, 'VEC3', 5120, unique, { normalized: true }, 4), JOINTS_0: acc(J, 'VEC4', 5121, unique, {}, 4), WEIGHTS_0: acc(W, 'VEC4', 5121, unique, { normalized: true }, 4), _FUR: acc(F, 'VEC4', 5121, unique, { normalized: true }, 4), _COMB: acc(C, 'VEC4', 5120, unique, { normalized: true }, 4) }, indices: acc(I, 'SCALAR', 5123, I.length, {}, 2, 'TRIANGLES', 34963) };
};
g.meshes = [{ name: 'Cube', primitives: [prim(s.body, 0), prim(s.features, 1)] }];
g.materials = [{ name: 'Coat', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.95 } }, { name: 'Features', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.3 } }];
g.skins.forEach((k) => (k.inverseBindMatrices = map.get(k.inverseBindMatrices)));
g.animations.forEach((a) => a.samplers.forEach((k) => { k.input = map.get(k.input); k.output = map.get(k.output); }));
// --- the resting clips (animate.py), after the authored ones
const clips = process.argv[5] ? JSON.parse(readFileSync(process.argv[5])) : {};
const before = at; const node = Object.fromEntries(g.nodes.map((x, i) => [x.name, i]));
const track = (a, type, stride, extra) => { accessors.push({ ...extra, type, count: a.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type], bufferView: view(new Uint8Array(a.buffer), a.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type], stride, 'ATTRIBUTES') }); return accessors.length - 1; };
for (const [name, clip] of Object.entries(clips)) {
  const keys = (times) => track(Float32Array.from(times), 'SCALAR', 4, { componentType: 5126, min: [times[0]], max: [times.at(-1)] });
  const all = keys(clip.times), ends = keys([clip.times[0], clip.times.at(-1)]);
  const animation = { name, channels: [], samplers: [] };
  const still = (rows, eps) => rows.every((r) => r.every((v, i) => Math.abs(v - rows[0][i]) < eps));
  for (const [bone, tr] of Object.entries(clip.tracks)) for (const [path, rows, eps] of [['translation', tr.t, 2e-6], ['rotation', tr.r, 2e-5], ['scale', tr.s.map((v) => [v, v, v]), 1e-5]]) {
    const constant = still(rows, eps); if (path === 'scale' && constant) continue;
    const use = constant ? [rows[0], rows[0]] : rows;
    const output = path === 'rotation' ? track(Int16Array.from(use.flat(), (v) => Math.round(v * 32767)), 'VEC4', 8, { componentType: 5122, normalized: true }) : track(Float32Array.from(use.flat(), (v) => Math.round(v * 2 ** 21) / 2 ** 21), 'VEC3', 12, { componentType: 5126 });
    animation.channels.push({ sampler: animation.samplers.length, target: { node: node[bone], path } }); animation.samplers.push({ input: constant ? ends : all, output, interpolation: 'LINEAR' });
  }
  g.animations.push(animation);
}
console.log('clips', at - before);
g.accessors = accessors; g.bufferViews = views;
views.forEach((v) => { if (v.buffer !== 1) return; v.byteOffset = fallback; fallback += (v.byteLength + 3) & ~3; });
// the old views that were compressed point at their own fallback space
views.forEach((v) => { if (v.extensions?.EXT_meshopt_compression && v.buffer !== 1) { v.buffer = 1; v.byteOffset = fallback; fallback += (v.byteLength + 3) & ~3; } });
while (at % 4) { chunks.push(Buffer.alloc(1)); at++; }
g.buffers = [{ byteLength: at }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
g.extensionsUsed = [...new Set([...g.extensionsUsed, 'KHR_mesh_quantization'])]; g.extensionsRequired = [...new Set([...(g.extensionsRequired ?? []), 'KHR_mesh_quantization'])];
let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + at, 8); head.writeUInt32LE(js.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
const h2 = Buffer.alloc(8); h2.writeUInt32LE(at, 0); h2.writeUInt32LE(0x004e4942, 4);
writeFileSync(out, Buffer.concat([head, js, h2, ...chunks])); console.log('anim', animBytes, 'mesh', at - animBytes, 'json', js.length, 'total', 28 + js.length + at);
