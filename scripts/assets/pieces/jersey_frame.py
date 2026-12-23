"""Shirt and display share a center. Reserve the front 10 mm for glass."""
from math import cos, exp, pi, sin
from mathutils import Matrix


def build(kit):
    frame = kit.Asset("Jersey frame")
    rim = frame.molding([(0,-.0275),(0,.025),(.0025,.0275),(.018,.0275),
                         (.022,.0235),(.022,-.0275)],
                        [(-.425,-.57),(.425,-.57),(.425,.57),(-.425,.57)],
                        "black_wood",closed=True)
    rim.data.transform(Matrix.Rotation(pi/2,4,"X"))
    frame.box((.806,.009,1.096),(0,.023,0),"felt_black",.001)
    frame.box((.295,.003,.042),(0,.017,-.454),"brass",.001)
    frame.cylinder(.004,.46,(0,.009,.354),"black_metal",.001,"x",16)
    for x in (-.225,.225):
        frame.cylinder(.006,.012,(x,.013,.354),"brass_dark",.001,"y",16)
    return frame.finish()
