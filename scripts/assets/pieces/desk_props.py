"""Objects for the desk and reading corner. Dimensions in metres."""
from math import sin, cos, pi, tau


def build(kit):
    yellow = "ceramic_yellow" if "ceramic_yellow" in kit.MATERIALS else "ceramic_matte"
    coffee = "coffee" if "coffee" in kit.MATERIALS else "walnut_dark"
    mugs = []
    for name, finish in (("Desk mug", "ceramic_white"), ("Yellow mug", yellow)):
        mug = kit.Asset(name)
        mug.lathe([(0,.003),(.028,.003),(.029,0),(.032,0),(.033,.002),
                   (.038,.004),(.041,.009),(.044,.093),(.044,.096),(.043,.098),
                   (.041,.098),(.040,.096),(.037,.016),(.035,.011),(.029,.009),(0,.009)],
                  (0,0,0), finish, 56)
        mug.tube([(.042,0,.076),(.061,0,.077),(.07,0,.065),
                  (.064,0,.041),(.041,0,.027)], .0055, finish)
        for z in (.027,.076):
            mug.cylinder(.007,.006,(.043,0,z),finish,.002,"x",16,.0055)
        if name == "Desk mug":
            mug.lathe([(0,.078),(.0396,.078),(.0396,.081),(.038,.079),(0,.079)],
                      (0,0,0), coffee)
        else:
            mug.lathe([(.0373,.020),(.0369,.0204),(.0374,.021)], (0,0,0), "terracotta")
        mugs.append(mug.finish())

    book = kit.Asset("Notebook")
    for z in (.0015,.0195):
        book.box((.15,.212,.003), (0,0,z), "linen_navy", .0014)
    book.box((.005,.212,.02), (-.073,0,.0105), "linen_navy", .0024)
    for i in range(5):
        book.box((.142,.207,.003), (.0005+i*.00013,0,.0045+.003*i), "paper", .0003)
    book.box((.008,.041,.0006), (.027,-.106,.012), "linen_burgundy", .0002, rot=(0,0,.12))

    pencil = kit.Asset("Pencil")
    pencil.cylinder(.004,.143,(-.0035,0,.004),"terracotta",.00035,"x",6)
    pencil.cylinder(.004,.014,(.075,0,.004),"walnut_oiled",.0001,"x",6,.001)
    pencil.cylinder(.001,.003,(.0835,0,.004),"matte_black",.0001,"x",10,.00025)
    pencil.cylinder(.004,.006,(-.078,0,.004),"brass",.0003,"x",16)
    pencil.cylinder(.0034,.004,(-.083,0,.004),"linen_sand",.0005,"x",16)

    plant = kit.Asset("Desk plant")
    saucer = plant.lathe([(0,0),(.067,0),(.078,.012),(.078,.016),(.074,.016),
                 (.068,.006),(0,.006)], (0,0,0), "ceramic_matte", 40)
    saucer["whole"] = True
    pot = plant.lathe([(0,.006),(.054,.006),(.059,.011),(.071,.123),(.07,.127),
                 (.064,.127),(.063,.124),(.061,.105),(0,.105)], (0,0,0), "ceramic_white", 40)
    pot["whole"] = True

    # Soil, a finger below the rim: it has dried away from the pot, and lies
    # higher round the roots.
    def soil(u, v):
        t, k = tau*u, 1-v
        lump = .0016*sin(5*t+9*k)+.0013*sin(9*t-14*k+1)
        return .0625*k*cos(t), .0625*k*sin(t), .1085+.006*(1-k*k)+lump*(1-k**8)
    earth = plant.sheet(soil, 30, 8, "soil", (.2,.06), wrap=True)
    for name in ("grain", "light"):
        for loop, spot in zip(earth.data.loops, earth.data.uv_layers[name].data):
            spot.uv = earth.data.vertices[loop.vertex_index].co.xy
    for i in range(14):
        r = .03+.028*plant.random.random()
        angle = i*2.4+plant.random.random()
        size = .0022+.0024*plant.random.random()
        # Crumbs of it, and a few pale chips of pumice.
        crumb = plant.box((size*1.5,size*1.2,size),(r*cos(angle),r*sin(angle),.1135+.003*(1-r/.06)),
                          "soil" if i%4 else "ceramic_matte", size*.3, 1, rot=(angle,.4*i,angle), edge=size*.3)
    for i in range(12):
        angle = i*2.4
        height = .33 - .015*i + .021*sin(4*i)
        twist = (8 + 14*plant.random.random())*pi/180*(-1 if i%2 else 1)
        lean = .013+.005*i+.02*sin(i*2.7)
        curl = .004+.004*plant.random.random()

        def blade(u, v):
            # Narrow outer columns are the pale margins of each blade.
            t = (-1,-.89,-.34,.34,.89,1)[round(u*5)]
            width = (.011+.013*sin(pi*v**.85))*(1-.98*v**7)
            turn = angle + twist*v
            reach = .0038*i + lean*v**1.6 + .009*sin(pi*v+i)*v
            fold = curl*t*t*(1-v**5)
            return (reach*cos(angle) + width*t*sin(turn) + fold*cos(turn),
                    reach*sin(angle) - width*t*cos(turn) + fold*sin(turn),
                    .107 + height*v + .003*t*(1-v))

        part = plant.sheet(blade,5,15,"leaf",(.05,height),thickness=.0013)
        part["whole"] = True
        part.data.materials.append(kit.material("leaf_light"))
        for face in part.data.polygons:
            if face.index<150 and face.index%5 in (0,4):
                face.material_index = 1

    tray = kit.Asset("Catchall tray")
    def leather(u, v):
        x, y = 2*u-1, 2*v-1
        edge = abs(x)**9 + abs(y)**9
        return .132*x*(1-.05*y**8), .089*y*(1-.06*x**8), .004+.027*edge/(1+.21*edge)
    tray.sheet(leather, 32, 24, "leather_tan", (.29,.21), thickness=.004)
    for x in (-1,1):
        for y in (-1,1):
            tray.cylinder(.004,.004,(x*.125,y*.078,.032),"brass",.001,"y",16)
    return [*mugs, book.finish(), pencil.finish(), plant.finish(), tray.finish()]
