"""Counterbalanced drafting lamp, including the cable to the desk edge."""
from math import cos, sin, tau
from mathutils import Vector


def build(kit):
    lamp = kit.Asset("Desk lamp")
    bulb = kit.Asset("Desk lamp bulb")
    lamp.lathe([(0,0),(.068,0),(.07,.003),(.069,.013),(.062,.019),
                (.022,.022),(0,.022)],(0,0,0),"matte_black",48)
    lamp.cylinder(.014,.027,(0,0,.034),"brass",steps=24)
    axis = Vector((.08,-.014,-1)).normalized()
    center = Vector((.325,-.057,.27))
    wrist = center - .082*axis
    shoulder, elbow = Vector((0,0,.049)), Vector((.078,-.014,.367))
    for p in (shoulder,elbow,wrist):
        lamp.cylinder(.013,.032,p,"matte_black",.002,"y",20)
        lamp.cylinder(.006,.036,p,"brass",.001,"y",16)
    for side in (-1,1):
        offset = Vector((0,.011*side,0))
        lamp.tube([p+offset for p in (shoulder,elbow,wrist)],.0036,"brass",8,False)
        # Tension spring anchored between the two moving arms.
        start = elbow.lerp(shoulder,.27)+offset
        end = elbow.lerp(wrist,.29)+offset
        along = (end-start).normalized()
        across = along.cross(Vector((0,1,0))).normalized()
        coil = [start]
        for i in range(61):
            angle = tau*i/6
            coil.append(start.lerp(end,.12+.76*i/60) +
                        .004*(across*cos(angle)+along.cross(across)*sin(angle)))
        lamp.tube([*coil,end],.0009,"steel",8,False)
    rot = axis.to_track_quat("Z","Y").to_euler()
    lamp.lathe([(0,0),(.014,0),(.014,.023),(.023,.029),(.063,.119),
                (.064,.122),(.061,.123),(.021,.032),(.012,.028),(0,.028)],
               wrist,"matte_black",48,rot)
    lamp.cylinder(.016,.008,wrist+.018*axis,"brass",.001,steps=24,rot=rot)
    bulb.lathe([(0,-.055),(.012,-.055),(.013,-.032),(.021,-.014),
                (.024,0),(.021,.012),(.014,.02),(0,.024)],center,"bulb",32,rot)
    # Cross the grommet lip at 5 mm, then turn vertically into the opening.
    cable = [(-.006,.066,.008),(-.004,.071,.005),(.003,.075,.003),
             (.014,.077,.0025),(.022,.077,.005)]
    for i in range(9):
        angle = tau*i/32
        cable.append((.0405+.010*sin(angle),.077,-.005+.010*cos(angle)))
    lamp.tube([*cable,(.0505,.077,-.05)],.0025,"nylon_black",8,False)
    print("bulb center",tuple(center),"direction",tuple(axis))
    return [lamp.finish(), bulb.finish()]
