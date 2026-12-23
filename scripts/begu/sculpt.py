# Begu: rounder forms, toes, eyes and a coat plan, from the Quaternius husky.
# blender -b --factory-startup -P sculpt.py -- original.glb out.json
import bpy, sys, bmesh, json, math, random
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
src, out = sys.argv[sys.argv.index('--')+1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
o = bpy.data.objects['Cube']; arm = [a for a in bpy.data.objects if a.type == 'ARMATURE'][0]
W = o.matrix_world.copy()
bones = [g.name for g in o.vertex_groups]
Bi = {b: i for i, b in enumerate(bones)}
B = {b.name: np.array(arm.matrix_world @ b.head_local) for b in arm.data.bones}
bm = bmesh.new(); bm.from_mesh(o.data)
bm.transform(W)                       # x left/right, y front is negative, z up
if W.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=.7, angle_shape_threshold=.7, cmp_materials=True)
dl = bm.verts.layers.deform.verify()
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
gauss = lambda x, s: np.exp(-(x/s)**2)

def weights():
    w = np.zeros((len(bm.verts), len(bones)))
    for i, v in enumerate(bm.verts):
        for g, x in v[dl].items(): w[i, g] = x
    return w / np.maximum(w.sum(1, keepdims=True), 1e-6)
def group(w, *names): return w[:, [i for i, b in enumerate(bones) if any(b.startswith(n) for n in names)]].sum(1)
def co(): return np.array([v.co for v in bm.verts])
def put(p):
    for v, q in zip(bm.verts, p): v.co = q

TOP = co()[:, 2].max()
HB = B['Head']
def head(p):                          # a broader, bigger head
    q = (p - HB); q = q * np.array([1.15, 1.1, 1.13])
    # shorter, deeper muzzle
    f = ss(-.2, -.6, q[..., 1]); q[..., 1] = np.where(q[..., 1] < -.2, -.2 + (q[..., 1]+.2)*.93, q[..., 1])
    q[..., 0] *= 1 - .09*f
    return q + HB
TAIL = np.array([B[f'Tail{i}'] for i in range(1, 7)] + [B['Tail6'] + (0, -.12, .22)])
def near(p, line):                    # closest point on a polyline
    best = np.full(len(p), 1e9); q = np.zeros_like(p); t_ = np.zeros(len(p)); d_ = np.zeros_like(p)
    for i in range(len(line)-1):
        a, b = line[i], line[i+1]; ab = b-a
        t = np.clip(((p-a)@ab)/(ab@ab), 0, 1); c = a+t[:, None]*ab
        d = np.linalg.norm(p-c, axis=1); m = d < best
        best[m] = d[m]; q[m] = c[m]; t_[m] = i+t[m]; d_[m] = ab/np.linalg.norm(ab)
    return q, best, t_/(len(line)-1), d_

# --- the cage -------------------------------------------------------------
w = weights(); p = co(); p0 = p.copy()
wh = group(w, 'Head', 'Ear'); wear = group(w, 'Ear'); wtail = group(w, 'Tail'); wneck = group(w, 'Neck')
legs = group(w, 'FrontUpper', 'FrontLower', 'BackUpper', 'BackLower', 'IK', 'FF')
paw = group(w, 'FF', 'IK')
torso = np.clip(1-wh-wtail-legs, 0, 1)
# deep chest, level belly, a little width
d = gauss(p[:, 1]+.62, .62)*ss(1.75, 1.25, p[:, 2])*torso
p[:, 2] -= .17*d
p[:, 2] -= .06*gauss(p[:, 1]-.25, .5)*ss(1.75, 1.45, p[:, 2])*torso
p[:, 0] *= 1 + .10*torso*gauss(p[:, 1]+.4, .9)
# neck: thick, set into the shoulders
q, _, t, _ = near(p, np.array([B['Torso3'], B['Neck1'], B['Neck2'], B['Neck3'], HB]))
k = np.clip(wneck+.4*w[:, Bi['Torso3']], 0, 1)*ss(0, .35, t)
p += (p-q)*np.array([.26, .18, .18])*k[:, None]
# tail: a brush, not a whip
q, _, t, _ = near(p, TAIL)
p += (p-q)*(wtail*(.6+.95*np.sin(np.pi*np.clip(t*.9+.1, 0, 1))))[:, None]
# legs: rounder bone, bigger feet
for s in 'LR':
    for line, g in ((['FrontUpperLeg', 'FrontLowerLeg', 'IKFrontLeg', 'FF'], 'Front'), (['BackUpperLeg', 'BackLowerLeg', 'IKBackLeg', 'FFB'], 'Back')):
        side = p0[:, 0] > 0 if s == 'L' else p0[:, 0] < 0
        q, _, t, _ = near(p, np.array([B[f'{b}.{s}'] for b in line]))
        m = np.where(side & ((p0[:, 1] < 0) == (g == 'Front')), 1, 0)*legs*ss(1.15, .75, p[:, 2])
        ax = np.array([.16, .10, 0])
        p += (p-q)*ax*m[:, None]
# head and ears
p = p*(1-wh[:, None]) + head(p)*wh[:, None]
base = head(np.array([[.2, -1.75, 2.82], [-.2, -1.75, 2.82]]))
for i, sg in enumerate((1, -1)):
    m = (wear > .02) & (p0[:, 0]*sg > 0); r = p[m]-base[i]
    r[:, 0] = r[:, 0]*1.16-sg*.035*np.clip(r[:, 2]/.3, 0, 1); r[:, 1] *= 1.25; up = r[:, 2] > 0
    r[up, 2] *= .80
    p[m] = p[m]*(1-wear[m, None]) + (r+base[i])*wear[m, None]
put(p)

mat = np.array([[any(f.material_index == 0 for f in v.link_faces), all(f.material_index in (2, 3, 4) for f in v.link_faces)] for v in bm.verts], float)
bm.verts.index_update()
L = bm.verts.layers.float
dark = L.new('dark'); inear = L.new('inear'); isface = L.new('head')
for i, v in enumerate(bm.verts):
    n0 = sum(f.material_index == 0 for f in v.link_faces); v[dark] = n0/len(v.link_faces)
    v[inear] = float(wear[i] > .3 and n0 < len(v.link_faces)); v[isface] = wh[i]
# --- round it off ---------------------------------------------------------
me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free()
ob = bpy.data.objects.new('b', me); bpy.context.collection.objects.link(ob)
for b in bones: ob.vertex_groups.new(name=b)
def apply(kind, **kw):
    global me
    m = ob.modifiers.new('m', kind)
    for a, b in kw.items(): setattr(m, a, b)
    dg = bpy.context.evaluated_depsgraph_get()
    n = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear(); ob.data = n; me = n
apply('SUBSURF', levels=1, render_levels=1, subdivision_type='CATMULL_CLARK', use_limit_surface=False)
bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.verify()
L = bm.verts.layers.float; dark = L['dark']; inear = L['inear']; isface = L['head']
# the face carries fine markings: once more there
front = [e for e in bm.edges if all(v[isface] > .9 and v.co.y < -1.5 for v in e.verts)]
bmesh.ops.subdivide_edges(bm, edges=front, cuts=1, use_grid_fill=True, smooth=.6)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.verts.index_update(); bm.verts.ensure_lookup_table()
nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
def smooth(a, n, k=.5, mask=None):
    for _ in range(n):
        m = np.array([a[x].mean(0) for x in nb]); g = k if mask is None else k*mask
        a = a + (m-a)*(g if np.ndim(g) == 0 or a.ndim == 1 else g[:, None])
    return a
w = weights(); w = smooth(w, 2); p = co()
wh = group(w, 'Head', 'Ear'); wear = group(w, 'Ear'); wtail = group(w, 'Tail'); wneck = group(w, 'Neck')
legs = group(w, 'FrontUpper', 'FrontLower', 'BackUpper', 'BackLower', 'IK', 'FF')
hz = np.array([v[isface] for v in bm.verts])
soft = np.clip(1-wear*2, 0, 1)*np.where((hz > .6) & (p[:, 1] < -1.95), .35, 1)*ss(.06, .2, p[:, 2])
keep = p.copy(); p = smooth(p, 3, .5, soft); p = p + (keep-p).mean(0)*0
# smoothing shrinks: give the volume back along the normals
put(p); bm.normal_update(); n = np.array([v.normal for v in bm.verts])
p += n*np.clip(((keep-p)*n).sum(1), 0, .05)[:, None]*soft[:, None]*.6
# the same height as before, so his stride still matches his scale
lift = p[:, 2] > 2.95
p[lift, 2] = 2.95+(p[lift, 2]-2.95)*(TOP-2.95)/(p[:, 2].max()-2.95)
FLOOR = p0[:, 2].min(); p[:, 2] += FLOOR-p[:, 2].min()
up = p[:, 2] > 2.95; p[up, 2] = 2.95+(p[up, 2]-2.95)*(TOP-2.95)/(p[:, 2].max()-2.95)
put(p); bm.normal_update(); n = np.array([v.normal for v in bm.verts])
print('BODY', len(bm.verts), len(bm.faces), p.min(0), p.max(0))

# --- the coat plan --------------------------------------------------------
x, y, z = p.T; ax = abs(x)
G = lambda *names: group(w, *names)
D0 = smooth(np.array([v[dark] for v in bm.verts]), 3)
ear_in = np.array([v[inear] for v in bm.verts])
hq = (p-HB)/np.array([1.15, 1.1, 1.13])+HB      # face marks in the old head's measure
hx, hy, hz_ = abs(hq[:, 0]), hq[:, 1], hq[:, 2]
EYE0 = np.array([.158, -1.945, 2.690])
# dark (1) against white (0); .5 is the border
back = D0
thigh = G('BackLeg', 'BackShoulder', 'BackUpper')
line = 1.52 + .10*np.sin(y*2.2+.6)               # the flank's border, wavy
flank = np.clip(.5+(z-line)/.55 + .1*np.clip(n[:, 2], -1, 1), 0, 1)
body = np.clip(.45*D0+.6*flank, 0, 1)
body = np.maximum(np.where(D0 < .3, np.minimum(body, .42*D0/.3+.05), body), .85*ss(1.66, 1.86, z)*ss(.45, .7, y))
legd = np.clip(.5+(z-(np.where(y < 0, 1.08, .92)))/.5, 0, 1)*np.clip(D0*1.6, 0, 1)*(1-.35*ss(.2, -.8, n[:, 0]*np.sign(x)))
body = body*(1-ss(.25, .7, legs))+legd*ss(.25, .7, legs)
cap = 2.782+.092*gauss(hx-.135, .085)-.05*ss(.27, .36, hx)
face = np.clip(.5+(hz_-cap)/.16, 0, 1)
stripe = np.clip(1.05-hx/(.03+.10*ss(2.62, 2.84, hz_)), 0, 1)*ss(2.58, 2.70, hz_)
face = np.maximum(face, stripe)
# the cheek's edge: dark from ear to jaw behind the mask
face = np.maximum(face, np.clip(.5+(hy+1.66+.25*ss(2.5, 2.2, hz_))/.18, 0, 1)*ss(2.28, 2.5, hz_))
# a white brow over each eye
face = np.minimum(face, 1-.85*gauss(np.hypot(hx-.130, (hz_-2.812)*1.1), .066))
kh = ss(.45, .95, wh+.6*ss(-1.55, -1.75, y)*wneck)
D = np.clip(body*(1-kh)+face*kh, 0, 1)
D = np.maximum(D, ss(.3, .7, wear)*.95)
_, _, tt, td = near(p, TAIL)
tn = -(n*np.array([0, 1, 0])).sum(1)             # the brush: dark along its front, pale beneath, white tip
D = np.where(wtail > .5, np.clip(.62+.45*tn, .12, 1)*(1-ss(.76, .90, tt)), D)
D = smooth(D, 2, .5, np.where(kh > .5, .35, 1))
# grey and buff between the two
grey = np.clip(1-abs(D-.5)/.34, 0, 1)*(1-.5*kh)
grey = np.maximum(grey*.85, .30*ss(.2, .8, wneck)*ss(.5, .8, D)*(1-kh))
# bare skin: eye rims, lips, nose bed, pads
def rims(e):
    c = head(e[None]*1.0)[0]; r = np.linalg.norm((p*np.array([1, 1, 1])-c)*np.array([1, .9, 1.2]), axis=1)
    return 1-ss(.046, .074, r)
E1 = EYE0; E2 = EYE0*np.array([-1, 1, 1])
skin = np.maximum(rims(E1), rims(E2))
nose = head(np.array([[0, -2.335, 2.565]]))[0]
skin = np.maximum(skin, 1-ss(.070, .100, np.linalg.norm((p-nose)*np.array([.9, .8, 1]), axis=1)))
lip = gauss(hz_-(2.43-.05*ss(-2.3, -2.0, hy)-.03*ss(.02, .0, hx)), .014)*ss(-1.93, -2.06, hy)
skin = np.maximum(skin, ss(.04, .0, z)*ss(-.4, -.8, n[:, 2]))
skin = np.maximum(skin, ear_in*.45)
# length, in units (3.19 is his height: .1 is 2.4 cm)
muzzle = ss(-1.95, -2.12, hy)
fl = .045+.075*ss(-1.85, -1.62, hy)*ss(2.86, 2.55, hz_)
fl = fl*(1-muzzle)+.0085*muzzle
fl *= 1-.75*np.maximum(gauss(np.linalg.norm(p-head(E1[None])[0], axis=1), .12), gauss(np.linalg.norm(p-head(E2[None])[0], axis=1), .12))
bl = .115+.03*ss(.3, -.6, n[:, 2])+.02*ss(-.3, -.9, y)
nl = .165+.045*ss(0, -.7, n[:, 1])*ss(2.5, 2.1, z)
ll = .022+.055*ss(.6, 1.05, z)+.030*ss(.1, .8, n[:, 1])*ss(.4, .8, z)
bl += .08*ss(.15, .8, n[:, 1])*ss(.5, .9, y)*ss(2.0, 1.6, z)   # breeches
tl = .13+.06*np.sin(np.pi*np.clip(tt, 0, 1))**.7
kn = ss(.2, .7, wneck); kl = ss(.3, .8, legs); kt = ss(.15, .7, wtail)
ln = bl*(1-kn)+nl*kn; ln = ln*(1-kl)+ll*kl; ln = ln*(1-kt)+tl*kt; ln = ln*(1-kh)+fl*kh
ln = np.where(z < .16, np.minimum(ln, .022), ln)
ke = ss(.1, .5, wear); ln = ln*(1-ke)+(.018+.012*ear_in)*ke
ln = smooth(ln, 3); ln *= 1-ss(.4, .9, skin)*(ear_in < .5)
# the lie of the coat
unit = lambda v: v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
nh = np.array([0, -2.34, 2.62])
fh = unit(p-nh); fb = np.stack([.12*np.sign(x)*ss(0, .2, ax), np.ones_like(x), -.12-.55*ss(.9, .2, n[:, 2])*ss(2.1, 1.5, z)], 1)
fn = np.stack([.1*np.sign(x), .55+0*x, -.85+.5*ss(.3, .9, n[:, 2])], 1)
flg = np.stack([0*x, .25+0*x, -1+0*x], 1); fth = np.stack([0*x, .75+0*x, -.75+0*x], 1)
c = unit(fb)*(1-kn)[:, None]+unit(fn)*kn[:, None]
kth = (ss(.3, .8, thigh)*ss(1.9, 1.5, z))[:, None]; c = c*(1-kth)+unit(fth)*kth
c = c*(1-kl)[:, None]+unit(flg)*kl[:, None]; c = c*(1-kt)[:, None]+unit(td+.25*n)*kt[:, None]
c = c*(1-kh)[:, None]+fh*kh[:, None]; c = c*(1-ke)[:, None]+np.array([0, .1, 1.])*ke[:, None]
c = smooth(c, 4); c = unit(c-n*(c*n).sum(1, keepdims=True))*np.minimum(1, np.linalg.norm(c-n*(c*n).sum(1, keepdims=True), axis=1, keepdims=True)*1.6)

# --- toes, claws, eyes, nose ----------------------------------------------
V = [list(q) for q in p]; N = [list(q) for q in n]; Wt = [r for r in w]
Fu = np.stack([D, skin, ln/.3, np.ones(len(p))], 1).tolist(); Co = np.concatenate([c, grey[:, None]], 1).tolist()
T = []
for f in bm.faces:
    i = [v.index for v in f.verts]
    if len(i) == 4:
        # split along the shorter diagonal
        if (f.verts[0].co-f.verts[2].co).length <= (f.verts[1].co-f.verts[3].co).length: T += [[i[0], i[1], i[2]], [i[0], i[2], i[3]]]
        else: T += [[i[0], i[1], i[3]], [i[1], i[2], i[3]]]
    else: T.append(i)
body_faces = len(T); TOE = []
FV, FN, FW, FF, FC, FT = [], [], [], [], [], []       # features
def one(b): r = np.zeros(len(bones)); r[Bi[b]] = 1; return r
def blob(c, r, seg, rings, fn=None, rot=None):
    vs = [(0, 0, 1)]+[(math.sin(a)*math.cos(b), math.sin(a)*math.sin(b), math.cos(a)) for a in [math.pi*i/rings for i in range(1, rings)] for b in [2*math.pi*j/seg for j in range(seg)]]+[(0, 0, -1)]
    fs = [[0, 1+j, 1+(j+1) % seg] for j in range(seg)]
    for i in range(rings-2):
        for j in range(seg):
            a, b = 1+i*seg+j, 1+i*seg+(j+1) % seg; fs += [[a, a+seg, b+seg], [a, b+seg, b]]
    e = len(vs)-1; fs += [[e, 1+(rings-2)*seg+(j+1) % seg, 1+(rings-2)*seg+j] for j in range(seg)]
    u = np.array(vs); q = u*np.array(r)
    if fn: q = fn(u, q)
    if rot is not None: q = q@rot.T
    return u, q+np.array(c), fs
def normals(q, fs):
    m = np.zeros_like(q)
    for a, b, d_ in fs:
        k = np.cross(q[b]-q[a], q[d_]-q[a]); m[a] += k; m[b] += k; m[d_] += k
    return unit(m)
for s, sg in (('L', 1), ('R', -1)):
    for bone, y0 in ((f'FF.{s}', None), (f'FFB.{s}', None)):
        sel = (x*sg > 0) & (z < .2) & ((y < 0) == (not bone.startswith('FFB')))
        fx = x[sel].mean(); lo = p[sel].min(0); hi = p[sel].max(0); wd = hi[0]-lo[0]
        print('PAW', bone, lo.round(3), hi.round(3))
        for j, (dx, dy, r) in enumerate(((-.33, .055, .92), (-.115, 0, 1), (.115, 0, 1), (.33, .055, .92))):
            cx = (lo[0]+hi[0])/2+dx*wd*.98; r0 = wd*.155*r
            u, q, fs = blob((cx, lo[1]+.075+dy*1.0, .062), (r0*1.08, .125*r, .074), 10, 6)
            q[:, 2] = np.maximum(q[:, 2], FLOOR); nn = normals(q, fs); k = len(V)
            V += q.tolist(); N += nn.tolist(); Wt += [one(bone)]*len(q); T += [[a+k for a in f] for f in fs]
            TOE.append((k, [1-.75*abs(uu[0])**2.5 for uu in u])); Fu += [[.06, float(uu[2] < -.6), .014/.3, 1] for uu in u]; Co += [[0, .4, -.6, .1]]*len(q)
            a = .5; R = np.array([[1, 0, 0], [0, math.cos(a), math.sin(a)], [0, -math.sin(a), math.cos(a)]])
            u, q, fs = blob((cx, lo[1]-.050+dy*1.0, .040), (.011, .034, .013), 6, 4, rot=R)
            k = len(FV); FV += q.tolist(); FN += normals(q, fs).tolist(); FW += [one(bone)]*len(q); FT += [[a_+k for a_ in f] for f in fs]
            FF += [[.35, 0, 0, 1]]*len(q); FC += [[0, 0, 0, 0]]*len(q)
bvh = BVHTree.FromPolygons([Vector(v) for v in V[:len(p)]], T[:body_faces])
for sg in (1, -1):
    c0 = head((EYE0*np.array([sg, 1, 1]))[None])[0]
    hit, nn, _, _ = bvh.find_nearest(Vector(c0)); out_ = unit(np.array(nn)+np.array([sg*-.05, -.75, .05]))
    c1 = np.array(hit)-out_*.036
    up = unit(np.array([-sg*.18, 0, 1.])-out_*np.dot([-sg*.18, 0, 1.], out_)); rt = np.cross(up, out_)
    R = np.stack([rt, up, out_], 1)               # columns: right, up, gaze
    u, q, fs = blob(c1, (.06, .06, .06), 20, 14, rot=R)
    k = len(FV); FV += q.tolist(); FN += (u@R.T).tolist(); FW += [one('Head')]*len(q); FT += [[a+k for a in f] for f in fs]
    FF += [[0, 0, 0, 1]]*len(q); FC += [[*r, 0] for r in u]
    # lids: an almond ring, higher at the outer corner
    S, C = 22, 6; k = len(FV); q = []; 
    for i in range(S):
        a = 2*math.pi*i/S; ca, sa = math.cos(a), math.sin(a)
        rx, ry = .047, (.040 if sa > 0 else .033)*(1-.3*abs(ca)**3)   # the upper lid arches
        c_ = np.array([rx*ca, ry*sa+.003*ca*(1 if np.dot(rt, [sg, 0, 0]) > 0 else -1), 0]); rad = unit(np.array([ca, sa, 0])[None])[0]
        zz = math.sqrt(max(.0615**2-c_[0]**2-c_[1]**2, 1e-6))
        for j in range(C):
            b = 2*math.pi*j/C; q.append(c_+rad*math.cos(b)*.009+np.array([0, 0, zz+math.sin(b)*.006-.003]))
    q = np.array(q)@R.T+c1; fs = []
    for i in range(S):
        for j in range(C):
            a_, b_, c_, d_ = i*C+j, ((i+1) % S)*C+j, ((i+1) % S)*C+(j+1) % C, i*C+(j+1) % C; fs += [[a_, b_, c_], [a_, c_, d_]]
    nm = normals(q, fs)
    if (nm*(q-c1)).sum() < 0: fs = [f[::-1] for f in fs]; nm = -nm
    FV += q.tolist(); FN += nm.tolist(); FW += [one('Head')]*len(q); FT += [[a+k for a in f] for f in fs]; FF += [[.35, 0, 0, 1]]*len(q); FC += [[0, 0, 0, 0]]*len(q)
def nosefn(u, q):
    q = q.copy(); s = u[:, 2]; q[:, 0] *= .80+.32*ss(-.9, .5, s); q[:, 1] *= 1-.25*ss(0, -1, s)
    q[:, 1] += .02*ss(-.2, -1, s)
    for sg in (1, -1):                            # nostrils and the groove
        h = gauss(np.hypot((q[:, 0]-sg*.044)/1.0, (q[:, 2]+.002)/.8), .024)*(u[:, 1] < .2); q[:, 1] += .030*h
    q[:, 1] += .012*gauss(q[:, 0], .010)*(u[:, 1] < 0)*ss(.4, -.2, s)
    return q
u, q, fs = blob(nose+np.array([0, .012, .004]), (.084, .064, .060), 30, 20, nosefn)
k = len(FV); FV += q.tolist(); FN += normals(q, fs).tolist(); FW += [one('Head')]*len(q); FT += [[a+k for a in f] for f in fs]
hole = [max(gauss(math.hypot(abs(r[0])-.044, (r[2]+.002)/.8), .017)*(uu[1] < .2), .6*gauss(r[0], .006)*(uu[1] < 0)*float(uu[2] < .3)) for uu, r in zip(u, q-nose-np.array([0, .012, .004]))]
FF += [[.7, float(h), 0, 1] for h in hole]; FC += [[0, 0, 0, 0]]*len(q)

# --- light that never reaches in: belly, armpits, between the legs --------
V = np.array(V); N = np.array(N); Fu = np.array(Fu)
allv = BVHTree.FromPolygons([Vector(v) for v in V], T)
rng = np.random.default_rng(3); dirs = unit(rng.normal(size=(72, 3)))
ao = np.zeros(len(V))
for i in range(len(V)):
    nrm = N[i]; o_ = V[i]+nrm*(.03+Fu[i, 2]*.3*.5); hit = tot = 0
    for d_ in dirs:
        c_ = d_@nrm
        if c_ < .05: continue
        tot += c_; r = allv.ray_cast(Vector(o_), Vector(d_), 1.1)
        if r[0] is not None: hit += c_*(1-r[3]/1.1)
    ao[i] = 1-hit/tot
ao[:len(p)] = smooth(ao[:len(p)], 2); Fu[:, 3] = np.clip(ao, 0, 1)
for k, a in TOE: Fu[k:k+len(a), 3] *= np.array(a)       # dark between the toes
# --- out ------------------------------------------------------------------
def pack(V, N, Wt, Fu, Co, T):
    Wt = np.array(Wt); idx = np.argsort(-Wt, axis=1)[:, :4]; ww = np.take_along_axis(Wt, idx, 1); ww /= ww.sum(1, keepdims=True)
    return dict(p=np.round(np.array(V), 5).tolist(), n=np.round(np.array(N), 4).tolist(), j=idx.tolist(), w=np.round(ww, 5).tolist(), fur=np.round(np.clip(Fu, 0, 1), 4).tolist(), comb=np.round(np.clip(Co, -1, 1), 4).tolist(), t=T)
json.dump(dict(bones=bones, body=pack(V, N, Wt, Fu, Co, T), features=pack(FV, FN, FW, FF, FC, FT)), open(out, 'w'))
print('OUT body', len(V), len(T), 'features', len(FV), len(FT), 'bounds', V.min(0), V.max(0))
