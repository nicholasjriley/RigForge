// A painted animal eye: add_shape {mode:'paint', kind:'sphere', center (the middle of the eyeball), radius (a little over
// the eyeball's), front (where it looks), iris:{...}}. One paint draws the whole ball: the white, a dark ring where the iris
// begins, fibres that run in to the pupil, a paler collar round it, flecks, and a pupil that is round, a slit, or a bar.
// Asked for per texel in a baked export (per vertex otherwise), so it is as sharp as the texture: give the eyes' group more
// of it with settings.groupTexels.
import { hyp3, dot, cross, norm } from './math.js';

const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vn(x, y, z) { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k), m = (a, b, t) => a + (b - a) * t; return m(m(m(hash(i, j, k), hash(i + 1, j, k), u), m(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), m(m(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), m(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w); }
export const PUPILS = ['round', 'slit', 'bar', 'none'];
export const IRIS_DOC = "paint, sphere: draw a whole animal eye on an eyeball. {color: the iris (default the shape's color), inner: its colour near the pupil, ring: the dark edge, white: the eyeball outside it, pupil: round|slit|bar|none, pupilColor, open: 0..1 how wide the pupil is (0.35), size: half the angle the iris covers in degrees (default 48: an animal shows little white), fibre: 0..1 (0.6), seed}. front = where it looks.";

export function checkIris(p, parseColor) {
  const q = p.iris; if (q == null) return;
  if (typeof q !== 'object' || Array.isArray(q)) throw new Error("iris: an object like {color:'#c98a1e', pupil:'slit'}");
  if (p.mode !== 'paint' || p.kind !== 'sphere') throw new Error("iris goes on a paint sphere round the eyeball: {kind:'sphere', mode:'paint', center: the middle of the eye, radius: a little more than the eye, front: where it looks, iris:{...}}");
  const known = ['color', 'inner', 'ring', 'white', 'pupil', 'pupilColor', 'open', 'size', 'fibre', 'seed'], odd = Object.keys(q).find((k) => !known.includes(k));
  if (odd) throw new Error(`iris: unknown '${odd}'. Fields: ${known.join(', ')}`);
  for (const k of ['color', 'inner', 'ring', 'white', 'pupilColor']) if (q[k] != null) parseColor(q[k]);
  if (q.pupil != null && !PUPILS.includes(q.pupil)) throw new Error(`iris.pupil: ${PUPILS.join(', ')} (got '${q.pupil}')`);
  for (const k of ['open', 'fibre']) if (q[k] != null && !(q[k] >= 0 && q[k] <= 1)) throw new Error(`iris.${k}: 0..1 (got ${q[k]})`);
  if (q.size != null && !(q.size >= 10 && q.size <= 89)) throw new Error(`iris.size: 10 to 89 degrees (got ${q.size})`);
}
// the numbers a prepared shape carries (plain data: it goes to the bake's workers)
export function prepIris(s, parseColor) {
  const q = s.iris, F = norm(typeof s.front === 'string' ? AX[s.front] : s.front || [0, 0, 1]), side = Math.abs(F[1]) > 0.98 ? [1, 0, 0] : norm(cross([0, 1, 0], F)), c = parseColor(q.color ?? s.color, '#c98a1e'), k = (v, m) => v.map((x) => Math.min(1, x * m));
  const lift = c.map((v, i) => Math.min(1, v * 1.25 + [0.16, 0.12, 0.03][i]));
  return { F, X: side, Y: cross(F, side), color: c, inner: q.inner ? parseColor(q.inner) : lift, ring: q.ring ? parseColor(q.ring) : k(c, 0.16), white: q.white ? parseColor(q.white) : [0.36, 0.27, 0.2], pc: q.pupilColor ? parseColor(q.pupilColor) : [0.012, 0.01, 0.01], pupil: q.pupil ?? 'round', open: q.open ?? 0.35, size: ((q.size ?? 48) * Math.PI) / 180, fibre: q.fibre ?? 0.6, seed: q.seed ?? 1 };
}
export function irisAt(s, p) {
  const e = s._iris, c = s.center, d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], l = hyp3(d[0], d[1], d[2]) || 1, f = dot(d, e.F) / l, x = dot(d, e.X) / l, y = dot(d, e.Y) / l;
  const r = Math.acos(Math.max(-1, Math.min(1, f))) / e.size, h = Math.hypot(x, y) || 1, cx = x / h, cy = y / h, S = e.seed * 7.31, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // the pupil: how far inside its outline, in units of the iris radius (over 0 = in it)
  const u = cx * r, v = cy * r; let q = -1;
  if (e.pupil === 'round') q = 0.12 + 0.6 * e.open - r;
  else if (e.pupil !== 'none') { const [a, b] = e.pupil === 'bar' ? [v, u] : [u, v], tall = e.pupil === 'bar' ? 0.62 : 0.84, w = 0.05 + 0.5 * e.open, t = Math.abs(b) / tall; q = (e.pupil === 'bar' ? w * (1 - t ** 4) : w * (1 - t * t)) - Math.abs(a); if (t > 1) q = Math.min(q, -0.05 * (t - 1)); }
  // fibres: noise that is fine round the eye and long towards the pupil
  const wob = (vn(cx * 5 + S, cy * 5, r * 3) - 0.5) * 0.5, n1 = vn((cx + wob * cy * 0.1) * 21 + S, (cy - wob * cx * 0.1) * 21 + 9, r * 2.2), n2 = vn(cx * 46 + S, cy * 46 + 3, r * 4.5), n3 = vn(u * 9 + S, v * 9, 4.2), fib = (n1 * 0.62 + n2 * 0.38 - 0.5) * 2;
  let col = mix(e.inner, e.color, ss(0.2, 0.72, r + wob * 0.35)); const k = 1 + e.fibre * (fib * 0.62 - 0.05); col = col.map((a) => Math.max(0, a * k));
  col = mix(col, e.inner, e.fibre * 0.5 * ss(0.62, 0.86, n2) * ss(1, 0.5, r)); col = col.map((a) => a * (1 - 0.35 * e.fibre * ss(0.66, 0.8, n3)));
  if (q > -0.16) col = mix(col, e.ring, 0.55 * ss(-0.09, -0.01, q)); // (a shadow at the pupil's lip)
  col = mix(col, e.ring, ss(0.76, 0.99, r + fib * 0.03)); col = mix(col, e.white, ss(1.02, 1.2, r));
  return mix(col, e.pc, ss(-0.018, 0.018, q));
}
