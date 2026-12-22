// Hidden movers (check code 'hidden-mover'): a rigid part that a clip moves, but that stays >= 95% inside geometry that
// holds still in that clip through every sampled frame: a fan spinning inside the floor it was meant to sit on, a
// wheel turning inside its own fender. The clip plays and nobody sees it, and the clash test is silent (a part that
// moves inside a still one about its own axis keeps the overlap it had at rest).
// "Holds still" is measured against the moving part's root bone, so a drive clip that moves the whole vehicle does not
// hide anything. Destruction clips are skipped (their chunks fly into view by design).
// Parts meant to be internal (a crank inside its engine block, a gear in a closed housing) are exempt through
// settings.internalParts: * patterns over part, solid or bone names.
import { partManifold, posedPart, hiddenIn, clipSamples } from './mech-check.js';
import { worldPose, clipSampler } from './anim.js';
import { manifold } from './build.js';
import { quatInv, quatMul, quatRotate, sub, add, dist } from './math.js';

const WM = await manifold();
const BURIED = 0.95;
const globRe = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const boxOf = (P) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let c = 0; c < 3; c++) { if (P[i + c] < lo[c]) lo[c] = P[i + c]; if (P[i + c] > hi[c]) hi[c] = P[i + c]; } return { lo, hi }; };
const meet = (a, b, pad = 0) => a.lo.every((x, i) => x <= b.hi[i] + pad && b.lo[i] <= a.hi[i] + pad);

export function hiddenMovers(state, built, P, opts = {}) {
  const clips = (state.clips || []).filter((c) => !c.destruction);
  if (!clips.length) return null;
  const t0 = Date.now(), bones = built.bones, byName = new Map(bones.map((b) => [b.name, b]));
  const exempt = [state.settings.internalParts || []].flat().filter((x) => typeof x === 'string').map(globRe);
  const rootOf = (b) => { let x = b; for (let k = 0; x.parent && byName.has(x.parent) && k < 999; k++) x = byName.get(x.parent); return x; };
  // every part with its bones (a rigid part rides one; a skinned one is still while all the bones it is weighted to are)
  const parts = [];
  for (const p of built.parts) {
    if (!p.indices?.length || !p.positions?.length) continue;
    let own;
    if (p.rigid && byName.has(p.rigid)) own = [p.rigid];
    else if (p.joints && p.weights) { const s = new Set(); for (let i = 0; i < p.weights.length; i++) if (p.weights[i] > 1e-3) s.add(bones[p.joints[i]]?.name); s.delete(undefined); own = [...s]; }
    if (!own?.length || own.some((n) => byName.get(n).fx || byName.get(n).hideAtRest)) continue;
    const names = [p.name, ...(p.pieces || []).map((x) => x.name)];
    parts.push({ p, own, rigid: p.rigid && byName.has(p.rigid) ? byName.get(p.rigid) : null, box: boxOf(p.positions), names, exempt: exempt.some((re) => names.some((n) => re.test(n)) || (p.rigid && re.test(p.rigid))) });
  }
  // candidates: bones (not a root) whose motion only rigid parts on that bone could show: no skin weighted to it, no
  // geometry on a bone below it, and most corners of each of its parts inside the box of another part (cheap; a part
  // 95% inside other geometry has nearly all of its corners inside their boxes). A hidden pivot boss on a thigh that
  // shows is not a hidden mover: the thigh shows the motion.
  const skinned = new Set(parts.filter((X) => !X.rigid).flatMap((X) => X.own)), rigidBy = new Map();
  for (const X of parts) if (X.rigid) { if (!rigidBy.has(X.rigid.name)) rigidBy.set(X.rigid.name, []); rigidBy.get(X.rigid.name).push(X); }
  const shows = new Set([...skinned, ...rigidBy.keys()]);
  const below = (b) => bones.some((x) => x.parent === b.name && (shows.has(x.name) || below(x)));
  const cornersIn = (A) => {
    const others = parts.filter((B) => B.own[0] !== A.own[0] && meet(A.box, B.box, 1e-3));
    if (!others.length) return false;
    const Pp = A.p.positions, n = Pp.length / 3, step = Math.max(1, Math.floor(n / 400));
    let inn = 0, tot = 0;
    for (let i = 0; i < n; i += step) {
      tot++;
      if (others.some((B) => Pp[i * 3] >= B.box.lo[0] - 1e-3 && Pp[i * 3] <= B.box.hi[0] + 1e-3 && Pp[i * 3 + 1] >= B.box.lo[1] - 1e-3 && Pp[i * 3 + 1] <= B.box.hi[1] + 1e-3 && Pp[i * 3 + 2] >= B.box.lo[2] - 1e-3 && Pp[i * 3 + 2] <= B.box.hi[2] + 1e-3)) inn++;
    }
    return inn >= 0.8 * tot;
  };
  const cands = [...rigidBy].filter(([bn, list]) => {
    const b = byName.get(bn);
    return b.parent && !skinned.has(bn) && !list.some((X) => X.exempt) && !exempt.some((re) => re.test(bn)) && !below(b) && list.every(cornersIn);
  }).map(([bn, list]) => ({ rigid: byName.get(bn), list, names: list.map((X) => X.p.name), box: { lo: [0, 1, 2].map((c) => Math.min(...list.map((X) => X.box.lo[c]))), hi: [0, 1, 2].map((c) => Math.max(...list.map((X) => X.box.hi[c]))) } }));
  if (!cands.length) return { tested: 0, ms: Date.now() - t0 };
  const mf = new Map(), man = (X) => { if (!mf.has(X)) mf.set(X, partManifold(X.p)); return mf.get(X); };
  const found = [], own = [];
  try {
    // clip frames, once per clip
    const frames = clips.map((clip) => {
      const { fn, duration } = clipSampler(clip, bones), N = opts.fast ? Math.max(6, Math.ceil(duration * 10)) : clipSamples(duration);
      return { clip, list: Array.from({ length: N + 1 }, (_, i) => worldPose(bones, fn((duration * i) / N))) };
    });
    // B relative to root R in world map W, against bind (identity turn, heads where they are)
    const rel = (W, R, B) => { const wr = W.get(R.name), wb = W.get(B.name), iq = quatInv(wr.q); return { q: quatMul(iq, wb.q), p: quatRotate(iq, sub(wb.p, wr.p)), s: wb.s }; };
    const still = (W, R, B) => { const r = rel(W, R, B); return !(r.s && r.s.some((v) => Math.abs(v - 1) > 1e-4)) && Math.abs(r.q[3]) > 1 - 1e-7 && dist(r.p, sub(B.head, R.head)) < 1e-5; };
    for (const A of cands) {
      const ma = A.list.map(man).filter(Boolean);
      if (ma.length < A.list.length) continue;
      const mA = ma.length > 1 ? WM.Manifold.union(ma) : ma[0];
      if (ma.length > 1) own.push(mA);
      const vA = mA.volume(), R = rootOf(A.rigid);
      if (!(vA > 1e-9)) continue;
      // at rest first: inside everything else (the still set of any clip is a subset of it)
      const near = parts.filter((B) => B.own[0] !== A.rigid.name && meet(A.box, B.box, 1e-3));
      const fracIn = (m, list, v) => {
        let u = null;
        const ms = list.map(man).filter(Boolean);
        if (!ms.length) return 0;
        try {
          const U = ms.length > 1 ? (u = WM.Manifold.union(ms)) : ms[0], I = m.intersect(U), x = I.volume();
          I.delete();
          return x / v;
        } finally { u?.delete(); }
      };
      if (fracIn(mA, near, vA) < BURIED) continue;
      const hidIn = [];
      for (const { clip, list } of frames) {
        if (list.every((W) => still(W, R, A.rigid))) continue; // this clip does not move it
        const stay = near.filter((B) => B.own.every((n) => list.every((W) => still(W, R, byName.get(n)))));
        if (!stay.length) continue;
        const ms = stay.map(man).filter(Boolean);
        if (!ms.length) continue;
        const U = ms.length > 1 ? WM.Manifold.union(ms) : ms[0];
        let worst = 1, all = true;
        try {
          for (const W of list) {
            if (hiddenIn(W.get(A.rigid.name))) continue; // scaled away: not on show anyway
            const r = rel(W, R, A.rigid), w = { q: r.q, p: add(R.head, r.p), ...(r.s ? { s: r.s } : {}) };
            const m = posedPart({ m: mA, bone: A.rigid }, w), I = m.intersect(U), f = I.volume() / Math.max(1e-12, m.volume());
            m.delete(); I.delete();
            worst = Math.min(worst, f);
            if (f < BURIED) { all = false; break; }
          }
        } finally { if (ms.length > 1) U.delete(); }
        if (all) hidIn.push({ clip: clip.name, pct: Math.round(worst * 100), by: stay.slice(0, 3).map((B) => B.p.name) });
      }
      if (hidIn.length) found.push({ part: A.names.join(', '), bone: A.rigid.name, clips: hidIn });
    }
  } finally { for (const m of mf.values()) m?.delete(); for (const m of own) m.delete(); }
  const ms = Date.now() - t0;
  if (!found.length) return { tested: cands.length, ms };
  const f0 = found[0], txt = (f) => `'${f.part}' (bone '${f.bone}') in clip${f.clips.length > 1 ? 's' : ''} ${f.clips.map((c) => `'${c.clip}'`).join(', ')}, at least ${f.clips[0].pct}% inside ${f.clips[0].by.map((n) => `'${n}'`).join(', ')}`;
  // cost 3 (once for the model): a clip that plays where nobody can see it is almost always a part in the wrong place,
  // but some mechanisms are internal by design, so it costs half a warning and names the exemption
  P('warn', 'hidden-mover', `${found.length} moving part${found.length > 1 ? 's stay' : ' stays'} buried: a clip moves ${found.length > 1 ? 'them' : 'it'}, but through every frame ${found.length > 1 ? 'they stay' : 'it stays'} ${Math.round(BURIED * 100)}% or more inside geometry that holds still, so the motion is never seen: ${found.slice(0, 5).map(txt).join('; ')}${found.length > 5 ? ` +${found.length - 5} more` : ''}. Move ${found.length > 1 ? 'them' : 'it'} out where ${found.length > 1 ? 'they show' : 'it shows'} (edit_solid translate, or move_joint the bone with its parts), or cut an opening in what covers ${found.length > 1 ? 'them' : 'it'}. If ${found.length > 1 ? 'they are' : 'it is'} internal by design: settings {internalParts: ['${f0.bone}']} (patterns over part, solid or bone names).`,
    null, { cost: 3, parts: found.slice(0, 20) });
  return { tested: cands.length, found: found.length, ms };
}
