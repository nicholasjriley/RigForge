// scifi_vtol: a blended, faceted VTOL jet. Swing wings with self-aligning tip nacelles that tilt to vertical, a three-bearing
// swivel tail nozzle behind a ventral door, tricycle gear with folding braces, torque links and shrinking oleos.
// Run: node scifi/scifi_vtol.gen.mjs   -> models/scifi_vtol.rig.json
// Units metres, +Y up, the jet faces +Z, its left is +X. BIND POSE: gear stowed, doors shut, wings straight, nacelles level,
// standing height (root 0 = parked on its wheels once the gear is down). Every dimension that matters is a named constant here.
import fs from 'node:fs';
import { add, sub, scale, dot, cross, norm, lerp, quatAxisAngle, quatMul, quatRotate, quatInv, DEG } from '../core/math.js';

// ---------- palette ----------
const COL = { armour: '#c9c6bb', graphite: '#2c3036', gunmetal: '#4a5058', signal: '#e8622a', glow: '#3fe0ff', steel: '#8b929b', rubber: '#1b1d20', glass: '#7fb4c8', dark: '#14171b', plume: '#7fe9ff', liner: '#3a3f46' };

// ---------- airframe ----------
export const CG = [0, 2.6, 0.42];                   // design centre of gravity at hover, full fuel: the pitch and roll pivots. verify recomputes it from MASS below
const WING = { x: 1.9, y: 2.8, z: 0.6 };           // sweep pivot: just ahead of the CG, so the straight wing sits over it and sweeping carries the wing aft of it
const SWEEP_CRUISE = 42, SWEEP_HOVER = -6, SWEEP_MAX = 46, SWEEP_MIN = -9;
// wing planform in (u out along the span from the pivot, v forward)
const LE0 = [0.3, 1.5], LE1 = [2.55, 1.1], TE0 = [0.3, -1.85], TE1 = [3.05, -1.2];
const T_ROOT = 0.15, T_TIP = 0.085;                // half thickness: the outer wing carries a nacelle, so it stays deep
const SLOT_HALF = 0.17;                            // the slot the wing root slides in
const PYLON_UV = [2.85, 0.5];                      // pylon pivot on the wing, in the forward part of the tip
const NAC_OFF = [1.2, 0, 1.82];                    // trunnion from the pylon pivot: outboard, and forward so the three thrust points straddle the CG
const POD = { r: 0.28, h: 0.16, pin: 0.125 };      // tip bearing pod: radius, half depth, pin radius
const BEAM = [0.295, 0.4];                         // pylon thrust beam: inner and outer face, measured from the pivot
const RAIL_R = 0.5, RAIL_TOP = 0.165;              // second bearing: an outrigger roller on a curved rail. Radius from the pivot, rail top above the wing plane
const CRANK = { r: 0.4, y: 3.265 };                // sweep crank above the shoulder: arm length, height of the ram line
const NAC_R = 0.62, NAC_F = 2.1, NAC_A = 2.12;     // cowl: fore and aft of the trunnion
const NAC_HOVER = 90, TILT_MAX = 98;

// three-bearing swivel: u = aft. Middle bearing tilted 45 degrees sideways at bind.
const DUCT_Y = 2.44, DUCT_R = 0.56, DUCT_BORE = 0.46;
const SW_Z0 = -4.7, SW_Z1 = -5.37, SW_Z2 = -6.05, SW_EXIT = -7.05;
const U_AFT = [0, 0, -1], A2 = norm([Math.SQRT1_2, 0, -Math.SQRT1_2]);
const TAIL_DOOR_OPEN = 100;

// gear: S = stowed strut direction, U = bind up, N = hinge axis. a along the strut from the pivot, b along U, n along the side axis
const WHEEL_M = { R: 0.36, W: 0.17, off: 0.17 }, WHEEL_N = { R: 0.3, W: 0.15, off: 0.28 };
const E_MAX = { m: 0.4, n: 0.32 }, E_STATIC = { m: 0.26, n: 0.2 };
const GEAR_M_P = [2.3, 2.4, -2.0], GEAR_N_P = [0, 1.98, 5.36];
const GEAR_DEPLOY = 90;
const DOOR_A_OPEN = 86, DOOR_B_OPEN = 79, NOSE_DOOR_OPEN = 96, CANOPY_OPEN = 48;
const CANOPY_HINGE = [0, 3.23, 2.95];

// flight states
const H_CRUISE = 14, H_HOVER = 8, FLAP_HOVER = 35, SLAT_HOVER = 22, ABRAKE_OPEN = 52;
const REV = { cruise: 5, hover: 5.5, idle: 0.7, slow: 3.3 };   // fan speed, turns per second
const PLUME_OUT = 0.75;

// ---------- op lists (emitted in dependency order at the end) ----------
const L = { mat: [], bone: [], joint: [], cons: [], solid: [], clip: [] };
const O = (k, op, o) => L[k].push({ op, ...o });
const r5 = (v) => (Array.isArray(v) ? v.map(r5) : typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v);
const M = (m) => ({ color: COL[m], material: `vt_${m}` });
const bone = (name, parent, head, tail) => O('bone', 'add_bone', { name, ...(parent ? { parent } : {}), head: r5(head), tail: r5(tail) });
const hinge = (b, axis, min, max, extra = {}) => O('joint', 'set_joint', { bone: b, type: 'hinge', axis: Array.isArray(axis) ? r5(axis) : axis, ...(min != null ? { min, max } : {}), ...extra });
const slide = (b, axis, min, max, extra = {}) => O('joint', 'set_joint', { bone: b, type: 'slide', axis: Array.isArray(axis) ? r5(axis) : axis, min, max, ...extra });
const hull = (name, b, points, m, o = {}) => O('solid', 'add_solid', { name, kind: 'hull', points: r5(points), bone: b, ...M(m), ...o });
const cyl = (name, b, from, to, radius, m, o = {}) => O('solid', 'add_solid', { name, kind: 'cylinder', from: r5(from), to: r5(to), radius, segments: 16, bone: b, ...M(m), ...o });
const rev = (name, b, from, to, profile, m, o = {}) => O('solid', 'add_solid', { name, kind: 'revolve', from: r5(from), to: r5(to), profile: r5(profile), segments: 24, bone: b, ...M(m), ...o });
const cut = (target, tool) => O('solid', 'boolean', { target, tool, mode: 'subtract' });
const join = (target, tool) => O('solid', 'boolean', { target, tool, mode: 'union' });
const SIDES = [['L', 1], ['R', -1]];
const fx = (s, p) => [s * p[0], p[1], p[2]];
const fxs = (s, ps) => ps.map((p) => fx(s, p));
const boxPts = (x0, x1, y0, y1, z0, z1) => [[x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const ring = (c, ax, r, n = 24, ph = 0) => { const e1 = norm(cross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(ax, e1); return Array.from({ length: n }, (_, i) => { const a = ph + (i * 2 * Math.PI) / n; return add(c, add(scale(e1, r * Math.cos(a)), scale(e2, r * Math.sin(a)))); }); };
const rotAbout = (P, N, deg, p) => add(P, quatRotate(quatAxisAngle(N, deg * DEG), sub(p, P)));
const signedAngle = (v0, v1, N) => Math.atan2(dot(cross(v0, v1), N), dot(v0, v1)) / DEG;

// a plate lying on a quad facet [a,b,c,d] (a-b along u, a-d along v)
const facetPoint = ([a, b, c, d], u, v) => lerp(lerp(a, b, u), lerp(d, c, u), v);
const facetNormal = ([a, b, , d], outward) => { const n = norm(cross(sub(b, a), sub(d, a))); return dot(n, outward) < 0 ? scale(n, -1) : n; };
function facetPlate(name, b, q, outward, [u0, u1], [v0, v1], h, m, o = {}) {
  const n = facetNormal(q, outward), at = (u, v, d) => add(facetPoint(q, u, v), scale(n, d));
  const du = (u1 - u0) * (o.bevel ?? 0.04), dv = (v1 - v0) * (o.bevel ?? 0.04), s = o.sink ?? 0.006;
  hull(name, b, [at(u0, v0, -s), at(u1, v0, -s), at(u1, v1, -s), at(u0, v1, -s), at(u0 + du, v0 + dv, h), at(u1 - du, v0 + dv, h), at(u1 - du, v1 - dv, h), at(u0 + du, v1 - dv, h)], m);
}

// Solids that share a bone and a colour are unioned into one part, so hundreds of plates cost a handful of meshes.
const groups = new Map();
const addTo = (g, b, m, pts) => { const k = `${g}|${b}|${m}`, sd = g.match(/\.[LR]$/)?.[0] || '', base = `${g.replace(/\.[LR]$/, '')}_${m}`; if (!groups.has(k)) groups.set(k, { n: 0 }); const G = groups.get(k), first = base + sd, nm = G.n ? `${base}_p${G.n}${sd}` : first; hull(nm, b, pts, m); if (G.n) join(first, nm); G.n++; };
const rodPts = (a, b, r, n = 8) => { const ax = norm(sub(b, a)); return [...ring(a, ax, r, n), ...ring(b, ax, r, n)]; };
// a hinge fitting: a small arm from fixed structure out to the hinge line, with a short pin along the line
function hingeFit(g, bone, root, hp, dir, span, up, xf, th = 0.018) {
  const a = scale(dir, span / 2), u = scale(up, th), v = scale(up, th * 0.55);
  addTo(g, bone, 'gunmetal', [add(add(root, a), u), add(sub(root, a), u), sub(add(root, a), u), sub(sub(root, a), u), add(add(hp, a), v), add(sub(hp, a), v), sub(add(hp, a), v), sub(sub(hp, a), v)].map(xf));
  addTo(g, bone, 'steel', rodPts(sub(hp, scale(dir, span * 0.8)), add(hp, scale(dir, span * 0.8)), 0.012).map(xf));
}

// ---------- materials ----------
O('mat', 'settings', { maxTris: 400000 });
O('mat', 'add_material', { name: 'vt_armour', base: 'paint', rough: 0.6, metal: 0.05 });
O('mat', 'add_material', { name: 'vt_graphite', base: 'paint', rough: 0.55, metal: 0.25 });
O('mat', 'add_material', { name: 'vt_gunmetal', base: 'steel', rough: 0.48, metal: 0.75 });
O('mat', 'add_material', { name: 'vt_steel', base: 'brushed', rough: 0.32, metal: 0.92 });
O('mat', 'add_material', { name: 'vt_signal', base: 'paint', rough: 0.5, metal: 0.05 });
O('mat', 'add_material', { name: 'vt_rubber', base: 'rubber', rough: 0.92, metal: 0 });
O('mat', 'add_material', { name: 'vt_glow', base: 'glow', emissive: COL.glow, glow: 2.2 });
O('mat', 'add_material', { name: 'vt_dark', base: 'paint', rough: 0.85, metal: 0.1 });
O('mat', 'add_material', { name: 'vt_liner', base: 'paint', rough: 0.7, metal: 0.2 });
O('mat', 'add_material', { name: 'vt_glass', base: 'gloss', rough: 0.08, metal: 0.1, opacity: 0.26 });
O('mat', 'add_material', { name: 'vt_plume', base: 'glow', emissive: COL.plume, glow: 1.4, opacity: 0.2, density: 1 });

// ---------- skeleton: flight frame ----------
bone('root', null, [0, 0, 0], [0, 0.5, 0]);
bone('body_pitch', 'root', CG, add(CG, [0, 0, 0.5])); hinge('body_pitch', '-x', -12, 14);
bone('body_roll', 'body_pitch', CG, add(CG, [0, 0.5, 0])); hinge('body_roll', 'z', -12, 12);
bone('airframe', 'body_roll', CG, add(CG, [0, 0, 1]));

// ---------- fuselage: faceted stations ----------
//           z      yt    xt    yt1    xs    ys    xc    yc    xb    yb
const ST = [[7.6, 2.345, 0.012, 2.345, 0.02, 2.33, 0.035, 2.3, 0.012, 2.26],
  [6.9, 2.54, 0.1, 2.535, 0.25, 2.46, 0.38, 2.3, 0.13, 2.02],
  [5.8, 2.84, 0.24, 2.82, 0.56, 2.64, 0.9, 2.28, 0.4, 1.578],
  [5.6, 2.9, 0.26, 2.88, 0.62, 2.68, 1.02, 2.28, 0.47, 1.554],
  [4.4, 3.02, 0.36, 3.02, 0.98, 2.86, 1.68, 2.34, 0.66, 1.406],
  [3.3, 3.14, 0.52, 3.14, 1.62, 3.03, 2.42, 2.41, 0.88, 1.27],
  [2.4, 3.22, 0.72, 3.22, 1.98, 3.06, 2.62, 2.42, 1.0, 1.25],
  [0.6, 3.25, 0.8, 3.25, 2.02, 3.06, 2.66, 2.42, 1.0, 1.25],
  [-1.15, 3.25, 0.8, 3.25, 2.0, 3.0, 2.62, 2.42, 1.0, 1.25],
  [-2.75, 3.25, 0.8, 3.25, 2.0, 3.0, 2.62, 2.42, 1.0, 1.25],
  [-3.4, 3.2, 0.76, 3.2, 1.55, 2.96, 2.1, 2.46, 0.95, 1.45],
  [-4.15, 3.12, 0.74, 3.12, 1.16, 2.95, 1.38, 2.52, 0.88, 1.72],
  [-4.6, 3.08, 0.72, 3.08, 1.02, 2.94, 1.18, 2.54, 0.82, 1.84]];
const secRing = ([z, yt, xt, yt1, xs, ys, xc, yc, xb, yb]) => [[0, yt, z], [xt, yt1, z], [xs, ys, z], [xc, yc, z], [xb, yb, z], [0, yb, z], [-xb, yb, z], [-xc, yc, z], [-xs, ys, z], [-xt, yt1, z]];
const RINGS = ST.map(secRing);
hull('fuselage', 'airframe', [...RINGS[0], ...RINGS[1]], 'armour');
for (let i = 1; i < RINGS.length - 1; i++) { hull(`fus_t${i}`, 'airframe', [...RINGS[i], ...RINGS[i + 1]], 'armour'); join('fuselage', `fus_t${i}`); }
// facet i of segment k (ring vertex j to j+1)
const facet = (k, j) => { const a = RINGS[k], b = RINGS[k + 1], n = a.length; return [a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]]; };
const belly = (z) => 1.27 + (z - 3.3) * ((1.554 - 1.27) / 2.3);                 // the nose bay's flat belly plane
const lowerFacetY = (x) => 1.25 + ((x - 1.0) / 1.62) * 1.17;                    // main bay: outer facet, x 1.0 to 2.62

// ---------- wing ----------
const hf = (f) => { const P = [[0, 0], [0.12, 0.6], [0.4, 1], [0.7, 0.72], [1, 0]]; for (let i = 0; i < 4; i++) if (f <= P[i + 1][0]) return P[i][1] + ((f - P[i][0]) / (P[i + 1][0] - P[i][0])) * (P[i + 1][1] - P[i][1]); return 0; };
const wingUV = (s, f) => { const le = mix(LE0, LE1, s), te = mix(TE0, TE1, s); return mix(le, te, f); };
const wingPt = (s, f, side) => { const [u, v] = wingUV(s, f); return [WING.x + u, WING.y + side * (T_ROOT + (T_TIP - T_ROOT) * s) * hf(f), WING.z + v]; };
const FS = [0, 0.12, 0.4, 0.7, 1];
function wingPts(s0, s1, f0, f1, ht = null) {
  const fs = [f0, ...FS.filter((f) => f > f0 + 1e-6 && f < f1 - 1e-6), f1], out = [];
  for (const s of [s0, s1]) for (const f of fs) { const k = ht ? ht(f) : 1; for (const sd of [1, -1]) { const p = wingPt(s, f, sd); p[1] = WING.y + (p[1] - WING.y) * k; out.push(p); } }
  return out;
}
const S_FLAP = [0.22, 0.58], S_ELEVON = [0.605, 0.95], S_SLAT = [0.18, 0.8], F_SLAT = 0.115, F_MAIN0 = 0.125, F_MAIN1 = 0.7, F_CS = 0.712;
const uvWorld = ([u, v], sweep) => { const c = Math.cos(sweep * DEG), s = Math.sin(sweep * DEG); return [WING.x + u * c + v * s, WING.z - u * s + v * c]; };
const PYLON = [WING.x + PYLON_UV[0], WING.y, WING.z + PYLON_UV[1]];
const NAC = add(PYLON, NAC_OFF);
const axisHinge = (s0, s1, f, side = 0) => { const a = wingPt(s0, f, side), b = wingPt(s1, f, side); return { head: a, dir: norm(sub(b, a)), tail: b }; };

bone('wing.L', 'airframe', [WING.x, WING.y, WING.z], [WING.x + 1.5, WING.y, WING.z]);
bone('wing.R', 'airframe', [-WING.x, WING.y, WING.z], [-WING.x - 1.5, WING.y, WING.z]);
hinge('wing.L', 'y', SWEEP_MIN, SWEEP_MAX, { mirror: true });
const flapH = axisHinge(S_FLAP[0], S_FLAP[1], F_CS), elevH = axisHinge(S_ELEVON[0], S_ELEVON[1], F_CS), slatH = axisHinge(S_SLAT[0], S_SLAT[1], F_SLAT + 0.003, -0.5);
for (const [sd, s] of SIDES) {
  const w = `wing.${sd}`;
  bone(`flap.${sd}`, w, fx(s, flapH.head), fx(s, flapH.tail));
  bone(`elevon.${sd}`, w, fx(s, elevH.head), fx(s, elevH.tail));
  bone(`slat.${sd}`, w, fx(s, slatH.head), fx(s, slatH.tail));
  const P = (a) => fxs(s, a);
  hull(`wing_core.${sd}`, w, P(wingPts(0, 1, F_MAIN0, F_MAIN1)), 'armour');
  hull(`wing_w1.${sd}`, w, P(wingPts(0, S_SLAT[0] - 0.006, 0, F_MAIN0 + 0.01)), 'armour'); join(`wing_core.${sd}`, `wing_w1.${sd}`);
  hull(`wing_w2.${sd}`, w, P(wingPts(S_SLAT[1] + 0.006, 1, 0, F_MAIN0 + 0.01)), 'armour'); join(`wing_core.${sd}`, `wing_w2.${sd}`);
  hull(`wing_w3.${sd}`, w, P(wingPts(0, S_FLAP[0] - 0.006, F_MAIN1 - 0.01, 1)), 'armour'); join(`wing_core.${sd}`, `wing_w3.${sd}`);
  hull(`wing_w4.${sd}`, w, P(wingPts(S_FLAP[1] + 0.005, S_ELEVON[0] - 0.005, F_MAIN1 - 0.01, 1)), 'armour'); join(`wing_core.${sd}`, `wing_w4.${sd}`);
  hull(`wing_w5.${sd}`, w, P(wingPts(S_ELEVON[1] + 0.006, 1, F_MAIN1 - 0.01, 1)), 'armour'); join(`wing_core.${sd}`, `wing_w5.${sd}`);
  // root plate running in to the pivot, and the tip lug the pylon turns in
  const c = fx(s, [WING.x, WING.y, WING.z]), r0 = 0.5;
  hull(`wing_w6.${sd}`, w, P([...[wingPt(0, F_MAIN0, 1), wingPt(0, F_MAIN0, -1), wingPt(0, F_MAIN1, 1), wingPt(0, F_MAIN1, -1)], ...ring([WING.x, WING.y + 0.1, WING.z], [0, 1, 0], r0, 16), ...ring([WING.x, WING.y - 0.1, WING.z], [0, 1, 0], r0, 16)]), 'armour'); join(`wing_core.${sd}`, `wing_w6.${sd}`);
  cyl(`wing_h1.${sd}`, w, [c[0], WING.y - 0.3, c[2]], [c[0], WING.y + 0.3, c[2]], 0.155, 'gunmetal', { segments: 24 }); cut(`wing_core.${sd}`, `wing_h1.${sd}`);
  // tip bearing pod: the outer wing swells into a deep round housing that the pylon's two clevis plates close over
  const tc = fx(s, PYLON), Y = [0, 1, 0];
  hull(`wing_w7.${sd}`, w, P([wingPt(0.8, F_MAIN0, 1), wingPt(0.8, F_MAIN0, -1), wingPt(0.8, 0.4, 1), wingPt(0.8, 0.4, -1), wingPt(0.8, F_MAIN1, 1), wingPt(0.8, F_MAIN1, -1), ...ring(add(PYLON, [0, POD.h, 0]), Y, POD.r - 0.02, 20), ...ring(add(PYLON, [0, POD.h - 0.03, 0]), Y, POD.r, 20), ...ring(add(PYLON, [0, -POD.h + 0.03, 0]), Y, POD.r, 20), ...ring(add(PYLON, [0, -POD.h, 0]), Y, POD.r - 0.02, 20)]), 'armour'); join(`wing_core.${sd}`, `wing_w7.${sd}`);
  cyl(`wing_h2.${sd}`, w, [tc[0], WING.y - 0.3, tc[2]], [tc[0], WING.y + 0.3, tc[2]], POD.pin + 0.005, 'gunmetal', { segments: 24 }); cut(`wing_core.${sd}`, `wing_h2.${sd}`);
  // the curved rail the pylon's outrigger roller runs on: an arc about the tip pin, one segment per few degrees of sweep
  { const pt = (deg, r, y) => { const a = deg * DEG; return [WING.x + PYLON_UV[0] - r * Math.cos(a), WING.y + y, WING.z + PYLON_UV[1] - r * Math.sin(a)]; }, n = 10, A = SWEEP_MIN - 3, B = SWEEP_MAX + 3;
    for (let i = 0; i < n; i++) { const a0 = A + ((B - A) * i) / n, a1 = A + ((B - A) * (i + 1)) / n; addTo(`wrail.${sd}`, w, 'steel', [a0, a1].flatMap((d) => [pt(d, RAIL_R - 0.035, 0.05), pt(d, RAIL_R + 0.035, 0.05), pt(d, RAIL_R - 0.035, RAIL_TOP), pt(d, RAIL_R + 0.035, RAIL_TOP)]).map((q) => fx(s, q))); } }
  // moving surfaces
  const nose = (f) => (f < F_CS + 0.04 ? 0.26 : 1);
  hull(`flap_s.${sd}`, `flap.${sd}`, P(wingPts(S_FLAP[0], S_FLAP[1], F_CS - 0.004, 1, nose)), 'graphite');
  hull(`elevon_s.${sd}`, `elevon.${sd}`, P(wingPts(S_ELEVON[0], S_ELEVON[1], F_CS - 0.004, 1, nose)), 'graphite');
  hull(`slat_s.${sd}`, `slat.${sd}`, P(wingPts(S_SLAT[0], S_SLAT[1], 0, F_SLAT)), 'gunmetal');
  // hinge fittings: three per surface, wing box to hinge line
  const xf = (q) => fx(s, q), up = [0, 1, 0];
  for (const [[a, b], H] of [[S_FLAP, flapH], [S_ELEVON, elevH]]) for (const k of [0.16, 0.5, 0.84]) { const sp = a + (b - a) * k; hingeFit(`hfit.${sd}`, w, wingPt(sp, F_MAIN1 - 0.006, 0), wingPt(sp, F_CS, 0), H.dir, 0.07, up, xf); }
  for (const k of [0.1, 0.37, 0.63, 0.9]) { const sp = S_SLAT[0] + (S_SLAT[1] - S_SLAT[0]) * k; hingeFit(`hfit.${sd}`, w, wingPt(sp, F_MAIN0 + 0.012, -0.4), wingPt(sp, F_SLAT + 0.003, -0.5), slatH.dir, 0.06, up, xf, 0.012); }
}
hinge('flap.L', scale(flapH.dir, -1), -2, 42, { mirror: true });
hinge('elevon.L', scale(elevH.dir, -1), -28, 28, { mirror: true });
hinge('slat.L', slatH.dir, -1, 28, { mirror: true });

// ---------- pylon + nacelle ----------
const NACZ = (z) => NAC[2] + z;
const NAC_ST = [[2.1, 0.5], [2.02, 0.59], [1.25, 0.64], [-0.35, 0.66], [-1.45, 0.56], [-1.98, 0.47], [-2.12, 0.44]];
const NAC_N = 12, nacRing = (i, s = 1) => { const [z, r] = NAC_ST[i], R = r / Math.cos(Math.PI / NAC_N); return Array.from({ length: NAC_N }, (_, k) => { const a = ((k + 0.5) * 2 * Math.PI) / NAC_N; return [s * (NAC[0] + R * Math.cos(a)), NAC[1] + R * Math.sin(a), NACZ(z)]; }); };
const BORE = [[0, 0.385], [0.55, 0.42], [1.3, 0.46], [3.3, 0.47], [3.95, 0.46], [4.1, 0.47], [4.22, 0.52], [4.26, 0.56]];  // [from the tail end, radius]
const FAN_Z = 1.35, FAN_R = 0.455, HUB_R = 0.16, BLADES = 16;
for (const [sd, s] of SIDES) {
  const w = `wing.${sd}`, py = `pylon.${sd}`, nb = `nacelle.${sd}`, X = (p) => fx(s, p);
  const P0 = X(PYLON), C = X(NAC);
  bone(py, w, P0, add(P0, [0, 0.4, 0]));
  bone(nb, py, C, add(C, [0, 0, 1]));
  bone(`fan.${sd}`, nb, [C[0], C[1], NACZ(FAN_Z)], [C[0], C[1], NACZ(FAN_Z) + 0.5]);
  bone(`plume.${sd}`, nb, [C[0], C[1], NACZ(-1.6)], [C[0], C[1], NACZ(-2.1)]);
  // cowl: 12 flats
  hull(`cowl.${sd}`, nb, [...nacRing(0, s), ...nacRing(1, s)], 'armour');
  for (let i = 1; i < NAC_ST.length - 1; i++) { hull(`cowl_t${i}.${sd}`, nb, [...nacRing(i, s), ...nacRing(i + 1, s)], i === NAC_ST.length - 2 ? 'gunmetal' : 'armour'); join(`cowl.${sd}`, `cowl_t${i}.${sd}`); }
  rev(`cowl_b.${sd}`, nb, [C[0], C[1], NACZ(-NAC_A - 0.02)], [C[0], C[1], NACZ(NAC_F + 0.05)], [[0, 0], ...BORE.map(([h, r]) => [r, h + 0.0]), [0.6, 4.3], [0, 4.3]], 'dark', { segments: 40 }); cut(`cowl.${sd}`, `cowl_b.${sd}`);
  // intake lip, duct liner, stators, centre body, exhaust glow ring
  rev(`lip.${sd}`, nb, [C[0], C[1], NACZ(1.72)], [C[0], C[1], NACZ(2.16)], [[0.468, 0], [0.495, 0], [0.505, 0.2], [0.545, 0.34], [0.585, 0.385], [0.56, 0.42], [0.53, 0.42], [0.5, 0.38], [0.475, 0.26]], 'steel', { segments: 40 });
  rev(`duct.${sd}`, nb, [C[0], C[1], NACZ(0.3)], [C[0], C[1], NACZ(1.72)], [[0.455, 0], [0.47, 0], [0.47, 1.42], [0.468, 1.42]], 'graphite', { segments: 36 });
  rev(`core.${sd}`, nb, [C[0], C[1], NACZ(-2.04)], [C[0], C[1], NACZ(1.15)], [[0, 0], [0.05, 0.03], [0.15, 0.55], [0.205, 1.2], [0.22, 2.2], [0.17, 3.05], [0.05, 3.19], [0, 3.19]], 'gunmetal', { segments: 20 });
  const stator = [[0.14, 0.0, 0.03], [0.475, 0.0, 0.03], [0.14, 0.0, -0.03], [0.475, 0.0, -0.03]];
  hull(`stator.${sd}`, nb, stator.flatMap(([r, , t]) => [[C[0] + t * 0.3, C[1] + r, NACZ(0.92)], [C[0] - t * 0.3 + t, C[1] + r, NACZ(1.08)]]), 'gunmetal', { pattern: { count: 9, axis: 'z', center: C } });
  rev(`exh.${sd}`, nb, [C[0], C[1], NACZ(-2.0)], [C[0], C[1], NACZ(-1.86)], [[0.385, 0], [0.4, 0], [0.42, 0.14], [0.405, 0.14]], 'glow', { segments: 32 });
  // fan: blades with twist, hub and spinner, one cyan index mark so the spin reads
  const bl = (r, tw, ch, off) => { const a = tw * DEG, dx = (ch / 2) * Math.cos(a), dz = (ch / 2) * Math.sin(a), y = C[1] + r, zz = NACZ(FAN_Z) + off; return [[C[0] - dx * s, y, zz - dz], [C[0] + dx * s, y, zz + dz]]; };
  const blade = [...bl(HUB_R - 0.02, 52, 0.17, 0), ...bl(FAN_R * 0.62, 34, 0.15, 0), ...bl(FAN_R, 18, 0.1, 0)];
  hull(`blade_a.${sd}`, `fan.${sd}`, [...bl(HUB_R - 0.02, 52, 0.17, 0), ...bl(FAN_R * 0.62, 34, 0.15, 0), ...bl(HUB_R - 0.02, 52, 0.17, 0).map((p) => add(p, [0, 0, 0.012])), ...bl(FAN_R * 0.62, 34, 0.15, 0).map((p) => add(p, [0, 0, 0.012]))], 'steel', { pattern: { count: BLADES, axis: 'z', center: C } });
  hull(`blade_b.${sd}`, `fan.${sd}`, [...bl(FAN_R * 0.6, 35, 0.15, 0), ...bl(FAN_R, 18, 0.1, 0), ...bl(FAN_R * 0.6, 35, 0.15, 0).map((p) => add(p, [0, 0, 0.01])), ...bl(FAN_R, 18, 0.1, 0).map((p) => add(p, [0, 0, 0.01]))], 'steel', { pattern: { count: BLADES, axis: 'z', center: C } });
  void blade;
  rev(`hub.${sd}`, `fan.${sd}`, [C[0], C[1], NACZ(FAN_Z - 0.16)], [C[0], C[1], NACZ(FAN_Z + 0.42)], [[0, 0], [0.17, 0], [0.175, 0.16], [0.13, 0.32], [0.05, 0.5], [0, 0.56]], 'graphite', { segments: 24 });
  cyl(`fan_shaft.${sd}`, `fan.${sd}`, [C[0], C[1], NACZ(1.08)], [C[0], C[1], NACZ(FAN_Z - 0.1)], 0.07, 'steel', { segments: 16 }); // shaft into the centre body
  hull(`hub_mark.${sd}`, `fan.${sd}`, [[C[0] - 0.012, C[1] + 0.03, NACZ(FAN_Z + 0.41)], [C[0] + 0.012, C[1] + 0.03, NACZ(FAN_Z + 0.41)], [C[0] - 0.02, C[1] + 0.145, NACZ(FAN_Z + 0.2)], [C[0] + 0.02, C[1] + 0.145, NACZ(FAN_Z + 0.2)], [C[0] - 0.012, C[1] + 0.03, NACZ(FAN_Z + 0.39)], [C[0] + 0.012, C[1] + 0.03, NACZ(FAN_Z + 0.39)], [C[0] - 0.02, C[1] + 0.125, NACZ(FAN_Z + 0.2)], [C[0] + 0.02, C[1] + 0.125, NACZ(FAN_Z + 0.2)]], 'signal');
  // plume: an annulus parked inside the bore, slides out with thrust
  rev(`plume_s.${sd}`, `plume.${sd}`, [C[0], C[1], NACZ(-0.95)], [C[0], C[1], NACZ(-2.08)], [[0.23, 0], [0.37, 0], [0.36, 0.5], [0.24, 1.0], [0.08, 1.13], [0.06, 1.13], [0.17, 0.9]], 'plume', { segments: 24 });
  // pylon: a through pin in double shear, two clevis plates closing over the tip pod, and a deep thrust beam running forward to the trunnion
  const bx = (k) => P0[0] + s * k, zp = P0[2], zc = C[2], Yax = [0, 1, 0], y0 = P0[1];
  cyl(`pyl_pin.${sd}`, py, [P0[0], y0 - POD.h - 0.075, zp], [P0[0], y0 + POD.h + 0.075, zp], POD.pin, 'steel', { segments: 24 });
  for (const v of [1, -1]) {
    const y1 = y0 + v * (POD.h + 0.012), y2 = y0 + v * (POD.h + 0.062);
    hull(`pyl_cl${v > 0 ? 'u' : 'd'}.${sd}`, py, [...ring([P0[0], y1, zp], Yax, POD.r - 0.01, 20), ...ring([P0[0], y2, zp], Yax, POD.r - 0.035, 20), ...boxPts(bx(BEAM[0]), bx(BEAM[1]), y1, y2, zp - 0.3, zp + 0.8)], 'graphite');
    cyl(`pyl_cap${v > 0 ? 'u' : 'd'}.${sd}`, py, [P0[0], y0 + v * (POD.h + 0.06), zp], [P0[0], y0 + v * (POD.h + 0.09), zp], POD.pin + 0.045, 'gunmetal', { segments: 16 });
  }
  const bm = (x) => [[zp - 0.32, 0.22], [zp - 0.32, -0.22], [zc + 0.3, 0.24], [zc + 0.3, -0.34], [zc + 1.0, -0.5], [zc + 1.74, -0.76], [zc + 1.78, -0.64]].map(([z, y]) => [x, y0 + y, z]);
  hull(`pyl_beam.${sd}`, py, [...bm(bx(BEAM[0])), ...bm(bx(BEAM[1]))], 'armour');
  // second bearing: an outrigger arm from the upper plate to a roller on the wing's curved rail, so the tip joint is held at two radii
  hull(`pyl_arm.${sd}`, py, [...boxPts(bx(-0.1), bx(-0.2), y0 + POD.h + 0.02, y0 + POD.h + 0.062, zp - 0.11, zp + 0.11), ...boxPts(bx(-RAIL_R + 0.03), bx(-RAIL_R - 0.03), y0 + RAIL_TOP + 0.04, y0 + POD.h + 0.062, zp - 0.04, zp + 0.04)], 'graphite');
  cyl(`pyl_roll.${sd}`, py, [bx(-RAIL_R - 0.05), y0 + RAIL_TOP + 0.03, zp], [bx(-RAIL_R + 0.05), y0 + RAIL_TOP + 0.03, zp], 0.029, 'steel', { segments: 14 });
  const hL = 0.145; rev(`pyl_house.${sd}`, py, [bx(0.385), C[1], zc], [bx(0.53), C[1], zc], [[0.106, 0], [0.19, 0], [0.19, hL], [0.106, hL]], 'gunmetal', { segments: 20 });
  hull(`pyl_seam.${sd}`, py, boxPts(bx(BEAM[1] - 0.005), bx(BEAM[1] + 0.006), y0 + 0.05, y0 + 0.09, zc - 0.85, zc - 0.16), 'glow');
  // trunnion and ram horn on the nacelle
  cyl(`trunnion.${sd}`, nb, [C[0] - s * 0.6, C[1], zc], [C[0] - s * 0.795, C[1], zc], 0.1, 'steel');
  const hornP = [C[0] - s * 0.72, C[1] - 0.495, zc - 0.495];
  hull(`horn.${sd}`, nb, [[C[0] - s * 0.42, C[1] - 0.42, zc - 0.62], [C[0] - s * 0.42, C[1] - 0.56, zc - 0.4], [C[0] - s * 0.42, C[1] - 0.42, zc - 0.36], [C[0] - s * 0.6, C[1] - 0.42, zc - 0.62], [C[0] - s * 0.6, C[1] - 0.6, zc - 0.4], [C[0] - s * 0.6, C[1] - 0.42, zc - 0.36], [C[0] - s * 0.668, C[1] - 0.46, zc - 0.54], [C[0] - s * 0.668, C[1] - 0.53, zc - 0.45]], 'gunmetal');
  const anchorP = [C[0] - s * 0.72, C[1] - 0.72, zc + 1.7];
  hull(`anchor.${sd}`, py, boxPts(bx(BEAM[1] - 0.01), C[0] - s * 0.776, anchorP[1] - 0.06, anchorP[1] + 0.06, anchorP[2] - 0.08, anchorP[2] + 0.08), 'gunmetal');
  O('cons', 'add_piston', { name: `tilt_ram.${sd}`, from: r5(anchorP), fromBone: py, to: r5(hornP), toBone: nb, radius: 0.045, rodRadius: 0.026, cylLength: 0.53, rodLength: 0.53, color: COL.gunmetal, rodColor: COL.steel });
  // strobe on the outer beam
}
hinge('pylon.L', 'y', -SWEEP_MAX - 1, -SWEEP_MIN + 1, { follow: { bone: 'wing.L', ratio: -1 }, mirror: true });
hinge('nacelle.L', '-x', -3, TILT_MAX, { mirror: true });
hinge('fan.L', 'z', null, null, { mirror: true });
slide('plume.L', '-z', 0, PLUME_OUT + 0.02, { mirror: true });

// wing pivot: a fixed pin through the shoulder. A sleeve on the wing turns round it, comes up through the skin and carries a crank; a ram on the deck drives the crank
{
  const thM = ((SWEEP_MIN + SWEEP_MAX) / 2) * DEG, Yax = [0, 1, 0], X = WING.x, Z = WING.z, Cp = [X - CRANK.r * Math.cos(thM), CRANK.y, Z - CRANK.r * Math.sin(thM)], An = [X - CRANK.r, CRANK.y, Z - 1.25];
  for (const [sd, s] of SIDES) {
    const w = `wing.${sd}`, px = s * X;
    cyl(`wing_pin.${sd}`, 'airframe', [px, WING.y - SLOT_HALF - 0.04, Z], [px, 3.325, Z], 0.15, 'steel', { segments: 24 });
    cyl(`pv_top.${sd}`, 'airframe', [px, 3.28, Z], [px, 3.325, Z], 0.2, 'gunmetal', { segments: 20 });
    cyl(`pv_hole.${sd}`, 'airframe', [px, 2.9, Z], [px, 3.45, Z], 0.222, 'dark', { segments: 24 }); cut('fuselage', `pv_hole.${sd}`);
    rev(`pv_cap.${sd}`, 'airframe', [px, 2.99, Z], [px, 3.125, Z], [[0.23, 0], [0.37, 0], [0.37, 0.1], [0.33, 0.135], [0.23, 0.135]], 'graphite', { segments: 24 });
    rev(`wing_sl.${sd}`, w, [px, 2.84, Z], [px, 3.275, Z], [[0.14, 0], [0.205, 0], [0.205, 0.435], [0.14, 0.435]], 'gunmetal', { segments: 24 });
    hull(`wing_crank.${sd}`, w, fxs(s, [...ring([X, 3.175, Z], Yax, 0.2, 16), ...ring([X, 3.216, Z], Yax, 0.2, 16), ...ring([Cp[0], 3.175, Cp[2]], Yax, 0.065, 10), ...ring([Cp[0], 3.216, Cp[2]], Yax, 0.065, 10)]), 'gunmetal'); join(`wing_sl.${sd}`, `wing_crank.${sd}`);
    cyl(`wing_h3.${sd}`, w, [px, 2.8, Z], [px, 3.34, Z], 0.153, 'dark', { segments: 24 }); cut(`wing_sl.${sd}`, `wing_h3.${sd}`);
    hull(`swp_anc.${sd}`, 'airframe', fxs(s, boxPts(An[0] - 0.08, An[0] + 0.08, 3.06, CRANK.y - 0.06, An[2] - 0.11, An[2] + 0.11)), 'graphite');
    O('cons', 'add_piston', { name: `swp_ram.${sd}`, from: r5(fx(s, An)), fromBone: 'airframe', to: r5(fx(s, Cp)), toBone: w, radius: 0.05, rodRadius: 0.03, cylLength: 0.86, rodLength: 0.86, color: COL.gunmetal, rodColor: COL.steel });
  }
}

// ---------- slots, bays and the cockpit are cut out of the fuselage ----------
for (const [sd, s] of SIDES) {
  // wing slot: the wing's root area in every position it can take
  const outline = [LE0, wingUV(0.55, 0), wingUV(0.55, 1), TE0, [-0.56, -0.5], [-0.56, 0.5]];
  for (let k = 0; k <= 14; k++) {
    const sw = SWEEP_MIN - 1 + ((SWEEP_MAX - SWEEP_MIN + 2) * k) / 14, pts = [];
    for (const uv of outline) { const [x, z] = uvWorld([uv[0] + (uv[0] > 0.2 ? 0 : 0), uv[1] + Math.sign(uv[1]) * 0.05], sw); for (const y of [WING.y - SLOT_HALF, WING.y + SLOT_HALF]) pts.push([s * x, y, z]); }
    hull(`slot${k}.${sd}`, 'airframe', pts, 'dark');
    if (k) join(`slot0.${sd}`, `slot${k}.${sd}`);
  }
  cut('fuselage', `slot0.${sd}`);
}

// ---------- cockpit ----------
const TUB = { x: 0.42, y0: 2.34, z0: 3.2, z1: 5.25 };
hull('tub_cut', 'airframe', [...boxPts(-TUB.x, TUB.x, TUB.y0, 3.5, TUB.z0, TUB.z1 - 0.3), ...boxPts(-0.24, 0.24, TUB.y0 + 0.12, 3.5, TUB.z1, TUB.z1 + 0.15)], 'dark'); cut('fuselage', 'tub_cut');
hull('tub_floor', 'airframe', boxPts(-TUB.x + 0.01, TUB.x - 0.01, TUB.y0 - 0.002, TUB.y0 + 0.03, TUB.z0 + 0.01, TUB.z1 - 0.32), 'liner');
hull('tub_wall.L', 'airframe', boxPts(TUB.x - 0.025, TUB.x, TUB.y0, 2.86, TUB.z0 + 0.02, TUB.z1 - 0.32), 'liner');
hull('tub_wall.R', 'airframe', boxPts(-TUB.x, -TUB.x + 0.025, TUB.y0, 2.86, TUB.z0 + 0.02, TUB.z1 - 0.32), 'liner');
// seat on a pedestal and rails, pilot with neck and shaped helmet, console on a pedestal with three bezelled displays, HUD on posts
hull('seat_pan', 'airframe', boxPts(-0.23, 0.23, 2.46, 2.56, 3.82, 4.32), 'graphite');
hull('seat_ped', 'airframe', boxPts(-0.13, 0.13, 2.36, 2.48, 3.88, 4.26), 'gunmetal');
hull('seat_back', 'airframe', [[-0.23, 2.5, 3.72], [0.23, 2.5, 3.72], [-0.23, 2.56, 3.86], [0.23, 2.56, 3.86], [-0.19, 3.28, 3.5], [0.19, 3.28, 3.5], [-0.19, 3.28, 3.58], [0.19, 3.28, 3.58]], 'graphite');
hull('seat_rail.L', 'airframe', boxPts(0.25, 0.3, 2.36, 3.26, 3.42, 3.5), 'gunmetal'); hull('seat_rail.R', 'airframe', boxPts(-0.3, -0.25, 2.36, 3.26, 3.42, 3.5), 'gunmetal');
hull('seat_brace', 'airframe', boxPts(-0.3, 0.3, 3.02, 3.08, 3.44, 3.62), 'gunmetal');
hull('seat_head', 'airframe', [[-0.12, 3.12, 3.62], [0.12, 3.12, 3.62], [-0.12, 3.3, 3.54], [0.12, 3.3, 3.54], [-0.12, 3.12, 3.68], [0.12, 3.12, 3.68], [-0.12, 3.3, 3.6], [0.12, 3.3, 3.6]], 'signal');
hull('pilot_torso', 'airframe', [[-0.19, 2.56, 3.86], [0.19, 2.56, 3.86], [-0.17, 2.56, 4.1], [0.17, 2.56, 4.1], [-0.21, 3.0, 3.72], [0.21, 3.0, 3.72], [-0.13, 3.02, 3.92], [0.13, 3.02, 3.92]], 'gunmetal');
hull('pilot_legs', 'airframe', [[-0.17, 2.56, 4.0], [0.17, 2.56, 4.0], [-0.17, 2.68, 4.05], [0.17, 2.68, 4.05], [-0.15, 2.4, 4.72], [0.15, 2.4, 4.72], [-0.15, 2.52, 4.72], [0.15, 2.52, 4.72]], 'graphite');
cyl('pilot_neck', 'airframe', [0, 2.99, 3.82], [0, 3.1, 3.84], 0.058, 'graphite', { segments: 10 });
{ const Yax = [0, 1, 0], c = (y) => [0, y, 3.84]; hull('helmet', 'airframe', [...ring(c(3.075), Yax, 0.09, 14), ...ring(c(3.12), Yax, 0.125, 14), ...ring(c(3.195), Yax, 0.128, 14), ...ring(c(3.25), Yax, 0.1, 14), ...ring(c(3.285), Yax, 0.05, 10)], 'armour'); }
hull('helmet_crest', 'airframe', [[-0.012, 3.27, 3.74], [0.012, 3.27, 3.74], [-0.012, 3.298, 3.8], [0.012, 3.298, 3.8], [-0.012, 3.298, 3.88], [0.012, 3.298, 3.88], [-0.012, 3.26, 3.95], [0.012, 3.26, 3.95]], 'signal');
hull('helmet_mask', 'airframe', [[-0.06, 3.06, 3.94], [0.06, 3.06, 3.94], [-0.075, 3.125, 3.93], [0.075, 3.125, 3.93], [-0.03, 3.07, 3.995], [0.03, 3.07, 3.995], [-0.04, 3.115, 3.99], [0.04, 3.115, 3.99]], 'graphite');
hull('visor', 'airframe', [[-0.09, 3.14, 3.945], [0.09, 3.14, 3.945], [-0.09, 3.225, 3.945], [0.09, 3.225, 3.945], [-0.07, 3.15, 3.978], [0.07, 3.15, 3.978], [-0.07, 3.215, 3.973], [0.07, 3.215, 3.973]], 'glow');
hull('console', 'airframe', [[-0.34, 2.62, 4.72], [0.34, 2.62, 4.72], [-0.34, 2.9, 4.62], [0.34, 2.9, 4.62], [-0.34, 2.62, 4.98], [0.34, 2.62, 4.98], [-0.34, 2.96, 4.88], [0.34, 2.96, 4.88]], 'graphite');
hull('con_ped', 'airframe', boxPts(-0.1, 0.1, 2.36, 2.66, 4.76, 4.94), 'gunmetal');
{ const d = norm([0, 0.28, -0.1]), n = norm([0, -0.1, -0.28]), P = (x, t, h) => add(add([x, 2.62 + 0.28 * t, 4.72 - 0.1 * t], scale(d, 0)), scale(n, h));
  for (const xc of [-0.21, 0, 0.21]) { const w = 0.092, q = (dw, t0, t1, h0, h1) => [[-1, t0], [1, t0], [-1, t1], [1, t1]].flatMap(([a, t]) => [P(xc + a * (w + dw), t, h0), P(xc + a * (w + dw), t, h1)]); addTo('bezel', 'airframe', 'gunmetal', q(0.012, 0.14, 0.92, -0.004, 0.012)); addTo('scr', 'airframe', 'glow', q(0, 0.2, 0.86, 0.008, 0.016)); } }
hull('hud', 'airframe', [[-0.12, 2.98, 4.72], [0.12, 2.98, 4.72], [-0.12, 3.12, 4.66], [0.12, 3.12, 4.66], [-0.12, 2.98, 4.73], [0.12, 2.98, 4.73], [-0.12, 3.12, 4.67], [0.12, 3.12, 4.67]], 'glow');
for (const [sd, s] of SIDES) {
  hull(`side_con.${sd}`, 'airframe', boxPts(s > 0 ? 0.26 : -0.397, s > 0 ? 0.397 : -0.26, 2.36, 2.72, 3.75, 4.55), 'gunmetal');
  hull(`con_arm.${sd}`, 'airframe', fxs(s, boxPts(0.33, 0.4, 2.66, 2.76, 4.72, 4.9)), 'gunmetal');
  hull(`hud_post.${sd}`, 'airframe', fxs(s, boxPts(0.085, 0.105, 2.9, 3.02, 4.69, 4.725)), 'gunmetal');
}
hull('throttle', 'airframe', boxPts(0.3, 0.34, 2.72, 2.8, 4.18, 4.28), 'signal');
cyl('stick', 'airframe', [0, 2.42, 4.46], [0, 2.74, 4.38], 0.016, 'steel', { segments: 8 });
hull('stick_grip', 'airframe', boxPts(-0.022, 0.022, 2.72, 2.8, 4.35, 4.41), 'graphite');

// canopy: one hull, a shell of glass, framed
const CAN = [[5.62, 0.16, 2.86, 2.9], [4.95, 0.42, 2.92, 3.42], [4.2, 0.5, 2.98, 3.66], [3.45, 0.47, 3.08, 3.56], [3.0, 0.24, 3.2, 3.32]];   // z, half width, sill y, ridge y
const canPts = (k = 0) => CAN.slice(0, 5).flatMap(([z, w, y0, y1]) => [[w - k, y0 + k * 0.4, z], [-(w - k), y0 + k * 0.4, z], [(w - k) * 0.62, y0 + (y1 - y0) * 0.78 - k * 0.4, z], [-(w - k) * 0.62, y0 + (y1 - y0) * 0.78 - k * 0.4, z], [0, y1 - k, z]]);
bone('canopy', 'airframe', CANOPY_HINGE, add(CANOPY_HINGE, [0, 0, 0.8]));
hinge('canopy', '-x', 0, CANOPY_OPEN + 4);
hull('glass', 'canopy', canPts(), 'glass'); hull('glass_in', 'canopy', [...canPts(0.035), ...canPts(0.035).map((p) => [p[0], p[1] - 0.6, p[2]])], 'dark'); cut('glass', 'glass_in');
hull('can_cut', 'airframe', [...canPts(-0.022), ...canPts(-0.022).map((p) => [p[0], p[1] - 0.14, p[2]])], 'dark');
{ const at = (d) => canPts(-0.08).map((p) => rotAbout(CANOPY_HINGE, [-1, 0, 0], d, p)), st = [0, 2, 4, 6, 9, 12, 16, 20, 25, 31, 38]; st.slice(1).forEach((deg, i) => { hull(`can_cut${i}`, 'airframe', [...at(st[i]), ...at(deg)], 'dark'); join('can_cut', `can_cut${i}`); }); }
cut('fuselage', 'can_cut');
const CA = (i, side) => { const [z, w, y0] = CAN[i]; return [side * w, y0, z]; };
for (const [sd, s] of SIDES) for (let i = 0; i < 4; i++) { const a = CA(i, s), b = CA(i + 1, s); hull(`can_sill${i}.${sd}`, 'canopy', [add(a, [s * 0.015, -0.03, 0]), add(a, [-s * 0.05, -0.03, 0]), add(a, [s * 0.012, 0.03, 0]), add(a, [-s * 0.05, 0.03, 0]), add(b, [s * 0.015, -0.03, 0]), add(b, [-s * 0.05, -0.03, 0]), add(b, [s * 0.012, 0.03, 0]), add(b, [-s * 0.05, 0.03, 0])], 'graphite'); }
const archAt = (i) => { const [z, w, y0, y1] = CAN[i], t = 0.03; return [[w, y0, z], [w * 0.62, y0 + (y1 - y0) * 0.78, z], [0, y1, z], [-w * 0.62, y0 + (y1 - y0) * 0.78, z], [-w, y0, z]].map((p) => [p, t]); };
CAN.push(mix(CAN[2], CAN[3], 0.44));   // an extra frame at the ram ears (index 5, not part of the glass outline below)
for (const i of [1, 3, 5]) { const a = archAt(i); for (let k = 0; k < 4; k++) { const [p] = a[k], [q] = a[k + 1], c = [0, (CAN[i][2] + CAN[i][3]) / 2 - 0.25, CAN[i][0]], up = (v) => add(v, scale(norm(sub(v, c)), 0.012)); hull(`arch${i}_${k}`, 'canopy', [add(up(p), [0, 0, 0.022]), add(up(p), [0, 0, -0.022]), add(p, [0, -0.03, 0.022]), add(p, [0, -0.03, -0.022]), add(up(q), [0, 0, 0.022]), add(up(q), [0, 0, -0.022]), add(q, [0, -0.03, 0.022]), add(q, [0, -0.03, -0.022])], 'graphite'); } }
for (const [sd, s] of SIDES) {
  cyl(`can_knuckle.${sd}`, 'canopy', [s * 0.12, CANOPY_HINGE[1], CANOPY_HINGE[2]], [s * 0.2, CANOPY_HINGE[1], CANOPY_HINGE[2]], 0.04, 'gunmetal');
  hull(`can_lug.${sd}`, 'airframe', boxPts(s > 0 ? 0.05 : -0.115, s > 0 ? 0.115 : -0.05, 3.14, 3.22, 2.86, 2.98), 'gunmetal');
  const pin = [s * 0.34, 3.08, 3.78], base = [s * 0.34, 2.82, 3.3];
  // ear on a gusset out to the canopy sill and frame; clevis on the cockpit wall at the ram's base
  hull(`can_ear.${sd}`, 'canopy', fxs(s, boxPts(0.3, 0.385, 3.105, 3.16, 3.72, 3.84)), 'gunmetal');
  hull(`can_gus.${sd}`, 'canopy', fxs(s, [...boxPts(0.372, 0.385, 3.105, 3.16, 3.72, 3.84), ...boxPts(0.43, 0.455, 3.0, 3.07, 3.72, 3.84)]), 'gunmetal'); join(`can_ear.${sd}`, `can_gus.${sd}`);
  hull(`can_base.${sd}`, 'airframe', fxs(s, boxPts(0.372, 0.405, 2.78, 2.86, 3.26, 3.34)), 'gunmetal');
  O('cons', 'add_piston', { name: `can_ram.${sd}`, from: base, fromBone: 'airframe', to: pin, toBone: 'canopy', radius: 0.025, rodRadius: 0.014, cylLength: 0.95, rodLength: 0.95, color: COL.gunmetal, rodColor: COL.steel });
}

// ---------- swivel nozzle: three bearings, every face a true circle ----------
const SW0 = [0, DUCT_Y, SW_Z0], SW1 = [0, DUCT_Y, SW_Z1], SW2 = [0, DUCT_Y, SW_Z2];
bone('sw1', 'airframe', SW0, add(SW0, [0, 0, -0.4])); hinge('sw1', U_AFT, -3, 95);
bone('sw2', 'sw1', SW1, add(SW1, scale(A2, 0.4))); hinge('sw2', A2, -181, 3, { interlock: { sw1: 90, sw3: 0, 'tdoor.L': TAIL_DOOR_OPEN, 'tdoor.R': TAIL_DOOR_OPEN } });
bone('sw3', 'sw2', SW2, add(SW2, [0, 0, -0.5])); hinge('sw3', U_AFT, -200, 200);
bone('plume_t', 'sw3', add(SW2, [0, 0, -0.3]), add(SW2, [0, 0, -0.8])); slide('plume_t', '-z', 0, PLUME_OUT + 0.02);
const duct = (R, n = 32) => ({ a: ring(SW0, U_AFT, R, n), b: ring(SW1, A2, R, n), c: ring(SW2, U_AFT, R, n) });
{
  const o = duct(DUCT_R), i = duct(DUCT_BORE);
  const ext = (r, ax, d) => r.map((p) => add(p, scale(ax, d)));
  hull('sw1_s', 'sw1', [...o.a, ...o.b], 'gunmetal'); hull('sw1_b', 'sw1', [...ext(i.a, U_AFT, -0.05), ...ext(i.b, A2, 0.05)], 'dark'); cut('sw1_s', 'sw1_b');
  hull('sw2_s', 'sw2', [...o.b, ...o.c], 'armour'); hull('sw2_b', 'sw2', [...ext(i.b, A2, -0.05), ...ext(i.c, U_AFT, 0.05)], 'dark'); cut('sw2_s', 'sw2_b');
  const race = (name, b, c, ax, m, h = 0.05, ro = DUCT_R + 0.035) => rev(name, b, add(c, scale(ax, -h)), add(c, scale(ax, h)), [[DUCT_BORE + 0.02, 0], [ro, 0], [ro, 2 * h], [DUCT_BORE + 0.02, 2 * h]], m, { segments: 36 });
  race('race_0f', 'airframe', add(SW0, [0, 0, 0.055]), U_AFT, 'steel', 0.05);
  race('race_1a', 'sw1', add(SW1, scale(A2, -0.026)), A2, 'steel', 0.024);
  race('race_1b', 'sw2', add(SW1, scale(A2, 0.026)), A2, 'steel', 0.024);
  race('race_2a', 'sw2', add(SW2, scale(U_AFT, -0.026)), U_AFT, 'steel', 0.024);
  race('race_2b', 'sw3', add(SW2, scale(U_AFT, 0.026)), U_AFT, 'steel', 0.024);
  const L_N = SW_Z2 - SW_EXIT;
  rev('noz_s', 'sw3', SW2, [0, DUCT_Y, SW_EXIT], [[DUCT_BORE, 0.05], [DUCT_R - 0.01, 0.05], [DUCT_R - 0.02, 0.32], [0.5, 0.62], [0.455, L_N], [0.42, L_N], [0.4, 0.6], [DUCT_BORE - 0.02, 0.3]], 'gunmetal', { segments: 16 });
  rev('noz_g', 'sw3', add(SW2, [0, 0, -0.62]), add(SW2, [0, 0, -0.76]), [[0.385, 0], [0.42, 0], [0.405, 0.14], [0.385, 0.14]], 'glow', { segments: 28 });
  rev('noz_cone', 'sw3', add(SW2, [0, 0, 0.35]), add(SW2, [0, 0, -0.72]), [[0, 0], [0.13, 0.02], [0.17, 0.45], [0.13, 0.85], [0.03, 1.07], [0, 1.07]], 'graphite', { segments: 16 });
  hull('noz_strut', 'sw3', [[-0.02, DUCT_Y, SW_Z2 - 0.22], [0.02, DUCT_Y, SW_Z2 - 0.22], [-0.02, DUCT_Y + 0.46, SW_Z2 - 0.18], [0.02, DUCT_Y + 0.46, SW_Z2 - 0.18], [-0.02, DUCT_Y, SW_Z2 - 0.1], [0.02, DUCT_Y, SW_Z2 - 0.1], [-0.02, DUCT_Y + 0.46, SW_Z2 - 0.1], [0.02, DUCT_Y + 0.46, SW_Z2 - 0.1]], 'gunmetal', { pattern: { count: 4, axis: 'z', center: SW2 } });
  rev('plume_ts', 'plume_t', add(SW2, [0, 0, -0.24]), add(SW2, [0, 0, -1.0]), [[0.2, 0], [0.37, 0], [0.34, 0.32], [0.22, 0.62], [0.08, 0.76], [0.05, 0.76], [0.14, 0.56]], 'plume', { segments: 24 });
  // bolts round the fixed flange
  O('solid', 'add_solid', { name: 'race_bolts', kind: 'cylinder', from: [0, DUCT_Y + DUCT_R + 0.012, SW_Z0 + 0.09], to: [0, DUCT_Y + DUCT_R + 0.012, SW_Z0 + 0.135], radius: 0.014, segments: 6, bone: 'airframe', ...M('steel'), pattern: { count: 24, axis: 'z', center: SW0 } });
}

// tail booms, deck above the duct, ventral doors under it
const BOOM_IN = 0.74;
for (const [sd, s] of SIDES) {
  const X = (a) => fxs(s, a), bz = (z, h) => [[BOOM_IN, 2.0 + h * 0.2, z], [BOOM_IN, 3.0, z], [1.2, 2.92, z], [1.28, 2.4, z], [1.05, 1.84 + h, z], [BOOM_IN, 1.8 + h, z]];
  hull(`boom.${sd}`, 'airframe', X([...bz(-3.3, 0), ...bz(-4.55, 0)]), 'armour');
  hull(`boom2.${sd}`, 'airframe', X([...bz(-4.55, 0), ...bz(-6.2, 0.1).map(([x, y, z]) => [BOOM_IN + (x - BOOM_IN) * 0.72, y, z]), ...[[BOOM_IN, 2.36, -6.95], [BOOM_IN + 0.09, 2.66, -6.95], [BOOM_IN, 2.9, -6.8]]]), 'armour');
  join(`boom.${sd}`, `boom2.${sd}`);
  // tail door: closes under the duct
  const hx = BOOM_IN - 0.006, hy = 1.8, dz = [SW_Z0 + 0.03, SW_Z2];
  bone(`tdoor.${sd}`, 'airframe', [s * hx, hy, dz[0]], [s * hx, hy, dz[1]]);
  hull(`tdoor_s.${sd}`, `tdoor.${sd}`, X([[hx, hy - 0.02, dz[0]], [hx, hy + 0.02, dz[0]], [hx, hy - 0.02, dz[1]], [hx, hy + 0.02, dz[1]], [0.006, 1.77, dz[0]], [0.006, 1.81, dz[0]], [0.006, 1.77, dz[1]], [0.006, 1.81, dz[1]]]), 'armour');
  hull(`tdoor_r.${sd}`, `tdoor.${sd}`, X(boxPts(0.32, 0.4, 1.81, 1.845, dz[1] + 0.05, dz[0] - 0.05)), 'gunmetal');
  cyl(`tdoor_k.${sd}`, `tdoor.${sd}`, [s * hx, hy, dz[0] - 0.2], [s * hx, hy, dz[1] + 0.2], 0.017, 'gunmetal');
  // canted fin + rudder
  const c = 22 * DEG, Sp = [Math.sin(c), Math.cos(c), 0], Tn = [Math.cos(c), -Math.sin(c), 0], R0 = [1.02, 2.93, 0];
  const FIN = { le0: -3.75, te0: -6.0, le1: -5.45, te1: -6.95, span: 2.3, t0: 0.075, t1: 0.022 };
  const fp = (h, f, side) => { const zl = FIN.le0 + (FIN.le1 - FIN.le0) * h, zt = FIN.te0 + (FIN.te1 - FIN.te0) * h, t = (FIN.t0 + (FIN.t1 - FIN.t0) * h) * hf(f) * side; return add(add(add(R0, scale(Sp, h * FIN.span)), scale(Tn, t)), [0, 0, zl + (zt - zl) * f]); };
  const finPts = (h0, h1, f0, f1, ht) => { const fs = [f0, ...FS.filter((f) => f > f0 + 1e-6 && f < f1 - 1e-6), f1], o = []; for (const h of [h0, h1]) for (const f of fs) for (const v of [1, -1]) { const p = fp(h, f, v), k = ht ? ht(f) : 1, m0 = fp(h, f, 0); o.push(add(m0, scale(sub(p, m0), k))); } return o; };
  hull(`fin.${sd}`, 'airframe', X(finPts(0, 1, 0, 0.66)), 'armour'); hull(`fin_a.${sd}`, 'airframe', X(finPts(0, 0.1, 0.65, 1)), 'armour'); join(`fin.${sd}`, `fin_a.${sd}`); hull(`fin_b.${sd}`, 'airframe', X(finPts(0.93, 1, 0.65, 1)), 'armour'); join(`fin.${sd}`, `fin_b.${sd}`);
  bone(`rudder.${sd}`, 'airframe', fx(s, fp(0.1, 0.672, 0)), fx(s, fp(0.93, 0.672, 0)));
  hull(`rudder_s.${sd}`, `rudder.${sd}`, X(finPts(0.106, 0.924, 0.668, 1, (f) => (f < 0.71 ? 0.24 : 1))), 'graphite');
  const rd = norm(sub(fp(0.93, 0.672, 0), fp(0.1, 0.672, 0))); if (s > 0) hinge(`rudder.L`, scale(rd, 1), -26, 26, { mirror: true });
  for (const h of [0.26, 0.5, 0.74]) hingeFit(`hfit_f.${sd}`, 'airframe', fp(h, 0.65, 0), fp(h, 0.672, 0), rd, 0.07, Tn, (q) => fx(s, q), 0.012);
  hull(`fin_cap.${sd}`, 'airframe', X(finPts(0.985, 1.0, 0.02, 0.62).map((p) => add(p, scale(Sp, 0.012)))), 'signal');
}
hinge('tdoor.L', 'z', -1, TAIL_DOOR_OPEN + 3, { mirror: true });
hull('deck', 'airframe', [[-BOOM_IN - 0.02, 3.05, -4.55], [BOOM_IN + 0.02, 3.05, -4.55], [-BOOM_IN - 0.02, 3.13, -4.55], [BOOM_IN + 0.02, 3.13, -4.55], [-BOOM_IN - 0.02, 3.05, -6.1], [BOOM_IN + 0.02, 3.05, -6.1], [-BOOM_IN - 0.02, 3.09, -6.1], [BOOM_IN + 0.02, 3.09, -6.1]], 'graphite');

// all-moving tailplanes on the booms: the pitch control with the long arm
const STAB = { x0: 1.335, x1: 2.78, z: -5.55, y: 2.46 };
for (const [sd, s] of SIDES) {
  const b = `stab.${sd}`, sec = (x, zl, zt, t) => [[x, STAB.y, zl], [x, STAB.y + t, zl + (zt - zl) * 0.4], [x, STAB.y - t, zl + (zt - zl) * 0.4], [x, STAB.y + t * 0.5, zl + (zt - zl) * 0.75], [x, STAB.y - t * 0.5, zl + (zt - zl) * 0.75], [x, STAB.y, zt]];
  bone(b, 'airframe', [s * STAB.x0, STAB.y, STAB.z], [s * (STAB.x0 + 0.8), STAB.y, STAB.z]);
  hull(`stab_s.${sd}`, b, fxs(s, [...sec(STAB.x0, -4.98, -6.12, 0.052), ...sec(STAB.x1, -5.68, -6.5, 0.016)]), 'armour');
  hull(`stab_tip.${sd}`, b, fxs(s, [...sec(STAB.x1 - 0.12, -5.62, -6.47, 0.021), ...sec(STAB.x1 + 0.006, -5.68, -6.5, 0.018)]), 'signal');
  cyl(`stab_stub.${sd}`, b, [s * (STAB.x0 - 0.005), STAB.y, STAB.z], [s * (STAB.x0 + 0.2), STAB.y, STAB.z], 0.075, 'gunmetal');
  cyl(`stab_brg.${sd}`, 'airframe', [s * 1.05, STAB.y, STAB.z], [s * (STAB.x0 - 0.009), STAB.y, STAB.z], 0.105, 'gunmetal', { segments: 20 });
}
hinge('stab.L', 'x', -25, 25, { mirror: true });

// airbrakes: two dorsal panels behind the wing roots, hinged at the front, each lifted by a ram from a well
const AB = { x0: 0.1, x1: 0.72, z0: -1.25, z1: -2.3, y: ST[8][1] };
for (const [sd, s] of SIDES) {
  const b = `abrake.${sd}`, X = (a) => fxs(s, a), pin = [0.42, AB.y - 0.075, AB.z0 - 0.55], base = [0.42, 3.012, AB.z0 - 0.08];
  bone(b, 'airframe', fx(s, [AB.x0, AB.y + 0.002, AB.z0]), fx(s, [AB.x1, AB.y + 0.002, AB.z0]));
  hull(`ab_well.${sd}`, 'airframe', X(boxPts(AB.x0 - 0.008, AB.x1 + 0.008, 2.98, 3.4, AB.z1 - 0.01, AB.z0 + 0.012)), 'dark'); cut('fuselage', `ab_well.${sd}`);
  hull(`abrake_s.${sd}`, b, X(boxPts(AB.x0, AB.x1, AB.y - 0.034, AB.y + 0.002, AB.z1, AB.z0)), 'armour');
  hull(`abrake_e.${sd}`, b, X(boxPts(AB.x0 + 0.02, AB.x1 - 0.02, AB.y + 0.001, AB.y + 0.01, AB.z1 + 0.012, AB.z1 + 0.05)), 'signal');
  hull(`abrake_r.${sd}`, b, X(boxPts(0.385, 0.455, AB.y - 0.05, AB.y - 0.03, AB.z1 + 0.04, AB.z0 - 0.04)), 'gunmetal');
  cyl(`abrake_k.${sd}`, b, fx(s, [AB.x0 + 0.03, AB.y - 0.009, AB.z0]), fx(s, [AB.x1 + 0.006, AB.y - 0.009, AB.z0]), 0.011, 'steel', { segments: 8 });
  O('cons', 'add_piston', { name: `ab_ram.${sd}`, from: r5(fx(s, base)), fromBone: 'airframe', to: r5(fx(s, pin)), toBone: b, radius: 0.026, rodRadius: 0.015, cylLength: 0.9, rodLength: 0.9, color: COL.gunmetal, rodColor: COL.steel });
}
hinge('abrake.L', 'x', -1, ABRAKE_OPEN + 3, { mirror: true });

// ---------- landing gear ----------
const twoLink = (A, L1, L2, T, N, sgn) => { const d = Math.hypot(...sub(T, A)), a = (d * d + L1 * L1 - L2 * L2) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), e1 = norm(sub(T, A)), e2 = scale(norm(cross(N, e1)), sgn); return add(add(A, scale(e1, a)), scale(e2, h)); };
const GEARS = {};
function makeGear(g) {
  const { key, sd, s, P, S, U, N, W, L0, E, axle, nBrace, A: anchor, C: cIn, knee, tq, ram } = g;
  const nv = axle === 'b' ? cross(S, U).map((v) => -v) : N; // the +n direction
  const G = (a, b = 0, n = 0) => add(add(add(P, scale(S, a)), scale(U, b)), scale(nv, n));
  const nm = (x) => `${key}${x}${sd ? '.' + sd : ''}`, X = (p) => (s < 0 ? fx(-1, p) : p);
  const strut = nm(''), oleo = nm('_oleo'), wheel = nm('_wheel');
  const gb = (a0, a1, b0, b1, n0, n1) => [[a0, b0, n0], [a1, b0, n0], [a0, b1, n0], [a1, b1, n0], [a0, b0, n1], [a1, b0, n1], [a0, b1, n1], [a1, b1, n1]].map(([a, b, n]) => X(G(a, b, n)));
  const axD = axle === 'b' ? U : nv, AX = (a, d) => add(G(a), scale(axD, d));
  bone(strut, 'airframe', X(P), X(G(0.5)));
  bone(oleo, strut, X(G(0.7)), X(G(1.1)));
  bone(wheel, oleo, X(G(L0)), X(AX(L0, 0.3)));
  // trunnion, bored cylinder with gland, lugs
  cyl(nm('_tr'), strut, X(G(0, 0, -0.27)), X(G(0, 0, 0.27)), 0.07, 'steel');
  hull(nm('_head'), strut, gb(-0.06, 0.12, -0.045, 0.1, -0.2, 0.2), 'gunmetal');
  rev(nm('_cyl'), strut, X(G(0.1)), X(G(g.cylEnd)), [[0.066, 0], [0.098, 0], [0.098, g.cylEnd - 0.2], [0.112, g.cylEnd - 0.19], [0.112, g.cylEnd - 0.1], [0.066, g.cylEnd - 0.1]], 'armour', { segments: 20 });
  for (const v of [1, -1]) rev(nm(v > 0 ? '_brg_a' : '_brg_b'), 'airframe', X(G(0, 0, v * 0.2)), X(G(0, 0, v * 0.29)), [[0.073, 0], [0.115, 0], [0.115, 0.09], [0.073, 0.09]], 'gunmetal', { segments: 16 });
  // piston, axle block, axle
  rev(nm('_rod'), oleo, X(G(0.32)), X(G(L0 - 0.02)), [[0, 0], [0.062, 0], [0.062, L0 - 0.34], [0, L0 - 0.34]], 'steel', { segments: 18 });
  hull(nm('_block'), oleo, axle === 'b' ? gb(L0 - 0.1, L0 + 0.07, -0.08, 0.08, -0.09, 0.09) : gb(L0 - 0.1, L0 + 0.07, -0.09, 0.09, -0.09, 0.09), 'gunmetal');
  cyl(nm('_axle'), oleo, X(AX(L0, -W.off - W.W / 2 + 0.012)), X(AX(L0, W.off + W.W / 2 - 0.012)), 0.034, 'steel', { segments: 12 });
  const tyre = [[0.13 * W.R / 0.36, 0], [0.8 * W.R, 0], [0.95 * W.R, 0.016], [W.R, 0.05], [W.R, W.W - 0.05], [0.95 * W.R, W.W - 0.016], [0.8 * W.R, W.W], [0.13 * W.R / 0.36, W.W]];
  const hubP = [[0.04, 0.0], [0.135 * W.R / 0.36, 0.0], [0.135 * W.R / 0.36, W.W], [0.04, W.W]];
  [1, -1].forEach((v, i) => {
    const c0 = AX(L0, v * W.off - W.W / 2), c1 = AX(L0, v * W.off + W.W / 2), t = i ? 'b' : 'a';
    rev(nm(`_tyre_${t}`), wheel, X(c0), X(c1), tyre, 'rubber', { segments: 28 });
    rev(nm(`_hub_${t}`), wheel, X(c0), X(c1), hubP, 'gunmetal', { segments: 14 });
    const face = v > 0 ? W.W + 0.004 : -0.004, fc = AX(L0, v * W.off - W.W / 2 + face), ax = axle === 'b' ? U : nv;
    cyl(nm(`_cap_${t}`), wheel, X(add(fc, scale(ax, -0.01))), X(add(fc, scale(ax, 0.01))), 0.06, 'signal', { segments: 10 });
  });
  // folding brace (closed loop by IK: its end is pinned to the strut)
  const A = anchor, C = G(cIn[0], cIn[1], nBrace), Nn = N, Lb = 0.507 * Math.hypot(...sub(rotAbout(P, N, GEAR_DEPLOY, C), A));
  const brace = (deg) => { const Cd = rotAbout(P, Nn, deg, C), K = twoLink(A, Lb, Lb, Cd, Nn, knee); return { K, C: Cd }; };
  const b0 = brace(0);
  const bu = nm('_bu'), bl = nm('_bl');
  bone(bu, 'airframe', X(A), X(b0.K)); bone(bl, bu, X(b0.K), X(C));
  const braceAng = (deg) => { const b = brace(deg), u = signedAngle(sub(b0.K, A), sub(b.K, A), Nn), t = signedAngle(sub(C, b0.K), sub(b.C, b.K), Nn); return { u, l: t - u }; };
  const hz = g.hz ?? 0.035, seg = (name, bn, p0, q0, w, m, sh) => { const shift = scale(Nn, sh * (hz / 2 + 0.002)), p = add(p0, shift), q = add(q0, shift), d = norm(sub(q, p)), off = scale(norm(cross(Nn, d)), w), hN = scale(Nn, hz / 2); hull(name, bn, [add(add(p, off), hN), add(add(p, off), scale(hN, -1)), add(sub(p, off), hN), add(sub(p, off), scale(hN, -1)), add(add(q, off), hN), add(add(q, off), scale(hN, -1)), add(sub(q, off), hN), add(sub(q, off), scale(hN, -1))].map(X), m); };
  seg(nm('_bu_s'), bu, A, b0.K, 0.045, 'gunmetal', -1); seg(nm('_bl_s'), bl, b0.K, C, 0.038, 'steel', 1);
  const pin = (name, bn, p, r, h, m) => cyl(name, bn, X(add(p, scale(Nn, -h))), X(add(p, scale(Nn, h))), r, m, { segments: 12 });
  pin(nm('_bk'), bl, b0.K, 0.03, g.pinH ?? 0.07, 'signal');
  // brace pin lug on the strut, anchor block in the bay
  const nSide = Math.sign(nBrace), lugEnd = nBrace - nSide * (hz + 0.0015); hull(nm('_clug'), strut, gb(cIn[0] - 0.06, cIn[0] + 0.06, -0.03, cIn[1] + 0.05, Math.min(nSide * 0.082, lugEnd), Math.max(nSide * 0.082, lugEnd)), 'gunmetal');
  pin(nm('_cpin'), strut, C, 0.025, (g.pinH ?? 0.07) * 0.8, 'steel');
  pin(nm('_apin'), 'airframe', A, 0.03, (g.pinH ?? 0.07) * 0.85, 'steel');
  const nbx = (d) => add(A, scale(Nn, d));
  hull(nm('_ablk'), 'airframe', [...[-0.05, 0.05].flatMap((d) => [add(nbx(d), [0, 0.07, 0]), add(nbx(d), [0, 0.2, 0])].flatMap((p) => [add(p, scale(sub(C, A), 0)), add(p, scale(norm(cross(Nn, [0, 1, 0])), 0.07)), add(p, scale(norm(cross(Nn, [0, 1, 0])), -0.07))]))].map(X), 'liner');
  // torque link scissors on the +n side
  const tA = G(tq.au, tq.b, tq.n), tT = (e) => G(tq.al + e, tq.b, tq.n), tN = tq.b ? nv : U, tK = (e) => twoLink(tA, tq.L, tq.L, tT(e), tN, tq.side);
  const t0K = tK(0), tu = nm('_tu'), tl = nm('_tl');
  bone(tu, strut, X(tA), X(t0K)); bone(tl, tu, X(t0K), X(tT(0)));
  const tqAng = (e) => { const K = tK(e), u = signedAngle(sub(t0K, tA), sub(K, tA), tN), t = signedAngle(sub(tT(0), t0K), sub(tT(e), K), tN); return { u, l: t - u }; };
  const tseg = (name, bn, p0, q0, w, m, sh) => { const shift = scale(tN, sh * 0.016), p = add(p0, shift), q = add(q0, shift), d = norm(sub(q, p)), off = scale(norm(cross(tN, d)), w), hN = scale(tN, 0.014); hull(name, bn, [add(add(p, off), hN), add(add(p, off), scale(hN, -1)), add(sub(p, off), hN), add(sub(p, off), scale(hN, -1)), add(add(q, off), hN), add(add(q, off), scale(hN, -1)), add(sub(q, off), hN), add(sub(q, off), scale(hN, -1))].map(X), m); };
  tseg(nm('_tu_s'), tu, tA, t0K, 0.03, 'gunmetal', -1); tseg(nm('_tl_s'), tl, t0K, tT(0), 0.026, 'gunmetal', 1);
  // lugs reach out to the link ends; steel pins go through the lug, the link end and (at the knee) both links
  const pinT = (name, bn, p) => cyl(name, bn, X(sub(p, scale(tN, 0.036))), X(add(p, scale(tN, 0.036))), 0.016, 'steel', { segments: 10 });
  const tLug = (name, bn, p, a, sh, r0) => { const ax = G(a), rad = norm(sub(p, ax)), base = add(ax, scale(rad, r0)), pts = []; for (const d of [0.004, 0.032]) { const o = scale(tN, sh * d); for (const q of [add(base, scale(S, 0.05)), sub(base, scale(S, 0.05)), add(p, scale(S, 0.03)), sub(p, scale(S, 0.03)), add(p, scale(rad, 0.03))]) pts.push(X(add(q, o))); } hull(name, bn, pts, 'gunmetal'); };
  tLug(nm('_tlug_u'), strut, tA, tq.au, 1, 0.085); tLug(nm('_tlug_l'), oleo, tT(0), tq.al, -1, 0.05);
  pinT(nm('_tpin_u'), strut, tA); pinT(nm('_tpin_l'), oleo, tT(0)); pinT(nm('_tk'), tl, t0K);
  // constraints
  O('cons', 'add_control', { name: nm('_bt'), at: r5(X(C)), parent: strut });
  O('cons', 'add_ik', { name: nm('_brace'), chain: [bu, bl], target: nm('_bt'), tip: r5(X(C)) });
  O('cons', 'add_control', { name: nm('_tt'), at: r5(X(tT(0))), parent: oleo });
  O('cons', 'add_ik', { name: nm('_torque'), chain: [tu, tl], target: nm('_tt'), tip: r5(X(tT(0))) });
  // retraction ram from the bay roof to a lug on the strut
  const eye = ram.r * 0.9 + 0.003, nE = ram.n - Math.sign(ram.n) * eye;
  hull(nm('_rlug'), strut, gb(ram.a - 0.05, ram.a + 0.05, Math.min(ram.b - 0.04, -0.03), Math.max(ram.b + 0.04, 0.03), Math.min(Math.sign(ram.n) * 0.082, nE), Math.max(Math.sign(ram.n) * 0.082, nE)), 'gunmetal');
  O('cons', 'add_piston', { name: nm('_ram'), from: r5(X(ram.Q)), fromBone: 'airframe', to: r5(X(G(ram.a, ram.b, ram.n))), toBone: strut, radius: ram.r, rodRadius: ram.r * 0.55, cylLength: ram.f, rodLength: ram.f, color: COL.gunmetal, rodColor: COL.steel });
  hull(nm('_qblk'), 'airframe', boxPts(ram.Q[0] - 0.07, ram.Q[0] + 0.07, ram.Q[1] + ram.r * 1.15 + 0.003, ram.Q[1] + 0.16, ram.Q[2] - 0.08, ram.Q[2] + 0.08).map(X), 'liner');
  // sampled joint ranges, so the limits are honest
  const rng = (f, lo, hi, n = 24) => { let a = Infinity, b = -Infinity; for (let i = 0; i <= n; i++) { const v = f(lo + ((hi - lo) * i) / n); a = Math.min(a, v); b = Math.max(b, v); } return [Math.floor(a - 3), Math.ceil(b + 3)]; };
  const R = { bu: rng((d) => braceAng(d).u, 0, GEAR_DEPLOY), bl: rng((d) => braceAng(d).l, 0, GEAR_DEPLOY), tu: rng((e) => tqAng(e).u, 0, E + 0.02), tl: rng((e) => tqAng(e).l, 0, E + 0.02) };
  GEARS[nm('')] = { nm, strut, oleo, wheel, bu, bl, tu, tl, braceAng, tqAng, R, P: X(P), L0, E, Rw: W.R, N, S, U, tN, axD, K0: b0.K, A, C, Lb };
  return GEARS[nm('')];
}

const OPENMAIN = (s) => ({ [`mg.${s}`]: GEAR_DEPLOY });
for (const [sd, s] of SIDES) makeGear({
  key: 'mg', sd, s: 1 * s, P: GEAR_M_P, S: [-1, 0, 0], U: [0, 1, 0], N: [0, 0, 1], W: WHEEL_M, L0: GEAR_M_P[1] - WHEEL_M.R - E_STATIC.m, E: E_MAX.m, axle: 'b', cylEnd: 1.1,
  nBrace: -0.43, A: [1.05, 2.5, GEAR_M_P[2] - 0.43], C: [0.95, 0.08], knee: -1, tq: { au: 1.03, al: 1.36, b: 0, n: 0.155, L: 0.4, side: 1 },
  ram: { Q: [1.0, 2.55, GEAR_M_P[2] + 0.46], a: 0.38, b: -0.12, n: 0.14, r: 0.05, f: 0.82 },
});
const NG = makeGear({
  key: 'ng', sd: '', s: 1, P: GEAR_N_P, S: [0, 0, -1], U: [0, 1, 0], N: [-1, 0, 0], W: WHEEL_N, L0: GEAR_N_P[1] - WHEEL_N.R - E_STATIC.n, E: E_MAX.n, axle: 'n', cylEnd: 0.9,
  nBrace: 0.14, hz: 0.028, pinH: 0.036, A: [-0.14, 2.2, 4.32], C: [0.72, 0.08], knee: -1, tq: { au: 0.82, al: 1.1, b: -0.15, n: 0, L: 0.34, side: 1 },
  ram: { Q: [0.2, 2.2, 4.25], a: 0.28, b: 0.1, n: -0.13, r: 0.042, f: 0.72 },
});
void OPENMAIN; void NG;

// bays: cut, line, door. Main bay spans the belly flat and the outer facet between the two prismatic stations.
const BAY = { z0: GEAR_M_P[2] - 0.63, z1: GEAR_M_P[2] + 0.63, xi: 0.13, xm: 1.0, xo: 2.47 };
const DOOR_GAP = 0.008;
const ND = { x: 0.44, z0: 3.42, z1: 5.5 };
for (const [sd, s] of SIDES) {
  const X = (a) => fxs(s, a), B = BAY;
  hull(`mbay.${sd}`, 'airframe', X([...[B.z0, B.z1].flatMap((z) => [[B.xi, 1.0, z], [B.xi, 2.76, z], [1.2, 2.76, z], [2.1, 2.6, z], [B.xo, 2.5, z], [B.xo, 2.1, z], [1.4, 1.0, z]])]), 'dark');
  cut('fuselage', `mbay.${sd}`);
  // roof liner and ribs
  hull(`mbay_roof.${sd}`, 'airframe', X([...[B.z0 + 0.005, B.z1 - 0.005].flatMap((z) => [[B.xi + 0.005, 2.72, z], [B.xi + 0.005, 2.752, z], [1.2, 2.752, z], [1.2, 2.72, z], [2.1, 2.59, z], [2.1, 2.56, z]])]), 'liner');
  for (let k = 0; k < 3; k++) { const z = B.z0 + 0.15 + k * 0.48 + (k === 1 ? 0.0 : 0); hull(`mbay_rib${k}.${sd}`, 'airframe', X([[B.xi + 0.01, 2.69, z], [B.xi + 0.01, 2.75, z], [1.15, 2.69, z], [1.15, 2.75, z], [B.xi + 0.01, 2.69, z + 0.03], [B.xi + 0.01, 2.75, z + 0.03], [1.15, 2.69, z + 0.03], [1.15, 2.75, z + 0.03]]), 'graphite'); }
  // inner door on the belly flat, hinged at the keel; outer door on the slanted facet, hinged at the chine
  const yA = ST[8][9], g = DOOR_GAP, z0 = B.z0 + g, z1 = B.z1 - g, t = 0.05;
  const hA = [B.xi + g, yA, z0], hB = [B.xo - g, lowerFacetY(B.xo - g), z0];
  bone(`mdoor_a.${sd}`, 'airframe', fx(s, hA), fx(s, [hA[0] + 0.4, hA[1], z0]));
  bone(`mdoor_b.${sd}`, 'airframe', fx(s, hB), fx(s, [hB[0] - 0.4, hB[1] - 0.3, z0]));
  hull(`mdoor_a_s.${sd}`, `mdoor_a.${sd}`, X([z0, z1].flatMap((z) => [[B.xi + g, yA, z], [B.xm - g, yA, z], [B.xi + g, yA + t, z], [B.xm - g - 0.02, yA + t, z]])), 'armour');
  const nB = norm([-(lowerFacetY(2) - lowerFacetY(1)), 1, 0]), pB = (x, d, z) => add([x, lowerFacetY(x), z], scale(nB, d));
  hull(`mdoor_b_s.${sd}`, `mdoor_b.${sd}`, X([z0, z1].flatMap((z) => [pB(B.xm + g, 0, z), pB(B.xo - g, 0, z), pB(B.xm + g + 0.02, t, z), pB(B.xo - g, t, z)])), 'armour');
  for (let k = 0; k < 2; k++) { const zz = z0 + 0.25 + k * 0.7; hull(`mdoor_br${k}.${sd}`, `mdoor_b.${sd}`, X([zz, zz + 0.05].flatMap((z) => [pB(1.1, t, z), pB(2.38, t, z), pB(1.1, t + 0.05, z), pB(2.38, t + 0.05, z)])), 'gunmetal'); hull(`mdoor_ar${k}.${sd}`, `mdoor_a.${sd}`, X([zz, zz + 0.05].flatMap((z) => [[B.xi + 0.08, yA + t, z], [0.92, yA + t, z], [B.xi + 0.08, yA + t + 0.05, z], [0.92, yA + t + 0.05, z]])), 'gunmetal'); }
  // hazard edge on the outer door
  for (let k = 0; k < 5; k++) { const zz = z0 + 0.1 + k * 0.23; hull(`mdoor_h${k}.${sd}`, `mdoor_b.${sd}`, X([[zz, 1.02], [zz + 0.11, 1.02], [zz + 0.05, 1.22], [zz + 0.16, 1.22]].flatMap(([z, x]) => [pB(x + 0.02, -0.003, z), pB(x + 0.02, 0.002 - 0.006, z)].map((p) => add(p, scale(nB, -0.001))))), 'signal'); }
  cyl(`mdoor_a_hinge.${sd}`, 'airframe', fx(s, [hA[0], hA[1], z0 + 0.02]), fx(s, [hA[0], hA[1], z1 - 0.02]), 0.018, 'gunmetal', { segments: 12 });
  cyl(`mdoor_b_hinge.${sd}`, 'airframe', fx(s, [hB[0], hB[1], z0 + 0.02]), fx(s, [hB[0], hB[1], z1 - 0.02]), 0.018, 'gunmetal', { segments: 12 });
  // door rams at the rear of the bay
  const zr = GEAR_M_P[2] - 0.52;
  const pinA = [0.55, yA + t + 0.03, zr], QA = [0.75, 2.5, zr];
  hull(`mdoor_al.${sd}`, `mdoor_a.${sd}`, X(boxPts(0.5, 0.6, yA + t - 0.005, yA + t + 0.002, zr - 0.05, zr + 0.05)), 'gunmetal');
  O('cons', 'add_piston', { name: `mda_ram.${sd}`, from: r5(fx(s, QA)), fromBone: 'airframe', to: r5(fx(s, pinA)), toBone: `mdoor_a.${sd}`, radius: 0.03, rodRadius: 0.016, cylLength: 0.9, rodLength: 0.9, color: COL.gunmetal, rodColor: COL.steel });
  const pinB = add(pB(2.05, t + 0.03, zr), [0, 0, 0]), QB = [0.98, 2.58, zr];
  hull(`mdoor_bl.${sd}`, `mdoor_b.${sd}`, X([zr - 0.05, zr + 0.05].flatMap((z) => [pB(2.0, t - 0.01, z), pB(2.1, t - 0.01, z), pB(2.0, t + 0.002, z), pB(2.1, t + 0.002, z)])), 'gunmetal');
  O('cons', 'add_piston', { name: `mdb_ram.${sd}`, from: r5(fx(s, QB)), fromBone: 'airframe', to: r5(fx(s, pinB)), toBone: `mdoor_b.${sd}`, radius: 0.03, rodRadius: 0.016, cylLength: 0.86, rodLength: 0.86, color: COL.gunmetal, rodColor: COL.steel });
  // nose doors
  const nz0 = ND.z0 + g, nz1 = ND.z1 - g, nh = [ND.x - g, belly(nz0), nz0], nh1 = [ND.x - g, belly(nz1), nz1];
  bone(`ndoor.${sd}`, 'airframe', fx(s, nh), fx(s, nh1));
  hull(`ndoor_s.${sd}`, `ndoor.${sd}`, X([nz0, nz1].flatMap((z) => [[g / 2 + 0.002, belly(z), z], [ND.x - g, belly(z), z], [g / 2 + 0.002, belly(z) + 0.04, z], [ND.x - g, belly(z) + 0.04, z]])), 'armour');
  cyl(`ndoor_hinge.${sd}`, 'airframe', fx(s, nh), fx(s, nh1), 0.015, 'gunmetal', { segments: 12 });
  hull(`ndoor_r.${sd}`, `ndoor.${sd}`, X([4.1, 4.15, 4.85, 4.9].flatMap((z) => [[0.08, belly(z) + 0.04, z], [0.38, belly(z) + 0.04, z], [0.08, belly(z) + 0.075, z], [0.38, belly(z) + 0.075, z]])), 'gunmetal');
  const npin = [0.3, belly(4.92) + 0.07, 4.92], nq = [0.34, 2.2, 4.92];
  hull(`ndoor_l.${sd}`, `ndoor.${sd}`, X(boxPts(0.26, 0.34, belly(4.92) + 0.03, belly(4.92) + 0.047, 4.875, 4.965)), 'gunmetal');
  O('cons', 'add_piston', { name: `nd_ram.${sd}`, from: r5(fx(s, nq)), fromBone: 'airframe', to: r5(fx(s, npin)), toBone: `ndoor.${sd}`, radius: 0.024, rodRadius: 0.013, cylLength: 0.85, rodLength: 0.85, color: COL.gunmetal, rodColor: COL.steel });
}
hull('nbay', 'airframe', [ND.z0, ND.z1].flatMap((z) => [[-ND.x, 1.0, z], [ND.x, 1.0, z], [-ND.x, 2.3, z], [ND.x, 2.3, z]]), 'dark'); cut('fuselage', 'nbay');
hull('nbay_roof', 'airframe', boxPts(-ND.x + 0.005, ND.x - 0.005, 2.288, 2.3, ND.z0 + 0.01, ND.z1 - 0.01), 'liner');
hinge('mdoor_a.L', '-z', -1, DOOR_A_OPEN + 3, { mirror: true });
hinge('mdoor_b.L', 'z', -1, DOOR_B_OPEN + 3, { mirror: true });
const nAxis = norm(sub([ND.x, belly(ND.z1), ND.z1], [ND.x, belly(ND.z0), ND.z0]));
hinge('ndoor.L', nAxis, -1, NOSE_DOOR_OPEN + 3, { mirror: true });

// gear joints (with the doors they need, so the limit test poses a real sequence)
const mgOpen = { 'mdoor_a.L': DOOR_A_OPEN, 'mdoor_b.L': DOOR_B_OPEN };
const ngOpen = { 'ndoor.L': NOSE_DOOR_OPEN, 'ndoor.R': NOSE_DOOR_OPEN };
{
  const g = GEARS['mg.L'];
  hinge('mg.L', g.N, 0, GEAR_DEPLOY + 1, { interlock: mgOpen, mirror: true });
  slide('mg_oleo.L', g.S, 0, E_MAX.m + 0.01, { interlock: { 'mg.L': GEAR_DEPLOY, ...mgOpen }, mirror: true });
  hinge('mg_wheel.L', g.axD, null, null, { mirror: true });
  for (const [b, rn] of [['mg_bu.L', g.R.bu], ['mg_bl.L', g.R.bl]]) hinge(b, g.N, rn[0], rn[1], { interlock: { 'mg.L': GEAR_DEPLOY, ...mgOpen }, mirror: true });
  for (const [b, rn] of [['mg_tu.L', g.R.tu], ['mg_tl.L', g.R.tl]]) hinge(b, g.tN, rn[0], rn[1], { mirror: true });
  const n = GEARS.ng;
  hinge('ng', n.N, 0, GEAR_DEPLOY + 1, { interlock: ngOpen });
  slide('ng_oleo', n.S, 0, E_MAX.n + 0.01, { interlock: { ng: GEAR_DEPLOY, ...ngOpen } });
  hinge('ng_wheel', n.axD);
  for (const [b, rn] of [['ng_bu', n.R.bu], ['ng_bl', n.R.bl]]) hinge(b, n.N, rn[0], rn[1], { interlock: { ng: GEAR_DEPLOY, ...ngOpen } });
  for (const [b, rn] of [['ng_tu', n.R.tu], ['ng_tl', n.R.tl]]) hinge(b, n.tN, rn[0], rn[1]);
}

// ---------- surface detail ----------
// A facet quad is rarely flat and its hull bulges past the straight-line surface, so every plate is lifted by that bulge: it always stands clear
// of the skin by its full height instead of half burying itself. PLATES records each one so verify can measure the real stand-off.
export const PLATES = [];
const quadDev = (q, n) => Math.abs(dot(sub(add(q[0], q[2]), add(q[1], q[3])), n)) / 4;
const hostOf = (b) => (b === 'airframe' ? 'fuselage' : /^wing\./.test(b) ? `wing_core.${b.slice(-1)}` : /^nacelle\./.test(b) ? `cowl.${b.slice(-1)}` : null);
const noteP = (g, b, xf, c, n) => { const H = hostOf(b); if (H) { const p0 = xf(c), p1 = xf(add(c, n)); PLATES.push({ g, host: H, at: r5(p0), n: r5(sub(p1, p0)) }); } };
const plateOn = (g, b, q, out, [u0, u1], [v0, v1], h, m, bev = 0.05, xf = (p) => p) => { const n = facetNormal(q, out), H = h + quadDev(q, n), at = (u, v, d) => xf(add(facetPoint(q, u, v), scale(n, d))), du = (u1 - u0) * bev, dv = (v1 - v0) * bev; addTo(g, b, m, [at(u0, v0, -0.006), at(u1, v0, -0.006), at(u1, v1, -0.006), at(u0, v1, -0.006), at(u0 + du, v0 + dv, H), at(u1 - du, v0 + dv, H), at(u1 - du, v1 - dv, H), at(u0 + du, v1 - dv, H)]); noteP(g, b, xf, add(facetPoint(q, (u0 + u1) / 2, (v0 + v1) / 2), scale(n, H)), n); };
const stripOn = (g, b, q, out, [u0, v0], [u1, v1], w, m, h = 0.008, xf = (p) => p) => { const n = facetNormal(q, out), H = h + quadDev(q, n), A = facetPoint(q, u0, v0), B = facetPoint(q, u1, v1), sd = scale(norm(cross(n, sub(B, A))), w), P = (c, a, d) => xf(add(add(c, scale(sd, a)), scale(n, d))); addTo(g, b, m, [P(A, 1, -0.005), P(A, -1, -0.005), P(B, 1, -0.005), P(B, -1, -0.005), P(A, 1, H), P(A, -1, H), P(B, 1, H), P(B, -1, H)]); noteP(g, b, xf, add(scale(add(A, B), 0.5), scale(n, H)), n); };
const chevron = (g, b, q, out, uc, vc, du, dv, wv, m, xf) => { const n = facetNormal(q, out), H = 0.008 + quadDev(q, n), P = (u, v, d) => xf(add(facetPoint(q, u, v), scale(n, d))); for (const sg of [1, -1]) { const a = [uc, vc + dv], c = [uc + sg * du, vc]; addTo(g, b, m, [[a[0], a[1]], [c[0], c[1]], [a[0], a[1] + wv], [c[0], c[1] + wv]].flatMap(([u, v]) => [P(u, v, -0.005), P(u, v, H)])); } };
const fuseOut = (k) => ((q) => sub(scale(add(q[0], q[2]), 0.5), [0, 2.4, (ST[k][0] + ST[k + 1][0]) / 2]));
const FQ = (k, j) => facet(k, j);
const SEAM = 0.009;
for (const [sd0, s] of SIDES) {
  const xf = (p) => fx(s, p), seam = (k, j, a, b) => { const q = FQ(k, j); stripOn('seam_f', 'airframe', q, j === 4 ? [0, -1, 0] : fuseOut(k)(q), a, b, SEAM, 'graphite', 0.011, xf); };
  const hoop = (k, j) => seam(k, j, [0.02, 0], [0.98, 0]), along = (k, j, u = 0.5) => seam(k, j, [u, 0.02], [u, 0.98]);
  // panel lines follow the structure: a few frames and the long joints, not a grid
  for (const k of [6, 8, 10]) hoop(k, 1);
  for (const k of [2, 5, 10]) hoop(k, 2);
  for (const k of [2, 6, 9]) hoop(k, 3);
  for (const k of [7, 9]) along(k, 1, 0.42);
  along(9, 3);
  for (const k of [1, 5, 6, 9]) { hoop(k, 4); along(k, 4); }
  // one big heat shield aft of the shoulder, varied access hatches, each sized to its own facet
  const plates = [[9, 1, [0.08, 0.82], [0.12, 0.9], 'graphite', 0.014], [10, 1, [0.2, 0.8], [0.1, 0.9], 'graphite', 0.014], [8, 1, [0.62, 0.92], [0.34, 0.72], 'gunmetal', 0.012], [6, 0, [0.55, 0.88], [0.72, 0.92], 'gunmetal', 0.012],
    [7, 0, [0.38, 0.9], [0.5, 0.82], 'gunmetal', 0.012], [9, 0, [0.14, 0.72], [0.2, 0.85], 'graphite', 0.014], [9, 2, [0.16, 0.8], [0.12, 0.88], 'gunmetal', 0.014], [5, 2, [0.25, 0.72], [0.18, 0.82], 'graphite', 0.012]];
  for (const [k, j, u, v, m, h] of plates) plateOn('pan_g', 'airframe', FQ(k, j), j ? fuseOut(k)(FQ(k, j)) : [0, 1, 0], u, v, h, m, 0.05, xf);
  // belly: access plates clear of the bay doors
  for (const [k, u] of [[6, [0.1, 0.42]], [6, [0.55, 0.9]], [7, [0.2, 0.8]], [9, [0.12, 0.88]], [10, [0.15, 0.85]]]) plateOn('pan_b', 'airframe', FQ(k, 4), [0, -1, 0], u, [0.12, 0.88], 0.012, 'gunmetal', 0.05, xf);
  // nose: graphite chine bar, sensor window, chevrons on the shoulder
  for (const k of [1, 2]) stripOn('pan_c', 'airframe', FQ(k, 2), fuseOut(k)(FQ(k, 2)), [0.96, 0.05], [0.96, 0.95], 0.016, 'gunmetal', 0.008, xf);
  stripOn('sens', 'airframe', FQ(3, 2), fuseOut(3)(FQ(3, 2)), [0.8, 0.12], [0.8, 0.5], 0.012, 'glow', 0.008, xf);
  for (let i = 0; i < 3; i++) chevron('chev', 'airframe', FQ(1, 1), [s * 0, 1, 0.2], 0.55, 0.1 + i * 0.12, 0.33, 0.05, 0.04, 'signal', xf);
  plateOn('pan_c', 'airframe', FQ(4, 3), fuseOut(4)(FQ(4, 3)), [0.04, 0.16], [0.08, 0.95], 0.012, 'graphite', 0.04, xf);
  // flush dorsal intake ahead of the shoulder: a tapering ramp cut into the skin with a dark floor
  {
    const sd = `.${sd0}`, q = FQ(5, 1), n = facetNormal(q, fuseOut(5)(q)), P = (u, v, d) => add(facetPoint(q, u, v), scale(n, d)), tri = (d, g = 0) => [P(0.56, 0.1 + g, d), P(0.38 + g, 0.88, d), P(0.74 - g, 0.88, d)];
    hull(`naca_cut${sd}`, 'airframe', fxs(s, [...tri(0.03), ...tri(-0.07, 0.02)]), 'dark'); cut('fuselage', `naca_cut${sd}`);
    hull(`naca_in${sd}`, 'airframe', fxs(s, [...tri(-0.058, 0.03), ...tri(-0.08, 0.02)]), 'dark');
    stripOn('in_rim', 'airframe', q, fuseOut(5)(q), [0.37, 0.9], [0.75, 0.9], 0.012, 'graphite', 0.012, xf);
  }
  // side intake: a scoop in the flare under the shoulder, dark duct, grille, framed in graphite
  {
    const q = FQ(4, 3), o = fuseOut(4)(q), n = facetNormal(q, o), P = (u, v, d = 0) => add(facetPoint(q, u, v), scale(n, d));
    const sd = `.${s > 0 ? 'L' : 'R'}`, U0 = 0.2, U1 = 0.62, V0 = 0.1, V1 = 0.9;
    hull(`in_cut${sd}`, 'airframe', fxs(s, [P(U0, V0, 0.05), P(U1, V0, 0.05), P(U1, V1, 0.05), P(U0, V1, 0.05), P(U0 + 0.04, V0 + 0.1, -0.34), P(U1 - 0.04, V0 + 0.1, -0.34), P(U0 + 0.04, V1 - 0.02, -0.5), P(U1 - 0.04, V1 - 0.02, -0.5)]), 'dark'); cut('fuselage', `in_cut${sd}`);
    hull(`in_back${sd}`, 'airframe', fxs(s, [P(U0 + 0.02, V0 + 0.14, -0.3), P(U1 - 0.02, V0 + 0.14, -0.3), P(U0 + 0.02, V1, -0.5), P(U1 - 0.02, V1, -0.5), P(U0 + 0.02, V0 + 0.14, -0.36), P(U1 - 0.02, V0 + 0.14, -0.36), P(U0 + 0.02, V1, -0.56), P(U1 - 0.02, V1, -0.56)]), 'dark');
    for (let i = 1; i < 5; i++) { const v = V0 + 0.03 + (i * (V1 - V0 - 0.06)) / 5; addTo('in_grille', 'airframe', 'gunmetal', fxs(s, [P(U0 + 0.005, v - 0.012, -0.32), P(U1 - 0.005, v - 0.012, -0.32), P(U0 + 0.005, v + 0.012, -0.32), P(U1 - 0.005, v + 0.012, -0.32), P(U0 + 0.005, v - 0.012, -0.1), P(U1 - 0.005, v - 0.012, -0.1), P(U0 + 0.005, v + 0.012, -0.1), P(U1 - 0.005, v + 0.012, -0.1)])); }
    const rim = (a, b) => stripOn('in_rim', 'airframe', q, o, a, b, 0.016, 'graphite', 0.014, xf);
    rim([U0, V0], [U1, V0]); rim([U1, V0], [U1, V1]); rim([U1, V1], [U0, V1]); rim([U0, V1], [U0, V0]);
    stripOn('in_glow', 'airframe', q, o, [U0 + 0.02, V0 + 0.015], [U1 - 0.02, V0 + 0.015], 0.005, 'glow', 0.018, xf);
  }
  // bolts round the pivot collar
  O('solid', 'add_solid', { name: `pv_bolts${s > 0 ? '.L' : '.R'}`, kind: 'cylinder', from: [s * (WING.x + 0.285), 3.115, WING.z], to: [s * (WING.x + 0.285), 3.135, WING.z], radius: 0.014, segments: 6, bone: 'airframe', ...M('steel'), pattern: { count: 10, axis: 'y', center: [s * WING.x, 3.1, WING.z] } });
}
// radome tip, dorsal blades, dorsal louvres (the auxiliary inlet behind the canopy), upper sensor
hull('radome', 'airframe', [...RINGS[0].map((p) => [p[0] * 1.02, p[1] + (p[1] - 2.3) * 0.02, p[2] + 0.004]), ...RINGS[0].map((p, i) => { const q = lerp(RINGS[0][i], RINGS[1][i], 0.42); return [q[0] * 1.012, 2.3 + (q[1] - 2.3) * 1.012, q[2]]; })], 'graphite');
O('solid', 'add_solid', { name: 'louvres', kind: 'hull', points: r5([[-0.42, 3.21, 2.2], [0.42, 3.21, 2.2], [-0.42, 3.21, 2.13], [0.42, 3.21, 2.13], [-0.42, 3.27, 2.14], [0.42, 3.27, 2.14], [-0.42, 3.27, 2.09], [0.42, 3.27, 2.09]]), bone: 'airframe', ...M('gunmetal'), pattern: { count: 7, step: [0, 0.003, -0.15] } });
for (const [nm, z, h] of [['blade_a', 0.25, 0.3], ['blade_b', -2.62, 0.2]]) hull(nm, 'airframe', [[-0.012, 3.24, z], [0.012, 3.24, z], [-0.012, 3.2, z - 0.42], [0.012, 3.2, z - 0.42], [-0.005, 3.24 + h, z - 0.32], [0.005, 3.24 + h, z - 0.32], [-0.005, 3.24 + h, z - 0.4], [0.005, 3.24 + h, z - 0.4]], 'graphite');
hull('dorsal_eye', 'airframe', [[-0.09, 3.235, -2.32], [0.09, 3.235, -2.32], [-0.09, 3.235, -2.48], [0.09, 3.235, -2.48], [-0.05, 3.3, -2.36], [0.05, 3.3, -2.36], [-0.05, 3.3, -2.45], [0.05, 3.3, -2.45]], 'glow');
hull('chin_eye', 'airframe', [[-0.14, belly(5.9) - 0.0, 6.02], [0.14, belly(5.9) - 0.0, 6.02], [-0.14, belly(5.9), 5.78], [0.14, belly(5.9), 5.78], [-0.08, belly(5.9) - 0.09, 5.97], [0.08, belly(5.9) - 0.09, 5.97], [-0.08, belly(5.9) - 0.09, 5.84], [0.08, belly(5.9) - 0.09, 5.84]].map((p) => [p[0], p[1] + 0.08, p[2]]), 'gunmetal');
hull('chin_lens', 'airframe', [[-0.05, belly(5.9) + 0.0, 5.985], [0.05, belly(5.9), 5.985], [-0.05, belly(5.9), 5.92], [0.05, belly(5.9), 5.92], [-0.035, belly(5.9) - 0.022, 5.975], [0.035, belly(5.9) - 0.022, 5.975], [-0.035, belly(5.9) - 0.022, 5.925], [0.035, belly(5.9) - 0.022, 5.925]], 'glow');

// wings: spar seam, one access panel, one walkway mark, cyan formation strip, fence
const wq = (s0, s1, f0, f1, side = 1) => [wingPt(s0, f0, side), wingPt(s1, f0, side), wingPt(s1, f1, side), wingPt(s0, f1, side)];
for (const [sd, s] of SIDES) {
  const b = `wing.${sd}`, xf = (p) => fx(s, p), up = [0, 1, 0];
  stripOn(`wseam.${sd}`, b, wq(0.1, 0.8, 0.13, 0.4), up, [0, 1], [1, 1], 0.008, 'graphite', 0.008, xf);
  for (const a of [0.32, 0.56]) stripOn(`wseam.${sd}`, b, wq(a, a + 0.001, 0.13, 0.4), up, [0, 0.02], [0, 0.98], 0.008, 'graphite', 0.008, xf);
  plateOn(`wplate.${sd}`, b, wq(0.3, 0.54, 0.44, 0.66), up, [0.04, 0.96], [0.05, 0.95], 0.012, 'graphite', 0.03, xf);
  plateOn(`wplate.${sd}`, b, wq(0.6, 0.74, 0.16, 0.34), up, [0.05, 0.95], [0.06, 0.94], 0.012, 'gunmetal', 0.03, xf);
  stripOn(`wglow.${sd}`, b, wq(0.765, 0.775, 0.14, 0.38), up, [0.5, 0.05], [0.5, 0.95], 0.008, 'glow', 0.012, xf);
  for (let k = 0; k < 3; k++) chevron(`wchev.${sd}`, b, wq(0.6, 0.76, 0.42, 0.68), up, 0.5, 0.12 + k * 0.26, 0.42, 0.14, 0.09, 'signal', xf);
  hull(`fence.${sd}`, b, fxs(s, [wingPt(0.58, 0.135, 1), wingPt(0.58, 0.5, 1), add(wingPt(0.58, 0.16, 1), [0, 0.1, 0]), add(wingPt(0.58, 0.42, 1), [0, 0.08, 0])].flatMap((p) => [add(p, [0.012, 0, 0]), add(p, [-0.012, 0, 0])])), 'gunmetal');
  stripOn(`fseam.${sd}`, `flap.${sd}`, [wingPt(S_FLAP[0], 0.76, 1), wingPt(S_FLAP[1], 0.76, 1), wingPt(S_FLAP[1], 0.98, 1), wingPt(S_FLAP[0], 0.98, 1)], up, [0.5, 0.05], [0.5, 0.95], 0.008, 'graphite', 0.008, xf);
  // nacelle: one dark heat shield low on the outboard side, long joints every third flat, a forward band, chevrons on top, cyan line, small outboard strake
  const nb = `nacelle.${sd}`, ri = (i, k) => nacRing(i)[((k % NAC_N) + NAC_N) % NAC_N], nq = (i, k) => [ri(i, k), ri(i, k + 1), ri(i + 1, k + 1), ri(i + 1, k)];
  const nOut = (q) => { const c = scale(add(q[0], q[2]), 0.5); return [c[0] - NAC[0], c[1] - NAC[1], 0]; };
  for (const k of [10, 11, 0]) plateOn(`nshroud.${sd}`, nb, nq(3, k), nOut(nq(3, k)), [0.03, 0.97], [0.12, 0.86], 0.012, 'graphite', 0.03, xf);
  for (const k of [4, 5]) plateOn(`nshroud.${sd}`, nb, nq(2, k), nOut(nq(2, k)), [0.08, 0.92], [0.55, 0.85], 0.012, 'gunmetal', 0.03, xf);
  for (let k = 0; k < NAC_N; k += 3) { stripOn(`nseam.${sd}`, nb, nq(2, k), nOut(nq(2, k)), [0, 0.02], [0, 0.98], 0.007, 'graphite', 0.008, xf); stripOn(`nseam.${sd}`, nb, nq(3, k), nOut(nq(3, k)), [0, 0.02], [0, 0.98], 0.007, 'graphite', 0.008, xf); }
  for (let k = 0; k < NAC_N; k++) stripOn(`nseam.${sd}`, nb, nq(1, k), nOut(nq(1, k)), [0.02, 0.9], [0.98, 0.9], 0.007, 'graphite', 0.008, xf);
  for (const k of [2, 3]) for (let j = 0; j < 3; j++) chevron(`nchev.${sd}`, nb, nq(1, k), nOut(nq(1, k)), 0.5, 0.18 + j * 0.2, 0.42, 0.07, 0.06, 'signal', xf);
  stripOn(`nglow.${sd}`, nb, nq(2, 6), nOut(nq(2, 6)), [0.5, 0.08], [0.5, 0.92], 0.012, 'glow', 0.012, xf);
  stripOn(`nglow.${sd}`, nb, nq(2, 0), nOut(nq(2, 0)), [0.5, 0.08], [0.5, 0.92], 0.012, 'glow', 0.012, xf);
  hull(`strake.${sd}`, nb, fxs(s, [[NAC[0] + 0.6, NAC[1] + 0.03, NACZ(-0.5)], [NAC[0] + 0.6, NAC[1] - 0.03, NACZ(-0.5)], [NAC[0] + 0.58, NAC[1] + 0.03, NACZ(-1.45)], [NAC[0] + 0.58, NAC[1] - 0.03, NACZ(-1.45)], [NAC[0] + 0.7, NAC[1] + 0.012, NACZ(-1.15)], [NAC[0] + 0.7, NAC[1] - 0.012, NACZ(-1.15)], [NAC[0] + 0.7, NAC[1] + 0.012, NACZ(-1.5)], [NAC[0] + 0.7, NAC[1] - 0.012, NACZ(-1.5)]]), 'graphite');
  // exhaust petals round the nacelle nozzle
  hull(`petal.${sd}`, nb, fxs(s, [[NAC[0] - 0.1, NAC[1] + 0.455, NACZ(-1.9)], [NAC[0] + 0.1, NAC[1] + 0.455, NACZ(-1.9)], [NAC[0] - 0.1, NAC[1] + 0.47, NACZ(-1.9)], [NAC[0] + 0.1, NAC[1] + 0.47, NACZ(-1.9)], [NAC[0] - 0.075, NAC[1] + 0.425, NACZ(-2.2)], [NAC[0] + 0.075, NAC[1] + 0.425, NACZ(-2.2)], [NAC[0] - 0.075, NAC[1] + 0.44, NACZ(-2.2)], [NAC[0] + 0.075, NAC[1] + 0.44, NACZ(-2.2)]]), 'gunmetal', { pattern: { count: 12, axis: 'z', center: fx(s, NAC) } });
}

// ---------- mass budget ----------
// What the aircraft weighs and where, by named item, each carried on the bone it rides on. The CG of the balance test comes from this list, not from the solids
// (the modelled fuselage is a solid block, so its volume says nothing about the mass). Figures are sized for a ~17 t VTOL fighter; `fuel` items are what burns off.
export const MASS = [];
const kg = (name, m, b, at, o = {}) => MASS.push({ name, kg: m, bone: b, at: r5(at), ...o });
const wingPlan = (() => { const P = [LE0, LE1, TE1, TE0]; let A = 0, cu = 0, cv = 0; P.forEach((a, i) => { const b = P[(i + 1) % 4], c = a[0] * b[1] - b[0] * a[1]; A += c; cu += (a[0] + b[0]) * c; cv += (a[1] + b[1]) * c; }); return { area: Math.abs(A) / 2, c: [WING.x + cu / (3 * A), WING.y, WING.z + cv / (3 * A)] }; })();
kg('forward fuselage', 430, 'airframe', [0, 2.35, 5.4], { group: 'structure' }); kg('centre fuselage, forward', 760, 'airframe', [0, 2.6, 2.6], { group: 'structure' }); kg('centre fuselage, wing box', 1050, 'airframe', [0, 2.6, 0.2], { group: 'structure' }); kg('aft fuselage', 690, 'airframe', [0, 2.6, -2.9], { group: 'structure' });
kg('avionics and radar', 400, 'airframe', [0, 2.3, 6.0], { group: 'systems' }); kg('hydraulics and environmental', 260, 'airframe', [0, 2.4, 1.6], { group: 'systems' }); kg('pilot and seat', 200, 'airframe', [0, 2.8, 3.9], { group: 'crew' }); kg('canopy', 90, 'canopy', [0, 3.3, 4.2], { group: 'structure' });
kg('core engine', 1700, 'airframe', [0, 2.44, -3.0], { group: 'engines' }); kg('tail duct', 180, 'airframe', [0, 2.44, -4.3], { group: 'engines' }); kg('swivel 1', 90, 'sw1', [0, DUCT_Y, (SW_Z0 + SW_Z1) / 2], { group: 'engines' }); kg('swivel 2', 100, 'sw2', [0, DUCT_Y, (SW_Z1 + SW_Z2) / 2], { group: 'engines' }); kg('nozzle', 130, 'sw3', [0, DUCT_Y, (SW_Z2 + SW_EXIT) / 2], { group: 'engines' });
kg('forward tank', 1300, 'airframe', [0, 2.75, 1.7], { fuel: true, group: 'fuel' }); kg('main tank', 2700, 'airframe', [0, 2.75, 0.4], { fuel: true, group: 'fuel' }); kg('aft tank', 1200, 'airframe', [0, 2.75, -0.9], { fuel: true, group: 'fuel' });
kg('nose gear strut', 55, 'ng', [0, 1.98, 5.0], { group: 'gear' }); kg('nose gear oleo', 30, 'ng_oleo', [0, 1.98, 4.3], { group: 'gear' }); kg('nose wheels', 50, 'ng_wheel', [0, 1.98, 5.36 - GEARS.ng.L0], { group: 'gear' });
for (const [sd, s] of SIDES) {
  const X = (p) => fx(s, p);
  kg(`boom and fin ${sd}`, 230, 'airframe', X([1.15, 2.8, -5.0]), { group: 'structure' }); kg(`tailplane ${sd}`, 70, `stab.${sd}`, X([2.0, STAB.y, -5.7]), { group: 'structure' });
  kg(`wing ${sd}`, 520, `wing.${sd}`, X(wingPlan.c), { group: 'structure' }); kg(`wing tank ${sd}`, 210, `wing.${sd}`, X(wingPlan.c), { fuel: true, group: 'fuel' });
  kg(`flap and elevon ${sd}`, 70, `wing.${sd}`, X(add(wingPlan.c, [0.2, 0, -0.8])), { group: 'structure' });
  kg(`pylon ${sd}`, 170, `pylon.${sd}`, X(add(PYLON, [0.3, 0, 0.7])), { group: 'nacelle' }); kg(`engine ${sd}`, 960, `nacelle.${sd}`, X(add(NAC, [0, 0, -0.1])), { group: 'nacelle' }); kg(`cowl ${sd}`, 230, `nacelle.${sd}`, X(NAC), { group: 'nacelle' }); kg(`fan ${sd}`, 150, `fan.${sd}`, X(add(NAC, [0, 0, FAN_Z])), { group: 'nacelle' });
  kg(`main strut ${sd}`, 130, `mg.${sd}`, X(add(GEAR_M_P, [-0.5, 0, 0])), { group: 'gear' }); kg(`main oleo ${sd}`, 60, `mg_oleo.${sd}`, X(add(GEAR_M_P, [-1.3, 0, 0])), { group: 'gear' }); kg(`main wheels ${sd}`, 100, `mg_wheel.${sd}`, X(add(GEAR_M_P, [-GEARS[`mg.${sd}`].L0, 0, 0])), { group: 'gear' });
  kg(`bay doors ${sd}`, 45, `mdoor_b.${sd}`, X([1.75, 1.9, GEAR_M_P[2]]), { group: 'structure' });
}

// ---------- swivel kinematics: keep the nozzle axis in the vertical plane ----------
export function swivelAt(sv) {
  const phi = -180 * sv, q2 = quatAxisAngle(A2, phi * DEG), d0 = quatRotate(q2, U_AFT);
  // turn about the duct axis until the deflection points straight down
  const tr = norm([d0[0], d0[1], 0]);
  const t1 = sv < 1e-4 ? 0 : signedAngle(tr, [0, -1, 0], U_AFT);
  const q1 = quatAxisAngle(U_AFT, t1 * DEG), d = quatRotate(q1, d0), delta = Math.atan2(-d[1], -d[2]) / DEG;
  const target = quatAxisAngle([1, 0, 0], -delta * DEG), rem = quatMul(quatInv(quatMul(q1, q2)), target);
  let t3 = (2 * Math.atan2(dot(rem.slice(0, 3), U_AFT), rem[3])) / DEG; if (t3 > 180) t3 -= 360; if (t3 < -180) t3 += 360;
  return { t1, phi, t3, delta };
}

// ---------- clips ----------
const smooth = (u) => { const x = Math.max(0, Math.min(1, u)); return x * x * x * (x * (6 * x - 15) + 10); };
const TAU = 2 * Math.PI;
const rt = (x) => Math.round(x * 1e4) / 1e4;
const ST_CRUISE = { wing: SWEEP_CRUISE, flap: 0, slat: 0, elevon: 0, rudder: 0, nacelle: 0, sw: 0, tdoor: 0, gear: 0, ngear: 0, door: 0, ndoor: 0, oleo: 0, noleo: 0, canopy: 0, plume: 0.82, pitch: 0, roll: 0, y: H_CRUISE, abrake: 0, stab: 0 };
const ST_HOVER = { ...ST_CRUISE, wing: SWEEP_HOVER, flap: FLAP_HOVER, slat: SLAT_HOVER, nacelle: NAC_HOVER, sw: 1, tdoor: TAIL_DOOR_OPEN, gear: 1, ngear: 1, door: 1, ndoor: 1, oleo: 1, noleo: 1, plume: 1, y: H_HOVER };
// a program: {channel: [[t0, t1, value], ...]} moves in order, smoothstep; sides add per-channel offsets via fns
function prog(start, moves) {
  const out = {};
  for (const k of Object.keys(start)) { const seg = moves[k] || []; out[k] = (t) => { let v = start[k]; for (const [a, b, to] of seg) { if (t >= b) v = to; else if (t > a) { v = v + (to - v) * smooth((t - a) / (b - a)); break; } else break; } return v; }; }
  return out;
}
// main oleo extension that puts the wheel on the ground at this height and pitch, or full droop in the air
const contactE = (g, ry, pitchDeg) => { const p = pitchDeg * DEG, c = Math.cos(p), sn = Math.sin(p); const y = CG[1] + (g.Rw - ry - CG[1] - (g.P[2] - CG[2]) * sn) / c; return Math.max(0, Math.min(g.E, g.P[1] - y - g.L0)); };
function spinKeys(omega, D, step) { const n = Math.round(D / step); let I = 0; const I2 = [0]; for (let i = 1; i <= n; i++) { I += ((omega(((i - 1) * D) / n) + omega((i * D) / n)) / 2) * (D / n); I2.push(I); } const turns = Math.max(0, Math.round(I)); return I2.map((v, i) => [rt((i * D) / n), rt(I > 0 ? (v / I) * turns * 360 : 0)]); }

function makeClip(name, D, loop, P, extra = {}) {
  const st = extra.step || 1 / 15, n = Math.round(D / st), times = Array.from({ length: n + 1 }, (_, i) => (i * D) / n);
  const keys = {}, K = (b, f) => { keys[b] = times.map((t) => [rt(t), rt(f(t))]); }, flat = (k) => { for (const b of Object.keys(keys)) { const a = keys[b]; if (a.every((q) => Math.abs(q[1] - a[0][1]) < 1e-4)) keys[b] = [[0, a[0][1]]]; } return k; };
  const trim = extra.trim || {}, T = (c, side) => (t) => (trim[c] ? trim[c](t, side) - trim[c](0, side) : 0), V = (c, side = 1) => (t) => P[c](t) + T(c, side)(t);
  // plumes stop short of the ground: each slide is limited by the height of its nozzle above y = 0
  const GROUND = 0.06, nacPlume = (s) => (t) => { const a = V('nacelle', s)(t) * DEG; return Math.max(0, Math.min(V('plume', s)(t) * PLUME_OUT, (V('y')(t) + NAC[1] - GROUND) / Math.max(Math.sin(a), 0.1) - 2.08)); };
  const tailPlume = (t) => { const d = V('plume')(t) * PLUME_OUT; if (V('sw')(t) < 0.5) return d; const room = V('y')(t) + DUCT_Y - (SW_Z1 - SW_Z2) - 1.0 - Math.max(0, (CG[2] - SW_Z1) * Math.sin(V('pitch')(t) * DEG)) - GROUND; return Math.max(0, Math.min(d, room)); };
  for (const [sd, s] of SIDES) {
    K(`wing.${sd}`, V('wing', s)); K(`flap.${sd}`, V('flap', s)); K(`slat.${sd}`, V('slat', s)); K(`elevon.${sd}`, V('elevon', s)); K(`stab.${sd}`, V('stab', s)); K(`abrake.${sd}`, (t) => V('abrake', s)(t) * ABRAKE_OPEN);
    K(`rudder.${sd}`, V('rudder', s)); K(`nacelle.${sd}`, V('nacelle', s)); K(`tdoor.${sd}`, V('tdoor', s)); K(`plume.${sd}`, nacPlume(s));
    K(`mdoor_a.${sd}`, (t) => P.door(t) * DOOR_A_OPEN); K(`mdoor_b.${sd}`, (t) => P.door(t) * DOOR_B_OPEN); K(`ndoor.${sd}`, (t) => P.ndoor(t) * NOSE_DOOR_OPEN);
    const g = GEARS[`mg.${sd}`], dep = (t) => P.gear(t) * GEAR_DEPLOY;
    K(`mg.${sd}`, dep);
    const e = (t) => { const air = P.oleo(t) * g.E; return extra.contact ? Math.min(air, contactE(g, P.y(t), P.pitch(t))) : air; };
    K(`mg_oleo.${sd}`, e);
    K(`mg_bu.${sd}`, (t) => g.braceAng(dep(t)).u); K(`mg_bl.${sd}`, (t) => g.braceAng(dep(t)).l);
    K(`mg_tu.${sd}`, (t) => g.tqAng(e(t)).u); K(`mg_tl.${sd}`, (t) => g.tqAng(e(t)).l);
  }
  const g = GEARS.ng, dep = (t) => P.ngear(t) * GEAR_DEPLOY, e = (t) => { const air = P.noleo(t) * g.E; return extra.contact ? Math.min(air, contactE(g, P.y(t), P.pitch(t))) : air; };
  K('ng', dep); K('ng_oleo', e); K('ng_bu', (t) => g.braceAng(dep(t)).u); K('ng_bl', (t) => g.braceAng(dep(t)).l); K('ng_tu', (t) => g.tqAng(e(t)).u); K('ng_tl', (t) => g.tqAng(e(t)).l);
  K('canopy', V('canopy')); K('plume_t', tailPlume);
  K('body_pitch', V('pitch')); K('body_roll', V('roll'));
  K('sw1', (t) => swivelAt(V('sw')(t)).t1); K('sw2', (t) => swivelAt(V('sw')(t)).phi); K('sw3', (t) => swivelAt(V('sw')(t)).t3);
  flat();
  const fan = spinKeys(extra.omega, D, 1 / 30);
  for (const [sd] of SIDES) keys[`fan.${sd}`] = fan;
  // on the ground the body pitches about the main wheels, not about the CG: root z takes out the sideways travel the pitch pivot would give them
  const gm = GEARS['mg.L'], mainE = (t) => { const air = P.oleo(t) * gm.E; return Math.min(air, contactE(gm, P.y(t), P.pitch(t))); };
  const rootZ = (t) => { if (!extra.contact) return 0; const p = V('pitch')(t) * DEG, dy = gm.P[1] - gm.L0 - mainE(t) - CG[1], dz = gm.P[2] - CG[2]; return -(dz * (Math.cos(p) - 1) - dy * Math.sin(p)); };
  const root = times.map((t) => [rt(t), [0, rt(V('y')(t)), rt(rootZ(t))]]);
  O('clip', 'add_clip', { name, duration: D, loop, interp: 'smooth', keys, root });
}
const sn = (t, D, k = 1, ph = 0) => Math.sin((TAU * k * t) / D + ph);
const lerpF = (a, b, t0, t1) => (t) => a + (b - a) * smooth((t - t0) / (t1 - t0));

// cruise: trimmed flight, surfaces breathing
{
  const D = 6, P = prog(ST_CRUISE, {});
  makeClip('cruise', D, true, P, { omega: () => REV.cruise, trim: {
    pitch: (t) => 0.25 * sn(t, D), roll: (t) => 0.7 * sn(t, D, 1, 1.1), y: (t) => 0.12 * sn(t, D, 2, 0.4),
    elevon: (t, s) => 2.2 * sn(t, D, 1, 0.5) + s * 1.8 * sn(t, D, 1, 1.5), stab: (t) => 1.4 * sn(t, D, 1, 0.5), rudder: (t, s) => 1.6 * sn(t, D, 1, 2.2) * 1,
    flap: (t) => 0.8 * (1 + sn(t, D, 2, -1.2)) * 0.5, plume: (t) => 0.03 * sn(t, D, 6),
  } });
}
// to_hover: slow (airbrakes out, fans back), sweep, tilt, tail door, nozzle, bay doors, gear
{
  const D = 10.5;
  const P = prog(ST_CRUISE, {
    abrake: [[0.1, 1.1, 1], [3.5, 4.8, 0]], pitch: [[0.3, 1.8, 6], [4.0, 8.0, 0]], stab: [[0.2, 1.3, -6], [3.2, 4.6, 0]], y: [[1.0, 10.0, H_HOVER]],
    elevon: [[0.2, 1.2, -7], [3.0, 4.6, 0]],
    wing: [[1.7, 3.9, SWEEP_HOVER]], slat: [[3.5, 4.6, SLAT_HOVER]], flap: [[3.7, 5.0, FLAP_HOVER]],
    nacelle: [[3.4, 6.1, NAC_HOVER]], tdoor: [[5.2, 6.7, TAIL_DOOR_OPEN]], sw: [[6.3, 8.0, 1]],
    door: [[7.6, 9.1, 1]], ndoor: [[7.6, 9.1, 1]], gear: [[8.75, 10.2, 1]], ngear: [[8.8, 10.15, 1]], oleo: [[8.9, 10.4, 1]], noleo: [[8.9, 10.4, 1]], plume: [[0, 1.2, 0.5], [5.5, 8.0, 1]],
  });
  makeClip('to_hover', D, false, P, { omega: (t) => REV.cruise + (REV.slow - REV.cruise) * smooth((t - 0.1) / 1.2) + (REV.hover - REV.slow) * smooth((t - 3.2) / 3) });
}
// hover: station keeping, differential nacelle trim, nozzle trim
{
  const D = 4, P = prog(ST_HOVER, {});
  makeClip('hover', D, true, P, { omega: () => REV.hover, trim: {
    y: (t) => 0.09 * sn(t, D, 1, 0.3) - 0.09 * Math.sin(0.3), pitch: (t) => 0.5 * sn(t, D), roll: (t) => 0.6 * sn(t, D, 1, 1.6) - 0.6 * Math.sin(1.6),
    nacelle: (t, s) => 0.9 * sn(t, D) + s * 0.55 * sn(t, D, 1, 1.6) - s * 0.55 * Math.sin(1.6), sw: (t) => -0.006 * (1 - Math.cos((TAU * t) / D)),
    elevon: (t, s) => s * 4 * sn(t, D, 1, 1.6) - s * 4 * Math.sin(1.6) + 2.5 * sn(t, D), stab: (t) => 2.2 * sn(t, D), rudder: (t) => 2.5 * sn(t, D, 2), plume: (t) => -0.04 * (1 - Math.cos((TAU * 2 * t) / D)),
  } });
}
// land: descends, mains first, nose settles, oleos absorb, engines spool down
export const LAND = { touch: 4.5 };
{
  const D = 7;
  const yf = (t) => { // descent, then compress and settle
    const a = 8 + (0.22 - 8) * smooth((t - 0) / 4.5); if (t <= 4.5) return a;
    const u = t - 4.5; return 0.22 * Math.exp(-3.6 * u) * Math.cos(5.2 * u) - 0.05 * Math.exp(-1.7 * u) * Math.sin(3.3 * u) * 0 + 0 * u;
  };
  const P = prog({ ...ST_HOVER }, { pitch: [[2.4, 4.0, 2.0], [4.8, 5.9, 0]], flap: [[5.8, 6.9, 10]], slat: [[5.8, 6.9, 0]], plume: [[4.6, 5.4, 0]] });
  P.y = (t) => { const end = yf(D); return yf(t) - end * smooth((t - 5.2) / (D - 5.2)); };
  makeClip('land', D, false, P, { contact: true, omega: (t) => REV.idle + (REV.hover - REV.idle) * (1 - smooth((t - 4.2) / 2.6)) });
}
// parked: engines stop, canopy opens
const ST_GROUND = { ...ST_HOVER, y: 0, pitch: 0, flap: 10, slat: 0, plume: 0, canopy: 0 };
{
  const D = 5, P = prog(ST_GROUND, { canopy: [[1.8, 4.2, CANOPY_OPEN]], elevon: [[0.6, 1.2, 6], [1.2, 1.8, -6], [1.8, 2.4, 0]], stab: [[0.6, 1.2, 8], [1.2, 1.8, -8], [1.8, 2.4, 0]], rudder: [[2.4, 3.0, 8], [3.0, 3.6, 0]] });
  makeClip('parked', D, false, P, { contact: true, omega: (t) => REV.idle * (1 - smooth(t / 2.2)) });
}
// takeoff: canopy shuts, engines spool, wheels unload, climb, gear up
{
  const D = 8;
  const P = prog({ ...ST_GROUND, canopy: CANOPY_OPEN }, {
    canopy: [[0, 1.3, 0]], flap: [[1.3, 2.3, FLAP_HOVER]], slat: [[1.3, 2.3, SLAT_HOVER]], plume: [[1.4, 3.0, 1]], y: [[2.6, 7.6, H_HOVER]],
    pitch: [[3.6, 4.6, 1.5], [6.2, 7.6, 0]], gear: [[4.6, 6.15, 0]], ngear: [[4.6, 6.05, 0]], oleo: [[4.4, 6.0, 0]], noleo: [[4.4, 6.0, 0]], door: [[6.2, 7.7, 0]], ndoor: [[6.1, 7.6, 0]],
  });
  makeClip('takeoff', D, false, P, { contact: true, omega: (t) => REV.hover * smooth((t - 0.8) / 2.2) });
}
// to_cruise: nozzle stows, nacelles level, wings sweep, climb away
{
  const D = 8.5;
  const P = prog({ ...ST_HOVER, gear: 0, ngear: 0, oleo: 0, noleo: 0, door: 0, ndoor: 0 }, {
    sw: [[0.4, 2.1, 0]], tdoor: [[2.0, 3.5, 0]], stab: [[0.8, 2.4, 4], [3.0, 4.6, -3], [5.8, 8.0, 0]], nacelle: [[1.2, 4.8, 0]], flap: [[4.0, 5.4, 0]], slat: [[4.2, 5.2, 0]],
    wing: [[3.9, 6.9, SWEEP_CRUISE]], y: [[0.6, 8.2, H_CRUISE]], pitch: [[0.8, 2.4, -3.5], [3.0, 4.6, 5], [5.8, 8.0, 0]], plume: [[6.5, 8, 0.82]],
  });
  makeClip('to_cruise', D, false, P, { omega: (t) => REV.hover + (REV.cruise - REV.hover) * smooth((t - 3) / 4) });
}

// ---------- mechanical audit (check): parts meant to nest, and what must hold ----------
{
  const al = (a, b, max, why) => O('solid', 'allow_overlap', { a, b, why, ...(max ? { max } : {}) });
  for (const g of ['mg', 'ng']) {
    for (const a of ['tu_s', 'tl_s']) for (const b of ['tpin_', 'tk']) al(`${g}_${a}*`, `${g}_${b}*`, 40, 'torque link ends on their pins');
    for (const a of ['bu_s', 'bl_s']) for (const b of ['cpin', 'apin', 'bk', 'bu_s', 'bl_s', 'clug']) al(`${g}_${a}*`, `${g}_${b}*`, 90, 'brace links on their pins');
    al(`${g}_tr*`, `${g}_brg_*`, 60, 'trunnion in its bearing');
  }
  for (const b of ['flap', 'elevon', 'slat', 'rudder']) al('hfit*', `${b}_s*`, 200, 'hinge pins and fitting tips inside the nose of the surface they carry');
  al('mdoor_*_hinge*', 'mdoor_*_s*', null, 'door piano hinge along the door edge'); al('ndoor_hinge*', 'ndoor_s*', null, 'door piano hinge along the door edge');
  al('fan_shaft*', 'core*', null, 'fan shaft in the centre body');
  O('clip', 'mech_audit', { root: ['fuselage'], free: ['plume*'], ground: { y: 0, tol: 0.01, skip: ['plume*'] },
    chains: [['cruise', 'to_hover'], ['to_hover', 'hover'], ['hover', 'land'], ['land', 'parked'], ['parked', 'takeoff'], ['takeoff', 'to_cruise'], ['to_cruise', 'cruise']] });
}
// ---------- write ----------
const ops = [...L.mat, ...L.bone, ...L.joint, ...L.cons, ...L.solid, ...L.clip];
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scifi_vtol.gen.mjs')) {
  fs.writeFileSync(new URL('../models/scifi_vtol.rig.json', import.meta.url), JSON.stringify({ format: 'rig-forge/1', name: 'scifi_vtol', ops }));
  console.log(`ops ${ops.length}, bones ${L.bone.length}, solids ${L.solid.filter((o) => o.op === 'add_solid').length - L.solid.filter((o) => o.op === 'boolean').length} net, clips ${L.clip.length}`);
}
export const INFO = { NAC, PYLON, SW0, SW1, SW2, SW_EXIT, GEARS, H_HOVER, H_CRUISE, SWEEP_CRUISE, SWEEP_HOVER, NAC_HOVER, TAIL_DOOR_OPEN, DOOR_A_OPEN, DOOR_B_OPEN, NOSE_DOOR_OPEN, CANOPY_OPEN, BAY, ND, FLAP_HOVER, WING, wingPlan, POD, NAC_OFF, RAIL_R, T_ROOT, T_TIP, STAB, ABRAKE_OPEN, REV, ELEVON_C: [WING.x + wingUV((S_ELEVON[0] + S_ELEVON[1]) / 2, 0.85)[0], WING.y, WING.z + wingUV((S_ELEVON[0] + S_ELEVON[1]) / 2, 0.85)[1]] };
