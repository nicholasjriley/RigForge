// beat_clip: an animation described as BEATS (what each bone does, and when), compiled into an ordinary sampled clip.
// The point is to keep the 3D maths on rig-forge's side, so a small model only says "the right hand reaches the hat
// brim from 0.3 s to 0.9 s and holds on; the hat lifts and tips; the hand lets go and goes back":
//   rotate / value  - turn a bone (euler degrees, or one number for a hinge / slide joint), on top of the base clip
//   move            - shift a bone by [dx,dy,dz] in its parent's frame, on top of the base clip
//   reach           - take a bone (an IK target, a control) to a POINT ON ANOTHER BONE and stay on it while that bone
//                     moves (a hand on a hat, a foot on a pedal), until `release` (default: the bone's next beat)
//   carry           - make a bone follow another bone rigidly from the grab time (the hat rides in the hand) until release
//   back            - return to the base pose
// Beats blend in over `at: [start, end]` with an ease; a later beat blends from wherever the earlier ones left the
// bone. A `base` clip (a ride loop, a walk) plays underneath and the beats layer on top, so the gesture keeps the
// pedalling going and the hand stays on the hat even though the head the hat sits on is rocking.
// Compiled at apply time by solving the real pose (IK included) at every frame, so export, check and the GLB path see
// a plain keyed clip (quats / keys / moves), sampled at the same times the GLB bakes.
import { sortBones } from './skeleton.js';
import { worldPose, clipSampler } from './anim.js';
import { jointType, axisOf, twistAngle } from './rig.js';
import * as OPSMOD from './ops.js'; // (a cycle: ops.js imports this file, so ops is only used at call time)
const parseRef = (...a) => OPSMOD.parseRef(...a), resolvePoint = (...a) => OPSMOD.resolvePoint(...a);
import { clipReport } from './mech.js';
import { add, sub, len, quatMul, quatInv, quatRotate, quatFromEuler, slerp, clamp, mirrorName, closestName, r4, DEG } from './math.js';

// a 3-axis shake [ax,ay,az] on a hinge: its share about the hinge axis (the biggest-weighted mix, sign kept)
function hingeShare(rot, b) { const a = axisOf(b); return rot[0] * a[0] + rot[1] * a[1] + rot[2] * a[2]; }

const C = 1.70158;
export const EASES = {
  smooth: (u) => u * u * (3 - 2 * u),
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  snap: (u) => 1 + (C + 1) * (u - 1) ** 3 + C * (u - 1) ** 2, // goes a little past, settles back (a crisp stop)
  anticipate: (u) => (C + 1) * u ** 3 - C * u * u, // pulls back a little first, then goes (a wind-up)
  // leave from rest AND settle past the goal: a reach that overshoots ~7% (reach) or ~1-2% (soft), with zero speed at
  // both ends, so a hand coming out of a hold does not pop on the first frame the way snap does
  reach: (u) => u ** 3 * (u * (6 * u - 15) + 10) + 6 * u ** 3 * (1 - u) ** 2,
  soft: (u) => u ** 3 * (u * (6 * u - 15) + 10) + 3 * u ** 3 * (1 - u) ** 2,
};
const KINDS = ['rotate', 'value', 'move', 'by', 'scale', 'reach', 'carry', 'back', 'wiggle'];
const FIELDS = [...KINDS, 'bone', 'morph', 'weight', 'at', 'ease', 'release', 'mirror', 'note', 'step', 'bones', 'stagger'];
// natural order of bone names (flip_2 before flip_10)
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const globRe = (g) => new RegExp('^' + String(g).split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
const WIGGLE_FIELDS = ['rotate', 'move', 'scale', 'value', 'weight', 'hz', 'noise', 'decay', 'grow', 'phase', 'fade', 'periodic', 'seed'];
// deterministic smooth noise in about -1..1: three sines at unrelated rates, phased by a seed
const noise = (x, seed) => (Math.sin(x * 1.0 + seed) * 0.55 + Math.sin(x * 2.31 + seed * 1.7) * 0.3 + Math.sin(x * 4.13 + seed * 2.9) * 0.15) / 0.82;
// ...and a periodic one (whole harmonics, so it repeats exactly every cycle of x / 2pi): for wiggle.periodic
const pnoise = (x, seed) => (Math.sin(x + seed) * 0.55 + Math.sin(x * 2 + seed * 1.7) * 0.3 + Math.sin(x * 3 + seed * 2.9) * 0.15) / 0.82;
const hash = (str) => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000 * 6.283; };
// wiggle signal at t for beat k on channel axis j: oscillation (or noise) x envelope (fade in/out, decay or grow)
function wig(k, t, j) {
  const w = k.wiggle, u = t - k.t0, span = k.t1 - k.t0;
  if (u < 0 || t > k.t1 + 1e-9) return 0;
  const f = w.fade ?? (w.periodic ? 0 : Math.min(0.15, span / 4));
  let env = f > 0 ? Math.min(1, u / f, (k.t1 - t) / f) : 1;
  env = Math.max(0, env); env = env * env * (3 - 2 * env);
  if (w.decay) env *= Math.exp(-w.decay * u);
  if (w.grow) env *= 1 - Math.exp(-w.grow * u);
  // periodic: a whole number of cycles over the beat, so a wiggle across the whole clip loops without a seam
  const hz = w.periodic && span > 0 ? Math.max(1, Math.round((w.hz ?? 4) * span)) / span : w.hz ?? 4;
  const x = 2 * Math.PI * hz * u + (w.phase ?? 0) * DEG, sd = w.seed != null ? w.seed * 2.399 : k.seed;
  return env * (w.noise ? (w.periodic ? pnoise : noise)(x, sd + j * 1.37) : Math.sin(x + j * (w.spread ?? 0)));
}
const I = [0, 0, 0, 1];

const v3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const mirPoint = (v) => (Array.isArray(v) ? [-v[0], v[1], v[2]] : typeof v === 'string' ? mirrorName(v)
  : v && typeof v === 'object' ? { at: mirPoint(v.at), ...(v.offset ? { offset: [-v.offset[0], v.offset[1], v.offset[2]] } : {}) } : v);
function mirrorBeat(b) {
  const m = { ...b, bone: mirrorName(b.bone) };
  delete m.mirror;
  if (Array.isArray(b.rotate)) m.rotate = [b.rotate[0], -b.rotate[1], -b.rotate[2]];
  if (b.move) m.move = [-b.move[0], b.move[1], b.move[2]];
  if (b.reach != null) m.reach = mirPoint(b.reach);
  if (b.carry) m.carry = mirrorName(b.carry);
  return m;
}
// a bone scaled on some frames and not others: give it a key on every frame (1 where unscaled)
function fillScales(sc, times) {
  const out = {};
  for (const [b, list] of Object.entries(sc)) {
    const at = new Map(list.map(([t, v]) => [r4(t), v]));
    out[b] = times.map((t) => [r4(t), at.get(r4(t)) || [1, 1, 1]]);
  }
  return out;
}
const describe = (k) => (k.rotate != null ? `rotate ${JSON.stringify(k.rotate)}` : k.value != null ? `value ${k.value}` : '')
  + (k.move ? `${k.rotate != null || k.value != null ? ' + ' : ''}move ${JSON.stringify(k.move)}` : '')
  + (k.by ? `by ${JSON.stringify(k.by)}` : '')
  + (k.reach != null ? `reach ${typeof k.reach === 'string' ? k.reach : JSON.stringify(k.reach)}` : '')
  + (k.scale != null ? ` scale ${JSON.stringify(k.scale)}` : '') + (k.wiggle ? `wiggle ${JSON.stringify(k.wiggle)}` : '')
  + (k.carry ? `carried by ${k.carry}` : '') + (k.back ? 'back to base' : '');

// world point of a bind-pose point pt carried by bone b in pose W
const carried = (W, b, pt) => { const w = W.get(b.name); return add(w.p, quatRotate(w.q, sub(pt, b.head))); };

export function compileBeats(state, p) {
  const bones = sortBones(state.bones);
  const byName = new Map(bones.map((b) => [b.name, b]));
  const names = bones.map((b) => b.name);
  const where = (i) => `beat_clip.beats[${i}]`;
  const reqB = (n, at) => {
    if (typeof n !== 'string' || !byName.has(n)) { const h = typeof n === 'string' ? closestName(n, names) : null; throw new Error(`${at}: unknown bone '${n}'${h ? `; did you mean '${h}'?` : ''}`); }
    return byName.get(n);
  };
  if (!(p.duration > 0)) throw new Error('beat_clip.duration must be > 0 seconds');
  const D = p.duration;
  // ---- base clip underneath
  let base = null;
  if (p.base != null) {
    const bc = state.clips.find((c) => c.name === p.base);
    if (!bc) { const h = closestName(p.base, state.clips.map((c) => c.name)); throw new Error(`beat_clip.base: no clip '${p.base}'${h ? `; did you mean '${h}'?` : state.clips.length ? `. Clips: ${state.clips.map((c) => c.name).join(', ')}` : ' (make the base clip first)'}`); }
    const s = clipSampler(bc, bones, { hands: false });
    base = { clip: bc, fn: s.fn, D: s.duration, loop: bc.loop !== false };
  }
  let baseCarry = false; // the base clip carries children with its scales (add_clip scaleChildren)
  const baseAt = (t) => {
    if (!base) return { rot: {}, quats: {}, offs: {}, at: {}, root: [0, 0, 0], morphs: {}, solve: true };
    // (baseShift: an effect compiled over three loops of a one-time clip starts that clip with the loop it keeps, gestures/index.js)
    const u = base.loop ? ((t % base.D) + base.D) % base.D : Math.max(0, Math.min(t - (p.baseShift || 0), base.D));
    const r = base.fn(u);
    if (r.carryScale) baseCarry = true;
    return { rot: { ...r.rot }, quats: { ...(r.quats || {}) }, offs: { ...(r.offs || {}) }, at: { ...(r.at || {}) }, root: r.root || [0, 0, 0], morphs: r.morphs || {}, scales: { ...(r.scales || {}) }, solve: r.solve ?? true, ...(r.off ? { off: r.off } : {}), ...(r.carryScale ? { carryScale: true } : {}) };
  };

  // ---- normalise + validate the beats
  if (!Array.isArray(p.beats) || !p.beats.length) throw new Error('beat_clip.beats: give a list of beats, e.g. [{bone:"head", rotate:[15,0,0], at:[0.2,0.6]}]');
  // {bones:'flip_*' | [names], stagger:s}: one beat per bone, each `stagger` seconds after the one before (a wave along a
  // row); a wiggle keeps its window and shifts its phase instead, so a looping ripple has no seam
  const spread = (b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b) || b.bones == null) {
      if (b && typeof b === 'object' && b.stagger != null) throw new Error(`${where(i)}: stagger is for a beat over several bones (bones:'flip_*' or [names])`);
      return [b];
    }
    if (b.bone != null) throw new Error(`${where(i)}: give bone (one) or bones (a pattern or a list), not both`);
    const list = Array.isArray(b.bones) ? b.bones.map(String) : names.filter((n) => globRe(b.bones).test(n)).sort(natural);
    if (!list.length) { const h = closestName(String(b.bones).replace(/\*/g, '1'), names); throw new Error(`${where(i)}: bones '${b.bones}' matches no bone${h ? ` (did you mean '${h}'?)` : ''}`); }
    const st = b.stagger ?? 0;
    if (!Number.isFinite(st)) throw new Error(`${where(i)}: stagger is seconds between one bone's beat and the next's`);
    return list.map((bone, j) => {
      const o = { ...b, bone }; delete o.bones; delete o.stagger;
      if (!st || !j) return o;
      if (o.wiggle && typeof o.wiggle === 'object') { o.wiggle = { ...o.wiggle, phase: (o.wiggle.phase ?? 0) - 360 * (o.wiggle.hz ?? 4) * st * j }; return o; }
      const sh = (x) => Math.round((x + st * j) * 1e6) / 1e6;
      if (typeof o.at === 'number') o.at = sh(o.at); else if (Array.isArray(o.at)) o.at = o.at.map(sh);
      if (o.release != null) o.release = sh(o.release);
      const end = Array.isArray(o.at) ? o.at[1] : o.at;
      if (end > D + 1e-9) throw new Error(`${where(i)}: with stagger ${st} s the beat on '${bone}' (#${j + 1} of ${list.length}) would end at ${end} s, past the clip (${D} s): shorten stagger or at, lengthen duration, or for a looping ripple use wiggle (its phase is staggered instead)`);
      return o;
    });
  };
  const raw = p.beats.flatMap((b0, i) => spread(b0, i).map((b) => [b, i])).flatMap(([b, i]) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error(`${where(i)}: expected {bone, at, rotate|value|move|scale|reach|carry|back|wiggle} or {morph, weight, at}`);
    const hint = (f, F) => { const x = f.toLowerCase(); return closestName(f, F) || F.find((g) => x.startsWith(g.slice(0, 4)) || g.startsWith(x.slice(0, 4))); };
    const extra = Object.keys(b).filter((k) => !FIELDS.includes(k));
    if (extra.length) { const h = hint(extra[0], FIELDS); throw new Error(`${where(i)}: unknown field '${extra[0]}'${h ? `; did you mean '${h}'?` : ''}`); }
    if (b.wiggle != null) {
      if (typeof b.wiggle !== 'object' || Array.isArray(b.wiggle)) throw new Error(`${where(i)}: wiggle is {rotate?:[ax,ay,az] degrees, move?:[ax,ay,az] m, scale?:amount, hz?:4, noise?:false, decay?, grow?, phase?, fade?, periodic?:false, seed?}`);
      const wx = Object.keys(b.wiggle).filter((k) => !WIGGLE_FIELDS.includes(k) && k !== 'spread');
      if (wx.length) { const h = hint(wx[0], WIGGLE_FIELDS); throw new Error(`${where(i)}: unknown wiggle field '${wx[0]}'${h ? `; did you mean '${h}'?` : ''}`); }
    }
    return b.mirror ? [{ ...b, i }, { ...mirrorBeat(b), i }] : [{ ...b, i }];
  });
  const tracks = new Map(); // bone name -> {b, beats: []}
  const mtracks = new Map(); // morph name -> beats
  // bake frame times: beat times within 0.5 ms of a frame land ON it (an instant change is never a frame late in the
  // GLB). Both ends of a range snap too, so beats keep their order; ties keep the order of the times as written.
  const fps0 = p.fps ?? state.settings?.fps ?? 30, nF = Math.max(2, Math.round(D * fps0) + 1), dtF = D / (nF - 1);
  const snapF = (t) => { const f = Math.round(t / dtF); return Math.abs(f * dtF - t) < 5e-4 ? f * dtF : t; };
  const timesOf = (k, at) => {
    let t0, t1;
    if (typeof k.at === 'number' && Number.isFinite(k.at)) t0 = t1 = snapF(k.at);
    else if (Array.isArray(k.at) && k.at.length === 2 && k.at.every(Number.isFinite)) { if (k.at[1] < k.at[0]) throw new Error(`${at}: at [${k.at[0]}, ${k.at[1]}] ends before it starts`); [t0, t1] = k.at.map(snapF); }
    else throw new Error(`${at}: at must be [start, end] seconds (or one time for an instant change), got ${JSON.stringify(k.at)}`);
    if (t1 < t0) throw new Error(`${at}: at [${t0}, ${t1}] ends before it starts`);
    if (t0 < -1e-9 || t1 > D + 1e-9) throw new Error(`${at}: at [${t0}, ${t1}] is outside the clip (0..${D} s)`);
    return [t0, t1];
  };
  const checkWiggle = (w, at) => {
    if (w.periodic != null && typeof w.periodic !== 'boolean') throw new Error(`${at}: wiggle.periodic is true/false (whole cycles over the beat, so a looping clip has no seam)`);
    for (const f of ['hz', 'decay', 'grow', 'phase', 'fade', 'spread', 'seed']) if (w[f] != null && !Number.isFinite(w[f])) throw new Error(`${at}: wiggle.${f} must be a number`);
    if (w.hz != null && w.hz <= 0) throw new Error(`${at}: wiggle.hz must be > 0 (cycles per second)`);
  };
  for (const k of raw) {
    if (k.morph != null) { // a blend-shape weight beat: {morph, weight, at, ease} or {morph, wiggle:{weight}}
      const at = `${where(k.i)} (morph ${k.morph})`;
      const names = (state.morphs || []).map((m) => m.name);
      if (!names.includes(k.morph)) { const h = closestName(k.morph, names); throw new Error(`${at}: no morph '${k.morph}'${h ? `; did you mean '${h}'?` : names.length ? `. Morphs: ${names.join(', ')}` : ' (add_morph first)'}`); }
      if (k.bone != null) throw new Error(`${at}: a morph beat has no bone`);
      const bad = KINDS.filter((x) => x !== 'wiggle' && x !== 'back' && k[x] != null);
      if (bad.length) throw new Error(`${at}: a morph beat takes weight (0..1), back or wiggle:{weight}, not ${bad.join('/')}`);
      if (k.weight == null && !k.back && !k.wiggle) throw new Error(`${at}: give weight (0..1), back:true or wiggle:{weight}`);
      if (k.weight != null && !Number.isFinite(k.weight)) throw new Error(`${at}: weight must be a number (0..1)`);
      if (k.wiggle) checkWiggle(k.wiggle, at);
      const [t0, t1] = timesOf(k, at), ease = k.ease ?? 'smooth';
      if (!EASES[ease]) throw new Error(`${at}: ease '${ease}' - use ${Object.keys(EASES).join(', ')}`);
      const list = mtracks.get(k.morph) || [];
      list.push({ i: k.i, src: k, t0, t1, ease: EASES[ease], weight: k.weight ?? null, back: !!k.back, wiggle: k.wiggle || null, seed: hash(k.morph + k.i) });
      mtracks.set(k.morph, list);
      continue;
    }
    const at = `${where(k.i)} (${k.bone})`;
    const b = reqB(k.bone, where(k.i));
    const jt = jointType(b), hs = jt === 'hinge' || jt === 'slide';
    const has = KINDS.filter((x) => k[x] != null && k[x] !== false);
    if (!has.length) throw new Error(`${at}: say what the bone does: rotate, value, move, scale, reach, carry, back or wiggle (or give morph + weight for a blend shape)`);
    if (has.includes('wiggle') && has.length > 1) throw new Error(`${at}: wiggle shakes on top of everything else; put ${has.filter((x) => x !== 'wiggle').join('/')} in its own beat`);
    if (k.weight != null) throw new Error(`${at}: weight is for morph beats ({morph, weight, at})`);
    if (has.includes('back') && has.length > 1) throw new Error(`${at}: back returns the bone to the base pose by itself; put ${has.filter((x) => x !== 'back').join('/')} in its own beat`);
    if (has.includes('carry') && has.length > 1) throw new Error(`${at}: carry moves and turns the bone by itself; drop ${has.filter((x) => x !== 'carry').join('/')}`);
    if (has.includes('reach') && has.includes('move')) throw new Error(`${at}: reach and move both set where the bone is; use one (reach can take {at, offset})`);
    if (has.includes('by') && (has.includes('move') || has.includes('reach'))) throw new Error(`${at}: by moves from wherever the bone is when the beat starts; it cannot be combined with ${has.includes('move') ? 'move' : 'reach'}`);
    if (k.by != null && !v3(k.by)) throw new Error(`${at}: by must be [dx,dy,dz] metres (from where the bone is when the beat starts; [0,-1,0] with ease 'in' falls like gravity)`);
    if (has.includes('rotate') && has.includes('value')) throw new Error(`${at}: rotate and value both turn the bone; use one`);
    const [t0, t1] = timesOf(k, at);
    if (k.step != null && (k.step !== true && k.step !== false || t0 !== t1)) throw new Error(`${at}: step:true is for an instant beat (at: one time): it jumps there instead of sliding from the frame before`);
    const ease = k.ease ?? 'smooth';
    if (!EASES[ease]) throw new Error(`${at}: ease '${ease}' - use ${Object.keys(EASES).join(', ')}`);
    // values
    let rotVal = null;
    if (k.value != null) {
      if (!hs) throw new Error(`${at}: value is for a hinge (degrees) or slide (metres) joint; '${b.name}' is ${jt} - use rotate [rx,ry,rz]`);
      if (!Number.isFinite(k.value)) throw new Error(`${at}: value must be a number`);
      rotVal = k.value;
    }
    if (k.rotate != null) {
      if (typeof k.rotate === 'number') {
        if (jt !== 'hinge') throw new Error(`${at}: one number turns a hinge joint; '${b.name}' is ${jt}${jt === 'slide' ? ' (use value, in metres)' : ' - use rotate [rx,ry,rz]'}`);
        rotVal = k.rotate;
      } else if (v3(k.rotate)) {
        if (jt === 'slide') throw new Error(`${at}: '${b.name}' has a slide joint: give one number (value metres)`);
        if (jt === 'fixed') throw new Error(`${at}: '${b.name}' has a fixed joint and cannot turn`);
        // a hinge keeps the part of the turn about its own axis (as playback does with an euler key)
        rotVal = jt === 'hinge' ? twistAngle(quatFromEuler(k.rotate), axisOf(b)) : quatFromEuler(k.rotate);
      } else throw new Error(`${at}: rotate must be [rx,ry,rz] degrees (or one number for a hinge)`);
    }
    if (k.move != null && !v3(k.move)) throw new Error(`${at}: move must be [dx,dy,dz] metres`);
    const kids = state.bones.filter((x) => x.parent === b.name).map((x) => x.name);
    const leafOnly = (what) => { if (kids.length && !p.scaleChildren) throw new Error(`${at}: ${what} - '${b.name}' has child bones (${kids.slice(0, 4).join(', ')}): give the clip scaleChildren:true to inflate / squash it with its children carried along, or give the part its own child bone to scale just it`); };
    let scl = null;
    if (k.scale != null) {
      if (typeof k.scale === 'number' && k.scale >= 0) scl = [k.scale, k.scale, k.scale];
      else if (v3(k.scale) && k.scale.every((x) => x >= 0)) scl = [...k.scale];
      else throw new Error(`${at}: scale must be s or [sx,sy,sz] (>= 0; 0 = vanished, 1 = as modelled), relative to the base pose`);
      leafOnly('scale');
    }
    if (k.wiggle) {
      const w = k.wiggle;
      checkWiggle(w, at);
      if (w.rotate != null && !(v3(w.rotate) || (typeof w.rotate === 'number' && jt === 'hinge'))) throw new Error(`${at}: wiggle.rotate is [ax,ay,az] degrees of shake (one number for a hinge)`);
      if (w.rotate != null && v3(w.rotate) && jt === 'slide') throw new Error(`${at}: '${b.name}' has a slide joint: wiggle it with value (one number)`);
      if (w.value != null && !(hs && Number.isFinite(w.value))) throw new Error(`${at}: wiggle.value is for a hinge/slide joint (one number)`);
      if (w.move != null && !v3(w.move)) throw new Error(`${at}: wiggle.move is [ax,ay,az] metres of shake`);
      if (w.scale != null && !(Number.isFinite(w.scale) || v3(w.scale))) throw new Error(`${at}: wiggle.scale is an amount (0.1 = +-10%) or [ax,ay,az]`);
      if (w.scale != null) leafOnly('wiggle.scale');
      if (w.rotate == null && w.move == null && w.scale == null && w.value == null) throw new Error(`${at}: wiggle needs rotate, move, scale or value amplitudes`);
    }
    let reach = null;
    if (k.reach != null) {
      if (hs) throw new Error(`${at}: '${b.name}' has a ${jt} joint and cannot be placed at a point; reach moves IK targets and controls`);
      const ref = typeof k.reach === 'object' && !Array.isArray(k.reach) ? k.reach.at : k.reach;
      let carrier = null;
      if (typeof ref === 'string') {
        const m = parseRef(ref);
        if (!m) throw new Error(`${at}: reach '${ref}': use "bone.head|tail|mid", "bone@0.3", {at, offset} or [x,y,z]`);
        carrier = reqB(m.bone, `${at} reach`);
        if (carrier.name === b.name) throw new Error(`${at}: a bone cannot reach a point on itself`);
      } else if (!v3(ref)) throw new Error(`${at}: reach must be a point: "bone.head|tail|mid", "bone@0.3", {at, offset} or [x,y,z]`);
      reach = { pt: resolvePoint(byName, k.reach), carrier };
    }
    let carry = null;
    if (k.carry != null) {
      if (hs) throw new Error(`${at}: '${b.name}' has a ${jt} joint and cannot be carried`);
      carry = reqB(k.carry, `${at} carry`);
      if (carry.name === b.name) throw new Error(`${at}: a bone cannot carry itself`);
      for (let a = carry; a; a = a.parent ? byName.get(a.parent) : null) if (a.name === b.name) throw new Error(`${at}: '${carry.name}' hangs off '${b.name}', so it cannot carry it`);
    }
    if (k.release != null && !(Number.isFinite(k.release) && k.release >= t1 && k.release <= D + 1e-9)) throw new Error(`${at}: release must be a time between the beat's end (${t1}) and the clip's end (${D})`);
    if (k.release != null && !reach && !carry) throw new Error(`${at}: release is for reach and carry beats (when the bone lets go)`);
    const tr = tracks.get(b.name) || { b, hs, beats: [] };
    tr.beats.push({ i: k.i, src: k, t0, t1, o0: Array.isArray(k.at) ? k.at[0] : k.at, ease: EASES[ease], rotVal, move: k.move || null, scl, reach, carry, back: !!k.back,
      wiggle: k.wiggle || null, seed: hash(b.name + k.i),
      by: k.by || null, setsRot: rotVal != null || !!carry || !!k.back, setsOff: !!k.move || !!k.by || !!reach || !!carry || !!k.back, release: k.release ?? null });
    tracks.set(b.name, tr);
  }
  // order beats per bone; reach / carry hold until `release`, else until the next beat that places the bone
  for (const tr of tracks.values()) {
    tr.beats.sort((a, b) => a.t0 - b.t0 || a.o0 - b.o0 || a.i - b.i);
    tr.beats.forEach((k, j) => {
      if (!k.reach && !k.carry) return;
      const next = tr.beats.slice(j + 1).find((n) => !n.wiggle && (n.setsOff || (k.carry && n.setsRot)));
      if (k.release == null) k.release = next ? Math.max(k.t1, next.t0) : D;
      else if (next && next.t0 < k.release - 1e-9) throw new Error(`${where(k.i)} (${tr.b.name}): it holds on until ${k.release} s but the bone's next beat starts at ${next.t0} s`);
    });
  }

  const T = [...tracks.values()];
  const restLocal = (b) => (b.parent && byName.has(b.parent) ? sub(b.head, byName.get(b.parent).head) : [...b.head]);
  // local offset (in the pose's offs sense) that puts bone b's head at world point pt, given pose W for its parent
  const offFor = (b, pt, W, root) => {
    if (b.parent && byName.has(b.parent)) { const pw = W.get(b.parent); return sub(quatRotate(quatInv(pw.q), sub(pt, pw.p)), restLocal(b)); }
    return sub(sub(pt, b.head), b.control || b.fx ? [0, 0, 0] : root);
  };
  const localRotFor = (b, q, W) => (b.parent && byName.has(b.parent) ? quatMul(quatInv(W.get(b.parent).q), q) : q);
  const baseLocal = (tr, B, W) => {
    const n = tr.b.name;
    const sc = B.scales?.[n] || [1, 1, 1];
    if (tr.hs) return { rot: typeof B.rot[n] === 'number' ? B.rot[n] : 0, off: B.offs[n] || [0, 0, 0], sc };
    const q = B.quats[n] || (Array.isArray(B.rot[n]) ? quatFromEuler(B.rot[n]) : I);
    const off = B.at[n] ? offFor(tr.b, B.at[n], W, B.root) : B.offs[n] || [0, 0, 0];
    return { rot: q, off, sc };
  };
  const mixRot = (hs, a, b, e) => (hs ? a + (b - a) * e : slerp(a, b, e));
  const lerp3 = (a, b, e) => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];

  const memo = new Map();
  const frozen = new Map(); // beat -> local {rot, off} at its release
  const grabs = new Map();  // carry beat -> {rel q, rel p} at its grab
  const starts = new Map(); // by beat -> the bone's offset when it began
  let unsettled = 0;
  // evaluate the clip at time t: the local channels of every beat bone, and the solved world pose
  function frame(t) {
    const key = Math.round(t * 1e6);
    if (memo.has(key)) return memo.get(key);
    const B = baseAt(t);
    const pose = (L) => {
      const P = { rot: { ...B.rot }, quats: { ...B.quats }, offs: { ...B.offs }, at: { ...B.at }, scales: { ...(B.scales || {}) }, root: B.root, solve: B.solve, ...(B.off ? { off: B.off } : {}), ...(p.scaleChildren || B.carryScale ? { carryScale: true } : {}) };
      if (L) for (const [n, l] of L) {
        delete P.at[n]; delete P.quats[n];
        if (byName.get(n) && tracks.get(n).hs) P.rot[n] = l.rot; else { delete P.rot[n]; P.quats[n] = l.rot; }
        P.offs[n] = l.off;
        if (l.sc[0] !== 1 || l.sc[1] !== 1 || l.sc[2] !== 1) P.scales[n] = l.sc; else delete P.scales[n];
      }
      return P;
    };
    let W = worldPose(bones, pose(null)), L = null;
    for (let pass = 0; pass < 5; pass++) {
      const L2 = new Map(T.map((tr) => [tr.b.name, chain(tr, t, B, W)]));
      const W2 = worldPose(bones, pose(L2));
      let d = 0;
      for (const tr of T) d = Math.max(d, len(sub(W2.get(tr.b.name).p, W.get(tr.b.name).p)));
      W = W2; L = L2;
      if (pass > 0 && d < 1e-5) break;
      if (pass === 4 && d > 1e-3) unsettled = Math.max(unsettled, d);
    }
    const out = { W, L, B, P: pose(L) };
    memo.set(key, out);
    return out;
  }
  // one bone's local channels at t: the base, then each started beat blended over it in order
  function chain(tr, t, B, W) {
    let { rot, off, sc } = baseLocal(tr, B, W);
    const base = { rot, off, sc };
    const wiggles = [];
    for (const k of tr.beats) {
      if (t < k.t0 - 1e-9) break;
      if (k.wiggle) { wiggles.push(k); continue; }
      const e = k.t1 > k.t0 ? k.ease(clamp((t - k.t0) / (k.t1 - k.t0), 0, 1)) : 1;
      if (k.back) { rot = mixRot(tr.hs, rot, base.rot, e); off = lerp3(off, base.off, e); sc = lerp3(sc, base.sc, e); continue; }
      if (k.scl) sc = lerp3(sc, [base.sc[0] * k.scl[0], base.sc[1] * k.scl[1], base.sc[2] * k.scl[2]], e);
      if (k.carry) {
        if (t <= k.t0 + 1e-9) continue; // at the grab itself the bone is where it was
        const g = goal(tr, k, t, W);
        rot = g.rot; off = g.off; continue; // a carried bone sits rigidly in the hand (no blend)
      }
      if (k.rotVal != null) {
        const want = tr.hs ? base.rot + k.rotVal : quatMul(k.rotVal, base.rot);
        rot = mixRot(tr.hs, rot, want, e);
      }
      if (k.move) off = lerp3(off, add(base.off, k.move), e);
      if (k.by && t > k.t0 + 1e-9) { // relative to where the bone was when this beat began (in its parent's frame)
        if (!starts.has(k)) starts.set(k, frame(k.t0).L.get(tr.b.name).off);
        off = lerp3(off, add(starts.get(k), k.by), e);
      }
      if (k.reach) off = lerp3(off, goal(tr, k, t, W).off, e);
    }
    // wiggles shake on top of whatever the beats made (additive; they never change where a later beat starts from)
    for (const k of wiggles) {
      const w = k.wiggle;
      if (tr.hs) { const a = w.value ?? (typeof w.rotate === 'number' ? w.rotate : Array.isArray(w.rotate) ? hingeShare(w.rotate, tr.b) : 0); if (a) rot += a * wig(k, t, 0); }
      else if (w.rotate) rot = quatMul(quatFromEuler(w.rotate.map((a, j) => a * wig(k, t, j))), rot);
      if (w.move) off = add(off, w.move.map((a, j) => a * wig(k, t, j)));
      if (w.scale != null) { const A = typeof w.scale === 'number' ? [w.scale, w.scale, w.scale] : w.scale, uni = typeof w.scale === 'number'; sc = sc.map((v, j) => Math.max(0, v * (1 + A[j] * wig(k, t, uni ? 0 : j)))); }
    }
    return { rot, off, sc };
  }
  // where a reach / carry puts the bone at t: live while it holds, frozen (in its parent's frame) after the release
  function goal(tr, k, t, W) {
    if (t > k.release + 1e-9) {
      if (!frozen.has(k)) { const F = frame(k.release); frozen.set(k, { rot: F.L.get(tr.b.name).rot, off: F.L.get(tr.b.name).off }); }
      return frozen.get(k);
    }
    const B = baseAt(t);
    if (k.reach) {
      const pt = k.reach.carrier ? carried(W, k.reach.carrier, k.reach.pt) : k.reach.pt;
      return { off: offFor(tr.b, pt, W, B.root) };
    }
    // carry: keep the grab-time transform relative to the holder
    if (!grabs.has(k)) {
      const G = frame(k.t0).W, h = G.get(k.carry.name), me = G.get(tr.b.name), ih = quatInv(h.q);
      grabs.set(k, { q: quatMul(ih, me.q), p: quatRotate(ih, sub(me.p, h.p)) });
    }
    const g = grabs.get(k), h = W.get(k.carry.name);
    const q = quatMul(h.q, g.q), pt = add(h.p, quatRotate(h.q, g.p));
    return { rot: localRotFor(tr.b, q, W), off: offFor(tr.b, pt, W, B.root) };
  }

  // ---- sample at the GLB's bake times
  const fps = p.fps ?? state.settings?.fps ?? 30;
  const n = Math.max(2, Math.round(D * fps) + 1);
  const times = Array.from({ length: n }, (_, f) => (f / (n - 1)) * D);
  // step:true on an instant beat makes it a STEP: a key 0.2 ms before it holds the old value, so playback (which
  // interpolates between keys) jumps there instead of sliding from the previous frame (a drop respawning at the spout,
  // a print appearing). The times are listed in clip.steps so the GLB bake samples them too. (Not the default: a run
  // of instant beats on every frame is a sampled curve, which must stay smooth.)
  const STEP = 2e-4, steps = [];
  for (const tr of tracks.values()) for (const k of tr.beats) if (k.src.step && !k.wiggle && k.t0 === k.t1 && k.t0 > STEP && k.t0 < D - 1e-9) steps.push(k.t0);
  for (const T of [...new Set(steps.map((x) => Math.round(x * 1e6) / 1e6))]) for (const x of [T - STEP, T]) if (!times.some((y) => Math.abs(y - x) < 1e-4)) times.push(x);
  times.sort((a, b) => a - b);
  const stepTimes = [...new Set(steps.map((x) => r4(x - STEP)))].filter((x) => !Array.from({ length: n }, (_, f) => r4((f / (n - 1)) * D)).includes(x)).sort((a, b) => a - b);
  const keys = {}, quats = {}, moves = {}, positions = {}, root = [], morphs = {}, scales = {};
  const push = (o, k, t, v) => { (o[k] ||= []).push([r4(t), v]); };
  const prevQ = {};
  for (const t of times) {
    const F = frame(t), P = F.P;
    for (const [b, v] of Object.entries(P.rot)) push(keys, b, t, typeof v === 'number' ? r4(v) : v.map(r4));
    for (const [b, q0] of Object.entries(P.quats)) {
      let q = q0; const pq = prevQ[b];
      if (pq && pq[0] * q[0] + pq[1] * q[1] + pq[2] * q[2] + pq[3] * q[3] < 0) q = q.map((x) => -x); // stay on one hemisphere
      prevQ[b] = q;
      const l = Math.hypot(...q);
      push(quats, b, t, q.map((x) => Math.round((x / l) * 1e6) / 1e6));
    }
    for (const [b, v] of Object.entries(P.offs)) push(moves, b, t, v.map(r4));
    for (const [b, v] of Object.entries(P.at)) push(positions, b, t, v.map(r4));
    root.push([r4(t), P.root.map(r4)]);
    const mw = { ...(F.B.morphs || {}) };
    for (const [m, list] of mtracks) {
      const base0 = mw[m] ?? 0; let v = base0;
      for (const k of list) {
        if (t < k.t0 - 1e-9) continue;
        if (k.wiggle) { v += (k.wiggle.weight ?? 0) * wig(k, t, 0); continue; }
        const e = k.t1 > k.t0 ? k.ease(clamp((t - k.t0) / (k.t1 - k.t0), 0, 1)) : 1;
        v += ((k.back ? base0 : k.weight) - v) * e;
      }
      mw[m] = v;
    }
    for (const [m, w] of Object.entries(mw)) push(morphs, m, t, r4(w));
    // (a part flattened to nothing on one axis is gone: drawn flat it would still show as a disc or a sheet)
    for (const [b, v] of Object.entries(P.scales || {})) push(scales, b, t, Math.min(...v) < 1e-4 ? [0, 0, 0] : v.map(r4));
  }
  // drop channels that never move off bind (keeps the clip small and the report readable)
  const still = (list, zero) => list.every(([, v]) => (typeof v === 'number' ? Math.abs(v - zero) < 1e-6 : v.every((x, j) => Math.abs(x - (Array.isArray(zero) ? zero[j] : zero)) < 1e-6)));
  for (const [b, l] of Object.entries(moves)) if (still(l, 0)) delete moves[b];
  for (const [b, l] of Object.entries(quats)) if (!tracks.has(b) && still(l, I)) delete quats[b];
  for (const [b, l] of Object.entries(keys)) if (!tracks.has(b) && still(l, typeof l[0][1] === 'number' ? 0 : [0, 0, 0])) delete keys[b];

  const clip = {
    name: p.name, duration: D, loop: p.loop !== false, keys, root: still(root, 0) ? null : root,
    ...(Object.keys(quats).length ? { quats } : {}), ...(Object.keys(moves).length ? { moves } : {}),
    ...(Object.keys(positions).length ? { positions } : {}), ...(Object.keys(morphs).length ? { morphs } : {}),
    ...(Object.keys(scales).length ? { scales: fillScales(scales, times) } : {}), ...(Object.keys(scales).length && (p.scaleChildren || baseCarry) ? { scaleChildren: true } : {}),
    ...(base?.clip.disable ? { disable: base.clip.disable } : {}), ...(base?.clip.ik === false ? { ik: false } : {}),
    ...(p.fps != null ? { fps: p.fps } : {}), ...(stepTimes.length ? { steps: stepTimes } : {}), beats: { base: p.base ?? null, count: raw.length },
  };

  // ---- the plain-words report: the timeline, how well each reach held on, and anything that looks wrong
  const timeline_m = [...mtracks].map(([m, list]) => `morph ${m}: ` + list.map((k) => `${k.t0 === k.t1 ? r4(k.t0) : `${r4(k.t0)}-${r4(k.t1)}`} ${k.wiggle ? 'wiggle' : k.back ? 'back' : `weight ${k.weight}`}`).join(', '));
  const timeline = T.map((tr) => `${tr.b.name}: ` + tr.beats.map((k) => `${k.t0 === k.t1 ? r4(k.t0) : `${r4(k.t0)}-${r4(k.t1)}`} ${describe(k.src)}${k.reach || k.carry ? ` (holds to ${r4(k.release)})` : ''}`).join(', '));
  const holds = [], warn = [];
  for (const tr of T) for (const k of tr.beats) {
    if (!k.reach) continue;
    let worst = 0, at = k.t1;
    for (const t of times) if (t >= k.t1 - 1e-9 && t <= k.release + 1e-9) {
      const W = frame(t).W, pt = k.reach.carrier ? carried(W, k.reach.carrier, k.reach.pt) : k.reach.pt;
      const d = len(sub(W.get(tr.b.name).p, pt)); if (d > worst) { worst = d; at = t; }
    }
    holds.push(`${tr.b.name} on ${typeof k.src.reach === 'string' ? k.src.reach : JSON.stringify(k.src.reach)} ${r4(k.t1)}-${r4(k.release)} s: within ${(worst * 100).toFixed(1)} cm${worst > 0.01 ? ` (worst at ${r4(at)} s)` : ''}`);
  }
  if (unsettled) warn.push(`some beats depend on each other in a loop (a bone reaching a point on a bone that follows it); the pose moved ${(unsettled * 100).toFixed(1)} cm between the last solves`);
  if (clip.loop) {
    const a = frame(0), z = frame(D), off = [];
    for (const tr of T) {
      const dp = len(sub(a.W.get(tr.b.name).p, z.W.get(tr.b.name).p));
      const qa = a.W.get(tr.b.name).q, qz = z.W.get(tr.b.name).q, dq = (2 * Math.acos(Math.min(1, Math.abs(qa[0] * qz[0] + qa[1] * qz[1] + qa[2] * qz[2] + qa[3] * qz[3])))) / DEG;
      if (dp > 0.01 || dq > 2) off.push(`${tr.b.name} (${(dp * 100).toFixed(0)} cm, ${dq.toFixed(0)} deg)`);
    }
    if (off.length) warn.push(`loops, but ends away from where it starts: ${off.join(', ')}; end with a back beat, or loop:false`);
  }
  if (base && Math.abs(base.D - D) > 1e-6 && base.loop) {
    const r = D / base.D;
    if (Math.abs(r - Math.round(r)) > 0.02) warn.push(`base '${base.clip.name}' is ${r4(base.D)} s and this clip ${D} s (${r.toFixed(2)} loops of it): the base will jump when this clip loops; use a whole number of base loops`);
  }
  // reaching a bone that is neither an IK / aim target nor a control just teleports it
  const targets = new Set(state.bones.flatMap((b) => [b.ik?.target, b.aim?.target]).filter(Boolean));
  for (const tr of T) if (tr.beats.some((k) => k.reach) && !tr.b.control && !tr.b.fx && !targets.has(tr.b.name)) warn.push(`${tr.b.name} reaches a point but is not an IK target or control: the bone itself is moved there and its parent does not bend to follow (to bend an arm, reach its IK target)`);
  return { clip, timeline: [...timeline, ...timeline_m], holds, warn };
}

export const BEAT_OPS = {
  beat_clip: {
    group: 'animation',
    summary: 'Animation as beats: what each bone does and when; rig-forge works out the curves, the IK and the contacts. A beat is {bone, at:[start,end] seconds, ease?, and one of: rotate [rx,ry,rz] (or one number for a hinge) | value (hinge degrees / slide metres) | move [dx,dy,dz] | reach POINT (go to a point on another bone and stay on it while it moves, until release) | carry BONE (ride rigidly with that bone from the grab, until release) | back:true (return to the base pose)}. rotate and move are relative to the base pose, so rotate [0,0,0] also goes back. base plays another clip underneath (ride, walk) and the beats layer on top. Bones with no beat play the base. Best for gestures: tip a hat, wave, pick something up, look round, take a foot off a pedal.',
    params: {
      name: { type: 'string', required: true, desc: 'Clip name, e.g. "tip_hat".' },
      duration: { type: 'number', required: true, desc: 'Seconds. With a looping base, use a whole number of base loops.' },
      beats: { type: 'array', required: true, desc: 'List of beats, e.g. [{bone:"hand_target.R", reach:"hat@0.1", at:[0.3,0.9]}, {bone:"hat", move:[0,0.15,0], rotate:[20,0,0], at:[0.9,1.4]}, {bone:"hat", back:true, at:[2.3,2.8]}, {bone:"hand_target.R", back:true, at:[2.8,3.4]}]. Each: bone, at ([start,end] or one time = instant), ease (smooth default | linear | in | out | snap = overshoot and settle | anticipate = wind up first), release (reach/carry: when it lets go; default = the bone\'s next beat), mirror (also the .L/.R twin, mirrored), note (free text). A row of parts (add_bone pattern): bones:"flip_*" (a pattern, or a list) instead of bone gives each matching bone the beat, and stagger:0.08 starts each one that many seconds after the one before (a wave down the row; a wiggle keeps its window and its phase is staggered, so a looping ripple has no seam).' },
      base: { type: 'string', desc: 'A clip to play underneath (e.g. "ride", "walk", "idle"): its motion goes on and the beats add to it. May be this clip\'s own name to layer onto it.' },
      loop: { type: 'bool', desc: 'Looping clip (default true; a new op over a one-time base clip stays one-time). The report warns if a loop ends away from where it starts.' },
      keepLoop: { type: 'bool', desc: 'Take loop from the base clip when loop is not given (the tools write it on new ops).' },
      fps: { type: 'number', desc: 'Sample and bake rate (default settings.fps, else 30).' },
      scaleChildren: { type: 'bool', desc: 'A scale beat on a bone with child bones carries them (they move with it and scale too): inflate or squash a whole body. Without it only leaf bones scale. The tools write it on new ops with a scale beat.' },
    },
    example: { op: 'beat_clip', name: 'nod', duration: 1.2, beats: [{ bone: 'head', rotate: [18, 0, 0], at: [0.2, 0.5], ease: 'snap' }, { bone: 'head', back: true, at: [0.7, 1.1] }] },
    apply(state, p) {
      if (p.fps != null && !(p.fps >= 1 && p.fps <= 240)) throw new Error(`beat_clip.fps: 1 to 240, got ${p.fps}`);
      p.loop ??= p.keepLoop ? state.clips.find((c) => c.name === p.base)?.loop !== false : true;
      const { clip, timeline, holds, warn } = compileBeats(state, p);
      state.clips = state.clips.filter((c) => c.name !== p.name);
      state.clips.push(clip);
      const rep = state.bones.some((b) => b.joint || b.ik || b.aim) ? clipReport(state, clip) : null;
      return { clip: p.name, timeline, ...(holds.length ? { holds } : {}), ...(rep || {}), ...(warn.length ? { warn } : {}) };
    },
  },
};
// ops.js and this file import each other: whichever finishes second registers beat_clip
try { Object.assign(OPSMOD.OPS, BEAT_OPS); } catch { /* ops.js is still loading: it adds the op itself */ }
