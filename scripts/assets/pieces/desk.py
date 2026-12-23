"""The walnut desk: a solid top on a steel frame, with a cable tray behind."""


def build(kit):
    a = kit.Asset("Walnut studio desk")
    w, d, h = 1.909, 0.885, 0.7765
    top = 0.034
    # Five staves glued up edge to edge, one board thick.
    staves = 5
    for i in range(staves):
        y = -d / 2 + d * (i + 0.5) / staves
        a.box((w, d / staves + 0.0002, top), (0, y, h - top / 2), "walnut_oiled", 0.0028 if i in (0, staves - 1) else 0.0004, 3)
    steel = "black_metal"
    x0, y0, leg = w / 2 - 0.11, d / 2 - 0.085, h - top
    for x in (-1, 1):
        for y in (-1, 1):
            a.box((0.045, 0.03, leg - 0.006), (x * x0, y * y0, 0.006 + (leg - 0.006) / 2), steel, 0.003, grain="z")
            a.cylinder(0.014, 0.006, (x * x0, y * y0, 0.003), "rubber", 0.001, steps=20)
        a.box((0.045, 2 * y0 - 0.03, 0.03), (x * x0, 0, leg - 0.015), steel, 0.003, grain="y")
        a.box((0.03, 2 * y0 - 0.03, 0.02), (x * x0, 0, 0.13), steel, 0.003, grain="y")
        for y in (-0.22, 0.22):
            a.cylinder(0.006, 0.003, (x * (x0 - 0.03), y, leg - 0.0315), "steel", 0.001, steps=16)
    a.box((2 * x0 - 0.045, 0.03, 0.05), (0, y0, leg - 0.09), steel, 0.003)
    a.box((2 * x0 - 0.045, 0.02, 0.03), (0, y0, 0.24), steel, 0.003)
    # Cable tray under the back edge, a grommet, one sleeved lead to the wall.
    a.box((0.9, 0.09, 0.003), (0.05, y0 - 0.09, leg - 0.085), steel, 0.001)
    for y in (-0.045, 0.045):
        a.box((0.9, 0.003, 0.05), (0.05, y0 - 0.09 + y, leg - 0.06), steel, 0.001)
    a.cylinder(0.031, 0.004, (-0.735, d / 2 - 0.085, h + 0.0005), "matte_black", 0.0015, steps=32)
    a.tube([(-0.3, y0 - 0.08, leg - 0.08), (-0.34, y0 + 0.02, 0.45), (-0.31, y0 + 0.05, 0.12), (-0.24, y0 + 0.07, 0.03), (-0.12, y0 + 0.078, 0.019), (0.1, y0 + 0.08, 0.018)], 0.004, "rubber", 8)
    return a.finish()
