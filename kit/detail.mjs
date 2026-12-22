// Surface and shape detail: a faceted lofted body, plating with panel seams, and small fittings (antenna, grab rail,
// light bar, stowage box). What turns a blockout into a designed machine: shaped sections, seams, fittings, lights.
import { r5, add, sub, scale, norm, cross, dot, len, axisVec, perp, ring, lerp3 } from './mech.mjs';
import { lamp, boltRow } from './mech.mjs';

// loftHull(K, name, bone, sections, m): a faceted body through cross-sections along Z. sections = [{z, pts: [[x, y], ...]}]
// (every section the same number of points, in the same order round the outline, convex). Each pair of sections is a
// hull; all are unioned into `name`. mirror: true takes pts for the +X half (x >= 0, top to bottom) and mirrors them.
// Returns { name, at(i, j, u, v): a point on facet (section i -> i+1, edge j -> j+1), quad(i, j), normalOut(i, j) }.
export function loftHull(K, name, bone, sections, m = 'armour', { mirror = false } = {}) {
  const S = sections.map((s) => ({ z: s.z, pts: mirror ? [...s.pts, ...[...s.pts].reverse().filter((p) => p[0] > 1e-9).map(([x, y]) => [-x, y])] : s.pts }));
  const P3 = (i, j) => { const s = S[i], p = s.pts[((j % s.pts.length) + s.pts.length) % s.pts.length]; return [p[0], p[1], s.z]; };
  for (let i = 0; i + 1 < S.length; i++) {
    const n = i === 0 ? name : `${name}_s${i}`;
    K.hull(n, bone, [...S[i].pts.map((p) => [p[0], p[1], S[i].z]), ...S[i + 1].pts.map((p) => [p[0], p[1], S[i + 1].z])], m);
    if (i) K.join(name, n);
  }
  const quad = (i, j) => [P3(i, j), P3(i + 1, j), P3(i + 1, j + 1), P3(i, j + 1)];
  const centre = (i) => { const s = S[i], c = s.pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]); return [c[0] / s.pts.length, c[1] / s.pts.length, s.z]; };
  const normalOut = (i, j) => { const q = quad(i, j), mid = scale(add(add(q[0], q[1]), add(q[2], q[3])), 0.25), c = lerp3(centre(i), centre(i + 1), 0.5); return norm(sub(mid, c)); };
  return { name, sections: S, quad, normalOut, at: (i, j, u, v) => K.facetPoint(quad(i, j), u, v), count: S[0].pts.length };
}

// platePanels(K, name, bone, quad, outward, opts): armour plates tiled on a facet with seams between them: nu x nv
// plates inside a margin, each a bevelled plate h proud (sunk 4 mm, so it touches). bolts: a bolt in each plate corner.
export function platePanels(K, name, bone, quad, outward, { nu = 2, nv = 1, margin = 0.06, gap = 0.025, h = 0.014, m = 'armour', bolts = false, skip = [] } = {}) {
  const out = [];
  const L = (q, u, v) => K.facetPoint(q, u, v), lu = len(sub(quad[1], quad[0])), lv = len(sub(quad[3], quad[0]));
  const mu = Math.min(0.4, margin / lu), mv = Math.min(0.4, margin / lv), gu = gap / lu, gv = gap / lv;
  const cu = (1 - 2 * mu - (nu - 1) * gu) / nu, cv = (1 - 2 * mv - (nv - 1) * gv) / nv;
  for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) {
    if (skip.includes(`${a},${b}`)) continue;
    const u0 = mu + a * (cu + gu), v0 = mv + b * (cv + gv), n = `${name}_${a}${b}`;
    K.facetPlate(n, bone, quad, outward, [u0, u0 + cu], [v0, v0 + cv], h, m);
    out.push(n);
    if (bolts) K.facetBolts(`${n}_b`, bone, quad, outward, [[u0 + cu * 0.08, v0 + cv * 0.12], [u0 + cu * 0.92, v0 + cv * 0.12], [u0 + cu * 0.08, v0 + cv * 0.88], [u0 + cu * 0.92, v0 + cv * 0.88]].map(([u, v]) => [u, v]), 'gunmetal', h + 0.006); // heads 6 mm proud of the plate, not flush with it
  }
  void L;
  return out;
}

// A whip antenna on a surface: base boss, mast, tip.
export function antenna(K, name, bone, base, { h = 0.9, r = 0.008, dir = [0, 1, 0], m = 'graphite' } = {}) {
  const D = axisVec(dir), top = add(base, scale(D, h));
  K.rev(`${name}_base`, bone, sub(base, scale(D, 0.004)), add(base, scale(D, 0.05)), [[0, 0], [r * 4.5, 0], [r * 3.6, 0.03], [r * 1.6, 0.054], [0, 0.054]], m, { segments: 12 });
  K.cyl(`${name}_mast`, bone, add(base, scale(D, 0.045)), top, r, 'steel', { segments: 6 });
  K.O('add_solid', { name: `${name}_tip`, kind: 'sphere', center: r5(top), radius: r * 1.8, segments: 8, bone, ...K.M('signal') });
  return [`${name}_base`, `${name}_mast`, `${name}_tip`];
}

// A U-shaped grab rail standing `standoff` off a surface between a and b (normal = out of the surface).
export function grabRail(K, name, bone, a, b, normal, { standoff = 0.07, r = 0.012, m = 'steel' } = {}) {
  const N = axisVec(normal), a1 = add(a, scale(N, standoff)), b1 = add(b, scale(N, standoff));
  K.cyl(`${name}_a`, bone, sub(a, scale(N, 0.006)), a1, r, m, { segments: 8 });
  K.cyl(`${name}_b`, bone, sub(b, scale(N, 0.006)), b1, r, m, { segments: 8 });
  K.cyl(`${name}_bar`, bone, sub(a1, scale(norm(sub(b1, a1)), r)), add(b1, scale(norm(sub(b1, a1)), r)), r, m, { segments: 8 });
  return [`${name}_a`, `${name}_b`, `${name}_bar`];
}

// A light bar on a surface: a housing strip with n lamps looking along `normal`.
export function lightBar(K, name, bone, center, normal, along, { n = 4, length = 0.6, r = 0.035, m = 'graphite' } = {}) {
  const N = axisVec(normal), U = norm(sub(axisVec(along), scale(N, dot(axisVec(along), N)))), V = cross(N, U), dep = r * 1.3;
  const P = (u, v, d) => add(center, add(add(scale(U, u), scale(V, v)), scale(N, d)));
  K.hull(`${name}_housing`, bone, [-1, 1].flatMap((su) => [-1, 1].flatMap((sv) => [P((su * length) / 2, sv * r * 1.4, -0.004), P((su * length) / 2 * 0.97, sv * r * 1.2, dep)])), m);
  const out = [`${name}_housing`];
  for (let i = 0; i < n; i++) out.push(...lamp(K, `${name}_l${i}`, bone, P((i / (n - 1 || 1) - 0.5) * length * 0.8, 0, dep - 0.004), N, { r, depth: 0.012, m: 'gunmetal' }));
  return out;
}

// A stowage box on a surface (bottom face centred at `base`, `up` = out of the surface): body, lid seam, latches.
export function stowageBox(K, name, bone, base, [w, h, d], { up = [0, 1, 0], along = [0, 0, 1], m = 'graphite', latch = 'steel' } = {}) {
  const N = axisVec(up), U = norm(sub(axisVec(along), scale(N, dot(axisVec(along), N)))), V = cross(N, U);
  const P = (u, v, n) => add(base, add(add(scale(U, u), scale(V, v)), scale(N, n)));
  const box = (nm, u0, u1, v0, v1, n0, n1, mm) => K.hull(nm, bone, [u0, u1].flatMap((u) => [v0, v1].flatMap((v) => [n0, n1].map((nn) => P(u, v, nn)))), mm);
  box(`${name}_body`, -d / 2, d / 2, -w / 2, w / 2, -0.004, h * 0.72, m);
  box(`${name}_lid`, -d / 2 + 0.006, d / 2 - 0.006, -w / 2 + 0.006, w / 2 - 0.006, h * 0.72 + 0.002, h, m);
  K.allow(`${name}_lid`, `${name}_body`, 'stowage box lid on its body'); // (same bone: never tested; kept for clarity)
  for (const s of [-1, 1]) box(`${name}_latch${s > 0 ? 'a' : 'b'}`, d / 2 - 0.004, d / 2 + 0.012, s * w * 0.28 - 0.025, s * w * 0.28 + 0.025, h * 0.55, h * 0.86, latch);
  return [`${name}_body`, `${name}_lid`];
}
