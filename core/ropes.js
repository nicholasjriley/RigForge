// add_rope: a rope, chain, cable, rein or leash whose ends are HELD: one on a bone or a hook in the wall, the other on another
// bone (or free, with a weight on it). Springs (core/springs.js) cannot do this: a row of spring bones is held at its root only,
// so the far end never stays where it is tied, and it falls through the floor. Here the whole line is worked out at once:
//   1. The line is a row of points a fixed distance apart. Gravity pulls them, both ends are carried by their bones, and the
//      distances are put right several times in each of many small steps (position-based dynamics).
//   2. It lies on the floor, drags with friction, and slides over the body (a capsule per bone, as thick as its flesh).
//   3. Each clip is worked out in full and baked into ordinary bone turns, so any engine plays it without physics. A loop runs
//      until it comes back to where it began.
// The rope never stretches. A clip that pulls its ends further apart than it is long leaves a gap: check says rope-short.
import { add, sub, scale, dot, cross, len, norm, lerp, perpFrame, segClosest, quatMul, quatRotate, quatInv, quatAxisAngle, mirrorName, closestName, DEG } from './math.js';
import { massLumps } from './airborne.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5, r3 = (x) => Math.round(x * 1000) / 1000, fin3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite), G = 9.81, HZ = 480;
const fromTo = (a, b) => { const d = dot(a, b); if (d < -0.99999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [...ax, 0]; } const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q); return q.map((x) => x / l); };
export const hasRopes = (bones) => bones.some((b) => b.rope);

// how thick the flesh on each bone is: a cylinder with the same weight and spread as what it carries
function capsules(state, { resolvePoint, density }) {
  const by = new Map(state.bones.map((b) => [b.name, b])), rows = new Map(); for (const l of massLumps(state, { resolvePoint, density })) { if (!rows.has(l.bone)) rows.set(l.bone, []); rows.get(l.bone).push(l.p); }
  const out = []; for (const [bone, P] of rows) { const b = by.get(bone); if (!b || b.control || b.rope || b.ropeOf) continue; const L = len(sub(b.tail, b.head)); if (L < 1e-5) continue; const ax = scale(sub(b.tail, b.head), 1 / L), c = scale(P.reduce(add, [0, 0, 0]), 1 / P.length); let all = 0, on = 0; for (const p of P) { const q = sub(p, c), k = dot(q, ax); all += dot(q, q); on += k * k; } const r = 2 * Math.sqrt(Math.max(0, all - on) / P.length / 2), h = Math.min(L / 2, Math.max(0, Math.sqrt((3 * on) / P.length) - r * 0.3)); out.push({ bone, a: sub(c, scale(ax, h)), b: add(c, scale(ax, h)), r }); }
  // (an eye or a tongue lies inside a thicker one: that one does its work)
  return out.filter((q) => !out.some((o) => o !== q && o.r > q.r && [q.a, q.b].every((e) => len(sub(e, segClosest(e, o.a, o.b)[1])) + q.r <= o.r)));
}

// one line of points, stepped through time
function makeLine(N, L, o) {
  const x = new Float64Array(3 * (N + 1)), p = new Float64Array(3 * (N + 1)), w = new Float64Array(N + 1).fill(1); w[0] = 0; if (o.held) w[N] = 0; else w[N] = 1 / (1 + (o.load || 0) * N);
  const dt = 1 / HZ, keep = Math.exp(-(o.drag ?? 0.6) * dt), fall = G * dt * dt, floor = o.floor == null ? -Infinity : o.floor + o.radius, ITER = 7, minSpan = new Float64Array(N); for (let i = 0; i + 2 <= N; i++) minSpan[i] = Math.sqrt(Math.max(0, L[i] ** 2 + L[i + 1] ** 2 + 2 * L[i] * L[i + 1] * Math.cos(o.bend * DEG)));
  const pull = (i, j, want, k) => { const a = 3 * i, b = 3 * j, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, W = w[i] + w[j]; if (!W) return; const s = (k * (d - want)) / d / W, u = s * w[i], v = s * w[j]; x[a] += dx * u; x[a + 1] += dy * u; x[a + 2] += dz * u; x[b] -= dx * v; x[b + 1] -= dy * v; x[b + 2] -= dz * v; };
  const put = (i, v) => { x[3 * i] = v[0]; x[3 * i + 1] = v[1]; x[3 * i + 2] = v[2]; };
  return { x, p, start(pts) { pts.forEach((v, i) => { put(i, v); }); p.set(x); }, points: () => Array.from({ length: N + 1 }, (_, i) => [x[3 * i], x[3 * i + 1], x[3 * i + 2]]),
    step(A, B, caps, calm = 1) { const k = keep * calm;
      for (let i = 0; i <= N; i++) for (let c = 0; c < 3; c++) { const j = 3 * i + c, v = (x[j] - p[j]) * k; p[j] = x[j]; if (w[i]) x[j] += v - (c === 1 ? fall : 0); }
      put(0, A); if (B) put(N, B);
      for (let it = 0; it < ITER; it++) {
        if (it & 1) for (let i = N - 1; i >= 0; i--) pull(i, i + 1, L[i], 1); else for (let i = 0; i < N; i++) pull(i, i + 1, L[i], 1);
        for (let i = 0; i + 2 <= N; i++) { const a = 3 * i, d = Math.hypot(x[a + 6] - x[a], x[a + 7] - x[a + 1], x[a + 8] - x[a + 2]); if (d < minSpan[i]) pull(i, i + 2, minSpan[i], 0.5); }
        for (const q of caps) for (let i = 0; i <= N; i++) { if (!w[i]) continue; const j = 3 * i, ax = x[j] - q.a[0], ay = x[j + 1] - q.a[1], az = x[j + 2] - q.a[2], t = q.ll ? Math.min(1, Math.max(0, (ax * q.d[0] + ay * q.d[1] + az * q.d[2]) / q.ll)) : 0, ex = ax - q.d[0] * t, ey = ay - q.d[1] * t, ez = az - q.d[2] * t, e2 = ex * ex + ey * ey + ez * ez; if (e2 < q.r * q.r && e2 > 1e-12) { const e = Math.sqrt(e2), s = (q.r - e) / e; x[j] += ex * s; x[j + 1] += ey * s; x[j + 2] += ez * s; } }
        // the long thing on a free end is touched along its length, not only at its tip
        if (o.long) { const a = 3 * (N - 1), b = 3 * N; for (const q of caps) for (const u of [0.25, 0.5, 0.75]) { const v = [0, 1, 2].map((c) => x[a + c] + (x[b + c] - x[a + c]) * u), t = q.ll ? Math.min(1, Math.max(0, dot(sub(v, q.a), q.d) / q.ll)) : 0, e = sub(v, add(q.a, scale(q.d, t))), l = len(e); if (l >= q.r || l < 1e-6) continue; const s = (q.r - l) / l / ((1 - u) ** 2 + u * u); for (let c = 0; c < 3; c++) { x[a + c] += e[c] * s * (1 - u); x[b + c] += e[c] * s * u; } } }
        for (let i = 0; i <= N; i++) if (w[i] && x[3 * i + 1] < floor) x[3 * i + 1] = floor;
      }
      // what lies on the floor drags: friction can take at most so much speed a step, and nothing bounces
      const grip = (o.friction ?? 0.6) * fall; for (let i = 0; i <= N; i++) { const j = 3 * i; if (!w[i] || x[j + 1] > floor + 1e-4) continue; const dx = x[j] - p[j], dz = x[j + 2] - p[j + 2], d = Math.hypot(dx, dz), s = d <= grip ? 1 : grip / d; x[j] -= dx * s; x[j + 2] -= dz * s; p[j + 1] = x[j + 1]; }
    } };
}
// exact link lengths again, both ends kept (the far one as near as the length allows)
function exact(P, L, A, B, floor) {
  const N = L.length, x = P.map((v) => [...v]), tie = (a, b, l) => { const d = sub(b, a), q = len(d); return add(a, q > 1e-9 ? scale(d, l / q) : [0, -l, 0]); };
  for (let it = 0; it < (B ? 24 : 1); it++) { if (B) { x[N] = [...B]; for (let i = N - 1; i >= 0; i--) { x[i] = tie(x[i + 1], x[i], L[i]); if (x[i][1] < floor) x[i][1] = floor; } } x[0] = [...A]; for (let i = 0; i < N; i++) { x[i + 1] = tie(x[i], x[i + 1], L[i]); if (i < N - 1 && x[i + 1][1] < floor) { x[i + 1][1] = floor; x[i + 1] = tie(x[i], x[i + 1], L[i]); } } if (B && len(sub(x[N], B)) < 2e-5) break; }
  // nearly straight, that closes in too slowly: turn every piece toward the far end by the one amount that makes it reach
  if (B && len(sub(x[N], B)) > 2e-5) { const D = len(sub(B, A)), u = norm(sub(B, A)), d = L.map((l, i) => scale(sub(x[i + 1], x[i]), 1 / l)), lay = (k) => d.map((v) => norm(lerp(v, u, k))), sum = (e) => e.reduce((a, v, i) => add(a, scale(v, L[i])), [0, 0, 0]); let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const k = (lo + hi) / 2; if (len(sum(lay(k))) < D) lo = k; else hi = k; } const e = lay(hi), q = fromTo(norm(sum(e)), u); e.forEach((v, i) => { x[i + 1] = add(x[i], scale(quatRotate(q, v), L[i])); }); }
  return x;
}
// the capsules near the line while the body goes from one pose (g0) to the next (g1); pass(u) sets them for a moment between
const capsOn = (caps, g0, g1, x, N, L) => { const put = (get, q, o) => { const w = get(q.bone); return add(w.p, quatRotate(w.q, o)); }, near = (a, b, r) => { const d = sub(b, a), ll = dot(d, d), R = r + L * 1.5 + 0.3; for (let i = 0; i <= N; i++) { const v = [x[3 * i], x[3 * i + 1], x[3 * i + 2]], t = ll ? Math.min(1, Math.max(0, dot(sub(v, a), d) / ll)) : 0; if (len(sub(v, add(a, scale(d, t)))) < R) return true; } return false; };
  const on = []; for (const q of caps) { const a0 = put(g0, q, q.oa), b0 = put(g0, q, q.ob), a1 = g1 === g0 ? a0 : put(g1, q, q.oa), b1 = g1 === g0 ? b0 : put(g1, q, q.ob); if (near(a0, b0, q.r) || (g1 !== g0 && near(a1, b1, q.r))) on.push({ a0, b0, a1, b1, r: q.r, a: a0, d: sub(b0, a0), ll: 0 }); } const pass = (u) => { for (const q of on) { q.a = lerp(q.a0, q.a1, u); q.d = sub(lerp(q.b0, q.b1, u), q.a); q.ll = dot(q.d, q.d); } return on; }; pass(0); return pass; };

// worlds (one Map per frame, all bones) -> new Maps with every rope bone, and what hangs on it, where the rope really is
export function simulateRopes(bones, times, worlds, loop) {
  const by = new Map(bones.map((b) => [b.name, b])), out = worlds.map((W) => new Map(W)), report = [], F = worlds.length, moved = new Set();
  const carry = () => { for (const b of bones) if (b.parent && moved.has(b.parent) && !moved.has(b.name)) { moved.add(b.name); for (let f = 0; f < F; f++) { const a = worlds[f].get(b.parent), m = worlds[f].get(b.name), n = out[f].get(b.parent), iq = quatInv(a.q); out[f].set(b.name, { ...m, q: quatMul(n.q, quatMul(iq, m.q)), p: add(n.p, quatRotate(quatMul(n.q, iq), sub(m.p, a.p))) }); } } };
  for (const first of bones) { const R = first.rope; if (!R) continue;
    const B = R.bones.map((n) => by.get(n)); if (B.some((b) => !b) || (R.to && !by.has(R.to.bone)) || (first.parent && !by.has(first.parent))) continue; const N = B.length, L = B.map((b) => len(sub(b.tail, b.head))), total = L.reduce((a, b) => a + b, 0), root = by.get(first.parent), oA = sub(first.head, root.head), oB = R.to ? sub(R.to.at, by.get(R.to.bone).head) : null, caps = R.caps.filter((q) => by.has(q.bone)).map((q) => ({ ...q, oa: sub(q.a, by.get(q.bone).head), ob: sub(q.b, by.get(q.bone).head) }));
    const at = (f, n, o) => { const w = out[f].get(n); return add(w.p, quatRotate(w.q, o)); }, As = out.map((_, f) => at(f, root.name, oA)), Bs = oB ? out.map((_, f) => at(f, R.to.bone, oB)) : null, bind = [B[0].head, ...B.map((b) => b.tail)], floor = R.floor == null ? -Infinity : R.floor + R.radius;
    const line = makeLine(N, L, { ...R, held: !!Bs }), mean = total / N, W0 = (n) => out[0].get(n), rest = (n) => ({ q: [0, 0, 0, 1], p: by.get(n).head }); line.start(bind);
    // from the modelled pose to the first frame, then time to hang still
    { const n1 = HZ * 0.6, n2 = HZ * 2.2; let C; for (let i = 1; i <= n1 + n2; i++) { const u = Math.min(1, i / n1); if (i % 16 === 1) C = capsOn(caps, i <= n1 ? rest : W0, W0, line.x, N, mean); line.step(lerp(bind[0], As[0], u), Bs ? lerp(R.to.at, Bs[0], u) : null, C(u), 0.9985); } }
    const run = () => { const rec = [line.points()]; for (let f = 1; f < F; f++) { const S = Math.max(1, Math.round((times[f] - times[f - 1]) * HZ)), C = capsOn(caps, (n) => out[f - 1].get(n), (n) => out[f].get(n), line.x, N, mean); for (let s = 1; s <= S; s++) { const u = s / S; line.step(lerp(As[f - 1], As[f], u), Bs ? lerp(Bs[f - 1], Bs[f], u) : null, C(u)); } rec.push(line.points()); } return rec; };
    let rec = run(); if (loop) for (let c = 0; c < 5; c++) { const a = rec[0], z = rec.at(-1); if (Math.max(...a.map((v, i) => len(sub(v, z[i])))) < 0.004 * Math.max(1, total)) break; rec = run(); }
    if (loop) { const a = rec[0], z = rec.at(-1), e = a.map((v, i) => sub(v, z[i])); rec = rec.map((P, f) => { const u = f / (F - 1), k = u * u * (3 - 2 * u); return P.map((v, i) => add(v, scale(e[i], k))); }); rec[F - 1] = rec[0].map((v) => [...v]); }
    let over = 0, when = 0, gap = 0, reach = 0; const taut = [];
    for (let f = 0; f < F; f++) { const A = As[f], Z = Bs?.[f], X = exact(rec[f], L, A, Z, floor); if (Z) { const d = len(sub(Z, A)); reach = Math.max(reach, d); if (d - total > over) { over = d - total; when = times[f]; } gap = Math.max(gap, len(sub(X[N], Z))); if (d > total * 0.985) taut.push(times[f]); }
      let q = out[f].get(root.name).q; B.forEach((b, i) => { const want = norm(sub(X[i + 1], X[i])), had = quatRotate(q, norm(sub(b.tail, b.head))); q = quatMul(fromTo(had, want), q); const l = Math.hypot(...q); q = q.map((v) => v / l); out[f].set(b.name, { ...worlds[f].get(b.name), q, p: X[i] }); }); }
    for (const b of B) moved.add(b.name); carry(); report.push({ rope: R.name, length: r3(total), ...(Bs ? { reach: r3(reach) } : {}), over: r3(over), at: r3(when), gap: r3(gap), taut: taut.length ? [r3(taut[0]), r3(taut.at(-1))] : null });
  }
  return { worlds: out, report };
}

// where an end is tied: {bone, at}; a bare point gets a hook of its own in the world
function tie(state, v, E, name, { resolvePoint, hook }) {
  const by = new Map(state.bones.map((b) => [b.name, b])), who = (r) => String(r).split('@')[0].replace(/\.(head|tail|mid)$/, '');
  if (fin3(v)) return { bone: hook(name, v), at: v };
  if (typeof v === 'string') { const s = (state.sockets || []).find((x) => x.name === v); if (s) return { bone: s.bone, at: resolvePoint(by, s.at) }; if (by.has(v)) return { bone: v, at: [...by.get(v).head] }; if (by.has(who(v))) return { bone: who(v), at: resolvePoint(by, v) }; const h = closestName(who(v), [...by.keys(), ...(state.sockets || []).map((x) => x.name)]); throw new Error(`${E}: no bone or socket '${v}'${h ? `; did you mean '${h}'?` : ''}`); }
  if (v && typeof v === 'object' && v.at != null) { const bone = v.bone ?? (typeof v.at === 'string' ? (by.has(v.at) ? v.at : who(v.at)) : null); if (!bone || !by.has(bone)) { const h = bone && closestName(bone, [...by.keys()]); throw new Error(`${E}: ${bone ? `no bone '${bone}'${h ? `; did you mean '${h}'?` : ''}` : "name the bone it rides on: {bone:'neck_2', at:[x,y,z]}"}`); } return { bone, at: add(resolvePoint(by, by.has(v.at) ? `${v.at}.head` : v.at), v.offset || [0, 0, 0]) }; }
  throw new Error(`${E}: a bone or socket name, 'bone@0.5', {bone, at:[x,y,z]}, {at:'bone@0.5', offset}, or a point [x,y,z] fixed in the world; got ${JSON.stringify(v)}`);
}
const flip = (v) => (fin3(v) ? [-v[0], v[1], v[2]] : typeof v === 'string' ? v.replace(/^[^@]+?(?=(\.(head|tail|mid))?(@|$))/, (m) => mirrorName(m)) : v && typeof v === 'object' ? { ...v, ...(v.bone ? { bone: mirrorName(v.bone) } : {}), at: flip(v.at), ...(v.offset ? { offset: flip(v.offset) } : {}) } : v);

export const makeRopeOps = (run, { resolvePoint, densityOf }) => ({
  add_rope: {
    group: 'animation',
    summary: "A rope, chain, cable, rein, leash or cord that is held at both ends, or at one with a weight on the other: a chained prisoner, reins from bit to hand, a hanging lamp, a flail, a rope bridge, a mooring line. It hangs by its own weight, lies and drags on the floor, slides over the body and snaps tight, in every clip, and is baked into the GLB. It never stretches. (add_spring is for what grows on a body: tails, ears.) Use it after the flesh, so that it knows what to slide over; clips may come before or after.",
    params: {
      name: { type: 'string', required: true, desc: "Its name; makes bones <name>_1.. ('chain.L' makes chain_1.L..)." },
      from: { type: 'any', required: true, desc: "Where it is tied: a bone or socket name, 'bone@0.5', {bone:'neck_2', at:[x,y,z]} (a point that rides on a bone), or [x,y,z] = a hook fixed in the world." }, to: { type: 'any', desc: 'The other end, in the same way. Leave it out for a free end.' },
      length: { type: 'number', desc: 'Metres. Or give slack.' }, slack: { type: 'number', desc: 'Length as a multiple of the straight distance between the ends as modelled (default 1.15).' },
      look: { type: 'enum', enum: ['rope', 'chain', 'none'], default: 'rope', desc: 'rope = one smooth cord; chain = real links, each a quarter turn from the last; none = bones only, to hang your own parts on (<name>_1..).' },
      radius: { type: 'number', desc: 'Half the thickness of the cord, or of the wire a link is bent from (default: length / 250).' }, width: { type: 'number', desc: 'chain: how wide a link is (default 5 x radius).' }, count: { type: 'number', desc: 'How many links or pieces, 2..80 (default: from length and thickness).' },
      color: { type: 'string', desc: 'Colour (rope #b59a6a, chain #55504a).' }, colors: { type: 'strings', desc: 'chain: colours the links take in turn (rust here and there).' }, material: { type: 'string', desc: 'Material (rope: cloth, chain: iron).' },
      bend: { type: 'number', desc: 'How far one piece can turn on the next, in degrees (chain 80, rope 50; a stiff cable 12).' },
      load: { type: 'number', default: 0, desc: 'Free end: the weight on it, as many times that of the rope itself (a lamp 5, a bunch of keys 2).' },
      hang: { type: 'number', desc: 'Free end: how far the thing on it reaches down in metres (a lamp 0.3, keys 0.2). It gets a last bone of its own, longer by this, to put the thing on, so it swings and lands as a thing with a size.' },
      floor: { type: 'any', desc: 'Height of the floor it lies on (default 0; null or false = none).' }, friction: { type: 'number', default: 0.6, desc: 'Grip on the floor: 0 = ice, 0.6 = iron on stone.' }, drag: { type: 'number', default: 0.6, desc: 'Air: how fast a swing dies, per second (0.2 heavy chain, 3 a light ribbon).' },
      avoid: { type: 'any', desc: "What it slides over: true = the whole body (default), false = nothing, or bone names and patterns ['foreleg*', 'chest']." },
      mirror: { type: 'bool', default: false, desc: 'Also on the other side (.L <-> .R, x -> -x).' },
    },
    example: { op: 'add_rope', name: 'chain', look: 'chain', from: [2, 1.4, -0.5], to: 'neck@0.5', length: 3, radius: 0.015 },
    apply(state, p) {
      const E = 'add_rope', one = (p) => {
        const m = /^(.*?)(\.[LR])?$/.exec(p.name), base = m[1], suf = m[2] || '', made = { hook: null }; if (state.bones.some((b) => b.name === `${base}_1${suf}`)) throw new Error(`${E}: there is a '${base}_1${suf}' already; give this one another name, or remove_rope '${p.name}' first`);
        const hook = (n, v) => { const name = `${base}_hook${n === 'to' ? '2' : ''}${suf}`; run(state, { op: 'add_control', name, at: v }); made.hook = name; return name; }, o = { resolvePoint, hook }, a = tie(state, p.from, `${E}.from`, 'from', o), b = p.to == null ? null : tie(state, p.to, `${E}.to`, 'to', o), far = b ? len(sub(b.at, a.at)) : 0;
        if (p.length != null && !(p.length > 0.005)) throw new Error(`${E}.length: metres, more than 0`); if (p.slack != null && !(p.slack >= 1)) throw new Error(`${E}.slack: 1 = straight, 1.15 = hangs a little`); if (!b && p.length == null) throw new Error(`${E}: a rope with a free end needs a length`);
        const total = p.length ?? far * (p.slack ?? 1.15); if (b && total < far * 0.9999) throw new Error(`${E} '${p.name}': the ends are ${r3(far)} m apart as modelled, so a length of ${r3(total)} m cannot reach. Use at least ${r3(far * 1.03)}`);
        const chain = p.look === 'chain', rad = p.radius ?? total / 250, wide = p.width ?? rad * 5; if (!(rad > 0)) throw new Error(`${E}.radius: metres, more than 0`); if (p.count != null && !(p.count >= 2 && p.count <= 80)) throw new Error(`${E}.count: 2 to 80`);
        const N = Math.round(p.count ?? Math.min(chain ? 60 : 32, Math.max(chain ? 3 : 6, total / (chain ? wide * 1.45 : Math.max(rad * 8, total / 24))))), seg = total / N, bend = p.bend ?? (chain ? 80 : 50); if (!(bend >= 2 && bend <= 120)) throw new Error(`${E}.bend: 2 to 120 degrees`);
        if (p.hang != null && (b || !(p.hang > 0))) throw new Error(`${E}.hang: metres, for a rope with a free end${b ? ' (this one has both ends tied: leave out to, or hang)' : ''}`); for (const k of ['load', 'friction', 'drag']) if (!(p[k] >= 0)) throw new Error(`${E}.${k}: 0 or more`); const thick = chain ? wide * 0.42 : rad, fl = p.floor === undefined ? 0 : p.floor === null || p.floor === false ? null : p.floor; if (fl !== null && !Number.isFinite(fl)) throw new Error(`${E}.floor: a height in metres, or null`); const floor = fl !== null && Math.min(a.at[1], b ? b.at[1] : Infinity) < fl ? null : fl;
        // what it slides over: thinner where the knot itself sits closer than the flesh is thick
        let caps = p.avoid === false ? [] : capsules(state, { resolvePoint, density: (n, d) => densityOf(state, n, d) }).filter((q) => q.r > thick); if (Array.isArray(p.avoid)) { const names = new Set(); for (const g of p.avoid) { const re = new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`), hit = caps.filter((q) => re.test(q.bone)); if (!hit.length) { const h = closestName(g, caps.map((q) => q.bone)); throw new Error(`${E}.avoid: '${g}' matches no bone with flesh on it${h ? `; did you mean '${h}'?` : ''}`); } hit.forEach((q) => names.add(q.bone)); } caps = caps.filter((q) => names.has(q.bone)); }
        caps = caps.map((q) => { let r = q.r + thick; for (const e of [a, b]) if (e) r = Math.min(r, len(sub(e.at, segClosest(e.at, q.a, q.b)[1])) * 0.98); return { bone: q.bone, a: q.a.map(r5), b: q.b.map(r5), r: r5(r) }; }).filter((q) => q.r > thick);
        // the modelled shape: let it hang until it is still
        const L = Array(N).fill(seg); if (p.hang) L.push(p.hang); const M = L.length, sum = total + (p.hang || 0), sag = b ? Math.sqrt(Math.max(0, (3 / 8) * far * (total - far))) : 0, bow = (dir) => Array.from({ length: M + 1 }, (_, i) => { const t = i / N, l = i > N ? sum : total * t; if (!b) return add(a.at, [0.0004 * i, floor === null ? -l : Math.max(-l, floor + thick - a.at[1]), floor !== null && a.at[1] - l < floor ? l - (a.at[1] - floor) : 0]); const q = lerp(a.at, b.at, t); q[0] += 0.002 * Math.sin(i * 1.7); return add(q, scale(dir, 4 * sag * t * (1 - t))); });
        const line = makeLine(M, L, { radius: thick, bend, load: p.load, floor, friction: p.friction, drag: 1.5, held: !!b, long: !!p.hang }), still = (n) => by.get(n), by = new Map(state.bones.map((q) => [q.name, { q: [0, 0, 0, 1], p: q.head }])), C0 = caps.map((q) => ({ ...q, oa: sub(q.a, by.get(q.bone).p), ob: sub(q.b, by.get(q.bone).p) })); // it starts as a bow: down, or if something is in the way there, up (and falls over it) or to a side
        const aside = b ? norm(cross(sub(b.at, a.at), [0, 1, 1e-4])) : [1, 0, 0], inside = (P) => P.reduce((n, v, i) => n + (i && i < M ? Math.max(0, ...caps.map((q) => q.r - len(sub(v, segClosest(v, q.a, q.b)[1])))) : 0), 0); let P0 = null, worst = Infinity; for (const dir of b ? [[0, -1, 0], [0, 1, 0], aside, scale(aside, -1)] : [[0, -1, 0]]) { const P = bow(dir), k = inside(P); if (k < worst - 1e-3) { worst = k; P0 = P; } if (k < 1e-3) break; } line.start(P0 || bow([0, -1, 0])); let C; for (let i = 0; i < HZ * 4; i++) { if (i % 16 === 0) C = capsOn(C0, still, still, line.x, M, seg); line.step(a.at, b?.at, C(0), 0.998); }
        const X = exact(line.points(), L, a.at, b?.at, floor === null ? -Infinity : floor + thick).map((v) => v.map(r5)); X[0] = a.at.map(r5); if (b) X[M] = b.at.map(r5); const names = X.slice(1).map((_, i) => `${base}_${i + 1}${suf}`);
        names.forEach((n, i) => { const q = { op: 'add_bone', name: n, parent: i ? names[i - 1] : a.bone, head: X[i], tail: X[i + 1], role: 'rope', deform: false }; run(state, q); state.bones.find((z) => z.name === n).ropeOf = p.name; }); state.bones.find((z) => z.name === names[0]).rope = { name: p.name, bones: names, to: b ? { bone: b.bone, at: X[M] } : null, radius: r5(thick), bend, load: p.load, floor, friction: p.friction, drag: p.drag, ...(p.hang ? { long: true } : {}), caps };
        const part = { material: p.material ?? (chain ? 'iron' : 'cloth'), smooth: true }, solids = []; if (p.look === 'rope') { solids.push(`${base}_cord${suf}`); const Y = X.slice(0, N + 1); run(state, { op: 'add_solid', name: solids[0], kind: 'tube', points: Y, radii: Y.map(() => r5(rad)), sides: 8, rings: 2, bones: names.slice(0, N), color: p.color ?? '#b59a6a', stretchy: true, ...part }); }
        if (chain) { let v = null; names.slice(0, N).forEach((n, i) => { const D = norm(sub(X[i + 1], X[i])), c = lerp(X[i], X[i + 1], 0.5), f = v ? norm(sub(v, scale(D, dot(v, D)))) : perpFrame(D)[0]; v = f; const w = i % 2 ? cross(D, f) : f, hw = wide / 2 - rad, hl = Math.max(hw * 1.05, seg / 2 + rad * 0.95), pts = []; for (const s of [1, -1]) for (let j = 0; j <= 4; j++) { const t = (-90 + j * 45) * DEG; pts.push(add(c, add(scale(D, s * (hl - hw + hw * Math.cos(t))), scale(w, s * hw * Math.sin(t)))).map(r5)); } solids.push(`${base}_link${i + 1}${suf}`); run(state, { op: 'add_solid', name: solids.at(-1), kind: 'tube', closed: true, points: pts, radii: pts.map(() => r5(rad)), sides: 7, rings: 1, bone: n, color: p.colors?.length ? p.colors[i % p.colors.length] : p.color ?? '#55504a', ...part }); }); }
        return { bones: `${names[0]} .. ${names.at(-1)}`, length: r3(total), ...(p.hang ? { hang_it_on: names.at(-1), from: X[N].map(r3), to: X[M].map(r3) } : {}), ...(b ? { apart: r3(far), slack: r3(total - far) } : {}), ...(made.hook ? { hook: made.hook } : {}), ...(solids.length ? { solids: solids.length > 1 ? `${solids[0]} .. ${solids.at(-1)}` : solids[0] } : {}), ...(caps.length ? { slides_over: caps.length } : {}) };
      };
      const A = one(p); return p.mirror ? { ...A, mirrored: one({ ...p, name: mirrorName(p.name) === p.name ? (() => { throw new Error(`${E}: mirror needs a name that ends in .L or .R`); })() : mirrorName(p.name), from: flip(p.from), ...(p.to != null ? { to: flip(p.to) } : {}), ...(Array.isArray(p.avoid) ? { avoid: p.avoid.map(mirrorName) } : {}) }) } : A;
    },
  },
  remove_rope: {
    group: 'animation', summary: 'Take a rope or chain of add_rope away: its bones and links.', params: { name: { type: 'string', required: true, desc: 'The name it was given.' } },
    apply(state, p) { const gone = new Set(state.bones.filter((b) => b.ropeOf === p.name).map((b) => b.name)); if (!gone.size) { const all = [...new Set(state.bones.map((b) => b.ropeOf).filter(Boolean))], h = closestName(p.name, all); throw new Error(`remove_rope: no rope '${p.name}'${h ? `; did you mean '${h}'?` : all.length ? `. Ropes: ${all.join(', ')}` : ''}`); } const hung = state.bones.find((b) => b.parent && gone.has(b.parent) && !gone.has(b.name)); if (hung) throw new Error(`remove_rope: '${hung.name}' hangs on it; remove_bone that first`); state.solids = state.solids.filter((s) => !(s.bone && gone.has(s.bone)) && !s.bones?.some((n) => gone.has(n))); state.bones = state.bones.filter((b) => !gone.has(b.name)); return { removed: p.name, bones: gone.size }; },
  },
});
