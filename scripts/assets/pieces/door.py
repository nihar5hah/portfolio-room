"""The entry door and the light over it: one white doorset in a real opening,
a panelled walnut leaf set back in it, and reeded glass above."""

import math

from pieces.window import ring

#: Clear of the lining. The wall's opening is 0.909 x 2.606: the casing covers
#: 4 to 13 mm of plaster all round, and ends under the picture rail.
W, H, BAR, LIGHT = 0.9, 2.088, 0.052, 0.458
TOP = H + BAR + LIGHT
CASING = 0.062


def door(kit):
    a = kit.Asset("Entry door")
    x = W / 2
    # Casing: up one side, over, down the other.
    part = a.molding(
        [(0.003, -0.01), (0.003, 0.012), (-0.004, 0.019), (-CASING + 0.008, 0.019), (-CASING, 0.011), (-CASING, 0)],
        [(x, 0), (x, TOP), (-x, TOP), (-x, 0)], "trim_paint",
    )  # fmt: skip
    for v in part.data.vertices:
        v.co = (v.co.x, -v.co.z, v.co.y)
    # Lining, 13 cm deep, and the bar between door and light.
    for side in (-1, 1):
        a.box((0.02, 0.13, TOP), (side * (x + 0.01), 0.065, TOP / 2), "trim_paint", 0, 1, grain="z")
    a.box((W, 0.13, 0.02), (0, 0.065, TOP + 0.01), "trim_paint", 0, 1)
    a.box((W, 0.118, BAR), (0, 0.059, H + BAR / 2), "trim_paint", 0.005, 2)
    a.box((W, 0.13, 0.014), (0, 0.055, 0.007), "walnut_dark", 0.004, 2)
    # The leaf, 46 mm back from the wall's face, shut against stops: no gap
    # round it has daylight behind.
    gap, y, t = 0.003, 0.068, 0.044
    w, low, high = W - 2 * gap, 0.018, H - gap
    for side in (-1, 1):
        a.box((0.016, 0.03, H), (side * (x - 0.008), y + t / 2 + 0.0155, H / 2), "trim_paint", 0, 1, grain="z")
    a.box((W, 0.03, 0.016), (0, y + t / 2 + 0.0155, H - 0.008), "trim_paint", 0, 1)
    a.box((W, 0.02, 0.03), (0, y + t / 2 + 0.006, 0.015), "rubber", 0, 1)
    stile, top, middle, bottom, lock = 0.112, 0.118, 0.14, 0.215, 1.0
    for side in (-1, 1):
        a.box((stile, t, high - low), (side * (w / 2 - stile / 2), y, (low + high) / 2), "walnut_oiled", 0.002, 2, grain="z", edge=0.002)
    for z0, z1 in ((low, low + bottom), (lock - middle / 2, lock + middle / 2), (high - top, high)):
        a.box((w - 2 * stile, t, z1 - z0), (0, y, (z0 + z1) / 2), "walnut_oiled", 0.0012, 1, edge=0.0012)
    # Panels 16 mm down behind an ovolo, with a raised field.
    face = y - t / 2
    ovolo = [(0, 0), (0, 0.022), (0.004, 0.026), (0.012, 0.022), (0.018, 0.012), (0.02, 0.0)]
    for z0, z1 in ((low + bottom, lock - middle / 2), (lock + middle / 2, high - top)):
        pw, ph, cz = w - 2 * stile, z1 - z0, (z0 + z1) / 2
        ring(a, pw, ph, face + 0.02, ovolo, "walnut_oiled", z=cz)
        ring(a, pw, ph, face + 0.02, [(0.016, 0), (0.016, 0.001), (0.062, 0.012), (0.065, 0.012), (0.065, 0)], "walnut_oiled", z=cz)
        a.box((pw - 0.13, 0.012, ph - 0.13), (0, face + 0.014, cz), "walnut_oiled", 0, 1, grain="z")
    # Lever on a round rose, a keyhole under it, three hinges.
    lx = -(w / 2 - 0.058)
    a.cylinder(0.026, 0.008, (lx, face - 0.004, lock), "brass", 0.002, "y", 32)
    a.cylinder(0.0095, 0.045, (lx, face - 0.026, lock), "brass", 0.001, "y", 16)
    a.tube([(lx, face - 0.048, lock), (lx + 0.02, face - 0.051, lock), (lx + 0.075, face - 0.05, lock + 0.001), (lx + 0.125, face - 0.045, lock)], 0.009, "brass", 12)
    a.cylinder(0.022, 0.006, (lx, face - 0.003, lock - 0.078), "brass", 0.002, "y", 28)
    a.box((0.006, 0.002, 0.015), (lx, face - 0.0065, lock - 0.08), "matte_black", 0, 1, grain="z")
    for z in (0.22, 1.04, 1.86):
        a.cylinder(0.0075, 0.1, (w / 2 + 0.001, face - 0.004, z), "brass_dark", 0.002, steps=14)
    # Glazing bead of the light.
    ring(a, W, LIGHT, 0.085, [(0, 0), (0.024, 0), (0.024, 0.006), (0.012, 0.02), (0, 0.02)], "trim_paint", z=H + BAR + LIGHT / 2)
    return a.finish()


def transom(kit):
    """The glass alone, its picture 0..1 over the pane: the site paints the
    lit hall behind it. Thirty reeds, each wide enough to be seen from bed."""
    a = kit.Asset("Doorway transom")
    gw, gh, reeds, across = W - 0.036, LIGHT - 0.036, 30, 6

    def shape(u, v):
        return ((u - 0.5) * gw, 0.0845 - 0.0055 * abs(math.sin(u * reeds * math.pi)), (v - 0.5) * gh + H + BAR + LIGHT / 2)

    part = a.sheet(shape, reeds * across, 1, "reed_glass", (gw, gh))
    part.data.set_sharp_from_angle(angle=math.radians(35))
    picture(part)
    return a.finish()


def picture(part):
    """A flat picture's own 0..1 over this upright part. build.py squeezes the
    32 m of a grain map into 0..1; these start as much too big, and come out
    of the file exact."""
    x = [v.co.x for v in part.data.vertices]
    z = [v.co.z for v in part.data.vertices]
    for loop, spot in zip(part.data.loops, part.data.uv_layers["grain"].data):
        v = part.data.vertices[loop.vertex_index].co
        u = (v.x - min(x)) / (max(x) - min(x)), (v.z - min(z)) / (max(z) - min(z))
        spot.uv = (u[0] * 32 - 8, u[1] * 32 - 8)


def build(kit):
    return [door(kit), transom(kit)]
