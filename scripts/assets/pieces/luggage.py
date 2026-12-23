"""Wine polycarbonate spinner and a daypack hung by its webbing loop."""
from math import cos, sin, pi, exp

import bmesh
from mathutils.bvhtree import BVHTree


def build(kit):
    case = kit.Asset("Travel suitcase")
    wine = "polycarbonate_wine"
    case.box((.385,.078,.535),(0,0,.349),"plastic_black",.033,4)
    case.box((.389,.006,.539),(0,0,.349),"rubber",.002)
    for side in (-1,1):
        case.box((.40,.11,.55),(0,side*.065,.349),wine,.044,5)
        for i in range(-3,4):
            case.box((.026,.018,.473),(i*.046,side*.121,.349),wine,.008,2)
        for end in (-1,1):
            x,y = side*.155,end*.082
            case.cylinder(.032,.02,(x,y,.069),"plastic_black",steps=16)
            case.box((.014,.036,.048),(x,y,.047),"black_metal",.006)
            for wheel in (-1,1):
                case.cylinder(.028,.014,(x+wheel*.015,y,.028),"rubber",.003,"x",12)
                case.cylinder(.014,.003,(x+wheel*.022,y,.028),"steel",.001,"x",12)
            for z in (.11,.588):
                case.box((.067,.07,.07),(side*.168,end*.081,z),"black_metal",.03,4)
        case.box((.023,.036,.008),(side*.071,.066,.627),"plastic_black")
        case.box((.027,.034,.013),(side*.085,0,.625),"black_metal")
        case.box((.014,.031,.03),(-.201,0,.36+side*.097),"black_metal")
    case.box((.165,.032,.019),(0,.066,.637),"rubber",.008,2)
    case.tube([(-.087,0,.628),(-.064,0,.648),(.064,0,.648),(.087,0,.628)],.009,"rubber",8)
    case.tube([(-.204,0,.263),(-.22,0,.29),(-.22,0,.43),(-.204,0,.457)],.009,"rubber",8)
    case.box((.013,.041,.102),(.198,0,.468),"matte_black",.005)
    for z in (.45,.465,.48):
        case.cylinder(.008,.019,(.204,0,z),"steel",.001,"y",12)
    case.cylinder(.009,.003,(.205,0,.501),"brass",.001,"x",12)
    case.box((.002,.003,.012),(.207,0,.501),"black_metal",.0005)
    for y in (-.009,.009):
        case.box((.005,.01,.046),(.204,y,.411),"steel",.002)

    pack = kit.Asset("Backpack")
    shell = pack.box((.304,.175,.409),(0,-.089,-.2555),"nylon_black",.077,8)
    pocket = pack.box((.247,.061,.157),(0,-.188,-.345),"nylon_navy",.029,5)
    # Add samples across the broad faces for cloth tension and pocket sag.
    for part in (shell,pocket):
        bm = bmesh.new()
        bm.from_mesh(part.data)
        bmesh.ops.subdivide_edges(bm,edges=[e for e in bm.edges if e.calc_length()>.08],
                                  cuts=8 if part==shell else 5,use_grid_fill=True)
        bm.to_mesh(part.data)
        bm.free()
    for vertex in pocket.data.vertices:
        p = vertex.co
        p.z -= .010*max(0,1-(p.x/.123)**2)
        p.y -= .002*sin(60*p.x+25*p.z)
    for vertex in shell.data.vertices:
        p = vertex.co
        p.x *= 1-.23*max(0,(p.z+.255)/.205)**2
        p.z -= .028*(p.x/.152)**2*max(0,(p.z+.255)/.205)
        pull = exp(-((abs(p.x)-.045)/.052)**2 - ((p.z+.05)/.105)**2)
        p.z += .018*pull
        p.y += .004*sin(43*p.z+14*p.x) + .009*pull*sin(123*abs(p.x)+35*p.z)
        if p.y < -.12:
            tension = exp(-((p.z+.146)/.108)**2)
            p.y += .006*tension*sin(96*abs(p.x)+46*p.z)
    pack.box((.285,.16,.047),(0,-.091,-.436),"rubber",.021,4)
    pack.box((.064,.004,.034),(0,-.220,-.331),"leather_tan",.002)
    pack.box((.052,.001,.002),(0,-.222,-.331),"brass_dark",.0004)
    for x in (-1,1):
        pack.box((.039,.11,.146),(x*.14,-.085,-.347),"nylon_black",.018,4)
        pack.box((.04,.112,.012),(x*.14,-.085,-.28),"nylon_navy",.005)
        def strap(u,v):
            return (x*(.056+.068*v+.024*sin(pi*v))+.02*(2*u-1),
                    -.014+.033*sin(pi*v)+.004*sin(2*pi*v), -.098-.306*v)
        pack.sheet(strap,3,19,"nylon_black",(.04,.32),thickness=.006)
        pack.box((.049,.011,.018),strap(.5,.81),"plastic_black",.003)
    def loop(u,v):
        return -.045*cos(pi*u), -.059*cos(pi*u)**2+.022*(v-.5), -.099+.099*sin(pi*u)
    pack.sheet(loop,24,2,"nylon_black",(.18,.022),thickness=.005)
    # Seat the zipper tape on the actual fabric, just forward of the crown.
    for part,y,z,base in [(shell,-.14,-.209,-.294),(pocket,-.205,-.344,-.375)]:
        mesh = part.data
        tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
        arch = [tree.ray_cast((0,y,z),(cos(i*pi/24),0,sin(i*pi/24)))[0] for i in range(25)]
        path = [(arch[0].x,y,base),*arch,(arch[-1].x,y,base)]
        pack.tube(path,.005,"rubber",8,False)
        pack.tube([(x,y-.004,z) for x,y,z in path],.002,"black_metal",8,False)
        for index in (7,9):
            x,_,z = arch[index]
            pack.box((.011,.016,.013),(x,y,z),"steel",.002)
            pack.box((.008,.005,.034),(x,y-.009,z-.016),"black_metal",.002)
    return [case.finish(), pack.finish()]
