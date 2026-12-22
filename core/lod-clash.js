// LOD clash (check {lodClash: true}, opt-in): the rigid clash test run on every add_lods level in the SAME poses as
// the full mesh (bind, then each clip sampled), reporting what intersects only at LODn. A simplified wheel is no longer
// round, so it sweeps into the arch it cleared; a sweeper brush, a spreader, a beacon or a roof fan whose rings were
// collapsed pokes through its housing as it turns. LOD0's own clashes are the main check's: here a pair is judged by
// what its LODn overlap ADDS over its LOD0 overlap in that pose, so declared and designed overlaps (an axle in its hub)
// cancel out.
//   real intersection or tiny contact: each pair is taken at the pose where it adds the most volume, the added region
//   is cut exactly there (manifold: LODn intersection minus LOD0 intersection) and measured: its volume and its depth
//   (see added()). Below the depth tolerance (default a quarter of the level's error cap, at least 1 mm: shallower than
//   that is the simplifier moving touching surfaces within the error the level is allowed anyway) or the volume
//   tolerance (0.1 cm^3) it is a contact, counted, not listed. check {lodClash: {depth: m, cm3}} sets them.
// Ratio and game levels are tested (their parts are the LOD0 pieces simplified, each a closed shell: core/lod.js
// LOD_PIECES); hull levels (convex hulls grown into each other by design) and proxy levels (boxes) are not.
import { clashCtx, boxPairs, posedPart, hiddenIn, pairOverlap } from './mech-check.js';
import { worldPose, clipSampler } from './anim.js';
import { neighbourOverlaps } from './facet.js';
import { r4 } from './math.js';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { LOD_PIECES } from './lod.js';

export const LOD_CLASH = { rate: 10, maxSamples: 60, cm3: 0.1, minDepth: 0.001, errorShare: 0.25 };

// the level's error cap, as core/lod.js makes it (0.5% of the model's diagonal at LOD1, doubling per level; a game
// level's own error)
function capOf(built, L) {
  if (L.game) return L.error;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of built.parts) for (let i = 0; i < p.positions.length; i++) { const k = i % 3; if (p.positions[i] < lo[k]) lo[k] = p.positions[i]; if (p.positions[i] > hi[k]) hi[k] = p.positions[i]; }
  return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 0.005 * 2 ** (L.level - 1);
}
const growing = (P, w) => P.free && !!w?.s && w.s.some((v) => Math.abs(v - 1) > 1e-3);
// a manifold's surface, for distance queries
function surf(m) {
  const g = m.getMesh(), np = g.numProp, P = new Float32Array((g.vertProperties.length / np) * 3);
  for (let i = 0; i < P.length / 3; i++) for (let c = 0; c < 3; c++) P[i * 3 + c] = g.vertProperties[i * np + c];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.triVerts), 1));
  return { P, bvh: P.length ? new MeshBVH(geo) : null };
}
// The region the LODn pair adds over the LOD0 pair in this pose (exact booleans: LODn intersection minus LOD0
// intersection) -> {v (m^3), depth (m)}. Depth: how far the region reaches into the parts, the largest over its corners
// (a polyhedron's deepest point is a corner) of the distance to the nearer of the two LODn surfaces it is not on, and
// never more than its distance from LOD0's own overlap (a designed overlap that only grew a hair stays a hair).
function added(AN, BN, A0, B0, world) {
  const a = posedPart(AN, world.get(AN.bone.name)), b = posedPart(BN, world.get(BN.bone.name)), xN = a.intersect(b);
  let x = xN, x0 = null;
  if (A0 && B0) {
    const a0 = posedPart(A0, world.get(A0.bone.name)), b0 = posedPart(B0, world.get(B0.bone.name));
    x0 = a0.intersect(b0); a0.delete(); b0.delete();
    if (x0.isEmpty()) { x0.delete(); x0 = null; } else x = xN.subtract(x0);
  }
  const v = x.volume();
  let depth = 0;
  if (v > 0) {
    const R = surf(x), SA = surf(a), SB = surf(b), S0 = x0 ? surf(x0) : null, q = new THREE.Vector3(), hit = {};
    const d = (S) => (S.bvh ? (S.bvh.closestPointToPoint(q, hit), hit.distance) : Infinity);
    for (let i = 0; i < R.P.length; i += 3) {
      q.set(R.P[i], R.P[i + 1], R.P[i + 2]);
      const pen = Math.max(d(SA), d(SB));
      depth = Math.max(depth, S0 ? Math.min(pen, d(S0)) : pen);
    }
  }
  a.delete(); b.delete();
  if (x !== xN) x.delete();
  xN.delete(); x0?.delete();
  return { v, depth };
}

// -> { levels: [{level, kind, tested, depthMm, clashes: [{parts, clip, t, cm3, depthMm, lod0Cm3}], contacts}], skipped, samples, poses, ms }
export function lodClash(state, built, levels, opts = {}) {
  const t0 = Date.now(), o = { ...LOD_CLASH, ...opts }, bones = built.bones;
  const autoOv = (state.settings.overlapNeighbours ?? state.settings.style === 'faceted') ? neighbourOverlaps(bones, built.parts) : [];
  const allowed = [...(state.overlaps || []), ...autoOv], forced = state.audit?.clash || [], free = state.audit?.free || [];
  // poses: bind, then each clip (destruction clips fly debris through debris by design) at rate samples a second
  const poses = [{ clip: null, t: null, world: new Map(bones.map((b) => [b.name, { q: [0, 0, 0, 1], p: b.head }])) }];
  for (const clip of state.clips || []) {
    if (clip.destruction) continue;
    const { fn, duration } = clipSampler(clip, bones), N = Math.min(o.maxSamples, Math.max(6, Math.ceil(duration * o.rate)));
    for (let i = 0; i <= N; i++) { const t = (duration * i) / N; poses.push({ clip: clip.name, t: r4(t), world: worldPose(bones, fn(t)) }); }
  }
  const ctx0 = clashCtx({ bones, parts: built.parts }, allowed, forced, free), out = [], skipped = [];
  try {
    const byName0 = new Map(ctx0.parts.map((P) => [P.name, P]));
    const v0Memo = new Map(); // LOD0 overlap per pose and pair (every level asks for it)
    for (const L of levels) {
      if (L.proxy || L.hull) { skipped.push({ level: L.level, why: L.proxy ? 'proxy (boxes)' : 'hull (convex hulls merged by design)' }); continue; }
      const cap = capOf(built, L), depthTol = o.depth ?? Math.max(o.minDepth, cap * o.errorShare), volTol = o.cm3 * 1e-6;
      const parts = L.parts.map((p) => (p[LOD_PIECES]?.length > 1 ? { ...p, pieces: p[LOD_PIECES] } : p));
      const ctx = clashCtx({ bones, parts }, allowed, forced, free), top = new Map(), contacts = new Set(), tested = new Set(), worst = new Map();
      try {
        poses.forEach((pose, pi) => {
          const { world } = pose;
          for (const pr of boxPairs(ctx, world)) {
            const wa = world.get(pr.A.bone.name), wb = world.get(pr.B.bone.name);
            if (hiddenIn(wa) || hiddenIn(wb)) continue;
            if (!pr.forced && (growing(pr.A, wa) || growing(pr.B, wb))) continue;
            const key = `${pr.A.name}|${pr.B.name}`;
            tested.add(key);
            const vN = pairOverlap(pr, world);
            if (vN <= 1e-12) continue;
            const A0 = byName0.get(pr.A.name), B0 = byName0.get(pr.B.name), mk = `${pi}|${key}`;
            let v0 = v0Memo.get(mk);
            if (v0 == null) { const p0 = A0 && B0 ? ctx0.pair(A0, B0) : null; v0 = p0 ? pairOverlap(p0, world) : 0; v0Memo.set(mk, v0); }
            const extra = vN - v0;
            if (extra <= 1e-12) continue;
            const w = top.get(key);
            if (!w || extra > w.extra) top.set(key, { pr, A0, B0, extra, v0, pi });
          }
        });
        // each pair at the pose where it adds the most volume: the added region cut exactly and measured there
        for (const [key, w] of top) {
          if (w.extra <= volTol) { contacts.add(key); continue; }
          const pose = poses[w.pi], x = added(w.pr.A, w.pr.B, w.A0, w.B0, pose.world);
          if (x.v <= volTol || x.depth < depthTol) { contacts.add(key); continue; }
          worst.set(key, { parts: [w.pr.A.name, w.pr.B.name], clip: pose.clip, t: pose.t, cm3: r4(x.v * 1e6), depth: x.depth, lod0Cm3: r4(w.v0 * 1e6) });
        }
      } finally { ctx.done(); }
      const clashes = [...worst.values()].sort((a, b) => b.depth - a.depth).map(({ depth, ...c }) => ({ ...c, depthMm: +(depth * 1000).toFixed(1) }));
      out.push({ level: L.level, kind: L.game ? `game '${L.game}'` : `ratio ${L.ratio}`, tested: tested.size, errorMm: +(cap * 1000).toFixed(1), depthMm: +(depthTol * 1000).toFixed(1), cm3: o.cm3, clashes, contacts: contacts.size });
    }
  } finally { ctx0.done(); }
  return { levels: out, ...(skipped.length ? { skipped } : {}), poses: poses.length, samples: `bind + ${o.rate} per second per clip (6..${o.maxSamples})`, ms: Date.now() - t0 };
}

// check's lines: a warning per level with pairs that intersect only there (cost 0: the main check scores LOD0, and an
// opt-in test must not move the score), the pairs it found, the tolerances, and what to change
export function lodClashProblems(rep, P) {
  for (const L of rep.levels) {
    if (!L.clashes.length) continue;
    const at = (c) => (c.clip ? `clip '${c.clip}' t=${c.t}s` : 'at rest');
    const list = L.clashes.slice(0, 5).map((c) => `'${c.parts[0]}' / '${c.parts[1]}' ${c.cm3} cm^3, ${c.depthMm} mm deep (${at(c)})`).join('; ');
    P('warn', 'lod-clash', `LOD${L.level} (${L.kind}): ${L.clashes.length} part pair${L.clashes.length > 1 ? 's intersect' : ' intersects'} that ${L.clashes.length > 1 ? 'do' : 'does'} not at LOD0 in the same pose: ${list}${L.clashes.length > 5 ? ` +${L.clashes.length - 5} more (check lodClash.levels)` : ''}. Measured as what this level adds over LOD0's overlap there (volume, and depth = mean thickness of the added region); ${L.contacts} more pair${L.contacts === 1 ? ' only touches' : 's only touch'} (under ${L.depthMm} mm deep or ${L.cm3} cm^3: surfaces the simplifier moved within its ${L.errorMm} mm error). The simplified part is no longer round or no longer clears its neighbour: give the pair clearance at LOD0 of about ${L.errorMm} mm, give the level more triangles (a larger fraction, or add_lods minTris for small parts such as beacons and fan hubs), or try add_lods simplify:'quadric'. Render it: render {lod: ${L.level}, clip, t}.`, undefined, { cost: 0 });
  }
}
