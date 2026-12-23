"""The TV wall: a long walnut console with tambour doors, and the TV's body."""

import math


def console(kit):
    a = kit.Asset("Media console")
    # Slats finer than a light map pixel: their own piece, lit by the air.
    slats = kit.Asset("Tambour doors")
    w, d, h, foot = 3.333, 0.53, 0.4925, 0.085
    t = 0.024
    z0 = foot
    # A steel plinth, well back.
    a.box((w - 0.16, d - 0.12, foot + 0.001), (0, 0.02, (foot + 0.001) / 2), "black_metal", 0.002)
    # Boards that long are glued up from narrow ones.
    a.planks(a.box((w, d, t), (0, 0, h - t / 2), "walnut", 0.003, 3, edge=0.006), 4)
    a.box((w, d - 0.002, t), (0, 0.001, z0 + t / 2), "walnut", 0.003, edge=0.005)
    low, high = z0 + t, h - t
    inner, zc = high - low, (high + low) / 2
    for x in (-1, 1):
        a.box((t, d - 0.006, inner + 0.01), (x * (w / 2 - t / 2 - 0.002), 0, zc), "walnut", 0.002, grain="z", edge=0.004)
    for x in (-w / 6, w / 6):
        a.box((t, d - 0.07, inner + 0.01), (x, 0.028, zc), "walnut", 0.0015, grain="z", edge=0.003)
    a.box((w - 2 * t, 0.008, inner), (0, d / 2 - 0.014, zc), "walnut_dark", 0)
    # The groove the doors run in, top and bottom.
    for z in (low + 0.001, high - 0.001):
        a.box((w - 2 * t - 0.004, 0.046, 0.002), (0, -d / 2 + 0.03, z), "matte_black", 0)
    # Tambour: half-round slats glued side by side on cloth, and a solid edge.
    bay = (w - 2 * t - 0.004) / 3
    for k in range(3):
        cx = -w / 2 + t + 0.002 + bay * (k + 0.5)
        y = -d / 2 + (0.018 if k != 1 else 0.036)
        width = bay - (0.004 if k != 1 else -0.03)
        # They run in the grooves: no gap over them or under.
        tall = inner + 0.004
        slats.box((width - 0.06, 0.004, tall), (cx, y + 0.007, zc), "felt_black", 0)
        for side in (-1, 1):
            a.box((0.034, 0.018, tall), (cx + side * (width / 2 - 0.017), y, zc), "walnut", 0.002, grain="z", edge=0.004)
        run = width - 0.068
        count = round(run / 0.0165)
        pitch = run / count
        for i in range(count):
            x = cx - run / 2 + pitch * (i + 0.5)

            def round_(u, v, x=x):
                side = math.cos(math.pi * (1 - u))
                return x + (pitch / 2 - 0.0008) * side, y + 0.005 - 0.0115 * (1 - side * side) ** 0.42, zc + (v - 0.5) * tall

            slat = slats.sheet(round_, 6, 1, "walnut", (0.0165, tall))
            # The veneer runs up the slat, not across it.
            for spot in slat.data.uv_layers["grain"].data:
                spot.uv = (spot.uv[1], spot.uv[0])
        # A brass finger pull let into the leading edge.
        px = cx + (width / 2 - 0.017) * (1 if k == 0 else -1)
        a.box((0.013, 0.003, 0.12), (px, y - 0.0088, zc), "brass_dark", 0.0008, grain="z")
        a.box((0.007, 0.001, 0.108), (px, y - 0.0103, zc), "matte_black", 0, grain="z")
    return [a.finish(), slats.finish()]


def screen(kit):
    """A big flat TV: thin bezel, a chin, a shallow back on a wall bracket."""
    a = kit.Asset("Wall mounted TV frame")
    w, h = 2.406, 1.364
    a.box((w, 0.022, h), (0, -0.05, 0), "plastic_black", 0.004, 3)
    a.box((w * 0.62, 0.028, h * 0.6), (0, -0.026, -0.05), "matte_black", 0.008, 3)
    a.box((0.5, 0.014, 0.36), (0, -0.007, 0), "black_metal", 0.002)
    b = 0.007
    for x in (-1, 1):
        a.box((b, 0.006, h), (x * (w / 2 - b / 2), -0.0635, 0), "black_metal", 0.0015, grain="z")
    a.box((w - 2 * b, 0.006, b), (0, -0.0635, h / 2 - b / 2), "black_metal", 0.0015)
    a.box((w - 2 * b, 0.006, 0.016), (0, -0.0635, -h / 2 + 0.008), "black_metal", 0.0015)
    return a.finish()


def build(kit):
    return [*console(kit), screen(kit)]
