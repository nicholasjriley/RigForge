// UV atlas for a whole model, no dependencies, deterministic.
//   1. Charts: each triangle takes the cube face (+-X, +-Y, +-Z) its normal points at most; ragged borders between
//      faces are smoothed (a triangle joins the face most of its neighbours have, if it faces that way enough);
//      connected runs of one face are charts; tiny charts are merged into a neighbour.
//   2. Each chart is projected flat onto its cube face (metres), so texel density is even and nothing is mirrored.
//   3. All charts of all parts are shelf-packed into ONE square atlas at the largest scale that fits, with padding.
//   4. Vertices on chart borders are duplicated (one copy per chart), carrying every per-vertex attribute.
const AX = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// (u, v) basis per face with u x v = face normal (seen from outside, never mirrored).
const BASIS = AX.map((a) => { const v = Math.abs(a[1]) > 0.9 ? [0, 0, -a[1]] : [0, 1, 0]; return [crs(v, a), v]; });
export const ATTR_WIDTH = { positions: 3, normals: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1, edge: 1 };

function chartsOf(part) {
  const P = part.positions, I = part.indices, T = I.length / 3;
  // adjacency through welded positions (solids are unwelded: every triangle has its own vertices)
  const wid = new Map(), weld = new Int32Array(P.length / 3);
  for (let i = 0; i < weld.length; i++) {
    const k = `${P[i * 3].toFixed(6)},${P[i * 3 + 1].toFixed(6)},${P[i * 3 + 2].toFixed(6)}`;
    if (!wid.has(k)) wid.set(k, wid.size);
    weld[i] = wid.get(k);
  }
  const edges = new Map(), nb = Array.from({ length: T }, () => []);
  for (let t = 0; t < T; t++) for (let e = 0; e < 3; e++) {
    const a = weld[I[t * 3 + e]], b = weld[I[t * 3 + (e + 1) % 3]];
    const k = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    const o = edges.get(k);
    if (o === undefined) edges.set(k, t); else { nb[t].push(o); nb[o].push(t); }
  }
  const fn = new Array(T), label = new Uint8Array(T);
  for (let t = 0; t < T; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const n = crs([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    const l = Math.hypot(...n) || 1; fn[t] = n.map((x) => x / l);
    let best = 0; for (let f = 1; f < 6; f++) if (dot(fn[t], AX[f]) > dot(fn[t], AX[best])) best = f;
    label[t] = best;
  }
  // smooth ragged borders: join the face most neighbours have, if this triangle faces it enough
  for (let pass = 0; pass < 4; pass++) {
    const next = label.slice();
    for (let t = 0; t < T; t++) {
      const cnt = new Map(); for (const o of nb[t]) cnt.set(label[o], (cnt.get(label[o]) || 0) + 1);
      for (const [L, c] of cnt) if (L !== label[t] && c >= 2 && dot(fn[t], AX[L]) > 0.3) next[t] = L;
    }
    label.set(next);
  }
  const components = () => {
    const chart = new Int32Array(T).fill(-1); let n = 0;
    for (let s = 0; s < T; s++) {
      if (chart[s] >= 0) continue;
      const stack = [s]; chart[s] = n;
      while (stack.length) { const t = stack.pop(); for (const o of nb[t]) if (chart[o] < 0 && label[o] === label[t]) { chart[o] = n; stack.push(o); } }
      n++;
    }
    return { chart, n };
  };
  let { chart, n } = components();
  // merge tiny charts (< 6 triangles) into the neighbour chart they face most
  for (let it = 0; it < 2; it++) {
    const size = new Int32Array(n); for (let t = 0; t < T; t++) size[chart[t]]++;
    let moved = 0;
    for (let t = 0; t < T; t++) {
      if (size[chart[t]] >= 6) continue;
      let bestL = -1, bd = 0.15;
      for (const o of nb[t]) if (chart[o] !== chart[t] && size[chart[o]] >= 6 && dot(fn[t], AX[label[o]]) > bd) { bd = dot(fn[t], AX[label[o]]); bestL = label[o]; }
      if (bestL >= 0) { label[t] = bestL; moved++; }
    }
    if (!moved) break;
    ({ chart, n } = components());
  }
  // Star-shaped charts (a goblin's whole front with arms and legs spread) fill little of their bounding box. Split any
  // chart that fills < 45% of its tightest box along skinning-bone borders: limb strips pack tightly, and the seams
  // land at joints, where an artist would put them.
  if (part.joints && part.weights) {
    const domV = (v) => { let j = part.joints[v * 4], w = part.weights[v * 4]; for (let q = 1; q < 4; q++) if (part.weights[v * 4 + q] > w) { w = part.weights[v * 4 + q]; j = part.joints[v * 4 + q]; } return j; };
    const bone = new Int32Array(T);
    for (let t = 0; t < T; t++) { const a = domV(I[t * 3]), b = domV(I[t * 3 + 1]), c = domV(I[t * 3 + 2]); bone[t] = b === c ? b : a; }
    const tris = Array.from({ length: n }, () => []);
    for (let t = 0; t < T; t++) tris[chart[t]].push(t);
    const split = new Uint8Array(n);
    for (let c = 0; c < n; c++) if (tris[c].length >= 40 && fitChart(P, I, tris[c], label[tris[c][0]]).fill < 0.45 && new Set(tris[c].map((t) => bone[t])).size > 1) split[c] = 1;
    if (split.some((x) => x)) {
      const key = new Float64Array(T);
      for (let t = 0; t < T; t++) key[t] = chart[t] * 65536 + (split[chart[t]] ? bone[t] + 1 : 0);
      const next = new Int32Array(T).fill(-1); let m = 0;
      for (let s = 0; s < T; s++) {
        if (next[s] >= 0) continue;
        const stack = [s]; next[s] = m;
        while (stack.length) { const t = stack.pop(); for (const o of nb[t]) if (next[o] < 0 && key[o] === key[t]) { next[o] = m; stack.push(o); } }
        m++;
      }
      // fold slivers (< 6 triangles) back into a neighbouring piece of the same original chart
      const size = new Int32Array(m); for (let t = 0; t < T; t++) size[next[t]]++;
      for (let t = 0; t < T; t++) if (size[next[t]] < 6) for (const o of nb[t]) if (chart[o] === chart[t] && size[next[o]] >= 6) { size[next[t]]--; next[t] = next[o]; size[next[o]]++; break; }
      const remap = new Map(); for (let t = 0; t < T; t++) { if (!remap.has(next[t])) remap.set(next[t], remap.size); next[t] = remap.get(next[t]); }
      chart = next; n = remap.size;
    }
  }
  return { chart, n, label };
}

// Tightest in-plane bounding box of a chart (coarse 5-degree search, then refine) and how much of it the chart fills.
function fitChart(P, I, tris, lab, upright = false) {
  const [bu, bv] = BASIS[lab], pts = [];
  let area = 0;
  for (const t of tris) {
    const q = [];
    for (let k = 0; k < 3; k++) { const i = I[t * 3 + k] * 3, p = [P[i], P[i + 1], P[i + 2]]; q.push(dot(p, bu), dot(p, bv)); }
    pts.push(...q);
    area += Math.abs((q[2] - q[0]) * (q[5] - q[1]) - (q[4] - q[0]) * (q[3] - q[1])) / 2;
  }
  const box = (a) => {
    const ca = Math.cos(a), sa = Math.sin(a); let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (let j = 0; j < pts.length; j += 2) { const u = pts[j] * ca - pts[j + 1] * sa, v = pts[j] * sa + pts[j + 1] * ca; u0 = Math.min(u0, u); v0 = Math.min(v0, v); u1 = Math.max(u1, u); v1 = Math.max(v1, v); }
    return { ang: a, min: [u0, v0], max: [u1, v1], area: (u1 - u0) * (v1 - v0) };
  };
  let best = box(0);
  if (upright) return { ...best, fill: best.area > 0 ? area / best.area : 1 };
  for (let d = 5; d < 90; d += 5) { const b = box((d * Math.PI) / 180); if (b.area < best.area * 0.999) best = b; }
  for (let d = -4; d <= 4; d++) { const b = box(best.ang + (d * 0.5 * Math.PI) / 180); if (b.area < best.area) best = b; }
  return { ...best, fill: best.area > 0 ? area / best.area : 1 };
}

// Skyline bottom-left packing of rects (w,h in texels incl. padding) into an S x S square, each tried in both
// orientations at the lowest spot. Returns [x, y, turned] per rect, or null if they don't fit.
// (A shelf packer filled only ~43% of the robot arm's atlas; skyline packs the small charts into the gaps.)
export function skyline(rects, S, { noTurn = false } = {}) {
  const order = rects.map((r, i) => i).sort((a, b) => Math.max(rects[b].w, rects[b].h) - Math.max(rects[a].w, rects[a].h) || rects[b].w * rects[b].h - rects[a].w * rects[a].h);
  let sky = [{ x: 0, y: 0, w: S }];
  const pos = new Array(rects.length);
  const fit = (i, w) => { // lowest y at which a width-w rect can start at skyline segment i
    let x = sky[i].x, y = 0, left = w;
    if (x + w > S) return -1;
    for (let j = i; left > 0; j++) { if (j >= sky.length) return -1; y = Math.max(y, sky[j].y); left -= sky[j].w; }
    return y;
  };
  for (const ri of order) {
    const r = rects[ri];
    let best = null;
    for (const [w, h, turned] of noTurn ? [[r.w, r.h, false]] : [[r.w, r.h, false], [r.h, r.w, true]]) {
      for (let i = 0; i < sky.length; i++) {
        const y = fit(i, w);
        if (y < 0 || y + h > S) continue;
        if (!best || y + h < best.top || (y + h === best.top && sky[i].x < best.x)) best = { i, x: sky[i].x, y, w, h, turned, top: y + h };
      }
    }
    if (!best) return null;
    pos[ri] = [best.x, best.y, best.turned];
    // raise the skyline under the new rect
    const ns = { x: best.x, y: best.top, w: best.w }, out = [];
    for (const s of sky) {
      const a = s.x, b = s.x + s.w;
      if (b <= ns.x || a >= ns.x + ns.w) { out.push(s); continue; }
      if (a < ns.x) out.push({ x: a, y: s.y, w: ns.x - a });
      if (b > ns.x + ns.w) out.push({ x: ns.x + ns.w, y: s.y, w: b - ns.x - ns.w });
    }
    out.push(ns); out.sort((p, q) => p.x - q.x);
    sky = [];
    for (const s of out) { const l = sky[sky.length - 1]; if (l && l.y === s.y && l.x + l.w === s.x) l.w += s.w; else sky.push({ ...s }); }
  }
  return pos;
}

// parts: built parts (positions, normals, indices, + any ATTR_WIDTH arrays). Returns { parts (unwrapped copies with
// uv in 0..1 and duplicated seam vertices), stats, charts }.
// upright: every chart as seen from outside along its cube axis, world-up at the top of the image, never turned or
// mirrored (a paint template: a face reads as a face; packs a little looser). Each part then also gets chartOf (the
// global chart of each triangle) and charts lists {part, face (0..5 = +x -x +y -y +z -z), rect [x, y, w, h] px}.
export function unwrapAtlas(parts, { size = 1024, pad = null, upright = false } = {}) {
  pad ??= Math.max(2, Math.round(size / 256));
  const all = []; // charts across parts: {part, chart, tris, min:[u,v], max:[u,v], label}
  const perPart = parts.map((part, pi) => {
    const { chart, n, label } = chartsOf(part);
    const P = part.positions, I = part.indices;
    const charts = Array.from({ length: n }, () => ({ part: pi, tris: [], min: [Infinity, Infinity], max: [-Infinity, -Infinity], label: 0, ang: 0 }));
    for (let t = 0; t < I.length / 3; t++) { const c = charts[chart[t]]; c.tris.push(t); c.label = label[t]; }
    for (const c of charts) {
      if (!c.tris.length) continue;
      // turned in its plane to its tightest bounding box (a diagonal limb's strip otherwise wastes most of its rectangle)
      const f = fitChart(P, I, c.tris, c.label, upright);
      c.ang = f.ang; c.min = f.min; c.max = f.max;
      all.push(c);
    }
    return { chart };
  });
  // largest texels-per-metre that fits (binary search on the shelf packer)
  // (part.texels: settings.groupTexels, a part drawn finer than the rest)
  const fine = (c) => parts[c.part].texels || 1, dims = all.map((c) => [(c.max[0] - c.min[0]) * fine(c), (c.max[1] - c.min[1]) * fine(c)]);
  const area = dims.reduce((a, [w, h]) => a + w * h, 0) || 1;
  const rectsAt = (s) => dims.map(([w, h]) => { const rot = !upright && h > w; const a = rot ? h : w, b = rot ? w : h; return { w: Math.ceil(a * s) + 2 * pad, h: Math.ceil(b * s) + 2 * pad, rot }; });
  let lo = 0, hi = (size / Math.sqrt(area)) * 1.2, best = null;
  for (let it = 0; it < 28; it++) {
    const mid = (lo + hi) / 2, rects = rectsAt(mid), pos = skyline(rects, size, { noTurn: upright });
    if (pos) { lo = mid; best = { s: mid, rects, pos }; } else hi = mid;
  }
  if (!best) throw new Error(`UV atlas: ${all.length} charts don't fit a ${size}px texture even at tiny scale; raise settings.textureSize`);
  const { s, rects, pos } = best;
  // write the unwrapped parts
  let uvArea = 0;
  const out = parts.map((part, pi) => {
    const I = part.indices, chartOf = perPart[pi].chart, P = part.positions;
    const map = new Map(), src = [];
    const idx = new Uint32Array(I.length);
    for (let t = 0; t < I.length / 3; t++) for (let k = 0; k < 3; k++) {
      const v = I[t * 3 + k], key = v * 65536 + chartOf[t];
      let ni = map.get(key);
      if (ni === undefined) { ni = src.length; map.set(key, ni); src.push([v, chartOf[t]]); }
      idx[t * 3 + k] = ni;
    }
    const o = { ...part, indices: idx };
    for (const [k, w] of Object.entries(ATTR_WIDTH)) {
      if (!part[k]) continue;
      const a = part[k], b = new a.constructor(src.length * w);
      src.forEach(([v], j) => { for (let c = 0; c < w; c++) b[j * w + c] = a[v * w + c]; });
      o[k] = b;
    }
    // blend-shape deltas follow their vertices onto the duplicated seam copies too
    if (part.morphs) o.morphs = part.morphs.map((m) => {
      const dp = new Float32Array(src.length * 3), dn = new Float32Array(src.length * 3);
      src.forEach(([v], j) => { for (let c = 0; c < 3; c++) { dp[j * 3 + c] = m.dp[v * 3 + c]; dn[j * 3 + c] = m.dn[v * 3 + c]; } });
      return { ...m, dp, dn };
    });
    const chartIdx = all.reduce((m, c, i) => { if (c.part === pi) m.push(i); return m; }, []);
    const byLocal = new Map(); let li = 0;
    for (const gi of chartIdx) byLocal.set(li++, gi);
    const uv = new Float32Array(src.length * 2), sf = s * (part.texels || 1);
    src.forEach(([v, ch], j) => {
      const gi = byLocal.get(ch), c = all[gi], r = rects[gi], [x0, y0, turned] = pos[gi], [bu, bv] = BASIS[c.label];
      const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], pu = dot(p, bu), pv = dot(p, bv), ca = Math.cos(c.ang), sa = Math.sin(c.ang);
      let u = (pu * ca - pv * sa - c.min[0]) * sf, w = (pu * sa + pv * ca - c.min[1]) * sf;
      if (upright) w = (c.max[1] - pv) * sf; // (image rows run down: world up at the top)
      else if (r.rot !== turned) [u, w] = [w, u]; // a swap of u/v is a mirror, which is harmless for baked textures
      uv[j * 2] = (x0 + pad + u) / size; uv[j * 2 + 1] = (y0 + pad + w) / size;
    });
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 2, b = idx[t + 1] * 2, c = idx[t + 2] * 2;
      uvArea += Math.abs((uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[c] - uv[a]) * (uv[b + 1] - uv[a + 1])) / 2;
    }
    o.uv = uv;
    if (upright) { o.chartOf = new Int32Array(idx.length / 3); for (let t = 0; t < idx.length / 3; t++) o.chartOf[t] = byLocal.get(chartOf[t]); }
    return o;
  });
  const charts = upright ? all.map((c, gi) => ({ part: c.part, face: c.label, rect: [pos[gi][0] + pad, pos[gi][1] + pad, rects[gi].w - 2 * pad, rects[gi].h - 2 * pad] })) : null;
  return { parts: out, stats: { size, charts: all.length, texelsPerMetre: Math.round(s), coverage: Math.round(uvArea * 1000) / 1000, pad, ...(upright ? { upright: true } : {}) }, ...(charts ? { charts } : {}) };
}
