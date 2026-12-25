import * as THREE from 'three';
import { tune } from '../gfx/shared.js';

/** A deliberately simple, lit test surface.  Keeping this in the normal render
 * pipeline means the car, shadows and photo mode can be tested without the map. */
export function makeFlatPlane() {
  const mat = tune(new THREE.MeshStandardMaterial({ color: 0x667064, roughness: .82, metalness: 0 }), {
    defines: { NO_CAR_OCC: 1 },
    fmap: `vec2 gp=abs(fract(vWPos.xz*.5)-.5); vec2 gw=fwidth(vWPos.xz*.5); float gl=max(1.-smoothstep(.0,.035+gw.x,gp.x),1.-smoothstep(.0,.035+gw.y,gp.y)); diffuseColor.rgb*=mix(1.,.72,gl); diffuseColor.rgb*=mix(.88,1.08,fract(floor(vWPos.xz*.5)/2.).x);`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), mat);
  mesh.name = 'flat-test-plane'; mesh.position.y = -.025; mesh.receiveShadow = false;
  return mesh;
}
