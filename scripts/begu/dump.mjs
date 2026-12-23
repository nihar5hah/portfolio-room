// rest pose, bind pose and the standing pose of the skeleton, for animate.py
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = process.argv[2]; const R = (p) => import(pathToFileURL(`${root}/node_modules/three/${p}`));
const THREE = await R('build/three.module.js');
const { GLTFLoader } = await R('examples/jsm/loaders/GLTFLoader.js');
const { MeshoptDecoder } = await R('examples/jsm/libs/meshopt_decoder.module.js');
await MeshoptDecoder.ready; const b = readFileSync(process.argv[3]);
const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(b).buffer, '');
let mesh; g.scene.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
g.scene.updateMatrixWorld(true);
const bones = mesh.skeleton.bones; const out = { bones: {} };
const bind = mesh.skeleton.boneInverses.map((m) => m.clone().invert());
// bind matrices are in the mesh's own space; take them to the scene
const toWorld = mesh.matrixWorld.clone();
bones.forEach((n, i) => { out.bones[n.userData.name || n.name] = { parent: n.parent.isBone ? (n.parent.userData.name || n.parent.name) : null, rest: n.matrix.toArray(), world: n.matrixWorld.toArray(), bind: toWorld.clone().multiply(bind[i]).toArray() }; });
out.root = bones[0].parent.matrixWorld.toArray();
const mixer = new THREE.AnimationMixer(g.scene);
for (const [clip, t] of [['Idle_2', 0], ['Idle_2_HeadLow', 1]]) { mixer.stopAllAction(); mixer.clipAction(g.animations.find((a) => a.name === clip)).reset().play(); mixer.setTime(t); g.scene.updateMatrixWorld(true);
  out[clip] = Object.fromEntries(bones.map((n) => [n.userData.name || n.name, { local: n.matrix.toArray(), world: n.matrixWorld.toArray() }])); }
writeFileSync(process.argv[4], JSON.stringify(out));
const e = (m, n) => Math.max(...m.map((v, i) => Math.abs(v - n[i]))); let worst = 0, who; for (const [k, v] of Object.entries(out.bones)) { const d = e(v.world, v.bind); if (d > worst) { worst = d; who = k; } }
console.log('rest vs bind', worst, who, Object.keys(out.bones).join(' '));
for (const k of ['Body', 'Back', 'Torso3', 'Head', 'IKFrontLeg.L', 'IKBackLeg.L', 'FrontUpperLeg.L']) console.log(k, 'bind', out.bones[k]?.bind.slice(12, 15).map((v) => +v.toFixed(3)), 'idle', out.Idle_2[k]?.world.slice(12, 15).map((v) => +v.toFixed(3)));
