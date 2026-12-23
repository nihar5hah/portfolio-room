"""The conversation pit's edge, walls and carpet, and one leather tatami pad.

The surround stands with the pit's middle at the origin and its floor at z = 0.
"""

import math

import bmesh

U = 1 / 3300
W, L, DROP = 8355 * U, 10722 * U, 1533 * U


def surround(kit):
    a = kit.Asset("Pit surround")
    n, x, y = 0.0455, W / 2, L / 2
    ring = [(-x, -y), (x, -y), (x, y), (-x, y)]
    # Walnut nosing, mitred, its room edge eased; it stands 4 mm proud.
    top = DROP + 0.0045
    lip = [(0, DROP - 0.026), (0, top - 0.004), (-0.0012, top - 0.0012), (-0.004, top), (-n + 0.004, top), (-n + 0.0012, top - 0.0012), (-n, top - 0.004), (-n, DROP - 0.026)]
    a.molding(lip, ring, "walnut", closed=True)
    # Veneered walls, in panels with fine shadow gaps, on a dark skirting.
    high = DROP - 0.036
    for side in (-1, 1):
        for k in range(4):
            cy = -y + L * (k + 0.5) / 4
            a.box((0.02, L / 4 - 0.003, high - 0.03), (side * (x + 0.013), cy, 0.03 + (high - 0.03) / 2), "walnut_dark", 0.0012, grain="y")
        for k in range(3):
            cx = -x + W * (k + 0.5) / 3
            a.box((W / 3 - 0.003, 0.02, high - 0.03), (cx, side * (y + 0.013), 0.03 + (high - 0.03) / 2), "walnut_dark", 0.0012)
        a.box((0.02, L, 0.03), (side * (x + 0.016), 0, 0.015), "matte_black", 0)
        a.box((W, 0.02, 0.03), (0, side * (y + 0.016), 0.015), "matte_black", 0)
    a.box((W + 0.03, L + 0.03, 0.012), (0, 0, -0.006), "carpet", 0)
    # The floor is built round it: nothing outside the walls is ever seen.
    for part in a.parts:
        bm = bmesh.new()
        bm.from_mesh(part.data)
        buried = [
            f for f in bm.faces
            if f.normal.z < -0.5
            or (f.normal.x * f.calc_center_median().x > 0.001 and abs(f.normal.x) > 0.7)
            or (f.normal.y * f.calc_center_median().y > 0.001 and abs(f.normal.y) > 0.7)
        ]  # fmt: skip
        bmesh.ops.delete(bm, geom=[f for f in buried if f.calc_center_median().z < DROP - 0.004], context="FACES")
        bm.to_mesh(part.data)
        bm.free()
    return a.finish()


def pad(kit):
    a = kit.Asset("Tatami pad")
    w, d, h = W / 4 - 0.004, 2310 * U - 0.004, 810 * U
    base = 0.05
    a.box((w - 0.012, d - 0.012, base), (0, 0, base / 2), "walnut_dark", 0.002)

    def soft(u, v):
        """A firm cushion: superellipse in plan, crowned, dished where feet land."""
        t = u * math.tau
        c, s = math.cos(t), math.sin(t)
        corner = 0.09
        e = 2 / 14
        px = math.copysign(abs(c) ** e, c) * w / 2
        py = math.copysign(abs(s) ** e, s) * d / 2
        height = h - base
        if v < 0.45:
            k = v / 0.45
            bulge = 0.004 * math.sin(k * math.pi)
            return (px * (1 + bulge / w * 2), py * (1 + bulge / d * 2), base + k * (height - 0.02))
        k = (v - 0.45) / 0.55
        if k < 0.3:
            f = k / 0.3 * math.pi / 2
            inset = 0.02 * (1 - math.cos(f))
            return (px * (1 - inset / (w / 2)), py * (1 - inset / (d / 2)), base + height - 0.02 + 0.02 * math.sin(f))
        q = 1 - (k - 0.3) / 0.7
        rim = 1 - 0.02 / (w / 2)
        crown = -0.006 * (1 - q * q) + 0.0022 * math.sin(px * 9 * q + 1) * math.sin(py * 11 * q) * (1 - q)
        return (px * rim * q, py * rim * q, h + crown)

    part = a.sheet(soft, 72, 22, "leather_tan", (2.6, 1), wrap=True)
    for name in ("grain", "light"):
        flat = part.data.uv_layers[name].data
        for polygon in part.data.polygons:
            if polygon.normal.z > 0.7:
                for i in polygon.loop_indices:
                    v = part.data.vertices[part.data.loops[i].vertex_index].co
                    flat[i].uv = (v.x + 5, v.y + 5)
    # Welts, top and bottom.
    for z in (h - 0.019, base + 0.006):
        ring = []
        for k in range(96):
            t = k / 96 * math.tau
            c, s = math.cos(t), math.sin(t)
            ring.append((math.copysign(abs(c) ** (1 / 7), c) * (w / 2 + 0.0008), math.copysign(abs(s) ** (1 / 7), s) * (d / 2 + 0.0008), z))
        a.tube(ring + ring[:1], 0.0035, "leather_tan", 8, False)
    return a.finish()


def build(kit):
    return [surround(kit), pad(kit)]
