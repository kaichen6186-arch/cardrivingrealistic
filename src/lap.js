// Free-drive lap timing and ghost replay. This module deliberately has no
// renderer or DOM dependencies so the state machine can be regression tested.
export const GHOST_HZ = 10;
export const FREE_START_INDEX = 20;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const finite = Number.isFinite;
const validPose = p => {
  if (!Array.isArray(p) || p.length < 7 || !Array.from(p.slice(0, 7)).every(finite)) return false;
  const length = Math.hypot(...p.slice(3, 7));
  return Number.isFinite(length) && length >= 1e-8;
};
const copyPose = p => {
  const out = p.slice(0, 7);
  if (p.road) out.road = p.road;
  return out;
};

/** Interpolated physics pose in the same seven-number layout as the car model. */
export function poseOf(car) {
  const out = [car.rp.x, car.rp.y, car.rp.z, car.rq.x, car.rq.y, car.rq.z, car.rq.w];
  if (car.road) out.road = car.road;
  return out;
}

export function interpolatePose(a, b, f) {
  f = clamp(f, 0, 1);
  const out = new Array(7);
  for (let k = 0; k < 3; k++) out[k] = a[k] + (b[k] - a[k]) * f;
  // Quaternion nlerp is sufficient for the small intervals between 10 Hz samples.
  // Keep the shortest arc when adjacent recordings cross the q/-q boundary.
  let dot = 0; for (let k = 0; k < 4; k++) dot += a[k + 3] * b[k + 3];
  const sign = dot < 0 ? -1 : 1;
  let length = 0;
  for (let k = 0; k < 4; k++) { out[k + 3] = a[k + 3] + (b[k + 3] * sign - a[k + 3]) * f; length += out[k + 3] ** 2; }
  length = Math.sqrt(length) || 1;
  for (let k = 0; k < 4; k++) out[k + 3] /= length;
  return out;
}

export function makeStartLine(road, index = FREE_START_INDEX, halfWidth = 7) {
  const n = road.n, i = ((index % n) + n) % n;
  return {
    x: road.x[i], z: road.z[i], tx: road.tx[i], tz: road.tz[i], nx: road.nx[i], nz: road.nz[i],
    ax: road.x[i] - road.nx[i] * halfWidth, az: road.z[i] - road.nz[i] * halfWidth,
    bx: road.x[i] + road.nx[i] * halfWidth, bz: road.z[i] + road.nz[i] * halfWidth,
  };
}

/** Segment/segment intersection, including the direction of travel over the line. */
export function lineCrossing(a, b, line) {
  const dx = b[0] - a[0], dz = b[2] - a[2], ex = line.bx - line.ax, ez = line.bz - line.az;
  const den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-8 || Math.hypot(dx, dz) < 1e-5) return null;
  const qx = line.ax - a[0], qz = line.az - a[2];
  const t = (qx * ez - qz * ex) / den, u = (qx * dz - qz * dx) / den;
  if (t <= 1e-5 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return { t: clamp(t, 0, 1), u: clamp(u, 0, 1), forward: dx * line.tx + dz * line.tz > 0 };
}

function sample(t, p, q) {
  if (!finite(t) || t < 0 || !Array.isArray(p) || p.length < 3 || !Array.isArray(q) || q.length < 4) return null;
  const values = [...p.slice(0, 3), ...q.slice(0, 4)];
  if (!values.every(finite)) return null;
  const length = Math.hypot(...q.slice(0, 4));
  if (!finite(length) || length < 1e-8) return null;
  return { t, p: p.slice(0, 3), q: q.slice(0, 4).map(v => v / length) };
}

/** A timestamped, serialisable ghost track. Legacy 7-value/10 Hz data is accepted too. */
export class GhostTrack {
  constructor(data = null) {
    this.samples = [];
    if (data) this.load(data);
  }
  load(data) {
    this.samples = [];
    if (!data) return this;
    const rows = [];
    const flat = (a, stride, timed) => {
      if (!a.length || a.length % stride) return;
      for (let i = 0; i < a.length; i += stride) rows.push(timed
        ? { t: a[i], p: a.slice(i + 1, i + 4), q: a.slice(i + 4, i + 8) }
        : { t: i / stride / GHOST_HZ, p: a.slice(i, i + 3), q: a.slice(i + 3, i + 7) });
    };
    if (Array.isArray(data)) {
      // Older builds stored x,y,z,qx,qy,qz,qw at a fixed 10 Hz. The object
      // format below is unambiguous; retain the old seven-value representation.
      if (data.length % 7 === 0) flat(data, 7, false);
      else if (data.length % 8 === 0) flat(data, 8, true);
    } else if (typeof data === 'object' && Array.isArray(data.samples)) {
      const a = data.samples;
      if (typeof a[0] === 'number') flat(a, 8, true);
      else for (const s of a) {
        if (Array.isArray(s) && s.length >= 8) rows.push({ t: s[0], p: s.slice(1, 4), q: s.slice(4, 8) });
        else if (s && Array.isArray(s.p) && Array.isArray(s.q)) rows.push({ t: +s.t, p: s.p, q: s.q });
      }
    }
    for (const row of rows) {
      const s = sample(row.t, row.p, row.q);
      if (s) this.samples.push(s);
    }
    this.samples.sort((a, b) => a.t - b.t);
    // Duplicate timestamps make interpolation ambiguous. Keep the last sample.
    this.samples = this.samples.filter((s, i, a) => i === a.length - 1 || Math.abs(s.t - a[i + 1].t) >= 1e-7);
    return this;
  }
  add(t, pose) {
    if (!validPose(pose)) return;
    const s = sample(t, pose.slice(0, 3), pose.slice(3, 7));
    if (!s) return;
    const a = this.samples, last = a.at(-1);
    // Recording is normally append-only; avoid scanning/sorting the whole lap.
    if (!last || last.t <= t) {
      if (last && Math.abs(last.t - t) < 1e-7) a[a.length - 1] = s;
      else a.push(s);
      return;
    }
    let lo = 0, hi = a.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t < t) lo = m + 1; else hi = m; }
    if (lo < a.length && Math.abs(a[lo].t - t) < 1e-7) a[lo] = s;
    else a.splice(lo, 0, s);
  }
  get duration() { return this.samples.length ? this.samples.at(-1).t : 0; }
  get count() { return this.samples.length; }
  toJSON() {
    const data = [];
    for (const s of this.samples) data.push(s.t, s.p[0], s.p[1], s.p[2], s.q[0], s.q[1], s.q[2], s.q[3]);
    return { v: 1, sampleHz: GHOST_HZ, duration: this.duration, samples: data };
  }
  at(time) {
    const s = this.samples;
    if (!s.length || !finite(time) || time < s[0].t || time > this.duration + .15) return null;
    const pose = x => ({ p: x.p.slice(), q: x.q.slice(), done: false });
    if (time <= s[0].t) return pose(s[0]);
    if (time >= this.duration) return { ...pose(s.at(-1)), done: true };
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= time) lo = m; else hi = m; }
    const a = s[lo], b = s[hi], f = (time - a.t) / Math.max(1e-6, b.t - a.t);
    const p = interpolatePose([...a.p, ...a.q], [...b.p, ...b.q], f);
    return { p: p.slice(0, 3), q: p.slice(3), done: false };
  }
}

/**
 * A lap starts on the first throttle/brake/motion, not on the first line wrap.
 * The car starts on the line; leaving it arms the lap, and a forward crossing
 * after most of the road has been travelled completes it. A reverse or early
 * crossing starts a fresh attempt instead of saving a bogus ghost.
 */
export class LapTimer {
  constructor(road, options = {}) {
    this.road = road;
    this.startIndex = options.startIndex ?? FREE_START_INDEX;
    this.line = makeStartLine(road, this.startIndex, options.lineHalfWidth ?? 7);
    this.leaveDistance = options.leaveDistance ?? 18;
    this.minProgress = options.minProgress ?? .8;
    this.minTravel = options.minTravel ?? .55;
    this.sampleHz = Math.max(1, options.sampleHz ?? GHOST_HZ);
    this.reset(null);
  }
  reset(pose = null) {
    this.time = 0; this.running = false; this.track = new GhostTrack();
    this.lastPose = validPose(pose) ? copyPose(pose) : null; this.lastSample = 0;
    this.lastI = pose?.road?.i ?? -1; this.progress = 0; this.maxProgress = 0; this.travel = 0;
    this.left = false; this.laps = 0; this.valid = true;
  }
  get t0() { return this.running ? this.time : null; }
  get last() { return this.lastI; }
  _begin(pose) {
    this.time = 0; this.running = true; this.track = new GhostTrack(); this.track.add(0, pose);
    this.lastSample = 0; this.lastPose = copyPose(pose); this.lastI = pose.road?.i ?? this.lastI;
    this.progress = 0; this.maxProgress = 0; this.travel = 0; this.left = false; this.valid = true;
  }
  _progress(pose) {
    const i = pose.road?.i;
    if (i >= 0 && this.lastI >= 0 && this.road.n) {
      let d = i - this.lastI, n = this.road.n;
      if (d > n / 2) d -= n; else if (d < -n / 2) d += n;
      this.progress += d; this.maxProgress = Math.max(this.maxProgress, this.progress);
    }
    if (i >= 0) this.lastI = i;
  }
  _restart(pose, current) {
    // Keep the current physics pose as the previous point, but record the exact
    // line crossing as the first pose of the next attempt.
    this._begin(pose);
    this.lastPose = copyPose(current);
  }
  update(dt, pose, driving = false) {
    if (!finite(dt) || dt <= 0 || !validPose(pose)) return null;
    const current = copyPose(pose);
    if (!this.running) {
      if (!driving) { this.lastPose = current; this.lastI = pose.road?.i ?? this.lastI; return null; }
      this._begin(current);
      return { type: 'start' };
    }
    const oldTime = this.time, oldPose = this.lastPose || current;
    this.travel += Math.hypot(current[0] - oldPose[0], current[2] - oldPose[2]);
    this._progress(current);
    if (!this.left) {
      const along = (current[0] - this.line.x) * this.line.tx + (current[2] - this.line.z) * this.line.tz;
      if (along > this.leaveDistance) this.left = true;
    }
    const crossing = this.left ? lineCrossing(oldPose, current, this.line) : null;
    if (crossing) {
      const at = oldTime + dt * crossing.t, crossPose = interpolatePose(oldPose, current, crossing.t);
      if (current.road) crossPose.road = current.road;
      const roadLength = this.road.L || this.road.n * this.road.ds || 0;
      // Net progress matters: going 80% around and then reversing must not
      // satisfy the old maximum-progress check on a later forward crossing.
      const enoughProgress = this.road.n ? this.progress >= this.road.n * this.minProgress : true;
      const enoughTravel = !roadLength || this.travel >= roadLength * this.minTravel;
      if (crossing.forward && enoughProgress && enoughTravel) {
        this.track.add(at, crossPose);
        const completed = this.track.toJSON(), time = at;
        this.laps++;
        this._restart(crossPose, current);
        return { type: 'lap', time, track: completed };
      }
      const reason = !crossing.forward ? 'reverse' : 'incomplete';
      this._restart(crossPose, current);
      return { type: 'invalid', reason };
    }
    this.time = oldTime + dt;
    // Six 1/60 steps can be a few ulps below 0.1; do not accidentally drop
    // to 8.6 Hz because of floating-point accumulation.
    if (this.time - this.lastSample + 1e-9 >= 1 / this.sampleHz) { this.track.add(this.time, current); this.lastSample = this.time; }
    this.lastPose = current;
    return null;
  }
}
