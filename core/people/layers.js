// Worn over, never through: garments are cut, hung and simplified each on its own, so a shirt could come out a few
// millimetres past the jacket over it and show as specks. settle() goes up the layers from the skin and moves every
// garment out to where it clears all the ones under it, on the finished triangles (a flat triangle cuts a corner that the
// fine cloth went round). The push spreads softly to the cloth beside it, so collars, cuffs and hems move with it.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { border } from './mesh.js';
import { cross, len, sub } from '../math.js';

const DEEP = 0.045, NEAR = 0.9; // how far past a garment one is looked for (metres); how close on the template (decimetres): an arm is not under a coat's side
const ray = new THREE.Ray();
const surface = (m) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(m.rows.flatMap((r) => [r[0], r[1], r[2]])), 3)); g.setIndex(m.tris.flat()); return new MeshBVH(g); };
// where the line through q along n meets the surface: hits facing the same way, on the same part of the body
function meets(bvh, rows, q, n, t) {
  ray.origin.set(q[0] + n[0] * DEEP, q[1] + n[1] * DEEP, q[2] + n[2] * DEEP); ray.direction.set(-n[0], -n[1], -n[2]);
  let best = null;
  for (const h of bvh.raycast(ray, THREE.DoubleSide, 0, 2 * DEEP)) {
    const { a, b, c } = h.face, A = rows[a], B = rows[b], C = rows[c], f = cross(sub(B, A), sub(C, A)), l = Math.hypot(...f);
    if (!(l > 1e-14) || (f[0] * n[0] + f[1] * n[1] + f[2] * n[2]) / l < 0.3) continue;
    if (Math.hypot((A[6] + B[6] + C[6]) / 3 - t[6], (A[7] + B[7] + C[7]) / 3 - t[7], (A[8] + B[8] + C[8]) / 3 - t[8]) > NEAR) continue;
    const up = DEEP - h.distance; if (!best || Math.abs(up) < Math.abs(best.up)) best = { up, v: [a, b, c] }; // up: how far it lies outside q
  }
  return best;
}
// The turned-in edge of a hem faces along the cloth, not out of it: it says nothing about what is over what. It is a strip
// of its own (every point on an open edge) that does not face the way the body does there.
function faces(m, away) {
  const rim = new Set(border(m).flat()), up = m.rows.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const [a, b, c] of m.tris) { up[find(a)] = find(b); up[find(b)] = find(c); }
  const whole = new Set(); m.rows.forEach((_, i) => { if (!rim.has(i)) whole.add(find(i)); });
  const tris = m.tris.filter(([a, b, c]) => { if (whole.has(find(a))) return true; const n = cross(sub(m.rows[b], m.rows[a]), sub(m.rows[c], m.rows[a])), l = Math.hypot(...n) || 1, k = away(m.rows[a]); return k && (n[0] * k[0] + n[1] * k[1] + n[2] * k[2]) / l > 0.5; });
  return { rows: m.rows, tris, used: new Set(tris.flat()) };
}
// Collars stand inside one another by design, and folding cloth has no clear outside: the neck opening is left as cut.
const collar = (r) => r[7] > 5 && Math.abs(r[6]) < 1;
// points over a triangle, no further apart than `step`
function samples(m, step) {
  const out = [];
  for (const [a, b, c] of m.tris) {
    const A = m.rows[a], B = m.rows[b], C = m.rows[c], f = cross(sub(B, A), sub(C, A)), l = Math.hypot(...f); if (!(l > 1e-12)) continue;
    const n = f.map((x) => x / l), k = Math.max(1, Math.min(14, Math.ceil(Math.max(len(sub(B, A)), len(sub(C, B)), len(sub(A, C))) / step)));
    for (let i = 0; i <= k; i++) for (let j = 0; i + j <= k; j++) { const u = i / k, v = j / k, w = 1 - u - v, at = (e) => A[e] * w + B[e] * u + C[e] * v, r = [at(0), at(1), at(2), 0, 0, 0, at(6), at(7), at(8)]; if (!collar(r)) out.push([r, n]); }
  }
  return out;
}
// layers: [{m, part, layer, lining}] (pieces of one part never push each other) with the skin as layer 0; only garments (layer > 0) move
// away(row): the way out of the body at a point
export function settle(layers, away, { gap = 0.003, step = 0.01, spread = 0.035, rounds = 3, edge = 0.035 } = {}) {
  const list = [...layers].sort((a, b) => a.layer - b.layer).map((q) => ({ ...q, whole: q.m, m: q.layer > 0 ? faces(q.m, away) : q.m }));
  for (const O of list) {
    const under = list.filter((I) => I.layer < O.layer && I.part !== O.part && I.m.tris.length); if (!(O.layer > 0) || !under.length || !O.m.tris.length) continue;
    const pts = under.map((I) => samples(I.m, step)), below = under.map((I) => surface(I.m)), rows = O.m.rows;
    for (let k = 0; k < rounds; k++) {
      const top = surface(O.m), need = new Float64Array(rows.length), dir = new Array(rows.length); let most = 0;
      const want = (i, d, n) => { if (d > need[i]) { need[i] = d; dir[i] = n; most = Math.max(most, d); } };
      under.forEach((I, z) => {
        const room = (I.layer > 0 ? gap : gap / 2) + (O.lining ? 0.0015 : 0);
        for (const [q, n] of pts[z]) { const h = meets(top, rows, q, n, q); if (h && h.up < room) for (const i of h.v) want(i, room - h.up, n); }
        for (const i of O.m.used) { if (collar(rows[i])) continue; const r = rows[i], n = [r[3], r[4], r[5]], h = meets(below[z], I.m.rows, r, n, r); if (h && h.up > -room) want(i, h.up + room, n); }
      });
      if (most < 2e-4) break;
      const push = []; for (let i = 0; i < rows.length; i++) if (need[i] > 0) push.push(i);
      const move = rows.map((r, i) => { let b = need[i], n = dir[i]; for (const j of push) { if (need[j] <= b) continue; const s = rows[j], x = r[0] - s[0], y = r[1] - s[1], zz = r[2] - s[2], d2 = x * x + y * y + zz * zz; if (d2 > spread * spread) continue; if (Math.abs(r[6] - s[6]) + Math.abs(r[7] - s[7]) + Math.abs(r[8] - s[8]) > 1.2) continue; const u = Math.max(0, Math.sqrt(d2) / spread - 0.2) / 0.8, v = need[j] * (1 - u * u * (3 - 2 * u)); if (v > b) { b = v; n = dir[j]; } } return n && b > 0 ? n.map((e) => e * b) : null; });
      move.forEach((v, i) => { if (v) for (let c = 0; c < 3; c++) rows[i][c] += v[c]; });
    }
  }
  hide(list, away, edge, edge / 4);
}
// what lies well inside a garment (more than `edge` from its nearest open edge) is never seen, but could come through when a
// joint bends: leave it out. Also run on the fine cloth, before it is simplified: a large triangle that only starts near an
// opening would otherwise stay, and bend differently from the coat over it.
export function hideUnder(layers, away, edge) { hide([...layers].sort((a, b) => a.layer - b.layer).map((q) => ({ ...q, whole: q.m, m: q.layer > 0 ? faces(q.m, away) : q.m })), away, edge); }
// does the garment end at this point of its edge? A lapel or a collar has an edge too, but it lies on the coat, which goes on all round it
function opens(top, rows, r, reach) {
  const n = [r[3], r[4], r[5]], u = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), l = Math.hypot(...u) || 1, v = cross(n, u);
  for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, c = (Math.cos(a) * reach) / l, s = (Math.sin(a) * reach) / l; if (!meets(top, rows, [0, 1, 2].map((e) => r[e] + u[e] * c + v[e] * s), n, r)) return true; }
  return false;
}
// how far in from a point q of an opening's edge r lies, along the cloth (a coat that hangs clear of the shirt does not make it further in)
function inFrom(q, r, n) {
  const x = q[0] - r[0], y = q[1] - r[1], z = q[2] - r[2], g = Math.abs(x * n[0] + y * n[1] + z * n[2]), d = Math.hypot(x, y, z);
  return g > 2 * DEEP ? d : Math.sqrt(Math.max(0, d * d - g * g));
}
function hide(list, away, edge, tuck = 0) {
  for (const O of list) {
    const under = list.filter((I) => I.layer < O.layer && I.part !== O.part && I.whole.tris.length); if (!(O.layer > 0) || !under.length || !O.m.tris.length) continue;
    const top = surface(O.m), rows = O.m.rows, rim = [];
    for (const [a, b] of border(O.m)) { if (!opens(top, rows, rows[a], edge * 0.6) && !opens(top, rows, rows[b], edge * 0.6)) continue; for (const t of [0, 0.5]) rim.push([0, 1, 2].map((c) => rows[a][c] + (rows[b][c] - rows[a][c]) * t)); }
    for (const I of under) {
      const seen = new Map(), sink = [], hid = (i) => {
        if (seen.has(i)) return seen.get(i);
        const r = I.whole.rows[i], n = (I.m.used && !I.m.used.has(i) && away(r)) || [r[3], r[4], r[5]], h = !collar(r) && meets(top, rows, r, n, r); // (a turned-in edge faces along the cloth: look out from the body)
        let d = 0; if (h && h.up > 0) { d = Infinity; for (const q of rim) d = Math.min(d, inFrom(q, r, n)); d = (d - 1.5 * Math.max(0, h.up - 0.015)) / edge; } // (where the coat stands off, more shows from the side)
        if (d > 0.4 && I.layer > 0) sink.push([r, n, Math.min(1, (d - 0.4) / 0.6)]);
        seen.set(i, d >= 1); return d >= 1;
      };
      const keep = I.whole.tris.map((t) => t.map(hid).includes(false));
      // the strip that stays lies deeper the further in it goes, so it keeps clear when a shoulder lifts or an elbow bends
      if (tuck) for (const [r, n, k] of sink) for (let c = 0; c < 3; c++) r[c] -= n[c] * tuck * k;
      if (keep.every(Boolean)) continue;
      const W = I.whole; W.tris = W.tris.filter((_, k) => keep[k]); W.tag = W.tag.filter((_, k) => keep[k]);
    }
  }
}
