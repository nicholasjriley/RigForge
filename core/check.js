// Checks an AI can act on: numbers + named problems + a suggested fix op for each.
// Every weight fix that check suggests has been SIMULATED first (the edit is applied to a copy of the weights and the
// same deformation is re-measured), and comes with `predicted`. If no local weight edit helps, the problem says so
// instead of handing out a fix that does nothing.
import { worldPose, skinPart, clipSampler } from './anim.js';
import { withoutPerson } from './people/index.js';
import { clipFrames, hasSprings } from './springs.js';
import { softClashes } from './softclash.js';
import { foldedSkin } from './foldcheck.js';
import { prepShape, makeField } from './sdf.js';
import { OPS, resolvePoint, parseColor, densityOf } from './ops.js';
import { hangTime, massLumps } from './airborne.js';
import { applyWeightEdits } from './build.js';
import { jointMotions, mechCheck } from './mech-check.js';
import { zfightCheck } from './zfight.js';
import { hiddenMovers } from './buried.js';
import { lodClash as lodClashTest, lodClashProblems } from './lod-clash.js';
import { fitColliders } from './colliders.js';
import { resolveSockets } from './sockets.js';
import { adjacency, packWeights } from './weights.js';
import { evaluate as evalContract, measurer, measureMove } from './contract.js';
import { sub, norm, perpFrame, quatAxisAngle, quatFromEuler, quatRotate, mirrorName, lerp, dist, segClosest, r4, hyp3 } from './math.js';
import { farFromMesh } from './account.js';
import { softChains } from './chains.js';
import { segmentedReport } from './segmented.js';
import { ringReport } from './rings.js';
import { layerClashes } from './layers.js';
import { emptyClips } from './restclip.js';
import { sinkProblems } from './sinks.js';
import { skinProblems } from './skinmap.js';
import { furFlow } from './fur.js';
import { noWebs, isWeb } from './membrane.js';
import { featureOf } from './template.js';

// ---------- thresholds ----------
export const LIMITS = {
  stretchWarn: 2.2,   // an edge 2.2x its rest length is a visible smear
  stretchInfo: 1.8,
  webStretch: 2.6,    // the skin of a wing or fin (add_membrane) is meant to give, up to here
  squashInfo: 3.5,    // compression on the inside of a bend is normal for linear-blend skinning; only extreme is reported
  leakWeight: 0.2,    // a bone with > this weight on skin where neither its flesh nor its parent's/child's passes = leak
};

// Range of motion used by the flex test, by bone role: [pattern, bendDeg, twistDeg] (null = not tested).
// Torso bones share a bend between them, so each is tested at the angle one segment really takes.
export const ROM = [
  [/^(toes|thumb|index|middle|ring|little)/, null],
  [/^(spine|chest)/, 30, 25],
  [/^neck/, 35, 35],
  [/^head$/, 40, 45],
  [/^jaw/, 25, 0],
  [/^shoulder\./, 25, 15],
  [/^(upperArm|lowerArm)\./, 70, 50],
  [/^hand\./, 50, 40],
  [/^upperLeg\./, 60, 30],
  [/^lowerLeg\./, 70, 20],
  [/^foot\./, 35, 15],
  [/^tail_/, 35, 25],
  // creature parts by name (bones made by hand get these too)
  [/^(antenna)/, 50, 30], [/^eyestalk/, 45, 20], [/^(feeder|mxp|mandible|chelicera|fang)/, 30, 10],
  [/^leg\d+_1\b/, 35, 15], [/^leg\d+_/, 50, 15], [/^(claw|pincer)/, 40, 25], [/^stinger/, 35, 0],
  [/^wing_1/, 70, 40], [/^wing/, 50, 30], [/^(fin|tailfin)/, 35, 15], [/^spine_/, 25, 15],
  [/^(arm\d+_|tentacle)/, 45, 30], [/^mantle/, 20, 15],
  [/./, 60, 40],
];
// Bend/twist range by bone role (templates tag bones; add_bone can too). A role beats the name rules.
export const ROLE_ROM = {
  body: [20, 15], spine: [25, 15], neck: [35, 35], head: [40, 45], jaw: [25, 0],
  leg_root: [35, 15], leg_mid: [50, 15], leg_tip: [45, 10],
  claw: [45, 30], palm: [35, 30], pincer: [35, 0], antenna: [50, 30], eyestalk: [45, 20],
  feeder: [30, 10], mandible: [30, 0], fang: [30, 0], tail: [35, 25], stinger: [35, 0],
  wing_1: [70, 40], wing_2: [50, 30], wing_3: [40, 20], wing: [50, 30], fin: [35, 15], tailfin: [35, 15],
  tentacle: [45, 30], bird_thigh: [45, 20], bird_shin: [70, 15], bird_tarsus: [60, 15], toes: null,
};
// romFor(bone or name): a bone object with a known role uses ROLE_ROM, otherwise the name rules.
export function romFor(b) {
  if (b && typeof b === 'object') {
    if (b.role === 'soft') { const s = b.spring || b.live || {}; return { bend: Math.max(1, Math.round((s.limit ?? 15) * (s.amount ?? 1))), twist: 0 }; } // a person's soft movement never swings further
    if (b.role && b.role in ROLE_ROM) { const r = ROLE_ROM[b.role]; return r ? { bend: r[0], twist: r[1] } : null; }
    b = b.name;
  }
  for (const [re, bend, twist] of ROM) if (re.test(b)) return bend == null ? null : { bend, twist };
  return null;
}

// ---------- mesh prep ----------
function edgesOf(idx) {
  const set = new Set(), out = [];
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + ((k + 1) % 3)];
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    if (!set.has(key)) { set.add(key); out.push(a, b); }
  }
  return Uint32Array.from(out);
}

// Skinned (non-rigid) parts with their edges and rest lengths.
// (webs apart: the skin of a wing is stretched by one finger moving alone, which no clip does; what the clips do to it counts)
function prepParts(built, webs = false) {
  return built.parts.filter((p) => !p.rigid && !!(p.web || p.stretchy) === webs).map((part) => {
    const E = edgesOf(part.indices), P = part.positions, L0 = new Float32Array(E.length / 2);
    for (let e = 0; e < E.length; e += 2) {
      const a = E[e] * 3, b = E[e + 1] * 3;
      L0[e / 2] = hyp3(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
    }
    return { part, E, L0, nb: null };
  });
}

const B_ORDER = (bones) => {
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  const parent = bones.map((b) => (b.parent && idx.has(b.parent) ? idx.get(b.parent) : -1));
  const subtree = (j) => { const s = new Set([j]); let grew = true; while (grew) { grew = false; parent.forEach((p, k) => { if (p >= 0 && s.has(p) && !s.has(k)) { s.add(k); grew = true; } }); } return s; };
  return { idx, parent, subtree };
};

// Measure one pose. Only edges that DEFORM (length changes > 5%) count, so the numbers describe the joint band,
// not the rigidly moving limb or the untouched rest of the body.
//   stretch = 95th-percentile elongation of the deforming edges (min rank 3, so lone simplifier slivers don't count)
//   squash  = the same for compression (1/ratio)
//   hot     = where the worst stretch is (bind-pose centroid of the top edges), its radius, and who owns it
// keyed scale (a drop swelling, a shoe squashing) is meant: measure skinning as if every bone were unscaled
const unscaled = (W) => { let any = false; for (const v of W.values()) if (v.s) { any = true; break; } if (!any) return W; const m = new Map(); for (const [k, v] of W) m.set(k, { q: v.q, p: v.p }); return m; };
function measure(sk, bones, world, over, size) {
  const rows = [];
  let stretched = 0;
  for (const s of sk) {
    const part = over?.get(s.part) || s.part;
    const P = s.part.positions, Q = skinPart(part, bones, unscaled(world), null), E = s.E, L0 = s.L0;
    for (let e = 0, m = 0; e < E.length; e += 2, m++) {
      const l0 = L0[m];
      if (l0 < 1e-6) continue;
      const a = E[e] * 3, b = E[e + 1] * 3;
      const r = hyp3(Q[a] - Q[b], Q[a + 1] - Q[b + 1], Q[a + 2] - Q[b + 2]) / l0;
      if (r < 1.05 && r > 1 / 1.05) continue;
      if (r > 1.8) stretched++;
      rows.push([r, s, E[e], E[e + 1], part]);
    }
  }
  const n = rows.length;
  if (!n) return { stretch: 1, squash: 1, stretchedPct: 0, deforming: 0, hot: null };
  const k = Math.min(n - 1, Math.max(2, Math.floor(n * 0.05)));
  rows.sort((x, y) => y[0] - x[0]);
  const stretch = Math.max(1, rows[k][0]);
  const squash = Math.max(1, 1 / rows[n - 1 - k][0]);
  let hot = null;
  if (stretch > 1.05) {
    const top = rows.slice(0, k + 1).filter((r) => r[0] > 1.05).map((r) => {
      const P = r[1].part.positions;
      return { p: [0, 1, 2].map((c) => (P[r[2] * 3 + c] + P[r[3] * 3 + c]) / 2), r };
    });
    let c = top[0].p, keep = top;
    for (let it = 0; it < 3; it++) {
      keep = top.filter((t) => dist(t.p, c) < size * 0.12);
      if (!keep.length) keep = [top[0]];
      c = [0, 1, 2].map((i) => keep.reduce((a, t) => a + t.p[i], 0) / keep.length);
    }
    const radius = Math.max(0.02, ...keep.map((t) => dist(t.p, c)));
    const own = new Map();
    for (const t of keep) {
      const part = t.r[4];
      for (const v of [t.r[2], t.r[3]]) for (let q = 0; q < 4; q++) {
        const w = part.weights[v * 4 + q];
        if (w) own.set(part.joints[v * 4 + q], (own.get(part.joints[v * 4 + q]) || 0) + w / (keep.length * 2));
      }
    }
    const owners = [...own].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([j, w]) => ({ bone: bones[j].name, w: r4(w) }));
    const verts = [];
    for (const t of keep) for (const v of [t.r[2], t.r[3]]) verts.push([t.r[4], v]);
    hot = { at: c, radius, owners, count: keep.length, verts, own };
  }
  return { stretch, squash, stretchedPct: (100 * stretched) / n, deforming: n, hot };
}

// Apply ONE weight_edit to a copy of the built weights (all skinned parts it touches) -> Map part -> overridden part.
function simulateEdit(sk, built, state, edit) {
  const { bones, index } = built, B = bones.length;
  const byName = new Map(bones.map((b) => [b.name, b]));
  const c = resolvePoint(byName, edit.center), r = edit.radius;
  const over = new Map();
  for (const s of sk) {
    // a skinned solid ships unwelded (flat faces) but was weighted welded: edit that mesh, then copy to the corners
    const w = s.part.welded, P = (w || s.part).positions, n = P.length / 3;
    let touches = false;
    for (let i = 0; i < n && !touches; i++) if (hyp3(P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]) < r) touches = true;
    if (!touches) continue;
    // Exact: build keeps the dense weights after the doc's own weight edits, so appending this edit and packing
    // reproduces what a rebuild with the op appended gives. (Fallback: rebuild dense from the packed weights.)
    let W, fb;
    if (s.part.dense && s.part.dense.length === n * B) { W = Float32Array.from(s.part.dense); fb = s.part.target; }
    else {
      W = new Float32Array(n * B); fb = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        fb[i] = s.part.joints[i * 4];
        for (let q = 0; q < 4; q++) { const w = s.part.weights[i * 4 + q]; if (w) W[i * B + s.part.joints[i * 4 + q]] += w; }
      }
    }
    s.nb ||= adjacency(n, (w || s.part).indices);
    applyWeightEdits({ weightEdits: [edit] }, W, P, n, B, s.nb, byName, index);
    let { joints, weights } = packWeights(W, n, B, state.settings.maxInfluences, state.settings.minWeight, fb);
    if (w) {
      const corners = (src) => { const out = new src.constructor(w.indices.length * 4); for (let i = 0; i < w.indices.length; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = src[w.indices[i] * 4 + c]; return out; };
      joints = corners(joints); weights = corners(weights);
    }
    over.set(s.part, { positions: s.part.positions, joints, weights });
  }
  return over;
}

// Try a few local weight edits around a hot spot; return the best one that really helps (>= 7% less stretch).
function findFix(ctx, evalStretch, base, hot, movingBones) {
  if (!hot) return null;
  const { sk, built, state, bones } = ctx;
  const at = hot.at.map(r4);
  const r0 = Math.min(0.25, Math.max(0.03, hot.radius * 1.5));
  const cands = [
    { op: 'weight_edit', mode: 'smooth', center: at, radius: r4(r0), amount: 1 },
    { op: 'weight_edit', mode: 'smooth', center: at, radius: r4(Math.min(0.35, r0 * 1.8)), amount: 1 },
  ];
  // Leak / tail: the moving bones own little of the hot spot (often under 10%: a heat-diffusion tail far from the
  // joint, which linear-blend skinning turns into a smear) -> take their weight away there.
  const movingW = [...hot.own].filter(([j]) => movingBones.has(bones[j].name)).sort((a, b) => b[1] - a[1]);
  const stillOwner = hot.owners.find((o) => !movingBones.has(o.bone));
  if (movingW.length && stillOwner && movingW[0][1] < 0.5) {
    const mb = bones[movingW[0][0]], sb = bones.find((b) => b.name === stillOwner.bone);
    const dm = dist(hot.at, segClosest(hot.at, mb.head, mb.tail)[1]), ds = dist(hot.at, segClosest(hot.at, sb.head, sb.tail)[1]);
    for (const rr of [Math.min(r0, dm * 0.9), Math.min(r0 * 1.8, dm * 0.9)].map(r4)) {
      if (rr > 0.02) cands.push({ op: 'weight_edit', mode: 'remove', bone: mb.name, center: at, radius: rr, amount: 1, _why: `'${mb.name}' owns only ${Math.round(movingW[0][1] * 100)}% here, ${r4(dm)} m from it and ${r4(ds)} m from '${sb.name}'` });
    }
  }
  // RF-173 the other way round: the moving bone owns most of the spot but the top still owner's leftover weight pins
  // it (the skin tears between them) -> take the still bone's weight away there; and shift the hand-over point (pull
  // the moving bone's weight halfway toward the still bone, or the still bone's toward the moving one).
  if (movingW.length && stillOwner) {
    const mb = bones[movingW[0][0]], sb = bones.find((b) => b.name === stillOwner.bone);
    if (mb && sb) {
      const pm = segClosest(hot.at, mb.head, mb.tail)[1], ps = segClosest(hot.at, sb.head, sb.tail)[1], dm = dist(hot.at, pm), ds = dist(hot.at, ps);
      const own = (b) => Math.round((hot.own.get(bones.indexOf(b)) || 0) * 100);
      for (const rr of [Math.min(r0, ds * 0.9), Math.min(r0 * 1.8, ds * 0.9)].map(r4)) {
        if (rr > 0.02) cands.push({ op: 'weight_edit', mode: 'remove', bone: sb.name, center: at, radius: rr, amount: 1, _why: `still bone '${sb.name}' keeps ${own(sb)}% here and pins skin that '${mb.name}' (${own(mb)}%) moves; ${r4(ds)} m from '${sb.name}', ${r4(dm)} m from '${mb.name}'` });
      }
      const mid = (p) => [0, 1, 2].map((k) => r4(hot.at[k] + (p[k] - hot.at[k]) * 0.5));
      const rh = r4(Math.max(0.03, r0));
      cands.push({ op: 'weight_edit', mode: 'add', bone: mb.name, center: mid(ps), radius: rh, amount: 0.5, _why: `hands the skin over to '${mb.name}' nearer '${sb.name}' (shifts the hand-over toward the still bone)` });
      cands.push({ op: 'weight_edit', mode: 'add', bone: sb.name, center: mid(pm), radius: rh, amount: 0.5, _why: `hands the skin over to '${sb.name}' nearer '${mb.name}' (shifts the hand-over toward the moving bone)` });
    }
  }
  let best = null;
  for (const c of cands) {
    const e = { ...c }; delete e.op; delete e._why;
    const v = evalStretch(simulateEdit(sk, built, state, e));
    if (!best || v < best.v) best = { c, v };
  }
  if (!best || best.v > base * 0.93) return { none: true, tried: cands.length, bestPredicted: best ? r4(best.v) : null };
  const fix = { ...best.c }; const why = fix._why; delete fix._why;
  return { fix, predicted: r4(best.v), why };
}

// ---------- flex test ----------
function motionsFor(b) {
  const jm = jointMotions(b); // bones with a set_joint type bend only the way the joint allows
  if (jm) return jm;
  const rom = romFor(b);
  if (!rom) return [];
  const d = norm(sub(b.tail, b.head));
  const [u, w] = perpFrame(d);
  const out = [[u, rom.bend, 'bend'], [w, rom.bend, 'bend']];
  if (rom.twist) out.push([d, rom.twist, 'twist']);
  return out.map(([axis, deg, label]) => ({ q: quatAxisAngle(axis, (deg * Math.PI) / 180), deg, label }));
}

// settings.flexTogether: bones that only ever move together (the fingers of a wing membrane, a fan of feathers) are
// flexed as one group, each by its own motion at once, and reported under the group's first bone. Each entry is a
// pattern ('finger_*.L', one group) or a list of names / patterns (one group). Follower joints are never in a group.
const flexGlob = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
export function flexGroups(bones, spec) {
  const taken = new Set(), out = [];
  for (const e of Array.isArray(spec) ? spec : []) {
    const res = (Array.isArray(e) ? e : [e]).map(flexGlob);
    const members = bones.filter((b) => b.parent && !b.joint?.follow && !taken.has(b.name) && res.some((r) => r.test(b.name)));
    for (const b of members) taken.add(b.name);
    out.push({ spec: e, members });
  }
  return out;
}
// one pose per motion index: every member takes its own k-th motion at once (a member with fewer motions sits still)
function flexMotions(members) {
  const per = members.map(motionsFor), out = [];
  for (let k = 0; k < Math.max(0, ...per.map((m) => m.length)); k++) {
    const quats = {}; let lead = null;
    members.forEach((x, i) => { const m = per[i][k]; if (m) { quats[x.name] = m.q; lead ||= m; } });
    out.push({ quats, label: lead.label, deg: lead.deg });
  }
  return out;
}

export function flexTest(built, { bones: only = null, ctx = null } = {}) {
  const { bones } = built;
  const c = ctx || makeCtx(built, null);
  const res = [], groupOf = new Map();
  // (a person's soft hair swings as one head of hair: the back and side locks, link by link)
  const locks = bones.some((b) => b.role === 'soft' && b.region === 'hair') ? [1, 2, 3, 4, 5].map((n) => `soft_hair*_${n}`) : [];
  for (const g of flexGroups(bones, [...[c.state?.settings?.flexTogether || []].flat(1), ...locks])) if (g.members.length > 1) for (const x of g.members) groupOf.set(x.name, g.members);
  for (const b of bones) {
    if (!b.parent) continue;
    if (b.joint?.follow) continue; // a follower joint moves with its leader's flex, never on its own
    const members = groupOf.get(b.name) || [b];
    if (members[0] !== b) continue; // a flexTogether group is flexed once, under its first bone
    if (only && !members.some((x) => only.includes(x.name))) continue;
    let worst = null;
    for (const m of flexMotions(members)) {
      const world = worldPose(bones, { quats: m.quats });
      const s = measure(c.sk, bones, world, null, c.size);
      s.motion = m.label; s.deg = m.deg; s.world = world;
      if (!worst || s.stretch > worst.stretch) worst = { ...s, squashMax: Math.max(worst?.squashMax || 1, s.squash) };
      else worst.squashMax = Math.max(worst.squashMax, s.squash);
    }
    if (!worst) continue;
    res.push({
      bone: b.name, ...(members.length > 1 ? { group: members.map((x) => x.name) } : {}), motion: worst.motion, deg: worst.deg,
      stretch: r4(worst.stretch), squash: r4(worst.squashMax), stretchedPct: r4(worst.stretchedPct),
      near: worst.hot ? worst.hot.at.map(r4) : null, radius: worst.hot ? r4(worst.hot.radius) : null, owners: worst.hot?.owners || [],
      worstStretch: r4(worst.stretch), badEdgesPct: r4(worst.stretchedPct), // v0.1 field names
      _hot: worst.hot,
    });
  }
  return res.sort((a, b) => b.stretch - a.stretch);
}

function makeCtx(built, state) {
  const { bones } = built;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bones) for (const p of [b.head, b.tail]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { sk: prepParts(built), webs: prepParts(built, true), bones, built, state, size: Math.max(0.1, ...hi.map((h, i) => h - lo[i])), tree: B_ORDER(bones) };
}

// ---------- weight leaks ----------
// Skin should only be dragged by bones whose flesh passes there (build stores up to 4 per vertex), their parents
// or their children. A big barrel torso next to an arm is the classic case.
function leakTest(ctx) {
  const { built, bones, tree } = ctx;
  const rel = (x, y) => x === y || tree.parent[x] === y || tree.parent[y] === x;
  const groups = new Map();
  for (const part of built.parts) {
    if (part.rigid || !part.near) continue;
    const n = part.positions.length / 3, P = part.positions, N = part.near;
    for (let v = 0; v < n; v++) {
      const x = N[v * 4];
      if (x < 0) continue;
      const legit = (j) => { for (let q = 0; q < 4 && N[v * 4 + q] >= 0; q++) if (rel(N[v * 4 + q], j)) return true; return false; };
      for (let q = 0; q < 4; q++) {
        const w = part.weights[v * 4 + q], j = part.joints[v * 4 + q];
        if (w <= LIMITS.leakWeight || legit(j)) continue;
        const key = `${x}>${j}`;
        if (!groups.has(key)) groups.set(key, { owner: x, bone: j, part: part.name, n: 0, w: 0, pts: [], total: n });
        const g = groups.get(key);
        g.n++; g.w += w; g.pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
      }
    }
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.n < Math.max(12, g.total * 0.01)) continue;
    const c = [0, 1, 2].map((i) => g.pts.reduce((a, p) => a + p[i], 0) / g.n);
    const spread = Math.sqrt(g.pts.reduce((a, p) => a + dist(p, c) ** 2, 0) / g.n);
    const lb = bones[g.bone];
    const dBone = dist(c, segClosest(c, lb.head, lb.tail)[1]);
    out.push({ owner: bones[g.owner].name, bone: lb.name, part: g.part, verts: g.n, avgW: r4(g.w / g.n), at: c.map(r4), spread: r4(spread), dBone: r4(dBone) });
  }
  return out.sort((a, b) => b.verts * b.avgW - a.verts * a.avgW);
}

// ---------- clips ----------
function clipTest(ctx, state) {
  const { sk, bones, size } = ctx;
  const res = [], byN = new Map(bones.map((b) => [b.name, b]));
  // webs without pleats, by the distance between the tips of their rays
  const folding = (state.solids || []).filter((s) => s.csg?.prim?.kind === 'membrane' && !s.csg.prim.pleats && s.bones?.length).map((s) => { let o = 0; const tips = s.csg.prim.rows.map((r) => { const l = s.bones.slice(o, (o += r.bones)); return l.length > 1 ? byN.get(l.at(-1)) : null; }).filter(Boolean), width = (at) => { let w = 0; for (let i = 1; i < tips.length; i++) w += Math.hypot(...sub(at(tips[i]), at(tips[i - 1]))); return w; }; return { name: s.name, width, rest: tips.length > 2 ? width((b) => b.tail) : 0 }; }).filter((s) => s.rest > 0);
  for (const clip of state.clips) {
    // with spring bones, the clip is stateful: test the simulated frames the GLB will carry
    const sim = hasSprings(bones, state.settings) ? clipFrames(bones, clip, { settings: state.settings }) : null;
    for (const r of sim?.ropes || []) if (r.over > Math.max(0.004, r.length * 0.01)) res.ropes = [...(res.ropes || []), { clip: clip.name, ...r }];
    const { fn, duration } = sim ? { duration: clip.duration } : clipSampler(clip, bones.map((b) => b.name));
    let worst = null, web = null;
    const N = 16;
    for (let i = 0; i < N; i++) {
      const t = (duration * i) / N;
      const world = sim ? sim.worlds[Math.round((i / N) * (sim.worlds.length - 1))] : worldPose(bones, fn(t));
      const m = measure(sk, bones, world, null, size);
      if (!worst || m.stretch > worst.stretch) worst = { ...m, t, world };
      for (const w of ctx.webs || []) { const e = measure([w], bones, world, null, size); if (!web || e.stretch > web.stretch) web = { stretch: r4(e.stretch), t: r4(t), part: w.part.name, near: e.hot?.at.map(r4) || null, bones: (e.hot?.owners || []).map((o) => o.bone) }; }
    }
    for (const s of folding) { let low = null; for (let i = 0; i <= N; i++) { const W = sim ? sim.worlds[Math.round((i / N) * (sim.worlds.length - 1))] : worldPose(bones, fn((duration * i) / N)), k = s.width((n) => { const b = W.get(n.name); return b.p.map((x, j) => x + quatRotate(b.q, sub(n.tail, n.head))[j]); }) / s.rest; if (!low || k < low.k) low = { k: r4(k), t: r4((duration * i) / N) }; } if (low.k < 0.35 && !(res.shrunk || []).some((x) => x.part === s.name)) res.shrunk = [...(res.shrunk || []), { clip: clip.name, part: s.name, ...low }]; }
    if (web && res) res.webs = [...(res.webs || []), { clip: clip.name, ...web }];
    if (worst) res.push({ clip: clip.name, t: r4(worst.t), stretch: r4(worst.stretch), squash: r4(worst.squash), near: worst.hot?.at.map(r4) || null, owners: worst.hot?.owners || [], _w: worst });
  }
  return res;
}

// ---------- thin sheets ----------
// A flat ellipsoid or box passes the "thinner than the voxel" test (that looks at its LARGEST size), yet a sheet
// thinner than the voxel can polygonise full of holes or not at all, depending on how it lies in the grid. So measure
// what the built mesh kept of its middle plane. -> [{id, group, thickness, voxel, lost (0-1)}]
function thinSheets(state, built, byName) {
  const out = [], ready = new Map();
  const prep = (s) => {
    if (!ready.has(s)) {
      const r = { ...s, mode: s.mode || 'add', rgb: [0, 0, 0] };
      for (const k of ['center', 'from', 'to']) if (s[k] != null) r[k] = resolvePoint(byName, s[k]);
      if (Array.isArray(s.via)) r.via = s.via.map((q) => resolvePoint(byName, q));
      ready.set(s, prepShape(r));
    }
    return ready.get(s);
  };
  const dy = built.settle || 0; // settings.settle moved the mesh, not the shapes
  for (const s of state.shapes) {
    if ((s.mode || 'add') !== 'add' || (s.kind !== 'ellipsoid' && s.kind !== 'box')) continue;
    const g = s.group || 'body', voxel = built.edges?.[g] ?? built.edge;
    const half = s.kind === 'ellipsoid' ? s.radii : s.size?.map((x) => x / 2);
    if (!half || Math.min(...half) >= voxel * 0.55 || Math.max(...half) < voxel * 0.55) continue;
    const mine = state.shapes.filter((o) => (o.group || 'body') === g);
    if (mine.some((o) => o.mode === 'shell')) continue;
    const thin = half.indexOf(Math.min(...half)), [i, j] = [0, 1, 2].filter((k) => k !== thin);
    const c = prep(s).center, q = s.rotation ? quatFromEuler(s.rotation) : null;
    const others = mine.filter((o) => o !== s && o.mode !== 'paint').map(prep);
    let n = 0, lost = 0;
    for (let a = 0; a < 8; a++) {
      for (let b = 0; b < 8; b++) {
        const u = (a + 0.5) / 4 - 1, v = (b + 0.5) / 4 - 1;
        if (s.kind === 'ellipsoid' && u * u + v * v > 0.81) continue;
        const l = [0, 0, 0]; l[i] = u * half[i]; l[j] = v * half[j];
        const w = q ? quatRotate(q, l) : l, p = [c[0] + w[0], c[1] + w[1], c[2] + w[2]];
        // points that were cut away on purpose, or are buried inside another shape, are not losses
        if (others.some((o) => (o.mode === 'subtract' ? o.f(p) < voxel : o.mode === 'intersect' ? o.f(p) > -voxel : o.f(p) < 0))) continue;
        n++;
        const m = [p[0], p[1] + dy, p[2]];
        if (built.parts.every((part) => farFromMesh([m], part.positions, part.indices, half[thin] + voxel * 0.75))) lost++;
      }
    }
    if (n >= 8 && lost / n > 0.25) out.push({ id: s.id, group: g, thickness: half[thin] * 2, voxel, lost: lost / n });
  }
  return out;
}

// ---------- the check ----------
// opts: flex (the skinned-skin tests: weight leaks, per-bone flex, clip stretch; the mechanical tests always run), fixes (simulate fix ops), clips (only these clips in the clip
// and mechanical tests: iterate on one animation), fast (mechanical tests at 10 samples/s, no simulated fixes)
// moves: a doc's legacy `moves` list (bird generators), measured when the contract declares none
// lodClash (opt-in, seconds on a busy rig): the rigid clash test on every add_lods level in the same poses, pairs that
// intersect only at LODn (core/lod-clash.js); true or {depth: m, cm3, rate}
export function check(state00, built, { flex = true, fixes = true, clips: only = null, fast = false, moves = null, lodClash = false } = {}) {
  const state0 = withoutPerson(state00);
  const unknown = only ? [only].flat().filter((n) => !state0.clips.some((c) => c.name === n)) : [];
  const state = only ? { ...state0, clips: state0.clips.filter((c) => [only].flat().includes(c.name)) } : state0;
  if (fast) fixes = false;
  const problems = [];
  const P = (severity, code, msg, fix, extra) => problems.push({ severity, code, msg, ...(fix ? { fix } : {}), ...(extra || {}) });
  const { parts, bones, stats } = built;
  for (const w of built.warnings) P('warn', 'build', w);
  // every part is a draw call: cars of 48 to 268 separate rigid parts all scored 100 (batch b1214d). A game asset (it has a
  // contract) is warned; a starting model or a turnaround is only told
  if (!state.settings.mergeByMaterial && state.settings.rig !== 'static') {
    const rigid = parts.filter((p) => p.rigid && p.rigid !== 'segmented'), onBones = new Set(rigid.map((p) => p.rigid)).size;
    if (rigid.length - onBones >= 40) P(state.contract ? 'warn' : 'info', 'draw-calls', `${parts.length} separate parts, so a game draws this model in at least that many draw calls: ${rigid.length} of them ride ${onBones} bone${onBones > 1 ? 's' : ''} and can be one mesh per bone. Fix: settings {mergeByMaterial: true, auditPieces: true} (only the file changes: overlap and clash tests still see the separate pieces).`, { op: 'settings', mergeByMaterial: true, auditPieces: true }, { cost: 0 });
  }
  // glTF holds one glow colour per material, so each shade of glow is a material (a draw call) of its own
  if (state.settings.textures !== 'bake') {
    const glows = (built.materials || []).filter((m) => m.emissive.some((x) => x > 0));
    const alike = new Set(glows.map((m) => `${m.name}|${m.metal}|${m.rough}|${m.opacity ?? 1}`)).size;
    // shades a hair apart (#ff1233 and #ff0f33) cost a material each for a difference nobody sees: name them
    const shades = [...new Map(glows.map((m) => ['#' + m.emissive.map((x) => Math.round(Math.min(1, x) * 255).toString(16).padStart(2, '0')).join(''), m.emissive])).entries()];
    const twins = shades.flatMap(([a, x], i) => shades.slice(i + 1).filter(([, y]) => x.every((v, k) => Math.abs(v - y[k]) <= 0.06)).map(([b]) => `${a} and ${b}`));
    if (glows.length - alike >= 3) P('info', 'glow-materials', `${glows.length} glTF materials glow, each a draw call of its own because a material holds one glow colour (colours ${[...new Set(glows.map((m) => '#' + m.emissive.map((x) => Math.round(Math.min(1, x) * 255).toString(16).padStart(2, '0')).join('')))].slice(0, 6).join(' ')}${glows.length > 6 ? ' ...' : ''}). ${twins.length ? `Nearly the same, so one colour would do: ${twins.slice(0, 4).join(', ')}. ` : ''}Use one shade per light (same colour and glow), or settings {textures:'bake'} for one material (see-through ones stay separate).`, undefined, { cost: 0 });
  }
  // glow above 1: glTF's emissiveFactor stops at 1 per channel, so the hue washes toward white (#27e0c8 x 1.3 -> #33ffff)
  {
    const hex = (e) => '#' + e.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
    const bake = state.settings.textures === 'bake', kept = state.settings.glowStrength && !bake;
    const washed = kept ? [] : (built.materials || []).filter((m) => { const k = Math.max(...m.emissive); return k > 1 && m.emissive.some((x) => Math.abs(Math.min(1, x) - x / k) > 0.06); });
    if (washed.length) P('info', 'glow-washed', `glow above 1 washes ${washed.length > 1 ? 'these glows' : 'this glow'} toward white in the GLB (each channel stops at 1): ${washed.slice(0, 4).map((m) => `${m.name} (hue ${hex(m.emissive.map((x) => x / Math.max(...m.emissive)))}) exports ${hex(m.emissive)}`).join(', ')}${washed.length > 4 ? ' ...' : ''}. ${bake ? 'A baked emissive texture clamps too: keep glow <= 1 and pick a brighter colour.' : 'Set settings {glowStrength: true} to keep the hue (KHR_materials_emissive_strength: the colour in emissiveFactor, the strength beside it; three.js, Blender, Babylon, Godot 4 and glTFast read it). The tools write it on every new settings op, so this doc is older or turned it off. Or keep glow <= 1 and pick a brighter colour.'}`, bake ? undefined : { op: 'settings', glowStrength: true }, { cost: 0 });
  }
  // a part hidden by a STEP to scale 0 (two keys under 12.5 ms apart, one of them 0 on an axis): the GLB writes a singular
  // node matrix, which some engines reject or turn into NaN normals. settings.hideScale writes a speck instead (info, cost
  // 0: the GLB plays as authored; it is a portability hint)
  if (!(state.settings.hideScale > 0)) {
    const zero = (v) => (Array.isArray(v) ? v : [v, v, v]).some((x) => Math.abs(x) < 1e-6), hits = [];
    for (const c of state.clips) for (const [b, ks] of Object.entries(c.scales || {})) {
      if (!Array.isArray(ks)) continue;
      for (let i = 1; i < ks.length; i++) if (ks[i]?.[0] - ks[i - 1]?.[0] < 0.0125 && zero(ks[i][1]) !== zero(ks[i - 1][1])) { hits.push(`'${b}' in '${c.name}' at t=${r4(ks[i][0])}s (${zero(ks[i][1]) ? 'hides' : 'shows'})`); break; }
    }
    const rest = built.bones.filter((b) => b.hideAtRest).length;
    if (hits.length) P('info', 'zero-scale', `${hits.length} bone${hits.length > 1 ? 's are' : ' is'} hidden or shown by a step to scale 0: ${hits.slice(0, 4).join(', ')}${hits.length > 4 ? ` +${hits.length - 4} more` : ''}${rest ? ` (and ${rest} bone${rest > 1 ? 's' : ''} hidden at rest sit at scale 0 between clips)` : ''}. A zero scale is a singular matrix in the GLB: Godot logs det == 0 errors, some engines get NaN normals or zero-size colliders. If your engine minds, settings {hideScale: 1e-4} writes 1e-4 instead of 0 (the part is still invisible, a speck at its bone head; bounds and culling stay as they are).`, { op: 'settings', hideScale: 1e-4 }, { cost: 0 });
  }
  // a hand-hidden bone (add_bone rest:'hidden') that no clip scales up is never seen at all
  const scaled = (c, n) => !!(c.scales?.[n]?.length || (c.layerOn && scaled(c.layerOn, n)));
  const unseen = built.bones.filter((b) => b.hideAtRest && !b.fx && !state0.clips.some((c) => scaled(c, b.name))).map((b) => b.name);
  if (unseen.length) P('warn', 'never-shown', `${unseen.slice(0, 8).join(', ')} ${unseen.length > 1 ? 'are' : 'is'} hidden at rest and no clip scales ${unseen.length > 1 ? 'them' : 'it'} up, so nothing on ${unseen.length > 1 ? 'them' : 'it'} is ever seen: ${((v) => (v ? `${unseen.length > 1 ? `'${v}' is` : 'it is'} an add_clip visible bone: show its parts in a clip, add_clip visible:{'${state0.solids.find((x) => x.bone === v)?.name || v}': [[0, false], [0.1, true]]}, or give the op that made it visibleRest:'shown'${unseen.length > 1 ? `; the others: key add_clip scales:{'${unseen.find((n) => n !== v)}':[[0,0],[0.1,1]]}, or drop rest` : ''}` : `key add_clip scales:{'${unseen[0]}':[[0,0],[0.1,1]]}, or drop rest`))(unseen.find((n) => built.bones.find((b) => b.name === n)?.vis))}.`);
  // E-08 animation layers (add_clip layer, settings.clipLayers): layers that can play together must not write the same channel
  const lclash = layerClashes(state, bones), lapart = [...(state.settings.layersApart || []), ...lclash.map((x) => [x.layers[0], x.layers[1]])]; // (each fix carries every pair, so applying two of them keeps both)
  for (const x of lclash) {
    const visOf = (id) => { const m = /^bone:(.+)\.scale$/.exec(id), b = m && bones.find((y) => y.name === m[1]); return b?.vis ? `${id} (the visibility of ${state.solids.filter((q) => q.bone === b.name).map((q) => q.name).slice(0, 4).join(', ')})` : id; };
    P('warn', 'layer-clash', `Layers '${x.layers[0]}' and '${x.layers[1]}' can play together, but their clips '${x.clips[0]}' and '${x.clips[1]}' both write ${x.channels.length} channel${x.channels.length > 1 ? 's' : ''}: ${x.channels.slice(0, 6).map(visOf).join(', ')}${x.channels.length > 6 ? ' ...' : ''}. A game playing both lets one override the other there. Key each channel in one layer only${x.onto ? ` (${x.onto.map((c) => `'${c}'`).join(' and ')} ${x.onto.length > 1 ? 'were' : 'was'} made with add_clip onto, so ${x.onto.length > 1 ? 'they carry' : 'it carries'} every track of the base clip: make a layer clip without onto, keying only its own bones)` : ''}, or, if the two never play at once, settings {layersApart: [['${x.layers[0]}', '${x.layers[1]}']]}.`, { op: 'settings', layersApart: lapart });
  }
  for (const q of built.problems || []) P(q.severity, q.code, q.msg, q.fix, q.cost != null ? { cost: q.cost } : undefined); // geometry-loss, tri-cap, paint-miss, paint-lost, name-clash, slivers, hull-dropped (core/account.js)
  // effect parts (gesture puffs, drops, sparks on fx bones) are paid for in every clip, hidden or not
  {
    const fxBones = new Set(bones.filter((b) => b.fx).map((b) => b.name)), count = (list) => list.reduce((a, p) => a + p.indices.length / 3, 0);
    const total = count(parts), fx = count(parts.filter((p) => fxBones.has(p.rigid)));
    if (fx > 8000 && fx > total / 2) P('warn', 'effects-heavy', `Effect parts (puffs, drops, sparks) are ${fx} of the model's ${total} triangles, and a game pays for them in every clip, hidden or not. Give the effect's gesture op detail:'game' and a particle limit such as particles:12 (set_ops; get_doc {what:'ops'} lists the ops), or drop the gesture and use the engine's particles.`, undefined, { cost: 0 });
    // a smaller share is still worth a line: which effects, and the knobs that trim them
    else if (fx > 600 && fx > total * 0.3) {
      const by = new Map();
      for (const p of parts) if (fxBones.has(p.rigid)) { const k = String(p.rigid).split(/[_.]/)[0] || p.rigid; /* flame_ball3_fire, flame_jet: flame */ by.set(k, (by.get(k) || 0) + p.indices.length / 3); }
      const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${Math.round(n)}`).join(', ');
      P('info', 'effects-share', `Effect parts are ${Math.round(fx)} of the model's ${Math.round(total)} triangles (${Math.round((fx / total) * 100)}%; ${top}). To trim them: the gesture op's detail:'game' and a lower particles (e.g. 6); flame and smoke take low:true (fewer tongues and lumps); steam takes a shorter life. set_ops edits the op (get_doc {what:'ops'} lists them).`, undefined, { cost: 0 });
    }
  }
  if (unknown.length) P('warn', 'check', `check clips: no clip ${unknown.map((n) => `'${n}'`).join(', ')} (clips: ${state0.clips.map((c) => c.name).join(', ')}).`);
  for (const w of built.notes || []) P('info', 'build', w);
  if (!bones.length) P('error', 'no-skeleton', 'No bones. Start with new_skeleton.', { op: 'new_skeleton', template: 'humanoid' });
  if (!parts.length) P('error', 'no-mesh', 'No geometry. Add flesh_bone / add_shape / add_solid.');
  // Over budget means the simplifier could not get there at this voxel size; a coarser detail is the fix (tris ~ 1/edge^2).
  // (It used to offer {maxTris: <the current value>}, which changes nothing.)
  // maxTris budgets the flesh only. A mesh merged per bone can hold solids too: count its flesh pieces, not the whole
  const fleshTris = built.parts.filter((x) => x.kind !== 'solid').reduce((a, x) => a + (x.pieces?.[0]?.kind ? x.pieces.reduce((n, q) => n + (q.kind === 'solid' ? 0 : q.ni / 3), 0) : x.indices.length / 3), 0);
  // ultra low poly (core/facet.js): the whole model against settings.budget, part by part
  const LP = built.lowpoly;
  if (LP?.budget != null && stats.tris > LP.budget * 1.05) {
    const big = [...stats.parts].sort((a, b) => b.tris - a.tris).slice(0, 5).map((p) => `${p.name} ${p.tris}`).join(', ');
    const floor = LP.style === 'faceted' && LP.solidTris < LP.budget;
    P('warn', 'lowpoly-budget', `${stats.tris} triangles is over settings.budget ${LP.budget} (+${Math.round((stats.tris / LP.budget - 1) * 100)}%). Biggest parts: ${big}. ${LP.style === 'faceted' ? (floor ? 'Every faceted part is already at its fewest facets: leave small shapes out (facet:false), give the big ones fewer sides (facet {sides, rings}), or raise the budget.' : `The authored solids alone are ${LP.solidTris} tris: give their hulls fewer sides or rings, or raise the budget.`) : 'Give the biggest hulls fewer sides or rings (a hull of V points is 2V - 4 tris), or raise the budget.'}`);
  }
  // settings.paintEdges adds triangles after simplifying, so a coarser detail cannot take them back: name them, and
  // when they are what puts the flesh over, offer paintEdges (false, or only the groups that need it), not detail
  if (fleshTris > state.settings.maxTris * 1.5 && built.edge) {
    const cut = (built.account || []).filter((a) => a.paintTris > 0), paintTris = cut.reduce((s, a) => s + a.paintTris, 0);
    const byPaint = paintTris && fleshTris - paintTris <= state.settings.maxTris * 1.5;
    const note = paintTris ? ` ${paintTris} of them are settings.paintEdges cuts (${cut.sort((a, b) => b.paintTris - a.paintTris).slice(0, 5).map((a) => `${a.group} ${a.paintTris}`).join(', ')}), which a coarser detail does not remove: set paintEdges:false, list only the groups that need crisp paint (paintEdges:['${cut[0].group}']), or use mark for the few marks that identify it.` : '';
    P('warn', 'tri-budget', `${fleshTris} flesh triangles is over budget ${state.settings.maxTris} at detail ${r4(built.edge)} m.${note}`, byPaint ? { op: 'settings', paintEdges: false } : { op: 'settings', detail: r4(built.edge * Math.sqrt(fleshTris / state.settings.maxTris)) });
  }
  // maxTris budgets the flesh, so a model can be far over it in all with no warning: say so (an info, no cost), with
  // the split and the way to make a hard whole-model budget
  else if (LP?.budget == null && !state.contract?.budget?.tris && stats.tris > state.settings.maxTris * 1.1) {
    const other = stats.tris - fleshTris;
    P('info', 'tri-total', `${stats.tris} triangles in all is over settings.maxTris ${state.settings.maxTris}: maxTris budgets only the flesh (${fleshTris}); solids, effects and marks (${other}) come on top${fleshTris > state.settings.maxTris ? ' and the flesh is over too' : ''}. For a hard budget on the whole model, give contract {budget: {tris: N}} (a FAIL line); for a smaller flesh mesh, settings {maxTris} or a coarser detail.`);
  }

  // Flesh thinner than the voxel: it polygonises into loose specks (build drops them) or vanishes. Say so up front,
  // with the numbers, before anyone has to spot missing antennae in a render.
  if (built.edge) {
    const gone = [], tips = [];
    for (const s of state.shapes) {
      if ((s.mode || 'add') !== 'add') continue;
      const lim = (built.edges?.[s.group || 'body'] ?? built.edge) * 0.55; // each group has its own voxel (settings.groupDetail)
      const rr = s.kind === 'ellipsoid' ? s.radii : s.kind === 'box' ? (s.size || []).map((x) => x / 2) : s.kind === 'torus' ? [s.thickness] : [s.radius].flat();
      const vals = (rr || []).filter((x) => typeof x === 'number');
      if (!vals.length) continue;
      if (Math.max(...vals) < lim) gone.push([s.id, Math.max(...vals), s.group || 'body']);
      else if (s.kind === 'capsule' && Math.min(...vals) < lim) tips.push([s.id, Math.min(...vals)]);
    }
    const ls = (a) => a.slice(0, 8).map(([id, r]) => `${id} (r ${r4(r)})`).join(', ') + (a.length > 8 ? ` +${a.length - 8} more` : '');
    if (gone.length) {
      const need = Math.min(...gone.map(([, r]) => r)) / 0.6, gs = [...new Set(gone.map((x) => x[2]))];
      const e = built.edges?.[gs[0]] ?? built.edge;
      P('warn', 'too-thin', `${gone.length} shapes are thinner than their group's voxel size (${gs.map((g) => `${g} ${r4(built.edges?.[g] ?? built.edge)} m`).join(', ')}) allows, so they break into specks or vanish: ${ls(gone)}. Thicken them, or give that group a finer voxel: settings.groupDetail {${gs[0]}: ${r4(need)}} (only that group gets slower), or move them to their own group.`, { op: 'settings', groupDetail: { [gs[0]]: r4(Math.min(need, e)) } });
    }
    if (tips.length) P('info', 'thin-tips', `${tips.length} tapered capsules end thinner than the voxel allows, so their last few mm break off (dropped as debris): ${ls(tips)}.`);
    const holed = thinSheets(state, built, new Map(bones.map((b) => [b.name, b])));
    if (holed.length) {
      const need = Object.fromEntries([...new Set(holed.map((h) => h.group))].map((g) => [g, r4(Math.min(...holed.filter((h) => h.group === g).map((h) => h.thickness)) * 0.8)]));
      // (cost 0: it names a loss that docs scored without before)
      P('warn', 'thin-sheet', `${holed.length} flat shape${holed.length > 1 ? 's are' : ' is'} thinner than the voxel and meshed with holes: ${holed.slice(0, 8).map((h) => `${h.id} (${r4(h.thickness)} m thick, voxel ${r4(h.voxel)} m, ${Math.round(h.lost * 100)}% missing)`).join(', ')}${holed.length > 8 ? ` +${holed.length - 8} more` : ''}. For the skin of a wing, fin or frill use add_membrane (a thin web between its bones); for a flag or sail add_solid (extrude or hull: exact at any thickness), or thicken it past the voxel, or give its group a finer voxel: settings ${JSON.stringify({ groupDetail: need })} (more triangles: raise settings.maxTris if the rest must not shrink).`, { op: 'settings', groupDetail: need }, { cost: 0 });
    }
  }

  // A horn, blade or hoop of straight solids end to end (info: it costs no score)
  { const byN = new Map(bones.map((b) => [b.name, b])), seg = segmentedReport(state.solids, (q) => resolvePoint(byN, q)); if (seg) P('info', 'segmented-curve', seg.msg, seg.fix, { cost: 0 });
    // A tyre lying flat round its spokes, a steering rim across its column, a chain whose links all face one way
    const ring = ringReport(state.solids, bones, (q) => resolvePoint(byN, q)); if (ring) P('warn', 'ring-turned', ring.msg, ring.fix, { cost: 0 }); }

  // A neck or tail fleshed one capsule per bone reads as a string of balls, and nothing else says so
  // (info, so it costs no score: docs that passed before still do)
  if (!state.settings.smoothChains && state.settings.style !== 'faceted') {
    const byN = new Map(bones.map((b) => [b.name, b]));
    const ready = state.shapes.filter((s) => s.from != null && s.to != null).map((s) => ({ ...s, from: resolvePoint(byN, s.from), to: resolvePoint(byN, s.to) }));
    const beads = softChains(ready, byN, 3);
    if (beads.length) P('info', 'beaded-chain', `${beads.slice(0, 6).map((c) => `${c[0].bone.name}..${c.at(-1).bone.name} (${c.length} pieces)`).join(', ')}${beads.length > 6 ? ` +${beads.length - 6} more` : ''} ${beads.length > 1 ? 'are' : 'is'} fleshed one capsule per bone: it swells at every joint and reads as a string of balls. Fix: settings {smoothChains: true} meshes each as one smooth curve; the shapes stay as they are.`, { op: 'settings', smoothChains: true });
  }

  // a person from before the walks on its own legs (saved docs keep the old ones until asked)
  if (state.person && state.person.motion !== 2 && state.clips.some((c) => /^(idle|walk)$/.test(c.procedural || ''))) P('info', 'person-motion', "This person has the plain idle and walk: straight fingers, still tail, ears and wings, and a walk that is not fitted to its legs. Add motion: 2 to its add_person op for the newer ones (heel to toe, slack hands, moving parts).", "set_ops: the same add_person with motion: 2", { cost: 0 });

  // a clip that never leaves the rest pose has no channels, and the GLB goes out without it: the game asks for 'shut' and
  // finds nothing (cost 0: docs scored without it before)
  if (state.settings.rig !== 'static' && state.clips.length) {
    const none = emptyClips(state, built.bones);
    if (none.length) {
      const keyed = none.find((c) => ['keys', 'quats', 'moves', 'positions', 'scales', 'morphs'].some((k) => Object.keys(c[k] || {}).length));
      P('warn', 'clip-empty', `${none.length > 1 ? 'Clips' : 'Clip'} ${none.slice(0, 6).map((c) => `'${c.name}'`).join(', ')}${none.length > 6 ? ` +${none.length - 6} more` : ''} never leave${none.length > 1 ? '' : 's'} the rest pose, so the GLB will not carry ${none.length > 1 ? 'them' : 'it'}. ${keyed ? 'If the game plays such a clip to bring parts back (a door shut, a lamp off), add holdRest: true to its add_clip: the bones it keys are then held at rest.' : 'Key a bone that moves, or remove it.'}`,
        keyed ? `the same add_clip '${keyed.name}' with holdRest: true` : { op: 'remove_clip', name: none[0].name }, { cost: 0 });
    }
  }

  skinProblems(P, state, noWebs(built.parts), built.materials || [], { parseColor, furFlow, isNose: (n) => featureOf(n) === 'nose' }); // add_skin (core/skinmap.js)
  if (state.person?.style === 'real' && state.settings.textures === 'bake') P('info', 'person-look', "A 'real' person with baked textures is one material, and web/people.js needs to tell skin from hair and cloth: this export shows plain colours. Keep vertex colours for it.", { op: 'settings', textures: 'vertex' }, { cost: 0 });

  // Feet that slide: a walk, trot or run whose planted feet wander reads as skating (or, at a negative speed, as
  // walking backwards on the spot), and nothing else here sees it. A warning that costs no score.
  {
    const ys = bones.flatMap((b) => [b.head[1], b.tail[1]]), floor = Math.min(...ys), tall = Math.max(...ys) - floor;
    const low = new Set(bones.filter((b) => /^(toes|foot|hand|paw|hoof)/i.test(b.name) && b.tail[1] - floor <= 0.06 * tall).map((b) => b.name));
    const tips = bones.filter((b) => low.has(b.name) && !low.has(b.parent)).map((b) => ({ bone: b.name, at: `${b.name}.tail` }));
    const travels = (c) => !c.gait?.travel && !c.root?.some?.((k) => Math.abs(k[1]?.[2] || 0) > 1e-4)
      && (c.gait || /^(walk|run|trot)$/.test(c.procedural || '') || /^(walk|run|trot)$/i.test(c.name));
    const moving = tips.length >= 2 ? state.clips.filter(travels).slice(0, 4) : [];
    if (moving.length) {
      const M = measurer(state, built), limit = Math.max(0.012, 0.05 * tall);
      const bad = moving.map((c) => ({ c, m: measureMove(M, { clip: c.name, kind: 'walk', contacts: tips }) }))
        .filter(({ m }) => m.skateMm != null && m.plantedFrames > 4 && (m.skateMm > limit * 1000 || m.measuredSpeed < -0.02 * tall));
      if (bad.length) {
        const c = bad.find((x) => x.c.procedural && !x.c.planted)?.c;
        P('warn', 'feet-slide', `Feet slide on the ground: ${bad.map((x) => `'${x.c.name}' ${Math.round(x.m.skateMm)} mm${x.m.measuredSpeed < 0 ? ' (and travels BACKWARDS)' : ''}`).join(', ')}. A planted foot should stay put while the body passes over it.`,
          c ? { op: 'procedural_clip', name: c.name, kind: c.procedural, planted: true } : 'remake the walk with procedural_clip {planted: true}, or add_ik the legs and use gait_clip', { cost: 0 });
      }
    }
  }

  // ground contact
  let sinkMs = 0;
  let minY = Infinity, maxY = -Infinity;
  const unshown = new Set(bones.filter((b) => b.hideAtRest).map((b) => b.name)), atRest = parts.filter((p) => !(p.rigid && unshown.has(p.rigid)));
  for (const p of atRest.length ? atRest : parts) for (let i = 1; i < p.positions.length; i += 3) { minY = Math.min(minY, p.positions[i]); maxY = Math.max(maxY, p.positions[i]); }
  if (parts.length && (minY < -0.02 || minY > 0.05)) P('info', 'ground', `Lowest point is y=${r4(minY)} (feet usually rest on y=0).`);

  // a clip that takes the model under the floor it stands on (a doc with a contract has its own line for this)
  if (bones.length && parts.length) {
    const t0 = Date.now();
    sinkProblems(state, built, P, { layered: (op) => { const s = { ...state, clips: [...state.clips] }; OPS.add_clip.apply(s, { ...op, interp: 'linear', keys: {} }); return s.clips.at(-1); } });
    sinkMs = Date.now() - t0;
  }

  // bones inside flesh (skin tears / weird weights when a bone pokes outside the body)
  const byName = new Map(bones.map((b) => [b.name, b]));
  // Every flesh group counts (antennae fleshed in a finer 'fine' group are not "outside the body"), except eyes. Each
  // group is its own field (a subtract in one group - an armour plate's slot - must not carve another group), and a
  // bone is inside if ANY group's flesh covers it.
  const byGroup = new Map();
  for (const s of state.shapes) {
    const g = s.group || 'body';
    if (g === 'eyes') continue;
    const r = { ...s, mode: s.mode || 'add', rgb: parseColor(s.color, '#ccc') };
    for (const k of ['center', 'from', 'to']) if (s[k] != null) r[k] = resolvePoint(byName, s[k]);
    if (Array.isArray(s.via)) r.via = s.via.map((q) => resolvePoint(byName, q));
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(prepShape(r));
  }
  const weightedBones = new Set(), skinnedBones = new Set(), chained = new Set(state.solids.filter((s) => s.bones?.length > 1).map((s) => s.name)); // (a tube on a chain of bones is weighted by hand, not by being near)
  for (const p of parts) for (let i = 0; i < p.weights.length; i++) if (p.weights[i] > 0.05) { weightedBones.add(p.joints[i]); if (!p.rigid && !p.web && !chained.has(p.name)) skinnedBones.add(p.joints[i]); }
  // (a hollow garment counts as solid here: a bone inside a coat is inside, so use the shapes before its add_shell)
  const fields = [...byGroup.values()].filter((sh) => sh.some((s) => s.mode === 'add')).map((sh) => { const si = sh.findIndex((s) => s.mode === 'shell'); return makeField(si < 0 ? sh : sh.slice(0, si)); });
  if (fields.length) {
    const field = (q) => Math.min(...fields.map((f) => f(q)));
    for (const [j, b] of bones.entries()) {
      if (state.person && !b.name.startsWith('sp_')) continue; // (add_person's own bones lie inside its body, which is a mesh and not one of these shapes)
      if (!skinnedBones.has(j) || b.fx || b.noSkin) continue; // a bone that only carries rigid parts (robot limb, piston) has no skin to tear; fx bones float
      const out = [0.5].map((t) => field(lerp(b.head, b.tail, t))).filter((d) => d > 0.01);
      if (!out.length) continue;
      // a bone that carries solids and that no flesh shape names (an axle, a crest, a hat) got its skin only by being
      // near flesh: take it out of skinning, do not grow a blob of flesh round it
      const named = state.shapes.some((s) => s.bone === b.name || (s.bones || []).includes(b.name)), carries = state.solids.some((s) => s.bone === b.name || s.bones?.includes(b.name));
      if (carries && !named) P('warn', 'bone-outside', `Bone '${b.name}' carries only solids, but nearby flesh took skin weight from it, so moving it stretches that skin (its middle is ${r4(out[0])} m outside the flesh). Take it out of skinning: weight_edit {bone:'${b.name}', mode:'release'} (or add_bone deform:false).`, { op: 'weight_edit', bone: b.name, mode: 'release' });
      else P('warn', 'bone-outside', `Bone '${b.name}' middle is ${r4(out[0])} m outside the body flesh.`, { op: 'flesh_bone', bones: [b.name], radius: 0.04 });
    }
  }
  // The default blend is an absolute 0.02 m: a shape smaller than that, within it of a neighbour in its group, is
  // smoothed into a blob (insect eyes, thin rods meeting at a joint). Only shapes left at the default: a blend the
  // builder chose is meant. One warning, worst first, with the blend that keeps the small part.
  {
    const DEF = 0.02, size = (x) => {
      const v = x.kind === 'sphere' ? x.radius : x.kind === 'ellipsoid' ? Math.min(...(x.radii || [])) : x.kind === 'box' ? Math.min(...(x.size || [])) / 2
        : x.kind === 'torus' ? x.thickness : x.kind === 'loft' ? Math.min(...(x.sections || []).flatMap((q) => [q[1], q[2]])) : x.kind === 'cone' ? Math.max(x.radius || 0, x.tipRadius || 0) : x.radius;
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    const groups = new Map();
    for (const x of state.settings.style === 'faceted' ? [] : state.shapes) { // (faceted: each shape is its own hull, nothing blends)
      if ((x.mode || 'add') !== 'add' || x.paint) continue;
      const r = { ...x, mode: 'add', rgb: [0, 0, 0] };
      try {
        for (const k of ['center', 'from', 'to']) if (x[k] != null) r[k] = resolvePoint(byName, x[k]);
        if (Array.isArray(x.via)) r.via = x.via.map((q) => resolvePoint(byName, q));
        const sh = prepShape(r), c = sh.center || (sh.from && sh.to ? sh.from.map((v, k) => (v + sh.to[k]) / 2) : null);
        if (!c || !sh.f) continue;
        const g = x.group || 'body'; if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push({ x, sh, c, r: size(x) });
      } catch { /* a shape check reports elsewhere */ }
    }
    const melt = [];
    for (const list of groups.values()) {
      if (list.length > 400) continue; // (a generated group of hundreds of beads: too many pairs to judge here)
      for (const a of list) {
        if (a.x.blend != null || a.r == null || a.r >= DEF * 0.75) continue;
        for (const b of list) {
          if (b === a || b.x.blend != null) continue;
          const gap = b.sh.f(a.c) - a.r; // surface to surface, roughly
          if (gap < DEF) { melt.push({ id: a.x.id, r: a.r, near: b.x.id, gap: Math.max(0, gap) }); break; }
        }
      }
    }
    melt.sort((p, q) => p.r - q.r);
    if (melt.length) {
      const h = melt[0], k = r4(Math.max(0.001, h.r * 0.4)), more = melt.slice(1, 8).map((m) => `'${m.id}' (${r4(m.r)} m)`).join(', ');
      P('warn', 'blend-melts', `Shape '${h.id}' is ${r4(h.r)} m across its smallest radius, but the default blend is ${DEF} m and '${h.near}' is within it: the two are smoothed into one blob and the small part's shape is lost.${more ? ` Also ${more}${melt.length > 8 ? `, +${melt.length - 8} more` : ''}.` : ''} Give small shapes a small blend (about 0.4 x their radius): edit_shape {id:'${h.id}', set:{blend:${k}}}.`,
        { op: 'edit_shape', id: h.id, set: { blend: k } }, { shapes: melt.map((m) => ({ id: m.id, radius: r4(m.r), near: m.near, blend: r4(Math.max(0.001, m.r * 0.4)) })) });
    }
  }
  // A flesh shape names its bone (bone:'head') but its skin went to another (a mouth and teeth on a beard bone, a beak
  // on the jaw): bone is a hint and heat weights decide. The vertices on the shape's own surface tell. One warning for
  // the model, worst first: each shape is the same mistake with the same one-line fix.
  {
    const idx = new Map(bones.map((b, j) => [b.name, j])), hits = [];
    for (const p of parts) {
      if (!p.weights || p.rigid || p.kind === 'solid' || !byGroup.has(p.name)) continue;
      // (not flesh_bone's own wraps, flesh:<bone>: skin at a joint flowing on to the next bone is how they bend)
      const own = byGroup.get(p.name).filter((x) => x.mode === 'add' && x.bone && idx.has(x.bone) && !(x.bones || []).length && x.f && x.aabb && !String(x.id).startsWith('flesh:'));
      if (!own.length) continue;
      const n = p.positions.length / 3, k = p.joints.length / n, tol = (built.edge || 0.01) * 0.6;
      for (const sh of own) {
        const o = idx.get(sh.bone), [lo, hi] = sh.aabb;
        let cnt = 0, mine = 0; const other = new Map();
        for (let i = 0; i < n; i++) {
          const v = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]];
          if (v[0] < lo[0] - tol || v[1] < lo[1] - tol || v[2] < lo[2] - tol || v[0] > hi[0] + tol || v[1] > hi[1] + tol || v[2] > hi[2] + tol) continue;
          if (!(sh.f(v) < tol)) continue;
          cnt++;
          for (let q = 0; q < k; q++) { const j = p.joints[i * k + q], w = p.weights[i * k + q]; if (!(w > 0)) continue; if (j === o) mine += w; else other.set(j, (other.get(j) || 0) + w); }
        }
        if (cnt < 20 || mine / cnt >= 0.25) continue;
        const [top, tw] = [...other].sort((x, y) => y[1] - x[1])[0] || [];
        if (top == null || tw / cnt < 0.75 || !bones[top]) continue; // (a shape at a joint shares its skin: only a clear takeover counts)
        hits.push({ id: sh.id, bone: sh.bone, follows: bones[top].name, pct: Math.round((tw / cnt) * 100), own: Math.round((mine / cnt) * 100) });
      }
    }
    hits.sort((a, b) => b.pct - a.pct);
    if (hits.length) {
      const h = hits[0], more = hits.slice(1, 8).map((x) => `'${x.id}' (${x.bone}) ${x.pct}% on '${x.follows}'`).join(', ');
      P('warn', 'skin-not-own-bone', `Flesh shape '${h.id}' names bone '${h.bone}', but ${h.pct}% of its skin follows '${h.follows}' (${h.own}% follows '${h.bone}'), so it moves with '${h.follows}': bone is only a hint, and the heat weights went to the nearer bone.${more ? ` Also ${more}${hits.length > 8 ? `, +${hits.length - 8} more` : ''}.` : ''} Pin each: edit_shape {id, set:{bones:[its bone]}}.`,
        { op: 'edit_shape', id: h.id, set: { bones: [h.bone] } }, { shapes: hits.map(({ own, ...x }) => x) });
    }
  }
  // (control bones are targets, not skin; a contract's runtime bones - muzzle, yaw - drive no vertices by design)
  const runtime = new Set(state.contract?.bones?.runtime || []);
  const unused = bones.filter((b, j) => !weightedBones.has(j) && !b.control && !b.fx && !runtime.has(b.name)).map((b) => b.name);
  { // a realistic head that never changes its face (a hint, no score cost)
    const heads = [...(state.faceTools?.keys() || [])], played = (c) => !!c && (Object.keys(c.morphs || {}).length > 0 || played(c.layerOn)), clips = state.clips || [];
    if (heads.length && clips.length && !clips.some(played)) P('info', 'face-still', `the face of '${heads[0]}' never changes in any clip. One op gives a clip a mood (brows, lips off the teeth, nose, lids, jaw together): face_clip {mood:'snarl', into:'${clips[0].name}'}. Moods: snarl, fury, frown, glare, sneer, grin, worried, sad, afraid, surprised, pain, sleepy.`, { op: 'face_clip', mood: 'glare', into: clips[0].name }, { cost: 0 });
  }
  { // feathers: hundreds of hand-placed blades or flat panels where add_feathered_wing makes them all, and a feathered wing that no clip moves (hints, no score cost)
    const wings = (state.solids || []).filter((s) => s.csg?.prim?.kind === 'feathers'), blades = (state.solids || []).filter((s) => !s.web && /feather|plume|primar(y|ies)|covert|remex|pinion/i.test(s.name || ''));
    if (!wings.length && blades.length >= 24) P('info', 'hand-feathers', `${blades.length} feathers placed one by one (${blades[0].name} ...). For a wing, one op makes them all, with a painted picture, and they fan and fold by themselves: add_feathered_wing {name:'wing.L', style:'eagle', mirror:true}, then wing_clip {kind:'flap'}.`, undefined, { cost: 0 });
    const still = wings.filter((s) => { const arm = new Set(s.bones?.slice(0, 3)); const moves = (c) => !!c && (c.kind || [c.keys, c.quats].some((k) => k && Object.keys(k).some((b) => arm.has(b))) || moves(c.layerOn)); return !(state.clips || []).some(moves); }); if (still.length && (state.clips || []).length) P('info', 'wing-still', `${still.map((s) => s.name).join(', ')}: no clip moves ${still.length > 1 ? 'these wings' : 'this wing'}, so it stands wide open all the time. wing_clip {kind:'flap'} (or glide, fold, unfold, rest, display); onto a clip you have: wing_clip {kind:'rest', into:'${state.clips[0].name}'}.`, undefined, { cost: 0 });
    for (const w of wings) { // the shoulder has to sit in the body, or the whole wing floats beside it
      const b = bones.find((x) => x.name === w.bones?.[0]), tip = bones.find((x) => x.name === w.bones?.[2]); if (!b || !tip) continue; const A = Math.hypot(...[0, 1, 2].map((i) => tip.tail[i] - b.head[i])); let best = Infinity, out = 0; const own = new Set(state.solids.filter((s) => isWeb(s) || s.web).map((s) => s.name));
      for (const p of parts) if (!own.has(p.name) && p.normals) for (let i = 0; i < p.positions.length; i += 3) { const d = [0, 1, 2].map((k) => b.head[k] - p.positions[i + k]), l = Math.hypot(...d); if (l < best) { best = l; out = d[0] * p.normals[i] + d[1] * p.normals[i + 1] + d[2] * p.normals[i + 2]; } }
      if (best < Infinity && out > 0 && best > (state.solids.some((s) => s.web === w.name && s !== w) ? 0.1 : 0.02) * A) P('warn', 'wing-loose', `The shoulder of '${w.name}' (${b.name}.head, ${JSON.stringify(b.head.map(r4))}) is ${r4(best)} m outside the body: the wing floats beside it. Move 'at' into the body, about ${r4(best + 0.03 * A)} m nearer, and run add_feathered_wing again.`);
    }
  }
  { // flesh made see-through with opacity: an empty bag (a hint, no score cost), and light for a clip that is not there
    const seen = new Map(); for (const s of state.shapes || []) { const m = s.material && state.materials?.[s.material]; if (s.mode === 'add' && m?.opacity < 0.95 && m.opacity > 0.02) { const e = seen.get(s.material) || { ids: [], on: new Set() }; e.ids.push(s.id); [s.bone, ...(s.bones || [])].flat().forEach((b) => b && e.on.add(b.name || b)); seen.set(s.material, e); } }
    for (const [m, e] of seen) if (e.on.size >= 3) P('info', 'see-through-flesh', `The flesh of '${m}' (${e.ids.slice(0, 3).join(', ')}${e.ids.length > 3 ? ' ...' : ''}) is see-through by opacity: an empty bag whose far side shows and flickers. For a cave fish, a glass frog or a ghost that looks alive run the fix: bones, ribs and veins show through a skin that stays opaque. Then name what glows or lies inside: organs:[{name:'gut', points, radius, color, glow:1}].`, { op: 'add_insides', material: m }, { cost: 0 });
    for (const c of Object.keys(state.glowClips || {})) if (!(state.clips || []).some((x) => x.name === c)) P('warn', 'glow-clip', `glow_clip '${c}': there is no clip '${c}', so this light never plays. Clips: ${(state.clips || []).map((x) => x.name).join(', ') || 'none'}.`);
  }
  { // a jump that hangs in the air or snaps back, on a body with legs and no wings; and a web that shrinks to nothing when its rays close (hints, no score cost)
    const legs = bones.some((b) => /^leg|^foot|^paw|^toe/.test(b.role || '') || /(foot|paw|hoof|shin|calf|leg)/i.test(b.name)), wings = bones.some((b) => /^wing/.test(b.role || '') || /wing/i.test(b.name)) || (state.solids || []).some((s) => s.csg?.prim?.kind === 'feathers'); let lumps = null;
    if (legs && !wings) for (const c of state.clips || []) { const h = hangTime(state, bones, c, () => (lumps ||= massLumps(state, { resolvePoint, density: (n, d) => densityOf(state, n, d) }))); if (h) P('info', 'hang-time', `Clip '${c.name}' is off the ground from ${h.from} to ${h.to} s. A body in the air that long rises ${h.real} m; this one rises ${h.rise} m, so it ${h.rise < h.real ? 'seems to hang there' : 'seems yanked back down'}. The fix op keeps the poses and gives it the arc and the turning that its weight asks for${h.rise < h.real ? '' : ' (a much lower arc: for the same height give it more time in the air)'}. Meant as a cartoon jump or on another world: leave it, or set gravity.`, { op: 'airborne_clip', clip: c.name, gravity: 9.81, from: h.from, to: h.to }, { cost: 0 }); }
  }
  { // a cloud heaped up from balls (a hint, no score cost)
    const named = /cloud|mist\b|fog|smoke|vapou?r|steam/i, all = [...(state.solids || []).filter((s) => !s.web && named.test(s.name || '') && ['sphere', 'ellipsoid'].includes(s.csg?.prim?.kind)).map((s) => ({ n: s.name, on: s.bone, c: s.csg.prim.center, r: s.csg.prim.radii || [0, 0, 0].fill(s.csg.prim.radius) })), ...(state.shapes || []).filter((s) => named.test(s.id || '') && ['sphere', 'ellipsoid'].includes(s.kind) && s.mode === 'add').map((s) => ({ n: s.id, on: s.bone, c: s.center, r: s.radii || [0, 0, 0].fill(s.radius) }))].filter((b) => Array.isArray(b.c) && b.r.every(Number.isFinite)), heaps = new Map(); for (const b of all) heaps.set(b.on, [...(heaps.get(b.on) || []), b]);
    const B = [...heaps.values()].sort((a, b) => b.length - a.length)[0] || []; // (bone by bone: two far-off puffs of gun smoke are not one heap)
    if (B.length >= 4 && !(state.solids || []).some((s) => s.csg?.prim?.kind === 'cloud')) { const lo = [0, 1, 2].map((i) => Math.min(...B.map((b) => b.c[i] - b.r[i]))), hi = [0, 1, 2].map((i) => Math.max(...B.map((b) => b.c[i] + b.r[i])));
      const ends = bones.flatMap((b) => [b.head, b.tail]), span = Math.max(...[0, 1, 2].map((i) => Math.max(...ends.map((p) => p[i])) - Math.min(...ends.map((p) => p[i]))));
      if (Math.max(...[0, 1, 2].map((i) => hi[i] - lo[i])) > 0.03 * span) // (a speck of balls on a big model is an effect that a clip blows up, gun smoke, not a cloud in the scene)
      P('info', 'hand-cloud', `${B.length} balls make a cloud (${B[0].n} ...). One op makes a real one, soft at the edges and solid inside: remove the balls and run the fix. A trail or mane that bends: add_cloud {style:'wisp', points, radius, bones}.`, { op: 'add_cloud', name: 'cloudbank', at: [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2].map(r4), size: [0, 1, 2].map((i) => r4(hi[i] - lo[i])), ...(B[0].on ? { on: B[0].on } : {}) }, { cost: 0 }); }
  }
  if (unused.length) P('info', 'unused-bones', `${unused.length} bones drive no vertices: ${unused.slice(0, 12).join(', ')}${unused.length > 12 ? '...' : ''}`);

  // symmetry of sided bones
  for (const b of bones) {
    if (!/\.L$/.test(b.name) || b.turned) continue; // (turned: a copy_body turned away from the axes)
    const m = byName.get(mirrorName(b.name));
    if (b.ropeOf) continue; // (a rope lies as it falls)
    if (!m) { P('warn', 'symmetry', `'${b.name}' has no '${mirrorName(b.name)}' partner.`); continue; }
    const err = (cx) => Math.max(dist(b.head, [2 * cx - m.head[0], m.head[1], m.head[2]]), dist(b.tail, [2 * cx - m.tail[0], m.tail[1], m.tail[2]]));
    let e = err(0);
    // RF-193 an off-centre sub-assembly (three walkers on one root, a wing pod) mirrors about its common parent's x
    if (e > 0.005) {
      const up = (x) => { const out = []; const seen = new Set(); for (let q = byName.get(x.parent); q && !seen.has(q.name); q = byName.get(q.parent)) { seen.add(q.name); out.push(q); } return out; };
      const mine = new Set(up(b).map((q) => q.name)), common = up(m).find((q) => mine.has(q.name));
      if (common) e = Math.min(e, ...[common.head[0], common.tail[0], (common.head[0] + common.tail[0]) / 2].map(err));
    }
    if (e > 0.005) P('info', 'symmetry', `'${b.name}' and its mirror differ by ${r4(e)} m, about x=0 and about their common parent's x (fine if intentional).`);
  }

  // weights sanity
  for (const p of parts) {
    const n = p.positions.length / 3;
    let badSum = 0;
    for (let i = 0; i < n; i++) {
      const s = p.weights[i * 4] + p.weights[i * 4 + 1] + p.weights[i * 4 + 2] + p.weights[i * 4 + 3];
      if (Math.abs(s - 1) > 1e-3) badSum++;
    }
    if (badSum) P('error', 'weights-sum', `${p.name}: ${badSum} vertices' weights do not sum to 1.`);
  }

  let flexRes = null, leaks = null, clips = null, mech = null;
  const ms = sinkMs > 50 ? { ground: sinkMs } : {}; // where check's time went (flex = leak + flex tests, clips = clip stretch, mech = mechanical + audit)
  if (flex && bones.length && parts.length) {
    const ctx = makeCtx(built, state);

    let tm = Date.now();
    // weight leaks
    leaks = leakTest(ctx);
    for (const L of leaks.slice(0, 4)) {
      const r = r4(Math.min(0.3, Math.max(0.04, L.spread * 1.6), L.dBone * 0.9));
      const fix = { op: 'weight_edit', mode: 'remove', bone: L.bone, center: L.at, radius: r, amount: 1 };
      P(L.avgW > 0.45 || L.verts > 150 ? 'warn' : 'info', 'weight-leak',
        `'${L.bone}' drags ${L.verts} vertices of '${L.owner}' flesh (avg weight ${L.avgW}) around ${JSON.stringify(L.at)}, ${L.dBone} m from the bone. ` +
        `They will move with '${L.bone}' instead of '${L.owner}'. Usually the limb joint is buried inside a wide body: remove the weight (fix), and/or move the joint out to the skin surface.`,
        fix);
    }

    // per-bone flex test at realistic range of motion
    flexRes = flexTest(built, { ctx });
    for (const g of flexGroups(bones, state.settings?.flexTogether)) if (g.members.length < 2) P('warn', 'flex-group', `settings.flexTogether entry ${JSON.stringify(g.spec)} matches ${g.members.length ? `only '${g.members[0].name}'` : 'no bone'} (a group needs 2 or more parented bones that are not followers, and each bone joins only the first group that names it), so it flexes nothing together. Bones: ${bones.slice(0, 12).map((x) => x.name).join(', ')}${bones.length > 12 ? '...' : ''}.`);
    for (const f of flexRes.slice(0, 6)) {
      const sev = f.stretch > LIMITS.stretchWarn ? 'warn' : f.stretch > LIMITS.stretchInfo ? 'info' : null;
      if (sev) {
        const b = byName.get(f.bone);
        const movingBones = new Set((f.group || [f.bone]).flatMap((n) => [...ctx.tree.subtree(ctx.tree.idx.get(n))].map((j) => bones[j].name)));
        const motions = flexMotions(f.group ? f.group.map((n) => byName.get(n)) : [b]).map((m) => worldPose(bones, { quats: m.quats }));
        const evalStretch = (over) => Math.max(...motions.map((w) => measure(ctx.sk, bones, w, over, ctx.size).stretch));
        const fx = fixes ? findFix(ctx, evalStretch, f.stretch, f._hot, movingBones) : null;
        const where = f.near ? ` near ${JSON.stringify(f.near)} (r ${f.radius} m; owned by ${f.owners.map((o) => `${o.bone} ${Math.round(o.w * 100)}%`).join(', ')})` : '';
        let msg = `Bending '${f.bone}'${f.group ? ` together with ${f.group.slice(1).map((n) => `'${n}'`).join(', ')} (settings.flexTogether)` : ''} ${f.deg} deg (${f.motion}) stretches skin ${f.stretch}x${where}; ${f.stretchedPct}% of the deforming edges are > 1.8x.`;
        // numbered siblings (finger_1..4.L of a wing membrane) are usually posed together, never one alone
        const stem = !f.group && /\d/.test(f.bone) ? f.bone.replace(/\d+/g, '*') : null;
        if (stem && bones.filter((x) => flexGlob(stem).test(x.name)).length > 1) msg += ` If '${f.bone}' only ever moves with the other '${stem}' bones (a wing membrane's fingers, a fan of feathers), flex them as one: settings {flexTogether: ['${stem}']}.`;
        if (fx?.fix) msg += ` Simulated fix: ${fx.fix.mode} weights there -> ${fx.predicted}x${fx.why ? ` (${fx.why})` : ''}.`;
        else if (fx?.none) msg += ` No local weight edit helps (best of ${fx.tried} simulated: ${fx.bestPredicted}x), so it is geometry: ` +
          (b.parent ? `if '${f.bone}' starts inside a wide body, move its joint out to that body's surface (move_joint '${b.parent}' end:'tail' by a few cm, mirror:true), ` : '') +
          `taper/thin the flesh across the joint, or accept it as this pose's limit.`;
        P(sev, 'flex', msg, fx?.fix, fx?.fix ? { predicted: fx.predicted } : undefined);
      }
      if (f.squash > LIMITS.squashInfo) P('info', 'flex-squash', `Bending '${f.bone}' ${f.deg} deg squashes skin to 1/${f.squash} on the inside of the bend (volume loss; normal for linear-blend skinning unless it shows).`);
    }

    ms.flex = Date.now() - tm; tm = Date.now();
    // the clips that ship in the GLB
    clips = clipTest(ctx, state);
    for (const c of clips) {
      if (c.stretch <= LIMITS.stretchInfo) continue;
      const sev = c.stretch > LIMITS.stretchWarn ? 'warn' : 'info';
      const w = c._w.world;
      const evalStretch = (over) => measure(ctx.sk, bones, w, over, ctx.size).stretch;
      const moving = new Set(c.owners.map((o) => o.bone));
      const fx = fixes ? findFix(ctx, evalStretch, c.stretch, c._w.hot, moving) : null;
      let msg = `Clip '${c.clip}' at t=${c.t}s stretches skin ${c.stretch}x${c.near ? ` near ${JSON.stringify(c.near)} (${c.owners.map((o) => o.bone).join(', ')})` : ''}.`;
      if (fx?.fix) msg += ` Simulated fix -> ${fx.predicted}x.`;
      P(sev, 'clip-stretch', msg, fx?.fix, fx?.fix ? { predicted: fx.predicted } : undefined);
    }

    for (const w of clips.webs || []) if (w.stretch > LIMITS.webStretch) P('warn', 'web-stretch', `The ${state.solids?.some((s) => s.name === w.part) ? 'skin' : 'web'} '${w.part}' is pulled to ${w.stretch}x its rest size in clip '${w.clip}' at t=${w.t}s${w.near ? ` near ${JSON.stringify(w.near)} (${w.bones.join(', ')})` : ''}: real skin gives about 2x. Spread those rays less there, build the wing more open at rest, or move the ray it is sewn to nearer.`);
    { const B = bones.filter((b) => b.spring && /(^|_)(chain|rope|leash|rein|cable|cord|tether|lanyard)s?(_|\d|\.|$)/i.test(b.name)); if (B.length >= 3) P('info', 'hand-rope', `${B[0].name} .. ${B.at(-1).name} are spring bones. A spring is held at its root only: its far end drifts off what it is tied to and falls through the floor. For a rope, chain, rein or leash remove these bones and run add_rope {name, look:'chain', from, to, length}: both ends held, it drags on the floor and slides over the body in every clip.`, undefined, { cost: 0 }); }
    for (const r of clips.ropes || []) P('warn', 'rope-short', `Clip '${r.clip}' pulls the ends of '${r.rope}' ${r.reach} m apart at t=${r.at}s, but it is ${r.length} m long and a rope does not stretch: its end comes ${r.over} m off what it is tied to. Stop the body sooner in that clip (a leash stops an animal), tie it nearer, or give add_rope length:${Math.ceil(r.reach * 102) / 100}.`);
    for (const w of clips.shrunk || []) P('info', 'web-shrinks', `The web '${w.part}' closes to ${Math.round(w.k * 100)}% of its width in clip '${w.clip}' at t=${w.t}s and shrinks to a strip, as if it were rubber. Cloth, foil and wing skin gather in folds: run its add_membrane again with pleats:2 (1 = an umbrella).`, undefined, { cost: 0 });
    ms.clips = Date.now() - tm; tm = Date.now();
    // flesh through flesh (a beard into a belly): the mechanical tests only take rigid parts. No score cost: models
    // that passed before still do.
    if (!fast) for (const c of softClashes(state, built).slice(0, 4)) {
      P('warn', 'soft-clash', `'${c.a}' sinks ${+(c.depth * 100).toFixed(1)} cm into '${c.b}' in clip '${c.clip}' at t=${c.t}s (near ${JSON.stringify(c.at)}, carried by '${c.bone}'); at rest it does not. Turn that bone less there, move the part out, or if it is meant to: allow_overlap {a:'${c.a}', b:'${c.b}', why}.`, undefined, { cost: 0 });
    }
    ms.soft = Date.now() - tm; tm = Date.now();
    // skin that folds over itself in a clip pose (a crease or dark notch at a tight bend; stretch and squash miss it).
    // info, no score cost: models that passed before still do (RF-038)
    if (!fast) { const fo = foldedSkin(state, built); if (fo.length) P('info', 'skin-fold', `In ${fo.length} clip pose${fo.length > 1 ? 's' : ''} the skin folds over itself (triangles that face one way at bind turn back over their neighbours: seen as a crease or dark notch): ${fo.slice(0, 4).map((f) => `'${f.part}' in clip '${f.clip}' at t=${f.t}s, ${f.edges} edges near ${JSON.stringify(f.at)} (${f.bones.join(', ')})`).join('; ')}${fo.length > 4 ? ` +${fo.length - 4} more` : ''}. Bend that joint less in the clip, put the joint at the middle of the bend (move_joint), taper the flesh across it, or give the bend more triangles (settings.groupTris for its group).`, undefined, { cost: 0 }); ms.folds = Date.now() - tm; }
  }
  // mechanical: rigid-part clashes at joint limits / in clips, IK misses, joint-limit clamps, and mech_audit
  // (core/mech-check.js). It runs whether or not flex is on: `flex: false` (cli --no-flex) skips only the skinned-skin
  // tests above. It used to sit inside that block, so --no-flex scored a clashing machine 99 instead of 81-87.
  if (bones.length && parts.length) {
    const tm = Date.now();
    mech = mechCheck(state, built, P, { fast, allClips: state0.clips.map((c) => c.name) });
    ms.mech = Date.now() - tm;
    // coincident faces between rigid solids, those merged into one bone included (core/zfight.js), and moving parts
    // that stay buried in still geometry through a whole clip (core/buried.js)
    const tz = Date.now();
    zfightCheck(state, built, P);
    hiddenMovers(state, built, P, { fast });
    ms.zfight = Date.now() - tz;
  }
  // sockets: where each one landed (a surface socket whose ray found no skin stays at its joint)
  let sockets = null;
  if (state.sockets?.length && bones.length) {
    sockets = resolveSockets(state, bones, parts).map((x) => ({ name: x.name, bone: x.bone, position: x.position }));
    for (const x of resolveSockets(state, bones, parts)) for (const n of x.notes || []) P('info', 'socket', `socket '${x.name}': ${n}.`);
  }
  // LODs (Forge.check makes them first; they're cached on the build for export): triangles + how far each strays
  const lodLevels = state.lods ? built._lods?.levels : null;
  const lods = lodLevels ? lodLevels.map((L) => ({ level: L.level, tris: L.tris, maxDevMm: +(L.dev.max * 1000).toFixed(1), worst: L.dev.worstBone || L.dev.worstPart || null, ...(L.dev.flipped ? { flippedPct: +(L.dev.flipped * 100).toFixed(2) } : {}), ...(L.game ? { game: L.game, errorMm: L.error * 1000 } : {}), ...(L.hull ? { hull: L.hull, verts: L.verts, ...(L.merged ? { merged: L.merged.length } : {}) } : {}), ...(L.dropped ? { dropped: L.dropped.length, droppedParts: L.dropped.slice(0, 30) } : {}), ...(L.tintLost ? { tintLost: L.tintLost } : {}), ...(L.notes ? { notes: L.notes } : {}) })) : null;
  // a doc from before add_lods could thin a person (new ops get people: true from core/defaults.js)
  if (lodLevels && state00.person && !state00.lods.people && lodLevels.some((L) => !L.hull && !L.proxy)) P('warn', 'lod-person', `The detail levels hardly thin this person: ${lodLevels.filter((L) => !L.hull && !L.proxy).map((L) => `LOD${L.level} has ${L.tris}`).join(', ')} of ${built.parts.reduce((a, p) => a + p.indices.length / 3, 0)} triangles, because skin and clothes are open surfaces. With people: true each level is the same person built with fewer triangles.`, { op: 'add_lods', ...state00.lods, people: true }, { cost: 0 });
  // game and hull levels say what they leave out: every dropped part (info) and team-tint area lost (warn); neither
  // costs score
  for (const L of lodLevels || []) {
    if (!L.game && !L.hull) continue;
    if (L.dropped?.length) P('info', 'lod-dropped', `LOD${L.level} ('${L.game || L.hull}') leaves out ${L.dropped.length} part${L.dropped.length > 1 ? 's' : ''} too small to see at its distance: ${L.dropped.slice(0, 20).join(', ')}${L.dropped.length > 20 ? ` +${L.dropped.length - 20} more` : ''}. List any that must stay in add_lods keep.`, undefined, { cost: 0 });
    if (L.tintLost?.length) P('warn', 'lod-tint', `LOD${L.level} ('${L.game || L.hull}') loses ${L.hull ? 'tinted' : 'team-tint'} area: ${L.tintLost.map((t) => `${t.material} keeps ${Math.round(t.kept * 100)}% (${t.level} of ${t.full} m2)`).join(', ')}. From that distance the ${L.hull ? 'model' : 'unit'} reads in the wrong colours: keep the tinted parts (add_lods keep), make them bigger, or lower the level's ${L.hull ? 'drop' : 'dropBelow / error'}.`, undefined, { cost: 0 });
  }
  // check {lodClash}: what intersects only at a LOD level (warn lod-clash, cost 0: opt-in, so it must not move the score)
  let lodClashRep = null;
  if (lodClash && bones.length && parts.length) {
    const tm = Date.now();
    lodClashRep = lodLevels ? lodClashTest(state, built, lodLevels, typeof lodClash === 'object' ? lodClash : {}) : { note: 'no add_lods: nothing to test' };
    if (lodLevels) lodClashProblems(lodClashRep, P);
    ms.lodClash = Date.now() - tm;
  }
  // physics colliders (add_colliders): what the GLB will carry, and what a ragdoll needs to know
  let colliders = null;
  if (state.colliders && bones.length && parts.length) {
    const fit = fitColliders(state, built, { romFor });
    const roots = fit.bodies.filter((b) => !fit.joints.some((j) => j.child === b.name));
    colliders = { bodies: fit.bodies.length, totalMass: fit.totalMass, controller: fit.controller?.shape.type || null, joints: fit.joints.length, ignorePairs: fit.ignorePairs.length, ...(fit.merged ? { merged: fit.merged } : {}) };
    if (!fit.bodies.length) P('warn', 'colliders', 'add_colliders is on but no bone gets a body: check its bones / skip patterns.');
    if (fit.merged) P('info', 'colliders', `${fit.merged.length} bones drive too little skin for a body of their own (their children hang from the next body up): ${fit.merged.join(', ')}. List them in add_colliders bones to force one.`);
    if (roots.length > 1) P('info', 'colliders', `The ragdoll falls apart into ${roots.length} unconnected pieces (${roots.map((b) => b.name).join(', ')}): give their common ancestor a body (add_colliders bones) or stop skipping it.`);
  }
  // (a problem may carry its own cost: the geometry-accounting warnings cost 0, so scores stay comparable with every
  // report made before they existed; they are still warnings in every reply)
  // infos cost nothing (Dec 2026): they are listed, and briefReport counts them, but agents chased points instead of
  // defects ('muzzle drives no vertices' cost a point on every turret, coarser voxels "lifted the score to 98")
  let score = Math.max(0, 100 - problems.reduce((a, p) => a + (p.cost ?? (p.severity === 'error' ? 30 : p.severity === 'warn' ? 6 : 0)), 0));
  if (!parts.length || !bones.length) score = 0; // nothing to score (an empty doc used to get 69)
  else if (problems.some((p) => p.severity === 'error')) score = Math.min(score, 40);
  const clean = (rows) => rows && rows.map(({ _hot, _w, ...r }) => r);
  // the game contract (core/contract.js): PASS / FAIL lines and the measured metadata, separate from the score
  let contract = null, meta = null;
  if (state0.contract && parts.length && bones.length && !only) {
    const tm = Date.now(), ev = evalContract(state0, built, { rep: { problems, mech }, moves });
    contract = { pass: ev.pass, passed: ev.lines.filter((l) => l.pass).length, total: ev.lines.length, lines: ev.lines }; meta = ev.meta; ms.contract = Date.now() - tm;
  }
  return {
    // (a vehicle has hundreds of parts: the per-part list alone would be most of the report, so it keeps the biggest)
    score, stats: { ...stats, height: r4(maxY - minY), ...(stats.parts?.length > 40 ? { parts: [...stats.parts].sort((a, b) => b.tris - a.tris).slice(0, 12), partsOmitted: stats.parts.length - 12 } : {}) }, problems,
    flex: flexRes ? clean(flexRes.slice(0, 10)) : null,
    clips: clean(clips),
    leaks: leaks ? leaks.slice(0, 8) : null,
    ...(mech && (mech.rigidParts || mech.clips.length) ? { mech } : {}),
    ...(colliders ? { colliders } : {}),
    ...(sockets ? { sockets } : {}),
    ...(lods ? { lods } : {}),
    ...(lodClashRep ? { lodClash: lodClashRep } : {}),
    ...(contract ? { contract, meta } : {}),
    // ultra low poly: triangles per part against the budget (and for a faceted model, what each flesh shape became)
    ...(LP ? { lowpoly: lowpolyReport(LP, stats) } : {}),
    // per flesh group: full-detail triangles -> shipped, volume kept, separate pieces before and after, vanished shapes
    ...(built.account?.length ? { geometry: built.account.map((a) => ({ group: a.group, rawTris: a.rawTris, tris: a.tris, budget: a.budget, voxel: r4(a.edge), volumeKept: Math.round(a.volumeKept * 100) / 100, pieces: [a.rawPieces, a.pieces], ...(a.slivers > 0.3 ? { slivers: Math.round(a.slivers * 100) / 100 } : {}), ...(a.vanished?.length ? { vanished: a.vanished.map((v) => v.id) } : {}), ...(a.paintTris ? { paintTris: a.paintTris } : {}), ...(a.direct ? { direct: true } : {}) })) } : {}),
    ...(Object.keys(ms).length ? { ms } : {}),
    ...(only || fast ? { partial: { clips: state.clips.map((c) => c.name), fast, note: 'not a full check: run check without clips/fast before export' } } : {}),
    limits: flex ? { ...LIMITS, rom: 'bend/twist deg by bone role: spine/chest 30/25, neck 35, head 40/45, shoulder 25/15, arms 70/50, hand 50/40, upperLeg 60/30, lowerLeg 70/20, foot 35/15, tail 35/25; creatures: leg root 35, leg 50, antenna 50, eyestalk 45, feeder/mandible 30, claw 45, wing 70/50/40, fin 35, tentacle 45, spine 25; other 60/40' } : undefined,
  };
}

// check's lowpoly table: the budget, the total, and every part's triangles (biggest first), with the flesh shape a
// faceted part came from and its sides x rings
function lowpolyReport(LP, stats) {
  const from = new Map((LP.pieces || []).map((p) => [p.name, p]));
  const parts = [...stats.parts].sort((a, b) => b.tris - a.tris).map((p) => { const f = from.get(p.name); return { name: p.name, tris: p.tris, ...(p.rigid ? { bone: p.rigid } : {}), ...(f ? { from: f.from, sides: f.sides, rings: f.rings } : {}) }; });
  return { style: LP.style, budget: LP.budget, tris: stats.tris, ...(LP.budget != null ? { left: LP.budget - stats.tris } : {}), ...(LP.facet ? { facet: LP.facet, solidTris: LP.solidTris } : {}),
    parts: parts.slice(0, 40), ...(parts.length > 40 ? { partsOmitted: parts.length - 40 } : {}), ...(LP.skipped ? { skipped: LP.skipped } : {}), ...(LP.dropped ? { dropped: LP.dropped } : {}) };
}

// check {brief:true} (MCP): the score and one line per problem. A vehicle's full report runs to tens of thousands of
// characters, most of it tables for rigid parts that cannot stretch.
export function briefReport(r) {
  const cut = (m) => (m.length > 420 ? m.slice(0, 417) + '...' : m);
  const part = r.partial ? ` | PARTIAL (${[r.partial.fast ? 'fast' : '', `clips: ${r.partial.clips.join(' ')}`].filter(Boolean).join(', ')})` : '';
  const head = `score ${r.score} | ${r.stats?.tris ?? '?'} tris, ${r.stats?.bones ?? '?'} bones${r.mech ? `, ${r.mech.rigidParts ?? 0} rigid parts` : ''}${r.ms ? ` | ${Object.entries(r.ms).map(([k, v]) => `${k} ${v} ms`).join(', ')}` : ''}${part}`;
  const lines = r.problems.map((p) => `${p.severity} ${p.code}: ${cut(p.msg)}${p.fix ? ` | fix ${JSON.stringify(p.fix)}` : ''}`);
  const a = r.mech?.audit;
  if (a) lines.push(`audit: ${a.connectivity ? `connectivity ${a.connectivity.poses} poses, ${a.connectivity.orphans.length} floating groups; ` : ''}${a.overlaps ? `${a.overlaps.length} undeclared overlaps at rest; ` : ''}${a.seams ? `${a.seams.length} seams/loops tested; ` : ''}${a.contacts ? `${a.contacts.length} contacts; ` : ''}${a.ms} ms`);
  if (r.contract) lines.push(`contract: ${r.contract.pass ? 'PASS' : 'FAIL'} ${r.contract.passed}/${r.contract.total}`, ...r.contract.lines.filter((l) => !l.pass).map((l) => `  FAIL ${l.name}: ${cut(l.value)}`));
  return [head, ...(lines.length ? lines : ['no problems'])].join('\n');
}
