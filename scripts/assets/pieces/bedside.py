"""Nightstand, swing-arm reading lamp and things left on the quilt."""
from math import cos, sin, tau


def build(kit):
    table = kit.Asset("Bedside table")
    for x in (-.192,.192):
        for y in (-.185,.185):
            table.cylinder(.013,.108,(x,y,.054),"walnut_dark",steps=20,top=.022)
            table.cylinder(.014,.012,(x,y,.006),"brass_dark",steps=20)
    for z in (.118,.301,.47):
        table.box((.46,.46,.02),(0,0,z),"walnut_oiled",.003)
    for x in (-.22,.22):
        for z,h in ((.2095,.163),(.3855,.149)):
            table.box((.02,.46,h),(x,0,z),"walnut",grain="z")
    table.box((.42,.012,.163),(0,.224,.2095),"walnut_dark")
    table.box((.415,.393,.143),(0,.013,.3855),"walnut_dark")
    table.box((.414,.019,.143),(0,-.193,.3855),"walnut_oiled")
    for x in (-.057,.057):
        table.cylinder(.005,.023,(x,-.213,.39),"brass_dark",axis="y",steps=16)
    table.cylinder(.005,.145,(0,-.224,.39),"brass",axis="x",steps=20)

    lamp = kit.Asset("Bedside lamp")
    lamp.cylinder(.059,.022,(0,-.011,0),"brass_dark",axis="y")
    lamp.cylinder(.052,.008,(0,-.025,0),"brass",axis="y")
    path = [(0,-.025,0),(0,-.07,0),(.154,-.148,0),(.087,-.301,0)]
    lamp.tube(path,.007,"brass",12,False)
    for x,y,z in path[1:]:
        lamp.cylinder(.013,.038,(x,y,z),"brass",steps=24)
        lamp.cylinder(.009,.005,(x,y,.021),"brass_dark",steps=20)
    lamp.cylinder(.014,.052,(.087,-.301,-.04),"black_metal")
    lamp.lathe([(.019,-.053),(.021,-.051),(.025,-.051),(.032,-.057),
                (.069,-.155),(.071,-.155),(.071,-.151),(.034,-.056),
                (.025,-.048),(.012,-.048)], (.087,-.301,0), "brass")
    lamp.lathe([(0,-.146),(.014,-.142),(.023,-.131),(.026,-.117),
                (.024,-.105),(.013,-.085),(.013,-.065),(0,-.065)],
               (.087,-.301,0), "bulb")

    tee = kit.Asset("Folded tee")
    # Alternating folds connect the fabric at opposite ends.
    for side in (-1, 1):
        tee.cylinder(.011, .273, (0,side*.154,.0185+side*.006),
                     "linen_grey", .004, "x", 32)
    for i in range(3):
        layer = tee.box((.297-i*.005,.326,.013), (0,0,.0065+i*.012),
                        "linen_grey",.006,4,rot=(0,0,.013*i))
        for vertex in layer.data.vertices:
            p = vertex.co
            p.z += .002*i*sin(p.x*51+p.y*14) + .001*i*cos(37*p.y+8*p.x)
    # The outer layer wrinkles near the folds, leaving most of the chest smooth.
    def cotton(u, v):
        x, y = .285*(u-.5), .32*(v-.5)
        return (x + .002*sin(29*y), y + .001*cos(42*x),
                .039 + .002*sin(34*x+8*y) + .002*cos(46*y-9*x)
                + .003*(2*u-1)**4*sin(90*y+u))
    tee.sheet(cotton, 24, 28, "linen_grey", (.285,.32), thickness=.007)
    # Ribbed neck and the two shoulder seams.
    def neck(u,v):
        a = -tau*u
        return ((.076+.013*v)*cos(a), .112+(.035+.012*v)*sin(a),
                .049-.011*v+.002*sin(a*3))
    tee.sheet(neck,48,5,"linen_grey",(.39,.018),thickness=.002)
    for side in (-1,1):
        tee.tube([(.082*side,.125,.041),(.114*side,.118,.041),
                  (.141*side,.105,.041)],.0015,"linen_grey",8)

    tablet = kit.Asset("Tablet")
    tablet.box((.187,.247,.0064),(0,0,.0032),"black_metal",.0028,5)
    glass = "black_glass" if "black_glass" in kit.MATERIALS else "lacquer_black"
    tablet.box((.185,.245,.0012),(0,0,.007),glass,.00055,4)
    tablet.cylinder(.0018,.0002,(0,.117,.0075),"matte_black",.00005,steps=16)
    return [table.finish(), lamp.finish(), tee.finish(), tablet.finish()]
