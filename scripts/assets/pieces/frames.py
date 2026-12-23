"""Pictures behind glass: the plan over the reading chair, posters, and the long
mirror. Backs on the wall at y = 0, everything else in front of it.

The site hangs the pictures in the posters' `art` planes (0..1 across) and
puts the panes in: each frame's lip stands 1 mm in front of where they go.
"""

import bmesh
from pieces.door import picture
from pieces.window import ring

#: name: outer width and height, frame, depth. Printed to the edge.
POSTERS = {
    "Poster large": (0.84, 1.19, 0.016, 0.024),
    "Poster medium": (0.5, 0.7, 0.014, 0.022),
    "Poster small": (0.32, 0.44, 0.012, 0.02),
}


def moulding(a, w, h, wide, deep, lip=0.008):
    """A square section with an eased front, rebated for glass behind its lip."""
    ring(a, w, h, 0, [(0, 0.001), (0, deep - 0.003), (0.003, deep), (wide - 0.004, deep), (wide, deep - 0.004), (wide, deep - lip), (wide - 0.007, deep - lip), (wide - 0.007, 0.001)], "black_wood")


def mount(a, w, h, wide, high, front, back, up=0.0):
    """Board with a window cut on a slope wide enough to be seen as one."""
    slope = 0.0045
    rings = [(w, h, 0, front), (wide + 2 * slope, high + 2 * slope, up, front), (wide, high, up, back)]
    bm = bmesh.new()
    loops = [[bm.verts.new((x * p / 2, -y, c + z * q / 2)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for p, q, c, y in rings]
    for outer, inner in zip(loops, loops[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new([outer[i], outer[j], inner[j], inner[i]])
    return a.add(bm, "mount_linen", grain="x", smooth=20)


def framed_print(kit):
    a = kit.Asset("Framed print")
    w, h, wide, deep = 0.74, 0.94, 0.018, 0.028
    moulding(a, w, h, wide, deep)
    mount(a, w - 0.024, h - 0.024, 0.529, 0.729, 0.0135, 0.0072)
    a.box((w - 0.02, 0.004, h - 0.02), (0, -0.003, 0), "matte_black", 0)
    return a.finish()


def poster(kit, name):
    a = kit.Asset(name)
    w, h, wide, deep = POSTERS[name]
    moulding(a, w, h, wide, deep)
    a.box((w - 0.012, 0.004, h - 0.012), (0, -0.003, 0), "matte_black", 0)
    y = -(deep - 0.0095)
    across, high = w - 2 * wide + 0.004, h - 2 * wide + 0.004
    picture(a.sheet(lambda u, v: ((u - 0.5) * across, y, (v - 0.5) * high), 1, 1, "art", (across, high)))
    return a.finish()


def mirror(kit):
    """Mitred black oak round a sheet of glass, on two feet, held off the wall.
    The glass (0.552 x 1.772 m, its middle 0.922 up) goes 22.4 mm out."""
    a = kit.Asset("Standing mirror")
    w, h, f = 0.6, 1.82, 0.032
    ring(a, w, h, 0, [(0, 0.012), (0, 0.042), (0.004, 0.046), (f - 0.006, 0.046), (f, 0.041), (f, 0.0235), (f - 0.009, 0.0235), (f - 0.009, 0.012)], "black_wood", z=h / 2 + 0.012)
    a.box((w - 2 * f + 0.02, 0.004, h - 2 * f + 0.02), (0, -0.0175, h / 2 + 0.012), "matte_black", 0)
    for x in (-1, 1):
        a.box((0.05, 0.044, 0.012), (x * (w / 2 - 0.09), -0.026, 0.006), "matte_black", 0.003)
        a.cylinder(0.012, 0.013, (x * (w / 2 - 0.09), -0.0065, h - 0.12), "rubber", 0.002, "y", 16)
    return a.finish()


def build(kit):
    return [framed_print(kit), *(poster(kit, name) for name in POSTERS), mirror(kit)]
