import * as THREE from 'three';
import type Furniture from './Furniture';
import { METRE } from './Layout';

/**
 * The lived-in lounge around the TV end of the pit: two slouched bean bags,
 * an ottoman and a side table, with the mess of someone who
 * actually watches matches here: a small throw on the ottoman, pillows
 * tossed about, mugs left out, a book pile, kicked-off Spezials.
 *
 * Nothing is placed on a grid or mirrored across the TV axis; every angle is
 * a little off. Resting objects are dropped onto whatever is below them by
 * raycasting, so they sit on the bean bags, tables and floor.
 *
 * Photoscanned props (ottoman, side table, pillows, succulent) are
 * CC0 models from Poly Haven, merged into models/Lounge/lounge-props.glb.
 */
const M = METRE;
/**
 * three r137 has no colour management and this room passes hex straight
 * through as linear (its palette is authored dark to suit). Lounge colours
 * are converted so they display as picked.
 */
const srgb = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();

const down = new THREE.Vector3(0, -1, 0);
const ray = new THREE.Raycaster();

/**
 * Height of the first surface below (x, z) among `supports`, or `floor`.
 * The same answer as `ray.intersectObjects(supports, true)[0]`, but a plain
 * mesh tests only its triangles over (x, z) (see `footprints`), not every
 * triangle: the blankets and bean bags cast ~8,600 rays while the room is
 * built, and testing every triangle froze start-up for ~1.6 s on an M4.
 */
export function surfaceAt(
    supports: THREE.Object3D[],
    x: number,
    z: number,
    floor: number,
    from = floor + 4 * M,
) {
    ray.set(new THREE.Vector3(x, from, z), down);
    let nearest = Infinity;
    let top = floor;
    for (const support of supports)
        support.traverse((object) => {
            if (
                object.raycast === THREE.Object3D.prototype.raycast ||
                !object.layers.test(ray.layers)
            )
                return;
            const mesh = object as THREE.Mesh;
            if (!plain(mesh)) {
                const hits: THREE.Intersection[] = [];
                object.raycast(ray, hits);
                for (const hit of hits)
                    if (hit.distance < nearest) {
                        nearest = hit.distance;
                        top = hit.point.y;
                    }
                return;
            }
            // Mesh.raycast's own steps, in its order: bounding sphere, then
            // box and triangles in the mesh's local space.
            const geometry = mesh.geometry;
            if (geometry.boundingSphere === null)
                geometry.computeBoundingSphere();
            sphere
                .copy(geometry.boundingSphere!)
                .applyMatrix4(mesh.matrixWorld);
            if (!ray.ray.intersectsSphere(sphere)) return;
            const prints = footprints(mesh);
            local.copy(ray.ray).applyMatrix4(prints.inverse);
            if (
                geometry.boundingBox !== null &&
                !local.intersectsBox(geometry.boundingBox)
            )
                return;
            const position = geometry.attributes.position;
            for (const t of prints.at(x, z)) {
                const side = prints.materials[t].side;
                vA.fromBufferAttribute(position, prints.corners[3 * t]);
                vB.fromBufferAttribute(position, prints.corners[3 * t + 1]);
                vC.fromBufferAttribute(position, prints.corners[3 * t + 2]);
                const hit =
                    side === THREE.BackSide
                        ? local.intersectTriangle(vC, vB, vA, true, point)
                        : local.intersectTriangle(
                              vA,
                              vB,
                              vC,
                              side !== THREE.DoubleSide,
                              point,
                          );
                if (!hit) continue;
                point.applyMatrix4(mesh.matrixWorld);
                const distance = ray.ray.origin.distanceTo(point);
                if (
                    distance < ray.near ||
                    distance > ray.far ||
                    distance >= nearest
                )
                    continue;
                nearest = distance;
                top = point.y;
            }
        });
    return nearest < Infinity ? Math.max(top, floor) : floor;
}

const sphere = new THREE.Sphere();
const local = new THREE.Ray();
const [vA, vB, vC, point] = [0, 0, 0, 0].map(() => new THREE.Vector3());

/** Meshes whose hit test is Mesh.raycast over fixed triangles. */
const plain = (mesh: THREE.Mesh) =>
    mesh.isMesh &&
    mesh.raycast === THREE.Mesh.prototype.raycast &&
    mesh.material !== undefined &&
    !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
    !(mesh.geometry.morphAttributes.position && mesh.morphTargetInfluences);

type Footprints = {
    /** Each triangle's vertex indices, as Mesh.raycast walks them. */
    corners: number[];
    materials: THREE.Material[];
    inverse: THREE.Matrix4;
    /** The triangles whose top-down footprint may cover (x, z). */
    at: (x: number, z: number) => number[];
    /** What the triangles were read from, to notice a moved mesh. */
    matrix: number[];
    geometry: THREE.BufferGeometry;
    position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    version: number;
    material: THREE.Material | THREE.Material[];
};
const footprintCache = new WeakMap<THREE.Mesh, Footprints>();

/**
 * A mesh's triangles binned by where they lie seen from above (world x, z),
 * so a downward ray tests only those it can hit. Rebuilt if the mesh moves.
 */
function footprints(mesh: THREE.Mesh): Footprints {
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const { index, drawRange } = geometry;
    const cached = footprintCache.get(mesh);
    const version =
        (position as THREE.BufferAttribute).version * 1e6 +
        (index ? index.version : -1);
    if (
        cached &&
        cached.geometry === geometry &&
        cached.position === position &&
        cached.version === version &&
        cached.material === mesh.material &&
        cached.matrix.every((e, i) => e === mesh.matrixWorld.elements[i])
    )
        return cached;
    // The same triangles, materials and draw range as Mesh.raycast.
    const corners: number[] = [];
    const materials: THREE.Material[] = [];
    const count = index ? index.count : position.count;
    const corner = (j: number) => (index ? index.getX(j) : j);
    const add = (material: THREE.Material, start: number, end: number) => {
        for (let j = start; j < end; j += 3) {
            corners.push(corner(j), corner(j + 1), corner(j + 2));
            materials.push(material);
        }
    };
    if (Array.isArray(mesh.material))
        for (const group of geometry.groups)
            add(
                mesh.material[group.materialIndex!],
                Math.max(group.start, drawRange.start),
                Math.min(
                    count,
                    group.start + group.count,
                    drawRange.start + drawRange.count,
                ),
            );
    else
        add(
            mesh.material,
            Math.max(0, drawRange.start),
            Math.min(count, drawRange.start + drawRange.count),
        );
    // Each footprint's box from above, padded 1 mm against rounding.
    const boxes = new Float64Array((corners.length / 3) * 4);
    const area = new THREE.Box2();
    const v = new THREE.Vector3();
    for (let t = 0; t < materials.length; t++) {
        let x0 = Infinity,
            x1 = -Infinity,
            z0 = Infinity,
            z1 = -Infinity;
        for (let k = 0; k < 3; k++) {
            v.fromBufferAttribute(position, corners[3 * t + k]);
            v.applyMatrix4(mesh.matrixWorld);
            x0 = Math.min(x0, v.x - 1);
            x1 = Math.max(x1, v.x + 1);
            z0 = Math.min(z0, v.z - 1);
            z1 = Math.max(z1, v.z + 1);
        }
        boxes.set([x0, x1, z0, z1], 4 * t);
        // A broken triangle (NaN) can't be hit; leave it out.
        if (x0 <= x1 && z0 <= z1) {
            area.expandByPoint(new THREE.Vector2(x0, z0));
            area.expandByPoint(new THREE.Vector2(x1, z1));
        }
    }
    // About two triangles per cell, at most 64 × 64 cells.
    const n = Math.max(
        1,
        Math.min(64, Math.ceil(Math.sqrt(materials.length / 2))),
    );
    const w = (area.max.x - area.min.x) / n,
        d = area.max.y - area.min.y > 0 ? (area.max.y - area.min.y) / n : 1;
    const cell = (value: number, origin: number, size: number) =>
        Math.min(
            n - 1,
            Math.max(0, Math.floor((value - origin) / (size || 1))),
        );
    const cells: number[][] = Array.from({ length: n * n }, () => []);
    for (let t = 0; t < materials.length; t++) {
        const [x0, x1, z0, z1] = boxes.subarray(4 * t, 4 * t + 4);
        if (!(x0 <= x1 && z0 <= z1)) continue;
        for (let j = cell(z0, area.min.y, d); j <= cell(z1, area.min.y, d); j++)
            for (
                let i = cell(x0, area.min.x, w);
                i <= cell(x1, area.min.x, w);
                i++
            )
                cells[j * n + i].push(t);
    }
    const none: number[] = [];
    const prints: Footprints = {
        corners,
        materials,
        inverse: mesh.matrixWorld.clone().invert(),
        at: (x, z) =>
            area.isEmpty() ||
            x < area.min.x ||
            x > area.max.x ||
            z < area.min.y ||
            z > area.max.y
                ? none
                : cells[cell(z, area.min.y, d) * n + cell(x, area.min.x, w)],
        matrix: [...mesh.matrixWorld.elements],
        geometry,
        position,
        version,
        material: mesh.material,
    };
    footprintCache.set(mesh, prints);
    return prints;
}

/**
 * Drop `object` straight down until its footprint touches the highest
 * surface under it (sampled at its footprint's corners and centre), or with
 * `soft`, until its middle settles `sink` into a cushion.
 */
export function rest(
    object: THREE.Object3D,
    supports: THREE.Object3D[],
    floor: number,
    sink = 0,
    soft = false,
    precise = false,
) {
    object.updateMatrixWorld(true);
    // `precise` for tilted meshes, whose loose box dips below their bottom.
    const box = new THREE.Box3().setFromObject(object, precise);
    let top = floor;
    // On a soft seat, settle into it where the middle lands.
    const samples = soft
        ? [[0.5, 0.5]]
        : [
              [0.5, 0.5],
              [0.2, 0.2],
              [0.8, 0.2],
              [0.2, 0.8],
              [0.8, 0.8],
          ];
    for (const [fx, fz] of samples)
        top = Math.max(
            top,
            surfaceAt(
                supports,
                THREE.MathUtils.lerp(box.min.x, box.max.x, fx),
                THREE.MathUtils.lerp(box.min.z, box.max.z, fz),
                floor,
                box.max.y + 2 * M,
            ),
        );
    object.position.y += top - box.min.y - sink;
    object.updateMatrixWorld(true);
}

/**
 * The top surface of `supports` over `area`, sampled once on an n × n grid
 * (one downward ray each) and read back bilinearly. Cheap to query many
 * times, for fitting soft things into a cushion.
 */
export function heightField(
    supports: THREE.Object3D[],
    area: THREE.Box3,
    floor: number,
    n = 40,
) {
    const h = new Float32Array((n + 1) * (n + 1));
    const w = area.max.x - area.min.x,
        d = area.max.z - area.min.z;
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++)
            h[j * (n + 1) + i] = surfaceAt(
                supports,
                area.min.x + (w * i) / n,
                area.min.z + (d * j) / n,
                floor,
                area.max.y + 4 * M,
            );
    return (x: number, z: number) => {
        const u = ((x - area.min.x) / w) * n,
            v = ((z - area.min.z) / d) * n;
        if (u < 0 || v < 0 || u > n || v > n) return floor;
        const i = Math.min(n - 1, Math.floor(u)),
            j = Math.min(n - 1, Math.floor(v));
        const fu = u - i,
            fv = v - j;
        const at = (a: number, b: number) => h[b * (n + 1) + a];
        return (
            at(i, j) * (1 - fu) * (1 - fv) +
            at(i + 1, j) * fu * (1 - fv) +
            at(i, j + 1) * (1 - fu) * fv +
            at(i + 1, j + 1) * fu * fv
        );
    };
}

/**
 * Lift `object` until no part of it is inside the surface `top` (every
 * sampled vertex at or above it), then let it press in by `sink`. Suits
 * soft, tilted things (a cushion in a bean bag) that must not clip.
 */
export function settle(
    object: THREE.Object3D,
    top: (x: number, z: number) => number,
    sink = 0,
) {
    object.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let lift = -Infinity;
    object.traverse((part) => {
        const mesh = part as THREE.Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.getAttribute('position');
        const every = Math.max(1, Math.floor(position.count / 500));
        for (let i = 0; i < position.count; i += every) {
            v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
            lift = Math.max(lift, top(v.x, v.z) - v.y);
        }
    });
    if (lift === -Infinity) return;
    object.position.y += lift - sink;
    object.updateMatrixWorld(true);
}

/** Scanned shoe length (353 mm) scaled to a UK 9 Spezial (~300 mm). */
const SHOE = 0.3 / 0.353;

/**
 * One of a pair of Night Indigo Handball Spezials. The scan is a right
 * shoe; the left one is the same mesh mirrored across its length, so keep
 * its outer side (and the mirrored gold lettering) out of view.
 */
function spezial(model: THREE.Object3D | undefined, left: boolean) {
    let source: THREE.Mesh | undefined;
    model?.traverse((o) => {
        if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
    });
    if (!source) return undefined;
    const mesh = new THREE.Mesh(source.geometry, source.material);
    mesh.castShadow = mesh.receiveShadow = true;
    const shoe = new THREE.Group();
    shoe.add(mesh);
    shoe.scale.set(SHOE * M, SHOE * M, (left ? -1 : 1) * SHOE * M);
    return shoe;
}

/** Take a named prop mesh out of the Poly Haven bundle, as a fresh copy. */
function prop(props: THREE.Object3D | undefined, name: string) {
    const source = props?.getObjectByName(name) as THREE.Mesh | undefined;
    if (!source) return undefined;
    const mesh = new THREE.Mesh(source.geometry, source.material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
}

export interface LoungeOptions {
    room: THREE.Object3D;
    floor: number;
    /** The Poly Haven prop bundle's scene, if it loaded. */
    props?: THREE.Object3D;
    /** The Night Indigo Handball Spezial scan, if it loaded. */
    shoes?: THREE.Object3D;
    /** Surfaces things may be tossed onto besides the new furniture. */
    sofa?: THREE.Object3D;
    furniture: Furniture;
}

/**
 * Furnish the lounge. Positions are room units with the TV at +Z (screen at
 * z ≈ 18100), the window at -X and the bed at +X.
 */
export function furnishLounge({
    room,
    floor,
    props,
    shoes,
    sofa,
    furniture,
}: LoungeOptions) {
    room.updateMatrixWorld(true);
    const lounge = new THREE.Group();
    lounge.name = 'Lived-in lounge';
    room.add(lounge);
    const place = <T extends THREE.Object3D>(
        object: T,
        name: string,
        x: number,
        z: number,
        yaw: number,
        y = floor,
    ) => {
        object.name = name;
        object.position.set(x, y, z);
        object.rotation.y = yaw;
        lounge.add(object);
        object.updateMatrixWorld(true);
        return object;
    };
    // Facing the screen, give or take: `yaw` turns +Z toward the TV centre,
    // then `off` twists it away the way a bag gets shoved around.
    const towardTV = (x: number, z: number, off: number) =>
        Math.atan2(-x, 18100 - z) + off;

    // Bean bags: the blue one on the window side, twisted off the screen; the
    // burgundy one on the bed side, turned in toward the sofa. Both far
    // enough out to walk between them and the pit.
    const bags = (
        [
            ['Blue bean bag', 'Blue match night bean bag', -9290, 13750, 0.32],
            [
                'Burgundy bean bag',
                'Burgundy match night bean bag',
                9900,
                13600,
                -0.17,
            ],
        ] as const
    ).map(([model, name, x, z, off]) =>
        place(furniture.piece(model), name, x, z, towardTV(x, z, off)),
    );
    const [, redBag] = bags;

    // Window side: side table by the blue bag, a little crooked, with a mug
    // and the succulent; books piled on the floor beside it.
    const table = prop(props, 'side_table_01');
    if (table) {
        table.scale.setScalar(M);
        place(table, 'Lounge side table', -12150, 12600, 0.12);
        rest(table, [], floor);
    }
    const plantParts = [
        'potted_plant_04_pot',
        'potted_plant_04_dirt',
        'potted_plant_04_ground',
        'potted_plant_04_plant',
    ]
        .map((name) => prop(props, name))
        .filter(Boolean) as THREE.Mesh[];
    if (plantParts.length) {
        const plant = new THREE.Group();
        plantParts.forEach((part) => plant.add(part));
        plant.scale.setScalar(M);
        place(plant, 'Side table succulent', -12440, 12360, 0.9);
        if (table) rest(plant, [table], floor);
    }
    const tableMug = place(
        furniture.piece('Desk mug'),
        'Half-drunk coffee mug',
        -11790,
        12860,
        2.1,
    );
    if (table) rest(tableMug, [table], floor);
    const globe = place(
        furniture.piece('Globe lamp'),
        'Globe lamp',
        -12380,
        12950,
        2.4,
    );
    if (table) rest(globe, [table], floor);
    // Its lower shelf keeps the books off the floor.
    place(
        furniture.piece('Book stack'),
        'Books under the side table',
        -12150,
        12600,
        0.35,
        floor + 0.0725 * M,
    );

    // Bed side: the ottoman pulled up as a footrest, skewed; the grey throw
    // half off it; a pillow on the bag and another fallen on the floor;
    // trainers kicked off; a mug left on the floor by the bag.
    const ottoman = prop(props, 'Ottoman_01');
    if (ottoman) {
        ottoman.scale.setScalar(M);
        place(ottoman, 'Leather ottoman footrest', 12500, 16250, 0.22);
        rest(ottoman, [], floor);
    }
    const pillows = ['throw_pillows_01_pillow01', 'throw_pillows_01_pillow02'];
    // One scanned zigzag cushion; the others recovered in plain linen so the
    // pattern is not repeated around the room. The scan's weave stays.
    const recover = (source: THREE.Mesh, color: string) => {
        const scan = source.material as THREE.MeshStandardMaterial;
        const plain = scan.clone();
        plain.map = null;
        plain.color = srgb(color);
        plain.roughness = 1;
        plain.envMapIntensity = 0.4;
        source.material = plain;
    };
    const pillow = (i: number, cover?: string) => {
        const p = prop(props, pillows[i % 2]);
        if (!p) return undefined;
        if (cover) recover(p, cover);
        const holder = new THREE.Group();
        // The pillow mesh lies in its XZ plane with the face up; centre it.
        p.geometry.computeBoundingBox();
        const b = p.geometry.boundingBox!;
        p.position.set(
            -(b.min.x + b.max.x) / 2,
            -b.min.y,
            -(b.min.z + b.max.z) / 2,
        );
        holder.add(p);
        holder.scale.setScalar(M);
        return holder;
    };
    const onBag = pillow(0);
    if (onBag) {
        // Tossed into the seat hollow: of a few ways it could land, it ends
        // up the one sitting lowest (gravity), leaning into the backrest,
        // never through the fabric; it only presses in a centimetre.
        place(onBag, 'Pillow on the burgundy bean bag', 9900, 13600, 0);
        const top = heightField(
            [redBag],
            new THREE.Box3().setFromObject(redBag),
            floor,
        );
        const yaw = redBag.rotation.y;
        const axis = new THREE.Vector3(0, 1, 0);
        let best = { y: Infinity, x: 0, z: 0, tilt: 0 };
        for (const tilt of [0.25, 0.45, 0.65, 0.85])
            for (const dz of [-0.14, -0.08, -0.02, 0.04, 0.1])
                for (const dx of [-0.04, 0.03]) {
                    const local = new THREE.Vector3(
                        dx * M,
                        0,
                        dz * M,
                    ).applyAxisAngle(axis, yaw);
                    onBag.position.set(
                        redBag.position.x + local.x,
                        floor + 2 * M,
                        redBag.position.z + local.z,
                    );
                    onBag.rotation.set(tilt, yaw + 0.3, 0.1, 'YXZ');
                    settle(onBag, top);
                    const centre = new THREE.Box3()
                        .setFromObject(onBag)
                        .getCenter(new THREE.Vector3()).y;
                    if (centre < best.y)
                        best = {
                            y: centre,
                            x: onBag.position.x,
                            z: onBag.position.z,
                            tilt,
                        };
                }
        onBag.position.set(best.x, floor + 2 * M, best.z);
        onBag.rotation.set(best.tilt, yaw + 0.3, 0.1, 'YXZ');
        settle(onBag, top, 0.01 * M);
    }
    const fallen = pillow(1, '#cdbf9f'); // oatmeal linen
    if (fallen) {
        place(fallen, 'Pillow fallen on the floor', 7350, 15150, 0.9);
        rest(fallen, [], floor);
    }
    const onSofa = pillow(1, '#56202f'); // Barça garnet on the blue Dune
    if (onSofa && sofa) {
        place(onSofa, 'Pillow tossed on the Dune', -2180, 11580, -0.6);
        onSofa.rotation.set(0.1, -0.6, 0.14, 'YXZ');
        rest(onSofa, [sofa], floor - 2 * M, 0.065 * M);
    }
    // Night Indigo Spezials, kicked off: one upright with its toe turned
    // toward the bag, the other rolled onto its outer side a stride away.
    const right = spezial(shoes, false);
    if (right) {
        place(right, 'Kicked-off Spezial (right)', 15350, 15900, 2.25);
        rest(right, [], floor, 0, false, true);
    }
    const left = spezial(shoes, true);
    if (left) {
        place(left, 'Kicked-off Spezial (left)', 16250, 16700, 0);
        left.rotation.set(-Math.PI / 2 + 0.14, -2.05, 0.06, 'YXZ');
        rest(left, [], floor, 0, false, true);
    }

    // A knit throw folded in thirds and left on the ottoman.
    if (ottoman) {
        const folded = place(
            furniture.piece('Folded throw'),
            'Folded throw on the ottoman',
            ottoman.position.x - 0.06 * M,
            ottoman.position.z + 0.02 * M,
            ottoman.rotation.y + 0.18,
        );
        rest(folded, [ottoman], floor, 0.012 * M, true);
    }
    return lounge;
}
