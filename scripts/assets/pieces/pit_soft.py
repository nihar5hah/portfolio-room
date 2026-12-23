"""What people leave on the sunken sofa, dropped on the real one so it lies
the way it would: three cushions and an oat throw sliding off the middle back.

They keep the sofa's own origin (the pit floor under its middle, DUNE_AT): add
them to it at 0, 0, 0. x is the room's, -y toward the TV.
"""

from math import sin
from pathlib import Path

import bmesh
import bpy
import soft
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

SOFA = Path(__file__).resolve().parents[3] / "static/models/Dune/dune-sofa.glb"


def sofa():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(SOFA))
    made = next(o for o in bpy.data.objects if o not in before and o.type == "MESH")
    k = 0.0254 * 0.9  # DuneSofa.ts: inches, shown at 90%
    made.data.transform(Matrix(((-k, 0, 0, 0), (0, 0, -k, 0), (0, -k, 0, 0), (0, 0, 0, 1))) @ made.matrix_world)
    made.parent, made.matrix_world = None, Matrix()
    co = [v.co for v in made.data.vertices]
    middle = [(min(c[i] for c in co) + max(c[i] for c in co)) / 2 for i in (0, 1)]
    made.data.transform(Matrix.Translation((-middle[0], -middle[1], -min(c.z for c in co))))
    return made


def throw(kit, seat):
    a = kit.Asset("Pit throw")
    long, wide, cells, rows = 1.35, 0.8, 56, 33
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    turn = Matrix.Rotation(1.36, 3, "Z")
    points = []
    for j in range(rows + 1):
        for i in range(cells + 1):
            x, y = (i / cells - 0.5) * long, (j / rows - 0.5) * wide
            # Bunched across its width, the way a hand lets it go.
            z = 0.66 + 0.035 * sin(17 * y + 2.5 * x) + 0.018 * sin(31 * y - 4 * x + 1)
            p = turn @ Vector((x, y * 0.86, 0))
            points.append(bm.verts.new((p.x + 0.76, p.y - 0.19, z)))
    for j in range(rows):
        for i in range(cells):
            k = j * (cells + 1) + i
            f = bm.faces.new([points[k], points[k + 1], points[k + cells + 2], points[k + cells + 1]])
            for loop, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[layer].uv = (u / cells * long, v / rows * wide)
    cloth = soft.thing(bm, "throw")
    soft.fall(kit, cloth, [seat], 55, gap=0.007, own=0.007, mass=0.25, stretch=22, bend=0.35, friction=30)
    floor = BVHTree.FromPolygons([v.co for v in seat.data.vertices], [p.vertices for p in seat.data.polygons])
    roots = []
    at = [v.co.copy() for v in cloth.data.vertices]
    for i, step in ((0, 1), (cells, -1)):
        for k in range(34):
            t = (k + 0.5) / 34 * rows
            j = int(t)
            p, q = (at[j * (cells + 1) + n].lerp(at[(j + 1) * (cells + 1) + n], t - j) for n in (i, i + step))
            # A tassel lies on the seat, wherever the hem points.
            tip = p + (p - q).normalized() * 0.06
            under = floor.ray_cast(Vector((tip.x, tip.y, 1)), Vector((0, 0, -1)))[0]
            if under:
                tip.z = max(tip.z, under.z + 0.006)
            roots.append((p, tip - p))
    a.add(cloth, "wool_grey", smooth=180)
    soft.shade(cloth, 0.05, 0.35)
    soft.thin(kit, cloth, 1000)
    a.thicken(cloth, 0.006)
    soft.fringe(a, roots, "wool_grey", 0.06, 0.0044, 8)
    return a, cloth


def build(kit):
    seat = sofa()
    made, lying = [], []
    for name, mat, cord, at, rot, seed in (
        ("Pit cushion one", "wool_garnet", "linen_royal", (-0.92, -0.62, 0.5), (0.06, 1.0, 0.12), 11),
        ("Pit cushion two", "linen_royal", "wool_garnet", (0.2, -0.30, 0.5), (0.98, 0.05, -0.16), 12),
        ("Pit cushion three", "linen_rust", "linen_sand", (0.46, 0.86, 0.43), (0.72, -0.04, 0.2), 14),
    ):
        a = kit.Asset(name)
        elbow = soft.head((0.1, 0.1, 0.1), Vector(at) + Vector((0.25 if seed == 11 else 0.02, 0 if seed == 11 else -0.24, 0.2)), Vector((-0.13, 0, -0.11)) if seed == 11 else Vector((0, 0.12, -0.10)))
        cover = soft.cushion(kit, a, (0.47, 0.47, 0.17), mat, at, rot, corner=0.035, piping=cord, cells=32, air=36, bend=0.6,
                             colliders=[seat, *lying], heads=[elbow] if seed != 13 else [], seed=seed, tris=2600, frames=50, slack=1.05)  # fmt: skip
        lying.append(cover)
        made.append((a, cover))
    a, cloth = throw(kit, seat)
    made.append((a, cloth))
    for a, cover in made:
        soft.bare([cover], [seat, *(c for _, c in made if c is not cover)], rings=1, floor=-9)
    bpy.data.objects.remove(seat)
    for a, cover in made[:3]:
        soft.shade(cover, 0.05, 0.45)
        soft.thin(kit, cover, 1400)
    # One more, for the burgundy bean bag: it stands on its own origin.
    spare = kit.Asset("Loose cushion")
    soft.cushion(kit, spare, (0.45, 0.45, 0.16), "wool_oat", (0, 0, 0), corner=0.035, piping="leather_tan", cells=28, air=13,
                 bend=0.25, gravity=0, seed=21, tris=1500)  # fmt: skip
    low = min(v.co.z for p in spare.parts for v in p.data.vertices)
    for p in spare.parts:
        soft.pose(p, (0, 0, -low))
    return [*(soft.page(kit, a.finish()) for a, _ in made[:3]), made[3][0].finish(), soft.page(kit, spare.finish())]
