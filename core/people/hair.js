// Hair and hats: a surface grown over THIS head. For every direction round the head the skull's own radius is measured, the
// hair stands `vol` off it, and it ends at a hem that runs through the real landmarks of the face (hairline, temple, sideburn,
// behind the ear, nape), so every style fits every head. Below the skull it hangs: it only comes back in as fast as `taper` allows.
import { cross, dot, sub, norm, clamp, lerp } from '../math.js';
import { rng } from './body.js';
import { normals, hem as hemOf } from './mesh.js';

// vol: thickness (heads), sides: share of it at the sides, len: how far the back hangs ('nape' or heads below the chin), side: how
// far the sides hang (same units), fringe: 0 none .. 1 to the brows, bumps: curls, ridge: strand grooves
export const HAIR = {
  bald: null,
  buzz: { vol: 0.018, sides: 0.8, tint: 0.4 }, short: { vol: 0.075, sides: 0.55, ridge: 0.5 }, crop: { vol: 0.085, sides: 0.3, ridge: 0.5, fringe: 0.25 }, side_part: { vol: 0.095, sides: 0.5, ridge: 0.7, part: 1 },
  quiff: { vol: 0.09, sides: 0.35, ridge: 0.6, lift: 1 }, balding: { vol: 0.05, sides: 1, crown: 0.62 }, curly: { vol: 0.13, sides: 0.75, bumps: 1 }, afro: { vol: 0.21, sides: 0.95, bumps: 0.55, round: 1, taper: 3 },
  pixie: { vol: 0.09, sides: 0.6, ridge: 0.6, fringe: 0.6, part: 0.5 }, bob: { vol: 0.09, sides: 0.9, len: 0.02, side: -0.02, ridge: 0.5, fringe: 0, part: 0.6 }, bangs: { vol: 0.09, sides: 0.9, len: 0.06, side: 0.02, ridge: 0.5, fringe: 0.92 },
  long: { vol: 0.09, sides: 0.85, len: 1.0, side: 0.55, ridge: 0.7, part: 0.6 }, wavy: { vol: 0.12, sides: 0.95, len: 0.75, side: 0.5, ridge: 1, wave: 1, part: 0.6 },
  ponytail: { vol: 0.045, sides: 0.8, ridge: 0.6, tail: 'one' }, pigtails: { vol: 0.045, sides: 0.8, ridge: 0.6, part: 0.4, tail: 'two', fringe: 0.4 }, bun: { vol: 0.045, sides: 0.8, ridge: 0.6, tail: 'bun' }, glamour: { vol: 0.155, sides: 1.05, len: 0.62, side: 0.46, ridge: 0.8, wave: 2.1, part: 1.5, lift: 0.55 }, slick: { vol: 0.06, sides: 0.55, ridge: 0.85, lift: 0.5 }, mohawk: { vol: 0.02, sides: 0.7, crest: 1 },
};

// h: {tris: [[p,q,r]...] (skull, neck, shoulders; no ears), C (centre of the skull), H (head height), marks {hairline, temple, sideburn, ear, behind, nape, brow, chin}, bones cols}
const TAU = Math.PI * 2, sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export function skull(h) { // radius of the body in direction (theta, elevation) or, below the centre, at height y
  const pre = h.tris.map(([a, b, c]) => { const e1 = sub(b, a), e2 = sub(c, a); return { a, e1, e2, lo: Math.min(a[1], b[1], c[1]), hi: Math.max(a[1], b[1], c[1]) }; });
  // (every ray leaves the vertical axis through the skull, so only triangles in its own slice round that axis can be hit)
  const NS = 90, slices = Array.from({ length: NS }, () => []), an = (p) => Math.atan2(p[0] - h.C[0], p[2] - h.C[2]);
  h.tris.forEach((q, i) => { const a = q.map(an), a0 = a[0], d = a.map((x) => { let e = x - a0; if (e > Math.PI) e -= TAU; if (e < -Math.PI) e += TAU; return e; }), lo = Math.min(...d), hi = Math.max(...d); if (hi - lo > 2.6 || q.some((p) => Math.hypot(p[0] - h.C[0], p[2] - h.C[2]) < 0.012 * h.H)) { for (const l of slices) l.push(pre[i]); return; } const s0 = Math.floor(((a0 + lo) / TAU) * NS - 0.01), s1 = Math.floor(((a0 + hi) / TAU) * NS + 0.01); for (let s = s0; s <= s1; s++) slices[((s % NS) + NS) % NS].push(pre[i]); });
  const ray = (o, d, flat, th) => { let best = 0; const s = Math.floor((th / TAU) * NS); for (const t of slices[((s % NS) + NS) % NS]) { if (flat && (o[1] < t.lo || o[1] > t.hi)) continue; const p = cross(d, t.e2), det = dot(t.e1, p); if (Math.abs(det) < 1e-12) continue; const s = sub(o, t.a), u = dot(s, p) / det; if (u < -1e-6 || u > 1 + 1e-6) continue; const q = cross(s, t.e1), v = dot(d, q) / det; if (v < -1e-6 || u + v > 1 + 1e-6) continue; const k = dot(t.e2, q) / det; if (k > best) best = k; } return best; };
  return { up: (th, el) => ray(h.C, [Math.sin(th) * Math.cos(el), Math.sin(el), Math.cos(th) * Math.cos(el)], false, th), at: (th, y) => ray([h.C[0], y, h.C[2]], [Math.sin(th), 0, Math.cos(th)], true, th) };
}
const curve = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]), s = t * t * (3 - 2 * t); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * s; } return pts.at(-1)[1]; };

// one cap over the head -> mesh {rows, tris, tag}. s: style; row(p, q): makes a row at p (q: 0..1 along the strand)
export function cap(h, s, row, { seg = 40, rings = 16, seed = 1, cover = null, cloth = 0, hemPts = null, thick = null } = {}) {
  const { C, H, marks: m } = h, K = h.skull ||= skull(h), th = (p) => Math.atan2(Math.abs(p[0] - C[0]), p[2] - C[2]), r = rng('hair' + seed), jit = Array.from({ length: seg }, () => r() - 0.5), ph = [r() * 6, r() * 6, r() * 6];
  const chin = m.chin[1], len = s.len != null ? chin - s.len * H : null, side = s.side != null ? chin - s.side * H : null, fr = s.fringe || 0;
  const front = m.hairline[1] + (m.brow[1] + 0.012 * H - m.hairline[1]) * fr;
  // (calm: a drawn hairline: an arch over the forehead, or a man's, with a slight point and higher corners; then a curve to the temple)
  const arch = s.calm && !hemPts && fr < 0.3 ? (s.calm === 'male' ? [[0, front - 0.038 * H], [0.2, front - 0.022 * H], [0.5, front - 0.006 * H], [0.78, front - 0.05 * H]] : [[0, front - 0.012 * H], [0.32, front - 0.022 * H], [0.62, front - 0.055 * H], [0.85, front - 0.1 * H]]) : null, napeY = m.nape[1] + (s.round ? 0.1 * H : 0), pts = hemPts || [...(arch || [[0, front], [th(m.hairline) + 0.35, m.hairline[1] + (front - m.hairline[1]) * 0.9]]), [th(m.temple), m.temple[1]],
    ...(s.round ? [[th(m.ear), m.ear[1] - 0.02 * H], [th(m.behind), m.behind[1] + 0.06 * H]] : side != null ? [[th(m.temple) + 0.1, m.temple[1] - 0.02 * H], [th(m.temple) + 0.24, side]] : s.calm ? [[th(m.sideburn), m.sideburn[1] * 0.5 + m.ear[1] * 0.5], [th(m.ear) + 0.04, m.ear[1] + 0.005 * H], [th(m.behind), m.behind[1]]] : [[th(m.sideburn), m.sideburn[1]], [th(m.ear), m.ear[1]], [th(m.behind), m.behind[1]]]), [Math.PI * 0.86, len ?? napeY], [Math.PI, len ?? napeY]].sort((a, b) => a[0] - b[0]);
  const rows = [], tris = [], ids = [], start = s.crown || 0, R0 = K.up(0, Math.PI / 2) || H * 0.45;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, fold = a > Math.PI ? TAU - a : a, sgn = a > Math.PI ? -1 : 1; let hy = curve(pts, fold) + (s.ridge ? s.ridge * (s.calm ? 0.007 : 0.03) * H * (Math.abs(Math.sin(a * 5.5 + ph[0] + 1.6)) - 0.5) * (fold < 1.3 || side != null ? 1.6 : 0.5) : 0), top = hy > C[1];
    // hair hanging at the side ends where it meets the shoulder instead of going under the shirt
    const wide = fold > 2.35 ? 9 : 1.12 + 1.2 * sm(1.9, 2.35, fold); if (side != null && wide < 9) { const lim = (K.up(a, 0) || R0) * wide * 1.04; for (let y = C[1]; y > hy; y -= 0.02 * H) if (K.at(a, y) + 0.03 * H + cloth > lim && y < chin) { hy = y; break; } }
    // where the hem crosses the skull when it is above the centre: walk the elevation down until the surface is at that height
    let el1 = 0; if (top) { for (let e = 85; e >= 0; e -= 3) { const E = (e * Math.PI) / 180; if (C[1] + Math.sin(E) * (K.up(a, E) || R0) <= hy) { el1 = E; if (s.calm) { let lo = E, hi = E + 0.0524; for (let n = 0; n < 6; n++) { const q = (lo + hi) / 2; if (C[1] + Math.sin(q) * (K.up(a, q) || R0) <= hy) lo = q; else hi = q; } el1 = lo; } break; } } } // (calm: the exact height, where steps of 3 degrees make a zigzag hairline)
    const drop = top ? 0 : C[1] - hy, arc = R0 * (Math.PI / 2 - el1), L = arc + drop, col = []; let hang = 0, hang0 = 0, lastY = C[1], last = R0;
    for (let j = 0; j <= rings; j++) {
      const u = start + (1 - start) * (j / rings), d = u * L, sideK = 1 - (1 - (s.sides ?? 1)) * sm(0.15, 1.35, d / R0);
      let vol = (s.vol || 0.05) * H * sideK;
      if (s.part) vol *= 1 + 0.35 * s.part * Math.sin(a + 0.5) * (1 - u) * sm(0, 0.3, u); if (s.lift) vol *= 1 + 1.1 * s.lift * Math.max(0, Math.cos(a)) * Math.sin(Math.min(1, u * 1.25) * Math.PI) ** 0.6 * (top ? 1 : 0.3);
      // the edge thins into the skin at the hairline; a fringe or hanging hair keeps some body
      const edge = Math.min(1, (1 - u) / (s.round ? 0.42 : 0.22)), loose = side != null && fold > th(m.temple) ? 0.75 : fr > 0 && fold < th(m.hairline) + 0.5 ? 0.55 : 0.2; vol *= loose + (1 - loose) * Math.sqrt(edge);
      if (s.crown) vol *= Math.min(1, (u - start) / 0.12 + 0.05);
      const clump = (x) => 1 - 2 * Math.abs(Math.sin(x)); // rounded locks with sharp partings between
      const groove = s.ridge ? -s.ridge * 0.02 * H * (clump(a * 5.5 + ph[0] + u * 1.6) * 0.6 + clump(a * 11.5 + ph[1] - u * 1.1) * 0.4) * sm(0.12, 0.6, u) : 0;
      const wave = s.wave ? 0.02 * H * Math.sin(u * 16 + ph[2] + Math.sin(a * 5) * 1.5) * Math.min(1, u * 1.5) : 0;
      let p, rr;
      if (d <= arc + 1e-9) { const el = Math.PI / 2 - (d / R0), sk = K.up(a, el) || last; last = sk; rr = sk + Math.max(s.calm ? (0.007 + 0.013 * sm(1.0, 1.25, fold) * sm(2.1, 1.8, fold)) * H : 0.0025, vol + groove * (vol / (0.09 * H))); if (s.dome) { const [ax, ay, az, pw = 2] = s.dome, q2 = [Math.sin(a) * Math.cos(el) / ax, Math.sin(el) / ay, Math.cos(a) * Math.cos(el) / az]; rr = Math.max(sk + 0.003, q2.reduce((x, y) => x + Math.abs(y) ** pw, 0) ** (-1 / pw)); } if (cover) rr = Math.min(rr, Math.max(sk + 0.002, cover(a, el, sk))); if (s.round) { const up2 = 0.13 * H, R3 = H * 0.42 + s.vol * H * 0.9, sy = Math.sin(el), ball = sy * up2 + Math.sqrt(Math.max(0, R3 * R3 - up2 * up2 * (1 - sy * sy))); rr = sk + (Math.max(rr, ball) - sk) * Math.sqrt(edge); }
        const q = [Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)]; if (s.bumps) rr += s.bumps * 0.028 * H * (Math.sin(q[0] * 15 + ph[0]) * Math.sin(q[1] * 15 + ph[1]) * Math.sin(q[2] * 15 + ph[2]) + 0.45 * Math.sin(a * 9 + j * 2.4 + jit[i] * 3)) * Math.min(1, edge + 0.3);
        p = [C[0] + q[0] * rr, C[1] + q[1] * rr, C[2] + q[2] * rr]; hang = Math.cos(el) * rr; lastY = p[1]; }
      else { const y = C[1] - (d - arc), body = K.at(a, y), dy = Math.max(0, lastY - y); hang0 ||= hang; const min = body ? Math.min(hang0 * wide, body + 0.012 * H + vol * 0.35 + cloth * (1 - sm(chin - 0.05 * H, chin + 0.12 * H, y))) : 0; hang = Math.max(Math.min(min, hang + dy * (cloth ? 1.6 : 0.9)), hang - dy * (s.taper ?? (len != null || side != null ? 0.16 : 1.4))); lastY = y; rr = hang + groove + wave; p = [C[0] + Math.sin(a) * rr, y, C[2] + Math.cos(a) * rr]; }
      if (thick) p = thick(p, a, u, sgn);
      col.push(rows.push(row(p, u, a)) - 1);
    }
    ids.push(col);
  }
  if (!s.crown) { const c = [0, 0, 0]; for (const col of ids) for (let k = 0; k < 3; k++) c[k] += rows[col[0]][k] / seg; const top = rows.push(row(c, 0, 0)) - 1; for (const col of ids) col[0] = top; }
  for (let i = 0; i < seg; i++) { const A = ids[i], B = ids[(i + 1) % seg], mid = ((i + 0.5) / seg) * TAU; if (s.crown && Math.min(mid, TAU - mid) < 1.2) continue; for (let j = 0; j < rings; j++) { if (A[j] !== B[j]) tris.push([A[j], B[j + 1], B[j]]); tris.push([A[j], A[j + 1], B[j + 1]]); } }
  const mesh = { rows: rows, tris, tag: tris.map(() => 0) };
  const used = new Set(tris.flat()); if (used.size < rows.length) { const map = new Map(); const r2 = []; for (const i of used) { map.set(i, r2.length); r2.push(rows[i]); } mesh.rows = r2; mesh.tris = tris.map((t) => t.map((i) => map.get(i))); }
  normals(mesh); return hemOf(mesh, Math.max(0.004, 0.03 * H));
}

// a tapered tube through points (a ponytail, a glasses frame): pts [[x,y,z]...], rad [r...] or r; closed: a ring
export function tube(pts, rad, sides, row, { closed = false, squash = 1 } = {}) {
  const n = pts.length, rows = [], tris = [], R = (i) => (Array.isArray(rad) ? rad[i] : rad); let up = [0, 0, 1];
  for (let i = 0; i < n; i++) { const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], t = norm(sub(b, a)); if (Math.abs(dot(t, up)) > 0.95) up = [1, 0, 0]; const s = norm(cross(t, up)), v = cross(s, t); up = v;
    for (let k = 0; k < sides; k++) { const q = (k / sides) * TAU, c = Math.cos(q) * R(i), d = Math.sin(q) * R(i) * squash; rows.push(row([0, 1, 2].map((e) => pts[i][e] + s[e] * c + v[e] * d), i / (n - 1))); } }
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + ((k + 1) % sides), c = ((i + 1) % n) * sides + k, d = ((i + 1) % n) * sides + ((k + 1) % sides); tris.push([a, b, d], [a, d, c]); }
  if (!closed) for (const [e, i] of [[0, 0], [1, n - 1]]) { const c = rows.push(row(pts[i], e)) - 1; for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + ((k + 1) % sides); tris.push(e ? [c, a, b] : [c, b, a]); } }
  const m = { rows, tris, tag: tris.map(() => 0) }; normals(m); return m;
}
export { clamp, lerp };
