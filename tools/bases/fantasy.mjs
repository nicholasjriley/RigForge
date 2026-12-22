// Shipped bases: fantasy creatures. node fantasy.mjs [--write] [--only=dragon,slime]
// dragon, unicorn, slime, golem, cyclops, yeti, alien, treant, griffin, mimic, snowman, gingerbread_man.
// Four-legged ones are the quadruped template reshaped (wings in their own mesh group per side, ears on bones);
// people-shaped ones are the humanoid template made chunky (radii read off the template and written as plain ops);
// the slime is one leaf bone; the mimic and the snowman are hand-made rigs with humanoid-style names where it helps.
import { base, run } from './lib.mjs';
import { Forge } from '../../core/forge.js';

// ---------- helpers ----------
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const R = (v) => v.map(r4);
const sides = [['L', 1], ['R', -1]];
const both = (fn) => sides.flatMap(([sd, sx]) => [].concat(fn(sd, sx)));
const E = (id, set, extra = {}) => ({ op: 'edit_shape', id, set, ...extra });
const A = (id, kind, o) => ({ op: 'add_shape', id, kind, ...o });
const SOL = (name, kind, o) => ({ op: 'add_solid', name, kind, ...o });
const g = (kind, o = {}) => ({ op: 'gesture', kind, ...o });
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const len = (a) => Math.hypot(...a);

// build ops in memory and resolve joint refs to world points (to place parts on surfaces)
function rig(ops) {
  const fg = new Forge('tmp_fantasy', { ops });
  const B = (n) => { const b = fg.state.bones.find((x) => x.name === n); if (!b) throw new Error('no bone ' + n); return b; };
  const P = (ref) => {
    if (Array.isArray(ref)) return ref;
    if (typeof ref === 'object') return add(P(ref.at), ref.offset || [0, 0, 0]);
    const m = ref.match(/^(.*)@([\d.]+)$/);
    if (m) { const b = B(m[1]); return lerp(b.head, b.tail, +m[2]); }
    const k = ref.lastIndexOf('.'), b = B(ref.slice(0, k)), e = ref.slice(k + 1);
    return e === 'head' ? b.head : e === 'tail' ? b.tail : lerp(b.head, b.tail, 0.5);
  };
  const shape = (id) => fg.state.shapes.find((s) => s.id === id);
  return { fg, B, P, shape };
}
// a point on an ellipsoid (radii) in direction dir, pulled in by inset metres
function onEllipsoid(radii, dir, inset = 0) {
  const [a, b, c] = radii, t = 1 / Math.hypot(dir[0] / a, dir[1] / b, dir[2] / c), n = Math.hypot(...dir);
  return dir.map((d) => d * t - (d / n) * inset);
}
// the humanoid template made chunky: multiply template radii per shape key (both sides via .L + mirror)
function hum(params, mult = {}) {
  const op = { op: 'new_skeleton', template: 'humanoid', flesh: true, params };
  const { fg } = rig([op]);
  const out = [op], scaled = {};
  for (const s of fg.state.shapes) {
    const key = s.id.replace(/^flesh:/, '').replace(/\.[LR]$/, '');
    const f = mult[key] ?? mult[s.id] ?? 1;
    const val = s.radii ? s.radii.map((v) => v * f) : Array.isArray(s.radius) ? s.radius.map((v) => v * f) : s.radius * f;
    scaled[s.id] = val;
    if (f === 1 || s.id.endsWith('.R')) continue;
    out.push(E(s.id, s.radii ? { radii: R(val) } : { radius: Array.isArray(val) ? R(val) : r4(val) }, s.id.endsWith('.L') ? { mirror: true } : {}));
  }
  return { ops: out, radii: scaled };
}
const HLIMBS = ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'];
// recolour humanoid shapes: { chest: [color, material], upperArm: [...] (both sides), neck: [...] }, extra = more set fields
function paint(map, extra = {}) {
  const ops = [];
  for (const [k, [color, material]] of Object.entries(map)) {
    const ids = HLIMBS.includes(k) ? [`flesh:${k}.L`, `flesh:${k}.R`] : k === 'neck' ? ['flesh:neck'] : [k];
    for (const id of ids) ops.push(E(id, { color, material, ...extra }));
  }
  return ops;
}
const QLIMBS = ['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'];
const qlimbIds = () => QLIMBS.flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`]);
const tailIds = (n) => Array.from({ length: n }, (_, i) => `flesh:tail_${i + 1}`);
const limb = (b, radius, extra = {}) => sides.map(([sd]) => E(`flesh:${b}.${sd}`, { radius, ...extra }));
const hangTail = (pts, start) => [
  ...(start ? [{ op: 'move_joint', bone: 'tail_1', end: 'head', to: { at: 'hips.head', offset: start } }] : []),
  ...pts.map((o, i) => ({ op: 'move_joint', bone: `tail_${i + 1}`, end: 'tail', to: { at: 'hips.head', offset: o } })),
];
// ear bones carrying a flat leaf-shaped loft (ear_flick needs ear.L / ear.R)
function ears({ at = 'head@0.2', root, tip, width, thick, color, inner, material = 'fur', front = [0, 0, 1], shape = [[0, 0.45, 0.8], [0.45, 1, 1], [0.85, 0.7, 0.8], [1, 0.15, 0.5]], blend = 0.012, group }) {
  const ops = [];
  for (const [sd, sx] of sides) {
    ops.push({ op: 'add_bone', name: `ear.${sd}`, parent: 'head', head: { at, offset: R([sx * root[0], root[1], root[2]]) }, tail: { at, offset: R([sx * tip[0], tip[1], tip[2]]) }, role: 'antenna' });
    ops.push({ op: 'remove_shape', id: `ear.${sd}` });
    const fr = [sx * front[0], front[1], front[2]];
    ops.push(A(`ear.${sd}`, 'loft', { from: `ear.${sd}.head`, to: `ear.${sd}.tail`, front: fr, sections: shape.map(([t, w, d]) => [t, r4(width * w), r4(thick * d)]), bone: `ear.${sd}`, color, material, blend, ...(group ? { group } : {}) }));
    if (inner) ops.push(A(`ear_inner.${sd}`, 'loft', { mode: 'paint', from: { at: `ear.${sd}@0.1`, offset: R(fr.map((x) => x * thick * 0.9)) }, to: { at: `ear.${sd}@0.9`, offset: R(fr.map((x) => x * thick * 0.9)) }, front: fr, sections: shape.map(([t, w]) => [t, r4(width * w * 0.6), r4(thick * 0.6)]), color: inner, material: 'skin' }));
  }
  return ops;
}
// a cone spike rising from a surface point, leaning back (-z) by lean x its height
const spike = (id, at, h, r, b, look, lean = 0.5, extra = {}) => A(id, 'cone', { from: at, to: { at: at.at, offset: R(add(at.offset, [0, h, -h * lean])) }, radius: r4(r), tipRadius: r4(r * 0.12), bone: b, ...look, ...extra });

// =====================================================================================================
// DRAGON (2 m to the wing tops, 5.3 m nose to tail): quadruped + bat wings half-raised over the back (flap reads right
// from this pose; fully folded wings only droop under flap), each wing its own mesh group (arm and finger spars and a
// membrane of overlapping strips hanging from the arm), horns, a row of
// spikes from the neck to the tail spade, cream belly scales, claws; flame from the jaw.
{
  const GREEN = '#4c8a3c', DARK = '#2c4f2a', CREAM = '#e8d38c', IVORY = '#efe6cf', MEM = '#2f6a56', EYE = '#ffc928';
  const sk = { op: 'new_skeleton', template: 'quadruped', params: { height: 1.08, length: 2.0, neckLength: 1.5, tailBones: 6, tailLength: 2.0, legWidth: 1.9, wings: 2.4 }, flesh: true };
  const tail = hangTail([[0, -0.08, -0.5], [0, -0.3, -0.95], [0.06, -0.55, -1.4], [0.18, -0.75, -1.85], [0.36, -0.86, -2.25], [0.6, -0.9, -2.58]], [0, 0, -0.1]);
  const wingMoves = both((sd, sx) => [
    { op: 'move_joint', bone: `wing_1.${sd}`, end: 'head', to: { at: 'chest.mid', offset: [sx * 0.28, 0.3, 0.15] } },
    { op: 'move_joint', bone: `wing_1.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 0.75, 0.97, -0.1] } },
    { op: 'move_joint', bone: `wing_2.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 1.5, 0.82, -0.8] } },
    { op: 'move_joint', bone: `wing_3.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 1.45, 0.22, -1.7] } },
  ]);
  const body = [
    E('chest', { radii: [0.44, 0.47, 0.6], center: { at: 'chest.mid', offset: [0, -0.05, 0] } }),
    E('belly', { radii: [0.46, 0.46, 0.62], center: { at: 'spine.mid', offset: [0, -0.07, 0] } }),
    E('rump', { radii: [0.42, 0.44, 0.5], center: { at: 'hips.mid', offset: [0, -0.03, 0] } }),
  ];
  const pre = [sk, ...tail, ...wingMoves, ...body];
  const { P } = rig(pre);
  // body top along the centre line (the three body ellipsoids)
  const ells = [['chest.mid', [0, -0.05, 0], [0.44, 0.47, 0.6]], ['spine.mid', [0, -0.07, 0], [0.46, 0.46, 0.62]], ['hips.mid', [0, -0.03, 0], [0.42, 0.44, 0.5]]].map(([at, o, r]) => ({ c: add(P(at), o), r }));
  const topAt = (x, z) => Math.max(...ells.map(({ c, r }) => { const q = 1 - ((x - c[0]) / r[0]) ** 2 - ((z - c[2]) / r[2]) ** 2; return q > 0 ? c[1] + r[1] * Math.sqrt(q) : -9; }));
  const headC = [0, 0.02, 0], headR = [0.22, 0.21, 0.32];
  const tailR = [0.27, 0.22, 0.17, 0.12, 0.085, 0.06];
  // spikes: back (refs on chest/spine/hips with the body top computed), neck and tail (bone radius)
  const spikes = [];
  for (const [b, ts] of [['hips', [0.1, 0.6]], ['spine', [0.15, 0.5, 0.85]], ['chest', [0.2, 0.55, 0.9]]]) {
    for (const t of ts) { const p = P(`${b}@${t}`), y = topAt(0, p[2]); spikes.push([b, { at: `${b}@${t}`, offset: R([0, y - p[1] - 0.04, 0]) }, 0.3, 0.1]); }
  }
  for (const t of [0.3, 0.65]) spikes.push(['neck', { at: `neck@${t}`, offset: R([0, 0.27 - 0.1 * t, -0.04]) }, 0.2, 0.08]);
  tailR.forEach((r, i) => { for (const t of i < 5 ? [0.2, 0.7] : [0.3]) spikes.push([`tail_${i + 1}`, { at: `tail_${i + 1}@${t}`, offset: R([0, r * 0.85, 0]) }, Math.max(0.12, r * 0.9), Math.max(0.05, r * 0.4)]); });
  // the wing membrane: overlapping strips hanging from the arm (root -> wrist -> elbow -> tip) down to the flank
  const wing = both((sd, sx) => {
    const pts = [P(`wing_1.${sd}.head`), P(`wing_1.${sd}.tail`), P(`wing_2.${sd}.tail`), P(`wing_3.${sd}.tail`)];
    const segL = [1, 2, 3].map((k) => len(sub(pts[k], pts[k - 1]))), L = segL.reduce((a, b) => a + b, 0);
    const ops = [], wb = [1, 2, 3].map((k) => `wing_${k}.${sd}`);
    for (let k = 1; k <= 3; k++) {
      ops.push({ op: 'remove_shape', id: `wing:wing_${k}.${sd}` });
      ops.push(A(`wing_spar${k}.${sd}`, 'capsule', { from: `wing_${k}.${sd}.head`, to: `wing_${k}.${sd}.tail`, radius: [[0.09, 0.07], [0.07, 0.05], [0.05, 0.035]][k - 1], bones: wb, color: DARK, material: 'leather', blend: 0.03, group: `wing.${sd}` }));
    }
    // strips hang from the arm to just above the back (never into the body, so only wing bones own them)
    const N = 10, zFront = P('chest.tail')[2] - 0.2, zBack = P('hips.head')[2] + 0.1;
    for (let i = 0; i < N; i++) {
      const u = 0.14 + (0.97 - 0.14) * (i / (N - 1));
      let d = u * L, k = 0; while (k < 2 && d > segL[k]) { d -= segL[k]; k++; }
      const T = lerp(pts[k], pts[k + 1], Math.min(1, d / segL[k]));
      const bz = Math.min(zFront, Math.max(zBack, T[2] + 0.1)), bx = sx * 0.4;
      const Bp = [bx, Math.min(T[1] - 0.25, Math.max(topAt(bx, bz), topAt(0, bz) - 0.25) + 0.12), bz];
      const hw = (L / N) * 0.8 * (i === N - 1 ? 0.7 : 1);
      const tg = sub(pts[k + 1], pts[k]), ax = sub(Bp, T), nrm = [ax[1] * tg[2] - ax[2] * tg[1], ax[2] * tg[0] - ax[0] * tg[2], ax[0] * tg[1] - ax[1] * tg[0]], nl = len(nrm) * Math.sign(nrm[0] * sx || 1);
      if (i % 3 === 2) ops.push(A(`finger${i}.${sd}`, 'capsule', { from: `wing_1.${sd}.tail`, to: R(lerp(T, Bp, 0.92)), radius: [0.045, 0.028], bones: wb, color: DARK, material: 'leather', blend: 0.03, group: `wing.${sd}` }));
      ops.push(A(`membrane${i + 1}.${sd}`, 'loft', { from: R(add(T, [0, -0.03, 0])), to: R(Bp), front: R(nrm.map((v) => v / nl)), sections: [[0, r4(hw * 0.85), 0.04], [0.6, r4(hw), 0.038], [1, r4(hw * 0.55), 0.035]], bones: wb, color: MEM, material: 'leather', blend: 0.06, group: `wing.${sd}` }));
    }
    // the thumb claw at the wrist
    ops.push(A(`wing_claw.${sd}`, 'cone', { from: `wing_1.${sd}.tail`, to: { at: `wing_1.${sd}.tail`, offset: [sx * 0.03, 0.14, 0.12] }, radius: 0.05, tipRadius: 0.008, bone: `wing_1.${sd}`, color: IVORY, material: 'bone', blend: 0.02, group: `wing.${sd}` }));
    return ops;
  });
  const claws = (b, n, fwd, r) => both((sd, sx) => [-1, 0, 1].slice(0, n).map((k) => A(`claw_${b}${k + 2}.${sd}`, 'cone', { from: { at: `${b}.${sd}.tail`, offset: R([sx * 0 + k * 0.07, 0.04, -0.02]) }, to: { at: `${b}.${sd}.tail`, offset: R([k * 0.1, 0.015, fwd]) }, radius: r, tipRadius: r * 0.15, bone: `${b}.${sd}`, color: IVORY, material: 'bone', blend: 0.015 })));
  const ops = [
    ...pre,
    ...[...['chest', 'belly', 'rump', 'flesh:neck', 'head', 'muzzle'], ...qlimbIds(), ...tailIds(6)].map((id) => E(id, { color: GREEN, material: 'skin' })),
    E('flesh:neck', { radius: [0.3, 0.17] }),
    // a long head: skull, an upper snout on the head bone, the lower jaw on bone jaw
    E('head', { radii: headR, center: { at: 'head@0.3', offset: headC } }),
    // the lower jaw reaches the snout tip, so effects at jaw.tail (flame) come out of the mouth
    { op: 'move_joint', bone: 'jaw', end: 'tail', to: { at: 'head.tail', offset: [0, -0.06, 0.2] } },
    A('snout', 'ellipsoid', { center: { at: 'head@0.75', offset: [0, 0.02, 0.0] }, radii: [0.16, 0.13, 0.32], bone: 'head', color: GREEN, material: 'skin', blend: 0.06 }),
    E('muzzle', { radius: [0.12, 0.08], color: CREAM }),
    ...both((sd, sx) => [
      A(`brow.${sd}`, 'ellipsoid', { center: { at: 'head@0.4', offset: [sx * 0.11, 0.14, 0.04] }, radii: [0.07, 0.05, 0.13], rotation: [10, 0, sx * -15], bone: 'head', color: DARK, material: 'skin', blend: 0.03 }),
      A(`horn.${sd}`, 'cone', { from: { at: 'head@0.2', offset: [sx * 0.11, 0.13, -0.04] }, to: { at: 'head@0.2', offset: [sx * 0.26, 0.42, -0.5] }, radius: 0.075, tipRadius: 0.012, bone: 'head', color: IVORY, material: 'bone', blend: 0.03 }),
      A(`horn_small.${sd}`, 'cone', { from: { at: 'head@0.25', offset: [sx * 0.18, 0.02, -0.04] }, to: { at: 'head@0.25', offset: [sx * 0.36, 0.06, -0.3] }, radius: 0.045, tipRadius: 0.01, bone: 'head', color: IVORY, material: 'bone', blend: 0.02 }),
      A(`nostril.${sd}`, 'sphere', { center: { at: 'head.tail', offset: [sx * 0.055, 0.08, 0.2] }, radius: 0.035, color: DARK, material: 'matte', mode: 'paint' }),
      A(`fang.${sd}`, 'cone', { from: { at: 'head.tail', offset: [sx * 0.085, -0.02, 0.1] }, to: { at: 'head.tail', offset: [sx * 0.09, -0.12, 0.11] }, radius: 0.036, tipRadius: 0.007, bone: 'head', color: IVORY, material: 'bone', blend: 0.008 }),
      E(`eye.${sd}`, { center: { at: 'head@0.3', offset: R(add(headC, onEllipsoid(headR, [sx * 0.75, 0.35, 0.55], 0.02))) }, radius: 0.045, color: EYE, material: 'gloss', emissive: 'self', glow: 0.4 }),
      A(`pupil.${sd}`, 'box', { group: 'pupils', center: { at: 'head@0.3', offset: R(add(headC, onEllipsoid(headR, [sx * 0.75, 0.35, 0.55], -0.018))) }, size: [0.02, 0.075, 0.022], rotation: [0, sx * 50, 0], rounding: 0.005, bone: 'head', color: '#121010', material: 'gloss' }),
    ]),
    { op: 'remove_shape', id: 'ear.L' }, { op: 'remove_shape', id: 'ear.R' },
    // cream belly scales (painted) under the neck, body and tail
    A('belly_scales', 'ellipsoid', { mode: 'paint', center: { at: 'spine.mid', offset: [0, -0.42, 0] }, radii: [0.38, 0.2, 1.35], color: CREAM, material: 'skin' }),
    A('throat_scales', 'capsule', { mode: 'paint', from: { at: 'neck@0.05', offset: [0, -0.2, 0.15] }, to: { at: 'neck.tail', offset: [0, -0.13, 0.05] }, radius: 0.18, color: CREAM, material: 'skin' }),
    // thick legs, big thighs, ivory claws
    ...limb('upperArm', [0.23, 0.17]), ...limb('lowerArm', [0.16, 0.14]), ...limb('hand', [0.14, 0.13]),
    ...limb('upperLeg', [0.3, 0.19]), ...limb('lowerLeg', [0.17, 0.14]), ...limb('foot', [0.14, 0.13]), ...limb('toes', [0.14, 0.13]),
    ...claws('hand', 3, 0.2, 0.04), ...claws('toes', 3, 0.16, 0.04),
    // the tail tapers to a spade
    ...tailIds(6).map((id, i) => E(id, { radius: [tailR[i], tailR[i + 1] ?? 0.05] })),
    A('tail_spade', 'box', { center: { at: 'tail_6.tail', offset: [0.06, 0.02, -0.06] }, size: [0.3, 0.09, 0.3], rotation: [0, 45 - 20, 0], rounding: 0.02, bone: 'tail_6', color: DARK, material: 'skin', blend: 0.03 }),
    ...spikes.map(([b, at, h, r], i) => spike(`spike${i + 1}`, at, h, r, b, { color: DARK, material: 'bone' }, 0.55, { blend: 0.03 })),
    ...wing,
    // a finer mesh than height/90 for the body (spikes, claws), finer still for the thin wing membranes and pupils
    { op: 'settings', detail: 0.042, groupDetail: { 'wing.L': 0.03, 'wing.R': 0.03, pupils: 0.012 } },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk', planted: true },
    { op: 'procedural_clip', kind: 'flap' },
  ];
  base({ type: 'dragon', aliases: ['wyrm', 'western_dragon', 'winged_dragon'], height: 2.0,
    description: 'a green four-legged dragon (2 m to the wing tops, 1.1 m at the shoulder, 5.3 m nose to tail): big bat wings half-raised over the back on bones wing_1..3.L/R (own mesh groups wing.L / wing.R: arm and finger spars, a dark membrane), ivory horns and claws, a row of dark spikes from the neck down the tail to a spade, cream belly scales, yellow slit eyes, jaw on bone jaw; clips idle, walk and flap',
    next: "make it act: gestures flame {at:'jaw.tail', size:0.1, height:0.5} (fire from the mouth), breath_fog {color:'#8a8a8a', into:'idle'} (smoke from the nose), tail_swish {into:'idle'}, look_around, thud {into:'walk', weight:2} (heavy steps), footprints {into:'walk'}, e.g. {op:'gesture', kind:'flame', at:'jaw.tail', color:'#4cff6a'} for green fire. render clip 'flap' to see the wings.",
    ops,
    gestures: [g('flame', { at: 'jaw.tail', size: 0.1, height: 0.5, name: 'fire_breath' }), g('breath_fog', { color: '#8a8a8a', into: 'idle' }), g('tail_swish', { into: 'idle' }), g('look_around'), g('thud', { into: 'walk', weight: 2 }), g('footprints', { into: 'walk' })] });
}

// =====================================================================================================
// UNICORN (1.6 m at the withers): a white horse-like quadruped with a gold spiral horn on bone horn, a pastel flowing
// mane and tail, gold hooves, ears on bones
{
  const WHITE = '#f7f3f6', GOLD = '#f0c34a', PINK = '#f49ac1', LILAC = '#b791e6', SKY = '#8fcdf2', MUZ = '#e9d9e2';
  const MANE = [PINK, LILAC, SKY];
  const sk = { op: 'new_skeleton', template: 'quadruped', params: { height: 1.45, length: 1.45, neckLength: 1.25, tailBones: 4, tailLength: 1.2, legWidth: 1.15 }, flesh: true };
  const headC = [0, 0.0, 0.0], headR = [0.135, 0.165, 0.29];
  const pre = [sk, ...hangTail([[0, -0.03, -0.17], [0, -0.3, -0.27], [0.03, -0.6, -0.32], [0.07, -0.9, -0.3]], [0, 0.02, -0.05])];
  const { P, B } = rig(pre);
  // the spiral horn: a cone with a ridge of little spheres winding up it
  const hb = [{ at: 'head@0.25', offset: [0, 0.13, 0.02] }, { at: 'head@0.25', offset: [0, 0.58, 0.2] }];
  const h0 = P(hb[0]), h1 = P(hb[1]), hAx = sub(h1, h0), hL = len(hAx), hu = hAx.map((v) => v / hL);
  const s1 = [1, 0, 0], s2 = [hu[1] * s1[2] - hu[2] * s1[1], hu[2] * s1[0] - hu[0] * s1[2], hu[0] * s1[1] - hu[1] * s1[0]];
  const ridge = Array.from({ length: 16 }, (_, i) => { const t = 0.06 + (i / 16) * 0.82, a = i * 1.15, rr = 0.05 * (1 - t) + 0.008; const p = add(lerp(h0, h1, t), add(s1.map((v) => v * Math.cos(a) * rr), s2.map((v) => v * Math.sin(a) * rr))); return A(`horn_ridge${i + 1}`, 'sphere', { center: R(p), radius: r4(0.014 * (1 - t * 0.6)), bone: 'horn', group: 'horn', color: GOLD, material: 'gold', blend: 0.012 }); });
  // mane locks along the top of the neck, falling to the right side
  const neckH = B('neck').head, neckT = B('neck').tail;
  const locks = Array.from({ length: 9 }, (_, i) => {
    const t = 0.02 + i * 0.115, top = add(lerp(neckH, neckT, t), [0, 0.23 - 0.1 * t, -0.06]);
    return A(`mane${i + 1}`, 'capsule', { from: R(top), to: R(add(top, [-0.17, -0.36 + 0.1 * t, -0.12])), radius: [0.115 - 0.03 * t, 0.045], bones: t < 0.9 ? ['neck'] : ['head'], group: 'mane', color: MANE[i % 3], material: 'fur', blend: 0.05, displace: { amp: 0.012, scale: 0.06, seed: i + 1 } });
  });
  const ops = [
    ...pre,
    ...[...['chest', 'belly', 'rump', 'flesh:neck', 'head', 'muzzle', 'ear.L', 'ear.R'], ...qlimbIds(), ...tailIds(4)].map((id) => E(id, { color: WHITE, material: 'fur' })),
    E('chest', { radii: [0.27, 0.36, 0.42], center: { at: 'chest.mid', offset: [0, -0.08, 0] } }),
    E('belly', { radii: [0.28, 0.34, 0.42], center: { at: 'spine.mid', offset: [0, -0.1, 0] } }),
    E('rump', { radii: [0.29, 0.35, 0.36], center: { at: 'hips.mid', offset: [0, -0.05, -0.02] } }),
    E('flesh:neck', { radius: [0.22, 0.15] }),
    E('head', { radii: headR, center: { at: 'head@0.4', offset: headC } }),
    E('muzzle', { kind: 'ellipsoid', center: { at: 'jaw.tail', offset: [0, 0.03, -0.06] }, radii: [0.105, 0.1, 0.12], radius: null, from: null, to: null, color: MUZ, material: 'skin', blend: 0.08 }),
    ...both((sd, sx) => [
      A(`nostril.${sd}`, 'sphere', { center: { at: 'jaw.tail', offset: [sx * 0.05, 0.06, 0.08] }, radius: 0.02, bone: 'head', color: '#6b4a5a', material: 'matte', mode: 'subtract', blend: 0.006 }),
      E(`eye.${sd}`, { center: { at: 'head@0.4', offset: R(add(headC, onEllipsoid(headR, [sx * 0.8, 0.4, 0.25], 0.012))) }, radius: 0.032, color: '#2a1d3a', material: 'gloss' }),
      A(`eye_shine.${sd}`, 'sphere', { center: { at: 'head@0.4', offset: R(add(headC, onEllipsoid(headR, [sx * 0.8, 0.5, 0.35], -0.012))) }, radius: 0.009, bone: 'head', group: 'eyes', color: '#ffffff', material: 'gloss' }),
    ]),
    ...limb('hand', [0.07, 0.072], { color: GOLD, material: 'gold' }), ...limb('toes', [0.07, 0.072], { color: GOLD, material: 'gold' }),
    ...ears({ at: 'head@0.15', root: [0.06, 0.12, -0.02], tip: [0.1, 0.32, -0.06], width: 0.05, thick: 0.02, color: WHITE, inner: PINK }),
    // long legs
    ...limb('upperArm', [0.12, 0.08]), ...limb('lowerArm', [0.065, 0.055]),
    ...limb('upperLeg', [0.15, 0.09]), ...limb('lowerLeg', [0.07, 0.058]), ...limb('foot', [0.058, 0.058]),
    ...both((sd) => [`hand.${sd}`, `toes.${sd}`].map((b) => A(`fetlock_${b}`, 'ellipsoid', { center: { at: `${b}.head`, offset: [0, 0.05, 0] }, radii: [0.085, 0.06, 0.085], bone: b, color: WHITE, material: 'fur', blend: 0.03, displace: { amp: 0.01, scale: 0.04, seed: 7 } }))),
    // the horn on its own bone (sparkle finds it)
    { op: 'add_bone', name: 'horn', parent: 'head', head: hb[0], tail: hb[1] },
    A('horn', 'cone', { from: { at: 'head@0.25', offset: [0, 0.09, 0.005] }, to: 'horn.tail', radius: 0.052, tipRadius: 0.006, bone: 'horn', group: 'horn', color: GOLD, material: 'gold', blend: 0.01 }),
    ...ridge,
    ...locks,
    A('forelock', 'capsule', { from: { at: 'head@0.15', offset: [0, 0.16, -0.04] }, to: { at: 'head@0.35', offset: [-0.07, 0.11, 0.08] }, radius: [0.07, 0.03], bone: 'head', group: 'mane', color: PINK, material: 'fur', blend: 0.03, displace: { amp: 0.01, scale: 0.05, seed: 9 } }),
    // a long flowing tail in the mane colours
    ...tailIds(4).map((id, i) => E(id, { radius: [[0.06, 0.075], [0.085, 0.1], [0.1, 0.09], [0.09, 0.04]][i], color: MANE[i % 3], material: 'fur', displace: { amp: 0.014, scale: 0.06, seed: 20 + i } })),
    { op: 'settings', groupDetail: { horn: 0.007, eyes: 0.005 } },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'trot' },
  ];
  base({ rich: { feet: 'own' }, type: 'unicorn', aliases: ['unicorns', 'licorne'], height: 2.1,
    description: 'a white unicorn (1.6 m at the withers, 2.1 m to the horn tip): a gold spiral horn on bone horn, a pastel pink/lilac/blue flowing mane and tail, gold hooves with white fetlock tufts, ears on bones; clips idle, walk and trot',
    next: "make it act: gestures sparkle {at:'horn.tail', into:'idle'} (magic from the horn), ear_flick {into:'idle'}, tail_swish, footprints {into:'walk'}, nod, head_shake, e.g. {op:'gesture', kind:'sparkle', at:'horn.tail', color:'#ff8af0'}; recolour the mane with edit_shape {id:'mane1', set:{color}} (mane1..9, forelock, flesh:tail_1..4). render to see it.",
    ops,
    gestures: [g('sparkle', { at: 'horn.tail', into: 'idle' }), g('ear_flick', { into: 'idle' }), g('tail_swish'), g('footprints', { into: 'walk' }), g('nod'), g('head_shake')] });
}

// =====================================================================================================
// SLIME (0.4 m): a glossy green blob on ONE leaf bone named slime (wobble / squash_hop / jiggle find it): a dome on a
// spreading puddle base with drips, big eyes, a little mouth and a shine spot; clip idle (it wobbles)
{
  const GR = '#62d46a', DGR = '#3fa84a';
  const ops = [
    { op: 'add_bone', name: 'slime', head: [0, 0, 0], tail: [0, 0.4, 0] },
    A('body', 'ellipsoid', { center: [0, 0.17, 0], radii: [0.22, 0.17, 0.21], bone: 'slime', color: GR, material: 'gloss', blend: 0.06 }),
    A('base', 'ellipsoid', { center: [0, 0.055, 0], radii: [0.29, 0.055, 0.27], bone: 'slime', color: GR, material: 'gloss', blend: 0.07 }),
    A('top', 'cone', { from: [0, 0.28, 0], to: [0.025, 0.4, -0.03], radius: 0.07, tipRadius: 0.018, bone: 'slime', color: GR, material: 'gloss', blend: 0.05 }),
    ...[[0.26, 0.1], [-0.2, -0.17], [0.05, 0.27], [-0.27, 0.12]].map(([x, z], i) => A(`puddle${i + 1}`, 'ellipsoid', { center: [x, 0.025, z], radii: [0.07, 0.025, 0.07], bone: 'slime', color: GR, material: 'gloss', blend: 0.04 })),
    ...[[0.17, 0.2, 0.11], [-0.2, 0.16, 0.06], [0.08, 0.24, -0.17]].map(([x, y, z], i) => A(`drip${i + 1}`, 'capsule', { from: [x, y, z], to: [x * 1.12, 0.06, z * 1.12], radius: [0.022, 0.034], bone: 'slime', color: GR, material: 'gloss', blend: 0.03 })),
    A('shine', 'ellipsoid', { mode: 'paint', center: [-0.09, 0.29, 0.1], radii: [0.05, 0.04, 0.04], color: '#d8ffd6', material: 'gloss' }),
    A('belly_dark', 'ellipsoid', { mode: 'paint', center: [0, 0.0, 0], radii: [0.34, 0.06, 0.32], color: DGR, material: 'gloss' }),
    A('eye.L', 'sphere', { center: [0.075, 0.23, 0.155], radius: 0.052, bone: 'slime', group: 'eyes', color: '#ffffff', material: 'gloss', mirror: true }),
    A('pupil.L', 'sphere', { center: [0.07, 0.235, 0.199], radius: 0.024, bone: 'slime', group: 'eyes', color: '#111111', material: 'gloss', mirror: true }),
    A('mouth', 'ellipsoid', { center: [0, 0.145, 0.207], radii: [0.045, 0.016, 0.03], bone: 'slime', color: '#1d4a20', material: 'matte', mode: 'subtract', blend: 0.01 }),
    g('wobble', { name: 'idle' }),
  ];
  base({ type: 'slime', aliases: ['slime_blob', 'goo', 'ooze_blob', 'gelatinous_blob'], height: 0.4,
    description: 'a glossy green slime (0.4 m): a wobbly dome on a spreading puddle with drips, big white eyes, a little mouth and a shine spot, all on one leaf bone named slime (wobble, squash_hop and jiggle find it); clip idle (wobbles, loops)',
    next: "make it act: gestures squash_hop (it hops and splats), jiggle {count:2}, wobble {hz:2.5}, drool {from:[0,0.14,0.215], color:'#9be05a', into:'idle'}, bubbles {from:[0,0.3,0]}, e.g. {op:'gesture', kind:'squash_hop', count:2}; recolour with edit_shape {id:'body', set:{color}} (body, base, top, drip1..3, puddle1..4). render clip 'idle' to see it.",
    ops,
    gestures: [g('squash_hop'), g('jiggle', { count: 2 }), g('wobble', { hz: 2.5, name: 'wobble_fast' }), g('drool', { from: [0, 0.14, 0.215], color: '#9be05a', into: 'idle' }), g('bubbles', { from: [0, 0.3, 0], name: 'bubbles' })] });
}

// =====================================================================================================
// GOLEM (2.5 m): a chunky stone humanoid: boulder shoulders, huge forearms and fists, a small blocky head with
// glowing eyes sunk under a brow, a glowing rune on the chest, moss on the shoulders and head
{
  const ST = '#8e8a83', DST = '#6d6962', MOSS = '#5e8f3a', GLOW = '#7fe6ff';
  const rock = (seed, amp = 0.03) => ({ displace: { amp, scale: amp * 4, octaves: 2, seed } });
  const { ops: hops, radii } = hum({ height: 2.5, headSize: 0.85, neckLength: 0.4, armLength: 1.1, shoulderWidth: 1.5, legLength: 0.8, hipWidth: 1.3 },
    { chest: 1.9, belly: 1.6, pelvis: 1.6, 'flesh:neck': 2.2, shoulder: 2.0, upperArm: 1.7, lowerArm: 2.1, hand: 2.2, upperLeg: 2.5, lowerLeg: 2.8, foot: 2.4, toes: 2.4, head: 1.15 });
  const { P } = rig(hops);
  const headR = radii.head.map((v) => v * 1.05), headCtr = P('head@0.45');
  const ops = [
    ...hops,
    ...paint({ chest: [ST, 'stone'], belly: [DST, 'stone'], pelvis: [DST, 'stone'], neck: [DST, 'stone'], head: [ST, 'stone'], shoulder: [ST, 'stone'], upperArm: [DST, 'stone'], lowerArm: [ST, 'stone'], hand: [ST, 'stone'], upperLeg: [DST, 'stone'], lowerLeg: [ST, 'stone'], foot: [ST, 'stone'], toes: [ST, 'stone'] }),
    ...['chest', 'belly', 'pelvis', 'flesh:neck', ...HLIMBS.flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`])].map((id, i) => E(id, { blend: 0.03, ...rock(i + 1) })),
    // a blocky head
    E('head', { kind: 'box', center: 'head@0.45', size: R(headR.map((v) => v * 2)), rounding: 0.05, radii: null, ...rock(40, 0.02) }),
    A('brow', 'box', { center: { at: 'head@0.62', offset: [0, 0, r4(headR[2] * 0.85)] }, size: R([headR[0] * 2.1, 0.07, 0.1]), rounding: 0.03, bone: 'head', color: DST, material: 'stone', blend: 0.02, ...rock(41, 0.015) }),
    ...both((sd, sx) => [
      A(`socket.${sd}`, 'sphere', { center: { at: 'head@0.45', offset: R([sx * headR[0] * 0.42, 0.0, headR[2] * 1.0]) }, radius: 0.05, bone: 'head', color: '#2a2826', material: 'stone', mode: 'subtract', blend: 0.01 }),
      E(`eye.${sd}`, { center: { at: 'head@0.45', offset: R([sx * headR[0] * 0.42, 0.0, headR[2] * 0.93]) }, radius: 0.034, color: GLOW, material: 'glow', emissive: 'self', glow: 1.6 }),
      // boulder shoulders, big forearm rocks and fists
      A(`boulder_shoulder.${sd}`, 'ellipsoid', { center: { at: `shoulder.${sd}.tail`, offset: [sx * 0.13, 0.04, 0] }, radii: [0.3, 0.27, 0.29], rotation: [10, 20, sx * 15], bone: `shoulder.${sd}`, color: ST, material: 'stone', blend: 0.03, ...rock(50 + sx) }),
      A(`boulder_forearm.${sd}`, 'ellipsoid', { center: `lowerArm.${sd}@0.62`, radii: [0.27, 0.22, 0.25], rotation: [0, 0, sx * -35], bone: `lowerArm.${sd}`, color: ST, material: 'stone', blend: 0.03, ...rock(60 + sx) }),
      A(`fist.${sd}`, 'box', { center: `hand.${sd}@0.6`, size: [0.38, 0.36, 0.34], rotation: [0, 0, sx * -30], rounding: 0.09, bone: `hand.${sd}`, color: ST, material: 'stone', blend: 0.03, ...rock(70 + sx) }),
      A(`knee_rock.${sd}`, 'ellipsoid', { center: { at: `lowerLeg.${sd}.head`, offset: [0, 0, 0.08] }, radii: [0.15, 0.14, 0.12], bone: `lowerLeg.${sd}`, color: DST, material: 'stone', blend: 0.03, ...rock(80 + sx) }),
      A(`foot_block.${sd}`, 'box', { center: { at: `foot.${sd}.tail`, offset: [0, 0.07, -0.02] }, size: [0.26, 0.14, 0.42], rounding: 0.05, bone: `foot.${sd}`, color: DST, material: 'stone', blend: 0.03, ...rock(90 + sx, 0.02) }),
      // moss on the shoulder boulders
      A(`moss_shoulder.${sd}`, 'ellipsoid', { center: { at: `shoulder.${sd}.tail`, offset: [sx * 0.13, 0.29, -0.02] }, radii: [0.22, 0.07, 0.21], bone: `shoulder.${sd}`, color: MOSS, material: 'fur', blend: 0.04, displace: { amp: 0.018, scale: 0.04, seed: 95 + sx } }),
    ]),
    // the chest: a big boulder slab and a glowing rune
    A('chest_slab', 'box', { center: { at: 'chest.mid', offset: [0, 0.06, 0.04] }, size: R([radii.chest[0] * 1.8, radii.chest[1] * 1.6, radii.chest[2] * 1.7]), rounding: 0.12, bone: 'chest', color: ST, material: 'stone', blend: 0.04, ...rock(100) }),
    A('rune', 'cylinder', { mode: 'paint', from: { at: 'chest.mid', offset: [0, 0.08, 0.1] }, to: { at: 'chest.mid', offset: [0, 0.08, 0.5] }, radius: 0.1, color: GLOW, material: 'glow', emissive: 'self', glow: 1.2 }),
    A('rune_bar', 'box', { mode: 'paint', center: { at: 'chest.mid', offset: [0, 0.08, 0.3] }, size: [0.36, 0.035, 0.4], color: GLOW, material: 'glow', emissive: 'self', glow: 1.2 }),
    A('moss_head', 'ellipsoid', { center: { at: 'head.tail', offset: [0.02, -0.03, -0.02] }, radii: R([headR[0] * 0.9, 0.06, headR[2] * 0.85]), bone: 'head', color: MOSS, material: 'fur', blend: 0.03, displace: { amp: 0.015, scale: 0.035, seed: 99 } }),
    A('moss_hip', 'ellipsoid', { mode: 'paint', center: { at: 'hips.tail', offset: [0.15, 0.02, 0.1] }, radii: [0.14, 0.12, 0.14], color: MOSS, material: 'fur' }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk', amount: 0.7, speed: 0.8 },
  ];
  base({ type: 'golem', aliases: ['stone_golem', 'rock_golem', 'earth_golem'], height: 2.5,
    description: 'a chunky stone golem (2.5 m): rough boulder body, boulder shoulders with moss, huge forearms and block fists, a small blocky head with glowing cyan eyes under a heavy brow, a glowing rune on the chest; humanoid bones; clips idle and walk (slow, heavy)',
    next: "make it act: gestures stomp {weight:2} (the ground cracks), thud {into:'walk', weight:2} (heavy steps), fist_shake, look_around, power_down (the glow goes out and it slumps), e.g. {op:'gesture', kind:'stomp', weight:2}; recolour the glow with edit_shape {id:'eye.L', set:{color, emissive:'self'}} (eye.L/R, rune, rune_bar). render to see it.",
    ops,
    gestures: [g('stomp', { weight: 2 }), g('thud', { into: 'walk', weight: 2 }), g('fist_shake'), g('look_around'), g('power_down')] });
}

// =====================================================================================================
// CYCLOPS (3 m): a pot-bellied one-eyed giant: one huge eye, a unibrow, tusks, a tuft of hair, a fur loincloth and a
// big wooden club hanging from the right fist on bone club
{
  const SKIN = '#d29a6c', DSKIN = '#b27a52', FUR = '#7a5434', HAIR = '#4a2f1f', WOOD = '#7a5230', BONE = '#efe6cf';
  const { ops: hops, radii } = hum({ height: 3, headSize: 1.9, neckLength: 0.5, armLength: 1.05, shoulderWidth: 1.35, legLength: 0.8, hipWidth: 1.25, armAngle: 47 },
    { chest: 1.8, belly: 2.1, pelvis: 1.6, 'flesh:neck': 2.6, shoulder: 2.8, upperArm: 3.3, lowerArm: 3.3, hand: 3.4, upperLeg: 2.6, lowerLeg: 2.6, foot: 2.3, toes: 2.3, head: 1.15 });
  const headR = radii.head;
  const EZ = headR[2] * 0.88, eyeR = r4(headR[0] * 0.48), eyeAt = { at: 'head@0.55', offset: R([0, 0, EZ]) };
  const ops = [
    ...hops,
    ...paint({ chest: [FUR, 'fur'], belly: [FUR, 'fur'], pelvis: [FUR, 'fur'], neck: [SKIN, 'skin'], head: [SKIN, 'skin'], shoulder: [SKIN, 'skin'], upperArm: [SKIN, 'skin'], lowerArm: [SKIN, 'skin'], hand: [SKIN, 'skin'], upperLeg: [SKIN, 'skin'], lowerLeg: [SKIN, 'skin'], foot: [DSKIN, 'skin'], toes: [DSKIN, 'skin'] }),
    // (2026-12-19) a fur tunic: the torso is fur, with the right shoulder bare and a shaggy hem; it used to read as naked
    A('tunic_bare', 'ellipsoid', { mode: 'paint', center: { at: 'chest.tail', offset: [-0.3, -0.05, 0.05] }, radii: [0.32, 0.26, 0.4], color: SKIN, material: 'skin' }),
    E('belly', { center: { at: 'spine.mid', offset: [0, -0.04, 0.07] } }),
    // the one big eye
    { op: 'remove_shape', id: 'eye.L', mirror: true },
    A('eye_socket', 'sphere', { center: eyeAt, radius: r4(eyeR * 1.04), bone: 'head', color: DSKIN, material: 'skin', mode: 'subtract', blend: 0.015 }),
    A('eye', 'sphere', { center: eyeAt, radius: eyeR, bone: 'head', group: 'eye', color: '#fbf8f0', material: 'gloss' }),
    A('iris', 'sphere', { center: { at: 'head@0.55', offset: R([0, -eyeR * 0.05, EZ + eyeR * 0.6]) }, radius: r4(eyeR * 0.48), bone: 'head', group: 'eye', color: '#3f8a46', material: 'gloss' }),
    A('pupil', 'sphere', { center: { at: 'head@0.55', offset: R([0, -eyeR * 0.06, EZ + eyeR * 0.9]) }, radius: r4(eyeR * 0.25), bone: 'head', group: 'eye', color: '#101010', material: 'gloss' }),
    A('lid', 'ellipsoid', { center: { at: 'head@0.55', offset: R([0, eyeR * 0.78, EZ - eyeR * 0.1]) }, radii: R([eyeR * 1.1, eyeR * 0.42, eyeR * 1.02]), bone: 'head', color: SKIN, material: 'skin', blend: 0.03 }),
    A('unibrow', 'capsule', { from: { at: 'head@0.55', offset: R([-eyeR * 1.3, eyeR * 1.3, EZ - eyeR * 0.15]) }, to: { at: 'head@0.55', offset: R([eyeR * 1.3, eyeR * 1.3, EZ - eyeR * 0.15]) }, radius: 0.055, bone: 'head', color: HAIR, material: 'fur', blend: 0.02 }),
    A('nose', 'ellipsoid', { center: { at: 'head@0.36', offset: R([0, 0, headR[2] * 0.98]) }, radii: [0.07, 0.06, 0.07], bone: 'head', color: DSKIN, material: 'skin', blend: 0.03 }),
    A('mouth', 'ellipsoid', { center: { at: 'head@0.2', offset: R([0, 0, headR[2] * 0.9]) }, radii: [0.12, 0.022, 0.05], bone: 'head', color: '#5a2a22', material: 'matte', mode: 'subtract', blend: 0.01 }),
    ...both((sd, sx) => [
      A(`tusk.${sd}`, 'cone', { from: { at: 'head@0.17', offset: R([sx * 0.1, 0, headR[2] * 0.82]) }, to: { at: 'head@0.17', offset: R([sx * 0.12, 0.13, headR[2] * 0.95]) }, radius: 0.035, tipRadius: 0.008, bone: 'head', group: 'teeth', color: BONE, material: 'bone', blend: 0.008 }),
      A(`ear.${sd}`, 'ellipsoid', { center: { at: 'head@0.5', offset: R([sx * headR[0] * 0.98, 0, -0.02]) }, radii: [0.04, 0.09, 0.06], bone: 'head', color: SKIN, material: 'skin', blend: 0.02 }),
    ]),
    A('hair_tuft', 'ellipsoid', { center: { at: 'head@0.9', offset: [0, 0.0, -0.06] }, radii: R([headR[0] * 0.55, headR[1] * 0.28, headR[2] * 0.6]), bone: 'head', color: HAIR, material: 'fur', blend: 0.04, displace: { amp: 0.012, scale: 0.05, seed: 3 } }),
    // a fur loincloth and a rope belt
    A('loincloth', 'loft', { from: { at: 'hips.tail', offset: [0, 0.06, 0] }, to: { at: 'hips.tail', offset: [0, -0.62, 0] }, sections: [[0, 0.4, 0.3], [0.45, 0.47, 0.37], [1, 0.55, 0.43]], folds: { count: 9, depth: 0.1, from: 0.35, to: 1 }, bones: ['hips', 'upperLeg.L', 'upperLeg.R'], group: 'cloth', color: FUR, material: 'fur', blend: 0.03, displace: { amp: 0.014, scale: 0.05, seed: 4 } }),
    A('belt', 'torus', { center: { at: 'hips.tail', offset: [0, 0.05, 0.01] }, radius: 0.36, thickness: 0.035, bone: 'hips', group: 'cloth', color: '#a8844e', material: 'leather', blend: 0.01 }),
    // the club: a thick knobbly wooden club hanging from the right fist
    { op: 'add_bone', name: 'club', parent: 'hand.R', head: { at: 'hand.R.mid', offset: [0, -0.16, 0.01] }, tail: { at: 'hand.R.mid', offset: [0, -1.05, 0.11] } },
    A('club_handle', 'capsule', { from: { at: 'hand.R.mid', offset: [0, 0.12, 0] }, to: { at: 'hand.R.mid', offset: [0, -0.5, 0.05] }, radius: [0.05, 0.065], bone: 'club', rigid: true, group: 'club', color: WOOD, material: 'wood', blend: 0.02 }),
    A('club_head', 'cone', { from: { at: 'hand.R.mid', offset: [0, -0.45, 0.045] }, to: { at: 'hand.R.mid', offset: [0, -1.12, 0.12] }, radius: 0.08, tipRadius: 0.19, bone: 'club', rigid: true, group: 'club', color: WOOD, material: 'wood', blend: 0.04, displace: { amp: 0.012, scale: 0.05, seed: 5 } }),
    A('club_end', 'sphere', { center: { at: 'hand.R.mid', offset: [0, -1.12, 0.12] }, radius: 0.19, bone: 'club', rigid: true, group: 'club', color: WOOD, material: 'wood', blend: 0.05, displace: { amp: 0.012, scale: 0.05, seed: 6 } }),
    ...[[0.15, -0.9, 0.12], [-0.15, -1.0, 0.2], [0.05, -0.78, -0.07], [0.0, -1.2, 0.3]].map(([x, y, z], i) => A(`club_knob${i + 1}`, 'sphere', { center: { at: 'hand.R.mid', offset: [x * 0.9, y, z] }, radius: 0.06, bone: 'club', rigid: true, group: 'club', color: '#5e3d22', material: 'wood', blend: 0.03 })),
    A('club_wrap', 'cylinder', { mode: 'paint', from: { at: 'hand.R.mid', offset: [0, -0.2, 0.02] }, to: { at: 'hand.R.mid', offset: [0, -0.32, 0.03] }, radius: 0.09, group: 'club', color: '#a8844e', material: 'leather' }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'settings', detail: 0.03, groupDetail: { eye: 0.008, teeth: 0.008 } },
    { op: 'procedural_clip', kind: 'walk', amount: 0.8, speed: 0.8 },
  ];
  base({ rich: { face: false, grip: ['R'], keep: ['flesh:upperLeg.L', 'flesh:lowerLeg.L', 'flesh:foot.L', 'flesh:toes.L'] }, type: 'cyclops', aliases: ['cyclopes', 'one_eyed_giant'], height: 3,
    description: 'a one-eyed giant cyclops (3 m): one huge green eye under a heavy lid and unibrow, tusks, a tuft of hair, pot belly, a fur vest (right shoulder bare) and a shaggy fur kilt with a rope belt, a knobbly wooden club hanging from the right fist on bone club; humanoid bones; clips idle and walk',
    next: "make it act: gestures stomp {weight:2}, thud {into:'walk', weight:2} (giant steps), fist_shake {side:'L'}, laugh, scratch_head {side:'L'}, look_around, e.g. {op:'gesture', kind:'laugh'}; recolour the skin with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops,
    gestures: [g('stomp', { weight: 2 }), g('thud', { into: 'walk', weight: 2 }), g('fist_shake', { side: 'L' }), g('laugh'), g('scratch_head', { side: 'L' }), g('look_around')] });
}

// =====================================================================================================
// YETI (2.4 m): a shaggy white snow beast: long arms, big feet, a blue-grey face with a heavy brow and fangs
{
  const FUR = '#f1f3f6', SKIN = '#8a9cb4', DSKIN = '#5f6f86';
  const shag = (seed, amp = 0.03) => ({ displace: { amp, scale: amp * 2.6, octaves: 2, stretch: [1, 2.2, 1], seed } });
  const { ops: hops, radii } = hum({ height: 2.4, headSize: 1.6, neckLength: 0.4, armLength: 1.35, shoulderWidth: 1.45, legLength: 0.75, hipWidth: 1.25, armAngle: 48 },
    { chest: 2.4, belly: 2.2, pelvis: 1.9, 'flesh:neck': 2.9, shoulder: 3.0, upperArm: 3.2, lowerArm: 3.1, hand: 3.0, upperLeg: 2.7, lowerLeg: 2.6, foot: 2.4, toes: 2.5, head: 1.2 });
  const headR = radii.head;
  const face = { at: 'head@0.42', offset: R([0, -0.01, headR[2] * 0.6]) }, faceR = R([headR[0] * 0.8, headR[1] * 0.68, headR[2] * 0.52]);
  const fz = headR[2] * 0.62 + headR[2] * 0.5;
  const ops = [
    ...hops,
    ...paint({ chest: [FUR, 'fur'], belly: [FUR, 'fur'], pelvis: [FUR, 'fur'], neck: [FUR, 'fur'], head: [FUR, 'fur'], shoulder: [FUR, 'fur'], upperArm: [FUR, 'fur'], lowerArm: [FUR, 'fur'], hand: [SKIN, 'skin'], upperLeg: [FUR, 'fur'], lowerLeg: [FUR, 'fur'], foot: [FUR, 'fur'], toes: [SKIN, 'skin'] }),
    ...['chest', 'belly', 'pelvis', 'flesh:neck', 'head', ...['shoulder', 'upperArm', 'lowerArm', 'upperLeg', 'lowerLeg', 'foot'].flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`])].map((id, i) => E(id, { blend: 0.06, ...shag(i + 1) })),
    // a pointed crest of fur on the head, tufts at the elbows and shins
    A('crest', 'ellipsoid', { center: { at: 'head@0.75', offset: [0, 0.0, -0.04] }, radii: R([headR[0] * 0.95, headR[1] * 0.55, headR[2] * 0.85]), bone: 'head', color: FUR, material: 'fur', blend: 0.05, ...shag(30, 0.025) }),
    ...both((sd, sx) => [
      A(`elbow_tuft.${sd}`, 'cone', { from: `lowerArm.${sd}@0.15`, to: { at: `lowerArm.${sd}.head`, offset: [sx * 0.05, -0.08, -0.2] }, radius: 0.1, tipRadius: 0.02, bone: `upperArm.${sd}`, color: FUR, material: 'fur', blend: 0.04, ...shag(40 + sx, 0.015) }),
      A(`cuff.${sd}`, 'ellipsoid', { center: `lowerArm.${sd}@0.9`, radii: [0.13, 0.11, 0.13], bone: `lowerArm.${sd}`, color: FUR, material: 'fur', blend: 0.04, ...shag(50 + sx, 0.02) }),
      A(`brow.${sd}`, 'ellipsoid', { center: { at: 'head@0.58', offset: R([sx * faceR[0] * 0.45, 0, fz - 0.03]) }, radii: [0.07, 0.03, 0.04], rotation: [0, 0, sx * -12], bone: 'head', color: DSKIN, material: 'skin', blend: 0.02 }),
      E(`eye.${sd}`, { center: { at: 'head@0.5', offset: R([sx * faceR[0] * 0.42, 0, fz - 0.02]) }, radius: 0.026, color: '#111318', material: 'gloss' }),
      A(`fang.${sd}`, 'cone', { from: { at: 'head@0.24', offset: R([sx * 0.045, 0.02, fz - 0.02]) }, to: { at: 'head@0.24', offset: R([sx * 0.05, -0.04, fz - 0.005]) }, radius: 0.02, tipRadius: 0.005, bone: 'head', group: 'teeth', color: '#ffffff', material: 'bone', blend: 0.004 }),
      // big skin-soled feet
      A(`sole.${sd}`, 'ellipsoid', { center: { at: `foot.${sd}.tail`, offset: [0, 0.0, 0.0] }, radii: [0.12, 0.06, 0.2], bone: `foot.${sd}`, color: SKIN, material: 'skin', blend: 0.04 }),
    ]),
    // the face: a blue-grey mask with a broad muzzle and an open mouth
    A('face', 'ellipsoid', { center: face, radii: faceR, bone: 'head', color: SKIN, material: 'skin', blend: 0.04 }),
    A('muzzle', 'ellipsoid', { center: { at: 'head@0.3', offset: R([0, 0, fz - 0.05]) }, radii: [0.09, 0.06, 0.06], bone: 'head', color: SKIN, material: 'skin', blend: 0.03 }),
    A('nose', 'ellipsoid', { center: { at: 'head@0.38', offset: R([0, 0, fz + 0.01]) }, radii: [0.035, 0.022, 0.02], bone: 'head', color: DSKIN, material: 'skin', blend: 0.01 }),
    A('mouth', 'ellipsoid', { center: { at: 'head@0.22', offset: R([0, 0, fz - 0.005]) }, radii: [0.065, 0.025, 0.04], bone: 'head', color: '#3a2a3a', material: 'matte', mode: 'subtract', blend: 0.01 }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'settings', ownership: 6, groupDetail: { teeth: 0.007, eyes: 0.008 } },
    { op: 'procedural_clip', kind: 'walk', amount: 0.85 },
  ];
  base({ rich: { face: false, eyes: true, beads: true, keep: ['chest', 'belly', 'pelvis', 'flesh:neck', 'flesh:shoulder.L', 'flesh:upperArm.L', 'flesh:lowerArm.L', 'flesh:upperLeg.L', 'flesh:lowerLeg.L', 'flesh:foot.L', 'flesh:toes.L'] }, type: 'yeti', aliases: ['abominable_snowman', 'snow_beast'], height: 2.4,
    description: 'a shaggy white yeti (2.4 m): thick fur all over, very long arms, a blue-grey face with a heavy brow, broad muzzle and fangs, a pointed fur crest, blue-grey hands and big feet; humanoid bones; clips idle and walk',
    next: "make it act: gestures snow_prints {into:'walk'} (deep prints in snow), breath_fog {into:'idle'} (cold breath), shiver, stomp, cheer, look_around, e.g. {op:'gesture', kind:'snow_prints', into:'walk'}; recolour the fur with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops,
    gestures: [g('snow_prints', { into: 'walk' }), g('breath_fog', { into: 'idle' }), g('shiver'), g('stomp'), g('cheer'), g('look_around')] });
}

// =====================================================================================================
// ALIEN (1.2 m): a little green alien with a huge head, big slanted black eyes, thin limbs, a purple suit with a
// silver collar and a glowing belt, and two antennae on bones (antenna_1..2.L/R) with glowing tips
{
  const SKIN = '#93d07e', SUIT = '#5a4a92', SILVER = '#c9cfd8', GLOW = '#ff6fd8';
  const { ops: hops, radii } = hum({ height: 1.2, headSize: 2.1, neckLength: 1.1, armLength: 1.1, shoulderWidth: 0.85, legLength: 0.95, hipWidth: 0.85 },
    { chest: 0.95, belly: 0.85, pelvis: 0.9, 'flesh:neck': 0.8, shoulder: 0.9, upperArm: 0.85, lowerArm: 0.85, hand: 1.0, upperLeg: 0.85, lowerLeg: 0.8, foot: 1.0, toes: 1.0 });
  const headR = radii.head;
  const ops = [
    ...hops,
    ...paint({ chest: [SUIT, 'cloth'], belly: [SUIT, 'cloth'], pelvis: [SUIT, 'cloth'], neck: [SKIN, 'skin'], head: [SKIN, 'skin'], shoulder: [SUIT, 'cloth'], upperArm: [SUIT, 'cloth'], lowerArm: [SKIN, 'skin'], hand: [SKIN, 'skin'], upperLeg: [SUIT, 'cloth'], lowerLeg: [SUIT, 'cloth'], foot: [SILVER, 'metal'], toes: [SILVER, 'metal'] }),
    // a big domed cranium over a narrow chin
    E('head', { center: { at: 'head@0.55', offset: [0, 0, -0.005] }, radii: R([headR[0] * 1.08, headR[1] * 0.95, headR[2] * 1.0]) }),
    A('chin', 'cone', { from: { at: 'head@0.45', offset: [0, 0, 0.01] }, to: { at: 'head@0.04', offset: [0, 0, R([headR[2] * 0.45])[0]] }, radius: r4(headR[0] * 0.8), tipRadius: r4(headR[0] * 0.25), bone: 'head', color: SKIN, material: 'skin', blend: 0.05 }),
    ...both((sd, sx) => {
      const c = { at: 'head@0.42', offset: R([sx * headR[0] * 0.42, 0, headR[2] * 0.8]) };
      return [
        E(`eye.${sd}`, { kind: 'ellipsoid', center: c, radii: R([headR[0] * 0.33, headR[1] * 0.2, headR[2] * 0.2]), rotation: [0, sx * 25, sx * 28], radius: null, color: '#0b0b10', material: 'gloss' }),
        A(`eye_shine.${sd}`, 'sphere', { center: { at: 'head@0.47', offset: R([sx * headR[0] * 0.34, 0, headR[2] * 0.97]) }, radius: 0.007, bone: 'head', group: 'eyes', color: '#ffffff', material: 'gloss' }),
        A(`nostril.${sd}`, 'sphere', { center: { at: 'head@0.24', offset: R([sx * 0.008, 0, headR[2] * 0.55]) }, radius: 0.004, bone: 'head', color: '#3f6a34', material: 'matte', mode: 'paint' }),
        // antennae: two bones each, a thin stalk and a glowing ball
        { op: 'add_bone', name: `antenna_1.${sd}`, parent: 'head', head: { at: 'head@0.85', offset: R([sx * headR[0] * 0.45, 0, -0.01]) }, tail: { at: 'head.tail', offset: R([sx * headR[0] * 0.75, 0.12, -0.02]) }, role: 'antenna' },
        { op: 'add_bone', name: `antenna_2.${sd}`, parent: `antenna_1.${sd}`, head: `antenna_1.${sd}.tail`, tail: { at: 'head.tail', offset: R([sx * headR[0] * 1.05, 0.22, 0.0]) }, role: 'antenna' },
        A(`antenna_stalk1.${sd}`, 'capsule', { from: `antenna_1.${sd}.head`, to: `antenna_1.${sd}.tail`, radius: [0.012, 0.009], bone: `antenna_1.${sd}`, group: 'antennae', color: SKIN, material: 'skin', blend: 0.008 }),
        A(`antenna_stalk2.${sd}`, 'capsule', { from: `antenna_2.${sd}.head`, to: `antenna_2.${sd}.tail`, radius: [0.009, 0.008], bone: `antenna_2.${sd}`, group: 'antennae', color: SKIN, material: 'skin', blend: 0.008 }),
        A(`antenna_ball.${sd}`, 'sphere', { center: `antenna_2.${sd}.tail`, radius: 0.025, bone: `antenna_2.${sd}`, group: 'antennae', color: GLOW, material: 'glow', emissive: 'self', glow: 1.3, blend: 0.006 }),
        A(`cuff.${sd}`, 'torus', { center: `lowerArm.${sd}@0.08`, radius: 0.028, thickness: 0.011, rotation: [0, 0, sx * 55], bone: `lowerArm.${sd}`, color: SILVER, material: 'metal', blend: 0.004 }),
      ];
    }),
    A('mouth', 'ellipsoid', { mode: 'paint', center: { at: 'head@0.16', offset: R([0, 0, headR[2] * 0.45]) }, radii: [0.022, 0.004, 0.02], color: '#2f4d27', material: 'matte' }),
    A('collar', 'torus', { center: { at: 'neck.head', offset: [0, 0.0, 0.0] }, radius: 0.045, thickness: 0.014, bone: 'chest', color: SILVER, material: 'metal', blend: 0.004 }),
    A('belt', 'torus', { center: { at: 'hips.tail', offset: [0, 0, 0] }, radius: r4(radii.pelvis[0] * 0.95), thickness: 0.012, bone: 'hips', color: SILVER, material: 'metal', blend: 0.004 }),
    { op: 'settings', groupDetail: { eyes: 0.005 } },
    A('buckle', 'sphere', { center: { at: 'hips.tail', offset: R([0, 0, radii.pelvis[2] * 0.98]) }, radius: 0.022, bone: 'hips', color: GLOW, material: 'glow', emissive: 'self', glow: 1.3, blend: 0.004 }),
    A('chest_emblem', 'ellipsoid', { mode: 'paint', center: { at: 'chest@0.6', offset: R([0, 0, radii.chest[2] * 0.9]) }, radii: [0.03, 0.03, 0.03], color: SILVER, material: 'metal' }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { face: false, eyes: true, beads: true }, type: 'alien', aliases: ['martian', 'extraterrestrial', 'little_green_man', 'space_alien'], height: 1.2,
    description: 'a little green alien (1.2 m): huge domed head over a narrow chin, big slanted glossy black eyes, two antennae on bones antenna_1..2.L/R with glowing pink tips, thin limbs, a purple suit with a silver collar, cuffs, boots and a glowing belt buckle; humanoid bones; clips idle and walk',
    next: "make it act: gestures antenna_whip {jolt:'stop'} (the antennae boing), wave, point, head_tilt, look_around, hover (floats up off the ground), e.g. {op:'gesture', kind:'wave', into:'idle'}; recolour the skin with edit_shape {id:'head', set:{color}}, the suit with {id:'chest'}. render to see it.",
    ops,
    gestures: [g('antenna_whip', { jolt: 'stop' }), g('wave', { into: 'idle' }), g('point'), g('head_tilt'), g('look_around'), g('hover')] });
}

// =====================================================================================================
// TREANT (3 m): a walking tree: a bark trunk body with grooved bark, branch arms with twig fingers, root feet that
// splay over the ground, a hollow-eyed face with a mossy beard and a leafy crown on bone canopy (falling_leaves finds it)
{
  const BARK = '#6e4b2f', DBARK = '#4d3320', LEAF = '#4f8f36', LEAF2 = '#73ad45', MOSS = '#55782f', GLOW = '#e6ff7a';
  const bark = (seed, amp = 0.025) => ({ displace: { amp, scale: amp * 3, octaves: 2, stretch: [1, 5, 1], seed } });
  const { ops: hops, radii } = hum({ height: 3, headSize: 0.95, neckLength: 0.5, armLength: 1.15, shoulderWidth: 1.2, legLength: 0.85, hipWidth: 1.25 },
    { chest: 1.6, belly: 1.8, pelvis: 1.7, 'flesh:neck': 3.0, shoulder: 1.9, upperArm: 2.2, lowerArm: 1.9, hand: 1.6, upperLeg: 2.3, lowerLeg: 2.6, foot: 1.9, toes: 1.6, head: 1.45 });
  const headR = radii.head;
  const fz = headR[2];
  const leafy = (seed) => ({ displace: { amp: 0.06, scale: 0.16, octaves: 2, seed } });
  const ops = [
    ...hops,
    ...paint({ chest: [BARK, 'wood'], belly: [BARK, 'wood'], pelvis: [DBARK, 'wood'], neck: [BARK, 'wood'], head: [BARK, 'wood'], shoulder: [BARK, 'wood'], upperArm: [BARK, 'wood'], lowerArm: [BARK, 'wood'], hand: [DBARK, 'wood'], upperLeg: [DBARK, 'wood'], lowerLeg: [BARK, 'wood'], foot: [DBARK, 'wood'], toes: [DBARK, 'wood'] }),
    ...['chest', 'belly', 'pelvis', 'flesh:neck', 'head', ...HLIMBS.flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`])].map((id, i) => E(id, { blend: 0.07, ...bark(i + 1) })),
    // one round bark trunk from the hips to the neck over the template torso
    A('trunk', 'loft', { from: 'hips.head', to: 'neck.tail', sections: [[0, r4(radii.pelvis[0] * 1.05), r4(radii.pelvis[2] * 1.1)], [0.45, r4(radii.belly[0] * 1.08), r4(radii.belly[2] * 1.1)], [0.8, r4(radii.chest[0] * 0.95), r4(radii.chest[2] * 1.0)], [1, r4(radii.chest[0] * 0.6), r4(radii.chest[2] * 0.75)]], bones: ['hips', 'spine', 'chest', 'neck'], color: BARK, material: 'wood', blend: 0.06, ...bark(33, 0.03) }),
    // the face: two hollow eyes with a dim glow, a knot nose, a dark mouth slit, a mossy beard
    ...both((sd, sx) => [
      A(`socket.${sd}`, 'ellipsoid', { center: { at: 'head@0.55', offset: R([sx * headR[0] * 0.4, 0, fz * 0.92]) }, radii: [0.06, 0.045, 0.05], bone: 'head', color: '#20150c', material: 'wood', mode: 'subtract', blend: 0.015 }),
      E(`eye.${sd}`, { center: { at: 'head@0.55', offset: R([sx * headR[0] * 0.4, 0, fz * 0.84]) }, radius: 0.028, color: GLOW, material: 'glow', emissive: 'self', glow: 1.0 }),
      // branch fingers: three twigs off each hand
      ...[-1, 0, 1].map((k) => A(`twig${k + 2}.${sd}`, 'cone', { from: `hand.${sd}@0.4`, to: { at: `hand.${sd}.tail`, offset: R([sx * (0.12 - Math.abs(k) * 0.03), -0.06 - k * 0.07, k * 0.09]) }, radius: 0.05, tipRadius: 0.024, bone: `hand.${sd}`, color: DBARK, material: 'wood', blend: 0.02 })),
      // a little leafy twig off each upper arm
      A(`arm_branch.${sd}`, 'cone', { from: `upperArm.${sd}@0.5`, to: { at: `upperArm.${sd}@0.5`, offset: [sx * 0.08, 0.32, -0.05] }, radius: 0.045, tipRadius: 0.015, bone: `upperArm.${sd}`, color: BARK, material: 'wood', blend: 0.02 }),
      A(`arm_leaves.${sd}`, 'sphere', { center: { at: `upperArm.${sd}@0.5`, offset: [sx * 0.09, 0.38, -0.06] }, radius: 0.12, bone: `upperArm.${sd}`, group: 'leaves', color: LEAF2, material: 'matte', blend: 0.03, ...leafy(60 + sx) }),
      // roots: four roots splaying from each foot over the ground
      ...[[0.0, 0.34], [0.25, 0.16], [-0.25, 0.12], [0.08, -0.22]].map(([x, z], i) => A(`root${i + 1}.${sd}`, 'cone', { from: { at: `foot.${sd}.head`, offset: [0, -0.02, 0.05] }, to: { at: `foot.${sd}.head`, offset: R([sx * x, -0.1 - 0.0, z]) }, radius: 0.07, tipRadius: 0.025, bone: `foot.${sd}`, color: DBARK, material: 'wood', blend: 0.03 })),
    ]),
    A('nose', 'sphere', { center: { at: 'head@0.42', offset: R([0, 0, fz * 0.97]) }, radius: 0.045, bone: 'head', color: DBARK, material: 'wood', blend: 0.02 }),
    A('mouth', 'box', { center: { at: 'head@0.26', offset: R([0, 0, fz * 0.95]) }, size: [0.17, 0.025, 0.08], rotation: [0, 0, 4], rounding: 0.01, bone: 'head', color: '#20150c', material: 'wood', mode: 'subtract', blend: 0.01 }),
    A('beard', 'cone', { from: { at: 'head@0.14', offset: R([0, 0, fz * 0.8]) }, to: { at: 'chest@0.85', offset: R([0, 0, radii.chest[2] * 1.0]) }, radius: 0.11, tipRadius: 0.03, bone: 'head', group: 'moss', color: MOSS, material: 'fur', blend: 0.04, displace: { amp: 0.02, scale: 0.05, stretch: [1, 3, 1], seed: 70 } }),
    // the crown: branches up out of the head into big clumps of leaves
    { op: 'add_bone', name: 'canopy', parent: 'head', head: 'head@0.8', tail: { at: 'head.tail', offset: [0, 0.6, -0.05] } },
    ...[[0.2, 0.42, 0.05], [-0.22, 0.38, -0.05], [0.02, 0.5, -0.12]].map(([x, y, z], i) => A(`branch${i + 1}`, 'cone', { from: { at: 'head@0.7', offset: [x * 0.3, 0, z * 0.3] }, to: { at: 'head.tail', offset: [x, y, z] }, radius: 0.07, tipRadius: 0.025, bone: 'canopy', color: BARK, material: 'wood', blend: 0.03 })),
    ...[[0, 0.6, -0.05, 0.42], [0.36, 0.42, 0.02, 0.3], [-0.36, 0.4, -0.04, 0.3], [0.12, 0.38, 0.3, 0.26], [-0.12, 0.42, -0.34, 0.28], [0.2, 0.72, -0.15, 0.22]].map(([x, y, z, r], i) => A(`leaves${i + 1}`, 'sphere', { center: { at: 'head.tail', offset: [x, y, z] }, radius: r, bone: 'canopy', group: 'leaves', color: i % 2 ? LEAF2 : LEAF, material: 'matte', blend: 0.06, ...leafy(80 + i) })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk', amount: 0.7, speed: 0.7 },
  ];
  base({ type: 'treant', aliases: ['ent', 'tree_person', 'tree_man', 'tree_folk', 'walking_tree'], height: 3.4,
    description: 'a treant, a walking tree person (3 m to the brow, 3.4 m to the top of the leaves): grooved bark trunk body, branch arms with twig fingers and leafy twigs, root feet splaying over the ground, hollow glowing eyes, a knot nose and a mossy beard, a leafy crown on bone canopy (falling_leaves finds it); humanoid bones; clips idle and walk (slow)',
    next: "make it act: gestures falling_leaves {into:'idle'} (leaves drift down from the crown; style:'petals' for blossom), stomp, leaf_kick {into:'walk'}, wave, breathe {into:'idle'}, look_around, e.g. {op:'gesture', kind:'falling_leaves', into:'idle'}; recolour the leaves with edit_shape {id:'leaves1', set:{color}} (leaves1..6, arm_leaves.L/R) for autumn. render to see it.",
    ops,
    gestures: [g('falling_leaves', { into: 'idle' }), g('stomp'), g('leaf_kick', { into: 'walk' }), g('wave'), g('breathe', { into: 'idle' }), g('look_around')] });
}

// =====================================================================================================
// GRIFFIN (1.8 m to the head): eagle front (white feathered head and ruff, hooked yellow beak, feather ear tufts on
// bones, scaly yellow front legs with black talons, brown wings folded on bones in their own mesh groups) and lion back
// (tawny body, hind paws, a tail with a dark tuft)
{
  const WHITE = '#f3efe4', TAWNY = '#ad7b47', BROWN = '#7d5230', CREAM = '#ead9b4', YEL = '#f2b630', BLACK = '#1d1a18';
  const sk = { op: 'new_skeleton', template: 'quadruped', params: { height: 1.15, length: 1.25, neckLength: 1.0, tailBones: 4, tailLength: 1.2, legWidth: 1.3, wings: 1.5 }, flesh: true };
  const headC = [0, 0.02, -0.01], headR = [0.13, 0.135, 0.16];
  const fold = both((sd, sx) => [
    { op: 'move_joint', bone: `wing_1.${sd}`, end: 'head', to: { at: 'chest.mid', offset: [sx * 0.16, 0.26, 0.08] } },
    { op: 'move_joint', bone: `wing_1.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 0.27, 0.26, -0.2] } },
    { op: 'move_joint', bone: `wing_2.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 0.3, 0.22, -0.62] } },
    { op: 'move_joint', bone: `wing_3.${sd}`, end: 'tail', to: { at: 'chest.mid', offset: [sx * 0.24, 0.3, -1.22] } },
  ]);
  const wingPanels = both((sd, sx) => {
    const secs = [[[0, 0.07, 0.03], [1, 0.13, 0.03]], [[0, 0.13, 0.03], [1, 0.14, 0.028]], [[0, 0.14, 0.028], [0.7, 0.1, 0.025], [1, 0.04, 0.02]]];
    const wb = [1, 2, 3].map((k) => `wing_${k}.${sd}`);
    return [
      ...[1, 2, 3].flatMap((k) => [
        { op: 'remove_shape', id: `wing:wing_${k}.${sd}` },
        A(`wing_${k}.${sd}`, 'loft', { from: `wing_${k}.${sd}.head`, to: `wing_${k}.${sd}.tail`, front: [sx, 0.35, 0], sections: secs[k - 1], bones: wb, color: BROWN, material: 'matte', blend: 0.03, group: `wing.${sd}` }),
        A(`wing_covert${k}.${sd}`, 'capsule', { mode: 'paint', from: { at: `wing_${k}.${sd}.head`, offset: [0, 0.07, 0] }, to: { at: `wing_${k}.${sd}.tail`, offset: [0, 0.07, 0] }, radius: 0.06, group: `wing.${sd}`, color: '#a8743f', material: 'matte' }),
      ]),
      // long primary feathers fanning back past the rump
      ...[0, 1, 2, 3].map((j) => A(`primary${j + 1}.${sd}`, 'loft', { from: { at: `wing_3.${sd}@0.15`, offset: R([0, -0.03 - 0.035 * j, 0]) }, to: { at: `wing_3.${sd}.tail`, offset: R([-sx * 0.01 * j, 0.03 - 0.06 * j, -0.2 + 0.05 * j]) }, front: [sx, 0.35, 0], sections: [[0, 0.03, 0.018], [0.7, 0.035, 0.016], [1, 0.012, 0.012]], bones: wb, color: '#5a3a20', material: 'matte', blend: 0.015, group: `wing.${sd}` })),
    ];
  });
  const ops = [
    sk, ...fold,
    ...[...['chest', 'flesh:neck', 'head', 'muzzle'], 'flesh:upperArm.L', 'flesh:upperArm.R'].map((id) => E(id, { color: WHITE, material: 'matte' })),
    ...[...['belly', 'rump'], ...['upperLeg', 'lowerLeg', 'foot', 'toes'].flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`]), ...tailIds(4)].map((id) => E(id, { color: TAWNY, material: 'fur' })),
    ...['lowerArm', 'hand'].flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`]).map((id) => E(id, { color: YEL, material: 'skin' })),
    E('chest', { radii: [0.25, 0.3, 0.34], center: { at: 'chest.mid', offset: [0, -0.04, 0.03] } }),
    E('belly', { radii: [0.24, 0.27, 0.34], center: { at: 'spine.mid', offset: [0, -0.04, 0] } }),
    E('rump', { radii: [0.24, 0.27, 0.28], center: { at: 'hips.mid', offset: [0, -0.02, -0.02] } }),
    // a feathery white ruff where the eagle front meets the lion body
    A('ruff', 'ellipsoid', { center: { at: 'chest.mid', offset: [0, 0.04, -0.1] }, radii: [0.27, 0.3, 0.14], bone: 'chest', color: WHITE, material: 'matte', blend: 0.05, displace: { amp: 0.015, scale: 0.05, stretch: [1, 1, 2], seed: 3 } }),
    E('flesh:neck', { radius: [0.16, 0.11], displace: { amp: 0.01, scale: 0.04, seed: 4 } }),
    E('head', { radii: headR, center: { at: 'head@0.35', offset: headC } }),
    // the hooked beak: upper beak on the head curving down, a short lower beak on bone jaw
    E('muzzle', { kind: 'cone', from: 'jaw.head', to: { at: 'jaw.tail', offset: [0, 0.01, -0.03] }, radius: 0.045, tipRadius: 0.012, color: YEL, material: 'plastic', blend: 0.01 }),
    A('beak', 'cone', { from: { at: 'head@0.6', offset: [0, 0.02, 0.02] }, to: { at: 'head.tail', offset: [0, 0.0, 0.07] }, radius: 0.07, tipRadius: 0.03, bone: 'head', color: YEL, material: 'plastic', blend: 0.015 }),
    A('beak_hook', 'cone', { from: { at: 'head.tail', offset: [0, 0.0, 0.06] }, to: { at: 'head.tail', offset: [0, -0.08, 0.09] }, radius: 0.032, tipRadius: 0.006, bone: 'head', color: YEL, material: 'plastic', blend: 0.012 }),
    ...both((sd, sx) => [
      E(`eye.${sd}`, { center: { at: 'head@0.35', offset: R(add(headC, onEllipsoid(headR, [sx * 0.75, 0.3, 0.55], 0.008))) }, radius: 0.026, color: '#e0a21c', material: 'gloss' }),
      A(`pupil.${sd}`, 'sphere', { center: { at: 'head@0.35', offset: R(add(headC, onEllipsoid(headR, [sx * 0.75, 0.3, 0.55], -0.012))) }, radius: 0.012, bone: 'head', group: 'eyes', color: BLACK, material: 'gloss' }),
      A(`brow.${sd}`, 'ellipsoid', { center: { at: 'head@0.35', offset: R(add(headC, onEllipsoid(headR, [sx * 0.6, 0.65, 0.45], 0.012))) }, radii: [0.04, 0.018, 0.05], rotation: [0, 0, sx * -20], bone: 'head', color: '#d9d2c4', material: 'matte', blend: 0.01 }),
      // talons on the front feet: three forward, one back
      ...[-1, 0, 1].map((k) => A(`talon${k + 2}.${sd}`, 'cone', { from: { at: `hand.${sd}.tail`, offset: [k * 0.03, 0.02, -0.01] }, to: { at: `hand.${sd}.tail`, offset: [k * 0.05, 0.0, 0.1] }, radius: 0.018, tipRadius: 0.005, bone: `hand.${sd}`, group: 'talons', color: BLACK, material: 'gloss', blend: 0.008 })),
      A(`talon_back.${sd}`, 'cone', { from: { at: `hand.${sd}.tail`, offset: [0, 0.02, -0.02] }, to: { at: `hand.${sd}.tail`, offset: [0, 0.0, -0.08] }, radius: 0.017, tipRadius: 0.005, bone: `hand.${sd}`, group: 'talons', color: BLACK, material: 'gloss', blend: 0.008 }),
      A(`feather_cuff.${sd}`, 'ellipsoid', { center: `lowerArm.${sd}@0.15`, radii: [0.085, 0.09, 0.085], bone: `lowerArm.${sd}`, color: WHITE, material: 'matte', blend: 0.03, displace: { amp: 0.01, scale: 0.035, seed: 10 + sx } }),
    ]),
    ...ears({ at: 'head@0.15', root: [0.06, 0.08, -0.04], tip: [0.1, 0.2, -0.17], width: 0.04, thick: 0.018, color: WHITE, material: 'matte', shape: [[0, 0.6, 1], [0.5, 1, 1], [1, 0.2, 0.6]] }),
    // legs: feathered then scaly in front, lion legs behind
    ...limb('upperArm', [0.1, 0.075]), ...limb('lowerArm', [0.045, 0.04]), ...limb('hand', [0.04, 0.04]),
    ...limb('upperLeg', [0.13, 0.085]), ...limb('lowerLeg', [0.065, 0.055]), ...limb('foot', [0.055, 0.055]), ...limb('toes', [0.07, 0.065]),
    // the lion tail with a dark tuft
    ...hangTail([[0, -0.04, -0.2], [0, -0.22, -0.32], [0, -0.42, -0.36], [0, -0.6, -0.34]], [0, 0, -0.05]),
    ...tailIds(4).map((id, i) => E(id, { radius: [0.04 - i * 0.005, 0.035 - i * 0.005] })),
    A('tail_tuft', 'ellipsoid', { center: 'tail_4.tail', radii: [0.06, 0.11, 0.06], bone: 'tail_4', color: BROWN, material: 'fur', blend: 0.02 }),
    ...wingPanels,
    { op: 'settings', groupDetail: { talons: 0.007, eyes: 0.006, 'wing.L': 0.018, 'wing.R': 0.018 } },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'flap' },
  ];
  base({ rich: { feet: 'own', jaw: 'own' }, type: 'griffin', aliases: ['gryphon', 'griffon'], height: 1.8,
    description: 'a griffin (1.8 m to the head, 1.15 m at the shoulder): eagle front with a white feathered head and ruff, hooked yellow beak (lower beak on bone jaw), feather ear tufts on bones, scaly yellow front legs with black talons, brown wings folded on bones wing_1..3.L/R (own mesh groups wing.L / wing.R); lion back with a tawny body, hind paws and a tufted tail; clips idle, walk and flap',
    next: "make it act: gestures footprints {into:'walk'}, tail_swish {into:'idle'}, look_around, ear_flick, nod, head_tilt, e.g. {op:'gesture', kind:'tail_swish', style:'lash'}; render clip 'flap' to see the wings open. recolour with edit_shape {id:'belly', set:{color}} (lion part) or {id:'wing_1.L', set:{color}}.",
    ops,
    gestures: [g('footprints', { into: 'walk' }), g('tail_swish', { into: 'idle' }), g('look_around'), g('ear_flick', { into: 'idle' }), g('nod'), g('head_tilt')] });
}

// =====================================================================================================
// MIMIC (0.6 m): a treasure-chest monster on four stubby legs: red-stained wood with gold bands and corners, a round
// barrel lid on bone lid (hinge x at the back, built a little open: -50..26, +26 = shut), rows of teeth on the box
// rim and lid edge, two glowing eyes on the lid, a red mouth inside and a lolling tongue on bones tongue_1..3
{
  const WOOD = { color: '#7a3424', material: 'wood' }, DWOOD = { color: '#4e1f16', material: 'wood' }, GOLD = { color: '#e2b43c', material: 'gold' };
  const TOOTH = { color: '#f4efe1', material: 'bone' }, MOUTH = { color: '#5a0f1e', material: 'flesh' }, TONGUE = '#d8485a', LEGC = '#5a2a2a';
  const W = 0.6, D = 0.42, Y0 = 0.11, Y1 = 0.37, PIV = [0, Y1, -D / 2], OPEN = -30;
  // rotate a closed-lid point about the hinge (x axis through PIV) to the open bind pose
  const rx = (p) => { const a = (OPEN * Math.PI) / 180, y = p[1] - PIV[1], z = p[2] - PIV[2]; return R([p[0], PIV[1] + y * Math.cos(a) - z * Math.sin(a), PIV[2] + y * Math.sin(a) + z * Math.cos(a)]); };
  const LR = [OPEN, 0, 0];
  const lidBox = (name, c, size, look, extra = {}) => SOL(name, 'box', { center: rx(c), size, rotation: LR, bone: 'lid', ...look, ...extra });
  const lidCyl = (name, a, b, r, look, extra = {}) => SOL(name, 'cylinder', { from: rx(a), to: rx(b), radius: r, bone: 'lid', ...look, ...extra });
  const LY = Y1 + 0.03; // lid slab top
  const ops = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.05, 0] },
    { op: 'add_bone', name: 'body', parent: 'root', head: [0, Y0, 0], tail: [0, Y1, 0] },
    { op: 'add_bone', name: 'lid', parent: 'body', head: PIV, tail: rx([0, Y1, D / 2]) },
    { op: 'set_joint', bone: 'lid', type: 'hinge', axis: 'x', min: -50, max: 26 },
    // the box: hollow, red mouth inside
    SOL('box', 'box', { center: [0, (Y0 + Y1) / 2, 0], size: [W, Y1 - Y0, D], bone: 'body', ...WOOD, chamfer: 0.01 }),
    SOL('box_cavity', 'box', { center: [0, (Y0 + Y1) / 2 + 0.04, 0], size: [W - 0.06, Y1 - Y0, D - 0.06], bone: 'body' }),
    { op: 'boolean', target: 'box', tool: 'box_cavity', mode: 'subtract' },
    SOL('mouth_floor', 'box', { center: [0, Y0 + 0.045, 0], size: [W - 0.062, 0.02, D - 0.062], bone: 'body', ...MOUTH }),
    SOL('gullet', 'sphere', { center: [0, Y0 + 0.07, -0.08], radius: 0.1, bone: 'body', color: '#2a0610', material: 'flesh', segments: 12 }),
    // gold bands and corner caps
    ...[-0.19, 0.19].flatMap((x, i) => [SOL(`band${i + 1}`, 'box', { center: [x, (Y0 + Y1) / 2, 0], size: [0.045, Y1 - Y0 + 0.008, D + 0.012], bone: 'body', ...GOLD }), SOL(`band_cut${i + 1}`, 'box', { center: [x, (Y0 + Y1) / 2 + 0.04, 0], size: [0.06, Y1 - Y0, D - 0.06], bone: 'body' }), { op: 'boolean', target: `band${i + 1}`, tool: `band_cut${i + 1}`, mode: 'subtract' }]),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => SOL(`corner_${sx > 0 ? 'L' : 'R'}${sz > 0 ? 'F' : 'B'}`, 'box', { center: [sx * (W / 2 - 0.02), Y0 + 0.03, sz * (D / 2 - 0.02)], size: [0.055, 0.07, 0.055], bone: 'body', ...GOLD, chamfer: 0.006 }))),
    // teeth: along the front rim and the sides of the box, pointing up
    ...Array.from({ length: 7 }, (_, i) => SOL(`tooth_low${i + 1}`, 'cone', { from: [-0.24 + i * 0.08, Y1 - 0.01, D / 2 - 0.035], to: [-0.24 + i * 0.08, Y1 + 0.055, D / 2 - 0.04], radius: 0.022, tipRadius: 0.003, bone: 'body', ...TOOTH, segments: 8 })),
    ...[-1, 1].flatMap((sx) => [0.08, -0.04].map((z, i) => SOL(`tooth_side${sx > 0 ? 'L' : 'R'}${i + 1}`, 'cone', { from: [sx * (W / 2 - 0.035), Y1 - 0.01, z], to: [sx * (W / 2 - 0.04), Y1 + 0.045, z], radius: 0.02, tipRadius: 0.003, bone: 'body', ...TOOTH, segments: 8 }))),
    // the lid: a slab and a half-round barrel top, hollow underneath, dark trim, gold bands, teeth along the front edge
    lidBox('lid_slab', [0, Y1 + 0.015, 0], [W, 0.03, D], WOOD, { chamfer: 0.006 }),
    lidCyl('lid_top', [-W / 2, LY, 0], [W / 2, LY, 0], D / 2, WOOD, { segments: 20 }),
    lidBox('lid_top_cut', [0, LY - D / 4, 0], [W + 0.02, D / 2, D + 0.02], {}),
    { op: 'boolean', target: 'lid_top', tool: 'lid_top_cut', mode: 'subtract' },
    lidCyl('lid_hollow', [-W / 2 + 0.03, LY - 0.005, 0], [W / 2 - 0.03, LY - 0.005, 0], D / 2 - 0.03, {}, { segments: 20 }),
    { op: 'boolean', target: 'lid_top', tool: 'lid_hollow', mode: 'subtract' },
    lidBox('lid_slab_cut', [0, Y1 + 0.015, 0], [W - 0.06, 0.05, D - 0.06], {}),
    { op: 'boolean', target: 'lid_slab', tool: 'lid_slab_cut', mode: 'subtract' },
    lidCyl('lid_lining', [-W / 2 + 0.035, LY - 0.01, 0], [W / 2 - 0.035, LY - 0.01, 0], D / 2 - 0.035, MOUTH, { segments: 20 }),
    lidBox('lining_cut', [0, LY - D / 4 - 0.01, 0], [W, D / 2, D + 0.02], {}),
    { op: 'boolean', target: 'lid_lining', tool: 'lining_cut', mode: 'subtract' },
    ...[-0.19, 0.19].map((x, i) => lidCyl(`lid_band${i + 1}`, [x - 0.0225, LY, 0], [x + 0.0225, LY, 0], D / 2 + 0.006, GOLD, { segments: 20 })),
    ...[-0.19, 0.19].flatMap((x, i) => [lidBox(`lid_band_cut${i + 1}`, [x, LY - D / 4 - 0.002, 0], [0.06, D / 2, D + 0.04], {}), { op: 'boolean', target: `lid_band${i + 1}`, tool: `lid_band_cut${i + 1}`, mode: 'subtract' }, lidCyl(`lid_band_in${i + 1}`, [x - 0.03, LY, 0], [x + 0.03, LY, 0], D / 2 - 0.02, {}, { segments: 20 }), { op: 'boolean', target: `lid_band${i + 1}`, tool: `lid_band_in${i + 1}`, mode: 'subtract' }]),
    ...Array.from({ length: 6 }, (_, i) => SOL(`tooth_up${i + 1}`, 'cone', { from: rx([-0.2 + i * 0.08, Y1 + 0.01, D / 2 - 0.035]), to: rx([-0.2 + i * 0.08, Y1 - 0.05, D / 2 - 0.04]), radius: 0.022, tipRadius: 0.003, bone: 'lid', ...TOOTH, segments: 8 })),
    // two glowing eyes on the lid front with slit pupils, a heavy dark brow plate between them
    ...[-1, 1].flatMap((sx) => [
      SOL(`eye_${sx > 0 ? 'L' : 'R'}`, 'sphere', { center: rx([sx * 0.1, LY + 0.06, D / 2 - 0.02]), radius: 0.048, bone: 'lid', color: '#ffd23a', material: 'glow', emissive: 'self', glow: 0.9, segments: 14 }),
      SOL(`pupil_${sx > 0 ? 'L' : 'R'}`, 'box', { center: rx([sx * 0.1, LY + 0.06, D / 2 + 0.024]), size: [0.014, 0.06, 0.012], rotation: LR, bone: 'lid', color: '#120808', material: 'gloss' }),
      SOL(`brow_${sx > 0 ? 'L' : 'R'}`, 'box', { center: rx([sx * 0.1, LY + 0.115, D / 2 - 0.02]), size: [0.12, 0.03, 0.07], rotation: [OPEN, 0, sx * 14], bone: 'lid', ...DWOOD, chamfer: 0.006 }),
    ]),
    // the tongue: three bones from the floor of the mouth out over the front rim
    { op: 'add_bone', name: 'tongue_1', parent: 'body', head: [0, Y0 + 0.07, -0.06], tail: [0, Y0 + 0.14, 0.08] },
    { op: 'add_bone', name: 'tongue_2', parent: 'tongue_1', head: 'tongue_1.tail', tail: [0, Y1 + 0.03, D / 2 + 0.03] },
    { op: 'add_bone', name: 'tongue_3', parent: 'tongue_2', head: 'tongue_2.tail', tail: [0.03, Y1 - 0.16, D / 2 + 0.075] },
    ...[1, 2, 3].map((k) => A(`tongue${k}`, 'loft', { from: `tongue_${k}.head`, to: `tongue_${k}.tail`, front: k < 3 ? [0, 1, 0] : [0, 0.3, 1], sections: [[0, [0.06, 0.07, 0.07][k - 1], 0.028], [1, [0.07, 0.07, 0.045][k - 1], 0.024]], bone: `tongue_${k}`, group: 'tongue', color: TONGUE, material: 'gloss', blend: 0.03 })),
    A('tongue_line', 'capsule', { mode: 'paint', from: 'tongue_2.head', to: 'tongue_3.tail', radius: 0.012, group: 'tongue', color: '#a8304a', material: 'gloss' }),
    // four stubby clawed legs under the box
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => { const n = `leg_${sz > 0 ? 'F' : 'B'}.${sx > 0 ? 'L' : 'R'}`; return [
      { op: 'add_bone', name: n, parent: 'body', head: [sx * 0.22, Y0 + 0.02, sz * 0.13], tail: [sx * 0.3, 0.035, sz * 0.2] },
      A(`flesh:${n}`, 'capsule', { from: `${n}.head`, to: `${n}.tail`, radius: [0.05, 0.035], bone: n, group: 'legs', color: LEGC, material: 'skin', blend: 0.02 }),
      ...[-1, 0, 1].map((k) => A(`claw${k + 2}:${n}`, 'cone', { from: { at: `${n}.tail`, offset: [0, 0.0, 0] }, to: { at: `${n}.tail`, offset: R([sx * 0.04 + k * 0.03, -0.02, sz * 0.05 + k * 0.01]) }, radius: 0.018, tipRadius: 0.005, bone: n, group: 'legs', color: '#e8dcc0', material: 'bone', blend: 0.008 })),
    ]; }).flat()),
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: { lid: [[0, 0], [1.2, -8], [1.5, -6], [2.4, 3], [3, 0]], tongue_1: [[0, [0, 0, 0]], [1.5, [-6, 0, 0]], [3, [0, 0, 0]]], tongue_2: [[0, [0, 0, 0]], [0.75, [0, 8, 0]], [1.5, [-8, 0, 0]], [2.25, [0, -8, 0]], [3, [0, 0, 0]]], tongue_3: [[0, [0, 0, 0]], [0.75, [0, 12, 0]], [1.5, [12, 0, 0]], [2.25, [0, -12, 0]], [3, [0, 0, 0]]] } },
    { op: 'add_clip', name: 'chomp', duration: 1.6, keys: { lid: [[0, 0], [0.25, -45], [0.4, 26], [0.48, 21], [0.56, 26], [0.85, -45], [1.0, 26], [1.08, 21], [1.16, 26], [1.6, 0]], tongue_2: [[0, [0, 0, 0]], [0.25, [-12, 10, 0]], [0.4, [4, -6, 0]], [0.85, [-12, -10, 0]], [1.0, [4, 6, 0]], [1.6, [0, 0, 0]]], tongue_3: [[0, [0, 0, 0]], [0.25, [-20, 0, 8]], [0.4, [15, 0, -8]], [0.85, [-20, 0, -8]], [1.0, [15, 0, 8]], [1.6, [0, 0, 0]]], body: [[0, [0, 0, 0]], [0.25, [-6, 0, 0]], [0.4, [4, 0, 0]], [0.85, [-6, 0, 0]], [1.0, [4, 0, 0]], [1.6, [0, 0, 0]]] } },
    { op: 'add_clip', name: 'walk', duration: 0.6, interp: 'smooth', keys: {
      'leg_F.L': [[0, [25, 0, 0]], [0.3, [-25, 0, 0]], [0.6, [25, 0, 0]]], 'leg_B.R': [[0, [25, 0, 0]], [0.3, [-25, 0, 0]], [0.6, [25, 0, 0]]],
      'leg_F.R': [[0, [-25, 0, 0]], [0.3, [25, 0, 0]], [0.6, [-25, 0, 0]]], 'leg_B.L': [[0, [-25, 0, 0]], [0.3, [25, 0, 0]], [0.6, [-25, 0, 0]]],
      body: [[0, [0, 0, 3]], [0.3, [0, 0, -3]], [0.6, [0, 0, 3]]], lid: [[0, 0], [0.15, -10], [0.3, 0], [0.45, -10], [0.6, 0]] } },
  ];
  base({ type: 'mimic', aliases: ['mimic_chest', 'chest_monster', 'treasure_mimic'], height: 0.6,
    description: 'a mimic (0.6 m), a treasure-chest monster on four stubby clawed legs (bones leg_F/B.L/R): red-stained wood with gold bands and corners, rows of teeth on the box rim, a round barrel lid on bone lid (hinge x at the back, -50..26 deg, 26 = shut) with teeth, two glowing slit eyes and a red mouth inside, a lolling tongue on bones tongue_1..3; clips idle (breathes, tongue sways), chomp (snaps shut twice on its lolling tongue) and walk (scuttles)',
    next: "make it act: gestures hatch {bone:'lid'} (the lid flies open and slams), drool {from:'tongue_3.tail', into:'idle'}, sparkle {at:[0,0.3,0]} (treasure glints inside), tongue_flick {tongue:'tongue_3'}, poof, e.g. {op:'gesture', kind:'drool', from:'tongue_3.tail', into:'idle'}. render clip 'chomp' or 'walk'.",
    ops,
    gestures: [g('hatch', { bone: 'lid', name: 'lid_pop' }), g('drool', { from: 'tongue_3.tail', into: 'idle' }), g('sparkle', { at: [0, 0.3, 0], name: 'glint' }), g('tongue_flick', { tongue: 'tongue_3' }), g('poof')] });
}

// =====================================================================================================
// SNOWMAN (1.6 m): three snowballs on bones hips / chest / head, coal eyes, mouth and buttons, a carrot nose, stick
// arms on humanoid-named bones (upperArm/lowerArm/hand .L/.R, so wave finds them), a red scarf and a black top hat
// on bone hat (tip_hat finds it)
{
  const SNOW = { color: '#f6f9fc', material: 'matte' }, COAL = { color: '#1c1c1e', material: 'matte' }, CARROT = { color: '#f07a1a', material: 'matte' };
  const STICK = '#6b4a2b', SCARF = '#d2302f', HAT = '#1f1f24', BAND = '#d2302f';
  const ops = [
    { op: 'add_bone', name: 'hips', head: [0, 0.0, 0], tail: [0, 0.55, 0] },
    { op: 'add_bone', name: 'chest', parent: 'hips', head: [0, 0.55, 0], tail: [0, 0.98, 0] },
    { op: 'add_bone', name: 'neck', parent: 'chest', head: [0, 0.98, 0], tail: [0, 1.04, 0] },
    { op: 'add_bone', name: 'head', parent: 'neck', head: [0, 1.04, 0], tail: [0, 1.34, 0] },
    { op: 'add_bone', name: 'hat', parent: 'head', head: [0, 1.3, 0], tail: [0, 1.6, 0] },
    { op: 'add_bone', name: 'shoulder.L', parent: 'chest', head: [0.05, 0.85, 0], tail: [0.17, 0.86, 0], mirror: true },
    { op: 'add_bone', name: 'upperArm.L', parent: 'shoulder.L', head: [0.17, 0.86, 0], tail: [0.4, 0.92, 0.0], mirror: true },
    { op: 'add_bone', name: 'lowerArm.L', parent: 'upperArm.L', head: [0.4, 0.92, 0.0], tail: [0.6, 1.02, 0.03], mirror: true },
    { op: 'add_bone', name: 'hand.L', parent: 'lowerArm.L', head: [0.6, 1.02, 0.03], tail: [0.68, 1.08, 0.04], mirror: true },
    // three snowballs, the bottom one flattened where it sits
    A('ball_bottom', 'ellipsoid', { center: [0, 0.29, 0], radii: [0.34, 0.29, 0.33], bone: 'hips', ...SNOW, blend: 0.05, displace: { amp: 0.006, scale: 0.05, seed: 1 } }),
    A('ball_middle', 'sphere', { center: [0, 0.75, 0], radius: 0.24, bone: 'chest', ...SNOW, blend: 0.05, displace: { amp: 0.005, scale: 0.05, seed: 2 } }),
    A('ball_head', 'sphere', { center: [0, 1.15, 0], radius: 0.17, bone: 'head', ...SNOW, blend: 0.04, displace: { amp: 0.004, scale: 0.04, seed: 3 } }),
    // coal eyes, a smile of coal and a carrot nose
    ...[-1, 1].map((sx) => A(`eye.${sx > 0 ? 'L' : 'R'}`, 'sphere', { center: R([sx * 0.06, 1.2, 0.152]), radius: 0.028, bone: 'head', group: 'coal', ...COAL, blend: 0.004 })),
    ...[-2, -1, 0, 1, 2].map((k, i) => { const x = k * 0.036, y = 1.095 + 0.008 * k * k; return A(`smile${i + 1}`, 'sphere', { center: R([x, y, Math.sqrt(0.17 ** 2 - (y - 1.15) ** 2 - x * x) - 0.004]), radius: 0.016, bone: 'head', group: 'coal', ...COAL, blend: 0.003 }); }),
    A('nose', 'cone', { from: [0, 1.16, 0.15], to: [0.01, 1.14, 0.33], radius: 0.028, tipRadius: 0.006, bone: 'head', group: 'carrot', ...CARROT, blend: 0.005 }),
    // coal buttons down the front
    ...[[0.85, 0.215], [0.74, 0.24], [0.63, 0.225], [0.42, 0.315], [0.27, 0.33]].map(([y, z], i) => A(`button${i + 1}`, 'sphere', { center: [0, y, z], radius: 0.026, bone: y > 0.55 ? 'chest' : 'hips', group: 'coal', ...COAL, blend: 0.004 })),
    // stick arms with twig fingers
    ...both((sd, sx) => [
      A(`stick_upper.${sd}`, 'capsule', { from: { at: `upperArm.${sd}.head`, offset: [-sx * 0.04, 0, 0] }, to: `upperArm.${sd}.tail`, radius: [0.02, 0.017], bone: `upperArm.${sd}`, group: 'sticks', color: STICK, material: 'wood', blend: 0.008 }),
      A(`stick_lower.${sd}`, 'capsule', { from: `lowerArm.${sd}.head`, to: `lowerArm.${sd}.tail`, radius: [0.017, 0.014], bone: `lowerArm.${sd}`, group: 'sticks', color: STICK, material: 'wood', blend: 0.008 }),
      ...[[0.1, 0.07, 0.01], [0.07, 0.11, 0.03], [0.11, 0.02, -0.02]].map(([x, y, z], i) => A(`twig${i + 1}.${sd}`, 'capsule', { from: `hand.${sd}.head`, to: { at: `hand.${sd}.head`, offset: R([sx * x, y, z]) }, radius: [0.013, 0.009], bone: `hand.${sd}`, group: 'sticks', color: STICK, material: 'wood', blend: 0.006 })),
      A(`elbow_twig.${sd}`, 'capsule', { from: `upperArm.${sd}@0.6`, to: { at: `upperArm.${sd}@0.6`, offset: [sx * 0.05, 0.08, -0.01] }, radius: [0.012, 0.009], bone: `upperArm.${sd}`, group: 'sticks', color: STICK, material: 'wood', blend: 0.006 }),
    ]),
    // the scarf: a band round the neck and a tail hanging down the front left
    A('scarf', 'torus', { center: [0, 1.0, 0], radius: 0.135, thickness: 0.045, bone: 'neck', group: 'scarf', color: SCARF, material: 'cloth', blend: 0.01 }),
    A('scarf_tail', 'loft', { from: [0.09, 1.0, 0.13], to: [0.13, 0.72, 0.25], front: [0, 0.2, 1], sections: [[0, 0.055, 0.02], [0.8, 0.06, 0.02], [1, 0.062, 0.018]], bone: 'chest', group: 'scarf', color: SCARF, material: 'cloth', blend: 0.015 }),
    ...[0.76, 0.8].map((y, i) => A(`scarf_stripe${i + 1}`, 'box', { mode: 'paint', center: [0.125, y, 0.235], size: [0.16, 0.014, 0.1], group: 'scarf', color: '#f4e9d8', material: 'cloth' })),
    // the top hat on bone hat
    A('hat_brim', 'cylinder', { from: [0, 1.29, 0], to: [0, 1.31, 0], radius: 0.2, rounding: 0.006, bone: 'hat', group: 'hat', color: HAT, material: 'cloth', blend: 0.005 }),
    A('hat_crown', 'cylinder', { from: [0, 1.3, 0], to: [0, 1.58, 0], radius: 0.125, rounding: 0.01, bone: 'hat', group: 'hat', color: HAT, material: 'cloth', blend: 0.005 }),
    A('hat_band', 'cylinder', { from: [0, 1.315, 0], to: [0, 1.365, 0], radius: 0.131, bone: 'hat', group: 'hatband', color: BAND, material: 'cloth', blend: 0.002 }),
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: { chest: [[0, [0, 0, 0]], [0.75, [0, 0, 2]], [1.5, [0, 0, 0]], [2.25, [0, 0, -2]], [3, [0, 0, 0]]], head: [[0, [0, 0, 0]], [0.9, [3, 4, -2]], [1.8, [0, 0, 0]], [2.6, [2, -4, 2]], [3, [0, 0, 0]]], 'upperArm.L': [[0, [0, 0, 0]], [1.5, [0, 0, 6]], [3, [0, 0, 0]]], 'upperArm.R': [[0, [0, 0, 0]], [1.5, [0, 0, -6]], [3, [0, 0, 0]]] } },
  ];
  base({ type: 'snowman', aliases: ['snow_man', 'frosty_snowman', 'snow_figure'], height: 1.6,
    description: 'a snowman (1.6 m): three snowballs on bones hips / chest / head, coal eyes, smile and buttons, a carrot nose, stick arms with twig fingers on bones upperArm/lowerArm/hand.L/R, a red striped scarf and a black top hat with a red band on bone hat; clip idle (sways, looks about)',
    next: "make it act: gestures wave {into:'idle'}, tip_hat, falling_leaves {style:'snow', from:[0,2.3,0], radius:1.1, into:'idle'} (snow falls round it), look_around, nod, shiver, e.g. {op:'gesture', kind:'wave', side:'L'}; recolour the scarf with edit_shape {id:'scarf', set:{color}} (scarf, scarf_tail). render to see it.",
    ops,
    gestures: [g('wave', { into: 'idle' }), g('tip_hat'), g('falling_leaves', { style: 'snow', from: [0, 2.3, 0], radius: 1.1, into: 'idle' }), g('look_around'), g('nod'), g('shiver')] });
}

// =====================================================================================================
// GINGERBREAD MAN (0.3 m, a cookie): the humanoid template flattened to a cookie: flat lofts for limbs and body, a
// round flat head, white icing zigzags at wrists and ankles, icing eyes and smile, red and green gumdrop buttons
{
  const COOKIE = '#a85c2a', ICING = '#fbf7f0', RED = '#e0303c', GREEN = '#36a84a';
  const T = 0.013; // half thickness of the cookie
  const sk = { op: 'new_skeleton', template: 'humanoid', flesh: true, params: { height: 0.3, headSize: 2.0, legLength: 0.75, armLength: 0.8, neckLength: 0.4, shoulderWidth: 1.25, hipWidth: 1.5, armAngle: 40 } };
  // the legs splay out a little (feet apart), like a cookie cutter's
  const legMoves = both((sd, sx) => [
    { op: 'move_joint', bone: `upperLeg.${sd}`, end: 'tail', to: { at: `upperLeg.${sd}.tail`, offset: [sx * 0.012, 0, 0] } },
    { op: 'move_joint', bone: `lowerLeg.${sd}`, end: 'tail', to: { at: `lowerLeg.${sd}.tail`, offset: [sx * 0.024, 0, 0] } },
  ]);
  const { P, shape } = rig([sk, ...legMoves]);
  const hr = shape('head').radii;
  const flat = (b, w0, w1) => [{ op: 'remove_shape', id: `flesh:${b}.L` }, { op: 'remove_shape', id: `flesh:${b}.R` }, ...both((sd) => A(`cookie_${b}.${sd}`, 'loft', { from: `${b}.${sd}.head`, to: `${b}.${sd}.tail`, front: [0, 0, 1], sections: [[0, w0, T], [1, w1, T]], power: 2, rounding: 0.006, bone: `${b}.${sd}`, color: COOKIE, material: 'matte', blend: 0.012 }))];
  // a zigzag of icing across a limb near a joint (painted: paint never breaks up)
  const zig = (id, b, t, w, n = 4) => both((sd) => { const p0 = P(`${b}.${sd}@${t - 0.07}`), p1 = P(`${b}.${sd}@${t + 0.07}`), ax = sub(p1, p0), al = len(ax); const s = R([-ax[1] / al, ax[0] / al, 0]); const pts = Array.from({ length: n + 1 }, (_, i) => add(lerp(p0, p1, i % 2), s.map((v) => v * w * (i / n * 2 - 1)))); return pts.slice(0, -1).map((p, i) => A(`${id}${i + 1}.${sd}`, 'capsule', { mode: 'paint', from: R(add(p, [0, 0, T])), to: R(add(pts[i + 1], [0, 0, T])), radius: 0.0042, color: ICING, material: 'gloss' })); });
  const ops = [
    sk,
    ...legMoves,
    ...['chest', 'belly', 'pelvis', 'flesh:neck', 'head'].map((id) => E(id, { color: COOKIE, material: 'matte' })),
    { op: 'remove_shape', id: 'eye.L', mirror: true },
    E('head', { radii: R([hr[0] * 1.15, hr[1] * 0.95, T]), blend: 0.01 }),
    E('chest', { radii: [0.042, 0.04, T], center: { at: 'chest.mid', offset: [0, -0.004, 0] }, blend: 0.014 }),
    E('belly', { radii: [0.04, 0.034, T], blend: 0.014 }),
    E('pelvis', { radii: [0.042, 0.028, T], blend: 0.02 }),
    E('flesh:neck', { radius: 0.018 }),
    ...['shoulder', 'foot', 'toes'].flatMap((b) => [{ op: 'remove_shape', id: `flesh:${b}.L` }, { op: 'remove_shape', id: `flesh:${b}.R` }]),
    // flat elliptical lofts per limb bone, widths matched at the elbow and knee so the outline runs on smoothly
    ...flat('upperArm', 0.022, 0.02), ...flat('lowerArm', 0.02, 0.019),
    ...flat('upperLeg', 0.025, 0.022), ...flat('lowerLeg', 0.022, 0.021),
    ...both((sd) => [
      A(`cookie_hand.${sd}`, 'ellipsoid', { center: `hand.${sd}@0.3`, radii: [0.021, 0.021, T], bone: `hand.${sd}`, color: COOKIE, material: 'matte', blend: 0.01 }),
      A(`cookie_foot.${sd}`, 'ellipsoid', { center: { at: `lowerLeg.${sd}.tail`, offset: [0, 0.004, 0.0] }, radii: [0.025, 0.0175, T], bone: `lowerLeg.${sd}`, color: COOKIE, material: 'matte', blend: 0.01 }),
    ]),
    ...zig('icing_wrist', 'lowerArm', 0.78, 0.017), ...zig('icing_ankle', 'lowerLeg', 0.78, 0.02),
    // icing eyes and a smile on the head, gumdrop buttons
    ...[-1, 1].map((sx) => A(`eye.${sx > 0 ? 'L' : 'R'}`, 'sphere', { center: { at: 'head@0.55', offset: R([sx * hr[0] * 0.38, 0, T * 0.75]) }, radius: 0.0062, bone: 'head', group: 'icing', color: ICING, material: 'gloss', blend: 0.002 })),
    ...[-2, -1, 0, 1, 2].map((k, i) => A(`smile${i + 1}`, 'capsule', { mode: 'paint', from: { at: 'head@0.3', offset: R([k * 0.011, 0.002 * k * k, T]) }, to: { at: 'head@0.3', offset: R([(k + 1) * 0.011, 0.002 * (k + 1) * (k + 1), T]) }, radius: 0.0028, color: ICING, material: 'gloss' })).slice(0, 4),
    A('icing_hair', 'capsule', { mode: 'paint', from: { at: 'head@0.88', offset: [-0.02, 0, 0] }, to: { at: 'head@0.88', offset: [0.02, 0, 0] }, radius: 0.0035, color: ICING, material: 'gloss' }),
    ...[[0.006, RED], [-0.012, GREEN], [-0.03, RED]].map(([y, c], i) => A(`gumdrop${i + 1}`, 'sphere', { center: { at: 'chest@0.5', offset: R([0, y, T * 0.9]) }, radius: 0.0085, bone: i < 2 ? 'chest' : 'spine', group: 'gumdrops', color: c, material: 'gloss', blend: 0.002 })),
    { op: 'settings', detail: 0.0022, groupDetail: { icing: 0.0015, gumdrops: 0.0015 } },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ type: 'gingerbread_man', aliases: ['gingerbread', 'gingerbread_cookie', 'ginger_bread_man', 'gingerbread_person'], height: 0.3,
    description: 'a gingerbread man cookie (0.3 m tall, 2.6 cm thick): the humanoid template flattened (flat cookie limbs, round flat head), white icing zigzags at wrists and ankles, icing eyes, smile and hair line, red and green gumdrop buttons; humanoid bones; clips idle and walk',
    next: "make it act: gestures wave, cheer, victory_jig, tiptoe {into:'walk'} (sneaking), look_around, shrug, e.g. {op:'gesture', kind:'victory_jig'} or the run clip {op:'procedural_clip', kind:'run'} (run, run, as fast as you can); recolour the gumdrops with edit_shape {id:'gumdrop1', set:{color}}. render to see it.",
    ops,
    gestures: [g('wave'), g('cheer'), g('victory_jig'), g('tiptoe', { into: 'walk' }), g('look_around'), g('shrug')] });
}

await run();
