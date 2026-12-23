"""What makes the desk a developer's: a second screen on an arm, a keyboard
lit from below, a mouse, the mat under it all, headphones, a steel bottle; and
the light bar that glows in the corner behind the plants. Dimensions in metres.

The MacBook the camera sits down at is larger than life, so the screen beside it
is on the large side too.
"""

import math

import bmesh
import bpy
from mathutils import Vector

MAT = (1.62, 0.62)


def monitor(kit):
    """Kreo's Obsidian 27, measured off its product pictures: 612 x 359 mm. A
    third larger than life, like the Mac beside it. Its picture (597 x 336 mm,
    286 up) the site puts in; it hangs on the arm below."""
    a = kit.Asset("Kreo monitor")

    def s(*v):
        return tuple(1.3 * n for n in v)

    # The panel: a thin rim, the glass set in it, a deeper chin, the back.
    a.box(s(0.612, 0.009, 0.361), s(0, -0.0255, 0.2805), "plastic_black", 0.0022, 2, edge=0.002)
    a.box(s(0.603, 0.001, 0.341), s(0, -0.03, 0.2875), "black_glass", 0)
    a.box(s(0.612, 0.013, 0.0165), s(0, -0.0255, 0.10825), "plastic_black", 0.0022, 2, edge=0.003)
    a.box(s(0.58, 0.024, 0.325), s(0, -0.010, 0.281), "plastic_black", 0.012, 3)
    # The arm's plate, on the four screws every monitor has.
    a.box(s(0.12, 0.006, 0.12), s(0, 0.005, 0.29), "matte_black", 0.0015)
    for x in (-0.05, 0.05):
        for z in (0.24, 0.34):
            a.cylinder(1.3 * 0.004, 1.3 * 0.002, s(x, 0.009, z), "steel", 0.001, "y", 12)
    # Its name on the chin, and the light that says it is on.
    curve = bpy.data.curves.new("name", "FONT")
    curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = "kreo", 0.0165, "CENTER", "CENTER", 3
    thing = bpy.data.objects.new("name", curve)
    bpy.context.scene.collection.objects.link(thing)
    mesh = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(thing)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    a.add(bm, "lacquer_white", s(0, -0.03215, 0.1085), (math.pi / 2, 0, 0))
    return a.finish()


def arm(kit):
    """What the monitor hangs on: clamped to the desk's back edge, a post, an
    arm that swings low over the desk, and one with a gas spring up to the
    plate. It stands where the post does; the site puts the monitor 194 mm to
    its right and 100 mm in front, turned 0.38 (Environment.ts)."""
    a = kit.Asset("Monitor arm")
    black = "matte_black"

    def link(p, q, wide, high, inset=0.0):
        """A beam from p to q, level across."""
        p, q = Vector(p), Vector(q)
        way = q - p
        flat = math.hypot(way.x, way.y)
        size = (way.length - 2 * inset, wide, high)
        return a.box(size, (p + q) / 2, black, min(wide, high) * 0.3, 3, rot=(0, -math.atan2(way.z, flat), math.atan2(way.y, way.x)))

    # The desk's edge is 39 mm behind the post, its top 34 mm thick.
    edge, top = 0.0394, 0.034
    a.box((0.13, 0.115, 0.01), (0, edge - 0.0555, 0.005), black, 0.003)
    a.box((0.09, 0.008, top + 0.07), (0, edge + 0.006, 0.01 - (top + 0.07) / 2), black, 0.002)
    a.box((0.09, 0.07, 0.008), (0, edge - 0.027, -top - 0.056), black, 0.002)
    a.cylinder(0.006, 0.05, (0, edge - 0.036, -top - 0.03), "steel", 0.001, steps=16)
    a.cylinder(0.022, 0.006, (0, edge - 0.036, -top - 0.003), "rubber", 0.001, steps=24)
    a.cylinder(0.018, 0.02, (0, edge - 0.036, -top - 0.071), black, 0.003, steps=20)
    # Post, and the low arm on its collar.
    a.cylinder(0.023, 0.13, (0, 0, 0.07), "steel", 0.002, steps=32)
    a.cylinder(0.031, 0.03, (0, 0, 0.022), black, 0.003, steps=32)
    a.cylinder(0.034, 0.05, (0, 0, 0.1), black, 0.004, steps=32)
    elbow = Vector((0.352, 0.088, 0))
    link((0, 0, 0.1), elbow + Vector((0, 0, 0.1)), 0.05, 0.034)
    a.cylinder(0.033, 0.042, elbow + Vector((0, 0, 0.1)), black, 0.004, steps=32)
    a.cylinder(0.02, 0.05, elbow + Vector((0, 0, 0.14)), "steel", 0.002, steps=28)
    a.cylinder(0.033, 0.045, elbow + Vector((0, 0, 0.168)), black, 0.004, steps=32)
    # The plate's middle, and straight back out of the screen.
    turn = 0.38
    back = Vector((math.sin(turn), math.cos(turn), 0))
    plate = Vector((0.194, -0.1, 0.377)) + back * 0.011
    head = plate + back * 0.062
    link(elbow + Vector((0, 0, 0.175)), head + Vector((0, 0, -0.03)), 0.046, 0.05)
    a.cylinder(0.026, 0.095, head + Vector((0, 0, -0.012)), black, 0.004, steps=28)
    a.cylinder(0.02, 0.05, plate + back * 0.03, black, 0.003, steps=24, rot=(-math.pi / 2, 0, -turn))
    # Power and picture, tied along both arms and down behind the desk.
    a.tube([plate + back * 0.02 + Vector((0, 0, -0.07)), head + Vector((0.03, 0.02, -0.085)), (head + elbow) / 2 + Vector((0.03, 0.03, 0.04)), elbow + Vector((0.045, 0.01, 0.15)), elbow + Vector((0.02, 0.045, 0.09)), elbow * 0.5 + Vector((-0.01, 0.045, 0.09)), Vector((0.03, 0.06, 0.07)), Vector((0.04, 0.062, -0.05)), Vector((0.05, 0.05, -0.16))], 0.004, "rubber", 8)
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
    return [f(kit) for f in (monitor, arm, keyboard, mouse, mat, bottle, headphones, corner_light)]
