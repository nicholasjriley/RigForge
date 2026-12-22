// Mechanical parts kit for generator scripts (vehicles, robots, machines). A unit is a Node script that writes
// models/<doc>.rig.json; this is what the three sci-fi generators each wrote for themselves (helpers, palette,
// facet plates, staged keys), plus parts built from what their reviews found. See kit/README.md.
//
//   import { createDoc, FACTION } from '../kit/mech.mjs';
//   const K = createDoc('rover', { palette: FACTION.colors, prefix: 'rv_', order: 'kind' });
//   K.materials(FACTION.materials);
//   K.bone('chassis', null, [0, 0.6, 0], [0, 0.6, 0.4]);
//   K.box('deck', 'chassis', [0, 0.7, 0], [1.6, 0.12, 3.2], 'armour', { chamfer: 0.02 });
//   K.write();   // -> models/rover.rig.json
//
// Units are metres, +Y up, the unit faces +Z, its left is +X. Every helper rounds coordinates to 0.01 mm (r5), so
// regenerated docs are stable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MODELS } from '../core/paths.js'; // the work folder's models (the checkout's own in a git checkout)

// ---------- small maths ----------
export const r5 = (v) => (Array.isArray(v) ? v.map(r5) : typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v);
export const RT = (x) => Math.round(x * 1e4) / 1e4; // keys and times
export const TAU = Math.PI * 2, DEG = Math.PI / 180;
export const add = (a, b) => a.map((v, i) => v + b[i]);
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const scale = (a, k) => a.map((v) => v * k);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(...a);
export const norm = (a) => scale(a, 1 / (len(a) || 1));
export const lerp3 = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
export const mix = lerp3;
export const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
export const axisVec = (a) => (typeof a === 'string' ? AXES[a] : norm(a));
// two unit vectors perpendicular to n (and to each other)
// p turned `deg` degrees about the axis A (unit) through `pivot` (Rodrigues)
export const rotateAbout = (p, pivot, A, deg) => {
  const v = sub(p, pivot), t = deg * DEG, c = Math.cos(t), s = Math.sin(t);
  return add(pivot, add(add(scale(v, c), scale(cross(A, v), s)), scale(A, dot(A, v) * (1 - c))));
};
export const perp = (n) => { const u = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); return [u, cross(n, u)]; };
// n points on a circle of radius r round c in the plane normal to ax, starting at phase ph (radians)
export const ring = (c, ax, r, n = 24, ph = 0) => { const [e1, e2] = perp(axisVec(ax)); return Array.from({ length: n }, (_, i) => { const a = ph + (TAU * i) / n; return add(c, add(scale(e1, r * Math.cos(a)), scale(e2, r * Math.sin(a)))); }); };
export const arc = (r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [r * Math.cos(a), r * Math.sin(a)]; });
export const boxPts = (x0, x1, y0, y1, z0, z1) => [[x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]];
// mirror points across x = 0: [x,y,z] -> both [x,y,z] and [-x,y,z] (a point on the centre line stays one point)
export const both = (pts) => pts.flatMap(([x, y, z]) => (x ? [[x, y, z], [-x, y, z]] : [[0, y, z]]));
export const fx = (s, p) => [s * p[0], p[1], p[2]];
export const SIDES = [['L', 1], ['R', -1]];
// smootherstep 0..1, and keyed stages for transitions
export const smooth = (u) => { const x = Math.max(0, Math.min(1, u)); return x * x * x * (x * (6 * x - 15) + 10); };
export const steps = (T, dt) => { const n = Math.round(T / dt); return Array.from({ length: n + 1 }, (_, i) => (T * i) / n); };
// one joint moving v0 -> v1 between t0 and t1 inside a clip of length T: hold keys at both ends (use interp 'ease')
export const stage = (t0, t1, v0, v1, T) => { const k = []; if (t0 > 0) k.push([0, v0]); k.push([t0, v0], [t1, v1]); if (t1 < T) k.push([T, v1]); return k; };
// Planar two-link solve: joint position of a chain A -(L1)- J -(L2)- T bending to side sgn about normal N (closed linkages).
export const twoLink = (A, L1, L2, T, N, sgn = 1) => {
  const d = len(sub(T, A)), a = (d * d + L1 * L1 - L2 * L2) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const e1 = norm(sub(T, A)), e2 = scale(norm(cross(axisVec(N), e1)), sgn);
  return add(A, add(scale(e1, a), scale(e2, h)));
};

// ---------- faction look (the sci-fi run's shared palette and materials) ----------
export const FACTION = {
  colors: { armour: '#c9c6bb', graphite: '#2c3036', gunmetal: '#4a5058', signal: '#e8622a', glow: '#3fe0ff', rubber: '#1d1f22', steel: '#8b929b', glass: '#8fd6ec', cable: '#26282c' },
  // [name, base, fields]: emitted as add_material <prefix><name>
  materials: [['armour', 'paint', { rough: 0.62, metal: 0.05 }], ['graphite', 'paint', { rough: 0.55, metal: 0.25 }], ['gunmetal', 'steel', { rough: 0.48, metal: 0.75 }],
    ['steel', 'brushed', { rough: 0.35, metal: 0.9 }], ['signal', 'paint', { rough: 0.5, metal: 0.05 }], ['rubber', 'rubber', { rough: 0.92, metal: 0 }], ['glow', 'glow', { emissive: 'glow', glow: 2.2 }]],
  // defined on demand by the parts that use them (K.need), so docs that never use them stay unchanged
  extra: { glass: ['glass', 'gloss', { rough: 0.05, metal: 0.1, opacity: 0.38 }], cable: ['cable', 'rubber', { rough: 0.7, metal: 0.2 }] },
};

// Which bucket an op goes in when order: 'kind' (bones before the joints that name them, solids after poses, clips
// last), so a script can be written part by part (a wheel: its bone, joint, solids and keys together).
const KIND = { add_material: 0, add_bone: 1, add_chain: 1, set_joint: 2, add_control: 3, add_ik: 3, add_aim: 3, add_piston: 3, add_track: 3, add_pose: 4, add_solid: 5, boolean: 5, edit_solid: 5, add_text: 5, add_shape: 5, mark: 5, allow_overlap: 6, add_socket: 6, add_clip: 7, gait_clip: 7, mech_audit: 8 };

// ---------- the doc builder ----------
// opts: palette {name: colour}, prefix (material name prefix; default 'kit_': bare names like 'steel' are presets), segments {cyl, rev}, order: 'authored' | 'kind'
// maxTris: emit a settings op with this triangle budget (a machine built from solids is far over the 12k default)
// maxSegments: cap every solid's segments (kit parts that hard-code 40 for a ring or 28 for a tyre included), for a
// low-poly or game-budget unit
export function createDoc(name, { palette = FACTION.colors, prefix = 'kit_', segments = {}, order = 'authored', maxTris = null, maxSegments = null } = {}) {
  const SEG = { cyl: 16, rev: 28, ...segments };
  const ops = [], buckets = [[], [], [], [], [], [], [], [], [], []];
  const cap = (op, o) => (maxSegments && op === 'add_solid' && o.segments > maxSegments ? { ...o, segments: Math.max(3, Math.round(maxSegments)) } : o);
  const O = order === 'kind' ? (op, o) => buckets[KIND[op] ?? 9].push({ op, ...cap(op, o) }) : (op, o) => ops.push({ op, ...cap(op, o) });
  const M = (m) => ({ color: palette[m], material: `${prefix}${m}` });
  if (maxTris) O('settings', { maxTris });
  const K = {
    name, ops, palette, prefix, O, M,
    bone: (n, parent, head, tail, extra = {}) => O('add_bone', { name: n, ...(parent ? { parent } : {}), head: r5(head), tail: r5(tail), ...extra }),
    hinge: (b, axis, min, max, extra = {}) => O('set_joint', { bone: b, type: 'hinge', axis, ...(min != null ? { min, max } : {}), ...extra }),
    slide: (b, axis, min, max, extra = {}) => O('set_joint', { bone: b, type: 'slide', axis, min, max, ...extra }),
    fixed: (b) => O('set_joint', { bone: b, type: 'fixed' }),
    box: (n, b, c, size, m, o = {}) => O('add_solid', { name: n, kind: 'box', center: r5(c), size: r5(size), bone: b, ...M(m), ...o }),
    cyl: (n, b, from, to, radius, m, o = {}) => O('add_solid', { name: n, kind: 'cylinder', from: r5(from), to: r5(to), radius, segments: SEG.cyl, bone: b, ...M(m), ...o }),
    rev: (n, b, from, to, profile, m, o = {}) => O('add_solid', { name: n, kind: 'revolve', from: r5(from), to: r5(to), profile: r5(profile), segments: SEG.rev, bone: b, ...M(m), ...o }),
    hull: (n, b, points, m, o = {}) => O('add_solid', { name: n, kind: 'hull', points: r5(points), bone: b, ...M(m), ...o }),
    cut: (target, tool) => O('boolean', { target, tool, mode: 'subtract' }),
    join: (target, tool) => O('boolean', { target, tool, mode: 'union' }),
    // extruded plates: outline as [z, y] (thickness along X), [x, y] (along Z) or [x, z] (along Y)
    plateX: (n, b, x, cy, cz, zy, depth, m, o = {}) => O('add_solid', { name: n, kind: 'extrude', center: r5([x, cy, cz]), rotation: [0, 90, 0], profile: r5(zy.map(([z, y]) => [-z, y])), depth, bone: b, ...M(m), ...o }),
    plateZ: (n, b, cx, cy, z0, z1, xy, m, o = {}) => O('add_solid', { name: n, kind: 'extrude', center: r5([cx, cy, (z0 + z1) / 2]), profile: r5(xy), depth: r5(z1 - z0), bone: b, ...M(m), ...o }),
    plateY: (n, b, cx, y, cz, xz, depth, m, o = {}) => O('add_solid', { name: n, kind: 'extrude', center: r5([cx, y, cz]), rotation: [90, 0, 0], profile: r5(xz.map(([x, z]) => [x, z])), depth, bone: b, ...M(m), ...o }),
    allow: (a, b, why, max) => O('allow_overlap', { a, b, why, ...(max != null ? { max: r5(max) } : {}) }),
    audit: (o) => O('mech_audit', o),
    // materials: [[name, base, fields]] as in FACTION.materials ('glow' as an emissive value means the palette's glow)
    defined: new Set(),
    // define FACTION.extra materials not defined yet (parts call this for glass, cable)
    need(...names) { K.materials(names.filter((n) => !K.defined.has(n) && FACTION.extra[n]).map((n) => FACTION.extra[n])); },
    materials(list) { for (const [n, base, f] of list) K.defined.add(n); for (const [n, base, f] of list) O('add_material', { name: `${prefix}${n}`, base, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, k === 'emissive' && palette[v] ? palette[v] : v])) }); },
    // facet plates (the tank's and the jet's armour): quad = facet corners [a, b, c, d] (a-b along u, a-d along v)
    facetPoint: ([a, b, c, d], u, v) => lerp3(lerp3(a, b, u), lerp3(d, c, u), v),
    facetNormal([a, b, , d], outward) {
      const e = b.map((v, i) => v - a[i]), f = d.map((v, i) => v - a[i]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const l = Math.hypot(...n), s = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0 ? -1 : 1;
      return n.map((v) => (s * v) / l);
    },
    // a bevelled plate on a facet, sunk 4 mm into it (so it touches) and standing h proud (+ lift)
    facetPlate(n, b, quad, outward, [u0, u1], [v0, v1], h, m, lift = 0) {
      const nn = K.facetNormal(quad, outward), at = (u, v, d) => K.facetPoint(quad, u, v).map((c, i) => c + nn[i] * d);
      const du = (u1 - u0) * 0.04, dv = (v1 - v0) * 0.04;
      K.hull(n, b, [at(u0, v0, lift - 0.004), at(u1, v0, lift - 0.004), at(u1, v1, lift - 0.004), at(u0, v1, lift - 0.004), at(u0 + du, v0 + dv, lift + h), at(u1 - du, v0 + dv, lift + h), at(u1 - du, v1 - dv, lift + h), at(u0 + du, v1 - dv, lift + h)], m);
    },
    // (h = how far the heads stand off the facet; on a plate pass its height + a few mm, or their tops sit flush with the
    // plate's and z-fight)
    facetBolts(n, b, quad, outward, pts, m = 'gunmetal', h = 0.014) {
      const nn = K.facetNormal(quad, outward);
      pts.forEach(([u, v], i) => { const c = K.facetPoint(quad, u, v); K.cyl(`${n}_${i}`, b, c.map((x, k) => x - nn[k] * 0.004), c.map((x, k) => x + nn[k] * h), 0.011, m, { segments: 6 }); });
    },
    doc() { if (order === 'kind') { ops.length = 0; for (const b of buckets) ops.push(...b); } return { format: 'rig-forge/1', name, ops }; },
    // write models/<name>.rig.json (or `to`); returns the doc
    write(to = path.join(MODELS, `${name}.rig.json`)) { const d = K.doc(); fs.writeFileSync(to, JSON.stringify(d)); return d; },
  };
  return K;
}

// ---------- parts ----------
// Each part touches what carries it (the mech_audit connectivity test passes on every part in kit tests), declares
// the overlaps it means (a pin through an eye) and returns the names it made.

// A row of bolt heads standing on a flat face: from `at` along `step` count times; normal = out of the face.
export function boltRow(K, n, bone, at, normal, step, count, { r = 0.011, h = 0.014, m = 'gunmetal', seg = 6 } = {}) {
  const N = axisVec(normal);
  K.O('add_solid', { name: n, kind: 'cylinder', from: r5(sub(at, scale(N, 0.004))), to: r5(add(at, scale(N, h))), radius: r, segments: seg, pattern: { count, step: r5(step) }, bone, ...K.M(m) });
  return [n];
}
// A bolt circle on a flat face round `center` (normal out of the face).
export function boltCircle(K, n, bone, center, normal, radius, count, { r = 0.011, h = 0.014, m = 'gunmetal', seg = 6 } = {}) {
  const N = axisVec(normal), [u] = perp(N), p = add(center, scale(u, radius));
  K.O('add_solid', { name: n, kind: 'cylinder', from: r5(sub(p, scale(N, 0.004))), to: r5(add(p, scale(N, h))), radius: r, segments: seg, pattern: { count, axis: r5(N), center: r5(center) }, bone, ...K.M(m) });
  return [n];
}

// A wheel on `bone` centred at `center`, spinning about `axis` (outward = the side its hub faces): tyre, dish, hub cap
// and a bolt circle that SITS on the hub face (the tank's bolts hovered 23 mm off a dished face).
// axle: {bone, to} adds a stub axle on the carrier bone from inside the hub to `to` (declared as passing through it).
// bolts: count (0 / false = no bolt ring). hubLook: {color, material} for the dish and cap instead of the palette's
// gunmetal / graphite (material: a preset like 'chrome' or a material the doc defines).
export function wheel(K, n, bone, center, axis, { radius = 0.35, width = 0.22, hub = 0.4, bolts = 6, tyre = 'rubber', dish = 'gunmetal', cap = 'graphite', seg = 28, axle = null, hubLook = null } = {}) {
  const look = hubLook ? { ...(hubLook.color != null ? { color: hubLook.color } : {}), ...(hubLook.material != null ? { material: hubLook.material } : {}) } : {};
  const A = axisVec(axis), w = width, R = radius, hr = R * hub;
  const a = sub(center, scale(A, w / 2)), b = add(center, scale(A, w / 2));
  const inset = Math.min(0.03, w * 0.15), tr = Math.min(0.06, R * 0.22); // hub face sunk by inset; tyre wall depth tr
  K.rev(`${n}_tyre`, bone, a, b, [[R - tr, 0], [R - 0.006, 0], [R, 0.01], [R, w - 0.01], [R - 0.006, w], [R - tr, w]], tyre, { segments: seg });
  K.rev(`${n}_dish`, bone, a, b, [[0, 0.01], [R - tr + 0.002, 0.01], [R - tr + 0.002, w - 0.012], [hr + 0.02, w - 0.012], [hr, w - inset], [0, w - inset]], dish, { segments: seg, ...look });
  const face = add(a, scale(A, w - inset)); // the hub face plane
  K.cyl(`${n}_cap`, bone, sub(face, scale(A, 0.002)), add(face, scale(A, inset * 0.6)), hr * 0.45, cap, { segments: 16, ...look });
  if (bolts) boltCircle(K, `${n}_bolts`, bone, face, A, hr * 0.72, bolts, { r: Math.max(0.008, hr * 0.07), h: Math.max(0.01, inset * 0.5) });
  const out = [`${n}_tyre`, `${n}_dish`, `${n}_cap`, ...(bolts ? [`${n}_bolts`] : [])];
  if (axle) {
    const ar = hr * 0.35, inner = add(a, scale(A, w * 0.5));
    K.cyl(`${n}_axle`, axle.bone, inner, axle.to, ar, axle.m || 'steel', { segments: 14 });
    K.allow(`${n}_axle`, `${n}_dish`, 'stub axle in its hub', Math.PI * ar * ar * w * 1e6 * 1.05);
    out.push(`${n}_axle`);
  }
  return out;
}

// A clevis: two cheek plates either side of an eye and a pin through all three. pin = pin centre, axis = pin axis,
// root = where the lug grows from on `bone` (a point on that part's surface; the cheeks reach 6 mm into it).
// eye = radius of the eye it holds; gap = side clearance. Declares the pin through the eye (`eyePart`).
// When root lies along the pin axis (a ram beside a part, its lug on the part's side face) it is a single-shear EAR
// instead: a boss from the root along the axis to just short of the eye, and the pin on through the eye with a head.
export function clevis(K, n, bone, pin, axis, root, { eye, eyePart, t = null, gap = 0.002, pinR = null, m = 'graphite', pinM = 'steel' } = {}) {
  const A = axisVec(axis), T = t ?? Math.max(0.01, eye * 0.45), w = eye * 0.95, pr = pinR ?? eye * 0.42;
  const toRoot = sub(root, pin), along = dot(toRoot, A), radial = len(sub(toRoot, scale(A, along)));
  if (Math.abs(along) > radial) {
    const s = Math.sign(along), face = add(pin, scale(A, along + s * 0.006)), near = add(pin, scale(A, s * (eye + gap)));
    K.cyl(`${n}_ear`, bone, face, near, w, m, { segments: 14 });
    K.cyl(`${n}_pin`, bone, add(near, scale(A, s * 0.004)), sub(pin, scale(A, s * (eye + 0.008))), pr, pinM, { segments: 12 });
    K.cyl(`${n}_head`, bone, sub(pin, scale(A, s * (eye + 0.002))), sub(pin, scale(A, s * (eye + 0.012))), pr * 1.6, pinM, { segments: 12 });
    if (eyePart) K.allow(`${n}_pin`, eyePart, 'ear pin through its eye', Math.PI * pr * pr * 2 * eye * 1e6 * 1.05);
    return [`${n}_ear`, `${n}_pin`, `${n}_head`];
  }
  const dir = norm(sub(toRoot, scale(A, along))), wide = norm(cross(A, dir));
  const rootIn = add(pin, add(scale(dir, len(sub(toRoot, scale(A, dot(toRoot, A)))) + 0.006), scale(A, 0)));
  const names = [];
  for (const s of [-1, 1]) {
    const off = scale(A, s * (eye + gap + T / 2)), c = add(pin, off), r0 = add(rootIn, off);
    K.hull(`${n}_cheek${s < 0 ? 'a' : 'b'}`, bone, [add(c, scale(wide, w)), add(c, scale(wide, -w)), add(r0, scale(wide, w * 1.3)), add(r0, scale(wide, -w * 1.3))], m, { radius: T / 2 });
    names.push(`${n}_cheek${s < 0 ? 'a' : 'b'}`);
  }
  const span = eye + gap + T + 0.006;
  K.cyl(`${n}_pin`, bone, sub(pin, scale(A, span)), add(pin, scale(A, span)), pr, pinM, { segments: 12 });
  names.push(`${n}_pin`);
  if (eyePart) K.allow(`${n}_pin`, eyePart, 'clevis pin through its eye', Math.PI * pr * pr * 2 * eye * 1e6 * 1.05);
  return names;
}

// A hydraulic ram between two bones, mounted on a clevis at each end (VTOL lesson: lugs modelled through the pin
// count as clashes, so the cheeks stand either side of the eye). axis = the pins' axis (normally the hinge axis of
// the joint the ram works). fromRoot / toRoot = where each lug grows from (on the fromBone / toBone part).
// swing: {pivot, axis, min, max} = the joint between the two ends (the `to` end turns about it, degrees): the ram
// is sized for that range, so it never pulls apart or bottoms out (check reports piston-travel otherwise). It throws
// when no single-stage ram can cover the range (pin distance ratio over ~1.85): move the pins or use two stages.
export function ram(K, n, { from, fromBone, to, toBone, axis, fromRoot, toRoot, radius = 0.04, rodRadius = null, cylLength, rodLength, swing = null, m = 'graphite', rod = 'steel' }) {
  if (swing && cylLength == null && rodLength == null) {
    const P = swing.pivot, A = axisVec(swing.axis), d0 = len(sub(to, from));
    let lo = Infinity, hi = 0;
    for (let i = 0; i <= 48; i++) { const d = len(sub(rotateAbout(to, P, A, swing.min + ((swing.max - swing.min) * i) / 48), from)); lo = Math.min(lo, d, d0); hi = Math.max(hi, d, d0); }
    const L = hi * 0.53; // cylinder = rod = L: still 6% engaged at the longest, and each shorter than the shortest pin distance
    if (L > lo * 0.97) throw new Error(`ram '${n}': pin distance runs ${RT(lo)}..${RT(hi)} m over the swing; a single-stage ram needs the longest under 1.83x the shortest. Move the pins (further from the pivot shortens the ratio) or split the travel.`);
    cylLength = RT(L / d0); rodLength = RT(L / d0);
  }
  K.O('add_piston', { name: n, from: r5(from), fromBone, to: r5(to), toBone, radius, ...(rodRadius ? { rodRadius } : {}), ...(cylLength ? { cylLength } : {}), ...(rodLength ? { rodLength } : {}), color: K.palette[m], rodColor: K.palette[rod], material: `${K.prefix}${m}`, rodMaterial: `${K.prefix}${rod}`, segments: 14 });
  const side = n.match(/\.[LR]$/)?.[0] || '', base = n.replace(/\.[LR]$/, '');
  return [
    ...clevis(K, `${base}_mount_a${side}`, fromBone, from, axis, fromRoot, { eye: radius * 1.15, eyePart: `${base}_cyl${side}` }),
    ...clevis(K, `${base}_mount_b${side}`, toBone, to, axis, toRoot, { eye: radius * 0.9, eyePart: `${base}_rod${side}` }),
  ];
}

// Louvred vent: count slats on a face, each a sloped blade standing h proud. center on the face, normal out of it,
// along = the direction the row runs, size = [row length, blade length].
export function louvres(K, n, bone, center, normal, along, size, { count = 6, h = 0.02, t = 0.008, m = 'graphite', frame = 'gunmetal' } = {}) {
  const N = axisVec(normal), U = norm(sub(axisVec(along), scale(N, dot(axisVec(along), N)))), V = cross(N, U);
  const [L, W] = size, pitch = L / count;
  const corner = (u, v, d) => add(center, add(add(scale(U, u), scale(V, v)), scale(N, d)));
  K.hull(`${n}_frame`, bone, [corner(-L / 2 - 0.02, -W / 2 - 0.02, -0.004), corner(L / 2 + 0.02, -W / 2 - 0.02, -0.004), corner(L / 2 + 0.02, W / 2 + 0.02, -0.004), corner(-L / 2 - 0.02, W / 2 + 0.02, -0.004),
    corner(-L / 2 - 0.01, -W / 2 - 0.01, 0.006), corner(L / 2 + 0.01, -W / 2 - 0.01, 0.006), corner(L / 2 + 0.01, W / 2 + 0.01, 0.006), corner(-L / 2 - 0.01, W / 2 + 0.01, 0.006)], frame);
  const u0 = -L / 2 + pitch / 2;
  K.hull(`${n}_slats`, bone, [corner(u0 - pitch * 0.3, -W / 2, 0.004), corner(u0 - pitch * 0.3 + t, -W / 2, 0.004), corner(u0 - pitch * 0.3, W / 2, 0.004), corner(u0 - pitch * 0.3 + t, W / 2, 0.004),
    corner(u0 + pitch * 0.3, -W / 2, h), corner(u0 + pitch * 0.3 + t, -W / 2, h), corner(u0 + pitch * 0.3, W / 2, h), corner(u0 + pitch * 0.3 + t, W / 2, h)], m, { pattern: { count, step: r5(scale(U, pitch)) } });
  return [`${n}_frame`, `${n}_slats`];
}

// Hazard chevrons: count parallelogram stripes on a face (signal colour by default), each `h` proud.
export function chevrons(K, n, bone, center, normal, along, size, { count = 4, h = 0.004, slant = 0.5, m = 'signal' } = {}) {
  const N = axisVec(normal), U = norm(sub(axisVec(along), scale(N, dot(axisVec(along), N)))), V = cross(N, U);
  const [L, W] = size, pitch = L / count, sw = pitch * 0.5;
  const P = (u, v, d) => add(center, add(add(scale(U, u), scale(V, v)), scale(N, d)));
  const u0 = -L / 2, k = slant * W;
  K.hull(n, bone, [P(u0, -W / 2, -0.003), P(u0 + sw, -W / 2, -0.003), P(u0 + k, W / 2, -0.003), P(u0 + k + sw, W / 2, -0.003),
    P(u0, -W / 2, h), P(u0 + sw, -W / 2, h), P(u0 + k, W / 2, h), P(u0 + k + sw, W / 2, h)], m, { pattern: { count, step: r5(scale(U, pitch)) } });
  return [n];
}

// A sensor lamp on a face: housing ring and a glowing lens. dir = where it looks (out of the face).
export function lamp(K, n, bone, at, dir, { r = 0.05, depth = 0.04, m = 'graphite', lens = 'glow' } = {}) {
  const D = axisVec(dir);
  K.cyl(`${n}_housing`, bone, sub(at, scale(D, 0.006)), add(at, scale(D, depth)), r, m, { segments: 18 });
  K.cyl(`${n}_lens`, bone, add(at, scale(D, depth - 0.004)), add(at, scale(D, depth + 0.006)), r * 0.78, lens, { segments: 18 });
  return [`${n}_housing`, `${n}_lens`];
}
