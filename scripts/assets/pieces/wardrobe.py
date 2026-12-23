"""A fitted wardrobe: three painted doors in a walnut carcass, on a plinth."""

import bmesh


def door(a, w, h, at):
    """A painted leaf cut from one sheet: a frame with its panel sunk 7 mm."""
    thick, rail, sunk = 0.022, 0.062, 0.007
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, thick, h), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.0022, segments=2, profile=0.5, affect="EDGES")
    bm.normal_update()
    front = max((f for f in bm.faces if f.normal.y < -0.99), key=lambda f: f.calc_area())
    bmesh.ops.inset_region(bm, faces=[front], thickness=rail, use_even_offset=True)
    # A cutter leaves a small round at the top of the step and a slope down it.
    for inset, down in ((0.0012, 0.0008), (0.004, sunk - 0.0014), (0.0014, 0.0006)):
        bmesh.ops.inset_region(bm, faces=[front], thickness=inset, depth=-down, use_even_offset=True)
    part = a.add(bm, "putty_paint", at, grain="z", smooth=30)
    part["boxed"] = True


def wardrobe(kit):
    a = kit.Asset("Walnut wardrobe")
    w, d, h = 1.62, 0.6, 2.06
    side, foot = 0.026, 0.075
    # Recessed plinth, carcass, back. The top lies over the sides.
    a.box((w - 0.05, d - 0.06, foot + 0.002), (0, 0.02, (foot + 0.002) / 2), "matte_black", 0.002)
    for x in (-1, 1):
        a.box((side, d - 0.001, h - foot - side + 0.01), (x * (w / 2 - side / 2), 0.0005, foot + (h - foot - side + 0.01) / 2), "walnut", 0.002, grain="z", edge=0.004)
    a.box((w, d, side), (0, 0, h - side / 2), "walnut", 0.003, edge=0.005)
    a.box((w - 2 * side + 0.01, d - 0.004, side), (0, 0.002, foot + side / 2), "walnut", 0.002, edge=0.004)
    a.box((w - 2 * side, 0.008, h - foot - 2 * side), (0, d / 2 - 0.006, foot + side + (h - foot - 2 * side) / 2), "walnut_dark", 0)
    # Three leaves set in 3 mm from the frame's front. The gap round each is
    # 3.5 mm of shadow: there is only the dark inside behind it.
    gap = 0.0035
    inner, z0, z1 = w - 2 * side, foot + side + gap, h - side - gap
    leaf = (inner - 4 * gap) / 3
    y = -d / 2 + 0.003 + 0.011
    a.box((inner, 0.004, h - foot - 2 * side), (0, y + 0.02, foot + side + (h - foot - 2 * side) / 2), "matte_black", 0)
    for k in range(3):
        cx = -inner / 2 + gap + leaf / 2 + k * (leaf + gap)
        door(a, leaf, z1 - z0, (cx, y, (z0 + z1) / 2))
        # A long bar on two posts, on the stile away from the hinges.
        px = cx + (leaf / 2 - 0.031) * (-1 if k == 2 else 1)
        a.cylinder(0.006, 0.62, (px, y - 0.011 - 0.026, 1.06), "brass_dark", 0.0015, steps=16)
        for z in (0.81, 1.31):
            a.cylinder(0.0042, 0.024, (px, y - 0.011 - 0.0115, z), "brass_dark", 0.0008, "y", 12)
            a.cylinder(0.0085, 0.003, (px, y - 0.0122, z), "brass_dark", 0.0008, "y", 16)
    return a.finish()


def build(kit):
    return wardrobe(kit)
