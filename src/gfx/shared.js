// Global lighting model shared by every material: sun with contact-hardening cascades, sky light with terrain/canopy
// occlusion, night lamps, headlights and aerial perspective. Implemented by replacing three.js shader chunks once.
import * as THREE from 'three';
const C = THREE.ShaderChunk;
export const G = {
  uTime: { value: 0 }, uFrame: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3(1, 1, 1) },
  uCsm0: { value: null }, uCsm1: { value: null }, uCsm2: { value: null }, uCsmMat: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uCsmExt: { value: new THREE.Vector4(1, 1, 1, 900) }, uCsmRes: { value: 2048 },
  uWorldMap: { value: null }, uLampMap: { value: null }, uNight: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 },
  uHor: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) }, uZen: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector4(1e-4, 200, 1, .8) }, uSunGlow: { value: new THREE.Vector3() },
  uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uHeadDir: { value: new THREE.Vector3(0, 0, -1) }, uHeadOn: { value: 0 }, uBrakePos: { value: new THREE.Vector4() },
  uCarCube: { value: null }, uCarInv: { value: Array.from({ length: 6 }, () => new THREE.Matrix4()) }, uCarBox: { value: Array.from({ length: 6 }, () => new THREE.Vector4(.86, 2.05, .965, 1.4)) }, uCarN: { value: 1 }, uCarPos: { value: new THREE.Vector4() }, uCarAxis: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)] },
  uCamW: { value: new THREE.Vector3() }, uCamF: { value: new THREE.Vector2(0, -1) }, uHeight: { value: null }, uHeightFar: { value: null }, uMasks: { value: null }, uNoise: { value: null }, uNearRange: { value: new THREE.Vector2(4096, 24576) }, uShadowQ: { value: 1 }, uWind: { value: new THREE.Vector3(1, 0, .4) },
  uFogScale: { value: 1 },
};
export const GLSL_UTIL = /* glsl */`
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
vec2 octE(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); vec2 e=n.xy; if(n.z<0.) e=(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); return e*.5+.5; }
vec3 octD(vec2 e){ e=e*2.-1.; vec3 n=vec3(e,1.-abs(e.x)-abs(e.y)); if(n.z<0.) n.xy=(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); return normalize(n); }
`;
export const GLSL_ATMOS = /* glsl */`
uniform vec3 uHor[16]; uniform vec3 uZen; uniform vec4 uFog; uniform vec3 uSunGlow; uniform vec3 uSunDir; uniform vec3 uCamW; uniform float uFogScale;
vec3 horizonCol(vec3 d){ float a=(atan(d.z,d.x)-atan(uSunDir.z,uSunDir.x))/6.2831853+.5; a=fract(a)*16.-.5; float i=floor(a),f=a-i; f=f*f*(3.-2.*f); return mix(uHor[int(mod(i,16.))],uHor[int(mod(i+1.,16.))],f); }
vec3 aerial(vec3 col, vec3 wp, float occ){
  vec3 v=wp-uCamW; float d=length(v); vec3 r=v/max(d,1e-3); float H=uFog.y; float k=v.y/H;
  float od=uFog.x*uFogScale*d*exp(-max(uCamW.y,0.)/H)*(abs(k)<1e-3?1.:(1.-exp(-k))/k);
  vec3 ext=exp(-od*vec3(.82,1.,1.28)), ins=1.-exp(-od*vec3(.66,.95,1.45));
  float mu=max(dot(r,uSunDir),0.); vec3 air=mix(horizonCol(r),uZen,.18+.25*max(r.y,0.))*uFog.w+uSunGlow*(pow(mu,6.)*.35+pow(mu,48.)*.5)*occ;
  return col*ext+air*ins; }
`;
const FRAG_PARS = /* glsl */`
#ifndef OBJ_ID
#define OBJ_ID 0.
#endif
layout(location=1) out highp vec4 gOut;
varying vec3 vWPos;
uniform float uTime,uFrame,uNight,uWet,uRain,uShadowQ; uniform vec3 uSunCol; uniform sampler2D uCsm0,uCsm1,uCsm2,uWorldMap,uLampMap; uniform mat4 uCsmMat[3]; uniform vec4 uCsmExt; uniform float uCsmRes;
uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir; uniform float uHeadOn; uniform vec4 uBrakePos; uniform mat4 uCarInv[6]; uniform vec4 uCarBox[6]; uniform int uCarN;
${GLSL_UTIL}
${GLSL_ATMOS}
float gCO=1.; float gAO=1.; float gSunVis=1.; float gTrans=0.; vec3 gTransCol=vec3(1.); vec3 gEmit=vec3(0.); vec3 gN=vec3(0.,1.,0.);
vec2 vogel(int i,float n,float phi){ float r=sqrt((float(i)+.5)/n), t=float(i)*2.39996+phi; return r*vec2(cos(t),sin(t)); }
float csmLook(sampler2D t,vec3 c,float ext,float minPen,float bias,float phi,int nB,int nP){
  float wuv=1./(ext*2.), z=c.z-bias/uCsmExt.w, zb=0., nb=0.; 
  for(int i=0;i<nB;i++){ float d=texture2D(t,c.xy+vogel(i,float(nB),phi)*max(minPen*2.5,.16)*wuv).r; if(d<z){ zb+=d; nb+=1.; } }
  if(nb<.5) return 1.;
  float pen=clamp((c.z-zb/nb)*uCsmExt.w*.011,minPen,1.2)*wuv, s=0.;
  for(int i=0;i<nP;i++) s+=step(z,texture2D(t,c.xy+vogel(i,float(nP),phi+1.7)*pen).r);
  return s/float(nP); }
float sunShadow(vec3 w,vec3 n){
  float phi=ign(gl_FragCoord.xy+5.588238*mod(uFrame,64.))*6.2831853; vec2 wuv=w.xz/4096.+.5; vec4 wm=texture2D(uWorldMap,wuv); 
  #ifdef TREE_TOP
  float far=wm.r;
  #else
  float far=wm.a;
  #endif
  if(abs(w.x)>2040.||abs(w.z)>2040.){ far=1.; wm=vec4(1.); }
  vec3 c; float e; bool hq=uShadowQ>6.;
  c=(uCsmMat[0]*vec4(w+n*.02,1.)).xyz; e=max(abs(c.x-.5),abs(c.y-.5)); if(e<.485) return wm.r*csmLook(uCsm0,c,uCsmExt.x,.014,.02,phi,hq?14:6,hq?28:10);
  c=(uCsmMat[1]*vec4(w+n*.09,1.)).xyz; e=max(abs(c.x-.5),abs(c.y-.5)); if(e<.49) return wm.r*csmLook(uCsm1,c,uCsmExt.y,.07,.08,phi,hq?9:4,hq?18:8);
  c=(uCsmMat[2]*vec4(w+n*.5,1.)).xyz; e=max(abs(c.x-.5),abs(c.y-.5)); if(e<.495){ float s=csmLook(uCsm2,c,uCsmExt.z,.3,.4,phi,hq?6:1+int(uShadowQ),hq?12:5); return mix(s*wm.r,far,smoothstep(.36,.49,e)); }
  return far; }
// soft contact darkening beneath the car (what an ambient-occlusion ray would find)
float carOcc(vec3 w,vec3 n){ float r=1.; for(int i=0;i<uCarN;i++){ vec3 q=(uCarInv[i]*vec4(w,1.)).xyz; if(dot(q,q)>16.) continue; float up=clamp(.35+.65*n.y,0.,1.);
  vec2 o=max(abs(q.xz)-uCarBox[i].xy,0.); float k=exp(-dot(o,o)*9.)*clamp((1.-q.y)*.95,0.,1.)*up; vec2 e=(abs(q.xz)-uCarBox[i].zw)/vec2(.15,.21); float tyre=exp(-dot(e,e)*.55)*clamp(1.-q.y*4.,0.,1.); r*=(1.-.93*k)*(1.-.9*tyre*up); } return r; }
vec3 lampPattern(vec3 L){ float f=dot(L,uHeadDir); if(f<.3) return vec3(0.); vec3 r=normalize(cross(uHeadDir,vec3(0,1,0))); vec3 u=cross(r,uHeadDir); float h=dot(L,r)/f, v=dot(L,u)/f;
  float cut=smoothstep(.035,-.02,v-.02*smoothstep(-.02,.05,h)); float beam=exp(-h*h*2.4)*(exp(-pow(max(-v-.03,0.)*5.2,2.))*1.+.05); float hot=exp(-h*h*26.-pow((v+.022)*24.,2.))*2.6; return vec3(1.,.97,.9)*(cut*(beam+hot)+.012)*smoothstep(.32,.86,f); }
`;
C.clipping_planes_pars_fragment = FRAG_PARS;
C.fog_pars_vertex = 'varying vec3 vWPos;\n#ifdef CUSTOM_VPARS\nCUSTOM_VPARS\n#endif';
C.fog_vertex = `{ vec4 wp4=vec4(transformed,1.);
#ifdef USE_BATCHING
wp4=batchingMatrix*wp4;
#endif
#ifdef USE_INSTANCING
wp4=instanceMatrix*wp4;
#endif
vWPos=(modelMatrix*wp4).xyz; }`;
C.fog_pars_fragment = ''; C.shadowmap_pars_vertex = ''; C.shadowmap_vertex = ''; C.shadowmap_pars_fragment = '';
C.lights_fragment_begin = /* glsl */`
vec3 geometryPosition=-vViewPosition; vec3 geometryNormal=normal; vec3 geometryViewDir=normalize(vViewPosition); vec3 geometryClearcoatNormal=vec3(0.);
#ifdef USE_CLEARCOAT
geometryClearcoatNormal=clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
 float dotNVi=saturate(dot(normal,geometryViewDir)); if(material.iridescenceThickness==0.0) material.iridescence=0.0; else material.iridescence=saturate(material.iridescence);
 if(material.iridescence>0.0){ material.iridescenceFresnel=evalIridescence(1.0,material.iridescenceIOR,dotNVi,material.iridescenceThickness,material.specularColor); material.iridescenceF0=Schlick_to_F0(material.iridescenceFresnel,1.0,dotNVi); }
#endif
gN=inverseTransformDirection(normal,viewMatrix);
IncidentLight directLight; directLight.visible=true;
vec4 worldM=texture2D(uWorldMap,vWPos.xz/4096.+.5); float skyVis=max(abs(vWPos.x),abs(vWPos.z))>2040.?1.:worldM.b;
#ifdef TREE_TOP
skyVis=mix(skyVis,1.,.55);
#endif
#ifndef NO_CAR_OCC
gCO=carOcc(vWPos,gN); skyVis*=gCO;
#endif
gSunVis=sunShadow(vWPos,normalize(gN));
directLight.direction=normalize((viewMatrix*vec4(uSunDir,0.)).xyz); directLight.color=uSunCol*gSunVis;
RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
if(gTrans>0.){ float bl=dot(gN,uSunDir); vec3 V=normalize(uCamW-vWPos); float fw=pow(saturate(dot(-V,uSunDir)),6.); reflectedLight.directDiffuse+=directLight.color*gTransCol*gTrans*RECIPROCAL_PI*(saturate(.35-bl*.75)*.75+fw*1.1); }
vec3 irradiance=vec3(0.); vec3 iblIrradiance=vec3(0.); vec3 radiance=vec3(0.); vec3 clearcoatRadiance=vec3(0.);
if(uNight>0.){ vec3 lamp=texture2D(uLampMap,vWPos.xz/4096.+.5).rgb; lamp*=lamp*26.*uNight; irradiance+=lamp*(.4+.6*saturate(gN.y));
 #ifdef CAR_ENV
 directLight.color=lamp*.7; directLight.direction=normalize((viewMatrix*vec4(.2,1.,.1,0.)).xyz); RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
 #endif
}
#ifndef CAR_ENV
if(uHeadOn>0.){ for(int i=0;i<2;i++){ vec3 l=uHeadPos[i]-vWPos; float d2=dot(l,l); if(d2<22500.){ vec3 L=l*inversesqrt(d2); vec3 e=lampPattern(-L); if(e.x>1e-4){ directLight.direction=normalize((viewMatrix*vec4(L,0.)).xyz); directLight.color=e*uHeadOn*1500./(d2+3.); irradiance+=directLight.color*(.10+.12*saturate(dot(gN,L)+.4)); RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight); } } } }
if(uBrakePos.w>0.){ vec3 l=uBrakePos.xyz-vWPos; float d2=dot(l,l); if(d2<150.){ vec3 L=l*inversesqrt(d2); irradiance+=vec3(1.,.03,.01)*uBrakePos.w*saturate(dot(L,uHeadDir)+.25)*(.3+.7*saturate(dot(gN,L)))/(d2+.6); } }
#endif
`;
C.lights_fragment_maps = /* glsl */`
#if defined( USE_ENVMAP )
 iblIrradiance+=getIBLIrradiance(geometryNormal)*skyVis*gAO;
 float rO=mix(skyVis,1.,.35*gCO)*clamp(gAO*1.3,0.,1.);
 vec3 rad=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness);
 radiance+=rad*rO;
 #ifdef USE_CLEARCOAT
 clearcoatRadiance+=getIBLRadiance(geometryViewDir,geometryClearcoatNormal,material.clearcoatRoughness)*rO;
 #endif
#endif`;
C.lights_fragment_end = /* glsl */`
RE_IndirectDiffuse(irradiance,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
RE_IndirectSpecular(radiance,iblIrradiance,clearcoatRadiance,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);`;
C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment.replace('vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );', `
#ifdef CAR_ENV
 vec4 envMapColor=vec4(min(textureLod(uCarCube,reflectVec,roughness<.02?0.:clamp(6.5+log2(roughness)*1.5,0.,7.)).rgb,vec3(60.)),1.);
#else
 vec4 envMapColor=textureCubeUV(envMap,envMapRotation*reflectVec,roughness);
#endif`);
C.envmap_physical_pars_fragment = `#ifdef CAR_ENV\nuniform samplerCube uCarCube;\n#endif\n` + C.envmap_physical_pars_fragment;
if (!C.envmap_physical_pars_fragment.includes('uCarCube')) console.error('envmap patch failed');
C.opaque_fragment = /* glsl */`
outgoingLight+=gEmit;
#ifdef GLASS
 float gf=saturate(luminance(totalSpecular)*0.+pow(1.-saturate(dot(normal,normalize(vViewPosition))),5.)*.9+.05); gl_FragColor=vec4(totalSpecular+totalDiffuse*0.+gEmit,mix(diffuseColor.a,1.,gf));
#else
 vec3 ind=reflectedLight.indirectDiffuse+reflectedLight.indirectSpecular; float ambF=clamp(luminance(ind)/max(luminance(outgoingLight),1e-4),0.,1.);
 gl_FragColor=vec4(outgoingLight,ambF);
#endif`;
C.fog_fragment = `gl_FragColor.rgb=aerial(gl_FragColor.rgb,vWPos,mix(.35,1.,gSunVis));
#ifdef GLASS
gl_FragColor.rgb*=1.;
#endif`;
C.dithering_fragment = `gOut=vec4(octE(normalize(gN)),roughnessFactor,OBJ_ID/255.);`;

/** hook a three material into the shared lighting. opts: {defines, uniforms, vpars, vbegin, vnormal, fpars, fmap, frough, fnormal, id} */
export function tune(m, o = {}) {
  m.defines = { ...(m.defines || {}), ...(o.defines || {}) }; if (o.id) m.defines.OBJ_ID = o.id.toFixed(1);
  const key = JSON.stringify([o.defines, o.id, o.vpars, o.vbegin, o.vnormal, o.fpars, o.fmap, o.frough, o.fnormal, o.fend]); let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  m.customProgramCacheKey = () => 'k' + h;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, G, o.uniforms || {});
    if (o.vpars) s.vertexShader = s.vertexShader.replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\n' + o.vpars);
    if (o.vnormal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + o.vnormal);
    if (o.vbegin) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + o.vbegin);
    let f = s.fragmentShader;
    if (o.fpars) f = f.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + o.fpars);
    if (o.fmap) f = f.replace('#include <map_fragment>', '#include <map_fragment>\n' + o.fmap);
    if (o.frough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.frough);
    if (o.fnormal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.fnormal);
    if (o.fend) f = f.replace('#include <lights_fragment_begin>', o.fend + '\n#include <lights_fragment_begin>');
    s.fragmentShader = f; m.userData.shader = s;
  };
  return m;
}
// packed detail maps: normal.xy in RG, roughness (or height) in B
export const PACKED = /* glsl */`
vec3 pn(vec3 t,float s){ vec2 n=(t.xy*2.-1.)*s; return vec3(n,sqrt(max(1.-dot(n,n),.05))); }
mat3 cotFrame(vec3 N,vec3 p,vec2 uv){ vec3 a=dFdx(p),b=dFdy(p); vec2 c=dFdx(uv),d=dFdy(uv); vec3 e=cross(b,N),f=cross(N,a); vec3 T=e*c.x+f*d.x,B=e*c.y+f*d.y; float i=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20)); return mat3(T*i,B*i,N); }`;
/** standard textured material using *_c and *_n packed maps */
export function packedMat(c, n, o = {}) {
  const u = { uPN: { value: n }, uNS: { value: o.normalScale ?? 1 }, uRM: { value: new THREE.Vector2(o.roughMul ?? 1, o.roughAdd ?? 0) }, ...(o.uniforms || {}) };
  const m = new THREE.MeshStandardMaterial({ map: c, color: o.color ?? 0xffffff, roughness: 1, metalness: o.metalness ?? 0, side: o.side ?? THREE.FrontSide, alphaTest: o.alphaTest ?? 0, vertexColors: !!o.vertexColors });
  if (o.emissiveMap) { m.emissiveMap = o.emissiveMap; m.emissive.set(0xffffff); m.emissiveIntensity = 0; }
  return tune(m, { ...o, uniforms: u, fpars: PACKED + 'uniform sampler2D uPN; uniform float uNS; uniform vec2 uRM; vec3 tPN;' + (o.fpars || ''),
    fmap: 'tPN=texture2D(uPN,vMapUv).rgb;' + (o.fmap || ''), frough: 'roughnessFactor=clamp(tPN.b*uRM.x+uRM.y,.04,1.); { float up=saturate(inverseTransformDirection(normalize(vNormal),viewMatrix).y); roughnessFactor=mix(roughnessFactor,roughnessFactor*.35,uWet*(.35+.5*up)); diffuseColor.rgb*=1.-.35*uWet*(.4+.6*up); }' + (o.frough || ''),
    fnormal: 'normal=normalize(cotFrame(normal,-vViewPosition,vMapUv)*pn(tPN,uNS));' + (o.fnormal || '') });
}
