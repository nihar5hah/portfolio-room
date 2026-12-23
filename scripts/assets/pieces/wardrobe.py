"""A fitted walnut wardrobe (two bypass doors, book-matched, on a plinth) and
the frame of the full-length mirror beside it."""


def wardrobe(kit):
    a = kit.Asset("Walnut wardrobe")
    w, d, h = 1.62, 0.6, 2.06
    side = 0.022
    # Recessed plinth, carcass, back.
    a.box((w - 0.06, d - 0.07, 0.07), (0, 0.02, 0.035), "matte_black", 0.002)
    for x in (-1, 1):
        a.box((side, d, h - 0.07), (x * (w / 2 - side / 2), 0, 0.07 + (h - 0.07) / 2), "walnut", 0.0025, grain="z")
    a.box((w - 2 * side - 0.001, d - 0.004, side), (0, 0.002, h - side / 2), "walnut", 0.0025)
    a.box((w - 2 * side - 0.001, d - 0.01, side), (0, 0.005, 0.07 + side / 2), "walnut", 0.0015)
    a.box((w - 2 * side, 0.008, h - 0.09), (0, d / 2 - 0.006, 0.07 + (h - 0.09) / 2), "walnut_dark", 0)
    # Doors sit just inside the frame, one ahead of the other on their tracks.
    door = (w - 2 * side) / 2 + 0.012
    for x, y in ((-1, -d / 2 + 0.034), (1, -d / 2 + 0.013)):
        z0, z1 = 0.07 + side + 0.004, h - side - 0.004
        cx = x * ((w - 2 * side) / 2 - door / 2)
        # Two leaves of veneer a door, joined down the middle.
        for half in (-1, 1):
            a.box((door / 2 - 0.0006, 0.02, z1 - z0), (cx + half * door / 4, y, (z0 + z1) / 2), "walnut", 0.0018, grain="z")
        # A long recessed pull at the outer edge, lined in brass.
        px = cx + x * (door / 2 - 0.055)
        a.box((0.03, 0.004, 0.42), (px, y - 0.0102, 1.02), "brass_dark", 0.0015, grain="z")
        a.box((0.02, 0.0025, 0.405), (px, y - 0.0118, 1.02), "matte_black", 0.001, grain="z")
        for edge in (-1, 1):
            a.box((0.0045, 0.006, 0.42), (px + edge * 0.0128, y - 0.012, 1.02), "brass", 0.0012, grain="z")
    for z in (0.07 + side + 0.001, h - side - 0.001):
        a.box((w - 2 * side - 0.002, 0.052, 0.004), (0, -d / 2 + 0.026, z), "black_metal", 0)
    return a.finish()


def mirror(kit):
    """Mitred walnut round a sheet of glass, on two feet, held off the wall."""
    a = kit.Asset("Mirror frame")
    w, h, f, d = 0.6, 1.82, 0.032, 0.034
    path = [(-w / 2, 0), (w / 2, 0), (w / 2, h), (-w / 2, h)]
    # Drawn flat as a moulding, then stood up: `out` runs in from the edge.
    profile = [(0, 0), (0, -d + 0.004), (0.004, -d), (f - 0.006, -d), (f, -d + 0.005), (f, -d + 0.014), (f - 0.008, -d + 0.014), (f - 0.008, 0)]
    part = a.molding(profile, path, "walnut", closed=True)
    for v in part.data.vertices:
        x, y, z = v.co
        v.co = (x, z - 0.012, y + 0.012)
    # Standing it up turned it inside out.
    part.data.flip_normals()
    a.box((w - 2 * f + 0.016, 0.004, h - 2 * f + 0.016), (0, -0.018, h / 2 + 0.012), "matte_black", 0)
    for x in (-1, 1):
        a.box((0.05, 0.05, 0.012), (x * (w / 2 - 0.09), -0.026, 0.006), "matte_black", 0.003)
        a.cylinder(0.012, 0.014, (x * (w / 2 - 0.09), -0.007, h - 0.12), "rubber", 0.002, "y", 16)
    return a.finish()


def build(kit):
    return [wardrobe(kit), mirror(kit)]
