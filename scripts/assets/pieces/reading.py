"""The reading corner: a brass floor lamp, a side table, a round rug, a framed
print; and the rug under the desk."""

import math


def lamp(kit):
    a = kit.Asset("Floor lamp")
    a.lathe(
        [(0, 0), (0.128, 0), (0.132, 0.003), (0.132, 0.016), (0.128, 0.0205), (0.06, 0.024), (0.022, 0.029), (0.016, 0.036), (0, 0.037)],
        (0, 0, 0), "brass", 72, smooth=30,
    )  # fmt: skip
    a.cylinder(0.0095, 1.3, (0, 0, 0.68), "brass", 0.001, steps=24)
    for z in (0.62, 1.325):
        a.lathe([(0.0095, z - 0.012), (0.0135, z - 0.009), (0.0135, z + 0.009), (0.0095, z + 0.012)], (0, 0, 0), "brass_dark", 24)
    # Lamp holder, harp and finial above the shade.
    a.lathe([(0, 1.325), (0.019, 1.33), (0.021, 1.37), (0.017, 1.385), (0, 1.386)], (0, 0, 0), "brass_dark", 28)
    for side in (-1, 1):
        a.tube([(side * 0.012, 0, 1.335), (side * 0.058, 0, 1.42), (side * 0.05, 0, 1.54), (0, 0, 1.585)], 0.0016, "brass", 8)
    a.lathe([(0, 1.583), (0.004, 1.584), (0.0065, 1.594), (0.003, 1.602), (0.007, 1.612), (0, 1.62)], (0, 0, 0), "brass", 20)
    # The pull chain, and a flex from the base to the wall.
    for k in range(22):
        a.lathe([(0, -0.0021), (0.0021, 0), (0, 0.0021)], (0.03, -0.012, 1.34 - k * 0.0062), "brass", 6)
    a.cylinder(0.004, 0.02, (0.03, -0.012, 1.196), "walnut", 0.0015, steps=12)
    a.tube([(0, 0.13, 0.01), (0.03, 0.2, 0.004), (0.12, 0.26, 0.004), (0.2, 0.3, 0.005)], 0.0032, "rubber", 8)
    a.finish()

    # The shade is its own piece: it glows.
    s = kit.Asset("Warm linen lampshade")
    low, high, r0, r1 = 1.3, 1.565, 0.215, 0.165
    for inside in (0, 1):
        r = -0.0016 * inside
        profile = [(r0 + r, low), (r1 + r, high)]
        s.lathe(profile if not inside else profile[::-1], (0, 0, 0), "linen_white", 96)
    for radius, z in ((r0, low), (r1, high)):
        s.lathe(
            [(radius - 0.003, z - 0.001), (radius + 0.0015, z - 0.001), (radius + 0.0015, z + 0.011), (radius - 0.003, z + 0.011)],
            (0, 0, 0), "linen_sand", 96,
        )  # fmt: skip
    # The seam where the cloth is glued.
    s.box((0.006, 0.0012, 0.262), (0, (r0 + r1) / 2 + 0.0004, (low + high) / 2), "linen_sand", 0.0004, rot=(math.atan2(r0 - r1, high - low), 0, 0), grain="z")
    # Spider: three spokes to the harp.
    for k in range(3):
        t = k * math.tau / 3 + 0.4
        s.tube([(0, 0, 1.583), (r1 * 0.98 * math.cos(t), r1 * 0.98 * math.sin(t), 1.556)], 0.0016, "brass", 6, False)
    s.finish()
    b = kit.Asset("Lamp bulb")
    b.lathe([(0, 1.386), (0.012, 1.388), (0.014, 1.402), (0.029, 1.432), (0.03, 1.448), (0.022, 1.466), (0, 1.474)], (0, 0, 0), "bulb", 28)
    b.finish()
    return [a, s, b]


def globe(kit):
    """A small opal globe on a brass foot, for a dark corner."""
    a = kit.Asset("Globe lamp")
    a.lathe([(0, 0), (0.05, 0), (0.052, 0.002), (0.052, 0.012), (0.048, 0.0155), (0.026, 0.018), (0.024, 0.03), (0.03, 0.036), (0, 0.037)], (0, 0, 0), "brass", 48, smooth=30)
    r, z = 0.085, 0.112
    a.lathe([(r * math.sin(t), z - r * math.cos(t)) for t in (0.33 + k * (math.pi - 0.33) / 20 for k in range(21))], (0, 0, 0), "bulb", 48)
    a.tube([(0, 0.05, 0.006), (0.02, 0.09, 0.003), (0.03, 0.16, 0.003)], 0.0025, "rubber", 8)
    return a.finish()


def table(kit):
    a = kit.Asset("Reading table")
    a.lathe([(0, 0.488), (0.205, 0.488), (0.216, 0.496), (0.22, 0.504), (0.2185, 0.5115), (0.2165, 0.5125), (0.2135, 0.509), (0.21, 0.5075), (0, 0.5075)], (0, 0, 0), "walnut_oiled", 80, smooth=30)
    top = a.parts[-1]
    # Real wood runs one way across a round top.
    base = top.data.uv_layers["grain"]
    for loop, uv in zip(top.data.loops, base.data):
        v = top.data.vertices[loop.vertex_index].co
        uv.uv = (v.x + 3.31, v.y + 1.27)
    a.cylinder(0.013, 0.47, (0, 0, 0.253), "black_metal", 0.001, steps=24)
    a.cylinder(0.075, 0.006, (0, 0, 0.485), "black_metal", 0.0015, steps=36)
    a.lathe([(0, 0), (0.15, 0), (0.152, 0.002), (0.152, 0.008), (0.149, 0.0105), (0.02, 0.0125), (0.013, 0.019), (0, 0.02)], (0, 0, 0), "black_metal", 64, smooth=30)
    return a.finish()


def rug(kit):
    a = kit.Asset("Reading rug")
    # A round rug never lies quite round, or quite flat.
    r = 0.88

    def edge(t):
        return r * (1 + 0.006 * math.sin(3 * t + 0.6) + 0.004 * math.sin(7 * t + 2))

    def shape(u, v):
        t = -u * math.tau
        k = min(1, v / 0.93)
        z = 0.0145 + 0.0012 * math.sin(5 * t + 9 * k) * k
        if v > 0.93:
            f = (v - 0.93) / 0.07
            return (math.cos(t) * (edge(t) + 0.008 * math.sin(f * math.pi)), math.sin(t) * (edge(t) + 0.008 * math.sin(f * math.pi)), z * (1 - f))
        return (math.cos(t) * edge(t) * k, math.sin(t) * edge(t) * k, z)

    part = a.sheet(shape, 96, 14, "teddy_cream", (1, 1), wrap=True)
    for name in ("grain", "light"):
        for loop, uv in zip(part.data.loops, part.data.uv_layers[name].data):
            v = part.data.vertices[loop.vertex_index].co
            uv.uv = (v.x, v.y)
    return a.finish()


def desk_rug(kit):
    """Navy wool under the desk, with a bound edge. It has crept a little."""
    a = kit.Asset("Desk rug")
    w, d, thick = 3.06, 1.93, 0.0125

    def shape(u, v):
        x, y = (u - 0.5) * w, (v - 0.5) * d
        x += 0.006 * math.sin(2.1 * y + 0.5) * abs(2 * u - 1)
        y += 0.007 * math.sin(1.7 * x + 1) * abs(2 * v - 1)
        z = thick + 0.0012 * math.sin(3.1 * x + 1) * math.sin(4.3 * y)
        rim = min(u, 1 - u) * w, min(v, 1 - v) * d
        close = min(rim)
        return (x, y, z * min(1, close / 0.012) ** 0.5)

    a.sheet(shape, 60, 40, "wool_navy", (w, d))
    ring = []
    for k in range(4):
        for i in range(24):
            t = i / 24
            u, v = [(t, 0), (1, t), (1 - t, 1), (0, 1 - t)][k]
            x, y, _ = shape(u, v)
            ring.append((x, y, 0.006))
    a.tube(ring + ring[:1], 0.0062, "linen_navy", 8, False)
    return a.finish()


def frame(kit):
    a = kit.Asset("Framed print")
    w, h, d = 0.74, 0.94, 0.028
    f = 0.018
    for x in (-1, 1):
        a.box((f, d, h), (x * (w / 2 - f / 2), -d / 2, 0), "walnut", 0.0015, grain="z")
    for z in (-1, 1):
        a.box((w - 2 * f, d, f), (0, -d / 2, z * (h / 2 - f / 2)), "walnut", 0.0015)
    # Museum board with a bevelled window; the site puts the drawing in it.
    iw, ih, m = w - 2 * f, h - 2 * f, 0.085
    for x in (-1, 1):
        a.box((m, 0.003, ih), (x * (iw / 2 - m / 2), -0.012, 0), "paper", 0.0008, grain="z")
    for z in (-1, 1):
        a.box((iw - 2 * m, 0.003, m), (0, -0.012, z * (ih / 2 - m / 2)), "paper", 0.0008)
    a.box((iw, 0.004, ih), (0, -0.003, 0), "matte_black", 0)
    return a.finish()


def build(kit):
    return [*lamp(kit), globe(kit), table(kit), rug(kit), desk_rug(kit), frame(kit)]
