// Anatomical five-fingered hands. One generator makes the bones (palm, thumb + four fingers with real proportions:
// a knuckle arc, per-finger lengths, phalanges 46/30/24%, fanned fingers, an opposable thumb) with hinge joints that
// curl toward the palm, and the flesh (rounded palm, thenar / hypothenar pads, knuckles, tapered phalanges, raised
// nails) in a fine-voxel group of its own. Used by add_hand, by the humanoid template's fingers:true, and by its
// starter flesh. hand_clip keys fist / point / grab / open / wiggle on any of those hands.
// (No import of ops.js: ops imports this file. rig.js and math.js only.)
import { add, sub, scale, dot, cross, norm, len, lerp, mirrorName, closestName, segClosest, DEG, r4, quatMul, quatAxisAngle } from './math.js';
import { quatToEuler } from './rig.js';
import { clipSampler } from './anim.js';
import { addSocket } from './sockets.js';

const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const toDir = (v) => (typeof v === 'string' ? AX[v] : v ? norm(v) : null);
const r5 = (x) => Math.round(x * 1e5) / 1e5;
// a point param: [x,y,z], "bone.head|tail|mid", "bone@t" or {at, offset} (resolved on the current bones)
function point(byName, a) {
  if (Array.isArray(a)) return a.map(Number);
  if (a && typeof a === 'object') return add(point(byName, a.at), a.offset || [0, 0, 0]);
  const m = /^(.+)\.(head|tail|mid)$/.exec(a) || /^(.+)@(-?[\d.]+)$/.exec(a);
  if (!m) throw new Error(`bad point '${a}': use [x,y,z], "bone.head|tail|mid", "bone@0.3" or {at, offset}`);
  const b = byName.get(m[1]);
  if (!b) { const h = closestName(m[1], [...byName.keys()]); throw new Error(`unknown bone '${m[1]}' in '${a}'${h ? `; did you mean '${h}'?` : ''}`); }
  const t = m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : m[2] === 'mid' ? 0.5 : Number(m[2]);
  return lerp(b.head, b.tail, t);
}
const rv5 = (v) => v.map(r5);
// rotate v about unit axis k by deg (Rodrigues)
function rot(v, k, deg) {
  const a = deg * DEG, c = Math.cos(a), s = Math.sin(a), kv = cross(k, v), kd = dot(k, v);
  return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * kd * (1 - c));
}
function frameQuat(x, y, z) {
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z, tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const l = Math.hypot(...q); return q.map((v) => v / l);
}
// euler (XYZ deg) of the right-handed frame whose local y is `y` and local z is `z` (x = y cross z)
const eulerOf = (y, z) => quatToEuler(frameQuat(norm(cross(y, z)), y, z)).map((d) => Math.round(d * 100) / 100);

// Proportions (fractions of the hand length S, wrist to middle fingertip). Real hands: palm ~53% of S, palm width ~82%
// of palm length; fingers: [knuckle along palm, across palm (+ = thumb side, x palm width), length (x S),
// radius (x palm length), fan deg toward the thumb side]
export const FINGERS = [
  ['index', 0.965, 0.33, 0.385, 0.088, 7],
  ['middle', 1.0, 0.105, 0.44, 0.092, 1],
  ['ring', 0.97, -0.115, 0.41, 0.086, -6],
  ['little', 0.905, -0.33, 0.325, 0.074, -15],
];
const SEG = [0.46, 0.30, 0.24];
const THUMB = { len: [0.235, 0.165, 0.135], rad: [0.13, 0.106, 0.096] };
const LIMITS = { finger: [[-20, 90], [0, 100], [-5, 75]], thumb: [[-15, 50], [-10, 60], [-15, 75]] };
export const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'little'];

// Finger bone names for a palm bone: hand.L -> thumb1.L (the humanoid template's names); claw.R -> claw_thumb1.R
export function fingerName(palm, f, i) {
  const m = /^(.*?)(\.[LR])?$/.exec(palm), base = m[1], side = m[2] || '';
  return base === 'hand' ? `${f}${i}${side}` : `${base}_${f}${i}${side}`;
}

// Bones + frame of one hand. wrist: [x,y,z]; along: wrist -> knuckles; palm: the way the palm faces; side 'L'|'R'.
export function handLayout({ name, parent = null, wrist, along, palm, side, size, curl = 8, spread = 1, splay = false }) {
  const A = norm(along);
  let N = sub(palm, scale(A, dot(palm, A)));
  if (len(N) < 1e-3) throw new Error(`add_hand ${name}: palm direction is parallel to the hand; give palm a direction across it`);
  N = norm(N);
  const T = scale(cross(A, N), side === 'L' ? -1 : 1); // thumb side (a left hand palm-down with fingers along +x: +z)
  const S = size, Lp = 0.53 * S, W = 0.82 * Lp;
  const at = (a, t, n = 0) => add(add(add(wrist, scale(A, a)), scale(T, t)), scale(N, n));
  const bones = [{ name, parent, head: rv5(wrist), tail: rv5(at(Lp, 0)) }];
  const fingers = {};
  // a finger: a chain of 3 hinges curling toward the palm about one axis (across the finger)
  const chain = (f, base, d0, lens, flexDir, lim) => {
    const k = norm(cross(d0, flexDir));
    let h = base, d = d0, prev = name;
    const names = [];
    lens.forEach((L, i) => {
      d = norm(rot(d, k, curl * (i === 0 ? 0.6 : 1)));
      const t = add(h, scale(d, L)), nm = fingerName(name, f, i + 1);
      // splay: the knuckle (first joint) turns two ways: curl about k as the hinge would, and spread sideways about the
      // axis that swings the finger toward the thumb side (a ball joint; hand_clip keys it with both)
      const sp = splay && i === 0 ? norm(cross(d, T)) : null;
      bones.push({ name: nm, parent: prev, head: rv5(h), tail: rv5(t), joint: sp ? { type: 'ball', curl: rv5(k), splay: rv5(sp), min: lim[i][0], max: lim[i][1] } : { type: 'hinge', axis: rv5(k), min: lim[i][0], max: lim[i][1] }, role: 'finger' });
      names.push(nm); prev = nm; h = t;
    });
    fingers[f] = names;
  };
  // thumb: from the base of the palm on the thumb side, pointing forward-out and toward the palm; it flexes across
  // the palm (toward the little finger and the palm side)
  const tBase = at(0.14 * Lp, 0.36 * W, 0.1 * 0.3 * Lp);
  const tDir = norm(add(scale(A, Math.cos(42 * DEG)), scale(T, Math.sin(42 * DEG))));
  const tDir2 = norm(add(tDir, scale(N, Math.tan(16 * DEG))));
  const tFlex = norm(add(scale(N, 0.1), scale(T, -1)));
  chain('thumb', tBase, tDir2, THUMB.len.map((x) => x * S), sub(tFlex, scale(tDir2, dot(tFlex, tDir2))), LIMITS.thumb);
  for (const [f, a, t, L, , fan] of FINGERS) {
    const d0 = norm(add(scale(A, Math.cos(fan * spread * DEG)), scale(T, Math.sin(fan * spread * DEG))));
    chain(f, at(a * Lp, t * W, -0.04 * 0.3 * Lp), d0, SEG.map((s) => s * L * S), N, LIMITS.finger);
  }
  return { name, side, S, Lp, W, A, N, T, wrist, bones, fingers };
}

// Flesh for a laid-out hand: shapes (ids <palm>:...) in group `group`.
// wristRadius: the forearm's radius at the wrist (so the hand's wrist meets it without a step)
export function handFlesh(h, { color = 'skin', material = 'skin', nails = '#f6dcd2', group, palmBone = h.name, wristRadius = null, girth = 1 } = {}) {
  const { name, S, Lp, W, A, N, T, wrist, bones } = h;
  const Tk = 0.3 * Lp, out = [];
  const at = (a, t, n = 0) => rv5(add(add(add(wrist, scale(A, a)), scale(T, t)), scale(N, n)));
  const rotPalm = eulerOf(A, N);
  const sh = (s) => out.push({ mode: 'add', group, color, material, ...s });
  // palm: a slim rounded core plus one metacarpal per finger fanning from the wrist to its knuckle, so the hand is
  // narrow at the wrist and wide at the knuckles, with the faint ridges of the bones on the back (not a block)
  sh({ id: `${name}:palm`, kind: 'box', center: at(0.55 * Lp, 0.0, 0.06 * Tk), size: rv5([0.84 * W, 0.84 * Lp, 0.8 * Tk]), rounding: r5(0.38 * Tk), rotation: rotPalm, bone: palmBone, blend: r5(0.22 * Tk) });
  for (const [f, , t, , rad] of FINGERS) {
    const rf = rad * Lp * girth;
    sh({ id: `${name}:meta_${f}`, kind: 'capsule', from: at(0.1 * Lp, t * W * 0.42, 0.05 * Tk), to: `${fingerName(name, f, 1)}.head`, radius: rv5([0.62 * rf, 0.82 * rf]), bone: palmBone, blend: r5(0.5 * rf) });
  }
  const wr = wristRadius || 0.4 * W;
  sh({ id: `${name}:wrist`, kind: 'ellipsoid', center: at(-0.06 * Lp, 0, 0.05 * Tk), radii: rv5([wr * 0.97, 0.36 * Lp, Math.max(Tk * 0.55, wr * 0.82)]), rotation: rotPalm, bone: palmBone, blend: r5(0.3 * Tk) });
  sh({ id: `${name}:thenar`, kind: 'ellipsoid', center: at(0.3 * Lp, 0.25 * W, 0.34 * Tk), radii: rv5([0.19 * Lp, 0.3 * Lp, 0.15 * Lp]), rotation: rotPalm, bone: palmBone, blend: r5(0.3 * Tk) });
  sh({ id: `${name}:hypothenar`, kind: 'ellipsoid', center: at(0.45 * Lp, -0.31 * W, 0.24 * Tk), radii: rv5([0.13 * Lp, 0.3 * Lp, 0.11 * Lp]), rotation: rotPalm, bone: palmBone, blend: r5(0.3 * Tk) });
  const byName = new Map(bones.map((b) => [b.name, b]));
  for (const f of FINGER_NAMES) {
    const spec = FINGERS.find((x) => x[0] === f), rf = (f === 'thumb' ? THUMB.rad[1] : spec[4]) * Lp * girth;
    const taper = f === 'thumb' ? [[THUMB.rad[0] / THUMB.rad[1], 1], [1, 0.93], [0.93, 0.8]] : [[1, 0.93], [0.91, 0.85], [0.84, 0.76]];
    h.fingers[f].forEach((bn, i) => {
      const b = byName.get(bn), r = taper[i].map((x) => r5(x * rf));
      sh({ id: `${name}:${f}${i + 1}`, kind: 'capsule', from: `${bn}.head`, to: `${bn}.tail`, radius: r, bone: bn, blend: r5((i === 0 ? 0.32 : 0.2) * rf) });
      if (i === 0 && f !== 'thumb') sh({ id: `${name}:knuckle_${f}`, kind: 'sphere', center: { at: `${bn}.head`, offset: rv5(scale(N, -0.4 * rf)) }, radius: r5(0.74 * rf), bone: bn, blend: r5(0.45 * rf) });
      if (i === 2) { // nail: a thin raised plate on the back of the last phalanx
        const d = norm(sub(b.tail, b.head)), nb = norm(sub(f === 'thumb' ? norm(add(scale(N, 0.1), scale(T, -1))) : N, scale(d, dot(f === 'thumb' ? norm(add(scale(N, 0.1), scale(T, -1))) : N, d))));
        const Ld = len(sub(b.tail, b.head));
        sh({ id: `${name}:nail_${f}`, kind: 'ellipsoid', center: { at: `${bn}@0.7`, offset: rv5(scale(nb, -0.84 * r[1])) }, radii: rv5([0.7 * r[1], 0.52 * Ld, 0.24 * r[1]]), rotation: eulerOf(d, nb), bone: bn, blend: r5(0.1 * r[1]), color: nails, material: 'gloss' });
      }
    });
  }
  return out;
}

// ---------------------------------------------------------------- ops
const POSES = { // [MCP, PIP, DIP] per finger and [CMC, MCP, IP] for the thumb, degrees of curl from the rest pose
  // (a thumb curls ~75 deg in a fist and lies across the index / middle fingers; more and it hooks back to the wrist)
  fist: { finger: [85, 100, 65], thumb: [18, 32, 28] },
  grab: { finger: [45, 60, 35], thumb: [12, 20, 18] },
  point: { finger: [85, 100, 65], index: [0, 0, 0], thumb: [18, 30, 26] },
  open: { finger: [-15, -3, -3], thumb: [-12, -8, -8] },
  claw: { finger: [-10, 75, 70], thumb: [10, 40, 50] },
  splay: { finger: [-6, 0, -2], thumb: [-8, -4, -4] }, // straight; the fan comes from hand_clip splay (default 22 deg)
};
// The curl that closes a hand round a handle of radius r lying across the palm at the finger roots: each joint in turn bends
// until its bone (flesh and all) touches the handle, as real fingers do, so a thin sword and a thick club both sit in the fist.
function gripCurl(byName, h, r) {
  const hand = byName.get(h.name), B = (f) => (h.fingers[f] || []).map((n) => byName.get(n)).filter(Boolean), I = B('index'), L = B('little'), M = B('middle'); if (!I.length || !L.length) throw new Error(`hand_clip grip: ${h.name} needs index and little fingers`);
  const axisOf = (b) => (b.joint?.type === 'ball' ? b.joint.curl : b.joint?.axis), ax = axisOf((M[0] ? M : I)[0]); if (!ax) throw new Error(`hand_clip grip: ${h.name}'s fingers have no hinge joints`);
  const along = norm(sub(hand.tail, hand.head)), Y = norm(sub(I[0].head, L[0].head)), palm = (() => { const n = norm(cross(along, Y)), d = norm(sub(I[0].tail, I[0].head)); return dot(rot(d, ax, 60), n) > dot(d, n) ? n : scale(n, -1); })();
  const fat = 0.2 * len(sub(I[0].tail, I[0].head)), C = add(lerp(I[0].head, L[0].head, 0.4), add(scale(palm, r + fat * 1.25), scale(along, -Math.min(r, fat) * 0.3)));
  const off = (q) => { const v = sub(q, C); return len(sub(v, scale(Y, dot(v, Y)))); }, bends = {};
  for (const [f, chain] of Object.entries(h.fingers)) {
    // all three joints close together; where a bone meets the handle, the joints up to it stop and the ones beyond close on
    const lim = f === 'thumb' ? [34, 40, 46] : [86, 98, 66], bones = chain.map((n) => byName.get(n)).filter(Boolean), axes = bones.map((b) => axisOf(b) || ax), d = bones.map(() => 0), R = r + fat * (f === 'thumb' ? 1 : 0.85);
    const touch = () => { let j = bones[0].head; for (let i = 0; i < bones.length; i++) { let v = sub(bones[i].tail, bones[i].head); for (let k = i; k >= 0; k--) v = rot(v, axes[k], d[k]); for (const u of [0.35, 0.65, 0.95]) if (off(add(j, scale(v, u))) < R) return i; j = add(j, v); } return -1; };
    let from = 0; for (let n = 0; n < 60 && from < bones.length; n++) { for (let i = from; i < bones.length; i++) d[i] = Math.min(lim[i], d[i] + lim[i] / 45); const hit = touch(); if (hit >= from) { for (let i = from; i < bones.length; i++) d[i] -= i <= hit ? lim[i] / 45 : 0; from = hit + 1; } }
    bends[f] = d.map((x) => Math.round(Math.max(0, x)));
  }
  return { bends, at: C, up: Y, forward: palm };
}
function addHand(state, p) {
  const byName = new Map(state.bones.map((b) => [b.name, b]));
  const existing = byName.get(p.name);
  let wrist, along, parent;
  if (existing) {
    wrist = existing.head; parent = existing.parent;
    along = toDir(p.dir) || norm(sub(existing.tail, existing.head));
  } else {
    if (!p.parent || p.at == null) throw new Error(`add_hand: no bone '${p.name}' yet: give parent and at (the wrist) to grow a new hand, or name an existing hand bone (e.g. hand.L)`);
    if (!byName.has(p.parent)) { const h = closestName(p.parent, [...byName.keys()]); throw new Error(`add_hand: unknown parent '${p.parent}'${h ? `; did you mean '${h}'?` : ''}`); }
    parent = p.parent;
    wrist = point(byName, p.at);
    along = toDir(p.dir);
    if (!along) throw new Error(`add_hand ${p.name}: a new hand needs dir (wrist -> knuckles), e.g. [1,0,0] or "-y"`);
  }
  const side = p.side || (/\.R$/.test(p.name) ? 'R' : 'L');
  const palm = toDir(p.palm) || (Math.abs(along[1]) < 0.9 ? [0, -1, 0] : [0, 0, 1]);
  // (a hand add_hand already built has a palm-length bone: reuse its recorded size, or each rebuild shrinks it)
  const prev = (state.hands || []).find((x) => x.name === p.name);
  const size = p.size || prev?.size || (existing ? len(sub(existing.tail, existing.head)) * 1.2 : 0.19);
  const h = handLayout({ name: p.name, parent, wrist, along, palm, side, size, curl: p.curl, spread: p.spread, splay: !!p.splay });
  // replace this hand's fingers (the template's straight ones, or an earlier add_hand) and their shapes
  const ours = new Set(h.bones.slice(1).map((b) => b.name));
  const drop = new Set();
  const kids = (n) => state.bones.filter((b) => b.parent === n);
  const walk = (n) => { for (const c of kids(n)) if (ours.has(c.name) || drop.has(n)) { drop.add(c.name); walk(c.name); } };
  for (const n of ours) if (byName.has(n)) { drop.add(n); walk(n); }
  state.bones = state.bones.filter((b) => !drop.has(b.name));
  state.shapes = state.shapes.filter((s) => !drop.has(s.bone) && !String(s.id).startsWith(`${p.name}:`));
  if (existing) { existing.tail = h.bones[0].tail; } else state.bones.push(h.bones[0]);
  for (const b of h.bones.slice(1)) state.bones.push(b);
  state.hands = (state.hands || []).filter((x) => x.name !== p.name);
  state.hands.push({ name: p.name, side, size: r5(size), fingers: h.fingers, ...(p.splay ? { splay: true } : {}) });
  const notes = [];
  if (p.flesh !== false) {
    const group = p.group || `skin_${p.name}`;
    const starter = state.shapes.findIndex((s) => s.id === `flesh:${p.name}`);
    if (starter >= 0) { state.shapes.splice(starter, 1); notes.push(`replaced the starter capsule 'flesh:${p.name}'`); }
    // the forearm (another group) meets the hand at the wrist: take its radius there, and pull its capsule's end back
    // so its round cap sits inside the hand's wrist instead of bulging over the back of the hand
    let wristRadius = null;
    const fore = parent && state.shapes.find((s) => s.bone === parent && s.kind === 'capsule' && s.mode !== 'paint' && (s.to === `${parent}.tail` || s.to === `${parent}@1`));
    if (fore) {
      wristRadius = Array.isArray(fore.radius) ? fore.radius[1] : fore.radius;
      fore.to = `${parent}@0.93`;
      notes.push(`ends '${fore.id}' at ${parent}@0.93 so it meets the hand's wrist`);
    }
    const flesh = handFlesh(h, { color: p.color, material: p.material, nails: p.nails, group, wristRadius, girth: p.girth });
    for (const s of flesh) state.shapes.push(s);
    const voxel = p.detail || r5(size * 0.013);
    state.settings.groupDetail = { ...(state.settings.groupDetail || {}), [group]: voxel };
    // thick fingers (girth) that touch their neighbours fuse into a mitten: they would bend together. Say so, with
    // the girth that keeps a voxel of air between them at this spread.
    const girth = p.girth || 1, hb = new Map(h.bones.map((b) => [b.name, b])), rad = (f) => flesh.find((x) => x.id === `${p.name}:${f}1`).radius;
    let worst = null;
    for (let i = 1; i < 4; i++) {
      const fa = FINGER_NAMES[i], fb = FINGER_NAMES[i + 1], a = hb.get(h.fingers[fa][0]), b = hb.get(h.fingers[fb][0]), ra = rad(fa), rb = rad(fb);
      for (const t of [0.55, 1]) { // (at the knuckles fingers do join: the web)
        const q = lerp(a.head, a.tail, t), d = len(sub(q, segClosest(q, b.head, b.tail)[1])), rs = (ra[0] + (ra[1] - ra[0]) * t) + (rb[0] + (rb[1] - rb[0]) * t);
        const max = ((d - voxel) / rs) * girth; // radii scale with girth
        if (d - rs < voxel && (!worst || max < worst.max)) worst = { fa, fb, gap: d - rs, max };
      }
    }
    if (worst) notes.push(`girth ${girth}: '${worst.fa}' and '${worst.fb}' are ${worst.gap <= 0 ? 'overlapping' : `${(worst.gap * 1000).toFixed(1)} mm apart`} (voxel ${(voxel * 1000).toFixed(1)} mm), so the fingers fuse and bend together; girth <= ${(Math.floor(worst.max * 100) / 100).toFixed(2)} at this spread (or a wider spread) keeps them separate`);
  }
  return { hand: p.name, side, size: r4(size), bones: h.bones.length, fingers: Object.fromEntries(Object.entries(h.fingers)), ...(notes.length ? { notes } : {}) };
}
export const HAND_OPS = {
  add_hand: {
    group: 'hands',
    summary: 'A complete five-fingered hand: palm bone + thumb and four fingers (3 phalanges each, real proportions, knuckle arc, slight fan and rest curl) with hinge joints that curl toward the palm (key them with ONE number each), and sculpted flesh (palm, thumb/pinky pads, knuckles, tapered fingers, nails) in a fine-detail group of its own. On an existing bone (hand.L) it rebuilds that hand; with parent + at + dir it grows a new one anywhere (a creature of hands). Animate with hand_clip.',
    params: {
      name: { type: 'string', required: true, desc: 'Palm bone: an existing one (hand.L) or a new name (claw.R). Fingers are thumb1..3, index1..3... (hand.L -> thumb1.L; claw.R -> claw_thumb1.R).' },
      parent: { type: 'string', desc: 'New hand: the bone it hangs from.' },
      at: { type: 'point', desc: 'New hand: the wrist.' },
      dir: { type: 'dir', desc: 'Wrist -> knuckles direction ([x,y,z] or "x".."-z"); default: along the existing bone.' },
      palm: { type: 'dir', desc: 'The way the palm faces (default down, -y; +z for a vertical hand).' },
      side: { type: 'enum', enum: ['L', 'R'], desc: 'Left or right hand (decides the thumb side). Default from the name (.L/.R), else L.' },
      size: { type: 'number', desc: 'Hand length, wrist to middle fingertip, in metres (an adult ~0.19; default 1.2 x the existing bone, else 0.19).' },
      curl: { type: 'number', default: 8, desc: 'Rest curl per finger joint in degrees (0 = flat; a relaxed hand ~8-15).' },
      spread: { type: 'number', default: 1, desc: 'Finger fan multiplier at rest (0 = parallel fingers, 2 = splayed). To spread them IN A CLIP, give splay:true.' },
      splay: { type: 'bool', desc: 'Two-axis knuckles: the first joint of each finger and the thumb curls AND spreads sideways (a ball joint; key it [rx,ry,rz], or let hand_clip do it: pose splay, or splay:degrees on any pose). Default false: one-axis curl hinges keyed with one number.' },
      girth: { type: 'number', default: 1, desc: 'Finger thickness multiplier on the same bones (a gloved hand ~1.25, a heavy or cartoon hand 1.4+).' },
      flesh: { type: 'bool', default: true, desc: 'Also sculpt the flesh (false = bones only).' },
      color: { type: 'color', default: 'skin', desc: 'Skin colour.' },
      material: { type: 'string', default: 'skin', desc: 'Skin material.' },
      nails: { type: 'color', default: '#f6dcd2', desc: 'Nail colour (a claw: "#2a2420").' },
      group: { type: 'string', desc: 'Mesh group (default skin_<name>, one per hand so each samples only its own small box).' },
      detail: { type: 'number', desc: 'Voxel size for the hand group (default 1.3% of the hand length: ~2.5 mm on an adult hand).' },
      mirror: { type: 'bool', default: false, desc: 'Also build the mirrored hand (.L <-> .R).' },
    },
    example: { op: 'add_hand', name: 'hand.L', curl: 10, mirror: true },
    apply(state, p) {
      const one = (q) => addHand(state, q);
      const r = one(p);
      if (!p.mirror) return r;
      const mn = mirrorName(p.name);
      if (mn === p.name) throw new Error(`add_hand mirror: '${p.name}' has no side (.L/.R) to mirror`);
      const md = (v) => (Array.isArray(v) ? [-v[0], v[1], v[2]] : v === 'x' ? '-x' : v === '-x' ? 'x' : v);
      const ma = (a) => (Array.isArray(a) ? [-a[0], a[1], a[2]] : typeof a === 'string' ? mirrorName(a) : a && typeof a === 'object' ? { at: ma(a.at), ...(a.offset ? { offset: [-a.offset[0], a.offset[1], a.offset[2]] } : {}) } : a);
      const r2 = one({ ...p, name: mn, ...(p.parent ? { parent: mirrorName(p.parent) } : {}), ...(p.at != null ? { at: ma(p.at) } : {}), ...(p.dir ? { dir: md(p.dir) } : {}), ...(p.palm ? { palm: md(p.palm) } : {}), side: (p.side || (/\.R$/.test(p.name) ? 'R' : 'L')) === 'L' ? 'R' : 'L', ...(p.group ? { group: `${p.group}_m` } : {}) });
      return { ...r, mirror: r2.hand };
    },
  },
  hand_clip: {
    group: 'hands',
    summary: 'Animate add_hand hands: fist, point, grab (holding a bar), grip (closed round a handle of the given radius until the fingers touch it), claw, open (stretched back), splay (fingers fanned wide), or wiggle (fingers ripple in turn); splay:degrees fans the fingers in any pose (needs add_hand splay:true). Writes an ordinary clip of joint keys you can edit or copy.',
    params: {
      name: { type: 'string', desc: 'Clip name (required unless into).' },
      pose: { type: 'enum', enum: ['fist', 'point', 'grab', 'grip', 'claw', 'open', 'splay', 'wiggle'], required: true, desc: 'The pose (from the rest curl). splay = fingers straight and fanned wide (needs add_hand splay:true).' },
      radius: { type: 'number', desc: 'pose grip: the handle\'s radius in metres (a sword hilt 0.014, a broom 0.012, a club 0.022). Also moves the grip.L / grip.R socket to where the handle lies: a prop with its handle along +Y and its origin at the grip sits in the fist.' },
      splay: { type: 'number', desc: 'Degrees the fingers fan apart at the knuckles on top of the pose (index toward the thumb, ring and little the other way, thumb out; pose splay defaults to 22; negative squeezes them together). Needs the hand made with add_hand splay:true.' },
      hands: { type: 'strings', desc: 'Palm bones (default every add_hand hand).' },
      duration: { type: 'number', default: 1.2, desc: 'Seconds.' },
      hold: { type: 'bool', default: false, desc: 'true = hold the pose the whole clip (a pose to blend); false = rest -> pose -> rest.' },
      amount: { type: 'number', default: 1, desc: 'Scale every angle (0.5 = half closed).' },
      loop: { type: 'bool', default: true },
      into: { type: 'string', desc: 'Merge the finger keys into this existing clip instead (its duration): fingers that ripple or grip while a walk / gait_clip / attack plays.' },
      phase: { type: 'number', default: 0, desc: 'With into + wiggle: shift the ripple by this fraction of the cycle (different hands out of step).' },
    },
    example: { op: 'hand_clip', name: 'fist', pose: 'fist' },
    apply(state, p) {
      if (!p.name && p.into == null) throw new Error('hand_clip: give name (a new clip) or into (merge into an existing one)');
      const all = state.hands || [];
      if (!all.length) throw new Error('hand_clip: no hands yet (add_hand first; humanoid fingers:true makes them too)');
      const pick = p.hands ? p.hands.map((n) => { const h = all.find((x) => x.name === n); if (!h) { const c = closestName(n, all.map((x) => x.name)); throw new Error(`hand_clip: no hand '${n}'${c ? `; did you mean '${c}'?` : ''} (hands: ${all.map((x) => x.name).join(', ')})`); } return h; }) : all;
      const host = p.into != null ? state.clips.find((c) => c.name === p.into) : null;
      if (p.into != null && !host) { const c = closestName(p.into, state.clips.map((x) => x.name)); throw new Error(`hand_clip: no clip '${p.into}' to merge into${c ? `; did you mean '${c}'?` : ''}`); }
      const D = host ? host.duration ?? clipSampler(host, state.bones).duration : p.duration, keys = {}, sockets = [];
      if (p.pose === 'grip' && !(p.radius > 0)) throw new Error('hand_clip grip: give radius, half the thickness of the handle in metres (e.g. 0.015)'); if (p.radius != null && p.pose !== 'grip') throw new Error("hand_clip.radius goes with pose:'grip'");
      const still = p.hold || p.pose === 'grip';
      const ok = new Set(state.bones.map((b) => b.name)), byName = new Map(state.bones.map((b) => [b.name, b]));
      const spr = p.splay ?? (p.pose === 'splay' ? 22 : 0);
      if (!Number.isFinite(spr)) throw new Error('hand_clip.splay: degrees (a number)');
      if (spr) for (const h of pick) if (!h.splay) throw new Error(`hand_clip: hand '${h.name}' has one-axis knuckles, so its fingers cannot spread in a clip; rebuild it with add_hand {name:'${h.name}', splay:true} (two-axis knuckles), or drop splay`);
      const FAN = { thumb: 1.1, index: 1, middle: 0.15, ring: -0.7, little: -1.3 };
      // a key for one finger bone: one number on a curl hinge; on a two-axis knuckle [rx,ry,rz] = spread, then curl
      const keyOf = (bn, f, curlDeg, splayDeg) => {
        const J = byName.get(bn)?.joint;
        if (J?.type !== 'ball' || !J.curl) return curlDeg;
        const q = quatMul(quatAxisAngle(J.splay, splayDeg * FAN[f] * DEG), quatAxisAngle(J.curl, curlDeg * DEG));
        return quatToEuler(q).map((x) => Math.round(x * 100) / 100);
      };
      const grips = new Map(); if (p.pose === 'grip') for (const h of pick) { const g = gripCurl(byName, h, p.radius); grips.set(h.name, g); const n = `grip${h.name.replace(/^hand/, '')}`; addSocket(state, { name: n, at: rv5(g.at), bone: h.name, up: rv5(g.up), forward: rv5(g.forward), keep: 'up' }); sockets.push(n); }
      for (const h of pick) for (const [f, chain] of Object.entries(h.fingers)) {
        const fi = FINGER_NAMES.indexOf(f);
        chain.forEach((bn, i) => {
          if (!ok.has(bn)) return;
          if (p.pose === 'wiggle') { // each finger curls in turn: index -> little, thumb last
            const base = (f === 'thumb' ? [20, 25, 25] : [40, 55, 35])[i] * p.amount, N = 16;
            keys[bn] = Array.from({ length: N + 1 }, (_, k) => { const t = (k / N) * D, ph = (k / N + (p.phase || 0)) * 2 * Math.PI - (fi === 0 ? 4 : fi - 1) * 0.9; return [r4(t), keyOf(bn, f, r4(base * (0.5 - 0.5 * Math.cos(ph))), i === 0 ? spr * p.amount : 0)]; });
            return;
          }
          const P = POSES[p.pose], tgt = (P ? (f === 'thumb' ? P.thumb : P[f] || P.finger)[i] : grips.get(h.name).bends[f][i]) * p.amount, sp = i === 0 ? spr * p.amount : 0;
          const on = keyOf(bn, f, tgt, sp), off = keyOf(bn, f, 0, 0);
          keys[bn] = still ? [[0, on], [D, on]] : [[0, off], [r4(D * 0.4), on], [r4(D * 0.6), on], [D, off]];
        });
      }
      if (host) { host.keys = { ...(host.keys || {}), ...keys }; return { clip: host.name, merged: Object.keys(keys).length, ...(sockets.length ? { sockets } : {}), ...(host.procedural && host.motion !== 2 ? { warn: `'${host.name}' is a procedural clip, which plays no keys of its own: the fingers will not move in it. Make a clip over it instead: beat_clip {base:'${host.name}'}, then hand_clip into that` } : {}) }; }
      state.clips = state.clips.filter((c) => c.name !== p.name);
      state.clips.push({ name: p.name, duration: D, loop: p.loop, keys, root: null, interp: 'smooth' });
      return { clip: p.name, bones: Object.keys(keys).length, ...(sockets.length ? { sockets } : {}) };
    },
  },
};
