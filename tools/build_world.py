"""Bakes the island: eroded terrain, engineered loop road, masks.  build_world.py OUT_DIR [preview.png]"""
import sys, json, gzip, math, numpy as np
from numba import njit
from scipy.ndimage import gaussian_filter, zoom, map_coordinates, distance_transform_edt
from scipy.spatial import cKDTree
from scipy.interpolate import CubicSpline
OUT = sys.argv[1]; N = 2048; W = 4096.; CELL = W / N; FN = 1024; FW = 24576.
rng = np.random.default_rng(12)
def grid(n, w): a = (np.arange(n) + .5) / n * w - w / 2; return np.meshgrid(a, a)      # x (cols), z (rows); samples at texel centres
class Noise:
    def __init__(s, seed): r = np.random.default_rng(seed); s.p = r.permutation(512); a = r.random(512) * 2 * np.pi; s.g = np.stack([np.cos(a), np.sin(a)], 1)
    def __call__(s, x, y):
        xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi
        def gr(i, j): h = s.g[s.p[(s.p[(xi + i) & 511] + yi + j) & 511]]; return h[..., 0] * (fx - i) + h[..., 1] * (fy - j)
        u = fx**3 * (fx * (fx * 6 - 15) + 10); v = fy**3 * (fy * (fy * 6 - 15) + 10)
        return ((gr(0,0) * (1-u) + gr(1,0) * u) * (1-v) + (gr(0,1) * (1-u) + gr(1,1) * u) * v) * 1.5
def fbm(x, y, f, o, seed, gain=.5): return sum(gain**i * Noise(seed + i)(x * f * 2.03**i + i * 17.3, y * f * 2.03**i - i * 9.1) for i in range(o))
def ridged(x, y, f, o, seed, gain=.5):
    t = 0; w = 1.; a = 1.
    for i in range(o): n = 1 - np.abs(Noise(seed + i)(x * f * 2.07**i + i * 7.7, y * f * 2.07**i + i * 3.3)); n = n * n * w; w = np.clip(n * 1.6, 0, 1); t = t + n * a; a *= gain
    return t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
G = lambda x, z, cx, cz, sx, sz: np.exp(-((x - cx) / sx)**2 - ((z - cz) / sz)**2)

def coast(x): return 1330 + 70 * np.sin(x / 430 + .6) + 45 * np.sin(x / 170 + 2) + 18 * np.sin(x / 61) + 120 * ss(900, 1900, x) - 150 * ss(1200, 2600, np.abs(x)) 
FUJI = (-4300, -7200)
def base(x, z):
    wx = x + 160 * fbm(x, z, 1/900, 3, 40); wz = z + 160 * fbm(x, z, 1/900, 3, 50)
    d = coast(x) - z                                               # metres inland
    land = np.where(d > 0, 9 * ss(0, 60, d) + .012 * np.clip(d, 0, 900), -26 * ss(0, 420, -d) - .7 * np.clip(-d, 0, 3))
    m = 250 * G(wx, wz, 150, -780, 820, 560) + 190 * G(wx, wz, -950, -1250, 560, 420) + 230 * G(wx, wz, 1300, -1050, 520, 640)
    m += 95 * G(wx, wz, 150, 330, 620, 330) + 60 * G(wx, wz, 950, 800, 330, 260) + 90 * G(wx, wz, -1950, -250, 260, 700) + 120 * G(wx, wz, 2000, 150, 260, 420)
    north = ss(-1300, -5200, z); m += north * (150 + 300 * ridged(wx, wz, 1/3000, 5, 60, .42)) * (1 - .75 * ss(4200, 1500, np.hypot(x - FUJI[0], z - FUJI[1])))
    m += 330 * ss(2000, 6000, np.abs(x)) * ss(1300, -1500, z) * ridged(wx, wz, 1/2500, 5, 70, .42) * (1 - .75 * ss(4200, 1500, np.hypot(x - FUJI[0], z - FUJI[1])))
    rel = np.clip(m / 200, 0, 1.6) * (1 - .9 * ss(3800, 2200, np.hypot(x - FUJI[0], z - FUJI[1])))
    rug = rel * (95 * (ridged(wx, wz, 1/640, 5, 80) - .95) + 24 * fbm(x, z, 1/170, 5, 90)) + (2.2 + 5 * rel) * fbm(x, z, 1/60, 4, 95)
    h = land + (m + rug) * ss(20, 420, d)
    r = np.hypot(x - FUJI[0], z - FUJI[1]); f = 2150 * np.exp(-r / 2150) * (1 - .0); f = np.minimum(f, 1790 - 40 * np.cos(r / 90)); ang = np.arctan2(z - FUJI[1], x - FUJI[0])
    aw = ang + .10 * fbm(x, z, 1/900, 4, 41); en = np.exp(-((r - 1500) / 1200)**2)
    f += en * (20 * Noise(5)(aw * 7 + 50, r / 2100) + 22 * Noise(6)(aw * 17 + 90, r / 1100) + 13 * Noise(7)(aw * 41 + 20, r / 500)) + 26 * fbm(x, z, 1/420, 5, 43) * np.exp(-((r - 1500) / 1500)**2)
    h = np.where(d > 0, np.maximum(h, 0) + f * ss(9500, 4500, r) * 1.0, h)
    for cx, cz, s, a in ((2900, 4300, 520, 210), (-900, 5600, 700, 260), (-3600, 3900, 420, 150), (5600, 5200, 900, 380), (1500, 2700, 130, 70)):
        q = G(wx, wz, cx, cz, s, s * .7); h = np.maximum(h, -26 + (a + 26) * q * (1 + .35 * fbm(x, z, 1/260, 5, 33)))
    return h

# ---------------- road plan : x, z, elevation ----------------
CP = [(-820,1205,8.5),(-560,1215,7.5),(-250,1262,6.5),(80,1235,7),(400,1175,9.5),(690,1190,15),(930,1235,20),(1170,1170,18),(1330,1000,16),(1445,800,15.5),(1500,600,15.5),(1490,420,17),(1400,270,24),
 (1220,195,35),(1010,205,46),(880,185,53),(822,140,57),(832,85,60),(905,52,64),(1045,48,72),(1118,15,76),(1118,-42,80),(1045,-75,84),(925,-95,91),(855,-135,95),(850,-195,99),(915,-228,103),(1045,-240,110),(1118,-285,114),(1105,-348,119),(1020,-378,124),(860,-380,134),(740,-430,146),(690,-540,162),(560,-640,174),(370,-650,184),(200,-720,192),(60,-850,197),(-130,-880,198),(-330,-850,196),
 (-520,-880,192),(-700,-830,184),(-800,-690,173),(-940,-600,161),(-1090,-612,152),(-1180,-600,146),(-1242,-562,141),(-1235,-505,137),(-1165,-480,133),(-1030,-468,124),(-962,-438,119),(-958,-382,115),(-1025,-353,111),(-1180,-335,101),(-1250,-302,96),(-1252,-243,92),(-1185,-213,88),(-1050,-192,79),(-985,-160,74),(-985,-103,70),(-1050,-75,65),(-1180,-55,57),(-1310,10,48),(-1400,130,41),(-1390,300,31),(-1470,470,22),(-1500,650,14),(-1430,820,9.5),(-1290,930,8),(-1200,1060,7.8),(-1060,1170,8.2)]
CP = np.array(CP, float); t = np.r_[0, np.cumsum(np.hypot(*np.diff(np.vstack([CP, CP[:1]])[:, :2], axis=0).T)**.5)]
cs = CubicSpline(t, np.vstack([CP, CP[:1]]), bc_type='periodic'); P = cs(np.linspace(0, t[-1], 60000, endpoint=False))
def resample(P, step=None, n=None):
    Q = np.vstack([P, P[:1]]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q[:, :2], axis=0).T))]; n = n or int(round(s[-1] / step)); q = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(q, s, Q[:, k]) for k in range(Q.shape[1])], 1), s[-1]
P, L = resample(P, 2.)
wrapf = lambda a, s: gaussian_filter(a, s, axes=0, mode='wrap') if a.ndim > 1 else gaussian_filter(a, s, mode='wrap')
P[:, :2] = wrapf(P[:, :2], 5); P[:, 2] = wrapf(P[:, 2], 44); P, L = resample(P, 2.); P[:, :2] = wrapf(P[:, :2], 2)
P[:, 2] += 1.1 * wrapf(rng.normal(size=len(P)), 22) * 6 * .6                              # gentle crests and dips
n = len(P); T = np.roll(P, -1, 0) - np.roll(P, 1, 0); ds = np.hypot(T[:, 0], T[:, 1]); hd = np.unwrap(np.arctan2(T[:, 1], T[:, 0])); 
dh = np.roll(hd, -1) - np.roll(hd, 1); dh = (dh + np.pi) % (2 * np.pi) - np.pi; curv = wrapf(dh / ds, 3)
grade = T[:, 2] / ds; print('road %.0f m, min radius %.0f m, max grade %.1f%%' % (L, 1 / np.abs(curv).max(), 100 * np.abs(grade).max()))
nrm = np.stack([-T[:, 1], T[:, 0]], 1) / ds[:, None]                                       # right-hand side of travel (x,z)
bank = np.clip(wrapf(curv, 12) * 3.2, -.065, .065)                                          # + = right side lower (turning right)
s_of = lambda x, z: int(np.argmin((P[:, 0] - x)**2 + (P[:, 1] - z)**2))
kind = np.zeros(n, int)                                                                    # 0 road, 1 bridge, 2 rock-shed gallery, 3 town
kind[s_of(1452, 765):s_of(1500, 470)] = 1; kind[s_of(640, -590):s_of(430, -655)] = 2; kind[s_of(-1240, 990):] = 3; kind[:s_of(-420, 1225)] = 3
HW = np.full(n, 4.1)

# ---------------- terrain ----------------
FX, FZ = grid(FN, FW); X, Z = grid(N, W)
@njit(cache=True)
def erode(h, drops, seed, cell, sea):
    n = h.shape[0]; np.random.seed(seed); wear = np.zeros_like(h)
    for _ in range(drops):
        x = np.random.random() * (n - 3) + 1; y = np.random.random() * (n - 3) + 1; dx = dy = 0.; sp = 1.; wa = 1.; sed = 0.
        for it in range(70):
            i, j = int(x), int(y); u, v = x - i, y - j; a, b, c, d = h[j, i], h[j, i+1], h[j+1, i], h[j+1, i+1]
            gx = ((b - a) * (1 - v) + (d - c) * v) / cell; gy = ((c - a) * (1 - u) + (d - b) * u) / cell; H = a * (1-u) * (1-v) + b * u * (1-v) + c * (1-u) * v + d * u * v
            if H < sea: break
            dx = dx * .12 - gx * .88; dy = dy * .12 - gy * .88; l = math.hypot(dx, dy)
            if l < 1e-6: break
            dx /= l; dy /= l; x += dx; y += dy
            if x < 1 or y < 1 or x > n - 3 or y > n - 3: break
            i2, j2 = int(x), int(y); u2, v2 = x - i2, y - j2; H2 = h[j2, i2] * (1-u2) * (1-v2) + h[j2, i2+1] * u2 * (1-v2) + h[j2+1, i2] * (1-u2) * v2 + h[j2+1, i2+1] * u2 * v2
            df = (H2 - H); cap = max(-df / cell, .02) * sp * wa * 5.5
            if sed > cap or df > 0:
                e = min(df, sed) if df > 0 else (sed - cap) * .25; sed -= e
                h[j, i] += e * (1-u) * (1-v); h[j, i+1] += e * u * (1-v); h[j+1, i] += e * (1-u) * v; h[j+1, i+1] += e * u * v
            else:
                e = min((cap - sed) * .28, -df); sed += e
                for q in range(-1, 3):
                    for p in range(-1, 3):
                        jj, ii = j + q, i + p
                        if 0 <= jj < n and 0 <= ii < n: w = max(0., 1.9 - math.hypot(p - u, q - v)) / 9.6; h[jj, ii] -= e * w; wear[jj, ii] += e * w
            sp = math.sqrt(max(0., sp * sp - df * .9 / cell)) ; sp = min(sp, 5.); wa *= .985
    return wear
near = base(X, Z)
# shift the landscape so the road follows it, keeping its shape and side slope
tree = cKDTree(P[:, :2]); smooth = gaussian_filter(near, 14); at = lambda f, x, z: map_coordinates(f, [(z + W/2) / CELL - .5, (x + W/2) / CELL - .5], order=1, mode='nearest')
delta = P[:, 2] - at(smooth, P[:, 0], P[:, 1]); delta[kind == 1] = np.nan
ok = ~np.isnan(delta); idx = np.arange(n); delta = np.interp(idx, idx[ok], delta[ok]); print('road-vs-land offset: mean %.1f max %.1f' % (delta.mean(), np.abs(delta).max()))
cg = 128; CX, CZ = grid(cg, W); num = np.zeros((cg, cg)); den = np.zeros((cg, cg)); 
for k in range(0, n, 6): w = 1 / (((CX - P[k, 0])**2 + (CZ - P[k, 1])**2) / 40.**2 + 1)**2; num += w * delta[k]; den += w
D = zoom(num / den, N / cg, order=1, grid_mode=True, mode='nearest'); dist, near_i = tree.query(np.stack([X.ravel(), Z.ravel()], 1)); dist = dist.reshape(N, N); near_i = near_i.reshape(N, N)
inl = coast(X) - Z; near += D * np.exp(-(dist / 330)**2) * ss(6, 90, inl)
# drowned valley under the bridge
riv = np.array([(620, 470), (860, 560), (1120, 590), (1330, 600), (1500, 612), (1680, 640), (1880, 760), (2048, 940), (2300, 1100)], float); rt = np.r_[0, np.cumsum(np.hypot(*np.diff(riv, axis=0).T))]; rs = CubicSpline(rt, riv)(np.linspace(0, rt[-1], 900))
rd, ri = cKDTree(rs).query(np.stack([X.ravel(), Z.ravel()], 1)); rd = rd.reshape(N, N) + 7 * fbm(X, Z, 1/70, 3, 21); f = (ri / 900.).reshape(N, N); wid = 12 + 62 * ss(.1, .62, f) + 60 * ss(.6, 1, f); bed = 20 - 25.5 * ss(.02, .32, f)
near = np.where(rd < wid + 120, np.minimum(near, bed + np.maximum(rd - wid * .55, 0) * (.42 + .3 * fbm(X, Z, 1/90, 3, 22)) + 0 * X), near)
wear = erode(near, 900000, 3, CELL, .5); near = near * .75 + gaussian_filter(near, .8) * .25
# mountain lake + rice paddies
LAKE = (-330, -1045, 205, 105); lakeY = float(P[s_of(-330, -850), 2] - 5.5); q = np.hypot((X - LAKE[0]) / LAKE[2], (Z - LAKE[1]) / LAKE[3]) + .13 * fbm(X, Z, 1/70, 3, 24); shore = (q - 1) * 105
# smooth shore: the old hard cut at q=2.1 left a 6 m dirt berm ringing the lake (the "lines poking up").
# taper the forced shore height to zero at the outer edge and blend to the surrounding land.
_lw = ss(2.1, 1.25, q); _smin = (.4 + shore * .06) * _lw; _smax = shore * .55 + .35
_lakeT = np.where(q < 1, lakeY - 6 * ss(1, .55, q), lakeY + np.minimum(np.maximum(near - lakeY, _smin), _smax))
near = near * (1 - _lw) + _lakeT * _lw
PAD = (-1130, 560, 330, 270); padY = 9.0; pd = np.maximum(np.abs(X - PAD[0]) - PAD[2], np.abs(Z - PAD[1]) - PAD[3]) + 60 * fbm(X, Z, 1/230, 3, 26); pm = ss(90, 0, pd)
lev = padY + 1.2 * np.floor(np.clip((PAD[1] + 120 - Z) / 95., 0, 4)); near = near * (1 - pm) + lev * pm; u = X + 9 * np.sin(Z / 60); v = Z + 7 * np.sin(X / 85)
cellu, cellv = np.abs((u / 44) % 1 - .5) * 44, np.abs((v / 31.666) % 1 - .5) * 31.666; bund = np.maximum(ss(20.2, 21.4, cellu), ss(14.2, 15.4, cellv)); paddy = (pd < -2) & (dist > 22)
near = np.where(paddy, lev - .32 + .55 * bund, near)
# town plateau: keep it gentle
townd = np.min([np.hypot(X - P[i, 0], Z - P[i, 1]) for i in np.where(kind == 3)[0][::12]], 0); tw = ss(120, 45, townd) * ss(2, 30, inl); near = near * (1 - tw) + (P[near_i, 2] - .25 + .3 * fbm(X, Z, 1/40, 2, 27)) * tw
# --- cut and fill: signed offset to the road plane ---
lat = (X - P[near_i, 0]) * nrm[near_i, 0] + (Z - P[near_i, 1]) * nrm[near_i, 1]; roadh = P[near_i, 2] - bank[near_i] * np.clip(lat, -7, 7); isb = kind[near_i] == 1
flat = HW[near_i] + 2.2; dd = np.maximum(dist - flat, 0); rn = 1 + .35 * fbm(X, Z, 1/22, 3, 28)
cut = roadh - .10 + dd * 1.25 * rn + .012 * dd**2; fill = roadh - .10 - dd * .62 * rn - .004 * dd**2; g = np.clip(near, fill, cut)
# never let a hairpin's upper leg spill onto the lower one: enforce against every nearby sample
# bridge ends: the hillside may meet the abutment but must stay below the deck
under = roadh - .34 - .05 * np.maximum(dist - HW[near_i], 0) + dd * 1.1 * rn; near = np.where(isb, np.minimum(near, under), g)
for k in range(2):
    near2 = gaussian_filter(near, .9); near = np.where((dist < flat + 1.) & ~isb, roadh - np.where(dist < HW[near_i] + .6, .16, .06) - .02 * dd, np.where(dist < flat + 14, near2, near))
near = np.where(isb & (dist < flat + 9), np.minimum(near, under), near)
near = np.where((dist < flat + 2.1) & ~isb, roadh - np.where(dist < HW[near_i] + .4, .22, .07), near)
far = base(FX, FZ); erode(far, 120000, 4, FW / FN, .5)
# far field takes the near values inside the detailed square
ins = zoom(near, (W / (FW / FN)) / N, order=1, grid_mode=True, mode='nearest'); k = ins.shape[0]; o = (FN - k) // 2; print('inset', k, o); e = np.minimum.reduce([np.minimum(np.arange(k), k - 1 - np.arange(k))[None].repeat(k, 0), np.minimum(np.arange(k), k - 1 - np.arange(k))[:, None].repeat(k, 1)])
bl = ss(0, 10, e); far[o:o+k, o:o+k] = far[o:o+k, o:o+k] * (1 - bl) + ins * bl
fu = map_coordinates(far, [(Z + FW/2) / (FW/FN) - .5, (X + FW/2) / (FW/FN) - .5], order=1); ed = np.minimum(np.minimum(X + W/2, W/2 - X), np.minimum(Z + W/2, W/2 - Z)); b = ss(2, 260, ed); near = np.where(ed < 260, fu * (1 - b) + near * b, near)

# ---------------- roadside furniture decisions ----------------
def side(sg, d): return at(near, P[:, 0] + sg * nrm[:, 0] * d, P[:, 1] + sg * nrm[:, 1] * d) - P[:, 2]
runs = lambda m, g, l: _runs(m, g, l)
def _runs(m, gap, minl):
    m = m.copy()
    for val, ln in ((False, gap), (True, minl)):
        c = np.flatnonzero(np.diff(np.r_[m, m[:1]].astype(int))) + 1
        for a, b in zip(c, np.r_[c[1:], c[:1] + n]):
            if m[a % n] == val and b - a < ln: m[np.arange(a, b) % n] = not val
    return m
outer = lambda sg: sg * curv < -1 / 170.
feat = {}
for nm, sg in (('R', 1), ('L', -1)):
    drop = np.minimum(side(sg, 13), side(sg, 18)) < -1.9; seaside = side(sg, 60) < -5.; up = (side(sg, 10.5) > 2.1)
    feat['guard' + nm] = _runs((drop | (outer(sg) & (P[:, 2] > 25) & ~up) | (seaside & (kind == 0))) & (kind != 1) & (kind != 2) & (kind != 3), 14, 16); feat['wall' + nm] = _runs(up & (kind != 1) & (kind != 2) & (kind != 3), 6, 12)
print({k: '%.0f%%' % (100 * v.mean()) for k, v in feat.items()})
flags = kind + 4 * feat['guardL'] + 8 * feat['guardR'] + 16 * feat['wallL'] + 32 * feat['wallR']
gy, gx = np.gradient(near, CELL); slope = np.hypot(gx, gy)
forest = np.clip(.74 + 1.25 * fbm(X, Z, 1/330, 4, 101), 0, 1) * ss(25, 110, inl) * ss(1.5, .85, slope) * ss(10, 15, dist) * ss(2., 6., near); forest *= 1 - pm; forest *= 1 - .97 * ss(75, 45, townd); forest *= ss(1.02, 1.2, q)
forest *= 1 - .85 * ss(420, 150, np.hypot(X + 250, Z + 760)) * (Z > -900) * .9                 # open highland meadow round the pass
species = np.clip(.5 + 1.3 * fbm(X, Z, 1/420, 3, 110) + .0016 * (near - 90), 0, 1)              # 0 broadleaf .. 1 conifer
M = np.zeros((N // 2, N // 2, 3)); dn = lambda a: zoom(a, .5, order=1, grid_mode=True, mode='nearest')
M[..., 0] = dn(forest); M[..., 1] = dn(species); M[..., 2] = dn(np.clip(paddy * 1. , 0, 1)) * .5 + .5 * dn(np.clip(wear / 3., 0, 1)) * (dn(paddy * 1.) < .1) 
from PIL import Image
Image.fromarray((np.clip(M, 0, 1) * 255).astype('u1')).save(f'{OUT}/masks.png')
def pack(h, lo, hi, f):
    q = np.round((h - lo) / (hi - lo) * 65535).clip(0, 65535).astype(np.int32); d = q.copy(); d[:, 1:] -= q[:, :-1]; d[1:, 0] -= q[:-1, 0]; d &= 0xffff
    b = np.concatenate([(d & 255).astype('u1').ravel(), (d >> 8).astype('u1').ravel()]); open(f'{OUT}/{f}', 'wb').write(gzip.compress(b.tobytes(), 9))
nr = (float(near.min()), float(near.max())); fr = (float(far.min()), float(far.max())); pack(near, *nr, 'near.bin'); pack(far, *fr, 'far.bin')
R3 = lambda a, k=3: np.round(a, k).tolist()
json.dump(dict(near=dict(n=N, size=W, lo=nr[0], hi=nr[1]), far=dict(n=FN, size=FW, lo=fr[0], hi=fr[1]), length=L, lake=dict(x=LAKE[0], z=LAKE[1], rx=LAKE[2] * 1.35, rz=LAKE[3] * 1.45, y=lakeY), paddy=dict(x=PAD[0], z=PAD[1], w=PAD[2], h=PAD[3], y=padY, step=1.2, top=PAD[1] + 120, dz=95),
  fuji=FUJI, road=dict(x=R3(P[:, 0]), z=R3(P[:, 1]), y=R3(P[:, 2]), bank=R3(bank, 4), curv=R3(curv, 5), flags=flags.tolist())), open(f'{OUT}/world.json', 'w'), separators=(',', ':'))
print('near', nr, 'far', fr, 'lakeY', lakeY)
if len(sys.argv) > 2:
    def shade(h, c): y, x = np.gradient(h, c); L_ = (.6 * x + .5 * y + .75) / np.sqrt(x**2 + y**2 + 1); return np.clip(.25 + .8 * L_, 0, 1.2)
    im = shade(near, CELL)[..., None] * np.where((near < 0)[..., None], [.2, .4, .6], [.75, .72, .6] - forest[..., None] * [.5, .3, .45]); im = np.clip(im, 0, 1)
    for f_, c in (('guardL', (1, 1, 0)), ('guardR', (1, .5, 0)), ('wallL', (0, 1, 1)), ('wallR', (0, .5, 1))): 
        i = np.where(feat[f_])[0]; sg = 1 if f_[-1] == 'R' else -1; px = ((P[i, 0] + sg * 7 * nrm[i, 0] + W/2) / CELL).astype(int); pz = ((P[i, 1] + sg * 7 * nrm[i, 1] + W/2) / CELL).astype(int); im[pz, px] = c; im[pz + 1, px] = c
    i = np.arange(n); im[((P[:, 1] + W/2) / CELL).astype(int), ((P[:, 0] + W/2) / CELL).astype(int)] = np.array([(1, 0, 0), (1, 0, 1), (0, 1, 0), (1, 1, 1)])[kind]
    fa = shade(far, FW / FN)[..., None] * np.where((far < 0)[..., None], [.2, .4, .6], [.7, .7, .6]); fa = zoom(np.clip(fa, 0, 1), (2, 2, 1), order=0)
    Image.fromarray((np.hstack([im, fa]) * 255).astype('u1')).save(sys.argv[2])
