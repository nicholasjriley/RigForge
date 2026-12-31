// Detail normal map for baked exports. The mesh is a simplified shell of the SDF, so everything finer than its
// triangles is lost: seams, cords, nostrils, the lumps of displaced fur. But the SDF is still there - it is the
// "high-poly" model - so each texel takes its normal from the field's gradient at that point. On top comes material
// bump: procedural height (fur strands, cloth weave, cord ribs, grain) or an image texture's light/dark as height.
// Normals are stored in tangent space against per-vertex tangents that are written to the GLB (TANGENT), so every
// renderer rebuilds exactly the frame the bake used.
import { makeField, fbm3, packShapes, unpackShapes } from './sdf.js';
import { hyp2, hyp3 } from './math.js';
import { png, triRows, sharedSeeds } from './bake.js';
import { skinSlope, SLOPE } from './skinmap.js';
import { withThreads, alloc, shared, pick, sharedTex, bands, dilateRows, toBytes } from './bakepool.js';
import { triplanar } from './textures.js';
import { furHeight } from './fur.js';
import { grainHeight } from './finish.js';
import { tilesNear, featherHeightAt, featherClass } from './feathers.js';

// ---- per-vertex tangents from the UV atlas: xyz = direction of +u on the surface, w = handedness (glTF TANGENT)
export function computeTangents(part) {
  const { positions: P, normals: N, uv, indices: I } = part, n = P.length / 3;
  const T = new Float32Array(n * 3), Bt = new Float32Array(n * 3), out = new Float32Array(n * 4);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const du1 = uv[b * 2] - uv[a * 2], dv1 = uv[b * 2 + 1] - uv[a * 2 + 1], du2 = uv[c * 2] - uv[a * 2], dv2 = uv[c * 2 + 1] - uv[a * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-14) continue;
    const r = 1 / det;
    for (let k = 0; k < 3; k++) {
      const tk = (e1[k] * dv2 - e2[k] * dv1) * r, bk = (e2[k] * du1 - e1[k] * du2) * r;
      for (const v of [a, b, c]) { T[v * 3 + k] += tk; Bt[v * 3 + k] += bk; }
    }
  }
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    let tx = T[i * 3], ty = T[i * 3 + 1], tz = T[i * 3 + 2];
    const d = tx * nx + ty * ny + tz * nz;
    tx -= nx * d; ty -= ny * d; tz -= nz * d;
    let l = hyp3(tx, ty, tz);
    if (l < 1e-10) { // no usable UV direction here: any perpendicular
      const ax = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      tx = ny * ax[2] - nz * ax[1]; ty = nz * ax[0] - nx * ax[2]; tz = nx * ax[1] - ny * ax[0]; l = hyp3(tx, ty, tz) || 1;
    }
    tx /= l; ty /= l; tz /= l;
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    out[i * 4] = tx; out[i * 4 + 1] = ty; out[i * 4 + 2] = tz;
    out[i * 4 + 3] = cx * Bt[i * 3] + cy * Bt[i * 3 + 1] + cz * Bt[i * 3 + 2] < 0 ? -1 : 1;
  }
  return out;
}

// ---- procedural bump: height in metres at a bind-pose point. scale = feature size (m), depth = relief (m)
const TAU = Math.PI * 2;
export const BUMPS = {
  noise: { scale: 0.02, depth: 0.002, f: (s, d) => (p) => d * 0.5 * fbm3(p[0] / s, p[1] / s, p[2] / s, 3) },
  grain: { scale: 0.003, depth: 0.0005, f: (s, d) => (p) => d * 0.5 * fbm3(p[0] / s, p[1] / s, p[2] / s, 2) },
  weave: { scale: 0.004, depth: 0.0006, f: (s, d) => (p) => { const x = Math.sin((TAU * p[0]) / s), y = Math.sin((TAU * p[1]) / s), z = Math.sin((TAU * p[2]) / s); return d * 0.33 * (x * y + y * z + z * x); } },
  // strands hanging along Y: fine ridged noise stretched 7x, over larger clumps
  fur: { scale: 0.004, depth: 0.003, f: (s, d) => (p) => d * (0.65 * (1 - Math.abs(fbm3(p[0] / s, p[1] / (s * 7), p[2] / s, 2))) + 0.35 * fbm3(p[0] / (s * 4), p[1] / (s * 9), p[2] / (s * 4), 2)) },
  hair: { scale: 0.0025, depth: 0.0018, f: (s, d) => (p) => d * (0.8 * (1 - Math.abs(fbm3(p[0] / s, p[1] / (s * 16), p[2] / s, 2))) + 0.2 * fbm3(p[0] / (s * 6), p[1] / (s * 20), p[2] / (s * 6), 1)) },
  ribs: { scale: 0.012, depth: 0.002, f: (s, d) => (p) => d * 0.5 * (1 + Math.cos((TAU * p[1]) / s)) }, // cords running round (level ridges)
  leather: { scale: 0.006, depth: 0.0006, f: (s, d) => (p) => { const v = 1 - Math.abs(fbm3(p[0] / s, p[1] / s, p[2] / s, 2)); return d * v * v; } },
};
export function bumpFn(def) {
  if (!def) return null;
  const B = BUMPS[def.type];
  if (!B) throw new Error(`unknown bump '${def.type}' (bumps: ${Object.keys(BUMPS).join(', ')})`);
  const f = B.f(def.scale ?? B.scale, def.depth ?? B.depth);
  f.def = def; // (a function can't be sent to a bake thread: it gets this and makes its own)
  return f;
}

function boxGap(lo, hi, bb) {
  const dx = Math.max(bb[0][0] - hi[0], 0, lo[0] - bb[1][0]), dy = Math.max(bb[0][1] - hi[1], 0, lo[1] - bb[1][1]), dz = Math.max(bb[0][2] - hi[2], 0, lo[2] - bb[1][2]);
  return hyp3(dx, dy, dz);
}

// parts: unwrapped parts (uv, tangents). shapesOf[pi]: the part's prepared SDF shapes (null for solids).
// materials[mi]: {bump?: fn, tex?: {img, scale, bump}, fur?: furConfig} per material-table index. -> PNG bytes + stats
// fur: strand relief along the part's .flow (core/fur.js). texelMat: the colour bake's material index per texel (same
// size), so painted marks of another material (a skin nose on a fur head) keep their own relief.
export function bakeNormals(parts, opts = {}) {
  return (opts.size ?? 1024) < 256 ? normalsWith(parts, opts, null) : withThreads((run) => normalsWith(parts, opts, run)); // (the threads: core/bakepool.js)
}
function normalsWith(parts, { size = 1024, shapesOf = [], materials = [], dilate = 8, sdf = true, texelMat = null, skin = null } = {}, run) {
  const S = size, N = S * S, t0 = Date.now();
  const J = { S, parts, shapesOf, materials, dilate, sdf, texelMat, skin, bands: bands(S, run), out: alloc(Float32Array, N * 3, run), filledA: alloc(Uint8Array, N, run), bytes: alloc(Uint8Array, N * 3, run) };
  for (let o = 0; o < N; o++) { J.out[o * 3] = 0.5; J.out[o * 3 + 1] = 0.5; J.out[o * 3 + 2] = 1; }
  const go = (name, kernel, job, data) => { const task = kernel(job); return run ? run(name, data, J.bands.length, task) : J.bands.map((_, i) => task(i)); };
  const R = go('normal', normalTasks, J, () => packNormal(J));
  const D = { S, dilate, bands: J.bands, out: J.out, filledA: J.filledA, bytes: J.bytes };
  go('normalGrow', normalGrow, D, () => D);
  const sum = (k) => R.reduce((a, r) => a + r[k], 0);
  return { normal: png(J.bytes, S, S), stats: { size: S, texels: sum('texels'), sdfTexels: sum('sdfTexels'), bumpTexels: sum('bumpTexels'), maxTilt: Math.round(R.reduce((a, r) => Math.max(a, r.maxTilt), 0) * 100) / 100, ms: Date.now() - t0 } };
}
const packNormal = (J) => ({ ...J, parts: pick(J.parts, ['uv', 'indices', 'positions', 'normals', 'mats', 'tangents', 'flow', 'grain', 'fsize', 'sk']), ...(J.skin ? { skin: { ...J.skin, seeds: sharedSeeds(J.skin.seeds) } } : {}), texelMat: J.texelMat && shared(J.texelMat),
  shapesOf: J.sdf ? J.shapesOf.map((s) => (s ? packShapes(s) : null)) : [],
  materials: J.materials.map((m) => (m ? { ...m, bump: m.bump ? m.bump.def : null, tex: sharedTex(m.tex) } : m)) });
const normalKernel = (J) => normalTasks({ ...J, shapesOf: J.shapesOf.map((s) => (s ? unpackShapes(s).shapes : null)), materials: J.materials.map((m) => (m ? { ...m, bump: bumpFn(m.bump) } : m)) });
// one band of image rows, every triangle in order (as colourTasks in core/bake.js)
function normalTasks({ S, parts, shapesOf, materials, sdf, texelMat, skin, bands, out, filledA }) {
  const rows = triRows(parts, S), smp = new Float32Array(3);
  return (task) => {
  const [Y0, Y1] = bands[task];
  let texels = 0, sdfTexels = 0, bumpTexels = 0, maxTilt = 0;
  parts.forEach((p, pi) => {
    const { uv, indices: I, positions: Pp, normals: Nn, mats: M, tangents: Tg, flow: Fl, grain: Gr } = p;
    const shapes = sdf ? shapesOf[pi] : null;
    const fieldCache = new Map(), tr = rows[pi];
    for (let t = 0; t < I.length; t += 3) {
      if (tr[(t / 3) * 2] >= Y1 || tr[(t / 3) * 2 + 1] < Y0) continue;
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      // texel size on the surface, and the few shapes that matter near this triangle
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const i of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], Pp[i * 3 + k]); hi[k] = Math.max(hi[k], Pp[i * 3 + k]); }
      const e1 = [0, 1, 2].map((k) => Pp[v[1] * 3 + k] - Pp[v[0] * 3 + k]), e2 = [0, 1, 2].map((k) => Pp[v[2] * 3 + k] - Pp[v[0] * 3 + k]);
      const aw = 0.5 * hyp3(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
      const texel = Math.sqrt(aw / (Math.abs(d) * 0.5)), h = Math.min(0.004, Math.max(0.0006, texel * 0.75));
      let field = null;
      if (shapes) {
        const key = [];
        shapes.forEach((s, si) => { if (s.mode === 'paint') return; if (s.mode === 'shell' || s.mode === 'intersect' || boxGap(lo, hi, s.aabb) <= s.k + h * 3) key.push(si); });
        const ks = key.join(',');
        field = fieldCache.get(ks);
        if (!field) { field = makeField(key.map((si) => shapes[si])); fieldCache.set(ks, field); }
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
        const lerp3 = (A, st, k) => w0 * A[v[0] * st + k] + w1 * A[v[1] * st + k] + w2 * A[v[2] * st + k];
        const wp = [lerp3(Pp, 3, 0), lerp3(Pp, 3, 1), lerp3(Pp, 3, 2)];
        let nx = lerp3(Nn, 3, 0), ny = lerp3(Nn, 3, 1), nz = lerp3(Nn, 3, 2);
        let l = hyp3(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        let tx = lerp3(Tg, 4, 0), ty = lerp3(Tg, 4, 1), tz = lerp3(Tg, 4, 2);
        const td = tx * nx + ty * ny + tz * nz; tx -= nx * td; ty -= ny * td; tz -= nz * td;
        l = hyp3(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
        const hw = Tg[v[w0 >= w1 && w0 >= w2 ? 0 : w1 >= w2 ? 1 : 2] * 4 + 3];
        const bx = (ny * tz - nz * ty) * hw, by = (nz * tx - nx * tz) * hw, bz = (nx * ty - ny * tx) * hw;
        // detail normal in world space: the SDF's gradient here, if it agrees with the mesh within ~75 degrees
        let dx = nx, dy = ny, dz = nz;
        if (field) {
          const f0 = field([wp[0] + h, wp[1] - h, wp[2] - h]), f1 = field([wp[0] - h, wp[1] - h, wp[2] + h]), f2 = field([wp[0] - h, wp[1] + h, wp[2] - h]), f3 = field([wp[0] + h, wp[1] + h, wp[2] + h]);
          const gx = f0 - f1 - f2 + f3, gy = -f0 - f1 + f2 + f3, gz = -f0 + f1 - f2 + f3, gl = hyp3(gx, gy, gz);
          if (gl > 1e-12 && (gx * nx + gy * ny + gz * nz) / gl > 0.25) { dx = gx / gl; dy = gy / gl; dz = gz / gl; sdfTexels++; }
        }
        // material bump: slope of the height field along the two tangent directions
        const tm = texelMat ? texelMat[o] : -1;
        const mat = tm >= 0 ? materials[tm] : M ? materials[M[v[w0 >= w1 && w0 >= w2 ? 0 : w1 >= w2 ? 1 : 2]]] : null;
        const fc = mat?.fur && Fl ? mat.fur : null;
        const gc = mat?.grain && Gr ? mat.grain : null;
        const tc = mat?.feather && Fl ? mat.feather : null;
        if (mat && (mat.bump || mat.tex?.bump || fc || gc)) {
          const e = Math.max(0.0004, texel * 0.6), nn = [nx, ny, nz];
          let fl = null;
          if (fc) { fl = [lerp3(Fl, 3, 0), lerp3(Fl, 3, 1), lerp3(Fl, 3, 2)]; const ll = hyp3(fl[0], fl[1], fl[2]) || 1; fl[0] /= ll; fl[1] /= ll; fl[2] /= ll; }
          let gl = null;
          if (gc) { gl = [lerp3(Gr, 3, 0), lerp3(Gr, 3, 1), lerp3(Gr, 3, 2)]; const ll = hyp3(gl[0], gl[1], gl[2]) || 1; gl[0] /= ll; gl[1] /= ll; gl[2] /= ll; }
          const height = (q) => {
            let hh = mat.bump ? mat.bump(q) : 0;
            if (fc) hh += furHeight(q, fl, fc);
            if (gc) hh += grainHeight(q, gl, gc);
            if (mat.tex?.bump) { triplanar(mat.tex, q, nn, smp); hh += mat.tex.bump * (0.2126 * smp[0] + 0.7152 * smp[1] + 0.0722 * smp[2]); }
            return hh;
          };
          const s1 = (height([wp[0] + tx * e, wp[1] + ty * e, wp[2] + tz * e]) - height([wp[0] - tx * e, wp[1] - ty * e, wp[2] - tz * e])) / (2 * e);
          const s2 = (height([wp[0] + bx * e, wp[1] + by * e, wp[2] + bz * e]) - height([wp[0] - bx * e, wp[1] - by * e, wp[2] - bz * e])) / (2 * e);
          dx -= s1 * tx + s2 * bx; dy -= s1 * ty + s2 * by; dz -= s1 * tz + s2 * bz;
          bumpTexels++;
        }
        if (tc) {
          const c = featherClass(tc, p.fsize ? p.fsize[v[w0 >= w1 && w0 >= w2 ? 0 : w1 >= w2 ? 1 : 2]] : 1);
          const f = [lerp3(Fl, 3, 0), lerp3(Fl, 3, 1), lerp3(Fl, 3, 2)], fl = hyp3(f[0], f[1], f[2]) || 1; f[0] /= fl; f[1] /= fl; f[2] /= fl;
          const nn = [nx, ny, nz], list = new Float64Array(480), cnt = tilesNear(wp, f, nn, c.width, list), e = Math.max(0.0004, texel * 0.6);
          const sa = (featherHeightAt(list, cnt, e, 0, c) - featherHeightAt(list, cnt, -e, 0, c)) / (2 * e), sb = (featherHeightAt(list, cnt, 0, e, c) - featherHeightAt(list, cnt, 0, -e, c)) / (2 * e);
          const sx = ny * f[2] - nz * f[1], sy = nz * f[0] - nx * f[2], sz = nx * f[1] - ny * f[0];
          const lim = (x) => Math.max(-1.2, Math.min(1.2, x)); // (a tile's edge is a step: keep the tilt sane)
          dx -= lim(sa) * f[0] + lim(sb) * sx; dy -= lim(sa) * f[1] + lim(sb) * sy; dz -= lim(sa) * f[2] + lim(sb) * sz;
          bumpTexels++;
        }
        const kc = skin && p.sk && Fl ? skin.cfg[tm >= 0 ? tm : M ? M[v[w0 >= w1 && w0 >= w2 ? 0 : w1 >= w2 ? 1 : 2]] : -1] : null;
        if (kc) { // add_skin (core/skinmap.js)
          const f = [lerp3(Fl, 3, 0), lerp3(Fl, 3, 1), lerp3(Fl, 3, 2)], fl = hyp3(f[0], f[1], f[2]) || 1; f[0] /= fl; f[1] /= fl; f[2] /= fl;
          const s = skinSlope(skin.seeds, kc, p, v, w, wp, f, [nx, ny, nz], Math.max(0.0003, texel * 1.05));
          dx -= SLOPE[0] * f[0] + SLOPE[1] * s[0]; dy -= SLOPE[0] * f[1] + SLOPE[1] * s[1]; dz -= SLOPE[0] * f[2] + SLOPE[1] * s[2];
          bumpTexels++;
        }
        let ox = dx * tx + dy * ty + dz * tz, oy = dx * bx + dy * by + dz * bz, oz = Math.max(0.15, dx * nx + dy * ny + dz * nz);
        l = hyp3(ox, oy, oz); ox /= l; oy /= l; oz /= l;
        maxTilt = Math.max(maxTilt, hyp2(ox, oy));
        out[o * 3] = 0.5 + 0.5 * ox; out[o * 3 + 1] = 0.5 + 0.5 * oy; out[o * 3 + 2] = 0.5 + 0.5 * oz;
        if (!filledA[o]) { filledA[o] = 1; texels++; }
      }
    }
  });
  return { texels, sdfTexels, bumpTexels, maxTilt };
  };
}
// one band of rows: chart edges dilated so filtering never pulls in the flat background, then to bytes (as growTasks in core/bake.js)
function normalGrow({ S, dilate, bands, out, filledA, bytes }) {
  return (task) => {
    const [Y0, Y1] = bands[task], a = Math.max(0, Y0 - dilate), b = Math.min(S, Y1 + dilate);
    const X = out.slice(a * S * 3, b * S * 3), filled = filledA.slice(a * S, b * S);
    dilateRows(filled, S, b - a, dilate, (o, nb, c) => {
      let r = 0, g = 0, l = 0;
      for (let i = 0; i < c; i++) { const q = nb[i] * 3; r += X[q]; g += X[q + 1]; l += X[q + 2]; }
      X[o * 3] = r / c; X[o * 3 + 1] = g / c; X[o * 3 + 2] = l / c;
    });
    toBytes(X, (Y0 - a) * S * 3, bytes, Y0 * S * 3, (Y1 - Y0) * S * 3);
  };
}
export const KERNELS = { normal: normalKernel, normalGrow };
