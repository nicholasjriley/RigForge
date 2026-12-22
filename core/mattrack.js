// E-07 material tracks: add_clip materials:{<material>: {emissiveStrength, emissive, opacity}} keys a material's glow
// strength, glow colour and opacity (a fade) over a clip. The GLB carries them as KHR_animation_pointer channels
// (target.path 'pointer', no node, extensions.KHR_animation_pointer.pointer = '/materials/<i>/...').
// glTF-Transform 4.5 has no KHR_animation_pointer support: it writes a node-less channel but neither writes nor reads
// target.extensions. So the channels are written with extras.rfPointer = [material name, sub-path] and patchPointers()
// turns those into real pointers in the GLB's JSON after writing (as core/lod.js patchLods and core/colliders.js
// patchPhysics do). Reading such a GLB back through glTF-Transform loses the pointer (its prune drops node-less
// channels; a plain re-write leaves an invalid {path:'pointer'} channel): post-process the GLB with other tools, or not at all.
// Engines that read pointer tracks (late 2026): Babylon.js (loader, experimental), Godot 4.4+, Blender 4.3+ (experimental),
// UnityGLTF, three.js only with a plugin (@needle-tools/three-animation-pointer; the Rig Forge viewer has its own hook,
// web/mattrack.js). Stock three.js GLTFLoader, Unity glTFast and Unreal skip the channels: the material stays at rest.
import { clipFrames } from './springs.js';
import { interpKeys } from './anim.js';

export const MAT_PROPS = ['emissiveStrength', 'emissive', 'opacity'];
const PTR = {
  emissiveStrength: '/extensions/KHR_materials_emissive_strength/emissiveStrength',
  emissive: '/emissiveFactor',
  opacity: '/pbrMetallicRoughness/baseColorFactor',
};
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// add_clip apply: check the param and return what the clip stores (emissive colours parsed to sRGB [r,g,b] 0..1).
// presets / materials: the names a key may target; parseColor is passed in (ops.js imports this file).
export function clipMaterialsParam(state, materials, { presets, parseColor, closestName }) {
  if (materials == null) return null;
  if (typeof materials !== 'object' || Array.isArray(materials)) throw new Error("add_clip.materials: { <material>: { emissiveStrength: [[t, k], ...], emissive: [[t, '#hex'], ...], opacity: [[t, 0..1], ...] } }");
  const names = [...Object.keys(presets), ...Object.keys(state.materials || {})], out = {};
  for (const [mn, props] of Object.entries(materials)) {
    if (!presets[mn] && !state.materials?.[mn]) { const h = closestName(mn, names); throw new Error(`add_clip.materials: no material '${mn}'${h ? `; did you mean '${h}'?` : ''}. Key a preset (${Object.keys(presets).slice(0, 12).join(', ')}, ...) or a name from add_material, the one the glowing / fading parts use (material:'<name>')`); }
    if (!props || typeof props !== 'object' || Array.isArray(props) || !Object.keys(props).length) throw new Error(`add_clip.materials.${mn}: { emissiveStrength | emissive | opacity: [[time, value], ...] }`);
    const o = {};
    for (const [k, keys] of Object.entries(props)) {
      if (!MAT_PROPS.includes(k)) { const h = closestName(k, MAT_PROPS); throw new Error(`add_clip.materials.${mn}: '${k}' is not a material track${h ? `; did you mean '${h}'?` : ''} (${MAT_PROPS.join(', ')}). Metal and roughness do not animate; a colour change of the surface itself is a gesture or a second part`); }
      const want = k === 'emissive' ? 'a colour (#hex)' : k === 'opacity' ? 'opacity 0..1' : 'strength >= 0 (1 = the material as built)';
      const bad = !Array.isArray(keys) || !keys.length || keys.some((x, i) => !Array.isArray(x) || x.length !== 2 || !Number.isFinite(x[0]) || x[0] < 0 || (i && x[0] < keys[i - 1][0]));
      if (bad) throw new Error(`add_clip.materials.${mn}.${k}: [[time, ${want}], ...] with increasing times from 0`);
      o[k] = keys.map(([t, v]) => {
        if (k === 'emissive') { try { return [t, parseColor(v)]; } catch { throw new Error(`add_clip.materials.${mn}.emissive: bad colour ${JSON.stringify(v)} at t=${t} (give '#ffaa33')`); } }
        if (!Number.isFinite(v) || v < 0 || (k === 'opacity' && v > 1)) throw new Error(`add_clip.materials.${mn}.${k}: ${want}, got ${JSON.stringify(v)} at t=${t}`);
        return [t, v];
      });
    }
    out[mn] = o;
  }
  return out;
}

// add_clip materialSwap (the fallback for engines that skip pointer tracks): each opacity track also switches the solids
// made of that material off where the fade crosses 50% (and back on where it rises past it), as add_clip visible keys
// (core/visibility.js: STEP scale keys every engine plays). A pop, not a fade. Keys the op's own visible gives win.
// -> the visible spec to use (p.visible merged with the derived keys)
export function materialSwapKeys(state, p, deps) {
  const mats = clipMaterialsParam(state, p.materials, deps) || {}, vis = { ...(p.visible || {}) }, made = [];
  const fades = Object.entries(mats).filter(([, q]) => q.opacity);
  if (!fades.length) throw new Error('add_clip.materialSwap goes with materials opacity tracks (it switches the solids of a fading material off where the fade crosses 50%): add materials:{<material>:{opacity:[[0,1],[1,0]]}}');
  for (const [mn, q] of fades) {
    const solids = state.solids.filter((s) => s.material === mn && s.bone);
    if (!solids.length) throw new Error(`add_clip.materialSwap: no solid on a bone is made of '${mn}' (flesh and skinned solids cannot be switched off by a bone; their fade plays only where pointer tracks do). Drop materialSwap, or make the fading piece add_solid {bone, material:'${mn}'}`);
    const k = q.opacity, keys = [[0, k[0][1] >= 0.5]];
    for (let i = 1; i < k.length; i++) {
      const [t0, a0] = k[i - 1], [t1, a1] = k[i];
      if ((a0 >= 0.5) !== (a1 >= 0.5)) keys.push([+(t0 + ((0.5 - a0) / (a1 - a0)) * (t1 - t0)).toFixed(4), a1 >= 0.5]);
    }
    for (const s of solids) if (!vis[s.name]) { vis[s.name] = keys; made.push(s.name); }
  }
  return { visible: vis, swapped: made };
}

// the material keys a clip plays: a layered clip (add_clip onto) gets its base's, its own replacing them per track
export function clipMaterials(clip) {
  const base = clip?.layerOn ? clipMaterials(clip.layerOn) : null, own = clip?.materials || null;
  if (!base) return own;
  if (!own) return base;
  const r = { ...base };
  for (const [m, p] of Object.entries(own)) r[m] = { ...(base[m] || {}), ...p };
  return r;
}

// E-08 (layer conflicts): the material channels a clip keys, as 'mat:<material>.<property>' ids, e.g.
// ['mat:lamp.emissiveStrength', 'mat:glass.opacity']. A layered clip lists its base's too.
export function materialChannels(clip) {
  const m = clipMaterials(clip);
  return m ? Object.entries(m).flatMap(([n, p]) => Object.keys(p).filter((k) => MAT_PROPS.includes(k)).map((k) => `mat:${n}.${k}`)) : [];
}

// material name -> Set of the properties any clip keys (empty Map: a doc with no material tracks, exported as before)
export function trackedMaterials(state) {
  const out = new Map();
  for (const c of state.clips || []) for (const [n, p] of Object.entries(clipMaterials(c) || {})) { if (!out.has(n)) out.set(n, new Set()); for (const k of Object.keys(p)) out.get(n).add(k); }
  return out;
}

// glTF material setup for a tracked material (export matFor): opacity needs alphaMode BLEND (a material that was
// opaque becomes BLEND at alpha 1, so the fade can play); emissiveStrength needs the KHR_materials_emissive_strength
// object to exist for the pointer to resolve (strength 1 when the material had none = the same look).
export function prepTracked(g, props, emStr) {
  if (!props) return;
  if (props.has('opacity') && g.getAlphaMode() !== 'BLEND') g.setAlphaMode('BLEND');
  if (props.has('emissiveStrength') && !g.getExtension('KHR_materials_emissive_strength')) g.setExtension('KHR_materials_emissive_strength', emStr(1));
}

// The pointer channels, added after the rig-mode / crowd passes (their prune would drop node-less channels).
// glMats: table index -> glTF material; anims: by clip name. -> report {channels, materials, notes?}
export function addMaterialTracks(doc, { state, bones, table, glMats, acc, fps, skip = [], rigMode = 'skinned' }) {
  const root = doc.getRoot(), rep = { channels: 0, materials: [], pointer: 'KHR_animation_pointer' }, notes = [];
  const used = new Map(); // material name -> [glTF material, rest strength]
  for (const [mi, g] of glMats) { const m = table[mi]; if (!m) continue; if (!used.has(m.name)) used.set(m.name, []); used.get(m.name).push(g); }
  if (rigMode === 'static') { notes.push("rig 'static' carries no clips, so no material tracks"); rep.notes = notes; return rep; }
  const unseen = new Set();
  for (const clip of state.clips || []) {
    const mats = clipMaterials(clip);
    if (!mats || skip.includes(clip.name)) continue;
    const { times } = clipFrames(bones, clip, { fps, settings: state.settings });
    const mode = clip.interp === 'ease' ? 'ease' : 'linear', loop = clip.loop !== false, D = times[times.length - 1];
    let anim = root.listAnimations().find((a) => a.getName() === clip.name);
    if (!anim) { anim = doc.createAnimation(clip.name); if (clip.loop === false) anim.setExtras({ loop: false }); }
    const input = anim.listSamplers()[0]?.getInput() || acc('SCALAR', times);
    for (const [mn, props] of Object.entries(mats)) {
      const gs = used.get(mn);
      if (!gs?.length) { unseen.add(mn); continue; }
      for (const g of gs) {
        const restK = g.getExtension('KHR_materials_emissive_strength')?.getEmissiveStrength() ?? 1;
        for (const [k, keys0] of Object.entries(props)) {
          const keys = k === 'emissive' ? keys0.map(([tk, c]) => [tk, c.map(toLinear)]) : keys0; // (colours fade in linear light, as the GLB plays them)
          const w = k === 'emissive' ? 3 : k === 'opacity' ? 4 : 1, out = new Float32Array(times.length * w);
          times.forEach((t, f) => {
            const v = interpKeys(keys, Math.min(t, D), mode, loop, D);
            if (k === 'emissive') out.set(v, f * 3);
            else if (k === 'opacity') out.set([1, 1, 1, Math.max(0, Math.min(1, v))], f * 4);
            else out[f] = Math.max(0, v * restK);
          });
          const s = doc.createAnimationSampler().setInput(input).setOutput(acc(w === 1 ? 'SCALAR' : w === 3 ? 'VEC3' : 'VEC4', out)).setInterpolation('LINEAR');
          anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetPath('pointer').setSampler(s).setExtras({ rfPointer: [g.getName(), PTR[k]] }));
          rep.channels++;
        }
        if (!rep.materials.includes(g.getName())) rep.materials.push(g.getName());
      }
    }
  }
  if (unseen.size) notes.push(`${[...unseen].map((n) => `'${n}'`).join(', ')}: keyed but no glTF material of that name in this file (no part uses it${state.settings?.textures === 'bake' ? ', or its parts mix it with other materials and were baked into the atlas: give the glowing / fading piece its own part' : ''})`);
  if (notes.length) rep.notes = notes;
  return rep;
}

// After writing: extras.rfPointer -> target.extensions.KHR_animation_pointer.pointer (/materials/<index>/...), and
// KHR_animation_pointer in extensionsUsed (not required: a loader without it skips the channels and the file still loads).
export function patchPointers(glb) {
  const buf = Buffer.from(glb), jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen).replace(/\s+$/, ''));
  const rest = buf.subarray(20 + jsonLen);
  let n = 0;
  for (const a of json.animations || []) {
    a.channels = (a.channels || []).filter((c) => {
      const p = c.extras?.rfPointer;
      if (!p) return true;
      delete c.extras.rfPointer; if (!Object.keys(c.extras).length) delete c.extras;
      const mi = (json.materials || []).findIndex((m) => m.name === p[0]);
      if (mi < 0) return false; // (the material went away in a crowd / rig pass)
      c.target = { path: 'pointer', extensions: { KHR_animation_pointer: { pointer: `/materials/${mi}${p[1]}` } } };
      n++;
      return true;
    });
  }
  if (!n && !(json.animations || []).some((a) => !a.channels.length)) return glb;
  if (json.animations) { json.animations = json.animations.filter((a) => a.channels.length); if (!json.animations.length) delete json.animations; }
  if (n) json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'KHR_animation_pointer'])];
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16, 'ascii');
  return new Uint8Array(Buffer.concat([head, js, rest]));
}
