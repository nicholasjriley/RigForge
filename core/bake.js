// Bake per-vertex surface data into atlas textures (needs parts unwrapped by uv.js).
//   base colour (sRGB) | ORM = R ambient occlusion, G roughness, B metalness (glTF layout) | emissive (sRGB)
// Ambient occlusion is ray-cast per vertex against the whole model (three-mesh-bvh), then interpolated: AO is
// low-frequency, so per-vertex rays are ~50x cheaper than per-texel with no visible loss at game resolutions.
// Texels outside the charts are filled outward (dilation) so mipmaps and bilinear filtering don't bleed the background
// into chart edges. PNGs are encoded here with zlib (no image dependency).
// Each stage is a kernel: a function that does one task (a run of vertices, a band of image rows, one PNG), so
// core/bakepool.js can share the tasks between threads. With no threads there is one task, the whole job.
import zlib from 'node:zlib';
import { hyp3 } from './math.js';
import { skinShade, skinHair } from './skinmap.js';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { applyTexture } from './textures.js';
import { surfaceAt, packShapes, unpackShapes } from './sdf.js';
import { insideGrid, insideShade } from './insides.js';
import { furShade, furTint } from './fur.js';
import { grainValue, applyWear, edgeDist } from './finish.js';
import { featherShade } from './feathers.js';
import { withThreads, alloc, shared, pick, sharedTex, bands, dilateRows, toBytes } from './bakepool.js';

// ---- ambient occlusion per vertex (bind pose, all parts together so a helmet darkens the head under it)
const AO_THREADED = 1500, AO_CHUNK = 192; // vertices: fewer than this is not worth sending out; vertices per task
export function bakeAO(parts, opts = {}) {
  const nv = parts.reduce((a, p) => a + p.positions.length / 3, 0);
  return nv < AO_THREADED ? aoWith(parts, opts, null) : withThreads((run) => aoWith(parts, opts, run));
}
function aoWith(parts, { rays = 32, strength = 1 } = {}, run) {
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
  const bvh = new MeshBVH(g, run ? { useSharedArrayBuffer: true } : {}); // (built once; the threads read the same tree)
  const out = alloc(Float32Array, nv, run), J = { parts, rays, strength, reach, eps, out, chunk: run ? AO_CHUNK : nv }, n = Math.ceil(nv / J.chunk);
  if (run) run('ao', () => ({ ...J, parts: pick(parts, ['positions', 'normals']), pos: shared(pos), tree: { ...MeshBVH.serialize(bvh, { cloneBuffers: false }), index: shared(g.index.array) } }), n, aoTasks(J, bvh));
  else if (nv) aoTasks(J, bvh)(0);
  let at = 0;
  return parts.map((p) => out.slice(at, at += p.positions.length / 3));
}
function aoKernel(J) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(J.pos, 3));
  return aoTasks(J, MeshBVH.deserialize(J.tree, g));
}
function aoTasks({ parts, rays, strength, reach, eps, out, chunk }, bvh) {
  const ray = new THREE.Ray();
  // fixed cosine-weighted hemisphere directions about +Z (Fibonacci spiral), rotated onto each normal
  const dirs = [];
  for (let k = 0; k < rays; k++) {
    const r = Math.sqrt((k + 0.5) / rays), phi = k * 2.399963229728653;
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - r * r)]);
  }
  return (task) => {
    let at = 0; // the part's first vertex in `out`
    for (const p of parts) {
      const n = p.positions.length / 3;
      for (let i = Math.max(0, task * chunk - at), to = Math.min(n, (task + 1) * chunk - at); i < to; i++) out[at + i] = one(p, i);
      at += n;
    }
  };
  function one(p, i) {
      const N = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]];
      const t = Math.abs(N[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let a = [N[1] * t[2] - N[2] * t[1], N[2] * t[0] - N[0] * t[2], N[0] * t[1] - N[1] * t[0]];
      const al = hyp3(a[0], a[1], a[2]) || 1; a = a.map((x) => x / al);
      const b = [N[1] * a[2] - N[2] * a[1], N[2] * a[0] - N[0] * a[2], N[0] * a[1] - N[1] * a[0]];
      ray.origin.set(p.positions[i * 3] + N[0] * eps, p.positions[i * 3 + 1] + N[1] * eps, p.positions[i * 3 + 2] + N[2] * eps);
      let occ = 0;
      for (const d of dirs) {
        ray.direction.set(a[0] * d[0] + b[0] * d[1] + N[0] * d[2], a[1] * d[0] + b[1] * d[1] + N[1] * d[2], a[2] * d[0] + b[2] * d[1] + N[2] * d[2]);
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
        if (hit) occ += 1 - hit.distance / reach;
      }
      return 1 - strength * Math.min(1, (occ / rays) * 1.6);
  }
}

// ---- rasterise + dilate
// sdfOf[pi]: the part's SDF ({shapes, shell, edge, fleshMat}; null for solids). With it, colour and material are
// evaluated PER TEXEL from the shapes (paint as sharp as the texture: brows, lashes, an iris, piping), not
// interpolated from the vertices. matIndexOf: material key -> material-table index.
// fur: {cfg: [furConfig or null per material index], inBase}: strands along each part's .flow (core/fur.js) shade the
// base colour (inBase false = not applied here: the caller applies .fur.mul itself, after a painted texture) and
// light a sheen colour texture. -> also texelMat (the material index of every texel, -1 = none).
// skin: {cfg: [skinTexel or null per material index], seeds: growSeeds()}: add_skin (core/skinmap.js), from each part's .sk.
// finish: {cfg: [finishConfig or null per material index], edges: wearEdges(parts)}: wood grain / brushing along each
// part's .grain and edge wear, grime and scratches (core/finish.js). Grain shares fur's multiplier (.fur.mul).
const TEX_THREADED = 256; // atlas size: smaller bakes stay on the main thread
export function bakeTextures(parts, opts = {}) {
  return (opts.size ?? 1024) < TEX_THREADED ? texturesWith(parts, opts, null) : withThreads((run) => texturesWith(parts, opts, run));
}
function texturesWith(parts, { size = 1024, ao = null, dilate = 8, textures = null, sdfOf = null, matIndexOf = null, fur = null, finish = null, skin = null, insides = null } = {}, run) {
  const S = size, N = S * S, f3 = () => alloc(Float32Array, N * 3, run);
  let lo = Infinity, hi = -Infinity;
  for (const p of parts) for (const x of p.positions) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  // uvDepth (paper atlas): where triangles share texels, the shallowest surface keeps them (within depthTol of it)
  const J = { S, parts, ao, textures, sdfOf, matIndexOf, fur, finish, skin, insides, dilate, far: (hi - lo) * 0.01, bands: bands(S, run),
    base: f3(), orm: f3(), emi: f3(), wpos: f3(), owner: alloc(Int32Array, N, run).fill(-1), texelMat: alloc(Int16Array, N, run).fill(-1),
    furMul: fur || finish || skin ? alloc(Float32Array, N, run).fill(1) : null, shn: fur || skin?.hair ? f3() : null,
    zbuf: parts.some((p) => p.uvDepth) ? alloc(Float32Array, N, run).fill(Infinity) : null };
  const go = (name, kernel, job, data, n) => { const task = kernel(job); return run ? run(name, data, n, task) : Array.from({ length: n }, (_, i) => task(i)); };
  const R = go('colour', colourTasks, J, () => packColour(J), J.bands.length);
  const sum = (k) => R.reduce((a, r) => a + r[k], 0), any = (k) => R.some((r) => r[k]);
  const anyEmissive = any('anyEmissive'), anySheen = any('anySheen'), texelShaded = sum('texelShaded');
  // dilate: grow chart edges outward so filtering never samples the empty background; then to bytes, then to PNG
  const u8 = () => alloc(Uint8Array, N * 3, run);
  const D = { S, dilate, bands: J.bands, owner: J.owner, base: J.base, orm: J.orm, emi: anyEmissive ? J.emi : null, shn: anySheen ? J.shn : null, furMul: J.furMul,
    bytes: [u8(), u8(), anyEmissive ? u8() : null, anySheen ? u8() : null] };
  const covered = go('grow', growTasks, D, () => D, D.bands.length).reduce((a, c) => a + c, 0);
  const imgs = D.bytes.filter(Boolean), Z = { S, imgs }, pngs = go('png', pngTasks, Z, () => Z, imgs.length).map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength));
  return {
    base: pngs[0], orm: pngs[1], emissive: anyEmissive ? pngs[2] : null, sheen: anySheen ? pngs.at(-1) : null,
    fur: J.furMul ? { mul: J.furMul, texels: sum('furTexels'), feathers: sum('featherTexels'), grain: sum('grainTexels'), wear: sum('wearTexels'), worn: sum('wornTexels'), ...(skin ? { skin: sum('skinTexels') } : {}) } : null, texelMat: J.texelMat,
    stats: { size: S, covered: Math.round((covered / N) * 1000) / 1000, overlapTexels: sum('overlap'), ...(texelShaded ? { perTexel: true } : {}) },
  };
}
// what a thread needs of the colour job: shapes hold functions, so they are packed (core/sdf.js) and prepared again there
function packColour(J) {
  return { ...J, parts: pick(J.parts, ['uv', 'indices', 'colors', 'pbr', 'emis', 'positions', 'normals', 'mats', 'uvDepth', 'flow', 'grain', 'fsize', 'sk']), ...(J.skin ? { skin: { ...J.skin, seeds: sharedSeeds(J.skin.seeds) } } : {}),
    ao: J.ao && J.ao.map(shared), textures: J.textures && J.textures.map(sharedTex),
    sdfOf: J.sdfOf && J.sdfOf.map((s) => (s ? { edge: s.edge, fleshMat: s.fleshMat, ...packShapes(s.shapes, s.shell) } : null)),
    finish: J.finish && { ...J.finish, edges: J.finish.edges ? J.finish.edges.map((e) => (e ? e.data : null)) : null } };
}
export const sharedSeeds = (g) => (g?.n ? { ...g, D: shared(g.D), table: shared(g.table), items: shared(g.items), levels: shared(g.levels) } : null);
const colourKernel = (J) => colourTasks({ ...J, sdfOf: J.sdfOf && J.sdfOf.map((s) => (s ? { ...s, ...unpackShapes(s) } : null)),
  finish: J.finish && { ...J.finish, edges: J.finish.edges && J.finish.edges.map((e) => (e ? { dist: edgeDist(e) } : null)) } });
// the triangles' image rows [first, last] per part, so a band skips the others quickly
export function triRows(parts, S) {
  return parts.map(({ uv, indices: I }) => {
    const r = new Int32Array((I.length / 3) * 2);
    for (let t = 0; t < I.length; t += 3) { const a = uv[I[t] * 2 + 1] * S, b = uv[I[t + 1] * 2 + 1] * S, c = uv[I[t + 2] * 2 + 1] * S, k = (t / 3) * 2; r[k] = Math.max(0, Math.floor(Math.min(a, b, c))); r[k + 1] = Math.min(S - 1, Math.ceil(Math.max(a, b, c))); }
    return r;
  });
}
// one band of rows: every triangle in order, so a texel that two triangles claim ends as it would in one pass
function colourTasks(J) {
  const { S, parts, ao, textures, sdfOf, matIndexOf, fur, finish, skin, far, base, orm, emi, wpos, owner, texelMat, furMul, shn, zbuf } = J;
  const rows = triRows(parts, S), within = J.insides ? insideGrid(J.insides) : null;
  return (task) => {
  const [Y0, Y1] = J.bands[task];
  const anyTex = textures && textures.some(Boolean);
  const gap = (lo, hi, bb) => hyp3(Math.max(bb[0][0] - hi[0], 0, lo[0] - bb[1][0]), Math.max(bb[0][1] - hi[1], 0, lo[1] - bb[1][1]), Math.max(bb[0][2] - hi[2], 0, lo[2] - bb[1][2]));
  let texelShaded = 0;
  let furTexels = 0, featherTexels = 0, anySheen = false, grainTexels = 0, wearTexels = 0, wornTexels = 0, skinTexels = 0;
  const unit = (F, v, w) => { const a = [w[0] * F[v[0] * 3] + w[1] * F[v[1] * 3] + w[2] * F[v[2] * 3], w[0] * F[v[0] * 3 + 1] + w[1] * F[v[1] * 3 + 1] + w[2] * F[v[2] * 3 + 1], w[0] * F[v[0] * 3 + 2] + w[1] * F[v[1] * 3 + 2] + w[2] * F[v[2] * 3 + 2]], l = hyp3(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; };
  // Overlap = a texel claimed by two surface points far apart (two charts on top of each other); neighbouring
  // triangles of one chart sharing an edge texel don't count.
  const depthTol = far * 0.02;
  let overlap = 0, anyEmissive = false;
  parts.forEach((p, pi) => {
    const { uv, indices: I, colors: C, pbr, emis, positions: Pp, normals: Nn, mats: M, uvDepth: Z, flow: Fl, grain: Gr } = p, A = ao?.[pi];
    const sdf = sdfOf?.[pi] || null, subsets = new Map(), tr = rows[pi];
    for (let t = 0; t < I.length; t += 3) {
      if (tr[(t / 3) * 2] >= Y1 || tr[(t / 3) * 2 + 1] < Y0) continue;
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      let near = null, te = 0;
      if (sdf) { // the shapes that can colour this triangle, and the texel's size on the surface
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const i of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], Pp[i * 3 + k]); hi[k] = Math.max(hi[k], Pp[i * 3 + k]); }
        const e1 = [0, 1, 2].map((k) => Pp[v[1] * 3 + k] - Pp[v[0] * 3 + k]), e2 = [0, 1, 2].map((k) => Pp[v[2] * 3 + k] - Pp[v[0] * 3 + k]);
        const aw = 0.5 * hyp3(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
        te = Math.min(sdf.edge, Math.max(0.0004, Math.sqrt(aw / (Math.abs(d) * 0.5))));
        const key = [];
        sdf.shapes.forEach((sh, si) => { if (sh.mode !== 'subtract' && sh.mode !== 'intersect' && sh.mode !== 'shell' && gap(lo, hi, sh.aabb) <= sh.k * 2 + te * 3) key.push(si); });
        const ks = key.join(',');
        near = subsets.get(ks);
        if (!near) { near = key.map((si) => sdf.shapes[si]); subsets.set(ks, near); }
      }
      const x0 = Math.max(0, Math.floor(Math.min(...x))), x1 = Math.min(S - 1, Math.ceil(Math.max(...x)));
      const y0 = Math.max(Y0, tr[(t / 3) * 2]), y1 = Math.min(Y1 - 1, tr[(t / 3) * 2 + 1]);
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const w1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d;
        const w2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d;
        const w0 = 1 - w1 - w2;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const o = py * S + px, w = [w0, w1, w2];
        if (zbuf) { const z = Z ? w0 * Z[v[0]] + w1 * Z[v[1]] + w2 * Z[v[2]] : 0; if (z > zbuf[o] + depthTol) continue; if (z < zbuf[o]) zbuf[o] = z; }
        const wp = [0, 1, 2].map((k) => w[0] * Pp[v[0] * 3 + k] + w[1] * Pp[v[1] * 3 + k] + w[2] * Pp[v[2] * 3 + k]);
        if (owner[o] >= 0 && hyp3(wp[0] - wpos[o * 3], wp[1] - wpos[o * 3 + 1], wp[2] - wpos[o * 3 + 2]) > far) overlap++;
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
            const fl = hyp3(fx, fy, fz) || 1;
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
          const kc = skin && mi >= 0 && p.sk && Fl ? skin.cfg[mi] : null; // add_skin (core/skinmap.js)
          if (kc) {
            furMul[o] = skinShade(skin.seeds, kc, p, v, w, wp, unit(Fl, v, w), unit(Nn, v, w), base, orm, o); skinTexels++;
            const hr = shn ? skinHair() * 0.3 : 0; if (hr > 0.01) { anySheen = true; for (let k = 0; k < 3; k++) shn[o * 3 + k] = hr * (0.45 + 0.55 * base[o * 3 + k]); }
          }
          const nc = finish && mi >= 0 ? finish.cfg[mi] : null;
          if (nc) {
            const gd = Gr ? unit(Gr, v, w) : null;
            if (nc.wear) { wearTexels++; const ed = finish.edges?.[pi]; if (applyWear(base, orm, o, wp, gd, ed ? ed.dist(wp[0], wp[1], wp[2]) : Infinity, nc.wear) > 0.5) wornTexels++; }
            if (nc.grain && gd) { const s = grainValue(wp, gd, nc.grain); furMul[o] = 1 + nc.grain.contrast * s; orm[o * 3 + 1] = Math.max(0.04, Math.min(1, orm[o * 3 + 1] + nc.grain.rough * s)); grainTexels++; }
          }
        }
        if (within && insideShade(within, mi, wp, unit(Nn, v, w), base, emi, o)) anyEmissive = true; // add_insides (core/insides.js)
      }
    }
  });
  if (furMul && (fur || finish || skin).inBase !== false) for (let o = Y0 * S; o < Y1 * S; o++) if (furMul[o] !== 1) for (let k = 0; k < 3; k++) base[o * 3 + k] *= furTint(furMul[o], k);
  return { overlap, anyEmissive, anySheen, texelShaded, furTexels, featherTexels, grainTexels, wearTexels, wornTexels, skinTexels };
  };
}
// one band of rows: dilated and turned into bytes. It works on a copy with `dilate` more rows on each side. Another
// thread may be writing its own dilated texels into those rows, but only into empty ones, and those are never read here.
// -> how many of the band's texels the charts covered
function growTasks({ S, dilate, bands, owner, base, orm, emi, shn, furMul, bytes }) {
  return (task) => {
    const [Y0, Y1] = bands[task], a = Math.max(0, Y0 - dilate), b = Math.min(S, Y1 + dilate), rows = b - a, n = rows * S, from = (Y0 - a) * S, len = (Y1 - Y0) * S;
    const L = [base, orm, emi, shn].map((x) => (x ? x.slice(a * S * 3, b * S * 3) : null)), F = furMul ? furMul.slice(a * S, b * S) : null, on = L.filter(Boolean), acc = new Float32Array(3);
    const filled = new Uint8Array(n); let covered = 0;
    for (let o = 0; o < n; o++) if (owner[a * S + o] >= 0) { filled[o] = 1; if (o >= from && o < from + len) covered++; }
    dilateRows(filled, S, rows, dilate, (o, nb, c) => {
      for (const X of on) {
        acc[0] = acc[1] = acc[2] = 0;
        for (let i = 0; i < c; i++) { const q = nb[i] * 3; acc[0] += X[q]; acc[1] += X[q + 1]; acc[2] += X[q + 2]; }
        X[o * 3] = acc[0] / c; X[o * 3 + 1] = acc[1] / c; X[o * 3 + 2] = acc[2] / c;
      }
      if (F) { let fm = 0; for (let i = 0; i < c; i++) fm += F[nb[i]]; F[o] = fm / c; }
    });
    L.forEach((X, k) => { if (X) toBytes(X, from * 3, bytes[k], Y0 * S * 3, len * 3); });
    if (F) for (let o = from; o < from + len; o++) if (owner[a * S + o] < 0) furMul[a * S + o] = F[o]; // (the caller tints a painted texture with it)
    return covered;
  };
}
const pngTasks = ({ S, imgs }) => (i) => png(imgs[i], S, S);
export const KERNELS = { ao: aoKernel, colour: colourKernel, grow: growTasks, png: pngTasks };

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
