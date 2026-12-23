import * as THREE from 'three';

/**
 * Meshopt-packed models store positions (and normals, UVs) as normalized
 * integers. This three.js (r137) draws them correctly but reads them raw on
 * the CPU: `getX` returns -22930 instead of -0.7, so raycasting (clicking),
 * bounds and anything else that reads vertices misses the model entirely.
 * Convert such attributes back to plain floats, once, in place.
 */
export function dequantize(object: THREE.Object3D) {
    object.traverse((part) => {
        const mesh = part as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry;
        let changed = false;
        for (const name of Object.keys(geometry.attributes)) {
            const attribute = geometry.getAttribute(name) as
                | THREE.BufferAttribute
                | THREE.InterleavedBufferAttribute;
            if (!attribute.normalized) continue;
            const array = ((attribute as THREE.BufferAttribute).array ??
                (attribute as THREE.InterleavedBufferAttribute).data.array) as
                | Int8Array
                | Uint8Array
                | Int16Array
                | Uint16Array;
            // Largest magnitude for the integer type, per the glTF spec.
            const max =
                array instanceof Int8Array
                    ? 127
                    : array instanceof Uint8Array
                      ? 255
                      : array instanceof Int16Array
                        ? 32767
                        : 65535;
            const size = attribute.itemSize;
            const out = new Float32Array(attribute.count * size);
            // Straight from the array: a getter per number took twice as long.
            const { data, offset } =
                attribute as THREE.InterleavedBufferAttribute;
            const stride = data ? data.stride : size;
            let at = data ? offset : 0;
            for (let i = 0, k = 0; i < attribute.count; i++, at += stride)
                for (let c = 0; c < size; c++)
                    out[k++] = Math.max(array[at + c] / max, -1);
            geometry.setAttribute(name, new THREE.BufferAttribute(out, size));
            changed = true;
        }
        if (changed) {
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();
        }
    });
    return object;
}
