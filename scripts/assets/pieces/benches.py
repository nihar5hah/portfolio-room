"""Oak: a bench with a woven seat, one with a shoe shelf, a slatted screen."""


def legs(a, w, d, h, s, taper=0.3):
    """Four square legs, drawn in on their inside faces toward the floor."""
    for x in (-1, 1):
        for y in (-1, 1):
            ox, oy = x * w / 2, y * d / 2
            leg = a.box((s, s, h), (ox - x * s / 2, oy - y * s / 2, h / 2), "oak", 0.003, grain="z", edge=0.005)
            for v in leg.data.vertices:
                k = max(0, 1 - v.co.z / (h * 0.8))
                v.co.x += (ox - v.co.x) * taper * k
                v.co.y += (oy - v.co.y) * taper * k


def bed_bench(kit):
    a = kit.Asset("Bed bench")
    w, d, h, s = 1.3, 0.38, 0.44, 0.042
    legs(a, w, d, h, s)
    # Rails tenoned into the legs, a finger lower; the seat is wrapped on them.
    rail, up = 0.03, h - 0.008
    for y in (-1, 1):
        a.box((w - 2 * s + 0.01, 0.026, 0.05), (0, y * (d / 2 - 0.021), up - 0.029), "oak", 0.003, edge=0.004)
        a.box((w - 2 * s + 0.01, 0.018, 0.022), (0, y * (d / 2 - 0.021), 0.15), "oak", 0.003, edge=0.003)
    for x in (-1, 1):
        a.box((0.026, d - 2 * s + 0.01, 0.05), (x * (w / 2 - 0.021), 0, up - 0.029), "oak", 0.003, grain="y", edge=0.003)
    # Flat paper cord, woven one over, one under. Every strap is a strip with
    # a point at each crossing, so it dips where the other lies on it.
    ax, ay = w / 2 - s - 0.001, d / 2 - 0.021
    across, along = 44, 10
    px, py = 2 * ax / across, 2 * (ay - 0.013) / along
    lift = 0.0032

    def strap(points, width, side):
        """`side` is the axis its width lies on."""

        def shape(u, v):
            p = list(points[round(v * (len(points) - 1))])
            p[side] += (u - 0.5) * width * (1 if side == 0 else -1)
            return p

        length = sum(sum((b[k] - c[k]) ** 2 for k in range(3)) ** 0.5 for b, c in zip(points, points[1:]))
        part = a.sheet(shape, 1, len(points) - 1, "paper_cord", (width, length))
        for name in ("grain",):
            for spot in part.data.uv_layers[name].data:
                spot.uv = (spot.uv[1], spot.uv[0])

    for i in range(across):
        x = -ax + px * (i + 0.5)
        # Up the outside of the front rail, over the seat, down the back one.
        run = [(x, -ay - 0.0145, up - 0.056), (x, -ay - 0.0145, up - 0.008), (x, -ay - 0.010, up - 0.0005), (x, -ay, up + 0.002)]
        run += [(x, -ay + 0.013 + py * (j + 0.5), up + (lift if (i + j) % 2 else -lift)) for j in range(along)]
        run += [(x, ay, up + 0.002), (x, ay + 0.010, up - 0.0005), (x, ay + 0.0145, up - 0.008), (x, ay + 0.0145, up - 0.056)]
        strap(run, px - 0.0014, 0)
    for j in range(along):
        y = -ay + 0.013 + py * (j + 0.5)
        run = [(-ax - 0.002, y, up - 0.004)]
        run += [(-ax + px * (i + 0.5), y, up + (-lift if (i + j) % 2 else lift)) for i in range(across)]
        run += [(ax + 0.002, y, up - 0.004)]
        strap(run, py - 0.0014, 1)
    # Cloth under the weave: no seeing the floor through the gaps.
    a.box((2 * ax, 2 * ay, 0.002), (0, 0, up - 0.0065), "paper_cord", 0)
    for x in (-1, 1):
        # The last strap is tied down behind a cleat.
        a.box((0.012, d - 2 * s, 0.012), (x * (ax - 0.003), 0, up - 0.012), "oak", 0.002, grain="y")
    return a.finish()


def entry_bench(kit):
    a = kit.Asset("Entry bench")
    w, d, h, t = 1.0, 0.38, 0.45, 0.03
    a.planks(a.box((w, d, t), (0, 0, h - t / 2), "oak", 0.004, 3, edge=0.007), 3)
    # Board ends, a stretcher under the seat, a slatted shelf for shoes.
    for x in (-1, 1):
        a.planks(a.box((0.028, d - 0.03, h - t), (x * (w / 2 - 0.075), 0, (h - t) / 2), "oak", 0.003, grain="z", edge=0.005), 3)
    inner = w - 0.15 - 0.028
    a.box((inner + 0.01, 0.022, 0.07), (0, 0.06, h - t - 0.035), "oak", 0.003)
    for y in (-0.13, 0.13):
        a.box((inner + 0.01, 0.022, 0.03), (0, y, 0.115), "oak", 0.002, edge=0.003)
    for i in range(13):
        a.box((0.048, d - 0.06, 0.014), ((i - 6) * (inner - 0.055) / 12, 0, 0.137), "oak", 0.002, grain="y", edge=0.003)
    # The tenons show at the ends, as pale as the board.
    for x in (-1, 1):
        for y in (-0.13, 0.13):
            a.box((0.004, 0.0215, 0.0295), (x * (w / 2 - 0.0595), y, 0.115), "oak", 0.0008, grain="y")
    return a.finish()


def screen(kit):
    a = kit.Asset("Slat screen")
    w, d, h = 1.35, 0.05, 2.1
    post, rail = 0.045, 0.06
    for x in (-1, 1):
        a.box((post, d, h), (x * (w / 2 - post / 2), 0, h / 2), "oak", 0.003, grain="z", edge=0.004)
    inner = w - 2 * post
    for z in (h - 0.012 - rail / 2, 0.05 + rail / 2):
        a.box((inner + 0.01, d - 0.008, rail), (0, 0, z), "oak", 0.003, edge=0.004)
    # Slats housed in both rails, set on edge: a view through from the front,
    # none from the side.
    low, high, count = 0.05 + rail, h - 0.012 - rail, 27
    for i in range(count):
        x = -inner / 2 + inner * (i + 0.5) / count
        a.box((0.018, d - 0.016, high - low + 0.01), (x, 0, (low + high) / 2), "oak", 0.0025, 1, grain="z", edge=0.0025)
    # Two flat brackets hold it to the floor.
    for x in (-1, 1):
        a.box((0.03, 0.12, 0.005), (x * (w / 2 - post / 2), 0, 0.0025), "black_metal", 0.001)
    return a.finish()


def build(kit):
    return [bed_bench(kit), entry_bench(kit), screen(kit)]
