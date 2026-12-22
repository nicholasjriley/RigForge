// Ultra-low-poly ("faceted") geometry, Dec 2026. Promoted from the 16 crowd agents built with Rig Forge in
// another project: every body part an exact convex hull of a few rings of points, rigid on ONE
// bone, so the triangle count is known before anything is built (a hull of V points has 2V - 4 triangles) and a crowd
// shader can skin it as p' = rotate(q, p) + t.
//
//   ringHullPoints   add_solid {kind:'hull', along | from+to, sections, sides, front, phase}: rings across an axis
//                    (the loft's section tuple [t, rx, rz, power, ox, oz]) instead of hand-placed points
//   facetPlan        settings {style:'faceted', budget}: every flesh add-shape becomes the hull of rings sampled from its
//                    own surface, rigid on its bone; one facet length for the whole model is solved from the budget
//   facePaint        paint shapes colour whole faces of a faceted part (sampled at each face's centre)
//   neighbourOverlaps the joint overlaps a faceted rig is built on, allowed automatically for check's clash test
import { add, sub, scale, dot, cross, len, norm, lerp, dist, segClosest, quatFromEuler, quatRotate, mirrorName } from './math.js';

const AXV = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const M = (v) => [-v[0], v[1], v[2]];
const unFront = (f) => (Array.isArray(f) ? M(f) : ({ x: '-x', '-x': 'x' }[f] || f));
export const hullTris = (V) => Math.max(0, 2 * V - 4);

// The loft's local frame: y along the axis, z = `front` (default +Z, the character's front; +Y when the axis runs
// along +-Z), x = y cross z (the character's left when the axis points up).
export function ringFrame(a, b, front) {
  const ax = sub(b, a), L = len(ax) || 1e-9, y = scale(ax, 1 / L);
  let zf = typeof front === 'string' ? AXV[front] : front || [0, 0, 1];
  let zp = sub(zf, scale(y, dot(zf, y)));
  if (len(zp) < 1e-3) { zf = [0, 1, 0]; zp = sub(zf, scale(y, dot(zf, y))); }
  const z = norm(zp);
  return { a, b, L, x: cross(y, z), y, z };
}

// n points round centre c on a superellipse (power 2 = ellipse) of half-widths rx (along frame x) and rz (along z);
// phase in turns, measured from +x toward +z
function ringAt(F, c, rx, rz, n, power = 2, phase = 0) {
  const out = [], e = 2 / power;
  for (let k = 0; k < n; k++) {
    const th = 2 * Math.PI * (k / n + phase), cs = Math.cos(th), sn = Math.sin(th);
    const u = Math.sign(cs) * Math.abs(cs) ** e, v = Math.sign(sn) * Math.abs(sn) ** e;
    out.push(add(c, add(scale(F.x, rx * u), scale(F.z, rz * v))));
  }
  return out;
}

// ---- ring hulls (add_solid) ----------------------------------------------------------------------------------------
export const RING_FIELDS = ['along', 'sections', 'sides', 'front', 'phase'];

export function checkRingHull(p) {
  if (p.sections == null) {
    for (const k of ['along', 'sides', 'phase']) if (p[k] != null) throw new Error(`hull.${k} goes with sections (rings across an axis); this hull has none`);
    return;
  }
  if (p.kind !== 'hull') throw new Error(`sections on a ${p.kind} solid: rings of points are for kind 'hull' (a loft-like flesh shape is add_shape kind 'loft')`);
  if (p.along == null && (p.from == null || p.to == null)) throw new Error("hull.sections: give the axis: along: '<bone>' (its head to its tail) or from + to");
  if (p.along != null && (p.from != null || p.to != null)) throw new Error('hull: along (a bone) or from + to, not both');
  if (!Array.isArray(p.sections) || !p.sections.length) throw new Error('hull.sections: a list of [t, rx, rz?, power?, ox?, oz?]');
  let pts = (p.points || []).length;
  p.sections.forEach((q, i) => {
    if (!Array.isArray(q) || q.length < 2 || q.length > 6 || q.some((v) => typeof v !== 'number' || !Number.isFinite(v))) throw new Error(`hull.sections[${i}]: [t, rx, rz?, power?, ox?, oz?] numbers (got ${JSON.stringify(q)})`);
    if (q[1] < 0 || (q[2] ?? q[1]) < 0) throw new Error(`hull.sections[${i}]: radii must be >= 0 (0 and 0 = one point on the axis: a crown, a muzzle tip)`);
    if (q[3] != null && q[3] < 1) throw new Error(`hull.sections[${i}]: power must be >= 1 (2 = ellipse, 4+ = boxy)`);
    const n = Array.isArray(p.sides) ? p.sides[i] : p.sides ?? 6;
    pts += q[1] > 0 || (q[2] ?? q[1]) > 0 ? n : 1;
  });
  const sidesOk = (n) => Number.isInteger(n) && n >= 3 && n <= 64;
  const point = (q) => !(q[1] > 0 || (q[2] ?? q[1]) > 0);
  if (p.sides != null && !(Array.isArray(p.sides) ? p.sides.length === p.sections.length && p.sides.every((n, i) => point(p.sections[i]) || sidesOk(n)) : sidesOk(p.sides)))
    throw new Error(`hull.sides: an integer 3..64, or one per section (${p.sections.length})`);
  if (p.phase != null && !(Array.isArray(p.phase) ? p.phase.length === p.sections.length && p.phase.every(Number.isFinite) : Number.isFinite(p.phase)))
    throw new Error(`hull.phase: turns (0.5 = half a turn), or one per section (${p.sections.length})`);
  if (pts < 4) throw new Error(`hull: ${pts} points; a hull needs at least 4 (two rings, or a ring and a point)`);
}

// R resolves a point or joint ref (pose-aware in the build). A mirrored copy (mirror:true) keeps the .L side's
// sections and front and reflects the finished points, so an odd-sided ring is an exact mirror image.
export function ringHullPoints(p, R) {
  let a = p.along != null ? R(`${p.along}.head`) : R(p.from), b = p.along != null ? R(`${p.along}.tail`) : R(p.to);
  if (p._mirror) { a = M(a); b = M(b); }
  const F = ringFrame(a, b, p.front);
  const pts = [];
  p.sections.forEach((q, i) => {
    const [t, rx, rz = rx, power = 2, ox = 0, oz = 0] = q;
    // default phase: an odd ring puts a vertex at the front (z), an even one at the side (x): both are symmetric about
    // the centre plane, so a ring on the centre line (a neck, a head) comes out left-right symmetric
    const n = Array.isArray(p.sides) ? p.sides[i] : p.sides ?? 6, ph = (Array.isArray(p.phase) ? p.phase[i] : p.phase) ?? (n % 2 ? 0.25 : 0);
    const c = add(add(lerp(a, b, t), scale(F.x, ox)), scale(F.z, oz));
    if (rx <= 0 && rz <= 0) pts.push(c);
    else pts.push(...ringAt(F, c, rx, rz, n, power, ph));
  });
  return p._mirror ? pts.map(M) : pts;
}
// the number of points a ring hull asks for (its triangles are 2V - 4 when every point is on the hull)
export function ringHullCount(p) {
  return (p.points || []).length + p.sections.reduce((a, q, i) => a + ((q[1] > 0 || (q[2] ?? q[1]) > 0) ? (Array.isArray(p.sides) ? p.sides[i] : p.sides ?? 6) : 1), 0);
}

// ---- faceted flesh (settings.style 'faceted') -----------------------------------------------------------------------
const ROUNDISH = /(^|[^a-z])(head|skull|face|cranium)/i, EYE = /(^|[^a-z])(eye|pupil|iris)/i;
const areaFit = (n) => 1 / Math.sqrt((n / (2 * Math.PI)) * Math.sin((2 * Math.PI) / n)); // an n-gon of the circle's area

// a shape's axis and how it is faceted: 'axial' (capsule, cone, cylinder, loft: rings along from -> to, ends pushed past
// the joints like the flow agents' limb()), 'round' (sphere, ellipsoid, torus: latitude rings + two poles), 'box'
function describe(s) {
  if (s.kind === 'box') {
    const q = quatFromEuler(s.rotation || [0, 0, 0]), h = s.size.map((v) => v / 2);
    const corners = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corners.push(add(s.center, quatRotate(q, [sx * h[0], sy * h[1], sz * h[2]])));
    return { type: 'box', corners, c: s.center };
  }
  if (s.kind === 'sphere') return { type: 'round', c: s.center, axis: [0, 1, 0], R: s.radius, wide: [s.radius, s.radius] };
  if (s.kind === 'ellipsoid' || s.kind === 'torus') {
    const q = quatFromEuler(s.rotation || [0, 0, 0]);
    if (s.kind === 'torus') return { type: 'round', c: s.center, axis: quatRotate(q, [0, 1, 0]), R: s.thickness, wide: [s.radius + s.thickness, s.radius + s.thickness], torus: true };
    const r = s.radii, axes = [0, 1, 2].map((k) => quatRotate(q, AXV['xyz'[k]]));
    // the longest radius is the axis; a near-round one (within 15%) prefers the one nearest vertical, so heads get
    // flat-topped latitude rings
    let k = [0, 1, 2].reduce((m, i) => (r[i] > r[m] ? i : m), 0);
    const up = [0, 1, 2].reduce((m, i) => (Math.abs(axes[i][1]) > Math.abs(axes[m][1]) ? i : m), 0);
    if (r[up] >= 0.85 * r[k]) k = up;
    const others = [0, 1, 2].filter((i) => i !== k);
    let ax = axes[k];
    if (ax[1] < -1e-9 || (Math.abs(ax[1]) < 1e-9 && ax[2] + ax[0] < 0)) ax = scale(ax, -1);
    return { type: 'round', c: s.center, axis: ax, R: r[k], wide: others.map((i) => r[i]) };
  }
  const L = dist(s.from, s.to);
  if (L < 1e-6) { const r = Array.isArray(s.radius) ? Math.max(...s.radius) : s.radius; return { type: 'round', c: s.from, axis: [0, 1, 0], R: r, wide: [r, r] }; } // a capsule with no length is a ball
  if (s.kind === 'loft') {
    const st = s.sections.map((q) => (Array.isArray(q) ? { t: q[0], rx: q[1], rz: q[2] ?? q[1], ox: q[4] ?? 0, oz: q[5] ?? 0 } : { t: q.t, rx: q.rx ?? q.r, rz: q.rz ?? q.r, ox: q.x ?? 0, oz: q.z ?? 0 })).sort((x, y) => x.t - y.t);
    const wide = Math.max(...st.map((x) => Math.sqrt((x.rx * x.rx + x.rz * x.rz) / 2)));
    return { type: 'axial', a: s.from, b: s.to, L, wide, ext: [0, 0], loft: st, front: s.front, inset: 0.012 };
  }
  const [r1, r2] = s.kind === 'capsule' ? (Array.isArray(s.radius) ? s.radius : [s.radius, s.radius]) : s.kind === 'cone' ? [s.radius, s.tipRadius ?? s.radius * 0.15] : [s.radius, s.radius];
  // capsule / cone ends are round: push the end rings past the joint (half a radius, as the flow agents' limbs) so a
  // bend never opens a gap; a cylinder's ends are flat and stay where they are
  return { type: 'axial', a: s.from, b: s.to, L, wide: Math.max(r1, r2), r: [r1, r2], ext: s.kind === 'cylinder' ? [0, 0] : [r1, r2], inset: s.kind === 'cylinder' ? 0.012 : 0 };
}

// how many sides and rings at facet length h (metres); the shape's own facet {sides, rings} wins
function sizing(s, D, h) {
  const o = s.facet && typeof s.facet === 'object' ? s.facet : {};
  if (D.type === 'box') return { n: 0, m: 0, V: 8 };
  const name = s.id || '';
  const eye = EYE.test(name), headish = ROUNDISH.test(name);
  // a head reads at a glance, a trunk is a silhouette: heads get facets 0.75x as long (at most 9 sides x 4 rings), and big round parts stop at
  // 10 sides x 5 rings so the budget goes to the parts that carry the likeness (the flow agents' split)
  if (headish) h *= 0.75;
  if (D.type === 'round') {
    const eq = 2 * Math.PI * Math.sqrt((D.wide[0] ** 2 + D.wide[1] ** 2) / 2), mer = Math.PI * Math.sqrt((D.R ** 2 + Math.max(...D.wide) ** 2) / 2);
    let n = Math.round(eq / h), m = Math.round(mer / h) - 1;
    if (eq / h < 2.5 || eye) { n = Math.max(4, Math.min(n, eye ? 6 : 4)); m = 1; } // a speck: an octahedron
    n = Math.max(headish ? 6 : 4, Math.min(headish ? 9 : 10, n)); m = Math.max(headish ? 3 : 1, Math.min(headish ? 4 : 5, m));
    if (o.sides) n = o.sides; if (o.rings) m = o.rings;
    return { n, m, V: n * m + (D.torus ? 0 : 2) };
  }
  const over = o.over ?? 0.5, Lx = D.L + over * (D.ext[0] + D.ext[1]);
  let n = Math.round((2 * Math.PI * D.wide) / h), m = 1 + Math.round(Lx / (2 * h));
  n = Math.max((2 * Math.PI * D.wide) / h < 2 ? 3 : 4, Math.min(headish ? 12 : 8, n)); m = Math.max(2, Math.min(headish ? 6 : 5, m));
  if (o.sides) n = o.sides; if (o.rings) m = Math.max(2, o.rings);
  return { n, m, V: n * m, over };
}

// station centres (before any end push) and their t along the axis, for bone assignment
function stations(D, z) {
  if (D.type === 'box') return [{ t: 0.5, c: D.c }];
  if (D.type === 'round') {
    const out = [];
    for (let i = 1; i <= z.m; i++) { const ph = (Math.PI * i) / (z.m + 1), u = -Math.cos(ph); out.push({ t: (u + 1) / 2, u, c: add(D.c, scale(D.axis, u * D.R)) }); }
    return out;
  }
  const out = [], e = D.inset || 0;
  for (let i = 0; i < z.m; i++) { const t = e + ((1 - 2 * e) * i) / (z.m - 1); out.push({ t, c: lerp(D.a, D.b, t) }); }
  return out;
}

// the surface along a ray from c (inside) in direction d: bisection on the shape's own field
function rayHit(f, c, d, guess) {
  if (!(f(c) < 0)) return 0;
  let lo = 0, hi = Math.max(guess, 1e-4) * 1.5, k = 0;
  while (f(add(c, scale(d, hi))) < 0 && k++ < 12) { lo = hi; hi *= 2; }
  for (let i = 0; i < 32; i++) { const mid = (lo + hi) / 2; if (f(add(c, scale(d, mid))) < 0) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// loft centre offsets between its sections (linear; the field itself is smoother, but the centre only has to be inside)
function loftOffset(st, t) {
  if (t <= st[0].t) return [st[0].ox, st[0].oz];
  for (let i = 1; i < st.length; i++) if (t <= st[i].t) { const k = (t - st[i - 1].t) / (st[i].t - st[i - 1].t || 1); return [st[i - 1].ox + (st[i].ox - st[i - 1].ox) * k, st[i - 1].oz + (st[i].oz - st[i - 1].oz) * k]; }
  return [st.at(-1).ox, st.at(-1).oz];
}

// ring points of one station: the shape's surface along n directions in the axis frame, widened to the circle's area
function stationRing(s, D, F, st, n, phase, grow) {
  let c = st.c;
  if (D.loft) { const [ox, oz] = loftOffset(D.loft, st.t); c = add(add(c, scale(F.x, ox)), scale(F.z, oz)); }
  const k = areaFit(n), pts = [], radii = [], guess = D.type === 'round' ? Math.max(...D.wide) : D.wide;
  // a torus's centre is in its hole: its rings are its outer edge at that height
  const torusR = D.torus ? s.radius + Math.sqrt(Math.max(0, s.thickness ** 2 - (st.u * s.thickness) ** 2)) : 0;
  for (let j = 0; j < n; j++) {
    const th = 2 * Math.PI * (j / n + phase), d = add(scale(F.x, Math.cos(th)), scale(F.z, Math.sin(th)));
    const r = D.torus ? torusR : rayHit(s.f, c, d, guess || 0.05);
    radii.push(r);
    pts.push(add(add(c, scale(d, r * k)), grow || [0, 0, 0]));
    low = Math.min(low, c[1] + d[1] * r + (grow ? grow[1] : 0));
  }
  return { pts, low, mean: radii.reduce((a, r) => a + r, 0) / n };
}
let low = Infinity; // (stationRing's lowest unwidened point, read by facetShape)

// the lowest point of the shape itself: widening a ring to the circle's area must not push a foot through the floor
// (the flow agents' LOD lesson: wheels grown back to volume sank 14 cm into the road)
function lowestY(s, D) {
  if (D.type === 'box') return Math.min(...D.corners.map((p) => p[1]));
  if (s.kind === 'sphere') return s.center[1] - s.radius;
  if (s.kind === 'ellipsoid') { const q = quatFromEuler(s.rotation || [0, 0, 0]); return s.center[1] - Math.hypot(...[0, 1, 2].map((k) => s.radii[k] * quatRotate(q, AXV['xyz'[k]])[1])); }
  if (D.type === 'axial' && D.r) {
    if (s.kind !== 'cylinder') return Math.min(D.a[1] - D.r[0], D.b[1] - D.r[1]);
    const dy = (D.b[1] - D.a[1]) / (D.L || 1), rim = Math.sqrt(Math.max(0, 1 - dy * dy));
    return Math.min(D.a[1] - D.r[0] * rim, D.b[1] - D.r[1] * rim);
  }
  return null; // a loft, a torus: the lowest sampled point
}

// one shape -> pieces [{bone, points, n, m}] (several when it spans several bones)
function facetShape(s, D, z, boneOf, bones) {
  if (D.type === 'box') return { profile: null, pieces: [{ bone: boneOf(D.c), points: D.corners, n: 0, m: 0 }] };
  const sts = stations(D, z);
  // which bone each station rides (a shape with one bone: all of them)
  const own = sts.map((st) => boneOf(st.c));
  const runs = [];
  own.forEach((j, i) => { if (!runs.length || runs.at(-1).j !== j) runs.push({ j, i0: i, i1: i }); else runs.at(-1).i1 = i; });
  // a run of one station alone can't make a hull with the rest: fold it into its neighbour
  for (let r = 0; r < runs.length && runs.length > 1; r++) if (runs[r].i1 === runs[r].i0) { const nb = runs[r - 1] || runs[r + 1]; nb.i0 = Math.min(nb.i0, runs[r].i0); nb.i1 = Math.max(nb.i1, runs[r].i1); runs.splice(r, 1); r--; }
  const centred = D.type === 'round' ? Math.abs(D.c[0]) < 1e-6 && Math.abs(D.axis[0]) < 1e-6 : Math.abs(D.a[0]) < 1e-6 && Math.abs(D.b[0]) < 1e-6;
  const phase = centred && z.n % 2 ? 0.25 : 0; // an odd ring on the centre line: a vertex at the front keeps it symmetric
  const F = D.type === 'round' ? ringFrame(sub(D.c, scale(D.axis, D.R)), add(D.c, scale(D.axis, D.R)), null) : ringFrame(D.a, D.b, D.front);
  low = Infinity;
  const rings = sts.map((st, i) => {
    let grow = null;
    // axial ends: the end ring moves out past the joint along the axis, keeping the joint's cross-section
    if (D.type === 'axial' && (i === 0 || i === sts.length - 1)) grow = scale(F.y, (i === 0 ? -1 : 1) * z.over * D.ext[i === 0 ? 0 : 1]);
    return stationRing(s, D, F, st, z.n, phase, grow);
  });
  const poles = D.type === 'round' && !D.torus ? [sub(D.c, scale(D.axis, D.R)), add(D.c, scale(D.axis, D.R))] : null;
  // nothing below the shape's own lowest point (the widened rings are clamped up to it)
  const floorY = lowestY(s, D) ?? Math.min(low, ...(poles || []).map((p) => p[1]));
  for (const r of rings) for (const p of r.pts) if (p[1] < floorY) p[1] = floorY;
  const profile = rings.map((r) => r.mean);
  return { profile, pieces: runs.map((r, k) => {
    // neighbouring pieces share a ring each way, so the joint between them overlaps instead of meeting edge to edge
    const i0 = Math.max(0, r.i0 - (k > 0 ? 1 : 0)), i1 = Math.min(rings.length - 1, r.i1 + (k < runs.length - 1 ? 1 : 0));
    const points = rings.slice(i0, i1 + 1).flatMap((x) => x.pts);
    if (poles && i0 === 0) points.push(poles[0]);
    if (poles && i1 === rings.length - 1) points.push(poles[1]);
    return { bone: r.j, points, n: z.n, m: i1 - i0 + 1 };
  }) };
}

// a profile with a waist (a ring well inside the rings on both sides): the hull fills it in
function waist(profile) {
  for (let i = 1; i < profile.length - 1; i++) {
    const before = Math.max(...profile.slice(0, i)), after = Math.max(...profile.slice(i + 1));
    if (profile[i] < 0.85 * Math.min(before, after)) return true;
  }
  return false;
}

// shapes: resolved flesh shapes (build's resolveShape: refs resolved, f = the shape's own field); bones sorted;
// budget: triangles for the faceted flesh (settings.budget minus the authored solids); facet: a fixed facet length.
// -> {solids (hull solids ready for the build's solid loop), pieces, h, tris, notes, problems}
export function facetPlan({ shapes, bones, index, budget, facet = null, taken = new Set(), size = 1 }) {
  const notes = [], problems = [];
  const skipped = shapes.filter((s) => s.mode !== 'add' && s.mode !== 'paint').map((s) => `${s.id} (${s.mode})`);
  const drop = shapes.filter((s) => s.mode === 'add' && s.facet === false).map((s) => s.id);
  const body = shapes.filter((s) => s.mode === 'add' && s.facet !== false);
  const live = bones.some((b) => !b.fx) ? bones.filter((b) => !b.fx) : bones;
  const near = (p, cand) => {
    let best = -1, bd = Infinity;
    for (const j of cand) { const b = bones[j], d = dist(p, segClosest(p, b.head, b.tail)[1]); if (d < bd) { bd = d; best = j; } }
    return best;
  };
  const allIdx = live.map((b) => index.get(b.name));
  const items = body.map((s) => {
    const D = describe(s);
    // the bone(s) it rides: its own, else split among its `bones`, else (a loft with neither) the nearest of all
    let boneOf;
    if (s.bone && index.has(s.bone)) { const j = index.get(s.bone); boneOf = () => j; }
    else if (s.boneList?.length || s.bones?.length) { const cand = s.boneList?.length ? s.boneList : s.bones.map((n) => index.get(n)).filter((j) => j != null); boneOf = (p) => near(p, cand); }
    else if (s.kind === 'loft') boneOf = (p) => near(p, allIdx);
    else { const j = bones.length ? near(D.c || lerp(D.a, D.b, 0.5), allIdx) : -1; boneOf = () => j; }
    return { s, D, boneOf };
  });
  // triangles at facet length h, counting the pieces a split makes (neighbours share a ring)
  const count = (h) => {
    let tris = 0;
    for (const it of items) {
      const z = sizing(it.s, it.D, h);
      if (it.D.type === 'box') { tris += 12; continue; }
      const sts = stations(it.D, z), own = sts.map((st) => it.boneOf(st.c));
      let runs = 1; for (let i = 1; i < own.length; i++) if (own[i] !== own[i - 1]) runs++;
      // each inner boundary hands one shared ring to the piece on either side; every piece is its own hull
      tris += 2 * (z.V + 2 * (runs - 1) * z.n) - 4 * runs;
    }
    return tris;
  };
  let h = facet;
  const target = Math.max(0, budget);
  if (!(h > 0)) {
    let lo = size / 400, hi = size * 2;
    if (count(hi) > target) h = hi;
    else {
      for (let i = 0; i < 48; i++) { const mid = Math.sqrt(lo * hi); if (count(mid) > target) lo = mid; else hi = mid; }
      h = hi;
    }
  }
  // build the pieces at h; a mirrored twin (eye.R of eye.L) reuses its twin's points, reflected, so the pair is exact
  const made = new Map(), solids = [], pieces = [], concave = [];
  const sig = (D) => (D.type === 'box' ? D.corners : D.type === 'round' ? [D.c, D.axis, [D.R, ...D.wide]] : [D.a, D.b, [D.L, D.wide]]);
  const mirrors = (A, B) => { const a = sig(A), b = sig(B); if (A.type !== B.type || a.length !== b.length) return false; return a.every((p, i) => (A.type === 'round' && i === 1 ? dist(M(p), b[i]) < 1e-6 || dist(scale(M(p), -1), b[i]) < 1e-6 : i === a.length - 1 && A.type !== 'box' ? p.every((v, k) => Math.abs(v - b[i][k]) < 1e-6) : dist(M(p), b[i]) < 1e-6)); };
  const nameFor = (base) => { let n = taken.has(base) ? `${base}_hull` : base, k = 2; while (taken.has(n)) n = `${base}_hull${k++}`; taken.add(n); return n; };
  for (const it of items) {
    const { s, D } = it, z = sizing(s, D, h);
    const twin = mirrorName(s.id) !== s.id ? made.get(mirrorName(s.id)) : null;
    let res;
    if (twin && mirrors(twin.D, D) && twin.res.pieces.every((pc) => index.has(mirrorName(bones[pc.bone].name)))) {
      res = { profile: twin.res.profile, pieces: twin.res.pieces.map((pc) => ({ ...pc, bone: index.get(mirrorName(bones[pc.bone].name)), points: pc.points.map(M) })) };
    } else res = facetShape(s, D, z, it.boneOf, bones);
    made.set(s.id, { D, res });
    if (D.type !== 'box' && (s.kind === 'torus' || (res.profile && waist(res.profile)))) concave.push(s.id);
    const split = res.pieces.length > 1;
    for (const pc of res.pieces) {
      const boneName = pc.bone >= 0 ? bones[pc.bone].name : null;
      const name = nameFor(split ? `${s.id}/${boneName}` : s.id);
      const mat = {};
      for (const k of ['material', 'metal', 'rough', 'emissive', 'glow', 'opacity']) if (s[k] != null) mat[k] = s[k];
      solids.push({ name, csg: { prim: { kind: 'hull', points: pc.points } }, color: s.rgb || s.color, bone: boneName, ...mat, _facet: { from: s.id, group: s.group || 'body', sides: pc.n, rings: pc.m } });
      pieces.push({ name, from: s.id, bone: boneName, sides: pc.n, rings: pc.m, points: pc.points.length });
    }
  }
  if (skipped.length) problems.push({ severity: 'info', code: 'facet-skipped', cost: 0, msg: `faceted: ${skipped.length} shape${skipped.length > 1 ? 's' : ''} carve${skipped.length > 1 ? '' : 's'} or hollow${skipped.length > 1 ? '' : 's'} the smooth body and ${skipped.length > 1 ? 'have' : 'has'} no faceted form, so ${skipped.length > 1 ? 'they are' : 'it is'} left out: ${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? '...' : ''}. Model a socket or mouth as a dark part of its own (an add_solid box or hull, or a paint shape).` });
  if (concave.length) problems.push({ severity: 'info', code: 'facet-concave', cost: 0, msg: `faceted: ${concave.length} shape${concave.length > 1 ? 's are' : ' is'} concave (a waist or a hole) and ${concave.length > 1 ? 'their hulls fill' : 'its hull fills'} it in: ${concave.slice(0, 10).join(', ')}. Split ${concave.length > 1 ? 'each' : 'it'} into two shapes where it narrows, or give it bones: [...] so it is cut per bone.` });
  if (drop.length) notes.push(`faceted: ${drop.length} shape${drop.length > 1 ? 's' : ''} left out with facet:false: ${drop.slice(0, 10).join(', ')}`);
  return { solids, pieces, h, notes, problems, skipped, dropped: drop };
}

// paint shapes colour whole faces of a faceted part: for each triangle (unwelded, 3 vertices each), the last paint shape
// (in op order) whose region holds the face's centre, else -1
export function facePaint(positions, paints) {
  const nt = positions.length / 9, out = new Int32Array(nt).fill(-1);
  if (!paints.length) return out;
  for (let t = 0; t < nt; t++) {
    const o = t * 9, c = [(positions[o] + positions[o + 3] + positions[o + 6]) / 3, (positions[o + 1] + positions[o + 4] + positions[o + 7]) / 3, (positions[o + 2] + positions[o + 5] + positions[o + 8]) / 3];
    for (let k = paints.length - 1; k >= 0; k--) if (paints[k].f(c) < 0) { out[t] = k; break; }
  }
  return out;
}

// ---- joint overlaps, allowed automatically ----------------------------------------------------------------------
// Rigid low-poly parts overlap at every joint on purpose (a bend must not open a gap), and declaring each pair with
// allow_overlap was most of the flow agents' boilerplate. Allowed: a part's bone with its nearest ancestor that carries
// geometry, and with the next one up when their parts already overlap in the bind pose (an upper arm through a small
// shoulder part into the chest). Everything else stays under test (left vs right thighs, a hand against the head).
// parts: built parts ({rigid: bone, positions}); -> allow_overlap entries {a, b, aBone, bBone, why, auto}
export function neighbourOverlaps(bones, parts) {
  const byName = new Map(bones.map((b) => [b.name, b]));
  const box = new Map();
  for (const p of parts) {
    const b = p.rigid && p.rigid !== 'segmented' ? p.rigid : p.bone;
    if (!b || !byName.has(b)) continue;
    let e = box.get(b);
    if (!e) box.set(b, e = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]);
    for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { const v = p.positions[i + k]; if (v < e[0][k]) e[0][k] = v; if (v > e[1][k]) e[1][k] = v; }
  }
  const hits = (a, b) => { const A = box.get(a), B = box.get(b); return [0, 1, 2].every((k) => A[0][k] <= B[1][k] && B[0][k] <= A[1][k]); };
  const geoUp = (name) => { let b = byName.get(name)?.parent; while (b && !box.has(b)) b = byName.get(b)?.parent; return b || null; };
  const out = [], seen = new Set();
  const push = (a, b, why) => { const k = [a, b].sort().join('|'); if (seen.has(k)) return; seen.add(k); out.push({ a, b, aBone: true, bBone: true, why, auto: true }); };
  for (const name of box.keys()) {
    const p1 = geoUp(name);
    if (!p1) continue;
    push(name, p1, 'auto: joint overlap (neighbouring bones)');
    const p2 = geoUp(p1);
    if (p2 && hits(name, p2)) push(name, p2, 'auto: joint overlap (through a small part between them)');
  }
  return out;
}

// guide {topic:'lowpoly'} (mcp/host.js)
export const LOWPOLY_GUIDE = `ULTRA LOW POLY: ~300-800 triangles, animated, crowd-ready (thousands on screen).
READY-MADE, look here before building one: new_model {doc, type:'lowpoly_<word>'} starts from a finished crowd model:
person, cyclist, motorbike, car, van, bus, horse, bison, wildebeest, cow, deer, sheep, dog, elephant, pigeon.
Each has its clips and turn poses; recolour with edit_solid {name, set:{color}}.
Voxel flesh can't get there (it tears below ~4k tris), so a low-poly model is built from exact convex hulls, each
riding ONE bone rigidly (every vertex weight 1 on one bone; a crowd shader skins it as p' = rotate(q, p) + t). A hull
of V points is exactly 2V - 4 triangles, so every count is known before the build.

TWO WAYS (mix them freely):
1. Faceted flesh, automatic: settings {style:'faceted', budget:600}. Every flesh add-shape (capsule, cone, cylinder,
   sphere, ellipsoid, box, loft; the starter body of new_skeleton {flesh:true}) becomes a hull of rings sampled from
   its own surface, rigid on its bone. One facet length is solved so the whole model fits the budget (settings.facet
   fixes it instead: the same look across a set); heads get finer facets, specks become octahedra (8 tris).
   Limb ends are pushed half a radius past their joints, rings are widened to the circle's area but never below the
   shape's own lowest point. A shape with bones:[...] (or a loft with no bone) is cut per bone, neighbours sharing a ring.
   Per shape: facet {sides, rings, over} sets its own detail, facet:false leaves it out. Subtract/shell shapes and
   blend shapes have no faceted form (check: facet-skipped, facet-morphs); paint colours whole faces (each face's
   centre decides); a waist fills in (facet-concave: split the shape). Part names = shape ids ('<id>_hull' if the id is
   a bone's name, '<id>/<bone>' per piece of a cut shape); allow_overlap takes them.
2. Ring hulls, by hand: add_solid {name:'thigh.L', kind:'hull', along:'upperLeg.L', sections:[[-0.1, 0.09], [1.1, 0.066]],
   sides:6, mirror:true} = a limb of 20 tris riding upperLeg.L. sections are a loft's [t, rx, rz?, power?, ox?, oz?]:
   t along the axis (past 0..1 to overlap the joint), rx side / rz front half-widths, ox/oz shift the centre, power 2
   ellipse (4 sides, phase 0.125, power 100 = a rectangle rx x rz). Radius 0 = one point (a crown, a muzzle tip).
   Axis: along (a bone) or from + to (joint refs with offsets: torsos as horizontal rings up a vertical axis). sides
   per ring (a head: [6, 8, 8, 8, 1]); phase turns a ring (default: a vertex at the front for odd sides, at the side
   for even: symmetric on the centre line). Mix in points for anything else. Rings follow move_joint; a mirrored ring
   hull is the exact mirror image; edit_solid sets sections/sides/along, translate keeps it on its bone.

TYPICAL BUDGETS (the 16 flow agents): head 50-70, trunk sections 28-56 each, limb segment 16-20 (5-6 sides), hand or
foot 12-20, eye 4-12. A biped or quadruped lands at 500-740, a pigeon at 258.

CHECK: settings.budget (any style) -> check.lowpoly {budget, tris, left, parts: [{name, tris, bone, from, sides,
rings}]} biggest first; over budget = lowpoly-budget (warn). contract {budget:{tris}} makes it a pass/fail line.
JOINT OVERLAPS: rigid parts overlap at every joint so bends never open a gap. settings.overlapNeighbours (default on
with style faceted) allows a part's bone with its nearest ancestor that has geometry, and with the next one up when
they already overlap at rest; check.mech.autoOverlaps lists the pairs. Anything further apart (limb roots tucked under
a belly, a trot's overreaching paws) still needs allow_overlap.

CROWD EXPORT: settings {single:true, tint:{coat:1, ears:2}, vertices:'flat'} (or export_glb {single, tint}): ONE
skinned mesh per agent (a 'base' primitive lit by vertex colour + a 'glow' one for emissive parts) with a _TINT vertex
attribute (0 = keep, 1-4 = a channel a shader recolours per instance, mapped from material names); flat drops normals
so the file is ~4x smaller. Blend-shape parts stay separate.

DETAIL LEVELS: add_lods {levels: ['hull_mid', 'hull_far']} (ratio levels barely touch 12-60-tri hulls). Each rigid
part, cut into its pieces, is dropped if tiny (mid 3%, far 9% of the model), merged with alike parts on its bone (mid:
same colour; far: same tint channel; glass only with glass), and swapped for the hull of a few of its own corners
(mid 10/7/5, far 6/5/4 by size; a box keeps 8), grown back to volume inside its own box, smooth-shaded. Flow agents:
mid keeps 10-18% of the vertices, far 6-14%. Takes over at 80 px / 24 px of a 1080 px screen (coverage 0.075 / 0.022,
culled below 0.003). The _LOD<n>.glb files follow single / tint. Tune one: {kind:'hull', like:'far', drop, merge,
match, points:[big, mid, small], grow, shade, at}. check lists what each level drops (lod-dropped) and merges.

ANIMATION: built-in gait_clip / procedural walks work, but the walk crouches when the stride grows and quadruped gaits
bend two joints per leg (toes dip ~3 cm). examples/lowpoly_person (ring hulls) and examples/lowpoly_dog (faceted
flesh, single + tint) carry baked planted-feet gaits from the crowd agents' own generators as add_clip keys.
LESSONS: a paw or hoof must not reach past its bone's tail (it dips under the ground at breakover); raise a gait's toe
lift if planted feet skate; toe curl in swing tips UP; eyes as a box (12) or octahedron (8).
Not yet: bone-texture (VAT) export, a planted-feet gait op, turn-lean poses.`;
