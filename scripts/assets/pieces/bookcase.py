"""The library: two bays of walnut either side of a thicker upright, five
shelves, a boarded back, and a line of light hidden under two of them."""

import math

W, D, H = 1.8, 0.33, 2.3
SIDE, MIDDLE, BOARD = 0.028, 0.044, 0.024
#: Tops of the shelves above the floor.
SHELVES = (0.1, 0.56, 0.99, 1.42, 1.85)
#: Inside of the left and the right bay, and the front of the boards.
BAYS = ((-W / 2 + SIDE, -MIDDLE / 2), (MIDDLE / 2, W / 2 - SIDE))
FRONT = -D / 2 + 0.006
#: These boards carry the light for the shelf below.
LIT = (3, 4)


def case(kit):
    a = kit.Asset("Bookshelf")
    for x in (-1, 1):
        a.box((SIDE, D, H - BOARD / 2), (x * (W / 2 - SIDE / 2), 0, (H - BOARD / 2) / 2), "walnut", 0.002, grain="z", edge=0.004)
    a.box((MIDDLE, D - 0.004, H - BOARD - SHELVES[0] + 0.012), (0, 0.002, SHELVES[0] + (H - BOARD - SHELVES[0]) / 2), "walnut", 0.002, grain="z", edge=0.005)
    # The top lies over the sides, proud of them by a hair.
    a.box((W + 0.006, D + 0.004, BOARD), (0, -0.002, H - BOARD / 2), "walnut", 0.002, edge=0.005)
    a.box((W - 2 * SIDE, 0.02, SHELVES[0] - BOARD), (0, -D / 2 + 0.04, (SHELVES[0] - BOARD) / 2), "matte_black", 0.001)
    a.box((W - 2 * SIDE + 0.01, D - 0.022, BOARD), (0, -0.005, SHELVES[0] - BOARD / 2), "walnut", 0.002, edge=0.004)
    lip, drop = 0.02, 0.036
    back = D / 2 - 0.014
    for x0, x1 in BAYS:
        wide, cx = x1 - x0, (x0 + x1) / 2
        for k in range(1, 5):
            z = SHELVES[k]
            # A board with a deeper solid edge glued to its front.
            a.box((wide, back - FRONT - lip, BOARD - 0.002), (cx, (back + FRONT + lip) / 2, z - 0.0004 - BOARD / 2), "walnut", 0)
            a.box((wide + 0.01, lip, drop), (cx, FRONT + lip / 2, z - drop / 2), "walnut", 0.0015, edge=0.004)
            if k in LIT:
                # Behind the edge, turned to the back: you see the light, not the lamp.
                a.box((wide - 0.03, 0.014, 0.007), (cx, FRONT + lip + 0.009, z - BOARD - 0.0025), "brass_dark", 0.0008)
                a.box((wide - 0.04, 0.009, 0.003), (cx, FRONT + lip + 0.009, z - BOARD - 0.0068), "bulb", 0.0006)
        # Five boards to the back, tongued, with a fine V where they meet.
        for i in range(5):
            a.box((wide / 5, 0.01, H - BOARD - SHELVES[0]), (x0 + wide * (i + 0.5) / 5, back + 0.005, SHELVES[0] + (H - BOARD - SHELVES[0]) / 2), "walnut_dark", 0.0018, 1, grain="z", edge=0.0018)
    return a.finish()


def things(kit):
    """What is not a book: two small pots, a turned bowl, a pile of boxes."""
    a = kit.Asset("Shelf things")
    y = -0.02

    def pot(profile, at, mat, steps=30):
        a.lathe(profile, at, mat, steps, smooth=50)

    # A round-bellied jar and a slim beaker, on the lit shelves.
    pot([(0, 0), (0.03, 0), (0.034, 0.003), (0.056, 0.03), (0.064, 0.058), (0.06, 0.086), (0.042, 0.108), (0.03, 0.117), (0.0285, 0.126), (0.033, 0.135), (0.0315, 0.137), (0.0265, 0.127), (0.028, 0.115), (0.04, 0.1), (0, 0.085)], (BAYS[1][1] - 0.13, y, SHELVES[3]), "ceramic_blue")
    pot([(0, 0), (0.031, 0), (0.034, 0.003), (0.036, 0.05), (0.034, 0.12), (0.037, 0.151), (0.036, 0.154), (0.034, 0.152), (0.031, 0.12), (0.032, 0.05), (0, 0.03)], (BAYS[1][1] - 0.25, y + 0.03, SHELVES[3]), "ceramic_matte")
    # A turned walnut bowl beside the short run.
    bowl = [(0, 0), (0.045, 0), (0.048, 0.003), (0.05, 0.009), (0.085, 0.031), (0.112, 0.062), (0.118, 0.081), (0.1165, 0.0835), (0.113, 0.081), (0.106, 0.063), (0.08, 0.036), (0.045, 0.017), (0, 0.013)]
    a.sawn(a.lathe(bowl, (BAYS[0][1] - 0.2, y - 0.01, SHELVES[2]), "walnut_oiled", 40, smooth=50))
    # Two lidded linen boxes for loose papers, one on the other.
    z, x = SHELVES[0], BAYS[1][0] + 0.21
    for size, high, mat, turn in (((0.3, 0.225), 0.085, "mount_linen", 0.0), ((0.25, 0.19), 0.07, "linen_grey", 0.05)):
        rot = (0, 0, turn)
        a.box((size[0] - 0.006, size[1] - 0.006, high - 0.004), (x, y, z + (high - 0.004) / 2), mat, 0.0015, rot=rot)
        a.box((size[0], size[1], 0.032), (x, y, z + high - 0.016), mat, 0.002, rot=rot)
        front = (math.sin(turn) * size[1] / 2, -math.cos(turn) * size[1] / 2)
        a.box((0.05, 0.0024, 0.02), (x + front[0], y + front[1], z + high - 0.016), "brass_dark", 0.0006, rot=rot)
        z += high
    return a.finish()


def build(kit):
    return [case(kit), things(kit)]
