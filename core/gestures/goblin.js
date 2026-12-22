// gesture family: goblin - weird, funny little creature behaviours with lots of personality: twitchy, sneaky, gleeful.
// (Kind format and ctx helpers: core/gestures/index.js. Write beats; let rig-forge solve them.)
//
// Most kinds here move the trunk with ordinary beats AND pose arms and legs with a small two-bone solver of this
// family's own (`compose` below): the trunk beats are compiled first into a scratch clip, the solver reads where the
// shoulders and hips really are at every frame, works out the upper/lower/end rotations that put a wrist or an ankle
// on its goal (hands meeting to rub, a hand behind an ear, feet planted while the hips drop), and writes them as
// dense linear rotate beats relative to the base clip. So the humanoid template needs no IK chains, `into:'walk'`
// still works, and the GLB gets plain keys.
//
// Timing: every kind is written in its OWN seconds (its default duration) and scaled to the real clip with
// T(x) = x * D / own, so speed, duration and into all keep the choreography in order. With into a looping clip
// (walk, idle) and no duration, a kind gets the whole number of that clip's loops nearest its own length, so it is
// not squeezed into one short walk cycle. `amount` scales motion; posture (crouch, hunch, lean) is capped near 1.2
// so a big amount never folds the legs.
import { add, sub, norm, len, dot, cross, lerp, clamp, quatMul, quatInv, quatRotate, quatAxisAngle, slerp, DEG, r4 } from '../math.js';

const I = [0, 0, 0, 1];
const sm = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
// 0 before a, ramps to 1 over [a, b], holds, ramps back to 0 over [c, d]
const env = (t, a, b, c, d) => (t <= a || t >= d ? 0 : t < b ? sm((t - a) / (b - a)) : t > c ? 1 - sm((t - c) / (d - c)) : 1);
const v3add = (...vs) => vs.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], [0, 0, 0]);
const sc3 = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
const TAU = Math.PI * 2;
const POSTURE_MAX = 1.2; // amount above this scales motion only, never posture

// quaternion -> XYZ euler degrees (the inverse of math.quatFromEuler, three.js 'XYZ' order)
function euler(q) {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(clamp(m13, -1, 1));
  let ex, ez;
  if (Math.abs(m13) < 0.9999999) { ex = Math.atan2(-m23, m33); ez = Math.atan2(-m12, m11); } else { ex = Math.atan2(m32, m22); ez = 0; }
  return [ex / DEG, ey / DEG, ez / DEG];
}
function matQuat(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m, tr = a + e + i;
  let x, y, z, w, s;
  if (tr > 0) { s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s; x = (h - f) * s; y = (c - g) * s; z = (d - b) * s; }
  else if (a > e && a > i) { s = 2 * Math.sqrt(1 + a - e - i); w = (h - f) / s; x = 0.25 * s; y = (b + d) / s; z = (c + g) / s; }
  else if (e > i) { s = 2 * Math.sqrt(1 + e - a - i); w = (c - g) / s; x = (b + d) / s; y = 0.25 * s; z = (f + h) / s; }
  else { s = 2 * Math.sqrt(1 + i - a - e); w = (d - b) / s; x = (c + g) / s; y = (f + h) / s; z = 0.25 * s; }
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}
// orthonormal frame [X, Y, Z] from a direction and a plane normal hint
function frame(x, n) {
  const X = norm(x);
  let Z = sub(n, sc3(X, dot(n, X)));
  if (len(Z) < 1e-6) Z = Math.abs(X[1]) < 0.9 ? cross(X, [0, 1, 0]) : cross(X, [1, 0, 0]);
  Z = norm(Z);
  return [X, cross(Z, X), Z];
}
// the rotation that carries frame F0 onto frame F1 (R = sum_k F1_k F0_k^T)
function frameRot(F0, F1) {
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += F1[k][i] * F0[k][j];
  return matQuat(m);
}
// a rotation (world axes) that turns direction a toward direction b by deg degrees (deg null = all the way)
function turn(a, b, deg = null) {
  const ax = cross(norm(a), norm(b)), s = len(ax);
  if (s < 1e-8) return I;
  const full = Math.atan2(s, dot(norm(a), norm(b)));
  return quatAxisAngle(ax, deg == null ? full : deg * DEG);
}
const turnE = (a, b, deg) => euler(turn(a, b, deg));
// turn direction a toward b, at most maxDeg (a wrist bends so far and no further, and never flips across)
// (a target almost straight back along the bone gets less and less turn, so the axis can't flip as it passes behind)
const bendTo = (a, b, maxDeg) => { const ang = Math.atan2(len(cross(norm(a), norm(b))), dot(norm(a), norm(b))) / DEG; return turn(a, b, Math.min(ang, maxDeg) * clamp((178 - ang) / 40, 0, 1)); };
// a direction part way (u) from a to b along the great circle (no collapse through zero when they nearly oppose)
function dirLerp(a, b, u) {
  a = norm(a); b = norm(b);
  let ax = cross(a, b);
  const ang = Math.atan2(len(ax), dot(a, b));
  if (len(ax) < 1e-6) { if (ang < 1e-3) return a; ax = Math.abs(a[1]) < 0.9 ? cross(a, [0, 1, 0]) : cross(a, [1, 0, 0]); }
  return quatRotate(quatAxisAngle(norm(ax), ang * u), a);
}
// the turn of q about the vertical only (a foot's heading, flat on the floor)
function yawOnly(q) {
  const f = quatRotate(q, [0, 0, 1]);
  return Math.hypot(f[0], f[2]) < 1e-6 ? I : quatAxisAngle([0, 1, 0], Math.atan2(f[0], f[2]));
}
// q pitched about its own X axis (toes down for deg > 0)
const pitchAbout = (q, deg) => quatMul(q, quatAxisAngle([1, 0, 0], deg * DEG));
const pitchQ = (deg) => quatAxisAngle([1, 0, 0], deg * DEG);

// ---------------------------------------------------------------- errors and finding the goblin's parts
const fail = (ctx, msg) => { throw new Error(`gesture ${ctx.kind}: ${msg}`); };
const rigHas = (ctx) => { const ns = ctx.bones().filter((n) => !ctx.bone(n).fx); return `${ns.slice(0, 30).join(', ')}${ns.length > 30 ? '...' : ''}`; };
function needHead(ctx) {
  const h = ctx.find('head', 'neck', '*skull*');
  if (h) return h;
  fail(ctx, `needs a head bone (looked for head, *head*, skull, neck); this rig has ${rigHas(ctx)}. Name the head bone "head", or add one: {op:"add_bone", name:"head", parent:"<the neck or chest bone>", head:[x,y,z], tail:[x,y+0.2,z]}.`);
}
// the trunk by role, with fallbacks for rigs whose bones are named otherwise:
// {head, neck, chest, spine, hips}; chest = the bone the hands work in front of (else the bone the neck/head hangs
// from), hips = the pelvis (else the root of the trunk). upright: goblin body kinds need a standing biped.
function body(ctx, { upright = true } = {}) {
  const head = needHead(ctx);
  const n0 = ctx.find('neck'), neck = n0 && n0 !== head ? n0 : null;
  const par = (b) => (b ? ctx.bone(b).parent : null);
  const ok = (b) => (b && b !== head && b !== neck && !ctx.bone(b).fx && !ctx.bone(b).control ? b : null);
  let chest = ok(ctx.find('chest', '*spine2', '*spine_2', 'upperChest', 'torso', 'trunk', 'body', 'spine', '*spine*'));
  if (!chest) chest = ok(par(neck || head));
  let hips = ok(ctx.find('hips', 'pelvis', '*hips*', '*pelvis*', 'root'));
  if (!hips && chest) { let b = chest; while (par(b)) b = par(b); hips = ok(b); }
  const spine = ok(ctx.find('spine', 'spine_1', '*spine1', '*spine*')) || chest;
  const B = { head, neck, chest, spine, hips };
  if (upright && hips) {
    const v = sub(ctx.head(head), ctx.head(hips)), l = len(v);
    if (l > 1e-4 && v[1] / l < 0.7) {
      const deg = Math.round(Math.acos(clamp(v[1] / l, -1, 1)) / DEG);
      fail(ctx, `goblin body kinds are for upright two-legged rigs, and this rig's trunk (${hips} -> ${head}) leans ${deg} deg from vertical (a four-legged or horizontal body). ear_flick works on any rig with ears; for a four-legged rig use a head gesture such as {op:"gesture", kind:"nod"}, or a family made for animals.`);
    }
  }
  return B;
}
// a trunk that stands up (a biped) rather than runs level (a four-legged animal, a bird): head kinds that only turn
// the head (sniff, head_tilt) work on both, since head turns are about world axes; the posture (hunch) needs upright
const isUpright = (ctx, B) => { if (!B.hips) return true; const v = sub(ctx.head(B.head), ctx.head(B.hips)), l = len(v); return !(l > 1e-4 && v[1] / l < 0.7); };
const needChest = (ctx, B, why = 'the hands work in front of') => B.chest || fail(ctx, `needs a trunk bone ${why} (looked for chest, spine, torso, body, and the bone the head hangs from); this rig has ${rigHas(ctx)}. Name the chest bone "chest".`);
const needHips = (ctx, B, why = '') => B.hips || fail(ctx, `needs a hips (pelvis) bone${why} (looked for hips, pelvis, root, and the root of the trunk); this rig has ${rigHas(ctx)}. Name the pelvis bone "hips".`);

// bone names for a two-bone limb on side S, in the naming styles seen in the wild
function limbNames(kind, S) {
  const s = S.toLowerCase(), Side = S === 'L' ? 'Left' : 'Right';
  return kind === 'arm'
    ? [[`upperArm.${S}`, `*upperarm*.${S}`, `*upper_arm*.${S}`, `*arm_upper*.${S}`, `arm.${S}`, `*upperarm_${s}`, `*${Side}Arm`, `*${Side}UpperArm`, `*arm.${S}`],
      [`lowerArm.${S}`, `forearm.${S}`, `*lowerarm*.${S}`, `*forearm*.${S}`, `*lower_arm*.${S}`, `*arm_lower*.${S}`, `*lowerarm_${s}`, `*forearm_${s}`, `*${Side}ForeArm`, `*${Side}LowerArm`],
      [`hand.${S}`, `*hand*.${S}`, `*hand_${s}`, `*${Side}Hand`, `*wrist*.${S}`]]
    : [[`upperLeg.${S}`, `thigh.${S}`, `*upperleg*.${S}`, `*thigh*.${S}`, `*upper_leg*.${S}`, `*leg_upper*.${S}`, `*thigh_${s}`, `*upperleg_${s}`, `*${Side}UpLeg`, `*${Side}UpperLeg`, `*${Side}Thigh`],
      [`lowerLeg.${S}`, `shin.${S}`, `calf.${S}`, `*lowerleg*.${S}`, `*shin*.${S}`, `*calf*.${S}`, `*lower_leg*.${S}`, `*leg_lower*.${S}`, `*calf_${s}`, `*shin_${s}`, `*lowerleg_${s}`, `*${Side}Leg`, `*${Side}LowerLeg`, `*${Side}Shin`, `*${Side}Calf`],
      [`foot.${S}`, `*foot*.${S}`, `*foot_${s}`, `*${Side}Foot`, `*ankle*.${S}`]];
}
// first upper -> lower -> end chain (each the parent of the next) among the candidate names
function chainFind(ctx, [ups, los, ends]) {
  const all = (cands) => { const out = []; for (const c of cands) { if (ctx.has(c)) out.push(c); else if (/[*?]/.test(c)) out.push(...ctx.findAll(c)); } return [...new Set(out)].filter((b) => !ctx.bone(b).fx && !ctx.bone(b).control); };
  const L = all(los), E = all(ends);
  for (const up of all(ups)) for (const lo of L) if (ctx.bone(lo).parent === up) for (const end of E) if (ctx.bone(end).parent === lo) return [up, lo, end];
  return null;
}
// a two-bone limb (upper -> lower -> end): {up, lo, end, L1, L2, d1, d2, side, pole0, kz, r0}, or null
function limb(ctx, kind, side) {
  const S = side === 'L' ? 'L' : 'R', ch = chainFind(ctx, limbNames(kind, S));
  if (!ch) return null;
  const [up, lo, end] = ch, A = ctx.head(up), B = ctx.head(lo), C = ctx.head(end);
  const toe = ctx.children(end).find((c) => /toe|ball/i.test(c) && !ctx.bone(c).fx) || null;
  const L1 = len(sub(B, A)), L2 = len(sub(C, B)), u = norm(sub(C, A)), bend = sub(sub(B, A), sc3(u, dot(sub(B, A), u)));
  // a leg's bend plane from the bind pose (forward knees, or a backward-kneed rig), else knee forward
  const bent = kind === 'leg' && len(bend) > 0.02 * L1;
  return { kind, side: S, sx: S === 'L' ? 1 : -1, up, lo, end, toe, L1, L2, d1: norm(sub(B, A)), d2: norm(sub(C, B)),
    endDir: ctx.dir(end), endLen: ctx.length(end), r0: len(sub(C, A)),
    pole0: kind === 'arm' ? [0, -0.3, -1] : bent ? norm(bend) : [0, 0, 1], kz: bent && bend[2] < 0 ? -1 : 1 };
}
function needLimb(ctx, kind, side, what) {
  const L = limb(ctx, kind, side);
  if (L) return L;
  const want = kind === 'arm' ? `upperArm.${side} -> lowerArm.${side} -> hand.${side}` : `upperLeg.${side} -> lowerLeg.${side} -> foot.${side}`;
  const alt = kind === 'arm' ? `upperarm_${side.toLowerCase()}/lowerarm_${side.toLowerCase()}/hand_${side.toLowerCase()} or Mixamo ${side === 'L' ? 'Left' : 'Right'}Arm/ForeArm/Hand` : `thigh_${side.toLowerCase()}/calf_${side.toLowerCase()}/foot_${side.toLowerCase()} or Mixamo ${side === 'L' ? 'Left' : 'Right'}UpLeg/Leg/Foot`;
  fail(ctx, `needs ${what || `a ${kind}`}: a two-bone chain ${want}, each bone the parent of the next (${alt} are recognised too); this rig has ${rigHas(ctx)}. Rename the chain, or build from the humanoid template.`);
}
// both legs if the rig has them (feet stay planted while the trunk moves), else []
const legs = (ctx) => ['L', 'R'].map((s) => limb(ctx, 'leg', s)).filter(Boolean);
const arms = (ctx) => ['L', 'R'].map((s) => limb(ctx, 'arm', s)).filter(Boolean);
const ears = (ctx) => ['L', 'R'].map((s) => ctx.find(`ear.${s}`, `ear_1.${s}`, `*ear*.${s}`)).filter((e) => e && !/year|gear|rear/i.test(e));
// the first child chain of a bone (an ear tip, a floppy nose tip) for follow-through
const kids = (ctx, b) => { const out = []; let c = b; for (;;) { const k = ctx.children(c).filter((x) => !ctx.bone(x).fx && !ctx.bone(x).control); if (!k.length) break; c = k[0]; out.push(c); } return out; };

// ---------------------------------------------------------------- timing
// with into a looping clip and no duration: the whole number of its loops nearest the kind's own length.
// Returns k = clip seconds per own second (T(x) = x * k).
function fit(ctx, p, own) {
  if (p.into && p.duration == null && !ctx.window) { // (start / stop: it fits the window it was given)
    const base = ctx.clip(ctx.baseClip), bd = ctx.D;
    if (base && base.loop !== false) {
      const n = Math.max(1, Math.round(own / p.speed / bd));
      if (n > 1) { ctx.D = n * bd; ctx.note(`${ctx.kind}: the clip is ${n} loops of '${ctx.baseClip}' (${r4(ctx.D)} s), so the gesture keeps its own pace; pass duration to choose`); }
    }
  }
  return ctx.D / own;
}
// whole cycles of about hz in span seconds (seamless wiggles)
const fitHz = (hz, span) => Math.max(1, Math.round(hz * span)) / span;
const phaseDeg = (tPeak, hz) => (90 - 360 * hz * tPeak) % 360; // wiggle phase so sin peaks at tPeak

// the goblin crouch: a hunched spine, shoulders up round the ears, the head pushed forward and looking up, hips low
// (feet stay where they are through compose's leg solve). a = how much (capped: posture, not motion).
function hunch(ctx, a, B) {
  const s = ctx.size, out = {};
  a = Math.min(a, POSTURE_MAX * 1.3);
  const put = (b, rot, move) => { if (b) out[b] = { rotate: rot, ...(move ? { move } : {}) }; };
  const { hips, spine, chest, neck, head } = B;
  put(hips, [10 * a, 0, 0], [0, -0.05 * s * a, -0.012 * s * a]);
  if (spine !== hips) put(spine, [12 * a, 0, 0]);
  if (chest !== spine) put(chest, [15 * a, 0, 0]);
  if (neck) put(neck, [10 * a, 0, 0]);
  put(head, [-40 * a, 0, 0]);
  for (const S of ['L', 'R']) { const sh = ctx.find(`shoulder.${S}`, `*clavicle*.${S}`, `*${S === 'L' ? 'Left' : 'Right'}Shoulder`); if (sh) put(sh, [0, S === 'L' ? -6 * a : 6 * a, S === 'L' ? 10 * a : -10 * a]); }
  return out;
}
const shoulder = (ctx, S) => ctx.find(`shoulder.${S}`, `*clavicle*.${S}`, `*${S === 'L' ? 'Left' : 'Right'}Shoulder`);
// add euler offsets (small angles: a fine approximation for gesture layering)
const plus = (a, b) => [(a?.[0] || 0) + (b?.[0] || 0), (a?.[1] || 0) + (b?.[1] || 0), (a?.[2] || 0) + (b?.[2] || 0)];
// beats that put the posture P (+ per-bone extras X) on over [t0, t1]
function pose(P, X, at, ease = 'smooth') {
  const out = [];
  for (const b of new Set([...Object.keys(P), ...Object.keys(X || {})])) {
    const p = P[b] || {}, x = (X || {})[b] || {};
    const beat = { bone: b, at, ease, rotate: plus(p.rotate, x.rotate) };
    if (p.move || x.move) beat.move = plus(p.move, x.move);
    out.push(beat);
  }
  return out;
}
const backAll = (bones, at, ease = 'smooth') => [...new Set(bones)].map((b) => ({ bone: b, back: true, at, ease }));
// every bone a list of beats touches (for the back beats at the end)
const touched = (beats) => [...new Set(beats.filter((b) => b.bone && !b.wiggle).map((b) => b.bone))];
// a looping clip holds its posture from frame 0; a one-shot eases it on and off
const inOut = (ctx, tin = 0.4, tout = 0.45) => (ctx.loop ? { a: 0, b: 0, c: ctx.D, d: ctx.D + 1 } : { a: 0, b: tin, c: ctx.D - tout, d: ctx.D - 0.02 });
const W1 = (ctx, t, e) => (ctx.loop ? 1 : env(t, e.a, e.b, e.c, e.d));

// ---------------------------------------------------------------- the limb solver
// two-bone: root S, lengths L1 L2, goal T, pole direction -> elbow E, reached end W, bend-plane direction v
function twoBone(S, L1, L2, T, pole) {
  const d = sub(T, S), r0 = len(d), u = r0 > 1e-9 ? sc3(d, 1 / r0) : [0, -1, 0];
  const r = clamp(r0, Math.abs(L1 - L2) + 1e-4, (L1 + L2) * 0.9995);
  const a = (L1 * L1 - L2 * L2 + r * r) / (2 * r), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  let v = sub(pole, sc3(u, dot(pole, u)));
  if (len(v) < 1e-6) v = Math.abs(u[1]) < 0.9 ? cross(u, [0, 1, 0]) : cross(u, [1, 0, 0]);
  v = norm(v);
  return { E: add(S, add(sc3(u, a), sc3(v, h))), W: add(S, sc3(u, r)), v, short: r0 - r };
}
// world rotations of a limb so its end joint is at T (pole: which way the elbow / knee points)
function solveLimb(L, S, T, pole) {
  const { E, W, v, short } = twoBone(S, L.L1, L.L2, T, pole);
  const e1 = norm(sub(E, S)), e2 = norm(sub(W, E));
  const N0 = cross(L.d1, L.pole0), N1 = cross(e1, v);
  return { q1: frameRot(frame(L.d1, N0), frame(e1, N1)), q2: frameRot(frame(L.d2, N0), frame(e2, N1)), E, W, short };
}
// keep a goal inside the limb's comfortable reach so the solve never folds flat or snaps straight
function reachClamp(L, S, T, max = null) {
  const d = sub(T, S), r = len(d), R = L.L1 + L.L2;
  const lo = L.kind === 'leg' ? 0.35 * R : Math.abs(L.L1 - L.L2) + 0.05 * R, hi = max != null ? max * R : L.kind === 'leg' ? Math.max(0.97 * R, L.r0 * 1.0005) : 0.96 * R;
  if (r < 1e-9 || (r >= lo && r <= hi)) return T;
  return add(S, sc3(d, clamp(r, lo, hi) / r));
}
// compile beats at a given bake rate (the default rate through ctx.beats)
function compile(ctx, beats, { fps = null, loop, name } = {}) {
  const def = ctx.state.settings?.fps ?? 30;
  if (!fps || fps <= def) return ctx.beats(beats, { ...(loop != null ? { loop } : {}), ...(name ? { name } : {}) });
  const D = ctx.D, cl = (t) => (t < 0 && t > -0.05 ? 0 : t > D && t < D + 0.05 ? D : t);
  beats = beats.map((b) => (b.at == null ? b : { ...b, at: Array.isArray(b.at) ? b.at.map(cl) : cl(b.at) }));
  return ctx.op('beat_clip', { name: name ?? ctx.clipName, duration: D, beats, loop: loop ?? ctx.loop, fps, ...(ctx.baseClip ? { base: ctx.baseClip } : {}) });
}
// make the trunk beats, then solve the limbs against the solved trunk, then compile everything.
// limbs: [{L (from limb()), goal(t, W, B, Wat) -> null | {p: world point for the end joint, w?: 0..1 blend from the
//          base, pole?: dir, endDir?: world direction to point the end bone (turned from where the lower bone leaves it),
//          endRot?: world quat for the end bone, endLocal?: local quat, toe?: world quat for the toe,
//          maxReach?: the most of the limb's length the goal may be from its root (legs in the air: knees never lock)}}]
//   W = the solved trunk pose at t (base + trunk beats), B = the base pose alone (the base clip, or the bind pose).
// opts.fps: solve and bake rate (fast limbs: rubbing hands, scurrying feet, twitch jerks). Returns the beat report.
function compose(ctx, bodyBeats, limbs, opts = {}) {
  const D = ctx.D, tmp = ctx.uniq('__goblin_pass'), def = ctx.state.settings?.fps ?? 30;
  const fps = opts.fps && opts.fps > def * 1.15 ? Math.min(120, Math.ceil(opts.fps / 30) * 30) : def;
  const anyBone = ctx.find('hips') || ctx.bones()[0];
  compile(ctx, bodyBeats.length ? bodyBeats : [{ bone: anyBone, rotate: [0, 0, 0], at: 0 }], { name: tmp, loop: false, fps });
  const passClip = ctx.clip(tmp), baseClip = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
  const n = Math.max(2, Math.round(D * fps) + 1), loop = opts.loop ?? ctx.loop;
  const keys = new Map(), last = new Map(); // bone -> [[t, euler]]; bone -> the previous frame's delta (sign tracking)
  const lastV = new Map(), lastPhi = new Map(), lastA = new Map(); // limb -> previous bend direction / blend angle / base bend
  const push0 = (b, t, q) => { if (!keys.has(b)) keys.set(b, []); keys.get(b).push([t, euler(q)]); };
  // a part of a rotation from rest (k of the way), continuous in time: the sign of q follows the previous frame, so a
  // limb swinging through 180 deg from its base (arms up over the head) blends smoothly instead of flipping
  const part = (b, q, k) => {
    const pq = last.get(b);
    if (pq && pq[0] * q[0] + pq[1] * q[1] + pq[2] * q[2] + pq[3] * q[3] < 0) q = q.map((x) => -x);
    last.set(b, q);
    if (k >= 1) return q;
    const vl = Math.hypot(q[0], q[1], q[2]);
    if (vl < 1e-9) return I;
    const th = 2 * Math.atan2(vl, q[3]) * k, sn = Math.sin(th / 2) / vl;
    return [q[0] * sn, q[1] * sn, q[2] * sn, Math.cos(th / 2)];
  };
  const parentQ = (W, b) => { const p = ctx.bone(b).parent; return p ? W.get(p).q : I; };
  // the solved trunk at any time (cached; wraps for loops, clamps for one-shots): goals that lag behind the body
  const cache = new Map(), bind = ctx.world(null, 0);
  const Wat = (t) => {
    const u = loop ? ((t % D) + D) % D : clamp(t, 0, D), key = Math.round(u * 1e4);
    if (!cache.has(key)) cache.set(key, ctx.world(passClip, u));
    return cache.get(key);
  };
  // a loop pre-rolls its last few frames first, so the bend-plane memory at frame 0 matches the end of the loop
  const pre = loop ? Math.min(n - 1, Math.round(fps * 0.5)) : 0;
  for (let f = -pre; f < n; f++) {
    const t = f < 0 ? ((f + n - 1) / (n - 1)) * D : (f / (n - 1)) * D, W = Wat(t), B = baseClip ? ctx.world(baseClip, t) : bind;
    const push = f < 0 ? () => {} : push0;
    for (const lm of limbs) {
      const L = lm.L, g = lm.goal(t, W, B, Wat);
      // base locals of the chain (what the beats are relative to)
      const bUp = quatMul(quatInv(parentQ(W, L.up)), W.get(L.up).q), bLo = quatMul(quatInv(W.get(L.up).q), W.get(L.lo).q), bEnd = quatMul(quatInv(W.get(L.lo).q), W.get(L.end).q);
      const bToe = L.toe ? quatMul(quatInv(W.get(L.end).q), W.get(L.toe).q) : null;
      if (!g || !(g.w ?? 1)) { for (const b of [L.up, L.lo, L.end, L.toe]) if (b) { push(b, t, I); last.set(b, I); } lastV.delete(L.up); lastPhi.delete(L.up); lastA.delete(L.up); continue; }
      const w = g.w ?? 1, S = W.get(L.up).p;
      const baseEndP = W.get(L.end).p, T = reachClamp(L, S, w < 1 ? lerp(baseEndP, g.p, w) : g.p, g.maxReach);
      let pole = g.pole || (L.kind === 'arm' ? [L.sx * 0.7, -0.5, -0.6] : [L.sx * 0.12, 0, 1]);
      if (L.kind === 'leg' && L.kz < 0) pole = [pole[0], pole[1], -pole[2]]; // a backward knee bends the other way
      if (L.kind === 'arm') pole = quatRotate(parentQ(W, L.up), pole); // elbows point relative to the body, not the room
      // the bend plane turns about the shoulder->wrist line from where the base pose has it to the kind's pole as w
      // rises (so easing in or out never spins the elbow round), and holds its last side when the pole is edge-on
      const u = norm(sub(T, S)), perp = (v) => sub(v, sc3(u, dot(v, u)));
      let b = perp(pole);
      const pv = lastV.get(L.up);
      if (pv) b = add(b, sc3(perp(pv), 0.25 + 1.5 * Math.max(0, 0.6 - len(b)))); // more memory as the pole goes edge-on
      if (len(b) > 1e-6) { b = norm(b); lastV.set(L.up, b); }
      let out = b;
      if (w < 1) {
        let a0 = perp(quatRotate(W.get(L.up).q, L.pole0));
        const pa = lastA.get(L.up);
        if (pa) a0 = add(a0, sc3(perp(pa), 0.3));
        if (len(a0) > 1e-6 && len(b) > 1e-6) {
          const a = norm(a0);
          lastA.set(L.up, a);
          let phi = Math.atan2(dot(cross(a, b), u), dot(a, b));
          const pp = lastPhi.get(L.up);
          if (pp != null) { while (phi - pp > Math.PI) phi -= TAU; while (pp - phi > Math.PI) phi += TAU; if (Math.abs(phi - pp) > 1.6) phi = pp; }
          lastPhi.set(L.up, phi);
          out = quatRotate(quatAxisAngle(u, phi * w), a);
        }
      } else { lastPhi.delete(L.up); lastA.delete(L.up); }
      if (len(out) > 1e-6) pole = norm(out);
      const s = solveLimb(L, S, T, pole);
      const lUp = quatMul(quatInv(parentQ(W, L.up)), s.q1), lLo = quatMul(quatInv(s.q1), s.q2);
      const qEnd = g.endRot || (g.endDir ? quatMul(bendTo(quatRotate(s.q2, L.endDir), g.endDir, 105), s.q2) : g.endLocal ? quatMul(s.q2, g.endLocal) : s.q2), lEnd = quatMul(quatInv(s.q2), qEnd);
      const k = w; // goals already ease their w
      push(L.up, t, part(L.up, quatMul(lUp, quatInv(bUp)), k));
      push(L.lo, t, part(L.lo, quatMul(lLo, quatInv(bLo)), k));
      push(L.end, t, part(L.end, quatMul(lEnd, quatInv(bEnd)), k));
      if (L.toe) push(L.toe, t, g.toe ? part(L.toe, quatMul(quatMul(quatInv(qEnd), g.toe), quatInv(bToe)), k) : I);
    }
  }
  ctx.state.clips = ctx.state.clips.filter((c) => c.name !== tmp);
  const dense = [];
  for (const [b, list] of keys) {
    if (list.every(([, e]) => Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) < 1e-4)) continue;
    list.forEach(([t, e], i) => dense.push(i ? { bone: b, rotate: e.map(r4), at: [list[i - 1][0], t], ease: 'linear' } : { bone: b, rotate: e.map(r4), at: 0 }));
  }
  const rep = compile(ctx, [...bodyBeats, ...dense], { fps, ...(opts.loop != null ? { loop: opts.loop } : {}) });
  if (rep?.timeline) rep.timeline = rep.timeline.map((line) => (line.length > 400 ? `${line.slice(0, line.indexOf(':'))}: ${(line.match(/rotate/g) || []).length} solved pose keys (two-bone solve, ${fps} fps)` : line));
  return rep;
}
// a point on a bone carried into pose W (a bind point, or {at, offset})
const on = (ctx, W, ref) => ctx.at(W, ref);
// planted foot: the ankle stays where the base pose puts it, the foot keeps the base pose's turn
const plant = (L) => (t, W, B) => ({ p: B.get(L.end).p, endRot: B.get(L.end).q });
// the world rotation that points an end bone (a hand) along dir, starting from where the forearm left it
const pointEnd = (L, dir) => turn(L.endDir, dir);
// a dangling arm (goblin knuckle-dragger): the wrist hangs under the shoulder with gravity, a little forward, and
// lags behind the body (follow-through). Only on a bare rig: over a base clip (walk, idle) the arm is left to it.
// jerk(t) -> [dx,dy,dz] adds a twitch.
function dangle(ctx, L, { lag = 0.07, w = null, jerk = null } = {}) {
  const s = ctx.size, off = [L.sx * 0.045 * s, -0.31 * s, 0.075 * s];
  return (t, W, B, Wat) => {
    const ww = w ? w(t) : ctx.baseClip ? 0 : 1;
    if (!ww) return null;
    const P = Wat(t - lag), S = P.get(L.up).p, j = jerk ? jerk(t) : [0, 0, 0];
    return { p: v3add(S, off, j), w: ww, pole: [L.sx * 0.45, 0.1, -1], endDir: norm(norm(v3add([L.sx * 0.12, -1, 0.3], sc3(j, 6 / s)))) };
  };
}
// a twitch envelope: jerks to 1 in `jerk` s, holds, springs back with a small overshoot past 0
function twitchEnv(t, t0, jerk, hold, ret) {
  const u = t - t0;
  if (u <= 0 || u >= jerk + hold + ret) return 0;
  if (u < jerk) { const x = u / jerk; return 1 - (1 - x) * (1 - x); }
  if (u < jerk + hold) return 1;
  const x = (u - jerk - hold) / ret, C = 1.70158, snap = 1 + (C + 1) * (x - 1) ** 3 + C * (x - 1) ** 2;
  return 1 - snap;
}
// dense linear beats from a function of time (a jump path for the hips): fn(t) -> {move?, rotate?}
function track(ctx, bone, fn, fps = null) {
  const r = fps || ctx.state.settings?.fps || 30, n = Math.max(2, Math.round(ctx.D * r) + 1), ts = [];
  for (let f = 0; f < n; f++) ts.push((f / (n - 1)) * ctx.D);
  return ts.map((t, i) => { const v = fn(t); return { bone, ...(v.rotate ? { rotate: v.rotate.map(r4) } : {}), ...(v.move ? { move: v.move.map(r4) } : {}), at: i ? [ts[i - 1], t] : t, ...(i ? { ease: 'linear' } : {}) }; });
}
// a foot standing on its ball at `ball` (world), pitched toes-down by deg (heel up) about its own axis on top of the
// turn q0; the toe bone's world turn is toeQ (default: flat on the floor, q0's heading only)
function onBall(ctx, L, ball, deg, q0 = I, toeQ = null) {
  const R = pitchAbout(q0, deg), off = sub(ctx.tail(L.end), ctx.head(L.end));
  return { p: sub(ball, quatRotate(R, off)), endRot: R, toe: toeQ || yawOnly(q0) };
}
// a foot rocking on its heel (deg < 0 lifts the toes): a toe tap
function onHeel(ctx, L, deg, shift = [0, 0, 0]) {
  const A0 = ctx.head(L.end), H0 = [A0[0], ctx.tail(L.end)[1], A0[2]], R = pitchQ(deg);
  return { p: add(add(H0, shift), quatRotate(R, sub(A0, H0))), endRot: R, toe: R };
}
// swing windows of a foot in a base clip: t -> 0..1 through the swing, or -1 in stance. A foot swings while its
// ball moves forward fast; in stance it is still (root-motion walk) or sliding back (treadmill walk), so the forward
// speed tells them apart either way. null if the foot never swings.
function swingOf(ctx, L, clipName) {
  const c = ctx.clip(clipName), bd = c.duration || ctx.D, n = Math.max(24, Math.round(bd * 60));
  const f0 = ctx.dir(L.end), fwd = Math.hypot(f0[0], f0[2]) > 1e-6 ? norm([f0[0], 0, f0[2]]) : [0, 0, 1];
  const P = [];
  for (let i = 0; i < n; i++) P.push(dot(ctx.at(ctx.world(c, (bd * i) / n), `${L.end}.tail`), fwd));
  const V = P.map((x, i) => (P[(i + 1) % n] - P[(i - 1 + n) % n]) * (n / (2 * bd)));
  const vmax = Math.max(...V);
  if (!(vmax > 0.05 * ctx.size)) return null;
  const on = V.map((v) => v < 0.2 * vmax);
  if (on.every(Boolean) || !on.some(Boolean)) return null;
  const win = [];
  for (let i = 0; i < n; i++) if (!on[i] && on[(i - 1 + n) % n]) { let j = i; while (!on[(j + 1) % n]) j++; if (j - i + 1 >= 0.08 * n) win.push([((i - 0.5) * bd) / n, ((j + 0.5) * bd) / n]); }
  if (!win.length) return null;
  return (t) => {
    const u = ((t % bd) + bd) % bd;
    for (const [w0, w1] of win) for (const x of [u, u + bd, u - bd]) if (x >= w0 && x <= w1) return (x - w0) / (w1 - w0);
    return -1;
  };
}
// an in-place goblin gait (feet on a treadmill: travel speed = stride / (duty * period)), or, over a base clip
// (into:'walk'), the base clip's own footfalls made goblin: the ball of each stance foot set on the floor with the
// heel up, extra lift and pointed toes in the swing only. Returns {beats, limbs, ...}.
function gait(ctx, p, c, Bd) {
  const D = ctx.D, s = ctx.size, A = ctx.A, n = Math.max(1, Math.round(D / c.period)), P = D / n, hz = 1 / P;
  const pa = Math.min(p.amount, POSTURE_MAX);
  const { hips, chest } = Bd;
  const lg = legs(ctx);
  if (lg.length < 2) needLimb(ctx, 'leg', lg[0]?.side === 'L' ? 'R' : 'L', 'two legs');
  const H = hunch(ctx, c.hunch * pa, Bd);
  // the crouch is as deep as the legs allow: the stance ankle (heel up) stays at least 0.68 of a leg below the hip
  const L0 = lg[0], hd = 0.05 * s * Math.min(c.hunch * pa, POSTURE_MAX * 1.3);
  // (over a walk the feet also reach far fore and aft of the hip: leave the legs the length for that too)
  let reachH = 0;
  if (ctx.baseClip) { const bc = ctx.clip(ctx.baseClip), bd = bc.duration || D; for (let i = 0; i < 24; i++) { const W = ctx.world(bc, (bd * i) / 24); reachH = Math.max(reachH, Math.abs(ctx.at(W, `${L0.end}.tail`)[2] - W.get(L0.up).p[2])); } }
  const R0 = L0.L1 + L0.L2, vNeed = Math.max(0.68 * R0, Math.sqrt(Math.max(0, (0.85 * R0) ** 2 - reachH ** 2)));
  const maxDrop = ctx.head(L0.up)[1] - (ctx.tail(L0.end)[1] + L0.endLen * Math.sin(c.tip * pa * DEG)) - vNeed;
  const crouch = Math.max(-hd, Math.min(c.crouch * s * pa, maxDrop - hd)), drop = crouch + hd;
  if (hips) H[hips] = { rotate: plus(H[hips]?.rotate, [c.lean * pa, 0, 0]), move: plus(H[hips]?.move, [0, -crouch, 0]) };
  if (Bd.head && c.look) H[Bd.head] = { rotate: plus(H[Bd.head]?.rotate, [c.look * pa, 0, 0]) };
  const beats = pose(H, null, 0);
  // over a base clip with steps (a walk, a run) the feet keep its footfalls; over one without (an idle) they step in place
  const swings = ctx.baseClip ? new Map(lg.map((L) => [L, swingOf(ctx, L, ctx.baseClip)])) : null;
  const based = !!swings && [...swings.values()].every(Boolean);
  if (swings && !based) ctx.note(`${ctx.kind}: '${ctx.baseClip}' has no steps, so the feet step in place over it`);
  if (hips && !based) {
    const tL = (c.duty / 2) * P; // the left foot's mid-stance
    beats.push({ bone: hips, wiggle: { move: [A(c.sway * s), 0, 0], hz, phase: phaseDeg(tL, hz), fade: 0 }, at: [0, D] });
    beats.push({ bone: hips, wiggle: { move: [0, A(c.bob * s), 0], hz: 2 * hz, phase: phaseDeg(tL, 2 * hz), fade: 0 }, at: [0, D] });
    beats.push({ bone: hips, wiggle: { rotate: [0, A(c.yaw), A(-c.sway * 60)], hz, phase: phaseDeg(tL, hz), fade: 0 }, at: [0, D] });
    if (chest && chest !== hips) beats.push({ bone: chest, wiggle: { rotate: [0, -A(c.yaw * 1.4), A(c.sway * 50)], hz, phase: phaseDeg(tL, hz) - 20, fade: 0 }, at: [0, D] });
  }
  const limbs = [], tip = c.tip * pa, lift0 = c.lift * s * Math.min(p.amount, 1.4), st = c.stride * s * Math.min(p.amount, 1.6);
  for (const L of lg) {
    const ph = L.side === 'L' ? 0 : 0.5, ball0 = ctx.tail(L.end), z0 = ball0[2] + c.forward * s * pa, pole = [L.sx * 0.15, 0, 1];
    // the knee can only come up so far: keep the swinging ankle at least 0.4 of a leg below the (crouched, bobbing) hip
    const hipY = ctx.head(L.up)[1] - drop - A(c.bob * s) - 0.012 * s * pa;
    const ankleUp = L.endLen * Math.sin(Math.min(80, tip + A(c.swingTip)) * DEG), room = hipY - ball0[1] - ankleUp - 0.4 * (L.L1 + L.L2);
    const lift = Math.max(0.3 * lift0, Math.min(lift0, room));
    // pointed toes, but never through the floor: the toe tips down only as far as the ball's height allows
    const tl = L.toe ? ctx.length(L.toe) : 0, tipY = L.toe ? ctx.tail(L.toe)[1] : 0;
    const toeQ = (q, ballY, want, clr = 0) => { const mx = tl > 1e-6 ? Math.asin(clamp((ballY - tipY - 0.002 - clr) / tl, 0, 1)) / DEG : 90; return pitchAbout(q, Math.min(want, mx)); };
    if (based) {
      const sw = swings.get(L), yF = ball0[1];
      limbs.push({ L, goal: (t, W, B) => {
        const bb = on(ctx, B, `${L.end}.tail`), q0 = B.get(L.end).q, yq = yawOnly(q0), v = sw(t);
        if (v < 0) return { ...onBall(ctx, L, [bb[0], yF, bb[2]], tip, yq), pole };
        const r = sm(Math.min(v, 1 - v) / 0.25), arc = Math.sin(Math.PI * v), qb = slerp(yq, q0, r), R = pitchAbout(qb, tip + A(c.swingTip) * arc);
        const ball = [bb[0], yF + Math.max(0, bb[1] - yF) * r + lift * Math.pow(arc, 0.8), bb[2]];
        return { ...onBall(ctx, L, ball, tip + A(c.swingTip) * arc, qb, toeQ(yq, ball[1], (tip + A(c.swingTip) * arc) * r, 0.012 * s * arc)), pole };
      } });
      continue;
    }
    limbs.push({ L, goal: (t) => {
      const u = (((t * hz + ph) % 1) + 1) % 1;
      if (u < c.duty) { const v = u / c.duty; return { ...onBall(ctx, L, [ball0[0], ball0[1], z0 + st / 2 - st * v], tip), pole }; }
      const v = (u - c.duty) / (1 - c.duty), arc = Math.sin(Math.PI * v), r = sm(Math.min(v, 1 - v) / 0.2);
      const d = tip + A(c.swingTip) * arc, by = ball0[1] + lift * Math.pow(arc, 0.8);
      // toes flat on the floor at lift-off and touch-down, pointed in between (no snap at the footfall)
      return { ...onBall(ctx, L, [ball0[0], by, z0 - st / 2 + st * sm(v)], d, I, toeQ(I, by, d * r, 0.012 * s * arc)), pole };
    } });
  }
  return { beats, limbs, H, n, P, hz, speed: st / (c.duty * P) };
}

export default {
  cackle: {
    summary: 'Gleeful goblin cackle: sucks in a breath leaning back, then hunches over shaking with heh-heh-heh laughs (shoulders bounce, the head bobs a beat behind, the jaw chatters if there is one, knees pump), hands clutching the belly, a last big HEH, and wheezes back to rest.',
    params: {
      laughs: { type: 'number', default: 9, min: 3, max: 30, desc: 'How many heh-hehs.' },
      hands: { type: 'enum', enum: ['belly', 'none'], default: 'belly', desc: 'belly = hands clutch the belly; none = arms left to the base clip.' },
    },
    duration: (p) => 1.25 + p.laughs * 0.14,
    loop: false,
    example: { op: 'gesture', kind: 'cackle', laughs: 12 },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck, hips } = Bd, chest = Bd.chest, spine = Bd.spine;
      const k = fit(ctx, p, 1.25 + p.laughs * 0.14), T = (x) => x * k, s = ctx.size, D = ctx.D, A = ctx.A, pa = Math.min(p.amount, POSTURE_MAX);
      const jaw = ctx.find('jaw'), nose = ctx.find('nose');
      const t1 = T(0.36), t2 = T(0.6), tw = T(0.5), tEnd = D - T(0.6);
      // laughs at most ~7 a second (a real heh-heh tempo; faster just blurs at the bake rate)
      const laughs = Math.min(p.laughs, Math.max(3, Math.floor((tEnd - tw) * 7))), hz = laughs / (tEnd - tw);
      if (laughs < p.laughs) ctx.note(`cackle: ${laughs} laughs fit this clip (asked ${p.laughs}); a longer duration fits more`);
      const beats = [];
      // anticipation: breathe in, lean back, chin up
      const inhale = {};
      if (chest) inhale[chest] = { rotate: [-9, 0, 0] };
      if (spine && spine !== chest && spine !== hips) inhale[spine] = { rotate: [-4, 0, 0] };
      if (neck) inhale[neck] = { rotate: [-5, 0, 0] };
      inhale[head] = { rotate: [-16, 0, 0] };
      if (hips && hips !== chest) inhale[hips] = { rotate: [-3, 0, 0], move: [0, -0.008 * s, 0] };
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); if (sh) inhale[sh] = { rotate: [0, 0, S === 'L' ? 9 : -9] }; }
      if (jaw) inhale[jaw] = { rotate: [9, 0, 0] };
      beats.push(...pose(Object.fromEntries(Object.entries(inhale).map(([b, v]) => [b, { rotate: sc3(v.rotate, pa), ...(v.move ? { move: sc3(v.move, pa) } : {}) }])), null, [0, t1]));
      // the cackle pose: hunched over, chin up, mouth open (snap = it lands with a little overshoot)
      const H = hunch(ctx, 1.15 * pa, Bd), X = { [head]: { rotate: [5 * pa, 0, 0] } };
      if (jaw) X[jaw] = { rotate: [13 * pa, 0, 0] };
      beats.push(...pose(H, X, [t1, t2], 'snap'));
      // the laughs: everything bounces at the same tempo, each part a little behind the one below it
      const lw = (bone, rotate, phase = 0, extra = {}) => bone && beats.push({ bone, wiggle: { rotate: A(rotate), hz, phase, grow: 4 / k, fade: T(0.12), ...extra }, at: [tw, tEnd] });
      lw(chest, [5, 0, 1.2]);
      if (spine !== chest && spine !== hips) lw(spine, [2.5, 0, 0], -20);
      for (const S of ['L', 'R']) lw(shoulder(ctx, S), [0, 0, S === 'L' ? 8 : -8], -35);
      lw(head, [9, 0, 0], -75);
      if (hips && hips !== chest) beats.push({ bone: hips, wiggle: { move: [0, A(-0.009 * s), 0], hz, grow: 4 / k, fade: T(0.12) }, at: [tw, tEnd] });
      if (jaw) lw(jaw, [10, 0, 0], -90, { noise: false });
      if (nose) lw(nose, [6, 0, 0], -120);
      for (const e of ears(ctx)) { lw(e, [0, 0, e.endsWith('.R') ? -9 : 9], -140); for (const kk of kids(ctx, e)) lw(kk, [0, 0, e.endsWith('.R') ? -12 : 12], -200); }
      // a last big HEH: the head throws back, the jaw drops
      beats.push({ bone: head, rotate: plus(H[head]?.rotate, [A(-14), 0, 0]), at: [tEnd - T(0.1), tEnd + T(0.08)], ease: 'snap' });
      if (jaw) beats.push({ bone: jaw, rotate: [A(20), 0, 0], at: [tEnd - T(0.1), tEnd + T(0.08)], ease: 'snap' });
      beats.push(...backAll(touched(beats), [tEnd + T(0.12), D]));
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      if (p.hands === 'belly' && chest) for (const L of arms(ctx)) {
        const belly = { at: spine && spine !== hips ? `${spine}.mid` : `${chest}.head`, offset: [L.sx * 0.05 * s, -0.015 * s, 0.1 * s] };
        limbs.push({ L, goal: (t, W) => ({ p: on(ctx, W, belly), w: env(t, T(0.25), T(0.7), tEnd, D - T(0.08)), pole: [L.sx * 0.8, -0.4, -0.5], endDir: quatRotate(turn(quatRotate(W.get(chest).q, [0, 0, 1]), [0, 0, 1]), norm([-L.sx * 0.85, -0.45, 0.25])) }) });
      }
      return compose(ctx, beats, limbs, { fps: hz * 9 });
    },
  },

  hand_rub: {
    summary: 'Scheming hand rub: hunched, head low and looking up from under the brows, the hands meet in front of the chest and rub round each other, shoulders rocking with them, the head waggling with glee. Loops.',
    params: {
      rate: { type: 'number', default: 2.6, min: 0.5, max: 8, desc: 'Rubs per second.' },
      height: { type: 'enum', enum: ['chest', 'belly', 'chin'], default: 'chest', desc: 'Where the hands meet.' },
    },
    duration: 2.4,
    loop: true,
    example: { op: 'gesture', kind: 'hand_rub' },
    build(ctx, p) {
      const Bd = body(ctx), head = Bd.head, as = arms(ctx);
      if (as.length < 2) needLimb(ctx, 'arm', as[0]?.side === 'L' ? 'R' : 'L', 'two arms');
      const chest = needChest(ctx, Bd), k = fit(ctx, p, 2.4), T = (x) => x * k, s = ctx.size, D = ctx.D, A = ctx.A, pa = Math.min(p.amount, POSTURE_MAX);
      const jaw = ctx.find('jaw');
      const rate = p.rate / k, e = inOut(ctx, T(0.45), T(0.5)), hz = ctx.loop ? fitHz(rate, D) : rate, slow = ctx.loop ? fitHz(0.85 / k, D) : 0.85 / k;
      const H = hunch(ctx, pa, Bd), X = { [head]: { rotate: [9 * pa, -4 * pa, 0] } };
      if (jaw) X[jaw] = { rotate: [4 * pa, 0, 0] };
      const beats = ctx.loop ? pose(H, X, 0) : pose(H, X, [0, e.b], 'snap');
      const at = ctx.loop ? [0, D] : [e.b * 0.6, e.c + T(0.1)], fade = ctx.loop ? 0 : T(0.2);
      beats.push({ bone: head, wiggle: { rotate: A([3, 6, 5]), hz: slow, fade }, at });
      if (chest !== Bd.hips) beats.push({ bone: chest, wiggle: { rotate: A([1.5, 3, 0]), hz, fade }, at });
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); if (sh) beats.push({ bone: sh, wiggle: { rotate: A([0, 0, 5]), hz, fade }, at }); }
      for (const ear of ears(ctx)) beats.push({ bone: ear, rotate: turnE(ctx.dir(ear), [0, 0.3, -1], 16 * pa), at: ctx.loop ? 0 : [T(0.1), e.b] });
      if (!ctx.loop) beats.push(...backAll(touched(beats), [e.c, D]));
      const ref = { chest: [`${chest}@0.55`, 0.13], belly: [`${chest}.head`, 0.13], chin: [`${chest}.tail`, 0.12] }[p.height];
      const C = { at: ref[0], offset: [0, 0, ref[1] * s] };
      const ay = 0.014 * s * p.amount, az = 0.022 * s * p.amount;
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      for (const L of as) limbs.push({ L, goal: (t, W) => {
        const ph = TAU * hz * t, c = on(ctx, W, C), r = [0, L.sx * ay * Math.sin(ph), L.sx * az * Math.cos(ph)];
        const fwd = quatRotate(W.get(chest).q, [0, 0, 1]);
        return { p: v3add(c, [L.sx * 0.022 * s, 0, -0.03 * s], r), w: W1(ctx, t, e), pole: [L.sx * 0.9, -0.7, -0.35], endDir: quatRotate(turn([0, 0, 1], fwd), norm([-L.sx * 0.3, 0.3, 0.9])) };
      } });
      return compose(ctx, beats, limbs, { fps: hz * 12 });
    },
  },

  sniff: {
    summary: 'Sniffs the air: the head darts to a new spot in quick jerky jabs, the nose twitching and the chest taking little breaths on each sniff, then snaps up - aha! - ears perked. A nose bone (if any) twitches and flares.',
    params: { count: { type: 'number', default: 4, min: 1, max: 12, desc: 'How many sniffs.' } },
    duration: (p) => 1.1 + p.count * 0.36,
    loop: false,
    example: { op: 'gesture', kind: 'sniff', count: 5 },
    build(ctx, p) {
      const Bd = body(ctx, { upright: false }), { head, neck } = Bd, chest = Bd.chest;
      const k = fit(ctx, p, 1.1 + p.count * 0.36), T = (x) => x * k, D = ctx.D, A = ctx.A, pa = isUpright(ctx, Bd) ? Math.min(p.amount, POSTURE_MAX) : 0;
      const nose = ctx.find('nose', '*nose*', 'snout', '*snout*'), wz = (hz) => Math.min(14, hz / k);
      const H = hunch(ctx, 0.8 * pa, Bd), hp = (b, x) => plus(H[b]?.rotate, x);
      const beats = pose(H, { [head]: { rotate: [6 * pa, 0, 0] } }, [0, T(0.3)]);
      const step = T(0.36);
      for (let i = 0; i < p.count; i++) {
        const t = T(0.3) + i * step, yaw = ctx.rand(`y${i}`) * 24, pit = -5 + ctx.rand(`p${i}`) * 7, roll = ctx.rand(`r${i}`) * 9;
        // dart: the neck juts, the head points at the new spot - fast in, crisp stop
        if (neck) beats.push({ bone: neck, rotate: hp(neck, [A(10), A(yaw * 0.3), 0]), at: [t, t + T(0.07)], ease: 'out' });
        beats.push({ bone: head, rotate: hp(head, [A(pit), A(yaw), A(roll)]), at: [t, t + T(0.08)], ease: 'snap' });
        // sniff-sniff: nose twitch, two little breaths, the head bobbing with them
        const w = [t + T(0.07), t + step * 0.8], f = T(0.03);
        if (nose) beats.push({ bone: nose, wiggle: { rotate: A([8, 5, 0]), hz: wz(14), fade: f }, at: w });
        if (nose && !ctx.children(nose).length) beats.push({ bone: nose, wiggle: { scale: A(0.1), hz: wz(7), fade: f }, at: w });
        if (chest) beats.push({ bone: chest, wiggle: { rotate: A([-2.5, 0, 0]), hz: wz(7), fade: f }, at: w });
        beats.push({ bone: head, wiggle: { rotate: A([2.5, 0, 0]), hz: wz(7), phase: 50, fade: f }, at: w });
        if (neck) beats.push({ bone: neck, rotate: hp(neck, [A(4), A(yaw * 0.2), 0]), at: [t + step * 0.55, t + step * 0.95] });
      }
      // aha! - snaps upright, chin up, ears perk, then a little shake of the ears
      const tA = T(0.3) + p.count * step + T(0.02);
      beats.push({ bone: head, rotate: hp(head, [A(-20), 0, 0]), at: [tA, tA + T(0.12)], ease: 'snap' });
      if (neck) beats.push({ bone: neck, rotate: hp(neck, [A(-8), 0, 0]), at: [tA, tA + T(0.12)], ease: 'snap' });
      if (chest) beats.push({ bone: chest, rotate: hp(chest, [A(-9), 0, 0]), at: [tA, tA + T(0.15)], ease: 'snap' });
      for (const e of ears(ctx)) {
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, 1, 0.15], 28 * Math.min(p.amount, POSTURE_MAX)), at: [tA, tA + T(0.1)], ease: 'snap' });
        beats.push({ bone: e, wiggle: { rotate: A([0, 0, 6]), hz: wz(9), decay: 6 / k, fade: T(0.02) }, at: [tA + T(0.1), D - T(0.5)] });
      }
      beats.push(...backAll(touched(beats), [D - T(0.5), D]));
      const e = inOut(ctx, T(0.3), T(0.5));
      // (a level trunk, four legs: no biped limb solve - its "arms" are front legs that must stay standing)
      if (!isUpright(ctx, Bd)) return ctx.beats(beats);
      return compose(ctx, beats, [...legs(ctx).map((L) => ({ L, goal: plant(L) })), ...arms(ctx).map((L) => ({ L, goal: dangle(ctx, L, { w: ctx.baseClip ? null : (t) => W1(ctx, t, e) }) }))], { fps: 60 });
    },
  },

  twitch: {
    summary: 'Nervous goblin twitches: sudden jerks - the head snaps, a shoulder hitches, an arm spasms out, an ear flicks, the hips hop - each a fast jerk, a held beat and a springy return, and the whole body startles with it (the head jolts, a shoulder hitches), over a constant tremble of head, chest and paws. Another seed gives another pattern. Loops.',
    params: { rate: { type: 'number', default: 2.6, min: 0.3, max: 6, desc: 'Twitches per second.' } },
    duration: 3,
    loop: true,
    example: { op: 'gesture', kind: 'twitch', seed: 3 },
    build(ctx, p) {
      const Bd = body(ctx), head = Bd.head, k = fit(ctx, p, 3), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const H = hunch(ctx, 0.6 * pa, Bd), beats = ctx.loop ? pose(H, null, 0) : pose(H, null, [0, T(0.25)]);
      const base = (b) => H[b]?.rotate || [0, 0, 0];
      // big enough to read at full-body scale: each twitch is a clear pose held a beat, not a shiver
      const parts = [{ bone: head, amp: [22, 36, 24], w: 3 }];
      const chest = Bd.chest, hips = Bd.hips, nose = ctx.find('nose', '*nose*');
      if (chest && chest !== hips) parts.push({ bone: chest, amp: [10, 16, 10], w: 1 });
      for (const S of ['L', 'R']) {
        const sh = shoulder(ctx, S), L = limb(ctx, 'arm', S);
        if (sh) parts.push({ bone: sh, amp: [0, 0, S === 'L' ? 28 : -28], up: true, side: S, w: 1.5 });
        if (L && !ctx.baseClip) parts.push({ bone: L.up, arm: L, side: S, w: 1.8 });
        else if (L) parts.push({ bone: L.up, amp: [30, 20, 28], side: S, w: 1.2 });
      }
      for (const e of ears(ctx)) parts.push({ bone: e, ear: true, side: e.endsWith('.R') ? 'R' : 'L', w: 2 });
      if (hips && legs(ctx).length) parts.push({ bone: hips, hop: true, w: 0.8 });
      if (nose) parts.push({ bone: nose, amp: [22, 14, 0], w: 1 });
      const total = parts.reduce((a, x) => a + x.w, 0), busy = new Map(), jerks = [];
      const n = Math.max(1, Math.round((D * p.rate) / k)), gap = D / n;
      const jerk = Math.max(0.035, T(0.045)), ret = T(0.26);
      for (let i = 0; i < n; i++) {
        let t = (i + 0.2) * gap + ctx.rand(`t${i}`) * 0.18 * gap;
        const hold = T(0.12 + 0.2 * Math.abs(ctx.rand(`h${i}`)));
        t = Math.max(0.02, Math.min(t, D - 0.02 - jerk - hold - ret));
        let pick = (ctx.rand(`c${i}`) * 0.5 + 0.5) * total, part = parts[0];
        for (const x of parts) { pick -= x.w; if (pick <= 0) { part = x; break; } }
        if ((busy.get(part.bone) ?? -1) > t) part = parts.find((x) => (busy.get(x.bone) ?? -1) <= t) || part;
        if ((busy.get(part.bone) ?? -1) > t) continue;
        busy.set(part.bone, t + jerk + hold + ret);
        const b = part.bone, rnd = (j) => ctx.rand(`a${i}_${j}`);
        // the whole goblin startles with it (so every twitch reads at full-body scale, not just an ear or a nose):
        // a twitch anywhere else jolts the head toward that side and hitches that shoulder; a head twitch shrugs both
        const sd = part.side === 'L' ? 1 : part.side === 'R' ? -1 : Math.sign(rnd(5)) || 1;
        const free = (x) => x && x !== b && (busy.get(x) ?? -1) <= t;
        const echo = (x, rot, k2 = 0.6) => {
          beats.push({ bone: x, rotate: plus(base(x), rot), at: [t + 0.01, t + 0.01 + jerk], ease: 'out' });
          beats.push({ bone: x, rotate: base(x), at: [t + jerk + hold * k2, t + jerk + hold * k2 + ret], ease: 'snap' });
          busy.set(x, t + jerk + hold * k2 + ret);
        };
        if (free(head)) echo(head, [A(6 * rnd(6)), A(sd * 14), A(-sd * 10)]);
        for (const S of b === head ? ['L', 'R'] : part.side ? [part.side] : []) {
          const sh = shoulder(ctx, S);
          if (free(sh)) echo(sh, [0, 0, A((S === 'L' ? 1 : -1) * (b === head ? 12 : 18))], 0.5);
        }
        if (part.arm) { jerks.push({ side: part.arm.side, t, jerk, hold, ret, off: [A(0.12 * s * rnd(0)), A(0.1 * s * (0.5 + Math.abs(rnd(1)))), A(0.12 * s * rnd(2))] }); continue; }
        if (part.hop) {
          const h = H[b] || {};
          beats.push({ bone: b, rotate: plus(h.rotate, [A(-7), 0, A(8 * rnd(0))]), move: plus(h.move, [0, A(0.028 * s), 0]), at: [t, t + jerk], ease: 'out' });
          beats.push({ bone: b, rotate: h.rotate || [0, 0, 0], move: h.move || [0, 0, 0], at: [t + jerk + hold * 0.5, t + jerk + hold * 0.5 + ret], ease: 'snap' });
          continue;
        }
        const rot = part.ear ? turnE(ctx.dir(b), rnd(0) > 0 ? [0, -0.4, -1] : [0, 1, 0], A(50)) : part.amp.map((a, j) => A(a) * (part.up ? 0.6 + 0.4 * Math.abs(rnd(j)) : rnd(j) >= 0 ? 0.5 + 0.5 * rnd(j) : -0.5 + 0.5 * rnd(j)));
        beats.push({ bone: b, rotate: plus(base(b), rot), at: [t, t + jerk], ease: 'out' });
        beats.push({ bone: b, rotate: base(b), at: [t + jerk + hold, t + jerk + hold + ret], ease: 'snap' });
      }
      // the constant tremble under it all (whole cycles, so the loop is seamless): head, chest and both paws
      const fade = ctx.loop ? 0 : T(0.15), thz = fitHz(12, D);
      beats.push({ bone: head, wiggle: { rotate: A([2, 2.4, 1.4]), hz: fitHz(11, D), fade }, at: [0, D] });
      if (chest) beats.push({ bone: chest, wiggle: { rotate: A([1, 0, 0.8]), hz: fitHz(9, D), fade }, at: [0, D] });
      if (!ctx.loop) beats.push(...backAll(touched(beats), [D - T(0.3), D]));
      const ew = inOut(ctx, T(0.25), T(0.3)), limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      if (!ctx.baseClip) for (const L of arms(ctx)) {
        const mine = jerks.filter((j) => j.side === L.side), tr = A(0.005 * s), ph = L.side === 'L' ? 0 : 1.3;
        limbs.push({ L, goal: dangle(ctx, L, { w: (t) => W1(ctx, t, ew), jerk: (t) => mine.reduce((acc, j) => v3add(acc, sc3(j.off, twitchEnv(t, j.t, j.jerk, j.hold, j.ret))), [tr * Math.sin(TAU * thz * t + ph), tr * Math.sin(TAU * thz * t * 1 + ph + 2), 0]) }) });
      }
      return compose(ctx, beats, limbs, { fps: 60 });
    },
  },

  ear_flick: {
    summary: 'Ear flicks: an ear snaps back and down and springs forward with a wobbly overshoot, its tip flapping a beat later; left, right, then a double flick of both, the head flinching toward it. On a standing biped the goblin stands in a light hunch with arms hanging, and the shoulder and paw on that side twitch too; over a clip or on a four-legged rig only the ears and head move. Needs ear bones (ear.L / ear.R or any *ear*.L/.R). Loops.',
    params: {
      ear: { type: 'enum', enum: ['both', 'L', 'R'], default: 'both', desc: 'Which ear(s) flick.' },
      count: { type: 'number', default: 4, min: 1, max: 12, desc: 'Flicks per loop.' },
    },
    duration: (p) => 0.2 + p.count * 0.55,
    loop: true,
    example: { op: 'gesture', kind: 'ear_flick' },
    build(ctx, p) {
      let es = ears(ctx);
      if (!es.length) fail(ctx, `needs ear bones (looked for ear.L, ear.R, *ear*.L/.R); this rig has ${rigHas(ctx)}. Add them first, e.g. {op:"add_bone", name:"ear.L", parent:"head", head:"head@0.6", tail:{at:"head@0.7", offset:[0.12,0.04,-0.02]}, mirror:true}.`);
      if (p.ear !== 'both') { const one = es.find((e) => e.endsWith(`.${p.ear}`)); if (!one) fail(ctx, `no ${p.ear} ear (ears found: ${es.join(', ')}); use ear:"both"`); es = [one]; }
      const own = 0.2 + p.count * 0.55, k = fit(ctx, p, own), D = ctx.D, A = ctx.A, gap = (D - 0.1 * k) / p.count, beats = [];
      const pa = Math.min(p.amount, POSTURE_MAX), T = (x) => x * k;
      // on a standing biped (bare rig) the goblin stands in a light hunch with its arms hanging, not the bind A/T-pose,
      // and the flinch reaches the shoulder and paw on that side. Over a base clip, or on a four-legged rig, only the
      // ears and the head move (layered on whatever the rig is doing).
      let Bd = null;
      if (!ctx.baseClip) { try { Bd = body(ctx); } catch { Bd = null; } }
      const lg = Bd ? legs(ctx) : [], am = Bd ? arms(ctx) : [], bodied = !!Bd && lg.length === 2;
      const head = Bd ? Bd.head : ctx.find('head');
      const H = bodied ? hunch(ctx, 0.5 * pa, Bd) : {}, hb = (b) => H[b]?.rotate || [0, 0, 0];
      if (bodied) beats.push(...(ctx.loop ? pose(H, null, 0) : pose(H, null, [0, T(0.3)])));
      // a flick keeps its snap when the loop is fast: its envelope shrinks only as far as the gap between flicks
      const kf = Math.min(1, k), F = (x) => x * kf, end = (t) => Math.min(D - 0.02, t);
      const paws = []; // {side, t}: the paw on the flicking side jerks up toward the ear
      const flick = (e, t, big = 1, flinch = true) => {
        // back and a little down, so it reads from the front too (a level swing back is edge-on to a front camera)
        const back = turnE(ctx.dir(e), [0, -0.45, -1], A(52 * big));
        beats.push({ bone: e, rotate: back, at: [t, t + F(0.05)], ease: 'out', note: 'snaps back' });
        beats.push({ bone: e, rotate: [0, 0, 0], at: [t + F(0.06), t + F(0.24)], ease: 'snap', note: 'springs forward past rest' });
        beats.push({ bone: e, wiggle: { rotate: back.map((x) => x * 0.22), hz: 9 / kf, decay: 7 / kf, fade: F(0.03) }, at: [t + F(0.2), end(t + F(0.5))] });
        for (const [j, kk] of kids(ctx, e).entries()) {
          const d = F(0.03 * (j + 1)), kb = turnE(ctx.dir(kk), [0, -0.45, -1], A(36 * big));
          beats.push({ bone: kk, rotate: kb, at: [t + d, t + d + F(0.06)], ease: 'out', note: 'tip follows through' });
          beats.push({ bone: kk, rotate: [0, 0, 0], at: [t + d + F(0.07), t + d + F(0.26)], ease: 'snap' });
          beats.push({ bone: kk, wiggle: { rotate: kb.map((x) => x * 0.3), hz: 9 / kf, phase: -90, decay: 6 / kf, fade: F(0.03) }, at: [t + d + F(0.24), end(t + F(0.5))] });
        }
        if (!flinch) return;
        const sx = ctx.head(e)[0] >= 0 ? 1 : -1;
        // the head flinches toward the ear (a ducked, cocked jerk) and springs back
        if (head) {
          beats.push({ bone: head, rotate: plus(hb(head), [A(4 * big), A(sx * 9 * big), A(-sx * 11 * big)]), at: [t, t + F(0.05)], ease: 'out' });
          beats.push({ bone: head, rotate: hb(head), at: [t + F(0.1), t + F(0.34)], ease: 'snap' });
        }
        if (!bodied) return;
        // ... the shoulder on that side hitches up and the paw twitches toward the ear
        const sh = shoulder(ctx, sx > 0 ? 'L' : 'R');
        if (sh) {
          beats.push({ bone: sh, rotate: plus(hb(sh), [0, 0, A(sx * 12 * big)]), at: [t + F(0.01), t + F(0.06)], ease: 'out' });
          beats.push({ bone: sh, rotate: hb(sh), at: [t + F(0.12), t + F(0.38)], ease: 'snap' });
        }
        paws.push({ side: sx > 0 ? 'L' : 'R', t: t + F(0.01), big });
      };
      for (let i = 0; i < p.count; i++) {
        const t = Math.min(0.05 * k + i * gap + ctx.rand(`t${i}`) * 0.05 * k, D - F(0.62));
        if (es.length > 1 && i % 3 === 2) { flick(es[0], t, 0.8); flick(es[1], t + F(0.05), 0.8, false); }
        else flick(es[i % es.length], t);
      }
      if (!bodied) return ctx.beats(beats);
      if (!ctx.loop) beats.push(...backAll(Object.keys(H), [D - T(0.3), D]));
      const s = ctx.size, e = inOut(ctx, T(0.3), T(0.3));
      const limbs = lg.map((L) => ({ L, goal: plant(L) }));
      for (const L of am) {
        const mine = paws.filter((j) => j.side === L.side);
        limbs.push({ L, goal: dangle(ctx, L, { w: (t) => W1(ctx, t, e), jerk: (t) => mine.reduce((acc, j) => v3add(acc, sc3([L.sx * A(0.015 * s), A(0.06 * s), A(0.03 * s)], j.big * twitchEnv(t, j.t, F(0.05), F(0.05), F(0.28)))), [0, 0, 0]) }) });
      }
      return compose(ctx, beats, limbs, { fps: 60 });
    },
  },

  head_tilt: {
    summary: 'Curious head tilt: a tiny dip the other way, the head cocks over with a snap and holds (one ear up, one down), a quick double bob, a second smaller tilt the other way like a puzzled dog, and back.',
    params: {
      side: { type: 'enum', enum: ['R', 'L'], default: 'R', desc: 'Which way the first tilt goes (the character\'s right or left).' },
      degrees: { type: 'number', default: 28, min: 5, max: 60, desc: 'How far the head cocks over.' },
    },
    duration: 2.6,
    loop: false,
    example: { op: 'gesture', kind: 'head_tilt', side: 'L' },
    build(ctx, p) {
      const Bd = body(ctx, { upright: false }), { head, neck } = Bd, chest = Bd.chest !== Bd.hips ? Bd.chest : null;
      const kk = fit(ctx, p, 2.6), T = (x) => x * kk, D = ctx.D, A = ctx.A, k = p.side === 'R' ? 1 : -1, deg = p.degrees, pa = isUpright(ctx, Bd) ? Math.min(p.amount, POSTURE_MAX) : 0;
      const H = hunch(ctx, 0.5 * pa, Bd), hp = (b, x) => plus(H[b]?.rotate, x);
      const beats = pose(H, { [head]: { rotate: [A(3), 0, -k * A(5)] } }, [T(0.02), T(0.28)]);
      beats.push({ bone: head, rotate: hp(head, [A(8), k * A(12), k * A(deg)]), at: [T(0.28), T(0.52)], ease: 'snap' });
      if (neck) beats.push({ bone: neck, rotate: hp(neck, [A(6), 0, k * A(7)]), at: [T(0.28), T(0.58)] });
      if (chest) beats.push({ bone: chest, rotate: hp(chest, [0, 0, -k * A(3)]), at: [T(0.32), T(0.65)] });
      beats.push({ bone: head, wiggle: { rotate: A([4.5, 0, 0]), hz: 5 / kk, fade: T(0.05) }, at: [T(0.8), T(1.2)] });
      beats.push({ bone: head, rotate: hp(head, [A(6), -k * A(7), -k * A(deg * 0.6)]), at: [T(1.35), T(1.58)], ease: 'snap' });
      if (neck) beats.push({ bone: neck, rotate: hp(neck, [A(4), 0, -k * A(4)]), at: [T(1.35), T(1.65)] });
      if (chest) beats.push({ bone: chest, rotate: hp(chest, [0, 0, k * A(2)]), at: [T(1.38), T(1.7)] });
      for (const e of ears(ctx)) {
        const high = (ctx.head(e)[0] >= 0) === (k > 0); // tilting right lifts the left ear
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, high ? 1 : -1, 0], (high ? 26 : 18) * Math.min(p.amount, POSTURE_MAX)), at: [T(0.3), T(0.55)], ease: 'snap' });
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, high ? -1 : 1, 0], (high ? 14 : 22) * Math.min(p.amount, POSTURE_MAX)), at: [T(1.37), T(1.6)], ease: 'snap' });
        for (const c of kids(ctx, e)) beats.push({ bone: c, wiggle: { rotate: [0, 0, A(8)], hz: 7 / kk, decay: 5 / kk, fade: T(0.02) }, at: [T(0.4), T(1.0)] });
      }
      beats.push(...backAll(touched(beats), [T(1.95), D]));
      const e = inOut(ctx, T(0.3), T(0.6));
      if (!isUpright(ctx, Bd)) return ctx.beats(beats);
      return compose(ctx, beats, [...legs(ctx).map((L) => ({ L, goal: plant(L) })), ...arms(ctx).map((L) => ({ L, goal: dangle(ctx, L, { w: ctx.baseClip ? null : (t) => W1(ctx, t, e) }) }))]);
    },
  },

  gnaw: {
    summary: 'Gnaws on a drumstick held across the mouth in both fists like a cob: shoulders hunched, elbows low and tucked, the jaw chattering fast (or the head chomping if there is no jaw), little nibbling turns of the head and a tug now and then, the head pulling away from the hands as if tearing a bit off. food:false = empty fists (hold your own prop on hand.R). Loops.',
    params: {
      chew: { type: 'number', default: 8, min: 2, max: 16, desc: 'Chews per second.' },
      food: { type: 'bool', default: true, desc: 'Add a drumstick part held across the mouth (so the gnaw reads); false = empty fists, for a prop of your own on hand.R.' },
    },
    duration: 2.4,
    loop: true,
    example: { op: 'gesture', kind: 'gnaw', food: true },
    build(ctx, p) {
      const Bd = body(ctx), head = Bd.head, as = arms(ctx);
      if (as.length < 2) needLimb(ctx, 'arm', as[0]?.side === 'L' ? 'R' : 'L', 'two arms to hold the food');
      const k = fit(ctx, p, 2.4), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const jaw = ctx.find('jaw'), chest = Bd.chest !== Bd.hips ? Bd.chest : null;
      const e = inOut(ctx, T(0.35), T(0.45)), fade = ctx.loop ? 0 : T(0.15), at = ctx.loop ? [0, D] : [e.b * 0.7, e.c + T(0.1)];
      const hzf = (h) => (ctx.loop ? fitHz(Math.min(14, h / k), D) : Math.min(14, h / k));
      const H = hunch(ctx, 1.1 * pa, Bd), X = { [head]: { rotate: [16 * pa, 0, 0] } };
      if (jaw) X[jaw] = { rotate: [7 * pa, 0, 0] };
      const beats = ctx.loop ? pose(H, X, 0) : pose(H, X, [0, e.b], 'snap');
      if (jaw) beats.push({ bone: jaw, wiggle: { rotate: A([9, 0, 0]), hz: hzf(p.chew), fade }, at });
      else beats.push({ bone: head, wiggle: { rotate: A([5, 0, 0]), hz: hzf(p.chew * 0.6), fade }, at });
      beats.push({ bone: head, wiggle: { rotate: A([3, 7, 3]), hz: hzf(1.7), fade }, at });
      if (chest) beats.push({ bone: chest, wiggle: { rotate: A([1.5, 0, 0]), hz: hzf(p.chew / 2), fade }, at });
      // tugs: the head yanks back and sideways, tearing a bit off, and settles
      const hx = plus(H[head]?.rotate, X[head].rotate), span = ctx.loop ? D : e.c - e.b, nT = Math.max(1, Math.round(span / T(1.2)));
      for (let i = 0; i < nT; i++) {
        const t = (ctx.loop ? 0 : e.b) + (i + 0.45) * (span / nT), alt = i % 2 ? -1 : 1;
        beats.push({ bone: head, rotate: plus(hx, [A(-10), A(12 * alt), A(-6 * alt)]), at: [t, t + T(0.1)], ease: 'snap' });
        beats.push({ bone: head, rotate: hx, at: [t + T(0.12), t + T(0.42)] });
      }
      for (const ear of ears(ctx)) beats.push({ bone: ear, wiggle: { rotate: [0, 0, A(4)], hz: hzf(p.chew / 2), phase: -60, fade }, at });
      if (!ctx.loop) beats.push(...backAll(touched(beats), [e.c, D]));
      // The food is held ACROSS the mouth like a cob, gnawed from the side: the right fist grips the bone end out by the
      // right cheek, the meat sits in front of the mouth and pokes out past the left cheek, the left paw cups it from
      // below. Everything is placed in the held posture (hunch + head pose, no chewing), then carried by the chest, so
      // the hands hold still while the head chews, nibbles and tugs at the food (the tearing reads as the head pulling
      // away from the hands, not the hands following it), and no fist sits inside the face.
      const holder = chest || Bd.hips || head, tmpP = ctx.uniq('__gnaw_posture');
      compile(ctx, pose(H, X, 0), { name: tmpP, loop: false });
      const P0 = ctx.world(ctx.clip(tmpP), 0);
      ctx.state.clips = ctx.state.clips.filter((c) => c.name !== tmpP);
      const c0 = P0.get(holder), toHold = (x) => quatRotate(quatInv(c0.q), sub(x, c0.p)), fromHold = (W, o) => add(W.get(holder).p, quatRotate(W.get(holder).q, o));
      const hq = P0.get(head).q, inHead = (o) => add(P0.get(head).p, quatRotate(hq, sc3(o, s))), hd = (v) => quatRotate(hq, v);
      // the food line (in the held pose): knob out right, meat across the mouth, its far end past the left cheek
      const mouth = inHead([0, 0.05, 0.14]), side = hd([1, 0, 0]);
      const knobP = add(mouth, add(sc3(side, -0.16 * s), hd([0, -0.025 * s, 0.01 * s])));
      const meatA = add(mouth, sc3(side, -0.045 * s)), meatB = add(mouth, add(sc3(side, 0.085 * s), hd([0, -0.006 * s, -0.004 * s])));
      // fists: the right round the bone just inside the knob, the left under the meat's far end; wrists below and in front
      const fistR = lerp(knobP, meatA, 0.32), fistL = add(lerp(meatA, meatB, 0.75), hd([0, -0.04 * s, 0.01 * s]));
      const hold = { R: toHold(fistR), L: toHold(fistL) };
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      for (const L of as) {
        const hand = L.endLen * 0.55, o = hold[L.side] || hold.R;
        // the hand points up and in toward the mouth from below; the wrist sits that far back along it
        const od = quatRotate(quatInv(c0.q), norm(hd(L.side === 'R' ? [0.45, 0.75, 0.5] : [-0.5, 0.8, 0.35])));
        limbs.push({ L, goal: (t, W) => {
          const d = quatRotate(W.get(holder).q, od);
          return { p: sub(fromHold(W, o), sc3(d, hand)), w: W1(ctx, t, e), pole: [L.sx * 0.2, -1, 0.05], endDir: d };
        } });
      }
      const rep = compose(ctx, beats, limbs, { fps: Math.min(14, p.chew / k) * 6 });
      // the food: a drumstick on the right hand (a rigid part), laid along the food line as the solve poses the hand
      if (p.food) {
        const R = as.find((L) => L.side === 'R') || as[0], W = ctx.world(ctx.clip(ctx.clipName), ctx.loop ? D * 0.25 : (e.b + e.c) / 2);
        const wh = W.get(R.end), cw = W.get(holder);
        // the held-pose food line carried to where the chest is now, then into the hand's bind frame
        const now = (x) => add(cw.p, quatRotate(cw.q, toHold(x))), toBind = (x) => add(ctx.head(R.end), quatRotate(quatInv(wh.q), sub(now(x), wh.p)));
        const k0 = toBind(knobP), a0 = toBind(meatA), b0 = toBind(meatB), ax = norm(sub(b0, k0));
        ctx.part(R.end, { name: 'drumstick_bone', kind: 'cylinder', from: k0, to: add(a0, sc3(ax, 0.02 * s)), radius: 0.009 * s, color: '#efe6c8', material: 'bone' });
        ctx.part(R.end, { name: 'drumstick_knob', kind: 'hull', points: [add(k0, [0, 0.008 * s, 0]), add(k0, [0, -0.008 * s, 0])], radius: 0.013 * s, color: '#efe6c8', material: 'bone' });
        // the meat: a fat roast teardrop, narrow where the bone goes in, widest toward the far end, with a bite out of the top
        const L0 = len(sub(b0, a0));
        ctx.part(R.end, { name: 'drumstick_meat', kind: 'revolve', from: a0, to: b0, profile: [[0.012 * s, 0], [0.03 * s, 0.25 * L0], [0.045 * s, 0.6 * L0], [0.044 * s, 0.8 * L0], [0.03 * s, 0.95 * L0], [0, L0]], color: '#a0522d', material: 'skin' });
      }
      return rep;
    },
  },

  tiptoe: {
    summary: 'Sneaky goblin tiptoe: crouched and hunched, up on the balls of the feet, knees lifted high and toes pointed on every step, paws held up in front with drooping wrists, ears flat, the head scanning left and right. In place (a game moves the root at the speed the reply notes), or into:"walk" turns that walk into a sneak.',
    params: {
      stride: { type: 'number', default: 0.22, min: 0.02, max: 0.6, desc: 'Step length as a fraction of the model height.' },
      period: { type: 'number', default: 1.3, min: 0.4, max: 4, desc: 'Seconds per full step cycle (left + right).' },
    },
    duration: (p) => p.period * 2,
    loop: true,
    example: { op: 'gesture', kind: 'tiptoe' },
    build(ctx, p) {
      const Bd = body(ctx), D = ctx.D, A = ctx.A, s = ctx.size, chest = Bd.chest || Bd.hips;
      const g = gait(ctx, p, { period: p.period / p.speed, stride: p.stride, lift: 0.13, duty: 0.55, tip: 28, swingTip: 30, crouch: 0.07, bob: 0.012, sway: 0.016, yaw: 6, hunch: 1.1, lean: 6, forward: 0.02, look: 0 }, Bd);
      const beats = g.beats;
      beats.push({ bone: Bd.head, wiggle: { rotate: A([0, 24, 5]), hz: fitHz(0.45, D), fade: 0 }, at: [0, D], note: 'scans left and right' });
      for (const e of ears(ctx)) beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, -0.25, -1], 28 * Math.min(p.amount, POSTURE_MAX)), at: 0, note: 'ears flat' });
      const limbs = [...g.limbs];
      if (chest) for (const L of arms(ctx)) {
        const paw = { at: `${chest}@0.8`, offset: [L.sx * 0.06 * s, -0.005 * s, 0.13 * s] };
        limbs.push({ L, goal: (t, W, B, Wat) => ({ p: on(ctx, Wat(t - 0.08), paw), pole: [L.sx * 0.8, -0.6, -0.4], endDir: norm([L.sx * 0.05, -0.85, 0.5]) }) });
      }
      if (!ctx.baseClip) ctx.note(`tiptoe: in place; to travel, move the root forward at ${r4(g.speed)} m/s`);
      return compose(ctx, beats, limbs, { fps: 12 / g.P });
    },
  },

  scurry: {
    summary: 'Goblin scurry: a fast, low, pitter-patter run of tiny quick steps, leaning forward, arms tucked to the chest and pumping, ears pinned back and flapping, the head held steady looking ahead. In place (the reply notes the travel speed), or into:"walk"/"run" to make that clip scurry.',
    params: {
      stride: { type: 'number', default: 0.15, min: 0.02, max: 0.5, desc: 'Step length as a fraction of the model height.' },
      period: { type: 'number', default: 0.34, min: 0.15, max: 1.5, desc: 'Seconds per full step cycle (left + right).' },
    },
    duration: (p) => p.period * 4,
    loop: true,
    example: { op: 'gesture', kind: 'scurry' },
    build(ctx, p) {
      const Bd = body(ctx), D = ctx.D, A = ctx.A, s = ctx.size, chest = Bd.chest || Bd.hips;
      const g = gait(ctx, p, { period: p.period / p.speed, stride: p.stride, lift: 0.05, duty: 0.42, tip: 6, swingTip: 18, crouch: 0.075, bob: 0.009, sway: 0.008, yaw: 4, hunch: 1.25, lean: 12, forward: 0.035, look: -10 }, Bd);
      const beats = g.beats;
      beats.push({ bone: Bd.head, wiggle: { rotate: A([-2.5, 0, 0]), hz: 2 * g.hz, phase: 40, fade: 0 }, at: [0, D], note: 'steadies against the bob' });
      const pa = Math.min(p.amount, POSTURE_MAX);
      for (const e of ears(ctx)) {
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, -0.1, -1], 34 * pa), at: 0, note: 'pinned back' });
        beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(6)), hz: 2 * g.hz, phase: -80, fade: 0 }, at: [0, D] });
        for (const kk of kids(ctx, e)) beats.push({ bone: kk, wiggle: { rotate: turnE(ctx.dir(kk), [0, -1, 0], A(10)), hz: 2 * g.hz, phase: -140, fade: 0 }, at: [0, D] });
      }
      const limbs = [...g.limbs];
      if (chest) for (const L of arms(ctx)) {
        const paw = { at: `${chest}@0.55`, offset: [L.sx * 0.075 * s, -0.02 * s, 0.075 * s] }, ph = L.side === 'L' ? Math.PI : 0;
        limbs.push({ L, goal: (t, W) => {
          const a = TAU * g.hz * t + ph;
          return { p: v3add(on(ctx, W, paw), [0, A(0.012 * s) * Math.cos(a), A(0.04 * s) * Math.sin(a)]), pole: [L.sx * 0.5, -0.8, -0.5], endDir: norm([-L.sx * 0.2, -0.35, 1]) };
        } });
      }
      if (!ctx.baseClip) ctx.note(`scurry: in place; to travel, move the root forward at ${r4(g.speed)} m/s`);
      return compose(ctx, beats, limbs, { fps: 12 / g.P });
    },
  },

  pounce: {
    summary: 'Pounce: the anticipation coil (sinks low, butt back, arms swept back, eyes on the prey), a butt wiggle that builds, then it springs - arms swing through, toes push, the body stretches out along the leap with claws thrust forward and legs tucked - lands heel-first in a squash and recovers. Travels forward by distance (0 = jumps in place); the clip ends where it lands (the reply says how far).',
    params: {
      distance: { type: 'number', min: 0, desc: 'How far forward it lands, metres (default 0.45 x the model height; 0 = in place).' },
      height: { type: 'number', min: 0, desc: 'Jump apex above standing, metres (default 0.2 x the model height, a bit less in place).' },
      wiggles: { type: 'number', default: 4, min: 0, max: 12, desc: 'Butt wiggles before the spring (0 = none).' },
    },
    duration: 2.5,
    loop: false,
    example: { op: 'gesture', kind: 'pounce', distance: 0.5 },
    build(ctx, p) {
      if (p.into) fail(ctx, `pounce travels and ends where it lands, so it cannot layer into the looping clip '${p.into}'. Play it over that clip in a new clip instead: {op:"gesture", kind:"pounce", base:"${p.into}", name:"pounce"}.`);
      if (p.loop) ctx.note('pounce: a one-shot (it ends where it lands), so loop is ignored');
      ctx.loop = false;
      const Bd = body(ctx), head = Bd.head, hips = needHips(ctx, Bd, ' to jump with');
      const lg = legs(ctx);
      if (lg.length < 2) needLimb(ctx, 'leg', lg[0]?.side === 'L' ? 'R' : 'L', 'two legs to jump with');
      const D = ctx.D, A = ctx.A, s = ctx.size, k = D / 2.5, pa = Math.min(p.amount, POSTURE_MAX);
      const chest = Bd.chest !== hips ? Bd.chest : null, spine = Bd.spine !== hips && Bd.spine !== chest ? Bd.spine : null, neck = Bd.neck, jaw = ctx.find('jaw');
      const dist = p.distance ?? 0.45 * s, apex = p.height ?? A(s * (0.15 + 0.05 * Math.min(1, dist / (0.45 * s))));
      const tc = 0.42 * k, tw = 1.15 * k, tp = 1.32 * k, tl = tp + 0.42 * k, tq = tl + 0.13 * k, tr = D - 0.05 * k;
      const H = hunch(ctx, 0.9 * pa, Bd), hr = H[hips]?.rotate?.[0] ?? 0;
      const cy = -0.15 * s * pa, cz = -0.035 * s * pa, ext = 0.02 * s * pa, sq = -0.12 * s * pa, yL = sq * 0.45;
      // the hips path: coil, push, fly (pitching forward to stretch out, then back up for the landing), squash, recover
      const hipAt = (t) => {
        if (t <= tc) { const u = sm(t / tc); return [[0, cy * u, cz * u], (hr + 12 * pa) * u]; }
        if (t <= tw) return [[0, cy, cz], hr + 12 * pa];
        if (t <= tp) { const u = (t - tw) / (tp - tw), e = u * u; return [[0, cy + (ext - cy) * e, cz + (0.05 * s - cz) * e], hr + 12 * pa + 18 * pa * e]; }
        if (t <= tl) { const u = (t - tp) / (tl - tp), str = Math.sin(Math.PI * Math.min(1, u / 0.8)); return [[0, ext + apex * 4 * u * (1 - u) + (yL - ext) * u * u * u, 0.05 * s + dist * u], hr + 30 * pa - 22 * pa * u + 10 * pa * str]; }
        if (t <= tq) { const v = (t - tl) / (tq - tl), u = v * (2 - v) * 0.8 + v * v * v * 0.2; return [[0, yL + (sq - yL) * clamp(u, 0, 1), 0.05 * s + dist + (-0.03 * s) * v], hr + 8 * pa + 14 * pa * v]; }
        const u = sm((t - tq) / (tr - tq)); return [[0, sq * (1 - u), dist + 0.02 * s * (1 - u)], (hr + 22 * pa) * (1 - u)];
      };
      const beats = track(ctx, hips, (t) => { const [m, r] = hipAt(t); return { move: m, rotate: [r, 0, 0] }; }, 60);
      if (p.wiggles > 0) beats.push({ bone: hips, wiggle: { rotate: [0, A(16), A(5)], move: [A(0.012 * s), 0, 0], hz: p.wiggles / (tw - tc), grow: 3 / k, fade: 0.08 * k }, at: [tc, tw], note: 'butt wiggle' });
      // trunk: coiled, stretched forward along the leap, crunched on landing; the head keeps its eyes on the prey
      const key = (b, list) => { if (!b) return; for (const [t0, t1, r, ease] of list) beats.push({ bone: b, rotate: sc3(r, pa), at: [t0, t1], ease: ease || 'smooth' }); };
      const fl = tp + 0.12 * k; // the stretch peaks just after take-off
      key(spine, [[0, tc, [12, 0, 0]], [tw, tp, [2, 0, 0], 'in'], [tp, fl, [12, 0, 0], 'out'], [fl, tl - 0.06 * k, [6, 0, 0]], [tl - 0.06 * k, tq, [14, 0, 0], 'out'], [tq, tr, [0, 0, 0]]]);
      key(chest, [[0, tc, [14, 0, 0]], [tw, tp, [2, 0, 0], 'in'], [tp, fl, [16, 0, 0], 'out'], [fl, tl - 0.06 * k, [8, 0, 0]], [tl - 0.06 * k, tq, [16, 0, 0], 'out'], [tq, tr, [0, 0, 0]]]);
      key(neck, [[0, tc, [8, 0, 0]], [tw, tp, [0, 0, 0]], [tq, tr, [0, 0, 0]]]);
      key(head, [[0, tc, [-48, 0, 0]], [tw, tp, [-40, 0, 0]], [tp, fl, [-58, 0, 0], 'out'], [tl - 0.08 * k, tq, [-30, 0, 0], 'snap'], [tq + 0.1 * k, tr, [0, 0, 0]]]);
      key(jaw, [[tw, tp, [16, 0, 0], 'snap'], [tl, tq + 0.1 * k, [0, 0, 0]]]);
      beats.push({ bone: head, wiggle: { rotate: [A(1.5), A(1.5), 0], hz: 13, fade: 0.05 * k }, at: [tc, tw], note: 'trembling with focus' });
      for (const e of ears(ctx)) {
        key(e, [[0, tc, turnE(ctx.dir(e), [0, -0.2, -1], 36)], [tq, tr, [0, 0, 0]]]);
        beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(14)), hz: 8 / k, decay: 5 / k, fade: 0.02 * k }, at: [tl, Math.min(D, tl + 0.6 * k)] });
      }
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); key(sh, [[0, tc, [0, 0, S === 'L' ? 10 : -10]], [tw, tp, [0, 0, 0]], [tq, tr, [0, 0, 0]]]); }
      // feet: planted, toes push, tucked in the air, heel-first touch-down where it lands
      const limbs = [];
      for (const L of lg) {
        const ball0 = ctx.tail(L.end), ballEnd = add(ball0, [0, 0, dist]), hh = ctx.head(hips), a0 = sub(ctx.head(L.end), hh);
        const push = (t) => onBall(ctx, L, ball0, 40 * clamp((t - tw) / (tp - tw), 0, 1) ** 2);
        limbs.push({ L, goal: (t, W) => {
          const pole = [L.sx * 0.15, 0, 1];
          if (t <= tw) return { ...onBall(ctx, L, ball0, 0), pole };
          if (t <= tp) return { ...push(t), pole };
          if (t >= tl) return { ...onBall(ctx, L, ballEnd, 0), pole };
          const u = (t - tp) / (tl - tp), tuck = add(on(ctx, W, { at: `${hips}.head`, offset: a0 }), [0, 0.09 * s * pa * Math.sin(Math.PI * u), 0.03 * s]);
          const from = push(tp), to = onBall(ctx, L, ballEnd, 0);
          const pIn = lerp(from.p, tuck, sm(u / 0.35)), pt = u < 0.6 ? pIn : lerp(tuck, to.p, sm((u - 0.6) / 0.4));
          // the foot points (from the push's 40 deg) then flexes heel-down for the landing; the toes curl then flatten
          const fd = 40 * (1 - sm(u / 0.6)) - 14 * Math.sin(Math.PI * clamp((u - 0.55) / 0.45, 0, 1)), R = pitchQ(fd);
          // the toes curl down only as far as the ball's height off the floor allows (no toe through the floor at take-off)
          const ballY = add(pt, quatRotate(R, sub(ctx.tail(L.end), ctx.head(L.end))))[1], toeL = L.toe ? ctx.length(L.toe) : 0;
          const tmax = toeL > 1e-6 ? Math.asin(clamp((ballY - ctx.tail(L.toe)[1] - 0.002) / toeL, 0, 1)) / DEG : 90;
          return { p: pt, endRot: R, toe: pitchQ(Math.min(tmax, fd * Math.sin(Math.PI * Math.min(1, u / 0.85)))), pole, maxReach: Math.max(0.92, L.r0 / (L.L1 + L.L2) * (1 - sm(u / 0.3)) + 0.92 * sm(u / 0.3)) };
        } });
      }
      // arms: swept back in the coil, swing through with the push, claws thrust at the prey, catch the landing, hang
      for (const L of arms(ctx)) {
        const keys = [[0, null], [tc, [L.sx * 0.05, -0.2, -0.15], [L.sx * 0.1, -0.6, -1]], [tw - 0.08 * k, [L.sx * 0.05, -0.2, -0.17], [L.sx * 0.1, -0.6, -1]], [tp + 0.06 * k, [L.sx * 0.03, 0.06, 0.31], [0, 0.2, 1]], [tl, [L.sx * 0.05, -0.12, 0.27], [0, -0.3, 1]], [tq, [L.sx * 0.06, -0.24, 0.13], [0, -0.9, 0.4]], [tr, null]];
        const hang = dangle(ctx, L, { w: () => 1 });
        limbs.push({ L, goal: (t, W, B, Wat) => {
          let i = keys.findIndex((x) => x[0] > t); if (i < 0) i = keys.length - 1; if (i === 0) i = 1;
          const [t0, o0, d0] = keys[i - 1], [t1, o1, d1] = keys[i], u = sm((t - t0) / (t1 - t0)), S = W.get(L.up).p;
          const at = (o, d) => (o ? { p: add(S, sc3(o, s)), d } : (() => { const h = hang(t, W, B, Wat); return { p: h.p, d: h.endDir }; })());
          const a = at(o0, d0), b = at(o1, d1);
          const w = ctx.baseClip ? (o0 || o1 ? (o0 && o1 ? 1 : o0 ? 1 - u : u) : 0) : 1;
          return { p: lerp(a.p, b.p, u), w, pole: [L.sx * 0.6, -0.3, -0.7], endDir: dirLerp(a.d, b.d, u) };
        } });
      }
      if (dist > 1e-4) ctx.note(`pounce: ends ${r4(dist)} m forward of where it starts (the hips carry it, no root motion); move the root by that after the clip, or use distance:0 to jump in place`);
      return compose(ctx, beats, limbs, { loop: false, fps: 60 });
    },
  },

  tantrum: {
    summary: 'Tantrum: stomps left, right, left, right - the knee yanked up and the foot slammed down, the body jolting on every stamp - fists pounding the air in turn, head shaking no-no-no, mouth wide open in a wail, ears flapping. Loops.',
    params: { stomps: { type: 'number', default: 4, min: 2, max: 12, desc: 'Stamps per loop (rounded to an even number).' } },
    duration: (p) => 0.6 * (2 * Math.max(1, Math.round(p.stomps / 2))),
    loop: true,
    example: { op: 'gesture', kind: 'tantrum' },
    build(ctx, p) {
      const Bd = body(ctx), head = Bd.head, lg = legs(ctx);
      if (lg.length < 2) needLimb(ctx, 'leg', lg[0]?.side === 'L' ? 'R' : 'L', 'two legs to stomp');
      const n0 = 2 * Math.max(1, Math.round(p.stomps / 2)), k0 = fit(ctx, p, 0.6 * n0), D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      // a clip much longer or shorter than asked (duration, into) keeps the stamp tempo and changes the count
      const n = Math.abs(k0 * p.speed - 1) > 0.25 ? 2 * Math.max(1, Math.round((D * p.speed) / 1.2)) : n0, gap = D / n, g = gap / 0.6;
      const hips = Bd.hips, chest = Bd.chest !== hips ? Bd.chest : null, jaw = ctx.find('jaw');
      const H = hunch(ctx, 0.7 * pa, Bd), X = {};
      if (jaw) X[jaw] = { rotate: [20 * pa, 0, 0] };
      X[head] = { rotate: [-12 * pa, 0, 0] };
      const beats = pose(H, X, 0);
      const stomps = [];
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 'R' : 'L', sx = side === 'L' ? 1 : -1, ts = i * gap + 0.02 * g, t1 = ts + 0.24 * g, ti = ts + 0.32 * g;
        stomps.push({ side, ts, t1, ti });
        if (hips) {
          const hm = H[hips]?.move || [0, 0, 0], hrot = H[hips]?.rotate || [0, 0, 0];
          beats.push({ bone: hips, move: plus(hm, [-sx * A(0.018 * s), A(0.006 * s), 0]), rotate: plus(hrot, [0, 0, sx * A(4)]), at: [ts, t1 - 0.04 * g] });
          beats.push({ bone: hips, move: plus(hm, [-sx * A(0.006 * s), -A(0.03 * s), 0]), rotate: hrot, at: [ti - 0.02 * g, ti + 0.05 * g], ease: 'out', note: 'stamp' });
          beats.push({ bone: hips, move: hm, rotate: hrot, at: [ti + 0.05 * g, ti + 0.26 * g], ease: 'snap' });
        }
        if (chest) {
          beats.push({ bone: chest, rotate: plus(H[chest]?.rotate, [A(9), 0, sx * A(4)]), at: [ti - 0.02 * g, ti + 0.05 * g], ease: 'out' });
          beats.push({ bone: chest, rotate: H[chest]?.rotate || [0, 0, 0], at: [ti + 0.05 * g, ti + 0.26 * g], ease: 'snap' });
        }
      }
      beats.push({ bone: head, wiggle: { rotate: A([4, 20, 7]), hz: fitHz(3.2 / g, D), fade: 0 }, at: [0, D], note: 'no, no, no' });
      if (jaw) beats.push({ bone: jaw, wiggle: { rotate: A([7, 0, 0]), hz: fitHz(6 / g, D), fade: 0 }, at: [0, D], note: 'wailing' });
      for (const e of ears(ctx)) {
        beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(14)), hz: fitHz(1 / gap, D), phase: -60, fade: 0 }, at: [0, D] });
        for (const kk of kids(ctx, e)) beats.push({ bone: kk, wiggle: { rotate: turnE(ctx.dir(kk), [0, -1, 0], A(18)), hz: fitHz(1 / gap, D), phase: -120, fade: 0 }, at: [0, D] });
      }
      const limbs = [];
      for (const L of lg) {
        const mine = stomps.filter((x) => x.side === L.side);
        limbs.push({ L, goal: (t, W, B) => {
          let h = 0;
          for (const st of mine) {
            if (t > st.ts && t <= st.t1) h = sm((t - st.ts) / (st.t1 - st.ts - 0.04 * g));
            else if (t > st.t1 && t < st.ti) h = 1 - ((t - st.t1) / (st.ti - st.t1)) ** 2;
          }
          // from the base pose (a walk keeps stepping under the stamps), or the bind pose
          const ball0 = ctx.baseClip ? on(ctx, B, `${L.end}.tail`) : ctx.tail(L.end), q0 = ctx.baseClip ? B.get(L.end).q : I;
          return { ...onBall(ctx, L, add(ball0, [0, A(0.13 * s) * h, 0.035 * s * h]), -14 * h, q0, ctx.baseClip ? pitchAbout(q0, -14 * h) : pitchQ(-14 * h)), pole: [L.sx * 0.2, 0, 1] };
        } });
      }
      // fists: each arm comes down hard with its own side's stamp and rises slowly while the other one falls.
      // amount scales the swing about a fixed middle reach, so small amounts don't fold the arm and big ones don't lock it
      for (const L of arms(ctx)) {
        const tI = stomps.find((x) => x.side === L.side).ti, R = L.L1 + L.L2, ar = Math.min(p.amount, 1.25);
        const up = norm([L.sx * 0.22, 0.95, 0.3]), down = norm([L.sx * 0.3, -0.55, 0.9]), mid = norm(add(up, down)), rMid = 0.72 * R;
        const upP = add(sc3(mid, rMid), sc3(sub(sc3(up, 0.93 * R), sc3(mid, rMid)), ar)), dnP = add(sc3(mid, rMid), sc3(sub(sc3(down, 0.8 * R), sc3(mid, rMid)), ar));
        limbs.push({ L, goal: (t, W) => {
          const u = ((((t - tI) / (2 * gap)) % 1) + 1) % 1, kdown = u < 0.6 ? 1 - sm(u / 0.6) : ((u - 0.6) / 0.4) ** 2;
          const S = W.get(L.up).p;
          return { p: add(S, lerp(upP, dnP, kdown)), pole: [L.sx * 1, -0.3, -0.5], endDir: dirLerp([L.sx * 0.1, 0.5, 0.85], [L.sx * 0.1, -0.6, 0.8], kdown) };
        } });
      }
      return compose(ctx, beats, limbs, { fps: 60 });
    },
  },

  peek: {
    summary: 'Peek round a corner: a little dip, then a slow lean out to one side (hips shift, spine curls over, the head pokes out), two quick glances, a startled jerk when it sees something - and it ducks back fast and low and hides, trembling, before it dares stand up.',
    params: { side: { type: 'enum', enum: ['R', 'L'], default: 'R', desc: 'Which side to lean out to (the character\'s right or left).' } },
    duration: 3.2,
    loop: false,
    example: { op: 'gesture', kind: 'peek', side: 'L' },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck, hips } = Bd, chest = Bd.chest, spine = Bd.spine;
      const k = fit(ctx, p, 3.2), D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const r = p.side === 'R' ? 1 : -1, sx = -r; // +z roll leans to the right (-x)
      const H = hunch(ctx, 0.9 * pa, Bd);
      const T = (x) => x * k, P = (v) => sc3(v, pa);
      const beats = pose(H, { [head]: { rotate: [0, 0, -r * 4 * pa] }, ...(hips ? { [hips]: { move: [-sx * 0.012 * s * pa, -0.012 * s * pa, 0] } } : {}) }, [0, T(0.35)]);
      // lean out: slow and careful (posture: capped, so a big amount doesn't tip it over)
      const lean = {};
      if (hips) lean[hips] = { rotate: P([0, 0, r * 6]), move: P([sx * 0.045 * s, -0.02 * s, 0]) };
      if (spine && spine !== hips) lean[spine] = { rotate: P([4, -r * 6, r * 14]) };
      if (chest && chest !== spine) lean[chest] = { rotate: P([4, -r * 8, r * 16]) };
      if (neck) lean[neck] = { rotate: P([6, 0, -r * 8]) };
      lean[head] = { rotate: P([0, -r * 8, -r * 22]) };
      beats.push(...pose(H, lean, [T(0.35), T(1.05)]));
      // two quick glances, then something!
      const hl = plus(H[head]?.rotate, lean[head].rotate);
      beats.push({ bone: head, rotate: plus(hl, [A(4), r * A(-18), 0]), at: [T(1.15), T(1.22)], ease: 'snap' });
      beats.push({ bone: head, rotate: plus(hl, [A(2), r * A(14), 0]), at: [T(1.45), T(1.52)], ease: 'snap' });
      beats.push({ bone: head, rotate: plus(hl, [A(-14), 0, 0]), at: [T(1.72), T(1.78)], ease: 'out', note: 'startled' });
      for (const e of ears(ctx)) {
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, 1, 0.1], 30 * pa), at: [T(1.72), T(1.78)], ease: 'out', note: 'ears shoot up' });
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, -0.4, -1], 40 * pa), at: [T(1.86), T(2.04)], ease: 'snap', note: 'flat in fright' });
      }
      // duck back - fast, low, the other way - and hide
      const hide = {};
      if (hips) hide[hips] = { rotate: P([4, 0, -r * 3]), move: P([-sx * 0.02 * s, -0.06 * s, -0.01 * s]) };
      if (spine && spine !== hips) hide[spine] = { rotate: P([8, 0, -r * 4]) };
      if (chest && chest !== spine) hide[chest] = { rotate: P([10, 0, -r * 5]) };
      if (neck) hide[neck] = { rotate: P([4, 0, 0]) };
      hide[head] = { rotate: P([14, r * 10, 0]) };
      for (const sd of ['L', 'R']) { const sh = shoulder(ctx, sd); if (sh) hide[sh] = { rotate: [0, 0, (sd === 'L' ? 10 : -10) * pa] }; }
      beats.push(...pose(H, hide, [T(1.82), T(2.08)], 'snap'));
      beats.push({ bone: head, wiggle: { rotate: A([1.5, 2, 1]), hz: Math.min(14, 12 / k), fade: T(0.08) }, at: [T(2.1), T(2.6)], note: 'trembling' });
      beats.push(...backAll(touched(beats), [T(2.6), D]));
      // paws up by the chin, gripping (a touch behind the body: follow-through)
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      if (chest) for (const L of arms(ctx)) {
        const paw = { at: `${chest}.tail`, offset: [L.sx * 0.05 * s, -0.035 * s, 0.11 * s] };
        limbs.push({ L, goal: (t, W, B, Wat) => ({ p: on(ctx, Wat(t - T(0.03)), paw), w: env(t, T(0.05), T(0.6), T(2.65), D - T(0.03)), pole: [L.sx * 0.7, -0.7, -0.4], endDir: norm([L.sx * 0.05, -0.7, 0.7]) }) });
      }
      return compose(ctx, beats, limbs, { fps: 60 });
    },
  },

  gloat: {
    summary: 'Smug gloat: a little dip, then it puffs up - chest out, chin up, hands on hips with the elbows out - and does a smug hip shimmy with a bounce in the knees, head wobbling, and finishes with a snooty hmph, turning its nose up and away.',
    params: { shimmies: { type: 'number', default: 4, min: 1, max: 12, desc: 'Side-to-side hip wiggles.' } },
    duration: (p) => 1.7 + p.shimmies * 0.4,
    loop: false,
    example: { op: 'gesture', kind: 'gloat' },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck } = Bd, hips = needHips(ctx, Bd, ' to put the hands on'), chest = Bd.chest !== hips ? Bd.chest : null, spine = Bd.spine;
      const k = fit(ctx, p, 1.7 + p.shimmies * 0.4), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const jaw = ctx.find('jaw'), nose = ctx.find('nose');
      const t0 = T(0.28), t1 = T(0.62), tS = T(0.7), tE = D - T(1.0), tH = tE + T(0.05);
      const beats = [];
      beats.push({ bone: hips, move: [0, -0.025 * s * pa, 0], rotate: [4 * pa, 0, 0], at: [T(0.02), t0] });
      if (chest) beats.push({ bone: chest, rotate: [8 * pa, 0, 0], at: [T(0.02), t0] });
      // puffed up: chest out, chin up (snap = a proud little overshoot)
      const proud = {};
      proud[hips] = { rotate: [-6 * pa, 0, 0], move: [0, -0.012 * s * pa, 0.02 * s * pa] };
      if (spine && spine !== hips && spine !== chest) proud[spine] = { rotate: [-8 * pa, 0, 0] };
      if (chest) proud[chest] = { rotate: [-12 * pa, 0, 0] };
      if (neck) proud[neck] = { rotate: [-4 * pa, 0, 0] };
      proud[head] = { rotate: [-20 * pa, 0, 0] };
      for (const sd of ['L', 'R']) { const sh = shoulder(ctx, sd); if (sh) proud[sh] = { rotate: [0, (sd === 'L' ? 10 : -10) * pa, 0] }; }
      beats.push(...pose(proud, null, [t0, t1], 'snap'));
      const hz = p.shimmies / (tE - tS), f = T(0.15);
      beats.push({ bone: hips, wiggle: { rotate: [0, A(11), A(4)], move: [A(0.016 * s), 0, 0], hz, fade: f }, at: [tS, tE], note: 'shimmy' });
      beats.push({ bone: hips, wiggle: { move: [0, A(0.008 * s), 0], hz: 2 * hz, phase: 90, fade: f }, at: [tS, tE], note: 'bounce' });
      if (chest) beats.push({ bone: chest, wiggle: { rotate: [0, -A(8), -A(4)], hz, phase: -30, fade: f }, at: [tS, tE] });
      beats.push({ bone: head, wiggle: { rotate: [0, A(6), A(9)], hz, phase: -80, fade: f }, at: [tS, tE], note: 'smug wobble' });
      for (const e of ears(ctx)) beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, 1, 0], A(8)), hz, phase: -120, fade: f }, at: [tS, tE] });
      // hmph: nose up and away
      beats.push({ bone: head, rotate: plus(proud[head].rotate, [A(-10), A(28), A(-8)]), at: [tH, tH + T(0.16)], ease: 'snap', note: 'hmph' });
      if (nose) beats.push({ bone: nose, rotate: [A(-12), 0, 0], at: [tH, tH + T(0.12)], ease: 'snap' });
      if (jaw) beats.push({ bone: jaw, rotate: [A(-2), 0, 0], at: [tH, tH + T(0.12)] });
      beats.push(...backAll(touched(beats), [D - T(0.55), D]));
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      for (const L of arms(ctx)) {
        const hip = { at: `${hips}.tail`, offset: [L.sx * 0.108 * s, 0.005 * s, -0.004 * s] };
        limbs.push({ L, goal: (t, W) => ({ p: on(ctx, W, hip), w: env(t, T(0.15), t1 + T(0.05), D - T(0.6), D - T(0.05)), pole: [L.sx * 1, 0.25, -0.3], endDir: norm(norm(quatRotate(W.get(hips).q, [-L.sx * 0.3, -0.75, 0.6]))) }) });
      }
      return compose(ctx, beats, limbs, { fps: hz * 10 });
    },
  },

  itch: {
    summary: 'Scratches an itch with a hand - behind the ear (the head leans into it and the other foot thumps like a dog), on the butt (looking back over the shoulder), or the belly (leaning back, content) - fast little scratches, then a satisfied shake.',
    params: {
      where: { type: 'enum', enum: ['head', 'butt', 'belly'], default: 'head', desc: 'What gets scratched.' },
      side: { type: 'enum', enum: ['R', 'L'], default: 'R', desc: 'Which hand scratches.' },
    },
    duration: 2.8,
    loop: false,
    example: { op: 'gesture', kind: 'itch', where: 'butt' },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck } = Bd;
      const L = needLimb(ctx, 'arm', p.side, `a ${p.side} arm to scratch with`), other = limb(ctx, 'arm', p.side === 'R' ? 'L' : 'R');
      const hips = p.where === 'butt' ? needHips(ctx, Bd, ' to scratch') : Bd.hips, chest = needChest(ctx, Bd, 'to scratch near'), spine = Bd.spine !== hips ? Bd.spine : null;
      const k = fit(ctx, p, 2.8), D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX), jaw = ctx.find('jaw');
      const r = p.side === 'R' ? 1 : -1, sx = L.sx, T = (x) => x * k, ts0 = T(0.6), ts1 = T(2.05), hz = Math.min(9, 7 / k);
      const H = hunch(ctx, (p.where === 'butt' ? 1.1 : p.where === 'belly' ? 0.3 : 0.8) * pa, Bd), X = {}, P = (v) => sc3(v, pa);
      if (p.where === 'head') {
        X[head] = { rotate: P([8, -sx * 6, r * 20]) };
        if (neck) X[neck] = { rotate: P([0, 0, r * 6]) };
        if (jaw) X[jaw] = { rotate: P([8, 0, 0]) };
      } else if (p.where === 'butt') {
        X[head] = { rotate: P([-6, sx * 40, 0]) };
        if (chest !== hips) X[chest] = { rotate: P([6, sx * 14, 0]) };
        X[hips] = { rotate: P([6, 0, 0]), move: P([0, 0, -0.02 * s]) };
      } else {
        if (chest !== hips) X[chest] = { rotate: P([-12, 0, 0]) };
        if (spine && spine !== chest) X[spine] = { rotate: P([-6, 0, 0]) };
        X[head] = { rotate: P([-12, 0, 0]) };
        if (jaw) X[jaw] = { rotate: P([14, 0, 0]) };
        if (hips) X[hips] = { move: P([0, 0, 0.015 * s]) };
      }
      const beats = pose(H, X, [T(0.1), T(0.55)]);
      // scratching jiggles the body a little, and a satisfied shake at the end
      beats.push({ bone: head, wiggle: { rotate: A([1.5, 1.5, 2.5]), hz, fade: T(0.1) }, at: [ts0, ts1] });
      if (p.where === 'head') for (const e of ears(ctx)) if ((ctx.head(e)[0] >= 0) === (sx > 0)) beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(9)), hz, fade: T(0.1) }, at: [ts0, ts1] });
      beats.push({ bone: head, wiggle: { rotate: A([0, 12, 8]), hz: Math.min(10, 6 / k), decay: 4 / k, fade: T(0.03) }, at: [T(2.15), T(2.6)], note: 'satisfied shake' });
      beats.push(...backAll(touched(beats), [T(2.15), D]));
      const spot = p.where === 'head' ? { at: `${head}.head`, offset: [sx * 0.075 * s, 0.085 * s, -0.035 * s] }
        : p.where === 'butt' ? { at: `${hips}.head`, offset: [sx * 0.06 * s, -0.015 * s, -0.095 * s] }
        : { at: `${spine || chest}.mid`, offset: [sx * 0.02 * s, -0.015 * s, 0.1 * s] };
      const sw = (t) => env(t, ts0 - T(0.1), ts0 + T(0.1), ts1 - T(0.1), ts1);
      // the hand travels to the spot and back on a slow ease; its turn blends from the hanging hand to the scratch
      const reach = (t) => env(t, T(0.1), T(0.7), T(2.1), T(2.72));
      const limbs = [];
      for (const lg of legs(ctx)) {
        const thump = p.where === 'head' && lg.side !== L.side;
        limbs.push({ L: lg, goal: thump ? (t) => ({ ...onHeel(ctx, lg, -22 * sw(t) * Math.max(0, Math.sin(TAU * (3.5 / k) * (t - ts0))) ** 0.7), pole: [lg.sx * 0.12, 0, 1] }) : plant(lg) });
      }
      limbs.push({ L, goal: (t, W, B) => {
        const ph = TAU * hz * t, sc = sw(t), at = on(ctx, W, spot);
        const jig = p.where === 'butt' ? [0, 0.02 * s * Math.sin(ph), 0] : [0, 0.012 * s * Math.sin(ph), 0.01 * s * Math.cos(ph)];
        const pole = p.where === 'head' ? [sx * 1, 0.2, 0.45] : p.where === 'butt' ? [sx * 1, 0, 0.2] : [sx * 1, -0.6, -0.3];
        // the wrist stays in line with the forearm: the fingertips dig in where the forearm points (behind the ear,
        // down the butt, into the belly), so the hand never folds back on itself
        return { p: add(at, sc3(jig, sc * p.amount)), w: reach(t), pole };
      } });
      if (other) limbs.push({ L: other, goal: dangle(ctx, other, { w: ctx.baseClip ? null : (t) => env(t, 0.02, T(0.5), T(2.3), D - 0.02) }) });
      return compose(ctx, beats, limbs, { fps: hz * 10 });
    },
  },

  fidget: {
    summary: 'Restless goblin idle: shifting weight from foot to foot, a foot tapping, hands fiddling and wringing in front of the belly, quick suspicious glances over each shoulder, an ear twitch. Never still. Loops; another seed gives other glances.',
    params: { glances: { type: 'number', default: 2, min: 0, max: 8, desc: 'Glances per loop.' } },
    duration: 4,
    loop: true,
    example: { op: 'gesture', kind: 'fidget', seed: 2 },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck, hips } = Bd, chest = Bd.chest !== hips ? Bd.chest : null;
      const k = fit(ctx, p, 4), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const H = hunch(ctx, 0.75 * pa, Bd), base = (b) => H[b]?.rotate || [0, 0, 0];
      const beats = ctx.loop ? pose(H, null, 0) : pose(H, null, [0, T(0.3)]);
      const fade = ctx.loop ? 0 : T(0.3), sway = fitHz(0.5 / k, D);
      if (hips) beats.push({ bone: hips, wiggle: { move: [A(0.016 * s), A(0.004 * s), 0], rotate: [0, A(4), A(-3)], hz: sway, fade }, at: [0, D], note: 'weight shift' });
      if (chest) beats.push({ bone: chest, wiggle: { rotate: [A(1.5), A(-4), A(3)], hz: sway, phase: -30, fade }, at: [0, D] });
      beats.push({ bone: head, wiggle: { rotate: [A(2), 0, A(-3)], hz: sway, phase: -60, fade }, at: [0, D] });
      // glances over a shoulder: snap there, hold, snap back
      for (let i = 0; i < p.glances; i++) {
        const t = T(0.4) + (i + 0.15 * ctx.rand(`g${i}`)) * ((D - T(1.1)) / Math.max(1, p.glances)), side = (i + (ctx.rand('side') > 0 ? 1 : 0)) % 2 ? 1 : -1;
        const look = plus(base(head), [A(-4), side * A(38 + 8 * ctx.rand(`a${i}`)), side * A(-6)]);
        beats.push({ bone: head, rotate: look, at: [t, t + T(0.09)], ease: 'snap' });
        if (neck) beats.push({ bone: neck, rotate: plus(base(neck), [0, side * A(10), 0]), at: [t, t + T(0.12)], ease: 'snap' });
        beats.push({ bone: head, rotate: base(head), at: [t + T(0.45), t + T(0.62)], ease: 'snap' });
        if (neck) beats.push({ bone: neck, rotate: base(neck), at: [t + T(0.45), t + T(0.65)] });
        for (const e of ears(ctx)) if ((ctx.head(e)[0] >= 0) === (side > 0)) {
          beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, 0.2, -1], A(25)), at: [t + T(0.02), t + T(0.08)], ease: 'out', note: 'ear turns to listen' });
          beats.push({ bone: e, rotate: [0, 0, 0], at: [t + T(0.45), t + T(0.7)], ease: 'snap' });
        }
      }
      if (!ctx.loop) beats.push(...backAll(touched(beats), [D - T(0.35), D]));
      // the right foot taps three times while the weight is on the left (all inside the loop: no tap across the seam)
      const tapT = T(2.48), taps = 3, tapHz = 3.2 / k;
      const limbs = legs(ctx).map((L) => (L.side === 'R'
        ? { L, goal: (t, W, B) => { const u = t - tapT, on1 = u > 0 && u < taps / tapHz ? Math.sin(Math.PI * tapHz * u) ** 2 : 0; return ctx.baseClip && !on1 ? { p: B.get(L.end).p, endRot: B.get(L.end).q } : { ...onHeel(ctx, L, -A(20) * on1), pole: [L.sx * 0.12, 0, 1] }; } }
        : { L, goal: plant(L) }));
      // hands fiddle: they meet low in front and wring, never quite the same twice
      if (chest || Bd.spine) {
        const C = { at: `${Bd.spine || chest}.head`, offset: [0, -0.01 * s, 0.12 * s] }, wr = fitHz(1.6 / k, D), wb = fitHz(0.75 / k, D);
        for (const L of arms(ctx)) limbs.push({ L, goal: (t, W) => {
          const a = TAU * wr * t, b = TAU * wb * t;
          const rr = [L.sx * 0.008 * s * Math.sin(b), L.sx * 0.012 * s * Math.sin(a), 0.014 * s * Math.cos(a + L.sx) + 0.006 * s * Math.sin(2 * b)];
          return { p: v3add(on(ctx, W, C), [L.sx * 0.05 * s, 0.01 * s, -0.01 * s], sc3(rr, p.amount)), w: ctx.loop ? 1 : env(t, 0, T(0.5), D - T(0.5), D - 0.02), pole: [L.sx * 0.8, -0.8, -0.3], endDir: norm(norm([-L.sx * 0.45, -0.1, 0.9])) };
        } });
      }
      return compose(ctx, beats, limbs, { fps: tapHz * 12 });
    },
  },

  cower: {
    summary: 'Cower: flinches at a fright (ears shoot up), then shrinks into a ball - knees bent, back hunched, head tucked, both hands clamped over the top of the head, ears flat - trembling; peeks out from under a hand, squeaks back into hiding, and slowly uncurls.',
    params: { peeks: { type: 'number', default: 1, min: 0, max: 4, desc: 'Peeks out from under a hand before uncurling.' } },
    duration: (p) => 2.4 + 0.8 * p.peeks,
    loop: false,
    example: { op: 'gesture', kind: 'cower' },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck, hips } = Bd, chest = Bd.chest !== hips ? Bd.chest : null, spine = Bd.spine !== hips && Bd.spine !== chest ? Bd.spine : null;
      const own = 2.4 + 0.8 * p.peeks, k = fit(ctx, p, own), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX), P = (v) => sc3(v, pa);
      const jaw = ctx.find('jaw'), tOut = D - T(0.75);
      const beats = [];
      // the flinch: a jolt up and back, shoulders up round the ears, ears shoot up
      const fl = {};
      if (hips) fl[hips] = { rotate: P([-4, 0, 0]), move: P([0, -0.008 * s, -0.015 * s]) };
      if (chest) fl[chest] = { rotate: P([-10, 0, 0]) };
      fl[head] = { rotate: P([-14, 0, 0]) };
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); if (sh) fl[sh] = { rotate: [0, 0, (S === 'L' ? 16 : -16) * pa] }; }
      if (jaw) fl[jaw] = { rotate: P([14, 0, 0]) };
      beats.push(...pose(fl, null, [0, T(0.1)], 'out'));
      for (const e of ears(ctx)) beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, 1, 0.1], 30 * pa), at: [0, T(0.08)], ease: 'out', note: 'ears shoot up' });
      // the shrink: deep crouch, curled over, head tucked, ears flat
      const H = hunch(ctx, 0.85 * pa, Bd), cw = {};
      if (hips) cw[hips] = { rotate: P([-4, 0, 0]), move: P([0, -0.09 * s, -0.025 * s]) };
      if (spine) cw[spine] = { rotate: P([4, 0, 0]) };
      if (chest) cw[chest] = { rotate: P([6, 0, 0]) };
      if (neck) cw[neck] = { rotate: P([6, 0, 0]) };
      cw[head] = { rotate: P([48, 0, 0]) };
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); if (sh) cw[sh] = { rotate: [0, 0, (S === 'L' ? 8 : -8) * pa] }; }
      if (jaw) cw[jaw] = { rotate: P([-2, 0, 0]) };
      beats.push(...pose(H, cw, [T(0.12), T(0.42)], 'snap'));
      for (const e of ears(ctx)) {
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, -1, -0.5], 48 * pa), at: [T(0.14), T(0.34)], ease: 'snap', note: 'ears flat' });
        for (const kk of kids(ctx, e)) beats.push({ bone: kk, rotate: turnE(ctx.dir(kk), [0, -1, 0], 20 * pa), at: [T(0.16), T(0.4)], ease: 'snap' });
      }
      const hd = plus(H[head]?.rotate, cw[head].rotate), peeks = [];
      // peeks: the head comes up a little and turns, one hand slides down to the brow, a look, then back into hiding
      for (let i = 0; i < p.peeks; i++) {
        const tp = T(0.95 + 0.8 * i), side = (i + (ctx.rand('pk') > 0 ? 0 : 1)) % 2 ? 'L' : 'R', y = side === 'R' ? -1 : 1;
        peeks.push({ tp, side });
        beats.push({ bone: head, rotate: plus(hd, P([-34, y * 14, -y * 6])), at: [tp, tp + T(0.22)], note: 'peeks out' });
        beats.push({ bone: head, rotate: plus(hd, P([-30, -y * 8, -y * 6])), at: [tp + T(0.32), tp + T(0.4)], ease: 'snap' });
        beats.push({ bone: head, rotate: hd, at: [tp + T(0.48), tp + T(0.58)], ease: 'snap', note: 'back into hiding' });
      }
      // the tremble: fast and nervous over the whole hiding, a little stronger when a peek ends
      const tz = Math.min(14, 11 / k);
      for (const [b, amp] of [[head, [1.6, 1.6, 1.2]], [chest, [1.2, 0, 1]], [hips, [0.8, 0, 0.8]]]) if (b) beats.push({ bone: b, wiggle: { rotate: A(amp), hz: tz, noise: true, fade: T(0.1) }, at: [T(0.4), tOut], note: b === head ? 'trembling' : undefined });
      for (const S of ['L', 'R']) { const sh = shoulder(ctx, S); if (sh) beats.push({ bone: sh, wiggle: { rotate: A([0, 0, 2]), hz: tz, noise: true, fade: T(0.1) }, at: [T(0.4), tOut] }); }
      beats.push(...backAll(touched(beats), [tOut, D]));
      // hands clamped over the top of the head (elbows forward, framing the face); a peek pulls one down to the brow
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      for (const L of arms(ctx)) {
        const top = { at: `${head}.tail`, offset: [L.sx * 0.05 * s, -0.02 * s, 0.025 * s] }, brow = { at: `${head}@0.62`, offset: [L.sx * 0.035 * s, 0, 0.1 * s] };
        const mine = peeks.filter((x) => x.side === L.side);
        limbs.push({ L, goal: (t, W) => {
          let pk = 0; for (const x of mine) pk = Math.max(pk, env(t, x.tp, x.tp + T(0.2), x.tp + T(0.42), x.tp + T(0.56)));
          const hq = W.get(head).q, p0 = lerp(on(ctx, W, top), on(ctx, W, brow), pk);
          const dir = dirLerp(quatRotate(hq, [-L.sx * 0.85, -0.3, -0.25]), quatRotate(hq, [-L.sx * 0.25, 1, 0.15]), pk);
          return { p: p0, w: env(t, T(0.04), T(0.34), tOut, D - T(0.1)), pole: [L.sx * 0.5, 1, 0.2], endDir: norm(dir) };
        } });
      }
      return compose(ctx, beats, limbs, { fps: 60 });
    },
  },

  victory_jig: {
    summary: 'Victory jig: a hopping goblin dance - bouncing on one foot while the other knee pumps up, swapping every hop, a fist punching the sky on the opposite side while the other elbow flaps, the head bobbing, mouth open in a grin, ears flapping. Loops.',
    params: { hops: { type: 'number', default: 8, min: 2, max: 24, desc: 'Hops per loop (rounded to an even number).' } },
    duration: (p) => 0.3 * (2 * Math.max(1, Math.round(p.hops / 2))),
    loop: true,
    example: { op: 'gesture', kind: 'victory_jig' },
    build(ctx, p) {
      const Bd = body(ctx), { head, hips } = Bd, chest = Bd.chest !== hips ? Bd.chest : null, lg = legs(ctx);
      if (lg.length < 2) needLimb(ctx, 'leg', lg[0]?.side === 'L' ? 'R' : 'L', 'two legs to dance on');
      const n0 = 2 * Math.max(1, Math.round(p.hops / 2)), k0 = fit(ctx, p, 0.3 * n0), D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX);
      const n = Math.abs(k0 * p.speed - 1) > 0.25 ? 2 * Math.max(1, Math.round((D * p.speed) / 0.6)) : n0, step = D / n, hz = 1 / step, jaw = ctx.find('jaw');
      const H = hunch(ctx, 0.45 * pa, Bd), X = { [head]: { rotate: [-6 * pa, 0, 0] } };
      if (jaw) X[jaw] = { rotate: [16 * pa, 0, 0] };
      const beats = pose(H, X, 0);
      // the hop: up at mid-step, a squash at each landing (step start); the hips sway over the standing foot
      if (hips) {
        beats.push({ bone: hips, wiggle: { move: [0, A(0.022 * s), 0], hz, phase: phaseDeg(step / 2, hz), fade: 0 }, at: [0, D], note: 'hops' });
        beats.push({ bone: hips, wiggle: { move: [A(0.018 * s), 0, 0], rotate: [0, A(8), A(-5)], hz: hz / 2, phase: phaseDeg(step / 2, hz / 2), fade: 0 }, at: [0, D] });
      }
      if (chest) beats.push({ bone: chest, wiggle: { rotate: [A(3), A(-10), A(6)], hz: hz / 2, phase: phaseDeg(step / 2, hz / 2) - 25, fade: 0 }, at: [0, D] });
      beats.push({ bone: head, wiggle: { rotate: [A(7), 0, 0], hz, phase: phaseDeg(step / 2, hz) - 70, fade: 0 }, at: [0, D], note: 'bob' });
      beats.push({ bone: head, wiggle: { rotate: [0, A(6), A(-9)], hz: hz / 2, phase: phaseDeg(step / 2, hz / 2) - 60, fade: 0 }, at: [0, D] });
      if (jaw) beats.push({ bone: jaw, wiggle: { rotate: [A(5), 0, 0], hz, phase: -40, fade: 0 }, at: [0, D] });
      for (const e of ears(ctx)) {
        beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(16)), hz, phase: phaseDeg(step / 2, hz) - 120, fade: 0 }, at: [0, D] });
        for (const kk of kids(ctx, e)) beats.push({ bone: kk, wiggle: { rotate: turnE(ctx.dir(kk), [0, -1, 0], A(20)), hz, phase: phaseDeg(step / 2, hz) - 180, fade: 0 }, at: [0, D] });
      }
      // legs: on even steps the left knee pumps up while the right foot hops on its ball; then they swap
      const limbs = [];
      for (const L of lg) {
        const ball0 = ctx.tail(L.end), mine = L.side === 'L' ? 0 : 1;
        limbs.push({ L, goal: (t) => {
          const i = Math.floor(t / step), u = t / step - i, up = Math.sin(Math.PI * u);
          if (((i % 2) + 2) % 2 === mine) {
            const kn = Math.sin(Math.PI * u) ** 1.5;
            return { ...onBall(ctx, L, add(ball0, [L.sx * 0.01 * s * kn, A(0.15 * s) * kn, 0.05 * s * kn]), 26 * kn, I, slerp(I, pitchQ(26 * kn), kn)), pole: [L.sx * 0.25, 0, 1] };
          }
          return { ...onBall(ctx, L, ball0, 14 * up * pa), pole: [L.sx * 0.12, 0, 1] };
        } });
      }
      // arms: the fist opposite the raised knee punches up (with a little pump), the other elbow flaps at the side
      for (const L of arms(ctx)) {
        const R = L.L1 + L.L2, upP = sc3(norm([L.sx * 0.2, 1, 0.25]), 0.9 * R), flap = sc3(norm([L.sx * 0.55, -0.5, 0.45]), 0.62 * R);
        const mine = L.side === 'L' ? 1 : 0; // the left fist is up while the right knee is
        limbs.push({ L, goal: (t, W) => {
          const c = sm(sm(0.5 - 0.5 * Math.cos(TAU * (hz / 2) * (t - step / 2) + (mine ? 0 : Math.PI)))), pump = Math.sin(TAU * hz * t) * 0.04 * R * c * p.amount;
          const S = W.get(L.up).p, o = lerp(flap, upP, c);
          return { p: add(S, add(o, [0, pump, 0])), pole: [L.sx, 0.3 - 0.5 * c, -0.35], endDir: dirLerp([L.sx * 0.4, -0.6, 0.6], [0, 1, 0.2], c) };
        } });
      }
      return compose(ctx, beats, limbs, { fps: hz * 12 });
    },
  },

  grovel: {
    summary: 'Grovel to the boss: crouched low and bent over, hands wringing in front of the chest, it bobs in quick obsequious bows - down, a nervous double-nod, back up a little - eyes always up on the master, ears drooping. Yes master, yes. Loops.',
    params: { bows: { type: 'number', default: 3, min: 1, max: 10, desc: 'Bows per loop.' } },
    duration: (p) => 1.1 * p.bows,
    loop: true,
    example: { op: 'gesture', kind: 'grovel' },
    build(ctx, p) {
      const Bd = body(ctx), { head, neck, hips } = Bd, chest = Bd.chest !== hips ? Bd.chest : null, spine = Bd.spine !== hips && Bd.spine !== chest ? Bd.spine : null;
      const k = fit(ctx, p, 1.1 * p.bows), T = (x) => x * k, D = ctx.D, A = ctx.A, s = ctx.size, pa = Math.min(p.amount, POSTURE_MAX), P = (v) => sc3(v, pa);
      const H = hunch(ctx, 1.1 * pa, Bd), X = {};
      if (hips) X[hips] = { rotate: P([8, 0, 0]), move: P([0, -0.04 * s, -0.02 * s]) };
      if (chest) X[chest] = { rotate: P([8, 0, 0]) };
      X[head] = { rotate: P([-14, 0, 0]) }; // eyes up on the master
      const base = (b) => ({ rotate: plus(H[b]?.rotate, X[b]?.rotate), move: plus(H[b]?.move, X[b]?.move) });
      const beats = pose(H, X, 0);
      // each bow: dip down fast, two nervous little nods at the bottom, come back up with a springy overshoot
      const gap = D / p.bows;
      for (let i = 0; i < p.bows; i++) {
        const t = i * gap + T(0.05) + ctx.rand(`b${i}`) * T(0.04), d = 1 + 0.25 * ctx.rand(`d${i}`);
        const bow = (b, add2) => b && beats.push({ bone: b, rotate: plus(base(b).rotate, sc3(add2, d * p.amount)), ...(b === hips ? { move: base(b).move } : {}), at: [t, t + T(0.2)], ease: 'out' }, { bone: b, rotate: base(b).rotate, ...(b === hips ? { move: base(b).move } : {}), at: [t + T(0.55), t + T(0.85)], ease: 'snap' });
        bow(hips, [8, 0, 0]); bow(spine, [10, 0, 0]); bow(chest, [14, 0, 0]); bow(neck, [4, 0, 0]);
        beats.push({ bone: head, rotate: plus(base(head).rotate, [A(-22 * d), 0, 0]), at: [t, t + T(0.2)], ease: 'out', note: 'keeps looking up' });
        beats.push({ bone: head, wiggle: { rotate: A([7, 0, 0]), hz: Math.min(10, 6 / k), fade: T(0.04) }, at: [t + T(0.2), t + T(0.55)], note: 'yes, yes' });
        beats.push({ bone: head, rotate: base(head).rotate, at: [t + T(0.55), t + T(0.85)], ease: 'snap' });
      }
      for (const e of ears(ctx)) {
        beats.push({ bone: e, rotate: turnE(ctx.dir(e), [0, -1, -0.2], 30 * pa), at: 0, note: 'ears drooping' });
        beats.push({ bone: e, wiggle: { rotate: turnE(ctx.dir(e), [0, -1, 0], A(6)), hz: fitHz(p.bows / D, D), phase: -90, fade: 0 }, at: [0, D] });
      }
      // hands: wringing in front of the chest, carried down with every bow
      const limbs = legs(ctx).map((L) => ({ L, goal: plant(L) }));
      if (chest) {
        const C = { at: `${chest}@0.45`, offset: [0, 0, 0.12 * s] }, wr = fitHz(2.2 / k, D);
        for (const L of arms(ctx)) limbs.push({ L, goal: (t, W) => {
          const a = TAU * wr * t, rr = [0, L.sx * 0.012 * s * Math.sin(a), L.sx * 0.016 * s * Math.cos(a)];
          return { p: v3add(on(ctx, W, C), [L.sx * 0.024 * s, 0, -0.02 * s], sc3(rr, p.amount)), pole: [L.sx * 0.9, -0.8, -0.3], endDir: quatRotate(turn([0, 0, 1], quatRotate(W.get(chest).q, [0, 0, 1])), norm([-L.sx * 0.35, 0.35, 0.85])) };
        } });
      }
      return compose(ctx, beats, limbs, { fps: (2.2 / k) * 12 });
    },
  },
};
export const _goblin = { euler, frame, frameRot, twoBone, solveLimb, turn, compose, limb, hunch, body, env, sm, reachClamp, gait };
