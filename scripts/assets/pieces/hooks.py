"""Wall rail. Mount the center of the back face on the wall."""


def build(kit):
    rail = kit.Asset("Hook rail")
    rail.box((.64,.024,.09),(0,-.012,0),"walnut_oiled",.006,4)
    for i in range(-2,3):
        x = .127*i
        rail.cylinder(.018,.006,(x,-.027,0),"brass_dark",.001,"y",24)
        rail.tube([(x,-.029,0),(x,-.055,-.008),(x,-.08,-.003),
                   (x,-.091,.026)],.005,"brass",8)
        rail.lathe([(0,0),(.007,0),(.009,.004),(.008,.01),(.005,.013),(0,.014)],
                   (x,-.091,.023),"brass",16)
    for x in (-.295,.295):
        rail.cylinder(.004,.002,(x,-.024,0),"brass_dark",.0005,"y",16)
        rail.box((.006,.0005,.001),(x,-.025,0),"black_metal",.0002)
    return rail.finish()
