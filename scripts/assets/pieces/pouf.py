"""A leather pouf: eight gores, a lid, and double-stitched seams, sat on."""

from math import cos, exp, pi, sin, tau

import soft
from mathutils import Vector


def build(kit):
    a = kit.Asset("Pouf")
    r, h, gores = 0.26, 0.36, 8
    # (radius, height) from the floor, up the side and in to the lid's seam.
    profile = [(0.80, 0.0), (0.885, 0.018), (0.945, 0.055), (0.985, 0.11), (1.0, 0.17), (0.995, 0.225), (0.965, 0.275),
               (0.90, 0.316), (0.80, 0.343), (0.66, 0.357), (0.52, 0.36), (0.425, 0.3585), (0.405, 0.3555)]  # fmt: skip

    def skin(u, v):
        k = v * (len(profile) - 1)
        i = min(len(profile) - 2, int(k))
        f = k - i
        rad, z = (profile[i][n] * (1 - f) + profile[i + 1][n] * f for n in (0, 1))
        t = tau * u
        c = (u * gores) % 1
        near = abs(2 * c - 1)
        # Leather swells between the seams; the stuffing has gone down on one side.
        body = sin(pi * min(1, v * 1.05)) ** 0.6
        rad *= 1 - 0.045 * near**5 * body + 0.012 * sin(2 * t + 0.6) * body
        rad += 0.006 * near**3 * sin(z * 120 + 7 * int(u * gores)) * body * (0.5 + 0.5 * sin(z * 31 + int(u * gores)))
        z -= 0.012 * (1 + sin(t + 0.9)) * (z / h) ** 2
        # Creases low down, where it takes the weight.
        rad += 0.004 * exp(-(((z - 0.075) / 0.03) ** 2)) * sin(5 * t + 1)
        return r * rad * cos(t), r * rad * sin(t), z

    # Columns crowd to the seams.
    spots = [0, 0.06, 0.2, 0.4, 0.6, 0.8, 0.94]

    def panels(u, v):
        n = round(u * gores * len(spots))
        return skin((n // len(spots) + spots[n % len(spots)]) / gores, v)

    side = a.sheet(panels, gores * len(spots), len(profile) - 1, "leather_tan", (tau * r, 0.55), wrap=True)
    soft.shade(side, 0.03, 0.5)

    def lid(u, v):
        t, k = tau * u, 1 - v
        rad = 0.408 * k
        x, y, z = skin(u, 1)
        sat = 0.017 * exp(-(((k - 0.1) / 0.55) ** 2))
        return r * rad * cos(t), r * rad * sin(t), z + 0.009 * (1 - k**4) - sat + 0.0015 * sin(5 * t + 9 * k) * k * (1 - k) * 4

    top = a.sheet(lid, 32, 6, "leather_tan", (1, 1), wrap=True)
    for name in ("grain", "light"):
        for loop, uv in zip(top.data.loops, top.data.uv_layers[name].data):
            uv.uv = top.data.vertices[loop.vertex_index].co.xy
    if sum(p.normal.z for p in top.data.polygons) < 0:
        top.data.flip_normals()
    # Welts: one up every seam and one around the lid.
    for g in range(gores):
        soft.cord(a, [Vector(skin(g / gores, k / 12)) for k in range(13)], 0.0036, "leather_tan", sides=4)
    soft.cord(a, [Vector(skin(k / 48, 1)) + Vector((0, 0, 0.001)) for k in range(48)], 0.0036, "leather_tan", sides=4, closed=True)
    # The bottom welts would sink into the floor.
    for part in a.parts:
        for v in part.data.vertices:
            v.co.z = max(v.co.z, 0)
    return a.finish()
