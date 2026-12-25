"""Gives the concept car a modelled tail: a cut-out with depth, light blade, louvres, exhausts, lip spoiler and diffuser.
usage: python3 tools/concept_tail.py car.glb(from build_models.mjs) out.glb [preview.jpg]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshlib import *
J, B = readglb(sys.argv[1]); mats = [m['name'] for m in J['materials']]; body = next(n for n in J['nodes'] if n['name'] == 'Body'); lo = next(n for n in J['nodes'] if n['name'] == 'Body_lo')
def prim(node, name):
    M = mat(node); 
    for p in J['meshes'][node['mesh']]['primitives']:
        if mats[p['material']] == name: A = p['attributes']; N = acc(J, B, A['NORMAL']); return p, acc(J, B, A['POSITION'])[:, :3] @ M[:3, :3].T + M[:3, 3], N[:, :3] / np.linalg.norm(N[:, :3], axis=1, keepdims=True), acc(J, B, p['indices']).reshape(-1, 3).astype('i8'), [acc(J, B, A[k]) for k in ('TEXCOORD_0', 'TEXCOORD_1') if k in A]
half = np.array([(0, .80), (.45, .802), (.90, .775), (.955, .70), (.90, .60), (.60, .535), (.30, .512), (0, .512)]); POLY = np.concatenate([half, (half * [-1, 1])[1:-1][::-1]])
def inside_edges(Q):  # signed distance to each polygon edge, >0 inside
    a = POLY; b = np.roll(POLY, -1, 0); e = b - a; n = np.stack([e[:, 1], -e[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True); d = np.einsum('ij,kij->ki', n, Q[:, None, :] - a[None]); return d if np.median(((Q.mean(0) * 0 + [0, .65]) - a[0]) @ n[0]) > 0 else -d
def clip(V, d, keep):  # V: polygon vertices (k, attrs), d: signed distance
    out = []
    for i in range(len(V)):
        j = (i + 1) % len(V); a, b = d[i] * keep, d[j] * keep
        if a >= 0: out.append(V[i])
        if a * b < 0: out.append(V[i] + (V[j] - V[i]) * (a / (a - b)))
    return np.array(out)
def cut(P, N, F, uvs):
    A = np.concatenate([P, N, *uvs], 1); T = P[F]; c = T.mean(1); fn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); D = inside_edges(P[:, :2]); cand = (T[:, :, 2].min(1) > 1.5) & (fn[:, 2] > 0) & ~(D[F].max(1) < 0).any(1); keep = [F[~cand]]; V = [A]; o = len(A); new = []
    for f in F[cand]:
        poly = A[f]
        for e in range(len(POLY)):
            d = inside_edges(poly[:, :2])[:, e]; out = clip(poly, d, -1)
            if len(out) >= 3: V.append(out); new += [[o, o + k, o + k + 1] for k in range(1, len(out) - 1)]; o += len(out)
            poly = clip(poly, d, 1)
            if len(poly) < 3: break
    return np.concatenate(V), np.concatenate([keep[0], np.array(new).reshape(-1, 3)])
p1, P, N, F, uv = prim(body, 'Paint 1 Carmine'); src = {('Body', 'x'): (P, N, F)}; _, P2, N2, F2, _ = prim(body, 'Paint 2 Carmine'); src2 = {('Body', 'x'): (P, N, F), ('Body', 'y'): (P2, N2, F2)}
cache = {}
def Z(x, y):
    k = (round(abs(x), 3), round(y, 3))
    if k not in cache: z = surf_z(src2, k[0], k[1], False); cache[k] = z if z is not None and z > 1.5 else np.nan
    return cache[k]
A, Fc = cut(P, N, F, uv); parts = []  # (material, P, N, F)
def add(m, P, F, N=None, smooth=False):
    P = np.array(P, float); F = np.array(F)
    if N is None and not smooth: P = P[F].reshape(-1, 3); F = np.arange(len(P)).reshape(-1, 3)
    parts.append((m, P, normals(P, F) if N is None else N, F))
def strip(m, rings, closed=False, smooth=True, flip=False):  # list of equal-length point rings
    n = len(rings[0]); P = np.concatenate(rings); F = []
    for r in range(len(rings) - 1):
        for i in range(n if closed else n - 1): a, b, c, d = r * n + i, r * n + (i + 1) % n, (r + 1) * n + i, (r + 1) * n + (i + 1) % n; F += [[a, b, d], [a, d, c]]
    F = np.array(F); F = F[:, [0, 2, 1]] if flip else F; add(m, P, F, smooth=smooth)
def path(pts, step): # resample a polyline
    pts = np.array(pts, float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; t = np.linspace(0, L[-1], max(2, int(L[-1] / step) + 1)); return np.stack([np.interp(t, L, pts[:, k]) for k in range(pts.shape[1])], 1)
ctr = np.array([0, .655]); per = path(np.concatenate([POLY, POLY[:1]]), .016)[:-1]
def inset(d): 
    t = np.roll(per, -1, 0) - np.roll(per, 1, 0); n = np.stack([-t[:, 1], t[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True); n *= np.sign(((ctr - per) * n).sum(1).mean()); return per + n * d
def ring(d, depth, w=1.): q = inset(d) if d < .05 else ctr + (inset(.02) - ctr) * w; return np.array([[x, y, Z(*(per[i] if d < .05 else (x, y))) - depth] for i, (x, y) in enumerate(q)])
wind = 1 if np.cross(np.r_[per[1] - per[0], 0], np.r_[ctr - per[0], 0])[2] > 0 else 0
strip('Gloss', [ring(0, -.0015), ring(.006, .001), ring(.012, .012)], True, True, not wind); strip('Trim', [ring(.012, .012), ring(.016, .105)], True, True, not wind)
strip('Mesh', [ring(9, .105, w) for w in (1, .8, .6, .4, .2, .02)], True, True, not wind)
def tube(m, pts, w, h, dep):  # box-section blade following the skin at depth dep
    p = path(pts, .012); t = np.gradient(p, axis=0); n = np.stack([-t[:, 1], t[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True); z = np.array([Z(*q) for q in p]) - dep; R = [np.c_[p + n * a * w, z + b] for a, b in ((-.5, -h), (-.5, -.002), (-.3, 0), (.3, 0), (.5, -.002), (.5, -h))]
    for a, b in zip(R, R[1:]): strip(m, [a, b], smooth=True, flip=False)
S = lambda pts: [(-x, y) for x, y in pts]
blade = [(0, .772), (.45, .773), (.875, .748), (.918, .70), (.872, .625), (.62, .568)]; full = S(blade)[1:][::-1] + blade; tube('Tail', full, .0135, .030, .022); tube('Gloss', [(x * .985, y - .016 if y > .7 else y + .016) for x, y in full], .010, .04, .030)
for s in (-1, 1):
    for k, y in enumerate((.610, .650, .690, .730)): x1 = (.66, .80, .845, .82)[k]; tube('Gloss', [(s * .27, y), (s * x1, y)][::1 if s > 0 else -1], .008, .055, .034)
    tube('Tail', [(s * .84, .690), (s * .60, .690)][::1 if s < 0 else -1], .006, .01, .030)
a = np.linspace(0, 2 * np.pi, 41)
for s in (-1, 1):  # exhausts, exiting through a gloss shroud in the middle of the panel
    c = np.array([s * .115, .630]); z = Z(*c); R = lambda r, d: np.c_[c[0] + np.cos(a) * r, c[1] + np.sin(a) * r, np.full(41, z - d)]
    strip('Chrome', [R(.066, .10), R(.066, .006), R(.063, .0), R(.056, .0), R(.053, .006), R(.053, .05)], flip=True); strip('Trim', [R(.053, .05), R(.048, .14), R(.001, .14)], flip=True); strip('Gloss', [R(.090, .10), R(.078, .035), R(.067, .032)], flip=True)
for y, h in ((.722, .012),): tube('Gloss', [(-.25, y), (.25, y)], h, .07, .03)
x = np.linspace(-.80, .80, 81)  # carbon lip along the trailing edge of the deck
sec = [(-.045, .0), (-.02, .012), (.028, .028), (.036, .027), (.030, .014), (.008, -.022)]; 
def lip(dz, dy): e = 1 - .75 * np.clip((np.abs(x) - .55) / .25, 0, 1) ** 2; return np.array([[u, .885 + dy * k + (-.03 * max(0, abs(u) - .5)), Z(u, round(.885 - .03 * max(0, abs(u) - .5), 3)) + dz * k - .002] for u, k in zip(x, e)])
R = [lip(*q) for q in sec]; [strip('Carbon', [p, q], smooth=True) for p, q in zip(R, R[1:])]
for x0 in (-.56, -.34, .34, .56, -.12, .12):  # diffuser fins
    y0 = .235 if abs(x0) > .2 else .215; pr = [(1.50, .165), (1.96, .100), (2.055, .125), (2.045, y0), (1.95, y0), (1.50, .20)]; w = .006; L = np.array([[x0 - w, y, z] for z, y in pr]); Q = L + [2 * w, 0, 0]; add('Carbon', L, [[0, i + 1, i] if 0 else [0, i, i + 1] for i in range(1, 5)]); add('Carbon', Q, [[0, i + 1, i] for i in range(1, 5)]); strip('Carbon', [np.r_[L, L[:1]], np.r_[Q, Q[:1]]], smooth=False)
strip('Trim', [np.array([[u, .165, 1.45] for u in x * .8]), np.array([[u, .215, 1.96] for u in x * .8])], flip=False)
# far version: flat dark panel with the light blade drawn on the skin
lop = []; keep = parts; parts = []; strip('Gloss', [np.c_[inset(0), [Z(*q) + .006 for q in per]], np.array([[0, .655, Z(0, .655) + .006]] * len(per))], True, True, not wind); tube('Tail', full, .018, .004, -.010); lop = parts; parts = keep
# occlusion against the whole car
occ = [(A[:, :3], Fc)]
for q in J['meshes'][body['mesh']]['primitives']:
    if q is not p1 and q is not None: M = mat(body); occ.append((acc(J, B, q['attributes']['POSITION'])[:, :3] @ M[:3, :3].T + M[:3, 3], acc(J, B, q['indices']).reshape(-1, 3).astype('i8')))
occ += [(P, F) for m, P, N, F in parts]; ao = occlusion(occ, [(P, N) for m, P, N, F in parts])
# ---- write back
def put(arr, comp, typ, target, norm=False, mm=False):
    while len(B) % 4: B.append(0)
    o = len(B); B.extend(arr.tobytes()); J['bufferViews'].append(dict(buffer=0, byteOffset=o, byteLength=arr.nbytes, target=target, **({'byteStride': arr.strides[0]} if target == 34962 else {}))); a = dict(bufferView=len(J['bufferViews']) - 1, componentType=comp, count=len(arr) if target == 34962 else arr.size, type=typ)
    if norm: a['normalized'] = True
    if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    J['accessors'].append(a); return len(J['accessors']) - 1
def nrm(N): n = np.zeros((len(N), 4), '<i2'); n[:, :3] = (N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9) * 32767).round(); return n
def mi(m):
    if m not in mats: mats.append(m); J['materials'].append(dict(name=m))
    return mats.index(m)
def node(name, prims): J['meshes'].append(dict(name=name, primitives=prims)); J['nodes'].append(dict(name=name, mesh=len(J['meshes']) - 1)); J['scenes'][0]['nodes'].append(len(J['nodes']) - 1)
A, _, Fc = compact(A, A, Fc); J['meshes'][body['mesh']]['primitives'].remove(p1)
at = dict(POSITION=put(A[:, :3].astype('<f4'), 5126, 'VEC3', 34962, mm=True), NORMAL=put(nrm(A[:, 3:6]), 5122, 'VEC3', 34962, True)); [at.__setitem__(f'TEXCOORD_{k}', put(np.ascontiguousarray(A[:, 6 + 2 * k:8 + 2 * k]).astype('<f4'), 5126, 'VEC2', 34962)) for k in range(len(uv))]
prims = [dict(attributes=at, indices=put(Fc.astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=p1['material'])]
def merged(ps, aos=None):
    by = {}; out = []
    for k, (m, P, N, F) in enumerate(ps): by.setdefault(m, []).append((P, N, F, aos[k] if aos else np.ones(len(P))))
    for m, L in by.items():
        o = 0; I = []; [(I.append(F + sum(len(q[0]) for q in L[:i]))) for i, (P, N, F, a) in enumerate(L)]; P, N, a = (np.concatenate([q[k] for q in L]) for k in (0, 1, 3)); c = np.zeros((len(P), 4), 'u1'); c[:, 0] = np.clip(a * 1.12, .03, 1) * 255
        out.append(dict(attributes=dict(POSITION=put(P.astype('<f4'), 5126, 'VEC3', 34962, mm=True), NORMAL=put(nrm(N), 5122, 'VEC3', 34962, True), _AO=put(c, 5121, 'SCALAR', 34962, True)), indices=put(np.concatenate(I).astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=mi(m)))
    return out
node('Body_1', prims + merged(parts, ao)); node('Body_lo_1', merged(lop)); J['buffers'][0]['byteLength'] = len(B)
while len(B) % 4: B.append(0)
J['buffers'][0]['byteLength'] = len(B); j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(sys.argv[2], 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x004E4942) + bytes(B)); print('tail triangles', sum(len(p[3]) for p in parts), 'nan', any(np.isnan(p[1]).any() for p in parts), len(B) // 1024, 'KB')
if len(sys.argv) > 3:
    ps = [(A[:, :3], A[:, 3:6], Fc, COL['Paint'], None)] + [(P, N, F, COL[m], None) for m, P, N, F in parts]
    for q in J['meshes'][body['mesh']]['primitives']: M = mat(body); ps.append((acc(J, B, q['attributes']['POSITION'])[:, :3] @ M[:3, :3].T + M[:3, 3], acc(J, B, q['attributes']['NORMAL'])[:, :3], acc(J, B, q['indices']).reshape(-1, 3).astype('i8'), (.8, .8, .8) if mats[q['material']] == 'License' else (.04, .04, .045), None))
    v = lambda e, a, f: rendao(ps, np.array(e, float), np.array(a, float), f, 900, 560); cv2.imwrite(sys.argv[3], cv2.vconcat([cv2.hconcat([v((0, .75, 6), (0, .55, 0), 20), v((1.9, 1.1, 4.4), (0, .52, 1.7), 34)]), cv2.hconcat([v((.9, .8, 3.1), (.3, .6, 1.9), 40), v((3.5, .9, 3.6), (0, .55, 1.4), 30)])]))
