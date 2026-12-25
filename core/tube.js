// add_solid kind 'tube': one closed skin swept along a curve, with its own radius at every point of the path: a horn, a tusk,
// a tail, a tentacle, a hose. With bones: [a chain], it bends as one piece: each ring is weighted between the two bones it
// lies between, so a joint makes a curve and never opens a gap (a solid per bone shows a step at every joint).
import { add, sub, scale, dot, cross, norm, len } from './math.js';

export const TUBE_FIELDS = ['radii', 'rings', 'tipColor', 'tipFrom'];
const lerp = (a, b, t) => a + (b - a) * t, pair = (r) => (Array.isArray(r) ? [r[0], r[1] ?? r[0]] : [r, r]);

// p: the add_solid params. Throws what is wrong; bones are checked by ops.js
export function checkTube(p) {
  if (p.kind !== 'tube') { for (const k of TUBE_FIELDS) if (p[k] != null) throw new Error(`${k} is for tube solids (this is a ${p.kind})`); return; }
  const n = p.points?.length || 0;
  if (!Array.isArray(p.points) || n < 2) throw new Error('tube.points: the path, at least 2 points (or joint refs) from root to tip');
  const list = Array.isArray(p.radii) ? p.radii : null;
  if (!list || list.length !== n) throw new Error(`tube.radii: one per point of the path (${n}), each a radius or [side, front]${list ? `; got ${list.length}` : ''}`);
  list.forEach((r, i) => {
    const q = pair(r); if (q.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0)) throw new Error(`tube.radii[${i}]: a radius >= 0 or [side, front] (got ${JSON.stringify(r)})`);
    if (!(q[0] > 0 && q[1] > 0) && !(q[0] === 0 && q[1] === 0 && i === n - 1)) throw new Error(`tube.radii[${i}]: 0 is a point, and only the last one can be a point`);
  });
  if (p.sides != null && !(Number.isInteger(p.sides) && p.sides >= 3 && p.sides <= 64)) throw new Error('tube.sides: an integer 3..64 (default 6)');
  if (p.rings != null && !(Number.isInteger(p.rings) && p.rings >= 1 && p.rings <= 16)) throw new Error('tube.rings: rings per stretch of the path, 1..16 (default 2)');
  if (p.tipFrom != null && !(p.tipFrom > 0 && p.tipFrom < 1)) throw new Error('tube.tipFrom: how far along tipColor starts, 0..1 (default 0.7)');
  if (p.tipFrom != null && p.tipColor == null) throw new Error('tube.tipFrom goes with tipColor');
  for (const k of ['radius', 'thickness', 'sections', 'along', 'phase']) if (p[k] != null) throw new Error(`a tube takes points and radii, not ${k}`);
}

// the smooth curve through pts (centripetal Catmull-Rom: no loops, no overshoot) at u = 0 .. pts.length - 1
export function curveAt(pts, u) {
  const n = pts.length - 1, i = Math.min(n - 1, Math.max(0, Math.floor(u))), t = u - i, b = pts[i], c = pts[i + 1];
  if (n === 1) return add(b, scale(sub(c, b), t));
  const a = i > 0 ? pts[i - 1] : add(b, sub(b, mirrorEnd(c, pts[i + 2], b))), d = i + 2 <= n ? pts[i + 2] : add(c, sub(c, mirrorEnd(b, pts[i - 1], c)));
  const k = (p, q) => Math.max(1e-6, Math.sqrt(len(sub(q, p)))), t0 = 0, t1 = t0 + k(a, b), t2 = t1 + k(b, c), t3 = t2 + k(c, d), x = lerp(t1, t2, t);
  const L = (p, q, p0, q0) => add(scale(p, (q0 - x) / (q0 - p0)), scale(q, (x - p0) / (q0 - p0)));
  const A1 = L(a, b, t0, t1), A2 = L(b, c, t1, t2), A3 = L(c, d, t2, t3);
  return L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2);
}
// past an end the curve goes on bending the way it did: the neighbour's turn, carried on (end = the end point)
function mirrorEnd(near, next, end) { if (!next) return near; const u = sub(near, end), v = sub(next, near), l = len(u) || 1, d = norm(u), w = norm(v), t = norm(sub(scale(d, 2 * dot(d, w)), w)); return add(end, scale(norm(add(d, t)), l)); }

// where the rings go, as u along the path. A skinned tube has none AT a joint: a ring each side of it cuts the corner, so
// a bend of 40 degrees is two of 20.
export function tubeStations(p, skinned) {
  const n = p.points.length - 1, r = p.rings ?? 2, out = [0];
  if (skinned) for (let i = 0; i < n; i++) for (let k = 0; k < r; k++) out.push(i + (k + 0.5) / r);
  else for (let i = 1; i < n * r; i++) out.push(i / r);
  out.push(n); return out;
}

// p.points already resolved to positions. -> {vertProperties, triVerts, centres, us, sides}
export function tubeMesh(p, skinned = false) {
  const n = p.points.length - 1, S = p.sides ?? 6, us = tubeStations(p, skinned), R = p.radii.map(pair), V = [], Tr = [];
  const rad = (u) => { const i = Math.min(n - 1, Math.floor(u)), t = u - i; return [0, 1].map((k) => lerp(R[i][k], R[i + 1][k], t)); };
  const C = us.map((u) => curveAt(p.points, u)), T = C.map((c, i) => norm(sub(C[Math.min(i + 1, C.length - 1)], C[Math.max(0, i - 1)])));
  // the frame starts at `front` and is carried along the curve without twisting
  const f0 = p.front || (Math.abs(T[0][2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]); let f = sub(f0, scale(T[0], dot(f0, T[0]))); if (len(f) < 1e-4) f = cross(T[0], [1, 0, 0.01]); f = norm(f);
  const ring = []; // first vertex of each ring; a point has one
  C.forEach((c, i) => {
    if (i) { f = sub(f, scale(T[i], dot(f, T[i]))); f = len(f) < 1e-6 ? norm(cross(T[i], [1, 0.01, 0])) : norm(f); }
    const [a, b] = rad(us[i]), s = norm(cross(f, T[i])); ring.push(V.length / 3);
    if (a < 1e-9) { V.push(...c); return; }
    for (let k = 0; k < S; k++) { const w = (2 * Math.PI * k) / S; V.push(...add(c, add(scale(s, Math.sin(w) * a), scale(f, Math.cos(w) * b)))); }
  });
  const at = (v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]], one = V.length / 3 - ring.at(-1) === 1;
  for (let i = 0; i + 1 < C.length; i++) for (let k = 0; k < S; k++) {
    const k2 = (k + 1) % S, a = ring[i] + k, b = ring[i] + k2; if (one && i === C.length - 2) { Tr.push(a, b, ring[i + 1]); continue; }
    const c = ring[i + 1] + k, d = ring[i + 1] + k2; // the shorter diagonal
    if (len(sub(at(a), at(d))) <= len(sub(at(b), at(c)))) Tr.push(a, b, d, a, d, c); else Tr.push(a, b, c, b, d, c);
  }
  for (let k = 1; k + 1 < S; k++) { Tr.push(ring[0], ring[0] + k + 1, ring[0] + k); if (!one) Tr.push(ring.at(-1), ring.at(-1) + k, ring.at(-1) + k + 1); }
  let vol = 0; for (let t = 0; t < Tr.length; t += 3) vol += dot(at(Tr[t]), cross(at(Tr[t + 1]), at(Tr[t + 2])));
  if (vol < 0) for (let t = 0; t < Tr.length; t += 3) { const q = Tr[t + 1]; Tr[t + 1] = Tr[t + 2]; Tr[t + 2] = q; }
  return { vertProperties: Float32Array.from(V), triVerts: Uint32Array.from(Tr), us, n, ring, sides: S };
}

// where a point of the finished mesh lies along the path: its nearest ring's u (the mesher may have reordered vertices)
export function tubeParam(mesh) {
  const V = mesh.vertProperties, of = []; mesh.us.forEach((u, i) => { const end = i + 1 < mesh.ring.length ? mesh.ring[i + 1] : V.length / 3; for (let v = mesh.ring[i]; v < end; v++) of[v] = u; });
  return (x, y, z) => { let b = 0, bd = Infinity; for (let v = 0; v < of.length; v++) { const d = (V[v * 3] - x) ** 2 + (V[v * 3 + 1] - y) ** 2 + (V[v * 3 + 2] - z) ** 2; if (d < bd) { bd = d; b = of[v]; } } return b; };
}
// u -> [[bone index in the chain, weight], ...]: whole on its bone at the middle of it, half and half at a joint
export function tubeWeights(u, n, bones) {
  const s = (u / n) * bones - 0.5, i = Math.floor(s), t = s - i, f = t * t * (3 - 2 * t);
  if (i < 0) return [[0, 1]]; if (i >= bones - 1) return [[bones - 1, 1]];
  return f < 1e-4 ? [[i, 1]] : f > 1 - 1e-4 ? [[i + 1, 1]] : [[i, 1 - f], [i + 1, f]];
}
