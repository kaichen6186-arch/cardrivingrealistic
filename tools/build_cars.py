"""Builds the drivable cars from pbrt scene geometry (see docs/CREDITS.md).
usage: python3 tools/build_cars.py <pbrt-v4-scenes checkout> <dir with node_modules/meshoptimizer> public/assets/models [hayate,kaido] [--preview dir]
Steps: read PLY parts, drop badges, assign game materials, split wheels / calipers / steering wheel, remove triangles nobody can see,
simplify, bake ambient occlusion per vertex, write GLB. Game frame: -Z forward, +X right, +Y up, origin on the ground mid-wheelbase."""
import sys, os, re, json, struct, subprocess, shutil, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshlib import *
SRC, NODE, OUT = sys.argv[1:4]; ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 and not sys.argv[4].startswith('--') else ['hayate', 'kaido']; PREV = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
import resource; LOG = lambda *a: print(*a, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024, 'MB', flush=True)
HERE = os.path.dirname(os.path.abspath(__file__))
def scene(f, base):
    out = []; mat = name = ''
    for l in open(f):
        m = re.search(r'# Name "(.*)"', l); name = m.group(1) if m else name
        m = re.search(r'^\s*NamedMaterial "(.*?)"', l); mat = m.group(1) if m else mat
        m = re.search(r'geometry/([^"]*\.ply)', l)
        if m and not l.strip().startswith('#'): out.append((name, mat, base + m.group(1)))
    return out
flip = lambda P, N, F, s=(-1, 1, 1): (P * s, N * s, F[:, [0, 2, 1]])
def box(c, h, bev=0):  # axis-aligned box with split normals
    P = []; N = []; F = []
    for a in range(3):
        for s in (-1, 1):
            u, v = (a + 1) % 3, (a + 2) % 3; o = len(P)
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3); p[a] = s; p[u] = i; p[v] = j; P.append(p * h + c); n = np.zeros(3); n[a] = s; N.append(n)
            F += [[o, o + 1, o + 2], [o, o + 2, o + 3]] if s > 0 else [[o, o + 2, o + 1], [o, o + 3, o + 2]]
    return np.array(P), np.array(N), np.array(F)
def quad(c, r, u):  # visible from r x u
    c, r, u = map(np.array, (c, r, u)); n = np.cross(r, u); n = n / np.linalg.norm(n); return np.array([c - r - u, c + r - u, c + r + u, c - r + u], float), np.repeat(n[None], 4, 0), np.array([[0, 1, 2], [0, 2, 3]]), np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float)

# ------------------------------------------------------------------ Hayate: mid-engined supercar by Yasutoshi Mori, CC BY 2.0
SPORT = dict(StopLightBK_Mat='Trim', Interior_White='InteriorHi', Interior_Silver='Metal', HeadLightBK_Mat='Trim', StopLightRed_Mat='Tail', Exhaust_Silver='Chrome', LightReflectInner='Chrome', MirrorMat='Mirror', CarbonBlack='Carbon', StopLightCover_Mat='Lens', SusArm_Silver2='Metal', PedalsSilver_mat_SG='Metal', WindowGlassMat='Glass', LightReflecMat='Chrome', Chassis_Black='Trim', HeadLight_LED='Head', WheelHubColor='Metal', LightSilverMat='Metal', Suspention_Black='Mech', Winker_Mat='Amber', BoltSilver='Metal', EngineSilver2='Metal', GoldMat='Metal', Wheel2Mat='Rim', initialShadingGroup='Rim', GlassMat='Lens', Seat_Black='Leather', BodyMat_BK='Gloss', BodyMat='Paint', Interior_Black='Interior', Interior_Red='LeatherHi', HeadlightLens='Lens', GomBlack='Trim', Suspention_Red='Caliper', CamCover='LeatherHi', Interior_GlossBlack='Gloss', suspension_silver='Mech', TireMat='Rubber', BodyGlossBlackMat='Gloss', Interior_Monitor='Screen', BrakeRotarSilver='Disc', SeatColor='LeatherHi', WinkerCover_Mat='LensRed', Interior_LineColor='LeatherHi', Interior_GomBlackq='Trim', MeshBlack='Mesh')
def load_sport():
    out = []; B = SRC + '/sportscar/geometry/'
    for n, m, f in scene(B + 'geometry.pbrt', B):
        if 'Plane_' in f: continue
        P, N, F = ply(f)
        if f.endswith('m046.ply'): P = P[:, [0, 2, 1]] * [1, 1, -1]; N = N[:, [0, 2, 1]] * [1, 1, -1]  # stray object transform
        P, N = P * [1, 1, -1], N * [1, 1, -1]; F = F[:, [0, 2, 1]]; mt = SPORT[m.replace('_phong_SG', '')]
        c = comps(P, F)
        for q in range(c.max() + 1):
            f2 = F[c == q]
            if len(f2) == 0: continue
            V = P[f2.ravel()]; lo, hi = V.min(0), V.max(0); g = 'Body'; mm = mt; ce = (lo + hi) / 2
            if ce[2] > 1.9 and m.startswith(('LightReflecMat', 'Winker_Mat')): mm = 'Tail'
            if m.startswith('GoldMat') and (abs(ce[0]) < .1 or abs(ce[0]) > .9): continue  # badges
            if m.startswith('BodyGlossBlackMat') and .92 < abs(ce[0]) < .96 and hi[1] < .36 and hi[2] - lo[2] < .08 and ce[2] > -1 : continue
            for ax, (cy, cz, R) in (('F', (.3175, -1.2145, .33)), ('R', (.348, 1.708, .355))):
                if lo[0] * hi[0] > 0 and min(abs(lo[0]), abs(hi[0])) > .60 and np.hypot(V[:, 1] - cy, V[:, 2] - cz).max() < R and max(abs(lo[0]), abs(hi[0])) > .80:
                    s = 'R' if ce[0] > 0 else 'L'; r = np.hypot(ce[1] - cy, ce[2] - cz)
                    if mt == 'Caliper': g = f'Caliper{"Front" if ax == "F" else "Rear"}{s}'
                    elif mt in ('Rubber', 'Rim', 'Disc') or (mt == 'Metal' and r < .02 and abs(ce[0]) > .8): g = f'Wheel{ax}{s}'
            if lo[0] > .12 and hi[0] < .515 and lo[2] > -.545 and hi[2] < -.41 and lo[1] > .455 and hi[1] < .82: g = 'SteeringWheel'
            if mt == 'Screen' and hi[0] > .3: mm = 'Dashboard'
            out.append((g, mm, P, N, f2))
    return out
# ------------------------------------------------------------------ Kaido: front-engined coupe by tyrant monkey, CC0. Badges removed.
COUPE = dict(CarPaint='Paint', LightGlass='Head', carbonfibre='Carbon', shinychrome='Chrome', HeadLight='Head', LEATHER='Leather', brakeDisc='Disc', mattefloor='Trim', Seal='Trim', WheelRim='Rim', tiresidewall='Rubber', tire='Rubber', brake_clipper='Caliper', grillmetal='Mesh', WindowSeal='Trim', HeadLightGlass='Lens', HeadLightGlass01='Lens', WindscreenGlass='Glass', None_='Trim')
def extrude(prof, xs, shape=None):  # profile [(z, y)] swept along x; shape(x, k) -> dy
    P = []; N = []; F = []; prof = np.array(prof, float)
    for k in range(len(prof) - 1):
        a, b = prof[k], prof[k + 1]; n = np.array([0, -(b[0] - a[0]), b[1] - a[1]]); n = -n / np.linalg.norm(n); o = len(P)
        for x in xs:
            for j, q in ((k, a), (k + 1, b)): P.append([x, q[1] + (shape(x, j) if shape else 0), q[0]]); N.append(n)
        for i in range(len(xs) - 1): F += [[o + 2 * i, o + 2 * i + 2, o + 2 * i + 1], [o + 2 * i + 1, o + 2 * i + 2, o + 2 * i + 3]]
    P, N, F = np.array(P), np.array(N), np.array(F); fn = np.cross(P[F[0, 1]] - P[F[0, 0]], P[F[0, 2]] - P[F[0, 0]]); return P, N, (F if fn @ N[F[0, 0]] > 0 else F[:, [0, 2, 1]])
def cabin():  # the source has only seats and a rim: dashboard, binnacle, console and wheel centre are modelled here
    o = []; hump = lambda x, k: (.050 * np.exp(-((x - .416) / .15) ** 4) if k in (2, 3, 4) else 0) + (-.012 * (abs(x) / .74) ** 3)
    xs = np.linspace(-.76, .76, 61); top = [(-.93, .925), (-.66, .955), (-.50, .960), (-.425, .945), (-.408, .930), (-.412, .90)]
    o.append(('Body', 'Leather', *extrude(top, xs, hump))); o.append(('Body', 'Gloss', *extrude([(-.412, .902), (-.428, .79)], np.linspace(-.72, .72, 21)))); o.append(('Body', 'Metal', *extrude([(-.426, .79), (-.420, .782), (-.428, .776)], np.linspace(-.72, .72, 9)))); o.append(('Body', 'Interior', *extrude([(-.428, .776), (-.44, .68), (-.52, .56), (-.70, .42)], xs)))
    P, N, F, uv = quad((.416, .868, -.4155), (.135, 0, 0), (0, .046, .006)); o.append(('Body', 'Dashboard', P, N, F)); P, N, F, uv = quad((.02, .862, -.4165), (.105, 0, 0), (0, .036, .005)); o.append(('Body', 'Screen', P, N, F))
    for x in (-.62, -.17, .20, .64): o.append(('Body', 'Trim', *box((x, .862, -.42), (.052, .030, .006)))); [o.append(('Body', 'Metal', *box((x, .862 + d, -.4135), (.050, .0022, .003)))) for d in (-.018, -.006, .006, .018)]
    o.append(('Body', 'Interior', *box((0, .42, .06), (.125, .16, .52)))); o.append(('Body', 'Gloss', *box((0, .585, -.12), (.105, .006, .26)))); o.append(('Body', 'Leather', *box((0, .60, .36), (.115, .035, .16)))); o.append(('Body', 'Metal', *box((0, .625, -.16), (.012, .035, .012)))); o.append(('Body', 'Leather', *box((0, .675, -.16), (.020, .024, .026))))
    for i in range(5): o.append(('Body', 'Metal', *box((-.07 + i * .035, .745, -.427), (.012, .012, .006))))
    c = np.array([.416, .8935, -.2215]); up = np.array([0, .926, -.377]); ax = np.array([0, .377, .926]); B = np.stack([[1, 0, 0], up, ax]); put = lambda b: (b[0] @ B + c, b[1] @ B, b[2])
    def pad(cx, cy, rx, ry, z, h, taper=0, e=2.6):  # domed cushion with a superellipse outline
        P = []; F = []; n = 48; rs = (0.001, .3, .55, .75, .88, .96, 1., 1.)
        for k, r in enumerate(rs):
            for q in np.linspace(0, 2 * np.pi, n, endpoint=False): ca, sa = np.cos(q), np.sin(q); s = (abs(ca) ** e + abs(sa) ** e) ** (-1 / e); x, y = rx * r * s * ca, ry * r * s * sa; P.append([cx + x * (1 + taper * y / ry), cy + y, z + (h * (1 - r ** 3.2) if k < 7 else -.03)])
        for k in range(len(rs) - 1): F += [w for i in range(n) for w in ([k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n], [k * n + i, (k + 1) * n + (i + 1) % n, k * n + (i + 1) % n])]
        P = np.array(P); F = np.array(F); return put((P, normals(P, F), F))
    sw = lambda m, *a, **k: o.append(('SteeringWheel', m, *pad(*a, **k)))
    sw('Leather', 0, -.004, .066, .050, .004, .016, .16); sw('Metal', 0, .002, .013, .013, .019, .003, 0, 2.)
    for x in (-1, 1): sw('Trim', x * .112, .006, .064, .021, -.012, .008); sw('Metal', x * .118, .017, .050, .004, -.004, .002); sw('Gloss', x * .100, .001, .021, .010, -.002, .004)
    sw('Metal', 0, -.112, .017, .066, -.012, .006, .35)
    return o
def kit():  # track package for the coupe: rear wing, splitter, skirts, diffuser fins
    o = []; w = lambda m, b: o.append(('Kit', m, *b)); xs = np.linspace(-.80, .80, 33)
    af = lambda c, th, cam: [(1 - (1 + np.cos(a)) / 2, th * np.sin(a) * (1.25 - .5 * np.cos(a + np.pi)) * .8) for a in np.linspace(0, 2 * np.pi, 25)]
    for z0, y0, c, an in ((2.10, 1.225, .27, .10), (2.335, 1.272, .10, .42)):
        pr = [(z0 + (u * np.cos(an) + v * np.sin(an)) * c, y0 + (u * np.sin(an) - v * np.cos(an)) * c - .10 * c * np.sin(np.pi * u)) for u, v in af(c, .062, 0)]; P, N, F = extrude(pr, xs); o.append(('Kit', 'Carbon', P, normals(P, F), F)); w('Carbon', (P, -N, F[:, [0, 2, 1]]))
    for s in (-1, 1): w('Paint', box((s * .806, 1.215, 2.27), (.005, .085, .20))); w('Gloss', box((s * .40, 1.10, 2.205), (.006, .125, .055))); w('Gloss', box((s * .40, .985, 2.21), (.028, .008, .08))); w('Carbon', box((s * .885, .152, .0), (.052, .013, .96))); w('Carbon', box((s * .934, .185, .45), (.004, .045, .50)))
    for x in (-.45, -.22, 0, .22, .45): w('Carbon', box((x, .235, 2.20), (.005, .085, .24)))
    for s in (-1, 1): w('Carbon', box((s * .875, .42, -2.02), (.035, .006, .10))); w('Carbon', box((s * .885, .33, -2.03), (.030, .006, .10)))
    u = np.linspace(-.90, .90, 37); fr = -2.405 + .47 * (np.abs(u) / .90) ** 2.6; P = []; N = []; F = []
    for y, n in ((.150, 1), (.128, -1)): k = len(P); [(P.append([x, y, z]), P.append([x, y, -1.86]), N.append([0, n, 0]), N.append([0, n, 0])) for x, z in zip(u, fr)]; F += [q if n > 0 else q[::-1] for i in range(36) for q in ([k + 2 * i, k + 2 * i + 1, k + 2 * i + 2], [k + 2 * i + 2, k + 2 * i + 1, k + 2 * i + 3])]
    k = len(P); [(P.append([x, .150, z]), P.append([x, .128, z]), N.append([0, 0, -1]), N.append([0, 0, -1])) for x, z in zip(u, fr)]; F += [q for i in range(36) for q in ([k + 2 * i, k + 2 * i + 2, k + 2 * i + 1], [k + 2 * i + 1, k + 2 * i + 2, k + 2 * i + 3])]; w('Carbon', (np.array(P), np.array(N, float), np.array(F)))
    return o
def load_coupe():
    out = []; B = SRC + '/bmw-m6/geometry/'; k = .487
    for n, m, f in scene(SRC + '/bmw-m6/bmw-m6.pbrt', B):
        i = int(f[-9:-4])
        if m == 'floor' or m.startswith('Logo') or i in (7, 8, 84, 114) or 'LOGO' in n or 'Logo' in n: continue
        P, N, F = ply(f); P = np.stack([P[:, 2], P[:, 1] + 1.433, P[:, 0] + .1452], 1) * k; N = N[:, [2, 1, 0]]; F = F[:, [0, 2, 1]]
        mt = {'None': 'Trim', 95: 'TailLens', 18: 'Tail', 79: 'Amber', 33: 'Gloss', 113: 'Gloss', 107: 'Interior', 30: 'Gloss', 31: 'Gloss'}.get(i, 'Trim' if m == 'None' else COUPE.get(m))
        g = 'Body'; ax = 'F' if P[:, 2].mean() < 0 else 'R'; s = 'R' if P[:, 0].mean() > 0 else 'L'
        if i == 107: g = 'SteeringWheel'
        if m in ('tire', 'tiresidewall', 'WheelRim'): g = f'Wheel{ax}{s}'
        out.append((g, mt, P, N, F)) if i not in (15, 109, 44) else None
        if i in (15, 109):
            for q in (('L', 'R') if P[:, 0].mean() < 0 else ('R', 'L')): a = (P, N, F) if q == s else flip(P, N, F); out.append((f'Wheel{ax}{q}', 'Disc', *a))
        if i == 44:
            for q in ('L', 'R'):
                a = (P, N, F) if q == s else flip(P, N, F); out.append((f'CaliperFront{q}', 'Caliper', *a)); d = a[0] * 1.; d[:, 2] = 2 * 1.3965 - .0 - (d[:, 2] + 2 * 1.3965); out.append((f'CaliperRear{q}', 'Caliper', d, a[1] * [1, 1, -1], a[2][:, [0, 2, 1]]))
    a = np.linspace(0, 2 * np.pi, 33); # plain round badge over the recess left by the removed one, and a closed rear undertray
    for zc, yc, rr, s in ((2.386, .854, .047, 1), (-2.203, .733, .047, -1)):
        P = [[0, 0, .007]] + [[np.cos(q) * rr * k, np.sin(q) * rr * k, h] for k, h in ((.8, .006), (1, .002), (1.04, -.01)) for q in a]; F = [[0, 1 + i, 2 + i] for i in range(32)] + [x for j in range(2) for i in range(32) for x in ([1 + 33 * j + i, 34 + 33 * j + i, 35 + 33 * j + i], [1 + 33 * j + i, 35 + 33 * j + i, 2 + 33 * j + i])]
        P = np.array(P, float); F = np.array(F); th = .0 if s > 0 else 1.0; c, sn = np.cos(th), np.sin(th); P = np.stack([P[:, 0], P[:, 1] * c + P[:, 2] * sn, P[:, 2] * c - P[:, 1] * sn], 1)
        P = (P * [1, 1, s] + [0, yc, zc]); F = F if s > 0 else F[:, [0, 2, 1]]; out.append(('Body', 'Badge', P, normals(P, F), F))
    out.append(('Body', 'Trim', *box((0, .31, 1.95), (.60, .11, .12)))); out += cabin() + kit()
    return out
CARS = {
 'hayate': dict(load=load_sport, wb=2.9225, hub=dict(F=(.82, .3175, -1.46125), R=(.905, .348, 1.46125)), mid=.24675, eye=(.317, .935, .0), plates=[((0, .285, 2.18), 0)], err=dict(Paint=.00035, Gloss=.0006, Rubber=.0011, Rim=.0006), cap=dict(Paint=60000, Rubber=16000, Interior=26000, Metal=16000, Carbon=12000, Mesh=16000, Disc=6000, Rim=16000)),
 'kaido': dict(load=load_coupe, wb=2.793, hub=dict(F=(.77, .332, -1.3965), R=(.77, .332, 1.3965)), mid=0, eye=(.416, 1.115, .16), plates=[((0, .52, 2.4), 0), ((0, .417, -2.36), 1)], err=dict(Paint=0, Gloss=0, Rubber=.0011), cap=dict(Paint=200000, Rubber=16000, Leather=9000, Mesh=9000, Disc=6000, Rim=16000)),
}
def dropn(v): return np.array(v, float)
def build(name):
    C = CARS[name]; parts = C['load'](); print(name, 'source triangles', sum(len(p[4]) for p in parts))
    LOG('loaded')
    by = {}
    for g, m, P, N, F in parts:
        u, inv = np.unique(F.ravel(), return_inverse=True); by.setdefault((g, m), []).append((P[u] - [0, 0, C['mid']], N[u], inv.reshape(-1, 3)))
    del parts; M = {}
    for k, L in by.items():
        o = 0; A = []; B = []; I = []
        for P, N, F in L: A.append(P); B.append(N); I.append(F + o); o += len(P)
        P, N, F = np.concatenate(A), np.concatenate(B), np.concatenate(I); key = np.concatenate([(P * 2e4).round(), (N * 60).round()], 1).astype('i4'); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); F = inv.ravel()[F]; F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]; M[k] = (P[first], N[first], F)
    del by; LOG('merged'); GL = ('Glass', 'Lens', 'LensRed'); occ = [(P, F) for (g, m), (P, N, F) in M.items() if m not in GL]
    # remove triangles never seen from outside or from the driver's seat
    vis = visible(occ, [P + N * .002 for P, N, F in M.values()], eyes=[C['eye'], tuple(np.array(C['eye']) + (0, 0, .15)), tuple(np.array(C['eye']) + (-.25, 0, -.1))])
    LOG('visible'); recs = []; keys = []
    for (k, (P, N, F)), v in zip(M.items(), vis):
        keep = F[(v[F] > 0).any(1)] if k[1] not in GL else F; 
        if len(keep) < 2: continue
        e = C['err'].get(k[1], .0009); cap = C['cap'].get(k[1], 9000); u, inv = np.unique(keep.ravel(), return_inverse=True); recs.append((P[u], N[u], inv.reshape(-1, 3), 0 if k[0] == 'Kit' else e, cap)); keys.append(k)
    LOG('simplify', sum(len(r[2]) for r in recs)); S = simplify(recs, NODE, HERE); groups = {}
    LO = dict(Body=11000, WheelFL=700, WheelFR=700, WheelRL=700, WheelRR=700); lo = []; lk = []
    for k, r, F in zip(keys, recs, S):
        groups.setdefault(k[0], []).append((k[1], *compact(r[0], r[1], F)))
    for g, L in list(groups.items()):
        if g not in LO and g != 'Body': continue
        T = sum(len(p[3]) for p in L)
        for m, P, N, F in L:
            if m in ('Interior', 'InteriorHi', 'Leather', 'LeatherHi', 'Metal', 'Mech', 'Screen', 'Lens', 'LensRed') and g == 'Body': continue
            lo.append((P, N, F, .007, max(60, int(LO[g] * len(F) / T * (1.5 if m in ('Paint', 'Gloss') else .8))))); lk.append((g, m))
    if 'Kit' in groups: groups['Kit_lo'] = [list(p) for p in groups['Kit']]
    for (g, m), r, F in zip(lk, lo, simplify(lo, NODE, HERE)): 
        if len(F): groups.setdefault(('Glass' if m == 'Glass' else g) + '_lo', []).append((m, *compact(r[0], r[1], F)))
    # glass goes to its own group; occlusion bake on the final vertices
    G2 = {}; planar = lambda P: np.stack([(P[:, 0] - P[:, 0].min()) / np.ptp(P[:, 0]), 1 - (P[:, 1] - P[:, 1].min()) / np.ptp(P[:, 1])], 1)
    for g, L in groups.items():
        for m, P, N, F in L: G2.setdefault('Glass' if m in GL and g == 'Body' else g, []).append([m, P, N, F, None, planar(P) if m in ('Dashboard', 'Screen') else None])
    for c, back in C['plates']: P, N, F, uv = quad((c[0], c[1], 0), (-.165 if back else .165, 0, 0), (0, .0825 * .98, 0)); zz = [surf_z(M, c[0] + dx, c[1] + dy, back) for dx in (-.15, 0, .15) for dy in (-.075, -.04, 0, .04, .075)]; zz = [v for v in zz if v is not None]; z = (min if back else max)(zz) if zz else None; print('plate', c, 'surface', z); P[:, 2] = (z if z is not None else c[2]) + (-.008 if back else .008); G2['Body'].append(['License', P, N, F, None, uv])
    stat = [(p[1], p[3]) for p in G2['Body'] if p[0] not in GL] + [(p[1], p[3]) for g in G2 if g.startswith('Wheel') and not g.endswith('_lo') for p in G2[g]]
    for g, L in G2.items():
        wh = g.startswith('Wheel') or g.startswith('Caliper'); o = [(p[1], p[3]) for p in L] if wh else stat
        for p, a in zip(L, occlusion(o, [(p[1], p[2]) for p in L])): p[4] = np.clip(a * 1.12, .03, 1)
    # wheels and calipers are stored about their hub
    for g, L in G2.items():
        m = re.match(r'Wheel([FR])([LR])', g) or re.match(r'Caliper(F|R)\w+?([LR])$', g)
        if m: h = C['hub'][m.group(1)]; c = np.array([h[0] * (1 if m.group(2) == 'R' else -1), h[1], h[2]]); [p.__setitem__(1, p[1] - c) for p in L]
    glb(f'{OUT}/{name}.glb', G2); print(name, {g: sum(len(p[3]) for p in L) for g, L in G2.items()}, os.path.getsize(f'{OUT}/{name}.glb') // 1024, 'KB')
    if PREV: preview(G2, C, f'{PREV}/c_{name}')
for n in ONLY: build(n)
