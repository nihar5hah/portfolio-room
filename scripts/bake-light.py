# Step 2 of 3 for the room's traced light; see scripts/bake-light-export.js.
#
#   blender -b --factory-startup -P scripts/bake-light.py -- \
#       room-export.bin <out folder> <samples> [light ...]
#
# Path-traces each light of the room by itself onto the floor, walls and
# ceiling (Cycles, soft shadows and bounces) and writes one <light>.npy per
# light. The surfaces are laid out exactly as RECTS in
# src/Application/World/BakedLight.ts, and TILES there lists the lights.
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

source, out, samples, *only = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(out, exist_ok=True)

UNIT = 1 / 3300  # room units to metres
FLOOR, CEILING = -3015, 10885
X, Z = (-18000, 18000), (-6500, 18500)
WIDTH, HEIGHT = 1024, 704
RECTS = {
    "floor": (0, 0, 720, 500),
    "ceiling": (728, 0, 288, 200),
    "left": (728, 208, 288, 160),
    "right": (728, 376, 288, 160),
    "back": (0, 508, 508, 196),
    "front": (516, 544, 508, 160),
}


def place(p):
    """three.js (Y up, room units) to Blender (Z up, metres)."""
    return Vector((p[0], -p[2], p[1])) * UNIT


scene = bpy.context.scene
for thing in list(bpy.data.objects):
    bpy.data.objects.remove(thing)
scene.render.engine = "CYCLES"
cycles = bpy.context.preferences.addons["cycles"].preferences
for kind in ("METAL", "OPTIX", "CUDA", "HIP"):
    try:
        cycles.compute_device_type = kind
    except TypeError:
        continue
    cycles.get_devices()
    for device in cycles.devices:
        device.use = device.type != "CPU"
    scene.cycles.device = "GPU"
    break
scene.cycles.samples = int(samples)
# Stopping early leaves blotches in the dim corners, where they show most.
scene.cycles.use_adaptive_sampling = False
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 5
scene.cycles.sample_clamp_indirect = 4
scene.world = bpy.data.worlds.new("Dark")
# Blender's own sky is grey, and would come in through the window.
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0


def nodes(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.node_tree.nodes.clear()
    return material, material.node_tree


def paint(name, color, translucent=0.0):
    material, tree = nodes(name)
    surface = tree.nodes.new("ShaderNodeBsdfDiffuse")
    surface.inputs[0].default_value = (*color, 1)
    if translucent:
        through = tree.nodes.new("ShaderNodeBsdfTranslucent")
        through.inputs[0].default_value = (*color, 1)
        mix = tree.nodes.new("ShaderNodeMixShader")
        mix.inputs[0].default_value = translucent
        tree.links.new(surface.outputs[0], mix.inputs[1])
        tree.links.new(through.outputs[0], mix.inputs[2])
        surface = mix
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    tree.links.new(surface.outputs[0], output.inputs[0])
    return material


def add(name, data):
    thing = bpy.data.objects.new(name, data)
    scene.collection.objects.link(thing)
    return thing


def solid(vertices, faces, material):
    mesh = bpy.data.meshes.new("mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    return add("mesh", mesh)


def box(centre, size, material):
    corners = [
        place([c + s * d / 2 for c, s, d in zip(centre, size, signs)])
        for signs in [(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    ]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return solid(corners, faces, material)


# --- The furniture, from the page ---------------------------------------
with open(source, "rb") as file:
    length = int(np.fromfile(file, np.uint32, 1)[0])
    room = json.loads(file.read(length))
    total = sum(m["vertices"] for m in room["meshes"])
    points = np.fromfile(file, np.float32, total * 3).reshape(-1, 3)
    indices = np.fromfile(file, np.uint32)
at = faces_at = 0
pit = None
for number, m in enumerate(room["meshes"]):
    v = points[at : at + m["vertices"]]
    f = indices[faces_at : faces_at + m["indices"]].astype(np.int32)
    at += m["vertices"]
    faces_at += m["indices"]
    path = m["path"]
    if "Pit carpet" in path:
        pit = v
    # Glowing things are replaced by real lights below; the fan turns, the
    # desk lamp's own head would block its bulb.
    if m["glows"] or any(
        part in path
        for part in ("Ceiling fan", "TV frame", "diffuser", "transom frame", "Desk lamp")
    ):
        continue
    # The window is a solid panel in the page: sunlight has to get through.
    if "Bangalore window" in path and "Curtain" not in path and np.ptp(v[:, 1]) > 4000:
        continue
    mesh = bpy.data.meshes.new(f"m{number}")
    mesh.vertices.add(len(v))
    mesh.vertices.foreach_set(
        "co", (np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1) * UNIT).astype(np.float32).ravel()
    )
    mesh.loops.add(len(f))
    mesh.loops.foreach_set("vertex_index", f)
    mesh.polygons.add(len(f) // 3)
    mesh.polygons.foreach_set("loop_start", np.arange(0, len(f), 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.validate()
    color = [min(0.8, max(0.02, c)) for c in m["color"]]
    through = 0.55 if "lampshade" in path else 0.35 if "Curtain" in path else 0
    mesh.materials.append(paint(f"m{number}", color, through))
    add(f"m{number}", mesh)
dark = paint("dark", (0.02, 0.02, 0.02))
box((-17680, 2900, 6200), (75, 5400, 60), dark)  # the window's two bars
box((-17680, 2450, 6200), (75, 65, 6900), dark)
box((0, FLOOR - 2500, 6000), (40000, 100, 30000), dark)  # nothing leaks up the pit

# --- The shell, one mesh laid out as the site's tile ---------------------
vertices, faces, uvs = [], [], []


def quad(kind, corners):
    x, y, w, h = RECTS[kind]
    faces.append(tuple(range(len(vertices), len(vertices) + 4)))
    for p in corners:
        vertices.append(place(p))
        across = (p[0] - X[0]) / (X[1] - X[0])
        along = (p[2] - Z[0]) / (Z[1] - Z[0])
        down = 1 - (p[1] - FLOOR) / (CEILING - FLOOR)
        s = along if kind in ("left", "right") else across
        t = along if kind in ("floor", "ceiling") else down
        uvs.append(((x + s * w) / WIDTH, 1 - (y + t * h) / HEIGHT))


def around(kind, hole, outer, corner):
    """A surface with a rectangular hole, as four pieces."""
    (a0, a1), (b0, b1) = outer
    (h0, h1), (k0, k1) = hole
    for a, b in (
        ((a0, h0), (b0, b1)),
        ((h1, a1), (b0, b1)),
        ((h0, h1), (b0, k0)),
        ((h0, h1), (k1, b1)),
    ):
        quad(kind, [corner(a[0], b[0]), corner(a[1], b[0]), corner(a[1], b[1]), corner(a[0], b[1])])


nosing = 150
opening = [(pit[:, k].min() - nosing, pit[:, k].max() + nosing) for k in (0, 2)]
# A hair above the boards, clear of anything lying flush with them.
around("floor", opening, (X, Z), lambda a, b: (a, FLOOR + 4, b))
around("left", ((2750, 9650), (200, 5600)), (Z, (FLOOR, CEILING)), lambda a, b: (X[0], b, a))
quad("ceiling", [(x, CEILING, z) for x, z in ((X[0], Z[0]), (X[1], Z[0]), (X[1], Z[1]), (X[0], Z[1]))])
for kind, z in (("back", Z[0]), ("front", Z[1])):
    quad(kind, [(x, y, z) for x, y in ((X[0], FLOOR), (X[1], FLOOR), (X[1], CEILING), (X[0], CEILING))])
quad("right", [(X[1], y, z) for z, y in ((Z[0], FLOOR), (Z[1], FLOOR), (Z[1], CEILING), (Z[0], CEILING))])
shell = solid(vertices, faces, paint("walls", (0.2, 0.19, 0.185)))
layer = shell.data.uv_layers.new(name="tile")
for loop, uv in zip(layer.data, uvs):
    loop.uv = uv
shell.data.materials.append(paint("boards", (0.16, 0.10, 0.065)))
middle = place((0, 3000, 6000))
mesh = bmesh.new()
mesh.from_mesh(shell.data)
bmesh.ops.reverse_faces(
    mesh, faces=[f for f in mesh.faces if f.normal.dot(middle - f.calc_center_median()) < 0]
)
mesh.to_mesh(shell.data)
for polygon in shell.data.polygons:
    polygon.material_index = int(polygon.normal.z > 0.9)
image = bpy.data.images.new("tile", WIDTH, HEIGHT, float_buffer=True, is_data=True)
for slot in shell.data.materials:
    target = slot.node_tree.nodes.new("ShaderNodeTexImage")
    target.image = image
    slot.node_tree.nodes.active = target


# --- The lights ----------------------------------------------------------
def lamp(kind, position, toward, watts, **settings):
    light = bpy.data.lights.new("light", kind)
    light.energy = watts
    for name, value in settings.items():
        setattr(light, name, value)
    thing = add("light", light)
    thing.location = place(position)
    if toward:
        aim = place(toward) - place(position)
        thing.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    return thing


def bulb(position, watts, radius):
    return lamp("POINT", position, None, watts, shadow_soft_size=radius * UNIT)


def panel(position, toward, width, height, watts, spread=180):
    return lamp(
        "AREA", position, toward, watts,
        shape="RECTANGLE", size=width * UNIT, size_y=height * UNIT, spread=math.radians(spread),
    )  # fmt: skip


def sun(elevation, south, degrees):
    """Through the west window (-X); in winter it sets south of west (+Z)."""
    e = math.radians(elevation)
    ray = (math.cos(e), -math.sin(e), -south)
    return lamp("SUN", (0, 0, 0), ray, 4, angle=math.radians(degrees))


def strip(centre, size, strength):
    material, tree = nodes("strip")
    glow = tree.nodes.new("ShaderNodeEmission")
    glow.inputs[1].default_value = strength
    tree.links.new(glow.outputs[0], tree.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return box(centre, size, material)


desk = room["deskLamp"]
LIGHTS = {
    "ceiling": lambda: [bulb((1300, 8839, 5500), 100, 320), bulb((16900, 1500, 5400), 9, 260)],
    "floorLamp": lambda: [bulb((10100, 620, -3700), 60, 130)],
    "deskLamp": lambda: [
        lamp("SPOT", desk["from"], desk["to"], 60,
             spot_size=desk["angle"] * 2, spot_blend=0.75, shadow_soft_size=90 * UNIT)
    ],  # fmt: skip
    # A wall washer under the brass hood, a hand's width off the wall.
    "picture": lambda: [panel((-550, 4560, -5750), (-550, 900, -6500), 2480, 160, 30, 150)],
    # LED strips hidden on the picture rail, washing the wall above it.
    "cove": lambda: [
        panel((0, 6980, -6120), (0, 9200, -6500), 35600, 90, 40, 170),
        panel((0, 6980, 18120), (0, 9200, 18500), 35600, 90, 40, 170),
        panel((-17620, 6980, 6000), (-18000, 9200, 6000), 90, 24600, 28, 170),
        panel((17620, 6980, 6000), (18000, 9200, 6000), 90, 24600, 28, 170),
    ],
    "bedStrip": lambda: [
        strip((17700, FLOOR + 700, 5650), (60, 35, 5800), 30),
        bulb((16320, FLOOR + 900, 1410), 4, 200),
    ],
    "tv": lambda: [panel((0, 1900, 17950), (0, 1900, 0), 8800, 4800, 40, 170)],
    "neon": lambda: [
        panel((0, 5700, 17750), (0, 5700, 18500), 5400, 500, 16),
        panel((0, 5700, 17740), (0, 5700, 0), 5400, 500, 12),
    ],
    # The sky through the window and the pane over the door.
    "sky": lambda: [
        panel((-17950, 2900, 6200), (0, 2900, 6200), 6900, 5400, 100),
        panel((17700, 5450, 12400), (0, 5450, 12400), 2960, 2060, 18),
    ],
    "sunLow": lambda: [sun(11, 0.30, 1.2)],
    "sunMid": lambda: [sun(36, 0.22, 0.9)],
}

for thing in bpy.data.objects:
    thing.select_set(thing == shell)
bpy.context.view_layer.objects.active = shell
scene.render.bake.margin = 6


def bake(name, **how):
    bpy.ops.object.bake(**how)
    pixels = np.empty(WIDTH * HEIGHT * 4, np.float32)
    image.pixels.foreach_get(pixels)
    np.save(f"{out}/{name}.npy", np.flipud(pixels.reshape(HEIGHT, WIDTH, 4))[:, :, :3])
    print("baked", name, flush=True)


for name, build in LIGHTS.items():
    if only and name not in only:
        continue
    lights = build()
    bake(name, type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    for light in lights:
        bpy.data.objects.remove(light)
if not only or "fill" in only:
    # The even sky fill: only what stands close by darkens it.
    scene.world.light_settings.distance = 1.1
    bake("fill", type="AO")
