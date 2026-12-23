"""Scanned models from Poly Haven (CC0), and Herman Miller's own Embody chair,
sized and stood up for the room.

Needs ROOM_SOURCES to point at a folder with <id>/<id>.gltf for each.
"""

import os

import bmesh
import bpy
import soft
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

#: scan: (name, share of triangles kept, texture pixels)
SCANS = {
    "mid_century_lounge_chair": ("Lounge chair", 1, 1024),
    "ceramic_vase_01": ("Bottle vase", 0.3, 256),
}


#: What the chair's parts are made of here (materials.json).
EMBODY = {
    "Rhythm fabric": "Rhythm fabric", "Back pixel mat": "Back pixel mat", "Graphite frame": "Graphite frame",
    "Graphite base": "Graphite frame", "Arm pads": "rubber", "Casters": "plastic_black", "Knobs": "plastic_black",
    "Gas cylinder": "steel",
}  # fmt: skip


def embody(kit):
    """It came as loose triangles, some facing in and many with nothing
    behind them: the black holes. Weld it, turn every shell outward, back the
    ones that show from behind, and unwrap it in whole panels."""
    a = kit.Asset("Embody chair")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(os.environ["ROOM_SOURCES"], "embody/embody.glb"))
    fresh = [o for o in bpy.data.objects if o not in before]
    parts = [o for o in fresh if o.type == "MESH"]
    for o in parts:
        o.data.transform(o.matrix_world)
        o.parent, o.matrix_world = None, Matrix()
    for o in fresh:
        if o not in parts:
            bpy.data.objects.remove(o)
    points, polygons = [], []
    for o in parts:
        base = len(points)
        points += [v.co.copy() for v in o.data.vertices]
        polygons += [[base + i for i in p.vertices] for p in o.data.polygons]
    tree = BVHTree.FromPolygons(points, polygons)
    ways = [Vector((x, y, z)).normalized() for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-0.4, 0.3, 1)]

    def sees_out(face, side):
        n = face.normal * side
        start = face.calc_center_median() + n * 0.0006
        open_ways = [w for w in ways if w.dot(n) > 0.15]
        return sum(tree.ray_cast(start, w, 3)[0] is None for w in open_ways) / max(1, len(open_ways))

    for o in parts:
        name = o.data.materials[0].name.split(".")[0]
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        front = {f: sees_out(f, 1) for f in bm.faces}
        back = {f: sees_out(f, -1) for f in bm.faces}
        left = set(bm.faces)
        while left:
            shell, queue = [], [left.pop()]
            while queue:
                f = queue.pop()
                shell.append(f)
                for e in f.edges:
                    if len(e.link_faces) == 2:
                        for g in e.link_faces:
                            if g in left:
                                left.remove(g)
                                queue.append(g)
            if sum(back[f] * f.calc_area() for f in shell) > sum(front[f] * f.calc_area() for f in shell):
                bmesh.ops.reverse_faces(bm, faces=shell)
                for f in shell:
                    front[f], back[f] = back[f], front[f]
        # A single skin seen from inside gets a lining a hair behind it.
        open_backs = [f for f in bm.faces if back[f] > 0.12]
        if open_backs:
            copy = bmesh.ops.duplicate(bm, geom=open_backs)["geom"]
            lining = [g for g in copy if isinstance(g, bmesh.types.BMFace)]
            bmesh.ops.reverse_faces(bm, faces=lining)
            bm.normal_update()
            for v in {v for f in lining for v in f.verts}:
                v.co += v.normal * 0.0004
        bm.to_mesh(o.data)
        bm.free()
        o.data.attributes.remove(o.data.attributes["custom_normal"]) if "custom_normal" in o.data.attributes else None
        o.data.uv_layers.new(name="grain")
        part = a.add(o, EMBODY[name], smooth=38 if "fabric" not in name else 60)
        groups = soft.islands(part.data, crumb=0.003)
        soft.flatten(part.data, groups)
        print(f"{name}: {len(part.data.polygons)} faces, {len(open_backs)} lined, {len(groups)} islands")
        soft.shade(part, 0.05, 0.25)
    co = [v.co for p in a.parts for v in p.data.vertices]
    middle = [(min(c[k] for c in co) + max(c[k] for c in co)) / 2 for k in (0, 1)]
    foot = Matrix.Translation((-middle[0], -middle[1], -min(c.z for c in co)))
    for p in a.parts:
        p.data.transform(foot)
    return soft.page(kit, a.finish(), most=110)


def build(kit):
    made = [embody(kit)]
    for scan, (name, keep, pixels) in SCANS.items():
        before = set(bpy.data.objects)
        folder = os.path.join(os.environ["ROOM_SOURCES"], scan)
        kind = next(k for k in ("gltf", "glb") if os.path.exists(f"{folder}/{scan}.{k}"))
        bpy.ops.import_scene.gltf(filepath=f"{folder}/{scan}.{kind}")
        fresh = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in fresh if o.type == "MESH"]
        for o in meshes:
            o.data.transform(o.matrix_world)
            o.parent, o.matrix_world = None, Matrix()
        for o in fresh:
            if o not in meshes:
                bpy.data.objects.remove(o)
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        thing = bpy.context.view_layer.objects.active
        if keep < 1:
            fewer = thing.modifiers.new("fewer", "DECIMATE")
            fewer.ratio = keep
            kit.apply(thing)
        if not thing.data.uv_layers:
            thing.data.uv_layers.new(name="UVMap")
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.2)
            bpy.ops.object.mode_set(mode="OBJECT")
        for material in thing.data.materials:
            for node in material.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image and node.image.size[0] > pixels:
                    node.image.scale(pixels, pixels)
        co = [v.co for v in thing.data.vertices]
        low = Vector([min(c[k] for c in co) for k in range(3)])
        high = Vector([max(c[k] for c in co) for k in range(3)])
        thing.data.transform(Matrix.Translation(-Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))))
        thing.name = thing.data.name = name
        a = kit.Asset(name)
        a.object, a.area = thing, sum(p.area for p in thing.data.polygons)
        made.append(a)
    return made
