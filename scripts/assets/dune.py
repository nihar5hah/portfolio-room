"""Sew the Dune sofa together, posed for the room, with a page of light.

    blender -b --factory-startup -P scripts/assets/dune.py -- <downloaded dune-sofa.glb> <out.glb>

The download is 571 loose pillows with daylight between them. From above they
are 64 triangles, four to a module, and nothing overhangs: so this draws those
triangles again as one skin. Its shape is read off the pillows, but two
neighbours own the same points along their seam and roll down to it together.
It writes that skin in the file's own space (Z-up inches, docs/DUNE-MODEL.md):
- the TV-side corner pair re-made from other modules,
- the cloth's map unrolled panel by panel, one scale all over,
- a second UV set for the traced light: the plan seen from above, whole, so a
  seam has no edge in it for the dark to leak from, and the skirts under it.
"""

import math
import sys
from functools import cache
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt
from mathutils.bvhtree import BVHTree

source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
INCH = 0.0254 * 0.9  # Layout.ts DUNE_SHRINK
#: The pit left 12 mm all round; 9 is what reads as a sofa made for it.
GROW = 0.0028
#: A seam: how far from it the cloth starts to roll, how deep it is sewn, and
#: how much deeper where panels meet in a point. Metres.
ROLL, SINK, POINT = 0.026, 0.0105, 0.004
#: The rings of a panel, in shares of ROLL.
RINGS = (0, 0.12, 0.42, 1)
CREDIT = "Dune_sofa_ARobj by qasimroy, CC BY 4.0, https://sketchfab.com/3d-models/dune-sofa-arobj-be4fe0bcfc2e4138b63effbd3f756252"
#: cell: whose module it is a copy of. Row 0 is the TV side, column 0 the window's.
FROM = {(0, 0): (1, 0), (0, 1): (0, 2)}

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=str(Path(source).resolve()))
raw = next(o for o in bpy.data.objects if o.type == "MESH")
# To the room: x to the bed, y to the desk, z up, metres. As Blender reads the
# file its up is -y and the TV +z; the site turns it the same way.
turn = Matrix(((-INCH, 0, 0, 0), (0, 0, -INCH, 0), (0, -INCH, 0, 0), (0, 0, 0, 1)))
assert turn.to_3x3().determinant() > 0
mesh = raw.data
world = turn @ raw.matrix_world
co = [world @ v.co for v in mesh.vertices]
low = Vector([min(c[k] for c in co) for k in range(3)])
high = Vector([max(c[k] for c in co) for k in range(3)])
shift = Vector((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z))
co = [c + shift for c in co]
low, high = low + shift, high + shift
cell = ((high.x - low.x) / 4, (high.y - low.y) / 4)

# Loose panels, each in the cell that holds its middle.
parent = list(range(len(co)))


def find(a):
    while parent[a] != a:
        parent[a] = a = parent[parent[a]]
    return a


for p in mesh.polygons:
    for v in p.vertices[1:]:
        parent[find(v)] = find(p.vertices[0])
panels = {}
for i, c in enumerate(co):
    box = panels.setdefault(find(i), [c.copy(), c.copy()])
    for k in range(3):
        box[0][k], box[1][k] = min(box[0][k], c[k]), max(box[1][k], c[k])


def row_col(root):
    a, b = panels[root]
    x, y = (a.x + b.x) / 2, (a.y + b.y) / 2
    return min(3, max(0, int((y - low.y) / cell[1]))), min(3, max(0, int((x - low.x) / cell[0])))


home = {root: row_col(root) for root in panels}
modules = {}
for p in mesh.polygons:
    modules.setdefault(home[find(p.vertices[0])], []).append(p)
assert len(modules) == 16
points, faces, number = [], [], {}
for at in sorted(modules):
    come = FROM.get(at, at)
    ids = {v for p in modules[come] for v in p.vertices}
    move = Vector(((at[1] - come[1]) * cell[0], (at[0] - come[0]) * cell[1], 0))
    for k, size in ((0, high), (1, high)):
        a, b = min(co[i][k] for i in ids) + move[k], max(co[i][k] for i in ids) + move[k]
        move[k] += max(0, low[k] - a) - max(0, b - size[k])
    for p in modules[come]:
        face = []
        for v in p.vertices:
            if (at, v) not in number:
                number[at, v] = len(points)
                points.append(co[v] + move)
            face.append(number[at, v])
        faces.append(face)

# The pillows, looked down on one at a time.
parent = list(range(len(points)))
for f in faces:
    for v in f[1:]:
        parent[find(v)] = find(f[0])
pillows = {}
for f in faces:
    pillows.setdefault(find(f[0]), []).append(f)
above = BVHTree.FromPolygons(points, faces)
DOWN = Vector((0, 0, -1))


def flat(v):
    return Vector((v[0], v[1]))


def cross(p, n, q, m):
    """Where the lines x.n = p and x.m = q meet."""
    d = n.x * m.y - n.y * m.x
    return Vector(((p * m.y - q * n.y) / d, (q * n.x - p * m.x) / d))


class Panel:
    """One triangle of the plan, and the height of the pillow it was."""

    INSIDE = 0.03  # past here a pillow's own round edge no longer counts

    def __init__(self, corners):
        self.nodes = corners
        self.at = [node(c) for c in corners]
        middle = sum(self.at, Vector((0, 0))) / 3
        hit = above.ray_cast(Vector((*middle, 2)), DOWN)[2]
        own = pillows[find(faces[hit][0])]
        self.tree = BVHTree.FromPolygons(points, own)
        out = []
        for k in range(3):
            along = self.at[(k + 1) % 3] - self.at[k]
            out.append(Vector((along.y, -along.x)).normalized())
        # The pillow's triangle is smaller and a little off the grid.
        reach = [max(flat(points[v]).dot(n) for f in own for v in f) for n in out]
        self.old = [cross(reach[k - 1], out[k - 1], reach[k], out[k]) for k in range(3)]
        self.inner = self.inset(self.old, self.INSIDE)

    @staticmethod
    def inset(at, by):
        lines = []
        for k in range(3):
            along = (at[(k + 1) % 3] - at[k]).normalized()
            n = Vector((along.y, -along.x))
            lines.append((at[k].dot(n) - by, n))
        return [cross(*lines[k - 1], *lines[k]) for k in range(3)]

    @staticmethod
    def shares(p, at):
        a, b, c = at
        d = (b - a).cross(c - a)
        v, w = (p - a).cross(c - a) / d, (b - a).cross(p - a) / d
        return 1 - v - w, v, w

    def nearest(self, p):
        if min(self.shares(p, self.inner)) >= 0:
            return p
        best = None
        for k in range(3):
            a, b = self.inner[k], self.inner[(k + 1) % 3]
            t = min(1, max(0, (p - a).dot(b - a) / (b - a).length_squared))
            q = a.lerp(b, t)
            if best is None or (q - p).length < (best - p).length:
                best = q
        return best

    def height(self, q):
        return self.tree.ray_cast(Vector((*q, 2)), DOWN)[0].z

    def crown(self, p):
        """The cloth over plan point `p` as if the panel had no edge: a point
        and the way it faces."""
        s = self.shares(p, self.at)
        q = sum((c * k for c, k in zip(self.old, s)), Vector((0, 0)))
        near = self.nearest(q)
        base = self.height(near)
        # The slope there, from what lies inside.
        xx = yy = 1e-7
        xy = xz = yz = 0.0
        for k in range(12):
            t = math.tau * k / 12
            r = self.nearest(near + Vector((math.cos(t), math.sin(t))) * 0.022)
            d = r - near
            rise = self.height(r) - base
            xx, yy, xy = xx + d.x * d.x, yy + d.y * d.y, xy + d.x * d.y
            xz, yz = xz + d.x * rise, yz + d.y * rise
        d = xx * yy - xy * xy
        slope = Vector(((xz * yy - yz * xy) / d, (yz * xx - xz * xy) / d))
        z = min(base + slope.dot(q - near), high.z - 0.001)
        return Vector((*p, z)), Vector((-slope.x, -slope.y, 1)).normalized()


size = (cell[0] + GROW / 2, cell[1] + GROW / 2)


def node(at):
    """Corners are whole numbers of cells; the middle of a module is a half."""
    return Vector(((at[1] - 2) * size[0], (at[0] - 2) * size[1]))


plan = []
for r in range(4):
    for c in range(4):
        ring = [(r, c), (r, c + 1), (r + 1, c + 1), (r + 1, c)]
        plan += [Panel([ring[k], ring[(k + 1) % 4], (r + 0.5, c + 0.5)]) for k in range(4)]
beside = {}
for panel in plan:
    for k in range(3):
        beside.setdefault(frozenset((panel.nodes[k], panel.nodes[(k + 1) % 3])), []).append(panel)
around = {}
for panel in plan:
    for n in panel.nodes:
        around.setdefault(n, []).append(panel)


@cache
def sewn(p, owners, extra):
    """A point of a seam: the middle of what its panels would do, pulled in."""
    p = Vector(p)
    all_of = [o.crown(p) for o in owners]
    at = sum((a for a, _ in all_of), Vector()) / len(all_of)
    way = sum((n for _, n in all_of), Vector()).normalized()
    at -= way * (SINK + extra)
    # The outline stays a true rectangle, close along the walls.
    for k in (0, 1):
        if abs(abs(p[k]) - 2 * size[k]) < 1e-6:
            at[k] = p[k]
    return at


@cache
def seam(edge):
    """The points of one seam from its lower node to its higher: as many as
    its curve needs. Both panels ask here, so they get the same ones."""
    a, b = sorted(edge)
    owners = tuple(beside[edge])
    ends = [sewn(tuple(node(n)), tuple(around[n]), POINT if len(around[n]) > 2 else 0) for n in (a, b)]
    straight = a[0] == b[0] or a[1] == b[1]
    full = 12 if straight else 8
    line = [sewn(tuple(node(a).lerp(node(b), k / full)), owners, 0) for k in range(1, full)]
    bow = max((p - ends[0].lerp(ends[1], (k + 1) / full)).length for k, p in enumerate(line))
    if bow < 0.008:
        line = line[full // 4 - 1 :: full // 4]
    return [ends[0], *line, ends[1]]


verts, skin, home_of, sharp = [], [], [], set()
number = {}


def vertex(p, key=None):
    if key is None or key not in number:
        verts.append(p)
        if key is None:
            return len(verts) - 1
        number[key] = len(verts) - 1
    return number[key]


def roll(share):
    return 1 - math.sqrt(1 - (1 - share) ** 2)


rims = []
for index, panel in enumerate(plan):
    rows = [[] for _ in RINGS]
    corners = [0]
    for k in range(3):
        a, b = panel.nodes[k], panel.nodes[(k + 1) % 3]
        edge = frozenset((a, b))
        line = seam(edge)
        ids = [vertex(p, (edge, i) if 0 < i < len(line) - 1 else sorted(edge)[i > 0]) for i, p in enumerate(line)]
        if a > b:
            line, ids = line[::-1], ids[::-1]
        sharp |= {frozenset(pair) for pair in zip(ids, ids[1:])}
        if len(beside[edge]) == 1:
            rims.append(ids)
        rows[0] += ids[:-1]
        start, end = panel.at[k], panel.at[(k + 1) % 3]
        for row, share in zip(rows[1:], RINGS[1:]):
            tri = panel.inset(panel.at, ROLL * share)
            for i, p in enumerate(line[:-1]):
                t = (flat(p) - start).dot(end - start) / (end - start).length_squared if i else 0
                at, way = panel.crown(tri[k].lerp(tri[(k + 1) % 3], t))
                foot, lean = panel.crown(start.lerp(end, t))
                # What the seam gave up to the neighbour fades out over the roll.
                give = p - (foot - lean * SINK)
                row.append(vertex(at - way * SINK * roll(share) + give * (1 - share) ** 2))
    for low_row, high_row in zip(rows, rows[1:]):
        n = len(low_row)
        for i in range(n):
            j = (i + 1) % n
            skin.append((low_row[i], low_row[j], high_row[j], high_row[i]))
            home_of.append(index)
    # Inside the last ring: a lattice as fine as the panel is bent.
    inner = rows[-1]
    tri = panel.inset(panel.at, ROLL)
    heart = node(panel.nodes[2])
    for step in (4, 12):
        spots = []
        for i in range(-step, step + 1):
            for j in range(-step, step + 1):
                q = heart + Vector((i * size[0] / step, j * size[1] / step))
                if min(panel.shares(q, panel.inset(tri, 0.4 * size[0] / step))) > 0:
                    spots.append(q)
        lows = [panel.crown(q)[0] for q in spots]
        n = (verts[inner[len(inner) // 3]] - verts[inner[0]]).cross(verts[inner[2 * len(inner) // 3]] - verts[inner[0]]).normalized()
        if max((abs((p - verts[inner[0]]).dot(n)) for p in lows), default=0) < 0.012:
            break
    count = len(inner)
    out = delaunay_2d_cdt([flat(verts[v]) for v in inner] + spots, [(i, (i + 1) % count) for i in range(count)], [], 1, 1e-6)
    ids = [inner[o[0]] if o and o[0] < count else vertex(panel.crown(at)[0]) for at, o in zip(out[0], out[3])]
    for f in out[2]:
        a, b, c = (out[0][v] for v in f)
        ids_of = [ids[v] for v in f]
        skin.append(tuple(ids_of if (b - a).cross(c - a) > 0 else ids_of[::-1]))
        home_of.append(index)

# The roll took a hair off the crests; Layout.ts counts on their height.
stretch = high.z / max(v.z for v in verts)
for v in verts:
    v.z *= stretch

# The skirts: straight down to the floor from the rim.
top_faces = len(skin)
skirts = []
for ids in rims:
    foot = [vertex(Vector((verts[v].x, verts[v].y, 0)), ("foot", v)) for v in ids]
    skirts.append(range(len(skin), len(skin) + len(ids) - 1))
    for i in range(len(ids) - 1):
        skin.append((foot[i], foot[i + 1], ids[i + 1], ids[i]))
        home_of.append(-1)

sofa = bpy.data.meshes.new("Dune sofa")
sofa.from_pydata(verts, [], skin)
sofa.uv_layers.new(name="cloth")
sofa.uv_layers.new(name="light")
for p in sofa.polygons:
    p.use_smooth = True
for e in sofa.edges:
    # The cloth turns under at a seam: each side keeps its own shine.
    e.use_edge_sharp = e.use_seam = frozenset(e.vertices) in sharp
uses = {}
for p in sofa.polygons:
    for key in p.edge_keys:
        uses[key] = uses.get(key, 0) + 1
open_edges = [k for k, n in uses.items() if n == 1 and max(verts[v].z for v in k) > 1e-6]
assert not open_edges, f"{len(open_edges)} open edges"
assert max(uses.values()) == 2
thing = bpy.data.objects.new("Dune sofa", sofa)
bpy.context.scene.collection.objects.link(thing)
bpy.ops.object.select_all(action="DESELECT")
thing.select_set(True)
bpy.context.view_layer.objects.active = thing

# The cloth: every panel unrolled, then set to true scale and to the grain of
# the bolt. The whole map is as wide as the sofa was (Environment.ts, 2.5 m).
BOLT = high.x - low.x
sofa.uv_layers.active = sofa.uv_layers["cloth"]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0)
bpy.ops.object.mode_set(mode="OBJECT")
data = sofa.uv_layers["cloth"].data
pieces = {}
for p in sofa.polygons[:top_faces]:
    pieces.setdefault(home_of[p.index], []).append(p)
off = 0
for group in pieces.values():
    loops = [k for p in group for k in p.loop_indices]
    ground = [flat(verts[sofa.loops[k].vertex_index]) for k in loops]
    uv = [data[k].uv.copy() for k in loops]

    def spread(p):
        q = [data[k].uv for k in p.loop_indices]
        return abs(sum(q[i - 1].cross(q[i]) for i in range(len(q)))) / 2

    grow = math.sqrt(sum(p.area for p in group) / sum(spread(p) for p in group))
    for p in group:
        off += p.area * (abs(math.sqrt(spread(p) / p.area) * grow - 1) > 0.1)
    mu, mg = sum(uv, Vector((0, 0))) / len(uv), sum(ground, Vector((0, 0))) / len(uv)
    turned = math.atan2(sum((a - mu).cross(b - mg) for a, b in zip(uv, ground)), sum((a - mu).dot(b - mg) for a, b in zip(uv, ground)))
    c, s = math.cos(turned) * grow, math.sin(turned) * grow
    laid = [Vector((c * (a - mu).x - s * (a - mu).y, s * (a - mu).x + c * (a - mu).y)) + mg for a in uv]
    laid = [(a + Vector((BOLT, BOLT)) / 2) / BOLT for a in laid]
    push = [max(0, 0.002 - min(a[k] for a in laid)) - max(0, max(a[k] for a in laid) - 0.998) for k in (0, 1)]
    for k, a in zip(loops, laid):
        data[k].uv = a + Vector(push)
# The page: the plan across its whole width, the skirts in rows under it.
MARGIN, STRIP, ROW = 0.006, 0.075, 0.012
light = sofa.uv_layers["light"].data
wide = [2 * size[k] for k in (0, 1)]
for p in sofa.polygons[:top_faces]:
    for k in p.loop_indices:
        v = verts[sofa.loops[k].vertex_index]
        light[k].uv = (MARGIN + (v.x / wide[0] + 1) / 2 * (1 - 2 * MARGIN), STRIP + (v.y / wide[1] + 1) / 2 * (1 - STRIP - MARGIN))
for run in skirts:
    for n in run:
        p = sofa.polygons[n]
        # Front, bed side, back, window side: a row each.
        across = abs(p.normal.y) > abs(p.normal.x)
        side = (0 if p.normal.y < 0 else 2) if across else (1 if p.normal.x > 0 else 3)
        for k in p.loop_indices:
            v = verts[sofa.loops[k].vertex_index]
            along = (v.x / wide[0] if across else v.y / wide[1]) / 2 + 0.5
            tall = v.z / high.z
            light[k].uv = (MARGIN + along * (1 - 2 * MARGIN), MARGIN + side * (ROW + 0.0045) + tall * ROW)
            data[k].uv = (0.002 + along * 0.996, 0.002 + v.z / BOLT)
triangles = sum(len(p.vertices) - 2 for p in sofa.polygons)
print(f"{triangles} triangles, no open edge, {off / sum(p.area for p in sofa.polygons[:top_faces]):.1%} of the cloth over 10% out of scale")

width, depth = (4 * size[k] / INCH for k in (0, 1))
print(f"Layout.ts DUNE_SIZE: x {width:.3f}, z {depth:.3f}, y {high.z / INCH:.3f}")

sofa.transform(Matrix.Translation(-shift))
sofa.transform(turn.inverted())
sofa.materials.append(bpy.data.materials.new("Dune fabric"))
bpy.ops.export_scene.gltf(filepath=str(Path(target).resolve()), use_selection=True, export_yup=True, export_animations=False, export_copyright=CREDIT)
