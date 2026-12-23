"""Scanned models from Poly Haven (CC0) and the Embody chair, sized and stood
up for the room.

Needs ROOM_SOURCES to point at a folder with <id>/<id>.gltf for each.
"""

import os

import bpy
from mathutils import Matrix, Vector

#: scan: (name, share of triangles kept, texture pixels)
SCANS = {
    # Herman Miller's own model; it came without an unwrap.
    "embody": ("Embody chair", 1, 0),
    "mid_century_lounge_chair": ("Lounge chair", 1, 1024),
    "ceramic_vase_01": ("Bottle vase", 0.3, 256),
}


def build(kit):
    made = []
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
