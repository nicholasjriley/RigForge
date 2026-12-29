// Mechanical rigging ops: joint types + limits, control (target) bones, IK chains, aim (turrets / heads),
// pistons, and IK gaits. Merged into OPS by ops.js. Constraints live on bones (rig.js) and are solved per frame,
// then baked to plain FK tracks on export.
import { resolvePoint, parseRef, parseColor, primsOf, shiftPrims } from './ops.js';
import { sortBones } from './skeleton.js';
import { worldPose, clipSampler, proceduralBones } from './anim.js';
import { AXIS_NAMES, axisOf, mirrorAxis, mirrorLimits, GAITS, gaitPhases, jointType, trackPath, trackLinks } from './rig.js';
import { JOINT_KINDS } from './jointkinds.js';
import { mirrorName, closestName, add, sub, lerp, dist, norm, cross, dot, scale, r4, rv, quatMul, quatInv, DEG } from './math.js';

const POINT = 'Point: [x,y,z] metres, a joint ref "bone.head|tail|mid" / "bone@0.3", or {at: ref, offset:[x,y,z]}.';
const MIRROR = { type: 'bool', default: false, desc: 'Also apply to the mirrored side (.L<->.R names, x -> -x; joint axes mirrored so the SAME angle gives the mirrored motion).' };

function reqBone(state, name) {
  const names = state.bones.map((b) => b.name);
  if (!names.includes(name)) {
    const hint = closestName(name, names);
    throw new Error(`unknown bone '${name}'` + (hint ? `; did you mean '${hint}'?` : `. Known: ${names.slice(0, 40).join(', ')}`));
  }
  return state.bones.find((b) => b.name === name);
}
const byName = (state) => new Map(state.bones.map((b) => [b.name, b]));
function point(state, ref, what) {
  if (ref == null) return null;
  if (typeof ref === 'string' && !parseRef(ref)) throw new Error(`${what}: bad point ref '${ref}' (${POINT})`);
  const base = typeof ref === 'object' && !Array.isArray(ref) ? ref.at : ref;
  if (typeof base === 'string') reqBone(state, parseRef(base)?.bone ?? base);
  return resolvePoint(byName(state), ref);
}
const mp = (v) => (v == null ? v : Array.isArray(v) ? [-v[0], v[1], v[2]] : typeof v === 'string' ? mirrorName(v)
  : typeof v === 'object' && 'at' in v ? { at: mirrorName(v.at), offset: v.offset ? [-v.offset[0], v.offset[1], v.offset[2]] : undefined } : v);
const sided = (n) => n.match(/(\.[LR])$/)?.[1] || '';
const base = (n) => n.replace(/(\.[LR])$/, '');

// Run fn for p and (if mirror) for its mirror image, unless the mirror maps onto itself.
// keyOf names what the op acts on; a centred bone/name (no .L/.R) is applied once.
function mirrored(fn, mirrorFn, keyOf) {
  return (state, p) => {
    const r = fn(state, p);
    if (!p.mirror) return r;
    const q = mirrorFn(p);
    if (keyOf(q) === keyOf(p)) return { ...r, mirrored: false, note: 'centred: mirrors onto itself, applied once' };
    return { ...r, mirror: fn(state, q) };
  };
}

function makeControl(state, name, at, parent = null) {
  if (state.bones.some((b) => b.name === name)) throw new Error(`bone '${name}' already exists`);
  const b = { name, parent, head: [...at], tail: add(at, [0, 0.04, 0]), control: true };
  state.bones.push(b);
  return b;
}
function chainOf(state, names) {
  if (!names.length) throw new Error('chain is empty');
  const bs = names.map((n) => reqBone(state, n));
  for (let i = 1; i < bs.length; i++) if (bs[i].parent !== bs[i - 1].name)
    throw new Error(`chain must be parent -> child: '${bs[i].name}' has parent '${bs[i].parent}', not '${bs[i - 1].name}'`);
  return bs;
}
const chainLength = (bs) => bs.reduce((a, b) => a + dist(b.head, b.tail), 0);

// Sample a clip and report what the solver did: IK residuals, aim errors, joint-limit clamps.
// Sample a clip at the export rate (30 fps) and report what the solver did: IK/aim misses, joint-limit clamps, and
// SNAPS - a solved joint jumping more than 30 deg between two frames. Each frame is solved from the clip's own keyed
// pose (no memory of the last frame), so a target that crosses a joint limit or swings behind a turret makes the
// chain flip to the other solution in one frame; the GLB would show a whip.
export const SNAP_DEG = 30;
export function clipReport(state, clip, { fps = 30 } = {}) {
  const bones = sortBones(state.bones);
  if (!bones.length) return null;
  const { fn, duration } = clipSampler(clip, bones);
  // solved: bones in any IK/aim chain; live: those a solver actually moves in THIS clip (ik:false and disable switch
  // chains off, and then a fast move is the keys' own, not a solver flipping solutions)
  const solved = new Set(), live = new Set(), off = new Set(clip.disable || []);
  for (const b of bones) for (const c of [b.ik, b.aim]) if (c) for (const n of c.chain) { solved.add(n); if (clip.ik !== false && !off.has(c.name)) live.add(n); }
  const par = new Map(bones.map((b) => [b.name, b.parent]));
  const ik = {}, limits = {}, snaps = {};
  const N = Math.max(8, Math.round(duration * fps));
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const t = (duration * i) / N, W = worldPose(bones, fn(t));
    for (const r of W.ik) {
      const e = r.err ?? 0, a = r.aimErrDeg ?? 0;
      const k = ik[r.name] ||= { maxErr: 0, maxAimDeg: 0, t: 0 };
      if (e > k.maxErr) { k.maxErr = e; k.t = t; }
      if (a > k.maxAimDeg) { k.maxAimDeg = a; k.t = t; }
    }
    for (const c of W.clamped) {
      const over = Array.isArray(c.asked) ? Math.max(...c.asked.map((x, j) => Math.abs(x - c.got[j]))) : Math.abs(c.asked - c.got);
      const L = limits[c.bone] ||= { over: 0, t: 0, asked: c.asked, got: c.got };
      if (typeof c.asked === 'number') { L.lo = Math.min(L.lo ?? c.asked, c.asked); L.hi = Math.max(L.hi ?? c.asked, c.asked); }
      if (over > L.over) Object.assign(L, { over, t, asked: c.asked, got: c.got, gate: !!c.when });
    }
    if (prev) for (const n of solved) {
      // local rotation change of the solved joint between consecutive frames
      const lq = (M) => { const w = M.get(n).q, p = par.get(n) ? M.get(par.get(n)).q : [0, 0, 0, 1]; return quatMul(quatInv(p), w); };
      const a = lq(W), b = lq(prev), d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
      const deg = (2 * Math.acos(Math.min(1, d))) / DEG;
      if (deg > SNAP_DEG && deg > (snaps[n]?.deg || 0)) snaps[n] = { deg, t, keyed: !live.has(n) };
    }
    prev = W;
  }
  const out = {};
  const all = Object.entries(ik);
  // only the misses are interesting (> 1 mm or > 0.5 deg); the rest is a count
  const ikOut = all.filter(([, k]) => k.maxErr > 1e-3 || k.maxAimDeg > 0.5).map(([name, k]) => ({ name, maxErr: r4(k.maxErr), ...(k.maxAimDeg ? { maxAimDeg: r4(k.maxAimDeg) } : {}), t: r4(k.t) }));
  if (all.length) out.solved = `${all.length - ikOut.length}/${all.length} constraints on target in every frame`;
  if (ikOut.length) out.ik = ikOut;
  // (a rounding error, a limit of 0.5216 asked for 0.52161, is no miss: under 0.05 mm or 0.05 degrees nothing is lost)
  const slide = new Set(bones.filter((b) => b.joint?.type === 'slide').map((b) => b.name));
  const lim = Object.entries(limits).filter(([bone, L]) => L.over > (slide.has(bone) ? 5e-5 : 0.05)).map(([bone, L]) => {
    const row = { bone, t: r4(L.t), asked: Array.isArray(L.asked) ? rv(L.asked) : r4(L.asked), clampedTo: Array.isArray(L.got) ? rv(L.got) : r4(L.got) };
    // much of a keyed move lost (a fan keyed four turns on limits 0..360 stands still after the first): check warns, with the op
    const j = bones.find((b) => b.name === bone).joint, most = Math.max(Math.abs(L.lo ?? 0), Math.abs(L.hi ?? 0));
    if (!L.gate && L.hi != null && (j.type === 'hinge' ? L.over >= 45 : L.over >= 0.02 && L.over >= most * 0.5)) Object.defineProperty(row, 'lost', { value: { lo: L.lo, hi: L.hi } });
    return row;
  });
  if (lim.length) out.limits = lim;
  const sn = Object.entries(snaps).map(([bone, s]) => ({ bone, t: r4(s.t), deg: Math.round(s.deg), ...(s.keyed ? { keyed: true } : {}) }));
  if (sn.length) out.snaps = sn;
  return Object.keys(out).length ? out : null;
}

// Smallest body drop that lets every leg reach both ends of its stride (with 3% slack). With an orient goal the last
// bone keeps its bind direction, so the chain above it must reach the last joint, not the tip.
function autoCrouch(chains, legs, byN, g) {
  let need = 0;
  chains.forEach((bs, li) => {
    const k = legs[li], last = bs[bs.length - 1], hip = bs[0].head, foot = byN.get(k.target).head;
    const off = k.orient ? sub(k.tip, last.head) : [0, 0, 0];
    let reach = 0;
    for (let i = 1; i < bs.length; i++) reach += dist(bs[i - 1].head, bs[i].head); // hip ... last joint
    if (!k.orient) reach += dist(last.head, k.tip);
    reach *= 0.97;
    for (const f of [-0.5, 0.5]) {
      const w = sub(add(foot, [g.dir[0] * f * g.stride, 0, g.dir[2] * f * g.stride]), off);
      const d = sub(hip, w), horiz = Math.hypot(d[0], d[2]);
      if (horiz >= reach) { need = Math.max(need, d[1]); continue; } // can't reach sideways at all: drop to level
      need = Math.max(need, d[1] - Math.sqrt(reach * reach - horiz * horiz));
    }
  });
  return Math.max(0, need) + g.bob * 0.5;
}

// ---------- clip validation (add_clip, gait_clip) ----------
// Every key family is checked up front, so a bad key fails the op with a message instead of crashing check/export later.
const v3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
export function checkClipKeys(state, p, op) {
  if (!(typeof p.duration === 'number' && p.duration > 0)) throw new Error(`${op}.duration must be > 0 seconds`);
  const m = byName(state), warnings = [];
  const list = (fam, who, keys, ok, want) => {
    const at = `${op}.${fam}${who ? '.' + who : ''}`;
    if (!Array.isArray(keys) || !keys.length) throw new Error(`${at}: needs a list of keys [[time, ${want}], ...], got ${JSON.stringify(keys)}`);
    keys.forEach((k, i) => {
      if (!Array.isArray(k) || k.length !== 2 || typeof k[0] !== 'number' || !Number.isFinite(k[0])) throw new Error(`${at}: key ${i} must be [time, ${want}], got ${JSON.stringify(k)}`);
      if (!ok(k[1])) throw new Error(`${at}: key ${i} value must be ${want}, got ${JSON.stringify(k[1])}`);
      if (i && k[0] < keys[i - 1][0]) throw new Error(`${at}: key times must increase (key ${i} at ${k[0]}s comes after ${keys[i - 1][0]}s)`);
    });
    // (1 ms of slack: a key typed as 1.6667 on a 5/3 s clip is its last key: the end frame samples all but a hair of it)
    const out = keys.filter((k) => k[0] < -1e-3 || k[0] > p.duration + 1e-3).length;
    if (out) warnings.push(`${fam}${who ? '.' + who : ''}: ${out} key(s) outside 0..${+p.duration.toFixed(4)}s never play (the clip's duration; get_doc clipInfo lists every clip's)`);
  };
  const fam = (name, obj, ok, want) => {
    if (obj == null) return;
    if (typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`${op}.${name}: expected {boneName: [[time, ${want}], ...]}`);
    for (const [b, keys] of Object.entries(obj)) { reqBone(state, b); list(name, b, keys, (v) => ok(v, m.get(b)), want); }
  };
  fam('keys', p.keys, (v, b) => {
    if (v3(v)) return true;
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (!['hinge', 'slide'].includes(b.joint?.type)) throw new Error(`${op}.keys.${b.name}: a single number needs a hinge or slide joint on '${b.name}' (set_joint first), else key [rx,ry,rz]`);
    return true;
  }, '[rx,ry,rz] euler degrees (or one number for a hinge/slide joint)');
  // Euler keys interpolate per channel, as typed: 170 -> -170 turns 340 degrees the long way round (through 0), not 20
  // across the seam. A turntable (0 -> 360) is meant; a pair either side of +-180 almost never is: say how to write it.
  for (const [b, keys] of Object.entries(p.keys || {})) {
    const hit = [];
    for (let i = 1; i < keys.length && hit.length < 3; i++) {
      const a = keys[i - 1][1], c = keys[i][1];
      if (v3(a) && v3(c)) for (let k = 0; k < 3; k++) if (Math.abs(a[k]) > 90 && Math.abs(c[k]) > 90 && Math.abs(a[k]) <= 180 && Math.abs(c[k]) <= 180 && Math.sign(a[k]) !== Math.sign(c[k])) { hit.push(`${'xyz'[k]} ${a[k]} -> ${c[k]} at ${keys[i][0]}s (write ${c[k] + 360 * Math.sign(a[k])} for the short way)`); break; }
    }
    if (hit.length) warnings.push(`keys.${b}: Euler keys interpolate per channel as typed, so ${hit.join('; ')} turns the long way round, through 0. Keep keys continuous (170 -> 190, not -170)`);
  }
  fam('quats', p.quats, (v) => Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) && Math.abs(Math.hypot(...v) - 1) < 0.01, '[x,y,z,w] unit quaternion');
  fam('moves', p.moves, v3, '[dx,dy,dz]');
  fam('scales', p.scales, (v, b) => {
    if (!((typeof v === 'number' && v >= 0) || (v3(v) && v.every((x) => x >= 0)))) return false;
    const kids = state.bones.filter((x) => x.parent === b.name).map((x) => x.name);
    if (kids.length && !p.scaleChildren) throw new Error(`${op}.scales.${b.name}: '${b.name}' has child bones (${kids.slice(0, 4).join(', ')}). To inflate / squash it with its children carried along (and scaled too), give scaleChildren:true; to scale just this part, scale a child bone that carries only it`);
    return true;
  }, 'a scale s or [sx,sy,sz] (>= 0)');
  fam('positions', p.positions, (v) => typeof v === 'string' || v3(v) || (v && typeof v === 'object' && !Array.isArray(v) && 'at' in v), 'a point [x,y,z] or joint ref');
  if (p.root != null) list('root', '', p.root, v3, '[dx,dy,dz]');
  const positions = p.positions ? Object.fromEntries(Object.entries(p.positions).map(([b, keys]) => [b, keys.map(([t, v]) => [t, point(state, v, `${op}.positions.${b}`)])])) : null;
  return { positions, warnings };
}

// procedural_clip on a skeleton without the template bones used to make a silent root-bob-only clip.
export function proceduralCoverage(state, kind) {
  const names = new Set(state.bones.map((b) => b.name));
  const want = proceduralBones(kind, names);
  const have = want.filter((n) => names.has(n)), core = want.filter((n) => !/^tail_\d+$/.test(n));
  if (!have.length) throw new Error(`procedural_clip '${kind}' animates ${kind === 'wag' ? 'tail_1..tail_N bones' : core.join(', ')}, and this skeleton has none of them${kind === 'wag' ? '' : ' (it would only bob the root)'}. Use add_clip (hinge numbers, moves) or gait_clip with add_ik legs for a custom rig.`);
  const miss = core.filter((n) => !names.has(n));
  return miss.length ? { animates: have.length, warn: `this skeleton lacks ${miss.length} of the bones '${kind}' moves, so they are skipped: ${miss.join(', ')}` } : null;
}

// a pole off the bend the chain was built with swings it there, so no clip starts at the bind pose: say so
function poleSwing(bs, tip, pole) {
  if (bs.length < 2 || jointType(bs[0]) !== 'free') return null;
  const root = bs[0].head, ax = sub(tip, root), L = dist(tip, root);
  if (L < 1e-6) return null;
  const n = scale(ax, 1 / L), off = (x) => { const v = sub(x, root); return sub(v, scale(n, dot(v, n))); };
  const a = off(bs[1].head), b = off(pole), la = Math.hypot(...a), lb = Math.hypot(...b);
  if (la < 0.01 * L || lb < 1e-6) return null; // a straight chain has no bend to keep
  const deg = Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb)))) / DEG;
  return deg > 10 ? `pole turns the chain ${Math.round(deg)} degrees from how it was built, so every clip starts off the bind pose; a pole at [${[0, 1, 2].map((i) => r4(bs[1].head[i] + a[i] * 2)).join(', ')}] keeps it` : null;
}

// add_track loopLength / turns: slide one pulley (the idler) in the loop's plane until the loop has the wanted length.
// The idler bone and everything under it move by the same offset, with the solids they carry. ps (the op's pulley list,
// counter-clockwise) gets the idler's new centre. -> {bone, by, moved}
function placeIdler(state, p, ps, u, v) {
  if (p.loopLength != null && p.turns != null) throw new Error('add_track: give loopLength or turns, not both');
  const drive = ps.find((q) => q.bone === p.drive), want = p.loopLength ?? p.turns * 2 * Math.PI * drive.spin;
  if (!(want > 0)) throw new Error('add_track.loopLength / turns: > 0');
  const bone = (n) => state.bones.find((x) => x.name === n);
  const carries = (t, name) => { for (let b = bone(name), d = 0; b && d < 99; b = bone(b.parent), d++) if (b === t) return true; return false; };
  const tb = p.tensioner != null ? bone(p.tensioner) : null;
  const far = ps.filter((q) => q !== drive).sort((a, b) => Math.hypot(b._c[0] - drive._c[0], b._c[1] - drive._c[1]) - Math.hypot(a._c[0] - drive._c[0], a._c[1] - drive._c[1]))[0];
  const name = p.idler ?? (tb ? ps.find((q) => q !== drive && carries(tb, q.bone))?.bone : null) ?? far.bone;
  const qi = ps.findIndex((q) => q.bone === name);
  if (qi < 0 || name === p.drive) throw new Error(`add_track.idler '${name}' must be one of the pulleys other than the drive (${ps.filter((q) => q !== drive).map((q) => q.bone).join(', ')})`);
  let dir = tb && jointType(tb) === 'slide' && carries(tb, name) ? (() => { const a = axisOf(tb); return [dot(a, u), dot(a, v)]; })() : [ps[qi]._c[0] - drive._c[0], ps[qi]._c[1] - drive._c[1]];
  const dl = Math.hypot(...dir);
  if (dl < 1e-9) throw new Error(`add_track.idler: no direction to slide '${name}' in (the tensioner's axis is square to the loop's plane, or it sits on the drive's centre)`);
  dir = [dir[0] / dl, dir[1] / dl];
  const c0 = [...ps[qi]._c], R = ps.map((q) => q.radius), down = [-u[1], -v[1]];
  const at = (s) => [c0[0] + dir[0] * s, c0[1] + dir[1] * s];
  const lenAt = (s) => trackPath(ps.map((q, i) => (i === qi ? at(s) : q._c)), R, { sag: p.sag, down }).length;
  const L0 = lenAt(0);
  // how far the idler may slide each way before it runs into another pulley (|c0 + dir s - c_i| = R_i + R_idler)
  let sMin = -Infinity, sMax = Infinity;
  ps.forEach((q, i) => {
    if (i === qi) return;
    const w = [c0[0] - q._c[0], c0[1] - q._c[1]], b = dir[0] * w[0] + dir[1] * w[1], c = w[0] * w[0] + w[1] * w[1] - (R[i] + R[qi]) ** 2, disc = b * b - c;
    if (c <= 0 || disc <= 0) return; // (already touching, or never meets it)
    const s1 = -b - Math.sqrt(disc), s2 = -b + Math.sqrt(disc);
    if (s1 > 0) sMax = Math.min(sMax, s1 - 1e-4);
    if (s2 < 0) sMin = Math.max(sMin, s2 + 1e-4);
  });
  const span = 10 * Math.max(L0, want);
  let lo = 0, hi = 0;
  const reach = (s, more) => new Error(`add_track.${p.turns != null ? `turns ${p.turns} (a loop of ${r4(want)} m)` : `loopLength ${r4(want)} m`} is out of reach: sliding '${name}' ${more ? 'away from' : 'toward'} the drive gives at most ${r4(lenAt(s))} m${Number.isFinite(more ? sMax : sMin) ? ' before it meets another pulley' : ''} (the loop is ${r4(L0)} m as placed). ${more ? 'Use bigger pulleys or more pulleys' : 'Use fewer turns, smaller pulleys, or move the pulleys closer by hand'}`);
  if (want > L0) { hi = Math.min(sMax, span); if (lenAt(hi) < want) throw reach(hi, true); }
  else if (want < L0) { lo = Math.max(sMin, -span); if (lenAt(lo) > want) throw reach(lo, false); }
  for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (lenAt(m) < want) lo = m; else hi = m; }
  const s = (lo + hi) / 2, d3 = add(scale(u, dir[0] * s), scale(v, dir[1] * s));
  ps[qi]._c = at(s);
  if (Math.abs(s) < 1e-9) return { bone: name, by: [0, 0, 0], length: r4(lenAt(s)) };
  // move the idler with its subtree and the solids they carry
  const sub3 = new Set([name]);
  for (let grew = true; grew;) { grew = false; for (const b of state.bones) if (b.parent && sub3.has(b.parent) && !sub3.has(b.name)) { sub3.add(b.name); grew = true; } }
  for (const b of state.bones) if (sub3.has(b.name)) { b.head = add(b.head, d3); b.tail = add(b.tail, d3); }
  const moved = [];
  for (const sd of state.solids) if (sub3.has(sd.bone)) { shiftPrims(primsOf(sd.csg), d3); moved.push(sd.name); }
  return { bone: name, by: rv(d3), length: r4(lenAt(s)), ...(moved.length ? { solidsMoved: moved } : {}), ...(state.shapes?.some((sh) => sub3.has(sh.bone)) ? { note: `flesh shapes on '${name}' or below were not moved: move them by [${rv(d3)}] too` } : {}) };
}

export const MECH_OPS = {
  set_joint: {
    group: 'mechanical',
    summary: 'Give a bone a joint type + limits: hinge (1 axis, degrees), slide (piston/telescope/gripper finger, metres), ball (3 axes, optional per-axis limits), fixed, or free (remove). Hinge/slide bones are keyed with ONE number in add_clip, IK respects the limits, check flexes hinges only about their axis.',
    params: {
      bone: { type: 'string', required: true, desc: 'Bone name.' },
      type: { type: 'enum', enum: ['hinge', 'slide', 'ball', 'fixed', 'free'], default: 'hinge', desc: 'Joint type (free = no joint, default for every bone).' },
      axis: { type: 'axis', desc: `Hinge/slide axis in the parent's frame (= world axes at bind pose): ${AXIS_NAMES.join(', ')} ('roll' = along the bone: turntables, wrist roll) or [x,y,z]. Default 'x' (pitch: swing forward/back). Signs about +x: a positive angle tips an upward bone forward, a downward bone (leg) backward, and a bone pointing forward (+Z: a boom, a jib) DOWN, so a forward boom is raised by negative angles (min -60, max 10) or by axis '-x'.` },
      min: { type: 'number', desc: 'Hinge: lowest angle in degrees. Slide: lowest offset in metres.' },
      max: { type: 'number', desc: 'Hinge: highest angle in degrees. Slide: highest offset in metres.' },
      limits: { type: 'object', desc: 'Ball: {x:[min,max], y:[min,max], z:[min,max]} XYZ-euler degrees.' },
      when: { type: 'array', desc: "Conditional limits: [{bone, above | below: value, min?, max?}]: while that joint's value is above (or below) the threshold, this joint's range narrows to min..max (a parted gun may not depress below level; a door may only open once its latch is up). A gate can only NARROW: its min/max are intersected with this joint's own min/max, so the base min/max must be the widest range the joint ever has, and a gate as wide as the base (or wider) does nothing. E.g. a barrel that may only dip once the turret has turned past 20 deg: min:-20, max:20, when:[{bone:'turret', below:20, min:0}] (base -20..20; gated 0..20 while the turret is under 20). Keyed values past it are clamped and reported like any limit. (IK bounds use the plain min/max. A check clash fix offers this form when another joint clears the clash: a folded back gated on the seat being out, instead of a narrower limit that cuts its travel.)" },
      interlock: { type: 'object', desc: "{otherBone: value, ...} joints that must already be at these values before this one may travel (a locking collar slid clear before the barrel halves part, a latch open before its clamp moves). check's limit test poses them there; clip-clash still tests the real sequence." },
      period: { type: 'number', desc: 'Slide or hinge: the travel after which the mechanism looks the same again, in metres for a slide (a conveyor belt moving one cassette pitch, a chain one link) and in degrees for a hinge (a wheel with 8 identical bolts = 45, a sprocket = one tooth). Looping clips may then end a whole number of periods from where they start: the loop test (mech_audit loops) treats the joint as cyclic, so no snap-back key is needed. The GLB still plays the keys as given.' },
      follow: { type: 'object', desc: "{bone, ratio = 1, offset = 0}: this hinge or slide is geared to another hinge or slide: value = ratio x that joint's value + offset, in every clip and at the leader's limits. Keys on this joint add a trim on top. Units are this joint's per the leader's (degrees per degree, metres per metre, or mixed: a rack is metres per degree). Counter-rotating pylons (ratio -1), two-stage telescopes (0.5), gear trains, doors linked to a strut. The leader may be IK-solved. curve: [[leader, follower], ...] instead of ratio/offset: a schedule, interpolated linearly between points and held past the ends (a gear door that stays open until the leg is nearly up, then shuts; a swivel nozzle's non-linear bearings)." },
      kind: { type: 'enum', enum: JOINT_KINDS, desc: "What the joint is, so check does not call it a clash when it works: 'mouth' = a jaw (it, its tongue and its teeth may turn inside the head they hang from), 'lid' = an eyelid (it may slide over its eyeball, the other lid and the head). Nothing else is excused: a jaw through the neck is still reported. Use it instead of allow_overlap with '*'. Hinge or ball joints." },
      mirror: MIRROR,
    },
    example: { op: 'set_joint', bone: 'lowerArm.L', type: 'hinge', axis: 'x', min: -150, max: 0, mirror: true },
    apply: mirrored((state, p) => {
      const b = reqBone(state, p.bone);
      if (p.type === 'free') { delete b.joint; return { bone: b.name, joint: null }; }
      const j = { type: p.type };
      if (p.type === 'hinge' || p.type === 'slide') {
        j.axis = p.axis ?? 'x';
        if (!(Array.isArray(j.axis) ? j.axis.length === 3 && j.axis.every((x) => typeof x === 'number') && Math.hypot(...j.axis) > 1e-9 : AXIS_NAMES.includes(j.axis)))
          throw new Error(`set_joint.axis: expected ${AXIS_NAMES.join('|')} or [x,y,z], got ${JSON.stringify(p.axis)}`);
        if (p.min != null) j.min = p.min;
        if (p.max != null) j.max = p.max;
        if (j.min != null && j.max != null && j.min > j.max) throw new Error(`set_joint: min ${j.min} > max ${j.max}`);
      } else if (p.axis != null || p.min != null || p.max != null) {
        if (p.type !== 'ball' || p.axis != null) throw new Error(`set_joint ${p.type}: axis/min/max are for hinge and slide joints${p.type === 'ball' ? ' (ball uses limits:{x,y,z})' : ''}`);
      }
      if (p.limits) {
        if (p.type !== 'ball') throw new Error('set_joint: limits {x,y,z} are for ball joints (hinge/slide use min/max)');
        for (const [k, r] of Object.entries(p.limits)) if (!'xyz'.includes(k) || k.length !== 1 || !Array.isArray(r) || r.length !== 2 || r[0] > r[1]) throw new Error(`set_joint.limits.${k}: expected [min,max] for x, y or z`);
        j.limits = p.limits;
      }
      if (p.kind != null) {
        if (p.type !== 'hinge' && p.type !== 'ball') throw new Error("set_joint.kind: for hinge and ball joints (a jaw, an eyelid)");
        j.kind = p.kind;
      }
      if (p.period != null) {
        if (p.type !== 'slide' && p.type !== 'hinge') throw new Error('set_joint.period: for slide and hinge joints');
        if (!(p.period > 0)) throw new Error('set_joint.period: metres (slide) or degrees (hinge), > 0');
        j.period = p.period;
      }
      if (p.when) {
        if (p.type !== 'hinge' && p.type !== 'slide') throw new Error('set_joint.when: conditional limits are for hinge and slide joints');
        for (const w of p.when) {
          if (!w || typeof w.bone !== 'string' || (w.above == null && w.below == null) || (w.min == null && w.max == null)) throw new Error(`set_joint.when: each is {bone, above | below, min | max}, got ${JSON.stringify(w)}`);
          for (const k of ['above', 'below', 'min', 'max']) if (w[k] != null && !Number.isFinite(w[k])) throw new Error(`set_joint.when.${k}: a number`);
        }
        j.when = p.when.map((w) => ({ bone: w.bone, ...(w.above != null ? { above: w.above } : {}), ...(w.below != null ? { below: w.below } : {}), ...(w.min != null ? { min: w.min } : {}), ...(w.max != null ? { max: w.max } : {}) }));
      }
      if (p.interlock) {
        for (const [n, v] of Object.entries(p.interlock)) if (typeof v !== 'number') throw new Error(`set_joint.interlock.${n}: a number (hinge degrees or slide metres)`); // (bones may be added by later ops: check reports unknown names)
        j.interlock = p.interlock;
      }
      if (p.follow) {
        if (p.type !== 'hinge' && p.type !== 'slide') throw new Error('set_joint.follow: only a hinge or slide can follow another joint');
        if (typeof p.follow.bone !== 'string' || p.follow.bone === p.bone) throw new Error('set_joint.follow: {bone: <another joint>, ratio, offset}');
        for (const k of ['ratio', 'offset']) if (p.follow[k] != null && !Number.isFinite(p.follow[k])) throw new Error(`set_joint.follow.${k}: a number`);
        let curve = null;
        if (p.follow.curve != null) {
          const c = p.follow.curve;
          if (!Array.isArray(c) || c.length < 2 || c.some((q) => !Array.isArray(q) || q.length !== 2 || !q.every(Number.isFinite))) throw new Error('set_joint.follow.curve: [[leader value, follower value], ...], at least 2 points');
          curve = [...c].sort((a, b) => a[0] - b[0]);
          if (curve.some((q, i) => i && q[0] === curve[i - 1][0])) throw new Error('set_joint.follow.curve: leader values must differ');
        }
        j.follow = { bone: p.follow.bone, ratio: p.follow.ratio ?? 1, offset: p.follow.offset ?? 0, ...(curve ? { curve } : {}) }; // (the leader may be added by a later op: check reports unknown names)
      }
      b.joint = j;
      const a = j.axis ? rv(axisOf(b)) : undefined;
      return { bone: b.name, joint: j, ...(a ? { axisWorld: a } : {}), ...(j.type === 'hinge' && j.min == null && j.max == null ? { note: 'no limits: IK may use any angle; add min/max for a real mechanism' } : {}) };
    }, (p) => {
      const slide = p.type === 'slide';
      return { ...p, bone: mirrorName(p.bone), ...(p.axis != null ? { axis: mirrorAxis(p.axis, slide) } : p.type === 'slide' ? { axis: '-x' } : {}), ...(p.limits ? { limits: mirrorLimits(p.limits) } : {}), ...(p.interlock ? { interlock: Object.fromEntries(Object.entries(p.interlock).map(([n, v]) => [mirrorName(n), v])) } : {}), ...(p.follow ? { follow: { ...p.follow, bone: mirrorName(p.follow.bone) } } : {}), ...(p.when ? { when: p.when.map((w) => ({ ...w, bone: mirrorName(w.bone) })) } : {}) };
    }, (p) => p.bone),
  },

  add_control: {
    group: 'mechanical',
    summary: 'Add a control (target) bone: an invisible handle that clips move with `positions`/`moves` and constraints follow (IK targets, aim targets). No parent = world space (ignores root motion).',
    params: {
      name: { type: 'string', required: true, desc: 'Unique bone name, e.g. "look_target" or "foot_target.L".' },
      at: { type: 'point', required: true, desc: 'Where it sits at bind pose. ' + POINT },
      parent: { type: 'string', desc: 'Optional parent bone (e.g. "hips" so it rides with the body). Omit = world.' },
      mirror: MIRROR,
    },
    example: { op: 'add_control', name: 'look_target', at: [0, 1.6, 2] },
    apply: mirrored((state, p) => {
      if (p.parent) reqBone(state, p.parent);
      const b = makeControl(state, p.name, point(state, p.at, 'add_control.at'), p.parent || null);
      return { bone: b.name, at: rv(b.head) };
    }, (p) => ({ ...p, name: mirrorName(p.name), at: mp(p.at), parent: p.parent ? mirrorName(p.parent) : p.parent }), (p) => p.name),
  },

  add_ik: {
    group: 'mechanical',
    summary: "IK chain: the chain's tip reaches a target bone in every clip (2-bone legs, 6-axis robot arms, spider legs). Damped-least-squares over each joint's DOFs, respecting set_joint types + limits; solved per frame and baked to FK in the GLB. Omit target to get a world control bone '<name>_target' at the tip (a sided name keeps its side last: 'leg_f.L' makes 'leg_f_target.L') (move it in add_clip with positions/moves, or with gait_clip).",
    params: {
      name: { type: 'string', desc: 'Constraint name (default = tip bone name). gait_clip legs refer to it.' },
      chain: { type: 'strings', required: true, desc: 'Bones root -> tip, each the parent of the next, e.g. ["upperLeg.L","lowerLeg.L"].' },
      target: { type: 'point', desc: 'Existing bone name (its head is the target), or a point where a new world control bone is made. Default: the tip at bind pose.' },
      tip: { type: 'point', desc: "End effector riding on the last bone (default its tail), e.g. the gripper's pinch point. " + POINT },
      orient: { type: 'axis', desc: "Also aim the tip bone: 'bind' (keep its bind direction: flat feet, level gripper; new ops also get level:true, which holds its roll, so a waddling body needs no downward foot bone), 'target' (follow the target bone's rotation), or a world direction [x,y,z] (e.g. [0,-1,0] = point straight down)." },
      level: { type: 'bool', desc: "With orient 'bind': also hold the tip bone's roll, so a foot stays flat while the body rolls (a waddle). The tools write it on new ops. The tip bone must have no joint type." },
      pole: { type: 'point', desc: 'Knee/elbow hint for a chain whose root is a free (ball) joint: the chain swings so its middle joint bends toward this point.' },
      axes: { type: 'string', desc: "Only these world components of the target count, e.g. 'y': a suspension arm keeps its wheel at a height while the body moves (a 1-hinge arm cannot hit a full 3D point), 'xz' = a plan position. Default all." },
      mirror: MIRROR,
    },
    example: { op: 'add_ik', name: 'leg.L', chain: ['upperLeg.L', 'lowerLeg.L'], tip: 'foot.L.head', mirror: true },
    apply: mirrored((state, p) => {
      const bs = chainOf(state, p.chain), last = bs[bs.length - 1];
      const name = p.name || last.name;
      for (const b of state.bones) if ((b.ik?.name === name && b !== last) || b.aim?.name === name) throw new Error(`constraint '${name}' already exists on '${b.name}'`);
      const tip = p.tip != null ? point(state, p.tip, 'add_ik.tip') : [...last.tail];
      let target;
      if (typeof p.target === 'string' && state.bones.some((b) => b.name === p.target)) target = p.target;
      else {
        const at = p.target != null ? point(state, p.target, 'add_ik.target') : tip;
        target = makeControl(state, `${base(name)}_target${sided(name)}`, at).name;
      }
      if (p.orient != null && !(p.orient === 'bind' || p.orient === 'target' || (Array.isArray(p.orient) && p.orient.length === 3)))
        throw new Error(`add_ik.orient: expected 'bind', 'target' or [x,y,z], got ${JSON.stringify(p.orient)}`);
      if (p.axes != null && !/^[xyz]{1,3}$/.test(p.axes)) throw new Error(`add_ik.axes: letters x, y, z, e.g. 'y' or 'xz' (got '${p.axes}')`);
      last.ik = { name, chain: bs.map((b) => b.name), target, tip, ...(p.orient != null ? { orient: p.orient } : {}), ...(p.level ? { level: true } : {}), ...(p.pole != null ? { pole: point(state, p.pole, 'add_ik.pole') } : {}), ...(p.axes ? { axes: p.axes } : {}) };
      const tb = state.bones.find((b) => b.name === target);
      // full reach = pivot to pivot along the chain, then the last pivot to the effector
      let reach = dist(bs[bs.length - 1].head, tip);
      for (let i = 1; i < bs.length; i++) reach += dist(bs[i - 1].head, bs[i].head);
      const d = dist(bs[0].head, tb.head);
      const dofs = bs.map((b) => `${b.name}:${jointType(b)}`);
      const warn = [d > reach ? `target is ${r4(d - reach)} m beyond the chain's full reach` : null, p.pole != null ? poleSwing(bs, tip, point(state, p.pole, 'add_ik.pole')) : null].filter(Boolean).join('; ');
      return { name, target, reach: r4(reach), targetDist: r4(d), dofs, ...(warn ? { warn } : {}) };
    }, (p) => ({ ...p, name: p.name ? mirrorName(p.name) : p.name, chain: p.chain.map(mirrorName), target: mp(p.target), tip: mp(p.tip), pole: mp(p.pole), orient: Array.isArray(p.orient) ? mp(p.orient) : p.orient }), (p) => p.chain.join()),
  },

  add_aim: {
    group: 'mechanical',
    summary: "Aim constraint: a bone (or a chain like turret yaw -> barrel pitch, each a hinge) turns so the last bone's forward axis points at a target bone in every clip. Heads, cameras, turrets, searchlights. Omit target to get a world control '<name>_target' ahead of the bone.",
    params: {
      name: { type: 'string', desc: 'Constraint name (default = last bone).' },
      bone: { type: 'string', desc: 'One bone to aim (free = swings directly; hinge = turns about its axis).' },
      chain: { type: 'strings', desc: 'Or several bones root -> tip (e.g. ["turret","barrel"]) solved together within their joint limits.' },
      target: { type: 'point', desc: 'Existing bone name, or a point for a new world control bone. Default: 3 bone-lengths ahead of the bone.' },
      axis: { type: 'vec3', desc: "The last bone's forward direction at bind pose (default: along the bone, head -> tail)." },
      mirror: MIRROR,
    },
    example: { op: 'add_aim', chain: ['turret', 'barrel'], target: [0, 1.2, 4] },
    apply: mirrored((state, p) => {
      const names = p.chain || (p.bone ? [p.bone] : null);
      if (!names) throw new Error('add_aim needs bone or chain');
      const bs = chainOf(state, names), last = bs[bs.length - 1];
      const name = p.name || last.name;
      const fwd = norm(p.axis || sub(last.tail, last.head));
      let target;
      if (typeof p.target === 'string' && state.bones.some((b) => b.name === p.target)) target = p.target;
      else {
        const at = p.target != null ? point(state, p.target, 'add_aim.target') : add(last.head, fwd.map((x) => x * Math.max(0.5, 3 * dist(last.head, last.tail))));
        target = makeControl(state, `${base(name)}_target${sided(name)}`, at).name;
      }
      last.aim = { name, chain: bs.map((b) => b.name), target, ...(p.axis ? { axis: p.axis } : {}) };
      return { name, target, dofs: bs.map((b) => `${b.name}:${jointType(b)}`) };
    }, (p) => ({ ...p, name: p.name ? mirrorName(p.name) : p.name, bone: p.bone ? mirrorName(p.bone) : p.bone, chain: p.chain ? p.chain.map(mirrorName) : p.chain, target: mp(p.target), axis: mp(p.axis) }), (p) => (p.chain || [p.bone]).join()),
  },

  add_piston: {
    group: 'mechanical',
    summary: "Hydraulic piston between two bones: makes '<name>_cyl' (child of fromBone, at from) and '<name>_rod' (child of toBone, at to) that always point at each other, so the rod slides in and out of the cylinder as the joint between them moves. radius adds the cylinder + rod solids (rigid).",
    params: {
      name: { type: 'string', required: true, desc: 'Base name, e.g. "boom_ram" or "hip_ram.L".' },
      from: { type: 'point', required: true, desc: 'Cylinder anchor (pivot). ' + POINT },
      fromBone: { type: 'string', required: true, desc: 'Bone the cylinder hangs on (e.g. "upperArm").' },
      to: { type: 'point', required: true, desc: 'Rod anchor (pivot).' },
      toBone: { type: 'string', required: true, desc: 'Bone the rod hangs on (e.g. "lowerArm"), across the joint from fromBone.' },
      radius: { type: 'number', desc: 'Cylinder radius in metres: also builds the solids (cylinder + eye at each end). Omit = bones only.' },
      rodRadius: { type: 'number', desc: 'Rod radius (default 0.5 x radius).' },
      cylLength: { type: 'number', default: 0.62, desc: 'Cylinder length as a fraction of the bind-pose pin distance.' },
      rodLength: { type: 'number', default: 0.62, desc: 'Rod length as a fraction of the bind-pose pin distance (cyl + rod > 1 overlaps at bind; raise it if the rod pulls out). check reports a piston that pulls apart, or whose rod or cylinder runs past the far pin, in any clip or at any joint limit.' },
      color: { type: 'color', desc: 'Cylinder colour (default iron).' },
      rodColor: { type: 'color', desc: 'Rod colour (default steel).' },
      material: { type: 'string', desc: 'Cylinder material (a preset or add_material name; default hard).' },
      rodMaterial: { type: 'string', desc: 'Rod material (default: material, else hard).' },
      segments: { type: 'number', default: 14, desc: 'Round segments.' },
      stretch: { type: 'bool', default: false, desc: "A spring or coil instead of a cylinder + rod: ONE leaf bone '<name>' (child of fromBone, from -> to) that aims at '<name>_pin' (child of toBone, at to) and scales along its length to span the pin distance in every frame, baked into the GLB as a scale track. radius builds a cylinder '<name>_coil' on it (or hang your own coil solid on bone '<name>'). from and to must differ along one world axis only at bind (x, y or z: a bone scales along its bind axes)." },
      mirror: MIRROR,
    },
    example: { op: 'add_piston', name: 'boom_ram', from: { at: 'upperArm@0.2', offset: [0, 0, 0.08] }, fromBone: 'upperArm', to: { at: 'lowerArm@0.25', offset: [0, 0, 0.06] }, toBone: 'lowerArm', radius: 0.03 },
    apply: mirrored((state, p) => {
      reqBone(state, p.fromBone); reqBone(state, p.toBone);
      if (p.fromBone === p.toBone) throw new Error('add_piston: fromBone and toBone must differ (the piston spans a joint)');
      const a = point(state, p.from, 'add_piston.from'), b = point(state, p.to, 'add_piston.to');
      const L = dist(a, b);
      if (L < 1e-4) throw new Error('add_piston: from and to are the same point');
      if (p.stretch) {
        // a spring: one bone aims at the far pin and scales along its bind axis to reach it (rig.js aimSingle)
        const dir = norm(sub(b, a)), k = dir.findIndex((x) => Math.abs(x) > 0.9999);
        if (k < 0) throw new Error(`add_piston stretch: from and to must differ along one world axis only at bind (x, y or z), because a bone scales along its bind axes; they run along [${rv(dir)}]. Move 'to' so only one coordinate differs from 'from' (a vertical spring: same x and z), or leave stretch off for the cylinder + rod pair`);
        const pin = `${base(p.name)}_pin${sided(p.name)}`;
        for (const n of [p.name, pin]) if (state.bones.some((x) => x.name === n)) throw new Error(`bone '${n}' already exists`);
        state.bones.push({ name: p.name, parent: p.fromBone, head: a, tail: b, aim: { name: p.name, chain: [p.name], target: pin, stretch: { axis: k, length: L } } });
        state.bones.push({ name: pin, parent: p.toBone, head: b, tail: add(b, scale(dir, Math.max(0.01, L * 0.1))), control: true }); // (a target: never skinned)
        const coil = `${base(p.name)}_coil${sided(p.name)}`;
        if (p.radius) {
          if (state.solids.some((s) => s.name === coil)) throw new Error(`solid '${coil}' already exists`);
          const col = p.color ?? 'steel'; parseColor(col);
          state.solids.push({ name: coil, color: col, bone: p.name, ...(p.material ? { material: p.material } : {}), csg: { prim: { kind: 'cylinder', from: a, to: b, radius: p.radius, segments: p.segments } } });
        }
        return { bones: [p.name, pin], pinDistance: r4(L), stretch: `scales along ${'xyz'[k]} to span the pins in every frame`, ...(p.radius ? { solids: [coil] } : {}) };
      }
      const cyl = `${base(p.name)}_cyl${sided(p.name)}`, rod = `${base(p.name)}_rod${sided(p.name)}`;
      for (const n of [cyl, rod]) if (state.bones.some((x) => x.name === n)) throw new Error(`bone '${n}' already exists`);
      state.bones.push({ name: cyl, parent: p.fromBone, head: a, tail: lerp(a, b, 0.5), aim: { name: cyl, chain: [cyl], target: rod } });
      state.bones.push({ name: rod, parent: p.toBone, head: b, tail: lerp(b, a, 0.5), aim: { name: rod, chain: [rod], target: cyl } });
      if (p.radius) {
        const r = p.radius, rr = p.rodRadius || r * 0.5, seg = p.segments;
        for (const n of [cyl, rod]) if (state.solids.some((s) => s.name === n)) throw new Error(`solid '${n}' already exists`);
        const col = p.color ?? 'iron', rcol = p.rodColor ?? 'steel';
        parseColor(col); parseColor(rcol);
        const cylEnd = lerp(a, b, Math.min(0.95, p.cylLength)), rodEnd = lerp(b, a, Math.min(0.95, p.rodLength));
        state.bones.find((x) => x.name === cyl).piston = { rod, cylLength: dist(a, cylEnd), rodLength: dist(b, rodEnd) };
        state.solids.push({ name: cyl, color: col, bone: cyl, ...(p.material ? { material: p.material } : {}), csg: { union: [{ prim: { kind: 'cylinder', from: a, to: cylEnd, radius: r, segments: seg } }, { prim: { kind: 'sphere', center: a, radius: r * 1.15, segments: seg } }] } });
        state.solids.push({ name: rod, color: rcol, bone: rod, ...(p.rodMaterial ?? p.material ? { material: p.rodMaterial ?? p.material } : {}), csg: { union: [{ prim: { kind: 'cylinder', from: b, to: rodEnd, radius: rr, segments: seg } }, { prim: { kind: 'sphere', center: b, radius: r * 0.9, segments: seg } }] } });
      }
      return { bones: [cyl, rod], pinDistance: r4(L), ...(p.radius ? { solids: [cyl, rod] } : {}) };
    }, (p) => ({ ...p, name: mirrorName(p.name), from: mp(p.from), to: mp(p.to), fromBone: mirrorName(p.fromBone), toBone: mirrorName(p.toBone) }), (p) => p.name),
  },

  add_track: {
    group: 'mechanical',
    summary: "Closed track, chain or belt: N link bones circulate round a loop of pulley bones (tank tracks, bike chains, conveyors). Solved every frame from where the pulleys really are, so suspension travel moves the links. Key ONE number, the drive pulley's hinge angle: links and every other hinged pulley follow at the matching speed. tensioner keeps the loop length constant, anchor says where the belt is pinned. Baked to plain FK. The result gives loopDegrees (drive angle for one full circulation = the seamless loop) and each pulley's turns per loop.",
    params: {
      name: { type: 'string', required: true, desc: "Constraint name; links are '<name>_000'.. (a .L/.R suffix stays at the end: track.L -> track_000.L). Put solids on them." },
      frame: { type: 'string', required: true, desc: 'Bone the loop is computed in and the links hang from (the hull).' },
      drive: { type: 'string', required: true, desc: 'The pulley bone (a hinge) whose keyed angle drives the loop. +angle about its axis = the belt moves that way round it.' },
      pulleys: { type: 'array', required: true, desc: "Round the loop in order (either direction): [{bone, radius, spinRadius?}]. bone head = pulley centre. radius = the circle the link PINS ride on there. spinRadius = rolling radius for the spin speed (default radius): for a road wheel running on the links' inner face, its rim radius. Hinge pulleys spin automatically." },
      links: { type: 'number', required: true, desc: 'Number of links. Pitch = loop length / links.' },
      sag: { type: 'number', default: 0, desc: 'Droop of upward-facing free spans: metres at mid-span for a 1 m span (grows with length squared). 0.01 = a slack top run.' },
      phase: { type: 'number', default: 0, desc: 'Shift the links along the loop at rest, in pitches.' },
      tensioner: { type: 'string', desc: "A slide or hinge bone that carries a pulley (an idler on a sliding carrier or crank). Solved every frame to hold the loop at its bind length, so the links keep their pitch and speed while the suspension moves. Without it the loop stretches and shrinks with the pulleys. check warns if the joint's limits stop it." },
      linkSolid: { type: 'object', desc: "Hang a pad on EVERY link in the same op: {width (across the track, required), length (along it, default 0.9 x pitch), thickness (default 0.25 x pitch), offset (pad centre outward from the pin line, default thickness / 2), grouser (height of a raised bar across the pad, default none), color, material}. Each is a solid '<link>_pad' on its link bone, laid along the loop where the link sits at rest (generators used to recompute the loop layout by hand to do this)." },
      anchor: { type: 'strings', desc: "Pulleys whose average place on the belt stays fixed (default: the drive). List the road wheels for a vehicle track: the links on the ground then keep the rim speed when single wheels move, and the free spans absorb the difference." },
      loopLength: { type: 'number', desc: "Wanted loop length in metres: the op slides the idler (a pulley, moved with its bones and solids) until the loop is that long, so links x pitch come out as planned. The result says how far it moved." },
      turns: { type: 'number', desc: "Instead of loopLength: drive-pulley turns per full circulation (loop length = turns x 2 pi x the drive's spinRadius). A whole number makes a looping clip of loopDegrees close on the drive." },
      idler: { type: 'string', desc: "The pulley loopLength / turns slides: along the tensioner's slide axis when that slide carries it, else straight away from the drive. Default: the tensioner's pulley, else the pulley farthest from the drive." },
      mirror: MIRROR,
    },
    example: { op: 'add_track', name: 'track.L', frame: 'hull', drive: 'sprocket.L', pulleys: [{ bone: 'sprocket.L', radius: 0.3 }, { bone: 'wheel_1.L', radius: 0.35, spinRadius: 0.3 }, { bone: 'idler.L', radius: 0.3 }], links: 80, mirror: true },
    apply: mirrored((state, p) => {
      const f = reqBone(state, p.frame), d = reqBone(state, p.drive), N = p.links;
      if (!(Number.isInteger(N) && N >= 3)) throw new Error('add_track.links: an integer >= 3');
      if (state.bones.some((b) => b.track?.name === p.name)) throw new Error(`track '${p.name}' already exists`);
      if (d.track) throw new Error(`'${p.drive}' already drives track '${d.track.name}'`);
      if (jointType(d) !== 'hinge') throw new Error(`add_track.drive: '${p.drive}' needs a hinge joint (set_joint first)`);
      if (p.pulleys.length < 2) throw new Error('add_track.pulleys: at least 2');
      const n = norm(axisOf(d)), w = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], v = norm(cross(n, w)), u = cross(v, n);
      let ps = p.pulleys.map((q, i) => {
        if (!q || typeof q.bone !== 'string' || !(q.radius > 0)) throw new Error(`add_track.pulleys[${i}]: needs {bone, radius > 0}`);
        const b = reqBone(state, q.bone);
        const hinge = jointType(b) === 'hinge', c = hinge ? dot(norm(axisOf(b)), n) : 0;
        if (hinge && Math.abs(Math.abs(c) - 1) > 1e-3) throw new Error(`add_track: hinge axis of '${q.bone}' is not parallel to the drive's`);
        return { bone: q.bone, radius: q.radius, spin: q.spinRadius ?? q.radius, sign: hinge ? Math.sign(c) : 0, _c: [dot(b.head, u), dot(b.head, v)], _x: dot(b.head, n) };
      });
      if (!ps.some((q) => q.bone === p.drive)) throw new Error(`add_track.drive '${p.drive}' must be one of the pulleys`);
      let area = 0;
      ps.forEach((q, i) => { const r = ps[(i + 1) % ps.length]; area += q._c[0] * r._c[1] - r._c[0] * q._c[1]; });
      if (Math.abs(area) < 1e-9) {
        // two pulleys, or all centres in a line (two sprockets with guide wheels between): the loop runs along the line
        // and back, and the order given says which run each middle wheel rides (it is read as counter-clockwise)
        const a = ps[0]._c, off = (q) => [q._c[0] - a[0], q._c[1] - a[1]];
        const dir = ps.map(off).reduce((m, c) => (Math.hypot(...c) > Math.hypot(...m) ? c : m), [0, 0]), len = Math.hypot(...dir) || 1;
        if (ps.some((q) => Math.abs(off(q)[0] * dir[1] - off(q)[1] * dir[0]) / len > 1e-6)) throw new Error('add_track: the pulleys are not listed in order round the loop (the outline crosses itself)');
        const t = ps.map((q) => (off(q)[0] * dir[0] + off(q)[1] * dir[1]) / len), steps = t.map((x, i) => (Math.abs(t[(i + 1) % t.length] - x) < 1e-6 ? 0 : Math.sign(t[(i + 1) % t.length] - x)));
        if (steps.includes(0)) throw new Error('add_track: two pulleys share a centre (seen along the drive axis)');
        if (steps.filter((s, i) => s !== steps[(i + 1) % steps.length]).length > 2) throw new Error('add_track: the pulley centres are in a line and listed out of order; list them as the belt goes, out along the line and back once');
      }
      if (area < 0) ps = ps.reverse(); // the solver walks counter-clockwise about the drive axis
      const idler = p.loopLength != null || p.turns != null ? placeIdler(state, p, ps, u, v) : null;
      const down = [-u[1], -v[1]], C = ps.map((q) => q._c), R = ps.map((q) => q.radius);
      const path = trackPath(C, R, { sag: p.sag, down }), pitch = path.length / N;
      if (p.tensioner != null) {
        const t = reqBone(state, p.tensioner), jt = jointType(t);
        if (jt !== 'slide' && jt !== 'hinge') throw new Error(`add_track.tensioner: '${p.tensioner}' needs a slide or hinge joint (set_joint first)`);
        const carries = (name) => { for (let b = state.bones.find((x) => x.name === name); b; b = state.bones.find((x) => x.name === b.parent)) if (b === t) return true; return false; };
        if (!ps.some((q) => q.bone !== p.drive && carries(q.bone))) throw new Error(`add_track.tensioner: '${p.tensioner}' must carry one of the pulleys other than the drive`);
      }
      const anchor = p.anchor == null ? null : [p.anchor].flat();
      for (const a of anchor || []) if (!ps.some((q) => q.bone === a)) throw new Error(`add_track.anchor '${a}' must be one of the pulleys`);
      const plane = ps.reduce((a, q) => a + q._x, 0) / ps.length, s0 = p.phase * pitch;
      const L = trackLinks(path, N, 0, s0), side = sided(p.name), stem = base(p.name), links = [];
      const P3 = (c) => add(scale(n, plane), add(scale(u, c[0]), scale(v, c[1])));
      const LS = p.linkSolid || null, pads = [];
      if (LS) {
        if (!(LS.width > 0)) throw new Error('add_track.linkSolid: needs width (metres across the track)');
        for (const k of ['length', 'thickness', 'grouser']) if (LS[k] != null && !(LS[k] > 0)) throw new Error(`add_track.linkSolid.${k}: metres, > 0`);
        for (const k of Object.keys(LS)) if (!['width', 'length', 'thickness', 'offset', 'grouser', 'color', 'material'].includes(k)) throw new Error(`add_track.linkSolid: unknown field '${k}' (width, length, thickness, offset, grouser, color, material)`);
      }
      L.forEach((l, k) => {
        const name = `${stem}_${String(k).padStart(3, '0')}${side}`;
        if (state.bones.some((b) => b.name === name)) throw new Error(`bone '${name}' already exists`);
        const head = P3(l.c), dir = add(scale(u, Math.cos(l.a)), scale(v, Math.sin(l.a)));
        state.bones.push({ name, parent: f.name, head, tail: add(head, scale(dir, pitch * 0.4)) });
        links.push(name);
        if (LS) { // a pad on this link: a box along the loop here, its outer face away from the inside of the loop
          const out = add(scale(u, Math.sin(l.a)), scale(v, -Math.cos(l.a))), len = LS.length ?? pitch * 0.9, th = LS.thickness ?? pitch * 0.25, off = LS.offset ?? th / 2, r6 = (x) => Math.round(x * 1e6) / 1e6;
          const box = (c, hl, ht, hw) => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((w) => add(c, add(scale(dir, a * hl), add(scale(out, b * ht), scale(n, w * hw)))).map(r6))));
          const prim = { prim: { kind: 'hull', points: box(add(head, scale(out, off)), len / 2, th / 2, LS.width / 2) } };
          const csg = LS.grouser ? { union: [prim, { prim: { kind: 'hull', points: box(add(head, scale(out, off + th / 2 + LS.grouser / 2)), Math.min(len, th) * 0.4, LS.grouser / 2, LS.width / 2) } }] } : prim;
          if (state.solids.some((s) => s.name === `${name}_pad`)) throw new Error(`solid '${name}_pad' already exists`);
          state.solids.push({ name: `${name}_pad`, csg, color: LS.color ?? '#3a3d42', bone: name, ...(LS.material ? { material: LS.material } : {}) });
          pads.push(`${name}_pad`);
        }
      });
      d.track = { name: p.name, frame: f.name, drive: d.name, n, u, v, plane, sag: p.sag, s0, d0: path.starts[ps.findIndex((q) => q.bone === p.drive)], length: path.length, ...(p.tensioner != null ? { tensioner: p.tensioner } : {}), ...(anchor ? { anchor, anchorS: anchor.map((a) => path.contact(ps.findIndex((q) => q.bone === a))) } : {}), links, a0: L.map((l) => l.a),
        pulleys: ps.map(({ bone, radius, spin, sign }) => ({ bone, radius, spin, sign })) };
      const driveSpin = ps.find((q) => q.bone === p.drive).spin;
      const pulleys = ps.map((q, i) => ({ bone: q.bone, wrapDeg: r4(path.wraps[i] / DEG), turnsPerLoop: r4(path.length / (2 * Math.PI * q.spin)) }));
      const off = pulleys.filter((q) => ps.find((x) => x.bone === q.bone).sign && Math.abs(q.turnsPerLoop - Math.round(q.turnsPerLoop)) > 1e-3).map((q) => q.bone);
      return { track: p.name, links: N, first: links[0], last: links[N - 1], ...(pads.length ? { pads: pads.length, firstPad: pads[0] } : {}), length: r4(path.length), pitch: r4(pitch), loopDegrees: r4(path.length / driveSpin / DEG), pulleys, ...(idler ? { idler } : {}),
        ...(off.length ? { note: `one full circulation is a non-integer number of turns for ${off.join(', ')}: a looping clip will not close on those bones (choose radii so length / (2 pi spinRadius) is an integer)` } : {}) };
    }, (p) => ({ ...p, name: mirrorName(p.name), frame: mirrorName(p.frame), drive: mirrorName(p.drive), ...(p.tensioner != null ? { tensioner: mirrorName(p.tensioner) } : {}), ...(p.idler != null ? { idler: mirrorName(p.idler) } : {}), ...(p.anchor != null ? { anchor: [p.anchor].flat().map(mirrorName) } : {}), pulleys: p.pulleys.map((q) => ({ ...q, bone: mirrorName(q.bone) })) }), (p) => p.name),
  },

  gait_clip: {
    group: 'mechanical',
    summary: 'Legged walk cycle from IK legs: each foot target is planted on the ground for the stance, then lifted and swung forward; the legs solve by IK (feet do not slide relative to the body\'s travel). Works for any number of legs (dog, hexapod, biped mech). In-place loop by default (the result gives the matching forward speed); travel:true moves the root forward at that speed, so planted feet stay put in the world.',
    params: {
      name: { type: 'string', default: 'walk', desc: 'Clip name.' },
      legs: { type: 'strings', desc: 'IK constraint names (add_ik name). Default: every IK chain whose target is a world control bone.' },
      pattern: { type: 'enum', enum: Object.keys(GAITS), default: 'trot', desc: Object.entries(GAITS).map(([k, g]) => `${k}: ${g.desc}`).join('; ') },
      duration: { type: 'number', default: 0.8, desc: 'Seconds per full cycle.' },
      stride: { type: 'number', desc: 'Foot travel per step in metres (default 0.45 x average leg length).' },
      lift: { type: 'number', desc: 'Foot lift height in metres (default 0.15 x average leg length).' },
      duty: { type: 'number', desc: 'Fraction of the cycle each foot is planted (default by pattern).' },
      bob: { type: 'number', desc: 'Body dip in metres at each footfall (default 0.03 x leg length).' },
      sway: { type: 'number', default: 0, desc: 'Side-to-side body sway in metres.' },
      crouch: { type: 'number', desc: 'Lower the body by this much for the whole cycle so the legs can reach the ends of the stride (default: just enough, computed from the legs; 0 = none).' },
      heading: { type: 'vec3', default: [0, 0, 1], desc: 'Direction of travel (default +Z = forward).' },
      travel: { type: 'bool', default: false, desc: 'Real root motion: the root moves along heading at the stance speed (stride / (duty x duration)) and the foot targets travel with the cycle, so a planted foot does not move in the world. The clip ends one cycle ahead of where it began: a looping player carries the root over.' },
      phases: { type: 'array', desc: 'Explicit phase per leg in [0,1), same order as legs (overrides pattern).' },
      keys: { type: 'object', desc: 'Extra FK keys layered on top, same format as add_clip keys (head bob, tail, antenna).' },
      interp: { type: 'enum', enum: ['linear', 'ease', 'smooth'], default: 'smooth', desc: 'Interpolation for the extra keys.' },
    },
    example: { op: 'gait_clip', name: 'trot', pattern: 'trot', duration: 0.7 },
    apply(state, p) {
      const iks = state.bones.filter((b) => b.ik).map((b) => b.ik);
      const byN = byName(state);
      let legs;
      if (p.legs) legs = p.legs.map((n) => { const c = iks.find((k) => k.name === n); if (!c) { const h = closestName(n, iks.map((k) => k.name)); throw new Error(`no IK chain '${n}'` + (h ? `; did you mean '${h}'?` : `. IK chains: ${iks.map((k) => k.name).join(', ') || '(none: add_ik first)'}`)); } return c; });
      else legs = iks.filter((k) => { const t = byN.get(k.target); return t && !t.parent; });
      if (!legs.length) throw new Error('gait_clip needs IK legs with world-space targets: add_ik {chain:[...]} (no target = a world control at the foot)');
      for (const k of legs) { const t = byN.get(k.target); if (t.parent) throw new Error(`gait_clip: IK '${k.name}' target '${t.name}' has parent '${t.parent}'; feet must target world bones (add_ik without target, or add_control without parent)`); }
      const { warnings } = checkClipKeys(state, { ...p, moves: null, positions: null, root: null }, 'gait_clip');
      const lens = legs.map((k) => chainLength(k.chain.map((n) => byN.get(n))));
      const L = lens.reduce((a, x) => a + x, 0) / lens.length;
      const info = legs.map((k) => { const t = byN.get(k.target); return { name: k.name, target: t.name, x: t.head[0], z: t.head[2] }; });
      const ph = p.phases ? p.phases.map(Number) : gaitPhases(p.pattern, info);
      if (ph.length !== legs.length || ph.some((x) => !isFinite(x))) throw new Error(`gait_clip.phases: need ${legs.length} numbers`);
      const h = norm([p.heading[0], 0, p.heading[2]]);
      const gait = {
        legs: info.map((l, i) => ({ name: l.name, target: l.target, phase: ((ph[i] % 1) + 1) % 1 })),
        duty: p.duty ?? GAITS[p.pattern].duty, stride: p.stride ?? 0.45 * L, lift: p.lift ?? 0.15 * L,
        bob: p.bob ?? 0.03 * L, sway: p.sway, dir: h, pattern: p.pattern, ...(p.travel ? { travel: true } : {}),
      };
      if (!(gait.duty > 0.05 && gait.duty < 0.98)) throw new Error('gait_clip.duty must be in (0.05, 0.98)');
      gait.crouch = p.crouch ?? autoCrouch(legs.map((k) => k.chain.map((n) => byN.get(n))), legs, byN, gait);
      state.clips = state.clips.filter((c) => c.name !== p.name);
      const clip = { name: p.name, duration: p.duration, loop: true, keys: p.keys || {}, gait, interp: p.interp };
      state.clips.push(clip);
      const rep = clipReport(state, clip);
      const worst = Math.max(0, ...(rep?.ik || []).filter((r) => legs.some((k) => k.name === r.name)).map((r) => r.maxErr));
      return {
        clip: p.name, speed: r4(gait.stride / (gait.duty * p.duration)), stride: r4(gait.stride), lift: r4(gait.lift), duty: gait.duty, crouch: r4(gait.crouch),
        legs: gait.legs.map((l) => ({ name: l.name, phase: r4(l.phase) })), maxFootError: r4(worst),
        ...(worst > 0.01 * L ? { warn: `a foot misses its target by ${r4(worst)} m (out of reach or blocked by a joint limit): shorten stride/lift, lower the body, or widen the limits` } : {}),
        ...(rep?.limits ? { limits: rep.limits } : {}),
        ...(warnings.length ? { keyWarnings: warnings } : {}),
      };
    },
  },
};
