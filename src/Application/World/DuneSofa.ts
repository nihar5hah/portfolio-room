import * as THREE from 'three';

/**
 * The Dune GLB is one mesh, posed for the room by scripts/assets/dune.py.
 * These helpers bake it into room-aligned space and add upholstery shading.
 */
type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
const READ = ['getX', 'getY', 'getZ', 'getW'] as const;
const component = (attribute: Attribute, i: number, c: number) =>
    attribute[READ[c]](i);

/** Merge every mesh under `root` into one geometry in `root`'s parent space. */
export function bakeDune(root: THREE.Object3D): THREE.BufferGeometry {
    root.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    root.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        const geometry = (part.geometry as THREE.BufferGeometry).clone();
        geometry.applyMatrix4(part.matrixWorld);
        parts.push(geometry.index ? geometry : indexed(geometry));
    });
    if (parts.length === 1) return parts[0];
    let offset = 0;
    const merged = new THREE.BufferGeometry();
    const names = Object.keys(parts[0].attributes);
    for (const name of names) {
        const size = parts[0].getAttribute(name).itemSize;
        const data: number[] = [];
        for (const part of parts) {
            const source = part.getAttribute(name);
            for (let i = 0; i < source.count; i++)
                for (let c = 0; c < size; c++)
                    data.push(component(source, i, c));
        }
        merged.setAttribute(
            name,
            new THREE.BufferAttribute(new Float32Array(data), size),
        );
    }
    const index: number[] = [];
    for (const part of parts) {
        const array = part.index!.array;
        for (let i = 0; i < array.length; i++) index.push(array[i] + offset);
        offset += part.getAttribute('position').count;
    }
    merged.setIndex(index);
    return merged;
}

function indexed(geometry: THREE.BufferGeometry) {
    const count = geometry.getAttribute('position').count;
    geometry.setIndex([...Array(count).keys()]);
    return geometry;
}

/**
 * Per-vertex upholstery shading: fabric folded into a crease or pulled into
 * a seam sits below the surface around it, so it is darkened. Concavity is
 * measured against nearby vertices of every piece, since the model's seams
 * are gaps between separate panels.
 */
export function shadeCreases(
    geometry: THREE.BufferGeometry,
    radius: number,
    strength = 0.5,
) {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const count = position.count;
    // A grid of cells one radius wide, padded by one so every vertex has
    // all 27 neighbours: `first` holds each cell's lowest vertex, `next`
    // the one after it in the same cell (-1: none).
    // ponytail: every cell in the bounds is allocated; use a Map for a
    // piece that is huge next to `radius` (the sofa needs ~20,000).
    const points = new Float64Array(count * 3);
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++)
        for (let c = 0; c < 3; c++) {
            const v = (points[i * 3 + c] = component(position, i, c));
            const at = Math.floor(v / radius);
            if (at < low[c]) low[c] = at;
            if (at > high[c]) high[c] = at;
        }
    const nx = high[0] - low[0] + 3,
        nxy = nx * (high[1] - low[1] + 3);
    const cellAt = (i: number) =>
        Math.floor(points[i * 3] / radius) -
        low[0] +
        1 +
        nx * (Math.floor(points[i * 3 + 1] / radius) - low[1] + 1) +
        nxy * (Math.floor(points[i * 3 + 2] / radius) - low[2] + 1);
    const first = new Int32Array(nxy * (high[2] - low[2] + 3)).fill(-1);
    const next = new Int32Array(count);
    for (let i = count - 1; i >= 0; i--) {
        const k = cellAt(i);
        next[i] = first[k];
        first[k] = i;
    }
    // Four numbers, as the furniture's have: with three it is another shader.
    const colors = new Float32Array(count * 4).fill(1);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const mean = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
        p.fromBufferAttribute(position, i);
        n.fromBufferAttribute(normal, i).normalize();
        let weight = 0,
            mx = 0,
            my = 0,
            mz = 0;
        const own = cellAt(i);
        for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++)
                for (let dz = -1; dz <= 1; dz++)
                    for (
                        let j = first[own + dx + nx * dy + nxy * dz];
                        j >= 0;
                        j = next[j]
                    ) {
                        const x = points[j * 3],
                            y = points[j * 3 + 1],
                            z = points[j * 3 + 2];
                        const ax = x - p.x,
                            ay = y - p.y,
                            az = z - p.z;
                        const d = Math.sqrt(ax * ax + ay * ay + az * az);
                        if (d > radius || j === i) continue;
                        const w = 1 - d / radius;
                        mx += x * w;
                        my += y * w;
                        mz += z * w;
                        weight += w;
                    }
        let shade = 1;
        if (weight > 0) {
            mean.set(mx, my, mz).divideScalar(weight);
            // Positive when the surroundings rise above this vertex's plane.
            const cavity = mean.sub(p).dot(n) / radius;
            shade = 1 - strength * THREE.MathUtils.smoothstep(cavity, 0, 0.35);
        }
        colors[i * 4] = colors[i * 4 + 1] = colors[i * 4 + 2] = shade;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
}
