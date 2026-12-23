"""The library's books, and the row on the ledge over the bed.

Covers and spines are Poly Haven's Decorative Book Set 01 (CC0), baked onto one
picture, static/room/materials/books-color.webp; books.json says where on it
each one lies. The books themselves are made here: boards, a rounded back and a
block of pages set in from them, about fifty triangles each.
"""

import json
import math
from pathlib import Path

import bmesh
from mathutils import Vector

from pieces.bookcase import BAYS, FRONT, SHELVES

PAGE = json.loads((Path(__file__).resolve().parents[1] / "books.json").read_text())
CLOTH = PAGE["cloth"]
#: Bindings in a real library are mostly quiet.
QUIET = ["black", "brown", "brown", "maroon", "maroon", "umber", "ochre", "tan", "tan", "cream", "cream", "sage", "slate", "slate", "mist", "grey", "green", "rust", "terracotta", "teal", "indigo"]
#: How a title is stamped on plain cloth: up the back, a label between two rules.
LABEL = (0, 0.655, 0.668, 0.8, 0.813, 1)


def spot(area, a, b):
    """A place on the picture, `a` and `b` 0..1 across one printed face."""
    u, v, au, av, bu, bv = area
    return u + a * au + b * bu, v + a * av + b * bv


class Shelf:
    def __init__(self, kit, name):
        self.asset = kit.Asset(name)
        self.rng = self.asset.random
        self.left = []
        self.last = None

    def next(self):
        """Printed and plain cloth covers by turns, no two alike side by side."""
        if not self.left:
            self.left = PAGE["books"][:]
            self.rng.shuffle(self.left)
        return self.left.pop()

    def choose(self):
        rng = self.rng
        if rng.random() < 0.45:
            cloth = rng.choice([c for c in QUIET if c != self.last])
            self.last = cloth
            size = (rng.uniform(0.016, 0.042), rng.uniform(0.125, 0.165), rng.uniform(0.18, 0.245))
            pale = cloth in ("tan", "cream", "mist", "grey", "ochre")
            label = rng.choice(("black", "maroon", "brown") if pale else ("tan", "cream", "black")) if rng.random() < 0.75 else None
            return {"cloth": cloth, "label": label if label != cloth else None, "size": size}
        book = self.next()
        w, d, h = book["size"]
        k = rng.uniform(0.86, 1.06)
        return {**book, "size": (w * rng.uniform(0.55, 0.95), d * k, h * k)}

    def book(self, spec, at, rot=(0, 0, 0)):
        """Spine to the front (-Y), its foot's middle at `at`."""
        w, d, h = spec["size"]
        soft = w < 0.02
        board = 0.0012 if soft else 0.0026
        inset = 0.0004 if soft else 0.0035
        round_ = 0.12 if soft else 0.2
        # Outside from the right board's fore edge, round the back, to the left's.
        turn = [(w / 2, d), (w / 2, w * round_)]
        turn += [(w / 2 * math.cos(t), w * round_ * (1 - math.sin(t)) * 0.9) for t in (0.6, 1.2, math.pi - 1.2, math.pi - 0.6)]
        turn += [(-w / 2, w * round_), (-w / 2, d)]
        inside = [(w / 2 - board, d), (w / 2 - board, w * round_ + board), (-w / 2 + board, w * round_ + board), (-w / 2 + board, d)]
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("grain")
        cloth = CLOTH.get(spec.get("cloth"))

        def paint(face, area, across, base=0, cloth=cloth):
            for loop in face.loops:
                p = loop.vert.co
                a, b = across(p), p.z / h
                if cloth and area != "pages":
                    loop[layer].uv = (cloth[0] + cloth[2] * (0.1 + 0.8 * a), cloth[1] + cloth[2] * (0.1 + 0.8 * b))
                else:
                    loop[layer].uv = spot(PAGE["pages"][base] if area == "pages" else spec[area], min(0.985, max(0.015, a)), min(0.99, max(0.01, b)))

        depth = lambda p: p.y / d
        width = lambda p: p.x / w + 0.5
        # Without a label the back is one row; the boards always are.
        label = CLOTH.get(spec.get("label"))
        rows = LABEL if label else (0, 1)
        last = len(turn) - 1
        rings = [[bm.verts.new((x, y, h * k)) if k in (0, 1) or 0 < i < last else None for i, (x, y) in enumerate(turn)] for k in rows]
        low, high = rings[0], rings[-1]
        for i in range(1, last - 1):
            for k in range(len(rows) - 1):
                face = bm.faces.new((rings[k][i + 1], rings[k][i], rings[k + 1][i], rings[k + 1][i + 1]))
                # The rules are gilt, or as near as cloth gets.
                paint(face, "spine", width, cloth=label if k == 2 else CLOTH["tan"] if k in (1, 3) else cloth)
        for i, area in ((0, "right"), (last - 1, "left")):
            edge = [r[1 if i == 0 else i] for r in rings]
            far = 0 if i == 0 else last
            face = bm.faces.new([low[far], high[far], *edge[::-1]] if i == 0 else [*edge, high[far], low[far]])
            paint(face, area, depth)
        ilow = [bm.verts.new((x, y, 0)) for x, y in inside]
        ihigh = [bm.verts.new((x, y, h)) for x, y in inside]
        for i in range(3):
            paint(bm.faces.new((ilow[i], ilow[i + 1], ihigh[i + 1], ihigh[i])), "spine", lambda p: 0.5)
        # The boards' own thickness, head and tail and fore edge.
        for ring, inner, up in ((high, ihigh, 1), (low, ilow, -1)):
            rim = [((0, 1), (0, 1)), ((1, 2, 3, 4, 5, 6), (1, 2)), ((6, 7), (2, 3))]
            for outer, inn in rim:
                loop = [ring[k] for k in outer] + [inner[k] for k in reversed(inn)]
                paint(bm.faces.new(loop if up > 0 else loop[::-1]), "spine", lambda p: 0.5)
        for a, b in ((0, 0), (last, 3)):
            quad = (low[a], ilow[b], ihigh[b], high[a])
            paint(bm.faces.new(quad if a else quad[::-1]), "spine", lambda p: 0.5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # Pages, a little short of the boards.
        x, y0, y1, z0, z1 = w / 2 - board, w * round_ + board, d - inset, inset, h - inset
        tone = self.rng.randrange(3)
        corner = {(i, j, k): bm.verts.new((i * x, (y0, y1)[j], (z0, z1)[k])) for i in (-1, 1) for j in (0, 1) for k in (0, 1)}
        lines = lambda p: 0.1 + 0.8 * (p.x / w + 0.5)
        for keys in (((-1, 0, 1), (1, 0, 1), (1, 1, 1), (-1, 1, 1)), ((-1, 1, 0), (1, 1, 0), (1, 0, 0), (-1, 0, 0)), ((1, 1, 0), (-1, 1, 0), (-1, 1, 1), (1, 1, 1))):
            face = bm.faces.new([corner[k] for k in keys])
            face.normal_update()
            if face.normal.dot(face.calc_center_median() - Vector((0, d / 2, h / 2))) < 0:
                face.normal_flip()
            paint(face, "pages", lines, tone)
            if keys[0][2] == keys[2][2]:
                # Seen from above the sheets run front to back.
                for loop in face.loops:
                    loop[layer].uv = spot(PAGE["pages"][tone], lines(loop.vert.co), 0.1 + 0.6 * loop.vert.co.y / d)
        part = self.asset.add(bm, "books", at, rot, None, 35)
        # The picture is one page: no shifting along the grain. The light page
        # is laid out in metres, not by the size of the print.
        mesh = part.data
        for a, b in zip(mesh.uv_layers["grain"].data, mesh.uv_layers["light"].data):
            a.uv = b.uv
        for polygon in mesh.polygons:
            n = max(range(3), key=lambda k: abs(polygon.normal[k]))
            u, v = [k for k in range(3) if k != n]
            flip = 1 if polygon.normal[n] > 0 else -1
            for i in polygon.loop_indices:
                c = mesh.vertices[mesh.loops[i].vertex_index].co
                mesh.uv_layers["light"].data[i].uv = (c[u], c[v] * flip + n * 0.013)
        part["boxed"] = True
        return part

    def row(self, x, end, y, z, slump=0, specs=None):
        """Books side by side from `x` until `end`; the last `slump` have leaned
        back on the rest. Returns where the run stops."""
        rng = self.rng
        chosen = []
        room = end - x - 0.055 * slump
        while room > 0:
            spec = specs.pop(0) if specs else self.choose() if specs is None else None
            if not spec or spec["size"][0] > room:
                break
            chosen.append(spec)
            room -= spec["size"][0] + 0.002
        for k, spec in enumerate(chosen):
            w, d, h = spec["size"]
            tip = 0
            late = k - (len(chosen) - slump)
            if late >= 0:
                tip = math.radians(11 + 2.5 * late)
                if late == 0:
                    x += h * math.sin(tip)
            c, s = math.cos(tip), math.sin(tip)
            # It turns on its lower right corner, which stays on the shelf.
            foot = x + w * c if tip else x + w
            self.book(spec, (foot - w / 2 * c, y + rng.uniform(-0.004, 0.012), z + w / 2 * s), (0, -tip, rng.uniform(-0.008, 0.008)))
            x = foot + 0.0008 + rng.uniform(0, 0.0014) + (w * (1 / c - c) if tip else 0)
        return x

    def pile(self, x, y, z, specs):
        """Flat, spines out, the widest at the bottom."""
        rng = self.rng
        for spec in specs:
            w, d, h = spec["size"]
            self.book(spec, (x - h / 2 + rng.uniform(-0.01, 0.01), y + rng.uniform(0, 0.012), z + w / 2), (0, math.pi / 2, rng.uniform(-0.05, 0.05)))
            z += w + 0.0003
        return z


def build(kit):
    shelf = Shelf(kit, "Shelf books")
    (a0, a1), (b0, b1) = BAYS
    y = FRONT + 0.03
    large, magazines = PAGE["large"], PAGE["magazines"]
    thick = lambda name, w, d, h: {"cloth": name, "size": (w, d, h)}
    # Top: a pile and a few leaning; the right bay is the vase's.
    shelf.pile(a0 + 0.2, y, SHELVES[4], [large[0], thick("slate", 0.024, 0.215, 0.27), large[1], thick("tan", 0.019, 0.16, 0.225)])
    shelf.row(a1 - 0.36, a1 - 0.004, y, SHELVES[4])
    shelf.row(b1 - 0.3, b1 - 0.004, y, SHELVES[4])
    # The two lit shelves carry the long runs.
    shelf.row(a0 + 0.004, a0 + 0.7, y, SHELVES[3], 2)
    shelf.row(b0 + 0.004, b0 + 0.44, y, SHELVES[3], 1)
    shelf.row(a0 + 0.004, a0 + 0.4, y, SHELVES[2], 1)
    shelf.row(b0 + 0.004, b1 - 0.02, y, SHELVES[2])
    # Below: a sleeve stands at the left of the left bay; piles on the right.
    shelf.row(a0 + 0.37, a1 - 0.005, y, SHELVES[1], 1)
    shelf.pile(b0 + 0.18, y, SHELVES[1], [large[2], thick("maroon", 0.031, 0.19, 0.265), thick("cream", 0.022, 0.18, 0.25), shelf.choose(), shelf.choose()])
    shelf.pile(b0 + 0.51, y + 0.01, SHELVES[1], [thick("umber", 0.036, 0.21, 0.28), thick("grey", 0.017, 0.2, 0.262)])
    # Bottom: magazines and the biggest books. The right bay is half empty.
    thin = [{**magazines[k % 7], "size": (magazines[k % 7]["size"][0], *magazines[k % 7]["size"][1:])} for k in range(13)]
    x = shelf.row(a0 + 0.004, a0 + 0.3, y, SHELVES[0], specs=thin)
    shelf.row(x + 0.004, a1 - 0.1, y, SHELVES[0], 1, [thick(n, w, 0.21 + w, h) for n, w, h in (("black", 0.034, 0.3), ("terracotta", 0.028, 0.29), ("sage", 0.041, 0.31), ("cream", 0.022, 0.27), ("indigo", 0.036, 0.285), ("ochre", 0.026, 0.262), ("brown", 0.038, 0.3))])
    shelf.row(b1 - 0.3, b1 - 0.004, y, SHELVES[0])
    print("books on the shelves:", len(shelf.asset.parts))
    shelf.asset.finish()

    ledge = Shelf(kit, "Ledge books")
    ledge.row(0, 0.34, -0.17, 0, 1)
    ledge.asset.finish()
    return [shelf.asset, ledge.asset]
