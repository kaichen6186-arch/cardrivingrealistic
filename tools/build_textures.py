"""Builds game textures from the raw CC0 scans.  usage: build_textures.py RAW_DIR OUT_DIR
 *_c.webp : colour (alpha = opacity for foliage)
 *_n.jpg  : normal.x, normal.y, and roughness (or height for terrain layers) in blue"""
import sys, os, json, math
import numpy as np, cv2
from PIL import Image
RAW, OUT = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(7)

def rd(p, size=None, gray=False):
    im = Image.open(os.path.join(RAW, p)).convert('L' if gray else 'RGB')
    if size: im = im.resize((size, size) if isinstance(size, int) else size, Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255
def save_c(name, a, q=88):
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(f'{OUT}/{name}_c.webp', quality=q, method=6)
def save_n(name, n, b, q=90):
    Image.fromarray((np.clip(np.dstack([n[..., 0], n[..., 1], b]), 0, 1) * 255 + .5).astype('u1')).save(f'{OUT}/{name}_n.jpg', quality=q, subsampling=0)
def norm01(h):
    lo, hi = np.percentile(h, 1), np.percentile(h, 99); return np.clip((h - lo) / (hi - lo + 1e-5), 0, 1)
def acg(d, n, k, res='1K', **kw): return rd(f'{d}/{n}_{res}-JPG_{k}.jpg', **kw)
def grade(c, sat=1., gain=1., tint=(1, 1, 1)):
    l = c.mean(2, keepdims=True); return np.clip((l + (c - l) * sat) * gain * np.array(tint, np.float32), 0, 1)

# ---- terrain layers (order matters: see terrain.js) ----
os.makedirs(OUT, exist_ok=True)
ph = lambda n, k, **kw: rd(f'ground/{n}_{k}_1k.jpg', size=1024, **kw)
A = lambda d, n, k, **kw: acg(d, n, k, size=1024, **kw)
def ao_mul(c, ao, s=.75): return c * (1 - s + s * ao[..., None])
T = {
 't0_grass':  (ao_mul(grade(A('grass','Grass004','Color'), .8, .95, (1.02,1,.95)), A('grass','Grass004','AmbientOcclusion',gray=True)), A('grass','Grass004','NormalGL'), A('grass','Grass004','Displacement',gray=True)),
 't1_meadow': (ao_mul(grade(A('grass','Ground037','Color'), .72, .82), A('grass','Ground037','AmbientOcclusion',gray=True)), A('grass','Ground037','NormalGL'), A('grass','Ground037','Displacement',gray=True)),
 't2_forest': (ao_mul(grade(ph('forest_leaves_03','diff'), .8, 1.0), ph('forest_leaves_03','ao',gray=True)), ph('forest_leaves_03','nor_gl'), ph('forest_leaves_03','disp',gray=True)),
 't3_rock':   (ao_mul(grade(A('rock','Rock030','Color'), .8, 1.45), A('rock','Rock030','AmbientOcclusion',gray=True)), A('rock','Rock030','NormalGL'), A('rock','Rock030','Displacement',gray=True)),
 't4_gravel': (ao_mul(grade(A('gravel','Gravel013','Color'), .7, 1.0), A('gravel','Gravel013','AmbientOcclusion',gray=True)), A('gravel','Gravel013','NormalGL'), A('gravel','Gravel013','Displacement',gray=True)),
 't5_sand':   (ao_mul(grade(ph('coast_sand_01','diff'), .8, 1.15), ph('coast_sand_01','ao',gray=True)), ph('coast_sand_01','nor_gl'), ph('coast_sand_01','disp',gray=True)),
 't6_dirt':   (ao_mul(ph('grass_path_3','diff'), ph('grass_path_3','ao',gray=True)), ph('grass_path_3','nor_gl'), ph('grass_path_3','disp',gray=True)),
 't7_mossy':  (ao_mul(grade(A('rock','Rock034','Color'), .8, 1.15), A('rock','Rock034','AmbientOcclusion',gray=True)), A('rock','Rock034','NormalGL'), A('rock','Rock034','Displacement',gray=True)),
}
means = {}
for k, (c, n, h) in T.items():
    save_c(k, c, 86); save_n(k, n, norm01(h), 88); means[k] = [float(x) for x in (c ** 2.2).mean((0, 1))]
json.dump(means, open(f'{OUT}/terrain_means.json', 'w'))

# ---- hard surfaces ----
def hard(name, d, n, size=1024, res='1K', sat=1., gain=1., rough=True, ao=.7, q=88):
    c = grade(acg(d, n, 'Color', res, size=size), sat, gain)
    try: c = ao_mul(c, acg(d, n, 'AmbientOcclusion', res, size=size, gray=True), ao)
    except FileNotFoundError: pass
    save_c(name, c, q); save_n(name, acg(d, n, 'NormalGL', res, size=size), acg(d, n, 'Roughness', res, size=size, gray=True), 90)
hard('asphalt', 'asphalt', 'Asphalt025B', 1024, '2K', .6, 1.0)
hard('asphalt_worn', 'asphalt', 'Asphalt027C', 1024, '2K', .6, 1.05)
hard('concrete', 'concrete', 'Concrete034', 1024)
hard('concrete_form', 'concrete', 'Concrete030', 1024, gain=1.15, sat=.6)
hard('concrete_old', 'concrete', 'Concrete044A', 1024)
hard('roof', 'roof', 'RoofingTiles013A', 1024, gain=1.1)
hard('bark_fir', 'bark', 'Bark012', 512); hard('bark_leaf', 'bark', 'Bark007', 512); 
for n in (18, 19, 20, 21, 22, 23, 24):
    f = f'Facade0{n}B'; s = 1024
    c = acg('facade', f, 'Color', size=s); e = acg('facade', f, 'Emission', size=s, gray=True)
    save_c(f'facade{n}', c, 84); save_n(f'facade{n}', acg('facade', f, 'NormalGL', size=s), acg('facade', f, 'Roughness', size=s, gray=True), 86)
    m = acg('facade', f, 'Metalness', size=s, gray=True); em = acg('facade', f, 'Emission', size=512)
    Image.fromarray((em * 255).astype('u1')).save(f'{OUT}/facade{n}_e.webp', quality=80)

# ---- generated Japanese elevations ----
def from_color(name, p, size, lum_rough=(.55, .9), win=None):
    c = rd(p, size=size); g = cv2.GaussianBlur(c.mean(2), (0, 0), 1.2)
    dx = cv2.Sobel(g, cv2.CV_32F, 1, 0) * 1.6; dy = cv2.Sobel(g, cv2.CV_32F, 0, 1) * 1.6
    n = np.dstack([-dx, dy, np.ones_like(g)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    r = np.clip(lum_rough[0] + (lum_rough[1] - lum_rough[0]) * g * 1.4, 0, 1)
    save_c(name, c, 86); save_n(name, n * .5 + .5, r, 86)
from_color('house_trad', 'gen/house.png', 1024); from_color('house_modern', 'gen/house2.png', 1024); from_color('shops', 'gen/shops.png', (2048, 683))
# warm interior light only for the shop windows
c = rd('gen/shops.png', size=(1024, 341)); warm = np.clip((c[..., 0] - c[..., 2]) * 2.2 - .35, 0, 1) * np.clip(c.mean(2) * 2 - .6, 0, 1)
Image.fromarray((np.clip(c * warm[..., None] * 1.6, 0, 1) * 255).astype('u1')).save(f'{OUT}/shops_e.webp', quality=82)

# ---- foliage cards ----
class Card:
    def __init__(s, w, h): s.c = np.zeros((h, w, 3), np.float32); s.a = np.zeros((h, w), np.float32); s.n = np.dstack([np.full((h, w), .5), np.full((h, w), .5), np.ones((h, w))]).astype(np.float32)
    def paste(s, sp, x, y, scale, ang, shade=1., flip=False, tint=(1, 1, 1)):
        """sp=(colour, alpha, normal, anchor px); anchor lands on x,y; ang rotates counter-clockwise from +x"""
        c, a, n, (ax, ay) = sp; h, w = a.shape
        M = cv2.getRotationMatrix2D((ax, ay), math.degrees(ang), scale)
        if flip: M = M @ np.array([[1, 0, 0], [0, -1, 2 * ay], [0, 0, 1.]])
        M[:, 2] += [x - ax, y - ay]; sz = (s.a.shape[1], s.a.shape[0]); fl = cv2.INTER_AREA if scale < .5 else cv2.INTER_LINEAR
        W = lambda i: cv2.warpAffine(i, M, sz, flags=fl)
        aa = W(a); cc = W(c * a[..., None]); v = (n - .5) * 2; nx, ny = v[..., 0], v[..., 1] * (-1 if flip else 1)
        ca, sa = math.cos(ang), math.sin(ang); nn = W(np.dstack([nx * ca - ny * sa, nx * sa + ny * ca, v[..., 2]]) * a[..., None])
        k = 1 - aa; s.c = s.c * k[..., None] + cc * shade * np.array(tint, np.float32); s.n = s.n * k[..., None] + (nn * .5 + .5 * aa[..., None]); s.a = s.a * k + aa
    def stem(s, p, q, w0, w1, col):
        N = 160; m = np.zeros_like(s.a)
        for i in range(N):
            t = i / (N - 1); cv2.circle(m, (int(p[0] + (q[0] - p[0]) * t), int(p[1] + (q[1] - p[1]) * t)), max(1, int(w0 + (w1 - w0) * t)), 1., -1, cv2.LINE_AA)
        s.c = s.c * (1 - m[..., None]) + m[..., None] * np.array(col, np.float32); s.a = np.maximum(s.a, m)
    def save(s, name, q=86):
        a = np.clip(s.a, 0, 1); c = s.c / np.maximum(a, 1e-3)[..., None]
        # bleed colour outwards so mip-maps do not get dark fringes
        m = a > .5; k = c * m[..., None]; w = m.astype(np.float32); out = np.where(m[..., None], c, 0); done = m.copy()
        for sg in (2, 6, 18, 60, 200):
            kb, wb = cv2.GaussianBlur(k, (0, 0), sg), cv2.GaussianBlur(w, (0, 0), sg); f = kb / np.maximum(wb, 1e-6)[..., None]; u = (~done) & (wb > 1e-4); out[u] = f[u]; done |= u
        Image.fromarray((np.dstack([np.clip(out, 0, 1), a]) * 255).astype('u1'), 'RGBA').save(f'{OUT}/{name}_c.webp', quality=q, method=6, exact=True)
        n = s.n.copy(); n[a < .3] = (.5, .5, 1); save_n(name, n, n[..., 2], 88); print(name, 'coverage %.2f' % a.mean())
def sprites(n, d='leaf', res='2K', minarea=2500, blur=1.5):
    c, o, nr = (acg(d, n, k, res) for k in ('Color', 'Opacity', 'NormalGL')); o = o.mean(2)
    k, lab, st, _ = cv2.connectedComponentsWithStats((cv2.GaussianBlur(o, (0, 0), blur) > .3 / blur).astype('u1')); r = []
    for i in range(1, k):
        x, y, w, h, ar = st[i]
        if ar < minarea: continue
        x0, y0, x1, y1 = max(0, x - 3), max(0, y - 3), x + w + 3, y + h + 3; m = cv2.dilate((lab[y0:y1, x0:x1] == i).astype('u1'), np.ones((5, 5))) * o[y0:y1, x0:x1]
        r.append([c[y0:y1, x0:x1], m.astype(np.float32), nr[y0:y1, x0:x1], (0, 0)])
    return r
fol = OUT.replace('/tex', '/foliage'); TEX = OUT; OUT = fol; os.makedirs(OUT, exist_ok=True)
fir = sprites('LeafSet019')
for s in fir: # sprays point left; anchor at right end, turn to face +x
    s[0], s[1], s[2] = s[0][:, ::-1], s[1][:, ::-1], s[2][:, ::-1].copy(); s[2][..., 0] = 1 - s[2][..., 0]; h, w = s[1].shape
    col = np.argwhere(s[1][:, :12].sum(1) > 0); s[3] = (4, float(col.mean()) if len(col) else h / 2)
    s[0] = np.clip(grade(s[0], .78, .92, (1.0, .97, .88)), 0, 1)
fir.sort(key=lambda s: -s[1].shape[1])
# whole fir branch, base at left middle, tip at right
C = Card(1024, 512); C.stem((0, 256), (930, 256), 7, 2, (.16, .12, .085))
for i in range(15):
    t = i / 14; x = 40 + t * 800; L = (1 - t) ** .75 * 250 + 85
    for sd in (1, -1):
        s = fir[rng.integers(0, 2)]; C.paste(s, x + rng.uniform(-12, 12), 256, L * rng.uniform(.85, 1.15) / s[1].shape[1], sd * rng.uniform(.62, .95), rng.uniform(.62, 1.02), rng.random() < .5)
for x in (300, 520, 700, 830): C.paste(fir[rng.integers(0, 2)], x, 256, 190 / fir[0][1].shape[1], rng.uniform(-.12, .12), rng.uniform(.85, 1.1), rng.random() < .5)
C.save('fir')
def leafcard(name, leaves, size, stemcol, tint, W=1024, sp=1.0):
    C = Card(W, W); tw = []
    def rec(x, y, a, L, d):
        n = 6; pts = [(x, y)]; aa = a
        for k in range(n):
            aa += rng.normal(0, .07); x += math.cos(aa) * L / n; y -= math.sin(aa) * L / n; pts.append((x, y))
        tw.append((pts, aa, d))
        if d == 0: return
        m = 7 if d == 2 else 6
        for k in range(m):
            t = .16 + .8 * k / (m - 1) if d == 2 else .22 + .74 * k / (m - 1); q = pts[min(n, int(round(t * n)))]; sd = 1 if k % 2 else -1
            rec(q[0], q[1], a + sd * rng.uniform(.5, 1.0) * (1.15 - .5 * t), L * (rng.uniform(.50, .64) if d == 2 else rng.uniform(.36, .5)) * (1.15 - .45 * t), d - 1)
    rec(W / 2, W - 4, math.pi / 2, W * .74, 2); items = []
    for pts, a, d in tw:
        for u, v in zip(pts, pts[1:]): C.stem(u, v, 1.4 + d * 2.0, 1.2 + d * 1.7, stemcol)
        L = math.dist(pts[0], pts[-1]); k = max(3, int(L / (size * .42 * sp)))
        for q in range(k):
            t = (q + .7) / k
            if d == 2 and t < .3: continue
            f = t * (len(pts) - 1); g = min(len(pts) - 2, int(f)); x = pts[g][0] + (pts[g + 1][0] - pts[g][0]) * (f - g); y = pts[g][1] + (pts[g + 1][1] - pts[g][1]) * (f - g)
            items.append((x, y, a + (1 if q % 2 else -1) * rng.uniform(.35, 1.15) * (0.2 if q == k - 1 else 1), d))
    rng.shuffle(items)
    for i, (x, y, a, d) in enumerate(items):
        t = i / len(items); s = leaves[rng.integers(0, len(leaves))]
        if not (.03 * W < x < .97 * W and .03 * W < y < .97 * W): continue
        C.paste(s, x, y, size * rng.uniform(.7, 1.25) / max(s[1].shape), a - math.pi / 2, .42 + .62 * t + rng.uniform(-.1, .1), rng.random() < .5, np.array(tint) * rng.uniform(.82, 1.18) * rng.uniform(.93, 1.07, 3))
    print(name, 'leaves', len(items)); C.save(name)
def up(ls, sat, gain, tint=(1, 1, 1)):
    for s in ls: h, w = s[1].shape; s[3] = (w / 2, h - 3); s[0] = grade(s[0], sat, gain, tint)
    return ls
leafcard('beech', up(sprites('LeafSet024'), .8, .95), 42, (.2, .15, .1), (.95, 1, .85))
leafcard('maple', up(sprites('LeafSet010'), .85, .88), 48, (.2, .14, .1), (1, .98, .9))
# cherry blossom: key out the blue backdrop
# eight different sprays cut from one photograph, fanned from a shared base into a 4 x 2 atlas
def sprays():
    im = rd('gen/sprays.png', size=2048); mx = np.maximum(im[..., 0], im[..., 1]); al = 1 - np.clip((im[..., 2] - mx - .06) / .26, 0, 1); im[..., 2] = np.minimum(im[..., 2], mx * .985); pet = np.clip((im.mean(2) - .5) / .2, 0, 1)[..., None]; im = im * (1 - pet) + np.clip(im * np.array([1.12, 1.10, 1.07], np.float32) + .02, 0, 1) * pet
    k, lab, st, _ = cv2.connectedComponentsWithStats((cv2.dilate((al > .4).astype('u1'), np.ones((9, 9)))).astype('u1')); out = []
    for i in range(1, k):
        x, y, w, h, a = st[i]
        if a < 20000: continue
        s = np.s_[y:y+h, x:x+w]; m = lab[s] == i; A = al[s] * m; c = im[s]; g = cv2.GaussianBlur(c.mean(2) * A, (0, 0), 2.2); n = np.dstack([-cv2.Sobel(g, cv2.CV_32F, 1, 0) * 1.7, cv2.Sobel(g, cv2.CV_32F, 0, 1) * 1.7, np.ones_like(g)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
        wood = A * (c.mean(2) < .5); pts = np.argwhere(A > .6); cen = pts.mean(0); d = np.linalg.norm(pts - cen, axis=1); far = pts[d > d.max() * .80]; dark = [wood[max(p[0]-6, 0):p[0]+7, max(p[1]-6, 0):p[1]+7].mean() for p in far[::25]]; b = far[::25][int(np.argmax(dark))]
        out.append((c.astype(np.float32), A.astype(np.float32), (n * .5 + .5).astype(np.float32), (float(b[1]), float(b[0])), math.atan2(b[0] - cen[0], cen[1] - b[1])))
    return out
SP = sprays(); r2 = np.random.default_rng(3); print('sprays', len(SP)); at = Card(2048, 1024)
for k in range(8):
    C = Card(512, 512)
    for j, (dx, sc, da) in enumerate(((-34, .60, .62), (36, .60, -.62), (-6, .70, .22), (14, .62, -.25), (0, .66, 0))):
        c, a, n, an, th = SP[(k * 3 + j * 5 + k // 4) % len(SP)]; h = max(a.shape); C.paste((c, a, n, an), 256 + dx * .5, 506, sc * 640 / h * r2.uniform(.92, 1.06), math.pi / 2 + da + r2.normal(0, .06) - th, (.86, .86, .93, .96, 1.03)[j], False, (1, .985, .99))
    s = np.s_[(k // 4) * 512:(k // 4) * 512 + 512, (k % 4) * 512:(k % 4) * 512 + 512]; e = np.minimum.reduce(np.meshgrid(*[np.minimum(np.arange(512), 511 - np.arange(512))] * 2)); m = np.clip((e - 2) / 4., 0, 1).astype(np.float32); at.c[s] = C.c * m[..., None]; at.a[s] = C.a * m; at.n[s] = C.n
at.save('sakura')
# grass tufts from scanned blades: 4 tufts side by side
bl = up(sprites('Foliage001'), .8, .95) + up(sprites('Foliage006', minarea=6000)[:6], .75, .9); hd = up(sprites('Foliage002', minarea=30000, blur=6), .85, .95)
C = Card(1024, 512)
for k in range(4):
    for i in range(34 if k < 3 else 24):
        s = bl[rng.integers(0, len(bl))]; h = s[1].shape[0]; H = rng.uniform(220, 470) * (.75 if k == 1 else 1)
        C.paste(s, 128 + 256 * k + rng.normal(0, 38), 511, H / h, rng.normal(0, .16) - (0), rng.uniform(.55, 1.05), rng.random() < .5, (1.05, 1, .85))
    if k >= 2:
        for i in range(5): s = hd[rng.integers(0, len(hd))]; C.paste(s, 128 + 256 * k + rng.normal(0, 18), 511, rng.uniform(380, 490) / s[1].shape[0], rng.normal(0, .12), rng.uniform(.8, 1.05), rng.random() < .5)
C.save('tuft')
