"""Build the room's furniture.

    blender -b --factory-startup -P scripts/assets/build.py -- preview <folder> [piece ...]
    blender -b --factory-startup -P scripts/assets/build.py -- export <file.glb> [piece ...]

`piece` is a file in scripts/assets/pieces; none means all of them.
"""

import contextlib
import importlib
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
import kit  # noqa: E402

mode, target, *names = sys.argv[sys.argv.index("--") + 1 :]
pieces = Path(__file__).resolve().parent / "pieces"
names = names or sorted(p.stem for p in pieces.glob("*.py") if p.stem != "__init__")
scene = bpy.context.scene


def clear():
    for thing in list(bpy.data.objects):
        bpy.data.objects.remove(thing)


def gpu():
    cycles = bpy.context.preferences.addons["cycles"].preferences
    cycles.compute_device_type = "METAL"
    cycles.get_devices()
    for device in cycles.devices:
        device.use = device.type != "CPU"
    scene.cycles.device = "GPU"


@contextlib.contextmanager
def quiet():
    """Blender reports every sample and file from C, past sys.stdout."""
    sys.stdout.flush()
    kept, hole = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(hole, 1)
    try:
        yield
    finally:
        sys.stdout.flush()
        os.dup2(kept, 1)
        os.close(kept)
        os.close(hole)


def picture(assets, path, turn=-0.6, lift=0.35):
    """The assets of one file, side by side, under soft evening light."""
    x = 0
    for a in assets:
        b = [Vector(c) for c in a.object.bound_box]
        low, high = min(v.x for v in b), max(v.x for v in b)
        a.object.location.x = x - low
        x += high - low + 0.25
    bpy.context.view_layer.update()
    corners = [a.object.matrix_world @ Vector(c) for a in assets for c in a.object.bound_box]
    low = Vector([min(c[k] for c in corners) for k in range(3)])
    high = Vector([max(c[k] for c in corners) for k in range(3)])
    middle, size = (low + high) / 2, (high - low).length
    bpy.ops.mesh.primitive_plane_add(size=60, location=(middle.x, middle.y, low.z))
    ground = bpy.context.object
    paint = bpy.data.materials.new("ground")
    paint.use_nodes = True
    paint.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.15, 0.14, 1)
    ground.data.materials.append(paint)
    for side, power, warm in ((-1, 260, (1, 0.82, 0.62)), (1, 110, (0.72, 0.84, 1))):
        light = bpy.data.lights.new("light", "AREA")
        light.energy = power * size * size / 6
        light.size = size * 0.8
        light.color = warm
        lamp = bpy.data.objects.new("light", light)
        scene.collection.objects.link(lamp)
        lamp.location = middle + Vector((side * size, -size * 1.1, size * 1.2))
        lamp.rotation_euler = (middle - lamp.location).to_track_quat("-Z", "Y").to_euler()
    scene.world = scene.world or bpy.data.worlds.new("world")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.055, 0.07, 1)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = 50
    way = Vector((math.sin(turn) * math.cos(lift), -math.cos(turn) * math.cos(lift), math.sin(lift)))
    camera.location = middle + way * size * 1.75
    camera.rotation_euler = (middle - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    gpu()
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 900, 670
    scene.render.image_settings.file_format = "JPEG"
    scene.render.filepath = str(path)
    with quiet():
        bpy.ops.render.render(write_still=True)


def plain():
    """glTF carries only the material names; the site brings the maps."""
    for m in bpy.data.materials:
        if m.name in kit.MATERIALS:
            tree = m.node_tree
            for node in [n for n in tree.nodes if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]:
                tree.nodes.remove(node)


def compact(assets):
    """Grain maps are metres and run past 1; packed into 0..1 they shrink to
    16 bits (Furniture.ts GRAIN undoes it). Finished pictures keep theirs."""
    for a in assets:
        mesh = a.object.data
        if "grain" not in mesh.uv_layers:
            continue
        for spot in mesh.uv_layers["light"].data:
            spot.uv = [min(1, max(0, k)) for k in spot.uv]
        whole = [m.name in ("books",) for m in mesh.materials]
        data = mesh.uv_layers["grain"].data
        for polygon in mesh.polygons:
            if whole[polygon.material_index]:
                continue
            for i in polygon.loop_indices:
                u, v = data[i].uv
                data[i].uv = ((u + 8) / 32, (v + 8) / 32)


clear()
made = []
for name in names:
    module = importlib.import_module(f"pieces.{name}")
    assets = module.build(kit)
    assets = assets if isinstance(assets, (list, tuple)) else [assets]
    for a in assets:
        triangles = sum(len(p.vertices) - 2 for p in a.object.data.polygons)
        size = a.object.dimensions
        print(f"{a.name}: {triangles} triangles, {a.area:.1f} m2, {size.x:.2f} x {size.y:.2f} x {size.z:.2f} m", flush=True)
    if mode == "preview":
        Path(target).mkdir(parents=True, exist_ok=True)
        picture(assets, Path(target).resolve() / f"{name}.jpg")
        clear()
        for block in (bpy.data.meshes, bpy.data.lights, bpy.data.cameras):
            for thing in list(block):
                block.remove(thing)
    else:
        made += assets
if mode == "export":
    plain()
    compact(made)
    bpy.ops.object.select_all(action="DESELECT")
    for a in made:
        a.object.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(Path(target).resolve()), use_selection=True, export_apply=True,
        export_animations=False, export_yup=True, export_tangents=False,
        # The tone (kit.TONE), which no material uses once they are only names.
        export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    )  # fmt: skip
