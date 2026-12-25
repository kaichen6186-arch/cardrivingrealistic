// Real-map free-drive regression: AI drives from the line through LapTimer.
import { rolldown } from 'rolldown'; import fs from 'fs'; import path from 'path'; import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '../..'), tmp = '/tmp/free-lap-bundle.mjs';
fs.writeFileSync('/tmp/free-lap-entry.js', `export * from '${root}/src/car/physics.js'; export * from '${root}/src/world/data.js'; export * as AI from '${root}/src/car/driver.js'; export * as L from '${root}/src/lap.js'; export * as THREE from 'three';`);
const b = await rolldown({ input: '/tmp/free-lap-entry.js', platform: 'node', resolve: { modules: [root + '/node_modules'] }, transform: { define: { 'import.meta.env.BASE_URL': '"/"' } } }); await b.write({ file: tmp, format: 'esm' });
globalThis.fetch = async u => { const d = fs.readFileSync(root + '/public' + u); return { json: async () => JSON.parse(d), arrayBuffer: async () => d.buffer.slice(d.byteOffset, d.byteOffset + d.length) }; };
globalThis.Image = class { set src(v) { this.width = this.height = 1024; setTimeout(() => this.onload(), 0); } };
globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ width: 1024, data: new Uint8ClampedArray(1024 * 1024 * 4) }) }) }) };
const P = await import(tmp); await P.loadWorld();
const car = new P.Car(0); car.place(P.L.FREE_START_INDEX, -2);
const timer = new P.L.LapTimer(P.W.road, { startIndex: P.L.FREE_START_INDEX }), driver = new P.AI.Driver(.93, null, car.S);
let started = false, finished = null, invalid = 0, frames = 0;
for (; frames < 400 * 60; frames++) {
  driver.drive(car, 1 / 60); car.frame(1 / 60);
  const driving = car.input.throttle > .04 || car.input.brake > .04 || Math.abs(car.speed) > .12 || car.v.length() > .12;
  const event = timer.update(1 / 60, P.L.poseOf(car), driving);
  if (event?.type === 'start') started = true;
  if (event?.type === 'invalid') invalid++;
  if (event?.type === 'lap') { finished = event; break; }
}
assert(started, 'driving starts the free-drive timer');
assert(finished, `real-map lap did not finish (invalid crossings: ${invalid})`);
assert.equal(invalid, 0, 'a clean AI lap must not cross the line early or backwards');
const ghostSamples = new P.L.GhostTrack(finished.track).count;
assert(finished.time > 100 && ghostSamples > 100, 'lap time and ghost samples are recorded');
console.log(`free-drive real-map lap: ${finished.time.toFixed(2)} s, ${ghostSamples} ghost samples, ${invalid} invalid crossings`);
