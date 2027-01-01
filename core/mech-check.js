// Mechanical checks (called from check.js): rigid parts that collide when a joint goes to its limit or during a clip,
// IK targets that can't be reached, clips that drive a joint past its limit, and CSG solids with no bone that end up
// bent like skin. Clash volumes are exact (manifold boolean intersection of the posed rigid parts).
import { manifold } from './build.js';
import { worldPose, clipSampler } from './anim.js';
import { jointType, axisOf, constraintsOf, twistAngle } from './rig.js';
import { clipFrames } from './springs.js';
import { clipReport } from './mech.js';
import { quatRotate, quatInv, quatMul, quatAxisAngle, sub, add, dist, r4, DEG, mirrorName, cross, dot, scale, norm } from './math.js';
import { runAudit } from './mech-audit.js';
import { autoOverlaps, kindFix, kindSay } from './jointkinds.js';

const W = await manifold();
export const MECH_LIMITS = { clashFrac: 0.04, clashAbs: 2e-6 }; // extra overlap > 4% of the smaller part (and > 2 cm^3)
// an undeclared overlap under the clash limit is reported as clash-small only above this (5 cm^3): joints in rigged
// models overlap by fractions of a cm^3 by design, and a line for each of those is noise
const CLASH_SMALL_FLOOR = 5e-6;

// Flex motions for a bone that has a joint (check.js uses these instead of the generic bend/twist by role).
//   hinge: to its min and max (or +-60 without limits), about its own axis only; ball: each limited axis to its ends;
//   slide/fixed: nothing to bend.  Returns null for a free bone (= use the role-based test).
export function jointMotions(b) {
  const t = jointType(b);
  if (t === 'free') return null;
  if (t === 'fixed' || t === 'slide') return [];
  if (t === 'hinge') {
    const a = axisOf(b), lo = b.joint.min ?? -60, hi = b.joint.max ?? 60;
    return [lo, hi].filter((d) => Math.abs(d) > 0.5).map((d) => ({ q: quatAxisAngle(a, d * DEG), deg: Math.round(d), label: `hinge ${d > 0 ? '+' : ''}${Math.round(d)}` }));
  }
  const L = b.joint.limits || {}, out = [];
  for (const [k, ax] of [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]]) {
    const r = L[k] || [-40, 40];
    for (const d of r) if (Math.abs(d) > 0.5) out.push({ q: quatAxisAngle(ax, d * DEG), deg: Math.round(d), label: `ball ${k} ${d > 0 ? '+' : ''}${Math.round(d)}` });
  }
  return out;
}

// ---------- rigid parts as manifolds ----------
// A merged part (settings.mergeByMaterial / mergeSolids) is many closed shells that touch and overlap. Each is closed on
// its own and they are unioned: welded as one mesh, the corners two pieces share joined them into a solid that was not
// their union, and parts clashed in clear air. A piece that is not closed (a mark) is left out, not the whole part.
export function partManifold(part) {
  const list = shellsOf(part);
  if (list.length <= 1) return list[0] || null;
  const all = W.Manifold.union(list);
  for (const m of list) m.delete();
  return all;
}
function shellsOf(part) {
  const list = part.pieces?.length > 1
    ? part.pieces.map((p) => closedManifold(part.positions.slice(p.v0 * 3, (p.v0 + p.nv) * 3), part.indices.slice(p.i0, p.i0 + p.ni), p.v0))
    : [closedManifold(part.positions, part.indices)];
  return list.filter(Boolean);
}
// a part for the clash test. A merged one keeps its shells apart (a pair then intersects only those that are near each
// other) and unions them only if something asks for the whole part.
function testable(part, head) {
  const list = shellsOf(part);
  if (!list.length) return null;
  if (list.length === 1) return { m: list[0], vol: list[0].volume() };
  let all = null, vol = null;
  return {
    shells: list.map((m) => { const b = m.boundingBox(); return { m, lo: [...b.min], hi: [...b.max], bone: head }; }),
    get m() { if (!all) { all = W.Manifold.union(list); vol = all.volume(); } return all; },
    get vol() { if (vol == null) void this.m; return vol; },
    dispose() { for (const m of list) m.delete(); all?.delete(); },
  };
}
function closedManifold(P, indices, first = 0) {
  // solids arrive unwelded (flat shading): weld by exact position so manifold sees a closed surface
  const n = P.length / 3, key = new Map(), remap = new Uint32Array(n), verts = [];
  for (let i = 0; i < n; i++) {
    const k = `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]}`;
    let j = key.get(k);
    if (j === undefined) { j = verts.length / 3; key.set(k, j); verts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    remap[i] = j;
  }
  const tri = new Uint32Array(indices.length);
  for (let i = 0; i < tri.length; i++) tri[i] = remap[indices[i] - first];
  try {
    const mesh = new W.Mesh({ numProp: 3, vertProperties: Float32Array.from(verts), triVerts: tri });
    mesh.merge();
    const m = new W.Manifold(mesh);
    if (m.status() !== 'NoError' || m.isEmpty()) { m.delete(); return null; }
    return m;
  } catch { return null; }
}
// Rigid parts that sit on flesh at bind (eyes on a stalk, a core buried in a gel body), for mech_audit connectivity:
// a flesh group is a link, not only touching rigid geometry. A part counts only where the flesh under it is skinned
// to the part's own bone, an ancestor of it or its child, so the flesh carries it in every pose (a part that rides a
// bone the flesh does not follow drifts off it, and is still tested). -> [{flesh: name, parts: [ctx part index]}]
export function fleshContacts(built, parts, gap) {
  const bones = built.bones, byName = new Map(bones.map((b) => [b.name, b])), out = [];
  const chainOf = (b) => { const s = new Set(); for (let x = b; x; x = byName.get(x.parent)) s.add(x.name); return s; };
  for (const F of built.unmerged || built.parts) {
    if (F.rigid || !F.weights || !F.indices?.length) continue;
    const P = F.positions, n = P.length / 3, near = [];
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i + c]); hi[c] = Math.max(hi[c], P[i + c]); }
    const pad = Math.max(gap, 0.01);
    for (const R of parts) {
      if (R.fx || R.lo.some((x, c) => x > hi[c] + gap) || R.hi.some((x, c) => x < lo[c] - gap)) continue;
      // the dominant bones of the flesh vertices nearest the part (within pad of its box, or of the closest skin when
      // the part is buried deeper than that)
      const doms = new Set(), dv = new Float32Array(n);
      let dmin = Infinity;
      for (let i = 0; i < n; i++) {
        let d2 = 0; for (let c = 0; c < 3; c++) { const v = P[i * 3 + c], e = Math.max(0, R.lo[c] - v, v - R.hi[c]); d2 += e * e; }
        dv[i] = Math.sqrt(d2); if (dv[i] < dmin) dmin = dv[i];
      }
      const band = Math.max(pad, dmin + 0.01);
      for (let i = 0; i < n; i++) {
        if (dv[i] > band) continue;
        let k0 = 0; for (let k = 1; k < 4; k++) if (F.weights[i * 4 + k] > F.weights[i * 4 + k0]) k0 = k;
        doms.add(bones[F.joints[i * 4 + k0]]?.name);
      }
      if (!doms.size) continue;
      const chain = chainOf(R.bone);
      if (![...doms].some((d) => chain.has(d) || byName.get(d)?.parent === R.bone.name)) continue;
      near.push(R);
    }
    if (!near.length) continue;
    const fm = closedManifold(P, F.indices);
    if (!fm) continue;
    // touching the skin, or buried in the flesh (minGap measures surface to surface, so a core inside reads far off)
    const hit = near.filter((R) => { try { if (R.m.minGap(fm, gap) < gap) return true; const x = R.m.intersect(fm), v = x.volume(); x.delete(); return v > 1e-9; } catch { return false; } });
    fm.delete();
    if (hit.length) out.push({ flesh: F.name, group: F.group, parts: hit.map((R) => R.i) });
  }
  return out;
}
const mat = (q, t) => {
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, t[0], t[1], t[2], 1];
};

const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
// allowed: the doc's allow_overlap list [{a, b, why, max?}] (parts that are meant to interpenetrate). A rule with max
// (cm^3) keeps the pair under test: it is reported only when its overlap passes that volume.
// A rule's side names a part (or a * pattern over part names), or a bone (aBone/bBone: every rigid part on it).
// forced (mech_audit clash: [[a, b], ...]): pairs tested whatever allow_overlap, free or an effect bone says (kissing
// lips are free and allowed through their door, but a door flapping into them mid-clip is still a clash).
// a part merged per bone (settings.mergeByMaterial / mergeSolids) still answers to the names of the pieces in it, so
// declarations written before the merge keep holding
export const partHas = (P, re) => re.test(P.name) || !!P.also?.some((n) => re.test(n));
const sideTest = (g, isBone) => { const re = globRe(g); return isBone ? (P) => P.bone.name === g : (P) => partHas(P, re); };
// free: mech_audit's free patterns (effects detached by design: a pour stream, falling drops, petals). While a clip
// grows or shrinks one with scale keys it is an effect passing through what it pours into, not a clashing part.
export function clashCtx(built, allowed = [], forcedPairs = [], free = []) {
  const { bones } = built;
  const freeRe = [free].flat().filter((x) => typeof x === 'string').map(globRe);
  const rules = allowed.map((r) => ({ a: sideTest(r.a, r.aBone), b: sideTest(r.b, r.bBone), max: r.max ?? null, why: r.why }));
  const meets = (A, B) => (r) => (r.a(A) && r.b(B)) || (r.a(B) && r.b(A));
  // merged parts carry several pieces, each with its own declaration: their allowances add up
  const ruleFor = (A, B) => {
    if ((!A.also || A.alias) && (!B.also || B.alias)) return rules.find(meets(A, B));
    const hit = rules.filter(meets(A, B));
    return hit.length ? { ...hit[0], max: hit.some((r) => r.max == null) ? null : hit.reduce((s, r) => s + r.max, 0) } : undefined;
  };
  const forced = forcedPairs.map(([a, b]) => ({ a: globRe(a), b: globRe(b) }));
  const forcedFor = (A, B) => forced.some((r) => (partHas(A, r.a) && partHas(B, r.b)) || (partHas(B, r.a) && partHas(A, r.b)));
  const forcedName = (n) => forced.some((r) => r.a.test(n) || r.b.test(n));
  const byName = new Map(bones.map((b) => [b.name, b]));
  const parts = [];
  for (const p of built.unmerged || built.parts) {
    if (!p.rigid || !byName.has(p.rigid)) continue;
    const own = byName.get(p.rigid), fx = !!(own.fx || own.hideAtRest || own.ropeOf); // (links lie in their ring and on what they touch: add_rope keeps them off the body)
    if (fx && !forcedName(p.name)) continue; // effect parts (fx bones, bones hidden at rest) pass through things by design
    const solid = testable(p, byName.get(p.rigid));
    if (!solid) continue;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.positions.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p.positions[i + c]); hi[c] = Math.max(hi[c], p.positions[i + c]); }
    // settings.auditPieces hands over the pieces as they were before merging: each also answers to its merged part's name
    const also = p.mergedAs && p.mergedAs !== p.name ? [p.mergedAs] : p.pieces?.map((x) => x.name).filter((n) => n !== p.name), P = { name: p.name, ...(also?.length ? { also, ...(p.mergedAs ? { alias: true } : {}) } : {}) };
    // (assigned onto the solid, not spread from it: spreading would run the lazy union)
    parts.push(Object.assign(solid, { i: parts.length, ...P, bone: byName.get(p.rigid), lo, hi, ...(fx ? { fx: true } : {}), ...(freeRe.some((r) => partHas(P, r)) ? { free: true } : {}) }));
  }
  // pairs that may touch: different bones, not the two halves of one piston. Made on demand: a tracked vehicle has
  // hundreds of parts, so a pose only looks at the pairs whose posed boxes meet (sweep along x in boxPairs).
  const pistonPair = (a, b) => a.aim?.target === b.name || b.aim?.target === a.name;
  // links of one track (add_track) are a chain: they meet at their pins by design, and how far the chain may kink is a
  // property of the loop, not of a joint pushed to a limit on its own, so they are not tested against each other
  const linkOf = new Map();
  for (const b of bones) if (b.track) for (const l of b.track.links) linkOf.set(l, b.track.name);
  const sameTrack = (a, b) => linkOf.has(a.name) && linkOf.get(a.name) === linkOf.get(b.name);
  const cache = new Map(), N = parts.length;
  const pair = (A, B) => {
    if (A.i > B.i) [A, B] = [B, A];
    const k = A.i * N + B.i;
    let p = cache.get(k);
    if (p === undefined) {
      // (an add_clip visible bone only hides its parts: they sit on its parent bone as far as touching goes)
      const sameBone = A.bone === B.bone || (A.bone.vis || B.bone.vis ? ((A.bone.vis && byName.get(A.bone.parent)) || A.bone) === ((B.bone.vis && byName.get(B.bone.parent)) || B.bone) : false);
      const force = !sameBone && forcedFor(A, B);
      const rule = force ? null : sameBone || pistonPair(A.bone, B.bone) || sameTrack(A.bone, B.bone) || A.fx || B.fx ? true : ruleFor(A, B);
      p = rule && (rule === true || rule.max == null) ? null : { A, B, bind: null, ...(rule ? { allow: rule } : {}), ...(force ? { forced: true } : {}) };
      cache.set(k, p);
    }
    return p;
  };
  // the part pairs each of the first n allow_overlap rules covers (parts on different bones, not effects), for the
  // measured overlap of every declared pair (mech.allowedOverlaps[k].measured) and the coincident-face test
  const declared = (n) => rules.slice(0, n).map((r, k) => {
    const sa = parts.filter((P) => !P.fx && r.a(P)), sb = parts.filter((P) => !P.fx && r.b(P)), seen = new Set(), out = [];
    for (const A of sa) for (const B of sb) {
      if (A === B || A.bone === B.bone) continue;
      const key = A.i < B.i ? `${A.i}|${B.i}` : `${B.i}|${A.i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(A.i < B.i ? { A, B, bind: null, k } : { A: B, B: A, bind: null, k });
    }
    return out;
  });
  return { parts, pair, declared, done: () => { for (const p of parts) if (p.dispose) p.dispose(); else p.m.delete(); } };
}

// A clip's scale key on a bone (w.s, in the bone's own frame about its head) scales its parts: a prop scaled to 0.02
// to hide it is tested at that size, not at full size. Below HIDDEN on every axis a part counts as hidden (no clash,
// no connectivity, as the game shows it).
export const HIDDEN = 0.05;
export const hiddenIn = (w) => !!w?.s && Math.max(w.s[0], w.s[1], w.s[2]) < HIDDEN;
const growing = (P, world) => { const s = P.free && world.get(P.bone.name)?.s; return !!s && s.some((v) => Math.abs(v - 1) > 1e-3); };
const scaled = (w, d) => (w.s ? [d[0] * w.s[0], d[1] * w.s[1], d[2] * w.s[2]] : d);
// Posed AABB (conservative: the 8 corners of the bind box moved rigidly, scaled by the bone's scale key).
export function posedBox(part, w) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const c = [k & 1 ? part.hi[0] : part.lo[0], k & 2 ? part.hi[1] : part.lo[1], k & 4 ? part.hi[2] : part.lo[2]];
    const p = add(w.p, quatRotate(w.q, scaled(w, sub(c, part.bone.head))));
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  }
  return { lo, hi };
}
const boxesMeet = (a, b) => a.lo.every((x, i) => x <= b.hi[i] && b.lo[i] <= a.hi[i]);

// A part's manifold moved to its bone's world placement (the caller deletes it).
export const posedPart = (P, w) => {
  if (!w.s) return P.m.translate(P.bone.head.map((x) => -x)).transform(mat(w.q, w.p));
  const a = P.m.translate(P.bone.head.map((x) => -x)), b = a.scale(w.s.map((x) => Math.max(x, 1e-4)));
  a.delete();
  const c = b.transform(mat(w.q, w.p)); b.delete();
  return c;
};
// Overlap volume of two parts posed by world map `world`.
// a part of this many shells is a hull: pairing the few near the other part beats intersecting the whole union. Below it
// the union is cheaper.
const HULL = 32;
export function overlap(A, B, world) {
  const wa = world.get(A.bone.name), wb = world.get(B.bone.name);
  const boxA = posedBox(A, wa), boxB = posedBox(B, wb);
  if (!boxesMeet(boxA, boxB)) return 0;
  if (!(A.shells?.length >= HULL || B.shells?.length >= HULL)) {
    const a = posedPart(A, wa), b = posedPart(B, wb);
    const c = a.intersect(b), v = c.volume();
    a.delete(); b.delete(); c.delete();
    return v;
  }
  // the overlap of two unions is the union of the overlaps of their shells, and only shells near the other part have one
  const near = (P, w, box) => (P.shells ? P.shells.filter((s) => boxesMeet(posedBox(s, w), box)) : [P]);
  const hits = [], others = near(B, wb, boxA).map((s) => ({ m: posedPart(s, wb), box: posedBox(s, wb) }));
  for (const s of others.length ? near(A, wa, boxB) : []) {
    const box = posedBox(s, wa);
    let a = null;
    for (const o of others) {
      if (!boxesMeet(box, o.box)) continue;
      a ||= posedPart(s, wa);
      const c = a.intersect(o.m);
      if (c.volume() > 0) hits.push(c); else c.delete();
    }
    a?.delete();
  }
  for (const o of others) o.m.delete();
  if (!hits.length) return 0;
  const all = hits.length > 1 ? W.Manifold.union(hits) : hits[0], v = all.volume();
  if (hits.length > 1) all.delete();
  for (const c of hits) c.delete();
  return v;
}
function bindOverlap(pr) {
  if (pr.bind == null) {
    const id = { q: [0, 0, 0, 1] };
    pr.bind = overlap(pr.A, pr.B, new Map([[pr.A.bone.name, { ...id, p: pr.A.bone.head }], [pr.B.bone.name, { ...id, p: pr.B.bone.head }]]));
  }
  return pr.bind;
}
// Where B sits relative to A in this pose.
const relOf = (pr, world) => {
  const wa = world.get(pr.A.bone.name), wb = world.get(pr.B.bone.name), iq = quatInv(wa.q);
  return { q: quatMul(iq, wb.q), p: quatRotate(iq, sub(wb.p, wa.p)) };
};
// Pairs whose relative placement differs from bind in this pose.
const moved = (pr, world) => {
  if (world.get(pr.A.bone.name).s || world.get(pr.B.bone.name).s) return true; // scaled: not as at bind
  const r = relOf(pr, world);
  return Math.abs(r.q[3]) < 1 - 1e-7 || dist(r.p, sub(pr.B.bone.head, pr.A.bone.head)) > 1e-5;
};
// overlap() that remembers the pair's last relative placement: dense clip sampling only pays for parts that moved.
// (off while a simulated fix moves a bone's pivot: the same relative placement then means another overlap)
let noMemo = false;
export function pairOverlap(pr, world) {
  if (noMemo) return overlap(pr.A, pr.B, world);
  const r = relOf(pr, world), m = pr.memo, sk = `${world.get(pr.A.bone.name).s || ''}|${world.get(pr.B.bone.name).s || ''}`;
  if (m && m.sk === sk && Math.abs(m.q[0] - r.q[0]) + Math.abs(m.q[1] - r.q[1]) + Math.abs(m.q[2] - r.q[2]) + Math.abs(m.q[3] - r.q[3]) < 1e-8 && dist(m.p, r.p) < 1e-7) return m.v;
  const v = overlap(pr.A, pr.B, world);
  pr.memo = { ...r, v, sk };
  return v;
}
// Sweep and prune on the posed boxes: every part once per pose instead of every pair.
export function boxPairs(ctx, world) {
  const items = ctx.parts.map((p) => ({ p, b: posedBox(p, world.get(p.bone.name)) })).sort((x, y) => x.b.lo[0] - y.b.lo[0]);
  const out = [];
  let active = [];
  for (const it of items) {
    active = active.filter((a) => a.b.hi[0] >= it.b.lo[0]);
    for (const a of active) {
      if (a.b.lo[1] > it.b.hi[1] || it.b.lo[1] > a.b.hi[1] || a.b.lo[2] > it.b.hi[2] || it.b.lo[2] > a.b.hi[2]) continue;
      const pr = ctx.pair(a.p, it.p);
      if (pr) out.push(pr);
    }
    active.push(it);
  }
  return out;
}
// The worst clashing pair in this pose. sink (a Map), if given, collects EVERY clashing pair with its worst frac, so a
// report can list them all instead of one per clip (fixing one pair used to reveal the next, a check run each time).
// ref (optional): a pose the overlap is measured against as well as bind. A joint tested at its limit from a folded pose
// (add_pose limits) is blamed only for what IT adds; a clash the folded pose already has is that pose's (clip-clash).
const refMemo = new WeakMap();
function refOverlap(pr, ref) {
  let m = refMemo.get(ref);
  if (!m) { m = new Map(); refMemo.set(ref, m); }
  const k = `${pr.A.i}|${pr.B.i}`;
  if (!m.has(k)) m.set(k, overlap(pr.A, pr.B, ref));
  return m.get(k);
}
// a percentage of the smaller part that does not read '0%' for a few cm^3 in a big part
const pctTxt = (f) => (f >= 0.01 ? `${Math.round(f * 100)}%` : f >= 0.001 ? `${Math.round(f * 1000) / 10}%` : 'under 0.1%');
// a declared pair (allow_overlap max) pushed past its bar: every number the bar is made of, and the max that would pass
function allowHow(w, refName = null) {
  const here = r4(w.v * 1e6), rest = r4(w.floor.rest * 1e6), at = w.floor.ref != null ? r4(w.floor.ref * 1e6) : null;
  return `${r4(w.extra * 1e6)} cm^3 past what it may: overlap here ${here} cm^3, at rest ${rest} cm^3${at != null ? `, in ${refName || 'the test\'s starting pose'} ${at} cm^3` : ''}, allow_overlap max ${w.pr.allow.max} cm^3 (the bar is the largest of these). If this much is meant, raise the max to >= ${Math.ceil(here * 10) / 10}`;
}
function worstClash(ctx, world, sink = null, where = null, ref = null, soft = null) {
  let worst = null;
  for (const pr of boxPairs(ctx, world)) {
    if (!moved(pr, world)) continue;
    if (hiddenIn(world.get(pr.A.bone.name)) || hiddenIn(world.get(pr.B.bone.name))) continue; // scaled away
    if (!pr.forced && (growing(pr.A, world) || growing(pr.B, world))) continue; // a free effect grown by its scale keys
    const v = pairOverlap(pr, world);
    if (v <= 0) continue;
    const small = Math.min(pr.A.vol, pr.B.vol);
    let extra, hit;
    // declared overlap: only what this pose adds past the larger of its allowance and its overlap at rest (or in the
    // test's starting pose); an allowance already exceeded at rest is reported once, by mech_audit's overlap test
    let floor = null;
    if (pr.allow) { floor = { rest: bindOverlap(pr), ref: ref ? refOverlap(pr, ref) : null }; extra = v - Math.max(pr.allow.max * 1e-6, floor.rest, floor.ref ?? 0); hit = extra > 1e-7; }
    else { extra = v - Math.max(bindOverlap(pr), ref ? refOverlap(pr, ref) : 0); hit = extra > MECH_LIMITS.clashAbs && extra / small > MECH_LIMITS.clashFrac; }
    // an undeclared overlap under the clash limit is not a clash, but nobody declared it: soft collects it (clash-small)
    if (!hit && soft && !pr.allow && extra > 1e-8) { const k = `${pr.A.name}|${pr.B.name}`, s = soft.get(k); if (!s || extra > s.extra) soft.set(k, { parts: [pr.A.name, pr.B.name], extra, frac: extra / small, where }); }
    if (!hit) continue;
    const frac = extra / small;
    if (!worst || frac > worst.frac) worst = { pr, extra, frac, v, ...(floor ? { floor } : {}) };
    if (sink) {
      const k = `${pr.A.name}|${pr.B.name}`, s = sink.get(k);
      if (!s || frac > s.frac) sink.set(k, { parts: [pr.A.name, pr.B.name], frac, cm3: r4(extra * 1e6), where, ...(pr.allow ? { declared: pr.allow.max } : {}) });
    }
  }
  return worst;
}

// A clash at a hinge's limit where the parts meet AT the hinge line: the pivot sits inside the moving part's thickness (a
// lid hinged on its centre plane digs into its frame as it opens). Moving the pivot across the part by half or all of its
// thickness, along its thin direction square to the axis, lets it swing clear. Simulated as move_joint end:'both' moves
// it (the bone and the children joined at its tail; the parts stay where they are): clear at this end, and the other
// end must not clash where it did not before. -> {by, mm, atLine, thick, part} or null.
function pivotMove(state, ctx, bones, byName, b, w, lim, atLim, off, end) {
  const under = (bn) => { for (let x = bn, d = 0; x && d < 99; x = byName.get(x.parent), d++) if (x === b) return true; return false; };
  const mover = [w.pr.A, w.pr.B].find((q) => under(q.bone)), still = mover === w.pr.A ? w.pr.B : w.pr.A;
  if (!mover || under(still.bone)) return null;
  const pa = posedPart(w.pr.A, atLim.get(w.pr.A.bone.name)), pb = posedPart(w.pr.B, atLim.get(w.pr.B.bone.name)), I = pa.intersect(pb);
  pa.delete(); pb.delete();
  if (I.isEmpty()) { I.delete(); return null; }
  const bx = I.boundingBox(); I.delete();
  const c = [0, 1, 2].map((i) => (bx.min[i] + bx.max[i]) / 2), axW = norm(quatRotate(b.parent ? atLim.get(b.parent).q : [0, 0, 0, 1], axisOf(b)));
  const rel = sub(c, atLim.get(b.name).p), dAxis = Math.hypot(...sub(rel, scale(axW, dot(rel, axW))));
  // the mover's thin direction square to the axis (at bind, where the axis is the parent-frame axis)
  const ax = axisOf(b), u1 = norm(Math.abs(ax[1]) < 0.9 ? cross(ax, [0, 1, 0]) : cross(ax, [1, 0, 0])), u2 = cross(ax, u1);
  const ext = (u) => { let lo = Infinity, hi = -Infinity; for (let k = 0; k < 8; k++) { const v = dot([k & 1 ? mover.hi[0] : mover.lo[0], k & 2 ? mover.hi[1] : mover.lo[1], k & 4 ? mover.hi[2] : mover.lo[2]], u); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
  const e1 = ext(u1), e2 = ext(u2), [n, th] = e1 <= e2 ? [u1, e1] : [u2, e2];
  if (!(th > 1e-4) || dAxis > th) return null; // the parts meet away from the hinge line: a pivot move is not the fix
  const kids = bones.filter((x) => x.parent === b.name && dist(x.head, b.tail) < 1e-4), h0 = [...b.head], t0 = [...b.tail], k0 = kids.map((k) => [...k.head]);
  // a part placed by a joint ref ('lid.mid', {at: 'lid.head'}, a ring along the bone) follows the bone when it moves, so
  // the simulation (parts stay put) would not be what the rebuild does: no offer then
  const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), moved =[b, ...kids].map((x) => new RegExp(`"(${esc(x.name)}(\\.(head|tail|mid)|@)|along":"${esc(x.name)}")`));
  if ([...(state.solids || []), ...(state.shapes || [])].some((q) => { const j = JSON.stringify(q); return moved.some((re) => re.test(j)); })) return null;
  const interlock = b.joint.interlock || {}, other = end === 'min' ? b.joint.max : b.joint.min;
  const clashAt = (v) => !!worstClash(ctx, worldPose(bones, { rot: { ...interlock, [b.name]: v }, solve: true, off }), null, null, null);
  const otherBefore = other != null && Math.abs(other) > 1e-9 ? clashAt(other) : null;
  noMemo = true;
  try {
    for (const s of [0.5, -0.5, 1, -1]) {
      const d = scale(n, s * th);
      b.head = add(h0, d); b.tail = add(t0, d); kids.forEach((k, i) => { k.head = add(k0[i], d); });
      if (clashAt(lim) || (otherBefore === false && clashAt(other))) continue;
      return { by: d.map((x) => Math.round(x * 1e5) / 1e5), mm: r4(s * th * 1000), atLine: r4(dAxis * 1000), thick: r4(th * 1000), part: mover.name };
    }
  } finally { b.head = h0; b.tail = t0; kids.forEach((k, i) => { k.head = k0[i]; }); noMemo = false; }
  return null;
}

// Spins that will not read (info): a hinge that turns continuously (half a turn or more in a clip) whose rigid parts look
// the same after any turn (a plain cylinder wheel: the spin is invisible), or after a turn of `pitch` (a 5-spoke wheel:
// 72 deg) while a frame turns it more than half that (at 30 fps the eye takes the nearest match: the wheel stands still
// or runs backwards). The angular repeat is measured on the parts: rotated about the axis, points of their surface land
// back on it (within 2% of the radius, so the facets of a round rim count as round).
function spinReads(state, built, P) {
  const src = built.unmerged || built.parts;
  for (const b of built.bones) {
    if (jointType(b) !== 'hinge' || b.fx || b.hideAtRest) continue;
    const parts = src.filter((p) => p.rigid === b.name && p.indices?.length);
    if (!parts.length) continue;
    // per clip: the turn per baked frame about the hinge axis (as the GLB carries it), and the total
    const ax = axisOf(b);
    let spin = null;
    for (const clip of state.clips) {
      const F = clipFrames(built.bones, clip, { settings: state.settings }), fps = Math.round((F.times.length - 1) / Math.max(1e-6, F.times[F.times.length - 1]));
      let total = 0, top = 0, prev = null;
      for (const W of F.worlds) {
        const w = W.get(b.name), pq = b.parent ? W.get(b.parent).q : [0, 0, 0, 1], a = twistAngle(quatMul(quatInv(pq), w.q), ax);
        if (prev != null) { let d = a - prev; d -= 360 * Math.round(d / 360); total += Math.abs(d); top = Math.max(top, Math.abs(d)); }
        prev = a;
      }
      if (total >= 180 && (!spin || top > spin.top)) spin = { clip: clip.name, top, total, fps };
    }
    if (!spin) continue;
    const rep = angularRepeat(parts, b.head, ax);
    if (!rep) continue;
    const side = { key: `spin|${rep.round ? 'round' : 'alias'}`, name: b.name };
    if (rep.round) P('info', 'spin-hidden', `'${b.name}' spins (${r4(spin.total / 360)} turns in clip '${spin.clip}'), but its parts are round about the hinge axis: they look the same at every angle, so the spin will not show. Add a feature off the axis (a spoke, a hub bolt, a tread block or a painted mark).`, null, null, side);
    else if (rep.n > 1 && spin.top > 180 / rep.n + 0.5) P('info', 'spin-alias', `'${b.name}' turns up to ${r4(spin.top)} deg per frame in clip '${spin.clip}' (${spin.fps} fps), and its parts repeat every ${r4(360 / rep.n)} deg (${rep.n}-fold): past half that (${r4(180 / rep.n)} deg per frame) the eye takes the nearest match, so it looks still or turning backwards (wagon wheel). Spin it under ${r4(180 / rep.n)} deg per frame (${r4((180 / rep.n) * spin.fps)} deg/s), or break the symmetry (one odd spoke, a marked bolt).`, null, null, side);
  }
}
// The parts' symmetry about the axis through `head`: {round} when any turn maps them onto themselves, else {n} = the
// largest n-fold turn (2..48) that does (1 = none). Sampled corners must land within 2% of the radius of the surface.
function angularRepeat(parts, head, ax) {
  const u = norm(Math.abs(ax[1]) < 0.9 ? cross(ax, [0, 1, 0]) : cross(ax, [1, 0, 0])), v = cross(ax, u);
  const tris = [], pts = [];
  let R = 0;
  for (const p of parts) {
    const P = p.positions, I = p.indices;
    for (let i = 0; i < I.length; i++) {
      const k = I[i] * 3, d = [P[k] - head[0], P[k + 1] - head[1], P[k + 2] - head[2]], q = [dot(d, u), dot(d, v), dot(d, ax)];
      tris.push(q);
      R = Math.max(R, Math.hypot(q[0], q[1]));
    }
  }
  if (R < 1e-4) return null;
  const tol = Math.max(2e-4, 0.02 * R), cell = tol * 2, grid = new Map();
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const lo = [0, 1, 2].map((i) => Math.floor((Math.min(a[i], b[i], c[i]) - tol) / cell)), hi = [0, 1, 2].map((i) => Math.floor((Math.max(a[i], b[i], c[i]) + tol) / cell));
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 20000) continue; // (a huge face: its corners are sampled anyway)
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = `${x},${y},${z}`, l = grid.get(k); if (l) l.push(t); else grid.set(k, [t]); }
  }
  // sample the surface off the axis, spread over the parts: corners, edge midpoints and centres (a thin spoke's corners
  // all sit in the hub and the rim; only its faces show it)
  const seen = new Set(), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const put = (q) => { if (Math.hypot(q[0], q[1]) < tol) return; const k = q.map((x) => Math.round(x / tol)).join(','); if (!seen.has(k)) { seen.add(k); pts.push(q); } };
  for (let t = 0; t < tris.length; t += 3) { const a = tris[t], b = tris[t + 1], c = tris[t + 2]; put(a); put(mid(a, b)); put(mid(b, c)); put(mid(c, a)); put([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]); }
  const step = Math.max(1, pts.length / 300), S = [];
  for (let i = 0; i < pts.length; i += step) S.push(pts[Math.floor(i)]);
  if (!S.length) return null;
  const T = tris;
  const near = (p, d = tol) => {
    const k = p.map((x) => Math.floor(x / cell));
    for (const t of grid.get(k.join(',')) || []) if (triD2(T, t, p) <= d * d) return true;
    return false;
  };
  // (tight: within 0.8% of the point's own radius, about half a degree, so a 25-fold turn does not pass for 24-fold)
  const lands = (p, ang, tight = false) => { const c = Math.cos(ang), s = Math.sin(ang); return near([p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]], tight ? Math.max(2e-4, 0.008 * Math.hypot(p[0], p[1])) : tol); };
  // the round surfaces (rim, tyre, hub) land on themselves after any turn: what is left are the features that show a spin
  const F = S.filter((p) => ![0.1273, 0.2391, 0.4033].every((a) => lands(p, a)));
  if (F.length <= 0.01 * S.length) return { round: true };
  const maps = (ang, need) => F.filter((p) => lands(p, ang, true)).length >= need * F.length;
  // the features repeat n-fold: 1, 2 and 3 steps of 360/n map them (a near miss - 13-fold on a 12-spoke wheel - drifts
  // off by the third), and half a step does not (or they are too dense for the tolerance to tell the pitch)
  for (let n = 48; n >= 2; n--) if ([1, 2, 3].filter((k) => k < n).every((k) => maps((2 * Math.PI * k) / n, 0.95)) && !maps(Math.PI / n, 0.5)) return { n };
  return { n: 1 };
}
// squared distance from p to the triangle whose corners are T[o], T[o + 1], T[o + 2] (Ericson's closest point)
function triD2(T, o, p) {
  const a = T[o], ab = sub(T[o + 1], a), ac = sub(T[o + 2], a), ap = sub(p, a), d2 = (q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const d1 = dot(ab, ap), e2 = dot(ac, ap);
  if (d1 <= 0 && e2 <= 0) return d2(a);
  const bp = sub(ap, ab), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return d2(T[o + 1]);
  const vc = d1 * d4 - d3 * e2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return d2(add(a, scale(ab, d1 / (d1 - d3))));
  const cp = sub(ap, ac), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return d2(T[o + 2]);
  const vb = d5 * e2 - d1 * d6;
  if (vb <= 0 && e2 >= 0 && d6 <= 0) return d2(add(a, scale(ac, e2 / (e2 - d6))));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return d2(add(T[o + 1], scale(sub(T[o + 2], T[o + 1]), w))); }
  const k = 1 / (va + vb + vc);
  return d2(add(a, add(scale(ab, vb * k), scale(ac, vc * k))));
}

// Coincident faces inside a declared overlap (allow_overlap): two parts of equal width, or a pin cap flush with its lug,
// share a face that points the same way, and the renderer draws both: they z-fight (flicker) in close-ups. The faces of
// the overlap volume that lie on a face of BOTH parts are those. Parts of the same colour and material flicker unseen.
const ZF = { tol: 2e-4, area: 2e-5 }; // coplanar within 0.2 mm, over 0.2 cm^2
function planeIndex(mesh) {
  const idx = new Map(), V = mesh.vertProperties, T = mesh.triVerts, np = mesh.numProp;
  for (let t = 0; t < T.length; t += 3) {
    const a = [V[T[t] * np], V[T[t] * np + 1], V[T[t] * np + 2]], b = [V[T[t + 1] * np], V[T[t + 1] * np + 1], V[T[t + 1] * np + 2]], c = [V[T[t + 2] * np], V[T[t + 2] * np + 1], V[T[t + 2] * np + 2]];
    const n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n);
    if (l < 1e-12) continue;
    const u = n.map((x) => x / l), k = u.map((x) => Math.round(x * 50)).join(','), d = dot(u, a);
    const list = idx.get(k) || []; if (!list.some((e) => Math.abs(e.d - d) < 1e-6 && dot(e.n, u) > 1 - 1e-9)) list.push({ n: u, d }); idx.set(k, list);
  }
  return idx;
}
function onPlane(idx, n, d) {
  const k = n.map((x) => Math.round(x * 50));
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let m = -1; m <= 1; m++) {
    for (const e of idx.get(`${k[0] + i},${k[1] + j},${k[2] + m}`) || []) if (dot(e.n, n) > 1 - 1e-4 && Math.abs(e.d - d) < ZF.tol) return true;
  }
  return false;
}
function coincident(A, B) {
  const I = A.m.intersect(B.m);
  if (I.isEmpty()) { I.delete(); return null; }
  const mesh = I.getMesh(); I.delete();
  const pa = (A.planes ||= planeIndex(A.m.getMesh())), pb = (B.planes ||= planeIndex(B.m.getMesh()));
  const V = mesh.vertProperties, T = mesh.triVerts, np = mesh.numProp, byN = new Map();
  let area = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = [V[T[t] * np], V[T[t] * np + 1], V[T[t] * np + 2]], b = [V[T[t + 1] * np], V[T[t + 1] * np + 1], V[T[t + 1] * np + 2]], c = [V[T[t + 2] * np], V[T[t + 2] * np + 1], V[T[t + 2] * np + 2]];
    const n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n);
    if (l < 1e-12) continue;
    const u = n.map((x) => x / l), d = dot(u, a);
    if (!onPlane(pa, u, d) || !onPlane(pb, u, d)) continue;
    area += l / 2;
    const k = u.map((x) => Math.round(x * 100) / 100).join(','), e = byN.get(k) || { n: u, area: 0, at: [0, 0, 0] };
    e.area += l / 2; e.at = add(e.at, scale(add(add(a, b), c), l / 6)); byN.set(k, e);
  }
  if (area < ZF.area) return null;
  // faces that point down (an underside on a floor or deck) are rarely seen: they alone make it an info
  const all = [...byN.values()].sort((x, y) => y.area - x.area), seen = all.filter((e) => e.n[1] > -0.7), top = seen[0] || all[0];
  return { area, seen: seen.reduce((a, e) => a + e.area, 0), n: top.n.map((x) => Math.round(x * 1000) / 1000), at: top.at.map((x) => r4(x / top.area)), faces: byN.size };
}
function zFight(state, built, decl, P) {
  const src = new Map((built.unmerged || built.parts).map((p) => [p.name, p]));
  // one colour and material over the whole part, or null
  const look = (name) => {
    const p = src.get(name);
    if (!p?.colors || !p.colors.length) return null;
    const c = p.colors, m = p.mats;
    for (let i = 3; i < c.length; i += 3) if (c[i] !== c[0] || c[i + 1] !== c[1] || c[i + 2] !== c[2]) return null;
    if (m) for (let i = 1; i < m.length; i++) if (m[i] !== m[0]) return null;
    return `${c[0]},${c[1]},${c[2]}|${m ? m[0] : ''}`;
  };
  // every declared pair once (two rules may cover one pair), the worst seen faces first, all in ONE problem. (No score
  // cost, as soft-clash: saved models that declared flush parts keep their scores; the warning and its fix still show.)
  let n = 0;
  const done = new Set(), hits = [];
  for (const d of decl) {
    const key = `${d.A.i}|${d.B.i}`;
    if (!(d.bind > 1e-10) || n >= 200 || done.has(key)) continue;
    done.add(key); n++;
    const la = look(d.A.name);
    if (la && la === look(d.B.name)) continue;
    const z = coincident(d.A, d.B);
    if (z) hits.push({ d, z });
  }
  if (!hits.length) return;
  hits.sort((x, y) => y.z.seen - x.z.seen || y.z.area - x.z.area);
  const { d, z } = hits[0], [S, L] = d.A.vol <= d.B.vol ? [d.A, d.B] : [d.B, d.A];
  const by = z.n.map((x) => Math.round(x * 0.0005 * 1e6) / 1e6), solid = state.solids?.some((q) => q.name === S.name);
  const seen = hits.filter((h) => h.z.seen >= ZF.area), desc = (h) => `'${h.d.A.name}' / '${h.d.B.name}' ${r4(h.z.area * 1e4)} cm^2`;
  P(seen.length ? 'warn' : 'info', 'z-fight', `${hits.length} declared allow_overlap pair${hits.length > 1 ? 's share' : ' shares'} coincident faces pointing the same way, so both are drawn there and they z-fight (flicker) in close-ups: '${S.name}' and '${L.name}' share ${r4(z.area * 1e4)} cm^2 (normal [${z.n}], near [${z.at}])${hits.length > 1 ? `; also ${hits.slice(1, 7).map(desc).join(', ')}${hits.length > 7 ? ` and ${hits.length - 7} more` : ''}` : ''}.${seen.length ? '' : ' (Only undersides, facing down: an info.)'} Offset one of each pair by 0.5 mm${solid ? ` (edit_solid '${S.name}' translate [${by}])` : ''}, or make it 1 mm narrower or wider than the other.`,
    solid ? { op: 'edit_solid', name: S.name, translate: by } : null, { cost: 0, pairs: hits.slice(0, 20).map((h) => ({ parts: [h.d.A.name, h.d.B.name], cm2: r4(h.z.area * 1e4), normal: h.z.n, at: h.z.at })) });
}

// Samples per clip for the clash test: 30 per second (a brief hit between samples is still a hit), within a budget.
export const clipSamples = (duration) => Math.max(12, Math.min(150, Math.ceil(duration * 30)));

// Pistons with solids: the pin distance must stay within what the cylinder and rod can span. Further apart than
// cylinder + rod: the rod has left the cylinder. Closer than the longer of the two: it has run out past the far pin.
export function pistonsOf(bones) { return bones.filter((b) => b.piston).map((b) => ({ name: b.name.replace(/_cyl(\.[LR])?$/, '$1'), cyl: b.name, ...b.piston })); }
export function pistonSpan(p, world) {
  const d = dist(world.get(p.cyl).p, world.get(p.rod).p);
  return { d, engaged: p.cylLength + p.rodLength - d, room: d - Math.max(p.cylLength, p.rodLength) };
}

// ---------- the mechanical check ----------
// opts: fast (clip clashes at 10 samples/s, connectivity at clip ends only: for iteration)
export function mechCheck(state, built, emit, opts = {}) {
  // Problems are buffered so a .L/.R pair that fails the same way is reported once (fix gets mirror:true).
  const buf = [];
  const P = (severity, code, msg, fix, extra, side) => buf.push({ severity, code, msg, fix, extra, side });
  const res = mechCheckInner(state, built, P, opts);
  const sideOf = (x) => (x.side && /\.[LR]$/.test(x.side.name) ? x.side.name.slice(-1) : null);
  const twin = (x) => buf.find((y) => y !== x && y.side && y.side.key === x.side.key && y.side.name === mirrorName(x.side.name));
  for (const x of buf) {
    const s = sideOf(x), t = s ? twin(x) : null;
    if (t && s === 'R') continue; // reported with its .L twin
    if (t) { x.msg += ` Same on '${t.side.name}'.`; if (x.fix) x.fix = { ...x.fix, mirror: true }; }
    emit(x.severity, x.code, x.msg, x.fix, x.extra);
  }
  return res;
}

function mechCheckInner(state, built, P, opts = {}) {
  const { bones } = built;
  const byName = new Map(bones.map((b) => [b.name, b]));
  const out = { clashes: [], clips: [] };

  // solids with no bone get heat weights like flesh: on a mechanical rig that bends a hard part at the joint
  const webbed = new Set(state.solids.filter((s) => s.web || s.bones?.length > 1).map((s) => s.name)); // (a web and its rods bend on purpose)
  for (const p of built.parts) {
    if (p.kind !== 'solid' || p.rigid || webbed.has(p.name) || (state.person && p.name.startsWith('sp_'))) continue; // (a species' own skin pieces bend on purpose)
    const n = p.positions.length / 3;
    let soft = 0; const owners = new Map();
    for (let i = 0; i < n; i++) {
      if (p.weights[i * 4] < 0.97) soft++;
      owners.set(p.joints[i * 4], (owners.get(p.joints[i * 4]) || 0) + 1);
    }
    if (soft > n * 0.1) {
      const top = [...owners].sort((a, b) => b[1] - a[1])[0][0];
      P('info', 'soft-solid', `Solid '${p.name}' has no bone, so it is skinned like flesh and ${Math.round((100 * soft) / n)}% of it bends with more than one bone. For a rigid part pass bone (mostly '${bones[top].name}').`, { op: 'edit_solid', name: p.name, set: { bone: bones[top].name } });
    }
  }

  // clips: IK misses + joint-limit clamps (what the solver had to give up)
  if (bones.some((b) => b.joint || b.ik || b.aim)) {
    for (const clip of state.clips) {
      const rep = clipReport(state, clip);
      if (!rep) continue;
      out.clips.push({ clip: clip.name, ...rep });
      for (const r of rep.ik || []) {
        const tipB = bones.find((b) => b.ik?.name === r.name);
        const reachLen = tipB ? tipB.ik.chain.reduce((a, n) => a + dist(byName.get(n).head, byName.get(n).tail), 0) : 1;
        // gait_clip sway swings the body sideways; legs whose joints only bend fore-aft (x hinges) cannot follow, so the
        // foot misses by about the sway: name that, not crouch or limits
        const sway = clip.gait?.sway || 0, bySway = sway > 0 && r.maxErr <= sway * 1.35 && r.maxErr >= sway * 0.5;
        if (r.maxErr > Math.max(0.005, 0.01 * reachLen))
          P('warn', 'ik-reach', `Clip '${clip.name}' t=${r.t}s: IK '${r.name}' misses its target by ${r.maxErr} m (out of reach, or a joint limit blocks it). ${bySway ? `The miss is about the clip's gait sway (${sway} m): the body swings sideways by that much and this leg's joints cannot follow sideways (hinges that bend only fore-aft). Give gait_clip sway:0 (or smaller), or a hip that turns sideways (a ball joint, or a hinge on z).` : 'Move the target closer, lower the body (gait_clip crouch), or widen the limits.'} inspect {what:'pose', clip:'${clip.name}', t:${r.t}} lists the joint angles there.`, null, null, { key: `ik|${clip.name}`, name: r.name });
        if (r.maxAimDeg > 5)
          P('info', 'aim-limit', `Clip '${clip.name}' t=${r.t}s: aim '${r.name}' is ${r.maxAimDeg} deg off its target (joint limits stop it).`);
      }
      for (const S of rep.snaps || []) {
        if (S.keyed) { P('info', 'fast-key', `Clip '${clip.name}' t=${S.t}s: '${S.bone}' turns ${S.deg} deg in one frame as keyed (no IK or aim solves it in this clip). Fine for a snap or an impact; at 30 fps a faster move than that reads as a jump, so spread the keys if it should look like motion.`); continue; }
        P('warn', 'ik-snap', `Clip '${clip.name}' t=${S.t}s: '${S.bone}' jumps ${S.deg} deg in one frame (the solver flipped to another solution, usually because the target crossed a joint limit or passed behind the joint). Route the target around, slow it, or key '${S.bone}' near the side you want.`, null, null, { key: `snap|${clip.name}`, name: S.bone });
      }
      for (const L of rep.limits || []) {
        const said = `Clip '${clip.name}' t=${L.t}s asks '${L.bone}' for ${JSON.stringify(L.asked)}, past its limit: clamped to ${JSON.stringify(L.clampedTo)}`;
        if (!L.lost) { P('info', 'joint-limit', `${said}.`); continue; }
        // (a warning that costs no score: docs that passed before still do)
        const j = byName.get(L.bone).joint, turns = j.type === 'hinge' && L.lost.hi - L.lost.lo >= 360, wide = { ...j };
        if (turns) { delete wide.min; delete wide.max; } else { if (j.min != null && L.lost.lo < j.min) wide.min = Math.floor(L.lost.lo * 1000) / 1000; if (j.max != null && L.lost.hi > j.max) wide.max = Math.ceil(L.lost.hi * 1000) / 1000; }
        P('warn', 'joint-limit', `${said}, so it stands still where the clip should move it. ${turns ? 'Something that keeps turning (a fan, a wheel, a rotor) needs no min or max' : 'Widen the limit, or key less'}.`, { op: 'set_joint', bone: L.bone, ...wide }, { cost: 0 });
      }
    }
  }

  if (state.clips.length && !opts.fast) spinReads(state, built, P);

  // pistons: the worst pin distance seen in any pose tested below
  const pistons = pistonsOf(bones).map((p) => ({ ...p, out: null, short: null }));
  const notePistons = (world, where) => {
    for (const p of pistons) {
      const s = pistonSpan(p, world);
      if (s.engaged < -1e-3 && (!p.out || s.engaged < p.out.v)) p.out = { v: s.engaged, where };
      if (s.room < -1e-3 && (!p.short || s.room < p.short.v)) p.short = { v: s.room, where };
    }
  };
  // clashes between rigid parts: each limited joint at its ends, then every clip
  // settings.overlapNeighbours (default on with style 'faceted'): the joint overlaps a low-poly rig is built on are
  // allowed without an allow_overlap per pair (core/facet.js neighbourOverlaps); the doc's own entries match first
  // set_joint kind 'mouth' / 'lid' excuses the pairs that belong to that joint (core/jointkinds.js)
  const autoOv = autoOverlaps(state, built.bones, built.unmerged || built.parts);
  const kindOf = (pr) => kindFix(built.bones, built.unmerged || built.parts, pr.A.bone.name, pr.B.bone.name);
  const ctx = clashCtx(built, [...(state.overlaps || []), ...(state.person ? [{ a: 'sp_*', b: 'sp_*', why: 'a species\' own claws, palm, tusks and tail' }] : []), ...autoOv], state.audit?.clash || [], state.audit?.free || []);
  // add_pose limits:true: the end of a joint's range that a pose leans toward is tested with the rig in that pose
  const limitPoses = Object.entries(state.poses || {}).filter(([, q]) => q.limits && q.joints).map(([name, q]) => ({ ...q, name }));
  const baseFor = (b, lim) => {
    let best = null, gap = Infinity;
    for (const q of limitPoses) {
      const v = q.joints[b.name];
      if (typeof v !== 'number' || Math.abs(v) < 1e-9 || v * lim <= 0 || Math.abs(lim - v) >= Math.abs(lim) || Math.abs(lim - v) >= gap) continue;
      best = q; gap = Math.abs(lim - v);
    }
    return best;
  };
  let measured = null;
  try {
    if (ctx.parts.length > 1) {
      const t0 = Date.now();
      const closedLoop = new Set(constraintsOf(bones).filter((c) => c.kind === 'ik' && byName.get(c.target)?.parent).flatMap((c) => c.chain));
      for (const b of bones) {
        const t = jointType(b);
        if (t !== 'hinge' && t !== 'slide') continue;
        // a link of a closed loop (its IK target rides on another bone) moves when the loop's driver moves; alone it would tear the loop apart
        if (closedLoop.has(b.name)) continue;
        if (b.joint.follow) { // moved by its leader's test below, never on its own
          const L = byName.get(b.joint.follow.bone);
          if (!L || !['hinge', 'slide'].includes(jointType(L))) P('warn', 'follow', `Joint '${b.name}' follows '${b.joint.follow.bone}', which is not a hinge or slide joint on this rig: it will not move.`);
          continue;
        }
        for (const n of Object.keys(b.joint.interlock || {})) if (!byName.has(n)) P('warn', 'interlock', `Joint '${b.name}' has an interlock on unknown bone '${n}'.`);
        for (const end of ['min', 'max']) {
          const lim = b.joint[end];
          if (lim == null || Math.abs(lim) < 1e-9) continue;
          // closed linkages follow the joint under test: an IK chain whose target rides on another bone (a folding brace
          // pinned to a landing-gear strut) stays assembled. Chains aimed at world targets and chains holding this joint do not solve.
          const off = constraintsOf(bones).filter((c) => c.kind !== 'track' && (c.chain.includes(b.name) || !byName.get(c.target)?.parent)).map((c) => c.name);
          const base = baseFor(b, lim);
          // set_joint when: an end that a conditional limit narrows at bind is tested where the condition lets it go
          // (an elbow that may fold to -90 only once the shoulder is past 15 is tested with the shoulder at 15), and the
          // clash is blamed only for what this joint adds there. Before, the end was clamped to the narrowed limit and
          // the report and its simulated fix named a value the test never posed.
          const enable = {};
          for (const w of b.joint.when || []) {
            const narrows = end === 'min' ? w.min != null && w.min > lim : w.max != null && w.max < lim;
            if (!narrows || w.bone === b.name || !byName.has(w.bone) || base?.joints?.[w.bone] != null || b.joint.interlock?.[w.bone] != null) continue;
            enable[w.bone] = w.below != null ? w.below : w.above;
          }
          const enabled = Object.keys(enable).length;
          const pose = (v) => worldPose(bones, { rot: { ...(base?.joints || {}), ...(b.joint.interlock || {}), ...enable, [b.name]: v }, offs: base?.moves || null, solve: true, off });
          const atLim = pose(lim), ref = base ? pose(typeof base.joints[b.name] === 'number' ? base.joints[b.name] : 0) : enabled ? pose(0) : null;
          const whenNote = enabled ? ` (with ${Object.entries(enable).map(([n, v]) => `'${n}' at ${v}`).join(', ')}, where its when lets it reach this end)` : '';
          notePistons(atLim, `'${b.name}' at its ${end} (${lim})`);
          const w = worstClash(ctx, atLim, null, null, ref);
          if (!w) continue;
          // simulated fix: the largest travel toward this end that stays clear (bisection on the joint value)
          let ok = 0, bad = lim;
          for (let it = 0; it < 7; it++) { const mid = (ok + bad) / 2; if (worstClash(ctx, pose(mid), null, null, ref)) bad = mid; else ok = mid; }
          // (rounded to whole degrees only when that stays on the clear side: round(9.7) offered the 10 that clashes)
          const whole = Math.round(ok);
          const unit = t === 'hinge' ? ' deg' : ' m', fixV = t === 'hinge' ? (Math.abs(whole) <= Math.abs(ok) ? whole : Math.trunc(ok * 10) / 10) : r4(ok);
          // how much of the travel toward this end the safe limit keeps: a knee that may only bend 5 of its 130 deg
          // is not fixed, it's broken. Then the parts are the problem, and the advice says which and how.
          const kept = Math.abs(ok / lim), keptPct = Math.round(kept * 100);
          // a joint at its limit can clash only while another joint sits in a zone (a folded back meets a deck that is still
          // in). A conditional limit (set_joint when) keeps the travel outside that zone, so it is offered first when the
          // plain limit throws away a tenth or more of the travel. The gate is bisected on the other joint and on this one.
          let gate = null;
          if (kept < 0.9) for (const j of bones) {
            const jt = j.joint?.type, jl = j.joint?.min, jh = j.joint?.max;
            if (j === b || (jt !== 'hinge' && jt !== 'slide') || jl == null || jh == null || jl === jh) continue;
            if (enable[j.name] != null || base?.joints?.[j.name] != null || b.joint.interlock?.[j.name] != null) continue;
            const clashAt = (jv, v) => !!worstClash(ctx, worldPose(bones, { rot: { ...(base?.joints || {}), ...(b.joint.interlock || {}), ...enable, [j.name]: jv, [b.name]: v }, offs: base?.moves || null, solve: true, off }), null, null, ref);
            const loClash = clashAt(jl, lim), hiClash = clashAt(jh, lim);
            if (loClash === hiClash) continue;
            let zoneV = loClash ? jl : jh, clearV = loClash ? jh : jl;
            for (let it = 0; it < 8; it++) { const mid = (zoneV + clearV) / 2; if (clashAt(mid, lim)) zoneV = mid; else clearV = mid; }
            let okG = 0, badG = lim;
            for (let it = 0; it < 8; it++) { const mid = (okG + badG) / 2; if (clashAt(zoneV, mid)) badG = mid; else okG = mid; }
            if (clashAt(zoneV, okG)) continue;
            // the safe range was bisected with the gating joint at the zone's edge only: deeper in the zone (a seat all the
            // way down, not just past the line) it may clash sooner. Verified across the zone, and bisected again on every
            // sample if any clashes, before it is offered as 'clear'
            const jz = loClash ? jl : jh, zone = [0.25, 0.5, 0.75, 1].map((k) => zoneV + (jz - zoneV) * k);
            if (zone.some((jv) => clashAt(jv, okG))) {
              const anyAt = (v) => clashAt(zoneV, v) || zone.some((jv) => clashAt(jv, v));
              badG = okG; okG = 0;
              for (let it = 0; it < 8; it++) { const mid = (okG + badG) / 2; if (anyAt(mid)) badG = mid; else okG = mid; }
              if (Math.abs(okG) < 1e-9 || anyAt(okG)) continue;
            }
            const edge = loClash ? { below: r4(clearV) } : { above: r4(clearV) };
            const range = end === 'max' ? { min: b.joint.min ?? 0, max: r4(okG) } : { min: r4(okG), max: b.joint.max ?? 0 };
            gate = { entry: { bone: j.name, ...edge, ...range }, to: r4(okG) };
            break;
          }
          // the parts meet at the hinge line: the pivot sits inside the part's thickness, and moving it across the part
          // keeps all the travel (simulated; offered before a limit that throws travel away)
          const pivot = kept < 0.9 && !gate && t === 'hinge' && !base && !enabled ? pivotMove(state, ctx, bones, byName, b, w, lim, atLim, off, end) : null;
          const moveFix = pivot ? { op: 'move_joint', bone: b.name, end: 'both', by: pivot.by } : null;
          const c = { bone: b.name, end, at: lim, parts: [w.pr.A.name, w.pr.B.name], cm3: r4(w.extra * 1e6), pct: Math.round(w.frac * 100), clearTo: fixV, keeps: keptPct, ...(gate ? { gate: gate.entry } : {}), ...(pivot ? { pivot: pivot.by } : {}) };
          const limitFix = { op: 'set_joint', bone: b.name, type: t, ...(b.joint.axis != null ? { axis: b.joint.axis } : {}), ...(end === 'min' ? { min: fixV, ...(b.joint.max != null ? { max: b.joint.max } : {}) } : { ...(b.joint.min != null ? { min: b.joint.min } : {}), max: fixV }) };
          const gateFix = gate ? { op: 'set_joint', bone: b.name, type: t, ...(b.joint.axis != null ? { axis: b.joint.axis } : {}), ...(b.joint.min != null ? { min: b.joint.min } : {}), ...(b.joint.max != null ? { max: b.joint.max } : {}), when: [...(b.joint.when || []), gate.entry] } : null;
          out.clashes.push(c);
          let advice = 'or carve clearance into the parts.';
          if (kept < 0.4 && !gate) {
            const isPiston = (bn) => !!bn && (!!bn.aim?.target || bones.some((x) => x.aim?.target === bn.name));
            const pis = [w.pr.A, w.pr.B].find((q) => isPiston(q.bone)), other = pis === w.pr.A ? w.pr.B : w.pr.A;
            const ax = t === 'hinge' ? axisOf(b).map((v) => Math.round(v * 100) / 100) : null;
            const axName = ax ? ({ '1,0,0': 'x', '-1,0,0': 'x', '0,1,0': 'y', '0,-1,0': 'y', '0,0,1': 'z', '0,0,-1': 'z' }[ax.join(',')] || JSON.stringify(ax)) : null;
            const pisName = pis ? pis.name.replace(/_(cyl|rod)(\.[LR])?$/, '$2') : null;
            advice = `but that keeps only ${keptPct}% of its travel, so the limit is the wrong fix: ` + (pis
              ? `piston '${pisName}' swings through '${other.name}' as the joint folds. Re-add it with its from/to offset along the hinge axis (${axName}) past the parts it hits, so it rides beside the joint (both ends, same offset), or anchor it on the side of the joint that opens.`
              : `move or trim '${w.pr.A.name}' / '${w.pr.B.name}' on the side the joint folds toward (a notch, a slimmer plate, or the part further from the joint), then check again.`);
          }
          if (enabled) c.with = enable;
          const asKind = kindOf(w.pr);
          if (asKind) { P('warn', 'clash', `At its ${end} (${lim}${unit})${whenNote} '${b.name}' drives '${w.pr.A.name}' ${pctTxt(w.frac)} into '${w.pr.B.name}' (${c.cm3} cm^3 more overlap than bind). ${kindSay(asKind)} If not: ${end} ${fixV}${unit} stays clear.`, asKind, { alt: limitFix, altKeeps: `${keptPct}% of the travel` }, { key: `clash|${end}`, name: b.name }); continue; }
          P('warn', 'clash', `At its ${end} (${lim}${unit})${whenNote} '${b.name}' drives '${w.pr.A.name}' ${pctTxt(w.frac)} into '${w.pr.B.name}' (${w.pr.allow ? allowHow(w, base ? `pose '${base.name}'` : enabled ? 'the gated start' : null) : `${c.cm3} cm^3 more overlap than ${base ? `bind or pose '${base.name}', where the test starts` : 'bind'}`}). ${gate ? `Simulated: gating it (set_joint when '${gate.entry.bone}' ${gate.entry.below != null ? `below ${gate.entry.below}` : `above ${gate.entry.above}`}) keeps ${end} ${gate.to}${unit} clear while it is in that zone (posed with '${gate.entry.bone}' at 5 values across the zone; clips are not re-run, so check again), where narrowing the limit alone keeps ${keptPct}% of the travel` : pivot ? `The parts meet ${pivot.atLine} mm from the hinge line, within the ${pivot.thick} mm thickness of '${pivot.part}': the pivot sits inside the part. Simulated: moving the pivot ${Math.abs(pivot.mm)} mm across it (move_joint {bone: '${b.name}', end: 'both', by: [${pivot.by}]}; the parts stay put) keeps all the travel clear, where narrowing the limit to ${fixV}${unit} keeps ${keptPct}%. Check again after: the clips swing about the new pivot` : `Simulated: ${end} ${fixV}${unit} stays clear, ${advice}`}`,
            gate ? gateFix : pivot ? moveFix : limitFix,
            gate ? { predicted: 'clear', keeps: '100% of the travel outside the clash zone', alt: limitFix, altKeeps: `${keptPct}% of the travel` } : pivot ? { predicted: 'clear', keeps: '100% of the travel', alt: limitFix, altKeeps: `${keptPct}% of the travel` } : { predicted: 'clear', keeps: `${keptPct}% of the travel` }, { key: `clash|${end}`, name: b.name });
        }
      }
      out.msLimits = Date.now() - t0;
      // allow_overlap as measured: each declared pair at bind and at its worst clip frame (mech.allowedOverlaps[k].measured),
      // so a max in cm^3 can be set from numbers, not guessed; and declared pairs whose faces coincide (z-fighting)
      const decl = state.overlaps?.length ? ctx.declared(state.overlaps.length).flat().slice(0, 600) : [];
      for (const d of decl) d.worst = { v: bindOverlap(d), clip: null, t: null };
      zFight(state, built, decl, P);
      const t1 = Date.now();
      for (const clip of state.clips) {
        if (clip.destruction) continue; // destruction_clip: debris flies through debris by design (no chunk-chunk collision)
        const { fn, duration } = clipSampler(clip, bones);
        let worst = null, slack = null;
        const N = opts.fast ? Math.max(6, Math.ceil(duration * 10)) : clipSamples(duration), sink = new Map(), soft = new Map();
        for (let i = 0; i <= N; i++) {
          const t = (duration * i) / N, world = worldPose(bones, fn(t)), w = worstClash(ctx, world, sink, r4(t), null, soft);
          if (w && (!worst || w.frac > worst.frac)) worst = { ...w, t };
          notePistons(world, `clip '${clip.name}' t=${r4(t)}s`);
          for (const d of decl) {
            const wa = world.get(d.A.bone.name), wb = world.get(d.B.bone.name);
            if (hiddenIn(wa) || hiddenIn(wb) || !moved(d, world)) continue;
            const v = pairOverlap(d, world);
            if (v > d.worst.v + 1e-10) d.worst = { v, clip: clip.name, t: r4(t) };
          }
          for (const k of world.tracks || []) if (k.miss > 1e-3 && (!slack || k.miss > slack.miss)) slack = { ...k, t };
        }
        if (slack) P('warn', 'track-tension', `Clip '${clip.name}' t=${r4(slack.t)}s: the tensioner of track '${slack.name}' is at its limit and the loop is ${r4(slack.miss * 1000)} mm off its length. Give the tensioner more travel or move the pulleys less.`, null, null, { key: `tension|${clip.name}`, name: slack.name });
        // undeclared overlaps under the clash limit: not clashes, but a penetration nobody declared is said, not passed silently
        for (const s of [...soft.values()].filter((s) => s.extra > CLASH_SMALL_FLOOR).sort((a, b) => b.extra - a.extra).slice(0, 3)) {
          if (sink.has(`${s.parts[0]}|${s.parts[1]}`)) continue;
          P('info', 'clash-small', `Clip '${clip.name}' at t=${r4(s.where)}s pushes '${s.parts[0]}' ${Math.round(s.frac * 1000) / 10}% into '${s.parts[1]}' (${r4(s.extra * 1e6)} cm^3): under the clash limit (4% of the smaller part and 2 cm^3), so not a clash, but an overlap nobody declared. Move it apart, or declare it with allow_overlap.`);
        }
        if (worst) {
          const c = { clip: clip.name, t: r4(worst.t), parts: [worst.pr.A.name, worst.pr.B.name], cm3: r4(worst.extra * 1e6), pct: Math.round(worst.frac * 100), pairs: sink.size };
          out.clashes.push(c);
          // every pair, not only the worst: fixing one used to reveal the next, one check run at a time
          const all = [...sink.values()].sort((a, b) => b.frac - a.frac);
          (out.clipPairs ||= []).push({ clip: clip.name, total: all.length, pairs: all.slice(0, 20).map((x) => ({ parts: x.parts, t: x.where, cm3: x.cm3, pct: Math.round(x.frac * 100), ...(x.declared != null ? { declared: x.declared } : {}) })) });
          const others = all.slice(1).map((x) => `'${x.parts[0]}'/'${x.parts[1]}' t=${x.where}s`);
          const how = worst.pr.allow ? `(${allowHow(worst)})` : `(${c.cm3} cm^3 more overlap than bind)`;
          const asKind = kindOf(worst.pr);
          P('warn', 'clip-clash', `Clip '${clip.name}' at t=${c.t}s pushes '${c.parts[0]}' ${pctTxt(worst.frac)} into '${c.parts[1]}' ${how}.${others.length ? ` ${others.length} more pair${others.length > 1 ? 's' : ''} clash in this clip: ${others.slice(0, 5).join(', ')}${others.length > 5 ? ' ...' : ''} (all in mech.clipPairs).` : ''} ${asKind ? `${kindSay(asKind)} Otherwise render` : 'Render'} it (clip, t) and change the keys/targets, the joint limits, or the part shapes.${Math.abs(built.settle || 0) >= 0.001 ? ` (settings.settle moved the mesh ${+(Math.abs(built.settle) * 1000).toFixed(1)} mm ${built.settle > 0 ? 'up' : 'down'} but not the bone pivots: a part that turns about its own centre is off it by that much; move_joint its bone by [0, ${+built.settle.toFixed(4)}, 0], or drop settle.)` : ''}`, asKind || undefined);
        }
      }
      for (const p of pistons) {
        const twin = byName.get(p.cyl)?.copyOf; if (twin && pistons.some((o) => o.cyl === twin && !!o.out === !!p.out && !!o.short === !!p.short)) continue; // (copy_body: said once, on the original)
        if (p.out) P('warn', 'piston-travel', `Piston '${p.name}' pulls apart: at ${p.out.where} its pins are ${r4(-p.out.v * 1000)} mm further apart than cylinder + rod reach. Raise cylLength / rodLength or limit the joint.`, null, null, { key: 'piston-out', name: p.name });
        if (p.short) P('warn', 'piston-travel', `Piston '${p.name}' bottoms out: at ${p.short.where} its longer half runs ${r4(-p.short.v * 1000)} mm past the far pin. Shorten cylLength / rodLength or move the pins apart.`, null, null, { key: 'piston-short', name: p.name });
      }
      out.msClips = Date.now() - t1;
      measured = (state.overlaps || []).map((_, k) => {
        const mine = decl.filter((d) => d.k === k);
        if (!mine.length) return { pairs: 0, note: 'covers no pair of rigid parts on different bones' };
        const b = mine.reduce((m, d) => (d.bind > m.bind ? d : m)), w = mine.reduce((m, d) => (d.worst.v > m.worst.v ? d : m));
        return { pairs: mine.length, bindCm3: r4(b.bind * 1e6), worstCm3: r4(w.worst.v * 1e6), ...(w.worst.clip ? { clip: w.worst.clip, t: w.worst.t } : { at: 'bind' }), parts: [w.A.name, w.B.name] };
      });
      out.ms = Date.now() - t0;
      out.clipSamples = opts.fast ? '10 per second (fast)' : '30 per second, 12 to 150 per clip';
    }
    // mech_audit: connectivity, overlap at rest, clip seams, planted contacts, ground (core/mech-audit.js)
    if (state.audit) out.audit = runAudit(state, built, ctx, { boxPairs, overlap, posedBox, posedPart, fleshContacts: (gap) => fleshContacts(built, ctx.parts, gap) }, P, opts);
  } finally { ctx.done(); }
  out.rigidParts = ctx.parts.length;
  if (state.overlaps?.length) out.allowedOverlaps = measured ? state.overlaps.map((o, k) => ({ ...o, measured: measured[k] })) : state.overlaps;
  if (autoOv.length) out.autoOverlaps = autoOv.map((o) => `${o.a} ~ ${o.b}`);
  return out;
}
