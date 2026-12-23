"""The bed: slept in, then made. Origin on the floor, head toward +Y.

The cloth falls in the order it would: pillows against the headboard, the
duvet over the mattress with its near corner turned back, the wool throw
folded over the foot.
"""

from math import cos, exp, pi, sin, sqrt

import bmesh
import soft
from mathutils import Vector

#: Mattress: half width, foot, head, top.
HALF, FOOT, HEAD, TOP = 0.9, -1.04, 0.97, 0.52


def headboard(frame):
    """Eight upholstered channels, sewn through to the board."""
    w, d, low, high, count = 1.96, 0.085, 0.2, 1.09, 8
    front = 1.105 - d
    bm = soft.rounded_box((w, d, high - low), (0, front + d / 2, (low + high) / 2), 0.03, (64, 2, 12))
    # Columns gather at the seams, where the cloth turns.
    for v in bm.verts:
        c = (v.co.x / w + 0.5) * count
        k = min(count - 1, int(c))
        t = c - k
        v.co.x = ((k + t - 0.11 * sin(2 * pi * t)) / count - 0.5) * w
    pad = frame.add(bm, "linen_headboard", grain=None, smooth=180)

    def stuffing(p, n):
        c = (p.x / w + 0.5) * count
        t = abs(2 * (c - int(max(0, min(count - 1e-6, c)))) - 1)
        puff = sqrt(max(0, 1 - t**2.6))
        # Small gathers beside each seam, none alike.
        gather = 0.0016 * t**6 * sin(p.z * 95 + 9 * int(c)) * sin(p.z * 37 + 5 * int(c))
        slack = 0.002 * sin(7 * p.z + 3 * int(c)) * puff
        return (0.026 * puff + gather + slack) * max(0, -n.y, n.z * 0.8)

    soft.press(pad, stuffing)
    soft.shade(pad, 0.035, 0.45)
    # It stands on two feet, clear of the skirting.
    for side in (-1, 1):
        frame.box((0.09, 0.05, 0.22), (side * 0.86, 1.07, 0.11), "walnut_dark", grain="z")


def stead(kit):
    frame = kit.Asset("Bed frame")
    for side in (-1, 1):
        frame.box((0.034, 2.06, 0.17), (side * (HALF + 0.024), -0.045, 0.235), "walnut", 0.004, 3, grain="y")
    frame.box((1.916, 0.034, 0.17), (0, FOOT - 0.052, 0.235), "walnut", 0.004, 3, edge=0.008)
    frame.box((1.8, 2.03, 0.02), (0, -0.03, 0.262), "walnut_dark", 0)
    for x in (-0.86, 0.86):
        for y in (-1.0, 0.86):
            frame.cylinder(0.019, 0.152, (x, y, 0.076), "walnut_dark", 0.002, steps=16, top=0.027)
    headboard(frame)
    return frame


def sheeted(kit):
    """The mattress in its fitted sheet, pulled at the corners."""
    mattress = kit.Asset("Mattress")
    size = (2 * HALF, HEAD - FOOT, TOP - 0.272)
    bm = soft.rounded_box(size, (0, (HEAD + FOOT) / 2, (TOP + 0.272) / 2), 0.06, (26, 30, 4))
    core = mattress.add(bm, "linen_white", grain=None, smooth=180)

    def pull(p, n):
        a, b = HALF - abs(p.x), min(p.y - FOOT, HEAD - p.y)
        near = exp(-((a * a + b * b) / 0.07))
        creases = 0.007 * near * sin(34 * (a - b)) * (1 - 0.4 * abs(n.z))
        # Where someone lay: long shallow creases, running to the middle.
        slept = 0.0045 * sin(21 * p.x + 9 * p.y + 2 * sin(5 * p.y)) * exp(-((p.x - 0.4) ** 2) / 0.12) * max(0, n.z)
        return creases + slept - 0.012 * exp(-((p.x - 0.42) ** 2 + (p.y - 0.3) ** 2) / 0.12) * max(0, n.z)

    return mattress, soft.press(core, pull)


def heads_down(kit, core, board):
    """Two square on the headboard, two slept on."""
    pillows = kit.Asset("Pillows")
    made = []
    for i, (x, y, z, lean, yaw, roll) in enumerate((
        (-0.45, 0.83, 0.755, 1.12, 0.03, 0.02), (0.45, 0.825, 0.755, 1.08, -0.04, -0.03),
        (-0.43, 0.60, 0.68, 0.5, -0.03, 0), (0.47, 0.565, 0.67, 0.42, 0.1, 0),
    )):  # fmt: skip
        back = i < 2
        dent = [] if back else [soft.head((0.12, 0.15, 0.12), (x + 0.03, y + 0.02, 0.98), (0, 0.02, (-0.16, -0.19)[i - 2]))]
        made.append(
            soft.cushion(
                kit, pillows, (0.66, 0.44, 0.17) if back else (0.68, 0.45, 0.17), "linen_white",
                (x, y, z), (lean, roll, yaw), corner=0.045, flange=0.045 if back else 0, piping=None if back else "linen_sand",
                air=26 if back else 24, bend=0.3, cells=32, colliders=[core, *board, *made], heads=dent, seed=i + 3, tris=2600,
            )  # fmt: skip
        )
    return pillows, made


WIDE, LONG, LOFT = 2.36, 1.96, 0.056


def filled(asset, cloth, mat):
    """Give the fallen cover its filling: boxes of down, a sewn edge."""
    mesh = cloth.data
    layer = mesh.uv_layers["grain"].data
    flat = {}
    for loop in mesh.loops:
        flat[loop.vertex_index] = layer[loop.index].uv.copy()
    nx, ny = 6, 5
    top, low = [], []
    for v in mesh.vertices:
        u, t = flat[v.index]
        edge = min(u, WIDE - u, t, LONG - t)
        full = min(1, max(0, edge) / 0.085)
        puff = (abs(sin(pi * u / WIDE * nx)) * abs(sin(pi * t / LONG * ny))) ** 0.45
        # Gathers along the stitching, and down that has wandered.
        near = 1 - puff
        gather = 0.0022 * near * sin(95 * (u + t)) * sin(61 * (u - t) + 1)
        drift = 0.86 + 0.14 * sin(5.1 * u + 1.3) * sin(4.3 * t + 0.4)
        half = 0.5 * LOFT * sqrt(1 - (1 - full) ** 2) * (0.34 + 0.8 * puff) * drift + gather * full
        # The sewn edge stays a flat seam, 8 mm wide.
        half = max(half if edge > 0.008 else 0, 0.0022)
        top.append(v.co + v.normal * half)
        low.append(v.co - v.normal * half * 0.8)
    bm = bmesh.new()
    grain = bm.loops.layers.uv.new("grain")
    above, below = [bm.verts.new(p) for p in top], [bm.verts.new(p) for p in low]
    for p in mesh.polygons:
        for skin, order in ((above, 1), (below, -1)):
            ids = list(p.vertices)[::order]
            f = bm.faces.new([skin[i] for i in ids])
            for loop, i in zip(f.loops, ids):
                loop[grain].uv = (flat[i].x * order + (0 if order > 0 else 2 * WIDE + 0.3), flat[i].y)
    edges = [e.vertices for e in mesh.edges]
    uses = {}
    for p in mesh.polygons:
        for a, b in p.edge_keys:
            uses[(a, b)] = uses.get((a, b), 0) + 1
    for (a, b), n in uses.items():
        if n == 1:
            f = bm.faces.new([above[a], above[b], below[b], below[a]])
            for loop, i in zip(f.loops, (a, b, b, a)):
                loop[grain].uv = flat[i]
    del edges
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return asset.add(bm, mat, grain=None, smooth=180)


def quilt(kit, colliders):
    duvet = kit.Asset("Duvet")
    r, slope = 0.04, -0.17
    start, along, over = Vector((0, 0.1)), Vector((cos(slope), sin(slope))), Vector((-sin(slope), cos(slope)))
    cells, rows = 66, 55
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    points = []
    for j in range(rows + 1):
        for i in range(cells + 1):
            x, y = soft.rounded((i / cells - 0.5) * WIDE, (j / rows - 0.5) * LONG, WIDE, LONG, 0.24)
            p = Vector((x, y - 0.35))
            s = (p - start).dot(over)
            # Surplus cloth, so it settles into rumples and not a tent.
            z = TOP + 0.09 + 0.03 * sin(6.5 * p.x + 3 * p.y) + 0.02 * sin(11 * p.y - 5 * p.x + 1) + 0.012 * sin(15 * p.x + 8 * p.y)
            if s > 0:
                foot = p - over * s
                if s < pi * r:
                    p, z = foot + over * r * sin(s / r), z + r * (1 - cos(s / r))
                else:
                    p, z = foot - over * (s - pi * r), z + 2 * r
            points.append(bm.verts.new((p.x, p.y, z)))
    del along
    for j in range(rows):
        for i in range(cells):
            k = j * (cells + 1) + i
            f = bm.faces.new([points[k], points[k + 1], points[k + cells + 2], points[k + cells + 1]])
            for loop, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[layer].uv = (u / cells * WIDE, v / rows * LONG)
    cover = soft.thing(bm, "duvet")
    soft.fall(kit, cover, colliders, 60, gap=0.014, own=0.012, mass=0.2, stretch=22, bend=1, friction=25)
    finer = cover.modifiers.new("finer", "SUBSURF")
    finer.levels = 1
    kit.apply(cover)
    full = filled(duvet, cover, "linen_white")
    import bpy

    bpy.data.objects.remove(cover)
    return duvet, full


def folded(kit, colliders):
    """Garnet wool, folded in three and laid over the foot."""
    throw = kit.Asset("Bed throw")
    long, wide, cells, rows = 2.46, 0.5, 60, 12
    bm = bmesh.new()
    for j in range(rows + 1):
        for i in range(cells + 1):
            x, y = (i / cells - 0.5) * long, (j / rows - 0.5) * wide
            bm.verts.new((x + 0.02, y - 0.74 + 0.035 * x + 0.02 * sin(2.5 * x), 0.72 + 0.006 * sin(17 * x + 5 * y)))
    bm.verts.ensure_lookup_table()
    for j in range(rows):
        for i in range(cells):
            k = j * (cells + 1) + i
            bm.faces.new([bm.verts[n] for n in (k, k + 1, k + cells + 2, k + cells + 1)])
    band = soft.thing(bm, "throw")
    soft.fall(kit, band, colliders, 60, gap=0.006, mass=0.6, stretch=25, bend=4, friction=30)
    # Heavy wool bridges a rumple, it does not climb into it.
    heavy = band.modifiers.new("heavy", "SMOOTH")
    heavy.factor, heavy.iterations = 0.5, 8
    kit.apply(band)
    grid = [[band.data.vertices[j * (cells + 1) + i] for i in range(cells + 1)] for j in range(rows + 1)]

    def on(i, s):
        t = max(0, min(rows, (s / wide + 0.5) * rows))
        j = min(rows - 1, int(t))
        a, b = grid[j][i], grid[j + 1][i]
        p = a.co.lerp(b.co, t - j)
        # Past its edges the band goes straight on.
        beyond = s - (t / rows - 0.5) * wide
        return p + (b.co - a.co).normalized() * beyond, a.normal.lerp(b.normal, t - j).normalized()

    # Across the band: two folds toward the foot, a fold and the loose end behind.
    e = wide / 2
    front = [(-e + 0.012, 0), (-e, 0.0045), (-e + 0.002, 0.0085), (-e + 0.013, 0.0095), (-e - 0.003, 0.0125), (-e - 0.0045, 0.0175), (-e + 0.004, 0.0215)]
    middle = [(-e + wide * k / 9, 0.0225) for k in range(1, 9)]
    back = [(e - 0.012, 0.0215), (e - 0.006, 0.018), (e - 0.014, 0.0135), (e + 0.001, 0.0115), (e + 0.004, 0.006), (e - 0.01, 0)]
    profile = front + middle + back
    reach = [0.0]
    for a, b in zip(profile, profile[1:]):
        reach.append(reach[-1] + sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2))
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    rings = []
    for i in range(cells + 1):
        ring = []
        for k, (s, n) in enumerate(profile):
            # Nobody folds a blanket true.
            stray = 0.007 * sin(3.1 * i / cells * 5 + 1) if 4 <= k < len(front) else 0.009 * sin(i / cells * 9) if len(front) + 8 <= k < len(front) + 11 else 0
            p, normal = on(i, s + stray)
            ring.append(bm.verts.new(p + normal * (n + 0.001 + 0.0018 * sin(i * 0.9 + s * 21) * (n > 0.02))))
        rings.append(ring)
    for i in range(cells):
        for k in range(len(profile) - 1):
            f = bm.faces.new([rings[i][k], rings[i + 1][k], rings[i + 1][k + 1], rings[i][k + 1]])
            for loop, (a, b) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                loop[layer].uv = (a / cells * long, reach[b])
    for ring in (rings[0], rings[-1][::-1]):
        f = bm.faces.new(ring)
        for loop in f.loops:
            loop[layer].uv = (loop.vert.co.y, loop.vert.co.z)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    wool = throw.add(bm, "wool_garnet", grain=None, smooth=65)
    soft.shade(wool, 0.02, 0.5)
    roots = []
    for i, step in ((0, 1), (cells, -1)):
        for k in range(42):
            s = -e + 0.006 + (wide - 0.012) * k / 41
            p, normal = on(i, s)
            q, _ = on(i + step, s)
            roots.append((p + normal * (0.0065 if k % 2 else 0.0165), (p - q).normalized() + Vector((0, 0, -0.5))))
    ends = soft.fringe(throw, roots, "wool_garnet", 0.066, 0.0042, 2)
    import bpy

    bpy.data.objects.remove(band)
    return throw, wool, ends


def build(kit):
    frame = stead(kit)
    mattress, core = sheeted(kit)
    pillows, heads = heads_down(kit, core, [p for p in frame.parts if p.data.materials[0].name == "linen_headboard"])
    # The covers of the cushions are parts too; the piping is only cord.
    rails = frame.parts[:3]
    duvet, cover = quilt(kit, [core, *rails])
    throw, wool, ends = folded(kit, [cover])
    # What the bed hides of itself goes first, so the rest can be finer.
    everything = [*frame.parts, *mattress.parts, *pillows.parts, cover, wool]
    for parts in ([cover], [core], pillows.parts, [wool], frame.parts):
        soft.bare(parts, [p for p in everything if p not in parts], rings=2)
    soft.shade(cover, 0.07, 0.3)
    soft.thin(kit, cover, 8400)
    soft.thin(kit, core, 900)
    for h in heads:
        soft.thin(kit, h, 1000)
    soft.thin(kit, next(p for p in frame.parts if len(p.data.vertices) > 900), 2300)
    del ends
    return [frame.finish(), mattress.finish(), duvet.finish(), soft.page(kit, pillows.finish()), throw.finish()]
