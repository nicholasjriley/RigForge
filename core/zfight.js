// Coincident faces between rigid solids (z-fighting) and the opt-in fix (settings.zfightFix 'recess').
// Two solids whose faces lie in one plane, point the same way and overlap are both drawn there: the depth test cannot
// pick one, so the surface flickers between their colours as the camera moves (glass flush with a wall top, a trim
// box with the same top as its slab, two roof panels at one height). settings.mergeSolids concatenates a bone's
// solids with no union, so nothing else catches it. Pure triangle work, no CSG: triangles are bucketed by plane
// (rounded normal, then offset in 0.4 mm cells) and only triangles of one plane are clipped against each other, so a
// 300-solid building takes a few ms.
import { cross, sub, dot } from './math.js';

export const ZFIGHT = { tol: 2e-4, area: 2e-5, step: 5e-4 }; // coplanar within 0.2 mm, over 0.2 cm^2; recess 0.5 mm

// pieces: [{P: positions (bind, world), I: indices, i0, ni (triangle range in I), C: colours, M: material index per
// vertex}] -> pairs [{a, b, area, seen, inner, planes: [{n, d, area, seen, inner, at}]}] (a < b, piece indices). seen =
// the area where the two faces differ in colour or material (same colour and material flicker unseen), no third solid
// lies flat on them and they are open to the outside; inner = the same inside closed geometry (opts.occlude false: no
// probes, all of it is seen).
export function coplanarPairs(pieces, opts = {}) {
  const buckets = new Map();
  for (let pi = 0; pi < pieces.length; pi++) {
    const { P, I, C, M } = pieces[pi], i0 = pieces[pi].i0 ?? 0, i1 = i0 + (pieces[pi].ni ?? I.length - i0);
    for (let t = i0; t < i1; t += 3) {
      const ia = I[t] * 3, ib = I[t + 1] * 3, ic = I[t + 2] * 3;
      const a = [P[ia], P[ia + 1], P[ia + 2]], b = [P[ib], P[ib + 1], P[ib + 2]], c = [P[ic], P[ic + 1], P[ic + 2]];
      const n = cross(sub(b, a), sub(c, a)), l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-10) continue;
      const u = [n[0] / l, n[1] / l, n[2] / l], d = dot(u, a), nk = `${Math.round(u[0] * 1000)},${Math.round(u[1] * 1000)},${Math.round(u[2] * 1000)}`;
      const dk = Math.floor(d / (2 * ZFIGHT.tol)), key = `${nk}|${dk}`;
      let B = buckets.get(key);
      if (!B) buckets.set(key, (B = { nk, dk, u, list: [] }));
      const look = C ? `${C[ia]},${C[ia + 1]},${C[ia + 2]}|${M ? M[ia / 3] : ''}` : '';
      B.list.push({ pi, u, d, a, b, c, look, m: M ? M[ia / 3] : null });
    }
  }
  const hits = new Map(), G = opts.occlude === false ? null : geomTests(pieces);
  const visit =(list, other, drop) => {
    // 2D: drop the normal's largest axis; true area = 2D area / |n[drop]|
    const ax = drop === 0 ? [1, 2] : drop === 1 ? [2, 0] : [0, 1];
    const prep = (T, side) => {
      const q = [[T.a[ax[0]], T.a[ax[1]]], [T.b[ax[0]], T.b[ax[1]]], [T.c[ax[0]], T.c[ax[1]]]];
      return { T, q, side, lo: [Math.min(q[0][0], q[1][0], q[2][0]), Math.min(q[0][1], q[1][1], q[2][1])], hi: [Math.max(q[0][0], q[1][0], q[2][0]), Math.max(q[0][1], q[1][1], q[2][1])] };
    };
    const items = [...list.map((T) => prep(T, 0)), ...(other || []).map((T) => prep(T, 1))].sort((x, y) => x.lo[0] - y.lo[0]);
    let active = [];
    for (const it of items) {
      active = active.filter((x) => x.hi[0] >= it.lo[0]);
      for (const x of active) {
        if (x.T.pi === it.T.pi || (other && x.side === it.side) || x.lo[1] > it.hi[1] || it.lo[1] > x.hi[1]) continue;
        if (Math.abs(x.T.d - it.T.d) >= ZFIGHT.tol || dot(x.T.u, it.T.u) < 1 - 1e-4) continue;
        const C2 = clipPoly(x.q, it.q);
        if (!C2) continue;
        const area = C2.area / Math.abs(it.T.u[drop]), [s, t] = x.T.pi < it.T.pi ? [x.T, it.T] : [it.T, x.T];
        // a face pressed flat against a third solid (a window's back on the wall it is fixed to) cannot be seen: probe
        // 1 mm in front of the overlap at its centre and halfway to its corners
        const u = it.T.u, to3 = (q) => { const p = [0, 0, 0]; p[ax[0]] = q[0]; p[ax[1]] = q[1]; p[drop] = (it.T.d - u[ax[0]] * q[0] - u[ax[1]] * q[1]) / u[drop]; return p; };
        const cen = [C2.cx, C2.cy], probes = [cen, ...C2.poly.slice(0, 3).map((v) => [(v[0] + cen[0]) / 2, (v[1] + cen[1]) / 2])];
        // (and a probe inside closed geometry counts as inner: seen only by a camera inside)
        let out = 0, inn = 0;
        for (const q of probes) {
          const p = to3(q), f = [p[0] + u[0] * 1e-3, p[1] + u[1] * 1e-3, p[2] + u[2] * 1e-3];
          if (G?.inside(f, x.T.pi, it.T.pi)) continue;
          if (G?.enclosed(f)) inn++; else out++;
        }
        const c3 = to3(cen), vis = (area * out) / probes.length, inner = (area * inn) / probes.length;
        const pk = `${s.pi}|${t.pi}`;
        let H = hits.get(pk);
        if (!H) hits.set(pk, (H = { a: s.pi, b: t.pi, area: 0, seen: 0, inner: 0, planes: new Map() }));
        const plk = `${Math.round(s.u[0] * 1000)},${Math.round(s.u[1] * 1000)},${Math.round(s.u[2] * 1000)}|${Math.round(s.d / ZFIGHT.tol)}`;
        let L = H.planes.get(plk);
        if (!L) H.planes.set(plk, (L = { n: s.u, d: s.d, area: 0, seen: 0, inner: 0, at: [0, 0, 0], ma: s.m, mb: t.m }));
        const diff = s.look !== t.look;
        H.area += area; L.area += area; if (diff) { H.seen += vis; L.seen += vis; H.inner += inner; L.inner += inner; }
        L.at[0] += c3[0] * area; L.at[1] += c3[1] * area; L.at[2] += c3[2] * area;
      }
      active.push(it);
    }
  };
  for (const B of buckets.values()) {
    const drop = [0, 1, 2].reduce((m, i) => (Math.abs(B.u[i]) > Math.abs(B.u[m]) ? i : m), 0);
    const multi = (l) => { const p0 = l[0]?.pi; return l.some((T) => T.pi !== p0); };
    if (B.list.length > 1 && multi(B.list)) visit(B.list, null, drop);
    const next = buckets.get(`${B.nk}|${B.dk + 1}`);
    if (next) visit(B.list, next.list, drop);
  }
  return [...hits.values()].filter((H) => H.area >= ZFIGHT.area).map((H) => ({
    ...H, planes: [...H.planes.values()].filter((L) => L.area > 1e-9).map((L) => ({ ...L, at: L.at.map((v) => v / L.area) })).sort((x, y) => y.seen - x.seen || y.inner - x.inner || y.area - x.area),
  }));
}

// the overlap of two 2D triangles (Sutherland-Hodgman of p by q's edges) -> {area, cx, cy, poly} or null
function clipPoly(p, q) {
  const sa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  if (Math.abs(sa) < 1e-14) return null;
  const Q = sa > 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let e = 0; e < 3 && poly.length; e++) {
    const A = Q[e], B = Q[(e + 1) % 3], side = (v) => (B[0] - A[0]) * (v[1] - A[1]) - (B[1] - A[1]) * (v[0] - A[0]);
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const v = poly[i], w = poly[(i + 1) % poly.length], sv = side(v), sw = side(w);
      if (sv >= 0) out.push(v);
      if ((sv >= 0) !== (sw >= 0)) { const k = sv / (sv - sw); out.push([v[0] + (w[0] - v[0]) * k, v[1] + (w[1] - v[1]) * k]); }
    }
    poly = out;
  }
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const v = poly[i], w = poly[(i + 1) % poly.length], k = v[0] * w[1] - w[0] * v[1]; a += k; cx += (v[0] + w[0]) * k; cy += (v[1] + w[1]) * k; }
  if (!(Math.abs(a) / 2 > 1e-12)) return null;
  return { area: Math.abs(a) / 2, cx: cx / (3 * a), cy: cy / (3 * a), poly };
}

// point tests over the pieces, boxes first. inside: ray parity along a skew direction. enclosed: rays along six
// (slightly skewed) axis directions all hit a solid, so the point is inside closed geometry (a floor slab under the band
// above it, a face behind glass): seen only by a camera inside.
function geomTests(pieces) {
  const boxes = pieces.map((pc) => {
    const { P, I } = pc, i0 = pc.i0 ?? 0, i1 = i0 + (pc.ni ?? I.length - i0), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let t = i0; t < i1; t++) { const k = I[t] * 3; for (let c = 0; c < 3; c++) { if (P[k + c] < lo[c]) lo[c] = P[k + c]; if (P[k + c] > hi[c]) hi[c] = P[k + c]; } }
    return { lo, hi, i0, i1 };
  });
  // hits of the ray p + t D (t > 0) on piece pi's triangles: count (parity) or any
  const cast = (pi, p, D, any) => {
    const bx = boxes[pi], { P, I } = pieces[pi];
    let n = 0;
    for (let t = bx.i0; t < bx.i1; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const h = cross(D, e2), det = dot(e1, h);
      if (Math.abs(det) < 1e-14) continue;
      const sv = [p[0] - P[a], p[1] - P[a + 1], p[2] - P[a + 2]], uu = dot(sv, h) / det;
      if (uu < 0 || uu > 1) continue;
      const q = cross(sv, e1), vv = dot(D, q) / det;
      if (vv < 0 || uu + vv > 1) continue;
      if (dot(e2, q) / det > 1e-6) { n++; if (any) return 1; }
    }
    return n;
  };
  const slab = (bx, p, D) => {
    let t0 = 1e-6, t1 = Infinity;
    for (let c = 0; c < 3; c++) {
      if (Math.abs(D[c]) < 1e-12) { if (p[c] < bx.lo[c] || p[c] > bx.hi[c]) return false; continue; }
      let a = (bx.lo[c] - p[c]) / D[c], b = (bx.hi[c] - p[c]) / D[c];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return false;
    }
    return true;
  };
  const SKEW = [0.5774, 0.5773, 0.5775].map((x, i) => x + i * 0.0137);
  const DIRS = [[1, 0.0123, 0.0071], [-1, 0.0071, -0.0123], [0.0093, 1, 0.0117], [-0.0117, -1, 0.0093], [0.0131, -0.0067, 1], [0.0067, 0.0131, -1]];
  return {
    inside(p, skipA, skipB) {
      for (let pi = 0; pi < pieces.length; pi++) {
        if (pi === skipA || pi === skipB) continue;
        const bx = boxes[pi];
        if (p[0] < bx.lo[0] || p[0] > bx.hi[0] || p[1] < bx.lo[1] || p[1] > bx.hi[1] || p[2] < bx.lo[2] || p[2] > bx.hi[2]) continue;
        if (cast(pi, p, SKEW, false) & 1) return true;
      }
      return false;
    },
    enclosed(p) {
      return DIRS.every((D) => { for (let pi = 0; pi < pieces.length; pi++) if (slab(boxes[pi], p, D) && cast(pi, p, D, true)) return true; return false; });
    },
  };
}

// settings.zfightFix 'recess' (core/build.js, on the solids before mergeSolids / mergeByMaterial joins them): in every
// plane where solids share faces that z-fight (differing colour or material), the solid with the largest face there keeps
// it and each other one is moved into its own solid: every vertex of it on that plane goes 0.5 mm along -normal (a third
// solid overlapping both goes 1 mm, and so on), so the solid stays closed and the step is under a millimetre. A solid
// thinner than that along the normal is left as it is. Mutates positions in place (the arrays are new on every build).
// -> [{name, n, mm}] moves made
export function recessCoplanar(parts) {
  const pieces = parts.map((p) => ({ P: p.positions, I: p.indices, C: p.colors, M: p.mats }));
  const hits = coplanarPairs(pieces).filter((H) => H.seen + H.inner >= ZFIGHT.area);
  // one graph per plane: nodes = solids, edges = z-fighting pairs
  const planes = new Map();
  for (const H of hits) for (const L of H.planes) {
    if (L.seen + L.inner < 1e-9) continue;
    const k = `${Math.round(L.n[0] * 1000)},${Math.round(L.n[1] * 1000)},${Math.round(L.n[2] * 1000)}|${Math.round(L.d / ZFIGHT.tol)}`;
    let G = planes.get(k);
    if (!G) planes.set(k, (G = { n: L.n, d: L.d, edges: [] }));
    G.edges.push([H.a, H.b]);
  }
  const moves = [];
  for (const G of planes.values()) {
    const nodes = [...new Set(G.edges.flat())];
    const faceArea = (pi) => {
      const { positions: P, indices: I } = parts[pi];
      let s = 0;
      for (let t = 0; t < I.length; t += 3) {
        const ia = I[t] * 3, ib = I[t + 1] * 3, ic = I[t + 2] * 3, a = [P[ia], P[ia + 1], P[ia + 2]];
        const n = cross(sub([P[ib], P[ib + 1], P[ib + 2]], a), sub([P[ic], P[ic + 1], P[ic + 2]], a)), l = Math.hypot(n[0], n[1], n[2]);
        if (l < 1e-10 || dot(n, G.n) / l < 1 - 1e-4 || Math.abs(dot(G.n, a) - G.d) >= ZFIGHT.tol) continue;
        s += l / 2;
      }
      return s;
    };
    const fa = new Map(nodes.map((pi) => [pi, faceArea(pi)]));
    nodes.sort((x, y) => fa.get(y) - fa.get(x) || x - y);
    const level = new Map();
    for (const pi of nodes) {
      const taken = new Set(G.edges.filter((e) => e.includes(pi)).map((e) => level.get(e[0] === pi ? e[1] : e[0])).filter((v) => v != null));
      let L = 0; while (taken.has(L)) L++;
      level.set(pi, L);
      if (!L) continue;
      const P = parts[pi].positions, depth = L * ZFIGHT.step;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < P.length; i += 3) { const v = G.n[0] * P[i] + G.n[1] * P[i + 1] + G.n[2] * P[i + 2]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo < depth + ZFIGHT.step) continue; // too thin to recess
      for (let i = 0; i < P.length; i += 3) {
        if (Math.abs(G.n[0] * P[i] + G.n[1] * P[i + 1] + G.n[2] * P[i + 2] - G.d) >= ZFIGHT.tol) continue;
        P[i] -= G.n[0] * depth; P[i + 1] -= G.n[1] * depth; P[i + 2] -= G.n[2] * depth;
      }
      moves.push({ i: pi, name: parts[pi].name, n: G.n.map((x) => Math.round(x * 1000) / 1000), mm: L * ZFIGHT.step * 1000 });
    }
  }
  return moves;
}

// check (core/check.js): coincident same-facing faces between ALL rigid solids at rest, the solids merged inside one
// bone included (mergeSolids / mergeByMaterial pieces) and solids on different bones (the rest pose is what the game
// shows whenever no clip moves them). Pairs on different bones that an allow_overlap declares are left to the declared
// z-fight test (core/mech-check.js). Effect bones (fx, hidden at rest) are skipped. One problem for the whole model.
const globRe = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
export function solidPieces(built) {
  const bones = new Map(built.bones.map((b) => [b.name, b])), out = [];
  for (const p of built.parts) {
    const b = p.rigid && bones.get(p.rigid);
    if (!b || b.fx || b.hideAtRest || !p.indices?.length) continue;
    const list = p.pieces?.length ? p.pieces : [{ name: p.name, i0: 0, ni: p.indices.length }];
    for (const pc of list) if ((pc.kind || p.kind) === 'solid') out.push({ name: pc.name, part: p.name, bone: p.rigid, P: p.positions, I: p.indices, i0: pc.i0, ni: pc.ni, C: p.colors, M: p.mats });
  }
  return out;
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
export function zfightCheck(state, built, P) {
  const pieces = solidPieces(built);
  if (pieces.length < 2) return null;
  const t0 = Date.now();
  const rules = (state.overlaps || []).map((r) => {
    const side = (g, isBone) => { const re = globRe(g); return isBone ? (x) => x.bone === g : (x) => re.test(x.name) || re.test(x.part); };
    return { a: side(r.a, r.aBone), b: side(r.b, r.bBone) };
  });
  const declared = (A, B) => A.bone !== B.bone && rules.some((r) => (r.a(A) && r.b(B)) || (r.a(B) && r.b(A)));
  const hits = coplanarPairs(pieces).filter((H) => H.seen + H.inner >= ZFIGHT.area && !declared(pieces[H.a], pieces[H.b]));
  const ms = Date.now() - t0;
  if (!hits.length) return { pairs: 0, ms };
  const mat = (i) => (i == null ? null : built.materials?.[i]?.name || `material ${i}`);
  const rows = hits.map((H) => {
    const L = H.planes[0], A = pieces[H.a], B = pieces[H.b];
    // what costs: open to the outside and not an underside (faces pointing down are rarely seen)
    const up = H.planes.filter((q) => q.n[1] > -0.7).reduce((s, q) => s + q.seen, 0);
    return { solids: [A.name, B.name], ...(A.bone !== B.bone ? { bones: [A.bone, B.bone] } : { bone: A.bone }), materials: [mat(L.ma), mat(L.mb)], cm2: r4(H.seen * 1e4), ...(H.inner > 1e-9 ? { insideCm2: r4(H.inner * 1e4) } : {}), normal: L.n.map((x) => Math.round(x * 1000) / 1000), at: L.at.map(r4), up };
  }).sort((x, y) => (y.up >= ZFIGHT.area) - (x.up >= ZFIGHT.area) || y.cm2 - x.cm2 || (y.insideCm2 || 0) - (x.insideCm2 || 0));
  const outUp = rows.filter((r) => r.up >= ZFIGHT.area), out = rows.filter((r) => r.cm2 * 1e-4 >= ZFIGHT.area), inner = rows.length - out.length;
  const total = r4(rows.reduce((s, r) => s + r.cm2, 0)), totalIn = r4(rows.reduce((s, r) => s + (r.insideCm2 || 0), 0));
  const fixOn = state.settings.zfightFix === 'recess';
  const desc = (r) => `'${r.solids[0]}'${r.materials[0] ? ` (${r.materials[0]})` : ''} / '${r.solids[1]}'${r.materials[1] ? ` (${r.materials[1]})` : ''} ${r.cm2 ? `${r.cm2} cm^2` : `${r.insideCm2} cm^2 inside`}${r.bones ? ` (bones ${r.bones.join(' / ')})` : ''}`;
  const w = rows[0];
  // cost: a visible defect, but one problem per model and capped: 2 points, +1 per 10 pairs, at most 6 (one warning's
  // worth), so a building with 40 flush trims loses 6, not 240. Faces seen only from inside closed geometry or only
  // from below (undersides): info, 0.
  const cost = outUp.length ? Math.min(6, 2 + Math.floor(outUp.length / 10)) : 0;
  const where = `${out.length ? `${total} cm^2 open to view` : ''}${out.length && totalIn ? ', ' : ''}${totalIn ? `${totalIn} cm^2 only inside closed geometry (seen by a camera inside, or once a chunk breaks away)` : ''}`;
  P(outUp.length ? 'warn' : 'info', 'z-fight-faces', `${rows.length} pair${rows.length > 1 ? 's' : ''} of solids share coincident faces that point the same way and differ in colour or material (${where}), so a game draws both there and they z-fight (flicker) as the camera moves. settings.mergeSolids (add_building, add_prop, add_vehicle) joins a bone's solids with no union, so the faces stay doubled. Worst: ${desc(w)}, normal [${w.normal}], near [${w.at}]${rows.length > 1 ? `; also ${rows.slice(1, 7).map(desc).join(', ')}${rows.length > 7 ? ` and ${rows.length - 7} more (this problem's pairs field lists 20)` : ''}` : ''}.${outUp.length ? '' : ` (${inner && out.length ? 'Only undersides and faces inside closed geometry' : inner ? 'Only inside closed geometry' : 'Only undersides, facing down'}: an info.)`} ${fixOn ? `settings.zfightFix 'recess' is on, but these solids are under 1 mm thick across the shared face, so it left them: offset one of each pair by 0.5 mm or make it 1 mm smaller or larger.` : `Fix: settings {zfightFix: 'recess'} (at build, the smaller face of each pair moves 0.5 mm into its own solid; only these faces move, nothing else changes), or offset one of each pair by 0.5 mm, or make it 1 mm smaller or larger.`}`,
    fixOn ? null : { op: 'settings', zfightFix: 'recess' }, { cost, pairs: rows.slice(0, 20).map(({ up, ...r }) => r), total: rows.length });
  return { pairs: rows.length, cm2: total, insideCm2: totalIn, ms };
}
