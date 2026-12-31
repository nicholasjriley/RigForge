// How add_person bodies move (clips with `motion: 2`): idle, stroll, walk, run and turn, worked out from the feet up on this
// body's own joints, whatever its size or species; hands that go slack when the arm hangs; and the life of the parts only some
// bodies have (tails, ears, trunks, tentacles, wings, antennae, snakes, long hair, loose cloth, a second pair of arms).
// Everything is evaluated at any t and closes on its own loop, so nothing is stored in the doc but the clip's few words.
// Clips without `motion: 2` keep core/anim.js proceduralFn, so saved docs replay exactly.
import { add, sub, scale, dot, cross, norm, len, clamp, quatMul, quatRotate, quatInv, quatAxisAngle, DEG } from '../math.js';

const TAU = Math.PI * 2, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], sin = Math.sin, cos = Math.cos;
const sm = (u) => { const x = clamp(u, 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, t) => a + (b - a) * t;
const turn = (x = 0, y = 0, z = 0) => quatMul(quatMul(quatAxisAngle(Y, y * DEG), quatAxisAngle(X, x * DEG)), quatAxisAngle(Z, z * DEG)); // degrees: pitch (+ forward), yaw (+ to its left), roll
const herm = (a, b, ma, mb, t) => { const u = t * t, w = u * t; return (2 * w - 3 * u + 1) * a + (w - 2 * u + t) * ma + (3 * u - 2 * w) * b + (w - u) * mb; };
// the turn whose y axis is `y` and whose x axis is as near `x` as it can be
function frame(y, x) {
  const b = norm(y), a = norm(sub(x, scale(b, dot(x, b)))), c = cross(a, b), t = a[0] + b[1] + c[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4]; }
  if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; return [s / 4, (b[0] + a[1]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s]; }
  if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; return [(b[0] + a[1]) / s, s / 4, (c[1] + b[2]) / s, (c[0] - a[2]) / s]; }
  const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2; return [(c[0] + a[2]) / s, (c[1] + b[2]) / s, s / 4, (a[1] - b[0]) / s];
}
function arc(a, b) { const d = dot(a, b); if (d < -0.99999) { const ax = norm(Math.abs(a[0]) < 0.8 ? cross(a, X) : cross(a, Y)); return [...ax, 0]; } const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q); return q.map((v) => v / l); }

// Lengths in legs (hip to ankle), angles in degrees. stride: ground covered by one cycle; duty: the share of it a foot is down.
export const GAITS = {
  turn: { stride: 0, duty: 0.6, T: 0.52, lift: 0.13, heel: 14, toe: 0, bob: 0.015, yaw: 0, roll: 2, sway: 0.03, arm: 7, elbow: 14, bend: 4, lean: 0, twist: 2, nod: 0 },
  stroll: { stride: 1.22, duty: 0.62, T: 1.18, lift: 0.1, heel: 34, toe: 14, bob: 0.03, yaw: 5, roll: 3, sway: 0.045, arm: 17, elbow: 13, bend: 9, lean: 1, twist: 6, nod: 1.2 },
  walk: { stride: 1.62, duty: 0.57, T: 1, lift: 0.15, heel: 46, toe: 20, bob: 0.045, yaw: 9, roll: 4, sway: 0.035, arm: 26, elbow: 16, bend: 15, lean: 3, twist: 10, nod: 1.6 },
  run: { stride: 2.15, duty: 0.35, T: 0.68, lift: 0.26, heel: 58, toe: 8, bob: 0.075, yaw: 10, roll: 4, sway: 0.02, arm: 40, elbow: 68, bend: 22, lean: 8, twist: 13, nod: 2, run: true },
};
// Who walks how. Numbers multiply the ones above, except wide (width of the track, 1 = as bound), lean and out (degrees the
// toes turn out), which are added or set; T multiplies the time of a cycle.
export const WAYS = {
  easy: { about: 'anybody' },
  child: { about: 'bouncy, quick', stride: 1.06, lift: 1.5, bob: 1.6, arm: 1.2, bend: 1.3, roll: 1.2, nod: 1.6, wide: 0.8 },
  brisk: { about: 'upright, an officer', stride: 1.07, lift: 0.95, bob: 0.8, elbow: 0.6, roll: 0.5, sway: 0.5, nod: 0.5, lean: -2, wide: 0.72, out: 5 },
  spring: { about: 'young, light on the feet', stride: 1.02, lift: 1.45, bob: 1.5, arm: 1.15, bend: 1.3, wide: 0.75 },
  narrow: { about: 'one foot nearly before the other', stride: 0.88, lift: 0.85, bob: 0.9, arm: 0.8, roll: 1.3, sway: 1.1, wide: 0.6, out: 4 },
  gentle: { about: 'old, careful', stride: 0.76, lift: 0.75, bob: 0.7, heel: 0.75, arm: 0.55, elbow: 1.7, bend: 0.6, twist: 0.7, lean: 4, wide: 0.85, out: 10, T: 1.12 },
  stout: { about: 'broad, rolling', stride: 0.95, lift: 0.95, bob: 1.1, arm: 0.95, roll: 1.8, sway: 1.7, twist: 1.2, lean: -1, wide: 1, out: 13 },
  smooth: { about: 'gliding, a butler', stride: 1.08, lift: 0.8, bob: 0.5, arm: 0.6, roll: 0.6, sway: 0.6, nod: 0.3, lean: -1, wide: 0.6, out: 6 },
  heavy: { about: 'a big beast, an ogre', stride: 0.86, lift: 0.8, heel: 0.7, toe: 0.7, bob: 1.5, yaw: 1.2, roll: 1.7, sway: 1.8, arm: 0.8, bend: 0.8, twist: 1.3, nod: 1.6, lean: 5, wide: 1, out: 12, T: 1.3 },
  prowl: { about: 'low, stealthy, a beast on two legs', stride: 1, lift: 1.2, heel: 0.8, toe: 0.3, bob: 0.5, roll: 0.7, arm: 0.6, elbow: 2.4, lean: 13, wide: 0.85, out: 4 },
  stiff: { about: 'a golem, a soldier on parade', stride: 0.82, lift: 1.15, heel: 0.45, toe: 0.3, bob: 0.5, yaw: 0.6, roll: 1.2, sway: 1.2, arm: 0.7, elbow: 0.5, bend: 0.3, twist: 0.5, nod: 0, wide: 0.95, out: 5, T: 1.15 },
  bold: { about: 'a hero: chest up, long steps, broad swinging arms', stride: 1.06, lift: 1, bob: 0.9, arm: 1.05, twist: 1.25, roll: 0.9, nod: 0.5, lean: -1, wide: 0.9, out: 7, open: 7, spread: 0.09, fist: 0.75, stand: 1.45, splay: 9 },
  swagger: { about: 'easy and sure of it, shoulders rolling, no hurry', stride: 1, lift: 0.85, bob: 0.9, arm: 0.85, roll: 1.5, sway: 1.5, twist: 1.6, nod: 0.8, lean: -3, wide: 0.85, out: 9, open: 5, spread: 0.06, fist: 0.3, stand: 1.25, splay: 10, hip: 0.6, T: 1.08 },
  strut: { about: 'a catwalk: long steps on one line, hips and shoulders in counterpoint, head still (adults)', stride: 1.02, lift: 1, bob: 0.75, arm: 0.8, elbow: 0.7, yaw: 1.15, roll: 1.7, sway: 0.9, twist: 1.25, nod: 0.3, lean: -2, wide: 0.42, out: 3, open: 6, stand: 0.9, splay: 9, hip: 1 },
  poised: { about: 'tall and unhurried, long neck, quiet arms', stride: 1.04, lift: 0.85, bob: 0.5, arm: 0.6, elbow: 0.8, roll: 0.7, sway: 0.5, twist: 0.8, nod: 0.2, lean: -1, wide: 0.6, out: 6, open: 6, stand: 0.85, splay: 8, hip: 0.45, T: 1.06 },
  waddle: { about: 'short legs, a wide sway', stride: 1.15, lift: 1.4, heel: 0.75, toe: 0.7, bob: 1.8, yaw: 1.6, roll: 2.4, sway: 2.4, twist: 1.4, nod: 1.5, wide: 1, out: 9 },
};
export const MOVES = ['idle', ...Object.keys(GAITS)];
// How they stand (idle): what the feet, hips and hands do. hip: weight on one leg (1 = a clear lean of the hips); hands: which rest on the hips
export const STANCES = {
  ease: { about: 'arms hanging, as the way has it' }, power: { about: 'feet apart, chest up, fists', stand: 1.75, splay: 12, open: 7, spread: 0.12, fist: 1, hip: 0 }, contrapposto: { about: 'weight on one leg, the other knee easy', hip: 1.15, stand: 1.05, splay: 12, open: 4 },
  hand_on_hip: { about: 'weight on one leg, one hand on the hip', hip: 1, stand: 1.1, splay: 12, open: 5, hands: ['L'] }, hands_on_hips: { about: 'both hands on the hips, feet apart', hip: 0.25, stand: 1.45, splay: 10, open: 7, hands: ['L', 'R'] },
};

// ---------------------------------------------------------------- hands
// The bend of each finger joint in a hand nobody is thinking about (0 = the model's own easy bend): half curled, more so
// toward the little finger; the wrist drops a little, tips to the thumb's side and shows its back.
const SLACK = { index: [15, 26, 15], middle: [22, 33, 20], ring: [27, 38, 23], little: [30, 38, 23], thumb: [10, 12, 10] }, WRIST = [7, -7, 24];
// what the raised hand of a gesture does (degrees at each joint, knuckle first; the skeleton's own easy bend is 0, so a straight finger is below it)
const all = (a, more = 0) => ({ index: a, middle: a.map((v) => v + more), ring: a.map((v) => v + more * 2), little: a.map((v) => v + more * 2.6) }), FIST = { ...all([72, 90, 54], 2), thumb: [32, 36, 40] };
export const HANDS = { fist: FIST, flat: { ...all([-13, 0, -4]), thumb: [12, 10, 8] }, open: { ...all([-9, 2, 0], 2), thumb: [0, 4, 4] }, soft: { ...all([9, 15, 9], 4), thumb: [4, 6, 5] }, loose: { ...all([42, 54, 32], 3), thumb: [20, 24, 20] }, point: { ...FIST, index: [-19, 0, -5] }, chin: { index: [28, 40, 24], middle: [48, 58, 32], ring: [54, 62, 36], little: [58, 62, 36], thumb: [8, 10, 8] } };
export const GESTURE_HAND = { wave: 'open', beckon: 'soft', point: 'point', shush: 'point', shrug: 'soft', salute: 'flat', clap: 'flat', facepalm: 'soft', hand_rub: 'soft', cheer: 'fist', fist_pump: 'fist', fist_shake: 'fist', strut_flex: 'fist', scratch_head: 'loose', think: 'chin', talk: 'soft', listen: 'soft', yawn: 'soft', stretch: 'soft', arms_crossed: 'loose', tip_hat: 'loose', bow: 'soft', gloat: 'soft', cackle: 'soft' };
// gestures of a person that start from standing at ease, not from the skeleton's rest pose
export const FROM_IDLE = new Set([...Object.keys(GESTURE_HAND), 'nod', 'head_shake', 'look_around', 'laugh', 'sigh', 'flinch', 'shiver', 'sniff', 'head_tilt', 'fidget', 'cower', 'peek']);
const FINGER = /^(thumb|index|middle|ring|little)(B?)([123])\.([LR])$/, plans = new WeakMap();
function handPlan(bones) {
  const by = new Map(bones.map((b) => [b.name, b])), out = [];
  for (const b2 of ['', 'B']) for (const s of ['L', 'R']) {
    const H = by.get(`hand${b2}.${s}`), F = by.get(`lowerArm${b2}.${s}`), a = by.get(`index${b2}1.${s}`), z = by.get(`little${b2}1.${s}`); if (!H || !F) continue;
    const m = s === 'L' ? 1 : -1, chain = []; for (let b = F; b; b = by.get(b.parent)) chain.push(b.name); chain.reverse();
    let wrist = null; if (a && z) { const along = norm(sub(H.tail, H.head)), w = sub(a.head, z.head), up = norm(sub(w, scale(along, dot(w, along)))), side = cross(along, up), bend = cross(along, scale(side, m)); wrist = (f, t, r) => quatMul(quatMul(quatAxisAngle(side, t * DEG), quatAxisAngle(bend, f * DEG)), quatAxisAngle(along, m * r * DEG)); }
    out.push({ hand: H.name, s, m, chain, fore: norm(sub(F.tail, F.head)), wrist, fingers: bones.map((b) => [b, FINGER.exec(b.name)]).filter(([b, r]) => r && r[2] === b2 && r[4] === s && b.slack).map(([b, r]) => ({ name: b.name, bend: SLACK[r[1]][+r[3] - 1], finger: r[1], joint: +r[3] - 1 })) });
  }
  return out.filter((h) => h.fingers.length);
}
// Lays slack hands under a pose: only fingers and wrists the clip leaves alone, and only as far as the forearm hangs (all of
// it within 25 degrees of straight down, none past 70): a hand raised to touch, wave or carry stays as its clip made it.
const toQ = (v) => (v == null || typeof v === 'number' ? [0, 0, 0, 1] : v.length === 4 ? v : null);
export function slackHands(bones, pose, fromEuler, shape = null) {
  let plan = plans.get(bones); if (!plan) plans.set(bones, plan = handPlan(bones)); if (!plan.length) return pose;
  const rot = { ...(pose.rot || {}) }, quats = { ...(pose.quats || {}) };
  for (const h of plan) {
    let q = [0, 0, 0, 1]; for (const n of h.chain) q = quatMul(q, quats[n] || toQ(rot[n]) || fromEuler(rot[n]));
    const down = Math.acos(clamp(-quatRotate(q, h.fore)[1], -1, 1)) / DEG, k = 1 - sm((down - 25) / 45), up = HANDS[shape]; if (k <= 0 && !up) continue;
    for (const f of h.fingers) if (rot[f.name] == null && quats[f.name] == null) rot[f.name] = f.bend * k + (up ? up[f.finger][f.joint] * (1 - k) : 0);
    if (h.wrist && rot[h.hand] == null && quats[h.hand] == null) quats[h.hand] = h.wrist(...WRIST.map((v) => v * k));
  }
  return { ...pose, rot, quats };
}

// ---------------------------------------------------------------- the parts only some bodies have
// Per role: how far each joint of a chain swings (pitch, yaw, roll in degrees), how much more toward the tip (grow), how late
// after the one before it (lag, in cycles), its steady set while walking (trail), and beats per idle loop.
const PARTS = {
  tail: { pitch: 2.5, yaw: 8, roll: 0, grow: 0.12, lag: 0.12, trail: 3, beat: 2 }, tentacle: { pitch: 4, yaw: 0, roll: 5, grow: 0.25, lag: 0.13, trail: 2, beat: 2 },
  ear: { pitch: 2, yaw: 5, roll: 3, grow: 0, lag: 0, trail: 0, beat: 1, flick: 11 }, antenna: { pitch: 5, yaw: 3, roll: 3, grow: 0, lag: 0.1, trail: 3, beat: 3, flick: 6 },
  snake: { pitch: 9, yaw: 11, roll: 5, grow: 0.15, lag: 0.17, trail: 0, beat: 2 }, hair: { pitch: 2.2, yaw: 0, roll: 2.4, grow: 0.15, lag: 0.09, trail: 4, beat: 2 },
  ribbon: { pitch: 4, yaw: 0, roll: 4, grow: 0.2, lag: 0.1, trail: 5, beat: 2 }, cloth: { pitch: 1.8, yaw: 0, roll: 2, grow: 0.3, lag: 0.09, trail: 3, beat: 2 },
  wing: { pitch: 0, yaw: 0, roll: 4, grow: 0, lag: 0.1, trail: 0, beat: 2 },
};
function partPlan(bones) {
  const by = new Map(bones.map((b) => [b.name, b])), out = [];
  for (const b of bones) {
    if (!b.name.startsWith('sp_')) continue; const w = /^wing_([123])$/.exec(b.role || ''); let kind = w ? 'wing' : PARTS[b.role] ? b.role : null; if (!kind) continue;
    let deep = 0, top = b; for (let p = by.get(b.parent); p && p.name.startsWith('sp_') && p.role && (w ? /^wing_/.test(p.role) : p.role === b.role); p = by.get(p.parent)) { deep++; top = p; }
    if (kind === 'tail' && top.parent === 'head') kind = 'hair'; // (a topknot or a plait is hung on the tail role)
    let seed = 0; for (const c of top.name.replace(/\.[LR]$/, '')) seed = (seed * 31 + c.charCodeAt(0)) % 997;
    out.push({ name: b.name, k: deep, P: PARTS[kind], kind, m: /\.R$/.test(b.name) ? -1 : 1, off: kind === 'tail' || kind === 'wing' || kind === 'cloth' ? 0 : seed / 997 });
  }
  return out;
}
function liven(plan, put, p, going, life) { // p: 0..1 through the loop; going: 0 standing, 1 walking, 2 running
  for (const a of plan) {
    const { P, k, m } = a, g = (1 + P.grow * k) * life, at = (f, q = 0) => TAU * (f * p - k * P.lag - a.off * (going ? 0.15 : 1) - q);
    if (a.kind === 'wing') { const amp = [1, -0.9, -0.7][k] * (going ? 1.5 : 1) * P.roll * life; put(a.name, turn(0, m * amp * 0.4 * sin(at(going ? 2 : P.beat, 0.1)), m * amp * sin(at(going ? 2 : P.beat)))); continue; }
    let pitch, yaw, roll;
    if (!going) { pitch = P.pitch * sin(at(P.beat)); yaw = P.yaw * sin(at(1, 0.2)); roll = P.roll * sin(at(P.beat === 2 ? 1 : 2, 0.35)); if (P.flick) { const u = (p + a.off + (m < 0 ? 0.37 : 0)) % 1, f = u < 0.09 ? sin((u / 0.09) * TAU) * (1 - u / 0.09) : 0; roll += f * P.flick; } }
    else { const fast = going === 2 ? 1.35 : 1, hang = a.kind !== 'tail' && a.kind !== 'snake'; pitch = (P.trail * going) / (k + 1) + (hang ? 1.4 : 1) * P.pitch * fast * sin(at(2)); yaw = P.yaw * 1.1 * cos(at(1, 0.08)); roll = P.roll * 1.2 * fast * sin(at(1, 0.05)); }
    const s = a.kind === 'ear' || a.kind === 'antenna' ? m : 1; put(a.name, turn(pitch * g, yaw * g * s, roll * g * s));
  }
}

// ---------------------------------------------------------------- the body
// geo: Map name -> bone. o: { way, speed, amount, girth: how far the trunk reaches out at hand height (metres) }
export function personMotion(kind, geo, o = {}) {
  const need = ['hips', 'spine', 'chest', 'neck', 'head', ...['upperLeg', 'lowerLeg', 'foot', 'upperArm', 'lowerArm', 'hand'].flatMap((n) => [`${n}.L`, `${n}.R`])]; if (need.some((n) => !geo.has(n)) || !MOVES.includes(kind)) return null;
  const at = (n, end = 'head') => geo.get(n)[end], idle = kind === 'idle', W = { wide: 0.8, out: 3, lean: 0, ...WAYS[o.way || 'easy'], ...(idle && o.stance ? STANCES[o.stance] : {}) }, amt = o.amount ?? 1, bones = [...geo.values()], g = { ...(GAITS[kind] || GAITS.turn) }, hips0 = at('hips');
  for (const k of ['stride', 'lift', 'heel', 'toe', 'bob', 'yaw', 'roll', 'sway', 'arm', 'elbow', 'bend', 'twist', 'nod']) g[k] *= W[k] ?? 1;
  for (const k of ['lift', 'bob', 'yaw', 'roll', 'sway', 'arm', 'bend', 'twist', 'nod']) g[k] *= amt; g.stride *= mix(1, amt, 0.6); if (o.narrow && !idle) { g.stride *= o.narrow; g.heel *= 0.8; g.lift *= 0.85; } g.lean += kind === 'turn' ? 0 : W.lean;
  if (idle) Object.assign(g, { lean: W.lean * 0.5, stride: 0 });
  const legs = ['L', 'R'].map((s) => {
    const H = at(`upperLeg.${s}`), K = at(`lowerLeg.${s}`), A = at(`foot.${s}`), toes = geo.has(`toes.${s}`), ball = toes ? at(`toes.${s}`)[2] : at(`foot.${s}`, 'tail')[2], d = ball - A[2];
    return { s, m: s === 'L' ? 1 : -1, H, K, A, toes, l1: len(sub(K, H)), l2: len(sub(A, K)), heel: A[2] - 0.5 * d, ball, joint: toes ? at(`toes.${s}`)[1] : 0, tip: ball + 0.51 * d, up0: quatInv(frame(sub(K, H), X)), lo0: quatInv(frame(sub(A, K), X)) };
  });
  const L = legs[0].l1 + legs[0].l2, stride = g.stride * L, slide = stride * g.duty, T = (idle ? 6 : g.T * (W.T || 1) * clamp(Math.sqrt(L / 0.74), 0.8, 1.45)) / (o.speed || 1), pitched = (y, z, a) => [y * cos(a * DEG) - z * sin(a * DEG), y * sin(a * DEG) + z * cos(a * DEG)]; // (longer legs swing slower)
  const down = (l, u) => { const z = slide * (0.5 - u); let pitch = 0; if (u < 0.17) pitch = -g.toe * (1 - sm(u / 0.17)); else if (u > 0.52) pitch = g.heel * ((u - 0.52) / 0.48) ** 1.7; const piv = pitch < 0 ? l.heel : l.ball, h = pitch > 0 ? l.joint : 0, r = pitched(l.A[1] - h, l.A[2] - piv, pitch); return { y: h + r[0], z: piv + z + r[1], pitch }; };
  let lay = 0, drop = 0; const centre = (l) => -l.A[2] * 0.6 + lay * L; // (the track is laid so that the body stays over its feet)
  const foot = (l, p) => {
    if (p < g.duty) { const f = down(l, p / g.duty); return { ...f, z: f.z + centre(l), curl: f.pitch > 0 && l.toes ? -f.pitch : 0 }; }
    const u = (p - g.duty) / (1 - g.duty), a = down(l, 1), b = down(l, 0), v = -stride * (1 - g.duty) * 0.55, pitch = u < 0.22 ? a.pitch + g.heel * 0.28 * sin((u / 0.22) * Math.PI / 2) : mix(a.pitch + g.heel * 0.28, b.pitch, sm((u - 0.22) / 0.7));
    let y = mix(a.y, b.y, sm(u)) + g.lift * L * sin(Math.PI * u ** 0.8) ** 1.15; const z = herm(a.z, b.z, v, v, u);
    const low = Math.min(...[l.heel, l.ball, l.tip].map((q) => y + pitched(-l.A[1], q - l.A[2], pitch)[0])), clear = 0.024 * L * sin(Math.PI * u) - low; if (clear > 0) y += clear; // (whatever it does on the way, it stays clear of the floor)
    return { y, z: z + centre(l), pitch, curl: l.toes ? -a.pitch * (1 - sm(u / 0.35)) : 0 };
  };
  const body = (p) => {
    if (idle) { const breath = sin(2 * TAU * p), shift = sin(TAU * p) * (W.hip ? 0.6 : 1), set = W.hip || 0; return { pos: [shift * 0.018 * L * amt * (W.sway || 1) - set * 0.052 * L, drop - 0.004 * L * amt * (1 + breath), 0], q: turn(g.lean * 0.35, 1.2 * amt * sin(TAU * p + 0.6) + set * 4, shift * 1.1 * amt - set * 5.5), side: shift, set }; } // (set: the weight stays on the right leg)
    const side = sin(TAU * p + 0.35), wave = (g.run ? -1 : 1) * cos(2 * TAU * (p - g.duty / 2)); return { pos: [side * g.sway * L, drop + g.bob * L * 0.5 * wave, 0], q: turn(g.lean * 0.35 + (g.run ? 2 : 0), -g.yaw * cos(TAU * p), side * g.roll), side };
  };
  const solve = (p) => { const b = body(p); return { b, legs: legs.map((l) => {
    const f = idle ? { y: l.A[1], z: l.m > 0 ? 0.075 * L * (W.hip || 0) : 0, pitch: 0, curl: 0 } : foot(l, l.m > 0 ? p : (p + 0.5) % 1), H = add(add(quatRotate(b.q, sub(l.H, hips0)), hips0), b.pos), wide = idle ? W.stand ?? 1 : W.wide, A = [l.A[0] * wide + (idle ? 0 : b.pos[0] * 0.12), f.y, f.z + l.A[2]], v = sub(A, H), far = len(v), d = Math.min(far, (l.l1 + l.l2) * 0.9995), dir = norm(v), out = idle ? (W.splay || 0) * (l.m > 0 && W.hip ? 1.6 : 1) : W.out;
    const fore = quatRotate(turn(0, idle ? 0 : -g.yaw * cos(TAU * p) * 0.4), [l.m * (idle && !out ? 0.12 : sin(out * DEG) * 0.9), 0, 1]), hinge = norm(cross(fore, dir)), a = Math.acos(clamp((l.l1 ** 2 + d * d - l.l2 ** 2) / (2 * l.l1 * d), -1, 1)), th = quatRotate(quatAxisAngle(hinge, -a), dir), sh = norm(sub(scale(dir, d), scale(th, l.l1))); // (knees go where the toes point)
    const Qu = quatMul(frame(th, hinge), l.up0), Ql = quatMul(frame(sh, hinge), l.lo0), Qf = turn(f.pitch, l.m * out); return { l, far: far / (l.l1 + l.l2), up: quatMul(quatInv(b.q), Qu), lo: quatMul(quatInv(Qu), Ql), ft: quatMul(quatInv(Ql), Qf), curl: f.curl };
  }) }; };
  // sink the hips until every step can be reached with a little knee to spare; lay the track where that costs least
  const reach = idle ? 0.997 : g.run ? 0.975 : 0.992, N = idle ? 12 : 32; let best = -9, bestLay = 0;
  for (const c of g.stride ? [-0.1, -0.06, -0.02, 0.02, 0.06] : [0]) { lay = c; drop = 0; for (let k = 0; k < 90 && drop > best; k++) { let far = 0; for (let i = 0; i < N; i++) for (const r of solve(i / N).legs) far = Math.max(far, r.far); if (far <= reach) break; drop -= 0.004 * L; } if (drop > best) { best = drop; bestLay = c; } }
  drop = best; lay = bestLay;
  // arms hang clear of the trunk, however wide it is
  const limb = (s, b2) => { const u = norm(sub(at(`upperArm${b2}.${s}`, 'tail'), at(`upperArm${b2}.${s}`))), f = norm(sub(at(`lowerArm${b2}.${s}`, 'tail'), at(`lowerArm${b2}.${s}`))); return (a, b) => { const q = arc(u, norm(a)); return [q, arc(f, quatRotate(quatInv(q), norm(b)))]; }; };
  const arm = { L: limb('L', ''), R: limb('R', '') }, two = geo.has('lowerArmB.L') && geo.has('lowerArmB.R') ? { L: limb('L', 'B'), R: limb('R', 'B') } : null;
  const La = len(sub(at('hand.L'), at('lowerArm.L'))) + len(sub(at('lowerArm.L'), at('upperArm.L'))), hang = clamp(((o.girth || 0) - Math.abs(at('upperArm.L')[0])) / La + 0.1, 0.13, 0.62) + (W.spread || 0) + (o.arms || 0);
  // a hand on the hip: a two-bone reach to o.hold ([x, y, z] at rest, on the left hip), elbow out and a little back
  const onHip = idle && o.hold ? W.hands || [] : [], chest0 = at('chest'), spine0 = at('spine');
  const reachHip = (s, m, b, qs, qc) => {
    const Ps = add(add(hips0, b.pos), quatRotate(b.q, sub(spine0, hips0))), Q1 = quatMul(b.q, qs), Pc = add(Ps, quatRotate(Q1, sub(chest0, spine0))), Q2 = quatMul(Q1, qc), S0 = add(Pc, quatRotate(Q2, sub(at(`upperArm.${s}`), chest0))), hold = [m * o.hold[0], o.hold[1], o.hold[2]], to = add(add(hips0, b.pos), quatRotate(b.q, sub(hold, hips0))), v = quatRotate(quatInv(Q2), sub(to, S0));
    const l1 = len(sub(at(`lowerArm.${s}`), at(`upperArm.${s}`))), l2 = len(sub(at(`hand.${s}`), at(`lowerArm.${s}`))), d = clamp(len(v), Math.abs(l1 - l2) * 1.05, (l1 + l2) * 0.999), n = norm(v), pole = [m * 0.95, 0.1, -0.5], side = norm(sub(pole, scale(n, dot(pole, n)))), a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), u = add(scale(n, cos(a)), scale(side, sin(a))), [q, r] = arm[s](u, sub(scale(n, d), scale(u, l1)));
    const h0 = norm(sub(at(`hand.${s}`, 'tail'), at(`hand.${s}`))); let hand = null; if (geo.has(`index1.${s}`) && geo.has(`little1.${s}`)) { const c0 = norm(cross(h0, sub(at(`index1.${s}`), at(`little1.${s}`)))), n0 = c0[1] < 0 ? c0 : scale(c0, -1); hand = quatMul(quatInv(quatMul(q, r)), quatMul(frame(norm([-m * 0.18, -0.5, 0.85]), [-m, -0.25, -0.1]), quatInv(frame(h0, n0)))); }
    return [q, r, hand];
  };
  const extra = partPlan(bones), hands = handPlan(bones);
  const fn = (t) => {
    const p = (((t / T) % 1) + 1) % 1, quats = {}, rot = {}, put = (n, q) => { if (geo.has(n)) quats[n] = q; }, S = solve(p), b = S.b, c = cos(TAU * p), side = b.side, breath = sin(2 * TAU * p), nod = g.nod * cos(2 * TAU * (p - g.duty / 2)); put('hips', b.q);
    for (const r of S.legs) { const s = r.l.s; put(`upperLeg.${s}`, r.up); put(`lowerLeg.${s}`, r.lo); put(`foot.${s}`, r.ft); if (r.l.toes) put(`toes.${s}`, turn(r.curl)); }
    const up = W.open || 0, set = b.set || 0; if (idle) { const lean = g.lean * 0.65; put('spine', turn(lean * 0.4 + 0.7 * amt * breath - up * 0.25, 0, -side * 0.8 * amt + set * 5)); put('chest', turn(lean * 0.6 + 1.1 * amt * breath - up * 0.75, -set * 5, -side * 0.5 * amt + set * 3.5)); put('neck', turn(-lean * 0.7 - 0.6 * amt * breath + up * 0.5, 0, -set * 1.5)); put('head', turn(up * 0.35 + -lean * 0.8 + 1.2 * amt * sin(TAU * p + 1), 5 * amt * sin(TAU * p + 2.2), 1.2 * amt * sin(TAU * p + 0.4))); }
    else { const lean = g.lean * 0.65; put('spine', turn(lean * 0.4 - up * 0.25, (g.yaw + g.twist) * 0.12 * c, -side * g.roll * 0.35)); put('chest', turn(lean * 0.6 + nod * 0.5 - up * 0.75, (g.yaw + g.twist) * 0.88 * c, -side * g.roll * 0.95)); put('neck', turn(-g.lean * 0.3 + up * 0.5, -g.twist * 0.45 * c, side * g.roll * 0.1)); put('head', turn(-g.lean * 0.6 - nod + up * 0.35, -g.twist * 0.45 * c, side * g.roll * 0.2)); }
    for (const { s, m } of legs) {
      const sw = idle ? 0 : -m * cos(TAU * (p - 0.03)), a = idle ? 2 * DEG : (g.arm * sw - (g.run ? 6 : 0)) * DEG, el = idle ? (11 + 1.5 * amt * breath) * DEG : (g.elbow + g.bend * Math.max(0, -m * cos(TAU * (p - 0.09)))) * DEG, w = hang + (idle ? 0.012 * amt * breath : 0);
      const [q, r] = arm[s]([m * w, -cos(a), sin(a)], [m * (w * 0.5 - Math.max(0, sw) * (g.run ? 0.3 : 0.05)), -cos(a + el), sin(a + el)]); const held = onHip.includes(s) ? reachHip(s, m, b, quats.spine, quats.chest) : null; put(`upperArm.${s}`, held ? held[0] : q); put(`lowerArm.${s}`, held ? held[1] : r); if (held?.[2]) quats[`hand.${s}`] = held[2];
      if (two) { const k = idle ? 0.03 * breath : 0.05 * m * c, [u, v] = two[s]([m * 0.5, -0.75, -0.42 + k], [m * -0.5, -0.55, 0.55 + k]); put(`upperArmB.${s}`, u); put(`lowerArmB.${s}`, v); } // (the lower pair rests folded in front of the belt)
    }
    // slack hands that trail the swing of the arm, fingers giving with it
    for (const h of hands) { const beat = (lag) => (idle ? 0 : clamp(g.arm / 26, 0, 1.3) * h.m * sin(TAU * (p - lag))), live = idle ? sin(TAU * p + (h.m > 0 ? 0.9 : 0)) : 0, fist = g.run ? 1 : onHip.includes(h.s) ? 0 : W.fist || 0, second = /B\./.test(h.hand) ? 0.5 : 1;
      for (const f of h.fingers) rot[f.name] = mix(f.bend, f.finger === 'thumb' ? 20 : 44, fist) + (f.finger === 'thumb' ? 0.3 : 1) * second * (5 * beat(0.18) + 2 * live); if (h.wrist && !(quats[h.hand] && onHip.includes(h.s))) quats[h.hand] = h.wrist(WRIST[0] + (4 * beat(0.16) + 1.5 * live) * second, WRIST[1] - 13 * beat(0.1) * second, WRIST[2] * second); }
    liven(extra, put, p, idle ? 0 : g.run ? 2 : 1, amt);
    return { rot, quats, root: b.pos };
  };
  return { fn, duration: T, stride: Math.round(stride * 1e4) / 1e4, speed: stride ? Math.round((stride / T) * 1e3) / 1e3 : 0 };
}
