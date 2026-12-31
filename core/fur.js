// Fur for baked exports (settings.textures 'bake'): strands that follow the body, in the base colour and the normal
import { hyp3 } from './math.js';

// map, plus a sheen layer (KHR_materials_sheen) for the soft glow fuzz has at grazing angles. No extra triangles.
//
// A material is furry when it says fur: true (the 'fur' preset does; add_material {fur, furLength, furWidth,
// furContrast, furDepth, furSheen}). settings.fur false turns it off for a whole doc.
//
// 1. Flow (furFlow): the combing direction at every vertex. Fur lies away from the nose: back over the skull, down the
//    neck and body, down each limb, out along the tail and ears. That is "the way that leads further from the nose
//    through the skeleton", so each bone gets a sign (+ = head to tail, - = tail to head), the vertex blends its bones'
//    directions by skin weight, the head takes the direction straight away from the nose, a little gravity is added
//    and the result is laid flat on the surface.
// 2. Strands (strand): a 3D noise averaged along a short straight line in the flow direction (a line integral
//    convolution). Neighbours along the flow share most of their line, so they agree: a streak. Neighbours across it
//    don't. Nothing depends on a global coordinate, so the streaks stay clean where the flow turns.

export const FUR_DEFAULTS = { length: 1, width: null, depth: null, contrast: 0.3, sheen: 0.35 };
const STRETCH = 8; // a streak is this many strand widths long (x furLength)
const TEXELS = 3; // default strand width in texels: thinner than this and the texture cannot hold it

// the fur settings of one material-table entry (resolveMaterial's .fur) at this atlas's texel density, or null
export function furConfig(m, texelsPerMetre) {
  if (!m?.fur) return null;
  const f = { ...FUR_DEFAULTS, ...m.fur };
  const texel = 1 / Math.max(1, texelsPerMetre || 300);
  const width = Math.max(1.6 * texel, f.width ?? Math.max(0.0015, TEXELS * texel));
  return { width, len: width * STRETCH * Math.max(0.2, f.length), depth: f.depth ?? width * 0.3, contrast: Math.max(0, f.contrast), sheen: Math.max(0, Math.min(1, f.sheen)) };
}

// ---------------------------------------------------------------------------------------------------- noise
function h3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vn(x, y, z) { // smooth value noise, 0..1
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const a = h3(xi, yi, zi), b = h3(xi + 1, yi, zi), c = h3(xi, yi + 1, zi), d = h3(xi + 1, yi + 1, zi);
  const e = h3(xi, yi, zi + 1), f = h3(xi + 1, yi, zi + 1), g = h3(xi, yi + 1, zi + 1), h = h3(xi + 1, yi + 1, zi + 1);
  const ab = a + (b - a) * u, cd = c + (d - c) * u, ef = e + (f - e) * u, gh = g + (h - g) * u;
  const lo = ab + (cd - ab) * v, hi = ef + (gh - ef) * v;
  return lo + (hi - lo) * w;
}

// Averaged noise along the flow: K taps each way over `len`, cells `w` wide. -> about -1..1, mean 0
const K = 5, TAPS = [];
{ let s = 0; for (let k = -K; k <= K; k++) { const t = 0.5 + 0.5 * Math.cos((Math.PI * k) / (K + 1)); TAPS.push(t); s += t; } for (let i = 0; i < TAPS.length; i++) TAPS[i] /= s; }
export function lic(px, py, pz, fx, fy, fz, w, len, seed) {
  const iw = 1 / w, st = len / (2 * K) * iw;
  const x = px * iw + seed, y = py * iw + seed * 1.7, z = pz * iw - seed * 0.6;
  let a = 0;
  for (let k = -K; k <= K; k++) a += TAPS[k + K] * vn(x + fx * st * k, y + fy * st * k, z + fz * st * k);
  return a;
}
const GAIN = 4.4, CLUMP_GAIN = 4.2; // (measured: the average's spread is ~1/5 of the noise's range)
export const STREAK_GAIN = GAIN; // (core/finish.js: wood grain, brushing, scratches)
export const clamp1 = (x) => (x < -1 ? -1 : x > 1 ? 1 : x);

// One strand value at a surface point: -1 (the dark gap between strands) .. +1 (the lit top of a strand).
// q: point (m, bind pose), f: unit flow direction, c: furConfig
export function strand(q, f, c) {
  const wide = clamp1((lic(q[0], q[1], q[2], f[0], f[1], f[2], c.width, c.len, 0) - 0.5) * GAIN);
  const thin = clamp1((lic(q[0], q[1], q[2], f[0], f[1], f[2], c.width * 0.55, c.len * 0.55, 11.3) - 0.5) * GAIN);
  // strands of two widths; the gaps between them (where both are low) go darkest
  const s = 0.5 * wide + 0.5 * thin;
  return s - 0.35 * Math.max(0, -s) * Math.max(0, -s) * 2;
}
// Clumps: locks a few strands wide, a little lighter or darker than their neighbours. -1..1
export function clump(q, f, c) {
  return clamp1((lic(q[0], q[1], q[2], f[0], f[1], f[2], c.width * 4.5, c.len * 2.2, 31.7) - 0.5) * CLUMP_GAIN);
}
// colour multiplier and relief (m) at a point
export const furShade = (q, f, c) => 1 + c.contrast * (0.8 * strand(q, f, c) + 0.28 * clump(q, f, c));
// The multiplier per colour channel: the dark between strands is warm (blue drops most), so pale fur shades to cream
// and not to grey.
const WARM = [0.8, 1, 1.25];
export const furTint = (mul, k) => (mul < 1 ? 1 + (mul - 1) * WARM[k] : mul);
// (relief uses the wide strands only: the thin ones are under two texels wide, and a normal map of them ripples)
export const furHeight = (q, f, c) => c.depth * (0.5 + 0.5 * clamp1((lic(q[0], q[1], q[2], f[0], f[1], f[2], c.width, c.len, 0) - 0.5) * GAIN));

// ---------------------------------------------------------------------------------------------------- flow
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => hyp3(a[0], a[1], a[2]);
// the bone with the most weight on vertex i
const mainBone = (p, i) => { let k = 0; for (let j = 1; j < 4; j++) if (p.weights[i * 4 + j] > p.weights[i * 4 + k]) k = j; return p.joints[i * 4 + k]; };
const HEADISH = /head|skull|jaw|snout|muzzle|face|beak|bill/i;
const NOSE = /(^|[^a-z])(nose|nostrils?|snout|muzzle|beak|bill)([^a-z]|$)/i;

// Where the nose is: a shape or solid named as one (nose, snout, muzzle, beak, bill), the one furthest forward (+z);
// else the frontmost skin of a bone named like a head; else null (no head: the flow is bones + gravity only).
// isNose(name): the caller's own test (export.js passes template.js featureOf, which knows sides and compounds)
export function findNose(bones, parts, isNose = (name) => NOSE.test(name || '')) {
  let best = null;
  const take = (c) => { if (!best || c[2] > best[2]) best = c; };
  for (const p of parts) {
    for (const s of p.sdf?.shapes || []) {
      if (s.mode === 'subtract' || s.mode === 'intersect' || s.mode === 'shell' || !s.aabb) continue;
      if (isNose(s.id) || isNose(s.group)) take([0, 1, 2].map((k) => (s.aabb[0][k] + s.aabb[1][k]) / 2));
    }
    if (!p.sdf && isNose(p.name)) { const c = [0, 0, 0], n = p.positions.length / 3; for (let i = 0; i < n * 3; i++) c[i % 3] += p.positions[i] / n; take(c); }
  }
  if (best) return best;
  const heads = new Set(bones.map((b, i) => (/head|skull/i.test(b.name) ? i : -1)).filter((i) => i >= 0));
  if (!heads.size) return null;
  for (const p of parts) {
    if (!p.joints) continue;
    for (let i = 0; i < p.positions.length / 3; i++) if (heads.has(mainBone(p, i))) take([p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]]);
  }
  return best;
}

// How far each bone's head and tail lie from the nose, through the skeleton (Infinity: no nose given)
export function bonePath(bones, nose, noseBone) {
  const n = bones.length, dH = new Float64Array(n).fill(Infinity), dT = new Float64Array(n).fill(Infinity);
  if (nose && noseBone >= 0) { dH[noseBone] = len3(sub(bones[noseBone].head, nose)); dT[noseBone] = len3(sub(bones[noseBone].tail, nose)); }
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  const L = bones.map((b) => len3(sub(b.tail, b.head)));
  for (let pass = 0, moved = true; moved && pass < n + 2; pass++) {
    moved = false;
    const relax = (arr, i, v) => { if (v < arr[i] - 1e-9) { arr[i] = v; moved = true; } };
    for (let i = 0; i < n; i++) {
      relax(dT, i, dH[i] + L[i]); relax(dH, i, dT[i] + L[i]);
      const pi = bones[i].parent != null ? idx.get(bones[i].parent) : null;
      if (pi == null) continue;
      const a = len3(sub(bones[i].head, bones[pi].head)), b = len3(sub(bones[i].head, bones[pi].tail));
      relax(dH, i, Math.min(dH[pi] + a, dT[pi] + b));
      relax(dH, pi, dH[i] + a); relax(dT, pi, dH[i] + b);
    }
  }
  return { dH, dT };
}
// Per bone: +1 when its tail is further from the nose (through the skeleton) than its head, else -1.
const boneSigns = ({ dH, dT }) => Array.from(dH, (_, i) => (Number.isFinite(dH[i]) && dT[i] < dH[i] ? -1 : 1));

// Sets p.flow (Float32Array, a unit tangent per vertex) on every part. gravity: how much the fur hangs (0 = none).
export function furFlow(bones, parts, { gravity = 0.35, isNose = undefined } = {}) {
  const nose = findNose(bones, parts, isNose);
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  // the nose's bone: the main bone of the skin nearest the nose
  let noseBone = -1;
  if (nose) {
    let bd = Infinity;
    for (const p of parts) {
      const single = p.joints ? -1 : idx.get(p.bone) ?? -1;
      if (!p.joints && single < 0) continue;
      for (let i = 0; i < p.positions.length / 3; i++) {
        const d = hyp3(p.positions[i * 3] - nose[0], p.positions[i * 3 + 1] - nose[1], p.positions[i * 3 + 2] - nose[2]);
        if (d < bd) { bd = d; noseBone = p.joints ? mainBone(p, i) : single; }
      }
    }
  }
  const path = bonePath(bones, nose, noseBone), sign = boneSigns(path);
  const dir = bones.map((b, i) => { const d = sub(b.tail, b.head), l = len3(d); return l > 1e-9 ? d.map((x) => (x / l) * sign[i]) : [0, 0, 0]; });
  // the head: the nose's bone, its head-named ancestors, and everything that hangs off them (ears, jaw, lids)
  const head = new Set();
  if (noseBone >= 0) {
    let top = noseBone;
    for (let b = bones[top]; b.parent != null && HEADISH.test(bones[idx.get(b.parent)].name); b = bones[top]) top = idx.get(b.parent);
    head.add(top);
    for (let grew = true; grew;) { grew = false; bones.forEach((b, i) => { if (!head.has(i) && b.parent != null && head.has(idx.get(b.parent))) { head.add(i); grew = true; } }); }
  }
  // its size: most of the head's skin is within R of the nose; the straight-from-the-nose direction fades out past it
  let R = 0;
  if (nose) {
    const ds = [];
    for (const p of parts) {
      const single = p.joints ? -1 : idx.get(p.bone) ?? -1;
      for (let i = 0; i < p.positions.length / 3; i++) {
        if (!head.has(p.joints ? mainBone(p, i) : single)) continue;
        ds.push(hyp3(p.positions[i * 3] - nose[0], p.positions[i * 3 + 1] - nose[1], p.positions[i * 3 + 2] - nose[2]));
      }
    }
    ds.sort((a, b) => a - b);
    R = ds.length ? ds[Math.floor(ds.length * 0.8)] : 0;
  }
  for (const p of parts) {
    const n = p.positions.length / 3, F = new Float32Array(n * 3), P = p.positions, N = p.normals;
    const single = p.joints ? null : dir[idx.get(p.bone)] || null;
    for (let i = 0; i < n; i++) {
      let fx = 0, fy = 0, fz = 0;
      if (p.joints) for (let k = 0; k < 4; k++) { const w = p.weights[i * 4 + k]; if (!(w > 0)) continue; const d = dir[p.joints[i * 4 + k]]; if (!d) continue; fx += w * d[0]; fy += w * d[1]; fz += w * d[2]; }
      else if (single) { fx = single[0]; fy = single[1]; fz = single[2]; }
      if (nose && R > 0) {
        const rx = P[i * 3] - nose[0], ry = P[i * 3 + 1] - nose[1], rz = P[i * 3 + 2] - nose[2], rl = hyp3(rx, ry, rz);
        const t = Math.min(1, Math.max(0, (rl - 0.6 * R) / (0.7 * R))), a = 1 - t * t * (3 - 2 * t);
        if (a > 0 && rl > 1e-9) { fx += (rx / rl - fx) * a; fy += (ry / rl - fy) * a; fz += (rz / rl - fz) * a; }
      }
      fy -= gravity;
      const nx = N ? N[i * 3] : 0, ny = N ? N[i * 3 + 1] : 1, nz = N ? N[i * 3 + 2] : 0;
      let d = fx * nx + fy * ny + fz * nz; fx -= nx * d; fy -= ny * d; fz -= nz * d;
      let l = hyp3(fx, fy, fz);
      if (l < 0.05) { // a pole (the flow points straight out of the skin: a tail tip, a crown): hang, else run back
        for (const g of [[0, -1, 0], [0, 0, -1], [1, 0, 0]]) {
          d = g[0] * nx + g[1] * ny + g[2] * nz; fx = g[0] - nx * d; fy = g[1] - ny * d; fz = g[2] - nz * d; l = hyp3(fx, fy, fz);
          if (l > 0.3) break;
        }
      }
      l = l || 1;
      F[i * 3] = fx / l; F[i * 3 + 1] = fy / l; F[i * 3 + 2] = fz / l;
    }
    p.flow = F;
  }
  return { path, sign, nose, noseBone: noseBone >= 0 ? bones[noseBone].name : null, headRadius: R, reversed: bones.filter((_, i) => sign[i] < 0).map((b) => b.name) };
}
