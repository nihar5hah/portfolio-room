"""What finishes the walls: skirting, picture rail, cornice, the slatted wall.

In room space: x as on the site, y = -z, both in metres, z up from the floor.
"""

U = 1 / 3300
X, BACK, FRONT, CEILING = 18000 * U, 6500 * U, -18500 * U, 13900 * U
DOOR = (12400 * U, 0.9 / 2 + 0.078)


def around(kit, name, profile, mat, door=False):
    """Anticlockwise from the door, so the room is on the left."""
    a = kit.Asset(name)
    corners = [(X, BACK), (-X, BACK), (-X, FRONT), (X, FRONT)]
    if door:
        middle, half = DOOR
        path = [(X, -middle + half), *corners, (X, -middle - half)]
        a.molding(profile, path, mat)
    else:
        a.molding(profile, corners, mat, closed=True)
    return a.finish()


def slats(kit):
    a = kit.Asset("Slat wall")
    left, right, low, high = -11050 * U, 3950 * U, 0.075, 2.985
    a.box((right - left, 0.009, high - low), ((left + right) / 2, BACK - 0.0045, (low + high) / 2), "felt_black", 0)
    pitch, wide, deep = 0.049, 0.03, 0.021
    count = int((right - left) / pitch)
    for k in range(count + 1):
        x = left + wide / 2 + k * (right - left - wide) / count
        a.box((wide, deep, high - low), (x, BACK - 0.009 - deep / 2, (low + high) / 2), "walnut", 0.0016, 1, grain="z")
    return a.finish()


def build(kit):
    skirting = [(0, 0), (0.016, 0), (0.016, 0.052), (0.0145, 0.058), (0.0095, 0.064), (0.008, 0.071), (0.005, 0.074), (0, 0.075)]
    z = CEILING
    cornice = [(0, z - 0.075), (0.008, z - 0.075), (0.011, z - 0.066), (0.02, z - 0.05), (0.038, z - 0.03), (0.056, z - 0.018), (0.066, z - 0.008), (0.07, z), (0, z)]
    r = 9915 * U
    # The rail hides a line of light behind its lip.
    rail = [(0, r - 0.03), (0.024, r - 0.03), (0.04, r - 0.022), (0.046, r - 0.012), (0.046, r + 0.014), (0.04, r + 0.014), (0.04, r - 0.004), (0, r - 0.004)]
    return [
        around(kit, "Skirting", skirting, "trim_paint", door=True),
        around(kit, "Picture rail", rail, "walnut"),
        around(kit, "Cornice", cornice, "trim_paint"),
        slats(kit),
    ]
