"""The window: a deep reveal, a timber casement, a sill, and linen on a rod."""

import math
import random

W, H, DEEP = 2.091, 1.636, 0.17


def window(kit):
    a = kit.Asset("Bangalore window")
    lining, frame = "trim_paint", "door_paint"
    # The reveal, a hand's width deep.
    for x in (-1, 1):
        a.box((0.018, DEEP, H + 0.036), (x * (W / 2 + 0.009), DEEP / 2, 0), lining, 0.002, grain="z")
    a.box((W, DEEP, 0.018), (0, DEEP / 2, H / 2 + 0.009), lining, 0.002)
    # Casing round the opening, on the wall.
    for x in (-1, 1):
        a.box((0.075, 0.018, H + 0.075), (x * (W / 2 + 0.0375), -0.009, 0.0375), lining, 0.004, 3, grain="z")
    a.box((W + 0.15, 0.022, 0.085), (0, -0.011, H / 2 + 0.0425), lining, 0.004, 3)
    # A walnut sill with a rounded nose, and the apron under it.
    a.box((W + 0.19, DEEP + 0.075, 0.03), (0, DEEP / 2 - 0.0375, -H / 2 - 0.015), "walnut", 0.009, 4)
    a.box((W + 0.13, 0.016, 0.06), (0, -0.008, -H / 2 - 0.06), lining, 0.003)
    # Fixed frame, then two casements each side of a mullion.
    y, stile, thick = DEEP - 0.045, 0.052, 0.055
    for x in (-1, 1):
        a.box((stile, thick, H), (x * (W / 2 - stile / 2), y, 0), frame, 0.003, grain="z")
    for z in (-1, 1):
        a.box((W - 2 * stile, thick, stile), (0, y, z * (H / 2 - stile / 2)), frame, 0.003)
    a.box((0.06, thick, H - 2 * stile), (0, y, 0), frame, 0.003, grain="z")
    half = (W - 2 * stile - 0.06) / 2
    for side in (-1, 1):
        cx = side * (0.03 + half / 2)
        w, h, s, t = half - 0.006, H - 2 * stile - 0.006, 0.046, 0.042
        front = y - 0.012
        for x in (-1, 1):
            a.box((s, t, h), (cx + x * (w / 2 - s / 2), front, 0), frame, 0.004, 3, grain="z")
        for z in (-1, 1):
            a.box((w - 2 * s, t, s), (cx, front, z * (h / 2 - s / 2)), frame, 0.004, 3)
        # Rubber gasket where the glass sits.
        for x in (-1, 1):
            a.box((0.006, 0.012, h - 2 * s), (cx + x * (w / 2 - s - 0.003), front, 0), "rubber", 0.001, 1, grain="z")
        for z in (-1, 1):
            a.box((w - 2 * s, 0.012, 0.006), (cx, front, z * (h / 2 - s - 0.003)), "rubber", 0.001, 1)
        # Espagnolette handle by the mullion.
        hx = cx - side * (w / 2 - s / 2)
        a.box((0.022, 0.008, 0.11), (hx, front - t / 2 - 0.004, -0.05), "brass", 0.003, 3, grain="z")
        a.cylinder(0.008, 0.03, (hx, front - t / 2 - 0.02, -0.05), "brass", 0.002, "y", 20)
        a.box((0.016, 0.012, 0.105), (hx, front - t / 2 - 0.036, -0.092), "brass", 0.005, 3, grain="z")
    return a.finish()


def rod(kit):
    a = kit.Asset("Curtain rod")
    length, out = 2.86, 0.155
    a.cylinder(0.0125, length, (0, -out, 0), "brass", 0.001, "x", 24)
    for x in (-1, 1):
        a.lathe([(0, 0), (0.0125, 0), (0.017, 0.006), (0.021, 0.018), (0.021, 0.03), (0.014, 0.041), (0, 0.045)], (x * length / 2, -out, 0), "brass", 28, (0, x * math.pi / 2, 0))
    for x in (-1.32, 0, 1.32):
        a.cylinder(0.024, 0.008, (x, -0.004, -0.012), "brass", 0.002, "y", 28)
        a.tube([(x, -0.008, -0.012), (x, -0.07, -0.014), (x, -out, -0.0165)], 0.006, "brass", 10)
        a.cylinder(0.0165, 0.014, (x, -out, 0), "brass_dark", 0.002, "x", 24)
    return a.finish()


def curtain(kit, name, seed):
    """Heavy linen, gathered. No two folds alike; they open towards the hem."""
    a = kit.Asset(name)
    rng = random.Random(seed)
    width, drop, folds = 0.56, 2.74, 8
    edges = [0.0]
    for _ in range(folds):
        edges.append(edges[-1] + rng.uniform(0.75, 1.3))
    edges = [e / edges[-1] for e in edges]
    depth = [rng.uniform(0.75, 1.15) for _ in range(folds)]
    lean = [rng.uniform(-0.5, 0.5) for _ in range(folds)]
    drift = [rng.uniform(0, 6.28) for _ in range(4)]

    def shape(u, v):
        down = 1 - v
        # Which fold, and how far through it.
        k = next(i for i in range(folds) if u <= edges[i + 1] + 1e-9)
        t = (u - edges[k]) / (edges[k + 1] - edges[k])
        pinch = min(1, down / 0.05)
        size = 0.052 * depth[k] * (0.5 + 0.5 * pinch) * (0.85 + 0.25 * down)
        # Rounded crests, tight valleys.
        wave = math.cos(t * math.tau)
        wave = math.copysign(abs(wave) ** 0.8, wave)
        sway = lean[k] * 0.012 * down * math.sin(t * math.pi)
        sway += 0.006 * down * math.sin(drift[0] + 3 * v + 5 * u) + 0.004 * math.sin(drift[1] + 9 * v + 3 * u) * down
        x = (u - 0.5) * width * (1 + 0.04 * down * math.sin(drift[2] + 2 * v)) + sway + 0.35 * size * math.sin(2 * t * math.tau) * 0.5
        y = -size * wave - 0.012 * down * math.sin(drift[3] + 4 * u)
        z = v * drop + (0.004 * math.sin(11 * u + drift[1]) if v == 0 else 0)
        return (x, y, z)

    a.sheet(shape, 112, 22, "curtain", (1.5, drop))
    # A ring at each fold.
    for k in range(folds):
        x = (edges[k] - 0.5 + 0.5 * (edges[k + 1] - edges[k])) * width
        a.lathe([(0.0185, -0.0022), (0.0207, 0), (0.0185, 0.0022), (0.0163, 0), (0.0185, -0.0022)], (x, 0, drop + 0.024), "brass_dark", 24, (0, math.pi / 2, 0))
    return a.finish()


def build(kit):
    return [window(kit), rod(kit), curtain(kit, "Curtain left", 3), curtain(kit, "Curtain right", 8)]
