// Build: resolve the replayed state into skinned triangle meshes.
//   flesh groups -> SDF smooth-union -> manifold.levelSet (watertight) -> simplify to budget -> colours -> heat weights
//   solids       -> manifold CSG (exact) -> rigid bone or heat weights -> flat-shaded
import Module from 'manifold-3d';
import { foldedTris, unfoldTris } from './unfold.js';
import { createHash } from 'node:crypto';
import { prepShape, makeField, makeGridField, fieldBounds, surfaceAt, liftShape, liftShell } from './sdf.js';
import { resolvePoint, parseColor, parseRef } from './ops.js';
import { sortBones } from './skeleton.js';
import { heatWeights, smoothWeights, packWeights, adjacency, capReach } from './weights.js';
import { resolveMaterial, hasMaterialFields } from './material.js';
import { computeMorphs } from './morphs.js';
import { personParts, personLevel, withoutPerson } from './people/index.js';
import { mergeChains } from './chains.js';
import { add, lerp, sub, len, cross, norm, dist, segClosest, quatFromEuler, quatInv, quatRotate, quatMul, hyp2, hyp3 } from './math.js';
import { worldPose, clipSampler } from './anim.js';
import { textPolygons, textQuat, facingVec } from './font.js';
import { prepIris } from './iris.js';
import { tubeMesh, tubeVertex, tubeParam, tubeSides, tubeSideOf, tubeWeights } from './tube.js';
import { isWeb, webPart } from './membrane.js';
import { computeFaces } from './faces.js';
import { splitAtPaint, decal, loftMesh, directReason, outsideFilter, helixMesh } from './marks.js';
import { componentSizes, realPieces, meshVolume, sliverShare, rawOwnership, paintReach, hullDropped, farFromMesh, regionWidth } from './account.js';
import { ringHullPoints, ringHullCount, facetPlan, facePaint, hullTris } from './facet.js';
import { recessCoplanar } from './zfight.js';

let wasm = null;
export const manifoldNow = () => wasm; // (sync: null until manifold() has loaded it once)
export async function manifold() {
  if (!wasm) { wasm = await Module(); wasm.setup(); }
  return wasm;
}

export function resolveBones(state) {
  const bones = sortBones(state.bones);
  return { bones, byName: new Map(bones.map((b) => [b.name, b])), index: new Map(bones.map((b, i) => [b.name, i])) };
}

function resolveShape(s, byName) {
  const r = { ...s };
  for (const k of ['center', 'from', 'to']) if (s[k] != null) r[k] = resolvePoint(byName, s[k]);
  if (Array.isArray(s.via)) r.via = s.via.map((q) => resolvePoint(byName, q));
  r.mode = s.mode || 'add';
  r.rgb = parseColor(s.color, '#d8c0a8');
  if (s.iris) r._iris = prepIris(r, parseColor);
  return prepShape(r);
}

// mark {join}: several mark regions as one (hard union; the narrowest member sets how finely the cut is probed)
function unionRegion(list) {
  const lo = [0, 1, 2].map((k) => Math.min(...list.map((s) => s.aabb[0][k]))), hi = [0, 1, 2].map((k) => Math.max(...list.map((s) => s.aabb[1][k])));
  return { ...list[0], f: (q) => { let d = Infinity; for (const s of list) { const x = s.f(q); if (x < d) d = x; } return d; }, aabb: [lo, hi], span: Math.min(...list.map((s) => regionWidth(s))) };
}

// add_person at one level of detail, on this build's bones, materials and ground (core/lod.js)
export function personAt(state, built, tris) {
  const at = new Map(built.materials.map((m) => [m.key, m.idx])), matIndex = (m) => { if (!at.has(m.key)) { at.set(m.key, built.materials.length); built.materials.push({ ...m, idx: built.materials.length }); } return at.get(m.key); };
  const parts = personLevel(state, built.bones, tris, { parseColor, resolveMaterial, matIndex, packWeights });
  if (built.settle) for (const p of parts) for (let i = 1; i < p.positions.length; i += 3) p.positions[i] += built.settle;
  return parts;
}

// settings.settle: move the built mesh up or down so its lowest bind point sits exactly on the ground (y = 0, or the
// contract's ground.y; a number = that height). The voxel grid puts the lowest point a few mm off the authored floor,
// and moving the whole model moves it non-linearly (+3 mm -> +4.8 mm), so per-model offsets were trial and error.
// Only the mesh moves (every part by the same dy; bones, clips and sockets stay), so this corrects MESHING error, not
// modelling: a shift over max(2 voxels, 2 cm) is refused with a note. Each part's shapes are wrapped by the same dy so
// the bake, the normal map, the paint template and fur still sample the surface where the mesh now is.
// -> { dy, problem? } (dy 0 when off or refused); the parts are changed in place
export function settleGround(state, parts, edges) {
  const want = state.settings?.settle;
  if (want == null || want === false || !parts.length) return { dy: 0 };
  const y0 = typeof want === 'number' ? want : (state.contract?.ground?.y ?? 0);
  let lo = Infinity, at = null;
  for (const p of parts) { const P = p.positions; for (let i = 1; i < P.length; i += 3) if (P[i] < lo) { lo = P[i]; at = p.name; } }
  if (!Number.isFinite(lo)) return { dy: 0 };
  const dy = y0 - lo, cap = Math.max(0.02, 2 * Math.max(...edges.filter((e) => e > 0)));
  const mm = (x) => +(x * 1000).toFixed(1);
  if (Math.abs(dy) > cap) return { dy: 0, problem: { severity: 'info', code: 'settle', cost: 0, msg: `settings.settle: the lowest point ('${at}', y = ${+lo.toFixed(4)}) is ${mm(Math.abs(dy))} mm ${dy > 0 ? 'under' : 'over'} the ground (y = ${y0}), more than settle corrects (${mm(cap)} mm = meshing error, 2 voxels or 2 cm): not moved. Move the model or its ground cut instead.` } };
  if (dy === 0) return { dy: 0 };
  const done = new Set();
  for (const p of parts) {
    const P = p.positions;
    if (!done.has(P)) { done.add(P); for (let i = 1; i < P.length; i += 3) P[i] += dy; }
  }
  // the SDF the mesh came from, moved with it (shared shape lists are wrapped once)
  const moved = new Map();
  const at3 = (q) => [q[0], q[1] - dy, q[2]];
  const shapes = (list) => {
    if (!list) return list;
    if (!moved.has(list)) moved.set(list, list.map((s) => liftShape(s, dy)));
    return moved.get(list);
  };
  for (const p of parts) {
    if (p.field) { const f = p.field; p.field = (q) => f(at3(q)); }
    if (p.sdfShapes) p.sdfShapes = shapes(p.sdfShapes);
    if (p.sdf) { const sh = p.sdf.shell; p.sdf = { ...p.sdf, shapes: shapes(p.sdf.shapes), shell: sh && liftShell(sh, dy) }; }
  }
  // the bones stayed, so every part now sits dy off its bone: a clip that scales a rigid part by s carries it (s - 1) * dy
  // further off (x40 on a 5 mm settle = 20 cm). Name the parts where that drift shows.
  const big = (c, n) => Math.max(0, ...[c?.scales?.[n], c?.layerOn?.scales?.[n]].flatMap((k) => (Array.isArray(k) ? k : [])).flatMap((k) => [k?.[1]].flat()).filter(Number.isFinite));
  const drift = [];
  for (const p of parts) {
    if (!p.rigid || drift.some((d) => d.part === p.name)) continue;
    for (const c of state.clips || []) { const sc = big(c, p.rigid), off = (sc - 1) * Math.abs(dy); if (off > 0.003) { drift.push({ part: p.name, bone: p.rigid, clip: c.name, sc, off }); break; } }
  }
  if (drift.length) return { dy, problem: { severity: 'warn', code: 'settle-drift', cost: 0, msg: `settings.settle moved the mesh ${dy > 0 ? 'up' : 'down'} ${mm(Math.abs(dy))} mm but not the bones, and ${drift.length} rigid part${drift.length > 1 ? 's are' : ' is'} scaled up by a clip, which carries that offset further off the bone: ${drift.slice(0, 6).map((d) => `'${d.part}' (bone '${d.bone}', x${+d.sc.toFixed(1)} in '${d.clip}': ${mm(d.off)} mm off)`).join(', ')}. Drop settings.settle and move the model itself ${mm(Math.abs(dy))} mm ${dy > 0 ? 'up' : 'down'} in its ops (bones, shapes and solids together, so the parts stay on their bones), or scale those parts less.` } };
  return { dy };
}

// Remove small disconnected islands (< 2% of the mesh and < 64 verts): specks left where flesh is thinner than
// the voxel. Returns compacted arrays plus each dropped island's centre.
export function dropDebris(positions, indices) {
  const n = positions.length / 3, par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const f = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < indices.length; t += 3) {
    const a = f(indices[t]), b = f(indices[t + 1]), c = f(indices[t + 2]);
    par[b] = a; par[f(c)] = a;
  }
  const size = new Map();
  for (let i = 0; i < n; i++) { const r = f(i); size.set(r, (size.get(r) || 0) + 1); }
  if (size.size < 2) return { positions, indices, dropped: [], droppedVerts: 0 };
  const lim = Math.min(64, n * 0.02);
  const drop = new Set([...size].filter(([, c]) => c < lim).map(([r]) => r));
  if (!drop.size) return { positions, indices, dropped: [], droppedVerts: 0 };
  const remap = new Int32Array(n).fill(-1), cent = new Map(), box = new Map();
  let k = 0;
  for (let i = 0; i < n; i++) {
    const r = f(i);
    if (drop.has(r)) {
      const c = cent.get(r) || [0, 0, 0, 0];
      c[0] += positions[i * 3]; c[1] += positions[i * 3 + 1]; c[2] += positions[i * 3 + 2]; c[3]++;
      cent.set(r, c);
      const b = box.get(r) || [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let q = 0; q < 3; q++) { b[q] = Math.min(b[q], positions[i * 3 + q]); b[q + 3] = Math.max(b[q + 3], positions[i * 3 + q]); }
      box.set(r, b);
    } else remap[i] = k++;
  }
  const P = new Float32Array(k * 3);
  for (let i = 0; i < n; i++) if (remap[i] >= 0) P.set(positions.subarray(i * 3, i * 3 + 3), remap[i] * 3);
  const I = [];
  for (let t = 0; t < indices.length; t += 3) if (remap[indices[t]] >= 0) I.push(remap[indices[t]], remap[indices[t + 1]], remap[indices[t + 2]]);
  const dropped = [...cent.values()].map((c) => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]);
  // each fragment: centre, size (its longest box side) and vertex count, for the build warning
  const frags = [...cent].map(([r, c]) => { const b = box.get(r); return { at: [c[0] / c[3], c[1] / c[3], c[2] / c[3]], size: Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]), thick: Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]), verts: c[3] }; });
  return { positions: P, indices: Uint32Array.from(I), dropped, frags, droppedVerts: n - k };
}

const rmm = (x) => Math.round(x * 1000) / 1000; // (metres to the millimetre)
// "1.2 cm" / "8 mm"
const cmText = (m) => (m >= 0.01 ? `${+(m * 100).toPrecision(2)} cm` : `${Math.max(0.1, +(m * 1000).toPrecision(2))} mm`);
// The dropped-fragments list for the build warning: where each is, how big, and the bone nearest it (biggest first).
export function fragsText(frags, bones, max = 5) {
  const top = [...frags].sort((a, b) => b.verts - a.verts).slice(0, max);
  return top.map((x) => `[${x.at.map(rmm).join(', ')}]${bones.length ? ` near '${bones[nearestBone(x.at, bones)].name}'` : ''} (${cmText(x.size)}, ${x.verts} verts)`).join('; ') + (frags.length > max ? `; +${frags.length - max} more` : '');
}
// "N vertices had no weight": where they are, the bone they fell back to, and their biggest heat weight (under minWeight)
export function unweightedMsg(part, packed, dense, target, bones, minWeight = 0.01) {
  const B = bones.length, at = packed.unweightedAt || [];
  const rows = at.slice(0, 4).map((i) => {
    const p = [0, 1, 2].map((q) => rmm(part.positions[i * 3 + q]));
    let bw = 0, bb = -1;
    for (let b = 0; b < B; b++) if (dense[i * B + b] > bw) { bw = dense[i * B + b]; bb = b; }
    const fb = target?.[i] >= 0 ? bones[target[i]].name : bones[0]?.name;
    return `[${p.join(', ')}] -> '${fb}'${bb >= 0 ? ` (its biggest heat weight ${+bw.toPrecision(2)} on '${bones[bb].name}', under minWeight ${minWeight})` : ' (no heat weight at all)'}`;
  });
  const first = at.length ? { p: [0, 1, 2].map((q) => rmm(part.positions[at[0] * 3 + q])), b: target?.[at[0]] >= 0 ? bones[target[at[0]]].name : bones[0]?.name } : null;
  return `${part.name}: ${packed.unweighted} vertices had no weight (fell back to nearest bone)${rows.length ? `: ${rows.join('; ')}${packed.unweighted > rows.length ? `; +${packed.unweighted - rows.length} more` : ''}` : ''}.${first ? ` Often a cap buried inside another part; give them weight with weight_edit {mode:'add', bone:'${first.b}', center:[${first.p.join(', ')}], radius: 0.015}, or move the flesh out of the other part` : ''}`;
}

function nearestBone(p, bones) {
  let best = 0, bd = Infinity;
  // (never an effect bone: a drop or a spore next to the flesh must not pick up a body shape)
  bones.forEach((b, j) => { if ((b.fx || b.noSkin) && bones.some((x) => !x.fx && !x.noSkin)) return; const d = dist(p, segClosest(p, b.head, b.tail)[1]); if (d < bd) { bd = d; best = j; } });
  return best;
}

export function vertexNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
    const e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const f = cross(e1, e2);
    for (const v of [a, b, c]) { n[v] += f[0]; n[v + 1] += f[1]; n[v + 2] += f[2]; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = hyp3(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

function mat4FromQuatPos(q, t) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    t[0], t[1], t[2], 1,
  ];
}
// Rotation taking +Z to direction d.
function quatZTo(d) {
  const v = norm(d), z = [0, 0, 1];
  const c = v[2];
  if (c > 0.999999) return [0, 0, 0, 1];
  if (c < -0.999999) return [1, 0, 0, 0];
  const ax = norm(cross(z, v)), h = Math.acos(c) / 2, s = Math.sin(h);
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(h)];
}

// a 2D outline with every corner chamfered (cut at `c` along both edges) - exact, no offset rounding
function chamferPoly(pts, c) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const v = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = hyp2(a[0] - v[0], a[1] - v[1]), lb = hyp2(b[0] - v[0], b[1] - v[1]), k = Math.min(c, la * 0.45, lb * 0.45);
    out.push([v[0] + ((a[0] - v[0]) * k) / la, v[1] + ((a[1] - v[1]) * k) / la], [v[0] + ((b[0] - v[0]) * k) / lb, v[1] + ((b[1] - v[1]) * k) / lb]);
  }
  return out;
}
// a 2D outline with its OWN chamfer or round at each corner (sizes[i], 0 = sharp): an extrude's per-corner list, a
// box's edges filter. A chamfer cuts as chamferPoly does; a round is a circular fillet tangent to both edges (convex or
// concave), `seg` points per full circle, its radius shrunk where an edge is too short to hold it.
function cornerPoly(pts, sizes, round, seg) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const v = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], c = sizes[i] || 0;
    if (!(c > 0)) { out.push(v); continue; }
    const la = hyp2(a[0] - v[0], a[1] - v[1]), lb = hyp2(b[0] - v[0], b[1] - v[1]);
    const ua = [(a[0] - v[0]) / la, (a[1] - v[1]) / la], ub = [(b[0] - v[0]) / lb, (b[1] - v[1]) / lb];
    if (!round) { const k = Math.min(c, la * 0.45, lb * 0.45); out.push([v[0] + ua[0] * k, v[1] + ua[1] * k], [v[0] + ub[0] * k, v[1] + ub[1] * k]); continue; }
    const ang = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))), half = ang / 2;
    if (ang < 1e-3 || ang > Math.PI - 1e-3) { out.push(v); continue; } // no corner (straight) or a spike
    let d = c / Math.tan(half), r = c;
    const dmax = Math.min(la, lb) * 0.45;
    if (d > dmax) { d = dmax; r = d * Math.tan(half); }
    const bl = hyp2(ua[0] + ub[0], ua[1] + ub[1]), bis = [(ua[0] + ub[0]) / bl, (ua[1] + ub[1]) / bl], h = r / Math.sin(half);
    const cen = [v[0] + bis[0] * h, v[1] + bis[1] * h], p1 = [v[0] + ua[0] * d, v[1] + ua[1] * d], p2 = [v[0] + ub[0] * d, v[1] + ub[1] * d];
    const a1 = Math.atan2(p1[1] - cen[1], p1[0] - cen[0]);
    let da = Math.atan2(p2[1] - cen[1], p2[0] - cen[0]) - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil((seg * Math.abs(da)) / (2 * Math.PI)));
    for (let j = 0; j <= steps; j++) out.push([cen[0] + r * Math.cos(a1 + (da * j) / steps), cen[1] + r * Math.sin(a1 + (da * j) / steps)]);
  }
  return out;
}
const rectPoly = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
// outline -> CrossSection with optional chamfer / round on every corner (convex and concave)
function section(W, pts, { chamfer = 0, round = 0, seg = 16 } = {}, keep) {
  let cs = keep(W.CrossSection.ofPolygons([chamfer ? chamferPoly(pts, chamfer) : pts], 'NonZero'));
  if (round) cs = keep(keep(keep(cs.offset(round, 'Round', 2, seg)).offset(-2 * round, 'Round', 2, seg)).offset(round, 'Round', 2, seg));
  return cs;
}
const ROT_Z_TO_X = [0, Math.SQRT1_2, 0, Math.SQRT1_2], ROT_Z_TO_Y = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

// World placement of every bone in a named pose (add_pose), for solids authored in that pose. Cached per build.
export function poseWorlds(state, bones) {
  const cache = new Map();
  return (name) => {
    if (cache.has(name)) return cache.get(name);
    const d = state.poses?.[name];
    if (!d) throw new Error(`unknown pose '${name}'`);
    let w;
    if (d.clip != null) {
      const c = state.clips.find((x) => x.name === d.clip);
      if (!c) throw new Error(`pose '${name}': no clip '${d.clip}'`);
      const { fn, duration } = clipSampler(c, bones);
      w = worldPose(bones, fn(d.t ?? duration));
    } else w = worldPose(bones, { rot: d.joints || {}, offs: d.moves || null, root: d.root || [0, 0, 0], solve: d.ik ? true : 'pistons' });
    cache.set(name, w);
    return w;
  };
}

function solidManifold(W, node, byName, trash, poseOf, log = null, looks = null) {
  const keep = (m) => { trash.push(m); return m; };
  if (node.prim) {
    const p = node.prim, seg = Math.max(3, Math.round(p.segments || 16));
    // authored in a pose: joint refs mean where those joints are in that pose
    const world = p.pose != null ? poseOf(p.pose) : null;
    const carried = (ref) => {
      const r = parseRef(ref), b = byName.get(r?.bone);
      if (!b) throw new Error(`unknown bone in ref '${ref}'`);
      const w = world.get(b.name);
      return add(w.p, quatRotate(w.q, sub(lerp(b.head, b.tail, r.t), b.head)));
    };
    const R = (pt) => {
      if (!world || Array.isArray(pt)) return resolvePoint(byName, pt);
      return typeof pt === 'string' ? carried(pt) : add(R(pt.at), pt.offset || [0, 0, 0]);
    };
    let m;
    if (p.kind === 'box' && (p.chamfer || p.round) && p.edges != null) {
      // only the edges named (top / bottom / vertical, in the box's frame): each axis's outline bevels only the corners
      // that are such edges, then the three extrusions are intersected as below
      const ed = new Set([].concat(p.edges)), c = p.chamfer || p.round, [sx, sy, sz] = p.size;
      const tb = [ed.has('bottom') ? c : 0, ed.has('bottom') ? c : 0, ed.has('top') ? c : 0, ed.has('top') ? c : 0], vt = ed.has('vertical') ? [c, c, c, c] : [0, 0, 0, 0];
      const cs = (pts, sizes) => keep(W.CrossSection.ofPolygons([cornerPoly(pts, sizes, !!p.round, seg)], 'NonZero'));
      const a = keep(cs(rectPoly(sx, sy), tb).extrude(sz, 0, 0, [1, 1], true));
      const b = keep(keep(cs(rectPoly(sz, sy), tb).extrude(sx, 0, 0, [1, 1], true)).transform(mat4FromQuatPos(ROT_Z_TO_X, [0, 0, 0])));
      const cc = keep(keep(cs(rectPoly(sx, sz), vt).extrude(sy, 0, 0, [1, 1], true)).transform(mat4FromQuatPos(ROT_Z_TO_Y, [0, 0, 0])));
      m = keep(keep(a.intersect(b)).intersect(cc));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else if (p.kind === 'extrude' && (Array.isArray(p.chamfer) || Array.isArray(p.round))) {
      // a chamfer or round per corner of the outline (0 = sharp)
      const t = p.taper ?? 1, sizes = Array.isArray(p.round) ? p.round : p.chamfer;
      m = keep(keep(W.CrossSection.ofPolygons([cornerPoly(p.profile, sizes, Array.isArray(p.round), seg)], 'NonZero')).extrude(p.depth, 0, 0, [t, t], true));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else if (p.kind === 'helix') { // a coil of round wire round from -> to (core/marks.js helixMesh), meshed directly
      const a = R(p.from), b = R(p.to), L = dist(a, b), turns = p.turns ?? L / p.pitch;
      const g = helixMesh(p.radius, p.thickness, L, turns, Math.max(6, seg), p.tubeSegments ? Math.max(3, Math.round(p.tubeSegments)) : 8);
      m = keep(new W.Manifold(new W.Mesh({ numProp: 3, vertProperties: g.vertProperties, triVerts: g.triVerts })));
      m = keep(m.transform(mat4FromQuatPos(quatZTo(sub(b, a)), a)));
    } else if (p.kind === 'box' && (p.chamfer || p.round)) {
      // every edge bevelled: the intersection of three extrusions of the bevelled face outlines (one per axis)
      const [sx, sy, sz] = p.size, o = { chamfer: p.chamfer || 0, round: p.round || 0, seg };
      const a = keep(section(W, rectPoly(sx, sy), o, keep).extrude(sz, 0, 0, [1, 1], true));
      const b = keep(keep(section(W, rectPoly(sz, sy), o, keep).extrude(sx, 0, 0, [1, 1], true)).transform(mat4FromQuatPos(ROT_Z_TO_X, [0, 0, 0])));
      const c = keep(keep(section(W, rectPoly(sx, sz), o, keep).extrude(sy, 0, 0, [1, 1], true)).transform(mat4FromQuatPos(ROT_Z_TO_Y, [0, 0, 0])));
      m = keep(keep(a.intersect(b)).intersect(c));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else if (p.kind === 'box') {
      m = keep(W.Manifold.cube(p.size, true));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else if (p.kind === 'extrude') {
      const t = p.taper ?? 1;
      m = keep(section(W, p.profile, { chamfer: p.chamfer || 0, round: p.round || 0, seg }, keep).extrude(p.depth, 0, 0, [t, t], true));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else if (p.kind === 'text') { // stroke-font lettering in the local XY plane, face +Z, extruded centred
      const { polys } = textPolygons(p.text, { height: p.height, weight: p.weight, spacing: p.spacing, align: p.align, chamfer: p.chamfer !== false });
      m = keep(keep(W.CrossSection.ofPolygons(polys, 'Positive')).extrude(p.depth, 0, 0, [1, 1], true));
      const q = p.rotation ? quatFromEuler(p.rotation) : textQuat(facingVec(p.facing || 'z'));
      m = keep(m.transform(mat4FromQuatPos(q, R(p.center))));
    } else if (p.kind === 'revolve') {
      // profile [radius, height] -> revolved round local Z (manifold: the section's Y becomes Z), then Z -> from->to
      const a = R(p.from), b = R(p.to);
      m = keep(keep(W.CrossSection.ofPolygons([p.profile], 'NonZero')).revolve(seg, p.degrees || 360));
      m = keep(m.transform(mat4FromQuatPos(quatZTo(sub(b, a)), a)));
    } else if (p.kind === 'tube') { // one skin along a curve (core/tube.js), meshed directly
      const g = tubeMesh({ ...p, points: p.points.map(R) }, p._skinned); if (looks) looks.tube = g;
      m = keep(new W.Manifold(new W.Mesh({ numProp: 3, vertProperties: g.vertProperties, triVerts: g.triVerts })));
    } else if (p.kind === 'hull') {
      // ring hulls (sections across an axis, core/facet.js) plus any authored points
      const own = (p.points || []).map(R), pts = p.sections ? [...own, ...ringHullPoints(p, R)] : own;
      if (p.radius) { const balls = pts.map((q) => keep(keep(W.Manifold.sphere(p.radius, seg)).translate(q))); m = keep(W.Manifold.hull(balls)); }
      else {
        m = keep(W.Manifold.hull(pts));
        // a convex hull silently swallows points that make the outline concave: say which (authored outlines only)
        if (log && own.length && own.length <= 16) { const g = m.getMesh(), gone = hullDropped(own, g.vertProperties, g.numProp, g.triVerts); if (gone.length) log.push({ points: gone.map((x) => `#${x.i} ${JSON.stringify(p.points[x.i])} (${+(x.depth * 100).toFixed(1)} cm inside)`) }); }
        // a ring that ends up inside the hull (a waist, an inner ring) costs nothing but makes the count lower than asked
        // (and how far the hull stands off the rings it swallowed: a waist 4 cm deep filled in is not the shape asked for)
        if (log && p.sections) { const g = m.getMesh(), want = ringHullCount(p), got = g.vertProperties.length / g.numProp; if (got < want) { const ring = pts.slice(own.length), gone = hullDropped(ring, g.vertProperties, g.numProp, g.triVerts, 0); let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const q of ring) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); } log.push({ rings: true, want, got, depth: Math.max(0, ...gone.map((x) => x.depth)), size: hyp3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) }); } }
      }
    } else if (p.kind === 'torus') { // a circle of radius thickness at distance radius, spun round Z; then Z -> Y (flat in XZ)
      // tubeSegments: points round the tube on their own (a thin ripple ring needs 5-6, not the ring's count)
      const ts = p.tubeSegments ? Math.max(3, Math.round(p.tubeSegments)) : seg;
      const ring = []; for (let i = 0; i < ts; i++) { const a = (2 * Math.PI * i) / ts; ring.push([p.radius + p.thickness * Math.cos(a), p.thickness * Math.sin(a)]); }
      m = keep(keep(W.CrossSection.ofPolygons([ring], 'NonZero')).revolve(Math.max(3, Math.round((p.segments || 16) * 1.5)), p.degrees || 360));
      m = keep(m.transform(mat4FromQuatPos(quatMul(quatFromEuler(p.rotation || [0, 0, 0]), quatZTo([0, 1, 0])), R(p.center))));
    } else if (p.kind === 'sphere') {
      m = keep(W.Manifold.sphere(p.radius, seg));
      m = keep(m.transform(mat4FromQuatPos(quatFromEuler(p.rotation || [0, 0, 0]), R(p.center))));
    } else {
      const a = R(p.from), b = R(p.to), h = dist(a, b);
      const r2 = p.kind === 'cone' ? (p.tipRadius || 0) : (p.tipRadius || p.radius);
      m = keep(W.Manifold.cylinder(h, p.radius, r2, seg, false));
      m = keep(m.transform(mat4FromQuatPos(quatZTo(sub(b, a)), a)));
    }
    if (p.pattern) { // copies in a row or round an axis, unioned
      const q = p.pattern, copies = [m];
      for (let i = 1; i < q.count; i++) {
        if (q.step) copies.push(keep(m.translate(q.step.map((v) => v * i))));
        else {
          const ax = typeof q.axis === 'string' ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[q.axis] : norm(q.axis), c = q.center != null ? R(q.center) : [0, 0, 0];
          const ang = ((q.degrees ?? 360) * i) / (q.degrees != null && q.degrees < 360 ? q.count - 1 : q.count), h = (ang * Math.PI) / 360, s = Math.sin(h);
          const moved = keep(keep(m.translate(c.map((v) => -v))).transform(mat4FromQuatPos([ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(h)], c)));
          copies.push(moved);
        }
      }
      if (copies.length > 1) m = keep(W.Manifold.union(copies)); // (count 1: the one solid)
    }
    if (world) { // back from the pose to the bind pose, on the bone that will carry it
      const b = byName.get(p.poseBone), w = world.get(p.poseBone), iq = quatInv(w.q);
      m = keep(m.transform(mat4FromQuatPos(iq, add(b.head, quatRotate(iq, w.p.map((v) => -v))))));
    }
    // (boolean paint 'tool': its faces are told apart in the result by this id)
    if (looks && p.look) { m = keep(m.asOriginal()); looks.set(m.originalID(), p.look); }
    return m;
  }
  const op = Object.keys(node)[0];
  const [A, B] = node[op].map((c) => solidManifold(W, c, byName, trash, poseOf, log, looks));
  return keep(op === 'union' ? A.add(B) : op === 'subtract' ? A.subtract(B) : A.intersect(B));
}

// Faces that came from a painted tool (looks: source id -> {color, material...}) get that look. A vertex shared with
// faces of another look is doubled, so the colour ends at the cut's edge.
function paintCuts(data, indices, mesh, looks, resolve) {
  const widths = { positions: 3, colors: 3, pbr: 2, emis: 3, mats: 1 }, cache = new Map(), made = new Map(), src = [], out = new Uint32Array(indices.length);
  let run = 0;
  for (let t = 0; t < indices.length; t += 3) {
    while (run + 1 < mesh.runOriginalID.length && t >= mesh.runIndex[run + 1]) run++;
    const id = mesh.runOriginalID[run], look = looks.has(id) ? id : null;
    for (let k = 0; k < 3; k++) {
      const v = indices[t + k], key = `${v}:${look}`;
      if (!made.has(key)) { made.set(key, src.length); src.push([v, look]); }
      out[t + k] = made.get(key);
    }
  }
  const next = {};
  for (const [name, w] of Object.entries(widths)) {
    next[name] = new data[name].constructor(src.length * w);
    src.forEach(([v, look], i) => {
      let own = null;
      if (look != null && name !== 'positions') { if (!cache.has(look)) cache.set(look, resolve(looks.get(look))); own = cache.get(look)[name]; }
      for (let c = 0; c < w; c++) next[name][i * w + c] = own ? own[c] : data[name][v * w + c];
    });
  }
  return { data: next, indices: out };
}

// anyRigid (settings.mergeByMaterial): flesh groups and marks that ride one bone (p.rigid) join that bone's solids
function mergeByBone(parts, anyRigid = false) {
  const groups = new Map(), keep = [];
  const boneOf = (p) => (p.morphs?.length ? null : p.kind === 'solid' ? p.bone : anyRigid && p.rigid && p.rigid !== 'segmented' && p.joints ? p.rigid : null);
  for (const p of parts) {
    const bone = boneOf(p);
    if (!bone) { keep.push(p); continue; }
    if (!groups.has(bone)) groups.set(bone, []);
    groups.get(bone).push(p);
  }
  const attrs = { positions: 3, normals: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1 };
  const merged = [];
  for (const [bone, list] of groups) {
    // pieces: where each solid sits in the merged arrays, so LODs simplify (or drop) each closed solid on its own
    // instead of edge-collapsing across overlapping shells
    if (list.length === 1) { merged.push({ ...list[0], name: bone, pieces: [{ name: list[0].name, v0: 0, nv: list[0].positions.length / 3, i0: 0, ni: list[0].indices.length, ...(anyRigid ? { kind: list[0].kind } : {}) }] }); continue; }
    const nv = list.reduce((a, p) => a + p.positions.length / 3, 0), ni = list.reduce((a, p) => a + p.indices.length, 0);
    const allSolid = list.every((p) => p.kind === 'solid');
    const o = { name: bone, kind: allSolid ? 'solid' : 'flesh', bone, rigid: bone, indices: new Uint32Array(ni), merged: list.length, pieces: [] };
    // (an attribute only some parts carry is zero-filled for the rest: a flesh group's joints are on its bone at
    // weight 1 like a solid's, so every vertex keeps riding the bone)
    for (const [k, w] of Object.entries(attrs)) { const src = list.find((p) => p[k]); if (src) o[k] = new src[k].constructor(nv * w); }
    let v = 0, i = 0;
    for (const p of list) {
      const n = p.positions.length / 3;
      for (const [k, w] of Object.entries(attrs)) if (o[k] && p[k]) o[k].set(p[k], v * w);
      for (let t = 0; t < p.indices.length; t++) o.indices[i + t] = p.indices[t] + v;
      o.pieces.push({ name: p.name, v0: v, nv: n, i0: i, ni: p.indices.length, ...(anyRigid ? { kind: p.kind } : {}) });
      v += n; i += p.indices.length;
    }
    merged.push(o);
  }
  return [...keep, ...merged];
}

function unweld(part) {
  const { indices } = part, n = indices.length;
  const out = { ...part, indices: new Uint32Array(n) };
  // a skinned solid's dense weights are per WELDED vertex: keep that mesh, so check can simulate a weight_edit on it
  if (part.dense) out.welded = { positions: part.positions, indices: part.indices };
  const attrs = { positions: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1 };
  for (const [k, w] of Object.entries(attrs)) {
    if (!part[k]) continue;
    const src = part[k], dst = new src.constructor(n * w);
    for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) dst[i * w + c] = src[indices[i] * w + c];
    out[k] = dst;
  }
  for (let i = 0; i < n; i++) out.indices[i] = i;
  // flat normals
  const p = out.positions, nn = new Float32Array(n * 3);
  for (let t = 0; t < n; t += 3) {
    const e1 = [p[(t + 1) * 3] - p[t * 3], p[(t + 1) * 3 + 1] - p[t * 3 + 1], p[(t + 1) * 3 + 2] - p[t * 3 + 2]];
    const e2 = [p[(t + 2) * 3] - p[t * 3], p[(t + 2) * 3 + 1] - p[t * 3 + 1], p[(t + 2) * 3 + 2] - p[t * 3 + 2]];
    const f = norm(cross(e1, e2));
    for (let k = 0; k < 3; k++) nn.set(f, (t + k) * 3);
  }
  out.normals = nn;
  return out;
}

// (partName: the part being weighted, for weight_edit parts:[...]; box:[x,y,z] = a box region of that full size around
// center; falloff:'hard' = the full amount everywhere inside)
const wePat = new Map();
const partMatch = (pats, name) => pats.some((s) => { let re = wePat.get(s); if (!re) wePat.set(s, (re = new RegExp('^' + String(s).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'))); return re.test(name); });
export function applyWeightEdits(state, W, pos, n, B, nb, byName, index, partName = null) {
  for (const e of state.weightEdits) {
    if (e.mode === 'release') continue; // (taken out of the candidates before heat weights: rig bone.noSkin)
    if (e.parts && partName != null && !partMatch(e.parts, partName)) continue;
    const c = resolvePoint(byName, e.center), r = e.radius, hard = e.falloff === 'hard';
    const hx = e.box ? e.box[0] / 2 : 0, hy = e.box ? e.box[1] / 2 : 0, hz = e.box ? e.box[2] / 2 : 0;
    const f = new Float32Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      // (u: 0 at the centre, 1 at the region's edge; a box uses the largest of its three axis fractions)
      const d = e.box ? Math.max(Math.abs(pos[i * 3] - c[0]) / hx, Math.abs(pos[i * 3 + 1] - c[1]) / hy, Math.abs(pos[i * 3 + 2] - c[2]) / hz)
        : hyp3(pos[i * 3] - c[0], pos[i * 3 + 1] - c[1], pos[i * 3 + 2] - c[2]) / r;
      if (d < 1) { const u = 1 - d * d; f[i] = hard ? e.amount : u * u * e.amount; any = true; }
    }
    if (!any) continue;
    if (e.mode === 'smooth') { smoothWeights(W, n, B, nb, 6, f, 1); continue; }
    const j = index.get(e.bone);
    for (let i = 0; i < n; i++) {
      if (!f[i]) continue;
      let s = 0;
      for (let b = 0; b < B; b++) s += W[i * B + b];
      if (s > 0) for (let b = 0; b < B; b++) W[i * B + b] /= s;
      if (e.mode === 'add') {
        for (let b = 0; b < B; b++) W[i * B + b] *= 1 - f[i];
        W[i * B + j] += f[i];
      } else {
        W[i * B + j] *= 1 - f[i];
      }
    }
  }
}

// settings.chainRings (default 2, 0 = off): a curved loft through a chain's joints (via + bones, a neck or a tail) is
// smooth, so the simplifier lays long triangles along it, and a long triangle cannot bend at a joint (the bent neck
// creased where a loft per bone, lumpy as it was, kept rings at every joint). After simplifying, split every edge along
// such a loft that spans more than 1/chainRings of its shortest bone's length along the curve, until none does, and
// put each new vertex back on the surface (a few Newton steps on the group's field).
function chainRefine(W, m, shapes, bones, field, edge, rings) {
  const chains = shapes.filter((s) => s.mode === 'add' && s._loft?.curved && s.boneList?.length >= 2).map((s) => {
    // each bone's stretch of the curve [lo, hi]: an edge there may span at most (hi - lo) / rings along it
    const ax = s._loft.axial, R = s.boneList.map((j) => { const a = ax(bones[j].head), b = ax(bones[j].tail); return [Math.min(a, b), Math.max(a, b)]; }).filter(([a, b]) => b - a > 1e-4).sort((x, y) => x[0] - y[0]);
    const step = (v) => { const q = R.find(([, b]) => v <= b) || R.at(-1); return Math.max((q[1] - q[0]) / rings, edge * 0.75); };
    return { f: s.f, ax, L: s._loft.L, step, ok: R.length > 0 };
  }).filter((c) => c.ok);
  if (!chains.length) return { m, added: 0 };
  const mesh = m.getMesh(), np = mesh.numProp, V = Array.from(mesh.vertProperties), T = Array.from(mesh.triVerts);
  const near = edge * 3, h = edge * 0.5, info = [];
  const at = (i) => [V[i * np], V[i * np + 1], V[i * np + 2]];
  const inf = (i) => {
    if (info[i] !== undefined) return info[i];
    const p = at(i);
    for (let k = 0; k < chains.length; k++) if (chains[k].f(p) < near) { const a = chains[k].ax(p); if (a > -0.05 * chains[k].L && a < 1.05 * chains[k].L) return (info[i] = [k, a]); }
    return (info[i] = null);
  };
  const onSurface = (q) => {
    for (let it = 0; it < 4; it++) {
      const d = field(q); if (Math.abs(d) < edge * 0.01) break;
      const g = [0, 1, 2].map((k) => { const a = [...q], b = [...q]; a[k] += h; b[k] -= h; return (field(a) - field(b)) / (2 * h); }), g2 = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
      if (g2 < 1e-12) break;
      for (let k = 0; k < 3; k++) q[k] -= (g[k] * d) / g2;
    }
    return q;
  };
  let added = 0;
  for (let pass = 0; pass < 12; pass++) {
    const nT = T.length / 3, K = V.length / np + 1, emap = new Map();
    for (let t = 0; t < nT; t++) for (let e = 0; e < 3; e++) { const a = T[t * 3 + e], b = T[t * 3 + ((e + 1) % 3)], key = a < b ? a * K + b : b * K + a; const l = emap.get(key); if (l) l.push(t); else emap.set(key, [t]); }
    const cand = [];
    for (const [key, ts] of emap) {
      if (ts.length !== 2) continue;
      const a = Math.floor(key / K), b = key % K, ia = inf(a), ib = inf(b);
      if (!ia || !ib || ia[0] !== ib[0]) continue;
      const d = Math.abs(ia[1] - ib[1]);
      if (d > chains[ia[0]].step((ia[1] + ib[1]) / 2)) cand.push([d, a, b, ts]);
    }
    if (!cand.length) break;
    cand.sort((x, y) => y[0] - x[0]);
    const touched = new Uint8Array(nT);
    for (const [, a, b, ts] of cand) {
      if (touched[ts[0]] || touched[ts[1]]) continue;
      const mid = V.length / np;
      for (let k = 0; k < np; k++) V.push((V[a * np + k] + V[b * np + k]) / 2);
      const q = onSurface(at(mid)); V[mid * np] = q[0]; V[mid * np + 1] = q[1]; V[mid * np + 2] = q[2];
      for (const t of ts) {
        let e = 0;
        for (; e < 3; e++) { const x = T[t * 3 + e], y = T[t * 3 + ((e + 1) % 3)]; if ((x === a && y === b) || (x === b && y === a)) break; }
        const x = T[t * 3 + e], y = T[t * 3 + ((e + 1) % 3)], z = T[t * 3 + ((e + 2) % 3)];
        T[t * 3] = x; T[t * 3 + 1] = mid; T[t * 3 + 2] = z; T.push(mid, y, z); touched[t] = 1;
      }
      added++;
    }
  }
  if (!added) return { m, added: 0 };
  try { return { m: new W.Manifold(new W.Mesh({ numProp: np, vertProperties: new Float32Array(V), triVerts: new Uint32Array(T) })), added }; }
  catch (err) { return { m, added: 0, err: err.message }; }
}

// Raw voxel mesh per flesh group, kept for the life of this process: an edit that leaves a group's shapes, voxel size
// and sampling grid alone (a new clip, a colour, a change to another group) skips that group's levelSet, which is most
// of a build. Keyed on the geometry of the resolved shapes only (not bones, colours or functions). The Manifold itself is
// kept (a getMesh round trip would drop it to float32 and simplify differently); a translate by zero is a cheap,
// exact, reference-counted copy that the build may delete. RF_NOMESHCACHE=1 turns it off.
const MESH_CACHE = new Map(); let meshCacheTris = 0;
const MESH_CACHE_TRIS = 4e6;
const MESH_KEY_SKIP = new Set(['boneIdx', 'boneList', '_loft', 'rgb', 'color']);
function meshKey(shapes, bounds, edge) {
  return createHash('md5').update(JSON.stringify([edge, bounds, shapes], (k, v) => (MESH_KEY_SKIP.has(k) ? undefined : v))).digest('hex');
}
function meshCacheGet(key) {
  const e = MESH_CACHE.get(key); if (!e) return null;
  MESH_CACHE.delete(key); MESH_CACHE.set(key, e); // most recent last
  return e.m.translate([0, 0, 0]);
}
function meshCachePut(key, m) {
  const tris = m.numTri();
  if (tris > MESH_CACHE_TRIS / 2) return;
  MESH_CACHE.set(key, { m: m.translate([0, 0, 0]), tris }); meshCacheTris += tris;
  for (const [k, v] of MESH_CACHE) { if (meshCacheTris <= MESH_CACHE_TRIS) break; MESH_CACHE.delete(k); meshCacheTris -= v.tris; v.m.delete(); }
}

export async function build(state0, opts = {}) {
  const state = withoutPerson(state0); // (add_person: its guide shapes are never meshed, its faces come ready made)
  const t0 = Date.now();
  const W = await manifold();
  const { bones, byName, index } = resolveBones(state);
  // opts.onProgress(ev): presentation only (the viewer draws the build as it runs: core/watch.js). Called at each
  // stage with what is ready to draw; with a listener the build also yields to the event loop every ~40 ms so a
  // progress stream goes out while it runs. Nothing handed to it is changed, so the result is the same either way.
  const say = opts.onProgress || null;
  let lastYield = Date.now();
  const tick = async (ev) => {
    if (!say) return;
    try { say(ev); } catch {}
    if (Date.now() - lastYield > 40) { await new Promise((r) => setImmediate(r)); lastYield = Date.now(); }
  };
  await tick({ stage: 'skeleton', bones });
  const warnings = [], notes = [];
  // problems: build findings with their own check code and a fix op where one exists (check.js lists them as they are)
  const problems = [], account = [];
  const r3 = (x) => +Number(x).toPrecision(3);
  if (!bones.length) warnings.push('no skeleton: start with new_skeleton');
  const B = bones.length;
  // character scale
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  // (effect bones - a geyser, falling leaves - are not the character: they would coarsen its voxel size)
  // (nor are the bones that carry the feathers of a wing, core/plumage.js: the arm is)
  const body = bones.some((b) => !b.fx) ? bones.filter((b) => !b.fx && !b.fan) : bones;
  for (const b of body) for (const p of [b.head, b.tail]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  const size = bones.length ? Math.max(...hi.map((h, i) => h - lo[i])) : 1;
  const baseEdge = opts.detail || state.settings.detail || size / 90, edge = baseEdge;
  const parts = [];
  // Distinct surface materials in this build (each vertex's dominant one is an index into this table).
  const matTable = new Map();
  const matIndex = (m) => { let e = matTable.get(m.key); if (!e) matTable.set(m.key, e = { ...m, idx: matTable.size }); return e.idx; };

  // ---- flesh groups
  const groups = new Map(), shapeIdx = new Map(); // (shapeIdx: each resolved shape's place in state.shapes, for progress)
  // settings.style 'faceted' (ultra low poly, core/facet.js): no voxel flesh at all; the shapes are faceted after the
  // solids (below) and paint colours whole faces
  const faceted = state.settings.style === 'faceted';
  const budget = state.settings.budget ?? (faceted ? 600 : null);
  const facetShapes = faceted ? state.shapes.map((s) => { const r = resolveShape(s, byName); r.boneList = (s.bones || []).map((n) => index.get(n)).filter((j) => j != null); return r; }) : null;
  if (!faceted) state.shapes.forEach((s, k) => {
    const g = s.group || 'body';
    if (!groups.has(g)) groups.set(g, []);
    const r = resolveShape(s, byName);
    groups.get(g).push(r); if (say) shapeIdx.set(r, k);
  });
  await tick({ stage: 'shapes', groups, shapeIdx, edge: baseEdge, solids: state.solids.length, marks: (state.marks || []).length, morphs: (state.morphs || []).length });
  let groupNo = 0;
  const fleshTriBudget = state.settings.maxTris;
  // The triangle budget is shared by SURFACE AREA (raw tris x edge^2), not by raw triangle count: a group on a finer
  // groupDetail voxel has many more raw triangles for the same area, and used to take the body's share (goggles
  // 3.8k tris vs the whole goblin body 4.7k; adding thin hoses dropped the body to 3.5k and its check score 90 -> 74).
  let totalRaw = 0;
  const raw = [];
  const edges = {};
  for (const [g, shapes] of groups) {
    // settings.smoothChains (core/chains.js): the SURFACE comes from `geo`, where a capsule-per-bone neck or tail is one
    // curved loft; colour, ownership and skin weights still come from the pieces (`shapes`), as they always did
    const geo = state.settings.smoothChains ? mergeChains(shapes, byName) : shapes;
    if (!shapes.some((s) => s.mode === 'add')) { warnings.push(`group '${g}' has no add shapes`); continue; }
    // settings.groupDetail {group: edge} gives one group its own voxel size: tiny parts (antennae, feeders) in their own
    // group can be fine without making the whole body slow. Every per-group step below uses this group's edge.
    const edge = state.settings.groupDetail?.[g] || baseEdge;
    edges[g] = edge;
    // (a loft with no bone spans several: no owner, so heat weights pick whichever bones it passes; a shell is a modifier)
    for (const s of geo === shapes ? shapes : new Set([...shapes, ...geo])) {
      s.boneList = (s.bones || []).map((n) => index.get(n)).filter((j) => j != null); // candidates for a shape spanning several bones
      s.boneIdx = s.bone && index.has(s.bone) ? index.get(s.bone) : s.boneList.length || s.mode === 'shell' || s.kind === 'loft' ? -1 : B ? nearestBone(s.center || s.from.map((v, k) => (v + s.to[k]) / 2), bones) : -1;
    }
    const field = makeField(geo);
    // Snap the sampling grid to multiples of the voxel edge, so a mirrored model is sampled on a mirrored grid
    // (otherwise L and R differ by a sub-voxel offset and their meshes, weights and check numbers drift apart).
    const sample = (tight) => {
      const b0 = fieldBounds(geo, edge * 2 + 0.02, tight);
      const bounds = { min: b0.min.map((x) => Math.floor(x / edge) * edge), max: b0.max.map((x) => Math.ceil(x / edge) * edge) };
      const vox = bounds.max.reduce((a, x, i) => a * Math.max(1, Math.round((x - bounds.min[i]) / edge)), 1);
      return { b0, bounds, vox, estSec: (vox * shapes.length) / 6e6 };
    };
    // Cost guard: levelSet calls the JS field once per grid point (~6M shape evaluations/s). A crab at detail
    // 0.0012 m sampled ~70M points x 58 shapes and blocked the tool for 7 minutes.
    let { b0, bounds, vox, estSec } = sample(false);
    if (estSec > 120 && shapes.some((s) => s.tight)) ({ b0, bounds, vox, estSec } = sample(true)); // lofts: measure them closely first
    if (estSec > 120 && !opts.slowOk) {
      const ok = edge * Math.cbrt(estSec / 30);
      throw new Error(`settings.detail ${+edge.toPrecision(3)} m is too fine for group '${g}': ${(vox / 1e6).toFixed(1)}M voxels x ${shapes.length} shapes is ~${Math.round(estSec / 60)} min per build. Use detail >= ${+ok.toPrecision(2)} m (~30 s), or move the thin parts to their own group (each group is sampled over its own bounds)`);
    }
    // add_shape {kind:'loft', rigid:true, mesh:'solid'}: a group of such lofts is meshed straight from their sections
    // (rings x segments each, unioned) instead of through voxels: a thin plate keeps its shape at a few dozen triangles
    const why = directReason(geo);
    await tick({ stage: 'mesh', group: g, i: ++groupNo, n: groups.size, voxels: vox, shapes: shapes.length, est: estSec, edge, direct: why === null });
    let m = null, direct = false;
    if (why === null) {
      const ms = shapes.filter((s) => s.mode === 'add').map((s) => { const g2 = loftMesh(s, { segments: s.segments, rings: s.rings }); return new W.Manifold(new W.Mesh({ numProp: 3, vertProperties: g2.vertProperties, triVerts: g2.triVerts })); });
      m = ms.length === 1 ? ms[0] : W.Manifold.union(ms);
      if (ms.length > 1) for (const x of ms) x.delete();
      direct = true;
    } else {
      if (why) problems.push({ severity: 'warn', code: 'mesh-solid', msg: `group '${g}': mesh:'solid' was ignored, because ${why}. A group is meshed directly only when every add shape in it is a rigid loft with mesh:'solid' (no subtract, shell, folds or displace): give such lofts a group of their own.` });
      // (with a listener: count the field calls so the stream can say how far the meshing is; same field, same mesh)
      let calls = 0, next = 1 << 17;
      const gfield = process.env.RF_NOGRID ? field : makeGridField(geo, bounds, edge); // RF_NOGRID=1: the plain per-point field (A/B check)
      const fn = !say ? (p) => -gfield(p) : (p) => {
        if (++calls === next) { next += 1 << 17; try { say({ stage: 'meshing', group: g, f: Math.min(0.99, calls / vox) }); } catch {} }
        return -gfield(p);
      };
      const mk = process.env.RF_NOMESHCACHE ? null : meshKey(geo, bounds, edge);
      m = mk && meshCacheGet(mk);
      if (m) say?.({ stage: 'meshing', group: g, f: 1, cached: true });
      else { m = W.Manifold.levelSet(fn, bounds, edge, 0, -1); if (mk) meshCachePut(mk, m); }
    }
    // add_shell: remember the solid field before the hollowing (inside surface = lining) and the wall thickness
    const si = shapes.findIndex((s) => s.mode === 'shell');
    const shell = si < 0 ? null : { thickness: shapes[si].thickness, pre: makeField(shapes.slice(0, si)), from: shapes.slice(0, si), lining: shapes[si].lining != null ? parseColor(shapes[si].lining) : null,
      mat: shapes[si].liningMaterial ? resolveMaterial(state, { material: shapes[si].liningMaterial, color: shapes[si].lining }, 'flesh', parseColor) : null };
    if (shell && shell.thickness < edge * 1.6) warnings.push(`group '${g}': its shell is ${shell.thickness} m thick but the voxel is ${+edge.toPrecision(3)} m, so the cloth will tear into holes. Set settings.groupDetail {"${g}": ${+(shell.thickness / 2).toPrecision(2)}} or thicken it`);
    const acct = { group: g, edge, rawTris: m.numTri(), rawVolume: m.numTri() ? m.volume() : 0, rawPieces: 0, own: null };
    if (acct.rawTris && opts.account !== false) {
      const rm = m.getMesh(), rnv = rm.vertProperties.length / rm.numProp;
      acct.rawPieces = realPieces(componentSizes(rnv, rm.triVerts), rnv);
      acct.own = rawOwnership(shapes, rm.vertProperties, rm.numProp, edge);
    }
    raw.push({ g, shapes, geo, m, edge, area: direct ? 0 : m.numTri() * edge * edge, shell, acct, field, bounds0: b0, direct });
    if (!direct) totalRaw += m.numTri() * edge * edge;
  }
  // Simplify the finest groups first: a groupDetail group (thin straps, antennae) often can't go below a few hundred
  // triangles without losing what the fine voxel was for, so it keeps what it needs and the coarser groups (the body)
  // share whatever budget is left, by area.
  // settings.groupTris {group: tris} reserves a budget up front for a group that needs more density than its area
  // earns (a face, under a hat, beside a long coat: 1.4k tris by area). Reserved groups are taken out of the share.
  const reserved = state.settings.groupTris || {};
  const paintMiss = [], paintLost = [], loss = [], slivers = [], caps = [], shorts = [];
  let left = fleshTriBudget, areaLeft = totalRaw;
  for (const r of raw) if (reserved[r.g] != null && !r.direct) { left -= reserved[r.g]; areaLeft -= r.area; }
  { // RF-128 a reservation comes off maxTris, so the other groups get less than their share by area: say who and how much
    const res = raw.filter((r) => reserved[r.g] != null && !r.direct), sumRes = res.reduce((a, r) => a + reserved[r.g], 0), free = raw.filter((r) => reserved[r.g] == null && !r.direct);
    const k = areaLeft > 0 && totalRaw > 0 ? Math.max(0, left) / areaLeft / (fleshTriBudget / totalRaw) : 1;
    if (res.length && free.length && k < 0.9) {
      const big = [...free].sort((a, b) => b.area - a.area).slice(0, 4).map((r) => `'${r.g}' ~${Math.round(fleshTriBudget * (r.area / totalRaw))} -> ~${Math.round(Math.max(0, left) * (r.area / areaLeft))}`);
      notes.push(`settings.groupTris reserves ${sumRes} of maxTris ${fleshTriBudget} (${res.map((r) => `${r.g} ${reserved[r.g]}`).join(', ')}): the reservation comes off maxTris, so the other ${free.length} group${free.length > 1 ? 's' : ''} share ${Math.max(0, left)} by area, ${Math.round(k * 100)}% of what they would get without it (${big.join(', ')}${free.length > 4 ? ', ...' : ''}). To keep their share, raise settings.maxTris by ${sumRes} as well`);
    }
  }
  for (const r of [...raw].sort((a, b) => a.edge - b.edge)) {
    const edge = r.edge;
    let m = r.m;
    // (a directly meshed group has the triangles its author asked for: it is not simplified and takes them off the budget)
    if (r.direct) { r.simplified = m; r.simplifyTol = 0; r.budget = m.numTri(); r.acct.budget = m.numTri(); r.acct.reserved = true; r.acct.direct = true; left -= m.numTri(); continue; }
    const own = reserved[r.g];
    const budget = own != null ? own : Math.max(200, Math.round(Math.max(0, left) * (r.area / Math.max(1e-12, areaLeft))));
    await tick({ stage: 'simplify', group: r.g, rawTris: m.numTri(), budget });
    // manifold's simplify is NOT monotonic in tolerance: past some point the count climbs again (crab body: 12.7k
    // tris at tol 1.5 mm, 63k at 38 mm). Keep the best result, not the last one, and stop once it turns.
    // (An UNCHANGED count means the tolerance is still below the mesh's detail: keep growing. Counting those as stale
    // stopped a thin strap at 0.003 m voxels before simplify ever bit, and it kept 2.4k tris the body then lacked.)
    // (a group with a curved chain loft also bisects between the last tolerance that was over the cap and the first under it:
    // a smooth tube makes the count jump in big steps there, so the plain x1.3 walk can land far below the budget)
    const fine = r.geo.some((q) => q._loft?.curved);
    const simplifyTo = (m0, e, cap = budget) => {
      let best = m0, tol = e * 0.02, stale = 0, used = 0;
      for (let guard = 0; best.numTri() > cap && guard < 40; guard++) {
        const s = m0.simplify(tol), n = s.numTri();
        if (n < best.numTri()) { if (best !== m0) best.delete(); best = s; used = tol; stale = 0; } else { s.delete(); if (n > best.numTri()) stale++; }
        if (stale >= 5) break; // five larger tolerances in a row did worse: past the turn
        tol *= 1.3;
      }
      if (fine && best !== m0 && used > 0 && best.numTri() <= cap) {
        let lo = used / 1.3, hi = used;
        for (let k = 0; k < 6; k++) {
          const mid = Math.sqrt(lo * hi), sm = m0.simplify(mid), n = sm.numTri();
          if (n <= cap) { hi = mid; if (n > best.numTri()) { best.delete(); best = sm; used = mid; } else sm.delete(); } else { sm.delete(); lo = mid; }
        }
      }
      return { best, used };
    };
    { const s0 = simplifyTo(r.m, edge); m = s0.best; r.simplifyTol = s0.used; }
    // settings.groupTris is a reservation the simplifier may not reach (a fine voxel keeps detail it cannot collapse).
    // settings.groupTrisHard makes it a cap: the group is meshed again on coarser voxels until it fits, and the best
    // result is kept (the count is not monotonic in voxel size either).
    if (own != null && state.settings.groupTrisHard && m.numTri() > own) {
      let bestM = m, bestRaw = r.m, bestEdge = edge, e2 = edge;
      // settings.hardSafe (written for you on new ops): a voxel coarser than thin rigid flesh (a blade, a fin) melts it away
      // or breaks it in two; stop at the last voxel that keeps 90% of the volume and the piece count, and say so
      const safe = !!state.settings.hardSafe, pieces = (mm) => { const g2 = mm.getMesh(), n2 = g2.vertProperties.length / g2.numProp; return realPieces(componentSizes(n2, g2.triVerts), n2); };
      const vol0 = safe ? r.m.volume() : 0, pc0 = safe ? pieces(r.m) : 0;
      for (let k = 0; k < 8 && bestM.numTri() > own; k++) {
        e2 *= 1.25;
        const bb = { min: r.bounds0.min.map((x) => Math.floor(x / e2) * e2), max: r.bounds0.max.map((x) => Math.ceil(x / e2) * e2) };
        const m2 = W.Manifold.levelSet(((gf) => (p) => -gf(p))(process.env.RF_NOGRID ? r.field : makeGridField(r.geo, bb, e2)), bb, e2, 0, -1);
        if (safe && (m2.volume() < vol0 * 0.9 || pieces(m2) > pc0)) { r.hardStop ||= { edge: r3(e2), kept: m2.volume() / Math.max(1e-12, vol0), split: pieces(m2) > pc0 }; m2.delete(); break; }
        const s2 = simplifyTo(m2, e2);
        // (the coarse voxel mesh can be whole and its simplified mesh still melt or split: judge what would ship)
        if (safe && s2.best.numTri() < bestM.numTri() && s2.best.numTri() > 0 && (s2.best.volume() < vol0 * 0.85 || pieces(s2.best) > pc0)) {
          r.hardStop ||= { edge: r3(e2), kept: s2.best.volume() / Math.max(1e-12, vol0), split: pieces(s2.best) > pc0 };
          if (s2.best !== m2) s2.best.delete(); m2.delete(); continue;
        }
        if (s2.best.numTri() < bestM.numTri() && s2.best.numTri() > 0) {
          if (bestM !== bestRaw) bestM.delete();
          if (bestRaw !== r.m) bestRaw.delete();
          bestM = s2.best; bestRaw = m2; bestEdge = e2;
        } else { if (s2.best !== m2) s2.best.delete(); m2.delete(); }
      }
      if (bestM.numTri() <= own) delete r.hardStop; // a later, coarser voxel fitted whole
      if (bestEdge !== edge) {
        notes.push(`group '${r.g}': groupTris ${own} is a hard cap (settings.groupTrisHard), so it was meshed at voxel ${r3(bestEdge)} m instead of ${r3(edge)} m: ${bestM.numTri()} tris${r.hardStop ? ' (it stopped there: coarser broke it)' : ''}`);
        r.m.delete(); r.m = bestRaw; m = bestM; r.edge = bestEdge; edges[r.g] = bestEdge; r.acct.edge = bestEdge;
      }
    }
    if (own != null && m.numTri() > own * 1.1) {
      // a reserved budget that was not met: say so, with the knobs (it used to pass silently under 1.5x, and above
      // that told the author to raise settings.detail or maxTris, which do nothing for a reserved group). It costs
      // the score what the old message did (a note 1, a warning 6, nothing under 1.5x), so old reports compare.
      caps.push({ g: r.g, own, got: m.numTri(), edge: r.edge, need: r3(r.edge * Math.sqrt(m.numTri() / own)), ...(r.hardStop ? { stop: r.hardStop } : {}), cost: m.numTri() > budget * 1.5 ? (edge < baseEdge * 0.999 ? 1 : 6) : 0 });
    } else if (m.numTri() > budget * 1.5) {
      if (edge < baseEdge * 0.999) notes.push(`group '${r.g}' keeps ${m.numTri()} tris at its groupDetail ${+edge.toPrecision(3)} m (area share ${budget}); the other groups share the rest of maxTris`);
      else warnings.push(`group '${r.g}': ${m.numTri()} tris after simplifying (budget ${budget}); this detail can't simplify further, so raise settings.detail (now ${+edge.toPrecision(3)} m) or settings.maxTris`);
    }
    { // rings along curved chain lofts, so a neck or a tail bends smoothly (see chainRefine)
      const rings = state.settings.chainRings ?? 2;
      if (rings > 0) {
        const pre = m.numTri();
        let cr = chainRefine(W, m, r.geo, bones, r.field, r.edge, rings);
        if (cr.err) warnings.push(`group '${r.g}': chain rings skipped (${cr.err})`);
        else if (cr.added) {
          // the rings take their triangles from the rest of the group: simplify harder by what they added, ring again
          // (up to three times: a coarser mesh has longer edges, so it takes more rings). A reserved group (groupTris) does
          // the same against its reservation, unless it was already over it before the rings (a mesh that cannot simplify further)
          let cap = budget;
          for (let k = 0; k < 3 && (own == null || pre <= own * 1.1) && cr.m.numTri() > budget * 1.03 && r.simplifyTol > 0; k++) {
            cap -= cr.m.numTri() - budget;
            if (cap < 200) break;
            const s2 = simplifyTo(r.m, r.edge, cap), cr2 = s2.best !== r.m ? chainRefine(W, s2.best, r.geo, bones, r.field, r.edge, rings) : null;
            if (cr2 && !cr2.err && cr2.m.numTri() < cr.m.numTri()) { if (cr.m !== m) cr.m.delete(); if (cr2.m !== s2.best) s2.best.delete(); cr = cr2; r.simplifyTol = s2.used; }
            else { if (cr2 && cr2.m !== s2.best) cr2.m.delete(); if (s2.best !== r.m) s2.best.delete(); break; }
          }
          if (m !== r.m) m.delete();
          m = cr.m; r.chainRings = cr.added;
        }
      }
    }
    r.simplified = m; r.budget = budget; r.acct.budget = budget; r.acct.reserved = own != null;
    // a reservation shipped well UNDER it: the voxel mesh had fewer, or simplify's x1.3 tolerance steps jumped past it
    if (own != null && m.numTri() < own * 0.75) shorts.push({ g: r.g, own, got: m.numTri(), raw: r.m.numTri(), edge: r.edge, simplified: (r.simplifyTol || 0) > 0 });
    if (own == null) { left -= m.numTri(); areaLeft -= r.area; }
  }
  // maxTris is what is LEFT after the reservations: groupTris and directly meshed groups come off the top and every
  // other group still gets at least 200, so reservations that add up near maxTris push the flesh past it (and lowering
  // maxTris then changes nothing). Say so with the sums. (cost 0: a report, like the other accounting warnings)
  {
    const got = (r) => r.simplified?.numTri() || 0, flesh = raw.reduce((a, r) => a + got(r), 0);
    const resv = raw.filter((r) => reserved[r.g] != null && !r.direct), dir = raw.filter((r) => r.direct), free = raw.filter((r) => reserved[r.g] == null && !r.direct);
    if (flesh > fleshTriBudget && (resv.length || dir.length)) {
      const sumRes = resv.reduce((a, r) => a + reserved[r.g], 0), dirTris = dir.reduce((a, r) => a + got(r), 0), freeTris = free.reduce((a, r) => a + got(r), 0);
      const f = Math.max(0.1, (fleshTriBudget - freeTris - dirTris) / Math.max(1, resv.reduce((a, r) => a + got(r), 0)));
      const gt = Object.fromEntries(resv.map((r) => [r.g, Math.max(50, Math.floor(Math.min(reserved[r.g], got(r)) * f))]));
      problems.push({ severity: 'warn', code: 'tri-reserve', cost: 0, msg: `The flesh is ${flesh} tris, over settings.maxTris ${fleshTriBudget}: maxTris is shared out only after the reservations, so it is not a cap on them. settings.groupTris reserves ${sumRes} (${resv.map((r) => `${r.g} ${reserved[r.g]} -> ${got(r)}`).join(', ')})${dir.length ? `, directly meshed groups take ${dirTris} (${dir.map((r) => `${r.g} ${got(r)}`).join(', ')})` : ''}, and the ${free.length} other group${free.length === 1 ? '' : 's'} got ${freeTris}${free.length ? ` (${free.map((r) => `${r.g} ${got(r)}`).join(', ')}; at least 200 each)` : ''}. To fit, lower the reservations${f < 1 ? ` (x${f.toFixed(2)}: settings ${JSON.stringify({ groupTris: gt })})` : ''} or raise maxTris to what they add up to.`, ...(f < 1 ? { fix: { op: 'settings', groupTris: gt } } : {}) });
    }
  }
  const folds = [], torn = [];
  for (const r of raw) {
    const edge = r.edge, m = r.simplified;
    const mesh = m.getMesh();
    const np = mesh.numProp;
    let positions = new Float32Array(mesh.vertProperties.length / np * 3);
    for (let i = 0; i < positions.length / 3; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * np + c];
    let indices = Uint32Array.from(mesh.triVerts);
    if (m !== r.m) m.delete(); r.m.delete();
    // Flesh thinner than ~a voxel polygonises into loose specks (a crab's antennae became 8 floating fragments).
    // Drop the specks so the GLB is clean, and say which shapes they came from.
    const keptTris = indices.length / 3;
    // (a directly meshed group's small lofts are authored parts, not voxel specks)
    const deb = r.direct ? { dropped: [] } : dropDebris(positions, indices);
    if (deb.dropped.length) {
      positions = deb.positions; indices = deb.indices;
      const from = new Set(deb.dropped.map((c) => { let bs = null, bd = Infinity; for (const s of r.shapes) { if (s.mode !== 'add') continue; const d = s.f(c); if (d < bd) { bd = d; bs = s; } } return bs?.id || bs?.bone || '?'; }));
      // a speck or two off a thin rim (a flat wing's edge thins to nothing) is cosmetic: a note, not a warning
      // (a fragment 1.5 voxels or more thick each way is a whole small piece that touches nothing, not flesh too thin to mesh)
      const whole = deb.frags.filter((x) => x.thick >= edge * 1.5).length, allWhole = whole === deb.frags.length;
      const wholeTxt = whole ? ` ${allWhole ? 'They are' : `${whole} of them are`} whole small pieces (1.5 voxels or more thick each way), dropped because they touch nothing and are small next to the rest of the group (under 64 verts and 2% of it): let each overlap the body it belongs to, give it its own group, or set a finer settings.detail.${allWhole ? '' : ' The rest:'}` : '';
      (deb.droppedVerts <= 12 ? notes : warnings).push(`group '${r.g}': dropped ${deb.dropped.length} loose fragments (${deb.droppedVerts} verts) from ${[...from].join(', ')}: ${fragsText(deb.frags, bones)}.${wholeTxt}${allWhole ? '' : ` Those parts are thinner than this voxel size (${+edge.toPrecision(3)} m), so they broke up (a subtract that leaves a sheet thinner than a voxel, such as a tunnel floor just above a ground cut, breaks up the same way). Thicken them, set settings.detail <= ${+(edge / 2).toPrecision(2)}, or give them their own group`}`);
    }
    let nv = positions.length / 3;
    const field = makeField(r.geo), h = edge * 0.35;
    // Simplification drifts vertices off the surface: project back with two Newton steps along the gradient.
    // (a directly meshed loft is on its surface already, and the blend fillets of the SDF are not in its mesh)
    const project = (i0, i1) => { for (let i = i0; i < i1; i++) {
      for (let it = 0; it < 2; it++) {
        const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
        const f = field([x, y, z]);
        const g = [field([x + h, y, z]) - field([x - h, y, z]), field([x, y + h, z]) - field([x, y - h, z]), field([x, y, z + h]) - field([x, y, z - h])].map((v) => v / (2 * h));
        const g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
        if (g2 < 1e-6) break;
        const s = Math.max(-edge, Math.min(edge, f / g2));
        positions[i * 3] -= g[0] * s; positions[i * 3 + 1] -= g[1] * s; positions[i * 3 + 2] -= g[2] * s;
      }
    } };
    if (!r.direct) project(0, nv);
    // simplifying can lay a long triangle back over its neighbour (a dark hairline): settings.unfold flips those edges
    // open, and check names the ones that stay
    const outward = (p) => [field([p[0] + h, p[1], p[2]]) - field([p[0] - h, p[1], p[2]]), field([p[0], p[1] + h, p[2]]) - field([p[0], p[1] - h, p[2]]), field([p[0], p[1], p[2] + h]) - field([p[0], p[1], p[2] - h])];
    const minLong = Math.max(0.05, edge * 8);
    if (!r.direct && indices.length) {
      let n;
      if (state.settings.unfold) {
        const settle = (p) => { for (let it = 0; it < 4; it++) { const g = outward(p).map((v) => v / (2 * h)), g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2]; if (g2 < 1e-6) break; const s = Math.max(-edge, Math.min(edge, field(p) / g2)); p = p.map((v, c) => v - g[c] * s); } return p; };
        const u = unfoldTris(positions, indices, outward, minLong, settle);
        positions = u.positions; indices = u.indices; nv = positions.length / 3; n = u.left;
      } else n = foldedTris(positions, indices, outward, minLong).length;
      if (n) folds.push({ group: r.g, n });
    }
    // settings.paintEdges: cut the simplified mesh along every paint shape's edge, so bands and spots keep their
    // outline in vertex colours (the extra triangles are what the marks cost; capped at the group's own count + 400)
    // (true = every group; a list = only those groups)
    const pe = state.settings.paintEdges;
    if ((pe === true || (Array.isArray(pe) ? pe.includes(r.g) : !!pe)) && r.shapes.some((s) => s.mode === 'paint') && indices.length) {
      const sp = splitAtPaint(positions, indices, r.shapes, edge, { maxExtra: Math.max(400, indices.length / 3) });
      if (sp.added) { const old = nv; positions = sp.positions; indices = sp.indices; nv = positions.length / 3; if (!r.direct) project(old, nv); r.acct.paintTris = sp.added; }
      if (sp.skipped.length) problems.push({ severity: 'warn', code: 'paint-edges', msg: `group '${r.g}': settings.paintEdges ran out of its triangle allowance after ${sp.added} extra triangles; ${sp.skipped.length} paint shapes were not cut in (${sp.skipped.slice(0, 6).join(', ')}). Use fewer or larger paint shapes on this group, or make the important ones mark ops.` });
    }
    // Smooth normals from the field gradient (far cleaner than normals of the simplified mesh).
    const meshN = vertexNormals(positions, indices), normals = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      let g = [field([x + h, y, z]) - field([x - h, y, z]), field([x, y + h, z]) - field([x, y - h, z]), field([x, y, z + h]) - field([x, y, z - h])];
      const gl = Math.hypot(...g);
      if (gl < 1e-9 || g[0] * meshN[i * 3] + g[1] * meshN[i * 3 + 1] + g[2] * meshN[i * 3 + 2] < 0) g = [meshN[i * 3], meshN[i * 3 + 1], meshN[i * 3 + 2]];
      else g = g.map((v) => v / gl);
      normals.set(g, i * 3);
    }
    // a panel with an opening cut in it, squeezed to too few triangles, shades in smears from the cut edges and reads as
    // torn (a car's doors at 1500 tris, score 100). Measured: the share of the surface whose shading normal is over 20 deg
    // off the field's own. Clean panels stay under 9%, the torn ones were 12 to 20%
    if (!r.direct && indices.length >= 1500 && r.shapes.some((s) => s.mode === 'subtract' || s.mode === 'intersect') && (r.acct?.rawTris || 0) > (indices.length / 3) * 2) {
      const T = indices.length / 3, step = Math.max(1, Math.floor(T / 3000));
      let area = 0, smeared = 0;
      for (let t = 0; t < T; t += step) {
        const [a, b, c] = [indices[t * 3] * 3, indices[t * 3 + 1] * 3, indices[t * 3 + 2] * 3];
        const at = [0, 1, 2].map((k) => (positions[a + k] + positions[b + k] + positions[c + k]) / 3), g = outward(at), n = [0, 1, 2].map((k) => normals[a + k] + normals[b + k] + normals[c + k]);
        const w = Math.hypot(...cross([0, 1, 2].map((k) => positions[b + k] - positions[a + k]), [0, 1, 2].map((k) => positions[c + k] - positions[a + k])));
        const gl = Math.hypot(...g), nl = Math.hypot(...n);
        if (!w || !gl || !nl) continue;
        area += w; if ((g[0] * n[0] + g[1] * n[1] + g[2] * n[2]) / (gl * nl) < Math.cos((20 * Math.PI) / 180)) smeared += w;
      }
      if (area && smeared / area > 0.11) torn.push({ group: r.g, share: smeared / area, tris: T, want: Math.ceil((T * 2.2) / 100) * 100 });
    }
    // colours, surface material (metal/rough/emissive, blended like colour) + bone hints from shape memberships
    const colors = new Float32Array(nv * 3), hints = new Int32Array(nv).fill(-1), near = new Int16Array(nv * 4).fill(-1), nearExact = new Uint8Array(nv);
    const pbr = new Float32Array(nv * 2), emis = new Float32Array(nv * 3), mats = new Uint16Array(nv), ownIds = new Array(nv);
    for (const s of r.geo === r.shapes ? r.shapes : new Set([...r.shapes, ...r.geo])) s.mat = s.mode === 'paint' && !hasMaterialFields(s) ? null : resolveMaterial(state, s, 'flesh', parseColor);
    const fleshMat = resolveMaterial(state, {}, 'flesh', parseColor);
    for (let i = 0; i < nv; i++) {
      const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      const { c, mt, ro, em, dom, best, second, ms } = surfaceAt(r.shapes, p, edge, fleshMat, r.shell);
      colors.set(c, i * 3); ownIds[i] = best ? best.s : null;
      pbr[i * 2] = mt; pbr[i * 2 + 1] = ro; emis.set(em, i * 3); mats[i] = matIndex(dom);
      // Hint only where one shape clearly owns the surface; blend zones are left to heat diffusion.
      const margin = edge * 1.5 + (best ? best.s.k * 0.5 : 0);
      if (best && best.s.bone && (!second || second.d - best.d > margin)) hints[i] = best.s.boneIdx;
      // Bones whose flesh surface actually passes here (up to 4). Heat weights may only TARGET these bones (or
      // their parent/children), so a torso vertex is never aimed at an arm bone just because the arm is nearer.
      if (best && best.s.boneList?.length) { // a shape with a bones list: its skin targets the nearest of those bones
        // Along a loft, "nearest" means along its AXIS first: a wide coat's hip line is nearer (in a straight line) to
        // the thigh roots than to the hips bone in the middle, and the waist ended up following the legs. Each bone
        // covers the stretch of the axis its own head..tail projects onto; sideways distance only breaks ties (L/R).
        // (a curved loft, via: along its curve, by arc length)
        const S = best.s, cv = S._loft?.curved ? S._loft.axial : null, ax = !cv && S.kind === 'loft' ? norm(sub(S.to, S.from)) : null, v = cv ? cv(p) : ax ? (p[0] - S.from[0]) * ax[0] + (p[1] - S.from[1]) * ax[1] + (p[2] - S.from[2]) * ax[2] : 0;
        const cand = S.boneList.map((j) => {
          const e = dist(p, segClosest(p, bones[j].head, bones[j].tail)[1]);
          if (cv) { const a0 = cv(bones[j].head), a1 = cv(bones[j].tail); return [Math.max(Math.min(a0, a1) - v, 0, v - Math.max(a0, a1)) + 0.25 * e, j, Math.min(a0, a1), Math.max(a0, a1)]; }
          if (!ax) return [e, j];
          const h = sub(bones[j].head, S.from), t = sub(bones[j].tail, S.from), a0 = h[0] * ax[0] + h[1] * ax[1] + h[2] * ax[2], a1 = t[0] * ax[0] + t[1] * ax[1] + t[2] * ax[2];
          return [Math.max(Math.min(a0, a1) - v, 0, v - Math.max(a0, a1)) + 0.25 * e, j];
        }).sort((a, b) => a[0] - b[0]);
        for (let q = 0; q < Math.min(4, cand.length); q++) near[i * 4 + q] = cand[q][1];
        nearExact[i] = 1;
        // a curved loft through a chain's joints (a neck, a tail): each bone owns the middle of its own stretch outright,
        // as a capsule per bone would, and the joints between are left to heat diffusion (without this nothing owned
        // anything, the weights came out patchy and a bent joint creased)
        // (the chain's first and last bones own right up to its open ends: the start buried in the body, the end in the head)
        if (cv && cand[0].length > 2) {
          const [, j0, lo, hi] = cand[0], m = (hi - lo) * 0.3, first = cand.every((c) => c[2] >= lo - 1e-6), last = cand.every((c) => c[3] <= hi + 1e-6);
          if ((first || v >= lo + m) && (last || v <= hi - m)) hints[i] = j0;
        }
      } else if (best) {
        let cnt = 0;
        for (const x of ms.filter((m) => !m.paint && m.s.boneIdx >= 0).sort((a, b) => a.d - b.d)) {
          if (x.d > best.d + Math.max(edge * 3, x.s.k * 1.5)) break;
          let dup = false;
          for (let q = 0; q < cnt; q++) if (near[i * 4 + q] === x.s.boneIdx) dup = true;
          if (!dup) near[i * 4 + cnt++] = x.s.boneIdx;
          if (cnt === 4) break;
        }
      }
    }
    // ---- what this group lost between full detail and the mesh that ships (core/account.js)
    {
      const a = r.acct, T = indices.length / 3;
      a.tris = T; a.volume = T ? meshVolume(positions, indices) : 0; a.volumeKept = a.rawVolume > 0 ? Math.min(1, a.volume / a.rawVolume) : T ? 1 : 0;
      a.pieces = T ? componentSizes(nv, indices).length : 0; a.slivers = T ? sliverShare(positions, indices) : 0;
      const tag = (s) => s.id || s.bone || '?';
      const need = (n) => Math.max(a.budget * 2, Math.ceil(n / 50) * 50);
      const adds = r.shapes.filter((s) => s.mode === 'add');
      if (!a.rawTris || !T) {
        loss.push({ g: r.g, text: `group '${r.g}' meshed to NOTHING: its ${adds.length} shapes (${adds.slice(0, 6).map(tag).join(', ')}) are thinner than its voxel (${r3(edge)} m)${a.rawTris ? ' or were all dropped as fragments' : ''}; give it a finer voxel (settings.groupDetail {"${r.g}": ${r3(edge / 3)}}), thicken the shapes, or model them as solids (add_solid meshes exactly at any size)`, detail: [r.g, r3(edge / 3)] });
      } else if (opts.account !== false) {
        const fin = new Map();
        for (let i = 0; i < nv; i++) { const s = ownIds[i]; if (s) fin.set(s, (fin.get(s) || 0) + 1); }
        // shapes that owned skin at full detail and own (almost) none now, AND whose full-detail surface is no longer
        // near the mesh (a blended band between two bigger shapes just changes owner: that is not a loss)
        a.vanished = [...(a.own || [])].filter(([s, o]) => o.n >= 24 && (fin.get(s) || 0) < 3 && farFromMesh(o.pts, positions, indices, edge * 1.2)).map(([s, o]) => ({ id: tag(s), raw: o.n, kept: fin.get(s) || 0, pts: o.pts }));
        // the shape whose surface took over where each vanished one was (the nearest shipped vertex's owner, by vote over
        // its old surface points): the one that swallowed it, to move it out of or keep it apart from
        for (const v of a.vanished.slice(0, 6)) {
          const votes = new Map();
          for (const p of v.pts || []) {
            let bi = -1, bd = Infinity;
            for (let i = 0; i < nv; i++) { const dx = positions[i * 3] - p[0], dy = positions[i * 3 + 1] - p[1], dz = positions[i * 3 + 2] - p[2], d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; bi = i; } }
            const w = bi >= 0 ? ownIds[bi] : null;
            if (w && tag(w) !== v.id) votes.set(tag(w), (votes.get(tag(w)) || 0) + 1);
          }
          const top = [...votes].sort((x, y) => y[1] - x[1])[0];
          if (top) v.by = top[0];
        }
        for (const v of a.vanished) delete v.pts;
        const lostPieces = Math.max(0, a.rawPieces - a.pieces), lostVol = 1 - a.volumeKept;
        const bits = [];
        if (lostPieces && (lostPieces / a.rawPieces >= 0.2 || a.rawPieces <= 5)) bits.push(`${lostPieces} of its ${a.rawPieces} separate pieces are gone`);
        // (many small pieces at a few dozen triangles each lose volume to faceting alone: for those, under half is the line)
        if (a.volumeKept < 0.5 || (a.volumeKept < 0.7 && T >= 200 && T / a.pieces >= 100)) bits.push(`it kept ${Math.round(a.volumeKept * 100)}% of its volume`);
        if (a.vanished.length) bits.push(`${a.vanished.length} shape${a.vanished.length > 1 ? 's' : ''} left no surface (${a.vanished.slice(0, 6).map((v) => (v.by ? `'${v.id}' under '${v.by}'` : `'${v.id}'`)).join(', ')}${a.vanished.length > 6 ? ` +${a.vanished.length - 6} more` : ''}${a.vanished.some((v) => v.by) ? '; X under Y = Y\'s surface now covers where X was: let X stand further out of Y, make it bigger, or give it its own mesh group (edit_shape group)' : ''})`);
        if (bits.length) {
          const want = need(Math.max(a.rawPieces * 40, T * (lostVol > 0.3 ? 2.5 : 1.6)));
          loss.push({ g: r.g, text: `group '${r.g}' (${a.rawTris} -> ${T} tris, budget ${a.budget}${a.reserved ? ' reserved' : ' by area'}${keptTris !== T ? `, ${keptTris - T} dropped as fragments` : ''}): ${bits.join('; ')}`, tris: [r.g, want] });
        }
        if (a.slivers > 0.5 && T >= 100) slivers.push(`'${r.g}' ${Math.round(a.slivers * 100)}% of ${T} tris (voxel ${r3(edge)} m)`);
        // paint that colours nothing
        for (const [s, h] of paintReach(r.shapes, positions, indices, edge)) {
          if (h.surf === 0) paintMiss.push({ s, g: r.g, near: h.near, edge });
          else if (h.verts === 0 && (state.settings.textures || 'vertex') !== 'bake') paintLost.push({ id: tag(s), g: r.g, want: need(T * 1.6) });
        }
      }
      delete a.own;
      account.push(a);
    }
    // Mechanical: a group with rigid shapes is a rigid part (each vertex follows the bone of its nearest shape).
    const rigidShapes = r.shapes.some((s) => s.rigid) ? r.shapes.filter((s) => s.mode === 'add' && s.boneIdx >= 0) : null;
    parts.push({ name: r.g, kind: 'flesh', positions, normals, colors, indices, hints, near, nearExact, rigidShapes, pbr, emis, mats, _shapes: r.geo, _edge: edge,
      field, sdfShapes: r.geo, sdf: { shapes: r.geo, shell: r.shell || null, edge, fleshMat }, ...(r.shell ? { wall: r.shell.thickness } : {}) }); // the SDF (for baking detail normals); wall: a shell's thickness
    await tick({ stage: 'surface', group: r.g, positions, indices, colors });
  }

  // ---- solids
  const poseOf = poseWorlds(state, bones), hullDrops = [];
  // settings.style 'faceted': after the authored solids, the flesh shapes become hull solids (core/facet.js), sized to
  // what the budget leaves, and go through this same loop (rigid on their bones, flat-shaded, exact counts)
  let facet = null;
  // a switchable light (add_solid switchable) is two parts: the dark one that is always there, and its glowing copy on
  // the hidden bone a clip scales up over it
  const solidQueue = state.solids.flatMap((s) => {
    if (!s.lamp) return [s];
    const { lamp, emissive, ...rest } = s;
    return [{ ...rest, color: lamp.off, glow: 0 }, { ...rest, name: s.name.replace(/(\.[LR])?$/, '_glow$1'), bone: lamp.bone, emissive: emissive ?? 'self' }];
  });
  for (let si = 0; si <= solidQueue.length; si++) {
    if (si === solidQueue.length) {
      if (!faceted || facet) break;
      const solidTris = parts.reduce((a, p) => a + p.indices.length / 3, 0);
      facet = facetPlan({ shapes: facetShapes, bones, index, budget: budget - solidTris, facet: state.settings.facet, size,
        taken: new Set([...bones.map((b) => b.name), ...state.solids.map((x) => x.name)]) });
      facet.solidTris = solidTris;
      problems.push(...facet.problems); notes.push(...facet.notes);
      solidQueue.push(...facet.solids);
      if (si === solidQueue.length) break;
    }
    const s = solidQueue[si];
    if (isWeb(s)) { // a web between rays (core/membrane.js): a two-sided sheet with weights and a picture of its own
      const wm = resolveMaterial(state, s, 'flesh', parseColor), wp = webPart(s, { points: s.csg.prim.points.map((q) => resolvePoint(byName, q)), index, rgb: parseColor(s.color, '#b98a5a'), mat: wm, mi: matIndex(wm), parse: parseColor });
      parts.push(wp);
      await tick({ stage: 'solid', i: si, n: solidQueue.length, name: s.name, bone: s.bone, positions: wp.positions, indices: wp.indices, rgb: parseColor(s.color, '#b98a5a') });
      continue;
    }
    const trash = [];
    try {
      const hullLog = [], looks = new Map();
      const chain = s.bones?.filter((b) => index.has(b)), tubed = s.csg.prim?.kind === 'tube' && s.csg.prim;
      const m = solidManifold(W, chain?.length ? { prim: { ...s.csg.prim, _skinned: true } } : s.csg, byName, trash, poseOf, s._facet ? null : hullLog, looks);
      for (const h of hullLog) hullDrops.push({ name: s.name, ...h });
      const mesh = m.getMesh();
      const np = mesh.numProp, nv = mesh.vertProperties.length / np;
      const positions = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * np + c];
      let indices = Uint32Array.from(mesh.triVerts);
      if (!indices.length) { warnings.push(`solid '${s.name}' is empty (boolean removed everything?)`); continue; }
      const rgb = parseColor(s.color, '#9aa0a6');
      const colors = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) colors.set(rgb, i * 3);
      const sm = resolveMaterial(state, s, s._facet ? 'flesh' : 'hard', parseColor), mi = matIndex(sm);
      const pbr = new Float32Array(nv * 2), emis = new Float32Array(nv * 3), mats = new Uint16Array(nv).fill(mi);
      for (let i = 0; i < nv; i++) { pbr[i * 2] = sm.metal; pbr[i * 2 + 1] = sm.rough; emis.set(sm.emissive, i * 3); }
      let data = { positions, colors, pbr, emis, mats };
      if (looks.size) ({ data, indices } = paintCuts(data, indices, mesh, looks, (look) => {
        const own = { ...s, ...look }, c = parseColor(own.color, '#9aa0a6'), lm = resolveMaterial(state, own, 'hard', parseColor);
        return { colors: c, pbr: [lm.metal, lm.rough], emis: lm.emissive, mats: [matIndex(lm)] };
      }));
      const paints = tubed && looks.tube ? tubeSides(tubed) : null;
      if (looks.tube && (tubed?.tipColor || paints)) { // the tip's own colour, a side's own (a blade's edge): whole faces, their corners doubled at the line
        const g = looks.tube, at = tubeVertex(g), us = g.us, want = (tubed.tipFrom ?? 0.7) * g.n, from = tubed.tipColor ? us.reduce((a, u) => (Math.abs(u - want) < Math.abs(a - want) ? u : a), us[1]) : Infinity, src = Array.from({ length: data.positions.length / 3 }, (_, i) => i);
        const U = src.map((i) => at(data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2])), two = new Map(), inks = [], idx = Uint32Array.from(indices);
        for (let t = 0; t < idx.length; t += 3) {
          const q = [U[idx[t]], U[idx[t + 1]], U[idx[t + 2]]], ink = Math.min(q[0].u, q[1].u, q[2].u) > from - 1e-6 ? tubed.tipColor : paints?.[tubeSideOf(...q, g.sides)]; if (ink == null) continue;
          for (let k = 0; k < 3; k++) { const v = idx[t + k], key = `${v}:${ink}`; if (!two.has(key)) { two.set(key, src.length); src.push(v); inks.push(parseColor(ink, '#9aa0a6')); } idx[t + k] = two.get(key); }
        }
        const w = { positions: 3, colors: 3, pbr: 2, emis: 3, mats: 1 }; data = Object.fromEntries(Object.entries(data).map(([k, a]) => { const o = new a.constructor(src.length * w[k]); src.forEach((v, i) => { for (let c = 0; c < w[k]; c++) o[i * w[k] + c] = k === 'colors' && i >= U.length ? inks[i - U.length][c] : a[v * w[k] + c]; }); return [k, o]; })); indices = idx;
      } else if (looks.tube && !tubed) { // a tube cut or joined by a boolean is painted in one colour
        const lost = []; (function walk(n) { if (n.prim) { for (const k of ['tipColor', 'edgeColor', 'sideColors', 'colors']) if (n.prim.kind === 'tube' && n.prim[k] != null) lost.push(k); } else for (const c of Object.values(n)[0]) walk(c); })(s.csg);
        if (lost.length) warnings.push(`solid '${s.name}': ${[...new Set(lost)].join(', ')} of its tube is not drawn once a boolean cuts or joins it (one colour for the whole solid)`);
      }
      if (looks.tube && tubed?.colors) { // colours that shade into each other from root to tip
        const at = tubeVertex(looks.tube), L = tubed.colors.map((c) => parseColor(c)), P = data.positions;
        for (let i = 0; i < P.length / 3; i++) { const f = Math.max(0, Math.min(1, at(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).u / looks.tube.n)) * (L.length - 1), k = Math.min(L.length - 2, Math.floor(f)); for (let c = 0; c < 3; c++) data.colors[i * 3 + c] = L[k][c] + (L[k + 1][c] - L[k][c]) * (f - k); }
      }
      parts.push({ name: s.name, kind: 'solid', ...(s.stretchy ? { stretchy: true } : {}), bone: chain?.length ? null : s.bone ?? null, ...(chain?.length ? { chain: { bones: chain, at: tubeParam(looks.tube), n: looks.tube.n } } : {}), ...data, normals: vertexNormals(data.positions, indices), indices, ...(s._facet ? { facet: { ...s._facet } } : {}), ...(s.smooth ? { smooth: true } : {}), ...(s.grainFit ? { grainFit: true } : {}) });
      await tick({ stage: 'solid', i: si, n: solidQueue.length, name: s.name, bone: s.bone, positions, indices, rgb });
    } finally { for (const m of trash) m.delete(); }
  }

  // ---- add_person: finished parts, already skinned (core/people/)
  if (state.person && B) parts.push(...personParts(state, bones, { parseColor, resolveMaterial, matIndex, packWeights }));

  // settings.zfightFix 'recess': rigid solids whose coincident same-facing faces would z-fight are moved 0.5 mm apart on
  // those faces, before mergeSolids / mergeByMaterial concatenate them (core/zfight.js)
  if (state.settings.zfightFix === 'recess') {
    const list = parts.filter((p) => p.kind === 'solid' && p.bone && byName.has(p.bone) && !byName.get(p.bone).fx && !byName.get(p.bone).hideAtRest);
    for (const i of new Set(recessCoplanar(list).map((m) => m.i))) list[i].normals = vertexNormals(list[i].positions, list[i].indices);
  }
  // ---- blend shapes: each morph's target on the same vertices (core/morphs.js)
  if (state.morphs?.length) await tick({ stage: 'morphs', n: state.morphs.length });
  if (faceted && state.morphs?.length) problems.push({ severity: 'warn', code: 'facet-morphs', cost: 0, msg: `faceted: ${state.morphs.length} blend shape${state.morphs.length > 1 ? 's' : ''} (${state.morphs.slice(0, 6).map((m) => m.name).join(', ')}) move flesh shapes, and a faceted model has no smooth flesh, so ${state.morphs.length > 1 ? 'they are' : 'it is'} left out. Animate a jaw or a lid with a bone instead.` });
  else {
    const ripped = [], weak = [];
    computeMorphs(state, parts, (s) => resolveShape(s, byName), warnings, state.settings.smoothChains ? (list) => mergeChains(list, byName) : undefined, ripped, weak);
    if (weak.length) { // RF-037 a morph whose shipped mesh delivers much less movement than its edit asks for
      const gt = {}; for (const x of weak) gt[x.group] = Math.max(gt[x.group] || 0, Math.round(Math.max(x.tris * 2, (state.settings.groupTris?.[x.group] || 0) * 2, 400)));
      problems.push({ severity: 'warn', code: 'morph-weak', cost: 0, msg: `${weak.map((x) => `morph '${x.morph}' moves group '${x.group}' at most ${+x.got.toFixed(4)} m on the mesh that ships, but its edit moves the surface up to ${+x.want.toFixed(4)} m (${Math.round((100 * x.got) / x.want)}%; the group has ${x.tris} tris)`).join('; ')}. The group was simplified too far: too few vertices are left where the change happens (a blink stops closing). Reserve triangles for it: settings ${JSON.stringify({ groupTris: gt })} (raise settings.maxTris by as much to keep the other groups), or give the moving part its own group. See it: render {morphs: {"${weak[0].morph}": 1}}.`, fix: { op: 'settings', groupTris: gt } });
    }
    if (ripped.length) problems.push({ severity: 'warn', code: 'morph-torn', cost: 0, msg: `${ripped.map((x) => `morph '${x.morph}' tears group '${x.group}': ${x.torn} of ${x.of} moving triangles fold or stretch (it moves ${+x.maxDisp.toFixed(3)} m)`).join('; ')}. A blend shape keeps the same triangles, so a big change of shape shows as slots and holes: give the part its own bone and group (rigid) and key that bone in the clip, or make the change smaller. See it: render {morphs: {"${ripped[0].morph}": 1}}.` });
  }
  for (const p of parts) { delete p._shapes; delete p._edge; }

  // ---- skin
  // Bones that own at least one flesh shape. Bones with none (e.g. a shoulder with no capsule) may be targeted
  // wherever their parent's or child's flesh is, so they still drive skin.
  const fleshed = new Uint8Array(B);
  for (const shapes of groups.values()) for (const s of shapes) if (s.mode !== 'paint' && s.boneIdx >= 0) fleshed[s.boneIdx] = 1;
  const parentIdx = bones.map((b) => (b.parent && index.has(b.parent) ? index.get(b.parent) : -1));
  if (B) {
    for (const [pi, part] of parts.entries()) {
      const n = part.positions.length / 3;
      if (part.person) { // artist weights: only the doc's own weight_edits on top
        if (state.weightEdits?.length) { applyWeightEdits(state, part.dense, part.positions, n, B, adjacency(n, part.indices), byName, index, part.name); const packed = packWeights(part.dense, n, B, state.settings.maxInfluences, state.settings.minWeight, part.target); part.joints = packed.joints; part.weights = packed.weights; }
        continue;
      }
      if (part.web) continue; // (its rays' weights, from core/membrane.js)
      await tick({ stage: 'weights', i: pi, n: parts.length, part: part.name, kind: part.kind });
      if (part.kind === 'solid' && part.bone) {
        const j = index.get(part.bone);
        part.joints = new Uint16Array(n * 4); part.weights = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { part.joints[i * 4] = j; part.weights[i * 4] = 1; }
        part.rigid = part.bone;
        continue;
      }
      if (part.chain) { // a tube along a chain of bones: each ring between the two it lies between
        const { bones: ch, at, n: N } = part.chain, id = ch.map((b) => index.get(b)); delete part.chain;
        part.joints = new Uint16Array(n * 4); part.weights = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) tubeWeights(at(part.positions[i * 3], part.positions[i * 3 + 1], part.positions[i * 3 + 2]), N, id.length).forEach(([b, w], q, all) => { if (q && id[b] === id[all[0][0]]) { part.weights[i * 4] += w; return; } part.joints[i * 4 + q] = id[b]; part.weights[i * 4 + q] = w; }); // (a chain may come back to a bone)
        continue;
      }
      if (part.rigidShapes?.length) {
        const rs = part.rigidShapes, owners = new Set(rs.map((s) => s.boneIdx));
        part.joints = new Uint16Array(n * 4); part.weights = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          let j = rs[0].boneIdx;
          if (owners.size > 1) {
            const q = [part.positions[i * 3], part.positions[i * 3 + 1], part.positions[i * 3 + 2]];
            let bd = Infinity;
            for (const s of rs) { const d = s.f(q); if (d < bd) { bd = d; j = s.boneIdx; } }
          }
          part.joints[i * 4] = j; part.weights[i * 4] = 1;
        }
        part.rigid = owners.size === 1 ? bones[rs[0].boneIdx].name : 'segmented';
        if (owners.size > 1) warnings.push(`group '${part.name}' mixes rigid shapes of ${[...owners].map((j) => bones[j].name).join(', ')}: each vertex follows its nearest shape's bone, so the mesh tears at the seams. Give each bone its own group (the default for rigid shapes).`);
        delete part.rigidShapes;
        continue;
      }
      delete part.rigidShapes;
      const { W: dense, target } = heatWeights({ ...part, bones, ownership: state.settings.ownership ?? 3, parentIdx, fleshed, wall: part.wall || 0, only: state.settings.groupBones?.[part.name] ? new Set(state.settings.groupBones[part.name].map((b) => index.get(b)).filter((j) => j != null)) : null });
      const nb = adjacency(n, part.indices);
      capReach(dense, n, B, part.positions, bones, target, state.settings.reach ?? 3.5);
      if (state.settings.smoothWeights > 0) smoothWeights(dense, n, B, nb, state.settings.smoothWeights);
      applyWeightEdits(state, dense, part.positions, n, B, nb, byName, index, part.name);
      const packed = packWeights(dense, n, B, state.settings.maxInfluences, state.settings.minWeight, target);
      part.joints = packed.joints; part.weights = packed.weights;
      part.dense = dense; part.target = target; // kept so check can simulate one more weight_edit exactly
      if (packed.unweighted) warnings.push(unweightedMsg(part, packed, dense, target, bones, state.settings.minWeight));
    }
  }
  await tick({ stage: 'skinned', parts });
  if (state.marks?.length) await tick({ stage: 'marks', n: state.marks.length });
  // ---- marks (the mark op): the mesh under each region, cut out at the region's edge, raised and emitted as a part
  // of its own with the base's skin weights. It is geometry: no simplification or colour blending can lose it.
  // mark {join}: a region unioned into an earlier mark's cut (one part, one cut, no doubled overlap); a join whose
  // mark is gone (remove_mark) is a mark of its own again
  const markById = new Map((state.marks || []).map((m) => [m.id, m])), joined = new Map();
  const rootOf = (m) => { const seen = new Set(); while (m.join != null && markById.has(m.join) && !seen.has(m.id)) { seen.add(m.id); m = markById.get(m.join); } return m; };
  for (const m of state.marks || []) { const r = rootOf(m); if (r !== m && r.on === m.on) { if (!joined.has(r.id)) joined.set(r.id, []); joined.get(r.id).push(m); } }
  for (const mk of state.marks || []) {
    if (mk.join != null && rootOf(mk) !== mk && rootOf(mk).on === mk.on) continue; // cut with the mark it joins
    const base = parts.find((p) => p.name === mk.on && !p.decal);
    if (!base) { problems.push({ severity: 'warn', code: 'mark-miss', msg: `mark '${mk.id}': no part '${mk.on}' to put it on (flesh groups and solids: ${parts.filter((p) => !p.decal).slice(0, 20).map((p) => p.name).join(', ')}). Set its on.` }); continue; }
    if (!base.joints) continue; // no skeleton
    let s = resolveShape({ ...mk, mode: 'add' }, byName); const e = edges[mk.on] || baseEdge;
    if (joined.has(mk.id)) s = unionRegion([s, ...joined.get(mk.id).map((m) => resolveShape({ ...m, mode: 'add' }, byName))]);
    const d = decal(base, s, 0, mk.side === 'outside' ? { keepTri: outsideFilter(base) } : {}); // side 'outside': not the inside wall of a hollow part
    if (!d) {
      let nearest = Infinity; for (let i = 0; i < base.positions.length; i += 3) nearest = Math.min(nearest, s.f([base.positions[i], base.positions[i + 1], base.positions[i + 2]]));
      problems.push({ severity: 'warn', code: 'mark-miss', msg: `mark '${mk.id}' marks nothing: its region meets no surface of '${mk.on}' (the nearest vertex is ${r3(Math.max(0, nearest))} m outside it). Move or enlarge the region so it passes through the surface it should mark.` });
      continue;
    }
    // lift it off the base: along the skin's own normals on flesh, along the face on a flat-shaded solid
    const nrm = base.kind === 'solid' ? vertexNormals(d.positions, d.indices) : d.normals, raise = mk.raise ?? Math.max(0.0015, e * 0.2), n = d.positions.length / 3;
    for (let i = 0; i < n * 3; i++) d.positions[i] += nrm[i] * raise;
    const mat = resolveMaterial(state, mk, base.kind === 'solid' ? 'hard' : 'flesh', parseColor), mi = matIndex(mat), rgb = parseColor(mk.color, '#1c1b1e');
    const colors = new Float32Array(n * 3), pbr = new Float32Array(n * 2), emis = new Float32Array(n * 3), mats = new Uint16Array(n).fill(mi);
    for (let i = 0; i < n; i++) { colors.set(rgb, i * 3); pbr[i * 2] = mat.metal; pbr[i * 2 + 1] = mat.rough; emis.set(mat.emissive, i * 3); }
    parts.push({ name: `mark_${mk.id}`, kind: 'flesh', decal: mk.on, positions: d.positions, normals: nrm, colors, indices: d.indices, joints: d.joints, weights: d.weights, pbr, emis, mats, ...(base.rigid ? { rigid: base.rigid } : {}) });
    const dims = [...d.size].sort((x, y) => y - x);
    if (dims[1] < e * 1.4 && base.kind !== 'solid') problems.push({ severity: 'info', code: 'mark-small', msg: `mark '${mk.id}' is ${r3(dims[1])} m across, under 1.4 x the voxel of '${mk.on}' (${r3(e)} m): it is there, but at game distance it reads as a speck. Widen it to ${r3(e * 1.4)} m or more if it should be seen.` });
  }
  // (a solid with smooth:true stays welded, so it keeps the averaged normals and shades round)
  let out = parts.map((p) => (p.kind === 'solid' && !p.smooth ? unweld(p) : p));
  // faceted: paint shapes colour whole faces of the parts made from their own group (each face's centre decides)
  if (facet) {
    const paintsOf = new Map();
    for (const s of facetShapes) if (s.mode === 'paint') { const g = s.group || 'body'; if (!paintsOf.has(g)) paintsOf.set(g, []); paintsOf.get(g).push(s); }
    const used = new Set();
    for (const p of out) {
      const list = p.facet && paintsOf.get(p.facet.group);
      if (!list?.length) continue;
      const which = facePaint(p.positions, list);
      const looks = list.map((s) => ({ rgb: s.rgb, m: hasMaterialFields(s) ? resolveMaterial(state, s, 'flesh', parseColor) : null }));
      which.forEach((k, t) => {
        if (k < 0) return;
        used.add(list[k]);
        const L = looks[k];
        for (let v = t * 3; v < t * 3 + 3; v++) {
          p.colors.set(L.rgb, v * 3);
          if (L.m) { p.pbr[v * 2] = L.m.metal; p.pbr[v * 2 + 1] = L.m.rough; p.emis.set(L.m.emissive, v * 3); p.mats[v] = matIndex(L.m); }
        }
      });
    }
    const miss = [...paintsOf.values()].flat().filter((s) => !used.has(s));
    if (miss.length) problems.push({ severity: 'info', code: 'paint-lost', cost: 0, msg: `faceted: ${miss.length} paint shape${miss.length > 1 ? 's hold' : ' holds'} the centre of no face, so ${miss.length > 1 ? 'they colour' : 'it colours'} nothing at this facet size: ${miss.slice(0, 10).map((s) => s.id).join(', ')}. Enlarge ${miss.length > 1 ? 'them' : 'it'}, give the part more facets (its shape's facet {sides, rings}), or make the patch a part of its own (add_solid hull) or a mark.` });
  }
  // settings.mergeSolids (add_building sets it): every rigid solid on one bone becomes ONE part named after the bone
  // (its materials stay submeshes), so a building chunk is one mesh, not one per window
  // settings.mergeByMaterial: the same for EVERY part that rides one bone (solids, rigid flesh groups, marks on them):
  // one mesh per bone, one primitive per material, plain concatenation (no boolean union, no added triangles)
  // settings.auditPieces: the overlap and clash tests judge the pieces as they are now, so merging only packs the file
  // (a door's trim, pull and knuckle merged into one mesh added their contacts up past the knuckle's allow_overlap)
  const apart = state.settings.mergeByMaterial && state.settings.auditPieces ? out : null;
  if (state.settings.mergeByMaterial) out = mergeByBone(out, true);
  else if (state.settings.mergeSolids) out = mergeByBone(out);
  if (state.morphs?.some((m) => m.face)) computeFaces(state, out, problems); // (the muscles of a realistic head move plates and skin alike)
  // ---- one problem per kind of loss, each naming the knob (a kit that misplaces a paint in every wing group, or a
  // budget too small for six groups, is one thing to fix, not six)
  if (caps.length) problems.push({ severity: 'warn', code: 'tri-cap', cost: caps.reduce((a, c) => a + c.cost, 0), msg: `${caps.length} reserved settings.groupTris ${caps.length > 1 ? 'are' : 'is'} not met: ${caps.map((c) => `'${c.g}' ${c.got} tris (reserved ${c.own}) is the fewest its mesh simplifies to at voxel ${r3(c.edge)} m`).join('; ')}.${caps.some((c) => c.stop) ? ` groupTrisHard stopped coarsening ${caps.filter((c) => c.stop).map((c) => `'${c.g}' before voxel ${c.stop.edge} m, which ${c.stop.split ? 'broke it apart' : `kept only ${Math.round(c.stop.kept * 100)}% of its volume`}`).join('; ')}: thin rigid parts (blades, fins, panels) cannot be both this cheap and voxel-meshed. Make them smooth solids (add_solid box / extrude / hull with round, or add_shape mesh:'solid' for a rigid loft: exact at any thickness, few triangles), or raise groupTris to what the mesh needs.` : ''} Coarsen ${caps.length > 1 ? 'them' : 'it'} with settings ${JSON.stringify({ groupDetail: Object.fromEntries(caps.map((c) => [c.g, c.need])) })}, raise groupTris to what the mesh needs${state.settings.groupTrisHard ? '' : ', or set settings.groupTrisHard true (meshes such a group on coarser voxels until it fits; thin rigid parts break: use solids for those)'}.`, fix: { op: 'settings', groupDetail: Object.fromEntries(caps.map((c) => [c.g, c.need])) } });
  if (shorts.length) problems.push({ severity: 'info', code: 'tri-short', cost: 0, msg: `${shorts.length} reserved settings.groupTris ship${shorts.length > 1 ? '' : 's'} well under the reservation, and the unused triangles are NOT shared with the other groups: ${shorts.map((c) => c.simplified ? `'${c.g}' ${c.got} of ${c.own} tris (simplify raises its tolerance x1.3 a step and keeps the first result under the reservation; that step fell from ${c.raw} raw to ${c.got})` : `'${c.g}' ${c.got} of ${c.own} tris (its voxel mesh at ${r3(c.edge)} m has only ${c.raw}, so nothing was simplified; settings.groupDetail {"${c.g}": ${r3(c.edge * Math.sqrt(Math.max(1, c.got) / c.own))}} meshes it finer)`).join('; ')}. To give the unused triangles to the rest, lower the reservation: settings ${JSON.stringify({ groupTris: Object.fromEntries(shorts.map((c) => [c.g, c.got])) })}.` });
  if (loss.length) {
    const gt = Object.fromEntries(loss.filter((l) => l.tris).map((l) => l.tris)), gd = Object.fromEntries(loss.filter((l) => l.detail).map((l) => l.detail));
    const fix = { op: 'settings', ...(Object.keys(gt).length ? { groupTris: gt } : {}), ...(Object.keys(gd).length ? { groupDetail: gd } : {}) };
    problems.push({ severity: 'warn', code: 'geometry-loss', cost: 0, msg: `${loss.length} group${loss.length > 1 ? 's' : ''} lost geometry between full detail and the mesh that ships: ${loss.slice(0, 8).map((l) => l.text).join(' | ')}${loss.length > 8 ? ` | +${loss.length - 8} more (check's geometry table lists every group)` : ''}.${Object.keys(gt).length ? ` Reserve triangles for them: settings ${JSON.stringify({ groupTris: gt })} (raise settings.maxTris by as much if the rest must not shrink), or model the small pieces as solids.` : ''}`, fix });
  }
  if (slivers.length) problems.push({ severity: 'warn', code: 'slivers', cost: 0, msg: `${slivers.length} group${slivers.length > 1 ? 's mesh' : ' meshes'} mostly into sliver triangles (over 20x longer than wide): ${slivers.slice(0, 8).join(', ')}. A sheet thinner than its voxel meshes as a fan of them and shades badly: use a finer voxel (settings.groupDetail), thicken it, or make it a solid (add_solid extrude / hull, or add_shape {rigid:true, mesh:'solid'} for a loft).` });
  // a material bump is baked into the normal map only with settings.textures 'bake': on vertex colours it is dropped, so say so
  const bumped = [...matTable.values()].filter((m) => m.bump);
  if (bumped.length && (state.settings.textures || 'vertex') !== 'bake') problems.push({ severity: 'warn', code: 'bump-lost', cost: 0, msg: `${bumped.length} material${bumped.length > 1 ? 's have' : ' has'} a bump that is not in the file (${bumped.map((m) => `${m.name}: ${m.bump.type}`).join(', ')}): a bump shows only with settings.textures 'bake', and textures is '${state.settings.textures || 'vertex'}'. Fix: settings {textures: 'bake'}.` });
  // wood grain and worn edges are drawn into baked textures too (core/finish.js); brushed metal alone is mostly a
  // change of shine, so a flat brushed part is not reported
  const finished = [...matTable.values()].filter((m) => m.grain?.kind === 'wood' || m.wear);
  if (finished.length && state.settings.finish !== false && (state.settings.textures || 'vertex') !== 'bake') problems.push({ severity: 'warn', code: 'grain-lost', cost: 0, msg: `${finished.length} material${finished.length > 1 ? 's have' : ' has'} grain or wear that is not in the file (${finished.map((m) => `${m.name}: ${[m.grain && `${m.grain.kind} grain`, m.wear && 'wear'].filter(Boolean).join(' + ')}`).join(', ')}): they show only with settings.textures 'bake', and textures is '${state.settings.textures || 'vertex'}', so these surfaces are one flat colour. Fix: settings {textures: 'bake'}, or keep the flat look and settings {finish: false}.` });
  if (torn.length) {
    const groupTris = Object.fromEntries(torn.map((t) => [t.group, t.want]));
    // reservations come off the top of maxTris, so it goes up by as much: the other groups keep their share
    const maxTris = state.settings.maxTris + torn.reduce((a, t) => a + Math.max(0, t.want - (state.settings.groupTris?.[t.group] ?? t.tris)), 0);
    problems.push({ severity: 'warn', code: 'torn-surface', cost: 0, msg: `${torn.length} group${torn.length > 1 ? 's' : ''} with cut openings simplified too far, so the shading smears from the cut edges and the surface reads as torn: ${torn.slice(0, 8).map((t) => `'${t.group}' (${t.tris} tris, ${Math.round(t.share * 100)}% of it shaded wrong)`).join(', ')}. Reserve more triangles: settings ${JSON.stringify({ groupTris, maxTris })} (maxTris goes up so the rest keeps its share), or build the panel as solids.`, fix: { op: 'settings', groupTris, maxTris } });
  }
  if (folds.length) problems.push({ severity: 'warn', code: 'fold-over', cost: 0, msg: `simplifying folded ${folds.map((f) => `${f.n} long triangle${f.n > 1 ? 's' : ''} of group '${f.group}'`).join(', ')} back over the mesh: seen as a dark hairline or slit across the surface. ${state.settings.unfold ? `settings.unfold could not open them: give the group more triangles (settings {groupTris: {"${folds[0].group}": ...}}).` : 'Fix: settings {unfold: true} (flips those edges, same triangle count).'}`, ...(state.settings.unfold ? {} : { fix: { op: 'settings', unfold: true } }) });
  if (paintLost.length) problems.push({ severity: 'warn', code: 'paint-lost', cost: 0, msg: `${paintLost.length} paint shape${paintLost.length > 1 ? 's fall' : ' falls'} between the vertices of the simplified mesh (no vertex is inside), so vertex colours cannot show ${paintLost.length > 1 ? 'them' : 'it'}: ${paintLost.slice(0, 10).map((x) => `${x.id} (group ${x.g})`).join(', ')}${paintLost.length > 10 ? ` +${paintLost.length - 10} more` : ''}. Fix one of: settings.paintEdges true (cuts the mesh along paint edges), settings.textures 'bake' (paint is baked per texel), more triangles there (settings.groupTris {"${paintLost[0].g}": ${paintLost[0].want}}), a larger paint shape, or a mark op (geometry of its own, never simplified away).` });
  if (paintMiss.length) {
    const rows = paintMiss.map((pm) => {
      const id = pm.s.id || '?';
      const other = out.filter((p) => p.kind === 'flesh' && p.name !== pm.g).map((p) => { let n = 0; for (let i = 0; i < p.positions.length; i += 3) if (pm.s.f([p.positions[i], p.positions[i + 1], p.positions[i + 2]]) < 0) n++; return [p.name, n]; }).filter((x) => x[1]).sort((x, y) => y[1] - x[1])[0];
      return { id, g: pm.g, other: other?.[0] || null, text: `${id} (group '${pm.g}'${Number.isFinite(pm.near) ? `, ${r3(Math.max(0, pm.near))} m off its surface` : ', nowhere near it'}${other ? `; it covers ${other[1]} vertices of '${other[0]}'` : ''})` };
    });
    const first = rows.find((x) => x.other);
    problems.push({ severity: 'warn', code: 'paint-miss', cost: 0, msg: `${rows.length} paint shape${rows.length > 1 ? 's colour' : ' colours'} nothing: no surface of ${rows.length > 1 ? 'their' : 'its'} own group is inside ${rows.length > 1 ? 'them' : 'it'}: ${rows.slice(0, 8).map((x) => x.text).join(', ')}${rows.length > 8 ? ` +${rows.length - 8} more` : ''}. Paint only reaches its own group: set the group it should colour (edit_shape {id, set:{group}}), move or enlarge it so it overlaps that surface, or remove it.`, ...(first ? { fix: { op: 'edit_shape', id: first.id, set: { group: first.other } } } : {}) });
  }
  // a part named like a bone: GLTF loaders look nodes up by name, so the export has to rename the mesh node
  {
    // (a part that rides the bone it is named after moves with that node either way, and a skinned mesh hangs under no
    // bone at all - the default flesh group 'body' on a rig with a 'body' bone: an info; a rigid part on ANOTHER bone is
    // the confusing one: a warning)
    const ridesOnly = (p, j) => { if (p.rigid === p.name) return true; if (!p.joints) return false; for (let i = 0; i < p.weights.length; i += 4) if (p.joints[i] !== j || p.weights[i] < 0.99) return false; return true; };
    // (a part the merge itself named after the bone it rides is as intended, not a clash)
    const rams = new Set(state.bones.filter((b) => b.piston).flatMap((b) => [b.name, b.piston.rod])); // add_piston's own solids
    const clash = out.filter((p) => index.has(p.name) && !((p.pieces || rams.has(p.name)) && ridesOnly(p, index.get(p.name)))), other = clash.filter((p) => p.rigid && !ridesOnly(p, index.get(p.name)));
    if (clash.length) problems.push({ severity: other.length ? 'warn' : 'info', code: 'name-clash', cost: 0, msg: `${clash.length} part${clash.length > 1 ? 's have' : ' has'} the same name as a bone: ${clash.slice(0, 10).map((p) => `${p.name}${ridesOnly(p, index.get(p.name)) ? '' : ` (rides ${p.rigid && p.rigid !== 'segmented' ? `'${p.rigid}'` : 'other bones'})`}`).join(', ')}${clash.length > 10 ? '...' : ''}. The GLB gives the bone node that name and renames the mesh node '<name>_mesh', so code that looks the part up by name finds the bone${other.length ? '' : ' (here each part rides the bone it is named after, so it moves the same)'}. Rename the part (solid name / shape group) or the bone.` });
    const ptDrops = hullDrops.filter((h) => h.points), ringDrops = hullDrops.filter((h) => h.rings);
    if (ptDrops.length) problems.push({ severity: 'info', code: 'hull-dropped', cost: 0, msg: `${ptDrops.length} hull solid${ptDrops.length > 1 ? 's' : ''} left authored points inside (a hull is convex: points that would make the outline concave do nothing): ${ptDrops.slice(0, 5).map((h) => `${h.name}: ${h.points.slice(0, 3).join(', ')}`).join(' | ')}. For a concave outline use kind 'extrude' with the profile, or two hulls.` });
    // a ring that sinks a few mm inside the hull is noise; a waist filled in by more than ~5 mm (and 4% of the part) is a
    // shape the author asked for and did not get: a warning that costs no score, naming how deep the fill is
    const filled = (h) => h.depth > Math.max(0.005, 0.04 * h.size), cm = (d) => `${+(d * 100).toFixed(1)} cm`;
    if (ringDrops.length) problems.push({ severity: ringDrops.some(filled) ? 'warn' : 'info', code: 'hull-dropped', cost: 0, msg: `${ringDrops.length} ring hull${ringDrops.length > 1 ? 's' : ''} came out with fewer corners than ${ringDrops.length > 1 ? 'their' : 'its'} sections ask for (a ring inside the others, a waist, or points in one plane): ${[...ringDrops].sort((a, b) => b.depth - a.depth).slice(0, 6).map((h) => `${h.name} ${h.got} of ${h.want} (${hullTris(h.got)} tris${h.depth > 0.0005 ? `, filled in up to ${cm(h.depth)} past the authored rings` : ''})`).join(', ')}. A hull is convex: ${ringDrops.some(filled) ? 'the narrow rings sit inside it, so the waist is gone. Split the part at the waist into two hulls (one per bulge), or use a loft.' : 'split a part that narrows into two hulls.'}` });
  }
  // (a piece that merged with nothing is in both lists as itself)
  const unmerged = apart && apart.map((p) => { const m = out.find((q) => q.pieces?.some((x) => x.name === p.name) && q.name !== p.name); return m ? { ...p, mergedAs: m.name } : out.find((q) => q.positions === p.positions) || p; });
  const settle = settleGround(state, unmerged ? [...out, ...unmerged] : out, [edge, ...Object.values(edges)]);
  if (settle.problem) problems.push(settle.problem);
  if (settle.dy) notes.push(`settings.settle: mesh moved ${settle.dy > 0 ? 'up' : 'down'} ${+(Math.abs(settle.dy) * 1000).toFixed(1)} mm so its lowest point sits on the ground (bones and clips unchanged: a part a clip turns can sit up to ${+(Math.abs(settle.dy) * 2000).toFixed(1)} mm off where it would be, one it scales by s, (s - 1) x ${+(Math.abs(settle.dy) * 1000).toFixed(1)} mm)`);
  let tris = 0, verts = 0;
  for (const p of out) { tris += p.indices.length / 3; verts += p.positions.length / 3; if (p.hints) p.owner = p.hints; delete p.hints; }
  // ultra low poly: the budget and, for a faceted model, what each flesh shape became (check: lowpoly)
  const lowpoly = budget != null || facet ? { style: faceted ? 'faceted' : state.shapes.some((s) => (s.mode || 'add') === 'add') ? 'smooth' : 'solids', budget, tris, ...(facet ? { facet: +facet.h.toPrecision(3), solidTris: facet.solidTris, pieces: facet.pieces.map(({ points, ...pc }) => pc), ...(facet.skipped.length ? { skipped: facet.skipped } : {}), ...(facet.dropped.length ? { dropped: facet.dropped } : {}) } : {}) } : null;
  return {
    parts: out, ...(unmerged ? { unmerged } : {}), bones, index, edge, edges, warnings, notes, problems, account, materials: [...matTable.values()], ...(settle.dy ? { settle: settle.dy } : {}), ...(lowpoly ? { lowpoly } : {}),
    stats: { tris, verts, bones: B, parts: out.map((p) => ({ name: p.name, kind: p.kind, tris: p.indices.length / 3, verts: p.positions.length / 3, rigid: p.rigid || undefined })), ms: Date.now() - t0 },
  };
}
