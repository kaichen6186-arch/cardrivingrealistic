"""Remodels the Hayate (720S-like) rear to modern supercar language: full-width black panel + slim LED blade,
deep mesh outlet with backing, quad low exhaust tips, carbon diffuser with fins, ducktail lip.
Reference: Ferrari 296 GTB black-screen bar + integrated spoiler, Huracan meshed outlet + quad tips flanking diffuser,
McLaren 720S slat lights + low valance. Usage: python3 tools/hayate_tail.py in.glb out.glb [preview.jpg]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshlib import *
J, B = readglb(sys.argv[1]); mats = [m['name'] for m in J['materials']]
body = next(n for n in J['nodes'] if n['name'] == 'Body'); lo = next(n for n in J['nodes'] if n['name'] == 'Body_lo')
def prim(node, name):
    M = mat(node)
    for p in J['meshes'][node['mesh']]['primitives']:
        if mats[p['material']] == name:
            A = p['attributes']; N = acc(J, B, A['NORMAL'])
            return p, acc(J, B, A['POSITION'])[:, :3] @ M[:3, :3].T + M[:3, 3], N[:, :3] / np.linalg.norm(N[:, :3], axis=1, keepdims=True), acc(J, B, p['indices']).reshape(-1, 3).astype('i8')
# surf_z source: Paint only for the upper rear (Carbon/Gloss include interior surfaces that make Z noisy).
# The low valance uses a fixed bulge profile instead (Carbon diffuser max 2.07 at bottom -> Paint 2.03 at top).
_, PP, PN, PF = prim(body, 'Paint')
M = {('Body', 'Paint'): (PP, PN, PF)}
# The source Paint mesh contains interior and deck triangles, so a generic ray/height
# query is not a reliable rear-surface query.  These smooth profiles describe the
# new fascia itself; the old tail is removed and this panel sits just behind it.
# Rear skin of the source body, fitted to rear-facing Paint triangles (tools/rear_fit.py):
# z = sum c * (x^2)^i * y^j over the listed (i, j) terms.  RMS 1.1 cm, max 3 cm on the skin.
_RC = [0.537919, 8.949174, -16.404612, 9.312687, 0.246669, -5.912118, 15.060329, -10.949530, 1.344812, -4.114068, 3.519320]
_RT = [(0, 0), (0, 1), (0, 2), (0, 3), (1, 0), (1, 1), (1, 2), (1, 3), (2, 0), (2, 1), (2, 2)]
def Z(x, y):
    u = min(float(x) ** 2, 1.32); v = min(max(float(y), .30), 1.0)
    return sum(c * u ** i * v ** j for c, (i, j) in zip(_RC, _RT))
parts = []  # (material, P, N, F)
def add(m, P, F, N=None):
    P = np.array(P, float); F = np.array(F)
    if N is None:
        P = P[F].reshape(-1, 3); F = np.arange(len(P)).reshape(-1, 3)
    parts.append((m, P, normals(P, F) if N is None else N, F))
def strip(m, rings, closed=False, flip=False):
    n = len(rings[0]); P = np.concatenate(rings); F = []
    for r in range(len(rings) - 1):
        for i in range(n if closed else n - 1):
            a, b, c, d = r * n + i, r * n + (i + 1) % n, (r + 1) * n + i, (r + 1) * n + (i + 1) % n
            F += [[a, b, d], [a, d, c]]
    F = np.array(F); F = F[:, [0, 2, 1]] if flip else F
    add(m, P, F)
def path(pts, step):
    pts = np.array(pts, float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    t = np.linspace(0, L[-1], max(2, int(L[-1] / step) + 1))
    return np.stack([np.interp(t, L, pts[:, k]) for k in range(pts.shape[1])], 1)
def tube(m, pts, w, h, dep):
    p = path(pts, .012); t = np.gradient(p, axis=0); n = np.stack([-t[:, 1], t[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True)
    z = np.array([Z(*q) for q in p]) + dep
    R = [np.c_[p + n * a * w, z + b] for a, b in ((-.5, -h), (-.5, -.002), (-.3, 0), (.3, 0), (.5, -.002), (.5, -h))]
    for a, b in zip(R, R[1:]): strip(m, [a, b])
def panel(m, x0, x1, y0, y1, off, nx=24, ny=4, zfunc=None):
    xs = np.linspace(x0, x1, nx); ys = np.linspace(y0, y1, ny)
    if zfunc is None:
        rings = [np.array([[x, y, Z(x, y) + off] for x in xs]) for y in ys]
    else:
        rings = [np.array([[x, y, zfunc(x, y) + off] for x in xs]) for y in ys]
    strip(m, rings)
def Zval(x, y):  # low valance bulge: 2.07 at y=0.12 -> 2.03 at y=0.52
    return 2.07 - np.clip((y - .12) / .40, 0, 1) * .04 - .045 * (abs(x) / .70) ** 2
def shaped(m, rows, off=0., zfunc=None, nx=25):
    # rows: (y, half-width), from top to bottom.  The taper is important:
    # a rectangular rear panel looks like a truck bumper, not a supercar fascia.
    rings = []
    for y, hw in rows:
        xs = np.linspace(-hw, hw, nx)
        rings.append(np.array([[x, y, (zfunc(x, y) if zfunc else Z(x, y)) + off] for x in xs]))
    strip(m, rings)
def ribbon(m, pts, half, off):
    p = path(pts, .012)
    lo = np.array([[x, y - half, Z(x, y - half) + off] for x, y in p])
    hi = np.array([[x, y + half, Z(x, y + half) + off] for x, y in p])
    strip(m, [lo, hi])
# --- shaped black gloss panel (296-style black screen) ---
shaped('Gloss', [(.80, .72), (.77, .82), (.70, .84), (.64, .78), (.60, .70)], .018, nx=31)
# --- slim LED blade: one clean red ribbon with a dark surround ---
blade = [(-.76, .745), (-.40, .75), (0, .75), (.40, .75), (.76, .745)]
ribbon('Gloss', blade, .027, .026)
ribbon('Tail', blade, .010, .039)
# --- engine mesh outlet with dark backing for depth; tapered to follow the bumper ---
shaped('Trim', [(.64, .70), (.60, .72), (.54, .65), (.50, .56)], -.020, nx=25)
shaped('Mesh', [(.64, .70), (.60, .72), (.54, .65), (.50, .56)], .016, nx=25)
# --- quad low exhaust tips (720S/Huracan style) ---
a = np.linspace(0, 2 * np.pi, 25)
for cx in (-.43, -.24, .24, .43):
    cy = .30; cz = Zval(cx, cy) + .035
    R = lambda r, z: np.c_[cx + np.cos(a) * r, cy + np.sin(a) * r, np.full(25, z)]
    strip('Chrome', [R(.040, cz - .055), R(.040, cz), R(.037, cz + .004), R(.031, cz + .004), R(.031, cz - .018), R(.028, cz - .018)], flip=True)
    strip('Trim', [R(.028, cz - .018), R(.026, cz - .055), R(.001, cz - .055)], flip=True)
    strip('Gloss', [R(.051, cz - .055), R(.047, cz - .008), R(.041, cz - .006)], flip=True)
# --- carbon valance + diffuser, tapered rather than a rectangular slab ---
shaped('Carbon', [(.51, .58), (.43, .56), (.34, .52), (.25, .48), (.16, .43), (.12, .38)], .010, zfunc=Zval, nx=25)
for x0 in (-.50, -.25, 0, .25, .50):
    pr = [(1.92, .10), (2.02, .08), (2.07, .12), (2.06, .26), (1.98, .26), (1.92, .14)]
    w = .006; L = np.array([[x0 - w, y, z] for z, y in pr]); Q = L + [2 * w, 0, 0]
    add('Carbon', L, [[0, i + 1, i] for i in range(1, 5)])
    add('Carbon', Q, [[0, i + 1, i] for i in range(1, 5)])
    strip('Carbon', [np.r_[L, L[:1]], np.r_[Q, Q[:1]]])
# --- ducktail lip spoiler (subtle, like 720S) ---
x = np.linspace(-.80, .80, 65)
sec = [(-.045, .0), (-.02, .012), (.028, .028), (.036, .027), (.030, .014), (.008, -.022)]
def lip(dz, dy):
    e = 1 - .75 * np.clip((np.abs(x) - .55) / .25, 0, 1) ** 2
    return np.array([[u, .86 + dy * k + (-.02 * max(0, abs(u) - .5)), Z(u, round(.86 - .02 * max(0, abs(u) - .5), 3)) + dz * k - .002] for u, k in zip(x, e)])
R = [lip(*q) for q in sec]
for p, q in zip(R, R[1:]): strip('Carbon', [p, q])
# --- license plate on valance between mesh and diffuser ---
# plate geometry with UVs handled separately (needs TEXCOORD_0)
plate_P = np.array([[-.26, .40, Zval(0, .40) + .022], [.26, .40, Zval(0, .40) + .022], [.26, .50, Zval(0, .50) + .022], [-.26, .50, Zval(0, .50) + .022]], float)
plate_F = np.array([[0, 1, 2], [0, 2, 3]])
plate_UV = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float)
# far version: same parts (tail is small; reuse hi geometry for lo)
lop = list(parts)
# ---- filter old geometry: remove rear Chrome shrouds, old Tail lights, old License ----
def filt(P, F, keep):
    c = P[F].mean(1); k = keep(c)
    return F[k]
# collect old prims to rewrite
rewrites = {}  # (node_name, prim_index) -> new F
for node in (body, lo):
    Mnode = mat(node)
    for idx, p in enumerate(J['meshes'][node['mesh']]['primitives']):
        mn = mats[p['material']]
        P = acc(J, B, p['attributes']['POSITION'])[:, :3] @ Mnode[:3, :3].T + Mnode[:3, 3]
        F = acc(J, B, p['indices']).reshape(-1, 3).astype('i8')
        if mn == 'Chrome':
            # keep front (z<1.4), drop rear exhaust shrouds
            F2 = filt(P, F, lambda c: c[:, 2] < 1.4)
            if len(F2) != len(F): rewrites[(node['name'], idx)] = F2
        elif mn == 'Tail':
            # drop all (replaced by new blade)
            rewrites[(node['name'], idx)] = np.zeros((0, 3), dtype='i8')
        elif mn == 'License':
            rewrites[(node['name'], idx)] = np.zeros((0, 3), dtype='i8')
print('rewrites', {k: len(v) for k, v in rewrites.items()})
# ---- write back (append buffers, add Body_1 / Body_lo_1) ----
def put(arr, comp, typ, target, norm=False, mm=False):
    while len(B) % 4: B.append(0)
    o = len(B); B.extend(arr.tobytes()); J['bufferViews'].append(dict(buffer=0, byteOffset=o, byteLength=arr.nbytes, target=target, **({'byteStride': arr.strides[0]} if target == 34962 else {})))
    a = dict(bufferView=len(J['bufferViews']) - 1, componentType=comp, count=len(arr) if target == 34962 else arr.size, type=typ)
    if norm: a['normalized'] = True
    if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    J['accessors'].append(a); return len(J['accessors']) - 1
def nrm(N):
    n = np.zeros((len(N), 4), '<i2'); n[:, :3] = (N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9) * 32767).round(); return n
def mi(m):
    if m not in mats: mats.append(m); J['materials'].append(dict(name=m))
    return mats.index(m)
def node_new(name, prims):
    J['meshes'].append(dict(name=name, primitives=prims)); J['nodes'].append(dict(name=name, mesh=len(J['meshes']) - 1)); J['scenes'][0]['nodes'].append(len(J['nodes']) - 1)
# rewrite filtered prims in place
for node in (body, lo):
    for idx, p in enumerate(J['meshes'][node['mesh']]['primitives']):
        key = (node['name'], idx)
        if key not in rewrites: continue
        F2 = rewrites[key]
        if len(F2) == 0:
            p['indices'] = put(np.zeros(0, dtype='<u4'), 5125, 'SCALAR', 34963)
        else:
            p['indices'] = put(F2.astype('<u4').ravel(), 5125, 'SCALAR', 34963)
def merged(ps, with_plate=False):
    by = {}; out = []
    for m, P, N, F in ps: by.setdefault(m, []).append((P, N, F))
    for m, L in by.items():
        o = 0; I = []
        for i, (P, N, F) in enumerate(L): I.append(F + sum(len(q[0]) for q in L[:i]))
        P = np.concatenate([q[0] for q in L]); N = np.concatenate([q[1] for q in L])
        c = np.zeros((len(P), 4), 'u1'); c[:, 0] = 255
        at = dict(POSITION=put(P.astype('<f4'), 5126, 'VEC3', 34962, mm=True), NORMAL=put(nrm(N), 5122, 'VEC3', 34962, True), _AO=put(c, 5121, 'SCALAR', 34962, True))
        out.append(dict(attributes=at, indices=put(np.concatenate(I).astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=mi(m)))
    if with_plate:
        # plate needs UVs
        PN = normals(plate_P, plate_F)
        at = dict(POSITION=put(plate_P.astype('<f4'), 5126, 'VEC3', 34962, mm=True), NORMAL=put(nrm(PN), 5122, 'VEC3', 34962, True), _AO=put(np.full((4, 4), 255, dtype='u1'), 5121, 'SCALAR', 34962, True), TEXCOORD_0=put(plate_UV.astype('<f4'), 5126, 'VEC2', 34962))
        out.append(dict(attributes=at, indices=put(plate_F.astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=mi('License')))
    return out
node_new('Body_1', merged(parts, with_plate=True))
node_new('Body_lo_1', merged(lop, with_plate=False))
J['buffers'][0]['byteLength'] = len(B)
while len(B) % 4: B.append(0)
J['buffers'][0]['byteLength'] = len(B); j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
open(sys.argv[2], 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x004E4942) + bytes(B))
print('hayate tail triangles', sum(len(p[3]) for p in parts), 'nan', any(np.isnan(p[1]).any() for p in parts), len(B) // 1024, 'KB')
if len(sys.argv) > 3:
    # Render the complete body, not just the new parts, so openings and the fascia
    # can be judged in context.  Apply the same old-tail filters used in the GLB.
    ps = [(P, N, F, COL.get(m, (.4, .4, .4)), None) for m, P, N, F in parts]
    ps.append((plate_P, normals(plate_P, plate_F), plate_F, COL['License'], None))
    for node in (body,):
        Mnode = mat(node)
        for idx, p in enumerate(J['meshes'][node['mesh']]['primitives']):
            mn = mats[p['material']]
            P = acc(J, B, p['attributes']['POSITION'])[:, :3] @ Mnode[:3, :3].T + Mnode[:3, 3]
            N = acc(J, B, p['attributes']['NORMAL'])[:, :3]
            F = acc(J, B, p['indices']).reshape(-1, 3).astype('i8')
            if mn == 'Chrome': F = filt(P, F, lambda c: c[:, 2] < 1.4)
            elif mn in ('Tail', 'License'): F = np.zeros((0, 3), dtype='i8')
            ps.append((P, N, F, COL.get(mn, (.4, .4, .4)), None))
    v = lambda e, a, f: rendao(ps, np.array(e, float), np.array(a, float), f, 900, 560)
    import cv2
    cv2.imwrite(sys.argv[3], cv2.vconcat([cv2.hconcat([v((0, .75, 6), (0, .55, 0), 20), v((1.9, 1.1, 4.4), (0, .52, 1.7), 34)]), cv2.hconcat([v((.9, .8, 3.1), (.3, .6, 1.9), 40), v((3.5, .9, 3.6), (0, .55, 1.4), 30)])]))
