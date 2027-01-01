// Signed distance shapes (negative inside) + smooth CSG. Shapes arrive RESOLVED (points are numbers).
import { irisAt } from './iris.js';
import { sub, dot, len, quatFromEuler, quatInv, quatRotate, clamp, hyp2, hyp3 } from './math.js';

export const SHAPE_KINDS = {
  sphere: 'center, radius',
  ellipsoid: 'center, radii [rx,ry,rz], rotation',
  capsule: 'from, to, radius (number or [r_from, r_to] for a tapered limb)',
  cone: 'from (base), to (tip), radius (base), tipRadius (default 0.15*radius)',
  box: 'center, size [x,y,z] full size, rotation, rounding',
  cylinder: 'from, to, radius, rounding',
  torus: 'center, radius (ring), thickness (tube radius), rotation (default ring lies flat in XZ)',
  loft: 'from, to (the axis), via (points the axis bends through: one smooth shape for a neck or tail), sections [[t, rx, rz, power?, ox?, oz?], ...] (t 0..1 along the axis; half-widths side/front; power 2 = ellipse, 4+ = boxy; ox/oz shift the centre), front (which way local z faces, default +Z), rounding (end edges), folds {count, depth, from, to, phase}, camber (a thin sheet bows toward front across its width)',
};

// ---------------------------------------------------------------- noise (deterministic value noise, fbm)
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise3(x, y, z) { // smooth value noise in [-1, 1]
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
export function fbm3(x, y, z, octaves = 2) {
  let a = 1, f = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += a * noise3(x * f + o * 17.3, y * f + o * 5.1, z * f + o * 9.7); norm += a; a *= 0.5; f *= 2.03; }
  return sum / norm;
}
const AXV = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// loft sections -> sorted stations {t, rx, rz, n, ox, oz}; accepts [t, rx, rz, n?, ox?, oz?] or {t, rx, rz | r, n, x, z}
export function loftStations(sections, power = 2) {
  return sections.map((q) => (Array.isArray(q)
    ? { t: q[0], rx: q[1], rz: q[2] ?? q[1], n: q[3] ?? power, ox: q[4] ?? 0, oz: q[5] ?? 0 }
    : { t: q.t, rx: q.rx ?? q.r, rz: q.rz ?? q.r, n: q.n ?? power, ox: q.x ?? 0, oz: q.z ?? 0 })).sort((a, b) => a.t - b.t);
}

const local = (s, p) => {
  const q = [p[0] - s.center[0], p[1] - s.center[1], p[2] - s.center[2]];
  return s._qi ? quatRotate(s._qi, q) : q;
};

function roundCone(p, a, b, r1, r2) {
  const ba = sub(b, a), l2 = dot(ba, ba);
  if (l2 < 1e-12) return len(sub(p, a)) - Math.max(r1, r2);
  const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pa = sub(p, a), y = dot(pa, ba), z = y - l2;
  const qx = pa[0] * l2 - ba[0] * y, qy = pa[1] * l2 - ba[1] * y, qz = pa[2] * l2 - ba[2] * y;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function cappedCylinder(p, a, b, r) {
  const ba = sub(b, a), pa = sub(p, a), baba = dot(ba, ba), paba = dot(pa, ba);
  const cx = pa[0] * baba - ba[0] * paba, cy = pa[1] * baba - ba[1] * paba, cz = pa[2] * baba - ba[2] * paba;
  const x = hyp3(cx, cy, cz) - r * baba, y = Math.abs(paba - baba * 0.5) - baba * 0.5;
  const x2 = x * x, y2 = y * y * baba;
  const d = Math.max(x, y) < 0 ? -Math.min(x2, y2) : (x > 0 ? x2 : 0) + (y > 0 ? y2 : 0);
  return Math.sign(d) * Math.sqrt(Math.abs(d)) / baba;
}

// Prepare a resolved shape: attach fast evaluator + AABB.
// centripetal Catmull-Rom through the control points (no cusps or loops on uneven spacing), `per` samples a span,
// ends extended by reflected phantom points; returns the samples, the last control point included
function crSample(ctrl, per) {
  const n = ctrl.length, P = [ctrl[0].map((v, i) => 2 * v - ctrl[1][i]), ...ctrl, ctrl[n - 1].map((v, i) => 2 * v - ctrl[n - 2][i])];
  const out = [], kn = (a, b) => Math.max(Math.sqrt(len(sub(b, a))), 1e-6);
  for (let k = 1; k < P.length - 2; k++) {
    const p0 = P[k - 1], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2];
    const t0 = 0, t1 = t0 + kn(p0, p1), t2 = t1 + kn(p1, p2), t3 = t2 + kn(p2, p3);
    for (let j = 0; j < per; j++) {
      const t = t1 + ((t2 - t1) * j) / per, L = (a, b, ta, tb) => a.map((v, i) => ((tb - t) * v + (t - ta) * b[i]) / (tb - ta));
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      out.push(L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2));
    }
  }
  out.push([...ctrl[n - 1]]);
  return out;
}

// loft {via}: the axis is a smooth curve from `from` through the via points to `to` instead of a straight line, so a
// whole neck, tail or tentacle is ONE shape (no smooth-union swelling where per-bone pieces overlap, no corners where
// straight pieces meet). The curve is sampled into a dense polyline; each sample carries a parallel-transported frame
// (front starts as `front` made square to the first tangent), so the sections turn with the curve without twisting.
// A point takes the section at its nearest point on the polyline (arc length / curve length = t); past the two ends
// the end tangents continue, so the end slab and `rounding` work as on a straight loft.
function curvedLoft(s, at, st) {
  const ctrl = [s.from, ...s.via, s.to].filter((p, i, a) => i === 0 || len(sub(p, a[i - 1])) > 1e-6);
  if (ctrl.length < 2) throw new Error(`loft '${s.id || '?'}': from, via and to are all the same point`);
  const pts = crSample(ctrl, Math.max(8, Math.ceil(72 / (ctrl.length - 1)))), M = pts.length;
  const D = [], l2 = [], seg = [], cum = [0];
  for (let i = 0; i < M - 1; i++) { const d = sub(pts[i + 1], pts[i]); D.push(d); l2.push(Math.max(dot(d, d), 1e-18)); seg.push(len(d)); cum.push(cum[i] + seg[i]); }
  const L = cum[M - 1] || 1e-9, nrm = (v) => { const l = len(v) || 1e-12; return [v[0] / l, v[1] / l, v[2] / l]; };
  const T = pts.map((_, i) => nrm(sub(pts[Math.min(M - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let zf = typeof s.front === 'string' ? AXV[s.front] : s.front || [0, 0, 1];
  let zp = zf.map((v, i) => v - T[0][i] * dot(zf, T[0]));
  if (len(zp) < 1e-3) { zf = [0, 1, 0]; zp = zf.map((v, i) => v - T[0][i] * dot(zf, T[0])); }
  const Z = [nrm(zp)];
  for (let i = 1; i < M; i++) { const q = Z[i - 1], z = q.map((v, k) => v - T[i][k] * dot(q, T[i])); Z.push(len(z) < 1e-6 ? q : nrm(z)); }
  const X = T.map((t, i) => crossV(t, Z[i]));
  // nearest point on the polyline: segment and u (not clamped below 0 on the first segment or above 1 on the last)
  // (runs of eight segments in a ball each: a run that is farther than some point of the curve cannot hold the nearest one, so a long
  // serpent looks at a few runs, not at all of it. The runs left are searched in the same order, so the answer is the same to the bit)
  const RUN = 8, runs = []; for (let a = 0; a < M - 1; a += RUN) { const b = Math.min(M - 1, a + RUN), c = pts[(a + b) >> 1]; let r = 0; for (let i = a; i <= b; i++) r = Math.max(r, len(sub(pts[i], c))); runs.push(c[0], c[1], c[2], r * (1 + 1e-9) + 1e-9, a, b); }
  const nr = runs.length, far = new Float64Array(nr / 6);
  const near = (p) => {
    let bd = Infinity, bi = 0, bu = 0, ub = Infinity;
    for (let k = 0, j = 0; k < nr; k += 6, j++) { const x = p[0] - runs[k], y = p[1] - runs[k + 1], z = p[2] - runs[k + 2], q = Math.sqrt(x * x + y * y + z * z); far[j] = q - runs[k + 3]; if (q < ub) ub = q; }
    ub = ub * (1 + 1e-9) + 1e-9;
    for (let k = 0, j = 0; k < nr; k += 6, j++) { if (far[j] > ub && j && k + 6 < nr) continue; const e = runs[k + 5];
    for (let i = runs[k + 4]; i < e; i++) {
      const a = pts[i], d = D[i], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
      let u = (px * d[0] + py * d[1] + pz * d[2]) / l2[i];
      if (u < 0 && i > 0) u = 0; else if (u > 1 && i < M - 2) u = 1;
      const cx = px - d[0] * u, cy = py - d[1] * u, cz = pz - d[2] * u, dd = cx * cx + cy * cy + cz * cz;
      if (dd < bd) { bd = dd; bi = i; bu = u; }
    } }
    return [bi, bu];
  };
  const axial = (p) => { const [i, u] = near(p); return cum[i] + u * seg[i]; };
  s._loft = { curved: true, at, st, L, axial, pts };
  const fo = s.folds, rd = s.rounding || 0, cb = s.camber || 0;
  s.f = (p) => {
    const [i, u] = near(p), w = u < 0 ? 0 : u > 1 ? 1 : u, v = cum[i] + u * seg[i], t = v / L;
    const S = at(t < 0 ? 0 : t > 1 ? 1 : t);
    const Ti = T[i], Tj = T[i + 1], Zi = Z[i], Zj = Z[i + 1];
    const tm = nrm([Ti[0] + (Tj[0] - Ti[0]) * w, Ti[1] + (Tj[1] - Ti[1]) * w, Ti[2] + (Tj[2] - Ti[2]) * w]);
    const z0 = [Zi[0] + (Zj[0] - Zi[0]) * w, Zi[1] + (Zj[1] - Zi[1]) * w, Zi[2] + (Zj[2] - Zi[2]) * w], zt = dot(z0, tm);
    const zm = nrm([z0[0] - tm[0] * zt, z0[1] - tm[1] * zt, z0[2] - tm[2] * zt]), xm = crossV(tm, zm);
    const a = pts[i], d = D[i], qx = p[0] - a[0] - d[0] * u, qy = p[1] - a[1] - d[1] * u, qz = p[2] - a[2] - d[2] * u;
    let rx = S[0], rz = S[1];
    const n = S[2], lu = qx * xm[0] + qy * xm[1] + qz * xm[2] - S[3];
    let lw = qx * zm[0] + qy * zm[1] + qz * zm[2] - S[4];
    if (cb) { const r = lu / rx; if (r * r < 1) lw -= cb * rx * (1 - r * r); } // camber (as on a straight loft)
    if (fo) {
      const r0 = (Math.min(1, Math.max(0, t)) - (fo.from ?? 0)) / (((fo.to ?? 1) - (fo.from ?? 0)) || 1e-9), ramp = r0 <= 0 ? 0 : r0 >= 1 ? 1 : r0 * r0 * (3 - 2 * r0);
      const sc = 1 + fo.depth * ramp * Math.cos(fo.count * Math.atan2(lw / rz, lu / rx) + (fo.phase || 0));
      rx *= sc; rz *= sc;
    }
    const au = Math.abs(lu) / rx, aw = Math.abs(lw) / rz, g = au ** n + aw ** n;
    let ds;
    if (g < 1e-9) ds = -Math.min(rx, rz);
    else {
      const f = g ** (1 / n), k = g ** (1 / n - 1), gu = (k * au ** (n - 1)) / rx, gw = (k * aw ** (n - 1)) / rz;
      ds = Math.max((f - 1) / hyp2(gu, gw), -Math.min(rx, rz));
    }
    const dv = Math.max(-v, v - L) + rd, e = ds + rd;
    return Math.min(Math.max(e, dv), 0) + hyp2(Math.max(e, 0), Math.max(dv, 0)) - rd;
  };
  // bounds from the samples, each section in its own side and front directions
  const wide = 1 + (fo?.depth || 0), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let pad = 0;
  for (let i = 0; i < M; i++) {
    const [rx, rz, , ox, oz] = at(cum[i] / L);
    pad = Math.max(pad, Math.max(rx, rz) * wide * 0.04);
    for (let k = 0; k < 3; k++) {
      const c = pts[i][k] + X[i][k] * ox + Z[i][k] * oz, e = (Math.abs(X[i][k]) * rx + Math.abs(Z[i][k]) * rz) * wide + Math.abs(Z[i][k] * cb) * rx;
      lo[k] = Math.min(lo[k], c - e); hi[k] = Math.max(hi[k], c + e);
    }
  }
  s.aabb = [lo.map((v) => v - pad), hi.map((v) => v + pad)];
  s.tight = s.aabb;
}

export function prepShape(s) {
  if (s.mode === 'shell') { s.f = () => 1e9; s.aabb = [[0, 0, 0], [0, 0, 0]]; s.k = 1e-5; return s; } // a modifier, not a shape
  if (s.rotation && s.rotation.some((x) => x)) s._qi = quatInv(quatFromEuler(s.rotation));
  const big = (c, r) => [[c[0] - r, c[1] - r, c[2] - r], [c[0] + r, c[1] + r, c[2] + r]];
  const segBox = (a, b, r) => [[Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r],
    [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r]];
  switch (s.kind) {
    case 'sphere':
      s.f = (p) => hyp3(p[0] - s.center[0], p[1] - s.center[1], p[2] - s.center[2]) - s.radius;
      s.aabb = big(s.center, s.radius); break;
    case 'ellipsoid': {
      const r = s.radii;
      s.f = (p) => {
        const q = local(s, p);
        const k0 = hyp3(q[0] / r[0], q[1] / r[1], q[2] / r[2]);
        const k1 = hyp3(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
        return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
      };
      s.aabb = big(s.center, Math.max(...r)); break;
    }
    case 'capsule': {
      const [r1, r2] = Array.isArray(s.radius) ? s.radius : [s.radius, s.radius];
      s.f = (p) => roundCone(p, s.from, s.to, r1, r2);
      s.aabb = segBox(s.from, s.to, Math.max(r1, r2)); break;
    }
    case 'cone': {
      const r1 = s.radius, r2 = s.tipRadius ?? s.radius * 0.15;
      s.f = (p) => roundCone(p, s.from, s.to, r1, r2);
      s.aabb = segBox(s.from, s.to, r1); break;
    }
    case 'box': {
      const rd = Math.min(s.rounding || 0, ...s.size.map((x) => x / 2 - 1e-4));
      const h = s.size.map((x) => x / 2 - rd);
      s.f = (p) => {
        const q = local(s, p);
        const qx = Math.abs(q[0]) - h[0], qy = Math.abs(q[1]) - h[1], qz = Math.abs(q[2]) - h[2];
        return hyp3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rd;
      };
      s.aabb = big(s.center, Math.hypot(...s.size) / 2); break;
    }
    case 'cylinder': {
      const rd = Math.min(s.rounding || 0, s.radius * 0.9);
      s.f = (p) => cappedCylinder(p, s.from, s.to, s.radius - rd) - rd;
      s.aabb = segBox(s.from, s.to, s.radius); break;
    }
    case 'torus': {
      s.f = (p) => {
        const q = local(s, p);
        return hyp2(hyp2(q[0], q[2]) - s.radius, q[1]) - s.thickness;
      };
      s.aabb = big(s.center, s.radius + s.thickness); break;
    }
    case 'loft': {
      // A tailored body: cross-sections (superellipses) interpolated smoothly along the axis from -> to. Local frame:
      // y = along the axis, z = `front`, x = y cross z (the character's left when the axis points up and front is +Z).
      const a = s.from, ax = sub(s.to, a), L = len(ax) || 1e-9, y = ax.map((v) => v / L);
      let zf = typeof s.front === 'string' ? AXV[s.front] : s.front || [0, 0, 1];
      let zp = zf.map((v, i) => v - y[i] * dot(zf, y));
      if (len(zp) < 1e-3) { zf = [0, 1, 0]; zp = zf.map((v, i) => v - y[i] * dot(zf, y)); }
      const zl = len(zp), z = zp.map((v) => v / zl), x = crossV(y, z);
      const st = loftStations(s.sections, s.power ?? 2), N = st.length;
      const keys = ['rx', 'rz', 'n', 'ox', 'oz'];
      // Catmull-Rom tangents per station (finite differences), so the silhouette has no kinks at the stations
      const tan = st.map((q, i) => { const p0 = st[Math.max(0, i - 1)], p1 = st[Math.min(N - 1, i + 1)], dt = p1.t - p0.t || 1; return keys.map((k) => (p1[k] - p0[k]) / dt); });
      const ts = st.map((q) => q.t), sv = st.map((q) => keys.map((k) => q[k])), out = [0, 0, 0, 0, 0];
      const at = (t) => {
        if (t <= st[0].t) { for (let k = 0; k < 5; k++) out[k] = st[0][keys[k]]; return out; }
        if (t >= st[N - 1].t) { for (let k = 0; k < 5; k++) out[k] = st[N - 1][keys[k]]; return out; }
        let i = 0; while (i < N - 2 && t > ts[i + 1]) i++;
        const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        const s0 = sv[i], s1 = sv[i + 1], t0 = tan[i], t1 = tan[i + 1]; // (same sums as before, without the per-call property lookups by name)
        for (let k = 0; k < 5; k++) out[k] = h00 * s0[k] + h10 * h * t0[k] + h01 * s1[k] + h11 * h * t1[k];
        if (out[0] < 1e-4) out[0] = 1e-4; if (out[1] < 1e-4) out[1] = 1e-4; if (out[2] < 1) out[2] = 1;
        return out;
      };
      if (s.via?.length) { curvedLoft(s, at, st); break; } // a bent axis through the via points (a neck, a tail)
      s._loft = { a, x, y, z, L, at, st, cb: s.camber || 0 }; // its frame and section sampler, for direct meshing (core/marks.js loftMesh)
      const fo = s.folds, rd = s.rounding || 0, cb = s.camber || 0;
      s.f = (p) => {
        const qx = p[0] - a[0], qy = p[1] - a[1], qz = p[2] - a[2];
        const v = qx * y[0] + qy * y[1] + qz * y[2], t = v / L;
        const S = at(t < 0 ? 0 : t > 1 ? 1 : t);
        let rx = S[0], rz = S[1];
        const n = S[2], lu = qx * x[0] + qy * x[1] + qz * x[2] - S[3];
        let lw = qx * z[0] + qy * z[1] + qz * z[2] - S[4];
        if (cb) { const r = lu / rx; if (r * r < 1) lw -= cb * rx * (1 - r * r); } // camber: the section bows forward across its width
        if (fo) { // drape: the radius ripples round the axis, growing from fo.from to fo.to along it
          const r0 = (Math.min(1, Math.max(0, t)) - (fo.from ?? 0)) / (((fo.to ?? 1) - (fo.from ?? 0)) || 1e-9), ramp = r0 <= 0 ? 0 : r0 >= 1 ? 1 : r0 * r0 * (3 - 2 * r0);
          const sc = 1 + fo.depth * ramp * Math.cos(fo.count * Math.atan2(lw / rz, lu / rx) + (fo.phase || 0));
          rx *= sc; rz *= sc;
        }
        const au = Math.abs(lu) / rx, aw = Math.abs(lw) / rz, e2 = n === 2; // (n = 2, the usual ellipse: x ** 2, x ** 0.5 and x ** 1 are exactly x * x, sqrt x and x)
        const g = e2 ? au * au + aw * aw : au ** n + aw ** n;
        let ds;
        if (g < 1e-9) ds = -Math.min(rx, rz);
        else {
          const f = e2 ? Math.sqrt(g) : g ** (1 / n), k = g ** (1 / n - 1), gu = (k * (e2 ? au : au ** (n - 1))) / rx, gw = (k * (e2 ? aw : aw ** (n - 1))) / rz;
          ds = Math.max((f - 1) / hyp2(gu, gw), -Math.min(rx, rz));
        }
        const dv = Math.max(-v, v - L) + rd, e = ds + rd; // end slab, with the end edges rounded by rd
        return Math.min(Math.max(e, dv), 0) + hyp2(Math.max(e, 0), Math.max(dv, 0)) - rd;
      };
      const maxR = Math.max(...st.map((q) => hyp2(q.rx, q.rz) * (1 + (fo?.depth || 0)) + hyp2(q.ox, q.oz) + Math.abs(cb) * q.rx));
      s.aabb = segBox(a, s.to, maxR * 1.02);
      // `tight`: bounds from the sections along the axis, each in the loft's own side (x) and front (z) directions. One
      // radius in every direction made a long thin loft's box several times too big, and the build cost guard refused
      // it. (Used only then: another box shifts the sampling grid, which would re-mesh every model with a loft.)
      const wide = 1 + (fo?.depth || 0), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      let pad = 0;
      for (const t of [...Array.from({ length: 65 }, (_, i) => i / 64), ...st.map((q) => Math.min(1, Math.max(0, q.t)))]) {
        const [rx, rz, , ox, oz] = at(t);
        pad = Math.max(pad, Math.max(rx, rz) * wide * 0.02);
        for (let i = 0; i < 3; i++) {
          const c = a[i] + y[i] * t * L + x[i] * ox + z[i] * oz, e = (Math.abs(x[i]) * rx + Math.abs(z[i]) * rz) * wide + Math.abs(z[i] * cb) * rx;
          lo[i] = Math.min(lo[i], c - e); hi[i] = Math.max(hi[i], c + e);
        }
      }
      s.tight = [lo.map((v) => v - pad), hi.map((v) => v + pad)]; break;
    }
    default: throw new Error(`unknown shape kind '${s.kind}'`);
  }
  // displace: push the surface in and out with noise (fur clumps, rumpled cloth, rough stone). Fades out away from
  // the surface so blends with neighbours are unaffected.
  if (s.displace && s.mode !== 'paint') {
    const { amp, scale = amp * 4, octaves = 2, stretch = [1, 1, 1], seed = 0 } = s.displace;
    const f0 = s.f, band = amp * 3, sx = 1 / (scale * stretch[0]), sy = 1 / (scale * stretch[1]), sz = 1 / (scale * stretch[2]), o = seed * 13.37;
    s.f = (p) => {
      const d = f0(p), ad = Math.abs(d);
      if (ad >= band) return d;
      const q = (ad - band * 0.5) / (band * 0.5), w = q <= 0 ? 1 : 1 - q * q * (3 - 2 * q);
      return d + amp * w * fbm3(p[0] * sx + o, p[1] * sy + o, p[2] * sz + o, octaves);
    };
    s.aabb = [s.aabb[0].map((v) => v - amp), s.aabb[1].map((v) => v + amp)];
    if (s.tight) s.tight = [s.tight[0].map((v) => v - amp), s.tight[1].map((v) => v + amp)];
  }
  s.k = Math.max(1e-5, s.blend ?? 0.02);
  return s;
}

// The same shape moved up by dy (settings.settle, core/build.js).
export const liftShape = (s, dy) => (s.f ? { ...s, dy, f: (q) => s.f([q[0], q[1] - dy, q[2]]), aabb: s.aabb && [[s.aabb[0][0], s.aabb[0][1] + dy, s.aabb[0][2]], [s.aabb[1][0], s.aabb[1][1] + dy, s.aabb[1][2]]] } : s);
export const liftShell = (sh, dy) => ({ ...sh, dy, pre: (q) => sh.pre([q[0], q[1] - dy, q[2]]) });
// Prepared shapes <-> plain data for a bake thread (core/bakepool.js): functions can't be sent, so the thread prepares
// the shapes again. Each carries its box and its value at two points: a thread whose copy differs in any bit (a shape
// changed after prepShape in a way this doesn't know) refuses the job, and the bake runs on the main thread.
// shell (optional): build.js's {thickness, pre, from, lining, mat}, from = the shapes its `pre` field was made of.
const DERIVED = new Set(['f', '_loft', '_qi', 'aabb', 'tight', 'k']);
function probe(s) {
  const [a, b] = s.aabb, p = (t) => a.map((v, i) => v + (b[i] - v) * t[i]);
  return [...a, ...b, s.k, s.f(p([0.5, 0.45, 0.55])), s.f(p([0.8, 0.3, 0.1]))];
}
export function packShapes(shapes, shell = null) {
  const pack = (s) => { const o = {}; for (const k in s) if (!DERIVED.has(k)) o[k] = s[k]; return { s: o, probe: probe(s) }; };
  return { shapes: shapes.map(pack), shell: shell && { ...shell, pre: null, from: shell.from.map(pack) } };
}
export function unpackShapes({ shapes, shell = null }) {
  const make = (x) => {
    const { dy, ...s } = x.s, r = prepShape(s), out = dy == null ? r : liftShape(r, dy);
    if (!probe(out).every((v, i) => Object.is(v, x.probe[i]))) throw new Error(`shape '${s.id || s.kind}' comes out different when it is prepared again`);
    return out;
  };
  if (!shell) return { shapes: shapes.map(make), shell: null };
  const from = shell.from.map(make), pre = makeField(from);
  return { shapes: shapes.map(make), shell: { ...shell, pre: shell.dy == null ? pre : liftShell({ pre }, shell.dy).pre } };
}

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
export function boxDist(p, bb) {
  const dx = Math.max(bb[0][0] - p[0], 0, p[0] - bb[1][0]);
  const dy = Math.max(bb[0][1] - p[1], 0, p[1] - bb[1][1]);
  const dz = Math.max(bb[0][2] - p[2], 0, p[2] - bb[1][2]);
  return hyp3(dx, dy, dz);
}

// add_shell even: the field so far is not a true distance everywhere (a loft measures across its slice, so where it
// tapers fast the wall along the surface normal came out far thinner than `thickness`, and opened into holes at the
// ends of a pod). Near the wall, divide by the field's gradient length (central differences of the field before the
// shell), clamped to 0.5..3; outside the band |d| < 6 t the value stays as it was, so the sign never jumps at the band.
export function evenShell(d, t, p, pre) {
  if (Math.abs(d) < 6 * t) {
    const h = t * 0.25, q = [p[0], p[1], p[2]];
    let g2 = 0;
    for (let c = 0; c < 3; c++) { q[c] = p[c] + h; const a = pre(q); q[c] = p[c] - h; const b = pre(q); q[c] = p[c]; g2 += ((a - b) / (2 * h)) ** 2; }
    const g = Math.sqrt(g2);
    d /= g < 0.5 ? 0.5 : g > 3 ? 3 : g;
  }
  return Math.abs(d + t * 0.5) - t * 0.5;
}
const evenPrefix = (geo, i, cache) => cache[i] ||= makeField(geo.slice(0, i));

// Field over an ordered list of prepared shapes. mode: add | subtract | intersect (paint ignored here).
export function makeField(shapes) {
  const geo = shapes.filter((s) => s.mode !== 'paint'), pres = [];
  return (p) => {
    let d = 1e9;
    for (let i = 0; i < geo.length; i++) {
      const s = geo[i];
      // shell: everything so far becomes a hollow skin of this thickness, inward from its surface (a garment);
      // shapes after it cut openings (hem, cuffs, neck) or add trim on top
      if (s.mode === 'shell') { if (d < 1e8) d = s.even ? evenShell(d, s.thickness, p, evenPrefix(geo, i, pres)) : Math.abs(d + s.thickness * 0.5) - s.thickness * 0.5; continue; }
      if (s.mode === 'subtract') {
        if (boxDist(p, s.aabb) > -d + s.k) continue;
        d = smax(d, -s.f(p), s.k);
      } else if (s.mode === 'intersect') {
        d = smax(d, s.f(p), s.k);
      } else {
        if (d < 1e8 && boxDist(p, s.aabb) > d + s.k) continue;
        d = d > 1e8 ? s.f(p) : smin(d, s.f(p), s.k);
      }
    }
    return d;
  };
}

// The same field as makeField, for meshing one group over a known sampling grid (`bounds`, voxel `edge`): what
// manifold.levelSet calls once per grid point. Two exact-near-the-surface savings, both the same cull makeField
// already does per point, made once per block of 8^3 voxels instead:
//  - a block farther than (k + 3 voxels) from every add shape's box holds no surface and no voxel next to one, so it
//    returns one positive number without evaluating anything;
//  - so does a block that far outside an intersect shape's box, unless an add after the intersect reaches it;
//  - in the other blocks an add shape farther than that from the whole block is left out of the loop. Any point of the
//    block within 3 voxels of the surface is within that distance of a shape that is kept, so its value is unchanged;
//    only values farther from the surface than that (never used to place a vertex) differ.
// Subtract / intersect / shell shapes stay in every occupied block, in their original order.
export function makeGridField(shapes, bounds, edge) {
  const geo = shapes.filter((s) => s.mode !== 'paint'), pres = [];
  const isAdd = (s) => s.mode !== 'shell' && s.mode !== 'subtract' && s.mode !== 'intersect';
  const margin = edge * 3, cell = edge * 8, lo = bounds.min, clip = !globalThis.process?.env?.RF_NOCLIP;
  const nx = Math.max(1, Math.ceil((bounds.max[0] - lo[0]) / cell)), ny = Math.max(1, Math.ceil((bounds.max[1] - lo[1]) / cell)), nz = Math.max(1, Math.ceil((bounds.max[2] - lo[2]) / cell));
  const ids = new Int32Array(nx * ny * nz).fill(-1), lists = [];
  const listFor = (ix, iy, iz) => {
    const c0 = [lo[0] + ix * cell - 1e-9, lo[1] + iy * cell - 1e-9, lo[2] + iz * cell - 1e-9];
    const box = [c0, [c0[0] + cell + 2e-9, c0[1] + cell + 2e-9, c0[2] + cell + 2e-9]];
    const keep = []; let adds = 0, live = false;
    for (const s of geo) {
      if (isAdd(s)) { if (boxDistBox(box, s.aabb) > s.k + margin) continue; adds++; live = true; }
      // an intersect shape cuts everything added before it down to itself (smax >= its own field, positive outside its
      // box): a block that far from its box holds no surface unless a later add brings one. A curved door cut from a
      // full-length loft evaluates the loft only round the door. (The grid and the values near the surface are the
      // same, so the mesh is the same; RF_NOCLIP=1 turns this off for an A/B check.)
      else if (s.mode === 'intersect' && live && clip && boxDistBox(box, s.aabb) > s.k + margin) live = false;
      keep.push(s);
    }
    return adds && live ? keep : null;
  };
  return (p) => {
    const ix = Math.min(nx - 1, Math.max(0, Math.floor((p[0] - lo[0]) / cell))), iy = Math.min(ny - 1, Math.max(0, Math.floor((p[1] - lo[1]) / cell))), iz = Math.min(nz - 1, Math.max(0, Math.floor((p[2] - lo[2]) / cell)));
    const ci = ix + nx * (iy + ny * iz);
    let id = ids[ci];
    if (id < 0) { id = lists.length; ids[ci] = id; lists.push(listFor(ix, iy, iz)); }
    const list = lists[id];
    if (!list) return margin;
    const px = p[0], py = p[1], pz = p[2];
    let d = 1e9;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.mode === 'shell') { if (d < 1e8) d = s.even ? evenShell(d, s.thickness, p, evenPrefix(geo, geo.indexOf(s), pres)) : Math.abs(d + s.thickness * 0.5) - s.thickness * 0.5; continue; }
      if (s.mode === 'intersect') { d = smax(d, s.f(p), s.k); continue; }
      const r = s.mode === 'subtract' ? s.k - d : d + s.k;
      if (s.mode !== 'subtract' && d > 1e8) { d = s.f(p); continue; }
      const bb = s.aabb, dx = Math.max(bb[0][0] - px, 0, px - bb[1][0]), dy = Math.max(bb[0][1] - py, 0, py - bb[1][1]), dz = Math.max(bb[0][2] - pz, 0, pz - bb[1][2]);
      if (r < 0 || dx * dx + dy * dy + dz * dz > r * r) continue;
      d = s.mode === 'subtract' ? smax(d, -s.f(p), s.k) : smin(d, s.f(p), s.k);
    }
    return d;
  };
}
function boxDistBox(a, b) {
  const dx = Math.max(b[0][0] - a[1][0], a[0][0] - b[1][0], 0), dy = Math.max(b[0][1] - a[1][1], a[0][1] - b[1][1], 0), dz = Math.max(b[0][2] - a[1][2], a[0][2] - b[1][2], 0);
  return hyp3(dx, dy, dz);
}

export function fieldBounds(shapes, margin, tight = false) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    if (s.mode && s.mode !== 'add') continue;
    const box = (tight && s.tight) || s.aabb;
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], box[0][i]); max[i] = Math.max(max[i], box[1][i]); }
  }
  return { min: min.map((x) => x - margin), max: max.map((x) => x + margin) };
}

// Soft membership of a surface point in each shape: used for colours and bone hints.
export function memberships(shapes, p, edge) {
  const out = [];
  for (const s of shapes) {
    if (s.mode === 'subtract' || s.mode === 'intersect' || s.mode === 'shell') continue;
    if (boxDist(p, s.aabb) > s.k * 2 + edge * 3) continue;
    const d = s.f(p);
    if (s.mode === 'paint') {
      const soft = Math.max(edge, s.k * 0.5);
      if (d < soft) out.push({ s, w: clamp(0.5 - d / (2 * soft), 0, 1), paint: true });
    } else {
      out.push({ s, d, w: Math.exp(-Math.max(d, 0) / (s.k * 0.2 + edge * 0.4)) });
    }
  }
  return out;
}

// Colour + surface material at a surface point, from the shapes around it: add shapes blend by closeness, paint
// shapes go on top, a garment's inside takes its lining. Shapes carry .rgb and .mat (resolved by the build).
// The build calls this per vertex; the texture bake calls it per texel, so painted detail (brows, an iris, piping)
// is as sharp as the texture rather than as coarse as the mesh.
// -> { c:[r,g,b], mt, ro, em:[r,g,b], dom (material), best, second, ms }
export function surfaceAt(shapes, p, edge, fleshMat, shell = null) {
  const ms = memberships(shapes, p, edge);
  let c = [0, 0, 0], ws = 0, best = null, second = null, mt = 0, ro = 0, em = [0, 0, 0];
  for (const x of ms) {
    if (x.paint) continue;
    c[0] += x.s.rgb[0] * x.w; c[1] += x.s.rgb[1] * x.w; c[2] += x.s.rgb[2] * x.w; ws += x.w;
    mt += x.s.mat.metal * x.w; ro += x.s.mat.rough * x.w; em[0] += x.s.mat.emissive[0] * x.w; em[1] += x.s.mat.emissive[1] * x.w; em[2] += x.s.mat.emissive[2] * x.w;
    if (!best || x.d < best.d) { if (best && best.s.boneIdx !== x.s.boneIdx) second = best; best = x; }
    else if (x.s.boneIdx !== best.s.boneIdx && (!second || x.d < second.d)) second = x;
  }
  if (ws > 0) { c = c.map((v) => v / ws); mt /= ws; ro /= ws; em = em.map((v) => v / ws); }
  else { c = [0.8, 0.75, 0.7]; mt = fleshMat.metal; ro = fleshMat.rough; }
  let dom = best ? best.s.mat : fleshMat;
  for (const x of ms) {
    if (!x.paint) continue;
    const ink = x.s._iris ? irisAt(x.s, p) : x.s.rgb; // (an eye is drawn, not one colour: core/iris.js)
    c = c.map((v, k) => v * (1 - x.w) + ink[k] * x.w);
    if (x.s.mat) { // a paint shape with a material paints the surface type too (a metal band, a glowing panel)
      mt += (x.s.mat.metal - mt) * x.w; ro += (x.s.mat.rough - ro) * x.w; em = em.map((v, k) => v + (x.s.mat.emissive[k] - v) * x.w);
      if (x.w > 0.5) dom = x.s.mat;
    }
  }
  if (shell && (shell.lining || shell.mat) && shell.pre(p) < -shell.thickness * 0.5) { // the inside of a garment: its lining
    if (shell.lining) c = shell.lining.slice();
    if (shell.mat) { mt = shell.mat.metal; ro = shell.mat.rough; em = shell.mat.emissive.slice(); dom = shell.mat; }
  }
  return { c, mt, ro, em, dom, best, second, ms };
}
