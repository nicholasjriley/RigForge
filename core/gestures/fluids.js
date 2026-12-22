// gesture family: fluids - things that drip, leak, pour, boil, splash.
// (Kind format and ctx helpers: core/gestures/index.js. Effects make small fx bones + rigid parts and animate their
// scale / position with beats: swell with scale, fall with `by` + ease 'in' (that is exactly gravity), splat with a
// squash scale, vanish with scale 0, reset with move [0,0,0] while invisible.)
//
// Shared machinery (below, before the kinds):
// - drop(): a CARRIER fx bone (moves in a straight line, ease linear) with a LEAF blob under it (falls with ease 'in',
//   scales, turns). Carrier `by: v*T` linear + blob `by: [0, -g T^2/2, 0]` ease in = an exact ballistic parabola for
//   any launch velocity, which one bone cannot do (one beat lerps all three axes).
// - fly(): writes that parabola, and (stretch) turns the blob so its long axis follows the velocity as it curves, so a
//   stream of drops reads as a stream.
// - pool(): fits n emissions per loop and a number of LANES (fx bones reused by successive emissions) that divides n,
//   so the wrapped three-loop pattern repeats exactly and the seam is clean.
// - loopWig(): a wiggle whose frequency is a whole number of cycles per loop with no fade: periodic, so it never jumps
//   at the loop point (noise wiggles are not periodic).
import { add, sub, scale, norm, len, cross, dot, quatAxisAngle, quatRotate, quatMul, quatInv, closestName, DEG } from '../math.js';
import { parseColor, parseRef } from '../ops.js';

const G = 9.81;
const WATER = '#62b6ff';
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const rv = (v) => v.map(r4);

// euler XYZ degrees of a quaternion (the inverse of quatFromEuler: R = Rx Ry Rz)
function eulerOf(q) {
  const [x, y, z, w] = q;
  const m13 = 2 * (x * z + y * w), m23 = 2 * (y * z - x * w), m33 = 1 - 2 * (x * x + y * y), m12 = 2 * (x * y - z * w), m11 = 1 - 2 * (y * y + z * z);
  const b = Math.asin(Math.max(-1, Math.min(1, m13)));
  return [Math.atan2(-m23, m33) / DEG, b / DEG, Math.atan2(-m12, m11) / DEG].map((a) => Math.round(a * 100) / 100);
}
// the rotation (euler) that turns +Y to point along v, about the fixed axis y x h (h = v's horizontal direction):
// continuous as v sweeps over the top of an arc and down (no flips)
function alongY(v, hAxis = null) {
  const h = [v[0], 0, v[2]], hl = len(h);
  const axis = hAxis || (hl > 1e-6 ? norm(cross([0, 1, 0], h)) : null);
  if (!axis) return v[1] >= 0 ? [0, 0, 0] : [180, 0, 0];
  return eulerOf(quatAxisAngle(axis, Math.atan2(hl, v[1])));
}

// a drop: carrier fx bone + leaf blob with a glossy sphere (or spec) on it. parent: a bone it rides (null = world).
function drop(ctx, tag, P, r, o = {}) {
  const c = ctx.fxBone(`${tag}_c`, { parent: o.parent ?? null, at: P, length: Math.max(r, 0.004) * 1.5 });
  const d = ctx.fxBone(tag, { parent: c, at: P, dir: [0, 1, 0], length: Math.max(r, 0.004) * 1.5 });
  ctx.part(d, { name: tag, kind: 'sphere', center: P, radius: r, segments: o.segments ?? 10, color: o.color ?? WATER, material: o.material ?? 'gloss', ...(o.rough != null ? { rough: o.rough } : { rough: 0.05 }), ...(o.opacity != null ? { opacity: o.opacity } : {}), ...(o.emissive ? { emissive: o.emissive } : {}) });
  return { c, d };
}
// a single leaf fx bone with one part on it (a puddle, a ring, a wisp)
function leaf(ctx, tag, P, spec, parent = null) {
  const b = ctx.fxBone(tag, { parent, at: P, dir: [0, 1, 0], length: 0.02 });
  ctx.part(b, { name: tag, ...spec });
  return b;
}
// a flat ring (ripple) at P on the plane y = P[1]
const ringSpec = (P, r, color, material = 'gloss', inner = 0.75) => ({ kind: 'revolve', from: P, to: [P[0], P[1] + 0.002, P[2]], profile: [[r * inner, 0], [r, 0], [r, 0.002], [r * inner, 0.002]], segments: 22, color, material, rough: 0.05 });
// a flat puddle disc
const puddleSpec = (P, r, color, material = 'gloss') => ({ kind: 'revolve', from: P, to: [P[0], P[1] + 0.003, P[2]], profile: [[0, 0], [r, 0], [r * 0.92, 0.003], [0, 0.003]], segments: 24, color, material, rough: 0.04 });
// a colour's luminance (0..1): dark liquids (mud, coffee) get only slightly lighter rings
function lum(c) { const [r, g, b] = parseColor(c, WATER); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
// a thin irregular puddle: a few overlapping flat discs (a blob, not a plate), slightly see-through, on one leaf at C
function puddleBlob(ctx, tag, C, R, color, key = '', parent = null, opacity = 0.82) {
  const b = ctx.fxBone(tag, { parent, at: C, dir: [0, 1, 0], length: 0.02 });
  const disc = (P, r, h) => ({ kind: 'revolve', from: rv(P), to: rv([P[0], P[1] + h, P[2]]), profile: [[0, 0], [r4(r), 0], [r4(r * 0.9), h], [0, h]], segments: 22, color, material: 'gloss', rough: 0.12, opacity });
  ctx.part(b, { name: tag, ...disc(C, R * 0.72, 0.0012) });
  for (let i = 0; i < 5; i++) {
    const a = (2 * Math.PI * (i + 0.35 * ctx.rand(`pa${key}_${i}`))) / 5, d = R * (0.38 + 0.14 * (ctx.rand(`pd${key}_${i}`) + 1) / 2), rr = R * (0.36 + 0.16 * (ctx.rand(`pr${key}_${i}`) + 1) / 2);
    ctx.part(b, { name: `${tag}_lobe`, ...disc([C[0] + Math.cos(a) * d, C[1] + 0.0001 * (i + 1), C[2] + Math.sin(a) * d], rr, 0.0011) });
  }
  return b;
}

// ballistic flight of drop q from where it is at t0, launch velocity v, for T s. stretch > 0: the blob is scaled
// [1-s/3, 1+s, 1-s/3] along its velocity (set by the caller) and turned to follow the arc.
function fly(beats, q, t0, v, T, { g = G, stretch = 0, steps = 3 } = {}) {
  beats.push({ bone: q.c, by: rv(scale(v, T)), at: [t0, t0 + T], ease: 'linear' });
  beats.push({ bone: q.d, by: [0, r4(-g * T * T / 2), 0], at: [t0, t0 + T], ease: 'in' });
  if (stretch) {
    const h = [v[0], 0, v[2]], axis = len(h) > 1e-6 ? norm(cross([0, 1, 0], h)) : null;
    const vel = (t) => [v[0], v[1] - g * t, v[2]];
    beats.push({ bone: q.d, rotate: alongY(vel(0), axis), at: t0 });
    for (let k = 1; k <= steps; k++) beats.push({ bone: q.d, rotate: alongY(vel((T * k) / steps), axis), at: [t0 + (T * (k - 1)) / steps, t0 + (T * k) / steps], ease: 'linear' });
  }
  return { t1: t0 + T };
}
// time for a body launched upward at vy from height y0 to come down to height y1 (>= 0 root of y0 + vy t - g t^2/2 = y1)
function flightTime(vy, y0, y1, g = G) {
  const a = -g / 2, b = vy, c = y0 - y1, disc = b * b - 4 * a * c;
  return disc < 0 ? (2 * Math.max(vy, 0)) / g : (-b - Math.sqrt(disc)) / (2 * a);
}
// reset a drop (both bones) to its bind place, unseen
function reset(beats, q, t) {
  beats.push({ bone: q.d, scale: 0, at: t });
  beats.push({ bone: q.c, move: [0, 0, 0], at: t });
  beats.push({ bone: q.d, move: [0, 0, 0], at: t });
  beats.push({ bone: q.d, rotate: [0, 0, 0], at: t });
}
// n emissions per loop of about `period` s and `lanes` (bones reused) dividing n so each one lives `life` s
function pool(ctx, period, life, maxLanes = 40, quiet = false) {
  if (ctx.particles) maxLanes = Math.min(maxLanes, ctx.particles);
  const D = ctx.D, mMax = Math.max(1, Math.floor(D / life + 1e-9)); // emissions per lane per loop (each must be gone before its lane is reused)
  let best = null;
  for (let L = 1; L <= maxLanes; L++) for (let m = 1; m <= mMax; m++) {
    const n = L * m, P = D / n, cost = Math.abs(Math.log(P / period)) + L * 0.004;
    if (!best || cost < best.cost) best = { n, lanes: L, cost };
  }
  const { n, lanes } = best, P = D / n;
  if (P > period * 1.15 && !quiet) ctx.note(`${ctx.kind}: thinned to one every ${P.toFixed(3)} s (at most ${maxLanes} in flight at once)`);
  if (life > D) ctx.warn(`${ctx.kind}: one effect lives ${life.toFixed(2)} s, longer than the ${D.toFixed(2)} s loop; give a longer duration`);
  const starts = [];
  for (let i = 0; i < 3 * n; i++) starts.push(i * P);
  return { n, period: P, lanes, starts };
}
// a periodic wiggle (whole cycles per loop, no fade) over the wrap span [0, 3D] (or [0, D] if not wrapped)
function loopWig(ctx, bone, w, cyclesPerLoop, wrap = true) {
  const k = Math.max(1, Math.round(cyclesPerLoop));
  return { bone, wiggle: { ...w, hz: k / ctx.D, fade: 0 }, at: [0, (wrap ? 3 : 1) * ctx.D] };
}
// a solid's primitive spec (solids are stored as {csg: {prim: {kind, ...}}}; booleans nest a and b): the first primitive
function primOf(s) { let c = s.csg || s; for (let k = 0; k < 8 && c && !c.kind; k++) c = c.prim || c.a || c.args?.[0] || null; return c && c.kind ? c : null; }
// an approximate radius of a container bone, from its solids (cylinder / revolve / sphere) or its length
// (with a height y and a revolve solid: the inner wall's radius at that height, so a liquid surface fits inside)
function vesselRadius(ctx, bone, y = null) {
  let R = 0, inner = Infinity;
  for (const s0 of ctx.state.solids || []) {
    if (s0.bone !== bone) continue;
    const s = primOf(s0);
    if (!s) continue;
    if (s.kind === 'revolve' && Array.isArray(s.profile) && y != null && Array.isArray(s.from) && Array.isArray(s.to)) {
      const ax = sub(s.to, s.from), L = len(ax), h = ((y - s.from[1]) / (ax[1] || 1e-9)) * L; // height along a vertical-ish axis
      const pr = s.profile;
      for (let i = 0; i < pr.length; i++) { const a = pr[i], b = pr[(i + 1) % pr.length]; if ((a[1] - h) * (b[1] - h) <= 0 && a[1] !== b[1]) { const rr = a[0] + ((h - a[1]) / (b[1] - a[1])) * (b[0] - a[0]); if (rr > 1e-3) inner = Math.min(inner, rr); } }
    }
    if (s.kind === 'revolve' && Array.isArray(s.profile)) R = Math.max(R, ...s.profile.map((q) => q[0]));
    else if ((s.kind === 'cylinder' || s.kind === 'cone') && s.radius) R = Math.max(R, s.radius, s.tipRadius || 0);
    else if (s.kind === 'sphere' && s.radius) R = Math.max(R, s.radius);
    else if (s.kind === 'box' && s.size) R = Math.max(R, Math.min(s.size[0], s.size[2]) / 2);
  }
  if (Number.isFinite(inner)) return inner * 0.96;
  return R > 0 ? R * 0.88 : ctx.length(bone) * 0.6;
}
// the top of a solid named water / liquid / pond / pool below point P (a fountain's basin water): its y, or null
function waterLevel(ctx, P) {
  let best = null;
  for (const s0 of ctx.state.solids || []) {
    if (!/water|liquid|pond|pool/i.test(s0.name || '')) continue;
    const s = primOf(s0);
    if (!s) continue;
    let top = null;
    try {
      if (s.from && s.to) top = Math.max(ctx.point(s.from)[1], ctx.point(s.to)[1]);
      else if (s.center && s.size) top = ctx.point(s.center)[1] + s.size[1] / 2;
      else if (s.center && s.radius) top = ctx.point(s.center)[1] + s.radius;
    } catch { continue; }
    if (top != null && top < P[1] - 1e-4 && (best == null || top > best)) best = top;
  }
  return best;
}
// how far the water under the nozzle reaches out from it, horizontally (a round pool's radius minus the nozzle's
// offset from its centre; a box pool's nearest edge), or null
function waterReach(ctx, P) {
  let best = null;
  for (const s0 of ctx.state.solids || []) {
    if (!/water|liquid|pond|pool/i.test(s0.name || '')) continue;
    const s = primOf(s0);
    if (!s) continue;
    let reach = null;
    try {
      if (s.from && s.to && s.radius) { const a = ctx.point(s.from), b = ctx.point(s.to); reach = [s.radius].flat()[0] - Math.hypot(P[0] - (a[0] + b[0]) / 2, P[2] - (a[2] + b[2]) / 2); }
      else if (s.center && s.size) { const c = ctx.point(s.center); reach = Math.min(s.size[0] / 2 - Math.abs(P[0] - c[0]), s.size[2] / 2 - Math.abs(P[2] - c[2])); }
      else if (s.center && s.radius) { const c = ctx.point(s.center); reach = s.radius - Math.hypot(P[0] - c[0], P[2] - c[2]); }
    } catch { continue; }
    if (reach != null && reach > 0.02 && (best == null || reach > best)) best = reach;
  }
  return best;
}
const VESSEL = ['pot', 'cauldron', 'kettle', '*cauldron*', '*pot', '*pot_*', 'pan', '*kettle*', 'bucket', '*bucket*', 'bowl', '*bowl*', 'tub', 'vat', '*vat*', 'cup', 'mug', '*mug*', '*cup*', 'barrel', '*barrel*', 'jar', '*jar*', 'tank', 'glass'];
const LID = ['lid', '*lid*', '*lid', 'cover', '*cover*', 'cap'];
// world position of a bind point carried into pose W by its bone (for a world-space effect bone to reach)
const steamSpec = (P, r, color = '#f2f5f8', opacity = 0.38) => ({ kind: 'sphere', center: P, radius: r, segments: 20, color, material: 'matte', opacity });
// a soft puff: three overlapping see-through spheres on one leaf (reads as vapour, not a balloon)
function puff(ctx, tag, P, r, color, parent = null, opacity = 0.3) {
  const b = ctx.fxBone(tag, { parent, at: P, dir: [0, 1, 0], length: 0.02 });
  ctx.part(b, { name: tag, ...steamSpec(P, r * 0.85, color, opacity) });
  ctx.part(b, { name: `${tag}_b`, ...steamSpec(add(P, [r * 0.55, r * 0.35, r * 0.2]), r * 0.62, color, opacity * 0.9) });
  ctx.part(b, { name: `${tag}_c`, ...steamSpec(add(P, [-r * 0.45, r * 0.6, -r * 0.3]), r * 0.55, color, opacity * 0.8) });
  return b;
}
// a colour mixed toward white (k = 0..1): bubble highlights, foam, froth
function lighten(c, k) { const [r, g, b] = parseColor(c, WATER); const h = (x) => Math.round(Math.max(0, Math.min(1, k >= 0 ? x + (1 - x) * k : x * (1 + k))) * 255).toString(16).padStart(2, '0'); return `#${h(r)}${h(g)}${h(b)}`; } // k < 0 darkens

// throw drop q (bound at bind point `bind`, parent null = world) at e.t from world point e.P with velocity e.v; it flies
// a true parabola (stretched along its velocity), lands at height e.landY, splats flat and vanishes. -> time it is gone
function launch(beats, q, bind, e, { stretch = 0.8, splat = true, g = G, grow = 0.03, streak = null } = {}) {
  // (a spout at or under the landing height, a teapot tipped on the floor, gives ~0 s of flight: keep it longer than
  // the drop's grow step so its beats stay in order)
  const T = Math.max(grow + 0.02, e.T ?? flightTime(e.v[1], e.P[1], e.landY, g));
  const sz = e.sz ?? 1, s = stretch;
  beats.push({ bone: q.c, move: rv(sub(e.P, bind)), at: e.t });
  beats.push({ bone: q.d, scale: rv([sz * (1 - s / 3), sz * (1 + s), sz * (1 - s / 3)]), at: [e.t, e.t + grow], ease: 'out' });
  fly(beats, q, e.t, e.v, T, { g, stretch: s ? 1 : 0 });
  const tl = e.t + T;
  if (s && streak) { // a stream: each drop draws out as it speeds up, so the gaps between drops stay closed (and it thins)
    const vl = Math.hypot(e.v[0], e.v[1] - g * T, e.v[2]), L = Math.max(1 + s * 0.7, Math.min(9, (vl * streak.every * 1.25) / (2 * streak.r * sz)));
    beats.push({ bone: q.d, scale: rv([sz * Math.max(0.42, 0.8 - 0.04 * L), sz * L, sz * Math.max(0.42, 0.8 - 0.04 * L)]), at: [e.t + grow, tl], ease: 'linear', note: 'draws out as it speeds up' });
  } else if (s) beats.push({ bone: q.d, scale: rv([sz * (1 - s / 4), sz * (1 + s * 0.7), sz * (1 - s / 4)]), at: [e.t + grow, tl], note: 'eases toward round as it slows' });
  if (splat) {
    beats.push({ bone: q.d, rotate: [0, 0, 0], at: tl });
    beats.push({ bone: q.d, scale: rv([sz * 1.9, sz * 0.22, sz * 1.9]), at: [tl, tl + 0.05], ease: 'out', note: 'splat' });
    beats.push({ bone: q.d, scale: 0, at: [tl + 0.05, tl + 0.13] });
    reset(beats, q, tl + 0.14);
    return tl + 0.14;
  }
  beats.push({ bone: q.d, scale: 0, at: [Math.max(e.t + grow, tl - 0.04), tl] });
  reset(beats, q, tl + 0.001);
  return tl + 0.001;
}
// the steady body of a stream: a glossy tube of tapering cones along the parabola from P with launch velocity v down
// to height landY (or for T s), on one leaf fx bone at P (so it can shimmer / grow by scale about the nozzle). A
// fountain's arc is a standing shape; drops flying along it give the motion. The tube thins as the water speeds up
// (continuity: r ~ 1/sqrt(speed)).
function arcTube(ctx, tag, P, v, { landY = null, T = null, r0, color, g = G, parent = null, segs = null, opacity = null }) {
  const TT = T ?? flightTime(v[1], P[1], landY, g);
  const at = (t) => [P[0] + v[0] * t, P[1] + v[1] * t - (g * t * t) / 2, P[2] + v[2] * t];
  const sp = (t) => Math.hypot(v[0], v[1] - g * t, v[2]), s0 = Math.max(0.05, sp(0));
  const n = segs ?? Math.max(4, Math.min(14, Math.round(len(sub(at(TT), P)) / (r0 * 6))));
  const b = ctx.fxBone(tag, { parent, at: P, dir: norm(v), length: Math.max(0.01, r0 * 3) });
  let prev = P, prevR = r0;
  for (let i = 1; i <= n; i++) {
    const t = (TT * i) / n, q = at(t), rr = Math.max(r0 * 0.35, r0 * Math.sqrt(s0 / Math.max(0.05, sp(t))));
    ctx.part(b, { name: `${tag}_seg`, kind: 'cone', from: rv(prev), to: rv(q), radius: r4(prevR), tipRadius: r4(rr), segments: 10, color, material: 'gloss', rough: 0.04, ...(opacity != null ? { opacity } : {}) });
    if (i < n) ctx.part(b, { name: `${tag}_joint`, kind: 'sphere', center: rv(q), radius: r4(rr), segments: 10, color, material: 'gloss', rough: 0.04, ...(opacity != null ? { opacity } : {}) });
    prev = q; prevR = rr;
  }
  return { bone: b, T: TT, end: at(TT) };
}
// a ripple ring at world point P (on a leaf bone), spreading and fading from time t
function ripple(beats, ring, bind, P, t, sz = 1, dur = 0.55) {
  const k = dur / 0.55;
  beats.push({ bone: ring, move: rv(sub(P, bind)), at: t });
  beats.push({ bone: ring, scale: [sz * 0.5, 1, sz * 0.5], at: [t, t + 0.03 * k] });
  beats.push({ bone: ring, scale: [sz * 3.2, 0.6, sz * 3.2], at: [t + 0.03 * k, t + 0.55 * k], ease: 'out' });
  beats.push({ bone: ring, scale: 0, at: [t + 0.4 * k, t + 0.56 * k] });
  return t + 0.57 * k;
}
// the horizontal direction from a bone's axis out to a point on its surface (a hole in a barrel squirts outward)
function outward(ctx, ref) {
  const bn = ctx.refBone(ref), P = ctx.point(ref);
  if (!bn) return [0, 0, 1];
  const a = ctx.head(bn), d = sub(ctx.tail(bn), a), L2 = Math.max(1e-9, dot(d, d));
  const u = Math.max(0, Math.min(1, dot(sub(P, a), d) / L2)), c = add(a, scale(d, u));
  let o = sub(P, c); o = [o[0], 0, o[2]];
  if (len(o) < 1e-4) { const dd = [d[0], 0, d[2]]; return len(dd) > 1e-4 ? norm(dd) : [0, 0, 1]; }
  return norm(o);
}
// a moving emitter: the world point and the world rotation of its bone at time t of the base clip (or bind)
function emitterAt(ctx, ref, t) {
  const bn = ctx.refBone(ref);
  if (!bn || !ctx.baseClip) return { P: ctx.point(ref), q: [0, 0, 0, 1] };
  const c = ctx.clip(ctx.baseClip), D = c.duration || ctx.D, W = ctx.world(c, ((t % D) + D) % D);
  return { P: ctx.at(W, ref), q: W.get(bn).q };
}

// the head as an ellipsoid (from its flesh shape or solid; else guessed from the bone), with its forward / up / side
// directions, and surface points by latitude / longitude (0, 0 = the middle of the face; lat +30 = forehead)
function headGeo(ctx, head) {
  let C = null, rad = null, best = 0;
  for (const s0 of [...(ctx.state.shapes || []), ...(ctx.state.solids || [])]) {
    if (s0.bone !== head || s0.mode === 'subtract') continue;
    const s = s0.csg ? primOf(s0) : s0;
    if (!s) continue;
    const r3 = s.radii ? [...s.radii] : s.radius && (s.kind === 'sphere' || s.kind === 'ellipsoid') ? [s.radius, s.radius, s.radius] : null;
    if (!r3 || s.center == null) continue;
    const v = r3[0] * r3[1] * r3[2];
    if (v > best) { try { C = ctx.point(s.center); rad = r3; best = v; } catch { /* unresolvable centre */ } }
  }
  const L = ctx.length(head);
  if (!C) { C = ctx.point(`${head}@0.5`); rad = [L * 0.45, L * 0.5, L * 0.45]; }
  const hd = ctx.dir(head);
  let fwd = null;
  if (Math.abs(hd[1]) < 0.7) fwd = norm([hd[0], 0, hd[2]]);
  else {
    const eyes = (ctx.state.shapes || []).filter((s) => s.bone === head && /eye/i.test(s.id || s.name || '') && s.center != null);
    if (eyes.length) { let e = [0, 0, 0]; for (const s of eyes) e = add(e, ctx.point(s.center)); e = sub(scale(e, 1 / eyes.length), C); e = [e[0], 0, e[2]]; if (len(e) > 1e-4) fwd = norm(e); }
  }
  fwd ||= [0, 0, 1];
  const up = [0, 1, 0], side = norm(cross(up, fwd));
  const along = (u) => 1 / Math.sqrt((u[0] / rad[0]) ** 2 + (u[1] / rad[1]) ** 2 + (u[2] / rad[2]) ** 2);
  const a = along(side), b = along(up), c = along(fwd);
  const at = (lat, lon, out = 0) => { const la = lat * DEG, lo = lon * DEG; return add(C, add(scale(side, (a + out) * Math.cos(la) * Math.sin(lo)), add(scale(up, (b + out) * Math.sin(la)), scale(fwd, (c + out) * Math.cos(la) * Math.cos(lo))))); };
  return { C, rad, fwd, up, side, a, b, c, at, size: Math.max(a, b, c) };
}
// where a mouth is: the tip of a jaw bone, else low on the front of the head
function mouthPoint(ctx, head) {
  const jaw = ctx.find('jaw', '*jaw*', 'mouth', '*mouth*');
  if (jaw && jaw !== head) return { P: ctx.point(`${jaw}@0.9`), bone: jaw, geo: headGeo(ctx, head) };
  const g = headGeo(ctx, head);
  return { P: g.at(-38, 0, 0.002), bone: head, geo: g };
}
// one drip lane set: drops that swell at a (possibly moving) point, let go, fall and splat (drip, soaked)
function dripStream(ctx, beats, from, { every, r, floor, color, material = 'gloss', ripple = true, phase = 0, swellK = 0.55, tag = 'drip' }) {
  const P = ctx.point(from), carrier = ctx.refBone(from);
  const h = P[1] - floor - r * 0.2;
  if (h <= r) throw new Error(`gesture ${ctx.kind}: the point ${typeof from === 'string' ? from : JSON.stringify(from)} is only ${(P[1] - floor).toFixed(3)} m above the floor (y=${floor}); give floor or a higher point`);
  // falling from a moving point: the floor stays where it is, the drop falls from wherever the point is when it lets go
  const hMax = carrier && ctx.baseClip ? h + ctx.size * 0.1 : h, tFallMax = Math.sqrt((2 * hMax) / G), splat = 0.07, fade = 0.2;
  const per0 = Math.max(every, 0.15), hang = Math.min(0.12, per0 * 0.1);
  // a drop must be gone within one loop (a short walk clip): the swelling gives way first
  const swell = Math.max(0.08, Math.min(per0 * swellK, 0.9, ctx.D * 0.97 - hang - tFallMax - splat - fade));
  const life = swell + hang + tFallMax + splat + fade;
  const pl = pool(ctx, per0, life, 12, true), { n, period, lanes } = pl;
  const drops = [], rings = [];
  for (let l = 0; l < lanes; l++) {
    const d = ctx.fxBone(tag, { at: P, dir: [0, -1, 0], length: r * 2 });
    ctx.part(d, { name: `${tag}_drop`, kind: 'sphere', center: [P[0], P[1] - r * 0.95, P[2]], radius: r, segments: 12, color, material, rough: 0.05 });
    drops.push(d);
    beats.push({ bone: d, scale: 0, at: 0 });
    if (ripple) {
      const g = [P[0], floor + 0.001, P[2]], rg = ctx.fxBone(`${tag}_ring`, { at: g, dir: [0, 1, 0], length: r });
      ctx.part(rg, { name: `${tag}_ring`, ...ringSpec(g, r * 1.5, color, material) });
      rings.push(rg);
      beats.push({ bone: rg, scale: 0, at: 0 });
    }
  }
  pl.starts.forEach((s0, i) => {
    const l = i % lanes, d = drops[l], s = s0 + phase * period + (i % n ? ctx.rand(`${tag}${i % n}`) * period * 0.04 : 0) + 0.001;
    const tLet = s + swell + hang;
    // how far it falls: from where the point is at the let-go (it may be riding a walk)
    const em = emitterAt(ctx, from, tLet), hh = Math.max(r * 2, em.P[1] - floor - r * 0.2 - r * 0.95), tFall = Math.sqrt((2 * hh) / G), tLand = tLet + tFall, tGone = tLand + splat + fade;
    if (carrier) beats.push({ bone: d, reach: from, at: [s, s], note: 'rides the point while it forms' });
    beats.push({ bone: d, scale: [0.75, 0.85, 0.75], at: [s, s + swell], ease: 'in' });
    beats.push({ bone: d, wiggle: { scale: [0.06, 0.1, 0.06], hz: 7, decay: 3, fade: 0.05 }, at: [s + swell * 0.6, tLet] });
    beats.push({ bone: d, scale: [0.85, 1.3, 0.85], at: [s + swell, tLet], ease: 'in', note: 'stretches as it lets go' });
    beats.push({ bone: d, by: [0, -hh, 0], at: [tLet, tLand], ease: 'in', note: 'falls (ease in = gravity)' });
    beats.push({ bone: d, scale: [0.7, 1.5, 0.7], at: [tLet, tLet + tFall * 0.5] });
    beats.push({ bone: d, scale: [1.9, 0.25, 1.9], at: [tLand, tLand + splat], ease: 'out', note: 'splat' });
    beats.push({ bone: d, scale: 0, at: [tLand + splat, tGone] });
    beats.push({ bone: d, move: [0, 0, 0], at: [tGone, tGone], note: 'back to the point, unseen' });
    if (ripple) {
      const rg = rings[l], landP = [em.P[0], floor + 0.001, em.P[2]];
      beats.push({ bone: rg, move: rv(sub(landP, [P[0], floor + 0.001, P[2]])), at: tLand });
      beats.push({ bone: rg, scale: [0.7, 1, 0.7], at: [tLand, tLand + 0.03] });
      beats.push({ bone: rg, scale: [3.2, 0.5, 3.2], at: [tLand + 0.03, tLand + 0.6], ease: 'out' });
      beats.push({ bone: rg, scale: 0, at: [tLand + 0.45, tLand + 0.62] });
    }
  });
  return { lanes, period };
}
// how long one drip lives (swell, hang, fall, splat, fade) from point `from` to `floor`, with drops every `per` s
function dripLife(ctx, from, floor, per) {
  try {
    const P = ctx.point(fixPoint(ctx, from, 'from')), h = Math.max(0.01, P[1] - (floor ?? ctx.floor));
    return Math.min(Math.max(per, 0.15) * 0.55, 0.9) + Math.min(0.12, per * 0.1) + Math.sqrt((2 * h) / G) + 0.27;
  } catch { return per * 2; } // a bad point: build() says what is wrong
}
// a loop of k whole periods (k >= kMin) long enough for an effect that lives `life` s
function fitLoop(per, life, kMin = 1) { return per * Math.max(kMin, Math.ceil((life * 1.03) / per - 1e-9)); }
// a fountain's nozzle, landing level, height and drop life (shared by its duration and build)
function fountainSetup(ctx, p) {
  let from = fixPoint(ctx, p.from, 'from');
  if (from == null) { const b = ctx.need('from (the nozzle point)', 'spout', 'nozzle', '*spout*', '*nozzle*', 'fountain', '*fountain*', 'jet', '*jet*'); from = `${b}.tail`; }
  const P0 = ctx.point(from), wl = p.floor == null ? waterLevel(ctx, P0) : null, floor = p.floor ?? wl ?? ctx.floor;
  if (P0[1] < floor - 1e-6) throw new Error(`gesture fountain: the nozzle (y=${P0[1].toFixed(3)}) is below the floor/water level (y=${floor}); give floor`);
  const r = p.size ?? Math.max(0.008, ctx.size * 0.011), landY = floor + r * 0.3;
  // arcs over a basin of water and no height given: rise just high enough to land at ~3/4 of the water's reach
  // (the model-size default threw a garden fountain's ring 1.6 m out onto the ground)
  let H0 = p.height;
  const reach = p.height == null && p.floor == null && p.mode !== 'jet' ? waterReach(ctx, P0) : null;
  if (reach) {
    const tan = Math.tan((p.mode === 'arc' ? 48 : 62) * DEG), dist = (h) => { const vy = Math.sqrt(2 * G * h); return (vy / tan) * flightTime(vy, P0[1], landY); };
    let lo = 0.005, hi = Math.max(0.1, ctx.size * 0.4);
    if (dist(lo) < reach * 0.75) { for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (dist(m) < reach * 0.75) lo = m; else hi = m; } H0 = Math.max(0.02, lo); ctx.note(`fountain: height ${H0.toFixed(2)} m so the arcs land in the water (reach ${reach.toFixed(2)} m; give height to change)`); }
  }
  const H = (H0 ?? Math.max(0.1, ctx.size * 0.4)) * p.amount, vy0 = Math.sqrt(2 * G * H);
  const life = Math.max(0.62, flightTime(vy0 * 1.05, P0[1], landY) + 0.16);
  return { from, P0, floor, H, vy0, r, landY, life, watered: wl != null };
}
// sample the world pose of beats compiled into a scratch clip (a spray leaving a head the gesture itself moves; a
// liquid reacting to its container's motion): returns W(t); the scratch clip is removed again
function probe(ctx, beats) {
  if (!beats.length) { const c = ctx.baseClip ? ctx.clip(ctx.baseClip) : null; return (t) => ctx.world(c, c ? t % (c.duration || ctx.D) : 0); }
  const nm = ctx.uniq(`__${ctx.kind}_probe`);
  ctx.beats(beats, { name: nm, loop: false });
  const c = ctx.clip(nm);
  ctx.state.clips = ctx.state.clips.filter((x) => x !== c);
  return (t) => ctx.world(c, Math.max(0, Math.min(c.duration, t)));
}

// when and where a foot lands in a clip: ONE footfall per stride, at the moment it comes down, where it is then.
// The foot's height over the clip: after each swing peak (the high point of a stride), the first low point in the bottom
// 30% of its range is the touchdown. (Planted contacts from an IK walk land on the same moments; an FK
// walk in place slides its feet, so it never "plants", and its toe dips a second time mid-stance, which a plain
// "low points" search would count as a second footfall.)
function footfalls(ctx, clip, foot) {
  const c = ctx.clip(clip), D = c.duration || ctx.D, N = Math.max(24, Math.round(D * 60)), ys = [], ps = [];
  const pt = `${foot}.mid`;
  for (let i = 0; i < N; i++) { const W = ctx.world(c, (D * i) / N), q = ctx.at(W, pt); ps.push(q); ys.push(q[1]); }
  const lo = Math.min(...ys), hi = Math.max(...ys), rg = hi - lo;
  if (rg < 0.005) return []; // it never lifts
  const loop = c.loop !== false, Y = (i) => ys[loop ? ((i % N) + N) % N : Math.max(0, Math.min(N - 1, i))];
  const peaks = [];
  for (let i = 0; i < N; i++) if (Y(i) >= Y(i - 1) && Y(i) > Y(i + 1) && Y(i) > lo + rg * 0.6) peaks.push(i);
  // merge peaks closer than a sixth of the clip (a wobbly swing): keep the higher
  const kept = [];
  for (const i of peaks) { const j = kept.findIndex((k) => Math.min(Math.abs(k - i), N - Math.abs(k - i)) < N / 6); if (j < 0) kept.push(i); else if (Y(i) > Y(kept[j])) kept[j] = i; }
  const out = [];
  for (const i of kept) for (let k = 1; k < N; k++) {
    if (!loop && i + k >= N) break;
    if (Y(i + k) <= lo + rg * 0.3 && Y(i + k + 1) >= Y(i + k)) { const q = (i + k) % N; if (!out.some((o) => o.q === q)) out.push({ q, t: (D * q) / N, p: ps[q] }); break; } // two swing peaks of one stride land once
  }
  return out.sort((a, b) => a.t - b.t);
}
// where a foot stands: one per stride, from the engine's stance contacts (ctx.contacts finds the stance of a
// treadmill walk too: low and sliding backward), else from footfalls(). Each: t (touchdown, in [0, D)), P (the sole
// under the ball of the foot, on the floor), fwd (the foot's horizontal direction), yaw (deg about +Y from +Z), v (the
// ground's speed under the foot: on a walk in place the stance foot slides back, and what lies on the ground should
// slide with it, so a puddle or print stays under the shoe and then trails away behind), len (the foot's length).
function stances(ctx, clip, foot) {
  const c = ctx.clip(clip), Dc = c.duration || ctx.D, L = ctx.length(foot), wrapT = (t) => ((t % Dc) + Dc) % Dc;
  const sole = (W) => { const a = ctx.at(W, `${foot}.head`), b = ctx.at(W, `${foot}.tail`); return { P: [a[0] + (b[0] - a[0]) * 0.62, ctx.floor, a[2] + (b[2] - a[2]) * 0.62], f: [b[0] - a[0], 0, b[2] - a[2]] }; };
  let cs = [];
  try { cs = ctx.contacts(c, `${foot}.tail`) || []; } catch { cs = []; }
  const out = [];
  for (const k of cs) {
    const t0 = wrapT(k.t0), dur = Math.max(1e-3, k.t1 - k.t0), s0 = sole(ctx.world(c, t0)), s1 = sole(ctx.world(c, wrapT(k.t0 + Math.min(dur, 0.2))));
    let v = scale(sub(s1.P, s0.P), 1 / Math.min(dur, 0.2));
    v = [v[0], 0, v[2]];
    if (len(v) < 0.08) v = [0, 0, 0]; // a planted foot (an IK walk): the ground stays put
    const fwd = len(s0.f) > 1e-6 ? norm(s0.f) : [0, 0, 1];
    out.push({ t: t0, P: s0.P, fwd, yaw: Math.atan2(fwd[0], fwd[2]) / DEG, v, len: L });
  }
  if (out.length) return out.sort((a, b) => a.t - b.t);
  return footfalls(ctx, clip, foot).map((f) => { const s = sole(ctx.world(c, wrapT(f.t))), fwd = len(s.f) > 1e-6 ? norm(s.f) : [0, 0, 1]; return { t: wrapT(f.t), P: s.P, fwd, yaw: Math.atan2(fwd[0], fwd[2]) / DEG, v: [0, 0, 0], len: L }; });
}
// the feet of a rig: foot.L/R, plus front paws (hand.L/R) whose tips are near the floor (a quadruped)
function feetOf(ctx) {
  const out = [], lo = ctx.floor, H = ctx.size;
  for (const r of ['foot.L', 'foot.R', 'hand.L', 'hand.R']) {
    const b = ctx.find(r);
    if (!b || out.includes(b)) continue;
    if (r.startsWith('hand') && ctx.tail(b)[1] - lo > H * 0.12) continue;
    out.push(b);
  }
  return out;
}

// ---------------------------------------------------------------- params a small model gets wrong
// a point param: a bone typo gets "did you mean", a bare bone name means its tip
function fixPoint(ctx, ref, label) {
  if (ref == null || Array.isArray(ref)) return ref;
  const names = ctx.bones();
  const bad = (bn, what) => { const h = closestName(bn, names); return new Error(`gesture ${ctx.kind}.${label}: no bone '${bn}'${h ? `; did you mean '${h}'?` : ''} (${what}). Bones: ${names.slice(0, 30).join(', ')}${names.length > 30 ? '...' : ''}`); };
  const one = (s) => {
    if (typeof s !== 'string') return s;
    if (ctx.has(s)) return `${s}.tail`; // a bare bone name: its tip
    const m = parseRef(s);
    if (!m) throw bad(s, 'a point is "bone.head|tail|mid", "bone@0.3", {at, offset} or [x,y,z]');
    if (!ctx.has(m.bone)) throw bad(m.bone, `in '${s}'`);
    return s;
  };
  if (typeof ref === 'string') return one(ref);
  if (typeof ref === 'object') return { ...ref, at: one(ref.at) };
  return ref;
}
// a bone param (pot, lid, head...): the bone, or an error with a did-you-mean
function needBone(ctx, what, name) {
  if (ctx.has(name)) return name;
  const names = ctx.bones(), h = closestName(name, names);
  throw new Error(`gesture ${ctx.kind}: no bone '${name}' for ${what}${h ? `; did you mean '${h}'?` : ''}. Bones: ${names.slice(0, 30).join(', ')}${names.length > 30 ? '...' : ''}`);
}
// the model's largest extent (a long fish is 0.5 m long but 0.1 m tall)
function extent(ctx) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of ctx.state.bones) if (!b.control && !b.fx) for (const q of [b.head, b.tail]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  return Number.isFinite(lo[0]) ? Math.max(0.1, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 1;
}

// ---------------------------------------------------------------- the body's surface (flesh shapes and solids, bind pose)
// each primitive as {kind, bone, ...} in world space: ellipsoids/spheres {C, R:[rx,ry,rz]}, capsules/cones/cylinders
// {a, b, ra, rb}, revolves {a, b, prof}, boxes {C, h}
function bodyPrims(ctx) {
  const out = [];
  const P = (v) => { try { return ctx.point(v); } catch { return null; } };
  for (const s0 of [...(ctx.state.shapes || []), ...(ctx.state.solids || [])]) {
    if (s0.mode === 'subtract' || !s0.bone) continue;
    if (ctx.bone(s0.bone)?.fx) continue;
    const s = s0.csg ? primOf(s0) : s0;
    if (!s) continue;
    const k = s.kind;
    if ((k === 'ellipsoid' || k === 'sphere') && s.center != null) { const C = P(s.center); const R = s.radii ? [...s.radii] : [s.radius, s.radius, s.radius]; if (C && R.every((x) => x > 0)) out.push({ kind: 'ell', bone: s0.bone, C, R }); }
    else if ((k === 'capsule' || k === 'cone' || k === 'cylinder') && s.from != null && s.to != null) {
      const a = P(s.from), b = P(s.to); if (!a || !b) continue;
      const ra = Array.isArray(s.radius) ? s.radius[0] : s.radius ?? 0.02, rb = Array.isArray(s.radius) ? s.radius[1] : s.tipRadius ?? s.radius ?? ra;
      out.push({ kind: 'seg', bone: s0.bone, a, b, ra, rb });
    } else if (k === 'revolve' && Array.isArray(s.profile) && s.from && s.to) { const a = P(s.from), b = P(s.to); if (a && b) out.push({ kind: 'rev', bone: s0.bone, a, b, prof: s.profile }); }
    else if (k === 'box' && s.center && s.size) { const C = P(s.center); if (C) out.push({ kind: 'box', bone: s0.bone, C, h: s.size.map((x) => x / 2) }); }
  }
  return out;
}
// the highest body surface straight below (x, y0, z), skipping the bones in `skip`: its y, or null
function surfaceBelow(ctx, x, y0, z, skip = new Set(), prims = bodyPrims(ctx)) {
  let best = null;
  const hit = (y) => { if (y < y0 && (best == null || y > best)) best = y; };
  for (const q of prims) {
    if (skip.has(q.bone)) continue;
    if (q.kind === 'ell') { const u = ((x - q.C[0]) / q.R[0]) ** 2 + ((z - q.C[2]) / q.R[2]) ** 2; if (u < 1) hit(q.C[1] + q.R[1] * Math.sqrt(1 - u)); }
    else if (q.kind === 'seg') for (let i = 0; i <= 12; i++) { const c = add(q.a, scale(sub(q.b, q.a), i / 12)), r = q.ra + ((q.rb - q.ra) * i) / 12, d2 = (x - c[0]) ** 2 + (z - c[2]) ** 2; if (d2 < r * r) hit(c[1] + Math.sqrt(r * r - d2)); }
    else if (q.kind === 'rev') { const d = Math.hypot(x - q.a[0], z - q.a[2]), H = q.b[1] - q.a[1]; let top = null; for (let i = 0; i < q.prof.length; i++) { const A = q.prof[i], B = q.prof[(i + 1) % q.prof.length]; if ((A[0] - d) * (B[0] - d) <= 0 && A[0] !== B[0]) { const h = A[1] + ((d - A[0]) / (B[0] - A[0])) * (B[1] - A[1]); const y = q.a[1] + (h / Math.max(1e-9, Math.max(...q.prof.map((v) => v[1])))) * H; if (top == null || y > top) top = y; } } if (top != null) hit(top); }
    else if (q.kind === 'box') { if (Math.abs(x - q.C[0]) < q.h[0] && Math.abs(z - q.C[2]) < q.h[2]) hit(q.C[1] + q.h[1]); }
  }
  return best;
}
// how far from point P along the horizontal direction d the bone's own surface is (a hole on a barrel's side)
function surfaceOut(ctx, bone, P, d, prims = bodyPrims(ctx)) {
  let best = 0;
  for (const q of prims) {
    if (q.bone !== bone) continue;
    let r = 0;
    if (q.kind === 'ell') { const o = sub(P, q.C); const A = d.reduce((s, v, i) => s + (v / q.R[i]) ** 2, 0), B = 2 * d.reduce((s, v, i) => s + (v * o[i]) / q.R[i] ** 2, 0), C = o.reduce((s, v, i) => s + (v / q.R[i]) ** 2, 0) - 1, disc = B * B - 4 * A * C; if (disc > 0) r = (-B + Math.sqrt(disc)) / (2 * A); }
    else if (q.kind === 'rev') { const H = q.b[1] - q.a[1], top = Math.max(...q.prof.map((v) => v[1])), h = ((P[1] - q.a[1]) / (H || 1e-9)) * top; let R = 0; for (let i = 0; i < q.prof.length; i++) { const A = q.prof[i], B = q.prof[(i + 1) % q.prof.length]; if ((A[1] - h) * (B[1] - h) <= 0 && A[1] !== B[1]) R = Math.max(R, A[0] + ((h - A[1]) / (B[1] - A[1])) * (B[0] - A[0])); } const o = [P[0] - q.a[0], 0, P[2] - q.a[2]], b2 = dot(o, d), c2 = dot(o, o) - R * R, disc = b2 * b2 - c2; if (disc > 0) r = -b2 + Math.sqrt(disc); }
    else if (q.kind === 'seg') { const ax = norm(sub(q.b, q.a)), u = Math.max(0, Math.min(len(sub(q.b, q.a)), dot(sub(P, q.a), ax))), c = add(q.a, scale(ax, u)), R = q.ra + (q.rb - q.ra) * (u / Math.max(1e-9, len(sub(q.b, q.a)))); let o = sub(P, c); o = sub(o, scale(ax, dot(o, ax))); const dd = sub(d, scale(ax, dot(d, ax))), A = dot(dd, dd), B = 2 * dot(dd, o), C = dot(o, o) - R * R, disc = B * B - 4 * A * C; if (A > 1e-9 && disc > 0) r = (-B + Math.sqrt(disc)) / (2 * A); }
    else if (q.kind === 'box') { let t = Infinity; for (let i = 0; i < 3; i++) if (Math.abs(d[i]) > 1e-6) t = Math.min(t, (q.C[i] + Math.sign(d[i]) * q.h[i] - P[i]) / d[i]); if (Number.isFinite(t) && t > 0) r = t; }
    best = Math.max(best, r);
  }
  return best;
}

// ---------------------------------------------------------------- planted feet (two-bone IK, solved per frame)
// the rotation taking unit-ish vector a onto b (shortest arc)
function arc(a, b) { const u = norm(a), v = norm(b), c = cross(u, v), s = len(c), d = dot(u, v); if (s < 1e-9) return d > 0 ? [0, 0, 0, 1] : quatAxisAngle(Math.abs(u[0]) < 0.9 ? norm(cross(u, [1, 0, 0])) : norm(cross(u, [0, 1, 0])), Math.PI); return quatAxisAngle(scale(c, 1 / s), Math.atan2(s, d)); }
// the leg chains of a standing rig: [upper, lower, foot] for each foot whose tip is on the floor
function legChains(ctx) {
  const out = [];
  for (const E of feetOf(ctx)) {
    const L = ctx.bone(E)?.parent, U = L ? ctx.bone(L)?.parent : null;
    if (!L || !U || !ctx.bone(U).parent) continue;
    if (ctx.tail(E)[1] - ctx.floor > ctx.size * 0.12) continue;
    out.push([U, L, E]);
  }
  return out;
}
// beats that keep every foot where it stands while the body above it moves (pose W(t) of the body; bake frames)
function pinFeet(ctx, W, chains) {
  const beats = [], fps = ctx.state.settings?.fps ?? 30, nf = Math.max(2, Math.round(ctx.D * fps));
  for (const [U, L, E] of chains) {
    const H0 = ctx.head(U), K0 = ctx.head(L), A0 = ctx.head(E), L1 = len(sub(K0, H0)), L2 = len(sub(A0, K0));
    const mid = add(H0, scale(norm(sub(A0, H0)), dot(sub(K0, H0), norm(sub(A0, H0))))), pole0 = len(sub(K0, mid)) > 1e-4 ? norm(sub(K0, mid)) : [0, 0, 1];
    const par = ctx.bone(U).parent;
    let prev = null;
    for (let f = 0; f <= nf; f++) {
      const t = (ctx.D * f) / nf, Wt = W(t), pq = Wt.get(par).q, H = Wt.get(U).p;
      const v = sub(A0, H), d0 = len(v), d = Math.max(Math.abs(L1 - L2) + 1e-4, Math.min(L1 + L2 - 1e-4, d0)), dir = scale(v, 1 / Math.max(1e-9, d0));
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      const po = norm(sub(pole0, scale(dir, dot(pole0, dir)))), K = add(H, add(scale(dir, a), scale(po, h))), A = add(H, scale(dir, d));
      const Qu = arc(sub(K0, H0), sub(K, H)), Ql = quatMul(arc(quatRotate(Qu, sub(A0, K0)), sub(A, K)), Qu);
      const locs = [[U, quatMul(quatInv(pq), Qu)], [L, quatMul(quatInv(Qu), Ql)], [E, quatInv(Ql)]];
      for (const [b, q] of locs) beats.push(prev == null ? { bone: b, rotate: eulerOf(q), at: 0 } : { bone: b, rotate: eulerOf(q), at: [prev, t], ease: 'linear' });
      prev = t;
    }
  }
  return beats;
}
const KINDS = {
  drip: {
    summary: 'Drops gather at a point, swell, let go, fall with gravity, splat on the floor with a ripple ring, and the next one forms. Follows the point if its bone moves (a dripping nose on a walking goblin).',
    params: {
      from: { type: 'point', required: true, desc: 'Where the drops form: a joint ref ("tap.tail", "nose@0.9") or [x,y,z].' },
      every: { type: 'number', default: 1.1, min: 0.2, desc: 'Seconds between drops (fitted so the loop is seamless).' },
      size: { type: 'number', desc: 'Drop radius in metres (default: 1.2% of the model height, at least 6 mm).' },
      floor: { type: 'number', desc: 'Height where the drops land (default: the lowest bone, or 0).' },
      ripple: { type: 'bool', default: true, desc: 'A ring spreads where each drop lands.' },
      color: { type: 'color', default: WATER, desc: 'Drop colour (water; try #6b3 for slime, #a33 for blood, #c8a040 for honey).' },
      material: { type: 'string', default: 'gloss', desc: 'Drop surface preset.' },
    },
    // whole drops per loop: speed raises the rate, and the clip stays long enough for one drop's whole fall
    duration: (p, ctx) => p.speed * fitLoop(p.every / p.speed, dripLife(ctx, p.from, p.floor, p.every / p.speed), 2),
    example: { op: 'gesture', kind: 'drip', from: 'tap.tail', every: 0.9 },
    build(ctx, p) {
      const r = (p.size ?? Math.max(0.006, ctx.size * 0.012)) * Math.sqrt(p.amount), floor = p.floor ?? ctx.floor, beats = [];
      dripStream(ctx, beats, p.from, { every: p.every / p.speed, r, floor, color: p.color, material: p.material, ripple: p.ripple });
      return ctx.beats(beats, { wrap: true });
    },
  },

  boil: {
    summary: 'A pot on the boil: bubbles rise and pop at the surface with a squash, a ripple and a spat droplet; the surface jiggles; steam wisps curl up and fade; a lid (if the rig has one) rattles in bursts and puffs steam from under its rim. Finds the pot and lid by name.',
    params: {
      pot: { type: 'string', desc: 'The container bone (default: a bone named pot, cauldron, kettle, pan, bucket, bowl, cup...). Its head is the inside floor, its tail the rim.' },
      at: { type: 'point', desc: 'Centre of the liquid surface (default: 85% of the way up the pot bone).' },
      radius: { type: 'number', desc: 'Liquid surface radius in metres (default: 88% of the pot\'s widest solid).' },
      lid: { type: 'string', desc: 'Lid bone (default: a bone named lid / cover, if any). "none" = no lid.' },
      heat: { type: 'enum', enum: ['simmer', 'boil', 'rolling', 'goop'], default: 'boil', desc: 'How hard it boils: bubbles per second, their size, the jiggle, the lid. goop = thick (mud, porridge, lava): a few big lazy bubbles that stretch up and burp; its default colour is mud.' },
      bubbles: { type: 'bool', desc: 'Show bubbles and the liquid surface (default: true without a lid, false under a lid you cannot see through).' },
      steam: { type: 'bool', default: true, desc: 'Steam wisps rise and fade.' },
      color: { type: 'color', default: '#7cc8ea', desc: 'Liquid colour (try #7bd13a for a witch\'s brew, #c86a2a for soup, #6b3f1f for stew).' },
      steamColor: { type: 'color', default: '#f2f5f8', desc: 'Steam colour (try #b6f07a for a toxic brew).' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'boil' },
    build(ctx, p) {
      const pot = p.pot ? needBone(ctx, 'pot (the container)', p.pot) : p.at ? ctx.refBone(p.at) : ctx.need('pot (the container bone)', ...VESSEL);
      if (!pot && !p.at) throw new Error('gesture boil: name the container with pot, or the liquid surface with at');
      const S = p.at ? ctx.point(p.at) : ctx.point(`${pot}@0.85`);
      const R = p.radius ?? (pot ? vesselRadius(ctx, pot, S[1]) : 0.15);
      const lid = p.lid === 'none' ? null : p.lid ? needBone(ctx, 'lid', p.lid) : ctx.find(...LID);
      // slow: goop's bubbles take their time (thick liquid); tall: how far a bubble domes up before it pops
      const H = { simmer: { rate: 4, size: 0.09, jig: 0.5, lid: 0.5, slow: 1, tall: 1.08 }, boil: { rate: 9, size: 0.13, jig: 1, lid: 1, slow: 1, tall: 1.08 }, rolling: { rate: 15, size: 0.16, jig: 1.6, lid: 1.5, slow: 1, tall: 1.08 },
        goop: { rate: 1.7, size: 0.27, jig: 0.3, lid: 0.35, slow: 2.6, tall: 1.6 } }[p.heat];
      const goop = p.heat === 'goop', color = goop && p.color === '#7cc8ea' ? '#4a3020' : p.color;
      const showB = p.bubbles ?? !lid;
      const beats = [], A = p.amount;
      if (showB) {
        // the liquid surface: a slightly domed disc on a leaf, jiggling (periodic so the loop is clean)
        const surf = leaf(ctx, 'boil_liquid', S, { kind: 'revolve', from: [S[0], S[1] - 0.012, S[2]], to: [S[0], S[1] + 0.004, S[2]], profile: [[0, 0], [R, 0], [R, 0.012], [R * 0.6, 0.0145], [0, 0.016]], segments: 32, color, material: 'gloss', rough: goop ? 0.12 : 0.04 }, pot);
        beats.push(loopWig(ctx, surf, { scale: [0.006 * H.jig, 0.25 * H.jig * A, 0.006 * H.jig] }, 9 * ctx.D));
        beats.push(loopWig(ctx, surf, { rotate: [1.2 * H.jig * A, 0, 0.9 * H.jig * A], phase: 40 }, 3.1 * ctx.D));
        beats.push(loopWig(ctx, surf, { move: [0, 0.0015 * H.jig * A, 0], phase: 90 }, 5.3 * ctx.D));
        // bubbles: rise from under the surface as a dome, swell, wobble, pop (flatten + vanish) with a ripple and a spat droplet
        const rb = Math.max(0.006, R * H.size) * Math.sqrt(A);
        const life = Math.min(0.85 * H.slow, Math.max(0.85, ctx.D * 0.9)); // rise + pop + the spat droplet + timing jitter (goop hurries on a short clip)
        H.slow = life / 0.85;
        const pl = pool(ctx, 1 / (H.rate * p.speed), life, 24);
        const lanes = [];
        for (let l = 0; l < pl.lanes; l++) {
          const b = leaf(ctx, 'boil_bubble', S, { kind: 'sphere', center: S, radius: rb, segments: 14, color: lighten(color, goop ? 0.12 : 0.45), material: 'gloss', rough: 0.02 }, pot);
          const ring = leaf(ctx, 'boil_ring', [S[0], S[1] + 0.003, S[2]], ringSpec([S[0], S[1] + 0.003, S[2]], rb * 1.4, lighten(color, goop ? 0.2 : 0.3)), pot);
          const spit = drop(ctx, 'boil_spit', [S[0], S[1] + 0.004, S[2]], rb * 0.32, { parent: pot, color, segments: 8 });
          lanes.push({ b, ring, spit });
          beats.push({ bone: b, scale: 0, at: 0 }, { bone: ring, scale: 0, at: 0 }, { bone: spit.d, scale: 0, at: 0 });
        }
        pl.starts.forEach((s0, i) => {
          const k = i % pl.n, L = lanes[i % pl.lanes];
          const rr = Math.sqrt((ctx.rand(`br${k}`) + 1) / 2) * R * 0.78, ang = (ctx.rand(`ba${k}`) + 1) * Math.PI;
          const dx = rr * Math.cos(ang), dz = rr * Math.sin(ang), sz = 0.6 + 0.5 * (ctx.rand(`bs${k}`) + 1) / 2;
          const s = s0 + (k ? ctx.rand(`bt${k}`) * pl.period * 0.35 : 0) + 0.001;
          const tUp = s + (0.26 + 0.1 * ctx.rand(`bu${k}`)) * H.slow, tPop = tUp + 0.12 * H.slow;
          beats.push({ bone: L.b, move: [dx, -rb * sz * 1.1, dz], at: s });
          beats.push({ bone: L.b, scale: [sz * 0.7, sz * 0.7, sz * 0.7], at: [s, s + 0.04] });
          beats.push({ bone: L.b, move: [dx, 0, dz], at: [s, tUp], ease: 'out', note: 'rises and breaks the surface' });
          beats.push({ bone: L.b, scale: [sz, sz * 1.08, sz], at: [s + 0.04, tUp], ease: 'out' });
          if (goop) beats.push({ bone: L.b, scale: [sz * 0.86, sz * H.tall, sz * 0.86], at: [tUp, tPop], ease: 'in', note: 'the thick skin stretches up' });
          beats.push({ bone: L.b, wiggle: { scale: [0.08, 0.12, 0.08], hz: goop ? 5 : 11, fade: 0.03 }, at: [tUp - 0.06 * H.slow, tPop] });
          beats.push({ bone: L.b, scale: [sz * 1.9, sz * 0.15, sz * 1.9], at: [tPop, tPop + 0.05], ease: 'out', note: goop ? 'burps' : 'pops' });
          beats.push({ bone: L.b, scale: 0, at: [tPop + 0.05, tPop + 0.08 + (goop ? 0.12 : 0)] });
          beats.push({ bone: L.ring, move: [dx, 0, dz], at: tPop });
          beats.push({ bone: L.ring, scale: [sz * 0.6, 1, sz * 0.6], at: [tPop, tPop + 0.02] });
          const rl = 0.4 * (goop ? 1.6 : 1);
          beats.push({ bone: L.ring, scale: [sz * 2.6, 0.5, sz * 2.6], at: [tPop + 0.02, tPop + rl], ease: 'out' });
          beats.push({ bone: L.ring, scale: 0, at: [tPop + rl * 0.75, tPop + rl + 0.02] }, { bone: L.ring, move: [0, 0, 0], at: tPop + rl + 0.03 });
          // every other pop flings a droplet up that falls back in (goop: a lazy blob). A gentle simmer barely spits:
          // below 0.3 m/s there is no droplet at all (it would be gone before it showed)
          const vy = (0.75 + 0.3 * ctx.rand(`sv${k}`)) * Math.sqrt(A) * Math.sqrt(goop ? 0.45 : H.jig), T = (2 * vy) / G;
          if (k % 2 === 0 && vy >= 0.3) {
            const vx = Math.cos(ang + 2) * 0.12, vz = Math.sin(ang + 2) * 0.12, g0 = Math.min(0.03, T * 0.3);
            beats.push({ bone: L.spit.c, move: [dx, 0, dz], at: tPop });
            beats.push({ bone: L.spit.d, scale: goop ? [1.5, 1.9, 1.5] : [0.8, 1.4, 0.8], at: [tPop, tPop + g0] });
            fly(beats, L.spit, tPop, [vx, vy, vz], T, { stretch: 0.4 });
            beats.push({ bone: L.spit.d, scale: goop ? [1.6, 1.4, 1.6] : [1, 1, 1], at: [tPop + g0, tPop + T * 0.5] });
            beats.push({ bone: L.spit.d, scale: 0, at: [tPop + T - 0.02, tPop + T] });
            reset(beats, L.spit, tPop + T + 0.001);
          }
          beats.push({ bone: L.b, move: [0, 0, 0], at: tPop + 0.1 + (goop ? 0.13 : 0) });
        });
      }
      // the lid rattles in bursts: hops on one side, chatters, drops back with a clank, puffs steam from the gap
      const bursts = [];
      if (lid) {
        const lb = ctx.bone(lid), jt = lb.joint?.type;
        const nb = Math.max(1, Math.round(ctx.D / (1.5 / p.speed)));
        const lift = Math.max(0.003, R * 0.035) * H.lid * A;
        for (let i = 0; i < 3 * nb; i++) {
          const k = i % nb, s = (i * ctx.D) / nb + 0.05 + (k ? 0.12 * ctx.rand(`lt${k}`) : 0), len_ = 0.45 + 0.1 * ctx.rand(`ll${k}`) * H.lid;
          const side = ctx.rand(`ls${k}`) > 0 ? 1 : -1, tiltX = (ctx.rand(`lx${k}`)) * 4 * H.lid * A, tiltZ = side * 4 * H.lid * A;
          bursts.push({ s, e: s + len_, side, k });
          if (jt === 'hinge') {
            beats.push({ bone: lid, value: 6 * H.lid * A, at: [s, s + 0.07], ease: 'out' });
            beats.push({ bone: lid, wiggle: { value: 3 * H.lid * A, hz: 14 }, at: [s, s + len_] });
            beats.push({ bone: lid, value: 0, at: [s + len_ - 0.06, s + len_], ease: 'in' });
          } else {
            beats.push({ bone: lid, move: [0, lift * 0.6, 0], rotate: [tiltX, 0, tiltZ], at: [s, s + 0.06], ease: 'out', note: 'the steam lifts it' });
            beats.push({ bone: lid, wiggle: { rotate: [2.2 * H.lid * A, 0, 2.6 * H.lid * A], move: [0, lift * 0.5, 0], hz: 15, noise: true }, at: [s + 0.04, s + len_ - 0.04] });
            beats.push({ bone: lid, move: [0, lift, 0], rotate: [-tiltX * 0.6, 0, -tiltZ * 0.7], at: [s + 0.06, s + len_ * 0.55] });
            beats.push({ bone: lid, move: [0, 0, 0], rotate: [0, 0, 0], at: [s + len_ - 0.07, s + len_], ease: 'in', note: 'clank' });
            beats.push({ bone: lid, wiggle: { rotate: [0.8 * A, 0, 0.8 * A], hz: 22, decay: 18 }, at: [s + len_, s + len_ + 0.18] });
          }
        }
      }
      // steam: soft translucent wisps that rise (slowing), swell, curl sideways and shrink away
      if (p.steam) {
        const rw = Math.max(0.012, R * 0.13) * Math.sqrt(A);
        const life = 1.7 / Math.sqrt(p.speed);
        const pl = pool(ctx, (goop ? 0.45 : (lid ? 0.16 : 0.12) / Math.sqrt(H.jig)) / p.speed, life, 24); // goop: a lazy wisp now and then
        const wisps = [];
        const rimY = lid ? ctx.head(lid)[1] : S[1];
        for (let l = 0; l < pl.lanes; l++) {
          const w = puff(ctx, 'boil_steam', [S[0], rimY, S[2]], rw, p.steamColor, pot);
          wisps.push(w);
          beats.push({ bone: w, scale: 0, at: 0 });
        }
        const rise = Math.max(0.25, R * 2.6) * (0.7 + 0.3 * H.jig);
        pl.starts.forEach((s0, i) => {
          const k = i % pl.n, w = wisps[i % pl.lanes];
          let ang = (ctx.rand(`wa${k}`) + 1) * Math.PI, rr = lid ? R * 1.12 : Math.sqrt((ctx.rand(`wr${k}`) + 1) / 2) * R * 0.7, big = 1;
          if (lid && bursts.length) { // favour the side the lid lifts, and puff bigger while it rattles
            const bu = bursts.find((b) => s0 >= b.s - 0.05 && s0 <= b.e + 0.1);
            if (bu) { ang = (bu.side > 0 ? 0 : Math.PI) + ctx.rand(`wb${k}`) * 0.7; big = 1.5; }
          }
          const dx = rr * Math.cos(ang), dz = rr * Math.sin(ang), s = s0 + (k ? ctx.rand(`wt${k}`) * pl.period * 0.4 : 0) + 0.001;
          const drift = [Math.cos(ang) * rise * 0.25 + ctx.rand(`wd${k}`) * rise * 0.15, rise * (0.85 + 0.3 * ctx.rand(`wh${k}`)), Math.sin(ang) * rise * 0.25];
          const y0 = lid ? 0.004 : 0;
          beats.push({ bone: w, move: [dx, y0, dz], at: s });
          beats.push({ bone: w, scale: [0.5 * big, 0.4 * big, 0.5 * big], at: [s, s + 0.15], ease: 'out' });
          beats.push({ bone: w, move: add([dx, y0, dz], drift), at: [s, s + life], ease: 'out', note: 'rises, slowing' });
          beats.push({ bone: w, wiggle: { move: [rise * 0.07, 0, rise * 0.07], hz: 1.3, spread: 1.4, grow: 2 }, at: [s, s + life] });
          beats.push({ bone: w, scale: [2.1 * big, 2.9 * big, 2.1 * big], at: [s + 0.15, s + life * 0.6], ease: 'out', note: 'swells and draws out' });
          beats.push({ bone: w, scale: 0, at: [s + life * 0.55, s + life], ease: 'in', note: 'fades' });
        });
      }
      if (!showB && !lid) ctx.note('boil: bubbles off and no lid; only steam');
      if (lid && !showB) ctx.note(`boil: the lid (${lid}) hides the liquid, so no bubbles (bubbles:true to add them anyway)`);
      return ctx.beats(beats, { wrap: true });
    },
  },
  leak: {
    summary: 'A hole squirts a pulsing stream of small drops that arcs out and splats into a puddle below (a holed barrel, a burst pipe, a leaky robot). Squirts straight out from the bone\'s axis unless given dir; follows the hole if its bone moves.',
    params: {
      from: { type: 'point', required: true, desc: 'The hole: a joint ref ("barrel@0.4", {at:"barrel@0.3", offset:[0,0,0.2]}) or [x,y,z].' },
      dir: { type: 'vec3', desc: 'Squirt direction (default: straight out from the bone\'s axis through the hole, tipped up 12 degrees).' },
      force: { type: 'number', min: 0, desc: 'Launch speed in m/s (default: lands about as far out as the hole is high).' },
      every: { type: 'number', default: 0.03, min: 0.01, desc: 'Seconds between drops in the stream.' },
      pulse: { type: 'number', default: 0.2, min: 0, max: 0.8, desc: 'How much the squirt surges and sags (0 = steady).' },
      size: { type: 'number', desc: 'Drop radius in metres (default: 0.75% of the model height, at least 5 mm).' },
      floor: { type: 'number', desc: 'Height where the stream lands, in model space at bind (default: the top of a solid named water / pool below, else the lowest bone or 0, whichever is lower; a clip that lowers root does not move it, so give floor for a model that stands below y=0).' },
      puddle: { type: 'bool', default: true, desc: 'A puddle shimmers where it lands.' },
      hole: { type: 'enum', enum: ['fixed', 'effect', 'none'], desc: "The dark hole it squirts from: 'effect' = on its own effect bone riding the holed bone, so it shows only while the leak plays (and hides at rest with rest:'hidden'); 'fixed' = a part of the holed bone, seen at bind and in every clip; 'none' = no hole. Default 'fixed'; the tools write 'effect' on new leaks." },
      color: { type: 'color', default: WATER, desc: 'Liquid colour (try #c8a040 for oil/beer, #6b3 for slime, #a33 for blood).' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'leak', from: { at: 'barrel@0.35', offset: [0, 0, 0.3] } },
    build(ctx, p) {
      let from = p.from, P0 = ctx.point(from), holeBone = null;
      const floor = p.floor ?? waterLevel(ctx, P0) ?? ctx.floor, h = P0[1] - floor;
      if (h < 0.02) throw new Error(`gesture leak: the hole is only ${h.toFixed(3)} m above the floor (y=${floor}); give floor or a higher point`);
      const r = p.size ?? Math.max(0.005, ctx.size * 0.0075), landY = floor + r * 0.3;
      // a hole on a bone's axis ("barrel@0.3") is inside the barrel: move it out to the barrel's skin, on the side it squirts
      const hb = ctx.refBone(from);
      if (hb) {
        const out = p.dir ? norm([p.dir[0], 0, p.dir[2]].some((x) => Math.abs(x) > 1e-6) ? [p.dir[0], 0, p.dir[2]] : [0, 0, 1]) : outward(ctx, from);
        const prims = bodyPrims(ctx), skin = surfaceOut(ctx, hb, P0, out, prims);
        if (skin > r * 0.5) {
          from = { at: `${hb}.head`, offset: rv(sub(add(P0, scale(out, skin + r * 0.4)), ctx.head(hb))) };
          ctx.note(`leak: the hole was inside '${hb}'; moved it out ${skin.toFixed(3)} m to its surface`);
          P0 = ctx.point(from);
        }
        if (p.hole !== 'none') { // a dark hole to squirt from
          const hc = rv(add(P0, scale(out, -r * 0.6)));
          // (hole 'effect': a leaf effect bone on the holed bone, so rest:'hidden' hides it with the drops)
          const on = p.hole === 'effect' ? (holeBone = ctx.fxBone('leak_hole', { parent: hb, at: hc, dir: [0, 1, 0], length: r * 2 })) : hb;
          ctx.part(on, { name: 'leak_hole', kind: 'sphere', center: hc, radius: r * 1.5, segments: 10, color: '#1a1410', material: 'matte' });
        }
      }
      const d0 = p.dir ? norm(p.dir) : norm(add(outward(ctx, from), [0, Math.tan(12 * DEG), 0]));
      const v0 = (p.force ?? 1.0 * Math.sqrt((G * h) / 2)) * Math.sqrt(p.amount);
      const kP = Math.max(1, Math.round(ctx.D / 0.55)), surge = (t) => 1 + p.pulse * Math.sin((2 * Math.PI * kP * t) / ctx.D) + p.pulse * 0.35 * Math.sin((4 * Math.PI * kP * t) / ctx.D + 1);
      const life = flightTime(v0 * (1 + p.pulse * 1.4) * Math.max(d0[1], 0), h, r * 0.3) + 0.16;
      const pl = pool(ctx, p.every / p.speed, life, 40);
      const beats = [], lanes = [];
      for (let l = 0; l < pl.lanes; l++) { const q = drop(ctx, 'leak_drop', P0, r, { color: p.color, segments: 8 }); lanes.push(q); beats.push({ bone: q.d, scale: 0, at: 0 }); }
      const lands = [];
      pl.starts.forEach((s0, i) => {
        const k = i % pl.n, q = lanes[i % pl.lanes], t = s0 + 0.001;
        const em = emitterAt(ctx, from, t), dw = quatRotate(em.q, d0);
        const dj = norm(add(dw, [ctx.rand(`jx${k}`) * 0.025, ctx.rand(`jy${k}`) * 0.025, ctx.rand(`jz${k}`) * 0.025]));
        const v = scale(dj, v0 * surge(t) * (1 + 0.03 * ctx.rand(`jv${k}`)));
        const T = flightTime(v[1], em.P[1], landY);
        if (i < pl.n) lands.push(add(em.P, [v[0] * T, 0, v[2] * T]));
        launch(beats, q, P0, { t, P: em.P, v, landY, T, sz: 0.8 + 0.4 * (ctx.rand(`js${k}`) + 1) / 2 }, { stretch: 1.2, streak: { every: pl.period, r } });
      });
      if (p.puddle) {
        const c = scale(lands.reduce((a, b) => add(a, b), [0, 0, 0]), 1 / lands.length), spread = Math.max(...lands.map((q) => len(sub([q[0], 0, q[2]], [c[0], 0, c[2]]))));
        const C = [c[0], floor + 0.0005, c[2]], pr = spread + Math.max(0.03, h * 0.12);
        const pud = leaf(ctx, 'leak_puddle', C, puddleSpec(C, pr, p.color));
        beats.push(loopWig(ctx, pud, { scale: [0.04, 0, 0.05] }, 2 * kP));
      }
      const rep = ctx.beats(beats, { wrap: true });
      // (the hole's effect bone is held at full size through the leak's clip: a clip that keys it plays it, so it shows there)
      const hc = holeBone && ctx.clip(ctx.clipName);
      if (hc) (hc.scales ||= {})[holeBone] = [[0, [1, 1, 1]], [r4(hc.duration ?? ctx.D), [1, 1, 1]]];
      return rep;
    },
  },

  fountain: {
    summary: 'A continuous fountain of drops: a jet that shoots up and rains back down, one arc (a statue spouting, a whale\'s blow sideways), or a ring of arcs (a garden fountain), with ripples where they land.',
    params: {
      from: { type: 'point', desc: 'The nozzle (default: the tail of a bone named spout, nozzle, fountain or jet).' },
      mode: { type: 'enum', enum: ['jet', 'arc', 'ring'], default: 'jet', desc: 'jet = straight up and falling round; arc = one arc toward dir; ring = jets arcing out all round.' },
      height: { type: 'number', min: 0.02, desc: 'How high the water rises above the nozzle in metres (default: 40% of the model height).' },
      dir: { type: 'vec3', default: [0, 0, 1], desc: 'arc: which way it arcs (horizontal direction).' },
      jets: { type: 'number', default: 6, min: 2, max: 16, desc: 'ring: how many jets.' },
      every: { type: 'number', default: 0.025, min: 0.01, desc: 'Seconds between drops.' },
      size: { type: 'number', desc: 'Drop radius in metres (default: 1.1% of the model height, at least 8 mm).' },
      floor: { type: 'number', desc: 'Height where the water lands, e.g. the basin\'s water level (default: the lowest bone, or 0).' },
      ripples: { type: 'bool', default: true, desc: 'Rings spread where the drops land.' },
      color: { type: 'color', default: WATER, desc: 'Water colour.' },
    },
    duration: (p, ctx) => { try { return p.speed * Math.max(2.4 / p.speed, fountainSetup(ctx, p).life * 1.05); } catch { return 2.4; } },
    example: { op: 'gesture', kind: 'fountain', from: 'spout.tail', mode: 'ring' },
    build(ctx, p) {
      const { from, P0, floor, H, vy0, r, landY, life, watered } = fountainSetup(ctx, p);
      if (watered && p.floor == null) ctx.note(`fountain: lands on the water surface at y=${floor.toFixed(3)} (give floor to change)`);
      const hd = [p.dir[0], 0, p.dir[2]].some((x) => x) ? norm([p.dir[0], 0, p.dir[2]]) : [0, 0, 1];
      const beats = [], lanes = [], nb = ctx.refBone(from);
      // a nozzle riding a clip (a whale's blowhole on a walk): a standing arc fixed to it would swing like a stick, so
      // the water is drawn by the drops alone, streaking into a stream
      let moving = false;
      if (nb && ctx.baseClip) { const a = emitterAt(ctx, from, 0); for (let i = 1; i <= 12 && !moving; i++) { const b = emitterAt(ctx, from, (ctx.D * i) / 12); moving = len(sub(a.P, b.P)) > 0.01 || Math.abs(dot(a.q, b.q)) < Math.cos(1 * DEG); } }
      if (moving) ctx.note('fountain: the nozzle moves in the clip, so the water is all flying drops (no standing arc)');
      // the standing body of the water: a column (jet) or one arc per jet, shimmering; drops fly along / off it
      const elev = (p.mode === 'arc' ? 48 : 62) * DEG, jets = p.mode === 'ring' ? Math.round(p.jets) : 1;
      const dirOf = (jj) => (p.mode === 'ring' ? [Math.cos((2 * Math.PI * jj) / jets), 0, Math.sin((2 * Math.PI * jj) / jets)] : hd);
      const tubes = [];
      const SPREAD = 0.15; // jet: the umbrella's outward speed, as a fraction of the launch speed
      if (!moving) {
        if (p.mode === 'jet') {
          // the column: a glossy rod that swells a little as it slows and ends in a rounded head that breaks up into
          // blobs, mushrooming out as the water turns over at the top (not a cone with a flat cut-off top)
          const tp = vy0 / G, hAt = (u) => H * (1 - (1 - u) * (1 - u)), r0 = r * 1.2, hc = hAt(0.6), n = 6;
          const col = ctx.fxBone('fountain_column', { parent: nb, at: P0, dir: [0, 1, 0], length: Math.max(0.01, r0 * 3) });
          let prev = P0, prevR = r0;
          for (let i = 1; i <= n; i++) {
            const y = (hc * i) / n, rr = r0 * (1 + 0.32 * (i / n) ** 1.5), q = [P0[0], P0[1] + y, P0[2]];
            ctx.part(col, { name: 'fountain_column_seg', kind: 'cone', from: rv(prev), to: rv(q), radius: r4(prevR), tipRadius: r4(rr), segments: 12, color: p.color, material: 'gloss', rough: 0.04 });
            prev = q; prevR = rr;
          }
          ctx.part(col, { name: 'fountain_column_cap', kind: 'sphere', center: rv(prev), radius: r4(prevR * 1.05), segments: 12, color: p.color, material: 'gloss', rough: 0.04 });
          tubes.push({ bone: col });
          // the head breaking up: blobs from the top of the rod to the peak, spreading out as they rise, lighter
          const crest = ctx.fxBone('fountain_crest', { parent: nb, at: [P0[0], P0[1] + hc, P0[2]], dir: [0, 1, 0], length: Math.max(0.01, r0 * 3) });
          const nBlob = 11, Rc = SPREAD * vy0 * tp * 0.32; // how far the head spreads before it falls
          for (let i = 0; i < nBlob; i++) {
            const u = 0.62 + 0.38 * ((i + 0.5) / nBlob) + 0.03 * ctx.rand(`cu${i}`), y = hAt(Math.min(1, u)), a = 2.4 * i + 0.5 * ctx.rand(`ca${i}`);
            const rad = Rc * Math.max(0, (u - 0.58) / 0.42) * (0.7 + 0.4 * (ctx.rand(`cr${i}`) + 1) / 2), c = [P0[0] + Math.cos(a) * rad, P0[1] + y, P0[2] + Math.sin(a) * rad];
            ctx.part(crest, { name: 'fountain_crest_blob', kind: 'sphere', center: rv(c), radius: r4(r0 * (0.75 + 0.5 * (ctx.rand(`cs${i}`) + 1) / 2) * (1.15 - 0.4 * (u - 0.62))), segments: 10, color: lighten(p.color, 0.25 + 0.25 * (u - 0.62)), material: 'gloss', rough: 0.04 });
          }
          tubes.push({ bone: crest, wig: 0.08 });
          // the umbrella: see-through falling sheets of water from the head outward and down to the water, thinning
          // as they speed up (reads as water falling all round, not a dozen loose drops)
          const nf = 9;
          for (let jj = 0; jj < nf; jj++) {
            // each leaves the edge of the head, still rising a little, and curls over and down
            const a = (2 * Math.PI * (jj + 0.3 * ctx.rand(`fa${jj}`))) / nf, vh = SPREAD * vy0 * (0.85 + 0.3 * (ctx.rand(`fv${jj}`) + 1) / 2), ts = 0.85 * tp;
            const Ps = [P0[0] + Math.cos(a) * Rc * 0.8, P0[1] + hAt(0.85), P0[2] + Math.sin(a) * Rc * 0.8];
            tubes.push(arcTube(ctx, 'fountain_fall', Ps, [Math.cos(a) * vh, vy0 - G * ts, Math.sin(a) * vh], { landY: floor + 0.002, r0: r * 0.75, color: lighten(p.color, 0.3), opacity: 0.5, parent: nb, segs: 8 }));
          }
          // foam where the umbrella comes down on the water: a broken white ring that churns
          const tl = flightTime(vy0 * 0.15, hAt(0.85) + P0[1], floor), Rl = Rc * 0.8 + SPREAD * vy0 * tl, FP = [P0[0], floor + 0.003, P0[2]];
          const foam = ctx.fxBone('fountain_foam', { parent: nb, at: FP, dir: [0, 1, 0], length: 0.02 });
          for (let i = 0; i < 14; i++) {
            const a = (2 * Math.PI * (i + 0.4 * ctx.rand(`fo${i}`))) / 14, rr = Rl * (0.95 + 0.12 * ctx.rand(`fr${i}`)), s = r * (1.6 + 0.8 * (ctx.rand(`fs${i}`) + 1) / 2);
            ctx.part(foam, { name: 'fountain_foam_blob', kind: 'sphere', center: rv([FP[0] + Math.cos(a) * rr, FP[1], FP[2] + Math.sin(a) * rr]), radius: r4(s), segments: 8, color: lighten(p.color, 0.75), material: 'matte', opacity: 0.75 });
          }
          beats.push({ bone: foam, scale: [1, 0.35, 1], at: 0 });
          tubes.push({ bone: foam, wig: 0.1, flat: true });
        } else for (let jj = 0; jj < jets; jj++) tubes.push(arcTube(ctx, 'fountain_arc', P0, add(scale(dirOf(jj), vy0 / Math.tan(elev)), [0, vy0, 0]), { landY: floor + 0.002, r0: r * 1.25, color: p.color, parent: nb }));
      }
      tubes.forEach((tb, jj) => beats.push(loopWig(ctx, tb.bone, { scale: tb.wig ? [tb.wig, tb.flat ? 0 : tb.wig * 0.8, tb.wig] : [0.025, 0.02, 0.025], phase: jj * 47 }, Math.round(ctx.D * (tb.wig ? 5.3 : 2.7)) + jj)));
      const pl = pool(ctx, (p.every * (p.mode === 'jet' ? 1 : moving ? 1 : 1.6)) / p.speed, life, p.mode === 'jet' ? 60 : 40);
      const RB = [P0[0], floor + 0.002, P0[2]];
      for (let l = 0; l < pl.lanes; l++) {
        const q = drop(ctx, 'fountain_drop', P0, r, { color: p.mode === 'jet' || moving ? p.color : lighten(p.color, 0.45), segments: 8 });
        lanes.push(q);
        beats.push({ bone: q.d, scale: 0, at: 0 });
      }
      // ripples: every other drop, on their own lanes, each gone (0.57 s) before its ring comes round again, and a
      // count of lanes that divides the ripples per loop (so all three wrapped loops match)
      // (a ripple must also be gone within a loop of its drop's launch, or the wrapped loops differ: on a short
      // clip with a long flight the ripple is quicker)
      const nr = Math.ceil(pl.n / 2), rDur = Math.min(0.55, (ctx.D - life + 0.16 - 0.04) / 1.04);
      let RL = 1;
      while (RL < nr && (nr % RL || (2 * RL - 1) * pl.period < rDur * 1.04 + 0.1)) RL++;
      const rings = [];
      if (p.ripples) for (let l = 0; l < RL; l++) { const ring = leaf(ctx, 'fountain_ring', RB, ringSpec(RB, r * 3.4, lighten(p.color, 0.5), 'gloss', 0.55)); rings.push(ring); beats.push({ bone: ring, scale: 0, at: 0 }); }
      pl.starts.forEach((s0, i) => {
        const k = i % pl.n, q = lanes[i % pl.lanes], t = s0 + 0.001;
        const em = emitterAt(ctx, from, t), j = (a) => ctx.rand(`${a}${k}`);
        let v;
        if (p.mode === 'jet') {
          // an umbrella: every drop leaves the column at its top, out to a ring well clear of the nozzle
          const a = (j('a') + 1) * Math.PI, spread = 0.09 + 0.1 * (j('s') + 1) / 2, vy = vy0 * (1 + 0.04 * j('v'));
          v = [Math.cos(a) * vy * spread, vy, Math.sin(a) * vy * spread];
        } else {
          const vy = vy0 * (1 + 0.035 * j('v'));
          const d0 = dirOf(k % jets), dirH = norm(add(d0, scale(norm(cross([0, 1, 0], d0)), j('a') * 0.03)));
          v = add(scale(dirH, (vy / Math.tan(elev)) * (1 + 0.03 * j('h'))), [0, vy, 0]);
        }
        const T = flightTime(v[1], em.P[1], landY);
        const jet = p.mode === 'jet' && !moving; // the umbrella's drops are bigger and draw out as they fall (they read at gallery size)
        launch(beats, q, P0, { t, P: em.P, v, landY, T, sz: (jet ? 1.0 : 0.7) + (jet ? 0.7 : 0.5) * (j('z') + 1) / 2 }, { stretch: 1.6, ...(moving ? { streak: { every: pl.period, r } } : {}) });
        if (rings.length && k % 2 === 0 && rDur > 0.15) { const jr = Math.floor(i / pl.n) * nr + (k >> 1); ripple(beats, rings[jr % RL], RB, [em.P[0] + v[0] * T, floor + 0.002, em.P[2] + v[2] * T], t + T, 0.8 + 0.4 * (j('q') + 1) / 2, rDur); }
      });
      return ctx.beats(beats, { wrap: true });
    },
  },

  pour: {
    summary: 'Pouring from a spout: the vessel lifts a touch, tips, a stream of drops leaves the spout in a ballistic arc (thin at first, steady, thinning to last drips as it tips back), and a puddle spreads where it lands. Finds the spout and the vessel by name.',
    params: {
      from: { type: 'point', desc: 'The spout lip (default: the tail of a bone named spout / nozzle / lip).' },
      tilt: { type: 'string', desc: 'The bone that tips (default: the jug / kettle / bottle / can... the spout hangs off, else the spout\'s parent).' },
      angle: { type: 'number', default: 60, min: 5, max: 150, desc: 'How far it tips, degrees.' },
      flow: { type: 'number', default: 0.8, min: 0.05, desc: 'Speed the liquid leaves the spout, m/s.' },
      every: { type: 'number', default: 0.025, min: 0.01, desc: 'Seconds between drops in the stream.' },
      size: { type: 'number', desc: 'Drop radius in metres (default: 0.6% of the model height, at least 4 mm).' },
      floor: { type: 'number', desc: 'Height where it lands, e.g. a cup\'s rim (default: the lowest bone, or 0).' },
      puddle: { type: 'bool', default: true, desc: 'A puddle spreads where it lands.' },
      color: { type: 'color', default: WATER, desc: 'Liquid colour (try #6b3f1f for tea, #f4f0e0 for milk, #c8a040 for beer).' },
      fit: { type: 'bool', desc: "With start / stop: lift, tip, pour and tip back all inside start..stop (or start..the clip's end), the tip beginning at start, however short (from about 0.9 s), e.g. a pour inside a keyed 'heave' clip at 1.7 s. Without it, start places the first drop and stop only cuts the stream. New pours given start or stop get it; a window too short for the full pour (under 2.5 s in a base clip) is fitted anyway." },
    },
    duration: 3.4,
    loop: false,
    example: { op: 'gesture', kind: 'pour' },
    build(ctx, p) {
      let from = p.from, sb = from != null ? ctx.refBone(from) : null;
      if (from == null) { sb = ctx.need('from (the spout point)', 'spout', '*spout*', 'nozzle', '*nozzle*', 'lip', '*lip*'); from = `${sb}.tail`; }
      const VES = ['jug', '*jug*', 'pitcher', '*pitcher*', 'teapot', '*teapot*', 'kettle', '*kettle*', 'bottle', '*bottle*', 'can', '*can', 'watering*', 'flask', '*flask*', ...VESSEL];
      // fitted: the whole pour inside start..stop (fit, or a window too short for the kind's own pacing, which used to be refused)
      const timed = p.start != null || p.stop != null, full = ctx.startAt != null ? ctx.full : ctx.D;
      const wa = p.start ?? 0, wb = Math.min(p.stop ?? full, full), W = timed ? wb - wa : ctx.D;
      const fitted = (p.fit && timed) || (ctx.baseClip && ctx.D < 2.5);
      if (fitted && W < 0.9) throw new Error(`gesture pour: ${timed ? `the window ${wa}-${+wb.toFixed(2)} s is` : `'${ctx.baseClip}' is`} only ${W.toFixed(2)} s, too short to tip, pour and tip back (at least 0.9 s; about 3.4 s looks unhurried). Widen start..stop, or play it over whole loops of the clip: {op:'gesture', kind:'pour', base:'${ctx.baseClip || '<clip>'}', name:'${ctx.baseClip || 'clip'}_pour'}`);
      if (fitted && timed) {
        ctx.fitted = true; // (index.js: no window trim; everything already happens inside it)
        if (ctx.startAt != null) ctx.shift = ctx.startAt; // the kind's zero (the lift before the tip) at start
        ctx.note(`pour: lifts, tips, pours and tips back inside ${r4(wa)}-${r4(wb)} s${W < 2.5 ? ` (quicker than its own 3.4 s)` : ''}`);
      } else if (fitted) ctx.note(`pour: fitted into the ${ctx.D.toFixed(2)} s of '${ctx.baseClip}' (quicker than its own 3.4 s; base:'${ctx.baseClip}' with a new name plays it over whole loops instead)`);
      let tb = p.tilt ? needBone(ctx, 'tilt (the bone that tips)', p.tilt) : null;
      if (!tb && sb) { const ves = new Set(VES.flatMap((c) => (c.includes('*') ? ctx.findAll(c) : ctx.has(c) ? [c] : []))); for (let b = ctx.bone(ctx.bone(sb).parent); b; b = b.parent ? ctx.bone(b.parent) : null) if (ves.has(b.name)) { tb = b.name; break; } }
      if (!tb && sb) tb = ctx.bone(sb).parent || sb;
      if (!tb) throw new Error('gesture pour: needs tilt (the bone that tips: the jug, kettle, bottle...) when from is a plain point');
      const tBone = ctx.bone(tb), jt = tBone.joint?.type;
      if (jt === 'slide' || jt === 'fixed') throw new Error(`gesture pour: '${tb}' has a ${jt} joint and cannot tip; give tilt (a free or hinge bone)`);
      const piv = ctx.head(tb), Ps = ctx.point(from), floor = p.floor ?? ctx.floor;
      let hdir = sub(Ps, piv); hdir = [hdir[0], 0, hdir[2]]; hdir = len(hdir) > 1e-4 ? norm(hdir) : [0, 0, 1];
      const axis = norm(cross([0, 1, 0], hdir));
      const sdir = sb && ctx.length(sb) > 1e-4 ? ctx.dir(sb) : norm(add(hdir, [0, 0.3, 0]));
      const A = p.angle * Math.min(1.6, p.amount);
      // a looping pour finishes early so the puddle can soak away before the loop comes round
      const u = (fitted && timed ? W : ctx.D) / (ctx.loop && (!(fitted && timed) || wb >= full - 1e-6) ? 4.3 : 3.4), T0 = 0.3 * u, T1 = 1.0 * u, T2 = 2.3 * u, T3 = 2.9 * u;
      // a jug held in a hand: the wrist turns a third of the tip, the jug the rest (the hand is not frozen)
      const wrist = jt !== 'hinge' && tBone.parent && /hand|wrist|paw/i.test(tBone.parent) && ctx.bone(tBone.parent).parent ? tBone.parent : null, wS = wrist ? 0.3 : 0;
      // the tip angle over time (same eases as the beats below), to know where the spout is for every drop
      const sm = (x) => x * x * (3 - 2 * x), cl = (x) => Math.max(0, Math.min(1, x));
      const ang = (t) => (t < T0 ? -5 * sm(cl(t / T0)) : t < T1 ? -5 + (A + 5) * sm(cl((t - T0) / (T1 - T0))) : t < T2 ? A : A * (1 - sm(cl((t - T2) / (T3 - T2)))));
      const rotE = (a) => eulerOf(quatAxisAngle(axis, a * DEG));
      const beats = [];
      if (jt === 'hinge') {
        beats.push({ bone: tb, value: -5, at: [0, T0] }, { bone: tb, value: A, at: [T0, T1] }, { bone: tb, value: 0, at: [T2, T3] });
        ctx.note(`pour: '${tb}' is a hinge; tipped by its value (if it tips the wrong way, set the hinge axis the other way)`);
      } else {
        beats.push({ bone: tb, rotate: rotE(-5 * (1 - wS)), at: [0, T0], note: 'lifts a touch first' });
        beats.push({ bone: tb, rotate: rotE(A * (1 - wS)), at: [T0, T1], note: 'tips' });
        beats.push({ bone: tb, rotate: [0, 0, 0], at: [T2, T3], note: 'tips back' });
        if (wrist) beats.push({ bone: wrist, rotate: rotE(-5 * wS), at: [0, T0] }, { bone: wrist, rotate: rotE(A * wS), at: [T0 + 0.04 * u, T1], note: 'the wrist turns with it' }, { bone: wrist, rotate: [0, 0, 0], at: [T2, T3 - 0.05 * u] });
        beats.push({ bone: tb, wiggle: { rotate: rv(scale(axis, 2)), hz: 4, decay: 7 }, at: [T3, Math.min(ctx.D, T3 + 0.45 * u)], note: 'settles' });
      }
      // the wrist's beat starts a touch late and ends early; the jug's spout path follows both turns
      const wAng = (t) => (wrist ? wS * (t < T0 ? -5 * sm(cl(t / T0)) : t < T1 ? -5 + (A + 5) * sm(cl((t - T0 - 0.04 * u) / (T1 - T0 - 0.04 * u))) : t < T2 ? A : A * (1 - sm(cl((t - T2) / (T3 - 0.05 * u - T2))))) : 0);
      const W0 = wrist ? ctx.head(wrist) : piv;
      const where = (t) => {
        const qw = quatAxisAngle(axis, wAng(t) * DEG), q = quatAxisAngle(axis, (wAng(t) + (1 - wS) * ang(t)) * DEG), pv = add(W0, quatRotate(qw, sub(piv, W0)));
        return { P: add(pv, quatRotate(q, sub(Ps, piv))), d: quatRotate(q, sdir) };
      };
      const r = p.size ?? Math.max(0.004, ctx.size * 0.006), landY = floor + r * 0.3;
      let tOn = T1; for (let t = T0; t < T1; t += 0.005) if (ang(t) >= A * 0.72) { tOn = t; break; }
      let tOff = T3; for (let t = T2; t < T3; t += 0.005) if (ang(t) <= A * 0.72) { tOff = t; break; }
      tOff += 0.1 * u;
      const ems = [], tail = 0.3 * u;
      for (let t = tOn, i = 0; t < tOff; i++) {
        const w = where(Math.min(t, T3)), ramp = Math.min(1, 0.35 + (t - tOn) / (0.25 * u)) * (t > tOff - tail ? Math.max(0.3, (tOff - t) / tail) : 1);
        const v = scale(norm(add(w.d, [ctx.rand(`px${i}`) * 0.03, ctx.rand(`py${i}`) * 0.03, ctx.rand(`pz${i}`) * 0.03])), p.flow * ramp);
        const T = flightTime(v[1], w.P[1], landY);
        if (T > 0) ems.push({ t, P: w.P, v, landY, T, sz: (0.75 + 0.45 * (ctx.rand(`ps${i}`) + 1) / 2) * (ramp < 0.6 ? 0.85 : 1) });
        t += (p.every / p.speed) * (t > tOff - tail ? 1 + 4 * ((t - (tOff - tail)) / tail) : 1); // the last drops come further apart
      }
      if (!ems.length) throw new Error(`gesture pour: the spout never points down enough to pour; give a bigger angle (now ${A})`);
      const life = Math.max(...ems.map((e) => e.T)) + 0.16, nl = Math.max(1, Math.ceil(life / (p.every / p.speed)) + 1);
      const lanes = [];
      for (let l = 0; l < nl; l++) { const q = drop(ctx, 'pour_drop', Ps, r, { color: p.color, segments: 8 }); lanes.push(q); beats.push({ bone: q.d, scale: 0, at: 0 }); }
      const busy = lanes.map(() => -1);
      let skipped = 0, firstLand = Infinity, lastLand = 0;
      const lands = [];
      for (const e of ems) {
        const li = busy.findIndex((b) => b <= e.t);
        if (li < 0 || e.t + e.T + 0.15 > ctx.D) { skipped++; continue; }
        busy[li] = launch(beats, lanes[li], Ps, e, { stretch: 0.6, streak: { every: p.every / p.speed, r } });
        lands.push(add(e.P, [e.v[0] * e.T, 0, e.v[2] * e.T])); firstLand = Math.min(firstLand, e.t + e.T); lastLand = Math.max(lastLand, e.t + e.T);
      }
      if (skipped > 2) ctx.note(`pour: ${skipped} late drops left out so every drop lands inside the clip`);
      if (p.puddle && lands.length) {
        const c = scale(lands.reduce((a, b) => add(a, b), [0, 0, 0]), 1 / lands.length), C = [c[0], floor + 0.0005, c[2]];
        const spread = Math.max(...lands.map((q) => len(sub([q[0], 0, q[2]], [c[0], 0, c[2]])))), pr = spread + Math.max(0.05, ctx.size * 0.09);
        const pud = leaf(ctx, 'pour_puddle', C, puddleSpec(C, pr, p.color));
        beats.push({ bone: pud, scale: 0, at: 0 }, { bone: pud, scale: [0.2, 1, 0.2], at: [firstLand, firstLand + 0.05] });
        beats.push({ bone: pud, scale: [1, 1, 1], at: [firstLand + 0.05, lastLand + 0.2], ease: 'out', note: 'the puddle spreads' });
        beats.push({ bone: pud, wiggle: { scale: [0.03, 0, 0.03], hz: 3 }, at: [firstLand, Math.min(ctx.D, lastLand + 0.4)] });
        if (ctx.loop) { // soaks away before the loop comes round (else it would pop out of sight at the seam)
          const a0 = Math.min(ctx.D - 0.1, lastLand + 0.25);
          beats.push({ bone: pud, scale: [0.6, 1, 0.6], at: [a0, a0 + (ctx.D - 0.02 - a0) * 0.7], ease: 'in', note: 'soaks away' }, { bone: pud, scale: 0, at: [a0 + (ctx.D - 0.02 - a0) * 0.7, ctx.D - 0.02] });
        }
      }
      return ctx.beats(beats);
    },
  },
  splash: {
    summary: 'A splash: a crown of droplets bursts out in arcs, a jet pops up in the middle and drops a bead, rings spread. At a point once per loop, or with into:"walk" (no at) a splash under every footfall, in puddles.',
    params: {
      at: { type: 'point', desc: 'Where the splash happens (on the surface). Default with into: under each foot as it lands.' },
      when: { type: 'number', desc: 'Time of the impact in seconds (default: 10% into the clip).' },
      drops: { type: 'number', default: 14, min: 3, max: 40, desc: 'Droplets in the crown.' },
      height: { type: 'number', desc: 'How high the crown flies, metres (default: 9% of the model height; footfalls half).' },
      size: { type: 'number', desc: 'Droplet radius in metres (default: 0.6% of the model height, at least 4 mm).' },
      puddle: { type: 'bool', default: true, desc: 'A puddle lies where it splashes.' },
      feet: { type: 'strings', desc: 'With into: which feet splash (default: foot.L, foot.R, and the front paws of an animal).' },
      color: { type: 'color', default: WATER, desc: 'Liquid colour (try #6b4a2a for mud).' },
    },
    duration: 1.6,
    example: { op: 'gesture', kind: 'splash', at: [0, 0, 0.5] },
    build(ctx, p) {
      const events = [];
      if (p.at != null) events.push({ t: p.when ?? ctx.D * 0.1, P: ctx.point(p.at), s: 1, v: [0, 0, 0] });
      else if (ctx.baseClip) {
        const feet = p.feet ? p.feet.map((f) => ctx.find(f) || needBone(ctx, 'feet', f)) : feetOf(ctx);
        if (!feet.length) throw new Error(`gesture splash: with into and no at, it splashes under the feet, but found no foot bones (looked for foot.L, foot.R, hand.L/R near the floor); give at or feet`);
        // one splash per footfall, the moment the foot comes down, centred under the shoe; on a walk in place the
        // ground slides back under the stance foot, and the splash rides it (it stays round the shoe, then trails away)
        for (const f of feet) for (const c of stances(ctx, ctx.baseClip, f)) events.push({ t: ((c.t % ctx.D) + ctx.D) % ctx.D, P: [c.P[0], ctx.floor + 0.002, c.P[2]], s: 0.75, foot: f, rc: c.len * 0.45, v: c.v });
        if (!events.length) throw new Error(`gesture splash: the feet never plant in '${ctx.baseClip}'; give at`);
        const vs = Math.max(...events.map((e) => len(e.v)));
        ctx.note(`splash: ${events.length} footfalls at ${events.map((e) => e.t.toFixed(2)).join(', ')} s${vs > 0 ? `; the walk is in place, so each splash rides the ground sliding back at ${vs.toFixed(2)} m/s` : ''}`);
      } else throw new Error('gesture splash: needs at (where it splashes), or into:"walk" to splash under the feet');
      const H0 = p.height ?? Math.max(0.03, ctx.size * 0.09);
      const dark = lum(p.color) < 0.45; // mud, coffee: rings and crown only a little lighter (not hard tan discs)
      const beats = [];
      events.forEach((e, ei) => {
        const H = H0 * e.s * p.amount, N = Math.max(3, Math.round(p.drops * (e.s < 1 ? 0.7 : 1)));
        const rr = (p.size ?? Math.max(0.0055, H * 0.05)) * (p.size != null ? Math.sqrt(e.s) : 1);
        const tag = `splash${events.length > 1 ? ei + 1 : ''}`, S = e.P;
        // on a walk in place everything rides a ground bone that slides back with the stance foot
        const gb = len(e.v) > 0 ? ctx.fxBone(`${tag}_ground`, { parent: null, at: S, dir: [0, 1, 0], length: 0.02 }) : null;
        const crown = [];
        for (let j = 0; j < N; j++) { const q = drop(ctx, `${tag}_drop`, S, rr, { color: p.color, segments: 12, parent: gb }); crown.push(q); beats.push({ bone: q.d, scale: 0, at: 0 }); }
        // the crown: a thin flaring wall thrown up round the impact whose rim breaks into points, each with a bead on
        // its tip (the droplets pinch off those points), scaled about its foot on the surface
        const rc = Math.max(H * 0.16, e.rc ?? 0), hC = H * (e.s < 1 ? 0.42 : 0.3), th = Math.max(0.0015, rr * 0.3); // under a foot the crown rings the shoe
        const ang = crown.map((_, j) => (2 * Math.PI * j) / N + ctx.rand(`sa${ei}_${j}`) * 0.3);
        const cc = lighten(p.color, dark ? 0.08 : 0.18);
        const sheet = leaf(ctx, `${tag}_crown`, S, { kind: 'revolve', from: S, to: add(S, [0, hC, 0]), segments: 28, color: cc, material: 'gloss', rough: 0.06, opacity: 0.88,
          profile: [[rc * 0.8, 0], [rc * 0.8 + th, 0], [rc * 1.55 + th, hC * 0.6], [rc * 2.2 + th * 0.5, hC], [rc * 2.15, hC], [rc * 1.45, hC * 0.6]] }, gb);
        const rim = rc * 2.18, tips = [];
        const pts = leaf(ctx, `${tag}_crown_points`, S, { kind: 'sphere', center: add(S, [0, hC * 0.5, 0]), radius: 0.0005, segments: 4, color: cc, material: 'gloss' }, gb);
        ang.forEach((a, j) => {
          const d = [Math.cos(a), 0, Math.sin(a)], k = 0.8 + 0.5 * (ctx.rand(`sk${ei}_${j}`) + 1) / 2;
          const base = add(S, add(scale(d, rim), [0, hC * 0.96, 0])), tip = add(S, add(scale(d, rim + hC * 0.32 * k), [0, hC * (0.9 + 0.55 * k), 0]));
          ctx.part(pts, { name: `${tag}_crown_point`, kind: 'cone', from: rv(base), to: rv(tip), radius: r4(Math.max(th * 1.6, (Math.PI * rim) / N * 0.75)), tipRadius: r4(Math.max(0.0008, rr * 0.22)), segments: 8, color: cc, material: 'gloss', rough: 0.06, opacity: 0.92 });
          ctx.part(pts, { name: `${tag}_crown_bead`, kind: 'sphere', center: rv(tip), radius: r4(rr * 0.75), segments: 10, color: p.color, material: 'gloss', rough: 0.04 });
          tips.push(tip);
        });
        const jetR = Math.max(rr * 1.7, H * 0.09), jet = leaf(ctx, `${tag}_jet`, S, { kind: 'sphere', center: S, radius: jetR, segments: 14, color: p.color, material: 'gloss', rough: 0.04 }, gb);
        const bead = drop(ctx, `${tag}_bead`, S, jetR * 0.75, { color: p.color, segments: 12, parent: gb });
        const RP = [S[0], S[1] + 0.001, S[2]];
        const rings = [0, 1].map(() => leaf(ctx, `${tag}_ring`, RP, { ...ringSpec(RP, rc * 1.1, lighten(p.color, dark ? 0.1 : 0.3), 'gloss', 0.7), opacity: 0.75, ...(dark ? { rough: 0.45 } : {}) }, gb));
        beats.push({ bone: sheet, scale: 0, at: 0 }, { bone: pts, scale: 0, at: 0 }, { bone: jet, scale: 0, at: 0 }, { bone: bead.d, scale: 0, at: 0 }, ...rings.map((b) => ({ bone: b, scale: 0, at: 0 })));
        // the puddle: a thin, irregular, slightly see-through patch about as wide as the crown (not a plate)
        let pud = null;
        if (p.puddle) {
          const pc = [S[0], S[1] - 0.0015, S[2]], R = e.s < 1 ? Math.max(rc * 2.1, rim * 1.15) : rim * 1.4;
          pud = puddleBlob(ctx, `${tag}_puddle`, pc, R, lighten(p.color, dark ? -0.1 : -0.12), `${ei}`, gb);
          if (gb) beats.push({ bone: pud, scale: 0, at: 0 });
        }
        for (let L = 0; L < 3; L++) {
          const t = e.t + L * ctx.D + 0.001;
          let end = t;
          beats.push({ bone: sheet, scale: [0.6, 0.05, 0.6], at: [t, t + 0.01] });
          beats.push({ bone: sheet, scale: [1, 1, 1], at: [t + 0.01, t + 0.09], ease: 'out', note: 'the crown leaps up' });
          beats.push({ bone: sheet, scale: [1.5, 0.4, 1.5], at: [t + 0.09, t + 0.2], ease: 'in', note: 'and slumps outward' });
          beats.push({ bone: sheet, scale: [1.6, 0, 1.6], at: [t + 0.2, t + 0.25] }, { bone: sheet, scale: 0, at: t + 0.255, note: 'gone (a flattened crown would still draw as a flat ring)' });
          // the points rise with the wall, and their beads let go as the droplets (launched from the same tips) fly
          beats.push({ bone: pts, scale: [0.6, 0.05, 0.6], at: [t, t + 0.01] }, { bone: pts, scale: [1, 1, 1], at: [t + 0.01, t + 0.09], ease: 'out' });
          beats.push({ bone: pts, scale: [1.25, 0.45, 1.25], at: [t + 0.09, t + 0.15], ease: 'in' }, { bone: pts, scale: 0, at: [t + 0.15, t + 0.19] });
          // droplets break off the crown's points as it peaks
          crown.forEach((q, j) => {
            const a = ang[j], el = (55 + 15 * ctx.rand(`se${ei}_${j}`)) * DEG;
            const vy = Math.sqrt(2 * G * H * 0.5 * (0.5 + 0.5 * (ctx.rand(`sh${ei}_${j}`) + 1) / 2)), vh = vy / Math.tan(el);
            const dirH = [Math.cos(a), 0, Math.sin(a)];
            end = Math.max(end, launch(beats, q, S, { t: t + 0.06 + 0.03 * Math.abs(ctx.rand(`st${ei}_${j}`)), P: tips[j], v: add(scale(dirH, vh), [0, vy, 0]), landY: S[1] + rr * 0.3, sz: 0.55 + 0.7 * (ctx.rand(`sz${ei}_${j}`) + 1) / 2 }, { stretch: 0.5 }));
          });
          // the central jet (the rebound column) rises, pinches off a bead, and slumps back
          const tj = t + 0.12, hj = Math.max(1.8, Math.min(5, (H * 0.5) / jetR));
          beats.push({ bone: jet, scale: [0.7, 0.3, 0.7], at: [tj, tj + 0.03] });
          beats.push({ bone: jet, scale: [0.6, hj, 0.6], at: [tj + 0.03, tj + 0.2], ease: 'out', note: 'the rebound jet' });
          beats.push({ bone: jet, move: [0, jetR * hj * 0.95, 0], at: [tj + 0.03, tj + 0.2], ease: 'out' });
          beats.push({ bone: jet, scale: [1, 0.5, 1], at: [tj + 0.2, tj + 0.34], ease: 'in' });
          beats.push({ bone: jet, move: [0, 0, 0], at: [tj + 0.2, tj + 0.34], ease: 'in' });
          beats.push({ bone: jet, scale: 0, at: [tj + 0.34, tj + 0.42] });
          const topY = S[1] + jetR * hj * 1.95 + jetR * 0.5, vb = Math.sqrt(2 * G * H * 0.2);
          beats.push({ bone: bead.d, scale: [0.9, 1.25, 0.9], at: [tj + 0.19, tj + 0.21] });
          end = Math.max(end, launch(beats, bead, S, { t: tj + 0.19, P: [S[0], topY, S[2]], v: [0, vb, 0], landY: S[1] + rr * 0.3 }, { stretch: 0.25, grow: 0.02 }));
          end = Math.max(end, ripple(beats, rings[0], RP, RP, t, dark ? 0.6 : 1), ripple(beats, rings[1], RP, RP, t + 0.18, dark ? 0.8 : 1.5)); // thick mud hardly ripples
          if (gb) {
            // the ground under a walk in place: arrives from ahead with the puddle on it, is under the shoe at the
            // touchdown, and slides on behind until the splash is done (then jumps back, all unseen)
            const pre = Math.min(0.16, ctx.D * 0.13), ts = Math.max(0, t - pre), te = Math.min(end + 0.04, t - pre + ctx.D - 0.01);
            beats.push({ bone: gb, move: rv(scale(e.v, ts - t)), at: ts });
            beats.push({ bone: gb, move: rv(scale(e.v, te - t)), at: [ts, te], ease: 'linear', note: 'rides the ground sliding back under the foot' });
            if (pud) {
              // it shows a bake frame after the ground has jumped back (no frame blends the jump while it is seen)
              beats.push({ bone: pud, scale: [0.4, 1, 0.4], at: [ts + 0.036, ts + 0.04] }, { bone: pud, scale: 1, at: [ts + 0.04, ts + 0.1], ease: 'out' });
              beats.push({ bone: pud, scale: 1, at: [ts + 0.1, te - 0.18] }, { bone: pud, scale: 0, at: [te - 0.18, te - 0.04], ease: 'in', note: 'the puddle passes away behind' });
            }
          }
        }
      });
      return ctx.beats(beats, { wrap: true });
    },
  },

  sweat: {
    summary: 'Nervous sweat: beads well up on the forehead, wobble, slide down over the brow and drip off; or mode "anime": one big cartoon drop pops onto the temple and slides. Rides the head (layer into a clip).',
    params: {
      head: { type: 'string', desc: 'Head bone (default: by role).' },
      mode: { type: 'enum', enum: ['beads', 'anime'], default: 'beads', desc: 'beads = real sweat; anime = one big comic drop on the temple.' },
      every: { type: 'number', default: 0.45, min: 0.15, desc: 'beads: seconds between beads.' },
      side: { type: 'enum', enum: ['L', 'R'], default: 'L', desc: 'anime: which temple.' },
      size: { type: 'number', desc: 'Bead radius in metres (default: from the head size).' },
      color: { type: 'color', default: '#bfe8ff', desc: 'Sweat colour.' },
    },
    duration: (p) => (p.mode === 'anime' ? 2 : 3.2),
    example: { op: 'gesture', kind: 'sweat', into: 'idle' },
    build(ctx, p) {
      const head = p.head ? needBone(ctx, 'head', p.head) : ctx.need('head bone (give head)', 'head');
      const g = headGeo(ctx, head), beats = [];
      if (p.mode === 'anime') {
        const R = (p.size ?? g.size * 0.2) * p.amount, lon = p.side === 'L' ? 72 : -72;
        const P0 = g.at(22, lon, R * 0.45), P1 = g.at(2, lon * 1.02, R * 0.45);
        const b = ctx.fxBone('sweat_anime', { parent: head, at: P0, dir: [0, 1, 0], length: R });
        ctx.part(b, { name: 'sweat_anime_drop', kind: 'sphere', center: P0, radius: R, segments: 16, color: p.color, material: 'gloss', rough: 0.03 });
        ctx.part(b, { name: 'sweat_anime_tip', kind: 'cone', from: add(P0, [0, R * 0.55, 0]), to: add(P0, [0, R * 1.75, 0]), radius: R * 0.8, tipRadius: 0, segments: 16, color: p.color, material: 'gloss', rough: 0.03 });
        const n = g.side.map((x, i) => Math.abs(x) * (lon > 0 ? 1 : 1)), thin = n[0] > n[2] ? [0.55, 1, 1] : [1, 1, 0.55];
        const D = ctx.D, s = (k) => k.map((x, i) => r4(x * thin[i]));
        beats.push({ bone: b, scale: 0, at: 0 });
        beats.push({ bone: b, scale: s([1.15, 0.85, 1.15]), at: [0.12 * D, 0.2 * D], ease: 'out', note: 'pops on' });
        beats.push({ bone: b, scale: s([0.92, 1.12, 0.92]), at: [0.2 * D, 0.3 * D], ease: 'snap' });
        beats.push({ bone: b, wiggle: { scale: [0.05, 0.08, 0.05], hz: 9, decay: 6 }, at: [0.2 * D, 0.5 * D] });
        beats.push({ bone: b, move: rv(sub(P1, P0)), at: [0.3 * D, 0.82 * D], ease: 'in', note: 'slides down, slowly' });
        beats.push({ bone: b, scale: s([0.85, 1.25, 0.85]), at: [0.5 * D, 0.82 * D] });
        beats.push({ bone: b, scale: 0, at: [0.84 * D, 0.92 * D], ease: 'in' });
        beats.push({ bone: b, move: [0, 0, 0], at: 0.94 * D });
        return ctx.beats(beats);
      }
      // a bead's life is fitted to the loop (a 1.1 s walk gets quicker beads, not a seam)
      const r = (p.size ?? Math.max(0.003, g.size * 0.08)) * Math.sqrt(p.amount), lifeFull = 2.3 / Math.sqrt(p.speed), life = Math.min(lifeFull, ctx.D * 0.9);
      if (life < lifeFull - 0.05) ctx.note(`sweat: beads run ${(lifeFull / life).toFixed(1)}x quicker to fit the ${ctx.D.toFixed(2)} s loop`);
      const pl = pool(ctx, p.every / p.speed, life, 12);
      const lanes = [];
      for (let l = 0; l < pl.lanes; l++) { const P = g.at(30, 0, r * 0.4); const b = ctx.fxBone('sweat_bead', { parent: head, at: P, dir: [0, 1, 0], length: r * 2 }); ctx.part(b, { name: 'sweat_bead', kind: 'sphere', center: P, radius: r, segments: 10, color: p.color, material: 'gloss', rough: 0.03 }); lanes.push({ b, P }); beats.push({ bone: b, scale: 0, at: 0 }); }
      const u = life / 2.3;
      // the eyes: beads keep clear of them (they run down the temples or the middle of the brow and drip off the brow
      // ridge, above the eyes, with a little forward kick so they fall clear of the face)
      const eyes = (ctx.state.shapes || []).filter((x) => x.bone === head && /eye/i.test(x.id || x.name || '') && x.center != null).map((x) => { try { const c = sub(ctx.point(x.center), g.C); return [Math.abs(Math.atan2(dot(c, g.side), dot(c, g.fwd)) / DEG), Math.atan2(dot(c, g.up) / g.b, Math.hypot(dot(c, g.side) / g.a, dot(c, g.fwd) / g.c)) / DEG]; } catch { return null; } }).filter((x) => x != null);
      const eyeLon = eyes.length ? Math.max(...eyes.map((e) => e[0])) : 22, eyeLat = eyes.length ? Math.max(...eyes.map((e) => e[1])) : 5, temple = Math.max(32, eyeLon + 14);
      const brow = eyeLat + 15; // the brow ridge: beads hang here, above the eyes
      pl.starts.forEach((s0, i) => {
        const k = i % pl.n, L = lanes[i % pl.lanes], j = (a) => ctx.rand(`${a}${k}`);
        const mid = j('m') < -0.4, lon = mid ? j('o') * Math.max(3, eyeLon - 14) : (j('o') >= 0 ? 1 : -1) * (temple + 14 * Math.abs(j('p')));
        const lat0 = Math.max(34, brow + 18) + 6 * j('l'), sz = 0.7 + 0.6 * (j('z') + 1) / 2, s = s0 + (k ? j('t') * pl.period * 0.3 : 0) + 0.001;
        const at = (lat, lo, out = 0.4) => sub(g.at(lat, lo, r * out * sz), L.P);
        const p0 = at(lat0, lon), p1 = at(lat0 - 12, lon * 1.03), p2 = at(brow + 5, lon * 1.05), p3 = at(brow, lon * 1.06, 0.9);
        beats.push({ bone: L.b, move: rv(p0), at: s });
        beats.push({ bone: L.b, scale: [sz, sz * 0.8, sz], at: [s, s + 0.45 * u], ease: 'out', note: 'wells up' });
        beats.push({ bone: L.b, wiggle: { scale: [0.08, 0.12, 0.08], hz: 6, decay: 4 }, at: [s + 0.35 * u, s + 0.9 * u] });
        beats.push({ bone: L.b, move: rv(p1), at: [s + 0.85 * u, s + 1.35 * u], ease: 'in', note: 'creeps, then slides' });
        beats.push({ bone: L.b, scale: [sz * 0.85, sz * 1.25, sz * 0.85], at: [s + 0.85 * u, s + 1.35 * u] });
        beats.push({ bone: L.b, move: rv(p2), at: [s + 1.35 * u, s + 1.6 * u], ease: 'linear' });
        beats.push({ bone: L.b, move: rv(p3), at: [s + 1.6 * u, s + 1.72 * u], ease: 'out', note: 'hangs on the brow' });
        beats.push({ bone: L.b, scale: [sz * 0.8, sz * 1.4, sz * 0.8], at: [s + 1.6 * u, s + 1.8 * u] });
        beats.push({ bone: L.b, by: rv(add(scale(g.fwd, r * 2.5), [0, -Math.max(0.12, g.size * 2.2), 0])), at: [s + 1.8 * u, s + 2.05 * u], ease: 'in', note: 'drips off' });
        beats.push({ bone: L.b, scale: 0, at: [s + 1.98 * u, s + 2.06 * u] });
        beats.push({ bone: L.b, move: [0, 0, 0], at: s + 2.1 * u });
      });
      return ctx.beats(beats, { wrap: true });
    },
  },

  drool: {
    summary: 'A gooey strand of drool oozes from the mouth, sags and stretches with a blob on the end, swings as the head moves, then snaps: the blob drops and splats and the strand springs back up. Finds the mouth (jaw tip, or low on the face).',
    params: {
      from: { type: 'point', desc: 'Where it hangs from (default: the jaw tip, else low on the front of the head).' },
      every: { type: 'number', default: 2.4, min: 0.8, desc: 'Seconds from one strand forming to the next.' },
      length: { type: 'number', desc: 'How far it stretches before it snaps, metres (default: 12% of the model height, at most 40% of the way to the floor).' },
      size: { type: 'number', desc: 'Blob radius in metres (default: from the head size).' },
      floor: { type: 'number', desc: 'Where the blob lands (default: the lowest bone, or 0).' },
      color: { type: 'color', default: '#cfe9d8', desc: 'Drool colour (try #9be05a for slime, #e0e8ff for spit).' },
    },
    duration: (p) => p.every * 2,
    example: { op: 'gesture', kind: 'drool', into: 'idle' },
    build(ctx, p) {
      let P, parent, head = ctx.find('head');
      if (p.from != null) { P = ctx.point(p.from); parent = ctx.refBone(p.from); }
      else { const hb = ctx.need('head or jaw (or give from)', 'jaw', 'head'); const m = mouthPoint(ctx, head || hb); P = m.P; parent = m.bone; }
      const floor = p.floor ?? ctx.floor, drop0 = P[1] - floor;
      if (drop0 < 0.05) throw new Error(`gesture drool: the mouth is only ${drop0.toFixed(3)} m above the floor; give floor or from`);
      const r = p.size ?? Math.max(0.006, ctx.size * 0.011), U = 0.1;
      // what is under the mouth: a chest (a person) or the floor (a dog). The blob lands ON the body, not through it
      const skip = new Set([parent, head, ctx.find('jaw'), ctx.find('neck')].filter(Boolean));
      const hitY = surfaceBelow(ctx, P[0], P[1] - r, P[2], skip), onBody = hitY != null && hitY > floor + 0.02;
      const landY = onBody ? hitY + r * 0.35 : floor, avail = P[1] - landY;
      const Lmax = Math.min(avail * (onBody ? 0.55 : 0.4), (p.length ?? ctx.size * 0.12) * p.amount);
      const tF = Math.sqrt((2 * Math.max(0.005, avail - 0.7 * Lmax - r * 0.5)) / G); // the longest fall (shortest strand)
      const post = onBody ? Math.max(0.35, Math.min(0.75, ctx.D * 0.95 - tF - 0.3)) : 0.3, q = post / 0.75; // splat (and on a body: cling, slide a little, soak in)
      // the forming time: 70% of a period, fitted so one strand lives inside the loop (a short walk gets a quick one)
      const per0 = p.every / p.speed, room = ctx.D * 0.95 - tF - post, form = Math.max(0.3, Math.min(per0 * 0.7, room));
      if (form < per0 * 0.7 - 0.05) ctx.note(`drool: a quicker strand (forms in ${form.toFixed(2)} s) to fit the ${ctx.D.toFixed(2)} s loop`);
      const life = form + tF + post, pl = pool(ctx, per0, life, 4);
      const beats = [], lanes = [];
      const rs = Math.max(r * 0.6, ctx.size * 0.0042); // the strand: thick enough to read at body scale
      for (let l = 0; l < pl.lanes; l++) {
        const root = ctx.fxBone('drool', { parent, at: P, dir: [0, -1, 0], length: r * 2 });
        const strand = ctx.fxBone('drool_strand', { parent: root, at: P, dir: [0, -1, 0], length: r * 2 });
        ctx.part(strand, { name: 'drool_strand', kind: 'cone', from: P, to: [P[0], P[1] - U, P[2]], radius: rs, tipRadius: rs * 0.7, segments: 12, color: p.color, material: 'gloss', rough: 0.03, opacity: 0.9 });
        const blob = ctx.fxBone('drool_blob', { parent: root, at: P, dir: [0, -1, 0], length: r * 2 });
        ctx.part(blob, { name: 'drool_blob', kind: 'sphere', center: [P[0], P[1] - r * 0.7, P[2]], radius: r, segments: 14, color: p.color, material: 'gloss', rough: 0.03, opacity: 0.94 });
        lanes.push({ root, strand, blob });
        beats.push({ bone: strand, scale: 0, at: 0 }, { bone: blob, scale: 0, at: 0 });
      }
      const hz = Math.max(0.8, Math.min(2.4, Math.sqrt(G / Math.max(0.05, Lmax * 0.7)) / (2 * Math.PI)));
      const fwd = head ? headGeo(ctx, head).fwd : [0, 0, 1];
      pl.starts.forEach((s0, i) => {
        const k = i % pl.n, L = lanes[i % pl.lanes], s = s0 + 0.001, j = (a) => ctx.rand(`${a}${k}`), f = form;
        const Lk = Lmax * (0.85 + 0.15 * j('l')), tS = s + f, l1 = Lk * 0.3, fallH = Math.max(0.005, avail - Lk - r * 0.5), tF = Math.sqrt((2 * fallH) / G);
        const strandAt = (l, thin = 1) => [thin, Math.max(0.001, l / U), thin];
        beats.push({ bone: L.blob, scale: [0.75, 0.7, 0.75], at: [s, s + 0.17 * f], ease: 'out', note: 'oozes out' });
        beats.push({ bone: L.strand, scale: strandAt(r * 0.5), at: [s + 0.08 * f, s + 0.17 * f] });
        beats.push({ bone: L.strand, scale: strandAt(l1), at: [s + 0.17 * f, s + 0.45 * f] });
        beats.push({ bone: L.blob, move: [0, -l1, 0], at: [s + 0.17 * f, s + 0.45 * f] });
        beats.push({ bone: L.blob, scale: [0.9, 1.1, 0.9], at: [s + 0.17 * f, s + 0.45 * f] });
        beats.push({ bone: L.strand, scale: strandAt(Lk, 0.6), at: [s + 0.45 * f, tS], ease: 'in', note: 'stretches, gooey' });
        beats.push({ bone: L.blob, move: [0, -Lk, 0], at: [s + 0.45 * f, tS], ease: 'in' });
        beats.push({ bone: L.blob, scale: [0.85, 1.35, 0.85], at: [s + 0.45 * f, tS], ease: 'in' });
        beats.push({ bone: L.root, wiggle: { rotate: [7 * (1 + 0.2 * j('w')), 0, 10], hz, noise: false, grow: 1.5, fade: Math.min(0.25, f * 0.3) }, at: [s + 0.12 * f, tS], note: 'swings' });
        // snap: the blob drops, the strand springs back up past its root length and shrinks away
        beats.push({ bone: L.blob, by: [0, -fallH, 0], at: [tS, tS + tF], ease: 'in', note: 'snaps off and falls' });
        beats.push({ bone: L.blob, scale: [0.75, 1.5, 0.75], at: [tS, tS + tF * 0.5] });
        if (onBody) { // plops on the chest, clings, slides down a little and soaks in
          beats.push({ bone: L.blob, scale: [1.6, 0.45, 1.6], at: [tS + tF, tS + tF + 0.06], ease: 'out', note: 'plops on the body' });
          beats.push({ bone: L.blob, by: rv(add([0, -r * 2.2, 0], scale(fwd, r * 0.6))), at: [tS + tF + 0.08 * q, tS + tF + 0.6 * q], ease: 'in', note: 'slides' });
          beats.push({ bone: L.blob, scale: [1.2, 0.9, 1.2], at: [tS + tF + 0.08 * q, tS + tF + 0.45 * q] });
          beats.push({ bone: L.blob, scale: 0, at: [tS + tF + 0.45 * q, tS + tF + 0.7 * q], ease: 'in', note: 'soaks in' });
          beats.push({ bone: L.blob, move: [0, 0, 0], at: tS + tF + 0.72 * q });
        } else {
          beats.push({ bone: L.blob, scale: [2, 0.3, 2], at: [tS + tF, tS + tF + 0.06], ease: 'out', note: 'splat' });
          beats.push({ bone: L.blob, scale: 0, at: [tS + tF + 0.06, tS + tF + 0.25] });
          beats.push({ bone: L.blob, move: [0, 0, 0], at: tS + tF + 0.27 });
        }
        beats.push({ bone: L.strand, scale: strandAt(Lk * 0.25, 0.7), at: [tS, tS + 0.12], ease: 'snap', note: 'springs back' });
        beats.push({ bone: L.strand, wiggle: { scale: [0, 0.6, 0], hz: 7, decay: 8 }, at: [tS + 0.1, tS + 0.3] });
        beats.push({ bone: L.strand, scale: 0, at: [tS + 0.22, tS + 0.3], ease: 'in' });
      });
      return ctx.beats(beats, { wrap: true });
    },
  },

  sneeze: {
    summary: 'Ah... ah... CHOO: the head tips back in two catches, trembles, then whips forward and a spray of droplets and a misty puff shoot out of the nose and rain down. Works on humanoids and animals; into a clip it layers on top.',
    params: {
      head: { type: 'string', desc: 'Head bone (default: by role).' },
      drops: { type: 'number', default: 26, min: 4, max: 60, desc: 'Droplets in the spray.' },
      mist: { type: 'bool', default: true, desc: 'A see-through puff of mist too.' },
      size: { type: 'number', desc: 'Droplet radius in metres (default: from the head size).' },
      color: { type: 'color', default: '#d8f0ff', desc: 'Spray colour.' },
    },
    duration: 2.4,
    loop: false,
    example: { op: 'gesture', kind: 'sneeze' },
    build(ctx, p) {
      const head = p.head ? needBone(ctx, 'head', p.head) : ctx.need('head bone (give head)', 'head');
      if (ctx.baseClip && ctx.D < 1.8) throw new Error(`gesture sneeze: '${ctx.baseClip}' is only ${ctx.D.toFixed(2)} s, too short for ah... ah... CHOO (about 2.4 s). Play it over whole loops of it instead: {op:'gesture', kind:'sneeze', base:'${ctx.baseClip}', name:'${ctx.baseClip}_sneeze'}`);
      const neck = ctx.find('neck'), upright = (b) => b && b !== head && Math.abs(ctx.dir(b)[1]) > 0.5; // a horizontal spine (an animal) would lift its legs
      const chest = upright(ctx.find('chest')) ? ctx.find('chest') : null, spine = upright(ctx.find('spine')) ? ctx.find('spine') : null;
      // a long clip: the sneeze keeps its own pace (at most a little slower) and the rest of the clip plays on
      const A = p.amount, u = ctx.baseClip ? Math.min(ctx.D / 2.4, 1.15 / p.speed) : ctx.D / 2.4, tc = 1.3 * u, g = headGeo(ctx, head);
      const body = [];
      const pose = (bone, deg, at, ease) => bone && body.push({ bone, rotate: [deg * A, 0, 0], at, ease });
      pose(head, -10, [0.15 * u, 0.55 * u], 'smooth'); pose(chest, -4, [0.15 * u, 0.55 * u], 'smooth');
      pose(head, -20, [0.7 * u, 1.0 * u], 'out'); pose(chest, -8, [0.7 * u, 1.0 * u], 'out'); pose(neck, -6, [0.7 * u, 1.0 * u], 'out');
      body.push({ bone: head, wiggle: { rotate: [1.5 * A, 0, 1 * A], hz: 9, noise: true }, at: [0.95 * u, tc] });
      pose(head, 24, [tc, tc + 0.1 * u], 'out'); pose(neck, 10, [tc, tc + 0.11 * u], 'out'); pose(chest, 12, [tc + 0.01, tc + 0.13 * u], 'out'); pose(spine, 6, [tc + 0.02, tc + 0.14 * u], 'out');
      for (const [b, d] of [[head, 0.32], [neck, 0.34], [chest, 0.36], [spine, 0.38]]) if (b) body.push({ bone: b, back: true, at: [tc + d * u, tc + (d + 0.5) * u], ease: 'smooth' });
      body.push({ bone: head, wiggle: { rotate: [2 * A, 0, 0], hz: 5, decay: 7 }, at: [tc + 0.12 * u, tc + 0.6 * u] });
      // where the nose is, and which way it points, at the moment of the sneeze
      const W = probe(ctx, body), noseB = g.at(-12, 0, 0.004);
      const beats = [...body], floor = ctx.floor;
      const r = (p.size ?? Math.max(0.0025, g.size * 0.045)) * Math.sqrt(A);
      const N = Math.round(p.drops), qs = [];
      for (let i = 0; i < N; i++) { const q = drop(ctx, 'sneeze_drop', noseB, r, { color: p.color, segments: 6 }); qs.push(q); beats.push({ bone: q.d, scale: 0, at: 0 }); }
      const ref = { at: `${head}.head`, offset: rv(sub(noseB, ctx.head(head))) };
      qs.forEach((q, i) => {
        const t = tc + (0.04 + 0.08 * (i / N)) * u, Wt = W(t), P = ctx.at(Wt, ref), f = quatRotate(Wt.get(head).q, g.fwd);
        const side = norm(cross([0, 1, 0], f)), upv = cross(f, side);
        const a = ctx.rand(`na${i}`) * Math.PI, sp = 0.32 * Math.sqrt((ctx.rand(`ns${i}`) + 1) / 2);
        const d = norm(add(f, add(scale(side, Math.cos(a) * sp), scale(upv, Math.sin(a) * sp - 0.1))));
        const v = scale(d, (2.2 + 1.6 * (ctx.rand(`nv${i}`) + 1) / 2) * Math.sqrt(A));
        const T = flightTime(v[1], P[1], floor + r * 0.3);
        if (t + T + 0.15 <= ctx.D) launch(beats, q, noseB, { t, P, v, landY: floor + r * 0.3, T, sz: 0.6 + 0.8 * (ctx.rand(`nz${i}`) + 1) / 2 }, { stretch: 0.8, grow: 0.02 });
      });
      if (p.mist) for (let m = 0; m < 3; m++) {
        const Pm = noseB, b = puff(ctx, 'sneeze_mist', Pm, g.size * 0.5, '#eef7ff', null, 0.26);
        // the puff starts a nose-length in front of the face (not on it) and blows out, sinking a little
        const t = tc + (0.03 + 0.04 * m) * u, Wt = W(t), f = quatRotate(W(tc + 0.1 * u).get(head).q, g.fwd), P = add(ctx.at(Wt, ref), scale(f, g.size * 0.7));
        const to = add(P, add(scale(f, g.size * (4 + 2 * m) * A), [ctx.rand(`mx${m}`) * g.size, -g.size * (0.5 + m), 0]));
        beats.push({ bone: b, scale: 0, at: 0 }, { bone: b, move: rv(sub(P, Pm)), at: t });
        beats.push({ bone: b, scale: 0.4, at: [t, t + 0.05] });
        beats.push({ bone: b, move: rv(sub(to, Pm)), at: [t, t + 0.6 * u], ease: 'out', note: 'a puff of mist' });
        beats.push({ bone: b, scale: [2.4 + m * 0.5, 1.8 + m * 0.3, 2.4 + m * 0.5], at: [t + 0.05, t + 0.5 * u], ease: 'out' });
        beats.push({ bone: b, scale: 0, at: [t + 0.35 * u, t + 0.75 * u], ease: 'in' });
        beats.push({ bone: b, move: [0, 0, 0], at: Math.min(ctx.D, t + 0.75 * u + 0.01), note: 'back, unseen (the loop closes)' });
      }
      return ctx.beats(beats);
    },
  },

  bubbles: {
    summary: 'Underwater bubbles: little bursts of bubbles leave the mouth, wobble and zig-zag up, swell as they rise, and pop at the surface (or fade). Follows the mouth if the head moves (a swimming fish).',
    params: {
      from: { type: 'point', desc: 'Where they come out (default: the jaw tip, else low on the front of the head).' },
      every: { type: 'number', default: 0.6, min: 0.2, desc: 'Seconds between bursts.' },
      burst: { type: 'number', default: 5, min: 1, max: 8, desc: 'Bubbles per burst (big and small mixed).' },
      rise: { type: 'number', desc: 'How far they rise before they pop or fade, metres (default: 60% of the model height, at least 0.3).' },
      surface: { type: 'number', desc: 'Height of the water surface: bubbles pop there (default: none, they fade out).' },
      size: { type: 'number', desc: 'Bubble radius in metres (default: from the head size).' },
      color: { type: 'color', default: '#e8fbff', desc: 'Bubble colour (they are see-through, so this is a tint).' },
    },
    duration: 2.4,
    example: { op: 'gesture', kind: 'bubbles', base: 'swim', name: 'swim_bubbles', duration: 3 },
    build(ctx, p) {
      let from = p.from;
      if (from == null) { const head = ctx.need('head or jaw (or give from)', 'head', 'jaw'); const m = mouthPoint(ctx, head); from = { at: `${m.bone}.head`, offset: rv(sub(m.P, ctx.head(m.bone))) }; }
      const P0 = ctx.point(from), hb = ctx.find('head');
      const r = p.size ?? Math.max(0.005, (hb ? headGeo(ctx, hb).size : ctx.size * 0.1) * 0.21);
      const rise = p.rise ?? Math.max(0.3, ctx.size * 0.6), nB = Math.round(p.burst), per = p.every / p.speed;
      // a short clip (a 1 s swim loop): the burst comes quicker and the bubbles rise faster, so they still travel
      // about half the model's length before the loop comes round, instead of vanishing above the mouth
      const gap = Math.min(0.1, ctx.D * 0.05), avail = ctx.D * 0.97 - 0.22 - nB * gap;
      let vR = 0.32 * Math.sqrt(p.amount) * p.speed;
      const want = p.surface != null ? p.surface - P0[1] : Math.min(rise, Math.max(0.25, 0.5 * extent(ctx)));
      if (avail > 0 && vR * avail < want) vR = Math.min(vR * 4, want / avail);
      const maxTop = vR * avail;
      if (maxTop <= 0.02) throw new Error(`gesture bubbles: the clip (${ctx.D.toFixed(2)} s) is too short for bubbles to rise; give a longer duration`);
      const life = Math.min(rise * 1.15, maxTop) / vR + 0.2 + nB * gap;
      if (rise * 1.15 > maxTop || (p.surface != null && p.surface - P0[1] > maxTop)) ctx.note(`bubbles: they rise ${maxTop.toFixed(2)} m at most, so each is gone before the ${ctx.D.toFixed(2)} s loop comes round (a longer duration lets them rise further)`);
      const { n, period } = ctx.cycles(per);
      let m = Math.max(1, Math.ceil(life / period)); while (n % m && m < n) m++;
      const lanes = [];
      for (let l = 0; l < m * nB; l++) {
        const b = ctx.fxBone('bubble', { at: P0, dir: [0, 1, 0], length: r * 2 });
        // a clear bubble: a faint see-through ball (not a grey chrome bead) with a bright window glint up top and a
        // small bounce glint low on the far side
        ctx.part(b, { name: 'bubble', kind: 'sphere', center: P0, radius: r, segments: 14, color: p.color, material: 'gloss', rough: 0.02, opacity: 0.26 });
        ctx.part(b, { name: 'bubble_glint', kind: 'sphere', center: add(P0, [r * 0.38, r * 0.5, r * 0.4]), radius: r * 0.3, segments: 8, color: '#ffffff', material: 'gloss', emissive: 'self', glow: 0.7 });
        ctx.part(b, { name: 'bubble_glint2', kind: 'sphere', center: add(P0, [-r * 0.45, -r * 0.55, -r * 0.3]), radius: r * 0.14, segments: 6, color: '#ffffff', material: 'gloss', emissive: 'self', glow: 0.4, opacity: 0.8 });
        lanes.push(b);
      }
      const beats = lanes.map((b) => ({ bone: b, scale: 0, at: 0 }));
      ctx.cycleStarts(period).forEach((s0, i) => {
        const k = i % n;
        for (let jb = 0; jb < nB; jb++) {
          const b = lanes[(i % m) * nB + jb], j = (a) => ctx.rand(`${a}${k}_${jb}`);
          const s = s0 + jb * gap * (0.73 + 0.27 * j('t')) + 0.001, sz = (jb === 0 ? 1.15 : jb % 2 ? 0.45 : 0.75) * (0.75 + 0.5 * (j('z') + 1) / 2); // one big one, then small and middling
          const em = emitterAt(ctx, from, s);
          const want = p.surface != null ? Math.max(em.P[1] + r * 2, p.surface) - em.P[1] : rise * (0.85 + 0.3 * (j('h') + 1) / 2), pops = p.surface != null && want <= maxTop, top = Math.min(want, maxTop * (0.92 + 0.08 * j('h')));
          const tr = top / (vR * (0.9 + 0.2 * j('v'))), tEnd = s + tr;
          beats.push({ bone: b, move: rv(sub(em.P, P0)), at: s });
          beats.push({ bone: b, scale: sz * 0.5, at: [s, s + 0.06], ease: 'out', note: 'blurps out' });
          beats.push({ bone: b, by: [j('x') * top * 0.15, top, j('y') * top * 0.15], at: [s, tEnd], ease: 'linear', note: 'rises' });
          beats.push({ bone: b, wiggle: { move: [r * 2.2, 0, r * 2.2], hz: 2.2 + 0.6 * j('w'), spread: 1.6, phase: 90 * j('p') }, at: [s + 0.05, tEnd] });
          beats.push({ bone: b, wiggle: { scale: [0.12, 0.16, 0.12], hz: 5 + j('q'), spread: 2 }, at: [s + 0.05, tEnd] });
          beats.push({ bone: b, scale: [sz * 1.35, sz * 1.2, sz * 1.35], at: [s + 0.06, tEnd], ease: 'linear', note: 'swells as it rises' });
          if (pops) {
            beats.push({ bone: b, scale: [sz * 2, sz * 0.3, sz * 2], at: [tEnd, tEnd + 0.05], ease: 'out', note: 'pops' });
            beats.push({ bone: b, scale: 0, at: [tEnd + 0.05, tEnd + 0.09] });
          } else beats.push({ bone: b, scale: 0, at: [tEnd - 0.25, tEnd], ease: 'in' });
          beats.push({ bone: b, move: [0, 0, 0], at: tEnd + 0.1 });
        }
      });
      if (life > ctx.D) ctx.warn(`bubbles: a bubble takes ${life.toFixed(2)} s to rise, longer than the clip; give a longer duration or a smaller rise`);
      return ctx.beats(beats, { wrap: true });
    },
  },
  slosh: {
    summary: 'Liquid in a container sloshes as the container moves: the surface tips against every push, swings back past level and settles like a real wave, and stays level in the world when the container tilts. With into it reacts to that clip\'s motion (a bucket carried on a walk); on its own it shoves the container to and fro.',
    params: {
      container: { type: 'string', desc: 'The container bone (default: a bone named bucket, cup, mug, pot, bowl, tank, glass...).' },
      at: { type: 'point', desc: 'Centre of the liquid surface (default: 77% of the way up the container bone).' },
      radius: { type: 'number', desc: 'Liquid surface radius, metres (default: the inner wall of its revolve solid at that height, else from the container\'s widest solid).' },
      push: { type: 'number', desc: 'Without into: how far the container is shoved, metres (default: 1.2x the radius).' },
      damping: { type: 'number', default: 0.12, min: 0.005, max: 1, desc: 'How fast the slosh dies away (0.02 = water rings on, 0.3 = thick soup).' },
      hang: { type: 'bool', default: true, desc: 'With into: a container held in a hand hangs plumb from the hand and swings like a pendulum (false = it turns rigidly with the hand).' },
      color: { type: 'color', default: '#5aa8e0', desc: 'Liquid colour (try #6b3f1f for coffee, #c8a040 for beer, #f4f0e0 for milk).' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'slosh', into: 'walk' },
    build(ctx, p) {
      const cont = p.container ? needBone(ctx, 'container', p.container) : ctx.need('container (the bucket / cup / pot bone; give container)', ...VESSEL);
      const S = p.at ? ctx.point(p.at) : ctx.point(`${cont}@0.77`), R = p.radius ?? vesselRadius(ctx, cont, S[1]), D = ctx.D;
      const fps = ctx.state.settings?.fps ?? 30, nf = Math.max(2, Math.round(D * fps));
      const beats = [];
      const smooth = (u) => u * u * (3 - 2 * u), easeOut = (u) => 1 - (1 - u) * (1 - u), easeIn = (u) => u * u;
      // a piecewise curve: [[t0, t1, from, to, ease]] (t in s), held between pieces
      const curve = (pcs, t) => { let v = pcs[0][2]; for (const [a, b, f, g, e] of pcs) { if (t >= b) v = g; else if (t > a) { v = f + (g - f) * e((t - a) / (b - a)); break; } else break; } return v; };
      const head0 = ctx.head(cont), cb = ctx.bone(cont), jt = cb.joint?.type;
      if (!ctx.baseClip) { // its own motion: a wind-up, a hard shove (the bucket leans into it and rocks back down), a hold, and a shove back
        const d = (p.push ?? R * 1.2) * p.amount;
        if (jt === 'hinge' || jt === 'fixed') throw new Error(`gesture slosh: '${cont}' has a ${jt} joint and cannot be shoved; give into (a clip that moves it)`);
        if (jt === 'slide') { beats.push({ bone: cont, value: -0.12 * d, at: [0.08 * D, 0.16 * D] }, { bone: cont, value: d, at: [0.16 * D, 0.28 * D], ease: 'out' }, { bone: cont, value: 0, at: [0.58 * D, 0.7 * D], ease: 'out' }); }
        else {
          const slide = [[0.08 * D, 0.16 * D, 0, -0.12 * d, smooth], [0.16 * D, 0.28 * D, -0.12 * d, d, easeOut], [0.53 * D, 0.58 * D, d, d * 1.08, smooth], [0.58 * D, 0.7 * D, d * 1.08, 0, easeOut]];
          const lean = 7 * Math.min(1.5, p.amount); // degrees: the top leads the shove, pivoting on its leading bottom edge
          const tilt = [[0.16 * D, 0.2 * D, 0, lean, easeOut], [0.22 * D, 0.3 * D, lean, 0, smooth], [0.58 * D, 0.62 * D, 0, -lean, easeOut], [0.64 * D, 0.72 * D, -lean, 0, smooth]];
          const Rb = Math.max(0.01, vesselRadius(ctx, cont, head0[1] + 0.005) / 0.96);
          let prev = null;
          for (let f = 0; f <= nf; f++) {
            const t = (D * f) / nf, x = curve(slide, t), th = curve(tilt, t), q = quatAxisAngle([0, 0, 1], -th * DEG);
            const E = [Math.sign(th) * Rb, 0, 0], corr = sub(E, quatRotate(q, E)); // keep the edge it rocks on where it was
            const mv = rv(add([x, 0, 0], corr)), rot = [0, 0, r4(-th)];
            beats.push(prev == null ? { bone: cont, move: mv, rotate: rot, at: 0 } : { bone: cont, move: mv, rotate: rot, at: [prev, t], ease: 'linear', ...(f === Math.round(0.2 * nf) ? { note: 'shoved: leans into it, rocks back down' } : {}) });
            prev = t;
          }
        }
      } else if (p.hang) {
        // a container held in a hand hangs plumb from its grip (the hand's tip) and swings like a pendulum as the hand
        // moves, instead of turning rigidly with the arm (a bucket carried on a walk swinging into the leg)
        const par = cb.parent, isHand = par && (par === ctx.find('hand.R') || par === ctx.find('hand.L') || /hand|grip|palm|fist/i.test(par));
        if (isHand) {
          const Wb = probe(ctx, []), Gb = ctx.tail(par), com = scale(add(ctx.head(cont), ctx.tail(cont)), 0.5), v0 = sub(com, Gb), Lp = Math.max(0.05, len(v0));
          const N = Math.max(60, Math.round(D * 120)), dt = D / N, G0 = [], Wk = [];
          for (let i = 0; i <= N; i++) { const W = Wb(i * dt); G0.push(ctx.at(W, `${par}.tail`)); }
          const idx = (i) => ((i % N) + N) % N;
          let acc = G0.map((_, i) => scale(add(sub(G0[idx(i + 1)], G0[idx(i)]), sub(G0[idx(i - 1)], G0[idx(i)])), 1 / (dt * dt)));
          const k = Math.max(1, Math.round(0.04 / dt));
          acc = acc.map((_, i) => { let s = [0, 0, 0]; for (let j = -k; j <= k; j++) s = add(s, acc[idx(i + j)]); return scale(s, 1 / (2 * k + 1)); });
          const w0 = Math.sqrt(G / Lp), z = 0.35, lim = 14 * DEG; // a held bucket is damped by the wrist
          let ph = [0, 0], pv = [0, 0];
          const sw = new Array(N + 1);
          for (let pass = 0; pass < 8; pass++) for (let i = 0; i <= N; i++) {
            if (pass > 0 && i === 0) continue;
            for (let s2 = 0; s2 < 4; s2++) for (const c of [0, 1]) { const a = -w0 * w0 * ph[c] - (c ? acc[i][2] : acc[i][0]) / Lp - 2 * z * w0 * pv[c]; pv[c] += a * (dt / 4); ph[c] += pv[c] * (dt / 4); }
            sw[i] = ph.map((x) => lim * Math.tanh(x / lim));
          }
          sw[0] = sw[N];
          let prev = null, peak = 0;
          for (let f = 0; f <= nf; f++) {
            const t = (D * f) / nf, i = Math.min(N, Math.round(t / dt)), W = Wb(t), pw = W.get(par), bw = W.get(cont), G1 = ctx.at(W, `${par}.tail`);
            const dn = norm([Math.tan(sw[i][0]), -1, Math.tan(sw[i][1])]); peak = Math.max(peak, Math.acos(-dn[1]) / DEG);
            const qb = arc(v0, scale(dn, Lp)), h = sub(G1, quatRotate(qb, sub(Gb, head0)));
            const rot = eulerOf(quatMul(quatMul(quatMul(quatInv(pw.q), qb), quatInv(bw.q)), pw.q)), mv = rv(quatRotate(quatInv(pw.q), sub(h, bw.p)));
            beats.push(prev == null ? { bone: cont, rotate: rot, move: mv, at: 0 } : { bone: cont, rotate: rot, move: mv, at: [prev, t], ease: 'linear', ...(f === 1 ? { note: 'hangs from the hand and swings' } : {}) });
            prev = t;
          }
          ctx.note(`slosh: '${cont}' hangs plumb from '${par}' and swings up to ${peak.toFixed(0)} deg (hang:false keeps it turning with the hand)`);
        }
      }
      // the container's motion over the loop -> the surface centre's acceleration (smoothed)
      const Wf = probe(ctx, beats), loop = ctx.loop, N = Math.max(60, Math.round(D * 120)), dt = D / N;
      const Ps = [], Qs = [];
      for (let i = 0; i <= N; i++) { const W = Wf(i * dt), w = W.get(cont); Qs.push(w.q); Ps.push(add(w.p, quatRotate(w.q, sub(S, head0)))); }
      const idx = (i) => (loop ? ((i % N) + N) % N : Math.max(0, Math.min(N, i)));
      let acc = Ps.map((_, i) => scale(add(sub(Ps[idx(i + 1)], Ps[idx(i)]), sub(Ps[idx(i - 1)], Ps[idx(i)])), 1 / (dt * dt)));
      const k = Math.max(1, Math.round(0.035 / dt)); // smooth the sampled acceleration over ~70 ms (keyed clips are piecewise)
      acc = acc.map((_, i) => { let s = [0, 0, 0]; for (let j = -k; j <= k; j++) s = add(s, acc[idx(i + j)]); return scale(s, 1 / (2 * k + 1)); });
      // the first sloshing mode of a round tank: a damped spring of the surface tilt toward "level against the push"
      const w0 = Math.sqrt((1.84 * G) / R) * Math.sqrt(Math.tanh(1.84)), z = p.damping, maxT = Math.min(Math.tan(24 * DEG), Math.max(0.05, ((ctx.tail(cont)[1] - S[1]) * 0.85) / R)), gain = 0.5 * p.amount;
      let th = [0, 0], tv = [0, 0];
      const out = new Array(N + 1);
      const passes = loop ? Math.max(2, Math.ceil(4 / (z * w0 * D)) + 1) : 1;
      for (let pass = 0; pass < Math.min(passes, 12); pass++) for (let i = 0; i <= N; i++) {
        if (pass > 0 && i === 0) continue;
        const tgt = [(-acc[i][0] / G) * gain, (-acc[i][2] / G) * gain]; // a real tank's surface lags and under-tips the push
        for (let sub2 = 0; sub2 < 4; sub2++) for (const c of [0, 1]) { const a = -w0 * w0 * (th[c] - tgt[c]) - 2 * z * w0 * tv[c]; tv[c] += a * (dt / 4); th[c] += tv[c] * (dt / 4); }
        const m = Math.hypot(th[0], th[1]), k2 = m > 1e-9 ? (maxT * Math.tanh(m / maxT)) / m : 1; // a soft limit (no flat-topped slosh)
        out[i] = [th[0] * k2, th[1] * k2];
      }
      if (loop) out[0] = out[N];
      const th0 = Math.max(0.004, R * 0.06), Rs = R * 0.97 - th0 * maxT; // thin, and narrow enough that its tipped rim stays inside the wall
      const surf = leaf(ctx, 'slosh_liquid', S, { kind: 'revolve', from: [S[0], S[1] - th0, S[2]], to: S, segments: 28, color: p.color, material: 'gloss', rough: 0.05, profile: [[0, 0], [Rs, 0], [Rs, th0], [0, th0]] }, cont);
      // a pale meniscus where the liquid meets the wall: the edge of the surface reads against the bucket
      ctx.part(surf, { name: 'slosh_meniscus', ...ringSpec([S[0], S[1] + 0.0005, S[2]], Rs, lighten(p.color, 0.35), 'gloss', 0.9) });
      // the crest: as the surface tips, the liquid rides up the wall on the high side in a lip of foam-tipped lumps
      // (a leaf turned to face the high side, its height scaled with the tilt; flat and hidden when level)
      const crest = ctx.fxBone('slosh_crest', { parent: cont, at: S, dir: [0, 1, 0], length: 0.02 }), cr = R * 0.24;
      for (let i = -7; i <= 7; i++) { // closely overlapping lumps, so the lip is smooth once it is squashed flat by the scale
        const a = i * 8.5 * DEG, rr = cr * (1 - 0.055 * Math.abs(i)), rad = R * 0.93 - rr;
        ctx.part(crest, { name: 'slosh_crest_lump', kind: 'sphere', center: rv([S[0] + Math.cos(a) * rad, S[1] - rr * 0.35, S[2] + Math.sin(a) * rad]), radius: r4(rr), segments: 16, color: Math.abs(i) > 2 ? p.color : lighten(p.color, 0.1), material: 'gloss', rough: 0.05 });
      }
      let prev = null, peak = 0;
      for (let f = 0; f <= nf; f++) {
        const t = (D * f) / nf, i = Math.round(t / dt), [tx, tz] = out[Math.min(N, i)], nrm = norm([tx, 1, tz]), m = Math.hypot(tx, tz);
        peak = Math.max(peak, Math.atan(m) / DEG);
        const ax = cross([0, 1, 0], nrm), s = len(ax), qw = s > 1e-9 ? quatAxisAngle(ax, Math.asin(Math.min(1, s))) : [0, 0, 0, 1];
        const e = eulerOf(quatMul(quatInv(Qs[Math.min(N, i)]), qw));
        // the high side of the tipped surface is along -(tx, tz); the crest's lumps sit along +x, so turn it there
        const yaw = m > 1e-6 ? Math.atan2(tz, -tx) : 0, qc = quatMul(qw, quatAxisAngle([0, 1, 0], yaw)), ec = eulerOf(quatMul(quatInv(Qs[Math.min(N, i)]), qc));
        const room = Math.max(0, ctx.tail(cont)[1] - S[1] - R * m * 0.93) / (0.65 * cr); // never above the rim
        const hgt = m < Math.tan(1.5 * DEG) ? 0 : r4(Math.min(1.6, room, (0.9 * R * m) / cr)), sc = hgt > 0.02 ? [1, hgt, 1] : 0;
        if (prev == null) beats.push({ bone: surf, rotate: e, at: 0 }, { bone: crest, rotate: ec, scale: sc, at: 0 });
        else beats.push({ bone: surf, rotate: e, at: [prev, t], ease: 'linear' }, { bone: crest, rotate: ec, scale: sc, at: [prev, t], ease: 'linear' });
        prev = t;
      }
      // spray: at the strongest surges the crest throws a few drops up off the high wall, and they fall back in
      // (in the container's frame, so they ride it; none in flight at the loop point)
      const mag = out.map((x) => Math.hypot(x[0], x[1])), peaks = [], gapN = Math.round(0.3 / dt);
      for (let i = 2; i < N - 2; i++) if (mag[i] > 0.6 * maxT && mag[i] >= mag[i - 1] && mag[i] >= mag[i + 1] && mag[i] >= mag[i - 2] && mag[i] >= mag[i + 2] && !peaks.some((j) => Math.abs(j - i) < gapN)) peaks.push(i);
      peaks.sort((a, b) => mag[b] - mag[a]);
      const sprays = peaks.slice(0, 4).sort((a, b) => a - b), nd = 4, rd = Math.max(0.003, R * 0.045), drops = [];
      sprays.forEach((i, si) => {
        const [tx, tz] = out[i], m = mag[i], hW = norm([-tx, 0, -tz]), hL = quatRotate(quatInv(Qs[i]), hW), upL = quatRotate(quatInv(Qs[i]), [0, 1, 0]);
        for (let jd = 0; jd < nd; jd++) {
          if (!drops[jd]) { drops[jd] = drop(ctx, 'slosh_drop', S, rd, { color: p.color, parent: cont }); beats.push({ bone: drops[jd].d, scale: 0, at: 0 }); }
          const q = drops[jd], j = (a) => ctx.rand(`sl${a}${si}_${jd}`), side = norm(cross(upL, hL)), sw = 0.5 * j('s');
          const P0 = add(S, add(scale(norm(add(hL, scale(side, sw))), R * 0.8), scale(upL, R * m * 0.9 + rd)));
          const vu = Math.sqrt(2 * G * R * (0.35 + 0.25 * (j('h') + 1) / 2)), v = add(scale(upL, vu), add(scale(hL, -vu * 0.35), scale(side, vu * 0.15 * j('x'))));
          const T = (2 * vu) / G, t0 = i * dt + 0.02 * (j('t') + 1);
          if (t0 + T + 0.1 > D - 0.02) continue;
          launch(beats, q, S, { t: t0, P: P0, v, landY: P0[1] - 0.002, T, sz: 0.7 + 0.6 * (j('z') + 1) / 2 }, { stretch: 0.5, splat: false });
        }
      });
      ctx.note(`slosh: the surface tips up to ${peak.toFixed(0)} deg (natural slosh ${(w0 / (2 * Math.PI)).toFixed(2)} Hz)${sprays.length ? `; ${sprays.length} surges throw spray` : ''}`);
      return ctx.beats(beats);
    },
  },

  ooze: {
    summary: 'A blob of slime oozes along by itself: it reaches forward, pulls its back end in, wobbles like jelly, leaves a glistening trail, blinks its little eyes. Needs nothing from the rig: it makes the blob (creeps round a circle so it loops; path "line" crawls ahead once, "still" wobbles in place).',
    params: {
      at: { type: 'point', desc: 'Where it starts, on the floor (default: [0, floor, 0]).' },
      size: { type: 'number', default: 0.15, min: 0.01, desc: 'Blob radius, metres.' },
      path: { type: 'enum', enum: ['circle', 'line', 'still'], default: 'circle', desc: 'circle = creeps round and round (loops); line = crawls ahead (one-shot); still = wobbles in place.' },
      distance: { type: 'number', desc: 'circle: radius of its round (default 2.4x its size); line: how far it crawls (default 5x).' },
      eyes: { type: 'bool', default: true, desc: 'Two little eyes ride on top.' },
      trail: { type: 'bool', default: true, desc: 'It leaves a slime trail that fades.' },
      color: { type: 'color', default: '#7bd13a', desc: 'Slime colour (try #b04cff for grape, #ff7a3d for lava).' },
    },
    duration: 8,
    loop: true,
    example: { op: 'gesture', kind: 'ooze' },
    build(ctx, p) {
      const R = p.size * p.amount, B = p.at ? ctx.point(p.at) : [0, ctx.floor, 0], D = ctx.D, beats = [];
      const loop = p.path === 'line' ? false : ctx.loop;
      const pc0 = 0.8 / p.speed, { n, period: pc } = ctx.cycles(pc0);
      const dist = p.distance ?? (p.path === 'line' ? R * 5 : R * 2.4);
      // the path: position and heading after a fraction u of the loop
      const at = (u) => (p.path === 'circle' ? add(B, [dist * (1 - Math.cos(2 * Math.PI * u)), 0, dist * Math.sin(2 * Math.PI * u)]) : p.path === 'line' ? add(B, [0, 0, dist * u]) : B);
      const yaw = (u) => (p.path === 'circle' ? 360 * u : 0);
      const car = ctx.fxBone('ooze', { at: B, dir: [0, 0, 1], length: R });
      const body = ctx.fxBone('ooze_body', { parent: car, at: B, dir: [0, 1, 0], length: R * 0.6 });
      ctx.part(body, { name: 'ooze_body', kind: 'revolve', from: B, to: add(B, [0, R * 0.75, 0]), segments: 28, color: p.color, material: 'gloss', rough: 0.06, opacity: 0.9,
        profile: [[0, 0], [R, 0], [R * 1.02, R * 0.12], [R * 0.95, R * 0.3], [R * 0.78, R * 0.5], [R * 0.45, R * 0.68], [0, R * 0.75]] });
      const lite = lighten(p.color, 0.5), inner = [];
      for (let b = 0; b < 3; b++) {
        const q = add(B, [R * 0.35 * Math.cos(b * 2.1), R * (0.18 + 0.1 * b), R * 0.35 * Math.sin(b * 2.1)]);
        const ib = leaf(ctx, 'ooze_bubble', q, { kind: 'sphere', center: q, radius: R * (0.09 - 0.015 * b), segments: 10, color: lite, material: 'gloss', rough: 0.02 }, car);
        inner.push(ib);
        beats.push(loopWig(ctx, ib, { move: [R * 0.12, R * 0.08, R * 0.12], spread: 1.7, phase: b * 70 }, Math.max(1, Math.round(D / 1.6)) + b, loop));
      }
      const eyes = [];
      if (p.eyes) for (const sx of [1, -1]) {
        const e = add(B, [sx * R * 0.32, R * 0.62, R * 0.42]);
        const eb = ctx.fxBone(`ooze_eye${sx > 0 ? '.L' : '.R'}`, { parent: car, at: e, dir: [0, 1, 0], length: R * 0.2 });
        ctx.part(eb, { name: 'ooze_eye', kind: 'sphere', center: e, radius: R * 0.2, segments: 14, color: '#fbfbf2', material: 'gloss', rough: 0.1 });
        ctx.part(eb, { name: 'ooze_pupil', kind: 'sphere', center: add(e, [sx * R * 0.02, R * 0.03, R * 0.13]), radius: R * 0.1, segments: 10, color: '#111111', material: 'gloss' });
        eyes.push(eb);
      }
      const trails = [];
      const tLife = Math.min(D * 0.9, 3.2);
      let mt = Math.max(1, Math.ceil(tLife / pc)); while (n % mt && mt < n) mt++;
      if (p.trail && p.path !== 'still') for (let l = 0; l < mt; l++) {
        const g = [B[0], B[1] + 0.0008, B[2]];
        const tb = leaf(ctx, 'ooze_trail', g, { kind: 'revolve', from: g, to: add(g, [0, 0.002, 0]), segments: 18, color: p.color, material: 'gloss', rough: 0.03, opacity: 0.75, profile: [[0, 0], [R * 0.62, 0], [R * 0.58, 0.002], [0, 0.002]] });
        trails.push(tb); beats.push({ bone: tb, scale: 0, at: 0 });
      }
      const span = loop ? 3 : 1;
      for (let i = 0; i < n * span; i++) {
        const s = i * pc + 0.001, u0 = i / n, u1 = (i + 1) / n, P1 = at(loop ? u1 : Math.min(1, u1));
        // the body: reaches forward (stretch long and low), then pulls its back in (bunch up tall), then jiggles
        beats.push({ bone: body, scale: [0.9, 0.78, 1.38], at: [s, s + pc * 0.38], ease: 'out', note: 'reaches' });
        beats.push({ bone: body, move: [0, 0, R * 0.22], at: [s, s + pc * 0.38], ease: 'out' });
        beats.push({ bone: body, scale: [1.1, 1.18, 0.84], at: [s + pc * 0.38, s + pc * 0.7], ease: 'smooth', note: 'pulls its back end in' });
        beats.push({ bone: body, move: [0, 0, 0], at: [s + pc * 0.38, s + pc * 0.7] });
        beats.push({ bone: body, scale: [1, 1, 1], at: [s + pc * 0.7, s + pc * 0.98], ease: 'snap' });
        beats.push({ bone: body, wiggle: { scale: [0.05, 0.07, 0.05], hz: 6.5, decay: 5, spread: 1.2 }, at: [s + pc * 0.7, s + pc * 0.99] });
        if (p.path !== 'still') {
          beats.push({ bone: car, move: rv(sub(P1, B)), rotate: [0, r4(yaw(u1)), 0], at: [s + pc * 0.3, s + pc * 0.75], ease: 'smooth', note: 'the mass follows' });
          if (trails.length) {
            // each piece covers its whole step plus some overlap (one smear, not stepping stones); it is placed and
            // turned a moment before it shows (while it is still dried away), and dries before it is reused
            const tb = trails[i % mt], uu = loop ? (u0 + u1) / 2 : Math.min(1, (u0 + u1) / 2), P0 = at(uu), step = len(sub(at(u1), at(u0)));
            const end = Math.min(span * D, s + Math.max(0.5, mt * pc - 0.05)), f0 = Math.max(s + pc * 0.6, Math.min(s + 0.4, end - 0.05));
            beats.push({ bone: tb, move: rv(sub(P0, B)), rotate: [0, r4(yaw(uu)), 0], at: Math.max(0, s - 0.02) }, { bone: tb, scale: [1.05, 1, Math.max(1.1, step / (R * 1.24) + 0.3)], at: [s, s + pc * 0.6] });
            if (end > f0 + 0.02) beats.push({ bone: tb, scale: 0, at: [f0, end], ease: 'in', note: 'the trail dries' });
          }
        }
        // the eyes lag behind the reach, then bob forward past it (follow-through)
        for (const eb of eyes) {
          beats.push({ bone: eb, move: [0, -R * 0.08, -R * 0.1], at: [s, s + pc * 0.38], ease: 'out' });
          beats.push({ bone: eb, move: [0, R * 0.1, R * 0.06], at: [s + pc * 0.38, s + pc * 0.7] });
          beats.push({ bone: eb, move: [0, 0, 0], at: [s + pc * 0.7, s + pc * 0.98], ease: 'snap' });
        }
      }
      // a blink once a loop
      for (let L = 0; L < span; L++) for (const eb of eyes) { const tb = L * D + D * 0.62; beats.push({ bone: eb, scale: [1, 0.12, 1], at: [tb, tb + 0.06] }, { bone: eb, scale: [1, 1, 1], at: [tb + 0.06, tb + 0.16] }); }
      if (!loop) { ctx.loop = false; return ctx.beats(beats, { loop: false }); }
      return ctx.beats(beats, { wrap: true });
    },
  },

  shake_off: {
    summary: 'Shakes off water like a wet dog: a hunch, then the body shakes in a wave from the hips to the head (and tail), flinging droplets off in every direction, then a little head-shake to finish. Humanoids twist; animals roll along their spine.',
    params: {
      drops: { type: 'number', default: 55, min: 6, max: 90, desc: 'Droplets flung off.' },
      hz: { type: 'number', default: 6, min: 2, max: 12, desc: 'Shakes per second.' },
      size: { type: 'number', desc: 'Droplet radius, metres (default: 1.1% of the model height, at least 6 mm).' },
      color: { type: 'color', default: WATER, desc: 'Water colour (try #6b4a2a for a muddy dog).' },
    },
    duration: 2.6,
    loop: false,
    example: { op: 'gesture', kind: 'shake_off' },
    build(ctx, p) {
      const chain = ['hips', 'spine', 'chest', 'neck', 'head'].map((r) => ctx.find(r)).filter((b, i, a) => b && a.indexOf(b) === i);
      if (chain.length < 2) throw new Error(`gesture shake_off: needs a body chain (hips / spine / chest / neck / head by role); this rig has ${ctx.bones().slice(0, 20).join(', ')}`);
      const trunk = ctx.find('chest') || ctx.find('spine') || chain[0], upright = Math.abs(ctx.dir(trunk)[1]) > 0.5;
      const A = p.amount, u = ctx.D / 2.6, t0 = 0.55 * u, t1 = 1.75 * u, hz = p.hz * p.speed;
      const rot = (a) => (upright ? [0, a, 0] : [0, 0, a]);
      const body = [];
      const head = ctx.find('head'), chest = ctx.find('chest');
      if (upright) { if (chest) body.push({ bone: chest, rotate: [10 * A, 0, 0], at: [0.15 * u, t0], ease: 'anticipate', note: 'hunches' }); }
      if (head) body.push({ bone: head, rotate: [14 * A, 0, 0], at: [0.15 * u, t0], note: 'braces' });
      const legs = /leg|arm|thigh|shin|paw|foot/i;
      // standing on its own (no clip under it): the feet are pinned where they stand, every frame (two-bone IK), so
      // the body shakes on top of planted legs; over a clip the legs turn back against the whole roll above them
      const chains = ctx.baseClip ? [] : legChains(ctx), pinned = new Set(chains.flat());
      if (chains.length) { // brace: sink into the legs (bent knees can follow the shake; straight ones cannot reach)
        const legLen = Math.min(...chains.map(([U, L, E]) => len(sub(ctx.head(E), ctx.head(U))))), sink = legLen * (upright ? 0.04 : 0.09) * Math.min(1.5, A);
        body.push({ bone: chain[0], move: [0, -sink, 0], at: [0.12 * u, t0], ease: 'anticipate', note: 'sinks into its legs, braced' }, { bone: chain[0], move: [0, 0, 0], at: [t1, t1 + 0.45 * u], ease: 'snap' });
      }
      let ph = [0, 0]; // the summed wiggle of the chain so far, as a phasor (same hz: one combined sine)
      chain.forEach((b, i) => {
        const amp = (upright ? [6, 10, 14, 12, 18] : [6, 14, 9, 14, 20])[Math.min(4, i)] * A, phase = -i * 35;
        body.push({ bone: b, wiggle: { rotate: rot(amp), hz, phase, fade: 0.18 * u }, at: [t0, t1], note: i === 0 ? 'shakes from the hips up' : undefined });
        ph = [ph[0] + amp * Math.cos(phase * DEG), ph[1] + amp * Math.sin(phase * DEG)];
        const sum = Math.hypot(ph[0], ph[1]), sph = Math.atan2(ph[1], ph[0]) / DEG;
        for (const c of ctx.children(b)) if (!chain.includes(c) && !pinned.has(c) && legs.test(c) && (!upright || /leg|thigh|foot/i.test(c))) body.push({ bone: c, wiggle: { rotate: rot(-sum), hz, phase: sph, fade: 0.18 * u }, at: [t0, t1] });
      });
      const tails = ctx.findAll('tail_*').concat(ctx.findAll('tail')).filter((b, i, a) => a.indexOf(b) === i);
      tails.forEach((b, i) => body.push({ bone: b, wiggle: { rotate: [0, 18 * A, 0], hz, phase: -(chain.length + i) * 35, fade: 0.2 * u }, at: [t0, t1 + 0.1 * u] }));
      for (const e of [ctx.find('ear.L'), ctx.find('ear.R')]) if (e) body.push({ bone: e, wiggle: { rotate: [20 * A, 0, 10 * A], hz, phase: -150, fade: 0.15 * u }, at: [t0, t1 + 0.15 * u] });
      if (upright && chest) body.push({ bone: chest, back: true, at: [t1, t1 + 0.4 * u] });
      if (head) { body.push({ bone: head, back: true, at: [t1, t1 + 0.35 * u] }); body.push({ bone: head, wiggle: { rotate: [0, 9 * A, 4 * A], hz: 5, decay: 5 }, at: [t1 + 0.25 * u, Math.min(ctx.D, t1 + 0.85 * u)], note: 'a last little shake' }); }
      // the droplets: flung tangentially off the shaking body, the way it is swinging at that moment
      const W = probe(ctx, body), floor = ctx.floor, r = (p.size ?? Math.max(0.006, ctx.size * 0.011)), N = Math.round(p.drops);
      const beats = [...body, ...pinFeet(ctx, W, chains)];
      const qs = [], busy = [];
      const src = chain.filter((b) => b !== ctx.find('neck'));
      const ax = upright ? [0, 1, 0] : norm([ctx.dir(trunk)[0], 0, ctx.dir(trunk)[2]]);
      for (let i = 0; i < N; i++) {
        const t = t0 + 0.08 * u + ((t1 - t0 - 0.2 * u) * (i + 0.5 * (ctx.rand(`kt${i}`) + 1))) / N;
        const b = src[Math.floor(((ctx.rand(`kb${i}`) + 1) / 2) * src.length) % src.length], f = 0.2 + 0.6 * (ctx.rand(`kf${i}`) + 1) / 2;
        const Wt = W(t), base = ctx.at(Wt, `${b}@${f.toFixed(2)}`);
        const ang = (ctx.rand(`ka${i}`) + 1) * Math.PI, [e1, e2] = (() => { const pf = norm(cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])); return [pf, cross(ax, pf)]; })();
        const radial = norm(add(scale(e1, Math.cos(ang)), scale(e2, Math.sin(ang))));
        const rb = (b === head ? 0.08 : 0.12) * ctx.size * (upright ? 0.9 : 0.6);
        const P = add(base, scale(radial, rb)), swing = Math.cos(2 * Math.PI * hz * (t - t0)) >= 0 ? 1 : -1;
        const tang = scale(cross(ax, radial), swing), sp = (1.1 + 1.1 * (ctx.rand(`kv${i}`) + 1) / 2) * Math.sqrt(A);
        const v = add(add(scale(tang, sp), scale(radial, sp * 0.45)), [0, 0.9 + 0.6 * (ctx.rand(`ku${i}`) + 1) / 2, 0]);
        const T = flightTime(v[1], P[1], floor + r * 0.3);
        if (!(T > 0) || t + T + 0.15 > ctx.D) continue;
        let li = busy.findIndex((x) => x <= t);
        if (li < 0) { const q = drop(ctx, 'shake_drop', P, r, { color: p.color, segments: 8 }); qs.push({ q, bind: P }); busy.push(0); li = qs.length - 1; beats.push({ bone: q.d, scale: 0, at: 0 }); }
        busy[li] = launch(beats, qs[li].q, qs[li].bind, { t, P, v, landY: floor + r * 0.3, T, sz: 0.6 + 0.8 * (ctx.rand(`kz${i}`) + 1) / 2 }, { stretch: 0.9 });
      }
      return ctx.beats(beats);
    },
  },

  soaked: {
    summary: 'Dripping wet: drops gather and fall from every low point of the body at once, each at its own pace (fingertips, elbows, nose, chin, crotch, knees, tail tip, ear tips, an animal\'s belly...), splatting on the floor or on the body below. into:"walk" also leaves wet footprints that dry.',
    params: {
      points: { type: 'array', desc: 'Where it drips from, as joint refs (default: the low points of the body, found by role).' },
      every: { type: 'number', min: 0.2, desc: 'Average seconds between drops at each point (default: so about 5 drops are falling at once).' },
      size: { type: 'number', desc: 'Drop radius, metres (default: 1.1% of the model height, at least 5 mm).' },
      floor: { type: 'number', desc: 'Height where the drops land (default: the lowest bone, or 0).' },
      prints: { type: 'bool', default: true, desc: 'With into a walk: a dark wet shoe print under each footfall, drying away (on a walk in place they trail away behind).' },
      beads: { type: 'bool', default: true, desc: 'Beads of water all over the skin, so the body itself looks wet in a still.' },
      color: { type: 'color', default: WATER, desc: 'Drop colour (try #6b4a2a for mud, #7bd13a for slime).' },
    },
    duration: (p, ctx) => { let life = 0.9; try { life = Math.sqrt((2 * Math.max(0.1, ctx.size * 0.9)) / G) + 0.45; } catch { /* default */ } return p.speed * Math.max(2.4 / p.speed, life * 1.1); },
    example: { op: 'gesture', kind: 'soaked', into: 'walk' },
    build(ctx, p) {
      let pts = p.points;
      if (!pts) {
        pts = [];
        const head = ctx.find('head'), H = ctx.size, off = (b, at, o) => ({ at: `${b}.${at}`, offset: rv(o) });
        for (const h of ['hand.L', 'hand.R']) { const b = ctx.find(h); if (b && Math.abs(ctx.dir(b)[1]) > 0.2 && !/arm|leg|paw/i.test(b)) pts.push(`${b}.tail`); }
        // elbows: the underside of the elbow joint of a hanging arm
        for (const s of ['L', 'R']) { const la = ctx.find(`lowerArm.${s}`); if (la && ctx.bone(la).parent && Math.abs(ctx.dir(la)[1]) > 0.3 && ctx.find(`hand.${s}`) !== la && ctx.head(la)[1] - ctx.floor > H * 0.4) pts.push(off(la, 'head', [0, -H * 0.022, 0])); }
        if (head) {
          const g = headGeo(ctx, head), up = Math.abs(ctx.dir(head)[1]) > 0.7;
          pts.push({ at: `${head}.head`, offset: rv(sub(up ? g.at(-62, 0) : g.at(-55, 10), ctx.head(head))) }); // the chin
          if (up) pts.push({ at: `${head}.head`, offset: rv(sub(g.at(-14, 0, g.size * 0.08), ctx.head(head))) }); // the nose tip
        }
        // a person: the crotch and the fronts of the knees
        const hips = ctx.find('hips'), legL = ctx.find('upperLeg.L');
        if (hips && legL && Math.abs(ctx.dir(legL)[1]) > 0.7) {
          const sh = (ctx.state.shapes || []).find((x) => x.bone === hips && x.radii && x.center != null);
          if (sh) { try { const c = ctx.point(sh.center); pts.push({ at: `${hips}.head`, offset: rv(sub([c[0], c[1] - sh.radii[1] * 0.92, c[2]], ctx.head(hips))) }); } catch { /* no centre */ } }
          for (const s of ['L', 'R']) { const ll = ctx.find(`lowerLeg.${s}`); if (ll && ll !== ctx.find(`foot.${s}`)) pts.push(off(ll, 'head', [0, -H * 0.01, H * 0.03])); }
        }
        const tails = ctx.findAll('tail_*').filter((b) => !ctx.children(b).some((c) => /^tail/.test(c)));
        if (tails.length) pts.push(`${tails.at(-1)}.tail`);
        for (const e of ['ear.L', 'ear.R']) { const b = ctx.find(e); if (b && b !== head) pts.push(`${b}@0.9`); }
        const trunk = ctx.find('chest');
        if (trunk && Math.abs(ctx.dir(trunk)[1]) < 0.5) { pts.push({ at: `${trunk}.mid`, offset: [0, -ctx.size * 0.12, 0] }); const sp = ctx.find('spine'); if (sp && sp !== trunk) pts.push({ at: `${sp}.mid`, offset: [0, -ctx.size * 0.11, 0] }); }
        const minH = Math.max(0.05, ctx.size * 0.12);
        pts = pts.filter((q) => ctx.point(q)[1] - ctx.floor > minH); // not a paw on the ground
        if (!pts.length) throw new Error('gesture soaked: found nothing to drip from (hands, head, tail, ears); give points, e.g. ["arm.tail", "nose.tail"]');
      }
      const r = (p.size ?? Math.max(0.005, ctx.size * 0.011)) * Math.sqrt(p.amount), floor = p.floor ?? ctx.floor, beats = [];
      // the pace: about 9 drops in flight at once over all the points (fewer points drip faster), wetter with amount
      const fall = Math.sqrt((2 * Math.max(0.1, ctx.size * 0.6)) / G) + 0.45, every = p.every ?? Math.max(0.3, Math.min(1.6, (pts.length * fall) / (9 * Math.max(0.3, p.amount))));
      const prims = bodyPrims(ctx), mine = (q) => { const b = ctx.refBone(q); const s = new Set(b ? [b] : []); for (let x = b && ctx.bone(b).parent; x; x = ctx.bone(x).parent) if (s.size < 3) s.add(x); else break; return s; };
      pts.forEach((pt, i) => {
        const ev = (every * (0.75 + 0.5 * (ctx.rand(`we${i}`) + 1) / 2)) / p.speed, P = ctx.point(pt);
        // a chin over a chest: the drop lands on the chest, not through it (a body below stands in for the floor)
        const hit = p.floor == null ? surfaceBelow(ctx, P[0], P[1] - r * 2, P[2], mine(pt), prims) : null, fl = hit != null && hit > floor + 0.03 && P[1] - hit > r * 4 ? hit + r * 0.2 : floor;
        dripStream(ctx, beats, pt, { every: ev, r: r * (0.85 + 0.3 * (ctx.rand(`wr${i}`) + 1) / 2), floor: fl, color: p.color, ripple: false, phase: (ctx.rand(`wp${i}`) + 1) / 2 * 0.6, tag: 'soaked' });
      });
      // beads of water all over the skin (half sunk domes on fx bones riding each body bone), so it looks wet in a still
      if (p.beads && p.amount > 0) {
        const rb = Math.max(0.003, ctx.size * 0.0042), skinPrims = prims.filter((q) => (q.kind === 'ell' || q.kind === 'seg') && !/foot|toe|shoe|paw|hoof/i.test(q.bone));
        const area = (q) => (q.kind === 'ell' ? 4 * Math.PI * (((q.R[0] * q.R[1]) ** 1.6 + (q.R[0] * q.R[2]) ** 1.6 + (q.R[1] * q.R[2]) ** 1.6) / 3) ** (1 / 1.6) : 2 * Math.PI * ((q.ra + q.rb) / 2) * len(sub(q.b, q.a)));
        const total = skinPrims.reduce((s2, q) => s2 + area(q), 0), want = Math.round(200 * Math.min(1.6, Math.sqrt(p.amount))), wetC = lighten(p.color, 0.3), host = new Map();
        let nb = 0;
        skinPrims.forEach((q, qi) => {
          const n = Math.max(1, Math.round((want * area(q)) / Math.max(1e-9, total)));
          for (let i = 0; i < n; i++) {
            const j = (a) => ctx.rand(`bd${a}${qi}_${i}`);
            let P, nrm;
            if (q.kind === 'ell') { const u = norm([j('x'), j('y') * 0.9, j('z')]); P = add(q.C, [q.R[0] * u[0], q.R[1] * u[1], q.R[2] * u[2]]); nrm = norm([u[0] / q.R[0], u[1] / q.R[1], u[2] / q.R[2]]); }
            else { const ax = norm(sub(q.b, q.a)), e1 = norm(cross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(ax, e1), tt = 0.15 + 0.7 * (j('t') + 1) / 2, a = Math.PI * j('a'), rr = q.ra + (q.rb - q.ra) * tt; nrm = add(scale(e1, Math.cos(a)), scale(e2, Math.sin(a))); P = add(add(q.a, scale(sub(q.b, q.a), tt)), scale(nrm, rr)); }
            if (P[1] - floor < ctx.size * 0.06) continue;
            if (!host.has(q.bone)) host.set(q.bone, ctx.fxBone('soaked_wet', { parent: q.bone, at: ctx.head(q.bone), dir: ctx.dir(q.bone), length: Math.max(0.01, ctx.length(q.bone) * 0.2) }));
            const s2 = rb * (0.6 + 0.8 * (j('s') + 1) / 2), Cb = add(P, scale(nrm, -s2 * 0.15));
            ctx.part(host.get(q.bone), { name: 'soaked_bead', kind: 'sphere', center: rv(Cb), radius: r4(s2), segments: 8, color: wetC, material: 'gloss', rough: 0.02, opacity: 0.88 });
            // every third one is a rivulet: a thin glossy trail running down the skin above its bead
            const dn = sub([0, -1, 0], scale(nrm, -nrm[1])); // straight down, along the surface
            if (i % 3 === 0 && len(dn) > 0.3) { const up = scale(norm(dn), -s2 * (3 + 3 * (j('l') + 1) / 2)); ctx.part(host.get(q.bone), { name: 'soaked_trail', kind: 'cone', from: rv(Cb), to: rv(add(Cb, up)), radius: r4(s2 * 0.75), tipRadius: r4(s2 * 0.2), segments: 6, color: wetC, material: 'gloss', rough: 0.02, opacity: 0.8 }); }
            nb++;
          }
        });
        if (nb) ctx.note(`soaked: ${nb} beads of water on the skin (beads:false for none)`);
      }
      // wet footprints: a dark shoe print (sole and heel) under each footfall, drying away before the foot comes
      // round again; on a walk in place the ground slides back under the stance foot, so the print stays under the
      // shoe while it stands and then trails away behind
      if (p.prints && ctx.baseClip) {
        const wet = lighten(p.color, -0.86), edge = lighten(p.color, -0.4); // dark and wet, with a faint wet sheen at its rim
        for (const f of feetOf(ctx)) {
          const st = stances(ctx, ctx.baseClip, f);
          if (!st.length) continue;
          const fl = ctx.length(f), life = Math.min(1.8, ctx.D * 0.95 - 0.04), hh = 0.0008;
          const disc = (C, rr) => ({ kind: 'revolve', from: rv(C), to: rv([C[0], C[1] + hh, C[2]]), profile: [[0, 0], [r4(rr), 0], [r4(rr * 0.85), hh], [0, hh]], segments: 20, color: wet, material: 'gloss', rough: 0.25, opacity: 0.85 });
          const rim = (C, rr) => ({ ...ringSpec([C[0], C[1] + hh * 0.6, C[2]], r4(rr * 1.04), edge, 'gloss', 0.86), opacity: 0.6 });
          const spots = st.map(() => {
            const g0 = [ctx.tail(f)[0], floor + 0.0008, ctx.tail(f)[2]], b = ctx.fxBone('soaked_print', { parent: null, at: g0, dir: [0, 1, 0], length: 0.02 });
            ctx.part(b, { name: 'soaked_print', ...disc([g0[0], g0[1], g0[2] + fl * 0.17], fl * 0.34) }); // the ball of the foot
            ctx.part(b, { name: 'soaked_print_heel', ...disc([g0[0], g0[1] + 0.0001, g0[2] - fl * 0.28], fl * 0.24) });
            ctx.part(b, { name: 'soaked_print_rim', ...rim([g0[0], g0[1], g0[2] + fl * 0.17], fl * 0.34) });
            ctx.part(b, { name: 'soaked_print_rim', ...rim([g0[0], g0[1] + 0.0001, g0[2] - fl * 0.28], fl * 0.24) });
            beats.push({ bone: b, scale: 0, at: 0 });
            return { b, g0 };
          });
          for (let L = 0; L < 3; L++) st.forEach((c, k) => {
            const t = c.t + L * ctx.D + 0.002, S = spots[k], C = [c.P[0] - c.fwd[0] * fl * 0.12, floor + 0.0008, c.P[2] - c.fwd[2] * fl * 0.12], yaw = r4(c.yaw);
            // placed (unseen) more than a bake frame before it shows, so no frame blends the jump while it is visible
            beats.push({ bone: S.b, move: rv(sub(C, S.g0)), rotate: [0, yaw, 0], at: Math.max(0, t - 0.036) });
            if (len(c.v) > 0) beats.push({ bone: S.b, move: rv(sub(add(C, scale(c.v, life)), S.g0)), at: [t, t + life], ease: 'linear', note: 'the print trails away behind (walk in place)' });
            beats.push({ bone: S.b, scale: [0.72, 1, 1], at: [t, t + 0.05], ease: 'out', note: 'a wet shoe print' });
            beats.push({ bone: S.b, scale: [0.6, 1, 0.92], at: [t + 0.05, t + life * 0.8], ease: 'linear', note: 'dries' });
            beats.push({ bone: S.b, scale: 0, at: [t + life * 0.8, t + life], ease: 'in' });
          });
        }
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  snot_bubble: {
    summary: 'A goblin snot bubble: a glossy bubble swells out of one nostril with every breath out and shrinks back a bit with every breath in, bigger each time, sags and wobbles, strains... then POPS in a little spray and the head jerks back in a sniff. Loops; rides the head (into:"idle").',
    params: {
      head: { type: 'string', desc: 'Head bone (default: by role).' },
      side: { type: 'enum', enum: ['L', 'R'], default: 'L', desc: 'Which nostril.' },
      breaths: { type: 'number', default: 3, min: 1, max: 6, desc: 'Breaths before it pops (each one bigger).' },
      size: { type: 'number', desc: 'Its biggest radius, metres (default: 40% of the head\'s size).' },
      color: { type: 'color', default: '#c9e88c', desc: 'Snot colour (try #e0f0ff for a clear one, #9be05a for goblin green).' },
    },
    duration: (p) => p.breaths * 0.95 + 1.2,
    example: { op: 'gesture', kind: 'snot_bubble', into: 'idle' },
    build(ctx, p) {
      const head = p.head ? needBone(ctx, 'head', p.head) : ctx.need('head bone (give head)', 'head');
      const g = headGeo(ctx, head), sd = p.side === 'L' ? 1 : -1, A = p.amount, D = ctx.D;
      // the nostril: low on the face of an upright head; on an animal, the top of the muzzle's tip (the jaw bone's end)
      let P = g.at(-14, 9 * sd, g.size * 0.02), out = norm(add(scale(g.fwd, 0.78), add(scale(g.up, -0.45), scale(g.side, 0.18 * sd))));
      const jaw = ctx.find('jaw');
      if (jaw && jaw !== head && Math.abs(ctx.dir(head)[1]) < 0.7) {
        const m = bodyPrims(ctx).find((q) => q.bone === jaw && q.kind === 'seg'), rm = m ? m.rb : ctx.length(jaw) * 0.15;
        P = add(ctx.tail(jaw), add([0, rm * 0.75, 0], add(scale(g.side, rm * 0.4 * sd), scale(g.fwd, -rm * 0.2))));
        out = norm(add(scale(g.fwd, 0.85), add(scale(g.up, -0.25), scale(g.side, 0.2 * sd))));
      }
      const R = (p.size ?? g.size * 0.4) * A;
      const b = ctx.fxBone('snot_bubble', { parent: head, at: P, dir: out, length: R });
      const C = add(P, scale(out, R * 0.9));
      ctx.part(b, { name: 'snot_bubble', kind: 'sphere', center: rv(C), radius: r4(R), segments: 20, color: p.color, material: 'gloss', rough: 0.02, opacity: 0.55 });
      ctx.part(b, { name: 'snot_glint', kind: 'sphere', center: rv(add(C, add(scale(g.up, R * 0.5), add(scale(g.side, -R * 0.3 * sd), scale(out, R * 0.45))))), radius: r4(R * 0.17), segments: 10, color: '#ffffff', material: 'gloss', emissive: 'self', glow: 0.5 });
      // a wet glisten at the nostril
      ctx.part(b, { name: 'snot_rim', kind: 'sphere', center: rv(add(P, scale(out, R * 0.06))), radius: r4(R * 0.16), segments: 10, color: p.color, material: 'gloss', rough: 0.03 });
      // breaths: each breath out swells it (ease out), each breath in pulls it back a little; it sags as it grows
      const Tp = D - Math.min(1.2, D * 0.25), n = Math.max(1, Math.min(Math.round(p.breaths), Math.floor(Tp / 0.55))), bp = Tp / n;
      if (n < Math.round(p.breaths)) ctx.note(`snot_bubble: ${n} breath${n > 1 ? 's' : ''} fit the ${D.toFixed(2)} s clip`);
      const beats = [{ bone: b, scale: 0, at: 0 }];
      for (let k = 0; k < n; k++) {
        const t = k * bp + 0.001, gk = 0.3 + 0.7 * ((k + 1) / n) ** 1.2, prev = k ? 0.3 + 0.7 * (k / n) ** 1.2 : 0.15;
        beats.push({ bone: b, scale: rv([gk * 0.97, gk * 1.04, gk]), at: [t, t + bp * 0.55], ease: 'out', note: k === n - 1 ? 'the last breath out: biggest' : 'breath out: it swells' });
        beats.push({ bone: b, rotate: [r4(14 * gk), 0, 0], at: [t, t + bp * 0.6], note: 'sags with its weight' });
        if (k < n - 1) beats.push({ bone: b, scale: rv([Math.max(prev, gk * 0.6), Math.max(prev, gk * 0.6), Math.max(prev, gk * 0.6)]), at: [t + bp * 0.58, t + bp * 0.98], ease: 'smooth', note: 'breath in: it shrinks back a bit' });
        beats.push({ bone: b, wiggle: { scale: [0.05, 0.08, 0.05], hz: 5.5 + k, decay: 3, fade: 0.06 }, at: [t + bp * 0.4, t + bp * 0.98] });
      }
      // the strain: it trembles at its biggest, swells a last touch, and pops
      const tS = Tp - Math.min(0.3, bp * 0.4);
      beats.push({ bone: b, wiggle: { scale: [0.04, 0.05, 0.04], hz: 13, grow: 6, fade: 0.04 }, at: [tS, Tp] });
      beats.push({ bone: b, scale: [1.1, 1.12, 1.1], at: [tS, Tp], ease: 'in', note: 'strains' });
      beats.push({ bone: b, scale: [1.35, 1.3, 1.35], at: [Tp, Tp + 0.03], ease: 'out', note: 'POP' });
      beats.push({ bone: b, scale: 0, at: [Tp + 0.03, Tp + 0.06] });
      beats.push({ bone: b, rotate: [0, 0, 0], at: Tp + 0.07 });
      // the sniff: the head jerks back and up as it pops, then settles
      const body = [
        { bone: head, rotate: [r4(4 * A), 0, 0], at: [tS, Tp], note: 'leans in as it strains' },
        { bone: head, rotate: [r4(-9 * A), 0, 0], at: [Tp + 0.02, Tp + 0.13], ease: 'out', note: 'SNIFF' },
        { bone: head, back: true, at: [Tp + 0.2, Math.min(D, Tp + 0.75)], ease: 'snap' },
      ];
      // the spray: little droplets fly off the bubble's skin as it bursts (from where the head really is then)
      const W = probe(ctx, body), ref = { at: `${head}.head`, offset: rv(sub(C, ctx.head(head))) }, floor = ctx.floor;
      const r = Math.max(0.002, R * 0.12), qs = [];
      for (let i = 0; i < 7; i++) {
        const t = Tp + 0.02, Wt = W(t), Q = Wt.get(head).q, c = ctx.at(Wt, ref), a = (2 * Math.PI * i) / 7 + ctx.rand(`sa${i}`) * 0.4;
        const dir = norm(add(scale(quatRotate(Q, g.side), Math.cos(a)), add(scale(quatRotate(Q, g.up), Math.sin(a)), scale(quatRotate(Q, out), 0.6))));
        const P0 = add(c, scale(dir, R * 1.1)), v = add(scale(dir, 0.7 + 0.5 * (ctx.rand(`sv${i}`) + 1) / 2), [0, 0.4, 0]);
        const T = flightTime(v[1], P0[1], floor + r * 0.3);
        if (t + T + 0.16 > D) continue;
        const q = drop(ctx, 'snot_drop', P0, r, { color: p.color, segments: 8 });
        qs.push(q); beats.push({ bone: q.d, scale: 0, at: 0 });
        launch(beats, q, P0, { t, P: P0, v, landY: floor + r * 0.3, T, sz: 0.7 + 0.6 * (ctx.rand(`sz${i}`) + 1) / 2 }, { stretch: 0.6, grow: 0.015 });
      }
      return ctx.beats([...body, ...beats]);
    },
  },

  tears: {
    summary: 'Crying: tears well up on the lower eyelids, spill over and run down the wet cheeks, gather at the jaw and drip off, while the head hangs and the chest hitches in little sobs. mode "waterfall": anime gushing streams arc out of both eyes into puddles.',
    params: {
      head: { type: 'string', desc: 'Head bone (default: by role).' },
      mode: { type: 'enum', enum: ['tears', 'waterfall'], default: 'tears', desc: 'tears = real tears down the cheeks; waterfall = comic streams gushing from the eyes.' },
      every: { type: 'number', default: 0.8, min: 0.25, desc: 'tears: seconds between tears from each eye.' },
      sob: { type: 'bool', default: true, desc: 'The head hangs and the chest hitches.' },
      size: { type: 'number', desc: 'Tear radius, metres (default: from the head size).' },
      color: { type: 'color', default: '#bfe8ff', desc: 'Tear colour.' },
    },
    duration: 3.2,
    example: { op: 'gesture', kind: 'tears', into: 'idle' },
    build(ctx, p) {
      const head = p.head ? needBone(ctx, 'head', p.head) : ctx.need('head bone (give head)', 'head');
      const g = headGeo(ctx, head), A = p.amount, D = ctx.D, beats = [], body = [];
      // the eyes (from the eye shapes, else a guess), as latitude / longitude on the head
      const eyeShapes = (ctx.state.shapes || []).filter((x) => x.bone === head && /eye/i.test(x.id || x.name || '') && x.center != null);
      let eyes = eyeShapes.map((x) => { try { const c = sub(ctx.point(x.center), g.C); return { lon: Math.atan2(dot(c, g.side), dot(c, g.fwd)) / DEG, lat: Math.atan2(dot(c, g.up) / g.b, Math.hypot(dot(c, g.side) / g.a, dot(c, g.fwd) / g.c)) / DEG, r: x.radius ?? g.size * 0.12 }; } catch { return null; } }).filter(Boolean);
      if (!eyes.length) eyes = [{ lon: 22, lat: 5, r: g.size * 0.12 }, { lon: -22, lat: 5, r: g.size * 0.12 }];
      // the sob: the head hangs (held all loop, so the loop closes) and the chest hitches in quick catches
      if (p.sob) {
        body.push({ bone: head, rotate: [r4(9 * A), 0, 0], at: 0, note: 'hangs its head' });
        const chest = ctx.find('chest'), nh = Math.max(2, Math.round(D / 0.55));
        if (chest && chest !== head && Math.abs(ctx.dir(chest)[1]) > 0.5) for (let i = 0; i < nh; i++) {
          if (ctx.rand(`hs${i}`) < -0.6) continue; // a breath now and then without a catch
          const t = ((i + 0.5 + 0.25 * ctx.rand(`ht${i}`)) * D) / nh, a = (2.2 + 1.2 * (ctx.rand(`ha${i}`) + 1) / 2) * A;
          if (t + 0.4 > D) continue;
          body.push({ bone: chest, rotate: [r4(-a), 0, 0], at: [t, t + 0.07], ease: 'out', note: i ? undefined : 'a sob catches' });
          body.push({ bone: chest, back: true, at: [t + 0.07, t + 0.38] });
          body.push({ bone: head, rotate: [r4(9 * A - a * 1.2), 0, 0], at: [t + 0.01, t + 0.09], ease: 'out' }, { bone: head, rotate: [r4(9 * A), 0, 0], at: [t + 0.09, t + 0.4] });
        }
      }
      const r = (p.size ?? Math.max(0.003, g.size * 0.075)) * Math.sqrt(A), floor = ctx.floor;
      if (p.mode === 'waterfall') {
        // two comic streams: drops leave the lower lids forward and a little up, arc down and splat into puddles
        const W = probe(ctx, body), vMag = Math.max(0.7, Math.min(1.5, Math.sqrt(G * Math.max(0.2, g.C[1] - floor)) * 0.33)) * Math.sqrt(A);
        const life = flightTime(vMag * 0.45, g.C[1] - floor + 0.1, 0) + 0.16;
        const pl = pool(ctx, 0.03 / p.speed, life, 26), rS = r * 1.5;
        eyes.slice(0, 2).forEach((e, ei) => {
          const off = rv(sub(g.at(e.lat - 4, e.lon * 1.05, e.r * 0.6), ctx.head(head))), ref = { at: `${head}.head`, offset: off }, P0 = ctx.point(ref);
          const dirL = norm(add(scale(g.fwd, 0.85), add(scale(g.up, 0.45), scale(g.side, Math.sign(e.lon) * 0.28))));
          const lanes = [], lands = [];
          // the gush itself: a standing glossy arc on the head (it hangs from the eye as the head sobs), drops along it
          const tube = arcTube(ctx, 'tears_gush', P0, scale(norm(dirL), vMag), { landY: floor + 0.002, r0: rS * 1.8, color: p.color, parent: head, opacity: 0.8 });
          beats.push(loopWig(ctx, tube.bone, { scale: [0.08, 0.03, 0.08], phase: ei * 60 }, Math.max(1, Math.round(D * 3)) + ei));
          for (let l = 0; l < pl.lanes; l++) { const q = drop(ctx, 'tears_stream', P0, rS, { color: lighten(p.color, 0.3), segments: 8 }); lanes.push(q); beats.push({ bone: q.d, scale: 0, at: 0 }); }
          pl.starts.forEach((s0, i) => {
            const k = i % pl.n, q = lanes[i % pl.lanes], t = s0 + 0.001, Wt = W(t % D), Q = Wt.get(head).q, P = ctx.at(Wt, ref);
            const gush = 1 + 0.12 * Math.sin((2 * Math.PI * Math.max(1, Math.round(D / 0.6)) * t) / D);
            const v = scale(norm(add(quatRotate(Q, dirL), [ctx.rand(`wx${ei}${k}`) * 0.03, ctx.rand(`wy${ei}${k}`) * 0.03, ctx.rand(`wz${ei}${k}`) * 0.03])), vMag * gush);
            const T = flightTime(v[1], P[1], floor + r * 0.3);
            if (i < pl.n) lands.push(add(P, [v[0] * T, 0, v[2] * T]));
            launch(beats, q, P0, { t, P, v, landY: floor + r * 0.3, T, sz: 0.85 + 0.3 * (ctx.rand(`wsz${ei}${k}`) + 1) / 2 }, { stretch: 1.2 });
          });
          const c = scale(lands.reduce((a, b2) => add(a, b2), [0, 0, 0]), 1 / lands.length), spread = Math.max(...lands.map((q) => Math.hypot(q[0] - c[0], q[2] - c[2])));
          const Cp = [c[0], floor + 0.0006, c[2]], pud = leaf(ctx, 'tears_puddle', Cp, puddleSpec(Cp, spread + Math.max(0.05, g.size * 0.9), p.color));
          beats.push(loopWig(ctx, pud, { scale: [0.05, 0, 0.06], phase: ei * 70 }, 2 * Math.max(1, Math.round(D / 0.6)) + ei));
        });
        return ctx.beats([...body, ...beats], { wrap: true });
      }
      // real tears: each eye's tears well on the lower lid, spill, run down the cheek and drip off the jaw. The
      // cheeks are wet (a thin glossy streak down each, shimmering) and every tear rides the head
      const lifeFull = 1.9 / Math.sqrt(p.speed), life = Math.min(lifeFull, D * 0.9), u = life / 1.9;
      const pl = pool(ctx, p.every / p.speed, life, 8);
      eyes.slice(0, 2).forEach((e, ei) => {
        const s = Math.sign(e.lon) || 1, lo = Math.abs(e.lon) + 4;
        const path = [g.at(e.lat - 11, s * lo, r * 0.3), g.at(e.lat - 26, s * (lo + 5), r * 0.3), g.at(-38, s * (lo + 6), r * 0.3), g.at(-58, s * (lo + 2), r * 0.3)];
        // the wet streak: thin glossy cones along the path, on one leaf (shimmers)
        const st = ctx.fxBone('tears_streak', { parent: head, at: path[0], dir: [0, -1, 0], length: r });
        for (let i = 0; i + 1 < path.length; i++) ctx.part(st, { name: 'tears_streak', kind: 'cone', from: rv(path[i]), to: rv(path[i + 1]), radius: r4(r * (0.42 - 0.05 * i)), tipRadius: r4(r * (0.37 - 0.05 * i)), segments: 8, color: p.color, material: 'gloss', rough: 0.02, opacity: 0.45 });
        beats.push(loopWig(ctx, st, { scale: [0.06, 0.01, 0.06], phase: ei * 90 }, Math.max(1, Math.round(D * 1.3)) + ei));
        const lanes = [];
        for (let l = 0; l < pl.lanes; l++) { const b = ctx.fxBone('tear', { parent: head, at: path[0], dir: [0, 1, 0], length: r * 2 }); ctx.part(b, { name: 'tear', kind: 'sphere', center: rv(path[0]), radius: r4(r), segments: 12, color: p.color, material: 'gloss', rough: 0.02, opacity: 0.85 }); lanes.push(b); beats.push({ bone: b, scale: 0, at: 0 }); }
        const rel = (q) => rv(sub(q, path[0]));
        pl.starts.forEach((s0, i) => {
          const k = i % pl.n, b = lanes[i % pl.lanes], j = (a) => ctx.rand(`${a}${ei}_${k}`), sz = 0.75 + 0.5 * (j('z') + 1) / 2;
          const t = s0 + (k ? j('t') * pl.period * 0.3 : 0) + ei * pl.period * 0.45 + 0.001;
          beats.push({ bone: b, move: [0, 0, 0], at: t });
          beats.push({ bone: b, scale: [sz * 1.1, sz * 0.75, sz * 1.1], at: [t, t + 0.45 * u], ease: 'out', note: 'wells on the lid' });
          beats.push({ bone: b, wiggle: { scale: [0.07, 0.1, 0.07], hz: 7, decay: 4 }, at: [t + 0.3 * u, t + 0.6 * u] });
          beats.push({ bone: b, scale: [sz * 0.8, sz * 1.3, sz * 0.8], at: [t + 0.55 * u, t + 0.75 * u], note: 'spills over' });
          beats.push({ bone: b, move: rel(path[1]), at: [t + 0.55 * u, t + 0.9 * u], ease: 'in' });
          beats.push({ bone: b, move: rel(path[2]), at: [t + 0.9 * u, t + 1.15 * u], ease: 'linear', note: 'runs down the cheek' });
          beats.push({ bone: b, move: rel(path[3]), at: [t + 1.15 * u, t + 1.4 * u], ease: 'out', note: 'gathers at the jaw' });
          beats.push({ bone: b, scale: [sz * 0.9, sz * 1.45, sz * 0.9], at: [t + 1.3 * u, t + 1.55 * u] });
          beats.push({ bone: b, by: rv(add(scale(g.fwd, r * 1.5), [0, -Math.max(0.12, g.size * 2.5), 0])), at: [t + 1.55 * u, t + 1.82 * u], ease: 'in', note: 'drips off' });
          beats.push({ bone: b, scale: 0, at: [t + 1.75 * u, t + 1.83 * u] });
          beats.push({ bone: b, move: [0, 0, 0], at: t + 1.87 * u });
        });
      });
      return ctx.beats([...body, ...beats], { wrap: true });
    },
  },

  geyser: {
    summary: 'A geyser that needs no rig: a steaming pool burbles quietly, the ground rumbles, a couple of false spurts, then a tall column of water ERUPTS (snaps up past its height and settles, shimmering), rains back down in an umbrella of drops and splashes while steam billows, collapses, and the pool settles again. Loops.',
    params: {
      at: { type: 'point', desc: 'Where the vent is, on the ground (default: [0, floor, 0]).' },
      height: { type: 'number', min: 0.1, desc: 'How high it erupts, metres (default: 1.6 m; next to a model, 85% of its height).' },
      color: { type: 'color', default: WATER, desc: 'Water colour (try #b8e05a for a toxic one, #ff8a3d for lava).' },
      steamColor: { type: 'color', default: '#f2f5f8', desc: 'Steam colour.' },
    },
    duration: 6,
    example: { op: 'gesture', kind: 'geyser' },
    build(ctx, p) {
      const B = p.at != null ? ctx.point(p.at) : [0, ctx.floor, 0], D = ctx.D, u = D / 6, beats = [];
      const rigged = ctx.state.bones.some((b) => !b.fx && !b.control);
      const Hc = (p.height ?? (rigged ? Math.max(0.8, ctx.size * 0.85) : 1.6)) * p.amount, Rp = Math.max(0.22, Hc * 0.2);
      // the vent: a crusty mound with a pool in it (static), the pool jiggles; a dome swells before it goes
      const mound = ctx.fxBone('geyser_mound', { at: B, dir: [0, 1, 0], length: Rp * 0.2 });
      ctx.part(mound, { name: 'geyser_mound', kind: 'revolve', from: B, to: add(B, [0, Rp * 0.2, 0]), segments: 36, color: '#d8ccb0', material: 'stone', profile: [[Rp * 0.78, 0], [Rp * 1.45, 0], [Rp * 1.15, Rp * 0.12], [Rp * 0.95, Rp * 0.2], [Rp * 0.8, Rp * 0.17]] });
      const S = add(B, [0, Rp * 0.12, 0]);
      const pool_ = leaf(ctx, 'geyser_pool', S, puddleSpec(S, Rp * 0.86, p.color), mound);
      beats.push(loopWig(ctx, pool_, { scale: [0.01, 0.4, 0.01] }, Math.round(D * 2.3), false));
      const dome = leaf(ctx, 'geyser_dome', S, { kind: 'revolve', from: S, to: add(S, [0, Rp * 0.55, 0]), profile: [[0, 0], [Rp * 0.55, 0], [Rp * 0.48, Rp * 0.27], [Rp * 0.28, Rp * 0.47], [0, Rp * 0.55]], segments: 24, color: lighten(p.color, 0.15), material: 'gloss', rough: 0.03 }, mound);
      const te = 3 * u, tc = te + 1.7 * u, tg = te + 2.25 * u; // erupt, collapse, gone
      beats.push({ bone: dome, scale: 0, at: 0 }, { bone: dome, scale: [1, 0.08, 1], at: [2.2 * u, 2.4 * u] }, { bone: dome, scale: [1.1, 0.45, 1.1], at: [2.4 * u, te], ease: 'in', note: 'the pool domes up' }, { bone: dome, scale: 0, at: [te, te + 0.1] });
      // the rumble: the mound shudders (noise), building to the eruption
      beats.push({ bone: mound, wiggle: { move: [Hc * 0.004, Hc * 0.003, Hc * 0.004], hz: 18, noise: true, grow: 2, fade: 0.1 }, at: [1.9 * u, te + 0.2] });
      // the column: a tall glossy tapering cone on a leaf at the vent, scaled up out of the ground
      const rc = Math.max(0.045, Hc * 0.06), col = leaf(ctx, 'geyser_column', S, { kind: 'cone', from: S, to: add(S, [0, Hc, 0]), radius: rc * 0.8, tipRadius: rc * 1.5, segments: 20, color: p.color, material: 'gloss', rough: 0.03, opacity: 0.72 });
      // a white churning core, and a spray sleeve that flares out toward the top (it widens as it rises, like a jet)
      ctx.part(col, { name: 'geyser_core', kind: 'cone', from: S, to: add(S, [0, Hc * 0.95, 0]), radius: rc * 0.5, tipRadius: rc * 0.9, segments: 12, color: lighten(p.color, 0.7), material: 'gloss', rough: 0.05 });
      ctx.part(col, { name: 'geyser_sleeve', kind: 'cone', from: add(S, [0, Hc * 0.45, 0]), to: add(S, [0, Hc * 0.98, 0]), radius: rc * 1.1, tipRadius: rc * 2.3, segments: 20, color: lighten(p.color, 0.5), material: 'matte', opacity: 0.3 });
      // the crown: foam at the top, riding the column's top
      const top = add(S, [0, Hc, 0]), crown = ctx.fxBone('geyser_crown', { at: top, dir: [0, 1, 0], length: rc });
      for (const [o, rr] of [[[0, 0, 0], 1.6], [[rc * 0.9, -rc * 0.4, 0.3 * rc], 1.1], [[-rc * 0.8, -rc * 0.3, -rc * 0.5], 1.2], [[0.2 * rc, rc * 0.6, -0.7 * rc], 0.9]]) ctx.part(crown, { name: 'geyser_foam', kind: 'sphere', center: rv(add(top, o)), radius: r4(rc * rr), segments: 14, color: lighten(p.color, 0.65), material: 'gloss', rough: 0.05 });
      const colAt = (s, at, ease, note) => { beats.push({ bone: col, scale: [1, s, 1], at, ...(ease ? { ease } : {}), ...(note ? { note } : {}) }); beats.push({ bone: crown, move: [0, r4((s - 1) * Hc), 0], at, ...(ease ? { ease } : {}) }); };
      beats.push({ bone: col, scale: 0, at: 0 }, { bone: crown, scale: 0, at: 0 }, { bone: crown, move: [0, -Hc, 0], at: 0 });
      // two false spurts, then the eruption: snaps up past its height, settles, shimmers, then collapses
      for (const [t, h] of [[2.5 * u, 0.1], [2.78 * u, 0.17]]) {
        beats.push({ bone: col, scale: [0.7, 0.001, 0.7], at: t - 0.01 }, { bone: crown, scale: 0.55, at: [t, t + 0.04] });
        colAt(h, [t, t + 0.1], 'out', 'a false spurt'); colAt(0.001, [t + 0.1, t + 0.2], 'in');
        beats.push({ bone: crown, scale: 0, at: [t + 0.16, t + 0.2] }, { bone: col, scale: 0, at: t + 0.205 });
      }
      beats.push({ bone: col, scale: [0.75, 0.001, 0.75], at: te - 0.01 }, { bone: col, scale: [1, 0.001, 1], at: [te - 0.005, te] }, { bone: crown, scale: 1, at: [te, te + 0.06] });
      colAt(1.12, [te, te + 0.24], 'out', 'ERUPTS'); colAt(1, [te + 0.24, te + 0.5], 'smooth');
      beats.push({ bone: col, wiggle: { scale: [0.07, 0.035, 0.07], hz: 9, fade: 0.1 }, at: [te + 0.3, tc] });
      beats.push({ bone: crown, wiggle: { scale: [0.15, 0.2, 0.15], hz: 7, noise: true, fade: 0.1 }, at: [te + 0.1, tc] });
      colAt(0.05, [tc, tg - 0.06], 'in', 'collapses'); beats.push({ bone: col, scale: 0, at: [tg - 0.06, tg] }, { bone: crown, scale: 0, at: [tg - 0.2, tg] });
      // the rain: an umbrella of drops leaves the top while it plays, and falls round the vent, splashing
      const r = Math.max(0.01, Hc * 0.014), floor = B[1] + 0.002, lanes = [], busy = [], rings = [], rbusy = [];
      for (let i = 0, t = te + 0.12; t < tc + 0.15; i++, t += 0.02 / p.speed) {
        const hF = (t > tc ? 1 - (t - tc) / (tg - tc) : 1) * (0.85 + 0.12 * ctx.rand(`gh${i}`)), a = (ctx.rand(`ga${i}`) + 1) * Math.PI;
        const radial = [Math.cos(a), 0, Math.sin(a)], P0 = add(S, add([0, Hc * Math.max(0.1, hF), 0], scale(radial, rc * 1.6)));
        const v = add(scale(radial, Rp * (1.2 + 1.6 * (ctx.rand(`gv${i}`) + 1) / 2)), [0, 0.4 + 1.4 * (ctx.rand(`gu${i}`) + 1) / 2, 0]);
        const T = flightTime(v[1], P0[1], floor + r * 0.3);
        if (!(T > 0) || t + T + 0.16 > D - 0.02) continue;
        let li = busy.findIndex((x) => x <= t);
        if (li < 0) { const q = drop(ctx, 'geyser_drop', P0, r, { color: lighten(p.color, 0.25), segments: 8 }); lanes.push({ q, bind: P0 }); busy.push(0); li = lanes.length - 1; beats.push({ bone: q.d, scale: 0, at: 0 }); }
        busy[li] = launch(beats, lanes[li].q, lanes[li].bind, { t, P: P0, v, landY: floor + r * 0.3, T, sz: 0.6 + 0.8 * (ctx.rand(`gz${i}`) + 1) / 2 }, { stretch: 1 });
        if (i % 3 === 0 && t + T + 0.6 < D - 0.02) { // a ripple ring where it lands
          let ri = rbusy.findIndex((x) => x <= t + T);
          if (ri < 0) { const G0 = [B[0], floor, B[2]]; rings.push(leaf(ctx, 'geyser_ring', G0, ringSpec(G0, r * 2.4, lighten(p.color, 0.4)))); rbusy.push(0); ri = rings.length - 1; beats.push({ bone: rings[ri], scale: 0, at: 0 }); }
          rbusy[ri] = ripple(beats, rings[ri], [B[0], floor, B[2]], [P0[0] + v[0] * T, floor, P0[2] + v[2] * T], t + T, 1);
        }
      }
      // steam: lazy wisps off the pool while it is quiet, then big billows up the column while it plays
      const rw = Math.max(0.05, Hc * 0.06), wisps = [], wbusy = [], S2 = add(S, [0, rw, 0]); // (bound above the ground: nothing hangs below it)
      const puffAt = (t, P, rise, big, life) => {
        if (t + life > D - 0.02) return;
        let wi = wbusy.findIndex((x) => x <= t);
        if (wi < 0) { wisps.push(puff(ctx, 'geyser_steam', S2, rw, p.steamColor, null, 0.28)); wbusy.push(0); wi = wisps.length - 1; beats.push({ bone: wisps[wi], scale: 0, at: 0 }); }
        const w = wisps[wi]; wbusy[wi] = t + life + 0.01;
        beats.push({ bone: w, move: rv(sub(P, S2)), at: t });
        beats.push({ bone: w, scale: 0.5 * big, at: [t, t + 0.15], ease: 'out' });
        beats.push({ bone: w, move: rv(sub(add(P, rise), S2)), at: [t, t + life], ease: 'out', note: 'rises, slowing' });
        beats.push({ bone: w, scale: [2.2 * big, 2.6 * big, 2.2 * big], at: [t + 0.15, t + life * 0.65], ease: 'out' });
        beats.push({ bone: w, scale: 0, at: [t + life * 0.6, t + life], ease: 'in', note: 'fades' });
      };
      for (let i = 0, t = 0.05; t < 2.2 * u; i++, t += 0.55) { const a = ctx.rand(`sa${i}`) * Math.PI; puffAt(t, add(S, [Math.cos(a) * Rp * 0.4, 0, Math.sin(a) * Rp * 0.4]), [ctx.rand(`sx${i}`) * Rp * 0.5, Hc * 0.35, ctx.rand(`sz${i}`) * Rp * 0.3], 0.7, 1.4); }
      for (let i = 0, t = te + 0.05; t < tc + 0.3; i++, t += 0.12) { const h = (0.15 + 0.75 * (ctx.rand(`bh${i}`) + 1) / 2) * Hc, a = (ctx.rand(`ba${i}`) + 1) * Math.PI; puffAt(t, add(S, [Math.cos(a) * rc * 1.5, h * 0.6, Math.sin(a) * rc * 1.5]), [Math.cos(a) * Hc * 0.2, Hc * 0.45, Math.sin(a) * Hc * 0.2], 1.6 + 0.6 * (ctx.rand(`bb${i}`) + 1) / 2, 1.5); }
      // everything back where it started, unseen, so the loop closes
      for (const b of [...rings, ...wisps]) beats.push({ bone: b, move: [0, 0, 0], at: D - 0.005 });
      beats.push({ bone: crown, move: [0, r4(-Hc), 0], at: D - 0.005 });
      return ctx.beats(beats);
    },
  },
};

// Effect bones never take skin. The heat-weight skinning only skips CONTROL bones, so an fx drop bound on a body's
// surface (a sweat bead on the brow, a drop on a dog's back) could be given the body's skin and tear it when the drop
// flies off. Every bone a fluids kind makes is marked control too (no flesh, never skinned, ignores root motion -
// which fx bones already do), after the kind is built. (Engine request: weights.js / check unused-bones skip b.fx.)
// Also, for every kind: point params get a did-you-mean on a bone typo (and a bare bone name means its tip), and
// amount 0 means "nothing": the clip is made (or the clip it layers onto kept) with no effect, and the reply says so.
for (const def of Object.values(KINDS)) {
  const build = def.build;
  def.build = (ctx, p) => {
    for (const [k, s] of Object.entries(def.params || {})) {
      if (p[k] == null) continue;
      if (s.type === 'point') p[k] = fixPoint(ctx, p[k], k);
      else if (k === 'points' && Array.isArray(p[k])) p[k] = p[k].map((q, i) => fixPoint(ctx, q, `${k}[${i}]`));
    }
    if (p.amount === 0) {
      ctx.note(`${ctx.kind}: amount 0, so nothing happens (the clip is ${ctx.baseClip ? `'${ctx.baseClip}' as it was` : 'empty'})`);
      const b = ctx.bones().find((n) => !ctx.bone(n).fx) || ctx.bones()[0];
      return b ? ctx.beats([{ bone: b, back: true, at: 0 }]) : null;
    }
    try { return build(ctx, p); } finally { for (const n of ctx.made.bones) { const b = ctx.bone(n); if (b) b.control = true; } }
  };
}
export default KINDS;
