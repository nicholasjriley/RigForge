// Destruction solver: how the rigid chunks of a model (a parametric building's floor bands and corners, a car's
// panels, any doc whose parts ride on bones) fly, fall, bounce, slide and settle when it is blown up, collapses,
// pancakes or topples. Pure maths, no imports: Rig Forge bakes it into clips (destruction_clip), and a game can ship
// this same file and evaluate it at runtime for any blast direction / strength / timing (a shock wave crossing a city).
//
//   const plan = planDestruction(chunks, { mode: 'explode', dir: [1, 0], strength: 1.2, seed: 7 });
//   const pose = evalChunk(plan.records[i], t);   // { p: [x,y,z] chunk centre, q: [x,y,z,w] world rotation }
//   // a bone whose head is h (bind), chunk centre c: head goes to pose.p + rotate(pose.q, h - c)
//
// Every phase is closed form (no stepping), so any t can be evaluated directly, in JS or a shader:
//   rest (t < t0) -> [topple: rigid swing about the base edge] -> flight (parabola + spin) -> one bounce (parabola,
//   restitution / friction) -> slide (constant friction deceleration) with the rotation settling onto its nearest
//   face. Chunks land on a rubble mound (pile) round the footprint, upper levels a little higher.
//
// chunk: { name, c: [x,y,z] centre at bind, e: [hx,hy,hz] half extents, level (0 = lowest band), mass? }
// All handles (params) have defaults; see DEFAULTS. Units: metres, seconds, m/s, rad/s. +Y up.

export const MODES = ['explode', 'collapse', 'pancake', 'topple', 'blowoff', 'shear'];
export const DEFAULTS = {
  mode: 'explode',
  dir: [0, 1],        // blast / fall direction on the ground plane [x, z] (where the debris goes)
  origin: null,       // [x, y, z] point blast: each chunk is pushed away from here instead of along dir
  strength: 1,        // scales every speed (0.3 = a nudge, 1 = a big blast, 2 = a nuke)
  speed: 14,          // m/s of a strength-1 explode at the top of the model
  lift: 1,            // upward share of the push
  spread: 1,          // outward scatter from the model's centre
  spin: 1,            // tumble rate multiplier
  jitter: 0.35,       // per-chunk randomness of speed and direction (0 = uniform)
  gravity: 9.81,
  bounce: 0.25,       // restitution of the one bounce (0 = dead stop)
  friction: 0.6,      // slide deceleration = friction x gravity
  settle: 0.6,        // seconds to rotate onto the nearest face after the bounce
  delay: 0,           // global start time
  waveSpeed: 0,       // > 0: a wave travelling along dir (or out of origin) reaches each chunk at its own time
  scatterDelay: 0.12, // random extra start delay per chunk (s)
  stagger: 1.6,       // pancake: how much slower than free fall the crush front travels down
  keep: 0,            // levels below this stay standing (a stump)
  fraction: 1,        // share of the eligible chunks that break (low = chipped, not destroyed)
  side: -1,           // blowoff: only chunks whose outward normal faces the blast by more than this (-1 = all)
  shearLevel: 0.5,    // shear: fraction of the height where the top breaks off and slides
  pile: 0.12,         // rubble mound height as a fraction of the model height (0 = flat ground)
  bury: 0.35,         // share of a settled chunk sunk into the mound / ground (rubble, not a box sitting on top)
  restTilt: 25,       // degrees of random tilt a settled chunk keeps (0 = flat on a face)
  pileSpread: 1.4,    // mound radius as a multiple of the footprint radius
  ground: 0,          // ground height
  toppleTime: 0,      // topple: seconds to swing down (0 = from the height: a falling rod)
  toppleAngle: 82,    // topple: degrees it swings before it hits
  breakAt: 0.8,       // topple: share of the swing after which it breaks apart
};

// ---- tiny maths (no imports, so the file ships as is) ----
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]; };
export function qAxis(axis, rad) { const s = Math.sin(rad / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad / 2)]; }
export function qMul(a, b) {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
export function qRot(q, v) {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
export function qSlerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (d < 0) { d = -d; bb = b.map((x) => -x); }
  if (d > 0.9995) { const r = a.map((x, i) => x + (bb[i] - x) * t), l = Math.hypot(...r); return r.map((x) => x / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((x, i) => x * wa + bb[i] * wb);
}
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ID = [0, 0, 0, 1];

// The rotation that takes q's most-upward local axis exactly to +Y (the face it comes to rest on), and the half
// extent along that axis (its resting height).
function restOf(q, e, tiltAxis = null, tiltRad = 0) {
  let best = -2, ax = null, h = e[1];
  for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
    const a = [0, 0, 0]; a[k] = s;
    const w = qRot(q, a);
    if (w[1] > best) { best = w[1]; ax = w; h = e[k]; }
  }
  const c = cross(ax, [0, 1, 0]), sn = len(c);
  const fix = sn < 1e-6 ? ID : qAxis(mul(c, 1 / sn), Math.atan2(sn, ax[1]));
  let qr = qMul(fix, q);
  if (tiltRad) { // keep some tilt (leaning on the rubble), and measure the height it then stands
    qr = qMul(qAxis(tiltAxis, tiltRad), qr);
    const inv = [-qr[0], -qr[1], -qr[2], qr[3]], up = qRot(inv, [0, 1, 0]);
    h = Math.abs(up[0]) * e[0] + Math.abs(up[1]) * e[1] + Math.abs(up[2]) * e[2];
  }
  return { q: qr, h };
}

// Model summary from its chunks: footprint centre, radius, base and top.
export function summarise(chunks, ground = 0) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, top = -Infinity, levels = 0;
  for (const c of chunks) {
    x0 = Math.min(x0, c.c[0] - c.e[0]); x1 = Math.max(x1, c.c[0] + c.e[0]);
    z0 = Math.min(z0, c.c[2] - c.e[2]); z1 = Math.max(z1, c.c[2] + c.e[2]);
    top = Math.max(top, c.c[1] + c.e[1]); levels = Math.max(levels, (c.level ?? 0) + 1);
  }
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, R: Math.hypot(x1 - x0, z1 - z0) / 2, H: top - ground, top, levels };
}

// One record per chunk: everything evalChunk needs. Returns { records, duration, pile, params }.
export function planDestruction(chunks, params = {}) {
  const P = { ...DEFAULTS, ...params };
  if (!MODES.includes(P.mode)) throw new Error(`destruction mode '${P.mode}': one of ${MODES.join(', ')}`);
  const G = P.gravity, S = summarise(chunks, P.ground), rnd = rng((P.seed ?? 1) * 9301 + 49297);
  const centre = [S.cx, P.ground, S.cz];
  let dir = [P.dir[0], 0, P.dir[1] ?? P.dir[2] ?? 0]; dir = len(dir) > 1e-6 ? norm(dir) : [0, 0, 1];
  const pileH = P.pile * S.H, pileR = Math.max(1, S.R * P.pileSpread);
  const pileAt = (x, z) => pileH * Math.max(0, 1 - Math.hypot(x - S.cx, z - S.cz) / pileR);
  const emin = (e) => Math.min(e[0], e[1], e[2]);
  // topple: the whole model swings about the base edge on the `dir` side
  const reach = Math.abs(dir[0]) * S.hx + Math.abs(dir[2]) * S.hz;
  const pivot = [S.cx + dir[0] * reach, P.ground, S.cz + dir[2] * reach], tAxis = norm(cross([0, 1, 0], dir));
  const thMax = (P.toppleAngle * Math.PI) / 180, Ttop = P.toppleTime || 1.4 * Math.sqrt((2 * Math.max(S.H, 1)) / G); // a 15 m block ~2.4 s, a 58 m tower ~4.8 s
  const shearY = P.ground + P.shearLevel * S.H;
  const records = [];
  let end = 0;
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i], c = ch.c, lvl = ch.level ?? 0, hf = S.H > 0 ? (c[1] - P.ground) / S.H : 0;
    const r = () => rnd(), jit = (k = 1) => 1 + (r() * 2 - 1) * P.jitter * k;
    const outH = norm([c[0] - S.cx, 0, c[2] - S.cz]);
    // where the push comes from for this chunk
    const push = P.origin ? norm([c[0] - P.origin[0], 0, c[2] - P.origin[2]]) : dir;
    let t0 = P.delay + r() * P.scatterDelay;
    if (P.waveSpeed > 0) t0 += (P.origin ? Math.hypot(c[0] - P.origin[0], c[2] - P.origin[2]) : dot(sub(c, centre), dir) + reach) / P.waveSpeed;
    const rec = { name: ch.name, c: [...c], e: [...ch.e], t0, still: false };
    // which chunks stay
    let breaks = lvl >= P.keep && r() < P.fraction;
    if (P.mode === 'blowoff' && dot(outH, mul(push, -1)) < P.side) breaks = false;
    if (P.mode === 'shear' && c[1] < shearY) breaks = false;
    if (!breaks) { rec.still = true; records.push(rec); continue; }
    let p0 = [...c], q0 = ID, v = [0, 0, 0], w = [0, 0, 0];
    const randAxis = () => norm([r() * 2 - 1, (r() * 2 - 1) * 0.5, r() * 2 - 1]);
    if (P.mode === 'explode' || P.mode === 'blowoff') {
      const sp = P.speed * P.strength * (0.45 + 0.55 * hf) * jit();
      const d = norm(add(add(mul(push, 1), mul(outH, 0.6 * P.spread)), [0, 0.55 * P.lift * jit(), 0]));
      v = mul(d, sp);
      w = mul(norm(add(cross([0, 1, 0], d), mul(randAxis(), 0.6))), (1.5 + 3 * r()) * P.spin * Math.min(2, P.strength));
    } else if (P.mode === 'collapse') {
      v = add(mul(outH, (1.2 + 1.6 * r()) * P.spread * Math.sqrt(hf + 0.1) * jit()), mul(push, 1.5 * P.strength * hf));
      w = mul(norm(add(cross([0, 1, 0], outH), mul(randAxis(), 0.8))), (0.4 + 1.2 * r()) * P.spin);
      t0 += (1 - hf) * 0.15; // the base gives first, but the top barely waits
    } else if (P.mode === 'pancake') {
      // the crush front starts at the top and works down, slower than free fall
      t0 += P.stagger * Math.sqrt((2 * Math.max(0, S.top - (c[1] + ch.e[1]))) / G);
      v = mul(outH, (0.3 + 0.6 * r()) * P.spread);
      w = mul(randAxis(), (0.1 + 0.3 * r()) * P.spin);
    } else if (P.mode === 'shear') {
      v = add(mul(push, (2 + 3 * r()) * P.strength), mul(outH, 0.8 * P.spread * r()));
      w = mul(norm(add(cross([0, 1, 0], push), mul(randAxis(), 0.4))), (0.6 + 1.2 * r()) * P.spin);
    } else if (P.mode === 'topple') {
      // rigid swing to the break angle, then each chunk leaves with its tangential velocity: omega x r
      const th = thMax * P.breakAt, tb = Ttop * Math.sqrt(P.breakAt), om = (2 * thMax * tb) / (Ttop * Ttop);
      q0 = qAxis(tAxis, th);
      const rel = sub(c, pivot), rp = qRot(q0, rel);
      p0 = add(pivot, rp);
      v = add(mul(cross(mul(tAxis, om), rp), jit(0.5)), mul(outH, 0.8 * P.spread * r()));
      w = add(mul(tAxis, om * (0.6 + 0.5 * r()) * Math.min(1, P.spin)), mul(randAxis(), 0.8 * P.spin)); // spin < 1 also damps the carried swing (a knocked bollard lies down, it doesn't roll on)
      rec.topple = { pivot, axis: tAxis, thMax, T: Ttop, tb };
      rec.tStart = t0; t0 += tb;
    }
    // flight to the mound: one fixed-point pass for where it lands (the mound height depends on where)
    let restY = P.ground + emin(ch.e);
    for (let k = 0; k < 2; k++) {
      const tau = flightTime(p0[1], v[1], restY, G);
      restY = P.ground + emin(ch.e) + pileAt(p0[0] + v[0] * tau, p0[2] + v[2] * tau) * (0.6 + 0.4 * Math.min(1, lvl / Math.max(1, S.levels - 1)));
    }
    const t1 = flightTime(p0[1], v[1], restY, G);
    const wl = len(w), wa = wl > 1e-9 ? mul(w, 1 / wl) : [0, 1, 0];
    const p1 = [p0[0] + v[0] * t1, restY, p0[2] + v[2] * t1];
    const q1 = qMul(qAxis(wa, wl * t1), q0);
    // bounce: vertical speed reversed x restitution, horizontal x (1 - friction share)
    const vy1 = -(v[1] - G * t1) * P.bounce, keepH = Math.max(0, 1 - P.friction * 0.5), vb = [v[0] * keepH, vy1, v[2] * keepH];
    const tb2 = vy1 > 0.05 ? (2 * vy1) / G : 0;
    const p2 = [p1[0] + vb[0] * tb2, restY, p1[2] + vb[2] * tb2];
    const wb = wl * 0.4, q2 = qMul(qAxis(wa, wb * tb2), q1);
    // slide to a stop, settling onto the nearest face
    const uh = Math.hypot(vb[0], vb[2]), dec = Math.max(0.1, P.friction * G), ts = uh / dec;
    const ud = uh > 1e-6 ? [vb[0] / uh, 0, vb[2] / uh] : [0, 0, 0];
    const ta = r() * Math.PI * 2, rest = restOf(q2, ch.e, [Math.cos(ta), 0, Math.sin(ta)], ((r() * 2 - 1) * P.restTilt * Math.PI) / 180);
    const p3 = [p2[0] + ud[0] * (uh * ts - 0.5 * dec * ts * ts), restY - emin(ch.e) + rest.h * (1 - P.bury), p2[2] + ud[2] * (uh * ts - 0.5 * dec * ts * ts)];
    Object.assign(rec, { p0, q0, v, wa, wl, t1, p1, q1, vb, tb2, p2, q2, ud, uh, dec, ts, qr: rest.q, p3, settle: Math.max(P.settle, ts), G });
    end = Math.max(end, t0 + t1 + tb2 + Math.max(P.settle, ts));
    rec.t0 = t0;
    records.push(rec);
  }
  return { records, duration: Math.round((end + 0.25) * 100) / 100, pile: { x: S.cx, z: S.cz, r: pileR, h: pileH }, summary: S, params: P };
}

function flightTime(y0, vy, yEnd, G) {
  const d = vy * vy + 2 * G * (y0 - yEnd);
  if (d <= 0) return Math.max(0, vy / G); // starts below: lands at once (on the way up it just pops)
  return Math.max(0, (vy + Math.sqrt(d)) / G);
}

// Pose of one chunk at time t (from the clip / trigger start): { p: centre, q: world rotation }.
export function evalChunk(rec, t) {
  if (rec.still || t <= (rec.tStart ?? rec.t0)) return { p: rec.c, q: ID };
  if (rec.topple && t < rec.t0) { // rigid swing about the base edge, accelerating
    const T = rec.topple, tau = t - rec.tStart, th = T.thMax * Math.min(1, (tau * tau) / (T.T * T.T));
    const q = qAxis(T.axis, th);
    return { p: add(T.pivot, qRot(q, sub(rec.c, T.pivot))), q };
  }
  let tau = t - rec.t0;
  if (tau < rec.t1) { // flight
    return { p: [rec.p0[0] + rec.v[0] * tau, rec.p0[1] + rec.v[1] * tau - 0.5 * rec.G * tau * tau, rec.p0[2] + rec.v[2] * tau], q: qMul(qAxis(rec.wa, rec.wl * tau), rec.q0) };
  }
  tau -= rec.t1;
  if (tau < rec.tb2) { // the bounce
    return { p: [rec.p1[0] + rec.vb[0] * tau, rec.p1[1] + rec.vb[1] * tau - 0.5 * rec.G * tau * tau, rec.p1[2] + rec.vb[2] * tau], q: qMul(qAxis(rec.wa, rec.wl * 0.4 * tau), rec.q1) };
  }
  tau -= rec.tb2;
  const s = Math.min(tau, rec.ts), d = rec.uh * s - 0.5 * rec.dec * s * s, k = smooth(tau / rec.settle);
  return { p: [rec.p2[0] + rec.ud[0] * d, rec.p2[1] + (rec.p3[1] - rec.p2[1]) * k, rec.p2[2] + rec.ud[2] * d], q: qSlerp(rec.q2, rec.qr, k) };
}

// Where a bone head goes: the chunk's pose applied to the head's offset from the chunk centre.
export function headAt(rec, head, t) {
  const { p, q } = evalChunk(rec, t);
  return { p: add(p, qRot(q, sub(head, rec.c))), q };
}

// Bake a plan into add_clip keys: { quats: {bone: [[t, q]]}, moves: {bone: [[t, [dx,dy,dz]]]} } sampled at `fps`
// while each chunk moves (a still chunk gets no keys). heads: {bone: [x,y,z]} bind heads.
export function bakeKeys(plan, heads, { fps = 20 } = {}) {
  const quats = {}, moves = {}, D = plan.duration, r5 = (x) => Math.round(x * 1e5) / 1e5;
  for (const rec of plan.records) {
    if (rec.still) continue;
    const h = heads[rec.name] || rec.c, start = rec.tStart ?? rec.t0, stop = rec.t0 + rec.t1 + rec.tb2 + rec.settle;
    const times = new Set([0, r5(Math.max(0, start)), r5(Math.min(D, stop)), D]);
    for (let t = start; t < stop; t += 1 / fps) times.add(r5(t));
    // the landing and bounce instants exactly, so the keys don't cut the corner of the impact
    for (const t of [rec.t0, rec.t0 + rec.t1, rec.t0 + rec.t1 + rec.tb2]) if (t > 0 && t < D) times.add(r5(t));
    const ts = [...times].filter((t) => t >= 0 && t <= D).sort((a, b) => a - b);
    quats[rec.name] = []; moves[rec.name] = [];
    for (const t of ts) {
      const { p, q } = headAt(rec, h, t);
      quats[rec.name].push([t, q.map(r5)]);
      moves[rec.name].push([t, sub(p, h).map(r5)]);
    }
  }
  return { quats, moves };
}

// Resting place of every chunk (for rubble placement or a static ruin): [{name, p, q}].
export function finalPose(plan) {
  return plan.records.map((rec) => ({ name: rec.name, ...evalChunk(rec, 1e6) }));
}

// ---------------------------------------------------------------- GPU form
// packRecord(rec) -> 60 floats (15 vec4): what the vertex shader needs to evaluate one chunk. A game uploads one row per
// (instance, chunk) to a float DataTexture and calls destructEval() per vertex; evalPacked() is the same code in JS
// (tests compare it with evalChunk, so the layout and the shader maths stay honest).
export const PACKED = 60;
export function packRecord(rec, out = new Float32Array(PACKED), o = 0) {
  const T = rec.topple, z3 = [0, 0, 0], z4 = [0, 0, 0, 1];
  const v = [
    rec.t0, rec.tStart ?? rec.t0, rec.t1 ?? 0, rec.tb2 ?? 0,
    ...(rec.p0 || rec.c), rec.G ?? 9.81,
    ...(rec.v || z3), rec.wl ?? 0,
    ...(rec.wa || [0, 1, 0]), rec.still ? 1 : 0,
    ...(rec.q0 || z4), ...(rec.q1 || z4),
    ...(rec.p1 || rec.c), rec.ts ?? 0,
    ...(rec.vb || z3), rec.dec ?? 1,
    ...(rec.q2 || z4), ...(rec.qr || z4),
    ...(rec.p2 || rec.c), rec.uh ?? 0,
    rec.ud ? rec.ud[0] : 0, rec.ud ? rec.ud[2] : 0, rec.p3 ? rec.p3[1] : rec.c[1], rec.settle ?? 1,
    ...rec.c, T ? 1 : 0,
    ...(T ? T.pivot : z3), T ? T.thMax : 0,
    ...(T ? T.axis : [1, 0, 0]), T ? T.T : 1,
  ];
  out.set(v, o);
  return out;
}
export function evalPacked(R, t, o = 0) {
  const g = (i) => R[o + i], v3 = (i) => [g(i), g(i + 1), g(i + 2)], v4 = (i) => [g(i), g(i + 1), g(i + 2), g(i + 3)];
  const t0 = g(0), tS = g(1), t1 = g(2), tb2 = g(3), G = g(7), c = v3(48);
  if (g(15) > 0.5 || t <= tS) return { p: c, q: [0, 0, 0, 1] };
  if (g(51) > 0.5 && t < t0) {
    const T = g(59), tau = t - tS, th = g(55) * Math.min(1, (tau * tau) / (T * T)), q = qAxis(v3(56), th), piv = v3(52);
    return { p: add(piv, qRot(q, sub(c, piv))), q };
  }
  let tau = t - t0;
  if (tau < t1) { const p0 = v3(4), v = v3(8); return { p: [p0[0] + v[0] * tau, p0[1] + v[1] * tau - 0.5 * G * tau * tau, p0[2] + v[2] * tau], q: qMul(qAxis(v3(12), g(11) * tau), v4(16)) }; }
  tau -= t1;
  if (tau < tb2) { const p1 = v3(24), vb = v3(28); return { p: [p1[0] + vb[0] * tau, p1[1] + vb[1] * tau - 0.5 * G * tau * tau, p1[2] + vb[2] * tau], q: qMul(qAxis(v3(12), g(11) * 0.4 * tau), v4(20)) }; }
  tau -= tb2;
  const ts = g(27), dec = g(31), uh = g(43), s = Math.min(tau, ts), d = uh * s - 0.5 * dec * s * s, k = smooth(tau / g(47)), p2 = v3(40);
  return { p: [p2[0] + g(44) * d, p2[1] + (g(46) - p2[1]) * k, p2[2] + g(45) * d], q: qSlerp(v4(32), v4(36), k) };
}
// GLSL (WebGL2 / three.js ShaderMaterial or onBeforeCompile): define DESTRUCT_FETCH(i) to return the record's vec4 i
// (0..14), then destructEval(t, pos, quat) gives the chunk centre and rotation; a vertex at local offset `o` from the
// chunk centre (bind) goes to pos + qrot(quat, o).
export const DESTRUCT_GLSL = /* glsl */ `
vec4 dqAxis(vec3 a, float r) { float s = sin(r * 0.5); return vec4(a * s, cos(r * 0.5)); }
vec4 dqMul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
vec3 dqRot(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
vec4 dqSlerp(vec4 a, vec4 b, float t) {
  float d = dot(a, b); if (d < 0.0) { b = -b; d = -d; }
  if (d > 0.9995) return normalize(mix(a, b, t));
  float th = acos(d), s = sin(th); return a * (sin((1.0 - t) * th) / s) + b * (sin(t * th) / s);
}
void destructEval(float t, out vec3 pos, out vec4 quat) {
  vec4 r0 = DESTRUCT_FETCH(0), r1 = DESTRUCT_FETCH(1), r2 = DESTRUCT_FETCH(2), r3 = DESTRUCT_FETCH(3);
  vec4 r12 = DESTRUCT_FETCH(12);
  float t0 = r0.x, tS = r0.y, t1 = r0.z, tb2 = r0.w, G = r1.w;
  vec3 c = r12.xyz;
  pos = c; quat = vec4(0.0, 0.0, 0.0, 1.0);
  if (r3.w > 0.5 || t <= tS) return;
  if (r12.w > 0.5 && t < t0) {
    vec4 r13 = DESTRUCT_FETCH(13), r14 = DESTRUCT_FETCH(14);
    float tau = t - tS, th = r13.w * min(1.0, (tau * tau) / (r14.w * r14.w));
    quat = dqAxis(r14.xyz, th); pos = r13.xyz + dqRot(quat, c - r13.xyz); return;
  }
  float tau = t - t0;
  if (tau < t1) { pos = r1.xyz + r2.xyz * tau - vec3(0.0, 0.5 * G * tau * tau, 0.0); quat = dqMul(dqAxis(r3.xyz, r2.w * tau), DESTRUCT_FETCH(4)); return; }
  tau -= t1;
  vec4 r6 = DESTRUCT_FETCH(6), r7 = DESTRUCT_FETCH(7);
  if (tau < tb2) { pos = r6.xyz + r7.xyz * tau - vec3(0.0, 0.5 * G * tau * tau, 0.0); quat = dqMul(dqAxis(r3.xyz, r2.w * 0.4 * tau), DESTRUCT_FETCH(5)); return; }
  tau -= tb2;
  vec4 r10 = DESTRUCT_FETCH(10), r11 = DESTRUCT_FETCH(11);
  float s = min(tau, r6.w), d = r10.w * s - 0.5 * r7.w * s * s, k = smoothstep(0.0, 1.0, tau / r11.w);
  pos = vec3(r10.x + r11.x * d, r10.y + (r11.z - r10.y) * k, r10.z + r11.y * d);
  quat = dqSlerp(DESTRUCT_FETCH(8), DESTRUCT_FETCH(9), k);
}
`;
