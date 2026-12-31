// Sliders -> a body: which targets, how strongly; the skeleton read off it; style proportions; the bind pose.
import { human } from './data.js';
import { add, sub, scale, dot, cross, len, norm, DEG } from '../math.js';
import { buildOf, buildStyle, shapeBuild } from './builds.js';

export const STYLES = {
  natural: { head: 1, eyes: 0, hands: 1, feet: 1, legs: 1, relax: 0 },
  real: { head: 1, eyes: 0, hands: 1, feet: 1, legs: 1, relax: 0 }, // natural, groomed for close-ups and the shader in web/people.js (finish.js)
  stylised: { head: 1.4, eyes: 1.3, hands: 1.12, feet: 1.14, legs: 0.93, relax: 10 },
  lowpoly: { head: 1.22, eyes: 0.6, hands: 1.16, feet: 1.12, legs: 0.96, relax: 6 },
};

// ---- feature sliders: every pair of opposite targets is one slider -1..1 (left and right together)
const PAIRS = [['decr', 'incr'], ['down', 'up'], ['in', 'out'], ['backward', 'forward'], ['concave', 'convex'], ['compress', 'uncompress']];
let FEATURES = null;
export function features() {
  if (FEATURES) return FEATURES;
  const D = human(), out = new Map();
  for (const n of D.names) {
    if (/^(r-|u-|h-|p-|b-|x-)/.test(n) && !/^r-(cheek|ear|eye|foot|hand|leg|lowerarm|lowerleg|upperarm|upperleg)/.test(n)) continue;
    if (/^r-/.test(n)) continue; // (paired with its left)
    const both = n.startsWith('l-') ? [n, 'r-' + n.slice(2)] : [n], k = n.replace(/^l-/, '');
    const p = PAIRS.find(([a, b]) => k.endsWith('-' + a) || k.endsWith('-' + b));
    if (p) { const hi = k.endsWith('-' + p[1]), key = k.slice(0, -(hi ? p[1] : p[0]).length - 1), e = out.get(key) || {}; e[hi ? 'hi' : 'lo'] = both; out.set(key, e); } else out.set(k, { hi: both });
  }
  return (FEATURES = out);
}
// what a random face varies, and by how much (sd): enough that no two look alike, never enough to look wrong
const VARY = { 'nose-scale-horiz': 0.45, 'nose-scale-vert': 0.4, 'nose-scale-depth': 0.35, 'nose-hump': 0.45, 'nose-curve': 0.35, 'nose-point': 0.35, 'nose-point-width': 0.4, 'nose-width2': 0.4, 'nose-flaring': 0.3,
  'mouth-scale-horiz': 0.35, 'mouth-upperlip-volume': 0.4, 'mouth-lowerlip-volume': 0.4, 'mouth-trans': 0.0, 'mouth-angles': 0.25, 'chin-width': 0.4, 'chin-height': 0.35, 'chin-prominent': 0.4, 'chin-bones': 0.35, 'chin-cleft': 0.2,
  'cheek-bones': 0.4, 'cheek-volume': 0.4, 'eye-scale': 0.2, 'eye-height2': 0.25, 'eye-corner2': 0.35, 'eye-trans': 0.0, 'eye-eyefold': 0.3, 'eyebrows-angle': 0.35, 'eyebrows-trans': 0.3, 'forehead-scale-vert': 0.35, 'forehead-temple': 0.3,
  'head-fat': 0.25, 'head-scale-horiz': 0.25, 'head-scale-vert': 0.2, 'head-square': 0.18, 'head-round': 0.18, 'head-oval': 0.18, 'ear-scale': 0.3, 'ear-wing': 0.3, 'ear-lobe': 0.3, 'neck-scale-horiz': 0.25 };
export function rng(seed) { let s = 2166136261; for (const c of String(seed)) s = Math.imul(s ^ c.charCodeAt(0), 16777619); s >>>= 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- macro sliders. age in years on MakeHuman's four sculpts (1, 10, 25 and 90 years), male/female, build, ancestry
const mix = (x, stops) => { const o = {}; for (let i = 0; i < stops.length; i++) o[stops[i][1]] = 0; if (x <= stops[0][0]) o[stops[0][1]] = 1; else if (x >= stops.at(-1)[0]) o[stops.at(-1)[1]] = 1; else for (let i = 0; i + 1 < stops.length; i++) if (x <= stops[i + 1][0]) { const t = (x - stops[i][0]) / (stops[i + 1][0] - stops[i][0]); o[stops[i][1]] = 1 - t; o[stops[i + 1][1]] = t; break; } return o; };
const tri = (x) => ({ min: Math.max(0, -x), average: 1 - Math.abs(x), max: Math.max(0, x) });
export const ANCESTRY = { european: 'caucasian', african: 'african', asian: 'asian' };
export function ancestryMix(a) {
  if (a == null || a === 'mixed') return { caucasian: 1 / 3, african: 1 / 3, asian: 1 / 3 };
  if (typeof a === 'string') return { [ANCESTRY[a]]: 1 };
  const s = Object.values(a).reduce((x, y) => x + y, 0); return Object.fromEntries(Object.entries(a).map(([k, v]) => [ANCESTRY[k], v / s]));
}
export function targetsFor(o) {
  const X = o.build ? buildOf(o.build, o.sex) : null; if (X) { const muscle = Math.max(-1, Math.min(1.25, o.muscle + X.muscle)), weight = Math.max(-1, Math.min(1.1, o.weight + X.weight)); o = { ...o, muscle: muscle + Math.max(0, weight) * 0.45, weight, ...(o.sex === 'female' && (X.bust || o.bust != null) ? { bust: Math.max(-1, Math.min(1, (o.bust ?? 0) + X.bust * (o.bust == null ? 1 : 0))) } : {}), features: { ...X.features, ...Object.fromEntries(Object.entries(o.features || {}).map(([k, v]) => [k, v + (X.features[k] || 0)])) } }; } // (a build adds to what the op asks for)
  const w = {}, put = (n, v) => { if (Math.abs(v) > 1e-4) w[n] = (w[n] || 0) + v; };
  const male = o.sex === 'male' ? 1 : o.sex === 'female' ? 0 : o.sex ?? 0.5, G = { male, female: 1 - male };
  const A = mix(o.age, [[1, 'baby'], [10, 'child'], [25, 'young'], [90, 'old']]), wt = o.weight, mu = Math.max(-1, Math.min(X ? 1.25 : 1, o.muscle - Math.max(0, wt) * 0.45)), M = tri(mu), F = tri(wt), R = ancestryMix(o.ancestry);
  // (the sculpted build range is timid: at +-1 a slider reaches past it, and weight also softens the belly and face)
  const gain = 1 + 0.55 * Math.max(0, wt) + 0.15 * Math.max(0, -wt) + 0.35 * Math.max(0, mu);
  for (const [g, gw] of Object.entries(G)) for (const [a, aw] of Object.entries(A)) {
    const ga = gw * aw; if (ga < 1e-4) continue;
    for (const [r, rw] of Object.entries(R)) put(`r-${r}-${g}-${a}`, ga * rw);
    for (const [m, mw] of Object.entries(M)) for (const [f, fw] of Object.entries(F)) put(`u-${g}-${a}-${m}muscle-${f}weight`, ga * mw * fw * gain);
    if (o.tall) put(`h-${g}-${a}-${o.tall > 0 ? 'max' : 'min'}height`, ga * Math.abs(o.tall));
    if (o.proportions) put(`p-${g}-${a}-${o.proportions > 0 ? 'ideal' : 'uncommon'}proportions`, ga * Math.abs(o.proportions));
    if (o.bust && g === 'female' && (a === 'young' || a === 'old') && o.age >= 18) put(`b-${a}-${o.bust > 0 ? 'max' : 'min'}cup`, ga * Math.abs(o.bust));
  }
  const D = human(); for (const k of Object.keys(w)) if (!D.has(k)) delete w[k];
  const F2 = features(), feat = (key, v) => { const e = F2.get(key); if (!e) return; for (const n of (v >= 0 ? e.hi : e.lo) || []) put(n, Math.abs(v)); };
  if (wt > 0) { const adult = Math.min(1, Math.max(0.25, (o.age - 6) / 14)); feat('stomach-tone', -0.9 * wt * adult); feat('stomach-pregnant', 0.32 * wt * wt * adult * (0.5 + 0.5 * male)); feat('head-fat', 0.6 * wt); feat('neck-double', 0.6 * wt * wt); feat('upperarm-fat', 0.5 * wt); feat('upperleg-fat', 0.4 * wt); }
  if (mu > 0) { feat('torso-vshape', 0.35 * mu * male); feat('upperarm-shoulder-muscle', 0.4 * mu); feat('neck-scale-horiz', 0.3 * mu * male); }
  if (o.seed != null) { const r = rng(o.seed), kid = o.age < 14 ? 0.5 : 1; for (const [k, sd] of Object.entries(VARY)) { const v = (r() + r() + r() - 1.5) * 1.6 * sd * (o.variety ?? 1) * kid; if (F2.has(k)) feat(k, Math.max(-0.8, Math.min(0.8, v))); } }
  for (const [k, v] of Object.entries(o.features || {})) feat(k, v);
  return w;
}

// ---- the skeleton: Rig Forge's humanoid names on the body's own joints
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'];
const BONES = [ // name, parent, head joint, tail joint
  ['hips', null, 'root.head', 'spine04.head'], ['spine', 'hips', 'spine04.head', 'spine02.head'], ['chest', 'spine', 'spine02.head', 'neck01.head'],
  ['neck', 'chest', 'neck01.head', 'head.head'], ['head', 'neck', 'head.head', 'head.tail'], ['jaw', 'head', 'jaw.head', 'jaw.tail'],
  ...['L', 'R'].flatMap((s) => [[`eye.${s}`, 'head', `eye.${s}.head`, `eye.${s}.tail`], [`shoulder.${s}`, 'chest', `clavicle.${s}.head`, `upperarm01.${s}.head`], [`upperArm.${s}`, `shoulder.${s}`, `upperarm01.${s}.head`, `lowerarm01.${s}.head`],
    [`lowerArm.${s}`, `upperArm.${s}`, `lowerarm01.${s}.head`, `wrist.${s}.head`], [`hand.${s}`, `lowerArm.${s}`, `wrist.${s}.head`, `finger3-1.${s}.head`],
    ...FINGERS.flatMap((f, i) => [1, 2, 3].map((k) => [`${f}${k}.${s}`, k === 1 ? `hand.${s}` : `${f}${k - 1}.${s}`, `finger${i + 1}-${k}.${s}.head`, `finger${i + 1}-${k}.${s}.tail`])),
    [`upperLeg.${s}`, 'hips', `upperleg01.${s}.head`, `lowerleg01.${s}.head`], [`lowerLeg.${s}`, `upperLeg.${s}`, `lowerleg01.${s}.head`, `foot.${s}.head`], [`foot.${s}`, `lowerLeg.${s}`, `foot.${s}.head`, `ball.${s}`], [`toes.${s}`, `foot.${s}`, `ball.${s}`, `toetip.${s}`]]),
];
const IDX = new Map(BONES.map((b, i) => [b[0], i]));
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const mv = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)], mm = (a, b) => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c]));
const axisM = (k, c, s) => { const [x, y, z] = k, t = 1 - c; return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]]; };
const turn = (a, b) => { a = norm(a); b = norm(b); const k = cross(a, b), s = len(k), c = dot(a, b); return s < 1e-6 ? I3 : axisM(k.map((x) => x / s), c, s); };

// o: resolved options -> {P (metres, posed, styled), T (template coordinates), bones, W rows, xform(i, vec) (a morph delta into the
// posed body), scale, natural height}. Sliders first, then the style's proportions bone by bone, then the arms to a 35 degree A-pose
export function makeBody(o) {
  const D = human(), st = { ...(o.build ? buildStyle(STYLES[o.style], o.build) : STYLES[o.style]), ...o.shape }, P = Float64Array.from(D.pos);
  const at = (Q, n) => { const i = D.joints[n] * 3; return [Q[i], Q[i + 1], Q[i + 2]]; };
  const tall = (Q) => { let lo = Infinity, hi = -Infinity; const [a, b] = D.meshes.body.v; for (let i = a; i < b; i++) { const y = Q[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; } return hi - lo; };
  const build = (t) => { const Q = Float64Array.from(D.pos); for (const [n, w] of Object.entries(targetsFor({ ...o, tall: t }))) D.add(Q, n, w); return Q; };
  // height: the body's own at this age and build; a wanted height is met first with the sculpted tall / short bodies
  // (they lengthen the legs, not the head), and only what is left by scaling
  let Q = build(0), h0 = tall(Q) / 10, k = 1;
  if (o.height) {
    const up = o.height > h0, h1 = tall(build(up ? 1 : -1)) / 10, t = Math.max(0, Math.min(1, (o.height - h0) / ((h1 - h0) || 1))) * 0.9;
    if (Math.abs(h1 - h0) > 0.01 && t > 0) Q = build(up ? t : -t);
    k = o.height / (tall(Q) / 10);
  }
  if (st.eyes) for (const s of ['l', 'r']) { D.add(Q, `${s}-eye-scale-incr`, 2.0 * st.eyes); D.add(Q, `${s}-eye-height2-incr`, 0.55 * st.eyes); }
  if (st.eyes) { D.add(Q, 'nose-scale-horiz-decr', 0.35 * st.eyes); D.add(Q, 'nose-scale-vert-decr', 0.35 * st.eyes); }
  P.set(Q); if (o.build) shapeBuild(P, D.pos, D.n, buildOf(o.build, o.sex).body); o.plan?.face?.(P, D); // (a species may reshape the sculpt itself: template points, before the bones scale it)
  // per-bone thickness and length
  const S = { head: [st.head, st.head], jaw: [st.head, st.head], neck: [(1 + (st.head - 1) * 0.12) * (st.neckWidth ?? 1), (1 - (st.head - 1) * 0.35) * (st.neck ?? 1)] };
  if (st.torso) for (const b of ['hips', 'spine', 'chest']) S[b] = [st.torso[0], st.torso[1]];
  for (const s of ['L', 'R']) {
    S[`eye.${s}`] = [st.head, st.head]; S[`hand.${s}`] = [st.hands, st.hands]; for (const f of FINGERS) for (const q of [1, 2, 3]) S[`${f}${q}.${s}`] = [st.hands * (f === 'thumb' ? 1 : 1.03), st.hands * 0.97];
    S[`foot.${s}`] = S[`toes.${s}`] = [st.feet, st.feet]; S[`upperLeg.${s}`] = [1, st.legs]; S[`lowerLeg.${s}`] = [1, st.legs];
    if (st.arms) S[`upperArm.${s}`] = S[`lowerArm.${s}`] = [st.armWidth ?? 1, st.arms];
    for (const f of st.noFingers || []) for (const q of [1, 2, 3]) S[`${f}${q}.${s}`] = [0.02, 0.02]; // (folded away into the knuckle)
  }
  const rot = (() => { // the turns that bring the sculpted stance to the bind pose
    const R = {}, J = (n) => at(P, n);
    for (const s of ['L', 'R']) {
      const m = s === 'L' ? 1 : -1, a = 35 * DEG, want = [m * Math.cos(a), -Math.sin(a), 0], up = sub(J(`lowerarm01.${s}.head`), J(`upperarm01.${s}.head`)), lo = sub(J(`wrist.${s}.head`), J(`lowerarm01.${s}.head`)), ha = sub(J(`finger3-1.${s}.head`), J(`wrist.${s}.head`));
      const wLo = norm([m * Math.cos(a), -Math.sin(a), 0.1]), wHa = norm([m * Math.cos(a), -Math.sin(a), 0.05]);
      R[`upperArm.${s}`] = turn(up, want); R[`lowerArm.${s}`] = turn(lo, wLo);
      // the hand also rolls so its palm faces down, thumb forward
      const h1 = turn(ha, wHa), across = mv(h1, sub(J(`finger2-1.${s}.head`), J(`finger5-1.${s}.head`))), fwd = norm(sub([0, -0.12, 1], scale(wHa, dot([0, -0.12, 1], wHa)))), c2 = norm(sub(across, scale(wHa, dot(across, wHa))));
      const hand = mm(turn(c2, fwd), h1); R[`hand.${s}`] = hand; for (const f of FINGERS) for (const q of [1, 2, 3]) R[`${f}${q}.${s}`] = hand;
      // (the forearm takes half of that roll, as a real one does: the wrist does not wring)
      const roll = Math.atan2(dot(cross(mv(turn(lo, wLo), sub(J(`finger2-1.${s}.head`), J(`finger5-1.${s}.head`))), fwd), wLo), dot(mv(turn(lo, wLo), sub(J(`finger2-1.${s}.head`), J(`finger5-1.${s}.head`))), fwd));
      R[`lowerArm.${s}`] = mm(axisM(wLo, Math.cos(roll * 0.5), Math.sin(roll * 0.5)), turn(lo, wLo));
      // legs: feet under the hips, nearly straight down
      const leg = sub(J(`foot.${s}.head`), J(`upperleg01.${s}.head`)), L = norm(leg), lw = norm([m * 0.03, -1, L[2]]), tl = turn(L, lw);
      for (const b of ['upperLeg', 'lowerLeg', 'foot', 'toes']) R[`${b}.${s}`] = tl;
      const f0 = mv(tl, sub(J(`ball.${s}`), J(`foot.${s}.head`))), yaw = Math.atan2(f0[0], f0[2]), wy = m * 7 * DEG, ty = axisM([0, 1, 0], Math.cos(wy - yaw), Math.sin(wy - yaw)), flat = mv(ty, f0);
      void flat; R[`foot.${s}`] = R[`toes.${s}`] = mm(ty, turn(L, L)); if (o.shoes?.kind === 'heels') { const p = 25 * DEG; R[`foot.${s}`] = mm(ty, axisM([1, 0, 0], Math.cos(p), Math.sin(p))); } // (up on the ball of the foot, toes flat)
      // (soles stay level: the foot turns only about the vertical)
    }
    return R;
  })();
  const X = BONES.map(([n, parent, hj, tj]) => ({ n, p: parent, h: at(P, hj), t: at(P, tj) }));
  for (const b of X) {
    const [th, ln] = S[b.n] || [1, 1], u = norm(sub(b.t, b.h)), R = rot[b.n] || I3, par = b.p ? X[IDX.get(b.p)] : null;
    b.S = I3.map((r, i) => r.map((e, j) => (i === j ? th : 0) + (ln - th) * u[i] * u[j])); b.M = mm(R, b.S);
    // (a joint goes where its parent's flesh takes it)
    b.w = par ? add(par.w, mv(par.M, sub(b.h, par.h))) : b.h; b.wt = add(b.w, mv(b.M, sub(b.t, b.h)));
  }
  const nm = D.nMesh, B = D.bones.length, out = new Float64Array(D.n * 3), ord = D.bones.map((n) => X[IDX.get(n)]), M9 = new Float64Array(nm * 9);
  for (let i = 0; i < nm; i++) {
    const v = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    for (let q = 0; q < 4; q++) { const w = D.ww[i * 4 + q] / 255; if (!w) continue; const b = ord[D.wj[i * 4 + q]], d = sub(v, b.h), r = mv(b.M, d); for (let c = 0; c < 3; c++) { out[i * 3 + c] += (b.w[c] + r[c]) * w; for (let e = 0; e < 3; e++) M9[i * 9 + c * 3 + e] += b.M[c][e] * w; } }
  }
  // stand on the floor, centred on the hips, in metres
  let lo = Infinity; { const [a, b] = D.meshes.body.v; for (let i = a; i < b; i++) lo = Math.min(lo, out[i * 3 + 1]); }
  const hips = X[0].w; let s = k * 0.1; const org = [hips[0], lo, (X[IDX.get('foot.L')].w[2] + X[IDX.get('foot.R')].w[2]) / 2 * 0.6 + hips[2] * 0.4];
  if (o.height) { let hi = -Infinity; const [a, b] = D.meshes.body.v; for (let i = a; i < b; i++) hi = Math.max(hi, out[i * 3 + 1]); s = o.height / (hi - lo); } // (a big styled head counts: the height asked for is the height you get)
  const put = (v) => [(v[0] - org[0]) * s, (v[1] - org[1]) * s, (v[2] - org[2]) * s];
  for (let i = 0; i < nm; i++) { const r = put([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]]); out.set(r, i * 3); }
  const bones = X.map((b) => ({ name: b.n, parent: b.p, head: put(b.w), tail: put(b.wt) }));
  // a second pair of arms: the first pair again, lower and a little smaller, on bones of its own (upperArmB.L, handB.L, indexB1.L)
  let arm2 = null;
  if (st.arms2) {
    const { drop = 0.2, size = 0.92, back = 0.02, inward = 0.02, tilt = 14 } = st.arms2, by = new Map(bones.map((b) => [b.name, b])), re = /^(shoulder|upperArm|lowerArm|hand|thumb|index|middle|ring|little)/;
    const name = (n) => (re.test(n) ? n.replace(/^([a-zA-Z]+)(\d?)\./, '$1B$2.') : n), side = {};
    for (const x of ['L', 'R']) { const m = x === 'L' ? 1 : -1, c = by.get(`upperArm.${x}`).head, h = o.height || 1.7; side[x] = { c, to: add(c, [-m * inward * h, -drop * h * 0.5, -back * h]), R: axisM([0, 0, 1], Math.cos(-m * tilt * DEG), Math.sin(-m * tilt * DEG)) }; }
    arm2 = { name, turn: (x, v) => mv(side[x].R, v), at: (x, p) => add(side[x].to, scale(mv(side[x].R, sub(p, side[x].c)), size)) };
    for (const b of [...bones]) if (re.test(b.name)) { const x = b.name.slice(-1), sh = b.name.startsWith('shoulder'); bones.push({ name: name(b.name), parent: sh ? b.parent : name(b.parent), head: sh ? add(b.head, sub(side[x].to, side[x].c)) : arm2.at(x, b.head), tail: arm2.at(x, b.tail) }); }
  }
  return { D, P: out, T: D.pos, arm2, bones, B, s, style: st, xform: (i, d) => [0, 1, 2].map((c) => (M9[i * 9 + c * 3] * d[0] + M9[i * 9 + c * 3 + 1] * d[1] + M9[i * 9 + c * 3 + 2] * d[2]) * s) };
}
