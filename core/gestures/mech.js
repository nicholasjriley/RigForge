// gesture family: mech - machines that move: suspension, pistons, engines, guns, servos, gauges, antennae, hatches,
// gears, springs, clanking robot steps, lights and wipers.
// (Kind format and ctx helpers: core/gestures/index.js. Write beats; let rig-forge solve them.)
//
// Craft notes for this family:
// - Mechanical motion is mostly DAMPED SPRINGS: a fast hit (ease 'out'), a rebound past rest, a smaller dip, settle.
//   A beat chain with smooth eases between the peaks of a decaying oscillation reads exactly like that.
// - Suspension keeps the wheels planted: the body moves (heave + pitch + roll) and every strut slides by the amount
//   that puts its wheel back where it was (small-angle exact, because the strut beats share the body's timings and
//   eases, and the strut value is linear in the body motion). See suspension() / suspBeats().
// - Loops that run forever (rumble, jitter, spin) use sines with a WHOLE number of cycles per loop (loopHz), so the
//   clip ends exactly where it starts. Effects in flight across the seam (puffs) use ctx.beats(..., {wrap: true}).
import { axisOf, jointType } from '../rig.js';
import { add, sub, scale, norm, dot, cross, len, dist, closestName, DEG } from '../math.js';

const G = 9.81;
const UP = [0, 1, 0];
const jt = (ctx, n) => jointType(ctx.bone(n));
const axisW = (ctx, n) => axisOf(ctx.bone(n));
const isLeaf = (ctx, n) => ctx.children(n).length === 0;
const real = (ctx, n) => { const b = ctx.bone(n); return !!b && !b.fx && !b.control; };
const named = (ctx, re, keep = () => true) => ctx.bones().filter((n) => real(ctx, n) && re.test(n) && keep(n));
const domAxis = (d) => { const a = d.map(Math.abs); return a.indexOf(Math.max(...a)); };
// a scale vector that changes only the axis the direction d mostly points along (scale is in bind-world axes)
const along = (d, s, rest = 1) => { const v = [rest, rest, rest]; v[domAxis(d)] = s; return v; };
const ancestors = (ctx, n) => { const out = []; for (let b = ctx.bone(n); b?.parent; b = ctx.bone(b.parent)) out.push(b.parent); return out; };
const descendants = (ctx, n) => { const out = []; const walk = (m) => { for (const c of ctx.children(m)) { out.push(c); walk(c); } }; walk(n); return out; };
function commonParent(ctx, list) { const sets = list.map((n) => ancestors(ctx, n)); return sets[0].find((a) => sets.every((s) => s.includes(a))) ?? null; }
const rigList = (ctx) => { const ns = ctx.bones().filter((n) => real(ctx, n)); return `${ns.slice(0, 24).join(', ')}${ns.length > 24 ? '...' : ''}`; };
// whole cycles per loop: the nearest frequency to hz that closes over the clip (or `span`)
const loopHz = (ctx, hz, span = ctx.D) => Math.max(1, Math.round(hz * span)) / span;
const horiz = (v) => { const h = [v[0], 0, v[2]]; return len(h) > 1e-6 ? norm(h) : [0, 0, 1]; };
// rotation (degrees, about world axes) that turns direction d toward `toward` (small-angle euler = axis * angle)
const tipToward = (d, toward, deg) => { const k = cross(d, toward); const l = len(k); return l < 1e-6 ? [deg, 0, 0] : scale(k, deg / l); };
const sgn = (x) => (x < 0 ? -1 : 1);
// which way a vehicle body faces: its bone's direction when that lies flat, else +z
const fwdOf = (ctx, n) => { const d = n ? ctx.dir(n) : [0, 0, 1]; return Math.abs(d[1]) < 0.7 ? horiz(d) : [0, 0, 1]; };
// a bone named by a param: a clear error with the param's name and the closest bone name
function needP(ctx, param, n, what = 'bone') {
  if (ctx.has(n)) return n;
  const h = closestName(n, ctx.bones());
  throw new Error(`gesture ${ctx.kind}.${param}: no ${what} '${n}'${h ? `; did you mean '${h}'?` : ''} (this rig has ${rigList(ctx)})`);
}
const needAll = (ctx, param, list, what) => list.map((n) => needP(ctx, param, n, what));
// a point given by a param, with the param's name in the error (and a closest-bone hint for a misspelt bone)
function pointP(ctx, param, ref) {
  try { return ctx.point(ref); } catch (e) {
    let b = null; try { b = ctx.refBone(ref); } catch { b = null; }
    const h = b && !ctx.has(b) ? closestName(b, ctx.bones()) : null;
    throw new Error(`gesture ${ctx.kind}.${param}: ${b && !ctx.has(b) ? `no bone '${b}'${h ? ` (did you mean '${h}'?)` : ''}` : e.message}; a point is "bone.tail", "bone.head", "bone@0.5", [x,y,z] or {at, offset}`);
  }
}
// the first ancestor (or the bone itself) with no joint: what shakes as a whole (a housing, a frame, a body)
const freeHost = (ctx, n) => [n, ...ancestors(ctx, n)].find((a) => a && jt(ctx, a) === 'free' && real(ctx, a)) ?? null;
// a slide that is really a suspension strut (a vertical slide carrying a wheel hinge, or named like one)
const isSuspension = (ctx, n) => /strut|shock|damper|susp|oleo/i.test(n)
  || (jt(ctx, n) === 'slide' && Math.abs(axisW(ctx, n)[1]) > 0.5 && descendants(ctx, n).some((w) => jt(ctx, w) === 'hinge' && Math.abs(axisW(ctx, w)[1]) < 0.5));
// clamp an amplitude (already scaled by amount) to a fraction of a joint limit; returns [value, clamped?]
function clampTo(v, lim, frac = 0.92) { if (lim == null || !Number.isFinite(lim)) return [v, false]; const m = Math.abs(lim) * frac; return Math.abs(v) > m ? [sgn(v) * m, true] : [v, false]; }

// rough size of what a bone carries: the largest radius / half-size among its solids (csg trees walked), else null
function partInfo(ctx, bone) {
  let r = 0, c = null, teeth = 0;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.prim) {
      const q = node.prim;
      let rr = 0, cc = null;
      if (q.radius) rr = q.radius;
      if (q.size) rr = Math.max(rr, Math.max(...q.size) / 2);
      if (q.kind === 'revolve' && Array.isArray(q.profile)) rr = Math.max(rr, ...q.profile.map((x) => x[0]));
      if (Array.isArray(q.center)) cc = q.center; else if (Array.isArray(q.from) && Array.isArray(q.to)) cc = scale(add(q.from, q.to), 0.5);
      if (q.pattern?.count >= 6 && q.pattern.axis) teeth = Math.max(teeth, q.pattern.count);
      if (rr > r && !q.pattern) { r = rr; c = cc; } else if (!c) c = cc;
      if (q.pattern && !q.pattern.step && cc && q.pattern.center && Array.isArray(q.pattern.center)) r = Math.max(r, dist(cc, q.pattern.center) + (q.radius || 0));
      return;
    }
    for (const v of Object.values(node)) visit(v);
  };
  for (const s of ctx.state.solids || []) if (s.bone === bone) visit(s.csg);
  return { r: r || null, c, teeth: teeth || null };
}

// the barrel's cross-section radius (not its length): cylinders/cones by radius, boxes by their sides across d
function boreR(ctx, bone, d) {
  let r = 0;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.prim) { const q = node.prim; if (q.radius && !q.size) r = Math.max(r, q.radius); else if (Array.isArray(q.size)) r = Math.max(r, ...q.size.filter((_, i) => Math.abs(d[i]) < 0.7).map((x) => x / 2)); return; }
    for (const v of Object.values(node)) visit(v);
  };
  for (const s of ctx.state.solids || []) if (s.bone === bone) visit(s.csg);
  return r || null;
}

// ---------------------------------------------------------------- suspension (struts + the body they carry)
// struts: slide joints with a mostly vertical axis (preferred), or leaf bones named strut/shock/damper that scale.
function findStruts(ctx, p = {}, quiet = false) {
  const vertSlide = (n) => jt(ctx, n) === 'slide' && Math.abs(axisW(ctx, n)[1]) > 0.5;
  let list;
  if (p.struts) {
    list = needAll(ctx, 'struts', p.struts, 'strut');
    for (const n of list) if (!vertSlide(n) && !isLeaf(ctx, n)) throw new Error(`gesture ${ctx.kind}: strut '${n}' is neither a vertical slide joint (set_joint {bone:'${n}', type:'slide', axis:'y'}) nor a leaf bone (which would be scaled along its length)`);
  } else {
    list = ctx.bones().filter((n) => real(ctx, n) && vertSlide(n));
    if (!list.length) list = named(ctx, /strut|shock|damper|susp|oleo/i, (n) => isLeaf(ctx, n));
  }
  if (!list.length) {
    if (quiet) return null;
    throw new Error(`gesture ${ctx.kind}: needs suspension struts: slide joints with a vertical axis (set_joint {bone, type:'slide', axis:'y', min, max}: the wheel hangs off the strut), or leaf bones named strut/shock/damper (they scale along their length); this rig has ${rigList(ctx)}. Name them with the struts param.`);
  }
  const body = p.body ? needP(ctx, 'body', p.body) : commonParent(ctx, list);
  if (!body) { if (quiet) return null; throw new Error(`gesture ${ctx.kind}: the struts (${list.join(', ')}) need a parent body bone to carry (give the body param)`); }
  const piv = ctx.head(body);
  const S = { body, piv, list: [] };
  for (const n of list) {
    const b = ctx.bone(n), slide = jt(ctx, n) === 'slide';
    const s = { n, slide, mount: ctx.head(n), j: b.joint || {} };
    // where it meets the ground: the wheel hub under it (a hinge below), else its tail. The body motion is solved there,
    // so a wheel set out to the side of its strut stays planted when the body rolls
    const hub = descendants(ctx, n).find((w) => jt(ctx, w) === 'hinge');
    s.foot = hub ? ctx.head(hub) : ctx.tail(n);
    s.dx = s.foot[0] - piv[0]; s.dz = s.foot[2] - piv[2];
    if (slide) {
      s.a = axisW(ctx, n); s.ay = s.a[1];
      const up = s.ay > 0, lo = b.joint.min, hi = b.joint.max;
      // travel (metres of vertical motion) available to compress (wheel up) and extend (wheel down)
      s.comp = Math.abs((up ? hi : lo) ?? Infinity) * Math.abs(s.ay);
      s.ext = Math.abs((up ? lo : hi) ?? Infinity) * Math.abs(s.ay);
      s.coils = ctx.children(n).filter((c) => isLeaf(ctx, c) && /coil|spring|boot|gaiter|bellows/i.test(c)).map((c) => ({ n: c, d: ctx.dir(c), L: ctx.length(c) }));
    } else {
      s.d = ctx.dir(n); s.L = ctx.length(n);
      if (s.d[1] > -0.3) throw new Error(`gesture ${ctx.kind}: strut '${n}' has no slide joint, so it is scaled along its length; it must point down from the body to the ground (head on the body, tail at the foot)`);
      s.comp = s.L * 0.35; s.ext = s.L * 0.2; s.coils = [];
    }
    S.list.push(s);
  }
  const zs = S.list.map((s) => s.foot[2]), xs = S.list.map((s) => s.foot[0]);
  S.zc = (Math.min(...zs) + Math.max(...zs)) / 2; S.hz = Math.max(1e-3, (Math.max(...zs) - Math.min(...zs)) / 2);
  S.xc = (Math.min(...xs) + Math.max(...xs)) / 2; S.hx = Math.max(1e-3, (Math.max(...xs) - Math.min(...xs)) / 2);
  for (const s of S.list) { s.fz = (s.foot[2] - S.zc) / S.hz; s.fx = (s.foot[0] - S.xc) / S.hx; }
  const fin = (v, d) => (Number.isFinite(v) ? v : d);
  S.stroke = Math.min(...S.list.map((s) => fin(s.comp * 0.7, ctx.size * 0.05)));
  S.droop = Math.min(...S.list.map((s) => fin(s.ext * 0.85, S.stroke * 0.8)));
  // wheels: hinges hanging under the struts
  S.hubY = S.list.reduce((a, s) => a + s.foot[1], 0) / S.list.length;
  S.wheels = S.list.flatMap((s) => descendants(ctx, s.n).filter((w) => jt(ctx, w) === 'hinge' && Math.abs(axisW(ctx, w)[1]) < 0.5).map((w) => ({ n: w, s, r: Math.max(0.02, ctx.head(w)[1] - ctx.floor), ax: axisW(ctx, w) })));
  return S;
}
// a planar "rise" (metres each strut mount should go up) -> body heave dy, pitch th, roll ph (degrees, about the body head)
function fitPlane(S, rise) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bv = [0, 0, 0];
  for (const s of S.list) {
    const row = [1, -s.dz, s.dx], y = rise(s);
    for (let i = 0; i < 3; i++) { bv[i] += row[i] * y; for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j]; }
  }
  A[1][1] += 1e-6; A[2][2] += 1e-6; A[0][0] += 1e-9;
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D0 = det(A), sol = [0, 1, 2].map((k) => det(A.map((r, i) => r.map((v, j) => (j === k ? bv[i] : v)))) / D0);
  return { dy: sol[0], th: sol[1] / DEG, ph: sol[2] / DEG };
}
// strut channel for a body motion (dy, th, ph) plus a ground lift under the wheel
function strutVal(s, m, lift = 0) {
  const drop = m.dy - m.th * DEG * s.dz + m.ph * DEG * s.dx;
  if (s.slide) return { v: (lift - drop) / s.ay, coils: s.coils.map((c) => ({ n: c.n, k: -dot(s.a, c.d) / c.L, d: c.d })) };
  return { s: (lift - drop) / (s.L * s.d[1]) };
}
// the body pitches and rolls about its head, which sits above the hubs: shift it so the hub line stays put (no skid)
const hubHold = (S, m) => { const hy = S.hubY - S.piv[1]; return [m.ph * DEG * hy, m.dy, -m.th * DEG * hy]; };
// keys: [{at, ease, rise?: s=>m | dy/th/ph, lift?: s=>m}], wiggles: [{at, hz, decay, fade, phase, rise?|dy/th/ph}]
function suspBeats(S, keys = [], wiggles = []) {
  const beats = [];
  const motion = (k) => (k.rise ? fitPlane(S, k.rise) : { dy: k.dy || 0, th: k.th || 0, ph: k.ph || 0 });
  for (const k of keys) {
    const m = motion(k), at = k.at, ease = k.ease || 'smooth';
    beats.push({ bone: S.body, move: hubHold(S, m), rotate: [m.th, 0, m.ph], at, ease });
    for (const s of S.list) {
      const r = strutVal(s, m, k.lift ? k.lift(s) : 0);
      if (s.slide) {
        beats.push({ bone: s.n, value: r.v, at, ease });
        for (const c of r.coils) beats.push({ bone: c.n, scale: along(c.d, Math.max(0.05, 1 + c.k * r.v)), at, ease });
      } else beats.push({ bone: s.n, scale: along(s.d, Math.max(0.05, 1 + r.s)), at, ease });
    }
  }
  for (const w of wiggles) {
    const m = motion(w), wg = { hz: w.hz ?? 8, ...(w.decay != null ? { decay: w.decay } : {}), ...(w.grow != null ? { grow: w.grow } : {}), fade: w.fade ?? 0.02, ...(w.phase != null ? { phase: w.phase } : {}) };
    beats.push({ bone: S.body, wiggle: { ...wg, move: hubHold(S, m), rotate: [m.th, 0, m.ph] }, at: w.at });
    for (const s of S.list) {
      const r = strutVal(s, m, 0);
      if (s.slide) {
        if (Math.abs(r.v) > 1e-7) beats.push({ bone: s.n, wiggle: { ...wg, value: r.v }, at: w.at });
        for (const c of r.coils) if (Math.abs(c.k * r.v) > 1e-7) beats.push({ bone: c.n, wiggle: { ...wg, scale: along(c.d, c.k * r.v, 0) }, at: w.at });
      } else if (Math.abs(r.s) > 1e-7) beats.push({ bone: s.n, wiggle: { ...wg, scale: along(s.d, r.s, 0) }, at: w.at });
    }
  }
  return beats;
}
// a body that may sit on struts: rock it (heave/pitch/roll), keeping wheels planted when it does
function bodyRock(ctx, body, keys, wiggles) {
  let S = null;
  try { S = findStruts(ctx, {}, true); } catch { S = null; }
  if (S && S.body === body) return suspBeats(S, keys, wiggles);
  const out = [];
  for (const k of keys) out.push({ bone: body, move: [0, k.dy || 0, 0], rotate: [k.th || 0, k.yaw || 0, k.ph || 0], at: k.at, ease: k.ease || 'smooth' });
  for (const w of wiggles) out.push({ bone: body, wiggle: { hz: w.hz ?? 8, ...(w.decay != null ? { decay: w.decay } : {}), ...(w.grow != null ? { grow: w.grow } : {}), fade: w.fade ?? 0.02, ...(w.phase != null ? { phase: w.phase } : {}), move: [0, w.dy || 0, 0], rotate: [w.th || 0, w.yaw || 0, w.ph || 0] }, at: w.at });
  return out;
}

// ---------------------------------------------------------------- shared effect bits
// a soft puff (smoke, steam) that pops out at a point, drifts, grows and fades: beats for one fx sphere bone.
// Every sub-span is a fraction of life (the pop is at most 60 ms), so short lives (fast fire, short clips) stay valid.
function puffBeats(bone, from, s, { life = 0.9, drift = [0, 0.1, 0], grow = 2, pop = 0.55, carrier = null }) {
  const b = [], a = Math.min(0.06, 0.2 * life);
  if (carrier) b.push({ bone, reach: from, at: [s, s] });
  b.push({ bone, scale: pop, at: [s, s + a], ease: 'out' });
  b.push({ bone, by: drift, at: [s + 0.5 * a, s + life], ease: 'out' });
  b.push({ bone, scale: 1, at: [s + a, s + 0.25 * life], ease: 'out' });
  b.push({ bone, scale: grow, at: [s + 0.25 * life, s + 0.85 * life] });
  b.push({ bone, scale: 0, at: [s + 0.55 * life, s + life], ease: 'in' });
  b.push({ bone, move: [0, 0, 0], at: [s + life + 0.005, s + life + 0.005] });
  return b;
}
// a little cloud: overlapping balls on one fx bone, each a see-through core inside a fainter haze shell, smooth
// (16 segments), so it reads as soft smoke, not as a faceted stone. Smoke is see-through: it casts no solid shadow.
// A faint self-light (glow 0.3 of its own colour) flattens the shading: smoke is lit through, it has no hard terminator.
function cloud(ctx, bone, c, r, color, name = 'puff', { core = 0.45, haze = 0.2, mist = 0.09 } = {}) {
  const balls = [[c, r], [add(c, [r * 0.75, r * 0.25, -r * 0.1]), r * 0.72], [add(c, [-r * 0.55, r * 0.45, r * 0.35]), r * 0.66], [add(c, [0.1 * r, 0.7 * r, -0.4 * r]), r * 0.55]];
  balls.forEach(([q, rr], i) => softBall(ctx, bone, i ? `${name}_${'bcd'[i - 1]}` : name, q, rr, color, { core, haze, mist }));
}
// one soft ball of smoke or dust: a see-through core, a haze and a faint mist shell (outer radius 1.3 rr)
function softBall(ctx, bone, nm, q, rr, color, { core = 0.45, haze = 0.2, mist = 0.09 } = {}) {
  const look = { color, material: 'matte', emissive: 'self', glow: 0.3, ...(ctx.soft ? { smooth: true } : {}) };
  ctx.part(bone, { name: nm, kind: 'sphere', center: q, radius: rr * 0.7, segments: 16, ...look, opacity: core });
  ctx.part(bone, { name: nm + '_haze', kind: 'sphere', center: q, radius: rr * 1.0, segments: 16, ...look, opacity: haze });
  ctx.part(bone, { name: nm + '_mist', kind: 'sphere', center: q, radius: rr * 1.3, segments: 16, ...look, opacity: mist });
}
// colour helpers for light: a hex colour as [r,g,b] 0..1 and back, a darker shade (a glowing part's lit base colour
// must be dark, or light + glow saturates to a washed-out beige/white instead of the light's own colour)
const rgbOf = (c) => {
  if (Array.isArray(c)) return c.map(Number);
  let h = String(c).replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const hexOf = (v) => '#' + v.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
const shade = (c, k) => { const v = rgbOf(c); return v ? hexOf(v.map((x) => x * k)) : c; };
// a glowing see-through part in exactly the light's colour: dark base, emissive = the colour at strength 1
const lightPart = (color, opacity) => ({ color: shade(color, 0.12), emissive: color, glow: 1, material: 'glow', ...(opacity < 1 ? { opacity } : {}) });
// fx bones reused by successive puffs: enough that a lane's puff is gone before it is reused, and a count that divides
// n (so all three wrapped loops match). Returns the lanes and the life that fits them.
function puffLanes(n, period, life) {
  n = Math.max(1, n);
  let lanes = Math.max(1, Math.ceil(life / period));
  while (lanes < n && n % lanes) lanes++;
  lanes = Math.min(lanes, n);
  return { lanes, life: Math.max(0.05, Math.min(life, lanes * period - 0.02)) };
}

// a periodic rumble: sines with whole cycles per loop (seamless), seeded phases
function rumble(ctx, bone, parts, span) {
  return parts.map((q, i) => ({ bone, at: [0, span], wiggle: { hz: loopHz(ctx, q.hz), fade: 0, phase: Math.round((ctx.rand(`${bone}${i}`) + 1) * 180), ...(q.rotate ? { rotate: q.rotate } : {}), ...(q.move ? { move: q.move } : {}), ...(q.value != null ? { value: q.value } : {}) } }));
}

// ---------------------------------------------------------------- antennae (follow-through on anything that jolts)
// chains of free bones named antenna/aerial/whip/mast..., root to tip
function antennaChains(ctx, given = null) {
  if (given) return [needAll(ctx, 'chain', given, 'antenna bone')];
  const set = new Set(named(ctx, /antenna|aerial|whip|mast|feeler|stalk|wand|spring_rod/i, (n) => jt(ctx, n) === 'free'));
  const roots = [...set].filter((n) => !set.has(ctx.bone(n).parent));
  return roots.map((r) => { const c = [r]; for (;;) { const k = ctx.children(c.at(-1)).find((x) => set.has(x)); if (!k) break; c.push(k); } return c; });
}
// the whip: each segment bends toward `jd` in a decaying ellipse, the bend travelling up the chain (phase lag per
// segment). k scales the bend (1 = a full whip, ~42 deg over the chain). Ends at t1 (default the clip end).
function whipBeats(ctx, chains, t, jd, k = 1, { hz = null, t1 = ctx.D, decay = 2.6 } = {}) {
  const beats = [];
  if (!(t1 - t > 0.08)) return beats;
  const dec = Math.max(decay, 3.5 / (t1 - t)); // short spans: settle anyway before the end
  chains.forEach((chain, ci) => {
    const Ltot = chain.reduce((s, n) => s + ctx.length(n), 0), n = chain.length;
    const f = hz ?? Math.max(1.4, Math.min(6, 2.4 * Math.sqrt((0.5 * ctx.size) / Math.max(Ltot, 1e-3))));
    const w = chain.map((_, i) => 0.55 + (n > 1 ? (0.9 * i) / (n - 1) : 0)), ws = w.reduce((a, b) => a + b, 0), total = Math.min(ctx.A(n > 1 ? 42 : 26), 70) * k;
    chain.forEach((bn, i) => {
      const d = ctx.dir(bn), a1 = tipToward(d, jd, (total * w[i]) / ws), k1 = norm(cross(d, jd)), a2 = len(cross(d, jd)) > 1e-6 ? scale(norm(cross(d, k1)), 0.3 * (total * w[i]) / ws) : [0, 0, 0];
      const lag = 38 * i + ci * 25;
      beats.push({ bone: bn, wiggle: { rotate: a1, hz: f, decay: dec, fade: 0.04, phase: -lag }, at: [t, t1] });
      if (t + 0.04 < t1 - 0.05) beats.push({ bone: bn, wiggle: { rotate: a2, hz: f * 1.13, decay: dec * 1.15, fade: 0.12, phase: -lag - 60 }, at: [t + 0.04, t1] });
    });
  });
  return beats;
}

// suspension keys must not ask a strut past its travel: pull the body's motion toward the wheels' (rise -> lift +
// f (rise - lift)) so the biggest strut value is `frac` of its limit; the wheels still go where they were going
function fitTravel(S, keys, wigs = [], frac = 0.9) {
  const worst = () => {
    let w = 0;
    for (const k of keys) {
      const m = k.rise ? fitPlane(S, k.rise) : { dy: k.dy || 0, th: k.th || 0, ph: k.ph || 0 };
      for (const s of S.list) {
        if (!s.slide) continue;
        const v = strutVal(s, m, k.lift ? k.lift(s) : 0).v, j = s.j, lim = v > 0 ? j.max : j.min;
        if (lim == null || Math.abs(v) < 1e-6) continue;
        w = Math.max(w, Math.abs(lim) < 1e-6 ? 1e6 : v / lim);
      }
    }
    return w;
  };
  let f = 1;
  for (let it = 0; it < 3; it++) {
    const w = worst();
    if (w <= frac + 1e-4) break;
    const g = frac / w; f *= g;
    for (const k of keys) {
      if (k.rise) { const r0 = k.rise, l0 = k.lift ?? (() => 0); k.rise = (s) => l0(s) + g * (r0(s) - l0(s)); }
      else for (const c of ['dy', 'th', 'ph']) if (k[c]) k[c] *= g;
    }
    for (const q of wigs) { if (q.rise) { const r0 = q.rise; q.rise = (s) => g * r0(s); } else for (const c of ['dy', 'th', 'ph']) if (q[c]) q[c] *= g; }
  }
  return f;
}

// ---------------------------------------------------------------- gear trains
// which hinges are gears, how big, and how they link: ratio = turns of each gear per driver turn (in its own axis)
function gearTrain(ctx, p) {
  const hinge = (n) => jt(ctx, n) === 'hinge';
  let gears = p.gears ? needAll(ctx, 'gears', p.gears, 'gear') : named(ctx, /gear|cog|wheel|pulley|sprocket|fan|rotor|flywheel|drum|spindle|pinion/i, hinge);
  if (!gears.length) throw new Error(`gesture gear_spin: needs gears: bones with a hinge joint (set_joint {bone, type:'hinge', axis:'z'}) named gear/cog/wheel/pulley/fan; this rig has ${rigList(ctx)}. Name them with the gears param.`);
  for (const g of gears) if (!hinge(g)) throw new Error(`gesture gear_spin: '${g}' needs a hinge joint (set_joint {bone:'${g}', type:'hinge', axis:'z'})`);
  const driver = p.driver ? needP(ctx, 'driver', p.driver) : gears[0];
  if (!gears.includes(driver)) gears = [driver, ...gears];
  const info = new Map(gears.map((g) => { const i = partInfo(ctx, g); return [g, { r: i.r ?? ctx.length(g), teeth: i.teeth, a: axisW(ctx, g), c: ctx.head(g) }]; }));
  // a ratio as a small fraction [num, den] (teeth ratios are exact; belts and toothless gears round to quarters so loops close)
  const frac = (x, maxDen) => { let best = [Math.round(x), 1], err = Math.abs(x - Math.round(x)); for (let den = 2; den <= maxDen && err > 1e-6; den++) { const num = Math.round(x * den), e = Math.abs(num / den - x); if (e < err - 1e-9) { best = [num, den]; err = e; } } return best; };
  const q4 = (x) => { const [n, d] = frac(x, 4); return Math.max(1, n) / d; };
  // grow the train from the driver: shared axles first (they always win), then the closest-fitting mesh, one at a time
  const ratio = new Map([[driver, 1]]), how = new Map([[driver, 'driver']]);
  const rel = (g, h) => {
    const A = info.get(g), B = info.get(h), par = dot(A.a, B.a);
    if (Math.abs(par) < 0.95) return null;
    const off = sub(B.c, A.c), perp = len(sub(off, scale(A.a, dot(off, A.a))));
    if (perp < 0.25 * Math.min(A.r, B.r)) return { axle: true, par, miss: perp };
    const miss = Math.abs(perp - (A.r + B.r));
    return miss < 0.3 * Math.min(A.r, B.r) ? { axle: false, par, miss } : null;
  };
  for (;;) {
    let best = null;
    for (const g of ratio.keys()) for (const h of gears) {
      if (ratio.has(h)) continue;
      const r = rel(g, h);
      if (r && (!best || (r.axle && !best.r.axle) || (r.axle === best.r.axle && r.miss < best.r.miss))) best = { g, h, r };
    }
    if (!best) break;
    const { g, h, r } = best, A = info.get(g), B = info.get(h);
    if (r.axle) { ratio.set(h, ratio.get(g) * sgn(r.par)); how.set(h, `on ${g}'s axle`); continue; }
    const teeth = A.teeth && B.teeth, tr = teeth ? A.teeth / B.teeth : q4(A.r / B.r);
    ratio.set(h, -ratio.get(g) * tr * sgn(r.par)); how.set(h, `meshes with ${g}${teeth ? ` (${A.teeth}:${B.teeth} teeth)` : ''}`);
  }
  for (const g of gears) if (!ratio.has(g)) { const A = info.get(driver), B = info.get(g); ratio.set(g, q4(A.r / B.r) * sgn(dot(A.a, B.a) || 1)); how.set(g, `belt from ${driver}`); }
  const gcd = (x, y) => (y ? gcd(y, x % y) : x), lcm = (a, b) => (a * b) / gcd(a, b);
  const L = [...ratio.values()].map((x) => frac(Math.abs(x), 48)[1]).reduce(lcm, 1);
  return { gears, driver, ratio, how, L, N: info.get(driver).teeth ?? 12 };
}

export default {
  // ============================================================ strut_flex
  strut_flex: {
    summary: 'Suspension struts compress and rebound: the body heaves, pitches and rolls on its springs while the wheels stay planted (land = a drop onto the wheels, bump = driving over a bump front then rear with the wheels spinning, hop = crouch, jump, land, idle = a gentle breathing bob, lowrider = hydraulics: nose up, tail up, side to side). Struts are slide joints (or leaf strut bones that scale); coil bones on them squash with them.',
    params: {
      mode: { type: 'enum', enum: ['land', 'bump', 'hop', 'idle', 'lowrider'], default: 'land', desc: 'What the suspension does.' },
      struts: { type: 'strings', desc: 'Strut bones (default: every slide joint with a vertical axis, else leaf bones named strut/shock/damper).' },
      body: { type: 'string', desc: 'The sprung body (default: the struts\' common parent).' },
      stroke: { type: 'number', min: 0, desc: 'Compression in metres (default: 70% of the struts\' travel, or 5% of the model height).' },
      height: { type: 'number', min: 0, desc: 'hop: jump height in metres (default 15% of the model height).' },
      ground: { type: 'bool', default: true, desc: 'bump: show the bump rolling under the wheels.' },
    },
    duration: (p) => ({ land: 1.6, bump: 2.0, hop: 2.4, idle: 2.4, lowrider: 4.4 }[p.mode]),
    example: { op: 'gesture', kind: 'strut_flex', mode: 'bump' },
    build(ctx, p) {
      const S = findStruts(ctx, p), own = { land: 1.6, bump: 2.0, hop: 2.4, idle: 2.4, lowrider: 4.4 }[p.mode], u = ctx.D / own, T = (x) => x * u;
      const c = ctx.A(p.stroke ?? S.stroke), e = ctx.A(Math.min(S.droop, p.stroke ?? Infinity) * (p.mode === 'lowrider' ? 1 : 0.8));
      const all = (v) => () => v, F = (v) => (s) => v * (s.fz + 1) / 2, R = (v) => (s) => v * (1 - s.fz) / 2, L = (v) => (s) => v * (s.fx + 1) / 2, Rt = (v) => (s) => v * (1 - s.fx) / 2;
      const dive = (v, k) => (s) => v * (1 + k * s.fz); // nose-heavy
      let keys = [], wig = [], extra = [];
      const jolts = []; // [time, fore(+1)/aft(-1) or a direction, strength]: the antenna's follow-through
      const settle = (t, v, k = 0.2) => [ // rebound past rest, dip, settle: a damped spring, as peaks
        { at: [t, t + T(0.25)], rise: dive(-0.3 * v, -k) },
        { at: [t + T(0.25), t + T(0.52)], rise: all(0.1 * v) },
        { at: [t + T(0.52), t + T(0.8)], rise: all(-0.03 * v) },
        { at: [t + T(0.8), t + T(1.05)], rise: all(0) },
      ];
      if (p.mode === 'land') {
        keys = [{ at: [T(0.1), T(0.17)], ease: 'out', rise: dive(-c, 0.25) }, ...settle(T(0.17), -c)];
        jolts.push([T(0.17), 1, 0.5]);
        wig = [{ at: [T(0.15), T(0.65)], hz: 9, decay: 9, rise: all(0.07 * c) }];
      } else if (p.mode === 'hop') {
        // flight time is physics (sqrt(2H/g)), not tempo: if the jump does not fit the clip, jump lower
        let H = ctx.A(p.height ?? ctx.size * 0.15), ta = Math.sqrt((2 * H) / G);
        const avail = ctx.D - T(0.48) - T(1.15);
        if (2 * ta > avail) { ta = Math.max(0.02, avail / 2); const H0 = H; H = (G * ta * ta) / 2; ctx.note(`strut_flex hop: a ${(H0 * 100).toFixed(0)} cm jump needs ${(2 * Math.sqrt((2 * H0) / G)).toFixed(2)} s in the air; this clip has room for ${(H * 100).toFixed(0)} cm (give a longer duration for a higher hop)`); }
        const t1 = T(0.38), t2 = t1 + T(0.1), tA = t2 + ta, tL = tA + ta;
        keys = [
          { at: [T(0.05), t1], rise: dive(-0.7 * c, -0.15), note: 'crouch (anticipation)' },
          { at: [t1, t2], ease: 'in', rise: all(e) },
          { at: [t2, tA], ease: 'out', rise: (s) => H + e + 0.15 * e * s.fz, lift: all(H) },
          { at: [tA, tL], ease: 'in', rise: (s) => e - 0.1 * e * s.fz, lift: all(0) },
          { at: [tL, tL + T(0.08)], ease: 'out', rise: dive(-c, 0.2) },
          ...settle(tL + T(0.08), -c),
        ];
        wig = [{ at: [tL + T(0.05), tL + T(0.55)], hz: 9, decay: 9, rise: all(0.07 * c) }];
        jolts.push([t2, -1, 0.3], [tL, 1, 0.6]);
      } else if (p.mode === 'idle') {
        const span = ctx.D;
        wig = [
          { at: [0, span], hz: loopHz(ctx, 0.85), fade: 0, phase: 0, rise: all(0.18 * c) },
          { at: [0, span], hz: loopHz(ctx, 0.42), fade: 0, phase: 90, rise: (s) => 0.12 * c * s.fx },
          { at: [0, span], hz: loopHz(ctx, 0.62), fade: 0, phase: 30, rise: (s) => 0.08 * c * s.fz },
        ];
      } else if (p.mode === 'lowrider') {
        const hit = (t0, up) => [
          { at: [t0, t0 + T(0.22)], ease: 'out', rise: up(e) },
          { at: [t0 + T(0.32), t0 + T(0.45)], ease: 'in', rise: up(-0.5 * c) },
          { at: [t0 + T(0.45), t0 + T(0.7)], ease: 'snap', rise: all(0) },
        ];
        keys = [...hit(T(0.15), F), ...hit(T(1.05), R), ...hit(T(1.95), (v) => L(0.6 * v)), ...hit(T(2.75), (v) => Rt(0.6 * v)),
          { at: [T(3.5), T(3.68)], ease: 'out', rise: all(e) }, { at: [T(3.74), T(3.86)], ease: 'in', rise: all(-0.7 * c) }, { at: [T(3.86), T(4.2)], ease: 'snap', rise: all(0) }];
        wig = [T(0.6), T(1.5), T(2.4), T(3.2), T(3.86)].map((t) => ({ at: [t, t + T(0.4)], hz: 10, decay: 10, rise: all(0.06 * c) }));
        jolts.push([T(0.37), -1, 0.3], [T(1.27), 1, 0.3], [T(2.17), [-1, 0, 0], 0.25], [T(2.97), [1, 0, 0], 0.25], [T(3.86), 1, 0.3]);
      } else { // bump
        const W = S.wheels;
        let v = 2.4 * ctx.size;
        if (W.length) { // whole wheel turns per loop, so the spin closes
          const r = W[0].r, revs = Math.max(1, Math.round((v * ctx.D) / (2 * Math.PI * r)));
          v = (revs * 2 * Math.PI * r) / ctx.D;
          for (const w of W) extra.push({ bone: w.n, value: 360 * revs * sgn(w.ax[0]), at: [0, ctx.D], ease: 'linear' });
        }
        // the bump's height (c already carries amount); the struts compress ~0.65 h over it, so keep that in their travel
        const cMax = Math.min(...S.list.map((s) => s.comp)), hFit = Number.isFinite(cMax) ? (0.9 * cMax) / 0.65 : Infinity;
        let h = Math.max(c * 1.4, ctx.A(0.02 * ctx.size));
        if (h > hFit) { ctx.note(`strut_flex bump: a ${(h * 100).toFixed(1)} cm bump would bottom the struts out; it is ${(hFit * 100).toFixed(1)} cm`); h = hFit; }
        const rw = W.length ? W[0].r : ctx.size * 0.15, half = Math.max(rw * 0.7, 0.06), tau = (half + 0.3 * rw) / v;
        const zF = Math.max(...S.list.map((s) => s.mount[2])), zR = Math.min(...S.list.map((s) => s.mount[2])), wb = Math.max(zF - zR, 1e-3);
        const tF = T(0.3), tR = Math.max(tF + wb / v, tF + 2 * tau + T(0.04));
        const front = (s) => s.fz > 0, liftF = (vv) => (s) => (front(s) ? vv : 0), liftR = (vv) => (s) => (front(s) ? 0 : vv);
        keys = [
          { at: [tF, tF + tau], ease: 'out', rise: F(0.4 * h), lift: liftF(h) },
          { at: [tF + tau, tF + 2 * tau], ease: 'in', rise: F(0.12 * h), lift: liftF(0) },
          { at: [tF + 2 * tau, tR], rise: F(-0.12 * h), lift: all(0) },
          { at: [tR, tR + tau], ease: 'out', rise: (s) => R(0.4 * h)(s) - F(0.06 * h)(s), lift: liftR(h) },
          { at: [tR + tau, tR + 2 * tau], ease: 'in', rise: R(0.12 * h), lift: liftR(0) },
          { at: [tR + 2 * tau, tR + 2 * tau + T(0.25)], rise: (s) => R(-0.12 * h)(s) + F(0.04 * h)(s), lift: all(0) },
          { at: [tR + 2 * tau + T(0.25), tR + 2 * tau + T(0.55)], rise: all(0), lift: all(0) },
        ];
        wig = [{ at: [tF + tau, tF + tau + T(0.4)], hz: 10, decay: 10, rise: F(0.05 * h) }, { at: [tR + tau, tR + tau + T(0.4)], hz: 10, decay: 10, rise: R(0.05 * h) }];
        jolts.push([tF + tau, -1, 0.35], [tR + tau, 1, 0.35]);
        if (tR + 2 * tau + T(0.6) > ctx.D) ctx.warn(`strut_flex bump: the rear wheels clear the bump at ${(tR + 2 * tau).toFixed(2)} s, near the clip end; give a longer duration`);
        if (p.ground) { // the bump itself, rolling under the car at road speed
          const xs = S.list.map((s) => s.mount[0]), wide = Math.max(...xs) - Math.min(...xs) + 0.25 * ctx.size;
          const zW = W.length ? Math.max(...W.map((w) => ctx.head(w.n)[2])) : zF, z0 = zW + v * (tF + tau);
          const g = ctx.fxBone('bump', { at: [S.xc, ctx.floor, z0], dir: [0, 1, 0], length: h });
          const prof = []; for (let i = 0; i <= 12; i++) { const x = -half + (2 * half * i) / 12; prof.push([x, h * Math.cos((Math.PI * x) / (2 * half)) ** 0.8]); }
          ctx.part(g, { name: 'bump', kind: 'extrude', center: [S.xc, ctx.floor, z0], profile: prof.reverse().concat([[-half, -0.01], [half, -0.01]]).reverse(), depth: wide, rotation: [0, 90, 0], color: '#7a6a55', material: 'matte' });
          extra.push({ bone: g, scale: 0, at: 0 }, { bone: g, scale: 1, at: [0.001, T(0.12)] }, { bone: g, move: [0, 0, -v * (ctx.D - T(0.06))], at: [0, ctx.D - T(0.06)], ease: 'linear' },
            { bone: g, scale: 0, at: [ctx.D - T(0.2), ctx.D - T(0.07)] }, { bone: g, move: [0, 0, 0], at: [ctx.D - T(0.05), ctx.D - T(0.04)] });
        }
      }
      const f = fitTravel(S, keys, wig);
      if (f < 0.99) ctx.note(`strut_flex ${p.mode}: that much travel would bottom the struts out (amount ${p.amount}); the body moves ${(f * 100).toFixed(0)}% as far, so the struts stay inside their limits`);
      // follow-through: antennae whip after each jolt (toward the end that drops)
      const chains = antennaChains(ctx).filter((ch) => ancestors(ctx, ch[0]).includes(S.body) || ctx.bone(ch[0]).parent === S.body);
      const fwd = fwdOf(ctx, S.body);
      for (const [t, d, k] of jolts) extra.push(...whipBeats(ctx, chains, t, Array.isArray(d) ? d : scale(fwd, d), k));
      ctx.note(`strut_flex ${p.mode}: body '${S.body}' on ${S.list.length} strut(s) (${S.list.map((s) => s.n).join(', ')}), stroke ${(c * f * 100).toFixed(1)} cm${S.wheels.length && p.mode === 'bump' ? `, ${S.wheels.length} wheels spinning` : ''}${chains.length && jolts.length ? `; ${chains.map((ch) => ch[0]).join(', ')} whip` : ''}`);
      return ctx.beats([...suspBeats(S, keys, wig), ...extra]);
    },
  },

  // ============================================================ piston_pump
  piston_pump: {
    summary: 'Pistons pump in their cylinders. crank style: smooth strokes locked to a spinning crank or flywheel (several pistons fire in turn); hammer style: a wind-up, a hard strike to the end of travel, a clunk and rebound, a slow return, with the housing shuddering on each hit.',
    params: {
      pistons: { type: 'strings', desc: 'Piston bones with slide joints (default: slides named piston/ram/plunger/pump/hammer/press, else every slide).' },
      crank: { type: 'string', desc: 'A hinge that turns once per stroke (default: a hinge named crank/flywheel/cam).' },
      style: { type: 'enum', enum: ['crank', 'hammer'], desc: 'Default: crank when there is a crank, else hammer.' },
      slam: { type: 'enum', enum: ['out', 'home'], default: 'out', desc: 'hammer: strike outward (a press, a punch) or draw back and slam home (a pile driver).' },
      rate: { type: 'number', default: 1.25, min: 0.05, desc: 'Strokes per second (times speed; fitted so the loop closes).' },
      stroke: { type: 'number', min: 0, desc: 'Travel in metres (default: 90% of the slide limits, or 8% of the model height).' },
    },
    duration: 2.4,
    example: { op: 'gesture', kind: 'piston_pump', style: 'hammer' },
    build(ctx, p) {
      const slides = ctx.bones().filter((n) => real(ctx, n) && jt(ctx, n) === 'slide');
      let pistons = p.pistons ? needAll(ctx, 'pistons', p.pistons, 'piston') : slides.filter((n) => /piston|ram|plunger|pump|hammer|press|punch/i.test(n));
      if (!pistons.length) pistons = slides.filter((n) => !isSuspension(ctx, n)); // never pump a car's suspension
      if (!pistons.length) throw new Error(`gesture piston_pump: needs a piston: a bone with a slide joint (set_joint {bone, type:'slide', axis:'roll', min, max})${slides.length ? ` (the slides here, ${slides.join(', ')}, carry wheels: they are suspension, see strut_flex)` : ''}; this rig has ${rigList(ctx)}. Name it with the pistons param.`);
      for (const n of pistons) if (jt(ctx, n) !== 'slide') throw new Error(`gesture piston_pump: piston '${n}' has no slide joint (set_joint {bone:'${n}', type:'slide', axis:'roll', min, max})`);
      const crank = p.crank ? needP(ctx, 'crank', p.crank) : named(ctx, /crank|flywheel|cam|drive/i, (n) => jt(ctx, n) === 'hinge')[0] ?? null;
      if (p.crank && jt(ctx, crank) !== 'hinge') throw new Error(`gesture piston_pump: crank '${crank}' needs a hinge joint (set_joint {bone:'${crank}', type:'hinge', axis:'x'})`);
      const style = p.style ?? (crank ? 'crank' : 'hammer');
      const travel = (n) => {
        const j = ctx.bone(n).joint, hi = j.max ?? 0, lo = j.min ?? 0, m = p.stroke != null ? ctx.A(p.stroke) : null;
        if (hi > 1e-6 || lo < -1e-6) {
          const t = hi >= -lo ? hi : lo, want = m != null ? sgn(t) * m : ctx.A(t * 0.9), [v, cut] = clampTo(want, t, 0.92);
          if (cut) clamped.add(n);
          return v;
        }
        return -(m ?? ctx.A(ctx.size * 0.08));
      };
      const clamped = new Set(), rate = p.rate * p.speed;
      const n = Math.max(1, Math.round(rate * ctx.D)), P = ctx.D / n, np = pistons.length, beats = [];
      const house = (pn) => (ctx.bone(pn).parent ? freeHost(ctx, ctx.bone(pn).parent) : null); // what shudders: the first jointless ancestor
      if (style === 'crank') {
        const hz = n / ctx.D;
        // the crank pin: the crank's part farthest off its axis. With one, the piston follows it exactly
        // (Scotch-yoke kinematics: slide value = a.p(theta) - a.p0, the pin's travel along the piston's axis)
        let pin = null;
        if (crank) {
          const k = axisW(ctx, crank), c0 = ctx.head(crank);
          for (const s of ctx.state.solids || []) if (s.bone === crank) {
            const visit = (node) => { if (!node || typeof node !== 'object') return; if (node.prim) { const q = node.prim, cc = Array.isArray(q.center) ? q.center : Array.isArray(q.from) && Array.isArray(q.to) ? scale(add(q.from, q.to), 0.5) : null; if (cc && !q.pattern) { const off = sub(cc, c0), perp = sub(off, scale(k, dot(off, k))); if (len(perp) > (pin ? len(pin) : 1e-3) && (q.radius ?? 1) < 0.6 * len(perp)) pin = perp; } return; } for (const v of Object.values(node)) visit(v); };
            visit(s.csg);
          }
        }
        pistons.forEach((pn, i) => {
          if (pin) {
            const a = axisW(ctx, pn), k = axisW(ctx, crank), A = dot(a, pin), B = dot(a, cross(k, pin)), Rr = Math.hypot(A, B), psi = Math.atan2(A, B) / DEG;
            beats.push({ bone: pn, value: -A, at: 0 });
            beats.push({ bone: pn, wiggle: { value: Rr, hz, fade: 0, phase: psi }, at: [0, ctx.D], note: 'follows the crank pin' });
            const j = ctx.bone(pn).joint;
            if ((j.min != null && -A - Rr < j.min - 1e-4) || (j.max != null && -A + Rr > j.max + 1e-4)) ctx.warn(`piston_pump: the crank pin throws '${pn}' ${(2 * Rr * 100).toFixed(1)} cm, more than its slide limits (${j.min}..${j.max}); it will clip`);
            return;
          }
          const Tr = travel(pn), ph = (360 * i) / np;
          beats.push({ bone: pn, value: Tr / 2, at: 0 });
          beats.push({ bone: pn, wiggle: { value: -Tr / 2, hz, fade: 0, phase: ph + 90 }, at: [0, ctx.D], note: 'value = T/2 (1 - cos crank)' });
        });
        if (crank) {
          beats.push({ bone: crank, value: 360 * n, at: [0, ctx.D], ease: 'linear' });
          const k = axisW(ctx, crank); // flywheels and wheels on parallel axles turn with it
          for (const f of named(ctx, /flywheel|wheel|fan|pulley|cam/i, (x) => x !== crank && jt(ctx, x) === 'hinge' && Math.abs(dot(axisW(ctx, x), k)) > 0.95)) beats.push({ bone: f, value: 360 * n * sgn(dot(axisW(ctx, f), k)), at: [0, ctx.D], ease: 'linear' });
        }
        const hs = [...new Set(pistons.map(house).filter(Boolean))];
        for (const h of hs) beats.push(...rumble(ctx, h, [{ hz: hz * np, move: [0, ctx.A(0.0015 * ctx.size), 0] }, { hz: hz * np * 2, rotate: [ctx.A(0.25), 0, ctx.A(0.2)] }], ctx.D));
        ctx.note(`piston_pump crank: ${np} piston(s) ${pistons.join(', ')}${crank ? ` on crank '${crank}'` : ''}, ${n} strokes per loop`);
        if (clamped.size) ctx.note(`piston_pump: ${[...clamped].join(', ')} already strokes to 92% of its slide limit; amount cannot push it further`);
        return ctx.beats(beats);
      }
      // hammer: wrapped (strokes offset per piston may cross the loop point)
      const starts = ctx.cycleStarts(P);
      pistons.forEach((pn, i) => {
        const Tr = travel(pn), off = (P * i) / np, h = house(pn);
        for (const s0 of starts) {
          const s = s0 + off, ti = p.slam === 'out' ? s + 0.38 * P : s + 0.66 * P;
          if (p.slam === 'out') {
            const j = ctx.bone(pn).joint, wind = Math.max(j.min ?? -Infinity, Math.min(j.max ?? Infinity, -0.12 * Tr));
            beats.push({ bone: pn, value: Math.abs(wind) > 1e-4 ? wind : 0.04 * Tr, at: [s, s + 0.3 * P], note: Math.abs(wind) > 1e-4 ? 'wind-up' : 'creeps out (no room to wind up behind it)' });
            beats.push({ bone: pn, value: Tr, at: [s + 0.3 * P, ti], ease: 'in', note: 'strike' });
            beats.push({ bone: pn, value: 0.88 * Tr, at: [ti, ti + 0.07 * P], ease: 'out', note: 'rebound' });
            beats.push({ bone: pn, value: Tr, at: [ti + 0.07 * P, ti + 0.14 * P], ease: 'in' });
            beats.push({ bone: pn, value: 0, at: [s + 0.64 * P, s + 0.98 * P] });
          } else {
            beats.push({ bone: pn, value: Tr, at: [s, s + 0.5 * P], ease: 'smooth', note: 'draw back' });
            beats.push({ bone: pn, wiggle: { value: 0.015 * Tr, hz: 16, fade: 0.03 }, at: [s + 0.5 * P, s + 0.6 * P] });
            beats.push({ bone: pn, value: 0, at: [s + 0.6 * P, ti], ease: 'in', note: 'slam home' });
            beats.push({ bone: pn, value: 0.07 * Tr, at: [ti, ti + 0.06 * P], ease: 'out' });
            beats.push({ bone: pn, value: 0, at: [ti + 0.06 * P, ti + 0.12 * P], ease: 'in' });
          }
          if (h) beats.push({ bone: h, wiggle: { move: [0, ctx.A(-0.004 * ctx.size), 0], rotate: [ctx.A(0.8), 0, ctx.A(0.5)], hz: 14, decay: 12, fade: 0.01 }, at: [ti, ti + 0.32] });
        }
      });
      ctx.note(`piston_pump hammer (${p.slam}): ${np} piston(s) ${pistons.join(', ')}, ${n} strikes per loop`);
      if (clamped.size) ctx.note(`piston_pump: ${[...clamped].join(', ')} already strikes to 92% of its slide limit; amount cannot push it further`);
      return ctx.beats(beats, { wrap: true });
    },
  },

  // ============================================================ engine_idle
  engine_idle: {
    summary: 'An engine ticking over: the whole body rumbles (fast buzz plus a slow loping rock, seeded, seamless loop) and, if there is an exhaust, puffs of smoke pop out of it in time with the lope, drift back, grow and fade. On a body with struts the wheels stay planted.',
    params: {
      body: { type: 'string', desc: 'What shakes (default: body / chassis / hull / engine, else the root bone).' },
      exhaust: { type: 'point', desc: 'Where the smoke comes out (default: the tail of a bone named exhaust/pipe/stack/chimney/muzzle, else none).' },
      puffs: { type: 'bool', default: true, desc: 'Smoke puffs from the exhaust.' },
      rpm: { type: 'number', default: 1, min: 0.2, desc: 'Idle speed: 2 = a fast idle (more buzz, more puffs), 0.5 = a big lazy diesel (speed multiplies it).' },
      size: { type: 'number', desc: 'Puff radius in metres (default 4.5% of the model height; the cloud grows to about 2.6 times that).' },
      color: { type: 'color', default: '#b9bcc4', desc: 'Smoke colour (#ddd steam, #333 black diesel, #8bd for a cartoon). The puffs are see-through, so a light grey reads as smoke on any background.' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'engine_idle', exhaust: 'exhaust.tail' },
    build(ctx, p) {
      const roots = ctx.bones().filter((n) => real(ctx, n) && !ctx.bone(n).parent);
      const body = p.body ? needP(ctx, 'body', p.body) : ctx.find('body', 'chassis', 'hull', 'engine', '*body*', '*chassis*', '*engine*', 'hips') ?? roots[0];
      if (!body) throw new Error('gesture engine_idle: the rig has no bones to shake');
      const ex = p.exhaust ?? (() => { const b = named(ctx, /exhaust|pipe|stack|chimney|muzzle|funnel/i)[0]; return b ? `${b}.tail` : null; })();
      if (ex != null) pointP(ctx, 'exhaust', ex);
      const A = (x) => ctx.A(x), sz = ctx.size, k = p.rpm, sp = p.speed; // rpm is the engine's character; speed is tempo (every rate)
      const lope = loopHz(ctx, 1.6 * Math.sqrt(k) * sp), wrap = !!(ex && p.puffs), span = wrap ? 3 * ctx.D : ctx.D, W = (hz) => loopHz(ctx, hz * sp);
      const wig = (hz, q) => ({ at: [0, span], hz: W(hz), fade: 0, phase: Math.round((ctx.rand(`r${hz}`) + 1) * 180), ...q });
      const wiggles = [
        wig(13 * k, { dy: A(0.0022 * sz) }), wig(11 * k, { th: A(0.3) }), wig(9.3 * k, { ph: A(0.35) }),
        { at: [0, span], hz: lope, fade: 0, phase: 0, ph: A(0.9), dy: A(0.0015 * sz) }, { at: [0, span], hz: lope * 2, fade: 0, phase: 40, th: A(0.35) },
      ];
      const beats = bodyRock(ctx, body, [], wiggles);
      beats.push(...rumble(ctx, body, [{ hz: 7 * k * sp, rotate: [0, A(0.3), 0] }], span));
      if (wrap) {
        const P0 = ctx.point(ex), carrier = ctx.refBone(ex), d = carrier ? ctx.dir(carrier) : [0, 0, -1];
        const r = p.size ?? Math.max(0.02, sz * 0.045), period = 1 / (2 * lope), n = Math.max(1, Math.round(ctx.D / period));
        const { lanes, life } = puffLanes(n, period, 0.95 / Math.sqrt(k) / sp), puffs = [];
        for (let l = 0; l < lanes; l++) {
          const b = ctx.fxBone('puff', { at: P0, dir: d, length: r * 2 });
          cloud(ctx, b, P0, r, p.color);
          puffs.push(b); beats.push({ bone: b, scale: 0, at: 0 });
        }
        ctx.cycleStarts(period).forEach((s0, i) => {
          const j = i % n, s = s0 + 0.002, big = j % 2 ? 0.75 : 1;
          const drift = add(scale(d, sz * 0.22 * (0.8 + 0.2 * ctx.rand(`d${j}`))), [ctx.rand(`x${j}`) * sz * 0.04, sz * (0.12 + 0.04 * ctx.rand(`y${j}`)), ctx.rand(`z${j}`) * sz * 0.03]);
          beats.push(...puffBeats(puffs[i % lanes], ex, s, { life, drift, grow: 2.6 * big, pop: 0.6 * big, carrier }));
        });
        ctx.note(`engine_idle: '${body}' rumbles; ${n} puffs per loop from ${typeof ex === 'string' ? ex : JSON.stringify(ex)}`);
        return ctx.beats(beats, { wrap: true });
      }
      ctx.note(`engine_idle: '${body}' rumbles${ex ? '' : ' (no exhaust found: give exhaust to add smoke puffs)'}`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ recoil
  recoil: {
    summary: 'A gun fires: a muzzle flash pops, the barrel slams back on its slide and runs out again, the mount kicks up with a snap and settles, smoke puffs drift from the muzzle, and the vehicle rocks back on its suspension. count shots, every seconds apart.',
    params: {
      gun: { type: 'string', desc: 'The gun / barrel bone (default: barrel, gun, cannon, muzzle...).' },
      muzzle: { type: 'point', desc: 'Where the flash comes out (default: the barrel tail, or a muzzle bone).' },
      count: { type: 'number', default: 1, min: 1, desc: 'Shots.' },
      every: { type: 'number', default: 0.7, min: 0.08, desc: 'Seconds between shots.' },
      kick: { type: 'number', min: 0, desc: 'How far the barrel slides back, metres (default: its slide limit, or 25% of the barrel).' },
      flash: { type: 'bool', default: true, desc: 'Muzzle flash.' },
      smoke: { type: 'bool', default: true, desc: 'Smoke puff from the muzzle.' },
    },
    duration: (p) => 0.25 + (p.count - 1) * p.every + 1.35,
    loop: false,
    example: { op: 'gesture', kind: 'recoil', count: 3, every: 0.4 },
    build(ctx, p) {
      const gun = p.gun ? needP(ctx, 'gun', p.gun) : ctx.need('a gun bone', 'barrel', '*barrel*', 'gun', '*gun*', 'cannon', '*cannon*', 'muzzle', '*muzzle*', 'weapon', '*weapon*', 'blaster');
      // all timings are written in the kind's own seconds and mapped onto the clip (speed, duration, into)
      const own = 0.25 + (p.count - 1) * p.every + 1.35, u = ctx.D / own, T = (x) => x * u;
      // the barrel slide: a slide joint at or under the gun, along the gun
      const chain = [gun, ...descendants(ctx, gun)];
      const barrel = chain.find((n) => jt(ctx, n) === 'slide') ?? null;
      const gunBone = barrel ?? gun, d = ctx.dir(gunBone);
      const muzzleBone = chain.find((n) => /muzzle/i.test(n) && n !== gun);
      const muzzle = p.muzzle ?? (muzzleBone ? `${muzzleBone}.tail` : `${gunBone}.tail`);
      const M = pointP(ctx, 'muzzle', muzzle), carrier = ctx.refBone(muzzle) ?? gunBone;
      // the mount that kicks up: the first horizontal hinge at or above the barrel
      const up = [gunBone, ...ancestors(ctx, gunBone)];
      const pitch = up.find((n) => jt(ctx, n) === 'hinge' && Math.abs(axisW(ctx, n)[1]) < 0.5) ?? null;
      const yaw = up.find((n) => jt(ctx, n) === 'hinge' && Math.abs(axisW(ctx, n)[1]) >= 0.5) ?? null;
      // a hand-held gun: the arm kicks (the wrist flips, the elbow bends, the shoulder is shoved back), not just the gun
      const armRe = /hand|wrist|lowerarm|forearm|upperarm|arm/i;
      const arm = pitch ? [] : ancestors(ctx, gun).filter((n) => armRe.test(n) && jt(ctx, n) === 'free').slice(0, 3);
      const ik = arm.length ? ctx.ikTarget(arm[0]) : null;
      const free = pitch || arm.length ? null : up.find((n) => jt(ctx, n) === 'free' && n !== barrel) ?? null;
      const Lb = ctx.length(gunBone), br = boreR(ctx, gunBone, d) ?? Lb * 0.06;
      const kick = (() => {
        if (!barrel) return 0;
        const a = axisW(ctx, barrel), back = -sgn(dot(a, d)), j = ctx.bone(barrel).joint, lim = back > 0 ? j.max : j.min;
        const m = ctx.A(p.kick ?? (lim != null && Math.abs(lim) > 1e-6 ? Math.abs(lim) * 0.9 : Lb * 0.25));
        return back * (lim != null ? Math.min(m, Math.abs(lim)) : m);
      })();
      const climb = ctx.A(7), beats = [];
      const climbSign = pitch ? sgn(cross(axisW(ctx, pitch), d)[1]) : 1;
      // what rocks: a body (on struts if it has them) above the gun
      const body = ancestors(ctx, gun).find((n) => /body|hull|chassis|tank|base|torso|chest/i.test(n) && n !== pitch && n !== yaw) ?? null;
      let S = null; try { S = body ? findStruts(ctx, {}, true) : null; } catch { S = null; }
      if (S && S.body !== body && !ancestors(ctx, gun).includes(S.body)) S = null;
      const dh = horiz(d);
      let flash = null;
      const puffs = [];
      if (p.flash) {
        flash = ctx.fxBone('flash', { parent: carrier, at: M, dir: d, length: Lb * 0.3 });
        const fr = Math.max(br * 1.1, ctx.size * 0.012), fl = Math.max(Lb * 0.35, fr * 4);
        ctx.part(flash, { name: 'flash_core', kind: 'sphere', center: add(M, scale(d, fr * 0.6)), radius: fr * 1.1, segments: 10, color: '#fff2b0', emissive: 'self', glow: 3, material: 'glow' });
        ctx.part(flash, { name: 'flash_cone', kind: 'cone', from: add(M, scale(d, fr * 0.3)), to: add(M, scale(d, fl)), radius: fr * 1.3, segments: 10, color: '#ffb43a', emissive: 'self', glow: 3, material: 'glow' });
        const side = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : UP));
        const sp = add(M, scale(d, fr * 0.5));
        ctx.part(flash, { name: 'flash_spikes', kind: 'cone', from: sp, to: add(add(sp, scale(side, fl * 0.45)), scale(d, fl * 0.2)), radius: fr * 0.55, segments: 6, color: '#ff8a26', emissive: 'self', glow: 2.5, material: 'glow', pattern: { count: 4, axis: d, center: sp } });
        beats.push({ bone: flash, scale: 0, at: 0 });
      }
      // smoke: enough lanes that each puff is gone before its bone is reused (a machine gun gets several)
      const lanes = p.count > 1 ? Math.min(p.count, 6, Math.ceil(1.1 / p.every)) : 1;
      const life = T(p.count > 1 ? Math.min(1.1, lanes * p.every - 0.02) : 1.1);
      if (p.smoke) for (let i = 0; i < lanes; i++) {
        const b = ctx.fxBone('gunsmoke', { at: M, dir: d, length: br * 2 });
        cloud(ctx, b, M, Math.max(br * 1.3, ctx.size * 0.018), '#b4b4ae', 'gunsmoke');
        puffs.push(b); beats.push({ bone: b, scale: 0, at: 0 });
      }
      const rockKeys = [], rockWig = [];
      const kx = cross(d, UP), kAxis = len(kx) > 1e-6 ? norm(kx) : [1, 0, 0]; // turning about it tips the muzzle up
      const E = T(p.every); // seconds between shots on the clip
      for (let i = 0; i < p.count; i++) {
        const ts = T(0.25 + i * p.every);
        const back = Math.min(T(0.42), E * 0.8), wend = Math.min(T(0.5), E);
        if (flash) beats.push({ bone: flash, scale: [1.1, 1.1, 1.1], at: [ts, ts + T(0.017)], ease: 'linear' }, { bone: flash, scale: [1.35, 1.35, 1.35], at: [ts + T(0.017), ts + T(0.05)], ease: 'out' }, { bone: flash, scale: 0, at: [ts + T(0.05), ts + Math.max(T(0.06), Math.min(T(0.1), E * 0.9))], ease: 'in' });
        if (barrel) {
          beats.push({ bone: barrel, value: kick, at: [ts, ts + T(0.035)], ease: 'out', note: 'slams back' });
          beats.push({ bone: barrel, value: 0, at: [ts + Math.max(T(0.04), Math.min(T(0.12), E * 0.25)), ts + Math.max(T(0.07), Math.min(T(0.55), E * 0.85))], ease: 'smooth', note: 'runs out again' });
        }
        if (pitch) {
          beats.push({ bone: pitch, value: climbSign * climb, at: [ts, ts + T(0.05)], ease: 'out' });
          beats.push({ bone: pitch, value: 0, at: [ts + T(0.05), ts + Math.max(back, T(0.06))], ease: 'snap' });
          beats.push({ bone: pitch, wiggle: { value: climb * 0.12, hz: 11, decay: 10, fade: 0.01 }, at: [ts + T(0.05), ts + Math.max(wend, T(0.07))] });
        } else if (arm.length) {
          // the hand flips up first, the forearm a beat later, the shoulder is shoved back last (offset timing)
          arm.forEach((a, k) => {
            const lag = T(0.012 * k), r = sub(M, ctx.head(a)), deg = climb * [1.1, 0.7, 0.45][k];
            const ax = cross(r, add(scale(d, -0.6), scale(UP, 0.8)));
            const rot = len(ax) > 1e-6 ? scale(norm(ax), deg) : scale(kAxis, deg);
            beats.push({ bone: a, rotate: rot, at: [ts + lag, ts + lag + T(0.05)], ease: 'out' });
            beats.push({ bone: a, rotate: [0, 0, 0], at: [ts + lag + T(0.05), ts + Math.max(back, lag + T(0.1))], ease: 'snap' });
          });
          if (ik) beats.push({ bone: ik, by: add(scale(d, -0.035 * ctx.size * p.amount), scale(UP, 0.02 * ctx.size * p.amount)), at: [ts, ts + T(0.05)], ease: 'out' }, { bone: ik, move: [0, 0, 0], at: [ts + T(0.05), ts + Math.max(back, T(0.1))], ease: 'snap' });
        } else if (free) {
          const rot = tipToward(d, UP, climb);
          beats.push({ bone: free, rotate: rot, at: [ts, ts + T(0.05)], ease: 'out' });
          beats.push({ bone: free, rotate: [0, 0, 0], at: [ts + T(0.05), ts + Math.max(back, T(0.06))], ease: 'snap' });
        }
        if (yaw) beats.push({ bone: yaw, wiggle: { value: ctx.A(0.8), hz: 9, decay: 9, fade: 0.01 }, at: [ts, ts + wend] });
        if (puffs.length) {
          const s = ts + T(0.02), b = puffs[i % puffs.length];
          beats.push(...puffBeats(b, muzzle, s, { life, drift: add(scale(d, ctx.size * 0.12), [0, ctx.size * 0.06, 0]), grow: 2.6, pop: 0.9, carrier: ctx.refBone(muzzle) }));
        }
        if (body) { // rock back: the side the gun points at lifts, the other squats
          const k = S ? ctx.A(S.stroke * 0.5) : 0, deg = ctx.A(1.6);
          const lift = (v) => (s) => v * (dot([s.dx, 0, s.dz], dh) / Math.max(S.hz, S.hx));
          const r1 = Math.max(T(0.1), Math.min(T(0.35), E * 0.6)), r2 = Math.max(r1 + T(0.02), Math.min(T(0.62), E * 0.95));
          if (S) rockKeys.push({ at: [ts, ts + T(0.08)], ease: 'out', rise: lift(k) }, { at: [ts + T(0.08), ts + r1], rise: lift(-0.35 * k) }, { at: [ts + r1, ts + r2], rise: lift(0) });
          else {
            const rot = tipToward(UP, scale(dh, -1), deg);
            rockKeys.push({ at: [ts, ts + T(0.08)], ease: 'out', th: rot[0], ph: rot[2] }, { at: [ts + T(0.08), ts + Math.max(T(0.1), Math.min(T(0.45), E * 0.9))], ease: 'snap', th: 0, ph: 0 });
          }
          rockWig.push({ at: [ts, ts + wend], hz: 12, decay: 11, ...(S ? { rise: () => ctx.A(S.stroke * 0.06) } : { dy: ctx.A(0.002 * ctx.size) }) });
        }
      }
      if (body) beats.push(...(S ? suspBeats(S, rockKeys, rockWig) : bodyRock(ctx, body, rockKeys, rockWig)));
      ctx.note(`recoil: gun '${gun}'${barrel ? `, barrel slide '${barrel}' kicks ${(Math.abs(kick) * 100).toFixed(1)} cm` : ''}${pitch ? `, mount '${pitch}' climbs ${climb.toFixed(0)} deg` : ''}${arm.length ? `, the arm kicks (${arm.join(', ')}${ik ? `, IK target '${ik}'` : ''})` : ''}${body ? `, '${body}' rocks${S ? ' on its struts' : ''}` : ''}${p.count > 1 ? `, ${p.count} shots ${E.toFixed(2)} s apart` : ''}`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ servo_scan
  servo_scan: {
    summary: 'A robotic scan: a turret, sensor or head snaps between look positions in quick servo moves (overshoot, a jittery settle, a little hunting twitch while it holds), with the tilt servo lagging a beat behind, and comes back to centre.',
    params: {
      bone: { type: 'string', desc: 'What turns (default: a vertical-axis hinge named turret/head/sensor/camera/dome/radar, else the turret or head bone).' },
      tilt: { type: 'string', desc: 'A pitch hinge that nods on some stops (default: one under the turning bone, if any).' },
      range: { type: 'number', default: 45, min: 1, desc: 'Widest look, degrees either side.' },
      stops: { type: 'number', min: 2, desc: 'Look positions before coming back to centre (default 5; with into or a set duration, as many as fit at about 0.75 s each).' },
    },
    duration: (p) => 0.7 + (p.stops ?? 5) * 0.75,
    example: { op: 'gesture', kind: 'servo_scan', range: 60 },
    build(ctx, p) {
      const vert = (n) => jt(ctx, n) === 'hinge' && Math.abs(axisW(ctx, n)[1]) >= 0.5;
      const yawB = p.bone ? needP(ctx, 'bone', p.bone) : named(ctx, /turret|head|sensor|camera|dome|radar|scanner|eye|neck/i, vert)[0] ?? ctx.bones().find((n) => real(ctx, n) && vert(n)) ?? ctx.need('a turret or head bone', 'turret', '*turret*', 'head', '*sensor*', '*camera*', '*radar*', 'neck');
      const yh = jt(ctx, yawB) === 'hinge';
      if (yh && !vert(yawB)) throw new Error(`gesture servo_scan: '${yawB}' is a hinge about ${JSON.stringify(axisW(ctx, yawB))}, not a vertical axis; give bone a turret (hinge axis 'y') or a free head bone`);
      if (['slide', 'fixed'].includes(jt(ctx, yawB))) throw new Error(`gesture servo_scan: '${yawB}' has a ${jt(ctx, yawB)} joint and cannot turn`);
      const tilt = p.tilt ? needP(ctx, 'tilt', p.tilt) : descendants(ctx, yawB).slice(0, 4).find((n) => jt(ctx, n) === 'hinge' && Math.abs(axisW(ctx, n)[1]) < 0.5) ?? null;
      const tiltSign = tilt ? sgn(cross(axisW(ctx, tilt), ctx.dir(tilt))[1]) : 1;
      // stops: as asked, or as many as fit the clip at a servo's pace (layered into a 1.1 s walk: 2, not a frantic 5)
      const stops = Math.round(p.stops ?? (ctx.baseClip || p.duration != null ? Math.max(2, Math.min(9, Math.round((ctx.D * p.speed - 0.7) / 0.75))) : 5));
      const u = ctx.D / (0.7 + stops * 0.75), T = (x) => x * u, Rg = ctx.A(p.range);
      // the look plan: sweep out one side, across, a far check, then home
      const plan = [];
      for (let i = 0; i < stops - 1; i++) {
        const side = i % 2 ? 1 : -1, far = 0.45 + 0.55 * ((i * 0.618 + 0.3) % 1);
        plan.push({ yaw: side * Rg * far + ctx.rand(`y${i}`) * Rg * 0.08, tilt: i % 3 === 1 ? -8 : i % 3 === 2 ? 5 : 0 });
      }
      plan.push({ yaw: 0, tilt: 0 });
      const beats = [];
      let t = T(0.25), cur = 0, curT = 0;
      const put = (bone, v, at, ease, isTilt) => {
        if (jt(ctx, bone) === 'hinge') beats.push({ bone, value: isTilt ? tiltSign * v : v, at, ease });
        else beats.push({ bone, rotate: isTilt ? [-v, 0, 0] : [0, v, 0], at, ease });
      };
      const jitter = (bone, at, amp) => beats.push({ bone, wiggle: jt(ctx, bone) === 'hinge' ? { value: amp, hz: 13, decay: 14, fade: 0.01 } : { rotate: [0, amp, 0], hz: 13, decay: 14, fade: 0.01 }, at });
      plan.forEach((s, i) => {
        const mv = T(0.1 + Math.abs(s.yaw - cur) / 260), hold = T(0.75) - mv;
        if (!tilt && !yh && s.tilt !== curT) { // a free head: tilt and yaw in one move
          beats.push({ bone: yawB, rotate: [-s.tilt, s.yaw, 0], at: [t, t + mv], ease: 'snap' });
        } else put(yawB, s.yaw, [t, t + mv], 'snap', false);
        jitter(yawB, [t + mv * 0.85, t + mv + T(0.3)], ctx.A(1.4));
        if (tilt && s.tilt !== curT) put(tilt, ctx.A(s.tilt), [t + T(0.07), t + T(0.07) + mv * 0.8], 'snap', true);
        if (i % 2 === 0 && i < plan.length - 1) { // hunting: a tiny correction mid-hold
          const th = t + mv + hold * 0.5;
          put(yawB, s.yaw + ctx.A(2.5) * (ctx.rand(`h${i}`) > 0 ? 1 : -1), [th, th + T(0.06)], 'snap', false);
          put(yawB, s.yaw, [th + T(0.12), th + T(0.18)], 'snap', false);
        }
        cur = s.yaw; curT = s.tilt; t += mv + hold;
      });
      if (tilt) beats.push({ bone: tilt, back: true, at: [ctx.D - T(0.2), ctx.D] });
      beats.push({ bone: yawB, back: true, at: [ctx.D - T(0.12), ctx.D] });
      ctx.note(`servo_scan: '${yawB}' steps through ${plan.length} stops (+-${Rg.toFixed(0)} deg)${tilt ? `, '${tilt}' tilts` : ''}`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ gauge_flicker
  gauge_flicker: {
    summary: 'A dial needle jitters around its reading, surges up into the red, shivers against the stop, drops back with an undershoot, and flickers on. Uses a needle bone (hinge or free); or give at to build a little round gauge (bezel, face, ticks, red zone, needle) on that spot.',
    params: {
      needle: { type: 'string', desc: 'The needle bone (default: needle/pointer/gauge/dial/meter).' },
      at: { type: 'point', desc: 'No needle? Build a gauge here (a joint ref like "body@0.5" or {at, offset}); it rides that bone.' },
      facing: { type: 'vec3', default: [0, 0, 1], desc: 'Built gauge: which way its face looks.' },
      size: { type: 'number', desc: 'Built gauge radius in metres (default 5.5% of the model height).' },
      value: { type: 'number', desc: 'Resting reading, degrees round from the needle\'s rest (default: 70 on a built gauge, 0 on your needle).' },
      surge: { type: 'number', default: 130, desc: 'How far the needle surges, degrees.' },
      axis: { type: 'vec3', desc: 'A free needle bone: the axis it turns about (default: -facing = clockwise seen from the front).' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'gauge_flicker', at: { at: 'body.tail', offset: [0, 0, 0.05] } },
    build(ctx, p) {
      let needle = p.needle ? needP(ctx, 'needle', p.needle) : ctx.find('needle', '*needle*', 'pointer', '*pointer*', '*gauge*', '*dial*', '*meter*');
      let base = p.value ?? 0, top = null; // top: the highest reading the dial allows (a built gauge: the end of its red zone)
      if (!needle) {
        if (p.at == null) throw new Error(`gesture gauge_flicker: needs a needle bone (named needle/pointer/gauge/dial; a hinge, or a free bone) or at: a point to build a gauge on (e.g. at:{at:"body.tail", offset:[0,0,0.05]}); this rig has ${rigList(ctx)}.`);
        const P = pointP(ctx, 'at', p.at), host = ctx.refBone(p.at);
        if (!host) throw new Error('gesture gauge_flicker: at must be a point on a bone ("bone.tail", "bone@0.5" or {at:"bone.mid", offset}) so the gauge rides it');
        const f = norm(p.facing), R = p.size ?? Math.max(0.02, ctx.size * 0.055);
        const upv = Math.abs(f[1]) > 0.9 ? [0, 0, -1] : norm(sub(UP, scale(f, dot(UP, f)))), rt = cross(upv, f);
        const dirAt = (deg) => add(scale(upv, Math.cos(deg * DEG)), scale(rt, Math.sin(deg * DEG)));
        const at = (r, deg, out) => add(add(P, scale(dirAt(deg), r)), scale(f, out));
        ctx.part(host, { name: 'gauge_bezel', kind: 'cylinder', from: add(P, scale(f, -0.3 * R)), to: add(P, scale(f, 0.06 * R)), radius: R * 1.14, segments: 24, color: '#b9bec6', material: 'chrome' });
        ctx.part(host, { name: 'gauge_face', kind: 'cylinder', from: add(P, scale(f, 0.04 * R)), to: add(P, scale(f, 0.08 * R)), radius: R, segments: 24, color: '#efe6cf', material: 'matte' });
        ctx.part(host, { name: 'gauge_ticks', kind: 'sphere', center: at(R * 0.8, -120, 0.09 * R), radius: R * 0.06, segments: 6, color: '#222222', pattern: { count: 7, axis: scale(f, -1), center: add(P, scale(f, 0.09 * R)), degrees: 180 } });
        ctx.part(host, { name: 'gauge_red', kind: 'sphere', center: at(R * 0.8, 75, 0.09 * R), radius: R * 0.075, segments: 6, color: '#d8262a', emissive: 'self', glow: 0.6, pattern: { count: 4, axis: scale(f, -1), center: add(P, scale(f, 0.09 * R)), degrees: 45 } });
        const hub = add(P, scale(f, 0.13 * R));
        needle = ctx.fxBone('needle', { parent: host, at: hub, dir: dirAt(-120), length: R * 0.82 });
        ctx.op('set_joint', { bone: needle, type: 'hinge', axis: scale(f, -1) });
        ctx.part(needle, { name: 'gauge_needle', kind: 'cone', from: hub, to: add(hub, scale(dirAt(-120), R * 0.84)), radius: R * 0.07, tipRadius: R * 0.012, segments: 8, color: '#e2421f', material: 'paint' });
        ctx.part(needle, { name: 'gauge_hub', kind: 'sphere', center: hub, radius: R * 0.11, segments: 10, color: '#18191b', material: 'metal' });
        base = p.value ?? 70; top = 232;
      }
      const t = jt(ctx, needle);
      if (t === 'slide' || t === 'fixed') throw new Error(`gesture gauge_flicker: needle '${needle}' has a ${t} joint; it needs a hinge (or no joint)`);
      const ax = t === 'hinge' ? null : norm(p.axis ?? scale(norm(p.facing), -1));
      const val = (v) => (t === 'hinge' ? { value: v } : { rotate: scale(ax, v) });
      const wv = (v) => (t === 'hinge' ? { value: v } : { rotate: scale(ax, v) });
      const u = ctx.D / 3, T = (x) => x * u, beats = [];
      let S = ctx.A(p.surge);
      if (t === 'hinge') { const j = ctx.bone(needle).joint; if (j.max != null && Math.abs(j.max) > 1) top = top == null ? j.max * 0.92 : Math.min(top, j.max * 0.92); }
      if (top != null) top -= ctx.A(10); // the jitter and the shiver ride on top of the surge
      if (top != null && base + S > top) { S = Math.max(0, top - base); ctx.note(`gauge_flicker: the surge stops at ${top.toFixed(0)} deg, the end of the dial (amount/surge cannot push the needle round past it)`); }
      beats.push({ bone: needle, ...val(base), at: 0 });
      beats.push(...[[7, 2.2], [11.3, 1.3], [1.3, 3.5]].map(([hz, a], i) => ({ bone: needle, at: [0, ctx.D], wiggle: { ...wv(ctx.A(a)), hz: loopHz(ctx, hz), fade: 0, phase: Math.round((ctx.rand(`g${i}`) + 1) * 180) } })));
      beats.push({ bone: needle, ...val(base + S), at: [T(0.55), T(0.82)], ease: 'out', note: 'surges into the red' });
      beats.push({ bone: needle, wiggle: { ...wv(ctx.A(3)), hz: 17, fade: 0.04 }, at: [T(0.82), T(1.35)] });
      beats.push({ bone: needle, ...val(base - S * 0.1), at: [T(1.35), T(1.62)], ease: 'in', note: 'drops back' });
      beats.push({ bone: needle, ...val(base), at: [T(1.62), T(1.95)], ease: 'snap' });
      beats.push({ bone: needle, ...val(base + S * 0.4), at: [T(2.2), T(2.33)], ease: 'out' });
      beats.push({ bone: needle, ...val(base), at: [T(2.33), T(2.65)], ease: 'snap' });
      ctx.note(`gauge_flicker: needle '${needle}' reads ${base} deg, surges ${S.toFixed(0)} deg`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ antenna_whip
  antenna_whip: {
    summary: 'A springy antenna whips after a sudden move: the body lurches (stop = brakes, start = pulls away, hit = a side knock) and the antenna flings the other way, the bend travelling up to the tip, and wobbles out in a decaying ellipse. Works on any antenna / aerial / whip / mast chain.',
    params: {
      chain: { type: 'strings', desc: 'The antenna bones, root to tip (default: every chain named antenna/aerial/whip/mast/feeler/stalk).' },
      jolt: { type: 'enum', enum: ['stop', 'start', 'hit', 'none'], desc: 'What the body does: stop (default) = brakes, start = pulls away, hit = a side knock, none = only the whip (the default with into: the clip itself is the jolt).' },
      dir: { type: 'vec3', desc: 'Direction the tip flings first (default: forward for stop, back for start, to the side for hit).' },
      at: { type: 'number', default: 0.15, min: 0, desc: 'When the jolt happens (s).' },
      hz: { type: 'number', min: 0.2, desc: 'Wobble rate (default from the antenna length).' },
    },
    duration: 2.2,
    loop: false,
    example: { op: 'gesture', kind: 'antenna_whip', jolt: 'stop' },
    build(ctx, p) {
      const chains = antennaChains(ctx, p.chain);
      if (!chains.length) throw new Error(`gesture antenna_whip: needs an antenna chain (free bones named antenna/aerial/whip/mast, root to tip); this rig has ${rigList(ctx)}. Name them with the chain param.`);
      for (const c of chains) for (const n of c) if (['hinge', 'slide', 'fixed'].includes(jt(ctx, n))) throw new Error(`gesture antenna_whip: '${n}' has a ${jt(ctx, n)} joint; antenna bones must be free (ball) to bend`);
      // layered into a clip that already moves (a walk), the clip is the jolt: no extra lurch unless asked for
      const jolt = p.jolt ?? (ctx.baseClip ? 'none' : 'stop');
      const jd = norm(p.dir ?? { stop: [0, 0, 1], start: [0, 0, -1], hit: [1, 0, 0], none: [0, 0, 1] }[jolt]);
      // the lurch is written in the kind's own seconds (2.2 s) and squeezed into shorter clips; the wobble stays physical
      const u = Math.min(1, ctx.D / 2.2), T = (x) => x * u;
      const t0 = Math.min(p.at, ctx.D * 0.5), tw = t0 + T(0.05), beats = [];
      beats.push(...whipBeats(ctx, chains, tw, jd, 1, { hz: p.hz ?? null }));
      let body = null;
      if (jolt !== 'none') {
        // what lurches: the chains' common parent, but never a head or neck (that is the robot's whole body moving)
        body = commonParent(ctx, chains.map((c) => c[0])) ?? ctx.bone(chains[0][0]).parent;
        while (body && /head|neck|skull|helmet/i.test(body) && ctx.bone(body).parent) body = ctx.bone(body).parent;
        if (body && jt(ctx, body) !== 'free') body = freeHost(ctx, body);
        if (body) {
          let S = null; try { S = findStruts(ctx, {}, true); } catch { S = null; }
          if (S && S.body === body) {
            const c = ctx.A(S.stroke * 0.8), dh = horiz(jd), r = (v) => (s) => -v * (dot([s.dx, 0, s.dz], dh) / Math.max(S.hz, S.hx));
            const keys = [{ at: [t0, t0 + T(0.13)], ease: 'out', rise: r(c) }, { at: [t0 + T(0.13), t0 + T(0.45)], rise: r(-0.35 * c) }, { at: [t0 + T(0.45), t0 + T(0.75)], rise: r(0.1 * c) }, { at: [t0 + T(0.75), t0 + T(1.05)], rise: r(0) }];
            fitTravel(S, keys);
            beats.push(...suspBeats(S, keys));
          } else {
            const rot = tipToward(UP, jd, ctx.A(jolt === 'hit' ? 4 : 3));
            beats.push({ bone: body, rotate: rot, at: [t0, t0 + T(0.12)], ease: 'out' }, { bone: body, rotate: [0, 0, 0], at: [t0 + T(0.12), t0 + T(0.6)], ease: 'snap' });
            if (jolt === 'hit') beats.push({ bone: body, wiggle: { move: scale(jd, ctx.A(0.006 * ctx.size)), hz: 9, decay: 9, fade: 0.01 }, at: [t0, t0 + T(0.5)] });
          }
        }
      }
      ctx.note(`antenna_whip: ${chains.map((c) => c.join('>')).join('; ')}${body ? `, '${body}' lurches (${jolt})` : ctx.baseClip && !p.jolt ? ` whips with '${ctx.baseClip}' (give jolt for an extra lurch)` : ''}`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ hatch
  hatch: {
    summary: 'A hatch, door or lid on a hinge pops its latch, swings open, overshoots and bounces against its stop, holds, then lifts a touch and falls shut with a slam, a rebound and a shudder through the body.',
    params: {
      bone: { type: 'string', desc: 'The hatch (default: a hinge named hatch/door/lid/cover/flap/hood/canopy/visor/trunk/panel).' },
      angle: { type: 'number', min: 1, desc: 'How far it opens, degrees (default: its hinge limit, else 100).' },
      axis: { type: 'vec3', desc: 'A free (no joint) hatch bone: the hinge axis (default: the horizontal axis across the bone).' },
      close: { type: 'bool', default: true, desc: 'Close again (false = open and stay open).' },
    },
    duration: (p) => (p.close === false ? 1.8 : 3.6),
    example: { op: 'gesture', kind: 'hatch' },
    build(ctx, p) {
      const re = /hatch|door|lid|cover|flap|hood|bonnet|canopy|visor|trunk|panel|gate/i;
      const bone = p.bone ? needP(ctx, 'bone', p.bone) : named(ctx, re, (n) => jt(ctx, n) === 'hinge')[0] ?? named(ctx, re, (n) => jt(ctx, n) === 'free')[0];
      if (!bone) throw new Error(`gesture hatch: needs a hatch: a bone with a hinge joint (set_joint {bone, type:'hinge', axis:'x', min, max}) named hatch/door/lid/cover/flap; this rig has ${rigList(ctx)}. Name it with the bone param.`);
      const t = jt(ctx, bone);
      if (t === 'slide' || t === 'fixed') throw new Error(`gesture hatch: '${bone}' has a ${t} joint; a hatch needs a hinge`);
      const d = ctx.dir(bone), par = ctx.bone(bone).parent;
      // out: from the parent's middle to the hatch's middle (a lid is above its box, a door in front of its cabinet)
      const out = par ? sub(ctx.point(`${bone}.mid`), ctx.point(`${par}.mid`)) : [0, 0, 0], outP = sub(out, scale(d, dot(out, d)));
      // a free hatch bone: the hinge axis is the one (across the bone) that swings its far edge OUT of the parent;
      // without a parent to judge by, a horizontal axis across the bone
      let a = t === 'hinge' ? axisW(ctx, bone) : norm(p.axis ?? (len(outP) > 0.05 * Math.max(len(out), 1e-6) ? cross(d, outP) : Math.abs(d[1]) > 0.8 ? [1, 0, 0] : cross(UP, horiz(d))));
      // which way is open: the side that swings out of the parent (a lid lifts), the limit's sign when there is one
      const motion = cross(a, d);
      let sign = len(outP) > 1e-6 && Math.abs(dot(motion, norm(outP))) > 0.2 ? sgn(dot(motion, outP)) : Math.abs(motion[1]) > 0.2 ? sgn(motion[1]) : 1;
      let ang = ctx.A(p.angle ?? 100), cut = false;
      if (t === 'hinge') {
        const j = ctx.bone(bone).joint, hi = j.max, lo = j.min;
        if (hi != null || lo != null) {
          const pick = Math.abs(hi ?? 0) >= Math.abs(lo ?? 0) ? hi : lo;
          if (Math.abs(pick) > 1) {
            sign = sgn(pick);
            const room = Math.abs(pick) * 0.88; // the snap overshoot (~10%) then just reaches the stop
            ang = p.angle == null ? ctx.A(room) : ang;
            if (ang > room + 1e-6) { ang = room; cut = true; }
          }
        }
      }
      if (cut) ctx.note(`hatch: '${bone}' opens to ${ang.toFixed(0)} deg, its hinge limit (less the bounce); amount/angle cannot open it further`);
      const V = (v) => (t === 'hinge' ? { value: sign * v } : { rotate: scale(a, sign * v) });
      const W = (v) => (t === 'hinge' ? { value: sign * v } : { rotate: scale(a, sign * v) });
      const own = p.close === false ? 1.8 : 3.6, u = ctx.D / own, T = (x) => x * u, beats = [];
      const body = par ? (ancestors(ctx, bone).find((n) => /body|hull|chassis|case|box|cabinet|cab|base/i.test(n)) ?? par) : null;
      const shudder = (at, k) => body && beats.push({ bone: body, wiggle: { move: [0, -ctx.A(0.0025 * ctx.size) * k, 0], rotate: scale(a, ctx.A(0.5) * k), hz: 13, decay: 12, fade: 0.01 }, at });
      beats.push({ bone, ...V(4), at: [T(0.2), T(0.28)], ease: 'snap', note: 'latch pops' });
      beats.push({ bone, wiggle: { ...W(0.8), hz: 18, decay: 18, fade: 0.01 }, at: [T(0.28), T(0.45)] });
      beats.push({ bone, ...V(ang), at: [T(0.45), T(1.05)], ease: 'snap', note: 'swings open, overshoots the stop' });
      beats.push({ bone, wiggle: { ...W(2.2), hz: 6, decay: 6, fade: 0.02 }, at: [T(0.98), T(1.6)] });
      shudder([T(0.98), T(1.4)], 0.6);
      if (p.close !== false) {
        beats.push({ bone, ...V(ang * 0.97), at: [T(2.15), T(2.4)], ease: 'anticipate', note: 'lifts a touch, lets go' });
        beats.push({ bone, ...V(0), at: [T(2.4), T(2.78)], ease: 'in', note: 'falls shut' });
        beats.push({ bone, ...V(5), at: [T(2.78), T(2.87)], ease: 'out', note: 'rebound' });
        beats.push({ bone, ...V(0), at: [T(2.87), T(2.97)], ease: 'in' });
        beats.push({ bone, ...V(1.6), at: [T(2.97), T(3.02)], ease: 'out', note: 'a smaller second bounce (never into the frame)' }, { bone, ...V(0), at: [T(3.02), T(3.07)], ease: 'in' });
        shudder([T(2.78), T(3.3)], 1);
      }
      ctx.note(`hatch: '${bone}' opens ${ang.toFixed(0)} deg${body ? `, '${body}' shudders` : ''}`);
      return ctx.beats(beats, { loop: p.loop ?? p.close !== false });
    },
  },

  // ============================================================ gear_spin
  gear_spin: {
    summary: 'Gears, cogs, pulleys and fans spin linked: meshing gears turn the other way at their tooth ratio, gears on one axle turn together, the rest follow the driver like a belt. run = steady (whole turns of every gear per loop, so it loops seamlessly); tick = clockwork, one tooth at a time with a snap; spinup = starts from rest, runs, coasts past its mark and rocks back.',
    params: {
      gears: { type: 'strings', desc: 'The hinge bones (default: hinges named gear/cog/wheel/pulley/sprocket/fan/rotor/flywheel/drum).' },
      driver: { type: 'string', desc: 'The gear that sets the speed (default: the first).' },
      mode: { type: 'enum', enum: ['run', 'tick', 'spinup'], default: 'run', desc: 'How they turn.' },
      rps: { type: 'number', default: 0.5, min: 0.01, desc: 'Driver turns per second (run, spinup).' },
      ticks: { type: 'number', default: 2, min: 0.2, desc: 'tick: ticks per second.' },
    },
    duration: (p, ctx) => {
      if (p.mode === 'spinup') return 4;
      const k = gearTrain(ctx, p);
      if (p.mode === 'tick') { const full = (k.N * k.L) / p.ticks; return full <= 24 ? full : 6; }
      return (k.L * Math.max(1, Math.round((2 * p.rps) / k.L))) / p.rps; // whole turns of every gear, about 2 s or more
    },
    example: { op: 'gesture', kind: 'gear_spin' },
    build(ctx, p) {
      const { gears, driver, ratio, how, L, N } = gearTrain(ctx, p), beats = [];
      const rps = p.rps * p.speed, tps = p.ticks * p.speed; // speed is tempo
      if (p.mode === 'run' || p.mode === 'spinup') {
        const turns = (p.mode === 'spinup' ? 0.55 : 1) * rps * ctx.D, R = Math.max(p.mode === 'spinup' ? 2 * L : L, Math.round(turns / L) * L);
        for (const g of gears) {
          const deg = 360 * R * ratio.get(g);
          if (p.mode === 'run') beats.push({ bone: g, value: deg, at: [0, ctx.D], ease: 'linear' });
          else { // speed up (ease in), steady, coast out past the mark and rock back onto it
            const t1 = ctx.D * 0.25, t2 = ctx.D * 0.62, t3 = ctx.D * 0.86, vmax = deg / (0.5 * t1 + (t2 - t1) + 0.5 * (t3 - t2));
            const d1 = 0.5 * vmax * t1, d2 = d1 + vmax * (t2 - t1);
            const over = 8 * ratio.get(g); // coasts past its mark by the same tooth fraction as the driver, so the mesh holds
            beats.push({ bone: g, value: d1, at: [0, t1], ease: 'in' }, { bone: g, value: d2, at: [t1, t2], ease: 'linear' }, { bone: g, value: deg + over, at: [t2, t3], ease: 'out' }, { bone: g, value: deg, at: [t3, ctx.D - 0.02], ease: 'snap' });
          }
        }
        if (p.mode === 'run' && Math.abs(R / ctx.D - rps) > 0.15 * rps) ctx.note(`gear_spin: the driver turns ${R} times in ${ctx.D.toFixed(2)} s so every gear makes whole turns (the loop closes); rps is ${(R / ctx.D).toFixed(2)}`);
        ctx.note(`gear_spin ${p.mode}: driver '${driver}' turns ${R} times per loop; ${gears.filter((g) => g !== driver).map((g) => `${g} x${ratio.get(g).toFixed(2)} (${how.get(g)})`).join(', ') || 'no other gears'}`);
        return ctx.beats(beats, { loop: p.loop ?? p.mode !== 'spinup' });
      }
      // tick: one driver tooth per tick, with a snap and a little shiver
      const nt = Math.max(1, Math.round(tps * ctx.D)), per = ctx.D / nt, step = 360 / N;
      for (const g of gears) {
        const st = step * ratio.get(g);
        for (let i = 0; i < nt; i++) {
          const s = i * per + 0.002, mv = Math.min(0.1, per * 0.35);
          beats.push({ bone: g, value: st * (i + 1), at: [s, s + mv], ease: 'snap' });
          beats.push({ bone: g, wiggle: { value: Math.min(1.5, Math.abs(st) * 0.12), hz: 20, decay: 25, fade: 0.005 }, at: [s + mv, s + mv + 0.15] });
        }
      }
      const seamless = nt % (N * L) === 0;
      if (!seamless && p.loop) ctx.warn(`gear_spin tick: ${nt} ticks per loop is not a whole turn of every gear (${N * L} ticks are, ${((N * L) / tps).toFixed(1)} s), so the loop jumps`);
      if (!seamless && p.loop == null) ctx.note(`gear_spin tick: a seamless loop needs ${N * L} ticks (${((N * L) / tps).toFixed(1)} s), so this one plays once (loop:false)`);
      ctx.note(`gear_spin tick: '${driver}' advances one of ${N} teeth per tick, ${nt} ticks`);
      return ctx.beats(beats, { loop: p.loop ?? seamless });
    },
  },

  // ============================================================ spring_boing
  spring_boing: {
    summary: 'A coil spring is pushed down (squash, a little tremble), lets go, shoots up past its length and boings, wobbling out; whatever sits on top (a head on a spring, a jack-in-the-box, a seat) rides it and wobbles. The spring is a leaf bone that scales along its length (or a slide joint).',
    params: {
      spring: { type: 'string', desc: 'The spring bone (default: spring/coil/bellows/boing).' },
      riders: { type: 'strings', desc: 'Bones that sit on the spring\'s top (default: bones whose head is at the spring\'s tail).' },
      squash: { type: 'number', default: 0.5, min: 0.05, max: 0.95, desc: 'How far it is pushed down: length fraction left (0.5 = half).' },
      boing: { type: 'number', default: 0.35, min: 0, desc: 'How far it overshoots (fraction of its length).' },
    },
    duration: 2.4,
    example: { op: 'gesture', kind: 'spring_boing' },
    build(ctx, p) {
      const spring = p.spring ? needP(ctx, 'spring', p.spring) : (() => { const c = named(ctx, /spring|coil|bellows|boing|pogo/i); return c.find((n) => isLeaf(ctx, n) || jt(ctx, n) === 'slide') ?? c[0]; })();
      if (!spring) throw new Error(`gesture spring_boing: needs a spring: a leaf bone named spring/coil/bellows (it scales along its length; put whatever sits on it on a sibling bone) or a slide joint; this rig has ${rigList(ctx)}. Name it with the spring param.`);
      const slide = jt(ctx, spring) === 'slide';
      if (!slide && !isLeaf(ctx, spring)) throw new Error(`gesture spring_boing: '${spring}' has children (${ctx.children(spring).join(', ')}), so it cannot scale; hang them on the spring's parent (head at the spring's tail) and they ride it, or give it a slide joint`);
      const L = ctx.length(spring), d = ctx.dir(spring), tip = ctx.tail(spring);
      const riders = p.riders ? needAll(ctx, 'riders', p.riders, 'rider')
        : ctx.bones().filter((n) => n !== spring && real(ctx, n) && !ancestors(ctx, spring).includes(n) && dist(ctx.head(n), tip) < 0.18 * L && !ancestors(ctx, n).includes(spring));
      for (const r of riders) if (['hinge', 'slide', 'fixed'].includes(jt(ctx, r))) throw new Error(`gesture spring_boing: rider '${r}' has a ${jt(ctx, r)} joint; riders must be free bones so they can be moved`);
      const u = ctx.D / 2.4, T = (x) => x * u, beats = [];
      let sq = Math.min(1, Math.max(0.08, 1 - ctx.A(1 - p.squash))), bo = ctx.A(p.boing), wobA = null; // never squashed flat or inside out
      if (slide) { // a slide: the travel comes from its limits (and the floor), not the bone length
        const j = ctx.bone(spring).joint, sd = sgn(dot(axisW(ctx, spring), d)), down = (s0) => (s0 - 1) * L * sd; // value for length fraction s0
        const lim = (v) => (v < 0 ? j.min : j.max);
        const room = Math.max(0, Math.min(ctx.head(spring)[1], ctx.tail(spring)[1]) - ctx.floor) / Math.max(1e-6, Math.abs(d[1])); // how far it can sink before it meets the floor
        const cMax = Math.min(lim(down(sq)) != null ? Math.abs(lim(down(sq))) * 0.9 : Infinity, d[1] > 0.3 ? room * 0.9 : Infinity);
        if ((1 - sq) * L > cMax) { sq = 1 - cMax / L; ctx.note(`spring_boing: '${spring}' slides only ${(cMax * 100).toFixed(1)} cm before its stop or the floor, so it squashes that far`); }
        const bMax = lim(down(1 + bo)) != null ? Math.abs(lim(down(1 + bo))) * 0.9 : Infinity;
        if (bo * L > bMax) bo = bMax / L;
        wobA = Math.min(bo, cMax / L); // the boing swings both ways: keep its downswing off the stop and the floor
      }
      const sideA = cross(d, Math.abs(d[1]) > 0.9 ? [0, 0, 1] : UP);
      const bulge = (s) => 1 + 0.25 * (1 - s); // squash & stretch: a fatter coil when squashed
      const put = (s, at, ease) => { // the spring at length fraction s
        if (slide) beats.push({ bone: spring, value: (s - 1) * L * sgn(dot(axisW(ctx, spring), d)), at, ease });
        else { const v = along(d, s, Math.max(0.6, bulge(s))); beats.push({ bone: spring, scale: v, at, ease }); }
        for (const r of riders) beats.push({ bone: r, move: scale(d, (s - 1) * L), at, ease });
      };
      const wob = (amp, at, hz, decay) => {
        if (slide) beats.push({ bone: spring, wiggle: { value: amp * L * sgn(dot(axisW(ctx, spring), d)), hz, decay, fade: 0.015, phase: 90 }, at });
        else beats.push({ bone: spring, wiggle: { scale: along(d, amp, 0), hz, decay, fade: 0.015, phase: 90 }, at });
        for (const r of riders) beats.push({ bone: r, wiggle: { move: scale(d, amp * L), hz, decay, fade: 0.015, phase: 90 }, at });
      };
      put(sq, [T(0.12), T(0.6)], 'smooth');
      if (!slide) beats.push({ bone: spring, wiggle: { scale: along(d, 0.02, 0.015), hz: 16, fade: 0.03 }, at: [T(0.55), T(0.72)] });
      for (const r of riders) beats.push({ bone: r, wiggle: { move: scale(d, 0.02 * L * sq), hz: 16, fade: 0.03 }, at: [T(0.55), T(0.72)], note: 'trembles with the squashed spring' });
      put(1 + bo, [T(0.72), T(0.86)], 'out');
      put(1, [T(0.86), T(0.86)]);
      wob(wobA ?? bo, [T(0.86), ctx.D], 4.2 / u, 3.6 / u);
      for (const r of riders) beats.push({ bone: r, wiggle: { rotate: scale(sideA, ctx.A(7)), hz: 2.7 / u, decay: 2.4 / u, fade: 0.05, phase: 20 }, at: [T(0.8), ctx.D] });
      for (const r of riders) beats.push({ bone: r, wiggle: { rotate: scale(norm(cross(d, sideA)), ctx.A(4)), hz: 3.3 / u, decay: 2.6 / u, fade: 0.08 }, at: [T(0.9), ctx.D] });
      ctx.note(`spring_boing: '${spring}' (${slide ? 'slide' : 'scales'}) squashes to ${(sq * 100).toFixed(0)}% and boings${riders.length ? `; riders ${riders.join(', ')}` : ''}`);
      return ctx.beats(beats);
    },
  },

  // ============================================================ clank_step
  clank_step: {
    summary: 'Layer onto a walk: every footfall lands with a heavy mechanical CLANK: the torso jolts and shudders, the head and arms rattle a beat later, antennae flick. Reads the foot contacts from the walk, so it fits any gait.',
    params: {
      feet: { type: 'strings', desc: 'Foot bones whose touchdowns clank (default: foot.L / foot.R, or every foot / toes leaf).' },
      weight: { type: 'number', default: 1, min: 0, desc: 'How heavy: 2 = a lumbering mech.' },
      dust: { type: 'bool', default: true, desc: 'A puff of grit kicks up where each foot lands.' },
      color: { type: 'color', default: '#c4b498', desc: 'Dust colour (see-through soft puffs).' },
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'clank_step', into: 'walk' },
    build(ctx, p) {
      const clip = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
      if (!clip) throw new Error(`gesture clank_step: layer it onto a walk: into:"walk" (make one first: procedural_clip {kind:"walk"} or gait_clip); clips here: ${ctx.state.clips.map((c) => c.name).join(', ') || 'none'}`);
      const D = ctx.D;
      // the feet: foot.L/R, plus front paws (hand.L/R) that touch the ground in this clip (a quadruped)
      let feet = p.feet ? needAll(ctx, 'feet', p.feet, 'foot') : ['foot.L', 'foot.R', 'hand.L', 'hand.R'].map((r) => (ctx.has(r) ? r : r.startsWith('foot') ? ctx.find(r) : null)).filter(Boolean);
      if (!feet.length) feet = named(ctx, /foot|toe|paw|hoof/i, (n) => isLeaf(ctx, n));
      feet = [...new Set(feet)];
      if (!feet.length) throw new Error(`gesture clank_step: no feet found (foot.L/foot.R or foot/toe bones); this rig has ${rigList(ctx)}. Name them with the feet param.`);
      const hits = [], grounded = new Set();
      for (const f of feet) {
        let cs = ctx.contacts(clip, f);
        const tailY = (W) => ctx.at(W, `${f}.tail`)[1];
        // hands only count when they really reach the floor (a paw), not a humanoid's swinging hand
        if (!p.feet && /hand/i.test(f)) { const lo = Math.min(...[0, 0.25, 0.5, 0.75].map((x) => tailY(ctx.world(clip, x * D)))); if (lo - ctx.floor > 0.06 * ctx.size) continue; }
        if (!cs.length) cs = ctx.contacts(clip, f, { speed: 1e9 }); // an in-place walk: the feet never stop, so touchdown = lowest
        if (cs.length) grounded.add(f);
        for (const c of cs) hits.push({ f, t: ((c.t0 % D) + D) % D, dur: Math.max(0, c.t1 - c.t0), p: c.p });
      }
      if (!hits.length) throw new Error(`gesture clank_step: the feet (${feet.join(', ')}) never touch down in '${clip.name}'; is it a walk?`);
      const W = ctx.A(p.weight), sz = ctx.size, beats = [];
      const torso = ctx.find('spine', 'body', 'chest', 'torso', 'hips'), chest = ctx.find('chest', 'spine_3', 'upperChest');
      const head = ctx.find('head');
      // limbs that carry weight (they have contacts) do not flail: only hanging arms rattle
      const limbOf = (a) => [a, ...descendants(ctx, a)];
      const arms = ['upperArm.L', 'upperArm.R'].map((r) => ctx.find(r)).filter((n, i, a) => n && a.indexOf(n) === i && !/hand/.test(n) && !limbOf(n).some((x) => grounded.has(x)));
      const ant = [...named(ctx, /antenna|aerial|whip|mast/i), ...named(ctx, /^tail_?1$|^tail$/i)];
      // a bone that carries a planted foot (a quadruped's spine carries its forelegs) must not jolt, or the foot skids
      const carries = (b) => [...grounded].some((f) => ancestors(ctx, f).includes(b));
      const free = (n) => n && jt(ctx, n) === 'free' && !carries(n);
      // the weight drop: the torso sinks onto the hips at each touchdown (squash), then springs back. Moving the
      // spine (not the hips) keeps the planted feet exactly where the walk put them.
      const sink = free(torso) && torso !== ctx.find('hips') ? torso : null;
      // dust: soft grit squirts out from under the sole where each foot lands (world-space fx, one per footfall per
      // loop). It is placed under the foot AT TOUCHDOWN (sole centre, between ankle and toe), and on an in-place
      // (treadmill) walk it rides back with that foot for as long as the foot slides back (the treadmill floor moves
      // with the stance foot), so it stays round the foot that struck. On a travelling walk the foot is still: so is the dust.
      const dust = p.dust ? hits.map((h, i) => {
        const tip = ctx.children(h.f).length === 1 && isLeaf(ctx, ctx.children(h.f)[0]) ? ctx.children(h.f)[0] : h.f; // toes
        const sole = (t) => { const W = ctx.world(clip, ((t % D) + D) % D), a = ctx.at(W, `${h.f}.head`), b = ctx.at(W, `${tip}.tail`); return { c: [(a[0] + b[0]) / 2, ctx.floor, (a[2] + b[2]) / 2], a, b }; };
        const S0 = sole(h.t);
        const fl = Math.hypot(S0.b[0] - S0.a[0], S0.b[2] - S0.a[2]), fw = fl > 1e-4 ? [(S0.b[0] - S0.a[0]) / fl, 0, (S0.b[2] - S0.a[2]) / fl] : [0, 0, 1];
        const sd = [fw[2], 0, -fw[0]], r = Math.max(0.015, sz * 0.03), w = Math.max(r * 0.8, fl * 0.24), L = Math.max(r, fl * 0.38);
        const life = Math.min(0.6, D * 0.8), K = 8;
        h.ride = [];
        for (let k = 0, prev = S0.c; k < K; k++) { // follow the sole while it slides backward
          const a = (life * k) / K, b2 = (life * (k + 1)) / K, nx = sole(h.t + b2).c, dv = [nx[0] - prev[0], 0, nx[2] - prev[2]];
          if (dot(dv, fw) >= 0) break;
          h.ride.push({ a, b: b2, d: dv }); prev = nx;
        }
        const b = ctx.fxBone('clank_dust', { at: S0.c, dir: [0, 1, 0], length: r });
        // five balls tucked under the sole: both sides at heel and toe, one at the toe (scaling about the sole centre
        // squirts them out from under it); centres 1.35 r up so even the mist shell stays above the floor
        [[-0.6, 1], [0.45, 1], [-0.6, -1], [0.45, -1], [1.05, 0]].forEach(([u, v], k) => {
          const q = add(S0.c, add(scale(fw, u * L), add(scale(sd, v * w), [0, r * (k % 2 ? 1.45 : 1.35), 0])));
          softBall(ctx, b, `clank_dust_${k}`, q, r * (0.8 + 0.08 * k), p.color, { core: 0.55, haze: 0.24, mist: 0.1 });
        });
        beats.push({ bone: b, scale: 0, at: 0 });
        return b;
      }) : [];
      hits.forEach((h, hi) => {
        for (let k = 0; k < 3; k++) {
          const t = h.t + k * D + 0.004, side = ctx.head(h.f)[0] >= 0 ? 1 : -1;
          if (t > 3 * D) continue;
          if (sink) {
            beats.push({ bone: sink, move: [0, -0.009 * sz * W, 0], at: [t, t + 0.05], ease: 'out', note: 'the weight lands' });
            beats.push({ bone: sink, move: [0, 0, 0], at: [t + 0.05, t + 0.22], ease: 'snap' });
          }
          if (free(torso)) beats.push({ bone: torso, wiggle: { rotate: [W * 3.6, 0, -side * W * 2.2], hz: 11, decay: 12, fade: 0.008 }, at: [t, t + 0.35] });
          if (free(chest) && chest !== torso) beats.push({ bone: chest, wiggle: { rotate: [-W * 2, 0, side * W * 1.3], hz: 15, decay: 15, fade: 0.008 }, at: [t + 0.02, t + 0.3] });
          if (free(head)) beats.push({ bone: head, wiggle: { rotate: [W * 5.5, W * 1.8 * side, side * W * 2.4], hz: 9, decay: 9, fade: 0.01 }, at: [t + 0.045, t + 0.42] });
          for (const a of arms) if (free(a)) beats.push({ bone: a, wiggle: { rotate: [W * 4, 0, W * 4.5 * (ctx.head(a)[0] >= 0 ? 1 : -1)], hz: 8, decay: 8, fade: 0.01 }, at: [t + 0.06, t + 0.45] });
          for (const a of ant) if (free(a)) beats.push({ bone: a, wiggle: { rotate: [W * 12, 0, side * W * 4], hz: 6, decay: 6, fade: 0.01, phase: 0 }, at: [t + 0.05, t + 0.5] });
          if (dust.length) { // squirts out from under the sole and up, billows, rides the floor, thins away
            const b = dust[hi], life = Math.min(0.6, D * 0.8);
            beats.push({ bone: b, scale: 0.75, at: [t, t + 0.04], ease: 'out' }, { bone: b, scale: [1.5 + 0.25 * W, 1.6 + 0.25 * W, 1.5 + 0.25 * W], at: [t + 0.04, t + life * 0.65], ease: 'out' });
            // (the rise is in the y scale: the balls sit above the bone's head on the floor)
            for (const g of h.ride ?? []) beats.push({ bone: b, by: g.d, at: [t + g.a, t + g.b], ease: 'linear' });
            beats.push({ bone: b, scale: 0, at: [t + life * 0.5, t + life], ease: 'in' }, { bone: b, move: [0, 0, 0], at: [t + life + 0.005, t + life + 0.005] });
          }
        }
      });
      if (!beats.length) throw new Error('gesture clank_step: found no free torso, head, arm or antenna bones to jolt');
      ctx.note(`clank_step: ${hits.length} footfalls per loop (${[...new Set(hits.map((h) => h.f))].join(', ')}) clank through ${[sink, torso, chest, head, ...arms, ...ant].filter(free).filter((v, i, a) => a.indexOf(v) === i).join(', ')}${dust.length ? '; dust kicks up at each footfall' : ''}`);
      return ctx.beats(beats, { wrap: true });
    },
  },

  // ============================================================ blinker
  blinker: {
    summary: 'A light flashes: a glowing halo pops on and off over a lamp (blink, a double aircraft strobe, a slow pulse, a rotating beacon beam, or lamps alternating like hazard lights). Uses lamp bones (light/lamp/beacon/led/bulb), or give at to build a lamp there.',
    params: {
      lights: { type: 'strings', desc: 'Lamp bones (default: every bone named light/lamp/beacon/blinker/led/bulb/strobe/siren).' },
      at: { type: 'point', desc: 'No lamp? Build one here (a joint ref; it rides that bone).' },
      facing: { type: 'vec3', default: [0, 1, 0], desc: 'Built lamp: which way it sticks out (up on a roof; [0,0,1] on a front panel).' },
      pattern: { type: 'enum', enum: ['blink', 'double', 'pulse', 'beacon', 'alternate'], default: 'blink', desc: 'How it flashes.' },
      rate: { type: 'number', default: 1.5, min: 0.1, desc: 'Flashes per second (beacon: turns per second).' },
      color: { type: 'color', default: '#ff8a1a', desc: 'Light colour (default orange; #ff3020 red, #30a0ff blue, #fff white strobe). Halos and beams glow in exactly this colour.' },
      size: { type: 'number', desc: 'Lamp radius in metres (default: from the lamp\'s parts, or 2.5% of the model height).' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'blinker', pattern: 'beacon', color: '#ff3020' },
    build(ctx, p) {
      const lights = p.lights ? needAll(ctx, 'lights', p.lights, 'light') : named(ctx, /light|lamp|beacon|blinker|led|bulb|strobe|siren|indicator/i);
      const lamps = [];
      if (!lights.length) {
        if (p.at == null) throw new Error(`gesture blinker: needs a lamp bone (named light/lamp/beacon/led/bulb) or at: a point to build a lamp on; this rig has ${rigList(ctx)}.`);
        const P = pointP(ctx, 'at', p.at), host = ctx.refBone(p.at);
        if (!host) throw new Error('gesture blinker: at must be a point on a bone ("bone.tail" or {at:"bone.mid", offset}) so the lamp rides it');
        const r = p.size ?? Math.max(0.012, ctx.size * 0.025), f = norm(p.facing), F = (k) => scale(f, r * k);
        ctx.part(host, { name: 'lamp_base', kind: 'cylinder', from: add(P, F(-0.2)), to: add(P, F(0.45)), radius: r * 1.15, segments: 16, color: '#30333a', material: 'metal' });
        ctx.part(host, { name: 'lamp_lens', kind: 'sphere', center: add(P, F(0.8)), radius: r, segments: 14, color: p.color, material: 'gloss', opacity: 0.85 });
        lamps.push({ host, c: add(P, F(0.8)), r });
      } else for (const n of lights) { const i = partInfo(ctx, n); lamps.push({ host: n, c: i.c ?? ctx.point(`${n}.mid`), r: p.size ?? i.r ?? Math.max(0.012, ctx.size * 0.025) }); }
      if (p.pattern === 'alternate' && lamps.length < 2) ctx.warn(`blinker alternate: needs two or more lamps to alternate (found ${lamps.length}); it blinks. Give lights:[...] or use pattern 'blink'`);
      const rate = p.rate * p.speed, beats = [], n = Math.max(1, Math.round(rate * ctx.D)), P = ctx.D / n;
      const glow = Math.max(0.3, Math.sqrt(p.amount)); // amount: a bigger, brighter halo
      const wrap = !['beacon', 'pulse'].includes(p.pattern), fr = 1 / (ctx.state.settings?.fps ?? 30);
      lamps.forEach((L, li) => {
        const halo = ctx.fxBone('halo', { parent: L.host, at: L.c, dir: [0, 1, 0], length: L.r });
        // the hot core is over-bright (glow 1.6: its centre whitens like a real bulb); every see-through layer around it
        // is lightPart (dark base + emissive at strength 1), so it keeps the light's own colour instead of going beige
        ctx.part(halo, { name: 'halo_core', kind: 'sphere', center: L.c, radius: L.r * 1.08, segments: 16, color: p.color, emissive: 'self', glow: 1.6, material: 'glow' });
        ctx.part(halo, { name: 'halo_glow', kind: 'sphere', center: L.c, radius: L.r * (1.08 + 0.62 * glow), segments: 16, ...lightPart(p.color, 0.4) });
        if (p.pattern !== 'beacon') { // a flash reads from across a room: a wide faint flare and a four-point star round the lamp
          const f = norm(p.facing ?? UP), u = norm(Math.abs(f[1]) > 0.9 ? cross(f, [0, 0, 1]) : cross(f, UP));
          ctx.part(halo, { name: 'halo_flare', kind: 'sphere', center: L.c, radius: L.r * 3.4 * glow, segments: 16, ...lightPart(p.color, 0.16) });
          if (p.pattern !== 'pulse') ctx.part(halo, { name: 'halo_star', kind: 'cone', from: L.c, to: add(L.c, scale(u, L.r * 7.5 * glow)), radius: L.r * 0.38, tipRadius: 0, segments: 8, ...lightPart(p.color, 0.55), pattern: { count: 4, axis: f, center: L.c } });
        }
        if (p.pattern === 'beacon') {
          const bl = Math.max(L.r * 9, ctx.size * 0.28) * glow; // long enough to read as a sweeping beam, not a blob
          const beam = ctx.fxBone('beam', { parent: L.host, at: L.c, dir: [1, 0, 0], length: L.r * 4 });
          ctx.op('set_joint', { bone: beam, type: 'hinge', axis: 'y' });
          // each beam: bright at the lamp, fading out along its length (four see-through frusta, 55% -> 10%: none casts a shadow), tilted up by
          // its own spread so its lower edge stays level with the lamp: it sweeps over the roof it sits on, not through it
          const r0 = L.r * 0.35, r1 = Math.max(L.r * 1.9, bl * 0.2), x0 = L.r * 0.4, ops = [0.55, 0.42, 0.28, 0.12];
          const at = (x, sx) => { const k = (x - x0) / (bl - x0); return [sx * x, (r1 - r0) * k * 1.1, 0]; };
          const rad = (x) => r0 + ((r1 - r0) * (x - x0)) / (bl - x0);
          for (const [nm, sx] of [['beam', 1], ['beam_b', -1]]) {
            ops.forEach((op, i) => {
              const xa = x0 + ((bl - x0) * i) / ops.length, xb = x0 + ((bl - x0) * (i + 1)) / ops.length;
              ctx.part(beam, { name: `${nm}_${['near', 'mid', 'far', 'end'][i]}`, kind: 'cone', from: add(L.c, at(xa, sx)), to: add(L.c, at(xb, sx)), radius: rad(xa), tipRadius: rad(xb), segments: 18, ...lightPart(p.color, op) });
            });
            // a hot narrow core along the first two thirds: the beam is brightest on its axis, near the lamp
            const xc = x0 + (bl - x0) * 0.65;
            ctx.part(beam, { name: `${nm}_core`, kind: 'cone', from: add(L.c, at(x0, sx)), to: add(L.c, at(xc, sx)), radius: r0 * 0.8, tipRadius: rad(xc) * 0.3, segments: 12, ...lightPart(p.color, 0.45) });
          }
          beats.push({ bone: beam, value: 360 * n, at: [0, ctx.D], ease: 'linear', note: 'rate = turns per second; two beams sweep past twice a turn' });
          beats.push({ bone: halo, scale: 0.85, at: 0 });
          beats.push({ bone: halo, wiggle: { scale: 0.15, hz: 2 * n / ctx.D, fade: 0 }, at: [0, ctx.D] });
          return;
        }
        if (p.pattern === 'pulse') {
          beats.push({ bone: halo, scale: 0.5, at: 0 });
          beats.push({ bone: halo, wiggle: { scale: 0.5, hz: n / ctx.D, fade: 0, phase: -90 }, at: [0, ctx.D] });
          return;
        }
        // blink / double / alternate: written over three loops and wrapped, so a flash near the loop end carries over
        const off = p.pattern === 'alternate' && lamps.length > 1 ? (li % 2) * P * 0.5 : 0;
        beats.push({ bone: halo, scale: 0, at: 0 });
        for (const s0 of ctx.cycleStarts(P)) {
          const s = s0 + off + 0.002;
          // a double strobe is frame-sized: two frames on, two dark, two on (shorter flashes merge in the bake)
          const flashes = p.pattern === 'double' && P >= 12 * fr ? [[s, 2 * fr], [s + 5 * fr, 2 * fr]] : [[s, Math.max(fr, Math.min(P * 0.45, 0.5))]];
          for (const [f, on] of flashes) {
            const pk = Math.min(0.04, on * 0.4), off2 = Math.max(0.6 * fr, Math.min(0.07, P * 0.2));
            beats.push({ bone: halo, scale: 1.25, at: [f, f + pk], ease: 'out' }, { bone: halo, scale: 1, at: [f + pk, f + Math.max(pk + 0.005, Math.min(0.12, on))], ease: 'smooth' });
            beats.push({ bone: halo, scale: 0, at: [f + Math.max(on, pk + 0.01), f + Math.max(on, pk + 0.01) + off2], ease: 'in' });
            if (isLeaf(ctx, L.host) && lights.length) beats.push({ bone: L.host, wiggle: { scale: 0.08, hz: 6, decay: 14, fade: 0.01 }, at: [f, f + Math.min(0.25, P * 0.9)] });
          }
        }
      });
      ctx.note(`blinker ${p.pattern}: ${lamps.length} lamp(s) on ${lamps.map((l) => l.host).join(', ')}, ${n} ${p.pattern === 'beacon' ? 'turns' : 'flashes'} per loop`);
      return ctx.beats(beats, wrap ? { wrap: true } : {});
    },
  },

  // ============================================================ wiper
  wiper: {
    summary: 'Windscreen wipers sweep: out and back with a flick of overshoot at each end where the linkage flexes, a squeaky judder mid-sweep, a beat of lag between the arms and a pause at park.',
    params: {
      wipers: { type: 'strings', desc: 'Wiper arm hinges (default: hinges named wiper/wipe/paddle/sweep).' },
      angle: { type: 'number', default: 95, min: 1, desc: 'Sweep in degrees.' },
      rate: { type: 'number', default: 0.8, min: 0.05, desc: 'Sweeps (out and back) per second.' },
      pause: { type: 'number', default: 0.2, min: 0, desc: 'Seconds parked between sweeps (intermittent wipe: 1.5).' },
    },
    duration: (p) => 2 * (1 / p.rate + p.pause),
    example: { op: 'gesture', kind: 'wiper', rate: 1.2 },
    build(ctx, p) {
      const wipers = p.wipers ? needAll(ctx, 'wipers', p.wipers, 'wiper') : named(ctx, /wiper|wipe|paddle|sweep/i, (n) => jt(ctx, n) === 'hinge');
      if (!wipers.length) throw new Error(`gesture wiper: needs wiper arms: hinge bones named wiper (set_joint {bone, type:'hinge', axis:'z'}); this rig has ${rigList(ctx)}. Name them with the wipers param.`);
      for (const w of wipers) if (jt(ctx, w) !== 'hinge') throw new Error(`gesture wiper: '${w}' needs a hinge joint (set_joint {bone:'${w}', type:'hinge', axis:'z'})`);
      const cyc = (1 / p.rate + p.pause) / p.speed, pause = p.pause / p.speed; // speed is tempo
      const n = Math.max(1, Math.round(ctx.D / cyc)), C = ctx.D / n, sweep = Math.min(C - pause * (C / cyc), C * 0.95), half = sweep / 2, beats = [];
      const cut = [];
      let shown = ctx.A(p.angle);
      wipers.forEach((w, wi) => {
        const j = ctx.bone(w).joint, lim = Math.abs(j.max ?? 0) >= Math.abs(j.min ?? 0) ? j.max : j.min;
        // the snap flicks ~10% past the sweep: keep that inside the hinge's stop
        let ang = ctx.A(p.angle) * (lim != null && Math.abs(lim) > 1 ? sgn(lim) : 1);
        if (lim != null && Math.abs(lim) > 1 && Math.abs(ang) > Math.abs(lim) * 0.88) { ang = sgn(ang) * Math.abs(lim) * 0.88; cut.push(w); shown = Math.abs(ang); }
        const lag = wi * Math.min(0.04, half * 0.1);
        for (let i = 0; i < n; i++) {
          const s = i * C + lag + 0.002;
          beats.push({ bone: w, value: ang, at: [s, s + half * 0.95], ease: 'snap', note: 'out, flicks past the end' });
          beats.push({ bone: w, wiggle: { value: ctx.A(1.2), hz: 16, fade: 0.02 }, at: [s + half * 0.3, s + half * 0.5] });
          const tp = s + 2 * half * 0.86, rb = Math.min(0.06, half * 0.07);
          beats.push({ bone: w, value: 0, at: [s + half, tp], ease: 'out', note: 'back to park' });
          beats.push({ bone: w, value: ang * 0.035, at: [tp, tp + rb], ease: 'out', note: 'bounces off the park stop' }, { bone: w, value: 0, at: [tp + rb, tp + 2 * rb], ease: 'in' });
        }
        beats.push({ bone: w, back: true, at: [ctx.D - 0.01, ctx.D] });
      });
      ctx.note(`wiper: ${wipers.join(', ')} sweep ${shown.toFixed(0)} deg, ${n} per loop${cut.length ? ` (held inside the hinge limit of ${cut.join(', ')})` : ''}`);
      return ctx.beats(beats);
    },
  },
  // ============================================================ telescope
  telescope: {
    summary: 'Telescoping stages shoot out one after another (a periscope, a pop-up mast, a landing leg, a crane boom): each stage snaps to its stop with an overshoot, the top wobbles, a head on top (if it has a turning joint) takes a look round, then the stages drop back in, tip first, and bottom out with a clunk.',
    params: {
      stages: { type: 'strings', desc: 'The slide bones, base to tip (default: the longest chain of slide joints, each hanging off the one before).' },
      look: { type: 'bool', default: true, desc: 'A turning head on top looks left and right while it is up.' },
      hold: { type: 'number', default: 1.2, min: 0, desc: 'Seconds fully out.' },
      retract: { type: 'bool', default: true, desc: 'Come back down (false = go up and stay up).' },
    },
    duration: (p) => 0.3 + 0.45 + p.hold + (p.retract === false ? 0.2 : 0.8),
    example: { op: 'gesture', kind: 'telescope' },
    build(ctx, p) {
      const slide = (n) => jt(ctx, n) === 'slide';
      let stages;
      if (p.stages) {
        stages = needAll(ctx, 'stages', p.stages, 'stage');
        for (const n of stages) if (!slide(n)) throw new Error(`gesture telescope: stage '${n}' needs a slide joint (set_joint {bone:'${n}', type:'slide', axis:'roll', min:0, max})`);
        for (let i = 1; i < stages.length; i++) if (!ancestors(ctx, stages[i]).includes(stages[i - 1])) throw new Error(`gesture telescope.stages: list them base to tip, each riding the one before; '${stages[i]}' does not hang under '${stages[i - 1]}'${ancestors(ctx, stages[i - 1]).includes(stages[i]) ? ` (it is the other way round: try [${[...stages].reverse().map((x) => `'${x}'`).join(', ')}])` : ''}`);
      } else { // the longest parent->child run of slides (suspension struts carrying wheels are not telescopes)
        const all = ctx.bones().filter((n) => real(ctx, n) && slide(n) && !isSuspension(ctx, n));
        const chainUp = (n) => { const c = [n]; for (;;) { const k = ctx.children(c.at(-1)).find(slide); if (!k) break; c.push(k); } return c; };
        stages = all.filter((n) => !slide(ctx.bone(n).parent ?? '')).map(chainUp).sort((a, b) => b.length - a.length)[0] ?? [];
      }
      if (!stages.length) throw new Error(`gesture telescope: needs telescoping stages: bones with slide joints, each child of the one before (set_joint {bone, type:'slide', axis:'roll', min:0, max:0.3}); this rig has ${rigList(ctx)}. Name them with the stages param.`);
      const ext = (n) => { const j = ctx.bone(n).joint, hi = j.max ?? 0, lo = j.min ?? 0; const t = Math.abs(hi) >= Math.abs(lo) ? hi : lo; return Math.abs(t) > 1e-4 ? t * 0.9 : ctx.length(n) * 0.8; };
      const own = 0.3 + 0.45 + p.hold + (p.retract === false ? 0.2 : 0.8), u = ctx.D / own, T = (x) => x * u;
      const beats = [], ns = stages.length, step = T(0.45) / ns, tUp = T(0.3) + step * ns, tDown = tUp + T(p.hold);
      stages.forEach((n, i) => {
        const e = ctx.A(ext(n)), s = T(0.3) + i * step * 0.85, mv = step * 1.4;
        if (i === 0) { // anticipation: settle back a touch before the push (or, stowed against its stop, a hum)
          const j = ctx.bone(n).joint, back = Math.max(j.min ?? -Infinity, Math.min(j.max ?? Infinity, -0.04 * e));
          if (Math.abs(back) > 1e-4) beats.push({ bone: n, value: back, at: [T(0.12), T(0.3)], note: 'settles before the push (anticipation)' });
          else for (const k of [0.1, 0.2]) beats.push({ bone: n, value: 0.012 * e, at: [T(k), T(k + 0.04)], ease: 'out', note: 'rattles in its stop before the push' }, { bone: n, value: 0, at: [T(k + 0.04), T(k + 0.08)], ease: 'in' });
        }
        beats.push({ bone: n, value: e, at: [s, s + mv], ease: 'snap', note: 'shoots out to its stop' });
        beats.push({ bone: n, wiggle: { value: 0.03 * e, hz: 12, decay: 12, fade: 0.01 }, at: [s + mv * 0.8, s + mv + T(0.3)] });
        if (p.retract !== false) {
          const r0 = tDown + (ns - 1 - i) * step * 0.7, r1 = r0 + step * 1.2;
          beats.push({ bone: n, value: 0, at: [r0, r1], ease: 'in', note: 'drops back in' });
          beats.push({ bone: n, value: 0.05 * e, at: [r1, r1 + T(0.06)], ease: 'out' }, { bone: n, value: 0, at: [r1 + T(0.06), r1 + T(0.12)], ease: 'in' });
        }
      });
      // the top sways as it arrives: whatever rides the last stage
      const tip = stages.at(-1);
      // a head that looks round: a vertical hinge on top, or a free bone named like a sensor head
      const head = descendants(ctx, tip).find((n) => jt(ctx, n) === 'hinge' && Math.abs(axisW(ctx, n)[1]) > 0.5) ?? descendants(ctx, tip).find((n) => jt(ctx, n) === 'free' && real(ctx, n) && /head|scope|sensor|camera|eye|lens|dome|radar|turret/i.test(n));
      if (head && p.look && p.hold > 0.4) {
        const a = ctx.A(40), t0 = tUp + T(0.15), hold = T(p.hold) - T(0.3), isH = jt(ctx, head) === 'hinge', V = (v) => (isH ? { value: v } : { rotate: [0, v, 0] });
        beats.push({ bone: head, ...V(a), at: [t0, t0 + hold * 0.22], ease: 'snap' }, { bone: head, ...V(-a), at: [t0 + hold * 0.45, t0 + hold * 0.7], ease: 'snap' }, { bone: head, ...V(0), at: [t0 + hold * 0.82, t0 + hold], ease: 'snap' });
      }
      ctx.note(`telescope: ${stages.join(' > ')} extend${head && p.look ? `, '${head}' looks round` : ''}${p.retract === false ? '' : ' and retract'}`);
      return ctx.beats(beats, { loop: p.loop ?? p.retract !== false });
    },
  },

  // ============================================================ power_down
  power_down: {
    summary: 'A robot runs out of juice: a stutter of servo twitches, then it sags joint by joint (head droops, shoulders and arms drop, the spine slumps, antennae wilt) like the power is draining out; reboot = it hangs there, jerks awake in stiff stepped servo moves, gives a little shake and stands ready again.',
    params: {
      mode: { type: 'enum', enum: ['reboot', 'off'], default: 'reboot', desc: 'off = slump and stay down (one-shot).' },
      sag: { type: 'number', default: 1, min: 0, desc: 'How far it slumps.' },
    },
    duration: (p) => (p.mode === 'off' ? 2.2 : 4.4),
    example: { op: 'gesture', kind: 'power_down', mode: 'reboot' },
    build(ctx, p) {
      const free = (n) => n && jt(ctx, n) === 'free';
      const own = p.mode === 'off' ? 2.2 : 4.4;
      // layered into a short loop (a 1.1 s walk), a 4.4 s collapse would be crammed into one step: span whole loops
      let D = ctx.D;
      if (ctx.baseClip && p.duration == null) {
        const bd = ctx.D, k = Math.max(1, Math.round(own / p.speed / bd));
        if (k > 1) { D = k * bd; ctx.note(`power_down: '${ctx.baseClip}' is ${bd.toFixed(2)} s, so the clip now runs ${k} of its loops (${D.toFixed(2)} s) to give the collapse room`); }
      }
      const fl = ctx.floor, sz = ctx.size;
      const head = ctx.find('head'), neck = ctx.find('neck'), spine = ctx.find('spine', 'body', 'torso'), chest = ctx.find('chest', 'spine_3'), hips = ctx.find('hips', 'pelvis');
      const childOf = (n) => ctx.children(n).find((c) => real(ctx, c) && free(c)) ?? null;
      const lowest = (n) => Math.min(...[n, ...descendants(ctx, n)].filter((c) => real(ctx, c)).map((c) => Math.min(ctx.head(c)[1], ctx.tail(c)[1])));
      // an "arm" that points down to the floor is a foreleg (a quadruped): it stands, it does not hang
      const isLeg = (n) => ctx.dir(n)[1] < -0.6 && lowest(n) - fl < 0.12 * sz;
      const armsAll = ['upperArm.L', 'upperArm.R'].map((r) => ctx.find(r)).filter((n, i, a) => n && a.indexOf(n) === i && !/hand|forearm|lower/i.test(n));
      const arms = armsAll.filter((a) => !isLeg(a)), foreLegs = armsAll.filter(isLeg);
      const fore = ['lowerArm.L', 'lowerArm.R'].map((r) => ctx.find(r)).filter((n, i, a) => n && a.indexOf(n) === i && !armsAll.includes(n) && !foreLegs.some((l) => ancestors(ctx, n).includes(l)));
      const ant = named(ctx, /antenna|aerial|whip|mast/i).filter(free);
      const tails = named(ctx, /^tail_?1?$|tail_1|^tail$/i).filter(free).slice(0, 2);
      // legs: on its own (no clip underneath) the robot sinks at the knees and the feet stay planted, solved exactly
      const legRoots = [...['upperLeg.L', 'upperLeg.R', 'thigh.L', 'thigh.R'].map((n) => (ctx.has(n) ? n : null)).filter(Boolean), ...foreLegs].filter((n, i, a) => a.indexOf(n) === i && free(n));
      const legs = ctx.baseClip ? [] : legRoots.map((u) => { const l = childOf(u); if (!l) return null; return { u, l, e: childOf(l) }; }).filter(Boolean);
      const yz = (v) => [v[1], v[2]], ang2 = (v) => Math.atan2(v[1], v[0]), cr2 = (a, b) => a[0] * b[1] - a[1] * b[0];
      // the two-link solve in the side (y,z) plane: hip lowered by dd, foot where it was; rotations about X keep x exact
      const solve = (L, dd) => {
        const H = yz(ctx.head(L.u)), K = yz(ctx.tail(L.u)), F = yz(ctx.tail(L.l)), Hn = [H[0] - dd, H[1]];
        const a = Math.hypot(K[0] - H[0], K[1] - H[1]), b = Math.hypot(F[0] - K[0], F[1] - K[1]);
        const dv = [F[0] - Hn[0], F[1] - Hn[1]], dl = Math.hypot(...dv);
        if (dl > a + b - 1e-6 || dl < Math.abs(a - b) + 1e-6) return null;
        const x = (a * a - b * b + dl * dl) / (2 * dl), h = Math.sqrt(Math.max(0, a * a - x * x)), ux = [dv[0] / dl, dv[1] / dl], px = [-ux[1], ux[0]];
        const side = sgn(cr2([F[0] - H[0], F[1] - H[1]], [K[0] - H[0], K[1] - H[1]]) || -1); // bend the way it already bends (knees forward)
        let Kn = null;
        for (const sg of [1, -1]) { const c = [Hn[0] + ux[0] * x + px[0] * h * sg, Hn[1] + ux[1] * x + px[1] * h * sg]; if (sgn(cr2(dv, [c[0] - Hn[0], c[1] - Hn[1]]) || side) === side) Kn = c; }
        Kn ??= [Hn[0] + ux[0] * x + px[0] * h, Hn[1] + ux[1] * x + px[1] * h];
        const al = (ang2([Kn[0] - Hn[0], Kn[1] - Hn[1]]) - ang2([K[0] - H[0], K[1] - H[1]])) / DEG;
        const ga = (ang2([F[0] - Kn[0], F[1] - Kn[1]]) - ang2([F[0] - K[0], F[1] - K[1]])) / DEG;
        const w = (x) => ((x + 540) % 360) - 180;
        return { u: w(al), l: w(ga - al), e: w(-ga) };
      };
      const quad = foreLegs.length > 0;
      let drop = legs.length && hips && free(hips) ? ctx.A(p.sag) * sz * (quad ? 0.06 : 0.035) : 0;
      while (drop > 1e-4 && legs.some((L) => !solve(L, drop))) drop *= 0.8;
      // every part: its pose at a fraction k of the full sag (legs re-solved at each fraction, so the feet stay put)
      const S = ctx.A(p.sag), R = (r, k) => r.map((x) => x * S * k);
      const parts = [
        { n: head, rot: [38, 0, 6], lag: 0 }, { n: neck !== head ? neck : null, rot: [14, 0, 0], lag: 0.05 },
        ...arms.map((a) => ({ n: a, rot: [-20, 0, (ctx.head(a)[0] >= 0 ? -1 : 1) * 42], lag: 0.12 })), // drop to the sides, and back against the torso's lean so they hang
        ...fore.map((a) => ({ n: a, rot: [-6, 0, 0], lag: 0.2 })),
        ...(quad ? [] : [{ n: chest !== spine ? chest : null, rot: [14, 0, 0], lag: 0.25 }, { n: spine, rot: [12, 0, -3], lag: 0.32 }]), // a quadruped's spine carries its forelegs: it sinks instead
        ...ant.map((a, i) => ({ n: a, rot: [25 + i * 10, 0, 8], lag: 0.15 + i * 0.05 })),
        ...tails.map((tl) => ({ n: tl, rot: tipToward(ctx.dir(tl), [0, -1, 0], 28), lag: 0.3 })),
      ].filter((q) => free(q.n)).map((q) => ({ ...q, pose: (k) => ({ rotate: R(q.rot, k) }), shake: true }));
      if (drop > 1e-4) {
        parts.push({ n: hips, lag: 0.3, pose: (k) => ({ move: [0, -drop * k, 0] }) });
        for (const L of legs) for (const [b, key] of [[L.u, 'u'], [L.l, 'l'], [L.e, 'e']]) if (b) parts.push({ n: b, lag: 0.3, pose: (k) => { const s = k > 1e-6 ? solve(L, drop * k) : { u: 0, l: 0, e: 0 }; return { rotate: [s ? s[key] : 0, 0, 0] }; } });
      }
      if (!parts.length) throw new Error(`gesture power_down: needs a body to slump (head, spine, arms, free joints); this rig has ${rigList(ctx)}`);
      const u = D / own, T = (x) => x * u, beats = [];
      for (const q of parts) {
        // the stutter: two quick twitches as the power flickers (not on the planted legs)
        if (q.shake) beats.push({ bone: q.n, wiggle: { rotate: R(q.rot, 0.08), hz: 9, noise: true, fade: 0.03 }, at: [T(0.15), T(0.55)] });
        // drains: a quick partial drop, a catch (the servo fights), then it gives up (gravity: ease in)
        const s = T(0.6 + q.lag * 0.8);
        beats.push({ bone: q.n, ...q.pose(0.35), at: [s, s + T(0.15)], ease: 'in' });
        beats.push({ bone: q.n, ...q.pose(0.25), at: [s + T(0.15), s + T(0.3)], ease: 'out', note: 'catches' });
        beats.push({ bone: q.n, ...q.pose(1), at: [s + T(0.42), s + T(0.82)], ease: 'in', note: 'gives up' });
        beats.push({ bone: q.n, ...q.pose(0.93), at: [s + T(0.82), s + T(0.95)], ease: 'out' }, { bone: q.n, ...q.pose(1), at: [s + T(0.95), s + T(1.05)], ease: 'in' });
        if (p.mode !== 'off') { // reboot: stepped servo moves back up, from the core outwards
          const b0 = T(2.75 + (0.35 - q.lag) * 0.7);
          if (q.shake) beats.push({ bone: q.n, wiggle: { rotate: R(q.rot, 0.05), hz: 14, fade: 0.01 }, at: [T(2.55), T(2.75)] });
          [0.62, 0.3, 0].forEach((k, i) => beats.push({ bone: q.n, ...q.pose(k), at: [b0 + i * T(0.22), b0 + i * T(0.22) + T(0.09)], ease: 'snap' }));
          if (q.shake) beats.push({ bone: q.n, wiggle: { rotate: R(q.rot, 0.06), hz: 11, decay: 9, fade: 0.01 }, at: [b0 + T(0.55), b0 + T(1.0)] });
          beats.push({ bone: q.n, back: true, at: [D - T(0.12), D] });
        }
      }
      ctx.note(`power_down ${p.mode}: ${parts.filter((q) => q.shake).map((q) => q.n).join(', ')} sag${drop > 1e-4 ? `; '${hips}' sinks ${(drop * 100).toFixed(1)} cm on bent ${quad ? 'legs' : 'knees'} (feet planted)` : ''}${p.mode === 'off' ? '' : ' and reboot'}`);
      return ctx.beats(beats, { duration: D, loop: p.loop ?? (p.mode !== 'off' && (ctx.baseClip ? ctx.loop : true)) });
    },
  },

  // ============================================================ drive
  drive: {
    summary: 'A vehicle pulls away and brakes: the wheels roll exactly with the distance travelled, the body squats back as it accelerates (nose up), dives on the brakes, lurches forward at the stop and rocks back to rest; antennae whip with every change. go_stop (default) = rev, pull away, cruise, brake; go = pull away and keep going; stop = arrive at speed and brake.',
    params: {
      mode: { type: 'enum', enum: ['go_stop', 'go', 'stop'], default: 'go_stop', desc: 'What it does.' },
      top: { type: 'number', min: 0.01, desc: 'Top speed in m/s (default 1.2 model heights per second; speed multiplies it).' },
      travel: { type: 'bool', default: true, desc: 'Move the whole vehicle forward (root motion). false = it stays put and only the wheels and body act it (a dyno, or layering under a camera move).' },
      struts: { type: 'strings', desc: 'Strut bones (default: as strut_flex finds them).' },
      body: { type: 'string', desc: 'The sprung body (default: the struts\' common parent).' },
    },
    duration: (p) => ({ go_stop: 3.6, go: 2.4, stop: 2.4 }[p.mode]),
    loop: false,
    example: { op: 'gesture', kind: 'drive', mode: 'go_stop' },
    build(ctx, p) {
      const S = findStruts(ctx, p), own = { go_stop: 3.6, go: 2.4, stop: 2.4 }[p.mode], u = ctx.D / own, T = (x) => x * u;
      const fwd = fwdOf(ctx, S.body), v = (p.top ?? 1.2 * ctx.size) * p.speed, c = ctx.A(S.stroke), beats = [];
      const proj = (s) => dot([s.dx, 0, s.dz], fwd), ext = Math.max(1e-3, ...S.list.map((s) => Math.abs(proj(s)))), fr = (s) => proj(s) / ext;
      // phases (clip seconds): rev, accelerate (ease in), cruise (linear), brake (ease out): speed is continuous
      const ph = { go_stop: { a0: 0.3, a1: 1.25, b0: 1.75, b1: 2.45 }, go: { a0: 0.3, a1: 1.4, b0: null, b1: null }, stop: { a0: null, a1: null, b0: 0.4, b1: 1.1 } }[p.mode];
      const segs = []; // [t0, t1, distance at t1, ease]
      let dist = 0;
      const seg = (t0, t1, d, ease) => { if (t1 - t0 < 1e-4) return; dist += d; segs.push([t0, t1, dist, ease]); };
      if (ph.a0 != null) { const ta = T(ph.a1 - ph.a0); seg(T(ph.a0), T(ph.a1), (v * ta) / 2, 'in'); }
      const c0 = ph.a1 != null ? T(ph.a1) : 0, c1 = ph.b0 != null ? T(ph.b0) : ctx.D;
      seg(c0, c1, v * (c1 - c0), 'linear');
      if (ph.b0 != null) { const tb = T(ph.b1 - ph.b0); seg(T(ph.b0), T(ph.b1), (v * tb) / 2, 'out'); }
      // root motion: the topmost bone carries the whole vehicle
      const root = ancestors(ctx, S.body).at(-1) ?? null;
      let travel = p.travel;
      if (travel && !root) { travel = false; ctx.note(`drive: '${S.body}' has no parent bone to carry it, so it drives on the spot (add a root bone above the body for root motion)`); }
      if (travel) for (const [t0, t1, d, ease] of segs) beats.push({ bone: root, move: scale(fwd, d), at: [t0, t1], ease });
      // the wheels roll the distance: same times and eases as the travel, so they never skid
      const roll = cross(UP, fwd);
      for (const w of S.wheels) { const k = sgn(dot(w.ax, roll)) / (w.r * DEG); for (const [t0, t1, d, ease] of segs) beats.push({ bone: w.n, value: d * k, at: [t0, t1], ease }); }
      // the body on its springs: squat (rear down, nose up) while accelerating, dive while braking, rock at the stop
      const squat = (k) => (s) => k * c * (0.35 * (1 + fr(s)) / 2 - 0.6 * (1 - fr(s)) / 2);
      const dive = (k) => (s) => k * c * (-0.85 * (1 + fr(s)) / 2 + 0.4 * (1 - fr(s)) / 2);
      const zero = () => 0, keys = [], wig = [], jolts = [];
      if (ph.a0 != null) {
        wig.push({ at: [T(0.05), T(ph.a0) + T(0.1)], hz: 16, grow: 6, fade: 0.04, dy: ctx.A(0.002 * ctx.size), ph: ctx.A(0.4) }); // the engine revs
        keys.push({ at: [T(ph.a0), T(ph.a0 + 0.25)], ease: 'snap', rise: squat(1) }, { at: [T(ph.a1 - 0.3), T(ph.a1)], rise: squat(0.7) });
        keys.push({ at: [T(ph.a1), T(ph.a1 + 0.2)], rise: squat(-0.3) }, { at: [T(ph.a1 + 0.2), T(ph.a1 + 0.5)], rise: zero });
        jolts.push([T(ph.a0), -1, 0.6], [T(ph.a1), 1, 0.25]);
      }
      if (ph.b0 != null) {
        const b1 = T(ph.b1);
        keys.push({ at: [T(ph.b0), T(ph.b0 + 0.2)], ease: 'out', rise: dive(0.8) }, { at: [T(ph.b0 + 0.2), b1], rise: dive(0.9) });
        keys.push({ at: [b1, b1 + T(0.08)], ease: 'out', rise: dive(1.15), note: 'lurches forward as it stops' }, { at: [b1 + T(0.08), b1 + T(0.4)], rise: dive(-0.45), note: 'rocks back past rest' });
        keys.push({ at: [b1 + T(0.4), b1 + T(0.68)], rise: dive(0.15) }, { at: [b1 + T(0.68), b1 + T(0.98)], rise: zero });
        wig.push({ at: [b1, b1 + T(0.45)], hz: 9, decay: 9, rise: () => 0.06 * c });
        jolts.push([T(ph.b0), 1, 0.45], [b1, 1, 0.7]);
      }
      const f = fitTravel(S, keys, wig);
      beats.push(...suspBeats(S, keys, wig));
      const chains = antennaChains(ctx).filter((ch) => ancestors(ctx, ch[0]).includes(S.body));
      for (const [t, d, k] of jolts) beats.push(...whipBeats(ctx, chains, t, scale(fwd, d), k));
      if (!S.wheels.length) ctx.note('drive: no wheel hinges under the struts, so nothing rolls');
      ctx.note(`drive ${p.mode}: '${S.body}' ${travel ? `travels ${dist.toFixed(2)} m` : 'stays put'} at up to ${v.toFixed(2)} m/s; ${S.wheels.length} wheels roll${f < 0.99 ? `; the squat and dive are held to the struts' travel (${(f * 100).toFixed(0)}%)` : ''}${chains.length ? `; ${chains.map((ch) => ch[0]).join(', ')} whip` : ''}`);
      return ctx.beats(beats, { loop: p.loop ?? false });
    },
  },

  // ============================================================ engine_start
  engine_start: {
    summary: 'An engine starts or stalls. start: the starter cranks (a whine and rhythmic lurches, a cough or two of smoke), it catches with a big lurch and a black puff, and settles into a rumbling idle with regular puffs. stall: the idle falters, sputters with puffs, gives a last big shudder and rocks to rest, a last wisp drifting up. On struts the wheels stay planted.',
    params: {
      mode: { type: 'enum', enum: ['start', 'stall'], default: 'start', desc: 'Start up, or die.' },
      body: { type: 'string', desc: 'What shakes (default: body / chassis / hull / engine, else the root bone).' },
      exhaust: { type: 'point', desc: 'Where the smoke comes out (default: the tail of a bone named exhaust/pipe/stack/chimney, else none).' },
      color: { type: 'color', default: '#4c4c52', desc: 'Smoke colour.' },
      size: { type: 'number', desc: 'Puff radius in metres (default 3% of the model height).' },
    },
    duration: (p) => (p.mode === 'stall' ? 3.2 : 3.4),
    loop: false,
    example: { op: 'gesture', kind: 'engine_start' },
    build(ctx, p) {
      const roots = ctx.bones().filter((n) => real(ctx, n) && !ctx.bone(n).parent);
      const body = p.body ? needP(ctx, 'body', p.body) : ctx.find('body', 'chassis', 'hull', 'engine', '*body*', '*chassis*', '*engine*', 'hips') ?? roots[0];
      if (!body) throw new Error('gesture engine_start: the rig has no bones to shake');
      const ex = p.exhaust ?? (() => { const b = named(ctx, /exhaust|pipe|stack|chimney|funnel/i)[0]; return b ? `${b}.tail` : null; })();
      if (ex != null) pointP(ctx, 'exhaust', ex);
      const own = p.mode === 'stall' ? 3.2 : 3.4, u = ctx.D / own, T = (x) => x * u, A = (x) => ctx.A(x), sz = ctx.size;
      const keys = [], wigs = [], puffT = [], jolts = [];
      const lurch = (t, k, dir = 1, dur = 0.05, back = 0.12) => { keys.push({ at: [T(t), T(t + dur)], ease: 'out', ph: A(1.1 * k * dir), th: A(-0.4 * k), dy: A(0.003 * sz * k) }, { at: [T(t + dur), T(t + dur + back)], ease: 'smooth', ph: 0, th: 0, dy: 0 }); };
      const idle = (t0, t1, k = 1, env = {}) => { // the idle rumble (as engine_idle), fading in or out
        for (const [hz, q] of [[13, { dy: A(0.0022 * sz) }], [11, { th: A(0.3) }], [9.3, { ph: A(0.35) }], [1.6, { ph: A(0.8), dy: A(0.0012 * sz) }]]) wigs.push({ at: [T(t0), T(t1)], hz: hz * k, fade: 0.1, ...env, ...q, phase: Math.round((ctx.rand(`i${hz}`) + 1) * 180) });
      };
      if (p.mode === 'start') {
        wigs.push({ at: [T(0.12), T(1.02)], hz: 19, fade: 0.06, dy: A(0.0008 * sz), th: A(0.12), phase: 0 }); // the starter's whine
        [0.18, 0.36, 0.53, 0.7, 0.86].forEach((t, i) => lurch(t, i === 2 || i === 4 ? 0.9 : 0.5, i % 2 ? -1 : 1)); // rur, rur, rur: compression strokes
        puffT.push([0.55, 0.45, 0.6], [0.88, 0.55, 0.7]); // coughs: [time, size, life]
        lurch(1.05, 3.2, 1, 0.07, 0.45); // it CATCHES
        wigs.push({ at: [T(1.05), T(1.8)], hz: 10, decay: 6, fade: 0.01, ph: A(0.8), th: A(0.3) });
        puffT.push([1.06, 1.4, 1.2], [1.3, 1.0, 1.0]);
        idle(1.2, own, 1.25, { grow: 3, fade: 0.05 }); // revs a touch high, settles into the idle
        for (let t = 1.75; t < own - 0.8; t += 0.32) puffT.push([t, 0.7 + 0.15 * ((t * 7) % 1), 0.85]);
        jolts.push([T(1.05), [1, 0, 0], 0.5]);
      } else {
        idle(0, 1.55, 1, { fade: 0.35 });
        for (let t = 0.12; t < 0.6; t += 0.32) puffT.push([t, 0.7, 0.85]);
        [[0.62, 1, 1], [0.95, 1.3, -1], [1.22, 0.9, 1]].forEach(([t, k, d]) => { lurch(t, k, d, 0.05, 0.16); puffT.push([t + 0.01, 0.9, 0.8]); }); // sputters
        // the last shudder, then it rocks to rest like a stopped pendulum
        keys.push({ at: [T(1.5), T(1.58)], ease: 'out', ph: A(-3), th: A(1.2), dy: A(-0.004 * sz) }, { at: [T(1.58), T(1.95)], ph: A(1.3), th: A(-0.4), dy: 0 },
          { at: [T(1.95), T(2.35)], ph: A(-0.45), th: A(0.15) }, { at: [T(2.35), T(2.85)], ph: 0, th: 0, dy: 0 });
        wigs.push({ at: [T(1.5), T(2.0)], hz: 12, decay: 9, fade: 0.01, dy: A(0.0025 * sz), th: A(0.5) });
        puffT.push([1.52, 1.2, 1.1], [1.75, 0.6, 1.4]); // the last big puff, then a slow wisp
        jolts.push([T(1.5), [-1, 0, 0], 0.55]);
      }
      const beats = bodyRock(ctx, body, keys, wigs);
      const chains = antennaChains(ctx).filter((ch) => ancestors(ctx, ch[0]).includes(body));
      for (const [t, d, k] of jolts) beats.push(...whipBeats(ctx, chains, t, d, k));
      if (ex) { // the smoke: lanes reused once their puff is gone
        const P0 = ctx.point(ex), carrier = ctx.refBone(ex), d = carrier ? ctx.dir(carrier) : [0, 0, -1], r = p.size ?? Math.max(0.015, sz * 0.03);
        const lanes = [];
        puffT.sort((a, b) => a[0] - b[0]).forEach(([t, k, life], i) => {
          const s = T(t), L = T(life);
          let lane = lanes.find((q) => q.free <= s);
          if (!lane) { const b = ctx.fxBone('puff', { at: P0, dir: d, length: r * 2 }); cloud(ctx, b, P0, r, p.color); beats.push({ bone: b, scale: 0, at: 0 }); lane = { b, free: 0 }; lanes.push(lane); }
          lane.free = s + L + 0.02;
          const drift = add(scale(d, sz * 0.2 * (0.8 + 0.2 * ctx.rand(`d${i}`))), [ctx.rand(`x${i}`) * sz * 0.04, sz * (0.12 + 0.05 * k), 0]);
          beats.push(...puffBeats(lane.b, ex, s, { life: Math.min(L, ctx.D - s - 0.01), drift, grow: 1.6 + 1.2 * k, pop: 0.45 * k + 0.2, carrier }));
        });
      }
      ctx.note(`engine_start ${p.mode}: '${body}' ${p.mode === 'start' ? 'cranks, catches and idles' : 'sputters and dies'}${ex ? `; ${puffT.length} puffs from ${typeof ex === 'string' ? ex : JSON.stringify(ex)}` : ' (no exhaust found: give exhaust for smoke)'}${chains.length ? `; ${chains.map((ch) => ch[0]).join(', ')} whip` : ''}`);
      return ctx.beats(beats, { loop: p.loop ?? false });
    },
  },

  // ============================================================ rotor_spin
  rotor_spin: {
    summary: 'Propellers, rotors and fans spin up, run or wind down: a kick and a stutter as it starts, then it accelerates into a see-through blur disc while the airframe leans against the torque and buzzes; winddown slows to a stop and rocks back a touch. Several rotors can counter-rotate (a quadcopter: no net torque).',
    params: {
      rotors: { type: 'strings', desc: 'Rotor hinges (default: hinges named rotor/prop/propeller/blade/fan/turbine/impeller/spinner).' },
      mode: { type: 'enum', enum: ['spinup', 'run', 'winddown'], default: 'spinup', desc: 'spinup and winddown play once; run loops seamlessly.' },
      rps: { type: 'number', default: 4, min: 0.1, desc: 'Top speed, turns per second (speed multiplies it).' },
      blur: { type: 'bool', default: true, desc: 'A see-through blur disc appears when the blades are fast.' },
      alternate: { type: 'bool', default: false, desc: 'Neighbouring rotors turn opposite ways (quadcopters, contra-props).' },
      color: { type: 'color', default: '#cfd4dc', desc: 'Blur disc colour.' },
    },
    duration: (p) => (p.mode === 'run' ? 2 : 3),
    example: { op: 'gesture', kind: 'rotor_spin', mode: 'spinup' },
    build(ctx, p) {
      const hinge = (n) => jt(ctx, n) === 'hinge';
      const rotors = p.rotors ? needAll(ctx, 'rotors', p.rotors, 'rotor') : named(ctx, /rotor|prop|propeller|blade|fan|turbine|impeller|spinner|airscrew/i, hinge);
      if (!rotors.length) throw new Error(`gesture rotor_spin: needs a rotor: a hinge bone (set_joint {bone, type:'hinge', axis:'y'}) named rotor/prop/propeller/fan, with the blades on it; this rig has ${rigList(ctx)}. Name it with the rotors param.`);
      for (const r of rotors) if (!hinge(r)) throw new Error(`gesture rotor_spin: rotor '${r}' needs a hinge joint (set_joint {bone:'${r}', type:'hinge', axis:'y'} for a helicopter rotor, axis:'z' for a nose prop)`);
      const own = p.mode === 'run' ? 2 : 3, u = ctx.D / own, T = (x) => x * u, W = 360 * p.rps * p.speed, beats = [];
      const loop = p.loop ?? p.mode === 'run';
      let torque = [0, 0, 0], totR2 = 0;
      rotors.forEach((r, i) => {
        const a = axisW(ctx, r), c = ctx.head(r), sg = p.alternate && i % 2 ? -1 : 1;
        // the blade tips: the farthest part from the axis (patterns included), and where the blades sit along it
        let R = 0, along = 0, nA = 0;
        const visit = (node) => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(visit); if (node.prim) { const q = node.prim, cc = Array.isArray(q.center) ? q.center : Array.isArray(q.from) && Array.isArray(q.to) ? scale(add(q.from, q.to), 0.5) : null; if (cc) { const off = sub(cc, c), ax = dot(off, a), perp = len(sub(off, scale(a, ax))), e = q.radius ?? (q.size ? Math.max(...q.size) / 2 : 0); if (perp + e > R) R = perp + e; along += ax; nA++; } return; } for (const v of Object.values(node)) visit(v); };
        for (const s of ctx.state.solids || []) if (s.bone === r) visit(s.csg);
        if (!R) R = ctx.length(r);
        torque = add(torque, scale(a, sg * R * R)); totR2 += R * R; // big rotors dominate the reaction torque (a tail rotor barely counts)
        const cen = add(c, scale(a, nA ? along / nA : 0));
        let disc = null;
        if (p.blur) {
          const host = ctx.bone(r).parent;
          disc = ctx.fxBone('blur', { parent: host ?? null, at: cen, dir: a, length: R * 0.2 });
          ctx.part(disc, { name: 'blur_disc', kind: 'cylinder', from: add(cen, scale(a, -R * 0.006)), to: add(cen, scale(a, R * 0.006)), radius: R * 0.98, segments: 32, color: p.color, material: 'gloss', opacity: 0.2 });
          ctx.part(disc, { name: 'blur_tips', kind: 'revolve', from: add(cen, scale(a, -R * 0.01)), to: add(cen, scale(a, R * 0.01)), profile: [[R * 0.78, 0], [R, 0], [R, R * 0.02], [R * 0.78, R * 0.02]], segments: 32, color: p.color, material: 'gloss', opacity: 0.35 });
        }
        const V = (deg) => sg * deg;
        if (p.mode === 'run') {
          const n = Math.max(1, Math.round((W / 360) * ctx.D));
          beats.push({ bone: r, value: V(360 * n), at: [0, ctx.D], ease: 'linear' });
          if (disc) beats.push({ bone: disc, scale: 1, at: 0 });
        } else if (p.mode === 'spinup') {
          // a kick, a stutter back (the engine catching), then constant acceleration (ease in) into a steady spin
          const t0 = T(0.5), t1 = T(2.2), k1 = 25, k2 = 14, d1 = k2 + 0.5 * W * (t1 - t0), d2 = d1 + W * (ctx.D - t1);
          beats.push({ bone: r, value: V(k1), at: [T(0.12), T(0.3)], ease: 'out', note: 'kick' }, { bone: r, value: V(k2), at: [T(0.3), t0], ease: 'smooth' });
          beats.push({ bone: r, value: V(d1), at: [t0, t1], ease: 'in' }, { bone: r, value: V(d2), at: [t1, ctx.D], ease: 'linear' });
          if (disc) beats.push({ bone: disc, scale: 0, at: 0 }, { bone: disc, scale: 0.9, at: [t0 + 0.4 * (t1 - t0), t0 + 0.5 * (t1 - t0)], ease: 'out' }, { bone: disc, scale: 1, at: [t0 + 0.5 * (t1 - t0), t1] });
        } else { // winddown: steady, then decelerate to a stop (ease out), a little rock back on compression
          const t0 = T(0.4), t1 = T(2.4), d0 = W * t0, d1 = d0 + 0.5 * W * (t1 - t0), rb = Math.min(12, 0.04 * W);
          beats.push({ bone: r, value: V(d0), at: [0, t0], ease: 'linear' }, { bone: r, value: V(d1), at: [t0, t1], ease: 'out' });
          beats.push({ bone: r, value: V(d1 - rb), at: [t1, t1 + T(0.25)], ease: 'smooth', note: 'rocks back' }, { bone: r, value: V(d1 - rb * 0.7), at: [t1 + T(0.25), t1 + T(0.5)], ease: 'smooth' });
          if (disc) beats.push({ bone: disc, scale: 1, at: 0 }, { bone: disc, scale: 0.9, at: [t0 + 0.55 * (t1 - t0), t0 + 0.6 * (t1 - t0)] }, { bone: disc, scale: 0, at: [t0 + 0.6 * (t1 - t0), t0 + 0.66 * (t1 - t0)], ease: 'in' });
        }
      });
      // the airframe: leans against the torque while the rotors speed up or slow, and buzzes while they are fast
      const host = freeHost(ctx, ctx.bone(rotors[0]).parent ?? rotors[0]);
      const tq = len(torque) > 0.2 * totR2 ? scale(norm(torque), ctx.A(2.2)) : null; // counter-rotating rotors cancel out
      if (host) {
        const keys = [], wigs = [];
        const K = (v, k) => ({ th: v[0] * k, yaw: v[1] * k, ph: v[2] * k });
        const buzz = { th: ctx.A(0.12), ph: ctx.A(0.12), dy: ctx.A(0.0008 * ctx.size) };
        if (p.mode === 'spinup') {
          if (tq) keys.push({ at: [T(0.5), T(0.8)], ease: 'out', ...K(tq, -1) }, { at: [T(2.2), T(2.6)], ease: 'snap', ...K(tq, 0) });
          wigs.push({ at: [T(1.2), ctx.D], hz: 22, grow: 2, fade: 0.05, ...buzz });
        } else if (p.mode === 'winddown') {
          if (tq) keys.push({ at: [T(0.4), T(0.7)], ease: 'out', ...K(tq, 0.7) }, { at: [T(2.4), T(2.8)], ease: 'snap', ...K(tq, 0) });
          wigs.push({ at: [0, T(2.0)], hz: 22, decay: 1.2, fade: 0.05, ...buzz });
        } else wigs.push({ at: [0, ctx.D], hz: loopHz(ctx, 22), fade: 0, phase: 0, ...buzz });
        beats.push(...bodyRock(ctx, host, keys, wigs));
      }
      ctx.note(`rotor_spin ${p.mode}: ${rotors.join(', ')} at ${(W / 360).toFixed(1)} turns/s${p.blur ? ', blur disc' : ''}${host ? `; '${host}' ${tq && p.mode !== 'run' ? 'leans against the torque and ' : ''}buzzes` : ''}${p.alternate ? ' (counter-rotating)' : ''}`);
      return ctx.beats(beats, { loop });
    },
  },
};
