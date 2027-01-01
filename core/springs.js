// Secondary motion: spring bones (tails, antennae, ears, tentacle tips, fins, wing tips, bellies) that lag behind,
// overshoot and settle as the rest of the body moves. Baked into the clip like everything else, so the GLB plays it
// in any engine with no physics runtime.
//
// A spring bone's TAIL is a point mass pulled toward where the animation puts it (a damped spring, natural frequency
// from `stiffness`, damping ratio `damping`, optional `gravity`), kept at the bone's length and within `limit`
// degrees of the animated direction. Damping is relative to the target's own motion, so a spring follows steady
// motion without dragging and only swings on changes. Chains (tail_1..n each a spring) whip naturally: each bone's
// head rides on its parent's simulated tail.
//
// Springs make clips stateful (each frame depends on the ones before), so clipFrames() simulates a whole clip at the
// bake rate: looping clips run three cycles and keep the last (a seamless steady-state loop). Export, check's clip
// test and tools/glbcheck all read these same frames.
import { clipSampler, worldPose } from './anim.js';
import { hasRopes, simulateRopes } from './ropes.js';
import { add, sub, dot, cross, len, norm, quatMul, quatInv, quatRotate, slerp, mirrorName, closestName } from './math.js';

const springy = (bones, settings) => settings?.springs !== false && bones.some((b) => b.spring && b.parent);
// does a clip have to be worked out frame by frame (springs, ropes), or can any moment of it be sampled on its own?
export const hasSprings = (bones, settings) => springy(bones, settings) || hasRopes(bones);
const DEFAULTS = { stiffness: 0.5, damping: 0.3, gravity: 0, limit: 70 };

// stiffness 0..1 -> natural frequency 0.5 Hz (floppy) .. 6 Hz (stiff)
const omega = (s) => 2 * Math.PI * 0.5 * 12 ** Math.max(0, Math.min(1, s));
function fromTo(a, b) { // shortest-arc quaternion taking unit vector a onto unit vector b
  const d = dot(a, b);
  if (d < -0.999999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q);
  return q.map((x) => x / l);
}

// -> { times: Float32Array, worlds: [Map bone -> {q, p}] } at `fps`, springs simulated (if any and enabled).
const cache = new WeakMap(); // clip object -> { bones, fps, out }
// fps: forced rate (callers comparing at a fixed rate); default the clip's own (add_clip fps), settings.fps, else 30
export function clipFrames(bones, clip, { fps: forced = null, settings = null } = {}) {
  const fps = forced ?? clip.fps ?? settings?.fps ?? 30;
  const hit = cache.get(clip);
  if (hit && (hit.bones === bones || (hit.out.ropes && hit.bones.length === bones.length && bones.every((b, i) => b === hit.bones[i]))) && hit.fps === fps && hit.springsOn === (settings?.springs !== false)) return hit.out;
  const { fn, duration } = clipSampler(clip, bones);
  const n0 = Math.max(2, Math.round(duration * fps) + 1);
  let T = Array.from({ length: n0 }, (_, f) => (f / (n0 - 1)) * duration);
  // clip.steps (beat_clip instant changes): also sample just before each jump so playback steps instead of sliding
  // (not with spring bones: their simulation needs even frames)
  if (Array.isArray(clip.steps) && clip.steps.length && !hasSprings(bones, settings)) T = [...T, ...clip.steps.filter((x) => x > 0 && x < duration && !T.some((y) => Math.abs(y - x) < 1e-5))].sort((a, b) => a - b);
  const n = T.length, times = new Float32Array(T);
  const anim = Array.from(times, (t) => worldPose(bones, fn(t)));
  // add_clip springs: false = this clip bakes no secondary motion; 'moved' = only spring bones the clip moves (keyed
  // themselves or carried by a bone that moves): an overlay roar that keys the upper body leaves the tail at rest
  // instead of baking gravity sag into tail channels that would override the walk's tail when layered
  let on = springy(bones, settings) && clip.springs !== false, only = null;
  if (on && clip.springs === 'moved') { only = movedBones(bones, anim); on = bones.some((b, i) => b.spring && b.parent && only.has(i)); }
  const out = { times, worlds: on ? simulate(bones, anim, duration / (n - 1), clip.loop !== false, only) : anim, springs: on };
  if (hasRopes(bones)) { const r = simulateRopes(bones, times, out.worlds, clip.loop !== false); out.worlds = r.worlds; out.ropes = r.report; out.springs = true; } // (core/ropes.js)
  cache.set(clip, { bones, fps, springsOn: settings?.springs !== false, out });
  return out;
}

// The bones (indices) whose animated world pose leaves the bind pose in any frame (bind = identity rotation at the head).
export function movedBones(bones, anim) {
  const out = new Set();
  bones.forEach((b, i) => {
    for (const W of anim) {
      const w = W.get(b.name);
      if (Math.abs(Math.abs(w.q[3]) - 1) > 1e-9 || Math.abs(w.p[0] - b.head[0]) + Math.abs(w.p[1] - b.head[1]) + Math.abs(w.p[2] - b.head[2]) > 1e-7 || (w.s && Math.abs(w.s[0] - 1) + Math.abs(w.s[1] - 1) + Math.abs(w.s[2] - 1) > 1e-7)) { out.add(i); break; }
    }
  });
  return out;
}

// only: a Set of bone indices whose springs simulate (the rest follow the animation); null = every spring bone
function simulate(bones, anim, frameDt, loop, only = null) {
  const B = bones.length, n = anim.length;
  const pi = bones.map((b) => (b.parent ? bones.findIndex((x) => x.name === b.parent) : -1));
  const rest = bones.map((b) => sub(b.tail, b.head)), L = rest.map(len), dir0 = rest.map((v, i) => v.map((x) => x / (L[i] || 1)));
  const sp = bones.map((b, i) => (b.spring && pi[i] >= 0 && L[i] > 1e-6 && (!only || only.has(i)) ? { ...DEFAULTS, ...b.spring } : null));
  const w = sp.map((s) => (s ? omega(s.stiffness) : 0));
  // animated pose of each bone relative to its animated parent, per frame
  const locals = anim.map((W) => bones.map((b, i) => {
    const me = W.get(b.name);
    if (pi[i] < 0) return { q: me.q, p: me.p };
    const pw = W.get(bones[pi[i]].name), iq = quatInv(pw.q);
    return { q: quatMul(iq, me.q), p: quatRotate(iq, sub(me.p, pw.p)) };
  }));
  // substeps: keep omega * dt small (stable, accurate) for the stiffest spring
  const S = Math.max(4, Math.ceil((Math.max(...w) * frameDt) / 0.35));
  const dt = frameDt / S;
  const x = new Array(B), v = new Array(B), dPrev = new Array(B);
  const pose = (f, u, integrate) => {
    const Wd = new Map(), arr = new Array(B), f1 = Math.min(n - 1, f + 1);
    for (let i = 0; i < B; i++) {
      const a = locals[f][i], b2 = locals[f1][i];
      const lq = u ? slerp(a.q, b2.q, u) : a.q, lp = u ? a.p.map((c, k) => c + (b2.p[k] - c) * u) : a.p;
      let q, p;
      if (pi[i] < 0) { q = lq; p = lp; } else { const P = arr[pi[i]]; q = quatMul(P.q, lq); p = add(P.p, quatRotate(P.q, lp)); }
      if (sp[i]) {
        // A spring bone hangs from wherever its parent's (possibly swinging) tip is, but aims at its OWN animated world
        // direction. (Aiming relative to a lagging parent compounded the lag down a chain: a soft 4-bone tail curled
        // ~180 degrees on a 40 degree turn and never settled.)
        const A0 = anim[f].get(bones[i].name), A1 = anim[f1].get(bones[i].name);
        q = u ? slerp(A0.q, A1.q, u) : A0.q;
        const s = sp[i], desired = add(p, quatRotate(q, rest[i]));
        // Damping is relative to how the ANIMATED body carries this tip (not the springy parent's swing): energy a
        // swinging parent pumps into its child is then damped away instead of ringing down the chain forever.
        const ah = u ? A0.p.map((c, k) => c + (A1.p[k] - c) * u) : A0.p, carried = add(ah, quatRotate(q, rest[i]));
        if (x[i] === undefined) { x[i] = desired; v[i] = [0, 0, 0]; dPrev[i] = carried; }
        if (integrate) {
          const vd = sub(carried, dPrev[i]).map((c) => c / dt); dPrev[i] = carried;
          // the tip springs toward where the ANIMATION puts it in the world (the standard "spring to animated pose"
          // jiggle); bone lengths are then enforced as constraints below. Springing toward a point measured from the
          // swinging parent instead let a parent pump its child, and a soft chain rang for seconds.
          const k = w[i] * w[i], c = 2 * s.damping * w[i];
          const acc = [0, 1, 2].map((j) => k * (carried[j] - x[i][j]) - c * (v[i][j] - vd[j]) + (j === 1 ? -9.81 * s.gravity : 0));
          const nv = v[i].map((c2, j) => c2 + acc[j] * dt);
          let nx = x[i].map((c2, j) => c2 + nv[j] * dt);
          // keep the bone's length, and within `limit` degrees of where the animation points it
          let d = norm(sub(nx, p));
          const dd = norm(sub(desired, p)), ang = Math.acos(Math.max(-1, Math.min(1, dot(d, dd))));
          const lim = (s.limit * Math.PI) / 180;
          if (ang > lim) { const t = 1 - lim / ang; d = norm(d.map((c2, j) => c2 + (dd[j] - c2) * t)); }
          nx = add(p, d.map((c2) => c2 * L[i]));
          v[i] = sub(nx, x[i]).map((c2) => c2 / dt);
          x[i] = nx;
        }
        const d = norm(sub(x[i], p));
        const swing = fromTo(quatRotate(q, dir0[i]), d);
        q = quatMul(sp[i].amount != null && sp[i].amount !== 1 ? slerp([0, 0, 0, 1], swing, sp[i].amount) : swing, q); // (amount: the share of the swing that shows, add_person soft)
      }
      arr[i] = { q, p };
      const s0 = anim[f].get(bones[i].name).s, s1 = anim[f1].get(bones[i].name).s;
      if (s0 || s1) { const a = s0 || [1, 1, 1], z = s1 || [1, 1, 1]; arr[i].s = u ? a.map((c, k) => c + (z[k] - c) * u) : a; }
      const A0 = anim[f].get(bones[i].name); // (a child carried by its parent's scale: the GLB's local translation and own scale)
      if (A0.lt) { const A1 = anim[f1].get(bones[i].name), mix = (a, z) => (u && z ? a.map((c, k) => c + (z[k] - c) * u) : a); arr[i].lt = mix(A0.lt, A1.lt); arr[i].ls = mix(A0.ls, A1.ls); }
      Wd.set(bones[i].name, arr[i]);
    }
    return Wd;
  };
  const out = new Array(n);
  const cycles = loop ? 3 : 1;
  for (let cyc = 0; cyc < cycles; cyc++) {
    const last = cyc === cycles - 1;
    for (let f = 0; f < n - 1; f++) {
      if (last) out[f] = pose(f, 0, false);
      for (let s = 1; s <= S; s++) pose(f, s / S, true);
    }
  }
  // a looping clip ends exactly where it starts (after three cycles the residual is ~1 degree; make it zero)
  out[n - 1] = loop ? out[0] : pose(n - 1, 0, false);
  return out;
}

// ---------------------------------------------------------------- ops
const pat = (g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
function pick(state, list, mirror) {
  const names = state.bones.map((b) => b.name), out = [];
  for (const g of list) {
    const re = pat(g), hit = names.filter((n) => re.test(n));
    if (!hit.length) { const h = closestName(g, names); throw new Error(`no bone matches '${g}'${h ? `; did you mean '${h}'?` : ''}`); }
    for (const h of hit) if (!out.includes(h)) out.push(h);
  }
  if (mirror) for (const h of [...out]) { const m = mirrorName(h); if (m !== h && names.includes(m) && !out.includes(m)) out.push(m); }
  return out;
}
export const SPRING_OPS = {
  add_spring: {
    group: 'animation',
    summary: 'Secondary motion: these bones lag, overshoot and settle as the body moves (tails, antennae, ears, ponytails, tentacle tips, fins, wing tips, a belly bone). Simulated over every clip and baked into the GLB. A chain of spring bones whips.',
    params: {
      bones: { type: 'strings', required: true, desc: 'Bone names or patterns, e.g. ["tail_*"], ["antenna_*.L"], ["arm*_4.*", "arm*_5.*"]. Order = root to tip for tipStiffness.' },
      stiffness: { type: 'number', default: DEFAULTS.stiffness, desc: '0 = floppy (0.5 Hz) .. 1 = stiff (6 Hz). Antenna ~0.6, tail ~0.45, ear ~0.7, belly ~0.75.' },
      tipStiffness: { type: 'number', desc: 'Stiffness for the last bone in the list; bones in between are interpolated (a tail that gets floppier toward the tip).' },
      damping: { type: 'number', default: DEFAULTS.damping, desc: '0..1 damping ratio: 0.1 = wobbly, 0.3 = lively, 0.7 = soft settle, 1 = no overshoot.' },
      gravity: { type: 'number', default: DEFAULTS.gravity, desc: '0..1 x 9.81 m/s^2 pulling the tip down (droopy ears, heavy tails).' },
      limit: { type: 'number', default: DEFAULTS.limit, desc: 'Max degrees a spring may swing away from where the animation points it.' },
      mirror: { type: 'bool', default: false, desc: 'Also the .R twins of .L bones (and vice versa).' },
    },
    example: { op: 'add_spring', bones: ['tail_*'], stiffness: 0.55, tipStiffness: 0.3, damping: 0.25 },
    apply(state, p) {
      const names = pick(state, p.bones, p.mirror);
      for (const [k, lo, hi] of [['stiffness', 0, 1], ['damping', 0, 2], ['gravity', 0, 3], ['tipStiffness', 0, 1], ['limit', 1, 179]]) if (p[k] != null && !(p[k] >= lo && p[k] <= hi)) throw new Error(`add_spring.${k} must be ${lo}..${hi}`);
      const roots = [];
      // stiffness runs root -> tip along each CHAIN separately: tail_1..n, antenna_1..n.L and antenna_1..n.R, arm3_4..6.R
      const chainKey = (nm) => nm.replace(/_\d+(?=\.|$)/, '_#');
      const chains = new Map();
      for (const nm of names) { const k = chainKey(nm); if (!chains.has(k)) chains.set(k, []); chains.get(k).push(nm); }
      names.forEach((nm) => {
        const b = state.bones.find((x) => x.name === nm);
        if (!b.parent) { roots.push(nm); return; }
        const ch = chains.get(chainKey(nm)), t = ch.length > 1 ? ch.indexOf(nm) / (ch.length - 1) : 1;
        const st = p.tipStiffness != null ? p.stiffness + (p.tipStiffness - p.stiffness) * t : p.stiffness;
        b.spring = { stiffness: Math.round(st * 1000) / 1000, damping: p.damping, gravity: p.gravity, limit: p.limit };
      });
      if (roots.length === names.length) throw new Error(`${roots.join(', ')}: a root bone can't be a spring (it has nothing to hang from)`);
      return { springs: names.filter((nm) => !roots.includes(nm)), ...(roots.length ? { skipped: roots, why: 'root bones have no parent to hang from' } : {}) };
    },
  },
  remove_spring: {
    group: 'animation',
    summary: 'Make bones ordinary again (no secondary motion).',
    params: { bones: { type: 'strings', required: true, desc: 'Bone names or patterns.' }, mirror: { type: 'bool', default: false, desc: 'Also the mirrored twins.' } },
    apply(state, p) { const names = pick(state, p.bones, p.mirror); for (const nm of names) delete state.bones.find((x) => x.name === nm).spring; return { removed: names }; },
  },
};

// Springs that suit each template (new_skeleton springs:true): [{bones, stiffness, tipStiffness?, damping?, gravity?}]
export function templateSprings(template, bones) {
  const has = (re) => bones.some((b) => re.test(b.name));
  const S = [];
  if (has(/^antenna_/)) S.push({ bones: ['antenna_*'], stiffness: 0.62, tipStiffness: 0.45, damping: 0.22 });
  if (has(/^eyestalk_2/)) S.push({ bones: ['eyestalk_2.*'], stiffness: 0.8, damping: 0.3 });
  if (has(/^feeder\d+_2/)) S.push({ bones: ['feeder*_2.*'], stiffness: 0.85, damping: 0.35 });
  if (template === 'arthropod' && has(/^tail_/)) S.push({ bones: ['tail_*'], stiffness: 0.8, tipStiffness: 0.65, damping: 0.4 });
  else if (has(/^tail_/)) S.push({ bones: ['tail_*'], stiffness: 0.55, tipStiffness: 0.32, damping: 0.25, gravity: template === 'bird' ? 0 : 0.15 });
  if (has(/^arm\d+_\d+\./)) { // the outer half of each tentacle
    const n = Math.max(...bones.map((b) => +(/^arm\d+_(\d+)\./.exec(b.name)?.[1] || 0)));
    const outer = Array.from({ length: Math.ceil(n / 2) }, (_, i) => `arm*_${n - Math.ceil(n / 2) + 1 + i}.*`);
    S.push({ bones: outer, stiffness: 0.5, tipStiffness: 0.3, damping: 0.2, gravity: 0.2 });
  }
  if (has(/^fin_/)) S.push({ bones: ['fin_*'], stiffness: 0.65, damping: 0.25 });
  if (has(/^tailfin$/)) S.push({ bones: ['tailfin'], stiffness: 0.6, damping: 0.25 });
  if (has(/^wing_3\./)) S.push({ bones: ['wing_3.*'], stiffness: 0.75, damping: 0.3 });
  if (has(/^wing\d\./)) S.push({ bones: ['wing*.*'], stiffness: 0.85, damping: 0.3 });
  return S;
}
