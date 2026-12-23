"""The reading corner: a brass floor lamp, a globe lamp and a side table."""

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
    a.tube([(0, 0.13, 0.01), (0.03, 0.2, 0.004), (0.12, 0.26, 0.004), (0.2, 0.3, 0.005)], 0.0032, "rubber", 8)["whole"] = True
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
            [(radius - 0.003, z - 0.001), (radius + 0.0015, z - 0.001), (radius + 0.0015, z + 0.011), (radius - 0.003, z + 0.011), (radius - 0.003, z - 0.001)],
            (0, 0, 0), "linen_sand", 96,
        )["whole"] = True  # fmt: skip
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
    a.tube([(0, 0.05, 0.006), (0.02, 0.09, 0.003), (0.03, 0.16, 0.003)], 0.0025, "rubber", 8)["whole"] = True
    return a.finish()


def table(kit):
    a = kit.Asset("Reading table")
    h = 0.5125
    # A shallow lip keeps the mug on; the rounded rim is one with the top.
    top = [(0, h - 0.0245), (0.19, h - 0.0245), (0.211, h - 0.018), (0.2185, h - 0.011), (0.22, h - 0.005), (0.2185, h - 0.0012), (0.2155, h), (0.2125, h - 0.0012), (0.2085, h - 0.0042), (0.204, h - 0.005), (0, h - 0.005)]
    a.planks(a.sawn(a.lathe(top, (0, 0, 0), "walnut_oiled", 72, smooth=35)), 3)
    a.cylinder(0.011, 0.47, (0, 0, 0.253), "black_metal", 0.001, steps=20)
    a.lathe([(0.011, 0.462), (0.016, 0.466), (0.02, 0.482), (0.07, 0.4845), (0.07, 0.4885), (0, 0.4885)], (0, 0, 0), "black_metal", 32, smooth=30)
    a.lathe([(0, 0), (0.148, 0), (0.152, 0.002), (0.1525, 0.005), (0.151, 0.0085), (0.147, 0.0105), (0.04, 0.014), (0.02, 0.017), (0.0135, 0.026), (0.011, 0.03)], (0, 0, 0), "black_metal", 56, smooth=40)
    return a.finish()


def build(kit):
    return [*lamp(kit), globe(kit), table(kit)]
