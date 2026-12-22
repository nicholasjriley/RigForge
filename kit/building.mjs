// Building parts for generator scripts: what the nine forked *_bldg_kit.mjs files each re-implemented (plates placed by a
// basis, windows, awnings, bulbs, a door with its walk-out lane and paired open / close clips, a turret that checks its
// own swept radius against the footprint, sign text, key-shape helpers, rock hulls), on the doc builder `K` from
// kit/mech.mjs createDoc. Check here before writing a helper in a building generator.
//
//   import { createDoc } from '../kit/mech.mjs';
//   import { BLDG, block, faceBasis, windowPane, awning, door, turret, buildingContract } from '../kit/building.mjs';
//   const K = createDoc('depot', { palette: BLDG.colors, prefix: 'dp_', order: 'kind', maxTris: 20000 });
//   K.materials(BLDG.materials);
//   K.bone('root', null, [0, 0, 0], [0, 1, 0]);
//   block(K, 'walls', 'root', [-3, 3], [0.3, 4], [-3, 3], 'wall');
//   const D = door(K, 'door', 'root', [0, 0.3, 3], { width: 2, height: 2.6, cut: ['walls'] });   // lane + open / close
//   const T = turret(K, 'root', [0, 4, 0], { radius: 0.9, footprint: [8, 8] });                    // throws if it sweeps outside
//   K.O('contract', buildingContract({ footprint: [8, 8], height: [5, 7], doors: [D], turret: T, clips: { idle: 4 } }));
//
// Conventions: metres, +Y up, the building faces +Z (units leave through doors along +Z: the contract's lanes run that
// way). A wall face is given by a point on it and a basis: u (along the face) and v (up the face); its outward normal
// is u x v. faceBasis('z') gives the basis of an axis-aligned face. Colours are palette names, as in mech.mjs.
import { r5, RT, add, sub, scale, norm, cross, dot, len, axisVec, perp, DEG, TAU, stage } from './mech.mjs';
import { textPolygons } from '../core/font.js';

// ---------- the look: a neutral building palette (pass your own to createDoc; the parts take material names) ----------
export const BLDG = {
  colors: { wall: '#b9b2a2', trim: '#6f6a60', roof: '#5b3f38', dark: '#2a2c30', door: '#55606b', lamp: '#f4d58a', glow: '#ffd27a', signal: '#e8622a', cream: '#efe8d6', stone: '#8d8a82', steel: '#8b929b', gunmetal: '#4a5058', graphite: '#2c3036' },
  materials: [['wall', 'paint', { rough: 0.8, metal: 0 }], ['trim', 'paint', { rough: 0.7, metal: 0 }], ['roof', 'paint', { rough: 0.85, metal: 0 }], ['dark', 'paint', { rough: 0.6, metal: 0.1 }],
    ['door', 'paint', { rough: 0.55, metal: 0.3 }], ['lamp', 'glow', { emissive: 'lamp', glow: 1.2 }], ['glow', 'glow', { emissive: 'glow', glow: 2.2 }], ['signal', 'paint', { rough: 0.5, metal: 0.05 }],
    ['cream', 'paint', { rough: 0.75, metal: 0 }], ['stone', 'paint', { rough: 0.95, metal: 0 }], ['steel', 'brushed', { rough: 0.35, metal: 0.9 }], ['gunmetal', 'steel', { rough: 0.48, metal: 0.75 }], ['graphite', 'paint', { rough: 0.55, metal: 0.25 }]],
};

// ---------- placing by a basis ----------
// {U, V, N}: u normalised, v made square to it, N = u x v (the face's outward normal)
export const frame = (u, v) => { const U = norm(axisVec(u)), N = norm(cross(U, axisVec(v))), V = cross(N, U); return { U, V, N }; };
// the basis {u, v, n} (an object, not an array) of an upright wall face looking along `facing` ('z', '-x', a vector): u runs to the viewer's right, v is up, n points out of the face
export function faceBasis(facing = 'z') {
  const N = norm(axisVec(facing));
  if (Math.abs(N[1]) > 0.999) return { u: [1, 0, 0], v: N[1] > 0 ? [0, 0, -1] : [0, 0, 1], n: N }; // a roof / a ceiling
  const u = norm(cross([0, 1, 0], N));
  return { u, v: cross(N, u), n: N };
}
// XYZ euler degrees (three.js order, what add_solid `rotation` takes) of the rotation taking local X, Y, Z to u, v, u x v
export function eulerFromBasis(u, v) {
  const { U, V, N } = frame(u, v);
  const m11 = U[0], m12 = V[0], m13 = N[0], m22 = V[1], m23 = N[1], m32 = V[2], m33 = N[2];
  const y = Math.asin(Math.max(-1, Math.min(1, m13)));
  let x, z;
  if (Math.abs(m13) < 0.9999999) { x = Math.atan2(-m23, m33); z = Math.atan2(-m12, m11); } else { x = Math.atan2(m32, m22); z = 0; }
  return [x / DEG, y / DEG, z / DEG].map((a) => Math.round(a * 1e4) / 1e4 + 0);
}
// a point on a face: c + x u + y v + z n
export const onFace = (c, u, v, x, y, z = 0) => { const F = frame(u, v); return add(c, add(scale(F.U, x), add(scale(F.V, y), scale(F.N, z)))); };
const area2 = (p) => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;
export const ccw = (p) => (area2(p) < 0 ? p.slice().reverse() : p);
export const rect = (w, h, cx = 0, cy = 0) => [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];

// A 2D outline [[x, y]] on the plane at c spanned by u (x) and v (y), extruded from a to b along n = u x v
// (a = -0.004 sinks it 4 mm into the face so it touches). o: extra add_solid fields (chamfer, pattern...).
export function plateByBasis(K, n, bone, c, u, v, profile, a, b, m, o = {}) {
  const F = frame(u, v), cc = add(c, scale(F.N, (a + b) / 2));
  K.O('add_solid', { name: n, kind: 'extrude', center: r5(cc), rotation: eulerFromBasis(F.U, F.V), profile: r5(ccw(profile)), depth: r5(b - a), bone, ...K.M(m), ...o });
  return n;
}
export const plate2D = plateByBasis; // the name the faction kits used
// Any add_solid fields placed by a basis: its local X, Y, Z become u, v, u x v (a box, an extrude, a text).
export function solidByBasis(K, n, bone, c, u, v, fields, m) {
  K.O('add_solid', { name: n, center: r5(c), rotation: eulerFromBasis(u, v), bone, ...K.M(m), ...fields });
  return n;
}
// A straight beam of width w from A to B ([x, y] on the face c / u / v), standing a..b off the face.
export function stroke(K, n, bone, c, u, v, A, B, w, a, b, m, o = {}) {
  const d = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...d) || 1, nx = (-d[1] / l) * (w / 2), ny = (d[0] / l) * (w / 2);
  return plateByBasis(K, n, bone, c, u, v, [[A[0] - nx, A[1] - ny], [B[0] - nx, B[1] - ny], [B[0] + nx, B[1] + ny], [A[0] + nx, A[1] + ny]], a, b, m, o);
}
// A box by its extents: x [x0, x1], y [y0, y1], z [z0, z1] (a base course, a wall block, a roof slab).
export function block(K, n, bone, [x0, x1], [y0, y1], [z0, z1], m, o = {}) {
  K.box(n, bone, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)], m, o);
  return n;
}

// ---------- windows, awnings, lights, signs ----------
// A lit window on a wall face (c = its centre on the face, u along, v up): glass a little proud of the face, a frame,
// a cross of mullions and a sill. row: {count, pitch} repeats it along u (one pattern per solid, not count x parts).
// Returns the names.
export function windowPane(K, n, bone, c, u, v, w, h, { m = 'lamp', fm = 'trim', fw = 0.12, mullions = true, sill = true, sillM = fm, row = null } = {}) {
  const F = frame(u, v), o = row && row.count > 1 ? { pattern: { count: row.count, step: r5(scale(F.U, row.pitch)) } } : {};
  const names = [plateByBasis(K, n, bone, c, u, v, rect(w, h), -0.004, 0.03, m, o)];
  for (const [k, A, B] of [['t', [-w / 2 - fw / 2, h / 2], [w / 2 + fw / 2, h / 2]], ['b', [-w / 2 - fw / 2, -h / 2], [w / 2 + fw / 2, -h / 2]], ['l', [-w / 2, -h / 2], [-w / 2, h / 2]], ['r', [w / 2, -h / 2], [w / 2, h / 2]]]) names.push(stroke(K, `${n}_f${k}`, bone, c, u, v, A, B, fw, -0.004, 0.07, fm, o));
  if (mullions) names.push(stroke(K, `${n}_mv`, bone, c, u, v, [0, -h / 2], [0, h / 2], fw * 0.6, -0.004, 0.06, fm, o), stroke(K, `${n}_mh`, bone, c, u, v, [-w / 2, h * 0.12], [w / 2, h * 0.12], fw * 0.6, -0.004, 0.06, fm, o));
  if (sill) names.push(stroke(K, `${n}_sill`, bone, c, u, v, [-w / 2 - 0.12, -h / 2 - fw / 2 - 0.04], [w / 2 + 0.12, -h / 2 - fw / 2 - 0.04], 0.1, -0.004, 0.14, sillM, o));
  return names;
}
export { windowPane as window };
// a flesh group's surface for many queries (its field built once): surfaceOf(ops, group) -> {hit, snap, normal}
export { surfaceOf } from './bird.mjs';
// A row of `count` windows centred on c, `pitch` apart along u.
export const windowRow = (K, n, bone, c, u, v, count, pitch, w, h, o = {}) => windowPane(K, n, bone, add(c, scale(frame(u, v).U, (-pitch * (count - 1)) / 2)), u, v, w, h, { ...o, row: { count, pitch } });

// A striped, sloping shop awning on a wall face: c = the middle of its top edge on the face, u along the wall, v up.
// It runs `width` along u, stands `out` from the wall and drops `drop` to its front edge; `count` stripes alternate
// m1 / m2 (two pattern solids), with a scalloped valance along the front. Returns the names.
export function awning(K, n, bone, c, u, v, width, { out = 1.1, drop = 0.45, count = 6, t = 0.05, m1 = 'signal', m2 = 'cream', scallop = true } = {}) {
  const F = frame(u, v), w = width / count, P = (x, y, z) => add(c, add(scale(F.U, x), add(scale(F.V, y), scale(F.N, z))));
  const names = [];
  const stripe = (name, i0, cnt, m) => {
    if (cnt < 1) return;
    const x0 = -width / 2 + w * i0, x1 = x0 + w + 0.001;
    K.hull(name, bone, [x0, x1].flatMap((x) => [P(x, 0, -0.004), P(x, t, -0.004), P(x, -drop, out), P(x, -drop + t, out)]), m, cnt > 1 ? { pattern: { count: cnt, step: r5(scale(F.U, 2 * w)) } } : {});
    names.push(name);
  };
  stripe(`${n}_a`, 0, Math.ceil(count / 2), m1); stripe(`${n}_b`, 1, Math.floor(count / 2), m2);
  if (scallop) {
    K.O('add_solid', { name: `${n}_scallop`, kind: 'cylinder', from: r5(P(-width / 2 + w / 2, -drop + t * 0.5, out - 0.03)), to: r5(P(-width / 2 + w / 2, -drop + t * 0.5, out + 0.005)), radius: r5(w / 2), segments: 10, ...(count > 1 ? { pattern: { count, step: r5(scale(F.U, w)) } } : {}), bone, ...K.M(m1) });
    names.push(`${n}_scallop`);
  }
  return names;
}

// A row of lamps: `count` spheres from `from`, `step` apart (one pattern solid).
export function bulbs(K, n, bone, from, step, count, { r = 0.09, m = 'glow', seg = 6 } = {}) {
  K.O('add_solid', { name: n, kind: 'sphere', center: r5(from), radius: r, segments: seg, ...(count > 1 ? { pattern: { count, step: r5(step) } } : {}), bone, ...K.M(m) });
  return n;
}
// String lights sagging between a and b: a wire of `spans` straight pieces and `count` bulbs hung under it.
export function stringLights(K, n, bone, a, b, count, { sag = 0.25, r = 0.07, m = 'glow', wire = 'dark', wireR = 0.012, spans = 6, seg = 6 } = {}) {
  const at = (t) => { const p = add(a, scale(sub(b, a), t)); return [p[0], p[1] - sag * 4 * t * (1 - t), p[2]]; };
  const names = [];
  for (let i = 0; i < spans; i++) { K.cyl(`${n}_wire${i}`, bone, at(i / spans), at((i + 1) / spans), wireR, wire, { segments: 5 }); names.push(`${n}_wire${i}`); }
  for (let i = 0; i < count; i++) { const p = at((i + 0.5) / count); K.O('add_solid', { name: `${n}_bulb${i}`, kind: 'sphere', center: r5([p[0], p[1] - r * 0.8, p[2]]), radius: r, segments: seg, bone, ...K.M(m) }); names.push(`${n}_bulb${i}`); }
  return names;
}

// Sign lettering (add_text: block capitals) on a face: c = the centre of the sign on the face, facing = the face
// normal. board: a backing board `pad` bigger than the letters all round (false = letters only). Returns
// { names, width, height } (the measured size of the lettering).
export function sign(K, n, bone, c, facing, str, h, { m = 'glow', board = 'dark', pad = null, depth = null, boardDepth = 0.06, weight = 0.15, spacing = 1 } = {}) {
  const N = norm(axisVec(facing)), B = faceBasis(N), d = depth ?? h * 0.2, p = pad ?? h * 0.35;
  const { width, height } = textPolygons(str, { height: h, weight, spacing });
  const z0 = board ? boardDepth : 0, names = [];
  if (board) names.push(plateByBasis(K, `${n}_board`, bone, c, B.u, B.v, rect(width + 2 * p, height + 2 * p), -0.004, boardDepth, board));
  K.O('add_text', { name: n, text: str, center: r5(add(c, scale(N, z0 - 0.004 + d / 2))), height: h, depth: r5(d), facing: r5(N), weight, spacing, bone, ...K.M(m) });
  names.push(n);
  return { names, width: RT(width), height: RT(height) };
}

// ---------- rocks ----------
// a small seeded generator (mulberry32): rng(7)() -> 0..1, the same numbers every run
export function rng(seed = 1) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// A faceted fieldstone: the convex hull of jittered points on an ellipsoid of radii `rad` about c, flattened at y0
// (it sits on the ground). r = a random function or a seed number. A solid: cheap, no meshing artefacts.
export function rockHull(K, n, bone, c, rad, r = 1, { m = 'stone', yaw = 0, pts = 11, y0 = 0.003 } = {}) {
  const R = typeof r === 'function' ? r : rng(r), P = [], a0 = yaw * DEG;
  for (let i = 0; i < pts; i++) {
    const u = R() * 2 - 1, th = R() * TAU, s = Math.sqrt(1 - u * u), j = 0.8 + R() * 0.25;
    let x = Math.cos(th) * s * rad[0] * j, z = Math.sin(th) * s * rad[2] * j;
    const y = u * rad[1] * j;
    [x, z] = [x * Math.cos(a0) + z * Math.sin(a0), -x * Math.sin(a0) + z * Math.cos(a0)];
    P.push([c[0] + x, Math.max(y0, c[1] + y), c[2] + z]);
  }
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) P.push([c[0] + dx * rad[0] * 0.85, Math.max(y0, c[1] - rad[1] * 0.6), c[2] + dz * rad[2] * 0.85]);
  P.push([c[0], Math.max(y0, c[1] + rad[1] * 0.9), c[2]]); // a crown, so a stone laid on it always touches
  // only the corners of the hull: a jittered point inside the others changes nothing but raised check's hull-dropped
  // info on every rock ("left authored points inside")
  K.hull(n, bone, hullCorners(P), m);
  return n;
}
// the points of P that are corners of its convex hull (brute force over every plane through three points; P is small)
export function hullCorners(P, eps = 1e-6) {
  const on = new Array(P.length).fill(false), sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (let k = j + 1; k < P.length; k++) {
    const e1 = sub3(P[j], P[i]), e2 = sub3(P[k], P[i]), nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0], l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    let pos = false, neg = false;
    for (const q of P) { const d = ((q[0] - P[i][0]) * nx + (q[1] - P[i][1]) * ny + (q[2] - P[i][2]) * nz) / l; if (d > eps) pos = true; else if (d < -eps) neg = true; if (pos && neg) break; }
    if (!(pos && neg)) on[i] = on[j] = on[k] = true; // a supporting plane: all three are on the hull
  }
  const out = P.filter((_, i) => on[i]);
  return out.length >= 4 ? out : P;
}

// ---------- key shapes (add_clip key tracks: [[t, value], ...]) ----------
// hold(T, v): one track held at v. hold(T, {bone: v, ...}): a keys object holding every bone of a pose.
export const hold = (T, v = 0) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([b, x]) => [b, [[0, x], [RT(T), x]]])) : [[0, v], [RT(T), v]]);
// seq([[t, {bone: v}], ...]): pose frames -> a keys object (each bone keyed at the frames that name it)
export const seq = (frames) => { const k = {}; for (const [t, Q] of frames) for (const [b, v] of Object.entries(Q)) (k[b] ||= []).push([RT(t), v]); return k; };
// sway(T, amp, cycles): 0, +amp, 0, -amp ... back to 0 (a loop that starts and ends at rest)
export const sway = (T, amp, cycles = 2) => Array.from({ length: cycles * 4 + 1 }, (_, i) => [RT((T * i) / (cycles * 4)), [0, amp, 0, -amp][i % 4]]);
// wave(T, n, amp, cycles, phase, base): a sine sampled at n + 1 keys; it starts and ends at `base` whatever the phase
export const wave = (T, n, amp, cycles = 1, phase = 0, base = 0) => Array.from({ length: n + 1 }, (_, i) => [RT((T * i) / n), RT(base + amp * Math.sin((TAU * cycles * i) / n + phase) - amp * Math.sin(phase))]);
// pulse(T, n, amp, cycles): 0 -> amp -> 0 raised-cosine beats (a lamp, a breathing roof)
export const pulse = (T, n, amp, cycles = 1) => Array.from({ length: n + 1 }, (_, i) => [RT((T * i) / n), RT(amp * 0.5 * (1 - Math.cos((TAU * cycles * i) / n)))]);
// spin(T, deg, n): a steady turn of `deg` over T in n steps (keep each step under 180 so the slerp goes the right way)
export const spin = (T, deg, n = Math.max(4, Math.ceil(Math.abs(deg) / 90))) => Array.from({ length: n + 1 }, (_, i) => [RT((T * i) / n), RT((deg * i) / n)]);

// ---------- contract fragments ----------
// Deep merge of contract fragments: objects merge, lists join (no duplicates), anything else: the later one wins.
// (The contract op itself merges one level and replaces lists, so merge fragments here and emit ONE op.)
export function mergeContract(...parts) {
  const merge = (a, b) => {
    if (Array.isArray(a) && Array.isArray(b)) { const seen = new Set(a.map((x) => JSON.stringify(x))); return [...a, ...b.filter((x) => !seen.has(JSON.stringify(x)))]; }
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = k in a ? merge(a[k], v) : v; return o; }
    return b === undefined ? a : b;
  };
  return parts.filter(Boolean).reduce(merge, {});
}

// ---------- a door with its lane and paired clips ----------
// A door in a wall that faces +Z. at = [x, y, z]: the middle of the threshold on the wall's outer face.
//   kind 'slide' (default): one leaf on a slide bone `name`, moving `dir` ('up', 'down', 'left', 'right') by its own size
//   kind 'hinge': one leaf on a hinge bone `name` at the `side` jamb ('L' = +X, 'R'), swinging out `open` degrees
//   kind 'double': two leaves on `${name}L` / `${name}R` (no dots: three.js strips them from node names)
//   kind 'rollup': a stacked-panel (sectional) door: `panels` horizontal slats (default one per ~0.5 m, 3-8); the top
//     slat `${name}_0` stays put and every slat below it, on slide bone `${name}_<k>`, rises and steps back behind the
//     one above, so the open door is a stack one slat high INSIDE the opening (a slide 'up' leaf rises its whole height,
//     through a low roof). The lane is the opening below the stack.
// cut: [solid names] to cut the doorway through (a box `depth` deep behind the face); the leaf is declared to run in
// them. inside: more part patterns the moving leaf passes through.
// clips: true adds the paired `open` / `close` clips for this door alone; with several doors pass clips: false and
// call doorClips(K, [d1, d2]) once.
// Returns { name, bones, open: {bone: value}, keys: {open, close}, lane, parts, contract }:
//   lane     = {name, at: [x, z], width, height, y0, back, doors} for contract.lanes (clear at bind with the door parts
//              aside, completely clear at the end of `open`)
//   contract = {lanes, bones: {runtime}, clips: {required: {open, close}, layering: {idle: {never}, open: {only}, close: {only}}}}
export function door(K, name, parent, at, { width = 1.6, height = 2.4, kind = 'slide', dir = 'up', side = 'L', open = null, thick = 0.08, m = 'door', frame: fm = 'trim', fw = 0.12, duration = 1.2,
  cut = [], depth = 0.7, inside = [], clips = true, lane = {}, panels = null } = {}) {
  if (name.includes('.')) throw new Error(`door '${name}': no dots in a door bone's name (three.js strips them from node names, and the game looks the bone up by name)`);
  if (!['slide', 'hinge', 'double', 'rollup'].includes(kind)) throw new Error(`door '${name}': kind 'slide', 'hinge', 'double' or 'rollup' (stacked panels that stay inside the opening), got '${kind}'`);
  const [x, y, z] = at, zf = z - 0.02, zc = zf - thick / 2, parts = [], bones = [], openAt = {};
  for (const [i, target] of [cut].flat().entries()) { // the doorway, cut from 1 cm in front of the face to `depth` behind it
    K.box(`${name}_way${i}`, parent, [x, y + height / 2 - 0.005, z - depth / 2 + 0.005], [width, height + 0.01, depth + 0.01], m);
    K.cut(target, `${name}_way${i}`);
    K.allow(`${name}*`, target, 'the door leaf runs in its doorway');
  }
  for (const p of inside) K.allow(`${name}*`, p, 'the door leaf passes it as it opens');
  const leaf = (bone, n, x0, x1) => { K.box(n, bone, [(x0 + x1) / 2, y + height / 2, zc], [Math.abs(x1 - x0), height, thick], m, { chamfer: Math.min(0.01, thick / 4) }); parts.push(n); };
  let laneW = width, laneH = null;
  if (kind === 'rollup') {
    const N = Math.max(2, Math.min(12, Math.round(panels ?? Math.max(3, Math.min(8, Math.round(height / 0.5)))))), ph = height / N, step = thick + 0.01;
    const A = [0, ph, -step], AL = Math.hypot(ph, step), axis = r5(scale(A, 1 / AL));
    for (let k = 0; k < N; k++) {
      const y1 = y + height - k * ph, cy = y1 - ph / 2, n = `${name}_${k}`, part = `${n}_leaf`;
      const bone = k ? n : parent;
      if (k) { K.bone(n, parent, [x, cy, zc], [x, cy + 0.3, zc]); K.slide(n, axis, 0, r5(k * AL)); bones.push(n); openAt[n] = r5(k * AL); }
      K.box(part, bone, [x, cy, zc], [width, ph - 0.004, thick], m, { chamfer: Math.min(0.01, thick / 4) }); parts.push(part);
    }
    K.allow(`${name}_*`, `${name}_*`, 'roll-up slats slide up behind one another');
    laneH = y + height - ph - 0.02; // (the stack keeps the top slat's band)
  } else if (kind === 'slide') {
    const D = { up: ['y', height], down: ['-y', height], left: ['x', width], right: ['-x', width] }[dir];
    if (!D) throw new Error(`door '${name}': dir 'up', 'down', 'left' or 'right', got '${dir}'`);
    K.bone(name, parent, [x, y, zc], add([x, y, zc], scale(axisVec(D[0]), 0.4)));
    K.slide(name, D[0], 0, open ?? D[1]);
    leaf(name, `${name}_leaf`, x - width / 2, x + width / 2);
    bones.push(name); openAt[name] = open ?? D[1];
  } else {
    const deg = open ?? 90, sides = kind === 'double' ? [['L', 1], ['R', -1]] : [[side, side === 'R' ? -1 : 1]];
    for (const [s, sg] of sides) {
      const b = kind === 'double' ? `${name}${s}` : name, hx = x + (sg * width) / 2;
      K.bone(b, parent, [hx, y, zc], [hx, y + 0.4, zc]);
      K.hinge(b, sg > 0 ? 'y' : '-y', 0, deg); // + swings the free edge out toward +Z
      leaf(b, `${b}_leaf`, hx, kind === 'double' ? x : hx - sg * width);
      bones.push(b); openAt[b] = deg;
    }
    laneW = width - 2 * (thick + 0.04); // the open leaves stand in the lane's edges
  }
  if (fm) { // jambs and a lintel on the face, round the doorway
    const B = faceBasis('z'), c = [x, y + height / 2, z];
    for (const [k, A, Bq] of [['l', [-width / 2 - fw / 2, -height / 2], [-width / 2 - fw / 2, height / 2 + fw]], ['r', [width / 2 + fw / 2, -height / 2], [width / 2 + fw / 2, height / 2 + fw]], ['t', [-width / 2, height / 2 + fw / 2], [width / 2, height / 2 + fw / 2]]]) { stroke(K, `${name}_frame_${k}`, parent, c, B.u, B.v, A, Bq, fw, -0.004, 0.05, fm); parts.push(`${name}_frame_${k}`); }
  }
  const T = RT(duration), keys = { open: {}, close: {} };
  bones.forEach((b, i) => { // a second leaf starts a beat later, so a double door reads as two leaves
    const lag = kind === 'rollup' ? 0 : Math.min(0.1 * i, T * 0.2); // (roll-up slats move together: each one's travel is in step with the others)
    keys.open[b] = stage(RT(lag), RT(T * 0.85), 0, openAt[b], T);
    keys.close[b] = stage(RT(lag), RT(T * 0.9), openAt[b], 0, T);
  });
  const L = { name: lane.name ?? name, at: r5(lane.at ?? [x, z]), width: r5(lane.width ?? laneW), height: r5(lane.height ?? laneH ?? y + height), ...(y > 0.25 || lane.y0 != null ? { y0: r5(lane.y0 ?? y + 0.02) } : {}),
    ...(cut.length || lane.back != null ? { back: r5(lane.back ?? Math.min(0.5, depth - 0.05)) } : {}), ...(lane.to != null ? { to: lane.to } : {}), doors: bones.slice() };
  const D = { name, bones, open: openAt, keys, lane: L, parts, duration: T,
    contract: { lanes: [L], bones: { runtime: bones.slice() }, clips: { required: { open: { loop: false }, close: { loop: false } }, layering: { idle: { never: bones.slice() }, open: { only: bones.slice() }, close: { only: bones.slice() } } } } };
  if (clips) doorClips(K, [D]);
  return D;
}
// The paired `open` / `close` clips for one or more doors (their keys merged): play-once, smooth, and nothing but the
// door bones is keyed. extra: {open: keys, close: keys} for anything that must move with them (a second panel).
export function doorClips(K, doors, { duration = null, open = 'open', close = 'close', extra = {} } = {}) {
  const T = duration ?? Math.max(...doors.map((d) => d.duration));
  const fit = (keys, d) => Object.fromEntries(Object.entries(keys).map(([b, tr]) => [b, tr.map(([t, v]) => [RT((t * T) / d.duration), v])]));
  K.O('add_clip', { name: open, duration: T, loop: false, interp: 'smooth', keys: { ...Object.assign({}, ...doors.map((d) => fit(d.keys.open, d))), ...(extra.open || {}) } });
  K.O('add_clip', { name: close, duration: T, loop: false, interp: 'smooth', keys: { ...Object.assign({}, ...doors.map((d) => fit(d.keys.close, d))), ...(extra.close || {}) } });
  return [open, close];
}

// ---------- the swept radius of what rides a bone ----------
const rotXYZ = ([rx, ry, rz], [x, y, z]) => { // three.js XYZ euler: R = Rx Ry Rz
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx * DEG), Math.sin(rx * DEG), Math.cos(ry * DEG), Math.sin(ry * DEG), Math.cos(rz * DEG), Math.sin(rz * DEG)];
  let [a, b, c] = [x * cz - y * sz, x * sz + y * cz, z];
  [a, b, c] = [a * cy + c * sy, b, -a * sy + c * cy];
  return [a, b * cx - c * sx, b * sx + c * cx];
};
const isPt = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === 'number');
// sample points and a padding radius that bound one add_solid / add_text op (null when it uses joint refs or a pose)
function solidBound(o) {
  if (o.pose != null) return null;
  let pts, pad = 0;
  const rot = (p) => (o.rotation ? rotXYZ(o.rotation, p) : p);
  if (o.op === 'add_text') { if (!isPt(o.center)) return null; const { width, height } = textPolygons(o.text, { height: o.height ?? 0.04, weight: o.weight, spacing: o.spacing }); pts = [o.center]; pad = Math.hypot(width, height) / 2 + (o.depth ?? 0); } else if (o.kind === 'box') {
    if (!isPt(o.center)) return null;
    pts = []; for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) pts.push(add(o.center, rot([(a * o.size[0]) / 2, (b * o.size[1]) / 2, (c * o.size[2]) / 2])));
  } else if (o.kind === 'sphere') { if (!isPt(o.center)) return null; pts = [o.center]; pad = o.radius; } else if (o.kind === 'cylinder' || o.kind === 'cone') {
    if (!isPt(o.from) || !isPt(o.to)) return null; pts = [o.from, o.to]; pad = Math.max(o.radius || 0, o.tipRadius || 0);
  } else if (o.kind === 'revolve') {
    if (!isPt(o.from) || !isPt(o.to)) return null;
    const A = norm(sub(o.to, o.from)), hs = o.profile.map((q) => q[1]);
    pts = [add(o.from, scale(A, Math.min(0, ...hs))), add(o.from, scale(A, Math.max(len(sub(o.to, o.from)), ...hs)))]; pad = Math.max(...o.profile.map((q) => q[0]));
  } else if (o.kind === 'hull') { if (!o.points.every(isPt)) return null; pts = o.points; pad = o.radius || 0; } else if (o.kind === 'extrude') {
    if (!isPt(o.center)) return null;
    const k = Math.max(1, o.taper || 1);
    pts = o.profile.flatMap(([px, py]) => [-1, 1].map((s) => add(o.center, rot([px * k, py * k, (s * o.depth) / 2]))));
  } else return null;
  const q = o.pattern;
  if (q?.step) pts = pts.flatMap((p) => [p, add(p, scale(q.step, q.count - 1))]);
  else if (q?.axis) {
    if (q.center != null && !isPt(q.center)) return null;
    const A = axisVec(q.axis), c = q.center ?? [0, 0, 0], sweep = (q.degrees ?? 360) * DEG, all = [];
    for (let i = 0; i < q.count; i++) { const t = (sweep * i) / q.count, cs = Math.cos(t), sn = Math.sin(t); for (const p of pts) { const d = sub(p, c); all.push(add(c, add(add(scale(d, cs), scale(cross(A, d), sn)), scale(A, dot(A, d) * (1 - cs))))); } }
    pts = all;
  }
  return { pts, pad };
}
// How far from the vertical through `bone`'s head anything riding it (or a bone under it) reaches, at the bind pose:
// the radius the footprint must hold at any heading. ops = a doc's op list (K.doc().ops).
// Returns { radius, part, head, unknown: [solids it could not bound: joint refs, posed parts] }.
export function sweptRadius(ops, bone) {
  const bones = new Map(ops.filter((o) => o.op === 'add_bone').map((o) => [o.name, o]));
  if (!bones.has(bone)) throw new Error(`sweptRadius: no bone '${bone}' (bones: ${[...bones.keys()].join(', ')})`);
  const under = (b) => { for (let x = bones.get(b); x; x = bones.get(x.parent)) if (x.name === bone) return true; return false; };
  const head = bones.get(bone).head, out = { radius: 0, part: null, head, unknown: [] };
  const cut = new Set(ops.filter((o) => o.op === 'boolean' && o.mode !== 'union').map((o) => o.tool));
  for (const o of ops) {
    if ((o.op !== 'add_solid' && o.op !== 'add_text') || !o.bone || !under(o.bone) || cut.has(o.name) || o.cut) continue;
    const b = solidBound(o);
    if (!b) { out.unknown.push(o.name); continue; }
    for (const p of b.pts) { const r = Math.hypot(p[0] - head[0], p[2] - head[2]) + b.pad; if (r > out.radius) { out.radius = r; out.part = o.name; } }
  }
  out.radius = RT(out.radius);
  return out;
}
const halfOf = (fp) => (Array.isArray(fp) ? [fp[0] / 2, fp[1] / 2] : fp.half ?? [fp.size[0] / 2, fp.size[1] / 2]);

// ---------- a turret that checks its own sweep ----------
// A turret on `parent` at `center` (the top of the roof it stands on): a slewing ring (fixed race on the parent, turning
// ring on the yaw bone), a house, a gun on a pitch hinge at a trunnion, a muzzle ring and a muzzle bone at the bore's
// mouth. The game drives yaw and pitch and fires from muzzle, so all three are declared runtime bones and no clip
// may key yaw or pitch; a `fire` clip keys only what hangs under pitch (recoil: true adds a `recoil` slide carrying
// the barrel, and T.fireKeys(T) gives its kick).
//   names: {yaw, pitch, muzzle, recoil} bone names (defaults 'yaw', 'pitch', 'muzzle', 'recoil'; no dots)
//   footprint: [x, z] full size (or {size} / {half}). With it the turret THROWS when what it built sweeps outside the
//   footprint at any heading. Build the superstructure on T.yaw / T.pitch, then call T.check() again: it measures
//   everything on the yaw bone at that point (the same test the contract's yawSweep line makes on the built mesh).
// Returns { yaw, pitch, muzzle, top, trunnion, tip, parts, sweep(), check(footprint?), fireKeys(T), contract }:
//   contract = {yawSweep, bones: {runtime, unkeyed}, clips: {layering: {idle: {never: [yaw, pitch]}, fire: {under: pitch}}}}
export function turret(K, parent, center, { names = {}, radius = 0.8, ringHeight = 0.1, house = {}, barrel = {}, pitch = {}, recoil = false, bolts = 16, footprint = null,
  m = {} } = {}) {
  const N = { yaw: 'yaw', pitch: 'pitch', muzzle: 'muzzle', recoil: 'recoil', ...names }, M = { race: 'graphite', ring: 'gunmetal', bolts: 'steel', house: 'wall', barrel: 'gunmetal', muzzle: 'dark', ...m };
  for (const b of Object.values(N)) if (b.includes('.')) throw new Error(`turret: bone '${b}' has a dot (three.js strips dots from node names; the game looks runtime bones up by name)`);
  const U = [0, 1, 0], top = add(center, [0, ringHeight, 0]), mid = add(center, [0, ringHeight / 2, 0]), R = radius, parts = [];
  K.bone(N.yaw, parent, center, add(center, [0, 0.4, 0]));
  K.hinge(N.yaw, 'y', null, null);
  K.rev(`${N.yaw}_race`, parent, sub(center, scale(U, 0.01)), mid, [[R * 0.78, 0], [R * 1.04, 0], [R * 1.04, ringHeight / 2 + 0.01], [R * 0.78, ringHeight / 2 + 0.01]], M.race, { segments: 24 });
  K.rev(`${N.yaw}_ring`, N.yaw, add(mid, scale(U, 0.002)), top, [[R * 0.6, 0], [R, 0], [R, ringHeight / 2 - 0.002], [R * 0.6, ringHeight / 2 - 0.002]], M.ring, { segments: 24 });
  parts.push(`${N.yaw}_race`, `${N.yaw}_ring`);
  if (bolts) { const p = add(top, scale(perp(U)[0], R * 0.9)); K.O('add_solid', { name: `${N.yaw}_bolts`, kind: 'cylinder', from: r5(sub(p, [0, 0.004, 0])), to: r5(add(p, [0, 0.012, 0])), radius: r5(Math.max(0.008, R * 0.018)), segments: 6, pattern: { count: bolts, axis: [0, 1, 0], center: r5(top) }, bone: N.yaw, ...K.M(M.bolts) }); parts.push(`${N.yaw}_bolts`); }
  const H = house === false ? null : { size: [R * 1.5, R * 0.9, R * 1.5], chamfer: R * 0.06, ...house };
  const hh = H ? H.size[1] : 0, hd = H ? H.size[2] : R;
  if (H) { K.box(`${N.yaw}_house`, N.yaw, add(top, [0, hh / 2 - 0.004, 0]), H.size, M.house, H.chamfer ? { chamfer: r5(H.chamfer) } : {}); parts.push(`${N.yaw}_house`); }
  const B = { length: R * 1.6, radius: R * 0.11, ...barrel }, P = { min: -5, max: 35, ...pitch };
  const trunnion = add(top, [0, H ? hh * 0.55 : B.radius * 2, hd / 2 - B.radius]), tip = add(trunnion, [0, 0, B.length]);
  K.bone(N.pitch, N.yaw, trunnion, add(trunnion, [0, 0, 0.4]));
  K.hinge(N.pitch, '-x', P.min, P.max); // + raises the gun
  const mw = Math.min(H ? H.size[0] * 0.3 : R * 0.5, B.radius * 4);
  K.cyl(`${N.pitch}_mantlet`, N.pitch, add(trunnion, [-mw, 0, 0]), add(trunnion, [mw, 0, 0]), B.radius * 1.9, M.barrel, { segments: 12 });
  parts.push(`${N.pitch}_mantlet`);
  let gunBone = N.pitch;
  if (recoil) { K.bone(N.recoil, N.pitch, trunnion, add(trunnion, [0, 0, 0.3])); K.slide(N.recoil, '-z', 0, B.length * 0.12); gunBone = N.recoil; K.allow(`${N.pitch}_barrel`, `${N.pitch}_mantlet`, 'the barrel recoils through its mantlet'); }
  K.cyl(`${N.pitch}_barrel`, gunBone, trunnion, tip, B.radius, M.barrel, { segments: 12 });
  K.rev(`${N.pitch}_muzzle_ring`, gunBone, add(tip, [0, 0, -B.radius * 2.4]), tip, [[B.radius * 0.6, 0], [B.radius * 1.5, 0], [B.radius * 1.5, B.radius * 2.4], [B.radius * 0.6, B.radius * 2.4]], M.muzzle, { segments: 12 });
  parts.push(`${N.pitch}_barrel`, `${N.pitch}_muzzle_ring`);
  K.bone(N.muzzle, gunBone, tip, add(tip, [0, 0, 0.2]));
  K.fixed(N.muzzle);
  if (H) { K.allow(`${N.pitch}_*`, `${N.yaw}_house`, 'the gun and its mantlet sit in the house front'); }
  K.allow(`${N.pitch}_muzzle_ring`, `${N.pitch}_barrel`, 'muzzle ring on the barrel');
  K.allow(`${N.pitch}_mantlet`, `${N.pitch}_barrel`, 'barrel in its mantlet');
  const sweep = () => sweptRadius(K.doc().ops, N.yaw);
  const check = (fp = footprint) => {
    if (!fp) throw new Error(`turret '${N.yaw}': check needs a footprint ([x, z] full size)`);
    const [hx, hz] = halfOf(fp), s = sweep(), over = Math.max(Math.abs(center[0]) + s.radius - hx, Math.abs(center[2]) + s.radius - hz);
    if (over > 1e-3) throw new Error(`turret '${N.yaw}': what rides it sweeps ${s.radius} m round [${r5(center[0])}, ${r5(center[2])}] (furthest: ${s.part}), which leaves the ${hx * 2} x ${hz * 2} footprint by ${RT(over)} m at some heading: shorten the barrel (${RT(B.length)} m), move the ring toward the centre, or widen the footprint`);
    return s;
  };
  if (footprint) check();
  const kick = recoil ? B.length * 0.12 : 0;
  return { yaw: N.yaw, pitch: N.pitch, muzzle: N.muzzle, ...(recoil ? { recoil: N.recoil } : {}), top, trunnion: r5(trunnion), tip: r5(tip), parts, sweep, check,
    fireKeys: (T = 0.5) => (recoil ? { [N.recoil]: [[0, 0], [RT(Math.min(0.05, T * 0.2)), RT(kick)], [RT(T), 0]] } : {}),
    contract: { yawSweep: N.yaw, bones: { runtime: [N.yaw, N.pitch, N.muzzle], unkeyed: [N.yaw, N.pitch] }, clips: { layering: { idle: { never: [N.yaw, N.pitch] }, fire: { under: N.pitch } } } } };
}

// ---------- the whole building's contract, as one op's fields ----------
// K.O('contract', buildingContract({...})). footprint: [x, z] full size; height: [lo, hi] (or one number, +-10%);
// doors: door() results; turret: a turret() result (or a list); clips: {idle: 4, work: {duration: 2, loop: true}} or
// a list of names (open / close are added for doors); team: the team-tint material pattern that must be present
// ('*_signal'); budget: {tris}; extra: any further contract fields, merged over the rest.
export function buildingContract({ footprint, height = null, doors = [], turret: tur = null, clips = {}, team = null, budget = null, runtime = [], extra = {} } = {}) {
  if (!footprint) throw new Error('buildingContract: footprint [x, z] (full size in metres) is required');
  const req = Array.isArray(clips) ? Object.fromEntries(clips.map((n) => [n, {}])) : clips;
  const base = { class: 'building', footprint: Array.isArray(footprint) ? { size: footprint } : footprint,
    ...(height != null ? { size: { height: Array.isArray(height) ? height : [RT(height * 0.9), RT(height * 1.1)] } } : {}),
    ...(Object.keys(req).length ? { clips: { required: req } } : {}), ...(runtime.length ? { bones: { runtime } } : {}),
    ...(team ? { materials: { require: [team].flat() } } : {}), ...(budget ? { budget: typeof budget === 'number' ? { tris: budget } : budget } : {}) };
  const turrets = [tur].flat().filter(Boolean);
  const sweeps = turrets.map((t) => t.contract.yawSweep);
  const C = mergeContract(base, ...doors.map((d) => d.contract), ...turrets.map((t) => ({ ...t.contract, yawSweep: undefined })), extra);
  if (sweeps.length) C.yawSweep = sweeps.length === 1 ? sweeps[0] : sweeps;
  for (const k of Object.keys(C)) if (C[k] === undefined) delete C[k];
  return C;
}
