// Clothes: cut from the smooth body suit that comes with the human (no toes, no navel), pushed out to cloth thickness and
// then hung: below the chest, hips or knee cloth falls from whatever sticks out above it and only comes back in as fast as the
// cut allows, so a shirt bridges a belly and trousers hang from the thigh. Regions are written on the template, once.
import { sub, dot, norm } from '../math.js';
import { X, pick, split, normals, smooth, hem, lerpRow } from './mesh.js';

// sleeve: 0 shoulder .. 1 wrist; hem / waist / cuff: template heights (decimetres: crotch 0, knee -3.7, ankle -7.4, waist 2.1, chest 4);
// ease: metres off the skin; taper: how fast it comes back in when it hangs (big = close fitting)
export const TOPS = {
  tee: { sleeve: 0.27, hem: 0.35, ease: 0.011, taper: 0.3, collar: 'round' }, longsleeve: { sleeve: 0.97, hem: 0.35, ease: 0.011, taper: 0.3, collar: 'round' }, tank: { sleeve: -0.06, hem: 0.5, ease: 0.008, taper: 0.4, collar: 'scoop' },
  shirt: { sleeve: 0.98, hem: 0.15, ease: 0.015, taper: 0.18, collar: 'shirt', placket: true }, polo: { sleeve: 0.3, hem: 0.3, ease: 0.013, taper: 0.22, collar: 'shirt' },
  sweater: { sleeve: 0.98, hem: 0.45, ease: 0.024, taper: 0.16, collar: 'round', bands: true }, turtleneck: { sleeve: 0.98, hem: 0.45, ease: 0.015, taper: 0.3, collar: 'high' }, hoodie: { sleeve: 0.98, hem: 0.3, ease: 0.03, taper: 0.1, collar: 'hood', bands: true },
  blouse: { sleeve: 0.55, hem: 0.5, ease: 0.013, taper: 0.22, collar: 'scoop' },
};
export const OVERS = {
  jacket: { sleeve: 0.99, hem: 0.1, ease: 0.032, taper: 0.1, collar: 'stand', open: 0.3 }, blazer: { sleeve: 0.95, hem: -0.35, ease: 0.028, taper: 0.16, collar: 'lapel', open: 0.16, vee: 2.6 }, vest: { sleeve: 0.02, hem: 0.2, ease: 0.036, taper: 0.12, collar: 'round', open: 0.22 },
  coat: { sleeve: 0.99, hem: 1.3, tail: -4.2, ease: 0.034, taper: 0.2, collar: 'lapel', open: 0.12, vee: 3.2 },
};
export const BOTTOMS = {
  jeans: { cuff: -7.4, waist: 1.65, ease: 0.01, taper: 0.13 }, trousers: { cuff: -7.45, waist: 1.75, ease: 0.013, taper: 0.1 }, wide: { cuff: -7.5, waist: 1.85, ease: 0.015, taper: 0.02 }, leggings: { cuff: -7.1, waist: 1.85, ease: 0.004, taper: 9 },
  shorts: { cuff: -2.9, waist: 1.7, ease: 0.015, taper: 0.04 }, skirt: { length: -3.4, waist: 1.75, ease: 0.012, flare: 0.16 }, long_skirt: { length: -6.9, waist: 1.75, ease: 0.012, flare: 0.1 },
};
export const DRESSES = { dress: { sleeve: 0.22, collar: 'scoop', length: -3.3, flare: 0.2, ease: 0.009, taper: 2 }, gown: { sleeve: 0.95, collar: 'round', length: -7.2, flare: 0.16, ease: 0.01, taper: 2 }, sundress: { sleeve: -0.06, collar: 'scoop', length: -3.0, flare: 0.3, ease: 0.008, taper: 2 } };
export const SHOES = ['sneakers', 'shoes', 'boots', 'flats', 'barefoot'];

const sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const SH = [1.68, 5.25, 0.15], WR = [4.31, 2.45, 1.4], AX = sub(WR, SH), A2 = dot(AX, AX);
export const armAt = (r) => { const q = [Math.abs(r[6]) - SH[0], r[7] - SH[1], r[8] - SH[2]]; return dot(q, AX) / A2; };
export const ARM = 12, isArm = (r) => r[ARM] > 0.5; // (the artist weights know best what is arm: person.js sums them into this column)
const neckline = (kind, r, o = {}) => { // height the garment reaches at this side of the neck (front and back run into each other over the shoulder)
  const x = Math.abs(r[6]), z = r[8], t = sm(-0.25, 0.75, z), F = (front, back) => front * t + back * (1 - t);
  if (kind === 'high') return 6.35; if (kind === 'stand') return F(5.9, 6.02); if (kind === 'hood') return F(5.62 + x * 0.2, 5.95);
  if (kind === 'scoop') return F(4.72 + x * x * 0.75, 5.62); if (kind === 'shirt') return F(5.5 + x * 0.3, 5.9); if (kind === 'lapel') return F(Math.min(5.9, (o.vee ?? 3) + x * 3.1), 5.9);
  return F(5.36 + x * 0.3, 5.74);
};
// > 0 inside the garment
export const topRegion = (o) => (r) => { const arm = isArm(r), a = armAt(r); let f = neckline(o.collar, r, o) - r[7]; if (o.sleeve < 0) f = Math.min(f, arm || Math.abs(r[6]) > 1.15 ? 1.32 - Math.abs(r[6]) + Math.max(0, 4.6 - r[7]) * 0.5 : 9); else if (arm) f = Math.min(f, (o.sleeve - a) * 3.9); if (!arm) f = Math.min(f, r[7] - o.hem); if (o.open != null && r[8] > -0.2 && !arm) f = Math.min(f, Math.abs(r[6]) - o.open * (0.35 + 0.65 * Math.max(0, Math.min(1, (4.5 - r[7]) / 4)))); return f; };
export const pantsRegion = (o) => (r) => (Math.abs(r[6]) > 2.75 && r[7] > -0.5 ? -1 : Math.min(o.waist + (r[8] < 0 ? 0.08 : 0) - r[7], r[7] - o.cuff));
export const skirtRegion = (o) => (r) => Math.min(o.waist - r[7], r[7] - (o.length ?? -3.4), o.open != null && r[8] > 0 ? Math.abs(r[6]) - o.open : 9);

// Cloth hangs: each point goes out at least as far from the axis as anything above it in the same direction, less taper x the drop.
export function drape(m, axis, taper, ok, reach = 9, side = 0) {
  const id = [], q = []; m.rows.forEach((r, i) => { if (!ok(r)) return; const c = axis(r[1]), x = r[0] - c[0], z = r[2] - c[1]; id.push(i); q.push([Math.atan2(x, z), Math.hypot(x, z), r[1], c]); });
  const ord = q.map((_, k) => k).sort((a, b) => q[b][2] - q[a][2]), out = q.map((e) => e[1]);
  for (let a = 0; a < ord.length; a++) { const A = q[ord[a]]; let best = A[1]; for (let b = 0; b < a; b++) { const B = q[ord[b]], dy = B[2] - A[2]; if (dy > reach) continue; let d = Math.abs(A[0] - B[0]); if (d > Math.PI) d = 2 * Math.PI - d; if (d > 0.5) continue; const v = B[1] * (1 - 0.84 * d * d) - (taper + side * Math.sin(A[0]) ** 2) * dy; if (v > best) best = v; } out[ord[a]] = best; }
  id.forEach((i, k) => { const r = m.rows[i], [t, , , c] = q[k]; r[0] = c[0] + Math.sin(t) * out[k]; r[2] = c[1] + Math.cos(t) * out[k]; });
}
// a hem hangs level, whatever the body under it does
export function levelHem(m, level, cm, reach) {
  const l = m.rows.filter((r) => !isArm(r) && Math.abs(r[7] - level) < 0.25), k = l.reduce((a, r) => a + (r[1] - (r[7] - level) * cm), 0) / (l.length || 1); if (!l.length) return;
  for (const r of m.rows) if (!isArm(r)) { const t = 1 - sm(0.06 * reach, reach, r[7] - level); r[1] += (k + (r[7] - level) * cm - r[1]) * t; } normals(m);
}
// suit: rows of the body suit mesh; keep(row, min): moves a row out until it clears the skin by min
export function garment(suit, region, o, ctx, { over = 0, drapes = [], ease = null, soft = 3, level = null, cm = 0.1 } = {}) {
  // a margin of extra cloth past the cut, so smoothing and hanging see beyond it
  let m = pick({ ...suit, rows: suit.rows.map((r) => Float64Array.from(r)) }, (_, k) => suit.tris[k].some((i) => region(suit.rows[i]) > -0.55));
  const e = (r) => (ease ? ease(r) : o.ease) + over;
  smooth(m, soft, 0.5); normals(m);
  for (const r of m.rows) { const d = e(r); for (let c = 0; c < 3; c++) r[c] += r[3 + c] * d * 0.8; }
  for (const r of m.rows) ctx.clear(r, e(r));
  for (const d of drapes) drape(m, d.axis, d.taper, d.ok, d.reach, d.side);
  smooth(m, 5, 0.45, (r) => (isArm(r) ? 0.4 : 1)); for (const r of m.rows) ctx.clear(r, e(r) * 0.75);
  normals(m);
  if (level != null) { levelHem(m, level, cm, 1.6); for (const r of m.rows) ctx.clear(r, e(r) * 0.8); normals(m); }
  m = pick(split(m, region, 1), (t) => t & 1); m.tag = m.tag.map(() => 0);
  return m;
}
export { sm, hem, lerpRow, X, norm };
