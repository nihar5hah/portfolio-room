"""The TV wall: a long walnut console with tambour doors, and the TV's body."""


def console(kit):
    a = kit.Asset("Media console")
    # Slats finer than a light map pixel: their own piece, lit by the air.
    slats = kit.Asset("Tambour doors")
    w, d, h, foot = 3.333, 0.53, 0.4925, 0.085
    t = 0.022
    z0 = foot
    # A steel plinth, well back.
    a.box((w - 0.16, d - 0.12, foot), (0, 0.02, foot / 2), "black_metal", 0.002)
    a.box((w, d, t), (0, 0, h - t / 2), "walnut", 0.003, 3)
    a.box((w - 2 * t - 0.0006, d - 0.01, t), (0, 0.003, z0 + t / 2), "walnut", 0.002)
    for x in (-1, 1):
        a.box((t, d, h - t - z0), (x * (w / 2 - t / 2), 0, z0 + (h - t - z0) / 2), "walnut", 0.002, grain="z")
    inner = h - 2 * t - z0
    for x in (-w / 6, w / 6):
        a.box((t, d - 0.03, inner), (x, 0.014, z0 + t + inner / 2), "walnut", 0.0015, grain="z")
    a.box((w - 2 * t, 0.008, inner), (0, d / 2 - 0.012, z0 + t + inner / 2), "walnut_dark", 0)
    # Tambour doors on two tracks: slats on cloth, with a solid edge to pull.
    bay = (w - 2 * t) / 3
    for k in range(3):
        cx = -w / 2 + t + bay * (k + 0.5)
        y = -d / 2 + (0.014 if k != 1 else 0.03)
        width = bay - (0.004 if k != 1 else -0.03)
        zc, high = z0 + t + inner / 2, inner - 0.006
        slats.box((width, 0.004, high), (cx, y + 0.009, zc), "felt_black", 0)
        for side in (-1, 1):
            a.box((0.034, 0.018, high), (cx + side * (width / 2 - 0.017), y, zc), "walnut", 0.0018, grain="z")
        run = width - 0.068
        count = round(run / 0.0165)
        for i in range(count):
            x = cx - run / 2 + run * (i + 0.5) / count
            slats.box((run / count - 0.0032, 0.013, high), (x, y + 0.001, zc), "walnut", 0.0028, 1, grain="z")
        # A brass finger pull let into the leading edge.
        px = cx + (width / 2 - 0.017) * (1 if k == 0 else -1)
        a.box((0.013, 0.002, 0.12), (px, y - 0.0092, zc), "brass", 0.0008, grain="z")
        a.box((0.007, 0.0015, 0.108), (px, y - 0.0102, zc), "matte_black", 0.0005, grain="z")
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
