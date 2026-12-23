"""The walnut desk: a solid top on a steel frame, with a cable tray behind."""


def build(kit):
    a = kit.Asset("Walnut studio desk")
    w, d, h = 1.909, 0.885, 0.7765
    top = 0.034
    # Five staves glued up edge to edge, sawn from one eased slab.
    slab = a.box((w, d, top), (0, 0, h - top / 2), "walnut_oiled", 0.004, 3, edge=0.006)
    a.planks(slab, 5)
    steel = "black_metal"
    x0, y0, leg = w / 2 - 0.11, d / 2 - 0.085, h - top
    for x in (-1, 1):
        for y in (-1, 1):
            a.box((0.045, 0.03, leg - 0.002), (x * x0, y * y0, 0.006 + (leg - 0.002) / 2), steel, 0.003, grain="z")
            a.cylinder(0.014, 0.0065, (x * x0, y * y0, 0.00325), "rubber", 0.001, steps=20)
            # A plate welded to the leg's head, screwed up into the top.
            a.box((0.045, 0.06, 0.005), (x * x0, y * (y0 - 0.044), leg - 0.0325), steel, 0.001)
        a.box((0.045, 2 * y0 - 0.022, 0.03), (x * x0, 0, leg - 0.015), steel, 0.003, grain="y")
        a.box((0.03, 2 * y0 - 0.022, 0.02), (x * x0, 0, 0.13), steel, 0.003, grain="y")
        for y in (-1, 1):
            a.cylinder(0.006, 0.003, (x * x0, y * (y0 - 0.05), leg - 0.036), "steel", 0.001, steps=16)
    a.box((2 * x0 - 0.037, 0.026, 0.05), (0, y0, leg - 0.09), steel, 0.003)
    a.box((2 * x0 - 0.037, 0.02, 0.03), (0, y0, 0.24), steel, 0.003)
    # Cable tray under the back edge, hung on two hooks; a grommet.
    # Its lead to the wall is in power.py.
    ty = y0 - 0.075
    a.box((0.9, 0.09, 0.003), (0.05, ty, leg - 0.085), steel, 0.001)
    for y in (-0.0435, 0.0435):
        a.box((0.9, 0.003, 0.05), (0.05, ty + y, leg - 0.0605), steel, 0.001)
    for x in (-0.3, 0.4):
        a.box((0.03, 0.003, 0.05), (x, ty - 0.0405, leg - 0.0245), steel, 0.0008)
    a.lathe([(0.0315, -0.001), (0.0315, 0.0006), (0.03, 0.0022), (0.026, 0.0024), (0.024, 0.0012), (0.024, -0.002)], (-0.735, d / 2 - 0.085, h), "matte_black", 32)
    a.cylinder(0.0242, 0.004, (-0.735, d / 2 - 0.085, h - 0.0009), "rubber", 0.001, steps=32)
    return a.finish()
