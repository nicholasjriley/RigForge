// Light shining through a wing or a fin: for GLBs made with add_membrane {through}. For three.js (WebGL2, r150 or newer). Without it
// the web is an ordinary two-sided surface that stays dark when the light is behind it. Copy this file into a game, then once per GLB:
//
//   import { websLook } from './webs.js';
//   const look = websLook(gltf);     // after you set castShadow / receiveShadow; does nothing to a GLB with no webs
//   look.strength = 1;               // 0 = off, 1 = as the model asks
//
// Shadows of a web follow its frayed edge and its holes. It takes no shadow itself: the light on its far side would be its own shadow.
import { MeshDepthMaterial, MeshDistanceMaterial, RGBADepthPacking } from 'three';

const DIRECT = `#include <lights_physical_pars_fragment>
uniform float uThrough;
void RE_Direct_Web(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
  RE_Direct_Physical(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  float back=saturate(-dot(geometryNormal,directLight.direction)),into=pow(saturate(-dot(geometryViewDir,directLight.direction)),6.);
  vec3 c=material.diffuseColor;c=c*mix(vec3(1.),c/max(max(c.r,max(c.g,c.b)),1e-3),.8);
  reflectedLight.directDiffuse+=uThrough*(back*1.5+into*1.2*step(1e-4,back))*directLight.color*BRDF_Lambert(c);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Web`;

export function websLook(gltf) {
  const root = gltf.scene || gltf, done = new Map(), webs = []; let strength = 1;
  root.traverse((o) => {
    const m = o.isMesh && !Array.isArray(o.material) ? o.material : null, w = m?.userData?.web; if (!w) return; webs.push(o); o.receiveShadow = false;
    if (m.map) { const cut = { map: m.map, alphaTest: 0.35, side: m.side }; o.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, ...cut }); o.customDistanceMaterial = new MeshDistanceMaterial(cut); }
    if (done.has(m)) return; const u = { value: w.through ?? 0.5 }; done.set(m, [u, u.value]);
    const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.uniforms.uThrough = u; s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', DIRECT); };
    m.customProgramCacheKey = () => 'rf-webs' + key(); m.needsUpdate = true;
  });
  return { webs, get strength() { return strength; }, set strength(v) { strength = v; for (const [u, v0] of done.values()) u.value = v0 * v; } };
}
