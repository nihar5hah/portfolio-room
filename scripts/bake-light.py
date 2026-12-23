# Step 2 of 3 for the room's traced light; see scripts/bake-light-export.js.
#
#   blender -b --factory-startup -P scripts/bake-light.py -- \
#       room-export.bin <out folder> <samples> [light ...]
#
# Path-traces each light of the room by itself (Cycles, soft shadows and
# bounces) onto two pictures, laid out as src/Application/World/LightLayout.ts
# says: the room's shell, and the things in it (a page for each piece of
# furniture, and a grid of light through the air). Writes <light>-room.npy and
# <light>-things.npy for each.
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Vector

source, out, samples, *only = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(out, exist_ok=True)

UNIT = 1 / 3300  # room units to metres
FLOOR, CEILING = -3015, 10885
X, Z = (-18000, 18000), (-6500, 18500)
ROOM = (1024, 704)
RECTS = {
    "floor": (0, 0, 720, 500),
    "ceiling": (728, 0, 288, 200),
    "left": (728, 208, 288, 160),
    "right": (728, 376, 288, 160),
    "back": (0, 508, 508, 196),
    "front": (516, 544, 508, 160),
}
PAGES = 1536
AIR_COUNTS = (44, 17, 31)
AIR_FROM, AIR_TO = (-18000, -4548, -6500), (18000, 10885, 18500)
AIR_ACROSS = 1024 // AIR_COUNTS[0]
THINGS = (1024, PAGES + -(-6 * AIR_COUNTS[1] // AIR_ACROSS) * AIR_COUNTS[2])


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
scene.cycles.max_bounces = 7
scene.cycles.diffuse_bounces = 6
scene.cycles.sample_clamp_indirect = 3
scene.world = bpy.data.worlds.new("Dark")
# Blender's own sky is grey, and would come in through the window.
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0

pictures = {
    "room": bpy.data.images.new("room", *ROOM, float_buffer=True, is_data=True),
    "things": bpy.data.images.new("things", *THINGS, float_buffer=True, is_data=True),
}


def nodes(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.node_tree.nodes.clear()
    return material, material.node_tree


def paint(name, color, translucent=0.0, onto=None):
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
    if onto:
        target = tree.nodes.new("ShaderNodeTexImage")
        target.image = pictures[onto]
        tree.nodes.active = target
    return material


def add(name, data):
    thing = bpy.data.objects.new(name, data)
    scene.collection.objects.link(thing)
    return thing


def solid(name, vertices, faces, material, uvs=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    if uvs:
        layer = mesh.uv_layers.new(name="light")
        for loop, uv in zip(layer.data, uvs):
            loop.uv = uv
    return add(name, mesh)


# --- The furniture, from the page ---------------------------------------
with open(source, "rb") as file:
    length = int(np.fromfile(file, np.uint32, 1)[0])
    room = json.loads(file.read(length))
    total = sum(m["vertices"] for m in room["meshes"])
    points = np.fromfile(file, np.float32, total * 3).reshape(-1, 3)
    indices = np.fromfile(file, np.uint32, sum(m["indices"] for m in room["meshes"]))
    spots = np.fromfile(file, np.float32).reshape(-1, 2)
with open(f"{out}/plan.json", "w") as file:
    json.dump(room["plan"], file)
at = faces_at = page_at = 0
receivers = []
pit = None
for number, m in enumerate(room["meshes"]):
    v = points[at : at + m["vertices"]]
    f = indices[faces_at : faces_at + m["indices"]].astype(np.int32)
    at += m["vertices"]
    faces_at += m["indices"]
    uv = None
    if m["paged"]:
        uv = spots[page_at : page_at + m["vertices"]]
        page_at += m["vertices"]
    path = m["path"]
    if "Pit surround" in path:
        low, high = v.min(0), v.max(0)
        pit = (np.minimum(pit[0], low), np.maximum(pit[1], high)) if pit else (low, high)
    # Glowing things are replaced by real lights below; the fan turns.
    if m["glows"] or "Ceiling fan" in path:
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
    if uv is not None:
        layer = mesh.uv_layers.new(name="light")
        spread = uv[f].copy()
        spread[:, 1] = 1 - spread[:, 1]
        layer.data.foreach_set("uv", spread.astype(np.float32).ravel())
    mesh.polygons.foreach_set("use_smooth", np.ones(len(f) // 3, dtype=bool))
    mesh.update(calc_edges=True)
    mesh.set_sharp_from_angle(angle=math.radians(40))
    color = [min(0.8, max(0.02, c)) for c in m["color"]]
    through = 0.3 if "Curtain <" in path or path.startswith("Curtain") else 0
    mesh.materials.append(paint(f"m{number}", color, through, "things" if uv is not None else None))
    thing = add(f"m{number}", mesh)
    if uv is not None:
        receivers.append(thing)
dark = paint("dark", (0.02, 0.02, 0.02))
bottom = [place((x, FLOOR - 2500, z)) for x, z in ((-20000, -9000), (20000, -9000), (20000, 21000), (-20000, 21000))]
solid("under", bottom, [(0, 1, 2, 3)], dark)  # nothing leaks up the pit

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
        uvs.append(((x + s * w) / ROOM[0], 1 - (y + t * h) / ROOM[1]))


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


opening = [(float(pit[0][k]), float(pit[1][k])) for k in (0, 2)]


def ground(x, z):
    """A hair above the boards, clear of what lies flush with them; on a rug,
    the top of its pile."""
    for rug in room["rugs"]:
        (x0, _, z0), (x1, top, z1) = rug["low"], rug["high"]
        if x0 < x < x1 and z0 < z < z1:
            # A round one's edge would be a staircase; it is thin enough.
            if not rug["round"]:
                return top + 2
    return FLOOR + 4


def lines(low, high, marks, step=250):
    """Grid lines about `step` apart that fall on every mark."""
    stops = sorted({low, high, *(m for m in marks if low < m < high)})
    out = [low]
    for a, b in zip(stops, stops[1:]):
        n = max(1, round((b - a) / step))
        out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return out


xs = lines(*X, [*opening[0], *(r[k][0] for r in room["rugs"] for k in ("low", "high"))])
zs = lines(*Z, [*opening[1], *(r[k][2] for r in room["rugs"] for k in ("low", "high"))])
for x0, x1 in zip(xs, xs[1:]):
    for z0, z1 in zip(zs, zs[1:]):
        x, z = (x0 + x1) / 2, (z0 + z1) / 2
        if opening[0][0] < x < opening[0][1] and opening[1][0] < z < opening[1][1]:
            continue
        y = ground(x, z)
        quad("floor", [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)])
around("left", ((2750, 9650), (200, 5600)), (Z, (FLOOR, CEILING)), lambda a, b: (X[0], b, a))
quad("ceiling", [(x, CEILING, z) for x, z in ((X[0], Z[0]), (X[1], Z[0]), (X[1], Z[1]), (X[0], Z[1]))])
for kind, z in (("back", Z[0]), ("front", Z[1])):
    quad(kind, [(x, y, z) for x, y in ((X[0], FLOOR), (X[1], FLOOR), (X[1], CEILING), (X[0], CEILING))])
quad("right", [(X[1], y, z) for z, y in ((Z[0], FLOOR), (Z[1], FLOOR), (Z[1], CEILING), (Z[0], CEILING))])
shell = solid("shell", vertices, faces, paint("walls", (0.10, 0.11, 0.13), onto="room"), uvs)
shell.data.materials.append(paint("boards", (0.17, 0.105, 0.065), onto="room"))
shell.data.materials.append(paint("ceiling", (0.19, 0.18, 0.165), onto="room"))
middle = place((0, 3000, 6000))
mesh = bmesh.new()
mesh.from_mesh(shell.data)
bmesh.ops.reverse_faces(
    mesh, faces=[f for f in mesh.faces if f.normal.dot(middle - f.calc_center_median()) < 0]
)
mesh.to_mesh(shell.data)
for polygon in shell.data.polygons:
    polygon.material_index = 1 if polygon.normal.z > 0.9 else 2 if polygon.normal.z < -0.9 else 0

# --- Light through the air: a 2 mm cube at every point of a grid, one texel
# a side. Too small to cast a shadow anyone could see ----------------------
step = [(b - a) / n for a, b, n in zip(AIR_FROM, AIR_TO, AIR_COUNTS)]
vertices, faces, uvs = [], [], []
speck = 6.6
for side in range(6):
    axis, sign = side // 2, 1 if side % 2 == 0 else -1
    u, w = [k for k in range(3) if k != axis]
    for level in range(AIR_COUNTS[1]):
        number = side * AIR_COUNTS[1] + level
        ox = number % AIR_ACROSS * AIR_COUNTS[0]
        oy = PAGES + number // AIR_ACROSS * AIR_COUNTS[2]
        for iz in range(AIR_COUNTS[2]):
            for ix in range(AIR_COUNTS[0]):
                p = [AIR_FROM[k] + (i + 0.5) * step[k] for k, i in enumerate((ix, level, iz))]
                base = len(vertices)
                corners = []
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    c = list(p)
                    c[axis] += sign * speck / 2
                    c[u] += a * speck / 2
                    c[w] += b * speck / 2
                    corners.append(c)
                normal = np.cross(np.subtract(corners[1], corners[0]), np.subtract(corners[2], corners[0]))
                if normal[axis] * sign < 0:
                    corners.reverse()
                vertices += [place(c) for c in corners]
                faces.append(tuple(range(base, base + 4)))
                x0, y0 = ox + ix, oy + iz
                uvs += [(a / THINGS[0], 1 - b / THINGS[1]) for a, b in ((x0, y0), (x0 + 1, y0), (x0 + 1, y0 + 1), (x0, y0 + 1))]
air = solid("air", vertices, faces, paint("air", (0.2, 0.2, 0.2), onto="things"), uvs)


# --- The lights ----------------------------------------------------------
def lampshade(spec):
    """The lit linen: a cylinder that glows outwards."""
    radius, height = [s * UNIT for s in spec["size"]]
    middle = place(spec["at"])
    steps = 48
    ring = [(math.cos(t) * radius, math.sin(t) * radius) for t in (k * math.tau / steps for k in range(steps))]
    vertices = [middle + Vector((x, y, z)) for z in (-height / 2, height / 2) for x, y in ring]
    faces = [(k, (k + 1) % steps, (k + 1) % steps + steps, k + steps) for k in range(steps)]
    material, tree = nodes("shade")
    glow = tree.nodes.new("ShaderNodeEmission")
    glow.inputs[1].default_value = spec["watts"] / (math.pi * math.tau * radius * height)
    # Nothing from behind: the inside is the bulb's business.
    back = tree.nodes.new("ShaderNodeNewGeometry")
    clear = tree.nodes.new("ShaderNodeBsdfTransparent")
    mix = tree.nodes.new("ShaderNodeMixShader")
    tree.links.new(back.outputs["Backfacing"], mix.inputs[0])
    tree.links.new(glow.outputs[0], mix.inputs[1])
    tree.links.new(clear.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], tree.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return solid("shade", vertices, faces, material)


def lamp(spec):
    if spec["kind"] == "shade":
        return lampshade(spec)
    kind = {"bulb": "POINT", "panel": "AREA", "sun": "SUN"}[spec["kind"]]
    light = bpy.data.lights.new("light", kind)
    light.energy = spec["watts"]
    thing = add("light", light)
    thing.location = place(spec["at"])
    if kind == "POINT":
        light.shadow_soft_size = spec["size"] * UNIT
        return thing
    if kind == "SUN":
        # Through the west window (-X); in winter it sets south of west (+Z).
        light.angle = math.radians(spec["size"])
        e = math.radians(spec["to"][0])
        aim = place((math.cos(e), -math.sin(e), -spec["to"][1]))
    else:
        light.shape = "RECTANGLE"
        light.size, light.size_y = [s * UNIT for s in spec["size"]]
        light.spread = math.radians(spec["spread"])
        aim = place(spec["to"]) - place(spec["at"])
    if kind == "AREA" and spec["size"][0] < spec["size"][1]:
        # Long side along the wall it runs beside.
        light.size, light.size_y = light.size_y, light.size
        thing.rotation_euler = aim.to_track_quat("-Z", "X").to_euler()
        across = thing.rotation_euler.to_matrix() @ Vector((1, 0, 0))
        if abs(across.y) < 0.7:
            thing.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
            across = thing.rotation_euler.to_matrix() @ Vector((1, 0, 0))
            if abs(across.y) < 0.7:
                light.size, light.size_y = light.size_y, light.size
    else:
        thing.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    return thing


# One receiver, not two hundred: every object is a render of its own.
bpy.ops.object.select_all(action="DESELECT")
for thing in (shell, air, *receivers):
    thing.select_set(True)
bpy.context.view_layer.objects.active = shell
bpy.ops.object.join()
scene.render.bake.margin = 3
scene.render.bake.margin_type = "EXTEND"


# A second scene that only runs Intel's denoiser over a finished picture.
darkroom = bpy.data.scenes.new("darkroom")
darkroom.camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
darkroom.collection.objects.link(darkroom.camera)
darkroom.render.resolution_percentage = 100
darkroom.render.image_settings.file_format = "OPEN_EXR"
darkroom.render.image_settings.color_depth = "32"
darkroom.view_settings.view_transform = "Raw"
tree = darkroom.compositing_node_group = bpy.data.node_groups.new("clean", "CompositorNodeTree")
tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
negative = tree.nodes.new("CompositorNodeImage")
denoiser = tree.nodes.new("CompositorNodeDenoise")
print_ = tree.nodes.new("NodeGroupOutput")
tree.links.new(negative.outputs[0], denoiser.inputs[0])
tree.links.new(denoiser.outputs[0], print_.inputs[0])


def pixels_of(image):
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return np.flipud(pixels.reshape(height, width, 4))[:, :, :3]


def clean(picture):
    """No grain, and edges as sharp as they were."""
    height, width = picture.shape[:2]
    grainy = bpy.data.images.new("grainy", width, height, float_buffer=True, is_data=True)
    pixels = np.ones((height, width, 4), np.float32)
    pixels[..., :3] = np.flipud(picture)
    grainy.pixels.foreach_set(pixels.ravel())
    negative.image = grainy
    darkroom.render.resolution_x, darkroom.render.resolution_y = width, height
    darkroom.render.filepath = os.path.abspath(f"{out}/clean.exr")
    bpy.ops.render.render(write_still=True, scene=darkroom.name)
    result = bpy.data.images.load(darkroom.render.filepath)
    cleaned = pixels_of(result).copy()
    for image in (result, grainy):
        bpy.data.images.remove(image)
    return cleaned


def bake(name, **how):
    started = time.time()
    bpy.ops.object.bake(use_clear=True, **how)
    np.save(f"{out}/{name}-room.npy", clean(pixels_of(pictures["room"])))
    things = pixels_of(pictures["things"]).copy()
    # The grid of air is numbers, not a picture: only the pages are cleaned.
    things[:PAGES] = clean(things[:PAGES])
    np.save(f"{out}/{name}-things.npy", things)
    print("baked", name, f"{time.time() - started:.0f} s", flush=True)


for name, specs in room["lamps"].items():
    if only and name not in only:
        continue
    lights = [lamp(spec) for spec in specs]
    bake(name, type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    for light in lights:
        bpy.data.objects.remove(light)
if not only or "fill" in only:
    # How open each spot is: only what stands close by darkens it.
    scene.world.light_settings.distance = 1.1
    bake("fill", type="AO")
