"""Modelling kit for the room's furniture (scripts/assets/pieces/*.py).

Metres, Z up, the front of a piece facing -Y (glTF +Z), standing on z = 0 with
its origin under its middle. Every piece gets two UV maps: `grain` in metres
(wood runs along the board) and `light`, its own page of the traced light map.
Materials are the names in materials.json, which the site uses too.
"""

import json
import math
import random
from pathlib import Path

import bmesh
import bpy
from bpy_extras.mesh_utils import mesh_linked_uv_islands
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
MATERIALS = json.loads((HERE / "materials.json").read_text())
#: Light map pixels per metre (LightLayout.ts DENSITY).
DENSITY = 80
AXES = {"x": 0, "y": 1, "z": 2}
#: Pieces that stand or hang with their back to a wall.
WALLED = {
    "Walnut wardrobe", "Bookshelf", "Display cabinet", "Media console", "Bed frame", "Bed ledge",
    "Record ledge", "Framed print", "Jersey frame", "Hook rail", "Entry door",
    "Doorway transom", "Bangalore window", "Wall mounted TV frame", "Window seat", "Bedside table",
    "Skirting", "Picture rail", "Shelf books", "Shelf things", "Ledge books", "Window blind", "Wall plate",
    "Poster large", "Poster medium", "Poster small", "Slat wall", "Tambour doors",
}  # fmt: skip
#: `tone` is a grey vertex colour on every part, glTF COLOR_0: linear, stored
#: at 0.8 of its value so a worn edge can pass 1. Normalized: 16 bits as
#: exported, 8 once optimize-models.mjs has been over it. The site reads
#: albedo * COLOR_0.r / 0.8 (0.8 leaves a colour as it is, 1.0 is 1.25 times).
TONE = 0.8
#: One value a board, so a cabinet is not one print of veneer.
BOARDS = {name for name, spec in MATERIALS.items() if spec.get("map") in ("walnut", "oak", "books")}
#: What a rubbed edge does to the colour. It peaks along the middle of the
#: rounding and fades to the faces, which needs no vertices of its own.
WEAR = {**{name: 1.16 for name in BOARDS - {"books"}}, "black_metal": 1.25, "matte_black": 1.25, "lacquer_black": 1.25}


def srgb(value):
    c = [int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


def material(name):
    """A preview of the site's material: same maps, same tint."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    spec = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    shader = tree.nodes["Principled BSDF"]
    color = srgb(spec["color"])
    shader.inputs["Base Color"].default_value = (*color, 1)
    m.diffuse_color = (*color, 1)
    shader.inputs["Roughness"].default_value = spec["roughness"]
    shader.inputs["Metallic"].default_value = spec.get("metalness", 0)
    shader.inputs["Sheen Weight"].default_value = spec.get("sheen", 0) * 0.4
    shader.inputs["Alpha"].default_value = spec.get("opacity", 1)
    if "emissive" in spec:
        shader.inputs["Emission Color"].default_value = (*srgb(spec["emissive"]), 1)
        shader.inputs["Emission Strength"].default_value = 3
    # A scan that is not in the folder yet previews as its tint.
    if "map" in spec and (SITE / f"static/room/materials/{spec['map']}-color.webp").exists():
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "grain"
        scale = tree.nodes.new("ShaderNodeMapping")
        scale.inputs["Scale"].default_value = (1 / spec["metres"],) * 3
        tree.links.new(uv.outputs[0], scale.inputs[0])

        def image(kind):
            path = SITE / f"static/room/materials/{spec['map']}-{kind}.webp"
            if not path.exists():
                return None
            node = tree.nodes.new("ShaderNodeTexImage")
            node.image = bpy.data.images.load(str(path), check_existing=True)
            if kind != "color":
                node.image.colorspace_settings.name = "Non-Color"
            tree.links.new(scale.outputs[0], node.inputs[0])
            return node

        tint = tree.nodes.new("ShaderNodeMix")
        tint.data_type = "RGBA"
        tint.blend_type = "MULTIPLY"
        tint.inputs["Factor"].default_value = 1
        tint.inputs[7].default_value = (*color, 1)
        tree.links.new(image("color").outputs[0], tint.inputs[6])
        tree.links.new(tint.outputs[2], shader.inputs["Base Color"])
        bump = image("normal")
        if bump:
            normal = tree.nodes.new("ShaderNodeNormalMap")
            normal.uv_map = "grain"
            normal.inputs["Strength"].default_value = spec.get("normal", 1)
            tree.links.new(bump.outputs[0], normal.inputs["Color"])
            tree.links.new(normal.outputs[0], shader.inputs["Normal"])
    tone = tree.nodes.new("ShaderNodeVertexColor")
    tone.layer_name = "tone"
    full = tree.nodes.new("ShaderNodeVectorMath")
    full.operation = "SCALE"
    full.inputs["Scale"].default_value = 1 / TONE
    worn = tree.nodes.new("ShaderNodeMix")
    worn.data_type = "RGBA"
    worn.blend_type = "MULTIPLY"
    worn.inputs["Factor"].default_value = 1
    base = shader.inputs["Base Color"]
    worn.inputs[6].default_value = (*color, 1)
    if base.is_linked:
        tree.links.new(base.links[0].from_socket, worn.inputs[6])
    tree.links.new(tone.outputs["Color"], full.inputs[0])
    tree.links.new(full.outputs[0], worn.inputs[7])
    tree.links.new(worn.outputs[2], base)
    return m


class Asset:
    """One piece of furniture, joined into one object with a slot a material."""

    def __init__(self, name):
        self.name = name
        self.parts = []
        self.random = random.Random(name)

    # --- shapes ----------------------------------------------------------
    def box(self, size, at, mat, bevel=0.003, segments=2, grain="x", rot=(0, 0, 0), edge=None):
        """A board, `at` its middle, with eased edges. `edge` rounds the ones
        around its front (-Y), where a hand or an eye meets it: 5 mm unless
        the board is thin or was asked to be sharp."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        if edge is None:
            edge = max(bevel, min(0.005, min(size) * 0.25)) if bevel >= 0.002 else bevel
        edge = min(edge, min(size) * 0.45)
        if edge > bevel:
            mesh = bpy.data.meshes.new("board")
            front = [all(v.co.y < 0 for v in e.verts) for e in bm.edges]
            bm.to_mesh(mesh)
            bm.free()
            weights = mesh.attributes.new("bevel_weight_edge", "FLOAT", "EDGE")
            for weight, first in zip(weights.data, front):
                weight.value = 1 if first else min(bevel, edge) / edge
            thing = bpy.data.objects.new("board", mesh)
            bpy.context.scene.collection.objects.link(thing)
            soft = thing.modifiers.new("edge", "BEVEL")
            soft.width, soft.segments, soft.limit_method = edge, segments, "WEIGHT"
            apply(thing)
            bm = bmesh.new()
            bm.from_mesh(thing.data)
            for layer in list(bm.edges.layers.float.values()):
                bm.edges.layers.float.remove(layer)
            bpy.data.objects.remove(thing)
        elif bevel:
            bmesh.ops.bevel(
                bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45),
                segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True,
            )  # fmt: skip
        part = self.add(bm, mat, at, rot, grain)
        part["boxed"] = True
        return part

    def cylinder(self, radius, length, at, mat, bevel=0.002, axis="z", steps=40, top=None, rot=None):
        """A rod or disc, `at` its middle; `top` tapers it."""
        end = radius if top is None else top
        edge = min(bevel, radius * 0.45, length * 0.45)
        half = length / 2
        profile = [(0, -half), (radius - edge, -half), (radius, -half + edge)]
        profile += [(end, half - edge), (max(end - edge, 0), half), (0, half)]
        turn = rot or {"z": (0, 0, 0), "x": (0, math.pi / 2, 0), "y": (math.pi / 2, 0, 0)}[axis]
        return self.lathe(profile, at, mat, steps, turn)

    def lathe(self, profile, at, mat, steps=48, rot=(0, 0, 0), smooth=40):
        """(radius, height) points turned around Z, listed bottom to top outside."""
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("grain")
        reach = [0.0]
        for a, b in zip(profile, profile[1:]):
            reach.append(reach[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        widest = max(r for r, _ in profile)
        rings = []
        for r, z in profile:
            if r < 1e-6:
                rings.append([bm.verts.new((0, 0, z))] * steps)
                continue
            rings.append(
                [
                    bm.verts.new((r * math.cos(t), r * math.sin(t), z))
                    for t in (i * math.tau / steps for i in range(steps))
                ]
            )
        for k in range(len(rings) - 1):
            for i in range(steps):
                j = (i + 1) % steps
                corners = [
                    (rings[k][i], i, k), (rings[k][j], i + 1, k),
                    (rings[k + 1][j], i + 1, k + 1), (rings[k + 1][i], i, k + 1),
                ]  # fmt: skip
                seen, face = set(), []
                for corner in corners:
                    if corner[0] not in seen:
                        seen.add(corner[0])
                        face.append(corner)
                if len(face) < 3:
                    continue
                f = bm.faces.new([c[0] for c in face])
                for loop, (_, u, v) in zip(f.loops, face):
                    loop[layer].uv = (u / steps * math.tau * widest, reach[v])
        return self.add(bm, mat, at, rot, None, smooth)

    def tube(self, points, radius, mat, steps=12, smooth_path=True):
        """A bent rod or cable through `points`."""
        curve = bpy.data.curves.new("tube", "CURVE")
        curve.dimensions = "3D"
        curve.bevel_depth = radius
        curve.bevel_resolution = max(1, steps // 4 - 1)
        curve.use_fill_caps = True
        curve.resolution_u = 8
        spline = curve.splines.new("BEZIER" if smooth_path else "POLY")
        if smooth_path:
            spline.bezier_points.add(len(points) - 1)
            for p, co in zip(spline.bezier_points, points):
                p.co = co
                p.handle_left_type = p.handle_right_type = "AUTO"
        else:
            spline.points.add(len(points) - 1)
            for p, co in zip(spline.points, points):
                p.co = (*co, 1)
        thing = bpy.data.objects.new("tube", curve)
        bpy.context.scene.collection.objects.link(thing)
        mesh = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(thing)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        return self.add(bm, mat, (0, 0, 0), (0, 0, 0), "x", 60)

    def sheet(self, shape, columns, rows, mat, size, thickness=0.0, wrap=False):
        """A grid bent by `shape(u, v) -> (x, y, z)`, u and v 0..1; `size` in metres."""
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("grain")
        points = [[bm.verts.new(shape(i / columns, j / rows)) for i in range(columns + (not wrap))] for j in range(rows + 1)]
        for j in range(rows):
            for i in range(columns):
                k = (i + 1) % len(points[0])
                f = bm.faces.new([points[j][i], points[j][k], points[j + 1][k], points[j + 1][i]])
                for loop, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    loop[layer].uv = (u / columns * size[0], v / rows * size[1])
        thing = self.add(bm, mat, (0, 0, 0), (0, 0, 0), None, 180)
        if thickness:
            self.thicken(thing, thickness)
        return thing

    def thicken(self, thing, thickness):
        before = len(thing.data.polygons)
        solid = thing.modifiers.new("thick", "SOLIDIFY")
        solid.thickness = thickness
        solid.offset = -1
        apply(thing)
        split(thing, before)
        return thing

    def molding(self, profile, path, mat, closed=False):
        """A profile of (out, up) points run along a floor path, mitred at its
        corners. The room lies to the left of the path."""
        points = [Vector(p) for p in path]
        count = len(points)
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("grain")
        rings, run = [], [0.0]
        for k, p in enumerate(points):
            ways = []
            if k or closed:
                ways.append((p - points[k - 1]).normalized())
            if k < count - 1 or closed:
                ways.append((points[(k + 1) % count] - p).normalized())
            sides = [Vector((-w.y, w.x)) for w in ways]
            miter = (sides[0] + sides[-1]).normalized()
            miter /= max(0.2, miter.dot(sides[0]))
            rings.append([bm.verts.new((*(p + miter * out), up)) for out, up in profile])
            if k:
                run.append(run[-1] + (p - points[k - 1]).length)
        reach = [0.0]
        for a, b in zip(profile, profile[1:] + profile[:1]):
            reach.append(reach[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        spans = list(zip(range(count - 1), range(1, count)))
        if closed:
            spans.append((count - 1, 0))
            run.append(run[-1] + (points[0] - points[-1]).length)
        for a, b in spans:
            for i in range(len(profile)):
                j = (i + 1) % len(profile)
                f = bm.faces.new([rings[a][i], rings[b][i], rings[b][j], rings[a][j]])
                # Each wall is its own length of timber.
                far = run[a + 1] - run[a]
                for loop, uv in zip(f.loops, ((0, reach[i]), (far, reach[i]), (far, reach[i + 1]), (0, reach[i + 1]))):
                    loop[layer].uv = uv
        if not closed:
            bm.faces.new(rings[0])
            bm.faces.new(rings[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add(bm, mat, grain=None, smooth=35)

    def add(self, source, mat, at=(0, 0, 0), rot=(0, 0, 0), grain="x", smooth=40):
        """Anything else: a bmesh, or an object already in the scene."""
        if isinstance(source, bmesh.types.BMesh):
            mesh = bpy.data.meshes.new("part")
            if grain:
                project(source, AXES[grain])
            source.to_mesh(mesh)
            source.free()
            thing = bpy.data.objects.new("part", mesh)
            bpy.context.scene.collection.objects.link(thing)
        else:
            thing = source
            if "grain" not in thing.data.uv_layers:
                bm = bmesh.new()
                bm.from_mesh(thing.data)
                project(bm, AXES[grain or "x"])
                bm.to_mesh(thing.data)
                bm.free()
        thing.data.materials.clear()
        thing.data.materials.append(material(mat))
        thing.data.transform(Matrix.LocRotScale(Vector(at), Euler(rot), None))
        for polygon in thing.data.polygons:
            polygon.use_smooth = True
        thing.data.set_sharp_from_angle(angle=math.radians(smooth))
        # The light page is laid out from the unshifted map, then every board
        # is cut from its own place in the veneer.
        light = thing.data.uv_layers.new(name="light")
        base = thing.data.uv_layers["grain"]
        shift = (self.random.random() * 7, self.random.random() * 7)
        for a, b in zip(base.data, light.data):
            b.uv = a.uv
            a.uv = (a.uv[0] + shift[0], a.uv[1] + shift[1])
        self.age(thing, mat)
        self.parts.append(thing)
        return thing

    def planks(self, part, count, axis="y"):
        """Saw a part into `count` boards glued edge to edge: each its own cut
        of the veneer, with no gap between them that could show as a dashed line."""
        k = AXES[axis]
        mesh, mat = part.data, part.data.materials[0].name
        reach = [v.co[k] for v in mesh.vertices]
        low, wide = min(reach), (max(reach) - min(reach)) / count
        boards = []
        for i in range(count):
            bm = bmesh.new()
            bm.from_mesh(mesh)
            for edge, way in ((low + wide * i, -1), (low + wide * (i + 1), 1)):
                spot, normal = [0, 0, 0], [0, 0, 0]
                spot[k], normal[k] = edge, way
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=spot, plane_no=normal, clear_outer=True)
            board = part.copy()
            board.data = bpy.data.meshes.new("board")
            bm.to_mesh(board.data)
            bm.free()
            board.data.materials.append(material(mat))
            bpy.context.scene.collection.objects.link(board)
            shift = (self.random.random() * 7, self.random.random() * 7)
            for spot in board.data.uv_layers["grain"].data:
                spot.uv = (spot.uv[0] + shift[0], spot.uv[1] + shift[1])
            board.data.color_attributes.remove(board.data.color_attributes["tone"])
            self.age(board, mat)
            boards.append(board)
        self.parts.remove(part)
        bpy.data.objects.remove(part)
        self.parts += boards
        return boards

    def sawn(self, part, grain="x"):
        """Real wood runs one way across a turned top: lay the grain of a lathed
        part straight instead of round."""
        bm = bmesh.new()
        bm.from_mesh(part.data)
        light = bm.loops.layers.uv["light"]
        project(bm, AXES[grain])
        layer = bm.loops.layers.uv["grain"]
        for face in bm.faces:
            for loop in face.loops:
                loop[light].uv = loop[layer].uv
        bm.to_mesh(part.data)
        bm.free()
        part["boxed"] = True
        return part

    def age(self, thing, mat):
        """A board's own tone, and its rubbed edges."""
        mesh = thing.data
        tone = self.random.uniform(0.88, 1.08) if mat in BOARDS else 1
        flat = set()
        for polygon in mesh.polygons:
            if max(abs(k) for k in polygon.normal) > 0.9999:
                flat.update(polygon.vertices)
        # Only boards have flat faces with rounding between them.
        worn = WEAR.get(mat, 1) if flat and len(mesh.polygons) < 200 else 1
        layer = mesh.color_attributes.new("tone", "FLOAT_COLOR", "POINT")
        for v in range(len(mesh.vertices)):
            k = min(1, TONE * tone * (1 if v in flat else worn))
            layer.data[v].color = (k, k, k, 1)

    # --- cloth -----------------------------------------------------------
    def pillow(self, size, at, mat, rot=(0, 0, 0), loft=1.0, seed=0, cells=44, colliders=(), pressure=9):
        """A stuffed cushion: two layers sewn at the edge and blown up."""
        w, d, h = size
        rng = random.Random(seed)
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=cells, y_segments=max(8, round(cells * d / w)), size=0.5)
        bmesh.ops.scale(bm, vec=(w * 1.04, d * 1.04, 1), verts=bm.verts)
        for v in bm.verts:
            v.co.z = 0.004 + rng.uniform(-0.0015, 0.0015)
        rim = {v for v in bm.verts if v.is_boundary}
        twin = bmesh.ops.duplicate(bm, geom=bm.faces[:] + bm.edges[:] + bm.verts[:])
        lower = [g for g in twin["geom"] if isinstance(g, bmesh.types.BMVert)]
        for v in lower:
            v.co.z = -v.co.z
        bmesh.ops.reverse_faces(bm, faces=[g for g in twin["geom"] if isinstance(g, bmesh.types.BMFace)])
        for v in rim:
            v.co.z = 0
        for v in lower:
            if v.is_boundary:
                v.co.z = 0
        layer = bm.loops.layers.uv.new("grain")
        for f in bm.faces:
            side = 1 if f.normal.z > 0 else -1
            for loop in f.loops:
                loop[layer].uv = (loop.vert.co.x * side + (0 if side > 0 else w * 1.2), loop.vert.co.y)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        mesh = bpy.data.meshes.new("pillow")
        bm.to_mesh(mesh)
        bm.free()
        thing = bpy.data.objects.new("pillow", mesh)
        bpy.context.scene.collection.objects.link(thing)
        thing.location, thing.rotation_euler = at, rot
        cloth = thing.modifiers.new("cloth", "CLOTH")
        s = cloth.settings
        s.quality = 8
        s.mass = 0.25
        s.tension_stiffness = s.compression_stiffness = 25
        s.shear_stiffness = 8
        s.bending_stiffness = 0.6
        s.use_pressure = True
        s.uniform_pressure_force = pressure * loft
        s.shrink_min = 0.0
        s.effector_weights.gravity = 1.0 if colliders else 0.0
        simulate(thing, colliders, 45)
        # To the height asked for, whatever the air did.
        zs = [v.co.z for v in thing.data.vertices]
        k = h / max(1e-6, max(zs) - min(zs)) if not colliders else 1
        for v in thing.data.vertices:
            v.co.z *= k
        world = thing.matrix_world.copy() if colliders else Matrix.LocRotScale(Vector(at), Euler(rot), None)
        thing.data.transform(world)
        thing.matrix_world = Matrix()
        return self.add(thing, mat, smooth=180)

    def drape(self, size, at, mat, colliders, cells=90, frames=70, thickness=0.006, stiff=1.0, mass=0.35, rot=0.0, crumple=0.0, seed=0, pins=None, shape=None):
        """A cloth dropped from `at` onto `colliders` (objects or parts)."""
        w, d = size
        rng = random.Random(seed)
        waves = [(rng.uniform(4, 11), rng.uniform(4, 11), rng.uniform(0, 7)) for _ in range(5)]
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("grain")
        rows = max(8, round(cells * d / w))
        points = []
        for j in range(rows + 1):
            for i in range(cells + 1):
                x, y = (i / cells - 0.5) * w, (j / rows - 0.5) * d
                z = sum(math.sin(a * x + b * y + c) for a, b, c in waves) * crumple / 5
                points.append(bm.verts.new(shape(i / cells, j / rows) if shape else (x, y, z)))
        for j in range(rows):
            for i in range(cells):
                a = j * (cells + 1) + i
                f = bm.faces.new([points[a], points[a + 1], points[a + cells + 2], points[a + cells + 1]])
                for loop, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    loop[layer].uv = (u / cells * w, v / rows * d)
        mesh = bpy.data.meshes.new("cloth")
        bm.to_mesh(mesh)
        bm.free()
        thing = bpy.data.objects.new("cloth", mesh)
        bpy.context.scene.collection.objects.link(thing)
        thing.location = at
        thing.rotation_euler = (0, 0, rot)
        cloth = thing.modifiers.new("cloth", "CLOTH")
        s = cloth.settings
        s.quality = 9
        s.mass = mass
        s.tension_stiffness = s.compression_stiffness = 18 * stiff
        s.shear_stiffness = 6 * stiff
        s.bending_stiffness = 0.6 * stiff
        s.air_damping = 1.5
        cloth.collision_settings.distance_min = 0.008
        if pins:
            group = thing.vertex_groups.new(name="pin")
            for v in range(len(mesh.vertices)):
                i, j = v % (cells + 1), v // (cells + 1)
                weight = pins(i / cells, j / rows)
                if weight:
                    group.add([v], weight, "REPLACE")
            s.vertex_group_mass = "pin"
        cloth.collision_settings.use_self_collision = True
        cloth.collision_settings.self_distance_min = 0.006
        simulate(thing, colliders, frames)
        thing.data.transform(thing.matrix_world)
        thing.matrix_world = Matrix()
        part = self.add(thing, mat, smooth=180)
        if thickness:
            self.thicken(part, thickness)
        return part

    # --- finishing -------------------------------------------------------
    def finish(self, keep=None):
        """Join the parts and pack the light page. `keep`: share of faces for heavy cloth."""
        for part in self.parts:
            if keep and len(part.data.polygons) > 3000:
                fewer = part.modifiers.new("fewer", "DECIMATE")
                fewer.ratio = keep
                apply(part)
        self.unseen()
        bpy.ops.object.select_all(action="DESELECT")
        for part in self.parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        if len(self.parts) > 1:
            bpy.ops.object.join()
        thing = bpy.context.view_layer.objects.active
        thing.name = thing.data.name = self.name
        for layer in [l.name for l in thing.data.uv_layers if l.name not in ("grain", "light")]:
            thing.data.uv_layers.remove(thing.data.uv_layers[layer])
        # Faces keep crisp planes and rounded edges.
        normals = thing.modifiers.new("normals", "WEIGHTED_NORMAL")
        normals.keep_sharp = True
        apply(thing)
        thing.data.uv_layers.active = thing.data.uv_layers["light"]
        area = sum(p.area for p in thing.data.polygons)
        side = DENSITY * math.sqrt(area / 0.6)
        # A gap round every island: many small ones would be all gap.
        islands = len(mesh_linked_uv_islands(thing.data))
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="FRACTION", margin=min(3 / side, 0.12 / math.sqrt(islands)), shape_method="AABB")
        bpy.ops.object.mode_set(mode="OBJECT")
        thing.data.uv_layers.active = thing.data.uv_layers["grain"]
        thing.data.uv_layers["grain"].active_render = True
        thing.data.color_attributes.active_color = thing.data.color_attributes["tone"]
        self.object = thing
        self.area = area
        return self


    def unseen(self):
        """Drop the faces nobody can see, and give the hardly seen a smaller
        share of the light page."""
        points, polygons = [], []
        for part in self.parts:
            # You see to the bottom of a bowl of water.
            if MATERIALS[part.data.materials[0].name].get("opacity", 1) < 1:
                continue
            base = len(points)
            points += [v.co.copy() for v in part.data.vertices]
            for polygon in part.data.polygons:
                polygons.append([base + i for i in polygon.vertices])
        tree = BVHTree.FromPolygons(points, polygons)
        low = min(p.z for p in points)
        back = max(p.y for p in points) if self.name in WALLED else None
        rng = random.Random(1)
        sky = []
        while len(sky) < 28:
            v = Vector([rng.gauss(0, 1) for _ in range(3)])
            sky.append(v.normalized())

        def open_share(at, normal):
            seen = 0
            ways = [normal * 1.05 + ray for ray in sky]
            # Low on the floor, a bulge is seen by looking along the boards.
            if Vector(normal.xy).length > 0.13:
                ways.append(Vector((*normal.xy.normalized(), 0.12)))
            for way in ways:
                way = way.normalized()
                start = at + normal * 0.0008
                reach = 0.22
                hit = tree.ray_cast(start, way, reach)[0]
                blocked = hit is not None
                if not blocked and low > -0.002 and way.z < 0:
                    blocked = (start.z - low) / -way.z < reach * 0.4
                if not blocked and back is not None and way.y > 0:
                    blocked = (back - start.y) / way.y < reach * 0.4
                seen += not blocked
            return seen / len(ways)

        for part in list(self.parts):
            mesh = part.data
            groups = {}
            hidden = []
            lining = mesh.attributes.get("lining")
            # A cloth of one layer is seen from behind as well. `whole` keeps
            # what shows only in slivers: under a weave, down a gap.
            # Books are two-sided for the opposite reason: a buried cover can go,
            # and the sliver of it above its neighbour shows the other cover.
            name = mesh.materials[0].name
            if (MATERIALS[name].get("twoSided") and name != "books") or part.get("whole"):
                if lining:
                    mesh.attributes.remove(lining)
                continue
            for polygon in mesh.polygons:
                share = open_share(polygon.center, polygon.normal)
                if share == 0 and polygon.area > 1e-7:
                    # Big faces may show at a corner, or only as a rim round
                    # what stands on them: ask along the edges too.
                    ends = [mesh.vertices[i].co for i in polygon.vertices]
                    ends += [(p + q) / 2 for p, q in zip(ends, ends[1:] + ends[:1])]
                    near = (0.06,) if name == "books" else (0.06, 0.012)
                    corners = [p.lerp(polygon.center, k) for k in near for p in ends]
                    share = max(open_share(c, polygon.normal) for c in corners)
                if share == 0:
                    hidden.append(polygon.index)
                n = max(range(3), key=lambda k: abs(polygon.normal[k]))
                key = (n, polygon.normal[n] > 0) if part.get("boxed") else lining.data[polygon.index].value if lining else 0
                groups.setdefault(key, []).append((polygon, share))
            light = mesh.uv_layers["light"].data
            for faces in groups.values():
                area = sum(p.area for p, _ in faces) or 1
                mean = sum(p.area * s for p, s in faces) / area
                k = 1 if mean > 0.4 else 0.6 if mean > 0.15 else 0.35
                if k < 1:
                    for polygon, _ in faces:
                        for i in polygon.loop_indices:
                            light[i].uv = light[i].uv * k
            if lining:
                mesh.attributes.remove(lining)
            if len(hidden) == len(mesh.polygons):
                self.parts.remove(part)
                bpy.data.objects.remove(part)
            elif hidden:
                bm = bmesh.new()
                bm.from_mesh(mesh)
                bm.faces.ensure_lookup_table()
                bmesh.ops.delete(bm, geom=[bm.faces[i] for i in hidden], context="FACES")
                bm.to_mesh(mesh)
                bm.free()


def project(bm, grain):
    """Metres, each face laid flat along its nearest axis, U along the grain."""
    layer = bm.loops.layers.uv.get("grain") or bm.loops.layers.uv.new("grain")
    bm.normal_update()
    for face in bm.faces:
        n = max(range(3), key=lambda k: abs(face.normal[k]) - (0.001 if k == grain else 0))
        rest = [k for k in range(3) if k != n]
        u = grain if grain in rest else rest[0]
        v = next(k for k in rest if k != u)
        flip = 1 if face.normal[n] > 0 else -1
        for loop in face.loops:
            # Opposite sides never share a place, or they would count as one island.
            loop[layer].uv = (loop.vert.co[u], loop.vert.co[v] * flip + n * 0.013)


def split(thing, before):
    """The lining and hem a thickness added: a page of light of their own,
    not the one the face already lies on."""
    mesh = thing.data
    lining = mesh.attributes.get("lining") or mesh.attributes.new("lining", "INT", "FACE")
    light = mesh.uv_layers["light"].data if "light" in mesh.uv_layers else None
    wide = max((spot.uv[0] for spot in light), default=0) + 0.1 if light else 0
    for polygon in mesh.polygons:
        # The rim, last of the three, is a line on the map: it stays with the
        # face it edges, or it would show the lining's dark.
        if not before <= polygon.index < 2 * before:
            continue
        lining.data[polygon.index].value = 1
        if light:
            for i in polygon.loop_indices:
                light[i].uv = (light[i].uv[0] + wide, light[i].uv[1])


def apply(thing):
    """Bake every modifier into the mesh."""
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(thing.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    thing.modifiers.clear()
    old, thing.data = thing.data, mesh
    bpy.data.meshes.remove(old)


def simulate(thing, colliders, frames):
    scene = bpy.context.scene
    for c in colliders:
        if "collision" not in c.modifiers:
            c.modifiers.new("collision", "COLLISION")
            c.collision.thickness_outer = 0.006
            c.collision.cloth_friction = 12
    scene.frame_start, scene.frame_end = 1, frames
    thing.modifiers[0].point_cache.frame_start = 1
    thing.modifiers[0].point_cache.frame_end = frames
    for frame in range(1, frames + 1):
        scene.frame_set(frame)
    apply(thing)
    for c in colliders:
        c.modifiers.remove(c.modifiers["collision"])
    scene.frame_set(1)
