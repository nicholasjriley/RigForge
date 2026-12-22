// A small mesh kit for people: vertices are rows of numbers (position, normal, template point, masks, blend-shape offsets,
// bone weights), so cutting or simplifying a mesh carries everything a vertex knows along with it.
// Columns: P 0-2, N 3-5, T 6-8 (where this point sits on the template: regions are written there), then the caller's own.
import { cross, sub, norm, dot, len } from '../math.js';

export const P = 0, N = 3, T = 6, X = 9;
export const lerpRow = (a, b, t) => { const r = new Float64Array(a.length); for (let i = 0; i < r.length; i++) r[i] = a[i] + (b[i] - a[i]) * t; return r; };
export const clean = (m) => { const map = new Map(), rows = [], tris = []; for (const t of m.tris) tris.push(t.map((i) => { let k = map.get(i); if (k == null) { map.set(i, k = rows.length); rows.push(m.rows[i]); } return k; })); return { rows, tris, tag: m.tag ? [...m.tag] : tris.map(() => 0) }; };
export const pick = (m, ok) => { const k = m.tris.map((_, i) => i).filter((i) => ok(m.tag[i], i)); return clean({ rows: m.rows, tris: k.map((i) => m.tris[i]), tag: k.map((i) => m.tag[i]) }); };

// Cut every triangle along f(row) = 0; triangles on the positive side get `bit` in their tag. Points close to the line
// are snapped onto it (no slivers). only(tag): leave other triangles alone.
export function split(m, f, bit, only = () => true) {
  const val = new Float64Array(m.rows.length), rows = m.rows.slice(), tris = [], tag = [], cut = new Map();
  const seen = new Uint8Array(m.rows.length);
  m.tris.forEach((t, k) => { if (only(m.tag[k])) for (const i of t) if (!seen[i]) { seen[i] = 1; val[i] = f(m.rows[i]); } });
  m.tris.forEach((t, k) => { // snap
    if (!only(m.tag[k])) return;
    for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3]; if (val[a] * val[b] < 0) { const u = val[a] / (val[a] - val[b]); if (u < 0.02) val[a] = 0; else if (u > 0.98) val[b] = 0; } }
  });
  const mid = (a, b) => { const key = a < b ? a * 1e6 + b : b * 1e6 + a; let i = cut.get(key); if (i == null) { const [p, q] = a < b ? [a, b] : [b, a], r = lerpRow(rows[p], rows[q], val[p] / (val[p] - val[q])); i = rows.length; rows.push(r); cut.set(key, i); } return i; };
  m.tris.forEach((t, k) => {
    const g = m.tag[k]; if (!only(g)) { tris.push(t); tag.push(g); return; }
    const s = t.map((i) => Math.sign(val[i])), pos = s.filter((x) => x > 0).length, neg = s.filter((x) => x < 0).length;
    if (!pos || !neg) { tris.push(t); tag.push(pos ? g | bit : g); return; }
    // walk the edge loop, sending each piece to its side
    const A = [], B = []; for (let e = 0; e < 3; e++) { const a = t[e], b = t[(e + 1) % 3]; if (s[e] >= 0) A.push(a); if (s[e] <= 0) B.push(a); if (s[e] * s[(e + 1) % 3] < 0) { const c = mid(a, b); A.push(c); B.push(c); } }
    for (const [poly, gg] of [[A, g | bit], [B, g]]) for (let i = 1; i + 1 < poly.length; i++) { tris.push([poly[0], poly[i], poly[i + 1]]); tag.push(gg); }
  });
  return { rows, tris, tag };
}

export function neighbours(m) { const nb = Array.from({ length: m.rows.length }, () => new Set()); for (const [a, b, c] of m.tris) { nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b); } return nb; }
// open edges as [a, b] in the winding of their triangle
export function border(m) { const e = new Map(); for (const t of m.tris) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; const r = b * 1e6 + a; if (e.has(r)) e.delete(r); else e.set(a * 1e6 + b, [a, b]); } return [...e.values()]; }
// (the template point moves along, so a line drawn on the template stays a clean line on the smoothed cloth)
export function smooth(m, times, amt = 0.5, ok = () => 1, cols = [0, 1, 2, 6, 7, 8]) { const nb = neighbours(m), w = m.rows.map(ok); for (let k = 0; k < times; k++) { const old = m.rows.map((r) => r.slice(0, 9)); m.rows.forEach((r, i) => { const s = nb[i]; if (!s.size || !w[i]) return; for (const c of cols) { let a = 0; for (const j of s) a += old[j][c]; r[c] += (a / s.size - old[i][c]) * amt * w[i]; } }); } }
export function normals(m) {
  for (const r of m.rows) r[3] = r[4] = r[5] = 0;
  for (const [a, b, c] of m.tris) { const A = m.rows[a], B = m.rows[b], C = m.rows[c], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = cross(u, v); for (const r of [A, B, C]) for (let k = 0; k < 3; k++) r[3 + k] += n[k]; }
  for (const r of m.rows) { const l = Math.hypot(r[3], r[4], r[5]); if (!(l > 1e-14)) { r[3] = r[5] = 0; r[4] = 1; continue; } r[3] /= l; r[4] /= l; r[5] /= l; }
}
export const area = (m) => m.tris.reduce((s, [a, b, c]) => { const p = m.rows[a], q = m.rows[b], r = m.rows[c]; return s + len(cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]])) / 2; }, 0);

// Hem: the open edges turn in toward the body by `t` metres, so cloth has an edge and no gap shows under it. The strip has
// its own vertices (a crisp edge).
export function hem(m, t, tag = 0) {
  const e = border(m), at = new Map(), out = new Map(), nx = new Map();
  for (const [a, b] of e) nx.set(a, b);
  const nrm = new Map(); // the strip faces along the cloth, away from it
  for (const [a, b] of e) { const p = m.rows[a], q = m.rows[b], d = norm([q[0] - p[0], q[1] - p[1], q[2] - p[2]]), n = [p[3], p[4], p[5]], o = cross(d, n); for (const i of [a, b]) { const s = nrm.get(i) || [0, 0, 0]; nrm.set(i, s.map((x, k) => x + o[k])); } }
  const make = (i) => { if (!at.has(i)) { const r = m.rows[i], n = norm(nrm.get(i)), a = Float64Array.from(r), b = Float64Array.from(r); for (let k = 0; k < 3; k++) { a[3 + k] = b[3 + k] = n[k]; b[k] = r[k] - r[3 + k] * t; } at.set(i, m.rows.push(a) - 1); out.set(i, m.rows.push(b) - 1); } };
  for (const [a, b] of e) { make(a); make(b); m.tris.push([at.get(b), at.get(a), out.get(a)], [at.get(b), out.get(a), out.get(b)]); m.tag.push(tag, tag); }
  return m;
}

// Quadric edge collapse (Garland and Heckbert) down to `budget` triangles. Tag borders and open edges are held by planes
// through them, so a hem or lip line keeps its place; weight(row) > 1 keeps more triangles there. Never folds a triangle over.
export function simplify(m, budget, weight = () => 1, hold = 1.5) {
  if (m.tris.length <= budget) return m;
  const n = m.rows.length, R = m.rows.map((r) => Float64Array.from(r)), TR = m.tris.map((t) => [...t]), tag = [...m.tag], alive = new Uint8Array(TR.length).fill(1), gone = new Uint8Array(n), ver = new Uint32Array(n);
  const Q = Array.from({ length: n }, () => new Float64Array(10)), vt = Array.from({ length: n }, () => new Set()), W = R.map(weight);
  const crs = (a, b, c) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
  const plane = (q, a, b, c, d, w) => { q[0] += a * a * w; q[1] += a * b * w; q[2] += a * c * w; q[3] += a * d * w; q[4] += b * b * w; q[5] += b * c * w; q[6] += b * d * w; q[7] += c * c * w; q[8] += c * d * w; q[9] += d * d * w; };
  const edges = new Map(), rim = new Uint8Array(n);
  const wall = (i, j, nn) => { const p = R[i], q = R[j], ed = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], el2 = dot(ed, ed), k = norm(cross(ed, nn)), d = -dot(k, p); for (const z of [i, j]) plane(Q[z], k[0], k[1], k[2], d, el2 * hold * W[z]); rim[i] = rim[j] = 1; };
  const FN = TR.map((t, k) => { for (const i of t) vt[i].add(k); const c = crs(R[t[0]], R[t[1]], R[t[2]]), l = Math.hypot(...c); if (l < 1e-14) return [0, 0, 1]; const nn = c.map((x) => x / l), d = -dot(nn, R[t[0]]); for (const i of t) plane(Q[i], nn[0], nn[1], nn[2], d, l * W[i]); return nn; });
  TR.forEach((t, k) => { for (let e = 0; e < 3; e++) { const i = t[e], j = t[(e + 1) % 3], key = Math.min(i, j) * n + Math.max(i, j), o = edges.get(key); if (o == null) edges.set(key, [k]); else o.push(k); } });
  for (const [key, ks] of edges) { const i = Math.floor(key / n), j = key % n; if (ks.length === 1) wall(i, j, FN[ks[0]]); else if (tag[ks[0]] !== tag[ks[1]]) { wall(i, j, FN[ks[0]]); } }
  const err = (q, x, y, z) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const H = [];
  const push = (e) => { let i = H.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= e[0]) break; H[i] = H[p]; i = p; } H[i] = e; };
  const pop = () => { const r = H[0], e = H.pop(); if (H.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (e[0] <= H[c][0]) break; H[i] = H[c]; i = c; } H[i] = e; } return r; };
  const q = new Float64Array(10);
  const cand = (i, j) => {
    for (let k = 0; k < 10; k++) q[k] = Q[i][k] + Q[j][k];
    const a = R[i], b = R[j], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L2 = dot(ab, ab); let e = Infinity, t = 0, p = null;
    for (const u of rim[i] && !rim[j] ? [0] : rim[j] && !rim[i] ? [1] : [0, 0.5, 1]) { const x = [a[0] + ab[0] * u, a[1] + ab[1] * u, a[2] + ab[2] * u], v = err(q, x[0], x[1], x[2]); if (v < e) { e = v; t = u; p = x; } }
    const det = q[0] * (q[4] * q[7] - q[5] * q[5]) - q[1] * (q[1] * q[7] - q[5] * q[2]) + q[2] * (q[1] * q[5] - q[4] * q[2]);
    if (rim[i] === rim[j] && Math.abs(det) > 1e-18) {
      const r = [-q[3], -q[6], -q[8]], x = [(r[0] * (q[4] * q[7] - q[5] * q[5]) - q[1] * (r[1] * q[7] - q[5] * r[2]) + q[2] * (r[1] * q[5] - q[4] * r[2])) / det, (q[0] * (r[1] * q[7] - r[2] * q[5]) - r[0] * (q[1] * q[7] - q[5] * q[2]) + q[2] * (q[1] * r[2] - r[1] * q[2])) / det, (q[0] * (q[4] * r[2] - q[5] * r[1]) - q[1] * (q[1] * r[2] - r[1] * q[2]) + r[0] * (q[1] * q[5] - q[4] * q[2])) / det];
      if (Math.hypot(x[0] - a[0] - ab[0] / 2, x[1] - a[1] - ab[1] / 2, x[2] - a[2] - ab[2] / 2) < Math.sqrt(L2)) { const v = err(q, x[0], x[1], x[2]); if (v < e) { e = v; p = x; t = Math.max(0, Math.min(1, dot([x[0] - a[0], x[1] - a[1], x[2] - a[2]], ab) / (L2 || 1))); } }
    }
    push([Math.max(0, e) + 1e-9 * L2, i, j, ver[i], ver[j], p, t]);
  };
  for (const key of edges.keys()) cand(Math.floor(key / n), key % n);
  let live = TR.length;
  while (live > budget && H.length) {
    const [, i, j, vi, vj, p, t] = pop(); if (gone[i] || gone[j] || ver[i] !== vi || ver[j] !== vj) continue;
    const ri = new Set(); let shared = 0, common = 0; for (const k of vt[i]) { for (const v of TR[k]) ri.add(v); if (TR[k].includes(j)) shared++; }
    const rj = new Set(); for (const k of vt[j]) for (const v of TR[k]) rj.add(v); for (const v of rj) if (v !== i && v !== j && ri.has(v)) common++;
    if (common !== shared || (rim[i] && rim[j] && shared === 2 && edgesInside(i, j))) continue;
    let bad = false;
    for (const [v, o] of [[i, j], [j, i]]) for (const k of vt[v]) { const tt = TR[k]; if (tt.includes(o)) continue; const A = tt.map((x) => R[x]), B = tt.map((x) => (x === v ? p : R[x])), x = crs(...A), y = crs(...B), lx = Math.hypot(...x), ly = Math.hypot(...y); if (ly < 1e-14 || dot(x, y) < 0.2 * lx * ly) { bad = true; break; } }
    if (bad) continue;
    const a = R[i], b = R[j]; for (let c = 3; c < a.length; c++) a[c] += (b[c] - a[c]) * t; a[0] = p[0]; a[1] = p[1]; a[2] = p[2];
    for (let k = 0; k < 10; k++) Q[i][k] += Q[j][k]; gone[j] = 1; ver[i]++; if (rim[j]) rim[i] = 1;
    for (const k of vt[j]) { const tt = TR[k]; if (tt.includes(i)) { alive[k] = 0; live--; for (const v of tt) if (v !== j) vt[v].delete(k); } else { TR[k] = tt.map((v) => (v === j ? i : v)); vt[i].add(k); } } vt[j].clear();
    const nb = new Set(); for (const k of vt[i]) for (const v of TR[k]) if (v !== i) nb.add(v); for (const v of nb) cand(Math.min(i, v), Math.max(i, v));
  }
  // two rim points joined by an edge that is not itself on the rim: collapsing it would pinch the region
  function edgesInside(i, j) { const g = new Set(); let c = 0; for (const k of vt[i]) if (TR[k].includes(j)) { g.add(tag[k]); c++; } return c === 2 && g.size === 1; }
  const k = TR.map((_, i) => i).filter((i) => alive[i]);
  const o = clean({ rows: R, tris: k.map((i) => TR[i]), tag: k.map((i) => tag[i]) });
  for (const r of o.rows) { const l = Math.hypot(r[3], r[4], r[5]) || 1; r[3] /= l; r[4] /= l; r[5] /= l; }
  return o;
}
