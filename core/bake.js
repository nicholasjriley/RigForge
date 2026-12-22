// Bake per-vertex surface data into atlas textures (needs parts unwrapped by uv.js).
//   base colour (sRGB) | ORM = R ambient occlusion, G roughness, B metalness (glTF layout) | emissive (sRGB)
// Ambient occlusion is ray-cast per vertex against the whole model (three-mesh-bvh), then interpolated: AO is
// low-frequency, so per-vertex rays are ~50x cheaper than per-texel with no visible loss at game resolutions.
// Texels outside the charts are filled outward (dilation) so mipmaps and bilinear filtering don't bleed the background
// into chart edges. PNGs are encoded here with zlib (no image dependency).
import zlib from 'node:zlib';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { applyTexture } from './textures.js';
import { surfaceAt } from './sdf.js';
import { furShade, furTint } from './fur.js';
import { grainValue, applyWear } from './finish.js';
import { featherShade } from './feathers.js';

// ---- ambient occlusion per vertex (bind pose, all parts together so a helmet darkens the head under it)
export function bakeAO(parts, { rays = 32, strength = 1 } = {}) {
  let nv = 0, nt = 0;
  for (const p of parts) { nv += p.positions.length / 3; nt += p.indices.length; }
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(nt);
  let ov = 0, oi = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    pos.set(p.positions, ov * 3);
    for (let i = 0; i < p.indices.length; i++) idx[oi + i] = p.indices[i] + ov;
    for (let i = 0; i < p.positions.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], p.positions[i]); hi[k] = Math.max(hi[k], p.positions[i]); }
    ov += p.positions.length / 3; oi += p.indices.length;
  }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const reach = size * 0.15, eps = size * 1e-3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const bvh = new MeshBVH(g), ray = new THREE.Ray();
  // fixed cosine-weighted hemisphere directions about +Z (Fibonacci spiral), rotated onto each normal
  const dirs = [];
  for (let k = 0; k < rays; k++) {
    const r = Math.sqrt((k + 0.5) / rays), phi = k * 2.399963229728653;
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - r * r)]);
  }
  return parts.map((p) => {
    const n = p.positions.length / 3, ao = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const N = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]];
      const t = Math.abs(N[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let a = [N[1] * t[2] - N[2] * t[1], N[2] * t[0] - N[0] * t[2], N[0] * t[1] - N[1] * t[0]];
      const al = Math.hypot(...a) || 1; a = a.map((x) => x / al);
      const b = [N[1] * a[2] - N[2] * a[1], N[2] * a[0] - N[0] * a[2], N[0] * a[1] - N[1] * a[0]];
      ray.origin.set(p.positions[i * 3] + N[0] * eps, p.positions[i * 3 + 1] + N[1] * eps, p.positions[i * 3 + 2] + N[2] * eps);
      let occ = 0;
      for (const d of dirs) {
        ray.direction.set(a[0] * d[0] + b[0] * d[1] + N[0] * d[2], a[1] * d[0] + b[1] * d[1] + N[1] * d[2], a[2] * d[0] + b[2] * d[1] + N[2] * d[2]);
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
        if (hit) occ += 1 - hit.distance / reach;
      }
      ao[i] = 1 - strength * Math.min(1, (occ / rays) * 1.6);
    }
    return ao;
  });
}

// ---- rasterise + dilate
// sdfOf[pi]: the part's SDF ({shapes, shell, edge, fleshMat}; null for solids). With it, colour and material are
// evaluated PER TEXEL from the shapes (paint as sharp as the texture: brows, lashes, an iris, piping), not
// interpolated from the vertices. matIndexOf: material key -> material-table index.
// fur: {cfg: [furConfig or null per material index], inBase}: strands along each part's .flow (core/fur.js) shade the
// base colour (inBase false = not applied here: the caller applies .fur.mul itself, after a painted texture) and
// light a sheen colour texture. -> also texelMat (the material index of every texel, -1 = none).
// finish: {cfg: [finishConfig or null per material index], edges: wearEdges(parts)}: wood grain / brushing along each
// part's .grain and edge wear, grime and scratches (core/finish.js). Grain shares fur's multiplier (.fur.mul).
export function bakeTextures(parts, { size = 1024, ao = null, dilate = 8, textures = null, sdfOf = null, matIndexOf = null, fur = null, finish = null } = {}) {
  const anyTex = textures && textures.some(Boolean);
  const gap = (lo, hi, bb) => Math.hypot(Math.max(bb[0][0] - hi[0], 0, lo[0] - bb[1][0]), Math.max(bb[0][1] - hi[1], 0, lo[1] - bb[1][1]), Math.max(bb[0][2] - hi[2], 0, lo[2] - bb[1][2]));
  let texelShaded = 0;
  const S = size, N = S * S;
  const base = new Float32Array(N * 3), orm = new Float32Array(N * 3), emi = new Float32Array(N * 3);
  const owner = new Int32Array(N).fill(-1), texelMat = new Int16Array(N).fill(-1);
  const furMul = fur || finish ? new Float32Array(N).fill(1) : null, shn = fur ? new Float32Array(N * 3) : null;
  let furTexels = 0, featherTexels = 0, anySheen = false, grainTexels = 0, wearTexels = 0, wornTexels = 0;
  const unit = (F, v, w) => { const a = [w[0] * F[v[0] * 3] + w[1] * F[v[1] * 3] + w[2] * F[v[2] * 3], w[0] * F[v[0] * 3 + 1] + w[1] * F[v[1] * 3 + 1] + w[2] * F[v[2] * 3 + 1], w[0] * F[v[0] * 3 + 2] + w[1] * F[v[1] * 3 + 2] + w[2] * F[v[2] * 3 + 2]], l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; };
  // Overlap = a texel claimed by two surface points far apart (two charts on top of each other); neighbouring
  // triangles of one chart sharing an edge texel don't count.
  const wpos = new Float32Array(N * 3);
  let lo = Infinity, hi = -Infinity;
  for (const p of parts) for (const x of p.positions) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  const far = (hi - lo) * 0.01;
  // uvDepth (paper atlas): where triangles share texels, the shallowest surface keeps them (within depthTol of it)
  const zbuf = parts.some((p) => p.uvDepth) ? new Float32Array(N).fill(Infinity) : null, depthTol = far * 0.02;
  let overlap = 0, anyEmissive = false;
  parts.forEach((p, pi) => {
    const { uv, indices: I, colors: C, pbr, emis, positions: Pp, normals: Nn, mats: M, uvDepth: Z, flow: Fl, grain: Gr } = p, A = ao?.[pi];
    const sdf = sdfOf?.[pi] || null, subsets = new Map();
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      let near = null, te = 0;
      if (sdf) { // the shapes that can colour this triangle, and the texel's size on the surface
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const i of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], Pp[i * 3 + k]); hi[k] = Math.max(hi[k], Pp[i * 3 + k]); }
        const e1 = [0, 1, 2].map((k) => Pp[v[1] * 3 + k] - Pp[v[0] * 3 + k]), e2 = [0, 1, 2].map((k) => Pp[v[2] * 3 + k] - Pp[v[0] * 3 + k]);
        const aw = 0.5 * Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
        te = Math.min(sdf.edge, Math.max(0.0004, Math.sqrt(aw / (Math.abs(d) * 0.5))));
        const key = [];
        sdf.shapes.forEach((sh, si) => { if (sh.mode !== 'subtract' && sh.mode !== 'intersect' && sh.mode !== 'shell' && gap(lo, hi, sh.aabb) <= sh.k * 2 + te * 3) key.push(si); });
        const ks = key.join(',');
        near = subsets.get(ks);
        if (!near) { near = key.map((si) => sdf.shapes[si]); subsets.set(ks, near); }
      }
      const x0 = Math.max(0, Math.floor(Math.min(...x))), x1 = Math.min(S - 1, Math.ceil(Math.max(...x)));
      const y0 = Math.max(0, Math.floor(Math.min(...y))), y1 = Math.min(S - 1, Math.ceil(Math.max(...y)));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const w1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d;
        const w2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d;
        const w0 = 1 - w1 - w2;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const o = py * S + px, w = [w0, w1, w2];
        if (zbuf) { const z = Z ? w0 * Z[v[0]] + w1 * Z[v[1]] + w2 * Z[v[2]] : 0; if (z > zbuf[o] + depthTol) continue; if (z < zbuf[o]) zbuf[o] = z; }
        const wp = [0, 1, 2].map((k) => w[0] * Pp[v[0] * 3 + k] + w[1] * Pp[v[1] * 3 + k] + w[2] * Pp[v[2] * 3 + k]);
        if (owner[o] >= 0 && Math.hypot(wp[0] - wpos[o * 3], wp[1] - wpos[o * 3 + 1], wp[2] - wpos[o * 3 + 2]) > far) overlap++;
        owner[o] = pi; wpos.set(wp, o * 3);
        let mi = M ? M[v[w[0] >= w[1] && w[0] >= w[2] ? 0 : w[1] >= w[2] ? 1 : 2]] : -1; // the texel's material (its nearest corner's)
        const sf = near && near.length ? surfaceAt(near, wp, te, sdf.fleshMat, sdf.shell) : null;
        if (sf) { // per texel, from the shapes themselves
          for (let k = 0; k < 3; k++) { base[o * 3 + k] = sf.c[k]; emi[o * 3 + k] = sf.em[k]; if (sf.em[k] > 0.002) anyEmissive = true; }
          const q = matIndexOf?.get(sf.dom.key); if (q != null) mi = q;
          texelShaded++;
        } else for (let k = 0; k < 3; k++) {
          base[o * 3 + k] = w[0] * C[v[0] * 3 + k] + w[1] * C[v[1] * 3 + k] + w[2] * C[v[2] * 3 + k];
          const e = emis ? w[0] * emis[v[0] * 3 + k] + w[1] * emis[v[1] * 3 + k] + w[2] * emis[v[2] * 3 + k] : 0;
          emi[o * 3 + k] = e; if (e > 0.002) anyEmissive = true;
        }
        if (anyTex && mi >= 0 && textures[mi]) // that material carries an image texture: project it here
          applyTexture(textures[mi], base, o, wp, [0, 1, 2].map((k) => w[0] * Nn[v[0] * 3 + k] + w[1] * Nn[v[1] * 3 + k] + w[2] * Nn[v[2] * 3 + k]));
        orm[o * 3] = A ? w[0] * A[v[0]] + w[1] * A[v[1]] + w[2] * A[v[2]] : 1;
        orm[o * 3 + 1] = sf ? sf.ro : pbr ? w[0] * pbr[v[0] * 2 + 1] + w[1] * pbr[v[1] * 2 + 1] + w[2] * pbr[v[2] * 2 + 1] : 0.75;
        orm[o * 3 + 2] = sf ? sf.mt : pbr ? w[0] * pbr[v[0] * 2] + w[1] * pbr[v[1] * 2] + w[2] * pbr[v[2] * 2] : 0;
        texelMat[o] = mi;
        if (furMul) { // (a later triangle may take this texel back: always write)
          const fc = fur && mi >= 0 && Fl ? fur.cfg[mi] : null;
          if (fc) {
            let fx = w[0] * Fl[v[0] * 3] + w[1] * Fl[v[1] * 3] + w[2] * Fl[v[2] * 3], fy = w[0] * Fl[v[0] * 3 + 1] + w[1] * Fl[v[1] * 3 + 1] + w[2] * Fl[v[2] * 3 + 1], fz = w[0] * Fl[v[0] * 3 + 2] + w[1] * Fl[v[1] * 3 + 2] + w[2] * Fl[v[2] * 3 + 2];
            const fl = Math.hypot(fx, fy, fz) || 1;
            furMul[o] = furShade(wp, [fx / fl, fy / fl, fz / fl], fc); furTexels++;
            for (let k = 0; k < 3; k++) shn[o * 3 + k] = fc.sheen * (0.45 + 0.55 * base[o * 3 + k]);
            if (fc.sheen > 0) anySheen = true;
          } else { furMul[o] = 1; if (shn) shn[o * 3] = shn[o * 3 + 1] = shn[o * 3 + 2] = 0; }
          const tc = fur && mi >= 0 && Fl ? fur.feat?.[mi] : null; // feathers / scales (core/feathers.js)
          if (tc) {
            const cls = p.fsize ? p.fsize[v[w[0] >= w[1] && w[0] >= w[2] ? 0 : w[1] >= w[2] ? 1 : 2]] : 1;
            furMul[o] = featherShade(wp, unit(Fl, v, w), unit(Nn, v, w), cls, tc); featherTexels++;
            if (tc.sheen > 0) { for (let k = 0; k < 3; k++) shn[o * 3 + k] = tc.sheen * (0.45 + 0.55 * base[o * 3 + k]); anySheen = true; }
          }
          const nc = finish && mi >= 0 ? finish.cfg[mi] : null;
          if (nc) {
            const gd = Gr ? unit(Gr, v, w) : null;
            if (nc.wear) { wearTexels++; const ed = finish.edges?.[pi]; if (applyWear(base, orm, o, wp, gd, ed ? ed.dist(wp[0], wp[1], wp[2]) : Infinity, nc.wear) > 0.5) wornTexels++; }
            if (nc.grain && gd) { const s = grainValue(wp, gd, nc.grain); furMul[o] = 1 + nc.grain.contrast * s; orm[o * 3 + 1] = Math.max(0.04, Math.min(1, orm[o * 3 + 1] + nc.grain.rough * s)); grainTexels++; }
          }
        }
      }
    }
  });
  if (furMul && (fur || finish).inBase !== false) for (let o = 0; o < N; o++) if (furMul[o] !== 1) for (let k = 0; k < 3; k++) base[o * 3 + k] *= furTint(furMul[o], k);
  // dilate: grow chart edges outward so filtering never samples the empty background
  let filled = new Uint8Array(N); for (let o = 0; o < N; o++) filled[o] = owner[o] >= 0 ? 1 : 0;
  const covered = filled.reduce((a, x) => a + x, 0);
  for (let it = 0; it < dilate; it++) {
    const next = filled.slice();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const o = y * S + x; if (filled[o]) continue;
      let n = 0, fm = 0; const acc = new Float32Array(12);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
        const q = Y * S + X; if (!filled[q]) continue;
        for (let k = 0; k < 3; k++) { acc[k] += base[q * 3 + k]; acc[3 + k] += orm[q * 3 + k]; acc[6 + k] += emi[q * 3 + k]; if (shn) acc[9 + k] += shn[q * 3 + k]; }
        if (furMul) fm += furMul[q];
        n++;
      }
      if (!n) continue;
      for (let k = 0; k < 3; k++) { base[o * 3 + k] = acc[k] / n; orm[o * 3 + k] = acc[3 + k] / n; emi[o * 3 + k] = acc[6 + k] / n; if (shn) shn[o * 3 + k] = acc[9 + k] / n; }
      if (furMul) furMul[o] = fm / n;
      next[o] = 1;
    }
    filled = next;
  }
  const q = (a) => { const b = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) b[i] = Math.max(0, Math.min(255, Math.round(a[i] * 255))); return b; };
  return {
    base: png(q(base), S, S), orm: png(q(orm), S, S), emissive: anyEmissive ? png(q(emi), S, S) : null,
    sheen: anySheen ? png(q(shn), S, S) : null, fur: furMul ? { mul: furMul, texels: furTexels, feathers: featherTexels, grain: grainTexels, wear: wearTexels, worn: wornTexels } : null, texelMat,
    stats: { size: S, covered: Math.round((covered / N) * 1000) / 1000, overlapTexels: overlap, ...(texelShaded ? { perTexel: true } : {}) },
  };
}

// ---- minimal PNG (8-bit RGB, filter 'Sub' per row)
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
export function png(rgb, w, h, ch = 3) { // ch 3 = RGB, 4 = RGBA
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) {
    const r = y * (w * ch + 1); raw[r] = 1; // Sub filter
    for (let x = 0; x < w * ch; x++) raw[r + 1 + x] = (rgb[y * w * ch + x] - (x >= ch ? rgb[y * w * ch + x - ch] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ch === 4 ? 6 : 2; // 8-bit RGB / RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
