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
import re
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
dusky = []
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
    if re.search(r" (plant|palm)$|^Curtain (left|right)$", path.split(" <")[0]):
        dusky.append((v.min(0), v.max(0)))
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
# Painted as the page says, so that it passes on light of its own colour.
shape = room["shell"]
vertices, faces, uvs, paints = [], [], [], []


def quad(kind, corners, color):
    paints.append(tuple(min(0.8, max(0.02, c)) for c in color))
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


def underfoot(x, z):
    """The colour there: the boards', or a rug's."""
    for rug in room["rugs"]:
        (x0, _, z0), (x1, _, z1) = rug["low"], rug["high"]
        across, along = [2 * (v - a) / (b - a) - 1 for v, a, b in ((x, x0, x1), (z, z0, z1))]
        if (math.hypot(across, along) if rug["round"] else max(abs(across), abs(along))) < 1:
            return rug["color"]
    return shape["paint"]["floor"]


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
        quad("floor", [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], underfoot(x, z))
quad("ceiling", [(x, CEILING, z) for x, z in ((X[0], Z[0]), (X[1], Z[0]), (X[1], Z[1]), (X[0], Z[1]))], shape["paint"]["ceiling"])


def wall(kind, ends, point, hole=None, slats=None):
    """Blue below the rail and chalk above it; a real hole for the window or
    the door, and the slats' colour behind the slats. `point(a, y)` is a spot
    `a` along the wall."""
    patches = [((p["low"][0], p["high"][0]), (p["low"][1], p["high"][1])) for p in [slats] if p]
    patches += [(hole["z"], hole["y"])] if hole else []
    along = lines(*ends, [a for spans in patches for a in spans[0]], math.inf)
    up = lines(FLOOR, CEILING, [shape["rail"], *(b for spans in patches for b in spans[1])], math.inf)

    def inside(spans, a, b):
        return spans[0][0] < a < spans[0][1] and spans[1][0] < b < spans[1][1]

    for a0, a1 in zip(along, along[1:]):
        for b0, b1 in zip(up, up[1:]):
            middle = (a0 + a1) / 2, (b0 + b1) / 2
            if hole and inside(patches[-1], *middle):
                continue
            color = shape["paint"]["below" if middle[1] < shape["rail"] else "above"]
            if slats and inside(patches[0], *middle):
                color = slats["color"]
            quad(kind, [point(a0, b0), point(a1, b0), point(a1, b1), point(a0, b1)], color)


wall("back", X, lambda a, b: (a, b, Z[0]), slats=shape.get("slats"))
wall("front", X, lambda a, b: (a, b, Z[1]))
wall("left", Z, lambda a, b: (X[0], b, a), shape["openings"]["window"])
wall("right", Z, lambda a, b: (X[1], b, a), shape["openings"]["door"])
colors = sorted(set(paints))
shell = solid("shell", vertices, faces, paint("shell0", colors[0], onto="room"), uvs)
for k, color in enumerate(colors[1:]):
    shell.data.materials.append(paint(f"shell{k + 1}", color, onto="room"))
for polygon, color in zip(shell.data.polygons, paints):
    polygon.material_index = colors.index(color)
middle = place((0, 3000, 6000))
mesh = bmesh.new()
mesh.from_mesh(shell.data)
bmesh.ops.reverse_faces(
    mesh, faces=[f for f in mesh.faces if f.normal.dot(middle - f.calc_center_median()) < 0]
)
mesh.to_mesh(shell.data)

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
# Points that tell nothing: among a plant's leaves or a drape's folds it is
# always dusk, and under the floor, but for the pit, always night. bake-light-pack.py gives them their
# neighbours' light.
spots_at = np.stack(
    np.meshgrid(*(AIR_FROM[k] + (np.arange(AIR_COUNTS[k]) + 0.5) * step[k] for k in (1, 2, 0)), indexing="ij"), -1
)[..., [2, 0, 1]]
within = lambda low, high: ((spots_at > low) & (spots_at < high)).all(-1)
blind = spots_at[..., 1] < FLOOR
blind &= ~within((pit[0][0], -np.inf, pit[0][2]), (pit[1][0], np.inf, pit[1][2]))
for low, high in dusky:
    blind |= within(low, high)
np.save(f"{out}/blind.npy", blind)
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
# What no surface covers is filled in below.
scene.render.bake.margin = 0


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
    return np.flipud(pixels.reshape(height, width, 4))


def spread(picture, known, reach):
    """Light for the pixels nothing covers, from those beside them: a black
    one would show as an ink line along the edge of a board."""
    known = known.copy()
    picture = picture * known[..., None]
    for _ in range(reach):
        if known.all():
            break
        count = np.zeros(known.shape, np.float32)
        total = np.zeros_like(picture)
        for axis in (0, 1):
            for step in (-1, 1):
                count += np.roll(known, step, axis)
                total += np.roll(picture, step, axis)
        fresh = ~known & (count > 0)
        picture[fresh] = total[fresh] / count[fresh][:, None]
        known |= fresh
    return picture


#: Pixels some surface covers and some light can reach: not the end of a shelf
#: inside its case. The first bake, how open each spot is, tells.
seen = {}
#: Far enough across the room's picture to close the window; on the pages, to
#: reach past the filtering without running into the next piece for long.
REACH = {"room": 64, "things": 8}


def developed(sheet, height):
    pixels = pixels_of(pictures[sheet])[:height]
    if sheet not in seen:
        path = f"{out}/seen-{sheet}.npy"
        if how_open:
            np.save(path, (pixels[..., 3] > 0.5) & (pixels[..., 0] > 0.015))
        seen[sheet] = np.load(path)
    return clean(spread(pixels[..., :3], seen[sheet], REACH[sheet]))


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
    cleaned = pixels_of(result)[..., :3].copy()
    for image in (result, grainy):
        bpy.data.images.remove(image)
    return cleaned


def bake(name, **how):
    started = time.time()
    bpy.ops.object.bake(use_clear=True, **how)
    np.save(f"{out}/{name}-room.npy", developed("room", ROOM[1]))
    things = pixels_of(pictures["things"])[..., :3].copy()
    # The grid of air is numbers, not a picture: only the pages are cleaned.
    things[:PAGES] = developed("things", PAGES)
    np.save(f"{out}/{name}-things.npy", things)
    print("baked", name, f"{time.time() - started:.0f} s", flush=True)


how_open = not only or "fill" in only
if how_open:
    # How open each spot is: only what stands close by darkens it.
    scene.world.light_settings.distance = 1.1
    bake("fill", type="AO")
    how_open = False
for name, specs in room["lamps"].items():
    if only and name not in only:
        continue
    lights = [lamp(spec) for spec in specs]
    bake(name, type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    for light in lights:
        bpy.data.objects.remove(light)
