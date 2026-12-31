// Hanging soft parts passing through the model. Rigid parts are tested by core/mech-check.js; a FLESH part (a beard,
// long hair, a tail) was not, so a beard could sink 7 cm into a belly and check scored 100 (batch b1214). Each clip is
// posed at a few moments, and a corner carried by a hanging bone that is deeper inside another part than it was at rest,
// by more than a threshold, is counted. What overlaps at rest (a root set into the body) is not a clash.
// Only hanging things are tested: legs and wings folding into a body are how animals are drawn (13 of 28 saved models).
import { worldPose, clipSampler } from './anim.js';
import { clipFrames, hasSprings } from './springs.js';
import { quatRotate, r4 } from './math.js';

const FRAMES = 6, SAMPLES = 300, MIN_CORNERS = 3;
// by bone name or role (or a spring): beard_1, ear.L, tail_3, tentacle2.L, hair... (not forearm, not tailfin)
const HANGS = /^(beard|whisker|moustache|hair|mane|braid|ponytail|pony|tail|tentacle|trunk|ear|antenna|feeler|tongue|wattle|dewlap|plume|crest|ribbon|scarf|cape|cloak|skirt|tie|sash|tassel)(?![a-z])/i;
// (not a person's soft movement: skin is cut away under clothes, so "inside" means nothing there; it swings a few degrees)
const hangs = (b) => b.role !== 'soft' && !!(b.spring || HANGS.test(b.name) || HANGS.test(b.role || ''));

// the part's corners carried to a pose (linear blend skinning, as the GLB plays it)
function posed(part, world, bones) {
  const P = part.positions, J = part.joints, W = part.weights, out = new Float32Array(P.length);
  for (let i = 0; i < P.length / 3; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    let x = 0, y = 0, z = 0, total = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[i * 4 + k];
      if (!(w > 0)) continue;
      const b = bones[J[i * 4 + k]], T = world.get(b.name);
      if (!T) continue;
      const q = quatRotate(T.q, [(p[0] - b.head[0]) * (T.s ? T.s[0] : 1), (p[1] - b.head[1]) * (T.s ? T.s[1] : 1), (p[2] - b.head[2]) * (T.s ? T.s[2] : 1)]);
      x += w * (q[0] + T.p[0]); y += w * (q[1] + T.p[1]); z += w * (q[2] + T.p[2]); total += w;
    }
    out.set(total > 0 ? [x / total, y / total, z / total] : p, i * 3);
  }
  return out;
}

const boxOf = (P) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let c = 0; c < 3; c++) { if (P[i + c] < lo[c]) lo[c] = P[i + c]; if (P[i + c] > hi[c]) hi[c] = P[i + c]; }
  return { lo, hi };
};

// triangles filed two ways: by (y, z) cell for a ray along x (inside or not), and by 3D cell for "is the skin within r"
function surface(P, I, cell) {
  const n = I.length / 3, T = new Float32Array(n * 9), flat = new Map(), solid = new Map();
  const put = (map, key, t) => { const l = map.get(key); if (l) l.push(t); else map.set(key, [t]); };
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) T[t * 9 + k * 3 + c] = P[I[t * 3 + k] * 3 + c];
    const lo = [0, 1, 2].map((c) => Math.floor(Math.min(T[t * 9 + c], T[t * 9 + 3 + c], T[t * 9 + 6 + c]) / cell));
    const hi = [0, 1, 2].map((c) => Math.floor(Math.max(T[t * 9 + c], T[t * 9 + 3 + c], T[t * 9 + 6 + c]) / cell));
    for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      put(flat, `${y},${z}`, t);
      for (let x = lo[0]; x <= hi[0]; x++) put(solid, `${x},${y},${z}`, t);
    }
  }
  return { T, n, flat, solid, cell, box: boxOf(P) };
}

// inside a closed mesh: a ray along +x (nudged off the lattice, so it misses edges) crosses it an odd number of times
function inside(S, p) {
  const y = p[1] + 1.37e-7, z = p[2] + 2.91e-7, T = S.T;
  let hits = 0;
  for (const t of S.flat.get(`${Math.floor(y / S.cell)},${Math.floor(z / S.cell)}`) || []) {
    const o = t * 9, ay = T[o + 1] - y, az = T[o + 2] - z, by = T[o + 4] - y, bz = T[o + 5] - z, cy = T[o + 7] - y, cz = T[o + 8] - z;
    const u = by * cz - bz * cy, v = cy * az - cz * ay, w = ay * bz - az * by;
    if (!((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0))) continue;
    if ((u * T[o] + v * T[o + 3] + w * T[o + 6]) / (u + v + w) > p[0]) hits++;
  }
  return hits % 2 === 1;
}

// squared distance from p to triangle t (Ericson's closest point)
function triDist2(T, t, p) {
  const o = t * 9, ax = T[o], ay = T[o + 1], az = T[o + 2];
  const abx = T[o + 3] - ax, aby = T[o + 4] - ay, abz = T[o + 5] - az, acx = T[o + 6] - ax, acy = T[o + 7] - ay, acz = T[o + 8] - az;
  const apx = p[0] - ax, apy = p[1] - ay, apz = p[2] - az;
  const d = (x, y, z) => (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return d(ax, ay, az);
  const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return d(T[o + 3], T[o + 4], T[o + 5]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return d(ax + abx * v, ay + aby * v, az + abz * v); }
  const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return d(T[o + 6], T[o + 7], T[o + 8]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return d(ax + acx * w, ay + acy * w, az + acz * w); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return d(T[o + 3] + (T[o + 6] - T[o + 3]) * w, T[o + 4] + (T[o + 7] - T[o + 4]) * w, T[o + 5] + (T[o + 8] - T[o + 5]) * w); }
  const k = 1 / (va + vb + vc), v = vb * k, w = vc * k;
  return d(ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w);
}

// is any of the skin within r of p?
function nearer(S, p, r) {
  const lo = p.map((x) => Math.floor((x - r) / S.cell)), hi = p.map((x) => Math.floor((x + r) / S.cell)), r2 = r * r;
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    for (const t of S.solid.get(`${x},${y},${z}`) || []) if (triDist2(S.T, t, p) <= r2) return true;
  }
  return false;
}
const depthOf = (S, p) => { let m = Infinity; for (let t = 0; t < S.n; t++) m = Math.min(m, triDist2(S.T, t, p)); return Math.sqrt(m); };
const outOfBox = (b, p) => p[0] < b.lo[0] || p[0] > b.hi[0] || p[1] < b.lo[1] || p[1] > b.hi[1] || p[2] < b.lo[2] || p[2] > b.hi[2];
const corner = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
const glob = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);

// -> [{a, b, depth (m, beyond the rest pose), corners, clip, t, at, bone}] : part `a` sinks into part `b`, worst per pair
export function softClashes(state, built) {
  const parts = built.parts.filter((p) => p.kind === 'flesh' && p.weights && !p.rigid && !p.decal);
  if (parts.length < 2 || !state.clips.length) return [];
  const bones = built.bones;
  const rest = parts.map((p) => boxOf(p.positions));
  const height = Math.max(...rest.map((b) => b.hi[1])) - Math.min(...rest.map((b) => b.lo[1]));
  const limit = Math.max(0.01, 0.025 * height), cell = Math.max(limit, height / 40);
  const allowed = (state.overlaps || []).map((o) => [glob(o.a), glob(o.b)]);
  const skip = (a, b) => allowed.some(([x, y]) => (x.test(a) && y.test(b)) || (x.test(b) && y.test(a)));
  // the corners to test: those a hanging bone carries most
  const lead = (p, v) => { let j = 0; for (let k = 1; k < 4; k++) if (p.weights[v * 4 + k] > p.weights[v * 4 + j]) j = k; return bones[p.joints[v * 4 + j]]; };
  const soft = new Set(bones.filter(hangs).map((b) => b.name));
  const picks = parts.map((p) => {
    const own = [];
    for (let v = 0; v < p.positions.length / 3; v++) if (soft.has(lead(p, v)?.name)) own.push(v);
    const step = Math.max(1, own.length / SAMPLES), out = [];
    for (let i = 0; i < own.length; i += step) out.push(own[Math.floor(i)]);
    return out;
  });
  if (!picks.some((list) => list.length >= MIN_CORNERS)) return [];
  const bindSurf = parts.map((p) => null), bindDepth = new Map(), found = new Map();
  const atRest = (a, b, v) => {
    const key = `${a}:${b}:${v}`;
    let d = bindDepth.get(key);
    if (d === undefined) {
      const S = (bindSurf[b] ||= surface(parts[b].positions, parts[b].indices, cell)), p = corner(parts[a].positions, v);
      d = !outOfBox(S.box, p) && inside(S, p) ? depthOf(S, p) : 0;
      bindDepth.set(key, d);
    }
    return d;
  };
  for (const clip of state.clips) {
    const sim = hasSprings(bones, state.settings) ? clipFrames(bones, clip, { settings: state.settings }) : null;
    const { fn, duration } = sim ? { duration: clip.duration } : clipSampler(clip, bones.map((b) => b.name));
    for (let f = 0; f < FRAMES; f++) {
      const share = (f + 0.5) / FRAMES, t = duration * share;
      const world = sim ? sim.worlds[Math.round(share * (sim.worlds.length - 1))] : worldPose(bones, fn(t));
      const pos = parts.map((p) => posed(p, world, bones)), boxes = pos.map(boxOf), surf = [];
      for (let a = 0; a < parts.length; a++) for (let b = 0; b < parts.length; b++) {
        if (a === b || picks[a].length < MIN_CORNERS || skip(parts[a].name, parts[b].name)) continue;
        if ([0, 1, 2].some((c) => boxes[a].lo[c] > boxes[b].hi[c] || boxes[b].lo[c] > boxes[a].hi[c])) continue;
        let corners = 0, deep = null;
        for (const v of picks[a]) {
          const p = corner(pos[a], v);
          if (outOfBox(boxes[b], p)) continue;
          const S = (surf[b] ||= surface(pos[b], parts[b].indices, cell));
          if (!inside(S, p)) continue;
          const was = atRest(a, b, v);
          if (nearer(S, p, was + limit)) continue;
          const gain = depthOf(S, p) - was;
          corners++;
          if (!deep || gain > deep.depth) deep = { depth: gain, v, p };
        }
        if (corners < MIN_CORNERS) continue;
        const key = [a, b].sort().join(':'), have = found.get(key);
        if (have && have.depth >= deep.depth) continue;
        found.set(key, { a: parts[a].name, b: parts[b].name, depth: deep.depth, corners, clip: clip.name, t: r4(t), at: deep.p.map(r4), bone: lead(parts[a], deep.v)?.name });
      }
    }
  }
  return [...found.values()].sort((x, y) => y.depth - x.depth);
}
