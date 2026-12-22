// kit/bird.mjs: the bird kit. One module for every bird: a species card (plain JSON) -> the full op list.
//
//   import { birdOps } from '../kit/bird.mjs';
//   const { ops, moves, facts } = birdOps({ name: 'robin', D: 2.0, wing: { openSpan: 3.0 }, clips: { gait: { kind: 'hop' } } });
//
// Entry points:
//   bird(species)       -> B   the laid-out bird (B.ops / B.O the op list, B.S the shape frames, B.P the resolved spec)
//   birdOps(species)    -> { ops, moves, facts }   skeleton, flesh, marks, clips, mech_audit; pure, no file writes
//   speciesSpec(card)   -> P   the card resolved to the low-level layout spec (songbird(P) / bigbird(P) take it)
//   makePoser(B)        -> PO  the kit's FK / IK poser; sampleClip(B, PO, name, T, fn) writes a clip sampled at 30 fps
// and the helpers generator scripts use (marks, wing and tail paint, clip builders, bills, fans, plumes, props).
//
// It is the faction kits promoted (Birds of North America bn_kit + bn_bigkit, South America sa_kit + sa_bigkit,
// Europe, Asia, Africa), merged, with these changes: the open wing length is independent of the folded wing
// (wing.openSpan / wing.openLen); the tail fan opens to the angle asked; air-wing `sweep` + is back; the poser takes
// keys for any bone and records the ones it cannot use; loops are whole frames; wing bones never carry body skin;
// materials are bird_* (materials(ops, prefix) renames them for a faction). See out/handoff/bird.md / README.
//
// Skeleton (the bird template's names, re-laid): hips (root, the pelvis/rump) -> chest -> neck_1..N -> head ->
// jaw (lower mandible), crest (optional), muzzle (control bone at the bill tip, or between the talons); chest ->
// wing_1.<s> (humerus, hidden) -> wing_2.<s> -> wing_arm.<s> (leaf: the ARM panel: coverts, secondaries, tertials)
// and wing_2.<s> -> wing_3.<s> -> wing_hand.<s> (leaf: the HAND panel: primaries), wing_fan<k>.<s> / wing_pf<k>.<s>
// (leaf: inner primaries); hips -> upperLeg.<s> (thigh, hidden) -> lowerLeg.<s> (the feathered drumstick) -> foot.<s>
// (tarsus, with the bird_signal leg band) -> toes.<s>; hips -> tail_1 -> tail_2 (leaf: scaled to fan the tail), tf<k>
// (tail fan feathers, optional).
//
// Folded wing = two flat lofts on the body side. ARM panel hangs down from a hinge line along the top of the folded wing
// (wing_2's head = the bend of the wing, E); HAND panel pivots at the wrist W (bottom front of the arm panel), lies under
// it along the flank and projects past it to the wing tip (primary projection). Opening: wing_2 turns `alpha` (0..90)
// about the hinge line, so the arm panel swings out level; wing_3 turns `sigma` about its own normal, so the hand swings
// out from "swept back" to "spread"; wing_1 turns `phi` about the body axis at the shoulder (the wingbeat). Folded =
// bind pose (all zero), so a fold is just these angles going back to 0 in the order sigma, then alpha. As alpha passes
// 40 -> 90 the panels grow to the open length (scale keys on the leaf bones, a translation key on wing_3).
//
// Every clip is SAMPLED at 30 fps from an analytic pose (the kit's own FK, the same maths as core/rig.js Pose) and
// written as `quats` + `root` (+ `scales`, `moves`) keys, so feet plant exactly (no IK drift), wings open on a known
// path (never through the body) and loops close exactly.
// Conventions: metres, degrees, +Y up, faces +Z, left is +X, feet on y = 0 at rest. L-side values are mirrored to R.
import { replay } from '../core/ops.js';
import { prepShape, makeField } from '../core/sdf.js';
import { clipFrames } from '../core/springs.js';

export const DEG = Math.PI / 180;
export const r4 = (v) => (Array.isArray(v) ? v.map(r4) : typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const r6 = (v) => (Array.isArray(v) ? v.map(r6) : Math.round(v * 1e6) / 1e6);
export const add = (a, b) => a.map((v, i) => v + b[i]);
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const mul = (a, k) => a.map((v) => v * k);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => mul(a, 1 / (len(a) || 1));
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
export const mirX = (p) => [-p[0], p[1], p[2]];
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
export const SIDES = [['L', 1], ['R', -1]];

// ---------- quaternions [x,y,z,w] ----------
export const QI = [0, 0, 0, 1];
export const qAxis = (axis, deg) => { const a = norm(axis), h = (deg * DEG) / 2, s = Math.sin(h); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(h)]; };
export const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qRot = (q, v) => { const u = [q[0], q[1], q[2]], s = q[3], t = mul(cross(u, v), 2); return add(add(v, mul(t, s)), cross(u, t)); };
export const qMir = (q) => [q[0], -q[1], -q[2], q[3]]; // mirror across the YZ plane (L <-> R)
export function qArc(from, to) { // shortest rotation taking direction `from` to `to`
  const a = norm(from), b = norm(to), d = dot(a, b);
  if (d > 0.999999) return [...QI];
  if (d < -0.999999) { let p = cross([1, 0, 0], a); if (len(p) < 1e-6) p = cross([0, 1, 0], a); return qAxis(p, 180); }
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], n = Math.hypot(...q);
  return q.map((x) => x / n);
}
export function qSlerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (d < 0) { d = -d; bb = b.map((x) => -x); }
  if (d > 0.9995) { const q = a.map((x, i) => x + (bb[i] - x) * t), n = Math.hypot(...q); return q.map((x) => x / n); }
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((x, i) => (Math.sin((1 - t) * th) * x + Math.sin(t * th) * bb[i]) / s);
}
const qn = (q) => { const n = Math.hypot(...q); return (q[3] < 0 ? q.map((x) => -x / n) : q.map((x) => x / n)); };

// ---------- loft helper: sections from world-space wishes ----------
// stations: [{t, w (half-width along the loft's side axis), h (half-width along `front`), n?, off: world offset of the
// section centre}] -> loft sections [t, rx, rz, n, ox, oz] (ox/oz are the offsets projected on the loft's own frame,
// which is y = axis, z = front (orthogonalised), x = y cross z: the same frame core/sdf.js builds)
export function loftFrame(from, to, front) {
  const y = norm(sub(to, from));
  let zp = sub(front, mul(y, dot(front, y)));
  if (len(zp) < 1e-3) zp = sub([0, 1, 0], mul(y, y[1]));
  const z = norm(zp), x = cross(y, z);
  return { x, y, z };
}
export function loftSections(from, to, front, stations) {
  const F = loftFrame(from, to, front);
  const out = stations.map((s) => { const o = s.off || [0, 0, 0]; return r4([clamp(s.t, 0, 1), Math.max(1e-3, s.w), Math.max(1e-3, s.h), s.n ?? 2, dot(o, F.x), dot(o, F.z)]); }).sort((a, b) => a[0] - b[0]);
  return out.filter((q, i) => i === 0 || q[0] > out[i - 1][0] + 1e-4);
}


// ---------- the builder ----------
// P: {
//   name, D (display length bill tip to tail tip), maxTris, detail,
//   body: {c:[y,z] centre, len, depth, width, pitch (deg, front up), prof?: [[t, halfW frac, halfH frac, oz frac]...]},
//   head: {c:[y,z], r:[half width, half height, half length], pitch (deg, bill up +), crown?: extra crown lift},
//   bill: {len, depth, width, kind: conical|thin|needle|dagger|hooked|decurved, curve (x oz), drop (deg down from the
//          head axis), at (fraction of head length forward of centre, default 0.85), color, lowerColor, tipColor},
//   neck: {r} (radius at the head), eye: {dir:[x,y,z] head-local, r, color}, crest?: {len, base, angle, thick},
//   tail: {len, width (half width at the tip), base (half width at the base), thick, droop (deg below the body axis),
//          fork (m deep notch), grad (0..1 rounded/graduated tip), at:[a,b] body coords of the base},
//   wing: {bend:[a,b] body coords (fractions of half len / half depth) of E, armLen, armH, handLen, handW, tipW,
//          tipIn (how close to the midline the tip lies, m), tipUp (m above the bend line at the tip), gap},
//   legs: {x (half spacing of the feet), z (feet under the body), tarsus, tarsusAngle, tibia, toe, hallux, toeR,
//          tarsusR, thigh:[rx,ry,rz] drumstick, band:{at, len}},
//   colors: {plumage, under, wing, tail, bill, leg, eye, ...}
// }
const panelTris = (P) => { const g = {}; for (const sd of ['L', 'R']) { g[`wing.${sd}`] = 500; g[`hand.${sd}`] = 500; for (let k = 1; k <= (P.air ? 0 : (P.wing.fans ?? 1)); k++) g[`fan${k}.${sd}`] = 500; } return g; };
const wingDetail = (P) => { const d = r4(P.wingDetail ?? Math.max(P.wing.thick * 0.85, (P.detail ?? P.D / 150))); const g = {}; for (const sd of ['L', 'R']) { g[`wing.${sd}`] = d; g[`hand.${sd}`] = d; for (let k = 1; k <= (P.air ? 0 : (P.wing.fans ?? 1)); k++) g[`fan${k}.${sd}`] = d; } g['band.L'] = g['band.R'] = r4(P.legs.tarsusR * 1.15); return g; };
export function songbird(P) {
  const ops = [];
  const O = (op) => { ops.push(op); return op; };
  const S = {};// landmarks
  // ---- body frame ----
  const p = P.body.pitch * DEG, u = [0, Math.sin(p), Math.cos(p)], v = [0, Math.cos(p), -Math.sin(p)], X = [1, 0, 0];
  const C = [0, P.body.c[0], P.body.c[1]], bl = P.body.len / 2, bd = P.body.depth / 2, bw = P.body.width / 2;
  const BP = (x, a, b) => add(C, add(mul(X, x), add(mul(u, a), mul(v, b)))); // body point: metres along X, u, v
  const BF = (x, a, b) => BP(x * bw, a * bl, b * bd); // body point in half-size fractions
  // torso profile: [t (0 rear .. 1 front), halfW, halfH, oz] fractions; shared by the loft and the wing offsets
  const prof = P.body.prof || [[0, 0.3, 0.26, 0.42], [0.14, 0.6, 0.55, 0.18], [0.4, 0.92, 0.88, 0.0], [0.62, 1, 1, -0.04], [0.82, 0.92, 0.9, 0.0], [0.97, 0.6, 0.62, 0.12], [1, 0.42, 0.45, 0.2]];
  const profAt = (t) => { // linear interpolation (good enough for the wing offsets)
    t = clamp(t, 0, 1); let i = 0; while (i < prof.length - 2 && t > prof[i + 1][0]) i++;
    const A = prof[i], B = prof[i + 1], k = (t - A[0]) / (B[0] - A[0] || 1);
    return [lerp(A[1], B[1], k) * bw, lerp(A[2], B[2], k) * bd, lerp(A[3], B[3], k) * bd];
  };
  // body half-width at body coords (a metres along u, b metres along v)
  const sideAt = (a, b) => { const [hw, hh, oz] = profAt(0.5 + a / (2 * bl)); const e = (b - oz) / hh; return Math.abs(e) >= 1 ? 0 : hw * Math.sqrt(1 - e * e); };
  S.body = { C, u, v, bl, bd, bw, BP, BF, sideAt, profAt };
  const rear = BP(0, -bl, 0), front = BP(0, bl, 0);

  // ---- head frame ----
  const hp = (P.head.pitch || 0) * DEG, hz = [0, Math.sin(hp), Math.cos(hp)], hy = [0, Math.cos(hp), -Math.sin(hp)];
  const Hc = [0, P.head.c[0], P.head.c[1]], [hw, hh, hl] = P.head.r;
  const HP = (x, y, z) => add(Hc, add(mul(X, x * hw), add(mul(hy, y * hh), mul(hz, z * hl)))); // head-local fractions
  S.head = { Hc, hw, hh, hl, hz, hy, HP, pitch: P.head.pitch || 0 };
  // bill
  const bdrop = (P.bill.drop || 0) * DEG, bdir = norm(add(mul(hz, Math.cos(bdrop)), mul(hy, -Math.sin(bdrop)))), bup = norm(cross(bdir, X)); // perpendicular to bdir in the vertical plane, pointing up
  const bBase = HP(0, P.bill.y ?? -0.12, P.bill.at ?? 0.78), bTip = add(bBase, mul(bdir, P.bill.len));
  S.bill = { base: bBase, tip: bTip, dir: bdir, up: bup };

  // ---- skeleton: template names, re-laid ----
  O({ op: 'new_skeleton', template: 'bird', params: { height: 1, neckBones: 2, tailBones: 2 } });
  const J = {}; // joint positions (L side)
  J.hips = [BP(0, -bl * 0.55, bd * 0.12), C];
  J.chest = [C, BP(0, bl * 0.62, bd * 0.38)];
  const headJ = HP(0, -0.25, -0.55); // where the neck meets the skull (back, low)
  J.neck_1 = [J.chest[1], lerp3(J.chest[1], headJ, 0.5)];
  J.neck_2 = [J.neck_1[1], headJ];
  J.head = [headJ, bBase];
  J.jaw = [HP(0, -0.42, 0.25), add(bBase, add(mul(bdir, Math.min(P.bill.len * 0.45, hl * 0.6)), mul(bup, -P.bill.depth * 0.25)))];
  // tail
  const tBase = P.tail.at ? BF(0, P.tail.at[0], P.tail.at[1]) : BF(0, -0.92, 0.28);
  if (P.tail.angle != null) P.tail.droop = P.tail.angle - P.body.pitch; // tail.angle: degrees below the horizontal (world)
  const tdr = (P.tail.droop || 0) * DEG, tdir = norm(add(mul(u, -Math.cos(tdr)), mul(v, -Math.sin(tdr))));
  const tTip = add(tBase, mul(tdir, P.tail.len));
  J.tail_1 = [tBase, add(tBase, mul(tdir, P.tail.len * 0.3))];
  J.tail_2 = [J.tail_1[1], tTip];
  S.tail = { base: tBase, tip: tTip, dir: tdir, droop: P.tail.droop || 0 };
  // legs (L): F foot point (toes bone head) on the ground, A ankle (heel), K knee (inside the body), H hip
  const LG = P.legs, toeR = LG.toeR;
  let F = [LG.x, toeR, LG.z], ta = LG.tarsusAngle * DEG;
  let A = add(F, mul([0, Math.cos(ta), -Math.sin(ta)], LG.tarsus));
  const H = BF(0.42, LG.hipA ?? -0.08, LG.hipB ?? -0.3);
  if (P.air) { // an aircraft: the legs tucked up under the belly feathers, toes curled forward
    A = BF(0.42, 0.0, -0.78); F = add(A, mul(norm(add(mul(v, -0.55), mul(u, 0.85))), LG.tarsus));
  }
  const dHA = len(sub(A, H)), la = dHA * (LG.thighK ?? 0.52), lb = dHA * (LG.shinK ?? 0.72);
  const K = knee(H, A, la, lb);
  J['upperLeg.L'] = [H, K]; J['lowerLeg.L'] = [K, A]; J['foot.L'] = [A, F]; J['toes.L'] = [F, add(F, P.air ? mul(u, LG.toe * 0.45) : [0, 0, LG.toe * 0.45])];
  S.legs = { F, A, K, H, la, lb, lc: LG.tarsus };
  // wings (L): E bend (hinge front), W wrist, Sh shoulder (inside); arm panel back along the hinge line
  const W_ = P.wing, Ea = W_.bend[0] * bl, Eb = W_.bend[1] * bd;
  if (P.air) { // open wings in bind: shoulder -> elbow -> wrist out along X, the hand blade swept back a little
    const Sh = BP(bw * 0.45, Ea, Eb), E = add(Sh, [W_.armSpan * 0.45, 0, 0]), Wr = add(E, [W_.armSpan * 0.55, 0, 0]);
    const sw = (W_.sweep ?? 12) * DEG, tip = add(Wr, add(mul([1, 0, 0], W_.handLen * Math.cos(sw)), mul(u, -W_.handLen * Math.sin(sw))));
    J['wing_1.L'] = [Sh, E]; J['wing_2.L'] = [E, Wr]; J['wing_3.L'] = [Wr, tip];
    S.wing = { E, W: Wr, Sh, tip, air: true };
  } else {
  // auto tilt: the folded wing lies tangent to the body side at the middle of the arm panel (on the upper flank the
  // side faces up and out, so the wings make a roof over the back seen from behind: negative tilt = bottom outward)
  if (W_.tilt == null) {
    const am = Ea - W_.armLen * 0.35, bm = Eb - W_.armH * 0.5, dl = 0.02 * bd;
    W_._tilt = Math.atan((sideAt(am, bm + dl) - sideAt(am, bm - dl)) / (2 * dl)) / DEG + (W_.tiltAdd ?? 0);
  }
  const E0 = BP(0, Ea, Eb), dn0 = wingFrame(P, { body: { v } }, 1).dn;
  // E: the hinge, placed so the panel's middle touches the flank
  const midB = Eb + dot(dn0, v) * W_.armH * 0.5, midX = sideAt(Ea - W_.armLen * 0.2, midB) + (W_.gap ?? 0.012) + W_.thick * 2.2;
  const E = add(E0, [midX - dn0[0] * W_.armH * 0.5, 0, 0]);
  const Wr = add(E, mul(wingFrame(P, { body: { v } }, 1).dn, W_.armH * 0.92));
  const Sh = BP(bw * 0.35, Ea - 0.02 * bl, Eb - 0.05 * bd);
  const hingeDir = u.map((x) => -x); // the arm panel's top edge runs straight back along the body
  // the folded wing tip rides on the rump / upper tail: lift it to sit just above the tail there
  const aTip = Ea - W_.handLen * 0.995, aB = dot(sub(tBase, C), u), sT = (aTip - aB) / dot(tdir, u);
  let wTipB = Eb - W_.armH * 0.92 + (W_.tipUp || 0);
  if (sT > 0) wTipB = Math.max(wTipB, dot(sub(add(tBase, mul(tdir, sT)), C), v) + P.tail.thick * 1.5 + W_.thick * 1.3 + (W_.tipUp || 0));
  const handTip = BP(W_.tipIn, aTip, wTipB);
  J['wing_1.L'] = [Sh, E]; J['wing_2.L'] = [E, Wr]; J['wing_3.L'] = [Wr, handTip];
  S.wing = { E, W: Wr, Sh, hingeDir, tip: handTip };
  }
  // optional crest bone
  const order = ['hips', 'chest', 'neck_1', 'neck_2', 'head', 'jaw', 'wing_1.L', 'wing_2.L', 'wing_3.L', 'upperLeg.L', 'lowerLeg.L', 'foot.L', 'toes.L', 'tail_1', 'tail_2'];
  for (const n of order) {
    const [h, t] = J[n];
    const ms = n.endsWith('.L') ? [[n, h, t], [n.replace('.L', '.R'), mirX(h), mirX(t)]] : [[n, h, t]];
    for (const [nm, hh2, tt] of ms) { O({ op: 'move_joint', bone: nm, end: 'head', to: r4(hh2) }); O({ op: 'move_joint', bone: nm, end: 'tail', to: r4(tt) }); }
  }
  if (P.crest) {
    const cb = HP(0, P.crest.y ?? 0.78, P.crest.z ?? 0.1), ca = (P.crest.angle ?? 35) * DEG;
    const cdir = norm(add(mul(hy, Math.cos(ca)), mul(hz, -Math.sin(ca))));
    J.crest = [cb, add(cb, mul(cdir, P.crest.len))];
    O({ op: 'add_bone', name: 'crest', parent: 'head', head: r4(J.crest[0]), tail: r4(J.crest[1]), role: 'antenna' });
    S.crest = { base: cb, dir: cdir, tip: J.crest[1] };
  }
  O({ op: 'add_control', name: 'muzzle', parent: 'head', at: r4(bTip) });
  if (P.throat) { // a leaf bone under the chin: the gular pouch that bulges when a jay swallows acorns
    const t0 = HP(0, -0.7, 0.1), t1 = HP(0, -0.95, -0.35);
    O({ op: 'add_bone', name: 'throat', parent: 'head', head: r4(t0), tail: r4(t1), role: 'jaw' });
    S.throat = { head: t0, tail: t1 };
  }
  // the inner primaries / outer secondaries fan: folded under the hand panel, it spreads half as far as the hand, so
  // the open wing has a real chord at the wrist (a folded wing is much shallower than an open one)
  const nFan = P.air ? 0 : (P.wing.fans ?? 1);
  for (let k = 1; k <= nFan; k++) O({ op: 'add_bone', name: `wing_fan${k}.L`, parent: 'wing_3.L', head: r4(S.wing.W), tail: r4(lerp3(S.wing.W, S.wing.tip, 0.7)), role: 'wing_3', mirror: true });

  // The folded panels ride LEAF bones (wing_arm under wing_2, wing_hand under wing_3; the fans are leaves already):
  // only a leaf bone may be scaled in a clip, and the open wing is the folded one scaled about the bend and the wrist
  // (with the wrist moved out to match), so the open wing length does not depend on what fits on the body side.
  if (!P.air) {
    O({ op: 'add_bone', name: 'wing_arm.L', parent: 'wing_2.L', head: r4(S.wing.E), tail: r4(lerp3(S.wing.E, S.wing.W, 0.6)), role: 'wing_2', mirror: true });
    O({ op: 'add_bone', name: 'wing_hand.L', parent: 'wing_3.L', head: r4(S.wing.W), tail: r4(lerp3(S.wing.W, S.wing.tip, 0.5)), role: 'wing_3', mirror: true });
  }

  // ---- settings + materials ----
  const C0 = P.colors;
  O({ op: 'settings', maxTris: P.maxTris ?? 7400, detail: P.detail ?? r4(P.D / 150), ownership: 5, reach: 3,
    groupDetail: { legs: r4(P.legDetail ?? LG.tarsusR * 0.7), ...wingDetail(P), bill: r4(P.billDetail ?? Math.max(0.004, Math.min(P.bill.depth, P.bill.width) * 0.09)), jaw: r4(P.billDetail ?? Math.max(0.004, Math.min(P.bill.depth, P.bill.width) * 0.09)), eyes: r4(P.eye.r * 0.22), ...(P.groupDetail || {}) },
    groupTris: { legs: P.legTris ?? 1150, body: 2950, eyes: 280, ...panelTris(P), ...(P.groupTris || {}) } });
  O({ op: 'add_material', name: 'bird_plumage', base: 'matte', rough: 0.92 });
  O({ op: 'add_material', name: 'bird_sheen', base: 'matte', rough: 0.55, metal: 0.15 });
  O({ op: 'add_material', name: 'bird_irid', base: 'gloss', rough: 0.3, metal: 0.45 });
  O({ op: 'add_material', name: 'bird_bill', base: 'bone', rough: 0.42 });
  O({ op: 'add_material', name: 'bird_eye', base: 'gloss', rough: 0.04 });
  O({ op: 'add_material', name: 'bird_leg', base: 'skin', rough: 0.6 });
  O({ op: 'add_material', name: 'bird_signal', base: 'paint', rough: 0.5 });
  const PL = (o) => ({ material: P.plumageMaterial ?? 'bird_plumage', ...o });
  // remove the template's starter shapes (new_skeleton without flesh has none, but be safe on re-layout)
  // ---- body group ----
  O({ op: 'add_shape', id: 'torso', kind: 'loft', from: r4(rear), to: r4(front), front: r4(v), bones: ['hips', 'chest'],
    sections: loftSections(rear, front, v, prof.map(([t, w, h, oz]) => ({ t, w: w * bw, h: h * bd, n: 2, off: mul(v, oz * bd) }))), rounding: r4(bd * 0.2), blend: r4(bd * 0.25), ...PL({ color: C0.plumage }) });
  // breast: a full round chest under the neck
  const br = P.body.breast || [0.82, 0.62, 0.55];
  O({ op: 'add_shape', id: 'breast', kind: 'ellipsoid', center: r4(BF(0, 0.5, -0.12)), radii: r4([bw * br[0], bd * br[1], bl * br[2]]), rotation: [r4(-P.body.pitch), 0, 0], bone: 'chest', blend: r4(bd * 0.35), ...PL({ color: C0.under }) });
  // neck: short and thick, buried in feathers
  const nr = P.neck?.r ?? hh * 0.78;
  O({ op: 'add_shape', id: 'neck_a', kind: 'capsule', from: r4(J.neck_1[0]), to: r4(J.neck_1[1]), radius: r4([nr * 1.25, nr * 1.05]), bone: 'neck_1', blend: r4(nr * 0.7), ...PL({ color: C0.plumage }) });
  O({ op: 'add_shape', id: 'neck_b', kind: 'capsule', from: r4(J.neck_2[0]), to: r4(lerp3(J.neck_2[1], Hc, 0.5)), radius: r4([nr * 1.05, nr * 0.95]), bone: 'neck_2', blend: r4(nr * 0.6), ...PL({ color: C0.plumage }) });
  // head: the skull ellipsoid, a forehead rising to the bill, full cheeks
  O({ op: 'add_shape', id: 'head', kind: 'ellipsoid', center: r4(Hc), radii: r4([hw, hh, hl]), rotation: [r4(-P.head.pitch || 0), 0, 0], bone: 'head', blend: r4(hh * 0.3), ...PL({ color: C0.head ?? C0.plumage }) });
  const fh = P.head.forehead ?? [0.62, 0.55, 0.5];
  O({ op: 'add_shape', id: 'forehead', kind: 'ellipsoid', center: r4(HP(0, 0.05, 0.42)), radii: r4([hw * fh[0], hh * fh[1], hl * fh[2]]), rotation: [r4(-(P.head.pitch || 0) - 12), 0, 0], bone: 'head', blend: r4(hh * 0.35), ...PL({ color: C0.head ?? C0.plumage }) });
  O({ op: 'add_shape', id: 'chin', kind: 'ellipsoid', center: r4(HP(0, -0.45, 0.35)), radii: r4([hw * 0.55, hh * 0.45, hl * 0.5]), rotation: [r4(-(P.head.pitch || 0)), 0, 0], bone: 'head', blend: r4(hh * 0.3), ...PL({ color: C0.throat ?? C0.under }) });
  if (P.throat) O({ op: 'add_shape', id: 'gular', kind: 'ellipsoid', center: r4(lerp3(S.throat.head, S.throat.tail, 0.5)), radii: r4([hw * 0.55, hh * 0.32, hl * 0.42]), rotation: [r4(-(P.head.pitch || 0) + 20), 0, 0], bone: 'throat', blend: r4(hh * 0.35), ...PL({ color: C0.throat ?? C0.under }) });
  if (P.crest) {
    const cr = P.crest;
    const base = S.crest.base, tip = S.crest.tip;
    O({ op: 'add_shape', id: 'crest', kind: 'loft', from: r4(add(base, mul(S.crest.dir, -cr.len * 0.25))), to: r4(tip), front: r4(hz), bone: 'crest',
      sections: loftSections(base, tip, hz, [{ t: 0, w: cr.thick, h: cr.base }, { t: 0.35, w: cr.thick * 0.9, h: cr.base * 0.85, off: mul(hz, -cr.base * 0.15) }, { t: 0.75, w: cr.thick * 0.6, h: cr.base * 0.45, off: mul(hz, -cr.base * 0.35) }, { t: 1, w: cr.thick * 0.25, h: cr.base * 0.12, off: mul(hz, -cr.base * 0.5) }]),
      blend: r4(cr.base * 0.6), ...PL({ color: cr.color ?? C0.head ?? C0.plumage }) });
  }
  // tail: a flat loft, narrow at the base, fanning to the tip; undertail coverts under it
  const T_ = P.tail, tup = norm(cross(cross(tdir, v), tdir)).map((x) => x); // normal: the tail's upper side
  const tUp = dot(tup, v) < 0 ? tup.map((x) => -x) : tup;
  const g = T_.grad ?? 0, tw = T_.width, tbw = T_.base ?? tw * 0.55;
  let tst;
  if (T_.tip) { // a flat feather fan, full thickness to the end (no needle tip), its outline per species
    const th0 = T_.thick, TIPS = {
      square: [[0.62, 1, 1], [0.94, 1, 1], [1, 0.9, 0.95]],
      notched: [[0.62, 1, 1], [0.94, 1, 1], [1, 0.94, 0.95]],
      rounded: [[0.6, 1, 1], [0.84, 0.94, 1], [0.94, 0.74, 0.95], [1, 0.4, 0.9]],
      graduated: [[0.55, 1, 1], [0.76, 0.95, 1], [0.9, 0.78, 0.95], [0.97, 0.52, 0.92], [1, 0.26, 0.88]],
      pointed: [[0.5, 1, 1], [0.76, 0.82, 1], [0.92, 0.48, 1], [1, 0.16, 0.95]],
      wedge: [[0.42, 1, 1], [0.66, 0.68, 1], [0.86, 0.34, 1], [1, 0.05, 0.95]], // a diamond: the Wedge-tailed Eagle
    };
    tst = [{ t: 0, w: tbw * 0.8, h: th0 * 1.5 }, { t: 0.15, w: tbw, h: th0 * 1.2 }, { t: 0.38, w: lerp(tbw, tw, 0.75), h: th0 }]
      .concat((TIPS[T_.tip] || TIPS.square).map(([t, w, h]) => ({ t, w: tw * w, h: th0 * h })));
  } else {
    tst = [{ t: 0, w: tbw * 0.8, h: T_.thick * 1.6 }, { t: 0.18, w: tbw, h: T_.thick * 1.2 }, { t: 0.5, w: lerp(tbw, tw, 0.65), h: T_.thick }, { t: Math.max(0.55, 1 - g * 0.45), w: tw, h: T_.thick * 0.85 }];
    if (g > 0) tst.push({ t: 1 - g * 0.18, w: tw * (1 - g * 0.35), h: T_.thick * 0.8 }, { t: 1, w: tw * (1 - g * 0.8), h: T_.thick * 0.7 });
    else tst.push({ t: 1, w: tw, h: T_.thick * 0.75 });
  }
  O({ op: 'add_shape', id: 'tail', kind: 'loft', from: r4(tBase), to: r4(tTip), front: r4(tUp), bones: ['tail_1', 'tail_2'], sections: loftSections(tBase, tTip, tUp, tst), rounding: r4(T_.thick * (T_.tip ? 0.8 : 0.5)), blend: r4(T_.thick * 1.2), ...PL({ color: C0.tail ?? C0.plumage }) });
  if (T_.fork) O({ op: 'add_shape', id: 'tail_fork', kind: 'ellipsoid', mode: 'subtract', center: r4(add(tTip, mul(tdir, T_.fork * 0.25))), radii: r4([tw * 0.42, T_.thick * 6, T_.fork * 1.25]), rotation: [r4(-P.body.pitch + (T_.droop || 0)), 0, 0], blend: r4(T_.thick * 0.6), bone: 'tail_2' });
  O({ op: 'add_shape', id: 'undertail', kind: 'ellipsoid', center: r4(add(add(tBase, mul(tdir, P.tail.len * 0.12)), mul(tUp, -T_.thick * 2.2))), radii: r4([tbw * 0.85, T_.thick * 2.4, P.tail.len * 0.2]), rotation: [r4(-P.body.pitch + (T_.droop || 0)), 0, 0], bone: 'tail_1', blend: r4(T_.thick * 2), ...PL({ color: C0.undertail ?? C0.under }) });
  O({ op: 'add_shape', id: 'rump', kind: 'ellipsoid', center: r4(add(tBase, mul(tUp, T_.thick * 1.2))), radii: r4([tbw * 1.1, T_.thick * 2.4, P.tail.len * 0.2]), rotation: [r4(-P.body.pitch + (T_.droop || 0) * 0.5), 0, 0], bone: 'hips', blend: r4(T_.thick * 2.5), ...PL({ color: C0.rump ?? C0.plumage }) });
  // the lower belly: a round fluffy underside between the legs
  O({ op: 'add_shape', id: 'belly', kind: 'ellipsoid', center: r4(BF(0, -0.05, -0.45)), radii: r4([bw * 0.8, bd * 0.55, bl * 0.55]), rotation: [r4(-P.body.pitch), 0, 0], bone: 'hips', blend: r4(bd * 0.35), ...PL({ color: C0.under }) });
  // the feathered tibia (lowerLeg): from inside the belly down to the heel, so the leg stays joined to the body when
  // it straightens (hop take-off, run)
  for (const [sd, sx] of SIDES) {
    const k0 = sx > 0 ? K : mirX(K), a0 = sx > 0 ? A : mirX(A), tr = LG.tarsusR;
    O({ op: 'add_shape', id: `tibia.${sd}`, kind: 'capsule', from: r4(lerp3(k0, a0, LG.tibiaFrom ?? 0.3)), to: r4(lerp3(k0, a0, LG.tibiaTo ?? 0.9)), radius: r4([tr * (LG.tibiaR ?? 2.6), tr * 1.5]), bone: `lowerLeg.${sd}`, group: 'tibia', blend: r4(tr * 1.5), ...PL({ color: C0.thigh ?? C0.flank ?? C0.under }) });
  }
  // feathered drumsticks (lowerLeg) blending into the belly
  if (LG.thigh) for (const [sd, sx] of SIDES) {
    const k = [J['lowerLeg.L'][0], J['lowerLeg.L'][1]].map((q) => (sx > 0 ? q : mirX(q)));
    const th = LG.thigh;
    O({ op: 'add_shape', id: `thigh.${sd}`, kind: 'ellipsoid', center: r4(lerp3(k[0], k[1], LG.thighAt ?? 0.3)), radii: r4(th), rotation: [r4(-Math.atan2(k[1][2] - k[0][2], k[0][1] - k[1][1]) / DEG), 0, 0], bone: `lowerLeg.${sd}`, blend: r4(th[1] * 0.6), ...PL({ color: C0.thigh ?? C0.flank ?? C0.under }) });
  }
  // scapulars: the back feathers that overlap the top edge of the folded wing (closes the gap between back and wing)
  if (!P.air) {
    const sc = P.wing.scap ?? 1, E = S.wing.E;
    for (const [sd, sx] of SIDES) {
      const c = add(E, add(mul(u, -P.wing.armLen * 0.38), add(mul(v, -P.wing.thick * 1.5), [-(P.wing.thick * 2.5 + 0.02 * sc), 0, 0])));
      O({ op: 'add_shape', id: `scapular.${sd}`, kind: 'ellipsoid', center: r4(sx > 0 ? c : mirX(c)), radii: r4([0.055 * sc * P.D / 1.9, 0.06 * sc * P.D / 1.9, P.wing.armLen * 0.5]), rotation: [r4(-P.body.pitch), 0, 0], bone: 'chest', blend: r4(0.05 * P.D / 1.9), ...PL({ color: C0.scapular ?? C0.plumage }) });
    }
  }
  // ---- eyes ----
  const er = P.eye.r, ed = norm(P.eye.dir);
  const eyeDirW = norm(add(mul(X, ed[0] * hw), add(mul(hy, ed[1] * hh), mul(hz, ed[2] * hl))));
  const eyeSurf = surfaceHit(ops, Hc, eyeDirW, { maxT: 2 * Math.max(hw, hh, hl) });
  const eyeC = add(eyeSurf, mul(eyeDirW, -er * (P.eye.inset ?? 0.5)));
  for (const [sd, sx] of SIDES) {
    const c = sx > 0 ? eyeC : mirX(eyeC);
    O({ op: 'add_shape', id: `eye.${sd}`, kind: 'sphere', center: r4(c), radius: r4(er), bone: 'head', group: 'eyes', color: P.eye.color ?? '#0b0a09', material: 'bird_eye', blend: r4(er * 0.1) });
    // catchlight: a small bright fleck up-front on the cornea
    const n = norm(add(mul(X, sx * 0.75), add(mul(hy, 0.45), mul(hz, 0.5))));
    O({ op: 'add_shape', id: `eyelight.${sd}`, kind: 'sphere', center: r4(add(c, mul(n, er * 0.93))), radius: r4(er * 0.13), bone: 'head', group: 'eyes', color: '#f4f6f8', material: 'bird_eye', blend: r4(er * 0.06) });
    if (sd === 'L') S.eye = { c, r: er };
  }
  // ---- bill (upper on head, lower on jaw; own groups: keratin, not feathers) ----
  billShapes(O, P, S);
  // ---- legs, toes, bands (own groups) ----
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q));
    const a = m(A), f = m(F), tr = LG.tarsusR;
    O({ op: 'add_shape', id: `tarsus.${sd}`, kind: 'capsule', from: r4(add(a, mul(norm(sub(a, f)), tr * 1.5))), to: r4(f), radius: r4([tr * 1.15, tr]), bone: `foot.${sd}`, group: 'legs', color: C0.leg, material: 'bird_leg', blend: r4(tr * 0.5) });
    // heel joint knob, toes (three forward splayed, the hallux back), claws
    O({ op: 'add_shape', id: `heel.${sd}`, kind: 'sphere', center: r4(a), radius: r4(tr * 1.35), bone: `foot.${sd}`, group: 'legs', color: C0.leg, material: 'bird_leg', blend: r4(tr * 0.6) });
    const toes = LG.toeSet ? LG.toeSet.map(([deg, k]) => [deg, LG.toe * k]) : [[-24, LG.toe * 0.82], [0, LG.toe], [24, LG.toe * 0.85], [180, LG.hallux]];
    toes.forEach(([deg, L], i) => {
      const d = [sx * Math.sin(deg * DEG), 0, Math.cos(deg * DEG)], tip = add(f, mul(d, L)), tr2 = LG.toeR;
      const tipP = [tip[0], tr2 * 0.75, tip[2]];
      O({ op: 'add_shape', id: `toe${i}.${sd}`, kind: 'capsule', from: r4(f), to: r4(tipP), radius: r4([tr2 * 1.1, tr2 * 0.8]), bone: `toes.${sd}`, group: 'legs', color: C0.leg, material: 'bird_leg', blend: r4(tr2 * 0.6) });
      const clawTip = add(tipP, add(mul(d, L * 0.22), [0, -tr2 * 0.42, 0]));
      O({ op: 'add_shape', id: `claw${i}.${sd}`, kind: 'cone', from: r4(add(tipP, mul(d, -tr2 * 0.3))), to: r4(clawTip), radius: r4(tr2 * 0.85), tipRadius: r4(Math.max(tr2 * 0.46, (P.legDetail ?? LG.tarsusR * 0.7) * 0.8)), bone: `toes.${sd}`, group: 'legs', color: C0.claw ?? '#26221f', material: 'bird_bill', blend: r4(tr2 * 0.2) });
    });
    // the team-colour leg band: a short tube round the tarsus (white vertex colour: the game tints bird_signal)
    const bd0 = LG.band?.at ?? 0.38, bl0 = LG.band?.len ?? 0.32, td = norm(sub(f, a));
    const b0 = add(a, mul(td, LG.tarsus * bd0)), b1 = add(a, mul(td, LG.tarsus * (bd0 + bl0)));
    O({ op: 'add_shape', id: `band.${sd}`, kind: 'cylinder', rigid: true, from: r4(b0), to: r4(b1), radius: r4(tr * (LG.band?.r ?? 1.55)), rounding: r4(tr * 0.25), bone: `foot.${sd}`, group: `band.${sd}`, color: '#ffffff', material: 'bird_signal' });
  }
  // ---- folded wings (own groups per side) ----
  if (P.air) airWingShapes(O, P, S); else wingShapes(O, P, S);
  // the rigid wing panels and bands nest in each other and in the body on purpose (patterns: allow_overlap only
  // looks names up when there is no *)
  O({ op: 'allow_overlap', a: 'wing.*', b: 'hand.*', why: 'folded wing: the arm panel lies over the primaries' });
  O({ op: 'allow_overlap', a: 'fan*', b: 'hand.*', why: 'inner primaries stacked under the outer primaries' });
  O({ op: 'allow_overlap', a: 'fan*', b: 'wing.*', why: 'inner primaries under the arm panel' });
  O({ op: 'allow_overlap', a: 'fan*', b: 'fan*', why: 'stacked primaries' });
  O({ op: 'allow_overlap', a: '*.L*', b: '*.R*', why: 'left and right wings meet over the back on the upstroke and cross over the tail when folded' });
  // the thigh (upperLeg) carries no flesh of its own: keep the belly skin off it so a swinging leg does not drag it
  if (!P.air) O({ op: 'weight_edit', mode: 'remove', bone: 'upperLeg.L', center: r4(S.legs.H), radius: r4(bd * 0.9), amount: 0.85, mirror: true });
  // marks the gen adds (paint)
  const B = { P, S, ops, O, J, marks: [], warnings: [] };
  B.boneList = () => replay(ops).state.bones;
  return B;
}

// the real surface of a flesh group (the blended SDF of its shapes so far): first crossing from `from` along `dir`
export function surfaceHit(ops, from, dir, { group = 'body', maxT = 1 } = {}) {
  const st = replay(ops).state;
  const shapes = st.shapes.filter((x) => (x.group || 'body') === group && x.mode !== 'paint').map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] }));
  const f = makeField(shapes), d = norm(dir);
  let lo = 0, hi = maxT;
  if (f(from) > 0) return from;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(add(from, mul(d, m))) < 0) lo = m; else hi = m; }
  return add(from, mul(d, (lo + hi) / 2));
}
// One flesh group's field built ONCE for many queries (RF-176): surfaceOf(ops, group) -> {hit(from, dir, {maxT}), snap(p),
// normal(p), field}. hit/snap work like surfaceHit / snapToSurface but do not replay the ops per call (a building or a
// bird placing dozens of studs, eyes or feathers). The field is cached per ops list and group, and rebuilt when ops
// grow or change length; pass {fresh:true} after editing an op in place.
const SURF = new WeakMap();
export function surfaceOf(ops, group = 'body', { fresh = false } = {}) {
  let per = SURF.get(ops);
  if (!per || per.n !== ops.length || per.last !== ops[ops.length - 1] || fresh) SURF.set(ops, (per = { n: ops.length, last: ops[ops.length - 1], groups: new Map() }));
  if (per.groups.has(group)) return per.groups.get(group);
  const st = replay(ops).state;
  const shapes = st.shapes.filter((x) => (x.group || 'body') === group && x.mode !== 'paint').map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] }));
  if (!shapes.length) { const have = [...new Set(st.shapes.map((x) => x.group || 'body'))]; throw new Error(`surfaceOf: no flesh group '${group}' (groups: ${have.join(', ') || 'none'})`); }
  const f = makeField(shapes), h = 1e-3;
  const grad = (q) => norm([f(add(q, [h, 0, 0])) - f(add(q, [-h, 0, 0])), f(add(q, [0, h, 0])) - f(add(q, [0, -h, 0])), f(add(q, [0, 0, h])) - f(add(q, [0, 0, -h]))]);
  const S = {
    field: f,
    // first crossing from `from` (inside) along dir; from itself when it is already outside
    hit(from, dir, { maxT = 1 } = {}) {
      const d = norm(dir); let lo = 0, hi = maxT;
      if (f(from) > 0) return from;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(add(from, mul(d, m))) < 0) lo = m; else hi = m; }
      return add(from, mul(d, (lo + hi) / 2));
    },
    // the nearest surface point (Newton steps along the gradient)
    snap(p) { let q = [...p]; for (let i = 0; i < 12; i++) { const d = f(q); q = sub(q, mul(grad(q), d)); if (Math.abs(d) < 1e-4) break; } return q; },
    // the outward unit normal at (or near) p
    normal: (p) => grad(p),
  };
  per.groups.set(group, S);
  return S;
}
// the nearest point on a flesh group's real surface (Newton steps along the SDF gradient)
export function snapToSurface(ops, p, { group = 'body' } = {}) {
  const st = replay(ops).state;
  const shapes = st.shapes.filter((x) => (x.group || 'body') === group && x.mode !== 'paint').map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] }));
  const f = makeField(shapes), h = 1e-3;
  let q = [...p];
  for (let i = 0; i < 12; i++) {
    const d = f(q), g = norm([f(add(q, [h, 0, 0])) - f(add(q, [-h, 0, 0])), f(add(q, [0, h, 0])) - f(add(q, [0, -h, 0])), f(add(q, [0, 0, h])) - f(add(q, [0, 0, -h]))]);
    q = sub(q, mul(g, d));
    if (Math.abs(d) < 1e-4) break;
  }
  return q;
}
// 2-bone IK: knee from hip H to ankle A with lengths a, b, bending toward +Z (forward)
export function knee(H, A, a, b, fwd = [0, 0, 1]) {
  const dv = sub(A, H), d = Math.min(len(dv), (a + b) * 0.9999), e = norm(dv);
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), s = Math.sqrt(1 - c * c);
  const n = norm(sub(fwd, mul(e, dot(fwd, e))));
  return add(H, add(mul(e, a * c), mul(n, a * s)));
}
// point on an ellipsoid surface (radii) in direction dir, pulled in by inset
export function onEllipsoid(radii, dir, inset = 0) {
  const [a, b, c] = radii, t = 1 / Math.hypot(dir[0] / a, dir[1] / b, dir[2] / c), n = Math.hypot(...dir);
  return dir.map((d) => d * t - (d / n) * inset);
}

// bill kinds: stations [t, width frac, depth frac, oz frac (of the base depth, + up)]
export const BILLS = {
  conical: [[0, 1, 1, 0], [0.3, 0.86, 0.84, -0.02], [0.62, 0.58, 0.56, -0.07], [0.88, 0.26, 0.26, -0.14], [1, 0.07, 0.07, -0.2]],
  thin: [[0, 1, 1, 0], [0.3, 0.7, 0.66, -0.02], [0.7, 0.42, 0.4, -0.05], [0.92, 0.2, 0.2, -0.08], [1, 0.07, 0.07, -0.1]],
  needle: [[0, 1, 1, 0], [0.12, 0.55, 0.6, 0], [0.4, 0.38, 0.4, 0], [0.85, 0.3, 0.3, -0.02], [1, 0.12, 0.12, -0.04]],
  dagger: [[0, 1, 1, 0], [0.3, 0.78, 0.8, 0], [0.7, 0.44, 0.46, -0.02], [0.93, 0.15, 0.15, -0.03], [1, 0.04, 0.04, -0.03]],
  decurved: [[0, 1, 1, 0], [0.3, 0.74, 0.76, -0.03], [0.65, 0.46, 0.46, -0.14], [0.9, 0.22, 0.22, -0.3], [1, 0.06, 0.06, -0.38]],
  hooked: [[0, 1, 1, 0], [0.35, 0.8, 0.86, 0.06], [0.68, 0.55, 0.66, 0.02], [0.86, 0.34, 0.5, -0.35], [1, 0.08, 0.12, -0.95]],
};
function billShapes(O, P, S) {
  const B_ = P.bill, st = BILLS[B_.kind || 'thin'], cur = B_.curve ?? 1, base = S.bill.base, dir = S.bill.dir, up = S.bill.up;
  const hd = B_.depth / 2, hw = B_.width / 2;
  // upper mandible: a bit deeper than half, its centre above the gape line; reaches the tip (it overhangs the lower)
  const back = add(base, mul(dir, -B_.len * 0.12)); // tuck the base into the feathers
  const tip = S.bill.tip;
  const up_ = st.map(([t, w, d, oz]) => ({ t, w: hw * w, h: hd * d * 0.68, off: mul(up, hd * (0.32 * d + oz * cur * 2 * 1)) }));
  O({ op: 'add_shape', id: 'bill_upper', kind: 'loft', from: r4(back), to: r4(tip), front: r4(up), bone: 'head', group: 'bill', sections: loftSections(back, tip, up, up_.map((s) => ({ ...s, t: (s.t * B_.len + B_.len * 0.12) / (B_.len * 1.12) })).concat([{ t: 0, w: hw * 1.02, h: hd * 0.64, off: mul(up, hd * 0.36) }])), color: B_.color, material: 'bird_bill', blend: r4(hd * 0.2) });
  // lower mandible on the jaw: shorter, under the upper
  const ltip = add(base, add(mul(dir, B_.len * (B_.lowerLen ?? 0.93)), mul(up, hd * (st.at(-2)[3] * cur * 2 - 0.05))));
  const lo = st.map(([t, w, d, oz]) => ({ t, w: hw * w * 0.95, h: hd * d * 0.56, off: mul(up, hd * (-0.4 * d + oz * cur * 1.6)) }));
  O({ op: 'add_shape', id: 'bill_lower', kind: 'loft', from: r4(back), to: r4(ltip), front: r4(up), bone: 'jaw', group: 'jaw', sections: loftSections(back, ltip, up, lo.map((s) => ({ ...s, t: (s.t * B_.len + B_.len * 0.12) / (B_.len * 1.05) }))), color: B_.lowerColor ?? B_.color, material: 'bird_bill', blend: r4(hd * 0.2) });
  if (B_.tipColor) O({ op: 'add_shape', id: 'bill_tip', kind: 'sphere', mode: 'paint', group: 'bill', center: r4(tip), radius: r4(B_.len * 0.3), color: B_.tipColor, blend: r4(B_.len * 0.1) });
}

// open (aircraft) wings: an inner panel on wing_2 (shoulder to wrist) and a long pointed hand blade on wing_3, both
// lying in the body's horizontal plane (normal v), chord back along -u
function airWingShapes(O, P, S) {
  const W_ = P.wing, { u, v } = S.body, th = W_.thick;
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q)), back = u.map((x) => -x);
    const sh = m(add(S.wing.Sh, [-0.02, 0, 0])), wr = m(S.wing.W), tip = m(S.wing.tip);
    const inner = [{ t: 0, w: th, h: W_.armChord * 0.5, off: mul(back, W_.armChord * 0.42) }, { t: 1, w: th, h: W_.armChord * 0.48, off: mul(back, W_.armChord * 0.4) }];
    O({ op: 'add_shape', id: `arm.${sd}`, kind: 'loft', rigid: true, from: r4(sh), to: r4(wr), front: r4(back), bone: `wing_2.${sd}`, group: `wing.${sd}`, sections: loftSections(sh, wr, back, inner), rounding: r4(th * 0.8), color: P.colors.wing, material: P.wingMaterial ?? 'bird_plumage', blend: r4(th) });
    const hs = [0, 0.3, 0.65, 0.9, 1].map((t, i) => { const c = [W_.armChord * 0.48, W_.handChord, W_.handChord * 0.85, W_.handChord * 0.5, W_.handChord * 0.18][i]; return { t, w: th * (1 - 0.4 * t), h: c / 2, off: mul(back, c * 0.4) }; });
    O({ op: 'add_shape', id: `hand.${sd}`, kind: 'loft', rigid: true, from: r4(wr), to: r4(tip), front: r4(back), bone: `wing_3.${sd}`, group: `hand.${sd}`, sections: loftSections(wr, tip, back, hs), rounding: r4(th * 0.6), color: P.colors.primaries ?? P.colors.wing, material: P.wingMaterial ?? 'bird_plumage', blend: r4(th) });
    void v;
  }
}

// folded wings: ARM panel (wing_2) and HAND panel (wing_3), lofts that lie on the body side. Both panels lean in at
// the bottom by `tilt` degrees (the body narrows toward the belly): the panel plane holds the body axis u and the
// in-panel "down" direction dn = -v cos(tilt) - X sin(tilt); its normal (loft front) is nm = X cos(tilt) - v sin(tilt).
export function wingFrame(P, S, sx = 1) {
  const tl = P.wing.tilt ?? P.wing._tilt ?? 0, b = tl * DEG, v = S.body.v;
  return { dn: [-sx * Math.sin(b), -v[1] * Math.cos(b), -v[2] * Math.cos(b)], nm: [sx * Math.cos(b), -v[1] * Math.sin(b), -v[2] * Math.sin(b)], tilt: tl };
}
function wingShapes(O, P, S) {
  const W_ = P.wing, { u, bl, bd, sideAt, C } = S.body, E = S.wing.E, Wr = S.wing.W, th = W_.thick, gap = W_.gap ?? 0.012;
  const Ea = W_.bend[0] * bl, back = u.map((x) => -x), { dn } = wingFrame(P, S, 1), v = S.body.v;
  const n = 6;
  const bOf = (pt) => dot(sub(pt, C), v), aOf = (pt) => dot(sub(pt, C), u);
  // arm panel: axis from E straight back along the hinge; each section hangs `dist` down the panel from the hinge and
  // is pushed to lie on the flank; the bend is rounded in front, the tertials taper at the back
  const aEnd = add(E, mul(back, W_.armLen));
  const armSt = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, ax = add(E, mul(back, W_.armLen * t));
    const hFrac = t < 0.2 ? 0.72 + Math.sqrt(t / 0.2) * 0.28 : t > 0.72 ? 1 - ((t - 0.72) / 0.28) ** 1.4 * 0.62 : 1;
    const h = W_.armH * hFrac, dist = h / 2 + (1 - hFrac) * W_.armH * 0.12;
    const c = add(ax, mul(dn, dist));
    const want = sideAt(aOf(c), bOf(c)) + gap + th * 2.2; c[0] = Math.max(W_.tipIn + th * 2.5, t < 0.4 ? Math.max(c[0], want) : want);
    armSt.push({ t, w: h / 2, h: th, n: W_.power ?? 2, off: sub(c, ax) });
  }
  // hand panel: from the wrist back to the tip, under the arm panel (nearer the body); its leading edge is the axis
  // (low), the panel rises from it (-dn)
  const hTip = S.wing.tip, hLen = len(sub(hTip, Wr));
  const handSt = [];
  const pointed = W_.tipShape !== 'blunt', nh = pointed ? 10 : n;
  for (let i = 0; i <= nh; i++) {
    const t = i / nh, pt = lerp3(Wr, hTip, t);
    // pointed (default): tipW is the width at 80% of the hand, then the primaries close to a smooth point and thin out
    let wd = pointed ? (t <= 0.8 ? lerp(W_.handW, W_.tipW, smooth((t / 0.8) ** 0.85)) : W_.tipW * (1 - ((t - 0.8) / 0.2) ** 1.6 * 0.9)) : lerp(W_.handW, W_.tipW, smooth(t ** 0.85));
    wd *= t < 0.08 ? 0.6 + t / 0.08 * 0.4 : 1;
    const c = add(pt, mul(dn, -wd / 2));
    c[0] = Math.max(sideAt(aOf(c), bOf(c)) + th * 0.9, W_.tipIn + th);
    handSt.push({ t, w: wd / 2, h: th * 0.9 * (pointed ? 1 - 0.5 * t * t : 1), n: W_.power ?? 2, off: sub(c, pt) });
  }
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q)), mo = (st) => st.map((q) => ({ ...q, off: mirX(q.off) }));
    const fr = wingFrame(P, S, sx).nm;
    O({ op: 'add_shape', id: `arm.${sd}`, kind: 'loft', rigid: true, from: r4(m(E)), to: r4(m(aEnd)), front: r4(fr), bone: `wing_arm.${sd}`, group: `wing.${sd}`, sections: loftSections(m(E), m(aEnd), fr, sx > 0 ? armSt : mo(armSt)), rounding: r4(th * 0.8), color: P.colors.wing ?? P.colors.plumage, material: 'bird_plumage', blend: r4(th) });
    O({ op: 'add_shape', id: `hand.${sd}`, kind: 'loft', rigid: true, from: r4(m(Wr)), to: r4(m(hTip)), front: r4(fr), bone: `wing_hand.${sd}`, group: `hand.${sd}`, sections: loftSections(m(Wr), m(hTip), fr, sx > 0 ? handSt : mo(handSt)), rounding: r4(th * 0.7), color: P.colors.primaries ?? P.colors.wing ?? P.colors.plumage, material: 'bird_plumage', blend: r4(th) });
    const nFan = W_.fans ?? 1;
    for (let k = 1; k <= nFan; k++) { // fan k: shorter and nearer the body the further it sits from the hand
      const fl = (W_.fanLen ?? 0.84) - (k - 1) * 0.1, fTip = lerp3(m(Wr), m(hTip), fl), base = sx > 0 ? handSt : mo(handSt);
      const fanSt = base.map((q) => ({ ...q, w: q.w * (W_.tipShape === 'blunt' ? (W_.fanW ?? 1.1) : lerp(W_.fanW ?? 1.1, 1, smooth((q.t - 0.3) / 0.4))), off: add(add(q.off, mul(fr, -th * 1.15 * k)), sub(lerp3(m(Wr), m(hTip), q.t * fl), lerp3(m(Wr), fTip, q.t))) }));
      O({ op: 'add_shape', id: `fan${k}.${sd}`, kind: 'loft', rigid: true, from: r4(m(Wr)), to: r4(fTip), front: r4(fr), bone: `wing_fan${k}.${sd}`, group: `fan${k}.${sd}`, sections: loftSections(m(Wr), fTip, fr, fanSt), rounding: r4(th * 0.7), color: P.colors.fan ?? P.colors.wing ?? P.colors.plumage, material: 'bird_plumage', blend: r4(th) });
    }
  }
  S.wing.armEnd = aEnd; S.wing.armSt = armSt; S.wing.handSt = handSt; S.wing.hLen = hLen; S.wing.dn = dn;
}

// ---------- paint marks ----------
// frames: 'head' (fractions of the head radii, head-local axes x/y/z), 'body' (fractions of half width/len/depth along
// X/u/v), 'world'; ellipsoid/sphere/capsule paint shapes. side: 'both' mirrors (centre x mirrored), 'mid' is one shape.
export function mark(B, { id, frame = 'head', kind = 'ellipsoid', at, radii, radius, to, rot = [0, 0, 0], color, material, group, blend, mirror = false, snap = null, sink = 0.3, raised = null }) {
  const { S, O } = B;
  // snap: 'head' / 'body' / a point: move the point onto the real surface along the ray from that centre (so a thin
  // paint stroke lies ON the skin wherever the blends put it), sunk `sink` x its radius
  const origin = snap === 'head' ? S.head.Hc : snap === 'body' ? S.body.C : snap;
  const rr = Array.isArray(radius) ? Math.max(...radius) : radius || 0.02;
  const snapP = (q) => { if (!origin) return q; const sp = snapToSurface(B.ops, q), d = norm(sub(sp, origin)); return add(sp, mul(d, -rr * sink)); };
  const pt0 = (q) => (frame === 'head' ? S.head.HP(q[0], q[1], q[2]) : frame === 'body' ? S.body.BF(q[0], q[1], q[2]) : q);
  const pt = (q) => snapP(pt0(q));
  const baseRot = frame === 'head' ? -(S.head.pitch || 0) : frame === 'body' ? -B.P.body.pitch : 0;
  const scaleR = (r) => (frame === 'head' ? [r[0] * S.head.hw, r[1] * S.head.hh, r[2] * S.head.hl] : frame === 'body' ? [r[0] * S.body.bw, r[1] * S.body.bd, r[2] * S.body.bl] : r);
  const sides = mirror ? SIDES : [['', 1]];
  for (const [sd, sx] of sides) {
    const m = (q) => (sx > 0 ? q : mirX(q));
    // raised: {bone}: a real (very low) ridge of flesh in the mark's colour instead of paint: the ridge keeps vertices
    // along it through the simplifier, so a narrow mark (a necklace, a bridle) stays crisp on a coarse body mesh
    const shp = { op: 'add_shape', id: `${id}${sd ? '.' + sd : ''}`, kind, mode: raised ? 'add' : 'paint', color, ...(raised ? { bone: sx > 0 ? raised.bone : raised.bone.replace('.L', '.R'), material: material ?? 'bird_plumage' } : {}), ...(material ? { material } : {}), ...(group ? { group: group.replace('$', sd || 'L') } : {}), blend: r4(blend ?? 0.01) };
    if (kind === 'ellipsoid') { shp.center = r4(m(pt(at))); shp.radii = r4(scaleR(radii)); shp.rotation = r4([baseRot + rot[0], sx * rot[1], sx * rot[2]]); }
    else if (kind === 'sphere') { shp.center = r4(m(pt(at))); shp.radius = r4(radius); }
    else if (kind === 'capsule') { shp.from = r4(m(pt(at))); shp.to = r4(m(pt(to))); shp.radius = r4(radius); }
    O(shp);
    if (raised) { // and paint over the ridge (add-shape colours average with the body's; paint sets it)
      const pp = { ...shp, id: `${shp.id}_paint`, mode: 'paint' }; delete pp.bone; delete pp.material;
      if (pp.radius != null) pp.radius = r4(Array.isArray(pp.radius) ? pp.radius.map((x) => x * 1.12) : pp.radius * 1.12);
      if (pp.radii) pp.radii = r4(pp.radii.map((x) => x * 1.12));
      O(pp);
    }
  }
}
// paint on a wing panel: panel 'arm' | 'hand', t 0 (front) .. 1 (back), s 0 (top / leading edge) .. 1 (bottom /
// trailing); a box-ish ellipsoid band covering [t0,t1] x [s0,s1]; both sides, the panel's own group
export function wingMark(B, { id, panel = 'arm', t: [t0, t1], s: [s0, s1], color, blend, material, face = 'both' }) {
  const { S, O, P } = B, v = S.body.v, u = S.body.u;
  const W_ = P.wing;
  const dn = S.wing.dn;
  const pick = (t, s) => {
    if (panel === 'arm') { const st = interpSt(S.wing.armSt, t), top = add(S.wing.E, mul(u, -W_.armLen * t)); const c = add(top, st.off); return add(c, mul(dn, -st.w * (1 - 2 * s))); }
    const st = interpSt(S.wing.handSt, t), ax = lerp3(S.wing.W, S.wing.tip, t), c = add(ax, st.off); return add(c, mul(dn, st.w * (1 - 2 * s)));
  };
  const c = pick((t0 + t1) / 2, (s0 + s1) / 2), pA = pick(t0, (s0 + s1) / 2), pB = pick(t1, (s0 + s1) / 2), pC = pick((t0 + t1) / 2, s0), pD = pick((t0 + t1) / 2, s1);
  const rz = Math.max(0.005, len(sub(pB, pA)) / 2), ry = Math.max(0.005, len(sub(pD, pC)) / 2);
  if (face !== 'both') { // one face only: a row of thin slabs that follow the panel along its length
    const N = 6;
    for (let i = 0; i < N; i++) {
      const ta = t0 + ((t1 - t0) * i) / N, tb = t0 + ((t1 - t0) * (i + 1)) / N, a0 = pick(ta, (s0 + s1) / 2), a1 = pick(tb, (s0 + s1) / 2);
      const cm = lerp3(a0, a1, 0.5), segLen = len(sub(a1, a0)) / 2 * 1.25, h = len(sub(pick((ta + tb) / 2, s1), pick((ta + tb) / 2, s0))) / 2 * 1.05;
      for (const [sd, sx] of SIDES) {
        const nmS = wingFrame(P, S, sx).nm, fo = face === 'inner' ? -1 : 1, al = norm(sx > 0 ? sub(a1, a0) : mirX(sub(a1, a0)));
        const zA = norm(sub(al, mul(nmS, dot(al, nmS)))), yA = norm(cross(zA, nmS)), q = qFromBasis(nmS, yA, zA);
        const groups = panel === 'arm' ? [`wing.${sd}`] : panel === 'fan' ? Array.from({ length: P.wing.fans ?? 1 }, (_, k) => `fan${k + 1}.${sd}`) : [`hand.${sd}`];
        for (const gname of groups) {
          const lay = gname.startsWith('fan') ? -W_.thick * 1.15 * +gname.slice(3, gname.indexOf('.')) : 0;
          const ctr = add(sx > 0 ? cm : mirX(cm), mul(nmS, fo * W_.thick * 1.5 + lay));
          O({ op: 'add_shape', id: `${id}${i}${gname.startsWith('fan') ? '_' + gname.split('.')[0] : ''}.${sd}`, kind: 'ellipsoid', mode: 'paint', group: gname, center: r4(ctr), radii: r4([W_.thick * 0.85, Math.max(0.01, h), Math.max(0.01, segLen)]), rotation: r4(qToEulerXYZ(q)), color, ...(material ? { material } : {}), blend: r4(blend ?? 0.008) });
        }
      }
    }
    return;
  }
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q));
    const nmS = wingFrame(P, S, sx).nm, fo = face === 'inner' ? -1 : face === 'outer' ? 1 : 0, cc = add(m(c), mul(nmS, fo * W_.thick * 1.25));
    const groups = panel === 'arm' ? [`wing.${sd}`] : panel === 'fan' ? Array.from({ length: P.wing.fans ?? 1 }, (_, k) => `fan${k + 1}.${sd}`) : [`hand.${sd}`];
    for (const gname of groups) O({ op: 'add_shape', id: `${id}${gname.startsWith('fan') ? '_' + gname.split('.')[0] : ''}.${sd}`, kind: 'ellipsoid', mode: 'paint', group: gname, center: r4(gname.startsWith('fan') ? add(cc, mul(nmS, -W_.thick * 1.15 * +gname.slice(3, gname.indexOf('.')))) : cc), radii: r4([W_.thick * (fo ? 1.15 : 4), ry, rz]), rotation: [r4(-P.body.pitch), 0, r4(-sx * wingFrame(P, S, 1).tilt)], color, ...(material ? { material } : {}), blend: r4(blend ?? 0.008) });
  }
}
function interpSt(st, t) {
  let i = 0; while (i < st.length - 2 && t > st[i + 1].t) i++;
  const a = st[i], b = st[i + 1], k = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
  return { w: lerp(a.w, b.w, k), off: lerp3(a.off, b.off, k) };
}
// paint on the tail (group body): t 0 base .. 1 tip, s -1 .. 1 across, upper/lower side or both
export function tailMark(B, { id, t: [t0, t1], s: [s0, s1], color, blend, depth = 3 }) {
  const { S, O, P } = B, T_ = P.tail;
  const ax = (t) => lerp3(S.tail.base, S.tail.tip, t);
  const side = norm(cross(S.tail.dir, S.body.v)); // +-X
  const c = add(ax((t0 + t1) / 2), mul(side, ((s0 + s1) / 2) * T_.width));
  O({ op: 'add_shape', id, kind: 'ellipsoid', mode: 'paint', center: r4(c), radii: r4([Math.abs(s1 - s0) / 2 * T_.width, T_.thick * depth, (t1 - t0) / 2 * T_.len]), rotation: [r4(-P.body.pitch + (T_.droop || 0)), 0, 0], color, blend: r4(blend ?? 0.01) });
}

// ---------- posing ----------
// The kit's FK (as core/rig.js Pose): world q = parent q * local q; world p = parent p + parent q * (head - parent head).
function corePoser(B) {
  const bones = B.boneList(), byName = new Map(bones.map((b) => [b.name, b]));
  const S = B.S, P = B.P;
  const u = S.body.u, v = S.body.v;
  const fk = (lq, root, offs = null) => {
    const W = new Map();
    for (const b of bones) {
      const q = lq[b.name] || QI;
      if (!b.parent) W.set(b.name, { q, p: b.control ? [...b.head] : add(b.head, root) });
      else { const Pp = W.get(b.parent), pb = byName.get(b.parent); const d = sub(b.head, pb.head); W.set(b.name, { q: qMul(Pp.q, q), p: add(Pp.p, qRot(Pp.q, offs?.[b.name] ? add(d, offs[b.name]) : d)) }); }
    }
    return W;
  };
  const carry = (W, bone, pt) => { const w = W.get(bone), b = byName.get(bone); return add(w.p, qRot(w.q, sub(pt, b.head))); };
  // A pose spec -> local quats + root + scales.
  //   root [dx,dy,dz]; body: hips world quat (default identity); chest/neck_1/neck_2/head/jaw/crest/tail_1/tail_2: local
  //   quats; feet: {L:{p:[x,y,z] world foot point, tarsus: deg lean (top back) or null = keep relative, toes: world quat}}
  //   wings: {L:{phi, alpha, sigma}, R:{...}} degrees; tailSpread: x scale of tail_2
  const legBind = {};
  for (const [sd] of SIDES) {
    const th = byName.get(`upperLeg.${sd}`), sh = byName.get(`lowerLeg.${sd}`), ft = byName.get(`foot.${sd}`), to = byName.get(`toes.${sd}`);
    legBind[sd] = { th, sh, ft, to, a: len(sub(th.tail, th.head)), b: len(sub(sh.tail, sh.head)), c: len(sub(ft.tail, ft.head)), F: [...ft.tail], tau: Math.atan2(ft.head[2] - ft.tail[2], ft.head[1] - ft.tail[1]) / -DEG };
  }
  // wing axes (L side; R mirrored)
  const hinge = S.wing.air ? u : norm(S.wing.hingeDir.map((x) => -x)); // forward along the hinge line: +alpha lifts the panel OUT (left)
  const WF = wingFrame(P, S, 1), handN = WF.nm, aK = (90 + WF.tilt) / 90;
  // the folded hand angles in (to lie over the tail) and up: straighten it to the body axis as it spreads
  // full frame correction (axis AND roll): the folded hand frame (its loft axis, its panel normal) onto the arm's
  // (back along the body, the arm panel's normal), so the spread hand lies in the arm panel's plane
  const frameQ = (ax, nz) => { const y = norm(ax), z = norm(sub(nz, mul(y, dot(nz, y)))), x = cross(y, z); return qFromBasis(x, y, z); };
  const hCorr = S.wing.air ? QI : qn(qMul(frameQ(u.map((x) => -x), WF.nm), qInv(frameQ(sub(S.wing.tip, S.wing.W), WF.nm)))), nFan = P.air ? 0 : (P.wing.fans ?? 1);
  // the leaf bones that carry the wing's panels and fans (scaled together as the wing opens)
  const wingLeaves = bones.filter((b) => /^wing_(arm|hand|fan\d+|pf\d+)\.L$/.test(b.name)).map((b) => b.name.slice(0, -2));
  function wingLocals(sd, sx, w) {
    if (S.wing.air) { // open wings: phi = stroke about the body axis at the shoulder, twist = pronation about the
      // wing's own axis at the elbow, sweep = the hand swept back (+) or forward (-) about the body's up axis
      const t = (q) => (sx > 0 ? q : qMir(q)), ax = norm(sub(S.wing.tip, S.wing.Sh));
      return { [`wing_1.${sd}`]: t(qMul(qAxis(w.axis ?? u, w.phi ?? 0), qAxis(v, w.yaw ?? 0))), [`wing_2.${sd}`]: t(qAxis(ax, w.twist ?? 0)), [`wing_3.${sd}`]: t(qAxis(v, w.sweep ?? 0)) };
    }
    // q1 flap at the shoulder (about the body axis), q2 lift of the arm panel about its hinge (90 = level), q3 spread
    // of the hand in its own plane, q3b twist of the hand about its (spread) long axis
    const sg = w.sigma ?? 0, kc = clamp(sg / 60, 0, 1);
    const q1 = qAxis(u, w.phi ?? 0), q2 = qAxis(hinge, (w.alpha ?? 0) * aK), q3 = qMul(qAxis(handN, -sg), qSlerp(QI, hCorr, kc)), q3b = qAxis(WF.dn, w.sweep ?? 0);
    const t = (q) => (sx > 0 ? q : qMir(q));
    return { [`wing_1.${sd}`]: t(q1), [`wing_2.${sd}`]: t(q2), [`wing_3.${sd}`]: t(qMul(q3b, q3)), ...Object.fromEntries(Array.from({ length: nFan }, (_, i) => [`wing_fan${i + 1}.${sd}`, t(qAxis(handN, Math.min(sg, (P.wing.fanDeg ?? 24) * (i + 1) * (w.fan ?? 1) * kc)))])) };
  }
  function solve(spec = {}) {
    const lq = {};
    let root = spec.root || [0, 0, 0];
    lq.hips = spec.body || QI;
    // pivot: 'hip' turns the body about the hip joints (a forward lean keeps the legs' reach), not the hips bone head
    if (spec.pivot === 'hip' && spec.body) {
      const hb = byName.get('hips').head, H0 = mul(add(legBind.L.th.head, legBind.R.th.head), 0.5);
      root = add(root, sub(H0, add(hb, qRot(spec.body, sub(H0, hb)))));
    }
    for (const n of ['chest', 'neck_1', 'neck_2', 'head', 'jaw', 'crest', 'tail_1', 'tail_2']) if (spec[n]) lq[n] = spec[n];
    for (const [sd, sx] of SIDES) Object.assign(lq, wingLocals(sd, sx, spec.wings?.[sd] || {}));
    // the open wing's extra length (S.wing.openK, from wing.openSpan / openLen): as the arm panel comes level (alpha
    // 40 -> 90, or w.ext 0..1) every panel grows to openK about its own pivot and the wrist moves out with the arm
    const offs = {}, wsc = {}, openK = S.wing.air ? 1 : (S.wing.openK ?? 1);
    if (openK !== 1) for (const [sd, sx] of SIDES) {
      const w = spec.wings?.[sd] || {}, e = clamp(w.ext ?? smooth(((w.alpha ?? 0) - 40) / 50), 0, 1), k = 1 + (openK - 1) * e;
      if (Math.abs(k - 1) < 1e-6) continue;
      const d = mul(sub(S.wing.W, S.wing.E), k - 1); offs[`wing_3.${sd}`] = sx > 0 ? d : mirX(d);
      for (const n of wingLeaves) wsc[`${n}.${sd}`] = [k, k, k];
    }
    const ext = Object.keys(offs).length > 0;
    // legs: world-space solve after the body is placed (aircraft keep them tucked: FK keys only)
    let W = fk(lq, root, offs);
    if (P.air) for (const n of ['upperLeg', 'lowerLeg', 'foot', 'toes']) for (const sd of ['L', 'R']) if (spec[`${n}.${sd}`]) lq[`${n}.${sd}`] = spec[`${n}.${sd}`];
    if (!P.air) for (const [sd, sx] of SIDES) {
      const L = legBind[sd], f = spec.feet?.[sd] || {};
      const Hw = W.get(L.th.name).p;
      const hq = W.get('hips').q;
      // f.rel: p is a bind-pose point carried by the hips (legs tucked in flight), tarsus lean and toes relative too
      const Fp = f.rel ? carry(W, 'hips', f.p || L.F) : (f.p || L.F);
      const tau = (f.tarsus ?? L.tau) * DEG;
      let tdirA = [0, Math.cos(tau), -Math.sin(tau)];
      if (f.rel) tdirA = qRot(hq, tdirA);
      const Ap = add(Fp, mul(tdirA, L.c));
      const fwd = f.fwd || qRot(hq, [0, 0, 1]);
      const Kp = knee(Hw, Ap, L.a, L.b, fwd);
      const qth = qMul(qArc(sub(L.th.tail, L.th.head), sub(Kp, Hw)), QI);
      const qsh = qArc(sub(L.sh.tail, L.sh.head), sub(Ap, Kp));
      const qft = qArc(sub(L.ft.tail, L.ft.head), sub(Fp, Ap));
      const qto = f.rel ? qMul(hq, f.toes || QI) : (f.toes || QI);
      const par = W.get('hips').q;
      lq[L.th.name] = qn(qMul(qInv(par), qth)); lq[L.sh.name] = qn(qMul(qInv(qth), qsh)); lq[L.ft.name] = qn(qMul(qInv(qsh), qft)); lq[L.to.name] = qn(qMul(qInv(qft), qto));
      void sx;
    }
    W = fk(lq, root, offs);
    const scales = (spec.tailSpread || spec.scales || ext) ? { ...wsc, ...(spec.tailSpread ? { tail_2: [spec.tailSpread, 1, 1] } : {}), ...(spec.scales || {}) } : null;
    return { lq, root, W, scales, offs: ext ? offs : null };
  }
  const restFoot = (sd) => [...legBind[sd].F];
  return { bones, byName, fk, carry, solve, legBind, restFoot, u, v, S, P };
}

// Sample a clip: fn(t) -> pose spec, at fps; writes add_clip with quats for every moving bone, root, scales.
export function sampleClip(B, PO, name, T, fn, { loop = true, fps = 30, extra = {} } = {}) {
  const n = Math.max(2, Math.round(T * fps)), quats = {}, root = [], scales = {}, moves = {};
  T = n / fps; // a loop is a whole number of frames (else the baked seam drifts)
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const t = (T * i) / n, tt = loop && i === n ? 0 : t; // the last frame of a loop IS the first
    const r = PO.solve(fn(tt, i / n));
    frames.push({ t, ...r });
  }
  const names = PO.bones.filter((b) => !b.control).map((b) => b.name);
  for (const nm of names) {
    const ks = frames.map((f) => [r4(f.t), r6(f.lq[nm] || QI)]);
    if (ks.every((k) => Math.abs(k[1][3]) > 0.999999)) continue; // never moves
    // make neighbouring quats agree in sign (slerp takes the short way anyway, but keeps the file tidy)
    for (let i = 1; i < ks.length; i++) { const a = ks[i - 1][1], b = ks[i][1]; if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) ks[i][1] = b.map((x) => -x); }
    quats[nm] = ks;
  }
  for (const f of frames) root.push([r4(f.t), r6(f.root)]);
  const sk = new Set(frames.flatMap((f) => Object.keys(f.scales || {})));
  for (const k of sk) scales[k] = frames.map((f) => [r4(f.t), r4(f.scales?.[k] || [1, 1, 1])]);
  const mk = new Set(frames.flatMap((f) => Object.keys(f.offs || {})));
  for (const k of mk) moves[k] = frames.map((f) => [r4(f.t), r6(f.offs?.[k] || [0, 0, 0])]);
  const op = { op: 'add_clip', name, duration: r4(T), loop, interp: 'linear', fps, quats, root, ...(Object.keys(scales).length ? { scales } : {}), ...(Object.keys(moves).length ? { moves } : {}), ...extra };
  B.ops.push(op);
  return { frames, op };
}

// ---------- standard motions ----------
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
const wave = (t, T, ph = 0) => Math.sin(2 * Math.PI * (t / T + ph));
export const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)) ** 2);
// keyframe track: [[t, value]...] smooth (cosine) between keys; value may be number or array
export function track(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [ta, va] = keys[i], [tb, vb] = keys[i + 1];
    if (t <= tb) { const k = ease((t - ta) / (tb - ta || 1)); return Array.isArray(va) ? va.map((x, j) => lerp(x, vb[j], k)) : lerp(va, vb, k); }
  }
  return keys.at(-1)[1];
}
// head/neck helper: pitch (deg, + = bill down), yaw (+ = turn to its left), roll (tilt) split over neck_1/neck_2/head
export function headTurn(PO, { pitch = 0, yaw = 0, roll = 0, n1 = 0.25, n2 = 0.35 } = {}) {
  const nb = PO.neckBones?.length ? PO.neckBones : ['neck_1', 'neck_2'], N = nb.length, h = 1 - n1 - n2;
  const q = (k) => qMul(qAxis([0, 1, 0], yaw * k), qMul(qAxis([1, 0, 0], pitch * k), qAxis(PO.S.head.hz, roll * k)));
  const out = { head: q(h) };
  if (N === 2) { out.neck_1 = q(n1); out.neck_2 = q(n2); } else for (const n of nb) out[n] = q((n1 + n2) / N); // a long neck shares the turn evenly
  return out;
}
// a wingbeat state at phase x (0..1): downstroke 0..d (phi from up to down, sigma spread), upstroke d..1 (wrist
// flexed); amp up/down degrees
export function beat(x, { up = 55, down = -38, d = 0.55, flexUp = 35, open = 78, sweep = 0 } = {}) {
  x = ((x % 1) + 1) % 1;
  if (x < d) { const k = ease(x / d); return { phi: lerp(up, down, k), alpha: 90, sigma: open - 4 * Math.sin(Math.PI * k), sweep }; }
  const k = ease((x - d) / (1 - d)); return { phi: lerp(down, up, k), alpha: 90 - 10 * Math.sin(Math.PI * k), sigma: open - flexUp * Math.sin(Math.PI * k), sweep: sweep + 10 * Math.sin(Math.PI * k) };
}
export const FOLDED = { phi: 0, alpha: 0, sigma: 0, sweep: 0 };
// blend two wing states
export const wmix = (a, b, k) => ({ phi: lerp(a.phi ?? 0, b.phi ?? 0, k), alpha: lerp(a.alpha ?? 0, b.alpha ?? 0, k), sigma: lerp(a.sigma ?? 0, b.sigma ?? 0, k), sweep: lerp(a.sweep ?? 0, b.sweep ?? 0, k) });
// fold/unfold path (never through the body): 0 = folded, 0.5 = arm up level and hand swept back, 1 = the given open state
export function unfold(k, open) {
  const mid = { phi: (open.phi ?? 0) * 0.5 + 10, alpha: 90, sigma: 0, sweep: 0 };
  return k < 0.5 ? wmix(FOLDED, mid, ease(k / 0.5)) : wmix(mid, open, ease((k - 0.5) / 0.5));
}

export { ease, wave };

// ---------- clip builders (ground songbirds) ----------
// combine head/neck turns and an extra body-pitch compensation
const merge = (...specs) => Object.assign({}, ...specs);

// idle: breathing, looks about (yaw/pitch/roll keys), a tail flick and a wing flick; feet planted
export function idleClip(B, PO, { T = 3, looks = [[0, 0, 0, 0], [0.6, 0, 0, 0], [0.9, 35, -5, 12], [1.5, 35, -5, 12], [1.8, -30, 0, -15], [2.4, -30, 0, -15], [2.75, 0, 0, 0], [3, 0, 0, 0]], flick = 1.9, tailUp = 16, wingFlick = 10, breathe = 0.01, crest = null, name = 'idle' } = {}) {
  return sampleClip(B, PO, name, T, (t) => {
    const lk = track(looks.map(([tt, y, p, r]) => [tt, [y, p, r]]), t);
    const fl = bump(t, flick, flick + 0.3);
    return merge(headTurn(PO, { yaw: lk[0], pitch: lk[1], roll: lk[2] }), {
      root: [0, -breathe * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / (T / 2))), 0],
      chest: QX(-1.2 * Math.sin((2 * Math.PI * t) / (T / 2))),
      tail_1: QX(tailUp * fl), tail_2: QX(tailUp * 0.4 * fl),
      wings: { L: { alpha: wingFlick * fl }, R: { alpha: wingFlick * fl } },
      ...(crest ? { crest: QX(crest * bump(t, 0.8, 2.2)) } : {}),
    });
  });
}

// hop: both feet together. In place: during the stance the feet slide back at v (planted in the world), the body rides
// over them; in the air the body surges forward and the feet swing forward under it. dist = metres per loop.
export function hopClip(B, PO, { T = 0.4, dist = 0.9, height = 0.22, stance = 0.42, crouch = 0.06, tuck = 0.25, name = 'hop', tailFlick = 14 } = {}) {
  T = snapT(T);
  const v = dist / T, ts = stance * T, ta = T - ts, s = v * ts;
  const F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') }, tau0 = PO.legBind.L.tau;
  const r = sampleClip(B, PO, name, T, (t) => {
    let rz, ry, fz, fy, pitch;
    if (t < ts) { const k = t / ts; rz = s / 2 - v * t; fz = rz; ry = -crouch * Math.sin(Math.PI * k); fy = 0; pitch = 4 * Math.sin(Math.PI * k) - 3 * (1 - k); }
    else { const k = (t - ts) / ta; rz = -s / 2 + s * ease(k); fz = rz; const hb = Math.sin(Math.PI * k); ry = height * hb; fy = height * hb * (1 - tuck); pitch = -5 * Math.sin(Math.PI * k) + 2 * k; }
    const lift = t >= ts ? Math.sin(Math.PI * (t - ts) / ta) : 0;
    const feet = {};
    for (const sd of ['L', 'R']) feet[sd] = { p: add(F0[sd], [0, fy + B.P.legs.toe * Math.sin(25 * lift * DEG) * 1.1, fz]), tarsus: tau0 + 18 * lift, toes: QX(25 * lift) };
    const land = bump(t, 0, ts * 0.9);
    return merge(headTurn(PO, { pitch: -pitch * 0.8 }), { root: [0, ry, rz], body: QX(pitch), feet,
      tail_1: QX(tailFlick * land - 4 * lift), wings: { L: { alpha: 7 * lift }, R: { alpha: 7 * lift } } });
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind: 'hop' };
  return r;
}

// run: feet alternate (duty > 0.5 has a double support; robin ~0.5), body steady with a small bob
export function runClip(B, PO, { T = 0.4, dist = 0.8, duty = 0.5, lift = 0.12, bob = 0.03, lean = 6, name = 'run' } = {}) {
  T = snapT(T);
  const v = dist / T, sw = v * duty * T, F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') }, tau0 = PO.legBind.L.tau;
  const r = sampleClip(B, PO, name, T, (t) => {
    const feet = {};
    for (const [sd, ph] of [['L', 0], ['R', 0.5]]) {
      const x = (((t / T) + ph) % 1);
      let z, y = 0, tt = tau0, tq = QI;
      if (x < duty) { z = sw / 2 - v * x * T; }
      else { const k = (x - duty) / (1 - duty), c = 35 * Math.sin(Math.PI * k); z = -sw / 2 + sw * ease(k); y = lift * Math.sin(Math.PI * k) + B.P.legs.toe * Math.sin(c * DEG) * 1.1; tt = tau0 + 30 * Math.sin(Math.PI * k); tq = QX(c); }
      feet[sd] = { p: add(F0[sd], [0, y, z]), tarsus: tt, toes: tq };
    }
    const ry = -bob * (0.5 + 0.5 * Math.cos((4 * Math.PI * t) / T));
    return merge(headTurn(PO, { pitch: -lean * 0.7 }), { root: [0, ry, 0], body: QX(lean), feet, tail_1: QX(-3 + 3 * Math.cos((4 * Math.PI * t) / T)) });
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind: 'run', duty };
  return r;
}

// Legs in flight, trailed (Dec 12; flyClip's default): the heel behind and below the hip (the knee, solved, bends
// forward as a bird's does), the tarsus lying back along the body line a little below it, the toes pointing back. The
// old default put the foot under the belly at standing height with the tarsus leaning forward from a heel swung far
// behind the hip, and the toes straight down: the legs read as bent backwards. In the hips' bind frame (u = body axis
// forward, v = body up), carried by the hips: reach = heel distance as a fraction of thigh + shin, drop = its angle
// below the backward body axis, lie = the tarsus's angle below it, toes = the toes' extra angle down (degrees).
export function trailFeet(PO, { reach = 0.78, drop = 38, lie = 10, toes = 6 } = {}) {
  const u = PO.u, v = PO.v, out = {}, dirAt = (deg) => norm(add(mul(u, -Math.cos(deg * DEG)), mul(v, -Math.sin(deg * DEG))));
  for (const sd of ['L', 'R']) {
    const L = PO.legBind[sd], H = L.th.head;
    const A = add(H, mul(dirAt(drop), (L.a + L.b) * reach)), d = dirAt(lie), F = add(A, mul(d, L.c)), dt = dirAt(lie + toes);
    // the solve: ankle = foot + [0, cos tau, -sin tau] * c (then turned by the hips): that is -d
    const tau = Math.atan2(d[2], -d[1]) / DEG;
    // toes: a turn about X taking the rest toe direction (forward) to dt: R_x(th) (0,0,1) = (0, -sin th, cos th)
    const r0 = norm(sub(L.to.tail, L.to.head)), th = (Math.atan2(-dt[1], dt[2]) - Math.atan2(-r0[1], r0[2])) / DEG;
    out[sd] = { rel: true, p: F, tarsus: tau, toes: qAxis([1, 0, 0], th) };
  }
  return out;
}

// fly: in place, the body lifted `lift` m and levelled, legs tucked, the species' wingbeat. style 'bound' = `beats`
// flaps then the wings fold for a ballistic bound (chickadee, jay, flicker); 'steady' = continuous flapping.
// dist = nominal metres per loop (no ground contact: it sets the flight speed the clip is drawn for).
export function flyClip(B, PO, { T = 0.75, lift = 1.5, style = 'bound', beats = 3, flapFrac = 0.55, beatOpts = {}, bob = 0.1, level = null, dist = 3, tuck = [0, 0.16, -0.06], tarsusTuck = 85, name = 'fly', headPitch = 0, tailSpread = 1.15, tailLift = 0, legs = 'trail', trail = {} } = {}) {
  T = snapT(T); if (style === 'steady') flapFrac = 1; // (steady: the beats fill the loop, so it closes)
  const pitch = level ?? B.P.body.pitch - 4, ft = flapFrac * T, tb = ft / beats;
  const F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') }, TF = legs === 'trail' ? trailFeet(PO, trail) : null; // legs 'tuck': the old foot point + tarsus lean
  const r = sampleClip(B, PO, name, T, (t) => {
    let w, ry;
    if (style === 'steady') { w = beat(t / tb, beatOpts); ry = lift + bob * 0.3 * Math.sin((2 * Math.PI * t) / tb); }
    else {
      if (t < ft) { w = beat(t / tb, beatOpts); }
      else { // fold in, hold, unfold back to the start of a downstroke
        const k = (t - ft) / (T - ft), open = beat(0, beatOpts);
        const f = k < 0.22 ? 1 - k / 0.22 : k > 0.7 ? (k - 0.7) / 0.3 : 0;
        w = unfold(f, open);
      }
      ry = lift + bob * Math.sin(2 * Math.PI * (t / T) - 0.3); // rises while flapping, sinks in the bound
    }
    const feet = {};
    for (const sd of ['L', 'R']) feet[sd] = TF ? TF[sd] : { rel: true, p: add(F0[sd], tuck), tarsus: tarsusTuck, toes: QX(80) };
    const bodyQ = QX(pitch + 3 * Math.sin((2 * Math.PI * t) / T));
    return merge(headTurn(PO, { pitch: -pitch * 0.85 + headPitch }), { root: [0, ry, 0], body: bodyQ, feet, wings: { L: w, R: w }, tail_1: QX(tailLift - 4 + 3 * Math.sin((2 * Math.PI * t) / T)), tailSpread });
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind: 'fly', lift };
  return r;
}

// find the depth k (0..1) at which a pose family pose(k) brings the bill tip to height y (bisection on the FK)
export function solveDepth(PO, pose, y = 0.03, z = null) {
  let lo = 0, hi = 1;
  const tipY = (k) => { const R = PO.solve(pose(k)); return PO.carry(R.W, 'muzzle', PO.byName.get('muzzle').head)[1]; };
  if (tipY(1) > y) return 1;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (tipY(m) > y) lo = m; else hi = m; }
  void z; return (lo + hi) / 2;
}
// peck: tip forward over the planted feet, the bill to the ground ahead, and back up
export function peckClip(B, PO, { T = 0.5, body = 42, neck = 16, head = 28, drop = 0.12, name = 'peck', at = 0.2, hold = 0.06, tipY = 0.035 } = {}) {
  const pose = (k) => merge(headTurn(PO, { pitch: neck * k * 1.6 + head * k }), { body: QX(body * k), pivot: 'hip', root: [0, -drop * k, 0], tail_1: QX(-12 * k) });
  const kmax = solveDepth(PO, (k) => pose(k), tipY);
  sampleClip(B, PO, name, T, (t) => pose(kmax * track([[0, 0], [at, 1], [at + hold, 1], [T, 0]], t)), { loop: false });
  return kmax;
}
// planted feet for mech_audit: the sole under the toes' base (bind), in the clips where the feet must not move
export function footContacts(B, clips) {
  const F = B.S.legs.F;
  return ['L', 'R'].flatMap((sd) => clips.map((c) => ({ bone: `toes.${sd}`, at: r4([sd === 'L' ? F[0] : -F[0], 0.002, F[2]]), clip: c, name: `foot.${sd} ${c}` })));
}
// white eye-arcs (a broken eye-ring, as a robin's): two short crisp crescents above and below each eye, in the eyes
// group (each crescent is two capsules hugging the eye)
export function eyeArcs(B, { color = '#f2f0ea', width = 0.24, gap = 0.18, span = 70 } = {}) {
  B.O({ op: 'settings', groupDetail: { eyearcs: r4(B.S.eye.r * width * 0.6) }, groupTris: { eyearcs: 240 } });
  const { S, O } = B, { c, r } = S.eye, hz = S.head.hz, hy = S.head.hy;
  for (const [sd, sx] of SIDES) {
    const ce = sx > 0 ? c : mirX(c);
    const out = norm(sub(ce, sx > 0 ? S.head.Hc : mirX(S.head.Hc)));
    const e1 = norm(sub(hy, mul(out, dot(hy, out)))), e2 = norm(cross(out, e1)).map((x) => x * sx); // ring plane: perpendicular to the eye's outward normal; e2 points forward
    for (const [nm, up] of [['upper', 1], ['lower', -1]]) {
      const R = r * (1.05 + gap * 0.5);
      const H = S.head, Hc = sx > 0 ? H.Hc : mirX(H.Hc);
      const pt = (deg) => { // around the eye in the head's side plane, then onto the real head surface (a little proud)
        const a = deg * DEG, q = add(ce, add(mul(e1, up * R * Math.cos(a)), mul(e2, R * Math.sin(a))));
        const d = norm(sub(q, Hc)), hit = surfaceHit(B.ops, Hc, d, { maxT: 2 * Math.max(H.hw, H.hh, H.hl) });
        return add(hit, mul(d, r * (B.P.eye.arcOut ?? 0.1)));
      };
      const N = 4, pts = Array.from({ length: N + 1 }, (_, i) => pt(-span / 2 + (span * i) / N));
      const wAt = (i) => r * width * (0.4 + 0.6 * Math.sin((Math.PI * i) / N)); // a crescent: thick in the middle, fine ends
      for (let i = 0; i < N; i++) O({ op: 'add_shape', id: `eyearc_${nm}${i}.${sd}`, kind: 'capsule', from: r4(pts[i]), to: r4(pts[i + 1]), radius: r4([wAt(i), wAt(i + 1)]), bone: 'head', group: 'eyearcs', color, material: 'bird_plumage', blend: r4(r * width * 0.5) });
    }
  }
}

// ---------- reach poses (harvesting, building) ----------
// a lean family: k 0..1 tips the body forward about the hips, bends the neck and head; `aim` is extra head pitch
export const leanPose = (PO, k, { body = 40, neck = 16, head = 28, drop = 0.12, aim = 0, yaw = 0 } = {}) =>
  merge(headTurn(PO, { pitch: neck * k * 1.6 + head * k + aim, yaw }), { body: QX(body * k), pivot: 'hip', root: [0, -drop * k, 0], tail_1: QX(-12 * k) });
// bill tip (muzzle) world position for a spec
export const tipOf = (PO, spec) => { const R = PO.solve(spec); return PO.carry(R.W, 'muzzle', PO.byName.get('muzzle').head); };
// grid search: the lean (body, neck, head pitch) whose bill tip is nearest the target [y, z]
export function solveReach(PO, target, { bodyMax = 50, neckMax = 70, headMin = -60, headMax = 60, drop = 0.1 } = {}) {
  let best = null;
  for (let b = 0; b <= bodyMax; b += 2.5) for (let n = -20; n <= neckMax; n += 5) for (let h = headMin; h <= headMax; h += 10) {
    const spec = merge(headTurn(PO, { pitch: n }), { body: QX(b), pivot: 'hip', root: [0, -drop * (b / bodyMax), 0] });
    spec.head = qMul(spec.head, QX(h));
    const p = tipOf(PO, spec), e = Math.hypot(p[1] - target[0], p[2] - target[1]) + 0.002 * Math.abs(h) / 10 + 0.001 * b / 10;
    if (!best || e < best.e) best = { e, b, n, h, tip: p };
  }
  // refine
  for (const step of [1.2, 0.5]) for (let i = 0; i < 3; i++) for (const [db, dn, dh] of [[step, 0, 0], [-step, 0, 0], [0, step, 0], [0, -step, 0], [0, 0, step * 2], [0, 0, -step * 2]]) {
    const b = clamp(best.b + db, 0, bodyMax), n = best.n + dn, h = best.h + dh;
    const spec = merge(headTurn(PO, { pitch: n }), { body: QX(b), pivot: 'hip', root: [0, -drop * (b / bodyMax), 0] }); spec.head = qMul(spec.head, QX(h));
    const p = tipOf(PO, spec), e = Math.hypot(p[1] - target[0], p[2] - target[1]) + 0.002 * Math.abs(h) / 10 + 0.001 * b / 10;
    if (e < best.e) best = { e, b, n, h, tip: p };
  }
  const mk = (k, extra = {}) => { const spec = merge(headTurn(PO, { pitch: best.n * k + (extra.neck || 0) }), { body: QX(best.b * k + (extra.body || 0)), pivot: 'hip', root: [0, -drop * (best.b / bodyMax) * k, 0] }); spec.head = qMul(spec.head, QX(best.h * k + (extra.head || 0))); return spec; };
  return { ...best, pose: mk, bodyMax };
}

// a raised feather row on a wing panel (crisp colour: the ridge keeps vertices along it through the simplifier):
// a flat ellipsoid on the panel's outer face covering [t0,t1] x [s0,s1] (same frames as wingMark)
export function wingStrip(B, { id, panel = 'arm', t: [t0, t1], s: [s0, s1], color, raise = 0.45, material }) {
  const { S, O, P } = B, u = S.body.u, W_ = P.wing, dn = S.wing.dn;
  const pick = (t, s) => {
    if (panel === 'arm') { const st = interpSt(S.wing.armSt, t), top = add(S.wing.E, mul(u, -W_.armLen * t)); return add(add(top, st.off), mul(dn, -st.w * (1 - 2 * s))); }
    const st = interpSt(S.wing.handSt, t), ax = lerp3(S.wing.W, S.wing.tip, t); return add(add(ax, st.off), mul(dn, st.w * (1 - 2 * s)));
  };
  const c = pick((t0 + t1) / 2, (s0 + s1) / 2), rz = Math.max(0.006, len(sub(pick(t1, (s0 + s1) / 2), pick(t0, (s0 + s1) / 2))) / 2), ry = Math.max(0.006, len(sub(pick((t0 + t1) / 2, s1), pick((t0 + t1) / 2, s0))) / 2);
  const along = norm(sub(pick(t1, (s0 + s1) / 2), pick(t0, (s0 + s1) / 2)));
  for (const [sd, sx] of SIDES) {
    const nm = wingFrame(P, S, sx).nm, cc = sx > 0 ? c : mirX(c), al = sx > 0 ? along : mirX(along);
    const ctr = add(cc, mul(nm, W_.thick * (panel === 'arm' ? 1 : 0.9) * (1 - raise * 0.2)));
    // orientation: local z along the panel's length (`along`), local x the panel normal
    const yA = norm(cross(al, nm)), q = qFromBasis(nm, yA, al);
    O({ op: 'add_shape', id: `${id}.${sd}`, kind: 'ellipsoid', rigid: true, center: r4(ctr), radii: r4([W_.thick * raise, ry, rz]), rotation: r4(qToEulerXYZ(q)), bone: panel === 'arm' ? `wing_arm.${sd}` : `wing_hand.${sd}`, group: `${panel === 'arm' ? 'wing' : 'hand'}.${sd}`, color, material: material ?? 'bird_plumage', blend: r4(W_.thick * 0.4) });
  }
}
// rotation matrix columns (x, y, z axes of a shape's local frame in world) -> quaternion
export function qFromBasis(x, y, z) {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2], tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / S, (m02 - m20) / S, (m10 - m01) / S, 0.25 * S]; }
  else if (m00 > m11 && m00 > m22) { const S = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * S, (m01 + m10) / S, (m02 + m20) / S, (m21 - m12) / S]; }
  else if (m11 > m22) { const S = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / S, 0.25 * S, (m12 + m21) / S, (m02 - m20) / S]; }
  else { const S = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / S, (m12 + m21) / S, 0.25 * S, (m10 - m01) / S]; }
  return qn(q);
}
// quaternion -> XYZ euler degrees in Rig Forge's convention (core/math.js quatFromEuler: q = qx * qy * qz order)
export function qToEulerXYZ(q) {
  const [x, y, z, w] = q;
  // matrix
  const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - z * w), m02 = 2 * (x * z + y * w);
  const m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - x * w), m10 = 2 * (x * y + z * w), m20 = 2 * (x * z - y * w), m21 = 2 * (y * z + x * w), m22 = 1 - 2 * (x * x + y * y);
  // R = Rx * Ry * Rz (intrinsic XYZ): m02 = sin(b)
  const b = Math.asin(clamp(m02, -1, 1));
  let a, c;
  if (Math.abs(m02) < 0.9999) { a = Math.atan2(-m12, m22); c = Math.atan2(-m01, m00); } else { a = Math.atan2(m21, m11); c = 0; }
  void m10; void m20;
  return [a / DEG, b / DEG, c / DEG];
}

// ======================================================================================================
// LONG NECKS, FEATHER FANS, BROAD WINGS, SOLID PANELS, TAIL FAN, WALK / FLY CLIPS
// ======================================================================================================
// ---------- bills ----------
// a goose bill: broad and fairly flat, tapering little, a small nail at the tip
BILLS.goose = [[0, 1, 1, 0], [0.3, 0.86, 0.74, -0.05], [0.62, 0.72, 0.5, -0.1], [0.88, 0.58, 0.36, -0.12], [1, 0.34, 0.22, -0.2]];
// an eagle / buteo bill: deep, hooked hard at the tip
BILLS.eagle = [[0, 1, 1, 0], [0.3, 0.84, 0.94, 0.06], [0.6, 0.62, 0.82, 0.08], [0.8, 0.42, 0.64, -0.12], [0.92, 0.24, 0.4, -0.55], [1, 0.08, 0.14, -1.05]];
// a turkey bill: short, stout, a little decurved
BILLS.turkey = [[0, 1, 1, 0], [0.35, 0.82, 0.82, 0.02], [0.7, 0.55, 0.55, -0.08], [0.9, 0.3, 0.32, -0.18], [1, 0.1, 0.1, -0.26]];

// ---------- curves ----------
function catmull(pts, n = 240) { // centripetal-ish uniform Catmull-Rom through pts (end tangents mirrored)
  const P = [sub(mul(pts[0], 2), pts[1]), ...pts, sub(mul(pts.at(-1), 2), pts.at(-2))], out = [];
  const segs = pts.length - 1;
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * segs, s = Math.min(segs - 1, Math.floor(u)), t = u - s;
    const p0 = P[s], p1 = P[s + 1], p2 = P[s + 2], p3 = P[s + 3], t2 = t * t, t3 = t2 * t;
    out.push(p0.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
  }
  return out;
}
function resample(poly, count) { // count+1 points at equal arc length
  const cum = [0]; for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + len(sub(poly[i], poly[i - 1])));
  const L = cum.at(-1), out = [];
  for (let k = 0; k <= count; k++) {
    const s = (L * k) / count; let i = 1; while (i < poly.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); out.push(lerp3(poly[i - 1], poly[i], f));
  }
  return { pts: out, length: L };
}

// ---------- the builder ----------
// P as songbird's, plus:
//   neck: {bones: N (3..8), via: [[y, z], ...] points the neck passes between the chest and the skull, radii: [base, top]
//          radius, gamma (taper curve), color}
//   legs.web: {color, k (fraction of the toe length the web reaches)}: webs between the three front toes
//   broad (aircraft): {armChord, handChord, fingers: [[deg back from the span line, length, width], ...] outermost
//          first, fingerFrom (fraction of the hand where the fingers start), fingerUp (m the finger tips curl up),
//          colors: {upper, primaries}}
//   muzzleAt: 'talons' (between the toes, on toes.L) | default the bill tip
export function bigbird(P) {
  const N = P.neck?.bones ?? 2;
  const B = songbird(P), ops = B.ops, S = B.S, O = B.O;
  ops.find((o) => o.op === 'new_skeleton').params.neckBones = N;
  // ---- the long neck: joints along a spline from the chest to the skull (neck.bones > 2, neck.via or neck.radii;
  // otherwise songbird()'s short two-bone neck stays) ----
  if (N > 2 || P.neck?.via || P.neck?.radii) {
  const start = B.J.chest[1], end = B.J.head[0];
  const via = (P.neck?.via || []).map(([y, z]) => [0, y, z]);
  const { pts, length } = resample(catmull([start, ...via, end]), N);
  const i0 = ops.findIndex((o) => o.op === 'move_joint' && o.bone === 'neck_1');
  const nMJ = ops.slice(i0).findIndex((o) => !(o.op === 'move_joint' && /^neck_/.test(o.bone)));
  const mj = [];
  for (let k = 1; k <= N; k++) { mj.push({ op: 'move_joint', bone: `neck_${k}`, end: 'head', to: r4(pts[k - 1]) }, { op: 'move_joint', bone: `neck_${k}`, end: 'tail', to: r4(pts[k]) }); }
  ops.splice(i0, nMJ, ...mj);
  // neck flesh: tapered capsules per bone (the last reaches into the skull)
  const ia = ops.findIndex((o) => o.id === 'neck_a'), ib = ops.findIndex((o) => o.id === 'neck_b');
  const col = P.neck?.color ?? P.colors.plumage, [rb, rt] = P.neck?.radii ?? [0.2, 0.1], gam = P.neck?.gamma ?? 1;
  const rAt = (k) => lerp(rb, rt, (k / N) ** gam), caps = [];
  // neck.curve: ONE loft along the spline through the joints (Rig Forge loft via), skinned by the neck bones along it.
  // A capsule per bone, smooth-unioned, swells at every joint and keeps a corner on the outside of every bend.
  // (id 'neck1', so gens that restyle neck1 still find it)
  if (P.neck?.curve ?? process.env.RF_BIRD_CURVE === '1') {
    const d0 = sub(pts[1], pts[0]), dl = Math.hypot(...d0), a0 = add(pts[0], mul(d0, (-rb * 0.6) / dl)), b0 = lerp3(pts[N], S.head.Hc, 0.5);
    const chain = [a0, ...pts], cum = [0];
    for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + Math.hypot(...sub(chain[i], chain[i - 1])));
    const Lc = cum.at(-1), secs = [[0, rAt(0), rAt(0)]];
    for (let k = 0; k <= N; k++) {
      if (k > 0) secs.push([(cum[k] + cum[k + 1]) / 2 / Lc, rAt(k - 0.5), rAt(k - 0.5)]);
      secs.push([cum[k + 1] / Lc, rAt(k), rAt(k)]);
    }
    const sections = secs.filter(([t], i) => i === 0 || t > secs[i - 1][0] + 1e-4).map((q) => r4(q));
    caps.push({ op: 'add_shape', id: 'neck1', kind: 'loft', from: r4(a0), to: r4(pts[N]), via: pts.slice(0, N).map(r4), sections, front: [1, 0, 0], rounding: r4(rAt(N) * 0.35), bones: Array.from({ length: N }, (_, k) => `neck_${k + 1}`), blend: r4(rAt(1) * (P.neck?.blend ?? 0.8)), material: P.plumageMaterial ?? 'bird_plumage', color: col },
      { op: 'add_shape', id: 'neck_end', kind: 'capsule', from: r4(pts[N]), to: r4(b0), radius: r4(rAt(N)), bone: `neck_${N}`, blend: r4(rAt(N) * (P.neck?.blend ?? 0.8)), material: P.plumageMaterial ?? 'bird_plumage', color: col });
  } else
  for (let k = 1; k <= N; k++) {
    const a = pts[k - 1], b = k === N ? lerp3(pts[k], S.head.Hc, 0.5) : pts[k];
    caps.push({ op: 'add_shape', id: `neck${k}`, kind: 'capsule', from: r4(a), to: r4(b), radius: r4([rAt(k - 1), rAt(k)]), bone: `neck_${k}`, blend: r4(rAt(k) * (P.neck?.blend ?? 0.8)), material: P.plumageMaterial ?? 'bird_plumage', color: col });
  }
  ops.splice(ib, 1); ops.splice(ia, 1, ...caps);
  S.neck = { pts, length, N, rAt };
  }
  B.neckBones = Array.from({ length: N }, (_, k) => `neck_${k + 1}`);
  // the tarsus capsule ends AT the foot point (y = toeR) with the tarsus radius: on a thick-legged bird it pokes
  // through the ground; end it that much higher (the toes still join it)
  if (!P.air) for (const sd of ['L', 'R']) {
    const t = ops.find((o) => o.id === `tarsus.${sd}`), lift = P.legs.tarsusR - P.legs.toeR * 0.9;
    if (t && lift > 0) t.to = r4(add(t.to, [0, lift, 0]));
    // four toe capsules blending at the foot point bulge below the sole: start them a little higher
    for (const o of ops) if (o.op === 'add_shape' && new RegExp(`^toe\\d\\.${sd}$`).test(o.id)) o.from = r4(add(o.from, [0, P.legs.toeR * 0.45, 0]));
  }
  // ---- webbed feet ----
  if (P.legs.web) {
    const LG = P.legs, F = S.legs.F, wk = LG.web.k ?? 0.8, spread = (LG.toeSet?.[0]?.[0] ?? -24);
    for (const [sd, sx] of SIDES) {
      const f = sx > 0 ? F : mirX(F), to = add(f, [0, 0, LG.toe * wk]);
      const w = Math.abs(Math.sin(spread * DEG)) * LG.toe * wk;
      const st = [{ t: 0, w: LG.toeR * 0.9, h: 0.25 * w }, { t: 0.5, w: LG.toeR * 0.75, h: w * 0.62 }, { t: 0.92, w: LG.toeR * 0.7, h: w * 1.02 }, { t: 1, w: LG.toeR * 0.6, h: w * 0.9 }];
      const fr = [1, 0, 0];
      O({ op: 'add_shape', id: `web.${sd}`, kind: 'loft', from: r4([f[0], LG.toeR * 0.8, f[2] - LG.toeR]), to: r4([to[0], LG.toeR * 0.65, to[2]]), front: fr, sections: loftSections([f[0], 0, f[2]], [to[0], 0, to[2]], fr, st).map((q) => q), bone: `toes.${sd}`, group: 'legs', color: LG.web.color ?? P.colors.leg, material: 'bird_leg', blend: r4(LG.toeR * 0.5) });
    }
  }
  // ---- extra primary / secondary fans under the folded hand (ground birds; P.wing.fans should be 0) ----
  if (!P.air && P.wing.feathers) featherFans(B);
  // ---- broad raptor wings ----
  if (P.air && P.broad) broadWings(B);
  // ---- aircraft feet: the kit lays toe tips at ground height (y = toeR) even when the foot is tucked up under the
  // body, so the toes run up into the chest. Re-lay them from the tucked foot along the toes bone, claws as talons.
  if (P.air) {
    const LG = P.legs, F = S.legs.F, u = S.body.u, v = S.body.v, X = [1, 0, 0];
    const toes = LG.toeSet ? LG.toeSet.map(([deg, k]) => [deg, LG.toe * k]) : [[-24, LG.toe * 0.82], [0, LG.toe], [24, LG.toe * 0.85], [180, LG.hallux]];
    for (const [sd, sx] of SIDES) {
      const f = sx > 0 ? F : mirX(F);
      toes.forEach(([deg, L], i) => {
        const d = norm(add(mul(X, sx * Math.sin(deg * DEG)), mul(u, Math.cos(deg * DEG)))), tip = add(f, mul(d, L)), tr2 = LG.toeR;
        const toe = ops.find((o) => o.id === `toe${i}.${sd}`), claw = ops.find((o) => o.id === `claw${i}.${sd}`);
        if (toe) { toe.from = r4(f); toe.to = r4(tip); }
        if (claw) { claw.from = r4(add(tip, mul(d, -tr2 * 0.3))); claw.to = r4(add(add(tip, mul(d, L * (LG.talon ?? 0.3))), mul(v, -L * (LG.talon ?? 0.3) * 0.7))); claw.radius = r4(tr2 * 0.85); }
      });
    }
  }
  // ---- the muzzle at the talons ----
  if (P.muzzleAt === 'talons') {
    const m = ops.find((o) => o.op === 'add_control' && o.name === 'muzzle');
    const f = S.legs.F, t = add(f, mul(S.body.u, P.legs.toe * 1.1));
    m.parent = 'toes.L'; m.at = r4([0, t[1] - P.legs.toeR, t[2]]);
  }
  return B;
}

// Feather fans for a big ground bird's wing (the kit's single `fan` gives a goose a wasp-waisted open wing). Each fan
// k is a copy of the folded hand panel (shorter `lenK`, wider `widthK`) on its own leaf bone wing_pf<k> under wing_3,
// pivoting at the wrist about the hand's normal: folded it lies under the hand panel (each a few mm
// apart on the body side, groups fan<k>.<s> so the kit's fan* allow_overlap pairs cover it); as the hand spreads (sigma) it turns
// `deg` back toward the trailing edge, so the open wing fills from the wrist back to the arm's trailing corner.
//   P.wing.feathers: [[deg, lenK, widthK], ...] inner fans last; P.wing.featherTris (per group, default 90)
// the songbird default blades: [deg back from the hand when fully spread, length (x the hand), width (x the hand's)],
// outer first; the inner ones reach back toward the arm panel's trailing corner (gearfall/birds/bn_kit.mjs has a copy)
export const SONG_FEATHERS = [[9, 0.96, 1.25], [20, 0.9, 1.45], [32, 0.82, 1.65], [45, 0.73, 1.85], [59, 0.63, 2.0]];
function featherFans(B) {
  const { P, S, O, ops } = B, W_ = P.wing, th = W_.thick, Wr = S.wing.W, hTip = S.wing.tip, handSt = S.wing.handSt;
  const iAt = ops.findIndex((o) => o.op === 'allow_overlap'), out = [], gd = {}, gt = {};
  S.wing.feathers = W_.feathers;
  W_.feathers.forEach(([deg, lk, wk], i) => {
    const k = i + 1, lay = -th * (W_.featherLay ?? 0.3) * k;
    for (const [sd, sx] of SIDES) {
      const m = (q) => (sx > 0 ? q : mirX(q)), fr = wingFrame(P, S, sx).nm, fTip = lerp3(m(Wr), m(hTip), lk);
      out.push({ op: 'add_bone', name: `wing_pf${k}.${sd}`, parent: `wing_3.${sd}`, head: r4(m(Wr)), tail: r4(lerp3(m(Wr), m(hTip), 0.7)), role: 'wing_3' });
      // a flat feather blade: extruded outlines (exact, ~30 tris a segment; a thin SDF panel keeps ~1000 tris),
      // following the folded hand's curve along the flank (its section offsets), shifted `lay` toward the body
      // featherTaper: the blade's root stays the hand's width (it pivots at the wrist) and widens by that fraction out
      const tp = W_.featherTaper ?? 0, st = handSt.map((q) => ({ ...q, w: q.w * (tp > 0 ? lerp(1, wk, smooth(q.t / tp)) : wk), h: q.h * (W_.featherDepth ?? 0.6), off: add(sx > 0 ? q.off : mirX(q.off), mul(fr, lay)) }));
      out.push(...loftSolids({ name: `fan${k}.${sd}`, from: m(Wr), to: fTip, front: fr, sections: loftSections(m(Wr), fTip, fr, st), bone: `wing_pf${k}.${sd}`, color: (W_.featherColors?.[i]) ?? P.colors.fan ?? P.colors.primaries ?? P.colors.wing, material: 'bird_plumage', segColors: (typeof W_.featherSegColors === 'function' ? W_.featherSegColors(i) : W_.featherSegColors) ?? null }, W_.featherSegs ?? 3));
      void gd; void gt;
    }
  });
  ops.splice(iAt, 0, ...out);
}
// Turn flat rigid loft panels (the kit's folded `hand.L` / `hand.R`) into extruded solids with the same outline: a thin
// SDF panel at a coarse voxel will not simplify below ~700 tris; the solid is ~80. The solid takes the group's name
// (so allow_overlap patterns still match) and the shape's colour (paint marks on that group are dropped).
export function solidify(B, ids, { segs = 3, depthK = 1, segColors = null } = {}) {
  const ops = B.ops;
  for (const id of ids) {
    const i = ops.findIndex((o) => o.op === 'add_shape' && o.id === id);
    if (i < 0) continue;
    const sh = ops[i];
    ops.splice(i, 1, ...loftSolids({ name: sh.group || id, from: sh.from, to: sh.to, front: sh.front, sections: sh.sections.map((q) => [q[0], q[1], q[2] * depthK, q[3], q[4], q[5]]), bone: sh.bone, color: sh.color, segColors, material: sh.material }, segs));
    for (let j = ops.length - 1; j >= 0; j--) if (ops[j].op === 'add_shape' && ops[j].mode === 'paint' && ops[j].group === (sh.group || id)) ops.splice(j, 1);
  }
}
// a flat loft panel ([t, side half-width, front half-thickness, n, ox, oz] sections) as `segs` planar extruded solids:
// each segment's plane runs through the section centres at its two ends (so the chain follows the loft's bend), the
// outline from the side offsets +- half-widths, a little overlap at the joins. Names: name, then name2, name3...
// thin: 'front' (the loft's front axis is the panel normal: the kit's folded panels) or 'side' (its side axis is: the
// broad raptor wings, whose front is the chord); shift = extra out-of-plane offset (m), depthK scales the thickness,
// segColors = a colour per segment (else color)
export function loftSolids({ name, from, to, front, sections, bone, color, material, thin = 'front', shift = 0, depthK = 1, segColors = null }, segs = 3) {
  const F0 = loftFrame(from, to, front), F = thin === 'side' ? { x: F0.z, y: F0.y, z: F0.x } : F0, L = len(sub(to, from));
  const st = [...sections].map((q) => (thin === 'side' ? [q[0], q[2], q[1], q[3], q[5] || 0, (q[4] || 0) + shift] : [q[0], q[1], q[2], q[3], q[4] || 0, (q[5] || 0) + shift])).sort((a, b) => a[0] - b[0]);
  const at = (t) => { let i = 0; while (i < st.length - 2 && t > st[i + 1][0]) i++; const A = st[i], Bq = st[i + 1], k = clamp((t - A[0]) / (Bq[0] - A[0] || 1), 0, 1); return A.map((v, j) => (j === 0 ? t : lerp(v ?? 0, Bq[j] ?? 0, k))); };
  const ctr = (q) => add(add(from, mul(F.y, q[0] * L)), mul(F.z, q[5] || 0)); // section centre (side offset kept in the outline)
  const out = [], dot_ = dot, name2 = (k) => (k ? name.replace(/(.[LR])?$/, (m) => `${m}${k + 1}`) : name);
  for (let k = 0; k < segs; k++) {
    const ta = k / segs, tb = (k + 1) / segs, ts = [ta, ...st.map((q) => q[0]).filter((t) => t > ta + 1e-3 && t < tb - 1e-3), tb].map((t) => at(t));
    const A = ctr(ts[0]), Bp = ctr(ts.at(-1)), X0 = norm(sub(Bp, A)), Zx = norm(sub(F.z, mul(X0, dot_(F.z, X0)))), Y = norm(cross(Zx, X0)); // Y ~ +-F.x
    const ys = dot_(Y, F.x) < 0 ? -1 : 1, Yr = mul(Y, ys), Z = norm(cross(X0, Yr));
    const ov = k < segs - 1 ? 0.04 * L / segs : 0, ob = k > 0 ? -0.02 * L / segs : 0;
    const up = [], lo = [];
    ts.forEach((q, j) => { const p = ctr(q), x = dot_(sub(p, A), X0) + (j === 0 ? ob : j === ts.length - 1 ? ov : 0), c = (q[4] || 0) * ys * dot_(F.x, Yr) * ys; up.push([x, c + q[1]]); lo.push([x, c - q[1]]); });
    const hm = ts.reduce((s_, q) => s_ + q[2], 0) / ts.length;
    out.push({ op: 'add_solid', name: name2(k), kind: 'extrude', center: r4(A), profile: [...lo, ...up.reverse()].map(r4), depth: r4(Math.max(0.01, hm * 2 * depthK)), rotation: r4(qToEulerXYZ(qFromBasis(X0, Yr, Z))), bone, color: segColors?.[k] ?? color, material });
  }
  return out;
}
// open, broad wings for a soaring raptor (replaces the kit's airWingShapes): ARM panel (wing_2, rigid) from inside the
// shoulder to the wrist, a long straight trailing edge of secondaries; inner HAND (wing_3) and separate primary FINGERS
// with slots between them, tips curled up a little. All in the body's horizontal plane (pitch 0 recommended).
function broadWings(B) {
  const { P, S, ops } = B, W_ = P.wing, BR = P.broad, { u, v } = S.body, th = W_.thick, back = u.map((x) => -x);
  for (const id of ['arm.L', 'arm.R', 'hand.L', 'hand.R']) { const i = ops.findIndex((o) => o.id === id); if (i >= 0) ops.splice(i, 1); }
  const iAt = ops.findIndex((o) => o.op === 'allow_overlap'), add_ = [];
  const sh = S.wing.Sh, wr = S.wing.W, tip = S.wing.tip, hL = len(sub(tip, wr));
  const ac = BR.armChord, hc = BR.handChord ?? ac * 0.92, lead = BR.lead ?? 0.12; // fraction of the chord ahead of the bone line
  S.wing.broad = { sh, wr, tip, ac, hc, lead, hL };
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q));
    const a0 = m(add(sh, [-0.1, 0, 0])), a1 = m(wr);
    // arm: the chord grows a little from the body to mid-arm (the secondaries are long), leading edge a gentle curve
    const armSt = [[0, 1.0, 1.0], [0.25, 1.03, 1.35], [0.6, 1.02, 1.2], [0.9, 0.98, 1.0], [1, 0.97, 0.9]].map(([t, c, w]) => ({ t, w: th * w, h: (ac * c) / 2, off: mul(back, ac * c * (0.5 - lead)) }));
    add_.push({ op: 'add_shape', id: `arm.${sd}`, kind: 'loft', rigid: true, from: r4(a0), to: r4(a1), front: r4(back), bone: `wing_2.${sd}`, group: `wing.${sd}`, sections: loftSections(a0, a1, back, armSt), rounding: r4(th * 0.8), color: BR.colors?.upper ?? P.colors.wing, material: 'bird_plumage', blend: r4(th) });
    // inner hand: from the wrist to where the fingers part, the trailing edge sweeping forward to meet the last finger
    const ff = BR.fingerFrom ?? 0.5, hEnd = lerp3(wr, tip, ff + 0.08);
    const h0 = m(add(wr, mul(norm(sub(tip, wr)), -th * 2))), h1 = m(hEnd);
    const handSt = [[0, 1.0], [0.4, 0.96], [0.8, 0.84], [1, 0.74]].map(([t, c]) => ({ t, w: th * (1 - 0.15 * t), h: (hc * c) / 2, off: mul(back, hc * c * (0.5 - lead)) }));
    if (BR.solid) { // the hand as two layered solids: brown above, the underwing colour below
      const ls = { from: h0, to: h1, front: back, sections: loftSections(h0, h1, back, handSt), bone: `wing_3.${sd}`, material: 'bird_plumage', thin: 'side', depthK: 0.55 };
      add_.push(...loftSolids({ ...ls, name: `hand.${sd}`, shift: sx * th * 0.45, color: BR.colors?.upper ?? P.colors.wing }, 2), ...loftSolids({ ...ls, name: `handu.${sd}`, shift: -sx * th * 0.45, color: BR.colors?.under ?? P.colors.under }, 2));
    } else add_.push({ op: 'add_shape', id: `hand.${sd}`, kind: 'loft', rigid: true, from: r4(h0), to: r4(h1), front: r4(back), bone: `wing_3.${sd}`, group: `hand.${sd}`, sections: loftSections(h0, h1, back, handSt), rounding: r4(th * 0.6), color: BR.colors?.upper ?? P.colors.wing, material: 'bird_plumage', blend: r4(th) });
    // fingers: each from inside the inner hand, out along the span line turned `deg` back (toward the tail), tip curled
    const span = norm(sub(tip, wr)), fingers = BR.fingers;
    fingers.forEach(([deg, L, w], i) => {
      const k = i / Math.max(1, fingers.length - 1); // 0 = outermost (leading) .. 1 = innermost (trailing)
      const base = add(lerp3(wr, tip, ff - 0.05), mul(back, hc * (0.62 * k + 0.02 - lead) )), dir = norm(add(mul(span, Math.cos(deg * DEG)), mul(back, Math.sin(deg * DEG))));
      const tp = add(base, mul(dir, L));
      const curl = BR.fingerUp ?? 0;
      const st = [[0, 1.15, 0], [0.3, 1.05, 0.05], [0.7, 0.9, 0.35], [0.9, 0.62, 0.7], [1, 0.25, 1]].map(([t, c, up]) => ({ t, w: th * (0.85 - 0.35 * t), h: (w * c) / 2, off: mul(v, curl * up) }));
      const fr = norm(cross(v, dir)).map((x) => -x); // in-plane, perpendicular to the finger (toward its trailing side)
      const frs = dot(fr, back) < 0 ? fr.map((x) => -x) : fr;
      const b0 = m(base), b1 = m(tp), f2 = sx > 0 ? frs : mirX(frs);
      if (BR.solid) { // two layers, two segments: the base brown above / pale below, the tip dark both sides
        const ls = { from: b0, to: b1, front: f2, sections: loftSections(b0, b1, f2, st), bone: `wing_3.${sd}`, material: 'bird_plumage', thin: 'side', depthK: 0.55 }, tipC = BR.colors?.tip ?? BR.colors?.primaries ?? P.colors.primaries;
        add_.push(...loftSolids({ ...ls, name: `finger${i + 1}.${sd}`, shift: sx * th * 0.4, segColors: [BR.colors?.primaries ?? P.colors.wing, tipC] }, 2), ...loftSolids({ ...ls, name: `fingeru${i + 1}.${sd}`, shift: -sx * th * 0.4, segColors: [BR.colors?.underFinger ?? BR.colors?.under ?? P.colors.under, tipC] }, 2));
      } else add_.push({ op: 'add_shape', id: `finger${i + 1}.${sd}`, kind: 'loft', rigid: true, from: r4(b0), to: r4(b1), front: r4(f2), bone: `wing_3.${sd}`, group: `hand.${sd}`, sections: loftSections(b0, b1, f2, st), rounding: r4(th * 0.5), color: BR.colors?.primaries ?? P.colors.primaries ?? P.colors.wing, material: 'bird_plumage', blend: r4(th * 0.4) });
      if (sd === 'L') (S.wing.fingers ||= []).push({ base, tip: tp, dir, w });
    });
  }
  ops.splice(iAt, 0, ...add_);
  if (BR.solid) for (const [a, b] of [['handu.*', 'wing.*'], ['finger*', 'wing.*'], ['hand.*', 'wing.*']]) B.O({ op: 'allow_overlap', a, b, why: 'the hand meets the arm at the wrist (the wing bends there)' });
}
// a paint patch on the open broad wing (aircraft), on one face: face 'upper' | 'under' | 'both'. Region in the wing's
// planform: x = metres out from the body centreline along the span (L side, mirrored), c = fraction of the local chord
// back from the leading edge [c0, c1]; part: 'arm' | 'hand' (the group it paints)
export function wingPaint(B, { id, part = 'arm', x: [x0, x1], c: [c0, c1], color, face = 'both', blend = 0.02, material }) {
  const { S, P, O } = B, br = S.wing.broad, { u, v } = S.body, th = P.wing.thick, back = u.map((q) => -q);
  const leAt = (x) => { // leading edge point and chord at span x (on the L side)
    const onArm = x <= br.wr[0];
    const f = onArm ? clamp((x - br.sh[0]) / (br.wr[0] - br.sh[0]), 0, 1) : clamp((x - br.wr[0]) / (br.tip[0] - br.wr[0]), 0, 1);
    const axis = onArm ? lerp3(br.sh, br.wr, f) : lerp3(br.wr, br.tip, f), ch = onArm ? br.ac : br.hc;
    return { le: add([x, axis[1], axis[2]], mul(back, -ch * br.lead)), ch };
  };
  const xm = (x0 + x1) / 2, { le, ch } = leAt(xm), cm = (c0 + c1) / 2;
  const ctr = add(le, mul(back, ch * cm));
  const fo = face === 'upper' ? 1 : face === 'under' ? -1 : 0;
  for (const [sd, sx] of SIDES) {
    const c = add(sx > 0 ? ctr : mirX(ctr), mul(v, fo * th * 1.25));
    O({ op: 'add_shape', id: `${id}.${sd}`, kind: 'ellipsoid', mode: 'paint', group: `${part === 'arm' ? 'wing' : 'hand'}.${sd}`, center: r4(c), radii: r4([(x1 - x0) / 2, fo ? th * 1.2 : th * 4, (ch * (c1 - c0)) / 2]), rotation: [0, 0, 0], color, ...(material ? { material } : {}), blend: r4(blend) });
  }
}
// paint every finger tip (or the whole finger) on one face
export function fingerPaint(B, { id, from = 0.0, to = 1.0, color, face = 'both', blend = 0.02 }) {
  const { S, P, O } = B, th = P.wing.thick, v = S.body.v, fo = face === 'upper' ? 1 : face === 'under' ? -1 : 0;
  // a solid broad wing (broad.solid: raptors) has no flesh group hand.<side> to paint into: its fingers are extrude
  // solids in two segments (base half, tip half) and two layers (finger<i> above, fingeru<i> below). Recolour the
  // segments whose middle lies in [from, to] on the face asked for (paint capsules there warned "group 'hand.L' has no
  // add shapes" and cost score)
  if (P.broad?.solid) {
    const segs = [0, 1].filter((k) => (k + 0.5) / 2 >= from && (k + 0.5) / 2 <= to), layers = fo > 0 ? ['finger'] : fo < 0 ? ['fingeru'] : ['finger', 'fingeru'];
    if (!segs.length) throw new Error(`fingerPaint '${id}': on a solid broad wing (broad.solid) the fingers are solids in two halves, recoloured whole; from ${from} to ${to} covers neither middle (0.25, 0.75). Use from <= 0.25 or to >= 0.75, or a wingPlate {part:'hand'} for a smaller patch.`);
    let n = 0;
    S.wing.fingers.forEach((f, i) => { for (const [sd] of SIDES) for (const L of layers) for (const k of segs) { const o = B.ops.find((q) => q.op === 'add_solid' && q.name === `${L}${i + 1}.${sd}${k ? k + 1 : ''}`); if (o) { o.color = color; n++; } } });
    if (!n) throw new Error(`fingerPaint '${id}': this broad wing has no finger solids to recolour (finger<i>.L / fingeru<i>.L)`);
    return;
  }
  S.wing.fingers.forEach((f, i) => {
    const a = lerp3(f.base, f.tip, from), b = lerp3(f.base, f.tip, to), up = mul(v, fo * th * 1.3 + (P.broad.fingerUp ?? 0) * 0.5 * (from + to) / 2);
    for (const [sd, sx] of SIDES) {
      const m = (q) => (sx > 0 ? q : mirX(q));
      O({ op: 'add_shape', id: `${id}${i + 1}.${sd}`, kind: 'capsule', mode: 'paint', group: `hand.${sd}`, from: r4(m(add(a, up))), to: r4(m(add(b, add(up, mul(v, (P.broad.fingerUp ?? 0) * (to - from) * 0.6))))), radius: r4(fo ? Math.min(f.w * 0.75, th * 1.25) : f.w * 0.75), color, blend: r4(blend) });
    }
  });
}
// A dark (or pale) plate glued UNDER (face -1) or OVER (face 1) the open broad wing: the simplifier keeps no vertices
// in a flat panel's middle, so a painted bar there vanishes; a thin rigid box solid always shows. Region as wingPaint.
export function wingPlate(B, { id, part = 'arm', x: [x0, x1], c: [c0, c1], color, face = -1, thick = 0.03, sink = 1.15 }) {
  const { S, P, O } = B, br = S.wing.broad, th = P.wing.thick, back = S.body.u.map((q) => -q), v = S.body.v;
  const leAt = (x) => { const onArm = part === 'arm'; const f = onArm ? clamp((x - br.sh[0]) / (br.wr[0] - br.sh[0]), 0, 1) : clamp((x - br.wr[0]) / (br.tip[0] - br.wr[0]), 0, 1); const axis = onArm ? lerp3(br.sh, br.wr, f) : lerp3(br.wr, br.tip, f), ch = onArm ? br.ac : br.hc; return { le: add([x, axis[1], axis[2]], mul(back, -ch * br.lead)), ch }; };
  const xm = (x0 + x1) / 2, { le, ch } = leAt(xm), cm = (c0 + c1) / 2, ctr = add(add(le, mul(back, ch * cm)), mul(v, face * th * sink));
  if (part === 'hand') O({ op: 'allow_overlap', a: `${id}.*`, b: 'wing.*', why: 'a marking plate under the hand, at the wrist' });
  for (const [sd, sx] of SIDES) O({ op: 'add_solid', name: `${id}.${sd}`, kind: 'box', center: r4(sx > 0 ? ctr : mirX(ctr)), size: r4([x1 - x0, thick, ch * (c1 - c0)]), chamfer: r4(thick * 0.4), bone: `wing_${part === 'arm' ? 2 : 3}.${sd}`, color, material: 'bird_plumage' });
}
// a patagial wing tag (research marker) clamped over the leading edge of the arm: one per wing, bird_signal, rigid on
// wing_2, its own group (tag.L / tag.R)
export function patagialTag(B, { at = 0.5, span = 0.45, chord = 0.3, proud = 0.008, wrap = 0.035 } = {}) {
  // a thin flat plate (rigid solid) folded over the leading edge: it stands only `proud` m off the wing's upper and
  // lower surfaces (the arm panel near its leading edge is ~0.95 x thick deep) and reaches `wrap` m ahead of the leading edge
  const { S, P, O } = B, br = S.wing.broad, th = P.wing.thick, back = S.body.u.map((q) => -q);
  const ax = lerp3(br.sh, br.wr, at), le = add(ax, mul(back, -br.ac * br.lead));
  const c = add(le, mul(back, chord / 2 - wrap));
  for (const [sd, sx] of SIDES) {
    O({ op: 'add_solid', name: `tag.${sd}`, kind: 'box', center: r4(sx > 0 ? c : mirX(c)), size: r4([span, th * 2 * 0.95 + proud * 2, chord]), chamfer: r4(proud * 0.8), bone: `wing_2.${sd}`, color: '#ffffff', material: 'bird_signal' });
  }
  O({ op: 'allow_overlap', a: 'tag.*', b: 'wing.*', why: 'the patagial tag is clamped over the leading edge of the wing' });
}
// a neck collar (research marker) round neck bone k at fraction f along the neck: bird_signal, rigid, group 'collar'
export function collar(B, { at = 0.55, height = 0.34, out = 0.035 } = {}) {
  const { S, O } = B, N = S.neck.N, s = at * N, k = clamp(Math.floor(s), 0, N - 1), f = s - k;
  const a = S.neck.pts[k], b = S.neck.pts[k + 1], c = lerp3(a, b, f), d = norm(sub(b, a)), r = S.neck.rAt(s) + out;
  O({ op: 'add_shape', id: 'collar', kind: 'cylinder', rigid: true, from: r4(add(c, mul(d, -height / 2))), to: r4(add(c, mul(d, height / 2))), radius: r4(r), rounding: r4(Math.min(0.03, height * 0.12)), bone: `neck_${k + 1}`, group: 'collar', color: '#ffffff', material: 'bird_signal' });
  O({ op: 'settings', groupDetail: { collar: r4(Math.min(0.03, out * 0.8)) }, groupTris: { collar: 220 } });
  return { bone: `neck_${k + 1}`, center: c };
}

// A fanning tail (turkey): N feather blades on their own leaf bones tf<k> under tail_1, pivoting at the tail base about
// the tail plane's normal. At rest they lie folded along the tail direction (spread `rest` deg in all), the middle ones
// on top; poser key tailFan: 0..1 spreads them to +-`open` deg. Each feather: an extruded blade plus coloured bands
// near the tip (bands: [[from, to, colour], ...] as fractions of its length), all rigid solids.
export function tailFan(B, { n = 11, len: L = 2, base = 0.14, width = 0.28, tipW = 0.26, depth = 0.04, rest = 10, open = 84, color = '#3b2a1d', bands = [], at = 0.05, lift = 0 } = {}) {
  const { S, O } = B, tdir = S.tail.dir, v = S.body.v;
  const tUp0 = norm(sub(v, mul(tdir, dot(v, tdir)))), side = norm(cross(tdir, tUp0)); // side: +-X
  const origin = add(add(S.tail.base, mul(tdir, at * L)), mul(tUp0, lift)), c = (n - 1) / 2;
  const half = (x) => { const f = x / L; return f < 0.1 ? lerp(base, width * 0.85, f / 0.1) : f < 0.9 ? lerp(width * 0.85, width, (f - 0.1) / 0.8) : width * Math.sqrt(Math.max(0, 1 - ((f - 0.9) / 0.1) ** 2)) * 0.9 + tipW * 0.1 * (1 - (f - 0.9) / 0.1); };
  const outline = (x0, x1, k = 10) => { const xs = Array.from({ length: k + 1 }, (_, i) => lerp(x0, x1, i / k)); return [...xs.map((x) => [x, -half(x)]), ...xs.reverse().map((x) => [x, half(x)])].map(r4); };
  const fan = [];
  for (let i = 0; i < n; i++) {
    const r = ((i - c) / Math.max(1, c)) * rest / 2, d = norm(add(mul(tdir, Math.cos(r * DEG)), mul(side, Math.sin(r * DEG))));
    const lay = (c - Math.abs(i - c)) * depth * 0.55, o = add(origin, mul(tUp0, lay - c * depth * 0.3));
    const name = `tf${i + 1}`, X = d, Z = tUp0, Y = norm(cross(Z, X));
    O({ op: 'add_bone', name, parent: 'tail_1', head: r4(o), tail: r4(add(o, mul(d, L * 0.6))), role: 'tail' });
    const rot = r4(qToEulerXYZ(qFromBasis(X, Y, Z)));
    O({ op: 'add_solid', name: `${name}`, kind: 'extrude', center: r4(o), profile: outline(0, L, 6), depth, rotation: rot, bone: name, color, material: 'bird_plumage' });
    bands.forEach(([f0, f1, col], j) => O({ op: 'add_solid', name: `${name}b${j + 1}`, kind: 'extrude', center: r4(o), profile: outline(f0 * L, Math.min(f1, 0.999) * L, 4).map(([x, y]) => [x, r4(y * 1.02)]), depth: r4(depth * 1.35), rotation: rot, bone: name, color: col, material: 'bird_plumage' }));
    // (a positive turn about the fan's normal swings a blade toward -side, so the turn that takes a blade from its rest
    // splay r to f * open on the SAME side is r - f * open; the faction kit had f * open - r, which opened +-55 for 84)
    fan.push({ name, open: r - ((i - c) / Math.max(1, c)) * open });
  }
  O({ op: 'allow_overlap', a: 'tf*', b: 'tf*', why: 'tail feathers stack over each other, folded and fanned' });
  S.tailFan = { fan, up: tUp0, origin, open, rest };
  return S.tailFan;
}
// barred flight feathers on a SOLID folded hand (solidify'd): thin box strips across the hand's outer and inner faces
// at fractions ts of its length, `w` metres wide (along the hand), rigid on wing_3
export function handBars(B, { ts = [], w = 0.1, color = '#efeae0', span = [0.05, 0.95] } = {}) {
  const { S, P, O } = B, W_ = P.wing, th = W_.thick, hTip = S.wing.tip, Wr = S.wing.W, dn = S.wing.dn;
  ts.forEach((t, i) => {
    const st = (() => { const a = S.wing.handSt; let j = 0; while (j < a.length - 2 && t > a[j + 1].t) j++; const A = a[j], Bq = a[j + 1], k = clamp((t - A.t) / (Bq.t - A.t || 1), 0, 1); return { w: lerp(A.w, Bq.w, k), off: lerp3(A.off, Bq.off, k) }; })();
    const ax = lerp3(Wr, hTip, t), c0 = add(ax, st.off), X = norm(sub(hTip, Wr));
    for (const [sd, sx] of SIDES) {
      const nm = wingFrame(P, S, sx).nm, m = (q) => (sx > 0 ? q : mirX(q)), Xs = m(X), up = norm(sub(mul(m(dn), -1), mul(Xs, dot(mul(m(dn), -1), Xs))));
      const Z = norm(cross(Xs, up)), cc = add(m(c0), mul(up, (span[0] + span[1] - 1) * st.w));
      O({ op: 'add_solid', name: `hbar${i + 1}.${sd}`, kind: 'box', center: r4(cc), size: r4([w, st.w * 2 * (span[1] - span[0]), th * 2.3]), rotation: r4(qToEulerXYZ(qFromBasis(Xs, up, Z))), bone: `wing_hand.${sd}`, color, material: 'bird_plumage' });
      void nm;
    }
  });
  O({ op: 'allow_overlap', a: 'hbar*', b: 'fan*', why: 'bars painted on the folded primaries, the inner fans stacked under them' });
  O({ op: 'allow_overlap', a: 'hbar*', b: 'wing.*', why: 'barred primaries under the arm panel' });
}

// The wings are rigid panels / solids: the body skin should follow none of the wing bones (heat weights hand body
// skin near the folded hand to wing_3 and it tears when the wing opens). weight_edit remove along each wing bone.
// (weight_edit remove has a soft falloff that leaves a residue: the spheres are stacked close and applied `passes` times)
export function noWingSkin(B, { radius = null, passes = 2 } = {}) {
  const bones = B.boneList(), by = new Map(bones.map((b) => [b.name, b]));
  const D = B.P.D || 2;
  for (const n of ['wing_1.L', 'wing_2.L', 'wing_3.L', ...bones.filter((x) => /^wing_(arm|hand|pf\d+|fan\d+)\.L$/.test(x.name)).map((x) => x.name)]) {
    const b = by.get(n); if (!b) continue;
    const L = len(sub(b.tail, b.head)), steps = Math.max(1, Math.ceil(L / (0.1 * D)));
    for (let j = 0; j < (steps + 1) * passes; j++) { const i = j % (steps + 1); B.O({ op: 'weight_edit', mode: 'remove', bone: n, center: r4(lerp3(b.head, b.tail, i / steps)), radius: r4(radius ?? Math.max(0.25 * D, L / steps)), amount: 1, mirror: true }); }
  }
}

// Flank "side pockets" (ground birds): the flank feathers that cover the lower edge of the folded wing, so the wing
// reads as tucked INTO the body rather than a pad stuck on it. An ellipsoid on each flank whose top bulges just past
// the arm panel's lower edge (cover = how much of the panel height it hides); opening the wing lifts the edge out.
export function sidePockets(B, { cover = 0.22, rx = 0.32, rv = null, len: lenK = 0.62, t = [0.08, 0.9], color = null, out = 0.03, bone = 'hips' } = {}) {
  const { S, P, O } = B, u = S.body.u, W_ = P.wing, dn = S.wing.dn, st = S.wing.armSt;
  const pick = (tt) => { let j = 0; while (j < st.length - 2 && tt > st[j + 1].t) j++; const A = st[j], Bq = st[j + 1], k = clamp((tt - A.t) / (Bq.t - A.t || 1), 0, 1); const off = lerp3(A.off, Bq.off, k), w = lerp(A.w, Bq.w, k); const top = add(S.wing.E, mul(u, -W_.armLen * tt)); return { bot: add(add(top, off), mul(dn, w)), w, c: add(top, off) }; };
  const tm = (t[0] + t[1]) / 2, m = pick(tm), rV = rv ?? Math.max(0.15, W_.armH * 0.55);
  const dy = rV * (1 - cover * W_.armH / rV) ; // centre below the line the pocket's top reaches
  const lineTop = add(m.bot, mul(dn, -cover * W_.armH)), ctrY = add(lineTop, mul(dn, rV * 0.75));
  const fx = Math.sqrt(1 - 0.75 * 0.75), cx = m.c[0] + out - fx * rx; void dy;
  const ctr = [cx, ctrY[1], ctrY[2]];
  for (const [sd, sx] of SIDES) O({ op: 'add_shape', id: `pocket.${sd}`, kind: 'ellipsoid', center: r4(sx > 0 ? ctr : mirX(ctr)), radii: r4([rx, rV, W_.armLen * lenK]), rotation: [r4(-P.body.pitch), 0, 0], bone, blend: r4(rx * 0.5), material: P.plumageMaterial ?? 'bird_plumage', color: color ?? P.colors.flank ?? P.colors.plumage });
  return { ctr, rx, rV };
}

// ---------- posing ----------
export const QX = (d) => qAxis([1, 0, 0], d), QY = (d) => qAxis([0, 1, 0], d), QZ = (d) => qAxis([0, 0, 1], d);
// neck pose: pitch per bone (array, + = forward / down), yaw and roll spread over the bones by `share` (array of
// fractions, default even), head {pitch, yaw, roll}
export function neckSpec(B, { pitch = [], yaw = 0, roll = 0, share = null, head = {} } = {}) {
  const N = B.neckBones.length, sh = share || Array(N).fill(1 / N), out = {};
  for (let k = 0; k < N; k++) out[`neck_${k + 1}`] = qMul(QY(yaw * sh[k]), qMul(QX(pitch[k] || 0), QZ(roll * sh[k])));
  out.head = qMul(QY(head.yaw || 0), qMul(QX(head.pitch || 0), QZ(head.roll || 0)));
  return out;
}
export const addPitch = (a, b) => a.map((x, i) => (x || 0) + (b[i] || 0));
// a neck straightened (k = 0 bind curve .. 1 straight) along world direction `dir`, the head along `headDir`, under a
// body whose world rotation is `bodyQ` (hips; chest local identity): local quats for neck_1..N and head
export function neckReach(PO, B, { bodyQ = QI, dir, k = 1, headDir = null, headK = null }) {
  const N = B.neckBones.length, out = {}, by = PO.byName;
  let parentW = bodyQ;
  for (let i = 1; i <= N; i++) {
    const b = by.get(`neck_${i}`), d0 = norm(sub(b.tail, b.head));
    const want = qSlerp(parentW, qMul(qArc(d0, dir), QI), k); // world rotation: blend of riding the parent and pointing along dir
    const wq = k >= 1 ? qArc(d0, dir) : want;
    out[`neck_${i}`] = qMul(qInv(parentW), wq); parentW = wq;
  }
  const hb = by.get('head'), h0 = norm(sub(hb.tail, hb.head));
  const hw = qSlerp(parentW, qArc(h0, headDir || dir), headK ?? k);
  out.head = qMul(qInv(parentW), hw);
  return out;
}
// a neck laid along given world directions, one per bone (angles in the body's side plane, degrees from forward +Z
// toward up +Y), the head along `head` deg; k blends from the bind curve (0) to that shape (1)
export function neckChain(PO, B, { bodyQ = QI, angles, head = 0, k = 1 }) {
  const N = B.neckBones.length, out = {}, by = PO.byName, D = (a) => [0, Math.sin(a * DEG), Math.cos(a * DEG)];
  let parentW = bodyQ;
  for (let i = 1; i <= N; i++) {
    const b = by.get(`neck_${i}`), d0 = norm(sub(b.tail, b.head)), wq = qSlerp(parentW, qArc(d0, D(angles[i - 1])), k);
    out[`neck_${i}`] = qMul(qInv(parentW), wq); parentW = wq;
  }
  const hb = by.get('head'), h0 = norm(sub(hb.tail, hb.head));
  out.head = qMul(qInv(parentW), qSlerp(parentW, qArc(h0, D(head)), k));
  return out;
}
// mirror a wing-side rotation for the R side
export const wingPre = (qL) => ({ 'wing_1.L': qL, 'wing_1.R': qMir(qL) });

// ---------- clips ----------
// walk: feet alternate with a double support (duty > 0.5); in place: a planted foot slides back at exactly
// v = dist / T. Waddle: the body rolls over the planted leg and sways toward it; head bob via fn(t) extras.
export function walkClip(B, PO, { T = 1, dist = 1.5, duty = 0.62, lift = 0.25, bob = 0.04, lean = 0, roll = 0, sway = 0, yaw = 0, toeCurl = 40, tarsusSwing = 30, extra = () => ({}), name = 'walk', kind = 'walk' } = {}) {
  T = snapT(T);
  const v = dist / T, sw = v * duty * T, F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') }, tau0 = PO.legBind.L.tau, mid = duty / 2;
  const r = sampleClip(B, PO, name, T, (t) => {
    const feet = {};
    for (const [sd, ph] of [['L', 0], ['R', 0.5]]) {
      const x = ((t / T) + ph) % 1;
      let z, y = 0, tt = tau0, tq = QI;
      if (x < duty) z = sw / 2 - v * x * T;
      else { const k = (x - duty) / (1 - duty), c = toeCurl * Math.sin(Math.PI * k); z = -sw / 2 + sw * ease(k); y = lift * Math.sin(Math.PI * k) + B.P.legs.toe * Math.sin(c * DEG) * 0.9; tt = tau0 + tarsusSwing * Math.sin(Math.PI * k); tq = QX(c); }
      feet[sd] = { p: add(F0[sd], [0, y, z]), tarsus: tt, toes: tq };
    }
    const c = Math.cos(2 * Math.PI * (t / T - mid)); // +1 when the L foot is mid-stance, -1 the R
    const ry = bob * Math.cos(4 * Math.PI * (t / T - mid));
    const body = qMul(QY(yaw * c), qMul(QX(lean), QZ(-roll * c)));
    const ex = extra(t, c);
    return { ...ex, root: add([sway * c, ry, 0], ex.root || [0, 0, 0]), body: ex.body ? qMul(body, ex.body) : body, feet };
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind, duty };
  return r;
}
// steady flapping flight in place, lifted `lift` m; pose(t, w) gives the species' neck / legs / tail (merged over the
// defaults: feet tucked forward under the belly)
export function bigFly(B, PO, { T = 1.4, beats = 2, lift = 2, dist = 8, level = null, beatOpts = {}, bob = 0.12, tuck = [0, 0.3, -0.1], tarsusTuck = 100, toesTuck = 80, pose = () => ({}), name = 'fly', tailSpread = 1.2 } = {}) {
  T = snapT(T);
  const pitch = level ?? B.P.body.pitch, tb = T / beats, F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') };
  const r = sampleClip(B, PO, name, T, (t) => {
    const w = beat(t / tb, beatOpts), ph = (t / tb) % 1;
    const ry = lift + bob * Math.sin(2 * Math.PI * ph - 0.6); // rises on the downstroke
    const feet = {};
    for (const sd of ['L', 'R']) feet[sd] = { rel: true, p: add(F0[sd], tuck), tarsus: tarsusTuck, toes: QX(toesTuck) };
    const ex = pose(t, w, ph);
    return { root: [0, ry, 0], body: QX(pitch + 1.5 * Math.sin(2 * Math.PI * ph)), feet, wings: { L: w, R: w }, tailSpread, ...ex };
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind: 'fly', lift };
  return r;
}
// Raptor (aircraft) clips: soar (loop: flat wings with a little dihedral, tail fanned, tiny trims, the head turning),
// flap (loop: deep slow beats), stoop (one-shot: wings half folded back, talons thrust forward). Body centred on y = 0.
export function raptorClips(B, PO, { legTuck = 0, soarT = 4, flapT = 1.6, flapBeats = 2, stoopT = 0.7, dihedral = 5, spread = 1.6, flapAmp = [42, -38], soarDist = 0, flapDist = 0, legsFwd = null } = {}) {
  // the legs tucked back along the belly in every clip (the bind pose hangs them a little forward)
  const tuck = (g = 0) => Object.fromEntries(['L', 'R'].flatMap((sd) => [[`upperLeg.${sd}`, QX(legTuck * (1 - g))], [`foot.${sd}`, QX(legTuck * 0.6 * (1 - g))]]));
  // soar: slow trims, a gentle roll and pitch, the head looking down and about, tail twisting to steer
  const soar = sampleClip(B, PO, 'soar', soarT, (t) => {
    const x = t / soarT, s1 = Math.sin(2 * Math.PI * x), s2 = Math.sin(4 * Math.PI * x + 0.7);
    const look = track([[0, [0, 14]], [0.18 * soarT, [0, 14]], [0.32 * soarT, [38, 24]], [0.5 * soarT, [38, 24]], [0.64 * soarT, [-30, 20]], [0.84 * soarT, [-30, 20]], [soarT, [0, 14]]], t);
    const wL = { phi: dihedral + 2 * s2, twist: 2 * s1, sweep: 3 + 2 * s1 }, wR = { phi: dihedral - 2 * s2, twist: -2 * s1, sweep: 3 - 2 * s1 };
    return { ...headTurn(PO, { yaw: look[0], pitch: look[1], roll: look[0] * 0.15 }), root: [0, 0.06 * s1, 0], body: qMul(QZ(4 * s1), QX(-2 * s2)), wings: { L: wL, R: wR }, tail_1: qMul(QZ(6 * s1), QX(-3)), tailSpread: spread, ...tuck() };
  });
  // flap: deep slow beats; on the upstroke the hand sweeps back and twists (the wing flexes), on the downstroke it reaches
  const tb = flapT / flapBeats;
  const flap = sampleClip(B, PO, 'flap', flapT, (t) => {
    const ph = (t / tb) % 1, d = 0.55, k = ph < d ? ease(ph / d) : ease((ph - d) / (1 - d));
    const phi = ph < d ? lerp(flapAmp[0], flapAmp[1], k) : lerp(flapAmp[1], flapAmp[0], k);
    const up = ph >= d ? Math.sin(Math.PI * k) : 0, dn = ph < d ? Math.sin(Math.PI * k) : 0;
    const w = { phi, twist: -8 * dn + 14 * up, sweep: 6 + 26 * up - 4 * dn, yaw: 6 * up }; // (air wings: + yaw swings the whole wing back, + sweep the hand back)
    return { ...headTurn(PO, { pitch: 10 }), root: [0, -0.12 * Math.sin(2 * Math.PI * ph - 0.4), 0], body: QX(-2 * Math.sin(2 * Math.PI * ph)), wings: { L: w, R: w }, tail_1: QX(-2), tailSpread: 1.25, ...tuck() };
  });
  // stoop: wings swept back half folded, the talons swing forward, the head down at the target, then back to flight
  const stoop = sampleClip(B, PO, 'stoop', stoopT, (t) => {
    const k = track([[0, 0], [0.18, 1], [0.42, 1], [stoopT, 0]], t), g = track([[0, 0], [0.12, 0], [0.3, 1], [0.48, 1], [stoopT, 0]], t);
    const w = { phi: 14 * k, twist: 6 * k, sweep: 34 * k, yaw: 38 * k };
    const legs = { ...tuck(g), ...(legsFwd ? legsFwd(g) : {}) };
    return { ...headTurn(PO, { pitch: 30 * k }), root: [0, -0.15 * k, 0], body: QX(16 * k), wings: { L: w, R: w }, tail_1: QX(10 * k), tailSpread: 1 + 0.2 * (1 - k), ...legs };
  }, { loop: false });
  void soar; void flap; void stoop;
  return [{ clip: 'soar', seconds: soarT, metresPerLoop: soarDist, moveRate: +(soarDist / soarT).toFixed(3), kind: 'soar' }, { clip: 'flap', seconds: flapT, metresPerLoop: flapDist, moveRate: +(flapDist / flapT).toFixed(3), kind: 'flap' }];
}

// ======================================================================================================
// FLIPPERS, STRIPES, PLUMES, RAPTORS
// ======================================================================================================
// ---------- bills ----------
// Magellanic Penguin: stout, deep at the base, the culmen curving to a small hook
BILLS.penguin = [[0, 1, 1, 0], [0.3, 0.82, 0.84, 0.03], [0.62, 0.62, 0.66, 0.02], [0.84, 0.46, 0.52, -0.1], [0.95, 0.28, 0.34, -0.32], [1, 0.1, 0.14, -0.5]];
// Greater Rhea: short, broad and flat, a rounded tip (a ratite bill)
BILLS.rhea = [[0, 1, 1, 0], [0.3, 0.9, 0.7, -0.04], [0.65, 0.76, 0.5, -0.08], [0.9, 0.56, 0.36, -0.12], [1, 0.3, 0.2, -0.16]];
// Andean Condor: deep hooked bill, a long straight base, the hook at the tip
BILLS.condor = [[0, 1, 1, 0], [0.4, 0.78, 0.8, 0.02], [0.7, 0.6, 0.72, 0.04], [0.86, 0.44, 0.6, -0.16], [0.95, 0.26, 0.38, -0.55], [1, 0.08, 0.14, -0.95]];
// Harpy Eagle: very deep, short, hooked hard
BILLS.harpy = [[0, 1, 1, 0], [0.28, 0.86, 0.96, 0.08], [0.55, 0.66, 0.86, 0.1], [0.76, 0.46, 0.68, -0.1], [0.9, 0.26, 0.42, -0.55], [1, 0.08, 0.14, -1.1]];

// ---------- layout helpers ----------
// re-lay bones: map {name: [head, tail]} (L-side names get their R mirror). Edits the kit's move_joint ops in place
// (so every shape the kit placed from the old joints stays where it is); unknown bones are ignored.
export function relay(B, map) {
  for (const [nm, [h, t]] of Object.entries(map)) {
    const pairs = nm.endsWith('.L') ? [[nm, h, t], [nm.replace('.L', '.R'), mirX(h), mirX(t)]] : [[nm, h, t]];
    for (const [n, hh, tt] of pairs) for (const o of B.ops) if (o.op === 'move_joint' && o.bone === n) o.to = r4(o.end === 'head' ? hh : tt);
  }
}
export function dropShapes(B, re) {
  for (let i = B.ops.length - 1; i >= 0; i--) { const o = B.ops[i]; if ((o.op === 'add_shape' && re.test(o.id)) || (o.op === 'add_solid' && re.test(o.name))) B.ops.splice(i, 1); }
}
// the basis of a plate: X along `dir`, Z the normal (made perpendicular to X), Y = Z x X
export function plateRot(dir, nrm) { const X = norm(dir), Z = norm(sub(nrm, mul(X, dot(nrm, X)))), Y = cross(Z, X); return { X, Y, Z, rot: r4(qToEulerXYZ(qFromBasis(X, Y, Z))) }; }

// A stiff flipper on `bone` (L side given, mirrored): root point, direction to the tip, outward normal; outline by
// stations [t, lead half-width (toward `fwd`), trail half-width]; `fwd` picks which edge leads. Layers: outer (top
// colour, full outline, depth th), inner plate (pale, inset `inset` m, thin) on the inner face. band: {at (m from the
// root), len, color} = bird_signal flipper band, a closed box round the flipper.
export function paddle(B, { id = 'flipper', bone = 'wing_2', root, dir, normal, fwd = [0, 0, 1], length: L, stations, th = 0.05, top = '#151515', under = '#f0eee8', inset = 0.035, band = null, underFrom = 0.0 }) {
  const { O } = B;
  const at = (t) => { let i = 1; while (i < stations.length - 1 && stations[i][0] < t) i++; const p = stations[i - 1], q = stations[i], f = Math.max(0, Math.min(1, (t - p[0]) / (q[0] - p[0] || 1))); return [lerp(p[1], q[1], f), lerp(p[2], q[2], f)]; };
  let frame = null;
  for (const [sd, sx] of SIDES) {
    const m = (q) => (sx > 0 ? q : mirX(q)), R = m(root), { X, Y, Z, rot } = plateRot(m(dir), m(normal));
    if (sx > 0) frame = { X, Y, Z };
    const ys = dot(Y, fwd) >= 0 ? 1 : -1; // local +y toward the leading edge?
    const outline = (k, t0) => {
      const lead = [], trail = [];
      for (const [t, a, b] of stations) { if (t < t0) continue; const x = t * L; lead.push([x, ys * Math.max(0.005, a - k)]); trail.push([x, -ys * Math.max(0.005, b - k)]); }
      if (t0 > 0) { const [a, b] = at(t0); lead.unshift([t0 * L, ys * Math.max(0.005, a - k)]); trail.unshift([t0 * L, -ys * Math.max(0.005, b - k)]); }
      const pts = [...lead, ...trail.reverse()];
      return (ys > 0 ? pts.reverse() : pts).map(r4); // counter-clockwise in local xy
    };
    const bn = `${bone}.${sd}`;
    O({ op: 'add_solid', name: `${id}.${sd}`, kind: 'extrude', center: r4(R), profile: outline(0, 0), depth: r4(th), rotation: rot, bone: bn, color: top, material: 'bird_plumage' });
    // the pale underside: a thinner plate inset from the rim on the inner face (Z points outward)
    O({ op: 'add_solid', name: `${id}u.${sd}`, kind: 'extrude', center: r4(add(R, mul(Z, -th * 0.42))), profile: outline(inset, underFrom), depth: r4(th * 0.4), rotation: rot, bone: bn, color: under, material: 'bird_plumage' });
    if (band) { // the flipper band: a closed box round the flipper near its base
      const [a, b] = at(band.at / L), c = add(add(R, mul(X, band.at)), mul(Y, ys * (a - b) / 2));
      O({ op: 'add_solid', name: `${id}band.${sd}`, kind: 'box', center: r4(c), size: r4([band.len, a + b + 0.03, th + 0.035]), rotation: rot, chamfer: 0.008, bone: bn, color: '#ffffff', material: 'bird_signal' });
    }
  }
  return frame;
}

// the nearest point on a flesh group's real surface and the outward normal there
export function surfN(ops, p, { group = 'body' } = {}) {
  const st = replay(ops).state;
  const f = makeField(st.shapes.filter((x) => (x.group || 'body') === group && x.mode !== 'paint').map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] })));
  const h = 1e-3, grad = (q) => norm([f(add(q, [h, 0, 0])) - f(add(q, [-h, 0, 0])), f(add(q, [0, h, 0])) - f(add(q, [0, -h, 0])), f(add(q, [0, 0, h])) - f(add(q, [0, 0, -h]))]);
  let q = [...p];
  for (let i = 0; i < 16; i++) { const d = f(q); q = sub(q, mul(grad(q), d)); if (Math.abs(d) < 1e-4) break; }
  // makeField: negative inside, so the gradient points outward
  return { q, n: grad(q) };
}
// a stripe: a run of capsules in their OWN group lying on the body's real surface (each centre sunk so the capsule
// stands `proud` x radius above the skin). Its own mesh keeps the edge crisp however coarse the body is (as the kit's
// eyeArcs). pts world (L side; mirror adds R), radius number or per point. Rigid on `bone` unless rigid:false.
export function stripe(B, { id, pts, radius, color, mirror = false, proud = 0.35, bone = 'chest', group = null, detail = null, tris = 300, material = 'bird_plumage', rigid = true, surf = 'body' }) {
  const rAt = (i) => (Array.isArray(radius) ? radius[i] : radius), g = group || id;
  const c = pts.map((p, i) => { const { q, n } = surfN(B.ops, p, { group: surf }); return add(q, mul(n, -rAt(i) * (1 - proud))); });
  for (const [sd, sx] of mirror ? SIDES : [['', 1]]) {
    const m = (q) => (sx > 0 ? q : mirX(q)), gg = mirror ? `${g}.${sd}` : g, bn = mirror && bone.endsWith('.L') && sx < 0 ? bone.replace('.L', '.R') : bone;
    for (let i = 0; i < c.length - 1; i++) B.O({ op: 'add_shape', id: `${id}${i}${sd ? '.' + sd : ''}`, kind: 'capsule', ...(rigid ? { rigid: true } : {}), from: r4(m(c[i])), to: r4(m(c[i + 1])), radius: r4([rAt(i), rAt(i + 1)]), bone: bn, group: gg, color, material, blend: r4(Math.min(rAt(i), rAt(i + 1)) * 0.6) });
    B.O({ op: 'settings', groupDetail: { [gg]: r4(detail ?? Math.min(...pts.map((_, i) => rAt(i))) * 0.55) }, groupTris: { [gg]: tris } });
  }
  return c;
}
// points around a horizontal ring of an upright body: centre [x0=0, y, z0], radii [rx, rz], angles (deg, 0 = +Z front,
// 90 = +X left)
export const ring = (y, z0, rx, rz, degs) => degs.map((a) => [rx * Math.sin(a * Math.PI / 180), y, z0 + rz * Math.cos(a * Math.PI / 180)]);

// ---------- posing ----------
export const sideQ = (qL) => ({ L: qL, R: qMir(qL) });
export const both = (name, qL) => ({ [`${name}.L`]: qL, [`${name}.R`]: qMir(qL) });

// ---------- loose plumes (rhea wings) ----------
// Long soft wing plumes as flat extruded blades, rigid on the folded wing's bones (replaces the kit's arm / hand
// panels: a big flat panel reads as a boxy pad). part 'arm': blades hang from the top edge of the folded arm panel at
// fractions ts of its length, down the panel plane, slanted back `slant` deg; part 'hand': from the hand's upper edge,
// drooping back over the rump `slant` deg below the body axis. lens = blade lengths (m), width = max half-width, th =
// thickness, lay = outward step per blade (m), colors [base, tip] with the tip colour on the last tipFrac.
// hang: {at (0 top .. 1 bottom of the arm panel), flare (deg out from vertical), clear (m off the body side)}: the
// blades start on the body's side at that height and hang down (world vertical, flared out), not down the panel plane.
export function plumes(B, { id = 'plume', part = 'arm', ts, lens, slant, width = 0.2, th = 0.05, lay = 0.012, colors, tipFrac = 0.3, out = 0, shape = null, hang = null, s0 = 0.075 }) {
  const { S, P, O } = B, W_ = P.wing, u = S.body.u, back = mul(u, -1), dn = S.wing.dn, nm = wingFrame(P, S, 1).nm;
  const st = part === 'arm' ? S.wing.armSt : S.wing.handSt;
  const interp = (t) => { let j = 0; while (j < st.length - 2 && t > st[j + 1].t) j++; const A = st[j], Bq = st[j + 1], k = Math.max(0, Math.min(1, (t - A.t) / (Bq.t - A.t || 1))); return { w: lerp(A.w, Bq.w, k), off: lerp3(A.off, Bq.off, k) }; };
  const sh = shape || [[0, 0.55], [0.15, 0.9], [0.55, 1], [0.82, 0.78], [0.94, 0.45], [1, 0.12]];
  const made = [];
  ts.forEach((t, i) => {
    const s = interp(t), L = lens[i], a = slant[i] * Math.PI / 180;
    let base, d;
    let nrm = nm;
    if (part === 'arm' && hang) {
      const c = add(add(S.wing.E, mul(u, -W_.armLen * t)), s.off), p = add(c, mul(dn, -s.w * (1 - 2 * hang.at)));
      const hit = surfaceHit(B.ops, [0, p[1], p[2]], [1, 0, 0], { maxT: 4 });
      const f = (hang.flare ?? 6) * Math.PI / 180, down = [Math.sin(f), -Math.cos(f), 0];
      base = [hit[0] + (hang.clear ?? 0.04), p[1], p[2]]; d = norm(add(mul(down, Math.cos(a)), mul(back, Math.sin(a)))); nrm = [Math.cos(f), Math.sin(f), 0];
    } else if (part === 'arm') { const c = add(add(S.wing.E, mul(u, -W_.armLen * t)), s.off); base = add(c, mul(dn, -s.w * (1 - 2 * s0))); d = norm(add(mul(dn, Math.cos(a)), mul(back, Math.sin(a)))); }
    else { const c = add(lerp3(S.wing.W, S.wing.tip, t), s.off); base = add(c, mul(dn, -s.w * 0.6)); d = norm(add(mul(back, Math.cos(a)), mul(dn, Math.sin(a)))); }
    base = add(base, mul(nrm, out + lay * i));
    const prof = (x0, x1) => { const pts = sh.filter(([f]) => f >= x0 - 1e-6 && f <= x1 + 1e-6); if (pts[0][0] > x0) pts.unshift([x0, lerp(...hw(x0))]); return [...pts.map(([f, w]) => [f * L, -w * width]), ...pts.slice().reverse().map(([f, w]) => [f * L, w * width])].map(r4); };
    const hw = (f) => { let j = 0; while (j < sh.length - 2 && f > sh[j + 1][0]) j++; const A = sh[j], Bq = sh[j + 1]; return [A[1], Bq[1], (f - A[0]) / (Bq[0] - A[0] || 1)]; };
    for (const [sd, sx] of SIDES) {
      const m = (q) => (sx > 0 ? q : mirX(q)), { rot } = plateRot(m(d), m(nrm)), bone = `wing_${part === 'arm' ? 'arm' : 'hand'}.${sd}`;
      const pr = (x0, x1) => { const p = prof(x0, x1); return p; };
      O({ op: 'add_solid', name: `${id}${i + 1}.${sd}`, kind: 'extrude', center: r4(m(base)), profile: pr(0, 1), depth: r4(th), rotation: rot, bone, color: colors[0], material: 'bird_plumage' });
      if (colors[1]) O({ op: 'add_solid', name: `${id}${i + 1}t.${sd}`, kind: 'extrude', center: r4(m(base)), profile: pr(1 - tipFrac, 1).map(([x, y]) => [x, r4(y * 1.04)]), depth: r4(th * 1.3), rotation: rot, bone, color: colors[1], material: 'bird_plumage' });
    }
    made.push({ base, d, L });
  });
  return made;
}
// A fringe of loose blades on one bone (a shaggy rump, a ruff): bases on the real surface hit by rays from `from` along
// rayDirs, each blade along dirs[i], width / length per blade, outline RAG-like `shape`. Names `${id}${i}`.
export function fringe(B, { id, from, rayDirs, dirs, lens, width = 0.25, th = 0.05, bone = 'hips', color, shape = null, sink = 0.08, maxT = 6 }) {
  const sh = shape || [[0, 0.55], [0.15, 0.9], [0.55, 1], [0.82, 0.78], [0.94, 0.45], [1, 0.12]];
  rayDirs.forEach((rd, i) => {
    const hit = surfaceHit(B.ops, from, rd, { maxT }), base = add(hit, mul(norm(rd), -sink)), L = lens[i];
    const { rot } = plateRot(dirs[i], rd);
    const prof = [...sh.map(([f, w]) => [f * L, -w * width]), ...sh.slice().reverse().map(([f, w]) => [f * L, w * width])].map(r4);
    B.O({ op: 'add_solid', name: `${id}${i + 1}`, kind: 'extrude', center: r4(base), profile: prof, depth: r4(th), rotation: rot, bone, color: Array.isArray(color) ? color[i % color.length] : color, material: 'bird_plumage' });
  });
}

// ---------- soaring raptors (condor, harpy) ----------
// The raptor build of ../birds/bn_redtail.gen.mjs with the loop lengths open: bigbird(spec) with broad wings, no leg
// bands (bird_signal goes on the patagial tags), paint(B) for the species, rigid wings (no body skin on wing bones), the
// tucked feet riding only the legs, patagial tags, raptorClips. opts: paint, tagAt, tagSpan, tagChord, legTuck,
// soarT, flapT, flapBeats, stoopT, dihedral, spread, soarDist, flapDist, flapAmp, talons (stoop: how far the legs swing
// forward, 1 = the hawk's), after(B, PO) for extra bones / clips before the audit.
export function raptor(spec, opts = {}) {
  const B = bigbird(spec), S = B.S, O = B.O;
  for (const sd of ['L', 'R']) { const i = B.ops.findIndex((o) => o.id === `band.${sd}`); if (i >= 0) B.ops.splice(i, 1); }
  O({ op: 'settings', groupDetail: { 'band.L': null, 'band.R': null } });
  opts.paint?.(B, S, O);
  if (opts.splitLegs) splitLegs(B, { tris: opts.splitLegs });
  noWingSkin(B, { radius: opts.noSkinR ?? 0.8 });
  for (const bn of ['chest', 'neck_1', 'neck_2', 'hips']) for (const at of ['foot.L.tail', 'toes.L.mid', 'toes.L.tail']) O({ op: 'weight_edit', mode: 'remove', bone: bn, center: at, radius: 0.3, amount: 1, mirror: true });
  patagialTag(B, { at: opts.tagAt ?? 0.5, span: opts.tagSpan ?? 0.4, chord: opts.tagChord ?? 0.28 });
  const PO = makePoser(B), g0 = opts.talons ?? 1;
  const legsFwd = (g) => Object.fromEntries(['L', 'R'].flatMap((sd) => [[`upperLeg.${sd}`, QX(10 * g * g0 - 28 * (1 - g))], [`lowerLeg.${sd}`, QX(-60 * g * g0)], [`foot.${sd}`, QX(60 * g * g0 - 16.8 * (1 - g))], [`toes.${sd}`, QX(-30 * g)]]));
  const moves = raptorClips(B, PO, { legTuck: opts.legTuck ?? -28, soarT: opts.soarT ?? 4, flapT: opts.flapT ?? 1.6, flapBeats: opts.flapBeats ?? 2, stoopT: opts.stoopT ?? 0.7, dihedral: opts.dihedral ?? 6, spread: opts.spread ?? 1.55, soarDist: opts.soarDist ?? 32, flapDist: opts.flapDist ?? 11, flapAmp: opts.flapAmp ?? [42, -38], legsFwd });
  opts.after?.(B, PO);
  O({ op: 'mech_audit', loops: true, ground: false });
  return { B, moves, PO };
}
// do the two tucked feet reach within a voxel of each other? One 'legs' mesh then fuses them at x = 0, and each foot
// drags the other.
function feetTouch(B, P) {
  const voxel = P.groupDetail?.legs ?? P.legDetail ?? P.legs.tarsusR * 0.7;
  return B.ops.some((o) => o.op === 'add_shape' && o.mode !== 'paint' && /^(toe|claw)\d+\.L$/.test(o.id || '') && [o.from, o.to].some((p) => Array.isArray(p) && 2 * (p[0] - Math.max(...[o.radius].flat())) < voxel));
}
// split the kit's shared 'legs' group (and 'tibia') into one mesh per side: the two big feet of a raptor tucked under
// its chest otherwise share one skin and heat weights bleed between them where the toes come close
export function splitLegs(B, { tris = 450, groups = ['legs', 'tibia'] } = {}) {
  const st = B.ops.find((o) => o.op === 'settings' && o.groupDetail?.legs != null);
  for (const o of B.ops) if (o.op === 'add_shape' && groups.includes(o.group ?? (o.id?.startsWith('tibia') ? 'tibia' : null))) { const m = /\.([LR])$/.exec(o.id || ''); if (m) o.group = `${o.group ?? 'tibia'}.${m[1]}`; }
  const gd = {}, gt = {};
  for (const g of groups) for (const sd of ['L', 'R']) { gd[`${g}.${sd}`] = st?.groupDetail?.[g] ?? null; gt[`${g}.${sd}`] = g === 'legs' ? tris : Math.round(tris * 0.3); }
  B.O({ op: 'settings', groupDetail: Object.fromEntries(Object.entries(gd).filter(([, v]) => v != null)), groupTris: gt });
}

// ======================================================================================================
// CUSTOM BILLS, PUPILS
// ======================================================================================================
// replaceBill(B, {upper, lower}): swap the kit's bill_upper / bill_lower shapes (songbird() writes them) for custom
// lofts. Each of upper / lower: {stations: [[t, halfW, halfH, up]...] in metres (t 0..1 along the bill axis from `from`
// to `to`; up = offset of the section centre along the bill's up vector), from, to, color}. The bill axis frame:
// S.bill.dir (forward, dropped), S.bill.up (up).
export function replaceBill(B, { upper, lower }) {
  const { S, ops } = B, up = S.bill.up;
  const mk = (id, spec, bone, group) => ({ op: 'add_shape', id, kind: 'loft', from: r4(spec.from), to: r4(spec.to), front: r4(up), bone, group,
    sections: loftSections(spec.from, spec.to, up, spec.stations.map(([t, w, h, o, n]) => ({ t, w, h, n: n ?? 2, off: mul(up, o) }))), color: spec.color, material: 'bird_bill', blend: r4(spec.blend ?? 0.01) });
  const iu = ops.findIndex((o) => o.id === 'bill_upper'), il = ops.findIndex((o) => o.id === 'bill_lower');
  if (upper) ops[iu] = mk('bill_upper', upper, 'head', 'bill');
  if (lower) ops[il] = mk('bill_lower', lower, 'jaw', 'jaw');
}
// parrotBill(B, {len, depth, width, upper, lower, lowerLen}): a parrot's deep hooked bill. The upper mandible arches
// (culmen) and hooks steeply down at the tip; the lower mandible is a deep, broad, short scoop whose tip turns up inside
// the hook. len = forward reach of the upper (bill axis), depth = total depth at the base.
export function parrotBill(B, { len: L, depth: Db, width: Wd, upper, lower, lowerLen = 0.62, hook = 0.95 }) {
  const { S } = B, base = S.bill.base, dir = S.bill.dir;
  const back = add(base, mul(dir, -L * 0.18));
  const hw = Wd / 2;
  // upper: [t, halfW, halfH, centre-up] (t along back..tip)
  const ust = [[0, hw * 1.0, Db * 0.3, Db * 0.2], [0.2, hw * 1.0, Db * 0.32, Db * 0.2], [0.45, hw * 0.9, Db * 0.3, Db * 0.12], [0.65, hw * 0.75, Db * 0.27, 0],
    [0.8, hw * 0.55, Db * 0.23, -Db * 0.12 * hook], [0.92, hw * 0.35, Db * 0.17, -Db * 0.26 * hook], [1, hw * 0.12, Db * 0.08, -Db * 0.38 * hook]];
  const utip = add(base, mul(dir, L));
  // lower: deep under the upper's base, rising to a blunt edge under the hook
  const ltip = add(base, mul(dir, L * lowerLen));
  const lst = [[0, hw * 0.95, Db * 0.25, -Db * 0.28], [0.3, hw * 0.94, Db * 0.26, -Db * 0.28], [0.62, hw * 0.82, Db * 0.22, -Db * 0.25], [0.86, hw * 0.6, Db * 0.15, -Db * 0.18], [1, hw * 0.34, Db * 0.08, -Db * 0.12]];
  replaceBill(B, { upper: { from: back, to: utip, stations: ust, color: upper }, lower: { from: back, to: ltip, stations: lst, color: lower } });
  return { tip: utip, ltip };
}
// pupils(B, {r, color}): a black pupil on a pale iris (the kit's eye sphere is the iris colour), in the eyes group
export function pupils(B, { k = 0.48, color = '#070606', out = 0.62 } = {}) {
  const { S, O } = B, er = S.eye.r;
  for (const [sd, sx] of SIDES) {
    const c = sx > 0 ? S.eye.c : mirX(S.eye.c), hc = sx > 0 ? S.head.Hc : mirX(S.head.Hc);
    const n = norm(sub(c, hc));
    O({ op: 'add_shape', id: `pupil.${sd}`, kind: 'sphere', center: r4(add(c, mul(n, er * out))), radius: r4(er * k), bone: 'head', group: 'eyes', color, material: 'bird_eye', blend: r4(er * 0.05) });
  }
}

// toucanBill(B, {len, depth, width, upper, lower}): a toucan's huge, laterally compressed bill: deep at the base,
// the culmen curving gently down to a small hook, the lower mandible slimmer and slightly shorter.
export function toucanBill(B, { len: L, depth: Db, width: Wd, upper, lower, lowerLen = 0.96 }) {
  const { S } = B, base = S.bill.base, dir = S.bill.dir, hw = Wd / 2;
  const back = add(base, mul(dir, -L * 0.06));
  const ust = [[0, hw, Db * 0.3, Db * 0.2], [0.12, hw * 0.98, Db * 0.31, Db * 0.19], [0.35, hw * 0.88, Db * 0.27, Db * 0.14], [0.6, hw * 0.74, Db * 0.22, Db * 0.07],
    [0.82, hw * 0.58, Db * 0.17, -Db * 0.01], [0.94, hw * 0.4, Db * 0.11, -Db * 0.08], [1, hw * 0.14, Db * 0.045, -Db * 0.15]];
  const lst = [[0, hw * 0.94, Db * 0.2, -Db * 0.24], [0.35, hw * 0.84, Db * 0.16, -Db * 0.19], [0.7, hw * 0.66, Db * 0.12, -Db * 0.13], [0.92, hw * 0.42, Db * 0.07, -Db * 0.11], [1, hw * 0.18, Db * 0.03, -Db * 0.11]];
  const utip = add(base, mul(dir, L)), ltip = add(base, mul(dir, L * lowerLen));
  replaceBill(B, { upper: { from: back, to: utip, stations: ust, color: upper }, lower: { from: back, to: ltip, stations: lst, color: lower } });
  return { tip: utip, ltip, back };
}
// rigidBills(B): make the upper (group bill, on head) and lower (group jaw, on jaw) mandibles rigid parts: keratin does
// not bend, and a long thin bill skinned with heat weights stretches at the gape when the jaw opens.
export function rigidBills(B) {
  for (const o of B.ops) if (o.op === 'add_shape' && (o.group === 'bill' || o.group === 'jaw') && o.mode !== 'paint') o.rigid = true;
  B.O({ op: 'allow_overlap', a: 'bill*', b: 'jaw*', why: 'the upper mandible closes over the lower' });
}

// ======================================================================================================
// BODY BARS
// ======================================================================================================
// bodyBars(B, {id, at: [a...], ang, b0, color, radius, n, raised}): crisp bars round the underside of the body (the
// cuckoo's barred belly). Each bar lies at body coordinate a (fraction of the half length along the body axis u, + front)
// and runs round the cross-section from -ang to +ang degrees (0 = straight down, 90 = the flank), on the REAL blended
// body surface (ray from the body axis), as raised capsule segments (the ridge keeps vertices along it) with paint on top.
export function bodyBars(B, { id = 'bar', at = [], ang = 80, b0 = 0, color = '#3a3d42', radius = 0.012, n = 6, raised = true, bone = null, sink = 0.45 }) {
  const { S } = B, { v, bw, bd } = S.body, X = [1, 0, 0];
  at.forEach((a, i) => {
    const c = S.body.BF(0, a, b0), pts = [];
    for (let k = 0; k <= n; k++) {
      const th = (-ang + (2 * ang * k) / n) * DEG, d = norm(add(mul(X, Math.sin(th)), mul(v, -Math.cos(th))));
      const hit = surfaceHit(B.ops, c, d, { maxT: 3 * Math.max(bw, bd) });
      pts.push(add(hit, mul(d, -radius * sink)));
    }
    for (let k = 0; k < n; k++) mark(B, { id: `${id}${i}_${k}`, frame: 'world', kind: 'capsule', at: pts[k], to: pts[k + 1], radius, color, blend: radius * 0.4, ...(raised ? { raised: { bone: bone ?? (a < 0 ? 'hips' : 'chest') } } : {}) });
  });
}
// ZYGO: zygodactyl toes for the kit's legs.toeSet (two forward, two back: cuckoos, parrots, woodpeckers)
export const ZYGO = [[-14, 0.9], [14, 1.0], [165, 0.9], [-160, 0.75]];

// Mute Swan: long and fairly flat, little taper, rounded tip with the black nail
BILLS.swan = [[0, 1, 1, 0], [0.3, 0.9, 0.8, -0.04], [0.62, 0.78, 0.58, -0.08], [0.86, 0.64, 0.44, -0.1], [0.96, 0.5, 0.34, -0.14], [1, 0.3, 0.24, -0.18]];
// Capercaillie: a stout pale hooked bill (a grouse's, big)
BILLS.caper = [[0, 1, 1, 0], [0.35, 0.86, 0.92, 0.06], [0.66, 0.62, 0.76, 0.02], [0.86, 0.38, 0.52, -0.32], [1, 0.1, 0.16, -0.8]];
// Peregrine: short, deep, hooked hard (a falcon's tooth is below the shape's resolution)
BILLS.falcon = [[0, 1, 1, 0], [0.3, 0.82, 0.92, 0.06], [0.58, 0.6, 0.8, 0.06], [0.78, 0.4, 0.62, -0.16], [0.92, 0.22, 0.38, -0.6], [1, 0.08, 0.14, -1.1]];
// Eagle-Owl: small hooked bill pointing down out of the facial disc
BILLS.owl = [[0, 1, 1, 0], [0.35, 0.8, 0.9, 0.04], [0.65, 0.56, 0.7, -0.06], [0.86, 0.32, 0.46, -0.4], [1, 0.08, 0.14, -0.95]];

export function dropClip(B, name) {
  const i = B.ops.findIndex((o) => o.op === 'add_clip' && o.name === name);
  if (i >= 0) B.ops.splice(i, 1);
}

// ======================================================================================================
// HELD BONES, LADDER TAILS, PLANE SOLIDS, TRAIN
// ======================================================================================================
// holdBone(op, bone, deg, axis): add a constant local rotation (deg about axis, default X = pitch) to one bone over a
// whole sampled clip op (made by sampleClip): e.g. the tail held cocked up through a hop. Keys are created from the
// root's times when the clip does not move that bone. pre = true multiplies on the left (parent side).
export function holdBone(op, bone, deg, { axis = [1, 0, 0], fn = null } = {}) {
  const times = op.root.map(([t]) => t), dur = op.duration;
  const old = op.quats[bone] ? new Map(op.quats[bone].map(([t, q]) => [t, q])) : null;
  op.quats[bone] = times.map((t) => {
    const q0 = old?.get(t) ?? [0, 0, 0, 1], d = fn ? fn(t, dur) : deg;
    return [t, qMul(qAxis(axis, d), q0).map((x) => Math.round(x * 1e6) / 1e6)];
  });
  return op;
}

// ladderTail(B, {outline, steps, white, black, band, tip}): a strongly graduated tail (blue magpie): replaces the kit's
// tail loft sections with `outline` ([[t, w frac of tail.width]...]) and paints each feather pair's end (the steps,
// [[t, w frac at the feather's own end]...], outermost first, the central pair last at t = 1) with a white tip and a
// black subterminal band, only across that pair's lateral strip (between the next pair in and its own edge).
export function ladderTail(B, { outline, steps, white = '#f3f4f1', black = '#121316', band = 0.03, tip = 0.026, over = 0.15, raised = 1.25 }) {
  const { P, ops } = B, T_ = P.tail, th = T_.thick, i = ops.findIndex((o) => o.id === 'tail');
  const o = ops[i];
  o.sections = loftSections(o.from, o.to, o.front, outline.map(([t, w], k) => ({ t, w: T_.width * w, h: th * (k === 0 ? 1.5 : k === 1 ? 1.2 : t > 0.9 ? 0.85 : 1) })));
  steps.forEach(([t, w], k) => {
    const inner = steps[k + 1] ? steps[k + 1][1] : 0, s0 = inner, s1 = w + over;
    const sides = inner === 0 ? [[-s1, s1]] : [[s0, s1], [-s1, -s0]];
    sides.forEach(([a, b], j) => {
      // raised: a low ridge of flesh under each band (keeps vertices there through the simplifier), clamped to the outline
      if (raised) for (const [nm, ta, tb, c] of [['band', t - tip - band, t - tip, black], ['tip', t - tip, t - 0.004, white]]) {
        const lo = Math.max(-w, Math.min(a, b)), hi = Math.min(w, Math.max(a, b)), sm = (lo + hi) / 2, tm = (ta + tb) / 2;
        const side = norm(cross(B.S.tail.dir, B.S.body.v)), ctr = add(lerp3(B.S.tail.base, B.S.tail.tip, tm), mul(side, sm * T_.width));
        B.O({ op: 'add_shape', id: `tr_${nm}${k}_${j}`, kind: 'ellipsoid', center: r4(ctr), radii: r4([Math.max(0.012, (hi - lo) / 2 * T_.width * 0.95), th * raised, Math.max(0.012, (tb - ta) / 2 * T_.len)]), rotation: [r4(-P.body.pitch + (T_.droop || 0)), 0, 0], bone: tm < 0.3 ? 'tail_1' : 'tail_2', color: c, material: P.plumageMaterial ?? 'bird_plumage', blend: r4(th * 0.3) });
      }
      tailMark(B, { id: `pt_tband${k}_${j}`, t: [t - tip - band, t - tip + 0.004], s: [a, b], color: black, blend: 0.006 });
      tailMark(B, { id: `pt_ttip${k}_${j}`, t: [t - tip, t + 0.03], s: [a, b], color: white, blend: 0.006 });
    });
  });
}

// Red Junglefowl / peafowl: a gamebird's bill: short, stout at the base, the culmen arching down to a blunt point
BILLS.fowl = [[0, 1, 1, 0], [0.3, 0.84, 0.86, 0.04], [0.6, 0.6, 0.64, -0.02], [0.84, 0.36, 0.42, -0.16], [1, 0.1, 0.14, -0.34]];
// Brahminy Kite: a small, sharply hooked bill
BILLS.kite = [[0, 1, 1, 0], [0.32, 0.8, 0.9, 0.05], [0.6, 0.58, 0.74, 0.04], [0.8, 0.38, 0.56, -0.16], [0.93, 0.2, 0.34, -0.6], [1, 0.07, 0.12, -1.0]];
// Steller's Sea Eagle: colossal, very deep and arched, laterally compressed, a big hook
BILLS.seaeagle = [[0, 1, 1, 0], [0.3, 0.86, 1.0, 0.03], [0.55, 0.72, 0.94, 0.0], [0.75, 0.54, 0.78, -0.1], [0.88, 0.36, 0.52, -0.22], [0.96, 0.2, 0.3, -0.2], [1, 0.08, 0.14, -0.62]];
// (the kit aims the lower mandible at the second-last section's drop: kept small so the jaw closes along the culmen)

// ---------- flat outline solids in any plane ----------
// planeSolid(B, {name, origin, X, Y, profile, th, bone, color, material, mirror}): an extruded outline lying in the
// plane spanned by world directions X (local x) and Y (local y), through `origin`, `th` thick along X x Y. The profile is
// made counter-clockwise. mirror: also the R copy (x -> -x, name .L -> .R, bone .L -> .R).
export function planeSolid(B, { name, origin, X, Y, profile, th = 0.04, bone, color, material = 'bird_plumage', mirror = false }) {
  const Xn = norm(X), Yn = norm(Y.map((v, i) => v - Xn[i] * (Y[0] * Xn[0] + Y[1] * Xn[1] + Y[2] * Xn[2]))), Z = cross(Xn, Yn);
  let area = 0; for (let i = 0; i < profile.length; i++) { const a = profile[i], b = profile[(i + 1) % profile.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const prof = (area < 0 ? [...profile].reverse() : profile).map(r4);
  const one = (nm, o, x, y, bn) => { const z = cross(x, y); B.O({ op: 'add_solid', name: nm, kind: 'extrude', center: r4(o), profile: prof, depth: r4(th), rotation: r4(qToEulerXYZ(qFromBasis(x, y, z))), bone: bn, color, material }); };
  one(name, origin, Xn, Yn, bone);
  if (mirror) { // mirrored plane: flip the X axis of the frame (keeps it right-handed by flipping Z too)
    const xm = mirX(Xn), ym = mirX(Yn);
    let pr = prof; const zc = cross(xm, ym); void zc;
    B.O({ op: 'add_solid', name: name.replace('.L', '.R'), kind: 'extrude', center: r4(mirX(origin)), profile: pr, depth: r4(th), rotation: r4(qToEulerXYZ(qFromBasis(xm, ym, cross(xm, ym)))), bone: bone.replace('.L', '.R'), color, material });
  }
  void Z; return { X: Xn, Y: Yn };
}
// a curved feather blade (sickle, train feather) in a plane: centreline = Bezier through ctrl ([x, y] local metres from
// origin), half-width w(t) = lerp(w0, w1, t) with a rounded tip; returns the world points of the centreline
export function bezier2(ctrl, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; let pts = ctrl.map((p) => [...p]);
    while (pts.length > 1) pts = pts.slice(1).map((p, j) => [pts[j][0] + (p[0] - pts[j][0]) * t, pts[j][1] + (p[1] - pts[j][1]) * t]);
    out.push(pts[0]);
  }
  return out;
}
export function curveBlade(B, { name, origin, X, Y, ctrl, w0 = 0.1, w1 = 0.04, th = 0.035, n = 10, bone, color, material = 'bird_plumage', mirror = false, wfn = null }) {
  const c = bezier2(ctrl, n), up = [], lo = [];
  c.forEach((p, i) => {
    const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], d = norm([b[0] - a[0], b[1] - a[1], 0]), nn = [-d[1], d[0]];
    const t = i / n, w = wfn ? wfn(t) : (w0 + (w1 - w0) * t) * (t > 0.85 ? Math.sqrt(Math.max(0.05, 1 - ((t - 0.85) / 0.15) ** 2)) : 1);
    up.push([p[0] + nn[0] * w, p[1] + nn[1] * w]); lo.push([p[0] - nn[0] * w, p[1] - nn[1] * w]);
  });
  planeSolid(B, { name, origin, X, Y, profile: [...up, ...lo.reverse()], th, bone, color, material, mirror });
  const Xn = norm(X), Yn = norm(Y);
  return c.map(([x, y]) => add(origin, add(mul(Xn, x), mul(Yn, y))));
}

// foldPlate(B, {id, t:[t0,t1], s:[s0,s1], color, segs, thick, material}): a crisp coloured bar ON the folded arm panel
// (a wing bar, a coloured covert patch): `segs` thin rigid boxes on wing_2 following the panel's curve, standing just
// proud of its outer face (paint or a soft ridge in the middle of a coarse panel all but vanishes). t 0 front .. 1
// back, s 0 top .. 1 bottom, as the kit wingStrip. Names `${id}${k}.L/R`.
export function foldPlate(B, { id, t: [t0, t1], s: [s0, s1], color, segs = 3, thick = null, material = 'bird_plumage', proud = 1.0 }) {
  const { S, P, O } = B, u = S.body.u, W_ = P.wing, dn = S.wing.dn, st = S.wing.armSt;
  const ip = (t) => { let j = 0; while (j < st.length - 2 && t > st[j + 1].t) j++; const A = st[j], Bq = st[j + 1], k = Math.max(0, Math.min(1, (t - A.t) / (Bq.t - A.t || 1))); return { w: A.w + (Bq.w - A.w) * k, off: A.off.map((x, i) => x + (Bq.off[i] - x) * k) }; };
  const pick = (t, s) => { const q = ip(t), top = add(S.wing.E, mul(u, -W_.armLen * t)); return add(add(top, q.off), mul(dn, -q.w * (1 - 2 * s))); };
  const th = thick ?? W_.thick * 0.7;
  for (let k = 0; k < segs; k++) {
    const ta = t0 + ((t1 - t0) * k) / segs, tb = t0 + ((t1 - t0) * (k + 1)) / segs, sm = (s0 + s1) / 2;
    const a = pick(ta, sm), b = pick(tb, sm), c = mul(add(a, b), 0.5), al = norm(sub(b, a)), L = len(sub(b, a)) * 1.06, H = len(sub(pick((ta + tb) / 2, s1), pick((ta + tb) / 2, s0)));
    for (const [sd, sx] of SIDES) {
      const nm = wingFrame(P, S, sx).nm, alS = sx > 0 ? al : mirX(al), cc = add(sx > 0 ? c : mirX(c), mul(nm, W_.thick * proud + th / 2 - W_.thick * 0.5));
      const yA = norm(cross(alS, nm)), q = qFromBasis(nm, yA, alS);
      O({ op: 'add_solid', name: `${id}${k + 1}.${sd}`, kind: 'box', center: r4(cc), size: r4([th, H, L]), rotation: r4(qToEulerXYZ(q)), bone: `wing_arm.${sd}`, color, material });
    }
  }
  O({ op: 'allow_overlap', a: `${id}*`, b: 'wing.*', why: 'a coloured bar of feathers lying on the folded wing' });
}

// trainFan(B, {rows, rest, open, at, lift, depth, colors}): the peacock's TRAIN (long upper-tail coverts) as rows of
// feather blades on their own leaf bones tf<k> under tail_1, pivoting at the tail base about the tail plane's normal
// (poser key tailFan 0..1 spreads them, as the kit tailFan). rows: [{n, len, width, base, eye: f (fraction along the
// blade of the eye-spot centre), eyeR: [rx, ry] outer disc, offset (deg, the row's angular offset)}...]; the first row is
// on top. Each blade: an extruded outline (bronze-green), an eye-spot of two stacked discs (copper-gold, deep blue).
export function trainFan(B, { rows, rest = 24, open = 88, at = 0, lift = 0, depth = 0.035, color = '#4f6b2b', eyeOuter = '#b8892c', eyeMid = null, eyeInner = '#101d55', sides = 6, boneLen = null }) {
  const { S, O } = B, tdir = S.tail.dir, v = S.body.v;
  const tUp0 = norm(sub(v, mul(tdir, dot(v, tdir)))), side = norm(cross(tdir, tUp0));
  const origin = add(add(S.tail.base, mul(tdir, at)), mul(tUp0, lift)), fan = [];
  const disc = (rx, ry, cx) => Array.from({ length: sides }, (_, i) => { const a = (2 * Math.PI * i) / sides; return [r4(cx + rx * Math.cos(a)), r4(ry * Math.sin(a))]; });
  let k = 0;
  rows.forEach((R, ri) => {
    const L = R.len, c = (R.n - 1) / 2;
    const half = (x) => { const f = x / L; return f < 0.12 ? lerp(R.base, R.width * 0.5, f / 0.12) : f < 0.8 ? lerp(R.width * 0.5, R.width, (f - 0.12) / 0.68) : R.width * Math.sqrt(Math.max(0.02, 1 - ((f - 0.8) / 0.2) ** 2)); };
    const outline = () => { const xs = Array.from({ length: 7 }, (_, i) => (L * i) / 6); return [...xs.map((x) => [x, -half(x)]), ...xs.slice().reverse().map((x) => [x, half(x)])].map(r4); };
    for (let i = 0; i < R.n; i++) {
      const f = (i - c) / Math.max(1, c), r = f * rest / 2 + (R.offset ?? 0) * 0, d = norm(add(mul(tdir, Math.cos(r * DEG)), mul(side, Math.sin(r * DEG))));
      const o = add(origin, mul(tUp0, -ri * depth * 1.2 + (c - Math.abs(i - c)) * depth * 0.04));
      const name = `tf${++k}`, X = d, Z = tUp0, Y = norm(cross(Z, X)), rot = r4(qToEulerXYZ(qFromBasis(X, Y, Z)));
      O({ op: 'add_bone', name, parent: 'tail_1', head: r4(o), tail: r4(add(o, mul(d, Math.min(L * 0.6, boneLen ?? L * 0.6)))), role: 'tail' });
      O({ op: 'add_solid', name, kind: 'extrude', center: r4(o), profile: outline(), depth, rotation: rot, bone: name, color: R.color ?? color, material: 'bird_sheen' });
      if (R.eye) { // the eye-spot on the upper face (and the lower: the extrusions are centred, so they show both sides)
        const ex = R.eye * L, [rx, ry] = R.eyeR;
        O({ op: 'add_solid', name: `${name}e1`, kind: 'extrude', center: r4(o), profile: disc(rx, ry, ex), depth: r4(depth * 1.5), rotation: rot, bone: name, color: eyeOuter, material: 'bird_irid' });
        if (eyeMid) O({ op: 'add_solid', name: `${name}e2`, kind: 'extrude', center: r4(o), profile: disc(rx * 0.62, ry * 0.66, ex + rx * 0.08), depth: r4(depth * 2.0), rotation: rot, bone: name, color: eyeMid, material: 'bird_irid' });
        O({ op: 'add_solid', name: `${name}e3`, kind: 'extrude', center: r4(o), profile: disc(rx * 0.45, ry * 0.5, ex + rx * 0.12), depth: r4(depth * 2.5), rotation: rot, bone: name, color: eyeInner, material: 'bird_irid' });
      }
      const span = open * (R.openK ?? 1);
      // (a positive turn about the plane normal swings a blade toward -side, so the rest splay r counts as -r)
      fan.push({ name, open: -(f * span) + r });
    }
  });
  O({ op: 'allow_overlap', a: 'tf*', b: 'tf*', why: 'the train feathers stack over each other, folded and fanned' });
  S.tailFan = { fan, up: tUp0, origin };
  return S.tailFan;
}

// ======================================================================================================
// BILL PROPS
// ======================================================================================================
// billProp(B, {name, len, radius, colors, material, matOpts, back}): something held in the bill (the weaver's grass
// strip, the hamerkop's stick), generalised from as_baya's strand: two rigid capsules on a leaf bone `name` (child of
// head, pivot at the bill base). At bind it lies folded back along the head axis inside the skull (hidden; keep it
// scaled to 0.02 there). One rotation about the bone's local X takes it out: swing(down) gives that angle for the prop
// pointing along the bill turned `down` degrees below it (negative = above). set(spec, k, down, extraQ) writes the
// rotation and the scale (k 0 hidden .. 1 shown) into a pose spec. hide = [hy, hz] weights of the hidden direction
// (default back along the head axis; the hamerkop hides its stick down into the neck). The prop reaches len - (bill len) past the tip.
export function billProp(B, { name = 'strand', len = 0.32, radius = [0.014, 0.012, 0.008], colors = ['#9cab4a', '#b4b85a'], material = 'bird_grass', matOpts = { base: 'matte', rough: 0.8 }, groupTris = 160, detail = 0.006, hide = [-0.15, -1] }) {
  const S = B.S, H = S.head, P = S.bill.base;
  const hidD = norm(add(mul(H.hz, hide[1]), mul(H.hy, hide[0])));
  const swing = (down) => {
    const c = Math.cos(down * DEG), s = Math.sin(down * DEG), vis = norm(add(mul(S.bill.dir, c), mul(S.bill.up, -s)));
    return -Math.atan2(vis[1] * hidD[2] - vis[2] * hidD[1], vis[1] * hidD[1] + vis[2] * hidD[2]) / DEG;
  };
  const h0 = add(P, mul(hidD, 0.02)), h1 = add(P, mul(hidD, len)), hm = add(add(P, mul(hidD, len * 0.55)), mul(H.hy, 0.012));
  B.O({ op: 'add_material', name: material, ...matOpts });
  B.O({ op: 'add_bone', name, parent: 'head', head: r4(P), tail: r4(add(P, mul(hidD, 0.08))), role: 'jaw' });
  (B.props ||= []).push(name); // birdOps hides it in the clips that do not key it
  B.O({ op: 'add_shape', id: `${name}_a`, kind: 'capsule', rigid: true, from: r4(h0), to: r4(hm), radius: [radius[0], radius[1]], bone: name, group: `${name}_prop`, color: colors[0], material, blend: r4(Math.max(detail * 0.67, radius[1] * 0.3)) });
  B.O({ op: 'add_shape', id: `${name}_b`, kind: 'capsule', rigid: true, from: r4(hm), to: r4(h1), radius: [radius[1], radius[2]], bone: name, group: `${name}_prop`, color: colors[1], material, blend: r4(Math.max(detail * 0.67, radius[2] * 0.3)) });
  B.O({ op: 'settings', groupDetail: { [`${name}_prop`]: detail }, groupTris: { [`${name}_prop`]: groupTris } });
  for (const b of ['bod*', 'bill*', 'jaw*', 'eyes*']) B.O({ op: 'allow_overlap', a: `${name}*`, b, why: 'held in the bill; folded hidden inside the skull when not in use' });
  const set = (spec, k, down = 28, extraQ = null) => {
    const q = down === null ? [0, 0, 0, 1] : qAxis([1, 0, 0], swing(down)); // null = the bind fold (hidden)
    spec[name] = extraQ ? qMul(extraQ, q) : q;
    const sc = 0.02 + 0.98 * Math.max(0, Math.min(1, k));
    spec.scales = { ...(spec.scales || {}), [name]: [sc, sc, sc] };
    return spec;
  };
  return { name, swing, set, len };
}

// African Fish Eagle: a big, deep sea-eagle bill (smaller than Steller's), hooked
BILLS.fisheagle = [[0, 1, 1, 0], [0.3, 0.84, 0.96, 0.05], [0.56, 0.66, 0.86, 0.03], [0.78, 0.44, 0.64, -0.14], [0.92, 0.24, 0.38, -0.55], [1, 0.08, 0.14, -1.0]];
// Martial Eagle: short, deep, hooked hard (an Aquila-type bill)
BILLS.martial = [[0, 1, 1, 0], [0.3, 0.84, 0.94, 0.07], [0.56, 0.62, 0.82, 0.06], [0.78, 0.42, 0.62, -0.16], [0.92, 0.22, 0.36, -0.6], [1, 0.07, 0.13, -1.1]];
// Secretarybird: a short, hooked raptor bill
BILLS.secretary = [[0, 1, 1, 0], [0.32, 0.8, 0.92, 0.05], [0.6, 0.6, 0.76, 0.03], [0.82, 0.38, 0.54, -0.18], [0.94, 0.2, 0.32, -0.6], [1, 0.07, 0.12, -0.95]];
// Grey Crowned Crane: a short, straight, pointed bill
BILLS.crane = [[0, 1, 1, 0], [0.4, 0.74, 0.76, -0.02], [0.75, 0.46, 0.48, -0.04], [0.92, 0.24, 0.26, -0.06], [1, 0.08, 0.1, -0.08]];
// Ostrich: broad, flat, with a rounded tip (a ratite bill, wider than the rhea's)
BILLS.ostrich = [[0, 1, 1, 0], [0.3, 0.94, 0.66, -0.04], [0.65, 0.84, 0.48, -0.08], [0.9, 0.66, 0.34, -0.12], [1, 0.36, 0.2, -0.16]];

// ======================================================================================================
// THE POSER (one for every bird: long necks, extra leaf bones, feather fans, tail fans, `pre` and `set`)
// ======================================================================================================
const SPEC_KEYS = new Set(['root', 'body', 'pivot', 'feet', 'wings', 'tailSpread', 'scales', 'tailFan', 'pre', 'set']);
const CORE_BONES = new Set(['hips', 'chest', 'neck_1', 'neck_2', 'head', 'jaw', 'crest', 'tail_1', 'tail_2']);
const LEG_BONES = /^(upperLeg|lowerLeg|foot|toes)\./;
// makePoser(B, {strict}): PO.solve(spec) -> {lq, root, W, scales, offs}. A pose spec:
//   root [dx,dy,dz]; body (hips world quat); pivot 'hip'; feet {L:{p, tarsus, toes, rel, fwd}, R}; wings {L:{phi,
//   alpha, sigma, sweep, fan, ext}, R} (air wings: {phi, yaw, twist, sweep}); tailSpread; tailFan 0..1; scales {bone:
//   [sx,sy,sz]} (leaf bones); ANY bone name: its local quat (neck_3.., throat, a prop, a streamer);
//   pre {bone: quat} multiplied on the left of what the kit solved; set {bone: quat} written last (wings and legs too).
// A key that is not a bone or a pose field, or a wing / leg bone the kit solves itself, is NOT silently dropped: it is
// recorded in B.warnings (PO.warnings), or thrown with strict: true.
export function makePoser(B, { strict = false } = {}) {
  const PO = corePoser(B), names = new Set(PO.bones.map((b) => b.name));
  const feathers = B.P.air ? null : B.S.wing.feathers, handN = B.P.air ? null : wingFrame(B.P, B.S, 1).nm;
  const neckBones = PO.bones.filter((b) => /^neck_\d+$/.test(b.name)).map((b) => b.name);
  const warn = (msg) => { if (strict) throw new Error(`bird poser: ${msg}`); if (!B.warnings.includes(msg)) B.warnings.push(msg); };
  const solve = (spec = {}) => {
    const r = PO.solve(spec);
    let redo = false;
    for (const [k, q] of Object.entries(spec)) {
      if (SPEC_KEYS.has(k)) continue;
      if (!names.has(k)) { warn(`pose key '${k}' is not a bone of this bird or a pose field: ignored`); continue; }
      if (CORE_BONES.has(k)) continue; // corePoser wrote it
      if (/^wing_/.test(k)) { warn(`pose key '${k}': wing bones are solved from wings:{L,R}; key it with set:{} or pre:{} (ignored)`); continue; }
      if (LEG_BONES.test(k) && !B.P.air) { warn(`pose key '${k}': leg bones are solved from feet:{L,R}; key it with set:{} or pre:{} (ignored)`); continue; }
      r.lq[k] = q; redo = true;
    }
    for (const [k, q] of Object.entries(spec.pre || {})) { if (!names.has(k)) { warn(`pre: no bone '${k}'`); continue; } r.lq[k] = qMul(q, r.lq[k] || QI); redo = true; }
    if (B.S.tailFan) { const f = spec.tailFan ?? 0; for (const t of B.S.tailFan.fan) r.lq[t.name] = qAxis(B.S.tailFan.up, t.open * f); redo = true; }
    else if (spec.tailFan != null) warn("pose key 'tailFan' on a bird without a tail fan (tail.fan): ignored");
    if (feathers) for (const [sd, sx] of SIDES) { // the feather fans follow the hand's spread
      const sg = spec.wings?.[sd]?.sigma ?? 0, kc = clamp(sg / 60, 0, 1), fan = spec.wings?.[sd]?.fan ?? 1;
      feathers.forEach(([deg], i) => { const q = qAxis(handN, Math.min(sg, deg * kc * fan)); r.lq[`wing_pf${i + 1}.${sd}`] = sx > 0 ? q : qMir(q); });
      redo = true;
    }
    // a bird without folded wing panels (a penguin) has no folded-wing frame: a NaN local becomes identity
    for (const [k, q] of Object.entries(r.lq)) if (q.some((x) => !Number.isFinite(x))) { r.lq[k] = QI; redo = true; }
    for (const [k, q] of Object.entries(spec.set || {})) { if (!names.has(k)) { warn(`set: no bone '${k}'`); continue; } r.lq[k] = q; redo = true; }
    if (redo) r.W = PO.fk(r.lq, r.root, r.offs);
    return r;
  };
  return { ...PO, solve, neckBones, warnings: B.warnings };
}

// ======================================================================================================
// GAITS AND FLIGHT STYLES
// ======================================================================================================
// a loop length snapped to whole frames (a 0.62 s loop at 30 fps has no frame on its seam)
export function snapT(T, fps = 30) { return Math.max(2, Math.round(T * fps)) / fps; }

// gaitClip(B, PO, {kind: 'hop' | 'walk' | 'run' | 'waddle', ...}): a sampled in-place gait whose planted feet slide
// back at exactly dist / T (the returned .move carries metresPerLoop and seconds). Defaults scale with D; every option
// of hopClip / runClip / walkClip passes through. headBob (deg, walk / waddle): the head nods twice a loop.
export function gaitClip(B, PO, { kind = 'hop', headBob = 0, ...o } = {}) {
  const D = B.P.D;
  if (kind === 'hop') return hopClip(B, PO, { T: 0.4, dist: 0.475 * D, height: 0.1 * D, crouch: 0.03 * D, name: 'hop', ...o });
  if (kind === 'run') return runClip(B, PO, { T: 0.4, dist: 0.45 * D, lift: 0.06 * D, bob: 0.012 * D, name: 'run', ...o });
  if (kind === 'walk' || kind === 'waddle') {
    const wad = kind === 'waddle', T = o.T ?? 1;
    const extra = o.extra || (headBob ? (t) => headTurn(PO, { pitch: headBob * Math.sin((4 * Math.PI * t) / snapT(T)) }) : () => ({}));
    return walkClip(B, PO, { T, dist: (wad ? 0.28 : 0.32) * D, duty: 0.62, lift: (wad ? 0.04 : 0.055) * D, bob: 0.007 * D, lean: wad ? 2 : 3, roll: wad ? 6 : 2, sway: (wad ? 0.016 : 0.006) * D, yaw: wad ? 4 : 2, name: kind, kind, ...o, extra });
  }
  throw new Error(`bird gait: unknown kind '${kind}' (hop, walk, run, waddle)`);
}

// soar: the wings held open and flat with a little dihedral, slow trims and a gentle roll, the tail fanned, the head
// looking about; legs tucked. For birds with FOLDED wings in bind (aircraft raptors use raptorClips).
export function soarClip(B, PO, { T = 4, lift = null, dist = null, dihedral = 6, spread = null, tailSpread = 1.5, tuck = null, tarsusTuck = 100, roll = 4, name = 'fly' } = {}) {
  const D = B.P.D, sg = spread ?? B.S.wing.spread ?? 84, F0 = { L: PO.restFoot('L'), R: PO.restFoot('R') }, tk = tuck ?? [0, 0.12 * D, -0.05 * D];
  T = snapT(T); lift ??= 0.75 * D; dist ??= 4 * D;
  const r = sampleClip(B, PO, name, T, (t) => {
    const x = t / T, s1 = Math.sin(2 * Math.PI * x), s2 = Math.sin(4 * Math.PI * x + 0.7), s2b = Math.sin(0.7);
    const w = (sx) => ({ phi: dihedral + sx * 2 * (s2 - s2b), alpha: 90, sigma: sg, sweep: 0 });
    const feet = {};
    for (const sd of ['L', 'R']) feet[sd] = { rel: true, p: add(F0[sd], tk), tarsus: tarsusTuck, toes: qAxis([1, 0, 0], 80) };
    return { ...headTurn(PO, { yaw: 22 * s1, pitch: 8 - B.P.body.pitch * 0.85 }), root: [0, lift + 0.01 * D * s1, 0], body: qMul(qAxis([0, 0, 1], roll * s1), qAxis([1, 0, 0], B.P.body.pitch - 2 * (s2 - s2b))), feet, wings: { L: w(1), R: w(-1) }, tail_1: qAxis([1, 0, 0], -3), tailSpread };
  });
  r.move = { clip: name, seconds: T, metresPerLoop: dist, moveRate: +(dist / T).toFixed(3), kind: 'soar', style: 'soar', lift };
  return r;
}

// flightClip(B, PO, {style: 'bound' | 'steady' | 'soar' | 'hover', ...}): in-place flight, the body lifted `lift`.
//   bound  = `beats` flaps then the wings fold for a ballistic bound (finches, woodpeckers, jays);
//   steady = continuous flapping (pigeons, geese, herons);
//   soar   = wings held open, trims only (see soarClip);
//   hover  = fast beats in a fore-aft stroke plane, the body held `pitch` degrees above level, no travel.
// The open wing reaches wing.openSpan / openLen whatever the folded wing's size (B.S.wing.openK).
export function flightClip(B, PO, { style = 'bound', pitch = 50, beatOpts = {}, ...o } = {}) {
  const D = B.P.D, sg = B.S.wing.spread ?? 84;
  const bo = { up: 55, down: -42, open: sg, flexUp: 42, ...beatOpts };
  const base = { lift: 0.75 * D, bob: 0.035 * D, tuck: [0, 0.12 * D, -0.05 * D], tarsusTuck: 100, tailLift: (B.S.tail.droop || 0) - 2, name: 'fly' };
  let r;
  if (style === 'soar') r = soarClip(B, PO, { name: 'fly', ...o });
  else if (style === 'bound') r = flyClip(B, PO, { ...base, T: 0.7, style: 'bound', beats: 3, flapFrac: 0.6, dist: 1.8 * D, ...o, beatOpts: bo });
  else if (style === 'steady') r = flyClip(B, PO, { ...base, T: 0.5, style: 'steady', beats: 2, dist: 2.2 * D, ...o, beatOpts: bo });
  else if (style === 'hover') r = flyClip(B, PO, { ...base, T: 0.4, style: 'steady', beats: 4, dist: 0, bob: 0.01 * D, level: B.P.body.pitch - pitch, tailSpread: 1.5, tailLift: 14, ...o, beatOpts: { ...bo, up: 48, down: -48, flexUp: 20, ...beatOpts } });
  else throw new Error(`bird flight: unknown style '${style}' (bound, steady, soar, hover)`);
  r.move.kind = style === 'hover' ? 'hover' : style === 'soar' ? 'soar' : 'fly'; r.move.style = style;
  return r;
}

// display: the tail fan raised and spread (a turkey's strut, a grouse's lek pose), wings drooped; one-shot, feet planted
export function displayClip(B, PO, { T = 2, raise = 80, spread = 1, droop = 22, name = 'display' } = {}) {
  const QXd = (d) => qAxis([1, 0, 0], d);
  return sampleClip(B, PO, name, T, (t, x) => {
    const k = track([[0, 0], [0.22, 1], [0.75, 1], [1, 0]], x), f = track([[0, 0], [0.12, 0], [0.3, 1], [0.72, 1], [0.9, 0], [1, 0]], x);
    const w = { phi: -droop * k, alpha: droop * 0.85 * k, sigma: 12 * k };
    return { ...headTurn(PO, { pitch: -10 * k }), body: QXd(-6 * k), pivot: 'hip', tail_1: QXd(raise * k), tail_2: QXd(4 * k), tailFan: spread * f, wings: { L: w, R: w } };
  }, { loop: false });
}

// ======================================================================================================
// THE SPECIES CARD
// ======================================================================================================
const cloneDeep = (v) => (Array.isArray(v) ? v.map(cloneDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cloneDeep(x)])) : v);
// rename the kit's bird_* materials (team colour = bird_signal) to a faction prefix, in place
export function materials(ops, prefix = 'bird_') {
  if (prefix === 'bird_') return ops;
  const ren = (m) => (typeof m === 'string' && m.startsWith('bird_') ? prefix + m.slice(5) : m);
  for (const op of ops) { if (op.op === 'add_material') op.name = ren(op.name); if (op.material) op.material = ren(op.material); }
  return ops;
}
// a rig.json document object (the caller writes it; the kit never touches the disk)
export const doc = (name, ops, extra = {}) => ({ format: 'rig-forge/1', name, ...extra, ops });

const PAL = { plumage: '#7b6c4c', under: '#ece8de', head: '#7b6c4c', throat: '#e6e0d2', flank: '#cfc6b2', thigh: '#bdb19a', undertail: '#efebe2', wing: '#76664a', primaries: '#5f5240', fan: '#66583f', tail: '#6d5c42', rump: '#7f6f4c', leg: '#7d6553', claw: '#3a302a', scapular: '#7b6c4c' };
const BIG_TRIS = { body: 2550, legs: 700, bill: 170, jaw: 150, tibia: 240, 'wing.L': 500, 'wing.R': 500, eyes: 200 };
// Proportion presets per kind, in metres at the display length D0 they were drawn for (scaled by D / D0), and the
// kind's default clips. songbird = a robin-like passerine; big = a turkey-like gamebird; waterfowl = a goose;
// wader = a heron; raptor = a soaring hawk built with OPEN wings (an aircraft: soar / flap / stoop, talons as muzzle).
export const KINDS = {
  songbird: { D0: 2.0, spec: {
    maxTris: 7800, wingDetail: 0.02, legDetail: 0.011,
    body: { c: [0.7, -0.02], len: 0.76, depth: 0.62, width: 0.6, pitch: 34, breast: [0.92, 0.76, 0.6] },
    head: { c: [1.1, 0.27], r: [0.135, 0.135, 0.145], pitch: -4, forehead: [0.64, 0.56, 0.5] },
    neck: { r: 0.12 },
    bill: { len: 0.15, depth: 0.048, width: 0.046, kind: 'thin', drop: 4, color: '#2a241f', lowerColor: '#3a3128', y: -0.1, at: 0.82 },
    eye: { dir: [0.74, 0.22, 0.44], r: 0.038, color: '#0a0807', inset: 0.45 },
    tail: { len: 0.72, width: 0.15, base: 0.09, thick: 0.03, angle: 14, tip: 'notched' },
    wing: { bend: [0.5, 0.6], armLen: 0.5, armH: 0.29, handLen: 0.64, handW: 0.22, tipW: 0.1, tipIn: 0.06, thick: 0.026, gap: 0.005, tiltAdd: -14, fanW: 1.9, fanLen: 0.78 },
    legs: { x: 0.1, z: 0.05, tarsus: 0.37, tarsusAngle: 10, toe: 0.2, hallux: 0.15, toeR: 0.015, tarsusR: 0.017, thigh: null, tibiaR: 2.3, tibiaTo: 0.8, band: { at: 0.34, len: 0.3 } },
    colors: PAL },
    clips: { idle: {}, gait: { kind: 'hop' }, fly: { style: 'bound' }, peck: {} } },
  big: { D0: 6.2, spec: {
    maxTris: 7900, detail: 0.045, wingDetail: 0.045, legDetail: 0.04, groupTris: BIG_TRIS,
    body: { c: [2.42, -0.3], len: 3.0, depth: 2.05, width: 1.85, pitch: 24, breast: [0.9, 0.78, 0.64] },
    head: { c: [5.05, 1.6], r: [0.14, 0.16, 0.23], pitch: 4, forehead: [0.6, 0.55, 0.5] },
    neck: { bones: 4, via: [[3.75, 1.3], [4.45, 1.34]], radii: [0.44, 0.13], r: 0.14, gamma: 0.6 },
    bill: { len: 0.25, depth: 0.14, width: 0.12, kind: 'turkey', drop: 16, color: '#d8c7a5', y: -0.2, at: 0.82, lowerLen: 0.9 },
    eye: { dir: [0.74, 0.3, 0.36], r: 0.045, color: '#2a160c', inset: 0.4 },
    tail: { len: 0.6, width: 0.55, base: 0.45, thick: 0.14, droop: 12, grad: 0.5 },
    wing: { bend: [0.5, 0.66], armLen: 1.6, armH: 1.0, handLen: 1.95, handW: 0.58, tipW: 0.36, tipIn: 0.5, thick: 0.05, gap: 0.012, tiltAdd: -4, fans: 0, scap: 1.6, solid: true,
      feathers: [[12, 0.95, 1.15], [26, 0.88, 1.25], [42, 0.78, 1.35], [60, 0.66, 1.45]] },
    legs: { x: 0.46, z: 0.15, tarsus: 0.8, tarsusAngle: 6, toe: 0.6, hallux: 0.28, toeR: 0.078, tarsusR: 0.1, thigh: null, tibiaR: 2.3, tibiaFrom: 0.0, tibiaTo: 0.85, band: { at: 0.42, len: 0.2, r: 1.45 } },
    colors: { ...PAL, plumage: '#4a3524', head: '#6a7d92', under: '#3d2a1b', throat: '#b0463a', flank: '#3d2818', thigh: '#3a2a1e', undertail: '#4a3524', wing: '#5a4630', primaries: '#2b2521', fan: '#2b2521', tail: '#3d2a1b', rump: '#4a3524', leg: '#b98a7a', scapular: '#4a3524' } },
    clips: { idle: {}, gait: { kind: 'walk', T: 1.2 }, peck: {} } },
  waterfowl: { D0: 5.7, spec: {
    maxTris: 7900, detail: 0.04, wingDetail: 0.04, legDetail: 0.022, groupTris: { ...BIG_TRIS, legs: 720, 'wing.L': 540, 'wing.R': 540 },
    body: { c: [1.5, -0.35], len: 3.4, depth: 1.28, width: 1.45, pitch: 3, breast: [0.88, 0.8, 0.6],
      prof: [[0, 0.28, 0.22, 0.55], [0.14, 0.6, 0.5, 0.35], [0.38, 0.9, 0.8, 0.12], [0.62, 1, 1, -0.03], [0.8, 0.96, 0.98, -0.08], [0.94, 0.72, 0.75, -0.02], [1, 0.48, 0.5, 0.08]] },
    head: { c: [4.22, 1.64], r: [0.15, 0.165, 0.27], pitch: 2, forehead: [0.62, 0.62, 0.55] },
    neck: { bones: 5, via: [[2.6, 0.98], [3.45, 1.2]], radii: [0.3, 0.135], r: 0.14, gamma: 0.7 },
    bill: { len: 0.34, depth: 0.15, width: 0.15, kind: 'goose', drop: 6, color: '#141414', y: -0.18, at: 0.82, lowerLen: 0.92 },
    eye: { dir: [0.72, 0.28, 0.42], r: 0.04, color: '#1e130d', inset: 0.45 },
    tail: { len: 0.68, width: 0.36, base: 0.24, thick: 0.07, droop: 4, grad: 0.55 },
    wing: { bend: [0.5, 0.92], armLen: 1.6, armH: 0.72, handLen: 3.15, handW: 0.5, tipW: 0.2, tipIn: 0.03, tipUp: 0.08, thick: 0.04, gap: 0.006, tiltAdd: -16, fans: 0, scap: 1.0, solid: true,
      feathers: [[4, 0.97, 1.1], [9, 0.94, 1.15], [14, 0.9, 1.2], [20, 0.85, 1.25], [27, 0.79, 1.3], [35, 0.72, 1.35], [44, 0.64, 1.4], [55, 0.55, 1.45]] },
    legs: { x: 0.36, z: -0.12, tarsus: 0.52, tarsusAngle: 8, toe: 0.46, hallux: 0.12, toeR: 0.05, tarsusR: 0.065, thigh: null, tibiaR: 2.6, tibiaTo: 0.85, band: { at: 0.3, len: 0.34, r: 1.5 }, web: { k: 0.82 } },
    colors: { ...PAL, plumage: '#6b5a48', head: '#1c1c1c', under: '#cfc6b6', throat: '#ece8de', wing: '#5a4a3b', primaries: '#3a322b', fan: '#3a322b', tail: '#1c1c1c', rump: '#3a322b', leg: '#2a2a2a', scapular: '#6b5a48' } },
    clips: { idle: {}, gait: { kind: 'waddle' }, fly: { style: 'steady', T: 1.4, beats: 2 }, peck: {} } },
  wader: { D0: 6.3, spec: {
    maxTris: 7900, detail: 0.045, wingDetail: 0.04, legDetail: 0.036, groupTris: { ...BIG_TRIS, body: 2400, legs: 650, bill: 200, 'wing.L': 540, 'wing.R': 540 },
    body: { c: [3.12, -0.2], len: 2.1, depth: 1.2, width: 0.95, pitch: 35, breast: [0.84, 0.7, 0.58] },
    head: { c: [5.68, 1.38], r: [0.14, 0.16, 0.27], pitch: 2, forehead: [0.55, 0.5, 0.55] },
    neck: { bones: 6, via: [[4.25, 0.72], [4.88, 0.6], [5.34, 0.88]], radii: [0.24, 0.105], r: 0.11, gamma: 0.6, blend: 0.9 },
    bill: { len: 0.78, depth: 0.14, width: 0.11, kind: 'dagger', drop: 2, color: '#d9b23a', lowerColor: '#d8b545', y: -0.12, at: 0.8, lowerLen: 0.95 },
    eye: { dir: [0.74, 0.24, 0.42], r: 0.042, color: '#d6c03c', inset: 0.45 },
    tail: { len: 0.95, width: 0.3, base: 0.24, thick: 0.05, droop: 6, grad: 0.4 },
    wing: { bend: [0.55, 0.85], armLen: 1.6, armH: 1.15, handLen: 3.3, handW: 0.62, tipW: 0.32, tipIn: 0.12, tipUp: 0.03, thick: 0.05, gap: 0.012, tiltAdd: -2, fans: 0, scap: 1.5, solid: true,
      feathers: [[5, 0.97, 1.1], [11, 0.93, 1.15], [18, 0.88, 1.2], [26, 0.82, 1.25], [35, 0.75, 1.3], [45, 0.67, 1.35], [56, 0.58, 1.4]], featherSegs: 2 },
    legs: { x: 0.32, z: 0.05, tarsus: 1.15, tarsusAngle: 4, toe: 0.62, hallux: 0.36, toeR: 0.052, tarsusR: 0.058, thigh: null, tibiaR: 1.5, tibiaFrom: 0.1, tibiaTo: 0.92, thighK: 0.36, shinK: 0.8, band: { at: 0.4, len: 0.16, r: 1.45 } },
    colors: { ...PAL, plumage: '#77767d', head: '#e8e6e0', under: '#b9b8bd', throat: '#e8e6e0', flank: '#8a8990', thigh: '#8a6f5c', undertail: '#c9c8cc', wing: '#6f6e76', primaries: '#3c3c44', fan: '#3c3c44', tail: '#6a6970', rump: '#77767d', leg: '#6b6a4e', scapular: '#8a8990' } },
    clips: { idle: {}, gait: { kind: 'walk', T: 1.3, headBob: 0 }, fly: { style: 'steady', T: 1.4, beats: 2 }, peck: {} } },
  raptor: { D0: 4.2, spec: {
    air: true, muzzleAt: 'talons', maxTris: 7900, detail: 0.03, wingDetail: 0.03, legDetail: 0.032,
    groupTris: { body: 2900, 'wing.L': 700, 'wing.R': 700, tibia: 260, legs: 1050, eyes: 180, bill: 200, jaw: 120 },
    body: { c: [0, 0], len: 1.95, depth: 1.1, width: 1.12, pitch: 0, breast: [0.86, 0.72, 0.6] },
    head: { c: [0.18, 1.22], r: [0.27, 0.26, 0.32], pitch: -6, forehead: [0.66, 0.6, 0.55] },
    neck: { bones: 2, radii: [0.42, 0.3], r: 0.3 },
    bill: { len: 0.3, depth: 0.25, width: 0.17, kind: 'eagle', drop: 14, color: '#34363a', y: -0.1, at: 0.8, lowerLen: 0.7 },
    eye: { dir: [0.62, 0.32, 0.6], r: 0.075, color: '#3a2110', inset: 0.42 },
    tail: { len: 1.65, width: 0.55, base: 0.28, thick: 0.05, droop: 2, grad: 0.35, at: [-0.86, 0.15] },
    wing: { bend: [0.42, 0.45], armSpan: 2.25, handLen: 2.55, sweep: 6, armChord: 1.8, handChord: 1.6, thick: 0.045 },
    broad: { armChord: 1.8, handChord: 1.62, lead: 0.12, fingerFrom: 0.5, fingerUp: 0.16, fingers: [[-5, 1.28, 0.3], [3, 1.38, 0.33], [11, 1.3, 0.33], [19, 1.16, 0.33], [27, 1.0, 0.33]], solid: true },
    legs: { x: 0.22, z: 0, tarsus: 0.62, tarsusAngle: 0, toe: 0.36, hallux: 0.3, toeR: 0.05, tarsusR: 0.072, thigh: null, tibiaR: 2.3, band: false },
    colors: { plumage: '#4a3426', under: '#efe6d6', head: '#57402c', throat: '#ece2d0', flank: '#e9dfcd', thigh: '#e6d9c4', undertail: '#f2ebe0', wing: '#4a3426', primaries: '#3a2a20', tail: '#7a5a40', rump: '#5a4030', leg: '#e2b83a', claw: '#141414', scapular: '#4a3426' } },
    clips: { soar: {}, flap: {}, stoop: {} } },
};
// which fields of a spec are lengths (they scale with D; angles, fractions and counts do not)
const LENGTHS = { body: ['c', 'len', 'depth', 'width'], head: ['c', 'r'], neck: ['r', 'radii', 'via'], bill: ['len', 'depth', 'width'], eye: ['r'], crest: ['len', 'base', 'thick'], tail: ['len', 'width', 'base', 'thick', 'fork'],
  wing: ['armLen', 'armH', 'handLen', 'handW', 'tipW', 'tipIn', 'tipUp', 'thick', 'gap', 'armSpan', 'armChord', 'handChord'], broad: ['armChord', 'handChord', 'fingerUp'], legs: ['x', 'z', 'tarsus', 'toe', 'hallux', 'toeR', 'tarsusR', 'thigh'] };
const SECTIONS = ['body', 'head', 'neck', 'bill', 'eye', 'crest', 'tail', 'wing', 'broad', 'legs', 'colors'];
const scaleV = (v, k) => (Array.isArray(v) ? v.map((x) => scaleV(x, k)) : typeof v === 'number' ? v * k : v);

// speciesSpec(card) -> P: the full layout spec (metres) songbird() / bigbird() take. The kind's preset scaled to D,
// the card's own values (metres, degrees) over it, then the card-only parameters resolved:
//   wing.len (folded wing, bend to tip) / wing.depth (height of the folded arm panel) / wing.projection (how far the
//   primaries pass the tertials); legs.len (tarsus: the body, head and neck ride up or down with it); neck.stretch and
//   head.size (factors); legs.toeSet 'zygo'; muzzle 'bill' | 'talons'; wing.openSpan / openLen / spread stay on P.wing
//   and are solved by bird(). Nothing in the card is changed.
export function speciesSpec(card) {
  const kind = card.kind ?? 'songbird', K0 = KINDS[kind];
  if (!K0) throw new Error(`bird: unknown kind '${kind}' (${Object.keys(KINDS).join(', ')})`);
  const k = card.D / K0.D0, P = cloneDeep(K0.spec), given = (sec, key) => card[sec]?.[key] != null;
  for (const [sec, keys] of Object.entries(LENGTHS)) if (P[sec]) for (const key of keys) if (P[sec][key] != null) P[sec][key] = scaleV(P[sec][key], k);
  if (P.broad?.fingers) P.broad.fingers = P.broad.fingers.map(([d, L, w]) => [d, L * k, w * k]);
  for (const key of ['detail', 'wingDetail', 'legDetail']) if (P[key] != null) P[key] *= k;
  const tarsus0 = P.legs.tarsus;
  for (const [key, v] of Object.entries(card)) {
    if (['kind', 'marks', 'clips', 'materialPrefix', 'muzzle', 'tags'].includes(key)) continue;
    if (SECTIONS.includes(key)) { if (v === null || v === false) delete P[key]; else P[key] = { ...(P[key] || {}), ...cloneDeep(v) }; }
    else P[key] = cloneDeep(v);
  }
  P.name = card.name; P.D = card.D; P.kind = kind;
  for (const sec of ['body', 'head', 'bill', 'eye', 'tail', 'wing', 'legs', 'colors']) if (!P[sec]) throw new Error(`bird: the card removed '${sec}', which every bird needs`);
  const W = P.wing, LG = P.legs;
  if (W.len != null) W.handLen = W.len;
  if (W.depth != null) W.armH = W.depth;
  if (W.projection != null && !P.air) W.armLen = Math.max(0.2 * W.handLen, W.handLen - W.projection);
  if (LG.len != null) LG.tarsus = LG.len;
  if (LG.toeSet === 'zygo') LG.toeSet = ZYGO;
  if (card.muzzle) P.muzzleAt = card.muzzle === 'talons' ? 'talons' : undefined;
  if (P.head.size != null) P.head.r = P.head.r.map((x) => x * P.head.size);
  // longer or shorter legs carry the body, head and neck with them (unless the card placed those itself)
  const dy = P.air ? 0 : (LG.tarsus - tarsus0) * Math.cos((LG.tarsusAngle || 0) * DEG);
  if (dy) { if (!given('body', 'c')) P.body.c = [P.body.c[0] + dy, P.body.c[1]]; if (!given('head', 'c')) P.head.c = [P.head.c[0] + dy, P.head.c[1]]; if (P.neck?.via && !given('neck', 'via')) P.neck.via = P.neck.via.map(([y, z]) => [y + dy, z]); }
  const st = P.neck?.stretch;
  if (st != null && st !== 1) { const c = P.body.c, f = ([y, z]) => [c[0] + (y - c[0]) * st, c[1] + (z - c[1]) * st]; if (!given('head', 'c')) P.head.c = f(P.head.c); if (P.neck.via && !given('neck', 'via')) P.neck.via = P.neck.via.map(f); }
  // an aircraft's wings are open in bind: openSpan stretches the arm and the hand to it
  if (P.air && W.openSpan) { const sx = (P.body.width / 2) * 0.45, cs = Math.cos((W.sweep ?? 12) * DEG), f = (W.openSpan / 2 - sx) / (W.armSpan + W.handLen * cs); W.armSpan *= f; W.handLen *= f; if (P.broad?.fingers) P.broad.fingers = P.broad.fingers.map(([d, L, w]) => [d, L * f, w]); }
  return P;
}

// bird(species) -> B: the laid-out bird (skeleton, flesh, wings, legs, bill, eyes; no marks or clips yet).
//   B.ops / B.O(op): the op list and its appender; B.S: the shape frames (body, head, bill, tail, wing, legs, eye);
//   B.P: the resolved spec; B.card: a copy of the card; B.warnings: what the poser was asked and could not do.
// Built in: the tail fan (tail.fan), solid hand panels (wing.solid), rigid mandibles (bill.rigid), no leg band
// (legs.band: false), one mesh per leg (legs.split), wing bones kept out of the body skin (unless wing.skin: true),
// the muzzle at the talons (muzzle: 'talons'), and the open wing length solved from wing.openSpan / wing.openLen.
export function bird(species) {
  if (!species || typeof species.name !== 'string' || !(species.D > 0)) throw new Error('bird: the species card needs a name and D (display length in metres, bill tip to tail tip)');
  const P = speciesSpec(species);
  // a flying folding bird with no feathers of its own gets the songbird FEATHER BLADES (Dec 12): copies of the hand
  // panel that fan back from the wrist as it spreads, so the open wing is broad, not a leaf-shaped flipper (the hand
  // panel alone, fans: 0) or "wasp-waisted" (one SDF fan). Off: wing.autoFeathers false, or RF_BIRD_FEATHERS=0.
  const flies = species.clips?.fly != null ? species.clips.fly !== false : !!KINDS[P.kind]?.clips?.fly;
  if (!P.air && !P.wing.feathers && flies && P.wing.autoFeathers !== false && process.env.RF_BIRD_FEATHERS !== '0')
    P.wing = { featherTaper: 0.35, featherLay: 0.55, featherDepth: 0.7, featherSegs: 2, ...P.wing, fans: 0, feathers: P.wing.songFeathers ?? SONG_FEATHERS };
  const B = bigbird(P), S = B.S, D = P.D;
  B.card = cloneDeep(species);
  if (P.tail.fan) tailFan(B, { len: 0.35 * D, base: 0.024 * D, width: 0.058 * D, tipW: 0.042 * D, depth: 0.01 * D, lift: 0.003 * D, ...(P.tail.fan === true ? {} : P.tail.fan) });
  if (P.wing.solid && !P.air) solidify(B, ['hand.L', 'hand.R'], typeof P.wing.solid === 'object' ? P.wing.solid : {});
  if (P.bill.rigid) rigidBills(B);
  if (P.legs.band === false) {
    for (const sd of ['L', 'R']) { const i = B.ops.findIndex((o) => o.id === `band.${sd}`); if (i >= 0) B.ops.splice(i, 1); }
    B.O({ op: 'settings', groupDetail: { 'band.L': null, 'band.R': null } });
  }
  // one mesh per leg when asked, and by itself on an aircraft whose tucked feet would otherwise fuse (legs.split: false
  // keeps one mesh)
  const split = P.legs.split ?? (P.air && feetTouch(B, P));
  if (split) splitLegs(B, typeof split === 'object' ? split : {});
  if (!P.wing.skin) noWingSkin(B);
  // a foot never follows the other leg's bones (heat weights bleed between feet that stand close together)
  if (!P.air) {
    const L = S.legs, pts = [L.F, add(L.F, [0, 0, P.legs.toe * 0.6]), add(L.F, [0, 0, P.legs.toe * 1.15]), add(L.F, [0, 0, -P.legs.hallux * 0.6]), add(L.F, [0, 0, -P.legs.hallux * 1.15]), lerp3(L.F, L.A, 0.5), L.A], rad = r4(P.legs.x * 1.2);
    for (let pass = 0; pass < 2; pass++) for (const bn of ['upperLeg.R', 'lowerLeg.R', 'foot.R', 'toes.R']) for (const c of pts) B.O({ op: 'weight_edit', mode: 'remove', bone: bn, center: r4(c), radius: rad, amount: 1, mirror: true });
  }
  if (P.air) for (const bn of ['chest', 'neck_1', 'neck_2', 'hips']) for (const at of ['foot.L.tail', 'toes.L.mid', 'toes.L.tail']) B.O({ op: 'weight_edit', mode: 'remove', bone: bn, center: at, radius: r4(0.07 * D), amount: 1, mirror: true }); // the tucked feet follow only the legs
  if (P.air) for (let pass = 0; pass < 2; pass++) for (const bn of ['lowerLeg.R', 'foot.R', 'toes.R']) for (const at of ['foot.L.head', 'foot.L.tail', 'toes.L.mid', 'toes.L.tail']) B.O({ op: 'weight_edit', mode: 'remove', bone: bn, center: at, radius: r4(P.legs.x * 0.9), amount: 1, mirror: true }); // the tucked feet never follow the other leg (they lie close together)
  if (species.tags && P.air && P.broad) patagialTag(B, { span: 0.095 * D, chord: 0.065 * D, proud: 0.002 * D, wrap: 0.008 * D, ...(species.tags === true ? {} : species.tags) });
  // the open wing: how much longer than the folded panels it must be to reach the asked span
  S.wing.spread = P.wing.spread ?? 84; S.wing.openK = 1;
  if (!P.air) {
    const PO = corePoser(B), R = PO.solve({ wings: { L: { phi: 0, alpha: 90, sigma: S.wing.spread } } }), tip1 = PO.carry(R.W, 'wing_3.L', S.wing.tip), E = S.wing.E;
    let k = 1;
    if (P.wing.openSpan != null) k = (P.wing.openSpan / 2 - E[0]) / (tip1[0] - E[0]);
    else if (P.wing.openLen != null) k = P.wing.openLen / len(sub(tip1, E));
    if (!(k > 0.3 && k < 6)) throw new Error(`bird: wing.openSpan / openLen asks the open wing to be ${k.toFixed(2)} x the folded one (0.3 .. 6 is possible)`);
    S.wing.openK = k; S.wing.naturalSpan = 2 * tip1[0]; S.wing.openSpan = 2 * (E[0] + k * (tip1[0] - E[0])); S.wing.openLen = k * len(sub(tip1, E));
  } else { S.wing.openSpan = 2 * S.wing.tip[0]; S.wing.naturalSpan = S.wing.openSpan; }
  return B;
}

// ---------- body joins (2026-12-12) ----------
// bodyJoins(ops) -> report: two joins measured on the FINISHED op list (so they hold whatever a generator changed
// after the kit laid the bird out). Idempotent: it drops its own earlier shapes first. Acts only on a bird-template doc.
//  - THIGH  haunch.<s> (body group, on lowerLeg): where the leg line leaves the belly, a tapered feathered drumstick
//    that blends into the belly and swallows the top of the bare leg. Added when the leg leaves the body as a thin stick
//    (leg radius under the belly < minThigh x the body half-width at the hip) or with a gap before any leg flesh (a
//    wader whose tibia starts below the belly); a gap also pulls the leg's top capsule up into the body.
//  - WING ROOT  wroot.<s> (own rigid group on wing_1): a folded wing hinges its arm panel at the bend, out on the
//    flank, and wing_1 turns the wingbeat (phi) about the body axis at the shoulder, so on the upstroke the panel's
//    inner edge lifted off the back (up to 0.36 m on the flamingo). The root is a plate from the shoulder axis (inside
//    the body) out to the hinge line plus a round knuckle along the hinge that the panel's top edge stays buried in at
//    any opening angle, so the wing stays joined at every phi. Shoulder-rooted wings (raptors in flight, broad wings)
//    and wings no clip moves are left alone.
const JOIN_ID = /^(haunch|wroot|wknuckle\d*)\.[LR]$/;
export function bodyJoins(ops, { thigh = true, wings = true, minThigh = 0.17 } = {}) {
  const report = { thigh: null, wing: null };
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i];
    if (o.op === 'add_clip' && o.scales) for (const k of ['wing_root.L', 'wing_root.R']) if (o.scales[k]) { delete o.scales[k]; if (!Object.keys(o.scales).length) delete o.scales; }
    if ((o.op === 'add_bone' && /^wing_root\.[LR]$/.test(o.name)) || (o.op === 'weight_edit' && /^wing_root\./.test(o.bone)) || (o.op === 'add_shape' && JOIN_ID.test(o.id)) || (o.op === 'add_solid' && /^wroot\.[LR]\d*$/.test(o.name)) || (o.op === 'allow_overlap' && /^wroot/.test(o.a)) || (o.op === 'allow_overlap' && /^haunch/.test(o.a)) || (o.op === 'settings' && o.groupDetail && ('wroot.L' in o.groupDetail || 'haunch.L' in o.groupDetail))) ops.splice(i, 1);
  }
  const st = replay(ops).state;
  if (st.template !== 'bird') return report;
  const by = new Map(st.bones.map((b) => [b.name, b]));
  const real = st.shapes.filter((x) => x.mode !== 'paint');
  const prep = (list) => list.map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] }));
  const bodyList = real.filter((x) => (x.group || 'body') === 'body'), bodyS = prep(bodyList);
  if (!bodyS.length) return report;
  const fb = makeField(bodyS);
  const legS = prep(real.filter((x) => /^(tibia|legs)(\.[LR])?$/.test(x.group || '')));
  const fl = legS.length ? makeField(legS) : () => 1e9;
  const firstAt = ops.findIndex((o) => o.op === 'allow_overlap'), insert = (list) => ops.splice(firstAt < 0 ? ops.length : firstAt, 0, ...list);
  const sideR = (o) => JSON.parse(JSON.stringify(o).replace(/\.L"/g, '.R"'));
  // ---- thigh ----
  const up = by.get('upperLeg.L'), lo = by.get('lowerLeg.L');
  if (thigh && up && lo) {
    const S = []; let s0 = 0;
    for (const [a, b] of [[up.head, up.tail], [lo.head, lo.tail]]) {
      const L = len(sub(b, a)), n = Math.max(4, Math.ceil(L / 0.004));
      for (let i = 0; i < n; i++) S.push({ p: lerp3(a, b, i / n), s: s0 + (L * i) / n, d: norm(sub(b, a)), seg: a === up.head ? 'up' : 'lo' });
      s0 += L;
    }
    const i0 = S.findIndex((q) => fb(q.p) > 0);
    let j = i0; if (i0 > 0) while (j < S.length && fl(S[j].p) > 0 && fb(S[j].p) > 0) j++;
    if (i0 > 0 && j < S.length) {
      const X = S[i0].p, dir = S[i0].d, gap = S[j].s - S[i0].s;
      const tar = real.find((x) => x.id === 'tarsus.L'), tr = tar ? (Array.isArray(tar.radius) ? tar.radius[1] : tar.radius) : 0.04;
      const rLeg = Math.max(tr, -fl(add(S[j].p, mul(dir, 2.5 * tr))));
      let bw = 0; for (let x = 0; x < 4; x += 0.002) if (fb([x, up.head[1], up.head[2]]) > 0) { bw = x; break; }
      const need = gap > 0.002 || rLeg < minThigh * bw;
      report.thigh = { gap: r4(gap), legR: r4(rLeg), bodyHalfW: r4(bw), on: S[i0].seg, added: need };
      if (need) {
        const r0 = clamp(Math.max(rLeg * 1.5, 0.2 * bw), 0, Math.max(rLeg * 1.5, 0.32 * bw)), r1 = Math.max(rLeg * 1.2, r0 * 0.5);
        // the leg leaves the belly above the knee (a wader's knee hangs below the body): the thigh rides the femur
        // (upperLeg) down through the knee into the top of the tibia; else it rides the tibia (lowerLeg)
        const onUp = S[i0].seg === 'up', dLo = norm(sub(lo.tail, lo.head));
        // it stops short of the heel by as far as the leg band reaches down the tarsus (plus its own radius): a tucked
        // foot (flight, run) folds the tarsus up against the tibia, and the band ran into the thigh
        const band = real.find((x) => x.id === 'band.L'), bandFar = band ? Math.max(len(sub(band.from, lo.tail)), len(sub(band.to, lo.tail))) + (band.radius ?? 0) : 0;
        const thighLen = clamp(Math.min(r0 * 1.7, 0.5 * len(sub(lo.tail, X)), len(sub(lo.tail, X)) - bandFar - r1 * 1.2), r0 * 0.5, r0 * 1.7);
        const P0 = add(X, mul(dir, -r0 * 1.1)), P1 = onUp ? add(lo.head, mul(dLo, r0 * 0.6)) : add(X, mul(dir, thighLen));
        let k = 0, best = 1e9; bodyS.forEach((s, i) => { const d = s.mode === 'add' ? s.f(X) : 1e9; if (d < best) { best = d; k = i; } });
        // its own rigid part on the leg bone, its top buried in the belly: in the body group it made the belly skin
        // follow the leg (a stork's hip-bend check stretched it 2.4x); as a part it just turns with the leg
        // an exact tapered loft (mesh:'solid', ~80 tris): its top buried in the belly, closing to the leg's size at the
        // bottom so the end cap hides round the bare leg
        const hd = norm(sub(P1, P0)), hf = norm(cross(hd, Math.abs(hd[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), rE = Math.max(rLeg * 1.05, r1 * 0.7);
        const hsec = [[0, r0 * 0.75], [0.18, r0], [0.8, r1], [1, rE]].map(([t, r]) => r4([t, r, r, 2]));
        const src = bodyList[k], hL = { op: 'add_shape', id: 'haunch.L', kind: 'loft', rigid: true, mesh: 'solid', segments: 10, rings: 1, group: 'haunch.L', from: r4(P0), to: r4(P1), front: r4(hf), sections: hsec, bone: onUp ? 'upperLeg.L' : 'lowerLeg.L', color: src.color, ...(src.material ? { material: src.material } : {}) };
        const hR = { ...sideR(hL), from: r4(mirX(P0)), to: r4(mirX(P1)), front: r4(mirX(hf)) };
        // the two thighs (~80 tris each) come on top of the bird's budget, so every other group meshes as before (the
        // groupDetail null entry only marks this op as bodyJoins' own)
        const mt = st.settings?.maxTris;
        insert([hL, hR, ...(mt ? [{ op: 'settings', maxTris: mt + 160, groupDetail: { 'haunch.L': null } }] : [])]);
        for (const b of ['body', 'tibia*', 'legs*']) ops.push({ op: 'allow_overlap', a: 'haunch.*', b, why: 'the thigh: its top is buried in the belly, the bare leg runs out of it' });
        ops.push({ op: 'allow_overlap', a: 'haunch.*', b: 'band.*', why: 'a tucked foot (flight, run) folds the banded tarsus up against the thigh feathers' });
        for (const b of ['fan*', 'hand.*', 'wing.*']) ops.push({ op: 'allow_overlap', a: 'haunch.*', b, why: 'the folded wing hangs over the thigh (a heron\'s down to the knee); the thigh swings under it' });
        const lods = ops.find((o) => o.op === 'add_lods');
        if (lods?.keep && !lods.keep.includes('haunch.*')) lods.keep.push('haunch.*');
        Object.assign(report.thigh, { r0: r4(r0), r1: r4(r1), color: src.color });
        if (gap > 0.002) { // the bare leg starts below the belly: pull its top capsule up inside the thigh
          const top = real.filter((x) => x.bone === 'lowerLeg.L' && /^(tibia|legs)/.test(x.group || '') && (x.kind === 'capsule' || x.kind === 'cylinder'))
            .sort((a, b) => len(sub(a.from, lo.head)) - len(sub(b.from, lo.head)))[0];
          if (top) {
            const to = onUp ? add(lo.head, mul(dLo, -rLeg)) : add(X, mul(dir, -rLeg * 1.5));
            for (const [id, p] of [[top.id, to], [top.id.replace(/\.L$/, '.R'), mirX(to)]]) { const o = ops.find((q) => q.op === 'add_shape' && q.id === id); if (o) o.from = r4(p); }
            report.thigh.raised = top.id;
          }
        }
      }
    }
  }
  // ---- wing root ----
  const w1 = by.get('wing_1.L'), arm = real.find((x) => x.id === 'arm.L' && x.kind === 'loft'), ab = arm && by.get(arm.bone);
  const beatClips = st.clips.filter((c) => c.quats?.['wing_1.L'] || c.keys?.['wing_1.L']);
  if (wings && w1 && ab && beatClips.length && len(sub(arm.from, w1.tail)) < len(sub(arm.from, w1.head))) {
    // the panel's top edge (its inner edge once open), section by section, in the bind pose
    const y = norm(sub(arm.to, arm.from)), Lh = len(sub(arm.to, arm.from)), Sh = w1.head;
    const za = norm(sub(arm.front, mul(y, dot(arm.front, y)))), xa = cross(y, za);
    const th = Math.max(...arm.sections.map((q) => q[2]));
    const edge0 = arm.sections.map(([t, w, , , ox = 0, oz = 0]) => {
      const ax = add(arm.from, mul(y, t * Lh)), c = add(ax, add(mul(xa, ox), mul(za, oz))), e1 = add(c, mul(xa, w)), e2 = sub(c, mul(xa, w));
      return { t, p: len(sub(e1, ax)) < len(sub(e2, ax)) ? e1 : e2 };
    });
    // the most open frame of any clip that beats the wings: where that edge sits then, in wing_1's rest frame (the
    // root rides wing_1, so this is where it has to reach; in flight alpha barely changes, so one frame stands for all)
    let best = null;
    for (const c of beatClips) {
      const { worlds } = clipFrames(st.bones, c);
      for (const W of worlds) {
        const q1 = W.get('wing_1.L').q, qa = W.get(ab.name).q, ang = 2 * Math.acos(Math.min(1, Math.abs(q1[0] * qa[0] + q1[1] * qa[1] + q1[2] * qa[2] + q1[3] * qa[3])));
        if (!best || ang > best.ang) best = { ang, W };
      }
    }
    const qrot = (q, v) => { const u = [q[0], q[1], q[2]], s = q[3], t = mul(cross(u, v), 2); return add(add(v, mul(t, s)), cross(u, t)); };
    const wa = best.W.get(ab.name), wq = best.W.get('wing_1.L'), qi = [-wq.q[0], -wq.q[1], -wq.q[2], wq.q[3]];
    const open = edge0.map(({ t, p }) => {
      let d0 = sub(p, ab.head); if (wa.s) d0 = [d0[0] * wa.s[0], d0[1] * wa.s[1], d0[2] * wa.s[2]];
      const pw = add(wa.p, qrot(wa.q, d0)), e = add(Sh, qrot(qi, sub(pw, wq.p)));
      const a = add(Sh, mul(y, dot(sub(e, Sh), y))); // the foot on the shoulder axis (through Sh, along the hinge)
      return { t, e, a };
    });
    // stations from the front while the open edge stays near the body and the plate (axis -> edge, its outer end
    // excluded) stays inside it in the rest pose: further back it would show on the standing bird
    // the plate's TOP face runs on the chord from just under the shoulder axis to the open edge (the shoulder sits
    // near the back, so little body lies above it); its thickness hangs below, deeper in the body
    const dm = norm(open.reduce((s_, q) => add(s_, norm(sub(q.e, q.a))), [0, 0, 0])), n0 = norm(cross(y, dm)), n = n0[1] > 0 ? mul(n0, -1) : n0;
    const hp = th * 1.3, tol = Math.max(th * 3, 0.03), up = mul(n, -1), keep = [];
    for (const q of open) { q.ai = add(q.a, mul(n, th)); q.et = add(q.e, mul(up, th)); } // ai under the shoulder axis; et over the open edge
    if (process.env.RF_JOIN_DEBUG) for (const q of open) console.log('  station', r4(q.t), 'edge f', r4(fb(q.e)), 'top f', [0.1, 0.3, 0.5, 0.7, 0.85].map((f) => r4(fb(lerp3(q.ai, q.et, f)))).join(' '));
    // stations from the first that passes while they keep passing: the open edge near the body and the plate's top
    // face inside it in the rest pose (further back the plate would show on the standing bird)
    const pick = (tolE, fs_) => { const k = []; for (const q of open) { const ok = fb(q.e) <= tolE && fs_.every((f) => fb(lerp3(q.ai, q.et, f)) < -0.002); if (ok) k.push(q); else if (k.length) break; } return k; };
    keep.push(...pick(tol, [0.1, 0.3, 0.5, 0.7]));
    // fallback (the cockatoo: its open edge stays 5-10 cm off the body even mid-beat): a longer root that need only
    // start inside the body. It used to show as flaps on the resting bird; drawn shrunk at rest (below) it hides
    if (keep.length < 2) { keep.length = 0; keep.push(...pick(Math.max(tol, 0.2), [0.1])); }
    if (keep.length < 2) report.wing = { skipped: 'open edge off the body', openDeg: r4(best.ang / DEG) };
    else {
      const Lr = len(sub(keep.at(-1).ai, keep[0].ai));
      // one sharp convex hull per pair of stations, its corners on the chord from under the shoulder axis to past the
      // open edge (top face over the edge by th, so the panel's inner edge sits inside it; 2 hp thick below): exact
      // and ~12 tris each (a straight loft could not tilt its sections to follow the chord; through voxels a thin
      // plate lost half its volume or cost 800 tris)
      const corners = (q) => { const X = norm(sub(q.e, q.ai)), eo = add(q.e, mul(X, th * 1.5)); return [q.ai, add(q.ai, mul(n, hp * 2)), add(eo, mul(up, th)), add(eo, mul(n, hp * 1.5))]; };
      // HIDDEN AT REST: built where the open edge is, the root's outer end pokes out of a standing bird (3-15 cm: the
      // open edge lies past the folded flank). So it rides its own leaf bone wing_root.<s> (head at the shoulder pivot,
      // inside the body), drawn shrunk by c toward that head (the largest c that hides every corner in the body or
      // under the folded wing), and every clip scales it back up by 1/c as the wing opens (below)
      const hulls = []; for (let i = 0; i + 1 < keep.length; i++) hulls.push([...corners(keep[i]), ...corners(keep[i + 1])]);
      const wingS = prep(real.filter((x) => /^(wing|hand|fan\d+)\.L$|^scap/.test(x.group || x.id || ''))), fw = wingS.length ? makeField(wingS) : () => 1e9;
      const hid = (p) => Math.min(fb(p), fw(p)) <= 0.002, shrink = (p, c) => add(Sh, mul(sub(p, Sh), c));
      let c = 1; while (c > 0.15 && !hulls.every((h) => h.every((p) => hid(shrink(p, c))))) c = r4(c - 0.05);
      const rooted = c < 0.999, rb = rooted ? 'wing_root' : 'wing_1';
      const out = [];
      for (const [sd, sx] of SIDES) {
        const m = (q) => (sx > 0 ? q : mirX(q));
        if (rooted) out.push({ op: 'add_bone', name: `wing_root.${sd}`, parent: `wing_1.${sd}`, head: r4(m(Sh)), tail: r4(m(add(Sh, mul(dm, th * 4)))), role: 'wing_1' });
        hulls.forEach((h, i) => out.push({ op: 'add_solid', name: `wroot.${sd}${i ? i + 1 : ''}`, kind: 'hull', points: h.map((q) => r4(m(shrink(q, c)))), bone: `${rb}.${sd}`, color: arm.color, ...(arm.material ? { material: arm.material } : {}) }));
      }
      // the root bone owns its hulls only: keep the heat weights (body, wing skin) off it
      if (rooted) { const rr = r4(Math.max(...hulls.flat().map((p) => len(sub(p, Sh)))) * 1.3); out.push({ op: 'weight_edit', mode: 'remove', bone: 'wing_root.L', center: r4(Sh), radius: rr, amount: 1, mirror: true }); }
      insert(out);
      // the grow keys: per frame of every clip, how open the arm panel is (its angle to wing_1, against the most open
      // frame) -> scale 1 (shrunk, hidden) below 35% open .. 1/c from 80% open
      let keyed = 0;
      if (rooted) for (const c_ of st.clips) {
        const { times, worlds } = clipFrames(st.bones, c_);
        const ks = worlds.map((W, f) => {
          const q1 = W.get('wing_1.L').q, qa = W.get(ab.name).q, ang = 2 * Math.acos(Math.min(1, Math.abs(q1[0] * qa[0] + q1[1] * qa[1] + q1[2] * qa[2] + q1[3] * qa[3])));
          const k = r4(lerp(1, 1 / c, smooth((ang / best.ang - 0.35) / 0.45)));
          return [r4(times[f]), [k, k, k]];
        });
        if (ks.every((x) => x[1][0] === 1)) continue;
        const op = ops.find((o) => o.op === 'add_clip' && o.name === c_.name);
        if (!op) continue;
        op.scales = { ...(op.scales || {}), 'wing_root.L': ks, 'wing_root.R': ks.map((x) => [x[0], [...x[1]]]) };
        keyed++;
      }
      // the root sits inside the body: whatever lies on the shoulders (hackles, scapular plates) meets it there
      ops.push({ op: 'allow_overlap', a: 'wroot.*', b: '*', why: 'the wing root lies inside the body; the open panel meets it, the folded wing and any shoulder feathers lie over it' });
      const lods = ops.find((o) => o.op === 'add_lods');
      if (lods?.keep?.includes('wing.*') && !lods.keep.includes('wroot.*')) lods.keep.push('wroot.*');
      report.wing = { openDeg: r4(best.ang / DEG), stations: `${keep.length}/${open.length}`, rootLen: r4(Lr), armLen: r4(Lh), reach: r4(Math.max(...keep.map((q) => len(sub(q.e, q.a))))), edgeOut: keep.map((q) => r4(fb(q.e))), restShrink: c, keyedClips: keyed };
    }
  }
  return report;
}

// marks: [{use: 'mark' | 'wingMark' | ..., ...the helper's options}] (use defaults to 'mark')
export const MARKS = { mark, wingMark, wingStrip, tailMark, eyeArcs, bodyBars, pupils, foldPlate, handBars, collar, sidePockets, stripe, ladderTail, wingPaint, wingPlate, fingerPaint };
// ids an op makes, per namespace (shape ids, mark ids, solid names), with the .R twin of a mirrored .L
const madeIds = (o) => {
  const ns = o?.op === 'add_shape' ? 'shape' : o?.op === 'mark' ? 'mark' : o?.op === 'add_solid' ? 'solid' : null, id = o?.op === 'add_solid' ? o.name : o?.id;
  if (!ns || id == null) return [];
  return [`${ns}:${id}`, ...(o.mirror && /\.L$/.test(id) ? [`${ns}:${id.replace(/\.L$/, '.R')}`] : [])];
};
export function applyMarks(B, marks = []) {
  marks.forEach((m, i) => {
    const { use = 'mark', ...args } = m, f = MARKS[use];
    if (!f) throw new Error(`bird: unknown mark '${use}' (${Object.keys(MARKS).join(', ')})`);
    const had = new Set(B.ops.flatMap(madeIds)), n0 = B.ops.length;
    f(B, args);
    // a card mark whose id is a template shape's ('breast') used to fail deep in the build: "shape id 'breast' already exists"
    const clash = B.ops.slice(n0).flatMap(madeIds).find((k) => had.has(k));
    if (clash) { const [ns, id] = [clash.slice(0, clash.indexOf(':')), clash.slice(clash.indexOf(':') + 1)]; throw new Error(`bird: mark #${i} (use '${use}'${args.id != null ? `, id '${args.id}'` : ''}) makes ${ns} '${id}', but the bird already has a ${ns} '${id}' (a template part). Give the mark its own id, e.g. id: 'mk_${String(args.id ?? id).replace(/\.[LR]$/, '')}'.`); }
  });
  return B;
}

// birdOps(species) -> {ops, moves, facts}: the whole document as a pure function of the card.
//   ops: skeleton, flesh, marks, clips, and a mech_audit with the planted feet as contacts;
//   moves: [{clip, kind, metresPerLoop, seconds, moveRate, ...}] for the game (the measured loop of each gait / flight);
//   facts: {name, kind, D, bones, clips, wing: {foldedLen, naturalSpan, openSpan, openK}, tailFan, muzzle, warnings}.
// clips in the card: idle, gait {kind: hop|walk|run|waddle}, run, fly {style: bound|steady|soar|hover}, peck, attack,
// display (a bird with tail.fan); each an options object, true for the defaults, or false for none. Raptors (air):
// soar, flap, stoop.
// hooks (optional): shape(B) runs after the marks, before the poser (add shapes, props, bones); clips(B, PO, moves)
// runs after the kind's clips, before the mech_audit, and may return the names of more clips whose feet stay planted
// (deploy / work / display ...), or {planted, chains, ground} for the mech_audit. The result also carries B.
export function birdOps(species, hooks = {}) {
  const B = bird(species), P = B.P, D = P.D, moves = [];
  const C = cloneDeep(KINDS[P.kind].clips);
  for (const [k, v] of Object.entries(species.clips || {})) { if (v === false || v === null) delete C[k]; else C[k] = { ...(C[k] || {}), ...(v === true ? {} : cloneDeep(v)) }; }
  applyMarks(B, species.marks);
  hooks.shape?.(B);
  const PO = makePoser(B), QXd = (d) => qAxis([1, 0, 0], d);
  // a bill prop stays hidden (scale 0.02) in every clip that does not key it itself: idle or walk showed it full size
  const hideProps = () => { for (const bone of B.props || []) for (const o of B.ops) if (o.op === 'add_clip' && !o.scales?.[bone]) o.scales = { ...(o.scales || {}), [bone]: [[0, [0.02, 0.02, 0.02]], [o.duration, [0.02, 0.02, 0.02]]] }; };
  if (P.air) {
    const g0 = C.stoop?.talons ?? 1;
    const legsFwd = (g) => Object.fromEntries(['L', 'R'].flatMap((sd) => [[`upperLeg.${sd}`, QXd(10 * g * g0 - 28 * (1 - g))], [`lowerLeg.${sd}`, QXd(-60 * g * g0)], [`foot.${sd}`, QXd(60 * g * g0 - 16.8 * (1 - g))], [`toes.${sd}`, QXd(-30 * g)]]));
    moves.push(...raptorClips(B, PO, { legTuck: C.soar?.legTuck ?? -28, soarT: snapT(C.soar?.T ?? 4), flapT: snapT(C.flap?.T ?? 1.6), flapBeats: C.flap?.beats ?? 2, stoopT: snapT(C.stoop?.T ?? 0.7), dihedral: C.soar?.dihedral ?? 6, spread: C.soar?.spread ?? 1.55, soarDist: C.soar?.dist ?? 7.6 * D, flapDist: C.flap?.dist ?? 2.6 * D, flapAmp: C.flap?.amp ?? [42, -38], legsFwd }).filter((m) => C[m.clip]));
    for (const n of ['soar', 'flap', 'stoop']) if (!C[n]) dropClip(B, n);
    hooks.clips?.(B, PO, moves);
    hideProps();
    B.O({ op: 'mech_audit', loops: true, ground: false });
  } else {
    const planted = [];
    if (C.idle) { const o = { breathe: 0.005 * D, crest: P.crest ? 14 : null, name: 'idle', ...C.idle }; idleClip(B, PO, o); planted.push(o.name); }
    if (C.gait) moves.push(gaitClip(B, PO, C.gait).move);
    if (C.run) moves.push(gaitClip(B, PO, { kind: 'run', ...C.run }).move);
    if (C.fly) moves.push(flightClip(B, PO, C.fly).move);
    if (C.peck) { const o = { drop: 0.06 * D, tipY: 0.0175 * D, name: 'peck', ...C.peck }; peckClip(B, PO, o); planted.push(o.name); }
    if (C.attack) { const o = { T: 0.4, at: 0.14, hold: 0.04, body: 30, neck: 20, head: 20, drop: 0.03 * D, tipY: 0.2 * D, name: 'attack', ...C.attack }; peckClip(B, PO, o); planted.push(o.name); }
    if (C.display && B.S.tailFan) { const o = { name: 'display', ...C.display }; displayClip(B, PO, o); planted.push(o.name); }
    else if (C.display) B.warnings.push('clips.display needs tail.fan: no display clip written');
    const hx = hooks.clips?.(B, PO, moves) || [], hk = Array.isArray(hx) ? { planted: hx } : hx;
    planted.push(...(hk.planted || []));
    hideProps();
    B.O({ op: 'mech_audit', loops: true, contacts: footContacts(B, planted), ...(hk.chains ? { chains: hk.chains } : {}), ...(hk.ground ? { ground: hk.ground } : {}) });
  }
  const bones = B.boneList().map((b) => b.name);
  const facts = { name: P.name, kind: P.kind, D, bones: bones.length, extraBones: bones.filter((n) => /^(wing_(arm|hand|fan\d+|pf\d+)|tf\d+|crest|throat)\b/.test(n)),
    clips: B.ops.filter((o) => o.op === 'add_clip').map((o) => o.name),
    wing: P.air ? { openSpan: r4(B.S.wing.openSpan) } : { foldedLen: r4(P.wing.handLen), naturalSpan: r4(B.S.wing.naturalSpan), openSpan: r4(B.S.wing.openSpan), openLen: r4(B.S.wing.openLen), openK: r4(B.S.wing.openK) },
    ...(B.S.tailFan ? { tailFan: { feathers: B.S.tailFan.fan.length, open: B.S.tailFan.open } } : {}),
    muzzle: P.muzzleAt === 'talons' ? 'talons' : 'bill', materialPrefix: species.materialPrefix ?? 'bird_', warnings: [...B.warnings] };
  B.joins = process.env.RF_BIRD_JOINS === '0' ? null : bodyJoins(B.ops); // thigh meat + wing roots (the faction save functions run it again on the final ops)
  const fix = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' ? r4(v) : v]));
  return { ops: materials(cloneDeep(B.ops), species.materialPrefix ?? 'bird_'), moves: moves.map(fix), facts, B };
}
