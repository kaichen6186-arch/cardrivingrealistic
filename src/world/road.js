// The road: worn asphalt with paint, polish, repairs and puddles, gutters, pavements, bridge deck.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tune, packedMat, PACKED, G } from '../gfx/shared.js';
import { W, HW, GUT, roadY } from './data.js';
import { pair } from '../gfx/loaders.js';
/** sweep a profile [[offset, height, v], ...] along samples a..b on side sg; `h(i)` optionally scales heights */
export function sweep(a, b, sg, prof, { h = null, us = .33, step = 1, vs = 1, flat = null } = {}) {
  const R = W.road, pos = [], uv = [], nor = [], idx = []; const M = prof.length - 1; let row = 0; const rows = [];
  for (let i = a; ; i = Math.min(i + step, b)) { rows.push(i); if (i >= b) break; }
  for (const i of rows) { const k = ((i % R.n) + R.n) % R.n, H = h ? h(i) : 1, q = { y: R.y[k], bank: R.bank[k] };
    for (let m = 0; m < M; m++) { const p = prof[m], r = prof[m + 1]; let nx = (r[1] - p[1]) * H, ny = -(r[0] - p[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; if (sg > 0) { nx = -nx; ny = -ny; } else { ny = -ny; }
      for (const e of [p, r]) { const t = sg * e[0], y = roadY(q, THREE.MathUtils.clamp(t, -7.2, 7.2)) + e[1] * H; pos.push(R.x[k] + R.nx[k] * t, y, R.z[k] + R.nz[k] * t); uv.push(i * R.ds * us, e[2] * (vs || 1) * (flat ? 1 : 1)); const s = sg > 0 ? 1 : -1; nor.push(R.nx[k] * nx * 1, ny * s, R.nz[k] * nx); } } }
  const V = M * 2; for (let r = 0; r < rows.length - 1; r++) for (let m = 0; m < M; m++) { const o = r * V + m * 2, p = o + V; sg > 0 ? idx.push(o, o + 1, p, o + 1, p + 1, p) : idx.push(o, p, o + 1, o + 1, p, p + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  fixNormals(g); return g;
}
export function fixNormals(g) { // orient stored normals to the triangle winding
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3(); const done = new Uint8Array(p.count);
  for (let i = 0; i < ix.length; i += 3) { a.fromBufferAttribute(p, ix[i]); b.fromBufferAttribute(p, ix[i + 1]).sub(a); c.fromBufferAttribute(p, ix[i + 2]).sub(a); b.cross(c); for (let k = 0; k < 3; k++) { const v = ix[i + k]; if (done[v]) continue; done[v] = 1; m.fromBufferAttribute(n, v); if (m.dot(b) < 0) n.setXYZ(v, -m.x, -m.y, -m.z); } } }
export function runsOf(test, max = 100) { const n = W.road.n, out = []; let i = 0; while (i < n) { if (!test(i)) { i++; continue; } let j = i; while (j < n && test(j)) j++; for (let a = i; a < j; a += max) out.push([a, Math.min(a + max, j - 1 + (j === n ? 1 : 0)), i, j]); i = j; } return out.filter(r => r[1] > r[0]); }
const ROAD_FRAG = /* glsl */`
varying vec4 vRoad; varying vec2 vMark; uniform sampler2D uAN,uBC,uBN,uNoise; vec3 rN; float rR; float gPud;
vec3 ripple(vec2 p,float t){ vec2 n=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*(3.1+float(k)*1.7)+float(k)*7.3; vec2 c=floor(q); for(int i=0;i<4;i++){ vec2 o=c+vec2(i&1,i>>1); vec2 h=hash22(o+float(k)*31.); float ph=fract(t*1.5+h.x*7.); vec2 d=q-(o+.2+.6*h); float r=length(d), w=ph*.75; float a=sin((r-w)*38.)*smoothstep(.13,0.,abs(r-w))*(1.-ph); n+=d/max(r,.01)*a; } } return vec3(n*.35,1.); }`;
export async function makeRoad() {
  const R = W.road, [A, B, K, F] = await Promise.all([pair('tex/asphalt'), pair('tex/asphalt_worn'), pair('tex/concrete'), pair('tex/concrete_form')]);
  const grp = new THREE.Group(); grp.name = 'road';
  const mat = tune(new THREE.MeshStandardMaterial({ map: A.c, roughness: 1 }), {
    uniforms: { uAN: { value: A.n }, uBC: { value: B.c }, uBN: { value: B.n } },
    vpars: 'attribute vec4 aRoad; attribute vec2 aMark; varying vec4 vRoad; varying vec2 vMark;', vbegin: 'vRoad=aRoad; vMark=aMark;', fpars: PACKED + ROAD_FRAG,
    fmap: /* glsl */`{
      float t=vRoad.x,s=vRoad.y,at=abs(t); vec2 uv=vec2(t,s)*.31; float dist=distance(vWPos,uCamW); vec4 n1=texture2D(uNoise,vec2(t*.012+.2,s*.0052)), n2=texture2D(uNoise,vec2(t*.055,s*.031)), n3=texture2D(uNoise,vec2(t,s)*.21);
      vec3 a=texture2D(map,uv).rgb, an=texture2D(uAN,uv).rgb; vec2 uv2=vec2(-s,t)*.27+.4; vec3 b=texture2D(uBC,uv2).rgb,bn=texture2D(uBN,uv2).rgb; 
      float worn=smoothstep(.46,.64,n1.r*.62+n2.g*.38); vec3 c=mix(a,b*.95,worn); vec3 nn=mix(an,bn,worn);
      { float dk=smoothstep(16.,3.,dist); if(dk>0.){ vec2 u3=uv*4.3+.17; float g3=dot(texture2D(map,u3).rgb,vec3(.333)); vec3 q3=texture2D(uAN,u3).rgb; c*=mix(1.,clamp(.3+g3*16.5,.4,1.9),.75*dk); nn.rg+=(q3.rg-.5)*.8*dk; nn.b=clamp(nn.b+(.5-g3*12.)*.10*dk,0.,1.); } }
      c*=mix(.80,1.18,n1.g)*mix(.93,1.07,n2.r);
      // resurfaced patches with sealed joints
      vec2 pc=vec2(floor((t+4.1)/2.05),floor(s/7.5)); vec2 pf=vec2(fract((t+4.1)/2.05)*2.05,fract(s/7.5)*7.5); float ph=hash12(pc+3.); float len=2.+4.5*hash12(pc+9.); if(ph>.9){ vec2 e=min(pf-vec2(.12,.6),vec2(1.93,.6+len*.9)-pf); float d=min(e.x,e.y)+(n3.r-.5)*.03; float in1=smoothstep(0.,.015,d), jt=smoothstep(.045,.02,abs(d)); vec3 na=texture2D(map,uv*1.3+.37).rgb*.72; c=mix(c,na,in1*.9); c=mix(c,vec3(.012),jt*.85); nn.b=mix(nn.b,.35,jt); }
      // tyre-polished lanes, drip line and dirt towards the gutter
      float lane=at-2.02; float pol=exp(-pow((abs(lane)-.78)/.24,2.))*(.55+.45*n1.b); float oil=exp(-pow(lane/.3,2.))*(.4+.6*n2.r); c*=1.-.10*pol-.16*oil; nn.b*=1.-.16*pol; nn.rg=mix(nn.rg,vec2(.5),.3*pol);
      float dirt=smoothstep(3.55,4.1,at+(n3.g-.5)*.5); c=mix(c,c*.6+vec3(.055,.044,.028),dirt*.55);
      // hairpin grip surfacing
      float red=vMark.y*smoothstep(3.62,3.56,at)*smoothstep(.2,.42,n3.b+n2.r*.6); c=mix(c,vec3(.20,.052,.034)*(.55+1.3*dot(a,vec3(.8))/max(.05,1.)*2.),red*.75);
      // paint
      float fw=fwidth(t)*.7+.004; float edge=smoothstep(.075+fw,.075-fw,abs(at-3.72)); float cen; vec3 pcC; if(vMark.x>.5){ cen=smoothstep(.075+fw,.075-fw,at); pcC=vec3(.72,.42,.03); } else { float dsh=fract(s/10.); cen=smoothstep(.075+fw,.075-fw,at)*smoothstep(0.,.004,dsh)*smoothstep(.504,.5,dsh); pcC=vec3(.72); }
      float ag=dot(a,vec3(.333)); float wear=smoothstep(.30,.62,n3.r*.42+n2.g*.4+ag*1.1-.02*pol+ (nn.b-.6)*.3); float pm=max(edge,cen)*(1.-wear*.82); vec3 pa=mix(vec3(.70,.70,.67),pcC,step(edge,cen))*(.78+.35*n3.g)*mix(1.,.8,dirt); c=mix(c,pa,pm); nn.b=mix(nn.b,.52,pm); nn.rg=mix(nn.rg,vec2(.5),pm*.55);
      // water
      float wet=uWet; float low=n1.b*.45+n2.r*.35+.22*pol+.35*smoothstep(3.1,4.,at); gPud=smoothstep(.66,.84,low+uRain*.10)*wet; if(vRoad.z>.5) { wet*=.12; gPud=0.; } float film=wet*(.55+.45*smoothstep(.2,.7,low)); c*=1.-.52*film; rR=mix(nn.b*.95,.075+.14*nn.b,film); rR=mix(rR,.025,gPud); c=mix(c,c*.6,gPud);
      rN=pn(nn,mix(1.15,.55,film)*(1.-gPud)*smoothstep(140.,20.,dist)); if(uRain>0.&&wet>.3&&dist<45.){ vec3 rp=ripple(vWPos.xz,uTime); rN.xy+=rp.xy*(.25*film+.75*gPud)*smoothstep(45.,15.,dist); rN=normalize(rN); }
      diffuseColor.rgb=c; gAO=mix(1.,.82+.18*nn.b,1.-gPud); }`,
    frough: 'roughnessFactor=clamp(rR,.02,1.);', fnormal: 'normal=normalize(cotFrame(normal,-vViewPosition,vRoad.xy)*rN);',
  });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -2; const TS = [-HW, -3, -1.5, 0, 1.5, 3, HW];
  const red = new Float32Array(R.n); for (let i = 0; i < R.n; i++) if (Math.abs(R.curv[i]) > 1 / 75) for (let k = -14; k < 6; k++) red[(i + k + R.n) % R.n] = 1;
  const yel = i => { let m = 0; for (let k = -30; k <= 30; k += 5) m = Math.max(m, Math.abs(R.curv[(i + k + R.n) % R.n])); return m > 1 / 210 ? 1 : 0; };
  for (let a = 0; a < R.n; a += 100) { const b = Math.min(a + 100, R.n), pos = [], nor = [], uv = [], rd = [], mk = [], idx = [];
    for (let i = a; i <= b; i++) { const k = i % R.n, y = yel(k); for (const t of TS) { pos.push(R.x[k] + R.nx[k] * t, roadY({ y: R.y[k], bank: R.bank[k] }, t), R.z[k] + R.nz[k] * t); const p = (k + R.n - 1) % R.n, q = (k + 1) % R.n, gr = (R.y[q] - R.y[p]) / (2 * R.ds), sl = -R.bank[k] - .008 * Math.sign(t) * Math.min(1, Math.abs(t) / 1.5); const n = new THREE.Vector3(-gr * R.tx[k] - sl * R.nx[k], 1, -gr * R.tz[k] - sl * R.nz[k]).normalize(); nor.push(n.x, n.y, n.z); uv.push(t * .31, i * R.ds * .31); rd.push(t, i * R.ds, (R.flags[k] & 3) === 2 ? 1 : 0, 0); mk.push(y, red[k]); } }
    const m = TS.length; for (let r = 0; r < b - a; r++) for (let j = 0; j < m - 1; j++) { const o = r * m + j; idx.push(o, o + 1, o + m, o + 1, o + m + 1, o + m); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aRoad', new THREE.Float32BufferAttribute(rd, 4)); g.setAttribute('aMark', new THREE.Float32BufferAttribute(mk, 2)); g.setIndex(idx);
    // winding must face up
    const v = new THREE.Vector3(pos[idx[1] * 3] - pos[0], 0, pos[idx[1] * 3 + 2] - pos[2]), w = new THREE.Vector3(pos[idx[2] * 3] - pos[0], 0, pos[idx[2] * 3 + 2] - pos[2]); if (v.cross(w).y < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); }
    grp.add(new THREE.Mesh(g, mat)); }
  // gutters everywhere, raised pavements in town and on the bridge
  const conc = packedMat(K.c, K.n, { roughMul: 1.55, color: 0x98948a, fpars: 'uniform sampler2D uNoise;', fmap: 'diffuseColor.rgb*=.62+.7*texture2D(uNoise,vWPos.xz*.11).r; diffuseColor.rgb*=mix(vec3(1.),vec3(.8,.78,.68),smoothstep(.5,.8,texture2D(uNoise,vWPos.xz*.031).g));' });
  const kf = i => R.flags[((i % R.n) + R.n) % R.n] & 3, gs = [];
  for (const sg of [1, -1]) {
    for (const [a, b] of runsOf(i => kf(i) !== 3 && kf(i) !== 1)) gs.push(sweep(a, b, sg, [[HW, 0, 0], [HW + .3, -.05, .3], [HW + .3, .03, .36], [HW + GUT, .03, .5], [HW + GUT + .02, -.45, .9]], { us: 1.1 }));
    for (const [a, b] of runsOf(i => kf(i) === 3 || kf(i) === 1)) { const br = kf(a) === 1, w = br ? 5.5 : 6.85; gs.push(sweep(a, b, sg, [[HW, 0, 0], [HW + .3, -.03, .3], [HW + .3, .16, .42], [HW + .45, .165, .56], [w, .165, 1.8], [w + .02, -.6, 2.4]], { us: .8 })); }
  }
  const bk = 8; for (let i = 0; i < gs.length; i += bk) grp.add(new THREE.Mesh(mergeGeometries(gs.slice(i, i + bk)), conc));
  grp.userData = { conc, form: F, mat }; return grp;
}
