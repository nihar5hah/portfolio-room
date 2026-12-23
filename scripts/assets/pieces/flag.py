"""The flag: heavy twill with a stitched pocket over the brass pole.

The site prints the crest on it: its `grain` map runs 0..2.255 by 0..1.409 m.
"""

import math

W, H = 2.255, 1.409


def build(kit):
    a = kit.Asset("FC Barcelona flag")
    # Extra samples at the turned hems and along the 30 mm rod pocket.
    edges = [0, .002, .010, .012]
    xs = edges + [.012 + (W-.024)*i/76 for i in range(1,76)] + [W-x for x in reversed(edges)]
    zs = edges + [.012 + (H-.042)*i/20 for i in range(1,21)]
    # Starting at the stitch underneath, pass in front of the rod and over its crown.
    sleeve = [(-.008,-.036),(-.006,-.034),(-.004,-.036)]
    for i in range(16):
        angle = -math.pi/3 + i*math.pi/9
        sleeve.append((.012+.011*math.sin(angle), -.030-.011*math.cos(angle)))
    sleeve.append((-.008,-.035))
    rows = len(zs)+len(sleeve)-1
    cols = len(xs)-1

    def hang(u,v):
        x = xs[round(u*cols)]
        j = round(v*rows)
        side = min(x,W-x)
        if j >= len(zs):
            z,y = sleeve[j-len(zs)]
            y -= .0006*math.sin(93*x)*max(0,1-z/.01)
        else:
            down = 1-zs[j]/H
            z = zs[j]-H + down*(.004*math.sin(6*x) + .003*math.sin(11*x))
            y = -.035
            for k, at in enumerate((.03,.26,.58,.84,1.23,1.46,1.80,2.11)):
                center = at + down*.067*math.sin(4*k+1) + .019*math.sin(5*down+k)
                width = .044+.048*down+.012*math.sin(2*k)
                depth = .021+.013*math.cos(3.8*k)
                y -= depth*min(1,down*8)*math.exp(-((x-center)/width)**2)
            y += .007*math.sin(13*x-4*down)*down
            y -= .009*down*math.exp(-((x-1.9+down)/.13)**2)
            if .001 < zs[j] < .011:
                y -= .0018
        if .001 < side < .011 and j < len(zs):
            y -= .0016
        return x-W/2,y,z

    cloth = a.sheet(hang,cols,rows,"flag",(W,H))
    # Match the print to the flat pattern, independent of depth and grid spacing.
    mesh = cloth.data
    for loop in mesh.loops:
        j,i = divmod(loop.vertex_index,cols+1)
        if j<len(zs):
            height = zs[j]
        else:
            # Fold the print back over the pole with the cloth.
            height = H-.003*abs(j-len(zs)-10)
        mesh.uv_layers["grain"].data[loop.index].uv = (xs[i],height)
    a.finish()
    p = kit.Asset("Flag pole")
    p.cylinder(0.009, 2.33, (0, -0.03, 0.012), "brass", 0.001, "x", 24)
    for x in (-1, 1):
        p.lathe([(0, 0), (0.009, 0), (0.013, 0.004), (0.015, 0.013), (0.011, 0.022), (0, 0.025)], (x * 1.165, -0.03, 0.012), "brass", 24, (0, x * math.pi / 2, 0))
        p.cylinder(0.02, 0.006, (x * 1.145, 0.021, 0.012), "brass", 0.0015, "y", 28)
        p.cylinder(0.006, 0.05, (x * 1.145, -0.003, 0.012), "brass", 0.001, "y", 16)
    p.finish()
    # The picture light over it, on two arms from the wall.
    l = kit.Asset("Picture light")
    l.box((1.27, 0.052, 0.006), (0, -0.21, 0.011), "brass", 0.002, rot=(0.12, 0, 0))
    l.box((1.27, 0.006, 0.034), (0, -0.236, -0.003), "brass", 0.002, rot=(0.12, 0, 0))
    l.box((1.27, 0.005, 0.02), (0, -0.184, 0.0), "brass", 0.0015, rot=(0.12, 0, 0))
    for x in (-1, 1):
        l.box((0.006, 0.055, 0.034), (x * 0.634, -0.211, -0.002), "brass", 0.0015, rot=(0.12, 0, 0))
        l.cylinder(0.024, 0.008, (x * 0.42, -0.004, 0), "brass", 0.002, "y", 28)
        l.tube([(x * 0.42, -0.006, 0), (x * 0.42, -0.09, 0.05), (x * 0.42, -0.17, 0.045), (x * 0.42, -0.205, 0.014)], 0.0055, "brass", 10)
    l.finish()
    g = kit.Asset("Desk flag accent light")
    g.box((1.255, 0.036, 0.003), (0, -0.209, 0.0045), "bulb", 0.0005, rot=(0.12, 0, 0))
    g.finish()
    return [a, p, l, g]
