"""What makes the desk a developer's: a tall second screen, a keyboard lit from
below, a mouse, the mat under it all, headphones, a steel bottle; and the light
bar that glows in the corner behind the plants. Dimensions in metres.

The MacBook the camera sits down at is larger than life, so the screen beside it
is on the large side too.
"""

import math

import bmesh

#: The code monitor's body, and how far off the desk it hangs.
SCREEN = (0.42, 0.72, 0.12)
MAT = (1.62, 0.62)


def monitor(kit):
    a = kit.Asset("Code monitor")
    w, h, up = SCREEN
    a.cylinder(0.11, 0.008, (0, 0.045, 0.004), "matte_black", 0.002, steps=48)
    a.box((0.052, 0.014, 0.44), (0, 0.062, 0.226), "matte_black", 0.003)
    a.box((0.1, 0.03, 0.1), (0, 0.042, up + h / 2 - 0.04), "matte_black", 0.004)
    a.box((w, 0.02, h), (0, 0, up + h / 2), "plastic_black", 0.003, 3)
    a.box((w - 0.1, 0.018, h - 0.22), (0, 0.018, up + h / 2), "plastic_black", 0.006)
    return a.finish()


def keyboard(kit):
    """Sixty-one keys over a plate of light."""
    a = kit.Asset("Keyboard")
    u, tilt = 0.0195, 0.07
    a.box((15 * u + 0.012, 5 * u + 0.012, 0.016), (0, 0, 0.011), "matte_black", 0.004, 2, rot=(tilt, 0, 0))
    a.box((15 * u - 0.001, 5 * u - 0.001, 0.0012), (0, 0, 0.0195), "bulb", 0, rot=(tilt, 0, 0))
    rows = [[1] * 13 + [2], [1.5] + [1] * 12 + [1.5], [1.75] + [1] * 11 + [2.25], [2.25] + [1] * 10 + [2.75], [1.25] * 3 + [6.25] + [1.25] * 4]
    for r, row in enumerate(rows):
        x, y = -7.5 * u, (2 - r) * u
        for wide in row:
            a.box((wide * u - 0.0028, u - 0.0028, 0.0075), (x + wide * u / 2, y, 0.0246 + y * tilt), "plastic_black", 0.0012, 1, rot=(tilt, 0, 0))
            x += wide * u
    return a.finish()


def mouse(kit):
    a = kit.Asset("Mouse")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=16, radius=1)
    for v in bm.verts:
        x, y, z = v.co
        v.co = (0.032 * x * (1 - 0.12 * y), 0.06 * y, max(0.001, 0.038 * (z * 0.72 + 0.28) * (1 - 0.18 * y * y)))
    a.add(bm, "matte_black", smooth=60)
    a.cylinder(0.009, 0.007, (0, 0.03, 0.0325), "rubber", 0.001, "x", 20)
    return a.finish()


def mat(kit):
    a = kit.Asset("Desk mat")
    w, d = MAT
    a.box((w, d, 0.0022), (0, 0, 0.0011), "matte_black", 0.0006, 1)
    a.sheet(lambda u, v: ((u - 0.5) * (w - 0.004), (v - 0.5) * (d - 0.004), 0.0024), 1, 1, "art", (w, d))
    return a.finish()


def bottle(kit):
    a = kit.Asset("Steel bottle")
    a.lathe([(0, 0), (0.034, 0), (0.0365, 0.003), (0.0365, 0.186), (0.034, 0.2), (0.027, 0.212), (0.0245, 0.216), (0.0245, 0.226), (0, 0.226)], (0, 0, 0), "bottle_navy", 48)
    a.lathe([(0.0275, 0.222), (0.029, 0.224), (0.029, 0.252), (0.0265, 0.256), (0, 0.256)], (0, 0, 0), "matte_black", 40)
    a.tube([(-0.024, 0, 0.25), (-0.022, 0, 0.276), (0, 0, 0.286), (0.022, 0, 0.276), (0.024, 0, 0.25)], 0.0045, "matte_black", 12)
    a.cylinder(0.0368, 0.004, (0, 0, 0.012), "matte_black", 0.001, steps=48)
    return a.finish()


def headphones(kit):
    """Taken off and laid flat."""
    a = kit.Asset("Headphones")
    band = [(0.088 * math.cos(t), 0.01 + 0.125 * math.sin(t), 0.026) for t in (math.pi * k / 12 for k in range(13))]
    a.tube(band, 0.0055, "matte_black", 12)
    a.tube(band[3:10], 0.011, "leather_black", 16)
    for x in (-1, 1):
        at = (x * 0.083, -0.012, 0)
        a.lathe([(0.018, 0.001), (0.03, 0.0), (0.039, 0.004), (0.042, 0.011), (0.0405, 0.018)], at, "leather_black", 40, smooth=70)
        a.lathe([(0.0405, 0.017), (0.0415, 0.02), (0.04, 0.036), (0.034, 0.042), (0, 0.043)], at, "plastic_black", 40)
        a.lathe([(0.0105, 0.0425), (0.0105, 0.0438), (0, 0.0438)], at, "brass_dark", 24)
    return a.finish()


def corner_light(kit):
    """A bar on a foot that shines at the corner, never at you."""
    a = kit.Asset("Corner light")
    a.cylinder(0.075, 0.014, (0, 0, 0.007), "matte_black", 0.003, steps=48)
    a.box((0.024, 0.024, 1.5), (0, 0, 0.764), "matte_black", 0.003)
    a.box((0.013, 0.004, 1.46), (0, 0.0135, 0.764), "bulb", 0.001, 1)
    return a.finish()


def build(kit):
    return [f(kit) for f in (monitor, keyboard, mouse, mat, bottle, headphones, corner_light)]
