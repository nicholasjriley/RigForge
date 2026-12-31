// add_person {soft}: soft movement (hair, belly, chest, seat, limbs, clothes, tails and ears that lag and settle). OFF unless the
// op asks: without it nothing in this file runs, and the person has the same bones, weights, clips and bytes as before.
// On, the finished person gets a few bones more (role 'soft', names soft_*), each a spring bone (core/springs.js) that carries a
// share of the weight its neighbours had. The mesh does not change. Every layer takes its share by the same rule, from where a
// point is, so a shirt moves with what is under it. amount: how much of the spring's swing is shown, so strength is a plain scale.
import { add, sub, scale, norm, dot } from '../math.js';
import { BOTTOMS, OVERS } from './wear.js';

export const SOFT_BODY = ['chest', 'belly', 'seat', 'limbs'], SOFT_REGIONS = ['hair', ...SOFT_BODY, 'clothes', 'parts'];
const NORMAL = 0.5; // (soft: true)
// stiffness: 0.5 x 12^s Hz. The body's own weight moves at 3 to 5 Hz and dies in two or three swings
const SPRING = {
  chest: { stiffness: 0.88, damping: 0.36, limit: 16 }, belly: { stiffness: 0.82, damping: 0.4, limit: 12 }, seat: { stiffness: 0.9, damping: 0.42, limit: 10 }, limbs: { stiffness: 0.94, damping: 0.45, limit: 9 },
  hair: { stiffness: 0.68, damping: 0.34, limit: 20 }, clothes: { stiffness: 0.84, damping: 0.45, limit: 8 },
  tail: { stiffness: 0.6, damping: 0.28, limit: 28 }, trunk: { stiffness: 0.62, damping: 0.32, limit: 22 }, ear: { stiffness: 0.78, damping: 0.3, limit: 20 }, antenna: { stiffness: 0.68, damping: 0.22, limit: 24 },
};
const PART = { tail: 'tail', snake: 'tail', tentacle: 'trunk', trunk: 'trunk', ear: 'ear', antenna: 'antenna', hair: 'hair', ribbon: 'clothes', cloth: 'clothes' };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, r5 = (x) => Math.round(x * 1e5) / 1e5, rv = (v) => v.map(r5);

// the op's `soft` -> null (off) or { chest: 0..1, ..., live? }
export function softOptions(p, bad) {
  const v = p.soft; if (v == null || v === false || v === 0) return null;
  const kid = p.age < 18, why = (k) => `soft movement of the body (${k}) is for grown-ups: age must be 18 or more (got ${p.age}). For children and teenagers use soft: {hair: 0.5, clothes: 0.5}, or leave soft out`;
  if (v !== true && typeof v !== 'number' && (typeof v !== 'object' || Array.isArray(v))) bad(`soft is false (the default), true, a strength 0..1, or strengths by region like {hair: 0.6, belly: 0.4} (${SOFT_REGIONS.join(', ')}, all, live)`);
  const at = (k, x) => { if (x === true) return NORMAL; if (x === false) return 0; if (!(typeof x === 'number' && x >= 0 && x <= 1)) bad(`soft${k ? '.' + k : ''} must be 0..1 (got ${JSON.stringify(x)}); 0.5 is natural, 1 is as lively as it goes`); return x; };
  if (typeof v !== 'object' && kid) bad(why('chest, belly, seat, limbs'));
  const q = typeof v === 'object' ? v : { all: v }, all = q.all != null ? at('all', q.all) : 0, out = {};
  for (const k of Object.keys(q)) if (!SOFT_REGIONS.includes(k) && k !== 'all' && k !== 'live') bad(`soft has no region '${k}'. Regions: ${SOFT_REGIONS.join(', ')}; all = every one; live: true = springs for web/soft.js instead of baked clips`);
  for (const k of SOFT_REGIONS) { const x = q[k] != null ? at(k, q[k]) : all; if (!x) continue; if (kid && SOFT_BODY.includes(k)) bad(why(q[k] != null ? k : 'all')); out[k] = x; }
  if (!Object.keys(out).length) return null;
  if (SOFT_BODY.some((k) => out[k]) && (p.bottom === 'none' || (p.top === 'none' && p.sex === 'female'))) bad("soft movement of the body needs a dressed person: give them a top and a bottom (or a dress), or keep to soft: {hair, clothes, parts}");
  if (q.live) out.live = true;
  return out;
}

// -> the bones to add. body: makeBody's; r: the resolved person; R: the finished person (its hair and clothes)
export function softBones(soft, body, r, R, h) {
  const out = [], P = body.P, T = body.T, [v0, v1] = body.D.meshes.body.v, by = new Map(body.bones.map((b) => [b.name, b])), J = (n) => by.get(n).head, wt = Math.max(0, r.weight || 0), mu = Math.max(0, r.muscle || 0);
  const far = (ok, f) => { let best = null, b = -Infinity; for (let i = v0; i < v1; i++) { const t = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]]; if (!ok(t)) continue; const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], q = f(p); if (q > b) { b = q; best = p; } } return best; };
  const put = (name, parent, head, tail, kind, amount, more = {}) => { if (amount > 0.02) out.push({ name: `soft_${name}`, parent, head: rv(head), tail: rv(tail), role: 'soft', region: kind, [soft.live ? 'live' : 'spring']: { ...SPRING[kind], gravity: 0, ...more, amount: r5(Math.min(1, amount)) } }); };
  const sides = (f) => { f('L', 1); f('R', -1); };
  if (soft.chest) sides((s, m) => { // (how far it stands out decides how much there is to move: muscle is firmer than the rest)
    const a = far((t) => t[0] * m > 0.35 && t[0] * m < 1.45 && t[1] > 3.1 && t[1] < 4.7 && t[2] > 0, (p) => p[2]), mid = far((t) => Math.abs(t[0]) < 0.12 && t[1] > 3.7 && t[1] < 4.5 && t[2] > 0, (p) => p[2]), full = clamp((a[2] - mid[2]) / h / 0.028);
    put(`chest.${s}`, 'chest', [a[0] * 0.8, a[1] + 0.012 * h, a[2] - 0.075 * h], a, 'chest', soft.chest * (r.sex === 'female' ? 0.35 + 0.65 * full : 0.16 + 0.3 * wt), r.sex === 'female' ? {} : { stiffness: 0.94 }); });
  if (soft.belly) { const a = far((t) => Math.abs(t[0]) < 0.3 && t[1] > 0.7 && t[1] < 2.7 && t[2] > 0, (p) => p[2]); put('belly', 'spine', [0, a[1] + 0.01 * h, a[2] - 0.1 * h], [0, a[1], a[2]], 'belly', soft.belly * clamp(0.14 + 1.05 * wt - 0.25 * mu, 0.06, 1), { stiffness: r5(0.88 - 0.12 * wt) }); }
  if (soft.seat) sides((s, m) => { const a = far((t) => t[0] * m > 0.3 && t[0] * m < 1.5 && t[1] > -1.1 && t[1] < 1 && t[2] < 0, (p) => -p[2]); put(`seat.${s}`, 'hips', [a[0], a[1] + 0.01 * h, a[2] + 0.08 * h], a, 'seat', soft.seat * clamp(0.4 + 0.45 * wt - 0.15 * mu, 0.2, 0.9)); });
  if (soft.limbs) sides((s, m) => { for (const [n, part, t, k] of [['thigh', 'upperLeg', 0.38, 0.6], ['arm', 'upperArm', 0.45, 0.5]]) { const b = by.get(`${part}.${s}`), c = add(b.head, scale(sub(b.tail, b.head), t)), d = norm(n === 'thigh' ? [-0.55 * m, 0, -1] : [0, -1, -0.4]); put(`${n}.${s}`, `${part}.${s}`, c, add(c, scale(d, (n === 'thigh' ? 0.052 : 0.032) * h)), 'limbs', soft.limbs * clamp(k * (0.45 + 0.9 * wt + 0.15 * mu), 0, 0.9)); } });
  const part = (re) => R.parts.filter((p) => re.test(p.name)), points = (l, f) => { const o = []; for (const p of l) for (let i = 0; i < p.positions.length; i += 3) { const q = [p.positions[i], p.positions[i + 1], p.positions[i + 2]]; if (f(q)) o.push(q); } return o; };
  if (soft.hair) { // locks that hang: a chain behind, one at each side
    const H = J('head'), y0 = H[1] + 0.3 * (by.get('head').tail[1] - H[1]), all = points(part(/^hair$/), (q) => q[1] < y0);
    for (const [k, lo, hi] of [['', 2.25, 9], ['L', 0.7, 2.25], ['R', 0.7, 2.25]]) {
      const mine = all.filter((q) => { const a = Math.atan2(q[0], q[2] - H[2]); return Math.abs(a) >= lo && Math.abs(a) < hi && (!k || (a > 0) === (k === 'L')); }); if (mine.length < 8) continue;
      const y1 = mine.reduce((a, q) => Math.min(a, q[1]), 9), L = y0 - y1; if (L < 0.045 * h) continue; const n = L > 0.17 * h ? 3 : 2, node = []; for (let i = 0; i <= n; i++) { const y = y0 - (L * i) / n, near = mine.filter((q) => Math.abs(q[1] - y) < (L / n) * 0.4), c = [0, y, 0]; for (const q of near.length ? near : mine) { c[0] += q[0] / (near.length || mine.length); c[2] += q[2] / (near.length || mine.length); } node.push(k ? c : [0, c[1], c[2]]); }
      for (let i = 0; i < n; i++) put(`hair${k}_${i + 1}`, i ? `soft_hair${k}_${i}` : 'head', node[i], node[i + 1], 'hair', soft.hair, { stiffness: r5(SPRING.hair.stiffness - 0.06 * i), limit: k ? 12 : 20 });
    }
  }
  const hang = [r.dress && 'dress', r.bottom && BOTTOMS[r.bottom.kind]?.flare != null && 'bottom', r.over && OVERS[r.over.kind]?.tail != null && 'over'].filter(Boolean);
  if (soft.clothes && hang.length) { // a skirt or coat below the hips, by the leg that carries it
    const hip = J('upperLeg.L')[1], knee = J('lowerLeg.L')[1], c = points(part(new RegExp(`^(${hang.join('|')})$`)), (q) => q[1] < hip - 0.02 * h && loose(q, by, h) > 0.35);
    if (c.length > 20) { const y1 = c.reduce((a, q) => Math.min(a, q[1]), 9), long = y1 < knee - 0.03 * h, y0 = long ? knee + 0.05 * h : hip - 0.05 * h; if (y0 - y1 > 0.05 * h) sides((s) => { const b = by.get(`${long ? 'lowerLeg' : 'upperLeg'}.${s}`), at = (y) => add(b.head, scale(sub(b.tail, b.head), (b.head[1] - y) / (b.head[1] - b.tail[1]))); put(`hem.${s}`, b.name, at(y0), at(y1), 'clothes', soft.clothes); }); out.forEach((b) => { if (b.region === 'clothes') b.cloth = hang; }); }
  }
  return out;
}
// 0 .. 1: how far a point of cloth stands off the nearer leg
function loose(q, by, h) {
  let d = 9; for (const n of ['upperLeg.L', 'upperLeg.R', 'lowerLeg.L', 'lowerLeg.R']) { const b = by.get(n), u = sub(b.tail, b.head), t = clamp(dot(sub(q, b.head), u) / dot(u, u)), c = add(b.head, scale(u, t)); d = Math.min(d, Math.hypot(q[0] - c[0], q[2] - c[2])); }
  return sm(0.045 * h, 0.085 * h, d);
}
// tails, ears, trunks and feelers of a species have bones already: they only need the spring
export function softParts(soft, bones) {
  if (!soft.parts) return; for (const b of bones) { const k = b.name.startsWith('sp_') && PART[b.role]; if (!k) continue; const last = +(/(\d+)(?:\.[LR])?$/.exec(b.name)?.[1] || 1); b[soft.live ? 'live' : 'spring'] = { ...SPRING[k], stiffness: r5(Math.max(0.35, SPRING[k].stiffness - 0.04 * (last - 1))), gravity: 0, amount: soft.parts }; }
}

// hand the soft bones their share: dense = n x B weights of one part, changed in place
const FROM = { chest: /^(chest|spine|shoulder\.)/, belly: /^(spine|hips|chest)$/, seat: /^(hips|upperLeg\.)/, limbs: /./, clothes: /^(upperLeg|lowerLeg|foot|toes|hips|spine)/, hair: /./ };
export function softWeights(dense, positions, name, bones) {
  const B = bones.length, n = positions.length / 3, by = new Map(bones.map((b) => [b.name, b])), S = bones.map((b, i) => ({ b, i })).filter((x) => x.b.role === 'soft'); if (!S.length) return;
  const h = by.get('head').tail[1], kinds = S.map(({ b, i }) => ({ b, i, k: b.region, from: bones.map((c) => c.role !== 'soft' && FROM[b.region].test(c.name) && (b.region !== 'limbs' || c.name === b.parent) && (b.region !== 'clothes' || !/\.[LR]$/.test(c.name) || c.name.at(-1) === b.name.at(-1)) && !c.name.startsWith('sp_')), d: norm(sub(b.tail, b.head)), L: Math.hypot(...sub(b.tail, b.head)) }));
  const hair = name === 'hair', chains = {}; for (const q of kinds) if (q.k === 'hair') (chains[q.b.name.replace(/_\d+$/, '')] ||= []).push(q);
  const Hd = by.get('head').head;
  for (let v = 0; v < n; v++) {
    const p = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]], share = (q, f) => { if (f <= 0.004) return; let got = 0; for (let b = 0; b < B; b++) if (q.from[b]) { const w = dense[v * B + b]; if (w > 0) { dense[v * B + b] = w * (1 - f); got += w * f; } } dense[v * B + q.i] += got; };
    if (hair) {
      const a = Math.atan2(p[0], p[2] - Hd[2]), A = Math.abs(a), part = { soft_hair: sm(2.0, 2.5, A), soft_hairL: a > 0 ? sm(0.6, 0.9, A) * (1 - sm(2.0, 2.5, A)) : 0, soft_hairR: a < 0 ? sm(0.6, 0.9, A) * (1 - sm(2.0, 2.5, A)) : 0 }, add2 = []; let sum = 0; for (let b = 0; b < B; b++) sum += dense[v * B + b];
      for (const [c, l] of Object.entries(chains)) { const y0 = l[0].b.head[1], y1 = l.at(-1).b.tail[1], t = ((y0 - p[1]) / (y0 - y1)) * l.length, g = part[c] * sm(0, 0.8, t); if (g < 0.004) continue; const u = clamp(t - 0.5, 0, l.length - 1), i = Math.min(l.length - 1, Math.floor(u)), f = u - i; add2.push([l[i].i, g * (1 - f)]); if (f > 0 && l[i + 1]) add2.push([l[i + 1].i, g * f]); }
      const g = add2.reduce((x, y) => x + y[1], 0); if (g > 0) { for (let b = 0; b < B; b++) dense[v * B + b] *= 1 - g; for (const [i, w] of add2) dense[v * B + i] += w * sum; } continue;
    }
    for (const q of kinds) {
      const { b, k, d, L } = q; if (k === 'hair') continue; const u = sub(p, b.head);
      if (k === 'limbs') { const o = by.get(b.parent), ax = sub(o.tail, o.head), t = dot(sub(p, o.head), ax) / dot(ax, ax), c = add(o.head, scale(ax, t)), r = sub(p, c), l = Math.hypot(...r) || 1; share(q, 0.8 * sm(0.02, 0.35, t) * (1 - sm(0.55, 0.92, t)) * sm(-0.35, 0.8, dot(r, d) / l)); continue; }
      if (k === 'clothes') { if (!b.cloth.includes(name)) continue; const y0 = b.head[1], y1 = b.tail[1]; share(q, 0.75 * sm(0, 1, (y0 - p[1]) / (y0 - y1)) * loose(p, by, h)); continue; }
      // a mound: full at its tip, nothing at its rim, and as much on cloth lying over it as on the skin beneath
      const along = dot(u, d), side = sub(u, scale(d, along)), R = { chest: [0.066, 0.068], belly: [0.115, 0.085], seat: [0.072, 0.075] }[k], e = Math.hypot(Math.hypot(side[0], k === 'belly' ? 0 : side[2]) / (R[0] * h), side[1] / (R[1] * h)); share(q, 0.92 * (1 - sm(0.12, 1, e)) * sm(0.15 * L, 0.75 * L, along));
    }
  }
}

// what a live runtime needs (web/soft.js), for the GLB's scene extras; null when the person has no soft movement
export function softLook(state) {
  if (!state.person?.soft) return null; const live = !!state.person.soft.live, bones = state.bones.filter((b) => b.live || (b.spring && (b.role === 'soft' || (state.person.soft.parts && b.name.startsWith('sp_')))));
  return bones.length ? { live, bones: bones.map((b) => { const s = b.live || b.spring; return { name: b.name, tip: rv(sub(b.tail, b.head)), stiffness: s.stiffness, damping: s.damping, limit: s.limit, amount: s.amount }; }) } : null;
}
