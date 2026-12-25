// Converts source glTF scans into small game-ready GLBs.  node build_models.mjs RAW_MODELS CAR_GLTF OUT
// needs: @gltf-transform/{core,extensions,functions} meshoptimizer sharp
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize, simplifyPrimitive, joinPrimitives, transformPrimitive, unweld, weldPrimitive, compactPrimitive, normals } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
const [, , RAW, CAR, OUT] = process.argv; await MeshoptSimplifier.ready;
let isCar = false;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); fs.mkdirSync(OUT, { recursive: true });
const tris = p => p.getIndices().getCount() / 3;
const mul = (a, b) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const inv = m => { // rigid + uniform
  const s = 1 / Math.hypot(m[0], m[1], m[2]) ** 2, o = [m[0] * s, m[4] * s, m[8] * s, 0, m[1] * s, m[5] * s, m[9] * s, 0, m[2] * s, m[6] * s, m[10] * s, 0, 0, 0, 0, 1];
  for (let i = 0; i < 3; i++) o[12 + i] = -(o[i] * m[12] + o[4 + i] * m[13] + o[8 + i] * m[14]); return o; };
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
/** bake primitive into a fresh one with only the attributes we want */
function bake(doc, p, M, uv = true) {
  const q = doc.createPrimitive().setMaterial(p.getMaterial()); const buf = doc.getRoot().listBuffers()[0];
  for (const s of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) { const a = p.getAttribute(s); if (a) q.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(new Float32Array(Array.from({ length: a.getCount() * a.getElementSize() }, (_, i) => 0))).setBuffer(buf)); const b = q.getAttribute(s); if (a) { const e = []; for (let i = 0; i < a.getCount(); i++) b.setElement(i, a.getElement(i, e)); } }
  if (!q.getAttribute('TEXCOORD_0')) q.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(q.getAttribute('POSITION').getCount() * 2)).setBuffer(buf));
  if (isCar && !q.getAttribute('TEXCOORD_1')) q.setAttribute('TEXCOORD_1', q.getAttribute('TEXCOORD_0').clone());
  const ix = p.getIndices(); q.setIndices(doc.createAccessor().setType('SCALAR').setArray(ix ? Uint32Array.from(ix.getArray()) : Uint32Array.from({ length: q.getAttribute('POSITION').getCount() }, (_, i) => i)).setBuffer(buf));
  transformPrimitive(q, M); return q;
}
const simp = (p, target, error = .02) => { const r = Math.min(1, target / tris(p)); if (r < .98) { weldPrimitive(p); simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error, lockBorder: false }); compactPrimitive(p); } return p; };
async function webp(doc, size, q = 86) { doc.createExtension(EXTTextureWebP).setRequired(true);
  for (const t of doc.getRoot().listTextures()) { const s = t.getSize(); const isN = t.listParents().some(e => e.propertyType === 'Material' && e.getNormalTexture() === t); const m = Math.min(1, size / Math.max(...s));
    t.setImage(await sharp(Buffer.from(t.getImage())).resize(Math.round(s[0] * m), Math.round(s[1] * m)).webp({ quality: isN ? 90 : q, effort: 6 }).toBuffer()).setMimeType('image/webp').setURI((t.getURI() || t.getName() || 'tex').split('/').pop().replace(/\.\w+$/, '') + '.webp'); } }
async function finish(doc, file, size) {
  const root = doc.getRoot(); for (const s of root.listScenes().slice(1)) s.dispose();
  await doc.transform(prune({ keepAttributes: true }), dedup()); await webp(doc, size);
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }), prune({ keepAttributes: true }));
  await io.write(`${OUT}/${file}.glb`, doc); console.log(file, (fs.statSync(`${OUT}/${file}.glb`).size / 1e6).toFixed(2) + 'MB');
}
const walk = (n, f) => { f(n); n.listChildren().forEach(c => walk(c, f)); };
const replaceScene = (doc, groups) => { const root = doc.getRoot(), sc = root.listScenes()[0]; sc.listChildren().forEach(c => { walk(c, () => 0); c.dispose(); }); 
  const keep = new Set(); for (const [name, prims] of groups) { const m = doc.createMesh(name); prims.forEach(p => m.addPrimitive(p)); keep.add(m); const n = doc.createNode(name).setMesh(m); sc.addChild(n); keep.add(n); }
  root.listNodes().forEach(n => keep.has(n) || n.dispose()); root.listMeshes().forEach(m => keep.has(m) || m.dispose()); };

// ---------- scenery ----------
const S = { // name: [lod triangle targets], texture size, centre?
  rock_moss_set_01: [[2600, 420], 1024], rock_moss_set_02: [[1800, 300], 1024], rock_face_01: [[7000, 900], 1024], rock_face_02: [[7000, 900], 1024],
  namaqualand_cliff_02: [[16000, 2200], 1024], coast_rocks_05: [[11000, 1300], 1024], fern_02: [[1e9], 512], shrub_02: [[1e9], 1024],
  utility_box_02: [[2600], 512], exterior_aircon_unit: [[3000], 512], concrete_road_barrier_02: [[1800, 300], 512], celandine_01: [[1e9], 512],
};
const only = process.argv[5]?.split(',');
for (const [name, [lods, tex]] of Object.entries(S)) {
  if (only && !only.includes(name)) continue;
  const doc = await io.read(`${RAW}/${name}/${name}_1k.gltf`); const groups = []; let k = 0;
  for (const top of doc.getRoot().listScenes()[0].listChildren()) walk(top, n => { const m = n.getMesh(); if (!m) return; if (name === 'exterior_aircon_unit' && /rusted/.test(n.getName())) return; if (name === 'celandine_01' && !/_[abe]_/.test(n.getName())) return;
    const wm = n.getWorldMatrix().slice(); wm[12] = wm[13] = wm[14] = 0; // variants are laid out side by side in the source
    lods.forEach((t, l) => { const ps = m.listPrimitives().map(p => bake(doc, p, wm)); const tot = ps.reduce((a, p) => a + tris(p), 0); ps.forEach(p => simp(p, t * tris(p) / tot, l ? .2 : .05)); groups.push([`v${k}_lod${l}`, ps]); console.log(' ', name, k, l, ps.map(tris).join()); }); k++; });
  replaceScene(doc, groups); await finish(doc, name, tex);
}
// ---------- car ----------
if (!only || only.includes('car')) { isCar = true;
  const doc = await io.read(CAR); const root = doc.getRoot(); const buf = root.listBuffers()[0];
  // game frame: -Z forward, +X right, +Y up, origin on the ground midway between the axles
  const G = mul([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1], T(0, 0, -.0875)); const by = {}; const pivots = {};
  const nodes = {}; for (const c of root.listScenes()[0].listChildren()) walk(c, n => nodes[n.getName()] = nodes[n.getName()] || n);
  const add = (g, p, M) => { (by[g] ||= []).push(bake(doc, p, M)); };
  const FIX = { InteriorCage: 'Trim', '': 'Trim' };
  const isIn = (n, re) => { for (let q = n; q && q.getName; q = q.getParentNode()) if (re.test(q.getName())) return true; return false; };
  const wheelOf = n => { for (let q = n; q; q = q.getParentNode()) if (/^Wheel(Front|Rear)[LR]$/.test(q.getName())) return q; };
  for (const c of root.listScenes()[0].listChildren()) walk(c, n => { const m = n.getMesh(); if (!m) return; const nm = n.getName(), w = wheelOf(n);
    for (const p of m.listPrimitives()) {
      if (w) { const local = mul(inv(w.getWorldMatrix()), n.getWorldMatrix());
        // node-local frame of a wheel -> game frame. use the (unsteered) rear wheel basis for all.
        const ref = nodes['WheelRear' + w.getName().slice(-1)].getWorldMatrix().slice(); ref[12] = ref[13] = ref[14] = 0; const R = mul(mul([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1], ref), local);
        const wm = mul(G, w.getWorldMatrix()); pivots[w.getName()] = wm.slice(12, 15);
        const side = w.getName().slice(-1) === 'L' ? 'L' : 'R';
        if (/BrakePad/.test(nm)) add('Caliper' + w.getName().slice(5), p, R); else if (/Rear/.test(w.getName())) add('Wheel' + side, p, R);
      } else if (isIn(n, /^InteriorSteeringCylinder$/) && nm !== 'InteriorSteeringCylinder') add('SteeringWheel', p, mul(G, n.getWorldMatrix()));
      else add(/Glass/.test(p.getMaterial()?.getName() || '') ? 'Glass' : 'Body', p, mul(G, n.getWorldMatrix()));
    } });
  const st = mul(G, nodes.InteriorSteeringCylinder.getWorldMatrix()); console.log('pivots', JSON.stringify(pivots), 'steer', st.map(v => +v.toFixed(3)).join());
  const cap = { Body: 1e9 }; const groups = [], lo = [];
  const merge = ps => { const o = {}; for (const p of ps) { const k = p.getMaterial()?.getName() || 'Trim'; (o[k] ||= []).push(p); } return Object.values(o).map(a => a.length > 1 ? joinPrimitives(a) : a[0]); };
  // joinPrimitives needs one shared material object
  const trim = doc.createMaterial('Trim').setBaseColorFactor([.012, .012, .013, 1]).setRoughnessFactor(.75).setMetallicFactor(0).setOcclusionTexture(root.listMaterials().find(m => !m.getName()).getOcclusionTexture());
  trim.getOcclusionTextureInfo().setTexCoord(1);
  root.listMaterials().forEach(m => { if (/^(Mechanical)$/.test(m.getName())) return; m.setEmissiveTexture(/Dash/.test(m.getName()) ? m.getEmissiveTexture() : null); });
  root.listMaterials().forEach(m => m.listExtensions().forEach(e => m.setExtension(e.extensionName, null)));
  const caliper = root.listMaterials().find(m => m.getName() === 'Brake');
  const nmOf = m => m?.getName();
  for (const [g, list] of Object.entries(by)) {
    for (const p of list) { const n = nmOf(p.getMaterial()); if (!n) p.setMaterial(trim); 
      if (tris(p) > 20000) simp(p, 2500, .01); }
    let hi = merge(list); hi = hi.map(p => nmOf(p.getMaterial()) === 'Rim1' ? simp(p, 6000, .004) : p);
    groups.push([g, hi]);
    const tgt = { Body: 9000, Glass: 900, WheelL: 1000, WheelR: 1000, SteeringWheel: 0 }[g]; if (tgt === undefined || !tgt) continue;
    const src = hi.map(p => { const q = bake(doc, p, T(0, 0, 0)); return q; }).filter(p => !/Hardware|Floormat|Dashboard|Interior 2|Mechanical/.test(nmOf(p.getMaterial()))); const tot = src.reduce((a, p) => a + tris(p), 0);
    src.forEach(p => simp(p, Math.max(120, tgt * tris(p) / tot), .08)); groups.push([g + '_lo', src]);
  }
  for (const [g, ps] of groups) console.log('  ', g, ps.map(p => `${nmOf(p.getMaterial())}:${tris(p)}`).join(' '));
  replaceScene(doc, groups); await finish(doc, 'car', 1024);
}
