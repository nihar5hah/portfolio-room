"""What finishes the walls: skirting, picture rail, the slatted wall.

In room space: x as on the site, y = -z, both in metres, z up from the floor.
"""

U = 1 / 3300
X, BACK, FRONT = 18000 * U, 6500 * U, -18500 * U
#: The doorset's middle, and half of it with its casing (door.py).
DOOR = (12400 * U, 0.45 + 0.062)
SLATS = (-11813 * U, 3950 * U, 0.05, 2.66)


def skirting(kit):
    """Runs under the window; stops at the door's casing and at the slats."""
    a = kit.Asset("Skirting")
    profile = [(0, 0), (0.016, 0), (0.016, 0.108), (0.006, 0.12), (0, 0.12)]
    middle, half = DOOR
    left, right = SLATS[:2]
    # Anticlockwise, so the room is on the left.
    a.molding(profile, [(X, -middle + half), (X, BACK), (right, BACK)], "trim_paint")
    a.molding(profile, [(left, BACK), (-X, BACK), (-X, FRONT), (X, FRONT), (X, -middle - half)], "trim_paint")
    return a.finish()


def rail(kit):
    """2.70 m up. It hides a line of light behind its lip."""
    a = kit.Asset("Picture rail")
    r = (5895 + 3015) * U
    profile = [(0, r - 0.03), (0.022, r - 0.03), (0.04, r - 0.018), (0.046, r - 0.01), (0.046, r + 0.014), (0.038, r + 0.014), (0.038, r - 0.004), (0, r - 0.004)]
    a.molding(profile, [(X, BACK), (-X, BACK), (-X, FRONT), (X, FRONT)], "walnut", closed=True)
    return a.finish()


def slats(kit):
    a = kit.Asset("Slat wall")
    left, right, low, high = SLATS
    a.box((right - left, 0.009, high - low), ((left + right) / 2, BACK - 0.0045, (low + high) / 2), "matte_black", 0)
    # A dark foot, back from the slats' ends.
    a.box((right - left - 0.01, 0.007, low), ((left + right) / 2, BACK - 0.0035, low / 2), "matte_black", 0)
    pitch, wide, deep = 0.049, 0.03, 0.021
    count = int((right - left) / pitch)
    for k in range(count + 1):
        x = left + wide / 2 + k * (right - left - wide) / count
        a.box((wide, deep, high - low), (x, BACK - 0.009 - deep / 2, (low + high) / 2), "walnut", 0.0018, 1, grain="z", edge=0.0018)
    return a.finish()


def build(kit):
    return [skirting(kit), rail(kit), slats(kit)]
