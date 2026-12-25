import * as THREE from 'three';
import '@fontsource/barlow-condensed/500.css'; import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow/400.css'; import '@fontsource/barlow/500.css'; import './ui/style.css';
import { G } from './gfx/shared.js'; import { Pipeline, PRESETS } from './gfx/pipeline.js'; import { Shadows } from './gfx/shadows.js'; import { progress, setAniso } from './gfx/loaders.js';
import { loadWorld, W, nearRoad, height } from './world/data.js'; import { makeTerrain } from './world/terrain.js'; import { makeRoad } from './world/road.js'; import { makeWater } from './world/water.js'; import { makeFlatPlane } from './world/flat.js'; import { makeProps, occlusionMap } from './world/props.js'; import { makeVegetation } from './world/vegetation.js';
import { Car, CARS } from './car/physics.js'; import { loadCars, warmCars, CarModel, PAINTS } from './car/model.js'; import { PATTERNS } from './car/livery.js'; import { Driver } from './car/driver.js'; import { Effects } from './car/effects.js'; import { Audio } from './audio.js'; import { Hud, fmt } from './ui/hud.js'; import { Input } from './input.js'; import { Cam } from './camera.js'; import { PhotoMode } from './photo.js';
import { LapTimer, GhostTrack, FREE_START_INDEX, poseOf } from './lap.js';
const $ = s => document.querySelector(s), qp = new URLSearchParams(location.search), TEST = qp.has('test'), FLAT = qp.has('flat') || qp.get('mode') === 'flat' || (!qp.has('world') && (() => { try { return localStorage.getItem('kp.flat') === '1'; } catch { return false; } })());
export const Q = {
  low: { label: 'Low', scale: .62, shadow: 1024, cube: 96, faces: 1, treeFar: 85, treeStep: 8.4, grassFar: 120, grass: [[110, .42, .42, 0, 2], [130, .95, .55, 17, 1]], motionBlur: false, shq: 1, cap: 900 },
  high: { label: 'High', scale: .85, shadow: 2048, cube: 160, faces: 1, treeFar: 125, treeStep: 6.8, grassFar: 180, grass: [[175, .26, .40, 0, 2], [195, .62, .55, 17, 2]], motionBlur: true, shq: 2, cap: 1300 },
  ultra: { label: 'Ultra', scale: 1, shadow: 3072, cube: 256, faces: 2, treeFar: 165, treeStep: 6.2, grassFar: 240, grass: [[220, .22, .40, 0, 3], [270, .50, .55, 19, 2]], motionBlur: true, shq: 4, cap: 2160 },
  extreme: { label: 'Extreme', scale: 1.2, shadow: 4096, ext: [8, 46, 215], cube: 512, faces: 2, treeNear: 58, treeFar: 220, treeStep: 6, blossom: 1.5, grassFar: 240, grass: [[290, .165, .40, 0, 3], [360, .38, .55, 19, 3]], motionBlur: true, shq: 8, cap: 2592, fine: true, aniso: 16 } };
const store = {
  get: (k, d) => { try { return localStorage.getItem('kp.' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('kp.' + k, v); return true; } catch { return false; } },
  remove: k => { try { localStorage.removeItem('kp.' + k); } catch { } },
};
const bestKey = k => 'best' + k, ghostKey = k => 'ghost' + k;
const readBest = k => { const n = +store.get(bestKey(k), 0); return Number.isFinite(n) && n > 0 ? n : 0; };
const autoGfx = () => { try { const gl = document.createElement('canvas').getContext('webgl2'), e = gl.getExtension('WEBGL_debug_renderer_info'), n = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; gl.getExtension('WEBGL_lose_context')?.loseContext(); return /Intel|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Vega \d\b|Radeon\(TM\) Graphics/i.test(n) && !/Arc/i.test(n) ? 'low' : 'high'; } catch { return 'high'; } };
let gfx = qp.get('q') || store.get('gfx', '') || autoGfx(); if (!Q[gfx]) gfx = 'high'; const q = { ...Q[gfx], ...JSON.parse(store.get('gx', '{}') || '{}') };
const S = { mode: 'menu', preset: qp.get('sky') || store.get('sky', 'golden'), paint: +(qp.get('paint') ?? store.get('paint', 0)), car: +(qp.get('car') ?? store.get('car', 0)), pat: +(qp.get('pat') ?? store.get('pat', 0)), acc: +(qp.get('acc') ?? store.get('acc', 2)), aid: store.get('aid', 'std'), time: 0, lapStart: 0, paused: false, best: 0, race: null };
if (!PRESETS[S.preset]) S.preset = 'golden'; if (!PAINTS[S.paint]) S.paint = 0; if (!PAINTS[S.acc]) S.acc = 2; if (!CARS[S.car]) S.car = 0; S.damage = store.get('damage', '0') === '1'; S.fps = qp.has('fps') || store.get('fps', '0') === '1'; S.adapt = store.get('adapt', '1') !== '0'; S.vol = +store.get('vol', '1') || 0; $('#fps').hidden = !S.fps; S.ghostOn = store.get('ghost', '1') === '1'; S.best = readBest(S.car); if (!PATTERNS[S.pat]) S.pat = 0;
const canvas = $('#view'); let renderer; try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); } catch (e) { fail('This browser could not start WebGL 2. Try a current version of Chrome, Edge or Firefox with hardware acceleration on.'); throw e; }
renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false; setAniso(Math.min(q.aniso || 8, renderer.capabilities.getMaxAnisotropy())); G.uShadowQ.value = q.shq;
function fail(t) { $('#ltext').textContent = t; $('#bar').hidden = true; }
const scene = new THREE.Scene(), fx = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, .12, 30000); camera.layers.enable(2);
const g = {}; window.__g = g; Object.assign(g, { S, G, W, scene, fx, camera, renderer, THREE });
async function boot() {
  progress.cb = v => { $('#bar i').style.width = Math.round(v * 92) + '%'; }; const say = t => { $('#ltext').textContent = t; return new Promise(r => setTimeout(r, 0)); };
  W.flat = FLAT; const pipe = g.pipe = new Pipeline(renderer, scene, fx, camera, q); await Promise.all([loadWorld(), pipe.loadSkies()]); const sh = g.sh = new Shadows(renderer, q.shadow, q.ext);
  if (W.flat) {
    const plane = makeFlatPlane(); scene.add(plane); g.flat = plane; const group = () => new THREE.Group();
    g.terrain = { userData: { update() {}, updateAll() {} } }; g.road = group(); g.water = { userData: { update() {} } };
    g.props = W.props = { group: group(), colliders: new Map(), update() {} }; W.feet = []; W.occl = occlusionMap();
    const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat); black.needsUpdate = true; G.uLampMap.value = black;
    g.veg = { group: group(), grass: [], update() {}, reflect() {} };
  } else {
    await say('Laying the road'); const [terrain, road] = await Promise.all([makeTerrain(), makeRoad()]); scene.add(terrain, road); g.terrain = terrain; g.road = road;
    const water = g.water = makeWater(); scene.add(water); await say('Building the town'); const props = g.props = W.props = await makeProps(road); W.feet = props.foot; W.occl = occlusionMap(); scene.add(props.group); props.shadowMeshes.forEach(([m, c]) => c ? sh.proxy(m, c) : sh.add(m)); road.children.forEach(m => { if (m.material === road.userData.conc) sh.proxy(m, [2]); });
    await say('Planting the forest'); const veg = g.veg = await makeVegetation(renderer, q); scene.add(veg.group); veg.grass?.forEach(m => m.layers.set(2)); sh.add(...veg.casters);
  }
  await say('Preparing the cars'); await loadCars(); const car = g.car = new Car(S.car); g.fxs = new Effects(fx, camera); g.model = new CarModel(car, 2, S.paint, scene, fx, sh); g.model.setPattern(S.pat, S.acc); g.models = [g.model]; g.rivals = []; g.cam = new Cam(camera); g.input = new Input(); g.audio = new Audio(); g.audio.setVolume(S.vol); g.hud = new Hud();
  car.onShift = d => g.audio.shift(d, car.boost); await pipe.setPreset(S.preset); aids(); resize(); addEventListener('resize', resize); car.place(+(qp.get('i') ?? 62), +(qp.get('t') ?? -2)); car.frame(.02);
  await say('Compiling shaders'); progress.cb = null; $('#bar i').style.width = '96%'; if (!TEST) { try { renderer.setRenderTarget(pipe.A); await renderer.compileAsync(scene, camera); renderer.setRenderTarget(pipe.C); await renderer.compileAsync(fx, camera); await warmCars(renderer, scene, camera, pipe.A, pipe.C); } catch (e) { console.warn(e); } }
  g.photo = new PhotoMode(g); ui(); if (TEST) { $('#menu').classList.add('off'); $('#menu').classList.remove('load'); g.ready = true; return; } frame(performance.now()); $('#menu').classList.remove('load'); $('#loader').hidden = true; showPanel('setup'); $('#b-race').focus({ preventScroll: true });
}
function resize() { const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2); renderer.setPixelRatio(1); let ow = Math.round(w * dpr), oh = Math.round(h * dpr); const k = Math.min(1, 2160 / oh); ow = Math.round(ow * k); oh = Math.round(oh * k); renderer.setSize(ow, oh, false); const s = Math.min(1, q.cap / oh) * q.scale * (g.dyn || 1); g.pipe.resize(ow, oh, Math.min(q.fine ? 1.2 : 1, Math.max(.35, s))); camera.aspect = w / h; camera.updateProjectionMatrix(); }
function aids() { const c = g.car; c.tc = S.aid !== 'off'; c.esc = S.aid === 'std'; c.absOn = true; }
// ------------------------------------------------------------ modes
const drop = m => { scene.remove(m.g); fx.remove(m.fxg); g.sh.scene.remove(m.shG); m.dispose(); };
function setCar(k) {
  const o = g.car, c = g.car = new Car(k), i = S.mode === 'free' ? FREE_START_INDEX : o.road?.i ?? 62;
  c.place(i, o.road?.t && Math.abs(o.road.t) < 4 ? o.road.t : -2); c.wet = o.wet; c.auto = o.auto; c.onShift = d => g.audio.shift(d, c.boost);
  drop(g.model); g.model = new CarModel(c, 2, S.paint, scene, fx, g.sh); g.model.setPattern(S.pat, S.acc); g.models[0] = g.model; g.pipe.prev[0] = null; aids(); c.frame(.02); g.model.update(.001, camera.position);
  S.best = readBest(k); ghostLoad();
  if (S.mode === 'free' && S.fl && !W.flat) { S.fl.reset(poseOf(c)); S.time = 0; }
}
function clearRivals() { g.rivals.forEach(r => drop(r.model)); g.rivals = []; g.models = [g.model]; }
function addRival(i, t, skill, paint, id, dir = 1) { const c = new Car((S.car + id - 2) % CARS.length); c.place(i, t, dir); const m = new CarModel(c, id, paint, scene, fx, g.sh, true); m.setPattern([0, 7, 1, 5, 6, 2, 3, 4][id % 8], (paint + 3 + id) % PAINTS.length); const r = { car: c, model: m, drv: new Driver(skill, null, c.S), prog: i, lap: 0, last: i }; c.wet = G.uWet.value > .7 ? 1 : 0; g.rivals.push(r); g.models.push(m); return r; }
// ---- best free-drive lap: timestamped recording and a translucent replay car
function lapDone(t, track) {
  const k = S.car, prev = readBest(k);
  if (!Number.isFinite(t) || t <= 0 || (prev && t >= prev)) return false;
  let rec;
  try {
    const parsed = track instanceof GhostTrack ? track : new GhostTrack(track);
    if (parsed.count < 2 || !(parsed.duration > 0)) return false;
    rec = parsed.toJSON();
  } catch { return false; }
  const oldGhost = store.get(ghostKey(k), null), encoded = JSON.stringify(rec);
  // Save the recording first. If the small best-time write fails, roll the
  // recording back instead of leaving a best time with no corresponding ghost.
  if (!store.set(ghostKey(k), encoded)) return false;
  if (!store.set(bestKey(k), String(t))) {
    if (oldGhost === null) store.remove(ghostKey(k)); else store.set(ghostKey(k), oldGhost);
    return false;
  }
  S.best = t; ghostLoad(); return true;
}
function ghostLoad() {
  if (g.ghostM) { drop(g.ghostM); g.ghostM = null; }
  g.ghost = null;
  const raw = store.get(ghostKey(S.car), '');
  if (!raw || W.flat) return;
  let data, track; try { data = JSON.parse(raw); track = new GhostTrack(data); } catch { return; }
  if (track.count < 2 || !(track.duration > 0)) return;
  const c = new Car(S.car), m = new CarModel(c, 9, S.paint, scene, fx, g.sh);
  m.setPattern(0, 0); m.U.uPaint.value.set(.08, .55, .72); m.U.uPaint2.value.set(.03, .25, .40); m.U.uPat.value = 0;
  for (const root of [m.g, m.fxg]) root.traverse(x => {
    if (!x.material) return;
    for (const mt of [].concat(x.material)) {
      mt.transparent = true; mt.opacity = .34; mt.depthWrite = false; mt.needsUpdate = true;
      if (mt.color) mt.color.set(0x8fe3ff); if (mt.emissive) mt.emissive.set(0x1d5f7a);
    }
  });
  m.shG.visible = false; m.g.visible = m.fxg.visible = false;
  g.ghostM = m; g.ghost = { c, track };
}
function ghostTick() {
  const G2 = g.ghost, m = g.ghostM; if (!m) return;
  const show = !!G2 && S.ghostOn && S.mode === 'free' && !S.paused && !W.flat && !g.photo?.active;
  m.g.visible = m.fxg.visible = show; m.shG.visible = false; if (!show) return;
  const sample = G2.track.at(S.time);
  if (!sample || sample.done) { m.g.visible = m.fxg.visible = false; return; }
  const c = G2.c; c.rp.fromArray(sample.p); c.rq.fromArray(sample.q); c.st = 0; c.input.brake = 0;
  m.update(.001, camera.position);
}
function freeTick(dt) {
  if (S.mode !== 'free' || S.race || !S.fl || W.flat) return;
  const car = g.car, driving = car.input.throttle > .04 || car.input.brake > .04 || Math.abs(car.speed) > .12 || car.v.length() > .12;
  const event = S.fl.update(dt, poseOf(car), driving); S.time = S.fl.time;
  if (event?.type === 'start') g.hud.msg('Lap timer started', '', 900);
  if (event?.type === 'lap') {
    const best = lapDone(event.time, event.track);
    g.hud.msg(fmt(event.time), best ? 'Best lap · ghost saved' : 'Lap complete', 3500);
  } else if (event?.type === 'invalid') g.hud.msg('Lap restarted', event.reason === 'reverse' ? 'Reverse crossing' : 'Incomplete circuit', 1800);
}
export function start(mode) {
  clearRivals(); S.mode = mode; S.paused = false; $('#hud').hidden = false; $('#menu').classList.add('off'); g.cam.snap = true; g.cam.yaw = null; S.time = 0; S.lapT = 0; S.fl = null; S.race = null; g.car.dmg = 0; S.warned = false;
  S.best = readBest(S.car); ghostLoad();
  if (W.flat) {
    g.car.place(0, 0); g.car.wet = G.uWet.value > .7 ? 1 : G.uWet.value * .5; aids(); g.hud.msg('Flat test plane'); g.pipe.U.uReset.value = 1; return;
  }
  const n = W.road.n, ps = PAINTS.map((_, i) => i).filter(i => i !== S.paint);
  if (mode === 'race') {
    const sk = [.955, .925, .90, .875, .85];
    for (let k = 0; k < 5; k++) addRival(20 + n - 4 - k * 5, k % 2 ? 1.9 : -1.9, sk[k], ps[k % ps.length], 3 + k);
    g.car.place(20 - 4 - 25 + n, 1.9); S.race = { state: 'grid', t: 3.6, n: 6, lap: 0, last: 20 - 29 + n, done: false }; g.hud.msg('3');
  } else {
    // Starting on the line makes the first timed lap and every later lap identical.
    g.car.place(FREE_START_INDEX, -2);
    for (let k = 0; k < 3; k++) { const r = addRival((62 + 260 + k * 900) % n, -2, .8, ps[k + 1], 3 + k); r.drv.limit = 17 + k * 4; r.cruise = true; }
    S.fl = new LapTimer(W.road, { startIndex: FREE_START_INDEX }); S.fl.reset(poseOf(g.car));
    g.hud.msg('Free drive', 'Throttle to start the lap timer', 3000);
  }
  g.car.wet = G.uWet.value > .7 ? 1 : G.uWet.value * .5; aids(); g.pipe.U.uReset.value = 1;
}
// menu panels: setup (main menu), pause (Esc), settings (its own full page from either)
// Main menu (setup), Esc half-menu (pause) and the full settings page. The settings page sits outside #menu,
// so hiding the menu for a pause never hides it. The quick-pick rows (#quick) move between the menu and the pause panel.
export const showPanel = n => {
  if (n === 'settings') { S._settingsFrom = S.mode === 'menu' ? 'setup' : 'pause'; $('#settings').hidden = false; selectTab(S._tab || 'graphics'); $('#b-sback').focus({ preventScroll: true }); return; }
  $('#settings').hidden = true;
  for (const k of ['setup', 'pause']) $('#' + k).hidden = k !== n;
  ($('#' + n)).prepend($('#quick'));
};
export function selectTab(t) { S._tab = t; document.querySelectorAll('#settings .tabs button').forEach(b => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); }); document.querySelectorAll('#settings .tab').forEach(x => { x.hidden = x.id !== 'tab-' + t; }); }
export function pause(p) { if (S.mode === 'menu') return; S.paused = p; if (!p) $('#settings').hidden = true; $('#menu').classList.toggle('off', !p); $('#hud').hidden = p; g.audio.mute(p); if (p) { showPanel('pause'); $('#b-resume').focus(); } }
const raceProg = (r, i) => { if (r.last > W.road.n * .8 && i < W.road.n * .2) r.lap++; else if (r.last < W.road.n * .2 && i > W.road.n * .8) r.lap--; r.last = i; return r.lap * W.road.n + i; };
function logic(dt) { const car = g.car, I = g.input, n = W.road.n;
  if (I.hit('KeyP')) { g.photo.enter(); I.edge.clear(); return; }
  if (I.hit('F3')) { S.fps = !S.fps; store.set('fps', S.fps ? '1' : '0'); $('#fps').hidden = !S.fps; }
  if (I.hit('Escape')) { if (!$('#settings').hidden) showPanel(S._settingsFrom || 'setup'); else pause(!S.paused); } if (S.paused || S.mode === 'menu') { I.edge.clear(); return; }
  if (I.hit('KeyC')) g.cam.next(); if (I.hit('KeyR')) { const i = S.mode === 'free' ? FREE_START_INDEX : car.road?.i >= 0 ? car.road.i : S.lastRoad || 0; car.place(i, -2); if (S.mode === 'free' && S.fl) { S.fl.reset(poseOf(car)); S.time = 0; } g.cam.snap = true; g.pipe.U.uReset.value = 1; } if (I.hit('KeyM')) { car.auto = !car.auto; g.hud.msg(car.auto ? 'Automatic gears' : 'Manual gears', '', 1100); } if (I.hit('KeyL')) S.lights = !(S.lights ?? G.uNight.value > 0); if (I.hit('KeyE') && !car.auto) car.shift(car.gear + 1); if (I.hit('KeyQ') && !car.auto) car.shift(car.gear - 1); I.edge.clear();
  I.update(dt, car); if (car.road?.i >= 0 && car.road.dist < 6) S.lastRoad = car.road.i; const R = S.race;
  if (R?.state === 'grid') { const o = Math.ceil(R.t); R.t -= dt; const m = Math.ceil(R.t); if (m !== o && m > 0) { g.hud.msg(String(m), '', 900); g.audio.tone(520); } car.input.brake = 1; car.input.steer = 0; if (R.t <= 0) { R.state = 'go'; g.hud.msg('Go', '', 1000); g.audio.tone(1040, .5, .22); } }
  g.rivals.forEach((r, k) => { if (R?.state === 'grid') { r.car.input.brake = 1; r.car.input.throttle = 0; return; } // keep clear of cars ahead, rubber-band gently
    let lim = r.cruise ? 17 + k * 4 : 0, bias = 0; for (const o of [car, ...g.rivals.map(x => x.car)]) { if (o === r.car || !(o.road?.i >= 0) || !(r.car.road?.i >= 0)) continue; let d = o.road.i - r.car.road.i; d = ((d + n / 2) % n + n) % n - n / 2; const m = d * 2; if (m > 0 && m < 9 + r.car.speed * .55) { const same = Math.abs(o.road.t - r.car.road.t) < 2.1; if (same) { if (r.cruise || m < 7) lim = Math.min(lim || 99, Math.max(3, o.speed + (m - 7) * .7)); bias = o.road.t > 0 ? -2.6 : 2.6; } } }
    r.drv.limit = lim || 0; r.drv.bias += (bias - r.drv.bias) * Math.min(1, dt * 1.6); if (r.cruise) r.drv.bias += (-2.4 - r.drv.bias) * Math.min(1, dt); r.drv.drive(r.car, dt); if (R) { const gap = (r.p || 0) - (R.p || 0); if (gap > 90) r.car.input.throttle *= .82; } if (r.car.speed < 1.5 && R) { r.stuck = (r.stuck || 0) + dt; if (r.stuck > 4) { r.car.place(r.car.road.i, -1); r.stuck = 0; } } else r.stuck = 0; });
  if (R && R.state !== 'grid') { if (!R.done) S.time += dt; const me = R.me ||= { lap: -1, last: R.last }; R.p = raceProg(me, car.road.i >= 0 ? car.road.i : me.last); g.rivals.forEach(r => { if (r.lap === 0 && r.lap0 === undefined) { r.lap = r.last > n * .8 ? -1 : 0; r.lap0 = 1; } r.p = raceProg(r, r.car.road.i); }); const pos = 1 + g.rivals.filter(r => r.p > R.p).length; if (!R.done) R.pos = pos; if (!R.done && R.p >= n + 20) { R.done = true; const b = !S.best || S.time < S.best; if (b) { S.best = S.time; store.set('best' + S.car, S.best); } g.hud.msg(['1st', '2nd', '3rd', '4th', '5th', '6th'][R.pos - 1], `${fmt(S.time)}${b ? ', your best lap' : ''}`, 7000); [660, 880, 1100].forEach((f, i) => setTimeout(() => g.audio.tone(f, .4), i * 160)); setTimeout(() => { if (S.race === R) pause(true); }, 7500); } }

}
function carCollide(a, b) { const d = b.p.clone().sub(a.p); if (d.lengthSq() > 30) return; const O = [-1.35, 0, 1.35]; for (const u of O) for (const v of O) { const p = new THREE.Vector3(0, 0, u).applyQuaternion(a.q).add(a.p), r = new THREE.Vector3(0, 0, v).applyQuaternion(b.q).add(b.p), n = p.clone().sub(r); n.y = 0; const l = n.length(), D = 1.98; if (l >= D || l < 1e-3 || Math.abs(p.y - r.y) > 1.3) continue; n.divideScalar(l); const pt = p.clone().add(r).multiplyScalar(.5), dep = (D - l) * .5; a.p.addScaledVector(n, dep * .8); b.p.addScaledVector(n, -dep * .8); const va = a.w.clone().cross(pt.clone().sub(a.p)).add(a.v), vb = b.w.clone().cross(pt.clone().sub(b.p)).add(b.v), rel = va.sub(vb), vn = rel.dot(n); if (vn < 0) { const j = -(1.15) * vn * Math.min(a.S.mass, b.S.mass) * .36; a.impulse(pt, n, j, .15, rel); b.impulse(pt, n.clone().negate(), j, .15, rel.clone().negate()); if (a === g.car) a.hits.push({ p: pt, n, v: -vn, t: rel.length() }); } } }
export function sim(dt) { const car = g.car, all = [car, ...g.rivals.map(r => r.car)]; if (S.mode === 'menu') { car.input.throttle = 0; car.input.brake = .6; } for (const c of all) c.frame(dt); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) carCollide(all[i], all[j]);
  if (S.damage) for (const h of car.hits) if (h.v > 2.5) { car.dmg = Math.min(1, car.dmg + (h.v - 2.5) * .012); if (!S.warned && car.dmg > .2) { S.warned = true; g.hud.msg('Damaged', 'Power and steering are affected', 4000); } }
  for (const h of car.hits) if (h.v > .6 || h.t > 9) { const s = Math.min(26, h.v * 4 + h.t * .16); if (h.t > 6) g.fxs.spark(h.p, h.n, car.v, s | 0); if (h.v > 1 && (S.hitT || 0) < performance.now()) { S.hitT = performance.now() + 140; g.audio.hit(h.v); g.cam.kick = Math.min(.09, (g.cam.kick || 0) + h.v * .010); g.input.rumble(h.v / 8, .6); } }
  for (const m of g.models) { m.update(dt, camera.position); if (m.car === car || camera.position.distanceTo(m.car.p) < 120) g.fxs.wheel(m.car, dt, m.cp.y * (G.uHeadOn.value > 0 ? 1 : .3)); } }
export function draw(dt) { const car = g.car, m = g.model, cp = camera.position; G.uTime.value += dt; const on = S.lights ?? (G.uNight.value > 0 || G.uRain.value > 0 || S.preset === 'morning'); G.uHeadOn.value = on ? Math.max(.10, G.uNight.value) : 0; const C = car.C, H = C.heads; G.uHeadPos.value[0].set(-H[0], H[1], H[2]).applyMatrix4(m.mw); G.uHeadPos.value[1].set(H[0], H[1], H[2]).applyMatrix4(m.mw); const e = m.mw.elements; G.uHeadDir.value.set(-e[8], -e[9] - .012, -e[10]).normalize(); G.uBrakePos.value.set(0, C.brake[0], C.brake[1], 0).applyMatrix4(m.mw); G.uBrakePos.value.w = on ? .8 + 4 * m.cp.y : m.cp.y * .5; const c = m.g.position; G.uCarPos.value.set(c.x, c.y, c.z, 1); G.uCarN.value = Math.min(6, g.models.length); g.models.slice(0, 6).forEach((x, i) => { G.uCarInv.value[i].copy(x.mw).invert(); const s = x.C.S; G.uCarBox.value[i].set(s.box[0] - .12, (s.box[2] - s.box[1]) / 2 - .13, (s.tw[0] + s.tw[1]) / 2, s.wb / 2); });
  const inside = g.cam.inside && S.mode !== 'menu'; m.glass.forEach(x => { x.visible = !inside; }); if (inside) m.dash(car.speed, car.rpm, car.thr, car.gear === 0 ? 'R' : car.gear === 1 ? 'N' : String(car.gear - 1)); g.pipe.U.uLens.value = G.uRain.value * (g.photo?.active || inside ? 0 : .8); const near = W.road, i = car.road?.i ?? -1; let pk = 0; if (i >= 0) { const f = near.flags[i] & 3, z = near.z[i], x = near.x[i]; pk = f === 3 || (z > 1100 && x < 250) || (near.y[i] > 183 && x < 150) || (x < -1200 && z > 420) ? 1 : 0; if (f === 2 || G.uRain.value) pk = 0; } g.fxs.pk.value += (pk - g.fxs.pk.value) * Math.min(1, dt * .8 + (TEST ? 1 : 0)); g.fxs.update(dt, car.v);
  camera.updateMatrixWorld(); const cw = cp.clone(), dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize(); G.uCamW.value.copy(cw); G.uCamF.value.set(dir.x, dir.z); g.veg.update(cw); g.props.update(cw); g.water.userData.update(cw); g.sh.scene.updateMatrixWorld(); renderer.info.reset(); g.sh.update(car.rp, cw, dir, g.pipe.U.uReset.value > 0); 
  const cube = car.rp.clone(); cube.y += .55; g.veg.reflect(true); g.pipe.renderCube(cube, (g.cubeInit = (g.cubeInit || 0) + 1) < (TEST ? 2 : 4) ? 6 : (g.lite ? g.cubeInit & 1 : q.faces), k => g.terrain.userData.updateAll(k)); g.veg.reflect(false); g.terrain.userData.update(camera); g.pipe.render(dt, g.models.map(x => x.mw)); }
let last = 0, slow = 0, acc = 0, fr = 0, fpsT = 0, fpsN = 0; function frame(t) { requestAnimationFrame(frame); const dt = Math.min(.1, Math.max(.001, (t - last) / 1000)); last = t; if (document.hidden) return; if (g.photo?.active) { g.photo.update(dt); if (g.photo.active) draw(dt); return; } logic(dt); const st = S.paused ? 0 : dt; if (!S.paused) { sim(dt); freeTick(dt); } ghostTick(); const back = g.input.k.KeyB || g.input.gp?.buttons[4]?.pressed; if (S.mode === 'menu') g.cam.orbit(dt, g.car, (S.orb = (S.orb ?? 2.3) + dt * .07)); else if (!S.paused) g.cam.update(dt, g.car, back); draw(Math.max(st, .0001));
  if (S.mode !== 'menu' && !S.paused) { const R = S.race; g.hud.update(g.car, g.models.map(m => m.car).concat(g.ghost && g.ghostM?.g.visible ? [g.ghost.c] : []), { race: !!R, pos: R?.pos || 6, n: 6, time: S.time, sub: W.flat ? 'Flat test plane' : R ? (S.best ? 'Best ' + fmt(S.best) : '1 lap') : `${S.best ? 'Best ' + fmt(S.best) + ' · ' : ''}${S.fl?.running ? 'Lap timing' : 'Throttle to start'}${g.ghost ? (S.ghostOn ? ' · Ghost' : ' · Ghost off') : ''}` }); let rv = null, bd = 1e9; const rt = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); for (const r of g.rivals) { const d = r.car.p.distanceTo(camera.position); if (d < bd) { bd = d; rv = { car: r.car, d, pan: r.car.p.clone().sub(camera.position).normalize().dot(rt) }; } } g.audio.update(g.car, { inside: g.cam.inside, rain: G.uRain.value, rival: rv }); if (g.input.gp && g.car.skid > 1.5) g.input.rumble(.05, Math.min(.5, g.car.skid * .05)); }
  fpsT += dt; fpsN++; if (fpsT >= .5) { if (S.fps) $('#fps').textContent = Math.round(fpsN / fpsT) + ' fps · ' + (g.dyn || 1).toFixed(2) + 'x res'; fpsT = fpsN = 0; }
  // hold the frame rate by adapting render resolution
  acc += dt; fr++; if (acc > 1.5) { const f = fr / acc; acc = fr = 0; if (!S.paused && document.hasFocus()) { const d = g.dyn || 1; if (S.adapt && f < 44 && d > .5) { if (++slow > 1) { g.dyn = Math.max(.5, d * .84); g.ups = (g.ups || 0) + 1; g.hold = performance.now() + 25000 * g.ups; slow = 0; resize(); } } else if (S.adapt && f < 36 && !g.lite) { if (++slow > 2) { g.lite = true; slow = 0; g.mb = q.motionBlur; G.uShadowQ.value = 1; q.motionBlur = false; g.veg.grass.forEach(m => { m.visible = m === g.veg.grass[0]; }); } } else if (S.adapt && f > 58 && d < 1 && g.ups < 4 && performance.now() > g.hold) { if (--slow < -4) { g.dyn = Math.min(1, d * 1.19); slow = 0; resize(); } } else slow = 0; } } }
function ui() { const radio = (id, list, cur, f) => { const e = $(id); e.innerHTML = ''; list.forEach(([k, l, st]) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(k === cur)); if (st) { b.style.background = st; b.title = l; b.setAttribute('aria-label', l); } else b.textContent = l; b.onclick = () => { e.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b))); f(k); }; e.append(b); }); };
  radio('#c-sky', Object.entries(PRESETS).map(([k, p]) => [k, p.name]), S.preset, async k => { S.preset = k; store.set('sky', k); $('#fade').classList.add('on'); await new Promise(r => setTimeout(r, 380)); await g.pipe.setPreset(k); S.lights = undefined; for (const m of g.models) m.car.wet = G.uWet.value > .7 ? 1 : G.uWet.value * .5; g.cubeInit = 0; $('#fade').classList.remove('on'); });
  const sw = PAINTS.map((p, i) => [i, p[0], `rgb(${p[1].map(v => Math.round(255 * Math.pow(v * 1.25, 1 / 2.2))).join()})`]), pt = () => { g.model.setPattern(S.pat, S.acc); $('#r-acc').hidden = !S.pat; }, cn = () => { $('#car-note').textContent = CARS[S.car].note; };
  radio('#c-car', CARS.map((c, i) => [i, c.name]), S.car, k => { if (k === S.car) return; S.car = k; store.set('car', k); setCar(k); cn(); }); cn(); radio('#c-paint', sw, S.paint, k => { S.paint = k; store.set('paint', k); g.model.setPaint(k); }); radio('#c-pat', PATTERNS.map((p, i) => [i, p]), S.pat, k => { S.pat = k; store.set('pat', k); pt(); }); radio('#c-acc', sw, S.acc, k => { S.acc = k; store.set('acc', k); pt(); }); pt(); radio('#c-dmg', [[false, 'Off'], [true, 'On']], S.damage, k => { S.damage = k; store.set('damage', k ? '1' : '0'); }); radio('#c-ghost', [[true, 'On'], [false, 'Off']], S.ghostOn, k => { S.ghostOn = k; store.set('ghost', k ? '1' : '0'); ghostTick(); });
  radio('#c-adapt', [[true, 'On'], [false, 'Off']], !!S.adapt, k => { S.adapt = k; store.set('adapt', k ? '1' : '0'); if (!k) { if (g.dyn !== 1) { g.dyn = 1; resize(); } if (g.lite) { g.lite = false; G.uShadowQ.value = q.shq; q.motionBlur = g.mb; g.veg?.grass?.forEach(m => { m.visible = true; }); } } }); radio('#c-fps', [[true, 'On'], [false, 'Off']], !!S.fps, k => { S.fps = k; store.set('fps', k ? '1' : '0'); $('#fps').hidden = !k; }); radio('#c-flat', [[true, 'On'], [false, 'Off']], store.get('flat', '0') === '1', k => { store.set('flat', k ? '1' : '0'); location.reload(); });
  $('#b-psettings').onclick = () => showPanel('settings'); $('#b-pset').onclick = () => showPanel('settings'); $('#b-sback').onclick = () => showPanel(S._settingsFrom || 'setup'); $('#b-menu').onclick = () => location.reload(); document.querySelectorAll('#settings .tabs button').forEach(b => { b.onclick = () => selectTab(b.dataset.tab); }); $('#b-menu').onclick = () => location.reload();
  const gxSet = (key, v) => { const o = JSON.parse(store.get('gx', '{}') || '{}'); o[key] = v; store.set('gx', JSON.stringify(o)); location.reload(); };
  radio('#c-scale', [[.5, '50%'], [.7, '70%'], [.85, '85%'], [1, '100%']], q.scale, k => gxSet('scale', k)); radio('#c-shadow', [[1024, '1K'], [2048, '2K'], [3072, '3K'], [4096, '4K']], q.shadow, k => gxSet('shadow', k)); radio('#c-cube', [[96, 'Low'], [160, 'Medium'], [256, 'High'], [512, 'Max']], q.cube, k => gxSet('cube', k));
  radio('#c-trees', [[85, 'Near'], [125, 'Medium'], [165, 'Far'], [220, 'Very far']], q.treeFar, k => gxSet('treeFar', k)); radio('#c-grass', [[0, 'Off'], [120, 'Short'], [180, 'Medium'], [240, 'Long']], q.grassFar ?? 0, k => gxSet('grassFar', k)); radio('#c-vol', [[0, 'Off'], [.25, '25%'], [.5, '50%'], [.75, '75%'], [1, '100%']], S.vol, k => { S.vol = k; store.set('vol', String(k)); g.audio?.setVolume(k); }); radio('#c-mb', [[true, 'On'], [false, 'Off']], !!q.motionBlur, k => gxSet('motionBlur', k)); radio('#c-ao', [[true, 'On'], [false, 'Off']], q.ao !== false, k => gxSet('ao', k)); radio('#c-aniso', [[2, '2x'], [8, '8x'], [16, '16x']], q.aniso || 8, k => gxSet('aniso', k));
  radio('#c-aid', [['std', 'Full'], ['sport', 'Sport'], ['off', 'Off']], S.aid, k => { S.aid = k; store.set('aid', k); aids(); }); radio('#c-gfx', Object.entries(Q).map(([k, v]) => [k, v.label]), gfx, k => { store.set('gfx', k); store.set('gx', '{}'); location.reload(); });
  $('#b-race').onclick = () => { g.audio.start(); g.audio.mute(false); start('race'); }; $('#b-free').onclick = () => { g.audio.start(); g.audio.mute(false); start('free'); }; $('#b-photo').onclick = () => g.photo.enter(); $('#b-resume').onclick = () => { g.audio.start(); pause(false); }; document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode !== 'menu') pause(true); }); canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); location.reload(); }); }
Object.assign(g, { CARS, setCar, start, pause, sim, draw, logic, freeTick, ghostTick, ghostLoad, resize, addRival, Driver, height, nearRoad });
boot().catch(e => { console.error(e); fail('Something went wrong while loading: ' + e.message); g.error = String(e.stack || e); });
