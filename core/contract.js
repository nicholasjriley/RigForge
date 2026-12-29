// The game contract: declared once (the `contract` op, or a project file), measured on every build, exported with the
// GLB. It replaces the per-faction verify scripts that measured the same things by hand and the tables of numbers that
// were copied from hand-over notes into the game.
//   measure(state, built, {moves})   -> meta: what the model IS (sizes, per-clip bounds, channels, moves, points, materials)
//   evaluate(state, built, {rep})    -> { pass, lines: [{name, pass, value}], meta }: the contract as PASS / FAIL lines
// Every measure walks the frames the GLB carries (clipFrames: 30 fps, springs simulated), with skinned vertices and
// scale keys honoured. The lines are separate from check's quality score.
import { clipFrames } from './springs.js';
import { heldAtRest } from './restclip.js';
import { skinPart, clipSampler } from './anim.js';
import { quatRotate, quatMul, quatInv, sub } from './math.js';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const glob = (g) => new RegExp('^' + String(g).split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
export const matcher = (pats) => { const rs = [pats ?? []].flat().map(glob); return (n) => rs.some((r) => r.test(n)); };
const r3 = (x) => Math.round(x * 1000) / 1000, r4 = (x) => Math.round(x * 1e4) / 1e4;
const fix = (x, n = 2) => (x == null || !Number.isFinite(x) ? '-' : Number(x).toFixed(n));

// ---------- posed geometry (rotation, translation AND scale; skinned parts through linear-blend skinning) ----------
const atRest = (J, h) => !J.s && Math.abs(J.q[3]) > 1 - 1e-12 && Math.abs(J.p[0] - h[0]) + Math.abs(J.p[1] - h[1]) + Math.abs(J.p[2] - h[2]) < 1e-9;
// posed vertex positions of one part in world pose W (a Float32Array; the part's own array when nothing moved it)
export function posedPositions(part, bones, byBone, W) {
  if (part.rigid && part.rigid !== 'segmented' && byBone.has(part.rigid)) {
    const J = W.get(part.rigid), h = byBone.get(part.rigid).head;
    if (atRest(J, h)) return part.positions;
    const P = part.positions, out = new Float32Array(P.length), s = J.s;
    for (let i = 0; i < P.length; i += 3) {
      const d = [P[i] - h[0], P[i + 1] - h[1], P[i + 2] - h[2]], r = quatRotate(J.q, s ? [d[0] * s[0], d[1] * s[1], d[2] * s[2]] : d);
      out[i] = r[0] + J.p[0]; out[i + 1] = r[1] + J.p[1]; out[i + 2] = r[2] + J.p[2];
    }
    return out;
  }
  return part.weights ? skinPart(part, bones, W) : part.positions;
}
function boxOf(P) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let c = 0; c < 3; c++) { const v = P[i + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  return { lo, hi };
}
const grow = (a, b) => { for (let c = 0; c < 3; c++) { if (b.lo[c] < a.lo[c]) a.lo[c] = b.lo[c]; if (b.hi[c] > a.hi[c]) a.hi[c] = b.hi[c]; } return a; };
const emptyBox = () => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });

// A measuring context over one build: bind boxes per part, posed boxes per frame (cached per clip).
export function measurer(state, built) {
  const { bones, parts } = built, byBone = new Map(bones.map((b) => [b.name, b]));
  const bind = parts.map((p) => boxOf(p.positions));
  const M = {
    state, built, bones, byBone, parts, bind,
    clip: (n) => state.clips.find((c) => c.name === n) || null,
    frames: (c) => clipFrames(bones, typeof c === 'string' ? M.clip(c) : c, { settings: state.settings }),
    posed: (p, W) => posedPositions(p, bones, byBone, W),
    // per-part boxes in pose W
    boxes(W) { return parts.map((p, i) => { const P = M.posed(p, W); return P === p.positions ? bind[i] : boxOf(P); }); },
    // bounds of the parts `keep(part)` lets through; boxes from M.boxes(W) (or bind)
    bounds(boxes = bind, keep = null) { const b = emptyBox(); parts.forEach((p, i) => { if (!keep || keep(p)) grow(b, boxes[i]); }); return b; },
    // a bind-pose point on a bone, carried to pose W (scale honoured)
    carry(W, bone, pt) { const J = W.get(bone), h = byBone.get(bone).head, d = sub(pt, h), r = quatRotate(J.q, J.s ? [d[0] * J.s[0], d[1] * J.s[1], d[2] * J.s[2]] : d); return [r[0] + J.p[0], r[1] + J.p[1], r[2] + J.p[2]]; },
    // bones in the subtree under `root` (root included)
    under(root) { const s = new Set(); for (const b of bones) for (let x = b; x; x = byBone.get(x.parent)) if (x.name === root) { s.add(b.name); break; } return s; },
    _clipBoxes: new Map(),
    // every frame of a clip: [{t, boxes}]
    clipBoxes(c) { if (!M._clipBoxes.has(c.name)) { const F = M.frames(c); M._clipBoxes.set(c.name, F.worlds.map((W, i) => ({ t: F.times[i], boxes: M.boxes(W) }))); } return M._clipBoxes.get(c.name); },
  };
  return M;
}

// Does triangle (a, b, c) meet the axis-aligned box centre o, half-extents h? (separating axes: Akenine-Moller)
export function triBox(o, h, a, b, c) {
  const v = [[a[0] - o[0], a[1] - o[1], a[2] - o[2]], [b[0] - o[0], b[1] - o[1], b[2] - o[2]], [c[0] - o[0], c[1] - o[1], c[2] - o[2]]];
  for (let k = 0; k < 3; k++) if (Math.min(v[0][k], v[1][k], v[2][k]) > h[k] || Math.max(v[0][k], v[1][k], v[2][k]) < -h[k]) return false;
  const e = [[v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], [v[2][0] - v[1][0], v[2][1] - v[1][1], v[2][2] - v[1][2]], [v[0][0] - v[2][0], v[0][1] - v[2][1], v[0][2] - v[2][2]]];
  for (const f of e) for (let k = 0; k < 3; k++) {
    // axis = unit k cross f
    const ax = k === 0 ? [0, -f[2], f[1]] : k === 1 ? [f[2], 0, -f[0]] : [-f[1], f[0], 0];
    const p = v.map((q) => q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2]), r = h[0] * Math.abs(ax[0]) + h[1] * Math.abs(ax[1]) + h[2] * Math.abs(ax[2]);
    if (Math.min(...p) > r || Math.max(...p) < -r) return false;
  }
  const n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
  const d = n[0] * v[0][0] + n[1] * v[0][1] + n[2] * v[0][2], r = h[0] * Math.abs(n[0]) + h[1] * Math.abs(n[1]) + h[2] * Math.abs(n[2]);
  return Math.abs(d) <= r;
}

// The bones a clip's GLB animation has channels for (the same rule as the export: a rotation that leaves identity, a
// translation that leaves rest, or a scale that leaves its rest scale, 0 for a bone hidden at rest, in any frame; and what
// a clip of the rest pose holds, add_clip holdRest). This is what layers in an engine.
export function clipChannels(bones, frames, clip = null) {
  const par = bones.map((b) => (b.parent ? bones.findIndex((x) => x.name === b.parent) : -1));
  const rest = bones.map((b, i) => (par[i] < 0 ? b.head : sub(b.head, bones[par[i]].head)));
  const moved = new Set();
  for (const W of frames.worlds) bones.forEach((b, i) => {
    if (moved.has(b.name)) return;
    const w = W.get(b.name), pw = par[i] < 0 ? null : W.get(bones[par[i]].name);
    const q = pw ? quatMul(quatInv(pw.q), w.q) : w.q, t = w.lt || (pw ? quatRotate(quatInv(pw.q), sub(w.p, pw.p)) : w.p), l = Math.hypot(...q), s = w.ls || w.s || [1, 1, 1], r = b.hideAtRest ? 0 : 1;
    if (Math.abs(q[3] / l) < 1 - 1e-7 || Math.hypot(t[0] - rest[i][0], t[1] - rest[i][1], t[2] - rest[i][2]) > 1e-6 || Math.abs(s[0] - r) + Math.abs(s[1] - r) + Math.abs(s[2] - r) > 1e-6) moved.add(b.name);
  });
  if (!moved.size && clip) for (const h of heldAtRest(bones, clip)) moved.add(h.bone);
  return [...moved];
}
// The bones a clip keys by hand (keys, quats, moves, positions, scales).
export function keyedBones(clip) { return [...new Set(['keys', 'quats', 'moves', 'positions', 'scales'].flatMap((k) => Object.keys(clip?.[k] || {})))]; }

// Surface area per material name.
export function materialAreas(built) {
  const table = built.materials || [], out = {};
  for (const p of built.parts) {
    const P = p.positions, I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const mi = p.mats ? (p.mats[b] === p.mats[c] ? p.mats[b] : p.mats[a]) : -1, name = table[mi]?.name || (p.kind === 'solid' ? 'hard' : 'flesh');
      const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      out[name] = (out[name] || 0) + Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
    }
  }
  return out;
}

// Visible surface area per material, at bind: materialAreas without the faces nobody sees.
//   - downward faces lying on the ground (a slab's underside, the soles of planted feet),
//   - surface buried inside another closed part (a team-colour plate around a thicker core plate shows only its rim;
//     a face pressed flat against another part counts as buried too).
// Only triangles whose box meets another part's box are tested; each is sampled at up to 144 points (one jittered point
// per sub-triangle, nudged 1 mm outward) against the other parts by ray parity: a BVH for a big part, every triangle for
// a small one (a box solid). Marks (open decals) hide nothing.
// -> { areas: {material: visible m2}, hidden: {ground, buried} (m2) }
const DIR = (() => { const d = [0.1234, 0.9871, 0.0712], l = Math.hypot(...d); return d.map((x) => x / l); })();
export function visibleMaterialAreas(built, { groundY = 0, groundTol = 0.01, eps = 0.001, samples = 10000, maxSub = 12 } = {}) {
  const table = built.materials || [], areas = {}, hidden = { ground: 0, buried: 0 };
  // (a part merged per bone (settings.mergeSolids / mergeByMaterial) is tested piece by piece: its pieces overlap)
  const parts = built.parts.filter((p) => p.indices?.length).flatMap((p) => (p.pieces?.length > 1 ? p.pieces.map((pc) => ({
    kind: pc.kind || p.kind, decal: p.decal, positions: p.positions.subarray(pc.v0 * 3, (pc.v0 + pc.nv) * 3), mats: p.mats?.subarray(pc.v0, pc.v0 + pc.nv),
    indices: Uint32Array.from(p.indices.subarray(pc.i0, pc.i0 + pc.ni), (i) => i - pc.v0) })) : [p]));
  const NP = parts.length, bx = new Float64Array(NP * 6); // lo xyz, hi xyz per part
  parts.forEach((p, j) => { const b = boxOf(p.positions); for (let k = 0; k < 3; k++) { bx[j * 6 + k] = b.lo[k]; bx[j * 6 + 3 + k] = b.hi[k]; } });
  let totalArea = 0;
  for (const p of parts) { const P = p.positions, I = p.indices; for (let t = 0; t < I.length; t += 3) totalArea += triArea(P, I[t], I[t + 1], I[t + 2]); }
  const cell2 = totalArea / samples; // about a sample per cell^2 of the surface near other parts, at most 144 per triangle
  const occ = parts.map((p) => !p.decal);
  const bvhs = new Map(), ray = new THREE.Ray(), hits = [];
  const bvhOf = (j) => {
    if (!bvhs.has(j)) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(parts[j].positions, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(parts[j].indices), 1)); bvhs.set(j, new MeshBVH(g)); }
    return bvhs.get(j);
  };
  // the ray (x,y,z) + t DIR against triangle t of part j (Moller-Trumbore, both sides): its t, or -1
  const hitTri = (P, I, t, x, y, z) => {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const px = DIR[1] * e2z - DIR[2] * e2y, py = DIR[2] * e2x - DIR[0] * e2z, pz = DIR[0] * e2y - DIR[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) return -1;
    const inv = 1 / det, sx = x - P[a], sy = y - P[a + 1], sz = z - P[a + 2], u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (DIR[0] * qx + DIR[1] * qy + DIR[2] * qz) * inv;
    if (v < 0 || u + v > 1) return -1;
    const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return d > 0 ? d : -1;
  };
  const inside = (j, x, y, z) => {
    const o = j * 6;
    if (x < bx[o] || y < bx[o + 1] || z < bx[o + 2] || x > bx[o + 3] || y > bx[o + 4] || z > bx[o + 5]) return false;
    hits.length = 0;
    const I = parts[j].indices;
    if (I.length <= 96 * 3) { const P = parts[j].positions; for (let t = 0; t < I.length; t += 3) { const d = hitTri(P, I, t, x, y, z); if (d > 0) hits.push(d); } }
    else { ray.origin.set(x, y, z); ray.direction.set(DIR[0], DIR[1], DIR[2]); for (const h of bvhOf(j).raycast(ray, THREE.DoubleSide)) hits.push(h.distance); }
    hits.sort((p, q) => p - q);
    let n = 0; for (let k = 0; k < hits.length; k++) if (!k || hits[k] - hits[k - 1] > 1e-7) n++; // (a hit on a shared edge counts once)
    return n % 2 === 1;
  };
  const near = [];
  parts.forEach((p, pi) => {
    const P = p.positions, I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const mi = p.mats ? (p.mats[b] === p.mats[c] ? p.mats[b] : p.mats[a]) : -1, name = table[mi]?.name || (p.kind === 'solid' ? 'hard' : 'flesh');
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], e1x = P[b * 3] - ax, e1y = P[b * 3 + 1] - ay, e1z = P[b * 3 + 2] - az, e2x = P[c * 3] - ax, e2y = P[c * 3 + 1] - ay, e2z = P[c * 3 + 2] - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, nl = Math.hypot(nx, ny, nz), area = nl / 2;
      if (!(area > 0)) continue;
      if (ny / nl < -0.7 && Math.max(ay, ay + e1y, ay + e2y) <= groundY + groundTol) { hidden.ground += area; continue; }
      const lx = Math.min(ax, ax + e1x, ax + e2x) - eps, ly = Math.min(ay, ay + e1y, ay + e2y) - eps, lz = Math.min(az, az + e1z, az + e2z) - eps;
      const hx = Math.max(ax, ax + e1x, ax + e2x) + eps, hy = Math.max(ay, ay + e1y, ay + e2y) + eps, hz = Math.max(az, az + e1z, az + e2z) + eps;
      near.length = 0;
      for (let j = 0, o = 0; j < NP; j++, o += 6) if (j !== pi && occ[j] && bx[o] <= hx && bx[o + 1] <= hy && bx[o + 2] <= hz && bx[o + 3] >= lx && bx[o + 4] >= ly && bx[o + 5] >= lz) near.push(j);
      let seen = area;
      if (near.length) {
        const m = Math.max(1, Math.min(maxSub, Math.ceil(Math.sqrt(area / cell2)))); // m x m sub-triangles
        const ox = (nx / nl) * eps, oy = (ny / nl) * eps, oz = (nz / nl) * eps;
        // (seeded by the triangle's own vertices, not its place in the index buffer: a BVH elsewhere in check reorders
        // the triangles of a part in place)
        let tot = 0, hid = 0, seed = (Math.imul(Math.min(a, b, c) + 1, 7919) ^ Math.imul(Math.max(a, b, c) + 1, 104729) ^ Math.imul(a + b + c + pi + 1, 15485863)) >>> 0;
        // one point per sub-triangle, jittered inside it (a fixed seed per triangle: the same doc measures the same).
        // (the sub-triangle centres lined up with the edges of boxes, and a 0.8 m square on a 1 m face read as 0.56)
        const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; seed ^= seed >>> 12; return (seed >>> 0) / 4294967296; };
        for (let u = 0; u < m; u++) for (let v = 0; u + v < m; v++) for (let up = 0; up < 2; up++) {
          if (up && u + v >= m - 1) continue;
          // corners of the sub-triangle in (s, r) barycentric units of 1/m: upright (u,v) (u+1,v) (u,v+1), inverted
          // (u+1,v) (u,v+1) (u+1,v+1); a uniform point in it
          let ra = rnd(), rb = rnd(); if (ra + rb > 1) { ra = 1 - ra; rb = 1 - rb; }
          const s = up ? (u + 1 - rb) / m : (u + ra) / m, r = up ? (v + 1 - ra) / m : (v + rb) / m;
          const x = ax + e1x * s + e2x * r + ox, y = ay + e1y * s + e2y * r + oy, z = az + e1z * s + e2z * r + oz;
          tot++;
          for (const j of near) if (inside(j, x, y, z)) { hid++; break; }
        }
        seen = area * (1 - hid / tot);
        hidden.buried += area - seen;
      }
      areas[name] = (areas[name] || 0) + seen;
    }
  });
  for (const b of bvhs.values()) b.geometry?.dispose?.();
  return { areas, hidden };
}
function triArea(P, a, b, c) {
  const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
  return Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
}

// (ops.js resolvePoint, repeated here because ops.js imports this file at load time)
function contactPoint(byBone, ref) {
  if (Array.isArray(ref)) return ref.map(Number);
  if (ref && typeof ref === 'object') { const p = contactPoint(byBone, ref.at); return p && p.map((v, i) => v + (ref.offset?.[i] || 0)); }
  const m = /^(.+)\.(head|tail|mid)$/.exec(ref) || /^(.+)@(-?[\d.]+)$/.exec(ref), b = m && byBone.get(m[1]);
  if (!b) return null;
  const t = m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : m[2] === 'mid' ? 0.5 : Number(m[2]);
  return b.head.map((v, i) => v + (b.tail[i] - v) * t);
}

// One move: {clip, kind, metresPerLoop?, contacts?: [bone | {bone, at}], plant?: 0.004, wheels?: [{bone, radius}]}
// -> seconds (the baked loop length), metresPerLoop, moveRate (m/s), and for planted contacts the skate: how far a
// planted point wanders from the ground speed while it is down (the in-place clip, with the ground moving back at v).
export function measureMove(M, m) {
  const c = M.clip(m.clip);
  if (!c) return { ...m, error: `no clip '${m.clip}'` };
  const F = M.frames(c), T = F.times, seconds = T[T.length - 1];
  const out = { clip: m.clip, kind: m.kind || 'move', seconds: r4(seconds), loop: c.loop !== false };
  const names = (m.contacts || (/^(walk|run|hop|waddle|trot|gait)$/.test(m.kind || '') ? ['toes.L', 'toes.R', 'foot.L', 'foot.R'].filter((n) => M.byBone.has(n)).slice(0, 2) : [])).map((x) => (typeof x === 'string' ? { bone: x } : x)).filter((x) => M.byBone.has(x.bone));
  // root travel (a root-motion clip) is ground speed by definition
  const root = M.bones.find((b) => !b.parent && !b.control), z0 = root ? F.worlds[0].get(root.name).p[2] : 0, z1 = root ? F.worlds[T.length - 1].get(root.name).p[2] : 0;
  let mpl = m.metresPerLoop ?? (Math.abs(z1 - z0) > 1e-4 ? z1 - z0 : null);
  // {bone, at}: at is a bind-pose point [x,y,z] or a point ref ("toes.L.tail", "foot.L@0.5"); default the bone's head,
  // or with move contactAt 'tail' (written into new contract ops) its tail: the sole / toe tip, which stays down through
  // heel-peel while the ankle (a foot bone's head) lifts
  const points = names.map((x) => contactPoint(M.byBone, x.at ?? `${x.bone}.${m.contactAt === 'tail' ? 'tail' : 'head'}`));
  const bad = points.indexOf(null);
  if (bad >= 0) return { ...out, error: `contact on '${names[bad].bone}': at ${JSON.stringify(names[bad].at)} is not a point (use [x,y,z], "bone.head", ".tail", ".mid" or "bone@0.5")` };
  const tracks = names.map((x, i) => ({ ...x, restY: points[i][1], pos: F.worlds.map((W) => M.carry(W, x.bone, points[i])) }));
  const plant = m.plant ?? 0.004, segs = [];
  for (const k of tracks) {
    let seg = null;
    const close = () => { if (seg && seg.i.length > 1) segs.push(seg); seg = null; };
    k.pos.forEach((p, i) => { if (p[1] < k.restY + plant) (seg ||= { k, i: [] }).i.push(i); else close(); });
    close();
  }
  // no declared distance: the planted points themselves say how fast the ground goes by (least squares over each spell)
  if (segs.length) {
    let num = 0, den = 0;
    for (const s of segs) { const n = s.i.length, tm = s.i.reduce((a, i) => a + T[i], 0) / n, zm = s.i.reduce((a, i) => a + s.k.pos[i][2], 0) / n; for (const i of s.i) { num += (T[i] - tm) * (s.k.pos[i][2] - zm); den += (T[i] - tm) ** 2; } }
    const v = den > 0 ? -num / den : 0;
    out.measuredSpeed = r3(v);
    if (mpl == null) mpl = v * seconds;
    const vv = mpl / seconds;
    let skate = 0, planted = 0;
    for (const s of segs) {
      let zl = Infinity, zh = -Infinity, xl = Infinity, xh = -Infinity;
      for (const i of s.i) { const z = s.k.pos[i][2] + vv * T[i], x = s.k.pos[i][0]; zl = Math.min(zl, z); zh = Math.max(zh, z); xl = Math.min(xl, x); xh = Math.max(xh, x); }
      skate = Math.max(skate, zh - zl, xh - xl); planted += s.i.length;
    }
    out.skateMm = +(skate * 1000).toFixed(1); out.plantedFrames = planted; out.contacts = names.map((x) => x.bone);
  }
  if (m.wheels?.length) {
    // turns from the solved pose of every baked frame: the wheel's rotation relative to its parent, its per-frame steps
    // summed (signed about the first step's axis). Quaternion keys, set_joint followers and number keys all count; the
    // endpoints alone read 0 for a key that ends where it starts (one full turn).
    const ident = [0, 0, 0, 1];
    out.wheels = m.wheels.map((w) => {
      const b = M.byBone.get(w.bone);
      if (!b) return { bone: w.bone, turns: 0, metres: 0, error: `no bone '${w.bone}'` };
      const rel = F.worlds.map((W) => { const q = W.get(w.bone)?.q || ident, pq = (b.parent && W.get(b.parent)?.q) || ident; return quatMul(quatInv(pq), q); });
      let deg = 0, ref = null, maxStep = 0;
      for (let i = 1; i < rel.length; i++) {
        const dq = quatMul(rel[i], quatInv(rel[i - 1])), s = dq[3] < 0 ? -1 : 1, ww = Math.min(1, Math.abs(dq[3])), ang = 2 * Math.acos(ww) * 180 / Math.PI;
        if (ang < 1e-6) continue;
        const ax = [dq[0] * s, dq[1] * s, dq[2] * s], n = Math.hypot(...ax) || 1;
        if (!ref) ref = ax.map((v) => v / n);
        deg += Math.sign(ax[0] * ref[0] + ax[1] * ref[1] + ax[2] * ref[2] || 1) * ang; maxStep = Math.max(maxStep, ang);
      }
      const r = { bone: w.bone, turns: r3(deg / 360), metres: r3((Math.abs(deg) / 360) * 2 * Math.PI * w.radius) };
      if (maxStep > 150) r.note = `turns ${r3(maxStep)} deg in one 1/30 s frame: too fast to count (the wheel aliases); slow the spin or lengthen the clip`;
      return r;
    });
    if (mpl == null && out.wheels.length) mpl = out.wheels[0].metres;
    if (mpl != null) out.rimErrMm = +(Math.max(...out.wheels.map((w) => Math.abs(w.metres - Math.abs(mpl)))) * 1000).toFixed(1);
  }
  if (mpl != null) { out.metresPerLoop = r3(mpl); out.moveRate = r3(mpl / seconds); }
  for (const k of ['flyRate', 'note', 'style']) if (m[k] != null) out[k] = m[k];
  return out;
}

// What the model is: sizes at bind, per-clip extents (every frame), channels, moves, points, materials.
// moves: the contract's, else a doc's legacy `moves` list (bird generators wrote one into the rig.json).
export function measure(state, built, { moves = null, M = measurer(state, built) } = {}) {
  const C = state.contract || {};
  const skipG = matcher(C.ground?.skip), skipF = matcher(C.footprint?.skip);
  const keepG = (p) => !skipG(p.name) && !(p.rigid && skipG(p.rigid)), keepF = (p) => !skipF(p.name) && !(p.rigid && skipF(p.rigid));
  // sizes at bind are of what shows at bind: effect parts and add_bone rest:'hidden' parts are scaled away there (a
  // lamp's light cone failed its size line). A model that is nothing but such parts is measured whole.
  const shown = (p) => !(p.rigid && M.byBone.get(p.rigid)?.hideAtRest);
  const all = M.bounds(undefined, M.parts.some(shown) ? shown : null);
  const meta = {
    units: 'm', up: '+Y', forward: '+Z',
    tris: built.stats.tris, bones: built.stats.bones,
    size: { height: r3(all.hi[1] - Math.min(0, all.lo[1])), top: r3(all.hi[1]), lowest: r4(all.lo[1]), width: r3(all.hi[0] - all.lo[0]), length: r3(all.hi[2] - all.lo[2]), halfX: r3(Math.max(-all.lo[0], all.hi[0])), halfZ: r3(Math.max(-all.lo[2], all.hi[2])), span: r3(2 * Math.max(-all.lo[0], all.hi[0])) },
    clips: {},
  };
  const worst = { halfX: [meta.size.halfX, 'bind'], halfZ: [meta.size.halfZ, 'bind'], top: [meta.size.top, 'bind'], lowest: [all.lo[1], 'bind'] };
  // footprint {min, max} or {center}: the box itself (each side and where it peaks), not only the half-extents
  const boxed = !!(C.footprint && (C.footprint.min || C.footprint.max || C.footprint.center));
  const fb = boxed ? (() => { const b0 = M.bounds(undefined, (p) => shown(p) && keepF(p)); return { x0: [b0.lo[0], 'bind'], x1: [b0.hi[0], 'bind'], z0: [b0.lo[2], 'bind'], z1: [b0.hi[2], 'bind'] }; })() : null;
  for (const c of state.clips) {
    const F = M.frames(c), fr = M.clipBoxes(c);
    const row = { seconds: r4(F.times[F.times.length - 1]), frames: F.times.length, loop: c.loop !== false, lowest: Infinity, lowestAt: 0, top: -Infinity, halfX: 0, halfZ: 0, span: 0 };
    for (const f of fr) {
      const g = M.bounds(f.boxes, keepG), fp = M.bounds(f.boxes, keepF), a = M.bounds(f.boxes);
      if (g.lo[1] < row.lowest) {
        row.lowest = g.lo[1]; row.lowestAt = f.t;
        // which part is lowest (for the ground line's detail; not exported, so the meta stays as it was)
        let lp = -1; M.parts.forEach((p, i) => { if (keepG(p) && (lp < 0 || f.boxes[i].lo[1] < f.boxes[lp].lo[1])) lp = i; });
        (M.lowestPart ||= {})[c.name] = lp >= 0 ? M.parts[lp].name : null;
      }
      row.top = Math.max(row.top, a.hi[1]); row.span = Math.max(row.span, 2 * Math.max(-a.lo[0], a.hi[0]));
      const hx = Math.max(-fp.lo[0], fp.hi[0]), hz = Math.max(-fp.lo[2], fp.hi[2]);
      if (fb && C.footprint?.clips?.[c.name] !== false) {
        const at = `${c.name} t=${fix(f.t)}`;
        if (fp.lo[0] < fb.x0[0]) fb.x0 = [fp.lo[0], at]; if (fp.hi[0] > fb.x1[0]) fb.x1 = [fp.hi[0], at];
        if (fp.lo[2] < fb.z0[0]) fb.z0 = [fp.lo[2], at]; if (fp.hi[2] > fb.z1[0]) fb.z1 = [fp.hi[2], at];
      }
      if (hx > row.halfX) { row.halfX = hx; row.halfXAt = f.t; }
      if (hz > row.halfZ) { row.halfZ = hz; row.halfZAt = f.t; }
    }
    const at = (t) => `${c.name} t=${fix(t)}`;
    if (C.footprint?.clips?.[c.name] !== false) { if (row.halfX > worst.halfX[0]) worst.halfX = [row.halfX, at(row.halfXAt)]; if (row.halfZ > worst.halfZ[0]) worst.halfZ = [row.halfZ, at(row.halfZAt)]; }
    if (row.top > worst.top[0]) worst.top = [row.top, c.name];
    row.channels = clipChannels(M.bones, F, c);
    meta.clips[c.name] = { seconds: row.seconds, frames: row.frames, loop: row.loop, lowest: r4(row.lowest), lowestAt: r3(row.lowestAt), top: r3(row.top), halfX: r3(row.halfX), halfZ: r3(row.halfZ), span: r3(row.span), channels: row.channels };
  }
  meta.footprint = { halfX: r3(worst.halfX[0]), halfZ: r3(worst.halfZ[0]), at: [worst.halfX[1], worst.halfZ[1]] };
  if (fb) Object.assign(meta.footprint, { min: [r3(fb.x0[0]), r3(fb.z0[0])], max: [r3(fb.x1[0]), r3(fb.z1[0])], minAt: [fb.x0[1], fb.z0[1]], maxAt: [fb.x1[1], fb.z1[1]] });
  // points: named bones (muzzle, door...) at bind, plus declared world points (a dock point)
  meta.points = {};
  for (const n of ['muzzle', ...(C.bones?.runtime || [])]) if (M.byBone.has(n)) meta.points[n] = M.byBone.get(n).head.map(r3);
  for (const [n, p] of Object.entries(C.points || {})) {
    if (p.bone && M.byBone.has(p.bone)) meta.points[n] = (p.end === 'tail' ? M.byBone.get(p.bone).tail : M.byBone.get(p.bone).head).map(r3);
    else if (Array.isArray(p.at)) meta.points[n] = p.at.length === 2 ? [p.at[0], 0, p.at[1]] : p.at;
  }
  for (const l of C.lanes || []) meta.points[l.name || 'door'] = [l.at[0], 0, l.at[1]];
  const mv = C.moves || moves || [];
  if (mv.length) meta.moves = mv.map((m) => { const o = measureMove(M, m); if (/^(fly|hover|soar|flap|glide)$/.test(o.kind)) o.lowestY = meta.clips[o.clip]?.lowest; return o; });
  meta.materials = Object.fromEntries(Object.entries(materialAreas(built)).map(([k, v]) => [k, r3(v)]));
  if (C.facts) meta.facts = C.facts;
  // attach_module sidecars (a kiss rig's key map): what the game reads beside the model
  if (state.modules?.length) meta.modules = state.modules.map((m) => ({ kind: m.kind, ...m.sidecar }));
  return meta;
}

// contract.footprint -> {hx, hz, tol} (centred on the origin), with box: lo [x, z], hi [x, z] for {min, max} or {center}.
// hx / hz of an off-centre box are its nearest edges' distances from the origin (what a turret's yaw sweep must keep).
function footprintBox(F) {
  const tol = F.tol ?? 1e-3;
  if (F.min || F.max) { const lo = F.min, hi = F.max; return { box: true, lo, hi, hx: Math.max(0, Math.min(-lo[0], hi[0])), hz: Math.max(0, Math.min(-lo[1], hi[1])), tol }; }
  const hx = F.half?.[0] ?? F.size[0] / 2, hz = F.half?.[1] ?? F.size[1] / 2;
  if (!F.center) return { hx, hz, tol };
  const lo = [F.center[0] - hx, F.center[1] - hz], hi = [F.center[0] + hx, F.center[1] + hz];
  return { box: true, lo, hi, hx: Math.max(0, Math.min(-lo[0], hi[0])), hz: Math.max(0, Math.min(-lo[1], hi[1])), tol };
}
// a spec value -> [min, max]: [a, b] | {target, tol} (tol a fraction, default 0.1) | {min} | {max} | number (+-10%)
function range(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'number') return [v * 0.9, v * 1.1];
  if (v.target != null) { const t = v.tol ?? 0.1; return [v.target * (1 - t), v.target * (1 + t)]; }
  return [v.min ?? -Infinity, v.max ?? Infinity];
}
const inRange = (x, [a, b]) => x >= a - 1e-9 && x <= b + 1e-9;
// Is a loop of `seconds` a whole number of frames at fps? Within 1e-3 of a frame, or within the 4-decimal rounding of
// a whole-frame length (0.3333 / 0.3667 s are 10 / 11 frames at 30 fps).
export const wholeFrames = (seconds, fps) => { const f = seconds * fps, n = Math.round(f); return n >= 1 && (Math.abs(f - n) <= 1e-3 || Math.abs(seconds - n / fps) <= 0.5e-4 + 1e-9); };
const showRange = ([a, b]) => (a === -Infinity ? `<= ${r3(b)}` : b === Infinity ? `>= ${r3(a)}` : `${r3(a)}..${r3(b)}`);

// The contract as PASS / FAIL lines. rep: check's report so far (for the audit's seams).
export function evaluate(state, built, { rep = null, moves = null } = {}) {
  const C = state.contract || {};
  const M = measurer(state, built), meta = measure(state, built, { moves, M });
  const lines = [], L = (name, pass, value) => lines.push({ name, pass: !!pass, value: String(value) });
  const clipNames = state.clips.map((c) => c.name);

  // ---- ground: at bind and in every frame of every clip (scale keys and skinning included)
  if (C.ground !== false) {
    const G = C.ground || {}, tol = G.tol ?? 0.005, y0 = G.y ?? 0;
    if (G.bind !== false) L(`sits on the ground at bind (lowest point y = ${y0} +- ${tol})`, Math.abs(meta.size.lowest - y0) <= tol, `lowest ${fix(meta.size.lowest, 4)}`);
    const bad = [], seen = [];
    for (const c of state.clips) {
      const rule = G.clips?.[c.name], m = meta.clips[c.name];
      if (rule === false) { seen.push(`${c.name} not tested`); continue; }
      if (rule && rule.min != null) { if (m.lowest < rule.min - 1e-9) bad.push(`${c.name} lowest ${fix(m.lowest, 3)} at t=${fix(m.lowestAt)} (must stay above ${rule.min})`); else seen.push(`${c.name} >= ${rule.min} (${fix(m.lowest, 2)})`); continue; }
      if (m.lowest < y0 - (rule?.tol ?? tol)) bad.push(`${c.name} ${fix(m.lowest, 4)} at t=${fix(m.lowestAt)}${M.lowestPart?.[c.name] ? ` ('${M.lowestPart[c.name]}')` : ''}`); else seen.push(`${c.name} ${fix(m.lowest, 4)}`);
    }
    if (state.clips.length) L('nothing under the ground in any frame of any clip', !bad.length, bad.length ? bad.join('; ') : seen.join(', '));
  }
  // ---- footprint: every frame, and a turret at every heading
  const FP = C.footprint ? footprintBox(C.footprint) : null;
  if (FP) {
    const f = meta.footprint, t3 = fix(FP.tol, 3);
    if (!FP.box) L(`fits the ${r3(FP.hx * 2)} x ${r3(FP.hz * 2)} footprint in every frame of every clip`, f.halfX <= FP.hx + FP.tol && f.halfZ <= FP.hz + FP.tol, `half-extent x ${fix(f.halfX, 3)} (${f.at[0]}) vs limit ${fix(FP.hx, 3)} + tol ${t3}, z ${fix(f.halfZ, 3)} (${f.at[1]}) vs limit ${fix(FP.hz, 3)} + tol ${t3}`);
    else {
      // an off-centre footprint: each side of the measured box against its own edge
      const sides = [['x min', f.min[0], FP.lo[0], -1, f.minAt[0]], ['x max', f.max[0], FP.hi[0], 1, f.maxAt[0]], ['z min', f.min[1], FP.lo[1], -1, f.minAt[1]], ['z max', f.max[1], FP.hi[1], 1, f.maxAt[1]]];
      const over = sides.filter(([, m, e, sg]) => sg * (m - e) > FP.tol);
      L(`fits the footprint x ${r3(FP.lo[0])}..${r3(FP.hi[0])}, z ${r3(FP.lo[1])}..${r3(FP.hi[1])} in every frame of every clip`, !over.length, `x ${fix(f.min[0], 3)}..${fix(f.max[0], 3)}, z ${fix(f.min[1], 3)}..${fix(f.max[1], 3)} vs limit x ${fix(FP.lo[0], 3)}..${fix(FP.hi[0], 3)}, z ${fix(FP.lo[1], 3)}..${fix(FP.hi[1], 3)} (+- tol ${t3})${over.length ? `; past: ${over.map(([n, m, e, , at]) => `${n} ${fix(m, 3)} by ${fix(Math.abs(m - e), 3)} (${at})`).join(', ')}` : ''}`);
    }
    for (const sw of [C.yawSweep].flat().filter(Boolean)) {
      const bone = typeof sw === 'string' ? sw : sw.bone, step = sw.step || 10;
      if (!M.byBone.has(bone)) { L(`footprint holds at every heading of '${bone}'`, false, `no bone '${bone}'`); continue; }
      const on = M.under(bone), b = M.byBone.get(bone);
      let wx = [0, 0], wz = [0, 0];
      for (let a = 0; a < 360; a += step) {
        // the bone turned about the vertical through its head, everything under it carried rigidly (at the bind pose)
        const h = (a * Math.PI) / 360, q = [0, Math.sin(h), 0, Math.cos(h)];
        for (const p of M.parts) {
          const riders = p.rigid && p.rigid !== 'segmented' ? on.has(p.rigid) : p.joints && on.has(M.bones[p.joints[0]]?.name);
          if (!riders) continue;
          for (let i = 0; i < p.positions.length; i += 3) { const r = quatRotate(q, [p.positions[i] - b.head[0], 0, p.positions[i + 2] - b.head[2]]); const x = Math.abs(r[0] + b.head[0]), z = Math.abs(r[2] + b.head[2]); if (x > wx[0]) wx = [x, a]; if (z > wz[0]) wz = [z, a]; }
        }
      }
      L(`footprint holds at every heading of '${bone}' (0..360)`, wx[0] <= FP.hx + FP.tol && wz[0] <= FP.hz + FP.tol, `parts on '${bone}': half-extent x ${fix(wx[0], 3)} (yaw ${wx[1]}), z ${fix(wz[0], 3)} (yaw ${wz[1]}) vs limit x ${fix(FP.hx, 3)}, z ${fix(FP.hz, 3)} + tol ${fix(FP.tol, 3)}${FP.box ? ' (the half-extents of the nearest edges of the off-centre footprint)' : ''}`);
    }
  }
  // ---- spec sizes
  for (const [k, spec] of Object.entries(C.size || {})) {
    if (k === 'span') {
      const sp = typeof spec === 'object' && !Array.isArray(spec) ? spec : { target: spec }, rg = Array.isArray(spec) ? spec : range(sp), cl = sp.clip;
      const v = cl ? meta.clips[cl]?.span : Math.max(meta.size.span, ...Object.values(meta.clips).map((m) => m.span));
      L(`span ${showRange(rg)} m${cl ? ` in '${cl}'` : ' (widest frame of any clip)'}`, v != null && inRange(v, rg), v == null ? `no clip '${cl}'` : `${fix(v)} m`);
      continue;
    }
    // height (and top) is the top y above y=0, ground:false or not (saved contracts rely on it); tall is the model's own
    // height, top minus lowest point (a wall lamp 0.24 tall hung at 1.05 has height 1.29, tall 0.24)
    const tall = meta.size.top - meta.size.lowest;
    const v = { height: meta.size.top, top: meta.size.top, tall, length: meta.size.length, width: meta.size.width }[k];
    if (v == null) { L(`size.${k}`, false, 'unknown size (height, top, tall, length, width, span)'); continue; }
    L(`${k} ${showRange(range(spec))} m at bind`, inRange(v, range(spec)), `${fix(v)} m${k !== 'tall' && k !== 'length' && k !== 'width' && Math.abs(meta.size.lowest) > 0.01 ? ` (the top above y=0; the model itself is ${fix(tall)} m tall, lowest point ${fix(meta.size.lowest)}: size.tall measures that)` : ''}`);
  }
  // ---- bones
  const B = C.bones || {};
  for (const n of B.runtime || []) L(`runtime bone '${n}'`, M.byBone.has(n) && !n.includes('.'), !M.byBone.has(n) ? 'missing' : n.includes('.') ? 'has a dot (three.js strips dots from node names)' : `at ${JSON.stringify(M.byBone.get(n).head.map(r3))}`);
  for (const n of B.unkeyed || []) { const by = clipNames.filter((c) => meta.clips[c].channels.includes(n)); L(`no clip animates '${n}' (the game drives it)`, !by.length, by.length ? `animated by ${by.join(', ')}` : 'free'); }
  // ---- clips: required, durations, whole-frame loops, layering, chains
  const K = C.clips || {};
  const req = Array.isArray(K.required) ? Object.fromEntries(K.required.map((n) => [n, {}])) : K.required || {};
  for (const [n, want] of Object.entries(req)) {
    const c = M.clip(n), w = typeof want === 'number' ? { duration: want } : want || {}, dur = c ? c.duration ?? meta.clips[n]?.seconds : null; // (a procedural clip stores no duration)
    const okD = !c || w.duration == null || Math.abs(dur - w.duration) <= w.duration * (w.tol ?? 0.25), okL = !c || w.loop == null || (c.loop !== false) === w.loop;
    L(`clip '${n}'${w.duration != null ? ` ~${w.duration} s` : ''}${w.loop != null ? (w.loop ? ', loops' : ', plays once') : ''}`, c && okD && okL, c ? `${dur} s, ${c.loop === false ? 'once' : 'loops'}; animates ${meta.clips[n].channels.slice(0, 12).join(', ') || 'nothing'}${meta.clips[n].channels.length > 12 ? '...' : ''}` : `missing (clips: ${clipNames.join(', ') || 'none'})`);
  }
  if (K.wholeFrames !== false && state.clips.some((c) => c.loop !== false)) {
    // (durations are kept to 4 decimals, so 10 frames at 30 fps is 0.3333 s = 9.999 frames: anything within that
    // rounding of a whole frame passes, and the suggested length is the 4-decimal one, which then passes too)
    const off = state.clips.filter((c) => c.loop !== false && !c.procedural).map((c) => { const fps = c.fps ?? state.settings.fps ?? 30, f = c.duration * fps, n = Math.max(1, Math.round(f)); return wholeFrames(c.duration, fps) ? null : `${c.name} ${c.duration} s is ${fix(f, 2)} frames at ${fps} fps (use ${r4(n / fps)})`; }).filter(Boolean);
    L('loop lengths are whole frames', !off.length, off.join('; ') || 'all whole');
  }
  for (const [pat, rule] of Object.entries(K.layering || {})) {
    const is = matcher(pat);
    for (const c of state.clips.filter((x) => is(x.name))) {
      const ch = meta.clips[c.name].channels;
      if (rule.never) { const hit = ch.filter(matcher(rule.never)); L(`'${c.name}' does not animate ${[rule.never].flat().join(', ')}`, !hit.length, hit.join(', ') || 'clear'); }
      if (rule.only) { const ok = matcher(rule.only), extra = ch.filter((b) => !ok(b)); L(`'${c.name}' animates only ${[rule.only].flat().join(', ')}`, !extra.length, extra.join(', ') || ch.join(', ') || 'nothing'); }
      if (rule.under) { const sub2 = new Set([rule.under].flat().flatMap((r) => [...M.under(r)])), extra = ch.filter((b) => !sub2.has(b)); L(`'${c.name}' animates only bones under ${[rule.under].flat().join(', ')}`, !extra.length, extra.join(', ') || ch.join(', ') || 'nothing'); }
    }
  }
  if (K.chains?.length) {
    const seams = rep?.mech?.audit?.seams || [], bad = (rep?.problems || []).filter((p) => p.code === 'clip-seam');
    L(`clips chain without a pop (${K.chains.map((c) => (Array.isArray(c) ? c.slice(0, 2) : [c.from, c.to]).join(' -> ')).join(', ')})`, !bad.length, bad.length ? bad.map((p) => p.msg).join(' | ').slice(0, 400) : seams.length ? `worst ${Math.max(...seams.map((s) => s.mm))} mm / ${Math.max(...seams.map((s) => s.deg))} deg` : 'tested by the audit');
  }
  // ---- lanes (a door's walk-out lane) and pads
  for (const ln of C.lanes || []) {
    const name = ln.name || 'door', [dx, dz] = ln.at, hw = (ln.width ?? 1.4) / 2, y0 = ln.y0 ?? 0.3, y1 = ln.height ?? 3, back = ln.back ?? 0.5;
    const zEnd = ln.to ?? (FP ? (FP.box ? FP.hi[1] : FP.hz) + 0.01 : dz + 4);
    // (triangles against the lane box, not vertices: a wall panel whose corners straddle the lane still blocks it)
    const zA = Math.min(dz - back, zEnd), zB = Math.max(dz - back, zEnd), eps = 1e-4;
    const lo = [dx - hw + eps, y0 + eps, zA + eps], hi = [dx + hw - eps, y1 - eps, zB - eps], bc = lo.map((v, i) => (v + hi[i]) / 2), bh = lo.map((v, i) => (hi[i] - v) / 2);
    const isDoor = (p) => (ln.doors || []).some((d) => p.rigid === d || p.name === d || p.name.startsWith(`${d}_`) || M.under(d).has(p.rigid));
    const hitsIn = (W, skipDoors) => {
      const hits = new Map();
      M.parts.forEach((p, pi) => {
        if (skipDoors && isDoor(p)) return;
        const P = W ? M.posed(p, W) : p.positions;
        if (P === p.positions) { const b = M.bind[pi]; if ([0, 1, 2].some((k) => b.lo[k] > hi[k] || b.hi[k] < lo[k])) return; }
        const I = p.indices, V = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        let n = 0;
        for (let t = 0; t < I.length; t += 3) if (triBox(bc, bh, V(I[t]), V(I[t + 1]), V(I[t + 2]))) n++;
        if (n) hits.set(p.name, n);
      });
      return hits;
    };
    const show = (h) => (h.size ? [...h].slice(0, 8).map(([n, c]) => `${n} (${c} tris)`).join(', ') : 'clear');
    const h1 = hitsIn(null, true);
    L(`${name} lane clear at bind${ln.doors?.length ? ' (its door parts aside)' : ''}: x ${fix(dx - hw)}..${fix(dx + hw)}, z ${fix(dz - back)}..${fix(zEnd)}, y ${y0}..${y1}`, !h1.size, show(h1));
    const oc = ln.open ?? (M.clip('open') ? 'open' : null);
    if (oc && M.clip(oc)) { const F = M.frames(oc), h2 = hitsIn(F.worlds[F.worlds.length - 1], false); L(`${name} lane completely clear at the end of '${oc}'`, !h2.size, show(h2)); }
  }
  for (const pd of C.pads || []) {
    const [cx, cz] = pd.center || [0, 0], hits = new Map();
    for (const p of M.parts) for (let i = 0; i < p.positions.length; i += 3) if (Math.hypot(p.positions[i] - cx, p.positions[i + 2] - cz) < pd.radius && p.positions[i + 1] > (pd.above ?? 1.2)) hits.set(p.name, (hits.get(p.name) || 0) + 1);
    L(`${pd.name || 'pad'} clear (nothing above ${pd.above ?? 1.2} m within ${pd.radius} m of [${cx}, ${cz}])`, !hits.size, hits.size ? [...hits].slice(0, 8).map(([n, c]) => `${n} (${c})`).join(', ') : 'clear');
  }
  for (const [n, p] of Object.entries(C.points || {})) {
    if (p.bone) { L(`point '${n}' on bone '${p.bone}'`, M.byBone.has(p.bone), M.byBone.has(p.bone) ? JSON.stringify(meta.points[n]) : 'missing bone'); continue; }
    if (p.outside && FP) { const q = meta.points[n]; L(`point '${n}' is outside the footprint`, FP.box ? q[0] < FP.lo[0] || q[0] > FP.hi[0] || q[2] < FP.lo[1] || q[2] > FP.hi[1] : Math.abs(q[0]) > FP.hx || Math.abs(q[2]) > FP.hz, JSON.stringify(q)); }
  }
  // ---- materials: team tint present on real area; forbidden names absent
  // (the share is of the VISIBLE surface: faces buried inside other parts and undersides on the ground do not count;
  // meta.materials stays the area of every face)
  const MT = C.materials || {}, areas = meta.materials, reqMats = [MT.require ?? []].flat();
  if (reqMats.length) {
    const vis = visibleMaterialAreas(built, { groundY: C.ground?.y ?? 0 }), va = vis.areas, total = Object.values(va).reduce((a, b) => a + b, 0) || 1;
    const hiddenTxt = vis.hidden.ground + vis.hidden.buried > 0.0005 ? `; not counted: ${fix(vis.hidden.buried, 2)} m2 buried in other parts, ${fix(vis.hidden.ground, 2)} m2 of undersides on the ground` : '';
    for (const want of reqMats) {
      const is = matcher(want), hit = Object.keys(areas).filter((k) => is(k)), a = hit.reduce((s, k) => s + (va[k] || 0), 0), min = MT.minArea ?? 0.002;
      L(`team material ${want} on visible area (>= ${(min * 100).toFixed(1)}% of the surface)`, a / total >= min, hit.length ? `${hit.map((k) => `${k} ${fix(va[k] || 0, 3)} m2 visible (of ${fix(areas[k], 3)})`).join(', ')} = ${((100 * a) / total).toFixed(1)}% of ${fix(total, 2)} m2 visible${hiddenTxt}` : `not used (materials: ${Object.keys(areas).join(', ')})`);
    }
  }
  for (const no of [MT.forbid ?? []].flat()) { const is = matcher(no), hit = Object.keys(areas).filter(is); L(`no ${no} material`, !hit.length, hit.join(', ') || 'none'); }
  // ---- budgets
  const BU = C.budget || {};
  if (BU.tris != null) L(`triangles <= ${BU.tris}`, built.stats.tris <= BU.tris, `${built.stats.tris} tris`);
  if (BU.bones != null) L(`bones <= ${BU.bones}`, built.stats.bones <= BU.bones, `${built.stats.bones} bones`);
  // ---- moves
  for (const m of meta.moves || []) {
    if (m.error) { L(`move '${m.clip}'`, false, m.error); continue; }
    const src = (C.moves || moves || []).find((x) => x.clip === m.clip) || {};
    if (m.skateMm != null) { const lim = src.maxSkateMm ?? 10; L(`'${m.clip}' feet do not skate (<= ${lim} mm while planted)`, m.skateMm <= lim, `${m.skateMm} mm over ${m.plantedFrames} planted frames at ${m.moveRate} m/s (${m.metresPerLoop} m per ${m.seconds} s loop)`); }
    if (m.rimErrMm != null) { const lim = src.maxRimErrMm ?? 10, still = m.wheels.every((w) => !w.metres); L(`'${m.clip}' wheels roll at ground speed (rim error <= ${lim} mm per loop)`, m.rimErrMm <= lim && !still, `${m.rimErrMm} mm; ${m.wheels.map((w) => `${w.bone} ${w.turns} turns = ${w.metres} m${w.note ? ` (${w.note})` : ''}${w.error ? ` (${w.error})` : ''}`).join(', ')}${still ? '; no wheel turns in this clip (key the wheel bones, or name the bones that spin)' : ''}`); }
    if (src.minLift != null) L(`'${m.clip}' stays ${src.minLift} m up`, (m.lowestY ?? -Infinity) >= src.minLift, `lowest ${fix(m.lowestY, 3)}`);
  }
  const fails = lines.filter((l) => !l.pass);
  // (each failure keeps what was measured, as check shows it: "nothing under the ground ...: work -0.0159 at t=1.13")
  meta.contract = { declared: !!state.contract, pass: !fails.length, passed: lines.length - fails.length, total: lines.length, fails: fails.map((l) => `${l.name}: ${l.value}`) };
  return { pass: !fails.length, lines, meta };
}

// ---------- the op ----------
const KEYS = ['class', 'ground', 'footprint', 'yawSweep', 'size', 'bones', 'clips', 'materials', 'budget', 'lanes', 'pads', 'points', 'moves', 'facts'];
export const CONTRACT_OPS = {
  contract: {
    group: 'build',
    summary: 'Declare the game contract once; check then measures it on every build as PASS / FAIL lines (separate from the score) and export_glb writes the measured numbers into the GLB (scene extras.rigforge) and <out>.meta.json: sizes, footprint and lowest point in every frame of every clip (scale keys and skinning included), span, moveRate and foot skate per move, muzzle / door / dock points, clip channels, material areas. A later contract merges over an earlier one field by field (a project file declares the faction contract, the doc adds its own sizes). Declared runtime bones no longer count as unused bones.',
    params: {
      class: { type: 'string', desc: 'A label for the kind of asset ("unit", "building", "turret"); exported.' },
      ground: { type: 'object|false', desc: '{y: 0, tol: 0.005, bind: true, clips: {fly: {min: 1.0}, dive: false}, skip: [part or bone patterns]}: the lowest point is on the ground at bind and never under it in any frame of any clip. Per clip: {min} = must stay that high (airborne), {tol}, or false = not tested. bind:false for an aircraft modelled in the air. false = no ground test.' },
      footprint: { type: 'object', desc: '{size: [x, z]} full size (or half: [hx, hz]) centred on the origin, or off-centre: {min: [x, z], max: [x, z]} (a nose at +0.50, a tail at -0.45: min [-0.3, -0.45], max [0.3, 0.5]) or {size, center: [x, z]}; tol (metres added to every edge, default 0.001), clips: {name: false}, skip: [patterns]: every part stays inside in every frame of every clip. The line prints the measured extent next to the limit and tol.' },
      yawSweep: { type: 'any', desc: 'A bone name or {bone, step: 10}: everything on that bone stays inside the footprint at any heading (the game turns it).' },
      size: { type: 'object', desc: 'Spec sizes: {height, tall, length, width, span}. height (alias top) is the highest y above y=0, also with ground:false; tall is the model\'s own height, top minus its lowest point (a wall lamp 0.24 tall hung at y=1.05: height 1.29, tall 0.24). Each [min, max], {target, tol} (tol a fraction, default 0.1), {min} / {max}, or a number (+-10%). span: {target, tol, clip: "fly"} is 2 x the widest |x| in that clip (no clip = any clip).' },
      bones: { type: 'object', desc: '{runtime: ["yaw","pitch","muzzle"], unkeyed: ["yaw"]}: runtime bones must exist with no dot in the name; unkeyed bones have no channel in any clip (the game drives them).' },
      clips: { type: 'object', desc: '{required: {idle: {duration: 4, tol: 0.25, loop: true}, fire: {loop: false}} (or a list of names), layering: {idle: {never: ["door*","yaw"]}, open: {only: ["door*"]}, fire: {under: "pitch"}}, chains: [["deploy","work"]] (seams, tested by the audit), wholeFrames: true}. Layering is measured on the channels the GLB carries.' },
      materials: { type: 'object', desc: '{require: ["*_signal"], minArea: 0.002, forbid: ["*_lips"]}: team-tint materials on at least that share of the VISIBLE surface (faces buried inside other parts and undersides lying on the ground do not count; meta.materials keeps the area of every face); forbidden ones absent.' },
      budget: { type: 'object', desc: '{tris, bones}.' },
      lanes: { type: 'array', desc: '[{name: "door", at: [x, z], width: 1.4, height: 3, y0: 0.3, back: 0.5, to: z (default the footprint edge), doors: ["door"], open: "open"}]: the walk-out lane from a door point is clear at bind (door parts aside) and completely clear at the end of the open clip.' },
      pads: { type: 'array', desc: '[{name, center: [x, z], radius, above: 1.2}]: nothing above that height within the radius (a landing pad centre).' },
      points: { type: 'object', desc: '{dock: {at: [x, z], outside: true}, muzzle: {bone: "muzzle"}}: named points exported in the metadata; outside = must lie outside the footprint.' },
      moves: { type: 'array', desc: '[{clip, kind: walk|hop|run|fly|wheel, metresPerLoop?, contacts?: ["toes.L","toes.R"] or [{bone, at}], contactAt?: "head" | "tail", plant: 0.004, maxSkateMm: 10, wheels?: [{bone, radius}], minLift?}]: per move clip the baked loop seconds, metres per loop, moveRate (m/s) and, for planted contacts on the in-place clip, the skate (how far a planted point wanders from ground speed). With no metresPerLoop the planted points give the speed. A contact is measured at at (a bind-pose point [x,y,z] or a joint ref like "toes.L.tail"), else at the bone\'s tail with contactAt "tail" (the sole / toe tip; written into new contract ops), else at its head (the ankle of a foot bone, which lifts at heel-peel and reads as skate). Walk kinds with no contacts use toes.L/R, else foot.L/R.' },
      facts: { type: 'object', desc: 'Free-form generator facts exported as they are (what a writeMeta sidecar used to carry).' },
    },
    example: { op: 'contract', class: 'building', footprint: { size: [14, 14] }, yawSweep: 'yaw', size: { height: [12, 14.5] }, bones: { runtime: ['yaw', 'muzzle'], unkeyed: ['yaw'] }, clips: { required: { idle: 4, open: 1.2 }, layering: { idle: { never: ['door'] }, open: { only: ['door'] } } }, materials: { require: ['eu_signal'] }, budget: { tris: 20000 }, lanes: [{ at: [3.5, 1], width: 1.4, doors: ['door'] }] },
    apply(state, p) {
      const { op, ...def } = p;
      for (const k of Object.keys(def)) if (!KEYS.includes(k)) throw new Error(`contract: unknown field '${k}' (fields: ${KEYS.join(', ')})`);
      if (def.footprint) {
        const F = def.footprint, v2 = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
        if (F.min != null || F.max != null) {
          if (!v2(F.min) || !v2(F.max)) throw new Error('contract.footprint: min and max are both [x, z] (the box corners), e.g. {min: [-0.3, -0.45], max: [0.3, 0.5]}');
          if (F.min[0] >= F.max[0] || F.min[1] >= F.max[1]) throw new Error('contract.footprint: min must be below max on x and on z');
          if (F.size != null || F.half != null || F.center != null) throw new Error('contract.footprint: give min / max, or size (or half) with an optional center, not both');
        } else {
          if (!(Array.isArray(F.size) || Array.isArray(F.half))) throw new Error('contract.footprint: {size: [x, z]} or {half: [hx, hz]}, optionally with center: [x, z]; or {min: [x, z], max: [x, z]} for an off-centre box');
          if (F.center != null && !v2(F.center)) throw new Error('contract.footprint.center: [x, z]');
        }
      }
      for (const l of def.lanes || []) if (!Array.isArray(l?.at) || l.at.length !== 2) throw new Error('contract.lanes: each needs at: [x, z] (the door point)');
      for (const m of def.moves || []) {
        if (!m || typeof m.clip !== 'string') throw new Error('contract.moves: each needs clip');
        if (m.contactAt != null && !['head', 'tail'].includes(m.contactAt)) throw new Error("contract.moves.contactAt: 'head' or 'tail' (where on each contact bone the planted point sits, unless the contact gives its own at)");
      }
      for (const pd of def.pads || []) if (!(pd?.radius > 0)) throw new Error('contract.pads: each needs radius');
      const prev = state.contract || {}, next = { ...prev };
      // one level of merge: {size:{height}} in the doc adds to {size:{span}} from the project; lists replace
      for (const [k, v] of Object.entries(def)) next[k] = v && typeof v === 'object' && !Array.isArray(v) && prev[k] && typeof prev[k] === 'object' && !Array.isArray(prev[k]) ? { ...prev[k], ...v } : v;
      state.contract = next;
      // chains are seams: the audit tests them (and a contract line reports them)
      if (def.clips?.chains?.length) state.audit = { ...(state.audit || {}), chains: [...(state.audit?.chains || []), ...def.clips.chains.filter((c) => !(state.audit?.chains || []).some((x) => JSON.stringify(x) === JSON.stringify(c)))] };
      return { contract: Object.keys(next) };
    },
  },
};
