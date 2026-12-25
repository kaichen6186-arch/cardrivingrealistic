import assert from 'node:assert/strict';
import { LapTimer, GhostTrack, FREE_START_INDEX, makeStartLine, lineCrossing, poseOf } from '../../src/lap.js';

const road = { n: 100, ds: 1.25, L: 125, x: new Float32Array(100), z: new Float32Array(100), tx: new Float32Array(100), tz: new Float32Array(100), nx: new Float32Array(100), nz: new Float32Array(100) };
for (let i = 0; i < road.n; i++) { road.x[i] = 0; road.z[i] = 0; road.tx[i] = 1; road.tz[i] = 0; road.nx[i] = 0; road.nz[i] = 1; }
const pose = (x, z, i = FREE_START_INDEX) => { const p = [x, 0, z, 0, 0, 0, 1]; p.road = { i }; return p; };
const line = makeStartLine(road, FREE_START_INDEX);
assert(lineCrossing(pose(-1, 0), pose(1, 0), line)?.forward, 'forward line crossing is detected');
assert.equal(lineCrossing(pose(1, 0), pose(-1, 0), line)?.forward, false, 'reverse crossing has the opposite direction');

// Steering alone is not driving; the first throttle/motion starts at zero.
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX });
  timer.update(.1, pose(0, 0), false);
  assert.equal(timer.running, false); assert.equal(timer.time, 0);
  assert.equal(timer.update(.1, pose(0, 0), true)?.type, 'start');
  assert.equal(timer.running, true); assert.equal(timer.time, 0);
  timer.update(.1, pose(1, 0, FREE_START_INDEX + 1), false);
  assert.ok(timer.time > 0, 'timer advances after driving starts');
}

// A complete forward circuit produces a timestamped recording and starts the next lap.
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX, minProgress: .75, minTravel: .5 });
  const steps = 160, radius = 20, start = FREE_START_INDEX;
  timer.update(.1, pose(0, 0, start), true);
  let event = null;
  for (let k = 1; k <= steps; k++) {
    const a = -Math.PI / 2 + k / steps * Math.PI * 2;
    const x = radius * Math.cos(a), z = 20 + radius * Math.sin(a);
    const i = (start + Math.floor(k / steps * road.n)) % road.n;
    event = timer.update(.1, pose(x, z, i), false) || event;
  }
  assert.equal(event?.type, 'lap', 'forward crossing after a circuit completes a lap');
  assert.ok(event.time > 10, 'lap uses elapsed driving time');
  assert.ok(event.track.samples.length >= 8, 'ghost contains multiple samples');
  assert.equal(timer.running, true); assert.equal(timer.time, 0, 'next lap starts at the finish');
  assert.equal(timer.track.count, 1, 'next lap has a fresh recording');
  const replay = new GhostTrack(event.track);
  const middle = replay.at(event.time * .5);
  assert(middle && middle.p.length === 3 && middle.q.length === 4, 'saved ghost can be replayed');
  assert.equal(replay.at(event.time + 1), null, 'ghost does not replay beyond its lap');
}

// Returning before the circuit is not a valid lap, and a reverse crossing is rejected.
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX });
  timer.update(.1, pose(0, 0), true);
  for (const p of [pose(20, 0, 30), pose(20, 20, 35), pose(-1, 20, 40), pose(-1, 0, 45), pose(1, 0, 46)]) {
    var event = timer.update(.1, p, false);
  }
  assert.equal(event?.type, 'invalid'); assert.equal(event.reason, 'incomplete');
  assert.equal(timer.time, 0); assert.equal(timer.track.count, 1);
}
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX });
  timer.update(.1, pose(0, 0), true);
  timer.update(.1, pose(20, 0, FREE_START_INDEX + 10), false);
  const event = timer.update(.1, pose(-1, 0, FREE_START_INDEX - 1), false);
  assert.equal(event?.type, 'invalid'); assert.equal(event.reason, 'reverse');
  assert.equal(timer.time, 0); assert.equal(timer.track.count, 1);
}

// Timestamped tracks interpolate positions and quaternions, including q/-q continuity.
{
  const track = new GhostTrack(); track.add(0, [0, 0, 0, 0, 0, 0, 1]); track.add(1, [10, 2, 4, 0, 0, 0, -1]);
  const p = track.at(.5); assert.deepEqual(p.p, [5, 1, 2]); assert.equal(Math.hypot(...p.q), 1);
  const copy = new GhostTrack(track.toJSON()); assert.deepEqual(copy.at(.5).p, p.p);
}

// The 10 Hz recorder must not lose a frame to binary floating-point rounding.
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX });
  timer.update(1 / 60, pose(0, 0), true);
  for (let k = 0; k < 6; k++) timer.update(1 / 60, pose(0, 0), false);
  assert.equal(timer.track.count, 2); assert.ok(Math.abs(timer.track.samples[1].t - .1) < 1e-8);
}

// A large maximum must not hide a lap that was subsequently reversed.
{
  const timer = new LapTimer(road, { startIndex: FREE_START_INDEX, minProgress: .75, minTravel: .5 });
  timer.update(.1, pose(0, 0, FREE_START_INDEX), true);
  for (let k = 1; k <= 80; k++) timer.update(.1, pose(k, 0, (FREE_START_INDEX + k) % road.n), false);
  for (let k = 1; k <= 50; k++) timer.update(.1, pose(100, 100, (FREE_START_INDEX + 80 - k + road.n) % road.n), false);
  timer.update(.1, pose(-1, 100, 49), false);
  timer.update(.1, pose(-1, 0, 49), false);
  const event = timer.update(.1, pose(1, 0, 50), false);
  assert.equal(event?.type, 'invalid', 'reversing most of the circuit invalidates a later forward crossing');
  assert.equal(event.reason, 'incomplete');
}

// Loading is defensive, and short/legacy tracks retain their timestamps.
{
  const track = new GhostTrack(); track.add(1, [10, 0, 0, 0, 0, 0, 1]); track.add(0, [0, 0, 0, 0, 0, 0, 1]); track.add(.5, [5, 0, 0, 0, 0, 0, 1]);
  assert.equal(track.count, 3); assert.deepEqual(track.at(.5).p, [5, 0, 0]);
  track.add(.5, [6, 0, 0, 0, 0, 0, 1]); assert.equal(track.count, 3); assert.deepEqual(track.at(.5).p, [6, 0, 0]);
  const legacy = new GhostTrack([0, 0, 0, 0, 0, 0, 1, 10, 0, 0, 0, 0, 0, 1]);
  assert.equal(legacy.count, 2); assert.deepEqual(legacy.at(.05).p, [5, 0, 0]);
  const objects = new GhostTrack({ samples: [{ t: 0, p: [0, 0, 0], q: [0, 0, 0, 1] }, { t: 1, p: [10, 0, 0], q: [0, 0, 0, 1] }] });
  assert.equal(objects.count, 2); assert.deepEqual(objects.at(.5).p, [5, 0, 0]);
  assert.doesNotThrow(() => new GhostTrack(null)); assert.equal(new GhostTrack({ samples: [null, { t: NaN, p: [0, 0, 0], q: [0, 0, 0, 1] }, { t: 0, p: [0, 0, 0], q: [0, 0, 0, 0] }] }).count, 0);
  const seven = new GhostTrack(); for (let k = 0; k < 7; k++) seven.add(k, [k, 0, 0, 0, 0, 0, 1]);
  const roundTrip = new GhostTrack(seven.toJSON()); assert.equal(roundTrip.count, 7); assert.deepEqual(roundTrip.at(3).p, [3, 0, 0]);
}

console.log('lap timer and ghost regressions: OK');
