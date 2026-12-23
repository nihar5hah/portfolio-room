"""Shared floor origin, head toward +Y."""
from math import sin, cos, pi, exp


def relax(kit, part, vertices, passes):
    group = part.vertex_groups.new(name="soften")
    group.add(vertices, 1, "REPLACE")
    smooth = part.modifiers.new("relax", "SMOOTH")
    smooth.vertex_group = group.name
    smooth.factor, smooth.iterations = .65, passes
    kit.apply(part)


def build(kit):
    frame = kit.Asset("Bed frame")
    frame.box((1.70, 1.94, .09), (0, -.04, .045), "walnut_dark", .005)
    frame.box((1.81, 2.02, .15), (0, -.05, .165), "walnut_dark")
    for side in (-1, 1):
        frame.box((.043, 2.07, .18), (side * .9265, -.028, .18), "walnut", .006, grain="y")
    frame.box((1.896, .047, .18), (0, -1.0865, .18), "walnut", .006)
    frame.box((1.95, .08, 1.05), (0, 1.07, .525), "walnut", .012, 4)
    for i in range(-3, 4):
        frame.box((.264, .065, .736), (.267 * i, 1, .646), "linen_sand", .032, 6)
    mattress = kit.Asset("Mattress")
    core = mattress.box((1.82, 2.02, .224), (0, -.05, .352), "linen_white", .066, 6)
    for z in (.307, .397):
        tape = []
        for corner, (x,y) in enumerate(((.844,.894),(-.844,.894),(-.844,-.994),(.844,-.994))):
            for i in range(8):
                angle = (corner + i/7)*pi/2
                tape.append((x+.064*cos(angle), y+.064*sin(angle), z))
        mattress.tube(tape + tape[:1], .002, "linen_sand", 8, False)

    pillows = kit.Asset("Pillows")
    for i, (x, y, z, yaw) in enumerate([(-.44,.718,.54,.04), (.43,.70,.54,-.07), (.3425,.63,.636,.19)]):
        p = pillows.pillow((.67, .424, .16), (x, y, z), "linen_white",
                       rot=(0, 0, yaw), seed=i, cells=33)
        # Soften the four pointed seam ends over roughly one 20 mm grid cell.
        def local(v):
            dx, dy = v.x-x, v.y-y
            return dx*cos(yaw)+dy*sin(yaw), dy*cos(yaw)-dx*sin(yaw)
        corners = [v.index for v in p.data.vertices
                   if abs(local(v.co)[0])>.27 and abs(local(v.co)[1])>.159]
        relax(kit, p, corners, 3)
        for vert in p.data.vertices:
            v = vert.co
            u, t = local(v)
            crease = exp(-((u - (.115, -.157, .064)[i] + t*.28)/.043)**2)
            v.z += .005*sin(24*u+13*t+3*i) - .016*crease
            sag = .04*min(1,max(0,-u/.3))**2 if i==2 else 0
            v.z = max(.464 if i < 2 else .56, v.z - .021) - sag

    duvet = kit.Asset("Duvet")
    # A little surplus length bunches up as the cover settles.
    def quilt(u, v):
        x, y = (u - .5) * 2.29, v * 1.77 - 1.29
        return x, y + .03*sin(5*x), .66 + .033*sin(9*x+6*y) + .012*cos(19*y-8*x)

    cover = duvet.drape((2.29, 1.77), (0,0,0), "linen_burgundy", [core, *frame.parts[2:5]],
                        cells=74, frames=32, stiff=5, shape=quilt, thickness=0)
    corner = [v.index for v in cover.data.vertices if v.co.x < -.74 and v.co.y < -.87]
    relax(kit, cover, corner, 10)
    duvet.thicken(cover, .019)
    cuff = duvet.drape((2.44, .427), (0,.246,.66), "linen_white", [cover, core, *pillows.parts[:2]],
                       cells=64, frames=38, stiff=2, crumple=.065, rot=.028, thickness=.019)
    throw = kit.Asset("Bed throw")
    knit = throw.drape((1.42, .82), (.378,-.704,.73), "wool_grey", [cover,core,cuff],
                cells=55, frames=30, rot=-.36, crumple=.19, seed=3, thickness=0)
    # Relax the last two rows, so the edge lies flat.
    edge = [v.index for v in knit.data.vertices
            if min(v.index%56, 55-v.index%56, v.index//56, 32-v.index//56)<2]
    relax(kit, knit, edge, 4)
    throw.thicken(knit, .005)
    for cloth in (cover, cuff, *throw.parts):
        for vertex in cloth.data.vertices:
            v = vertex.co
            # Give the settled shell its fill, tapering out at the mattress edge.
            lift = min(1, max(0, (.93-abs(v.x))*8), max(0, (1.08+v.y)*8),
                       max(0, (.46-v.y)*8), max(0, (v.z-.41)*15))
            v.z += lift * (.043 + .012*sin(13*v.x + 4*v.y) + .009*cos(17*v.y-5*v.x))
            if v.z < .16:
                v.z = .16 / (1 + (.16 - v.z)*7)
    # Clear of the duvet, whose folds came through in places.
    for cloth in throw.parts:
        cloth.data.update()
        for vertex, out in [(v, v.normal.copy()) for v in cloth.data.vertices]:
            vertex.co += .003 * out
    return [frame.finish(), mattress.finish(), duvet.finish(keep=.5),
            pillows.finish(keep=.8), throw.finish(keep=.66)]
