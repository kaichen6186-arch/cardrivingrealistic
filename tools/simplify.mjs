// node simplify.mjs in.bin out.bin : meshoptimizer pass used by build_cars.py. Each record: pos, normal, index, absolute error (m), max triangles.
import { MeshoptSimplifier as S } from 'meshoptimizer'; import fs from 'fs'; await S.ready;
const [, , a, b] = process.argv, buf = fs.readFileSync(a); let o = 0; const n = buf.readUInt32LE(0); o = 4; const out = []; const u32 = v => { const x = Buffer.alloc(4); x.writeUInt32LE(v); out.push(x); }; u32(n);
for (let k = 0; k < n; k++) { const nv = buf.readUInt32LE(o), ni = buf.readUInt32LE(o + 4), err = buf.readFloatLE(o + 8), max = buf.readUInt32LE(o + 12); o += 16; const ab = (l, T) => { const r = new T(buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + l * 4)); o += l * 4; return r; };
  const P = ab(nv * 3, Float32Array), N = ab(nv * 3, Float32Array), I = ab(ni, Uint32Array); let R = I;
  if (ni > 60 && err > 0) { [R] = S.simplifyWithAttributes(I, P, 3, N, 3, [.0022, .0022, .0022], null, 0, err, ['ErrorAbsolute']); if (R.length / 3 > max) [R] = S.simplifyWithAttributes(I, P, 3, N, 3, [.0022, .0022, .0022], null, max * 3, 1, ['ErrorAbsolute']); if (R.length / 3 > max * 1.6) [R] = S.simplifySloppy(I, P, 3, null, max * 3, 1); }
  u32(R.length); out.push(Buffer.from(R.buffer, R.byteOffset, R.byteLength)); }
fs.writeFileSync(b, Buffer.concat(out));
