// A clip of the rest pose: 'shut' for a door modelled shut, 'off' for a lamp that starts dark. The export writes a track
// only where a clip leaves the rest pose, so such a clip had no channels, and a glTF animation without channels is not
// written: the game asked for 'shut' and found nothing. add_clip {holdRest: true} (the tools write it on new ops whose
// keys are all at rest) holds the bones the clip keys at rest instead. export.js, layers.js and contract.js all take the
// list from here, so they agree on which channels the GLB has. Old docs have no holdRest: they export as they did.
import { clipFrames } from './springs.js';
import { clipSampler } from './anim.js';
import { quatMul, quatInv, quatRotate, sub } from './math.js';
import { clipMaterials } from './mattrack.js';

const PATHS = (b) => ({ keys: b.joint?.type === 'slide' ? 'translation' : 'rotation', quats: 'rotation', moves: 'translation', positions: 'translation', scales: 'scale' });
// -> [{bone, path}]: what a holdRest clip keys, once each (only asked for when nothing in the clip moves)
export function heldAtRest(bones, clip) {
  if (!clip?.holdRest) return [];
  const out = new Map(), layers = [];
  for (let c = clip; c; c = c.layerOn) layers.push(c); // (what the clips under it key too)
  for (const b of bones) for (const [k, path] of Object.entries(PATHS(b))) if (layers.some((c) => c[k]?.[b.name]?.length)) out.set(`${b.name}|${path}`, { bone: b.name, path });
  return [...out.values()];
}

// may this add_clip op be one of the rest pose? Zeros, scale 1 or 0, and points and visibility that never change (whether
// those are the rest state is only known in the model). holdRest does nothing in a clip that moves, so a wrong yes is
// harmless. Materials always get a track of their own.
const zero = (v) => [v].flat().every((x) => x === 0), still = (ks) => ks.every((k) => JSON.stringify(k?.[1]) === JSON.stringify(ks[0]?.[1]));
export function restOnly(o) {
  if (o.materials || o.materialSwap || (Array.isArray(o.root) && !o.root.every((k) => zero(k?.[1])))) return false;
  let n = 0;
  const all = (field, ok) => Object.values(o[field] || {}).every((ks) => Array.isArray(ks) && ks.length && ks.every((k) => Array.isArray(k) && k.length === 2 && ok(k[1])) && ++n);
  const scales = Object.values(o.scales || {}).flat().map((k) => k?.[1]).flat();
  return all('keys', zero) && all('moves', zero) && all('morphs', zero) && all('lights', (v) => v === 0 || v === false) &&
    all('quats', (q) => Array.isArray(q) && q.length === 4 && zero(q.slice(0, 3))) && all('scales', () => true) && (scales.every((x) => x === 1) || scales.every((x) => x === 0)) &&
    ['positions', 'visible'].every((f) => Object.values(o[f] || {}).every((ks) => Array.isArray(ks) && ks.length && still(ks) && ++n)) && n > 0;
}

// clips the GLB will not carry: nothing they key leaves the rest pose, and nothing holds it (check's clip-empty)
export function emptyClips(state, bones) {
  const par = new Map(bones.map((b) => [b, bones.find((x) => x.name === b.parent) || null]));
  const moves = (b, W) => {
    const w = W.get(b.name), P = par.get(b), pw = P && W.get(P.name), q = pw ? quatMul(quatInv(pw.q), w.q) : w.q;
    const t = w.lt || (pw ? quatRotate(quatInv(pw.q), sub(w.p, pw.p)) : w.p), h = P ? sub(b.head, P.head) : b.head, s = w.ls || w.s || [1, 1, 1], r = b.hideAtRest ? 0 : 1;
    return Math.abs(q[3]) / Math.hypot(...q) < 1 - 1e-7 || Math.hypot(t[0] - h[0], t[1] - h[1], t[2] - h[2]) > 1e-6 || Math.abs(s[0] - r) + Math.abs(s[1] - r) + Math.abs(s[2] - r) > 1e-6;
  };
  const morphs = new Set((state.morphs || []).map((m) => m.name));
  return (state.clips || []).filter((c) => {
    if (Object.keys(clipMaterials(c) || {}).length) return false;
    if (heldAtRest(bones, c).length || (c.holdRest && Object.keys(c.morphs || {}).length)) return false;
    const { times, worlds } = clipFrames(bones, c, { settings: state.settings });
    if (worlds.some((W) => bones.some((b) => moves(b, W)))) return false;
    if (!morphs.size) return true;
    if (['idle', 'walk', 'run'].includes(c.procedural) && ['blink', 'blink.L', 'blink.R'].some((n) => morphs.has(n))) return false; // (they blink)
    const { fn } = clipSampler(c, bones);
    return !Array.from(times).some((t) => Object.entries(fn(t).morphs || {}).some(([n, v]) => v && morphs.has(n)));
  });
}
