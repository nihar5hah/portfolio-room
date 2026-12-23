# Begu's skeleton, posed in plain terms (z up, y back, x his left), with checks.
import json, math, os
import numpy as np
HERE = os.environ['BEGU_WORK']+'/'       # where rig.json and sculpt.json are; see docs/BEGU.md
rig = json.load(open(HERE+'rig.json')); body = json.load(open(HERE+'sculpt.json'))
C = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.]])      # scene (y up) -> z up
m4 = lambda a: np.array(a).reshape(4, 4).T
names = list(rig['bones']); parent = {n: rig['bones'][n]['parent'] for n in names}
ROOT = C@m4(rig['root'])
BIND = {n: C@m4(rig['bones'][n]['bind']) for n in names}
SC = {n: np.linalg.norm(BIND[n][:3, 0]) for n in names}
BP = {n: BIND[n][:3, 3].copy() for n in names}
rest0 = {n: C@m4(rig['bones'][n]['world']) for n in names}

def rv(x=0, y=0, z=0):                 # rotation vector in degrees -> matrix
    v = np.radians([x, y, z]); a = np.linalg.norm(v)
    if a < 1e-9: return np.eye(3)
    k = v/a; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3)+math.sin(a)*K+(1-math.cos(a))*K@K
def q_of(R):
    w = math.sqrt(max(0, 1+R[0, 0]+R[1, 1]+R[2, 2]))/2
    if w > 1e-4: q = np.array([R[2, 1]-R[1, 2], R[0, 2]-R[2, 0], R[1, 0]-R[0, 1]])/(4*w); q = np.append(q, w); return q/np.linalg.norm(q)
    i = int(np.argmax(np.diag(R))); j, k = (i+1) % 3, (i+2) % 3; q = np.zeros(4)
    s = math.sqrt(max(1e-12, 1+R[i, i]-R[j, j]-R[k, k]))*2; q[i] = s/4; q[j] = (R[j, i]+R[i, j])/s; q[k] = (R[k, i]+R[i, k])/s; q[3] = (R[k, j]-R[j, k])/s; return q/np.linalg.norm(q)
def R_of(q):
    x, y, z, w = q/np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
def slerp(a, b, t):
    p, q = q_of(a), q_of(b); d = p@q
    if d < 0: q, d = -q, -d
    if d > .9995: return R_of(p+(q-p)*t)
    o = math.acos(d); return R_of((math.sin((1-t)*o)*p+math.sin(t*o)*q)/math.sin(o))
unit = lambda v: v/max(np.linalg.norm(v), 1e-9)
def frame(d, n):
    d = unit(d); n = unit(n-d*(n@d)); return np.stack([d, n, np.cross(d, n)], 1)

SPINE = ['Back', 'Torso', 'Torso2', 'Torso3', 'Neck1', 'Neck2', 'Neck3', 'Head']
TAIL = [f'Tail{i}' for i in range(1, 7)]; EARS = [f'Ear{i}.{s}' for s in 'LR' for i in range(1, 5)]
BENDS = SPINE+TAIL+EARS
class Pose:
    """hip: the pelvis moves by this. bend[bone]: turn at that joint, in his own axes.
    legs: F/B + L/R -> dict(foot=point, turn=foot matrix, knee=pole direction (in the trunk's axes), shin=metatarsus direction)."""
    def __init__(s): s.hip = np.zeros(3); s.bend = {b: np.eye(3) for b in BENDS}; s.legs = {}; s.breath = 0.
    def copy(s):
        p = Pose(); p.hip = s.hip.copy(); p.bend = {k: v.copy() for k, v in s.bend.items()}; p.breath = s.breath
        p.legs = {k: {a: (b.copy() if hasattr(b, 'copy') else b) for a, b in v.items()} for k, v in s.legs.items()}; return p
def stand():
    p = Pose()
    for s, sg in (('L', 1), ('R', -1)):
        p.legs['F'+s] = dict(foot=BP[f'IKFrontLeg.{s}'].copy(), turn=np.eye(3), toe=np.eye(3), knee=np.array([0, 1., 0]))
        p.legs['B'+s] = dict(foot=BP[f'IKBackLeg.{s}'].copy(), turn=np.eye(3), toe=np.eye(3), knee=np.array([0, -1., 0]), shin=unit(BP[f'BackLowerLeg.{s}']-BP[f'IKBackLeg.{s}']))
    return p
def mix(a, b, t):                      # t: number, or dict of part -> number
    g = (lambda k: t.get(k, t['*'])) if isinstance(t, dict) else (lambda k: t)
    p = Pose(); p.hip = a.hip+(b.hip-a.hip)*g('hip'); p.breath = a.breath+(b.breath-a.breath)*g('*')
    for k in BENDS:
        part = 'tail' if k in TAIL else 'ears' if k in EARS else 'neck' if k[:4] in ('Neck', 'Head') else 'spine'
        p.bend[k] = slerp(a.bend[k], b.bend[k], g(part))
    for k in a.legs:
        A, B_, u = a.legs[k], b.legs[k], g(k); q = {}
        for f in A:
            q[f] = slerp(A[f], B_[f], u) if f in ('turn', 'toe') else A[f]+(B_[f]-A[f])*u
        if 'lift' in B_: q['foot'] = q['foot']+np.array(B_['lift'])*math.sin(math.pi*np.clip(u, 0, 1))
        p.legs[k] = q
    return p
FLOOR = .10
def bend_leg(a, c, l1, l2, pole):       # where the joint between two bones goes
    d = c-a; r = np.linalg.norm(d); over = r-(l1+l2)*.999
    if over > 0: r = (l1+l2)*.999
    if r < abs(l1-l2): over = max(over, abs(l1-l2)-r)      # too close to fold that far
    r = max(r, abs(l1-l2)*1.001); u = unit(d); x = (l1*l1-l2*l2+r*r)/(2*r); h = math.sqrt(max(l1*l1-x*x, 0))
    n = unit(pole-u*(pole@u)); m = np.cross(u, n); z = lambda t: a[2]+u[2]*x+h*(n[2]*math.cos(t)+m[2]*math.sin(t))
    # an elbow or knee turns out sideways before it goes into the floor
    best = min((abs(t)+40*max(0, FLOOR-z(t)), t) for t in np.linspace(-2.2, 2.2, 177))[1]
    return a+u*x+(n*math.cos(best)+m*math.sin(best))*h, a+u*r, over
def solve(p):
    """-> world matrix per bone, notes"""
    D, P, note = {}, {}, []
    D['Body'] = np.eye(3); P['Body'] = BP['Body']+p.hip; S = {n: 1. for n in names}
    def child(n):
        q = parent[n]; D[n] = D[q]@p.bend.get(n, np.eye(3)); s = 1+p.breath if q == 'Torso2' else 1.
        P[n] = P[q]+D[q]@(BP[n]-BP[q])*s
    S['Torso2'] = 1+p.breath
    for n in names:
        if parent[n] and not n.startswith(('FrontUpper', 'FrontLower', 'BackLeg', 'BackUpper', 'BackLower', 'IK', 'FF')): child(n)
    # the tail lies on the floor, never in it
    for i, r_ in enumerate((.30, .30, .27, .22, .13)):
        n, m = TAIL[i], TAIL[i+1]
        if i: P[n] = P[TAIL[i-1]]+D[TAIL[i-1]]@(BP[n]-BP[TAIL[i-1]])
        d0 = D[n]@(BP[m]-BP[n]); l = np.linalg.norm(d0); need = r_-P[n][2]
        if d0[2] < need:
            z = min(need, .95*l); h = unit(d0*np.array([1, 1, 0])+np.array([0, 1e-4, 0])); d1 = h*math.sqrt(l*l-z*z)+np.array([0, 0, z])
            ax = np.cross(d0, d1); A = rv(*np.degrees(unit(ax)*math.atan2(np.linalg.norm(ax), d0@d1)))
            for k in TAIL[i:]: D[k] = A@D[k]
        P[m] = P[n]+D[n]@(BP[m]-BP[n])
    for s in 'LR':
        for K, (a, b_, c, foot, toe) in dict(F=('FrontUpperLeg', 'FrontLowerLeg', None, 'IKFrontLeg', 'FF'), B=('BackLeg', 'BackUpperLeg', 'BackLowerLeg', 'IKBackLeg', 'FFB')).items():
            a, b_, foot, toe = f'{a}.{s}', f'{b_}.{s}', f'{foot}.{s}', f'{toe}.{s}'; c = c and f'{c}.{s}'; L = p.legs[K+s]
            child(a); T = D[parent[a]]; F = L['foot']; pole = T@L['knee']
            end0 = BP[c] if c else BP[foot]; end = F+unit(L['shin'])*np.linalg.norm(BP[c]-BP[foot]) if c else F
            l1 = np.linalg.norm(BP[b_]-BP[a]); l2 = np.linalg.norm(end0-BP[b_])
            j, e, over = bend_leg(P[a], end, l1, l2, pole)
            if over > .01: note.append(f'{K+s} off by {over:.2f}')
            n0 = np.array([1., 0, 0]); 
            pl = np.cross(j-P[a], e-j); pl0 = np.cross(BP[b_]-BP[a], end0-BP[b_])
            n1 = unit(pl) if np.linalg.norm(pl) > 1e-3 else T@unit(pl0)
            n0 = unit(pl0)
            D[a] = frame(j-P[a], n1)@frame(BP[b_]-BP[a], n0).T; P[b_] = j; D[b_] = frame(e-j, n1)@frame(end0-BP[b_], n0).T
            if c: P[c] = e; D[c] = frame(F-e, n1)@frame(BP[foot]-BP[c], n0).T
            P[foot] = F; D[foot] = L['turn']; P[toe] = F+D[foot]@(BP[toe]-BP[foot]); D[toe] = L['toe']
    W = {}
    for n in names:
        M = np.eye(4); M[:3, :3] = D[n]@BIND[n][:3, :3]*S[n]; M[:3, 3] = P[n]; W[n] = M
    return W, note, D, P
def local(W):                          # node translation, rotation (x y z w), scale
    out = {}
    for n in names:
        M = np.linalg.inv(W[parent[n]] if parent[n] else ROOT)@W[n]; s = np.linalg.norm(M[:3, 0])
        out[n] = (M[:3, 3], q_of(M[:3, :3]/s), s)
    return out
B = body['body']; V0 = np.array(B['p']); T0 = np.array(B['t']); J = np.array(B['j']); WT = np.array(B['w']); order = body['bones']
F_ = body['features']; VF = np.array(F_['p']); TF = np.array(F_['t']); JF = np.array(F_['j']); WF = np.array(F_['w'])
# the packed mesh sits where the skin's own bind pose puts it
INV = {n: np.linalg.inv(m4(rig['bones'][n]['bind'])) for n in names}
SHIFT = np.array([0, -.0615799, 0])
def skin(W, V=V0, J=J, WT=WT):
    h = np.c_[V+SHIFT, np.ones(len(V))]; M = np.array([W[n]@np.linalg.inv(BIND[n]) for n in order])
    return np.einsum('nk,nkij,nj->ni', WT, M[J], h)[:, :3]
