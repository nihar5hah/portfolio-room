from rigkit import *
def leg(foot, turn=(0, 0, 0), toe=(0, 0, 0), knee=(0, 1, 0), shin=None):
    d = dict(foot=np.array(foot, float), turn=rv(*turn), toe=rv(*toe), knee=np.array(knee, float))
    if shin is not None: d['shin'] = unit(np.array(shin, float))
    return d
def sit():
    p = stand(); p.hip = np.array([0, -.02, -.98])
    p.bend['Back'] = rv(-33); p.bend['Torso'] = rv(6); p.bend['Torso2'] = rv(9); p.bend['Torso3'] = rv(6)
    p.bend['Neck1'] = rv(8); p.bend['Head'] = rv(6)
    for s, g in (('L', 1), ('R', -1)):
        p.legs['F'+s]['foot'] = BP[f'IKFrontLeg.{s}'].copy()
        p.legs['B'+s] = leg((g*.46, .62, .105), (-32, 0, 0), (0, 0, g*8), (g*.3, -1, .45), (g*.05, 1, .10))
    for i, a in enumerate((-34, -22, -20, -14, 4, 8)): p.bend[f'Tail{i+1}'] = rv(a)
    return p
def sphinx():
    p = stand(); p.hip = np.array([0, .02, -1.20])
    p.bend['Back'] = rv(-7); p.bend['Torso'] = rv(3); p.bend['Torso2'] = rv(3); p.bend['Torso3'] = rv(-4); p.bend['Neck1'] = rv(-6); p.bend['Neck3'] = rv(4); p.bend['Head'] = rv(6)
    for s, g in (('L', 1), ('R', -1)):
        p.legs['F'+s] = leg((g*.30, -1.66, .125), (-34, 0, 0), (-6, 0, 0), (g*.12, 1, -.35))
        p.legs['B'+s] = leg((g*.47, .61, .105), (-34, 0, 0), (0, 0, g*10), (g*.55, -1, .22), (g*.05, 1, .06))
    for i, (a, b) in enumerate(((-58, 10), (-28, 18), (-4, 20), (8, 20), (12, 16), (8, 12))): p.bend[f'Tail{i+1}'] = rv(a, 0, b)
    return p
RING = np.array([.0, -.50]); R0 = .74
def ring(phi, r, z): f = math.radians(phi); return np.array([RING[0]+r*math.cos(f), RING[1]+r*math.sin(f), z])
def chain(p, first, spec):
    """spec: bone -> (heading, roll, pitch) in the room's axes, turned into bends"""
    prev = np.eye(3) if first == 'Back' else None
    for b, (yaw, roll, pitch) in spec.items():
        Dn = rv(0, 0, yaw)@rv(0, roll, 0)@rv(pitch); p.bend[b] = prev.T@Dn; prev = Dn
    return p
def tail_along(p, dirs):
    """lay the tail along these directions (room axes), without twisting it"""
    _, _, D, _ = solve(p); prev = D['Back']
    for i, d1 in enumerate(dirs):
        n = TAIL[i]; d0 = unit((BP[TAIL[i+1]]-BP[n]) if i < 5 else (BP['Tail6']-BP['Tail5'])); d1 = unit(np.array(d1, float))
        v = prev@d0; ax = np.cross(v, d1); s_, c_ = np.linalg.norm(ax), v@d1
        A = rv(*np.degrees(ax/max(s_, 1e-9)*math.atan2(s_, c_))) if s_ > 1e-6 else np.eye(3)
        Dn = A@prev; p.bend[n] = prev.T@Dn; prev = Dn
    return p
def curl():
    p = stand()
    #            heading roll pitch
    spec = dict(Back=(-12, -56, 0), Torso=(28, -44, 0), Torso2=(68, -24, -3), Torso3=(112, -14, 36), Neck1=(140, -8, 62), Neck2=(164, -4, 70), Neck3=(190, 6, 56), Head=(218, 20, -8))
    chain(p, 'Back', spec)
    at = np.array([.045, -.15, .03]); p.hip = np.array([-.72, .02, .60])-BP['Back']+at
    # front paws together under the chin; hind legs folded, the upper over the lower
    p.legs['FR'] = leg((.74, -.52, .11), knee=(.1, 1, -.8)); p.legs['FL'] = leg((.50, -.30, .11), knee=(.7, 1, -.5))
    for k, z in (('FR', 158), ('FL', 176)): p.legs[k]['turn'] = rv(0, 0, z)@rv(-34); p.legs[k]['toe'] = rv(0, 0, z)
    p.legs['BR'] = leg((-.22, .22, .13), knee=(0, -1, -.5), shin=(-.34, .30, .02)); p.legs['BL'] = leg((-.02, .06, .25), knee=(0, -1, -1.0), shin=(-.26, .36, .06))
    for k, z in (('BR', 48), ('BL', 38)): p.legs[k]['turn'] = rv(0, 0, z)@rv(0, -50, 0)@rv(-34); p.legs[k]['toe'] = rv(0, 0, z)@rv(0, -50, 0)
    for k in p.legs: p.legs[k]['foot'] = p.legs[k]['foot']+at*np.array([1, 1, 0])
    return tail_along(p, ((.05, 1, -.55), (.5, 1, -.45), (1, .35, -.05), (1, -.35, .08), (.80, -.75, .06), (.55, -.95, .0)))
