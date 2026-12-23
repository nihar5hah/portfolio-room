"""A low entry for Begu, with the bolster seam facing out."""
from math import cos, exp, sin, tau


def build(kit):
    bed = kit.Asset("Begu bed")

    def rim(u, v):
        a, b = tau*u, tau*v
        entry = exp(-6 * (1 + sin(a + .06)))
        roll = .057*cos(b) + .004*sin(7*a + b) * sin(2*a)**2
        h = .087 - .049*entry + .004*sin(5*a)
        return (.288 + roll)*cos(a), (.268 + roll)*sin(a), h*(1 + sin(b))**.86

    bed.sheet(rim, 84, 24, "teddy_grey", (1.75, .45), wrap=True)
    bed.tube([rim(i/84, .018) for i in range(85)], .002, "linen_navy", 8, False)

    def pad(u, v):
        a, r = tau*u, 1-v
        z = .09 - .026*(1-r*r)**2 - .005*r*(1+sin(6*a+3*r)) - .044*r**12
        return .261*r*cos(a), .234*r*sin(a), z

    insert = bed.sheet(pad, 64, 17, "teddy_cream", (1.55, .26), wrap=True)
    peak = max(v.co.z for v in insert.data.vertices)
    for v in insert.data.vertices:
        v.co.z *= .09 / peak
    bed.cylinder(.232, .044, (0,0,.022), "teddy_grey", .01, steps=40)
    bed.box((.053,.003,.021), (0,-.326,.027), "leather_tan", .001)
    for x in (-.022, .022):
        bed.box((.001,.001,.015), (x,-.3276,.027), "linen_sand", .0004)

    # Include the protruding piping and tag in the bed footprint.
    for axis, span in enumerate((.69,.65)):
        verts = [v for part in bed.parts for v in part.data.vertices]
        lo, hi = min(v.co[axis] for v in verts), max(v.co[axis] for v in verts)
        for v in verts:
            v.co[axis] = ((v.co[axis] - lo)/(hi - lo) - .5)*span

    bowl = kit.Asset("Begu bowl")
    bowl.cylinder(.083,.008,(0,0,.004),"rubber",steps=44)
    bowl.lathe([(0,.008),(.078,.008),(.083,.01),(.085,.016),(.091,.055),
                (.094,.057),(.093,.06),(.09,.06),(.088,.058),(.082,.02),
                (.078,.014),(.071,.012),(0,.012)], (0,0,0), "steel", 64)
    bowl.lathe([(0,.024),(.0825,.024),(.0827,.026),(.081,.025),(0,.025)],
               (0,0,0), "glass", 48)
    return [bed.finish(), bowl.finish()]
