import * as THREE from 'three';
import { G } from './gfx/shared.js';
import { height } from './world/data.js';

const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hourName = h => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const defaultHour = p => ({ morning: 7, day: 12, golden: 18, sunset: 19.5, rain: 12, night: 23 }[p] ?? 12);

/** Independent photographic camera and lighting controls.  The simulation is
 * paused while this is active, so freecam/drone motion never changes the car. */
export class PhotoMode {
  constructor(g) {
    this.g = g; this.active = false; this.kind = 'free'; this.hour = 12; this.rain = false;
    this.pos = new THREE.Vector3(); this.yaw = 0; this.pitch = 0; this.distance = 13;
    this.drag = null; this.timeToken = 0; this.bind();
  }
  bind() {
    $('#photo-free').onclick = () => this.setKind('free');
    $('#photo-drone').onclick = () => this.setKind('drone');
    $('#photo-exit').onclick = () => this.exit();
    $('#photo-capture').onclick = () => this.capture();
    $('#photo-time').oninput = e => this.setHour(+e.target.value);
    $('#photo-rain').onchange = e => { this.rain = e.target.checked; this.setHour(this.hour); };
    const c = this.g.renderer.domElement;
    c.addEventListener('pointerdown', e => { if (!this.active || e.button !== 0) return; this.drag = { x: e.clientX, y: e.clientY }; c.setPointerCapture?.(e.pointerId); });
    c.addEventListener('pointermove', e => { if (!this.drag || !this.active) return; const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag = { x: e.clientX, y: e.clientY }; this.yaw -= dx * .003; this.pitch = clamp(this.pitch - dy * .003, this.kind === 'drone' ? .06 : -1.45, this.kind === 'drone' ? 1.42 : 1.45); });
    c.addEventListener('pointerup', () => { this.drag = null; }); c.addEventListener('pointercancel', () => { this.drag = null; });
    c.addEventListener('wheel', e => { if (!this.active) return; e.preventDefault(); if (this.kind === 'drone') this.distance = clamp(this.distance * Math.exp(e.deltaY * .001), 4, 90); else this.pos.addScaledVector(this.forward(), -Math.sign(e.deltaY) * 1.2); }, { passive: false });
  }
  forward() { return new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); }
  setKind(kind) {
    this.kind = kind;
    if (kind === 'drone') { const d = this.g.camera.position.clone().sub(this.g.car.rp); this.yaw = Math.atan2(d.x, d.z); this.pitch = clamp(Math.asin(d.y / Math.max(d.length(), .1)), .12, 1.2); }
    else { const e = new THREE.Euler().setFromQuaternion(this.g.camera.quaternion, 'YXZ'); this.yaw = e.y; this.pitch = e.x; this.pos.copy(this.g.camera.position); }
    $('#photo-free').setAttribute('aria-pressed', String(kind === 'free')); $('#photo-drone').setAttribute('aria-pressed', String(kind === 'drone'));
    $('#photo-help').textContent = kind === 'free' ? 'WASD move · Q/E down/up · drag to look · wheel move · Shift boost' : 'A/D orbit · W/S elevation · wheel distance · drag to look';
  }
  async enter() {
    if (this.active) return; const g = this.g, S = g.S;
    this.active = true; this.prev = { mode: S.mode, paused: S.paused, preset: S.preset, cam: g.cam.mode, fov: g.camera.fov, mb: g.pipe.U.uMB.value };
    this.presetName = S.preset; this.rain = S.preset === 'rain' || G.uRain.value > .5; this.hour = defaultHour(S.preset);
    S.mode = 'photo'; S.paused = true; S.lights = undefined; g.cam.mode = 0; g.cam.snap = true; g.audio.mute(true); g.pipe.U.uMB.value = 0;
    $('#menu').classList.add('off'); $('#hud').hidden = true; $('#photo-ui').hidden = false; $('#photo-rain').checked = this.rain;
    this.pos.copy(g.camera.position); const e = new THREE.Euler().setFromQuaternion(g.camera.quaternion, 'YXZ'); this.yaw = e.y; this.pitch = e.x;
    $('#photo-time').value = this.hour; $('#photo-time-value').textContent = hourName(this.hour); this.setKind('free'); await this.setHour(this.hour);
  }
  async exit() {
    if (!this.active) return; this.active = false; const g = this.g, S = g.S, p = this.prev; this.timeToken++;
    S.mode = p.mode; S.paused = p.paused; g.pipe.U.uMB.value = p.mb; g.camera.fov = p.fov; g.camera.updateProjectionMatrix(); g.cam.mode = p.cam; g.cam.snap = true;
    $('#photo-ui').hidden = true;
    if (p.mode === 'menu') { $('#menu').classList.remove('off'); $('#setup').hidden = false; $('#hud').hidden = true; }
    else if (p.paused) { $('#menu').classList.remove('off'); $('#b-resume').hidden = false; $('#hud').hidden = true; }
    else { $('#menu').classList.add('off'); $('#hud').hidden = false; g.audio.mute(false); }
    await g.pipe.setPreset(p.preset); S.lights = undefined; g.input.edge.clear();
  }
  async setHour(h) {
    if (!this.active) return; const g = this.g, token = ++this.timeToken; h = clamp(h, 0, 24); this.hour = h;
    $('#photo-time').value = h; $('#photo-time-value').textContent = hourName(h);
    const night = h < 5.5 || h >= 21, name = night ? 'night' : this.rain ? 'rain' : h < 9 ? 'morning' : h < 16.5 ? 'day' : h < 19 ? 'golden' : 'sunset';
    if (name !== this.presetName) { await g.pipe.setPreset(name); if (token !== this.timeToken) return; this.presetName = name; }
    const M = g.pipe.meta[name], az = M.azimuth * Math.PI / 180;
    const el = night ? M.elevation * Math.PI / 180 : (5 + 55 * Math.sin(clamp((h - 6) / 12, 0, 1) * Math.PI)) * Math.PI / 180;
    G.uSunDir.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    if (!night && name !== 'rain') G.uSunCol.value.set(...M.sun).multiplyScalar(.35 + .65 * Math.sin(el));
    G.uNight.value = night ? 1 : name === 'sunset' ? .3 : name === 'rain' ? .22 : 0;
    G.uWet.value = this.rain ? 1 : name === 'morning' ? .32 : name === 'night' ? .55 : 0; G.uRain.value = this.rain ? 1 : 0;
    for (const m of g.models) m.car.wet = G.uWet.value > .7 ? 1 : G.uWet.value * .5;
    g.pipe.U.uReset.value = 1;
  }
  update(dt) {
    if (!this.active) return; const g = this.g, I = g.input, k = I.k;
    if (I.hit('Escape') || I.hit('KeyP')) { I.edge.clear(); this.exit(); return; }
    if (document.activeElement?.matches?.('input,textarea,select')) return;
    dt = Math.min(dt, .05);
    if (this.kind === 'free') {
      const boost = k.ShiftLeft || k.ShiftRight ? 4 : 1, speed = 9 * boost * dt, f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      if (k.KeyW || k.ArrowUp) this.pos.addScaledVector(f, speed); if (k.KeyS || k.ArrowDown) this.pos.addScaledVector(f, -speed);
      if (k.KeyD || k.ArrowRight) this.pos.addScaledVector(r, speed); if (k.KeyA || k.ArrowLeft) this.pos.addScaledVector(r, -speed);
      if (k.KeyE || k.Space) this.pos.y += speed; if (k.KeyQ) this.pos.y -= speed;
      this.pos.x = clamp(this.pos.x, -5000, 5000); this.pos.z = clamp(this.pos.z, -5000, 5000); this.pos.y = Math.max(height(this.pos.x, this.pos.z) + .22, this.pos.y);
      g.camera.position.copy(this.pos); g.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')); g.camera.fov = 42;
    } else {
      const speed = dt * .75; if (k.KeyA || k.ArrowLeft) this.yaw += speed; if (k.KeyD || k.ArrowRight) this.yaw -= speed;
      if (k.KeyW || k.ArrowUp) this.pitch = clamp(this.pitch + speed * .65, .06, 1.42); if (k.KeyS || k.ArrowDown) this.pitch = clamp(this.pitch - speed * .65, .06, 1.42);
      const target = g.car.rp.clone().add(new THREE.Vector3(0, .62, 0)), cp = Math.cos(this.pitch);
      g.camera.position.set(target.x + Math.sin(this.yaw) * cp * this.distance, target.y + Math.sin(this.pitch) * this.distance, target.z + Math.cos(this.yaw) * cp * this.distance);
      g.camera.up.set(0, 1, 0); g.camera.lookAt(target); g.camera.fov = 48;
    }
    g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
  }
  capture() { const g = this.g; g.draw(1 / 60); const a = document.createElement('a'); a.download = 'kumomi-photo.png'; a.href = g.renderer.domElement.toDataURL('image/png'); a.click(); }
}
