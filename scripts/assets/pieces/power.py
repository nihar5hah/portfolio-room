"""Signs of electricity: an Indian wall plate (two rockers and a round-pin
socket) and the leads that reach it. Leads lie in the coordinates of what they
serve, so each is placed exactly where that is."""

import math

from mathutils import Vector
from soft import cord

#: The socket's middle on its plate, and how far a plate stands off the wall.
SOCKET, PROUD = 0.036, 0.009
UP = 0.3
SKIRTING = 0.016


def plate(kit):
    """Centred on its fixing, back on the wall."""
    a = kit.Asset("Wall plate")
    w, h = 0.146, 0.09
    a.box((w, 0.006, h), (0, -0.003, 0), "plate_white", 0.0025, 3, edge=0.0025)
    a.box((w - 0.018, 0.004, h - 0.022), (0, -0.007, 0), "plate_white", 0.0012, 2, edge=0.0012)
    for k, (x, tilt) in enumerate(((-0.049, 0.09), (-0.022, -0.09))):
        a.box((0.0235, 0.006, 0.047), (x, -PROUD - 0.0008, 0), "lacquer_white", 0.0016, 2, "z", (tilt, 0, 0), edge=0.0016)
    # Earth above, live and neutral below, each hole with a moulded lip.
    for x, z, r in ((0, 0.0125, 0.0043), (-0.011, -0.0085, 0.0032), (0.011, -0.0085, 0.0032)):
        at = (SOCKET + x, -PROUD, z)
        a.lathe([(r + 0.0022, 0), (r + 0.0014, 0.001), (r, 0.001), (r - 0.0004, 0.0002)], at, "plate_white", 18, (math.pi / 2, 0, 0))
        a.lathe([(r, 0.0003), (0, 0.0003)], at, "matte_black", 18, (math.pi / 2, 0, 0))
    return a.finish()


def run(points, step=0.02):
    """A smooth way through `points`, sampled about every `step` metres."""
    p = [Vector(q) for q in points]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    made = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        count = max(2, round((c - b).length / step))
        for i in range(count):
            t = i / count
            made.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return [*made, p[-2]]


def plug(a, x, wall, z=UP):
    """A three-pin plug pushed home; where its lead leaves it."""
    face = wall - PROUD
    a.lathe([(0.0235, 0), (0.0235, 0.012), (0.021, 0.016), (0.0165, 0.027), (0.0135, 0.0295), (0, 0.03)], (x, face, z), "plastic_black", 28, (math.pi / 2, 0, 0), 30)
    a.box((0.017, 0.013, 0.02), (x, face - 0.0095, z - 0.026), "plastic_black", 0.004, 2)
    a.cylinder(0.0048, 0.018, (x, face - 0.0095, z - 0.043), "rubber", 0.001, steps=10, top=0.0056)
    return (x, face - 0.0095, z - 0.05)


def lead(a, points, radius=0.0031, step=0.02):
    cord(a, run(points, step), radius, "rubber", sides=6)


def lamp(kit):
    """Origin: the floor lamp's. The wall is 0.318 behind it (z -5450 to
    -6500), its plate straight behind too."""
    a = kit.Asset("Lamp lead")
    wall = 1050 / 3300
    end = plug(a, SOCKET, wall)
    r = 0.0034
    lead(a, [(0.0, 0.126, 0.011), (-0.005, 0.15, 0.005), (-0.05, 0.2, r), (-0.13, 0.215, r), (-0.17, 0.262, r), (-0.1, 0.29, r), (-0.01, wall - SKIRTING - 0.006, 0.012), (0.03, wall - SKIRTING - 0.005, 0.07), (0.037, wall - SKIRTING - 0.004, 0.13), (SOCKET, wall - 0.017, 0.2), end])
    return a.finish()


def television(kit):
    """Origin: the TV wall, on the floor in the middle. From behind the
    console and the speakers along the skirting to the plates at +-7300."""
    a = kit.Asset("TV leads")
    r = 0.0034
    for side in (-1, 1):
        at = side * 7300 / 3300 + SOCKET
        end = plug(a, at, 0)
        lead(a, [(side * 1.5, -0.13, 0.02), (side * 1.62, -0.1, r), (side * 1.76, -0.045, r), (side * 1.92, -0.028, r), (at - side * 0.09, -0.024, r), (at - side * 0.02, -0.024, 0.03), (at, -0.022, 0.11), (at + 0.002, -0.019, 0.19), end], step=0.03)
        lead(a, [(side * 1.93, -0.16, 0.1), (side * 1.9, -0.09, 0.05), (side * 1.84, -0.075, r), (side * 1.7, -0.115, r), (side * 1.56, -0.15, r)], 0.0026, 0.03)
    return a.finish()


#: The desk's plate is on the slats, this far right of the desk's middle.
DESK = 0.55


def desk(kit):
    """Origin: the desk's. Its plate is on the slats, 0.597 behind."""
    a = kit.Asset("Desk lead")
    slats = (6500 - 4430) / 3300 - 0.03
    end = plug(a, DESK + SOCKET, slats)
    lead(a, [(0.4, 0.27, 0.662), (0.45, 0.33, 0.655), (0.49, 0.4, 0.56), (0.5, 0.46, 0.34), (0.53, 0.52, 0.17), (0.572, slats - 0.03, 0.15), (DESK + SOCKET, slats - 0.021, 0.2), end], 0.0036)
    return a.finish()


def build(kit):
    return [plate(kit), lamp(kit), television(kit), desk(kit)]
