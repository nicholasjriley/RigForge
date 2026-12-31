// The last step for style 'real': gets a finished person ready for close-ups and for the surface shader in web/people.js.
//   - zigzag hems, cuffs and hairlines (they follow the triangles) become smooth curves
//   - every vertex learns how far it is from a seam (cloth), from the hairline (hair) or how much scalp shows (skin; gloves are part of it): part.edge
//   - the face is measured (eyes, nose, lips, the line of each eyebrow), so a shader knows where freckles, stubble and brows go
// Works on the finished arrays (metres, the bind pose, the person's own space). It moves points; it never adds or drops one.
const key = (x, y, z) => `${Math.round(x * 2e4)},${Math.round(y * 2e4)},${Math.round(z * 2e4)}`;
const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), r5 = (x) => Math.round(x * 1e5) / 1e5;
const seg = (p, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = x * x + y * y + z * z || 1e-12, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / l)); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t, p[2] - a[2] - z * t); };
const at = (q, i) => [q.positions[i * 3], q.positions[i * 3 + 1], q.positions[i * 3 + 2]];

// the curves worth keeping smooth: open edges and, unless open is set, the lines where one colour meets another
function curves(q, open) {
  const W = new Map(), pts = [], n = q.positions.length / 3, id = new Uint32Array(n), E = new Map(), I = q.indices;
  for (let i = 0; i < n; i++) { const p = at(q, i), k = key(...p); let j = W.get(k); if (j == null) { W.set(k, j = pts.length); pts.push(p); } id[i] = j; }
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const i = I[t + e], a = id[i], b = id[I[t + ((e + 1) % 3)]]; if (a === b) continue;
    const k = a < b ? a * n + b : b * n + a, c = open === 'look' ? (q.look[i].is === 'mouth' ? null : q.look[i]) : [0, 1, 2].map((v) => Math.round(q.colors[i * 3 + v] * 40)).join(); let x = E.get(k); if (!x) E.set(k, x = { a, b, n: 0, c: new Set() }); x.n++; x.c.add(c);
  }
  return { pts, id, line: [...E.values()].filter((e) => (open === 'look' ? e.c.size > 1 && !e.c.has(null) : e.n === 1 || (!open && e.c.size > 1))) };
}
// smooths those curves without shrinking them, and moves no point further than max
function smoothLines(q, max, open, rounds = 14) {
  const c = curves(q, open), { pts, id, line } = c, nb = new Map(), of = (a) => nb.get(a) || nb.set(a, new Set()).get(a); for (const { a, b } of line) { of(a).add(b); of(b).add(a); }
  const P0 = pts.map((p) => [...p]), move = [...nb].filter(([, s]) => s.size === 2).map(([i, s]) => [i, ...s]);
  for (let r = 0; r < rounds * 2; r++) { const k = r % 2 ? -0.52 : 0.5, to = move.map(([i, u, v]) => [0, 1, 2].map((e) => pts[i][e] + k * ((pts[u][e] + pts[v][e]) / 2 - pts[i][e]))); move.forEach(([i], j) => { pts[i] = to[j]; }); }
  for (const [i] of move) { const d = Math.hypot(pts[i][0] - P0[i][0], pts[i][1] - P0[i][1], pts[i][2] - P0[i][2]); if (d > max) for (let e = 0; e < 3; e++) pts[i][e] = P0[i][e] + ((pts[i][e] - P0[i][e]) * max) / d; }
  for (let i = 0; i < id.length; i++) q.positions.set(pts[id[i]], i * 3);
  return c;
}
// a grown-up with a build or a face, in any style: the outline of the lips and of stubble, and the hairline, as clean curves
export function smoothFace(parts, HH, eyes) {
  for (const q of parts) if (q.name === 'hair') smoothLines(q, 0.06 * HH, true, 12); else if (q.name === 'skin') { smoothLines(q, 0.02 * HH, 'look', 6); if (eyes?.L && eyes.R) calmShade(q, eyes); }
}
// light runs softly over the cheeks, round the mouth and under the eyes: the creases stay in the shape, their shading is spread a little.
// Without it the few triangles of a face draw hard lines there, and a rested face looks tired
function calmShade(q, eyes) {
  const { pts, id, line } = curves(q, 'look'), n = pts.length, span = Math.abs(eyes.L.c[0] - eyes.R.c[0]) / 2, ey = (eyes.L.c[1] + eyes.R.c[1]) / 2, ez = (eyes.L.c[2] + eyes.R.c[2]) / 2, N = new Float64Array(n * 3), nb = Array.from({ length: n }, () => new Set()), rim = new Set(line.flatMap((e) => [e.a, e.b])), I = q.indices;
  for (let i = 0; i < id.length; i++) for (let c = 0; c < 3; c++) N[id[i] * 3 + c] += q.normals[i * 3 + c];
  const unit = (A) => { for (let i = 0; i < n; i++) { const l = Math.hypot(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]) || 1; for (let c = 0; c < 3; c++) A[i * 3 + c] /= l; } return A; }; unit(N);
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = id[I[t + e]], b = id[I[t + ((e + 1) % 3)]]; if (a !== b) { nb[a].add(b); nb[b].add(a); } }
  const g = pts.map((p, i) => { if (rim.has(i)) return 0; const x = Math.abs(p[0]) / span, y = (p[1] - ey) / span, z = (p[2] - ez) / span; return 0.8 * st(-1.2, -0.5, z) * st(2.5, 1.9, x) * st(-4.6, -3.6, y) * (1 - 0.6 * st(0.55, 0.3, x) * st(-2.2, -1.9, y) * st(0.2, -0.2, y)); }); // (less on the nose, none on the edge of the lips)
  let A = N; for (let r = 0; r < 3; r++) { const B = Float64Array.from(A); for (let i = 0; i < n; i++) if (g[i] > 0) { const s = [0, 0, 0]; for (const j of nb[i]) for (let c = 0; c < 3; c++) s[c] += A[j * 3 + c]; const l = Math.hypot(...s) || 1; for (let c = 0; c < 3; c++) B[i * 3 + c] = A[i * 3 + c] * (1 - g[i]) + (s[c] / l) * g[i]; } A = unit(B); }
  for (let i = 0; i < id.length; i++) if (g[id[i]] > 0) for (let c = 0; c < 3; c++) q.normals[i * 3 + c] = A[id[i] * 3 + c];
}
// distance from every vertex to the nearest of those curves, no further than far
function toLines(q, { pts, line }, far) {
  const cell = 0.05, grid = new Map(), K = (x, y, z) => `${x},${y},${z}`, f = (v) => Math.floor(v / cell);
  for (const e of line) { const A = pts[e.a], B = pts[e.b], lo = [0, 1, 2].map((k) => f(Math.min(A[k], B[k]) - far)), hi = [0, 1, 2].map((k) => f(Math.max(A[k], B[k]) + far)); for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = K(x, y, z); (grid.get(k) || grid.set(k, []).get(k)).push(A, B); } }
  return Float32Array.from({ length: q.positions.length / 3 }, (_, i) => { const p = at(q, i), l = grid.get(K(f(p[0]), f(p[1]), f(p[2]))); let d = far; if (l) for (let k = 0; k < l.length; k += 2) d = Math.min(d, seg(p, l[k], l[k + 1])); return d / far; });
}

// how far short hair stands off the head (m); what is combed, tied or long lies flat
const FUZZ = { buzz: 0.003, balding: 0.004, crop: 0.007, short: 0.007, afro: 0.01, curly: 0.009, quiff: 0.004, side_part: 0.004, pixie: 0.004 };

// what a garment is made of, by its name in add_person: the shader picks the weave from it
const CLOTH = { tee: 'jersey', longsleeve: 'jersey', tank: 'jersey', polo: 'jersey', leggings: 'jersey', briefs: 'jersey', sweater: 'knit', turtleneck: 'knit', hoodie: 'jersey', beanie: 'knit', jeans: 'denim', coat: 'heavy', jacket: 'heavy', blazer: 'heavy', frock_coat: 'heavy', tunic: 'heavy', vest: 'heavy' };

// parts: buildPerson's parts, changed in place. eyes: {L: {c, r}, R}. o: the resolved options -> what the shader needs to know
export function finishPerson(parts, { eyes, o }) {
  const by = new Map(parts.map((p) => [p.name, p])), skin = by.get('skin'), hair = by.get('hair'), brows = by.get('brows'), beard = by.get('beard');
  const L = eyes.L.c, R = eyes.R.c, eye = [0, (L[1] + R[1]) / 2, (L[2] + R[2]) / 2], span = Math.abs(L[0] - R[0]) / 2, rel = (p) => p.map((v, i) => r5((v - eye[i]) / span));
  const out = { version: 1, eye: eye.map(r5), span: r5(span), nose: [0, -1.2, 1], lip: [0, -2.6, 1], hair: null, brow: null, browH: 0, age: r5(Math.min(1, Math.max(0, (o.age - 14) / 50))), freckles: o.freckles ?? 0, stubble: o.beard?.kind === 'stubble' ? 0.9 : 0, fuzz: FUZZ[o.hair.kind] ?? 0.003, ...(o.look ? { flush: 0.4 } : {}), cloth: {} };
  for (const k of ['top', 'over', 'bottom', 'dress', 'hat', 'waistcoat']) if (by.has(k)) out.cloth[k] = CLOTH[o[k]?.kind] || 'woven';
  // ---- eyebrows: the line they follow, five points from the nose outwards (the mesh stays, for viewers without the shader)
  if (brows) {
    const V = []; for (const i of new Set(brows.indices)) V.push(at(brows, i)); const X = V.map((p) => Math.abs(p[0])), a = Math.min(...X), b = Math.max(...X), B = []; let h = 0;
    for (let k = 0; k < 5; k++) { const x = a + ((b - a) * k) / 4; let s = 0, y = 0, z = 0; V.forEach((p, i) => { const w = Math.exp(-(((X[i] - x) / ((b - a) * 0.13)) ** 2)); s += w; y += w * p[1]; z += w * p[2]; }); B.push([x, y / s, z / s, 0]); }
    V.forEach((p, i) => { const k = Math.min(3.999, ((X[i] - a) / (b - a)) * 4), j = k | 0; h += Math.abs(p[1] - (B[j][1] + (B[j + 1][1] - B[j][1]) * (k - j))) / V.length; });
    out.brow = B.map((p) => p.map(r5)); out.browH = r5(h * 1.7);
  }
  const root = hair || brows || beard; out.hair = root ? [0, 1, 2].map((c) => r5(lin(root.colors[c]))) : [0.02, 0.015, 0.012];
  // ---- the nose and the lips, from the skin itself
  if (skin) {
    const n = skin.positions.length / 3; let nose = null; const lips = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) { const p = at(skin, i); if (Math.abs(p[0]) < 0.012 && p[1] > eye[1] - 2.2 * span && p[1] < eye[1] - 0.6 * span && (!nose || p[2] > nose[2])) nose = p; if (skin.look[i].is === 'lips') { for (let c = 0; c < 3; c++) lips[c] += p[c]; lips[3]++; } }
    if (nose) out.nose = rel(nose); if (lips[3]) out.lip = rel(lips.slice(0, 3).map((v) => v / lips[3]));
  }
  // ---- hair: a clean hairline, thinning out at its edge; the scalp under it
  const near = new Map(), C = 0.024, put = (p) => { const k = p.map((v) => Math.floor(v / C)).join(); (near.get(k) || near.set(k, []).get(k)).push(p); };
  if (hair) { const c = smoothLines(hair, 0.014, true); hair.edge = toLines(hair, c, 0.009); const I = hair.indices; for (let t = 0; t < I.length; t += 3) { const a = at(hair, I[t]), b = at(hair, I[t + 1]), d = at(hair, I[t + 2]); put(a); put([0, 1, 2].map((k) => (a[k] + b[k] + d[k]) / 3)); } }
  if (beard) { const c = curves(beard); beard.edge = toLines(beard, c, 0.01).map((d) => 0.35 + 0.65 * d); }
  if (skin) skin.edge = Float32Array.from({ length: skin.positions.length / 3 }, (_, i) => { if (skin.look[i].material === 'cloth') return 1; const p = at(skin, i); if (p[1] < eye[1] - 0.12) return 0; let d = 1; const q = p.map((v) => Math.floor(v / C)); for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (const h of near.get(`${q[0] + x},${q[1] + y},${q[2] + z}`) || []) d = Math.min(d, Math.hypot(h[0] - p[0], h[1] - p[1], h[2] - p[2])); return st(0.019, 0.007, d); });
  // ---- cloth: straight hems, and how far each point is from one (the row of stitches is drawn 8 mm in)
  for (const p of parts) if (['top', 'over', 'bottom', 'dress', 'waistcoat', 'hat', 'trim', 'shoes', 'gloves'].includes(p.name)) p.edge = toLines(p, smoothLines(p, p.name === 'over' ? 0.02 : 0.012), 0.04);
  return out;
}
