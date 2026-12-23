"""Listening cabinet, turntable and record bin. Vinyl is added by the site."""
from math import sin, cos


def build(kit):
    cabinet = kit.Asset("Display cabinet")
    cabinet.box((1.56,.43,.074), (0,.015,.037), "walnut_dark")
    for z in (.085,.789):
        cabinet.box((1.7,.53,.022), (0,0,z), "walnut_oiled")
    for x in (-.839,.839):
        cabinet.box((.022,.53,.682), (x,0,.437), "walnut", grain="z")
    cabinet.box((.022,.442,.682), (0,.026,.437), "walnut", grain="z")
    cabinet.box((1.656,.01,.682), (0,.252,.437), "black_wood")
    cabinet.box((.817,.44,.018), (-.4195,.025,.437), "walnut")
    for x,y in ((-.097,-.226),(.414,-.25)):
        cabinet.box((.826,.021,.675), (x,y,.437), "walnut_dark", .002, grain="z")
        cabinet.box((.022,.003,.205), (x-.363,y-.011,.455), "brass_dark", .001)
        cabinet.box((.014,.002,.186), (x-.363,y-.013,.455), "matte_black", .001)
    for z in (.097,.777):
        cabinet.box((1.652,.044,.002), (0,-.241,z), "black_metal", .0005)
    colors = ["paper","linen_burgundy","black_wood","linen_navy","terracotta","linen_grey"]
    for z in (.096,.446):
        for i in range(38):
            depth = cabinet.random.uniform(.306,.318)
            cabinet.box((.0077,depth,.314), (-.819+i*.0083,-.028,z+.157),
                        cabinet.random.choice(colors), .0006, 1, grain="z")

    deck = kit.Asset("Record player deck")
    for x in (-.185,.185):
        for y in (-.144,.144):
            deck.cylinder(.024,.018,(x,y,.009),"rubber",steps=24)
            deck.cylinder(.023,.005,(x,y,.0205),"steel",steps=24)
    deck.box((.458,.373,.042),(0,0,.044),"walnut_oiled",.004,4)
    deck.box((.454,.369,.004),(0,0,.067),"lacquer_black",.001)
    deck.cylinder(.152,.019,(-.062,0,.0785),"steel",.001,steps=96)
    deck.cylinder(.15,.003,(-.062,0,.0895),"rubber",.0006,steps=96)
    deck.cylinder(.0036,.016,(-.062,0,.099),"chrome",.0005,steps=16)
    print("Platter top 0.091 m, stylus 0.093 m")
    # Horizontal bearing, counterweight, cue lift and angled headshell.
    deck.cylinder(.027,.033,(.166,.099,.0855),"black_metal")
    deck.cylinder(.017,.026,(.166,.099,.115),"steel",steps=24)
    deck.cylinder(.01,.044,(.166,.099,.121),"lacquer_black",axis="x",steps=24)
    deck.tube([(.19,.155,.121),(.166,.099,.121),(.088,-.080,.119)],
              .0045,"steel",12,False)
    deck.cylinder(.018,.027,(.186,.145,.121),"black_metal",rot=(1.571,0,-.41))
    deck.cylinder(.0185,.003,(.18,.131,.121),"steel",.0005,rot=(1.571,0,-.41))
    deck.tube([(.186,.09,.103),(.199,.07,.11),(.2,.045,.114)],.002,"chrome",8)
    deck.box((.017,.046,.006),(.074,-.094,.119),"black_metal",.001,rot=(0,0,-.78))
    deck.box((.012,.023,.014),(.066,-.102,.109),"lacquer_black",.001,rot=(0,0,-.78))
    deck.tube([(.066,-.103,.103),(.05,-.092,.0935)],.00055,"steel",8,False)
    deck.cylinder(.013,.005,(.192,-.149,.0715),"steel",.001)
    deck.cylinder(.003,.002,(.162,-.149,.070),"brass",.0004,steps=16)

    crate = kit.Asset("Record crate")
    crate.box((.366,.39,.015),(0,0,.0075),"walnut")
    for side in (-1,1):
        crate.box((.015,.39,.21),(side*.1755,0,.12),"walnut",grain="y")
        for z in (.052,.141):
            crate.box((.336,.015,.074),(0,side*.1875,z),"walnut_oiled")
            for x in (-.156,.156):
                crate.cylinder(.003,.002,(x,side*.195,z),"brass_dark",.0005,"y",12)
    for i in range(40):
        lean = .03+.002*i
        h = crate.random.uniform(.31,.319)
        crate.box((.315,.0068,h), (crate.random.uniform(-.005,.005),
                  -.171 + .0076*i + h*sin(lean)/2, .015+h*cos(lean)/2+.0034*sin(lean)),
                  crate.random.choice(colors), .001, 1, rot=(-lean,0,0))
    return [cabinet.finish(), deck.finish(), crate.finish()]
