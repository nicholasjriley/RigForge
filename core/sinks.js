// Clips that push the model under the floor (check code 'clip-sinks'). The test existed only for a doc with a contract
// {ground} or a mech_audit, and nothing said so: a chair whose legs went 0.9 m under in its faint scored 100. Here every
// clip of a model that stands on the ground at rest is measured, at no cost to the score, and the fix is an op: the same
// clip with the whole body lifted by just what each moment needs (tried out before it is offered).
// Left alone: a doc with a contract (its ground line says it), mech_audit ground (the rigid parts are tested there; false
// = nothing is), a model that does not stand on y = 0 (a fish, a lamp), effect parts, parts hidden at rest, falling debris.
import { measurer } from './contract.js';
import { r4 } from './math.js';

const SAMPLES = 24, KNOTS = 12, SHOWN = 4;

// -> [{ clip, t, depth, part, bones, fix, left }], deepest first. replayClip(op) -> the clip that op would make
export function sinkingClips(state, built, { layered = null } = {}) {
  if (state.contract || state.audit?.ground?.off || !state.clips.length || !built.parts.length) return [];
  const fx = new Set(built.bones.filter((b) => b.fx || b.hideAtRest).map((b) => b.name)), audited = !!state.audit;
  const parts = built.parts.filter((p) => !(p.rigid && fx.has(p.rigid)));
  if (!parts.length) return [];
  let lo = Infinity, hi = -Infinity;
  for (const p of parts) for (let i = 1; i < p.positions.length; i += 3) { lo = Math.min(lo, p.positions[i]); hi = Math.max(hi, p.positions[i]); }
  const tall = Math.max(hi - lo, 1e-6);
  if (lo < -0.03 * tall - 0.005 || lo > 0.03 * tall + 0.05) return []; // (it does not stand on the ground)
  const floor = Math.min(0, lo), tol = Math.max(0.01, 0.02 * tall), rules = state.audit?.ground?.clips || {};
  const M = measurer(state, { ...built, parts: audited ? parts.filter((p) => !p.rigid || p.rigid === 'segmented') : parts });
  if (!M.parts.length) return [];
  const low = (W) => { let y = Infinity, at = -1; M.boxes(W).forEach((b, i) => { if (b.lo[1] < y && b.hi[0] - b.lo[0] + b.hi[1] - b.lo[1] > 1e-4) { y = b.lo[1]; at = i; } }); return { y, at }; };
  // the depth at a set of frames, then at every frame round the deepest one
  const scan = (F) => {
    const n = F.times.length, step = Math.max(1, Math.ceil(n / SAMPLES)), seen = new Map(), at = (i) => { if (!seen.has(i)) seen.set(i, low(F.worlds[i])); return seen.get(i); };
    let w = 0; for (let i = 0; i < n; i += step) if (at(i).y < at(w).y) w = i;
    if (at(n - 1).y < at(w).y) w = n - 1;
    for (let i = Math.max(0, w - step + 1), e = Math.min(n - 1, w + step - 1); i <= e; i++) if (at(i).y < at(w).y) w = i;
    return { at, w, y: at(w).y, n };
  };
  const out = [];
  for (const c of state.clips) {
    if (c.destruction || rules[c.name] === false) continue;
    const F = M.frames(c), s = scan(F), depth = floor - s.y;
    if (!(depth > tol)) continue;
    const part = M.parts[s.at(s.w).at], row = { clip: c.name, t: r4(F.times[s.w]), depth, part: part?.name, tall };
    // the lift: at each knot, as much as the frames on both sides of it need
    if (layered) try {
      const T = F.times, D = T[T.length - 1], need = T.map((_, i) => Math.max(0, floor - s.at(i).y)), seg = D / KNOTS;
      const v = Array.from({ length: KNOTS + 1 }, (_, k) => Math.max(0, ...T.map((t, i) => (Math.abs(t - k * seg) <= seg + 1e-6 ? need[i] : 0))));
      if (c.loop !== false) v[0] = v[KNOTS] = Math.max(v[0], v[KNOTS]);
      const up = v.map((x) => Math.ceil(x * 1000) / 1000), keys = up.map((y, k) => [k === KNOTS ? r4(D) : r4(k * seg), [0, y, 0]]).filter((q, k) => k === 0 || k === KNOTS || !(up[k] === up[k - 1] && up[k] === up[k + 1]));
      const fix = { op: 'add_clip', name: c.name, onto: c.name, keepLoop: true, root: keys }, after = floor - scan(M.frames(layered(fix))).y;
      if (after < depth * 0.25 || after < tol * 0.5) { row.fix = fix; row.left = Math.max(0, after); }
    } catch { /* a clip that cannot be layered: no ready fix */ }
    out.push(row);
  }
  return out.sort((a, b) => b.depth - a.depth);
}

const len = (m) => (m < 0.1 ? `${+(m * 100).toFixed(1)} cm` : `${+m.toFixed(2)} m`);
export function sinkProblems(state, built, P, opts) {
  const list = sinkingClips(state, built, opts);
  list.slice(0, SHOWN).forEach((s, i) => {
    const more = i === SHOWN - 1 && list.length > SHOWN ? ` Also ${list.slice(SHOWN).map((x) => `'${x.clip}' ${len(x.depth)}`).join(', ')}.` : '';
    P(s.depth > 0.05 * s.tall ? 'warn' : 'info', 'clip-sinks', `Clip '${s.clip}' takes '${s.part}' ${len(s.depth)} under the ground at t=${s.t}s (the model is ${len(s.tall)} tall and stands on the ground at rest).${more} ${s.fix ? `The fix lifts the whole body by what each moment needs (tried: ${s.left > 0.002 ? `${len(s.left)} left` : 'none left'}); better still, change the pose so that part stays up.` : 'Raise the body there (add_clip root, or moves of the bone that drops), or change the pose.'} If it is meant to go under (it dives, digs, sinks): contract {ground: {bind: false, clips: {'${s.clip}': false}}}.`, s.fix, { cost: 0 });
  });
  return list;
}
