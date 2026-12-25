"""Real captured HDR skies -> (1) detailed background, (2) small HDR for lighting with the sun removed, (3) sun colour/strength."""
import sys, json, math, numpy as np, cv2
RAW, OUT = sys.argv[1], sys.argv[2]
# name: file, yaw of sun in game (deg, 0 = +x, 90 = +z/south), overrides
P = {
 'day':    dict(f='kloofendal_48d_partly_cloudy', az=62, el=48, sun=(1.0, .955, .87), sunE=9.5),
 'golden': dict(f='wasteland_clouds', az=150, el=8.5, sun=(1.0, .64, .33), sunE=9.0),
 'sunset': dict(f='belfast_sunset', az=160, el=4.0, sun=(1.0, .42, .20), sunE=2.6),
 'morning':dict(f='qwantani_sunrise', az=-20, el=7.5, sun=(1.0, .70, .42), sunE=5.0),
 'rain':   dict(f='overcast_soil', az=40, el=48, sun=(1, 1, 1), sunE=.22),
 'night':  dict(f='qwantani_night', az=60, el=42, sun=(.62, .76, 1.0), sunE=.55),
}
meta = {}
for name, p in P.items():
    h = cv2.imread(f'{RAW}/hdr/{p["f"]}_puresky_2k.hdr', -1)[..., ::-1].astype(np.float32); H, W = h.shape[:2]
    th = (np.arange(H) + .5) / H * math.pi; dO = (math.pi / H) * (2 * math.pi / W) * np.sin(th)[:, None, None]
    up = h[:H // 2]; L = up.mean(2); y, x = np.unravel_index(cv2.GaussianBlur(L, (0, 0), 2).argmax(), L.shape)
    med = np.median(L[H // 8:H // 2 - 10]); k = .42 / med          # normalise: median sky radiance = 0.42
    if name == 'night': k = .035 / med
    h *= k; up = h[:H // 2]
    el = 90 - 180 * (y + .5) / H
    # sun disc: everything far above its surroundings, near the peak
    yy, xx = np.mgrid[0:H, 0:W]; dx = (xx - x + W / 2) % W - W / 2; ang = np.hypot((yy - y) * 180 / H, dx * 360 / W * math.sin(max(.05, (y + .5) / H * math.pi)))
    ring = np.median(h[(ang > 5) & (ang < 8) & (yy < H // 2)], 0); cap = np.maximum(ring * 2.2, .2)
    m = ang < 6; exc = np.maximum(h - cap, 0) * m[..., None]; E = (exc * dO).sum((0, 1))
    h2 = np.where(m[..., None], np.minimum(h, cap * (1 + .8 * np.exp(-(ang / 1.6) ** 2))[..., None]), h)
    if 'sun' in p: E = np.array(p['sun']) * p['sunE']
    elev = p.get('el', el); s = math.sin(math.radians(elev))
    sky = np.minimum(h2[:H // 2], 30); cz = np.cos(th[:H // 2])[:, None, None]; Esky = (sky * cz * dO[:H // 2]).sum((0, 1))
    alb = np.array([.115, .118, .07]); gnd = alb * (Esky + E * s * .8) / math.pi
    # --- background: roll so that the sun sits at u=0.5, crop below the horizon, square-root Reinhard encoding ---
    r = np.roll(h2, W // 2 - x, 1); rows = H // 2 + 24; b = r[:rows].copy(); b[H // 2 - 1:] = b[H // 2 - 2]
    big = cv2.resize(b, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC) if name != 'rain' else cv2.resize(b, None, fx=1.5, fy=1.5, interpolation=cv2.INTER_CUBIC)
    big = np.maximum(big, 0); big = np.maximum(big + (big - cv2.GaussianBlur(big, (0, 0), 2.0)) * .5, big * .6)
    enc = np.sqrt(big / (1 + big)); enc = enc + (np.random.default_rng(1).random(enc.shape) - .5) / 255
    cv2.imwrite(f'{OUT}/{name}.jpg', (np.clip(enc, 0, 1) * 255 + .5).astype('u1')[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, 0x111111])
    # --- lighting ---
    e = np.roll(h2, W // 2 - x, 1); e[H // 2:] = gnd; e = cv2.resize(e, (256, 128), interpolation=cv2.INTER_AREA); cv2.imwrite(f'{OUT}/{name}.hdr', e[..., ::-1].astype(np.float32))
    zen = up[:H // 8].mean((0, 1)); hor = np.roll(h2, W // 2 - x, 1)[int(H * .455):int(H * .485)].mean(0)
    hs = [hor[int((i + .5) / 16 * W) - 40:int((i + .5) / 16 * W) + 40].mean(0).round(4).tolist() for i in range(16)]
    meta[name] = dict(elevation=round(float(elev), 2), azimuth=p['az'], sun=[round(float(v), 4) for v in E], sky=[round(float(v), 4) for v in Esky], ground=[round(float(v), 4) for v in gnd], zenith=zen.round(4).tolist(), horizon=hs)
    print(name, 'el %.1f' % el, 'sun', E.round(2), 'sky', Esky.round(2), 'ratio %.1f' % (E.mean() * s / Esky.mean()), 'enc size', enc.shape)
json.dump(meta, open(f'{OUT}/skies.json', 'w'))
