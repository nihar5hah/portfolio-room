"""The window: three bronze casements in a deep white reveal, a walnut sill, a
linen blind inside it, and linen drapes on a brass rod that dress its sides."""

import math
import random

#: The opening, its middle at the origin; the lining runs 210 mm out, past the
#: wall's own 200, so the view (z -670 on the site) sits inside it.
W, H, DEEP = 3.0, 1.93, 0.21
GLASS = 0.158
ROD = {"long": 4.9, "out": 0.155}


def ring(a, w, h, y, profile, mat, x=0.0, z=0.0):
    """A mitred frame round a w x h opening centred on x, z. `profile`: closed
    (in, out) points: in towards the middle, out towards the room from y."""
    part = a.molding(profile, [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], mat, closed=True)
    for v in part.data.vertices:
        v.co = (v.co.x + x, y - v.co.z, v.co.y + z)
    return part


def window(kit):
    a = kit.Asset("Bangalore window")
    # Lining: four boards, their front edge a slim casing that hides the
    # plaster's cut. One easy slope each way: a fine bead would only shimmer.
    ring(a, W, H, DEEP, [(0, 0), (0, DEEP), (-0.02, DEEP), (-0.02, 0)], "trim_paint")
    ring(a, W, H, 0, [(0.003, -0.012), (0.003, 0.012), (-0.003, 0.018), (-0.038, 0.018), (-0.046, 0.01), (-0.046, 0)], "trim_paint")
    # The sill: a board with a rounded nose and horns, over the lower casing.
    a.box((W + 0.15, 0.135 + 0.066, 0.034), (0, (0.135 - 0.066) / 2, -H / 2 + 0.006), "walnut_oiled", 0.006, 4, edge=0.014)
    # Fixed frame and two mullions. The sashes lap 9 mm over all of it, as real
    # ones do: nothing to see through, nothing thinner than a finger.
    back, stile, post, lap = 0.196, 0.044, 0.056, 0.009
    # 12 mm proud of the sashes: a shallower step is a broken line from afar.
    front = 0.12
    frame = [(-0.004, 0), (-0.004, back - front), (stile, back - front), (stile, 0)]
    ring(a, W, H, back, frame, "window_bronze")
    light = (W - 2 * stile - 2 * post) / 3
    high = H - 2 * stile
    for side in (-1, 1):
        a.box((post, back - front, high + 0.01), (side * (light + post) / 2, (front + back) / 2, 0), "window_bronze", 0, grain="z")
    sash = [(0, 0), (0, 0.036), (0.006, 0.042), (0.042, 0.042), (0.054, 0.02), (0.054, 0)]
    for k in (-1, 0, 1):
        x = k * (light + post)
        w, h = light + 2 * lap, high + 2 * lap
        ring(a, w, h, back - 0.022, sash, "window_bronze", x)
        # The gasket: one soft black line, 8 mm, where the glass goes in.
        ring(a, w - 0.108, h - 0.108, back - 0.022, [(-0.002, 0), (-0.002, 0.021), (0.004, 0.021), (0.008, 0.016), (0.008, 0)], "rubber", x)
        # An espagnolette handle on the edge that opens.
        side = 1 if k < 0 else -1
        hx, face = x + side * (w / 2 - 0.021), back - 0.022 - 0.042
        a.box((0.024, 0.008, 0.13), (hx, face - 0.004, -0.09), "brass", 0.003, 2, grain="z")
        a.cylinder(0.009, 0.03, (hx, face - 0.02, -0.065), "brass", 0.002, "y", 16)
        a.tube([(hx, face - 0.034, -0.058), (hx, face - 0.038, -0.09), (hx, face - 0.036, -0.185)], 0.0075, "brass", 12)
        # Butt hinges down the other edge.
        for z in (-0.62, 0.62):
            a.cylinder(0.007, 0.1, (x - side * (w / 2 + 0.002), face + 0.012, z), "window_bronze", 0.002, steps=12)
    # The blind's headrail stays up when the blind goes down.
    a.box((W - 0.012, 0.034, 0.036), (0, 0.066, H / 2 - 0.018), "trim_paint", 0.003)
    return a.finish()


def rod(kit):
    """At the origin where it meets the wall; the drapes hang `out` from it."""
    a = kit.Asset("Curtain rod")
    long, out = ROD["long"], ROD["out"]
    # In lengths: one long face would count as hidden by the bracket on it.
    marks = [-long / 2, -2.2, -1.2, -0.1, 0.1, 1.2, 2.2, long / 2]
    for low, high in zip(marks, marks[1:]):
        a.lathe([(0.0125, low), (0.0125, high)], (0, -out, 0), "brass", 24, (0, math.pi / 2, 0))
    for x in (-1, 1):
        a.lathe([(0, 0), (0.0125, 0), (0.017, 0.006), (0.021, 0.018), (0.021, 0.03), (0.014, 0.041), (0, 0.045)], (x * long / 2, -out, 0), "brass", 28, (0, x * math.pi / 2, 0))
    for x in (-2.3, 0, 2.3):
        a.cylinder(0.022, 0.008, (x, -0.004, 0.006), "brass", 0.002, "y", 28)
        a.tube([(x, -0.006, 0.006), (x, -0.075, -0.004), (x, -out, -0.0165)], 0.006, "brass", 10)
        a.cylinder(0.0165, 0.014, (x, -out, 0), "brass_dark", 0.002, "x", 24)
    return a.finish()


def noise(rng, count):
    """A slow curve through random values."""
    knots = [rng.uniform(-1, 1) for _ in range(count + 2)]

    def at(t):
        t = min(max(t, 0), 1) * count
        k = int(min(t, count - 1e-6))
        f = t - k
        f = f * f * (3 - 2 * f)
        return knots[k] * (1 - f) + knots[k + 1] * f

    return at


def curtain(kit, name, seed, inner):
    """Heavy linen. Its folds are even at the rings and find their own way
    down: some widen, some fade, none touch; the hem breaks on the floor.
    `inner`: the side towards the window, which hangs a little fuller."""
    a = kit.Asset(name)
    rng = random.Random(seed)
    width, top, folds = 0.75, 2.572, 7
    edges = [0.0]
    for _ in range(folds):
        edges.append(edges[-1] + rng.uniform(0.8, 1.25))
    edges = [e / edges[-1] for e in edges]
    # Each fold's depth, and each valley's place, wander with height.
    depth = [noise(rng, 3) for _ in range(folds)]
    crest = [rng.uniform(0.72, 1.2) for _ in range(folds)]
    crest[rng.randrange(1, folds - 1)] = 0.45
    shift = [noise(rng, 3) for _ in range(folds + 1)]
    sway, lean, hem = noise(rng, 4), noise(rng, 2), noise(rng, 6)
    columns = 112
    heights = [0, 0.012, 0.03, 0.055, 0.1, 0.18, 0.34, 0.6, 0.95, 1.35, 1.75, 2.1, 2.35, 2.5, top]

    def shape(u, z):
        down = 1 - z / top
        turn = max(0, 0.018 - u, u - 0.982) / 0.018
        side = -1 if u < 0.5 else 1
        s = min(0.982, max(0.018, u))
        free = min(1, down / 0.35)
        places = [e + (0 if k in (0, folds) else 0.035 * free * shift[k](down)) for k, e in enumerate(edges)]
        k = next((i for i in range(folds) if s <= places[i + 1]), folds - 1)
        t = (s - places[k]) / (places[k + 1] - places[k])
        ease = math.sin(min(1, down / 0.05) * math.pi / 2)
        size = 0.047 * (0.6 + 0.4 * ease) * (1 + free * (crest[k] - 1)) * (1 + 0.22 * free * depth[k](down))
        # Neighbours differ in depth but share the valley between them.
        wave = math.cos(t * math.tau)
        y = -size * (0.5 - 0.5 * wave) * 2 + 0.047 * 0.85
        x = (s - 0.5) * width * (1 + 0.05 * down * lean(0.5)) + 0.16 * size * math.sin(2 * t * math.tau)
        x += 0.012 * down * sway(s) + 0.008 * free * math.sin(4.2 * down + 6 * s + seed) + inner * 0.012 * down * (s - 0.5)
        # The last hand's width rests on the boards and pushes out.
        rest = max(0, 1 - z / 0.1)
        y -= rest * rest * (0.02 + 0.012 * hem(s)) * (0.6 + 0.8 * (0.5 - 0.5 * wave))
        x += rest * 0.006 * hem((s * 3.1) % 1)
        lift = 0.003 + 0.004 * (1 + hem(s)) * rest * (0.5 + 0.5 * wave)
        return (x - side * 0.026 * turn, y + 0.011 * math.sin(turn * math.pi / 2), z + lift)

    def cloth(rows, off=0.0):
        part = a.sheet(lambda u, v: shape(u, rows[round(v * (len(rows) - 1))]), columns, len(rows) - 1, "curtain", (1.5, 1))
        # Rows bunch at the floor: give the weave its true length back.
        for layer in ("grain", "light"):
            data = part.data.uv_layers[layer].data
            start = min(spot.uv[1] for spot in data)
            for spot in data:
                spot.uv[1] = start + rows[round((spot.uv[1] - start) * (len(rows) - 1))]
        if off:
            # Sewn down along its edge.
            part.data.update()
            ways = [v.normal.copy() for v in part.data.vertices]
            towards = -1 if sum(n.y for n in ways) > 0 else 1
            sewn = max(rows) if off > 0 else min(rows)
            for k, (v, n) in enumerate(zip(part.data.vertices, ways)):
                v.co += n * abs(off) * towards * (0.25 if rows[k // (columns + 1)] == sewn else 1)
        return part

    cloth(heights)
    # The hem: a second layer to a hand's width, and the heading at the rings.
    cloth([0, 0.012, 0.03, 0.055, 0.095], 0.003)
    cloth([top - 0.07, top - 0.03, top], -0.003)
    for k in range(folds + 1):
        x = (min(0.97, max(0.03, edges[k])) - 0.5) * width
        a.lathe([(0.0195, -0.0022), (0.0217, 0), (0.0195, 0.0022), (0.0173, 0), (0.0195, -0.0022)], (x, 0, top + 0.0285), "brass_dark", 16, (0, math.pi / 2, 0.12 * (-1) ** k))
    return a.finish()


def blind(kit):
    """A roman blind of the same linen, let down to the sill. The origin is
    the middle of its top edge, at the wall's face. Squashed along Z it is the
    blind drawn up: its folds stack, as they do."""
    a = kit.Asset("Window blind")
    w, drop, folds, y = W - 0.014, H - 0.026, 7, 0.036
    pitch = (drop - 0.03) / folds

    def cloth(u, v):
        z = -v * (drop - 0.03)
        t = (v * folds) % 1 if v < 1 else 1
        # Each fold bellies out and tucks back over its batten.
        belly = 0.016 * math.sin(math.pi * t**1.5) + 0.006 * t
        sag = 0.0035 * math.sin(u * math.pi) * t
        return ((u - 0.5) * w, y - belly + 0.0015 * math.sin(9 * u + 5 * v), z - sag)

    part = a.sheet(cloth, 14, folds * 5, "linen_sand", (w, drop), wrap=False)
    # Listed downwards, it faces the room this way round.
    if part.data.polygons[0].normal.y > 0:
        part.data.flip_normals()
    for k in range(1, folds):
        a.cylinder(0.0045, w - 0.004, (0, y - 0.003, -k * pitch), "linen_sand", 0.001, "x", 8)
    a.box((w, 0.014, 0.032), (0, y - 0.004, -drop + 0.018), "linen_sand", 0.005, 3)
    return a.finish()


def build(kit):
    return [window(kit), rod(kit), curtain(kit, "Curtain left", 3, 1), curtain(kit, "Curtain right", 8, -1), blind(kit)]
