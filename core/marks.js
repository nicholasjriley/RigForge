// Marks that survive simplification, and thin panels that mesh.
//   splitAtPaint   settings.paintEdges: after a group is simplified, its triangles are cut along every paint shape's
//                  edge, so a band keeps its outline and a spot keeps its vertices however coarse the mesh is.
//   decal          the `mark` op: the base mesh under a region, cut out exactly at the region's edge, raised a little
//                  and emitted as a part of its own with the base's skin weights. Never simplified, never blended.
//   loftManifold   add_shape {kind:'loft', rigid:true, mesh:'solid'}: a thin rigid loft meshed directly from its
//                  sections (rings x segments) instead of through voxels, which cannot hold a 2 cm plate under ~700 tris.
import { regionWidth } from './account.js';

// Where along edge a-b the field crosses `level`: bisection on the true field from the straight-line guess (the edge
// is straight, the region's edge is not). ga, gb: field - level at the ends (opposite signs).
const crossing = (P, field, level) => (a, b, t, ga, gb) => {
  let lo = 0, hi = 1, x = t;
  for (let it = 0; it < 6; it++) {
    const d = field([P[a * 3] + (P[b * 3] - P[a * 3]) * x, P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * x, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * x]) - level;
    if (Math.abs(d) < 1e-6) break;
    if (d < 0 === ga < 0) lo = x; else hi = x;
    x = (lo + hi) / 2;
  }
  return x;
};

// Cut an indexed triangle mesh where the scalar g(vertex) changes sign. P: flat positions (JS array, grows), T: flat
// triangle indices (JS array, replaced). g(i) -> value at vertex i (cached by the caller); onNew(a, b, t) is told each
// new vertex (it lies at lerp(a, b, t)). Shared edges are cut once, so a closed mesh stays closed.
// near(a, b, c) -> false skips a triangle without evaluating g.
export function cutMesh(P, T, g, { near = null, root = null, onNew = null } = {}) {
  const cuts = new Map(), out = [], inside = []; // inside[k]: output triangle k is on the g < 0 side
  const cut = (a, b) => {
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    let v = cuts.get(key);
    if (v !== undefined) return v;
    const ga = g(a), gb = g(b);
    let t = ga / (ga - gb);
    if (root) t = root(a, b, t, ga, gb);
    t = Math.min(0.98, Math.max(0.02, t)); // never a degenerate sliver at a vertex
    v = P.length / 3;
    P.push(P[a * 3] + (P[b * 3] - P[a * 3]) * t, P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * t, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t);
    cuts.set(key, v);
    if (onNew) onNew(a, b, t, v);
    return v;
  };
  for (let i = 0; i < T.length; i += 3) {
    const a = T[i], b = T[i + 1], c = T[i + 2];
    if (near && !near(a, b, c)) { out.push(a, b, c); inside.push(false); continue; }
    const sa = g(a) < 0, sb = g(b) < 0, sc = g(c) < 0;
    if (sa === sb && sb === sc) { out.push(a, b, c); inside.push(sa); continue; }
    // rotate so `a` is the vertex alone on its side
    const [x, y, z] = sa !== sb && sa !== sc ? [a, b, c] : sb !== sa && sb !== sc ? [b, c, a] : [c, a, b];
    const xy = cut(x, y), zx = cut(z, x);
    out.push(x, xy, zx, xy, y, z, xy, z, zx);
    const sx = g(x) < 0; inside.push(sx, !sx, !sx);
  }
  return { T: out, added: cuts.size, inside };
}

// Give a region a vertex wherever it passes between vertices, so a cut by vertex sign sees it: a band narrower than
// the triangles it crosses has every vertex outside. Each mesh edge with both ends outside is probed along its length
// (two samples per region width); where the field dips under `level` the edge is split at its lowest point. Shared
// edges are split once, so neighbours stay matched. Then a region wholly inside one triangle gets a vertex at its
// deepest point. This adds a handful of triangles per crossing, not a refined patch.
// onNew(v, {a, b, t}) for a vertex on edge a-b, onNew(v, {tri: [a, b, c], bary: [u, v, w]}) for one inside a triangle.
function refineTouched(P, T, field, level, span, near, { onNew = null, maxTris = 60000, passes = 3 } = {}) {
  const key = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  const fv = new Map(), f = (i) => { let v = fv.get(i); if (v === undefined) { v = field([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); fv.set(i, v); } return v; };
  const L = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  const at = (a, b, t) => [P[a * 3] + (P[b * 3] - P[a * 3]) * t, P[a * 3 + 1] + (P[b * 3 + 1] - P[a * 3 + 1]) * t, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t];
  for (let pass = 0; pass < passes && T.length / 3 < maxTris; pass++) {
    const seen = new Map(); // edge -> t of its dip, or -1
    const probe = (a, b) => {
      const k = key(a, b);
      if (seen.has(k)) return;
      let best = -1;
      if (f(a) >= level && f(b) >= level) {
        const n = Math.min(64, Math.ceil((2 * L(a, b)) / span));
        let lo = level;
        for (let i = 1; i < n; i++) { const d = field(at(a, b, i / n)); if (d < lo) { lo = d; best = i / n; } }
      }
      seen.set(k, best < 0 ? -1 : a < b ? best : 1 - best); // stored from the lower index
    };
    for (let i = 0; i < T.length; i += 3) if (near(T[i], T[i + 1], T[i + 2])) { probe(T[i], T[i + 1]); probe(T[i + 1], T[i + 2]); probe(T[i + 2], T[i]); }
    const made = new Map(), next = [];
    const split = (a, b) => {
      const k = key(a, b), t0 = seen.get(k);
      if (t0 === undefined || t0 < 0) return -1;
      let v = made.get(k);
      if (v === undefined) { const [x, y] = a < b ? [a, b] : [b, a]; v = P.length / 3; P.push(...at(x, y, t0)); made.set(k, v); if (onNew) onNew(v, { a: x, b: y, t: t0 }); }
      return v;
    };
    let any = false;
    for (let i = 0; i < T.length; i += 3) {
      const v = [T[i], T[i + 1], T[i + 2]], m = [0, 1, 2].map((k) => split(v[k], v[(k + 1) % 3])), n = m.filter((x) => x >= 0).length;
      if (!n) { next.push(v[0], v[1], v[2]); continue; }
      any = true;
      if (n === 3) next.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      else if (n === 1) { const k = m.findIndex((x) => x >= 0); next.push(v[k], m[k], v[(k + 2) % 3], m[k], v[(k + 1) % 3], v[(k + 2) % 3]); }
      else { const k = m.findIndex((x) => x < 0), a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3], mb = m[(k + 1) % 3], mc = m[(k + 2) % 3]; next.push(a, b, mb, a, mb, mc, mc, mb, c); }
    }
    T = next;
    if (!any) break;
  }
  // a region inside one triangle (every vertex outside, no edge crossed): a vertex at its deepest point
  const out = [];
  for (let i = 0; i < T.length; i += 3) {
    const a = T[i], b = T[i + 1], c = T[i + 2];
    if (!near(a, b, c) || f(a) < level || f(b) < level || f(c) < level) { out.push(a, b, c); continue; }
    const n = Math.max(3, Math.min(48, Math.ceil((2 * Math.max(L(a, b), L(b, c), L(c, a))) / span)));
    let best = null;
    for (let u = 1; u < n; u++) for (let v = 1; v < n - u; v++) { const w = n - u - v, q = [0, 1, 2].map((k) => (P[a * 3 + k] * u + P[b * 3 + k] * v + P[c * 3 + k] * w) / n), d = field(q); if (d < level && (!best || d < best.d)) best = { d, q, bary: [u / n, v / n, w / n] }; }
    if (!best) { out.push(a, b, c); continue; }
    const v = P.length / 3; P.push(...best.q);
    if (onNew) onNew(v, { tri: [a, b, c], bary: best.bary });
    out.push(a, b, v, b, c, v, c, a, v);
  }
  return out;
}

// A small region on big triangles (a spot on a flat panel) is cut by too few edges to keep its outline: split the
// triangles with a vertex inside it until their edges are about the region's width. Only for small patches (a long
// band is already crossed by many edges, and refining its whole length would cost hundreds of triangles).
function refinePatch(P, T, field, span, near, onNew, { maxPatch = 24, passes = 4 } = {}) {
  const key = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  const fv = new Map(), f = (i) => { let v = fv.get(i); if (v === undefined) { v = field([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); fv.set(i, v); } return v; };
  const L = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  for (let pass = 0; pass < passes; pass++) {
    const long = new Set();
    let patch = 0;
    for (let i = 0; i < T.length; i += 3) {
      const a = T[i], b = T[i + 1], c = T[i + 2];
      if (!near(a, b, c) || !(f(a) < 0 || f(b) < 0 || f(c) < 0)) continue;
      patch++;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) if (L(u, v) > span) long.add(key(u, v));
    }
    if (!long.size || patch > maxPatch * (pass + 1)) break;
    const mid = new Map(), next = [];
    const midOf = (a, b) => { const k = key(a, b); let v = mid.get(k); if (v === undefined) { v = P.length / 3; P.push((P[a * 3] + P[b * 3]) / 2, (P[a * 3 + 1] + P[b * 3 + 1]) / 2, (P[a * 3 + 2] + P[b * 3 + 2]) / 2); mid.set(k, v); onNew(v, { a, b, t: 0.5 }); } return v; };
    for (let i = 0; i < T.length; i += 3) {
      const v = [T[i], T[i + 1], T[i + 2]], m = [0, 1, 2].map((k) => (long.has(key(v[k], v[(k + 1) % 3])) ? midOf(v[k], v[(k + 1) % 3]) : -1)), n = m.filter((x) => x >= 0).length;
      if (!n) next.push(v[0], v[1], v[2]);
      else if (n === 3) next.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      else if (n === 1) { const k = m.findIndex((x) => x >= 0); next.push(v[k], m[k], v[(k + 2) % 3], m[k], v[(k + 1) % 3], v[(k + 2) % 3]); }
      else { const k = m.findIndex((x) => x < 0), a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3], mb = m[(k + 1) % 3], mc = m[(k + 2) % 3]; next.push(a, b, mb, a, mb, mc, mc, mb, c); }
    }
    T = next;
  }
  return T;
}

// settings.paintEdges: cut the group's mesh along each paint shape's soft edge (the two levels its colour ramp runs
// between), and give a paint that no vertex reaches a vertex at its middle. -> {positions, indices, added, skipped}
export function splitAtPaint(positions, indices, shapes, edge, { maxExtra = Infinity } = {}) {
  const paints = shapes.filter((s) => s.mode === 'paint');
  if (!paints.length) return { positions, indices, added: 0, skipped: [] };
  const P = Array.from(positions);
  let T = Array.from(indices);
  const T0 = T.length / 3, skipped = [];
  for (const s of paints) {
    if (T.length / 3 - T0 > maxExtra) { skipped.push(s.id || '?'); continue; }
    const soft = Math.max(edge, s.k * 0.5), pad = soft * 1.5;
    const lo = s.aabb[0].map((v) => v - pad), hi = s.aabb[1].map((v) => v + pad);
    const fv = new Map(), f = (i) => { let v = fv.get(i); if (v === undefined) { v = s.f([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); fv.set(i, v); } return v; };
    const near = (a, b, c) => {
      for (let k = 0; k < 3; k++) { const m0 = Math.min(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]), m1 = Math.max(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]); if (m0 > hi[k] || m1 < lo[k]) return false; }
      return true;
    };
    // a band or spot narrower than the triangles it lies on: refine those triangles down to its own width first
    const span = Math.max(edge * 0.5, regionWidth(s) + soft);
    T = refineTouched(P, T, s.f, -soft * 0.98, span, near, { maxTris: T0 + maxExtra * 2 });
    fv.clear();
    // the ramp's two ends: full colour at -soft, none at +soft; between them the colour is linear, as triangles shade it
    for (const level of [soft * 0.98, -soft * 0.98]) {
      const g = (i) => { const d = f(i) - level; return d === 0 ? 1e-12 : d; };
      T = cutMesh(P, T, g, { near, root: crossing(P, s.f, level) }).T;
    }
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(T), added: T.length / 3 - T0, skipped };
}

// The mark op: the part of a base mesh inside region shape `s` (s.f < 0), cut exactly at its edge and lifted `raise`
// along the normals. base: {positions, normals, indices, joints, weights}. -> {positions, normals, indices, joints,
// weights, area, size} or null when the region touches no surface.
// keepTri(a, b, c, n) (optional: corner positions, and the triangle's normal: its face normal, or for a sliver from the
// cut whose face normal is unreliable, its corners' blended normals): false drops a triangle (mark side:'outside')
export function decal(base, s, raise, { keepTri = null } = {}) {
  const P = Array.from(base.positions), nv0 = P.length / 3;
  const src = new Map(); // new vertex -> [a, b, t]
  const fv = new Map(), f = (i) => { let v = fv.get(i); if (v === undefined) { v = s.f([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); if (v === 0) v = -1e-12; fv.set(i, v); } return v; };
  const lo = s.aabb[0], hi = s.aabb[1];
  const near = (a, b, c) => { for (let k = 0; k < 3; k++) { const m0 = Math.min(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]), m1 = Math.max(P[a * 3 + k], P[b * 3 + k], P[c * 3 + k]); if (m0 > hi[k] || m1 < lo[k]) return false; } return true; };
  // only the triangles near the region take part; a region inside one big triangle gets that triangle refined first
  let T = [];
  for (let i = 0; i < base.indices.length; i += 3) if (near(base.indices[i], base.indices[i + 1], base.indices[i + 2])) T.push(base.indices[i], base.indices[i + 1], base.indices[i + 2]);
  if (!T.length) return null;
  const span = s.span ?? regionWidth(s); // (a joined region carries its narrowest member's)
  T = refineTouched(P, T, s.f, 0, span, near, { onNew: (v, o) => src.set(v, o) });
  T = refinePatch(P, T, s.f, span * 0.6, near, (v, o) => src.set(v, o));
  const g = (i) => f(i);
  const cutR = cutMesh(P, T, g, { root: crossing(P, s.f, 0), onNew: (a, b, t, v) => src.set(v, { a, b, t }) });
  T = cutR.T;
  // keep the pieces on the inside of the cut (by the side their own vertices were on: at a corner of the region the
  // centre of an outside piece can lie inside it)
  const keep = [];
  const pt = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  for (let i = 0; i < T.length; i += 3) if (cutR.inside[i / 3]) keep.push(T[i], T[i + 1], T[i + 2]);
  if (!keep.length) return null;
  // attributes of a vertex: its own (a base vertex) or blended along the cut it came from
  const attr = new Map();
  const of = (v) => {
    if (attr.has(v)) return attr.get(v);
    let r;
    if (v < nv0) {
      const w = new Map();
      for (let k = 0; k < 4; k++) { const x = base.weights[v * 4 + k]; if (x) w.set(base.joints[v * 4 + k], (w.get(base.joints[v * 4 + k]) || 0) + x); }
      r = { n: [base.normals[v * 3], base.normals[v * 3 + 1], base.normals[v * 3 + 2]], w };
    } else {
      // on an edge (a, b, t) or inside a triangle (tri, bary): blend the corners' normals and weights
      const o = src.get(v), terms = o.tri ? o.tri.map((x, k) => [of(x), o.bary[k]]) : [[of(o.a), 1 - o.t], [of(o.b), o.t]], w = new Map(), n = [0, 0, 0];
      for (const [A, k] of terms) { for (const [j, x] of A.w) w.set(j, (w.get(j) || 0) + x * k); for (let c = 0; c < 3; c++) n[c] += A.n[c] * k; }
      r = { n, w };
    }
    attr.set(v, r);
    return r;
  };
  if (keepTri) {
    // a sliver from the cut has no reliable face normal of its own: it lies inside one base triangle, so take that one's
    const BP = base.positions, BI = base.indices;
    const baseNormal = (c) => {
      let best = null, bd = Infinity;
      for (let t = 0; t < BI.length; t += 3) {
        const a = BI[t] * 3, b = BI[t + 1] * 3, d = BI[t + 2] * 3;
        let out = false;
        for (let k = 0; k < 3 && !out; k++) if (c[k] < Math.min(BP[a + k], BP[b + k], BP[d + k]) - 1e-5 || c[k] > Math.max(BP[a + k], BP[b + k], BP[d + k]) + 1e-5) out = true;
        if (out) continue;
        const u = [BP[b] - BP[a], BP[b + 1] - BP[a + 1], BP[b + 2] - BP[a + 2]], v = [BP[d] - BP[a], BP[d + 1] - BP[a + 1], BP[d + 2] - BP[a + 2]];
        const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...nn);
        if (!l) continue;
        const dd = Math.abs((c[0] - BP[a]) * nn[0] + (c[1] - BP[a + 1]) * nn[1] + (c[2] - BP[a + 2]) * nn[2]) / l;
        if (dd < bd) { bd = dd; best = nn.map((x) => x / l); }
      }
      return best;
    };
    const kept = [];
    for (let i = 0; i < keep.length; i += 3) {
      const A = pt(keep[i]), B = pt(keep[i + 1]), C = pt(keep[i + 2]);
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const e2 = Math.max(u[0] * u[0] + u[1] * u[1] + u[2] * u[2], v[0] * v[0] + v[1] * v[1] + v[2] * v[2], (B[0] - C[0]) ** 2 + (B[1] - C[1]) ** 2 + (B[2] - C[2]) ** 2);
      if (Math.hypot(...n) < 0.05 * e2) n = baseNormal([(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3]) || n;
      const l = Math.hypot(...n) || 1;
      if (keepTri(A, B, C, n.map((x) => x / l))) kept.push(keep[i], keep[i + 1], keep[i + 2]);
    }
    if (!kept.length) return null;
    keep.length = 0; keep.push(...kept);
  }
  const remap = new Map(), pos = [], nor = [], jo = [], we = [], idx = [];
  let area = 0;
  const blo = [Infinity, Infinity, Infinity], bhi = [-Infinity, -Infinity, -Infinity];
  for (const v of keep) {
    let i = remap.get(v);
    if (i === undefined) {
      i = pos.length / 3; remap.set(v, i);
      const A = of(v), l = Math.hypot(...A.n) || 1, n = A.n.map((x) => x / l);
      const p = [P[v * 3] + n[0] * raise, P[v * 3 + 1] + n[1] * raise, P[v * 3 + 2] + n[2] * raise];
      pos.push(...p); nor.push(...n);
      for (let k = 0; k < 3; k++) { blo[k] = Math.min(blo[k], p[k]); bhi[k] = Math.max(bhi[k], p[k]); }
      const top = [...A.w].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((a, x) => a + x[1], 0) || 1;
      for (let k = 0; k < 4; k++) { jo.push(top[k] ? top[k][0] : 0); we.push(top[k] ? top[k][1] / sum : 0); }
    }
    idx.push(i);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    area += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
  }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx), joints: Uint16Array.from(jo), weights: Float32Array.from(we), area, size: bhi.map((v, k) => v - blo[k]) };
}

// mark side:'outside': a keepTri for decal() that drops the triangles of a hollow part's INSIDE wall. A flesh group
// with add_shell: a triangle is outside when its normal points along the gradient of the field before the hollowing
// (the inside wall faces the other way, into the cavity). Any other part (a solid hollowed by boolean): a triangle is
// inside when of five rays from it, along its normal and tilted 35 deg four ways, at least four hit the part again (they
// cross the cavity to the far wall; one may leave by the open top of a box); an outside face lets most escape. A deep
// crease on the outside of a solid can count as inside.
export function outsideFilter(base) {
  const nrm = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map((x) => x / l); };
  const mid = (a, b, c) => [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
  const shell = base.sdf?.shell;
  if (shell?.pre) {
    const h = Math.max(1e-4, (shell.thickness || 0.01) * 0.25);
    return (a, b, c, n = nrm(a, b, c)) => {
      const m = mid(a, b, c);
      const g = [0, 1, 2].map((k) => { const p = [...m], q = [...m]; p[k] += h; q[k] -= h; return shell.pre(p) - shell.pre(q); });
      return n[0] * g[0] + n[1] * g[1] + n[2] * g[2] >= 0;
    };
  }
  const P = base.positions, I = base.indices, nt = I.length / 3;
  const hit = (o, d) => { // any triangle of the part along the ray o + t d, t > 0 (Moller-Trumbore)
    for (let t = 0; t < nt; t++) {
      const i0 = I[t * 3] * 3, i1 = I[t * 3 + 1] * 3, i2 = I[t * 3 + 2] * 3;
      const e1x = P[i1] - P[i0], e1y = P[i1 + 1] - P[i0 + 1], e1z = P[i1 + 2] - P[i0 + 2], e2x = P[i2] - P[i0], e2y = P[i2 + 1] - P[i0 + 1], e2z = P[i2 + 2] - P[i0 + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-14) continue;
      const inv = 1 / det, sx = o[0] - P[i0], sy = o[1] - P[i0 + 1], sz = o[2] - P[i0 + 2], u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      if ((e2x * qx + e2y * qy + e2z * qz) * inv > 1e-6) return true;
    }
    return false;
  };
  return (a, b, c, n = nrm(a, b, c)) => {
    const m = mid(a, b, c), o = m.map((x, k) => x + n[k] * 1e-4);
    const t1 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u = nrm([0, 0, 0], n, t1), w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const tilt = Math.tan((35 * Math.PI) / 180);
    let miss = 0;
    for (const [su, sw] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (!hit(o, n.map((x, k) => x + (u[k] * su + w[k] * sw) * tilt)) && ++miss >= 2) return true;
    return false;
  };
}

// A prepared loft shape (prepShape stores its frame and section sampler in s._loft) as a closed triangle mesh:
// `rings` rings between each pair of stations, `segments` points round each, flat caps. -> {vertProperties, triVerts}
export function loftMesh(s, { segments = 12, rings = 3 } = {}) {
  const { a, x, y, z, L, at, st } = s._loft;
  const N = Math.max(4, Math.round(segments)), R = Math.max(1, Math.round(rings));
  const ts = [];
  for (let i = 0; i < st.length - 1; i++) for (let k = 0; k < R; k++) ts.push(st[i].t + ((st[i + 1].t - st[i].t) * k) / R);
  ts.push(st[st.length - 1].t);
  const V = [], Tr = [];
  const centre = (t) => { const S = at(t), cb = s._loft.cb ? s._loft.cb * S[0] : 0; return [0, 1, 2].map((k) => a[k] + y[k] * t * L + x[k] * S[3] + z[k] * (S[4] + cb)); };
  for (const t of ts) {
    const S = Array.from(at(t)), rx = S[0], rz = S[1], n = S[2];
    for (let k = 0; k < N; k++) {
      const th = (2 * Math.PI * k) / N, cu = Math.cos(th), cw = Math.sin(th);
      const ru = Math.sign(cu) * Math.abs(cu) ** (2 / n), lu = S[3] + rx * ru, lw = S[4] + rz * Math.sign(cw) * Math.abs(cw) ** (2 / n) + (s._loft.cb ? s._loft.cb * rx * (1 - ru * ru) : 0); // (camber: bowed across the width)
      V.push(a[0] + y[0] * t * L + x[0] * lu + z[0] * lw, a[1] + y[1] * t * L + x[1] * lu + z[1] * lw, a[2] + y[2] * t * L + x[2] * lu + z[2] * lw);
    }
  }
  const M = ts.length;
  for (let r = 0; r < M - 1; r++) for (let k = 0; k < N; k++) {
    const p = r * N + k, q = r * N + ((k + 1) % N), p2 = p + N, q2 = q + N;
    Tr.push(p, p2, q, q, p2, q2);
  }
  const c0 = V.length / 3; V.push(...centre(ts[0]));
  const c1 = V.length / 3; V.push(...centre(ts[M - 1]));
  for (let k = 0; k < N; k++) { Tr.push(c0, k, (k + 1) % N); Tr.push(c1, (M - 1) * N + ((k + 1) % N), (M - 1) * N + k); }
  // outward: positive enclosed volume
  let vol = 0;
  for (let t = 0; t < Tr.length; t += 3) { const p = Tr[t] * 3, q = Tr[t + 1] * 3, r = Tr[t + 2] * 3; vol += V[p] * (V[q + 1] * V[r + 2] - V[q + 2] * V[r + 1]) - V[p + 1] * (V[q] * V[r + 2] - V[q + 2] * V[r]) + V[p + 2] * (V[q] * V[r + 1] - V[q + 1] * V[r]); }
  if (vol < 0) for (let t = 0; t < Tr.length; t += 3) { const q = Tr[t + 1]; Tr[t + 1] = Tr[t + 2]; Tr[t + 2] = q; }
  return { vertProperties: Float32Array.from(V), triVerts: Uint32Array.from(Tr) };
}
// add_solid kind 'helix': a round wire coiled round local +Z from z = 0 to z = len. radius = coil (to the wire's centre),
// wire = wire radius, per = points per turn, ts = points round the wire. Each ring sits square to the coil's tangent
// (its Frenet frame, which on a helix never twists); flat caps at both ends. -> {vertProperties, triVerts}, outward.
export function helixMesh(radius, wire, len, turns, per = 16, ts = 8) {
  const N = Math.max(2, Math.ceil(turns * per)), c = len / (2 * Math.PI * turns), s = Math.hypot(radius, c), V = [], Tr = [];
  const centre = (th) => [radius * Math.cos(th), radius * Math.sin(th), c * th];
  for (let i = 0; i <= N; i++) {
    const th = (2 * Math.PI * turns * i) / N, C = centre(th);
    const T = [(-radius * Math.sin(th)) / s, (radius * Math.cos(th)) / s, c / s], Nn = [-Math.cos(th), -Math.sin(th), 0];
    const B = [T[1] * Nn[2] - T[2] * Nn[1], T[2] * Nn[0] - T[0] * Nn[2], T[0] * Nn[1] - T[1] * Nn[0]];
    for (let k = 0; k < ts; k++) {
      const ph = (2 * Math.PI * k) / ts, u = Math.cos(ph) * wire, w = Math.sin(ph) * wire;
      V.push(C[0] + Nn[0] * u + B[0] * w, C[1] + Nn[1] * u + B[1] * w, C[2] + Nn[2] * u + B[2] * w);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < ts; k++) {
    const p = i * ts + k, q = i * ts + ((k + 1) % ts);
    Tr.push(p, p + ts, q, q, p + ts, q + ts);
  }
  const c0 = V.length / 3; V.push(...centre(0));
  const c1 = V.length / 3; V.push(...centre(2 * Math.PI * turns));
  for (let k = 0; k < ts; k++) { Tr.push(c0, k, (k + 1) % ts); Tr.push(c1, N * ts + ((k + 1) % ts), N * ts + k); }
  let vol = 0;
  for (let t = 0; t < Tr.length; t += 3) { const p = Tr[t] * 3, q = Tr[t + 1] * 3, r = Tr[t + 2] * 3; vol += V[p] * (V[q + 1] * V[r + 2] - V[q + 2] * V[r + 1]) - V[p + 1] * (V[q] * V[r + 2] - V[q + 2] * V[r]) + V[p + 2] * (V[q] * V[r + 1] - V[q + 1] * V[r]); }
  if (vol < 0) for (let t = 0; t < Tr.length; t += 3) { const q = Tr[t + 1]; Tr[t + 1] = Tr[t + 2]; Tr[t + 2] = q; }
  return { vertProperties: Float32Array.from(V), triVerts: Uint32Array.from(Tr) };
}
// Why a group cannot be meshed directly (null = it can): every add shape must be a plain rigid loft with mesh:'solid'.
export function directReason(shapes) {
  const adds = shapes.filter((s) => s.mode === 'add');
  if (!adds.some((s) => s.mesh === 'solid')) return undefined; // nobody asked
  const bad = shapes.find((s) => s.mode !== 'add' && s.mode !== 'paint');
  if (bad) return `it has a ${bad.mode} shape (${bad.id || '?'})`;
  const not = adds.find((s) => s.mesh !== 'solid' || s.kind !== 'loft' || !s.rigid || s.folds || s.displace || s.via?.length);
  if (not) return `${not.id || '?'} is ${not.kind !== 'loft' ? `a ${not.kind}, not a loft` : !not.rigid ? 'not rigid' : not.mesh !== 'solid' ? "not mesh:'solid'" : not.via?.length ? 'a curved loft (via)' : 'a loft with folds or displace'}`;
  return null;
}
