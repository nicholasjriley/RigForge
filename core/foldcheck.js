// Folded skin in clip poses (RF-038): linear-blend skinning at a tight bend can turn a strip of triangles over, so the
// surface shows a crease or a dark notch that check's stretch/squash numbers miss (an edge can fold without changing
// its length). The test is local and pose-invariant: two triangles that meet at an edge and face the same way at bind
// (their normals within 60 deg) but face opposite ways in a pose (normals more than ~107 deg apart) have folded over
// each other there. Rigid motion never does that, so a limb that only swings reads clean.
// -> [{part, clip, t, edges, at: [x,y,z] (bind), bones: [dominant bones of the folded strip]}] worst frame per clip
import { worldPose, skinPart, clipSampler } from './anim.js';
import { hyp3 } from './math.js';
import { clipFrames, hasSprings } from './springs.js';

const BIND_SMOOTH = 0.5, POSED_FOLD = -0.3, MIN_EDGES = 3, N = 16;

function faceNormals(P, I) {
  const nt = I.length / 3, out = new Float32Array(nt * 3), area = new Float32Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = hyp3(nx, ny, nz);
    area[t] = l / 2;
    if (l > 0) { out[t * 3] = nx / l; out[t * 3 + 1] = ny / l; out[t * 3 + 2] = nz / l; }
  }
  return { n: out, area };
}

// the edges of a part shared by exactly two triangles that are smooth at bind: [ta, tb, va, vb, ...]
function smoothPairs(P, I, n0, area0) {
  const seen = new Map(), out = [];
  for (let t = 0; t < I.length / 3; t++) for (let k = 0; k < 3; k++) {
    const a = I[t * 3 + k], b = I[t * 3 + ((k + 1) % 3)], key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    const o = seen.get(key);
    if (o === undefined) seen.set(key, t);
    else if (o >= 0) {
      seen.set(key, -1);
      if (area0[o] > 1e-10 && area0[t] > 1e-10 && n0[o * 3] * n0[t * 3] + n0[o * 3 + 1] * n0[t * 3 + 1] + n0[o * 3 + 2] * n0[t * 3 + 2] > BIND_SMOOTH) out.push(o, t, a, b);
    }
  }
  return Int32Array.from(out);
}

export function foldedSkin(state, built, { clips = state.clips } = {}) {
  const bones = built.bones, names = bones.map((b) => b.name), out = [];
  const arms = new Set((state.solids || []).filter((s) => s.web && s.web !== s.name && state.solids.some((w) => w.name === s.web && w.csg?.prim?.kind === 'feathers')).map((s) => s.name)); // (the arm of a feathered wing folds right shut, under its feathers)
  const parts = built.parts.filter((p) => !p.rigid && !p.web && !arms.has(p.name) && p.weights && p.indices?.length).map((part) => {
    const { n, area } = faceNormals(part.positions, part.indices);
    return { part, pairs: smoothPairs(part.positions, part.indices, n, area), area0: area };
  }).filter((s) => s.pairs.length);
  if (!parts.length) return out;
  const springs = hasSprings(bones, state.settings);
  for (const clip of clips) {
    const sim = springs ? clipFrames(bones, clip, { settings: state.settings }) : null;
    const { fn, duration } = sim ? { duration: clip.duration } : clipSampler(clip, names);
    for (const s of parts) {
      let worst = null;
      for (let i = 0; i < N; i++) {
        const t = (duration * i) / N, W = sim ? sim.worlds[Math.round((i / N) * (sim.worlds.length - 1))] : worldPose(bones, fn(t));
        const Pp = skinPart(s.part, bones, W), { n, area } = faceNormals(Pp, s.part.indices), hit = [];
        for (let e = 0; e < s.pairs.length; e += 4) {
          const ta = s.pairs[e], tb = s.pairs[e + 1];
          // a triangle squashed flat has no reliable normal: that is squash, not a fold
          if (area[ta] < s.area0[ta] * 0.1 || area[tb] < s.area0[tb] * 0.1) continue;
          if (n[ta * 3] * n[tb * 3] + n[ta * 3 + 1] * n[tb * 3 + 1] + n[ta * 3 + 2] * n[tb * 3 + 2] < POSED_FOLD) hit.push(e);
        }
        if (hit.length >= MIN_EDGES && (!worst || hit.length > worst.hit.length)) worst = { t, hit };
      }
      if (!worst) continue;
      const P0 = s.part.positions, at = [0, 0, 0], dom = new Map();
      for (const e of worst.hit) for (const v of [s.pairs[e + 2], s.pairs[e + 3]]) {
        for (let c = 0; c < 3; c++) at[c] += P0[v * 3 + c] / (worst.hit.length * 2);
        let k0 = 0; for (let k = 1; k < 4; k++) if (s.part.weights[v * 4 + k] > s.part.weights[v * 4 + k0]) k0 = k;
        const bn = names[s.part.joints[v * 4 + k0]]; dom.set(bn, (dom.get(bn) || 0) + 1);
      }
      out.push({ part: s.part.name, clip: clip.name, t: Math.round(worst.t * 1e4) / 1e4, edges: worst.hit.length, at: at.map((x) => Math.round(x * 1e4) / 1e4), bones: [...dom].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([b]) => b) });
    }
  }
  return out.sort((a, b) => b.edges - a.edges);
}
