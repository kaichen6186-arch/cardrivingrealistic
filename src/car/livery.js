// Paint patterns, evaluated per pixel in object space so they wrap over panels without UVs and stay sharp at any distance.
import * as THREE from 'three';
export const PATTERNS = ['Solid', 'Twin stripes', 'Offset stripe', 'Two-tone', 'Side slashes', 'Splinter', 'Fade', 'Race number'];
export function decal(no) { // white roundel with a race number: R = disc, G = digits
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#f00'; x.beginPath(); x.arc(128, 128, 118, 0, 7); x.fill(); x.fillStyle = '#ff0'; x.font = '600 178px "Barlow Condensed",Arial Narrow,Arial'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillText(no, 128, 191); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; }
export const LIVERY = /* glsl */`
uniform int uPat; uniform vec3 uPaint2; uniform sampler2D uDecal; float gPat=0.;
float pAA(float d){ return clamp(.5-d/max(fwidth(d),1e-5),0.,1.); }
void livery(inout vec3 col,vec3 p){ if(uPat==0) return; float m=0.; vec3 c2=uPaint2; float ax=abs(p.x);
  if(uPat==1) m=pAA(abs(ax-.165)-.115);
  else if(uPat==2) m=max(pAA(abs(p.x-.30)-.14),pAA(abs(p.x-.495)-.018));
  else if(uPat==3){ float l=.545+.05*smoothstep(-1.6,1.7,p.z)-.03*sin(p.z*1.4); m=max(pAA(p.y-l),pAA(abs(p.y-l-.035)-.006)); }
  else if(uPat==4){ float s=p.z+(p.y-.55)*1.15, k=smoothstep(.45,.62,ax); m=k>.0?max(max(pAA(abs(s-.50)-.17),pAA(abs(s-.80)-.075)),pAA(abs(s-.985)-.03))*step(.5,k):0.; m=max(m,pAA(p.y-.30-.05*p.z)*step(.5,k)); }
  else if(uPat==5){ vec3 q=p*vec3(1.,1.15,1.)+vec3(0.,0.,p.x*p.x*.25); vec3 c=floor(vec3(dot(q,vec3(.62,.95,1.9)),dot(q,vec3(-1.7,1.35,.95)),dot(q,vec3(1.15,-1.6,1.25)))+vec3(.3,.7,.1)); float h=hash12(c.xy*3.1+c.z*17.7); m=h<.36?1.:0.; if(h>.74){ m=1.; c2=mix(uPaint2,uPaint,.55)*.45; } }
  else if(uPat==6){ float t=smoothstep(-1.25,1.55,p.z+(p.y-.6)*.7); m=clamp(t+(hash12(floor(p.xz*420.)+floor(p.y*420.))-.5)*.16*t*(1.-t)*4.,0.,1.); }
  else if(uPat==7){ m=max(pAA(abs(p.x-.30)-.10),pAA(abs(p.x-.445)-.022)); float s=p.z*.9+p.y*.6; if(ax>.55) m=max(m,pAA(abs(s-1.42)-.16)); }
  col=mix(col,c2,m); gPat=m;
  if(uPat==7&&ax>.5){ vec2 u=vec2(-sign(p.x)*(p.z-.12),p.y-.60)/.52+.5; vec2 dx=dFdx(u),dy=dFdy(u); if(all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))){ vec2 t=textureGrad(uDecal,u,dx,dy).rg; col=mix(col,vec3(.74),t.r); col=mix(col,vec3(.012),t.g); gPat=max(gPat,t.r); } } }`;
