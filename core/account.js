// Geometry accounting: what each build stage dropped, measured, so loss is a named warning instead of something a
// render has to reveal. build.js calls these per flesh group (before and after simplification) and per solid.
// Every message names the knob that fixes it (settings.groupTris, settings.groupDetail, a solid, a mark, bake).
import { boxDist } from './sdf.js';

// Connected components of an indexed mesh -> vertex counts, largest first.
export function componentSizes(nv, indices) {
  const par = new Int32Array(nv);
  for (let i = 0; i < nv; i++) par[i] = i;
  const f = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < indices.length; t += 3) { const a = f(indices[t]); par[f(indices[t + 1])] = a; par[f(indices[t + 2])] = a; }
  const size = new Map();
  for (let i = 0; i < nv; i++) { const r = f(i); size.set(r, (size.get(r) || 0) + 1); }
  return [...size.values()].sort((a, b) => b - a);
}
// Pieces that are real parts, not specks: the same rule build's dropDebris uses to drop debris.
export function realPieces(sizes, nv) { const lim = Math.min(64, nv * 0.02); return sizes.filter((c) => c >= lim).length; }

// Enclosed volume of a closed triangle mesh (signed tetrahedra).
export function meshVolume(P, I) {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return Math.abs(v) / 6;
}

// Share of triangles that are slivers (longest edge over 20x the height on it): a sheet thinner than the voxel
// meshes as a fan of these.
export function sliverShare(P, I, ratio = 20) {
  let n = 0;
  const T = I.length / 3;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], e3 = [P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]];
    const L2 = Math.max(e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2, e2[0] ** 2 + e2[1] ** 2 + e2[2] ** 2, e3[0] ** 2 + e3[1] ** 2 + e3[2] ** 2);
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    const A2 = Math.hypot(cx, cy, cz); // twice the area
    if (A2 < 1e-14 || L2 / A2 > ratio) n++;
  }
  return T ? n / T : 0;
}

// The add shape whose surface is nearest a point (the one that "owns" the skin there), or null.
export function ownerShape(shapes, p, edge) {
  let best = null, bd = Infinity;
  for (const s of shapes) {
    if (s.mode !== 'add') continue;
    if (boxDist(p, s.aabb) > bd + s.k * 2 + edge * 3) continue;
    const d = s.f(p);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
// How many vertices of the full-detail mesh each add shape owns (sampled: every `stride`-th vertex, scaled back up).
export function rawOwnership(shapes, vertProps, np, edge, maxSamples = 12000) {
  const nv = vertProps.length / np, stride = Math.max(1, Math.ceil(nv / maxSamples)), own = new Map();
  for (let i = 0; i < nv; i += stride) {
    const p = [vertProps[i * np], vertProps[i * np + 1], vertProps[i * np + 2]], s = ownerShape(shapes, p, edge);
    if (!s) continue;
    let o = own.get(s); if (!o) own.set(s, o = { n: 0, pts: [] });
    o.n += stride; if (o.pts.length < 12) o.pts.push(p);
  }
  return own;
}

// Are most of these points (a shape's surface at full detail) further than `lim` from the mesh?
export function farFromMesh(pts, P, I, lim) {
  if (!pts?.length) return false;
  let far = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let t = 0; t < I.length && best > lim; t += 3) { const d = triDist(p, P, I[t] * 3, I[t + 1] * 3, I[t + 2] * 3); if (d < best) best = d; }
    if (best > lim) far++;
  }
  return far * 2 > pts.length;
}
// distance from point p to triangle (a, b, c are offsets into P) - Ericson's closest point
function triDist(p, P, a, b, c) {
  const ax = P[a], ay = P[a + 1], az = P[a + 2], abx = P[b] - ax, aby = P[b + 1] - ay, abz = P[b + 2] - az, acx = P[c] - ax, acy = P[c + 1] - ay, acz = P[c + 2] - az;
  const apx = p[0] - ax, apy = p[1] - ay, apz = p[2] - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u, v;
  if (d1 <= 0 && d2 <= 0) { u = 0; v = 0; }
  else {
    const bpx = p[0] - P[b], bpy = p[1] - P[b + 1], bpz = p[2] - P[b + 2], d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { u = 1; v = 0; }
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { u = d1 / (d1 - d3); v = 0; }
      else {
        const cpx = p[0] - P[c], cpy = p[1] - P[c + 1], cpz = p[2] - P[c + 2], d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { u = 0; v = 1; }
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { u = 0; v = d2 / (d2 - d6); }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); u = 1 - w; v = w; }
            else { const den = 1 / (va + vb + vc); u = vb * den; v = vc * den; }
          }
        }
      }
    }
  }
  return Math.hypot(apx - abx * u - acx * v, apy - aby * u - acy * v, apz - abz * u - acz * v);
}

// How wide a region shape is across its thinnest part: twice its greatest depth (a shape's aabb is a loose cube, so
// a 12 cm band has a 2 m box). Sampled at the box centre and on a 5 x 5 x 5 grid.
export function regionWidth(s) {
  const [lo, hi] = s.aabb;
  let d = s.f([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) for (let k = 0; k < 5; k++) d = Math.min(d, s.f([lo[0] + ((hi[0] - lo[0]) * (i + 0.5)) / 5, lo[1] + ((hi[1] - lo[1]) * (j + 0.5)) / 5, lo[2] + ((hi[2] - lo[2]) * (k + 0.5)) / 5]));
  return d < 0 ? Math.max(1e-4, -2 * d) : Math.max(1e-4, Math.min(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 8);
}

// Paint shapes: how much of the group's surface each one reaches. verts = vertices inside it (what vertex colours can
// show); surf = surface samples inside it (vertices, plus points across every triangle near it: what a per-texel bake
// can show). A paint with surf 0 misses the group; one with surf > 0 and verts 0 falls between the vertices.
export function paintReach(shapes, positions, indices, edge) {
  const paints = shapes.filter((s) => s.mode === 'paint');
  const out = new Map(paints.map((s) => [s, { verts: 0, surf: 0, near: Infinity }]));
  if (!paints.length) return out;
  const nv = positions.length / 3;
  const soft = (s) => Math.max(edge, s.k * 0.5) * 0.5; // membership weight > 0.25
  for (const s of paints) {
    const o = out.get(s), lim = soft(s);
    for (let i = 0; i < nv; i++) {
      const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      if (boxDist(p, s.aabb) > lim + edge) continue;
      const d = s.f(p);
      if (d < o.near) o.near = d;
      if (d < lim) { o.verts++; o.surf++; }
    }
    // across the triangles: a band in the middle of a big simplified triangle has no vertex inside it
    const span = regionWidth(s);
    for (let t = 0; t < indices.length; t += 3) {
      const A = [0, 1, 2].map((k) => [positions[indices[t + k] * 3], positions[indices[t + k] * 3 + 1], positions[indices[t + k] * 3 + 2]]);
      const lo = [0, 1, 2].map((c) => Math.min(A[0][c], A[1][c], A[2][c])), hi = [0, 1, 2].map((c) => Math.max(A[0][c], A[1][c], A[2][c]));
      if ([0, 1, 2].some((c) => lo[c] > s.aabb[1][c] + lim || hi[c] < s.aabb[0][c] - lim)) continue;
      // dense enough that a band cannot pass between samples: two per band width along the triangle's longest side
      const L = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), n = Math.max(2, Math.min(48, Math.ceil((L / span) * 2) + 1));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, w = 1 - u - v;
        const p = [0, 1, 2].map((c) => A[0][c] * u + A[1][c] * v + A[2][c] * w);
        const d = s.f(p);
        if (d < o.near) o.near = d;
        if (d < lim) o.surf++;
      }
    }
  }
  return out;
}

// Convex hull of authored points: the points left inside it (a concave outline was expected). planes from the hull mesh.
export function hullDropped(pts, vertProps, np, triVerts, minDepth) {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), lim = minDepth ?? Math.max(0.01, diag * 0.01);
  const depth = pts.map(() => Infinity);
  for (let t = 0; t < triVerts.length; t += 3) {
    const a = triVerts[t] * np, b = triVerts[t + 1] * np, c = triVerts[t + 2] * np;
    const e1 = [vertProps[b] - vertProps[a], vertProps[b + 1] - vertProps[a + 1], vertProps[b + 2] - vertProps[a + 2]], e2 = [vertProps[c] - vertProps[a], vertProps[c + 1] - vertProps[a + 1], vertProps[c + 2] - vertProps[a + 2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); if (l < 1e-12) continue; n = n.map((x) => x / l);
    pts.forEach((p, i) => { const d = -((p[0] - vertProps[a]) * n[0] + (p[1] - vertProps[a + 1]) * n[1] + (p[2] - vertProps[a + 2]) * n[2]); if (d < depth[i]) depth[i] = d; });
  }
  return depth.map((d, i) => ({ i, depth: d })).filter((x) => Number.isFinite(x.depth) && x.depth > lim);
}

const r3 = (x) => +Number(x).toPrecision(3);
// One line per group for the report: what full detail had and what the GLB keeps.
export function accountLine(a) {
  return `${a.group}: ${a.rawTris} -> ${a.tris} tris (budget ${a.budget}${a.reserved ? ' reserved' : ''}), voxel ${r3(a.edge)} m, volume ${Math.round(a.volumeKept * 100)}%, pieces ${a.rawPieces} -> ${a.pieces}${a.vanished?.length ? `, vanished: ${a.vanished.map((v) => (v.by ? `${v.id} (under ${v.by})` : v.id)).join(', ')}` : ''}${a.slivers > 0.3 ? `, ${Math.round(a.slivers * 100)}% slivers` : ''}`;
}
