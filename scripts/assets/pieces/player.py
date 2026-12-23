"""Listening cabinet, turntable and record bin. Vinyl is added by the site."""
from math import cos, sin

import bmesh

from pieces.books import CLOTH, PAGE, spot

#: Spines are thin: the magazines' print does for a title, the rest are plain.
PRINTED = PAGE["magazines"]
PLAIN = ["black", "black", "brown", "maroon", "umber", "ochre", "tan", "cream", "slate", "mist", "grey", "white", "indigo", "rust"]


def sleeve(asset, size, at, rot=(0, 0, 0), cover=None):
    """A record in its sleeve: `size` is thick, deep, high; its back edge faces -Y."""
    rng = asset.random
    printed = PRINTED[rng.randrange(len(PRINTED))] if rng.random() < 0.45 else None
    cloth = CLOTH.get(cover or rng.choice(PLAIN), CLOTH["cream"])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    layer = bm.loops.layers.uv.new("grain")
    bm.normal_update()
    for face in bm.faces:
        n = max(range(3), key=lambda k: abs(face.normal[k]))
        for loop in face.loops:
            x, y, z = (k + 0.5 for k in loop.vert.co)
            if printed and n == 1 and not cover:
                loop[layer].uv = spot(printed["spine"], 0.15 + 0.7 * x, 0.02 + 0.96 * z)
            else:
                a, b = (y, z) if n == 0 else (x, z) if n == 1 else (x, y)
                loop[layer].uv = (cloth[0] + cloth[2] * (0.1 + 0.8 * a), cloth[1] + cloth[2] * (0.1 + 0.8 * b))
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    part = asset.add(bm, "books", at, rot, None, 30)
    mesh = part.data
    for a, b in zip(mesh.uv_layers["grain"].data, mesh.uv_layers["light"].data):
        a.uv = b.uv
    for polygon in mesh.polygons:
        n = polygon.index
        w = [k for k in range(3) if k != max(range(3), key=lambda k: abs(polygon.normal[k]))]
        for i in polygon.loop_indices:
            c = mesh.vertices[mesh.loops[i].vertex_index].co
            mesh.uv_layers["light"].data[i].uv = (c[w[0]] + n * 2, c[w[1]])
    part["boxed"] = True
    return part


def build(kit):
    cabinet = kit.Asset("Display cabinet")
    w, d, h, foot, t = 1.7, 0.53, 0.8, 0.075, 0.024
    cabinet.box((w - 0.12, d - 0.09, foot + 0.001), (0, 0.02, (foot + 0.001) / 2), "matte_black", 0.002)
    # Top and bottom run through; the sides stand between them.
    cabinet.planks(cabinet.box((w, d, t), (0, 0, h - t / 2), "walnut_oiled", 0.003, 3, edge=0.006), 3)
    cabinet.box((w, d, t), (0, 0, foot + t / 2), "walnut", 0.003, edge=0.005)
    low, high = foot + t, h - t
    inner, mid = high - low, (high + low) / 2
    for x in (-1, 1):
        cabinet.box((t, d - 0.004, inner + 0.01), (x * (w / 2 - t / 2 - 0.0015), 0, mid), "walnut", 0.002, grain="z", edge=0.004)
    cabinet.box((t, d - 0.055, inner + 0.01), (0, 0.024, mid), "walnut", 0.002, grain="z", edge=0.004)
    cabinet.box((w - 2 * t, 0.01, inner), (0, d / 2 - 0.014, mid), "walnut_dark", 0)
    x0, x1 = -w / 2 + t + 0.0015, -t / 2
    cabinet.box((x1 - x0 + 0.01, d - 0.07, 0.02), ((x0 + x1) / 2, 0.02, mid), "walnut", 0.002, edge=0.004)
    # Two doors slide past each other on a routed track; the front one is
    # pushed half open, over the records.
    doorw = (w - 2 * t - 0.003) / 2 + 0.012
    for x, y in ((0.022, -d / 2 + 0.036), (w / 2 - t - 0.003 - doorw / 2, -d / 2 + 0.013)):
        if x < 0.1:
            x = w / 2 - t - 0.02 - doorw / 2 - 0.02
        cabinet.box((doorw, 0.018, inner - 0.005), (x, y, mid), "walnut", 0.002, grain="z", edge=0.003)
        # A round pull, turned and let into the face.
        px = x - doorw / 2 + 0.06
        cabinet.lathe([(0.0205, -0.001), (0.0205, 0.0012), (0.019, 0.0018), (0.017, 0.0012), (0.0165, 0.0004), (0, 0.0002)], (px, y - 0.009, mid + 0.02), "brass_dark", 28, (1.5708, 0, 0))
    for z in (low + 0.0012, high - 0.0012):
        cabinet.box((w - 2 * t - 0.004, 0.044, 0.0024), (0, -d / 2 + 0.027, z), "black_metal", 0)
    # Two rows of records, pushed in by hand: some lean, one is half out.
    rng = cabinet.random
    shelf = mid + 0.01
    for z, end, out in ((low, x1 - 0.10, 23), (shelf, x1 - 0.02, None)):
        x, k = x0 + 0.004, 0
        while x < end:
            thick = rng.choice((0.0034, 0.0036, 0.004, 0.0065))
            back = rng.uniform(-0.004, 0.006) + (0.012 if rng.random() < 0.08 else 0)
            y = -d / 2 + 0.215 + back - (0.09 if k == out else 0)
            sleeve(cabinet, (thick, 0.314, 0.313), (x + thick / 2, y, z + 0.1566), cover="terracotta" if k == out else None)
            x += thick + rng.uniform(0.0002, 0.0009)
            k += 1
        # The last few have slid down against the rest.
        if out:
            for n in range(3):
                lean = 0.2 + 0.035 * n
                x += (0.313 * sin(lean) if n == 0 else 0.0095)
                sleeve(cabinet, (0.004, 0.314, 0.313), (x - 0.1566 * sin(lean) + 0.002, -d / 2 + 0.217 + 0.004 * n, z + 0.1566 * cos(lean) + 0.0004), (0, -lean, 0))

    deck = kit.Asset("Record player deck")
    for x in (-.185,.185):
        for y in (-.144,.144):
            deck.cylinder(.024,.018,(x,y,.009),"rubber",steps=24)
            deck.cylinder(.023,.005,(x,y,.0205),"steel",steps=24)
    deck.box((.458,.373,.042),(0,0,.044),"walnut_oiled",.004,4,edge=.005)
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
    cw, cd = 0.366, 0.39
    crate.box((cw - 0.024, cd - 0.024, 0.012), (0, 0, 0.016), "walnut", 0.001)
    # Posts in the corners, boards nailed to them, a hand hole in each end.
    for x in (-1, 1):
        for y in (-1, 1):
            crate.box((0.018, 0.018, 0.236), (x * (cw / 2 - 0.021), y * (cd / 2 - 0.021), 0.118), "walnut_dark", 0.0015, grain="z")
    for z, tall in ((0.041, 0.07), (0.119, 0.07), (0.202, 0.076)):
        for y in (-1, 1):
            crate.box((cw, 0.012, tall), (0, y * (cd / 2 - 0.006), z), "walnut_oiled", 0.002, edge=0.0025)
            for x in (-1, 1):
                for up in (-0.018, 0.018):
                    crate.cylinder(0.0028, 0.0012, (x * (cw / 2 - 0.021), y * (cd / 2 + 0.0002), z + up), "brass_dark", 0.0003, "y", 8)
        for x in (-1, 1):
            crate.box((0.012, cd - 0.0235, tall), (x * (cw / 2 - 0.006), 0, z), "walnut_oiled", 0.002, grain="y", edge=0.002)
    y, k = -cd / 2 + 0.02, 0
    while y < cd / 2 - 0.085:
        thick = crate.random.choice((0.0035, 0.004, 0.0062))
        lean = 0.05 + 0.0021 * k
        high = 0.3135
        sleeve(crate, (thick, 0.314, high), (crate.random.uniform(-0.006, 0.006), y + high * sin(lean) / 2, 0.0222 + high * cos(lean) / 2 + 0.0035 * sin(lean)), (0, lean, 1.5708))
        y += thick / cos(lean) + crate.random.uniform(0.0003, 0.0016)
        k += 1
    print("records in the crate:", k)
    return [cabinet.finish(), deck.finish(), crate.finish()]
