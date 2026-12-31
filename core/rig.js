// Mechanical rigging: joint types + limits stored on bones, and constraints (IK, aim, piston) solved per pose.
// Everything here is evaluated on the CPU per frame and BAKED into plain FK rotation/translation tracks on export,
// so a GLB plays in any engine with no runtime solver.
//
// bone.joint = { type: 'hinge'|'ball'|'slide'|'fixed', axis: 'x'|'-y'|'roll'|[x,y,z], min, max, limits:{x,y,z} }
//   hinge: 1 DOF, degrees about `axis` (fixed in the PARENT's frame; at bind pose that is the world frame).
//   slide: 1 DOF, metres along `axis` (pistons, telescopes, parallel gripper fingers).
//   follow: {bone, ratio, offset} on a hinge/slide: value = ratio * that joint's value + offset + its own keys (gears, counter-rotating pylons).
//   ball : 3 DOF, optional XYZ-euler limits per axis.   fixed: never moves.
// bone.ik  = { name, chain:[bone names root->tip], target, tip:[x,y,z] bind point riding on the tip bone, orient, pole }
// bone.aim = { name, chain:[...], target, axis:[x,y,z] bind-frame forward of the last bone }
// bone.track = { name, frame, drive, n, u, v, plane, pulleys:[{bone, radius, spin, sign}], links:[bone names], sag, s0, a0:[bind angles] }
//   a closed chain of link bones circulating round pulley bones (add_track); solved after IK, before pistons.
// bone.control = true  -> a target/handle bone: no flesh, ignores root motion, never skinned.
// bone.fx = true       -> an effect bone (gesture effects: a drop, a footprint, a bubble): its rigid parts are meant to
//                         float, appear and vanish, so clash / float / outside-flesh checks leave them alone; with no
//                         parent it lives in world space (no root motion).
import { add, sub, scale, dot, cross, norm, len, dist, lerp, quatMul, quatRotate, quatInv, quatAxisAngle, quatFromEuler, DEG, clamp } from './math.js';
import { solveFans } from './plumage.js';

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
export const AXIS_NAMES = [...Object.keys(AXES), 'roll', '-roll'];

// Resolve a joint axis spec for a bone (lazy, so 'roll' follows move_joint).
export function axisOf(b, spec = b.joint?.axis ?? 'x') {
  if (Array.isArray(spec)) return norm(spec);
  if (spec === 'roll' || spec === '-roll') { const d = norm(sub(b.tail, b.head)); return spec === 'roll' ? d : scale(d, -1); }
  const a = AXES[spec];
  if (!a) throw new Error(`bad axis '${spec}': use ${AXIS_NAMES.join(', ')} or [x,y,z]`);
  return a;
}
// Mirror an axis spec so the SAME value on the .R joint gives the mirrored motion.
// Rotation axes are pseudo-vectors (mirror = [x,-y,-z]); slide axes are ordinary vectors (mirror = [-x,y,z]).
export function mirrorAxis(spec, slide = false) {
  if (Array.isArray(spec)) return slide ? [-spec[0], spec[1], spec[2]] : [spec[0], -spec[1], -spec[2]];
  if (slide) return { x: '-x', '-x': 'x' }[spec] || spec; // y, z, roll unchanged (the .R bone's roll already mirrors)
  return { x: 'x', '-x': '-x', y: '-y', '-y': 'y', z: '-z', '-z': 'z', roll: '-roll', '-roll': 'roll' }[spec];
}
export function mirrorLimits(lim) {
  if (!lim) return lim;
  const f = (r) => (r ? [-r[1], -r[0]] : r);
  return { ...(lim.x ? { x: lim.x } : {}), ...(lim.y ? { y: f(lim.y) } : {}), ...(lim.z ? { z: f(lim.z) } : {}) };
}

// XYZ euler degrees from a quaternion (inverse of math.quatFromEuler, same as three.js 'XYZ').
export function quatToEuler(q) {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ry = Math.asin(clamp(m13, -1, 1));
  let rx, rz;
  if (Math.abs(m13) < 0.9999999) { rx = Math.atan2(-m23, m33); rz = Math.atan2(-m12, m11); } else { rx = Math.atan2(m32, m22); rz = 0; }
  return [rx / DEG, ry / DEG, rz / DEG];
}
// Signed rotation angle (degrees) of q about unit axis a (swing-twist decomposition).
export function twistAngle(q, a) {
  const p = q[0] * a[0] + q[1] * a[1] + q[2] * a[2];
  let ang = 2 * Math.atan2(p, q[3]);
  if (ang > Math.PI) ang -= 2 * Math.PI; else if (ang < -Math.PI) ang += 2 * Math.PI;
  return ang / DEG;
}
// Shortest-arc rotation taking unit u to unit v.
export function quatBetween(u, v) {
  const c = dot(u, v);
  if (c > 0.999999) return [0, 0, 0, 1];
  if (c < -0.999999) { const ax = Math.abs(u[0]) < 0.9 ? norm(cross(u, [1, 0, 0])) : norm(cross(u, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const ax = cross(u, v), w = 1 + c, l = Math.hypot(ax[0], ax[1], ax[2], w);
  return [ax[0] / l, ax[1] / l, ax[2] / l, w / l];
}

export const jointType = (b) => b.joint?.type || 'free';
const rangeOf = (j) => [j.min ?? -Infinity, j.max ?? Infinity];

// Local channel value for a bone -> {q, off, clampedFrom}. v: number (hinge deg / slide m) | euler [3] | quat [4] | null.
export function jointLocal(b, v) {
  const t = jointType(b);
  let q = [0, 0, 0, 1], off = null, raw = null, val = null;
  if (t === 'fixed') return { q, off, raw, val };
  if (t === 'hinge' || t === 'slide') {
    const a = axisOf(b);
    if (v == null) val = 0;
    else if (typeof v === 'number') val = v;
    else if (t === 'hinge') val = twistAngle(v.length === 4 ? v : quatFromEuler(v), a); // project onto the hinge
    else val = 0;
    const [lo, hi] = rangeOf(b.joint);
    const c = clamp(val, lo, hi);
    if (v != null && Math.abs(c - val) > 1e-6) raw = val;
    val = c;
    if (t === 'hinge') q = quatAxisAngle(a, val * DEG); else off = scale(a, val);
    return { q, off, raw, val };
  }
  if (v == null) return { q, off, raw, val };
  if (typeof v === 'number') throw new Error(`bone '${b.name}' got a single number key but has no hinge/slide joint (set_joint first, or key [rx,ry,rz])`);
  q = v.length === 4 ? v : quatFromEuler(v);
  if (t === 'ball' && b.joint.limits) {
    const e = quatToEuler(q), L = b.joint.limits;
    const c = e.map((x, i) => { const r = L['xyz'[i]]; return r ? clamp(x, r[0], r[1]) : x; });
    if (c.some((x, i) => Math.abs(x - e[i]) > 1e-4)) { raw = e; q = quatFromEuler(c); }
  }
  return { q, off, raw, val };
}

// ---------- the pose evaluator ----------
// Holds local channels per bone and recomputes world transforms (topological order: parents before children).
export class Pose { // (bone.fan: the feathers of a wing find their own place, core/plumage.js solveFans)
  constructor(bones, pose = {}) {
    this.bones = bones;
    const n = bones.length;
    this.idx = new Map(bones.map((b, i) => [b.name, i]));
    this.par = bones.map((b) => (b.parent && this.idx.has(b.parent) ? this.idx.get(b.parent) : -1));
    this.rest = bones.map((b, i) => (this.par[i] < 0 ? [...b.head] : sub(b.head, bones[this.par[i]].head)));
    this.lq = new Array(n); this.lo = new Array(n); this.wq = new Array(n); this.wp = new Array(n);
    this.jv = new Array(n); // keyed hinge/slide values, unwrapped (a drive pulley keeps counting past 360)
    this.at = pose.at || null; this.root = pose.root || [0, 0, 0];
    this.offs = pose.offs || null;
    this.scales = pose.scales || null; // {bone: [sx,sy,sz]} in the bone's own frame; leaf bones only (add_clip checks), so never inherited
    this.clamped = []; this.ik = [];
    for (let i = 0; i < n; i++) {
      const b = bones[i];
      const v = pose.quats?.[b.name] ?? pose.rot?.[b.name];
      const r = jointLocal(b, v);
      if (r.raw != null) this.clamped.push({ bone: b.name, asked: r.raw, got: r.val ?? quatToEuler(r.q) });
      this.lq[i] = r.q; this.jv[i] = r.val;
      let off = r.off || [0, 0, 0];
      if (pose.offs?.[b.name]) off = add(off, pose.offs[b.name]);
      this.lo[i] = add(this.rest[i], off);
    }
    // joints that follow another joint (set_joint follow): their own keys are a trim on top
    // (a copy_body clip holds their solved motion: 'solved:<bone>' in pose.off, and nothing is added to it)
    this.solved = null; for (const n of pose.off || []) if (n.startsWith('solved:')) (this.solved ||= new Set()).add(n.slice(7));
    this.followers = [];
    bones.forEach((b, i) => { if (b.joint?.follow && !this.solved?.has(b.name) && this.idx.has(b.joint.follow.bone) && (b.joint.type === 'hinge' || b.joint.type === 'slide')) this.followers.push({ i, L: this.idx.get(b.joint.follow.bone), trim: this.jv[i] ?? 0 }); });
    if (this.followers.length) this.syncFollowers(true);
    this.applyWhen();
    this.fk(0);
  }
  // conditional limits (set_joint when): while another joint is above / below a value, this joint's range narrows
  applyWhen() {
    const { bones } = this;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i], J = b.joint;
      if (!J?.when || this.solved?.has(b.name) || (J.type !== 'hinge' && J.type !== 'slide')) continue;
      let [lo, hi] = rangeOf(J);
      for (const w of J.when) {
        const k = this.idx.get(w.bone); if (k == null) continue;
        const v = this.jv[k] ?? 0;
        if ((w.above != null && v > w.above) || (w.below != null && v < w.below)) { if (w.min != null) lo = Math.max(lo, w.min); if (w.max != null) hi = Math.min(hi, w.max); }
      }
      const v = this.jv[i] ?? 0, c = clamp(v, lo, hi);
      if (Math.abs(c - v) < 1e-9) continue;
      this.clamped.push({ bone: b.name, asked: v, got: c, when: true });
      this.jv[i] = c;
      const a = axisOf(b);
      if (J.type === 'hinge') this.lq[i] = quatAxisAngle(a, c * DEG); else { const o = this.offs?.[b.name]; this.lo[i] = add(add(this.rest[i], scale(a, c)), o || [0, 0, 0]); }
    }
  }
  // Set every follower from its leader's current value. Two passes, so a follower of a follower is right whatever the bone order.
  syncFollowers(report = false) {
    const { bones } = this;
    for (let pass = 0; pass < 2; pass++) for (const F of this.followers) {
      const b = bones[F.i], J = b.joint, f = J.follow, a = axisOf(b), [lo, hi] = rangeOf(J);
      const lv = this.jv[F.L] ?? 0, want = (f.curve ? followCurve(f.curve, lv) : lv * (f.ratio ?? 1) + (f.offset ?? 0)) + F.trim, v = clamp(want, lo, hi);
      if (report && pass === 1 && Math.abs(want - v) > 1e-6) this.clamped.push({ bone: b.name, asked: want, got: v });
      this.jv[F.i] = v;
      if (J.type === 'hinge') this.lq[F.i] = quatAxisAngle(a, v * DEG);
      else { const o = this.offs?.[b.name]; this.lo[F.i] = add(add(this.rest[F.i], scale(a, v)), o || [0, 0, 0]); }
    }
  }
  fk(from = 0) {
    const { bones, par, lq, lo, wq, wp, at } = this;
    for (let i = from; i < bones.length; i++) {
      const b = bones[i], p = par[i];
      if (p < 0) {
        wq[i] = lq[i];
        wp[i] = at?.[b.name] ? [...at[b.name]] : b.control || b.fx ? lo[i] : add(lo[i], this.root); // fx: world-space effect (a footprint stays put)
      } else {
        if (at?.[b.name]) lo[i] = quatRotate(quatInv(wq[p]), sub(at[b.name], wp[p]));
        wq[i] = quatMul(wq[p], lq[i]);
        wp[i] = add(wp[p], quatRotate(wq[p], lo[i]));
      }
    }
  }
  // world position of a bind-pose point carried by bone i
  carry(i, bindPt) { const s = this.scales?.[this.bones[i].name], d = sub(bindPt, this.bones[i].head); return add(this.wp[i], quatRotate(this.wq[i], s ? [d[0] * s[0], d[1] * s[1], d[2] * s[2]] : d)); }
  map() {
    const out = new Map();
    const S = this.scales;
    this.bones.forEach((b, i) => out.set(b.name, S?.[b.name] ? { q: this.wq[i], p: this.wp[i], s: S[b.name] } : { q: this.wq[i], p: this.wp[i] }));
    out.clamped = this.clamped; out.ik = this.ik;
    if (this.tracks) out.tracks = this.tracks;
    return out;
  }
}

// ---------- constraints ----------
export function constraintsOf(bones) {
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  const list = [];
  for (const b of bones) {
    if (b.ik) list.push({ kind: 'ik', ...b.ik });
    if (b.aim) list.push({ kind: 'aim', ...b.aim });
    if (b.track) list.push({ kind: 'track', ...b.track, chain: [b.name] });
  }
  // Chains in skeleton order (a turret on a body solves after the body's IK); then tracks (their pulleys may sit on IK
  // suspension arms); single free-bone aims (pistons) last, because they hang off whatever the rest just moved.
  const single = (c) => c.kind === 'aim' && c.chain.length === 1 && jointType(bones[idx.get(c.chain[0])]) === 'free';
  return list.map((c) => ({ ...c, root: idx.get(c.chain[0]), last: single(c) ? 2 : c.kind === 'track' ? 1 : 0 }))
    .sort((a, b) => (a.last - b.last) || (a.root - b.root));
}

function targetPoint(P, c) {
  if (c.target != null && P.idx.has(c.target)) return P.wp[P.idx.get(c.target)];
  return c.point;
}

// mode true = everything; 'pistons' = only single free-bone aims and tracks (they follow a hand-posed joint, IK leaves
// it alone). off = constraint names switched off for this clip (add_clip disable).
export function solveConstraints(P, mode = true, off = null) {
  const cs = constraintsOf(P.bones);
  let synced = !P.followers.length;
  for (const c of cs) {
    if (off?.includes(c.name)) continue;
    // chains are done: joints that follow a solved joint catch up before tracks and pistons read the pose
    if (!synced && c.last > 0) { P.syncFollowers(); P.fk(0); synced = true; }
    if (c.kind === 'track') solveTrack(P, c);
    else if (c.kind === 'aim' && c.last === 2) aimSingle(P, c);
    else if (mode !== 'pistons') solveChain(P, c);
  }
  if (!synced) { P.syncFollowers(); P.fk(0); }
  if (P.bones.some((b) => b.fan)) solveFans(P);
}

// follow curve: piecewise linear through [[leader, follower], ...] (sorted), held flat past either end
export function followCurve(c, x) {
  if (x <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) if (x <= c[i][0]) { const [a, va] = c[i - 1], [b, vb] = c[i]; return va + ((vb - va) * (x - a)) / (b - a); }
  return c[c.length - 1][1];
}

// ---------- tracks: links circulating round pulleys ----------
// The loop in the pulleys' plane (2D coordinates, pulleys listed counter-clockwise): each span is the outer tangent of
// two neighbouring circles, each pulley contributes the arc between its two tangent points. A span whose outside faces
// up (against `down`) droops by sag * length^2 at mid-span, like a real track's top run. Returns {length, at(s), wraps}.
export function trackPath(C, R, { sag = 0, down = [-1, 0] } = {}) {
  // A taut belt only touches the pulleys it bends round. One it would have to bend AWAY from (a road wheel lifted above
  // its neighbours, a return roller below the line) is bridged: drop the worst offender and solve again.
  let on = C.map((_, i) => i), spans;
  const n = C.length;
  const spansOf = (ids) => ids.map((i, k) => {
    const j = ids[(k + 1) % ids.length], a = C[i], b = C[j], dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy) || 1e-9;
    const th = Math.atan2(dy, dx) - Math.asin(clamp((R[j] - R[i]) / D, -1, 1));
    const d = [Math.cos(th), Math.sin(th)], o = [d[1], -d[0]]; // o = outside of the loop
    return { i, j, th, d, o, p0: [a[0] + R[i] * o[0], a[1] + R[i] * o[1]], p1: [b[0] + R[j] * o[0], b[1] + R[j] * o[1]] };
  });
  const turn = (sp, nx) => { let w = (nx.th - sp.th) % (2 * Math.PI); if (w < 0) w += 2 * Math.PI; return w; };
  const sagging = (sp) => sag > 0 && Math.hypot(sp.p1[0] - sp.p0[0], sp.p1[1] - sp.p0[1]) > 0.05 && -(sp.o[0] * down[0] + sp.o[1] * down[1]) > 0.5;
  // A bridged pulley is not gone for good: once a long span sags, the belt may come down onto a return roller the
  // straight line cleared (it ran 13 cm through one on the kit hauler). Such a pulley is put back and kept: the belt
  // rests on it, and both shorter spans droop less.
  const keep = new Set();
  for (let pass = 0; pass <= n; pass++) {
    for (;;) {
      spans = spansOf(on);
      let worst = -1, depth = 1e-6;
      if (on.length > 2) spans.forEach((sp, k) => { const w = turn(sp, spans[(k + 1) % spans.length]); const m = on[(k + 1) % spans.length]; if (!keep.has(m) && w > 1.5 * Math.PI && 2 * Math.PI - w > depth) { depth = 2 * Math.PI - w; worst = (k + 1) % spans.length; } });
      if (worst < 0) break;
      on = on.filter((_, k) => k !== worst);
    }
    if (!(sag > 0) || on.length === n) break;
    let added = false;
    for (const sp of spans) {
      if (!sagging(sp)) continue;
      const dl = [sp.p1[0] - sp.p0[0], sp.p1[1] - sp.p0[1]], l2 = dl[0] * dl[0] + dl[1] * dl[1], droop = sag * l2;
      for (let m = (sp.i + 1) % n; m !== sp.j; m = (m + 1) % n) {
        if (keep.has(m) || on.includes(m)) continue;
        const u = clamp(((C[m][0] - sp.p0[0]) * dl[0] + (C[m][1] - sp.p0[1]) * dl[1]) / l2, 0, 1), h = droop * 4 * u * (1 - u);
        const P = [sp.p0[0] + dl[0] * u + down[0] * h, sp.p0[1] + dl[1] * u + down[1] * h];
        if ((P[0] - C[m][0]) * sp.o[0] + (P[1] - C[m][1]) * sp.o[1] < R[m] - 1e-4) { keep.add(m); added = true; }
      }
    }
    if (!added) break;
    on = [...new Set([...on, ...keep])].sort((a, b) => a - b);
  }
  const segs = [], wraps = new Array(n).fill(0), starts = new Array(n).fill(0);
  let L = 0;
  const line = (p0, p1) => { const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (l > 1e-9) { segs.push({ s: L, l, p0, p1 }); L += l; } };
  spans.forEach((sp, i) => {
    const len0 = Math.hypot(sp.p1[0] - sp.p0[0], sp.p1[1] - sp.p0[1]);
    if (sag > 0 && len0 > 0.05 && -(sp.o[0] * down[0] + sp.o[1] * down[1]) > 0.5) {
      const droop = sag * len0 * len0, K = 10;
      const pt = (u) => { const h = droop * 4 * u * (1 - u); return [sp.p0[0] + (sp.p1[0] - sp.p0[0]) * u + down[0] * h, sp.p0[1] + (sp.p1[1] - sp.p0[1]) * u + down[1] * h]; };
      for (let k = 0; k < K; k++) line(pt(k / K), pt((k + 1) / K));
    } else line(sp.p0, sp.p1);
    // the arc on the pulley this span runs onto
    const nx = spans[(i + 1) % spans.length], j = sp.j, w = turn(sp, nx);
    starts[j] = L;
    if (w > 1.5 * Math.PI) line(sp.p1, nx.p0); // a hair of reverse bend (within tolerance): just join up
    else if (R[j] * w > 1e-9) { wraps[j] = w; segs.push({ s: L, l: R[j] * w, c: C[j], r: R[j], a: sp.th - Math.PI / 2, w }); L += R[j] * w; }
  });
  const at = (s) => {
    s = ((s % L) + L) % L;
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (segs[m].s <= s) lo = m; else hi = m - 1; }
    const g = segs[lo], u = (s - g.s) / g.l;
    if (g.c) { const a = g.a + g.w * u; return [g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a)]; }
    return [g.p0[0] + (g.p1[0] - g.p0[0]) * u, g.p0[1] + (g.p1[1] - g.p0[1]) * u];
  };
  // the distance along the loop of the point nearest to p
  const nearest = (p) => {
    let best = Infinity, out = 0;
    for (const g of segs) {
      let u, q;
      if (g.c) {
        const a = (((Math.atan2(p[1] - g.c[1], p[0] - g.c[0]) - g.a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        u = a <= g.w ? a / g.w : a - g.w < 2 * Math.PI - a ? 1 : 0;
        const t = g.a + g.w * u; q = [g.c[0] + g.r * Math.cos(t), g.c[1] + g.r * Math.sin(t)];
      } else {
        const d = [g.p1[0] - g.p0[0], g.p1[1] - g.p0[1]];
        u = clamp(((p[0] - g.p0[0]) * d[0] + (p[1] - g.p0[1]) * d[1]) / (g.l * g.l), 0, 1);
        q = [g.p0[0] + d[0] * u, g.p0[1] + d[1] * u];
      }
      const e = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (e < best) { best = e; out = g.s + g.l * u; }
    }
    return out;
  };
  // the distance along the loop of pulley i's contact: the middle of its arc, or the nearest point if the belt bridges it
  const contact = (i) => (wraps[i] > 0 ? starts[i] + (R[i] * wraps[i]) / 2 : nearest(C[i]));
  return { length: L, at, wraps, starts, contact }; // starts[i]: distance along the loop where the belt runs onto pulley i
}
// Link k runs from pin k to pin k+1, so neighbours share a pin exactly. -> [{c:[u,v], a: angle of the link}]
export function trackLinks(path, N, travel = 0, s0 = 0) {
  const p = path.length / N, out = [];
  let prev = path.at(s0 + travel);
  for (let k = 0; k < N; k++) {
    const next = path.at(s0 + travel + (k + 1) * p);
    out.push({ c: [(prev[0] + next[0]) / 2, (prev[1] + next[1]) / 2], a: Math.atan2(next[1] - prev[1], next[0] - prev[0]) });
    prev = next;
  }
  return out;
}
function solveTrack(P, c) {
  const fi = P.idx.get(c.frame), fb = P.bones[fi], iq = quatInv(P.wq[fi]);
  const inFrame = (w) => add(fb.head, quatRotate(iq, sub(w, P.wp[fi]))); // world -> the frame bone's bind coordinates
  const down = [-c.u[1], -c.v[1]], radii = c.pulleys.map((q) => q.radius);
  const solvePath = () => trackPath(c.pulleys.map((q) => { const w = inFrame(P.wp[P.idx.get(q.bone)]); return [dot(w, c.u), dot(w, c.v)]; }), radii, { sag: c.sag, down });
  let path = solvePath(), miss = 0;
  // Tensioner: links do not stretch, so one joint (an idler slide or crank) takes up what the moving pulleys give or take.
  if (c.tensioner) {
    const i = P.idx.get(c.tensioner), b = P.bones[i], slide = jointType(b) === 'slide', a = axisOf(b), [lo, hi] = rangeOf(b.joint);
    const h = slide ? 1e-3 : 0.1, keyed = P.jv[i] || 0, base = slide ? sub(P.lo[i], scale(a, keyed)) : null;
    const set = (v) => { if (slide) P.lo[i] = add(base, scale(a, v)); else P.lq[i] = quatAxisAngle(a, v * DEG); P.jv[i] = v; P.fk(i); return solvePath(); };
    let v = clamp(keyed, lo, hi);
    path = set(v);
    for (let it = 0; it < 8 && Math.abs(path.length - c.length) > 1e-6; it++) {
      const e = path.length - c.length, side = v + h <= hi ? h : -h, slope = (set(v + side).length - path.length) / side;
      if (Math.abs(slope) < 1e-9) { path = set(v); break; }
      v = clamp(v - e / slope, lo, hi);
      path = set(v);
    }
    miss = Math.abs(path.length - c.length);
  }
  const dv = P.jv[P.idx.get(c.drive)] || 0, di = c.pulleys.findIndex((q) => q.bone === c.drive), dp = c.pulleys[di];
  const travel = dv * DEG * dp.spin;
  // Where the loop is pinned: on average at the anchor pulleys (the road wheels: the links on the ground do not creep
  // while the free spans take up any change), else at the drive pulley, whose teeth place the links.
  let shift = path.starts[di] - c.d0, pin = c.d0;
  if (c.anchor) {
    const h = path.length / 2, off = (a, k) => ((((path.contact(c.pulleys.findIndex((x) => x.bone === a)) - c.anchorS[k] + h) % path.length) + path.length) % path.length) - h;
    shift = c.anchor.reduce((sum, a, k) => sum + off(a, k), 0) / c.anchor.length;
    pin = c.anchorS.reduce((sum, v) => sum + v, 0) / c.anchorS.length;
  }
  // if the loop changed length the pitch changed with it: the links spread from the pinned point
  const N = c.links.length, pinLink = ((pin - c.s0) * N) / c.length;
  const L = trackLinks(path, N, travel, pin + shift - (pinLink * path.length) / N);
  let first = P.bones.length;
  c.links.forEach((n, k) => {
    const i = P.idx.get(n);
    P.lo[i] = sub(add(scale(c.n, c.plane), add(scale(c.u, L[k].c[0]), scale(c.v, L[k].c[1]))), fb.head);
    P.lq[i] = quatAxisAngle(c.n, L[k].a - c.a0[k]);
    first = Math.min(first, i);
  });
  // every other pulley with a hinge turns at the belt speed
  for (const q of c.pulleys) {
    if (q.bone === c.drive || !q.sign) continue;
    const i = P.idx.get(q.bone);
    P.lq[i] = quatAxisAngle(axisOf(P.bones[i]), (q.sign * travel) / q.spin);
    first = Math.min(first, i);
  }
  P.fk(first);
  (P.tracks ||= []).push({ name: c.name, length: path.length, pitch: path.length / c.links.length, travel, shift, ...(c.tensioner ? { tension: P.jv[P.idx.get(c.tensioner)], miss } : {}) });
}

// One free bone swings (no twist) so its forward axis points at the target. Pistons are two of these.
function aimSingle(P, c) {
  const i = P.idx.get(c.chain[0]), b = P.bones[i], p = P.par[i];
  const T = targetPoint(P, c);
  if (!T) return;
  const pq = p < 0 ? [0, 0, 0, 1] : P.wq[p];
  const fwd = norm(quatRotate(pq, c.axis || sub(b.tail, b.head)));
  const want = sub(T, P.wp[i]);
  if (len(want) < 1e-9) return;
  const sw = quatBetween(fwd, norm(want));
  P.lq[i] = quatMul(quatInv(pq), quatMul(sw, pq));
  P.fk(i);
  // add_piston stretch: the bone also scales along its bind axis to reach the pin (a spring); a leaf, so nothing inherits it
  if (c.stretch) { const s = [1, 1, 1]; s[c.stretch.axis] = len(want) / c.stretch.length; P.scales = { ...(P.scales || {}), [b.name]: s }; }
}

// Damped-least-squares IK over the chain's joint DOFs (hinge angle, slide distance, or 3 free rotations),
// respecting limits. Goals: tip position (ik), tip direction (ik.orient / aim).
function solveChain(P, c) {
  const { bones } = P;
  const ids = c.chain.map((n) => P.idx.get(n));
  const lastI = ids[ids.length - 1], lastB = bones[lastI];
  const T = targetPoint(P, c);
  if (!T) return;
  let chainLen = 0;
  for (const i of ids) chainLen += dist(bones[i].head, bones[i].tail);
  chainLen = Math.max(chainLen, 1e-3);
  const tipBind = c.kind === 'ik' ? (c.tip || lastB.tail) : null;
  const fwdBind = norm(c.axis || sub(lastB.tail, lastB.head));
  // desired direction of the tip bone (ik orient) -> world vector, or null
  const orientDir = () => {
    if (c.kind !== 'ik' || !c.orient) return null;
    if (Array.isArray(c.orient)) return norm(c.orient);
    if (c.orient === 'bind') return fwdBind;
    if (c.orient === 'target' && c.target && P.idx.has(c.target)) return norm(quatRotate(P.wq[P.idx.get(c.target)], fwdBind));
    return null;
  };
  // DOFs + seeds
  const dofs = [];
  for (const i of ids) {
    const b = bones[i], t = jointType(b);
    if (t === 'fixed') continue;
    if (t === 'hinge' || t === 'slide') {
      const a = axisOf(b), [lo, hi] = rangeOf(b.joint);
      let v = t === 'hinge' ? twistAngle(P.lq[i], a) : dot(sub(P.lo[i], P.rest[i]), a);
      // A joint parked exactly on a limit (e.g. an elbow straight at 0 with min 0) is a singularity: nudge it
      // inside so the solver can only bend it the way the limit allows.
      if (isFinite(lo) && isFinite(hi)) {
        const eps = (hi - lo) * 0.1;
        if (v - lo < (hi - lo) * 0.02) v = lo + eps; else if (hi - v < (hi - lo) * 0.02) v = hi - eps;
      }
      dofs.push({ i, t, a, lo, hi, v });
    } else {
      for (let k = 0; k < 3; k++) dofs.push({ i, t: 'free', k });
    }
  }
  const apply = (d) => {
    const b = bones[d.i];
    if (d.t === 'hinge') P.lq[d.i] = quatAxisAngle(d.a, d.v * DEG);
    else if (d.t === 'slide') P.lo[d.i] = add(P.rest[d.i], scale(d.a, d.v));
    else if (b.joint?.limits) { const r = jointLocal(b, P.lq[d.i]); P.lq[d.i] = r.q; }
  };
  for (const d of dofs) if (d.t !== 'free') apply(d);
  P.fk(ids[0]);
  // add_ik axes: only these world components of the target count (a suspension arm holds a height, not a point)
  const mask = c.kind === 'ik' && c.axes ? [0, 1, 2].map((k) => (c.axes.includes('xyz'[k]) ? 1 : 0)) : null;
  const masked = (v) => (mask ? v.map((x, k) => x * mask[k]) : v);
  const wOri = chainLen * 0.5; // metres per radian, so direction error weighs like position error
  let err = Infinity;
  for (let it = 0; it < 80; it++) {
    const e = [], rows = []; // rows: functions of a dof -> derivative vector entries
    const tip = c.kind === 'ik' ? P.carry(lastI, tipBind) : P.wp[lastI];
    let posE = null, dirE = null, fwd = null;
    if (c.kind === 'ik') { posE = masked(sub(T, tip)); e.push(...posE); }
    const od = c.kind === 'aim' ? norm(sub(T, P.wp[lastI])) : orientDir();
    if (od) {
      // Error in DIRECTION space (matches the columns a x fwd): the tangent at fwd toward od, scaled to the arc angle.
      fwd = norm(quatRotate(P.wq[lastI], fwdBind));
      const co = dot(fwd, od), tan = sub(od, scale(fwd, co)), s = len(tan), ang = Math.atan2(s, co);
      if (s > 1e-6) dirE = scale(tan, ang / s);
      else if (co > 0) dirE = [0, 0, 0];
      else {
        // pointing exactly away: turn about the chain's hinge axis most perpendicular to fwd (a move it can make)
        let best = null, bs = -1;
        for (const d of dofs) {
          if (d.t !== 'hinge') continue;
          const pi = P.par[d.i], aw = quatRotate(pi < 0 ? [0, 0, 0, 1] : P.wq[pi], d.a), q = len(cross(aw, fwd));
          if (q > bs) { bs = q; best = aw; }
        }
        dirE = scale(norm(cross(best || perp(fwd), fwd)), Math.PI);
      }
      e.push(...scale(dirE, wOri));
    }
    const pe = posE ? len(posE) : 0, de = dirE ? len(dirE) * wOri : 0;
    err = Math.hypot(pe, de);
    if (err < 1e-5 * chainLen + 1e-6) break;
    // Jacobian columns
    const J = dofs.map((d) => {
      const pi = P.par[d.i], pq = pi < 0 ? [0, 0, 0, 1] : P.wq[pi];
      const piv = P.wp[d.i];
      const col = [];
      if (d.t === 'slide') {
        const aw = quatRotate(pq, d.a);
        if (posE) col.push(...masked(aw));
        if (dirE) col.push(0, 0, 0);
        return col;
      }
      const aw = d.t === 'hinge' ? quatRotate(pq, d.a) : AXES['xyz'[d.k]];
      if (posE) col.push(...masked(cross(aw, sub(tip, piv))));
      if (dirE) col.push(...scale(cross(aw, fwd), wOri));
      return col; // per radian (hinge values are stored in degrees, converted on update)
    });
    const m = e.length, n = J.length;
    if (!n) break;
    // (J J^T + l^2 I) y = e ; dq = J^T y
    const lam = (0.03 * chainLen) ** 2 + 1e-9;
    const A = Array.from({ length: m }, (_, r) => Array.from({ length: m }, (_, s) => {
      let v = r === s ? lam : 0;
      for (let k = 0; k < n; k++) v += J[k][r] * J[k][s];
      return v;
    }));
    const y = solveSym(A, [...e]);
    if (!y) break;
    let maxStep = 0;
    const dq = J.map((col) => { let v = 0; for (let r = 0; r < m; r++) v += col[r] * y[r]; return v; });
    dofs.forEach((d, k) => { maxStep = Math.max(maxStep, d.t === 'slide' ? Math.abs(dq[k]) / chainLen : Math.abs(dq[k])); });
    const sc = maxStep > 0.3 ? 0.3 / maxStep : 1;
    dofs.forEach((d, k) => {
      const step = dq[k] * sc;
      if (d.t === 'free') {
        const pi = P.par[d.i], pq = pi < 0 ? [0, 0, 0, 1] : P.wq[pi];
        const la = quatRotate(quatInv(pq), AXES['xyz'[d.k]]);
        P.lq[d.i] = quatMul(quatAxisAngle(la, step), P.lq[d.i]);
      } else d.v = clamp(d.v + (d.t === 'hinge' ? step / DEG : step), d.lo, d.hi);
    });
    for (const d of dofs) apply(d);
    // free dofs of one bone share lq: limits applied once per bone above (idempotent)
    P.fk(ids[0]);
  }
  // pole: swivel a free chain root so the chain bends toward the pole point
  if (c.kind === 'ik' && c.pole && ids.length >= 2 && jointType(bones[ids[0]]) === 'free') {
    const r0 = P.wp[ids[0]], tip = P.carry(lastI, tipBind), ax = sub(tip, r0);
    if (len(ax) > 1e-6) {
      const axn = norm(ax), mid = P.wp[ids[1]];
      const proj = (x) => { const v = sub(x, r0); return sub(v, scale(axn, dot(v, axn))); };
      const a = proj(mid), b = proj(c.pole);
      if (len(a) > 1e-6 && len(b) > 1e-6) {
        const ang = Math.atan2(dot(cross(a, b), axn), dot(a, b));
        const pi = P.par[ids[0]], pq = pi < 0 ? [0, 0, 0, 1] : P.wq[pi];
        P.lq[ids[0]] = quatMul(quatAxisAngle(quatRotate(quatInv(pq), axn), ang), P.lq[ids[0]]);
        P.fk(ids[0]);
      }
    }
  }
  // orient 'bind' with level: the direction is solved above; take the roll out too (bind rotations are identity, so the
  // swing from the bind direction to the solved one is all there should be), so a flat foot stays flat
  if (c.level && c.kind === 'ik' && c.orient === 'bind' && jointType(lastB) === 'free') {
    const pi = P.par[lastI], pq = pi < 0 ? [0, 0, 0, 1] : P.wq[pi];
    P.lq[lastI] = quatMul(quatInv(pq), quatBetween(fwdBind, norm(quatRotate(P.wq[lastI], fwdBind))));
    P.fk(lastI);
  }
  for (const d of dofs) if (d.t !== 'free') P.jv[d.i] = d.v; // joints following this chain read the solved value
  const tipNow = c.kind === 'ik' ? P.carry(lastI, tipBind) : null;
  P.ik.push({ name: c.name, kind: c.kind, err: c.kind === 'ik' ? len(masked(sub(tipNow, T))) : null, aimErrDeg: c.kind === 'aim' ? Math.acos(clamp(dot(norm(quatRotate(P.wq[lastI], fwdBind)), norm(sub(T, P.wp[lastI]))), -1, 1)) / DEG : null });
}

const perp = (v) => norm(cross(v, Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));

// Gaussian elimination with partial pivoting on a small dense system.
function solveSym(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) return null;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

// ---------- gaits: IK feet planted on the ground ----------
export const GAITS = {
  trot: { duty: 0.55, desc: 'diagonal pairs (dog, horse trot)' },
  walk: { duty: 0.75, desc: '4-beat lateral sequence: LH, LF, RH, RF' },
  pace: { duty: 0.55, desc: 'same-side pairs (camel)' },
  bound: { duty: 0.45, desc: 'front pair then back pair' },
  tripod: { duty: 0.55, desc: 'hexapod: alternating tripods' },
  wave: { duty: 0.8, desc: 'one leg at a time, back to front (slow, very stable)' },
  biped: { duty: 0.6, desc: 'two legs alternating (mech walker)' },
};

// legs: [{target, x, z}] -> phase per leg in [0,1)
export function gaitPhases(pattern, legs) {
  const cz = legs.reduce((a, l) => a + l.z, 0) / legs.length;
  const sides = { L: legs.filter((l) => l.x > 0).sort((a, b) => b.z - a.z), R: legs.filter((l) => l.x <= 0).sort((a, b) => b.z - a.z) };
  return legs.map((l) => {
    const left = l.x > 0, front = l.z > cz + 1e-6;
    const side = left ? sides.L : sides.R, rank = side.indexOf(l), nS = side.length;
    switch (pattern) {
      case 'trot': return (left !== front) ? 0.5 : 0;
      case 'pace': case 'biped': return left ? 0 : 0.5;
      case 'bound': return front ? 0 : 0.5;
      case 'walk': return ({ 'LH': 0, 'LF': 0.25, 'RH': 0.5, 'RF': 0.75 })[(left ? 'L' : 'R') + (front ? 'F' : 'H')];
      case 'tripod': return ((rank + (left ? 0 : 1)) % 2) * 0.5;
      case 'wave': return (((nS - 1 - rank) / Math.max(1, nS)) * 0.5 + (left ? 0 : 0.5)) % 1;
      default: return 0;
    }
  });
}

const smooth = (s) => s * s * (3 - 2 * s);
// Foot offset from its planted bind position at cycle fraction u (0 = touch-down at the front of the stride).
export function footOffset(u, g) {
  const { duty, stride, lift, dir } = g;
  let f, y = 0;
  if (u < duty) f = 0.5 - u / duty;                      // stance: slides back at constant speed (= body speed)
  else { const s = (u - duty) / (1 - duty); f = -0.5 + smooth(s); y = lift * Math.sin(Math.PI * s); }
  return [dir[0] * f * stride, y, dir[2] * f * stride];
}
