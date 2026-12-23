"""The entry door: a two-panel leaf in its casing, and a reeded light over it."""

import math

W, H = 0.9, 2.088


def door(kit):
    a = kit.Asset("Entry door")
    trim, paint = "trim_paint", "door_paint"
    # Casing with a bead on its inner edge, on both sides and the head.
    for x in (-1, 1):
        a.box((0.078, 0.02, H + 0.078), (x * (W / 2 + 0.039), -0.01, (H + 0.078) / 2), trim, 0.004, 3, grain="z")
        a.box((0.012, 0.027, H + 0.012), (x * (W / 2 + 0.006), -0.0135, (H + 0.012) / 2), trim, 0.004, 3, grain="z")
        a.box((0.02, 0.12, H), (x * (W / 2 + 0.002), 0.055, H / 2), trim, 0.002, grain="z")
    a.box((W + 0.156, 0.022, 0.082), (0, -0.011, H + 0.041), trim, 0.004, 3)
    a.box((W, 0.12, 0.02), (0, 0.055, H + 0.006), trim, 0.002)
    a.box((W + 0.02, 0.13, 0.014), (0, 0.05, 0.007), "walnut", 0.004)
    # The leaf: stiles and rails proud of two sunk panels.
    gap, y, t = 0.003, 0.034, 0.041
    w, low, high = W - 0.018 - 2 * gap, 0.018, H - 0.008
    stile, top, middle, bottom = 0.115, 0.12, 0.13, 0.22
    lock = 1.02
    for x in (-1, 1):
        a.box((stile, t, high - low), (x * (w / 2 - stile / 2), y, (low + high) / 2), paint, 0.0025, grain="z")
    for z0, z1 in ((low, low + bottom), (lock - middle / 2, lock + middle / 2), (high - top, high)):
        a.box((w - 2 * stile, t, z1 - z0), (0, y, (z0 + z1) / 2), paint, 0.0025)
    for z0, z1 in ((low + bottom, lock - middle / 2), (lock + middle / 2, high - top)):
        pw, ph, cz = w - 2 * stile, z1 - z0, (z0 + z1) / 2
        a.box((pw, 0.014, ph), (0, y + 0.004, cz), paint, 0)
        a.box((pw - 0.09, 0.012, ph - 0.09), (0, y - 0.006, cz), paint, 0.0055, 3, grain="z")
        for x in (-1, 1):
            a.box((0.011, 0.014, ph), (x * (pw / 2 - 0.0055), y - 0.0125, cz), paint, 0.004, 3, grain="z")
        for z in (-1, 1):
            a.box((pw, 0.014, 0.011), (0, y - 0.0125, cz + z * (ph / 2 - 0.0055)), paint, 0.004, 3)
    # Lever on a round rose, a keyhole under it.
    x, face = -(w / 2 - 0.06), y - t / 2
    a.cylinder(0.026, 0.008, (x, face - 0.004, lock), "brass", 0.002, "y", 36)
    a.cylinder(0.0095, 0.042, (x, face - 0.026, lock), "brass", 0.001, "y", 24)
    a.tube([(x, face - 0.047, lock), (x + 0.02, face - 0.049, lock), (x + 0.07, face - 0.048, lock + 0.001), (x + 0.118, face - 0.044, lock)], 0.0088, "brass", 14)
    a.cylinder(0.024, 0.006, (x, face - 0.003, lock - 0.075), "brass", 0.002, "y", 32)
    a.box((0.005, 0.002, 0.014), (x, face - 0.0065, lock - 0.077), "matte_black", 0.001, grain="z")
    for z in (0.24, 1.06, 1.86):
        a.cylinder(0.0065, 0.1, (w / 2 + 0.004, face - 0.005, z), "brass_dark", 0.0015, steps=16)
    return a.finish()


def transom(kit):
    a = kit.Asset("Doorway transom")
    w, h = 0.97, 0.697
    for x in (-1, 1):
        a.box((0.055, 0.03, h), (x * (w / 2 - 0.0275), -0.015, 0), "trim_paint", 0.004, 3, grain="z")
    for z in (-1, 1):
        a.box((w - 0.11, 0.03, 0.055), (0, -0.015, z * (h / 2 - 0.0275)), "trim_paint", 0.004, 3)
    # Reeded glass: half rounds 12 mm across.
    gw, gh, reeds = w - 0.11, h - 0.11, 72

    def shape(u, v):
        return ((u - 0.5) * gw, -0.004 - 0.0022 * abs(math.sin(u * reeds * math.pi)), (v - 0.5) * gh)

    a.sheet(shape, reeds * 4, 1, "hall_glass", (gw, gh))
    return a.finish()


def build(kit):
    return [door(kit), transom(kit)]
