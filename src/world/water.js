import * as THREE from 'three';
import { tune, G } from '../gfx/shared.js';
import { W } from './data.js';
import { HEIGHT_GLSL } from './terrain.js';
export function makeWater() {
  const grp = new THREE.Group();
  const mk = kind => tune(new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: .05, metalness: 0, ior: 1.33 }), { id: 1, defines: { NO_CAR_OCC: 1, WATER: kind },
    fpars: HEIGHT_GLSL + /* glsl */`uniform sampler2D uNoise; vec3 wN; float wR;
      vec2 wv(vec2 p,float sc,vec2 d,float sp){ vec2 u=p*sc+d*uTime*sp; float e=1./256.; float a=texture2D(uNoise,u).r,b=texture2D(uNoise,u+vec2(e,0)).r,c=texture2D(uNoise,u+vec2(0,e)).r; return vec2(a-b,a-c)/e*sc; }`,
    fmap: /* glsl */`{ vec2 p=vWPos.xz; float d=distance(uCamW,vWPos); float bed=terrainH(p), dep=max(vWPos.y-bed,0.); 
      #if WATER==0
      float amp=mix(.35,1.,smoothstep(0.,9.,dep)); vec2 g=wv(p,.004,vec2(.8,.6),.010)*1.5+wv(p,.013,vec2(-.4,.9),.016)*1.1+wv(p,.043,vec2(.7,-.6),.03)*.55; g+=(wv(p,.17,vec2(.3,.8),.07)*.22+wv(p,.61,vec2(-.8,.3),.12)*.055)*smoothstep(260.,30.,d); g*=amp*.62;
      vec3 deep=vec3(.006,.030,.042), shal=vec3(.05,.17,.15); float chop=smoothstep(40.,1500.,d);
      #elif WATER==1
      vec2 g=(wv(p,.02,vec2(.8,.6),.012)*.18+wv(p,.12,vec2(-.4,.9),.03)*.05*smoothstep(200.,20.,d))*(.4+.9*texture2D(uNoise,p/160.).r); vec3 deep=vec3(.010,.026,.022), shal=vec3(.06,.085,.05); float chop=0.;
      #else
      vec2 g=wv(p,.09,vec2(.3,.5),.02)*.018*smoothstep(150.,20.,d); vec3 deep=vec3(.045,.038,.022), shal=vec3(.085,.068,.040); float chop=0.;
      #endif
      if(uRain>0.&&d<60.) g+=(texture2D(uNoise,p*2.1+uTime*vec2(3.1,1.7)).ra-.5)*.12*smoothstep(60.,10.,d);
      float sf=exp(-dep*.42); vec3 c=mix(deep,shal,sf); c=mix(c,vec3(.17,.14,.09)*.8,exp(-dep*2.6)*.8);
      float foam=0.;
      #if WATER==0
      float sw=sin(dep*2.1-uTime*.85+texture2D(uNoise,p*.013).r*7.); float fn=texture2D(uNoise,p*.19+uTime*.012).b*texture2D(uNoise,p*.057-uTime*.006).r*2.2; foam=smoothstep(.55,1.05,(smoothstep(2.2,.15,dep)*.72+smoothstep(.75,1.,sw)*smoothstep(3.6,.6,dep)*.5)+fn*.5-.18)*smoothstep(8.,0.,dep); c=mix(c,vec3(.72,.75,.76),foam*.85);
      #endif
      diffuseColor.rgb=c; wN=normalize(vec3(g.x,1.,g.y)); wR=mix(.035,.21,chop*.9)+foam*.5; 
      #if WATER==2
      vec4 rc=texture2D(uNoise,p*.9); vec2 cell=abs(fract(p*vec2(3.3,1.1))-.5); float sh=smoothstep(.30,.05,length(cell*vec2(1.,1.6)))*step(.25,rc.a); float far=smoothstep(12.,60.,d); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.07,.15,.03),mix(sh*.85,.42,far)); wR=mix(wR,.5,mix(sh,.25,far)*.7);
      #endif
      }`, frough: 'roughnessFactor=wR;', fnormal: 'normal=normalize((viewMatrix*vec4(wN,0.)).xyz);' });
  // sea: radial grid that thins out with distance
  const rings = [0, 30, 80, 180, 400, 900, 2000, 5000, 14000, 40000], seg = 48, pos = [], idx = []; rings.forEach(r => { for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }); for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < seg; i++) { const a = r * seg + i, b = r * seg + (i + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  const sea = new THREE.Mesh(g, mk(0)); sea.frustumCulled = false; sea.name = 'sea'; grp.add(sea);
  const flat = (x, z, w, h, y, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 1, 1).rotateX(-Math.PI / 2), mk(k)); m.position.set(x, y, z); grp.add(m); return m; };
  // lake: elliptical disc matching the terrain bowl (a rectangle's corners poked through the shore as dirt lines)
  const L = W.meta.lake; { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 56).rotateX(-Math.PI / 2).scale(L.rx, 1, L.rz), mk(1)); m.position.set(L.x, L.y, L.z); grp.add(m); }
  const P = W.meta.paddy, pm = mk(2); for (let i = 0; i < 5; i++) { const z1 = i === 0 ? P.z + P.h : P.top - i * P.dz, z0 = i === 4 ? P.z - P.h : P.top - (i + 1) * P.dz; const m = new THREE.Mesh(new THREE.PlaneGeometry(P.w * 2, z1 - z0).rotateX(-Math.PI / 2), pm); m.position.set(P.x, P.y + i * P.step - .14, (z0 + z1) / 2); grp.add(m); }
  grp.userData.update = c => { sea.position.set(c.x, 0, c.z); }; return grp;
}
