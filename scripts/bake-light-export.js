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
// walls, ceiling and rugs are left out, but for the colour of the light they
// pass on: bake-light.py lays those out itself. Begu and the ball move, so
// they cast no traced shadow.
(() => {
    const app = window.__app;
    const { environment, decor } = app.world;
    const V = app.camera.instance.position.constructor;
    const skip =
        /Dust|Contact shadow|Rain outside|Raindrops|rug$|Wood floor|wall$|^Ceiling$|^Skirting$|^Bangalore$|Window glass|beckon/;
    // The blind as it hangs by day: at night there is no light behind it.
    const hangs = environment.blind.scale.y;
    environment.blind.scale.y = environment.blind.userData.byDay;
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
    // Bare metal has no colour of its own to bounce light with; what it
    // reflects is near enough half of it.
    const paintOf = (material) => {
        const tint = average(material.map);
        const dull = 1 - 0.5 * (material.metalness ?? 0);
        return (material.color?.toArray() ?? [0.5, 0.5, 0.5]).map(
            (c, k) => c * tint[k] * dull,
        );
    };
    const meshes = [];
    const vertices = [];
    const indices = [];
    const pages = [];
    app.scene.traverse((object) => {
        if (!object.isMesh || object.isSkinnedMesh) return;
        if (object.userData.whole) return; // its pieces are here one by one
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
        meshes.push({
            path: path.filter(Boolean).join(' < '),
            material: material.name,
            glows:
                !!material.isMeshBasicMaterial ||
                /^(bulb|reed_glass)$/.test(material.name),
            color: paintOf(material),
            vertices: position.count,
            indices: faces.length,
            paged: !!page,
        });
        vertices.push(points);
        indices.push(faces);
        if (page) pages.push(Float32Array.from(page.array));
    });
    // Shadows fall on the rugs, not on the boards under them.
    const flat = (object) => {
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];
        const colors = [];
        object.traverse((part) => {
            if (part.isMesh) colors.push(paintOf([part.material].flat()[0]));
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
        const color = [0, 1, 2].map(
            (k) => colors.reduce((sum, c) => sum + c[k], 0) / colors.length,
        );
        return { low, high, color };
    };
    const rugs = [];
    app.scene.traverse((object) => {
        if (/ rug$/.test(object.name))
            rugs.push({
                ...flat(object),
                round: /^(Reading|Jute) rug$/.test(object.name),
            });
    });
    // What the shell is painted: the wall below its rail and above it.
    const { rail } = environment.baked.shell;
    const paint = {};
    app.scene.traverse((object) => {
        const { shell } = object.userData;
        if (!object.isMesh || !(shell === 'walls' || shell === 'floor')) return;
        for (let o = object; o; o = o.parent) if (/ rug$/.test(o.name)) return;
        const { attributes, index, groups } = object.geometry;
        const { count } = index ?? attributes.position;
        for (const group of groups.length && Array.isArray(object.material)
            ? groups
            : [{ start: 0, count, materialIndex: 0 }]) {
            let height = 0;
            const end = Math.min(count, group.start + group.count);
            for (let i = group.start; i < end; i++)
                height += new V()
                    .fromBufferAttribute(
                        attributes.position,
                        index ? index.getX(i) : i,
                    )
                    .applyMatrix4(object.matrixWorld).y;
            const where =
                object.name === 'Ceiling'
                    ? 'ceiling'
                    : shell === 'floor'
                      ? 'floor'
                      : height / (end - group.start) < rail
                        ? 'below'
                        : 'above';
            paint[where] ??= paintOf(
                [object.material].flat()[group.materialIndex],
            );
        }
    });
    paint.above ??= paint.below;
    const slats = app.scene.getObjectByName('Slat wall');
    const header = new TextEncoder().encode(
        JSON.stringify({
            meshes,
            lamps: environment.baked.lamps,
            plan: environment.baked.plan,
            rugs,
            shell: {
                ...environment.baked.shell,
                paint,
                slats: slats && flat(slats),
            },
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
    environment.blind.scale.y = hangs;
})();
