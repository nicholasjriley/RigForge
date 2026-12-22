// inspect: measure the built model so an AI (or a script) doesn't have to judge sizes and gaps from pictures.
//   parts          -> each mesh part + each bone's skin: bbox centre/size, verts/tris (where is everything?)
//   probe {at}     -> nearest surface point, local thickness (vs the voxel size), owning shapes, bone weights
//   gap {a, b}     -> surface-to-surface distance between two shapes / bones / parts, and whether blend webs them
//   focus {focus}  -> (used by render) the bind-pose box + bones of a region to frame
//   neck           -> a bird (bones neck_1..N, head, parts bill*/jaw*): neck lumps / kinks and beak alignment / gaps,
//                     bind pose and every clip (core/neckbeak.js)
//   pose {clip, t} -> each moved bone's keyed value and solved local rotation (euler deg; hinge angle), head, IK misses
import { resolvePoint, parseRef, parseColor } from './ops.js';
import { prepShape } from './sdf.js';
import { r4, rv, closestName, quatRotate } from './math.js';
import { partManifold } from './mech-check.js';
import { worldPose, clipSampler } from './anim.js';

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vtx = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];

function boxOf(P, pick) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let n = 0;
  for (let i = 0; i < P.length / 3; i++) {
    if (pick && !pick(i)) continue;
    n++;
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
  }
  return n ? { lo, hi, n } : null;
}
const boxOut = (b) => ({ center: rv(b.lo.map((x, k) => (x + b.hi[k]) / 2)), size: rv(b.hi.map((x, k) => x - b.lo[k])) });
const dominant = (p, i) => { let j = -1, w = 0; for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q] > w) { w = p.weights[i * 4 + q]; j = p.joints[i * 4 + q]; } return j; };

function resolvedShapes(state, byName) {
  return state.shapes.map((s) => {
    const r = { ...s, mode: s.mode || 'add', rgb: parseColor(s.color, '#ccc') };
    for (const k of ['center', 'from', 'to']) if (s[k] != null) r[k] = resolvePoint(byName, s[k]);
    if (Array.isArray(s.via)) r.via = s.via.map((q) => resolvePoint(byName, q));
    return prepShape(r);
  });
}

function ctx(fg, built) {
  const byName = new Map(built.bones.map((b) => [b.name, b]));
  const shapes = resolvedShapes(fg.state, byName);
  return { built, byName, shapes, idx: new Map(built.bones.map((b, i) => [b.name, i])) };
}

const unquote = (s) => { const t = s.trim(); return t.length >= 2 && /^(["'`]).*\1$/s.test(t) ? t.slice(1, -1).trim() : s; };
// a focus given as a JSON string ('["a","b"]', '{"at":"head","radius":0.2}', '"chest"') is the value it spells
const unJSON = (f) => { if (typeof f !== 'string' || !/^\s*[[{"]/.test(f)) return f; try { return JSON.parse(f); } catch { return f; } };

// A name -> what it means: shape(s), bone, or part. Unknown names get a "did you mean".
function resolveRef(c, ref) {
  if (ref && typeof ref === 'object' && !Array.isArray(ref)) {
    // {at: 'jaw', radius}: a bare bone, shape or part name is its centre (a bone's mid); joint refs and points as usual
    if (typeof ref.at === 'string' && !parseRef(ref.at)) {
      const R = resolveRef(c, ref.at), mid = (lo, hi) => lo.map((v, k) => (v + hi[k]) / 2);
      const p = R.kind === 'bone' ? mid(R.bone.head, R.bone.tail) : R.kind === 'point' ? R.p : R.kind === 'part' ? (({ lo, hi }) => mid(lo, hi))(boxOf(R.part.positions))
        : mid([0, 1, 2].map((k) => Math.min(...R.shapes.map((s) => s.aabb[0][k]))), [0, 1, 2].map((k) => Math.max(...R.shapes.map((s) => s.aabb[1][k]))));
      const o = ref.offset || [0, 0, 0];
      return { kind: 'point', p: p.map((v, k) => v + o[k]), radius: ref.radius };
    }
    if (ref.at == null) throw new Error(`a focus or point object needs 'at' (a point [x,y,z], a joint ref like 'head.mid', or a name) and may give radius; got {${Object.keys(ref).join(', ')}}. A box: {box: [[x,y,z], [x,y,z]]}`);
    return { kind: 'point', p: resolvePoint(c.byName, ref.at), radius: ref.radius };
  }
  if (Array.isArray(ref) && ref.length === 3 && ref.every((x) => typeof x === 'number')) return { kind: 'point', p: ref };
  // RF-079 a JSON-quoted name ('"chest"', from a client that stringified it twice) is the name itself
  const name = unquote(String(ref));
  const shapes = c.shapes.filter((s) => s.id === name && s.mode === 'add');
  if (shapes.length) return { kind: 'shapes', name, shapes };
  if (c.byName.has(name)) {
    const own = c.shapes.filter((s) => s.mode === 'add' && s.bone === name);
    return { kind: 'bone', name, bone: c.byName.get(name), shapes: own };
  }
  const part = c.built.parts.find((p) => p.name === name);
  if (part) return { kind: 'part', name, part };
  if (/[.@]/.test(name)) { try { return { kind: 'point', p: resolvePoint(c.byName, name) }; } catch {} }
  const all = [...c.shapes.map((s) => s.id), ...c.byName.keys(), ...c.built.parts.map((p) => p.name)].filter(Boolean);
  const hint = closestName(name, all);
  throw new Error(`'${name}' is not a shape id, bone or part${hint ? `; did you mean '${hint}'?` : ''}`);
}

// ---------- parts ----------
function parts(c) {
  const { built } = c;
  const out = { voxel: r4(built.edge), parts: [], bones: [], noSkin: [] };
  const perBone = new Map();
  for (const p of built.parts) {
    const b = boxOf(p.positions);
    if (!b) continue;
    const share = new Map();
    for (let i = 0; i < p.positions.length / 3; i++) {
      for (let q = 0; q < 4; q++) { const w = p.weights?.[i * 4 + q]; if (w) share.set(p.joints[i * 4 + q], (share.get(p.joints[i * 4 + q]) || 0) + w); }
      const j = p.weights ? dominant(p, i) : -1;
      if (j < 0) continue;
      let e = perBone.get(j);
      if (!e) perBone.set(j, e = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], n: 0 });
      e.n++;
      for (let k = 0; k < 3; k++) { e.lo[k] = Math.min(e.lo[k], p.positions[i * 3 + k]); e.hi[k] = Math.max(e.hi[k], p.positions[i * 3 + k]); }
    }
    const n = p.positions.length / 3;
    const top = [...share].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([j, w]) => `${built.bones[j].name} ${Math.round((100 * w) / n)}%`);
    const mc = new Map(); if (p.mats) for (const m of p.mats) mc.set(m, (mc.get(m) || 0) + 1);
    const materials = [...mc].sort((x, y) => y[1] - x[1]).map(([m, c]) => { const t = built.materials?.[m]; return `${t?.name ?? m}${t ? ` (metal ${t.metal}, rough ${t.rough}${t.emissive.some((x) => x) ? ', glows' : ''})` : ''} ${Math.round((100 * c) / n)}%`; });
    out.parts.push({ part: p.name, kind: p.kind, ...(p.rigid ? { rigid: p.rigid } : {}), tris: p.indices.length / 3, verts: n, ...boxOut(b), bones: top, materials });
  }
  built.bones.forEach((b, j) => {
    const e = perBone.get(j);
    if (e) out.bones.push({ bone: b.name, verts: e.n, ...boxOut(e) });
    else out.noSkin.push(b.name);
  });
  return out;
}

// ---------- probe ----------
function rayTri(o, d, a, b, c) {
  const e1 = sub3(b, a), e2 = sub3(c, a), pv = cross3(d, e2), det = dot3(e1, pv);
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, tv = sub3(o, a), u = dot3(tv, pv) * inv;
  if (u < 0 || u > 1) return -1;
  const qv = cross3(tv, e1), v = dot3(d, qv) * inv;
  if (v < 0 || u + v > 1) return -1;
  return dot3(e2, qv) * inv;
}

function probe(c, at) {
  if (at == null) throw new Error("probe needs at: a point [x,y,z] or a joint ref ('claw.L.mid')");
  const p = resolveRef(c, at);
  const P0 = p.kind === 'point' ? p.p : p.kind === 'bone' ? p.bone.head.map((x, k) => (x + p.bone.tail[k]) / 2) : null;
  if (!P0) throw new Error('probe at: give a point or a joint ref (a shape/part name is not a point)');
  let best = null;
  for (const part of c.built.parts) {
    const P = part.positions;
    for (let i = 0; i < P.length / 3; i++) {
      const d = Math.hypot(P[i * 3] - P0[0], P[i * 3 + 1] - P0[1], P[i * 3 + 2] - P0[2]);
      if (!best || d < best.d) best = { d, part, i };
    }
  }
  if (!best) throw new Error('no geometry');
  const { part, i } = best, q = vtx(part.positions, i);
  let n = part.normals ? vtx(part.normals, i) : null;
  // thickness: from the surface point straight back through the mesh (first hit on the far side)
  let thick = null;
  if (n) {
    const L = Math.hypot(...n) || 1; n = n.map((x) => x / L);
    const d = n.map((x) => -x), o = q.map((x, k) => x + d[k] * 1e-5), P = part.positions, I = part.indices;
    for (let t = 0; t < I.length; t += 3) {
      const h = rayTri(o, d, vtx(P, I[t]), vtx(P, I[t + 1]), vtx(P, I[t + 2]));
      if (h > 1e-5 && (thick == null || h < thick)) thick = h;
    }
  }
  const weights = [];
  if (part.weights) for (let k = 0; k < 4; k++) { const w = part.weights[i * 4 + k]; if (w > 0.005) weights.push(`${c.built.bones[part.joints[i * 4 + k]].name} ${r4(w)}`); }
  const group = part.kind === 'flesh' ? part.name : null;
  const owners = group ? c.shapes.filter((s) => s.mode === 'add' && (s.group || 'body') === group)
    .map((s) => ({ id: s.id, bone: s.bone || null, d: s.f(q) })).sort((x, y) => Math.abs(x.d) - Math.abs(y.d)).slice(0, 3).map((o) => ({ ...o, d: r4(o.d) })) : [];
  const inside = group ? c.shapes.some((s) => s.mode === 'add' && (s.group || 'body') === group && s.f(P0) < 0) : null;
  const e = c.built.edge;
  return {
    at: rv(P0), inside, part: part.name, surface: rv(q), distance: r4(best.d), normal: n ? rv(n) : null,
    thickness: thick == null ? null : r4(thick), voxel: r4(e),
    ...(best.d > e * 2 && c.shapes.some((s) => s.mode === 'add' && s.f(P0) < 0) ? { warning: `the nearest surface is ${r4(best.d)} m away (${r4(best.d / e)} voxels): nothing was built here. If flesh should be here it is too thin for the voxel (check: too-thin) or was dropped as debris` }
      : thick == null ? { warning: 'no far side found through the surface here (an open stub or a sliver): the flesh here is thinner than the mesh can represent' }
      : thick < e * 1.2 ? { warning: `only ${r4(thick / e)} voxels thick here: thin flesh like this breaks up or webs; thicken it or lower settings.detail` } : {}),
    weights, shapes: owners,
  };
}

// ---------- gap ----------
// Points on a shape union's own surface (not buried inside another shape of the same set): seeded random points in
// each shape's box, pulled onto its surface along the field gradient. Deterministic.
function surfaceSamples(set, n = 1500) {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const out = [];
  const per = Math.max(200, Math.ceil(n / set.length));
  for (const s of set) {
    const [lo, hi] = s.aabb, h = 1e-4;
    for (let k = 0; k < per; k++) {
      let p = lo.map((x, j) => x + (hi[j] - x) * rnd());
      for (let it = 0; it < 6; it++) {
        const f = s.f(p);
        const g = [0, 1, 2].map((j) => { const a = p.slice(), b = p.slice(); a[j] += h; b[j] -= h; return (s.f(a) - s.f(b)) / (2 * h); });
        const gl = Math.hypot(...g) || 1;
        p = p.map((x, j) => x - (g[j] / gl) * f);
      }
      if (Math.abs(s.f(p)) > 1e-4) continue;
      if (set.some((o) => o !== s && o.f(p) < -1e-4)) continue; // buried in another shape of the same set
      out.push(p);
    }
  }
  return out;
}

function pointsOf(c, R) {
  if (R.kind === 'shapes' || (R.kind === 'bone' && R.shapes.length)) return { pts: surfaceSamples(R.shapes), shapes: R.shapes };
  if (R.kind === 'part') { const P = R.part.positions; return { pts: Array.from({ length: P.length / 3 }, (_, i) => vtx(P, i)), part: R.part }; }
  if (R.kind === 'bone') { // a bone with no shapes of its own: its dominated skin
    const j = c.idx.get(R.name), pts = [];
    for (const p of c.built.parts) for (let i = 0; i < p.positions.length / 3; i++) if (p.weights && dominant(p, i) === j) pts.push(vtx(p.positions, i));
    if (!pts.length) throw new Error(`bone '${R.name}' has no shapes and drives no skin`);
    return { pts };
  }
  if (R.kind === 'point') return { pts: [R.p] };
  throw new Error('gap: a and b must be shape ids, bones, parts or points');
}

// ---------- gap between meshes ----------
// Solids have no distance field, so they are measured on their triangles: vertex to face both ways and edge to edge,
// negative when the two overlap. (Comparing vertices alone read a ball sunk 10 mm into a slab as 228 mm clear.)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function nearOnTri(p, a, b, c) {
  const ab = minus(b, a), ac = minus(c, a), ap = minus(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = minus(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3));
  const cp = minus(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, minus(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const den = 1 / (va + vb + vc);
  return along(along(a, ab, vb * den), ac, vc * den);
}
function nearSegs(p1, q1, p2, q2) {
  const d1 = minus(q1, p1), d2 = minus(q2, p2), r = minus(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const unit = (x) => Math.max(0, Math.min(1, x));
  let s = 0, t = 0;
  if (a > 1e-18 && e > 1e-18) {
    const b = dot(d1, d2), c = dot(d1, r), den = a * e - b * b;
    s = den > 1e-18 ? unit((b * f - c * e) / den) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = unit(-c / a); } else if (t > 1) { t = 1; s = unit((b - c) / a); }
  }
  return [along(p1, d1, s), along(p2, d2, t)];
}
const boxOfPts = (pts) => [[0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])))];
const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[0][k] - b[1][k], b[0][k] - a[1][k])));
// welded vertices, triangles and edges of one or more built parts
function surfaceOf(parts) {
  const V = [], T = [], E = [], seen = new Map(), edges = new Set();
  for (const part of parts) {
    const P = part.positions, at = [];
    for (let i = 0; i < P.length / 3; i++) {
      const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], k = p.join();
      if (!seen.has(k)) { seen.set(k, V.length); V.push(p); }
      at.push(seen.get(k));
    }
    for (let t = 0; t < part.indices.length; t += 3) {
      const tri = [at[part.indices[t]], at[part.indices[t + 1]], at[part.indices[t + 2]]];
      T.push({ v: tri.map((i) => V[i]), box: boxOfPts(tri.map((i) => V[i])) });
      for (const [i, j] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]]) {
        const k = i < j ? `${i} ${j}` : `${j} ${i}`;
        if (!edges.has(k)) { edges.add(k); E.push({ a: V[i], b: V[j], box: boxOfPts([V[i], V[j]]) }); }
      }
    }
  }
  return { V, T, E, box: boxOfPts(V) };
}
function toSurface(p, S, best = { d: Infinity }) {
  for (const t of S.T) {
    if (boxGap([p, p], t.box) >= best.d) continue;
    const q = nearOnTri(p, ...t.v), d = apart(p, q);
    if (d < best.d) best = { d, p, q };
  }
  return best;
}
// inside a closed mesh: a ray (skewed, so it misses edges) crosses it an odd number of times
const SKEW = [0.5377, 0.7071, 0.4597];
const insideOf = (p, S) => S.T.reduce((n, t) => n + (rayTri(p, SKEW, ...t.v) > 1e-9 ? 1 : 0), 0) % 2 === 1;
function solidOf(parts) {
  const list = parts.map(partManifold).filter(Boolean);
  if (list.length <= 1) return list[0] || null;
  let all = list[0];
  for (const m of list.slice(1)) { const u = all.add(m); all.delete(); m.delete(); all = u; }
  return all;
}
function meshGap(A, B, pa, pb, closedA = pa, closedB = pb) {
  const point = (R) => (R.kind === 'point' ? R.p : null);
  if (point(A) || point(B)) {
    const p = point(A) || point(B), S = surfaceOf(point(A) ? pb : pa), best = toSurface(p, S), inside = insideOf(p, S);
    return { d: inside ? -best.d : best.d, p: point(A) ? p : best.q, q: point(A) ? best.q : p };
  }
  const SA = surfaceOf(pa), SB = surfaceOf(pb), open = closedA !== pa || closedB !== pb;
  if (!open && boxGap(SA.box, SB.box) === 0) {
    const ma = solidOf(pa), mb = solidOf(pb), both = ma && mb ? ma.intersect(mb) : null;
    let deep = null;
    if (both && both.volume() > 1e-10) {
      const g = both.getMesh(), pts = Array.from({ length: g.vertProperties.length / g.numProp }, (_, i) => [0, 1, 2].map((k) => g.vertProperties[i * g.numProp + k]));
      // how far one reaches into the other: a corner of the shared volume is on one surface and this deep under the other
      let d = 0, at = pts[0];
      for (const p of pts) { const x = Math.max(toSurface(p, SA).d, toSurface(p, SB).d); if (x > d) { d = x; at = p; } }
      // bars passing through each other have every such corner on both surfaces: the thinnest side of what they share
      if (d < 1e-4) { const [lo, hi] = boxOfPts(pts); d = Math.min(...[0, 1, 2].map((k) => hi[k] - lo[k])); }
      deep = { d: -d, p: at, q: at };
    }
    for (const m of [ma, mb, both]) m?.delete();
    if (deep) return deep;
  }
  let best = { d: Infinity };
  for (const p of SA.V) if (boxGap([p, p], SB.box) < best.d) best = toSurface(p, SB, best);
  for (const p of SB.V) if (boxGap([p, p], SA.box) < best.d) { const r = toSurface(p, SA, best); if (r !== best) best = { d: r.d, p: r.q, q: r.p }; }
  for (const e of SA.E) {
    if (boxGap(e.box, SB.box) >= best.d) continue;
    for (const f of SB.E) {
      if (boxGap(e.box, f.box) >= best.d) continue;
      const [p, q] = nearSegs(e.a, e.b, f.a, f.b), d = apart(p, q);
      if (d < best.d) best = { d, p, q };
    }
  }
  return (open && insideDepth(SA, SB, surfaceOf(closedA), surfaceOf(closedB))) || best;
}
// how deep corners of one reach inside the other's whole part (only corners beside the region asked about count: a
// handle inside some other limb of the same body is not inside this one)
function insideDepth(SA, SB, CA, CB) {
  let deep = null;
  for (const [mine, closed, region] of [[SA, CB, null], [SB, CA, SA]]) {
    for (const p of mine.V) {
      if (boxGap([p, p], closed.box) > 0 || (region && boxGap([p, p], region.box) > 0.01) || !insideOf(p, closed)) continue;
      const d = toSurface(p, closed).d;
      if (region && toSurface(p, region).d > d + 0.01) continue;
      if (!deep || -d < deep.d) deep = { d: -d, p, q: p };
    }
  }
  return deep;
}
// the built parts a ref stands for, when they are what has to be measured (no shape field to ask)
const meshParts = (c, R) => (R.kind === 'part' ? [R.part] : R.kind === 'bone' && !R.shapes.length ? c.built.parts.filter((p) => p.rigid === R.name) : null);

function gap(c, a, b) {
  if (a == null || b == null) throw new Error('gap needs a and b (shape ids, bone names, part names or points)');
  const A = resolveRef(c, a), B = resolveRef(c, b);
  const ma = meshParts(c, A), mb = meshParts(c, B);
  if ((ma?.length || mb?.length) && (ma?.length || A.kind === 'point') && (mb?.length || B.kind === 'point')) {
    const best = meshGap(A, B, ma, mb), d = best.d;
    const verdict = d < 0 ? `overlapping by ${r4(-d)} m` : d < 2e-4 ? 'touching' : `${r4(d)} m apart: separate`;
    return { a: String(A.name ?? 'point'), b: String(B.name ?? 'point'), gap: r4(d), ...(best.p ? { nearA: rv(best.p) } : {}), ...(best.q ? { nearB: rv(best.q) } : {}), voxel: r4(c.built.edge), webs: false, verdict };
  }
  const pa = pointsOf(c, A), pb = pointsOf(c, B);
  let best = { d: Infinity };
  const fieldOf = (sh) => (p) => { let m = Infinity; for (const s of sh) m = Math.min(m, s.f(p)); return m; };
  if (pb.shapes) { // exact signed distance to B's primitives (negative = A's surface is inside B: overlap)
    const fB = fieldOf(pb.shapes);
    for (const p of pa.pts) { const d = fB(p); if (d < best.d) best = { d, p }; }
    if (pa.shapes) { const fA = fieldOf(pa.shapes); for (const p of pb.pts) { const d = fA(p); if (d < best.d) best = { d, q: p }; } }
  } else if (pa.shapes) {
    const fA = fieldOf(pa.shapes);
    for (const p of pb.pts) { const d = fA(p); if (d < best.d) best = { d, q: p }; }
  } else {
    for (const p of pa.pts) for (const q of pb.pts) { const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < best.d) best = { d, p, q }; }
  }
  const k = Math.max(0, ...(pa.shapes || []).map((s) => s.k), ...(pb.shapes || []).map((s) => s.k));
  const groups = new Set([...(pa.shapes || []), ...(pb.shapes || [])].map((s) => s.group || 'body'));
  const same = pa.shapes && pb.shapes && groups.size === 1;
  const d = best.d, e = c.built.edge;
  let verdict;
  if (d < 0) verdict = `overlapping by ${r4(-d)} m`;
  else if (same && d < k) verdict = `${r4(d)} m apart but their blend is ${r4(k)} m, so the mesh WEBS them together. Lower blend below ~${r4(Math.max(0.001, d * 0.5))} on the smaller one(s) to keep them separate`;
  else if (d < e) verdict = `${r4(d)} m apart: under one voxel (${r4(e)} m), so the mesh may bridge them; separate them or lower settings.detail`;
  else verdict = `${r4(d)} m apart (blend ${r4(k)} m, voxel ${r4(e)} m): separate`;
  return { a: String(A.name ?? 'point'), b: String(B.name ?? 'point'), gap: r4(d), ...(best.p ? { nearA: rv(best.p) } : {}), ...(best.q ? { nearB: rv(best.q) } : {}),
    blend: r4(k), voxel: r4(e), sameMesh: !!same, webs: !!(same && d >= 0 && d < k), verdict };
}

// ---------- gap while a clip plays ----------
// The built mesh carried to the clip's pose as the GLB plays it (linear blend skinning; morphs stay at rest).
function posedPositions(part, world, bones) {
  const P = part.positions, out = new Float32Array(P.length), own = bones.findIndex((b) => b.name === (part.rigid || part.bone));
  for (let i = 0; i < P.length / 3; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], sum = [0, 0, 0];
    let total = 0;
    for (let k = 0; k < (part.weights ? 4 : 1); k++) {
      const b = bones[part.weights ? part.joints[i * 4 + k] : own], w = part.weights ? part.weights[i * 4 + k] : 1, W = b && world.get(b.name);
      if (!W || !(w > 0)) continue;
      const q = quatRotate(W.q, p.map((x, j) => (x - b.head[j]) * (W.s ? W.s[j] : 1)));
      for (let j = 0; j < 3; j++) sum[j] += w * (q[j] + W.p[j]);
      total += w;
    }
    out.set(total > 0 ? sum.map((x) => x / total) : p, i * 3);
  }
  return out;
}
// what a ref is while things move: a world point (a joint ref rides its bone), or parts to measure; a region of skin is
// its own triangles, closed by the whole parts they belong to
function movingRef(c, ref) {
  const R = resolveRef(c, ref);
  if (R.kind === 'point') {
    const j = typeof ref === 'string' ? parseRef(ref) : null, bone = j && c.byName.has(j.bone) ? j.bone : null;
    return { R, point: R.p, bone };
  }
  if (R.kind === 'part') return { R, parts: [R.part] };
  const name = R.kind === 'shapes' ? R.shapes[0].bone : R.name;
  // a shape skinned over several bones (a cord: add_shape bones:[...]) rides no one bone: its whole mesh is measured
  const mesh = name ? null : c.built.parts.find((p) => p.name === R.name) || c.built.parts.find((p) => p.name === (R.shapes[0].group || 'body'));
  if (mesh) return { R, parts: [mesh] };
  if (!name) throw new Error(`gap with a clip: shape '${R.name}' is on no bone; name a bone or a part`);
  const rigid = c.built.parts.filter((p) => p.rigid === name);
  if (rigid.length) return { R, parts: rigid };
  const j = c.idx.get(name), skin = [];
  for (const part of c.built.parts) {
    if (!part.weights) continue;
    const tris = [];
    for (let t = 0; t < part.indices.length; t += 3) {
      const tri = [part.indices[t], part.indices[t + 1], part.indices[t + 2]];
      if (tri.filter((i) => dominant(part, i) === j).length >= 2) tris.push(...tri);
    }
    if (tris.length) skin.push({ part, tris });
  }
  if (!skin.length) throw new Error(`gap: bone '${name}' drives no geometry`);
  return { R, skin };
}
function posedSide(c, M, world) {
  if (M.point) {
    const b = M.bone && c.byName.get(M.bone), W = b && world.get(M.bone);
    return { ref: { kind: 'point', name: 'point', p: W ? quatRotate(W.q, M.point.map((x, k) => x - b.head[k])).map((x, k) => x + W.p[k]) : M.point }, surf: null, closed: null };
  }
  const posed = (part) => ({ ...part, positions: posedPositions(part, world, c.built.bones) });
  if (M.parts) { const list = M.parts.map(posed); return { ref: { kind: 'part' }, surf: list, closed: list }; }
  const whole = M.skin.map((s) => posed(s.part));
  // (only the region's own corners: a surface carries every vertex of the list it is given)
  const surf = M.skin.map((s, n) => {
    const at = new Map(), positions = [], indices = s.tris.map((i) => { if (!at.has(i)) { at.set(i, at.size); positions.push(...whole[n].positions.subarray(i * 3, i * 3 + 3)); } return at.get(i); });
    return { positions, indices };
  });
  return { ref: { kind: 'part' }, surf, closed: whole };
}
// gap near {at, radius}: only the part of a's surface within radius of a bind-pose point (or joint ref) is measured, so
// one spot (a fingertip on the cup, a hoof over the rail) is read instead of the closest point anywhere on a
function nearRegion(c, M, near, label) {
  const at = near && typeof near === 'object' && !Array.isArray(near) && near.at != null ? near.at : near, r = near?.radius;
  if (at == null || !(r > 0)) throw new Error('gap near: {at: a point or joint ref on a (bind pose), radius: metres}');
  if (M.point) throw new Error('gap near: a is a point already; near picks a region of a part, shape or bone');
  const P0 = resolveRef(c, at);
  if (P0.kind !== 'point') throw new Error('gap near.at: a point [x,y,z] or a joint ref ("hand.L.tail", {at, offset})');
  // points spread over a's surface inside the sphere (a big flat triangle is sampled, not taken whole), kept as
  // barycentric weights of their triangle so they ride the posed mesh
  const p = P0.p, list = M.parts ? M.parts.map((part) => ({ part, tris: part.indices })) : M.skin, parts = [], samples = [];
  const dd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const s of list) {
    const X = s.part.positions, k = parts.length, V = (i) => [X[i * 3], X[i * 3 + 1], X[i * 3 + 2]], n0 = samples.length;
    for (let t = 0; t < s.tris.length; t += 3) {
      const ia = s.tris[t], ib = s.tris[t + 1], ic = s.tris[t + 2], A = V(ia), B = V(ib), C = V(ic);
      if ([0, 1, 2].some((j) => Math.min(A[j], B[j], C[j]) > p[j] + r || Math.max(A[j], B[j], C[j]) < p[j] - r)) continue;
      const n = Math.max(1, Math.min(24, Math.ceil(Math.max(dd(A, B), dd(B, C), dd(C, A)) / (r / 3))));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const u = i / n, v = j / n, w = 1 - u - v, q = [0, 1, 2].map((m) => A[m] * u + B[m] * v + C[m] * w);
        if (dd(q, p) <= r) samples.push({ k, ia, ib, ic, u, v, w });
      }
    }
    if (samples.length > n0) parts.push(s.part);
  }
  if (!samples.length) throw new Error(`gap near: no surface of '${label}' within ${r} m of [${rv(p).join(', ')}] in the bind pose; give a point on it (inspect probe finds one) or a bigger radius`);
  const keep = Math.ceil(samples.length / 600); // (at most ~600 points: each is measured against b)
  return { R: M.R, samples: samples.filter((_, i) => i % keep === 0), sparts: parts };
}
// the sampled spot's points in a pose, and the gap from the nearest of them to b's surface (negative inside b)
function spotGap(c, M, world, y) {
  const posed = M.sparts.map((part) => posedPositions(part, world, c.built.bones));
  const pts = M.samples.map((s) => { const X = posed[s.k]; return [0, 1, 2].map((m) => X[s.ia * 3 + m] * s.u + X[s.ib * 3 + m] * s.v + X[s.ic * 3 + m] * s.w); });
  if (y.ref.kind === 'point') { let best = { d: Infinity }; for (const q of pts) { const d = Math.hypot(q[0] - y.ref.p[0], q[1] - y.ref.p[1], q[2] - y.ref.p[2]); if (d < best.d) best = { d, p: q, q: y.ref.p }; } return best; }
  const S = surfaceOf(y.surf), CL = y.closed === y.surf ? S : surfaceOf(y.closed);
  let best = { d: Infinity };
  for (const q of pts) {
    if (best.d > 0 && boxGap([q, q], S.box) >= best.d && boxGap([q, q], CL.box) > 0) continue;
    const m = toSurface(q, S), d = insideOf(q, CL) ? -m.d : m.d;
    if (d < best.d) best = { d, p: q, q: m.q };
  }
  return best;
}
function clipGap(c, fg, a) {
  if (a.a == null || a.b == null) throw new Error('gap needs a and b (shape ids, bone names, part names or points)');
  const clip = a.clip == null ? null : fg.state.clips.find((x) => x.name === a.clip);
  if (a.clip != null && !clip) { const h = closestName(a.clip, fg.state.clips.map((x) => x.name)); throw new Error(`gap: no clip '${a.clip}'${h ? `; did you mean '${h}'?` : ` (clips: ${fg.state.clips.map((x) => x.name).join(', ') || 'none'})`}`); }
  const A0 = movingRef(c, a.a), A = a.near != null ? nearRegion(c, A0, a.near, String(a.a)) : A0, B = movingRef(c, a.b), { fn, duration } = clip ? clipSampler(clip, c.built.bones) : { fn: () => ({}), duration: 0 };
  if (A.point && B.point) throw new Error('gap with a clip: one of a, b must be geometry');
  if (!clip) a = { ...a, t: 0 }; // near without a clip: the bind pose
  const at = (t) => {
    const world = worldPose(c.built.bones, fn(t)), y = posedSide(c, B, world);
    if (A.samples) return spotGap(c, A, world, y);
    const x = posedSide(c, A, world);
    return meshGap(x.ref, y.ref, x.surf, y.surf, x.closed, y.closed);
  };
  const names = { a: String(A.R.name ?? a.a), b: String(B.R.name ?? a.b), ...(clip ? { clip: clip.name } : {}), ...(a.near != null ? { near: a.near } : {}) };
  const say = (d) => (d < -2e-3 ? `overlapping by ${r4(-d)} m` : d <= 2e-3 ? 'touching' : `${r4(d)} m apart`);
  if (a.t != null) {
    const best = at(a.t);
    return { ...names, t: a.t, gap: r4(best.d), ...(best.p ? { nearA: rv(best.p) } : {}), ...(best.q ? { nearB: rv(best.q) } : {}), verdict: Math.abs(best.d) <= 2e-3 ? 'touching (within 2 mm)' : say(best.d) };
  }
  const n = Math.max(2, Math.min(61, Math.round(a.frames || 13)));
  let closest = null, furthest = null, held = null;
  const spans = [], rows = [];
  for (let i = 0; i < n; i++) {
    const t = r4((duration * i) / (n - 1)), m = at(t), gap = r4(m.d);
    // the near points ride along: where on each part the minimum is (it can jump from one spot to another mid-clip)
    const row = { t, gap, ...(m.p ? { nearA: rv(m.p) } : {}), ...(m.q ? { nearB: rv(m.q) } : {}) };
    if (a.each) rows.push(row);
    // (the stretches of samples in contact: a grip that lets go on purpose is read from these, not from the widest gap)
    if (gap <= 2e-3) { if (held) held[1] = t; else spans.push(held = [t, t]); } else held = null;
    if (!closest || gap < closest.gap) closest = row;
    if (!furthest || gap > furthest.gap) furthest = row;
  }
  // (touching = within 2 mm here; mech_audit's floating-part test joins parts within its gap, 5 mm by default)
  const apartAt = !spans.length ? `never touch (touching = within 2 mm): closest ${say(closest.gap)} at t=${closest.t}, furthest ${say(furthest.gap)} at t=${furthest.t}`
    : furthest.gap > 2e-3 ? `touch (within 2 mm) at ${spans.map(([x, y]) => (x === y ? `t=${x}` : `${x}-${y} s`)).join(', ')} and come apart elsewhere: up to ${say(furthest.gap)} at t=${furthest.t}` : 'touching (within 2 mm) or overlapping in every sample';
  return { ...names, samples: n, closest, furthest, touching: spans.map(([x, y]) => `${x}-${y} s`), ...(a.each ? { each: rows } : {}), verdict: closest.gap < -2e-3 ? `${apartAt}; up to ${say(closest.gap)} at t=${closest.t}` : apartAt,
    ...(a.each || a.near != null ? {} : { hint: 'one minimum per sample over the whole of a and b; each:true lists every sample with its near points, near:{at, radius} measures one spot of a' }) };
}

// ---------- focus (for render) ----------
function focus(c, f, fg = null, poses = null, opt = {}) {
  f = unJSON(f);
  // in a pose (render clip + t, or a contact sheet's tiles): a part, a shape or a joint ref is boxed where it is then;
  // a bone name stays as it was (the viewer follows the bone itself)
  const worlds = [];
  for (const q of poses || []) {
    const clip = q?.clip && fg?.state.clips.find((x) => x.name === q.clip);
    if (!clip) continue;
    const { fn } = clipSampler(clip, c.built.bones);
    worlds.push(worldPose(c.built.bones, fn(q.t ?? 0)));
  }
  const moved = (p, boneName, world) => { const b = boneName && c.byName.get(boneName), W = b && world.get(boneName); return W ? quatRotate(W.q, p.map((x, k) => x - b.head[k])).map((x, k) => x + W.p[k]) : p; };
  const corners = (lo2, hi2) => [0, 1, 2, 3, 4, 5, 6, 7].map((m) => [m & 1 ? hi2[0] : lo2[0], m & 2 ? hi2[1] : lo2[1], m & 4 ? hi2[2] : lo2[2]]);
  const refs = Array.isArray(f) && !(f.length === 3 && f.every((x) => typeof x === 'number')) ? f : [f];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], bones = [], kinds = [];
  const grow = (p, r = 0) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - r); hi[k] = Math.max(hi[k], p[k] + r); } };
  const isBox = (r) => r && typeof r === 'object' && !Array.isArray(r) && Array.isArray(r.box) && r.box.length === 2 && r.box.every((q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite));
  // RF-024 a shape's own box: the built vertices on its surface (its group's part first), not its SDF aabb, which is
  // loose (a loft's is padded per section, a box's is a cube round it: a 0.4 m sail framed the whole car)
  const shapeBox = (s) => {
    if (typeof s.f !== 'function') return { lo: s.aabb[0], hi: s.aabb[1] };
    const [alo, ahi] = s.aabb, tol =Math.max(c.built.edge * 1.5, (s.k || 0) * 2), own = c.built.parts.filter((p) => p.name === s.group);
    for (const pool of own.length ? [own, c.built.parts] : [c.built.parts]) {
      const lo2 = [Infinity, Infinity, Infinity], hi2 = [-Infinity, -Infinity, -Infinity];
      for (const p of pool) for (let i = 0; i < p.positions.length / 3; i++) {
        const v = vtx(p.positions, i);
        if (v.some((x, k) => x < alo[k] - tol || x > ahi[k] + tol) || !(Math.abs(s.f(v)) <= tol)) continue;
        for (let k = 0; k < 3; k++) { lo2[k] = Math.min(lo2[k], v[k]); hi2[k] = Math.max(hi2[k], v[k]); }
      }
      if (Number.isFinite(lo2[0])) return { lo: lo2, hi: hi2 };
    }
    return { lo: alo, hi: ahi };
  };
  for (const ref of refs) {
    if (ref && typeof ref === 'object' && !Array.isArray(ref) && ref.box != null) {
      if (!isBox(ref)) throw new Error('focus.box: two corners [[x,y,z], [x,y,z]] (metres)');
      grow(ref.box[0]); grow(ref.box[1]); kinds.push('box'); continue;
    }
    const R = resolveRef(c, ref);
    kinds.push(R.kind);
    if (worlds.length && R.kind !== 'bone') {
      for (const world of worlds) {
        if (R.kind === 'point') { const j = typeof ref === 'string' ? parseRef(ref) : typeof ref?.at === 'string' ? parseRef(ref.at) : null; grow(moved(R.p, j && c.byName.has(j.bone) ? j.bone : null, world), R.radius ?? c.built.edge * 6); }
        else if (R.kind === 'shapes') for (const s of R.shapes) { const sb = shapeBox(s); for (const p of corners(sb.lo, sb.hi)) grow(moved(p, s.bone, world)); }
        else if (R.kind === 'part') { const b = boxOf(posedPositions(R.part, world, c.built.bones)); grow(b.lo); grow(b.hi); }
      }
      continue;
    }
    if (R.kind === 'point') grow(R.p, R.radius ?? c.built.edge * 6);
    else if (R.kind === 'shapes') for (const s of R.shapes) { const sb = shapeBox(s); grow(sb.lo); grow(sb.hi); }
    else if (R.kind === 'part') { const b = boxOf(R.part.positions); grow(b.lo); grow(b.hi); }
    else if (R.kind === 'bone') {
      bones.push(R.name);
      const j = c.idx.get(R.name);
      let any = false;
      for (const p of c.built.parts) for (let i = 0; i < p.positions.length / 3; i++) if (p.weights && dominant(p, i) === j) { grow(vtx(p.positions, i)); any = true; }
      if (!any) { grow(R.bone.head, c.built.edge * 3); grow(R.bone.tail, c.built.edge * 3); }
    }
  }
  if (!Number.isFinite(lo[0])) throw new Error('focus matched nothing');
  // RF-071 a long thin focus seen end-on (a 1.9 m hinge pin from the side) framed its whole length along the view axis:
  // a wedge, often behind a panel. Frame its near end instead and say so. (render passes its single view, yaw, pitch)
  let note = null;
  const PRE = { front: [0, 3], right: [-90, 3], back: [180, 3], left: [90, 3], '3/4': [-35, 12], top: [0, 90], under: [0, -90] };
  const vw = opt.view != null || opt.yaw != null ? [opt.yaw ?? (PRE[opt.view] || PRE['3/4'])[0], opt.pitch ?? (PRE[opt.view] || PRE['3/4'])[1]] : null;
  if (vw && kinds.length && kinds.every((k) => k === 'part' || k === 'shapes')) {
    const y = (vw[0] * Math.PI) / 180, pp = (Math.max(-89.9, Math.min(89.9, vw[1])) * Math.PI) / 180;
    const dir = [Math.sin(y) * Math.cos(pp), Math.sin(pp), Math.cos(y) * Math.cos(pp)], k = [0, 1, 2].find((q) => Math.abs(dir[q]) > 0.9);
    if (k != null) {
      const ext = hi.map((v, q) => v - lo[q]), across = Math.max(...ext.filter((_, q) => q !== k)), along = ext[k];
      if (along > 4 * Math.max(across, 1e-6) && along > c.built.edge * 10) {
        const slab = Math.max(across * 3, c.built.edge * 8), ax = 'xyz'[k], was = [r4(lo[k]), r4(hi[k])];
        if (dir[k] > 0) lo[k] = hi[k] - slab; else hi[k] = lo[k] + slab;
        note = `the focus is ${r4(along)} m long along the view axis (${ax}) and ${r4(across)} m across, so it is seen end-on: framed its near end (${ax} ${r4(lo[k])}..${r4(hi[k])} of ${was[0]}..${was[1]}). To see its length, view it across that axis (${k === 0 ? "view 'front' or 'top'" : k === 2 ? "view 'right' or 'top'" : "view 'front' or 'right'"}); if a panel hides it, add cut:true`;
      }
    }
  }
  // (a single point is kept: render cut puts its section plane through it)
  const point = refs.length === 1 && !isBox(refs[0]) ? resolveRef(c, refs[0]) : null;
  const pj = point?.kind === 'point' && worlds.length ? (typeof refs[0] === 'string' ? parseRef(refs[0]) : typeof refs[0]?.at === 'string' ? parseRef(refs[0].at) : null) : null;
  const at = point?.kind === 'point' ? (worlds.length ? moved(point.p, pj && c.byName.has(pj.bone) ? pj.bone : null, worlds[0]) : point.p) : null;
  return { box: [rv(lo), rv(hi)], bones, ...(at ? { at: rv(at) } : {}), ...(note ? { note } : {}) };
}

// inspect {what:'pose', clip, t, bones?}: read a clip's joint angles at one time instead of judging them from a render.
// Keyed and solved (IK, aim, limits), without spring motion. bones: patterns; default every bone the clip moves.
async function posePeek(fg, a) {
  const { resolveBones } = await import('./build.js');
  const { quatToEuler, axisOf, twistAngle } = await import('./rig.js');
  const { quatInv, quatMul } = await import('./math.js');
  const { bones } = resolveBones(fg.state), names = fg.state.clips.map((c) => c.name);
  const clip = fg.state.clips.find((c) => c.name === a.clip);
  if (!clip) {
    const h = a.clip != null && closestName(String(a.clip), names);
    const what = a.clip == null ? 'give clip (and t in seconds)' : `no clip '${a.clip}'${h ? `; did you mean '${h}'?` : ''}`;
    throw new Error(`inspect pose: ${what} (clips: ${names.join(', ') || 'none'})`);
  }
  const S = clipSampler(clip, bones), D = S.duration, t = Math.max(0, Math.min(D, Number(a.t ?? 0) || 0));
  const P = S.fn(t), W = worldPose(bones, P);
  const glob = (g) => new RegExp('^' + String(g).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  const re = a.bones ? [a.bones].flat().map(glob) : null;
  const r2 = (x) => Math.round(x * 100) / 100, rows = [];
  for (const b of bones) {
    if (b.control && !re) continue;
    const w = W.get(b.name), pw = b.parent ? W.get(b.parent) : null;
    if (!w) continue;
    const lq = pw ? quatMul(quatInv(pw.q), w.q) : w.q;
    const keyed = P.quats?.[b.name] ?? P.rot?.[b.name], move = P.offs?.[b.name];
    const turned = Math.abs(Math.abs(lq[3]) - 1) > 1e-6;
    if (re ? !re.some((x) => x.test(b.name)) : !(turned || keyed != null || move != null)) continue;
    rows.push({ name: b.name, ...(keyed != null ? { keyed: Array.isArray(keyed) ? keyed.map(r2) : r2(keyed) } : {}), ...(move ? { move: rv(move) } : {}), local: quatToEuler(lq).map(r2),
      ...(b.joint?.type === 'hinge' ? { hinge: r2(twistAngle(lq, axisOf(b))) } : {}), head: rv(w.p) });
  }
  const ik = (W.ik || []).filter((x) => x.err != null && x.err > 1e-4).map((x) => ({ name: x.name, miss: r4(x.err) }));
  return { clip: clip.name, t: r4(t), duration: r4(D), ...(clip.gait ? { gait: { sway: clip.gait.sway, crouch: clip.gait.crouch || 0, bob: clip.gait.bob } } : {}), bones: rows, ...(ik.length ? { ik } : {}),
    note: "local = the bone's solved rotation from bind in its parent's frame (euler deg); hinge = its angle about the joint axis; keyed = what the clip keys, before IK and limits; springs not included" };
}

export async function inspect(fg, a = {}) {
  if (a.what === 'pose') return posePeek(fg, a); // (no mesh needed)
  const built = await fg.build();
  if (!built.parts.length) throw new Error('nothing built yet: add flesh or solids first');
  const c = ctx(fg, built);
  switch (a.what || 'parts') {
    case 'parts': return parts(c);
    case 'probe': return probe(c, a.at);
    case 'gap': return a.clip || a.near != null ? clipGap(c, fg, a) : gap(c, a.a, a.b);
    case 'focus': return focus(c, a.focus, fg, a.poses, a);
    case 'neck': { // a bird's neck smoothness + beak alignment on the exported GLB, bind pose and every clip (core/neckbeak.js)
      const { measureNeckBeakGlb } = await import('./neckbeak.js');
      const r = await measureNeckBeakGlb(await fg.glb(), { frames: a.frames ?? 6, clips: a.clips ?? null });
      if (r.rows) { r.poses = r.rows.map((x) => ({ clip: x.clip, t: x.t, lump: x.neck?.lump, blob: x.neck?.blob, kink: x.neck?.offset, bends: x.bends, beak: x.beak && { gap: x.beak.gap, smear: x.beak.smear } })); delete r.rows; }
      return r;
    }
    default: throw new Error(`inspect what: parts | probe | gap | neck | pose (got '${a.what}')`);
  }
}
