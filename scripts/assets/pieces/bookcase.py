"""The bookcase: walnut boards between walnut sides, a dark back, a plinth."""

#: Tops of the four shelves above the floor.
SHELVES = (0.088, 0.512, 0.952, 1.436)


def build(kit):
    a = kit.Asset("Bookshelf")
    w, d, h = 1.212, 0.333, 1.545
    t = 0.025
    for x in (-1, 1):
        a.box((t, d, h), (x * (w / 2 - t / 2), 0, h / 2), "walnut", 0.002, grain="z")
    for z in SHELVES:
        a.box((w - 2 * t - 0.0006, d - 0.014, t), (0, -0.007, z - t / 2), "walnut", 0.0018)
    a.box((w - 2 * t, 0.012, h - SHELVES[0]), (0, d / 2 - 0.012, SHELVES[0] + (h - SHELVES[0]) / 2), "walnut_dark", 0, grain="z")
    a.box((w - 2 * t, 0.018, SHELVES[0] - t), (0, -d / 2 + 0.035, (SHELVES[0] - t) / 2), "walnut", 0.001)
    # A thin warm light tucked under the front of the top board.
    a.box((w - 2 * t - 0.06, 0.012, 0.006), (0, -d / 2 + 0.03, SHELVES[3] - t - 0.003), "bulb", 0.001)
    a.box((w - 2 * t - 0.05, 0.003, 0.012), (0, -d / 2 + 0.018, SHELVES[3] - t - 0.006), "brass_dark", 0.0006)
    return a.finish()
