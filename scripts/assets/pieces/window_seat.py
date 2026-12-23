"""The window seat: a walnut bench of three drawers, two box cushions in rust
linen, and a reader's pillows pushed to one end."""

import math

from mathutils import Euler, Matrix, Vector
from soft import cord

LONG, DEEP = 2.6, 0.48
LOW, THICK = 0.362, 0.074


def pad(a, cx, w, d, seed):
    """A box cushion on a square grid: no pole for light or weave to gather
    at. It is fullest in the middle and gives a little where one sits."""
    r, soft = 0.03, 0.014

    def lines(length, inner):
        rim = [0, 0.004, 0.011, 0.024, 0.05]
        run = [0.05 + (length - 0.1) * k / inner for k in range(1, inner)]
        return rim + run + [length - k for k in reversed(rim)]

    xs, ys = lines(w, 18), lines(d, 7)

    def plan(x, y):
        """Square to rounded rectangle."""
        p, q = (abs(x) - (w / 2 - r)) / r, (abs(y) - (d / 2 - r)) / r
        if p > 0 and q > 0:
            p, q = p * math.sqrt(1 - q * q / 2), q * math.sqrt(1 - p * p / 2)
            return math.copysign(w / 2 - r + p * r, x), math.copysign(d / 2 - r + q * r, y)
        return x, y

    def top(u, v):
        x, y = xs[round(u * (len(xs) - 1))] - w / 2, ys[round(v * (len(ys) - 1))] - d / 2
        edge = min(w / 2 - abs(x), d / 2 - abs(y))
        k = min(1, edge / soft)
        z = LOW + THICK - soft * (1 - math.sqrt(1 - (1 - k) ** 2)) * 0.8
        full = (1 - (2 * x / w) ** 4) * (1 - (2 * y / d) ** 2)
        z += 0.014 * full - 0.006 * math.exp(-(((x - 0.12 * seed) / 0.2) ** 2 + ((y + 0.03) / 0.13) ** 2))
        # The cover pulls in short tucks along its cord.
        near = max(0, 1 - edge / 0.06) * k
        z += 0.0012 * near * (math.sin(61 * x + seed) + math.sin(43 * y + 2 * seed))
        x, y = plan(x, y)
        return cx + x, y, z

    part = a.sheet(top, len(xs) - 1, len(ys) - 1, "linen_rust", (w, d))
    for layer in ("grain", "light"):
        data = part.data.uv_layers[layer].data
        low = [min(spot.uv[k] for spot in data) for k in (0, 1)]
        for loop, spot in zip(part.data.loops, data):
            v = part.data.vertices[loop.vertex_index].co
            spot.uv = low[0] + v.x - cx + w / 2, low[1] + v.y + d / 2

    def rim(out=0.0):
        """Round the cushion: few steps along a side, more at a corner."""
        made = []
        for side in range(4):
            turn = side * math.pi / 2
            hw, hd, steps = (w / 2, d / 2, 8) if side % 2 == 0 else (d / 2, w / 2, 3)
            line = [(-hw + r + (2 * hw - 2 * r) * k / steps, -hd - out) for k in range(steps)]
            for k in range(4):
                t = k / 4 * math.pi / 2 - math.pi / 2
                line.append((hw - r + (r + out) * math.cos(t), -hd + r + (r + out) * math.sin(t)))
            made += [(x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn)) for x, y in line]
        return made

    bands = [rim(0.004 * math.sin(math.pi * k / 4)) for k in range(5)]
    count = len(bands[0])
    a.sheet(lambda u, v: (cx + bands[round(v * 4)][round(u * count) % count][0], bands[round(v * 4)][round(u * count) % count][1], LOW + 0.004 + v * (THICK - 0.014)), count, 4, "linen_rust", (2 * (w + d), THICK), wrap=True)
    for z in (LOW + 0.005, LOW + THICK - 0.0095):
        cord(a, [(cx + x, y, z) for x, y in rim(0.0015)], 0.0042, "linen_rust", closed=True)


def bench(kit):
    a = kit.Asset("Window seat")
    a.box((LONG - 0.12, DEEP - 0.1, 0.06), (0, 0.02, 0.03), "matte_black", 0.002)
    for z in (0.071, LOW - 0.011):
        a.box((LONG, DEEP, 0.022), (0, 0, z), "walnut", 0.003)
    for x in (-1, 1):
        a.box((0.022, DEEP - 0.002, LOW - 0.104), (x * (LONG / 2 - 0.011), 0, (LOW + 0.06) / 2), "walnut", 0.002, grain="z", edge=0.002)
    # The dark behind the drawers' gaps.
    a.box((LONG - 0.05, 0.02, LOW - 0.106), (0, -DEEP / 2 + 0.05, (LOW + 0.06) / 2), "matte_black", 0)
    each = (LONG - 0.044 - 4 * 0.004) / 3
    for k in (-1, 0, 1):
        x, high = k * (each + 0.004), LOW - 0.112
        # A long scoop under the top edge to pull by: the front stops short.
        a.box((each, 0.02, high - 0.022), (x, -DEEP / 2 + 0.013, (LOW + 0.06) / 2 - 0.011), "walnut", 0.002)
        for side in (-1, 1):
            wide = (each - 0.2) / 2
            a.box((wide, 0.02, 0.0225), (x + side * (each - wide) / 2, -DEEP / 2 + 0.013, (LOW + 0.06) / 2 + high / 2 - 0.01125), "walnut", 0.002)
    for side in (-1, 1):
        pad(a, side * (LONG / 4 - 0.002), LONG / 2 - 0.012, DEEP - 0.02, side)
    return a.finish()


def pillow(a, size, fat, mat, at, rot, seed):
    """A feather pillow: full in the middle, thin to its corners, its sides
    drawn in a little between them. It has slumped, so it is fuller low down."""
    place = Matrix.LocRotScale(Vector(at), Euler(rot), None)
    lines = [-1, -0.97, -0.91, -0.82, -0.68, -0.5, -0.3, -0.1, 0.1, 0.3, 0.5, 0.68, 0.82, 0.91, 0.97, 1]
    n = len(lines) - 1

    def at_seam(p, q):
        # Rounded corners, and the seam's pull between them.
        x = p * (1 - 0.085 * (1 - q * q)) * (1 - 0.06 * q**10)
        y = q * (1 - 0.085 * (1 - p * p)) * (1 - 0.06 * p**10)
        return x * size / 2, y * size / 2

    for side in (1, -1):

        def cover(u, v):
            p, q = lines[round(u * n)] * side, lines[round(v * n)]
            x, y = at_seam(p, q)
            full = ((1 - p * p) * (1 - q * q)) ** 0.62
            z = fat / 2 * full * (1 - 0.22 * q)
            # Short tucks run in from the seam; the middle is only uneven.
            rim = full * (1 - full) * 4
            z += 0.0045 * rim * (math.sin(9 * p + 2.2 * q + seed) + math.sin(8 * q - 2.6 * p + 2 * seed))
            z += 0.009 * full * math.sin(2.3 * p + seed) * math.cos(1.9 * q + 2 * seed)
            return place @ Vector((x, y, side * z))

        a.sheet(cover, n, n, mat, (size, size))
    ring = [(k, -1) for k in lines[:-1]] + [(1, k) for k in lines[:-1]] + [(-k, 1) for k in lines[:-1]] + [(-1, -k) for k in lines[:-1]]
    cord(a, [place @ Vector((*at_seam(p, q), 0)) for p, q in ring], 0.0035, mat, closed=True)


def pillows(kit):
    a = kit.Asset("Seat cushions")
    top = LOW + THICK + 0.006
    # Two pillows lean against the window's wall, one on the other, and the
    # bolster has rolled up to them.
    pillow(a, 0.47, 0.21, "linen_sand", (-0.98, 0.115, top + 0.212), (1.27, 0.03, 0.1), 4)
    pillow(a, 0.39, 0.18, "wool_olive", (-0.74, -0.035, top + 0.17), (1.16, 0.06, -0.16), 9)
    profile = [(0, -0.214), (0.06, -0.219), (0.08, -0.215), (0.087, -0.208), (0.089, -0.199), (0.0905, -0.12), (0.089, 0.0), (0.0905, 0.12), (0.089, 0.199), (0.087, 0.208), (0.08, 0.215), (0.06, 0.219), (0, 0.214)]
    a.lathe(profile, (-0.36, -0.05, top + 0.0895), "leather_tan", 40, rot=(0, math.pi / 2, 1.2), smooth=60)
    return a.finish()


def build(kit):
    return [bench(kit), pillows(kit)]
