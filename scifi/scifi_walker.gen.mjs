// scifi_walker: a 3.4 m digitigrade walker that folds into a 2 m armoured ball and launches itself.
// Run: node scifi/scifi_walker.gen.mjs   -> models/scifi_walker.rig.json
// Units metres, +Y up, faces +Z, its left is +X. BIND POSE: standing. The armour shell is authored IN THE FOLDED POSE (add_pose
// 'folded' + add_solid pose), as latitude/longitude patches of one sphere about the ball centre, and rides each limb back to bind.
// Plates that would be too big on a standing limb are "lames": second-layer patches that slide round the ball centre, under their
// neighbour, when the walker stands up. The bottom cap is four plates (fore, aft, two side wings) that swing clear on guide rails and
// pop out to full radius once closed; the catapult foot is the plug at the pole. Every dimension that matters is a named constant here.
import fs from 'node:fs';
import { add, sub, scale, dot, cross, norm, dist, quatAxisAngle, quatRotate, quatInv, DEG } from '../core/math.js';
import { replay } from '../core/ops.js';
import { sortBones } from '../core/skeleton.js';
import { worldPose } from '../core/anim.js';
import { footOffset } from '../core/rig.js';
import { kissLips, kissClips } from './kiss_lips.mjs';

// ---------- palette ----------
const COL = { armour: '#c9c6bb', graphite: '#2c3036', gunmetal: '#4a5058', signal: '#e8622a', glow: '#3fe0ff', steel: '#8b929b', rubber: '#1b1d20', dark: '#14171b', lips: '#d0102e' };
export const ARMOUR_MATS = ['wk_armour', 'wk_graphite', 'wk_signal', 'wk_gunmetal'];

// ---------- the ball ----------
export const C = [0, 2.4, 0];                 // ball centre at bind (body frame origin). The torso never moves relative to it
export const R = 1.0;                         // ball radius: 2 m across
export const RG = R + 0.009;                  // centre height when the ball rests on the ground: raised detail stands up to 9 mm proud
const SHELL_T = 0.05, SEAM = 0.005, EDGE = 0.012;   // plate thickness, seam width, edge chamfer
const R2 = R - SHELL_T - 0.004, T2 = 0.038;   // second layer: the sliding lames run just under the outer plates
const LAT = { top: 58, up: 22, lo: -22, bot: -58 };  // the bands of the shell
export const body = (x, y, z) => [x, C[1] + y, z];
const X = (s, p) => [s * p[0], p[1], p[2]];
const TAU = 2 * Math.PI;
const SIDES = [['L', 1], ['R', -1]];
const pm = (s, a) => [a[0], s * a[1], s * a[2]];   // a rotation axis on side s (mirror = pseudo-vector)

// ---------- leg: (y, z) in the body frame, one hinge line per joint, each link in its own x plane so the fold nests ----------
const XT = 0.4, XS = 0.54, XA = 0.395, XF = 0.54, FOOT_L = 0.3;   // each link runs in its own x lane, so neighbours can pass
export const LEG = { H: [-0.45, -0.04], K: [-0.99, 0.27], A: [-1.66, -0.22], B: [-2.16, 0.02] };
LEG.T = [LEG.B[0], LEG.B[1] + FOOT_L];        // foot bone tip (the IK tip): straight ahead of the ankle
export const SOLE_Y = -C[1] - LEG.B[0];       // ankle height above the ground = 0.24
// ---------- arm ----------
const XARM = 0.98, XARM_F = 0.64;             // arm plane standing / folded (the shoulder slides in on a rail)
const ARM = { S: [0.3, -0.05], E: [-0.36, -0.16], W: [-0.9, 0.2] };
const HAND_L = 0.2;
// the head stands HS (y, z) higher and further forward than the pocket it folds into needs: it rides out along the neck axis, clear of the chest
const HS = [0.16, 0.06], NECK_D = [0, 0.0688 + HS[0], 0.3125 + HS[1]];
const NECK = { p: [0, 0.42, 0.2], axis: norm(NECK_D), retract: Math.hypot(NECK_D[1], NECK_D[2]) };
const HP = (x, y, z) => [x, y + HS[0], z + HS[1]];
// catapult: tube on the torso, two telescoping stages, and a foot that is also the plug closing the pole of the shell. Each stage stays inside the one above at full stroke
export const RAM = { top: -0.2, tube: -0.66, tip0: -0.93, s1: 0.43, s2: 0.54, r0: 0.105, r1: 0.082, r2: 0.06, plug: 0.135, foot: R + 0.008 };
export const HOLE = RAM.plug + 0.005;           // the hole in the bottom cap that the foot plugs
export const POP = 0.06;                         // the bottom-cap plates travel this far out along their own centre line once closed
export const XK = 0.25;                          // half-width of the fore and aft cap plates; the side wings take the rest
const WING_SWING = 28, KEEL_SWING = 36;          // degrees the cap plates swing clear when standing
const FLANK_D = 0.22;                            // the standing-only flank panels slide in this far

function add2(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
function sub2(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
function scale2(a, k) { return [a[0] * k, a[1] * k]; }
function norm2(a) { const l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l]; }
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
ARM.Q = add2(ARM.W, scale2(norm2(sub2(ARM.W, ARM.E)), HAND_L));
// the two crossings of circles (P, r) and (Q, s); pick(a, b) chooses
function meet(P, r, Q, s, pick) {
  const D = d2(P, Q), a = (r * r - s * s + D * D) / (2 * D), h = Math.sqrt(Math.max(0, r * r - a * a)), u = [(Q[0] - P[0]) / D, (Q[1] - P[1]) / D];
  const M = [P[0] + u[0] * a, P[1] + u[1] * a], A = [M[0] - u[1] * h, M[1] + u[0] * h], B = [M[0] + u[1] * h, M[1] - u[0] * h];
  return pick(A, B);
}
const O2 = [0, 0];
const rearmost = (a, b) => (a[1] < b[1] ? a : b), highest = (a, b) => (a[0] > b[0] ? a : b), frontmost = (a, b) => (a[1] > b[1] ? a : b);
// folded leg: a spiral round the inside of the shell. Knee up front, hock low at the back, foot climbing the rear
const Lt = d2(LEG.H, LEG.K), Ls = d2(LEG.K, LEG.A), La = d2(LEG.A, LEG.B);
export const LF = { H: LEG.H };
LF.K = [-0.2, LEG.H[1] + Math.sqrt(Lt * Lt - (LEG.H[0] + 0.2) ** 2)];
LF.A = meet(LF.K, Ls, O2, 0.6, rearmost);
LF.B = meet(LF.A, La, O2, 0.64, rearmost);
LF.T = meet(LF.B, FOOT_L, O2, 0.64, highest);
const Lu = d2(ARM.S, ARM.E), Lf = d2(ARM.E, ARM.W);
const AF = { S: [0.4, -0.2] };
AF.E = [0.12, AF.S[1] + Math.sqrt(Lu * Lu - (AF.S[0] - 0.12) ** 2)];
AF.W = [-0.02, AF.E[1] - Math.sqrt(Lf * Lf - (AF.E[0] + 0.02) ** 2)];
AF.Q = add2(AF.W, scale2(norm2(sub2(AF.W, AF.E)), HAND_L));
// world rotation about +x taking direction ds to df (keeps the sense of rotation: no wrap past 180)
const thetaOf = (d) => Math.atan2(d[1], -d[0]) / DEG;
const turn = (P0, Q0, P1, Q1) => thetaOf(sub2(Q0, P0)) - thetaOf(sub2(Q1, P1));
const wrap = (a, near) => { while (a - near > 180) a -= 360; while (a - near < -180) a += 360; return a; };
const wT = turn(LEG.H, LEG.K, LF.H, LF.K), wS = turn(LEG.K, LEG.A, LF.K, LF.A), wA = wrap(turn(LEG.A, LEG.B, LF.A, LF.B), wS + 100), wF = wrap(turn(LEG.B, LEG.T, LF.B, LF.T), wA + 90);
const wU = turn(ARM.S, ARM.E, AF.S, AF.E), wFa = wrap(turn(ARM.E, ARM.W, AF.E, AF.W), wU + 170);
const SHOULDER_B = [XARM, ARM.S[0], ARM.S[1]], SHOULDER_F = [XARM_F, AF.S[0], AF.S[1]];
const CLAV_AXIS = norm(sub(SHOULDER_F, SHOULDER_B)), CLAV_D = dist(SHOULDER_F, SHOULDER_B);

// joint values in the folded pose, left side (the right mirrors). Lames add theirs below.
const FOLD_L = { thigh: wT, shin: wS - wT, tarsus: wA - wS, foot: wF - wA, clav: CLAV_D, uarm: wU, farm: wFa - wU, hand: 32 };
export const FOLD = { neck: -NECK.retract };
for (const [sd] of SIDES) for (const [k, v] of Object.entries(FOLD_L)) FOLD[`${k}.${sd}`] = v;

// ---------- op lists ----------
const L = { mat: [], bone: [], joint: [], cons: [], pose: [], solid: [], clip: [] };
const O = (k, op, o) => L[k].push({ op, ...o });
const r5 = (v) => (Array.isArray(v) ? v.map(r5) : typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r5(x)])) : v);
const M = (m) => ({ color: COL[m], material: `wk_${m}` });
const bone = (name, parent, head, tail) => O('bone', 'add_bone', { name, ...(parent ? { parent } : {}), head: r5(head), tail: r5(tail) });
const hinge = (b, axis, min, max, extra = {}) => O('joint', 'set_joint', { bone: b, type: 'hinge', axis: Array.isArray(axis) ? r5(axis) : axis, ...(min != null ? { min: r5(min), max: r5(max) } : {}), ...extra });
const slide = (b, axis, min, max, extra = {}) => O('joint', 'set_joint', { bone: b, type: 'slide', axis: Array.isArray(axis) ? r5(axis) : axis, min: r5(min), max: r5(max), ...extra });
const lim = (v, m = 12, base = 0) => [Math.min(base, v) - m, Math.max(base, v) + m];
const posed = { pose: 'folded' };
const hull = (name, b, points, m, o = {}) => O('solid', 'add_solid', { name, kind: 'hull', points: r5(points), bone: b, ...M(m), ...o });
const cyl = (name, b, from, to, radius, m, o = {}) => O('solid', 'add_solid', { name, kind: 'cylinder', from: r5(from), to: r5(to), radius, segments: 20, bone: b, ...M(m), ...o });
const rev = (name, b, from, to, profile, m, o = {}) => O('solid', 'add_solid', { name, kind: 'revolve', from: r5(from), to: r5(to), profile: r5(profile), segments: 24, bone: b, ...M(m), ...o });
const boolOp = (mode) => (target, tool) => O('solid', 'boolean', { target, tool, mode });
const join = boolOp('union'), cut = boolOp('subtract'), keep = boolOp('intersect');
// solids that share a bone and a colour are unioned into one part
const groups = new Map();
const addTo = (g, b, m, addFn) => { const k = `${g}|${b}|${m}`, sd = g.match(/\.[LR]$/)?.[0] || '', base = `${g.replace(/\.[LR]$/, '')}_${m}`; if (!groups.has(k)) groups.set(k, { n: 0 }); const G = groups.get(k), first = base + sd, nm = G.n ? `${base}_p${G.n}${sd}` : first; addFn(nm); if (G.n) join(first, nm); G.n++; };

// ---------- materials ----------
O('mat', 'settings', { maxTris: 400000 });
O('mat', 'add_material', { name: 'wk_armour', base: 'paint', rough: 0.58, metal: 0.05 });
O('mat', 'add_material', { name: 'wk_graphite', base: 'paint', rough: 0.55, metal: 0.25 });
O('mat', 'add_material', { name: 'wk_gunmetal', base: 'steel', rough: 0.48, metal: 0.75 });
O('mat', 'add_material', { name: 'wk_steel', base: 'brushed', rough: 0.32, metal: 0.92 });
O('mat', 'add_material', { name: 'wk_signal', base: 'paint', rough: 0.5, metal: 0.05 });
O('mat', 'add_material', { name: 'wk_rubber', base: 'rubber', rough: 0.92, metal: 0 });
O('mat', 'add_material', { name: 'wk_dark', base: 'paint', rough: 0.85, metal: 0.1 });
O('mat', 'add_material', { name: 'wk_glow', base: 'glow', emissive: COL.glow, glow: 2.2 });

// ---------- skeleton ----------
const yz = (x, p) => body(x, p[0], p[1]);
bone('root', null, [0, 0, 0], [0, 0.5, 0]);
bone('ball', 'root', C, add(C, [0, 0.45, 0])); hinge('ball', 'x');                 // spin about the ball centre: no limit, it rolls
bone('torso', 'ball', C, add(C, [0, 0.6, 0])); hinge('torso', 'z', -8, 8);
bone('waist', 'torso', body(0, -0.28, 0), body(0, -0.45, 0)); hinge('waist', 'y', -16, 16);
bone('neck', 'torso', body(...NECK.p), add(body(...NECK.p), scale(NECK.axis, 0.2))); slide('neck', NECK.axis, -NECK.retract, 0.04);
bone('head_yaw', 'neck', body(...HP(0, 0.45, 0.36)), body(...HP(0, 0.56, 0.36))); hinge('head_yaw', 'y', -30, 30);
bone('head', 'head_yaw', body(...HP(0, 0.45, 0.36)), body(...HP(0, 0.45, 0.62))); hinge('head', 'x', -16, 10);
// catapult: a two-stage ram down the middle of the body
bone('ram1', 'torso', body(0, RAM.top, 0), body(0, RAM.tip0, 0)); slide('ram1', '-y', 0, RAM.s1);
bone('ram2', 'ram1', body(0, RAM.top - 0.1, 0), body(0, RAM.tip0, 0)); slide('ram2', '-y', 0, RAM.s2);
for (const [sd, s] of SIDES) {
  const xf = (p) => X(s, p), n = (b) => `${b}.${sd}`;
  bone(n('hipy'), 'waist', xf(yz(0.2, [LEG.H[0] + 0.1, LEG.H[1]])), xf(yz(0.2, [LEG.H[0] - 0.05, LEG.H[1]]))); hinge(n('hipy'), s > 0 ? 'y' : '-y', -14, 14);
  bone(n('hip'), n('hipy'), xf(yz(0.26, LEG.H)), xf(yz(XT, LEG.H))); hinge(n('hip'), s > 0 ? 'z' : '-z', -7, 12);
  bone(n('thigh'), n('hip'), xf(yz(XT, LEG.H)), xf(yz(XT, LEG.K))); hinge(n('thigh'), 'x', FOLD_L.thigh, 55);
  bone(n('shin'), n('thigh'), xf(yz(XS, LEG.K)), xf(yz(XS, LEG.A))); hinge(n('shin'), 'x', -70, FOLD_L.shin);
  bone(n('tarsus'), n('shin'), xf(yz(XA, LEG.A)), xf(yz(XA, LEG.B))); hinge(n('tarsus'), 'x', -16, FOLD_L.tarsus);
  bone(n('ankr'), n('tarsus'), xf(yz(XF, LEG.B)), xf(yz(XF, [LEG.B[0] - 0.05, LEG.B[1]]))); hinge(n('ankr'), s > 0 ? 'z' : '-z', -14, 14);   // ankle roll: keeps the sole flat while the body sways over it
  bone(n('foot'), n('ankr'), xf(yz(XF, LEG.B)), xf(yz(XF, LEG.T))); hinge(n('foot'), 'x', -19, FOLD_L.foot);
  bone(n('toe'), n('foot'), xf(yz(XF, LEG.T)), xf(yz(XF, [LEG.T[0], LEG.T[1] + 0.14]))); hinge(n('toe'), 'x', -26, 8);
  bone(n('clav'), 'torso', xf(body(...SHOULDER_B)), xf(add(body(...SHOULDER_B), [0.15, 0, 0])));
  slide(n('clav'), X(s, CLAV_AXIS), 0, CLAV_D);
  bone(n('flank'), 'torso', xf(body(0.62, 0.05, -0.04)), xf(body(0.72, 0.05, -0.04))); slide(n('flank'), X(s, [-1, 0, 0]), 0, FLANK_D); FOLD[n('flank')] = FLANK_D;
  bone(n('uarm'), n('clav'), xf(yz(XARM, ARM.S)), xf(yz(XARM, ARM.E))); hinge(n('uarm'), 'x', FOLD_L.uarm, 30);
  bone(n('farm'), n('uarm'), xf(yz(XARM, ARM.E)), xf(yz(XARM, ARM.W))); hinge(n('farm'), 'x', -20, FOLD_L.farm);
  bone(n('hand'), n('farm'), xf(yz(XARM, ARM.W)), xf(yz(XARM, ARM.Q))); hinge(n('hand'), 'x', -18, 32);
  bone(n('claw'), n('hand'), xf(yz(XARM + 0.055, add2(ARM.Q, [0.04, -0.06]))), xf(yz(XARM + 0.055, add2(ARM.Q, [0.1, 0.05])))); hinge(n('claw'), 'x', -5, 5);
  { const XW = XARM + 0.055, d = norm2(sub2(ARM.W, ARM.E)), f = [d[1], -d[0]], A0 = add2(add2(ARM.E, scale2(d, 0.16)), scale2(f, -0.125)), B0 = add2(ARM.W, scale2(f, -0.075));
    O('cons', 'add_piston', { name: n('wrist_ram'), from: r5(xf(yz(XW, A0))), fromBone: n('farm'), to: r5(xf(yz(XW, B0))), toBone: n('hand'), radius: 0.03, rodRadius: 0.015, cylLength: 0.55, rodLength: 0.6, color: COL.graphite, rodColor: COL.steel, segments: 12 }); }
}

// the frame every part of the fold is computed in
const bones0 = sortBones(replay([...L.bone, ...L.joint]).state.bones), byName0 = new Map(bones0.map((b) => [b.name, b]));
const W0 = worldPose(bones0, { rot: FOLD, solve: 'pistons' });
const toBind = (bn, p) => { const b = byName0.get(bn), w = W0.get(bn); return add(b.head, quatRotate(quatInv(w.q), sub(p, w.p))); };
const dirToBind = (bn, d) => quatRotate(quatInv(W0.get(bn).q), d);
const toFold = (bn, p) => { const b = byName0.get(bn), w = W0.get(bn); return add(w.p, quatRotate(w.q, sub(p, b.head))); };

// ---------- shell moving parts ----------
// A hinge given where it lies in the FOLDED pose (point, axis). swing = turn from folded to standing about that axis.
export const LAMES = [];
const LAME = {};
function flap(name, parent, Pf, af, swing, margin = 0) {
  const head = toBind(parent, Pf), a = norm(dirToBind(parent, af)), sx = /\.R$/.test(name) ? -1 : 1;
  bone(name, parent, head, add(head, [sx * 0.15, 0.1, 0]));
  const v = -swing, lo = Math.min(0, v) - (v < 0 ? margin : 0), hi = Math.max(0, v) + (v > 0 ? margin : 0);
  hinge(name, a, lo, hi);
  FOLD[name] = v;
  LAMES.push(name);
  LAME[name] = { parent, a, v, head };
}
// a plate carrier on a lame: slides out along d (folded-pose direction) by POP once the lame has closed
function popOut(name, lameName, d) {
  const l = LAME[lameName], db = norm(quatRotate(quatInv(quatAxisAngle(l.a, l.v * DEG)), dirToBind(l.parent, d)));
  bone(name, lameName, l.head, add(l.head, scale(db, 0.12))); slide(name, db, 0, POP); FOLD[name] = POP;
}
const dirOf = (lat, lon) => [Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG), Math.cos(lat * DEG) * Math.cos(lon * DEG)];
const onSphere = (lat, lon, r = R) => add(C, scale(dirOf(lat, lon), r));
const lonE = (l) => [Math.cos(l * DEG), 0, -Math.sin(l * DEG)];     // direction of increasing longitude at the equator
const Y = [0, 1, 0];
// a lame turns about an axis through the ball centre, so it stays on its sphere
const lame = (name, parent, axis, swing) => flap(name, parent, C, axis, swing);

// the bottom cap: a fore and an aft plate slide up under the abdomen and the rump plate, two side wings swing out as hip guards
lame('keel_f', 'waist', [1, 0, 0], -KEEL_SWING); popOut('keel_fp', 'keel_f', dirOf(-74, 0));
lame('keel_r', 'waist', [1, 0, 0], KEEL_SWING); popOut('keel_rp', 'keel_r', dirOf(-74, 180));
for (const [sd, s] of SIDES) {
  const n = (b) => `${b}.${sd}`;
  lame(n('keel_w'), 'waist', pm(s, [0, 0, 1]), WING_SWING); popOut(n('keel_wp'), n('keel_w'), norm([s * 0.42, -0.907, 0]));
  lame(n('sh_f'), n('farm'), pm(s, Y), 13);                          // forearm shield: fore and aft lames close up behind it
  lame(n('sh_a'), n('farm'), pm(s, Y), -13);
  lame(n('kneel'), n('shin'), pm(s, Y), 37);                         // knee lame slides back under the shin guard
  lame(n('toel'), n('foot'), pm(s, lonE(144)), 22);                  // toe lame slides back under the heel plate
}
// charge lights: bars in slots that rise and sink along their own radius
export const LAMPS = [['lamp_c', 6, 0, 0.06], ['lamp_b.L', 40, 141, 0.1], ['lamp_b.R', 40, -141, 0.1], ['lamp_d', 74, 180, 0.14]];
for (const [nm, la, lo] of LAMPS) { const d = dirOf(la, lo), p = onSphere(la, lo, R - 0.06); bone(nm, 'torso', p, add(p, scale(d, 0.1))); slide(nm, d, -0.02, 0.0); }
O('pose', 'add_pose', { name: 'folded', joints: r5(FOLD), limits: true });

// ---------- shell patches ----------
const dR = (m) => (m / R) / DEG;                    // metres on the sphere -> degrees
function bandProfile(lat0, lat1, r, t) {            // latitude band as a revolve profile [rho, h] about +Y, seams and chamfers included
  const ri = r - t, h = dR(SEAM / 2), c = dR(EDGE), pole = (a) => Math.abs(Math.abs(a) - 90) < 1e-6;
  const a0 = pole(lat0) ? lat0 : lat0 + h, a1 = pole(lat1) ? lat1 : lat1 - h;
  const P = (rr, a) => [Math.max(0, rr * Math.cos(a * DEG)), rr * Math.sin(a * DEG)], out = [], STEP = 3.75;
  const arc = (rr, u, v) => { const n = Math.max(1, Math.ceil(Math.abs(v - u) / STEP)); for (let i = 0; i <= n; i++) out.push(P(rr, u + ((v - u) * i) / n)); };
  arc(r, pole(lat0) ? a0 : a0 + c, pole(lat1) ? a1 : a1 - c);
  if (!pole(lat1)) out.push(P(r - EDGE, a1));
  arc(ri, a1, a0);
  if (!pole(lat0)) out.push(P(r - EDGE, a0));
  return out;
}
// everything on the +n side of a plane through the centre (less half a seam), with a 45-degree chamfer where it meets the sphere
function capProfile(r, t) {
  const g1 = 90 - dR(SEAM / 2), up = r + 0.06, g2 = g1 - dR(EDGE + 0.06), lo = r - t - 0.1;
  const P = (rr, g) => [rr * Math.sin(g * DEG), rr * Math.cos(g * DEG)];
  return [[0, 1.6], [1.6, 1.6], [1.6, P(up, g2)[1]], P(up, g2), P(r - EDGE, g1), P(lo, g1), [0, P(lo, g1)[1]]];
}
export const PLATES = [];
// One plate: lat0..lat1, lon0..lon1 (lon from +Z toward +X), authored in the folded pose, riding bone b.
function plate(name, b, lat0, lat1, lon0, lon1, m = 'armour', o = {}) {
  const r = o.r ?? R, t = o.t ?? SHELL_T;
  PLATES.push({ name, bone: b, lat0, lat1, lon0, lon1, m, r });
  rev(name, b, C, add(C, Y), bandProfile(lat0, lat1, r, t), m, { ...posed, segments: 96 });
  if (lon0 == null) return;
  [lonE(lon0), scale(lonE(lon1), -1)].forEach((n, i) => { const k = `${name}__c${i}`; rev(k, b, C, add(C, n), capProfile(r, t), m, { ...posed, segments: 72 }); keep(name, k); });
}
const lame2 = { r: R2, t: T2 };
const both = (fn) => { for (const [sd, s] of SIDES) fn(sd, s, (l0, l1) => (s > 0 ? [l0, l1] : [-l1, -l0])); };
const { top: T, up: U, lo: D, bot: Bt } = LAT;
const OVER = 3;                                     // lames reach this many degrees under their neighbour: no seam there
const RUMP = [155, 205];                            // longitude span of the rump plate: the aft cap plate parks under it

plate('dome', 'torso', T, 90);
plate('chest', 'torso', D, U, -30, 30);
plate('head_crown', 'head', U, T, -26, 26);
plate('abdomen', 'waist', Bt, D, -28, 28);
plate('rump', 'waist', Bt, U, RUMP[0], RUMP[1]);
// half-spaces and bores for the cap plates, in the folded pose
const clipBox = (name, b, lo, hi) => { const k = `${name}__box`; O('solid', 'add_solid', { name: k, kind: 'box', center: r5(scale(add(lo, hi), 0.5)), size: r5(sub(hi, lo)), bone: b, ...M('armour'), ...posed }); keep(name, k); };
const capBore = (name, b) => { const k = `${name}__bore`; cyl(k, b, body(0, -1.2, 0), body(0, -0.6, 0), HOLE, 'armour', posed); cut(name, k); };
const capT = 0.04;
plate('keel_f_plate', 'keel_fp', -90, Bt, -90, 90, 'armour', { t: capT }); clipBox('keel_f_plate', 'keel_fp', body(-XK + SEAM / 2, -1.2, -1.2), body(XK - SEAM / 2, 0, 1.2)); capBore('keel_f_plate', 'keel_fp');
plate('keel_r_plate', 'keel_rp', -90, Bt, 90, 270, 'armour', { t: capT }); clipBox('keel_r_plate', 'keel_rp', body(-XK + SEAM / 2, -1.2, -1.2), body(XK - SEAM / 2, 0, 1.2)); capBore('keel_r_plate', 'keel_rp');
both((sd, s, lr) => {
  const n = (b) => `${b}.${sd}`;
  const P = (name, b, a0, a1, l0, l1, m, o) => plate(`${name}.${sd}`, b, a0, a1, ...lr(l0, l1), m, o);
  P('pauldron', n('clav'), U, T, 52, 128);
  P('back', 'torso', U, T, 128, 180);
  P('cheek_plate', 'torso', D, U, 30, 52);
  P('collar_plate', 'torso', U, T, 26, 52);
  P('wing', n('keel_wp'), -90, Bt, 0, 180, 'armour', { t: capT });
  clipBox(`wing.${sd}`, n('keel_wp'), body(s > 0 ? XK + SEAM / 2 : -1.2, -1.2, -1.2), body(s > 0 ? 1.2 : -XK - SEAM / 2, 0, 1.2));
  P('shield', n('farm'), D, U, 64, 113);
  P('shf_plate', n('sh_f'), D, U, 52, 64 + OVER, 'armour', lame2);
  P('sha_plate', n('sh_a'), D, U, 113 - OVER, 125, 'armour', lame2);
  P('heel', n('foot'), D, 0, 125, RUMP[0]);
  P('toe_plate', n('toel'), 0 - OVER, U, 125, RUMP[0] + OVER, 'armour', lame2);
  P('shinguard', n('shin'), Bt, D, 66, 120);
  P('knee_plate', n('kneel'), Bt, D, 28, 66 + OVER, 'armour', lame2);
  P('hock', n('tarsus'), Bt, D, 120, RUMP[0]);
});

// ---------- structure in the folded pose: ribs from a plate to its limb ----------
const P_f = (bn, bindPt) => toFold(bn, bindPt);
function rib(name, b, la, lo, fromBind, w, m = 'gunmetal', rr = R - SHELL_T + 0.004) {
  const e = onSphere(la, lo, rr), f = P_f(b, fromBind), d = norm(sub(f, e)), rn = norm(sub(e, C));
  const frame = (n) => { const a = norm(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : Y)); return [a, cross(n, a)]; };
  const ring = (p, n, k) => { const [a, c] = frame(n); return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => add(p, add(scale(a, u * w[0] * k), scale(c, v * w[1] * k)))); };
  hull(name, b, [...ring(e, rn, 1.3), ...ring(f, d, 1)], m, posed);
}
// ---------- surface detail, all authored on the sphere in the folded pose ----------
const pad = (name, b, a0, a1, l0, l1, inset, m = 'armour', h = 0.007) => { const cm = Math.cos(((a0 + a1) / 2) * DEG); plate(name, b, a0 + inset, a1 - inset, l0 == null ? null : l0 + inset / cm, l1 == null ? null : l1 - inset / cm, m, { r: R + h, t: 0.02 }); PLATES.pop(); };
const sp = (la, lo, h = 0) => onSphere(la, lo, R + h);
// a flat tile on the sphere from four (lat, lon) corners
const tile = (name, b, cs, m, h = 0.0085) => { // a flat-looking decal that follows the sphere: its top is a 4 x 4 grid of points on the surface
  const [a, c, d, e] = cs, g = (u, v) => [0, 1].map((k) => (a[k] * (1 - u) + c[k] * u) * (1 - v) + (e[k] * (1 - u) + d[k] * u) * v), top = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const [la, lo] = g(i / 3, j / 3); top.push(sp(la, lo, h)); }
  hull(name, b, [...top, ...cs.map(([la, lo]) => sp(la, lo, -0.012))], m, posed);
};
function boltRow(g, b, pts, m = 'gunmetal') { pts.forEach(([la, lo]) => addTo(g, b, m, (nm) => { const d = dirOf(la, lo), a = onSphere(la, lo, R - 0.01), e = onSphere(la, lo, R + 0.008); O('solid', 'add_solid', { name: nm, kind: 'cylinder', from: r5(a), to: r5(e), radius: 0.015, segments: 8, bone: b, ...M(m), ...posed }); })); }
const corners = (a0, a1, l0, l1, ia = 3.2, il = 3.2) => { const c = Math.cos(((a0 + a1) / 2) * DEG), dl = il / c; return [[a0 + ia, l0 + dl], [a0 + ia, l1 - dl], [a1 - ia, l0 + dl], [a1 - ia, l1 - dl]]; };
function chevron(name, b, lat, lon, h, w, dir, m = 'signal') { // one V, pointing dir (+1 up)
  const c = Math.cos(lat * DEG), wl = (w * 57.3) / c, tl = 1.6 / c;
  tile(`${name}_a`, b, [[lat, lon - tl], [lat, lon + tl], [lat - dir * h, lon + wl + tl], [lat - dir * h, lon + wl - tl]], m); tile(`${name}_b`, b, [[lat, lon - tl], [lat, lon + tl], [lat - dir * h, lon - wl + tl], [lat - dir * h, lon - wl - tl]], m); join(`${name}_a`, `${name}_b`);
}

// ---------- bind-pose structure helpers ----------
// a flat link in its own x lane: two round eyes joined by a web (P0, P1 are [y, z]); neighbours in other lanes can pass it freely
function dog(name, b, x, w, P0, P1, r0, r1, m = 'graphite', xf = (p) => p) {
  const ring = (P, r) => Array.from({ length: 12 }, (_, i) => { const a = (i * TAU) / 12; return [P[0] + r * Math.cos(a), P[1] + r * Math.sin(a)]; });
  const pts = [...ring(P0, r0), ...ring(P1, r1)].flatMap(([yy, zz]) => [-1, 1].map((k) => xf(body(x + k * w, yy, zz))));
  hull(name, b, pts, m);
}
const pinX = (name, b, x0, x1, P, r, xf, m = 'steel') => cyl(name, b, xf(body(x0, P[0], P[1])), xf(body(x1, P[0], P[1])), r, m);
function beam(name, b, P0, P1, [w0, h0], [w1, h1] = [w0, h0], m = 'graphite', o = {}) {
  const d = norm(sub(P1, P0)), xv = o.side || [1, 0, 0], n = norm(cross(d, xv)), v = cross(n, d), ch = o.ch ?? 0.22;
  const ring = (P, w, h) => { const c = Math.min(w, h) * ch; return [[w, h - c], [w - c, h], [-(w - c), h], [-w, h - c], [-w, -(h - c)], [-(w - c), -h], [w - c, -h], [w, -(h - c)]].map(([a, e]) => add(P, add(scale(v, a), scale(n, e)))); };
  hull(name, b, [...ring(P0, w0, h0), ...ring(P1, w1, h1)], m, o.extra || {});
}
const bodyPts = (list) => list.map((p) => body(...p));
const mirX = (list) => [-1, 1].flatMap((s) => list.map(([x, y, z]) => [s * x, y, z]));

// ---------- torso ----------
hull('core', 'torso', bodyPts(mirX([[0.26, -0.26, 0.2], [0.26, -0.26, -0.26], [0.34, 0.05, 0.34], [0.34, 0.05, -0.38], [0.32, 0.48, 0.3], [0.32, 0.48, -0.36], [0.18, 0.6, 0.1], [0.18, 0.6, -0.3]])), 'graphite');
hull('chest_block', 'torso', bodyPts(mirX([[0.3, -0.12, 0.34], [0.3, 0.2, 0.36], [0.27, -0.12, 0.8], [0.27, 0.17, 0.8]])), 'gunmetal');
cyl('core_bore', 'torso', body(0, 0.0, 0), body(0, -0.4, 0), 0.118, 'dark'); cut('core', 'core_bore');
cyl('gyro_bay', 'torso', body(0, -0.02, 0), body(0, 0.2, 0), 0.19, 'dark'); cut('core', 'gyro_bay');
cyl('ram_tube', 'torso', body(0, RAM.top + 0.08, 0), body(0, RAM.tube, 0), RAM.r0, 'gunmetal');
rev('ram_collar', 'torso', body(0, RAM.top + 0.1, 0), body(0, RAM.top + 0.02, 0), [[0.09, 0], [0.15, 0], [0.15, 0.03], [0.13, 0.08], [0.09, 0.08]], 'steel');
cyl('ram_stage1', 'ram1', body(0, RAM.top, 0), body(0, -0.9, 0), RAM.r1, 'steel');
cyl('ram_stage2', 'ram2', body(0, RAM.top - 0.12, 0), body(0, RAM.tip0, 0), RAM.r2, 'steel');
{ // the foot: a dished plug whose outer face is a patch of the shell sphere, so the ball rests on it and it closes the pole
  const Rf = RAM.foot, h = (r) => Math.sqrt(Rf * Rf - r * r), P = RAM.plug;
  rev('ram_pad', 'ram2', C, body(0, -1, 0), [[0, 0.905], [RAM.r2 + 0.004, 0.905], [0.1, 0.935], [P - 0.004, 0.948], [P, 0.955], [P, h(P) - 0.008], [P - 0.008, h(P - 0.008)], [0.09, h(0.09)], [0.045, h(0.045)], [0, Rf]], 'gunmetal', { segments: 32 });
}
for (const [a, b] of [['ram_tube', 'ram_stage1'], ['ram_tube', 'ram_stage2'], ['ram_stage1', 'ram_stage2'], ['ram_stage1', 'ram_pad'], ['ram_stage2', 'ram_pad'], ['ram_collar', 'ram_stage1'], ['ram_collar', 'ram_stage2']]) O('solid', 'allow_overlap', { a, b, why: 'telescoping catapult ram: each stage runs inside the one above' });
// gimbal hub on the ball bone, spine ring, fan housing on the chest block
rev('gyro', 'ball', body(0, 0.0, 0), body(0, 0.18, 0), [[0.05, 0], [0.17, 0.0], [0.17, 0.03], [0.13, 0.05], [0.13, 0.13], [0.17, 0.15], [0.17, 0.18], [0.05, 0.18]], 'steel');
for (const [nm, la, lo, hw] of LAMPS) {
  const d = dirOf(la, lo), t = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : Y)), u = cross(d, t), p = onSphere(la, lo, R - 0.002);
  const pts = (hw, hh, dr) => [-1, 1].flatMap((a) => [-1, 1].map((c) => add(add(p, scale(d, dr)), add(scale(t, a * hw), scale(u, c * hh)))));
  hull(nm + '_bar', nm, [...pts(hw, 0.022, -0.012), ...pts(hw + 0.01, 0.03, -0.046)], 'glow', posed);
  hull(nm + '_slot', 'torso', [...pts(hw + 0.03, 0.038, 0.03), ...pts(hw + 0.03, 0.038, -0.09)], 'dark', posed);
}
cut('chest', 'lamp_c_slot'); cut('dome', 'lamp_d_slot'); cut('back.L', 'lamp_b.L_slot'); cut('back.R', 'lamp_b.R_slot');
// back pack: heat-exchanger fins and coolant lines across the rear of the core
hull('pack', 'torso', bodyPts(mirX([[0.24, -0.16, -0.34], [0.24, 0.3, -0.36], [0.2, -0.12, -0.5], [0.2, 0.26, -0.52]])), 'gunmetal');
O('solid', 'add_solid', { name: 'pack_fins', kind: 'box', center: r5(body(0, -0.08, -0.53)), size: [0.34, 0.016, 0.07], bone: 'torso', ...M('steel'), pattern: { count: 7, step: [0, 0.05, 0] } });
for (const k of [-1, 1]) { cyl(`pipe_a${k > 0 ? 'L' : 'R'}`, 'torso', body(k * 0.225, -0.12, -0.42), body(k * 0.225, 0.3, -0.44), 0.024, 'steel'); cyl(`pipe_b${k > 0 ? 'L' : 'R'}`, 'torso', body(k * 0.31, -0.06, -0.3), body(k * 0.31, 0.34, -0.32), 0.018, 'signal'); }
rev('waist_ring', 'waist', body(0, -0.26, 0), body(0, -0.33, 0), [[0.12, 0], [0.24, 0], [0.27, 0.02], [0.27, 0.05], [0.24, 0.07], [0.12, 0.07]], 'steel');
beam('side_port.L', 'torso', body(0.3, 0.12, 0.05), body(0.35, 0.12, 0.05), [0.14, 0.09], [0.12, 0.07], 'gunmetal', { side: [0, 0, 1] });
beam('side_port.R', 'torso', body(-0.3, 0.12, 0.05), body(-0.35, 0.12, 0.05), [0.14, 0.09], [0.12, 0.07], 'gunmetal', { side: [0, 0, 1] });
// pelvis, with the ram running through it
hull('pelvis', 'waist', bodyPts(mirX([[0.17, -0.3, 0.14], [0.17, -0.3, -0.2], [0.2, -0.42, 0.14], [0.2, -0.42, -0.22], [0.2, -0.6, 0.08], [0.2, -0.6, -0.16], [0.12, -0.7, 0.03], [0.12, -0.7, -0.1]])), 'gunmetal');
cyl('pelvis_bore', 'waist', body(0, -0.2, 0), body(0, -0.8, 0), 0.118, 'dark'); cut('pelvis', 'pelvis_bore');
// head and neck: a low, wide sensor housing that stands forward and clear of the chest on its neck, and fits its pocket when it retracts
const hb = (list) => bodyPts(mirX(list).map((p) => HP(...p)));
const headPts = hb([[0.25, 0.33, 0.28], [0.29, 0.47, 0.3], [0.3, 0.34, 0.62], [0.25, 0.48, 0.66], [0.1, 0.27, 0.46]]);
hull('head_core', 'head', headPts, 'graphite');
const chinPts = hb([[0.27, 0.31, 0.46], [0.26, 0.31, 0.68], [0.12, 0.255, 0.46], [0.13, 0.26, 0.72]]);
hull('head_chin', 'head', chinPts, 'gunmetal');
hull('head_brow', 'head', hb([[0.28, 0.45, 0.58], [0.25, 0.49, 0.6], [0.26, 0.43, 0.71], [0.22, 0.47, 0.71]]), 'armour');
hull('visor_bay', 'head', hb([[0.25, 0.345, 0.62], [0.25, 0.43, 0.65], [0.23, 0.35, 0.7], [0.23, 0.425, 0.705]]), 'dark');
hull('visor', 'head', hb([[0.2, 0.375, 0.69], [0.2, 0.41, 0.695], [0.19, 0.378, 0.712], [0.19, 0.407, 0.716]]), 'glow');
const lens = (nm, x, y, r) => { cyl(`${nm}_tube`, 'head', body(...HP(x, y, 0.62)), body(...HP(x, y, 0.715)), r + 0.012, 'steel'); cyl(`${nm}_eye`, 'head', body(...HP(x, y, 0.7)), body(...HP(x, y, 0.722)), r, 'glow'); };
lens('lens_c', 0, 0.312, 0.03); for (const [t, k] of [['L', 1], ['R', -1]]) lens(`lens_${t}`, k * 0.14, 0.318, 0.018);
for (const [t, k] of [['L', 1], ['R', -1]]) { hull(`head_pod.${t}`, 'head', bodyPts([[0.25, 0.36, 0.36], [0.25, 0.46, 0.36], [0.25, 0.36, 0.6], [0.25, 0.45, 0.6], [0.315, 0.38, 0.4], [0.315, 0.44, 0.4], [0.315, 0.38, 0.57], [0.315, 0.43, 0.57]].map(([x, y, z]) => HP(k * x, y, z))), 'gunmetal'); }
cyl('sensor_bar', 'head', body(...HP(-0.2, 0.47, 0.6)), body(...HP(0.2, 0.47, 0.6)), 0.026, 'steel');
rib('head_rib', 'head', 40, 0, body(...HP(0, 0.47, 0.48)), [0.12, 0.05]);
rib('head_rib2', 'head', 30, 18, body(...HP(0.18, 0.47, 0.56)), [0.05, 0.03]); rib('head_rib3', 'head', 30, -18, body(...HP(-0.18, 0.47, 0.56)), [0.05, 0.03]);
// the neck column runs along the retract axis, so it slides straight into its sleeve in the core
{ const H0 = body(...HP(0, 0.43, 0.36)), a = NECK.axis; beam('neck_col', 'neck', sub(H0, scale(a, 0.24)), add(H0, scale(a, 0.02)), [0.09, 0.075], [0.09, 0.075], 'gunmetal', { side: [1, 0, 0] });
  beam('neck_sleeve', 'torso', sub(H0, scale(a, 0.24 + NECK.retract + 0.03)), add(H0, scale(a, 0.1)), [0.096, 0.081], [0.096, 0.081], 'dark', { side: [1, 0, 0] }); cut('core', 'neck_sleeve');
  hull('neck_guard', 'torso', bodyPts(mirX([[0.13, 0.46, 0.2], [0.13, 0.46, 0.34], [0.115, 0.525, 0.22], [0.115, 0.505, 0.33]])), 'gunmetal'); hull('neck_guard_cut', 'torso', [...[-1, 1].flatMap((k) => [sub(H0, scale(a, 0.6)), add(H0, scale(a, 0.2))].flatMap((P) => [-1, 1].map((m) => add(P, [k * 0.1, m * 0.09, 0]))))], 'dark'); cut('neck_guard', 'neck_guard_cut'); }
rev('neck_ring', 'head_yaw', body(...HP(0, 0.4, 0.36)), body(...HP(0, 0.46, 0.36)), [[0.05, 0], [0.12, 0], [0.13, 0.02], [0.13, 0.05], [0.05, 0.06]], 'steel');
// pocket for the head when it retracts
{ const all = [...headPts, ...chinPts, ...hb([[0.315, 0.38, 0.4], [0.315, 0.44, 0.57], [0.2, 0.3, 0.72], [0.26, 0.47, 0.71]])], P = [...all, ...all.map((p) => toFold('head', p))], pts = P.flatMap((p) => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [add(p, [a * 0.015, b * 0.015, 0.015]), add(p, [a * 0.015, b * 0.015, -0.015])]))); hull('head_pocket', 'torso', pts, 'graphite'); cut('core', 'head_pocket'); hull('head_pocket2', 'torso', pts, 'graphite'); cut('chest_block', 'head_pocket2'); }
// the flanks: standing-only side armour that slides in against the core before the arms come home, on two rods that run in bores in the core
const FLK = { x: 0.61, t: 0.05, y0: -0.2, y1: 0.28, z0: -0.4, z1: 0.32 };
both((sd, s) => {
  const n = (b) => `${b}.${sd}`, xf = (p) => X(s, body(...p)), F = FLK;
  hull(n('flank_plate'), n('flank'), [[F.x, F.y0 + 0.05, F.z0], [F.x, F.y1 - 0.04, F.z0 + 0.03], [F.x, F.y1, F.z0 + 0.14], [F.x, F.y1, F.z1 - 0.1], [F.x, F.y1 - 0.08, F.z1], [F.x, F.y0 + 0.1, F.z1], [F.x, F.y0, F.z1 - 0.14], [F.x, F.y0, F.z0 + 0.12]].flatMap(([x, y, z]) => [xf([x, y, z]), xf([x + F.t, y + Math.sign(0.04 - y) * 0.02, z + Math.sign(-0.04 - z) * 0.02])]), 'armour');
  hull(n('flank_pad'), n('flank'), [[0, -0.1, -0.26], [0, 0.17, -0.26], [0, 0.17, 0.16], [0, -0.1, 0.2]].flatMap(([, y, z]) => [xf([F.x + F.t - 0.004, y, z]), xf([F.x + F.t + 0.01, y + Math.sign(0.04 - y) * 0.012, z + Math.sign(-0.04 - z) * 0.012])]), 'graphite');
  for (let i = 0; i < 4; i++) { const y = -0.05 + i * 0.055; hull(i ? `flank_vent${i}.${sd}` : n('flank_vent'), n('flank'), [[-0.2, 0.1], [0.1, 0.1]].flatMap(([z]) => [0, 0.016].flatMap((dy) => [0, 0.008].map((dx) => xf([F.x + F.t + 0.008 + dx, y + dy, z])))), 'steel'); if (i) join(n('flank_vent'), `flank_vent${i}.${sd}`); }
  for (const [k, [y, z]] of [[0, [0.245, 0.14]], [1, [0.245, -0.2]], [2, [-0.1, -0.03]]]) { cyl(`flank_rod${k}.${sd}`, n('flank'), xf([0.3, y, z]), xf([F.x + 0.01, y, z]), 0.018, 'steel'); cyl(`flank_bore${k}.${sd}`, 'torso', xf([0.04, y, z]), xf([0.5, y, z]), 0.021, 'dark'); cut('core', `flank_bore${k}.${sd}`); }
  rib(n('cheek_rib'), 'torso', 8, s * 41, xf([0.28, 0.12, 0.44]), [0.06, 0.035]); rib(n('collar_rib'), 'torso', 38, s * 39, xf([0.24, 0.42, 0.18]), [0.06, 0.03]);
});
rib('rump_rib_a', 'waist', -18, 180, body(0, -0.3, -0.16), [0.13, 0.04]); rib('rump_rib_b', 'waist', -40, 180, body(0, -0.52, -0.16), [0.11, 0.04]); rib('abd_rib', 'waist', -40, 0, body(0, -0.5, 0.12), [0.11, 0.04]);
// bottom cap carriers. Two hoops under the pelvis carry the fore and aft plates; each wing rides a rail behind the hip. Plate > pin > shoe > rail
const HOOP = { x0: 0.145, x1: 0.175, r0: 0.845, r1: 0.87 };
const sagP = (x, r, ph) => { const q = Math.sqrt(r * r - x * x); return body(x, -q * Math.cos(ph * DEG), q * Math.sin(ph * DEG)); };
const sagBlock = (x0, x1, r0, r1, p0, p1) => [x0, x1].flatMap((x) => [r0, r1].flatMap((r) => [p0, p1].map((ph) => sagP(x, r, ph))));
function chain(name, b, m, seg, n) { for (let i = 0; i < n; i++) { const nm = i ? `${name}__${i}` : name; hull(nm, b, seg(i), m); if (i) join(name, nm); } }
for (const [t, k] of [['L', 1], ['R', -1]]) {
  const x0 = k > 0 ? HOOP.x0 : -HOOP.x1, x1 = k > 0 ? HOOP.x1 : -HOOP.x0, N = 14, A = 74;
  chain(`keel_hoop.${t}`, 'waist', 'gunmetal', (i) => sagBlock(x0, x1, HOOP.r0, HOOP.r1, -A + (2 * A * i) / N, -A + (2 * A * (i + 1)) / N), N);
  for (const z of [0.06, -0.12]) hull(`hoop_strut${z > 0 ? 'f' : 'a'}.${t}`, 'waist', [[0.09, -0.62, z - 0.03], [0.09, -0.62, z + 0.03], [0.16, -0.62, z - 0.03], [0.16, -0.62, z + 0.03], [0.145, -0.86, z - 0.03], [0.145, -0.86, z + 0.03], [0.175, -0.86, z - 0.03], [0.175, -0.86, z + 0.03]].map(([x, y, zz]) => body(k * x, y, zz)), 'graphite');
  for (const [nm, sg, hb2, pb] of [['keel_f', 1, 'keel_f', 'keel_fp'], ['keel_r', -1, 'keel_r', 'keel_rp']]) {
    const X0 = k > 0 ? 0.13 : -0.19, X1 = k > 0 ? 0.19 : -0.13, p0 = sg * 12, p1 = sg * 24;
    hull(`${nm}_shoe.${t}`, hb2, sagBlock(X0, X1, HOOP.r1, 0.897, Math.min(p0, p1), Math.max(p0, p1)), 'steel', posed);
    const d = dirOf(-74, sg > 0 ? 0 : 180), P = sagP(k * 0.205, 0.965, sg * 16); cyl(`${nm}_pin.${t}`, pb, P, sub(P, scale(d, 0.1)), 0.015, 'steel', posed);
  }
}
const WR = { z: -0.24, h: 0.02 }, wingP = (s, r, ph, z = WR.z) => { const q = Math.sqrt(r * r - z * z); return body(s * q * Math.sin(ph * DEG), -q * Math.cos(ph * DEG), z); };
both((sd, s) => {
  const n = (b) => `${b}.${sd}`, Z = WR.z, H = WR.h, N = 8, P0 = 15, P1 = 66, blk = (r0, r1, a, b, z0, z1) => [r0, r1].flatMap((r) => [a, b].flatMap((p) => [z0, z1].map((z) => wingP(s, r, p, z))));
  chain(n('wing_rail'), 'waist', 'gunmetal', (i) => blk(HOOP.r0, HOOP.r1, P0 + ((P1 - P0) * i) / N, P0 + ((P1 - P0) * (i + 1)) / N, Z - H, Z + H), N);
  hull(n('wing_stay'), 'waist', [wingP(s, HOOP.r0, P0, Z - H), wingP(s, HOOP.r1, P0, Z - H), wingP(s, HOOP.r0, P0, Z + H), wingP(s, HOOP.r1, P0, Z + H), wingP(s, HOOP.r0, P0 + 4, Z - H), wingP(s, HOOP.r1, P0 + 4, Z + H), ...[[0.17, -0.5, -0.16], [0.17, -0.5, -0.21], [0.17, -0.62, -0.13], [0.17, -0.62, -0.19]].map(([x, y, z]) => body(s * x, y, z))], 'graphite');
  hull(n('wing_shoe'), n('keel_w'), blk(HOOP.r1, 0.897, 24, 34, Z - 0.03, Z + 0.03), 'steel', posed);
  const d = norm([s * 0.42, -0.907, 0]), P = wingP(s, 0.965, 29, Z + 0.045); cyl(n('wing_pin'), n('keel_wp'), P, sub(P, scale(d, 0.1)), 0.015, 'steel', posed);
});

// ---------- limbs ----------
both((sd, s) => {
  const n = (b) => `${b}.${sd}`, xf = (p) => X(s, p), Y2 = (x, p) => xf(yz(x, p));
  const along = (a, b, L0, u, off = [0, 0]) => { const d = norm2(sub2(b, a)), p = add2(a, scale2(d, L0 * u)); return add2(p, off); };
  const front = (a, b) => { const d = norm2(sub2(b, a)); return [d[1], -d[0]]; };     // the side of a link facing forward when standing
  const lb = (name, b, x, a, c, L0, u0, u1, off0, off1, w0, w1, m) => { const f = front(a, c); beam(name, b, Y2(x, along(a, c, L0, u0, scale2(f, off0))), Y2(x, along(a, c, L0, u1, scale2(f, off1))), w0, w1, m, { side: [1, 0, 0] }); };
  const drum = (name, b, x0, x1, P, ri, r, m = 'gunmetal') => { const h = Math.abs(x1 - x0), c = Math.min(0.012, h / 4); rev(name, b, Y2(x0, P), Y2(x1, P), [[ri, 0], [r - c, 0], [r, c], [r, h - c], [r - c, h], [ri, h]], m); };
  // hip: yaw yoke on the pelvis, roll drum, thigh axle
  dog(n('hip_yoke'), n('hipy'), 0.2, 0.012, [LEG.H[0] + 0.02, LEG.H[1]], [LEG.H[0] - 0.13, LEG.H[1]], 0.09, 0.09, 'gunmetal', xf);
  cyl(n('hip_cap'), n('hipy'), xf(body(0.16, -0.3, -0.04)), xf(body(0.16, -0.4, -0.04)), 0.05, 'steel');
  dog(n('hip_b'), n('hip'), 0.28, 0.055, LEG.H, [LEG.H[0] - 0.02, LEG.H[1]], 0.15, 0.15, 'gunmetal', xf);
  drum(n('hip_drum'), n('hip'), 0.225, 0.335, LEG.H, 0.08, 0.19);
  pinX(n('hip_pin'), n('thigh'), 0.2, 0.47, LEG.H, 0.075, xf);
  // thigh: a heavy housing round the link, armour on the front, a muscle pack behind
  dog(n('thigh_b'), n('thigh'), XT, 0.06, along(LEG.H, LEG.K, Lt, 0.02), LEG.K, 0.155, 0.1, 'graphite', xf);
  lb(n('thigh_h'), n('thigh'), 0.375, LEG.H, LEG.K, Lt, 0.32, 0.9, 0, 0, [0.094, 0.135], [0.088, 0.098], 'graphite');
  lb(n('thigh_p'), n('thigh'), 0.375, LEG.H, LEG.K, Lt, 0.36, 0.86, 0.14, 0.105, [0.1, 0.022], [0.09, 0.018], 'armour');
  lb(n('thigh_r'), n('thigh'), 0.375, LEG.H, LEG.K, Lt, 0.38, 0.8, -0.13, -0.095, [0.07, 0.03], [0.06, 0.024], 'gunmetal');
  beam(n('thigh_s'), n('thigh'), Y2(0.472, along(LEG.H, LEG.K, Lt, 0.42)), Y2(0.472, along(LEG.H, LEG.K, Lt, 0.8)), [0.005, 0.05], [0.005, 0.04], 'signal', { side: [1, 0, 0] });
  // knee, shin
  pinX(n('knee_pin'), n('shin'), 0.34, 0.6, LEG.K, 0.05, xf);
  drum(n('knee_drum'), n('shin'), 0.6, 0.64, LEG.K, 0, 0.105, 'steel');
  dog(n('shin_b'), n('shin'), XS, 0.06, LEG.K, LEG.A, 0.1, 0.075, 'graphite', xf);
  lb(n('shin_h'), n('shin'), 0.555, LEG.K, LEG.A, Ls, 0.16, 0.86, 0, 0, [0.074, 0.098], [0.066, 0.074], 'graphite');
  lb(n('shin_p'), n('shin'), 0.555, LEG.K, LEG.A, Ls, 0.2, 0.82, 0.103, 0.08, [0.08, 0.02], [0.07, 0.016], 'armour');
  lb(n('shin_c'), n('shin'), 0.555, LEG.K, LEG.A, Ls, 0.12, 0.62, -0.1, -0.082, [0.05, 0.036], [0.044, 0.03], 'gunmetal');
  { const f = front(LEG.K, LEG.A); cyl(n('shin_rod'), n('shin'), Y2(0.555, along(LEG.K, LEG.A, Ls, 0.6, scale2(f, -0.082))), Y2(0.555, along(LEG.K, LEG.A, Ls, 0.88, scale2(f, -0.066))), 0.016, 'steel'); }
  rib(n('shin_rib1'), n('shin'), -40, s * 113, Y2(XS, along(LEG.K, LEG.A, Ls, 0.8)), [0.05, 0.03]);
  rib(n('shin_rib2'), n('shin'), -40, s * 76, Y2(XS, along(LEG.K, LEG.A, Ls, 0.45)), [0.05, 0.03]);
  // hock, tarsus
  pinX(n('hock_pin'), n('tarsus'), 0.36, 0.6, LEG.A, 0.045, xf);
  drum(n('hock_drum'), n('tarsus'), 0.345, 0.312, LEG.A, 0, 0.088, 'steel');
  dog(n('tarsus_b'), n('tarsus'), XA, 0.05, LEG.A, LEG.B, 0.085, 0.07, 'graphite', xf);
  lb(n('tarsus_p'), n('tarsus'), XA, LEG.A, LEG.B, La, 0.2, 0.8, 0.084, 0.07, [0.05, 0.016], [0.046, 0.014], 'armour');
  rib(n('hock_rib'), n('tarsus'), -47, s * 138, Y2(XA, along(LEG.A, LEG.B, La, 0.35)), [0.045, 0.03]);
  // ankle, foot, toes
  pinX(n('ankle_pin'), n('foot'), 0.36, 0.6, LEG.B, 0.04, xf);
  rev(n('ankle_ring'), n('ankr'), Y2(0.446, LEG.B), Y2(0.478, LEG.B), [[0.043, 0], [0.07, 0], [0.07, 0.032], [0.043, 0.032]], 'gunmetal');
  dog(n('foot_web'), n('foot'), XF, 0.06, LEG.B, [LEG.B[0] - 0.1, LEG.T[1] - 0.06], 0.07, 0.08, 'gunmetal', xf);
  const B = LEG.B, T_ = LEG.T, G0 = -C[1];
  hull(n('foot_b'), n('foot'), mirrorLane(XF, [[0.095, G0 + 0.05, B[1] - 0.2], [0.095, G0 + 0.05, T_[1] - 0.02], [0.095, B[0] - 0.09, B[1] - 0.12], [0.095, B[0] - 0.09, T_[1] - 0.04], [0.065, B[0] - 0.045, B[1] + 0.06], [0.065, B[0] - 0.045, T_[1] - 0.1]]).map((p) => xf(body(...p))), 'graphite');
  hull(n('sole'), n('foot'), mirrorLane(XF + 0.01, [[0.08, G0 + 0.05, B[1] - 0.26], [0.08, G0, B[1] - 0.22], [0.08, G0, T_[1] - 0.04], [0.078, G0 + 0.05, T_[1] - 0.01]]).map((p) => xf(body(...p))), 'rubber');
  rib(n('heel_rib'), n('foot'), -9, s * 140, Y2(XF, [B[0] - 0.05, (B[1] + T_[1]) / 2]), [0.05, 0.04]);
  dog(n('toe_b'), n('toe'), XF, 0.08, [T_[0], T_[1]], [T_[0] - 0.09, T_[1] + 0.12], 0.065, 0.045, 'gunmetal', xf);
  hull(n('toe_tip'), n('toe'), mirrorLane(XF + 0.01, [[0.08, G0, T_[1] + 0.03], [0.075, G0, T_[1] + 0.15], [0.08, G0 + 0.05, T_[1] + 0.01], [0.05, G0 + 0.04, T_[1] + 0.18], [0.06, T_[0] - 0.1, T_[1] + 0.04], [0.04, T_[0] - 0.12, T_[1] + 0.12]]).map((p) => xf(body(...p))), 'rubber');
  // shoulder: rail bars on the torso, a carriage on the clavicle that runs between them, yoke and drum
  const S = body(...SHOULDER_B), ax = CLAV_AXIS, side = norm(cross(ax, cross([0, 0, 1], ax)));
  for (const [k, tag] of [[1, 'a'], [-1, 'b']]) { const off = scale(side, k * 0.155); beam(`rail_${tag}.${sd}`, 'torso', xf(add(add(S, scale(ax, 0.3)), off)), xf(add(add(S, scale(ax, CLAV_D + 0.46)), off)), [0.022, 0.05], [0.022, 0.05], 'gunmetal', { side: X(1, side) }); }
  beam(n('clav_b'), n('clav'), xf(add(S, scale(ax, 0.04))), xf(add(S, scale(ax, CLAV_D + 0.3))), [0.07, 0.04], [0.07, 0.04], 'steel', { side: X(1, side) });
  beam(n('clav_car'), n('clav'), xf(add(S, scale(ax, 0.32))), xf(add(S, scale(ax, 0.42))), [0.132, 0.036], [0.132, 0.036], 'gunmetal', { side: X(1, side) });
  beam(n('clav_slot'), 'torso', xf(add(S, scale(ax, CLAV_D - 0.06))), xf(add(S, scale(ax, 2 * CLAV_D + 0.36))), [0.085, 0.055], [0.085, 0.055], 'dark', { side: X(1, side) }); cut('core', n('clav_slot'));
  dog(n('sh_yoke'), n('clav'), XARM - 0.15, 0.05, ARM.S, [ARM.S[0] + 0.03, ARM.S[1]], 0.115, 0.115, 'gunmetal', xf);
  drum(n('sh_drum'), n('clav'), XARM - 0.2, XARM - 0.1, ARM.S, 0.053, 0.135, 'steel');
  pinX(n('sh_pin'), n('uarm'), XARM - 0.2, XARM - 0.01, ARM.S, 0.05, xf);
  const XU = XARM - 0.055, XW = XARM + 0.055;
  dog(n('uarm_b'), n('uarm'), XU, 0.045, ARM.S, ARM.E, 0.11, 0.09, 'graphite', xf);
  lb(n('uarm_h'), n('uarm'), XU, ARM.S, ARM.E, Lu, 0.24, 0.84, 0, 0, [0.05, 0.1], [0.05, 0.088], 'graphite');
  lb(n('uarm_p'), n('uarm'), XU, ARM.S, ARM.E, Lu, 0.3, 0.8, 0.1, 0.09, [0.055, 0.014], [0.05, 0.012], 'armour');
  pinX(n('elbow_pin'), n('farm'), XU - 0.05, XW + 0.06, ARM.E, 0.045, xf);
  drum(n('elbow_drum'), n('farm'), XW + 0.055, XW + 0.095, ARM.E, 0, 0.1, 'steel');
  dog(n('farm_b'), n('farm'), XW, 0.055, ARM.E, ARM.W, 0.1, 0.085, 'graphite', xf);
  // heavy forearm: a casing round the link, armour on top, and a wrist ram underneath
  lb(n('farm_h'), n('farm'), XW + 0.02, ARM.E, ARM.W, Lf, 0.16, 0.9, 0, 0, [0.076, 0.09], [0.074, 0.098], 'gunmetal');
  lb(n('farm_p'), n('farm'), XW + 0.02, ARM.E, ARM.W, Lf, 0.2, 0.86, 0.098, 0.106, [0.082, 0.018], [0.08, 0.018], 'armour');
  rib(n('sh_rib'), n('farm'), 0, s * 88.5, Y2(XW, add2(ARM.E, scale2(sub2(ARM.W, ARM.E), 0.5))), [0.09, 0.07]);
  rib(n('pauld_rib'), n('clav'), 36, s * 84, Y2(XARM - 0.15, [ARM.S[0] + 0.06, ARM.S[1]]), [0.05, 0.04]);
  // hand: palm and a closing claw
  dog(n('palm'), n('hand'), XW, 0.06, ARM.W, ARM.Q, 0.08, 0.06, 'gunmetal', xf);
  const d = norm2(sub2(ARM.Q, ARM.W)), perp = [-d[1], d[0]];
  const f0 = ARM.Q;
  for (const [k, tag] of [[1, 'a']]) hull(`finger_${tag}.${sd}`, n('hand'), mirrorLane(XW + k * 0.035, [[0.022, ...add2(f0, scale2(perp, 0.05))], [0.022, ...add2(f0, scale2(perp, -0.05))], [0.016, ...add2(add2(f0, scale2(d, 0.09)), scale2(perp, 0.05))], [0.016, ...add2(add2(f0, scale2(d, 0.09)), scale2(perp, -0.0))]]).map((p) => xf(body(...p))), 'steel');
  dog(n('claw_b'), n('claw'), XW, 0.03, add2(f0, scale2(perp, -0.075)), add2(add2(f0, scale2(d, 0.08)), scale2(perp, -0.09)), 0.04, 0.018, 'steel', xf);
});
function mirrorLane(x, list) { return list.flatMap(([w, y, z]) => [[x - w, y, z], [x + w, y, z]]); }

// ---------- shell detail ----------
for (const [name, b, a0, a1, l0, l1] of [['chest', 'torso', D, U, -30, 30]]) { pad('chest_pad', b, a0, a1, l0, l1, 4); boltRow('chest_bolts', b, corners(a0, a1, l0, l1, 1.6, 1.6)); }
tile('chest_mark', 'torso', [[-16, -3.4], [-16, 3.4], [-9, 3.4], [-9, -3.4]], 'signal', 0.0085);
chevron('chest_chev', 'torso', -4, 0, 6, 0.07, 1, 'graphite');
plate('chest_seam', 'torso', 2.3, 2.8, -19, 19, 'glow', { r: R + 0.0085, t: 0.02 }); PLATES.pop();
pad('dome_pad', 'torso', 66, 90, null, null, 4); boltRow('dome_bolts', 'torso', Array.from({ length: 12 }, (_, i) => [61, i * 30]));
pad('rump_pad', 'waist', Bt + 3, U - 4, RUMP[0] + 3, RUMP[1] - 3, 3.5); boltRow('rump_bolts', 'waist', corners(Bt, U, RUMP[0], RUMP[1], 2, 2)); chevron('rump_chev', 'waist', -30, 180, 6, 0.1, -1); plate('rump_seam', 'waist', 2.3, 2.8, RUMP[0] + 6, RUMP[1] - 6, 'glow', { r: R + 0.0085, t: 0.02 }); PLATES.pop();
pad('abd_pad', 'waist', Bt, D, -28, 28, 4.5); chevron('abd_chev', 'waist', -29, 0, 6, 0.1, -1); chevron('abd_chev2', 'waist', -37, 0, 6, 0.1, -1); boltRow('abd_bolts', 'waist', corners(Bt, D, -28, 28, 2, 2));
pad('crown_pad', 'head', U, T, -26, 26, 5, 'graphite', 0.006); tile('crown_mark', 'head', [[30, -5], [30, 5], [36, 4], [36, -4]], 'signal', 0.0085);
both((sd, s, lr) => {
  const n = (b) => `${b}.${sd}`, L2 = (a, b) => lr(a, b), lo = (l) => s * l;
  const padS = (nm, b, a0, a1, l0, l1, ins, m, h) => { const [p, q] = L2(l0, l1); pad(n(nm), b, a0, a1, p, q, ins, m, h); };
  padS('pauld_pad', n('clav'), U, T, 52, 128, 5); boltRow(n('pauld_bolts'), n('clav'), corners(U, T, ...[52, 128].map((v) => v), 1.8, 1.8).map(([a, l]) => [a, lo(l)]));
  chevron(n('pauld_c1'), n('clav'), 49, lo(90), 6, 0.07, -1); chevron(n('pauld_c2'), n('clav'), 41, lo(90), 6, 0.07, -1);
  plate(n('pauld_seam'), n('clav'), 26, 26.5, ...L2(58, 122), 'glow', { r: R + 0.0085, t: 0.02 }); PLATES.pop();
  padS('cheek_pad', 'torso', D, U, 30, 52, 3); padS('collar_pad', 'torso', U, T, 26, 52, 3.5);
  padS('back_pad', 'torso', U, T, 128, 180, 4.2); boltRow(n('back_bolts'), 'torso', corners(U, T, 128, 180, 2, 2).map(([a, l]) => [a, lo(l)]));
  padS('sh_pad', n('farm'), D, U, 64, 113, 3.6, 'graphite', 0.005); padS('sh_pad2', n('farm'), D + 6, U - 6, 72, 105, 0.8, 'armour', 0.008); boltRow(n('sh_bolts'), n('farm'), corners(D, U, 64, 113, 1.7, 1.7).map(([a, l]) => [a, lo(l)]));
  tile(n('sh_mark'), n('farm'), [[10, lo(83)], [10, lo(93)], [15, lo(93)], [15, lo(83)]], 'signal', 0.0085);
   
  padS('guard_pad', n('shin'), Bt, D, 66, 120, 4); chevron(n('guard_c'), n('shin'), -31, lo(96), 6, 0.07, -1); chevron(n('guard_c2'), n('shin'), -39, lo(96), 6, 0.07, -1);
  padS('hock_pad', n('tarsus'), Bt, D, 120, RUMP[0], 3.6, 'graphite', 0.005);
  plate(n('sh_seam_a'), n('farm'), -20, 20, ...L2(110.2, 110.7), 'glow', { r: R + 0.0085, t: 0.02 }); PLATES.pop();
});

// ---------- clips ----------
const smooth = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * u * (u * (6 * u - 15) + 10); };
const ROOT_FOLD = RG - C[1];                       // root y that sets the ball on the ground
export const G = 9.81;
// planted-leg solve in the sagittal plane: hip height offset dy (body drops), tarsus angle from vertical -> joint values
const thetaD = (deg) => [-Math.cos(deg * DEG), Math.sin(deg * DEG)];
const TH_T0 = thetaOf(sub2(LEG.K, LEG.H)), TH_S0 = thetaOf(sub2(LEG.A, LEG.K)), TH_A0 = thetaOf(sub2(LEG.B, LEG.A));
function legPlanted(dy, thA) {
  // in the moving body frame the planted ankle sits at B - (dy, 0)
  const Bb = [LEG.B[0] - dy, LEG.B[1]], A = sub2(Bb, scale2(thetaD(thA), La));
  const K = meet(LEG.H, Lt, A, Ls, frontmost), aT = TH_T0 - thetaOf(sub2(K, LEG.H)), aS = TH_S0 - thetaOf(sub2(A, K)), aA = TH_A0 - thA;
  return { thigh: aT, shin: aS - aT, tarsus: aA - aS, foot: -aA };
}
export const CROUCH = { low: -0.55, dy: -0.46, thA: 8 };  // sinks to `low`, springs back up to `dy`, and the feet leave the ground from there
// the tuck between crouch and ball: knee and shin already home, the tarsus hanging clear of the ground on its way back
const LEG0 = legPlanted(CROUCH.dy, CROUCH.thA);
export const CROUCH_LEGS = { low: legPlanted(CROUCH.low, CROUCH.thA), dy: LEG0 };
const LEG1 = { thigh: FOLD_L.thigh, shin: FOLD_L.shin, tarsus: TH_A0 + 15 - wS, foot: FOLD_L.foot };
const legBlend = (a, b, u) => Object.fromEntries(Object.keys(a).map((k) => [k, ramp(a[k], b[k], u)]));

const DT = 1 / 30;
// makeClip: state(t) -> {joint: value, root: [x,y,z]}; keys are sampled, constant channels dropped
function makeClip(name, D, loop, state, o = {}) {
  const times = []; const n = Math.max(2, Math.round(D / DT));
  for (let i = 0; i <= n; i++) times.push((D * i) / n);
  for (const t of o.breaks || []) if (t > 0 && t < D && !times.some((x) => Math.abs(x - t) < 1e-3)) times.push(t);
  times.sort((a, b) => a - b);
  const samples = times.map((t) => ({ t, s: state(t) })), keys = {}, names = new Set(samples.flatMap((q) => Object.keys(q.s))); names.delete('root'); names.delete('@at');
  for (const b of names) {
    const v = samples.map((q) => q.s[b] ?? 0), lo = Math.min(...v), hi = Math.max(...v);
    if (hi - lo < 1e-6 && Math.abs(lo) < 1e-6) continue;
    keys[b] = hi - lo < 1e-6 ? [[0, r5(lo)]] : samples.map((q, i) => [r5(q.t), r5(v[i])]);
  }
  const root = samples.map((q) => [r5(q.t), r5(q.s.root || [0, 0, 0])]);
  const at = samples[0].s['@at'] ? Object.fromEntries(Object.keys(samples[0].s['@at']).map((b) => [b, samples.map((q) => [r5(q.t), r5(q.s['@at'][b])])])) : null;
  O('clip', 'add_clip', { name, duration: D, loop, ik: !!o.ik, keys, root, ...(at ? { positions: at } : {}), ...(o.disable ? { disable: o.disable } : {}), ...(o.fps ? { fps: o.fps } : {}) });
}
const stage = (t, t0, t1) => smooth((t - t0) / (t1 - t0));
const ramp = (a, b, u) => a + (b - a) * u;
const FV = (k) => FOLD[k];
const eachSide = (fn) => { for (const [sd] of SIDES) fn((b) => `${b}.${sd}`, sd); };
const STAND_LEG = { thigh: 0, shin: 0, tarsus: 0, foot: 0 };
const FOLD_LEG = { thigh: FOLD_L.thigh, shin: FOLD_L.shin, tarsus: FOLD_L.tarsus, foot: FOLD_L.foot };

// the ground-to-ball stages, as a function of a schedule table: joint -> [t0, t1] (0 = standing, 1 = folded)
function foldState(t, S, legFn, rootFn) {
  const out = { root: rootFn(t) };
  for (const [k, sch] of Object.entries(S)) {
    const u = stage(t, sch[0], sch[1]);
    if (k.endsWith('*')) { const b = k.slice(0, -1); eachSide((n) => { out[n(b)] = FV(n(b)) * u; }); } else out[k] = FV(k) * u;
  }
  Object.assign(out, legFn(t));
  return out;
}
function legsOut(vals) { const o = {}; eachSide((n) => { for (const [k, v] of Object.entries(vals)) o[n(k)] = v; }); return o; }

// FOLD: staged. 1 arms come in, 2 flanks and head, 3 crouch on planted feet, 4 the catapult foot comes down and takes the weight,
// 5 the legs let go and tuck, 6 the cap plates close round the ram, 7 the ram lets the ball down until the foot is flush with the shell
export const FOLD_T = { D: 3.0, crouch: [0.55, 1.82], lift: 2.05, end: 2.6, ram: [1.5, 1.92], sink: [2.2, 2.97] };
const ramSet = (e) => ({ ram1: Math.min(RAM.s1, e), ram2: Math.max(0, e - RAM.s1) });
const ramReach = (rootY) => Math.max(0, C[1] + rootY - RAM.foot);   // ram extension that keeps the foot on the ground
{
  const { D, crouch: [c0, c1], lift, end, ram: [r0, r1], sink: [k0, k1] } = FOLD_T;
  const S = { 'uarm*': [0.0, 0.95], 'farm*': [0.1, 1.05], 'hand*': [0.5, 1.0], 'flank*': [0.8, 1.25], 'clav*': [0.95, 1.5], 'sh_f*': [1.4, 1.85], 'sh_a*': [1.4, 1.85], neck: [0.75, 1.3], keel_f: [2.3, 2.68], keel_r: [2.34, 2.72], 'keel_w*': [2.3, 2.66], keel_fp: [2.7, 2.88], keel_rp: [2.72, 2.9], 'keel_wp*': [2.68, 2.86], 'kneel*': [2.66, 2.92], 'toel*': [2.66, 2.92] };
  const dyC = (t) => CROUCH.low * stage(t, c0, c1) + (CROUCH.dy - CROUCH.low) * stage(t, c1, lift);
  const legs = (t) => {
    if (t <= lift) return legsOut(legPlanted(dyC(t), TH_A0 + (CROUCH.thA - TH_A0) * stage(t, c0, c1)));
    const u1 = stage(t, lift, lift + 0.32), u2 = stage(t, lift + 0.24, end), o = legBlend(legBlend(LEG0, LEG1, u1), FOLD_LEG, u2);
    o.foot = ramp(LEG0.foot, FOLD_L.foot, stage(t, lift + 0.05, end));   // the foot stays level until it is clear of the ground
    return legsOut(o);
  };
  const rootY = (t) => (t <= lift ? dyC(t) : ramp(CROUCH.dy, ROOT_FOLD, stage(t, k0, k1)));
  makeClip('fold', D, false, (t) => ({ ...foldState(t, S, legs, (u) => [0, rootY(u), 0]), ...ramSet(ramReach(rootY(t)) * stage(t, r0, r1)) }));
}
const FOLDED_STATE = () => { const o = {}; for (const [k, v] of Object.entries(FOLD)) o[k] = v; return o; };
// CHARGE_IN: the ball winds up from rest to the charge rate at a steady angular acceleration. CHARGE: spins on the spot, lights pulse in two groups
export const SPIN_RATE = 720, SPIN_UP = 1;
const lampPulse = (t, f, k = 1) => -0.009 * k * (1 - Math.cos(TAU * f * t));
makeClip('charge_in', SPIN_UP, false, (t) => { const u = t / SPIN_UP; return { ...FOLDED_STATE(), ball: 0.5 * SPIN_RATE * SPIN_UP * u * u, root: [0, ROOT_FOLD, 0], lamp_c: lampPulse(t, 2, u), lamp_d: lampPulse(t, 2, u), 'lamp_b.L': lampPulse(t, 3, u), 'lamp_b.R': lampPulse(t, 3, u) }; });
makeClip('charge', 1, true, (t) => ({ ...FOLDED_STATE(), ball: SPIN_RATE * t, root: [0, ROOT_FOLD, 0], lamp_c: lampPulse(t, 2), lamp_d: lampPulse(t, 2), 'lamp_b.L': lampPulse(t, 3), 'lamp_b.R': lampPulse(t, 3) }));

// LAUNCH: the spin brakes evenly to the firing angle, the foot comes out through its hole and sets on the ground, the ram fires along the launch line.
// The foot leaves the ground with a kick off its rim, which sets the flight spin: constant from that moment on. The shell stays closed throughout
export const LAUNCH = (() => {
  const beta = 38, S = 0.7, hitZ = 10.9, hitY = RG + 0.32, angle0 = 360 + beta, tStop = (2 * angle0) / SPIN_RATE, t0 = tStop + 0.14, turns = 3;
  const c = Math.cos(beta * DEG), sn = Math.sin(beta * DEG), z1 = S * sn, y1 = RG + S * c, Dz = hitZ - z1, Dy = hitY - y1;
  const Tf = Math.sqrt((((Dz * c) / sn - Dy) * 2) / G), v = Dz / (sn * Tf), a = (v * v) / (2 * S), tk = v / a;
  const ext0 = (RG - RAM.plug * sn) / c - Math.sqrt(RAM.foot ** 2 - RAM.plug ** 2);   // the rim of the tilted foot touches the ground
  return { beta, S, hitZ, hitY, tStop, t0, t1: t0 + tk, tk, a, v, c, sn, z1, y1, Tf, D: t0 + tk + Tf, turns, angle0, ext0, spin: (360 * turns) / Tf };
})();
const K = LAUNCH;
export const flightAt = (tau) => [0, K.y1 + K.v * K.c * tau - 0.5 * G * tau * tau, K.z1 + K.v * K.sn * tau];
makeClip('launch', K.D, false, (t) => {
  const s = { ...FOLDED_STATE() };
  let ballA, root, ext;
  if (t < K.tStop) ballA = SPIN_RATE * t - (SPIN_RATE * t * t) / (2 * K.tStop);
  else if (t <= K.t1) ballA = K.angle0;
  else ballA = K.angle0 + K.spin * (t - K.t1);
  if (t < K.t0) root = [0, ROOT_FOLD, 0];
  else if (t <= K.t1) { const q = 0.5 * K.a * (t - K.t0) ** 2; root = [0, ROOT_FOLD + q * K.c, q * K.sn]; }
  else { const p = flightAt(t - K.t1); root = [0, p[1] - C[1], p[2]]; }
  if (t < K.t0) ext = K.ext0 * stage(t, K.tStop - 0.02, K.t0 - 0.01);
  else if (t <= K.t1) ext = K.ext0 + 0.5 * K.a * (t - K.t0) ** 2;
  else ext = (K.ext0 + K.S) * (1 - stage(t, K.t1 + 0.02, K.t1 + 0.26));
  return Object.assign(s, ramSet(ext), { ball: ballA, root });
}, { breaks: [K.t0, K.t1, K.tStop, K.t1 + 0.02], fps: 60 }); // the 0.14 s catapult stroke: 60 fps keys
// IMPACT: hits the target at t = 0, kicks back and up, two bounces, rolls to a stop with the head up (a whole number of turns)
export const IMPACT = (() => {
  const vz0 = -2.8, vy0 = 3.1, e = 0.42, yR = RG, seg = [];
  let t = 0, y = K.hitY, vy = vy0, vz = vz0, z = K.hitZ;
  for (let i = 0; i < 3; i++) {
    const d = (vy + Math.sqrt(vy * vy + 2 * G * (y - yR))) / G;
    seg.push({ t, y, vy, vz, z }); t += d; z += vz * d; y = yR; vy = -(vy - G * d) * e; vz *= 0.85;
  }
  const air = t, a0 = K.angle0 + 360 * K.turns, target = a0 - K.angle0, ROLL = 60; // ends a whole number of turns behind, head up; the last 60 degrees are rolled
  const w = (target + ROLL - a0) / air;                     // spin in the air, deg/s: the hit reverses it
  const rollDeg = -ROLL, dz = rollDeg * DEG * R, Tr = Math.abs((2 * dz) / vz);
  return { seg, air, w, a0, target, vzRoll: vz, Tr, dzRoll: dz, zEnd: z + dz, zAir: z, D: air + Tr + 0.2, hold: 0.2 };
})();
{
  const I = IMPACT;
  const at = (t) => {
    if (t >= I.air) {
      const r = Math.min(t - I.air, I.Tr), u = r / I.Tr, q = u - 0.5 * u * u; // constant deceleration; distance fraction = 2q
      return { y: RG, z: I.zAir + I.dzRoll * 2 * q, ang: I.a0 + I.w * I.air + (I.target - (I.a0 + I.w * I.air)) * 2 * q };
    }
    const s = [...I.seg].reverse().find((g) => t >= g.t), d = t - s.t;
    return { y: s.y + s.vy * d - 0.5 * G * d * d, z: s.z + s.vz * d, ang: I.a0 + I.w * t };
  };
  const bumps = I.seg.map((g) => g.t);
  makeClip('impact', I.D, false, (t) => {
    const p = at(t), s = { ...FOLDED_STATE(), ball: p.ang, root: [0, p.y - C[1], p.z] };
    // the shock runs through the loose lames: they rattle open a little and shut
    const jolt = bumps.reduce((a, b, i) => a + (t >= b && t > 0 ? [1, 0.55, 0.3][i] * Math.exp(-(t - b) * 9) * Math.abs(Math.sin((t - b) * 34)) : 0), 0);
    eachSide((n) => { for (const b of ['sh_f', 'sh_a', 'kneel']) s[n(b)] = FV(n(b)) * (1 - 0.1 * jolt); });
    return s;
  }, { breaks: bumps, fps: 60 });
}
// UNFOLD: not the fold backwards. The cap opens, the ram jacks the ball up and carries it while the legs come out and plant, it stands, then the flanks, shoulders and arms deploy, the head last
export const UNFOLD_T = { D: 3.0, rise: [1.05, 1.95] };
{
  const { D, rise: [r0, r1] } = UNFOLD_T, z = IMPACT.zEnd, HOP = 0.02;
  const S = { 'kneel*': [0.0, 0.2], 'toel*': [0.0, 0.2], keel_fp: [0.0, 0.14], keel_rp: [0.0, 0.14], 'keel_wp*': [0.0, 0.14], keel_f: [0.16, 0.62], keel_r: [0.16, 0.62], 'keel_w*': [0.14, 0.42], 'sh_f*': [1.05, 1.45], 'sh_a*': [1.05, 1.45], 'flank*': [1.75, 2.15], 'clav*': [1.25, 1.8], 'uarm*': [1.8, 2.5], 'farm*': [1.75, 2.45], 'hand*': [2.1, 2.5], neck: [2.3, 2.7] };
  const overs = (t) => 0.035 * Math.sin(Math.PI * stage(t, r1 - 0.25, D - 0.1));
  const lift = (t) => ramp(ROOT_FOLD, CROUCH.dy + HOP, stage(t, 0.3, 0.86)) - HOP * stage(t, 0.86, 1.02);     // the ram jacks the ball up so the legs have room to come out
  const legs = (t) => {
    if (t < 1.02) { const u1 = stage(t, 0.4, 0.78), u2 = stage(t, 0.72, 1.02), o = legBlend(legBlend(FOLD_LEG, LEG1, u1), LEG0, u2); o.foot = ramp(FOLD_L.foot, LEG0.foot, stage(t, 0.34, 0.98)); return legsOut(o); }
    const u = stage(t, r0, r1);
    return legsOut(legPlanted(CROUCH.dy * (1 - u) + overs(t) * u, TH_A0 + (CROUCH.thA - TH_A0) * (1 - u)));
  };
  const rootY = (t) => { if (t < r0) return lift(t); const u = stage(t, r0, r1); return CROUCH.dy * (1 - u) + overs(t) * u; };
  makeClip('unfold', D, false, (t) => {
    const s = {};
    for (const [k, sch] of Object.entries(S)) { const u = 1 - stage(t, sch[0], sch[1]); if (k.endsWith('*')) { const b = k.slice(0, -1); eachSide((n) => { s[n(b)] = FV(n(b)) * u; }); } else s[k] = FV(k) * u; }
    Object.assign(s, legs(t), ramSet(ramReach(rootY(t)) * (1 - stage(t, 1.02, 1.32))), { root: [0, rootY(t), z] });
    const h = stage(t, 2.55, 2.72) * (1 - stage(t, 2.78, 3)); s.head_yaw = 16 * h; s.head = -7 * h;
    return s;
  });
}
// IDLE: breathing on planted feet (IK), the sensor head looks round, arms sway
{
  const D = 4, w = TAU / D;
  makeClip('idle', D, true, (t) => {
    const b = 1 - Math.cos(w * t), s = Math.sin(w * t), o = { root: [0, -0.012 * b, 0], ball: 0.5 * s, torso: 0.25 * Math.sin(w * 2 * t), head_yaw: 9 * s, head: -2 * Math.sin(w * 2 * t) };
    eachSide((n, sd) => { const q = sd === 'L' ? 1 : -1; o[n('uarm')] = 0.7 * b; o[n('farm')] = -0.8 * b; o[n('hand')] = 1.5 * Math.sin(w * t) * q; o[n('clav')] = 0.004 * b; });
    return o;
  }, { ik: true });
}
// WALK: biped gait with real root travel. The sway carries the body over the planted foot: at mid-stance the zero-moment point sits on the sole (scifi_walker.verify.mjs)
export const GAIT = { D: 1.5, stride: 0.8, lift: 0.16, duty: 0.62, bob: 0.018, sway: 0.125, crouch: 0.05, phase: { L: 0.06, R: 0.56 } };
export const WALK_V = GAIT.stride / (GAIT.duty * GAIT.D);
const gaitFoot = (sd, t) => footOffset((((t / GAIT.D + GAIT.phase[sd]) % 1) + 1) % 1, { ...GAIT, dir: [0, 0, 1] });
const herm = (p0, p1, m0, m1, t, T) => { const u = Math.min(1, Math.max(0, t / T)), u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * T * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * T * m1; };
{
  const G_ = GAIT, D = G_.D, n = 12, ks = (f) => Array.from({ length: n + 1 }, (_, i) => { const t = (D * i) / n, u = (TAU * i) / n; return [r5(t), r5(f(u))]; });
  for (const [sd] of SIDES) O('cons', 'add_ik', { name: `leg.${sd}`, chain: ['hipy', 'hip', 'thigh', 'shin', 'tarsus', 'ankr', 'foot'].map((b) => `${b}.${sd}`), orient: 'bind' });
  const toe = (ph) => (u) => { const c = (((u / TAU + ph) % 1) + 1) % 1; return c > 0.62 && c < 0.98 ? -14 * Math.sin(((c - 0.62) / 0.36) * Math.PI) : 0; };
  const F = {
    waist: (u) => -6 * Math.cos(u), torso: (u) => -1.6 * Math.sin(u), ball: (u) => 3.5 + 0.8 * Math.cos(2 * u), head_yaw: (u) => 3 * Math.cos(u), head: (u) => -2.5 + 0.8 * Math.cos(2 * u),
    'uarm.L': (u) => 11 * Math.cos(u) + 2, 'uarm.R': (u) => -11 * Math.cos(u) + 2, 'farm.L': (u) => -8 + 5 * Math.cos(u), 'farm.R': (u) => -8 - 5 * Math.cos(u),
    'toe.L': toe(G_.phase.L), 'toe.R': toe(G_.phase.R),
  };
  O('clip', 'gait_clip', { name: 'walk', legs: ['leg.L', 'leg.R'], pattern: 'biped', duration: D, stride: G_.stride, lift: G_.lift, duty: G_.duty, bob: G_.bob, sway: G_.sway, crouch: G_.crouch, phases: [G_.phase.L, G_.phase.R], travel: true, keys: Object.fromEntries(Object.entries(F).map(([k, f]) => [k, ks(f)])) });
  // the two transitions take the body from standing still into the cycle and back: one real step each, root speed continuous at the join with walk
  const pose0 = Object.fromEntries(Object.entries(F).map(([k, f]) => [k, f(0)]));
  const base = (sd) => X(sd === 'L' ? 1 : -1, yz(XF, LEG.T));
  const zL = gaitFoot('L', 0)[2], zR = gaitFoot('R', 0)[2], Zs = -zR, vx = (G_.sway * TAU) / D, shift = 0.1, T = 1.05;
  const swing = (t, t0, t1, z0, z1, h) => { const q = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), e = q * q * (3 - 2 * q); return [z0 + (z1 - z0) * e, h * Math.sin(Math.PI * q)]; };
  const at = (bL, bR, zy) => ({ 'leg_target.L': add(base('L'), [0, bL[1], bL[0]]), 'leg_target.R': add(base('R'), [0, bR[1], bR[0]]), ...zy });
  makeClip('walk_start', T, false, (t) => {
    const tm = 0.42 * T, x = t < tm ? herm(0, -shift, 0, 0, t, tm) : herm(-shift, 0, 0, vx, t - tm, T - tm), u = stage(t, 0.08, T), y = -G_.crouch * stage(t, 0, 0.45 * T);
    return { ...Object.fromEntries(Object.entries(pose0).map(([k, v]) => [k, v * u])), root: [x, y, herm(0, Zs, 0, WALK_V, t, T)], '@at': at(swing(t, 0.3, 0.92, 0, Zs + zL, G_.lift), [0, 0]) };
  }, { ik: true });
  makeClip('walk_stop', T, false, (t) => {
    const tm = 0.46 * T, x = t < tm ? herm(0, shift, vx, 0, t, tm) : herm(shift, 0, 0, 0, t - tm, T - tm), u = 1 - stage(t, 0, 0.9 * T), y = -G_.crouch * (1 - stage(t, 0.45 * T, T));
    return { ...Object.fromEntries(Object.entries(pose0).map(([k, v]) => [k, v * u])), root: [x, y, herm(0, Zs, WALK_V, 0, t, T)], '@at': at([zL, 0], swing(t, 0.12, 0.74, zR, Zs, G_.lift)) };
  }, { ik: true });
}

// ---------- kissing mode (Gearfall): a mouth hatch in the chest under the visor, and cartoon lips that pop out of it ----------
// The hatch is a thin curved armour lid on the chest pad (it barely shows at rest), between the cyan seam and the top of the chest, hinged along its lower
// edge: it drops open like a jaw over a dark well. The lips bud is stowed folded (scifi/kiss_lips.mjs) inside the chest
// block, on `torso`, so it never shows, standing, folded or rolling. pucker pushes it out through the hatch and spreads it
// into ~0.67 m wide lips just under the visor: a face. They float (cartoon).
// (this generator has no kit doc, so a small adapter feeds the kit's ops into its own op lists)
const KW = {
  materials: (list) => { for (const [n, base, f] of list) O('mat', 'add_material', { name: `wk_${n}`, base, ...f }); },
  bone, hinge, hull,
  allow: (a, b, why) => O('solid', 'allow_overlap', { a, b, why }),
  O: (op, o) => O({ add_pose: 'pose', add_clip: 'clip' }[op], op, o),
};
export const MOUTH = { lat0: 9.5, lat1: 17.5, lon: 14, open: 130 };
bone('mouth_hatch', 'torso', onSphere(MOUTH.lat0, 0, R + 0.0088), add(onSphere(MOUTH.lat0, 0, R + 0.0088), [0.15, 0, 0])); hinge('mouth_hatch', 'x', 0, MOUTH.open);
plate('mouth_hatch_lid', 'mouth_hatch', MOUTH.lat0, MOUTH.lat1, -MOUTH.lon, MOUTH.lon, 'armour', { r: R + 0.0088, t: 0.016 }); PLATES.pop();
tile('mouth_well', 'torso', [[MOUTH.lat0 + 0.6, -MOUTH.lon + 1], [MOUTH.lat0 + 0.6, MOUTH.lon - 1], [MOUTH.lat1 - 0.6, MOUTH.lon - 1], [MOUTH.lat1 - 0.6, -MOUTH.lon + 1]], 'dark', 0.0075);
for (const b of ['chest', 'chest_pad', 'mouth_well']) O('solid', 'allow_overlap', { a: 'mouth_hatch_lid', b, why: 'the mouth hatch lid lies on the chest pad over its well' });
const LIPS = [0, 2.26, 0.6], LIPS_S = 0.68;
kissLips(KW, { parent: 'torso', at: LIPS, s: LIPS_S });
// a dark bay round the stowed bud where it stands out of the chest block (no line of sight through the shell seams)
O('solid', 'add_solid', { name: 'mouth_bay', kind: 'box', center: r5([0, 2.425, 0.61]), size: [0.32, 0.39, 0.17], bone: 'torso', ...M('dark') });
O('solid', 'allow_overlap', { a: 'mouth_bay', b: 'chest_block', why: 'the lips bay is set into the chest block' });
for (const b of ['chest_block', 'chest', 'chest_pad', 'chest_seam', 'chest_bolts*', 'mouth_*', 'lamp_c*', 'core', 'head_pocket*']) KW.allow('lips_*', b, 'the lips stow in the chest block and push out through the mouth hatch');
kissClips(KW, { door: { bone: 'mouth_hatch', open: MOUTH.open }, UP: 0, rise: [0, 0.3, 0.62], out: [0, 0.44, 0.6], ik: true, extra: {
  // swoon: rocks on its planted feet and sags, the head lolls and turns dizzy, the arms flop and the claws twitch
  // (the head stays inside +-12 deg of yaw: past about 15 it reaches the neck guard and collar ribs)
  swoon: { keys: {
    torso: [[0, 0], [0.3, 6], [0.6, -5], [0.9, 3], [1.2, -1.5], [1.5, 0]],
    ball: [[0, 0], [0.35, 4], [0.75, -2], [1.1, 1.5], [1.5, 0]],
    head: [[0, 0], [0.3, 7], [0.6, 2], [0.9, 6], [1.2, 2], [1.5, 0]],
    head_yaw: [[0, 0], [0.3, 12], [0.65, -11], [1.0, 7], [1.5, 0]],
    'uarm.L': [[0, 0], [0.25, -25], [0.5, -5], [0.75, -18], [1.0, -3], [1.25, -8], [1.5, 0]],
    'uarm.R': [[0, 0], [0.35, -22], [0.6, -4], [0.85, -16], [1.1, -2], [1.5, 0]],
    'farm.L': [[0, 0], [0.3, -15], [0.6, 12], [0.9, -8], [1.5, 0]], 'farm.R': [[0, 0], [0.4, -14], [0.7, 10], [1.0, -6], [1.5, 0]],
    'claw.L': [[0, 0], [0.2, 5], [0.4, -5], [0.6, 5], [0.8, -5], [1.0, 3], [1.5, 0]], 'claw.R': [[0, 0], [0.3, -5], [0.5, 5], [0.7, -5], [0.9, 5], [1.1, -3], [1.5, 0]] },
    root: [[0, [0, 0, 0]], [0.3, [0, -0.06, 0]], [0.7, [0, -0.03, 0]], [1.1, [0, -0.04, 0]], [1.5, [0, 0, 0]]] },
  // victory: pumps both arms up and snaps the claws, wiggles the head and body, bounces on its knees
  victory: { keys: {
    'uarm.L': [[0, 0], [0.35, -70], [0.6, -45], [0.85, -72], [1.1, -45], [1.35, -72], [1.7, -30], [2, 0]],
    'uarm.R': [[0, 0], [0.35, -70], [0.6, -45], [0.85, -72], [1.1, -45], [1.35, -72], [1.7, -30], [2, 0]],
    'farm.L': [[0, 0], [0.35, 40], [0.6, 10], [0.85, 45], [1.1, 10], [1.35, 45], [1.7, 15], [2, 0]],
    'farm.R': [[0, 0], [0.35, 40], [0.6, 10], [0.85, 45], [1.1, 10], [1.35, 45], [1.7, 15], [2, 0]],
    'claw.L': [[0, 0], [0.4, 5], [0.5, -5], [0.6, 5], [0.9, -5], [1.0, 5], [1.4, -5], [1.5, 5], [2, 0]],
    'claw.R': [[0, 0], [0.4, -5], [0.5, 5], [0.6, -5], [0.9, 5], [1.0, -5], [1.4, 5], [1.5, -5], [2, 0]],
    head_yaw: [[0, 0], [0.4, 0], [0.6, 12], [0.85, -12], [1.1, 12], [1.35, -12], [1.6, 0], [2, 0]],
    head: [[0, 0], [0.6, -10], [0.85, 0], [1.1, -10], [1.35, 0], [2, 0]],
    torso: [[0, 0], [0.4, 0], [0.6, -6], [0.85, 6], [1.1, -6], [1.35, 6], [1.6, 0], [2, 0]] },
    root: [[0, [0, 0, 0]], [0.45, [0, -0.08, 0]], [0.6, [0, 0, 0]], [0.95, [0, -0.08, 0]], [1.1, [0, 0, 0]], [1.45, [0, -0.08, 0]], [1.6, [0, 0, 0]], [2, [0, 0, 0]]] },
} });

// ---------- write ----------
const ops = [...L.mat, ...L.bone, ...L.joint, ...L.cons, ...L.pose, ...L.solid, ...L.clip];
// parts built to sit inside one another: every pair must have a reason. Keys are globs on part names ('*' matches within the name)
export const NESTED = [];
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scifi_walker.gen.mjs')) {
  fs.writeFileSync(new URL('../models/scifi_walker.rig.json', import.meta.url), JSON.stringify({ format: 'rig-forge/1', name: 'scifi_walker', ops }));
  console.log(`ops ${ops.length}, bones ${L.bone.length}, plates ${PLATES.length}, clips ${L.clip.length}`);
  console.log('launch', JSON.stringify(r5({ D: K.D, Tf: K.Tf, v: K.v, t1: K.t1, ext: K.ext0 + K.S, impactD: IMPACT.D, zEnd: IMPACT.zEnd, roll: IMPACT.dzRoll })));
}
