"""Wine polycarbonate spinner lying on its back, a lidded cane basket, and a
daypack hung by its webbing loop."""
from bisect import bisect_left
from math import cos, sin, pi, exp, hypot, tau

import bmesh
from mathutils import Matrix
from mathutils.bvhtree import BVHTree


def suitcase(kit):
    """Built standing, as a case is, then laid flat with its handle to the front."""
    case = kit.Asset("Travel suitcase")
    wine = "polycarbonate_wine"
    w, h, deep, mid = .4, .57, .105, .345
    # Both halves are one moulding, with the seam let in round it.
    case.box((w,2*deep+.007,h),(0,0,mid),wine,.042,5,edge=.042)

    def seam(u, v):
        out, y = ((-.002,-.006),(.0016,-.0045),(.0016,-.0014),(-.0006,0),(.0016,.0014),(.0016,.0045),(-.002,.006))[round(v*6)]
        corner, k = divmod(round(u*28),7)
        turn = (corner+k/6)*pi/2 if k<6 else (corner+1)*pi/2
        r = .042
        cx, cz = ((1,1),(-1,1),(-1,-1),(1,-1))[corner%4]
        return cx*(w/2-r)+(r+out)*cos(turn), y, mid+cz*(h/2-r)+(r+out)*sin(turn)
    band = case.sheet(seam,28,6,"rubber",(1.8,.02),wrap=True)
    band.data.flip_normals()
    for side in (-1,1):
        # Ribs pressed out of the shell, running down it.
        for i in range(-4,5):
            case.box((.022,.014,.455),(i*.036,side*(.0035+deep-.0035),mid),wine,.0068,2,grain="z",edge=.0068)
        for end in (-1,1):
            x,y = side*.15,end*.075
            # Foot of the case: a housing let into the shell, fork and twin wheels.
            case.cylinder(.03,.02,(x,y,.056),"plastic_black",.004,steps=20)
            case.box((.012,.034,.036),(x,y,.036),"plastic_black",.004)
            for wheel in (-1,1):
                case.cylinder(.024,.012,(x+wheel*.0125,y,.024),"rubber",.003,"x",20)
                case.cylinder(.013,.002,(x+wheel*.019,y,.024),"steel",.0006,"x",16)
    # Telescopic handle, down in its well; carrying handles on top and side.
    top = mid+h/2
    case.box((.21,.034,.006),(0,.055,top),"plastic_black",.002)
    case.box((.15,.024,.014),(0,.055,top+.008),"rubber",.005,2)
    case.tube([(-.07,-.03,top-.004),(-.055,-.03,top+.022),(.055,-.03,top+.022),(.07,-.03,top-.004)],.008,"rubber",10)
    case.tube([(-w/2+.004,0,mid-.085),(-w/2-.022,0,mid-.06),(-w/2-.022,0,mid+.06),(-w/2+.004,0,mid+.085)],.008,"rubber",10)
    for z in (-.085,.085):
        case.box((.01,.03,.034),(-w/2-.001,0,mid+z),"plastic_black",.003,grain="z")
    # A combination lock across the seam.
    case.box((.012,.036,.09),(w/2+.003,0,mid+.1),"plastic_black",.004,grain="z")
    for z in (.085,.1,.115):
        case.cylinder(.007,.011,(w/2+.006,0,mid+z),"steel",.001,"y",14)
    case.cylinder(.006,.002,(w/2+.0095,0,mid+.132),"brass",.0005,"x",12)
    # Down on its back: up becomes along, the seam lies level.
    lay = Matrix(((0,0,1),(1,0,0),(0,1,0))).to_4x4()
    for part in case.parts:
        part.data.transform(lay)
    low = min(v.co.z for p in case.parts for v in p.data.vertices)
    xs = [v.co.x for p in case.parts for v in p.data.vertices]
    move = Matrix.Translation((-(min(xs)+max(xs))/2,0,-low))
    for part in case.parts:
        part.data.transform(move)
    return case.finish()


def basket(kit):
    """A woven basket with a lid: the weave is in the cloth of the material, the
    rims are bent cane."""
    a = kit.Asset("Cane basket")
    w, d, h, around = .37, .27, .22, 72
    e = .42

    def edge(t):
        c, q = cos(t), sin(t)
        return abs(c)**e*(1 if c > 0 else -1)*(w/2-.007), abs(q)**e*(1 if q > 0 else -1)*(d/2-.007)

    # Even steps round the brim, not round the clock.
    fine = [edge(tau*i/2000) for i in range(2001)]
    reach = [0]
    for p, q in zip(fine, fine[1:]):
        reach.append(reach[-1]+hypot(q[0]-p[0], q[1]-p[1]))

    def plan(t, k, out=0):
        """A soft rectangle, a little wider at the brim; `t` 0..tau along it."""
        x, y = fine[min(2000, bisect_left(reach, (t/tau % 1)*reach[-1]))]
        s = .93+.07*k
        long = hypot(x, y)*s
        return x*s*(1+out/long), y*s*(1+out/long)

    def weave(low, high, rows, swell):
        def shape(u, v):
            # Pulled by hand: never quite straight, and fuller at the middle.
            out = .003*sin(pi*v)+.0011*sin(u*tau*5+v*4)*sin(u*tau*3+1)
            return *plan(u*tau+.0001, swell(v), out), low+(high-low)*v
        a.sheet(shape, around, rows, "jute", (reach[-1], high-low), wrap=True)

    def ring(k, z, r):
        a.tube([(*plan(i*tau/around, k), z) for i in range(around+1)], r, "oak", 8, False)

    weave(.008, h-.05, 6, lambda v: v)
    ring(0, .006, .006)
    ring(1, h-.05, .0055)
    # The lid sits over the brim: a short woven side, a rolled edge, a crown.
    weave(h-.044, h-.012, 2, lambda v: 1.035-.017*v)
    ring(1.035, h-.0445, .0045)
    ring(1.02, h-.011, .0055)

    def top(u, v):
        k = 1-v
        x, y = plan(u*tau+.0001, 1)
        return x*k, y*k, h-.0105+.0085*(1-k*k)
    a.sawn(a.sheet(top, around, 8, "jute", (1, 1), wrap=True))
    # A leather tab closes it, with a peg of oak.
    y = -(d/2-.007)*1.0
    a.box((.026,.003,.075),(0,y-.0065,h-.052),"leather_tan",.0012,grain="z")["whole"] = True
    a.cylinder(.004,.036,(0,y-.0115,h-.075),"oak",.001,"x",12)
    for x in (-1,1):
        # Handles of twisted cane at both ends.
        a.tube([(x*(w/2-.004),-.045,h-.085),(x*(w/2+.007),-.03,h-.068),(x*(w/2+.007),.03,h-.068),(x*(w/2-.004),.045,h-.085)],.0045,"oak",8)
    return a.finish()


def build(kit):
    pack = kit.Asset("Backpack")
    shell = pack.box((.304,.175,.409),(0,-.089,-.2555),"nylon_black",.077,8)
    pocket = pack.box((.247,.061,.157),(0,-.188,-.345),"nylon_taupe",.029,5)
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
        pack.box((.04,.112,.012),(x*.14,-.085,-.28),"nylon_taupe",.005)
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
    return [suitcase(kit), basket(kit), pack.finish()]
