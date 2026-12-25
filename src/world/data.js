// Height fields, road spline and surface queries used by both rendering and physics.
import * as THREE from 'three';
import { json, packed, pixels, rngOf } from '../gfx/loaders.js';
import { G } from '../gfx/shared.js';
export const HW = 4.1, GUT = .45;
export const W = {}; // filled by loadWorld
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export async function loadWorld() {
  const m = await json('world/world.json'); W.meta = m;
  const [near, far, mask] = await Promise.all([packed('world/near.bin', m.near.n, m.near.lo, m.near.hi), packed('world/far.bin', m.far.n, m.far.lo, m.far.hi), pixels('world/masks.png')]);
  Object.assign(W, { near, far, mask: mask.data, mn: mask.width });
  const r = m.road, n = r.x.length; const R = W.road = { n, L: m.length, ds: m.length / n, x: Float32Array.from(r.x), y: Float32Array.from(r.y), z: Float32Array.from(r.z), bank: Float32Array.from(r.bank), curv: Float32Array.from(r.curv), flags: Uint8Array.from(r.flags), nx: new Float32Array(n), nz: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n) };
  for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, dx = R.x[b] - R.x[a], dz = R.z[b] - R.z[a], l = Math.hypot(dx, dz); R.tx[i] = dx / l; R.tz[i] = dz / l; R.nx[i] = -dz / l; R.nz[i] = dx / l; }
  // spatial hash of road samples
  const cs = 32, gn = 128, cells = Array.from({ length: gn * gn }, () => []); for (let i = 0; i < n; i++) { const cx = Math.floor((R.x[i] + 2048) / cs), cz = Math.floor((R.z[i] + 2048) / cs); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const u = cx + a, v = cz + b; if (u >= 0 && v >= 0 && u < gn && v < gn) cells[v * gn + u].push(i); } }
  W.cells = cells;
  buildTextures(); return W;
}
export function height(x, z) {
  if (W.flat) return 0;
  const m = W.meta.near; let f = W.near, n = m.n, s = m.size; if (Math.abs(x) > 2046 || Math.abs(z) > 2046) { f = W.far; n = W.meta.far.n; s = W.meta.far.size; }
  const u = clamp((x + s / 2) / s * n - .5, 0, n - 1.001), v = clamp((z + s / 2) / s * n - .5, 0, n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * n + i;
  return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + n] * (1 - a) + f[k + n + 1] * a) * b;
}
export function maskAt(x, z, c) { const n = W.mn, u = clamp(((x + 2048) / 4096 * n) | 0, 0, n - 1), v = clamp(((z + 2048) / 4096 * n) | 0, 0, n - 1); return W.mask[(v * n + u) * 4 + c] / 255; }
/** nearest road point. out: {i, f, s, t, dist, y, bank, kind, flags}; t>0 = right of travel */
export function nearRoad(x, z, out = {}, hint = -1) {
  if (W.flat) { Object.assign(out, { i: -1, f: 0, s: 0, t: 0, dist: 1e3, y: 0, bank: 0, kind: 0, flags: 0, nx: 0, nz: 1, px: x, pz: z }); return out; }
  const R = W.road, n = R.n; let best = -1, bd = 1e9;
  if (hint >= 0) { for (let k = -6; k <= 6; k++) { const i = (hint + k + n) % n, d = (R.x[i] - x) ** 2 + (R.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } if (bd > 400) { best = -1; bd = 1e9; } }
  if (best < 0) { const u = Math.floor((x + 2048) / 32), v = Math.floor((z + 2048) / 32); if (u < 0 || v < 0 || u > 127 || v > 127) { out.i = -1; out.dist = 1e3; return out; } const c = W.cells[v * 128 + u]; for (const i of c) { const d = (R.x[i] - x) ** 2 + (R.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } if (best < 0) { out.i = -1; out.dist = 1e3; return out; } }
  let i = best, along = (x - R.x[i]) * R.tx[i] + (z - R.z[i]) * R.tz[i]; if (along < 0) i = (i + n - 1) % n; const j = (i + 1) % n;
  const ex = R.x[j] - R.x[i], ez = R.z[j] - R.z[i], l2 = ex * ex + ez * ez, f = clamp(((x - R.x[i]) * ex + (z - R.z[i]) * ez) / l2, 0, 1);
  const px = R.x[i] + ex * f, pz = R.z[i] + ez * f, nx = R.nx[i] * (1 - f) + R.nx[j] * f, nz = R.nz[i] * (1 - f) + R.nz[j] * f, t = (x - px) * nx + (z - pz) * nz;
  const a = (i + n - 1) % n, b = (j + 1) % n, y0 = R.y[a], y1 = R.y[i], y2 = R.y[j], y3 = R.y[b];
  out.i = i; out.f = f; out.s = (i + f) * R.ds; out.t = t; out.dist = Math.hypot(x - px, z - pz); out.nx = nx; out.nz = nz; out.px = px; out.pz = pz;
  out.y = y1 + .5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0))); out.bank = R.bank[i] * (1 - f) + R.bank[j] * f; out.flags = R.flags[f < .5 ? i : j]; out.kind = out.flags & 3; return out;
}
export const roadY = (q, t) => q.y - q.bank * t - .008 * Math.abs(t);
const q0 = {}; let bumpT;
/** surface under a tyre. type 0 asphalt, 1 concrete kerb/pavement, 2 gravel, 3 grass, 4 dirt/forest, 5 sand */
export function ground(x, z, out, hint) {
  if (W.flat) { Object.assign(out, { y: 0, type: 0, s: 0, t: 0, edge: 99, hint: -1 }); return out; }
  const q = nearRoad(x, z, q0, hint); out.hint = q.i; const at = Math.abs(q.t); const town = q.kind === 3, edge = q.kind === 1 ? 5.55 : town ? 6.9 : HW + GUT;
  if (q.i >= 0 && at < edge && q.dist < edge + .5) {
    let y = roadY(q, q.t); const kerb = (town || q.kind === 1) ? HW + GUT : 99; if (at > kerb) y += .15 * Math.min(1, (at - kerb) / .06);
    const s = q.s; y += .0035 * Math.sin(s * 1.9 + q.t) + .0045 * Math.sin(s * .73 + 2 * q.t) + .0022 * Math.sin(s * 5.1 + q.t * 3.3);
    out.y = y; out.type = at > HW ? 1 : 0; out.s = s; out.t = q.t; out.edge = edge; return out;
  }
  let y = height(x, z); const F = W.fForest(x, z); out.s = q.s; out.t = q.t;
  out.type = at < 7 && q.dist < 7.5 ? 2 : y < 3.2 ? 5 : F > .3 ? 4 : 3; const b = .03 * Math.sin(x * 1.3 + z * .6) * Math.sin(z * 1.7 - x * .4) + .018 * Math.sin(x * 3.7) * Math.sin(z * 4.3); out.y = y + (out.type === 2 ? b * .35 : b); out.edge = edge; return out;
}
W.fForest = (x, z) => maskAt(x, z, 0);
function buildTextures() {
  const M = W.meta, n = M.near.n, near = W.near, cell = M.near.size / n; const ht = new THREE.DataTexture(near, n, n, THREE.RedFormat, THREE.FloatType); ht.needsUpdate = true; G.uHeight.value = ht;
  const ft = new THREE.DataTexture(W.far, M.far.n, M.far.n, THREE.RedFormat, THREE.FloatType); ft.needsUpdate = true; G.uHeightFar.value = ft;
  // road distance transform (chamfer from samples, exact near the road)
  const D = new Float32Array(n * n).fill(64), R = W.road;
  for (let i = 0; i < R.n; i++) { const j = (i + 1) % R.n, ex = R.x[j] - R.x[i], ez = R.z[j] - R.z[i], l2 = ex * ex + ez * ez, cx = Math.floor((R.x[i] + 2048) / cell), cz = Math.floor((R.z[i] + 2048) / cell), K = 13;
    for (let b = -K; b <= K; b++) for (let a = -K; a <= K; a++) { const u = cx + a, v = cz + b; if (u < 0 || v < 0 || u >= n || v >= n) continue; const x = (u + .5) * cell - 2048, z = (v + .5) * cell - 2048, f = clamp(((x - R.x[i]) * ex + (z - R.z[i]) * ez) / l2, 0, 1), d = Math.hypot(x - R.x[i] - ex * f, z - R.z[i] - ez * f), k = v * n + u; if (d < D[k]) D[k] = (R.flags[i] & 3) === 1 && near[k] < R.y[i] - 1.6 ? Math.max(d, 7.5) : d; } }
  W.roadDist = D; const s = new Uint8Array(n * n * 4), mn = W.mn;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = y * n + x, xl = Math.max(x - 1, 0), xr = Math.min(x + 1, n - 1), yu = Math.max(y - 1, 0), yd = Math.min(y + 1, n - 1); const gx = (near[y * n + xr] - near[y * n + xl]) / (cell * (xr - xl)), gz = (near[yd * n + x] - near[yu * n + x]) / (cell * (yd - yu)), l = 1 / Math.hypot(gx, gz, 1);
    s[k * 4] = (-gx * l * .5 + .5) * 255; s[k * 4 + 1] = (-gz * l * .5 + .5) * 255; s[k * 4 + 2] = Math.min(D[k] / 25.5, 1) * 255; s[k * 4 + 3] = W.mask[((y >> 1) * mn + (x >> 1)) * 4]; }
  W.surfData = s; const st = new THREE.DataTexture(s, n, n, THREE.RGBAFormat); st.minFilter = THREE.LinearMipmapLinearFilter; st.magFilter = THREE.LinearFilter; st.generateMipmaps = true; st.anisotropy = 4; st.needsUpdate = true; W.surfTex = st;
  const fn = M.far.n, fc = M.far.size / fn, f = W.far, fs = new Uint8Array(fn * fn * 4); for (let y = 0; y < fn; y++) for (let x = 0; x < fn; x++) { const k = y * fn + x, xl = Math.max(x - 1, 0), xr = Math.min(x + 1, fn - 1), yu = Math.max(y - 1, 0), yd = Math.min(y + 1, fn - 1), gx = (f[y * fn + xr] - f[y * fn + xl]) / (fc * (xr - xl)), gz = (f[yd * fn + x] - f[yu * fn + x]) / (fc * (yd - yu)), l = 1 / Math.hypot(gx, gz, 1); fs[k * 4] = (-gx * l * .5 + .5) * 255; fs[k * 4 + 1] = (-gz * l * .5 + .5) * 255; fs[k * 4 + 2] = 255; fs[k * 4 + 3] = 0; }
  const fst = new THREE.DataTexture(fs, fn, fn, THREE.RGBAFormat); fst.minFilter = THREE.LinearMipmapLinearFilter; fst.magFilter = THREE.LinearFilter; fst.generateMipmaps = true; fst.needsUpdate = true; W.surfFar = fst;
  const mt = new THREE.DataTexture(new Uint8Array(W.mask.buffer), mn, mn, THREE.RGBAFormat); mt.minFilter = THREE.LinearMipmapLinearFilter; mt.magFilter = THREE.LinearFilter; mt.generateMipmaps = true; mt.needsUpdate = true; G.uMasks.value = mt;
  // tileable noise: R fbm, G fbm (other seed), B ridged, A white
  const N = 256, r = rngOf(5), out = new Uint8Array(N * N * 4), oct = (seed, ridge) => { const o = new Float32Array(N * N); let amp = 1, tot = 0; for (let f = 4; f <= 128; f *= 2) { const rr = rngOf(seed + f), g = new Float32Array(f * f); for (let i = 0; i < g.length; i++) g[i] = rr(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * f, v = y / N * f, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const h = (p, q) => g[((j + q) % f) * f + (i + p) % f]; let w = (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b; if (ridge) w = 1 - Math.abs(w * 2 - 1); o[y * N + x] += w * amp; } tot += amp; amp *= .55; } let lo = 9, hi = -9; for (const v of o) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return o.map(v => (v - lo) / (hi - lo)); };
  const a = oct(11), b = oct(77), c = oct(131, true); for (let i = 0; i < N * N; i++) { out[i * 4] = a[i] * 255; out[i * 4 + 1] = b[i] * 255; out[i * 4 + 2] = c[i] * 255; out[i * 4 + 3] = r() * 255; }
  const nt = new THREE.DataTexture(out, N, N, THREE.RGBAFormat); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.minFilter = THREE.LinearMipmapLinearFilter; nt.magFilter = THREE.LinearFilter; nt.generateMipmaps = true; nt.anisotropy = 4; nt.needsUpdate = true; G.uNoise.value = nt;
  W.roadDistAt = (x, z) => { const u = Math.floor((x + 2048) / 2), v = Math.floor((z + 2048) / 2); return u < 0 || v < 0 || u > 2047 || v > 2047 ? 64 : W.roadDist[v * 2048 + u]; };
}
