// Step 1 of 3 for the room's traced light (static/room/light-*.webp, shown
// by src/Application/World/BakedLight.ts). Redo all three when furniture
// moves, or its old shadow stays behind; tests/baked-light.test.mjs notices.
//
// 1. npm run build:debug && npm run preview, open http://127.0.0.1:5181/?debug
//    and paste this into the browser console: downloads room-export.bin.
// 2. blender -b --factory-startup -P scripts/bake-light.py -- room-export.bin bake 512
//    (64 samples is enough for a look).
// 3. python3 scripts/bake-light-pack.py bake   (needs numpy, Pillow and cwebp)
//
// Exports every still mesh in room space with its average colour and, for
// furniture, where its surface lies on the light map's pages. The floor,
// walls, ceiling and rugs are left out: bake-light.py lays those out itself.
// Begu and the ball move, so they cast no traced shadow.
(() => {
    const app = window.__app;
    const { environment, decor } = app.world;
    const V = app.camera.instance.position.constructor;
    const skip =
        /Dust|Contact shadow|Rain outside|Raindrops|rug$|Wood floor|wall$|^Ceiling$|^Skirting$|^Cornice$|^Bangalore$|Window glass|beckon/;
    app.scene.updateMatrixWorld(true);
    const averages = new Map();
    const average = (texture) => {
        const image = texture?.image;
        if (!image || !(image.width || image.data)) return [1, 1, 1];
        if (image.data) return [0.5, 0.5, 0.5];
        if (averages.has(texture)) return averages.get(texture);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 16;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, 16, 16);
        const { data } = context.getImageData(0, 0, 16, 16);
        const sum = [0, 0, 0];
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 128) continue;
            count++;
            for (let k = 0; k < 3; k++) sum[k] += (data[i + k] / 255) ** 2.2;
        }
        const mean = sum.map((v) => (count ? v / count : 0.5));
        averages.set(texture, mean);
        return mean;
    };
    const meshes = [];
    const vertices = [];
    const indices = [];
    const pages = [];
    app.scene.traverse((object) => {
        if (!object.isMesh || object.isSkinnedMesh) return;
        const path = [];
        for (let o = object; o; o = o.parent) {
            if (!o.visible || o === decor.dog || o === decor.football?.group)
                return;
            path.push(o.name);
        }
        if (path.some((name) => skip.test(name))) return;
        const material = [object.material].flat()[0];
        if (
            material.transparent &&
            (material.opacity < 0.6 || material.isMeshBasicMaterial)
        )
            return;
        const { position, page } = object.geometry.attributes;
        const { index } = object.geometry;
        const points = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++)
            new V(position.getX(i), position.getY(i), position.getZ(i))
                .applyMatrix4(object.matrixWorld)
                .toArray(points, i * 3);
        const faces = index
            ? Uint32Array.from(index.array)
            : Uint32Array.from({ length: position.count }, (_, i) => i);
        const tint = average(material.map);
        const color = material.color?.toArray() ?? [0.5, 0.5, 0.5];
        // Bare metal has no colour of its own to bounce light with; what it
        // reflects is near enough half of it.
        const dull = 1 - 0.5 * (material.metalness ?? 0);
        meshes.push({
            path: path.filter(Boolean).join(' < '),
            material: material.name,
            glows:
                !!material.isMeshBasicMaterial ||
                /^(bulb|hall_glass)$/.test(material.name),
            color: color.map((c, k) => c * tint[k] * dull),
            vertices: position.count,
            indices: faces.length,
            paged: !!page,
        });
        vertices.push(points);
        indices.push(faces);
        if (page) pages.push(Float32Array.from(page.array));
    });
    // Shadows fall on the rugs, not on the boards under them.
    const rugs = [];
    app.scene.traverse((object) => {
        if (!/ rug$/.test(object.name)) return;
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];
        object.traverse((part) => {
            const position = part.geometry?.attributes.position;
            for (let i = 0; position && i < position.count; i++)
                new V(position.getX(i), position.getY(i), position.getZ(i))
                    .applyMatrix4(part.matrixWorld)
                    .toArray()
                    .forEach((v, k) => {
                        low[k] = Math.min(low[k], v);
                        high[k] = Math.max(high[k], v);
                    });
        });
        rugs.push({ low, high, round: object.name === 'Reading rug' });
    });
    const header = new TextEncoder().encode(
        JSON.stringify({
            meshes,
            lamps: environment.baked.lamps,
            plan: environment.baked.plan,
            rugs,
        }) + '   ',
    );
    // Header length, header (padded to 4 bytes), then the numbers.
    const padded = header.slice(0, header.length - (header.length % 4));
    const blob = new Blob([
        Uint32Array.of(padded.length),
        padded,
        ...vertices,
        ...indices,
        ...pages,
    ]);
    console.log(`${meshes.length} meshes`);
    if (window.__exported) return window.__exported(blob);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'room-export.bin';
    link.click();
})();
