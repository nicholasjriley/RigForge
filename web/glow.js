// Light that runs through a body: for GLBs made with add_insides {organs: glow} and glow_clip. For three.js (r150 or newer).
// Without it the glow is there but steady. Copy this file into a game, then:
//
//   import { glowLook } from './glow.js';
//   const glow = glowLook(gltf);                       // does nothing to a GLB with no glow
//   glow.update(clipName, seconds);                    // every frame, after the mixer
//   glow.strength = 1;  glow.power = 1;                // the skin's glow, and the lamps on the body
//   glow.near = 0.8;                                   // lamps sit inside the body: closer than this (metres) they do not burn its own legs white
//   glow.pulse({ dur: 1, width: 0.12, gain: 2 });      // a wave of your own, now (a hit, a call), over any clip
//
// The phase of each vertex (attribute _glow: 0 where a wave starts, 1 where it ends, -1 = steady) comes from the model.
import { Box3, ShaderChunk, Vector3, Vector4 } from 'three';

// the light falls off as if no part of the creature itself were nearer to a lamp than uGlowNear; the world around it is lit as usual
const NEAR = (s, U) => { s.uniforms.uGlowNear = U.uGlowNear; const a = 'max( pow( lightDistance, decayExponent ), 0.01 )', c = ShaderChunk.lights_pars_begin; if (c.includes(a)) s.fragmentShader = s.fragmentShader.replace('#include <lights_pars_begin>', () => 'uniform float uGlowNear;\n' + c.replace(a, 'max( pow( lightDistance * lightDistance + uGlowNear * uGlowNear, 0.5 * decayExponent ), 0.01 )')); };
const MAX = 6, lerp = (a, b, t) => a + (b - a) * t;
export function glowLook(gltf) {
  const root = gltf.scene || gltf, spec = root.userData?.glow || gltf.userData?.glow || {}, waves = Array.from({ length: MAX }, () => new Vector4(0, 1, 0, 0)), U = { uGlowLevel: { value: 1 }, uGlowWave: { value: waves }, uGlowNear: { value: 0 } }, lit = new Set(), mats = new Set(), lamps = [], own = []; let now = 0, last = null, strength = 1, power = 1;
  root.traverse((o) => {
    if (o.isLight && !o.userData.lamp && o.parent?.userData.lamp) o.userData.lamp = o.parent.userData.lamp; if (o.isLight && o.userData.lamp) lamps.push([o, o.userData.lamp, o.intensity]);
    const m = o.isMesh && !Array.isArray(o.material) ? o.material : null; if (!m || !o.geometry.attributes._glow || mats.has(m)) return; mats.add(m); const before = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => { before?.call(m, s, r); Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _glow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = _glow;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vGlow; uniform float uGlowLevel; uniform vec4 uGlowWave[${MAX}];\nfloat rfGlow(float p){ if (p < -0.02) return 1.0; float k = uGlowLevel; for (int i = 0; i < ${MAX}; i++) { float d = (p - uGlowWave[i].x) / uGlowWave[i].y; k += uGlowWave[i].z * exp(-d * d); } return max(k, 0.0); }`).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= rfGlow(vGlow);'); };
    const key = m.customProgramCacheKey?.bind(m); m.customProgramCacheKey = () => 'rf-glow' + (key ? key() : ''); m.needsUpdate = true;
  });
  if (lamps.length) { U.uGlowNear.value = new Box3().setFromObject(root).getSize(new Vector3()).length() / 6; root.traverse((o) => { for (const m of o.isMesh ? [o.material].flat() : []) { if (lit.has(m) || !m.isMeshStandardMaterial) continue; lit.add(m); const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.onBeforeCompile = (s, r) => { was?.call(m, s, r); NEAR(s, U); }; m.customProgramCacheKey = () => 'rf-near' + key(); m.needsUpdate = true; } }); }
  const keyed = (K, t) => { if (!K?.length) return 1; if (t <= K[0][0]) return K[0][1]; for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return lerp(K[i - 1][1], K[i][1], (t - K[i - 1][0]) / (K[i][0] - K[i - 1][0] || 1)); return K[K.length - 1][1]; };
  const api = {
    lamps: lamps.map((l) => l[0]), materials: [...mats], clips: Object.keys(spec.clips || {}),
    get strength() { return strength; }, set strength(v) { strength = v; }, get power() { return power; }, set power(v) { power = v; },
    get near() { return U.uGlowNear.value; }, set near(v) { U.uGlowNear.value = v; },
    at(p) { if (p < -0.02) return 1; let k = U.uGlowLevel.value; for (const w of waves) k += w.z * Math.exp(-(((p - w.x) / w.y) ** 2)); return Math.max(0, k); },
    pulse(w = {}) { own.push({ t: now, dur: 1, from: 0, to: 1, width: 0.15, gain: 2, ...w, born: now }); },
    update(clip, t) { if (last != null && t < last) for (const w of own) w.t -= last - t; last = now = t; const C = spec.clips?.[clip], on = [];
      const put = (w, s) => { const u = s / w.dur, e = 2.2 * w.width; if (s < 0 || u > 1) return false; const a = w.from, b = w.to, d = Math.sign(b - a) || 1; on.push([lerp(a - d * e, b + d * e, u), Math.max(1e-3, w.width), w.gain]); return true; };
      for (const w of C?.waves || []) { if (w.every) { for (let n = Math.floor((t - w.t) / w.every); n >= 0; n--) if (!put(w, t - w.t - n * w.every)) break; } else put(w, t - w.t); }
      for (let i = own.length - 1; i >= 0; i--) if (!put(own[i], t - own[i].t) && t > own[i].t) own.splice(i, 1);
      for (let i = 0; i < MAX; i++) { const w = on[i]; waves[i].set(w ? w[0] : 0, w ? w[1] : 1, w ? w[2] * strength : 0, 0); } U.uGlowLevel.value = keyed(C?.level, t) * strength;
      for (const [l, q, full] of lamps) l.intensity = full * power * api.at(q.phase); },
  };
  api.update(null, 0); return api;
}
