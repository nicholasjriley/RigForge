// add_lods hull levels ('hull_mid', 'hull_far', {kind: 'hull', ...}): detail levels for ultra-low-poly models, made per
// part instead of by a simplifier (promoted from the crowd agents' own LOD tool).
// A simplifier has nothing to collapse on a 600-triangle model of 12-60-triangle hulls (and add_lods minTris keeps
// every such part whole), but each part can be swapped for a cheaper hull of its own corners:
//   1. units: every part riding one bone at weight 1 (a hull, a box, a faceted flesh part), cut into its pieces: each
//      solid of a part merged per bone, and each run of triangles joined through shared corners (two eyeballs in one
//      'eyes' part are two units);
//   2. units too small to see at the level's distance leave it: box diagonal under `drop` x the model's largest side
//      (glowing units and add_lods keep names never);
//   3. units on one bone merge, biggest first, when the hull of both is at most `merge` x their summed volumes (a
//      head and its muzzle merge; horns, which would fill the air between them, stay apart) and they look alike:
//      match 'colour' = the same colour and material (windows stay windows), 'channel' = the same settings.tint
//      channel in any shade, untinted units (glass, tyres, eyes) only with their own colour; glow only with glow;
//   4. each unit becomes the convex hull of k of its own corners, k = points [big, mid, small] by size (over 25% / 8%
//      of the model = big / mid), picked greedily: each next corner is the one farthest outside the hull of those
//      picked so far, so the level strays least from the part (farthest-point sampling, the flow tool's, spaces points
//      out instead: a 6-point car body came out a wedge); up to two more while a corner further out than half of
//      the unit's thinnest side is still missing (a box keeps its 8 corners, a wheel stays a wheel); a unit with at
//      most k + 2 corners stays exact;
//   5. the hull is grown back toward the unit's volume (at most `grow`), never for thin shells (a patch would bulge off
//      the body) and never past the unit's own box (a grown wheel sinks into the road, a grown cabin pokes through);
//   6. shared corners, shaded smooth per unit (shade 'smooth'): few-point hulls have sliver faces that look like
//      crumpled paper when flat-shaded. Colour, material and bone come from the biggest unit's dominant look.
// Kept as they are: skinned parts (weights over several bones), parts with blend shapes, and concave units (their hull
// would be over 1.25x their volume: a CSG cut-out, a U-bracket).
export const HULL_LEVELS = {
  mid: { drop: 0.03, merge: 1.15, match: 'colour', points: [10, 7, 5], grow: 1.5, shade: 'smooth', at: 0.075 },
  far: { drop: 0.09, merge: 1.5, match: 'channel', points: [6, 5, 4], grow: 1.5, shade: 'smooth', at: 0.022 },
};
const HULL_KEYS = ['kind', 'like', 'name', 'drop', 'merge', 'match', 'points', 'grow', 'shade', 'at'];
const CONCAVE = 1.25;
const WIDTHS = { positions: 3, normals: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1 };

// a level entry as a hull level ({name, like, drop, merge, match, points, grow, shade, at}) or null
export function hullLevel(v) {
  if (typeof v === 'string') {
    const m = /^hull_([a-z]+)$/.exec(v);
    return m && HULL_LEVELS[m[1]] ? { name: v, like: m[1], ...HULL_LEVELS[m[1]] } : null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.kind !== 'hull') return null;
  const like = v.like ?? 'mid';
  if (!HULL_LEVELS[like]) throw new Error(`add_lods.levels: hull level like '${like}' is not a preset (${Object.keys(HULL_LEVELS).join(', ')})`);
  const extra = Object.keys(v).filter((k) => !HULL_KEYS.includes(k));
  if (extra.length) throw new Error(`add_lods.levels: a hull level has no '${extra[0]}' (it takes ${HULL_KEYS.slice(1).join(', ')})`);
  const o = { ...HULL_LEVELS[like], ...v, like, name: v.name || `hull_${like}` };
  if (o.match === 'color') o.match = 'colour';
  delete o.kind;
  return o;
}

export function checkHullLevel(H) {
  const bad = (m) => { throw new Error(`add_lods.levels: hull level '${H.name}' ${m}`); };
  if (!(typeof H.drop === 'number' && H.drop >= 0 && H.drop < 1)) bad("drop: a share of the model's size, 0 <= drop < 1 (0.03 = parts under 3% of it leave the level)");
  if (!(H.merge === false || (typeof H.merge === 'number' && H.merge >= 1))) bad('merge: false, or a volume ratio >= 1 (1.15 = merge when the joint hull is at most 15% bigger than the parts)');
  if (!['colour', 'channel'].includes(H.match)) bad("match: 'colour' or 'channel'");
  if (!(Array.isArray(H.points) && H.points.length === 3 && H.points.every((k) => Number.isInteger(k) && k >= 4 && k <= 64))) bad('points: [big, mid, small] corners per part, whole numbers 4..64');
  if (!(typeof H.grow === 'number' && H.grow >= 1 && H.grow <= 3)) bad("grow: 1..3 (how far a hull may grow back toward its part's volume)");
  if (!['smooth', 'flat'].includes(H.shade)) bad("shade: 'smooth' or 'flat'");
  if (!(typeof H.at === 'number' && H.at > 0 && H.at <= 1)) bad('at: the screen-height share (0..1] below which this level takes over');
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// k (up to k + 2) of pts whose hull strays least from the hull of all of them (deterministic): a tetrahedron of
// extremes, then each next point the one farthest outside the hull so far; past k only while that point is further
// out than slack. hullOf(points) -> {pos, tri} | null
function pickCorners(pts, k, slack, hullOf) {
  if (pts.length <= k) return pts.slice();
  const used = new Uint8Array(pts.length), out = [];
  const best = (f) => { let bi = -1, bv = -Infinity; for (let i = 0; i < pts.length; i++) if (!used[i]) { const v = f(pts[i]); if (v > bv) { bv = v; bi = i; } } return [bi, bv]; };
  const take = (i) => { used[i] = 1; out.push(pts[i]); };
  const c = [0, 1, 2].map((a) => pts.reduce((s, p) => s + p[a], 0) / pts.length);
  take(best((p) => dot3(sub3(p, c), sub3(p, c)))[0]);
  take(best((p) => dot3(sub3(p, out[0]), sub3(p, out[0])))[0]);
  const ax = sub3(out[1], out[0]), al = dot3(ax, ax) || 1;
  take(best((p) => { const d = sub3(p, out[0]), t = dot3(d, ax) / al; return dot3(d, d) - t * t * al; })[0]);
  const nrm = cross3(ax, sub3(out[2], out[0]));
  take(best((p) => Math.abs(dot3(sub3(p, out[0]), nrm)))[0]);
  while (out.length < Math.min(k + 2, pts.length)) {
    const h = hullOf(out);
    if (!h) break;
    const planes = [];
    for (let t = 0; t < h.tri.length; t += 3) {
      const [A, B, C] = [0, 1, 2].map((j) => [h.pos[h.tri[t + j] * 3], h.pos[h.tri[t + j] * 3 + 1], h.pos[h.tri[t + j] * 3 + 2]]);
      const n = cross3(sub3(B, A), sub3(C, A)), l = Math.hypot(...n);
      if (l > 1e-12) planes.push([n[0] / l, n[1] / l, n[2] / l, dot3(n, A) / l]);
    }
    const [bi, bv] = best((p) => { let m = -Infinity; for (const q of planes) m = Math.max(m, q[0] * p[0] + q[1] * p[1] + q[2] * p[2] - q[3]); return m; });
    if (bi < 0 || bv <= 1e-6 || (out.length >= k && bv <= slack)) break;
    take(bi);
  }
  return out;
}

// state, built: the LOD0 build; L: lodPlan's {level, hull}; ctx: {W (manifold), vertexNormals, deviation,
// keep(...names) -> bool, isTint(materialName) -> bool, materialAreas}
export function makeHullLevel(state, built, L, ctx) {
  const H = L.hull, t0 = Date.now(), notes = [];
  const parts0 = built.parts, mats = built.materials || [];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts0) for (let i = 0; i < p.positions.length; i++) { const c = i % 3, x = p.positions[i]; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; }
  const S = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const T = state.settings?.tint || {};
  const chan = (mi) => { const nm = mats[mi]?.name ?? ''; return T[nm] ?? T[nm.replace(/_\d+$/, '')] ?? 0; };
  // the convex hull of points -> {pos, tri, vol} (null when flat or degenerate)
  const hullOf = (pts) => {
    let m;
    try { m = ctx.W.Manifold.hull(pts); } catch { return null; }
    const mesh = m.getMesh(), vol = m.volume();
    m.delete();
    if (mesh.triVerts.length < 12 || !(vol > 1e-12)) return null;
    const np = mesh.numProp, n = mesh.vertProperties.length / np, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = mesh.vertProperties[i * np + c];
    return { pos, tri: Uint32Array.from(mesh.triVerts), vol };
  };
  const lookKey = (p, v) => `${p.colors ? [0, 1, 2].map((c) => p.colors[v * 3 + c].toFixed(3)).join() : ''}|${p.mats ? p.mats[v] : ''}`;
  const posKey = (P, v) => `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`;
  // the bone a part's piece rides at weight 1 (-1: it is skinned)
  const rigidBone = (p, r) => {
    const I = p.indices, J = p.joints, Wt = p.weights;
    if (!J || !Wt) return -1;
    let bone = -1;
    for (let t = 0; t < r.ni; t++) { const v = I[r.i0 + t]; if (Wt[v * 4] < 0.999) return -1; if (bone < 0) bone = J[v * 4]; else if (J[v * 4] !== bone) return -1; }
    return bone;
  };
  // a piece's triangles (offsets into the index) in runs joined through shared corners
  const components = (p, r) => {
    const P = p.positions, I = p.indices, n = r.ni / 3, parent = Int32Array.from({ length: n }, (_, i) => i), owner = new Map();
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (let t = 0; t < n; t++) for (let j = 0; j < 3; j++) {
      const id = posKey(P, I[r.i0 + t * 3 + j]), o = owner.get(id);
      if (o === undefined) owner.set(id, t); else { const a = find(t), b = find(o); if (a !== b) parent[a] = b; }
    }
    const runs = new Map();
    for (let t = 0; t < n; t++) { const g = find(t); if (!runs.has(g)) runs.set(g, []); runs.get(g).push(r.i0 + t * 3); }
    return [...runs.values()];
  };
  // one unit: triangles (index offsets) of part k riding one bone
  const unitOf = (p, k, name, bone, tris) => {
    const P = p.positions, I = p.indices;
    const pts = [], seen = new Set(), looks = new Map(), bl = [Infinity, Infinity, Infinity], bh = [-Infinity, -Infinity, -Infinity];
    let vol = 0;
    for (const t of tris) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a, b, c].flatMap((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
      const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
      const area = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
      const key = lookKey(p, a), e = looks.get(key) || { area: 0, v: a };
      e.area += area; looks.set(key, e);
      for (const v of [a, b, c]) {
        const id = posKey(P, v);
        if (seen.has(id)) continue;
        seen.add(id);
        const q = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
        pts.push(q);
        for (let i = 0; i < 3; i++) { if (q[i] < bl[i]) bl[i] = q[i]; if (q[i] > bh[i]) bh[i] = q[i]; }
      }
    }
    if (!pts.length) return null;
    const [look, top] = [...looks].sort((x, y) => y[1].area - x[1].area)[0], v = top.v;
    const glow = !!p.emis && [0, 1, 2].some((c) => p.emis[v * 3 + c] > 0.05);
    return { k, p, tris, name, pts, vol: Math.abs(vol), look, rep: v, tint: p.mats ? chan(p.mats[v]) : 0, glow, bone, ext: Math.hypot(bh[0] - bl[0], bh[1] - bl[1], bh[2] - bl[2]) / S };
  };
  // ---- units
  const units = [], whole = new Set(), skinned = [], morphed = [], concave = [];
  parts0.forEach((p, k) => {
    if (p.morphs?.length) { whole.add(k); morphed.push(p.name); return; }
    const ranges = p.pieces?.length ? p.pieces : [{ name: p.name, v0: 0, nv: p.positions.length / 3, i0: 0, ni: p.indices.length }];
    const bones = ranges.map((r) => rigidBone(p, r));
    if (bones.some((j) => j < 0)) { whole.add(k); skinned.push(p.name); return; }
    ranges.forEach((r, i) => {
      const runs = components(p, r);
      runs.forEach((tris, x) => { const u = unitOf(p, k, runs.length > 1 ? `${r.name}#${x + 1}` : r.name, bones[i], tris); if (u) units.push(u); });
    });
  });
  for (const u of units) {
    const h = hullOf(u.pts);
    if (!h || !(u.vol > 1e-12) || h.vol > CONCAVE * u.vol) { u.exact = true; concave.push(u.name); } else u.hullVol = h.vol;
  }
  // ---- drop
  const dropped = [];
  const live = units.filter((u) => {
    if (H.drop && u.ext < H.drop && !u.glow && !ctx.keep(u.name, u.p.name, u.p.bone)) { dropped.push(u.name); return false; }
    return true;
  });
  // ---- merge per bone, biggest first
  const same = (a, b) => a.glow === b.glow && (H.match === 'channel' && a.tint > 0 ? a.tint === b.tint : a.tint === b.tint && a.look === b.look);
  const groups = [], merged = [], byBone = new Map();
  for (const u of live) {
    if (u.exact) { groups.push({ members: [u], exact: true }); continue; }
    if (!byBone.has(u.bone)) byBone.set(u.bone, []);
    byBone.get(u.bone).push(u);
  }
  for (const list of byBone.values()) {
    const left = list.slice().sort((a, b) => b.vol - a.vol);
    while (left.length) {
      const u0 = left.shift();
      let g = { members: [u0], pts: u0.pts, vol: u0.vol, hullVol: u0.hullVol };
      if (H.merge) for (let i = 0; i < left.length; i++) {
        if (!same(u0, left[i])) continue;
        const pts = g.pts.concat(left[i].pts), h = hullOf(pts);
        if (h && h.vol <= H.merge * (g.vol + left[i].vol)) {
          g = { members: [...g.members, left[i]], pts, vol: g.vol + left[i].vol, hullVol: h.vol };
          left.splice(i, 1); i = -1; // (the bigger hull may now take a unit it refused before)
        }
      }
      if (g.members.length > 1) merged.push(`${u0.name} + ${g.members.slice(1).map((m) => m.name).join(' + ')}`);
      groups.push(g);
    }
  }
  // ---- a hull per group (an exact unit: its own triangles), filed under the part of its biggest unit
  const attrsFrom = (p, v, P, I) => {
    const n = P.length / 3, o = { positions: P, indices: I, normals: ctx.vertexNormals(P, I) };
    for (const [key, w] of Object.entries(WIDTHS)) {
      if (key === 'positions' || key === 'normals' || !p[key]) continue;
      const a = new p[key].constructor(n * w);
      for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) a[i * w + c] = p[key][v * w + c];
      o[key] = a;
    }
    return o;
  };
  const sliceTris = (p, tris) => {
    const map = new Map(), I = p.indices;
    for (const t of tris) for (let j = 0; j < 3; j++) if (!map.has(I[t + j])) map.set(I[t + j], map.size);
    const o = { indices: new Uint32Array(tris.length * 3) };
    for (const [key, w] of Object.entries(WIDTHS)) {
      if (!p[key]) continue;
      const arr = new p[key].constructor(map.size * w);
      for (const [v, i] of map) for (let c = 0; c < w; c++) arr[i * w + c] = p[key][v * w + c];
      o[key] = arr;
    }
    tris.forEach((t, x) => { for (let j = 0; j < 3; j++) o.indices[x * 3 + j] = map.get(I[t + j]); });
    return o;
  };
  const byPart = new Map();
  for (const g of groups) {
    const u0 = g.members[0];
    let piece = null;
    if (!g.exact) {
      const bl = [Infinity, Infinity, Infinity], bh = [-Infinity, -Infinity, -Infinity];
      for (const q of g.pts) for (let i = 0; i < 3; i++) { if (q[i] < bl[i]) bl[i] = q[i]; if (q[i] > bh[i]) bh[i] = q[i]; }
      const ext = Math.hypot(bh[0] - bl[0], bh[1] - bl[1], bh[2] - bl[2]) / S;
      const k = ext > 0.25 ? H.points[0] : ext > 0.08 ? H.points[1] : H.points[2];
      const exact = g.pts.length <= k + 2;
      const e = [0, 1, 2].map((i) => bh[i] - bl[i]).sort((a, b) => a - b), thin = e[0] < 0.2 * e[2];
      const h = (exact ? null : hullOf(pickCorners(g.pts, k, 0.5 * e[0], hullOf))) || hullOf(g.pts);
      if (h) {
        const target = Math.min(g.vol, g.hullVol ?? g.vol);
        const s = !exact && !thin && target > 1e-12 ? Math.min(H.grow, Math.max(1, Math.cbrt(target / h.vol))) : 1;
        const c = [0, 1, 2].map((i) => (bl[i] + bh[i]) / 2);
        for (let i = 0; i < h.pos.length; i++) { const a = i % 3; h.pos[i] = Math.min(bh[a], Math.max(bl[a], (h.pos[i] - c[a]) * s + c[a])); }
        let P = h.pos, I = h.tri;
        if (H.shade === 'flat') {
          P = new Float32Array(I.length * 3);
          for (let i = 0; i < I.length; i++) P.set(h.pos.subarray(I[i] * 3, I[i] * 3 + 3), i * 3);
          I = Uint32Array.from(I, (_, i) => i);
        }
        piece = attrsFrom(u0.p, u0.rep, P, I);
      }
    }
    const list = piece ? [piece] : g.members.map((u) => sliceTris(u.p, u.tris));
    if (!byPart.has(u0.k)) byPart.set(u0.k, []);
    byPart.get(u0.k).push(...list);
  }
  const concat = (list) => {
    if (list.length === 1) return list[0];
    const nv = list.reduce((a, x) => a + x.positions.length / 3, 0), ni = list.reduce((a, x) => a + x.indices.length, 0);
    const o = { indices: new Uint32Array(ni) };
    for (const [key, w] of Object.entries(WIDTHS)) if (list.every((x) => x[key])) o[key] = new list[0][key].constructor(nv * w);
    let v = 0, i = 0;
    for (const x of list) {
      for (const [key, w] of Object.entries(WIDTHS)) if (o[key]) o[key].set(x[key], v * w);
      for (let t = 0; t < x.indices.length; t++) o.indices[i + t] = x.indices[t] + v;
      v += x.positions.length / 3; i += x.indices.length;
    }
    return o;
  };
  const parts = [];
  parts0.forEach((p, k) => {
    if (whole.has(k)) { parts.push({ ...p, lod: L.level }); return; }
    const list = byPart.get(k);
    if (!list) return; // every unit of it dropped (or merged into another part)
    parts.push({ ...concat(list), name: p.name, kind: p.kind, ...(p.bone != null ? { bone: p.bone } : {}), ...(p.rigid != null ? { rigid: p.rigid } : {}), lod: L.level });
  });
  // ---- report
  const list = (a) => (a.length > 8 ? `${a.slice(0, 8).join(', ')} and ${a.length - 8} more` : a.join(', '));
  const n = (a, one, many = `${one}s`) => `${a.length} ${a.length > 1 ? many : one}`;
  if (!units.length) notes.push(`no part rides one bone at weight 1, so nothing was hulled: a hull level is for rigid models (settings.style 'faceted', hull solids, add_vehicle); give this one ratio levels`);
  const asIs = (a) => (a.length > 1 ? 'kept as they are' : 'kept as it is');
  if (skinned.length && units.length) notes.push(`${n(skinned, 'skinned part')} ${asIs(skinned)} (a hull level only swaps parts that ride one bone): ${list(skinned)}`);
  if (morphed.length) notes.push(`${n(morphed, 'part')} with blend shapes ${asIs(morphed)}: ${list(morphed)}`);
  if (concave.length) notes.push(`${n(concave, 'concave part')} kept exact (a hull would fill ${concave.length > 1 ? 'them' : 'it'} in): ${list(concave)}`);
  if (dropped.length) notes.push(`dropped ${n(dropped, 'part')} under ${Math.round(H.drop * 1000) / 10}% of the model's size (${list(dropped)})`);
  if (merged.length) notes.push(`merged ${merged.length > 1 ? `${merged.length} groups` : 'one group'} on shared bones: ${list(merged)}`);
  const a0 = ctx.materialAreas(built), a1 = ctx.materialAreas({ materials: built.materials, parts });
  const tintLost = Object.keys(a0).filter((m) => ctx.isTint(m) && a0[m] > 0 && (a1[m] || 0) < a0[m] * 0.75).map((m) => ({ material: m, full: +a0[m].toFixed(4), level: +(a1[m] || 0).toFixed(4), kept: +((a1[m] || 0) / a0[m]).toFixed(4) }));
  const total = parts0.reduce((a, p) => a + p.indices.length / 3, 0);
  const tris = parts.reduce((a, p) => a + p.indices.length / 3, 0), verts = parts.reduce((a, p) => a + p.positions.length / 3, 0);
  return { level: L.level, hull: H.name, ratio: +(tris / Math.max(1, total)).toFixed(4), tris, verts, parts, dev: ctx.deviation(built, parts), ms: Date.now() - t0, ...(dropped.length ? { dropped } : {}), ...(merged.length ? { merged } : {}), ...(tintLost.length ? { tintLost } : {}), ...(notes.length ? { notes } : {}) };
}
