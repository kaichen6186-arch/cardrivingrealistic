// Regression: ordinary step steer must not spin with Sport/Off-style assists.
import { rolldown } from 'rolldown';
import fs from 'fs'; import path from 'path';
const root = path.resolve(import.meta.dirname, '../..');
fs.writeFileSync('/tmp/stability-entry.js', `export * from '${root}/src/car/physics.js'; export * from '${root}/src/input.js'; export * from '${root}/src/world/data.js'; export * as THREE from 'three';`);
const b = await rolldown({ input: '/tmp/stability-entry.js', platform: 'node', resolve: { modules: [root + '/node_modules'] }, transform: { define: { 'import.meta.env.BASE_URL': '"/"' } } });
await b.write({ file: '/tmp/stability-bundle.mjs', format: 'esm' });
globalThis.addEventListener = () => {}; Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const P = await import('/tmp/stability-bundle.mjs'), V = P.THREE.Vector3;
let failed = 0;
for (const k of [0, 1, 2, 3]) for (const v of [20, 35, 50, 65]) {
  const c = new P.Car(k), I = new P.Input(); c.esc = false; c.tc = false;
  c.p.set(0, 300.5, 0); c.collide = () => {};
  c.prepGround = function () { const e = this.R.makeRotationFromQuaternion(this.q).elements; for (const w of this.wheels) { w.gx = this.p.x + e[0] * w.x + e[8] * w.z; w.gz = this.p.z + e[2] * w.x + e[10] * w.z; w.gy = 300; w.n.set(0, 1, 0); w.type = 0; } };
  c.v.set(0, 0, -v); c.wheels.forEach(w => { w.om = v / c.S.R[1]; }); c.gear = v > 45 ? 6 : 4; c.om = v / c.S.R[1] * c.S.final * c.S.gears[c.gear];
  let maxBeta = 0, minUp = 1;
  for (let i = 0; i < 60 * 10; i++) { I.k = { KeyD: true }; I.update(1 / 60, c); c.input.throttle = Math.max(0, Math.min(1, (v - c.speed) * .4 + .15)); c.input.brake = 0; c.frame(1 / 60); maxBeta = Math.max(maxBeta, Math.abs(c.beta)); minUp = Math.min(minUp, new V(0, 1, 0).applyQuaternion(c.q).y); }
  const ok = maxBeta < .35 && minUp > .75;
  console.log(`${P.CARS[k].name} ${Math.round(v * 3.6)} km/h: max body slip ${(maxBeta * 57.2958).toFixed(1)}°, min up ${minUp.toFixed(2)} ${ok ? 'OK' : 'FAIL'}`);
  if (!ok) failed = 1;
}
// Flat mode must be a real physics surface, not just a rendered plane.
P.W.flat = true; const flat = new P.Car(1); flat.place(0, 0);
const flatOK = P.height(123, -456) === 0 && P.ground(123, -456, {}, -1).y === 0 && flat.road.i === -1;
for (let i = 0; i < 120; i++) { flat.input.throttle = .7; flat.frame(1 / 60); }
const flatDriveOK = flatOK && Number.isFinite(flat.p.y) && Math.abs(flat.p.y - flat.S.cg) < .3 && flat.speed > 1;
console.log(`flat plane: height/ground ${flatOK ? 'OK' : 'FAIL'}, driving ${flatDriveOK ? 'OK' : 'FAIL'}`); if (!flatDriveOK) failed = 1;
process.exit(failed);
