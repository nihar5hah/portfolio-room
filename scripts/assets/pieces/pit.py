"""The conversation pit's edge, walls and carpet, one leather tatami pad, and the
round table that stands on it.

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
    # Walnut nosing, mitred. The edge people sit and step on is worn round.
    top, r = DROP + 0.0045, 0.01
    lip = [(0, DROP - 0.026)] + [(-r + r * math.cos(t), top - r + r * math.sin(t)) for t in (k * math.pi / 8 for k in range(5))]
    lip += [(-n + 0.004, top), (-n + 0.0012, top - 0.0012), (-n, top - 0.004), (-n, DROP - 0.026)]
    a.molding(lip, ring, "walnut", closed=True)
    # Veneered walls, in panels with fine shadow gaps, on a dark skirting.
    high = DROP - 0.036
    for side in (-1, 1):
        for k in range(4):
            # The end panels run on into the corner, so it is shut.
            more = 0.012 * ((k == 3) - (k == 0))
            cy = -y + L * (k + 0.5) / 4 + more / 2
            a.box((0.02, L / 4 - 0.003 + abs(more), high - 0.03), (side * (x + 0.013), cy, 0.03 + (high - 0.03) / 2), "walnut_dark", 0.002, grain="y", edge=0.002)
        for k in range(3):
            more = 0.012 * ((k == 2) - (k == 0))
            cx = -x + W * (k + 0.5) / 3 + more / 2
            a.box((W / 3 - 0.003 + abs(more), 0.02, high - 0.03), (cx, side * (y + 0.013), 0.03 + (high - 0.03) / 2), "walnut_dark", 0.002, edge=0.002)
        a.box((0.02, L, 0.03), (side * (x + 0.016), 0, 0.015), "matte_black", 0)
        a.box((W, 0.02, 0.03), (0, side * (y + 0.016), 0.015), "matte_black", 0)
        # Behind the panels, or the gaps between them look out of the room.
        for k in range(1, 4):
            a.box((0.004, 0.02, high), (side * (x + 0.0255), -y + L * k / 4, high / 2), "matte_black", 0)
        for k in range(1, 3):
            a.box((0.02, 0.004, high), (-x + W * k / 3, side * (y + 0.0255), high / 2), "matte_black", 0)
        # The dark line under the nosing.
        a.box((0.004, L + 0.04, 0.02), (side * (x + 0.019), 0, DROP - 0.03), "matte_black", 0)
        a.box((W + 0.04, 0.004, 0.02), (0, side * (y + 0.019), DROP - 0.03), "matte_black", 0)
    a.box((W + 0.03, L + 0.03, 0.012), (0, 0, -0.006), "carpet", 0)
    # The floor is built round it: nothing outside the walls is ever seen.
    for part in a.parts:
        bm = bmesh.new()
        bm.from_mesh(part.data)
        buried = [
            f for f in bm.faces
            if (f.normal.z < -0.5 and f.calc_center_median().z < 0.1)
            or (f.normal.x * f.calc_center_median().x > 0.001 and abs(f.normal.x) > 0.7)
            or (f.normal.y * f.calc_center_median().y > 0.001 and abs(f.normal.y) > 0.7)
        ]  # fmt: skip
        bmesh.ops.delete(bm, geom=[f for f in buried if f.calc_center_median().z < DROP - 0.004], context="FACES")
        bm.to_mesh(part.data)
        bm.free()
        part["whole"] = True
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

    part = a.sheet(soft, 60, 18, "leather_tan", (2.6, 0.44), wrap=True)
    # Hide cut in panels: a flat top, four sides, the grain the same on each.
    a.sawn(part)
    # Welts, top and bottom.
    for z in (h - 0.019, base + 0.006):
        ring = []
        for k in range(64):
            t = k / 64 * math.tau
            c, s = math.cos(t), math.sin(t)
            ring.append((math.copysign(abs(c) ** (1 / 7), c) * (w / 2 + 0.0008), math.copysign(abs(s) ** (1 / 7), s) * (d / 2 + 0.0008), z))
        a.tube(ring + ring[:1], 0.0035, "leather_tan", 6, False)
    return a.finish()


def table(kit):
    """A round walnut top on three splayed, turned legs."""
    a = kit.Asset("Pit table")
    r, h, t = 0.31, 0.32, 0.03
    # Rounded over the top, cut back underneath so it looks thinner than it is.
    top = [(0, h - t), (r - 0.05, h - t), (r - 0.012, h - 0.016), (r - 0.002, h - 0.011), (r, h - 0.007), (r - 0.001, h - 0.0035), (r - 0.004, h - 0.0008), (r - 0.009, h), (0, h)]
    a.planks(a.sawn(a.lathe(top, (0, 0, 0), "walnut_oiled", 72, smooth=35)), 4)
    a.cylinder(0.15, 0.016, (0, 0, h - t - 0.0075), "walnut_dark", 0.003, steps=40)
    for k in range(3):
        turn = k * math.tau / 3 + 0.4
        lean = 0.2
        leg = [(0, -0.002), (0.0095, -0.002), (0.011, 0.001), (0.0165, 0.17), (0.0175, h - t - 0.004), (0, h - t - 0.004)]
        part = a.sawn(a.lathe(leg, (0, 0, 0), "walnut", 20, smooth=40), "z")
        # Leaned about its head, then the foot is cut level.
        for v in part.data.vertices:
            x = 0.105 + (h - t - v.co.z) * math.tan(lean) + v.co.x
            y = v.co.y
            v.co = (x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn), max(0, v.co.z))
    return a.finish()


def build(kit):
    return [surround(kit), pad(kit), table(kit)]
