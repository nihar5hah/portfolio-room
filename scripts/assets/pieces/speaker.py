"""Three-way walnut tower. Local -Y faces the listener."""
from math import pi

import bpy


def build(kit):
    a = kit.Asset("Tower speaker")
    for x in (-.108,.108):
        for y in (-.137,.137):
            a.cylinder(.013,.004,(x,y,.002),"steel",.001,steps=16)
            a.cylinder(.002,.016,(x,y,.012),"black_metal",.0006,steps=16,top=.01)
            a.cylinder(.011,.007,(x,y,.0395),"steel",.001,steps=16)
    a.box((.26,.328,.016),(0,0,.028),"black_metal",.003)
    cabinet = a.box((.23,.303,.85),(0,0,.468),"walnut_oiled",.005,3,grain="z",edge=.007)
    baffle = a.box((.215,.018,.837),(0,-.16,.468),"matte_black",.008,1)

    # Bore through the front and into the box for a recessed bass port.
    cutter = a.cylinder(.026,.122,(0,-.136,.15),"felt_black",.001,"y",40)
    for part in (cabinet,baffle):
        bore = part.modifiers.new("port","BOOLEAN")
        bore.operation = "DIFFERENCE"
        bore.object = cutter
        kit.apply(part)
    a.parts.remove(cutter)
    bpy.data.objects.remove(cutter,do_unlink=True)

    def ring(z, profile, material, steps=40):
        a.lathe(profile,(0,-.169,z),material,steps,(pi/2,0,0))

    for z in (.295,.478,.661):
        ring(z,[(.075,-.001),(.075,.009),(.073,.012),(.067,.012),
                (.065,.009),(.065,0)],"steel")
        ring(z,[(.068,.01),(.065,.014),(.061,.016),(.057,.015),
                (.054,.012),(.053,.010)],"rubber")
        ring(z,[(.055,.011),(.046,.009),(.023,.002),(.014,.001),(0,.001)],"cone_black")
        ring(z,[(.019,.002),(.015,.008),(.01,.011),(0,.013)],"black_metal",32)
    ring(.811,[(.05,0),(.05,.008),(.048,.01),(.046,.01)],"steel")
    ring(.811,[(.046,.01),(.038,.009),(.025,.006),(.013,.002),(0,.002)],"black_metal")
    ring(.811,[(.0125,.002),(.011,.007),(.007,.011),(0,.012)],"cone_black",32)
    ring(.15,[(.041,0),(.041,.004),(.039,.006),(.034,.006),
               (.028,.004),(.025,.001),(.024,-.09),(0,-.09)],"felt_black")
    a.box((.042,.003,.012),(0,-.17,.08),"brass_dark",.001)
    return a.finish()
