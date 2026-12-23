# The four resting clips -> clips.json. blender -b -P animate.py
from poses import *
from mathutils import Vector
from mathutils.bvhtree import BVHTree
def e(t, a, b): t = min(1, max(0, (t-a)/(b-a))); return t*t*t*(t*(6*t-15)+10)
bump = lambda t, at, w: math.exp(-((t-at)/w)**2)
def idle():                            # the standing pose the other clips leave him in
    W = {n: C@m4(rig['Idle_2'][n]['world']) for n in names}; p = stand(); D = {n: W[n][:3, :3]/np.linalg.norm(W[n][:3, 0])@(BIND[n][:3, :3]/SC[n]).T for n in names}
    p.hip = W['Body'][:3, 3]-BP['Body']
    for b in BENDS: p.bend[b] = D[parent[b]].T@D[b]
    for s in 'LR':
        for K, f, t in (('F', 'IKFrontLeg', 'FF'), ('B', 'IKBackLeg', 'FFB')):
            L = p.legs[K+s]; L['foot'] = W[f'{f}.{s}'][:3, 3].copy(); L['turn'] = D[f'{f}.{s}']; L['toe'] = D[f'{t}.{s}']
        p.legs['B'+s]['shin'] = unit(W[f'BackLowerLeg.{s}'][:3, 3]-W[f'IKBackLeg.{s}'][:3, 3])
    return p
STAND, SIT, DOWN, ROUND = idle(), sit(), sphinx(), curl()
def lifted(p, **up):
    p = p.copy()
    for k, z in up.items(): p.legs[k]['lift'] = np.array(z if hasattr(z, '__len__') else [0, 0, z])
    return p
def lie(t):
    a = mix(STAND, lifted(SIT, BL=.05, BR=.05), {'*': e(t, 0, .8), 'hip': e(t, .05, .85), 'spine': e(t, 0, .8), 'neck': e(t, .1, .9), 'tail': e(t, .1, .95), 'BL': e(t, .12, .62), 'BR': e(t, .24, .76)})
    for k in a.legs: a.legs[k].pop('lift', None)
    b = lifted(DOWN, FL=.07, FR=.07, BL=.02, BR=.02)
    p = mix(a, b, {'*': e(t, .6, 1.45), 'hip': e(t, .6, 1.42), 'spine': e(t, .62, 1.42), 'neck': e(t, .75, 1.58), 'tail': e(t, .7, 1.6), 'ears': 1, 'FL': e(t, .55, 1.15), 'FR': e(t, .74, 1.34), 'BL': e(t, .7, 1.3), 'BR': e(t, .7, 1.3)})
    p.bend['Neck2'] = p.bend['Neck2']@rv(9*bump(t, .95, .28))          # he watches the floor as he goes down
    return p
def rest(t, T=7.):
    p = DOWN.copy(); w = 2*math.pi/T; b = math.sin(3*w*t)
    p.breath = .012*(1+b); p.bend['Torso3'] = p.bend['Torso3']@rv(-.7*b)
    look = 26*(e(t, .8, 2.2)-e(t, 3.3, 4.6))-15*(e(t, 4.6, 5.4)-e(t, 6., 6.9))
    for n, k in (('Neck1', .2), ('Neck2', .25), ('Neck3', .25), ('Head', .3)): p.bend[n] = p.bend[n]@rv(0, 0, look*k)
    p.bend['Head'] = p.bend['Head']@rv(1.5*b)@rv(0, look*.12, 0)
    f = bump(t, 2.9, .06)+.7*bump(t, 3.12, .05); p.bend['Ear1.L'] = p.bend['Ear1.L']@rv(-20*f, 0, 16*f); p.bend['Ear2.L'] = p.bend['Ear2.L']@rv(-14*f)
    s = math.sin(2*w*t)*3
    for i, n in enumerate(TAIL): p.bend[n] = p.bend[n]@rv(0, 0, (s+16*(bump(t, 5.6, .16)-.7*bump(t, 5.95, .16)))*(i/5)**1.5)
    return p
def curl_up(t):
    b = lifted(ROUND, FL=(.38, -.06, .06), FR=(.30, -.40, .05), BL=.10, BR=.0)
    p = mix(DOWN, b, {'*': e(t, 0, 1.6), 'hip': e(t, 0, 1.25), 'spine': e(t, .15, 1.65), 'neck': e(t, .4, 1.9), 'tail': e(t, .45, 2.), 'BL': e(t, .1, 1.2), 'BR': e(t, 0, 1.), 'FL': e(t, 0, .95), 'FR': e(t, .12, 1.4), 'ears': 1})
    # he takes the weight off his chest while his paws go in, and over his hip
    up = bump(t, .55, .3); p.hip = p.hip+np.array([0, 0, .06*up+.07*bump(t, .95, .3)]); p.bend['Torso'] = p.bend['Torso']@rv(-7*up); p.bend['Neck1'] = p.bend['Neck1']@rv(5*up)
    return p
def sleep(t, T=7.):
    p = ROUND.copy(); b = .5-.5*math.cos(4*math.pi*t/T)
    p.breath = .035*b; p.bend['Torso'] = p.bend['Torso']@rv(-1.0*b); p.bend['Torso3'] = p.bend['Torso3']@rv(1.*b)
    f = bump(t, 4.55, .07)+.8*bump(t, 4.8, .06)+.5*bump(t, 5.1, .07); L = p.legs['FL']; L['foot'] = L['foot']+np.array([.012, .03, .012])*f; L['turn'] = L['turn']@rv(12*f); L['toe'] = L['toe']@rv(-14*f)
    g = bump(t, 4.95, .06); p.bend['Ear1.R'] = p.bend['Ear1.R']@rv(-9*g); p.bend['Tail6'] = p.bend['Tail6']@rv(0, 0, 5*bump(t, 5.4, .2))
    return p
CLIPS = dict(Lie=(lie, 1.6, 24), Lie_Idle=(rest, 7., 12), Curl=(curl_up, 2., 24), Sleep=(sleep, 7., 12))
def times(T, fps): n = round(T*fps); return [i*T/n for i in range(n+1)]

def near(p, line):
    best = np.full(len(p), 1e9); q = np.zeros_like(p)
    for a, b in zip(line, line[1:]):
        ab = b-a; t = np.clip(((p-a)@ab)/(ab@ab), 0, 1); c = a+t[:, None]*ab; d = np.linalg.norm(p-c, axis=1); m = d < best; best[m] = d[m]; q[m] = c[m]
    return q, best
def check(name):
    fn, T, fps = CLIPS[name]; dom = np.array(order)[J[np.arange(len(J)), WT.argmax(1)]]
    limb = np.array([d.startswith(('FF', 'IK', 'FrontLower', 'BackLower')) for d in dom]); worst = dict(under=0, inside=0, neck=0, jump=0); last = None
    for t in times(T, fps):
        W, note, D, P = solve(fn(t)); v = skin(W)
        for x in note:
            k, d = x[:2], float(x.split()[-1])
            if d > worst.setdefault('off', {}).get(k, (0,))[0]: worst['off'][k] = (d, round(t, 2))
        lo = v[:, 2].min()
        if lo < worst['under']: worst['under'] = round(float(lo), 3); worst['who'] = str(dom[v[:, 2].argmin()]); worst['when'] = round(t, 2)
        for a, b in zip(SPINE[3:], SPINE[4:]):
            ang = math.degrees(math.acos(max(-1, min(1, (np.trace(D[a].T@D[b])-1)/2))))
            if ang > worst['neck']: worst['neck'] = round(ang); worst['joint'] = b
        if last is not None: worst['jump'] = max(worst['jump'], round(float(np.linalg.norm(v-last, axis=1).max()), 3))
        last = v
        # a paw or shin within .2 of the spine's line (he is .45 to the skin) runs through him
        q, dist, *_ = near(v[limb], [P[n] for n in SPINE]); i = dist.argmin()
        if worst['inside'] == 0 or dist.min() < worst['inside']: worst['inside'] = round(float(dist.min()), 2); worst['limb'] = f'{dom[limb][i]} at {t:.2f}'
    print('CHECK', name, worst)
def bake():
    out = {}
    for name, (fn, T, fps) in CLIPS.items():
        ts = times(T, fps); fr = [local(solve(fn(t))[0]) for t in ts]; tr = {}
        for n in names:
            if n.startswith('Pole'): continue
            q = [f[n][1] for f in fr]
            for i in range(1, len(q)):
                if q[i]@q[i-1] < 0: q[i] = -q[i]
            tr[n] = dict(t=[f[n][0].tolist() for f in fr], r=[x.tolist() for x in q], s=[float(f[n][2]) for f in fr])
        if name in ('Lie_Idle', 'Sleep'):      # a loop closes on itself
            for n in tr: print('CLIP open', name, n) if np.abs(np.array(tr[n]['r'][0])@np.array(tr[n]['r'][-1])) < .99995 else None
        out[name] = dict(times=ts, tracks=tr)
    json.dump(out, open(HERE+'clips.json', 'w')); print('OUT clips', {k: len(v['times']) for k, v in out.items()})
if __name__ == '__main__':
    for n in CLIPS: check(n)
    bake()
