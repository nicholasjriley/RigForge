// airborne_clip: a body that touches nothing. A hand-keyed clip says what shape the body takes and also, by accident, how the
// whole of it moves and turns; once nothing holds it, the second part is not the author's to choose. Its centre of mass goes in
// a straight line (or a parabola), and what one part turns, the rest must turn back. This op keeps every pose of the clip and
// works out the motion of the whole from it: a cat rights itself, a diver spins up by tucking, a dragon in space turns its body
// by swinging its tail, and a jump takes the time its height asks for.
//   1. Mass: lumps, a few per shape and solid, each on the bone that carries it (volume x density; a web by its area).
//   2. Each step: the lumps move in the clip's own frame, which gives an angular momentum h; the frame then has to turn at
//      w = I^-1 (L - h) so that the total stays L. L changes only where a push says so.
//   3. Only the root bones are written (quats and moves), so the clip stays an ordinary clip in every engine.
import { add, sub, scale, dot, cross, len, norm, lerp, perpFrame, segClosest, quatMul, quatRotate, quatInv, quatAxisAngle, closestName, DEG } from './math.js';
import { clipSampler, worldPose } from './anim.js';
import { curveAt } from './tube.js';

const r3 = (x) => Math.round(x * 1000) / 1000, r6 = (x) => Math.round(x * 1e6) / 1e6, fin3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const WEB = 1.5; // kg per square metre of a fin or wing web

// ---------- mass
function discs(pts, rad, rho, put) { // a limb: slices of a bent, tapering rod
  const n = Math.max(6, (pts.length - 1) * 3); let a = curveAt(pts, 0);
  for (let i = 0; i < n; i++) { const b = curveAt(pts, ((i + 1) / n) * (pts.length - 1)), c = lerp(a, b, 0.5), l = len(sub(b, a)), [rx, ry] = rad((i + 0.5) / n); if (l > 1e-9) { const [u, v] = perpFrame(norm(sub(b, a))), m = (Math.PI * rx * ry * l * rho) / 4, q = Math.SQRT1_2; for (const [e, r] of [[u, rx], [v, ry]]) for (const s of [1, -1]) put(add(c, scale(e, s * r * q)), m); } a = b; }
}
const ball = (c, r, rho, put) => { const m = (4 / 3) * Math.PI * r[0] * r[1] * r[2] * rho, q = Math.sqrt(3 / 5); for (let k = 0; k < 3; k++) for (const s of [1, -1]) put(c.map((x, i) => x + (i === k ? s * r[k] * q : 0)), m / 6); };
const readSec = (S, t) => { let i = 0; while (i < S.length - 2 && t > S[i + 1][0]) i++; const [a, b] = [S[i], S[i + 1] || S[i]], k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1))); return [1, 2].map((j) => { const A = a[j] ?? a[1], B = b[j] ?? b[1]; return A + (B - A) * k; }); };
// [{bone, p (bind pose), m (kg)}]
export function massLumps(state, { resolvePoint, density, bones = state.bones }) {
  const by = new Map(bones.map((b) => [b.name, b])), out = new Map(), P = (x) => resolvePoint(by, x), real = bones.filter((b) => !b.fx && !b.control);
  const near = (p, list) => { let best = null, d = 1e9; for (const n of list) { const b = by.get(n); if (!b) continue; const q = len(sub(p, segClosest(p, b.head, b.tail)[1])); if (q < d) { d = q; best = n; } } return best; };
  const names = real.map((b) => b.name);
  const one = (s, q, rho) => { const list = s.bones?.length ? s.bones : s.bone ? [s.bone] : names, put = (p, m) => { const b = list.length === 1 ? list[0] : near(p, list); if (!b || !by.has(b) || by.get(b).fx || !(m > 0) || !p.every(Number.isFinite)) return; if (!out.has(b)) out.set(b, []); out.get(b).push({ p, m }); };
    const k = q.kind, R = (r) => (Array.isArray(r) ? r : [r, r, r]);
    if (k === 'membrane') { let o = 0; const rows = q.rows.map((r) => { const a = q.points.slice(o, o + r.points).map(P); o += r.points; return a; }); let bi = 0; const rb = q.rows.map((r) => (s.bones || []).slice(bi, (bi += r.bones))); for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < 6; j++) { const at = (r, u) => curveAt(rows[r], u * (rows[r].length - 1)), [u0, u1] = [j / 6, (j + 1) / 6], [a, b, c, e] = [at(i, u0), at(i, u1), at(i + 1, u0), at(i + 1, u1)], area = (len(cross(sub(b, a), sub(c, a))) + len(cross(sub(b, e), sub(c, e)))) / 2; for (const [r, x, y] of [[i, a, b], [i + 1, c, e]]) { const p = lerp(x, y, 0.5), bn = near(p, rb[r].length ? rb[r] : list); if (bn && by.has(bn)) { if (!out.has(bn)) out.set(bn, []); out.get(bn).push({ p, m: (area * WEB) / 2 }); } } } return; }
    if (k === 'cloud') return;
    if (k === 'ellipsoid') return ball(P(q.center), R(q.radii), rho, put); if (k === 'sphere') return ball(P(q.center), R(q.radius), rho, put);
    if (k === 'box') { const c = P(q.center), z = q.size, m = (z[0] * z[1] * z[2] * rho) / 8, f = 1 / (2 * Math.sqrt(3)); for (let i = 0; i < 8; i++) put([0, 1, 2].map((a) => c[a] + ((i >> a) & 1 ? 1 : -1) * z[a] * f), m); return; }
    if (k === 'tube' && q.points) { const r = q.radii || [0.01]; return discs(q.points.map(P), (t) => { const x = t * (r.length - 1), i = Math.min(r.length - 2, Math.floor(x)), g = (v) => (Array.isArray(v) ? v[0] : v), v = r.length > 1 ? g(r[i]) + (g(r[i + 1]) - g(r[i])) * (x - i) : g(r[0]); return [v, v]; }, rho, put); }
    if (q.from != null && q.to != null) { const pts = [q.from, ...(q.via || []), q.to].map(P), S = q.sections, r0 = R(q.radius ?? 0)[0], r1 = k === 'cone' ? q.tipRadius ?? 0 : q.tipRadius || r0; /* (a cylinder keeps tipRadius 0 for 'the same') */ return discs(pts, S ? (t) => readSec(S, t) : (t) => { const r = r0 + (r1 - r0) * t; return [r, r]; }, rho, put); }
    if (q.center != null) { const c = P(q.center), r = Math.max(0.001, ...[q.radius, ...(q.size || []).map((x) => x / 2), q.depth, q.height].filter((x) => x > 0)); return ball(c, [r, r, r].map((x) => x * (k === 'torus' ? 0.45 : 0.6)), rho, put); } };
  for (const s of state.shapes || []) if ((s.mode || 'add') === 'add') one(s, s, density(s.material, 'flesh'));
  for (const s of state.solids || []) { let c = s.csg; while (c && !c.prim) c = c.a || c.args?.[0] || c.of || null; if (c?.prim) { const q = c.prim, g = s.kind ? s : q; one({ ...s, bones: s.bones }, g, density(s.material, 'hard')); } }
  // a skeleton with no flesh yet, or a bone whose parts could not be weighed: a plain rod, so a pose still has an effect
  if (![...out.values()].flat().length) for (const b of real) { const l = len(sub(b.tail, b.head)); if (l > 1e-6) { out.set(b.name, []); discs([b.head, b.tail], () => [l * 0.15, l * 0.15], 1000, (p, m) => out.get(b.name).push({ p, m })); } }
  // a bone is rigid, so six points with the same weight, middle and spread turn exactly as all its lumps do
  return [...out].flatMap(([bone, L]) => { const M = L.reduce((a, l) => a + l.m, 0); let c = [0, 0, 0]; for (const l of L) c = add(c, scale(l.p, l.m / M)); const S = [0, 0, 0, 0, 0, 0]; for (const l of L) { const [x, y, z] = sub(l.p, c), w = l.m / M; S[0] += w * x * x; S[1] += w * x * y; S[2] += w * x * z; S[3] += w * y * y; S[4] += w * y * z; S[5] += w * z * z; }
    const a = Math.sqrt(S[0]), b = a > 1e-9 ? S[1] / a : 0, d = a > 1e-9 ? S[2] / a : 0, e = Math.sqrt(Math.max(0, S[3] - b * b)), f = e > 1e-9 ? (S[4] - b * d) / e : 0, g = Math.sqrt(Math.max(0, S[5] - d * d - f * f)), q = Math.sqrt(3); return [[a, b, d], [0, e, f], [0, 0, g]].flatMap((v) => [1, -1].map((s) => ({ bone, head: by.get(bone).head, p: add(c, scale(v, s * q)), m: M / 6 }))); });
}

// ---------- the motion of the whole
const inv3 = (a) => { const [[A, B, C], [D, E, F], [G, H, I]] = a, x = E * I - F * H, y = F * G - D * I, z = D * H - E * G, d = A * x + B * y + C * z || 1e-30; return [[x / d, (C * H - B * I) / d, (B * F - C * E) / d], [y / d, (A * I - C * G) / d, (C * D - A * F) / d], [z / d, (B * G - A * H) / d, (A * E - B * D) / d]]; }, mv = (M, v) => M.map((r) => dot(r, v));
const inertia = (p, m) => { let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0; for (let i = 0; i < p.length; i++) { const [x, y, z] = p[i], w = m[i]; a += w * (y * y + z * z); b += w * (x * x + z * z); c += w * (x * x + y * y); d -= w * x * y; e -= w * x * z; f -= w * y * z; } const t = (a + b + c) * 1e-6 + 1e-12; return [[a + t, d, e], [d, b + t, f], [e, f, c + t]]; };
const turnQ = (w, dt) => { const a = len(w); return a < 1e-12 ? [0, 0, 0, 1] : quatAxisAngle(scale(w, 1 / a), a * dt); }, angleOf = (q) => { const s = q[3] < 0 ? -1 : 1, v = [q[0] * s, q[1] * s, q[2] * s], l = len(v); return l < 1e-12 ? [0, 0, 0] : scale(v, (2 * Math.atan2(l, q[3] * s)) / l); };
// the lumps of every moment, about their own centre of mass, in the clip's frame
export function track(bones, clip, lumps, times) {
  const { fn } = clipSampler(clip, bones), m = lumps.map((l) => l.m), M = m.reduce((a, b) => a + b, 0), off = lumps.map((l) => sub(l.p, l.head));
  return { m, M, frames: times.map((t) => { const W = worldPose(bones, fn(t)), P = lumps.map((l, i) => { const w = W.get(l.bone), s = w.s; return add(w.p, quatRotate(w.q, s ? off[i].map((x, k) => x * s[k]) : off[i])); }); let c = [0, 0, 0]; P.forEach((p, i) => { c = add(c, scale(p, m[i] / M)); }); return { W, c, p: P.map((p) => sub(p, c)) }; }) };
}
// for each step: the momentum of the changing shape and the inertia halfway
function steps(T, times) { return T.frames.slice(1).map((b, i) => { const a = T.frames[i], dt = times[i + 1] - times[i], mid = a.p.map((p, k) => lerp(p, b.p[k], 0.5)); let h = [0, 0, 0]; for (let k = 0; k < mid.length; k++) h = add(h, scale(cross(mid[k], sub(b.p[k], a.p[k])), T.m[k] / dt)); const I = inertia(mid, T.m); return { dt, h, I, inv: inv3(I) }; }); }
// orientation over time for the momentum L(i) (world) of each step
function spinThrough(S, L) { const Q = [[0, 0, 0, 1]]; S.forEach((s, i) => { let q = Q[i], w = [0, 0, 0]; for (let k = 0; k < 3; k++) { const h = k ? quatMul(q, turnQ(w, s.dt / 2)) : q; w = mv(s.inv, sub(quatRotate(quatInv(h), L(i, h)), s.h)); } const n = quatMul(q, turnQ(w, s.dt)); Q.push(scale4(n, 1 / Math.hypot(...n))); }); return Q; }
const scale4 = (q, k) => q.map((x) => x * k);
// how far a clip is from free motion: the spin (degrees a second) that comes from nowhere, and how far its centre of mass leaves the free path
export function breaks(T, times, S = steps(T, times), g = 0) {
  const L = S.map((s) => s.h), mean = scale(L.reduce(add, [0, 0, 0]), 1 / L.length); let spin = 0; S.forEach((s, i) => { spin = Math.max(spin, len(mv(s.inv, sub(L[i], mean)))); });
  const c = T.frames.map((f) => f.c), t0 = times[0], D = times.at(-1) - t0; let path = 0; c.forEach((p, i) => { const u = (times[i] - t0) / D, e = add(lerp(c[0], c.at(-1), u), [0, 0.5 * g * u * (1 - u) * D * D, 0]); path = Math.max(path, len(sub(p, e))); }); return { spin: spin / DEG, path };
}

export function flyClip(state, bones, clip, p, lumps) {
  const D = clip.duration, t0 = p.from ?? 0, t1 = Math.min(D, p.to ?? D), g = p.gravity ?? 0, fps = clip.fps ?? state.settings?.fps ?? 30, sub2 = 2, whole = t0 <= 1e-6 && t1 >= D - 1e-6;
  const nAll = Math.max(2, Math.round(D * fps) + 1), grid = Array.from({ length: nAll }, (_, i) => (i / (nAll - 1)) * D), inside = grid.filter((t) => t > t0 + 1e-6 && t < t1 - 1e-6), keyT = [t0, ...inside, t1], times = []; keyT.forEach((t, i) => { if (i) for (let k = 1; k < sub2; k++) times.push(keyT[i - 1] + ((t - keyT[i - 1]) * k) / sub2); times.push(t); });
  const T = track(bones, clip, lumps, times), S = steps(T, times), was = breaks(T, times, S, g), land = p.land ?? (whole ? clip.loop !== false : t1 < D - 1e-6);
  // pushes: what a thruster, a vent or a kick adds, spread over its time
  const by = new Map(bones.map((b) => [b.name, b])), push = (p.pushes || []).map((u) => ({ ...u, dur: u.dur ?? 0.2 })), share = (u, i) => { const a = Math.max(times[i], u.t), b = Math.min(times[i + 1], u.t + u.dur); return Math.max(0, b - a) / u.dur; };
  const kicks = push.map((u) => { if (u.at == null) return null; const so = (state.sockets || []).find((s) => s.name === u.at), bone = so ? so.bone : by.has(String(u.at).split(/[@]|\.(?:head|tail|mid)$/)[0]) ? String(u.at).split(/[@]|\.(?:head|tail|mid)$/)[0] : null; if (!bone) { const all = [...(state.sockets || []).map((s) => s.name), ...by.keys()], h = closestName(String(u.at), all); throw new Error(`airborne_clip.pushes.at: no socket or bone '${u.at}'${h ? `; did you mean '${h}'?` : ''}`); } const b = by.get(bone), pt = so ? u._at : /[@.]/.test(String(u.at)) && !by.has(u.at) ? u._at : lerp(b.head, b.tail, 0.5); return { bone, off: sub(pt, b.head), dir: norm(u.dir) }; });
  const impulse = (i, q) => { let dL = [0, 0, 0], dv = [0, 0, 0]; push.forEach((u, k) => { const f = share(u, i); if (!f) return; if (u.spin) { const I0 = S[i].I; dL = add(dL, scale(quatRotate(q, mv(I0, quatRotate(quatInv(q), scale(u.spin, DEG)))), f)); } if (u.drift) dv = add(dv, scale(u.drift, f)); const j = kicks[k]; if (j) { const a = T.frames[i], w = a.W.get(j.bone), r = quatRotate(q, sub(add(w.p, quatRotate(w.q, j.off)), a.c)), J = scale(quatRotate(quatMul(q, w.q), j.dir), -u.speed * f); dv = add(dv, J); dL = add(dL, scale(cross(r, J), T.M)); } }); return { dL, dv }; };
  const run = (L0) => { let L = L0, last = -1, v = []; const Q = spinThrough(S, (i, q) => { if (i !== last) { last = i; if (push.length) { const e = impulse(i, q); L = add(L, e.dL); v[i] = e.dv; } } return L; }); return { Q, v, L }; };
  const I0 = S[0].I; let L0 = p.spin ? mv(I0, scale(p.spin, DEG)) : [0, 0, 0], tries = 0;
  if (land) { // it has to arrive the way the clip has it: find the one steady momentum that brings it there
    if (!p.spin) L0 = scale(S.reduce((a, s) => add(a, scale(s.h, s.dt)), [0, 0, 0]), 1 / (t1 - t0)); const miss = (L) => angleOf(run(L).Q.at(-1)); let e = miss(L0);
    for (; tries < 12 && len(e) > 1e-5; tries++) { const size = (len(mv(I0, [1, 1, 1])) || 1) * 1e-3, col = [0, 1, 2].map((k) => scale(sub(miss(L0.map((x, i) => x + (i === k ? size : 0))), e), 1 / size)), Ji = inv3([0, 1, 2].map((r) => col.map((c) => c[r]))), d = mv(Ji, e); let k = 1, n; do { n = sub(L0, scale(d, k)); k /= 2; } while (len(miss(n)) > len(e) && k > 0.01); L0 = n; e = miss(L0); }
    if (len(e) > 0.02) throw new Error(`airborne_clip: no steady spin brings '${clip.name}' back to the pose it has at ${r3(t1)} s. Give land:false to let it arrive as it will, or spin for a full turn`);
  }
  const { Q, v, L } = run(L0);
  // the centre of mass: straight, or a parabola between where the clip leaves the ground and where it lands
  const c0 = T.frames[0].c, c1 = T.frames.at(-1).c, dur = t1 - t0, arc = land && g > 0, C = [c0]; let vel = p.drift ?? [0, 0, 0]; for (let i = 0; i < S.length; i++) { const dt = S[i].dt; if (arc || (land && !push.length && !p.drift)) { const u = (times[i + 1] - t0) / dur; C.push(add(lerp(c0, c1, u), [0, 0.5 * g * u * (1 - u) * dur * dur, 0])); continue; } if (v[i]) vel = add(vel, v[i]); const n = add(vel, [0, -g * dt, 0]); C.push(add(C[i], scale(add(vel, n), dt / 2))); vel = n; }
  if (p.travel === false) for (let i = 0; i < C.length; i++) C[i] = [c0[0], C[i][1] * (g ? 1 : 0) + c0[1] * (g ? 0 : 1), c0[2]];
  // write the roots
  const roots = bones.filter((b) => !b.parent && !b.fx), after = { q: Q.at(-1), c: C.at(-1), from: T.frames.at(-1).c }, R = {}, { fn } = clipSampler(clip, bones), at = new Map(times.map((t, i) => [t, i])), ts = whole ? keyT : [...grid.filter((t) => t < t0 - 1e-6), ...keyT, ...grid.filter((t) => t > t1 + 1e-6)];
  const mine = roots.map((b) => b.name), quats = { ...(clip.quats || {}) }, moves = { ...(clip.moves || {}) }, keys = { ...(clip.keys || {}) }, positions = clip.positions ? { ...clip.positions } : null; for (const n of mine) { delete keys[n]; if (positions) delete positions[n]; quats[n] = []; moves[n] = []; }
  for (const t of ts) { const i = at.get(t), W = i != null ? T.frames[i].W : worldPose(bones, fn(t)); for (const b of roots) { const w = W.get(b.name); let q = w.q, h = w.p; if (i != null) { h = add(C[i], quatRotate(Q[i], sub(h, T.frames[i].c))); q = quatMul(Q[i], q); } else if (t > t1 && !land) { h = add(after.c, quatRotate(after.q, sub(h, after.from))); q = quatMul(after.q, q); } const k = quats[b.name], l = k.at(-1)?.[1]; if (l && q[0] * l[0] + q[1] * l[1] + q[2] * l[2] + q[3] * l[3] < 0) q = scale4(q, -1); k.push([r6(t), q.map(r6)]); moves[b.name].push([r6(t), sub(h, b.head).map(r6)]); } }
  const out = { ...clip, keys, quats, moves, root: null, ...(positions ? { positions } : {}) }; if (Object.keys(out.positions || {}).length === 0) delete out.positions;
  // what came of it
  let turned = 0; const rate = []; S.forEach((s, i) => { const d = angleOf(quatMul(quatInv(Q[i]), Q[i + 1])); turned += len(d); rate.push(len(mv(s.inv, sub(quatRotate(quatInv(Q[i]), L0), s.h))) / DEG); });
  const net = angleOf(Q.at(-1)), high = Math.max(...C.map((c) => c[1])) - Math.max(c0[1], c1[1]), sp = (i) => len(angleOf(quatMul(quatInv(Q[i]), Q[i + 1]))) / S[i].dt / DEG, nA = Math.max(1, Math.round(S.length * 0.03)), avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += sp(i); return s / (b - a); };
  const jets = push.map((u, k) => ({ t: u.t, dur: u.dur, ...(u.at ? { at: u.at, node: (state.sockets || []).some((s) => s.name === u.at) ? `socket_${u.at}` : kicks[k].bone, dir: kicks[k].dir.map(r3), speed: u.speed } : {}) }));
  return { clip: out, jets, report: { clip: clip.name, mass: `${r3(T.M)} kg in ${new Set(lumps.map((l) => l.bone)).size} bones`, airborne: [r3(t0), r3(t1)], turned: `${Math.round(len(net) / DEG)} deg in the end, ${Math.round(turned / DEG)} on the way`, spin: `${r3(avg(0, nA))} deg/s at the start, ${r3(avg(S.length - nA, S.length))} at the end`, ...(arc ? { rises: `${r3(high)} m above the take-off or landing` } : {}), was: `as keyed it took up to ${Math.round(was.spin)} deg/s of spin from nowhere, and its centre of mass left the free path by ${r3(was.path)} m` } };
}

// check: a clip that leaves the ground and lands again, but not in the time or the height a body needs for it. -> null or {from, to, rise, real}
export function hangTime(state, bones, clip, lumpsOf) {
  if (clip.procedural || clip.gait || clip.layerOn || clip.airborne || clip.kind || !(clip.duration > 0.3)) return null;
  const B = bones.filter((b) => !b.fx && !b.control), ys = B.flatMap((b) => [b.head[1], b.tail[1]]), H = Math.max(...ys) - Math.min(...ys), n = Math.min(240, Math.max(12, Math.round(clip.duration * 24))), { fn } = clipSampler(clip, bones), T = Array.from({ length: n + 1 }, (_, i) => (i / n) * clip.duration);
  const low = T.map((t) => { const W = worldPose(bones, fn(t)); let y = 1e9; for (const b of B) { const w = W.get(b.name); y = Math.min(y, w.p[1], w.p[1] + quatRotate(w.q, sub(b.tail, b.head))[1]); } return y; }), ground = Math.min(...low), up = low.map((y) => y > ground + 0.02 * H);
  let best = null; for (let i = 1; i < n; i++) if (up[i] && !up[i - 1]) { let j = i; while (j <= n && up[j]) j++; if (j <= n && (!best || j - i > best[1] - best[0])) best = [i - 1, j]; i = j; }
  if (!best || T[best[1]] - T[best[0]] < 0.15) return null; const t = T.slice(best[0], best[1] + 1), c = track(bones, clip, lumpsOf(), t).frames.map((f) => f.c[1]), D = t.at(-1) - t[0]; let rise = 0; c.forEach((y, i) => { rise = Math.max(rise, y - (c[0] + ((c.at(-1) - c[0]) * (t[i] - t[0])) / D)); });
  const real = (9.81 * D * D) / 8; return Math.abs(rise - real) > 0.08 * H && (rise < real * 0.5 || rise > real * 2) ? { from: r3(t[0]), to: r3(t.at(-1)), rise: r3(rise), real: r3(real) } : null;
}

export const makeAirborneOps = ({ resolvePoint, densityOf }) => ({
  airborne_clip: {
    group: 'animation',
    summary: "Makes a clip move as a body that touches nothing: in space, in a jump, a fall, a dive, a thrown or tumbling thing. Every pose stays as keyed; how the whole body turns and travels is worked out from its mass. A swung tail turns the trunk the other way, a tuck spins faster, opening up slows down, a cat rights itself in the air, a jump follows its arc. Write the poses first (add_clip, beat_clip, a gesture), then this. Rewrites the clip in place; use it after the flesh, because it weighs it.",
    params: {
      clip: { type: 'string', required: true, desc: 'The clip (keyed or beat_clip; not a procedural walk).' }, as: { type: 'string', desc: 'Write the result as a new clip with this name and keep the old one.' },
      gravity: { type: 'number', desc: 'm/s2: 0 = space (default), 9.81 = a jump or fall on earth, 1.6 the moon.' },
      from: { type: 'number', desc: 'Jump: when the last foot leaves the ground (s).' }, to: { type: 'number', desc: 'Jump: when the first foot lands (s). Between the two the body flies; outside them the clip stays as it is. Default: the whole clip.' },
      spin: { type: 'any', desc: '[x, y, z] degrees a second it turns with at the start, world axes (default none).' }, drift: { type: 'any', desc: '[x, y, z] m/s it travels with at the start (default none).' },
      pushes: { type: 'array', desc: "Thrusters, vents, kicks: [{t, dur, at: 'socket or bone@0.5', dir: [x,y,z] the way the gas leaves (as modelled; it turns with the bone), speed: m/s it gives the body}], or {t, dur, spin: [deg/s added], drift: [m/s added]}. Two that point opposite ways, one before and one behind the middle, turn it without moving it; a second pair reversed stops it." },
      land: { type: 'bool', desc: 'Arrive in the pose and place the clip has at the end (found by solving for the spin). Default: true for a loop and for a jump that ends before the clip does; else false: it ends up where its own motion takes it.' },
      travel: { type: 'bool', desc: 'false = stay over the spot and only turn, for a game that moves the body itself.' },
      mass: { type: 'object', desc: "Multiply the weight of bones: {'wing*': 0.3, tail_9: 4} (a hollow wing, a clubbed tail). Otherwise volume x material density, webs 1.5 kg/m2." },
    },
    example: { op: 'airborne_clip', clip: 'leap', gravity: 9.81, from: 0.35, to: 0.95 },
    apply(state, p) {
      const E = 'airborne_clip', clip = state.clips.find((c) => c.name === p.clip); if (!clip) { const h = closestName(p.clip, state.clips.map((c) => c.name)); throw new Error(`${E}: no clip '${p.clip}'${h ? `; did you mean '${h}'?` : `. Clips: ${state.clips.map((c) => c.name).join(', ') || '(none: add_clip first)'}`}`); }
      if (clip.procedural || clip.gait || clip.layerOn) throw new Error(`${E}: '${p.clip}' is ${clip.procedural ? 'a procedural clip' : clip.gait ? 'a gait' : 'layered onto another clip'}, whose feet are on the ground. Key the poses with add_clip or beat_clip and use that`);
      for (const k of ['spin', 'drift']) if (p[k] != null && !fin3(p[k])) throw new Error(`${E}.${k}: [x, y, z] numbers, got ${JSON.stringify(p[k])}`); if (p.gravity != null && !(p.gravity >= 0 && p.gravity <= 300)) throw new Error(`${E}.gravity: m/s2, 0 or more (9.81 on earth), got ${p.gravity}`);
      const t0 = p.from ?? 0, t1 = p.to ?? clip.duration; if (!(t0 >= 0 && t1 > t0 + 0.03 && t1 <= clip.duration + 1e-6)) throw new Error(`${E}: from ${t0} to ${t1} must lie inside the clip (0 to ${r3(clip.duration)} s), at least 0.03 s apart`);
      if (p.pushes != null && !Array.isArray(p.pushes)) throw new Error(`${E}.pushes: a list [{t, dur, at, dir, speed}]`);
      for (const u of p.pushes || []) { if (!u || !(u.t >= t0 && u.t < t1)) throw new Error(`${E}.pushes: each needs t between ${r3(t0)} and ${r3(t1)}`); if (u.dur != null && !(u.dur >= 0.01)) throw new Error(`${E}.pushes.dur: 0.01 s or longer`); if (u.at != null ? !(fin3(u.dir) && len(u.dir) > 0 && u.speed > 0) : !(fin3(u.spin) || fin3(u.drift))) throw new Error(`${E}.pushes: {t, dur, at, dir:[x,y,z], speed} or {t, dur, spin:[deg/s], drift:[m/s]}, got ${JSON.stringify(u)}`); for (const k of ['spin', 'drift']) if (u[k] != null && !fin3(u[k])) throw new Error(`${E}.pushes.${k}: [x, y, z]`); }
      const pushes = (p.pushes || []).map((u) => { if (u.at == null) return u; const s = (state.sockets || []).find((x) => x.name === u.at); let at = null; const jb = new Map(state.bones.map((b) => [b.name, b])); if (s) at = resolvePoint(jb, s.at); else if (/@|\.(head|tail|mid)$/.test(String(u.at))) try { at = resolvePoint(jb, u.at); } catch { /* named below */ } return { ...u, _at: at }; });
      let lumps = massLumps(state, { resolvePoint, density: (n, d) => densityOf(state, n, d) }); const used = new Set(); for (const [k, f] of Object.entries(p.mass || {})) { if (!(f >= 0)) throw new Error(`${E}.mass: {'bone*': multiplier}`); const re = new RegExp(`^${k.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`); let n = 0; lumps = lumps.map((l) => (re.test(l.bone) ? (n++, { ...l, m: l.m * f }) : l)); if (!n) throw new Error(`${E}.mass: '${k}' matches no bone that carries anything`); used.add(k); }
      const r = flyClip(state, state.bones, clip, { ...p, pushes }, lumps.filter((l) => l.m > 0)), name = p.as || clip.name; r.clip.name = name; r.clip.airborne = { from: r3(t0), to: r3(t1), gravity: p.gravity ?? 0, ...(r.jets.length ? { pushes: r.jets } : {}) };
      if (p.as) { state.clips = state.clips.filter((c) => c.name !== name); state.clips.push(r.clip); } else state.clips[state.clips.indexOf(clip)] = r.clip;
      return { ...r.report, clip: name };
    },
  },
});
