// add_cloud: cloud, mist, smoke and vapour that belong to a model: a bank to lie on, a mane that streams off a neck, a storm.
// Before this a cloud was a heap of see-through balls.
//   One op lays out balls (a heap with a flat base, or a trail along points), and makes two parts from the same balls:
//   <name>       soft puffs: every ball is three crossed cards with a painted puff on them, two-sided, shaded as one round body
//   <name>_core  (cumulus and storm) an opaque lumpy inside, so the far side of a cloud never shows through the near one
// Both work in any engine. The balls themselves travel in the GLB too (node extras 'cloud'), and web/clouds.js draws them in three.js
// as true volume: real thickness, light that fades inside it, and bodies that sink into it.
//   State: a solid whose prim is {kind:'cloud', points, ...look}, so mirroring, copy_body, include and add_lods treat it as a web.
import { add, sub, scale, cross, dot, len, norm, lerp as mixV } from './math.js';
import { curveAt, tubeWeights } from './tube.js';
import { png } from './bake.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-9)); return t * t * (3 - 2 * t); };
const r5 = (x) => Math.round(x * 1e5) / 1e5, rng = (n) => { let s = (Math.round(n * 7919) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
export const isCloud = (s) => s?.csg?.prim?.kind === 'cloud';
// core: has an opaque inside; lump: how much the balls differ and jut; soft: how see-through a puff is; streak: puffs drawn out along the trail
export const CLOUD_STYLES = {
  cumulus: { core: true, lump: 0.7, soft: 0.95, color: '#e9e6e3', shade: '#7f8fb6', glow: 0.06 },
  storm: { core: true, lump: 0.9, soft: 1, color: '#7b8194', shade: '#1b1d2e', glow: 0.02 },
  wisp: { core: false, lump: 0.45, soft: 0.75, streak: 2.1, color: '#fdfbf8', shade: '#b4c0da', glow: 0.14 },
  mist: { core: false, lump: 0.5, soft: 0.4, streak: 1.5, color: '#eef1f6', shade: '#aeb9cf', glow: 0.1 },
};
export const CLOUD_LOOK = ['style', 'color', 'shade', 'opacity', 'glow', 'textureSize']; // (not the seed: clouds of one look share one picture)

// ---------- the balls: [{c, r, u: 0..1 along the trail, lv: 0 body, 1 heads on it, 2 small ones, t: which way the trail runs}]
export function cloudBalls(q, P) {
  const st = CLOUD_STYLES[q.style ?? 'cumulus'], rnd = rng(q.seed ?? 1), j = () => rnd() * 2 - 1, lump = q.lump ?? st.lump, out = [], any = () => { for (;;) { const v = [j(), j(), j()], l = len(v); if (l > 0.1 && l < 1) return scale(v, 1 / l); } };
  const heads = (b, n, up, lv, k) => { for (let i = 0; i < n; i++) { let d = any(); d = norm([d[0], Math.abs(d[1]) * up + d[1] * (1 - up), d[2]]); const r = b.r * mix(0.42, 0.66, rnd()) * k; out.push({ c: add(b.c, scale(d, b.r * mix(0.7, 0.98, rnd()))), r, u: b.u, lv, t: b.t }); } };
  if (q.size) { // a heap on a flat base, as a fair-weather cloud
    const [w, h, d] = q.size, o = P[0], n = Math.max(3, Math.round(clamp((w * d) / (h * h) * 2.2 + 3, 4, 34) * (q.puffs ?? 1))), base = [];
    for (let i = 0; i < n; i++) { const a = i * 2.39996 + j() * 0.25, e = Math.sqrt((i + 0.35) / n), dome = Math.sqrt(Math.max(0.05, 1 - e * e * 0.92)), r = Math.min(w, d, h * 1.4) * mix(0.17, 0.36, dome) * (1 + j() * 0.18 * lump), x = Math.cos(a) * e * Math.max(0, w / 2 - r * 0.9), z = Math.sin(a) * e * Math.max(0, d / 2 - r * 0.9);
      const top = Math.max(r * 1.1, h * dome * mix(1, 0.45 + 0.75 * rnd(), lump)), steps = Math.max(1, Math.ceil((top - r * 1.15) / (r * 0.9)) ); for (let s = 0; s < steps; s++) { const y = steps === 1 ? r * 0.72 : mix(r * 0.72, Math.max(r * 0.72, top - r * 0.85), s / (steps - 1)), b = { c: add(o, [x + j() * r * 0.2 * lump * s, y, z + j() * r * 0.2 * lump * s]), r: r * mix(1, 0.78, steps > 1 ? s / (steps - 1) : 0), u: 0, lv: 0, t: [1, 0, 0] }; base.push(b); out.push(b); } }
    const big = Math.max(...base.map((b) => b.r)); for (const b of base) heads(b, Math.round(3 + 4 * ss(0.12, 0.6, b.r)), 0.7, 1, 1); for (const b of out.filter((x) => x.lv === 1)) { const n = 0.8 + 1.7 * ss(0.12, 0.45, b.r) * (b.r / big); heads(b, Math.floor(n + rnd()), 0.7, 2, 1); } // (a big cloud needs more small heads, or it looks like a balloon)
    for (const b of out) { const low = o[1] + b.r * 0.62; if (b.c[1] < low) b.c = [b.c[0], low, b.c[2]]; } // (the flat base)
    return out;
  }
  const n = P.length - 1, R = q.radii, rad = (u) => { const x = u * (R.length - 1), i = Math.min(R.length - 2, Math.floor(x)); return R.length === 1 ? R[0] : mix(R[i], R[i + 1], x - i); }, M = 64, S = [0]; for (let i = 1; i <= M; i++) S.push(S[i - 1] + len(sub(curveAt(P, (i / M) * n), curveAt(P, ((i - 1) / M) * n))));
  const L = S[M], atLen = (s) => { let i = 0; while (i < M - 1 && s > S[i + 1]) i++; return (i + (s - S[i]) / (S[i + 1] - S[i] || 1)) / M; }, stepK = (st.streak ? 0.8 : 0.72) / (q.puffs ?? 1); let s = 0;
  for (let g = 0; g < 400; g++) { const u = atLen(Math.min(s, L)), r = Math.max(rad(u), L * 0.004), p = curveAt(P, u * n), t = norm(sub(curveAt(P, Math.min(n, u * n + 0.03)), curveAt(P, Math.max(0, u * n - 0.03)))), b = { c: add(p, scale([j(), j(), j()], r * 0.24 * lump)), r: r * (1 + j() * 0.16 * lump), u, lv: 0, t }; out.push(b); if (s >= L) break; s += r * stepK; }
  const main = [...out]; for (const b of main) heads(b, st.streak ? 1 : 3, st.streak ? 0 : 0.6, 1, st.streak ? 1.15 : 1); return out;
}
// the same cloud as a few capsules on bones, for drawing it as volume
function capsules(q, P, bones) {
  const balls = cloudBalls(q, P), main = balls.filter((b) => b.lv === 0), nm = (u) => bones[tubeWeights(u * bones.length, bones.length, bones.length).sort((a, b) => b[1] - a[1])[0][0]], v = (p) => p.map(r5);
  const most = Math.max(...balls.map((b) => b.r)); if (q.size) return balls.filter((b) => b.lv < 2 && b.r > most * 0.42).sort((a, b) => b.r - a.r).slice(0, 48).map((b) => ({ bone: bones[0], a: v(b.c), b: v(b.c), r: [r5(b.r), r5(b.r)] }));
  const every = Math.max(1, Math.round(main.length / Math.max(bones.length * 2, 4))), out = []; for (let i = 0; i < main.length - 1; i += every) { const e = main[Math.min(main.length - 1, i + every)], b = main[i]; out.push({ bone: nm((b.u + e.u) / 2), a: v(b.c), b: v(e.c), r: [r5(b.r), r5(e.r)] }); } return out;
}

// ---------- the mesh. k < 1: fewer puffs, for a level of detail
// the opaque inside is one smooth skin round all the balls: rays go out from the heart of a heap (or from the axis of a trail) to the last ball they leave
const HITS = 10; function wrap(o, d, balls, k) { const e = []; for (const b of balls) { const v = sub(b.c, o), m = dot(v, d), h = (b.r * k) ** 2 - (dot(v, v) - m * m); if (h > 0) { const x = m + Math.sqrt(h); if (x > 0) e.push([x, b.r]); } } if (!e.length) return 0; const top = Math.max(...e.map((x) => x[0])), s = e.reduce((q, [x, r]) => q + Math.exp(((x - top) / r) * HITS), 0); return top + (Math.log(s) / HITS) * 0.12 * e[0][1]; }
export function cloudPart(s, { points: P, index, rgb, mat, mi, parse }, k = 1) {
  const q = s.csg.prim, st = CLOUD_STYLES[q.style ?? 'cumulus'], bi = (s.bones || [s.bone]).map((b) => index.get(b)), balls = cloudBalls(q, P).filter((b) => k > 0.6 || b.lv < (k > 0.3 ? 2 : 1)), lo = Math.min(...balls.map((b) => b.c[1] - b.r)), hi = Math.max(...balls.map((b) => b.c[1] + b.r)), rnd = rng((q.seed ?? 1) + 0.37), j = () => rnd() * 2 - 1;
  const mid = scale(balls.reduce((a, b) => add(a, b.c), [0, 0, 0]), 1 / balls.length), pos = [], nor = [], uv = [], idx = [], J = [], W = [], tint = [], shade = parse(q.shade ?? st.shade), light = parse(q.color ?? st.color), L = Math.max(1e-6, q.size ? 1 : P.slice(1).reduce((a, p, i) => a + len(sub(p, P[i])), 0));
  // round as a whole: a puff on the left side of the cloud is lit from the left
  const heart = (b) => (q.size ? [mix(mid[0], b.c[0], 0.35), mix(lo, mid[1], 0.55), mix(mid[2], b.c[2], 0.35)] : curveAt(P, b.u * (P.length - 1)));
  // the under side and the inside are in shade. A trail is in shade only below its own middle
  const shadeAt = (p, b, fold = 0) => { const y = q.size ? (p[1] - lo) / (hi - lo || 1) : 0.5 + (p[1] - curveAt(P, b.u * (P.length - 1))[1]) / (b.r * 2.6), f = ss(-0.12, q.size ? 0.8 : 0.7, y) * (1 - fold); return mixV([0, 1, 2].map((e) => clamp(mix(shade[e] / Math.max(0.05, light[e]), 1, st.core ? 0.05 : 0.3))), [1, 1, 1], f); };
  const vert = (p, n, t, b, u, fold = 0, a = 1) => { pos.push(...p); nor.push(...n); uv.push(...t); const w = s.bones ? tubeWeights(clamp(u) * bi.length, bi.length, bi.length) : [[0, 1]]; for (let e = 0; e < 4; e++) { J.push(w[e] ? bi[w[e][0]] : 0); W.push(w[e]?.[1] ?? 0); } tint.push(...shadeAt(p, b, fold), a); return pos.length / 3 - 1; };
  if (q.layer === 'core') { const N3 = NOISE(), cut = lo + (hi - lo) * 0.04, rows = Math.round((q.size ? 34 : clamp(balls.filter((b) => !b.lv).length * 2, 8, 90)) * k ** 0.5) + 2, cols = Math.round((q.size ? 64 : 22) * k ** 0.5), P0 = [], big = Math.max(...balls.map((b) => b.r)), n = P.length - 1;
    const near = (p) => balls.reduce((g, b) => { const d = len(sub(p, b.c)) / b.r; return d < g[1] ? [b, d] : g; }, [balls[0], 1e9])[0];
    for (let i = 0; i <= rows; i++) for (let c = 0; c < cols; c++) { const w = (c / cols) * 6.28318, e = i / rows; let o, d; if (q.size) { const y = (e - 0.5) * 3.14159; o = [mid[0], mix(lo, mid[1], 0.6), mid[2]]; d = norm([Math.cos(y) * Math.cos(w) * q.size[0], Math.sin(y) * q.size[1] * 1.4, Math.cos(y) * Math.sin(w) * q.size[2]]); } else { o = curveAt(P, e * n); const T = norm(sub(curveAt(P, Math.min(n, e * n + 0.03)), curveAt(P, Math.max(0, e * n - 0.03)))), x = norm(cross(T, Math.abs(T[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])); d = add(scale(x, Math.cos(w)), scale(cross(x, T), Math.sin(w))); }
      const R = wrap(o, d, balls, 0.64) * (q.size || (i && i < rows) ? 1 : 0), p0 = add(o, scale(d, R)), f = 0.9 / big, m = (N3(p0[0] * f * 0.3, p0[1] * f * 0.3, p0[2] * f * 0.3) - 0.5) * 0.42 + (N3(p0[0] * f * 0.8, p0[1] * f * 0.8, p0[2] * f * 0.8) - 0.5) * 0.18, p = add(p0, scale(d, R ? m * big * 0.75 : 0)); if (q.size && p[1] < cut) p[1] = cut; P0.push(p); }
    const at = (i, c) => P0[clamp(i, 0, rows) * cols + ((c + cols) % cols)]; for (let i = 0; i <= rows; i++) for (let c = 0; c < cols; c++) { const p = at(i, c), du = sub(at(i, c + 1), at(i, c - 1)), dv = sub(at(i + 1, c), at(i - 1, c)); let g = cross(dv, du); const b = near(p), h = heart(b), o = norm(sub(p, h)); g = len(g) > 1e-12 ? norm(g) : o; if (dot(g, o) < 0) g = scale(g, -1); let av = [0, 0, 0]; for (const [x, y] of [[2, 0], [-2, 0], [0, 3], [0, -3], [1, 2], [-1, 2], [1, -2], [-1, -2]]) av = add(av, scale(at(i + x, c + y), 1 / 8)); const fold = clamp((dot(sub(av, p), g) / big) * 3.2, 0, 0.85); /* a crease between two heads is in shade */ vert(p, norm(add(add(scale(g, 0.55), scale(o, 0.45)), [0, 0.2, 0])), [c / cols, i / rows], b, q.size ? 0 : i / rows, fold); }
    const tri = (x, y, z) => { const [A, B, C] = [P0[x], P0[y], P0[z]]; if (len(cross(sub(B, A), sub(C, A))) > 1e-12) idx.push(x, y, z); }; for (let i = 0; i < rows; i++) for (let c = 0; c < cols; c++) { const x = i * cols + c, y = i * cols + ((c + 1) % cols), z = x + cols, w = y + cols; tri(x, z, y); tri(y, z, w); }
    { const f = idx.slice(Math.floor(idx.length / 6) * 3, Math.floor(idx.length / 6) * 3 + 3).map((i) => P0[i]), g = cross(sub(f[1], f[0]), sub(f[2], f[0])), i0 = idx[Math.floor(idx.length / 6) * 3]; if (dot(g, nor.slice(i0 * 3, i0 * 3 + 3)) < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; } }
  else [...balls].sort((a, b) => a.lv - b.lv || a.c[1] - b.c[1]).forEach((b, i) => { // (small bright heads are drawn after the body they sit on)
    const h = heart(b), streak = st.streak ?? 1, up = [0, 1, 0], over = q.size ? clamp(balls.reduce((a, c) => { const v = sub(c.c, b.c), d = len(v); return c === b || d < 1e-6 || v[1] <= 0 ? a : a + (v[1] / d) * clamp(1 - d / (c.r + b.r)) * 0.42; }, 0), 0, 0.8) : 0; /* how much cloud hangs above it */ let F; if (st.streak) { const t = b.t, a = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : up)), c = cross(a, t), w = rnd() * 3.14; F = [0, 1, 2].map((e) => { const y = w + e * 1.0472; return [t, add(scale(a, Math.cos(y)), scale(c, Math.sin(y)))]; }); }
    else if (q.core !== false) { const o = norm(add(sub(b.c, h), [1e-6, b.r * 0.25, 0])); F = [0, 1].map((e) => { const n = norm(add(o, scale([j(), j(), j()], 0.25 + 0.3 * e))), x0 = norm(cross(Math.abs(n[1]) > 0.93 ? [0, 0, 1] : up, n)), y0 = cross(n, x0), w = j() * 0.5; return [add(scale(x0, Math.cos(w)), scale(y0, Math.sin(w))), add(scale(y0, Math.cos(w)), scale(x0, -Math.sin(w))), add(b.c, scale(o, b.r * (0.16 + 0.2 * e * rnd())))]; }); } // on the opaque inside puffs lie like leaves, facing out: a card that stands on it shows as a shard
    else { const y = rnd() * 3.14, a = norm([Math.cos(y), j() * 0.18, Math.sin(y)]), c = norm(cross(a, norm([j() * 0.2, 1, j() * 0.2]))), u = norm(cross(c, a)), y2 = u[1] < 0 ? scale(u, -1) : u; F = [[a, y2], [c, y2], [norm(add(a, c)), norm(add(y2, scale(norm(sub(a, c)), 0.8)))]]; }
    F.forEach(([ex, ey, at = b.c], f) => {
      const r = b.r * (q.core === false || st.streak ? 1.42 : 1.44), X = scale(ex, r * streak * (rnd() < 0.5 ? -1 : 1)), Y = scale(ey, ey[1] < -0.02 ? -r : r), tile = Math.floor(rnd() * 4), tx = tile % 2, ty = tile >> 1, V = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [add(add(at, scale(X, x)), scale(Y, y)), [(tx + 0.5 + x * 0.494) / 2, (ty + 0.5 - y * 0.494) / 2], x]), face = cross(X, Y);
      for (const side of [1, -1]) { const v = V.map(([p, t, x]) => vert(p, norm(add(add(scale(norm(sub(p, h)), 0.75), scale(norm(sub(b.c, h)), len(sub(b.c, h)) > 1e-5 ? 0.35 : 0)), [0, 0.28, 0])), t, b, b.u + (st.streak ? (x * dot(X, b.t)) / L : 0), over, q.size ? ss(lo - b.r * 0.15, lo + b.r * 0.55, p[1]) : 1)); idx.push(...(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((e) => v[e])); } });
  });
  const N = pos.length / 3, colors = new Float32Array(N * 3), pbr = new Float32Array(N * 2); for (let o = 0; o < N; o++) { colors.set(rgb, o * 3); pbr[o * 2] = 0; pbr[o * 2 + 1] = 1; }
  return { name: s.name, kind: 'solid', bone: null, positions: Float32Array.from(pos), colors, pbr, emis: new Float32Array(N * 3), mats: new Uint16Array(N).fill(mi), normals: Float32Array.from(nor), uv: Float32Array.from(uv), indices: Uint32Array.from(idx), joints: Uint16Array.from(J), weights: Float32Array.from(W), smooth: true, webTint: Float32Array.from(tint, (x) => clamp(x)),
    web: { look: Object.fromEntries([['cloud', q.layer === 'core' ? 'core' : 'puffs'], ...CLOUD_LOOK.filter((x) => q[x] != null).map((x) => [x, q[x]])]), rays: [], mat, cloudy: true }, ...(q.layer === 'core' ? { cloudCore: true } : { cloud: { style: q.style ?? 'cumulus', color: q.color ?? st.color, shade: q.shade ?? st.shade, density: r5(q.opacity ?? st.soft), balls: capsules(q, P, s.bones || [s.bone]) } }) };
}

// ---------- the picture: four puffs marched through real noise, lit from above
const NOISE = (() => { let T = null; return () => { if (T) return T; const S = 48, r = rng(5), w = (c) => { const p = Float32Array.from({ length: c ** 3 * 3 }, r); return (x, y, z) => { x *= c; y *= c; z *= c; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9; for (let k = -1; k < 2; k++) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const o = (((X + j + c) % c) + ((Y + i + c) % c) * c + ((Z + k + c) % c) * c * c) * 3, a = X + j + p[o] - x, b = Y + i + p[o + 1] - y, d = Z + k + p[o + 2] - z, e = a * a + b * b + d * d; if (e < m) m = e; } return 1 - Math.min(1, Math.sqrt(m)); }; }, A = w(4), B = w(8), C = w(16), D = new Float32Array(S ** 3); let o = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) D[o++] = A(x / S, y / S, z / S) * 0.55 + B(x / S, y / S, z / S) * 0.29 + C(x / S, y / S, z / S) * 0.16;
  return (T = (x, y, z) => { x = (x - Math.floor(x)) * S; y = (y - Math.floor(y)) * S; z = (z - Math.floor(z)) * S; const X = x | 0, Y = y | 0, Z = z | 0, a = x - X, b = y - Y, c = z - Z, X1 = (X + 1) % S, Y1 = ((Y + 1) % S) * S, Z1 = ((Z + 1) % S) * S * S, y0 = Y * S, z0 = Z * S * S; return mix(mix(mix(D[X + y0 + z0], D[X1 + y0 + z0], a), mix(D[X + Y1 + z0], D[X1 + Y1 + z0], a), b), mix(mix(D[X + y0 + Z1], D[X1 + y0 + Z1], a), mix(D[X + Y1 + Z1], D[X1 + Y1 + Z1], a), b), c); }); }; })();
const cache = new Map();
export function cloudPicture(web, parseColor) {
  const q = web.look, st = CLOUD_STYLES[q.style ?? 'cumulus'], core = q.cloud === 'core', key = 'cloud' + JSON.stringify(q); if (cache.has(key)) return { ...cache.get(key), key };
  const S = core ? 256 : q.textureSize ?? 512, T = S >> 1, N = NOISE(), C = parseColor(q.color ?? st.color), D = parseColor(q.shade ?? st.shade), base = Buffer.alloc(S * S * 4), soft = q.opacity ?? st.soft, seed = 0.317;
  if (core) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = (x / S) * 6.2832, v = 0.93 + 0.5 * (N(Math.cos(a) * 0.23 + seed, (y / S) * 0.7, Math.sin(a) * 0.23) - 0.5), c = mixV(D, C, clamp(v)), o = (y * S + x) * 4; for (let e = 0; e < 3; e++) base[o + e] = Math.round(255 * clamp(c[e])); base[o + 3] = 255; }
  else { const G = Math.min(160, T), Z = 48, f = new Float32Array(G * G), l = new Float32Array(G * G);
    for (let tile = 0; tile < 4; tile++) {
      const dens = new Float32Array(G * G * Z), lit = new Float32Array(G * G * Z), of = seed + tile * 0.377, sx = st.streak ? 0.16 : 0.42;
      for (let z = 0; z < Z; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const X = ((x + 0.5) / G) * 2 - 1, Y = ((y + 0.5) / G) * 2 - 1, W = ((z + 0.5) / Z) * 2 - 1, r = Math.hypot(X, Y, W); if (r > 0.97) continue; const n = N(X * sx + of, Y * 0.42 + of * 2.1, W * 0.42 + tile * 0.21), g = N(X * sx * 2.7 + of, Y * 1.13, W * 1.13 + of), v = 0.72 - r + (n - 0.5) * 1.5 + (g - 0.5) * 0.34; if (v > 0) dens[x + y * G + z * G * G] = ss(0, st.streak ? 0.5 : 0.24, v) * ss(0.97, st.streak ? 0.8 : 0.55, r); }
      // light: straight down, leaning a little toward the viewer (z = 0 is nearest)
      for (let y = 0; y < G; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < G; x++) { const o = x + y * G + z * G * G; lit[o] = y ? lit[x + (y - 1) * G + Math.max(0, z - (y % 3 ? 0 : 1)) * G * G] * Math.exp(-dens[o] * (st.streak ? 2.2 : 6.5) / G) : 1; }
      f.fill(0); l.fill(0); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { let t = 1, a = 0; for (let z = 0; z < Z && t > 0.004; z++) { const o = x + y * G + z * G * G, d = dens[o]; if (d <= 0) continue; const e = Math.exp((-d * (st.streak ? 5 : 15)) / Z); a += t * (1 - e) * lit[o]; t *= e; } f[x + y * G] = 1 - t; l[x + y * G] = 1 - t > 1e-4 ? a / (1 - t) : 0.8; }
      const at = (A, x, y) => { x = clamp(x, 0, G - 1.001); y = clamp(y, 0, G - 1.001); const X = x | 0, Y = y | 0, a = x - X, b = y - Y, o = X + Y * G; return mix(mix(A[o], A[o + 1], a), mix(A[o + G], A[o + G + 1], a), b); }, tx = (tile % 2) * T, ty = (tile >> 1) * T;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const u = ((x + 0.5) / T) * G - 0.5, v = ((y + 0.5) / T) * G - 0.5, a = at(f, u, v), c = mixV(D, C, st.core ? mix(0.66, 1.04, ss(0.05, 0.8, at(l, u, v))) : ss(0.08, 0.86, at(l, u, v))), o = ((y + ty) * S + x + tx) * 4; for (let e = 0; e < 3; e++) base[o + e] = Math.round(255 * clamp(c[e])); base[o + 3] = Math.round(255 * clamp(a * soft)); }
    } }
  const out = { base: png(base, S, S, 4), normal: null, w: S, h: S, solid: core, holes: false, self: q.glow ?? st.glow, once: core }; if (cache.size > 12) cache.delete(cache.keys().next().value); cache.set(key, out); return { ...out, key };
}
export function recolorCloud(q, f) { for (const k of ['color', 'shade']) if (typeof q[k] === 'string') q[k] = f(q[k]); }

// ---------- the op
export const makeCloudOps = (parseColor, { mirrorName }) => {
  const num = (v, a, b, n) => { if (v != null && !(typeof v === 'number' && v >= a && v <= b)) throw new Error(`add_cloud.${n}: a number ${a} to ${b} (got ${JSON.stringify(v)})`); };
  const flipRef = (q) => (Array.isArray(q) ? [-q[0], q[1], q[2]] : typeof q === 'string' ? mirrorName(q) : { at: flipRef(q.at), ...(q.offset ? { offset: flipRef(q.offset) } : {}) });
  const one = (state, p) => {
    const st = CLOUD_STYLES[p.style ?? 'cumulus'], names = p.bones ?? [p.on ?? ['root', 'body', 'hips', 'chest'].find((n) => state.bones.some((b) => b.name === n)) ?? state.bones[0]?.name], mine = (s) => s.web === p.name;
    for (const n of names) if (!state.bones.some((b) => b.name === n)) throw new Error(`add_cloud: no bone '${n}' (bones: ${state.bones.map((b) => b.name).slice(0, 16).join(', ')})`);
    if (state.solids.some((s) => s.name === p.name && !mine(s))) throw new Error(`add_cloud: a solid '${p.name}' exists already`); state.solids = state.solids.filter((s) => !mine(s));
    const prim = { kind: 'cloud', points: p.size ? [p.at] : p.points, ...(p.size ? { size: p.size } : { radii: [p.radius].flat() }) }; for (const k of [...CLOUD_LOOK, 'seed', 'lump', 'puffs']) if (p[k] != null) prim[k] = p[k];
    const put = (name, extra) => state.solids.push({ name, web: p.name, csg: { prim: { ...prim, ...extra } }, color: p.color ?? st.color, rough: 1, metal: 0, ...(names.length > 1 ? { bone: null, bones: names } : { bone: names[0] }) }); const core = p.core ?? st.core; if (core) put(`${p.name}_core`, { layer: 'core' }); put(p.name, core || !st.core ? {} : { core: false });
    return { cloud: p.name, style: p.style ?? 'cumulus', bones: names, ...(core ? { core: `${p.name}_core` } : {}) };
  };
  return { add_cloud: {
    group: 'hard-surface',
    summary: "Cloud, mist, smoke, steam or vapour: a heap with a flat base to stand or lie on (at + size), or a trail along points (a mane that streams off a neck, breath, a comet's tail) that bends with its bones. Soft puffs in any engine; in three.js web/clouds.js draws the same cloud as true volume that a body sinks into. The same name again replaces it.",
    params: {
      name: { type: 'string', required: true, desc: "'bank', 'mane_1.L'. Cumulus and storm also make <name>_core, the opaque inside." },
      style: { type: 'enum', enum: Object.keys(CLOUD_STYLES), default: 'cumulus', desc: 'cumulus (white, heaped, solid inside), storm (the same, dark), wisp (streaming, soft: manes, tails, breath, steam), mist (thin, see-through: ground fog).' },
      at: { type: 'point', desc: 'A heap: the middle of its flat base.' }, size: { type: 'vec3', desc: 'A heap: [width, height, depth] in metres.' },
      points: { type: 'array', desc: "A trail: two or more points it runs through, [x,y,z] or joints ('tail_3.tail')." }, radius: { type: 'any', desc: 'A trail: its thickness, one number or a list from start to end ([0.2, 0.3, 0.05]).' },
      on: { type: 'string', desc: 'The bone that carries it (default the root).' }, bones: { type: 'strings', desc: 'A trail that bends: the bones along it, from start to end. Give them add_spring and it streams by itself.' },
      color: { type: 'color', desc: 'Lit side.' }, shade: { type: 'color', desc: 'Under side and folds: a sunset cloud is cream over violet, a storm grey over near-black.' }, opacity: { type: 'number', desc: '0.05 (haze) .. 1.' }, glow: { type: 'number', desc: 'Light of its own, so the dark side is never black (0.03 to 0.14 by style; 1 = lit from within).' },
      lump: { type: 'number', desc: '0 (smooth) .. 1.5 (towers and knobs).' }, puffs: { type: 'number', desc: 'How many puffs, times this (1). Fewer = cheaper to draw.' }, core: { type: 'bool', desc: 'The opaque inside (default: cumulus and storm).' }, textureSize: { type: 'number', desc: 'Pixels (512).' }, seed: { type: 'number' }, mirror: { type: 'bool', desc: 'Also make the other side (.L <-> .R).' },
    },
    example: { op: 'add_cloud', name: 'bank', at: [0, 0, 0], size: [3, 1.2, 2.2], on: 'root' },
    apply(state, p) {
      if (p.size ? p.points : !p.points) throw new Error("add_cloud: either a heap, at:[x,y,z] + size:[w,h,d], or a trail, points:[...] + radius"); if (p.size) { if (p.at == null) throw new Error('add_cloud.at: the middle of the flat base, [x,y,z]'); if (p.size.some((x) => !(x > 0))) throw new Error('add_cloud.size: three lengths above 0'); if (p.bones?.length > 1) throw new Error('add_cloud: a heap rides on one bone (on). A trail (points) can bend along several'); }
      else { if (!Array.isArray(p.points) || p.points.length < 2) throw new Error('add_cloud.points: two or more points, from start to end'); const r = [p.radius].flat(); if (p.radius == null || !r.length || r.some((x) => !(typeof x === 'number' && x >= 0)) || !r.some((x) => x > 0)) throw new Error('add_cloud.radius: the thickness of the trail in metres, a number or a list from start to end'); }
      num(p.opacity, 0.02, 1, 'opacity'); num(p.glow, 0, 5, 'glow'); num(p.lump, 0, 2, 'lump'); num(p.puffs, 0.2, 4, 'puffs'); num(p.textureSize, 64, 2048, 'textureSize'); for (const k of ['color', 'shade']) if (p[k]) parseColor(p[k]);
      const a = one(state, p); if (!p.mirror) return a; if (mirrorName(p.name) === p.name) throw new Error(`add_cloud mirror: the name needs a side (.L or .R), got '${p.name}'`);
      one(state, { ...p, name: mirrorName(p.name), ...(p.at != null ? { at: flipRef(p.at) } : {}), ...(p.points ? { points: p.points.map(flipRef) } : {}), ...(p.bones ? { bones: p.bones.map(mirrorName) } : {}), ...(p.on ? { on: mirrorName(p.on) } : {}) }); return { ...a, clouds: [p.name, mirrorName(p.name)] };
    },
  } };
};
