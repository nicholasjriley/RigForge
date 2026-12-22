// Soft chains: a neck, tail, trunk or tentacle fleshed one capsule per bone (template starter bodies, species birds,
// flesh_bone). Smooth-unioned pieces swell where they overlap and corner at every bend: a string of balls.
// settings.smoothChains meshes each such chain as ONE loft curved through the joints. The doc keeps its per-bone shapes
// (same ids: edit_shape, remove_shape and paint work as before); only the mesh changes. New starter bodies and species
// birds have it on (new_skeleton smooth:true, written by the tools); a doc saved before has neither and builds as it did.
import { add, sub, dot, norm, dist, r4 } from './math.js';
import { prepShape } from './sdf.js';

const SOFT = /^(neck|tail|spine|tentacle|trunk)(?![a-z])/i; // tail_3, tentacle1_2.L; not tailfin
const LOOK = ['color', 'material', 'metal', 'rough', 'emissive', 'glow', 'opacity', 'group']; // pieces that differ stay apart

// shapes: resolved (from / to are points). byName: bones. -> [[{bone, s}, ...], ...], each chain from its root outward.
export function softChains(shapes, byName, min = 2) {
  const seg = new Map(), done = new Set(); // bone -> its own flesh piece; bones a curved loft already covers
  for (const s of shapes) if (s.via?.length) for (const n of s.bones || []) done.add(n);
  for (const s of shapes) {
    if ((s.mode || 'add') !== 'add' || s.rigid || !s.bone || done.has(s.bone) || (s.group || 'body') === 'eyes') continue;
    if (s.kind !== 'capsule' && s.kind !== 'cone') continue; // (a loft per bone may be a flat fin or feather)
    const b = byName.get(s.bone);
    if (!b || b.fx || seg.has(b.name) || !(SOFT.test(b.name) || SOFT.test(b.role || ''))) continue;
    // it must run ALONG its bone: a tail spike or a neck frill on the same bone is not a segment of it
    const bd = sub(b.tail, b.head), sd = sub(s.to, s.from), L = Math.hypot(...bd), l = Math.hypot(...sd);
    if (dist(s.from, b.head) <= 0.4 * L && l >= 0.5 * L && dot(bd, sd) >= 0.8 * L * l) seg.set(b.name, s);
  }
  const same = (a, b) => LOOK.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
  const next = (name) => [...seg.keys()].find((n) => byName.get(n).parent === name && same(seg.get(name), seg.get(n)));
  const out = [];
  for (const first of seg.keys()) {
    const parent = byName.get(first).parent;
    if (seg.has(parent) && next(parent) === first) continue; // not the start of its chain
    const chain = [first];
    for (let n = next(first); n; n = next(n)) chain.push(n);
    if (chain.length >= min) out.push(chain.map((n) => ({ bone: byName.get(n), s: seg.get(n) })));
  }
  return out;
}

const radius = (s, end) => (s.kind === 'cone' ? (end ? s.tipRadius ?? 0.15 * s.radius : s.radius) : [s.radius].flat()[end] ?? [s.radius].flat()[0]);

// one curved loft with the chain's radius at every joint; it keeps the first piece's id, look and blend
function chainLoft(chain) {
  const s0 = chain[0].s, last = chain.at(-1).s;
  const core = [s0.from, ...chain.slice(1).map((c) => c.bone.head), last.to];
  const R = [...chain.map((c) => radius(c.s, 0)), radius(last, 1)];
  // a capsule has rounded ends: run the loft a little past both, narrowing
  const past = (a, b, r) => { const d = norm(sub(a, b)); return add(a, [d[0] * r * 0.6, d[1] * r * 0.6, d[2] * r * 0.6]); };
  const pts = [past(core[0], core[1], R[0]), ...core, past(core.at(-1), core.at(-2), R.at(-1))];
  const rs = [R[0] * 0.75, ...R, R.at(-1) * 0.6];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const sections = pts.map((_, i) => [r4(cum[i] / cum.at(-1)), r4(rs[i]), r4(rs[i])]).filter(([t], i, a) => i === 0 || t > a[i - 1][0]);
  const keep = Object.fromEntries([...LOOK, 'id', 'blend', 'rgb', 'mode'].filter((k) => s0[k] !== undefined).map((k) => [k, s0[k]]));
  return prepShape({ ...keep, kind: 'loft', from: pts[0], via: pts.slice(1, -1), to: pts.at(-1), sections, rounding: r4(R.at(-1) * 0.5), bones: chain.map((c) => c.bone.name), smoothed: true });
}

// shapes: one group's resolved shapes, in order -> the same list with each soft chain replaced by one loft
export function mergeChains(shapes, byName) {
  let out = shapes;
  for (const chain of softChains(shapes, byName)) {
    const pieces = new Set(chain.map((c) => c.s)), at = out.flatMap((s, i) => (pieces.has(s) ? [i] : []));
    const lo = at[0], hi = at.at(-1);
    // a cut between the pieces (subtract, intersect, shell) depends on the order: leave that chain as it is
    if (out.slice(lo, hi).some((s) => (s.mode || 'add') !== 'add' && s.mode !== 'paint')) continue;
    const loft = chainLoft(chain);
    out = out.flatMap((s, i) => (i === lo ? [loft] : pieces.has(s) ? [] : [s]));
  }
  return out;
}
