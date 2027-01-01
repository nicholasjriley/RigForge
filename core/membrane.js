// add_membrane: the thin skin of a fin, a frill, a bat wing, an insect wing, a webbed hand, stretched between rays (chains of
// bones). Before this a web was a tube with a wide outline: it drifted off its rays, changed colour in hard zigzags and had
// no veins, no frayed edge and no transparency that varied.
//   One op makes the web and a tapered rod down every ray, both weighted by the SAME rule (tubeWeights along each ray, and
// straight across from ray to ray), so a fan that folds or a wing that flaps carries its skin exactly between its rods.
//   The web is a single two-sided sheet with a picture of its own (colour + how see-through + a normal map), painted in the
// web's own directions: along the rays and across them. It is painted at export in every settings.textures mode, and stays out
// of the baked atlas. State: a solid whose prim is {kind:'membrane', points, rows, ...look}, points being joint references,
// so mirroring, move_joint, copy_body and include treat it as they treat a tube with bones.
import { add, sub, scale, cross, dot, len, norm, lerp as mixV } from './math.js';
import { curveAt, tubeWeights } from './tube.js';
import { png } from './bake.js';
import { wingPart, wingPicture, recolorWing } from './plumage.js';
import { cloudPart, cloudPicture, recolorCloud } from './clouds.js';

function vertexNormals(pos, idx) { const N = new Float32Array(pos.length); for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]), n = cross(sub(b, a), sub(c, a)); for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) N[idx[t + k] * 3 + e] += n[e]; } for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N; }

export const VEINS = ['fin', 'bat', 'insect', 'glass', 'foil', 'none'], EDGES = ['scallop', 'straight', 'points', 'round'];
const LOOK = ['edge', 'edgeDepth', 'from', 'reach', 'billow', 'colors', 'veins', 'veinColor', 'veinStrength', 'rim', 'bands', 'spots', 'opacity', 'fray', 'tears', 'iridescence', 'glow', 'glowOn', 'through', 'panes', 'textureSize', 'seed', 'pleats'];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-9)); return t * t * (3 - 2 * t); };
const r5 = (x) => Math.round(x * 1e5) / 1e5;
export const isWeb = (s) => s?.csg?.prim?.kind === 'membrane' || s?.csg?.prim?.kind === 'feathers' || s?.csg?.prim?.kind === 'cloud'; // (a feathered wing, core/plumage.js, and a cloud, core/clouds.js: also parts with their own picture)
export const noWebs = (parts) => (parts.some((p) => p.web) ? parts.filter((p) => !p.web) : parts);
// the webs of a detail level: the same sheet on fewer steps
export function webLevel(parts, ratio, lod) { return parts.filter((p) => p.web).map((p) => { const [s, a] = p[SRC], o = webPart(s, a, Math.sqrt(ratio)), d = [0, 1, 2].map((k) => p.positions[k] - o.positions[k]); for (let i = 0; i < o.positions.length; i++) o.positions[i] += d[i % 3]; return { ...o, lod }; }); } // (d: settings.settle moved the mesh)
const SRC = Symbol('web source');

// ---------- the shape
// how far down the rays the web reaches, t = 0..1 across a panel
function reachAt(q, t) {
  const e = q.edge ?? 'scallop', d = q.edgeDepth ?? { scallop: 0.16, straight: 0, points: 0.2, round: 0.05 }[e], to = q.reach ?? 0.97;
  if (e === 'straight') return to; if (e === 'round') return to + d * Math.sin(Math.PI * t);
  if (e === 'points') return to - d * (1 - Math.abs(2 * t - 1) ** 1.4); return to - d * Math.sin(Math.PI * t) ** 0.8;
}
function rowsOf(q, points) { let k = 0; return q.rows.map((r) => { const P = points.slice(k, k + r.points); k += r.points; return P; }); }
function onRay(P, s) { const n = P.length - 1; if (s <= 1) return curveAt(P, s * n); const e = P[n]; return add(e, scale(sub(e, curveAt(P, n - 0.05)), ((s - 1) * n) / 0.05)); } // (a round edge runs on past the tips)
// the sheet at (panel i, t across, v from the root edge 0 to the free edge 1)
function sheetPoint(q, R, i, t, v) {
  const s0 = q.from ?? 0, s = mix(s0, reachAt(q, t), v), a = onRay(R[i], s), b = onRay(R[i + 1], s), p = mixV(a, b, t), bil = q.billow ?? 0.05; if (!bil || t <= 0 || t >= 1) return { p, s };
  const along = sub(onRay(R[i], Math.min(1, s + 0.02)), onRay(R[i], Math.max(0, s - 0.02))), n = cross(sub(b, a), along), l = len(n); if (l < 1e-12) return { p, s };
  return { p: add(p, scale(n, ((q._flip ? -1 : 1) * bil * len(sub(b, a)) * 4 * t * (1 - t) * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.12))) / l)), s };
}
// -> a build part: positions, normals, uv, tangents, indices, joints, weights. k < 1: a coarser copy for a level of detail
export function webPart(s, { points, index, rgb, mat, mi, parse }, k = 1) {
  if (s.csg.prim.kind === 'cloud') { const a = { points, index, rgb, mat, mi, parse }; return { ...cloudPart(s, a, k), [SRC]: [s, a] }; }
  if (s.csg.prim.kind === 'feathers') { const a = { points, index, rgb, mat, mi, parse }; return { ...wingPart(s, a, k), [SRC]: [s, a] }; }
  const q = s.csg.prim, R = rowsOf(q, points), np = R.length - 1, N0 = Math.abs(q.pleats || 0), A0 = Math.max(1, Math.round((q.across ?? 6) * k)), A = N0 ? Math.ceil(A0 / (4 * N0)) * 4 * N0 : A0 /* (a crest, a valley and a wall between them) */, L = Math.max(2, Math.round((q.along ?? 14) * k)), cols = np * A + 1, n = cols * (L + 1);
  const positions = new Float32Array(n * 3), uv = new Float32Array(n * 2), joints = new Uint16Array(n * 4), weights = new Float32Array(n * 4), idx = [], own = [];
  { let b = 0; q.rows.forEach((r) => { own.push((s.bones || []).slice(b, b + r.bones).map((x) => index.get(x))); b += r.bones; }); }
  const solo = s.bone != null ? index.get(s.bone) : 0;
  for (let c = 0; c < cols; c++) {
    const i = Math.min(np - 1, Math.floor(c / A)), t = c / A - i;
    for (let j = 0; j <= L; j++) {
      const v = j / L, o = c * (L + 1) + j, { p, s: at } = sheetPoint(q, R, i, t, v); positions.set(p, o * 3); uv[o * 2] = c / (cols - 1); uv[o * 2 + 1] = v;
      const W = new Map(); if (!s.bones) W.set(solo, 1); else for (const [r, w] of [[i, 1 - t], [i + 1, t]]) if (w > 0) { const N = R[r].length - 1; for (const [b, x] of tubeWeights(clamp(at) * N, N, own[r].length)) W.set(own[r][b], (W.get(own[r][b]) || 0) + w * x); }
      [...W].sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([b, w], e) => { joints[o * 4 + e] = b; weights[o * 4 + e] = w; });
      if (c + 1 < cols && j < L) { const a = o, b = o + 1, d = o + L + 1, e = d + 1; if ((c + j) % 2) idx.push(a, d, b, b, d, e); else idx.push(a, d, e, a, e, b); }
    }
  }
  const at = (o) => [positions[o * 3], positions[o * 3 + 1], positions[o * 3 + 2]], indices = Uint32Array.from(idx.filter((_, t) => { const f = t - (t % 3), [a, b, c] = [at(idx[f]), at(idx[f + 1]), at(idx[f + 2])]; return len(cross(sub(b, a), sub(c, a))) > 1e-12; }));
  const normals = vertexNormals(positions, indices), tangents = new Float32Array(n * 4);
  for (let c = 0; c < cols; c++) for (let j = 0; j <= L; j++) {
    const o = c * (L + 1) + j, N = [normals[o * 3], normals[o * 3 + 1], normals[o * 3 + 2]], du = sub(at(Math.min(cols - 1, c + 1) * (L + 1) + j), at(Math.max(0, c - 1) * (L + 1) + j)), dv = sub(at(c * (L + 1) + Math.min(L, j + 1)), at(c * (L + 1) + Math.max(0, j - 1)));
    let T = sub(du, scale(N, dot(du, N))); if (len(T) < 1e-9) T = cross(dv, N); T = len(T) < 1e-9 ? [1, 0, 0] : norm(T); tangents.set([...T, dot(cross(N, T), dv) < 0 ? 1 : -1], o * 4); // (up in the picture is towards the root)
  }
  const fold = N0 ? pleatShape(s, q, R, { A, L, cols, np, positions, normals, joints, weights }) : null;
  const colors = new Float32Array(n * 3), pbr = new Float32Array(n * 2), emis = new Float32Array(n * 3), mats = new Uint16Array(n).fill(mi);
  for (let o = 0; o < n; o++) { colors.set(rgb, o * 3); pbr[o * 2] = mat.metal; pbr[o * 2 + 1] = mat.rough; }
  const canon = s.name.endsWith('.R') ? R.map((r) => r.map(([x, y, z]) => [-x, y, z])) : R; // (a mirrored pair shares one picture)
  return { name: s.name, kind: 'solid', bone: null, positions, colors, pbr, emis, mats, normals, uv, tangents, indices, joints, weights, smooth: true, ...(fold || {}),
    web: { look: Object.fromEntries([['color', s.color], ...LOOK.filter((x) => q[x] != null).map((x) => [x, q[x]])]), rays: canon , mat }, [SRC]: [s, { points, index, rgb, mat, mi }] };
}

// ---------- pleats: cloth cannot shrink. As two rays close, the sheet between them gathers into N folds as deep as the width it lost
// (a blend shape, so the rods' weights stay as they are; the export works out how far it is folded in each frame of each clip: pleatWeight)
function pleatShape(s, q, R, { A, L, cols, np, positions, normals, joints, weights }) {
  const N = Math.abs(q.pleats), side = Math.sign(q.pleats) * (q._flip ? -1 : 1), n = cols * (L + 1), dp = new Float32Array(n * 3), dn = new Float32Array(n * 3), ends = [], flat = { ...q, billow: 0 };
  const near = (o) => ({ p: [positions[o * 3], positions[o * 3 + 1], positions[o * 3 + 2]], j: [...joints.subarray(o * 4, o * 4 + 4)], w: [...weights.subarray(o * 4, o * 4 + 4)] });
  for (let i = 0; i < np; i++) for (let j = 0; j <= L; j++) {
    const v = j / L, a = sheetPoint(flat, R, i, 0, v).p, b = sheetPoint(flat, R, i, 1, v).p, e0 = sub(b, a), wide = len(e0), e = norm(e0), up = sub(sheetPoint(flat, R, i, 0.5, Math.min(1, v + 0.03)).p, sheetPoint(flat, R, i, 0.5, Math.max(0, v - 0.03)).p), d = scale(norm(cross(e0, up)), side); if (!(wide > 1e-9) || !d.every(Number.isFinite)) continue;
    if (j === Math.round(L * 0.5) || j === Math.round(L * 0.85)) ends.push([near(i * A * (L + 1) + j), near((i + 1) * A * (L + 1) + j)]);
    for (let c = 1; c < A; c++) { const o = (i * A + c) * (L + 1) + j, t = c / A, ph = (t * N) % 1, tri = 1 - Math.abs(2 * ph - 1), P = [positions[o * 3], positions[o * 3 + 1], positions[o * 3 + 2]], F = sheetPoint(flat, R, i, t, v).p; dp.set(add(sub(F, P), scale(d, (tri * wide) / (2 * N))), o * 3); // (the slack goes into the folds too)
      const M = [normals[o * 3], normals[o * 3 + 1], normals[o * 3 + 2]], wall = tri > 0.01 && tri < 0.99 ? (ph < 0.5 ? -1 : 1) : 0; if (wall) dn.set(sub(norm(add(scale(e, wall * (dot(M, d) < 0 ? -1 : 1)), scale(M, 0.35))), M), o * 3); } }
  const name = `pleat_${s.name}`; return { morphs: [{ name, dp, dn }], pleat: { name, ends } };
}
// 0 = spread as modelled (or wider), 1 = shut: the depth of a fold whose walls keep their width
export function pleatWeight(pleat, skin) { let now = 0, was = 0; for (const [a, b] of pleat.ends) { was += len(sub(a.p, b.p)); now += len(sub(skin(a), skin(b))); } const c = was > 1e-12 ? Math.min(1, now / was) : 1, w = Math.sqrt(1 - c * c); return w < 0.02 ? 0 : w; }

// ---------- the picture
// crumpled foil: flat facets that meet in sharp creases. -> [height, how close to a crease 0..1, a shade of its own]
function crumple(x, y, s) { const X = Math.floor(x), Y = Math.floor(y); let hi = -9, h2 = -9, lo = 9, id = 0; for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) { const a = X + i, b = Y + j, r = (k) => hash(a, b, s + k), px = a + r(1), py = b + r(2), dx = x - px, dy = y - py, fall = 0.32 * (dx * dx + dy * dy), h = (r(3) - 0.5) * 0.7 + (r(4) - 0.5) * 1.3 * dx + (r(5) - 0.5) * 1.3 * dy; if (h - fall > hi) { h2 = hi; hi = h - fall; id = r(6); } else if (h - fall > h2) h2 = h - fall; if (h * 0.8 + fall < lo) lo = h * 0.8 + fall; } return [hi + lo, ss(0.1, 0, hi - h2), id]; }
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise3(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z), h = (a, b, c) => hash(X + a, Y + b, Z + c); return mix(mix(mix(h(0, 0, 0), h(1, 0, 0), u), mix(h(0, 1, 0), h(1, 1, 0), u), v), mix(mix(h(0, 0, 1), h(1, 0, 1), u), mix(h(0, 1, 1), h(1, 1, 1), u), v), w); }
const fbm = (p, f, o = 3) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * noise3(p[0] * f + i * 17.3, p[1] * f + 5.1, p[2] * f - i * 9.7); t += a; a /= 2; f *= 2.03; } return s / t; };
function cells(x, y, z) { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = 9, b = 9, id = 0; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const c = [X + i, Y + j, Z + k], d = Math.hypot(c[0] + hash(...c) - x, c[1] + hash(c[1], c[2], c[0] + 71) - y, c[2] + hash(c[2], c[0] + 31, c[1]) - z); if (d < a) { b = a; a = d; id = hash(c[0] + 7, c[1], c[2]); } else if (d < b) b = d; } return [a, b, id]; }
// the same on a flat sheet, with the true distance to the border between two cells, so every wall is as wide as the next
function netAt(x, y) { const X = Math.floor(x), Y = Math.floor(y), S = []; for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) { const c = X + i, e = Y + j, sx = c + 0.5 + (hash(c, e, 3) - 0.5) * 0.75, sy = e + 0.5 + (hash(e, c, 11) - 0.5) * 0.75; S.push([sx, sy, Math.hypot(sx - x, sy - y)]); } let n = S[0]; for (const s of S) if (s[2] < n[2]) n = s; let d = 9; for (const s of S) if (s !== n) d = Math.min(d, (s[2] ** 2 - n[2] ** 2) / (2 * Math.hypot(s[0] - n[0], s[1] - n[1]))); return d; }
// one pane of leaded glass: [distance to its border, its middle, 0..1 of its own]. Panes are long up the sheet, as in a window
function paneAt(x, y) { const X = Math.floor(x), S = []; for (let i = -2; i < 3; i++) { const c = X + i, off = hash(c, 5, 9), Y = Math.floor(y - off); for (let j = -2; j < 3; j++) { const e = Y + j, sx = c + 0.5 + (hash(c, e, 3) - 0.5) * 0.42, sy = e + off + 0.5 + (hash(e, c, 11) - 0.5) * 0.5; S.push([sx, sy, Math.hypot(sx - x, sy - y), c, e]); } } let n = S[0]; for (const s of S) if (s[2] < n[2]) n = s; let d = 9; for (const s of S) if (s !== n) d = Math.min(d, (s[2] ** 2 - n[2] ** 2) / (2 * Math.hypot(s[0] - n[0], s[1] - n[1]))); return [d, n[0], n[1], hash(n[3], n[4], 23), hash(n[4], n[3], 41)]; }
// Bones that carry a rod and no flesh take no skin from the body beside them (add_membrane, and include when it brings a web)
export function freeRays(state, names) { for (const n of new Set(names)) if (!state.shapes.some((s) => s.bone === n || s.bones?.includes(n) || ['center', 'from', 'to', 'via'].some((k) => s[k] != null && JSON.stringify(s[k]).includes(`"${n}.`)))) state.bones.find((b) => b.name === n).noSkin = true; }
// a web's own colours through a colour swap (copy_body and include recolor)
export function recolorWeb(q, f) { if (q.kind === 'feathers') return recolorWing(q, f); if (q.kind === 'cloud') return recolorCloud(q, f); if (q.colors) q.colors = q.colors.map(f); for (const k of ['veinColor', 'rim']) if (typeof q[k] === 'string') q[k] = f(q[k]); if (q.panes?.accents) q.panes = { ...q.panes, accents: q.panes.accents.map(f) }; for (const k of ['bands', 'spots', 'rim']) if (q[k]?.color) q[k] = { ...q[k], color: f(q[k].color) }; }
const cache = new Map();
export function webPicture(web, parseColor) {
  if (web.feathers) return wingPicture(web, parseColor); if (web.cloudy) return cloudPicture(web, parseColor);
  const key = JSON.stringify([web.look, web.rays.map((r) => r.map((p) => p.map((x) => Math.round(x * 1e4) / 1e4)))]); if (cache.has(key)) return { ...cache.get(key), key };
  const q = web.look, R = web.rays, np = R.length - 1, G = 48, H8 = 10, rgbOf = (c) => parseColor(c), seed = (q.seed ?? 1) * 13.7;
  const grid = (i, a, b) => sheetPoint({ ...q, billow: 0 }, R, i, a / H8, b / G).p, P = Array.from({ length: np }, (_, i) => Array.from({ length: (H8 + 1) * (G + 1) }, (_, k) => grid(i, Math.floor(k / (G + 1)), k % (G + 1))));
  const pos = (i, t, v) => { const x = Math.min(H8 - 1e-6, t * H8), y = Math.min(G - 1e-6, v * G), a = Math.floor(x), b = Math.floor(y), fx = x - a, fy = y - b, g = P[i], o = a * (G + 1) + b, A = g[o], B = g[o + G + 1], C = g[o + 1], D = g[o + G + 2]; return [0, 1, 2].map((k) => (A[k] * (1 - fx) + B[k] * fx) * (1 - fy) + (C[k] * (1 - fx) + D[k] * fx) * fy); };
  const width = (i, v) => { let l = 0, a = pos(i, 0, v); for (let k = 1; k <= 4; k++) { const b = pos(i, k / 4, v); l += len(sub(b, a)); a = b; } return l; }, longs = R.map((r) => r.slice(1).reduce((a, p, k) => a + len(sub(p, r[k])), 0)), long = Math.max(...longs);
  const wide = Math.max(...[0.3, 0.6, 1].map((v) => Array.from({ length: np }, (_, i) => width(i, v)).reduce((a, b) => a + b, 0))), S = q.textureSize ?? 1024, k4 = (x) => Math.max(64, Math.round(x / 4) * 4), w = k4(Math.min(S, Math.max(S * 0.25, (S * wide) / Math.max(wide, long)))), h = k4(Math.min(S, Math.max(S * 0.25, (S * long) / Math.max(wide, long))));
  const px = long / h, base = Buffer.alloc(w * h * 4), high = new Float32Array(w * h), lit = q.glow > 0 ? Buffer.alloc(w * h * 3) : null, vein = new Float32Array(w * h), colMetres = new Float32Array(np * h), pane = wide / np;
  for (let i = 0; i < np; i++) for (let y = 0; y < h; y++) colMetres[i * h + y] = Math.max(1e-6, (width(i, (y + 0.5) / h) * np) / w); // metres per pixel across, by row
  const thick = Math.max(px * 1.1, pane * 0.013), kind = q.veins ?? 'fin';
  // a line with a taper, drawn in metres: (panel, t, v) to (t, v)
  const stroke = (i, t0, v0, t1, v1, r0, r1, k) => {
    const X0 = ((i + t0) / np) * w, X1 = ((i + t1) / np) * w, Y0 = v0 * h, Y1 = v1 * h, ym = clamp(Math.round((Y0 + Y1) / 2), 0, h - 1), sx = colMetres[i * h + ym], pad = Math.max(r0, r1) + px * 1.5, lx = Math.max(Math.floor(i * w / np), Math.floor(Math.min(X0, X1) - pad / sx)), hx = Math.min(Math.ceil((i + 1) * w / np) - 1, Math.ceil(Math.max(X0, X1) + pad / sx)), ly = Math.max(0, Math.floor(Math.min(Y0, Y1) - pad / px)), hy = Math.min(h - 1, Math.ceil(Math.max(Y0, Y1) + pad / px)), dx = (X1 - X0) * sx, dy = (Y1 - Y0) * px, L2 = dx * dx + dy * dy || 1e-12;
    for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++) { const ex = (x + 0.5 - X0) * sx, ey = (y + 0.5 - Y0) * px, u = clamp((ex * dx + ey * dy) / L2), d = Math.hypot(ex - dx * u, ey - dy * u), r = mix(r0, r1, u), m = k * ss(r + px * 1.2, r * 0.3, d); if (m > vein[y * w + x]) vein[y * w + x] = m; }
  };
  let sd = Math.round(seed * 1000) + 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  if (kind === 'bat') for (let i = 0; i < np; i++) { // vessels leave the rays and wander and fork toward the free edge, fine elastic cords run across
    const grow = (t, v, dt, dv, r, gen) => { const step = clamp(pane / long, 0.02, 0.06); for (let n = 0; n < 40 && r > thick * 0.12; n++) { dt += (rnd() - 0.5) * 0.34; dt *= 0.9; const t1 = clamp(t + (dt * step * long) / Math.max(width(i, v), pane * 0.25), 0, 1), v1 = v + dv * step; stroke(i, t, v, t1, v1, r, r * 0.945, 1 - gen * 0.17); t = t1; v = v1; r *= 0.945; if (v > 1 || v < 0 || t <= 0 || t >= 1) return; if (gen < 4 && rnd() < 0.3) { const sgn = rnd() < 0.5 ? -1 : 1; grow(t, v, dt + sgn * (0.35 + rnd() * 0.4), dv * 0.95, r * 0.62, gen + 1); dt -= sgn * 0.14; } } };
    for (let k = 0; k < 5; k++) { const side = k % 2; grow(side, 0.06 + (k / 5) * 0.8 + rnd() * 0.08, side ? -0.55 : 0.55, 0.9, thick * mix(1.25, 0.55, k / 5) * (0.8 + rnd() * 0.4), 0); }
    for (let k = 0; k < 26; k++) { const v = 0.06 + (k / 26) * 0.92, sag = (rnd() - 0.3) * 0.05; let a = [0, v]; for (let e = 1; e <= 6; e++) { const t = e / 6, b = [t, v + sag * Math.sin(Math.PI * t) + (rnd() - 0.5) * 0.006]; stroke(i, ...a, ...b, thick * 0.2, thick * 0.2, 0.2); a = b; } }
  }
  const cols = (q.colors?.length ? q.colors : [q.color ?? '#b98a5a']).map(rgbOf), at = (v) => { const x = clamp(v) * (cols.length - 1), i = Math.min(cols.length - 2, Math.floor(x)); return cols.length === 1 ? cols[0] : mixV(cols[i], cols[i + 1], ss(0, 1, x - i)); };
  const vc = rgbOf(q.veinColor ?? '#' + mixV(cols[0], [0, 0, 0], 0.55).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')), vs = q.veinStrength ?? 0.65, rim = q.rim && rgbOf(q.rim), bandC = q.bands && rgbOf(q.bands.color), spotC = q.spots && rgbOf(q.spots.color), G0 = kind === 'glass' ? { size: q.panes?.size ?? pane * 0.3, long: q.panes?.long ?? 1.7, amount: q.panes?.amount ?? 0.3, accents: (q.panes?.accents || []).map(rgbOf) } : null, op = Array.isArray(q.opacity) ? q.opacity : [q.opacity ?? 1, q.opacity ?? 1], fray = q.fray ?? 0.15, solid = Math.min(...op) >= 1;
  const tears = Array.from({ length: q.tears ?? 0 }, () => ({ i: Math.floor(rnd() * np), t: 0.2 + rnd() * 0.6, v: 0.45 + rnd() * 0.4, w: 0.05 + rnd() * 0.1 })), nf = 1 / Math.max(1e-6, pane), mid = R[R.length >> 1], e1 = norm(sub(mid.at(-1), mid[0])), e0 = sub(R.at(-1).at(-1), R[0].at(-1)), e2 = norm(sub(e0, scale(e1, dot(e0, e1))));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x, u = ((x + 0.5) / w) * np, i = Math.min(np - 1, Math.floor(u)), t = u - i, v = (y + 0.5) / h, p = add(pos(i, t, v), [seed, 0, 0]), across = colMetres[i * h + y] * (w / np);
    let m = vein[o], alpha = mix(op[0], op[1], ss(0, 1, v)), clear = 0; const big = fbm(p, 0.9 * nf), fine = fbm(p, 7 * nf, 2);
    if (kind === 'fin') { // each soft ray splits in two, and in two again, on its way to the edge
      let D = 9; const lv = [0.16, 0.44, 0.7], L = v < lv[0] ? 0 : v < lv[1] ? 1 : v < lv[2] ? 2 : 3, N = 2 ** L, kk = Math.min(N - 1, Math.floor(t * N)); for (let e = Math.max(0, kk - 1); e <= Math.min(N - 1, kk + 1); e++) { const c = (e + 0.5) / N, par = L ? (Math.floor(e / 2) + 0.5) / (N / 2) : c; D = Math.min(D, Math.abs(t - mix(par, c, L ? ss(lv[L - 1], lv[L - 1] + 0.2, v) : 1) - (big - 0.5) * 0.05 * t * (1 - t) * 4) * across); }
      const r = thick * 0.6 * 0.74 ** L; m = Math.max(m, ss(r + px * 1.2, r * 0.25, D) * 0.9);
    } else if (kind === 'insect') { const D = netAt((dot(p, e2) + (big - 0.5) * 0.12 * pane) * nf * 4.2, dot(p, e1) * nf * 2.7) / (nf * 3.4), r = Math.max(px * 1.5, thick * mix(1, 0.5, v)); clear = ss(r, r * 5, D); m = Math.max(m, ss(r + px, r - px, D)); }
    let foil = null; if (kind === 'foil') { const fx = dot(p, e2) * nf, fy = dot(p, e1) * nf, [a, c1, s1] = crumple(fx * 5, fy * 4, 11), [b, c2, s2] = crumple(fx * 13 + a, fy * 11, 37), [e, c3, s3] = crumple(fx * 34 + b, fy * 29 + a, 53); foil = { h: (a / 5.5 + b / 17 + e / 52) / nf, shade: 0.84 + 0.1 * s1 + 0.12 * s2 + 0.1 * s3 }; m = Math.max(c1 * 0.5, c2 * 0.3, c3 * 0.16); }
    let glass = null; if (G0) { const sy = G0.size * G0.long, [D0, , cy, a, b] = paneAt(dot(p, e2) / G0.size, dot(p, e1) / sy), D = D0 * G0.size, r = Math.max(px * 1.2, thick * 0.5); m = Math.max(m, ss(r + px, r - px, D), ss(0.985, 0.99, v), ss(r * 1.4 + px, r * 1.4 - px, Math.min(t, 1 - t) * across)); glass = { v: clamp(v + ((cy * sy - dot(p, e1)) / long)), a, b, D: ss(r, r + G0.size * 0.35, D) }; }
    const run = (q.from ?? 0) + (reachAt(q, t) - (q.from ?? 0)) * v; let c = glass ? at(glass.v + (glass.b - 0.5) * 0.34) : at(mix(v, run, 0.85) + (big - 0.5) * 0.22); if (glass) { if (G0.accents.length && glass.a < G0.amount) c = G0.accents[Math.floor((glass.a / Math.max(1e-6, G0.amount)) * G0.accents.length * 0.9999)]; c = scale(c, (0.82 + 0.36 * glass.b) * (0.78 + 0.22 * glass.D) * (0.9 + 0.2 * fbm([p[0] * 0.5, p[1] * 2.2, p[2] * 0.5], 2.4 * nf, 3))); } if (bandC) c = mixV(c, bandC, (q.bands.strength ?? 0.8) * ss(0.42, 0.62, 0.5 + 0.5 * Math.sin((run + (big - 0.5) * 0.14 + 0.012 * Math.sin(t * Math.PI)) * Math.PI * 2 * q.bands.count)));
    if (spotC) { const f = 1 / (q.spots.size ?? pane * 0.3), [a, , id] = cells(p[0] * f, p[1] * f, p[2] * f); if (id < (q.spots.amount ?? 0.4)) c = mixV(c, spotC, ss(0.36, 0.22, a) * 0.9); }
    if (rim) c = mixV(c, rim, ss(0.93 - (big - 0.5) * 0.08, 0.99, v)); c = scale(c, (0.9 + fine * 0.2) * (foil ? foil.shade : 1)); c = mixV(c, vc, m * vs); alpha = mix(alpha, 1, m * 0.75); if (clear && !solid) alpha *= mix(1, 0.75, clear);
    // worn away at the free edge, more between the veins than on them, and torn in from it
    if (fray > 0) { const bite = fray * 0.42 * clamp((fbm(p, 2.6 * nf, 4) - 0.36) * 2.1) * (1 - m * 0.75) * mix(0.12, 1, ss(0, 0.22, Math.min(t, 1 - t))); alpha *= ss(-1.2 / h, 1.2 / h, 1 - bite - v); }
    if (fray > 0 && y >= h - 2) alpha = 0;
    for (const T of tears) if (T.i === i && v > T.v) { const e = T.w * ((v - T.v) / (1 - T.v)) ** 1.3 - Math.abs(t - T.t - (fine - 0.5) * 0.07 - 0.03 * Math.sin(v * 21 + T.t * 40)); alpha *= 1 - ss(-1.5 * np / w, 1.5 * np / w, e); }
    for (let k = 0; k < 3; k++) base[o * 4 + k] = Math.round(255 * clamp(c[k])); base[o * 4 + 3] = Math.round(255 * clamp(alpha));
    if (lit) { const g = q.glowOn === 'veins' ? m : q.glowOn === 'edge' ? ss(0.6, 1, v) : 1; for (let k = 0; k < 3; k++) lit[o * 3 + k] = Math.round(255 * clamp((q.glowOn === 'veins' ? vc : c)[k] * g)); }
    high[o] = foil ? foil.h * 0.34 : glass ? thick * (m * 1.6 + (big - 0.5) * 0.9 + (glass.a - 0.5) * 0.5) : thick * (m * 0.5 + (big - 0.5) * 1.8 + (fine - 0.5) * 0.45);
  }
  const nrm = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x, i = Math.min(np - 1, Math.floor((x * np) / w)), mx = Math.max(px * 0.5, colMetres[i * h + y]), dx = (high[y * w + Math.min(w - 1, x + 1)] - high[y * w + Math.max(0, x - 1)]) / (2 * mx), dy = (high[Math.min(h - 1, y + 1) * w + x] - high[Math.max(0, y - 1) * w + x]) / (2 * px), N = norm([-dx, dy, 1]); for (let k = 0; k < 3; k++) nrm[o * 3 + k] = Math.round(127.5 + 127.5 * N[k]); }
  const out = { base: png(base, w, h, 4), normal: png(nrm, w, h, 3), w, h, solid, holes: fray > 0 || tears.length > 0, ...(lit ? { glow: png(lit, w, h, 3) } : {}) }; if (cache.size > 24) cache.delete(cache.keys().next().value); cache.set(key, out); return { ...out, key };
}

// ---------- the op
export const makeMembraneOps = (run, parseColor, { mirrorName, MATERIAL_FIELDS }) => {
  const COLOR = { type: 'color' }, num = (v, a, b, n) => { if (v != null && !(typeof v === 'number' && v >= a && v <= b)) throw new Error(`add_membrane.${n}: a number ${a} to ${b} (got ${JSON.stringify(v)})`); };
  const bone = (state, n) => { const b = state.bones.find((x) => x.name === n); if (!b) { const near = state.bones.map((x) => x.name).filter((x) => x.slice(0, 3) === String(n).slice(0, 3)).slice(0, 8); throw new Error(`add_membrane: no bone '${n}'${near.length ? ` (near it: ${near.join(', ')})` : ''}`); } return b; };
  // a ray named by its first bone runs on down through only children
  const chainFrom = (state, n) => { const out = [bone(state, n).name]; for (;;) { const kids = state.bones.filter((b) => b.parent === out.at(-1) && !b.fx && !b.hideAtRest); if (kids.length !== 1) return out; out.push(kids[0].name); } };
  function rows(state, rays) {
    if (typeof rays === 'string') { const re = new RegExp(`^${rays.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`), hit = state.bones.filter((b) => re.test(b.name)).map((b) => b.name); if (hit.length < 2) throw new Error(`add_membrane.rays: '${rays}' matches ${hit.length ? `only '${hit[0]}'` : 'no bone'}; a web needs two or more rays`); rays = hit; }
    if (!Array.isArray(rays) || rays.length < 2) throw new Error("add_membrane.rays: two or more rays in order across the web: 'ray*_1.L' (each match runs down its chain), or a list of first bones, bone lists, or {bones, points, rod:false}");
    return rays.map((r) => {
      if (typeof r === 'string') r = chainFrom(state, r); if (Array.isArray(r)) r = { bones: r }; if (!r || !Array.isArray(r.bones) || !r.bones.length) throw new Error('add_membrane.rays: each ray is a first bone, a list of bones, or {bones, points, rod:false}');
      r.bones.forEach((b) => bone(state, b)); if (r.points && r.points.length < 2) throw new Error('add_membrane.rays: points needs two or more, from the root out');
      return { bones: r.bones, points: r.points || [`${r.bones[0]}.head`, ...r.bones.map((b) => `${b}.tail`)], body: !!r.points, rod: r.rod ?? !r.points };
    });
  }
  const one = (state, p) => {
    const R = rows(state, p.rays), m = /^(.*?)(\.[LR])?$/.exec(p.name), made = [], pre = `${m[1]}_rod`, sfx = m[2] || '', rods = p.rods === false ? null : p.rods || {}, mine = (s) => s.web === p.name;
    if (state.solids.some((s) => s.name === p.name && !mine(s))) throw new Error(`add_membrane: a solid '${p.name}' exists already`); state.solids = state.solids.filter((s) => !mine(s)); // (the same name again replaces it)
    const prim = { kind: 'membrane', points: R.flatMap((r) => r.points), rows: R.map((r) => ({ points: r.points.length, bones: r.bones.length, ...(r.body ? { body: true } : {}) })), ...(p._flip ? { _flip: true } : {}) }; for (const k of [...LOOK, 'across', 'along']) if (p[k] != null) prim[k] = p[k];
    state.solids.push({ name: p.name, web: p.name, csg: { prim }, color: p.color ?? p.colors?.[0] ?? '#b98a5a', bone: null, bones: R.flatMap((r) => r.bones), ...Object.fromEntries(MATERIAL_FIELDS.filter((k) => p[k] != null && !['opacity', 'glow', 'emissive'].includes(k)).map((k) => [k, p[k]])) });
    if (rods) R.forEach((r, i) => {
      if (!r.rod) return; const own = typeof r.rod === 'object' ? r.rod : {}, by = Object.fromEntries(state.bones.map((b) => [b.name, b])), L = r.bones.reduce((a, b) => a + len(sub(by[b].tail, by[b].head)), 0), rad = own.radius ?? rods.radius ?? [r5(L * 0.016), r5(L * 0.004)], [a, b] = Array.isArray(rad) ? rad : [rad, rad * 0.3], n = r.points.length - 1, name = `${pre}${i + 1}${sfx}`;
      run(state, { op: 'add_solid', name, kind: 'tube', smooth: true, points: r.points, radii: r.points.map((_, k) => r5(mix(a, b, (k / n) ** 0.8))), sides: rods.sides ?? 6, rings: 3, bones: r.bones, color: own.color ?? rods.color ?? p.color ?? p.colors?.[0] ?? '#b98a5a', ...(rods.tipColor ? { tipColor: rods.tipColor } : {}), ...(rods.material || p.material ? { material: rods.material || p.material } : {}) }); state.solids.at(-1).web = p.name; made.push(name);
    });
    // a ray that carries no flesh must not pull on the skin beside it
    if (rods) freeRays(state, R.filter((r) => !r.body && r.rod).flatMap((r) => r.bones));
    return { web: p.name, rays: R.length, ...(made.length ? { rods: made } : {}) };
  };
  const flipRef = (q) => (Array.isArray(q) ? [-q[0], q[1], q[2]] : typeof q === 'string' ? mirrorName(q) : { at: flipRef(q.at), ...(q.offset ? { offset: flipRef(q.offset) } : {}) }), flipRay = (r) => (typeof r === 'string' ? mirrorName(r) : Array.isArray(r) ? r.map(mirrorName) : { ...r, bones: r.bones.map(mirrorName), ...(r.points ? { points: r.points.map(flipRef) } : {}) });
  return { add_membrane: {
    group: 'hard-surface',
    summary: "The thin skin of a fin, bat or dragon wing, frill, insect wing or webbed foot, stretched between rays (bone chains), with a tapered rod down each: veins, a frayed or scalloped edge, soft colour from root to edge, see-through as you like. Web and rods share their weights, so they fold and flap together. The same name again replaces it.",
    params: {
      name: { type: 'string', required: true, desc: "The web's part name ('fin', 'wing.L'); rods are <name>_rod1.." },
      rays: { type: 'any', required: true, desc: "The rays in order across the web. 'ray*_1.L' = every bone that matches starts a ray and runs down its only children. Or a list, each a first bone ('finger_1.L'), a list of bones, or {bones, points:[root..tip], rod:false} for an edge that is sewn to the body (points on the flank, bones of the trunk)." },
      edge: { type: 'enum', enum: EDGES, default: 'scallop', desc: 'The free edge between ray tips: scallop (arcs in: bat, dragon), points (rays stand out: spiny fin), straight, round (bulges past the tips: fan tail).' },
      edgeDepth: { type: 'number', desc: 'How far the edge dips or bulges, as a share of the ray (scallop 0.16, points 0.2, round 0.05).' },
      from: { type: 'number', desc: 'Where the web starts along the rays, 0..0.9 (default 0).' }, reach: { type: 'number', desc: 'Where it ends along the rays, 0.1..1 (default 0.97: the rod tips just show).' },
      billow: { type: 'number', desc: "Slack: how far the web bellies out between rays, as a share of the gap (default 0.05; 0.2 a loose sail; negative the other way)." },
      pleats: { type: 'number', desc: 'Folds per gap when the rays close: a folded wing, fan, umbrella or sail gathers its web like cloth instead of shrinking it to nothing (1 = umbrella, 2 or 3 = a fan; negative = to the other side). Model it OPEN and fold it with the rays\' bones in a clip; the depth of the folds follows by itself (a blend shape the GLB animates).' },
      color: { ...COLOR, desc: 'One colour.' }, colors: { type: 'array', desc: 'Two to six colours from root to edge, blended softly.' },
      veins: { type: 'enum', enum: VEINS, default: 'fin', desc: "fin (soft rays that split in two toward the edge), bat (wandering vessels and fine cords), insect (a net of cells), glass (leaded panes, each one colour: a stained-glass window; see panes), foil (crumpled metal foil, creases in veinColor: with metal 0.6 a solar sail, a rescue blanket), none." },
      panes: { type: 'any', desc: "For veins 'glass': {size: pane width in metres, long: how much taller than wide (1.7), accents: ['#c02030', '#f0b020'] colours that some panes take instead of colors, amount: how many of them 0..1 (0.3)}. veinColor is the lead. Use opacity under 1 and through 1." },
      veinColor: { ...COLOR, desc: 'Default: a dark shade of the root colour.' }, veinStrength: { type: 'number', desc: '0..1 (0.65).' }, rim: { ...COLOR, desc: 'A border colour along the free edge.' },
      bands: { type: 'any', desc: 'Soft wavy cross-bands: {count, color, strength}.' }, spots: { type: 'any', desc: 'Spots: {color, size (metres), amount 0..1}.' },
      opacity: { type: 'any', desc: '1 = leather (default; frays are cut clean). 0.6, or [root, edge] such as [0.95, 0.45]: see-through, veins stay denser.' },
      fray: { type: 'number', desc: 'Wear at the free edge, 0 (whole) .. 1 (ragged); default 0.15.' }, tears: { type: 'number', desc: 'Rips in from the edge: how many (0).' },
      iridescence: { type: 'number', desc: '0..1: an oil-film shimmer (dragonfly, soap bubble).' },
      glow: { type: 'number', desc: 'Lights up by itself: 0.5 faint .. 3 strong (0).' }, glowOn: { type: 'enum', enum: ['all', 'veins', 'edge'], default: 'all', desc: 'What glows: everything, only the veins (in veinColor), or the free edge.' },
      rods: { type: 'any', desc: '{radius: [root, tip], color, tipColor, sides, material}, or false for none (rays that are flesh already).' },
      across: { type: 'number', desc: 'Mesh steps between two rays (6).' }, along: { type: 'number', desc: 'Mesh steps from root to edge (14). Triangles = 2 x across x along x gaps.' },
      textureSize: { type: 'number', desc: 'The longer side of its picture in pixels (1024). A mirrored pair shares one.' }, seed: { type: 'number', desc: 'Another pattern of veins and wear.' },
      through: { type: 'number', desc: 'How much light shines through from behind, 0..1 (0.5; 0 = a thick hide). Shown by the viewer, render, and any three.js game with web/webs.js.' },
      material: { type: 'string', desc: "Surface of web and rods (default: as flesh)." }, rough: { type: 'number', desc: '0..1.' }, metal: { type: 'number', desc: '0..1.' }, mirror: { type: 'bool', desc: 'Also make the other side (.L <-> .R).' },
    },
    example: { op: 'add_membrane', name: 'wing.L', rays: 'finger*_1.L', veins: 'bat', colors: ['#5b2a20', '#9c4a30'], opacity: [1, 0.85], fray: 0.3, mirror: true },
    apply(state, p) {
      num(p.from, 0, 0.9, 'from'); num(p.reach, 0.1, 1, 'reach'); num(p.billow, -1, 1, 'billow'); num(p.edgeDepth, 0, 0.8, 'edgeDepth'); num(p.fray, 0, 1, 'fray'); num(p.tears, 0, 40, 'tears'); num(p.veinStrength, 0, 1, 'veinStrength'); num(p.iridescence, 0, 1, 'iridescence'); num(p.glow, 0, 20, 'glow'); num(p.through, 0, 1, 'through'); num(p.across, 1, 32, 'across'); num(p.pleats, -6, 6, 'pleats'); if (p.pleats != null && !Number.isInteger(p.pleats)) throw new Error(`add_membrane.pleats: a whole number of folds per gap, 1 to 6 (got ${p.pleats})`); num(p.along, 2, 64, 'along'); num(p.textureSize, 128, 4096, 'textureSize');
      if ((p.from ?? 0) >= (p.reach ?? 0.97) - (p.edgeDepth ?? 0.2)) throw new Error('add_membrane: the web ends before it starts: lower from or edgeDepth, or raise reach');
      if (p.opacity != null) for (const x of [p.opacity].flat()) num(x, 0, 1, 'opacity'); if (Array.isArray(p.opacity) && p.opacity.length !== 2) throw new Error('add_membrane.opacity: a number or [root, edge]');
      if (p.colors != null && !(Array.isArray(p.colors) && p.colors.length && p.colors.length <= 6)) throw new Error('add_membrane.colors: one to six colours, root to edge');
      for (const k of ['bands', 'spots']) if (p[k] != null && (typeof p[k] !== 'object' || !p[k].color)) throw new Error(`add_membrane.${k}: ${k === 'bands' ? '{count, color}' : '{color, size, amount}'}`); if (p.bands) num(p.bands.count, 0.5, 60, 'bands.count'); if (p.bands && p.bands.count == null) throw new Error('add_membrane.bands: {count, color}');
      if (p.panes != null) { if (typeof p.panes !== 'object' || p.veins !== 'glass') throw new Error("add_membrane.panes: {size, long, accents, amount}, with veins:'glass'"); num(p.panes.size, 0.0005, 100, 'panes.size'); num(p.panes.long, 0.2, 8, 'panes.long'); num(p.panes.amount, 0, 1, 'panes.amount'); }
      if (p.rods && typeof p.rods !== 'object') throw new Error('add_membrane.rods: {radius, color, ...} or false');
      for (const c of [p.color, ...(p.colors || []), p.veinColor, p.rim, p.bands?.color, p.spots?.color, p.rods?.color, p.rods?.tipColor, ...(p.panes?.accents || [])]) if (c != null) parseColor(c);
      if (!p.mirror) return one(state, p);
      if (mirrorName(p.name) === p.name) throw new Error(`add_membrane mirror: the name needs a side (.L or .R), got '${p.name}'`);
      const a = one(state, p), b = one(state, { ...p, name: mirrorName(p.name), rays: typeof p.rays === 'string' ? mirrorName(p.rays) : p.rays.map(flipRay), _flip: true }); return { webs: [a.web, b.web], rays: a.rays, rods: [...(a.rods || []), ...(b.rods || [])] };
    },
  } };
};
