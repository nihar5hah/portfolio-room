"""Drawer bench, seat pad and two cushions at the left end."""
from math import cos, sin, tau, copysign


def build(kit):
    seat = kit.Asset("Window seat")
    seat.box((1.82,.384,.062),(0,.018,.031),"walnut_dark")
    for z in (.072,.355):
        seat.box((1.94,.48,.02),(0,0,z),"walnut_oiled")
    for x in (-.96,.96):
        seat.box((.02,.48,.263),(x,0,.2135),"walnut",grain="z")
    seat.box((1.9,.43,.263),(0,.025,.2135),"black_wood")
    for x in (-.475,.475):
        seat.box((.946,.022,.256),(x,-.201,.2135),"walnut",.0025)
        for end in (-.073,.073):
            seat.cylinder(.004,.02,(x+end,-.222,.278),"brass_dark",axis="y",steps=16)
        seat.cylinder(.005,.17,(x,-.232,.278),"brass",axis="x",steps=20)

    # Rounded rectangular sections, with a shallow depression under the reader.
    def outline(u):
        a = tau*u
        return tuple(copysign(abs(t)**.28,t) for t in (cos(a),sin(a)))

    def cushion(u,v):
        x,y = outline(u)
        r = 1-v
        return .945*x*r, .22*y*r, .44-.012*(1-r*r)**2-.021*r**18
    top = seat.sheet(cushion,96,18,"linen_navy",(4.6,.5),wrap=True)
    rise = .44 - max(v.co.z for v in top.data.vertices)
    for v in top.data.vertices:
        v.co.z += rise * (v.co.z - .419) / (.021 - rise)
    def band(u,v):
        x,y = outline(u)
        return x*(.945+.006*sin(v*3.14)), y*(.22+.006*sin(v*3.14)), .365+.054*v
    seat.sheet(band,96,6,"linen_navy",(4.6,.055),wrap=True)
    seat.tube([band(i/96,.935) for i in range(97)],.0028,"linen_navy",8,False)

    cushions = kit.Asset("Seat cushions")
    pillow = cushions.pillow((.405,.405,.155), (-.708,.102,.617), "linen_sand",
                             rot=(1.12,-.1,.24), cells=34, seed=11)
    for vertex in pillow.data.vertices:
        v = vertex.co
        v.z = max(.433, v.z)
    cushions.lathe([(0,-.214),(.06,-.219),(.082,-.214),(.089,-.208),
                    (.091,-.199),(.094,-.15),(.091,.11),(.089,.2),
                    (.084,.212),(.075,.217),(0,.213)],
                   (-.432,-.078,.527), "leather_tan", 48, rot=(0,1.571,.19))
    return [seat.finish(), cushions.finish()]
