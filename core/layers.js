// E-08 animation layers. A clip's layer: add_clip {layer}, or settings {clipLayers: {Layer: ['clip', 'glob*']}} for
// clips other ops made (the op's own layer wins). Each layer is a mutually exclusive group: a game plays one clip of it
// at a time. Different layers play together, unless settings {layersApart: [['Structural', 'Mechanical'], ...]} says
// those never do. The GLB carries it: scene.extras.animationLayers {groups: {Layer: [clips]}, apart?} and each
// animation's extras.layer.
// check 'layer-clash': two layers that can play together whose clips write the same channel, so one overrides the
// other in the engine. Channels are ids:
//   'bone:<bone>.rotation' | '.translation' | '.scale'   what the GLB bakes for that clip (export's own moved test)
//   'mat:<material>.<property>'                          material tracks (E-07, KHR_animation_pointer), e.g.
//                                                        'mat:lamp.emissiveStrength'
// Material channels come from core/mattrack.js materialChannels(clip) (add_clip materials, E-07); any other kind of
// track can come in through addChannelSource(fn): fn(state, clip) returns an iterable of ids.
import { clipFrames } from './springs.js';
import { quatMul, quatInv, quatRotate, sub } from './math.js';
import { heldAtRest } from './restclip.js';
import * as MT from './mattrack.js'; // (E-07: materialChannels(clip) -> 'mat:<material>.<property>' ids)

const globRe = (s) => new RegExp('^' + String(s).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
const SOURCES = [];
export function addChannelSource(fn) { if (typeof fn === 'function' && !SOURCES.includes(fn)) SOURCES.push(fn); }

// settings.clipLayers / layersApart shape check (settings op)
export function checkLayerSettings(k, v) {
  if (k === 'clipLayers') {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.entries(v).some(([n, c]) => !n || ![c].flat().every((x) => typeof x === 'string' && x)))
      throw new Error(`settings.clipLayers: {LayerName: ['clip', 'glob*', ...]}, e.g. {Mechanical: ['door_*'], Lighting: ['lights_*']} (got ${JSON.stringify(v)})`);
    return Object.fromEntries(Object.entries(v).map(([n, c]) => [n, [c].flat()]));
  }
  if (!Array.isArray(v) || v.some((g) => !Array.isArray(g) || g.length < 2 || g.some((x) => typeof x !== 'string' || !x)))
    throw new Error(`settings.layersApart: a list of layer groups that never play together, e.g. [['Structural', 'Mechanical']] (got ${JSON.stringify(v)})`);
  return v.map((g) => [...g]);
}

// clip name -> layer
export function clipLayers(state, names = null) {
  const m = new Map(), tags = Object.entries(state.settings?.clipLayers || {}).map(([L, pats]) => [L, pats.map(globRe)]);
  for (const c of state.clips || []) {
    if (names && !names.includes(c.name)) continue;
    const L = c.layer ?? tags.find(([, rs]) => rs.some((r) => r.test(c.name)))?.[0];
    if (L != null) m.set(c.name, L);
  }
  return m;
}
const apartOf = (state) => { const s = new Set(); for (const g of state.settings?.layersApart || []) for (const a of g) for (const b of g) if (a !== b) s.add(`${a}\u0000${b}`); return s; };

// what the GLB's scene.extras gets (null: no clip has a layer). names: the clips the file carries.
export function layerGroups(state, names = null) {
  const m = clipLayers(state, names);
  if (!m.size) return null;
  const groups = {};
  for (const [c, L] of m) (groups[L] ||= []).push(c);
  const apart = (state.settings?.layersApart || []).filter((g) => g.some((L) => groups[L]));
  return { groups, ...(apart.length ? { apart } : {}) };
}

// the channels the GLB bakes for one clip: export.js writes a track where the local pose leaves the rest pose
export function boneChannels(bones, clip, settings) {
  const { worlds } = clipFrames(bones, clip, { settings });
  const par = bones.map((b) => (b.parent ? bones.findIndex((x) => x.name === b.parent) : -1));
  const restT = bones.map((b, i) => (par[i] < 0 ? b.head : sub(b.head, bones[par[i]].head)));
  const out = new Set();
  for (const W of worlds) bones.forEach((b, i) => {
    const w = W.get(b.name), pw = par[i] < 0 ? null : W.get(bones[par[i]].name);
    if (!w) return;
    let q = pw ? quatMul(quatInv(pw.q), w.q) : w.q; const l = Math.hypot(...q); q = q.map((x) => x / l);
    const t = w.lt || (pw ? quatRotate(quatInv(pw.q), sub(w.p, pw.p)) : w.p), s = w.ls || w.s || [1, 1, 1], r = b.hideAtRest ? 0 : 1;
    if (Math.abs(q[3]) < 1 - 1e-7) out.add(`bone:${b.name}.rotation`);
    if (Math.hypot(t[0] - restT[i][0], t[1] - restT[i][1], t[2] - restT[i][2]) > 1e-6) out.add(`bone:${b.name}.translation`);
    if (Math.abs(s[0] - r) + Math.abs(s[1] - r) + Math.abs(s[2] - r) > 1e-6) out.add(`bone:${b.name}.scale`);
  });
  if (!out.size) for (const h of heldAtRest(bones, clip)) out.add(`bone:${h.bone}.${h.path}`);
  return out;
}
export function clipChannels(state, bones, clip) {
  const out = boneChannels(bones, clip, state.settings);
  for (const id of MT.materialChannels?.(clip) || []) out.add(String(id));
  for (const fn of SOURCES) { try { for (const id of fn(state, clip) || []) out.add(String(id)); } catch { /* a source that cannot read this clip adds nothing */ } }
  return out;
}

// [{layers: [A, B], clips: [a, b], channels: [...shared ids], onto: [clip names layered onto a base]}], one per pair of
// layers that can play together and share a channel (the clip pair sharing the most). extra(clip) adds channel ids.
export function layerClashes(state, bones, { extra = null } = {}) {
  const m = clipLayers(state), layers = [...new Set(m.values())];
  if (layers.length < 2) return [];
  const apart = apartOf(state), ch = new Map();
  for (const c of state.clips) if (m.has(c.name)) { const s = clipChannels(state, bones, c); if (extra) for (const id of extra(c) || []) s.add(String(id)); ch.set(c.name, s); }
  const by = (L) => [...m].filter(([, x]) => x === L).map(([c]) => c), out = [];
  for (let i = 0; i < layers.length; i++) for (let j = i + 1; j < layers.length; j++) {
    const A = layers[i], B = layers[j];
    if (apart.has(`${A}\u0000${B}`)) continue;
    let best = null;
    for (const a of by(A)) for (const b of by(B)) {
      const sb = ch.get(b), shared = [...ch.get(a)].filter((x) => sb.has(x));
      if (shared.length && (!best || shared.length > best.channels.length)) best = { layers: [A, B], clips: [a, b], channels: shared };
    }
    if (best) { const onto = best.clips.filter((c) => state.clips.find((x) => x.name === c)?.layerOn); out.push({ ...best, ...(onto.length ? { onto } : {}) }); }
  }
  return out;
}
