import fs from 'fs';
/*
Hayate GLB rework (pure Node, no 3D deps):
  1. Crease-aware normal smoothing on the new tail panels (Body_1/Body_lo_1) and the
     visible body panels (Paint/Metal/Carbon/Gloss/Trim) -> kills flat triangular
     shading on the rear fascia while keeping panel gaps sharp.
  2. Remove the old rear chrome shrouds/exhaust blades left on Body/Body_lo
     (Chrome tris with z > 1.45 m) -> de-clutters the outer rear bumper corners.
  3. Offset the wide dark trim panel between the taillight blade and the plate
     (Body_1/Body_lo_1 Trim) +0.02 m toward +Z -> clears the clipping / red slivers.
  4. Delete hidden red Body/Body_lo Paint skin behind the new fascia
     (z > 1.78, |x| < 0.82, 0.06 < y < 0.82) -> removes poking red geometry.
Usage: node tools/rework_hayate.mjs [in.glb] [out.glb]
*/
const IN = process.argv[2] || 'public/assets/models/hayate.glb';
const OUT = process.argv[3] || 'public/assets/models/hayate.glb';
const b = fs.readFileSync(IN);
if (b.subarray(0, 4).toString('latin1') !== 'glTF') throw new Error('not a glb');
const jl = b.readUInt32LE(12);
const J = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
const GBin = b.subarray(28 + jl);
const CT = { 5120: 'Int8Array', 5121: 'Uint8Array', 5122: 'Int16Array', 5123: 'Uint16Array', 5125: 'Uint32Array', 5126: 'Float32Array' };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function acc(i, buf = GBin) {
  const a = J.accessors[i], v = J.bufferViews[a.bufferView];
  const dt = globalThis[CT[a.componentType]];
  const n = NC[a.type];
  const st = v.byteStride || dt.BYTES_PER_ELEMENT * n;
  const o = v.byteOffset + (a.byteOffset || 0);
  return new dt(buf.buffer, buf.byteOffset + o, a.count * n);
}
function mat4(node) {
  if (node.matrix) return new Float64Array(node.matrix);
  const t = node.translation || [0, 0, 0], q = node.rotation || [0, 0, 0, 1], s = node.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  const R = new Float64Array([
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0,
    t[0], t[1], t[2], 1]);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) R[r * 4 + c] *= s[c];
  return R;
}
const mats = J.materials.map(m => m.name);
const nodeOf = {};
for (const node of J.nodes) if (node.mesh !== undefined) nodeOf[node.name] = node;
// gather editable prims: {node, mesh, pIndex, prim, P, N, F, M}
const prims = [];
for (const node of J.nodes) {
  if (node.mesh === undefined) continue;
  const mesh = J.meshes[node.mesh];
  const M = mat4(node);
  for (let pi = 0; pi < mesh.primitives.length; pi++) {
    const p = mesh.primitives[pi];
    const mn = mats[p.material];
    const A = p.attributes;
    if (!A.POSITION || !A.NORMAL || !p.indices) continue;
    const srcP = acc(A.POSITION), srcN = acc(A.NORMAL);
    const vP = J.bufferViews[J.accessors[A.POSITION].bufferView], vN = J.bufferViews[J.accessors[A.NORMAL].bufferView];
    const P = new Float32Array(srcP); // copy, world space
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      P[i] = x * M[0] + y * M[4] + z * M[8] + M[12];
      P[i + 1] = x * M[1] + y * M[5] + z * M[9] + M[13];
      P[i + 2] = x * M[2] + y * M[6] + z * M[10] + M[14];
    }
    prims.push({ node: node.name, mesh: mesh.name, pi, p, mn, P,
      po: vP.byteOffset + (J.accessors[A.POSITION].byteOffset || 0) - GBin.byteOffset,
      no: vN.byteOffset + (J.accessors[A.NORMAL].byteOffset || 0) - GBin.byteOffset,
      N: new Float32Array(srcN), F: acc(p.indices) });
  }
}
function triCentroidZ(P, F, t) { return (P[F[t] * 3 + 2] + P[F[t + 1] * 3 + 2] + P[F[t + 2] * 3 + 2]) / 3; }

// ---- 1. crease-aware normal smoothing ----
function smoothMesh(P, N, F, creaseCos = 0.927) { // ~22 deg
  const nv = P.length / 3;
  // weld vertices by position (1e-5 m)
  const weld = new Map();
  const rep = new Uint32Array(nv);
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(P[i * 3] * 1e4)}|${Math.round(P[i * 3 + 1] * 1e4)}|${Math.round(P[i * 3 + 2] * 1e4)}`;
    if (weld.has(k)) { rep[i] = weld.get(k); continue; }
    weld.set(k, i); rep[i] = i;
  }
  const nf = F.length / 3;
  const fN = new Float32Array(nf * 3), fA = new Float32Array(nf);
  for (let t = 0; t < nf; t++) {
    const a = F[t * 3], b = F[t * 3 + 1], c = F[t * 3 + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-12;
    fN[t * 3] = nx / l; fN[t * 3 + 1] = ny / l; fN[t * 3 + 2] = nz / l; fA[t] = l * 0.5;
  }
  const adj = [];
  for (let t = 0; t < nf; t++) for (let k = 0; k < 3; k++) adj.push([rep[F[t * 3 + k]], t]);
  adj.sort((a, b) => a[0] - b[0]);
  const out = new Float32Array(N);
  let i = 0;
  while (i < adj.length) {
    const v = adj[i][0];
    let mx = 0, my = 0, mz = 0;
    const group = [];
    while (i < adj.length && adj[i][0] === v) group.push(adj[i++][1]);
    for (const t of group) { mx += fN[t * 3] * fA[t]; my += fN[t * 3 + 1] * fA[t]; mz += fN[t * 3 + 2] * fA[t]; }
    const l = Math.sqrt(mx * mx + my * my + mz * mz) + 1e-12; mx /= l; my /= l; mz /= l;
    let sx = 0, sy = 0, sz = 0, sw = 0;
    for (const t of group) {
      const d = fN[t * 3] * mx + fN[t * 3 + 1] * my + fN[t * 3 + 2] * mz;
      if (d > creaseCos) { sx += fN[t * 3] * fA[t]; sy += fN[t * 3 + 1] * fA[t]; sz += fN[t * 3 + 2] * fA[t]; sw += fA[t]; }
    }
    const l2 = Math.sqrt(sx * sx + sy * sy + sz * sz) + 1e-12;
    out[v * 3] = sx / l2; out[v * 3 + 1] = sy / l2; out[v * 3 + 2] = sz / l2;
  }
  return out;
}
const smoothNodes = new Set(['Body_1', 'Body_lo_1']);
const smoothMats = new Set(['Paint', 'Metal', 'Carbon', 'Gloss', 'Trim']);
let smoothed = 0;
for (const q of prims) {
  const doSmooth = smoothNodes.has(q.node) || (q.node.startsWith('Body') && smoothMats.has(q.mn));
  if (!doSmooth) continue;
  const N2 = smoothMesh(q.P, q.N, q.F);
  q.N.set(N2);
  q.smoothed = true;
  smoothed++;
}
console.log('smoothed prims:', smoothed);

// ---- 2. remove old rear chrome shrouds (Body / Body_lo, z > 1.45) ----
let droppedChrome = 0;
for (const q of prims) {
  if ((q.node === 'Body' || q.node === 'Body_lo') && q.mn === 'Chrome') {
    const keep = [];
    for (let t = 0; t < q.F.length; t += 3) if (triCentroidZ(q.P, q.F, t) <= 1.45) keep.push(t);
    if (keep.length !== q.F.length / 3) {
      const NF = new Uint32Array(keep.length * 3);
      for (let i = 0; i < keep.length; i++) NF.set(q.F.subarray(keep[i] * 3, keep[i] * 3 + 3), i * 3);
      q.F = NF; droppedChrome++;
    }
  }
}
console.log('rear chrome prims filtered:', droppedChrome);

// ---- 3. offset the dark trim panel outward (+Z) ----
let offsetTrim = 0;
for (const q of prims) {
  if ((q.node === 'Body_1' || q.node === 'Body_lo_1') && q.mn === 'Trim') {
    for (let i = 0; i < q.P.length; i += 3) q.P[i + 2] += 0.02;
    q.posDirty = true;
    offsetTrim++;
  }
}
console.log('trim panels offset +0.02 Z:', offsetTrim);

// ---- 4. delete hidden red paint behind the new fascia ----
let droppedPaint = 0;
for (const q of prims) {
  if ((q.node === 'Body' || q.node === 'Body_lo') && q.mn === 'Paint') {
    const keep = [];
    for (let t = 0; t < q.F.length; t += 3) {
      const cz = triCentroidZ(q.P, q.F, t);
      let hide = false;
      if (cz > 1.78) {
        let maxx = 0, miny = 1e9, maxy = -1e9;
        for (let k = 0; k < 3; k++) { const v = q.F[t + k]; maxx = Math.max(maxx, Math.abs(q.P[v * 3])); miny = Math.min(miny, q.P[v * 3 + 1]); maxy = Math.max(maxy, q.P[v * 3 + 1]); }
        if (maxx < 0.82 && miny > 0.06 && maxy < 0.82) hide = true;
      }
      if (!hide) keep.push(t);
    }
    if (keep.length !== q.F.length / 3) {
      const NF = new Uint32Array(keep.length * 3);
      for (let i = 0; i < keep.length; i++) NF.set(q.F.subarray(keep[i] * 3, keep[i] * 3 + 3), i * 3);
      q.F = NF; droppedPaint++;
    }
  }
}
console.log('paint prims with hidden rear triangles removed:', droppedPaint);

// ---- write back: positions/normals into the original buffer (same byte counts),
// then append any new (shrunk) index buffers.
const B0 = Uint8Array.from(b.subarray(28 + jl)); // copy of the binary chunk
for (const q of prims) {
  if (q.posDirty) new Float32Array(B0.buffer, q.po, q.P.length).set(q.P); // trim panel offset
  if (q.smoothed) new Float32Array(B0.buffer, q.no, q.N.length).set(q.N); // smoothed normals
}
let Blen = B0.length, B = B0;
function ensure(extra) { if (Blen + extra <= B.length) return; const nB = new Uint8Array(Math.max(B.length * 2, Blen + extra)); nB.set(B.subarray(0, Blen)); B = nB; }
function put(arr) {
  const len = arr.byteLength;
  ensure(len + 8);
  while (Blen % 4) B[Blen++] = 0;
  const o = Blen;
  B.set(new Uint8Array(arr.buffer, arr.byteOffset, len), o);
  Blen += len;
  const bv = { buffer: 0, byteOffset: o, byteLength: len };
  J.bufferViews.push(bv);
  return J.bufferViews.length - 1;
}
for (const q of prims) {
  const p = q.p;
  if (p.indices && p.indices !== undefined) {
    const old = acc(p.indices);
    if (old.length !== q.F.length) {
      const nb = new Uint32Array(q.F);
      const bvi = put(nb);
      p.indices = J.accessors.push({
        bufferView: bvi, componentType: 5125, count: q.F.length, type: 'SCALAR',
        buffer: 0, byteOffset: 0,
      }) - 1;
      J.bufferViews[bvi].target = 34963;
    }
  }
}
J.buffers[0].byteLength = Blen;
const j2 = JSON.stringify(J);
let jb = Uint8Array.from(new TextEncoder().encode(j2));
const pad = (4 - (jb.length % 4)) % 4;
if (pad) { const t = new Uint8Array(jb.length + pad); t.set(jb); t.fill(0x20, jb.length); jb = t; }
const out = new Uint8Array(28 + jb.length + Blen);
out.set(b.subarray(0, 20));
const dv = new DataView(out.buffer);
dv.setUint32(12, jb.length, true);
out.set(jb, 20);
// BIN chunk: header (length, type) at 20+jsonLen, data at 28+jsonLen
const binHdr = 20 + jb.length;
dv.setUint32(binHdr, Blen, true);
dv.setUint32(binHdr + 4, 0x004E4942, true);
out.set(B.subarray(0, Blen), binHdr + 8);
dv.setUint32(8, out.length, true); // total file length in GLB header
fs.writeFileSync(OUT, out);
console.log('wrote', OUT, Math.round(out.length / 1024), 'KB');
