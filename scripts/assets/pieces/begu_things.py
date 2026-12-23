"""Begu's corner: a stuffed bolster with a low way in, the pad he has lain a
hollow into, and two stoneware bowls on their mat."""

import random
from math import atan2, cos, exp, hypot, pi, sin, tau

import bmesh
import soft
from mathutils import Vector

W, D = 0.95, 0.80


def bed(kit):
    a = kit.Asset("Begu bed")
    around, turns = 84, 13
    seams = 7

    def fat(t):
        # The way in is at the front (-Y): half as high.
        return 0.093 - 0.034 * exp(-((atan2(sin(t + pi / 2), cos(t + pi / 2)) / 0.5) ** 2))

    def roll(u, v):
        t, b = tau * u, tau * v
        r = fat(t)
        # Panels: stuffing swells between the seams and strains at each one.
        c = abs(2 * ((u * seams + 0.25) % 1) - 1)
        swell = 1 - 0.2 * c**8 + 0.035 * sin(3 * t + 1) + 0.02 * sin(8 * t)
        inward = max(0, -cos(b))
        pucker = 0.0065 * (0.35 + inward) * sin(38 * t + 2 * sin(5 * t) + 1.5 * sin(b)) * (0.4 + 0.6 * c**3)
        r = r * swell + pucker
        out = r * cos(b)
        up = r * sin(b)
        # Its own weight flattens the underside.
        z = max(0.0, up + fat(t) * 0.86) * 1.06
        mid = 0.093
        x = (W / 2 - mid + out * (1.04 if out > 0 else 0.96)) * cos(t)
        y = (D / 2 - mid + out * (1.04 if out > 0 else 0.96)) * sin(t)
        return x, y, z

    ring = a.sheet(roll, around, turns, "terry_taupe", (2.5, 0.5), wrap=True)
    soft.shade(ring, 0.05, 0.4)
    # The welt that closes the bolster, low on the outside.
    soft.cord(a, [Vector(roll(k / 64, 0.955)) for k in range(64)], 0.0035, "terry_taupe", sides=4, closed=True)

    pw, pd = W - 0.26, D - 0.26

    def pad(u, v):
        t, k = tau * u, 1 - v
        reach = 1.0
        x, y = k * reach * pw / 2 * cos(t), k * reach * pd / 2 * sin(t)
        full = 0.104 - 0.06 * k**7
        # Where he curls up: a hollow behind the middle, creases running to it.
        dx, dy = (x + 0.03) / 0.19, (y - 0.02) / 0.145
        near = exp(-(dx * dx + dy * dy))
        ray = atan2(dy, dx)
        far = hypot(dx, dy)
        crease = 0.009 * exp(-(((far - 1.25) / 0.55) ** 2)) * sin(7 * ray + 2.5 * far) * (0.6 + 0.4 * sin(3 * ray + 1))
        return x, y, full - 0.042 * near + crease + 0.0025 * sin(17 * x + 5) * sin(19 * y)

    lie = a.sheet(pad, 48, 12, "teddy_cream", (1, 1), wrap=True)
    for name in ("grain", "light"):
        for loop, uv in zip(lie.data.loops, lie.data.uv_layers[name].data):
            uv.uv = lie.data.vertices[loop.vertex_index].co.xy
    if sum(p.normal.z for p in lie.data.polygons) < 0:
        lie.data.flip_normals()
    soft.shade(lie, 0.05, 0.3)
    return a.finish()


def bowls(kit):
    a = kit.Asset("Begu bowl")
    # A rubber mat with a lip, so the water stays on it.
    bm = bmesh.new()
    rings = []
    for inset, up in ((0, 0), (0, 0.006), (0.002, 0.0078), (0.006, 0.0078), (0.009, 0.0045)):
        w, d, r = 0.60 - 2 * inset, 0.35 - 2 * inset, 0.045 - inset
        rings.append([
            bm.verts.new((sx * (w / 2 - r) + r * cos(t), sy * (d / 2 - r) + r * sin(t), up))
            for k, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))) for t in (pi / 2 * (k + i / 6) for i in range(7))
        ])  # fmt: skip
    for low, high in zip(rings, rings[1:]):
        for i in range(len(low)):
            j = (i + 1) % len(low)
            bm.faces.new([low[i], low[j], high[j], high[i]])
    bm.faces.new(rings[-1])
    a.add(bm, "rubber", smooth=40)
    ware = [(0, 0.006), (0.058, 0.006), (0.061, 0.008), (0.075, 0.03), (0.0835, 0.055), (0.0845, 0.0605), (0.0825, 0.0635),
            (0.0795, 0.0625), (0.077, 0.056), (0.067, 0.03), (0.056, 0.0175), (0.04, 0.0145), (0, 0.014)]  # fmt: skip
    for x, y in ((-0.142, 0.012), (0.146, -0.008)):
        a.lathe(ware, (x, y, 0), "ceramic_matte", 30)
    # Water, a finger below the rim.
    a.lathe([(0.0745, 0.0495), (0.072, 0.0488), (0, 0.0488)], (-0.142, 0.012, 0), "glass", 30)
    # What he left.
    rng = random.Random(6)
    for k in range(17):
        t, r = rng.uniform(0, tau), 0.045 * rng.random() ** 0.7
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0058)
        bmesh.ops.scale(bm, vec=(1, 1, 0.62), verts=bm.verts)
        z = 0.0178 + 0.25 * max(0, r - 0.03) + 0.004 * (k > 12)
        a.add(bm, "leather_tan", (0.146 + r * cos(t), -0.008 + r * sin(t), z), (rng.uniform(-0.4, 0.4), 0, rng.uniform(0, 3)), smooth=180)
    return soft.page(kit, a.finish())


def build(kit):
    return [bed(kit), bowls(kit)]
