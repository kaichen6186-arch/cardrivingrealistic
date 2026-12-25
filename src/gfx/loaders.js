import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
export const BASE = import.meta.env.BASE_URL + 'assets/';
export const progress = { done: 0, total: 1, cb: null };
const tick = p => { progress.total++; return p.then(r => { progress.done++; progress.cb?.(progress.done / progress.total); return r; }); };
let aniso = 8; export const setAniso = a => { aniso = a; };
export function tex(path, { srgb = false, repeat = true, flipY = true } = {}) {
  return tick(new Promise((ok, no) => new THREE.TextureLoader().load(BASE + path, t => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.flipY = flipY; ok(t); }, undefined, () => no(new Error('texture ' + path)))));
}
export const pair = async (n, o = {}) => { const [c, nn] = await Promise.all([tex(n + '_c.webp', { srgb: true, ...o }), tex(n + '_n.jpg', o)]); return { c, n: nn }; };
export const json = p => tick(fetch(BASE + p).then(r => r.json()));
const gl = new GLTFLoader(); export const glb = p => tick(gl.loadAsync(BASE + 'models/' + p + '.glb'));
export const hdr = p => tick(new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync(BASE + p));
export async function packed(path, n, lo, hi) { // delta + gzip 16-bit height field
  const r = await tick(fetch(BASE + path)); let buf = await r.arrayBuffer(); const h = new Uint8Array(buf, 0, 2);
  if (h[0] === 0x1f && h[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const b = new Uint8Array(buf), N = n * n, out = new Float32Array(N), k = (hi - lo) / 65535; let first = 0;
  for (let y = 0; y < n; y++) { let i = y * n; first = (first + b[i] + (b[i + N] << 8)) & 0xffff; let v = first; out[i] = lo + v * k; for (let x = 1; x < n; x++) { i++; v = (v + b[i] + (b[i + N] << 8)) & 0xffff; out[i] = lo + v * k; } }
  return out;
}
export async function pixels(path, size) { const im = await tick(new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(path)); i.src = BASE + path; })); const c = document.createElement('canvas'); c.width = size || im.width; c.height = size || im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height); }
export async function texArray(list, size, srgb) {
  const data = new Uint8Array(size * size * 4 * list.length); for (let i = 0; i < list.length; i++) data.set((await pixels(list[i], size)).data, i * size * size * 4);
  const t = new THREE.DataArrayTexture(data, size, size, list.length); t.format = THREE.RGBAFormat; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
export const rngOf = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
