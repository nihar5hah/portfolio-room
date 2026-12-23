"""The rugs. Real edges and a slight wave; the weave is the material's.

Each lies with its corners flat, and its underside is never modelled.
"""

from math import cos, hypot, sin, tau

import bmesh
import soft


def lay(asset, w, d, mat, thick, columns, rows, wave=0.0016, stray=0.006, edge=None, soften=0.012):
    """A woven rectangle. Returns where its outline runs, for the binding."""

    def at(u, v):
        x, y = (u - 0.5) * w, (v - 0.5) * d
        # No loom and no floor is straight; corners stay down.
        x += stray * sin(2.3 * y + 0.7) * abs(2 * u - 1) ** 3
        y += stray * sin(1.9 * x + 1.1) * abs(2 * v - 1) ** 3
        calm = min(1, 6 * min(max(min(u, 1 - u), min(v, 1 - v)), 0.2))
        z = thick + wave * calm * (sin(3.7 * x + 1 + y) * sin(2.9 * y) + 0.6 * sin(6.1 * x - 4 * y))
        return x, y, z

    def shape(u, v):
        # The outermost ring of squares is the narrow turn down to the floor.
        def ease(t, n, size):
            i = t * n
            e = soften / size
            return 0 if i < 0.5 else e if i < 1.5 else 1 if i > n - 0.5 else 1 - e if i > n - 1.5 else e + (1 - 2 * e) * (i - 1) / (n - 2)

        a, b = ease(u, columns, w), ease(v, rows, d)
        x, y, z = at(a, b)
        return x, y, z if 0 < a < 1 and 0 < b < 1 else 0.0

    top = asset.sheet(shape, columns, rows, mat, (w, d))
    # The turned edge keeps the weave's true scale.
    for name in ("grain", "light"):
        layer = top.data.uv_layers[name].data
        shift = None
        for loop in top.data.loops:
            p = top.data.vertices[loop.vertex_index].co
            shift = shift or (layer[loop.index].uv.x - p.x, layer[loop.index].uv.y - p.y)
            layer[loop.index].uv = (p.x + shift[0], p.y + shift[1])
    # Wool is dyed in batches: soft bands across the loom, and wear in the middle.
    soft.tone(top, lambda v: 0.97 + 0.045 * sin(4.1 * v.co.y + 0.5) * sin(9.7 * v.co.y + 2) + 0.03 * sin(2.2 * v.co.x + 3 * v.co.y))
    if edge:
        count = lambda size: max(6, round(size / 0.16))  # noqa: E731
        ring = []
        for (a, b), (c, e), size in (((0, 0), (1, 0), w), ((1, 0), (1, 1), d), ((1, 1), (0, 1), w), ((0, 1), (0, 0), d)):
            n = count(size)
            ring += [(a + (c - a) * k / n, b + (e - b) * k / n) for k in range(n)]
        tape(asset, [at(u, v) for u, v in ring], edge, thick)
    return at


def tape(asset, ring, mat, thick, inside=0.024):
    """Binding folded over the edge: a flat band on top, rounded outside."""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    profile = [(-inside, thick + 0.0002), (-inside + 0.0015, thick + 0.0022), (-0.002, thick + 0.0022), (0.0035, thick * 0.6), (0.003, 0)]
    count, rings = len(ring), []
    # Each side is a strip of its own: one of ten metres would shrink the whole page.
    run, side = [], 0
    for k, (x, y, z) in enumerate(ring):
        before, after = ring[k - 1], ring[(k + 1) % count]
        a = (x - before[0], y - before[1])
        b = (after[0] - x, after[1] - y)
        na, nb = (hypot(*a), hypot(*b))
        out = (a[1] / na + b[1] / nb, -a[0] / na - b[0] / nb)
        size = hypot(*out)
        corner = size < 1.7
        side += corner
        start = 0.0 if corner or not run else run[-1][1]
        run.append((start, start + nb, side))
        # Mitred where the sides meet.
        miter = 1 / max(0.5, size / 2)
        out = (out[0] / size * miter, out[1] / size * miter)
        rings.append([bm.verts.new((x + out[0] * o, y + out[1] * o, up if up < thick else up + z - thick)) for o, up in profile])
    for k in range(count):
        for i in range(len(profile) - 1):
            f = bm.faces.new([rings[k][i], rings[(k + 1) % count][i], rings[(k + 1) % count][i + 1], rings[k][i + 1]])
            for loop, (end, v) in zip(f.loops, ((0, i), (1, i), (1, i + 1), (0, i + 1))):
                loop[layer].uv = (run[k][end], v * 0.012 + run[k][2] * 0.2)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    return asset.add(bm, mat, grain=None, smooth=50)


def desk(kit):
    a = kit.Asset("Desk rug")
    lay(a, 3.3 - 0.007, 2.4 - 0.007, "wool_tobacco", 0.007, 19, 14, edge="leather_black", stray=0.007)
    return a.finish()


def bedroom(kit):
    """Low pile, its edge bound in sand linen."""
    a = kit.Asset("Bed rug")
    lay(a, 2.2 - 0.007, 3.2 - 0.007, "wool_brick", 0.009, 14, 19, edge="linen_sand", wave=0.002, stray=0.008)
    return a.finish()


def round_rug(kit, name, mat, r, thick, rings, steps, braided=False):
    """`rings`: how far out each circle lies. A braid is sewn on itself, so
    every turn starts the weave afresh and runs around."""
    a = kit.Asset(name)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")

    def edge(t):
        return 1 + 0.005 * sin(3 * t + 0.6) + 0.0035 * sin(5 * t + 2)

    circles = []
    for out, up in rings:
        circles.append([])
        for i in range(steps):
            t = tau * i / steps
            k = out * edge(t) if out > 0.3 * r else out
            wave = 0.0016 * sin(3 * t + 7 * out) * min(1, (r - out) / 0.2) if out < r else 0
            circles[-1].append(bm.verts.new((k * cos(t), k * sin(t), up + wave * (up > 0))))
    middle = bm.faces.new(circles[0])
    for loop in middle.loops:
        loop[layer].uv = loop.vert.co.xy
    for k in range(len(rings) - 1):
        inner, outer = rings[k][0], rings[k + 1][0]
        for i in range(steps):
            j = (i + 1) % steps
            f = bm.faces.new([circles[k][i], circles[k + 1][i], circles[k + 1][j], circles[k][j]])
            for loop, (row, col) in zip(f.loops, ((k, i), (k + 1, i), (k + 1, i + 1), (k, i + 1))):
                if braided:
                    along = tau * (inner + outer) / 2 * col / steps
                    loop[layer].uv = (along + k * 0.37, rings[row][0] + k * 0.11)
                else:
                    loop[layer].uv = loop.vert.co.xy
    cloth = a.add(bm, mat, grain=None, smooth=70 if not braided else 35)
    if braided:
        # The light lies flat whatever the braid does.
        for loop, uv in zip(cloth.data.loops, cloth.data.uv_layers["light"].data):
            uv.uv = cloth.data.vertices[loop.vertex_index].co.xy
        # The stitching between two turns lies in the shade of both.
        soft.tone(cloth, lambda v: 0.6 if 0 < rings[v.index // steps][1] < thick - 0.004 else 1)
    return a


def reading(kit):
    r, t = 0.9, 0.012
    rings = [(0.18, t), (0.42, t), (0.62, t), (0.76, t), (0.85, t), (r - 0.012, t), (r - 0.003, t * 0.7), (r, 0)]
    a = round_rug(kit, "Reading rug", "wool_olive", r, t, rings, 72)
    return a.finish()


def jute(kit):
    r, t, turns = 1.0, 0.011, 7
    rings = [(0.1, t)]
    band = (r - 0.1) / turns
    for k in range(turns):
        o = 0.1 + band * k
        rings += [(o + 0.007, t - 0.005), (o + band * 0.3, t + 0.0005)] if k else [(o + band * 0.5, t)]
        rings.append((o + band - 0.007, t))
    rings[-1] = (r - 0.004, t * 0.75)
    rings.append((r, 0))
    return round_rug(kit, "Jute rug", "jute", r, t, rings, 34, braided=True).finish()


def door(kit):
    a = kit.Asset("Door mat")
    w, d = 0.75, 0.45
    a.box((w, d, 0.004), (0, 0, 0.002), "rubber", 0.0012, 1)
    # Coir is stiff bristle, cut square and trodden down in the middle.
    bm = soft.rounded_box((w - 0.03, d - 0.03, 0.02), (0, 0, 0.003), 0.004, (9, 5, 1))
    for v in bm.verts:
        if v.co.z > 0.008:
            x, y = v.co.x / 0.24, v.co.y / 0.15
            v.co.z += 0.0008 * sin(61 * v.co.x + 40 * v.co.y) - 0.0028 * 2.718 ** -(x * x + y * y)
        v.co.z = max(v.co.z, 0.003)
    a.add(bm, "jute", grain=None, smooth=50)
    return a.finish()


def build(kit):
    return [desk(kit), reading(kit), bedroom(kit), jute(kit), door(kit)]
