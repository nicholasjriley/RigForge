// Paint on pictures (the 'views' template layout): the template is six straight-on pictures of the model (front, back,
// left side, right side, top, underneath) plus a close-up of the face, like a character turnaround sheet. A person or an
// image model paints over the pictures; projectViews() carries the paint back onto the model: every texel of the bake
// atlas takes its colour from the views that see it, most from the one that faces it squarely. The atlas (the upright
// cube atlas the export already uses for a painted doc) is never shown to anyone.
//   - one scale for the six views, twice that for the face; packed on a square sheet, each view under its name
//   - drawn by a small z-buffer rasteriser (orthographic), so the same numbers map sheet pixels <-> surface points
//   - a texel no view sees (under the chin, between the legs, inside a basket) takes the nearest painted colour within
//     a few centimetres, else it keeps the model's own colour
import { unwrapAtlas, skyline } from './uv.js';
import { noWebs } from './membrane.js';
import { bakeTextures } from './bake.js';
import { decodePng } from './textures.js';
import { labeller, labelColor, atlasKey, REGION_OF } from './template.js';

// a: the world direction of image x, b: of image DOWN, c: towards the camera (a x -b = c: never mirrored)
const VIEW_DEFS = [
  { name: 'front', a: [1, 0, 0], b: [0, -1, 0], c: [0, 0, 1] },
  { name: 'back', a: [-1, 0, 0], b: [0, -1, 0], c: [0, 0, -1] },
  { name: 'left side', a: [0, 0, -1], b: [0, -1, 0], c: [1, 0, 0] }, // (the model's left, +x: where the .L parts are)
  { name: 'right side', a: [0, 0, 1], b: [0, -1, 0], c: [-1, 0, 0] },
  { name: 'top', a: [1, 0, 0], b: [0, 0, 1], c: [0, 1, 0] }, // (front at the bottom of the picture)
  { name: 'underneath', a: [1, 0, 0], b: [0, 0, -1], c: [0, -1, 0] }, // (front at the top)
];
const FACE_SCALES = [2.5, 2, 1.75, 1.5, 1.25]; // the face close-up, times the other views' scale: the one that fills the sheet best
const dot = (p, i, v) => p[i] * v[0] + p[i + 1] * v[1] + p[i + 2] * v[2];
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const BG = [128, 128, 128];

// The sheet: where each view sits and how it maps the world. Deterministic from the model (its box, its head).
// views[i] = { name, a, b, c, lo: [a min, b min], ext: [a extent, b extent] (metres), scale (px/m), rect [x, y, w, h]
// (the cell), org [x, y] (the sheet pixel of lo) }
export function viewsLayout(built, { size = 1024 } = {}) {
  built = { ...built, parts: noWebs(built.parts) }; // (webs keep their own picture)
  const parts = built.parts, LB = labeller(built);
  const span = (def, only) => {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity, n = 0;
    parts.forEach((p, pi) => {
      const P = p.positions, I = p.indices;
      for (let t = 0; t < I.length; t += 3) {
        if (only && !only(pi, t)) continue;
        for (let k = 0; k < 3; k++) { const i = I[t + k] * 3, x = dot(P, i, def.a), y = dot(P, i, def.b); a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); n++; }
      }
    });
    return n ? { lo: [a0, b0], ext: [Math.max(1e-6, a1 - a0), Math.max(1e-6, b1 - b0)] } : null;
  };
  const views = VIEW_DEFS.map((d) => ({ ...d, k: 1, ...span(d) }));
  // the face: the front view cropped to the head (head, its features, the ears), when that is a smaller part of the model
  const isHead = (n) => n === 'head' || n === 'ear' || REGION_OF[n] === 'head';
  const headTri = parts.map((p, pi) => {
    const P = p.positions, I = p.indices, out = new Uint8Array(I.length / 3);
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], c = [0, 1, 2].map((k) => (P[v[0] + k] + P[v[1] + k] + P[v[2] + k]) / 3);
      const lo = [0, 1, 2].map((k) => Math.min(P[v[0] + k], P[v[1] + k], P[v[2] + k])), hi = [0, 1, 2].map((k) => Math.max(P[v[0] + k], P[v[1] + k], P[v[2] + k]));
      if (isHead(LB.names[LB.at(LB.prep(pi, lo, hi), c)[0]])) out[t / 3] = 1;
    }
    return out;
  });
  const front = views[0], hs = span(front, (pi, t) => headTri[pi][t / 3]);
  if (hs && hs.ext[0] * hs.ext[1] < front.ext[0] * front.ext[1] * 0.8) {
    const m = Math.max(hs.ext[0], hs.ext[1]) * 0.04; // a little margin round the head
    const lo = [Math.max(front.lo[0], hs.lo[0] - m), Math.max(front.lo[1], hs.lo[1] - m)];
    const hi = [Math.min(front.lo[0] + front.ext[0], hs.lo[0] + hs.ext[0] + m), Math.min(front.lo[1] + front.ext[1], hs.lo[1] + hs.ext[1] + m)];
    views.push({ ...VIEW_DEFS[0], name: 'face', k: FACE_SCALES[0], lo, ext: [hi[0] - lo[0], hi[1] - lo[1]], crop: true });
  }
  // pack: the largest scale at which every cell (picture + margin + a strip for its name) fits the square
  const pad = Math.max(4, Math.round(size / 170)), head = Math.max(14, Math.round(size / 48));
  const rects = (s) => views.map((v) => ({ w: Math.ceil(v.ext[0] * s * v.k) + pad * 2, h: Math.ceil(v.ext[1] * s * v.k) + pad * 2 + head }));
  const face = views.find((v) => v.crop);
  let lo = 0, place = null, bestFill = -1;
  for (const k of face ? FACE_SCALES : [1]) {
    if (face) face.k = k;
    let a = 0, b = size / Math.max(...views.map((v) => Math.max(v.ext[0], v.ext[1]) * v.k)), pl = null;
    for (let i = 0; i < 26; i++) { const mid = (a + b) / 2, r = skyline(rects(mid), size, { noTurn: true }); if (r) { a = mid; pl = r; } else b = mid; }
    const fill = pl ? views.reduce((t, v) => t + v.ext[0] * v.ext[1] * (a * v.k) ** 2, 0) : -1;
    if (fill > bestFill) { bestFill = fill; lo = a; place = pl; if (face) face.best = k; }
  }
  if (!place) throw new Error('views template: the views do not fit the sheet');
  if (face) { face.k = face.best; delete face.best; }
  const R = rects(lo);
  views.forEach((v, i) => { v.scale = lo * v.k; v.rect = [place[i][0], place[i][1], R[i].w, R[i].h]; v.org = [place[i][0] + pad, place[i][1] + pad + head]; });
  return { size, pad, head, views, scale: lo };
}
// what must not change between making a template and importing its painting
export const viewsKey = (L) => JSON.stringify(L.views.map((v) => [v.name, ...v.rect, ...v.org, Math.round(v.scale * 100)]));

// Draw every view of the layout: per sheet pixel the view, the part and triangle seen there, its barycentric weights
// and its depth towards the camera (-1 / empty where nothing is). parts = the atlas's parts (same triangles as built).
function raster(parts, L) {
  const S = L.size, N = S * S;
  const view = new Int8Array(N).fill(-1), part = new Int16Array(N).fill(-1), tri = new Int32Array(N).fill(-1), w1 = new Float32Array(N), w2 = new Float32Array(N), depth = new Float32Array(N).fill(-Infinity);
  L.views.forEach((v, vi) => {
    const x0c = v.org[0], y0c = v.org[1], x1c = Math.min(S, x0c + Math.ceil(v.ext[0] * v.scale)), y1c = Math.min(S, y0c + Math.ceil(v.ext[1] * v.scale));
    parts.forEach((p, pi) => {
      const P = p.positions, I = p.indices;
      for (let t = 0; t < I.length; t += 3) {
        const i = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
        const x = i.map((j) => x0c + (dot(P, j, v.a) - v.lo[0]) * v.scale), y = i.map((j) => y0c + (dot(P, j, v.b) - v.lo[1]) * v.scale), z = i.map((j) => dot(P, j, v.c));
        const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
        if (Math.abs(d) < 1e-12) continue;
        const xa = Math.max(x0c, Math.floor(Math.min(...x))), xb = Math.min(x1c - 1, Math.ceil(Math.max(...x))), ya = Math.max(y0c, Math.floor(Math.min(...y))), yb = Math.min(y1c - 1, Math.ceil(Math.max(...y)));
        for (let py = ya; py <= yb; py++) for (let px = xa; px <= xb; px++) {
          const cx = px + 0.5, cy = py + 0.5;
          const b1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d, b2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d, b0 = 1 - b1 - b2;
          if (b0 < -1e-4 || b1 < -1e-4 || b2 < -1e-4) continue;
          const o = py * S + px, dz = b0 * z[0] + b1 * z[1] + b2 * z[2];
          if (dz <= depth[o]) continue;
          depth[o] = dz; view[o] = vi; part[o] = pi; tri[o] = t; w1[o] = b1; w2[o] = b2;
        }
      }
    });
  });
  // how far inside the picture a pixel is, 0..3: 0 = empty, 1 = next to empty or on a depth step (where a painted pixel
  // may belong to the thing in front), 3 = well inside. The projection trusts edge pixels less.
  const inside = new Uint8Array(N);
  for (let o = 0; o < N; o++) {
    if (view[o] < 0) continue;
    const x = o % S, jump = 6 / L.views[view[o]].scale; let e = 3;
    for (const q of [x > 0 ? o - 1 : -1, x < S - 1 ? o + 1 : -1, o - S, o + S]) if (q < 0 || q >= N || view[q] !== view[o] || Math.abs(depth[q] - depth[o]) > jump) { e = 1; break; }
    inside[o] = e;
  }
  for (let o = 0; o < N; o++) { // 2 = next to a 1
    if (inside[o] !== 3) continue;
    const x = o % S;
    for (const q of [x > 0 ? o - 1 : -1, x < S - 1 ? o + 1 : -1, o - S, o + S]) if (q >= 0 && q < N && inside[q] === 1) { inside[o] = 2; break; }
  }
  return { view, part, tri, w1, w2, depth, inside };
}
const atlasOf = (built, size) => unwrapAtlas(built.parts, { size, upright: true });

// The template images, as makeTemplate (core/template.js) returns them: flat (label colours), lined (+ an outline round
// each picture and a darker line where two labels meet), look (the model's colours, lightly shaded so its shape reads).
export function makeViewsTemplate(built, { size = 1024 } = {}) {
  built = { ...built, parts: noWebs(built.parts) }; // (webs keep their own picture)
  const at = atlasOf(built, size), parts = at.parts, L = viewsLayout(built, { size }), R = raster(parts, L), S = size, N = S * S;
  const LB = labeller(built), lab = new Int16Array(N).fill(-1), side = new Uint8Array(N);
  const tx = bakeTextures(parts, { size: S, ao: null, dilate: 2, sdfOf: built.parts.map((p) => p.sdf || null) }), base = decodePng(tx.base);
  const look = new Uint8Array(N * 3), ctxs = new Map();
  for (let o = 0; o < N; o++) {
    if (R.view[o] < 0) { look.set(BG, o * 3); continue; }
    const pi = R.part[o], p = parts[pi], t = R.tri[o], v = [p.indices[t], p.indices[t + 1], p.indices[t + 2]], b1 = R.w1[o], b2 = R.w2[o], b0 = 1 - b1 - b2, P = p.positions;
    const key = pi * 4194304 + t;
    let ctx = ctxs.get(key);
    if (!ctx) {
      const lo = [0, 1, 2].map((k) => Math.min(P[v[0] * 3 + k], P[v[1] * 3 + k], P[v[2] * 3 + k])), hi = [0, 1, 2].map((k) => Math.max(P[v[0] * 3 + k], P[v[1] * 3 + k], P[v[2] * 3 + k]));
      ctx = LB.prep(pi, lo, hi); ctxs.set(key, ctx);
    }
    const wp = [0, 1, 2].map((k) => b0 * P[v[0] * 3 + k] + b1 * P[v[1] * 3 + k] + b2 * P[v[2] * 3 + k]);
    const Lb = LB.at(ctx, wp); lab[o] = Lb[0]; side[o] = Lb[1];
    // the bake's colour at this point, a little darker where the surface turns away
    const u = b0 * p.uv[v[0] * 2] + b1 * p.uv[v[1] * 2] + b2 * p.uv[v[2] * 2], w = b0 * p.uv[v[0] * 2 + 1] + b1 * p.uv[v[1] * 2 + 1] + b2 * p.uv[v[2] * 2 + 1];
    const q = Math.min(S - 1, Math.max(0, Math.floor(w * S))) * S + Math.min(S - 1, Math.max(0, Math.floor(u * S)));
    const c = L.views[R.view[o]].c, Nn = p.normals;
    const n = [0, 1, 2].map((k) => b0 * Nn[v[0] * 3 + k] + b1 * Nn[v[1] * 3 + k] + b2 * Nn[v[2] * 3 + k]), nl = Math.hypot(...n) || 1;
    const sh = 0.76 + 0.24 * Math.max(0, (n[0] * c[0] + n[1] * c[1] + n[2] * c[2]) / nl);
    for (let k = 0; k < 3; k++) look[o * 3 + k] = Math.round(Math.min(1, base.rgb[q * 3 + k] * sh) * 255);
  }
  const names = LB.names, col = names.map((n) => hex(labelColor(n)));
  const used = names.map(() => 0); for (let o = 0; o < N; o++) if (lab[o] >= 0) used[lab[o]]++;
  // lines: black on the empty pixels round each picture (never on the model), darker where two labels meet
  const flat = new Uint8Array(N * 3), lined = new Uint8Array(N * 3);
  for (let o = 0; o < N; o++) {
    const x = o % S, nb = [x > 0 ? o - 1 : -1, x < S - 1 ? o + 1 : -1, o - S, o + S].filter((q) => q >= 0 && q < N);
    if (lab[o] < 0) {
      const edge = nb.some((q) => lab[q] >= 0);
      flat.set(BG, o * 3); lined.set(edge ? [0, 0, 0] : BG, o * 3); if (edge) look.set([0, 0, 0], o * 3);
      continue;
    }
    const c = col[lab[o]], border = nb.some((q) => lab[q] >= 0 && (lab[q] !== lab[o] || side[q] !== side[o]));
    for (let k = 0; k < 3; k++) { flat[o * 3 + k] = c[k]; lined[o * 3 + k] = border ? Math.round(c[k] * 0.4) : c[k]; }
  }
  const legend = names.map((n, i) => ({ label: n, color: `#${col[i].map((x) => x.toString(16).padStart(2, '0')).join('')}`, share: Math.round((used[i] / Math.max(1, used.reduce((a, b) => a + b, 0))) * 1000) / 1000 })).filter((l) => l.share > 0).sort((a, b) => b.share - a.share);
  const charts = L.views.map((v, i) => ({ id: i, name: v.name, label: v.name, side: '', view: v.name, rect: v.rect, labels: [] }));
  const filled = lab.reduce((a, x) => a + (x >= 0 ? 1 : 0), 0);
  return { size: S, atlas: atlasKey(at), stats: { size: S, charts: L.views.length, texelsPerMetre: Math.round(L.scale), coverage: Math.round((filled / N) * 1000) / 1000 }, charts, legend, flat, lined, look,
    views: L.views.map((v) => ({ name: v.name, rect: v.rect, origin: v.org, scale: Math.round(v.scale * 100) / 100 })), viewsKey: viewsKey(L) };
}

// A painted sheet (RGB bytes, size x size, the template's layout) onto the atlas. Returns { img (RGB bytes, the atlas
// texture), used (1 per texel a triangle covers), stats: shares of the surface painted from a view / filled from the
// nearest paint / left as the model's own colour, and each view's share of the paint }.
export function projectViews(built, sheet, { size = 1024 } = {}) {
  built = { ...built, parts: noWebs(built.parts) }; // (webs keep their own picture)
  const at = atlasOf(built, size), parts = at.parts, L = viewsLayout(built, { size }), R = raster(parts, L), S = size, N = S * S;
  const tx = bakeTextures(parts, { size: S, ao: null, dilate: 0, sdfOf: built.parts.map((p) => p.sdf || null) }), own = decodePng(tx.base);
  const img = new Uint8Array(N * 3), used = new Uint8Array(N), seen = new Uint8Array(N), wpos = new Float32Array(N * 3), share = L.views.map(() => 0);
  const px = (x, y, k) => sheet[(Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))) * 3 + k];
  const TRUST = [0, 0.15, 0.6, 1];
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]); }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  for (const p of parts) {
    const { uv, indices: I, positions: P, normals: Nn } = p;
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      const xa = Math.max(0, Math.floor(Math.min(...x))), xb = Math.min(S - 1, Math.ceil(Math.max(...x))), ya = Math.max(0, Math.floor(Math.min(...y))), yb = Math.min(S - 1, Math.ceil(Math.max(...y)));
      for (let py = ya; py <= yb; py++) for (let pxx = xa; pxx <= xb; pxx++) {
        const cx = pxx + 0.5, cy = py + 0.5;
        const b1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d, b2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d, b0 = 1 - b1 - b2;
        if (b0 < -1e-4 || b1 < -1e-4 || b2 < -1e-4) continue;
        const o = py * S + pxx;
        const wp = [0, 1, 2].map((k) => b0 * P[v[0] * 3 + k] + b1 * P[v[1] * 3 + k] + b2 * P[v[2] * 3 + k]);
        const n = [0, 1, 2].map((k) => b0 * Nn[v[0] * 3 + k] + b1 * Nn[v[1] * 3 + k] + b2 * Nn[v[2] * 3 + k]), nl = Math.hypot(...n) || 1;
        let r = 0, g = 0, b = 0, W = 0, bestW = 0, bestV = -1;
        L.views.forEach((vw, vi) => {
          const nc = (n[0] * vw.c[0] + n[1] * vw.c[1] + n[2] * vw.c[2]) / nl;
          if (nc < 0.12) return;
          const sx = vw.org[0] + (wp[0] * vw.a[0] + wp[1] * vw.a[1] + wp[2] * vw.a[2] - vw.lo[0]) * vw.scale, sy = vw.org[1] + (wp[0] * vw.b[0] + wp[1] * vw.b[1] + wp[2] * vw.b[2] - vw.lo[1]) * vw.scale;
          const ix = Math.floor(sx), iy = Math.floor(sy);
          if (ix < vw.org[0] || iy < vw.org[1] || ix >= vw.org[0] + vw.ext[0] * vw.scale || iy >= vw.org[1] + vw.ext[1] * vw.scale || ix >= S || iy >= S) return;
          const q = iy * S + ix;
          if (R.view[q] !== vi) return;
          // seen from there? (its depth against the picture's, allowing for the slope of the surface across a pixel)
          const dz = wp[0] * vw.c[0] + wp[1] * vw.c[1] + wp[2] * vw.c[2], tol = (0.75 + Math.min(6, Math.sqrt(Math.max(0, 1 - nc * nc)) / nc)) / vw.scale;
          if (dz < R.depth[q] - tol) return;
          const w = nc * nc * nc * TRUST[R.inside[q]] * vw.k; // (the close-up counts double: it has four times the pixels)
          if (w <= 0) return;
          // bilinear, pixel centres at +0.5
          const fx = sx - 0.5, fy = sy - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx2 = fx - x0, ty = fy - y0;
          const smp = (k) => (px(x0, y0, k) * (1 - tx2) + px(x0 + 1, y0, k) * tx2) * (1 - ty) + (px(x0, y0 + 1, k) * (1 - tx2) + px(x0 + 1, y0 + 1, k) * tx2) * ty;
          r += smp(0) * w; g += smp(1) * w; b += smp(2) * w; W += w;
          if (w > bestW) { bestW = w; bestV = vi; }
        });
        used[o] = 1; wpos.set(wp, o * 3);
        if (W > 0.004) { img[o * 3] = Math.round(r / W); img[o * 3 + 1] = Math.round(g / W); img[o * 3 + 2] = Math.round(b / W); seen[o] = 1; share[bestV]++; }
      }
    }
  }
  // the rest: the nearest painted texel within a few centimetres, else the model's own colour
  const h = diag * 0.02, cell = (p, k) => Math.floor((p - lo[k]) / h), grid = new Map(), keyOf = (a, b, c) => (a * 1024 + b) * 1024 + c;
  for (let o = 0; o < N; o++) if (seen[o]) { const k = keyOf(cell(wpos[o * 3], 0), cell(wpos[o * 3 + 1], 1), cell(wpos[o * 3 + 2], 2)); let l = grid.get(k); if (!l) grid.set(k, (l = [])); if (l.length < 24) l.push(o); }
  let nSeen = 0, nNear = 0, nOwn = 0;
  for (let o = 0; o < N; o++) {
    if (!used[o]) continue;
    if (seen[o]) { nSeen++; continue; }
    const c = [cell(wpos[o * 3], 0), cell(wpos[o * 3 + 1], 1), cell(wpos[o * 3 + 2], 2)];
    let best = -1, bd = h * h;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = grid.get(keyOf(c[0] + dx, c[1] + dy, c[2] + dz)); if (!l) continue;
      for (const q of l) { const d2 = (wpos[q * 3] - wpos[o * 3]) ** 2 + (wpos[q * 3 + 1] - wpos[o * 3 + 1]) ** 2 + (wpos[q * 3 + 2] - wpos[o * 3 + 2]) ** 2; if (d2 < bd) { bd = d2; best = q; } }
    }
    if (best >= 0) { for (let k = 0; k < 3; k++) img[o * 3 + k] = img[best * 3 + k]; nNear++; }
    else { for (let k = 0; k < 3; k++) img[o * 3 + k] = Math.round(own.rgb[o * 3 + k] * 255); nOwn++; }
  }
  for (let o = 0; o < N; o++) if (!used[o]) img.set(BG, o * 3);
  const tot = Math.max(1, nSeen + nNear + nOwn), r3 = (x) => Math.round(x * 1000) / 1000;
  return { img, used, atlas: atlasKey(at), viewsKey: viewsKey(L),
    stats: { painted: r3(nSeen / tot), nearest: r3(nNear / tot), own: r3(nOwn / tot), byView: Object.fromEntries(L.views.map((v, i) => [v.name, r3(share[i] / Math.max(1, nSeen))])) } };
}
