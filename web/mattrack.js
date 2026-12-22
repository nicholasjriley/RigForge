// E-07 material tracks in the viewer: three.js (r170) GLTFLoader skips KHR_animation_pointer channels (no node), so
// the material ones Rig Forge writes (core/mattrack.js) are turned into keyframe tracks on the loaded clips here:
//   /materials/<i>/emissiveFactor                                         -> material.emissive
//   /materials/<i>/extensions/KHR_materials_emissive_strength/emissiveStrength -> material.emissiveIntensity
//   /materials/<i>/pbrMetallicRoughness/baseColorFactor (its alpha)      -> material.opacity
// One track per mesh drawn with that glTF material (matched by name: the viewer clones materials per mesh), bound by
// the mesh's uuid, so the clip's own mixer plays, scrubs and resets them with the bones. Other pointers are skipped.
import * as THREE from 'three';

const KINDS = [
  [/^\/materials\/(\d+)\/emissiveFactor$/, 'emissive', 3],
  [/^\/materials\/(\d+)\/extensions\/KHR_materials_emissive_strength\/emissiveStrength$/, 'emissiveIntensity', 1],
  [/^\/materials\/(\d+)\/pbrMetallicRoughness\/baseColorFactor$/, 'opacity', 4],
];
// -> the number of tracks added. root: the model (meshes under an attached prop, userData.attached, are left alone)
export async function pointerTracks(gltf, root) {
  const J = gltf.parser.json, P = gltf.parser;
  if (!(J.extensionsUsed || []).includes('KHR_animation_pointer') || gltf.userData?.rfPointerTracks != null) return gltf.userData?.rfPointerTracks || 0;
  const byName = new Map();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    for (let p = o; p && p !== root; p = p.parent) if (p.userData?.attached) return;
    if (!byName.has(o.material.name)) byName.set(o.material.name, []);
    byName.get(o.material.name).push(o);
  });
  let n = 0;
  for (const [ai, a] of (J.animations || []).entries()) {
    const clip = gltf.animations[ai];
    if (!clip) continue;
    for (const ch of a.channels || []) {
      const ptr = ch.target?.extensions?.KHR_animation_pointer?.pointer;
      if (!ptr || ch.target.node != null) continue;
      const kind = KINDS.map(([re, prop, w]) => [re.exec(ptr), prop, w]).find(([m]) => m);
      if (!kind) continue;
      const [m, prop, w] = kind, meshes = byName.get(J.materials?.[Number(m[1])]?.name) || [];
      if (!meshes.length) continue;
      const s = a.samplers[ch.sampler];
      const [inp, out] = await Promise.all([P.getDependency('accessor', s.input), P.getDependency('accessor', s.output)]);
      const times = Array.from(inp.array), src = out.array, vals = w === 4 ? Array.from({ length: src.length >> 2 }, (_, i) => src[i * 4 + 3]) : Array.from(src);
      const interp = s.interpolation === 'STEP' ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
      const Track = w === 3 ? THREE.ColorKeyframeTrack : THREE.NumberKeyframeTrack;
      for (const o of meshes) { clip.tracks.push(new Track(`${o.uuid}.material.${prop}`, times, vals, interp)); n++; }
    }
    clip.resetDuration();
  }
  (gltf.userData ||= {}).rfPointerTracks = n; // (the same file shown again: its clips have them already)
  return n;
}
