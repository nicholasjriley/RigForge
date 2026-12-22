// City kit: rubble piles, street props and vehicles as first-class ops (add_rubble, add_prop, add_vehicle), low poly,
// sharing a handful of city_* materials so a game can batch them. Front = +z, ground y = 0, centred on the origin;
// `at` / `yaw` place them like add_building.
// - add_rubble: a mound with slabs, blocks and rebar sticking out, in a building's colours (what a collapse leaves).
// - add_prop: lamp, traffic light, signs, hydrant, bench, bin, barrier, bollard, bus stop, mailbox, cone, planter,
//   tree, parking meter, phone box. The prop rides a bone pivoting at its base, with a `knock` clip (topples over,
//   destruction_clip) unless clips:false.
// - add_vehicle: hatch, sedan, van, bus, schoolbus. Bones body / cabin (roof + glass) / hood / trunk / doors / wheels;
//   clips drive (wheels roll), squish (stepped on: the cabin sinks into the body, wheels splay, hood buckles, doors
//   spring), flip (rolls over onto its roof), wreck_n/e/s/w (hood, doors, wheels and cabin blown off, destruct.js).
import { place, ZFIGHT_PARAM } from './building.js';
import { makeClip } from './destruct-ops.js';
import { quatFromEuler, quatMul, quatInv, quatRotate } from './math.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const rv = (v) => v.map(r3);
function rng(seed) { let a = (seed | 0) + 0x632be5ab; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const CITY_MATERIALS = {
  city_paint: { base: 'paint', rough: 0.35 }, city_glass: { base: 'gloss', metal: 0.3, rough: 0.1 }, city_rubber: { base: 'rubber' },
  city_metal: { base: 'metal', rough: 0.45 }, city_light: { base: 'glow', emissive: '#fff1c8', glow: 1 }, city_tail: { base: 'glow', emissive: '#ff3020', glow: 0.8 },
  city_concrete: { base: 'stone' }, city_dust: { base: 'stone', rough: 1 }, city_wood: { base: 'wood' }, city_leaf: { base: 'matte' },
  city_plastic: { base: 'plastic' }, city_signal_r: { base: 'glow', emissive: '#ff3020', glow: 1 }, city_signal_g: { base: 'glow', emissive: '#40ff70', glow: 1 },
  city_signal_a: { base: 'glow', emissive: '#ffb020', glow: 0.6 },
};
const CAR_COLORS = ['#c8352e', '#2f6fb3', '#e8e2d6', '#3e4247', '#e0a42a', '#2f6b4f', '#8d8f94', '#7a2430', '#1c1b1e', '#5d8fa8', '#d8d2c4'];

function kit(state, name) {
  if (state.bones.some((b) => b.name === name)) throw new Error(`'${name}' already exists: give each one its own name`);
  state.materials ||= {};
  for (const [k, v] of Object.entries(CITY_MATERIALS)) state.materials[k] ||= { ...v };
  const bone0 = state.bones.length, solid0 = state.solids.length;
  let n = 0;
  const S = (bone, prim, color, material) => state.solids.push({ name: `${name}_${n++}`, csg: { prim }, color, bone, material });
  const K = {
    bone0, solid0,
    bone: (b, parent, head, tail) => state.bones.push({ name: b, parent: parent || null, head: rv(head), tail: rv(tail) }),
    box: (b, c, s, color, mat, rot) => { if (s.every((v) => v > 0.002)) S(b, { kind: 'box', center: rv(c), size: rv(s), ...(rot ? { rotation: rv(rot) } : {}) }, color, mat); },
    cyl: (b, from, to, r, color, mat, seg = 8, tip = null) => S(b, { kind: tip == null ? 'cylinder' : 'cone', from: rv(from), to: rv(to), radius: r3(r), segments: seg, ...(tip != null ? { tipRadius: r3(tip) } : {}) }, color, mat),
    hull: (b, pts, color, mat) => S(b, { kind: 'hull', points: pts.map(rv) }, color, mat),
    extrude: (b, c, profile, depth, color, mat, rot) => S(b, { kind: 'extrude', center: rv(c), profile: profile.map(rv), depth: r3(depth), ...(rot ? { rotation: rv(rot) } : {}) }, color, mat),
    count: () => n,
  };
  return K;
}
// turn clip keys authored at yaw 0 to the placed yaw (moves are in world-aligned parent frames)
function yawKeys(clip, yaw) {
  if (!yaw) return clip;
  const qy = quatFromEuler([0, yaw, 0]), iq = quatInv(qy);
  for (const keys of Object.values(clip.quats || {})) for (const k of keys) k[1] = quatMul(quatMul(qy, k[1]), iq).map(r3x);
  for (const keys of Object.values(clip.moves || {})) for (const k of keys) k[1] = quatRotate(qy, k[1]).map(r3x);
  return clip;
}
const r3x = (x) => Math.round(x * 1e5) / 1e5;
const qa = (axis, deg) => { const s = Math.sin((deg * Math.PI) / 360); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos((deg * Math.PI) / 360)].map(r3x); };
const PLACE = { at: { type: 'array', desc: 'Place it at [x, z].' }, yaw: { type: 'number', default: 0, desc: 'Turn it 0, 90, 180 or 270 degrees.' }, seed: { type: 'number', default: 1, desc: 'Variation seed.' }, ...ZFIGHT_PARAM };

// ---------------------------------------------------------------- rubble
function applyRubble(state, p) {
  const name = p.name || 'rubble', [W, D] = p.size || [8, 8];
  if (!(W >= 0.5 && D >= 0.5)) throw new Error('add_rubble.size: [w, d] >= 0.5 m');
  const H = p.height ?? Math.min(4, Math.max(0.4, 0.22 * Math.min(W, D))), rnd = rng((p.seed ?? 1) * 104729 + W * 31 + D);
  const col = { dust: '#8a857c', concrete: '#9c9890', rebar: '#6e3a2a', ...(p.colors || {}) };
  const accents = [].concat(col.accent || ['#8a4433', '#a9a59c']);
  const K = kit(state, name);
  K.bone(name, null, [0, 0, 0], [0, 0.5, 0]);
  // the mound: a low hull, lumpy
  const ring = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + rnd() * 0.3; ring.push([Math.cos(a) * W / 2 * (0.85 + rnd() * 0.15), 0, Math.sin(a) * D / 2 * (0.85 + rnd() * 0.15)]); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + rnd(); ring.push([Math.cos(a) * W / 2 * 0.5, H * (0.45 + rnd() * 0.2), Math.sin(a) * D / 2 * 0.5]); }
  for (let i = 0; i < 2; i++) ring.push([(rnd() - 0.5) * W * 0.3, H * (0.85 + rnd() * 0.15), (rnd() - 0.5) * D * 0.3]);
  K.hull(name, ring, col.dust, 'city_dust');
  const surf = (x, z) => H * Math.max(0, 1 - Math.hypot((x / W) * 2, (z / D) * 2)) * 0.9;
  const pieces = Math.round((p.density ?? 1) * Math.min(14, 3 + (W * D) / 8));
  const s = Math.min(W, D);
  for (let i = 0; i < pieces; i++) {
    const x = (rnd() - 0.5) * W * 0.8, z = (rnd() - 0.5) * D * 0.8, y = surf(x, z);
    const slab = rnd() < 0.55, c = rnd() < 0.4 ? accents[Math.floor(rnd() * accents.length)] : col.concrete;
    const sz = slab ? [s * (0.15 + rnd() * 0.25), Math.min(0.35, 0.12 + s * 0.02), s * (0.12 + rnd() * 0.2)] : Array.from({ length: 3 }, () => s * (0.06 + rnd() * 0.1));
    K.box(name, [x, y + sz[1] * 0.1, z], sz, c, 'city_concrete', [(rnd() - 0.5) * 70, rnd() * 180, (rnd() - 0.5) * 70]);
  }
  for (let i = 0; i < Math.round((p.rebar ?? 1) * Math.min(8, 1 + s / 2)); i++) {
    const x = (rnd() - 0.5) * W * 0.6, z = (rnd() - 0.5) * D * 0.6, y = surf(x, z), L = 0.6 + rnd() * Math.min(2, s * 0.25);
    const a = rnd() * Math.PI * 2, tilt = 0.3 + rnd() * 0.8;
    K.cyl(name, [x, y - 0.1, z], [x + Math.cos(a) * Math.sin(tilt) * L, y + Math.cos(tilt) * L, z + Math.sin(a) * Math.sin(tilt) * L], 0.03, col.rebar, 'city_metal', 4);
  }
  if (p.at || p.yaw) place(state, K.bone0, K.solid0, [], [], p.at || [0, 0], p.yaw || 0);
  state.settings.mergeSolids = true;
  if (p.zfight === 'recess') state.settings.zfightFix = 'recess';
  return { rubble: name, pieces, height: r3(H) };
}

// ---------------------------------------------------------------- street props
export const PROPS = ['lamp', 'traffic_light', 'stop_sign', 'street_sign', 'hydrant', 'bench', 'bin', 'barrier', 'bollard', 'bus_stop', 'mailbox', 'cone', 'planter', 'tree', 'meter', 'phone_box'];
function applyProp(state, p) {
  const kind = p.kind, name = p.name || kind, rnd = rng((p.seed ?? 1) * 7717);
  const K = kit(state, name), b = `${name}_body`;
  K.bone(name, null, [0, 0, 0], [0, 0.3, 0]);
  K.bone(b, name, [0, 0, 0], [0, 1, 0]);
  const grey = '#5d6066', dark = '#2b2d30', pick = (l) => l[Math.floor(rnd() * l.length)];
  const color = p.color;
  switch (kind) {
    case 'lamp': {
      const h = p.height ?? 6.5;
      K.cyl(b, [0, 0, 0], [0, 0.5, 0], 0.16, dark, 'city_metal', 6);
      K.cyl(b, [0, 0.5, 0], [0, h, 0], 0.07, color || grey, 'city_metal', 6);
      K.box(b, [0, h - 0.05, 0.7], [0.08, 0.08, 1.4], color || grey, 'city_metal');
      K.box(b, [0, h - 0.12, 1.4], [0.35, 0.16, 0.6], dark, 'city_metal');
      K.box(b, [0, h - 0.22, 1.4], [0.28, 0.04, 0.5], '#fff1c8', 'city_light');
      break;
    }
    case 'traffic_light': {
      const h = 5.2, arm = p.length ?? 4;
      K.cyl(b, [0, 0, 0], [0, h, 0], 0.1, color || '#3a4a3e', 'city_metal', 6);
      K.box(b, [0, h - 0.1, arm / 2], [0.1, 0.1, arm], color || '#3a4a3e', 'city_metal');
      for (const [z, y] of [[arm - 0.2, h - 0.65], [0.18, 2.9]]) {
        K.box(b, [0, y, z], [0.34, 1.0, 0.3], '#1c1b1e', 'city_metal');
        const lit = Math.floor(rnd() * 3);
        [['#ff3020', 'city_signal_r'], ['#ffb020', 'city_signal_a'], ['#40ff70', 'city_signal_g']].forEach(([c, m], i) =>
          K.box(b, [0, y + 0.3 - i * 0.3, z + 0.16], [0.18, 0.18, 0.04], i === lit ? c : '#2a2a2a', i === lit ? m : 'city_plastic'));
      }
      break;
    }
    case 'stop_sign': {
      K.cyl(b, [0, 0, 0], [0, 2.4, 0], 0.035, grey, 'city_metal', 4);
      K.cyl(b, [0, 2.3, 0.04], [0, 2.3, 0.07], 0.38, color || '#c8352e', 'city_plastic', 8);
      K.cyl(b, [0, 2.3, 0.07], [0, 2.3, 0.075], 0.28, '#f2f0ea', 'city_plastic', 8);
      break;
    }
    case 'street_sign': {
      K.cyl(b, [0, 0, 0], [0, 3, 0], 0.035, grey, 'city_metal', 4);
      K.box(b, [0.45, 2.85, 0], [0.9, 0.22, 0.03], color || '#2f6b4f', 'city_plastic');
      K.box(b, [0, 2.6, 0.45], [0.03, 0.22, 0.9], color || '#2f6b4f', 'city_plastic');
      break;
    }
    case 'hydrant': {
      const c = color || pick(['#c8352e', '#e0a42a']);
      K.cyl(b, [0, 0, 0], [0, 0.12, 0], 0.17, c, 'city_paint', 8);
      K.cyl(b, [0, 0.12, 0], [0, 0.62, 0], 0.13, c, 'city_paint', 8);
      K.cyl(b, [0, 0.62, 0], [0, 0.8, 0], 0.13, c, 'city_paint', 8, 0.05);
      K.cyl(b, [-0.22, 0.45, 0], [0.22, 0.45, 0], 0.05, '#d8d2c4', 'city_metal', 6);
      K.cyl(b, [0, 0.4, 0], [0, 0.4, 0.2], 0.065, '#d8d2c4', 'city_metal', 6);
      break;
    }
    case 'bench': {
      const L = p.length ?? 1.8, wood = color || '#7a4f2c';
      K.box(b, [0, 0.45, 0], [L, 0.06, 0.45], wood, 'city_wood');
      K.box(b, [0, 0.75, -0.24], [L, 0.35, 0.05], wood, 'city_wood', [-12, 0, 0]);
      for (const x of [-L / 2 + 0.15, L / 2 - 0.15]) K.box(b, [x, 0.38, -0.05], [0.06, 0.76, 0.5], dark, 'city_metal');
      break;
    }
    case 'bin': {
      K.cyl(b, [0, 0, 0], [0, 0.9, 0], 0.3, color || '#2f6b4f', 'city_plastic', 8);
      K.cyl(b, [0, 0.9, 0], [0, 1.0, 0], 0.32, dark, 'city_plastic', 8);
      break;
    }
    case 'barrier': {
      const L = p.length ?? 2;
      K.extrude(b, [0, 0, 0], [[-0.3, 0], [0.3, 0], [0.09, 0.3], [0.08, 0.81], [-0.08, 0.81], [-0.09, 0.3]], L, color || '#c9c5bc', 'city_concrete', [0, 90, 0]);
      K.box(b, [0, 0.65, 0], [0.18, 0.12, L * 0.9], '#e0a42a', 'city_paint');
      break;
    }
    case 'bollard': {
      K.cyl(b, [0, 0, 0], [0, 0.9, 0], 0.11, color || '#3e4247', 'city_metal', 6);
      K.box(b, [0, 0.75, 0], [0.24, 0.06, 0.24], '#e0a42a', 'city_paint');
      break;
    }
    case 'bus_stop': {
      const L = p.length ?? 3.6;
      for (const x of [-L / 2, L / 2]) K.box(b, [x, 1.25, -0.6], [0.08, 2.5, 0.08], grey, 'city_metal');
      K.box(b, [0, 2.55, 0], [L + 0.3, 0.1, 1.6], color || '#3e4247', 'city_metal');
      K.box(b, [0, 1.35, -0.62], [L, 1.9, 0.04], '#7fa8b8', 'city_glass');
      K.box(b, [-L / 2, 1.35, 0], [0.04, 1.9, 1.1], '#7fa8b8', 'city_glass');
      K.box(b, [0.3, 0.45, -0.4], [L * 0.6, 0.06, 0.4], '#7a4f2c', 'city_wood');
      K.box(b, [L / 2 - 0.1, 1.6, -0.55], [0.05, 1.2, 0.8], '#e8e2d6', 'city_light');
      break;
    }
    case 'mailbox': {
      K.extrude(b, [0, 0.75, 0], [[-0.25, -0.45], [0.25, -0.45], [0.25, 0.25], [0.15, 0.4], [-0.15, 0.4], [-0.25, 0.25]], 0.5, color || '#22345e', 'city_paint');
      K.box(b, [0, 0.12, 0], [0.4, 0.24, 0.4], dark, 'city_metal');
      break;
    }
    case 'cone': {
      K.box(b, [0, 0.02, 0], [0.4, 0.04, 0.4], dark, 'city_rubber');
      K.cyl(b, [0, 0.04, 0], [0, 0.75, 0], 0.15, color || '#e07b28', 'city_plastic', 6, 0.03);
      break;
    }
    case 'planter': {
      K.box(b, [0, 0.3, 0], [1.2, 0.6, 1.2], color || '#a9a59c', 'city_concrete');
      K.hull(b, [[-0.5, 0.6, -0.5], [0.5, 0.6, -0.5], [0.5, 0.6, 0.5], [-0.5, 0.6, 0.5], [0, 1.3, 0], [0.3, 1.0, 0.2], [-0.3, 1.05, -0.25]], '#3f7a34', 'city_leaf');
      break;
    }
    case 'tree': {
      const h = p.height ?? 5 + rnd() * 2;
      K.cyl(b, [0, 0, 0], [0, h * 0.5, 0], 0.15, '#5b3a2e', 'city_wood', 5, 0.1);
      const pts = [];
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + rnd(), r = h * (0.22 + rnd() * 0.1); pts.push([Math.cos(a) * r, h * (0.45 + rnd() * 0.25), Math.sin(a) * r]); }
      pts.push([0, h, 0], [0, h * 0.4, 0]);
      K.hull(b, pts, color || pick(['#3f7a34', '#4f8a3c', '#5a7a2c']), 'city_leaf');
      break;
    }
    case 'meter': {
      K.cyl(b, [0, 0, 0], [0, 1.1, 0], 0.04, grey, 'city_metal', 4);
      K.box(b, [0, 1.25, 0], [0.18, 0.3, 0.14], color || '#8d8f94', 'city_metal');
      break;
    }
    case 'phone_box': {
      const c = color || '#c8352e';
      K.box(b, [0, 1.2, 0], [1, 2.4, 1], c, 'city_paint');
      for (const z of [0.505, -0.505]) K.box(b, [0, 1.3, z], [0.7, 1.6, 0.02], '#7fa8b8', 'city_glass');
      K.box(b, [0, 2.45, 0], [1.1, 0.1, 1.1], c, 'city_paint');
      K.box(b, [0, 2.25, 0.51], [0.7, 0.15, 0.02], '#fff1c8', 'city_light');
      break;
    }
    default: throw new Error(`add_prop.kind '${kind}': one of ${PROPS.join(', ')}`);
  }
  if (p.at || p.yaw) place(state, K.bone0, K.solid0, [], [], p.at || [0, 0], p.yaw || 0);
  state.settings.mergeSolids = true;
  if (p.zfight === 'recess') state.settings.zfightFix = 'recess';
  if (p.clips !== false) makeClip(state, { mode: 'topple', bones: [b], dir: p.knockDir || [0, 1], toppleAngle: 88, breakAt: 0.97, bounce: 0.15, spin: 0.2, pile: 0, bury: 0, restTilt: 0, seed: p.seed ?? 1 }, `${p.clipPrefix ?? ''}knock`);
  return { prop: name, kind, solids: K.count() };
}

// ---------------------------------------------------------------- vehicles
export const VEHICLES = {
  hatch: { L: 3.7, W: 1.68, H: 1.45, r: 0.3, wb: 2.4, belt: 0.86, hood: 0.8, trunk: 0, rearSlope: 0.15, doors: 2 },
  sedan: { L: 4.4, W: 1.75, H: 1.42, r: 0.31, wb: 2.65, belt: 0.84, hood: 1.05, trunk: 0.85, rearSlope: 0.45, doors: 4 },
  van: { L: 4.9, W: 1.9, H: 2.05, r: 0.33, wb: 3.0, belt: 0.95, hood: 0.7, trunk: 0, rearSlope: 0.02, doors: 2 },
  bus: { L: 11, W: 2.5, H: 3.05, r: 0.5, wb: 5.8, belt: 1.25, hood: 0, trunk: 0, bus: true },
  schoolbus: { L: 10, W: 2.4, H: 2.95, r: 0.48, wb: 5.2, belt: 1.25, hood: 1.6, trunk: 0, bus: true },
};
function applyVehicle(state, p) {
  const kind = p.kind, V = { ...VEHICLES[kind] };
  if (!VEHICLES[kind]) throw new Error(`add_vehicle.kind '${kind}': one of ${Object.keys(VEHICLES).join(', ')}`);
  for (const k of ['L', 'W', 'H']) if (p[{ L: 'length', W: 'width', H: 'height' }[k]] != null) V[k] = p[{ L: 'length', W: 'width', H: 'height' }[k]];
  if (p.wheelRadius) V.r = p.wheelRadius;
  if (p.length) V.wb = VEHICLES[kind].wb * (V.L / VEHICLES[kind].L);
  const name = p.name || kind, rnd = rng((p.seed ?? 1) * 3301);
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const body = p.color || (kind === 'schoolbus' ? '#e8b020' : kind === 'bus' ? pick(['#d8d2c4', '#2f6fb3', '#c8352e', '#2f6b4f']) : pick(CAR_COLORS));
  const trim = p.trim || (V.bus ? pick(['#22345e', '#c8352e', '#1c1b1e', '#e0a42a']) : '#2b2d30'), glass = p.glass || '#22303a', rub = '#1c1b1e';
  const K = kit(state, name);
  const { L, W, H, r, wb, belt } = V, f = L / 2, bk = -L / 2, y0 = r * 0.85, cx = (bk + f) / 2;
  const B = `${name}_body`, C = `${name}_cabin`;
  K.bone(name, null, [0, 0, 0], [0, 0.3, 0]);
  const bodyC = [0, (y0 + belt) / 2, cx];
  K.bone(B, name, bodyC, [0, bodyC[1] + 0.5, cx]);
  // cabin footprint along z
  let cf, cr, tf, tr;
  if (V.bus) { cf = f - (V.hood || 0); cr = bk; tf = cf - (V.hood ? 0.15 : 0.05); tr = bk + 0.05; }
  else { cf = f - V.hood; cr = bk + (V.trunk || 0.12); tf = cf - (H - belt) * 0.85; tr = cr + V.rearSlope + (V.trunk ? 0.1 : 0); }
  const cabC = [0, (belt + H) / 2, (cf + cr) / 2];
  K.bone(C, B, cabC, [0, cabC[1] + 0.5, cabC[2]]);
  // ---- lower body
  const hw = W / 2;
  if (V.bus) {
    K.box(B, [0, (y0 + belt) / 2, cx], [W, belt - y0, L], body, 'city_paint');
    K.box(B, [0, belt - 0.12, cx], [W + 0.02, 0.18, L + 0.02], trim, 'city_paint');
    if (V.hood) K.hull(B, [[-hw + 0.15, belt, f], [hw - 0.15, belt, f], [-hw + 0.1, belt + 0.55, cf], [hw - 0.1, belt + 0.55, cf], [-hw + 0.15, belt + 0.45, f - 0.15], [hw - 0.15, belt + 0.45, f - 0.15], [-hw + 0.1, belt, cf], [hw - 0.1, belt, cf]], body, 'city_paint');
  } else {
    const fr = f - 0.08, rr = bk + 0.06;
    K.hull(B, [[-hw, y0, f - 0.2], [hw, y0, f - 0.2], [-hw + 0.1, y0 + 0.12, fr], [hw - 0.1, y0 + 0.12, fr], [-hw + 0.1, belt - 0.12, fr], [hw - 0.1, belt - 0.12, fr], [-hw, belt - 0.02, f - 0.3], [hw, belt - 0.02, f - 0.3],
      [-hw, belt, rr + 0.15], [hw, belt, rr + 0.15], [-hw + 0.08, belt - 0.06, rr], [hw - 0.08, belt - 0.06, rr], [-hw + 0.08, y0 + 0.12, rr], [hw - 0.08, y0 + 0.12, rr], [-hw, y0, bk + 0.2], [hw, y0, bk + 0.2]], body, 'city_paint');
  }
  // ---- cabin: glass block + roof (+ pillars)
  if (V.bus) {
    const top = H - 0.18;
    K.box(C, [0, (belt + top) / 2, (cf + cr) / 2], [W - 0.04, top - belt, cf - cr], body, 'city_paint');
    for (const s of [-1, 1]) {
      const nwin = Math.max(3, Math.round((cf - cr) / 1.5)), wl = (cf - cr - 0.4) / nwin;
      for (let i = 0; i < nwin; i++) K.box(C, [s * (hw - 0.01), belt + 0.35 + (top - belt - 0.55) / 2, cr + 0.2 + (i + 0.5) * wl], [0.04, top - belt - 0.55, wl - 0.14], glass, 'city_glass');
    }
    K.box(C, [0, belt + 0.25 + (top - belt - 0.35) / 2, cf + 0.01], [W - 0.25, top - belt - 0.35, 0.04], glass, 'city_glass');
    K.box(C, [0, top - 0.12, cf + 0.03], [W * 0.6, 0.22, 0.04], '#ffb020', 'city_signal_a');
    K.box(C, [0, belt + 0.5 + (top - belt - 0.8) / 2, cr - 0.01], [W - 0.6, top - belt - 0.8, 0.04], glass, 'city_glass');
    K.box(C, [0, top + 0.08, (cf + cr) / 2], [W, 0.16, cf - cr], kind === 'schoolbus' ? body : '#d8d2c4', 'city_paint');
    if (kind === 'bus') K.box(C, [0, top + 0.32, cr + (cf - cr) * 0.3], [W * 0.6, 0.32, 2.2], '#b8b8b2', 'city_metal');
    if (kind === 'schoolbus') for (const s of [-1, 1]) K.box(C, [s * (hw + 0.005), belt + 0.12, (cf + cr) / 2], [0.02, 0.08, cf - cr], '#1c1b1e', 'city_paint');
  } else {
    const ih = hw - 0.06, it = hw - 0.2;
    K.hull(C, [[-ih, belt, cr], [ih, belt, cr], [-ih, belt, cf], [ih, belt, cf], [-it, H - 0.07, tr], [it, H - 0.07, tr], [-it, H - 0.07, tf], [it, H - 0.07, tf]], glass, 'city_glass');
    K.hull(C, [[-it - 0.03, H - 0.08, tr - 0.03], [it + 0.03, H - 0.08, tr - 0.03], [-it - 0.03, H - 0.08, tf + 0.03], [it + 0.03, H - 0.08, tf + 0.03], [-it + 0.02, H, tr + 0.02], [it - 0.02, H, tr + 0.02], [-it + 0.02, H, tf - 0.02], [it - 0.02, H, tf - 0.02]], body, 'city_paint');
    // pillars: A, (B), C as thin slanted prisms on each side
    const pil = (zb, zt) => { for (const s of [-1, 1]) K.hull(C, [[s * (ih + 0.012), belt, zb - 0.05], [s * (ih + 0.012), belt, zb + 0.05], [s * (it + 0.012), H - 0.07, zt - 0.05], [s * (it + 0.012), H - 0.07, zt + 0.05], [s * (ih - 0.03), belt, zb], [s * (it - 0.03), H - 0.07, zt]], body, 'city_paint'); };
    pil(cf - 0.04, tf + 0.04); pil(cr + 0.04, tr - 0.04);
    if (V.doors === 4) pil((cf + cr) / 2 - 0.1, (tf + tr) / 2 - 0.05);
  }
  // ---- hood / trunk lids (their own bones: they fly off)
  const lid = (bn, z0, z1, y) => {
    const c = [0, y + 0.03, (z0 + z1) / 2];
    K.bone(bn, B, c, [c[0], c[1] + 0.3, c[2]]);
    K.box(bn, c, [W - 0.16, 0.05, Math.abs(z1 - z0)], body, 'city_paint');
  };
  if (!V.bus && V.hood) lid(`${name}_hood`, cf, f - 0.3, belt - 0.01);
  if (!V.bus && V.trunk) lid(`${name}_trunk`, bk + 0.15, cr, belt - 0.01);
  if (kind === 'schoolbus') lid(`${name}_hood`, cf, f - 0.15, belt + 0.53);
  // ---- doors (their own bones)
  const doors = [];
  if (V.bus) { // folding doors on the curb side (-x), front and middle
    for (const [i, z] of [[0, cf - 0.75], [1, (cf + cr) / 2 - 0.3]]) {
      const dn = `${name}_door${i}`, c = [-hw - 0.012, (y0 + 0.25 + (H - 0.5)) / 2, z];
      K.bone(dn, B, c, [c[0], c[1] + 0.3, z]); doors.push(dn);
      K.box(dn, c, [0.03, H - 0.75 - y0, 1.1], glass, 'city_glass');
      K.box(dn, [c[0] - 0.01, c[1], z], [0.02, H - 0.75 - y0, 0.08], trim, 'city_paint');
    }
  } else {
    const n = V.doors === 4 ? 2 : 1, dz0 = cf + 0.05, dlen = Math.min(1.25, (cf - cr) / n - 0.05);
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const z = dz0 - dlen / 2 - i * (dlen + 0.04), dn = `${name}_door${s > 0 ? 'L' : 'R'}${i}`, c = [s * (hw + 0.008), (y0 + 0.12 + belt) / 2, z];
      K.bone(dn, B, c, [c[0], c[1] + 0.3, z]); doors.push(dn);
      K.box(dn, c, [0.03, belt - y0 - 0.16, dlen], body, 'city_paint');
      K.box(dn, [s * (hw + 0.03), belt - 0.12, z - dlen * 0.3], [0.03, 0.03, 0.14], '#8d8f94', 'city_metal');
    }
  }
  // ---- wheels
  const wheels = [], az = [cx + wb / 2, cx - wb / 2], tw = V.bus ? 0.3 : 0.2;
  for (const [ai, z] of az.entries()) for (const s of [1, -1]) {
    const wn = `${name}_wheel${ai ? 'R' : 'F'}${s > 0 ? 'L' : 'R'}`, x = s * (hw - tw / 2 - 0.02);
    K.bone(wn, B, [x, r, z], [x + s * 0.2, r, z]); wheels.push(wn);
    K.cyl(wn, [x - tw / 2, r, z], [x + tw / 2, r, z], r, rub, 'city_rubber', 8);
    K.cyl(wn, [x + s * tw / 2, r, z], [x + s * (tw / 2 + 0.012), r, z], r * 0.55, '#8d8f94', 'city_metal', 6);
  }
  // ---- lights, bumpers
  const ly = V.bus ? belt - 0.45 : belt - 0.16;
  for (const s of [-1, 1]) {
    K.box(B, [s * (hw - 0.25), kind === 'schoolbus' ? belt + 0.2 : ly, f + 0.005], [0.28, 0.13, 0.04], '#fff1c8', 'city_light');
    K.box(B, [s * (hw - 0.2), V.bus ? belt - 0.3 : ly + 0.03, bk - 0.005], [0.22, V.bus ? 0.3 : 0.12, 0.04], '#c8352e', 'city_tail');
  }
  for (const z of [f + 0.02, bk - 0.02]) K.box(B, [0, y0 + 0.08, z], [W - 0.06, 0.16, 0.1], '#2b2d30', 'city_rubber');
  if (p.at || p.yaw) place(state, K.bone0, K.solid0, [], [], p.at || [0, 0], p.yaw || 0);
  state.settings.mergeSolids = true;
  if (p.zfight === 'recess') state.settings.zfightFix = 'recess';
  const yaw = p.yaw || 0, cabDrop = (H - belt) * 0.68;
  if (p.clips !== false) {
    const out = [];
    const push = (c) => { state.clips = state.clips.filter((x) => x.name !== c.name); state.clips.push(yawKeys(c, yaw)); out.push(c.name); };
    const pre = p.clipPrefix ?? '';
    // drive: the wheels roll one turn per second (moveRate = 2 pi r m/s)
    push({ name: `${pre}drive`, duration: 1, loop: true, keys: {}, quats: Object.fromEntries(wheels.map((w) => [w, [0, 120, 240, 360].map((d, i) => [i / 3, qa([1, 0, 0], d)])])) });
    // squish: stepped on
    const sq = { name: `${pre}squish`, duration: 0.6, loop: false, keys: {}, quats: {}, moves: {}, destruction: { mode: 'squish' } } /* crushing on purpose: check skips clashes */, T = [0, 0.16, 0.6];
    const K3 = (rest, hit, end) => T.map((t, i) => [t, [rest, hit, end][i]]);
    sq.moves[C] = K3([0, 0, 0], [0, -cabDrop * 1.05, 0], [0, -cabDrop, 0]); sq.quats[C] = K3([0, 0, 0, 1], qa([0, 0, 1], 5), qa([0, 0, 1], 4));
    sq.moves[B] = K3([0, 0, 0], [0, -y0 * 0.6, 0], [0, -y0 * 0.5, 0]); sq.quats[B] = K3([0, 0, 0, 1], qa([1, 0, 0], 3), qa([0, 0, 1], -2));
    for (const w of wheels) { const s = w.endsWith('L') ? 1 : -1; sq.moves[w] = K3([0, 0, 0], [s * 0.2, -0.06, 0], [s * 0.16, -0.05, 0]); sq.quats[w] = K3([0, 0, 0, 1], qa([0, 0, 1], -s * 35), qa([0, 0, 1], -s * 30)); }
    for (const d of doors) { const s = d.includes('doorL') ? 1 : -1; sq.moves[d] = K3([0, 0, 0], [s * 0.1, 0, 0], [s * 0.08, -0.04, 0]); sq.quats[d] = K3([0, 0, 0, 1], qa([0, 1, 0], s * 25), qa([0, 1, 0], s * 18)); }
    for (const lidb of [`${name}_hood`, `${name}_trunk`]) if (state.bones.some((x) => x.name === lidb)) { sq.moves[lidb] = K3([0, 0, 0], [0, 0.12, 0], [0, 0.08, 0]); sq.quats[lidb] = K3([0, 0, 0, 1], qa([1, 0, 0], lidb.endsWith('hood') ? -25 : 25), qa([1, 0, 0], lidb.endsWith('hood') ? -20 : 20)); }
    push(sq);
    // flip: rolls over sideways onto its roof
    const cy = bodyC[1], endY = H - 2 * cy;
    push({ name: `${pre}flip`, duration: 1.5, loop: false, interp: 'smooth', keys: {}, quats: { [B]: [[0, [0, 0, 0, 1]], [0.35, qa([0, 0, 1], -70)], [0.8, qa([0, 0, 1], -150)], [1.1, qa([0, 0, 1], -180)], [1.5, qa([0, 0, 1], -180)]] },
      moves: { [B]: [[0, [0, 0, 0]], [0.35, [W * 0.4, H * 0.9, 0]], [0.8, [W * 0.9, H * 0.7, 0]], [1.1, [W * 1.1, endY, 0]], [1.5, [W * 1.1, endY, 0]]] } });
    // wreck: hood, trunk, doors, wheels and cabin blown off; the body stays as the burnt shell
    const parts = [C, ...doors, ...wheels, ...[`${name}_hood`, `${name}_trunk`].filter((x) => state.bones.some((y) => y.name === x))];
    for (const [k, d] of Object.entries({ n: [0, 1], e: [1, 0], s: [0, -1], w: [-1, 0] })) {
      const c = makeClip(state, { mode: 'explode', bones: parts, dir: d, strength: p.wreckStrength ?? 0.45, lift: 1.4, spin: 1.5, pile: 0, bury: 0.1, restTilt: 30, seed: p.seed ?? 1 }, `${pre}wreck_${k}`);
      out.push(c.clip);
    }
    return { vehicle: name, kind, solids: K.count(), clips: out, moveRate: r3(2 * Math.PI * r) };
  }
  return { vehicle: name, kind, solids: K.count() };
}

export const CITY_OPS = {
  add_rubble: {
    group: 'buildings',
    summary: 'A rubble pile: a lumpy mound with slabs, blocks and rebar sticking out, in a building\'s colours (what a collapse leaves; scale it to the footprint). Low poly (~100-250 tris), one bone.',
    params: { name: { type: 'string', desc: 'Bone / solid prefix (default "rubble").' }, size: { type: 'array', default: [8, 8], desc: '[w, d] of the pile (m).' }, height: { type: 'number', desc: 'Mound height (default 0.22 x the smaller side, 0.4..4 m).' },
      density: { type: 'number', desc: 'Slabs and blocks multiplier (1).' }, rebar: { type: 'number', desc: 'Rebar multiplier (1, 0 = none).' },
      colors: { type: 'object', desc: '{dust, concrete, rebar, accent: a colour or list (a building\'s wall colours)}.' }, ...PLACE },
    example: { op: 'add_rubble', size: [12, 10], colors: { accent: ['#8a4433'] } },
    apply: (state, p) => applyRubble(state, p),
  },
  add_prop: {
    group: 'buildings',
    summary: `A street prop on a bone that pivots at its base, with a "knock" clip (it topples over): ${PROPS.join(', ')}. Low poly (12-150 tris).`,
    params: { kind: { type: 'enum', enum: PROPS, required: true, desc: PROPS.join(' | ') }, name: { type: 'string', desc: 'Bone / solid prefix (default the kind).' }, color: { type: 'color', desc: 'Main colour.' },
      height: { type: 'number', desc: 'lamp / tree height.' }, length: { type: 'number', desc: 'bench / barrier / bus_stop length, traffic_light arm.' },
      clips: { type: 'bool', default: true, desc: 'Add the knock clip.' }, knockDir: { type: 'array', desc: 'Which way knock topples it, [x, z] (default [0, 1]).' }, clipPrefix: { type: 'string', desc: 'Prefix clip names (several props in one doc).' }, ...PLACE },
    example: { op: 'add_prop', kind: 'lamp' },
    apply: (state, p) => applyProp(state, p),
  },
  add_vehicle: {
    group: 'buildings',
    summary: `A low-poly vehicle (${Object.keys(VEHICLES).join(', ')}): body, cabin (glass + roof), hood/trunk lids, doors and wheels on their own bones. Clips: drive (wheels roll; moveRate in the reply), squish (stepped on: cabin sinks, wheels splay, hood buckles, doors spring), flip (rolls onto its roof), wreck_n/e/s/w (lids, doors, wheels and cabin blown off; the body stays).`,
    params: { kind: { type: 'enum', enum: Object.keys(VEHICLES), required: true, desc: Object.keys(VEHICLES).join(' | ') }, name: { type: 'string', desc: 'Bone / solid prefix (default the kind).' },
      color: { type: 'color', desc: 'Body colour (default from the seed).' }, trim: { type: 'color', desc: 'Stripe / trim colour.' }, glass: { type: 'color', desc: 'Window colour.' },
      length: { type: 'number', desc: 'Overall length (wheelbase scales with it).' }, width: { type: 'number', desc: 'Width.' }, height: { type: 'number', desc: 'Roof height.' }, wheelRadius: { type: 'number', desc: 'Wheel radius.' },
      clips: { type: 'bool', default: true, desc: 'Add drive / squish / flip / wreck clips.' }, wreckStrength: { type: 'number', desc: 'How hard wreck_* throws the parts (0.45).' }, clipPrefix: { type: 'string', desc: 'Prefix clip names (several vehicles in one doc).' }, ...PLACE },
    example: { op: 'add_vehicle', kind: 'hatch', seed: 4 },
    apply: (state, p) => applyVehicle(state, p),
  },
};
