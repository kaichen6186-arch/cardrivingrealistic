// Converts the vinish.dev "Wedge Supercar" (CC BY 4.0) into the node and material layout that
// src/car/model.js expects for the Hayate slot. Run from a folder where @gltf-transform/core is installed:
//   npm i --no-save @gltf-transform/core@4 && node tools/prep_wedge.mjs public/assets/models/wedge-supercar.glb public/assets/models/hayate.glb
//
// What it does:
// - bakes node transforms into vertices, rotates the car 180 degrees about Y (vinish models face +Z, the game faces -Z),
//   and centres the car on the midpoint of the two axles so the origin is the wheelbase centre;
// - centres every wheel (and its red caliper) on its own origin, since the game places the hub itself;
// - splits Body/Glass, moves red calipers to fixed caliper nodes, and names nodes Body, Glass, WheelFL/FR/RL/RR,
//   SteeringWheel, CaliperFront/RearL/R; adds *_lo copies (same geometry) for the LOD code path;
// - renames materials to the names the game's material table understands (unknown names fall back to Trim);
// - prints the measurements used for the physics and camera anchors.
import { NodeIO } from '@gltf-transform/core';

const [src, dst] = process.argv.slice(2);
if (!src || !dst) throw new Error('usage: prep_wedge.mjs <in.glb> <out.glb>');
const io = new NodeIO();
const doc = await io.read(src);
const root = doc.getRoot();
const scene = root.listScenes()[0];

for (const n of root.listNodes()) if (n.getScale().some(v => Math.abs(v - 1) > 1e-6)) throw new Error('non-unit scale on ' + n.getName());
const qrot = (v, q) => { const [x, y, z, w] = q; const cx = y * v[2] - z * v[1], cy = z * v[0] - x * v[2], cz = x * v[1] - y * v[0]; const tx = 2 * cx, ty = 2 * cy, tz = 2 * cz; return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]; };
const nodeQ = n => n.getRotation();
const parentOf = new Map();
for (const n of root.listNodes()) for (const c of n.listChildren()) parentOf.set(c, n);
const worldT = n => { let t = [0, 0, 0], p = n; while (p) { const q = p.getTranslation(); t = [t[0] + q[0], t[1] + q[1], t[2] + q[2]]; p = parentOf.get(p); } return t; };

const byName = Object.fromEntries(root.listNodes().filter(n => n.getMesh()).map(n => [n.getName(), n]));
const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
const W = Object.fromEntries(wheelNames.map(k => [k, worldT(byName[k])]));
const zFront = (W.Wheel_FL[2] + W.Wheel_FR[2]) / 2, zRear = (W.Wheel_RL[2] + W.Wheel_RR[2]) / 2, cz = (zFront + zRear) / 2;
const wheelbase = zFront - zRear;
console.log('wheelbase', wheelbase.toFixed(3), 'centre z shift', cz.toFixed(3));

// vinish -> game frame: rotate 180 about Y, origin at the wheelbase centre
const R = ([x, y, z]) => [-x, y, -z];
const applyVec = (arr, stride, offset, fn) => { for (let i = 0; i < arr.length; i += stride) { const v = fn([arr[i], arr[i + 1], arr[i + 2]]); arr[i] = v[0]; arr[i + 1] = v[1]; arr[i + 2] = v[2]; } };

const seen = new Set();
// geometry is local to its node: rotate by the node quaternion q, translate by t (world), shift, then flip to the game frame
const bake = (prim, t, shift, q) => {
  for (const sem of ['POSITION', 'NORMAL', 'TANGENT']) {
    const a = prim.getAttribute(sem); if (!a || seen.has(a)) continue; seen.add(a);
    const arr = a.getArray(); const stride = sem === 'TANGENT' ? 4 : 3;
    if (sem === 'POSITION') applyVec(arr, stride, 0, v => { const r = qrot(v, q); return R([r[0] + t[0] - shift[0], r[1] + t[1] - shift[1], r[2] + t[2] - shift[2]]); });
    else applyVec(arr, stride, 0, v => R(qrot(v, q)));
    a.setArray(arr);
  }
};

const bodyNode = byName.Body, steerNode = byName.Steering_Wheel;
const shift0 = [0, 0, cz];
const bodyPrims = bodyNode.getMesh().listPrimitives();
for (const p of bodyPrims) bake(p, worldT(bodyNode), shift0, nodeQ(bodyNode));
for (const p of steerNode.getMesh().listPrimitives()) bake(p, worldT(steerNode), shift0, nodeQ(steerNode));

// wheels: centre each on its own origin, then rotate (the hub places it)
const wheelInfo = {};
for (const k of wheelNames) {
  const node = byName[k], w = W[k];
  const prims = node.getMesh().listPrimitives();
  const front = w[2] > 0, side = w[0] > 0 ? 'L' : 'R';
  wheelInfo[k] = { front, side, prims };
  for (const p of prims) bake(p, [0, 0, 0], [0, 0, 0], nodeQ(node)); // wheel geometry is local to its node origin
}

// Build the per-wheel meshes. Wheel prims stay on the wheel, red-caliper prims move to a fixed caliper node.
const outNodes = [];
const mkNode = (name, prims) => { const m = doc.createMesh(name); for (const p of prims) m.addPrimitive(p); const n = doc.createNode(name).setMesh(m); scene.addChild(n); outNodes.push(n); return n; };

const MAT = {
  Paint_Silver: 'Paint 1 Carmine', Gap: 'Trim', Arch: 'Trim', Under: 'Trim', Seal: 'Rubber', Plastic: 'Trim', Piano: 'Gloss',
  Wiper: 'Mech', Glass: 'Glass', Frit: 'Trim', Chrome: 'Chrome', Alu: 'Metal', Gold: 'Rim2', Steel: 'Metal', Bolt: 'Hardware',
  Cast: 'Rim2', Exhaust: 'Metal', Chassis: 'Mech', Spring: 'Mech', Damper: 'Mech', Alloy_Dark: 'Rim1', Alloy_Black: 'Rim1',
  Cap: 'Hardware', Disc: 'Disc', Disc_Hat: 'Disc', Pad: 'Caliper', Caliper_Red: 'Caliper', Dark: 'Trim', Tyre: 'Tiretread',
  Tread_Sport: 'Tiretread', Sidewall: 'Tireside', Lens: 'Headlight', Lens_Red: 'Tail', Lamp_Black: 'Trim', Lamp_Wall: 'Trim',
  Lamp_RedDark: 'Tail', LED_Red: 'Tail', LED: 'Headlight', Projector: 'Headlight', Reflector: 'Trim', Grille_Frame: 'Gloss',
  Mesh_Hex: 'Mesh', Carbon: 'Carbon', Mirror: 'Mirror', Mirror_Case: 'Gloss', Plate: 'License', Plate_Back: 'Trim', Trim: 'Trim',
  Skin: 'Interior', Carpet: 'Floormat', Headliner_Dark: 'Interior', Seat: 'Leather', Seat_Insert: 'LeatherHi', Screens: 'Screen',
  Screen_Edge: 'Trim', Speaker: 'Mech', Belt: 'Interior', Belt_Red: 'Leather', Pedal: 'Metal',
};
const unmapped = new Set();
const matName = p => { const m = p.getMaterial(); return m ? m.getName() : ''; };

// body: move glass prims out to a Glass node
const glassPrims = bodyPrims.filter(p => matName(p) === 'Glass');
for (const p of glassPrims) bodyNode.getMesh().removePrimitive(p);
const bodyMeshPrims = bodyNode.getMesh().listPrimitives();
bodyNode.setName('Body');
const glassNode = mkNode('Glass', glassPrims);
const bodyLo = mkNode('Body_lo', bodyMeshPrims), glassLo = mkNode('Glass_lo', glassPrims);
const steerOut = steerNode; steerOut.setName('SteeringWheel');

for (const k of wheelNames) {
  const { front, side, prims } = wheelInfo[k];
  const tag = (front ? 'F' : 'R') + side;
  const wheelPrims = prims.filter(p => matName(p) !== 'Caliper_Red');
  const calPrims = prims.filter(p => matName(p) === 'Caliper_Red');
  // the source shares one mesh between mirrored wheels; give each wheel node its own mesh (the right-hand
  // wheels share the left-hand geometry, which is symmetric, so this is the same tyre and rim)
  const wn = byName[k], wm = doc.createMesh('Wheel' + tag);
  for (const p of wheelPrims) wm.addPrimitive(p);
  wn.setMesh(wm);
  wn.setName('Wheel' + tag);
  wheelInfo[k].node = wn;
  if (calPrims.length) { const cn = mkNode('Caliper' + (front ? 'Front' : 'Rear') + side, calPrims); wheelInfo[k].cal = cn; }
  mkNode('Wheel' + tag + '_lo', wheelPrims);
}

// rename materials (every primitive in the file)
for (const m of root.listMaterials()) {
  const nm = m.getName(), to = MAT[nm];
  if (!to) unmapped.add(nm);
  m.setName(to ?? 'Trim');
}
const usedNames = new Set(); for (const m of root.listMaterials()) usedNames.add(m.getName());
// (Material names only need to exist in the game's table; the loader keys parts by material name.)

// drop meshes no node uses any more (the shared source wheel mesh)
for (const m of root.listMeshes()) if (!m.listParents().some(q => q.propertyType === 'Node')) m.dispose();

// clear the baked translations on the mesh nodes (geometry already sits in place)
// and name every mesh after its node: the loader files each part under its mesh name
for (const n of root.listNodes()) if (n.getMesh()) { n.setTranslation([0, 0, 0]); n.getMesh().setName(n.getName()); }

await io.write(dst, doc);
console.log('wrote', dst);
console.log('unmapped materials (-> Trim):', [...unmapped].join(', ') || 'none');

// ---- measurements for physics/camera anchors (game frame, metres) ----
const bboxOf = (prims) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of prims) { const a = p.getAttribute('POSITION'); const arr = a.getArray(); for (let i = 0; i < arr.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], arr[i + c]); mx[c] = Math.max(mx[c], arr[i + c]); } } return { mn: mn.map(v => +v.toFixed(3)), mx: mx.map(v => +v.toFixed(3)) }; };
const out = doc.getRoot().listNodes().filter(n => n.getMesh()).map(n => ({ name: n.getName(), ...bboxOf(n.getMesh().listPrimitives()) }));
for (const o of out) console.log(JSON.stringify(o));
const lightPrims = (names) => doc.getRoot().listNodes().filter(n => n.getMesh()).flatMap(n => n.getMesh().listPrimitives().filter(p => names.includes(matName(p))));
console.log('headlight bbox', JSON.stringify(bboxOf(lightPrims(['Headlight']))));
console.log('tail bbox', JSON.stringify(bboxOf(lightPrims(['Tail']))));
console.log('glass bbox', JSON.stringify(bboxOf(glassPrims)));
console.log('steering wheel centre (game frame)', JSON.stringify(bboxOf(steerOut.getMesh().listPrimitives())));
console.log('wheelbase', wheelbase.toFixed(3));
