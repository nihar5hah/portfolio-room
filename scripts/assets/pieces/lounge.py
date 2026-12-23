"""Slumped six-panel seats, a folded knit, the reading pile, and the tables
beside them."""
from math import cos, pi, sin, tau

import bmesh
from mathutils import Vector


def bag(kit, name, fabric, w, d, h, lean):
    a = kit.Asset(name)
    # From the flat underside to the edge, then back across the seat to the dent.
    profile = [(0,0,0),(.55,0,0),(.69,.012,0),(.82,.044,0),(.92,.096,0),
               (.976,.168,.02),(1,.225,.07),(.999,.29,.15),(.975,.34,.25),
               (.94,.381,.36),(.902,.409,.46),(.856,.431,.51),(.798,.44,.55),
               (.735,.434,.556),(.674,.416,.538),(.61,.391,.484),(.56,.354,.388),
               (.51,.321,.273),(.45,.29,.166),(.37,.26,.08),(.28,.237,.03),
               (.18,.225,.006),(.09,.218,0),(0,.216,0)]
    def shell(u,v):
        angle = tau*u
        row = round(v*(len(profile)-1)*2)/2
        k = int(row)
        if row != k:
            # Midpoints on the shoulder follow the curve of the four adjacent rings.
            r,z,back = [(9*(b+c)-a-d)/16 for a,b,c,d in zip(*profile[k-1:k+3])]
        else:
            r,z,back = profile[round(row)]
        # Pool canvas under the hips. Creases turn as they climb the back.
        rear = max(0, sin(angle + lean*.95))
        fold = sin(11*angle+16*v+lean) + .52*cos(19*angle-22*v)
        z += back * rear**(2.5+3*lean) + .07*r*sin(angle*2+lean)*sin(pi*v)**3
        z += .016*fold*r*sin(pi*v)**2 + .012*r*sin(7*angle-17*v)*v
        radius = r*(1+.017*fold+.016*sin(4*angle+lean)-.014*cos(6*angle)**9)
        return (w*(.49*radius*cos(angle)+lean*z*.37 + lean*.22*(1-r)),
                d*(.49*radius*sin(angle)-.14*(1-r)*v),
                h*max(0,z) if v>.05 else 0)

    # The piping shares vertices with the canvas. Close the poles before
    # smoothing so no seams can separate when the underside is culled.
    columns = 144
    rows = [i/2 for i in range(47) if i%2==0 or 16<i<32]
    def panels(u,v):
        panel, index = divmod(round(u*columns),24)
        fraction = (index-1)*.99/22+.005 if index else 0
        return shell((panel+fraction)/6,rows[round(v*(len(rows)-1))]/23)
    cloth = a.sheet(panels,columns,len(rows)-1,fabric,(pi*w,1.55),wrap=True)
    mesh = cloth.data
    seat = min((v.co.copy() for v in list(mesh.vertices)[rows.index(20)*columns:]), key=lambda p:p.z)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.00001)
    bm.normal_update()
    # The near-coincident columns flank each seam. Use the light UV to
    # identify the seam center even after welding the two poles.
    uv = bm.loops.layers.uv["light"]
    for vert in bm.verts:
        if len(vert.link_edges) != 4:
            continue
        u = next(iter(vert.link_loops))[uv].uv.x/(pi*w)
        if abs(u*6-round(u*6))<.0001 and vert.co.z>.015:
            vert.co += vert.normal*.0022
    bm.to_mesh(mesh)
    bm.free()
    # Handle spans the rear panel. The zip sits low along the back seam.
    def handle(u,v):
        x,y,z = shell((22+4*u)/96, 10/23)
        return x,y+.047*sin(pi*u),z+.023*(v-.5)
    a.sheet(handle,16,2,"nylon_black",(.14,.023),thickness=.003)
    a.tube([shell(i/96,3/23) for i in range(19,30)],.003,"nylon_black",8,False)
    a.box((.025,.008,.009),shell(19/96,3/23),"black_metal",.002)
    print(name, "seat hollow", tuple(round(t,6) for t in seat))
    return a.finish()


def side_table(kit):
    """Oak, four square legs drawn in toward the foot, a slatted shelf below."""
    a = kit.Asset("Lounge side table")
    w, d, h, t = 0.55, 0.45, 0.55, 0.022
    a.planks(a.box((w, d, t), (0, 0, h - t / 2), "oak", 0.003, 3, edge=0.005), 4)
    lx, ly, s = w / 2 - 0.045, d / 2 - 0.045, 0.034
    for x in (-1, 1):
        for y in (-1, 1):
            leg = a.box((s, s, h - t), (x * lx, y * ly, (h - t) / 2), "oak", 0.003, grain="z", edge=0.004)
            for v in leg.data.vertices:
                k = max(0, 1 - v.co.z / 0.42)
                v.co.x -= (v.co.x - x * (lx + s / 2)) * 0.34 * k
                v.co.y -= (v.co.y - y * (ly + s / 2)) * 0.34 * k
        a.box((0.018, 2 * ly - s + 0.008, 0.05), (x * lx, 0, h - t - 0.025), "oak", 0.002, grain="y", edge=0.002)
        a.box((0.018, 2 * ly - s * 0.8, 0.026), (x * lx, 0, 0.145), "oak", 0.002, grain="y", edge=0.002)
    for y in (-1, 1):
        a.box((2 * lx - s + 0.008, 0.018, 0.05), (0, y * ly, h - t - 0.025), "oak", 0.002, edge=0.003)
    # The slats lie in a rebate on the two low rails.
    for i in range(6):
        a.box((2 * lx + 0.004, 0.046, 0.012), (0, (i - 2.5) * 0.057, 0.162), "oak", 0.002, edge=0.002)
    return a.finish()


def drum(kit):
    """Coopered walnut: twenty staves round, a turned top let in between them."""
    a = kit.Asset("Drum table")
    r, h, staves = 0.2, 0.45, 20
    step = tau/staves
    profile = [(0.186, 0.0), (0.1885, 0.0025), (0.2, 0.09), (0.2015, 0.225), (0.2, 0.36), (0.1935, 0.446), (0.1915, 0.449), (0.188, 0.45), (0.181, 0.45), (0.18, 0.448), (0.18, 0.434)]
    for k in range(staves):
        def stave(u, v, k=k):
            out, up = profile[round(v*(len(profile)-1))]
            # Flat in the middle, a small V where it meets the next.
            across, dip = ((-.5, .0016), (-.46, 0), (0, -.0009), (.46, 0), (.5, .0016))[round(u*4)]
            t = (k+across)*step
            return (out-dip)*cos(t), (out-dip)*sin(t), up
        part = a.sheet(stave, 4, len(profile)-1, "walnut", (step*r, .5))
        for spot in part.data.uv_layers["grain"].data:
            spot.uv = (spot.uv[1], spot.uv[0])
        part.data.set_sharp_from_angle(angle=.6)
    a.planks(a.sawn(a.lathe([(0, h-.022), (.1805, h-.022), (.1805, h-.0075), (.179, h-.006), (0, h-.006)], (0, 0, 0), "walnut_oiled", 60, smooth=30)), 3)
    a.cylinder(.17, .012, (0, 0, .006), "matte_black", .001, steps=40)
    return a.finish()


def build(kit):
    blue = bag(kit,"Blue bean bag","canvas_blue",1.05,1.10,.80,.16)
    red = bag(kit,"Burgundy bean bag","canvas_burgundy",.96,1.02,.74,-.23)
    stack = kit.Asset("Book stack")
    z = 0
    for i,(mat,turn) in enumerate([("linen_navy",.08),("linen_sand",-.14),
                                   ("linen_burgundy",.12),("wool_navy",-.035)]):
        w,d,t = .17-.008*i,.25-.012*i,.033-.004*i
        x,y = .005*sin(i*4),.004*cos(i*2)
        rot = (0,0,turn)
        for height in (z+.0015,z+t-.0015):
            stack.box((w,d,.003),(x,y,height),mat,.0012,rot=rot)
        stack.box((w-.008,d-.006,t-.006),(x,y,z+t/2),"paper",.0008,rot=rot)
        r = w/2-.002
        stack.box((.004,d,t),(x-r*cos(turn),y-r*sin(turn),z+t/2),mat,.0018,rot=rot)
        z += t
    return [blue,red,stack.finish(),side_table(kit),drum(kit)]
