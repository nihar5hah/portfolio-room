"""The neighbourhood outside the window: a street in Bengaluru seen from a tenth
floor, looking west, traced as a half panorama in separate lights.

    blender -b --factory-startup -P scripts/view/city.py -- <trees> <out> <width> <samples> [pass ...]

<trees> holds these from Poly Haven (CC0), each as <name>/<name>.gltf with its
1k textures: jacaranda_tree, island_tree_01, _02 and _03, shrub_02, shrub_04.
Passes: ambient (with distance), morning, afternoon, night. pack.py turns them
into the pictures the site loads. Everything but the trees is modelled here.

Metres; x is north (right, seen from inside), y is west (ahead), z is up. The
eye is at the origin's 31 m; our own building stands behind it.
"""

import math
import os
import random
import sys

import bpy
import numpy as np
import OpenImageIO as oiio
from mathutils import Matrix, Vector

SRC, OUT, WIDTH, SAMPLES, *PASSES = sys.argv[sys.argv.index("--") + 1 :]
WIDTH, SAMPLES = int(WIDTH), int(SAMPLES)
PASSES = PASSES or ["ambient", "morning", "afternoon", "night"]
EYE = 31.0
LOW, HIGH = -86, 14  # degrees; no roof may pass 12
rng = random.Random(11)
TAU = math.tau

for thing in list(bpy.data.objects):
    bpy.data.objects.remove(thing)
S = bpy.context.scene
S.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type != "CPU"
S.cycles.device = "GPU"
S.cycles.samples = SAMPLES
S.cycles.use_denoising = True
S.cycles.max_bounces = 5
S.cycles.transparent_max_bounces = 16


# --- materials -------------------------------------------------------------
class Nodes:
    """A Principled material and a short way to wire things into it."""

    def __init__(self, name, color=(0.5, 0.5, 0.5), rough=0.85, metal=0.0):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.b = self.t.nodes["Principled BSDF"]
        self.b.inputs["Base Color"].default_value = (*color, 1)
        self.b.inputs["Roughness"].default_value = rough
        self.b.inputs["Metallic"].default_value = metal

    def link(self, a, b):
        self.t.links.new(a, b)

    def set(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.link(v, socket)
        elif isinstance(v, tuple) and socket.type == "RGBA":
            socket.default_value = (*v, 1)
        else:
            socket.default_value = v

    def math(self, op, *v):
        n = self.t.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, x in enumerate(v):
            self.set(n.inputs[i], x)
        return n.outputs[0]

    def mix(self, k, a, b):
        n = self.t.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        self.set(n.inputs[0], k)
        self.set(n.inputs[6], a)
        self.set(n.inputs[7], b)
        return n.outputs[2]

    def scale(self, color, k):
        n = self.t.nodes.new("ShaderNodeVectorMath")
        n.operation = "SCALE"
        self.set(n.inputs[0], color)
        self.set(n.inputs["Scale"], k)
        return n.outputs[0]

    def attr(self, name):
        n = self.t.nodes.new("ShaderNodeAttribute")
        n.attribute_name = name
        return n.outputs["Color"]

    def split(self, v):
        n = self.t.nodes.new("ShaderNodeSeparateXYZ")
        self.link(v, n.inputs[0])
        return n.outputs

    def noise(self, size, detail=4, stretch=(1, 1, 1), lo=0.35, hi=0.65):
        """Noise over the world, `size` metres to a blotch, spread to 0..1."""
        t = self.t.nodes
        g, m, n, r = (
            t.new("ShaderNodeNewGeometry"),
            t.new("ShaderNodeVectorMath"),
            t.new("ShaderNodeTexNoise"),
            t.new("ShaderNodeMapRange"),
        )
        m.operation = "MULTIPLY"
        m.inputs[1].default_value = stretch
        n.inputs["Scale"].default_value = 1 / size
        n.inputs["Detail"].default_value = detail
        r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = lo, hi
        self.link(g.outputs["Position"], m.inputs[0])
        self.link(m.outputs[0], n.inputs["Vector"])
        self.link(n.outputs[0], r.inputs[0])
        return r.outputs[0]


def wall():
    """Limewash that has seen some monsoons: streaks, grey under the parapets."""
    n = Nodes("wall")
    tint = n.attr("tint")
    streak = n.noise(1.1, 5, (1, 1, 0.12), 0.45, 0.75)
    blotch = n.noise(5, 5)
    c = n.scale(tint, n.math("ADD", 0.82, n.math("MULTIPLY", blotch, 0.2)))
    n.link(n.mix(n.math("MULTIPLY", streak, 0.38), c, (0.16, 0.145, 0.125)), n.b.inputs["Base Color"])
    return n.m


def roof():
    n = Nodes("roof", rough=0.95)
    tint = n.attr("tint")
    c = n.scale(tint, n.math("ADD", 0.7, n.math("MULTIPLY", n.noise(3, 6), 0.35)))
    n.link(n.mix(n.math("MULTIPLY", n.noise(1.3, 6, lo=0.5, hi=0.72), 0.6), c, (0.075, 0.07, 0.06)), n.b.inputs["Base Color"])
    return n.m


def plain():
    n = Nodes("plain", rough=0.7)
    n.link(n.attr("tint"), n.b.inputs["Base Color"])
    return n.m


lamp_scales = []  # turned up for the night pass only


def night_only(n, color, strength=1.0):
    n.link(color, n.b.inputs["Emission Color"])
    n.b.inputs["Emission Strength"].default_value = 0
    lamp_scales.append((n.b.inputs["Emission Strength"], strength))


def glass():
    """A pane: cloth or a dim room behind it, the sky on it. Lit, a curtained
    window glows evenly through its folds; an open one shows a bright ceiling
    and a darker room. `lit` is its lamp, `seed` who lives there."""
    n = Nodes("glass", rough=0.09)
    uv = n.t.nodes.new("ShaderNodeUVMap")
    u, v, _ = n.split(uv.outputs[0])
    who, how, hue = n.split(n.attr("seed"))
    side = n.math("ABSOLUTE", n.math("SUBTRACT", u, 0.5))
    # Two curtains, drawn to anywhere; a third of the windows have none open.
    gap = n.math("MULTIPLY", n.math("SUBTRACT", how, 0.42), 0.8)
    cloth = n.math("GREATER_THAN", side, gap)
    cloth = n.math("MULTIPLY", cloth, n.math("LESS_THAN", who, 0.78))
    fold = n.math("SINE", n.math("ADD", n.math("MULTIPLY", u, 74), n.math("MULTIPLY", who, 40)))
    fold = n.math("ADD", 0.8, n.math("MULTIPLY", fold, 0.2))
    colour = n.mix(hue, (0.42, 0.38, 0.31), (0.30, 0.17, 0.12))
    room = n.scale(n.mix(v, (0.012, 0.012, 0.013), (0.035, 0.034, 0.034)), 1.0)
    n.link(n.mix(cloth, room, n.scale(colour, n.math("MULTIPLY", fold, 0.55))), n.b.inputs["Base Color"])
    lit = n.attr("lit")
    behind = n.math("ADD", 0.28, n.math("MULTIPLY", n.math("POWER", v, 2.2), 1.1))
    glow = n.mix(cloth, n.scale(lit, behind), n.scale(n.mix(0.45, lit, n.scale(colour, 1.6)), n.math("MULTIPLY", fold, 0.42)))
    night_only(n, glow, 1.0)
    return n.m


def sign():
    """A lit signboard: bands and blocks where the words would be."""
    n = Nodes("sign", rough=0.4)
    uv = n.t.nodes.new("ShaderNodeUVMap")
    u, v, _ = n.split(uv.outputs[0])
    who, how, _ = n.split(n.attr("seed"))
    mark = n.math("SINE", n.math("ADD", n.math("MULTIPLY", u, n.math("ADD", 17, n.math("MULTIPLY", how, 14))), n.math("MULTIPLY", who, 60)))
    mark = n.math("GREATER_THAN", mark, 0.1)
    band = n.math("LESS_THAN", n.math("ABSOLUTE", n.math("SUBTRACT", v, 0.5)), 0.2)
    c = n.mix(n.math("MULTIPLY", mark, band), n.attr("tint"), (0.85, 0.83, 0.78))
    n.link(c, n.b.inputs["Base Color"])
    night_only(n, c, 1.5)
    return n.m


def bulb():
    n = Nodes("bulb", (0.7, 0.7, 0.7))
    night_only(n, n.attr("lit"), 14)
    return n.m


def asphalt():
    n = Nodes("road", rough=0.92)
    c = n.mix(n.noise(6, 8), (0.062, 0.06, 0.058), (0.105, 0.1, 0.094))
    c = n.mix(n.math("MULTIPLY", n.noise(1.7, 5, lo=0.56, hi=0.6), 0.5), c, (0.04, 0.04, 0.041))  # patches
    n.link(n.mix(n.math("MULTIPLY", n.noise(2.5, 9, lo=0.52, hi=0.75), 0.6), c, (0.17, 0.135, 0.1)), n.b.inputs["Base Color"])  # dust
    return n.m


def soil():
    """Red earth, dry leaves and scrub: what an empty plot looks like."""
    n = Nodes("soil", rough=1)
    c = n.mix(n.noise(2.2, 9), (0.15, 0.088, 0.052), (0.21, 0.15, 0.1))
    c = n.mix(n.noise(4, 9, lo=0.45, hi=0.58), c, (0.045, 0.055, 0.02))
    n.link(n.mix(n.math("MULTIPLY", n.noise(0.35, 9, lo=0.5, hi=0.62), 0.7), c, (0.06, 0.045, 0.028)), n.b.inputs["Base Color"])
    return n.m


def paving():
    n = Nodes("paving", rough=0.9)
    t = n.t.nodes
    g, w, brick = t.new("ShaderNodeNewGeometry"), t.new("ShaderNodeVectorMath"), t.new("ShaderNodeTexBrick")
    w.operation = "SCALE"
    w.inputs["Scale"].default_value = 1.0
    n.link(g.outputs["Position"], w.inputs[0])
    n.link(w.outputs[0], brick.inputs["Vector"])
    brick.inputs["Scale"].default_value = 1.6
    brick.inputs["Color1"].default_value = (0.27, 0.23, 0.19, 1)
    brick.inputs["Color2"].default_value = (0.2, 0.175, 0.15, 1)
    brick.inputs["Mortar"].default_value = (0.08, 0.07, 0.055, 1)
    n.link(n.mix(n.math("MULTIPLY", n.noise(1.5, 8, lo=0.45, hi=0.7), 0.65), brick.outputs[0], (0.07, 0.06, 0.04)), n.b.inputs["Base Color"])
    return n.m


def paint():
    """A vehicle takes its colour from the object."""
    n = Nodes("paint", rough=0.28)
    info = n.t.nodes.new("ShaderNodeObjectInfo")
    n.link(info.outputs["Color"], n.b.inputs["Base Color"])
    n.b.inputs["Coat Weight"].default_value = 0.5
    return n.m


WALL, ROOF, PLAIN, GLASS, SIGN, BULB = wall(), roof(), plain(), glass(), sign(), bulb()
METAL = Nodes("metal", (0.05, 0.05, 0.052), 0.5).m
TANK = Nodes("tank", (0.016, 0.016, 0.018), 0.45).m
PANEL = Nodes("panel", (0.012, 0.02, 0.05), 0.12).m
MATS = [WALL, ROOF, PLAIN, GLASS, METAL, TANK, SIGN, BULB, PANEL]
W, R, P, G, M, T, SG, B, SP = range(9)
ROAD, SOIL, PAVING, PAINT = asphalt(), soil(), paving(), paint()
PALE = (0.56, 0.54, 0.5)

# --- quads -------------------------------------------------------------------
# Everything built is quads: four corners, a material, a tint (None: the tint
# of whatever it is part of).


def box(x0, x1, y0, y1, z0, z1, m, tint=None, faces=6):
    p = lambda i, j, k: ((x0, x1)[i], (y0, y1)[j], (z0, z1)[k])
    f = [
        [p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)],
        [p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1)],
        [p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)],
        [p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)],
        [p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1)],
        [p(0, 1, 0), p(1, 1, 0), p(1, 0, 0), p(0, 0, 0)],
    ]
    return [(q, m, tint) for q in f[:faces]]


def sheet(a, b, c, d, m, tint=None):
    return [([a, b, c, d], m, tint)]


def ring(x, y, z0, z1, r0, r1, m, tint=None, n=12, cap=True):
    c = [(math.cos(i * TAU / n), math.sin(i * TAU / n)) for i in range(n + 1)]
    f = []
    for (a, b), (d, e) in zip(c, c[1:]):
        f += sheet((x + a * r0, y + b * r0, z0), (x + d * r0, y + e * r0, z0), (x + d * r1, y + e * r1, z1), (x + a * r1, y + b * r1, z1), m, tint)
        if cap:
            f += sheet((x + a * r1, y + b * r1, z1), (x + d * r1, y + e * r1, z1), (x, y, z1 + r1 * 0.25), (x, y, z1 + r1 * 0.25), m, tint)
    return f


CLOTHES = [(0.6, 0.58, 0.54), (0.55, 0.54, 0.52), (0.3, 0.07, 0.06), (0.07, 0.11, 0.22), (0.42, 0.26, 0.08), (0.1, 0.2, 0.17), (0.36, 0.2, 0.24), (0.3, 0.37, 0.44), (0.07, 0.07, 0.085), (0.44, 0.4, 0.32)]


def washing(x0, x1, y, z, g):
    """A line of clothes along x."""
    f = box(x0, x1, y - 0.008, y + 0.008, z - 0.008, z + 0.008, M, faces=4)
    x = x0 + 0.1
    while x < x1 - 0.4:
        w = g.uniform(0.3, 0.95)
        drop = g.uniform(0.5, 1.15)
        if g.random() < 0.8:
            sway = g.uniform(-0.12, 0.12)
            e = min(x + w, x1)
            f += sheet((x, y + sway, z - drop), (e, y + sway * 0.6, z - drop * g.uniform(0.92, 1)), (e, y, z), (x, y, z), P, g.choice(CLOTHES))
        x += w + g.uniform(0.03, 0.2)
    return f


BAY, STOREY = 3.1, 3.05


# --- one bay of a front: x across, y out(-) and in(+), z up -------------------
def window(x0, x1, z0, z1, chajja=True, bars=False, cooler=False, flat=False):
    w, h, d = BAY, STOREY, 0.2
    q = lambda a, b, c, e: sheet((a, 0, c), (b, 0, c), (b, 0, e), (a, 0, e), W)
    f = q(0, x0, 0, h) + q(x1, w, 0, h) + q(x0, x1, 0, z0) + q(x0, x1, z1, h)
    f += sheet((x0, 0, z0), (x1, 0, z0), (x1, d, z0), (x0, d, z0), P, PALE)
    f += sheet((x0, d, z1), (x1, d, z1), (x1, 0, z1), (x0, 0, z1), W)
    f += sheet((x0, 0, z0), (x0, d, z0), (x0, d, z1), (x0, 0, z1), W)
    f += sheet((x1, d, z0), (x1, 0, z0), (x1, 0, z1), (x1, d, z1), W)
    f += sheet((x0, d, z0), (x1, d, z0), (x1, d, z1), (x0, d, z1), G)
    if chajja:
        f += box(x0 - 0.18, x1 + 0.18, -0.55, 0, z1 + 0.1, z1 + 0.18, P, PALE)
    if flat:
        return f
    n = max(2, round((x1 - x0) / 0.7))
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        f += box(max(x0, x - 0.03), min(x1, x + 0.03), d - 0.05, d - 0.005, z0, z1, P, (0.5, 0.48, 0.44), 4)
    f += box(x0, x1, d - 0.05, d - 0.005, z1 - 0.42, z1 - 0.37, P, (0.5, 0.48, 0.44), 4)
    if bars:
        for i in range(1, 8):
            z = z0 + (z1 - z0) * i / 8
            f += box(x0, x1, 0.02, 0.035, z - 0.008, z + 0.008, M, faces=4)
    if cooler:
        x = x0 + 0.1
        f += box(x, x + 0.82, -0.36, -0.04, z0 - 0.78, z0 - 0.2, P, (0.62, 0.62, 0.6), 5)
        f += box(x + 0.1, x + 0.56, -0.368, -0.36, z0 - 0.72, z0 - 0.27, M, faces=1)
    return f


def balcony(rail, extra, g):
    w, h, d = BAY, STOREY, 1.3
    f = sheet((0, d, 0), (w, d, 0), (w, d, h), (0, d, h), W) + sheet((0, 0, 0.01), (w, 0, 0.01), (w, d, 0.01), (0, d, 0.01), P, (0.36, 0.32, 0.28))
    f += sheet((0, 0, 0), (0, d, 0), (0, d, h), (0, 0, h), W) + sheet((w, d, 0), (w, 0, 0), (w, 0, h), (w, d, h), W)
    f += sheet((0, d, h), (w, d, h), (w, 0, h), (0, 0, h), P, PALE)
    f += sheet((0.35, d - 0.03, 0.05), (1.15, d - 0.03, 0.05), (1.15, d - 0.03, 2.15), (0.35, d - 0.03, 2.15), P, (0.13, 0.07, 0.035))
    f += sheet((1.35, d - 0.03, 0.75), (w - 0.35, d - 0.03, 0.75), (w - 0.35, d - 0.03, 2.15), (1.35, d - 0.03, 2.15), G)
    f += box(-0.02, w + 0.02, -0.3, 0, -0.14, 0.05, P, PALE)
    if rail:
        f += box(0, w, -0.27, -0.21, 0.98, 1.03, M)
        for i in range(15):
            f += box(w * i / 14 - 0.011, w * i / 14 + 0.011, -0.25, -0.23, 0.05, 1, M, faces=3)
    else:
        f += box(0, w, -0.29, -0.17, 0, 0.92, W) + box(-0.02, w + 0.02, -0.32, -0.14, 0.92, 0.99, P, PALE)
    if extra == "washing":
        f += washing(0.1, w - 0.1, -0.02, 1.98, g)
    if extra == "pots":
        for i in range(g.randint(2, 5)):
            x = g.uniform(0.2, w - 0.2)
            f += ring(x, 0.1, 0.02, 0.3, 0.1, 0.15, P, (0.3, 0.12, 0.06), 6)
            for _ in range(9):
                a, s = g.uniform(0, TAU), g.uniform(0.15, 0.4)
                f += sheet((x, 0.1, 0.3), (x + 0.07, 0.12, 0.35), (x + s * math.cos(a), 0.1 + s * math.sin(a), 0.4 + s * 1.3), (x + s * math.cos(a) - 0.05, 0.1 + s * math.sin(a), 0.35 + s), P, (0.04, 0.09, 0.02))
    if extra == "grille":
        for i in range(11):
            f += box(w * i / 10 - 0.012, w * i / 10 + 0.012, -0.25, -0.225, 1, h, M, faces=3)
        for z in (1.5, 2.0, 2.5):
            f += box(0, w, -0.25, -0.225, z, z + 0.02, M, faces=4)
    return f


def shop(g, tint):
    w, h = BAY, STOREY
    f = sheet((0, 0, 2.35), (w, 0, 2.35), (w, 0, h), (0, 0, h), W) + box(0, 0.12, -0.02, 0.4, 0, 2.35, W) + box(w - 0.12, w, -0.02, 0.4, 0, 2.35, W)
    if g.random() < 0.55:
        f += sheet((0.12, 0.35, 0), (w - 0.12, 0.35, 0), (w - 0.12, 0.35, 2.35), (0.12, 0.35, 2.35), G)
    else:  # rolled down
        c = g.choice([(0.1, 0.16, 0.26), (0.3, 0.3, 0.3), (0.12, 0.22, 0.16), (0.3, 0.14, 0.06)])
        for i in range(12):
            f += sheet((0.12, 0.2, i * 0.195), (w - 0.12, 0.2, i * 0.195), (w - 0.12, 0.15, i * 0.195 + 0.19), (0.12, 0.15, i * 0.195 + 0.19), P, c)
    f += box(0.05, w - 0.05, -0.16, -0.02, 2.42, 3.0, SG, tint)
    if g.random() < 0.5:
        a, b = g.choice([((0.5, 0.48, 0.42), (0.08, 0.2, 0.4)), ((0.5, 0.48, 0.42), (0.42, 0.07, 0.04)), ((0.1, 0.25, 0.16), (0.08, 0.2, 0.13))])
        for i in range(8):
            f += sheet((w * i / 8, -1.3, 2.0), (w * (i + 1) / 8, -1.3, 2.0), (w * (i + 1) / 8, -0.02, 2.4), (w * i / 8, -0.02, 2.4), P, a if i % 2 else b)
    return f


NONE = (9.0, 9.0, 9.0)  # "the building's own tint"


def pack(f):
    return (
        np.array([q for q, _, _ in f], np.float32),
        np.array([m for _, m, _ in f], np.int32),
        np.array([t or NONE for _, _, t in f], np.float32),
    )


g0 = random.Random(3)
SIGNS = [(0.5, 0.05, 0.04), (0.04, 0.14, 0.42), (0.55, 0.36, 0.03), (0.03, 0.26, 0.14), (0.6, 0.58, 0.52), (0.4, 0.05, 0.22)]
KINDS = {
    "win": [pack(window(0.7, 2.4, 0.85, 2.2, bars=b, cooler=c)) for b, c in ((0, 0), (1, 0), (1, 0), (0, 1))],
    "small": [pack(window(1.1, 1.8, 1.35, 2.2))],
    "tall": [pack(window(0.55, 2.55, 0.4, 2.4, cooler=c)) for c in (0, 0, 1)],
    "bal": [pack(balcony(False, e, g0)) for e in ("", "washing", "", "pots", "", "washing")],
    "rail": [pack(balcony(True, e, g0)) for e in ("", "washing", "pots", "washing", "grille")],
    "blank": [pack(sheet((0, 0, 0), (BAY, 0, 0), (BAY, 0, STOREY), (0, 0, STOREY), W))],
    "strip": [pack(window(0.05, BAY - 0.05, 0.8, 2.6, False))],
    "shop": [pack(shop(g0, SIGNS[i % 6])) for i in range(12)],
    # Far off, where a pixel holds a third of a window.
    "win-": [pack(window(0.7, 2.4, 0.85, 2.2, flat=True))],
    "bal-": [pack(balcony(False, "", g0))],
    "strip-": [pack(window(0.05, BAY - 0.05, 0.8, 2.6, False, flat=True))],
}
TINTS = [
    (0.62, 0.57, 0.47), (0.66, 0.64, 0.59), (0.6, 0.47, 0.3), (0.55, 0.31, 0.2), (0.62, 0.52, 0.26),
    (0.4, 0.46, 0.47), (0.66, 0.55, 0.43), (0.33, 0.16, 0.12), (0.45, 0.5, 0.36), (0.68, 0.66, 0.62),
    (0.7, 0.68, 0.64), (0.55, 0.36, 0.34), (0.36, 0.45, 0.52), (0.68, 0.6, 0.45),
]  # fmt: skip
ROOFS = [(0.3, 0.27, 0.24), (0.36, 0.34, 0.31), (0.27, 0.13, 0.085), (0.5, 0.49, 0.46), (0.22, 0.2, 0.18), (0.33, 0.24, 0.18)]
WARM = [(1, 0.55, 0.22), (1, 0.66, 0.34), (1, 0.74, 0.46), (1, 0.6, 0.27)]
COOL = [(0.8, 0.92, 1), (0.92, 0.97, 1), (0.72, 0.86, 1)]
V, MI, TI, LI, SE = [], [], [], [], []


def emit(kind, tint, at=None, lit=None):
    """Quads into the city: `at` (n, 3) puts n copies, each with its lamp."""
    q, m, t = kind
    at = np.zeros((1, 3), np.float32) if at is None else np.asarray(at, np.float32)
    n = len(at)
    v = (q[None] + at[:, None, None, :]).reshape(-1, 4, 3)
    t = np.where(t[:, :1] > 5, np.array(tint, np.float32), t)
    lit = np.zeros((n, 3), np.float32) if lit is None else np.asarray(lit, np.float32)
    seed = np.array([[rng.random() for _ in range(3)] for _ in range(n)], np.float32)
    MI.append(np.tile(m, n))
    TI.append(np.tile(t, (n, 1)))
    LI.append(np.repeat(lit, len(m), 0))
    SE.append(np.repeat(seed, len(m), 0))
    V.append(v)
    return v


def place(start, x, y, turn, z=0.0):
    """Turn and move everything emitted since `start`."""
    c, s = math.cos(turn), math.sin(turn)
    r = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], np.float32)
    for i in range(start, len(V)):
        V[i] = (V[i].reshape(-1, 3) @ r.T + np.array([x, y, z], np.float32)).reshape(-1, 4, 3)


def lamp_of(office, share=0.36):
    """What one room shows at night: most of them nothing."""
    if office:
        if rng.random() > 0.22:
            return (0, 0, 0)
        c, k = rng.choice(COOL + WARM[2:3]), rng.choice((0.18, 0.3, 0.45))
    else:
        if rng.random() > share:
            return (0, 0, 0)
        c = rng.choice(WARM if rng.random() < 0.7 else COOL)
        k = rng.choice((0.12, 0.22, 0.35, 0.5, 0.8, 1.1))
        if rng.random() < 0.06:
            c, k = (0.35, 0.5, 1), 0.3  # a television
    k *= rng.uniform(0.7, 1.25)
    return (c[0] * k, c[1] * k, c[2] * k)


def building(cx, cy, nx, ny, floors, turn, kind="home", shops=False):
    d = math.hypot(cx, cy)
    near, office = d < 320, kind == "office"
    start = len(V)
    tint = (0.42, 0.44, 0.46) if office else rng.choice(TINTS)
    second = rng.choice(TINTS) if rng.random() < 0.5 else PALE
    w, dep, high = nx * BAY, ny * BAY, floors * STOREY
    pick = {
        "office": ["strip"],
        "tower": rng.choice([["win", "bal", "win"], ["bal", "win", "bal", "tall"], ["win", "win", "bal"]]),
        "home": rng.choice([["win", "bal"], ["win", "rail", "small"], ["bal", "win", "win"], ["rail", "tall"], ["win", "small", "bal"], ["tall", "rail", "win"]]),
    }[kind]
    x, y = w / 2, dep / 2
    ct, st = math.cos(turn), math.sin(turn)
    for side in range(4):
        n = (nx, ny)[side % 2]
        a = side * math.pi / 2
        half, off = (w, dep)[side % 2] / 2, (dep, w)[side % 2] / 2
        ca, sa = math.cos(a), math.sin(a)
        nrm = (sa * ct + ca * st, sa * st - ca * ct)  # the way this side faces
        first = len(V)
        mid = (cx + nrm[0] * off, cy + nrm[1] * off)
        if nrm[0] * -mid[0] + nrm[1] * -mid[1] < 0:  # nobody sees it
            q = KINDS["blank"][0]
            emit((q[0] * np.array([n, 1, floors], np.float32), q[1], q[2]), tint, [(-half, -off, 0)])
        else:
            cols = [rng.choice(pick) for _ in range(n)]
            # Homes keep to themselves: end bays are often blank wall.
            if kind == "home" and side % 2 and n > 2:
                cols[rng.randrange(n)] = "blank"
            # Offices are lit floor by floor, a few desks at a time.
            wing = [rng.random() < 0.5 for _ in range(floors)]
            groups = {}
            for k in range(floors):
                room = None
                for i, col in enumerate(cols):
                    if k == 0 and kind == "home":
                        col = "shop" if shops and side == 0 else rng.choice(["blank", "win", "small"])
                    if office:
                        if i % 3 == 0:
                            room = lamp_of(True) if wing[k] else (0, 0, 0)
                        lit = room
                    else:
                        lit = lamp_of(False, 0.24 if kind == "tower" else 0.36)
                    if col == "shop":
                        lit = tuple(0.9 * c for c in rng.choice(COOL + WARM[2:]))
                    name = col
                    if not near:
                        name = {"win": "win-", "tall": "win-", "small": "win-", "bal": "bal-", "rail": "bal-", "strip": "strip-"}.get(col, col)
                    groups.setdefault((name, rng.randrange(len(KINDS[name]))), []).append(((i * BAY - half, -off, k * STOREY), lit))
            for (name, i), some in groups.items():
                emit(KINDS[name][i], tint, [s[0] for s in some], [s[1] for s in some])
            if near and kind != "office":
                # A band at each slab, and pipes down the wall.
                for k in range(1, floors + 1) if rng.random() < 0.5 else []:
                    emit(pack(box(-half - 0.04, half + 0.04, -off - 0.06, -off, k * STOREY - 0.13, k * STOREY + 0.02, W, second, 4)), second)
                for i in range(1, n):
                    if rng.random() < 0.45:
                        X = i * BAY - half
                        emit(pack(box(X - 0.05, X + 0.05, -off - 0.12, -off - 0.02, 0, high, P, (0.42, 0.4, 0.37), 3)), tint)
        place(first, 0, 0, a)
    f = sheet((-x, -y, high), (x, -y, high), (x, y, high), (-x, y, high), R, rng.choice(ROOFS))
    t = 0.12
    for a0, a1, b0, b1 in ((-x - 0.08, x + 0.08, -y - 0.08, -y + t), (-x - 0.08, x + 0.08, y - t, y + 0.08), (-x - 0.08, -x + t, -y, y), (x - t, x + 0.08, -y, y)):
        f += box(a0, a1, b0, b1, high - 0.1, high + 1, W, second if rng.random() < 0.5 else None)
        f += box(a0 - 0.05, a1 + 0.05, b0 - 0.05, b1 + 0.05, high + 1, high + 1.07, P, PALE)
    f += terrace(x, y, high, d, office)
    emit(pack(f), tint)
    place(start, cx, cy, turn)


def dish(x, y, z):
    """A satellite dish on its post; they all look the same way."""
    f = box(x - 0.03, x + 0.03, y - 0.03, y + 0.03, z, z + 0.9, M, faces=4)
    c, face = Vector((x, y - 0.1, z + 1.05)), Vector((-0.35, -0.6, 0.72)).normalized()
    a = face.orthogonal().normalized()
    b = face.cross(a)
    rim = lambda i, r, k: tuple(c + (a * math.cos(i * TAU / 12) + b * math.sin(i * TAU / 12)) * r - face * k)
    for i in range(12):
        f += sheet(rim(i, 0.42, 0), rim(i + 1, 0.42, 0), rim(i + 1, 0.2, 0.09), rim(i, 0.2, 0.09), P, (0.55, 0.55, 0.53))
        f += sheet(rim(i, 0.2, 0.09), rim(i + 1, 0.2, 0.09), tuple(c - face * 0.12), tuple(c - face * 0.12), P, (0.5, 0.5, 0.48))
    tip = c + face * 0.38
    f += box(tip.x - 0.04, tip.x + 0.04, tip.y - 0.04, tip.y + 0.04, tip.z - 0.05, tip.z + 0.05, M)
    return f


def terrace(x, y, z, d, office):
    """What stands on a roof: the stair's head, tanks, dishes, washing."""
    f = []
    sx, sy = rng.choice((-1, 1)) * x * rng.uniform(0.15, 0.5), y * rng.uniform(-0.1, 0.55)
    w, l = min(2.1, x * 0.5), min(1.8, y * 0.45)
    f += box(sx - w, sx + w, sy - l, sy + l, z, z + 2.6, W) + box(sx - w - 0.3, sx + w + 0.3, sy - l - 0.3, sy + l + 0.3, z + 2.6, z + 2.74, P, PALE)
    if d > 700:
        return f
    f += sheet((sx - 0.5, sy - l - 0.02, z), (sx + 0.4, sy - l - 0.02, z), (sx + 0.4, sy - l - 0.02, z + 2), (sx - 0.5, sy - l - 0.02, z + 2), P, (0.12, 0.16, 0.22))
    for i in range(rng.randint(1, 3)):
        tx, r = sx - w + 0.75 + i * 1.35, rng.uniform(0.5, 0.62)
        m, c = (T, None) if rng.random() < 0.72 else (P, rng.choice([(0.6, 0.6, 0.57), (0.5, 0.42, 0.08), (0.05, 0.13, 0.3)]))
        f += ring(tx, sy, z + 2.74, z + 2.74 + r * 2, r, r, m, c, 16)
        f += ring(tx, sy, z + 2.74 + r * 2.2, z + 2.8 + r * 2.35, r * 0.3, r * 0.28, m, c, 8)
    if office or d > 420:
        return f
    lo, hi = -y + 0.8, y - 0.8
    for _ in range(rng.randint(1, 3)):
        f += dish(rng.uniform(-x + 0.8, x - 0.8), rng.uniform(lo, hi), z)
    if rng.random() < 0.5:
        for i in range(rng.randint(1, 2)):
            ly = rng.uniform(lo, sy - l - 0.6) if sy - l - 0.6 > lo else lo
            a, b = -x + 0.5, x - 0.5
            for px in (a, b):
                f += box(px - 0.03, px + 0.03, ly - 0.03, ly + 0.03, z, z + 1.9, M, faces=4)
            f += washing(a, b, ly, z + 1.85, rng)
    if rng.random() < 0.45:  # solar water heater
        hx, hy = rng.uniform(-x + 1.6, x - 1.6), rng.uniform(lo, hi - 1)
        f += sheet((hx - 1.1, hy, z + 0.3), (hx + 1.1, hy, z + 0.3), (hx + 1.1, hy + 1.6, z + 1.35), (hx - 1.1, hy + 1.6, z + 1.35), SP)
        f += box(hx - 1.2, hx + 1.2, hy + 1.6, hy + 2.05, z + 1.25, z + 1.7, P, (0.6, 0.6, 0.58))
    if rng.random() < 0.3:  # a sheet-metal shelter
        c = rng.choice([(0.07, 0.17, 0.32), (0.3, 0.08, 0.05), (0.4, 0.42, 0.42), (0.1, 0.24, 0.16)])
        a, b, e, h = -x + 0.3, min(-x + 4.6, x), hi - 0.2, z + 2.3
        n = 16
        for i in range(n):
            u, v = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
            k = 0.05 * (i % 2)
            f += sheet((u, e - 3.4, h + k), (v, e - 3.4, h + 0.05 - k), (v, e, h + 0.5 - k), (u, e, h + 0.45 + k), P, c)
        for px, py in ((a, e - 3.3), (b, e - 3.3), (a, e), (b, e)):
            f += box(px - 0.04, px + 0.04, py - 0.04, py + 0.04, z, h + 0.3, M, faces=4)
    for _ in range(rng.randint(2, 9)):  # pots along the parapet
        px, py = rng.uniform(-x + 0.4, x - 0.4), rng.choice((-1, 1)) * (y - 0.4)
        f += ring(px, py, z, z + 0.32, 0.13, 0.19, P, rng.choice([(0.3, 0.12, 0.06), (0.5, 0.5, 0.48)]), 8)
        for _ in range(14):
            a, s = rng.uniform(0, TAU), rng.uniform(0.2, 0.6)
            f += sheet((px, py, z + 0.3), (px + 0.09, py + 0.03, z + 0.36), (px + s * math.cos(a), py + s * math.sin(a), z + 0.4 + s * 1.2), (px + s * math.cos(a) - 0.08, py + s * math.sin(a), z + 0.36 + s * 0.8), P, rng.choice([(0.04, 0.09, 0.02), (0.06, 0.11, 0.03)]))
    return f


# --- the plan: streets along x and y, turned a little ------------------------
TURN = math.radians(5)
CT, ST = math.cos(TURN), math.sin(TURN)
turned = lambda u, v: (u * CT - v * ST, u * ST + v * CT)
FRONT = 15.0  # our street's middle
DEPTH, WIDE = 16.0, 11.6  # a plot
STREET = 7.0  # tar, between footpaths of 1.6
ROW = 2 * DEPTH + STREET + 3.2
CROSS = 8 * WIDE + 10
MAIN = 5  # this row's street is the big one: 22 m
trees, lamps_at, cars, shrubs = [], [], [], []


def street_y(j):
    return FRONT + j * ROW + (0 if j < MAIN else 8 if j == MAIN else 16)


def cap(d, f):
    """No roof above 11 degrees, tanks and all; most stay well under."""
    top = rng.uniform(5, 11)
    return max(2, min(f, int((EYE - 5 + math.tan(math.radians(top)) * d) / STOREY)))


def fence(u0, u1, v, tint):
    """A compound wall along x, with a gate."""
    gate = rng.uniform(u0 + 1.2, u1 - 4.4)
    f = box(u0, gate, v - 0.09, v + 0.09, 0, 1.5, W) + box(gate + 3.2, u1, v - 0.09, v + 0.09, 0, 1.5, W)
    f += box(u0, gate, v - 0.13, v + 0.13, 1.5, 1.57, P, PALE) + box(gate + 3.2, u1, v - 0.13, v + 0.13, 1.5, 1.57, P, PALE)
    for x in (gate, gate + 3.2):
        f += box(x - 0.18, x + 0.18, v - 0.18, v + 0.18, 0, 1.9, W)
    f += box(gate + 0.2, gate + 3, v - 0.03, v + 0.03, 0.1, 1.6, P, rng.choice([(0.03, 0.03, 0.035), (0.1, 0.16, 0.24), (0.2, 0.09, 0.05)]))
    emit(pack(f), tint)


def plot(u, v, face, row):
    """One plot; `face` is -1 where its street is on our side of it."""
    x, y = turned(u, v)
    d = math.hypot(x, y)
    if d > 2100 or (d > 800 and rng.random() < 0.5):
        if d < 2100:
            trees.extend((x + rng.uniform(-6, 6), y + rng.uniform(-8, 8), "far") for _ in range(2 if d < 1500 else 1))
        return 1
    r = rng.random()
    if 60 < d and r < 0.05 or d > 150 and r < 0.13:  # a pocket of green
        for _ in range(6):
            trees.append((x + rng.uniform(-5.5, 5.5), y + rng.uniform(-7.5, 7.5), "yard"))
        return 1
    turn = TURN + (0 if face < 0 else math.pi)
    back = 1.3 * face  # stands off the street
    start = len(V)
    # Towers come in clusters, with low streets and trees between.
    dense = math.sin(x * 0.0041 + 1.3) * math.sin(y * 0.0053 + 0.6)
    big = d > 330 and rng.random() < (0.16 if dense > 0.45 else 0.018)
    if big:
        office = rng.random() < 0.4
        f = cap(d - 14, rng.randint(12, 30))
        building(*turned(u + WIDE / 2, v), rng.randint(5, 7), rng.randint(4, 5), f, turn, "office" if office else "tower")
        return 2
    if d > 85 and rng.random() < 0.16:  # flats over two plots
        building(*turned(u + WIDE / 2, v - back * 0.4), rng.choice((6, 7)), 4, cap(d - 14, rng.randint(5, 9)), turn)
        wide = 2
    else:
        f = rng.choice((2, 3, 3, 3, 4)) if d < 75 else rng.choice((2, 3, 3, 4, 4, 5))
        nx, ny = 3, rng.choice((3, 4, 4))
        shops = (row == MAIN or row == MAIN + 1 or rng.random() < 0.12) and d < 420
        building(*turned(u + rng.uniform(-0.5, 0.5), v - back + rng.uniform(-0.4, 0.4)), nx, ny, f, turn + rng.uniform(-0.008, 0.008), shops=shops)
        wide = 1
        if d < 420 and not shops:
            start = len(V)
            fence(u - WIDE / 2, u + WIDE / 2, v + face * DEPTH / 2, rng.choice(TINTS))
            place(start, 0, 0, TURN)
        # Whatever grows in the yard.
        for _ in range(rng.choice((0, 1, 1, 2)) if d < 900 else 0):
            trees.append((*turned(u + rng.uniform(-5, 5), v + face * (DEPTH / 2 - rng.uniform(0.7, 1.6))), "yard"))
    if d < 300:  # the wall between neighbours
        start = len(V)
        emit(pack(box(u + WIDE / 2 - 0.08, u + WIDE / 2 + 0.08, v - DEPTH / 2, v + DEPTH / 2, 0, 1.5, W)), rng.choice(TINTS))
        place(start, 0, 0, TURN)
        for _ in range(3):
            shrubs.append((*turned(u + WIDE / 2 - rng.uniform(0.3, 0.8), v + rng.uniform(-7, 7)), 1))
    return wide


for j in range(-9, 46):  # behind us too: the street runs off at a slant
    v0 = street_y(j)
    half = (22 if j == MAIN else STREET) / 2
    reach = 26 if j < 30 else 30
    for i in range(-reach, reach + 1):
        base = i * CROSS - CROSS / 2 + 5
        for k, face in ((0, -1), (1, 1)):
            v = v0 + half + 1.6 + DEPTH * (k + 0.5)
            n = 0
            while n < 8:
                u = base + (n + 0.5) * WIDE
                x, y = turned(u, v)
                if y > -5 and (v > FRONT or abs(u) > 27):
                    n += plot(u, v, face, j if face < 0 else j + 1)
                else:
                    n += 1
    # The street's own things: trees, poles, parked and moving traffic.
    if v0 > 900:
        continue
    span = 1500
    u = -span
    while u < span:
        u += rng.uniform(7, 14) if j < 3 else rng.uniform(9, 24)
        for e in (-1, 1):
            if j == 0 and abs(u) < 34:
                continue  # planted by hand, further down
            if turned(u, v0)[1] > -6 and rng.random() < 0.72:
                trees.append((*turned(u + rng.uniform(-2, 2), v0 + e * (half + 0.9)), "street"))
    if v0 < 420:
        for n, u in enumerate(range(-420, 421, 21)):
            e = -1 if j != MAIN and n % 2 else 1
            lamps_at.append((u + 6, v0 + e * (half + 0.5), -e, j))
        u = -200
        while u < 200:
            for e in (-1, 1):
                if rng.random() < 0.62:
                    what = rng.choices(("car", "auto", "scooter", "scooters"), (5, 1.2, 1.5, 2.2))[0]
                    cars.append((u + rng.uniform(-0.6, 0.6), v0 + e * (half - (1.15 if what in ("car", "auto") else 0.9)), rng.choice((0, math.pi)), what, False))
            u += rng.uniform(4.9, 7.5)
        for _ in range(60 if j == MAIN else 9):
            e = rng.choice((-1, 1))
            lane = rng.choice((2.2, 5.6)) if j == MAIN else 0.9
            cars.append((rng.uniform(-260, 260), v0 + e * lane, 0 if e < 0 else math.pi, rng.choice(("car", "car", "auto", "scooter")), True))


# --- poles, wires and lamps ---------------------------------------------------
def pole(u, v, e, j, near):
    tall = 9 if j == MAIN else 7.2
    f = ring(u, v, 0, tall, 0.1, 0.07, P, (0.33, 0.33, 0.32), 8)
    f += box(u - 0.04, u + 0.04, min(v, v + e * 1.7), max(v, v + e * 1.7), tall - 0.1, tall - 0.02, P, (0.33, 0.33, 0.32))
    f += box(u - 0.13, u + 0.13, *sorted((v + e * 1.25, v + e * 1.85)), tall - 0.12, tall - 0.02, P, (0.4, 0.4, 0.4))
    f += box(u - 0.6, u + 0.6, v - 0.04, v + 0.04, tall - 1.3, tall - 1.2, M)
    emit(pack(f), PALE)
    warm = j % 3 == 1
    c = (1, 0.52, 0.2) if warm else (1, 0.86, 0.66)
    emit(pack(sheet((u - 0.11, v + e * 1.3, tall - 0.125), (u - 0.11, v + e * 1.8, tall - 0.125), (u + 0.11, v + e * 1.8, tall - 0.125), (u + 0.11, v + e * 1.3, tall - 0.125), B)), PALE, None, [c])
    return (*turned(u, v + e * 1.55), tall - 0.2), c


def wire(a, b, sag):
    f = []
    p = lambda t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - sag * 4 * t * (1 - t))
    for i in range(8):
        c, d = p(i / 8), p((i + 1) / 8)
        f += sheet(c, d, (d[0], d[1], d[2] + 0.03), (c[0], c[1], c[2] + 0.03), M)
        f += sheet(c, d, (d[0], d[1] + 0.03, d[2]), (c[0], c[1] + 0.03, c[2]), M)
    return f


posts = []
start = len(V)
for n, (u, v, e, j) in enumerate(lamps_at):
    x, y = turned(u, v)
    if y > 4 and math.hypot(x, y) < 420:
        posts.append(pole(u, v, e, j, True))
        if j < 4 and n + 2 < len(lamps_at) and lamps_at[n + 2][3] == j:
            b = lamps_at[n + 2]
            for k in (-0.55, -0.2, 0.25, 0.55):
                emit(pack(wire((u + 0.1, v + k * 0.2, 5.95 + k * 0.2), (b[0], b[1] + k * 0.2, 5.95 + k * 0.2), rng.uniform(0.35, 0.8))), PALE)
place(start, 0, 0, TURN)

# Further off a street is a string of lights: its lamps, and what drives on it.
f, glow = [], []
for j in range(-3, 40):
    v0 = street_y(j)
    for k in range(260):
        u = rng.uniform(-1700, 1700)
        x, y = turned(u, v0)
        if not 420 < math.hypot(x, y) < 1900 or y < 0:
            continue
        lamp = k % 2
        size, z = (0.55, 8) if lamp else (0.4, 0.9)
        side = Vector((-y, x, 0)).normalized() * size / 2
        a, b = Vector((x, y, z)) - side, Vector((x, y, z)) + side
        up = Vector((0, 0, size))
        f.append([tuple(a), tuple(b), tuple(b + up), tuple(a + up)])
        glow.append(rng.choice(((1, 0.55, 0.22), (1, 0.85, 0.62))) if lamp else rng.choice(((0.5, 0.02, 0.01), (0.7, 0.62, 0.5))))

q = pack([(c, B, (0.3, 0.3, 0.3)) for c in f])
emit(q, PALE)
LI[-1] = np.array(glow, np.float32) * 0.5

# Our own compound, right below: paved, planted, a wall on the street.
start = len(V)
fence(-26, -1, FRONT - STREET / 2 - 2.0, (0.6, 0.55, 0.46))
fence(-1, 26, FRONT - STREET / 2 - 2.0, (0.6, 0.55, 0.46))
place(start, 0, 0, TURN)

quads = np.concatenate(V).astype(np.float32)
mats, tint, lit, seed = np.concatenate(MI), np.concatenate(TI), np.concatenate(LI), np.concatenate(SE)
V.clear(), TI.clear(), LI.clear(), SE.clear(), MI.clear()
n = len(quads)
print("quads", n, "trees", len(trees), "vehicles", len(cars), "lamps", len(posts), flush=True)
mesh = bpy.data.meshes.new("city")
mesh.vertices.add(n * 4)
mesh.vertices.foreach_set("co", quads.ravel())
mesh.loops.add(n * 4)
mesh.loops.foreach_set("vertex_index", np.arange(n * 4, dtype=np.int32))
mesh.polygons.add(n)
mesh.polygons.foreach_set("loop_start", np.arange(0, n * 4, 4, dtype=np.int32))
for m in MATS:
    mesh.materials.append(m)
mesh.polygons.foreach_set("material_index", mats.astype(np.int32))
for name, data in (("tint", tint), ("lit", lit), ("seed", seed)):
    at = mesh.attributes.new(name, "FLOAT_COLOR", "FACE")
    at.data.foreach_set("color", np.concatenate([data, np.ones((n, 1), np.float32)], 1).astype(np.float32).ravel())
uv = mesh.uv_layers.new(name="UVMap")
uv.data.foreach_set("uv", np.tile(np.array([0, 0, 1, 0, 1, 1, 0, 1], np.float32), n))
mesh.update(calc_edges=True)
S.collection.objects.link(bpy.data.objects.new("city", mesh))
del quads, mats, tint, lit, seed


# --- the ground ---------------------------------------------------------------
def ground(name, u, v, w, l, z, m):
    x, y = w / 2, l / 2
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    S.collection.objects.link(o)
    o.location = (*turned(u, v), z)
    o.rotation_euler = (0, 0, TURN)
    return o


ground("earth", 0, 0, 14000, 14000, 0, SOIL)
for j in range(46):
    wide = 22 if j == MAIN else STREET
    ground("path", 0, street_y(j), 6000, wide + 3.2, 0.12, PAVING)
    ground("road", 0, street_y(j), 6000, wide, 0.15, ROAD)
for i in range(-26, 27):
    ground("road", i * CROSS + CROSS / 2, 1500, 7, 3000, 0.14, ROAD)
ground("compound", 0, 3, 52, 12.6, 0.05, PAVING)
ground("bed", 0, 1.6, 52, 2.2, 0.07, SOIL)
ground("bed", 0, 8.4, 52, 1.8, 0.07, SOIL)
line = Nodes("line", (0.5, 0.48, 0.42)).m
for k in range(-60, 60):
    ground("dash", k * 7, street_y(MAIN), 3, 0.15, 0.16, line)
own = bpy.data.meshes.new("ours")
own.from_pydata([(x, y, z) for x in (-13, 13) for y in (-14, -0.7) for z in (0, 38)], [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (1, 5, 7, 3)])
own.materials.append(Nodes("ours", (0.55, 0.52, 0.46)).m)
S.collection.objects.link(bpy.data.objects.new("ours", own))


# --- vehicles -----------------------------------------------------------------
def loft(rows, mats_of, materials, name):
    """Rows of points, front to back, skinned; both sides mirrored."""
    v, f, mi = [], [], []
    n = len(rows[0])
    for row in rows:
        v += row
    for i in range(len(rows) - 1):
        for k in range(n - 1):
            a = i * n + k
            f.append((a, a + n, a + n + 1, a + 1))
            mi.append(mats_of(i, k))
    m = len(v)
    v += [(x, -y, z) for x, y, z in v]
    f += [tuple(m + a for a in reversed(q)) for q in f]
    mi += mi
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    for x in materials:
        me.materials.append(x)
    me.polygons.foreach_set("material_index", mi)
    me.polygons.foreach_set("use_smooth", [True] * len(f))
    me.update()
    return me


CAR_GLASS = Nodes("car glass", (0.015, 0.018, 0.02), 0.06).m
TYRE = Nodes("tyre", (0.018, 0.018, 0.018), 0.9).m
HEAD = Nodes("head", (0.7, 0.7, 0.68), 0.2)
night_only(HEAD, HEAD.scale((1.0, 0.93, 0.8), 1.0), 22)
TAIL = Nodes("tail", (0.3, 0.01, 0.01), 0.3)
night_only(TAIL, TAIL.scale((1.0, 0.04, 0.02), 1.0), 7)
DULL, RED = Nodes("dull", (0.5, 0.5, 0.5), 0.2).m, Nodes("red", (0.25, 0.01, 0.01), 0.3).m
CANVAS = Nodes("canvas", (0.62, 0.42, 0.03), 0.8).m
SEAT = Nodes("seat", (0.02, 0.02, 0.022), 0.6).m
CAR_MATS = [PAINT, CAR_GLASS, TYRE, HEAD.m, TAIL.m, CANVAS, SEAT]


def add_boxes(me, boxes):
    v = [tuple(p.co) for p in me.vertices]
    f = [tuple(p.vertices) for p in me.polygons]
    mi = [p.material_index for p in me.polygons]
    for x0, x1, y0, y1, z0, z1, m in boxes:
        for q, _, _ in box(x0, x1, y0, y1, z0, z1, 0):
            v += q
            f.append(tuple(range(len(v) - 4, len(v))))
            mi.append(m)
    out = bpy.data.meshes.new(me.name)
    out.from_pydata(v, [], f)
    for m in me.materials:
        out.materials.append(m)
    out.polygons.foreach_set("material_index", mi)
    out.polygons.foreach_set("use_smooth", [i < len(me.polygons) for i in range(len(f))])
    out.update()
    return out


def wheels(at, r, w):
    f = []
    for x, y in at:
        f += [(x - r * c, x + r * c, y - w / 2, y + w / 2, r - r * s, r + r * s, 2) for c, s in ((0.98, 0.35), (0.85, 0.7), (0.5, 0.94))]
    return f


def car(kind):
    """A hatchback (0), a saloon (1), an upright SUV (2)."""
    L, H, WD = ((3.8, 1.5, 1.7), (4.4, 1.46, 1.72), (4.4, 1.72, 1.82))[kind]
    # along the car: bonnet, screen's foot, roof's front and back, tail
    screen, front, rear, tail = ((0.24, 0.4, 0.8, 0.97), (0.26, 0.4, 0.7, 0.86), (0.25, 0.38, 0.84, 0.98))[kind]
    belt = H * 0.6
    stations = sorted({0, 0.02, 0.07, 0.15, screen, (screen + front) / 2, front, 0.5, 0.6, rear, (rear + tail) / 2, tail, 0.985, 1})
    rows = []
    for t in stations:
        ends = 1 - 0.14 * max(0, 1 - t / 0.12) ** 2 - 0.1 * max(0, 1 - (1 - t) / 0.1) ** 2
        y = WD / 2 * ends
        k = 0 if t <= screen or t >= tail else min(1, (t - screen) / (front - screen), (tail - t) / (tail - rear))
        nose = max(0, 1 - t / 0.05) + max(0, 1 - (1 - t) / 0.03)
        shoulder = (belt - 0.06 * max(0, 1 - t / screen) * 3 if t < screen else belt) - 0.22 * min(1, nose)
        middle = shoulder + 0.05 if k == 0 else shoulder + 0.05 + (H - belt - 0.05) * k
        x = L / 2 - t * L
        yr = y * (0.93 - 0.17 * k)
        rows.append([(x, y * 0.95, 0.2), (x, y, 0.36), (x, y, shoulder * 0.8), (x, y * 0.965, shoulder), (x, yr, middle - 0.03 * (k > 0)), (x, yr * 0.85, middle + 0.005), (x, 0, middle + 0.03)])
    st = stations

    def of(i, k):
        a, b = st[i], st[i + 1]
        if k == 3 and a >= screen - 1e-6 and b <= tail + 1e-6 and b > screen:
            return 1
        if k in (4, 5) and (screen - 1e-6 <= a and b <= front + 1e-6 or rear - 1e-6 <= a and b <= tail + 1e-6):
            return 1
        return 0

    me = loft(rows, of, CAR_MATS, "car")
    y = WD / 2
    parts = wheels([(L * 0.31, y - 0.1), (L * 0.31, 0.1 - y), (-L * 0.3, y - 0.1), (-L * 0.3, 0.1 - y)], 0.31, 0.2)
    for s in (-1, 1):
        parts += [(L / 2 - 0.16, L / 2 + 0.005, *sorted((s * y * 0.55, s * y * 0.82)), belt * 0.62, belt * 0.78, 3)]
        parts += [(-L / 2 - 0.005, -L / 2 + 0.12, *sorted((s * y * 0.6, s * y * 0.88)), belt * 0.65, belt * 0.88, 4)]
        parts += [(L * 0.17, L * 0.21, *sorted((s * y, s * (y + 0.16))), belt, belt + 0.12, 0)]  # mirrors
    parts += [(-L / 2 + 0.3, L / 2 - 0.3, -y + 0.15, y - 0.15, 0.18, 0.3, 2)]
    return add_boxes(me, parts)


def auto():
    """An auto-rickshaw: green tub, yellow canvas."""
    rows = []
    for t, y, lo, mid, hi in ((0, 0.18, 0.3, 0.6, 0.8), (0.1, 0.36, 0.25, 0.75, 0.98), (0.24, 0.54, 0.25, 0.85, 1.05), (0.34, 0.6, 0.25, 0.85, 1.66), (0.5, 0.64, 0.25, 0.85, 1.74), (0.8, 0.65, 0.25, 0.85, 1.72), (0.95, 0.62, 0.3, 0.85, 1.55), (1, 0.58, 0.35, 0.8, 1.2)):
        x = 1.35 - 2.7 * t
        rows.append([(x, y, lo), (x, y, mid), (x, y * 0.97, (mid + hi) / 2), (x, y * 0.9, hi - 0.05), (x, y * 0.6, hi), (x, 0, hi + 0.03)])
    of = lambda i, k: 0 if k == 0 or i < 2 else 1 if i == 2 and k > 0 else (6 if k == 1 and i in (3, 4) else 5)
    me = loft(rows, of, CAR_MATS, "auto")
    return add_boxes(me, wheels([(1.0, 0), (-0.85, 0.5), (-0.85, -0.5)], 0.22, 0.12) + [(1.3, 1.38, -0.09, 0.09, 0.6, 0.76, 3), (-1.38, -1.33, 0.35, 0.5, 0.5, 0.62, 4), (-1.38, -1.33, -0.5, -0.35, 0.5, 0.62, 4)])


def scooter(rider):
    rows = []
    for t, y, lo, hi in ((0, 0.05, 0.4, 0.75), (0.07, 0.16, 0.3, 1.0), (0.16, 0.2, 0.25, 1.02), (0.22, 0.17, 0.25, 0.5), (0.4, 0.17, 0.25, 0.4), (0.47, 0.19, 0.25, 0.76), (0.7, 0.21, 0.3, 0.8), (0.95, 0.12, 0.5, 0.82), (1, 0.05, 0.6, 0.78)):
        x = 0.85 - 1.7 * t
        rows.append([(x, y, lo), (x, y, (lo + hi) / 2), (x, y * 0.85, hi - 0.03), (x, 0, hi)])
    me = loft(rows, lambda i, k: 6 if k == 2 and i >= 5 else 0, CAR_MATS, "scooter")
    parts = wheels([(0.62, 0), (-0.6, 0)], 0.24, 0.1) + [(0.52, 0.58, -0.33, 0.33, 1.0, 1.05, 6), (0.83, 0.88, -0.07, 0.07, 0.72, 0.85, 3), (-0.9, -0.85, -0.07, 0.07, 0.66, 0.74, 4)]
    if rider:
        parts += [(-0.28, 0.02, -0.21, 0.21, 0.78, 1.36, 0), (-0.05, 0.5, -0.27, -0.17, 1.0, 1.2, 0), (-0.05, 0.5, 0.17, 0.27, 1.0, 1.2, 0), (-0.2, 0.42, -0.2, 0.2, 0.66, 0.82, 6), (-0.24, 0.02, -0.12, 0.12, 1.42, 1.7, 2)]
    return add_boxes(me, parts)


CARS = [car(0), car(0), car(1), car(2)]
AUTO, PARKED, RIDDEN = auto(), scooter(False), scooter(True)
PAINTS = [(0.62, 0.62, 0.61), (0.62, 0.62, 0.61), (0.36, 0.37, 0.38), (0.02, 0.02, 0.023), (0.3, 0.02, 0.02), (0.03, 0.06, 0.18), (0.12, 0.13, 0.14), (0.42, 0.36, 0.27), (0.35, 0.12, 0.03)]
beams = []


def stand(me, u, v, turn, color):
    o = bpy.data.objects.new(me.name, me)
    S.collection.objects.link(o)
    o.location = (*turned(u, v), 0.15)
    o.rotation_euler = (0, 0, TURN + turn)
    o.color = (*color, 1)
    return o


def switch_off(o):
    for slot in o.material_slots:
        if slot.material in (HEAD.m, TAIL.m):
            unlit = {HEAD.m: DULL, TAIL.m: RED}[slot.material]
            slot.link = "OBJECT"
            slot.material = unlit


for u, v, turn, what, moving in cars:
    x, y = turned(u, v)
    if y < 6 or math.hypot(x, y) > 420:
        continue
    turn += rng.uniform(-0.04, 0.04)
    if what == "car":
        o = stand(rng.choice(CARS), u, v, turn, rng.choice(PAINTS))
    elif what == "auto":
        o = stand(AUTO, u, v, turn, (0.02, 0.13, 0.05))
    elif what == "scooter":
        o = stand(RIDDEN if moving else PARKED, u, v, turn if moving else turn + 1.2, rng.choice(PAINTS))
    else:  # a rank of them, on their side stands
        for k in range(rng.randint(3, 6)):
            o = stand(PARKED, u + k * 0.72 - 1.6, v, math.pi / 2 + rng.uniform(0.1, 0.35), rng.choice(PAINTS))
            o.rotation_euler[0] = 0.12
            switch_off(o)
        continue
    if moving:
        beams.append(o)
    else:
        switch_off(o)


# --- what grows ---------------------------------------------------------------
def leafy(m):
    """Leaves take a tint from the tree they are on."""
    t = m.node_tree
    b = next((x for x in t.nodes if x.type == "BSDF_PRINCIPLED"), None)
    if not b or not b.inputs["Base Color"].links:
        return
    was = b.inputs["Base Color"].links[0].from_socket
    info, mul = t.nodes.new("ShaderNodeObjectInfo"), t.nodes.new("ShaderNodeVectorMath")
    mul.operation = "MULTIPLY"
    t.links.new(was, mul.inputs[0])
    t.links.new(info.outputs["Color"], mul.inputs[1])
    t.links.new(mul.outputs[0], b.inputs["Base Color"])


def grown(name, size):
    """A Poly Haven plant, its parts one mesh, standing on the origin."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{SRC}/{name}/{name}.gltf")
    fresh = [o for o in bpy.data.objects if o not in before]
    out = []
    for o in fresh:
        if o.type != "MESH":
            continue
        me = o.data
        me.transform(o.matrix_world)
        xs = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", xs)
        xs = xs.reshape(-1, 3)
        lo, hi = xs.min(0), xs.max(0)
        me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        for m in me.materials:
            if "lea" in m.name or "shrub" in m.name:
                leafy(m)
        k = size / (hi[2] - lo[2])
        out.append((me, k, k * max(hi[0] - lo[0], hi[1] - lo[1])))
        print(name, o.name, len(me.polygons), [round(float(v), 1) for v in hi - lo], [m.name for m in me.materials], flush=True)
    for o in fresh:
        bpy.data.objects.remove(o)
    return out


def palm(seed):
    """A coconut palm: a leaning ringed trunk, fronds of drooping leaflets."""
    g = random.Random(seed)
    v, f, mi = [], [], []
    tall, lean = g.uniform(10, 14), g.uniform(0.4, 2.2)
    at = lambda t: Vector((lean * t * t, 0, tall * t))

    def quad(a, b, c, d, m):
        v.extend((a, b, c, d))
        f.append(tuple(range(len(v) - 4, len(v))))
        mi.append(m)

    for k in range(28):
        a, b = at(k / 28), at((k + 1) / 28)
        ra, rb = 0.19 - 0.003 * k, 0.17 - 0.003 * k
        for i in range(8):
            p, q = Vector((math.cos(i * TAU / 8), math.sin(i * TAU / 8), 0)), Vector((math.cos((i + 1) * TAU / 8), math.sin((i + 1) * TAU / 8), 0))
            quad(a + p * ra, a + q * ra, b + q * rb, b + p * rb, 0)
    top = at(1)
    for i in range(26):
        u = i * 2.39996
        old = i / 26  # young fronds stand, old ones hang
        rise, length = 1.25 - 1.9 * old + g.uniform(-0.12, 0.12), g.uniform(3.8, 5.0)
        way = Vector((math.cos(u), math.sin(u), 0))
        side = Vector((-way.y, way.x, 0))
        p = lambda t: top + way * length * t * (1 - 0.18 * t) + Vector((0, 0, length * (rise * t - (0.75 + 0.3 * rise) * t * t)))
        for k in range(14):
            a, b = p(k / 14), p((k + 1) / 14)
            quad(a - side * 0.03, a + side * 0.03, b + side * 0.02, b - side * 0.02, 2)
        leaf = 2 if old > 0.93 else 1
        for k in range(44):
            t = 0.12 + 0.87 * k / 44
            a = p(t)
            d = (p(min(1, t + 0.02)) - a).normalized()
            n = 0.95 * math.sin(math.pi * (0.15 + 0.8 * t)) ** 0.6 * g.uniform(0.9, 1.08)
            for s in (-1, 1):
                mid = a + side * s * n * 0.45 + d * n * 0.3 + Vector((0, 0, 0.03 * n))
                tip = a + side * s * n * 0.72 + d * n * 0.55 - Vector((0, 0, n * g.uniform(0.3, 0.6)))
                wide = d * 0.055
                quad(a, a + wide * 0.7, mid + wide, mid, leaf)
                quad(mid, mid + wide, tip + wide * 0.15, tip, leaf)
    for i in range(9):  # nuts
        a = top + Vector((0.28 * math.cos(i * 0.7), 0.28 * math.sin(i * 0.7), -0.3 - 0.1 * (i % 3)))
        for q, _, _ in box(-0.11, 0.11, -0.11, 0.11, -0.13, 0.13, 0):
            quad(*[a + Vector(c) for c in q], 3)
    me = bpy.data.meshes.new("palm")
    me.from_pydata(v, [], f)
    frond = Nodes("frond", (0.042, 0.075, 0.016), 0.42)
    for m in (Nodes("trunk", (0.17, 0.145, 0.115)).m, frond.m, Nodes("rib", (0.16, 0.12, 0.05)).m, Nodes("nut", (0.12, 0.13, 0.03)).m):
        me.materials.append(m)
    me.polygons.foreach_set("material_index", mi)
    me.update()
    return me


kinds = {n: grown(n, s) for n, s in (("jacaranda_tree", 12), ("island_tree_01", 10), ("island_tree_02", 9), ("island_tree_03", 9)) if os.path.exists(f"{SRC}/{n}/{n}.gltf")}
wide = [t for n in ("jacaranda_tree",) for t in kinds.get(n, [])]
others = [t for n, ts in kinds.items() if n != "jacaranda_tree" for t in ts]
low = [t for n in ("shrub_02", "shrub_04") if os.path.exists(f"{SRC}/{n}/{n}.gltf") for t in grown(n, 1.3)]
palms = [palm(k) for k in range(5)]
GREENS = [(1.3, 1.35, 1.1), (1.05, 1.25, 0.9), (1.5, 1.45, 0.85), (1.2, 1.4, 1.1), (0.95, 1.05, 0.8), (1.65, 1.5, 0.95)]


def grow(me, x, y, k, flat, color, name="tree"):
    o = bpy.data.objects.new(name, me)
    S.collection.objects.link(o)
    o.location = (x, y, 0)
    o.scale = (k * flat, k * flat, k)
    o.rotation_euler = (0, 0, rng.uniform(0, TAU))
    o.color = (*color, 1)


def plant(x, y, where):
    d = math.hypot(x, y)
    r = rng.random()
    shade = rng.choice(GREENS)
    if where != "street" and r < 0.24 or where == "street" and r < 0.05:
        grow(rng.choice(palms), x, y, rng.uniform(0.75, 1.1), 1, shade)
        return
    # Rain trees spread over the street; the rest is what people planted.
    me, k, _ = rng.choice(wide) if r < 0.62 or not others else rng.choice(others)
    k *= rng.uniform(0.7, 1.15) * (0.8 if where == "yard" else 1)
    if where == "street" and rng.random() < 0.05:
        shade = rng.choice([(7, 1.7, 4.2), (6.5, 4.4, 0.7), (6, 1.1, 0.5)])  # tabebuia, gulmohar in flower
    grow(me, x, y, k, rng.uniform(1.1, 1.45) if where == "street" else rng.uniform(0.95, 1.15), shade)


for x, y, where in trees:
    if math.hypot(x, y) < 24 or y < -6 or (y < 6 and abs(x) < 26):
        continue
    plant(x, y, where)
# Below the window, by hand: crowns with the street between them.
for x, y, k, what in (
    (-8, 5.6, 0.92, "wide"), (15.5, 6.4, 0.95, "wide"), (-22, 6.6, 1.0, "wide"), (31, 8.5, 1.05, "wide"), (-37, 5.5, 1.0, "wide"),
    (2.6, 6.6, 0.98, "palm"), (8.6, 4.4, 0.86, "palm"), (-14.5, 7.0, 0.95, "palm"), (24, 6.5, 1.0, "palm"), (-29, 7, 1.1, "palm"),
    (-4.5, 20.4, 0.66, "other"), (16.5, 21.2, 0.8, "wide"), (-16, 18.4, 0.74, "wide"), (30, 22.5, 0.85, "other"), (-31, 17.4, 0.9, "wide"),
    (-1, 2.2, 0.5, "other"), (-5, 2.0, 0.62, "other"), (5.4, 2.0, 0.6, "other"), (-11, 2.1, 0.66, "other"), (11.5, 2.2, 0.62, "other"), (-17, 2.0, 0.66, "other"), (18, 2.2, 0.6, "other"), (24, 2.4, 0.7, "wide"), (-25, 2.4, 0.7, "wide"),
):  # fmt: skip
    shade = rng.choice(GREENS)
    if what == "palm":
        grow(rng.choice(palms), x, y, k, 1, shade)
    else:
        me, size, _ = rng.choice(wide if what == "wide" or not others else others)
        grow(me, x, y, k * size, 1.25 if what == "wide" else 1.1, shade)
if low:
    for _ in range(900):  # hedges and beds in our own compound
        shrubs.append((*turned(rng.uniform(-26, 26), rng.choice((8.6, 1.6)) + rng.uniform(-0.8, 0.8)), rng.uniform(0.6, 1)))
    for x, y, k in shrubs:
        if y > 0.6:
            me, size, _ = rng.choice(low)
            grow(me, x, y, size * k * rng.uniform(0.6, 1.3), 1.2, rng.choice(GREENS), "shrub")

# --- the eye and its lights ---------------------------------------------------
cam = bpy.data.cameras.new("eye")
cam.type = "PANO"
eye = bpy.data.objects.new("eye", cam)
S.collection.objects.link(eye)
S.camera = eye
lens = cam if hasattr(cam, "panorama_type") else cam.cycles
lens.panorama_type = "EQUIRECTANGULAR"
lens.latitude_min, lens.latitude_max = math.radians(LOW), math.radians(HIGH)
lens.longitude_min, lens.longitude_max = -math.pi / 2, math.pi / 2
eye.location = (0, 0, EYE)
eye.rotation_euler = (math.pi / 2, 0, 0)
cam.clip_end = 20000
S.render.resolution_x = WIDTH
S.render.resolution_y = round(WIDTH * (HIGH - LOW) / 180)
S.render.film_transparent = True
S.render.image_settings.media_type = "MULTI_LAYER_IMAGE"
S.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"
S.render.image_settings.color_depth = "16"
S.view_settings.view_transform = "Standard"
S.world = bpy.data.worlds.new("w")
S.world.use_nodes = True
sky = S.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (1, 1, 1, 1)
FAR = 6000.0
S.view_layers[0].use_pass_mist = True  # distance, smoothed like the picture
S.world.mist_settings.start, S.world.mist_settings.depth, S.world.mist_settings.falloff = 0, FAR, "LINEAR"
sun = bpy.data.lights.new("sun", "SUN")
sun.angle = math.radians(0.8)
sun_at = bpy.data.objects.new("sun", sun)
S.collection.objects.link(sun_at)

for (x, y, z), c in posts:
    light = bpy.data.lights.new("lamp", "SPOT")
    light.energy, light.color = 1500, c
    light.spot_size, light.spot_blend, light.shadow_soft_size = math.radians(150), 0.6, 0.12
    o = bpy.data.objects.new("lamp", light)
    o.location = (x, y, z)
    S.collection.objects.link(o)
    o["night"] = 1
for o in beams:
    x, y, _ = o.location
    if math.hypot(x, y) > 300:
        continue
    light = bpy.data.lights.new("beam", "SPOT")
    light.energy, light.color = 700, (1, 0.93, 0.8)
    light.spot_size, light.spot_blend, light.shadow_soft_size = math.radians(55), 0.7, 0.06
    b = bpy.data.objects.new("beam", light)
    b.parent = o
    b.location = (2.35, 0, 0.7)
    b.rotation_euler = (0, math.radians(-83), 0)
    S.collection.objects.link(b)
    b["night"] = 1
# Our own building's windows, and a lamp at the gate, on the leaves below.
for at, size, power, c, aim in (((0, -0.6, 16), 26, 200, (1, 0.72, 0.45), (0, 20, 0)), ((-5, 8.4, 3.2), 0.3, 220, (1, 0.7, 0.4), (-5, 8, 0)), ((9, 2.0, 3.4), 0.3, 160, (1, 0.8, 0.6), (9, 4, 0))):
    light = bpy.data.lights.new("ours", "AREA")
    light.energy, light.color, light.size = power, c, size
    o = bpy.data.objects.new("ours lit", light)
    o.location = at
    o.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    S.collection.objects.link(o)
    o["night"] = 1
night_things = [o for o in bpy.data.objects if o.get("night")]


def save(name):
    """Render, and leave the numbers as they are for pack.py."""
    S.render.filepath = f"{OUT}/{name}.exr"
    bpy.ops.render.render(write_still=True)
    found = {}
    for part in range(oiio.ImageBuf(S.render.filepath).nsubimages):
        exr = oiio.ImageBuf(S.render.filepath, part, 0)
        a = exr.get_pixels(oiio.HALF)
        found.update({c.split(".", 1)[1]: a[..., i] for i, c in enumerate(exr.spec().channelnames)})
    np.save(f"{OUT}/{name}.npy", np.stack([found[f"Combined.{c}"] for c in "RGBA"], -1))
    if name == "ambient":
        far = next(v for k, v in found.items() if k.startswith("Mist"))
        np.save(f"{OUT}/depth.npy", far.astype(np.float32) * FAR)
    os.remove(S.render.filepath)
    print("traced", name, flush=True)


def trace(name):
    """`bearing` 0 is a sun straight ahead, + to the north."""
    white, power, up, bearing = {"ambient": (1, 0, 40, 0), "morning": (0, math.pi, 47, -148), "afternoon": (0, math.pi, 25, -28), "night": (0, 0, 0, 0)}[name]
    sky.inputs[1].default_value = white
    sun.energy = power
    e, b = math.radians(up), math.radians(bearing)
    way = Vector((-math.sin(b) * math.cos(e), -math.cos(b) * math.cos(e), -math.sin(e)))
    sun_at.rotation_euler = way.to_track_quat("-Z", "Y").to_euler()
    for socket, strength in lamp_scales:
        socket.default_value = strength if name == "night" else 0
    for o in night_things:
        o.hide_render = name != "night"
    save(name)


os.makedirs(OUT, exist_ok=True)
for name in PASSES:
    trace(name)
