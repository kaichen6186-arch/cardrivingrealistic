// Quadtree terrain with geomorphing and eight photographed ground layers, height-blended and de-tiled.
import * as THREE from 'three';
import { tune, G } from '../gfx/shared.js';
import { W } from './data.js';
import { texArray, json } from '../gfx/loaders.js';
export const HEIGHT_GLSL = /* glsl */`
uniform highp sampler2D uHeight,uHeightFar;
float hTex(highp sampler2D t,vec2 p,float size,int n){ vec2 u=clamp((p/size+.5)*float(n)-.5,vec2(0.),vec2(float(n)-1.001)); ivec2 i=ivec2(u); vec2 f=u-vec2(i); return mix(mix(texelFetch(t,i,0).r,texelFetch(t,i+ivec2(1,0),0).r,f.x),mix(texelFetch(t,i+ivec2(0,1),0).r,texelFetch(t,i+ivec2(1,1),0).r,f.x),f.y); }
float terrainH(vec2 p){ return max(abs(p.x),abs(p.y))<2046.?hTex(uHeight,p,4096.,2048):hTex(uHeightFar,p,24576.,1024); }
`;
const LAYERS = ['t0_grass', 't1_meadow', 't2_forest', 't3_rock', 't4_gravel', 't5_sand', 't6_dirt', 't7_mossy'];
export const MACRO_GLSL = /* glsl */`
vec3 grassTint(vec2 p){ vec4 a=texture2D(uNoise,p/420.), b=texture2D(uNoise,p/47.+.3); float dry=smoothstep(.35,.8,a.r*.65+b.g*.35); return mix(vec3(.82,1.02,.74),vec3(1.34,1.16,.80),dry)*(.78+.44*b.r); }`;
export async function makeTerrain() {
  const [col, nh, means] = await Promise.all([texArray(LAYERS.map(l => `tex/${l}_c.webp`), 1024, true), texArray(LAYERS.map(l => `tex/${l}_n.jpg`), 1024, false), json('tex/terrain_means.json')]);
  const Q = 32, g = new THREE.InstancedBufferGeometry(), pos = [], idx = []; for (let z = 0; z <= Q; z++) for (let x = 0; x <= Q; x++) pos.push(x, 0, z); for (let z = 0; z < Q; z++) for (let x = 0; x < Q; x++) { const a = z * (Q + 1) + x, b = a + Q + 1; (x + z) & 1 ? idx.push(a, b, a + 1, a + 1, b, b + 1) : idx.push(a, b, b + 1, a, b + 1, a + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  const MAX = 900, inst = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); inst.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', inst); g.instanceCount = 0;
  const mat = tune(new THREE.MeshStandardMaterial({ roughness: 1 }), {
    defines: {}, uniforms: { uLC: { value: col }, uLN: { value: nh }, uSurf: { value: W.surfTex }, uSurfFar: { value: W.surfFar }, uMean: { value: LAYERS.map(l => new THREE.Vector3(...means[l])) } },
    vpars: HEIGHT_GLSL + 'attribute vec4 aTile; uniform vec3 uCamW; uniform sampler2D uSurf;',
    vbegin: /* glsl */`
      float st=aTile.z/32.; vec2 g0=position.xz; vec2 w0=aTile.xy+g0*st; float dC=distance(vec3(w0.x,uCamW.y,w0.y),uCamW); dC=max(dC,(uCamW.y-terrainH(w0))*.8); 
      float mo=clamp((dC/aTile.w-.72)/.24,0.,1.); vec2 g1=g0-fract(g0*.5)*2.*mo; vec2 w1=aTile.xy+g1*st; transformed=vec3(w1.x,terrainH(w1),w1.y);
      if(max(abs(w1.x),abs(w1.y))<2040.){ float rd=textureLod(uSurf,w1/4096.+.5,0.).b*25.5; transformed.y-=smoothstep(8.5,5.,rd)*max(st*(1.+mo)-2.,0.)*.09; }`,
    fpars: /* glsl */`
      precision highp sampler2DArray; uniform sampler2DArray uLC,uLN; uniform sampler2D uSurf,uSurfFar,uMasks,uNoise; uniform vec3 uMean[8]; vec3 tN; float tR; float tSnow;
      ${MACRO_GLSL}
      void lay(int i,vec2 uv,vec2 dx,vec2 dy,out vec3 c,out vec4 n){ float k=texture2D(uNoise,uv*.043).r*7.,f=fract(k),ia=floor(k); vec2 oa=sin(vec2(3.,7.)*ia),ob=sin(vec2(3.,7.)*(ia+1.));
        vec3 ca=textureGrad(uLC,vec3(uv+oa,i),dx,dy).rgb,cb=textureGrad(uLC,vec3(uv+ob,i),dx,dy).rgb; float m=smoothstep(.2,.8,f-.1*dot(ca-cb,vec3(1.))); c=mix(ca,cb,m); n=mix(textureGrad(uLN,vec3(uv+oa,i),dx,dy),textureGrad(uLN,vec3(uv+ob,i),dx,dy),m); }
      `,
    fmap: /* glsl */`{
      vec2 p=vWPos.xz; bool inN=max(abs(p.x),abs(p.y))<2040.; vec4 sf=texture2D(uSurf,p/4096.+.5); if(!inN) sf=texture2D(uSurfFar,p/24576.+.5);
      vec3 n; n.xz=sf.rg*2.-1.; n.xz-=1./255.; n.y=sqrt(max(1.-dot(n.xz,n.xz),.02)); n=normalize(n); vec3 gn=abs(normalize(cross(dFdx(vWPos),dFdy(vWPos)))); float h=vWPos.y, dist=distance(vWPos,uCamW), rd=inN?sf.b*25.5:25.5; vec4 mk=inN?texture2D(uMasks,p/4096.+.5):vec4(0.);
      vec4 m1=texture2D(uNoise,p/690.), m2=texture2D(uNoise,p/83.+.37), m3=texture2D(uNoise,p/13.+.11);
      float slope=1.-(dist<160.?min(n.y,gn.y+.03):n.y), forest=inN?sf.a:smoothstep(.36,.52,m1.r*.6+m2.g*.4)*smoothstep(1250.,900.,h+300.*m1.g)*smoothstep(3.,14.,h)*smoothstep(.5,.3,slope); if(inN) forest=mix(forest,smoothstep(.36,.52,m1.r*.6+m2.g*.4),smoothstep(1900.,2040.,max(abs(p.x),abs(p.y))));
      float w[8]; float rock=smoothstep(.17,.30,slope+(m2.r-.5)*.16+(m3.g-.5)*.05); float fo=smoothstep(.2,.55,forest+(m3.r-.5)*.4);
      float mead=smoothstep(.35,.65,m1.g*.6+m2.r*.4); float gr=smoothstep(7.4,5.4,rd+(m3.r-.5)*3.2); float sand=inN||h<4.?smoothstep(4.2,2.3,h+(m2.g-.5)*2.):0.; float dirt=smoothstep(.10,.17,slope+(m3.r-.5)*.1)*.8+smoothstep(.66,.8,m3.g*.6+m2.b*.4)*.45; float pad=smoothstep(.45,.5,mk.b); dirt=max(dirt*(1.-fo),pad*.55);
      w[3]=rock*(1.-.65*fo*smoothstep(.42,.28,slope))*mix(.35,1.,m2.b); w[7]=rock-w[3]; float r1=(1.-rock); w[5]=sand*r1; r1*=1.-sand; w[4]=gr*r1; r1*=1.-gr; w[6]=clamp(dirt,0.,1.)*r1; r1*=1.-clamp(dirt,0.,1.); w[2]=fo*r1; r1*=1.-fo; w[1]=mead*r1; w[0]=r1-w[1];
      vec2 dx=dFdx(p),dy=dFdy(p); vec3 wx=dFdx(vWPos),wy=dFdy(vWPos); float px=ign(gl_FragCoord.xy+uFrame*5.588)-.5; vec3 an=dist<160.?gn:abs(n); 
      vec3 cs=vec3(0.),ns=vec3(0.); float hs=0.,ws=0.,rs=0.; float farK=smoothstep(45.,190.,dist+px*40.), gone=smoothstep(500.,1900.,dist);
      vec3 gt=grassTint(p);
      for(int i=0;i<8;i++){ if(w[i]<.015) continue; vec2 uv=p,ux=dx,uy=dy; vec3 T=vec3(1,0,0),B=vec3(0,0,-1); float sc=i==3?.155:i==7?.19:i==2?.42:i==4?.5:i==5?.36:.40;
        if(an.y+px*.25<(i==3||i==7||i==6?.72:.6)){ if(an.x+px*.3>an.z){ uv=vec2(vWPos.z,vWPos.y); ux=vec2(wx.z,wx.y); uy=vec2(wy.z,wy.y); T=vec3(0,0,1); }else{ uv=vec2(vWPos.x,vWPos.y); ux=wx.xy; uy=wy.xy; } B=vec3(0,1,0); }
        else { uv.y=-uv.y; ux.y=-ux.y; uy.y=-uy.y; }
        if(farK>.5) sc*=.23; vec3 c; vec4 nh; lay(i,uv*sc,ux*sc,uy*sc,c,nh); if((i==3||i==7||i==4)&&dist<70.){ vec3 e=textureGrad(uLC,vec3(uv*sc*4.3+.31,i),ux*sc*4.3,uy*sc*4.3).rgb; float l=dot(e,vec3(.333))/max(dot(uMean[i],vec3(.333)),.01); c*=mix(1.,clamp(l,.35,1.8),.7*smoothstep(70.,18.,dist)); } c=mix(c,uMean[i],gone*.85+.12); if(i<2){ c*=gt*(i==0?1.0:.88); c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.86); } if(i==2) c*=vec3(.74,.82,.80);
        float hh=nh.b; float a=w[i]*exp2(6.*(hh*.7+w[i])); cs+=c*a; vec2 q=(nh.rg*2.-1.)*(i==3||i==7?1.25:.9); ns+=(T*q.x+B*q.y)*a; rs+=(i==3||i==7?.78:i==5?.82:.92)*a; hs+=hh*a; ws+=a; }
      cs/=ws; ns/=ws; hs/=ws; rs/=ws; 
      cs*=mix(.80,1.2,m2.r*.5+m3.r*.5)*mix(vec3(1.),vec3(1.06,1.,.9),m1.b-.5);
      // distant woodland seen from above
      float can=fo*(1.-rock*.6)*smoothstep(900.,1900.,dist+m3.r*200.); if(!inN) can=max(can,fo*(1.-rock*.6)); float sp=inN?mk.g:m2.r; vec3 cc=mix(vec3(.062,.088,.026),vec3(.022,.042,.020),smoothstep(.3,.7,sp))*(.55+.95*texture2D(uNoise,p/37.).b*texture2D(uNoise,p/11.).r*1.6); cs=mix(cs,cc,can); hs=mix(hs,.7,can);
      { vec4 s1=texture2D(uNoise,p/2300.+.2),s2=texture2D(uNoise,p/310.+.6); tSnow=smoothstep(900.,1330.,h+520.*(s1.r-.5)+420.*(s2.g-.5)+150.*(m2.r-.5)-slope*330.-70.*n.z); } cs=mix(cs,vec3(.82,.85,.9),tSnow); rs=mix(rs,.65,tSnow);
      float shoreWet=smoothstep(1.5,.35,h+m3.r*.5)*(inN?1.:0.); float wet=max(shoreWet,uWet*.75); cs*=1.-.5*wet*(1.-tSnow); rs=mix(rs,mix(.55,.22,shoreWet),wet*(1.-tSnow)); 
      gAO=mix(1.,.45+.55*smoothstep(0.,.55,hs),1.-gone)*mix(1.,.72,can); gAO*=mix(1.,.6,fo*(1.-smoothstep(300.,900.,dist))*.5);
      tN=normalize(n+ns*(1.-gone)*(1.-tSnow*.7)); tR=rs; diffuseColor.rgb=cs; }`,
    frough: 'roughnessFactor=tR;', fnormal: 'normal=normalize((viewMatrix*vec4(tN,0.)).xyz);',
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = false;
  // min/max height pyramid for culling
  const leaf = 64, half = 12288, LV = 7, fr = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3(), mm = new Map();
  const range = (x, z, s) => { const k = x * 1e6 + z + s * 1e-3, c = mm.get(k); if (c) return c; let lo = 1e9, hi = -1e9; const F = (f, n, sz) => { const c = sz / n, a = Math.max(0, Math.floor((x + sz / 2) / c) - 1), b = Math.min(n - 1, Math.ceil((x + s + sz / 2) / c) + 1), d = Math.max(0, Math.floor((z + sz / 2) / c) - 1), e = Math.min(n - 1, Math.ceil((z + s + sz / 2) / c) + 1), st = Math.max(1, (b - a) >> 5); for (let j = d; j <= e; j += st) for (let i = a; i <= b; i += st) { const v = f[j * n + i]; if (v < lo) lo = v; if (v > hi) hi = v; } }; F(W.far, W.meta.far.n, 24576); if (x < 2048 && x + s > -2048 && z < 2048 && z + s > -2048) F(W.near, W.meta.near.n, 4096); const r = [lo - 4, hi + 6]; mm.set(k, r); return r; };
  const ranges = Array.from({ length: LV }, (_, l) => 165 * 2 ** l);
  function select(cam, count = 0, cull = true, scale = 1) { // returns number of tiles written
    pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pm); const e = cam.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], arr = inst.array;
    const rec = (x, z, l) => { const s = leaf * 2 ** l, r = range(x, z, s); if (r[1] < -2.5 && l < 5) return; box.min.set(x, r[0], z); box.max.set(x + s, r[1], z + s); if (cull && !fr.intersectsBox(box)) return; const dx = Math.max(x - cx, 0, cx - x - s), dz = Math.max(z - cz, 0, cz - z - s), dy = Math.max(cy - r[1], 0) * .8, d = Math.hypot(dx, dz);
      if (l > 0 && Math.max(d, dy) < ranges[l - 1] * scale) { const h = s / 2; rec(x, z, l - 1); rec(x + h, z, l - 1); rec(x, z + h, l - 1); rec(x + h, z + h, l - 1); return; }
      if (count < MAX) { arr[count * 4] = x; arr[count * 4 + 1] = z; arr[count * 4 + 2] = s; arr[count * 4 + 3] = ranges[l] * scale; count++; } };
    const S = leaf * 2 ** (LV - 1); for (let z = -half; z < half; z += S) for (let x = -half; x < half; x += S) rec(x + 1, z + 1, LV - 1); return count; }
  mesh.userData.update = cam => { g.instanceCount = select(cam); inst.needsUpdate = true; };
  mesh.userData.updateAll = (cam, s = .35) => { g.instanceCount = select(cam, 0, false, s); inst.needsUpdate = true; };
  return mesh;
}
