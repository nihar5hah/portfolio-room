"""Real books: Poly Haven's Decorative Book Set 01 (CC0), thinned out and
baked onto one picture, static/room/materials/books-color.webp.

Needs ROOM_SOURCES to point at a folder with decorative_book_set_01/books.blend.
"""

import math
import os
import random
import subprocess

import bpy
from mathutils import Euler, Matrix, Vector

SIZE = 2048
#: Which book stands where: (number, lean in degrees) left to right.
UPRIGHT = [2, 27, 6, 11, 83, 47, 5, 38, 62, 13, 68, 36, 8, 45, 24, 66, 32, 51, 70, 29]
LOW = [61, 80, 56, 86, 9, 75, 37]
TOP = [15, 63, 23, 77]
LEDGE = [65, 1, 34, 81, 54, 14, 35, 87]
FLAT = ["catalogue_hardcover_01_cover44", "catalogue_hardcover_01_cover55", "catalogue_softcover_01_cover57"]
MAGAZINES = ["magazine_01_cover16", "magazine_01_cover43", "magazine_01_cover50", "magazine_01_cover71", "magazine_01_cover20", "magazine_01_cover89", "catalogue_softcover_01_cover26"]


def build(kit):
    from pieces.bookcase import SHELVES

    source = os.path.join(os.environ["ROOM_SOURCES"], "decorative_book_set_01/books.blend")
    rng = random.Random(7)
    with bpy.data.libraries.load(source) as (there, here):
        names = {n.split("_cover")[-1].lstrip("0"): n for n in there.objects if n.startswith("book_")}
        wanted = [names[str(n)] for n in UPRIGHT + LOW + TOP + LEDGE] + FLAT + MAGAZINES
        here.objects = list(wanted)
    books = dict(zip(wanted, here.objects))
    flat = set(FLAT + MAGAZINES)
    for name, thing in books.items():
        bpy.context.scene.collection.objects.link(thing)
        thing.location = (0, 0, 0)
        thing.data = thing.data.copy()
        thing.data.transform(thing.matrix_basis)
        thing.matrix_basis = Matrix()
        fewer = thing.modifiers.new("fewer", "DECIMATE")
        fewer.ratio = 0.12 if len(thing.data.polygons) > 400 else 0.5
        kit.apply(thing)
        co = [v.co for v in thing.data.vertices]
        low = Vector([min(c[k] for c in co) for k in range(3)])
        high = Vector([max(c[k] for c in co) for k in range(3)])
        # Middle of the spine's foot at the origin, spine to the front.
        thing.data.transform(Matrix.Translation(-Vector(((low.x + high.x) / 2, low.y, low.z))))
        thing["size"] = tuple(high - low)
        # What nobody sees between two books needs few pixels.
        layer = thing.data.uv_layers.new(name="grain")
        for polygon in thing.data.polygons:
            n = max(range(3), key=lambda k: abs(polygon.normal[k]))
            u, v = [k for k in range(3) if k != n]
            keen = {0: 0.75 if name in flat else 0.3, 1: 1 if polygon.normal.y < 0 else 0.3, 2: 0.55}[n]
            sign = 1 if polygon.normal[n] > 0 else -1
            for i in polygon.loop_indices:
                c = thing.data.vertices[thing.data.loops[i].vertex_index].co
                layer.data[i].uv = (c[u] * keen, c[v] * sign * keen)
    # One page for all of them.
    bpy.ops.object.select_all(action="DESELECT")
    for thing in books.values():
        thing.data.uv_layers.active = thing.data.uv_layers["grain"]
        thing.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(books.values()))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="FRACTION", margin=0.0016, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    picture = kit.SITE / "static/room/materials/books-color.webp"
    # Every time: covers of one size pack in a different order on each run.
    image = bpy.data.images.new("books", SIZE, SIZE)
    for material in {m for t in books.values() for m in t.data.materials}:
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        material.node_tree.nodes.active = node
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    scene.render.bake.margin = 4
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    png = "/tmp/room-books.png"
    image.filepath_raw, image.file_format = png, "PNG"
    image.save()
    subprocess.run(["cwebp", "-quiet", "-q", "55", "-m", "6", "-sharp_yuv", png, "-o", str(picture)], check=True)
    for thing in books.values():
        for layer in [l for l in thing.data.uv_layers if l.name != "grain"]:
            thing.data.uv_layers.remove(layer)

    def put(asset, name, at, rot=(0, 0, 0)):
        thing = books[name].copy()
        thing.data = books[name].data.copy()
        bpy.context.scene.collection.objects.link(thing)
        part = asset.add(thing, "books", at, rot, smooth=35)
        # The picture is one page: no shifting along the grain.
        for a, b in zip(part.data.uv_layers["grain"].data, part.data.uv_layers["light"].data):
            a.uv = b.uv
        part["boxed"] = True
        return part

    def row(asset, numbers, x, y, z, lean_from=None, gap=0.0012):
        for k, number in enumerate(numbers):
            name = names[str(number)]
            w, d, h = books[name]["size"]
            tip = 0
            if lean_from is not None and k >= lean_from:
                # The last ones have slumped against the rest.
                tip = math.radians(9 + 3 * (k - lean_from))
                x += h * math.sin(tip) * (0.42 if k == lean_from else 0.06)
            put(asset, name, (x + w / 2, y + rng.uniform(-0.006, 0.008), z + (w / 2 * math.sin(tip))), (0, -tip, rng.uniform(-0.012, 0.012)))
            x += w * (1 / max(0.8, math.cos(tip))) + gap + rng.uniform(0, 0.0015)
        return x

    def pile(asset, chosen, at, z):
        for name in chosen:
            w, d, h = books[name]["size"]
            put(asset, name, (at[0] + rng.uniform(-0.008, 0.008) - h / 2, at[1] - d / 2 + rng.uniform(-0.006, 0.006), z + w / 2), (0, math.pi / 2, rng.uniform(-0.09, 0.09)))
            z += w + 0.0004
        return z

    shelf = kit.Asset("Shelf books")
    front = -0.142
    row(shelf, UPRIGHT, -0.572, front, SHELVES[2], lean_from=18)
    row(shelf, LOW, -0.02, front, SHELVES[1], lean_from=6)
    row(shelf, TOP, 0.2, front, SHELVES[3])
    pile(shelf, FLAT, (-0.24, 0.02), SHELVES[1])
    x = -0.56
    for name in MAGAZINES:
        w, d, h = books[name]["size"]
        put(shelf, name, (x + w / 2, front, SHELVES[0]), (0, rng.uniform(-0.01, 0.02), 0))
        x += w + 0.003
    shelf.finish()
    ledge = kit.Asset("Ledge books")
    row(ledge, LEDGE, 0, -0.17, 0, lean_from=7)
    ledge.finish()
    for thing in books.values():
        bpy.data.objects.remove(thing)
    return [shelf, ledge]
