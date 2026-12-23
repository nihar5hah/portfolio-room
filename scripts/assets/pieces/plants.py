"""The plants, each in a pot with soil in it.

Needs ROOM_SOURCES to point at a folder with Poly Haven's pachira_aquatica_01
and potted_plant_02 (CC0). The rubber plant and the palm are grown here. All
their leaves share one picture (scripts/assets/foliage.py).

A leaf is smaller than the light map can tell apart, so plants take the light
in the air: place them with `paged` false. What shade they need of their own
is in the grey vertex colour.
"""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector
from pieces.power import run
from soft import tone

#: x, y, width, height of each plant's part of the picture (foliage.py), in
#: pixels of 1024 from the top left.
SHEET = {
    "pachira": (0, 0, 512, 512), "ledge": (512, 0, 256, 256), "pot": (768, 0, 256, 256), "bark": (512, 256, 256, 256),
    "rubber": (768, 256, 256, 512), "rubber old": (0, 512, 256, 512), "rubber young": (256, 512, 256, 512),
    "blade": (512, 512, 128, 512), "petiole": (640, 512, 64, 512), "trunk": (704, 512, 64, 512),
}  # fmt: skip


def spot(part, u, v, inset=2):
    """0..1 in one part of the picture, as this file's UVs (up is up)."""
    x, y, w, h = SHEET[part]
    return (x + inset + u * (w - 2 * inset)) / 1024, 1 - (y + inset + (1 - v) * (h - 2 * inset)) / 1024


def grow(a, bm, mat, light=None):
    """Like Asset.add, but the picture keeps its place."""
    layer = bm.loops.layers.uv["grain"]
    kept = [tuple(loop[layer].uv) for face in bm.faces for loop in face.loops]
    part = a.add(bm, mat, grain=None, smooth=180)
    for uv, keep in zip(part.data.uv_layers["grain"].data, kept):
        uv.uv = keep
    if light:
        tone(part, light)
    return part


def finish(kit, a):
    """Join the parts. No page of light: see the top of this file."""
    bpy.ops.object.select_all(action="DESELECT")
    for part in a.parts:
        part.select_set(True)
        for uv in part.data.uv_layers["light"].data:
            uv.uv = (0, 0)
    bpy.context.view_layer.objects.active = a.parts[0]
    bpy.ops.object.join()
    thing = bpy.context.view_layer.objects.active
    thing.name = thing.data.name = a.name
    thing.data.uv_layers.active = thing.data.uv_layers["grain"]
    thing.data.uv_layers["grain"].active_render = True
    thing.data.color_attributes.active_color = thing.data.color_attributes["tone"]
    a.object, a.area = thing, sum(p.area for p in thing.data.polygons)
    return a


def wall(a, way, room, ease=0.16):
    """Leaves that reach a wall bend along it. `way`: towards the wall, in the
    plant's own axes; `room`: how far it stands from the plant's middle."""
    way = Vector((*way, 0)).normalized()
    for part in a.parts:
        for v in part.data.vertices:
            over = v.co.dot(way) - (room - ease)
            if over > 0:
                v.co -= way * (over - ease * (1 - math.exp(-over / ease)))


def soil(a, radius, z, seed, crumbs=26, at=(0, 0)):
    """Potting soil: a low uneven mound, darker where it meets the pot, with
    loose crumbs lying on it."""
    rng = random.Random(seed)
    waves = [(rng.uniform(14, 60), rng.uniform(14, 60), rng.uniform(0, 7)) for _ in range(6)]

    def ground(x, y):
        r = math.hypot(x, y) / radius
        bumps = sum(math.sin(p * x + q * y + c) for p, q, c in waves) / 6
        return z + 0.05 * radius * (1 - r * r) + 0.028 * radius * bumps * (1 - 0.6 * r**4)

    # A square grid pulled round: no pole in the middle.
    n = 11

    def shape(u, v):
        p, q = 2 * u - 1, 2 * v - 1
        x, y = p * math.sqrt(1 - q * q / 2) * radius, q * math.sqrt(1 - p * p / 2) * radius
        return at[0] + x, at[1] + y, ground(x, y)

    part = a.sheet(shape, n, n, "soil", (2 * radius, 2 * radius))
    for loop, uv in zip(part.data.loops, part.data.uv_layers["grain"].data):
        co = part.data.vertices[loop.vertex_index].co
        uv.uv = co.x + seed, co.y
    tone(part, lambda v: 0.5 + 0.55 * min(1, (1 - math.hypot(v.co.x - at[0], v.co.y - at[1]) / radius) / 0.22))
    bm = bmesh.new()
    for _ in range(crumbs):
        r, t = radius * 0.94 * math.sqrt(rng.random()), rng.uniform(0, math.tau)
        x, y = r * math.cos(t), r * math.sin(t)
        size = rng.uniform(0.0028, 0.0068) * (0.6 + radius * 2)
        turn = Matrix.LocRotScale(Vector((at[0] + x, at[1] + y, ground(x, y) + size * 0.25)), Vector((0, 0, 1)).rotation_difference(Vector([rng.gauss(0, 1) for _ in range(3)])), Vector((size, size * rng.uniform(0.6, 0.9), size * rng.uniform(0.5, 0.8))))
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1, matrix=turn)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < ground(f.calc_center_median().x - at[0], f.calc_center_median().y - at[1]) - 0.001], context="FACES")
    a.add(bm, "soil", smooth=30)
    tone(a.parts[-1], lambda v: 0.95 + 0.25 * math.sin(911 * v.index // 12))
    return ground


def pot(a, profile, mat, level, steps=40):
    """A turned pot. Its inside darkens on the way down to the soil."""
    part = a.lathe(profile, (0, 0, 0), mat, steps, smooth=35)
    rim = max(z for _, z in profile)
    outside = max(r for r, _ in profile)
    inner = {round(r, 5) for r, z in profile[max(range(len(profile)), key=lambda k: profile[k][1]) :]}

    def shade(v):
        r = round(math.hypot(v.co.x, v.co.y), 5)
        if any(abs(r - k) < 2e-5 for k in inner) and v.co.z < rim - 0.004:
            return 0.45
        # And its foot, where the floor is close.
        return 0.72 + 0.28 * min(1, v.co.z / (0.25 * outside)) if v.co.z < 0.25 * outside else 1

    tone(part, shade)
    return part


def scan(kit, folder, wanted):
    """Meshes of a Poly Haven model, in its own metres."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(os.environ["ROOM_SOURCES"], folder, f"{folder}.gltf"))
    fresh = [o for o in bpy.data.objects if o not in before]
    kept = {}
    for o in fresh:
        if o.name in wanted:
            o.data.transform(o.matrix_world)
            o.parent, o.matrix_world = None, Matrix()
            kept[o.name] = o
    for o in fresh:
        if o.name not in kept:
            bpy.data.objects.remove(o)
    return [kept[name] for name in wanted]


def thinned(kit, thing, triangles):
    count = sum(len(p.vertices) - 2 for p in thing.data.polygons)
    if count > triangles:
        fewer = thing.modifiers.new("fewer", "DECIMATE")
        fewer.ratio = triangles / count
        fewer.use_collapse_triangulate = True
        kit.apply(thing)


def adopt(a, thing, part, mat, light=None):
    """A scan's mesh, its picture moved to its place in ours."""
    bm = bmesh.new()
    bm.from_mesh(thing.data)
    bpy.data.objects.remove(thing)
    layer = bm.loops.layers.uv.new("grain")
    old = bm.loops.layers.uv[0]
    for face in bm.faces:
        for loop in face.loops:
            u, v = loop[old].uv
            loop[layer].uv = spot(part, u % 1 if not 0 <= u <= 1 else u, v % 1 if not 0 <= v <= 1 else v, 0)
    bm.loops.layers.uv.remove(old)
    for layers in (bm.loops.layers.color, bm.loops.layers.float_color, bm.verts.layers.float_color):
        for extra in list(layers.values()):
            layers.remove(extra)
    return grow(a, bm, mat, light)


def bent(a, points, radius, part, sides=6, tip=None, mat="foliage", tile=0.5, step=0.05):
    """A stem or stalk through `points`, thinner towards its tip."""
    line = run(points, step)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    rings, gone, side = [], [0.0], None
    for k, p in enumerate(line):
        way = (line[min(k + 1, len(line) - 1)] - line[max(k - 1, 0)]).normalized()
        side = (side - way * side.dot(way)).normalized() if side else way.orthogonal().normalized()
        up = way.cross(side)
        r = radius + ((tip if tip is not None else radius) - radius) * k / (len(line) - 1)
        rings.append([bm.verts.new(p + (side * math.cos(t) + up * math.sin(t)) * r) for t in (i * math.tau / sides for i in range(sides))])
        if k:
            gone.append(gone[-1] + (p - line[k - 1]).length)
    for k in range(len(rings) - 1):
        low = gone[k] / tile % 1
        high = low + (gone[k + 1] - gone[k]) / tile
        if high > 1:
            low, high = low - (high - 1), 1
        for i in range(sides):
            j = (i + 1) % sides
            f = bm.faces.new([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]])
            # There and back round the stem, so no seam shows.
            a0, a1 = (abs(2 * n / sides - 1) for n in (i, i + 1))
            for loop, (u, v) in zip(f.loops, ((a0, low), (a1, low), (a1, high), (a0, high))):
                loop[layer].uv = spot(part, u, v)
    for loop in bm.faces.new(rings[-1]).loops:
        loop[layer].uv = spot(part, 0.5, 0.5)
    grow(a, bm, mat)
    return line


# --- the window corner -------------------------------------------------------
def pachira(kit):
    """A money tree in a matt planter, 1.9 m with it."""
    a = kit.Asset("Window corner plant")
    level = 0.335
    pot(a, [(0, 0), (0.135, 0), (0.142, 0.004), (0.158, 0.05), (0.188, 0.355), (0.19, 0.368), (0.186, 0.375), (0.176, 0.375), (0.172, 0.368), (0.168, level - 0.02)], "ceramic_matte", level)
    ground = soil(a, 0.1705, level - 0.006, 3)
    bark, leaves = scan(kit, "pachira_aquatica_01", ("pachira_aquatica_01_bark_d", "pachira_aquatica_01_leaves_d"))
    thinned(kit, bark, 1500)
    thinned(kit, leaves, 8000)
    # The scan stands four metres from its origin; its foot goes in the soil.
    foot = [v.co for v in bark.data.vertices if v.co.z < min(w.co.z for w in bark.data.vertices) + 0.06]
    middle = sum(foot, Vector()) / len(foot)
    k = 0.837
    stand = Matrix.Translation((0, 0, ground(0, 0) - 0.03)) @ Matrix.Scale(k, 4) @ Matrix.Translation((-middle.x, -middle.y, -min(v.z for v in foot)))
    for thing in (bark, leaves):
        thing.data.transform(stand)
    top = max(v.co.z for v in leaves.data.vertices)

    def crown(v):
        # Leaves deep in the crown and under it get less of the sky.
        out = min(1, math.hypot(v.co.x, v.co.y) / 0.42)
        return 0.72 + 0.2 * out + 0.2 * max(0, (v.co.z - 0.9) / (top - 0.9))

    adopt(a, bark, "bark", "foliage")
    adopt(a, leaves, "pachira", "foliage", crown)
    # The window's wall, with the plant turned 0.7 as the room has it.
    wall(a, (-math.cos(0.7), math.sin(0.7)), 0.395)
    return finish(kit, a)


# --- the ledge over the bed --------------------------------------------------
def ledge(kit):
    """Poly Haven's potted plant 02 at a third of its size, with its soil."""
    a = kit.Asset("Ledge plant")
    k = 0.34
    clay, leaves = scan(kit, "potted_plant_02", ("potted_plant_02_pot", "potted_plant_02_leaves"))
    thinned(kit, clay, 850)
    thinned(kit, leaves, 3500)
    for thing in (clay, leaves):
        thing.data.transform(Matrix.Scale(k, 4))
    rim = max(v.co.z for v in clay.data.vertices)

    def inside(v):
        return 0.5 if v.normal.xy.dot(v.co.xy) < 0 and v.co.z > 0.02 and math.hypot(*v.co.xy) < 0.0755 else 1

    adopt(a, leaves, "ledge", "foliage", lambda v: 0.78 + 0.27 * min(1, max(0, (v.co.z - rim) / 0.12)))
    # The wall behind the ledge, with the plant turned -1.9 as the room has it.
    wall(a, (math.cos(1.9), math.sin(1.9)), 0.092, 0.035)
    adopt(a, clay, "pot", "foliage", inside)
    soil(a, 0.0735, rim - 0.0125, 5, 12)
    return finish(kit, a)


# --- by the door -------------------------------------------------------------
def rubber(kit):
    """Ficus elastica: three stems, thirty stiff glossy leaves, a red sheath
    at each tip, in a terracotta pot on its saucer."""
    a = kit.Asset("Rubber plant")
    rng = random.Random(21)
    level = 0.322
    a.lathe([(0, 0.004), (0.13, 0.004), (0.138, 0), (0.15, 0), (0.172, 0.022), (0.174, 0.028), (0.168, 0.03), (0.147, 0.011), (0, 0.011)], (0, 0, 0), "terracotta", 40, smooth=35)
    pot(a, [(0.0, 0.012), (0.135, 0.012), (0.141, 0.018), (0.178, 0.285), (0.194, 0.287), (0.2, 0.293), (0.203, 0.345), (0.199, 0.352), (0.186, 0.352), (0.183, 0.346), (0.177, level - 0.02)], "terracotta", level)
    ground = soil(a, 0.181, level - 0.004, 8)
    leaf = bmesh.new()
    layer = leaf.loops.layers.uv.new("grain")
    shade = {}

    def blade(base, way, up, long, wide, droop, kind, curl):
        """One leaf: a grid whose midrib arches, its halves lifted a little."""
        rows, half = 8, 3
        side = way.cross(up).normalized()
        up = side.cross(way).normalized()
        grid = []
        at, heading = base.copy(), way.copy()
        for j in range(rows + 1):
            t = j / rows
            if j:
                heading = (heading + Vector((0, 0, -1)) * droop / rows).normalized()
                at = at + heading * long / rows
            over = side.cross(heading).normalized()
            # Broadest past the middle, a short drawn-out tip.
            half_wide = wide / 2 * max(0.02, (math.sin(math.pi * min(1, t * 0.97 + 0.03) ** 0.92) ** 0.62) * (1 - 0.35 * max(0, t - 0.86) / 0.14))
            if j == rows:
                half_wide = 0.0012
            line = []
            for i in range(-half, half + 1):
                s = i / half
                lift = curl * half_wide * abs(s) ** 1.4 + 0.02 * half_wide * math.sin(7 * t + 3 * s + long * 90)
                line.append(leaf.verts.new(at + side * s * half_wide + over * lift))
            grid.append(line)
        k = rng.uniform(0.86, 1.1)
        for line in grid:
            for v in line:
                shade[v] = k * (0.8 + 0.25 * min(1, math.hypot(base.x, base.y) / 0.1) * 0.5 + 0.12 * (base.z / 1.4))
        for j in range(rows):
            for i in range(2 * half):
                f = leaf.faces.new([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]])
                for loop, (p, q) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    loop[layer].uv = spot(kind, p / (2 * half), q / rows)

    stems = ((-0.02, 0.015, 1.175, 0.05, 14), (0.055, -0.02, 0.98, 0.16, 10), (-0.05, -0.045, 0.68, -0.17, 7))
    for number, (x, y, tall, lean, count) in enumerate(stems):
        turn = rng.uniform(0, math.tau)
        z = ground(x, y) - 0.02
        end = Vector((x + lean, y + lean * 0.4 * (-1) ** number, z + tall))
        middle = Vector((x + lean * 0.35 + 0.012, y - 0.01, z + tall * 0.5))
        line = bent(a, [(x, y, z), middle, end], 0.0125 - 0.002 * number, "trunk", 7, 0.0055, step=0.09)
        for k in range(count):
            # Leaves a golden angle apart, closer together near the top.
            t = 0.2 + 0.78 * (k / (count - 1)) ** 0.85
            f = t * (len(line) - 1)
            node = line[int(f)].lerp(line[min(int(f) + 1, len(line) - 1)], f % 1)
            around = turn + k * 2.4 + rng.uniform(-0.2, 0.2)
            rise = 0.15 + 0.75 * t**2 + rng.uniform(-0.12, 0.12)
            out = Vector((math.cos(around), math.sin(around), 0))
            way = (out * math.cos(rise) + Vector((0, 0, 1)) * math.sin(rise)).normalized()
            stalk = rng.uniform(0.035, 0.055)
            foot = node + way * stalk + Vector((0, 0, -0.004))
            bent(a, [node, node + way * stalk * 0.5 + Vector((0, 0, 0.003)), foot], 0.0032, "petiole", 3, 0.0026, step=0.05)
            young = k == count - 1
            long = rng.uniform(0.235, 0.3) * (0.62 if young else 0.86 + 0.14 * math.sin(t * math.pi))
            kind = "rubber young" if k >= count - 2 else "rubber old" if (number, k) in ((0, 1), (2, 0)) else "rubber"
            blade(foot, way, Vector((0, 0, 1)), long, long * rng.uniform(0.44, 0.52), 0.55 + 0.75 * (1 - t) + rng.uniform(-0.15, 0.2), kind, 0.2 + 0.25 * t)
        # The rolled new leaf.
        tip = line[-1]
        bent(a, [tip, tip + Vector((0.004, 0.002, 0.05)), tip + Vector((0.012, 0.004, 0.115))], 0.006, "petiole", 5, 0.0012, step=0.04)
    leaf.verts.index_update()
    light = [shade.get(v, 1) for v in leaf.verts]
    grow(a, leaf, "foliage_gloss", lambda v: light[v.index])
    return finish(kit, a)


# --- the corner by the TV wall -----------------------------------------------
def palm(kit):
    """A kentia: ten fronds that rise, arch and hang, in a coiled basket."""
    a = kit.Asset("Tall palm")
    rng = random.Random(5)
    level = 0.33
    coils, profile = 12, [(0, 0), (0.15, 0)]
    for k in range(coils):
        z = 0.375 * (k + 0.5) / coils
        r = 0.165 + 0.042 * math.sin(math.pi * (0.18 + 0.68 * z / 0.375))
        profile += [(r + 0.0065, z), (r - 0.001, z + 0.375 / coils / 2)]
    profile += [(r - 0.01, 0.381), (r - 0.017, 0.372), (r - 0.018, level - 0.03)]
    part = pot(a, profile, "jute", level, 30)
    # The coils' own shade: a groove between each and the next.
    grooves = {round(p[1], 5) for p in profile[3::2]}
    tone(part, lambda v: 0.62 if any(abs(v.co.z - g) < 1e-4 for g in grooves) and v.co.z < 0.37 else 1.04)
    ground = soil(a, r - 0.0165, level - 0.004, 12)
    leaflets = bmesh.new()
    layer = leaflets.loops.layers.uv.new("grain")
    shade = []
    count = 10
    for n in range(count):
        young = n / (count - 1)
        around = n * 2.4 + rng.uniform(-0.2, 0.2)
        out = Vector((math.cos(around), math.sin(around), 0))
        root = Vector((0.035 * math.cos(around), 0.035 * math.sin(around), ground(0, 0) - 0.02))
        # Old fronds lie wide and low, new ones stand.
        lift, reach = 0.8 + 0.72 * young + rng.uniform(-0.05, 0.05), 0.68 - 0.3 * young + rng.uniform(-0.05, 0.05)
        lift *= 0.92
        high = root + Vector((0, 0, lift)) + out * reach * 0.36
        crest = root + Vector((0, 0, lift * 1.2)) + out * reach * 0.8
        end = root + Vector((0, 0, lift * (1.02 + 0.14 * young))) + out * reach * 1.28
        points = [root, root.lerp(high, 0.5) + out * -0.02, high, crest, end]
        line = bent(a, points, 0.0085, "petiole", 4, 0.0016, tile=0.6, step=0.11)
        fine = run(points, 0.01)
        length = len(fine) - 1
        pairs = 17
        for k in range(pairs):
            t = k / (pairs - 1)
            at = fine[round(length * (0.44 + 0.555 * t))]
            ahead = fine[min(length, round(length * (0.44 + 0.555 * t)) + 2)] - fine[max(0, round(length * (0.44 + 0.555 * t)) - 2)]
            ahead.normalize()
            across = ahead.cross(Vector((0, 0, 1))).normalized()
            up = across.cross(ahead).normalized()
            size = (0.36 * math.sin(math.pi * (0.2 + 0.72 * t)) ** 0.7) * (0.82 + 0.18 * young)
            for side in (-1, 1):
                long = size * rng.uniform(0.9, 1.08)
                wide = 0.034 * (0.65 + 0.35 * math.sin(math.pi * (0.15 + 0.75 * t))) * rng.uniform(0.9, 1.1)
                spread = 0.95 - 0.5 * t + rng.uniform(-0.09, 0.09)
                way = (across * side * math.sin(spread) + ahead * math.cos(spread) + up * rng.uniform(0.1, 0.28)).normalized()
                droop = rng.uniform(0.9, 1.5) * (1.1 - 0.35 * young)
                rows, spine, heading = 4, at.copy(), way
                flat = (up * 0.9 + ahead * 0.25 * side).normalized()
                line3 = []
                for j in range(rows + 1):
                    s = j / rows
                    if j:
                        heading = (heading + Vector((0, 0, -1)) * droop * (0.12 + 0.2 * s)).normalized()
                        spine = spine + heading * long / rows
                    edge = heading.cross(flat).normalized()
                    top = edge.cross(heading).normalized()
                    half = wide / 2 * (0.42 + 1.6 * s if s < 0.35 else 1 - 0.93 * ((s - 0.35) / 0.65) ** 1.6)
                    # A shallow V: that fold is what catches the light.
                    line3.append([leaflets.verts.new(spine + edge * half + top * half * 0.38), leaflets.verts.new(spine), leaflets.verts.new(spine - edge * half + top * half * 0.38)])
                k2 = rng.uniform(0.82, 1.12) * (0.84 + 0.2 * young)
                shade.extend([k2 * (0.86 + 0.16 * j / rows) for j in range(rows + 1) for _ in range(3)])
                for j in range(rows):
                    for i in range(2):
                        f = leaflets.faces.new([line3[j][i], line3[j][i + 1], line3[j + 1][i + 1], line3[j + 1][i]])
                        for loop, (p, q) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                            loop[layer].uv = spot("blade", p / 2, q / rows)
    leaflets.verts.index_update()
    grow(a, leaflets, "foliage", lambda v: shade[v.index])
    # The TV wall behind it, the window's wall beside it.
    wall(a, (0, -1), 0.59)
    wall(a, (-1, 0), 0.68)
    return finish(kit, a)


def build(kit):
    return [pachira(kit), ledge(kit), rubber(kit), palm(kit)]
