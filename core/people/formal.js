// Formal wear that is not cut from cloth: stiff hats turned round the head, and trims laid on the finished clothes (bow
// ties, buttons, epaulettes, medals, sashes, pearls). A trim is placed by looking at the dressed person from outside, so it
// sits on whatever is worn there, and it takes the skin weights of the spot it lands on.
import { add, cross, dot, len, norm, scale, sub } from '../math.js';

// ---- hats: [out, up] in head heights from the rim line, 'trim' from..to: rows of the band. brim: [length, droop]
export const HATS_TALL = {
  top_hat: { wall: [[0, -0.03], [0.004, 0.02], [0.006, 0.13], [-0.012, 0.36], [0.014, 0.56], [0.006, 0.585], [-0.03, 0.592], [-9, 0.592]], band: [1, 2], brim: [0.2, 0.02] },
  bowler: { wall: [[0, -0.03], [0.004, 0.02], [0.016, 0.1], [0.012, 0.24], [-0.05, 0.36], [-0.15, 0.43], [-0.28, 0.462], [-9, 0.472]], band: [1, 2], brim: [0.15, 0.015] },
  peaked_cap: { wall: [[0, -0.03], [0.004, 0.015], [0.008, 0.12], [0.1, 0.235], [0.112, 0.262], [0.085, 0.285], [-0.1, 0.31], [-9, 0.3]], band: [1, 2], peak: true, badge: 0.075, tip: 0.05 },
  toque: { wall: [[0, -0.03], [0.004, 0.02], [0.008, 0.2], [0.06, 0.3], [0.115, 0.42], [0.12, 0.5], [0.06, 0.58], [-0.12, 0.62], [-9, 0.6]], pleat: 0.03 },
  pillbox: { wall: [[-0.03, 0.1], [-0.026, 0.13], [-0.03, 0.37], [-0.055, 0.392], [-9, 0.4]], band: [0, 1], badge: 0.24 }, // (tall enough to close over the hair)
};
export function lathe(h, { rimAt, HH, C, row, brim, seg }) {
  const n = h.wall.length, rows = [], out = [], at = (i, k) => {
    const a = (k / seg) * 2 * Math.PI, [rr, y] = rimAt(a > Math.PI ? a - 2 * Math.PI : a), [o, u] = h.wall[i], p = h.pleat && i > 1 && i < n - 1 ? h.pleat * (k % 2 ? -1 : 1) * 0.5 : 0, R = Math.max(0, rr + (o + p) * HH), f = Math.min(1, u / 0.25);
    return [Math.sin(a) * R, y * (1 - f) + rimAt(Math.PI / 2)[1] * f + (u + (h.tip ? h.tip * Math.cos(a) * f : 0)) * HH, C[2] + Math.cos(a) * R];
  };
  for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) rows.push(row(at(i, k)));
  const strip = (from, to) => { const m = { rows: [], tris: [], tag: [] }, map = new Map(), v = (i) => { if (!map.has(i)) map.set(i, m.rows.push(Float64Array.from(rows[i])) - 1); return map.get(i); }; for (let i = from; i < to; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg); m.tris.push([v(a), v(b), v(b + seg)]); if (i < n - 2) m.tris.push([v(a), v(b + seg), v(a + seg)]); } m.tag = m.tris.map(() => 0); shade(m); return m; };
  const [b0, b1] = h.band || [0, 0];
  if (h.band) { if (b0) out.push({ m: strip(0, b0), w: 0.2 }); out.push({ m: strip(b0, b1), look: 'trim', w: 0.4 }, { m: strip(b1, n - 1), w: 0.9 }); } else out.push({ m: strip(0, n - 1), w: 1 });
  if (h.brim) out.push({ m: brim(-Math.PI, Math.PI, h.brim[0], h.brim[1], seg, true), w: 0.6 });
  if (h.peak) out.push({ m: brim(-0.98, 0.98, 0.2, 0.1, 14, false), look: 'peak', w: 0.5 });
  if (h.badge) { const [rr, y] = rimAt(0), c = [0, y + h.badge * HH, C[2] + rr + 0.012 * HH]; out.push({ m: disc(c, [0, 0.12, 1], 0.042 * HH, 0.014 * HH, row, 10), look: 'badge', w: 0.2, min: 30 }); }
  return out;
}

function shade(m) { // smooth normals (a small copy: mesh.js imports nothing from here either way)
  for (const r of m.rows) r[3] = r[4] = r[5] = 0;
  for (const [a, b, c] of m.tris) { const A = m.rows[a], n = cross(sub(m.rows[b], A), sub(m.rows[c], A)); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) m.rows[i][3 + k] += n[k]; }
  for (const r of m.rows) { const l = Math.hypot(r[3], r[4], r[5]) || 1; for (let k = 0; k < 3; k++) r[3 + k] /= l; }
  return m;
}
// a low dome on a spot: a button, a badge, a pearl
function disc(c, n, r, h, row, seg = 8, top = 0.55) {
  n = norm(n); const u = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), v = cross(n, u), m = { rows: [], tris: [], tag: [] }, ring = (R, z) => { for (let k = 0; k < seg; k++) { const a = (k / seg) * 2 * Math.PI; m.rows.push(row([0, 1, 2].map((e) => c[e] + (u[e] * Math.cos(a) + v[e] * Math.sin(a)) * R + n[e] * z))); } };
  ring(r, -h * 0.6); ring(r, h * 0.5); ring(r * top, h); m.rows.push(row(add(c, scale(n, h * 1.08))));
  for (let i = 0; i < 2; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg); m.tris.push([a, b, b + seg], [a, b + seg, a + seg]); }
  for (let k = 0; k < seg; k++) m.tris.push([2 * seg + k, 2 * seg + ((k + 1) % seg), 3 * seg]);
  m.tag = m.tris.map(() => 0); return shade(m);
}

// ---- trims
export const TRIMS = {
  bow_tie: '#17171a', tie: '#5c2230', cravat: '#ece8dd', buttons: '#d9b45a', double_buttons: '#d9b45a', epaulettes: '#d9b45a', aiguillette: '#d9b45a', medals: '#d9b45a', pocket_square: '#f2efe8', sash: '#7d1f2b', pearls: '#efe9dd', brooch: '#7fd4d8', name_badge: '#d9b45a', cuff_rings: '#d9b45a', apron: '#efece4',
};
export function trims(list, X) {
  const { out, land, isArm, joint, S, s, HH, o, low, XW, tube, OVERS } = X, want = Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v === true ? TRIMS[k] : v])), res = [];
  const worn = out.filter((q) => q.part === 'skin' || (q.layer && !/^(bottom)$/.test(q.part)));
  // the outermost (or with inner: the shirt's) surface met from outside along -d at p
  const meet = (p, d, { arms = false, layer = 9, top = Infinity } = {}) => {
    let best = null;
    for (const q of worn) { if (q.part !== 'skin' && q.layer > layer) continue; const R = q.m.rows; for (const t of q.m.tris) {
      const a = R[t[0]], b = R[t[1]], c = R[t[2]]; if (!arms && (isArm(a) || isArm(b) || isArm(c))) continue;
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-14) continue;
      const w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], u = dot(w, h) / det; if (u < -1e-6 || u > 1 + 1e-6) continue; const g = cross(w, e1), v = dot(d, g) / det; if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const k = dot(e2, g) / det; if (best && k <= best.k) continue; const n = norm(cross(e1, e2)); if (dot(n, d) < 0.05 || p[1] + d[1] * k > top) continue; best = { k, p: add(p, scale(d, k)), n, a, b, c, u, v };
    } }
    if (!best) return null; const { a, b, c, u, v } = best; const r = new Float64Array(a.length); for (let i = 0; i < r.length; i++) r[i] = a[i] * (1 - u - v) + b[i] * u + c[i] * v; return { p: best.p, n: norm([r[3], r[4], r[5]]), r };
  };
  const like = (r) => (q) => { const e = new Float64Array(r.length); e[0] = q[0]; e[1] = q[1]; e[2] = q[2]; for (let i = XW; i < r.length; i++) e[i] = r[i]; return e; };
  const cz = joint.get('chest').head[2], Y = (t, x = 0) => land(x, t, 1)[1], front = (x, y, q) => meet([x, y, cz - 0.02], [0, 0, 1], q), put = (m, pal) => res.push({ m, pal }), gold = (c) => ({ color: c, material: 'gold' }), W = s * 10;
  const yNeck = Y(5.42), yWaist = Y(1.95), open = o.over && OVERS[o.over.kind].open > 0.2, neckHit = front(0, yNeck, { layer: 2.2 }) || front(0, yNeck - 0.02 * W);
  const strip = (pts, c, off, material = 'cloth') => { // pts: [[left hit], [right hit]] pairs down a ribbon
    const m = { rows: [], tris: [], tag: [] }; for (const [A, B] of pts) for (const h of [A, B]) m.rows.push(like(h.r)(add(h.p, scale(h.n, off))));
    for (let i = 0; i + 1 < pts.length; i++) { const a = i * 2; m.tris.push([a, a + 2, a + 1], [a + 1, a + 2, a + 3]); } if (!m.tris.length) return; let f = 0; for (const [a, b, c2] of m.tris) f += dot(cross(sub(m.rows[b], m.rows[a]), sub(m.rows[c2], m.rows[a])), pts[Math.floor(a / 2)][0].n); if (f < 0) m.tris = m.tris.map(([a, b, c2]) => [a, c2, b]);
    m.tag = m.tris.map(() => 0); shade(m); put(m, { color: c, material });
  };
  if (want.bow_tie && neckHit) {
    const c = add(neckHit.p, [0, 0, 0.012 * W]), w = 0.056 * W, prof = [[-1, 0.82], [-0.96, 1], [-0.6, 0.86], [-0.16, 0.36], [-0.14, 0.5], [0.14, 0.5], [0.16, 0.36], [0.6, 0.86], [0.96, 1], [1, 0.82]];
    put(tube(prof.map(([x]) => add(c, [x * w, 0, -Math.abs(x) * 0.008 * W])), prof.map(([, r]) => r * 0.021 * W), low ? 6 : 10, like(neckHit.r), { squash: 0.5 }), { color: want.bow_tie, material: 'cloth', rough: 0.45 });
  }
  if (want.tie && neckHit) {
    put(tube([0.016, 0.01, -0.012, -0.018].map((y) => add(neckHit.p, [0, y * W, 0.008 * W])), [0.014, 0.017, 0.012, 0.009].map((r) => r * W), 8, like(neckHit.r), { squash: 0.6 }), { color: want.tie, material: 'cloth', rough: 0.5 });
    const pts = []; for (let i = 0; i <= 12; i++) { const y = yNeck - 0.014 * W + (yWaist - yNeck) * (i / 12), w = (0.011 + 0.02 * (i / 12)) * W, A = front(w, y, { layer: 2.2 }), B = front(-w, y, { layer: 2.2 }); if (!A || !B) break; pts.push([A, B]); } strip(pts, want.tie, 0.006 * W);
  }
  if (want.cravat && neckHit) for (const [y, w, r, z] of [[0.006, 0.034, 0.021, 0.014], [-0.032, 0.04, 0.022, 0.016], [-0.068, 0.033, 0.019, 0.014], [-0.098, 0.022, 0.014, 0.01]]) { const h = front(0, yNeck + y * W, { layer: 2.2 }) || neckHit, c = [0, yNeck + y * W, h.p[2] + z * 0.4 * W]; put(tube([-1, -0.6, 0, 0.6, 1].map((x) => add(c, [x * w * W, (Math.abs(x) - 0.5) * -0.012 * W, -Math.abs(x) * 0.012 * W])), [0.3, 0.9, 1, 0.9, 0.3].map((k) => k * r * W), low ? 6 : 9, like(h.r), { squash: 0.62 }), { color: want.cravat, material: 'cloth' }); }
  const buttons = (c, xs, y0, y1, n, q) => { for (let i = 0; i < n; i++) for (const x of xs) { const h = front(x * W, y0 + ((y1 - y0) * i) / Math.max(1, n - 1), q); if (h) put(disc(h.p, h.n, 0.0095 * W, 0.005 * W, like(h.r), low ? 5 : 8), gold(c)); } };
  const wc = o.waistcoat && (!o.over || open), tunic = o.over?.kind === 'tunic';
  if (want.buttons) { if (wc) buttons(want.buttons, [0.006], Y(2.75), Y(1.25), 4, { layer: 2.9 }); if (o.over && !open) buttons(want.buttons, [0.006], tunic ? Y(4.9) : Y(2.45), tunic ? Y(1.1) : Y(1.3), tunic ? 6 : 2); if (open) for (const x of [-1, 1]) buttons(want.buttons, [x * 0.062], Y(2.9), Y(2.05), 3); if (!o.over && !o.waistcoat) buttons(want.buttons, [0], Y(4.6), Y(1.6), 6); }
  if (want.double_buttons) buttons(want.double_buttons, [-0.055, 0.055], tunic ? Y(4.5) : Y(2.6), Y(1.2), tunic ? 5 : 3);
  const chest = (x, t) => front(x * W, Y(t));
  if (want.pocket_square) { const h = chest(0.085, 4.15); if (h) { const u = norm(cross([0, 1, 0], h.n)), v = cross(h.n, u), m = { rows: [], tris: [[0, 1, 2], [0, 2, 3], [0, 3, 4]], tag: [0, 0, 0] }, k = like(h.r); for (const [x, y] of [[-0.02, -0.012], [0.02, -0.012], [0.021, 0.004], [0.004, 0.022], [-0.018, 0.008]]) m.rows.push(k([0, 1, 2].map((e) => h.p[e] + (u[e] * x + v[e] * y) * W + h.n[e] * 0.0045 * W))); put(shade(m), { color: want.pocket_square, material: 'cloth' }); } }
  if (want.medals) for (let i = 0; i < 4; i++) { const h = chest(0.058 + i * 0.021, 4.22); if (!h) continue; const k = like(h.r), u = norm(cross([0, 1, 0], h.n)), v = cross(h.n, u), m = { rows: [], tris: [[0, 1, 2], [0, 2, 3]], tag: [0, 0] }; for (const [x, y] of [[-0.0085, -0.014], [0.0085, -0.014], [0.0085, 0.014], [-0.0085, 0.014]]) m.rows.push(k([0, 1, 2].map((e) => h.p[e] + (u[e] * x + v[e] * y) * W + h.n[e] * 0.004 * W))); put(shade(m), { color: ['#7d1f2b', '#22355f', '#2f6a4c', '#c9a03a'][i], material: 'cloth' }); put(disc(add(add(h.p, scale(v, -0.024 * W)), scale(h.n, 0.003 * W)), h.n, 0.0105 * W, 0.004 * W, k, low ? 5 : 8), gold(want.medals)); }
  if (want.name_badge) { const h = chest(-0.085, 4.1); if (h) { const k = like(h.r), u = norm(cross([0, 1, 0], h.n)), v = cross(h.n, u), m = { rows: [], tris: [[0, 1, 2], [0, 2, 3]], tag: [0, 0] }; for (const [x, y] of [[-0.027, -0.008], [0.027, -0.008], [0.027, 0.008], [-0.027, 0.008]]) m.rows.push(k([0, 1, 2].map((e) => h.p[e] + (u[e] * x + v[e] * y) * W + h.n[e] * 0.0045 * W))); put(shade(m), gold(want.name_badge)); } }
  if (want.brooch) { const h = front(0.05 * W, Y(4.75, 0.5)) || neckHit; if (h) { put(disc(h.p, h.n, 0.019 * W, 0.006 * W, like(h.r), 10), gold('#d9b45a')); put(disc(add(h.p, scale(h.n, 0.006 * W)), h.n, 0.012 * W, 0.007 * W, like(h.r), 8), { color: want.brooch, material: 'gloss' }); } }
  if (want.epaulettes || want.aiguillette) for (const sg of [1, -1]) {
    const pts = []; for (let i = 0; i <= 5; i++) { const q = land(sg * (0.72 + 0.17 * i), 5.6 - 0.07 * i, 0.1), w = 0.024 * W, z = [w, -w].map((d) => meet([q[0], q[1] - 0.06 * W, q[2] + d], [0, 1, 0], { arms: true, top: q[1] + 0.05 * W })); if (z[0] && z[1]) pts.push(z); }
    if (want.epaulettes && pts.length > 1) { strip(pts, want.epaulettes, 0.009 * W, 'gold'); const e = pts.at(-1), c = scale(add(e[0].p, e[1].p), 0.5), h = e[0]; put(disc(add(c, [0, 0.006 * W, 0]), h.n, 0.03 * W, 0.009 * W, like(h.r), 10, 0.85), gold(want.epaulettes)); }
    if (want.aiguillette && sg < 0 && pts.length > 1) { const a = pts.at(-1)[0], b = chest(-0.045, 4.3); if (b) for (const d of [0.05, 0.085]) put(tube(Array.from({ length: 8 }, (_, i) => { const t = i / 7, y = a.p[1] + (b.p[1] - a.p[1]) * t - Math.sin(t * Math.PI) * d * W, x = a.p[0] + (b.p[0] - a.p[0]) * t, h = front(x, y, { arms: true }); return [x, y, (h ? h.p[2] : a.p[2]) + 0.006 * W]; }), 0.0045 * W, 5, like(b.r)), gold(want.aiguillette)); }
  }
  const round = (y, q) => (a) => meet([0, y(a), cz + 0.012 * W], [Math.sin(a), 0, Math.cos(a)], q), N = low ? 20 : 44;
  if (want.sash) { const top = Y(5.1), lo = Y(1.9), pts = [], w = 0.036 * W, y = (a) => (top + lo) / 2 - ((top - lo) / 2) * Math.max(-1, Math.min(1, Math.sin(a) * 1.25)); for (let i = 0; i <= N; i++) { const a = (i / N) * 2 * Math.PI, A = round((b) => y(b) + w)(a), B = round((b) => y(b) - w)(a); if (A && B) pts.push([A, B]); } strip(pts, want.sash, 0.007 * W); }
  if (want.pearls) { const rows = low ? 1 : 2; for (let k = 0; k < rows; k++) { const n = 26 + k * 4, y0 = Y(5.36) - k * 0.017 * W, yb = land(0, 5.75, -0.4)[1]; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, f = 0.5 + 0.5 * Math.cos(a), h = round(() => yb + (y0 - yb) * f, { layer: 2.2 })(a); if (h) put(disc(h.p, h.n, 0.0062 * W, 0.0085 * W, like(h.r), 5, 0.7), { color: want.pearls, material: 'gloss' }); } } }
  if (want.cuff_rings) { const g = out.filter((q) => q.layer && (q.part === 'over' || (!o.over && (q.part === 'top' || q.part === 'dress')))); for (const x of ['L', 'R']) { const a = joint.get(`lowerArm.${x}`), d = sub(a.tail, a.head), u = norm(d), e1 = norm(cross(u, [0, 0, 1])), e2 = cross(u, e1); for (const t of [0.78, 0.85, 0.92].slice(0, want.cuff_rings === true ? 3 : 3)) { const c = add(a.head, scale(d, t)), pts = []; let R0 = null; for (let i = 0; i < 12; i++) { const q = (i / 12) * 2 * Math.PI, dir = add(scale(e1, Math.cos(q)), scale(e2, Math.sin(q))); let k = 0; for (const G of g) for (const tr of G.m.tris) { const r = G.m.rows[tr[0]]; if (!isArm(r) || (r[6] > 0) !== (x === 'L')) continue; const w = [r[0] - c[0], r[1] - c[1], r[2] - c[2]], along = dot(w, u); if (Math.abs(along) > 0.035 * W) continue; const f = dot(w, dir), side = len(sub(sub(w, scale(u, along)), scale(dir, f))); if (f > 0 && side < 0.02 * W && f > k) { k = f; R0 ||= r; } } pts.push([dir, k]); } const ks = pts.map((p) => p[1]).filter((k) => k); if (!ks.length) continue; const mean = ks.reduce((p, q) => p + q, 0) / ks.length; put(tube(pts.map(([dir, k]) => add(c, scale(dir, (k || mean) + 0.002 * W))), 0.0042 * W, 4, like(R0), { closed: true }), gold(want.cuff_rings)); } } }
  if (want.apron) { // a panel over the front of the skirt or trousers, on a waistband that ties behind
    const cols = low ? 5 : 9, rowsN = low ? 6 : 12, y0 = Y(2.05), y1 = Y(-2.1), wd = 0.115 * W, G = [], all = out.filter((q) => q.layer), keep = worn.splice(0, worn.length, ...all);
    for (let i = 0; i <= rowsN; i++) { const y = y0 + ((y1 - y0) * i) / rowsN, line = []; for (let k = 0; k <= cols; k++) line.push(front((k / cols * 2 - 1) * wd * (0.82 + 0.25 * i / rowsN), y)); const got = line.filter(Boolean); if (got.length < 3) break; const zm = Math.max(...got.map((h) => h.p[2])); G.push(line.map((h, k) => { const q = h || got.reduce((a, b) => (Math.abs(b.p[0] - (k / cols * 2 - 1) * wd) < Math.abs(a.p[0] - (k / cols * 2 - 1) * wd) ? b : a)); return { ...q, p: [(k / cols * 2 - 1) * wd * (0.82 + 0.25 * i / rowsN), y, Math.max(q.p[2], zm - 0.03 * W) + (i > rowsN / 3 ? 0.004 * W : 0)] }; })); }
    const m = { rows: [], tris: [], tag: [] }; for (const l of G) for (const h of l) m.rows.push(like(h.r)(add(h.p, scale(h.n, 0.008 * W)))); for (let i = 0; i + 1 < G.length; i++) for (let k = 0; k < cols; k++) { const a = i * (cols + 1) + k; m.tris.push([a, a + cols + 1, a + 1], [a + 1, a + cols + 1, a + cols + 2]); } m.tag = m.tris.map(() => 0); if (m.tris.length) put(shade(m), { color: want.apron, material: 'cloth' });
    const band = []; for (let i = 0; i <= N; i++) { const a = (i / N) * 2 * Math.PI, A = round(() => y0 + 0.014 * W)(a), B = round(() => y0 - 0.014 * W)(a); if (A && B) band.push([A, B]); } strip(band, want.apron, 0.01 * W); worn.splice(0, worn.length, ...keep);
  }
  void S; void HH; void len;
  return res;
}
