// Moods for a head made with add_creature_head {style:'real'}. add_expressions turns the muscles of the face into blend
// shapes (glTF morph targets), face_clip plays a mood with them: snarl, frown, sneer, grin, fear...
// A muscle is a set of pulls on the finished surface: a curve or a point, which way the skin there goes, how far around it
// follows, and ridges where the skin has to bunch up. No shape is edited, so nothing tears: every vertex is moved by a
// smooth field and its normal is turned with it (that is what makes a crease catch the light). The upper lip slides off
// the gum and the teeth, which stay with the skull. Plates, fins and thorns of the brow are stiff: they ride the skin
// at their root. Lids, jaw and eyes are bones already; face_clip moves them with the muscles.
// core/realhead.js leaves its measuring tools in state.faceTools (not part of a doc). (No import of ops.js: it imports this.)
import { add, sub, scale, dot, cross, norm, lerp, quatAxisAngle, quatFromEuler, quatRotate, closestName } from './math.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5, mix = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const flip = (v) => [-v[0], v[1], v[2]], Y1 = [0, 1, 0], DEG = Math.PI / 180;

export const MUSCLES = {
  brow_down: 'the brows drop and draw together, two creases between them', brow_up: 'the brows rise', brow_worry: 'the inner ends of the brows rise, the outer ends sink',
  'snarl.L': 'the left upper lip lifts off the teeth, the nose wrinkles', 'snarl.R': 'the same on the right', grin: 'the corners of the mouth go back and up, the cheeks swell',
  mouth_down: 'the corners of the mouth sink', lip_low: 'the lower lip drops off its teeth', flare: 'the nostrils open', squint: 'the skin under the eye pushes up',
};
// a mood: muscles 0..1; lid, lidlow: how far shut (below 0: wider open); jaw: degrees; look: [up, to its left] degrees; fan: the
// frill and crest, 1 spread, -1 laid flat; shiver: how much the lifted lip trembles
export const MOODS = {
  snarl: { snarl: 1, brow_down: 0.85, lip_low: 0.6, flare: 0.8, squint: 0.5, lid: 0.12, lidlow: 0.3, jaw: 7, fan: 0.7, shiver: 0.14 },
  fury: { snarl: 1, brow_down: 1, lip_low: 1, grin: 0.35, flare: 1, squint: 0.6, lidlow: 0.25, jaw: 30, fan: 1, shiver: 0.08 },
  frown: { brow_down: 1, mouth_down: 0.8, squint: 0.35, lid: 0.25, lidlow: 0.2, fan: -0.1 },
  glare: { brow_down: 1, squint: 0.6, flare: 0.3, lid: 0.3, lidlow: 0.4, fan: 0.3 },
  sneer: { 'snarl.L': 1, 'snarl.R': 0.12, brow_down: 0.5, squint: 0.3, lid: 0.35, lidlow: 0.2, jaw: 1 },
  disgust: { snarl: 0.65, brow_down: 0.45, mouth_down: 0.5, squint: 0.8, lid: 0.4, lidlow: 0.45, jaw: 3, fan: -0.4 },
  grin: { grin: 1, snarl: 0.3, squint: 0.5, lip_low: 0.35, lidlow: 0.3, jaw: 4 },
  smug: { grin: 0.65, brow_up: 0.35, squint: 0.25, lid: 0.45, lidlow: 0.2 },
  worried: { brow_worry: 1, mouth_down: 0.55, squint: 0.15, fan: -0.5 },
  sad: { brow_worry: 1, mouth_down: 1, lid: 0.42, look: [-10, 0], fan: -0.8 },
  afraid: { brow_worry: 0.8, brow_up: 0.7, grin: 0.35, mouth_down: 0.4, flare: 0.7, lid: -0.35, lidlow: -0.3, jaw: 6, fan: -1, shiver: 0.1 },
  surprised: { brow_up: 1, flare: 0.5, lid: -0.35, lidlow: -0.2, jaw: 15, fan: 0.4 },
  pain: { brow_down: 0.7, brow_worry: 0.6, squint: 1, snarl: 0.55, grin: 0.5, lip_low: 0.4, lid: 0.8, lidlow: 0.8, jaw: 9, fan: -0.7, shiver: 0.12 },
  sleepy: { brow_up: 0.25, mouth_down: 0.2, lid: 0.68, lidlow: 0.15, fan: -0.6 },
};

// ---------------------------------------------------------------- the pull of one muscle at a point
// item: {on: 'skull'|'jaw'|'both', pts, d?: a pull at each point, n?: which way is out at each point, r: reach, flat: the part
// of the reach that goes along fully, keep: only the skin outside the gum (1 upper lip, -1 lower), h: height of a ridge along the
// curve, g: spread away from the point, floor: [[point, up, a, b]]: nothing below a, all of it above b (a brow leaves the skin under the eye alone; the two sides of a face share the middle), away: [point, a, b]: nothing nearer than a to it, all of it past b (a lip leaves the eye alone)}
function near(it, p) {
  let best = null, bd = Infinity; const P = it.pts;
  if (P.length === 1) return { i: 0, t: 0, q: P[0], d: Math.hypot(p[0] - P[0][0], p[1] - P[0][1], p[2] - P[0][2]), s: 0.5 };
  for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z || 1e-12)), q = [a[0] + x * t, a[1] + y * t, a[2] + z * t], d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < bd) { bd = d; best = { i, t, q, d, s: (i + t) / (P.length - 1) }; } }
  return best;
}
const box = (it) => (it._b ||= (() => { const lo = [0, 1, 2].map((k) => Math.min(...it.pts.map((q) => q[k])) - it.r), hi = [0, 1, 2].map((k) => Math.max(...it.pts.map((q) => q[k])) + it.r); return [lo, hi]; })());
const inBox = (it, p, pad = 0) => { const [lo, hi] = box(it); return p[0] > lo[0] - pad && p[1] > lo[1] - pad && p[2] > lo[2] - pad && p[0] < hi[0] + pad && p[1] < hi[1] + pad && p[2] < hi[2] + pad; };
function pull(items, up, L, p, n) {
  const o = [0, 0, 0];
  for (const it of items) {
    if (!inBox(it, p)) continue;
    const c = near(it, p); if (c.d >= it.r) continue; let gone = 1; if (it.away) { const [q, a, b] = it.away; gone = ss(a, b, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); if (!gone) continue; }
    const j = Math.min(c.i + 1, it.pts.length - 1), at = (l) => (l.length === 1 ? l[0] : lerp(l[c.i], l[j], c.t));
    if (it.h) { if (!n) continue; const x = c.d / it.r, k = gone * it.h * (1 - x * x) ** 2 * Math.cos(1.4 * Math.PI * x) * Math.sin(Math.PI * clamp(c.s, 0.04, 0.96)) ** 0.7; for (let a = 0; a < 3; a++) o[a] += n[a] * k; continue; }
    const f = it.flat || 0, x = c.d <= f * it.r ? 0 : (c.d - f * it.r) / (it.r * (1 - f)); let w = gone * (1 - x * x) ** 2;
    if (it.floor) { for (const [c0, u, a, b] of it.floor) w *= ss(a, b, dot(sub(p, c0), u)); if (!w) continue; }
    if (it.keep && n) { const v = sub(p, c.q), m = at(it.n), dy = dot(v, up) * it.keep, lim = (0.0105 + 0.9 * Math.max(0, dy / L - 0.006)) * L; w *= 1 - ss(lim, lim + 0.008 * L, -dot(v, m)); }
    if (it.g) for (let a = 0; a < 3; a++) o[a] += (p[a] - c.q[a]) * it.g * w;
    if (it.d) { const d = at(it.d); for (let a = 0; a < 3; a++) o[a] += d[a] * w; }
  }
  return o;
}
const side2 = (n) => { const a = norm(Math.abs(n[1]) < 0.9 ? cross(n, Y1) : cross(n, [1, 0, 0])); return [a, cross(n, a)]; };

// parts: what ships, after parts were merged by bone (each remembers its pieces)
export function computeFaces(state, parts, problems = []) {
  for (const m of state.morphs || []) {
    if (!m.face) continue;
    const { L, up, items, skull, jaw, soft, riders } = m.face, e = 0.003 * L, sets = { skull: items.filter((x) => x.on !== 'jaw'), jaw: items.filter((x) => x.on !== 'skull'), both: items }; let touched = 0;
    for (const p of parts) {
      if (p.web || p.proxy || !p.normals) continue;
      const segs = p.pieces?.length ? p.pieces : [{ name: p.name, v0: 0, nv: p.positions.length / 3 }]; let dp = null, dn = null, most = 0, moved = 0;
      const P = p.positions, N = p.normals, put = (i, d, n1) => { const l = Math.hypot(...d); if (l < 1e-6 * Math.max(1, L)) return; dp ||= new Float32Array(P.length); dn ||= new Float32Array(P.length); dp.set(d, i * 3); dn.set([n1[0] - N[i * 3], n1[1] - N[i * 3 + 1], n1[2] - N[i * 3 + 2]], i * 3); most = Math.max(most, l); moved++; };
      for (const g of segs) {
        const set = g.name === skull ? sets.skull : g.name === jaw ? sets.jaw : soft.includes(g.name) ? sets.both : null, root = riders[g.name];
        if (set) for (let i = g.v0; i < g.v0 + g.nv; i++) {
          const q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], mine = set.filter((it) => inBox(it, q, e)); if (!mine.length) continue;
          const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], d = pull(mine, up, L, q, n), [a, b] = side2(n), da = pull(mine, up, L, add(q, scale(a, e)), n), db = pull(mine, up, L, add(q, scale(b, e)), n);
          const c = cross(add(scale(a, e), sub(da, d)), add(scale(b, e), sub(db, d))), cl = Math.hypot(...c); put(i, d, cl > 1e-12 && dot(c, n) > 0 ? scale(c, 1 / cl) : n);
        } else if (root) { // stiff: moved and turned as a whole, by what the skin at its root does
          const it = sets.skull, d = pull(it, up, L, root), J = [0, 1, 2].map((k) => { const a = [...root], b = [...root]; a[k] += e; b[k] -= e; return scale(sub(pull(it, up, L, a), pull(it, up, L, b)), 0.5 / e); });
          if (Math.hypot(...d) < 1e-6) continue; const w = [J[1][2] - J[2][1], J[2][0] - J[0][2], J[0][1] - J[1][0]].map((v) => v / 2), an = Math.min(0.6, Math.hypot(...w)), Q = an > 1e-6 ? quatAxisAngle(norm(w), an) : [0, 0, 0, 1];
          for (let i = g.v0; i < g.v0 + g.nv; i++) { const v = sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], root); put(i, add(d, sub(quatRotate(Q, v), v)), quatRotate(Q, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]])); }
        }
      }
      if (moved) { (p.morphs ||= []).push({ name: m.name, dp, dn, maxDisp: most, moved, unreached: 0, sparse: true }); touched++; }
    }
    if (!touched) problems.push({ severity: 'warn', code: 'face-lost', cost: 0, msg: `the expression '${m.name}' moves nothing: the head it was made for ('${skull}') is not in the model any more. Make the head again and add_expressions after it.` });
  }
}
const carry = (it, { point, dir, k = 1 }) => { const { _b, ...x } = it; return { ...x, pts: x.pts.map(point), r: x.r * k, ...(x.h ? { h: x.h * k } : {}), ...(x.floor ? { floor: x.floor.map(([q, u, a, b]) => [point(q), dir(u), a * k, b * k]) } : {}), ...(x.away ? { away: [point(x.away[0]), x.away[1] * k, x.away[2] * k] } : {}), ...(x.n ? { n: x.n.map(dir) } : {}), ...(x.d ? { d: x.d.map((v) => scale(dir(v), k)) } : {}) }; };
// the same face on a copy (copy_body): points, directions, lengths, names
export const copyFace = (f, { point, dir, k, name, group = name }) => ({ ...f, head: name(f.head), L: f.L * k, up: dir(f.up), skull: group(f.skull), jaw: group(f.jaw), soft: f.soft.map(name), riders: Object.fromEntries(Object.entries(f.riders).map(([n, q]) => [name(n), point(q)])), items: f.items.map((it) => carry(it, { point, dir, k })) });

// ---------------------------------------------------------------- the muscles, found on the head
function muscles(T, k) {
  const { L, H, skin, headG, eye, upper, lower, K, U, lip, top, bot, corner, tip, jtip } = T, out = {}, half = (l) => l.map((it) => (it.h || it.g ? it : { ...it, floor: [...(it.floor || []), [[0, 0, 0], [1, 0, 0], -0.04 * L, 0.04 * L]] })), two = (l0) => { const l = half(l0); return [...l, ...l.map((it) => carry(it, { point: flip, dir: flip }))]; };
  const ts = (a, b, n) => Array.from({ length: n }, (_, i) => mix(a, b, i / (n - 1))), ridge = (pts, h, r, on = 'skull') => ({ on, pts, h: h * k, r }), uN = U(K.nose.u), beak = !!K.beak, last = beak ? U(0.44) : tip;
  const uE = eye ? eye.c[2] / L : mix(corner, uN, 0.4), er = eye?.er ?? 0.045 * L, snoutH = (u) => (top(u) - lip(u)) * L;
  // the upper lip: highest over the long teeth in front, still at the corner
  const uc = upper.at(0.7).p[2] / L, hc = snoutH(Math.min(uc, tip - 0.08)), A = Math.min(0.078 * L, 0.44 * hc), rl = Math.max(Math.min(0.17 * L, 1.15 * hc), A * 2.1), tl = ts(0.1, 1, 14), hump = (t) => ss(0.12, 0.62, t) * (1 - 0.14 * ss(0.74, 1, t)), items = [];
  if (!beak) { const q = tl.map((t) => upper.at(t)); items.push({ on: 'skull', pts: q.map((x) => x.p), n: q.map((x) => x.n), d: q.map((x, i) => scale(add(add([0, A, 0], scale(x.n, 0.2 * A)), [0, 0, -0.12 * A]), hump(tl[i]) * k)), r: rl, flat: 0.12, keep: 1 });
    items.push({ on: 'skull', pts: [T.nose?.p ?? H(uN, top(uN))], d: [scale([0.05, 0.16, -0.24], 0.055 * L * k)], r: 0.1 * L }); }
  { const u = mix(uE, last, 0.18), v = mix(lip(u), top(u), 0.42), s = skin(headG, H(u, v - 0.01), [1, 0, 0]); items.push({ on: 'skull', pts: [s.p], d: [add(scale(s.n, 0.014 * L * k), [0, 0.012 * L * k, 0])], r: 0.095 * L }); }
  // creases over the nose, where the lifted skin has to go
  { const a = (beak ? last : uN) - 0.05, b = Math.min(a - 0.03, uE + (er * 1.25) / L), n = clamp(Math.round((a - b) / 0.068) + 1, 2, 4), gap = (a - b) / Math.max(1, n - 1); for (let i = 0; i < n; i++) { const u = mix(a, b, i / (n - 1)), vm = mix(lip(u), top(u), 0.45); items.push(ridge([80, 58, 36, 14, -6].map((g) => skin(headG, H(u + 0.028 * (1 - g / 80), vm), [Math.cos(g * DEG), Math.sin(g * DEG), 0.12]).p), 0.021 * L * mix(0.7, 1, Math.sin((Math.PI * (i + 0.7)) / (n + 0.4))), 0.98 * Math.min(0.068, Math.max(0.048, gap)) * L)); } }
  if (eye) for (const it of items) it.away = [eye.c, 1.3 * er, 2.7 * er];
  { const both = two(items); out['snarl.L'] = both.slice(0, items.length); out['snarl.R'] = both.slice(items.length); }
  if (eye) { const { R, Uy, look } = eye, bw = Math.sqrt(Math.max(1, T.browW ?? 1)), an = [[196, 1.75, 0.05], [150, 1.52, 0.34], [100, 1.36, 0.52], [55, 1.36, 0.42], [18, 1.75, 0.06], [4, 2.7, -0.35]], P = an.map(([a, r, o]) => R(a, r, o)), inw = [-1, 0, 0], go = (l) => l.map(([y, x, o]) => scale(add(add(scale(Uy, y), scale(inw, x)), scale(look, o ?? 0)), er * k)), r = 1.95 * er * mix(1, bw, 0.6), floor = [[eye.c, Uy, -0.75 * er, 0.45 * er]], high = look[1] > 0.55 ? 0.55 : 1, rise = (l) => l.map((q) => [q[0] * high, ...q.slice(1)]); // (eyes on top of the head have little brow to lift)
    const mid = (s, h, w) => ridge(ts(0, 1, 4).map((t) => skin(headG, H(uE + mix(-0.3, 2.3, t) * (er / L), lip(uE) + 0.05, s * L), [0, 1, 0.08]).p), h * L, w * L), arc = (r0, h) => ridge([160, 125, 90, 55, 25].map((a) => { const q = R(a, r0, 0); return skin(headG, [q[0] * 0.3, q[1] - 0.6 * er, q[2]], norm([Math.max(0.02, q[0]), Math.max(0.6 * er, q[1] * 0.8), 0])).p; }), h * L, 0.024 * L);
    out.brow_down = two([{ on: 'skull', pts: P, d: go([[-0.05, 0], [-0.22, 0.02], [-0.5, 0.1, 0.06], [-0.74, 0.22, 0.12], [-0.62, 0.32, 0.1], [-0.28, 0.24]]), r, flat: 0.25, floor }, mid(0.013, 0.0075, 0.021), mid(0.036, 0.0055, 0.021)]);
    out.brow_up = two([{ on: 'skull', pts: P, d: go(rise([[0.12, 0], [0.34, 0], [0.5, 0], [0.46, 0], [0.3, 0], [0.12, 0]])), r, flat: 0.25, floor }, arc(2.5, 0.005), arc(3.05, 0.004)]);
    out.brow_worry = two([{ on: 'skull', pts: P, d: go(rise([[-0.5, 0], [-0.44, 0], [-0.02, 0.02], [0.52, 0.12], [0.72, 0.16], [0.42, 0.1]])), r, flat: 0.25, floor }, mid(0.012, 0.005, 0.02)]);
    const low = [[200, 1.5, 0.05], [238, 1.4, 0.2], [275, 1.36, 0.26], [315, 1.42, 0.15], [345, 1.75, -0.1]].map(([a, r1, o]) => R(a, r1, o));
    out.squint = two([{ on: 'skull', pts: low, d: go([[0.12, 0], [0.32, 0, 0.06], [0.4, 0, 0.1], [0.34, 0, 0.06], [0.12, 0]]), r: 1.25 * er, flat: 0.15 }, ...[172, 190].map((a) => ridge([1.75, 2.15, 2.6].map((q) => { const z = R(a, q, 0); return skin(headG, [0, z[1], z[2]], [1, 0, 0]).p; }), 0.0055 * L, 0.018 * L))]); }
  // the corners of the mouth, on both jaws and on the skin between them
  { const tc = [0, 0.12, 0.26, 0.4], c = tc.map((t) => upper.at(t)), c0 = c[0], fall = [1, 0.8, 0.42, 0], y = -0.012 * L, pts = c.map((q) => add(q.p, [0, y, 0])), room = Math.min(1, 0.55 + corner * 1.6), at = (du, dv) => skin(headG, H(Math.max(-0.02, corner + du), lip(corner) + dv), [1, 0, 0]);
    out.grin = two([{ on: 'both', pts, d: c.map((q, i) => scale(add(add([0, 0.034 * L, 0], scale(q.n, 0.008 * L)), [0, 0, -0.036 * L * room]), fall[i] * k)), r: 0.115 * L, flat: 0.1 }, { on: 'both', pts: [at(-0.05, 0.05).p], d: [scale(at(-0.05, 0.05).n, 0.018 * L * k)], r: 0.085 * L }, ridge([-0.055, -0.02, 0.02, 0.055].map((v) => at(-0.05 + 0.35 * Math.abs(v), v).p), 0.009 * L, 0.03 * L, 'both')]);
    out.mouth_down = two([{ on: 'both', pts, d: c.map((q, i) => scale([c0.n[0] * 0.004 * L, -0.06 * L, -0.01 * L], fall[i] * k)), r: 0.125 * L, flat: 0.1 }, ridge([-0.075, -0.045, -0.015, 0.015].map((v) => at(-0.012, v).p), 0.007 * L, 0.028 * L, 'both')]); }
  if (!beak) { const hj = (lip(jtip - 0.1) - bot(jtip - 0.1)) * L, B = Math.min(0.036 * L, 0.36 * hj), t2 = ts(0.22, 1, 12), q = t2.map((t) => lower.at(t)); out.lip_low = two([{ on: 'jaw', pts: q.map((x) => x.p), n: q.map((x) => x.n), d: q.map((x, i) => scale(add([0, -B, 0], scale(x.n, 0.3 * B)), ss(0.22, 0.6, t2[i]) * k)), r: Math.max(Math.min(0.12 * L, 1.05 * hj), 2.2 * B), flat: 0.12, keep: -1 }]); }
  if (T.nose && !beak) out.flare = two([{ on: 'skull', pts: [add(T.nose.p, scale(T.nose.n, -0.3 * T.nose.r))], g: 0.34 * k, d: [scale(T.nose.n, 0.45 * T.nose.r * k)], r: 4.2 * T.nose.r }]);
  return out;
}

const STIFF = /^(leaf|browfin|browhorn|browspike|cheekspike)/;
export function makeFaceOps(run, { sampler }) {
  const headsOf = (state) => [...(state.faceTools?.keys() || [])], pick = (state, h, op) => { const all = headsOf(state); if (h != null) { if (all.includes(h)) return h; const c = closestName(h, all); throw new Error(`${op}.head: no realistic head on a bone '${h}'${c ? `; did you mean '${c}'?` : ''}${all.length ? '' : ". Make one with add_creature_head {style:'real'} first"}`); } if (!all.length) throw new Error(`${op}: this needs a head made with add_creature_head {style:'real'} (its lips, brows and nose are what moves). A person has add_person {expression}; other heads: add_morph and lid bones`); return all[0]; };
  return {
    add_expressions: {
      group: 'shape', summary: "The muscles of a realistic head (add_creature_head {style:'real'}) as blend shapes: brows, lips that lift off the teeth, a nose that wrinkles, corners of the mouth, nostrils, the skin under the eyes. face_clip makes them for you; use this to set the strength or to choose which.",
      params: { head: { type: 'string', desc: 'The head bone (default: the first realistic head).' }, strength: { type: 'number', desc: 'How far the skin goes at full weight (1; 0.6 a stiff, bony face, 1.4 a rubbery one).' }, only: { type: 'strings', desc: `Just these (fewer = a smaller file): ${Object.keys(MUSCLES).join(', ')}.` } },
      example: { op: 'add_expressions' },
      apply(state, p) {
        const head = pick(state, p.head, 'add_expressions'), T = state.faceTools.get(head), k = p.strength ?? 1; if (T.copyOf) throw new Error(`add_expressions: '${head}' is a copy (copy_body). Put add_expressions {head:'${T.copyOf}'} before the copy_body and the copy gets them too`); if (!(k > 0 && k <= 2)) throw new Error('add_expressions.strength: above 0, up to 2');
        const M = muscles(T, k), names = Object.keys(M); if (p.only) for (const n of p.only) if (!MUSCLES[n]) { const c = closestName(n, Object.keys(MUSCLES)); throw new Error(`add_expressions.only: no '${n}'${c ? `; did you mean '${c}'?` : ''} (${Object.keys(MUSCLES).join(', ')})`); }
        if (!T.bared) { T.bare(); T.bared = true; } // (gum under the lips, so a lifted lip shows gum and not its own edge pulled long)
        const five = (x) => (Array.isArray(x) ? x.map(five) : typeof x === 'number' ? r5(x) : x), w = (it) => { const q = carry(it, { point: T.W, dir: T.dirW }); return { ...q, r: r5(q.r), pts: five(q.pts), ...(q.h ? { h: +q.h.toPrecision(5) } : {}), ...(q.floor ? { floor: five(q.floor) } : {}), ...(q.away ? { away: five(q.away) } : {}), ...(q.n ? { n: five(q.n) } : {}), ...(q.d ? { d: q.d.map((v) => v.map((x) => +x.toPrecision(5))) } : {}) }; }, mine = state.solids.filter((s) => s.creatureHead === head), bare = (n) => n.slice(T.pre.length);
        const riders = Object.fromEntries(mine.filter((s) => STIFF.test(bare(s.name)) && s.bone === head).map((s) => [s.name, T.rootOf(s)])), soft = mine.filter((s) => /^cheek_skin/.test(bare(s.name))).map((s) => s.name), made = [];
        state.morphs = (state.morphs || []).filter((m) => m.face?.head !== head);
        for (const n of names) if (!p.only || p.only.includes(n)) { state.morphs.push({ name: T.pre + n, edits: [], face: { head, muscle: n, L: T.L, up: T.dirW(Y1), items: M[n].map(w), skull: T.headG, jaw: T.jawG, soft, riders } }); made.push(T.pre + n); }
        for (const [n, v] of [['enamel', 0.25], ['gum', 0.3]]) if (state.materials?.[n] && (state.materials[n].ao == null || (n === 'gum' && state.materials[n].ao === 0.55))) state.materials[n].ao = v; // (the shade under a shut lip would stay on the roots of bared teeth)
        if (state.settings.vertices == null) state.settings.vertices = 'weld'; // (each vertex once: a target is stored per vertex)
        return { expressions: made, ...(p.only ? { left_out: names.filter((n) => !p.only.includes(n)) } : {}), next: `a mood in motion: face_clip {mood:'snarl'} or into a clip you have; one muscle by hand: add_clip {morphs:{${JSON.stringify(made[0])}:[[0,0],[0.3,1]]}}; look: render {morphs:{${JSON.stringify(made[0])}:1}}` };
      },
    },
    face_clip: {
      group: 'animation', summary: "A mood on a realistic head (add_creature_head {style:'real'}): snarl, fury, frown, glare, sneer, disgust, grin, smug, worried, sad, afraid, surprised, pain, sleepy. Moves brows, lips, nose, lids, jaw, eyes and a frill or crest together. A clip of its own, or into:'walk' lays it on a clip that exists. It makes the muscles (add_expressions) if they are not there.",
      params: {
        mood: { type: 'enum', enum: Object.keys(MOODS), required: true, desc: Object.keys(MOODS).join(' | ') }, into: { type: 'string', desc: 'Lay the mood on this clip (a roar, a walk); the rest of that clip stays, its jaw too.' }, name: { type: 'string', desc: 'Clip name (default: into, or the mood).' }, head: { type: 'string', desc: 'The head bone (default: the first realistic head).' }, amount: { type: 'number', desc: 'How strong, 0..1.5 (1).' },
        at: { type: 'number', desc: 'Seconds before it starts (0; with into on a loop: leave it out and the mood holds all through).' }, in: { type: 'number', desc: 'Seconds to come up (0.28).' }, hold: { type: 'number', desc: 'Seconds it stays (1.2; with into: until the clip ends).' }, out: { type: 'number', desc: 'Seconds to go (0.5; 0 = it stays).' }, loop: { type: 'bool', desc: 'A loop that holds the mood, with breath and a blink in it (duration sets its length).' }, duration: { type: 'number', desc: 'loop: seconds (4).' },
        jaw: { type: 'number', desc: "Degrees the mouth opens (default by mood; with into only if given, or if that clip leaves the jaw alone)." }, side: { type: 'enum', enum: ['L', 'R'], desc: 'sneer: which side lifts (L).' }, set: { type: 'object', desc: `Change single parts of the mood: {brow_down: 0.4, lid: 0.5, look: [0, 15]}. Muscles 0..1, snarl = both sides, lid / lidlow 0 open .. 1 shut, look [up, to its left] degrees, fan -1..1 the frill and crest, shiver.` },
      },
      example: { op: 'face_clip', mood: 'snarl' },
      apply(state, p) {
        const E = 'face_clip', head = pick(state, p.head, E), T = state.faceTools.get(head), notes = [], num = (v, a, b, k) => { if (v != null && !(v >= a && v <= b)) throw new Error(`${E}.${k}: ${a} to ${b}`); }; for (const [k, b] of [['at', 600], ['in', 30], ['hold', 600], ['out', 60], ['amount', 1.5], ['jaw', 90]]) num(p[k], 0, b, k); num(p.duration, 0.2, 600, 'duration');
        if (!state.morphs?.some((m) => m.face?.head === head)) { if (T.copyOf) throw new Error(`face_clip: '${head}' is a copy (copy_body) of a head that had no expressions yet. Put {op:'add_expressions', head:'${T.copyOf}'} before the copy_body`); run(state, { op: 'add_expressions', head }); notes.push('made the muscles of the face (add_expressions)'); }
        const base = p.into != null ? state.clips.find((c) => c.name === p.into) : null; if (p.into != null && !base) { const c = closestName(p.into, state.clips.map((x) => x.name)); throw new Error(`${E}.into: no clip '${p.into}'${c ? `; did you mean '${c}'?` : ''} (clips: ${state.clips.map((x) => x.name).join(', ') || 'none'})`); }
        const extra = ['snarl', 'lid', 'lidlow', 'jaw', 'look', 'fan', 'shiver']; for (const k of Object.keys(p.set || {})) if (!MUSCLES[k] && !extra.includes(k)) { const c = closestName(k, [...Object.keys(MUSCLES), ...extra]); throw new Error(`${E}.set: no '${k}'${c ? `; did you mean '${c}'?` : ''} (${[...Object.keys(MUSCLES), ...extra].join(', ')})`); }
        const M = { ...MOODS[p.mood], ...(p.set || {}) }, a = p.amount ?? 1; if (M.snarl != null) { M['snarl.L'] ??= M.snarl; M['snarl.R'] ??= M.snarl; delete M.snarl; } if (p.side === 'R') [M['snarl.L'], M['snarl.R']] = [M['snarl.R'], M['snarl.L']];
        // when: up, stay, down. A loop holds it
        const whole = p.loop ?? (base ? base.loop !== false && p.at == null && p.hold == null : false), D = base ? base.duration ?? sampler(base, state.bones).duration : null, t0 = p.at ?? 0, up = p.in ?? 0.28, down = p.out ?? 0.5, end = base ? D : null, stay = p.hold ?? (base ? Math.max(0, end - t0 - up - down) : 1.2), len = r5(base ? D : whole ? p.duration ?? 4 : t0 + up + stay + down); if (base && t0 >= D) throw new Error(`${E}.at: ${t0} s is after the end of '${p.into}' (${r5(D)} s)`);
        const env = (t, lag) => (whole ? 1 : ss(t0 + lag, t0 + lag + Math.max(1e-3, up), t) * (down ? 1 - ss(t0 + up + stay - lag * 0.5, t0 + up + stay + down, t) : 1)), N = Math.max(2, Math.round(len * 24)), cyc = Math.max(1, Math.round(len * 0.45)), sh = Math.max(1, Math.round(len * 7)), TAU = Math.PI * 2, times = Array.from({ length: N + 1 }, (_, i) => r5((len * i) / N));
        const breath = (t, ph) => 1 - (whole ? 0.05 * (1 - Math.cos((TAU * cyc * t) / len + ph)) : 0), tremble = (t, ph) => (M.shiver ? 1 - M.shiver * a * (0.5 + 0.3 * Math.sin((TAU * sh * t) / len + ph) + 0.2 * Math.sin((TAU * (sh * 2 + 1) * t) / len + ph * 2)) : 1);
        const have = new Set(state.morphs.filter((m) => m.face?.head === head).map((m) => m.face.muscle)), morphs = {}, keys = {}, quats = {}, thin = (l, same) => l.filter((q, i) => !i || i === l.length - 1 || !same(q, l[i - 1]) || !same(q, l[i + 1])), track = (f) => thin(times.map((t) => [t, +f(t).toFixed(4)]), (x, y) => x[1] === y[1]), LAG = { brow: 0, squi: 0.02, snar: 0.05, flar: 0.03, grin: 0.05, mout: 0.05, lip_: 0.07 }, lost = [];
        for (const n of Object.keys(MUSCLES)) { const v = clamp((M[n] ?? 0) * a, 0, 1); if (!v) continue; if (!have.has(n)) { lost.push(n); continue; } const lag = LAG[n.slice(0, 4)] ?? 0, ph = n.length + (n.endsWith('.R') ? 1.7 : 0); morphs[T.pre + n] = track((t) => v * env(t, lag) * breath(t, ph) * (/snarl/.test(n) ? tremble(t, ph) : 1)); }
        const B = new Set(state.bones.map((b) => b.name)), nm = (n) => T.pre + n, turn = (bone, ax, deg) => { let l = null; quats[bone] = thin(times.map((t) => { let q = quatAxisAngle(ax, deg(t) * DEG).map(r5); l = q; return [t, q]; }), (x, y) => x[1].join() === y[1].join()); };
        const uses = (c, n) => !!c && (!!c.keys?.[n]?.length || !!c.quats?.[n]?.length || uses(c.layerOn, n));
        // the lids meet between them; a loop blinks once. A clip that blinks already keeps its blinks: whichever shuts the lid further
        const motion = base ? sampler(base, state.bones).fn : null, lidOf = (n) => { if (!uses(base, n)) return null; const b = state.bones.find((x) => x.name === n), ax = Array.isArray(b.joint?.axis) ? norm(b.joint.axis) : [1, 0, 0]; return (t) => { const m = motion(t), r = m.rot?.[n]; if (typeof r === 'number') return r; const q = m.quats?.[n] ?? (r ? quatFromEuler(r) : null); return q ? (2 * Math.atan2(q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2], q[3])) / DEG : 0; }; };
        if (T.lids) { const blink = (t) => { if (!whole || len < 2) return 0; const x = (t - len * 0.63) / 0.085; return Math.abs(x) < 2 ? Math.max(0, 1 - Math.max(0, x > 0 ? x * 0.55 : -x)) : 0; }; for (const [n, full] of [['lid', T.lids.up], ['lidlow', T.lids.low]]) { const v = (M[n] ?? 0) * Math.min(1.1, a); if (v || (whole && len >= 2)) for (const sd of ['.L', '.R']) if (B.has(nm(n + sd))) { const own = lidOf(nm(n + sd)); keys[nm(n + sd)] = track((t) => Math.max(-7.5, own ? own(t) : -99, mix(clamp(v, -1, 0.97) * env(t, 0), 1, own ? 0 : blink(t)) * full)); } } }
        const jawOpen = p.jaw ?? M.jaw; if (jawOpen && (p.jaw != null || p.set?.jaw != null || !uses(base, T.jaw))) keys[T.jaw] = track((t) => Math.min(T.gape, jawOpen * (p.jaw != null ? 1 : a)) * env(t, 0.03) * breath(t, 1));
        if (M.look && T.eye) for (const sd of ['.L', '.R']) if (B.has(nm(`eye${sd}`))) quats[nm(`eye${sd}`)] = times.map((t) => { const e = env(t, 0), [x, y] = [clamp(M.look[0], -18, 18), clamp(M.look[1], -18, 18)], g = Math.hypot(x, y) || 1; return [t, quatAxisAngle(norm(add(scale(T.X, -x / g), scale(T.Y, y / g))), g * e * DEG).map(r5)]; });
        if (M.fan) for (const b of state.bones) { const m = /^(frill|crest)\d+_1(\.[LR])?$/.exec(b.name.startsWith(T.pre) ? b.name.slice(T.pre.length) : ''); if (!m || uses(base, b.name)) continue; const f = M.fan * Math.min(1, a); turn(b.name, m[1] === 'crest' ? T.X : T.Y, m[1] === 'crest' ? (t) => (f > 0 ? 14 : 34) * f * env(t, 0.06) : (t) => (m[2] === '.L' ? -1 : 1) * (f > 0 ? 24 : 20) * f * env(t, 0.06)); }
        if (lost.length) notes.push(`this head has no ${lost.join(', ')}${T.beak ? ' (a beak cannot lift its lip)' : ''}: the rest of the mood plays`);
        const name = p.name ?? p.into ?? p.mood; run(state, { op: 'add_clip', name, duration: len, loop: base ? base.loop !== false : whole, ...(base ? { onto: p.into } : {}), interp: 'linear', keys, ...(Object.keys(quats).length ? { quats } : {}), ...(Object.keys(morphs).length ? { morphs } : {}) });
        return { clip: name, seconds: len, mood: p.mood, moves: [...Object.keys(morphs), ...Object.keys(keys), ...Object.keys(quats)], ...(notes.length ? { notes } : {}) };
      },
    },
  };
}
