// Folds left by mesh simplification: a long thin triangle laid back over its neighbour, facing the wrong way. Its back
// face is culled, so it reads as a dark hairline (a slit across a duvet). Flipping the edge it shares with a neighbour
// gives two triangles that lie flat again at the same count; where no flip does, the long edge is split in two and the new
// point is laid on the surface.
const at = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
function face(P, a, b, c) {
  const p = at(P, a), q = at(P, b), r = at(P, c), u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const long = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(r[0] - q[0], r[1] - q[1], r[2] - q[2]));
  return { n, long, mid: [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3, (p[2] + q[2] + r[2]) / 3] };
}
// how well a face agrees with the surface there: cosine of its normal and outward(point)
function agree(f, outward) {
  const o = outward(f.mid), l = Math.hypot(...f.n) * Math.hypot(...o);
  return l > 0 ? (f.n[0] * o[0] + f.n[1] * o[1] + f.n[2] * o[2]) / l : 0;
}
// Triangle numbers that face into the surface and are long enough to show (longest side over minLong).
export function foldedTris(P, I, outward, minLong) {
  const out = [];
  for (let t = 0; t < I.length; t += 3) {
    const f = face(P, I[t], I[t + 1], I[t + 2]);
    if (f.long > minLong && agree(f, outward) < -0.25) out.push(t / 3);
  }
  return out;
}
const edgeMap = (I) => { const m = new Map(); for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) m.set(`${I[t + k]},${I[t + ((k + 1) % 3)]}`, t); return m; }; // "a,b" as wound -> triangle

// long triangles lying on edge or folded: what the repair works on (on edge reads as a line too)
function poor(P, I, outward, minLong) {
  const out = [];
  for (let t = 0; t < I.length; t += 3) { const f = face(P, I[t], I[t + 1], I[t + 2]); if (f.long > minLong && agree(f, outward) < 0.25) out.push(t / 3); }
  return out;
}

// Flips edges (in place) where both new triangles face out.
function flipPass(P, I, outward, minLong) {
  let flipped = 0;
  for (let pass = 0; pass < 4; pass++) {
    const bad = poor(P, I, outward, minLong);
    if (!bad.length) break;
    const edges = edgeMap(I);
    const touched = new Set();
    let did = 0;
    for (const n of bad) {
      const t = n * 3;
      if (touched.has(t)) continue;
      let best = null;
      for (let k = 0; k < 3; k++) {
        const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)], u = edges.get(`${b},${a}`);
        if (u === undefined || touched.has(u)) continue;
        const d = I[u] + I[u + 1] + I[u + 2] - a - b;
        if (d === c || edges.has(`${c},${d}`) || edges.has(`${d},${c}`)) continue;
        const score = Math.min(agree(face(P, c, a, d), outward), agree(face(P, d, b, c), outward));
        if (score > 0.25 && (!best || score > best.score)) best = { score, u, one: [c, a, d], two: [d, b, c] };
      }
      if (!best) continue;
      I.set(best.one, t); I.set(best.two, best.u);
      touched.add(t); touched.add(best.u);
      did++;
    }
    flipped += did;
    if (!did) break;
  }
  return flipped;
}

// Flips first, then splits what is left. settle(point) -> the point on the surface. -> {positions, indices, flipped,
// added (triangles), left}; the arrays are the ones given unless a split had to make new ones.
export function unfoldTris(P, I, outward, minLong, settle = (p) => p) {
  let flipped = flipPass(P, I, outward, minLong), added = 0;
  for (let round = 0; round < 3; round++) {
    const bad = poor(P, I, outward, minLong);
    if (!bad.length || added > 200) break;
    const edges = edgeMap(I), points = [], tris = Array.from(I), used = new Set();
    for (const n of bad) {
      const t = n * 3;
      if (used.has(t)) continue;
      let k = 0, long = -1;
      for (let i = 0; i < 3; i++) { const p = at(P, I[t + i]), q = at(P, I[t + ((i + 1) % 3)]), l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (l > long) { long = l; k = i; } }
      const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)], u = edges.get(`${b},${a}`);
      if (u === undefined || used.has(u)) continue;
      const d = I[u] + I[u + 1] + I[u + 2] - a - b, p = at(P, a), q = at(P, b), m = P.length / 3 + points.length;
      points.push(settle([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]));
      tris.splice(t, 3, a, m, c); tris.push(m, b, c);
      tris.splice(u, 3, b, m, d); tris.push(m, a, d);
      used.add(t); used.add(u);
      added += 2;
    }
    if (!points.length) break;
    const next = new Float32Array(P.length + points.length * 3);
    next.set(P); points.forEach((p, i) => next.set(p, P.length + i * 3));
    P = next; I = Uint32Array.from(tris);
    flipped += flipPass(P, I, outward, minLong);
  }
  return { positions: P, indices: I, flipped, added, left: foldedTris(P, I, outward, minLong).length };
}
