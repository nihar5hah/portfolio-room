import * as THREE from 'three';

const ray = new THREE.Raycaster();
const direction = new THREE.Vector3();
const around = new THREE.Sphere();
const local = new THREE.Ray();
const inverse = new THREE.Matrix4();

/** Triangles to a box. */
const GROUP = 32;
const boxes = new WeakMap<THREE.BufferGeometry, THREE.Box3[]>();

/** A box round every few triangles, in the order they are drawn. */
function boxesOf(geometry: THREE.BufferGeometry) {
    let found = boxes.get(geometry);
    if (!found) {
        boxes.set(geometry, (found = []));
        const { index } = geometry;
        const position = geometry.getAttribute('position');
        const corner = new THREE.Vector3();
        const count = index?.count ?? position.count;
        for (let i = 0; i < count; i++) {
            const box = (found[Math.floor(i / 3 / GROUP)] ??= new THREE.Box3());
            box.expandByPoint(
                corner.fromBufferAttribute(position, index?.getX(i) ?? i),
            );
        }
    }
    return found;
}

/**
 * Whether the ray hits the mesh. three.js tries every triangle, which made
 * a phone late for one frame in twelve; most are nowhere near the ray.
 */
function hit(mesh: THREE.Mesh) {
    const hits: THREE.Intersection[] = [];
    const { geometry } = mesh;
    if (
        (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
        mesh.raycast !== THREE.Mesh.prototype.raycast
    ) {
        mesh.raycast(ray, hits);
        return hits.length > 0;
    }
    local.copy(ray.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
    if (geometry.boundingBox && !local.intersectsBox(geometry.boundingBox))
        return false;
    try {
        return boxesOf(geometry).some((box, i) => {
            if (!local.intersectsBox(box)) return false;
            geometry.setDrawRange(i * GROUP * 3, GROUP * 3);
            mesh.raycast(ray, hits);
            return hits.length > 0;
        });
    } finally {
        geometry.setDrawRange(0, Infinity);
    }
}

/** Whether `object`, or anything in it but `target`, stops the ray. */
function blocks(object: THREE.Object3D, target: THREE.Object3D): boolean {
    if (object === target || !object.visible) return false;
    const mesh = object as THREE.SkinnedMesh;
    if (mesh.isMesh && ![mesh.material].flat()[0]?.transparent) {
        const { geometry } = mesh;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        around.copy(geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
        // three.js tests every triangle of things beyond the point too. A
        // posed animal may reach out of its sphere: always asked.
        const { origin } = ray.ray;
        if (
            (mesh.isSkinnedMesh ||
                (ray.ray.intersectsSphere(around) &&
                    around.center.distanceTo(origin) - around.radius <
                        ray.far)) &&
            hit(mesh)
        )
            return true;
    }
    return object.children.some((child) => blocks(child, target));
}

/**
 * True when something other than `target` sits between the camera and `point`.
 * Floating labels use it so a pill never points at the desk hiding its object.
 * ponytail: asks every mesh in the scene; callers throttle it to a few times
 * a second. Upgrade path: a BVH (three-mesh-bvh) if it ever shows in a profile.
 */
export function occluded(
    scene: THREE.Scene,
    camera: THREE.Camera,
    point: THREE.Vector3,
    target: THREE.Object3D,
) {
    const origin = camera.getWorldPosition(new THREE.Vector3());
    const distance = direction.subVectors(point, origin).length();
    ray.set(origin, direction.normalize());
    ray.far = distance - 60;
    return blocks(scene, target);
}
