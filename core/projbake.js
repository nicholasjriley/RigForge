// Proxy LOD bake: project a detailed model onto a few boxes. Each texel of the low (proxy) mesh casts rays back along
// its face normal from a little outside, into the detailed mesh of the SAME bone (so a chunk only ever takes its own
// windows, doors, signs and ledges), and keeps the colour, metal/rough and glow it hits. Faces round elements that
// stand out (window reveals, ledge undersides) are darkened by how much they face away, recesses by depth: the flat
// box reads like the facade it replaces. A texel whose rays hit nothing (a chunk's inner, broken face) gets the
// interior colour. Used by add_lods levels: ['proxy'] (core/lod.js) and export (core/export.js).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { png } from './bake.js';
import { hyp3 } from './math.js';

// detailed parts grouped by the bone they ride: one BVH per bone, with the attributes to look up
function boneTargets(src) {
  const by = new Map();
  for (const p of src) {
    const bone = p.rigid && p.rigid !== 'segmented' ? p.rigid : p.bone || null;
    if (!bone) continue;
    if (!by.has(bone)) by.set(bone, []);
    by.get(bone).push(p);
  }
  const out = new Map();
  for (const [bone, list] of by) {
    const nv = list.reduce((a, p) => a + p.positions.length / 3, 0), ni = list.reduce((a, p) => a + p.indices.length, 0);
    const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), emi = new Float32Array(nv * 3), pbr = new Float32Array(nv * 2), idx = new Uint32Array(ni);
    let v = 0, i = 0;
    for (const p of list) {
      const n = p.positions.length / 3;
      pos.set(p.positions, v * 3); col.set(p.colors, v * 3);
      if (p.emis) emi.set(p.emis, v * 3);
      if (p.pbr) pbr.set(p.pbr, v * 2); else for (let k = 0; k < n; k++) { pbr[(v + k) * 2] = 0; pbr[(v + k) * 2 + 1] = 0.75; }
      for (let t = 0; t < p.indices.length; t++) idx[i + t] = p.indices[t] + v;
      v += n; i += p.indices.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const corners = [];
    { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i++) { mn[i % 3] = Math.min(mn[i % 3], pos[i]); mx[i % 3] = Math.max(mx[i % 3], pos[i]); }
      for (const x of [mn[0], mx[0]]) for (const y of [mn[1], mx[1]]) for (const z of [mn[2], mx[2]]) corners.push([x, y, z]); }
    out.set(bone, { bvh: new MeshBVH(g), pos, col, emi, pbr, idx, corners });
  }
  return out;
}

// parts: unwrapped proxy parts (uv, rigid bone). src: the detailed (LOD0) parts.
// alpha: rays cross the bone's whole detail (from outside its far side to past its near side) and a texel whose rays
// all miss is transparent: the box or card keeps only the model's silhouette (export uses MASK alpha). Colour is then
// the average of the rays that hit, and the transparent texels round the shape take their neighbours' colour, so
// filtering at the cut-out edge never pulls in black.
export function projBake(parts, src, { size = 512, depth = 1.6, samples = 4, interior = [0.38, 0.36, 0.33], dilate = 4, orm: wantOrm = false, alpha = false } = {}) {
  const t0 = Date.now();
  const targets = boneTargets(src);
  const S = size, N = S * S;
  const base = new Float32Array(N * 3), orm = new Float32Array(N * 3), emi = new Float32Array(N * 3), owner = new Uint8Array(N), alp = alpha ? new Float32Array(N) : null;
  let clear = 0;
  const ray = new THREE.Ray(), tri = new THREE.Triangle(), bary = new THREE.Vector3(), hp = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), hn = new THREE.Vector3();
  const offs = samples >= 4 ? [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] : samples >= 2 ? [[0.25, 0.25], [0.75, 0.75]] : [[0.5, 0.5]];
  let rays = 0, hits = 0, anyEmissive = false, missing = new Set();
  for (const p of parts) {
    const T = targets.get(p.rigid || p.bone);
    if (!T) missing.add(p.rigid || p.bone);
    const { uv, indices: I, positions: P } = p;
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      // flat face normal of the proxy triangle
      const e1 = [0, 1, 2].map((k) => P[v[1] * 3 + k] - P[v[0] * 3 + k]), e2 = [0, 1, 2].map((k) => P[v[2] * 3 + k] - P[v[0] * 3 + k]);
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const nl = hyp3(n[0], n[1], n[2]) || 1; n = n.map((c) => c / nl);
      // alpha: the bone's detail spans [lo, hi] along n; rays start just outside hi and run to just past lo
      let lo = 0, hi = 0, pad = 0;
      if (alpha && T) { const ds = T.corners.map((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2]); lo = Math.min(...ds); hi = Math.max(...ds); pad = 0.01 * (hi - lo) + 1e-4; }
      const x0 = Math.max(0, Math.floor(Math.min(...x) - 1)), x1 = Math.min(S - 1, Math.ceil(Math.max(...x) + 1));
      const y0 = Math.max(0, Math.floor(Math.min(...y) - 1)), y1 = Math.min(S - 1, Math.ceil(Math.max(...y) + 1));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const o = py * S + px;
        const acc = [0, 0, 0, 0, 0, 0, 0, 0]; let got = 0, missed = 0;
        for (const [ox, oy] of offs) {
          const cx = px + ox, cy = py + oy;
          const w1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d;
          const w2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d;
          const w0 = 1 - w1 - w2;
          if (w0 < -1e-3 || w1 < -1e-3 || w2 < -1e-3) continue;
          const wp = [0, 1, 2].map((k) => w0 * P[v[0] * 3 + k] + w1 * P[v[1] * 3 + k] + w2 * P[v[2] * 3 + k]);
          let c = interior, em = [0, 0, 0], ro = 0.95, mt = 0;
          if (T) {
            const s = wp[0] * n[0] + wp[1] * n[1] + wp[2] * n[2];
            const reach = alpha ? Math.max(0, hi - s) + pad : depth, far = alpha ? reach + Math.max(0, s - lo) + pad : depth * 2;
            ray.origin.set(wp[0] + n[0] * reach, wp[1] + n[1] * reach, wp[2] + n[2] * reach);
            ray.direction.set(-n[0], -n[1], -n[2]);
            rays++;
            const h = T.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
            if (!h && alpha) { missed++; continue; }
            if (h) {
              hits++;
              const a = T.idx[h.faceIndex * 3], b = T.idx[h.faceIndex * 3 + 1], cc = T.idx[h.faceIndex * 3 + 2];
              A.fromArray(T.pos, a * 3); B.fromArray(T.pos, b * 3); C.fromArray(T.pos, cc * 3);
              tri.set(A, B, C); hp.copy(h.point); tri.getBarycoord(hp, bary); tri.getNormal(hn);
              const W = [bary.x, bary.y, bary.z], V = [a, b, cc];
              const lerp3 = (arr, k) => W[0] * arr[V[0] * 3 + k] + W[1] * arr[V[1] * 3 + k] + W[2] * arr[V[2] * 3 + k];
              // side faces of what stands out are darker; deeper = darker
              const facing = Math.abs(hn.x * n[0] + hn.y * n[1] + hn.z * n[2]), recess = Math.max(0, h.distance - depth);
              // (alpha: a hit deep inside is just the far side of a thin part, not a recess)
              const shade = (0.55 + 0.45 * facing) * (alpha ? 1 : Math.max(0.6, 1 - recess * 0.5));
              c = [0, 1, 2].map((k) => lerp3(T.col, k) * shade);
              em = [0, 1, 2].map((k) => lerp3(T.emi, k));
              mt = W[0] * T.pbr[V[0] * 2] + W[1] * T.pbr[V[1] * 2] + W[2] * T.pbr[V[2] * 2];
              ro = W[0] * T.pbr[V[0] * 2 + 1] + W[1] * T.pbr[V[1] * 2 + 1] + W[2] * T.pbr[V[2] * 2 + 1];
            }
          }
          for (let k = 0; k < 3; k++) { acc[k] += c[k]; acc[3 + k] += em[k]; }
          acc[6] += ro; acc[7] += mt; got++;
        }
        if (alp && (got || missed)) { alp[o] = got / (got + missed); if (!got) { clear++; continue; } }
        if (!got) continue;
        for (let k = 0; k < 3; k++) { base[o * 3 + k] = acc[k] / got; emi[o * 3 + k] = acc[3 + k] / got; if (emi[o * 3 + k] > 0.002) anyEmissive = true; }
        orm[o * 3] = 1; orm[o * 3 + 1] = acc[6] / got; orm[o * 3 + 2] = acc[7] / got;
        owner[o] = 1;
      }
    }
  }
  // dilate chart edges outward (mipmaps / bilinear never sample the background)
  let filled = owner;
  for (let it = 0; it < dilate; it++) {
    const next = filled.slice();
    for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
      const o = yy * S + xx; if (filled[o]) continue;
      let n = 0; const a = new Float32Array(9);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = xx + dx, Y = yy + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
        const q = Y * S + X; if (!filled[q]) continue;
        for (let k = 0; k < 3; k++) { a[k] += base[q * 3 + k]; a[3 + k] += orm[q * 3 + k]; a[6 + k] += emi[q * 3 + k]; }
        n++;
      }
      if (!n) continue;
      for (let k = 0; k < 3; k++) { base[o * 3 + k] = a[k] / n; orm[o * 3 + k] = a[3 + k] / n; emi[o * 3 + k] = a[6 + k] / n; }
      next[o] = 1;
    }
    filled = next;
  }
  // the interior texel (inner chunk faces map here): pixels 0..1 in the corner, inside the atlas padding
  for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 2; xx++) { const o = yy * S + xx; for (let k = 0; k < 3; k++) { base[o * 3 + k] = interior[k]; emi[o * 3 + k] = 0; } orm[o * 3] = 1; orm[o * 3 + 1] = 0.95; orm[o * 3 + 2] = 0; if (alp) alp[o] = 1; }
  // sRGB-ish: the vertex colours are display colours already (export converts them to linear for COLOR_0)
  const q8 = (a) => { const b = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) b[i] = Math.max(0, Math.min(255, Math.round(a[i] * 255))); return b; };
  let baseImg;
  if (alp) { const rgba = new Float32Array(N * 4); for (let i = 0; i < N; i++) { rgba[i * 4] = base[i * 3]; rgba[i * 4 + 1] = base[i * 3 + 1]; rgba[i * 4 + 2] = base[i * 3 + 2]; rgba[i * 4 + 3] = alp[i]; } baseImg = png(q8(rgba), S, S, 4); }
  else baseImg = png(q8(base), S, S);
  return {
    base: baseImg, orm: wantOrm ? png(q8(orm), S, S) : null, emissive: anyEmissive ? png(q8(emi), S, S) : null,
    stats: { size: S, rays, hitShare: rays ? Math.round((hits / rays) * 1000) / 1000 : 0, ms: Date.now() - t0, ...(alp ? { alpha: true, clearTexels: clear } : {}), ...(missing.size ? { noDetail: [...missing] } : {}) },
  };
}
