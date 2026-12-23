"""Cloth and stuffing for the soft furniture: what kit.py has no use for.

Everything is simulated coarse, the way cloth falls, and thinned to a count of
triangles afterwards. `kit.finish()` then drops what nobody can see.
"""

import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc


def rounded(x, y, w, d, r):
    """Pull a square corner of a w x d sheet in to a radius."""
    a, b = abs(x) - (w / 2 - r), abs(y) - (d / 2 - r)
    if a <= 0 or b <= 0:
        return x, y
    k = max(a, b) / math.hypot(a, b)
    return math.copysign(w / 2 - r + a * k, x), math.copysign(d / 2 - r + b * k, y)


def thing(bm, name="cloth"):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    made = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(made)
    return made


def fall(kit, cloth, colliders=(), frames=50, gap=0.006, own=0.0, mass=0.3, stretch=25, bend=0.5, damp=2.0,
         pressure=0.0, flat=None, gravity=1.0, moving=(), friction=12, shrink=None, quality=9, pins=None):  # fmt: skip
    """Let `cloth` fall on `colliders`. `flat`: vertices the air does not push.
    `moving` collide too, with keys of their own (a head, a hand)."""
    for c in colliders:
        c.modifiers.new("collision", "COLLISION")
        c.collision.thickness_outer = 0.004
        c.collision.cloth_friction = friction
    s = cloth.modifiers.new("cloth", "CLOTH")
    k = s.settings
    k.quality, k.mass, k.air_damping = quality, mass, damp
    k.tension_stiffness = k.compression_stiffness = stretch
    k.shear_stiffness = stretch / 3
    k.bending_stiffness = bend
    k.effector_weights.gravity = gravity
    if pressure:
        k.use_pressure, k.uniform_pressure_force = True, pressure
        if flat:
            group = cloth.vertex_groups.new(name="air")
            group.add([i for i in range(len(cloth.data.vertices)) if i not in flat], 1, "REPLACE")
            k.vertex_group_pressure = "air"
    if shrink:
        group = cloth.vertex_groups.new(name="shrink")
        for i, amount in shrink.items():
            group.add([i], amount, "REPLACE")
        k.vertex_group_shrink = "shrink"
        k.shrink_min, k.shrink_max = 0, 1
    if pins:
        group = cloth.vertex_groups.new(name="pin")
        group.add(list(pins), 1, "REPLACE")
        k.vertex_group_mass = "pin"
    hit = s.collision_settings
    hit.distance_min, hit.use_collision = gap, bool(colliders or moving)
    hit.use_self_collision, hit.self_distance_min = own > 0, own or 0.005
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    s.point_cache.frame_start, s.point_cache.frame_end = 1, frames
    for frame in range(1, frames + 1):
        scene.frame_set(frame)
    kit.apply(cloth)
    for c in colliders:
        c.modifiers.remove(c.modifiers["collision"])
    scene.frame_set(1)
    cloth.data.transform(cloth.matrix_world)
    cloth.matrix_world = Matrix()
    return cloth


def head(size, at, press, start=8, end=40):
    """Something round that leans into a cushion and is gone from the picture."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    ball = thing(bm, "head")
    ball.modifiers.new("collision", "COLLISION")
    ball.collision.thickness_outer = 0.006
    ball.collision.cloth_friction = 6
    for frame, where in ((1, at), (start, at), (end, Vector(at) + Vector(press)), (400, Vector(at) + Vector(press))):
        ball.location = where
        ball.keyframe_insert("location", frame=frame)
    return ball


def cushion(kit, asset, size, mat, at, rot=(0, 0, 0), corner=0.05, flange=0.0, piping=None, cells=34, air=9.0,
            colliders=(), heads=(), frames=46, tris=1200, bend=0.35, stretch=30, mass=0.35, seed=0, gravity=1.0,
            slack=1.05, fold=0.0):  # fmt: skip
    """Two covers sewn together and filled, dropped where it lies. `flange` is
    the flat border of an Oxford case; `piping` the material of a cord in the seam."""
    w, d = size[0] * slack, size[1] * slack
    fat = size[2]
    rng = random.Random(seed)
    waves = [(rng.uniform(9, 26), rng.uniform(9, 26), rng.uniform(0, 6)) for _ in range(5)]
    rows = max(8, round(cells * d / w))
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    sides = []
    for side in (1, -1):
        grid = []
        for j in range(rows + 1):
            for i in range(cells + 1):
                x, y = rounded((i / cells - 0.5) * w, (j / rows - 0.5) * d, w, d, corner)
                edge = min(i, cells - i) / cells * w, min(j, rows - j) / rows * d
                rim = min(edge) < 1e-6
                if rim and side < 0:
                    grid.append(sides[0][len(grid)])
                    continue
                # Start already full, so the air has little left to do.
                full = min(1, min(edge) / (min(w, d) * 0.4))
                z = side * fat * 0.5 * math.sin(full * math.pi / 2)
                z += 0.004 * sum(math.sin(a * x + b * y * side + c) for a, b, c in waves) / 2 * (not rim)
                grid.append(bm.verts.new((x, y, z)))
        for j in range(rows):
            for i in range(cells):
                k = j * (cells + 1) + i
                four = [k, k + 1, k + cells + 2, k + cells + 1][::side]
                f = bm.faces.new([grid[n] for n in four])
                for loop, n in zip(f.loops, four):
                    u, v = (n % (cells + 1) / cells - 0.5) * w, (n // (cells + 1) / rows - 0.5) * d
                    loop[layer].uv = (u * side + (0 if side > 0 else w * 1.3), v)
        sides.append(grid)
    order = [k for k in range(cells)] + [j * (cells + 1) + cells for j in range(rows)]
    order += [rows * (cells + 1) + cells - k for k in range(cells)] + [(rows - j) * (cells + 1) for j in range(rows)]
    rim = [sides[0][k] for k in order]
    bm.verts.index_update()
    seam = [v.index for v in rim]
    border = set()
    if flange:
        last = rim
        for ring in (0.5, 1.0):
            fresh = []
            for v in rim:
                x, y = v.co.x * (1 + 2 * flange * ring / w), v.co.y * (1 + 2 * flange * ring / d)
                fresh.append(bm.verts.new((x, y, 0.003 * math.sin(40 * x + 31 * y))))
            for k in range(len(rim)):
                n = (k + 1) % len(rim)
                f = bm.faces.new([last[k], fresh[k], fresh[n], last[n]])
                for loop in f.loops:
                    loop[layer].uv = (loop.vert.co.x + w * 2.7, loop.vert.co.y)
            last = fresh
        bm.verts.index_update()
        border = set(range(len(bm.verts) - 2 * len(rim), len(bm.verts)))
    case = thing(bm, "cushion")
    case.location, case.rotation_euler = at, rot
    fall(kit, case, colliders, frames, mass=mass, stretch=stretch, bend=bend, pressure=air, flat=border,
         gravity=gravity, moving=heads, own=0.004 if fold else 0)  # fmt: skip
    for h in heads:
        bpy.data.objects.remove(h)
    line = [case.data.vertices[k].co.copy() for k in seam]
    middle = sum(line, Vector()) / len(line)
    asset.add(case, mat, smooth=180)
    if flange:
        # The border is cloth on both sides, with a hem.
        before = len(case.data.polygons)
        rimmed = case.data
        edge = [p.index for p in rimmed.polygons if all(v in border or v in seam for v in p.vertices) and any(v in border for v in p.vertices)]
        bm = bmesh.new()
        bm.from_mesh(rimmed)
        bm.faces.ensure_lookup_table()
        back = bmesh.ops.duplicate(bm, geom=[bm.faces[i] for i in edge])["geom"]
        faces = [g for g in back if isinstance(g, bmesh.types.BMFace)]
        bmesh.ops.reverse_faces(bm, faces=faces)
        bm.normal_update()
        for v in {v for f in faces for v in f.verts}:
            v.co += v.normal * 0.0022
        light = bm.loops.layers.uv.get("light")
        for f in faces:
            for loop in f.loops:
                loop[light].uv.x += w * 1.6
        bm.to_mesh(rimmed)
        bm.free()
        del before
    shade(case, 0.05, 0.3)
    thin(kit, case, tris)
    if piping:
        # Every seam point sits proud of the cover by half the cord.
        cord(asset, [p + (p - middle).normalized() * 0.001 for p in line], 0.0032, piping, every=2, closed=True)
    return case


def cord(asset, points, radius, mat, sides=5, every=1, closed=False):
    """A cord along points already close together: far lighter than kit.tube."""
    points = [Vector(p) for p in points[::every]]
    count = len(points)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    rings, run = [], [0.0]
    side = None
    for k, p in enumerate(points):
        before = points[k - 1] if k or closed else p
        after = points[(k + 1) % count] if k < count - 1 or closed else p
        way = (after - before).normalized()
        side = (side - way * side.dot(way)).normalized() if side else way.orthogonal().normalized()
        up = way.cross(side)
        rings.append([bm.verts.new(p + (side * math.cos(t) + up * math.sin(t)) * radius) for t in (i * math.tau / sides for i in range(sides))])
        if k:
            run.append(run[-1] + (p - points[k - 1]).length)
    if closed:
        run.append(run[-1] + (points[0] - points[-1]).length)
    for k in range(count if closed else count - 1):
        n = (k + 1) % count
        for i in range(sides):
            j = (i + 1) % sides
            f = bm.faces.new([rings[k][i], rings[k][j], rings[n][j], rings[n][i]])
            for loop, (u, v) in zip(f.loops, ((k, i), (k, i + 1), (k + 1, i + 1), (k + 1, i))):
                loop[layer].uv = (run[u], v / sides * math.tau * radius)
    if not closed:
        for ring in (rings[0][::-1], rings[-1]):
            f = bm.faces.new(ring)
            for loop in f.loops:
                loop[layer].uv = (loop.vert.co.x, loop.vert.co.y)
    return asset.add(bm, mat, grain=None, smooth=180)


def thin(kit, part, triangles):
    """Fewer triangles where the cloth is calm."""
    count = sum(len(p.vertices) - 2 for p in part.data.polygons)
    if count > triangles:
        fewer = part.modifiers.new("fewer", "DECIMATE")
        fewer.ratio = triangles / count
        kit.apply(part)
        for polygon in part.data.polygons:
            polygon.use_smooth = True
    return part


def tone(part, shade_of):
    """Multiply the kit's grey vertex colour: `shade_of(vertex) -> 0..1.2`."""
    layer = part.data.color_attributes["tone"].data
    for v in part.data.vertices:
        k = min(1, layer[v.index].color[0] * shade_of(v))
        layer[v.index].color = (k, k, k, 1)


def shade(part, reach, strength):
    """Darken the folds: a crease finer than the light map still has to read."""
    mesh = part.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices for p in mesh.polygons])
    rng = random.Random(4)
    ways = [Vector([rng.gauss(0, 1) for _ in range(3)]).normalized() for _ in range(18)]

    def open_to(v):
        hits = 0.0
        for way in ways:
            ray = (v.normal * 1.02 + way).normalized()
            found = tree.ray_cast(v.co + v.normal * 0.0015, ray, reach)[3]
            if found is not None:
                hits += 1 - found / reach
        return 1 - strength * min(1, 2.2 * hits / len(ways))

    tone(part, open_to)


def pose(part, at=(0, 0, 0), rot=(0, 0, 0)):
    part.data.transform(Matrix.LocRotScale(Vector(at), Euler(rot), None))
    return part


def rounded_box(size, at, r, cuts):
    """A box of even squares with round edges, to press and pad."""
    half = Vector(size) / 2
    inner = Vector([h - r for h in half])
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    made = {}

    def corner(n, side, a, b):
        p = Vector()
        p[n], p[(n + 1) % 3], p[(n + 2) % 3] = side * half[n], a, b
        key = tuple(round(c, 5) for c in p)
        if key not in made:
            q = Vector([max(-i, min(i, c)) for c, i in zip(p, inner)])
            made[key] = bm.verts.new(q + (p - q).normalized() * r + Vector(at))
        return made[key]

    for n in range(3):
        u, v = (n + 1) % 3, (n + 2) % 3

        def steps(k):
            # Three rings of the rounding, then even squares.
            ends = [0, 0.3 * r, r]
            flat = [r + (size[k] - 2 * r) * i / cuts[k] for i in range(1, cuts[k])]
            return [c - half[k] for c in ends + flat + [size[k] - e for e in ends[::-1]]]

        us, vs = steps(u), steps(v)
        for side in (1, -1):
            for i in range(len(us) - 1):
                for j in range(len(vs) - 1):
                    four = [(us[i], vs[j]), (us[i + 1], vs[j]), (us[i + 1], vs[j + 1]), (us[i], vs[j + 1])][::side]
                    f = bm.faces.new([corner(n, side, *c) for c in four])
                    for loop, c in zip(f.loops, four):
                        # Cloth runs up and across on every side.
                        flat = (c[1], c[0]) if n == 1 else c
                        loop[layer].uv = (flat[0] * side + n * 3, flat[1] + (0 if side > 0 else 3))
    bm.normal_update()
    return bm


def press(part, by):
    """Move every vertex along its normal by `by(position, normal)`."""
    mesh = part.data
    moves = [(v, v.normal * by(v.co, v.normal)) for v in mesh.vertices]
    for v, move in moves:
        v.co += move
    mesh.update()
    return part


def bare(parts, around=(), rays=56, rings=1, floor=0.0):
    """Drop the faces no eye in the room can reach past `around` and each
    other, before thinning, so the triangles go where they show."""
    points, polygons = [], []
    for part in (*parts, *around):
        base = len(points)
        points += [v.co.copy() for v in part.data.vertices]
        polygons += [[base + i for i in p.vertices] for p in part.data.polygons]
    tree = BVHTree.FromPolygons(points, polygons)
    golden = math.pi * (3 - math.sqrt(5))
    ways = []
    for k in range(rays * 2):
        z = 1 - (k + 0.5) / rays
        ways.append(Vector((math.sqrt(1 - z * z) * math.cos(k * golden), math.sqrt(1 - z * z) * math.sin(k * golden), z)))
    for part in parts:
        mesh = part.data
        seen = set()
        for p in mesh.polygons:
            start = p.center + p.normal * 0.0012
            for way in ways:
                if way.dot(p.normal) < 0.03 or (way.z < 0 and (start.z - floor) / -way.z < 0.45):
                    continue
                if tree.ray_cast(start, way, 4)[0] is None:
                    seen.update(p.vertices)
                    break
        for _ in range(rings):
            seen |= {i for p in mesh.polygons if any(i in seen for i in p.vertices) for i in p.vertices}
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(v.index in seen for v in f.verts)], context="FACES")
        bm.to_mesh(mesh)
        bm.free()


def fringe(asset, roots, mat, length=0.06, radius=0.003, seed=0, sides=3):
    """Twisted ends: `roots` are (point, way out of the cloth)."""
    bends = ((0, 0.8), (0.55, 1.1), (1, 0.55))
    rng = random.Random(seed)
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("grain")
    for root, way in roots:
        root, way = Vector(root), Vector(way).normalized()
        across = way.orthogonal().normalized()
        up = way.cross(across)
        lean = (across * rng.uniform(-1, 1) + up * rng.uniform(-1, 1)) * length * 0.14
        far = length * rng.uniform(0.86, 1.08)
        rings = []
        for t, fat in bends:
            at = root + way * far * t + lean * t * t
            turn = t * 1.2
            rings.append([bm.verts.new(at + (across * math.cos(a + turn) + up * math.sin(a + turn)) * radius * fat) for a in (i * math.tau / sides for i in range(sides))])
        for k in range(len(rings) - 1):
            for i in range(sides):
                j = (i + 1) % sides
                f = bm.faces.new([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]])
                for loop, (u, v) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                    loop[layer].uv = (v * far / 2, u * radius * 2)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return asset.add(bm, mat, grain=None, smooth=180)


def islands(mesh, faces=None, limit=62, crumb=0.004):
    """Cut a surface into sensible pieces for the light map: each grows over
    its neighbours while they face much the same way, and a crumb joins the
    piece it shares most edge with. Returns lists of face numbers."""
    import heapq

    chosen = set(range(len(mesh.polygons)) if faces is None else faces)
    around = {}
    for i in chosen:
        for key in mesh.polygons[i].edge_keys:
            around.setdefault(key, []).append(i)
    beside = {i: [] for i in chosen}
    for (a, b), pair in around.items():
        size = (mesh.vertices[a].co - mesh.vertices[b].co).length
        for i in pair:
            beside[i] += [(j, size) for j in pair if j != i]
    normal = [p.normal.copy() for p in mesh.polygons]
    area = [p.area for p in mesh.polygons]
    whole = sum(area[i] for i in chosen)
    owner, groups, means = {}, [], []
    near, far = math.cos(math.radians(limit)), math.cos(math.radians(84))
    for seed in sorted(chosen, key=lambda i: -area[i]):
        if seed in owner:
            continue
        mine, mean, queue = [], normal[seed] * area[seed], [(0.0, seed)]
        me = len(groups)
        while queue:
            _, i = heapq.heappop(queue)
            if i in owner or normal[i].dot(mean.normalized()) < near:
                continue
            owner[i] = me
            mine.append(i)
            mean = mean + normal[i] * area[i]
            for j, _ in beside[i]:
                if j not in owner:
                    heapq.heappush(queue, (1 - normal[j].dot(mean.normalized()), j))
        groups.append(mine)
        means.append(mean)
    for me in sorted(range(len(groups)), key=lambda g: means[g].length):
        if sum(area[i] for i in groups[me]) > crumb * whole:
            continue
        shared = {}
        for i in groups[me]:
            for j, size in beside[i]:
                if owner[j] != me:
                    shared[owner[j]] = shared.get(owner[j], 0) + size
        for other in sorted(shared, key=lambda g: -shared[g]):
            if all(normal[i].dot(means[other].normalized()) > far for i in groups[me]):
                for i in groups[me]:
                    owner[i] = other
                groups[other] += groups[me]
                groups[me] = []
                break
    return [g for g in groups if g]


def flatten(mesh, groups, layers=("grain", "light")):
    """Lay each group flat from its own front, in metres, all apart."""
    along = 0.0
    for group in groups:
        n = sum((mesh.polygons[i].normal * mesh.polygons[i].area for i in group), Vector())
        n = n.normalized() if n.length > 1e-9 else mesh.polygons[group[0]].normal
        # Up the piece is up the cloth.
        up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
        u = up.cross(n).normalized()
        v = n.cross(u)
        loops = [k for i in group for k in mesh.polygons[i].loop_indices]
        flat = [(mesh.vertices[mesh.loops[k].vertex_index].co.dot(u), mesh.vertices[mesh.loops[k].vertex_index].co.dot(v)) for k in loops]
        low = min(a for a, _ in flat), min(b for _, b in flat)
        for name in layers:
            data = mesh.uv_layers[name].data
            for k, (a, b) in zip(loops, flat):
                data[k].uv = (a - low[0] + along, b - low[1])
        along += max(a for a, _ in flat) - low[0] + 0.05


def page(kit, asset, most=70, thin=0.03):
    """Lay the finished light page again for a piece of many scraps. kit.finish()
    keeps a margin round every island, and past a hundred of them the margins
    are the whole page. Here the big panels share it; cords, tassels and crumbs
    take their light from the panel they lie on."""
    thing = asset.object
    mesh = thing.data
    light = mesh.uv_layers["light"].data
    parent = list(range(len(mesh.polygons)))

    def top(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # Faces that share an edge of the grain are one panel.
    grain = mesh.uv_layers["grain"].data
    spots = {}
    for p in mesh.polygons:
        for k in p.loop_indices:
            key = (mesh.loops[k].vertex_index, round(grain[k].uv.x, 5), round(grain[k].uv.y, 5))
            parent[top(p.index)] = top(spots.setdefault(key, p.index))
    groups = {}
    for p in mesh.polygons:
        groups.setdefault(top(p.index), []).append(p)

    def width(faces):
        # Area over length squared, unrolled: near 1 for a square, next to nothing for a cord.
        co = [grain[k].uv for p in faces for k in p.loop_indices]
        long = sum((max(c[n] for c in co) - min(c[n] for c in co)) ** 2 for n in range(2))
        return sum(p.area for p in faces) / max(long, 1e-12)

    order = sorted(groups.values(), key=lambda faces: -sum(p.area for p in faces))
    panels = [faces for faces in order if width(faces) > thin][:most]
    chosen = [p.index for faces in panels for p in faces]
    kept = set(chosen)
    # The crushed page has lost its precision: start from the grain, in metres.
    for p in mesh.polygons:
        p.select = p.index in kept
        for k in p.loop_indices:
            light[k].uv = grain[k].uv
    mesh.uv_layers.active = mesh.uv_layers["light"]
    bpy.ops.object.select_all(action="DESELECT")
    thing.select_set(True)
    bpy.context.view_layer.objects.active = thing
    side = kit.DENSITY * math.sqrt(asset.area / 0.6)
    # By face and without sync, or "all" is every scrap again.
    modes = bpy.context.tool_settings
    before, modes.mesh_select_mode = tuple(modes.mesh_select_mode), (False, False, True)
    sync, modes.use_uv_select_sync = modes.use_uv_select_sync, False
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="FRACTION", margin=min(0.02, 1.5 / side), shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    modes.mesh_select_mode, modes.use_uv_select_sync = before, sync
    mesh.uv_layers.active = mesh.uv_layers["grain"]
    light = mesh.uv_layers["light"].data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [mesh.polygons[i].vertices for i in chosen])
    for p in mesh.polygons:
        if p.index in kept:
            continue
        # One spot for the whole face, so baking it writes over nothing.
        at, _, n, _ = tree.find_nearest(p.center)
        under = mesh.polygons[chosen[n]]
        share = poly_3d_calc([mesh.vertices[i].co for i in under.vertices], at)
        spot = sum((light[k].uv * s for k, s in zip(under.loop_indices, share)), Vector((0, 0)))
        for k in p.loop_indices:
            light[k].uv = spot
    part = sum(mesh.polygons[i].area for i in chosen) / sum(p.area for p in mesh.polygons)
    print(f"{asset.name}: light page of {len(panels)} panels, {part:.0%} of its surface")
    return asset
