// Automatic skin weights by heat diffusion (Baran & Popovic 2007, the method behind Blender's "automatic weights").
// Solve (C + M H) w_j = M H p_j per bone: C = cotan stiffness, M = lumped vertex area,
// H_i = 1/d_i^2 to the nearest VISIBLE bone (or the shape's owning bone when given as a hint).
// ownership > 1 multiplies H on hinted vertices: surface that one shape clearly owns sticks to that shape's bone
// instead of soaking up weight that diffuses in from a nearby limb (fat torsos next to arms/legs).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { segClosest, sub, len, dot, cross, dist } from './math.js';

export function adjacency(n, idx) {
  const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b);
  }
  return nb.map((s) => [...s]);
}

function cotanSystem(pos, idx, n) {
  const W = Array.from({ length: n }, () => new Map());
  const mass = new Float64Array(n);
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    const p = v.map(P);
    const area = len(cross(sub(p[1], p[0]), sub(p[2], p[0]))) / 2;
    for (let k = 0; k < 3; k++) mass[v[k]] += area / 3;
    for (let k = 0; k < 3; k++) {
      const i = v[k], j = v[(k + 1) % 3], o = v[(k + 2) % 3];
      const e1 = sub(P(i), P(o)), e2 = sub(P(j), P(o));
      const cr = len(cross(e1, e2));
      let cot = cr > 1e-14 ? dot(e1, e2) / cr : 0;
      cot = Math.max(cot, 1e-3) * 0.5; // clamp: keeps the matrix an M-matrix (no negative weights)
      W[i].set(j, (W[i].get(j) || 0) + cot);
      W[j].set(i, (W[j].get(i) || 0) + cot);
    }
  }
  // CSR
  const rowPtr = new Int32Array(n + 1), cols = [], vals = [], diag = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const [j, w] of W[i]) { cols.push(j); vals.push(-w); s += w; }
    diag[i] = s;
    rowPtr[i + 1] = cols.length;
  }
  return { rowPtr, cols: Int32Array.from(cols), vals: Float64Array.from(vals), diag, mass };
}

function cg(A, b, x, iters = 400, tol = 1e-6) {
  const n = b.length, { rowPtr, cols, vals, diag } = A;
  const mul = (v, out) => {
    for (let i = 0; i < n; i++) {
      let s = diag[i] * v[i];
      for (let k = rowPtr[i]; k < rowPtr[i + 1]; k++) s += vals[k] * v[cols[k]];
      out[i] = s;
    }
  };
  const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n);
  mul(x, Ap);
  let bn = 0;
  for (let i = 0; i < n; i++) { r[i] = b[i] - Ap[i]; z[i] = r[i] / diag[i]; p[i] = z[i]; bn += b[i] * b[i]; }
  if (bn < 1e-30) return x.fill(0);
  let rz = 0; for (let i = 0; i < n; i++) rz += r[i] * z[i];
  for (let it = 0; it < iters; it++) {
    mul(p, Ap);
    let pAp = 0; for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    const a = rz / pAp;
    let rn = 0;
    for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; rn += r[i] * r[i]; }
    if (rn / bn < tol * tol) break;
    let rz2 = 0; for (let i = 0; i < n; i++) { z[i] = r[i] / diag[i]; rz2 += r[i] * z[i]; }
    const beta = rz2 / rz; rz = rz2;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  return x;
}

// Returns Float32Array n*B dense weights (B = bones.length).
// near (optional, n*4 bone indices, -1 = none): bones whose flesh shapes pass by each vertex. A vertex is only
// targeted at one of those bones, their parents or their children (falls back to the old nearest-visible rule).
// wall: thickness of a hollow shell (a garment). A bone inside the garment is hidden from the outer surface only by
// the garment's own wall, so the visibility ray starts past it.
export function heatWeights({ positions, normals, indices, bones, hints, near = null, nearExact = null, parentIdx = null, fleshed = null, ownership = 1, wall = 0, only = null }) {
  const n = positions.length / 3, B = bones.length;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  const bvh = new MeshBVH(geom);
  const ray = new THREE.Ray();
  const target = new Float64Array(n).fill(-1), H = new Float64Array(n);
  const visible = (p, q) => {
    const d = sub(q, p), L = len(d);
    if (L < 1e-6) return true;
    ray.origin.set(p[0], p[1], p[2]);
    ray.direction.set(d[0] / L, d[1] / L, d[2] / L);
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide, wall ? wall * 1.7 : 1e-4, L);
    return !hit || hit.distance >= L * 0.98;
  };
  for (let i = 0; i < n; i++) {
    const v = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const nrm = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]];
    const p = [v[0] - nrm[0] * 1e-3, v[1] - nrm[1] * 1e-3, v[2] - nrm[2] * 1e-3]; // nudge inside
    // (control bones - IK targets, handles - never take skin by being near: only a shape that names one does)
    let ds = bones.map((b, j) => [dist(v, segClosest(v, b.head, b.tail)[1]), j]).filter((x) => !bones[x[1]].control && !bones[x[1]].fx && !bones[x[1]].noSkin && (!only || only.has(x[1]))).sort((a, b) => a[0] - b[0]);
    if (!ds.length) ds = bones.map((b, j) => [dist(v, segClosest(v, b.head, b.tail)[1]), j]).sort((a, b) => a[0] - b[0]);
    let pick = null, owned = false;
    const hint = hints ? hints[i] : -1;
    if (hint >= 0) {
      const d = (ds.find((x) => x[1] === hint) || [dist(v, segClosest(v, bones[hint].head, bones[hint].tail)[1])])[0];
      // trust the hint unless that bone is absurdly far compared with the nearest
      if (d < ds[0][0] * 3 + 0.02) { pick = [d, hint]; owned = true; }
    }
    if (!pick && nearExact && nearExact[i]) { // the shape named its bones: the nearest of them that can see this point
      for (let q = 0; q < 4 && near[i * 4 + q] >= 0 && !pick; q++) {
        const j = near[i * 4 + q], c = segClosest(v, bones[j].head, bones[j].tail)[1];
        if (visible(p, c)) pick = [dist(v, c), j];
      }
      if (!pick) { const j = near[i * 4]; pick = [dist(v, segClosest(v, bones[j].head, bones[j].tail)[1]), j]; }
      owned = true;
      // Heat is 1/d^2, and a garment's surface is far from the body's centre bones (a coat hip line 20 cm from the
      // hips bone, 6 cm from a sleeve's arm bone): the centre bones were drowned out by sleeves and thighs and owned
      // nothing. A named bone holds its skin as if it were a third of the way out.
      pick = [pick[0] / 3, pick[1]];
    }
    if (!pick && near && near[i * 4] >= 0) {
      // 1st choice: a bone whose own flesh passes here; 2nd: a parent/child of one (bridging joints).
      const rel = (j, family) => {
        for (let q = 0; q < 4; q++) {
          const a = near[i * 4 + q];
          if (a < 0) break;
          const kin = parentIdx && (parentIdx[a] === j || parentIdx[j] === a);
          if (a === j || (kin && (family || (fleshed && !fleshed[j])))) return true;
        }
        return false;
      };
      for (const family of [false, true]) {
        for (let k = 0; k < Math.min(8, ds.length) && !pick; k++) {
          if (!rel(ds[k][1], family)) continue;
          const b = bones[ds[k][1]];
          if (visible(p, segClosest(v, b.head, b.tail)[1])) { pick = ds[k]; owned = true; }
        }
        if (pick) break;
      }
    }
    if (!pick) {
      for (let k = 0; k < Math.min(6, ds.length); k++) {
        const b = bones[ds[k][1]];
        if (visible(p, segClosest(v, b.head, b.tail)[1])) { pick = ds[k]; break; }
      }
    }
    if (!pick) pick = ds[0];
    target[i] = pick[1];
    H[i] = (owned ? ownership : 1) / Math.max(pick[0] * pick[0], 1e-6);
  }
  const A = cotanSystem(positions, indices, n);
  for (let i = 0; i < n; i++) A.diag[i] += A.mass[i] * H[i];
  const W = new Float32Array(n * B);
  const rhs = new Float64Array(n), x = new Float64Array(n);
  for (let j = 0; j < B; j++) {
    let any = false;
    for (let i = 0; i < n; i++) { rhs[i] = target[i] === j ? A.mass[i] * H[i] : 0; if (rhs[i]) any = true; }
    if (!any) continue;
    x.fill(0);
    for (let i = 0; i < n; i++) if (target[i] === j) x[i] = 1; // warm start
    cg(A, rhs, x);
    for (let i = 0; i < n; i++) W[i * B + j] = Math.max(0, Math.min(1, x[i]));
  }
  return { W, target };
}

// Uniform-Laplacian smoothing of dense weights.
export function smoothWeights(W, n, B, nb, passes, mask = null, strength = 0.5) {
  const tmp = new Float32Array(B);
  for (let pass = 0; pass < passes; pass++) {
    const out = new Float32Array(W);
    for (let i = 0; i < n; i++) {
      const s = mask ? mask[i] * strength : strength;
      if (s <= 0 || nb[i].length === 0) continue;
      tmp.fill(0);
      for (const j of nb[i]) for (let b = 0; b < B; b++) tmp[b] += W[j * B + b];
      for (let b = 0; b < B; b++) out[i * B + b] = W[i * B + b] * (1 - s) + (tmp[b] / nb[i].length) * s;
    }
    W.set(out);
  }
}

// Dense -> top-K packed (joints Uint16 n*4, weights Float32 n*4), normalised.
export function packWeights(W, n, B, K = 4, minW = 0.01, fallback = null) {
  const joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
  let unweighted = 0;
  const unweightedAt = []; // (the first few, so the build warning can say where they are)
  for (let i = 0; i < n; i++) {
    const row = [];
    // Soft cut-off (w - minW): continuous at the threshold, so dropping a weight tail never leaves a step in the skin.
    for (let b = 0; b < B; b++) { const w = W[i * B + b] - minW; if (w > 0) row.push([w, b]); }
    row.sort((a, b) => b[0] - a[0]);
    const top = row.slice(0, Math.min(K, 4));
    let s = top.reduce((a, x) => a + x[0], 0);
    if (s < 1e-6) { unweighted++; if (unweightedAt.length < 8) unweightedAt.push(i); top.length = 0; top.push([1, fallback ? fallback[i] : 0]); s = 1; }
    for (let k = 0; k < 4; k++) {
      joints[i * 4 + k] = top[k] ? top[k][1] : 0;
      weights[i * 4 + k] = top[k] ? top[k][0] / s : 0;
    }
  }
  return { joints, weights, unweighted, unweightedAt };
}

// Cap how far each bone's weight can reach. Heat diffusion over a big continuous surface (a barrel torso) leaves
// low-weight tails of a limb bone far from its joint; with linear-blend skinning a vertex moves by
// weight x distance-from-joint x angle, so a 10% tail 0.3 m away still smears the skin. Each bone's "flesh radius"
// is the median distance from the vertices it is the target of; beyond reach x radius its weight fades out
// (smoothstep, zero at 1.6 x reach x radius), then the vertex is renormalised. reach <= 0 disables it.
export function capReach(W, n, B, positions, bones, target, reach) {
  if (!(reach > 0)) return;
  const R = new Float64Array(B);
  const dists = Array.from({ length: B }, () => []);
  const dTo = (i, j) => {
    const v = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    return dist(v, segClosest(v, bones[j].head, bones[j].tail)[1]);
  };
  for (let i = 0; i < n; i++) if (target[i] >= 0) dists[target[i]].push(dTo(i, target[i]));
  for (let j = 0; j < B; j++) {
    const a = dists[j].sort((x, y) => x - y);
    R[j] = a.length >= 8 ? Math.max(a[a.length >> 1], 0.01) : 0; // too few targets: leave the bone alone
  }
  for (let i = 0; i < n; i++) {
    let s0 = 0, s1 = 0;
    const row = i * B, keep = new Float32Array(B);
    for (let j = 0; j < B; j++) {
      const w = W[row + j];
      if (!w) continue;
      s0 += w;
      let f = 1;
      if (R[j] > 0) {
        const lo = reach * R[j], hi = lo * 1.6, d = dTo(i, j);
        if (d >= hi) f = 0; else if (d > lo) { const t = (d - lo) / (hi - lo); f = 1 - t * t * (3 - 2 * t); }
      }
      keep[j] = w * f; s1 += keep[j];
    }
    if (s1 < 1e-6 || s0 < 1e-9) continue; // everything capped: keep the original rather than orphan the vertex
    for (let j = 0; j < B; j++) if (W[row + j]) W[row + j] = (keep[j] * s0) / s1;
  }
}
