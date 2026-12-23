"""Nightstand, swing-arm reading lamp, and a tablet to leave about."""


def build(kit):
    table = kit.Asset("Bedside table")
    for x in (-.188,.188):
        for y in (-.181,.181):
            table.cylinder(.012,.112,(x,y,.062),"walnut_dark",.001,steps=16,top=.02)
            table.cylinder(.0125,.012,(x,y,.006),"brass_dark",.001,steps=16)
    # A mitred case: the top laps the sides, its front edge eased for the hand.
    table.box((.46,.46,.022),(0,0,.469),"walnut_oiled",.003,3,edge=.007)
    table.box((.42,.44,.018),(0,.006,.301),"walnut_oiled",.002)
    table.box((.46,.45,.02),(0,.004,.122),"walnut_oiled",.003,3,edge=.006)
    for x in (-.22,.22):
        table.box((.02,.452,.326),(x,.003,.295),"walnut",.002,3,grain="z",edge=.006)
    table.box((.42,.012,.17),(0,.218,.212),"walnut_dark",0)
    # The drawer sits 3 mm in from the case, with a shadow all round.
    table.box((.42,.012,.15),(0,-.16,.384),"walnut_dark",0)
    table.box((.413,.02,.141),(0,-.206,.384),"walnut",.0025,3,edge=.004)
    # A brass pull on two turned posts, thick enough for two fingers.
    for x in (-.056,.056):
        table.lathe([(0,0),(.0085,0),(.0085,.0025),(.0048,.005),(.0042,.017),(.006,.021),(0,.021)],
                    (x,-.216,.39),"brass",16,rot=(1.5708,0,0))
    table.cylinder(.0058,.15,(0,-.238,.39),"brass",.0018,axis="x",steps=16)

    lamp = kit.Asset("Bedside lamp")
    lamp.cylinder(.059,.022,(0,-.011,0),"brass_dark",axis="y",steps=28)
    lamp.cylinder(.052,.008,(0,-.025,0),"brass",axis="y",steps=28)
    path = [(0,-.025,0),(0,-.07,0),(.154,-.148,0),(.087,-.301,0)]
    lamp.tube(path,.007,"brass",8,False)
    for x,y,z in path[1:]:
        lamp.cylinder(.013,.038,(x,y,z),"brass",steps=14)
        lamp.cylinder(.009,.005,(x,y,.021),"brass_dark",steps=12)
    lamp.cylinder(.014,.052,(.087,-.301,-.04),"black_metal",steps=18)
    lamp.lathe([(.019,-.053),(.021,-.051),(.025,-.051),(.032,-.057),
                (.069,-.155),(.071,-.155),(.071,-.151),(.034,-.056),
                (.025,-.048),(.012,-.048)], (.087,-.301,0), "brass", 32)
    lamp.lathe([(0,-.146),(.014,-.142),(.023,-.131),(.026,-.117),
                (.024,-.105),(.013,-.085),(.013,-.065),(0,-.065)],
               (.087,-.301,0), "bulb", 20)

    tablet = kit.Asset("Tablet")
    tablet.box((.187,.247,.0064),(0,0,.0032),"black_metal",.0028,3)
    glass = "black_glass" if "black_glass" in kit.MATERIALS else "lacquer_black"
    tablet.box((.185,.245,.0012),(0,0,.007),glass,.00055,2)
    tablet.cylinder(.0018,.0002,(0,.117,.0075),"matte_black",.00005,steps=8)
    return [table.finish(), lamp.finish(), tablet.finish()]
