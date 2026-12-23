// Leaves only the pieces the room still uses in a merged file of scans: the
// ceiling fan in room-props.glb, the succulent in lounge-props.glb. Whatever
// else was in there is furniture now (scripts/assets/pieces). What stays is
// not touched again.
//
// Run from a folder with the packages of optimize-models.mjs installed:
//   node room-props.mjs <in.glb> <out.glb> <start of their names>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [from, to, keep] = process.argv.slice(2);
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'meshopt.decoder': MeshoptDecoder,
        'meshopt.encoder': MeshoptEncoder,
    });
const doc = await io.read(from);
for (const node of doc.getRoot().listNodes())
    if (node.getMesh() && !node.getName().startsWith(keep)) node.dispose();
await doc.transform(prune());
const left = doc
    .getRoot()
    .listNodes()
    .map((node) => node.getName());
if (!left.some((name) => name.startsWith(keep)))
    throw new Error(`Nothing left: ${left}`);
await io.write(to, doc);
console.log(left.join(', '));
