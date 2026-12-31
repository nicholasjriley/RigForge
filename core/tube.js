// add_solid kind 'tube': one closed skin swept along a curve, with its own size at every point of the path: a horn, a tusk,
// a tail, a tentacle, a hose; with a profile also a curved blade, a strap, a crest, a cape; with closed a rim or a ring.
// With bones: [a chain], it bends as one piece: each ring is weighted between the two bones it lies between, so a joint
// makes a curve and never opens a gap (a solid per bone, or per stretch of a curve, shows a step at every joint).
import { add, sub, scale, dot, cross, norm, len } from './math.js';

export const TUBE_FIELDS = ['radii', 'rings', 'tipColor', 'tipFrom', 'sideColors', 'edgeColor', 'colors', 'closed'];
// ready outlines, [side, front]; edge: the sides edgeColor paints
export const PROFILES = {
  blade: { points: [[-0.8, 0], [0.8, 0], [1, 0.45], [0, 1], [-1, 0.45]], edge: [2, 3] }, // the path is its back, the cutting edge one width to the front
  sword: { points: [[-1, -0.35], [0, -1], [1, -0.35], [1, 0.35], [0, 1], [-1, 0.35]], edge: [0, 1, 3, 4] }, // sharp in front and behind, the path down its middle
  strap: { points: [[-1, 0], [1, 0], [1, 1], [-1, 1]] }, // flat: it lies on the path and is one thickness high to the front
};
const lerp = (a, b, t) => a + (b - a) * t, pair = (r) => (Array.isArray(r) ? [r[0], r[1] ?? r[0]] : [r, r]);
const num = (v) => typeof v === 'number' && Number.isFinite(v), AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const isDir = (f) => (typeof f === 'string' ? f in AXES : Array.isArray(f) && f.length === 3 && f.every(num)), dirOf = (f) => (typeof f === 'string' ? AXES[f] : f);
const isOutline = (q) => Array.isArray(q) && Array.isArray(q[0]) && !Array.isArray(q[0][0]);
const flip = (q) => q.map(([x, ...r]) => [-x, ...r]);
// the profile and the side colours of a mirror image (a ready outline is its own; round sides are counted the other way about)
export function mirrorTube(o, own = {}) {
  const pr = o.profile ?? own.profile; if (Array.isArray(o.profile)) o.profile = isOutline(o.profile) ? flip(o.profile) : o.profile.map(flip);
  if (!Array.isArray(o.sideColors)) return; if (pr == null) o.sideColors = [...o.sideColors].reverse();
  else if (typeof pr === 'string' && PROFILES[pr]) { const q = PROFILES[pr].points, at = q.map(([x, y]) => q.findIndex((a) => a[0] === -x && a[1] === y)); o.sideColors = q.map((_, i) => { const j = at[i], k = at[(i + 1) % q.length]; return o.sideColors[(j + 1) % q.length === k ? j : k]; }); }
}
// one direction for the whole tube, or one per point of its path
export const frontList = (f) => (Array.isArray(f) && f.length && !num(f[0]) ? f : null);
const radiiOf = (p) => (p.radii ?? p.points.map(() => 1)).map(pair);
// -> one outline per point of the path, or null for a plain round tube
const outlines = (p) => { if (p.profile == null) return null; const q = typeof p.profile === 'string' ? PROFILES[p.profile].points : p.profile; return isOutline(q) ? p.points.map(() => q) : q; };
// the colour of each side (null = the solid's own), or null when it is all one colour
export function tubeSides(p) { if (p.sideColors) return p.sideColors; if (p.edgeColor == null) return null; const q = PROFILES[p.profile]; return q.points.map((_, i) => (q.edge.includes(i) ? p.edgeColor : null)); }

// p: the add_solid params. Throws what is wrong; bones are checked by ops.js
export function checkTube(p) {
  if (p.kind !== 'tube') { for (const k of TUBE_FIELDS) if (p[k] != null) throw new Error(`${k} is for tube solids (this is a ${p.kind})`); return; }
  const n = p.points?.length || 0;
  if (!Array.isArray(p.points) || n < 2) throw new Error('tube.points: the path, at least 2 points (or joint refs) from root to tip');
  if (p.closed != null && typeof p.closed !== 'boolean') throw new Error('tube.closed: true joins the last point to the first (a rim, a ring)');
  if (p.closed && n < 3) throw new Error('tube.closed: a loop needs at least 3 points (do not repeat the first one at the end)');
  if (p.profile != null) {
    const names = Object.keys(PROFILES).join(', '), say = `tube.profile: ${names}, an outline [[side, front], ...] of 3 to 64 points in units of radii, or one such outline per point of the path (${n}), all with the same number of points`;
    if (typeof p.profile === 'string') { if (!PROFILES[p.profile]) throw new Error(`${say} (got '${p.profile}')`); }
    else {
      const one = isOutline(p.profile), L = one ? [p.profile] : p.profile; if (!Array.isArray(L) || !L.length || L.some((o) => !Array.isArray(o) || o.length < 3 || o.length > 64 || o.length !== L[0].length || o.some((q) => !Array.isArray(q) || q.length < 2 || q.length > 3 || !q.every(num)))) throw new Error(say);
      if (!one && L.length !== n) throw new Error(`${say}; got ${L.length} outlines`);
    }
    if (p.sides != null) throw new Error('tube: profile or sides, not both (a profile has a side per point of its outline)');
  }
  const list = Array.isArray(p.radii) ? p.radii : null;
  if (!(p.radii == null && p.profile != null && typeof p.profile !== 'string') && (!list || list.length !== n)) throw new Error(`tube.radii: one per point of the path (${n}), each a radius or [side, front]${list ? `; got ${list.length}` : ''}`);
  (list || []).forEach((r, i) => {
    const q = pair(r); if (q.some((v) => !num(v) || v < 0)) throw new Error(`tube.radii[${i}]: a radius >= 0 or [side, front] (got ${JSON.stringify(r)})`);
    if (!(q[0] > 0 && q[1] > 0) && !(q[0] === 0 && q[1] === 0 && !p.closed && (i === n - 1 || (i === 0 && n > 2)))) throw new Error(`tube.radii[${i}]: 0 is a point, and only the last or the first one can be a point${p.closed ? ' (a closed tube has no ends)' : ''}`);
  });
  if (p.closed && p.bones != null) throw new Error('tube: a closed one rides one bone (bone), it does not bend along bones');
  if (p.sides != null && !(Number.isInteger(p.sides) && p.sides >= 3 && p.sides <= 64)) throw new Error('tube.sides: an integer 3..64 (default 6)');
  if (p.rings != null && !(Number.isInteger(p.rings) && p.rings >= 1 && p.rings <= 16)) throw new Error('tube.rings: rings per stretch of the path, 1..16 (default 2)');
  if (p.tipFrom != null && !(p.tipFrom > 0 && p.tipFrom < 1)) throw new Error('tube.tipFrom: how far along tipColor starts, 0..1 (default 0.7)');
  if (p.tipFrom != null && p.tipColor == null) throw new Error('tube.tipFrom goes with tipColor');
  if (p.colors != null) { if (!Array.isArray(p.colors) || p.colors.length < 2 || p.colors.length > 12 || p.colors.some((c) => c == null)) throw new Error("tube.colors: 2 to 12 colours from root to tip, evenly spread, each shading into the next: ['#c9b48a', '#8a6f4a', '#2a1f18']"); for (const k of ['tipColor', 'edgeColor', 'sideColors']) if (p[k] != null) throw new Error(`tube: colors or ${k}, not both`); if (p.closed) throw new Error('tube.colors: a closed tube has no root and tip'); }
  if (p.closed && p.tipColor != null) throw new Error('tube.tipColor: a closed tube has no tip');
  if (p.edgeColor != null && !PROFILES[p.profile]?.edge) throw new Error(`tube.edgeColor goes with profile ${Object.keys(PROFILES).filter((k) => PROFILES[k].edge).map((k) => `'${k}'`).join(' or ')}; for an outline of your own give sideColors`);
  if (p.sideColors != null) {
    if (p.edgeColor != null) throw new Error('tube: sideColors or edgeColor, not both');
    const q = typeof p.profile === 'string' ? PROFILES[p.profile].points : p.profile, S = q ? (isOutline(q) ? q : q[0]).length : p.sides ?? 6;
    if (!Array.isArray(p.sideColors) || p.sideColors.length !== S || p.sideColors.some((c) => c != null && typeof c !== 'string')) throw new Error(`tube.sideColors: one colour per side (${S}; side i runs from point i of the outline to the next), null for the solid's own`);
  }
  if (p.front != null) { const F = frontList(p.front); if (F ? F.length !== n || !F.every(isDir) : !isDir(p.front)) throw new Error(`tube.front: [x,y,z] or an axis "x".."-z", or a list of one per point of the path (${n}) for a strap that turns with the body under it`); }
  for (const k of ['radius', 'thickness', 'sections', 'along', 'phase']) if (p[k] != null) throw new Error(`a tube takes points and radii, not ${k}`);
}

// the smooth curve through pts (centripetal Catmull-Rom: no loops, no overshoot) at u = 0 .. pts.length - 1 (closed: .. pts.length)
export function curveAt(pts, u, closed = false) {
  const N = pts.length, n = N - 1, i = closed ? Math.floor(u) : Math.min(n - 1, Math.max(0, Math.floor(u))), t = u - i, w = (j) => pts[((j % N) + N) % N], b = closed ? w(i) : pts[i], c = closed ? w(i + 1) : pts[i + 1];
  if (n === 1) return add(b, scale(sub(c, b), t));
  const a = closed ? w(i - 1) : i > 0 ? pts[i - 1] : add(b, sub(b, mirrorEnd(c, pts[i + 2], b))), d = closed ? w(i + 2) : i + 2 <= n ? pts[i + 2] : add(c, sub(c, mirrorEnd(b, pts[i - 1], c)));
  const k = (p, q) => Math.max(1e-6, Math.sqrt(len(sub(q, p)))), t0 = 0, t1 = t0 + k(a, b), t2 = t1 + k(b, c), t3 = t2 + k(c, d), x = lerp(t1, t2, t);
  const L = (p, q, p0, q0) => add(scale(p, (q0 - x) / (q0 - p0)), scale(q, (x - p0) / (q0 - p0)));
  const A1 = L(a, b, t0, t1), A2 = L(b, c, t1, t2), A3 = L(c, d, t2, t3);
  return L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2);
}
// past an end the curve goes on bending the way it did: the neighbour's turn, carried on (end = the end point)
function mirrorEnd(near, next, end) { if (!next) return near; const u = sub(near, end), v = sub(next, near), l = len(u) || 1, d = norm(u), w = norm(v), t = norm(sub(scale(d, 2 * dot(d, w)), w)); return add(end, scale(norm(add(d, t)), l)); }

// the front a tube takes when none is given: +Z, or +Y when it sets out along Z
export const tubeFront = (pts) => { const t = pts && norm(sub(pts[1], pts[0])); return t && Math.abs(t[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]; };

// where the rings go, as u along the path. A skinned tube has none AT a joint: a ring each side of it cuts the corner, so
// a bend of 40 degrees is two of 20.
export function tubeStations(p, skinned) {
  const n = p.points.length - 1, r = p.rings ?? 2, out = [0];
  if (p.closed) return Array.from({ length: Math.max(3, (n + 1) * r) }, (_, i) => (i * (n + 1)) / Math.max(3, (n + 1) * r));
  if (skinned) for (let i = 0; i < n; i++) for (let k = 0; k < r; k++) out.push(i + (k + 0.5) / r);
  else for (let i = 1; i < n * r; i++) out.push(i / r);
  out.push(n); return out;
}

// a flat outline (no holes) as triangles, for an end: [[i, j, k], ...] turning the way the outline does
function fill(q) {
  const x = (a, b, c) => (q[b][0] - q[a][0]) * (q[c][1] - q[a][1]) - (q[b][1] - q[a][1]) * (q[c][0] - q[a][0]), L = q.map((_, i) => i), out = []; let area = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; area += a[0] * b[1] - a[1] * b[0]; } const s = Math.sign(area) || 1;
  while (L.length > 3) {
    let at = -1; for (let i = 0; i < L.length && at < 0; i++) { const a = L[(i + L.length - 1) % L.length], b = L[i], c = L[(i + 1) % L.length]; if (s * x(a, b, c) <= 1e-12) continue; if (!L.some((v) => v !== a && v !== b && v !== c && s * x(a, b, v) >= 0 && s * x(b, c, v) >= 0 && s * x(c, a, v) >= 0)) at = i; }
    if (at < 0) at = 0; out.push([L[(at + L.length - 1) % L.length], L[at], L[(at + 1) % L.length]]); L.splice(at, 1);
  }
  out.push([...L]); return out;
}

// p.points already resolved to positions. -> {vertProperties, triVerts, us, n, ring, sides}
export function tubeMesh(p, skinned = false) {
  const n = p.points.length - 1, O = outlines(p), S = O ? O[0].length : p.sides ?? 6, us = tubeStations(p, skinned), R = radiiOf(p), V = [], Tr = [], loop = !!p.closed, N = p.points.length;
  const seg = (u) => { const i = loop ? Math.floor(u) % N : Math.min(n - 1, Math.floor(u)); return [i, loop ? (i + 1) % N : i + 1, u - Math.floor(u) + (loop ? 0 : Math.floor(u) - i)]; };
  const rad = (u) => { const [i, j, t] = seg(u); return [0, 1].map((k) => lerp(R[i][k], R[j][k], t)); };
  const M = us.length, C = us.map((u) => curveAt(p.points, u, loop)), T = C.map((c, i) => norm(loop ? sub(C[(i + 1) % M], C[(i + M - 1) % M]) : sub(C[Math.min(i + 1, M - 1)], C[Math.max(0, i - 1)])));
  // the frame starts at `front` and is carried along the curve without twisting; a front per point says it everywhere
  const flat = (f, t, or) => { const q = sub(f, scale(t, dot(f, t))), l = len(q); return l < 1e-4 ? or() : norm(q); }, many = frontList(p.front), one = many ? null : p.front && dirOf(p.front);
  const f0 = many ? dirOf(many[0]) : one || (Math.abs(T[0][2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]), F = [flat(f0, T[0], () => norm(cross(T[0], [1, 0, 0.01])))];
  for (let i = 1; i < M; i++) { if (many) { const [a, b, t] = seg(us[i]), A = norm(dirOf(many[a])), B = norm(dirOf(many[b])); F.push(flat(add(scale(A, 1 - t), scale(B, t)), T[i], () => F[i - 1])); } else F.push(flat(F[i - 1], T[i], () => norm(cross(T[i], [1, 0.01, 0])))); }
  if (loop && !many) { // once round, the frame comes back turned by some angle: every ring takes its share of it
    const e = flat(F[M - 1], T[0], () => F[0]), a = Math.atan2(dot(cross(e, F[0]), T[0]), dot(e, F[0])); if (Math.abs(a) > 1e-4) for (let i = 1; i < M; i++) { const w = (a * i) / M; F[i] = norm(add(scale(F[i], Math.cos(w)), scale(cross(T[i], F[i]), Math.sin(w)))); }
  }
  const ring = []; // first vertex of each ring; a point has one
  C.forEach((c, i) => {
    const f = F[i], [a, b] = rad(us[i]), s = norm(cross(f, T[i])); ring.push(V.length / 3);
    if (a < 1e-9) { V.push(...c); return; }
    if (O) { const [g, h, t] = seg(us[i]); for (let k = 0; k < S; k++) { const q = O[g][k], r = O[h][k], [x, y, z] = [0, 1, 2].map((e) => lerp(q[e] || 0, r[e] || 0, t)); V.push(...add(add(c, scale(T[i], z * b)), add(scale(s, x * a), scale(f, y * b)))); } return; }
    for (let k = 0; k < S; k++) { const w = (2 * Math.PI * k) / S; V.push(...add(c, add(scale(s, Math.sin(w) * a), scale(f, Math.cos(w) * b)))); }
  });
  const at = (v) => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]], single = (i) => (i + 1 < M ? ring[i + 1] : V.length / 3) - ring[i] === 1;
  for (let i = 0; i < (loop ? M : M - 1); i++) for (let k = 0; k < S; k++) {
    const j = (i + 1) % M, k2 = (k + 1) % S, a = ring[i] + k, b = ring[i] + k2; if (single(j)) { Tr.push(a, b, ring[j]); continue; }
    const c = ring[j] + k, d = ring[j] + k2; if (single(i)) { Tr.push(ring[i], d, c); continue; } // the shorter diagonal
    if (len(sub(at(a), at(d))) <= len(sub(at(b), at(c)))) Tr.push(a, b, d, a, d, c); else Tr.push(a, b, c, b, d, c);
  }
  if (!loop) { // the ends
    const lid = (o) => (O ? fill(O[o]) : Array.from({ length: S - 2 }, (_, k) => [0, k + 1, k + 2])), A = single(0) ? [] : lid(0), B = single(M - 1) ? [] : lid(n), r = ring.at(-1);
    for (let k = 0; k < S - 2; k++) { if (A[k]) Tr.push(ring[0] + A[k][0], ring[0] + A[k][2], ring[0] + A[k][1]); if (B[k]) Tr.push(r + B[k][0], r + B[k][1], r + B[k][2]); }
  }
  let vol = 0; for (let t = 0; t < Tr.length; t += 3) vol += dot(at(Tr[t]), cross(at(Tr[t + 1]), at(Tr[t + 2])));
  if (vol < 0) for (let t = 0; t < Tr.length; t += 3) { const q = Tr[t + 1]; Tr[t + 1] = Tr[t + 2]; Tr[t + 2] = q; }
  return { vertProperties: Float32Array.from(V), triVerts: Uint32Array.from(Tr), us, n, ring, sides: S };
}

// a point of the finished mesh -> its vertex as made here (the mesher may have reordered them): {u along the path, ring, side}
export function tubeVertex(mesh) {
  const V = mesh.vertProperties, of = []; mesh.us.forEach((u, i) => { const a = mesh.ring[i], end = i + 1 < mesh.ring.length ? mesh.ring[i + 1] : V.length / 3; for (let v = a; v < end; v++) of[v] = { u, ring: i, side: end - a === 1 ? -1 : v - a }; });
  return (x, y, z) => { let b = 0, bd = Infinity; for (let v = 0; v < of.length; v++) { const d = (V[v * 3] - x) ** 2 + (V[v * 3 + 1] - y) ** 2 + (V[v * 3 + 2] - z) ** 2; if (d < bd) { bd = d; b = v; } } return of[b]; };
}
export function tubeParam(mesh) { const at = tubeVertex(mesh); return (x, y, z) => at(x, y, z).u; }
// the side of the outline a triangle lies on, from its three vertices; -1 for an end
export function tubeSideOf(a, b, c, S) {
  if (a.ring === b.ring && b.ring === c.ring) return -1; const k = [...new Set([a, b, c].map((v) => v.side).filter((s) => s >= 0))]; if (k.length !== 2) return -1;
  const [p, q] = k; return (p + 1) % S === q ? p : (q + 1) % S === p ? q : -1;
}
// u -> [[bone index in the chain, weight], ...]: whole on its bone at the middle of it, half and half at a joint
export function tubeWeights(u, n, bones) {
  const s = (u / n) * bones - 0.5, i = Math.floor(s), t = s - i, f = t * t * (3 - 2 * t);
  if (i < 0) return [[0, 1]]; if (i >= bones - 1) return [[bones - 1, 1]];
  return f < 1e-4 ? [[i, 1]] : f > 1 - 1e-4 ? [[i + 1, 1]] : [[i, 1 - f], [i + 1, f]];
}
