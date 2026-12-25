// The gesture library: one op, `gesture {kind, ...}`, that turns a WORD into finished motion on whatever rig it is
// given. A kind finds the bones it needs by role (head, hand.R and its IK target, feet, a spout point...), may add
// small effect rigs of its own (a drop on an fx bone, footprints, bubbles), and writes beats (core/beats.js), so the
// curves, contacts, IK and scale are all solved by rig-forge. A small model says
//   {op:'gesture', kind:'drip', from:'tap.tail'}      or      {op:'gesture', kind:'footprints', into:'walk'}
// and gets the same craft a big model would spend thirty lines of maths on.
//
// Families live in their own files (acting, goblin, mech, ground, fluids, organic, air). Each exports
//   { kindName: { family, summary, params: {name: {type, default?, required?, desc}}, duration: s | (p, ctx) => s,
//                 example, build(ctx, p) } }
// Common params every kind takes (added here): name, into, base, duration, amount, speed, loop, seed, detail,
// particles, rest, start, stop.
// build() uses the ctx helpers below and ends with ctx.beats([...]) (or returns nothing if it only added parts).
import { FROM_IDLE, GESTURE_HAND } from '../people/motion.js';
import { sortBones } from '../skeleton.js';
import { worldPose, clipSampler, interpKeys } from '../anim.js';
import * as OPSMOD from '../ops.js'; // (a cycle: ops.js imports this file, so ops is only used at call time)
import { add, sub, scale, norm, len, dist, lerp, quatRotate, closestName, mirrorName, r4, rv } from '../math.js';
import acting from './acting.js';
import goblin from './goblin.js';
import mech from './mech.js';
import ground from './ground.js';
import fluids from './fluids.js';
import organic from './organic.js';
import air from './air.js';
import magic from './magic.js';

const parseRef = (...a) => OPSMOD.parseRef(...a), resolvePoint = (...a) => OPSMOD.resolvePoint(...a), validate = (...a) => OPSMOD.validate(...a);

export const FAMILIES = { acting, goblin, mech, ground, fluids, organic, air, magic };
export const GESTURES = {};

export const COMMON = {
  name: { type: 'string', desc: 'Clip name (default: the kind). With into, the clip it layers onto is replaced.' },
  into: { type: 'string', desc: 'Layer onto this existing clip (walk, idle, ride...): it keeps playing and the gesture adds to it; the result replaces it unless name says otherwise.' },
  base: { type: 'string', desc: 'Play this clip underneath in a NEW clip (name).' },
  duration: { type: 'number', desc: 'Seconds (default: the kind\'s own; with into, that clip\'s length; with a looping base, whole loops of it).' },
  amount: { type: 'number', default: 1, desc: 'How big: 0.5 = subtle, 2 = broad.' },
  speed: { type: 'number', default: 1, desc: 'Tempo: 2 = twice as fast.' },
  loop: { type: 'bool', desc: 'Looping clip (default: the kind\'s own choice).' },
  seed: { type: 'number', default: 1, desc: 'Variation: another seed gives a different but similar take (noise, timing jitter).' },
  start: { type: 'number', min: 0, desc: 'Effects: the second the first puff / drop / spark appears (default: the clip\'s start). A one-off effect (poof, confetti, recoil, sneeze...) is moved there whole; a continuous one shows only what is born from then on. With stop, times it, e.g. steam only while a lid is open. A motion (tail_swish, nod, wave...) plays from start to stop instead, paced for that window; outside it the clip plays what is under it. A pour lifts, tips, pours and tips back inside start..stop (fit).' },
  stop: { type: 'number', min: 0, desc: 'Effects: no new puffs / drops / sparks after this second (those already out finish); a lasting part (a flame) goes out. A motion ends there (its bones ease back).' },
  reuse: { type: 'bool', desc: "Effects: when this effect (same source and numbers) already plays in another clip, key those parts instead of adding a second set. New effects get it." },
  soft: { type: 'bool', desc: 'Effects: puffs shaded round with a faint see-through shell, and a see-through poof. New effects get it; without it, the older flat-shaded balls. Puffs already faint (stink fumes, steam haze) keep the flat look either way.' },
  detail: { type: 'enum', enum: ['full', 'game'], desc: "Triangles of the effect parts (puffs, drops, sparks): 'game' = coarse rounds, two lumps a cloud, no haze, and one bone a particle instead of three (a steady steam jet: 44k tris and 180 bones -> about 900 and 13 with particles 12). 'full' = for close renders. The tools write 'game' on new air and fluid effects." },
  particles: { type: 'number', min: 0, desc: 'Most puffs / drops / sparks alive at once from each emitter (0 = no limit): fewer = fewer bones and triangles. New water and air effects get 12 (sparks 24).' },
  rest: { type: 'enum', enum: ['hidden', 'transient', 'shown'], desc: "When no clip is playing the effect (bind pose, other clips): 'hidden' = its parts vanish; 'transient' = only the ones it switches off itself (a flame stays lit, its licks go); 'shown' = they stay. New water, air, machine and ground effects get 'hidden' (flame, campfire, flag, ooze: 'transient')." },
};

for (const [fam, defs] of Object.entries(FAMILIES)) for (const [k, d] of Object.entries(defs || {})) {
  if (GESTURES[k]) throw new Error(`gesture kind '${k}' is defined twice (${GESTURES[k].family} and ${fam})`);
  // a kind param may not reuse a common name: speed, amount... mean the same thing on every kind
  for (const n of Object.keys(d.params || {})) if (n in COMMON || n === 'kind' || n === 'op') throw new Error(`gesture kind '${k}' (${fam}): param '${n}' is a common gesture param; give it another name`);
  GESTURES[k] = { ...d, family: d.family || fam };
}

// ---------------------------------------------------------------- param checking (same types as ops)
function checkParams(kind, def, raw) {
  const spec = { ...COMMON, ...(def.params || {}) };
  const p = {};
  for (const k of Object.keys(raw)) {
    if (k === 'op' || k === 'kind') continue;
    if (!(k in spec)) {
      const h = closestName(k, Object.keys(spec));
      throw new Error(`gesture ${kind}: unknown param '${k}'${h ? `; did you mean '${h}'?` : `. Params: ${Object.keys(spec).join(', ')}`}`);
    }
  }
  for (const [k, s] of Object.entries(spec)) {
    let v = raw[k];
    if (v === undefined) {
      if (s.required) throw new Error(`gesture ${kind}: missing required param '${k}' (${s.desc})`);
      if (s.default !== undefined) p[k] = structuredClone(s.default);
      continue;
    }
    const bad = (want) => new Error(`gesture ${kind}.${k}: expected ${want}, got ${JSON.stringify(v)}`);
    switch (s.type) {
      case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) throw bad('a number'); break;
      case 'string': if (typeof v !== 'string') throw bad('a string'); break;
      case 'bool': if (typeof v !== 'boolean') throw bad('true/false'); break;
      case 'vec3': if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number')) throw bad('[x,y,z] numbers'); break;
      case 'point': if (!(typeof v === 'string' || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number')) || (v && typeof v === 'object' && !Array.isArray(v) && Object.hasOwn(v, 'at')))) throw bad('[x,y,z], "bone.head|tail|mid", "bone@t", or {at, offset}'); break;
      case 'enum': if (!s.enum.includes(v)) throw bad(`one of ${s.enum.join('|')}`); break;
      case 'strings': if (typeof v === 'string') v = [v]; if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw bad('string or list of strings'); break;
      case 'object': if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('an object'); break;
      case 'array': if (!Array.isArray(v)) throw bad('an array'); break;
      case 'color': case 'any': break;
    }
    if (s.min != null && v < s.min) throw bad(`>= ${s.min}`);
    if (s.max != null && v > s.max) throw bad(`<= ${s.max}`);
    p[k] = v;
  }
  if (!(p.amount >= 0)) throw new Error(`gesture ${kind}.amount must be >= 0`);
  if (!(p.speed > 0)) throw new Error(`gesture ${kind}.speed must be > 0`);
  if (p.into && p.base) throw new Error(`gesture ${kind}: into (layer onto a clip) or base (a new clip over one), not both`);
  return p;
}

// ---------------------------------------------------------------- the ctx a kind builds with
const pat = (g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$', 'i');
// default role -> candidate names / patterns, most specific first (any rig: humanoid template, creatures, hand-built)
const ROLES = {
  head: ['head', 'Head', '*head*', 'skull', '*Head*'],
  neck: ['neck', '*neck*'],
  chest: ['chest', 'spine_3', 'upperChest', '*chest*', 'torso', 'spine', 'body'],
  spine: ['spine', 'spine_1', '*spine*', 'torso', 'body'],
  hips: ['hips', 'pelvis', '*hips*', 'root', 'body'],
  jaw: ['jaw', '*jaw*', 'mouth'],
  tail: ['tail_1', 'tail', '*tail*'],
  'hand.L': ['hand.L', 'lowerArm.L', '*hand*.L', 'forearm.L', '*arm*.L', 'paw_f.L'], 'hand.R': ['hand.R', 'lowerArm.R', '*hand*.R', 'forearm.R', '*arm*.R', 'paw_f.R'],
  'upperArm.L': ['upperArm.L', 'shoulder.L', '*upperarm*.L', 'arm.L'], 'upperArm.R': ['upperArm.R', 'shoulder.R', '*upperarm*.R', 'arm.R'],
  'lowerArm.L': ['lowerArm.L', 'forearm.L', '*lowerarm*.L'], 'lowerArm.R': ['lowerArm.R', 'forearm.R', '*lowerarm*.R'],
  'foot.L': ['foot.L', 'toes.L', '*foot*.L', 'lowerLeg.L', '*leg*.L'], 'foot.R': ['foot.R', 'toes.R', '*foot*.R', 'lowerLeg.R', '*leg*.R'],
  'ear.L': ['ear.L', '*ear*.L'], 'ear.R': ['ear.R', '*ear*.R'],
  'eye.L': ['eye.L', '*eye*.L'], 'eye.R': ['eye.R', '*eye*.R'],
};

// ---------------------------------------------------------------- point params that name a PART
// Models aim effects at what they called things: drip from "tap", smoke from "exhaust.tail", sparkle at "wand_tip".
// Those are often solids (or bones named with more words, exhaust_cap), not bones. A point param whose bone is not a
// bone is read as: a bone whose name holds those words, else a solid by name or by those words, as a point on that
// solid (a rod's far end, else its centre) fixed to the solid's bone.
const nameWords = (n) => String(n).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_.\-\d]+/).filter(Boolean);
function wordMatch(word, names) {
  const w = nameWords(word).filter((k) => !/^(tip|end|top|point|head|tail|mid|solid|part)$/.test(k));
  if (!w.length) return null;
  const hits = names.filter((n) => { const t = nameWords(n); return w.every((k) => t.some((x) => x === k || x === `${k}s` || x === `${k}es`)); });
  return hits.length ? hits.sort((a, b) => a.length - b.length)[0] : null;
}
function firstPrim(node) { while (node && !node.prim) { const kids = Object.values(node)[0]; node = Array.isArray(kids) ? kids[0] : null; } return node?.prim || null; }
// a solid's point and the bone it rides: {bone, point} or null
function solidPoint(state, sd) {
  const pr = firstPrim(sd.csg), b = state.bones.find((x) => x.name === sd.bone);
  if (!pr) return null;
  const ref = b ? b.head : [0, 0, 0];
  let pt = null;
  if (Array.isArray(pr.from) && Array.isArray(pr.to)) pt = dist(pr.to, ref) >= dist(pr.from, ref) ? pr.to : pr.from;
  else if (Array.isArray(pr.points) && pr.points.length) pt = pr.points.reduce((a, q) => (dist(q, ref) > dist(a, ref) ? q : a));
  else if (Array.isArray(pr.center)) pt = pr.center;
  return pt ? { bone: b ? b.name : null, point: pt.map(Number) } : null;
}
// a part by name or name words -> a point ref fixed to its bone ({at:'bone.head', offset}) or [x,y,z]; null when none
function partRef(state, word) {
  const sds = state.solids || [], names = sds.map((s) => s.name);
  const nm = names.includes(word) ? word : wordMatch(word, names);
  if (!nm) return null;
  const sp = solidPoint(state, sds.find((s) => s.name === nm));
  if (!sp) return null;
  if (!sp.bone) return { ref: sp.point, solid: nm };
  const h = state.bones.find((x) => x.name === sp.bone).head;
  return { ref: { at: `${sp.bone}.head`, offset: sub(sp.point, h).map((x) => Math.round(x * 1e4) / 1e4) }, solid: nm };
}
function partPoints(state, def, p, notes, kind) {
  const bones = state.bones.filter((b) => !b.fx && !b.control).map((b) => b.name), isBone = (n) => state.bones.some((b) => b.name === n);
  const fix = (s, key) => {
    if (typeof s !== 'string' || isBone(s)) return s;
    const m = /^(.*?)(\.(head|tail|mid)|@[\d.]+)?$/.exec(s), name = m[1], suffix = m[2] || '';
    if (isBone(name) || ROLES[name] || ROLES[s]) return s; // (role words like hand.R are found by the kind)
    const b = wordMatch(name, bones);
    if (b) { notes.push(`${key}: '${name}' read as bone '${b}'`); return `${b}${suffix || '.tail'}`; }
    const pr = partRef(state, name);
    if (pr) { notes.push(`${key}: '${name}' is the part '${pr.solid}': its point used`); return pr.ref; }
    // neither: say what there is, bones AND parts (effect bones and their parts left out)
    const fxB = new Set(state.bones.filter((x) => x.fx || x.control).map((x) => x.name));
    const parts = (state.solids || []).filter((x) => !fxB.has(x.bone)).map((x) => x.name);
    if (!parts.length || closestName(name, bones)) return s; // a bone typo: the kind's own error says did-you-mean
    const h = closestName(name, parts);
    throw new Error(`gesture ${kind}.${key}: no bone or part named '${name}'${h ? `; did you mean '${h}'?` : ''}. Bones: ${bones.slice(0, 24).join(', ')}${bones.length > 24 ? '...' : ''}.${parts.length ? ` Parts: ${parts.slice(0, 24).join(', ')}${parts.length > 24 ? '...' : ''} (a part's name aims at its end).` : ''}`);
  };
  for (const [key, d] of Object.entries(def.params || {})) {
    if (d?.type !== 'point' || p[key] == null) continue;
    const v = p[key];
    if (typeof v === 'string') p[key] = fix(v, key);
    else if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.at === 'string') {
      const r = fix(v.at, key);
      p[key] = typeof r === 'string' ? { ...v, at: r } : Array.isArray(r) ? (v.offset ? add(r, v.offset) : r) : { ...v, at: r.at, offset: add(r.offset, v.offset || [0, 0, 0]) };
    }
  }
}

function makeCtx(state, kind, def, p) {
  const made = { bones: [], parts: [] }, notes = [], warns = [];
  const names = () => state.bones.map((b) => b.name);
  const byName = () => new Map(state.bones.map((b) => [b.name, b]));
  const ctx = {
    state, kind, p, made, notes, warns,
    game: p.detail === 'game',
    note: (s) => notes.push(s), warn: (s) => warns.push(s),
    bones: names,
    has: (n) => state.bones.some((b) => b.name === n),
    bone: (n) => state.bones.find((b) => b.name === n) || null,
    children: (n) => state.bones.filter((b) => b.parent === n).map((b) => b.name),
    // first bone that exists among names / glob patterns / role words (case-insensitive globs)
    find(...cands) {
      const ns = names();
      for (const c of cands.flat()) {
        if (c == null) continue;
        if (ROLES[c] && !ns.includes(c)) { const r = ctx.find(...ROLES[c].filter((x) => x !== c)); if (r) return r; continue; }
        if (ns.includes(c)) return c;
        if (/[*?]/.test(c)) { const re = pat(c); const hit = ns.find((n) => re.test(n)); if (hit) return hit; }
      }
      return null;
    },
    findAll(glob) { const re = pat(glob); return names().filter((n) => re.test(n)); },
    // like find, but a clear error naming what was looked for and what the rig has
    // (`what` may start with the param's name, need('hat bone', ...); or pass {param:'hat'} last to name it exactly)
    need(what, ...cands) {
      const o = cands.length && cands.at(-1) && typeof cands.at(-1) === 'object' && !Array.isArray(cands.at(-1)) ? cands.pop() : {};
      const r = ctx.find(...cands);
      if (r) return r;
      const ns = names().filter((n) => !ctx.bone(n)?.fx), tried = cands.flat().filter(Boolean);
      const param = o.param ?? (def.params?.[what.split(' ')[0]] ? what.split(' ')[0] : null);
      const asked = tried.find((c) => typeof c === 'string' && !/[*?]/.test(c) && !ROLES[c]);
      const h = asked ? closestName(asked, ns) : null;
      throw new Error(`gesture ${kind}: needs ${what} (looked for ${tried.slice(0, 6).join(', ')})${h && h !== asked ? `; did you mean '${h}'?` : ''}; this rig has ${ns.slice(0, 30).join(', ')}${ns.length > 30 ? '...' : ''}.${param ? ` Name it with the ${param} param.` : ''}`);
    },
    // the IK target (control) that drives a chain containing bone n (or whose tip is in n), else null
    ikTarget(n) {
      for (const b of state.bones) if (b.ik && (b.ik.chain?.includes(n) || (typeof b.ik.tip === 'string' && b.ik.tip.startsWith(n + '.')))) return b.ik.target || null;
      return null;
    },
    // ...and the chain's tip point name ("lowerArm.R.tail") for that target
    // (a name like "lowerArm.R.tail" when the chain was made with one, else the resolved [x,y,z] bind point)
    ikTip(target) { for (const b of state.bones) if (b.ik?.target === target) return b.ik.tip ?? `${b.ik.chain.at(-1)}.tail`; return null; },
    point: (ref) => resolvePoint(byName(), ref),
    // a solid named by one of `words` (whole words, like the bone lookups): {ref, solid} with ref a point fixed to its bone
    partNamed(words) { for (const w of [words].flat()) { const r = partRef(state, w); if (r) return r; } return null; },
    refBone(ref) { const a = ref && typeof ref === 'object' && !Array.isArray(ref) ? ref.at : ref; return typeof a === 'string' ? parseRef(a)?.bone ?? null : null; },
    head: (n) => [...ctx.bone(n).head], tail: (n) => [...ctx.bone(n).tail],
    length: (n) => dist(ctx.bone(n).head, ctx.bone(n).tail),
    dir: (n) => norm(sub(ctx.bone(n).tail, ctx.bone(n).head)),
    // model size: the height of the bone extents (1 for an empty rig), to scale amplitudes and distances
    get size() {
      let lo = Infinity, hi = -Infinity;
      for (const b of state.bones) if (!b.control && !b.fx) for (const q of [b.head, b.tail]) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); }
      return Number.isFinite(lo) && hi - lo > 1e-3 ? hi - lo : 1;
    },
    get floor() { let lo = Infinity; for (const b of state.bones) if (!b.control && !b.fx) for (const q of [b.head, b.tail]) lo = Math.min(lo, q[1]); return Number.isFinite(lo) ? Math.min(0, lo) : 0; },
    uniq(base) { const ns = new Set([...names(), ...(state.solids || []).map((s) => s.name)]); if (!ns.has(base)) return base; for (let i = 2; ; i++) if (!ns.has(`${base}_${i}`)) return `${base}_${i}`; },
    // an effect bone: a leaf that may scale, float and vanish. parent null = world space (stays put under root motion)
    fxBone(name, { parent = null, at, dir = [0, 1, 0], length = 0.05 } = {}) {
      if (parent != null && !ctx.has(parent)) throw new Error(`gesture ${kind}: fx parent '${parent}' is not a bone`);
      const nm = ctx.uniq(name), head = Array.isArray(at) ? [...at] : ctx.point(at);
      const tail = add(head, scale(norm(dir), length));
      state.bones.push({ name: nm, parent, head: rv(head), tail: rv(tail), fx: true });
      made.bones.push(nm);
      return nm;
    },
    // run any other op (add_solid, add_shape, add_material, add_morph, set_joint, add_spring, add_ik...)
    op(name, params) {
      const before = new Set(names()), v = validate(name, { op: name, ...params }), r = OPSMOD.OPS[name].apply(state, v);
      for (const n of names()) if (!before.has(n) && !made.bones.includes(n)) made.bones.push(n);
      return r;
    },
    // a rigid part on a bone: ctx.part('drop_1', {kind:'sphere', center:[...], radius:0.02, color:'#5af', material:'gloss'})
    part(bone, spec) {
      const nm = ctx.uniq(spec.name || `${bone}_part`);
      // detail 'game': round parts get 8 segments (a sphere is then 32 triangles, not 128)
      const coarse = ctx.game && ['sphere', 'cylinder', 'cone', 'torus', 'revolve'].includes(spec.kind) ? { segments: Math.min(spec.segments ?? 16, 8) } : {};
      ctx.op('add_solid', { ...spec, ...coarse, name: nm, bone });
      made.parts.push(nm);
      return nm;
    },
    clip: (n) => state.clips.find((c) => c.name === n) || null,
    sorted: () => sortBones(state.bones),
    // the solved world pose of clip c at t (Map bone -> {q, p, s?})
    world(c, t) { const clip = typeof c === 'string' ? ctx.clip(c) : c; const bs = sortBones(state.bones); return worldPose(bs, clip ? clipSampler(clip, bs).fn(t) : {}); },
    // world position of a bind point carried by its bone in pose W
    at(W, ref) { const bn = ctx.refBone(ref), pt = ctx.point(ref); if (!bn) return pt; const w = W.get(bn), b = ctx.bone(bn); return add(w.p, quatRotate(w.q, sub(pt, b.head))); },
    // ground contacts of a point (default: the bone's tail) over a clip: [{t0, t1, tm, p:[x,y,z], fwd:[x,0,z], wraps}]
    contacts(c, ref, { height = null, speed = null, fps = 60 } = {}) {
      const clip = typeof c === 'string' ? ctx.clip(c) : c;
      if (!clip) return [];
      const bs = sortBones(state.bones), { fn, duration: D } = clipSampler(clip, bs, { hands: false }), n = Math.max(8, Math.round(D * fps));
      const pt = typeof ref === 'string' && ctx.has(ref) ? `${ref}.tail` : ref;
      const P = [], F = [];
      const bn = ctx.refBone(pt);
      for (let i = 0; i <= n; i++) { const W = worldPose(bs, fn((D * i) / n)); P.push(ctx.at(W, pt)); const w = W.get(bn); F.push(quatRotate(w.q, sub(ctx.bone(bn).tail, ctx.bone(bn).head))); }
      const ys = P.map((q) => q[1]), lo = Math.min(...ys), hi = Math.max(...ys);
      const H = height ?? Math.max(0.01, (hi - lo) * 0.12);
      const V = P.map((q, i) => (i ? dist(q, P[i - 1]) : dist(q, P[1])) * (n / D));
      const vmax = Math.max(...V), S = speed ?? Math.max(0.05, vmax * 0.25);
      let on = P.map((q, i) => q[1] <= lo + H && V[i] <= S);
      if (speed == null && !on.some(Boolean)) {
        // a treadmill walk: the stance foot is low and slides BACKWARD; the swing foot moves forward fast
        const VF = P.map((q, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n, i + 1)], f = F[i], h = norm([f[0], 0, f[2]]); return ((b[0] - a[0]) * h[0] + (b[2] - a[2]) * h[2]) * (n / D) / (i > 0 && i < n ? 2 : 1); });
        const vf = Math.max(...VF);
        on = P.map((q, i) => q[1] <= lo + Math.max(H, (hi - lo) * 0.25) && VF[i] <= 0.2 * vf);
      }
      const out = [];
      for (let i = 0; i <= n; i++) {
        if (!on[i] || (i > 0 && on[i - 1])) continue;
        let j = i; while (j < n && on[j + 1]) j++;
        out.push({ i0: i, i1: j });
      }
      if (clip.loop !== false && out.length > 1 && out[0].i0 === 0 && out.at(-1).i1 === n) { const last = out.pop(); out[0] = { i0: last.i0 - n, i1: out[0].i1, wraps: true }; }
      return out.map(({ i0, i1, wraps }) => {
        const im = Math.round((i0 + i1) / 2), k = ((im % n) + n) % n, f = F[k];
        return { t0: r4((D * i0) / n), t1: r4((D * i1) / n), tm: r4((D * im) / n), p: rv(P[k]), fwd: rv(norm([f[0], 0, f[2]])), ...(wraps ? { wraps: true } : {}) };
      });
    },
    // fit n whole cycles of about `period` seconds into the clip (loops stay seamless): {n, period}
    // with into/base a looping clip of length L: stretch ctx.D to whole loops of it that hold `own` seconds
    // (a one-shot longer than the walk it layers onto); returns the new D
    fitLoops(own) { const L = ctx.loopLen; if (!L) return ctx.D; ctx.D = L * Math.max(1, Math.round(own / L)); return ctx.D; },
    cycles(period) { const n = Math.max(1, Math.round(ctx.D / period)); return { n, period: ctx.D / n }; },
    // deterministic jitter in [-1, 1] from the seed and a key
    rand(key) { let h = 2166136261 ^ Math.round((p.seed ?? 1) * 7919); for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return ((h >>> 0) / 4294967295) * 2 - 1; },
    // clamp a time into the clip
    T: (t) => Math.max(0, Math.min(ctx.D, t)),
    // compile the beats into the clip (beat_clip); returns its report
    // compile the beats into the clip (beat_clip); returns its report.
    // opts.wrap (looping effects whose cycles cross the loop point - a drop still falling when the clip restarts):
    // write the beats over THREE loops, [0, 3D] (ctx.cycleStarts gives every cycle start in that span); the clip is
    // compiled over 3D and the middle loop [D, 2D] is kept, so whatever is in flight at the loop point carries over.
    beats(beats, opts = {}) {
      // (a motion-only kind timed by start / stop: its beats, written for the window, are moved into it)
      if (ctx.window) { beats = inWindow(beats, ctx, !!opts.wrap); opts = { ...opts, wrap: false, duration: ctx.window.full }; }
      // (a moved effect was built in the time left after its start; the clip itself is the full length)
      const D = ctx.startAt != null && (opts.duration == null || opts.duration === ctx.D) ? ctx.full : opts.duration ?? ctx.D, wrap = !!opts.wrap, span = wrap ? 3 * D : D;
      const cl = (t) => (t < 0 && t > -0.05 ? 0 : t > span && t < span + 0.05 ? span : t); // generated timings may brush the ends
      beats = beats.map((b) => (b.at == null ? b : { ...b, at: Array.isArray(b.at) ? b.at.map(cl) : cl(b.at) }));
      if (ctx.startAt != null && made.parts.length) beats = moveTo(beats, state, ctx, wrap ? span : D);
      if (wrap) beats = beats.filter((b) => !Array.isArray(b.at) ? b.at <= span : b.at[0] <= span && b.at[1] <= span);
      const name = opts.name ?? ctx.clipName, nh = Math.max(2, Math.round(D * (state.settings?.fps ?? 30)));
      const params = { op: 'beat_clip', name, duration: span, beats, loop: wrap ? false : opts.loop ?? ctx.loop, ...(wrap ? { fps: nh / D } : opts.fps ? { fps: opts.fps } : {}) };
      const base = opts.base !== undefined ? opts.base : ctx.baseClip;
      if (base) params.base = base;
      // (before compiling: with into, the new clip replaces the base clip of the same name)
      const travels = wrap && (() => {
        // the base clip itself ends somewhere else (a travelling walk): its first and last poses differ
        const bc = base ? state.clips.find((c) => c.name === base) : null;
        if (!bc) return false;
        const bs = sortBones(state.bones), smp = clipSampler(bc, bs), W0 = worldPose(bs, smp.fn(0)), W1 = worldPose(bs, smp.fn(smp.duration * (1 - 1e-6))); // (just before the end: a looping clip wraps at t = D)
        for (const b of bs) if (!b.fx && dist(W0.get(b.name).p, W1.get(b.name).p) > 0.01) return true;
        return false;
      })();
      const v = validate('beat_clip', params);
      // (past its end a one-time clip holds its last pose, so over three loops it is started with the middle one, the one kept)
      if (wrap && base && state.clips.find((c) => c.name === base)?.loop === false) v.baseShift = D;
      const rep = OPSMOD.OPS.beat_clip.apply(state, v);
      if (!wrap) return rep;
      // keep frames nh..2nh (exactly the middle loop: the bake rate was chosen so D is a whole number of frames)
      const clip = state.clips.find((c) => c.name === name);
      // the seam: frame nh (the kept loop's start) against frame 2nh (its end), every channel
      // Not a seam: a bone that is vanished (scale ~0) on both frames (a particle respawning unseen), a hinge that ends
      // whole turns on (a spinning wheel), or anything when the clip travels (root motion restarts the loop anyway).
      // (keys are picked by TIME: a clip may hold extra step keys between frames, so indexes do not line up with frames)
      const keyAt = (list, t) => list.find(([x]) => Math.abs(x - t) < 6e-5)?.[1];
      const seams = [];
      const hidden = (b) => { const sc = clip.scales?.[b]; const v = (t) => Math.max(...[keyAt(sc || [], t) ?? 1].flat().map(Math.abs)); return sc && v(D) < 1e-3 && v(2 * D) < 1e-3; };
      if (!travels) for (const fam of ['keys', 'quats', 'moves', 'positions', 'scales', 'morphs']) if (clip[fam]) for (const [b, list] of Object.entries(clip[fam])) {
        const a = keyAt(list, D), z = keyAt(list, 2 * D);
        if (a == null || z == null || (fam !== 'morphs' && fam !== 'scales' && hidden(b))) continue;
        const A = [a].flat(), Z = [z].flat();
        let d = 0; for (let i = 0; i < A.length; i++) d = Math.max(d, Math.abs(A[i] - Z[i]));
        if (fam === 'quats') d = Math.min(d, Math.max(...A.map((x, i) => Math.abs(x + Z[i])))); // q and -q are one turn
        if (fam === 'keys' && ctx.bone(b)?.joint?.type !== 'slide') { const m = ((d % 360) + 360) % 360; d = Math.min(m, 360 - m); }
        if (d > (fam === 'quats' ? 2e-3 : fam === 'keys' ? 0.05 : 1e-3)) seams.push(`${b} (${fam} by ${r4(d)})`);
      }
      const crop = (list) => list.filter(([t]) => t >= D - 6e-5 && t <= 2 * D + 6e-5).map(([t, v]) => [r4(t - D), v]);
      for (const fam of ['keys', 'quats', 'moves', 'positions', 'scales', 'morphs']) if (clip[fam]) for (const b of Object.keys(clip[fam])) clip[fam][b] = crop(clip[fam][b]);
      if (clip.root) clip.root = crop(clip.root);
      if (clip.steps) { const st = clip.steps.filter((t) => t > D + 6e-5 && t < 2 * D - 6e-5).map((t) => r4(t - D)); if (st.length) clip.steps = st; else delete clip.steps; }
      clip.duration = D; clip.loop = opts.loop ?? ctx.loop; clip.fps = nh / D;
      const warn = (rep?.warn || []).filter((w) => !/^loops, but ends away/.test(w));
      if (seams.length && (opts.loop ?? ctx.loop) !== false) warn.push(`seam: the wrapped loop jumps at its end on ${seams.slice(0, 6).join(', ')}${seams.length > 6 ? ` and ${seams.length - 6} more` : ''} - key jitter by the cycle's place in the loop (i % n) and use a lane count that divides n`);
      return { ...rep, ...(warn.length ? { warn } : { warn: undefined }), notes: [`compiled over 3 loops (${r4(span)} s) and kept the middle one, so effects in flight at the loop point carry over`] };
    },
    // every start time of a cycle of `period` s in the wrap span [0, 3D) (use with beats(..., {wrap:true}))
    // (jitter a cycle by its place in the loop, ctx.rand(`x${i % n}`), so all three loops match and the seam is clean)
    cycleStarts(period) { const n = Math.max(1, Math.round(ctx.D / period)), P = ctx.D / n, out = []; for (let i = 0; i < 3 * n; i++) out.push(i * P); return out; },
  };
  return ctx;
}

// ---------------------------------------------------------------- a one-off effect with a start
// The kind is written from its own zero. Move every beat so that the first part to show does so at `start`. The beats at
// time 0 that set things up (a puff parked at scale 0) stay at 0, so nothing is seen before. -> the moved beats
function moveTo(beats, state, ctx, end) {
  const mine = new Set(ctx.made.parts), held = new Set((state.solids || []).filter((s) => mine.has(s.name)).map((s) => s.bone));
  const size = (v) => Math.max(...[v].flat().map(Math.abs)), t0 = (b) => (Array.isArray(b.at) ? b.at[0] : b.at);
  const setup = (b) => !Array.isArray(b.at) && b.at <= 1e-9;
  if (ctx.shift == null) {
    let first = Infinity;
    for (const bone of held) {
      const own = beats.filter((b) => b.bone === bone && b.scale != null);
      // a part that no beat hides at time 0 is there from the first frame
      if (!own.some((b) => setup(b) && size(b.scale) < 1e-6)) { first = 0; break; }
      for (const b of own) if (size(b.scale) > 0.02) first = Math.min(first, t0(b));
    }
    ctx.shift = ctx.startAt - (Number.isFinite(first) ? first : 0);
  }
  const to = (t) => Math.max(0, Math.min(end, t + ctx.shift));
  ctx.moved = true;
  return beats.map((b) => (b.at == null || setup(b) ? b
    : { ...b, at: Array.isArray(b.at) ? b.at.map(to) : to(b.at), ...(b.release != null ? { release: to(b.release) } : {}) }));
}

// ---------------------------------------------------------------- a motion-only kind timed by start / stop
// The kind wrote its beats over the window's length W from its own zero: move them to start a. A pose it sets at its zero
// (a tail held up) eases in over F, a wiggle with no fade gets one (no pop at a or b), and a bone left posed at the end
// goes back to its base pose after b, so the clip outside the window plays what is under it. -> the moved beats
function inWindow(beats, ctx, wrap) {
  const { a, b, full } = ctx.window, W = b - a, F = Math.min(0.15, W / 4), cut = a > 1e-6 || b < full - 1e-6;
  const t0 = (k) => (Array.isArray(k.at) ? k.at[0] : k.at);
  if (wrap) beats = beats.filter((k) => k.at == null || (Array.isArray(k.at) ? k.at[0] : k.at) <= W + 1e-6).map((k) => (Array.isArray(k.at) ? { ...k, at: [k.at[0], Math.min(W, k.at[1])] } : k));
  const posed = (k) => !k.wiggle && k.at != null;
  const out = beats.map((k) => {
    if (k.at == null) return { ...k, at: [a, b] };
    let at = Array.isArray(k.at) ? k.at.map((t) => r4(a + t)) : r4(a + k.at);
    let wiggle = k.wiggle;
    if (cut && wiggle && !wiggle.fade && !wiggle.decay) wiggle = { ...wiggle, fade: r4(F) };
    // a pose set at the kind's zero eases in, unless another beat moves that bone before it would be done
    if (cut && a > 1e-6 && posed(k) && !Array.isArray(k.at) && k.at <= 1e-9 && !beats.some((o) => o !== k && o.bone === k.bone && posed(o) && t0(o) < F)) at = [r4(a), r4(a + F)];
    return { ...k, at, ...(wiggle !== k.wiggle ? { wiggle } : {}), ...(k.release != null ? { release: r4(a + k.release) } : {}) };
  });
  if (b < full - 1e-3) {
    const last = new Map();
    for (const k of out) if (k.bone && posed(k)) { const e = Array.isArray(k.at) ? k.at[1] : k.at; if (!last.has(k.bone) || e >= last.get(k.bone).e) last.set(k.bone, { e, k }); }
    for (const [bone, { k }] of last) if (!k.back) out.push({ bone, back: true, at: [r4(b), r4(Math.min(full, b + F))], note: 'back after stop' });
  }
  return out;
}

// ---------------------------------------------------------------- after a kind has built
// A particle is a chain of effect bones: carriers that only move, then the bone holding the part. At game detail each
// carrier is folded into what it carries (the moves add up: nothing above turns it), one bone a particle instead of three.
function foldCarriers(state, made) {
  const held = new Set((state.solids || []).map((s) => s.bone));
  const plain = (c, n) => !c.scales?.[n] && !c.positions?.[n] && !(c.keys?.[n] || []).some((k) => [k[1]].flat().some((v) => v)) && !(c.quats?.[n] || []).some((k) => Math.abs(Math.abs(k[1][3]) - 1) > 1e-9);
  const sum = (c, a, b) => {
    if (!b) return a.map(([t, v]) => [t, [...v]]);
    const at = (keys, t) => interpKeys(keys, t, c.interp || 'linear', c.loop !== false, c.duration);
    return [...new Set([...a, ...b].map((k) => k[0]))].sort((x, y) => x - y).map((t) => { const u = at(a, t), v = at(b, t); return [t, u.map((x, i) => Math.round((x + v[i]) * 1e6) / 1e6)]; });
  };
  for (const name of [...made]) {
    const i = state.bones.findIndex((b) => b.name === name), bone = state.bones[i];
    if (!bone?.fx || held.has(name) || bone.spring || bone.joint) continue;
    const kids = state.bones.filter((b) => b.parent === name);
    if (!kids.length || !kids.every((k) => k.fx && made.includes(k.name)) || !state.clips.every((c) => plain(c, name))) continue;
    for (const c of state.clips) {
      const mine = c.moves?.[name];
      if (mine) for (const k of kids) c.moves[k.name] = sum(c, mine, c.moves[k.name]);
      for (const fam of ['keys', 'quats', 'moves']) if (c[fam]) delete c[fam][name];
    }
    for (const k of kids) k.parent = bone.parent;
    state.bones.splice(i, 1);
    made.splice(made.indexOf(name), 1);
  }
}
// the effect bones that hold a part and can be scaled (a scale on a bone with children would take them too)
function partBones(state, parts) {
  const mine = new Set(parts), names = new Set((state.solids || []).filter((s) => mine.has(s.name)).map((s) => s.bone));
  return [...names].filter((n) => state.bones.find((b) => b.name === n)?.fx && !state.bones.some((b) => b.parent === n));
}
const visible = (k) => Math.max(...[k[1]].flat()) > 0.02;
const comesAndGoes = (keys) => !!keys && keys.some(visible) && !keys.every(visible);
// start / stop: of what comes and goes, only what is born between them shows; what is there all the time (a flame)
// swells in at start and away at stop. Nothing is left hanging at the end of a one-time clip. -> how many showed
function windowEffects(state, parts, clipName, start, stop) {
  const clip = state.clips.find((c) => c.name === clipName);
  const D = clip.duration, a = start ?? 0, b = Math.min(stop ?? D, D), loops = clip.loop !== false, F = Math.min(0.12, D / 10);
  const unit = (x) => Math.max(0, Math.min(1, x));
  const times = (keys, extra) => [...new Set([...keys.map((k) => k[0]), ...extra.filter((t) => t >= 0 && t <= D).map(r4)])].sort((x, y) => x - y);
  const shade = (keys, extra, f) => times(keys, extra).map((t) => [t, interpKeys(keys, t, 'linear', false, D).map((x) => r4(x * f(t)))]);
  let shown = 0;
  for (const name of partBones(state, parts)) {
    let keys = (clip.scales?.[name] || [[0, [1, 1, 1]], [D, [1, 1, 1]]]).map(([t, v]) => [t, [v].flat().length === 3 ? [...v] : [v, v, v]]);
    if (!keys.some(visible)) continue;
    if (comesAndGoes(keys)) {
      const runs = [];
      for (let i = 0; i < keys.length; i++) if (visible(keys[i])) { let j = i; while (j + 1 < keys.length && visible(keys[j + 1])) j++; runs.push([i, j]); i = j; }
      const born = ([i]) => (i > 0 ? keys[i - 1][0] : 0);
      // (in a loop, what is out at the first frame is the same puff as the one born just before the end)
      const wraps = loops && runs.length > 1 && runs[0][0] === 0 && runs.at(-1)[1] === keys.length - 1;
      const bornAt = runs.map((r, n) => born(wraps && n === 0 ? runs.at(-1) : r));
      runs.forEach(([i, j], n) => {
        if (bornAt[n] >= a - 1e-3 && bornAt[n] <= b + 1e-3) shown++;
        else for (let k = i; k <= j; k++) keys[k][1] = [0, 0, 0];
      });
      if (!loops) keys = shade(keys, [D - F, D], (t) => unit((D - t) / F));
    } else {
      keys = shade(keys, [a, a + F, b, b + F], (t) => (a > 0 ? unit((t - a) / F) : 1) * (b < D ? unit(1 - (t - b) / F) : 1));
      shown++;
    }
    (clip.scales ||= {})[name] = keys;
  }
  return shown;
}
// What an effect really shows, read off the finished keys: a kind's own timeline lists every birth of its repeated
// loops, including those start / stop then trim away. -> ['steam x7: seen 1.6-2.9 s, each about 0.4 s']
function seenEffects(state, parts, clipName) {
  const clip = state.clips.find((c) => c.name === clipName), groups = new Map();
  for (const name of partBones(state, parts)) {
    const keys = clip?.scales?.[name], stem = name.replace(/([_.]?\d+)+$/, '') || name;
    const g = groups.get(stem) || { n: 0, first: Infinity, last: -Infinity, lives: [] };
    if (!keys) { g.first = 0; g.last = clip?.duration ?? 0; g.n++; groups.set(stem, g); continue; }
    for (let i = 0; i < keys.length; i++) {
      if (!visible(keys[i])) continue;
      let j = i;
      while (j + 1 < keys.length && visible(keys[j + 1])) j++;
      const from = keys[i][0], to = keys[j][0];
      g.first = Math.min(g.first, from); g.last = Math.max(g.last, to);
      if (i > 0 && j < keys.length - 1) g.lives.push(keys[j + 1][0] - keys[i - 1][0]);
      i = j;
    }
    if (Number.isFinite(g.first)) { g.n++; groups.set(stem, g); }
  }
  return [...groups].map(([stem, g]) => `${stem} x${g.n}: seen ${r4(g.first)}-${r4(g.last)} s${g.lives.length ? `, each about ${+(g.lives.reduce((a, b) => a + b, 0) / g.lives.length).toFixed(1)} s` : ''}`);
}
// a result as an AI should read it: effect bones summed up, long name lists and lines cut (the doc holds the rest)
export function compactResult(r) {
  if (!r?.gesture) return r;
  const fx = new Set(r.effects ? r.addedBones || [] : []);
  const list = (a) => (a?.length > 12 ? [...a.slice(0, 8), `... ${a.length - 8} more`] : a);
  return { ...r, ...(r.addedBones ? { addedBones: list(r.addedBones) } : {}), ...(r.addedParts ? { addedParts: list(r.addedParts) } : {}),
    ...(r.timeline ? { timeline: r.timeline.filter((l) => !fx.has(l.slice(0, l.indexOf(':')))).map((l) => (l.length > 400 ? `${l.slice(0, 300)} ... (${l.length - 300} more characters)` : l)) } : {}) };
}

// mark the effect bones that vanish when no clip plays them (core/anim.js clipSampler, core/export.js rest scale)
function restEffects(state, parts, clipName, rest) {
  if (!rest || rest === 'shown') return 0;
  const clip = state.clips.find((c) => c.name === clipName), mine = new Set(parts);
  let n = 0;
  for (const name of new Set((state.solids || []).filter((s) => mine.has(s.name)).map((s) => s.bone))) {
    const bone = state.bones.find((b) => b.name === name);
    if (!bone?.fx || state.bones.some((b) => b.parent === name)) continue; // (a scale on a bone with children would take them too)
    if (rest === 'transient' && !(clip?.scales?.[name] || []).some((k) => [k[1]].flat().every((v) => Math.abs(v) < 1e-6))) continue;
    bone.hideAtRest = true;
    n++;
  }
  return n;
}

// The same effect played in a second clip: where a chain of effect bones it just made is one that already exists (same
// parent, places and parts), the tracks go onto the old bones and the new ones are dropped. A clip that keys the old
// bones already keeps both sets (the same effect twice in one clip is meant). -> {new name: old name}
function reuseEffects(state, made, clipName) {
  const FAMS = ['keys', 'quats', 'moves', 'positions', 'scales', 'morphs'], mine = new Set(made.bones), map = {};
  const clips = [];
  for (let c = state.clips.find((x) => x.name === clipName); c; c = c.layerOn) clips.push(c);
  const stem = (n) => n.replace(/_\d+/g, ''), kids = (n) => state.bones.filter((b) => b.parent === n);
  const parts = (n) => (state.solids || []).filter((s) => s.bone === n).map(({ name, bone, id, ...spec }) => JSON.stringify(spec)).sort();
  const sig = (b) => JSON.stringify([stem(b.name), b.head, b.tail, parts(b.name), kids(b.name).map(sig).sort()]);
  const plain = (b) => b.fx && !b.spring && !b.joint && kids(b.name).every(plain);
  const tree = (b) => [b.name, ...kids(b.name).flatMap((k) => tree(k))];
  // (a clip baked over another holds every resting effect bone at scale 0: that is not playing it)
  const moves = (f, v) => (f === 'quats' ? Math.abs(Math.abs(v[3]) - 1) > 1e-6 : [v].flat().some((x) => Math.abs(x) > 1e-6));
  const playsIn = (c, n) => (c.scales?.[n] ? c.scales[n].some(([, v]) => moves('scales', v)) : FAMS.some((f) => c[f]?.[n]?.some(([, v]) => moves(f, v))));
  const keyed = (b) => tree(b).some((n) => clips.some((c) => playsIn(c, n)));
  const pair = (n, o) => {
    map[n.name] = o.name;
    const left = kids(o.name).map((k) => [k, sig(k)]);
    for (const k of kids(n.name)) { const i = left.findIndex(([, s]) => s === sig(k)); pair(k, left.splice(i, 1)[0][0]); }
  };
  const used = new Set();
  for (const n of state.bones.filter((b) => mine.has(b.name) && !mine.has(b.parent) && plain(b))) {
    const want = sig(n), o = state.bones.find((b) => !mine.has(b.name) && !used.has(b.name) && b.parent === n.parent && plain(b) && !keyed(b) && sig(b) === want);
    if (o) { used.add(o.name); pair(n, o); }
  }
  const gone = new Set(Object.keys(map));
  if (!gone.size) return map;
  for (const c of clips) {
    // the old bone's own tracks here are its rest: all of them give way, so a family the new bone lacks leaves none behind
    for (const n of Object.values(map)) for (const f of FAMS) if (c[f]) delete c[f][n];
    for (const f of FAMS) if (c[f]) for (const n of Object.keys(c[f])) if (map[n]) { c[f][map[n]] = c[f][n]; delete c[f][n]; }
  }
  // (the old parts stand for the dropped ones in what the reply says was seen)
  const dropped = new Set((state.solids || []).filter((s) => gone.has(s.bone)).map((s) => s.name)), kept = new Set(Object.values(map));
  state.solids = (state.solids || []).filter((s) => !gone.has(s.bone));
  state.bones = state.bones.filter((b) => !gone.has(b.name));
  made.bones = made.bones.filter((n) => !gone.has(n));
  made.parts = [...made.parts.filter((n) => !dropped.has(n)), ...state.solids.filter((s) => kept.has(s.bone)).map((s) => s.name)];
  return map;
}

// ---------------------------------------------------------------- the op
export const GESTURE_OPS = {
  gesture: {
    group: 'animation',
    open: true, // its params depend on the kind (checked in apply)
    summary: 'A finished motion or effect by NAME, fitted to this rig: acting (nod, wave, shrug, bow, tip_hat...), goblin fidgets, mechanical (strut flex, piston pump, engine shake...), ground contact (shoe squash, footprints, dust puffs...), fluids (drip, boil, leak...), organic (breathe, jiggle, heartbeat...), air (smoke, steam, sparks, embers...). It finds the bones by role, adds any small effect parts it needs, and solves the motion. into:"walk" layers it onto a clip. guide {ops:["gesture"]} lists every kind with its params; guide {ops:["gesture.drip"]} one kind.',
    params: {
      kind: { type: 'string', required: true, desc: 'Which gesture (see guide {ops:["gesture"]}).' },
      ...COMMON,
    },
    example: { op: 'gesture', kind: 'nod' },
    apply(state, raw) {
      const kind = raw.kind, def = GESTURES[kind];
      if (!def) { const h = closestName(kind, Object.keys(GESTURES)); throw new Error(`gesture: no kind '${kind}'${h ? `; did you mean '${h}'?` : ''}. Kinds: ${Object.keys(GESTURES).join(', ')}`); }
      const p = checkParams(kind, def, raw);
      const partNotes = [];
      partPoints(state, def, p, partNotes, kind);
      let ctx = makeCtx(state, kind, def, p);
      for (const n of partNotes) ctx.note(`${kind}.${n}`);
      const into = p.into ? state.clips.find((c) => c.name === p.into) : null;
      if (p.into && !into) { const h = closestName(p.into, state.clips.map((c) => c.name)); throw new Error(`gesture ${kind}.into: no clip '${p.into}'${h ? `; did you mean '${h}'?` : state.clips.length ? `. Clips: ${state.clips.map((c) => c.name).join(', ')}` : ' (make that clip first)'}`); }
      // a person (add_person, motion 2) gestures from standing at ease, for as long as the gesture takes
      const ease = !p.base && !into && state.person?.motion === 2 && FROM_IDLE.has(kind) ? state.clips.find((c) => c.procedural === 'idle' && c.motion === 2 && c.name !== (p.name ?? kind)) : null;
      const base = p.base ? state.clips.find((c) => c.name === p.base) : ease || null;
      if (p.base && !base) { const h = closestName(p.base, state.clips.map((c) => c.name)); throw new Error(`gesture ${kind}.base: no clip '${p.base}'${h ? `; did you mean '${h}'?` : ''}`); }
      const clipLen = (c) => { if (c.duration) return c.duration; const bs = sortBones(state.bones); return clipSampler(c, bs).duration; };
      // a one-off given a start happens then: its clip holds the wait as well as the effect
      const late = def.loop === false && p.start > 0 ? p.start : 0;
      const loops = (L, own) => L * Math.max(1, Math.round((late + own / p.speed) / L), Math.floor(late / L) + 1);
      let D = p.duration;
      const loopClip = into && into.loop !== false ? into : base && base.loop !== false ? base : null;
      ctx.loopLen = loopClip ? clipLen(loopClip) : null;
      if (D == null) {
        const own = typeof def.duration === 'function' ? def.duration(p, ctx) : def.duration ?? 2;
        // a one-shot laid into a loop gets whole loops of it that hold the gesture (wave into walk = 2 walk cycles);
        // a looping effect keeps the clip's own length
        if (into) { const L = clipLen(into); D = into.loop !== false && (def.loop === false || p.loop === false) ? loops(L, own) : L; }
        else if (base && base.loop !== false && !(ease && (p.loop ?? def.loop) === false)) D = loops(clipLen(base), own);
        else D = late + own / p.speed;
        // (say so when the clip laid into changes length: a 3 s idle that becomes 6 s is easy to miss)
        if (into && Math.abs(D - clipLen(into)) > 1e-6) { const n = `duration: '${into.name}' ran ${r4(clipLen(into))} s and now runs ${r4(D)} s (${Math.round(D / clipLen(into))} loops of it) to hold the ${kind}${late ? ` from start ${late}` : ''}; give duration (whole loops of ${r4(clipLen(into))} s) to choose`; partNotes.push(n); ctx.note(`${kind}.${n}`); }
      }
      if (!(D > 0)) throw new Error(`gesture ${kind}: duration must be > 0`);
      const timed = p.start != null || p.stop != null;
      if (timed && !((p.stop ?? D) > (p.start ?? 0) && (p.start ?? 0) < D)) throw new Error(`gesture ${kind}: start must be before stop and inside the clip (${r4(D)} s), got start ${p.start ?? 0}, stop ${p.stop ?? r4(D)}`);
      const prep = (ctx) => {
        ctx.D = D;
        ctx.particles = p.particles || 0;
        ctx.soft = !!p.soft;
        ctx.rest = p.rest ?? null;
        ctx.clipName = p.name ?? (into ? into.name : kind);
        ctx.baseClip = into ? into.name : base ? base.name : null;
        ctx.loop = p.loop ?? (into ? into.loop !== false : base?.loop === false ? false : def.loop ?? true);
        // a one-off effect with a start is built in the time that is left and moved there (ctx.beats); one that repeats round
        // a loop (def.wraps) keeps the loop's length and is turned by `start` inside it
        if (def.loop === false && p.start != null) {
          ctx.startAt = p.start; ctx.full = D;
          if (!(ctx.loop && def.wraps)) ctx.D = D - p.start;
        }
        // a time in the kind's own seconds -> clip seconds, and an amount scaled by `amount`
        ctx.A = (x) => (Array.isArray(x) ? x.map((v) => v * p.amount) : x * p.amount);
      };
      prep(ctx);
      // (a motion-only kind given start / stop is built again inside that window: what the first build changed is put back)
      const snap = timed ? { bones: structuredClone(state.bones), clips: [...state.clips], solids: state.solids && [...state.solids], shapes: state.shapes && [...state.shapes] } : null;
      let rep = def.build(ctx, p) || null;
      if (timed && !ctx.made.parts.length) {
        // motion only (a tail swish, a nod): its beats are written for the window's length and moved to start; outside
        // it the clip plays what is under it (or the rest pose)
        Object.assign(state, snap);
        for (const k of ['solids', 'shapes']) if (snap[k] === undefined) delete state[k];
        ctx = makeCtx(state, kind, def, p);
        for (const n of partNotes) ctx.note(`${kind}.${n}`);
        prep(ctx);
        const a = p.start ?? 0, b = Math.min(p.stop ?? D, D);
        ctx.startAt = null; ctx.loopLen = null; ctx.D = b - a;
        ctx.window = { a, b, full: D };
        rep = def.build(ctx, p) || null;
        if (ctx.made.parts.length) throw new Error(`gesture ${kind}: start / stop: it added effect parts only on its second build; give the times with beat_clip instead`);
        ctx.note(`${kind}: its motion plays ${r4(a)}-${r4(b)} s of the ${r4(D)} s clip (start / stop); outside that, ${ctx.baseClip ? `'${ctx.baseClip}' plays as it was` : 'the rest pose'}`);
      }
      if (ctx.game) foldCarriers(state, ctx.made.bones);
      if (timed && ctx.window) { /* motion only: already placed in its window */ }
      else if (timed) {
        if (!ctx.made.parts.length) throw new Error(`gesture ${kind}: start / stop time what an effect makes appear, and ${kind} adds no parts; to move later, give the motion its own times with beat_clip`);
        // (a moved effect is already where it should be: only stop still trims it)
        // (ctx.fitted: the kind fitted itself inside start..stop, e.g. a pour that tips, pours and tips back in it)
        if (!ctx.fitted && !windowEffects(state, ctx.made.parts, ctx.clipName, ctx.moved ? undefined : p.start, p.stop)) ctx.warns.push(`${kind}: nothing appears between start ${p.start ?? 0} and stop ${p.stop ?? r4(D)} s: widen them`);
      } else {
        const c = state.clips.find((x) => x.name === ctx.clipName);
        if (c?.loop === false && partBones(state, ctx.made.parts).some((n) => comesAndGoes(c.scales?.[n]) && visible(c.scales[n][0]))) ctx.note(`${kind}: '${ctx.clipName}' plays once and this is in full flow from its first frame to its last: give start / stop (seconds) to show it only while it should`);
      }
      const hid = restEffects(state, ctx.made.parts, ctx.clipName, p.rest);
      if (hid) ctx.note(`${kind}: ${p.rest === 'transient' ? 'the parts it switches off' : 'its parts'} show only while clip '${ctx.clipName}' (or one built on it) plays; gesture it again with into:'<other clip>' to play it there too, or rest:'shown' to keep them visible`);
      const reused = p.reuse && ctx.made.parts.length ? reuseEffects(state, ctx.made, ctx.clipName) : {}, twice = Object.keys(reused).length;
      if (twice) ctx.note(`${kind}: ${twice} effect bones are the ones an earlier gesture made (the same effect in another clip): their tracks went on those`);
      const out = state.clips.find((c) => c.name === ctx.clipName);
      if (out && state.person?.motion === 2 && GESTURE_HAND[kind]) out.hand = GESTURE_HAND[kind];
      const effects = ctx.made.parts.length ? seenEffects(state, ctx.made.parts, ctx.clipName) : [];
      // (timed: the kind's lines for its effect bones describe births that are no longer there)
      if (twice && rep?.timeline) rep.timeline = rep.timeline.filter((l) => !reused[l.slice(0, l.indexOf(':'))]);
      if (timed && rep?.timeline) rep.timeline = rep.timeline.filter((l) => !ctx.made.bones.includes(l.slice(0, l.indexOf(':'))));
      return {
        gesture: kind, clip: ctx.clipName, duration: r4(out?.duration ?? ctx.D),
        ...(ctx.made.bones.length ? { addedBones: ctx.made.bones } : {}), ...(ctx.made.parts.length ? { addedParts: ctx.made.parts } : {}),
        ...(rep && typeof rep === 'object' ? { timeline: rep.timeline, ...(rep.holds ? { holds: rep.holds } : {}), ...(rep.solved ? { solved: rep.solved } : {}), ...(rep.ik ? { ik: rep.ik } : {}), ...(rep.limits ? { limits: rep.limits } : {}) } : {}),
        ...(effects.length ? { effects } : {}),
        ...(ctx.notes.length ? { notes: ctx.notes } : {}),
        ...((ctx.warns.length || rep?.warn) ? { warn: [...ctx.warns, ...(rep?.warn || [])] } : {}),
      };
    },
  },
};

// ops.js imports this file and this file imports ops.js: whichever finishes second registers the op
try { Object.assign(OPSMOD.OPS, GESTURE_OPS); } catch { /* ops.js is still loading: it adds the op itself */ }

// guide: the catalogue (compact by default; full for ops:['gesture'], one kind for 'gesture.<kind>')
export function gestureDocs(which = null) {
  const one = (k, d) => ({
    family: d.family, summary: d.summary,
    params: Object.fromEntries(Object.entries(d.params || {}).map(([n, s]) => [n, `${s.type}${s.required ? ' (required)' : ''}${s.default !== undefined ? ` = ${JSON.stringify(s.default)}` : ''}: ${s.desc}`])),
    ...(d.example ? { example: d.example } : {}),
  });
  // one line per kind by family (~15k characters; the full docs are ~100k and overflow a tool reply)
  if (which === 'lines') {
    const by = {};
    for (const [k, d] of Object.entries(GESTURES)) { const s = String(d.summary || '').split(/(?<=[.!?])\s/)[0]; (by[d.family] ||= {})[k] = s.length > 120 ? s.slice(0, 117) + '...' : s; }
    return { kinds: by, common: Object.fromEntries(Object.entries(COMMON).map(([n, s]) => [n, s.desc])), more: "one kind's params: guide {ops:['gesture.drip']}; every kind in full: guide {ops:['gesture.all']} (~100k characters)" };
  }
  if (which === 'all') which = null;
  if (which === 'compact') {
    const by = {};
    for (const [k, d] of Object.entries(GESTURES)) (by[d.family] ||= []).push(k);
    return Object.fromEntries(Object.entries(by).map(([f, ks]) => [f, ks.join(', ')]));
  }
  if (which) return GESTURES[which] ? { [which]: one(which, GESTURES[which]), common: Object.fromEntries(Object.entries(COMMON).map(([n, s]) => [n, s.desc])) } : null;
  return { common: Object.fromEntries(Object.entries(COMMON).map(([n, s]) => [n, s.desc])), kinds: Object.fromEntries(Object.entries(GESTURES).map(([k, d]) => [k, one(k, d)])) };
}
