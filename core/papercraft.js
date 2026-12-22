// Papercraft: the model's outside as a few large pieces joined by folds, like a paper model kit.
//
//   1. shell   every part with real volume (whiskers, glints and mouth lines are left to the print) welded and
//              unioned into one watertight mesh, then simplified to a paper-sized triangle count (a few hundred:
//              4,000 skin triangles unfold into confetti; a paper kitten has ~300-800 faces)
//   2. labels  each paper triangle asks the FULL model what is under it (a ray along its normal, outermost hit wins:
//              the eye in front of the head skin): colour and label (eye, head, ear L ...; core/template.js)
//   3. unfold  pieces grow across shared edges, flattest fold first; a triangle that would overlap its own piece is
//              left for another edge (or starts a new piece). Pieces stay inside one body region (head, leg R, tail)
//              unless split:'none'. Tiny leftover pieces are then hung on a neighbour wherever they fit.
//   4. sheet   pieces turned world-up, one scale for all (it is a model), packed on a square sheet; every cut edge
//              gets a number on both sides and a glue tab on one; folds drawn mountain (dash-dot) / valley (dashed)
//
// Writes <doc>.papercraft.png (the model's colours, printable), _labels.png (label colours: a template for an image
// model, like the paint template's), .svg (the colours as an image + vector lines: prints sharp at any size) and .json.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import sharp from 'sharp';
import { manifold } from './build.js';
import { skyline, ATTR_WIDTH } from './uv.js';
import { labeller, REGION_OF, labelColor, featureOf } from './template.js';

const SIDED = new Set(['arm', 'hand', 'leg', 'foot', 'wing', 'ear', 'horn']);
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- 1. the shell
function weld(P, I) {
  const key = new Map(), pos = [], idx = new Uint32Array(I.length);
  for (let i = 0; i < I.length; i++) {
    const v = I[i], k = `${P[v * 3]},${P[v * 3 + 1]},${P[v * 3 + 2]}`;
    let j = key.get(k);
    if (j == null) { j = pos.length / 3; key.set(k, j); pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
    idx[i] = j;
  }
  return { P: Float32Array.from(pos), I: idx };
}
function volumeOf(P, I) {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  return v;
}
// Quadric edge collapse for paper: no flipped faces, no slivers (a long thin triangle is a strip nobody can cut or fold),
// and the mesh stays manifold (an edge whose ends share more than its two opposite corners is never collapsed).
// manifold's own simplify leaves fans of slivers and stops ~1,500 triangles short on a kitten.
// stops: face counts (any order) at which to also keep a copy of the mesh on the way down: snaps [{tris, P, I}], most
// triangles first (LODs pick the coarsest one that passes their error check: one run instead of one per try).
export function simplifyPaper(P0, I0, target, { minQuality = 0.18, stops = [] } = {}) {
  const nV = P0.length / 3, P = Float64Array.from(P0), F = Int32Array.from(I0), nF = F.length / 3, alive = new Uint8Array(nF).fill(1);
  const vf = Array.from({ length: nV }, () => new Set());
  for (let f = 0; f < nF; f++) for (let k = 0; k < 3; k++) vf[F[f * 3 + k]].add(f);
  const Q = new Float64Array(nV * 10); // symmetric 4x4: a2 ab ac ad b2 bc bd c2 cd d2
  const plane = (f) => { const a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3, u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); return l ? { n: n.map((x) => x / l), area: l / 2, d: -(n[0] * P[a] + n[1] * P[a + 1] + n[2] * P[a + 2]) / l } : null; };
  for (let f = 0; f < nF; f++) {
    const p = plane(f); if (!p) continue;
    const [a, b, c] = p.n, d = p.d, w = p.area, q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (let k = 0; k < 3; k++) { const v = F[f * 3 + k]; for (let j = 0; j < 10; j++) Q[v * 10 + j] += q[j] * w; }
  }
  const err = (q, x, y, z) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const ver = new Int32Array(nV), heap = new Heap();
  let bbDiag = 0; { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < nV; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); } bbDiag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); }
  const push = (a, b) => {
    const q = new Float64Array(10); for (let j = 0; j < 10; j++) q[j] = Q[a * 10 + j] + Q[b * 10 + j];
    let best = null;
    for (const t of [0, 0.5, 1]) { const x = P[a * 3] + (P[b * 3] - P[a * 3]) * t, y = P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * t, z = P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t, e = err(q, x, y, z); if (!best || e < best[0]) best = [e, x, y, z]; }
    // a little of the edge's length too: on flat ground every collapse is free, and the short edges should go first
    const L = Math.hypot(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]) / bbDiag;
    heap.push([Math.max(0, best[0]) + L * L * 1e-4 * bbDiag * bbDiag, a, b, ver[a], ver[b], best[1], best[2], best[3]]);
  };
  const nbrs = (v) => { const s = new Set(); for (const f of vf[v]) for (let k = 0; k < 3; k++) if (F[f * 3 + k] !== v) s.add(F[f * 3 + k]); return s; };
  for (let v = 0; v < nV; v++) for (const u of nbrs(v)) if (u > v) push(v, u);
  const quality = (p0, p1, p2) => { const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]], w = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2 + v[0] ** 2 + v[1] ** 2 + v[2] ** 2 + w[0] ** 2 + w[1] ** 2 + w[2] ** 2; return { q: s2 ? (2 * Math.sqrt(3) * Math.hypot(...n)) / s2 : 0, n }; };
  const pt = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  let faces = nF; for (let f = 0; f < nF; f++) if (!plane(f)) { /* degenerate: still counted, collapses take it */ }
  const compact = () => {
    const map = new Int32Array(nV).fill(-1), pos = [], idx = [];
    for (let f = 0; f < nF; f++) if (alive[f]) for (let k = 0; k < 3; k++) { const v = F[f * 3 + k]; if (map[v] < 0) { map[v] = pos.length / 3; pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); } idx.push(map[v]); }
    return { P: Float64Array.from(pos), I: Uint32Array.from(idx) };
  };
  const todo = [...new Set(stops)].filter((n) => n > target && n < nF).sort((a, b) => b - a), snaps = [];
  while (faces > target && heap.size) {
    const [, a, b, va, vb, x, y, z] = heap.pop();
    if (ver[a] !== va || ver[b] !== vb || !vf[a].size || !vf[b].size) continue;
    const na = nbrs(a); if (!na.has(b)) continue;
    const nbB = nbrs(b); let common = 0; for (const u of na) if (nbB.has(u)) common++;
    if (common !== 2) continue; // link condition
    // every face that survives, moved: not flipped, not a sliver (unless it already was one and gets no worse)
    const np = [x, y, z]; let ok = true;
    for (const v of [a, b]) for (const f of vf[v]) {
      const fv = [F[f * 3], F[f * 3 + 1], F[f * 3 + 2]]; if (fv.includes(a) && fv.includes(b)) continue;
      const old = quality(...fv.map(pt)), now = quality(...fv.map((w) => (w === a || w === b ? np : pt(w))));
      const dn = old.n[0] * now.n[0] + old.n[1] * now.n[1] + old.n[2] * now.n[2], ln = Math.hypot(...old.n) * Math.hypot(...now.n);
      if (ln === 0 || dn < 0.3 * ln || (now.q < minQuality && now.q < old.q)) { ok = false; break; }
    }
    if (!ok) continue;
    // collapse b into a
    for (const f of [...vf[b]]) {
      const fv = [F[f * 3], F[f * 3 + 1], F[f * 3 + 2]];
      if (fv.includes(a)) { alive[f] = 0; faces--; for (const w of fv) vf[w].delete(f); continue; }
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === b) F[f * 3 + k] = a;
      vf[a].add(f);
    }
    vf[b].clear();
    P[a * 3] = x; P[a * 3 + 1] = y; P[a * 3 + 2] = z;
    for (let j = 0; j < 10; j++) Q[a * 10 + j] += Q[b * 10 + j];
    ver[a]++; ver[b]++;
    for (const u of nbrs(a)) { ver[u]++; }
    for (const u of nbrs(a)) { push(a, u); for (const w of nbrs(u)) if (w !== a) push(u, w); }
    if (todo.length && faces <= todo[0]) { snaps.push({ tris: faces, ...compact() }); while (todo.length && faces <= todo[0]) todo.shift(); }
  }
  return { ...compact(), snaps };
}

async function shell(built, { tris, minShare, exclude = null }) {
  const W = await manifold();
  const units = [], dropped = [], open = [];
  for (const p of built.parts) {
    const { P, I } = weld(p.positions, p.indices);
    const vol = Math.abs(volumeOf(P, I));
    units.push({ name: p.name, P, I, vol });
  }
  const total = units.reduce((a, u) => a + u.vol, 0);
  const ms = [];
  for (const u of units) {
    if (u.vol < total * minShare || exclude?.(u.name)) { dropped.push(u.name); continue; }
    try {
      const mesh = new W.Mesh({ numProp: 3, vertProperties: u.P, triVerts: u.I });
      mesh.merge();
      const m = new W.Manifold(mesh);
      if (m.status && m.status() !== 'NoError' && m.status() !== 0) { open.push(u.name); m.delete(); continue; }
      ms.push(m);
    } catch { open.push(u.name); }
  }
  if (!ms.length) throw new Error('papercraft: no watertight part to unfold');
  const all = ms.length === 1 ? ms[0] : W.Manifold.union(ms);
  const bb = all.boundingBox(), diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  const mesh = all.getMesh(), np = mesh.numProp, nv = mesh.vertProperties.length / np;
  const P0 = new Float64Array(nv * 3);
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) P0[i * 3 + k] = mesh.vertProperties[i * np + k];
  const unionTris = mesh.triVerts.length / 3;
  if (all !== ms[0]) all.delete(); for (const m of ms) m.delete();
  const { P, I } = simplifyPaper(P0, mesh.triVerts, tris);
  // how far the paper strays from the model: what the probes must reach across
  let dev = 0; { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P0), 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1)); const bvh = new MeshBVH(g), q = new THREE.Vector3(), tg = { point: new THREE.Vector3(), distance: 0 }; for (let i = 0; i < P.length; i += 3) { q.set(P[i], P[i + 1], P[i + 2]); bvh.closestPointToPoint(q, tg); dev = Math.max(dev, tg.distance); } }
  return { P, I, tol: dev, diag, dropped, open, unionTris, rawTris: built.parts.reduce((a, p) => a + p.indices.length / 3, 0) };
}

// ---------------------------------------------------------------- 2. what each paper point shows
function fullModel(built) {
  let nv = 0, ni = 0;
  for (const p of built.parts) { nv += p.positions.length / 3; ni += p.indices.length; }
  const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), part = new Uint16Array(nv), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  built.parts.forEach((p, pi) => {
    const n = p.positions.length / 3;
    pos.set(p.positions, ov * 3);
    if (p.colors) col.set(p.colors.subarray(0, n * 3), ov * 3); else col.fill(0.7, ov * 3, (ov + n) * 3);
    part.fill(pi, ov, ov + n);
    for (let i = 0; i < p.indices.length; i++) idx[oi + i] = p.indices[i] + ov;
    ov += n; oi += p.indices.length;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const bvh = new MeshBVH(g); // (reorders the index, not the vertices: a hit's face.a/b/c index pos/col/part)
  return { bvh, pos, col, part, idx: g.index.array };
}
function prober(built, F, reach) {
  const LB = labeller(built), ray = new THREE.Ray(), o = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3(), tgt = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const cell = reach * 4, ctxs = new Map();
  const ctxAt = (pi, p) => {
    const k = `${pi}|${Math.floor(p[0] / cell)}|${Math.floor(p[1] / cell)}|${Math.floor(p[2] / cell)}`;
    let c = ctxs.get(k);
    if (!c) { const lo = [0, 1, 2].map((i) => Math.floor(p[i] / cell) * cell), hi = lo.map((x) => x + cell); c = LB.prep(pi, lo, hi); ctxs.set(k, c); }
    return c;
  };
  // p: point on the paper surface, n: its outward normal. -> {rgb [0..1]x3, label, side} of what is seen there
  const probe = (p, n, wantLabel = true) => {
    o.set(p[0] + n[0] * reach, p[1] + n[1] * reach, p[2] + n[2] * reach); d.set(-n[0], -n[1], -n[2]);
    ray.set(o, d);
    const hits = F.bvh.raycast(ray, THREE.DoubleSide).filter((h) => h.distance <= reach * 2).sort((a, b) => a.distance - b.distance);
    let a, b, c, hp;
    if (hits.length) { const h = hits[0]; a = h.face.a; b = h.face.b; c = h.face.c; hp = h.point; }
    else { q.set(p[0], p[1], p[2]); F.bvh.closestPointToPoint(q, tgt); a = F.idx[tgt.faceIndex * 3]; b = F.idx[tgt.faceIndex * 3 + 1]; c = F.idx[tgt.faceIndex * 3 + 2]; hp = tgt.point; }
    // barycentric of the hit in its triangle -> interpolated vertex colour
    const P = F.pos, v0 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], v1 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]], v2 = [hp.x - P[a * 3], hp.y - P[a * 3 + 1], hp.z - P[a * 3 + 2]];
    const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1), den = d00 * d11 - d01 * d01 || 1;
    let wb = (d11 * d20 - d01 * d21) / den, wc = (d00 * d21 - d01 * d20) / den;
    wb = Math.max(0, Math.min(1, wb)); wc = Math.max(0, Math.min(1 - wb, wc)); const wa = 1 - wb - wc;
    const rgb = [0, 1, 2].map((k) => F.col[a * 3 + k] * wa + F.col[b * 3 + k] * wb + F.col[c * 3 + k] * wc);
    if (!wantLabel) return { rgb };
    const pi = F.part[a], wp = [hp.x, hp.y, hp.z], L = LB.at(ctxAt(pi, wp), wp);
    return { rgb, label: L[0], side: L[1] };
  };
  return { probe, names: LB.names };
}

// ---------------------------------------------------------------- 3. unfold
class Heap { // min-heap of [cost, ...]
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i) { const j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; [a[i], a[j]] = [a[j], a[i]]; i = j; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } } return top; }
  get size() { return this.a.length; }
}
// 2D triangles overlap? (separating axes; both shrunk a hair toward their centres so shared edges and corners don't count)
function shrink(t, f = 1e-4) { const cx = (t[0] + t[2] + t[4]) / 3, cy = (t[1] + t[3] + t[5]) / 3; return t.map((v, i) => v + ((i & 1 ? cy : cx) - v) * f); }
function overlap(A, B) {
  for (const T of [A, B]) for (let e = 0; e < 3; e++) {
    const x0 = T[e * 2], y0 = T[e * 2 + 1], x1 = T[((e + 1) % 3) * 2], y1 = T[((e + 1) % 3) * 2 + 1], nx = y0 - y1, ny = x1 - x0;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < 3; k++) { const pa = A[k * 2] * nx + A[k * 2 + 1] * ny, pb = B[k * 2] * nx + B[k * 2 + 1] * ny; a0 = Math.min(a0, pa); a1 = Math.max(a1, pa); b0 = Math.min(b0, pb); b1 = Math.max(b1, pb); }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
class Grid { // 2D triangles (and tab quads as two triangles) by cell, for the overlap test
  constructor(h) { this.h = h; this.m = new Map(); }
  cells(t, fn) { const h = this.h; const x0 = Math.floor(Math.min(t[0], t[2], t[4]) / h), x1 = Math.floor(Math.max(t[0], t[2], t[4]) / h), y0 = Math.floor(Math.min(t[1], t[3], t[5]) / h), y1 = Math.floor(Math.max(t[1], t[3], t[5]) / h); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) fn(`${x},${y}`); }
  add(t) { const s = shrink(t); this.cells(s, (k) => { let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(s); }); }
  hits(t) { const s = shrink(t); let hit = false; const seen = new Set(); this.cells(s, (k) => { if (hit) return; for (const u of this.m.get(k) || []) { if (seen.has(u)) continue; seen.add(u); if (overlap(s, u)) { hit = true; return; } } }); return hit; }
}

// grow: 'flat' = flattest fold first (fewest, biggest paper pieces); 'round' = outward in rings from the seed, folds
// only nudging the order (compact, disc-like pieces centred on their seed: a face in the middle of the head piece)
function unfold(P, I, region, { split, grow: growMode = 'flat' }) {
  const nT = I.length / 3, V = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a);
  const normal = new Float64Array(nT * 3), area = new Float64Array(nT);
  for (let t = 0; t < nT; t++) { const c = cross(sub(V(I[t * 3 + 1]), V(I[t * 3])), sub(V(I[t * 3 + 2]), V(I[t * 3]))), l = len(c); area[t] = l / 2; if (l > 0) for (let k = 0; k < 3; k++) normal[t * 3 + k] = c[k] / l; }
  // edges: (a,b) -> triangles; nb[t*3+k] = the triangle across edge k (I[t*3+k] -> I[t*3+(k+1)%3]), -1 = none
  const em = new Map(), key = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) { const kk = key(I[t * 3 + k], I[t * 3 + (k + 1) % 3]); let l = em.get(kk); if (!l) em.set(kk, (l = [])); l.push(t * 3 + k); }
  const nb = new Int32Array(nT * 3).fill(-1);
  for (const l of em.values()) if (l.length === 2) { nb[l[0]] = Math.floor(l[1] / 3); nb[l[1]] = Math.floor(l[0] / 3); }
  const dihedral = (t, u) => Math.acos(Math.max(-1, Math.min(1, normal[t * 3] * normal[u * 3] + normal[t * 3 + 1] * normal[u * 3 + 1] + normal[t * 3 + 2] * normal[u * 3 + 2])));
  let elen = 0; for (let t = 0; t < nT; t++) elen += len(sub(V(I[t * 3 + 1]), V(I[t * 3]))); elen /= nT || 1;
  const piece = new Int32Array(nT).fill(-1), xy = new Float64Array(nT * 6), pieces = [];
  const corners = (t) => [xy[t * 6], xy[t * 6 + 1], xy[t * 6 + 2], xy[t * 6 + 3], xy[t * 6 + 4], xy[t * 6 + 5]];
  // the 2D corners of u when unfolded across its edge with t (t already placed)
  const across = (t, k, u) => {
    const a = I[t * 3 + k], b = I[t * 3 + (k + 1) % 3];
    const A = [xy[t * 6 + k * 2], xy[t * 6 + k * 2 + 1]], B = [xy[t * 6 + ((k + 1) % 3) * 2], xy[t * 6 + ((k + 1) % 3) * 2 + 1]];
    const ka = [0, 1, 2].find((j) => I[u * 3 + j] === a), kb = [0, 1, 2].find((j) => I[u * 3 + j] === b), kc = 3 - ka - kb, c = I[u * 3 + kc];
    const la = len(sub(V(c), V(a))), lb = len(sub(V(c), V(b))), dx = B[0] - A[0], dy = B[1] - A[1], d = Math.hypot(dx, dy) || 1e-12;
    const ux = dx / d, uy = dy / d, x = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - x * x));
    // t's third corner is on the left of a->b (counter-clockwise); u's goes on the right
    const C = [A[0] + ux * x + uy * h, A[1] + uy * x - ux * h], out = new Array(6);
    out[ka * 2] = A[0]; out[ka * 2 + 1] = A[1]; out[kb * 2] = B[0]; out[kb * 2 + 1] = B[1]; out[kc * 2] = C[0]; out[kc * 2 + 1] = C[1];
    return out;
  };
  const sameRegion = (t, u) => split === 'none' || region[t] === region[u];
  const cen = (t) => [0, 1, 2].map((k) => (P[I[t * 3] * 3 + k] + P[I[t * 3 + 1] * 3 + k] + P[I[t * 3 + 2] * 3 + k]) / 3);
  const grow = (seed, pid) => {
    const sc = cen(seed);
    const p0 = V(I[seed * 3]), p1 = V(I[seed * 3 + 1]), p2 = V(I[seed * 3 + 2]), e01 = len(sub(p1, p0)), l02 = len(sub(p2, p0)), l12 = len(sub(p2, p1));
    const x = (l02 * l02 - l12 * l12 + e01 * e01) / (2 * e01), h = Math.sqrt(Math.max(0, l02 * l02 - x * x));
    xy.set([0, 0, e01, 0, x, h], seed * 6); piece[seed] = pid;
    const grid = new Grid(elen * 1.5), tris = [seed]; grid.add(corners(seed));
    const heap = new Heap(), pushEdges = (t) => { for (let k = 0; k < 3; k++) { const u = nb[t * 3 + k]; if (u >= 0 && piece[u] < 0 && sameRegion(t, u)) heap.push([(growMode === 'round' ? len(sub(cen(u), sc)) / elen + 0.5 * dihedral(t, u) : dihedral(t, u)) - 1e-3 * len(sub(V(I[t * 3 + k]), V(I[t * 3 + (k + 1) % 3]))) / elen, t, k, u]); } };
    pushEdges(seed);
    while (heap.size) {
      const [, t, k, u] = heap.pop();
      if (piece[u] >= 0) continue;
      const c = across(t, k, u);
      if (grid.hits(c)) continue;
      xy.set(c, u * 6); piece[u] = pid; tris.push(u); grid.add(c); pushEdges(u);
    }
    return { id: pid, tris, grid };
  };
  // seeds: big triangles facing the front (+z) first, so a head piece grows out from the face and the face sits flat
  // in the middle of it (texture maps are laid out that way: the part you look at least distorted)
  const score = (t) => area[t] * (1 + 3 * Math.max(0, normal[t * 3 + 2]));
  const order = [...Array(nT).keys()].filter((t) => area[t] > 0).sort((a, b) => score(b) - score(a));
  for (const t of order) if (piece[t] < 0) pieces.push(grow(t, pieces.length));
  // hang the small pieces on a neighbour where they fit (rigidly: turned and moved so the shared edge matches)
  const big = Math.max(4, Math.round(nT * 0.01));
  let merged = 0;
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    for (const sp of [...pieces].filter((p) => p.tris.length && p.tris.length <= big).sort((a, b) => a.tris.length - b.tris.length)) {
      let done = false;
      for (const prefer of [true, false]) {
        for (const t of sp.tris) {
          for (let k = 0; k < 3 && !done; k++) {
            const u = nb[t * 3 + k]; if (u < 0 || piece[u] === sp.id) continue;
            if (prefer && !sameRegion(t, u)) continue;
            const tp = pieces[piece[u]]; if (!tp.tris.length) continue;
            // where t's edge would go when unfolded off u, vs where it is now
            const ku = [0, 1, 2].find((j) => I[u * 3 + j] === I[t * 3 + (k + 1) % 3]);
            const want = across(u, ku, t);
            const A0 = [xy[t * 6 + k * 2], xy[t * 6 + k * 2 + 1]], B0 = [xy[t * 6 + ((k + 1) % 3) * 2], xy[t * 6 + ((k + 1) % 3) * 2 + 1]];
            const A1 = [want[k * 2], want[k * 2 + 1]], B1 = [want[((k + 1) % 3) * 2], want[((k + 1) % 3) * 2 + 1]];
            const ang = Math.atan2(B1[1] - A1[1], B1[0] - A1[0]) - Math.atan2(B0[1] - A0[1], B0[0] - A0[0]), cs = Math.cos(ang), sn = Math.sin(ang);
            const move = (x, y) => [A1[0] + (x - A0[0]) * cs - (y - A0[1]) * sn, A1[1] + (x - A0[0]) * sn + (y - A0[1]) * cs];
            const moved = sp.tris.map((s) => { const c = corners(s), o = []; for (let j = 0; j < 3; j++) o.push(...move(c[j * 2], c[j * 2 + 1])); return o; });
            if (moved.some((c) => tp.grid.hits(c))) continue;
            sp.tris.forEach((s, i) => { xy.set(moved[i], s * 6); piece[s] = tp.id; tp.tris.push(s); tp.grid.add(moved[i]); });
            sp.tris = []; done = true; merged++; any = true;
          }
          if (done) break;
        }
        if (done) break;
      }
    }
    if (!any) break;
  }
  const live = pieces.filter((p) => p.tris.length);
  return { nT, normal, area, nb, piece, xy, pieces: live, merged, elen, corners, dihedral };
}

// ---------------------------------------------------------------- 4. the sheet
// The paper layout: shell, labels, unfold, each piece turned world-up and named. Shared by the sheet and by
// paperAtlas (the same pieces as a texture atlas for the full model).
// features (the texture atlas): eyes, eyelids, brows and mouths, and noses under a tenth of the model across, stay out
// of the shell. A coarse paper shell can't follow a bulging eye: its triangles projected onto overlapping paper planes
// and the eyes came out in shards. Left out, each gets a chart of its own (paperAtlas), seen from where it is seen.
export const FACE_FEATURES = ['eye', 'eyelid', 'brow', 'mouth', 'nose'];
export async function layoutPaper(built, { tris = 600, split = 'region', minShare = 0.002, grow = 'flat', features = false } = {}) {
  const t0 = Date.now();
  let exclude = null;
  if (features) {
    const box = (P) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); } return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); };
    const md = box(Float32Array.from(built.parts.flatMap((p) => [...p.positions]))), size = new Map(built.parts.map((p) => [p.name, box(p.positions)]));
    exclude = (n) => { const f = featureOf(n); return FACE_FEATURES.includes(f) && (f !== 'nose' || size.get(n) < md * 0.1); };
  }
  const sh = await shell(built, { tris, minShare, exclude });
  const { P, I } = sh, nT = I.length / 3;
  const F = fullModel(built), reach = Math.max(sh.tol * 3, sh.diag * 0.01), pr = prober(built, F, reach);
  // label per paper triangle: four samples, the commonest wins; region = the feature's region (eye -> head)
  const triLab = new Int32Array(nT), triSide = new Uint8Array(nT), region = new Array(nT);
  const nrm = (t) => { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map((x) => x / l); };
  for (let t = 0; t < nT; t++) {
    const n = nrm(t), votes = new Map();
    for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) {
      const p = [0, 1, 2].map((k) => w[0] * P[I[t * 3] * 3 + k] + w[1] * P[I[t * 3 + 1] * 3 + k] + w[2] * P[I[t * 3 + 2] * 3 + k]);
      const r = pr.probe(p, n), key = r.label * 4 + r.side; votes.set(key, (votes.get(key) || 0) + 1);
    }
    const k = [...votes].sort((a, b) => b[1] - a[1])[0][0];
    triLab[t] = k >> 2; triSide[t] = k & 3;
    const name = pr.names[triLab[t]];
    // (a feature joins its region with no side: eye L is head, not 'head L', or the face falls apart into pieces)
    // only paired limbs split by side (a cheek.L must not cut the head in two)
    region[t] = REGION_OF[name] || (SIDED.has(name) ? `${name}${['', ' L', ' R', ''][triSide[t]]}` : name);
  }
  const U = unfold(P, I, region, { split, grow });
  const { xy, piece, nb } = U;
  // turn each piece world-up: the area-weighted 2D image of the world's up direction, projected into each triangle
  const pieces = U.pieces.map((pc) => {
    let ux = 0, uy = 0, A = 0;
    for (const t of pc.tris) {
      const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2], n = nrm(t);
      const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      const up = [-n[1] * n[0], 1 - n[1] * n[1], -n[1] * n[2]]; // world up in the triangle's plane
      const d11 = e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2], d12 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2], d22 = e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2];
      const r1 = up[0] * e1[0] + up[1] * e1[1] + up[2] * e1[2], r2 = up[0] * e2[0] + up[1] * e2[1] + up[2] * e2[2], den = d11 * d22 - d12 * d12 || 1;
      const al = (r1 * d22 - r2 * d12) / den, be = (r2 * d11 - r1 * d12) / den, x = xy.subarray(t * 6, t * 6 + 6);
      ux += (al * (x[2] - x[0]) + be * (x[4] - x[0])) * U.area[t]; uy += (al * (x[3] - x[1]) + be * (x[5] - x[1])) * U.area[t]; A += U.area[t];
    }
    let ang;
    if (Math.hypot(ux, uy) > A * 0.15) ang = Math.PI / 2 - Math.atan2(uy, ux);
    else { // a cap (top of the head, a sole): the turn with the smallest box
      let bestA = Infinity; ang = 0;
      for (let d = 0; d < 180; d += 3) { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const t of pc.tris) for (let j = 0; j < 3; j++) { const x = xy[t * 6 + j * 2], y = xy[t * 6 + j * 2 + 1], X = x * c - y * s, Y = x * s + y * c; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } if ((x1 - x0) * (y1 - y0) < bestA) { bestA = (x1 - x0) * (y1 - y0); ang = r; } }
    }
    const c = Math.cos(ang), s = Math.sin(ang);
    for (const t of pc.tris) for (let j = 0; j < 3; j++) { const x = xy[t * 6 + j * 2], y = xy[t * 6 + j * 2 + 1]; xy[t * 6 + j * 2] = x * c - y * s; xy[t * 6 + j * 2 + 1] = x * s + y * c; }
    // name: its main region
    const by = new Map(); for (const t of pc.tris) by.set(region[t], (by.get(region[t]) || 0) + U.area[t]);
    const main = [...by].sort((a, b) => b[1] - a[1]);
    return { id: pc.id, tris: pc.tris, region: main[0][0], regions: main.map(([r]) => r), area: A };
  });
  // names: the region, numbered when there are several
  const named = new Map();
  const titles = pieces.map((pc) => { const k = (named.get(pc.region) || 0) + 1; named.set(pc.region, k); return { pc, k }; });
  for (const { pc, k } of titles) pc.name = named.get(pc.region) > 1 ? `${pc.region} ${k}` : pc.region;
  return { t0, sh, P, I, nT, F, pr, reach, triLab, triSide, region, U, pieces, nrm };
}

export async function makePapercraft(built, { size = 2048, tris = 600, split = 'region', minShare = 0.002, tabs = true, numbers = true } = {}) {
  const LP = await layoutPaper(built, { tris, split, minShare });
  const { t0, sh, P, I, nT, pr, triLab, U, pieces, nrm } = LP;
  const { xy, piece, nb } = U;
  // edges: folds (both triangles in one piece, the shared edge in the same place) and cuts (numbered, tab on one side)
  const near2 = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by) < U.elen * 1e-6;
  const folds = [], cuts = [], seen = new Set();
  let cutNo = 0;
  for (let t = 0; t < nT; t++) {
    if (piece[t] < 0) continue;
    for (let k = 0; k < 3; k++) {
      const u = nb[t * 3 + k], a = I[t * 3 + k], b = I[t * 3 + (k + 1) % 3], ek = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(ek)) continue; seen.add(ek);
      const A = [xy[t * 6 + k * 2], xy[t * 6 + k * 2 + 1]], B = [xy[t * 6 + ((k + 1) % 3) * 2], xy[t * 6 + ((k + 1) % 3) * 2 + 1]];
      if (u < 0 || piece[u] < 0) { cuts.push({ t, k, A, B, open: true }); continue; }
      const ku = [0, 1, 2].find((j) => I[u * 3 + j] === b), A2 = [xy[u * 6 + ku * 2], xy[u * 6 + ku * 2 + 1]], B2 = [xy[u * 6 + ((ku + 1) % 3) * 2], xy[u * 6 + ((ku + 1) % 3) * 2 + 1]];
      if (piece[u] === piece[t] && near2(A[0], A[1], B2[0], B2[1]) && near2(B[0], B[1], A2[0], A2[1])) { // (u runs the edge b -> a)
        // mountain if u bends away behind t's face (a convex edge seen from the printed side)
        const c = I[u * 3 + (ku + 2) % 3], n = nrm(t), d = (P[c * 3] - P[a * 3]) * n[0] + (P[c * 3 + 1] - P[a * 3 + 1]) * n[1] + (P[c * 3 + 2] - P[a * 3 + 2]) * n[2];
        folds.push(d < 0);
      } else { cutNo++; cuts.push({ t, k, A, B, no: cutNo, tab: true }, { t: u, k: ku, A: A2, B: B2, no: cutNo }); }
    }
  }
  // glue tabs: a trapezoid outside the edge, shortened or dropped where it would cover the piece or another tab
  const grids = new Map(pieces.map((pc) => { const g = new Grid(U.elen * 1.5); for (const t of pc.tris) g.add(U.corners(t)); return [pc.id, g]; }));
  let tabCount = 0;
  if (tabs) for (const c of cuts) {
    if (!c.tab) continue;
    const g = grids.get(piece[c.t]), dx = c.B[0] - c.A[0], dy = c.B[1] - c.A[1], L = Math.hypot(dx, dy); if (L < 1e-9) continue;
    const ox = dy / L, oy = -dx / L; // outward: right of a->b (the triangle is on the left)
    for (const h of [Math.min(0.3 * L, U.elen * 0.35), Math.min(0.15 * L, U.elen * 0.2)]) {
      const ins = Math.min(h, 0.3 * L), q = [c.A, c.B, [c.B[0] - (dx / L) * ins + ox * h, c.B[1] - (dy / L) * ins + oy * h], [c.A[0] + (dx / L) * ins + ox * h, c.A[1] + (dy / L) * ins + oy * h]];
      const t1 = [...q[0], ...q[1], ...q[2]], t2 = [...q[0], ...q[2], ...q[3]];
      if (g.hits(t1) || g.hits(t2)) continue;
      g.add(t1); g.add(t2); c.quad = q; tabCount++; break;
    }
  }
  // pack: one scale for every piece, upright, on an S x S sheet
  const S = size, pad = Math.max(6, Math.round(S / 200));
  const box = pieces.map((pc) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    for (const t of pc.tris) for (let j = 0; j < 3; j++) add(xy[t * 6 + j * 2], xy[t * 6 + j * 2 + 1]);
    for (const c of cuts) if (c.quad && piece[c.t] === pc.id) for (const q of c.quad) add(q[0], q[1]);
    return { x0, x1, y0, y1 };
  });
  const fits = (s) => skyline(box.map((b) => ({ w: Math.ceil((b.x1 - b.x0) * s) + pad * 2, h: Math.ceil((b.y1 - b.y0) * s) + pad * 2 })), S, { noTurn: true });
  let lo = 0, hi = (S - pad * 2) / Math.max(...box.map((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0))), place = null;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2, r = fits(mid); if (r) { lo = mid; place = r; } else hi = mid; }
  const s = lo;
  if (!place) throw new Error('papercraft: the pieces do not fit on the sheet');
  // sheet coordinates: x right, y DOWN (math y up -> image rows)
  const toPx = (pi, x, y) => { const b = box[pi], [px, py] = place[pi]; return [px + pad + (x - b.x0) * s, py + pad + (b.y1 - y) * s]; };
  const pidx = new Map(pieces.map((pc, i) => [pc.id, i]));
  // raster: what the full model shows at each paper pixel (one probe per 2x2 block on big sheets)
  const look = new Uint8Array(S * S * 3).fill(255), labs = new Uint8Array(S * S * 3).fill(255), owner = new Int32Array(S * S).fill(-1);
  const step = S > 1024 ? 2 : 1, colOf = new Proxy([], { get: (a, i) => (typeof i === 'string' && /^\d+$/.test(i) ? (a[i] ||= hex(labelColor(pr.names[i]))) : a[i]) });
  for (const pc of pieces) {
    const pi = pidx.get(pc.id);
    for (const t of pc.tris) {
      const c2 = [0, 1, 2].map((j) => toPx(pi, xy[t * 6 + j * 2], xy[t * 6 + j * 2 + 1])), n = nrm(t);
      const d = (c2[1][0] - c2[0][0]) * (c2[2][1] - c2[0][1]) - (c2[2][0] - c2[0][0]) * (c2[1][1] - c2[0][1]); if (Math.abs(d) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(c2[0][0], c2[1][0], c2[2][0]) / step) * step), x1 = Math.min(S - 1, Math.ceil(Math.max(c2[0][0], c2[1][0], c2[2][0])));
      const y0 = Math.max(0, Math.floor(Math.min(c2[0][1], c2[1][1], c2[2][1]) / step) * step), y1 = Math.min(S - 1, Math.ceil(Math.max(c2[0][1], c2[1][1], c2[2][1])));
      for (let py = y0; py <= y1; py += step) for (let px = x0; px <= x1; px += step) {
        const cx = px + step / 2, cy = py + step / 2;
        const w1 = ((cx - c2[0][0]) * (c2[2][1] - c2[0][1]) - (c2[2][0] - c2[0][0]) * (cy - c2[0][1])) / d, w2 = ((c2[1][0] - c2[0][0]) * (cy - c2[0][1]) - (cx - c2[0][0]) * (c2[1][1] - c2[0][1])) / d, w0 = 1 - w1 - w2;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
        const wp = [0, 1, 2].map((k) => w0 * P[I[t * 3] * 3 + k] + w1 * P[I[t * 3 + 1] * 3 + k] + w2 * P[I[t * 3 + 2] * 3 + k]);
        const r = pr.probe(wp, n), lc = colOf[r.label];
        for (let yy = py; yy < Math.min(S, py + step); yy++) for (let xx = px; xx < Math.min(S, px + step); xx++) {
          const o = yy * S + xx; if (owner[o] >= 0 && step > 1 && owner[o] !== t) continue;
          owner[o] = t;
          for (let k = 0; k < 3; k++) { look[o * 3 + k] = Math.round(Math.min(1, Math.max(0, r.rgb[k])) * 255); labs[o * 3 + k] = lc[k]; }
        }
      }
    }
  }
  // lines, tabs, numbers, names: one SVG layer over either raster
  const f = (v) => v.toFixed(1), lw = Math.max(1.2, S / 1000);
  const svg = [];
  for (const c of cuts) if (c.quad) { const q = c.quad.map(([x, y]) => toPx(pidx.get(piece[c.t]), x, y)); svg.push(`<polygon points="${q.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="#e8e8e8" stroke="#000" stroke-width="${f(lw)}"/>`); }
  // folds: dashed = valley (fold away from you), dash-dot = mountain; flatter than 3 degrees isn't drawn
  const foldLines = [];
  const seen2 = new Set();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const u = nb[t * 3 + k]; if (u < 0 || piece[u] !== piece[t] || piece[t] < 0) continue;
    const a = I[t * 3 + k], b = I[t * 3 + (k + 1) % 3], ek = a < b ? `${a},${b}` : `${b},${a}`; if (seen2.has(ek)) continue; seen2.add(ek);
    const ku = [0, 1, 2].find((j) => I[u * 3 + j] === b);
    const A = [xy[t * 6 + k * 2], xy[t * 6 + k * 2 + 1]], B = [xy[t * 6 + ((k + 1) % 3) * 2], xy[t * 6 + ((k + 1) % 3) * 2 + 1]], A2 = [xy[u * 6 + ku * 2], xy[u * 6 + ku * 2 + 1]], B2 = [xy[u * 6 + ((ku + 1) % 3) * 2], xy[u * 6 + ((ku + 1) % 3) * 2 + 1]];
    if (!(near2(A[0], A[1], B2[0], B2[1]) && near2(B[0], B[1], A2[0], A2[1]))) continue;
    const deg = (U.dihedral(t, u) * 180) / Math.PI; if (deg < 3) continue;
    const c = I[u * 3 + (ku + 2) % 3], n = nrm(t), dd = (P[c * 3] - P[a * 3]) * n[0] + (P[c * 3 + 1] - P[a * 3 + 1]) * n[1] + (P[c * 3 + 2] - P[a * 3 + 2]) * n[2];
    const pi = pidx.get(piece[t]), p1 = toPx(pi, ...A), p2 = toPx(pi, ...B);
    foldLines.push(`<line x1="${f(p1[0])}" y1="${f(p1[1])}" x2="${f(p2[0])}" y2="${f(p2[1])}" stroke="#333" stroke-opacity="0.75" stroke-width="${f(lw * 0.7)}" stroke-dasharray="${dd < 0 ? `${f(lw * 6)},${f(lw * 2.5)},${f(lw)},${f(lw * 2.5)}` : `${f(lw * 4)},${f(lw * 3)}`}"/>`);
  }
  svg.push(...foldLines);
  for (const c of cuts) { const pi = pidx.get(piece[c.t]), p1 = toPx(pi, ...c.A), p2 = toPx(pi, ...c.B); svg.push(`<line x1="${f(p1[0])}" y1="${f(p1[1])}" x2="${f(p2[0])}" y2="${f(p2[1])}" stroke="#000" stroke-width="${f(lw * 1.4)}" stroke-linecap="round"/>`); }
  if (numbers) for (const c of cuts) {
    if (!c.no) continue;
    const pi = pidx.get(piece[c.t]), p1 = toPx(pi, ...c.A), p2 = toPx(pi, ...c.B), L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const fs0 = Math.max(7, Math.min(S / 90, L * 0.45)); if (L < fs0 * 1.2) continue;
    // inside the triangle: the left of a->b in math coords is the right of it on the sheet (y flipped)
    const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2, ix = (p2[1] - p1[1]) / L, iy = -(p2[0] - p1[0]) / L;
    svg.push(`<text x="${f(mx - ix * fs0 * 0.75)}" y="${f(my - iy * fs0 * 0.75 + fs0 * 0.35)}" font-size="${f(fs0)}" text-anchor="middle" class="n">${c.no}</text>`);
  }
  // piece names, over the piece's largest triangle
  for (const pc of pieces) {
    const name = pc.name;
    const pi = pidx.get(pc.id), t = pc.tris.reduce((a, b) => (U.area[b] > U.area[a] ? b : a));
    const c = toPx(pi, (xy[t * 6] + xy[t * 6 + 2] + xy[t * 6 + 4]) / 3, (xy[t * 6 + 1] + xy[t * 6 + 3] + xy[t * 6 + 5]) / 3);
    const b = box[pi], w = (b.x1 - b.x0) * s, fs0 = Math.max(10, Math.min(S / 45, (w / Math.max(4, name.length)) * 1.6));
    svg.push(`<text x="${f(c[0])}" y="${f(c[1] + fs0 * 0.35)}" font-size="${f(fs0)}" text-anchor="middle" class="t">${esc(name)}</text>`);
  }
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><style>text{font-family:Arial,Helvetica,sans-serif;font-weight:bold;paint-order:stroke}.t{fill:#000;stroke:#fff;stroke-width:3px}.n{fill:#000;stroke:#fff;stroke-width:2px}</style>${svg.join('')}</svg>`;
  const used = pr.names.map(() => 0); for (let t = 0; t < nT; t++) if (piece[t] >= 0) used[triLab[t]] += U.area[t];
  const tot = used.reduce((a, b) => a + b, 0) || 1;
  const legend = pr.names.map((n, i) => ({ label: n, color: labelColor(n), share: Math.round((used[i] / tot) * 1000) / 1000 })).filter((l) => l.share > 0).sort((a, b) => b.share - a.share);
  const bb = [0, 1, 2].map((k) => { let a = Infinity, b2 = -Infinity; for (let i = k; i < P.length; i += 3) { a = Math.min(a, P[i]); b2 = Math.max(b2, P[i]); } return b2 - a; });
  const stats = {
    tris: nT, sourceTris: sh.rawTris, pieces: pieces.length, folds: foldLines.length, cuts: cutNo, open: cuts.filter((c) => c.open).length, tabs: tabCount, merged: U.merged,
    largestPiece: Math.round((Math.max(...pieces.map((p) => p.area)) / pieces.reduce((a, p) => a + p.area, 0)) * 1000) / 1000,
    pxPerMetre: Math.round(s), dropped: sh.dropped, notWatertight: sh.open, ms: Date.now() - t0,
    // printed so the sheet is 19 cm wide (A4 with margins), the model's height and width in cm
    printed19cm: { heightCm: Math.round(((bb[1] * s) / S) * 19 * 10) / 10, widthCm: Math.round(((Math.max(bb[0], bb[2]) * s) / S) * 19 * 10) / 10 },
  };
  return { size: S, look, labs, overlay, legend, stats, pieces: pieces.map((pc) => ({ name: pc.name, tris: pc.tris.length, regions: pc.regions, rect: (() => { const pi = pidx.get(pc.id), b = box[pi]; return [place[pi][0], place[pi][1], Math.ceil((b.x1 - b.x0) * s) + pad * 2, Math.ceil((b.y1 - b.y0) * s) + pad * 2]; })() })) };
}

export async function writePapercraft(forge, { outDir, ...o }) {
  const built = await forge.build();
  const R = await makePapercraft(built, o);
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `${forge.name}.papercraft`), S = R.size;
  const raw = (px) => sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: S, height: S, channels: 3 } });
  const files = { sheet: `${base}.png`, labels: `${base}_labels.png`, svg: `${base}.svg`, json: `${base}.json` };
  const ov = Buffer.from(R.overlay);
  await raw(R.look).composite([{ input: ov }]).png().toFile(files.sheet);
  await raw(R.labs).composite([{ input: ov }]).png().toFile(files.labels);
  const img = (await raw(R.look).png().toBuffer()).toString('base64');
  fs.writeFileSync(files.svg, R.overlay.replace(/(<svg[^>]*>)/, `$1<image href="data:image/png;base64,${img}" width="${S}" height="${S}"/>`));
  fs.writeFileSync(files.json, JSON.stringify({ doc: forge.name, hash: forge.hash(), size: S, made: new Date().toISOString(), stats: R.stats, legend: R.legend, pieces: R.pieces,
    howTo: 'Print the .png or .svg. Cut along the solid lines, fold the dashed lines away from you (valley) and the dash-dot lines toward you (mountain); glue each grey tab under the edge with the same number. _labels.png is the same sheet in label colours: a template for an image model to paint, piece by piece.' }, null, 1));
  return { files, stats: R.stats, legend: R.legend, pieces: R.pieces };
}

// for tools/test.mjs
export const _internal = { unfold, overlap, shrink };

// ---------------------------------------------------------------- 5. the pieces as a texture atlas
// The paper layout used as the FULL model's UV atlas: a few big upright pieces (head, torso, leg R ...) instead of
// many cube-face charts, so a paint template reads like a flattened animal.
//   - a face of a part in the shell takes the paper triangle nearest its centre and maps through that triangle's
//     plane; each corner uses the paper triangle right under it instead when the two agree (within 3 px), so a piece
//     is seamless across its folds, and gets its own copy when they don't (the two sides of a slit)
//   - faces hidden behind another surface (the head skin under an eye) take the uv of the piece under them like the
//     rest, but 1 m deeper (uvDepth), so they show whatever is painted there and never overwrite what is seen. (They
//     used to share one grey corner block: the hidden test also catches some faces that ARE seen from an angle, the
//     eyelids round a bulging eye, and those came out as grey wedges.) Only a face with no piece under it goes there.
//   - parts too small for the shell (whiskers, mouth lines, glints) get a small chart each: a flat view along their
//     thinnest world axis, upright
//   - uvDepth (per vertex, metres): how far a vertex lies below the paper surface (a decoration: behind its outer
//     side). Where two triangles share texels (skin in an eye socket under the face skin, an eyelid over the eye, the
//     back of an ear behind its front) the bake and the template keep the shallowest one, so a hidden surface's dark
//     shading never lands on the one that is seen
// Returns what unwrapAtlas returns: { parts (uv, chartOf: -1 = hidden), stats, charts [{rect, name}] }.
export async function paperAtlas(built, { size = 1024, tris = 600, split = 'region', pad = null } = {}) {
  const LP = await layoutPaper(built, { tris, split, grow: 'round', features: true });
  const { P, I, U, pieces, F, reach, sh } = LP, { xy, piece } = U;
  pad ??= Math.max(4, Math.round(size / 160));
  const box = pieces.map((pc) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const t of pc.tris) for (let j = 0; j < 3; j++) { const x = xy[t * 6 + j * 2], y = xy[t * 6 + j * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { x0, x1, y0, y1 }; });
  // decorations: the parts left out of the shell, each viewed along its thinnest world axis (x/z keep world up), a
  // face feature from where it is seen
  const dropped = new Set(sh.dropped);
  const decos = [];
  built.parts.forEach((p, pi) => {
    if (!dropped.has(p.name)) return;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]); }
    const ext = [0, 1, 2].map((k) => hi[k] - lo[k]);
    let thin = ext.indexOf(Math.min(...ext)), side = 0, flip = false;
    // a face feature (an eye is round: no thinnest side) is seen from the side most of it is seen from: rays from
    // +-x, +-y, +-z at each triangle, the area whose first hit is this part. A front eye -> +z, a horse's eye -> +-x.
    if (FACE_FEATURES.includes(featureOf(p.name))) {
      const seen = [0, 0, 0, 0, 0, 0], r = new THREE.Ray(), far = Math.max(...ext) * 4 + 1;
      for (let t = 0; t < p.indices.length; t += 3) {
        const v = [0, 1, 2].map((j) => p.indices[t + j] * 3), c = [0, 1, 2].map((k) => (p.positions[v[0] + k] + p.positions[v[1] + k] + p.positions[v[2] + k]) / 3);
        const e1 = [0, 1, 2].map((k) => p.positions[v[1] + k] - p.positions[v[0] + k]), e2 = [0, 1, 2].map((k) => p.positions[v[2] + k] - p.positions[v[0] + k]);
        const a = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
        for (let d = 0; d < 6; d++) {
          const k = d >> 1, sg = d & 1 ? -1 : 1, o = [...c]; o[k] += sg * far;
          r.origin.set(o[0], o[1], o[2]); r.direction.set(k === 0 ? -sg : 0, k === 1 ? -sg : 0, k === 2 ? -sg : 0);
          const h = F.bvh.raycastFirst(r, THREE.DoubleSide);
          if (h && F.part[h.face.a] === pi) seen[d] += a;
        }
      }
      const best = seen.indexOf(Math.max(...seen));
      if (seen[best] > 0) { thin = best >> 1; side = best & 1 ? -1 : 1; flip = (thin === 2 && side < 0) || (thin === 0 && side > 0); } // (as seen from that side: not mirrored)
    }
    const [ua, va] = thin === 0 ? [2, 1] : thin === 1 ? [0, 2] : [0, 1]; // (looking along y: x across, z down the image)
    decos.push({ pi, ua, va, lo, hi, thin, side, flip, name: p.name.replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim() });
  });
  const HB = 4; // the hidden-faces block, px
  const mlo = [Infinity, Infinity, Infinity], mhi = [-Infinity, -Infinity, -Infinity]; // (the model's box: which side of a decoration faces out)
  for (const p of built.parts) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { mlo[k] = Math.min(mlo[k], p.positions[i + k]); mhi[k] = Math.max(mhi[k], p.positions[i + k]); }
  const rectsAt = (s) => [
    ...box.map((b) => ({ w: Math.ceil((b.x1 - b.x0) * s) + pad * 2, h: Math.ceil((b.y1 - b.y0) * s) + pad * 2 })),
    ...decos.map((d) => ({ w: Math.max(3, Math.ceil((d.hi[d.ua] - d.lo[d.ua]) * s)) + pad * 2, h: Math.max(3, Math.ceil((d.hi[d.va] - d.lo[d.va]) * s)) + pad * 2 })),
    { w: HB + 2, h: HB + 2 }];
  let lo = 0, hi = size / Math.max(...box.map((b) => Math.max(b.x1 - b.x0, b.y1 - b.y0))), place = null;
  for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2, r = skyline(rectsAt(mid), size, { noTurn: true }); if (r) { lo = mid; place = r; } else hi = mid; }
  if (!place) throw new Error('paper atlas: the pieces do not fit');
  const s = lo, nP = pieces.length, pidx = new Map(pieces.map((pc, i) => [pc.id, i]));
  const sheet = (pi, x, y) => [(place[pi][0] + pad + (x - box[pi].x0) * s) / size, (place[pi][1] + pad + (box[pi].y1 - y) * s) / size];
  const hb = place[nP + decos.length], hidUV = [(hb[0] + 1 + HB / 2) / size, (hb[1] + 1 + HB / 2) / size];
  // the paper mesh in a BVH (the BVH reorders the index: map its triangles back to ours)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P), 3));
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(I), 1));
  const orig = new Map(); for (let t = 0; t < I.length / 3; t++) orig.set(`${I[t * 3]},${I[t * 3 + 1]},${I[t * 3 + 2]}`, t);
  const bvh = new MeshBVH(g), RI = g.index.array, back = new Int32Array(I.length / 3);
  for (let t = 0; t < back.length; t++) back[t] = orig.get(`${RI[t * 3]},${RI[t * 3 + 1]},${RI[t * 3 + 2]}`);
  const q = new THREE.Vector3(), tg = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }, ray = new THREE.Ray(), ro = new THREE.Vector3(), rd = new THREE.Vector3();
  const closest = (p) => { q.set(p[0], p[1], p[2]); bvh.closestPointToPoint(q, tg); return back[tg.faceIndex]; };
  // point p through paper triangle T's plane -> sheet uv (barycentric, unclamped: a little outside is fine)
  const viaPlane = (T, p) => {
    const a = I[T * 3], b = I[T * 3 + 1], c = I[T * 3 + 2];
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]], r = [p[0] - P[a * 3], p[1] - P[a * 3 + 1], p[2] - P[a * 3 + 2]];
    const d11 = e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2], d12 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2], d22 = e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2];
    const r1 = r[0] * e1[0] + r[1] * e1[1] + r[2] * e1[2], r2 = r[0] * e2[0] + r[1] * e2[1] + r[2] * e2[2], den = d11 * d22 - d12 * d12 || 1e-30;
    const w1 = (r1 * d22 - r2 * d12) / den, w2 = (r2 * d11 - r1 * d12) / den, w0 = 1 - w1 - w2, x = xy.subarray(T * 6, T * 6 + 6);
    return sheet(pidx.get(piece[T]), w0 * x[0] + w1 * x[2] + w2 * x[4], w0 * x[1] + w1 * x[3] + w2 * x[5]);
  };
  const tolUV = 3 / size;
  let uvArea = 0, hidden = 0, total = 0, split2 = 0;
  const out = built.parts.map((part, pi) => {
    const Pp = part.positions, Ip = part.indices, nT = Ip.length / 3, nV = Pp.length / 3;
    const pt = (v) => [Pp[v * 3], Pp[v * 3 + 1], Pp[v * 3 + 2]];
    const src = [], idx = new Uint32Array(Ip.length), chartOf = new Int32Array(nT);
    const di = decos.findIndex((d) => d.pi === pi);
    if (di >= 0) { // a decoration: its own flat chart, one uv per vertex
      const d = decos[di], [x0, y0] = place[nP + di];
      const k = d.thin, outHi = d.side ? d.side > 0 : (d.lo[k] + d.hi[k]) / 2 >= (mlo[k] + mhi[k]) / 2; // the side seen (else: away from the model's middle)
      for (let v = 0; v < nV; v++) src.push([v, [(x0 + pad + (d.flip ? d.hi[d.ua] - Pp[v * 3 + d.ua] : Pp[v * 3 + d.ua] - d.lo[d.ua]) * s) / size, (y0 + pad + (d.va === 1 ? d.hi[1] - Pp[v * 3 + 1] : Pp[v * 3 + d.va] - d.lo[d.va]) * s) / size], outHi ? d.hi[k] - Pp[v * 3 + k] : Pp[v * 3 + k] - d.lo[k]]);
      idx.set(Ip); chartOf.fill(nP + di); total += nT;
    } else {
      const vClose = new Int32Array(nV).fill(-2), vDist = new Float32Array(nV);
      const closeOf = (v) => { if (vClose[v] === -2) { vClose[v] = closest(pt(v)); vDist[v] = tg.distance; } return vClose[v]; };
      const copies = new Map(); // (vertex, piece) -> [src index...]
      for (let t = 0; t < nT; t++) {
        total++;
        const c = [0, 1, 2].map((k) => (Pp[Ip[t * 3] * 3 + k] + Pp[Ip[t * 3 + 1] * 3 + k] + Pp[Ip[t * 3 + 2] * 3 + k]) / 3);
        let T = closest(c), hid = false;
        if (T >= 0 && piece[T] >= 0) {
          // seen from outside along the paper normal: is something else in front of this face?
          const n = LP.nrm(T), foot = [tg.point.x, tg.point.y, tg.point.z];
          ro.set(foot[0] + n[0] * reach, foot[1] + n[1] * reach, foot[2] + n[2] * reach); rd.set(-n[0], -n[1], -n[2]); ray.set(ro, rd);
          const hit = F.bvh.raycastFirst(ray, THREE.DoubleSide), mine = (c[0] - ro.x) * rd.x + (c[1] - ro.y) * rd.y + (c[2] - ro.z) * rd.z;
          if (hit && hit.distance < mine - Math.max(reach * 0.15, 1e-4)) hid = true;
        } else T = -1;
        if (hid) hidden++;
        if (T < 0) { hidden++; chartOf[t] = -1; for (let k = 0; k < 3; k++) { idx[t * 3 + k] = src.length; src.push([Ip[t * 3 + k], hidUV, 1e3]); } continue; }
        const pc = pidx.get(piece[T]); chartOf[t] = hid ? -1 : pc;
        for (let k = 0; k < 3; k++) {
          const v = Ip[t * 3 + k], a = viaPlane(T, pt(v)), C = closeOf(v);
          let uv = a;
          if (C >= 0 && C !== T && piece[C] === piece[T]) { const b = viaPlane(C, pt(v)); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < tolUV) uv = b; }
          const key = (v * 4096 + pc) * 2 + (hid ? 1 : 0), list = copies.get(key) || [];
          let ni = list.find((j) => Math.hypot(src[j][1][0] - uv[0], src[j][1][1] - uv[1]) < tolUV);
          if (ni === undefined) { ni = src.length; src.push([v, uv, vDist[v] + (hid ? 1 : 0)]); list.push(ni); copies.set(key, list); if (list.length > 1) split2++; }
          idx[t * 3 + k] = ni;
        }
      }
    }
    const o = { ...part, indices: idx };
    for (const [k, w] of Object.entries(ATTR_WIDTH)) {
      if (!part[k]) continue;
      const a = part[k], b = new a.constructor(src.length * w);
      src.forEach(([v], j) => { for (let c = 0; c < w; c++) b[j * w + c] = a[v * w + c]; });
      o[k] = b;
    }
    if (part.morphs) o.morphs = part.morphs.map((m) => { const dp = new Float32Array(src.length * 3), dn = new Float32Array(src.length * 3); src.forEach(([v], j) => { for (let c = 0; c < 3; c++) { dp[j * 3 + c] = m.dp[v * 3 + c]; dn[j * 3 + c] = m.dn[v * 3 + c]; } }); return { ...m, dp, dn }; });
    const uv = new Float32Array(src.length * 2); src.forEach(([, u], j) => { uv[j * 2] = u[0]; uv[j * 2 + 1] = u[1]; });
    for (let t = 0; t < idx.length; t += 3) { if (chartOf[t / 3] < 0) continue; const a = idx[t] * 2, b = idx[t + 1] * 2, c = idx[t + 2] * 2; uvArea += Math.abs((uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[c] - uv[a]) * (uv[b + 1] - uv[a + 1])) / 2; }
    o.uv = uv; o.chartOf = chartOf; o.uvDepth = Float32Array.from(src, (x) => x[2] ?? 0);
    return o;
  });
  const charts = [
    ...pieces.map((pc, i) => ({ part: -1, face: i, name: pc.name, rect: [place[i][0] + pad, place[i][1] + pad, Math.ceil((box[i].x1 - box[i].x0) * s), Math.ceil((box[i].y1 - box[i].y0) * s)] })),
    ...decos.map((d, i) => ({ part: d.pi, face: -1, name: d.name, rect: [place[nP + i][0] + pad, place[nP + i][1] + pad, Math.max(3, Math.ceil((d.hi[d.ua] - d.lo[d.ua]) * s)), Math.max(3, Math.ceil((d.hi[d.va] - d.lo[d.va]) * s))] }))];
  return { parts: out, charts, stats: { size, charts: charts.length, texelsPerMetre: Math.round(s), coverage: Math.round(uvArea * 1000) / 1000, pad, paper: { tris: LP.nT, pieces: nP, decorations: decos.length, hiddenTris: hidden, totalTris: total, slitCopies: split2 } } };
}
