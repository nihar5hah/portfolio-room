"""Wall rail. Mount the center of the back face on the wall."""


from pieces.power import run
from soft import cord


def build(kit):
    rail = kit.Asset("Hook rail")
    rail.box((.64,.024,.09),(0,-.012,0),"walnut_oiled",.006,4)
    for i in range(-2,3):
        x = .127*i
        rail.cylinder(.018,.006,(x,-.027,0),"brass_dark",.001,"y",24)
        cord(rail,run([(x,-.029,0),(x,-.055,-.008),(x,-.08,-.003),
                       (x,-.091,.026)],.009),.005,"brass",8)
        rail.lathe([(0,0),(.007,0),(.009,.004),(.008,.01),(.005,.013),(0,.014)],
                   (x,-.091,.023),"brass",16)
    for x in (-.295,.295):
        rail.cylinder(.0045,.003,(x,-.0245,0),"brass_dark",.001,"y",16)
    return rail.finish()
