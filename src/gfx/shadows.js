// Three tight sun cascades with their own caster scene (layers 1..3 = cascade 0..2).
import * as THREE from 'three';
import { G } from './shared.js';
export function depthMat({ map = null, tree = false, side = THREE.DoubleSide, cut = .4 } = {}) {
  return new THREE.ShaderMaterial({ side, colorWrite: false, defines: { ...(map ? { AT: 1 } : {}), ...(tree ? { TREE: 1 } : {}) }, uniforms: { map: { value: map }, uTime: G.uTime, uWind: G.uWind },
    vertexShader: `varying vec2 vU; uniform float uTime; uniform vec3 uWind; void main(){ vU=uv; vec4 p=vec4(position,1.);
    #ifdef USE_INSTANCING
    p=instanceMatrix*p;
    #endif
    p=modelMatrix*p; gl_Position=projectionMatrix*viewMatrix*p; }`, fragmentShader: `varying vec2 vU; uniform sampler2D map; void main(){
    #ifdef AT
    if(texture2D(map,vU,-.5).a<${cut.toFixed(2)}) discard;
    #endif
    gl_FragColor=vec4(1.); }` });
}
export class Shadows {
  constructor(renderer, res, ext = [9, 42, 165]) { this.r = renderer; this.scene = new THREE.Scene(); this.res = res; this.ext = ext; this.range = 900; this.t = []; this.cull = [];
    for (let i = 0; i < 3; i++) { const rt = new THREE.WebGLRenderTarget(res, res, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); const dt = new THREE.DepthTexture(res, res, THREE.UnsignedIntType); dt.minFilter = dt.magFilter = THREE.NearestFilter; rt.depthTexture = dt; const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, this.range); c.layers.set(i + 1); this.t.push({ rt, c }); G['uCsm' + i].value = dt; }
    G.uCsmExt.value.set(...this.ext, this.range); G.uCsmRes.value = res; this.n = 0; this.bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1); }
  add(...ms) { this.scene.add(...ms); for (const m of ms) { const c = m.userData?.culler; if (c && !this.cull.includes(c)) this.cull.push(c); } }
  proxy(mesh, casc, mat) { const m = mesh.isInstancedMesh ? Object.assign(new THREE.InstancedMesh(mesh.geometry, mat || depthMat({}), 1), { instanceMatrix: mesh.instanceMatrix, count: mesh.count }) : new THREE.Mesh(mesh.geometry, mat || depthMat({})); mesh.updateWorldMatrix(true, false); m.matrixAutoUpdate = false; m.matrix.copy(mesh.matrixWorld); m.layers.disableAll(); casc.forEach(c => m.layers.enable(c)); if (mesh.isInstancedMesh) m.frustumCulled = mesh.frustumCulled; this.scene.add(m); return m; }
  update(focus, camPos, dir, force) { const r = this.r, old = r.getRenderTarget(), z = G.uSunDir.value; if (G.uSunCol.value.lengthSq() < 1e-4) return; const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize(), up = new THREE.Vector3().crossVectors(z, right);
    for (let i = 0; i < 3; i++) { if (!force && i === 1 && this.n % 2) continue; if (!force && i === 2 && this.n % 6 !== 3) continue; const { rt, c } = this.t[i], e = this.ext[i], p = (i === 0 ? focus.clone().lerp(camPos, .12) : camPos.clone().addScaledVector(dir, e * .72)), tx = 2 * e / this.res * 4, a = Math.round(p.dot(right) / tx) * tx, b = Math.round(p.dot(up) / tx) * tx, d = p.dot(z); c.left = -e; c.right = e; c.top = e; c.bottom = -e; c.near = 0; c.far = this.range; const o = right.clone().multiplyScalar(a).addScaledVector(up, b).addScaledVector(z, d); c.position.copy(o).addScaledVector(z, 420); c.up.copy(up); c.lookAt(o); c.updateProjectionMatrix(); c.updateMatrixWorld(); G.uCsmMat.value[i].multiplyMatrices(this.bias, c.projectionMatrix).multiply(c.matrixWorldInverse); for (const k of this.cull) if (k.c === i) k.run(right, up, o, e); r.setRenderTarget(rt); r.clear(true, true, false); r.render(this.scene, c); }
    this.n++; r.setRenderTarget(old); }
}
