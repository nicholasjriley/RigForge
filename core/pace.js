// How fast the ground goes by under a walk, a run or a trot: the speed a game must move the model at, or its feet skate.
// It was only told for a doc with a contract that named the clips, the contacts and the bones. Here it is measured from the
// mesh: the soles that stand on the floor at rest, followed through the clip, and their speed while they are down.
import { measurer } from './contract.js';
import { quatRotate } from './math.js';

export const GAIT = /^(walk|run|trot|jog|gallop|canter|stroll|march|sneak|crawl|scuttle|waddle|sprint|charge|hobble|limp|strut|prowl)(?![a-z])/i;
const PICKS = 14;

// -> { walk: { metresPerSecond, from, to, sideways? }, ... } ; {} without feet on the ground
export function paces(state, built, k = 1) {
  const clips = state.clips.filter((c) => (GAIT.test(c.name) || GAIT.test(c.procedural || '')) && !c.destruction), out = {};
  if (!clips.length || !built.bones.length) return out;
  const M = measurer(state, built), idx = new Map(built.bones.map((b, i) => [b.name, i])), skip = new Set(built.bones.filter((b) => b.fx || b.hideAtRest || b.copyOf).map((b) => b.name));
  let lo = Infinity, hi = -Infinity;
  for (const b of M.bind) { lo = Math.min(lo, b.lo[1]); hi = Math.max(hi, b.hi[1]); }
  const tall = hi - lo, feet = new Map();
  for (const p of built.parts) for (let i = 0; i < p.positions.length / 3; i++) {
    if (p.positions[i * 3 + 1] > lo + 0.05 * tall) continue;
    let own = p.rigid && idx.has(p.rigid) ? p.rigid : null, w = null;
    if (!own && p.weights) { let b = 0; for (let j = 1; j < 4; j++) if (p.weights[i * 4 + j] > p.weights[i * 4 + b]) b = j; own = built.bones[p.joints[i * 4 + b]]?.name; w = [0, 1, 2, 3].map((j) => [built.bones[p.joints[i * 4 + j]]?.name, p.weights[i * 4 + j]]).filter((x) => x[1] > 0); }
    if (!own || skip.has(own)) continue;
    if (!feet.has(own)) feet.set(own, []);
    feet.get(own).push({ p: [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]], w: w || [[own, 1]] });
  }
  for (const [n, v] of feet) feet.set(n, v.sort((a, b) => a.p[1] - b.p[1]).slice(0, PICKS));
  // (what hangs low but is no foot, a belly or a tail tip, is ruled out per clip: it never lifts)
  if (!feet.size) return out;
  const pos = (W, v) => { const q = [0, 0, 0]; for (const [n, w] of v.w) { const J = W.get(n), h = M.byBone.get(n).head, d = [0, 1, 2].map((c) => (v.p[c] - h[c]) * (J.s ? J.s[c] : 1)), r = quatRotate(J.q, d); for (let c = 0; c < 3; c++) q[c] += w * (r[c] + J.p[c]); } return q; };
  for (const c of clips) {
    if (c.gait?.travel || c.root?.some?.((r) => Math.hypot(r[1]?.[0] || 0, r[1]?.[2] || 0) > 0.3 * tall)) { out[c.name] = { travels: true }; continue; }
    const F = M.frames(c), T = F.times, vs = [];
    for (const V of feet.values()) {
      const at = F.worlds.map((W) => V.map((v) => pos(W, v))), y = at.map((L) => Math.min(...L.map((q) => q[1]))), low = Math.min(...y), lift = Math.max(...y) - low;
      if (lift < 0.01 * tall || low > lo + 0.08 * tall) continue;
      const down = low + Math.min(0.12 * lift, 0.01 * tall);
      for (let i = 1; i < T.length; i++) {
        if (y[i] > down || y[i - 1] > down) continue;
        // the points of the sole that touch
        const on = V.map((_, j) => j).filter((j) => at[i][j][1] < y[i] + 0.006 * tall && at[i - 1][j][1] < y[i - 1] + 0.006 * tall), dt = T[i] - T[i - 1]; if (!on.length || dt <= 0) continue;
        vs.push([0, 2].map((a) => -on.reduce((s, j) => s + at[i][j][a] - at[i - 1][j][a], 0) / on.length / dt));
      }
    }
    if (vs.length < 4) continue;
    const mid = (a, f) => { const L = vs.map((v) => v[a]).sort((x, y) => x - y); return L[Math.floor((L.length - 1) * f)]; }, z = mid(1, 0.5) * k, x = mid(0, 0.5) * k, r = (v) => +v.toFixed(3);
    if (Math.hypot(x, z) < 0.01 * tall * k) continue;
    // (feet that go every way while they are down have no one speed: say so instead of a number that does not fit)
    if (mid(1, 0.8) - mid(1, 0.2) > 0.8 * Math.max(Math.abs(mid(1, 0.5)), Math.abs(mid(0, 0.5)))) { out[c.name] = { slides: true, from: r(mid(1, 0.2) * k), to: r(mid(1, 0.8) * k) }; continue; }
    out[c.name] = { metresPerSecond: r(z), from: r(mid(1, 0.2) * k), to: r(mid(1, 0.8) * k), ...(Math.abs(x) > 0.15 * Math.abs(z) ? { sideways: r(x) } : {}) };
  }
  return out;
}
export function paceNote(P) {
  const L = Object.entries(P).filter(([, v]) => !v.slides), bad = Object.entries(P).filter(([, v]) => v.slides).map(([n]) => n), warn = bad.length ? `${bad.join(', ')}: the feet slide on the floor by themselves, so no speed fits (gait_clip plants them)` : '';
  if (!L.length) return warn || null;
  return (warn ? `${warn}. ` : '') + `move the model this many metres a second while the clip plays and its feet do not skate: ${L.map(([n, v]) => (v.travels ? `${n} moves the model itself` : `${n} ${v.metresPerSecond}${v.sideways ? ` (and ${v.sideways} to its left)` : ''}`)).join(', ')}`;
}
