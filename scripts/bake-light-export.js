// Step 1 of 3 for the room's traced light (static/room/light-atlas.webp,
// shown by src/Application/World/BakedLight.ts). Redo all three when
// furniture moves, or its old shadow stays behind.
//
// 1. npm run build:debug && npm run preview, open http://127.0.0.1:5181/?debug
//    and paste this into the browser console: downloads room-export.bin.
// 2. blender -b --factory-startup -P scripts/bake-light.py -- room-export.bin bake 2048
//    (about 15 minutes on an M4; 64 samples is enough for a look).
// 3. python3 scripts/bake-light-pack.py bake   (needs numpy, Pillow and cwebp)
//
// Exports every static mesh in room space with its average colour. The floor,
// walls, ceiling and rugs are left out: bake-light.py lays those out itself.
// Begu and the ball move, so they cast no traced shadow.
(() => {
    const app = window.__app;
    const { environment, decor } = app.world;
    const V = app.camera.instance.position.constructor;
    const skip =
        /Dust|Contact shadow|Rain outside|Raindrops|Desk rug|Graduation album rug|Wood floor/;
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
    app.scene.traverse((object) => {
        if (!object.isMesh || object.isSkinnedMesh) return;
        const names = [];
        for (let p = object; p; p = p.parent) {
            if (!p.visible || p === decor.dog || p === decor.football?.group)
                return;
            names.unshift(p.name);
        }
        const material = [object.material].flat()[0];
        const path = names.filter(Boolean).join('/');
        if (
            skip.test(path) ||
            material === environment.walls ||
            material.visible === false ||
            (material.transparent &&
                (material.opacity < 0.6 || material.isMeshBasicMaterial))
        )
            return;
        const { position } = object.geometry.attributes;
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
        meshes.push({
            path,
            glows: !!material.isMeshBasicMaterial,
            color: color.map((c, k) => c * tint[k]),
            vertices: position.count,
            indices: faces.length,
        });
        vertices.push(points);
        indices.push(faces);
    });
    const lamp = app.scene.getObjectByName('Desk lamp light');
    const header = new TextEncoder().encode(
        JSON.stringify({
            meshes,
            deskLamp: {
                from: lamp.getWorldPosition(new V()).toArray(),
                to: lamp.target.getWorldPosition(new V()).toArray(),
                angle: lamp.angle,
            },
        }) + '   ',
    );
    // Header length, header (padded to 4 bytes), then the numbers.
    const padded = header.slice(0, header.length - (header.length % 4));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([
            Uint32Array.of(padded.length),
            padded,
            ...vertices,
            ...indices,
        ]),
    );
    link.download = 'room-export.bin';
    link.click();
    console.log(`${meshes.length} meshes`);
})();
