// gesture family: air - smoke, steam, fire, sparks and other things in the air.
// (Kind format and ctx helpers: core/gestures/index.js. Like fluids, every effect is small fx bones carrying rigid
// parts, animated by beats: grow / flicker / vanish with scale, fly with `by`, spin with chained rotate steps.)
//
// Shared machinery (below, before the kinds):
// - schedule(): the emission pattern of one loop (times + how long each particle lives) is given LANES (fx bones
//   reused by successive particles) by a greedy cyclic packing, so the same particle always rides the same lane in
//   every loop. Written over three loops and wrapped (ctx.beats(..., {wrap:true})), the seam is exact: whatever is
//   in flight at the loop point is the same particle at t = 0 and t = D. Works for irregular patterns (bursts).
// - particle(): a CARRIER fx bone (straight-line drift: wind, launch velocity) with a RISER under it (buoyancy or
//   gravity with its own ease) and LEAVES under that (scale: grow, flicker, crossfade, vanish). Carrier `by` linear +
//   riser `by` ease 'in' is an exact ballistic path (sparks); carrier ease 'in' + riser ease 'out' is a plume that
//   rises, slows and bends downwind (smoke).
// - crossfade: two leaves on one riser, one shrinking while the other grows, read as a colour change (sooty smoke
//   thinning to pale grey, a white-hot spark cooling to red, a flame lick turning to smoke). There is no opacity track.
// - pwig(): periodic pseudo-noise: two or three sine wiggles at WHOLE cycles per loop with seeded phases and no fade,
//   so flames flicker irregularly but the loop is seamless (the beat compiler's noise wiggles are not periodic, and
//   are seeded by beat index, so they would differ between the three wrapped loops).
// - spin(): a continuous turn as chained absolute rotate targets 120 degrees apart (rotate beats slerp the shortest
//   way, so one 360 beat would not move).
// - emitter(): where a point is at clip time t, carried by its bone through the base clip (smoke from a driving
//   car's exhaust trails behind it: particles are world-space fx bones).
import { add, sub, scale, norm, len, cross, dot, quatAxisAngle, quatRotate, closestName, clamp, DEG } from '../math.js';
import { parseColor, parseRef } from '../ops.js';

const G = 9.81;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const rv = (v) => v.map(r4);
const u01 = (x) => (x + 1) / 2; // ctx.rand [-1,1] -> [0,1]

// ---------------------------------------------------------------- small maths
// euler XYZ degrees of a quaternion (inverse of quatFromEuler: R = Rx Ry Rz)
function eulerOf(q) {
  const [x, y, z, w] = q;
  const m13 = 2 * (x * z + y * w), m23 = 2 * (y * z - x * w), m33 = 1 - 2 * (x * x + y * y), m12 = 2 * (x * y - z * w), m11 = 1 - 2 * (y * y + z * z);
  const b = Math.asin(Math.max(-1, Math.min(1, m13)));
  return [Math.atan2(-m23, m33) / DEG, b / DEG, Math.atan2(-m12, m11) / DEG].map((a) => Math.round(a * 100) / 100);
}
// the shortest rotation taking unit a to unit b
function quatBetween(a, b) {
  const d = clamp(dot(a, b), -1, 1);
  if (d > 1 - 1e-9) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) { const ax = Math.abs(a[0]) < 0.9 ? norm(cross(a, [1, 0, 0])) : norm(cross(a, [0, 1, 0])); return quatAxisAngle(ax, Math.PI); }
  return quatAxisAngle(norm(cross(a, b)), Math.acos(d));
}
// euler that turns +Y toward v about the fixed horizontal axis y x h (continuous over the top of an arc)
function alongY(v, hAxis = null) {
  const h = [v[0], 0, v[2]], hl = len(h);
  const axis = hAxis || (hl > 1e-6 ? norm(cross([0, 1, 0], h)) : null);
  if (!axis) return v[1] >= 0 ? [0, 0, 0] : [180, 0, 0];
  return eulerOf(quatAxisAngle(axis, Math.atan2(hl, v[1])));
}
// two unit vectors perpendicular to d
function perp(d) {
  const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(d, a)), v = norm(cross(d, u));
  return [u, v];
}
// a random unit direction inside a cone of half-angle `deg` about d (keys: two jitter values in [-1,1])
function coneDir(d, deg, ra, rb) {
  const [u, v] = perp(d), th = Math.acos(1 - u01(ra) * (1 - Math.cos(deg * DEG))), ph = u01(rb) * 2 * Math.PI;
  return norm(add(scale(d, Math.cos(th)), add(scale(u, Math.sin(th) * Math.cos(ph)), scale(v, Math.sin(th) * Math.sin(ph)))));
}
// colour helpers: k > 0 toward white, k < 0 toward black
function shade(c, k) { const [r, g, b] = parseColor(c, '#888888'); const h = (x) => Math.round(Math.max(0, Math.min(1, k >= 0 ? x + (1 - x) * k : x * (1 + k))) * 255).toString(16).padStart(2, '0'); return `#${h(r)}${h(g)}${h(b)}`; }
function mix(a, b, k) { const A = parseColor(a, '#888888'), B = parseColor(b, '#888888'); const h = (x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0'); return `#${h(A[0] + (B[0] - A[0]) * k)}${h(A[1] + (B[1] - A[1]) * k)}${h(A[2] + (B[2] - A[2]) * k)}`; }

// ---------------------------------------------------------------- rig lookups
// a point param: a bare bone name means its tip; typos get a did-you-mean
function fixPoint(ctx, ref, label) {
  if (Array.isArray(ref) && (ref.length !== 3 || ref.some((x) => typeof x !== 'number' || !Number.isFinite(x)))) throw new Error(`gesture ${ctx.kind}.${label}: expected a point [x,y,z] (three numbers), got ${JSON.stringify(ref)}; or a joint ref like "pipe.tail"`);
  if (ref && typeof ref === 'object' && !Array.isArray(ref) && Array.isArray(ref.at) && ref.at.length !== 3) throw new Error(`gesture ${ctx.kind}.${label}.at: expected [x,y,z], got ${JSON.stringify(ref.at)}`);
  if (ref == null || Array.isArray(ref)) return ref;
  const names = ctx.bones();
  const bad = (bn, what) => { const h = closestName(bn, names); return new Error(`gesture ${ctx.kind}.${label}: no bone '${bn}'${h ? `; did you mean '${h}'?` : ''} (${what}). Bones: ${names.slice(0, 30).join(', ')}${names.length > 30 ? '...' : ''}`); };
  const one = (s) => {
    if (typeof s !== 'string') return s;
    if (ctx.has(s)) return `${s}.tail`;
    const m = parseRef(s);
    if (!m) throw bad(s, 'a point is "bone.head|tail|mid", "bone@0.3", {at, offset} or [x,y,z]');
    if (!ctx.has(m.bone)) throw bad(m.bone, `in '${s}'`);
    return s;
  };
  if (typeof ref === 'string') return one(ref);
  if (typeof ref === 'object') return { ...ref, at: one(ref.at) };
  return ref;
}
function needBone(ctx, what, name) {
  if (ctx.has(name)) return name;
  const names = ctx.bones(), h = closestName(name, names);
  throw new Error(`gesture ${ctx.kind}: no bone '${name}' for ${what}${h ? `; did you mean '${h}'?` : ''}. Bones: ${names.slice(0, 30).join(', ')}${names.length > 30 ? '...' : ''}`);
}
// a bone NAMED like one of `words`, by whole words: the name split on _ . - spaces, digits and camelCase must contain
// the word (or its plural). So 'chimney_top', 'Chimney2', 'leftTorch' match, but 'shoulderblade' is no blade, 'orbit'
// no orb, 'cabin' no bin, 'street' no tree. Earlier words win. -> name or null
const tokens = (n) => n.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_.\-\d]+/).filter(Boolean);
function findWord(ctx, words) {
  const ns = ctx.bones().filter((n) => !ctx.bone(n).fx);
  for (const w of words) {
    const hit = ns.find((n) => n.toLowerCase() === w) || ns.find((n) => tokens(n).some((k) => k === w || k === `${w}s` || k === `${w}es`));
    if (hit) return hit;
  }
  return null;
}
// where an effect comes from: the `from` param, else the tip of a bone found by name, else a teaching error
function source(ctx, p, key, words, what) {
  if (p[key] != null) return p[key];
  const b = findWord(ctx, words);
  if (b) { ctx.note(`${ctx.kind}: ${key} ${b}.tail (found by its name; give ${key} to choose another point)`); return `${b}.tail`; }
  const part = ctx.partNamed(words);
  if (part) { ctx.note(`${ctx.kind}: ${key} at the part '${part.solid}' (found by its name; give ${key} to choose another point)`); return part.ref; }
  const ns = ctx.bones().filter((n) => !ctx.bone(n).fx);
  throw new Error(`gesture ${ctx.kind}: needs ${key} (${what}); found no bone named ${words.slice(0, 7).join(' / ')}. ${ns.length ? `This rig has ${ns.slice(0, 24).join(', ')}${ns.length > 24 ? '...' : ''}. ` : ''}Give ${key}: a joint ref like "pipe.tail" or a point [x,y,z].`);
}
// the way a rig faces (horizontal unit vector): its feet point forward; else head ahead of hips (a quadruped); else +Z
function facing(ctx) {
  const f = ctx.find('foot.L', 'foot.R');
  if (f) { const d = ctx.dir(f), h = [d[0], 0, d[2]]; if (len(h) > 0.3) return norm(h); }
  const hd = ctx.find('head'), hp = ctx.find('hips');
  if (hd && hp) { const d = sub(ctx.head(hd), ctx.head(hp)), h = [d[0], 0, d[2]]; if (len(h) > 0.3 * Math.max(1e-6, len(d))) return norm(h); }
  return [0, 0, 1];
}
// the flesh blob (ellipsoid / sphere / capsule shape) on a bone: {c: centre, r: [rx,ry,rz]} or null
function fleshOf(ctx, bone) {
  for (const s of ctx.state.shapes || []) {
    if (s.bone !== bone && !(s.bones || []).includes(bone)) continue;
    try {
      if (s.kind === 'ellipsoid' && s.radii) return { c: ctx.point(s.center), r: [...s.radii] };
      if (s.kind === 'sphere' && s.radius) return { c: ctx.point(s.center), r: [s.radius, s.radius, s.radius] };
      if (s.kind === 'capsule' && s.from && s.to) { const a = ctx.point(s.from), b = ctx.point(s.to), r = Math.max(...[s.radius].flat()); return { c: scale(add(a, b), 0.5), r: [0, 1, 2].map((i) => Math.abs(a[i] - b[i]) / 2 + r) }; }
    } catch { /* not a point */ }
  }
  return null;
}
// how far an ellipsoid of radii r reaches along unit u
const reach = (r, u) => Math.hypot(r[0] * u[0], r[1] * u[1], r[2] * u[2]);
// one bake frame (s) plus a hair. A teleporting particle (respawn, reset) stays at scale 0 this long on either side of
// the jump, so the 30 fps baked clip (played back with linear interpolation) never shows it sliding back to its emitter.
function hop(ctx) { const fps = ctx.state.settings?.fps ?? 30, n = Math.max(2, Math.round(ctx.D * fps)); return ctx.D / n + 0.004; }
// a solid's primitive spec (booleans nest): the first primitive
function primOf(s) { let c = s.csg || s; for (let k = 0; k < 8 && c && !c.kind; k++) c = c.prim || c.a || c.args?.[0] || null; return c && c.kind ? c : null; }
// about how wide a bone's rigid parts are (radius, m): a chimney's flue, a pipe's bore, a log pile. null if none.
// (the furthest its parts reach from the bone's axis line: a box flue's half width, a log pile's spread)
function boneWidth(ctx, bone) {
  if (!bone) return null;
  const h = ctx.head(bone), d = ctx.dir(bone);
  const off = (q) => { try { const v = sub(Array.isArray(q) ? q : ctx.point(q), h); return len(sub(v, scale(d, dot(v, d)))); } catch { return 0; } };
  let R = 0;
  for (const s0 of ctx.state.solids || []) {
    if (s0.bone !== bone) continue;
    const s = primOf(s0);
    if (!s) continue;
    if ((s.kind === 'cylinder' || s.kind === 'cone') && s.radius && s.from && s.to) R = Math.max(R, off(s.from) + s.radius, off(s.to) + (s.tipRadius ?? s.radius));
    else if (s.kind === 'revolve' && Array.isArray(s.profile) && s.from) R = Math.max(R, off(s.from) + Math.max(...s.profile.map((q) => q[0])));
    else if (s.kind === 'sphere' && s.radius && s.center) R = Math.max(R, off(s.center) + s.radius);
    else if (s.kind === 'box' && s.size && s.center) R = Math.max(R, off(s.center) + Math.min(s.size[0], s.size[2]) / 2);
  }
  return R > 0 ? R : null;
}

// the world position of a point (and its bone's direction) at clip time t, carried through the base clip
function emitter(ctx, ref) {
  const bn = ctx.refBone(ref), P0 = ctx.point(ref), d0 = bn ? ctx.dir(bn) : [0, 1, 0];
  const base = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
  if (!bn || !base) return { bone: bn, P0, at: () => P0, dir: () => d0, q: () => [0, 0, 0, 1], moving: false };
  const D = base.duration || ctx.D, memo = new Map();
  const W = (t) => { const u = ((t % D) + D) % D, k = Math.round(u * 1e4); if (!memo.has(k)) memo.set(k, ctx.world(base, u)); return memo.get(k); };
  return {
    bone: bn, P0, moving: true,
    // (a one-off effect that is moved to its start reads the bone where it will be then)
    at: (t) => ctx.at(W(t + (ctx.startAt || 0)), ref),
    dir: (t) => norm(quatRotate(W(t + (ctx.startAt || 0)).get(bn).q, d0)),
    q: (t) => W(t + (ctx.startAt || 0)).get(bn).q, // the bone's turn from its bind pose
  };
}

// ---------------------------------------------------------------- loops
// Lanes for one loop's emission pattern. items: [{t (0..D), life (s the lane is busy)}]. Each item gets a lane so that
// no two items on a lane overlap on the loop circle; the same item uses the same lane in every loop. -> {lanes, items}
// (ctx.particles: emit fewer, evenly through the pattern, until at most that many are alive at once; .thinned = how
// many times fewer, for effects that make each one bigger)
function schedule(ctx, items, opts = {}) {
  const all = lanesFor(ctx, items, opts), most = ctx.particles;
  if (!most || all.lanes <= most) return all;
  let f = most / all.lanes, out = all;
  for (let i = 0; i < 16 && out.lanes > most; i++, f *= 0.85) out = lanesFor(ctx, items.filter((_, j) => Math.floor(j * f) > Math.floor((j - 1) * f)), { ...opts, quiet: true });
  return { ...out, thinned: items.length / out.items.length };
}
function lanesFor(ctx, items, { gap = null, maxLife = null, quiet = false } = {}) {
  gap ??= 2 * hop(ctx) + 0.01; // a lane's next particle may appear only after the last one was hidden for a frame
  const D = ctx.D, cap = maxLife ?? D - gap - 1e-3;
  let clipped = 0;
  const busy = [];
  const out = items.map((it, j) => {
    let life = it.life;
    if (life > cap) { life = cap; clipped++; }
    const a = ((it.t % D) + D) % D, L = life + gap;
    const free = (iv) => iv.every(([b, M]) => { const d1 = (((b - a) % D) + D) % D, d2 = (((a - b) % D) + D) % D; return d1 >= L && d2 >= M; });
    let lane = busy.findIndex(free);
    if (lane < 0) { lane = busy.length; busy.push([]); }
    busy[lane].push([a, L]);
    return { ...it, t: a, life, k: j, lane };
  });
  if (clipped && !quiet) ctx.note(`${ctx.kind}: ${clipped} effect(s) were cut to ${cap.toFixed(2)} s to fit the ${D.toFixed(2)} s loop (give a longer duration for longer trails)`);
  // every emission over the three-loop wrap span
  const all = [];
  for (let m = 0; m < 3; m++) for (const it of out) all.push({ ...it, s: it.t + m * D + 0.001, m });
  all.sort((x, y) => x.s - y.s);
  return { lanes: busy.length, items: out, all };
}
// n evenly spaced emission times per loop with a little seeded jitter (keyed by place in the loop)
function evenTimes(ctx, every, jit = 0.3, key = 'e') {
  const n = Math.max(1, Math.round(ctx.D / every)), P = ctx.D / n, out = [];
  for (let i = 0; i < n; i++) out.push(i * P + (i ? ctx.rand(`${key}${i}`) * P * jit : 0));
  return { n, P, times: out };
}
// periodic wiggle over the span (whole cycles per loop, no fade)
function loopWig(ctx, bone, w, hz, span) {
  const k = Math.max(1, Math.round(hz * ctx.D));
  return { bone, wiggle: { ...w, hz: k / ctx.D, fade: 0 }, at: [0, span] };
}
// periodic pseudo-noise: three loop wiggles at unrelated whole-cycle rates near hz, seeded phases. w = amplitudes
function pwig(ctx, bone, w, hz, span, key) {
  const out = [], rates = [1, 1.73, 2.91], amps = [0.6, 0.3, 0.18];
  rates.forEach((r, i) => {
    const a = {};
    for (const [f, v] of Object.entries(w)) a[f] = Array.isArray(v) ? v.map((x) => x * amps[i]) : v * amps[i];
    out.push(loopWig(ctx, bone, { ...a, phase: u01(ctx.rand(`${key}p${i}`)) * 360, spread: 1.3 + i }, hz * r * (1 + 0.08 * ctx.rand(`${key}r${i}`)), span));
  });
  return out;
}
// a continuous turn of `deg` degrees about a world axis over [t0, t1] as chained absolute rotate targets
function spin(beats, bone, axis, deg, t0, t1, from = 0) {
  const n = Math.max(1, Math.ceil(Math.abs(deg) / 120)), ax = norm(axis);
  for (let i = 1; i <= n; i++) {
    const a = from + (deg * i) / n;
    beats.push({ bone, rotate: eulerOf(quatAxisAngle(ax, a * DEG)), at: [t0 + ((t1 - t0) * (i - 1)) / n, t0 + ((t1 - t0) * i) / n], ease: 'linear' });
  }
}

// ---------------------------------------------------------------- particles
// carrier (world, or riding `parent`) -> riser -> leaves {name: [part specs]} (parts are given at P)
function particle(ctx, tag, P, leaves, { parent = null, riser = true, len: L = 0.03 } = {}) {
  const c = ctx.fxBone(`${tag}_c`, { parent, at: P, length: L });
  const r = riser ? ctx.fxBone(`${tag}_r`, { parent: c, at: P, length: L }) : c;
  const out = { c, r, leaves: {} };
  for (const [nm, parts] of Object.entries(leaves)) {
    const b = ctx.fxBone(`${tag}${nm ? '_' + nm : ''}`, { parent: r, at: P, length: L });
    for (const sp of parts) ctx.part(b, { name: b, ...sp });
    out.leaves[nm] = b;
  }
  return out;
}
// put a particle (unseen) back at its bind place one bake frame after it died at tDeath (its scale reached 0)
function resetP(ctx, beats, q, tDeath) {
  const t = tDeath + hop(ctx);
  for (const b of Object.values(q.leaves)) beats.push({ bone: b, scale: 0, at: t }, { bone: b, rotate: [0, 0, 0], at: t }, { bone: b, move: [0, 0, 0], at: t });
  beats.push({ bone: q.c, move: [0, 0, 0], at: t });
  if (q.r !== q.c) beats.push({ bone: q.r, move: [0, 0, 0], at: t });
}
// a soft cloud puff: overlapping see-through matte spheres around P (n lumps, seeded layout)
function cloud(ctx, P, r, color, opacity, key, n = 5, segments = 12, extra = null) {
  // soft: shaded round, and one faint shell round the whole puff, so it reads as vapour and not as a pile of balls (at
  // game detail one ball and its shell: the same triangles as the two lumps the older look draws). A puff already faint
  // (stink fumes, steam's haze) stays plain: shaded round, a ball in its shell lines up into one flat disc
  const soft = ctx.soft && opacity > 0.2;
  const look = soft ? { smooth: true } : {};
  if (ctx.game) n = soft ? 1 : Math.min(n, 2);
  const out = [{ kind: 'sphere', center: P, radius: r4(r), segments, color, material: 'matte', opacity, ...look, ...extra }];
  for (let i = 1; i < n; i++) {
    const a = (i / (n - 1)) * 2 * Math.PI + ctx.rand(`${key}a${i}`) * 0.6, e = ctx.rand(`${key}e${i}`) * 0.7;
    const off = [Math.cos(a) * Math.cos(e) * r * 0.62, Math.sin(e) * r * 0.55 + r * 0.12, Math.sin(a) * Math.cos(e) * r * 0.62];
    out.push({ kind: 'sphere', center: rv(add(P, off)), radius: r4(r * (0.55 + 0.2 * u01(ctx.rand(`${key}s${i}`)))), segments, color, material: 'matte', opacity, ...look, ...extra });
  }
  if (soft) out.push({ kind: 'sphere', center: rv(add(P, [0, r * 0.12, 0])), radius: r4(r * 1.35), segments, color, material: 'matte', opacity: r4(opacity * 0.4), ...look, ...extra });
  return out;
}
// a teardrop flame body: a revolve from `base` up `h`, widest r at 35%, pointed tip
const teardrop = (base, r, h, color, opacity = null, glow = 1.6) => ({
  kind: 'revolve', from: rv(base), to: rv(add(base, [0, h, 0])), segments: 14,
  profile: [[0, 0], [r * 0.5, h * 0.05], [r * 0.88, h * 0.18], [r, h * 0.34], [r * 0.86, h * 0.54], [r * 0.5, h * 0.76], [r * 0.16, h * 0.93], [0, h]].map(([a, b]) => [r4(a), r4(b)]),
  ...hot(color, glow), ...(opacity != null ? { opacity } : {}),
});
// a glowing surface that keeps its colour under the viewer's tone mapping: a dark diffuse base and the colour as
// emission (a bright diffuse + emission sums past white and washes out to pastel)
const hot = (color, glow = 1) => ({ color: shade(color, -0.8), material: 'glow', emissive: color, glow });
const glowBall = (P, r, color, glow = 1, opacity = null, segments = 8) => ({ kind: 'sphere', center: rv(P), radius: r4(r), segments, ...hot(color, glow), ...(opacity != null ? { opacity } : {}) });

// ---------------------------------------------------------------- effect builders (shared by kinds and campfire)
// SMOKE: puffs leave `src` every `every` s, pop out sooty, rise (slowing), bend downwind, swell, pale and vanish
function smokeFx(ctx, beats, src, o) {
  const { r, every, rise, life, wind, color, span } = o, tag = o.tag || 'smoke';
  const em = emitter(ctx, src), light = o.light ?? shade(color, 0.42), dark = shade(color, -0.25);
  const { times } = evenTimes(ctx, every, 0.35, `${tag}t`);
  const sch = schedule(ctx, times.map((t) => ({ t, life })));
  const lanes = [], fat = Math.min(1.5, Math.cbrt(sch.thinned || 1)); // fewer puffs, each a little fatter
  for (let l = 0; l < sch.lanes; l++) {
    // (low: one lump a puff at 8 segments and no sooty core: about a quarter of the triangles)
    const q = particle(ctx, `${tag}_${l + 1}`, em.P0, o.low ? { pale: cloud(ctx, em.P0, r * fat, light, o.opacity ?? 0.5, `${tag}c${l}`, 1, 8) } : { pale: cloud(ctx, em.P0, r * fat, light, o.opacity ?? 0.5, `${tag}c${l}`, 5), soot: cloud(ctx, em.P0, r * fat * 0.62, dark, 0.8, `${tag}d${l}`, 3, 10) });
    lanes.push(q);
    for (const b of Object.values(q.leaves)) beats.push({ bone: b, scale: 0, at: 0 });
  }
  for (const e of sch.all) {
    const q = lanes[e.lane], k = e.k, s = e.s, T = e.life * (0.9 + 0.1 * ctx.rand(`${tag}L${k}`));
    const P = em.at(s), sz = 0.8 + 0.4 * u01(ctx.rand(`${tag}z${k}`));
    const up = o.dir ? o.dir(s) : [0, 1, 0];
    const lift = rise * (0.85 + 0.3 * u01(ctx.rand(`${tag}h${k}`)));
    const side = scale(norm([ctx.rand(`${tag}x${k}`), 0, ctx.rand(`${tag}y${k}`)]), rise * 0.08);
    beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
    // a puff pushed out of the flue (o.push: initial jet along `up`), then buoyant rise slowing; the wind takes it
    beats.push({ bone: q.r, by: rv(add(scale(up, lift * 0.55), [0, lift * 0.45, 0])), at: [s, s + T], ease: o.riseEase || 'smooth', note: 'rises, then slows as it spreads' });
    beats.push({ bone: q.c, by: rv(add(scale(wind, T), side)), at: [s, s + T], ease: 'in', note: 'the wind takes it' });
    const pale = q.leaves.pale, soot = q.leaves.soot, g = o.grow ?? 3.2;
    if (soot) beats.push({ bone: soot, scale: rv([sz, sz * 0.8, sz]), at: [s, s + 0.12], ease: 'snap', note: 'pops out sooty' });
    beats.push({ bone: pale, scale: rv([sz * 0.8, sz * 0.7, sz * 0.8]), at: [s, s + 0.12], ease: 'out' });
    if (soot) beats.push({ bone: soot, scale: 0, at: [s + 0.15, s + T * 0.5], ease: 'in', note: 'thins to pale' });
    beats.push({ bone: pale, scale: rv([sz * g, sz * g * 0.82, sz * g]), at: [s + 0.12, s + T * 0.8], ease: 'out', note: 'swells' });
    beats.push({ bone: pale, scale: 0, at: [s + T * 0.72, s + T], ease: 'in', note: 'thins away' });
    beats.push({ bone: pale, rotate: [0, r4(70 * ctx.rand(`${tag}w${k}`)), r4(25 * ctx.rand(`${tag}v${k}`))], at: [s, s + T], ease: 'linear', note: 'rolls' });
    beats.push({ bone: pale, wiggle: { move: [rise * 0.035, 0, rise * 0.035], hz: 0.7 + 0.3 * u01(ctx.rand(`${tag}f${k}`)), spread: 1.6, phase: u01(ctx.rand(`${tag}q${k}`)) * 360 }, at: [s, s + T] });
    resetP(ctx, beats, q, s + T + 0.002);
  }
  return sch;
}

// EMBERS: glowing chips float up from an area, wander, flicker and burn out
function embersFx(ctx, beats, src, o) {
  const { r, every, rise, life, color, area, span } = o, tag = o.tag || 'ember';
  const em = emitter(ctx, src);
  const { times } = evenTimes(ctx, every, 0.45, `${tag}t`);
  const sch = schedule(ctx, times.map((t) => ({ t, life })));
  const lanes = [];
  for (let l = 0; l < sch.lanes; l++) {
    const hc = mix(color, '#fff2a0', 0.55 * u01(ctx.rand(`${tag}col${l}`)));
    const q = particle(ctx, `${tag}_${l + 1}`, em.P0, { '': [{ kind: 'box', center: rv(em.P0), size: rv([r * 1.6, r * 1.1, r * 1.3]), rotation: [30, 45, 20], ...hot(hc, 1.2) }, glowBall(em.P0, r * 1.8, color, 0.8, 0.35, 8)] }, { riser: true });
    lanes.push(q);
    beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
  }
  for (const e of sch.all) {
    const q = lanes[e.lane], k = e.k, s = e.s, T = e.life * (0.75 + 0.25 * u01(ctx.rand(`${tag}L${k}`))), lf = q.leaves[''];
    const ang = u01(ctx.rand(`${tag}a${k}`)) * 2 * Math.PI, rr = Math.sqrt(u01(ctx.rand(`${tag}r${k}`))) * area;
    const P = add(em.at(s), [Math.cos(ang) * rr, 0, Math.sin(ang) * rr]), sz = 0.6 + 0.8 * u01(ctx.rand(`${tag}z${k}`));
    const h = rise * (0.6 + 0.6 * u01(ctx.rand(`${tag}h${k}`)));
    beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
    beats.push({ bone: q.r, by: [0, r4(h), 0], at: [s, s + T], ease: 'out', note: 'floats up on the heat' });
    beats.push({ bone: q.c, by: rv(add(scale(o.wind || [0, 0, 0], T), [Math.cos(ang) * h * 0.15, 0, Math.sin(ang) * h * 0.15])), at: [s, s + T], ease: 'in' });
    beats.push({ bone: lf, scale: sz, at: [s, s + 0.08], ease: 'out' });
    beats.push({ bone: lf, scale: rv([sz * 0.35, sz * 0.35, sz * 0.35]), at: [s + T * 0.45, s + T * 0.92], ease: 'in', note: 'cools' });
    beats.push({ bone: lf, scale: 0, at: [s + T * 0.92, s + T] });
    beats.push({ bone: lf, wiggle: { scale: 0.45, hz: 7 + 5 * u01(ctx.rand(`${tag}fl${k}`)), phase: u01(ctx.rand(`${tag}fp${k}`)) * 360, fade: 0.05 }, at: [s, s + T], note: 'flickers' });
    beats.push({ bone: lf, wiggle: { move: [h * 0.09, 0, h * 0.09], hz: 1.2 + 0.8 * u01(ctx.rand(`${tag}wh${k}`)), spread: 1.7, phase: u01(ctx.rand(`${tag}wp${k}`)) * 360 }, at: [s, s + T], note: 'wanders' });
    spin(beats, lf, [ctx.rand(`${tag}sx${k}`), 1, ctx.rand(`${tag}sz${k}`)], 240 * (ctx.rand(`${tag}sp${k}`) > 0 ? 1 : -1), s, s + T);
    resetP(ctx, beats, q, s + T + 0.002);
  }
  return sch;
}

// FLAME: a main tongue (three stacked glowing teardrops on a swaying chain, each with a hot core) + licking side
// tongues + small licks that break off the tip and rise, shrinking. Everything flickers with periodic pseudo-noise.
function flameFx(ctx, beats, at, o) {
  const { R, H, color, core, span, calm } = o, tag = o.tag || 'flame';
  const B = ctx.point(at);
  // the root is a WORLD-space bone (fire points up whatever its torch does); when the base clip carries the torch,
  // the root follows it frame by frame and leans back against its motion (the flame trails: follow-through)
  const root = ctx.fxBone(`${tag}`, { parent: null, at: B, length: H * 0.1 });
  const em = o.follow ? emitter(ctx, at) : null;
  if (em?.moving) {
    const n = Math.max(2, Math.round(ctx.D * (ctx.state.settings?.fps ?? 30))), dt = ctx.D / n, lag = 0.06, maxLean = o.calm ? 8 : 12;
    const vel = (t) => scale(sub(em.at(t + dt), em.at(t - dt)), 1 / (2 * dt));
    for (let i = 0; i <= 3 * n; i++) {
      const t = i * dt, v = vel(t - lag), vh = [v[0], 0, v[2]], sp = len(v);
      const ax = len(vh) > 1e-4 ? norm(cross(vh, [0, 1, 0])) : [1, 0, 0], lean = maxLean * Math.tanh(sp / 1.2) * (len(vh) / Math.max(1e-6, sp));
      beats.push({ bone: root, move: rv(sub(em.at(t), B)), rotate: eulerOf(quatAxisAngle(ax, -lean * DEG)), at: Math.max(0, t - 1e-4) }); // a hair before its frame (never rounded past it)
    }
  }
  const tip = mix(color, '#b0200a', 0.35), hz = (calm ? 1.1 : 2.6) * (o.speed ?? 1), A = ctx.A(1);
  // main tongue: chain s1 -> s2 -> s3, each carrying one leaf
  const low = !!o.low && !calm, lowSeg = low ? { segments: 6 } : {};
  const segs = calm ? [[0, 0.5], [0.45, 0.5]] : low ? [[0, 0.45], [0.4, 0.6]] : [[0, 0.36], [0.33, 0.3], [0.6, 0.4]];
  let prev = root;
  const leaves = [];
  segs.forEach(([y0, hh], i) => {
    const P = add(B, [0, H * y0, 0]);
    const s = ctx.fxBone(`${tag}_s${i + 1}`, { parent: prev, at: P, length: H * hh });
    const lf = ctx.fxBone(`${tag}_body${i + 1}`, { parent: s, at: P, length: H * hh * 0.5 });
    // calm (a candle): one tall teardrop and a slimmer tip riding it; fire: three stacked, narrowing
    const rr = R * (calm ? [1, 0.5] : low ? [1, 0.6] : [1, 0.72, 0.44])[i], h = H * (calm ? [1, 0.55] : low ? [0.8, 0.62] : [0.72, 0.56, 0.46])[i], yb = P[1] - H * (calm ? [0.08, 0.02] : low ? [0.06, 0.035] : [0.06, 0.04, 0.03])[i];
    ctx.part(lf, { name: lf, ...teardrop([B[0], yb, B[2]], rr, h, i === segs.length - 1 && !calm ? tip : color, 0.78, 1), ...lowSeg });
    if (i < (low ? 1 : 2) && !(calm && i)) ctx.part(lf, { name: `${lf}_core`, ...teardrop([B[0], yb + H * 0.01, B[2]], rr * 0.66, h * 0.74, i ? mix(core, color, 0.25) : core, null, 1.8), ...lowSeg });
    leaves.push(lf);
    // sway: the chain leans and licks, each link lagging the one below (a travelling bend)
    beats.push(...pwig(ctx, s, { rotate: [(calm ? 3 : 7 + 3 * i) * A, 0, (calm ? 3 : 7 + 3 * i) * A] }, hz * (calm ? 0.8 : 0.55), span, `${tag}sw${i}`));
    // flicker: stretch and pinch (volume-ish: taller is thinner)
    const fy = (calm ? 0.1 : 0.22 + 0.08 * i) * A, fx = (calm ? 0.04 : 0.1) * A;
    beats.push(...pwig(ctx, lf, { scale: [fx, fy, fx] }, hz * 1.6, span, `${tag}fl${i}`));
    prev = s;
  });
  // a hot blue-white base (gas / candle look) when asked
  if (o.base) { const bb = ctx.fxBone(`${tag}_base`, { parent: root, at: B, length: H * 0.05 }); ctx.part(bb, { name: bb, kind: 'sphere', center: rv(add(B, [0, R * 0.12, 0])), radius: r4(R * 0.55), segments: 12, ...hot(o.base, 1), opacity: 0.7 }); beats.push({ bone: bb, scale: [1, 0.45, 1], at: 0 }); beats.push(...pwig(ctx, bb, { scale: [0.05, 0.1, 0.05] }, hz * 2, span, `${tag}bb`)); }
  // side tongues: shorter, leaning out, each with its own rhythm (they lick up and sink back)
  const nt = o.tongues ?? (calm ? 0 : low ? 2 : 4);
  for (let i = 0; i < nt; i++) {
    const a = (i / nt) * 2 * Math.PI + ctx.rand(`${tag}ta${i}`) * 0.5, d = R * (0.45 + 0.2 * u01(ctx.rand(`${tag}td${i}`)));
    const P = add(B, [Math.cos(a) * d, 0, Math.sin(a) * d]), hh = H * (0.38 + 0.22 * u01(ctx.rand(`${tag}th${i}`)));
    const s = ctx.fxBone(`${tag}_t${i + 1}`, { parent: root, at: P, length: hh * 0.5 });
    const lf = ctx.fxBone(`${tag}_tongue${i + 1}`, { parent: s, at: P, length: hh * 0.5 });
    ctx.part(lf, { name: lf, ...teardrop(P, R * 0.42, hh, mix(color, tip, 0.3), 0.8, 1), ...lowSeg });
    if (!low) ctx.part(lf, { name: `${lf}_core`, ...teardrop(add(P, [0, hh * 0.02, 0]), R * 0.26, hh * 0.6, core, null, 1.6) });
    const lean = 14 + 8 * u01(ctx.rand(`${tag}tl${i}`)), ax = norm([-Math.sin(a), 0, Math.cos(a)]); // lean out: about the tangent
    beats.push({ bone: s, rotate: eulerOf(quatAxisAngle(ax, -lean * DEG)), at: 0 });
    beats.push(...pwig(ctx, s, { rotate: [9 * A, 0, 9 * A] }, hz * 0.7, span, `${tag}ts${i}`));
    beats.push(...pwig(ctx, lf, { scale: [0.18 * A, 0.6 * A, 0.18 * A] }, hz * 1.1, span, `${tag}tf${i}`));
  }
  // licks: small blobs pinch off the tip, rise faster than the flame and shrink away (redder as they go)
  const lick = (o.licks ?? (calm ? 0 : 1)) * (low ? 0.5 : 1);
  if (lick > 0) {
    const tipP = add(B, [0, H * 0.82, 0]);
    const { times } = evenTimes(ctx, 0.22 / lick, 0.4, `${tag}lk`);
    const life = 0.42;
    const sch = schedule(ctx, times.map((t) => ({ t, life })));
    const lanes = [];
    for (let l = 0; l < sch.lanes; l++) {
      const q = particle(ctx, `${tag}_lick${l + 1}`, tipP, { '': [{ ...teardrop(add(tipP, [0, -R * 0.2, 0]), R * 0.3, R * 0.9, mix(color, tip, 0.5), 0.9, 0.95), ...lowSeg }] }, { parent: root });
      lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
    }
    for (const e of sch.all) {
      const q = lanes[e.lane], k = e.k, s = e.s, lf = q.leaves[''], sz = 0.6 + 0.6 * u01(ctx.rand(`${tag}lz${k}`)), life = e.life;
      const dx = ctx.rand(`${tag}lx${k}`) * R * 0.35, dz = ctx.rand(`${tag}lzz${k}`) * R * 0.35;
      beats.push({ bone: q.c, move: [r4(dx), r4(-H * 0.12), r4(dz)], at: s - hop(ctx) });
      beats.push({ bone: q.r, by: [r4(dx * 0.8), r4(H * (0.45 + 0.2 * u01(ctx.rand(`${tag}lh${k}`)))), r4(dz * 0.8)], at: [s, s + life], ease: 'linear' });
      beats.push({ bone: lf, scale: rv([sz, sz * 1.5, sz]), at: [s, s + 0.08], ease: 'out', note: 'pinches off' });
      beats.push({ bone: lf, scale: 0, at: [s + 0.1, s + life], ease: 'in' });
      resetP(ctx, beats, q, s + life + 0.002);
    }
  }
  return { root, leaves };
}

// DIRECTED FLAME (flame dir: a nozzle flame, a dragon's fire breath): a see-through jet out of a point along d that
// widens from the mouth, with a white-hot core, and (fire) fireballs shot down it that swell, slow, lift on their heat
// and turn to smoke. Calm / gas: just the jet (a burner, a blowtorch). All of it rides the bone (a dragon turning its
// head swings its fire), unless follow is false. low: no smoke, fewer fireballs, coarser rounds.
function flameJet(ctx, beats, at, o) {
  const { R, L, d, color, core, span, calm } = o, low = !!o.low, tag = 'flame';
  const B = ctx.point(at), bn = ctx.refBone(at), A = ctx.A(1), hz = (calm ? 3.5 : 6) * (o.speed ?? 1), seg = low ? 8 : 14;
  const parent = o.follow && bn && !ctx.bone(bn).fx ? bn : null;
  const root = ctx.fxBone(tag, { parent, at: B, dir: d, length: L * 0.08 });
  const leaf = (nm, specs) => { const b = ctx.fxBone(`${tag}_${nm}`, { parent: root, at: B, dir: d, length: L * 0.1 }); for (const sp of specs) ctx.part(b, { name: b, ...sp }); return b; };
  // fire: the jet is the first half of the reach; the fireballs carry it on
  const Lj = calm ? L : L * 0.6, Rw = calm ? R : Math.max(R, L * 0.03); // (the stream fans out with its reach)
  const jet = leaf('jet', [revAlong(B, d, Lj, calm ? [[R * 0.7, 0], [R * 0.95, Lj * 0.1], [R * 0.9, Lj * 0.35], [R * 0.55, Lj * 0.65], [R * 0.2, Lj * 0.9], [0, Lj]]
    : [[R * 0.6, 0], [R * 0.6 + Rw * 0.3, Lj * 0.08], [Rw * 1.5, Lj * 0.3], [Rw * 2.2, Lj * 0.62], [Rw * 1.8, Lj * 0.86], [0, Lj]], { ...hot(color, 1.3), opacity: calm ? 0.75 : 0.62, segments: seg })]);
  const cor = leaf('core', [revAlong(B, d, Lj * 0.55, [[R * 0.42, 0], [R * 0.55, Lj * 0.06], [R * 0.5, Lj * 0.25], [0, Lj * 0.55]], { ...hot(core, 1.8), segments: seg })]);
  if (o.base) { const ring = leaf('base', [ringAlong(B, d, R * 0.75, R * 0.14, hot(o.base, 1))]); beats.push(...pwig(ctx, ring, { scale: [0.05, 0.05, 0.05] }, hz, span, `${tag}bs`)); }
  beats.push(...pwig(ctx, jet, { scale: [0.07 * A, 0.16 * A, 0.07 * A] }, hz, span, `${tag}jf`), ...pwig(ctx, jet, { rotate: rv(scale(perp(d)[0], 3 * A)) }, hz * 0.4, span, `${tag}jw`));
  beats.push(...pwig(ctx, cor, { scale: [0.06 * A, 0.12 * A, 0.06 * A] }, hz * 1.4, span, `${tag}cf`));
  if (calm) return { root };
  const every = (low ? 0.09 : 0.055) / (o.speed ?? 1), life = clamp(L / 1.6, 0.35, 0.9);
  const { times } = evenTimes(ctx, every, 0.25, `${tag}ft`);
  const sch = schedule(ctx, times.map((t) => ({ t, life })));
  const lanes = [], fat = Math.min(1.5, Math.cbrt(sch.thinned || 1)), Rf = Math.max(R * 1.1, L * 0.045); // (a ball swells to about an eighth of the reach)
  for (let l = 0; l < sch.lanes; l++) {
    const lv = { fire: [glowBall(B, Rf * fat, mix(color, core, 0.25 + 0.3 * u01(ctx.rand(`${tag}fc${l}`))), 1.3, 0.8, low ? 6 : 10)] };
    if (!low) lv.smoke = cloud(ctx, B, Rf * 1.1 * fat, '#4a4440', 0.4, `${tag}sm${l}`, 1, 8);
    const q = particle(ctx, `${tag}_ball${l + 1}`, B, lv, { parent: root, len: R * 0.5 });
    lanes.push(q);
    for (const b of Object.values(q.leaves)) beats.push({ bone: b, scale: 0, at: 0 });
  }
  for (const e of sch.all) {
    const q = lanes[e.lane], k = e.k, s = e.s, T = e.life * (0.85 + 0.15 * u01(ctx.rand(`${tag}fL${k}`)));
    const dd = coneDir(d, 6, ctx.rand(`${tag}fa${k}`), ctx.rand(`${tag}fb${k}`)), far = L * (0.85 + 0.25 * u01(ctx.rand(`${tag}fd${k}`))), sz = 0.8 + 0.4 * u01(ctx.rand(`${tag}fz${k}`));
    beats.push({ bone: q.c, by: rv(scale(dd, far)), at: [s, s + T], ease: 'linear', note: 'shot down the stream' });
    beats.push({ bone: q.r, by: [0, r4(L * 0.12), 0], at: [s + T * 0.3, s + T], ease: 'in', note: 'lifts on its heat' });
    const fb = q.leaves.fire;
    beats.push({ bone: fb, scale: r4(0.45 * sz), at: [s, s + 0.03] });
    beats.push({ bone: fb, scale: r4(2.6 * sz), at: [s + 0.03, s + T * 0.7], ease: 'out', note: 'swells' });
    beats.push({ bone: fb, scale: 0, at: [s + T * 0.7, s + T], ease: 'in', note: 'burns out' });
    if (q.leaves.smoke) { const m = q.leaves.smoke; beats.push({ bone: m, scale: r4(1.2 * sz), at: [s + T * 0.45, s + T * 0.7], ease: 'out' }, { bone: m, scale: r4(3 * sz), at: [s + T * 0.7, s + T * 0.92], ease: 'out', note: 'turns to smoke' }, { bone: m, scale: 0, at: [s + T * 0.92, s + T], ease: 'in' }); }
    resetP(ctx, beats, q, s + T + 0.002);
  }
  return { root, sch };
}
// where a directed flame starts when no point is given: a nozzle / mouth / jaw bone's tip, else a fire bone's, else the
// front of the head (low on the face: the mouth). -> {at, note} or null
const FIREOUT = ['nozzle', 'flamethrower', 'burner', 'blowtorch', 'mouth', 'jaw', 'snout', 'muzzle', 'beak'];
function mouthOf(ctx) {
  const b = findWord(ctx, FIREOUT) || findWord(ctx, FIRE);
  if (b) return { at: `${b}.tail`, note: `${b}.tail (found by its name)` };
  const hd = ctx.find('head');
  if (!hd) return null;
  // a snout-first head (a dragon, a dog) breathes from its tip; an upright head from low on the front of its flesh
  if (Math.abs(ctx.dir(hd)[1]) < 0.7) return { at: `${hd}.tail`, note: `the tip of '${hd}'` };
  const fwd = facing(ctx), fl = fleshOf(ctx, hd), c = fl ? fl.c : scale(add(ctx.head(hd), ctx.tail(hd)), 0.5), rr = fl ? fl.r : [ctx.length(hd) * 0.4, ctx.length(hd) * 0.5, ctx.length(hd) * 0.45];
  const E = add(c, add(scale(fwd, reach(rr, fwd) + 0.004), [0, -rr[1] * 0.38, 0]));
  return { at: { at: `${hd}.mid`, offset: rv(sub(E, ctx.point(`${hd}.mid`))) }, note: `the front of '${hd}' (the mouth)` };
}
// about how wide a mouth / nozzle is (radius, m): its parts, else its flesh (or its parent's: a jaw on a head), else its length
function mouthWidth(ctx, bn) {
  if (!bn) return ctx.size * 0.03;
  const w = boneWidth(ctx, bn);
  if (w) return Math.min(w, ctx.size * 0.08);
  const fl = fleshOf(ctx, bn) || (ctx.bone(bn).parent ? fleshOf(ctx, ctx.bone(bn).parent) : null);
  if (fl) return clamp(0.45 * Math.min(...fl.r), ctx.size * 0.012, ctx.size * 0.08);
  return clamp(ctx.length(bn) * 0.3, ctx.size * 0.015, ctx.size * 0.05);
}

// JET PUFFS (steam, exhaust): each puff is shot out of the nozzle along its direction (fast, slowing: ease out),
// billows from a narrow jet into a fat cloud, then buoyancy takes over (rise, accelerating) and the wind drifts it;
// it swells and vanishes. pattern: [{t, big?}] emission times in one loop.
function jetPuffs(ctx, beats, src, o) {
  const tag = o.tag, em = emitter(ctx, src), { r, reach, rise, life, wind, color, pattern } = o;
  // follow: every puff rides the nozzle's bone (a carried cup takes its steam along) instead of staying where it was born
  const ride = o.follow && em.bone && !ctx.bone(em.bone).fx ? em.bone : null;
  // bright: a glow of its own colour and denser (a see-through puff over a dark room reads grey: at 0.4 opacity a white
  // ball renders about 160 of 255 against a dark wall, at 0.7 with the glow about 205), so white steam reads white
  const lift = o.bright ? { emissive: 'self', glow: 0.5 } : null, opa = o.bright ? r4(Math.min(0.72, o.opacity * 1.75)) : o.opacity;
  // pattern items may carry their own life, and reachK / riseK (scale the jet and the float) and up (0..1: bend the
  // jet toward straight up: a lazy wisp that dribbles out between hisses)
  const sch = schedule(ctx, pattern.map((x) => ({ ...x, life: x.life ?? life })));
  const lanes = [], fat = Math.min(1.5, Math.cbrt(sch.thinned || 1)); // fewer puffs, each a little fatter
  for (let l = 0; l < sch.lanes; l++) {
    const leaves = { '': cloud(ctx, em.P0, r * fat, color, opa, `${tag}c${l}`, o.lumps ?? 4, o.segments ?? 11, lift) };
    if (o.soot) leaves.soot = cloud(ctx, em.P0, r * 0.65, o.soot, 0.85, `${tag}d${l}`, 3, 9);
    // haze: a bigger, fainter cloud round the puff that lags it and outlives it a little (soft edges: steam)
    if (o.haze && !ctx.game) leaves.haze = cloud(ctx, em.P0, r * 1.25, mix(color, '#ffffff', 0.4), o.haze, `${tag}h${l}`, 3, o.segments ?? 11, lift);
    const q = particle(ctx, `${tag}_${l + 1}`, em.P0, leaves, ride ? { parent: ride } : {});
    lanes.push(q);
    for (const b of Object.values(q.leaves)) beats.push({ bone: b, scale: 0, at: 0 });
  }
  for (const e of sch.all) {
    const q = lanes[e.lane], k = e.k, s = e.s, T = e.life * (0.85 + 0.15 * u01(ctx.rand(`${tag}L${k}`))), lf = q.leaves[''];
    // (riding the bone: born at the nozzle in the bone's own frame, aimed along its bind direction; the bone turns it)
    const P = ride ? em.P0 : em.at(s), d = typeof o.dir === 'function' ? o.dir(s) : o.dir ? norm(o.dir) : ride ? ctx.dir(ride) : em.dir(s), big = e.big ?? 1;
    let dd = coneDir(d, o.spread ?? 7, ctx.rand(`${tag}ca${k}`), ctx.rand(`${tag}cb${k}`));
    if (e.up) dd = norm(add(scale(dd, 1 - e.up), [0, e.up, 0]));
    const sz = (0.8 + 0.4 * u01(ctx.rand(`${tag}z${k}`))) * big, Tj = T * (o.jetPart ?? 0.4);
    const jet = reach * (0.8 + 0.35 * u01(ctx.rand(`${tag}j${k}`))) * Math.sqrt(big) * (e.reachK ?? 1);
    beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
    beats.push({ bone: q.c, by: rv(scale(dd, jet)), at: [s, s + Tj], ease: 'out', note: 'shot out of the nozzle' });
    beats.push({ bone: q.c, by: rv(add(scale(wind, T - Tj), scale(dd, jet * 0.08))), at: [s + Tj, s + T], ease: 'linear', note: 'drifts on the wind' });
    beats.push({ bone: q.r, by: [0, r4(rise * (0.7 + 0.5 * u01(ctx.rand(`${tag}h${k}`))) * (e.riseK ?? 1)), 0], at: [s + Tj * 0.3, s + T], ease: e.riseEase || 'in', note: 'buoyancy takes over' });
    const g = o.grow ?? 3;
    beats.push({ bone: lf, scale: rv([sz * 0.28, sz * 0.4, sz * 0.28]), at: [s, s + 0.03] });
    beats.push({ bone: lf, scale: rv([sz * g * 0.55, sz * g * 0.5, sz * g * 0.55]), at: [s + 0.03, s + Tj], ease: 'out', note: 'billows' });
    beats.push({ bone: lf, scale: rv([sz * g, sz * g * 0.9, sz * g]), at: [s + Tj, s + T * 0.78], ease: 'out' });
    beats.push({ bone: lf, scale: 0, at: [s + T * 0.74, s + T], ease: 'in', note: 'thins away' });
    beats.push({ bone: lf, rotate: [r4(80 * ctx.rand(`${tag}rx${k}`)), r4(90 * ctx.rand(`${tag}ry${k}`)), r4(60 * ctx.rand(`${tag}rz${k}`))], at: [s, s + T], ease: 'out', note: 'rolls' });
    if (q.leaves.soot) {
      beats.push({ bone: q.leaves.soot, scale: rv([sz * 1.1, sz, sz * 1.1]), at: [s, s + 0.08], ease: 'snap' });
      beats.push({ bone: q.leaves.soot, scale: 0, at: [s + 0.1, s + T * 0.45], ease: 'in' });
    }
    if (q.leaves.haze) { // the soft fringe: comes up after the puff has left the jet, swells past it, thins last
      const hz = q.leaves.haze;
      beats.push({ bone: hz, scale: rv([sz * g * 0.35, sz * g * 0.3, sz * g * 0.35]), at: [s + Tj * 0.4, s + Tj], ease: 'out' });
      beats.push({ bone: hz, scale: rv([sz * g * 1.15, sz * g, sz * g * 1.15]), at: [s + Tj, s + T * 0.86], ease: 'out', note: 'thins into haze' });
      beats.push({ bone: hz, scale: 0, at: [s + T * 0.84, s + T], ease: 'in' });
      beats.push({ bone: hz, rotate: [r4(-50 * ctx.rand(`${tag}hx${k}`)), r4(-70 * ctx.rand(`${tag}hy${k}`)), 0], at: [s, s + T], ease: 'out' });
    }
    resetP(ctx, beats, q, s + T + 0.002);
  }
  return { em, sch };
}

// SPARKS: bright chips launched in a cone, flying true parabolas as streaks along their velocity; they hit the floor,
// bounce once (lower, slower) and die. Too high to land in time: they burn out in the air.
function sparksFx(ctx, beats, src, o) {
  const tag = o.tag, em = emitter(ctx, src), { r, v0, floor, color, pattern, spread } = o;
  // a lane holds one spark at a time and every loop repeats, so no flight may outlast the loop (less a hidden gap):
  // a spark that would still be flying lands without a bounce, or burns out in the air, inside its slot
  const gap = 2 * hop(ctx) + 0.01, slot = ctx.D - gap - 0.04;
  const maxLife = Math.min(o.maxLife ?? 1.1, slot);
  // each spark's own flight, from its key k (deterministic per place in the loop)
  const plan = pattern.map((x, k) => {
    const d = x.dir ?? (o.dir ? norm(o.dir) : null);
    return { ...x, k, d, vs: v0 * (0.55 + 0.6 * u01(ctx.rand(`${tag}v${k}`))) * (x.v ?? 1) };
  });
  const flights = plan.map((x) => {
    const P = em.at(x.t), d = x.d ?? em.dir(x.t), dd = coneDir(d, spread, ctx.rand(`${tag}a${x.k}`), ctx.rand(`${tag}b${x.k}`));
    const v = scale(dd, x.vs), T1 = flightTime(v[1], P[1], floor);
    let land = T1 <= maxLife - 0.06 && o.bounce !== false;
    const vb = land ? [v[0] * 0.45, -(v[1] - G * T1) * 0.32, v[2] * 0.45] : null;
    let T2 = land ? Math.max(0.06, (2 * vb[1]) / G) : 0;
    if (land && T1 + T2 > maxLife) T2 = maxLife - T1; // the hop is cut short: it dies on the way down
    if (land && T2 < 0.06) land = false;
    const T = land ? T1 + T2 : Math.min(T1, maxLife * (0.6 + 0.4 * u01(ctx.rand(`${tag}m${x.k}`))));
    return { x, v, T1: land ? T1 : T, vb, T2, T, land };
  });
  const sch = schedule(ctx, flights.map((f) => ({ t: f.x.t, life: f.T + 0.03 })), { gap });
  const lanes = [];
  for (let l = 0; l < sch.lanes; l++) {
    const c = mix('#fffbe0', color, 0.25 + 0.75 * u01(ctx.rand(`${tag}col${l}`)));
    const q = particle(ctx, `${tag}_${l + 1}`, em.P0, { '': [glowBall(em.P0, r, c, 1.3, null, 6)] }, { riser: false, len: r * 2 });
    lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
  }
  for (const e of sch.all) {
    const f = flights[e.k], q = lanes[e.lane], lf = q.leaves[''], s = e.s, P = em.at(s);
    const sz = 0.7 + 0.6 * u01(ctx.rand(`${tag}z${e.k}`));
    const streak = (vel) => Math.max(1.5, Math.min(9, (len(vel) * 0.028) / r)); // drawn out by the eye: a 1/35 s smear
    beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
    // flight 1: carrier straight at launch velocity, leaf falls with gravity (exact parabola), the streak follows the arc
    const h1 = [f.v[0], 0, f.v[2]], ax1 = len(h1) > 1e-6 ? norm(cross([0, 1, 0], h1)) : null, vel1 = (t) => [f.v[0], f.v[1] - G * t, f.v[2]];
    beats.push({ bone: q.c, by: rv(scale(f.v, f.T1)), at: [s, s + f.T1], ease: 'linear' });
    beats.push({ bone: lf, by: [0, r4(-G * f.T1 * f.T1 / 2), 0], at: [s, s + f.T1], ease: 'in' });
    beats.push({ bone: lf, rotate: alongY(vel1(0), ax1), at: s - hop(ctx) });
    beats.push({ bone: lf, scale: rv([sz, sz * streak(f.v), sz]), at: [s, s + 0.02] });
    const st = 3;
    for (let i = 1; i <= st; i++) {
      const ta = s + (f.T1 * (i - 1)) / st, tb = s + (f.T1 * i) / st, vv = vel1((f.T1 * i) / st), fade = f.land ? 1 - 0.25 * (i / st) : 1 - 0.8 * (i / st);
      beats.push({ bone: lf, rotate: alongY(vv, ax1), at: [ta, tb], ease: 'linear' });
      beats.push({ bone: lf, scale: rv([sz * fade, sz * fade * streak(vv), sz * fade]), at: [ta, tb], ease: 'linear' });
    }
    if (f.land) { // bounce: a flash as it hits, then a lower, slower hop that dies
      const t1 = s + f.T1, h2 = [f.vb[0], 0, f.vb[2]], ax2 = len(h2) > 1e-6 ? norm(cross([0, 1, 0], h2)) : null, vel2 = (t) => [f.vb[0], f.vb[1] - G * t, f.vb[2]];
      beats.push({ bone: q.c, by: rv(scale(f.vb, f.T2)), at: [t1, t1 + f.T2], ease: 'linear' });
      beats.push({ bone: lf, by: [0, r4(-G * f.T2 * f.T2 / 2), 0], at: [t1, t1 + f.T2], ease: 'in' });
      beats.push({ bone: lf, rotate: alongY(vel2(0), ax2), at: t1 });
      beats.push({ bone: lf, scale: rv([sz * 1.5, sz * 1.5, sz * 1.5]), at: t1, note: 'hits the floor' });
      beats.push({ bone: lf, rotate: alongY(vel2(f.T2), ax2), at: [t1, t1 + f.T2], ease: 'linear' });
      beats.push({ bone: lf, scale: rv([sz * 0.5, sz * 0.5 * streak(f.vb), sz * 0.5]), at: [t1 + 0.02, t1 + f.T2 * 0.7], ease: 'out' });
      beats.push({ bone: lf, scale: 0, at: [t1 + f.T2 * 0.7, t1 + f.T2] });
    } else beats.push({ bone: lf, scale: 0, at: [s + f.T * 0.85, s + f.T], note: 'burns out' });
    resetP(ctx, beats, q, s + f.T + 0.006);
  }
  return { em, sch };
}
// time for a body launched upward at vy from height y0 to fall to height y1
function flightTime(vy, y0, y1, g = G) {
  const a = -g / 2, b = vy, c = y0 - y1, disc = b * b - 4 * a * c;
  return disc < 0 ? (2 * Math.max(vy, 0)) / g : (-b - Math.sqrt(disc)) / (2 * a);
}

// a torus ring as a revolve about +Y at P: ring radius R, tube radius t
const torusSpec = (P, R, t, color, extra = {}) => {
  const prof = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI; prof.push([r4(R + t * Math.cos(a)), r4(t + t * Math.sin(a))]); }
  return { kind: 'revolve', from: rv(sub(P, [0, t, 0])), to: rv(add(P, [0, t, 0])), profile: prof, segments: 22, color, ...extra };
};

// a soft smoke ring at P about +Y: a faint thin core torus, a lumpy chain of see-through puffs round it (overlaps
// read darker, the edge breaks up) and a fainter fat haze torus, so it reads as smoke, not a metal hoop
function smokeRingParts(ctx, P, R, color, key) {
  const out = [torusSpec(P, R, R * 0.13, shade(color, -0.05), { material: 'matte', opacity: 0.45 }), torusSpec(P, R * 1.02, R * 0.36, shade(color, 0.25), { material: 'matte', opacity: 0.14 })];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.3 * ctx.rand(`${key}a${i}`)) / n) * 2 * Math.PI, rr = R * (1 + 0.06 * ctx.rand(`${key}r${i}`));
    out.push({ kind: 'sphere', center: rv(add(P, [Math.cos(a) * rr, R * 0.07 * ctx.rand(`${key}y${i}`), Math.sin(a) * rr])), radius: r4(R * (0.2 + 0.09 * u01(ctx.rand(`${key}s${i}`)))), segments: 10, color: mix(color, '#ffffff', 0.15 * u01(ctx.rand(`${key}c${i}`))), material: 'matte', opacity: 0.3 });
  }
  return out;
}
// the solid things of a rig as simple bits (for keeping effects out of them): segments with a radius (cylinders,
// cones, revolves, spheres, capsule / sphere flesh), axis boxes, and ellipsoid flesh. skip(bone) -> true leaves a
// bone's parts out. Effect (fx) bones are always left out.
function obstacles(ctx, { skip = () => false, flesh = false } = {}) {
  const out = [], pt = (q) => { try { return Array.isArray(q) ? q : ctx.point(q); } catch { return null; } };
  for (const s0 of ctx.state.solids || []) {
    const bn = s0.bone;
    if (!bn || !ctx.has(bn) || ctx.bone(bn).fx || skip(bn)) continue;
    const s = primOf(s0);
    if (!s) continue;
    if ((s.kind === 'cylinder' || s.kind === 'cone') && s.from && s.to) { const a = pt(s.from), b = pt(s.to); if (a && b) out.push({ seg: [a, b], r: Math.max(s.radius || 0, s.tipRadius ?? 0) }); }
    else if (s.kind === 'revolve' && s.from && s.to && Array.isArray(s.profile)) { const a = pt(s.from), b = pt(s.to); if (a && b) out.push({ seg: [a, b], r: Math.max(...s.profile.map((q) => q[0])) }); }
    else if (s.kind === 'sphere' && s.center) { const c = pt(s.center); if (c) out.push({ seg: [c, c], r: s.radius || 0 }); }
    else if (s.kind === 'box' && s.center && s.size) { const c = pt(s.center); if (c) out.push(s.rotation && s.rotation.some((x) => Math.abs(x) > 1e-6) ? { seg: [c, c], r: Math.hypot(...s.size) / 2 } : { box: c, h: s.size.map((x) => x / 2) }); }
    else if (s.kind === 'extrude' && s.center && Array.isArray(s.profile)) { const c = pt(s.center); if (c) out.push({ seg: [c, c], r: Math.max(...s.profile.map((q) => Math.hypot(q[0], q[1])), (s.depth || 0) / 2) }); }
  }
  if (flesh) for (const s of ctx.state.shapes || []) {
    const bns = [s.bone, ...(s.bones || [])].filter(Boolean);
    if (bns.some((b) => !ctx.has(b) || ctx.bone(b).fx || skip(b))) continue;
    if (s.kind === 'ellipsoid' && s.center && s.radii) { const c = pt(s.center); if (c) out.push({ ell: c, rad: s.radii }); }
    else if (s.kind === 'sphere' && s.center && s.radius) { const c = pt(s.center); if (c) out.push({ seg: [c, c], r: s.radius }); }
    else if (s.kind === 'capsule' && s.from && s.to) { const a = pt(s.from), b = pt(s.to); if (a && b) out.push({ seg: [a, b], r: Math.max(...[s.radius].flat()) }); }
    else if (s.kind === 'box' && s.center && s.size) { const c = pt(s.center); if (c) out.push({ box: c, h: s.size.map((x) => x / 2) }); }
  }
  return out;
}
// distance from P to the surface of an obstacle bit (negative inside; ellipsoids approximately)
function obsDist(o, P) {
  if (o.seg) { const [a, b] = o.seg, ab = sub(b, a), L2 = dot(ab, ab), u = L2 > 1e-12 ? clamp(dot(sub(P, a), ab) / L2, 0, 1) : 0; return len(sub(P, add(a, scale(ab, u)))) - o.r; }
  if (o.box) { const q = [0, 1, 2].map((i) => Math.abs(P[i] - o.box[i]) - o.h[i]); return len(q.map((x) => Math.max(x, 0))) + Math.min(Math.max(...q), 0); }
  if (o.ell) { const k = Math.hypot(...[0, 1, 2].map((i) => (P[i] - o.ell[i]) / o.rad[i])); return (k - 1) * Math.min(...o.rad); }
  return Infinity;
}
const clearance = (obs, P) => obs.reduce((m, o) => Math.min(m, obsDist(o, P)), Infinity);
// points along an obstacle bit's skeleton (for testing a path against it): [{p, r}]
function obsPoints(o, step) {
  if (o.seg) { const [a, b] = o.seg, n = Math.min(60, Math.max(1, Math.ceil(len(sub(b, a)) / step))); return Array.from({ length: n + 1 }, (_, i) => ({ p: add(a, scale(sub(b, a), i / n)), r: o.r })); }
  if (o.box) { const out = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) out.push({ p: add(o.box, [x * o.h[0], y * o.h[1], z * o.h[2]]), r: 0 }); return out; }
  if (o.ell) return [{ p: o.ell, r: Math.min(...o.rad) }];
  return [];
}

// a revolve along any direction d from base: profile [[radius, distance along d], ...]
const revAlong = (base, d, L, prof, extra = {}) => ({ kind: 'revolve', from: rv(base), to: rv(add(base, scale(d, L))), profile: prof.map(([a, b]) => [r4(Math.max(0, a)), r4(b)]), segments: 16, ...extra });
// a torus ring round the axis d at P
const ringAlong = (P, d, R, t, extra = {}) => {
  const prof = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI; prof.push([r4(R + t * Math.cos(a)), r4(t + t * Math.sin(a))]); }
  return { kind: 'revolve', from: rv(sub(P, scale(d, t))), to: rv(add(P, scale(d, t))), profile: prof, segments: 20, ...extra };
};
// cartoon symbol outlines (height ~1, centred) extruded flat, facing +Z turned by yaw: Z, heart, note, anger mark, ?, star
const ellipsePts = (cx, cy, rx, ry, n = 14, rot = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, x = rx * Math.cos(a), y = ry * Math.sin(a); return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]; });
const starPts = (ro = 0.5, ri = 0.21) => Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? ri : ro; return [r * Math.cos(a), r * Math.sin(a)]; });
function glyphParts(style, P, s, color, yaw, mat) {
  const ex = (pts, yawExtra = 0) => ({ kind: 'extrude', profile: pts.map(([x, y]) => [r4(x * s), r4(y * s)]), depth: r4(Math.max(0.002, s * 0.14)), center: rv(P), rotation: [0, r4(yaw + yawExtra), 0], color, ...mat });
  switch (style) {
    case 'zzz': return [ex([[-0.4, 0.5], [0.4, 0.5], [0.4, 0.34], [-0.13, -0.32], [0.4, -0.32], [0.4, -0.5], [-0.4, -0.5], [-0.4, -0.34], [0.13, 0.32], [-0.4, 0.32]])];
    case 'hearts': { const pts = []; for (let i = 0; i < 28; i++) { const t = (i / 28) * 2 * Math.PI; pts.push([(16 * Math.sin(t) ** 3) / 32, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 32 + 0.08]); } return [ex(pts)]; }
    case 'notes': return [ex(ellipsePts(-0.15, -0.36, 0.2, 0.14, 14, 0.4)), ex([[0.0, -0.34], [0.08, -0.34], [0.08, 0.5], [0.0, 0.5]]), ex([[0.08, 0.5], [0.34, 0.22], [0.32, 0.04], [0.08, 0.28]])];
    case 'anger': { const b = [[0.08, 0.5], [0.22, 0.5], [0.24, 0.24], [0.5, 0.22], [0.5, 0.08], [0.12, 0.12]]; return [0, 1, 2, 3].map((q) => ex(b.map(([x, y]) => { let u = x, v = y; for (let k = 0; k < q; k++) [u, v] = [-v, u]; return [u, v]; }))); }
    case 'question': {
      const hook = [];
      for (let i = 0; i <= 12; i++) { const a = (165 - (255 * i) / 12) * DEG; hook.push([0.3 * Math.cos(a), 0.2 + 0.3 * Math.sin(a)]); }
      for (let i = 12; i >= 0; i--) { const a = (165 - (255 * i) / 12) * DEG; hook.push([0.15 * Math.cos(a), 0.2 + 0.15 * Math.sin(a)]); }
      return [ex(hook), ex([[-0.075, -0.24], [0.075, -0.24], [0.075, -0.06], [-0.075, -0.06]]), ex(ellipsePts(0, -0.42, 0.085, 0.085, 12))];
    }
    case 'stars': return [ex(starPts()), ex(starPts(0.42, 0.18), 90)]; // crossed, so it reads from the side too
    default: return [];
  }
}
// a 4-point star glint (two crossed pairs of tapering spikes + a smaller depth pair and a hot centre), lying in XY
function starParts(P, s, color) {
  const out = [glowBall(P, s * 0.28, '#ffffff', 1.2, null, 8)];
  for (const [d, k] of [[[1, 0, 0], 1], [[-1, 0, 0], 1], [[0, 1, 0], 1.25], [[0, -1, 0], 1.25], [[0, 0, 1], 0.6], [[0, 0, -1], 0.6]]) {
    out.push({ kind: 'cone', from: rv(P), to: rv(add(P, scale(d, s * k))), radius: r4(s * 0.16), tipRadius: 0, segments: 5, ...hot(color, 1.2) });
  }
  return out;
}
// the middle of the model (bone extents), or the origin
function middle(ctx) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of ctx.state.bones) if (!b.control && !b.fx) for (const q of [b.head, b.tail]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  return Number.isFinite(lo[0]) ? lo.map((x, i) => (x + hi[i]) / 2) : [0, 0.5, 0];
}
// a random point in a ball of radius R (flattened by fy) around C
function inBall(ctx, C, R, key, fy = 1) {
  const a = u01(ctx.rand(`${key}a`)) * 2 * Math.PI, z = ctx.rand(`${key}z`), rr = R * Math.cbrt(u01(ctx.rand(`${key}r`))), h = Math.sqrt(1 - z * z);
  return add(C, [rr * h * Math.cos(a), rr * z * fy, rr * h * Math.sin(a)]);
}
// wandering: two or three periodic wiggles on a bone's move (whole cycles per loop: the loop is seamless)
function wander(ctx, beats, bone, amp, hz, span, key, n = 3) {
  for (let i = 0; i < n; i++) {
    const a = amp * [1, 0.55, 0.3][i], f = hz * [1, 1.9, 3.3][i] * (1 + 0.2 * ctx.rand(`${key}h${i}`));
    beats.push(loopWig(ctx, bone, { move: [a, a * 0.6, a], phase: u01(ctx.rand(`${key}p${i}`)) * 360, spread: 1.1 + 0.7 * i }, f, span));
  }
}
// a leaf shape lying flat (XZ plane) at P: an extruded outline with a pointed tip
function leafSpec(P, s, color, style) {
  if (style === 'snow') return { kind: 'sphere', center: rv(P), radius: r4(s * 0.35), segments: 6, color, material: 'matte', rough: 0.9 };
  const prof = style === 'petals'
    ? [[0, -0.5], [0.32, -0.25], [0.4, 0.15], [0.2, 0.45], [0, 0.35], [-0.2, 0.45], [-0.4, 0.15], [-0.32, -0.25]]
    : [[0, -0.55], [0.18, -0.35], [0.34, -0.05], [0.3, 0.2], [0.14, 0.42], [0, 0.55], [-0.14, 0.42], [-0.3, 0.2], [-0.34, -0.05], [-0.18, -0.35]];
  return { kind: 'extrude', profile: prof.map(([x, y]) => [r4(x * s), r4(y * s)]), depth: r4(Math.max(0.0015, s * 0.04)), center: rv(P), rotation: [90, 0, 0], color, material: style === 'petals' ? 'cloth' : 'matte' };
}
// a firefly: a dark head and thorax, a glowing lantern abdomen behind, two see-through wings
function fireflyParts(P, s, color) {
  return [
    { kind: 'sphere', center: rv(add(P, [0, 0, s * 0.7])), radius: r4(s * 0.6), segments: 8, color: '#26221c', material: 'gloss' },
    { kind: 'sphere', center: rv(add(P, [0, 0, -s * 0.35])), radius: r4(s * 0.95), segments: 8, ...hot(mix(color, '#fff6c0', 0.3), 1.1) },
    { kind: 'sphere', center: rv(add(P, [s * 0.8, s * 0.7, s * 0.2])), radius: r4(s * 0.7), segments: 6, color: '#dfe8f0', material: 'gloss', opacity: 0.5 },
    { kind: 'sphere', center: rv(add(P, [-s * 0.8, s * 0.7, s * 0.2])), radius: r4(s * 0.7), segments: 6, color: '#dfe8f0', material: 'gloss', opacity: 0.5 },
  ];
}
// a cartoon fly: a dark body, a head and two see-through wings
function flyParts(P, s) {
  return [
    { kind: 'sphere', center: rv(P), radius: r4(s), segments: 8, color: '#1c1c20', material: 'gloss' },
    { kind: 'sphere', center: rv(add(P, [0, 0, s * 1.1])), radius: r4(s * 0.6), segments: 6, color: '#2a2220', material: 'gloss' },
    { kind: 'sphere', center: rv(add(P, [s * 0.9, s * 0.8, -s * 0.2])), radius: r4(s * 0.8), segments: 6, color: '#dfe8f0', material: 'gloss', opacity: 0.55 },
    { kind: 'sphere', center: rv(add(P, [-s * 0.9, s * 0.8, -s * 0.2])), radius: r4(s * 0.8), segments: 6, color: '#dfe8f0', material: 'gloss', opacity: 0.55 },
  ];
}
// a wavy tube standing up from P: cone segments along a loose corkscrew (reads as a squiggle from every side)
function wavyLine(P, h, a, r, color, opacity) {
  const n = 10, out = [];
  const at = (i) => { const th = (2 * Math.PI * i * 1.4) / n; return add(P, [a * Math.sin(th), (h * i) / n, a * 0.55 * (Math.cos(th) - 1)]); };
  for (let i = 0; i < n; i++) {
    const rr = r * (1 - 0.6 * (i / n)), r2 = r * (1 - 0.6 * ((i + 1) / n));
    out.push({ kind: 'cone', from: rv(at(i)), to: rv(at(i + 1)), radius: r4(rr), tipRadius: r4(r2), segments: 6, color, material: 'matte', opacity });
    if (i) out.push({ kind: 'sphere', center: rv(at(i)), radius: r4(rr), segments: 6, color, material: 'matte', opacity });
  }
  return out;
}
// a zig-zag between A and B by midpoint displacement (depth levels), displacement amp x segment length, keyed jitter
function zigzag(A, B, depth, amp, rnd) {
  let pts = [A, B];
  const d0 = norm(sub(B, A)), [u, v] = perp(d0);
  for (let lv = 0; lv < depth; lv++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], m = scale(add(a, b), 0.5), L = len(sub(b, a));
      const off = add(scale(u, rnd(`${lv}u${i}`) * amp * L), scale(v, rnd(`${lv}v${i}`) * amp * L));
      next.push(add(m, off), b);
    }
    pts = next;
  }
  return pts;
}
// ---------------------------------------------------------------- the kinds
// bone-name WORDS each kind looks for (whole words of the name, see findWord), most specific first
const CHIMNEY = ['chimney', 'smokestack', 'stack', 'flue', 'funnel', 'exhaust', 'pipe'];
const FIRE = ['fire', 'campfire', 'bonfire', 'fireplace', 'torch', 'brazier', 'wick', 'candle', 'burner', 'logs', 'firewood'];
const STEAMY = ['vent', 'valve', 'nozzle', 'spout', 'whistle', 'kettle', 'pipe', 'exhaust'];
const SPARKY = ['grinder', 'grindstone', 'anvil', 'welder', 'weld', 'torch', 'blade', 'sword', 'hammer', 'fuse', 'sparkler', 'sparkplug'];
const EXHAUST = ['exhaust', 'tailpipe', 'muffler', 'pipe', 'stack', 'smokestack', 'funnel', 'chimney'];
const WAND = ['wand', 'staff', 'orb', 'gem', 'crystal', 'star', 'scepter', 'sceptre', 'rod'];
const POPPER = ['popper', 'cannon', 'cake', 'confetti', 'pinata'];
const CANOPY = ['canopy', 'treetop', 'foliage', 'leaves', 'tree', 'branch', 'blossom', 'cloud', 'crown'];
const THRUST = ['thruster', 'engine', 'nozzle', 'jet', 'rocket', 'booster', 'afterburner', 'jetpack', 'exhaust'];
const MOUTHY = ['mouth', 'nose', 'snout', 'muzzle', 'beak', 'jaw'];
const STINKY = ['sock', 'cheese', 'bin', 'trash', 'trashcan', 'garbage', 'dumpster', 'diaper', 'boot', 'compost'];

// the flame kind with dir: a pointed flame (fire breath / nozzle), placed and sized from the mouth it leaves
function flameDirected(ctx, p) {
  let at = p.at;
  if (at == null) {
    const m = mouthOf(ctx);
    if (!m) throw new Error("gesture flame: with dir it needs at (the mouth or nozzle): found no nozzle / mouth / jaw / fire bone and no head. Give at: a joint ref like \"jaw.tail\" or a point [x,y,z].");
    at = m.at;
    ctx.note(`flame: from ${m.note} (give at to choose)`);
  } else at = fixPoint(ctx, at, 'at');
  const bn = ctx.refBone(at), calm = p.style !== 'fire';
  let d;
  if (Array.isArray(p.dir)) {
    if (p.dir.length !== 3 || p.dir.some((x) => typeof x !== 'number' || !Number.isFinite(x)) || !(len(p.dir) > 1e-6)) throw new Error(`gesture flame.dir: give a direction [x,y,z] (not [0,0,0]), 'bone' or 'forward'; got ${JSON.stringify(p.dir)}`);
    d = norm(p.dir);
  } else if (p.dir === 'bone') {
    if (!bn) throw new Error("gesture flame.dir 'bone' points along the at bone, but at is a plain point: give at as a joint ref (\"jaw.tail\") or dir as [x,y,z]");
    d = ctx.dir(bn);
  } else if (p.dir === 'forward') {
    const bd = bn ? ctx.dir(bn) : null;
    d = bd && Math.abs(bd[1]) < 0.7 ? bd : norm(add(facing(ctx), [0, -0.12, 0]));
  } else throw new Error(`gesture flame.dir: [x,y,z], 'bone' (along the at bone) or 'forward' (the way the mouth / rig faces); got ${JSON.stringify(p.dir)}`);
  const m = mouthWidth(ctx, bn), SA = Math.sqrt(p.amount);
  const R = (p.size ?? m * (calm ? 0.8 : 1)) * SA;
  const L = (p.height ?? (calm ? R * 5 : clamp(R * 40, ctx.size, ctx.size * 2))) * SA;
  const color = p.color !== '#ff5a14' ? p.color : p.style === 'gas' ? '#6aa8ff' : calm ? '#ff9a2a' : p.color;
  const core = p.core !== '#ffd23a' || !calm ? p.core : '#fff0b0';
  const beats = [];
  flameJet(ctx, beats, at, { R, L, d, color, core, calm, speed: p.speed, span: 3 * ctx.D, follow: p.follow, low: p.low, base: p.style === 'gas' ? '#4f8cff' : null });
  ctx.note(`flame: ${calm ? 'a nozzle flame' : 'fire breath'} along [${rv(d).join(', ')}], ${r4(L)} m long, ${r4(R)} m radius at the mouth (height / size to change)`);
  return ctx.beats(beats, { wrap: true });
}

const KINDS = {
  smoke: {
    summary: 'Smoke from a chimney, stack or pipe: puffs pop out sooty, rise (slowing), swell, bend downwind and pale away. Finds a bone named chimney / stack / flue / funnel / exhaust / pipe; trails behind it if it moves.',
    params: {
      from: { type: 'point', desc: 'Where the smoke leaves: a joint ref ("chimney.tail") or [x,y,z] (default: the tip of a chimney / stack / pipe bone).' },
      every: { type: 'number', default: 0.22, min: 0.05, desc: 'Seconds between puffs.' },
      size: { type: 'number', desc: 'Puff radius at the flue in metres (default: from the flue\'s width, else 4% of the model height).' },
      rise: { type: 'number', desc: 'How high a puff climbs in metres (default 12 puff radii).' },
      wind: { type: 'vec3', desc: 'Wind in m/s (the plume bends this way; [0,0,0] = straight up). Default: a light breeze scaled to the puff, about [0.35,0,0.08] for a house chimney, [0.07,0,0.02] for a pipe.' },
      color: { type: 'color', default: '#55555c', desc: 'Smoke colour (the sooty core; it pales as it spreads). Try #e8e8ee for white wood smoke, #2a2420 for coal.' },
      low: { type: 'bool', desc: 'Low-triangle look for games: one lump a puff and no sooty core (about a quarter of the triangles). New smoke at detail game gets it.' },
    },
    duration: 4,
    example: { op: 'gesture', kind: 'smoke' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', CHIMNEY, 'where the smoke comes out');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn);
      const r = (p.size ?? (w ? w * 0.75 : ctx.size * 0.04)) * Math.sqrt(p.amount), k = r / 0.1;
      const beats = [], em = emitter(ctx, src);
      // a slanted flue gives each puff a short push along it first (an upright one just rises)
      const slant = bn && dot(ctx.dir(bn), [0, 1, 0]) > 0.3 && dot(ctx.dir(bn), [0, 1, 0]) < 0.97 ? em.dir : null;
      smokeFx(ctx, beats, src, { r, every: p.every / p.speed, rise: p.rise ?? r * 12, life: Math.min(3.2, ctx.D * 0.85) / Math.sqrt(p.speed), wind: p.wind ?? scale([0.35, 0, 0.08], k), color: p.color, span: 3 * ctx.D, dir: slant, ...(p.low ? { low: true } : {}) });
      return ctx.beats(beats, { wrap: true });
    },
  },

  flame: {
    summary: 'A flickering flame: a main tongue of three stacked glowing teardrops with hot cores that sway and stretch, licking side tongues, and small licks that break off the tip and rise. calm = a candle flame. Finds a bone named fire / torch / brazier / wick / candle / logs. dir points it: a nozzle flame or a dragon\'s fire breath (dir:\'forward\' from the mouth, sized from the jaw).',
    params: {
      at: { type: 'point', desc: 'The flame\'s base (default: the tip of a fire / torch / candle / wick bone).' },
      size: { type: 'number', desc: 'Base radius in metres (default: from the bone\'s parts, else 6% of the model height).' },
      height: { type: 'number', desc: 'Flame height in metres (default 2.8 x size).' },
      style: { type: 'enum', enum: ['fire', 'calm', 'gas'], default: 'fire', desc: 'fire = wild with side tongues and licks; calm = one steady candle flame; gas = calm and blue-based.' },
      color: { type: 'color', default: '#ff5a14', desc: 'Outer flame colour (try #4cff6a for witch fire, #6aa8ff for gas, #c04cff for magic).' },
      core: { type: 'color', default: '#ffd23a', desc: 'Hot core colour.' },
      follow: { type: 'bool', default: true, desc: 'The flame follows its bone through the clip (a carried torch), staying upright and trailing behind the motion; false = stays put in the world. With dir it rides the bone and turns with it (a dragon swinging its head swings its fire).' },
      dir: { type: 'any', desc: "Point the flame instead of letting it rise: [x,y,z], 'bone' (along the at bone, out of its tip) or 'forward' (along a snout / jaw / nozzle that points out, else the way the rig faces). fire = fire breath: a widening roaring jet with fireballs shot down it that turn to smoke; calm / gas = a nozzle or blowtorch flame. Default at: a nozzle / mouth / jaw bone, else the front of the head. Sized from the mouth: size = its radius there, height = how far it reaches (fire breath default 40 x size, one to two model heights; it fans out to about a quarter of that across)." },
      low: { type: 'bool', desc: 'Low-triangle look for games: two body links with one core, two side tongues, half the licks, six-sided rounds (with dir: no smoke and fewer fireballs). About half the triangles of the full flame. New flames at detail game get it.' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'flame' },
    build(ctx, p) {
      if (p.dir != null) return flameDirected(ctx, p);
      const at = source(ctx, p, 'at', FIRE, 'the flame\'s base');
      const bn = ctx.refBone(at), w = boneWidth(ctx, bn);
      const calm = p.style !== 'fire';
      // a fire bowl / log pile: about its width; a thin stick (torch, wick): a few times its radius, never a fireball
      const R = (p.size ?? (w && w > ctx.size * 0.04 ? w * (calm ? 0.8 : 0.62) : w ? clamp(w * (calm ? 4 : 2), ctx.size * 0.02, ctx.size * 0.055) : ctx.size * 0.055)) * Math.sqrt(p.amount);
      const H = (p.height ?? R * (calm ? 4 : 2.8)) * Math.sqrt(p.amount);
      const color = p.color !== '#ff5a14' ? p.color : p.style === 'gas' ? '#ffb347' : calm ? '#ff9a2a' : p.color;
      const core = p.core !== '#ffd23a' || !calm ? p.core : '#fff0b0';
      const beats = [];
      flameFx(ctx, beats, at, { R, H, color, core, calm, speed: p.speed, span: 3 * ctx.D, follow: p.follow, base: p.style === 'gas' ? '#4f8cff' : p.style === 'calm' ? '#6f8fff' : null, tongues: calm ? 0 : undefined, licks: calm ? 0 : 1, ...(p.low ? { low: true } : {}) });
      return ctx.beats(beats, { wrap: true });
    },
  },

  embers: {
    summary: 'Glowing embers float up from a fire, flicker, tumble, wander on the heat and burn out. Finds a fire / torch / brazier / logs bone; area = how wide the bed they rise from is.',
    params: {
      from: { type: 'point', desc: 'Centre of the ember bed (default: the tip of a fire / torch / brazier bone).' },
      area: { type: 'number', desc: 'Radius they rise from in metres (default: the fire bone\'s width, else 8% of the model height).' },
      every: { type: 'number', default: 0.12, min: 0.02, desc: 'Seconds between embers.' },
      rise: { type: 'number', desc: 'How high they float in metres (default 5 x area).' },
      size: { type: 'number', desc: 'Ember size in metres (default area / 18).' },
      color: { type: 'color', default: '#ff7a22', desc: 'Ember colour (they start a little hotter).' },
      wind: { type: 'vec3', default: [0, 0, 0], desc: 'Drift in m/s.' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'embers' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', FIRE, 'where the embers rise from');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn);
      const area = p.area ?? (w ? w * 0.7 : ctx.size * 0.08);
      const beats = [];
      embersFx(ctx, beats, src, { r: (p.size ?? Math.max(0.004, area / 18)) * Math.sqrt(p.amount), every: p.every / p.speed, rise: (p.rise ?? area * 5) * Math.sqrt(p.amount), life: Math.min(2.4, ctx.D * 0.8) / Math.sqrt(p.speed), color: p.color, area, wind: p.wind, span: 3 * ctx.D });
      return ctx.beats(beats, { wrap: true });
    },
  },

  steam: {
    summary: 'A hissing steam jet from a vent, valve or spout: puffs shoot out narrow and fast, billow into fat white clouds, then float up and drift away. hiss = in bursts, steady = constant, whoosh = one big blast per loop, mist = slow wisps from a cup, a diffuser or a small nozzle (narrow at the outlet, widening as they rise). Each puff lives life seconds (1.5 s; mist 2.4 s); follow keeps the cloud with a moving cup.',
    params: {
      from: { type: 'point', desc: 'The nozzle (default: the tip of a bone named vent / valve / nozzle / spout / whistle / pipe).' },
      dir: { type: 'vec3', desc: 'Jet direction (default: along the nozzle bone, pointing out of its tip).' },
      mode: { type: 'enum', enum: ['hiss', 'steady', 'whoosh', 'mist'], default: 'hiss', desc: 'hiss = bursts of about a second with pauses; steady = never stops; whoosh = one big blast per loop; mist = slow and continuous, no hissing jet: thin wisps leave the outlet narrow and widen as they rise (a hot drink, an aroma diffuser, a small nozzle).' },
      reach: { type: 'number', desc: 'How far the jet carries in metres (default 9 x the nozzle radius).' },
      size: { type: 'number', desc: 'Nozzle radius in metres (default: from the bone\'s parts, else 3% of the model height).' },
      wind: { type: 'vec3', default: [0.15, 0, 0], desc: 'Drift in m/s once the jet slows.' },
      color: { type: 'color', default: '#f4f6f8', desc: 'Steam colour (try #c8f59a for a toxic vent).' },
      life: { type: 'number', min: 0.2, desc: 'Seconds each puff lives, from the nozzle until it has thinned away (default 1.5, mist 2.4, at most 90% of the clip). Longer = a taller, lazier cloud and more puffs alive at once (more triangles, unless particles caps them).' },
      follow: { type: 'bool', desc: "Puffs ride the nozzle's bone, so the cloud moves (and turns) with a carried cup or a walking kettle; default: each puff stays where it was born and a moving source leaves a trail." },
      bright: { type: 'bool', desc: 'Puffs lit from within (their own colour as glow) and denser (opacity 0.7, not 0.4), so white steam reads white instead of grey against a dark room. New steam gets it.' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'steam' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', STEAMY, 'where the steam comes out');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn);
      const r = (p.size ?? (w ? Math.min(w, ctx.size * 0.08) : ctx.size * 0.03)) * Math.sqrt(p.amount);
      const mist = p.mode === 'mist';
      const reach = (p.reach ?? r * (mist ? 2.5 : 9)) * Math.sqrt(p.amount), D = ctx.D, pattern = [], bursts = [];
      if (mist) for (const [i, t] of evenTimes(ctx, 0.11 / p.speed, 0.3, 'smt').times.entries()) pattern.push({ t, big: 0.8 + 0.25 * u01(ctx.rand(`smz${i}`)), riseEase: 'linear' });
      else if (p.mode === 'whoosh') { const n = 14; for (let i = 0; i < n; i++) pattern.push({ t: 0.05 + i * 0.03, big: 1.25 - 0.5 * (i / n) }); bursts.push([0.03, 0.05 + n * 0.03]); }
      else if (p.mode === 'steady') for (const t of evenTimes(ctx, 0.05 / p.speed, 0.2, 'stt').times) pattern.push({ t });
      else { // hiss: bursts with gaps (a little spit first, then the full hiss, then it chokes off)
        const nb = Math.max(1, Math.round(D / (1.5 / p.speed))), Pb = D / nb;
        for (let b = 0; b < nb; b++) {
          const on = Pb * (0.55 + 0.1 * ctx.rand(`sb${b}`)), t0 = b * Pb;
          for (let t = 0, i = 0; t < on; t += 0.055 / p.speed, i++) pattern.push({ t: t0 + t + 0.012 * ctx.rand(`sj${b}_${i}`), big: t < 0.1 ? 0.6 : t > on - 0.15 ? 0.7 : 1 });
          bursts.push([t0 + 0.005, t0 + on]);
        }
      }
      // between blasts the vent never goes dead: lazy wisps dribble out and curl up, so the clouds that drift off stay
      // joined to the pipe by a thin rising trail (hiss pauses, the long wait after a whoosh)
      const life = p.life != null ? Math.min(p.life, D * 0.9) : Math.min(mist ? 2.4 : 1.5, D * 0.9) / Math.sqrt(p.speed);
      if (p.life != null && p.life > D * 0.9) ctx.note(`steam: life ${p.life} s is cut to ${r4(D * 0.9)} s to fit the ${r4(D)} s loop (give a longer duration)`);
      bursts.forEach(([, t1], b) => {
        const nxt = b + 1 < bursts.length ? bursts[b + 1][0] : bursts[0][0] + D, every = 0.09 / p.speed;
        for (let t = t1 + 0.06, i = 0; t < nxt - 0.08; t += every, i++) pattern.push({ t: t + 0.02 * ctx.rand(`sw${b}_${i}`), big: 0.62 + 0.08 * ctx.rand(`swz${b}_${i}`), reachK: 0.2, riseK: 2.2, riseEase: 'out', up: 0.75, life });
      });
      const beats = [];
      // (a longer life climbs higher at the same pace; mist: slow, faint, widening wisps with no haze)
      const lk = p.life != null ? clamp(life / (mist ? 2.4 : 1.5), 0.5, 3) : 1, more = { ...(p.follow ? { follow: true } : {}), ...(p.bright ? { bright: true } : {}) };
      const calmWind = mist && JSON.stringify(p.wind) === '[0.15,0,0]' ? [0.05, 0, 0] : p.wind;
      if (mist) jetPuffs(ctx, beats, src, { tag: 'steam', r, reach, rise: r * 16 * lk, life, wind: calmWind, color: p.color, opacity: 0.24, lumps: 2, segments: 10, pattern, dir: p.dir, spread: 5, jetPart: 0.3, grow: 4.6, ...more });
      else jetPuffs(ctx, beats, src, { tag: 'steam', r, reach, rise: reach * 0.5 * lk, life, wind: p.wind, color: p.color, opacity: 0.4, haze: 0.13, lumps: 5, segments: 13, pattern, dir: p.dir, spread: 8, jetPart: 0.35, grow: 3.2, ...more });
      // the hiss itself: a narrow see-through jet cone fixed to the nozzle that fans out (a hot inner core in it). It
      // snaps on with each blast, flutters while it blows and chokes off; steady keeps it on. The puffs billow out of
      // its far end, so near the nozzle the jet reads as one continuous hiss, not a dotted line of balls.
      const B = ctx.point(src), d0 = p.dir ? norm(p.dir) : bn ? ctx.dir(bn) : [0, 1, 0], Lj = reach * 0.62;
      if (!(len(d0) > 1e-6)) throw new Error('gesture steam.dir: give a direction, not [0,0,0]');
      const jetB = ctx.fxBone('steam_jet', { parent: bn && !ctx.bone(bn).fx ? bn : null, at: B, dir: d0, length: Lj * 0.2 });
      const white = mix(p.color, '#ffffff', 0.5), glowUp = p.bright ? { emissive: 'self', glow: 0.5 } : {};
      const span = 3 * D;
      if (mist) {
        // a faint trumpet of vapour at the outlet, rounded off (no point): the wisps grow out of it, it sways slowly
        const Lm = r * 4;
        ctx.part(jetB, { name: jetB, ...revAlong(B, [0, 1, 0], Lm, [[r * 0.55, 0], [r * 0.7, Lm * 0.3], [r * 1.1, Lm * 0.65], [r * 1.3, Lm * 0.85], [r * 0.9, Lm * 0.96], [0, Lm]], { color: p.color, material: 'matte', opacity: 0.18, segments: 12, ...glowUp }) });
        beats.push(...pwig(ctx, jetB, { scale: [0.06, 0.12, 0.06] }, 1.2, span, 'smf'), ...pwig(ctx, jetB, { rotate: [4, 0, 4] }, 0.7, span, 'smr'));
        return ctx.beats(beats, { wrap: true });
      }
      ctx.part(jetB, { name: jetB, ...revAlong(B, d0, Lj, [[r * 0.5, 0], [r * 0.62, Lj * 0.1], [r * 1.05, Lj * 0.4], [r * 1.55, Lj * 0.72], [r * 1.35, Lj * 0.9], [0, Lj]], { color: p.color, material: 'matte', opacity: 0.3, segments: 18, ...glowUp }) });
      ctx.part(jetB, { name: `${jetB}_core`, ...revAlong(B, d0, Lj * 0.72, [[r * 0.32, 0], [r * 0.4, Lj * 0.12], [r * 0.62, Lj * 0.45], [0, Lj * 0.72]], { color: white, material: 'matte', opacity: 0.5, segments: 14, ...glowUp }) });
      if (bursts.length) {
        beats.push({ bone: jetB, scale: 0, at: 0 });
        for (let m = 0; m < 3; m++) for (const [b0, b1] of bursts) {
          const t0 = b0 + m * D, t1 = b1 + m * D, ch = Math.min(0.12, (t1 - t0) * 0.25);
          beats.push({ bone: jetB, scale: [0.55, 0.45, 0.55], at: [t0, t0 + 0.04], ease: 'out', note: 'spits' });
          beats.push({ bone: jetB, scale: [1, 1, 1], at: [t0 + 0.05, t0 + 0.16], ease: 'snap', note: 'hisses' });
          beats.push({ bone: jetB, scale: [0.7, 0.55, 0.7], at: [t1 - ch - 0.06, t1 - 0.04], ease: 'in', note: 'chokes' });
          beats.push({ bone: jetB, scale: 0, at: [t1 - 0.04, t1 + 0.04], ease: 'in' });
        }
      }
      beats.push(...pwig(ctx, jetB, { scale: [0.07, 0.12, 0.07] }, 9, span, 'sjf'), ...pwig(ctx, jetB, { rotate: rv(scale(perp(d0)[0], 2)) }, 5, span, 'sjr'));
      return ctx.beats(beats, { wrap: true });
    },
  },

  sparks: {
    summary: 'Bright sparks fly from a point in a cone on true ballistic arcs, drawn out as streaks; they hit the floor, bounce once and die (or burn out in the air). stream = a grinder spray, burst = an anvil strike per loop, crackle = a sparkler / fizzing fuse.',
    params: {
      from: { type: 'point', desc: 'Where the sparks come from (default: the tip of a bone named grinder / wheel / anvil / blade / sword / hammer / fuse / weld).' },
      dir: { type: 'vec3', desc: 'Main direction (default: up for burst/crackle; along the bone for stream).' },
      spread: { type: 'number', default: 32, min: 0, max: 180, desc: 'Cone half-angle in degrees.' },
      mode: { type: 'enum', enum: ['stream', 'burst', 'crackle'], default: 'stream', desc: 'stream = continuous spray; burst = one strike per loop; crackle = little random pops all round (spread 180).' },
      rate: { type: 'number', desc: 'Sparks per second (stream default 40, crackle 25) or per burst (default 26).' },
      velocity: { type: 'number', desc: 'Launch speed in m/s (default from the model size: about 2.5 m/s on a 1 m model).' },
      floor: { type: 'number', desc: 'Height where they bounce (default: the lowest bone, or 0).' },
      size: { type: 'number', desc: 'Spark radius in metres (default 0.4% of the model height, at least 3 mm).' },
      color: { type: 'color', default: '#ff9a1f', desc: 'Cooled spark colour (they start near white). Try #7fd4ff for electric, #b6ff5a for magic.' },
      bounce: { type: 'bool', default: true, desc: 'Sparks that land bounce once.' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'sparks', from: 'grinder.tail' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', SPARKY, 'where the sparks fly from');
      const D = ctx.D, sz = ctx.size, pattern = [];
      if (p.mode === 'burst') { const n = Math.round((p.rate ?? 26) * p.amount); for (let i = 0; i < n; i++) pattern.push({ t: 0.08 + 0.025 * u01(ctx.rand(`bt${i}`)), dir: p.dir ? norm(p.dir) : [0, 1, 0] }); }
      else {
        const rate = (p.rate ?? (p.mode === 'crackle' ? 25 : 40)) * p.speed * Math.max(0.2, p.amount);
        for (const t of evenTimes(ctx, 1 / rate, 0.9, 'st').times) pattern.push(p.mode === 'crackle' ? { t, dir: p.dir ? norm(p.dir) : [0, 1, 0] } : { t });
      }
      const spread = p.mode === 'crackle' && p.spread === 32 ? 180 : p.spread;
      const v0 = (p.velocity ?? 2.5 * Math.sqrt(Math.max(0.2, sz))) * (p.mode === 'crackle' ? 0.45 : 1) * Math.sqrt(p.amount);
      const beats = [];
      sparksFx(ctx, beats, src, { tag: 'spark', r: p.size ?? Math.max(0.003, sz * 0.004), v0, floor: p.floor ?? ctx.floor, color: p.color, pattern, spread, dir: p.mode === 'stream' ? p.dir : null, bounce: p.bounce, maxLife: Math.min(1.2, D * 0.9) });
      return ctx.beats(beats, { wrap: true });
    },
  },

  exhaust: {
    summary: 'An engine exhaust: rhythmic puffs of dark smoke chuff out of a tailpipe on a beat, billow and pale as they drift up; the pipe kicks on each chuff; backfire adds an orange flash every few puffs. Trails behind a moving vehicle. Finds a bone named exhaust / tailpipe / muffler / pipe / stack.',
    params: {
      from: { type: 'point', desc: 'The pipe\'s mouth (default: the tip of a bone named exhaust / tailpipe / muffler / pipe / stack).' },
      dir: { type: 'vec3', desc: 'Which way the puffs shoot (default: along the pipe bone).' },
      period: { type: 'number', default: 0.45, min: 0.08, desc: 'Seconds between chuffs (fitted to whole beats per loop; with into, to the clip).' },
      size: { type: 'number', desc: 'Pipe radius in metres (default: from its parts, else 2.5% of the model height).' },
      backfire: { type: 'number', default: 0, min: 0, desc: 'Every Nth chuff spits a flame flash (0 = never).' },
      kick: { type: 'bool', default: true, desc: 'The pipe bone jolts on each chuff (only if it is a pipe-like bone of its own).' },
      color: { type: 'color', default: '#3e3e44', desc: 'Smoke colour (try #8fd0ff for a cartoon steam engine, #222 for diesel).' },
      wind: { type: 'vec3', default: [0, 0, 0], desc: 'Drift in m/s.' },
    },
    duration: 2.7,
    example: { op: 'gesture', kind: 'exhaust', backfire: 4 },
    build(ctx, p) {
      const src = source(ctx, p, 'from', EXHAUST, 'the pipe the smoke leaves');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn), D = ctx.D;
      const r = (p.size ?? (w ? Math.min(w, ctx.size * 0.06) : ctx.size * 0.025)) * Math.sqrt(p.amount);
      let { n, period } = ctx.cycles(p.period / p.speed);
      // backfire every Nth chuff, counted over the whole run: the chuffs per loop are made a multiple of N so it repeats
      const NB = p.backfire > 0 ? Math.round(p.backfire) : 0;
      if (p.backfire > 0 && NB < 1) throw new Error(`gesture exhaust.backfire: every Nth chuff needs a whole N of 1 or more (got ${p.backfire}); 0 = no backfire`);
      if (NB > 1 && n % NB) { const n2 = Math.max(NB, Math.round(n / NB) * NB); ctx.note(`exhaust: ${n2} chuffs per ${D.toFixed(2)} s loop (was ${n}) so a backfire every ${NB} chuffs repeats each loop`); n = n2; period = D / n; }
      const pattern = [];
      for (let i = 0; i < n; i++) pattern.push({ t: i * period + 0.01, big: 0.85 + 0.3 * u01(ctx.rand(`xb${i}`)) });
      const beats = [];
      const { em } = jetPuffs(ctx, beats, src, { tag: 'exhaust', r: r * 1.6, reach: r * 12, rise: r * 24, life: Math.min(1.9, D * 0.9), wind: p.wind, color: shade(p.color, 0.35), soot: p.color, opacity: 0.55, pattern, dir: p.dir, spread: 10, jetPart: 0.3, grow: 4.2 });
      // the pipe jolts back on each chuff (snap out, settle)
      if (p.kick && bn && /pipe|exhaust|muffler|stack|funnel/i.test(bn) && ctx.bone(bn).parent) {
        for (let i = 0; i < 3 * n; i++) { const s = i * period + 0.01; beats.push({ bone: bn, wiggle: { rotate: [2.5 * p.amount, 0, 1.5 * p.amount], hz: 9, decay: 14 }, at: [s, Math.min(s + Math.min(0.3, period * 0.9), 3 * D)] }); }
      }
      // backfire: a flame flash bursts out of the mouth every Nth chuff and snaps back
      if (NB > 0) {
        const f = ctx.fxBone('exhaust_flash', { parent: bn && em.moving ? bn : null, at: em.P0, dir: em.dir(0), length: r * 2 });
        ctx.part(f, { name: f, ...teardrop(sub(em.P0, scale(em.dir(0), r * 0.2)), r * 1.4, r * 5, '#ff7a1a', 0.85, 1) });
        ctx.part(f, { name: `${f}_core`, ...teardrop(em.P0, r * 0.8, r * 3, '#ffe066', null, 1.5) });
        // the teardrop is built up +Y: turn the bone so it points along the pipe
        const turn = eulerOf(quatBetween([0, 1, 0], em.dir(0)));
        beats.push({ bone: f, scale: 0, at: 0 }, { bone: f, rotate: turn, at: 0 });
        for (let i = 0; i < 3 * n; i++) {
          if (i % NB !== NB - 1) continue;
          const s = i * period + 0.01;
          beats.push({ bone: f, scale: [1.3, 1.5, 1.3], at: [s, s + 0.05], ease: 'out', note: 'backfire!' });
          beats.push({ bone: f, wiggle: { scale: 0.2, hz: 24 }, at: [s, s + 0.16] });
          beats.push({ bone: f, scale: 0, at: [s + 0.12, s + 0.2], ease: 'in' });
        }
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  smoke_ring: {
    summary: 'Smoke rings: a ring pops out of a pipe, chimney or mouth with a snap, glides away slowing down, widens, wobbles and fades. Finds a bone named pipe / chimney / stack / mouth.',
    params: {
      from: { type: 'point', desc: 'Where the rings come out (default: the tip of a pipe / chimney / stack / mouth bone).' },
      dir: { type: 'vec3', desc: 'Which way they travel (default: along the bone).' },
      every: { type: 'number', default: 1.3, min: 0.3, desc: 'Seconds between rings.' },
      size: { type: 'number', desc: 'Ring radius at the mouth in metres (default: from the bone\'s parts, else 3% of the model height).' },
      travel: { type: 'number', desc: 'How far a ring glides in metres (default 14 x size).' },
      color: { type: 'color', default: '#d6d6dc', desc: 'Ring colour (try #b98cff for a wizard\'s pipe).' },
    },
    duration: 3.9,
    example: { op: 'gesture', kind: 'smoke_ring' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', ['mouth', ...CHIMNEY.filter((w) => w !== 'mouth')], 'where the rings come out');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn), em = emitter(ctx, src), D = ctx.D;
      // a mouth blows small rings (a smoker's O is a couple of cm) that glide further for their size
      const mouthy = bn && tokens(bn).some((k) => MOUTHY.includes(k) || k === 'lips' || k === 'lip');
      const R = (p.size ?? (w ? Math.min(w * 0.9, ctx.size * 0.1) : ctx.size * (mouthy ? 0.022 : 0.03))) * Math.sqrt(p.amount);
      const travel = p.travel ?? R * (mouthy && p.size == null ? 16 : 14), life = Math.min(2.6, D * 0.92);
      if (p.dir && !(len(p.dir) > 1e-6)) throw new Error('gesture smoke_ring.dir: give a direction, not [0,0,0]');
      // a ring must not thread round something in its way (a pipe held in the mouth): test the path the ring sweeps
      // (it widens as it goes) against the rig's solids in the bind pose, and tilt the default direction away (upward
      // first) until clear; the tilt rides the bone like the default direction does
      const d0 = p.dir ? norm(p.dir) : bn ? ctx.dir(bn) : [0, 1, 0], obs = obstacles(ctx, { skip: (b) => b === bn });
      const pts = obs.flatMap((o) => obsPoints(o, Math.max(0.004, R * 0.25)));
      // (the ring is squeezed small as it leaves and has covered about a fifth of its glide when it has popped open)
      const hits = (d) => pts.filter(({ p: Q, r }) => { const v = sub(Q, em.P0), a = dot(v, d); if (a < -R * 0.3 || a > travel * 0.7) return false; const Rr = a < travel * 0.2 ? R * (0.25 + 0.75 * Math.max(0, a) / (travel * 0.2)) : R * (1 + (1.3 * (a - travel * 0.2)) / (travel * 0.8)); return len(sub(v, scale(d, a))) < Rr + R * 0.3 + r; }).length;
      let dirUse = d0, dodge = 0;
      if (!p.dir && pts.length && hits(d0)) {
        const [u, v] = perp(d0), cands = [];
        for (const deg of [10, 18, 26, 34, 42]) for (let i = 0; i < 12; i++) { const ph = (i / 12) * 2 * Math.PI, side = add(scale(u, Math.cos(ph)), scale(v, Math.sin(ph))); cands.push({ deg, d: norm(add(scale(d0, Math.cos(deg * DEG)), scale(side, Math.sin(deg * DEG)))) }); }
        cands.sort((a, b) => a.deg - b.deg || b.d[1] - a.d[1]); // the smallest tilt; among equals, the most upward
        const best = cands.find((c) => !hits(c.d));
        if (best) { dirUse = best.d; dodge = best.deg; ctx.note(`smoke_ring: tilted the rings ${best.deg} deg off ${bn || 'the emitter'} so they clear the solids in front (give dir to choose)`); }
        else ctx.warn('smoke_ring: something solid sits in the rings\' path and no tilt up to 42 deg clears it; give dir or from');
      }
      const { times } = evenTimes(ctx, p.every / p.speed, 0.12, 'rt');
      const sch = schedule(ctx, times.map((t) => ({ t, life })));
      const beats = [], lanes = [];
      for (let l = 0; l < sch.lanes; l++) {
        const q = particle(ctx, `smoke_ring_${l + 1}`, em.P0, { '': smokeRingParts(ctx, em.P0, R, p.color, `rg${l}`) });
        lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
      }
      for (const e of sch.all) {
        const q = lanes[e.lane], lf = q.leaves[''], s = e.s, k = e.k, T = e.life, P = em.at(s);
        const d = p.dir ? norm(p.dir) : dodge ? norm(quatRotate(em.q(s), dirUse)) : em.dir(s), turn = eulerOf(quatBetween([0, 1, 0], d));
        const tilt = [r4(6 * ctx.rand(`rx${k}`)), 0, r4(6 * ctx.rand(`rz${k}`))];
        beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
        beats.push({ bone: lf, rotate: turn, at: s - hop(ctx) });
        beats.push({ bone: lf, scale: [0.25, 0.6, 0.25], at: [s, s + 0.06], ease: 'out', note: 'squeezed out' });
        beats.push({ bone: lf, scale: [1, 1, 1], at: [s + 0.06, s + 0.28], ease: 'snap', note: 'pops open' });
        beats.push({ bone: q.c, by: rv(scale(d, travel)), at: [s, s + T], ease: 'out', note: 'glides, slowing' });
        beats.push({ bone: q.r, by: [r4(0.12 * travel * ctx.rand(`dx${k}`)), r4(travel * 0.18), r4(0.12 * travel * ctx.rand(`dz${k}`))], at: [s + 0.3, s + T], ease: 'in', note: 'drifts up' });
        beats.push({ bone: lf, scale: [2.3, 0.95, 2.3], at: [s + 0.28, s + T * 0.8], ease: 'out', note: 'widens and thins' });
        beats.push({ bone: lf, scale: 0, at: [s + T * 0.8, s + T], ease: 'in' });
        beats.push({ bone: q.r, wiggle: { rotate: [7, 0, 7], hz: 1.6, spread: 1.6, phase: u01(ctx.rand(`rp${k}`)) * 360 }, at: [s + 0.2, s + T] });
        beats.push({ bone: q.r, rotate: tilt, at: [s, s + T * 0.5] });
        resetP(ctx, beats, q, s + T + 0.002);
        beats.push({ bone: q.r, rotate: [0, 0, 0], at: s + T + 0.002 });
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  campfire: {
    summary: 'A whole campfire in one word: a flickering flame with licking tongues, embers floating up, pale smoke rising from the top and a glowing ember bed. Finds a bone named fire / campfire / brazier / logs / torch.',
    params: {
      at: { type: 'point', desc: 'The fire\'s base (default: the tip of a fire / campfire / brazier / logs / torch bone).' },
      size: { type: 'number', desc: 'Fire radius in metres (default: from the bone\'s parts, else 8% of the model height).' },
      smoke: { type: 'bool', default: true, desc: 'Smoke rising off the top.' },
      embers: { type: 'bool', default: true, desc: 'Embers floating up.' },
      color: { type: 'color', default: '#ff5a14', desc: 'Flame colour (try #4cff6a for a witch\'s fire).' },
      wind: { type: 'vec3', default: [0.1, 0, 0.03], desc: 'Drift of the smoke and embers in m/s.' },
    },
    duration: 4,
    example: { op: 'gesture', kind: 'campfire' },
    build(ctx, p) {
      const at = source(ctx, p, 'at', FIRE, 'the fire\'s base');
      const bn = ctx.refBone(at), w = boneWidth(ctx, bn), D = ctx.D, span = 3 * D;
      const R = (p.size ?? (w && w > ctx.size * 0.04 ? w * 0.62 : ctx.size * 0.08)) * Math.sqrt(p.amount), H = R * 2.8, B = ctx.point(at);
      const beats = [];
      flameFx(ctx, beats, at, { R, H, color: p.color, core: '#ffd23a', calm: false, speed: p.speed, span, follow: true });
      // the ember bed glows and breathes under the flame
      const bed = ctx.fxBone('campfire_bed', { parent: bn, at: B, length: R * 0.2 });
      ctx.part(bed, { name: bed, kind: 'revolve', from: rv(add(B, [0, -R * 0.06, 0])), to: rv(add(B, [0, R * 0.16, 0])), profile: [[0, 0], [R * 0.95, 0], [R * 0.75, R * 0.1], [R * 0.35, R * 0.18], [0, R * 0.2]].map(([a, b]) => [r4(a), r4(b)]), segments: 18, ...hot(mix(p.color, '#ff2a00', 0.4), 0.9), opacity: 0.85 });
      beats.push(...pwig(ctx, bed, { scale: [0.04, 0.06, 0.04] }, 0.9, span, 'bed'));
      if (p.embers) embersFx(ctx, beats, at, { tag: 'campfire_ember', r: Math.max(0.004, R / 16), every: 0.16 / p.speed, rise: H * 2.4, life: Math.min(2.4, D * 0.8), color: mix(p.color, '#ff9a2a', 0.5), area: R * 0.8, wind: p.wind, span });
      if (p.smoke) {
        const top = { at, offset: [0, H * 0.95, 0] };
        smokeFx(ctx, beats, top, { tag: 'campfire_smoke', r: R * 0.3, every: 0.42 / p.speed, rise: H * 2.4, life: Math.min(2.6, D * 0.8), wind: scale(p.wind, 3), color: '#7a7a80', light: '#b4b4ba', opacity: 0.22, grow: 3, span });
      }
      return ctx.beats(beats, { wrap: true });
    },
  },
  sparkle: {
    summary: 'Magic glints orbit a point (a wand tip, an orb, a gem) on crossing paths, each twinkling with a sharp flash and a twist, shedding fairy dust that drifts down and fades. Follows the point if its bone moves. Finds a bone named wand / staff / orb / gem / crystal / star.',
    params: {
      at: { type: 'point', desc: 'The centre (default: the tip of a wand / staff / orb / gem / crystal / star bone).' },
      count: { type: 'number', default: 7, min: 1, max: 24, desc: 'How many glints orbit.' },
      radius: { type: 'number', desc: 'Orbit radius in metres (default 6% of the model height, at least 5 cm).' },
      color: { type: 'color', default: '#ffe27a', desc: 'Glint colour (alternates with a paler second colour). Try #9fe8ff for ice, #ff8af0 for fairy.' },
      color2: { type: 'color', default: '#bfefff', desc: 'Second glint colour.' },
      dust: { type: 'bool', default: true, desc: 'Each twinkle sheds a mote of fairy dust that drifts down.' },
    },
    duration: 3,
    example: { op: 'gesture', kind: 'sparkle', at: 'wand.tail' },
    build(ctx, p) {
      const at = source(ctx, p, 'at', WAND, 'where the sparkle is');
      const bn = ctx.refBone(at), em = emitter(ctx, at), D = ctx.D, span = 3 * D, P0 = em.P0;
      // big enough to read at full-body framing: stars about R / 2 long, round a pulsing glow at the tip
      const R = (p.radius ?? Math.max(0.05, ctx.size * 0.06)) * Math.sqrt(p.amount), s = R * 0.45;
      const hub = ctx.fxBone('sparkle', { parent: bn, at: P0, length: R * 0.3 });
      const beats = [], orbits = [], dust = [];
      const glow = ctx.fxBone('sparkle_glow', { parent: hub, at: P0, length: R * 0.2 });
      ctx.part(glow, { name: glow, ...glowBall(P0, R * 0.15, mix(p.color, '#ffffff', 0.6), 1.4, 0.6, 12) });
      beats.push(...pwig(ctx, glow, { scale: 0.22 }, 1.6, span, 'sgl'));
      // the wand's own stick runs back from the tip: keep every orbit at least ~49 deg off its line, so no glint ever
      // passes through the shaft (an orbit plane tilted toward the stick's line would cross it)
      const shaft = bn ? ctx.dir(bn) : null;
      for (let i = 0; i < p.count; i++) {
        let u = norm([ctx.rand(`u${i}x`), ctx.rand(`u${i}y`) * 0.8, ctx.rand(`u${i}z`)]);
        let n = norm(cross(u, norm([ctx.rand(`n${i}x`), 1.2 + ctx.rand(`n${i}y`), ctx.rand(`n${i}z`)])));
        if (shaft) {
          const sg = dot(n, shaft) >= 0 ? 1 : -1;
          for (let k = 0; k < 20 && Math.abs(dot(n, shaft)) < 0.75; k++) n = norm(add(n, scale(shaft, 0.15 * sg)));
          u = norm(sub(u, scale(n, dot(u, n))));
        }
        const rr = R * (0.75 + 0.4 * u01(ctx.rand(`rr${i}`))), G0 = add(P0, scale(u, rr));
        const piv = ctx.fxBone('sparkle_orbit', { parent: hub, at: P0, length: R * 0.2 });
        const g = ctx.fxBone('sparkle_glint', { parent: piv, at: G0, length: s });
        const c = i % 2 ? p.color2 : p.color;
        for (const sp of starParts(G0, s * (0.8 + 0.4 * u01(ctx.rand(`gs${i}`))), c)) ctx.part(g, { name: g, ...sp });
        const turns = (1 + (i % 3 === 2 ? 1 : 0)) * (i % 2 ? -1 : 1); // per loop (speed already shortens the loop)
        spin(beats, piv, n, 360 * turns * 3, 0, span);
        orbits.push({ u, n, rr, turns, g });
        // twinkles: a sharp flash with a twist, then back to a dim glint; whole number per loop, keyed by place in loop
        const m = Math.max(1, Math.round(D / (0.8 + 0.5 * u01(ctx.rand(`tm${i}`))))), base = 0.42;
        beats.push({ bone: g, scale: base, at: 0 });
        for (let rep = 0; rep < 3; rep++) for (let j = 0; j < m; j++) {
          const tt = rep * D + ((j + 0.5 + 0.35 * ctx.rand(`tw${i}_${j}`)) * D) / m;
          if (tt < 0.08 || tt > span - 0.4) continue;
          const sp = 1.22 + 0.33 * u01(ctx.rand(`tp${i}_${j}`));
          beats.push({ bone: g, scale: sp, at: [tt - 0.07, tt], ease: 'out', note: 'twinkle' });
          beats.push({ bone: g, scale: base, at: [tt, tt + 0.32], ease: 'in' });
          beats.push({ bone: g, rotate: [0, 0, j % 2 ? 0 : 45], at: [tt - 0.07, tt + 0.25], ease: 'out' });
          if (p.dust && rep === 1) dust.push({ t: tt - D, i, j }); // one mote per twinkle (the scheduler repeats it every loop)
        }
      }
      // fairy dust: a mote leaves the glint where it is at the twinkle and drifts down, swaying, shrinking
      if (p.dust && dust.length) {
        const life = Math.min(1.3, D * 0.9);
        const sch = schedule(ctx, dust.map((d) => ({ t: d.t, life, d })));
        const lanes = [];
        for (let l = 0; l < sch.lanes; l++) {
          const q = particle(ctx, `sparkle_dust_${l + 1}`, P0, { '': [glowBall(P0, s * 0.16, l % 2 ? p.color2 : p.color, 1.1, null, 6)] });
          lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
        }
        for (const e of sch.all) {
          const q = lanes[e.lane], o = orbits[e.d.i], s0 = e.s, lf = q.leaves[''];
          const ang = (360 * o.turns * s0) / D;
          const G = add(em.at(s0), quatRotate(em.q(s0), quatRotate(quatAxisAngle(o.n, ang * DEG), scale(o.u, o.rr))));
          beats.push({ bone: q.c, move: rv(sub(G, P0)), at: s0 - hop(ctx) });
          beats.push({ bone: q.r, by: [0, r4(-R * (1.6 + 0.8 * u01(ctx.rand(`df${e.k}`)))), 0], at: [s0, s0 + life], ease: 'smooth', note: 'drifts down' });
          beats.push({ bone: lf, scale: 1, at: [s0, s0 + 0.05] });
          beats.push({ bone: lf, wiggle: { move: [R * 0.15, 0, R * 0.15], hz: 1.4, spread: 1.6, phase: u01(ctx.rand(`dp${e.k}`)) * 360 }, at: [s0, s0 + life] });
          beats.push({ bone: lf, scale: 0, at: [s0 + life * 0.4, s0 + life], ease: 'in' });
          resetP(ctx, beats, q, s0 + life + 0.002);
        }
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  confetti: {
    summary: 'A burst of confetti: coloured paper bits and a few streamers shoot up in a cone, slow to a stop, then flutter down swinging and tumbling, and land flat on the floor. One-shot by default (loop:true bursts once per loop). Bursts from a popper / cannon / cake bone, else above the head, else the origin.',
    params: {
      from: { type: 'point', desc: 'Where it bursts from (default: a popper / cannon / cake bone\'s tip, else just above the head, else the ground at the middle).' },
      count: { type: 'number', default: 40, min: 1, max: 120, desc: 'How many bits.' },
      height: { type: 'number', desc: 'How high the burst goes in metres (default half the model height, at least 0.5).' },
      spread: { type: 'number', default: 32, min: 0, max: 90, desc: 'Cone half-angle in degrees.' },
      dir: { type: 'vec3', default: [0, 1, 0], desc: 'Burst direction.' },
      colors: { type: 'array', default: ['#ff4f6a', '#ffd23f', '#3ec1ff', '#7cff6b', '#c77dff', '#ff9f43', '#ffffff'], desc: 'Paper colours.' },
      size: { type: 'number', desc: 'Bit size in metres (default 1.8% of the model height, at least 1.2 cm).' },
      floor: { type: 'number', desc: 'Where they land (default: the lowest bone, or 0).' },
      tidy: { type: 'bool', desc: "In a looping clip with a start: the bits vanish as the loop ends, so none lie on the floor before the burst (without it, last loop's bits lie there from t=0 until just before start). The tools write it on new confetti with a start." },
    },
    duration: 4.5,
    loop: false,
    wraps: true, // with loop:true it is written round the loop (ctx.beats wrap), so a start turns it inside the loop
    example: { op: 'gesture', kind: 'confetti' },
    build(ctx, p) {
      let src = p.from;
      if (src == null) { const b = findWord(ctx, POPPER); src = b ? `${b}.tail` : ctx.find('head') ? { at: `${ctx.find('head')}.tail`, offset: [0, ctx.size * 0.04, 0] } : (() => { const m = middle(ctx); return [m[0], ctx.floor, m[2]]; })(); }
      const em = emitter(ctx, src), D = ctx.D, loop = ctx.loop, floor = p.floor ?? ctx.floor;
      if (loop && D < 3) throw new Error(`gesture confetti: needs about 4 s to burst and flutter down, but ${ctx.baseClip ? `the '${ctx.baseClip}' clip loops every ${D.toFixed(2)} s` : `the loop is only ${D.toFixed(2)} s`}. ${ctx.baseClip ? `Use base:"${ctx.baseClip}", name:"party" (a new clip of whole '${ctx.baseClip}' loops with the confetti on top), or give duration: 4.` : 'Give duration: 4 or more.'}`);
      // bursting over a character: every bit is thrown a little outward and drifts out fast as it starts to fall, so
      // it flutters down round the body, not through the head and chest
      const overBody = !!ctx.find('head') && em.P0[1] > middle(ctx)[1], clear = ctx.size * 0.14;
      const umin = overBody ? (1 - Math.cos(p.spread * 0.4 * DEG)) / Math.max(1e-6, 1 - Math.cos(p.spread * DEG)) : 0;
      const h = (p.height ?? Math.max(0.5, ctx.size * 0.5)) * Math.sqrt(p.amount), w = p.size ?? Math.max(0.012, ctx.size * 0.018);
      const up = norm(p.dir), t0 = 0.12, beats = [];
      const span = loop ? 3 * D : D;
      const bits = [];
      for (let i = 0; i < p.count; i++) {
        const streamer = i % 7 === 3, c = p.colors[i % p.colors.length];
        const P0 = em.P0;
        const q = particle(ctx, `confetti_${i + 1}`, P0, { '': [{ kind: 'box', center: rv(P0), size: streamer ? rv([w * 0.22, 0.0012, w * 4]) : rv([w, 0.0012, w * 0.7]), color: c, material: 'paint', rough: 0.6 }] });
        bits.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
      }
      const reps = loop ? 3 : 1;
      let squeezed = false;
      // tidy: the burst is moved to start (ctx.beats moves the first bit to it), so they land, lie and vanish by the loop's
      // end, not by the next burst (a loop's first play would show bits lying before anything burst)
      let late = 0;
      if (loop && p.tidy && ctx.startAt != null) {
        late = Math.max(0, ctx.startAt - Math.min(...bits.map((q, i) => t0 + 0.02 * u01(ctx.rand(`ct${i}`)))));
        if (D - late < 1.6) { ctx.note(`confetti.tidy: start ${ctx.startAt} leaves ${(D - late).toFixed(2)} s before the loop ends, too little to burst and land: the bits lie over the loop point instead (start earlier, or a longer clip)`); late = 0; }
      }
      for (let rep = 0; rep < reps; rep++) bits.forEach((q, i) => {
        const s = rep * D + t0 + 0.02 * u01(ctx.rand(`ct${i}`)), lf = q.leaves[''], P = em.at(s);
        const dd = coneDir(up, p.spread, 2 * (umin + (1 - umin) * u01(ctx.rand(`ca${i}`))) - 1, ctx.rand(`cb${i}`));
        const hi = h * (0.55 + 0.55 * u01(ctx.rand(`ch${i}`))), Tup = 0.32 + 0.22 * u01(ctx.rand(`cu${i}`));
        const apex = add(P, scale(dd, hi)), fallH = Math.max(0.01, apex[1] - floor - 0.002);
        let vt = (0.75 + 0.35 * u01(ctx.rand(`cv${i}`))) * Math.sqrt(Math.max(0.5, ctx.size / 1.8)), Tf = fallH / vt + 0.18;
        const avail = (loop ? D - 0.5 - late : D - 0.12) - (s - rep * D) - Tup;
        if (Tf > avail) { Tf = Math.max(0.3, avail); vt = fallH / Tf; squeezed = true; }
        const land = s + Tup + Tf, ah = [apex[0] - P[0], 0, apex[2] - P[2]], aR = len(ah);
        let drift = scale(norm([ctx.rand(`cdx${i}`), 0, ctx.rand(`cdz${i}`)]), hi * (0.3 + 0.5 * u01(ctx.rand(`cdr${i}`))));
        if (overBody) { // outward from the body's axis, at least to clear it, plus a little sideways scatter
          const o = aR > 1e-4 ? scale(ah, 1 / aR) : norm([ctx.rand(`cdx${i}`), 0, ctx.rand(`cdz${i}`)]), Rf = Math.max(aR + hi * (0.2 + 0.4 * u01(ctx.rand(`cdr${i}`))), clear * (1.1 + 0.5 * u01(ctx.rand(`cdq${i}`))));
          drift = add(scale(o, Rf - aR), scale(norm(cross([0, 1, 0], o)), hi * 0.25 * ctx.rand(`cdt${i}`)));
        }
        beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s - hop(ctx) });
        beats.push({ bone: lf, scale: 1, at: [s, s + 0.04] });
        beats.push({ bone: q.c, by: rv(scale(dd, hi)), at: [s, s + Tup], ease: 'out', note: 'shoots up, slowing (air drag)' });
        const ti = Math.min(0.3, Tf * 0.3);
        // falling (riser): from rest up to its slow terminal speed, then steady; drifting (carrier): out fast, then slower
        beats.push({ bone: q.r, by: [0, r4(-vt * ti * 0.5), 0], at: [s + Tup, s + Tup + ti], ease: 'in' });
        beats.push({ bone: q.r, by: [0, r4(-(fallH - vt * ti * 0.5)), 0], at: [s + Tup + ti, land], ease: 'linear', note: 'flutters down' });
        beats.push({ bone: q.c, by: rv(drift), at: [s + Tup, land], ease: 'out', note: 'drifts out' });
        // flutter: swings side to side, tilting with the swing, and tumbles
        const sw = Math.max(0.03, h * 0.06), hz = 0.9 + 0.7 * u01(ctx.rand(`cf${i}`)), ph = u01(ctx.rand(`cp${i}`)) * 360;
        beats.push({ bone: lf, wiggle: { move: [sw, 0, sw * 0.5], hz, phase: ph, spread: 0.8, fade: 0.35 }, at: [s + Tup * 0.7, land] });
        beats.push({ bone: lf, wiggle: { rotate: [30, 0, 45], hz, phase: ph + 90, spread: 0.8, fade: 0.25 }, at: [s + Tup * 0.7, land] });
        const yaw = 180 * ctx.rand(`cy${i}`);
        spin(beats, lf, [ctx.rand(`cs${i}x`), 0.4, ctx.rand(`cs${i}z`)], 360 * (1 + Math.round(2 * u01(ctx.rand(`cn${i}`)))), s, land - 0.12);
        beats.push({ bone: lf, rotate: [0, r4(yaw), 0], at: [land - 0.12, land], ease: 'out', note: 'lands flat' });
        if (loop) { beats.push({ bone: lf, scale: 0, at: [rep * D + D - 0.35 - late, rep * D + D - 0.1 - late], ease: 'in' }); resetP(ctx, beats, q, rep * D + D - 0.1 - late); }
      });
      if (squeezed) ctx.note(`confetti: some bits fall faster to land within the ${D.toFixed(2)} s clip (give a longer duration for a lazier flutter)`);
      return ctx.beats(beats, loop ? { wrap: true } : {});
    },
  },

  electric_arc: {
    summary: 'A crackling electric arc between two points: a jagged chain of glowing segments that re-jitters many times a second, with flickering side branches and glowing contact points. Finds two electrode / terminal / coil / horn bones, else arcs between the hands, else strikes from one point down to the floor. zap = in bursts.',
    params: {
      from: { type: 'point', desc: 'One end (default: an electrode / terminal / coil / horn bone\'s tip, else hand.L).' },
      to: { type: 'point', desc: 'The other end (default: a second such bone, else hand.R, else straight down to the floor).' },
      mode: { type: 'enum', enum: ['arc', 'zap'], default: 'arc', desc: 'arc = always on; zap = bursts of crackle with dark gaps.' },
      jag: { type: 'number', default: 0.32, min: 0, max: 1, desc: 'How jagged (sideways kick of each kink, as a fraction of its length).' },
      branches: { type: 'number', default: 2, min: 0, max: 6, desc: 'Flickering side forks.' },
      width: { type: 'number', desc: 'Core thickness in metres (default 0.6% of the arc length, at least 2 mm).' },
      color: { type: 'color', default: '#8fe3ff', desc: 'Glow colour (the core is near white). Try #d58cff for magic, #b6ff5a for toxic.' },
      rate: { type: 'number', default: 15, min: 2, max: 60, desc: 'Re-jitters per second.' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'electric_arc' },
    build(ctx, p) {
      // contacts by name, most specific first: two of a kind (electrode.L / electrode.R), the far apart pair
      let elec = [];
      for (const ws of [['electrode'], ['terminal'], ['horn', 'antenna'], ['prong'], ['zapper', 'emitter'], ['tesla'], ['coil']]) { const hit = ctx.bones().filter((n) => !ctx.bone(n).fx && tokens(n).some((k) => ws.includes(k) || ws.some((w) => k === `${w}s`))); if (hit.length >= 2 || (hit.length && !elec.length)) { elec = hit; if (hit.length >= 2) break; } }
      if (elec.length > 2) { const a0 = ctx.tail(elec[0]); elec = [elec[0], elec.slice(1).reduce((m, n) => (len(sub(ctx.tail(n), a0)) > len(sub(ctx.tail(m), a0)) ? n : m))]; }
      // the hands only when they are held well off the floor (a biped): a four-legged rig's "hands" are its front paws
      const hl = ctx.find('hand.L'), hr = ctx.find('hand.R'), handsUp = hl && hr && Math.min(ctx.tail(hl)[1], ctx.tail(hr)[1]) > ctx.floor + 0.3 * ctx.size;
      const hands = handsUp ? [hl, hr] : null;
      let A = p.from ?? (elec[0] ? `${elec[0]}.tail` : hands ? `${hands[0]}.tail` : null);
      if (A == null) throw new Error(`gesture electric_arc: needs from (and to): no bone named electrode / terminal / coil / horn${hl && hr ? ', and the hands are down at the floor (front paws?)' : ', and no hands'}. Give from: "rod.tail" (and to: a second point; without to it strikes down to the floor).`);
      const viaHands = p.from == null && p.to == null && !elec.length && !!hands;
      let B = p.to ?? (p.from == null && elec[1] ? `${elec[1]}.tail` : viaHands ? `${hands[1]}.tail` : null);
      const emA = emitter(ctx, A);
      const ground = B == null;
      const emB = ground ? { P0: [emA.P0[0], ctx.floor, emA.P0[2]], at: (t) => { const a = emA.at(t); return [a[0], ctx.floor, a[2]]; }, bone: null } : emitter(ctx, B);
      const A0 = emA.P0, B0 = emB.P0, Ltot = len(sub(B0, A0));
      if (Ltot < 1e-3) throw new Error('gesture electric_arc: from and to are the same point; give two different points');
      const depth = Ltot > ctx.size * 0.6 ? 4 : 3, N = 2 ** depth, L0 = Ltot / N;
      const r = (p.width ?? Math.max(0.002, Ltot * 0.006)) * Math.sqrt(p.amount), D = ctx.D, beats = [];
      const core = mix(p.color, '#ffffff', 0.7);
      const segBone = (nm, P) => {
        const b = ctx.fxBone(nm, { at: P, dir: [0, 1, 0], length: L0 });
        ctx.part(b, { name: b, kind: 'cylinder', from: rv(P), to: rv(add(P, [0, L0, 0])), radius: r4(r), segments: 6, ...hot(core, 1.4) });
        ctx.part(b, { name: `${b}_halo`, kind: 'cylinder', from: rv(P), to: rv(add(P, [0, L0, 0])), radius: r4(r * 3.2), segments: 8, ...hot(p.color, 1.1), opacity: 0.4 });
        ctx.part(b, { name: `${b}_knot`, kind: 'sphere', center: rv(P), radius: r4(r * 1.15), segments: 6, ...hot(core, 1.4) });
        return b;
      };
      const segs = [];
      for (let i = 0; i < N; i++) segs.push(segBone('arc_seg', add(A0, scale(sub(B0, A0), i / N))));
      const nb = Math.round(p.branches), BR = 3, brs = [];
      for (let b = 0; b < nb; b++) { const row = []; for (let i = 0; i < BR; i++) row.push(segBone('arc_fork', A0)); brs.push(row); }
      // place a segment bone on P -> Q at time t (or hide it)
      const place = (bone, P, Q, t, w, on) => {
        const d = sub(Q, P), l = len(d);
        beats.push({ bone, move: rv(sub(P, ctx.head(bone))), rotate: eulerOf(quatBetween([0, 1, 0], l > 1e-6 ? scale(d, 1 / l) : [0, 1, 0])), scale: on && l > 1e-6 ? rv([w, l / L0, w]) : 0, at: Math.max(0, t - 1e-4) }); // a hair before its bake frame
      };
      // every BAKE frame: the arc is re-fitted between where its ends are now (it never lags a moving hand); the jitter
      // pattern changes every `per` whole frames (rate rounded to the frame rate), so each pattern holds, then jumps
      const fps = ctx.state.settings?.fps ?? 30, nh = Math.max(2, Math.round(D * fps)), per = Math.max(1, Math.round(fps / (p.rate * p.speed)));
      const nF = Math.max(2, Math.round(nh / per)), zapOn = (j) => p.mode === 'arc' || Math.floor((j / nF) * Math.max(1, Math.round(D / 0.7)) * 2) % 2 === 0 && u01(ctx.rand(`zo${j}`)) > 0.12;
      // between the hands the arc bows out in FRONT of the body (a straight line would run through the hips)
      const bowV = viaHands ? scale(facing(ctx), 0.38 * Ltot) : null;
      if (viaHands) ctx.note(`electric_arc: arcs between ${hands[0]} and ${hands[1]}, bowed out in front of the body (give from / to for other ends)`);
      for (let fr = 0; fr <= nh; fr++) {
        const t = (fr * D) / nh, jj = Math.floor((fr * nF) / nh) % nF, on = zapOn(jj);
        const a = emA.at(t), b = emB.at(t), rnd = (k) => ctx.rand(`z${jj}_${k}`);
        let pts = zigzag(a, b, depth, p.jag * (ground ? 1.2 : 1), rnd);
        if (bowV) pts = pts.map((q, i) => add(q, scale(bowV, (4 * i * (N - i)) / (N * N))));
        const w = 0.7 + 0.6 * u01(ctx.rand(`w${jj}`));
        for (let i = 0; i < N; i++) place(segs[i], pts[i], pts[i + 1], t, w, on);
        brs.forEach((row, bi) => {
          const vis = on && u01(ctx.rand(`bv${jj}_${bi}`)) > 0.35;
          const f = 1 + Math.floor(u01(ctx.rand(`bf${jj}_${bi}`)) * (N - 2));
          const d0 = norm(sub(pts[f + 1], pts[f])), [u, v] = perp(d0);
          let P = pts[f], dir = norm(add(d0, add(scale(u, 1.1 * ctx.rand(`bu${jj}_${bi}`)), scale(v, 1.1 * ctx.rand(`bw${jj}_${bi}`)))));
          row.forEach((bone, i) => {
            const Q = add(P, scale(norm(add(dir, add(scale(u, 0.6 * ctx.rand(`bx${jj}_${bi}_${i}`)), scale(v, 0.6 * ctx.rand(`by${jj}_${bi}_${i}`))))), L0 * (0.9 - 0.2 * i)));
            place(bone, P, Q, t, w * (0.7 - 0.15 * i), vis);
            P = Q;
          });
        });
      }
      // glowing contact points, flickering
      for (const [em, nm] of [[emA, 'arc_glow_a'], [emB, 'arc_glow_b']]) {
        const g = ctx.fxBone(nm, { parent: em.bone ?? null, at: em.P0, length: r * 4 });
        const gr = Math.max(r * 5, Ltot * 0.05);
        ctx.part(g, { name: g, ...glowBall(em.P0, gr, p.color, 1, 0.4, 12) });
        ctx.part(g, { name: `${g}_core`, ...glowBall(em.P0, gr * 0.5, core, 1.3, 0.7, 10) });
        beats.push(...pwig(ctx, g, { scale: [0.45, 0.45, 0.45] }, 9, D, nm));
      }
      return ctx.beats(beats);
    },
  },

  dust_motes: {
    summary: 'Dust motes hang in the air: tiny specks drift lazily and catch the light (twinkle). beam:true adds a soft shaft of light through them. Works on any rig (or none): fills a ball round the model\'s middle unless told where.',
    params: {
      at: { type: 'point', desc: 'Centre of the dusty air (default: the middle of the model).' },
      radius: { type: 'number', desc: 'How far they spread in metres (default 45% of the model height).' },
      count: { type: 'number', default: 40, min: 1, max: 160, desc: 'How many motes.' },
      size: { type: 'number', desc: 'Mote radius in metres (default 0.3% of the radius x 3, at least 2 mm).' },
      color: { type: 'color', default: '#fff1d0', desc: 'Mote colour (try #c8ffb0 for spores, #b0d8ff for frost).' },
      beam: { type: 'bool', default: false, desc: 'A soft shaft of light slanting down through the motes.' },
    },
    duration: 8,
    example: { op: 'gesture', kind: 'dust_motes', beam: true },
    build(ctx, p) {
      const C = p.at != null ? ctx.point(p.at) : middle(ctx), R = (p.radius ?? ctx.size * 0.45) * Math.max(0.2, p.amount), D = ctx.D;
      const s = p.size ?? Math.max(0.002, R * 0.009), beats = [];
      for (let i = 0; i < p.count; i++) {
        const P = inBall(ctx, C, R, `m${i}`, 0.8), m = ctx.fxBone('dust_mote', { at: P, length: s * 2 });
        ctx.part(m, { name: m, ...glowBall(P, s * (0.6 + 0.8 * u01(ctx.rand(`ms${i}`))), mix(p.color, '#ffffff', 0.3 * u01(ctx.rand(`mc${i}`))), 0.6, 0.9, 5) });
        wander(ctx, beats, m, R * 0.1, 0.13 * p.speed, D, `m${i}`);
        beats.push(loopWig(ctx, m, { scale: 0.65, phase: u01(ctx.rand(`mt${i}`)) * 360 }, (0.35 + 0.7 * u01(ctx.rand(`mf${i}`))) * p.speed, D));
      }
      if (p.beam) {
        const top = add(C, [-R * 0.9, R * 1.7, -R * 0.2]), bot = add(C, [R * 0.6, -R * 1.1, R * 0.15]);
        const b = ctx.fxBone('dust_beam', { at: C, length: R * 0.2 });
        ctx.part(b, { name: b, kind: 'cone', from: rv(top), to: rv(bot), radius: r4(R * 0.3), tipRadius: r4(R * 0.62), segments: 20, ...hot('#fff3d6', 0.35), opacity: 0.09 });
        ctx.part(b, { name: `${b}_core`, kind: 'cone', from: rv(top), to: rv(bot), radius: r4(R * 0.16), tipRadius: r4(R * 0.36), segments: 16, ...hot('#fff8e6', 0.4), opacity: 0.07 });
      }
      return ctx.beats(beats);
    },
  },

  fireflies: {
    summary: 'Fireflies wander in lazy loops and blink on and off (a soft glow that swells and fades), each on its own rhythm. Works on any rig (or none): round the model\'s middle unless told where.',
    params: {
      at: { type: 'point', desc: 'Centre of the swarm (default: the middle of the model).' },
      radius: { type: 'number', desc: 'How far they roam in metres (default 50% of the model height).' },
      count: { type: 'number', default: 12, min: 1, max: 60, desc: 'How many fireflies.' },
      color: { type: 'color', default: '#d6ff5a', desc: 'Glow colour (try #7fe8ff for will-o\'-wisps, #ff9a3a for embers).' },
    },
    duration: 6,
    example: { op: 'gesture', kind: 'fireflies' },
    build(ctx, p) {
      const C = p.at != null ? ctx.point(p.at) : middle(ctx), R = (p.radius ?? ctx.size * 0.5) * Math.max(0.2, p.amount), D = ctx.D;
      // big and bright enough to read in a lit scene: a glowing abdomen even between blinks, a wide halo when lit
      const s = Math.max(0.006, R * 0.016), beats = [], span = 3 * D;
      // they keep out of solid things (a tree's trunk and canopy, a body): each bug's home is picked clear of the rig's
      // parts and flesh, and its wander is cut to the room it has there (the wander reaches at most ~2.85 x its amp)
      const obs = obstacles(ctx, { flesh: true }), keep = s * 2.6, amp0 = R * 0.32, floor = Math.min(0, ctx.floor);
      let tight = 0;
      for (let i = 0; i < p.count; i++) {
        let best = null;
        for (let k = 0; k < 24; k++) {
          const P = inBall(ctx, C, R * 0.8, k ? `f${i}_${k}` : `f${i}`, 0.7);
          const room = Math.min(clearance(obs, P), P[1] - floor) - keep;
          if (!best || room > best.room) best = { P, room };
          if (room >= Math.min(2.85 * amp0, R * 0.3)) break; // room enough: keep the swarm spread, not packed in the emptiest spot
        }
        const P = best.P, amp = clamp(best.room / 2.85, R * 0.03, amp0);
        if (amp < amp0 - 1e-9) tight++;
        const q = particle(ctx, `firefly_${i + 1}`, P, { body: fireflyParts(P, s, p.color), glow: [glowBall(P, s * 5.5, p.color, 1, 0.3, 12), glowBall(P, s * 2.6, p.color, 1.2, 0.65, 10), glowBall(P, s * 1.3, mix(p.color, '#ffffff', 0.5), 1.5, null, 8)] }, { riser: false });
        wander(ctx, beats, q.c, amp, 0.16 * p.speed, span, `f${i}`);
        beats.push(loopWig(ctx, q.leaves.body, { rotate: [8, 25, 8], spread: 1.4, phase: u01(ctx.rand(`fr${i}`)) * 360 }, 1.3, span));
        // blinks: glow swells on, holds, fades to a soft ember (never quite out). Whole blinks per loop, each bug on its
        // own phase (written over three loops and wrapped, so a blink may cross the loop point); each lasts about a
        // second, so about half the swarm is lit at any moment
        const g = q.leaves.glow, m = Math.max(1, Math.round(D / (1.4 + 1.0 * u01(ctx.rand(`fm${i}`))))), dim = 0.42, P1 = D / m;
        const ph = u01(ctx.rand(`fph${i}`)) * P1, on = Math.min(1.1, P1 * 0.7);
        beats.push({ bone: g, scale: dim, at: 0 });
        for (let rep = 0; rep < 3; rep++) for (let j = 0; j < m; j++) {
          const tt = rep * D + ph + (j + 0.25 * u01(ctx.rand(`fb${i}_${j}`))) * P1;
          if (tt < 0.02 || tt + on > span - 0.02) continue;
          beats.push({ bone: g, scale: 1, at: [tt, tt + on * 0.14], ease: 'out', note: 'blinks on' });
          beats.push({ bone: g, wiggle: { scale: 0.1, hz: 7 }, at: [tt + on * 0.14, tt + on * 0.55] });
          beats.push({ bone: g, scale: dim, at: [tt + on * 0.55, tt + on], ease: 'in' });
        }
      }
      if (tight) ctx.note(`fireflies: ${tight} of ${p.count} wander less to stay out of the solid things near them`);
      return ctx.beats(beats, { wrap: true });
    },
  },

  flag: {
    summary: 'A flag or banner flutters in the wind: a wave travels from the pole to the free edge, growing toward the tip, with a twist and a flap. Animates an existing cloth chain (flag_*, banner_*, pennant_*, cape_*), or builds a cloth flag on a pole / mast / staff / spear bone. wind < 1 droops it into folds. A chain that HANGS down (a cape) billows out behind and ripples, more on a walk or run.',
    params: {
      chain: { type: 'string', desc: 'The cloth chain, a glob like "banner_*" (default: flag_* / banner_* / pennant_* / cape_* bones).' },
      pole: { type: 'string', desc: 'The pole to hang a new flag on (default: a bone named flagpole / pole / mast / staff / spear), used when there is no chain.' },
      length: { type: 'number', desc: 'New flag length in metres (default 45% of the pole).' },
      height: { type: 'number', desc: 'New flag height (hoist) in metres (default 60% of its length).' },
      dir: { type: 'vec3', default: [1, 0, 0], desc: 'Which way a new flag streams (downwind).' },
      color: { type: 'color', default: '#d8343a', desc: 'New flag colour.' },
      segments: { type: 'number', default: 6, min: 3, max: 12, desc: 'Bones along a new flag.' },
      wind: { type: 'number', default: 1, min: 0, max: 2.5, desc: '0 = limp, hanging down; 1 = a stiff breeze; 2 = a gale (faster, bigger ripples).' },
    },
    duration: 2,
    example: { op: 'gesture', kind: 'flag' },
    build(ctx, p) {
      let chain = p.chain ? ctx.findAll(p.chain).filter((n) => !ctx.bone(n).fx) : [];
      if (p.chain && !chain.length) throw new Error(`gesture flag: no bones match chain '${p.chain}'. Bones: ${ctx.bones().slice(0, 30).join(', ')}`);
      if (!chain.length) for (const g of ['flag_*', 'banner_*', 'pennant_*', 'cape_*', 'cloth_*']) { chain = ctx.findAll(g).filter((n) => !ctx.bone(n).fx); if (chain.length >= 2) break; }
      let dir = norm([p.dir[0], 0, p.dir[2]]);
      if (chain.length < 2) {
        const pole = p.pole ? needBone(ctx, 'pole', p.pole) : (findWord(ctx, ['flagpole', 'pole', 'mast', 'staff', 'spear', 'banner', 'lance']) || ctx.need('pole (a flagpole / mast / staff bone to hang a flag on, or name an existing cloth chain with chain)', 'flagpole', 'pole', 'mast', 'staff', 'spear'));
        const top = ctx.tail(pole), L = p.length ?? ctx.length(pole) * 0.45, H = p.height ?? L * 0.6, n = Math.round(p.segments);
        // the pole's radius near its top (its cylinder there, not a wide plinth)
        let pr = 0.01;
        for (const s0 of ctx.state.solids || []) { const sp = s0.bone === pole ? primOf(s0) : null; if (sp && (sp.kind === 'cylinder' || sp.kind === 'cone') && sp.from && sp.to) { try { const a = ctx.point(sp.from), b = ctx.point(sp.to); if (Math.max(a[1], b[1]) >= top[1] - 0.05 * ctx.length(pole)) pr = Math.max(0.004, sp.radius); } catch { /* not a point */ } } }
        const P0 = add(top, add([0, -H / 2 - pr, 0], scale(dir, pr))), P1 = add(P0, scale(dir, L));
        const base = ctx.uniq('flag');
        ctx.op('add_chain', { name: base, parent: pole, from: P0, to: P1, count: n });
        chain = ctx.findAll(`${base}_*`);
        const mid = scale(add(P0, P1), 0.5), yaw = Math.atan2(-dir[2], dir[0]) / DEG;
        const T = Math.max(0.01, L * 0.022);
        // the voxel the build will mesh this cloth with (build.js: groupDetail, detail, or the skeleton's size / 90)
        const ends = ctx.state.bones.filter((b) => !b.fx).flatMap((b) => [b.head, b.tail]);
        const voxel = ctx.state.settings.groupDetail?.[base] ?? ctx.state.settings.detail ?? Math.max(...[0, 1, 2].map((i) => Math.max(...ends.map((q) => q[i])) - Math.min(...ends.map((q) => q[i])))) / 90;
        if (T >= voxel * 0.7) ctx.op('add_shape', { kind: 'box', center: rv(mid), size: rv([L, H, T]), rotation: [0, r4(yaw), 0], bones: chain, color: p.color, material: 'cloth', rounding: Math.max(0.003, L * 0.008), group: base });
        else {
          // too thin to voxelise on a model this big (it breaks into specks): one exact panel per chain bone instead
          chain.forEach((b, i) => ctx.part(b, { name: `${base}_panel_${i + 1}`, kind: 'box', center: rv(add(P0, scale(dir, ((i + 0.5) * L) / n))), size: rv([L / n, H, T]), rotation: [0, r4(yaw), 0], color: p.color, material: 'cloth' }));
          ctx.op('allow_overlap', { a: `${base}_panel_*`, b: `${base}_panel_*`, why: 'neighbouring panels of one cloth flag fold into each other' });
          ctx.note(`flag: the cloth (${r4(T)} m thick) is too thin for this model's ${r4(voxel)} m voxel, so it is ${n} exact panels, one per bone, instead of one skinned sheet`);
        }
        // cloth joints bend a little each (the check then flexes them at cloth angles, not a limb's 60 degrees)
        for (const b of chain) ctx.op('set_joint', { bone: b, type: 'ball', limits: { x: [-40, 40], y: [-75, 75], z: [-40, 40] } }); // y: about the hoist line, cloth folds far that way
        ctx.note(`flag: built a ${L.toFixed(2)} x ${H.toFixed(2)} m cloth flag on '${pole}' (chain ${chain[0]}..${chain.at(-1)})`);
      } else {
        const d = sub(ctx.tail(chain.at(-1)), ctx.head(chain[0]));
        if (Math.hypot(d[0], d[2]) > 1e-3) dir = norm([d[0], 0, d[2]]);
      }
      const D = ctx.D, W = p.wind, A = p.amount, n = chain.length, beats = [];
      const d0 = sub(ctx.tail(chain.at(-1)), ctx.head(chain[0]));
      // a HANGING chain (a cape, a hanging banner): it billows out from the body and ripples top to bottom
      if (Math.abs(d0[1]) > Math.hypot(d0[0], d0[2])) {
        const down = norm(d0), h0 = ctx.head(chain[0]), pb = ctx.bone(chain[0]).parent;
        // the side the cloth billows to: away from what it hangs on (a cape: behind the back)
        let out = null;
        if (pb) { const a = ctx.head(pb), u = ctx.dir(pb), v = sub(h0, a), c = add(a, scale(u, clamp(dot(v, u), 0, ctx.length(pb)))), o = sub(h0, c); if (Math.hypot(o[0], o[2]) > 1e-3) out = norm([o[0], 0, o[2]]); }
        out ??= scale(facing(ctx), -1);
        const w = norm(cross(down, out)); // turning about w swings the hanging cloth out toward 'out'
        const bc = ctx.baseClip ? ctx.clip(ctx.baseClip) : null, nm = ctx.baseClip || '';
        const spd = bc?.gait ? bc.gait.stride / Math.max(0.05, bc.gait.duty * (bc.duration || D)) : /run|sprint|gallop|dash|charge/i.test(nm) ? 3 : /walk|jog|trot|march|strut|stride|step|stroll/i.test(nm) ? 1.3 : 0;
        const go = Math.min(2, spd / 1.3), hz = (0.9 + 0.6 * Math.min(W, 2) + 0.5 * go) * p.speed;
        const lift = ((3 + 6 * Math.min(W, 2)) + 13 * go) * A, wsum = (n * (n + 1)) / 2;
        chain.forEach((bn, i) => {
          const f = n > 1 ? i / (n - 1) : 1;
          // the top hangs from the shoulders; each joint down curls a little more out (the hem flies highest)
          beats.push({ bone: bn, rotate: rv(eulerOf(quatAxisAngle(w, (lift * (i ? 0 : 0.12) + (lift * 0.88 * (i + 1)) / wsum) * DEG))), at: 0, ...(i ? {} : { note: 'billows out' }) });
          beats.push(loopWig(ctx, bn, { rotate: rv(scale(w, (2 + 7 * f) * (0.3 + 0.4 * Math.min(W, 2) + 0.4 * go) * A)), phase: -i * 55 }, hz, D));
          beats.push(loopWig(ctx, bn, { rotate: rv(scale(down, (2 + 4 * f) * A)), phase: -i * 40 - 60 }, hz * 0.5, D));
          beats.push(loopWig(ctx, bn, { rotate: rv(scale(w, (1 + 2.5 * f) * Math.min(W, 2) * A)), phase: -i * 90 }, hz * 2.3, D));
        });
        ctx.note(`flag: '${chain[0]}..${chain.at(-1)}' hangs down, so it billows like a cape${go ? ` (moving with '${nm}')` : ''} instead of streaming like a flag`);
        return ctx.beats(beats);
      }
      const hz = (1.1 + 0.9 * Math.min(W, 2)) * p.speed;
      const roll = scale(dir, 1); // twist about the chain; the wave itself is a yaw about the (vertical) hoist line
      // limp: the cloth hangs in folds by the pole: it swings round toward the pole and pleats (alternate yaws, about
      // the vertical: cloth bends that way), its free edge sagging (a growing twist). It never bends within its own plane.
      if (W < 1) {
        const k = 1 - W;
        const th = Math.min(70, 100 * k); // pleats: panels alternate +th / -th from the last one
        chain.forEach((bn, i) => beats.push({ bone: bn, rotate: rv(add([0, i === 0 ? -30 * k : (i % 2 ? 1 : -1) * th, 0], scale(roll, i ? 4 * k : 0))), at: 0 }));
      }
      chain.forEach((b, i) => {
        const f = n > 1 ? i / (n - 1) : 1, amp = (6 + 16 * f) * Math.min(1.6, 0.1 + 0.9 * W ** 1.5) * A;
        beats.push(loopWig(ctx, b, { rotate: [0, amp, 0], phase: -i * 62 }, hz, D));
        beats.push(loopWig(ctx, b, { rotate: rv(scale(roll, (2 + 9 * f) * A * Math.min(1.5, W + 0.3))), phase: -i * 62 - 80 }, hz, D));
        beats.push(loopWig(ctx, b, { rotate: [0, r4((1 + 4 * f) * A * Math.min(1.5, W)), 0], phase: -i * 120 + 30 }, hz * 2.1, D));
      });
      return ctx.beats(beats);
    },
  },

  falling_leaves: {
    summary: 'Leaves let go of a canopy (a little shiver first), fall swinging side to side like a pendulum, tilting with each swing and turning, land flat, lie a moment and fade. style petals = cherry blossom, snow = drifting flakes. Finds a canopy / crown / foliage / leaves / tree bone.',
    params: {
      from: { type: 'point', desc: 'Centre of the canopy (default: the tip of a canopy / crown / foliage / leaves / tree bone).' },
      radius: { type: 'number', desc: 'Canopy spread in metres (default: from the bone\'s parts, else 25% of the model height).' },
      every: { type: 'number', default: 0.35, min: 0.05, desc: 'Seconds between leaves.' },
      style: { type: 'enum', enum: ['leaves', 'petals', 'snow'], default: 'leaves', desc: 'leaves = autumn; petals = pink blossom; snow = flakes.' },
      colors: { type: 'array', desc: 'Colours (default by style: autumn oranges, pinks, white).' },
      size: { type: 'number', desc: 'Leaf length in metres (default 12% of the radius; snow 7%).' },
      floor: { type: 'number', desc: 'Where they land (default: the lowest bone, or 0).' },
      wind: { type: 'vec3', default: [0.12, 0, 0.04], desc: 'Drift in m/s.' },
    },
    duration: 6,
    example: { op: 'gesture', kind: 'falling_leaves' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', CANOPY, 'the canopy the leaves fall from');
      const bn = ctx.refBone(src), em = emitter(ctx, src), D = ctx.D, floor = p.floor ?? ctx.floor;
      const R = p.radius ?? boneWidth(ctx, bn) ?? ctx.size * 0.25, s = (p.size ?? R * (p.style === 'snow' ? 0.07 : 0.12)) * Math.sqrt(p.amount);
      const style = p.style, cols = p.colors ?? { leaves: ['#d9642a', '#e8a33a', '#b8452a', '#c9b23a', '#9c5a2a'], petals: ['#ffc3d6', '#ffd9e6', '#ff9fc0', '#fff0f5'], snow: ['#ffffff', '#eef6ff'] }[style];
      const vt0 = { leaves: 0.55, petals: 0.42, snow: 0.32 }[style] * Math.sqrt(Math.max(0.3, R / 0.6));
      const top = em.P0[1], fall0 = Math.max(0.05, top - floor);
      // a leaf must let go, fall, rest and fade inside one lane slot (the loop, less a hidden gap): the shiver, rest and
      // fade shrink in short loops; then it falls faster (at most 2x its drifting speed); if even that cannot land in
      // time, it fades out in the air on the way down
      const H = hop(ctx), gap = 2 * H + 0.01, slot = D - gap - 0.01;
      const shiver = Math.min(0.35, slot * 0.1), fade = Math.min(0.4, slot * 0.12), rest = Math.min(style === 'snow' ? 0.5 : 0.9, slot * 0.15);
      const fallT = slot - shiver - fade - rest - 0.02, fallMax = fall0 - R * 0.45 + R * 0.05;
      const vt = Math.min(2 * vt0, Math.max(vt0, fallMax / Math.max(0.05, fallT)));
      const airFade = fallMax / vt > fallT;
      if (airFade) ctx.note(`falling_leaves: the ${D.toFixed(2)} s loop is too short for leaves to reach the ground, so they fade out on the way down (give a duration of ${Math.ceil((fallMax / vt0 + 1.7) * 10) / 10} s or more to see them land)`);
      else if (vt > vt0 * 1.05) ctx.note(`falling_leaves: they fall faster (${vt.toFixed(2)} m/s) to land within the ${D.toFixed(2)} s loop; give a longer duration for a lazier fall`);
      const { times } = evenTimes(ctx, p.every / p.speed, 0.45, 'lt');
      const sch = schedule(ctx, times.map((t) => ({ t, life: slot })), { gap });
      const beats = [], lanes = [];
      for (let l = 0; l < sch.lanes; l++) {
        const c = cols[l % cols.length];
        const q = particle(ctx, `leaf_${l + 1}`, em.P0, { '': [leafSpec(em.P0, s * (0.8 + 0.4 * u01(ctx.rand(`ls${l}`))), c, style)] }, { riser: false });
        lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
      }
      for (const e of sch.all) {
        const q = lanes[e.lane], lf = q.leaves[''], k = e.k, s0 = e.s;
        // they let go round the underside of the canopy (a ring below its middle), not inside it
        const la = u01(ctx.rand(`lpa${k}`)) * 2 * Math.PI, lr = R * (0.5 + 0.45 * Math.sqrt(u01(ctx.rand(`lpr${k}`))));
        const P = add(em.at(s0), [Math.cos(la) * lr, -R * (0.45 + 0.2 * u01(ctx.rand(`lpy${k}`))), Math.sin(la) * lr]);
        // lands, rests and fades inside its slot; else falls until the slot ends, fading in the air
        const tg = s0 + shiver, end = s0 + slot, full = Math.max(0.02, P[1] - floor - 0.003);
        const lands = tg + full / vt + rest + fade <= end;
        const Tf = lands ? full / vt : Math.max(0.05, end - tg), fallH = lands ? full : vt * Tf, land = tg + Tf;
        const drift = add(scale(p.wind, Tf), scale(norm([ctx.rand(`ldx${k}`), 0, ctx.rand(`ldz${k}`)]), R * 0.3));
        beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s0 - hop(ctx) });
        beats.push({ bone: lf, scale: 1, at: [s0, s0 + Math.min(0.2, shiver * 0.6)], ease: 'out' });
        if (style !== 'snow') beats.push({ bone: lf, wiggle: { rotate: [14, 0, 18], hz: 7, spread: 1.2, fade: Math.min(0.08, shiver / 3) }, at: [s0, tg], note: 'shivers, lets go' });
        const ti = Math.min(0.35, Tf * 0.3);
        beats.push({ bone: q.c, by: rv(add(scale(drift, ti / Tf), [0, -vt * ti * 0.5, 0])), at: [tg, tg + ti], ease: 'in' });
        beats.push({ bone: q.c, by: rv(add(scale(drift, 1 - ti / Tf), [0, -(fallH - vt * ti * 0.5), 0])), at: [tg + ti, land], ease: 'linear', note: 'falls at its drifting speed' });
        const sw = style === 'snow' ? R * 0.08 : R * 0.22, hz = (style === 'snow' ? 0.5 : 0.75) + 0.35 * u01(ctx.rand(`lf${k}`)), ph = u01(ctx.rand(`lph${k}`)) * 360;
        beats.push({ bone: lf, wiggle: { move: [sw, sw * 0.12, sw * 0.4], hz, phase: ph, spread: 0, fade: 0.4 }, at: [tg, land] });
        if (style !== 'snow') beats.push({ bone: lf, wiggle: { rotate: [18, 0, 42], hz, phase: ph + 90, spread: 0, fade: 0.3 }, at: [tg, land], note: 'tilts into each swing' });
        const yaw = 160 * ctx.rand(`ly${k}`);
        spin(beats, lf, [0, 1, 0], yaw, tg, land);
        if (lands) { beats.push({ bone: lf, scale: 0, at: [land + rest, land + rest + fade], ease: 'in', note: 'fades' }); resetP(ctx, beats, q, land + rest + fade); }
        else { beats.push({ bone: lf, scale: 0, at: [land - fade, land], ease: 'in', note: 'fades in the air' }); resetP(ctx, beats, q, land); }
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  stink: {
    summary: 'Cartoon stink: wavy green stink lines curl up and wriggle away, faint fumes drift, and a couple of flies buzz round in erratic loops. For socks, cheese, bins, goblins. Finds a sock / cheese / bin / trash bone; on a character with none, it wafts from behind the hips (a cartoon pong), outside the body.',
    params: {
      from: { type: 'point', desc: 'What stinks (default: a sock / cheese / bin / trash / garbage bone\'s tip, else the hips).' },
      radius: { type: 'number', desc: 'How wide the stink rises from in metres (default: from the bone\'s parts, else 12% of the model height).' },
      every: { type: 'number', default: 0.45, min: 0.1, desc: 'Seconds between stink lines.' },
      flies: { type: 'number', default: 2, min: 0, max: 8, desc: 'Buzzing flies.' },
      color: { type: 'color', default: '#9acd32', desc: 'Stink colour (try #c77dff for a magic pong).' },
    },
    duration: 4,
    example: { op: 'gesture', kind: 'stink' },
    build(ctx, p) {
      let src = p.from, body = null;
      if (src == null) {
        const b = findWord(ctx, STINKY);
        if (b) src = `${b}.tail`;
        else {
          // a character (goblin, dog): a cartoon pong from BEHIND the hips, outside the flesh (the hips joint is inside the belly)
          const hb = ctx.find('hips');
          if (!hb) throw new Error(`gesture stink: needs from (what stinks): no sock / cheese / bin / trash bone and no hips. Give from: "bin.tail" or a point [x,y,z].`);
          const back = scale(facing(ctx), -1), fl = fleshOf(ctx, hb), c = fl ? fl.c : scale(add(ctx.head(hb), ctx.tail(hb)), 0.5), rr = fl ? fl.r : [ctx.size * 0.07, ctx.size * 0.05, ctx.size * 0.06];
          const E = add(c, add(scale(back, reach(rr, back) + ctx.size * 0.03), [0, -rr[1] * 0.3, 0]));
          src = { at: `${hb}.mid`, offset: rv(sub(E, ctx.point(`${hb}.mid`))) };
          body = { back, side: norm(cross([0, 1, 0], back)) };
          ctx.note(`stink: no sock / cheese / bin bone, so it wafts from behind '${hb}' (give from to choose)`);
        }
      }
      const bn = ctx.refBone(src), em = emitter(ctx, src), D = ctx.D;
      const R = (p.radius ?? Math.min(body ? ctx.size * 0.09 : boneWidth(ctx, bn) ?? ctx.size * 0.12, ctx.size * 0.3)) * Math.sqrt(p.amount);
      const h = R * 1.5, beats = [], life = Math.min(2, D * 0.85);
      // where a line rises from (offset from the source) and which way it drifts: a disc round an object; a fan out
      // behind a body (never back into it)
      const spot = (k) => {
        if (!body) { const a = u01(ctx.rand(`ka${k}`)) * 2 * Math.PI, rr = R * 0.7 * Math.sqrt(u01(ctx.rand(`kr${k}`))); return { off: [Math.cos(a) * rr, 0, Math.sin(a) * rr], out: [Math.cos(a), 0, Math.sin(a)] }; }
        const a = ctx.rand(`ka${k}`) * 1.2, out = norm(add(scale(body.back, Math.cos(a)), scale(body.side, Math.sin(a))));
        return { off: scale(out, R * 0.6 * Math.sqrt(u01(ctx.rand(`kr${k}`)))), out };
      };
      const { times } = evenTimes(ctx, p.every / p.speed, 0.35, 'kt');
      const sch = schedule(ctx, times.map((t) => ({ t, life })));
      const lanes = [];
      for (let l = 0; l < sch.lanes; l++) {
        const q = particle(ctx, `stink_${l + 1}`, em.P0, { '': wavyLine(em.P0, h, R * 0.2, R * 0.06, mix(p.color, '#ffffff', 0.12 * (l % 3)), 0.88), fume: cloud(ctx, add(em.P0, [0, h * 0.4, 0]), R * 0.32, mix(p.color, '#e0ecd0', 0.5), 0.12, `kf${l}`, 3, 9) });
        lanes.push(q);
        for (const b of Object.values(q.leaves)) beats.push({ bone: b, scale: 0, at: 0 });
      }
      for (const e of sch.all) {
        const q = lanes[e.lane], k = e.k, s0 = e.s, lf = q.leaves[''], fu = q.leaves.fume, life = e.life;
        const { off, out } = spot(k), P = add(em.at(s0), off), a = Math.atan2(out[2], out[0]);
        beats.push({ bone: q.c, move: rv(sub(P, em.P0)), at: s0 - hop(ctx) });
        beats.push({ bone: lf, rotate: [0, r4(180 * ctx.rand(`ky${k}`)), r4(12 * Math.cos(a))], at: s0 - hop(ctx) });
        beats.push({ bone: q.r, by: [r4(Math.cos(a) * R * 0.3), r4(h * 1.1), r4(Math.sin(a) * R * 0.3)], at: [s0, s0 + life], ease: 'out', note: 'curls up' });
        beats.push({ bone: lf, scale: [1, 0.25, 1], at: [s0, s0 + 0.05] });
        beats.push({ bone: lf, scale: [1, 1, 1], at: [s0 + 0.05, s0 + 0.45], ease: 'snap', note: 'unfurls' });
        beats.push({ bone: lf, wiggle: { scale: [0.7, 0, 0], hz: 2.2, phase: u01(ctx.rand(`kw${k}`)) * 360, fade: 0.2 }, at: [s0 + 0.2, s0 + life], note: 'wriggles' });
        beats.push({ bone: lf, scale: [0.6, 1.25, 0.6], at: [s0 + life * 0.55, s0 + life * 0.8], ease: 'in' });
        beats.push({ bone: lf, scale: 0, at: [s0 + life * 0.8, s0 + life], ease: 'in' });
        if (k % 2 === 0) {
          beats.push({ bone: fu, scale: 0.6, at: [s0, s0 + 0.3], ease: 'out' });
          beats.push({ bone: fu, scale: 1.8, at: [s0 + 0.3, s0 + life * 0.75], ease: 'out' });
          beats.push({ bone: fu, scale: 0, at: [s0 + life * 0.7, s0 + life], ease: 'in' });
        }
        resetP(ctx, beats, q, s0 + life + 0.002);
      }
      // flies buzz round in erratic loops above the stink
      for (let i = 0; i < Math.round(p.flies); i++) {
        // behind a body the flies keep their whole wander (about 1.85 x its amplitude) clear of it
        const fs = Math.max(0.006, R * 0.075), wa = body ? R * 0.4 : R * 0.75;
        const C = add(em.P0, add(body ? scale(body.back, wa * 1.85 + R * 0.15) : [0, 0, 0], [R * 0.3 * ctx.rand(`fx${i}`), h * (0.5 + 0.3 * i), R * 0.3 * ctx.rand(`fz${i}`)]));
        const q = particle(ctx, `stink_fly_${i + 1}`, C, { '': flyParts(C, fs) }, { parent: bn, riser: false });
        wander(ctx, beats, q.c, wa, 0.55 * p.speed, 3 * D, `fl${i}`);
        beats.push(loopWig(ctx, q.leaves[''], { rotate: [20, 70, 20], spread: 1.3, phase: 90 * i }, 2.3, 3 * D));
        beats.push(loopWig(ctx, q.leaves[''], { move: [fs * 0.8, fs * 0.8, fs * 0.8], spread: 2, phase: 40 * i }, 14, 3 * D));
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

  thruster: {
    summary: 'A rocket / jet engine flame in any direction: a roaring plume out of a nozzle with a white-hot core, a glowing nozzle ring, shock diamonds (jet) and a smoke trail (rocket); it flickers fast, rumbles the nozzle and can surge or ignite. Rides its bone (jetpacks, rockets, spaceships, a dragon on afterburner). Finds a bone named thruster / engine / nozzle / jet / rocket / booster / afterburner / jetpack.',
    params: {
      from: { type: 'point', desc: 'The nozzle (default: the tip of a bone named thruster / engine / nozzle / jet / rocket / booster / afterburner / jetpack / exhaust).' },
      dir: { type: 'vec3', desc: 'Which way the flame points, as a model-space direction at the bind pose (default: along the bone, out of its tip). The plume rides the nozzle bone, so in a clip it turns as that bone turns: aim it for the bind pose, not for a pose a clip reaches.' },
      size: { type: 'number', desc: 'Nozzle radius in metres (default: from the bone\'s parts, else 3% of the model height).' },
      length: { type: 'number', desc: 'Plume length in metres (default 7 x size; jet 9.5 x).' },
      style: { type: 'enum', enum: ['rocket', 'jet', 'ion'], default: 'rocket', desc: 'rocket = an orange roar with a smoke trail; jet = a blue-white afterburner with shock diamonds; ion = a steady pale-blue sci-fi glow.' },
      throttle: { type: 'enum', enum: ['steady', 'surge', 'ignite'], default: 'steady', desc: 'steady = a constant roar; surge = swells to full burn and eases off every couple of seconds; ignite = one shot: two sputters, then it lights with a bang, overshoots and settles to a steady burn.' },
      color: { type: 'color', desc: 'Plume colour (default by style).' },
      core: { type: 'color', desc: 'Core colour (default by style).' },
    },
    duration: (p) => (p.throttle === 'ignite' ? 2.4 : 2),
    example: { op: 'gesture', kind: 'thruster', from: 'engine.tail', style: 'jet' },
    build(ctx, p) {
      const src = source(ctx, p, 'from', THRUST, 'the nozzle the flame comes out of');
      const bn = ctx.refBone(src), w = boneWidth(ctx, bn), B = ctx.point(src), D = ctx.D, SA = Math.sqrt(p.amount);
      if (p.dir && !(len(p.dir) > 1e-6)) throw new Error('gesture thruster.dir: give a direction, not [0,0,0]');
      const d = p.dir ? norm(p.dir) : bn ? ctx.dir(bn) : [0, -1, 0];
      const r = (p.size ?? (w ? Math.min(w, ctx.size * 0.08) : ctx.size * 0.03)) * SA, L = (p.length ?? r * (p.style === 'jet' ? 9.5 : 7)) * SA;
      const sty = { rocket: { color: '#ff6a12', core: '#fff1a8' }, jet: { color: '#4f86ff', core: '#eef6ff' }, ion: { color: '#6fd2ff', core: '#effcff' } }[p.style];
      const color = p.color ?? sty.color, core = p.core ?? sty.core, ign = p.throttle === 'ignite', ion = p.style === 'ion';
      const loop = ign ? p.loop ?? false : ctx.loop, smoke = p.style === 'rocket' && !ign && loop, span = smoke ? 3 * D : D, A = p.amount;
      const em = emitter(ctx, src), beats = [], [u, v] = perp(d);
      // all of it rides the nozzle bone (a flame out of an engine points where the engine points)
      const root = ctx.fxBone('thruster', { parent: bn, at: B, dir: d, length: L * 0.1 });
      const leaf = (nm, P, specs) => { const b = ctx.fxBone(nm, { parent: root, at: P, dir: d, length: L * 0.15 }); for (const sp of specs) ctx.part(b, { name: b, ...sp }); return b; };
      const outer = leaf('thruster_plume', B, [revAlong(B, d, L, [[r * 0.92, 0], [r * 1.22, L * 0.07], [r * 1.32, L * 0.2], [r * 1.12, L * 0.42], [r * 0.66, L * 0.68], [r * 0.24, L * 0.9], [0, L]], { ...(p.style === 'rocket' ? { ...hot(mix(color, '#ffd080', 0.2), 1.7), color: shade(color, -0.35) } : hot(color, 1.2)), opacity: ion ? 0.3 : p.style === 'jet' ? 0.38 : 0.55, segments: 18 })]);
      const mid = leaf('thruster_flame', B, [revAlong(B, d, L * 0.72, [[r * 0.8, 0], [r * 0.98, L * 0.06], [r * 0.86, L * 0.3], [r * 0.45, L * 0.55], [0, L * 0.72]], { ...hot(mix(color, core, p.style === 'rocket' ? 0.45 : 0.3), 1.4), opacity: p.style === 'jet' ? 0.5 : 0.72 })]);
      const cor = leaf('thruster_core', B, [revAlong(B, d, L * 0.38, [[r * 0.62, 0], [r * 0.7, L * 0.05], [r * 0.45, L * 0.22], [0, L * 0.38]], hot(core, 2))]);
      const ring = leaf('thruster_glow', B, [ringAlong(B, d, r * 0.98, r * 0.13, hot(mix(color, '#ff3a00', 0.25), 1.3)), glowBall(B, r * 1.3, color, 0.9, 0.28, 12)]);
      const dia = [];
      if (p.style === 'jet') for (let k = 0; k < 4; k++) { const P = add(B, scale(d, L * (0.2 + 0.15 * k))); dia.push(leaf(`thruster_diamond${k + 1}`, P, [glowBall(P, r * (0.42 - 0.07 * k), mix(core, '#ffffff', 0.3), 2, 0.85, 10)])); }
      const flames = [outer, mid, cor], kf = ion ? 0.35 : 1;
      // a periodic flicker (looping) or plain wiggles from the moment it lights (ignite)
      const flick = (bone, amp, hz, key, t0 = 0) => {
        if (!ign) { beats.push(...pwig(ctx, bone, amp, hz, span, key)); return; }
        [1, 1.73, 2.91].forEach((rr, i) => beats.push({ bone, wiggle: { ...Object.fromEntries(Object.entries(amp).map(([f, x]) => [f, Array.isArray(x) ? x.map((y) => y * [0.6, 0.3, 0.18][i]) : x * [0.6, 0.3, 0.18][i]])), hz: hz * rr, phase: u01(ctx.rand(`${key}${i}`)) * 360, spread: 1.3 + i, fade: 0.12 }, at: [t0, D] }));
      };
      // the roar: length flickers fast, the width a little, the plume wobbles; the cores flicker faster
      const k = D / 2.4, lit = ign ? 0.95 * k : 0;
      flick(outer, { scale: [0.05 * A * kf, 0.14 * A * kf, 0.05 * A * kf] }, 8, 'tpo', lit);
      flick(outer, { rotate: rv(scale(add(u, v), 2.5 * A * kf)) }, 3, 'tpw', lit);
      flick(mid, { scale: [0.07 * A * kf, 0.2 * A * kf, 0.07 * A * kf] }, 10, 'tpm', lit);
      flick(cor, { scale: [0.05 * A * kf, 0.12 * A * kf, 0.05 * A * kf] }, 12, 'tpc', lit);
      flick(ring, { scale: [0.08 * A, 0.08 * A, 0.08 * A] }, 6, 'tpr', lit);
      dia.forEach((b, i) => { beats.push({ bone: b, scale: ign ? 0 : [1, 1.8, 1], at: 0 }); flick(b, { scale: [0.2 * A, 0.3 * A, 0.2 * A] }, 9, `tpd${i}`, lit); });
      if (ion) flames.forEach((b, i) => beats.push(loopWig(ctx, b, { scale: [0.06 * A, 0.1 * A, 0.06 * A], phase: i * 50 }, 0.8, span)));
      const kick = bn && ctx.bone(bn).parent && !ctx.bone(bn).fx;
      if (ign) {
        // sputter, sputter, BANG (overshoot), settle
        for (const b of [...flames, ring, ...dia]) beats.push({ bone: b, scale: 0, at: 0 });
        for (const [t0, sz] of [[0.18, [0.55, 0.3, 0.55]], [0.5, [0.7, 0.45, 0.7]]]) for (const b of [outer, mid]) {
          beats.push({ bone: b, scale: sz, at: [t0 * k, (t0 + 0.04) * k], ease: 'out', note: 'sputters' });
          beats.push({ bone: b, scale: 0, at: [(t0 + 0.06) * k, (t0 + 0.15) * k], ease: 'in' });
        }
        beats.push({ bone: ring, scale: 0.5, at: [0.18 * k, 0.3 * k], ease: 'out' }, { bone: ring, scale: 1, at: [0.85 * k, 1.2 * k], ease: 'out', note: 'warms' });
        for (const b of flames) {
          beats.push({ bone: b, scale: [1.35, 1.7, 1.35], at: [0.85 * k, 0.95 * k], ease: 'out', note: 'lights with a bang' });
          beats.push({ bone: b, scale: [1, 1, 1], at: [0.95 * k, 1.5 * k], ease: 'snap', note: 'settles' });
        }
        dia.forEach((b, i) => beats.push({ bone: b, scale: [1, 1.8, 1], at: [(1 + 0.05 * i) * k, (1.2 + 0.05 * i) * k], ease: 'out' }));
        if (kick) beats.push({ bone: bn, wiggle: { rotate: rv(scale(add(u, v), 3 * A)), hz: 14, decay: 7 }, at: [0.85 * k, 1.5 * k], note: 'kicks' }, { bone: bn, wiggle: { rotate: rv(scale(add(u, v), 0.5 * A)), hz: 17, fade: 0.1 }, at: [1.2 * k, D] });
        ctx.note('thruster: ignite is a one-shot (loop:false); follow it with a steady thruster clip for the burn');
        return ctx.beats(beats, { loop });
      }
      if (p.throttle === 'surge') {
        const { n, period } = ctx.cycles(2.2 / p.speed), reps = smoke ? 3 * n : n;
        for (let i = 0; i < reps; i++) {
          const c = i * period;
          for (const b of flames) {
            beats.push({ bone: b, scale: [1.12, 1.4, 1.12], at: [c + 0.12 * period, c + 0.3 * period], ease: 'snap', note: 'surges' });
            beats.push({ bone: b, scale: [1, 1, 1], at: [c + 0.55 * period, c + 0.92 * period], ease: 'smooth' });
          }
        }
      }
      if (kick) beats.push(loopWig(ctx, bn, { rotate: rv(scale(add(u, v), 0.5 * A)) }, 17, span));
      // a smoke trail streams off the end of the plume (rocket)
      if (smoke) {
        const tipRef = typeof src === 'string' ? { at: src, offset: rv(scale(d, L * 0.8)) } : Array.isArray(src) ? rv(add(src, scale(d, L * 0.8))) : { ...src, offset: rv(add(src.offset || [0, 0, 0], scale(d, L * 0.8))) };
        const pattern = evenTimes(ctx, 0.07 / p.speed, 0.3, 'tst').times.map((t) => ({ t }));
        jetPuffs(ctx, beats, tipRef, { tag: 'thruster_smoke', r: r * 1.1, reach: L * 1.2, rise: L * 0.45, life: Math.min(1.3, D * 0.85), wind: [0.1, 0, 0], color: '#c4c4ca', opacity: 0.24, pattern, dir: (s) => norm(quatRotate(em.q(s), d)), spread: 9, jetPart: 0.4, grow: 2.6 });
      }
      return ctx.beats(beats, smoke ? { wrap: true } : {});
    },
  },

  poof: {
    summary: 'A cartoon POOF: round cloud puffs burst out with a pop (overshoot and settle), swell and roll, hiding what is inside, then break up and drift away, with speed-line streaks, a ring on the floor and twinkling stars. For teleports, vanishing goblins, magic tricks, a pratfall landing. Centred on the model\'s middle unless told where. One-shot (loop:true poofs once per loop).',
    params: {
      at: { type: 'point', desc: 'Centre of the poof (default: the middle of the model). On a moving bone it poofs where the point is at the pop.' },
      size: { type: 'number', desc: 'Cloud radius in metres (default 45% of the model height, at least 12 cm).' },
      count: { type: 'number', default: 11, min: 4, max: 30, desc: 'Cloud puffs.' },
      color: { type: 'color', default: '#f6f3ec', desc: 'Cloud colour (try #b98cff for magic, #8a8a90 for a sooty bang, #c8f59a for a stink bomb).' },
      stars: { type: 'bool', default: true, desc: 'Little stars twinkle as it clears.' },
    },
    duration: 1.6,
    loop: false,
    example: { op: 'gesture', kind: 'poof' },
    build(ctx, p) {
      const D = ctx.D, k = D / 1.6, H = hop(ctx), floor = ctx.floor, beats = [];
      const tp = 0.07 * k, C = p.at != null ? emitter(ctx, p.at).at(tp) : add(middle(ctx), [0, ctx.size * 0.06, 0]);
      const R = (p.size ?? Math.max(0.12, ctx.size * 0.45)) * Math.sqrt(p.amount), dark = shade(p.color, -0.13);
      // a bright pinch at the centre first (the anticipation), then the burst
      const fl = ctx.fxBone('poof_flash', { at: C, length: R * 0.1 });
      ctx.part(fl, { name: fl, ...glowBall(C, R * 0.32, '#ffffff', 1.3, 0.85, 12) });
      beats.push({ bone: fl, scale: 0, at: 0 }, { bone: fl, scale: 1.3, at: [0, tp], ease: 'in', note: 'pinch' }, { bone: fl, scale: 0, at: [tp, tp + 0.12 * k], ease: 'in' });
      // the puffs: on a flattened Fibonacci ball round the centre, each shoots out from the middle and pops
      const n = Math.round(p.count);
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, rr = Math.sqrt(1 - y * y), th = i * 2.39996 + ctx.rand(`pa${i}`) * 0.3;
        const dir = norm([Math.cos(th) * rr, y * 0.8, Math.sin(th) * rr]), ri = R * (0.36 + 0.14 * u01(ctx.rand(`pr${i}`)));
        let P = add(C, scale(dir, R * 0.58));
        if (P[1] - ri * 1.05 < floor) P = [P[0], floor + ri * 1.05, P[2]]; // the bottom puffs sit on the floor, not in it
        const b = ctx.fxBone('poof_puff', { at: P, length: ri * 0.3 });
        for (const sp of cloud(ctx, P, ri, i % 3 ? p.color : dark, ctx.soft ? 0.8 : 0.97, `pc${i}`, 4, 12)) ctx.part(b, { name: b, ...sp });
        const t0 = tp + 0.035 * k * u01(ctx.rand(`pt${i}`)), inn = rv(scale(sub(C, P), 0.85));
        const v0 = (0.7 + 0.38 * u01(ctx.rand(`pv${i}`))) * k, v1 = Math.min(D - 0.08, v0 + (0.3 + 0.12 * u01(ctx.rand(`pw${i}`))) * k);
        beats.push({ bone: b, scale: 0, at: 0 }, { bone: b, move: inn, at: 0 });
        beats.push({ bone: b, move: [0, 0, 0], at: [t0, t0 + 0.16 * k], ease: 'snap', note: 'bursts out' });
        beats.push({ bone: b, scale: 1.12, at: [t0, t0 + 0.14 * k], ease: 'snap', note: 'pops' });
        beats.push({ bone: b, scale: r4(1.3 + 0.2 * u01(ctx.rand(`ps${i}`))), at: [t0 + 0.16 * k, v0], ease: 'out', note: 'swells' });
        beats.push({ bone: b, by: rv(add(scale(dir, R * 0.32), [0, R * 0.2, 0])), at: [t0 + 0.16 * k, v1], ease: 'out', note: 'drifts apart' });
        beats.push({ bone: b, rotate: [r4(40 * ctx.rand(`prx${i}`)), r4(90 * ctx.rand(`pry${i}`)), r4(40 * ctx.rand(`prz${i}`))], at: [t0, v1], ease: 'out', note: 'rolls' });
        beats.push({ bone: b, scale: 0, at: [v0, v1], ease: 'in', note: 'breaks up' });
        beats.push({ bone: b, move: inn, rotate: [0, 0, 0], at: r4(v1 + H) }); // back, unseen (a loop closes)
      }
      // speed lines: thin streaks shoot out round the cloud and vanish
      for (let j = 0; j < 7; j++) {
        const a = (j / 7) * 2 * Math.PI + ctx.rand(`la${j}`) * 0.3, e = ctx.rand(`le${j}`) * 0.45;
        const dir = norm([Math.cos(a) * Math.cos(e), Math.sin(e) + 0.15, Math.sin(a) * Math.cos(e)]), P = add(C, scale(dir, R * 0.95));
        const b = ctx.fxBone('poof_streak', { at: P, dir, length: R * 0.1 });
        ctx.part(b, { name: b, kind: 'cylinder', from: rv(P), to: rv(add(P, scale(dir, R * 0.42))), radius: r4(R * 0.022), tipRadius: r4(R * 0.008), segments: 6, color: '#ffffff', material: 'matte', opacity: 0.9 });
        const t0 = tp + 0.02 * k, t1 = t0 + (0.26 + 0.06 * u01(ctx.rand(`lt${j}`))) * k;
        beats.push({ bone: b, scale: 0, at: 0 }, { bone: b, scale: [1, 1.7, 1], at: [t0, t0 + 0.05 * k], ease: 'out' }, { bone: b, by: rv(scale(dir, R * 0.9)), at: [t0, t1], ease: 'out' }, { bone: b, scale: 0, at: [t0 + 0.12 * k, t1], ease: 'in' }, { bone: b, move: [0, 0, 0], at: r4(t1 + H) });
      }
      // a ring rolls out over the floor when it poofs near it
      if (C[1] - R < floor + R * 0.5) {
        const Pf = [C[0], floor + R * 0.07 + 0.002, C[2]], b = ctx.fxBone('poof_ring', { at: Pf, length: R * 0.1 });
        ctx.part(b, { name: b, ...torusSpec(Pf, R * 0.55, R * 0.07, p.color, { material: 'matte', opacity: 0.8 }) });
        beats.push({ bone: b, scale: 0, at: 0 }, { bone: b, scale: [1, 0.6, 1], at: [tp, tp + 0.08 * k], ease: 'out' }, { bone: b, scale: [2.3, 0.3, 2.3], at: [tp + 0.08 * k, tp + 0.55 * k], ease: 'out', note: 'rolls out' }, { bone: b, scale: 0, at: [tp + 0.38 * k, tp + 0.58 * k], ease: 'in' });
      }
      // stars twinkle as it clears
      if (p.stars) for (let j = 0; j < 4; j++) {
        const a = (j / 4) * 2 * Math.PI + 0.6 + ctx.rand(`sa${j}`) * 0.4, P = add(C, [Math.cos(a) * R * 0.85, R * (0.25 + 0.35 * u01(ctx.rand(`sy${j}`))), Math.sin(a) * R * 0.85]);
        const b = ctx.fxBone('poof_star', { at: P, length: R * 0.05 });
        for (const sp of starParts(P, R * 0.13, j % 2 ? '#fff3b0' : '#bfefff')) ctx.part(b, { name: b, ...sp });
        const t0 = (0.5 + 0.12 * j) * k, t1 = Math.min(D - 0.08, t0 + 0.32 * k);
        beats.push({ bone: b, scale: 0, at: 0 }, { bone: b, scale: 1.2, at: [t0, t0 + 0.1 * k], ease: 'snap', note: 'twinkle' }, { bone: b, rotate: [0, 0, 45], at: [t0, t1], ease: 'out' }, { bone: b, by: [0, r4(R * 0.2), 0], at: [t0, t1], ease: 'out' }, { bone: b, scale: 0, at: [t0 + 0.14 * k, t1], ease: 'in' }, { bone: b, move: [0, 0, 0], rotate: [0, 0, 0], at: r4(t1 + H) });
      }
      return ctx.beats(beats);
    },
  },

  breath_fog: {
    summary: 'Cold breath: on each exhale a little cloud of vapour puffs out of the mouth or nose, billows, drifts up and fades, on a slow breathing rhythm (with into, whole breaths fitted to the clip, at least one per loop). Follows and turns with the head. Finds a mouth / nose / snout / muzzle / beak / jaw bone, else the front of the head.',
    params: {
      from: { type: 'point', desc: 'The mouth or nose (default: a mouth / nose / snout / muzzle / beak / jaw bone\'s tip, else the front of the head).' },
      dir: { type: 'vec3', desc: 'Which way the breath leaves (default: forward and a little down; it turns with the head).' },
      period: { type: 'number', default: 3, min: 0.5, desc: 'Seconds per breath.' },
      size: { type: 'number', desc: 'Puff radius at the mouth in metres (default 2.2% of the model height).' },
      color: { type: 'color', default: '#eef3fa', desc: 'Vapour colour (try #c8f59a for dragon-ish fumes).' },
    },
    duration: 6,
    example: { op: 'gesture', kind: 'breath_fog', into: 'idle' },
    build(ctx, p) {
      let src = p.from;
      if (src == null) {
        const b = findWord(ctx, MOUTHY);
        if (b) src = `${b}.tail`;
        else {
          const hd = ctx.find('head');
          if (!hd) throw new Error('gesture breath_fog: needs from (the mouth): no mouth / nose / snout / jaw bone and no head. Give from: "mouth.tail" or a point [x,y,z].');
          const fwd = facing(ctx), fl = fleshOf(ctx, hd), c = fl ? fl.c : scale(add(ctx.head(hd), ctx.tail(hd)), 0.5), rr = fl ? fl.r : [ctx.length(hd) * 0.4, ctx.length(hd) * 0.5, ctx.length(hd) * 0.45];
          const E = add(c, add(scale(fwd, reach(rr, fwd) + 0.004), [0, -rr[1] * 0.38, 0]));
          src = { at: `${hd}.mid`, offset: rv(sub(E, ctx.point(`${hd}.mid`))) };
          ctx.note(`breath_fog: no mouth bone, so it breathes from the front of '${hd}' (give from to choose)`);
        }
      }
      const em = emitter(ctx, src), D = ctx.D, beats = [];
      if (p.dir && !(len(p.dir) > 1e-6)) throw new Error('gesture breath_fog.dir: give a direction, not [0,0,0]');
      const d0 = p.dir ? norm(p.dir) : norm(add(facing(ctx), [0, -0.35, 0]));
      const r = (p.size ?? ctx.size * 0.022) * Math.sqrt(p.amount);
      const { n, period } = ctx.cycles(p.period / p.speed), pattern = [];
      // in (nothing to see), then out: a short stream of puffs, strongest in the middle of the exhale
      for (let i = 0; i < n; i++) { const t0 = i * period + period * 0.45; [0.6, 1, 1, 0.85, 0.6].forEach((big, j) => pattern.push({ t: t0 + j * Math.min(0.07, period * 0.03), big })); }
      jetPuffs(ctx, beats, src, { tag: 'breath', r, reach: r * 7, rise: r * 4, life: Math.min(1.7, period * 0.85, D * 0.85), wind: [0.03, 0, 0], color: p.color, opacity: 0.3, pattern, dir: (s) => norm(quatRotate(em.q(s), d0)), spread: 12, jetPart: 0.3, grow: 3.6 });
      return ctx.beats(beats, { wrap: true });
    },
  },

  symbols: {
    summary: 'Cartoon symbols from a head: zzz (snoring Zs float up and away, growing), hearts (pop up and float, pulsing), notes (music notes bounce up a wavy path), anger (a throbbing anger mark pops at the temple), question (a ? springs up and wobbles), stars (dizzy stars circle the head). Follows the head; symbols face the way the rig faces.',
    params: {
      style: { type: 'enum', enum: ['zzz', 'hearts', 'notes', 'anger', 'question', 'stars'], default: 'zzz', desc: 'zzz = asleep; hearts = in love; notes = humming / singing; anger = cross; question = puzzled; stars = dizzy, seeing stars.' },
      at: { type: 'point', desc: 'Where they come from (default: by the head: above it, at the temple for anger).' },
      size: { type: 'number', desc: 'Symbol height in metres (default 8% of the model height, at least 3 cm).' },
      color: { type: 'color', desc: 'Colour (default by style: pale blue Zs, red hearts, gold notes, red anger, yellow ?, yellow stars).' },
      every: { type: 'number', min: 0.15, desc: 'Seconds between symbols (default by style: zzz 0.9, hearts 0.6, notes 0.5, anger 1.1, question 1.8).' },
      count: { type: 'number', default: 4, min: 1, max: 10, desc: 'stars: how many circle the head.' },
    },
    duration: 3.6,
    example: { op: 'gesture', kind: 'symbols', style: 'zzz', into: 'idle' },
    build(ctx, p) {
      const S = { zzz: { color: '#bcd8ff', every: 0.9, life: 2.6 }, hearts: { color: '#ff4f7a', every: 0.6, life: 1.9 }, notes: { color: '#ffcf3a', every: 0.5, life: 1.8 }, anger: { color: '#e8303a', every: 1.1, life: 0.95 }, question: { color: '#ffd23f', every: 1.8, life: 1.5 }, stars: { color: '#ffe27a' } }[p.style];
      const fwd = facing(ctx), side = norm(cross([0, 1, 0], fwd)), yaw = Math.atan2(fwd[0], fwd[2]) / DEG, up = [0, 1, 0];
      const s = (p.size ?? Math.max(0.03, ctx.size * 0.08)) * Math.sqrt(p.amount), color = p.color ?? S.color, D = ctx.D, H = hop(ctx);
      const hd = ctx.find('head'), fl = hd ? fleshOf(ctx, hd) : null, hr = fl ? fl.r : [s * 0.6, s * 0.6, s * 0.6];
      let src = p.at;
      if (src == null) {
        if (!hd) throw new Error(`gesture symbols: needs at (where the ${p.style} come from): this rig has no head bone. Give at: "hat.tail" or a point [x,y,z].`);
        const top = ctx.tail(hd), c = fl ? fl.c : top, ry = reach(hr, up);
        const tm = norm(add(add(scale(side, 0.75), [0, 0.6, 0]), scale(fwd, 0.3))); // the temple, and out of it: sits ON the head, not in it
        const E = p.style === 'anger' ? add(c, scale(tm, reach(hr, tm) + s * 0.42))
          : p.style === 'stars' ? add(c, [0, ry + s * 0.35, 0])
            : p.style === 'question' ? add(c, [0, ry + s * 0.6, 0])
              : add(c, add(scale(side, reach(hr, side) * 0.5), [0, ry * 0.8 + s * 0.3, 0]));
        src = { at: `${hd}.tail`, offset: rv(sub(E, top)) };
      }
      const bn = ctx.refBone(src), em = emitter(ctx, src), P0 = em.P0, beats = [];
      const mat = { material: 'paint', emissive: 'self', glow: 0.3 };
      if (p.style === 'stars') {
        // dizzy: stars ride a tilted ring round the head, whole turns per loop, bobbing and twinkling
        const Rr = Math.max(reach(hr, side) * 1.35, s * 1.2), hub = ctx.fxBone('dizzy', { parent: bn, at: P0, length: s * 0.3 });
        const axis = norm([0.2 * ctx.rand('dax'), 1, 0.2 * ctx.rand('daz')]), [a1, a2] = perp(axis), turns = Math.max(1, Math.round(D * 0.6 * p.speed));
        spin(beats, hub, axis, 360 * turns, 0, D);
        const nS = Math.round(p.count);
        for (let i = 0; i < nS; i++) {
          const a = (i / nS) * 2 * Math.PI, P = add(P0, add(scale(a1, Math.cos(a) * Rr), scale(a2, Math.sin(a) * Rr)));
          const b = ctx.fxBone('dizzy_star', { parent: hub, at: P, length: s * 0.2 });
          for (const sp of glyphParts('stars', P, s * 0.8, i % 2 ? color : shade(color, 0.35), yaw, mat)) ctx.part(b, { name: b, ...sp });
          beats.push(loopWig(ctx, b, { scale: 0.22 * p.amount, phase: i * 77 }, 1.7, D));
          beats.push(loopWig(ctx, b, { move: [0, r4(s * 0.15), 0], phase: i * 113 }, 1.1, D));
        }
        return ctx.beats(beats);
      }
      const { times } = evenTimes(ctx, (p.every ?? S.every) / p.speed, 0.15, 'sy');
      const sch = schedule(ctx, times.map((t) => ({ t, life: Math.min(S.life / Math.sqrt(p.speed), D * 0.9) })));
      const lanes = [];
      for (let l = 0; l < sch.lanes; l++) {
        const q = particle(ctx, `symbol_${l + 1}`, P0, { '': glyphParts(p.style, P0, s, l % 2 && p.style !== 'anger' ? shade(color, 0.18) : color, yaw, mat) });
        lanes.push(q); beats.push({ bone: q.leaves[''], scale: 0, at: 0 });
      }
      const tilt = (deg) => rv(eulerOf(quatAxisAngle(fwd, deg * DEG))), wob = (deg) => rv(scale(fwd, deg));
      for (const e of sch.all) {
        const q = lanes[e.lane], lf = q.leaves[''], k = e.k, s0 = e.s, T = e.life, ph = u01(ctx.rand(`syp${k}`)) * 360;
        const P = add(em.at(s0), scale(side, s * 0.15 * ctx.rand(`syx${k}`)));
        beats.push({ bone: q.c, move: rv(sub(P, P0)), at: s0 - H });
        if (p.style === 'zzz') {
          beats.push({ bone: lf, rotate: tilt(-18), at: s0 - H });
          beats.push({ bone: lf, scale: 0.35, at: [s0, s0 + 0.18], ease: 'snap', note: 'z' });
          beats.push({ bone: lf, scale: 1.05, at: [s0 + 0.18, s0 + T * 0.8], ease: 'out', note: 'grows as it drifts up' });
          beats.push({ bone: q.r, by: rv(add(scale(side, s * 1.6), [0, s * 2.8, 0])), at: [s0, s0 + T], ease: 'out' });
          beats.push({ bone: lf, rotate: tilt(12), at: [s0, s0 + T], ease: 'smooth' });
          beats.push({ bone: lf, wiggle: { move: rv(scale(side, s * 0.25)), hz: 0.9, phase: ph, fade: 0.3 }, at: [s0, s0 + T] });
        } else if (p.style === 'hearts' || p.style === 'notes') {
          const notes = p.style === 'notes', sw = notes ? 1.6 : 1.1;
          beats.push({ bone: lf, scale: [1.2, 0.7, 1], at: [s0, s0 + 0.1], ease: 'out', note: 'pops' });
          beats.push({ bone: lf, scale: 1, at: [s0 + 0.1, s0 + 0.3], ease: 'snap' });
          beats.push({ bone: q.r, by: rv(add(scale(side, s * (notes ? (k % 2 ? 0.9 : -0.9) : 0.4 * ctx.rand(`syh${k}`))), [0, s * (notes ? 2.2 : 2.4), 0])), at: [s0, s0 + T], ease: 'out' });
          beats.push({ bone: lf, wiggle: { move: rv(scale(side, s * (notes ? 0.35 : 0.3))), hz: sw, phase: ph, fade: 0.25 }, at: [s0, s0 + T] });
          beats.push({ bone: lf, wiggle: { rotate: wob(notes ? 22 : 12), hz: sw, phase: ph + 90, fade: 0.25 }, at: [s0, s0 + T], note: 'tilts into the swing' });
          if (!notes) beats.push({ bone: lf, wiggle: { scale: 0.16, hz: 2.4, fade: 0.1 }, at: [s0 + 0.3, s0 + T * 0.75], note: 'pulses' });
        } else if (p.style === 'question') {
          beats.push({ bone: lf, scale: [1.2, 0.6, 1], at: [s0, s0 + 0.12], ease: 'out', note: 'squashed' });
          beats.push({ bone: lf, scale: 1, at: [s0 + 0.12, s0 + 0.34], ease: 'snap', note: 'springs up' });
          beats.push({ bone: q.r, by: [0, r4(s * 0.55), 0], at: [s0 + 0.05, s0 + 0.35], ease: 'snap' });
          beats.push({ bone: lf, wiggle: { rotate: wob(24), hz: 3.2, decay: 3.5, fade: 0.05 }, at: [s0 + 0.12, s0 + T * 0.65], note: 'wobbles' });
          beats.push({ bone: lf, rotate: tilt(14), at: [s0 + T * 0.5, s0 + T * 0.75] });
        } else { // anger: pops at the temple and throbs
          beats.push({ bone: lf, rotate: tilt(20 * ctx.rand(`syr${k}`)), at: s0 - H });
          beats.push({ bone: lf, scale: 1.3, at: [s0, s0 + 0.1], ease: 'out', note: 'pops' });
          beats.push({ bone: lf, scale: 1, at: [s0 + 0.1, s0 + 0.25], ease: 'snap' });
          beats.push({ bone: lf, wiggle: { scale: 0.22, hz: 5.5, decay: 2.2, fade: 0.04 }, at: [s0 + 0.25, s0 + T * 0.8], note: 'throbs' });
        }
        beats.push({ bone: lf, scale: 0, at: [s0 + T * 0.8, s0 + T], ease: 'in' });
        resetP(ctx, beats, q, s0 + T);
      }
      return ctx.beats(beats, { wrap: true });
    },
  },

};

// The doc's OTHER clips would show every effect part frozen at its emitter (a ball of sparks, a stack of puffs): give
// each part-carrying effect leaf a scale-0 track in every other keyed clip. This is for ops saved without `rest`:
// rest: 'hidden' | 'transient' (written on new ops; core/anim.js resting) also covers the bind pose, procedural clips
// and clips made later, and 'shown' means leave them alone.
function hideElsewhere(ctx) {
  if (ctx.rest) return; // the gesture's own rest setting covers the bind pose and every other clip, later ones too
  const st = ctx.state, leaves = ctx.made.bones.filter((n) => !ctx.children(n).length && (st.solids || []).some((s) => s.bone === n));
  if (!leaves.length) return;
  const hid = [], proc = [];
  for (const c of st.clips) {
    if (c.name === ctx.clipName) continue;
    if (c.procedural) { proc.push(c.name); continue; }
    let D = c.duration;
    if (!(D > 0)) { D = 0; for (const fam of ['keys', 'quats', 'moves', 'positions', 'scales']) for (const l of Object.values(c[fam] || {})) if (Array.isArray(l) && l.length) D = Math.max(D, l.at(-1)[0]); D ||= 1; }
    c.scales ||= {};
    for (const b of leaves) if (!c.scales[b]) c.scales[b] = [[0, [0, 0, 0]], [r4(D), [0, 0, 0]]];
    hid.push(c.name);
  }
  if (hid.length) ctx.note(`${ctx.kind}: its effect parts are hidden in the other clips (${hid.join(', ')})`);
  if (proc.length) ctx.note(`${ctx.kind}: the procedural clip${proc.length > 1 ? 's' : ''} ${proc.join(', ')} cannot hide effect parts; they show at the emitter there (layer the effect into that clip with into, or bake it)`);
}

// Effect bones never take skin (as in fluids: heat-weight skinning only skips CONTROL bones), point params get a
// did-you-mean, and amount 0 means nothing happens.
for (const def of Object.values(KINDS)) {
  const build = def.build;
  def.build = (ctx, p) => {
    for (const [k, s] of Object.entries(def.params || {})) if (p[k] != null && s.type === 'point') p[k] = fixPoint(ctx, p[k], k);
    if (p.amount === 0) {
      ctx.note(`${ctx.kind}: amount 0, so nothing happens (the clip is ${ctx.baseClip ? `'${ctx.baseClip}' as it was` : 'empty'})`);
      const b = ctx.bones().find((n) => !ctx.bone(n).fx) || ctx.bones()[0];
      return b ? ctx.beats([{ bone: b, back: true, at: 0 }]) : null;
    }
    try { const rep = build(ctx, p); hideElsewhere(ctx); return rep; } finally { for (const n of ctx.made.bones) { const b = ctx.bone(n); if (b) b.control = true; } }
  };
}
export default KINDS;
