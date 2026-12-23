// Surface finishes for baked exports (settings.textures 'bake'), beside fur (core/fur.js, whose streak noise this uses):
//   grain 'wood'    : grain lines along the part, in the colour, the roughness and the normal map
//   grain 'brushed' : fine brushing along the part: mostly roughness and relief, a little colour
//   wear 0..1       : sharp convex edges rubbed through (bare metal under paint, polished metal, pale wood or leather),
//                     grime where the baked ambient occlusion is dark, a few scratches
// A material gets them from add_material {grain, grainScale, grainContrast, wear, wearUnder} or a preset (wood,
// brushed, worn_metal, chipped_paint). settings.finish false turns them off for a doc.
import { hyp3 } from './math.js';
import { lic, vn, clamp1, STREAK_GAIN } from './fur.js';

const TEXELS = 3;
// A long streak: fur's averaged noise reaches about 9 cells (its taps must stay a cell apart), so the rest of the length
// comes from squashing space along the direction first. Exact where the direction is constant (a solid: one axis per
// part), a mild shear where it turns.
function streak(q, d, w, len, seed) {
  const k = Math.max(1, len / (w * 9)), t = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) * (1 - 1 / k);
  return lic(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t, d[0], d[1], d[2], w, len / k, seed);
}
// the finish settings of one material-table entry at this atlas's texel density and model size, or null
export function finishConfig(m, texelsPerMetre, diag) {
  if (!m?.grain && !m?.wear) return null;
  const texel = 1 / Math.max(1, texelsPerMetre || 300), out = {};
  if (m.grain) {
    const g = m.grain, wood = g.kind === 'wood';
    const width = Math.max(1.6 * texel, (wood ? TEXELS : 2) * texel * (g.scale ?? 1));
    out.grain = { kind: g.kind, width, len: width * (wood ? 26 : 40), contrast: g.contrast ?? (wood ? 0.28 : 0.05), rough: wood ? 0.07 : 0.14, depth: width * (wood ? 0.12 : 0.06) };
  }
  if (m.wear) {
    const w = m.wear;
    // how far the rubbing reaches in from an edge: a share of the model, never under 2.5 texels
    out.wear = { amount: Math.max(0, Math.min(1, w.amount)), under: w.under || (m.metal >= 0.5 ? 'polish' : 'pale'), width: Math.max(2.5 * texel, diag * 0.012), scratch: Math.max(1.6 * texel, 2 * texel) };
  }
  return out;
}

// -1..1 at a point: wood = lines of two widths + slow bands (the rings, cut lengthways); brushed = one fine streak
export function grainValue(q, d, c) {
  const a = clamp1((streak(q, d, c.width, c.len, 3.1) - 0.5) * STREAK_GAIN);
  if (c.kind !== 'wood') return a;
  const b = clamp1((streak(q, d, c.width * 0.55, c.len * 0.6, 17.9) - 0.5) * STREAK_GAIN);
  const band = clamp1((streak(q, d, c.width * 7, c.len * 2.5, 41.3) - 0.5) * STREAK_GAIN);
  return clamp1(0.45 * a + 0.25 * b + 0.5 * band);
}
export const grainHeight = (q, d, c) => c.depth * (0.5 + 0.5 * clamp1((streak(q, d, c.width, c.len, 3.1) - 0.5) * STREAK_GAIN));

// ---------------------------------------------------------------------------------------------- directions
// The long direction of each separate piece of a solid (vertex -> unit vector): the main axis of its surface, so a turned
// brace or every slat of a row runs along itself. A piece with no one long side (a cube, a disc) keeps the box's choice.
function pieceAxes(p, start) {
  const P = p.positions, I = p.indices, n = P.length / 3, root = new Int32Array(n).map((_, i) => i), at = new Map();
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const join = (a, b) => { root[find(a)] = find(b); };
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`; if (at.has(k)) join(i, at.get(k)); else at.set(k, i); }
  for (let t = 0; t < I.length; t += 3) { join(I[t], I[t + 1]); join(I[t], I[t + 2]); }
  const sums = new Map(); // piece -> area, first and second moments of its surface
  for (let t = 0; t < I.length; t += 3) {
    const v = [0, 1, 2].map((k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]]), m = [0, 1, 2].map((c) => (v[0][c] + v[1][c] + v[2][c]) / 3);
    const u = v[1].map((x, c) => x - v[0][c]), w = v[2].map((x, c) => x - v[0][c]);
    const area = hyp3(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    const r = find(I[t]);
    let s = sums.get(r);
    if (!s) sums.set(r, s = { a: 0, m: [0, 0, 0], q: new Float64Array(9) });
    s.a += area;
    for (let i = 0; i < 3; i++) { s.m[i] += area * m[i]; for (let j = 0; j < 3; j++) s.q[i * 3 + j] += (area / 12) * (9 * m[i] * m[j] + v[0][i] * v[0][j] + v[1][i] * v[1][j] + v[2][i] * v[2][j]); }
  }
  const axes = new Map();
  for (const [r, s] of sums) {
    const C = s.q.map((q, k) => q - (s.m[Math.floor(k / 3)] * s.m[k % 3]) / (s.a || 1));
    let d = [start[0] + 1e-3, start[1] + 2e-3, start[2] + 3e-3]; // (nudged: a start square to the long axis would stay there)
    for (let it = 0; it < 60; it++) { const e = [0, 1, 2].map((i) => C[i * 3] * d[0] + C[i * 3 + 1] * d[1] + C[i * 3 + 2] * d[2]), l = Math.hypot(...e); if (!(l > 0)) break; d = e.map((x) => x / l); }
    axes.set(r, d);
  }
  return (i) => axes.get(find(i)) || start;
}

// Sets p.grain (a unit tangent per vertex): along the part. A solid runs along the longest side of its own box (a
// plank, a bar), or with grainFit along each separate piece of it; skin runs along its bones.
export function grainDirs(bones, parts) {
  const dir = bones.map((b) => { const d = [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]], l = Math.hypot(...d); return l > 1e-9 ? d.map((x) => x / l) : [0, 1, 0]; });
  for (const p of parts) {
    const n = p.positions.length / 3, G = new Float32Array(n * 3), P = p.positions, N = p.normals;
    let axis = null;
    if (p.kind === 'solid' || !p.joints) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
      const e = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], k = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2;
      axis = [0, 0, 0]; axis[k] = 1;
    }
    const own = axis && p.grainFit ? pieceAxes(p, axis) : null;
    for (let i = 0; i < n; i++) {
      let gx = 0, gy = 0, gz = 0;
      if (axis) [gx, gy, gz] = own ? own(i) : axis;
      else for (let k = 0; k < 4; k++) { const w = p.weights[i * 4 + k]; if (!(w > 0)) continue; const d = dir[p.joints[i * 4 + k]]; if (!d) continue; gx += w * d[0]; gy += w * d[1]; gz += w * d[2]; }
      const nx = N ? N[i * 3] : 0, ny = N ? N[i * 3 + 1] : 0, nz = N ? N[i * 3 + 2] : 1;
      let d = gx * nx + gy * ny + gz * nz; gx -= nx * d; gy -= ny * d; gz -= nz * d;
      let l = hyp3(gx, gy, gz);
      if (l < 0.05) { // an end face (the grain points out of it): any direction in the face
        const a = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        d = a[0] * nx + a[1] * ny + a[2] * nz; gx = a[0] - nx * d; gy = a[1] - ny * d; gz = a[2] - nz * d; l = hyp3(gx, gy, gz);
      }
      l = l || 1;
      G[i * 3] = gx / l; G[i * 3 + 1] = gy / l; G[i * 3 + 2] = gz / l;
    }
    p.grain = G;
  }
}

// ---------------------------------------------------------------------------------------------- edges
// The sharp convex edges of each part (two faces meeting at more than `angle` degrees, pointing outward) and its open
// borders, in a grid for distance queries. -> per part {dist(x, y, z) -> metres to the nearest such edge (<= reach,
// else Infinity)}, or null when it has none.
export function wearEdges(parts, reach, angle = 35) {
  const cosA = Math.cos((angle * Math.PI) / 180);
  let total = 0;
  const out = parts.map((p) => {
    const P = p.positions, I = p.indices, nv = P.length / 3;
    // weld by position: every triangle may carry its own corners
    const ids = new Int32Array(nv), seen = new Map();
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < P.length; i++) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
    const q = 1 / Math.max(1e-9, (hi - lo) * 1e-5);
    for (let i = 0; i < nv; i++) {
      const key = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)}`;
      let id = seen.get(key); if (id == null) { id = i; seen.set(key, id); }
      ids[i] = id;
    }
    const edges = new Map(); // "a,b" -> [{n, opp}]
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const A = v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      const e1 = [A[1][0] - A[0][0], A[1][1] - A[0][1], A[1][2] - A[0][2]], e2 = [A[2][0] - A[0][0], A[2][1] - A[0][1], A[2][2] - A[0][2]];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...n); if (l < 1e-14) continue; n = n.map((x) => x / l);
      for (let k = 0; k < 3; k++) {
        const a = ids[v[k]], b = ids[v[(k + 1) % 3]]; if (a === b) continue;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        let e = edges.get(key); if (!e) { e = { a, b, f: [] }; edges.set(key, e); }
        e.f.push({ n, opp: A[(k + 2) % 3] });
      }
    }
    const segs = [];
    for (const e of edges.values()) {
      const pa = [P[e.a * 3], P[e.a * 3 + 1], P[e.a * 3 + 2]], pb = [P[e.b * 3], P[e.b * 3 + 1], P[e.b * 3 + 2]];
      if (e.f.length === 1) { segs.push([pa, pb]); continue; } // an open border
      if (e.f.length !== 2) continue;
      const [f1, f2] = e.f;
      if (f1.n[0] * f2.n[0] + f1.n[1] * f2.n[1] + f1.n[2] * f2.n[2] > cosA) continue; // smooth enough
      // convex: the other face's far corner lies behind this face
      if ((f2.opp[0] - pa[0]) * f1.n[0] + (f2.opp[1] - pa[1]) * f1.n[1] + (f2.opp[2] - pa[2]) * f1.n[2] < -1e-9) segs.push([pa, pb]);
    }
    if (!segs.length) return null;
    total += segs.length;
    const cell = reach, grid = new Map(), ck = (x, y, z) => `${x},${y},${z}`;
    segs.forEach(([a, b], si) => {
      const c0 = [0, 1, 2].map((k) => Math.floor((Math.min(a[k], b[k]) - reach) / cell)), c1 = [0, 1, 2].map((k) => Math.floor((Math.max(a[k], b[k]) + reach) / cell));
      if ((c1[0] - c0[0] + 1) * (c1[1] - c0[1] + 1) * (c1[2] - c0[2] + 1) > 4000) { // a long edge: walk along it instead of filling its box
        const L = hyp3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), steps = Math.ceil(L / (cell * 0.5));
        const done = new Set();
        for (let s = 0; s <= steps; s++) {
          const t = s / steps, c = [0, 1, 2].map((k) => Math.floor((a[k] + (b[k] - a[k]) * t) / cell));
          for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) { const key = ck(c[0] + x, c[1] + y, c[2] + z); if (done.has(key)) continue; done.add(key); let g = grid.get(key); if (!g) grid.set(key, g = []); g.push(si); }
        }
        return;
      }
      for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) { const key = ck(x, y, z); let g = grid.get(key); if (!g) grid.set(key, g = []); g.push(si); }
    });
    const data = { segs, grid, cell, reach };
    return { segs: segs.length, data, dist: edgeDist(data) };
  });
  out.segments = total;
  return out;
}
// (plain data -> the distance function: a bake thread gets the data and makes its own)
export function edgeDist({ segs, grid, cell, reach }) {
  return (x, y, z) => {
        const g = grid.get(`${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`);
        if (!g) return Infinity;
        let best = Infinity;
        for (const si of g) {
          const [a, b] = segs[si];
          const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], ll = dx * dx + dy * dy + dz * dz;
          let t = ll > 0 ? ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / ll : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = hyp3(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t);
          if (d < best) best = d;
        }
        return best <= reach ? best : Infinity;
  };
}

// ---------------------------------------------------------------------------------------------- wear
const UNDER = {
  metal: { color: [0.62, 0.63, 0.65], metal: 1, rough: 0.38 }, // bare steel under paint
  polish: { lighten: 0.32, roughMul: 0.6 }, // metal rubbed bright
  pale: { lighten: 0.26, roughAdd: 0.08 }, // wood, leather, plastic rubbed pale
};
// Changes one texel in place. base/orm: the bake's float buffers (sRGB colour 0..1; R = occlusion, G = roughness,
// B = metalness), o: texel index, q: its point, d: its grain direction (or null), edge: metres to the nearest sharp
// edge. -> how much of the texel is worn through (0..1)
export function applyWear(base, orm, o, q, d, edge, c) {
  const w = c.width, amt = c.amount;
  // edges: full at the edge, gone by `w` in, broken up by blotchy noise so it chips instead of fading
  let e = 0;
  if (edge < w * 1.6) {
    const n = vn(q[0] / (w * 0.9) + 7.7, q[1] / (w * 0.9) - 3.1, q[2] / (w * 0.9) + 1.9) * 0.65 + vn(q[0] / (w * 0.3), q[1] / (w * 0.3) + 5.5, q[2] / (w * 0.3)) * 0.35;
    const t = edge / w + (n - 0.5) * 1.5 + (1 - amt) * 0.9 - 0.25;
    e = t <= 0 ? 1 : t >= 0.35 ? 0 : 1 - t / 0.35;
  }
  // scratches: a few thin bright lines along the part
  if (d && e < 1) {
    const s = clamp1((streak(q, d, c.scratch, c.scratch * 30, 77.7) - 0.5) * STREAK_GAIN);
    const patch = vn(q[0] / (w * 6) + 2.2, q[1] / (w * 6), q[2] / (w * 6) - 9.1); // scratched areas, not everywhere
    const sc = s > 0.55 && patch > 0.52 ? Math.min(1, (s - 0.55) * 5) * Math.min(1, (patch - 0.52) * 8) * amt * 0.7 : 0;
    if (sc > e) e = sc;
  }
  // grime: where the ambient occlusion is dark, mottled
  const occ = 1 - orm[o * 3];
  const g = Math.min(1, occ * 1.8) * (0.55 + 0.45 * vn(q[0] / (w * 2.5) - 4.4, q[1] / (w * 2.5) + 8.8, q[2] / (w * 2.5))) * amt;
  if (g > 0.01 && e < 1) {
    const k = 1 - 0.5 * g * (1 - e);
    base[o * 3] *= k * 1.0; base[o * 3 + 1] *= k * 0.97; base[o * 3 + 2] *= k * 0.9;
    orm[o * 3 + 1] = Math.min(1, orm[o * 3 + 1] + 0.25 * g * (1 - e));
  }
  if (e > 0) {
    const u = UNDER[c.under] || UNDER.pale;
    for (let k = 0; k < 3; k++) {
      const to = u.color ? u.color[k] : base[o * 3 + k] + (1 - base[o * 3 + k]) * u.lighten;
      base[o * 3 + k] += (to - base[o * 3 + k]) * e;
    }
    const r = orm[o * 3 + 1], rt = u.rough ?? (u.roughMul ? r * u.roughMul : Math.min(1, r + (u.roughAdd || 0)));
    orm[o * 3 + 1] = r + (rt - r) * e;
    if (u.metal != null) orm[o * 3 + 2] += (u.metal - orm[o * 3 + 2]) * e;
  }
  return e;
}
