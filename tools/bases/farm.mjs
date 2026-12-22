// Shipped bases: farm animals. node farm.mjs [--write] [--only=cow,pig]
// Four-legged ones are the quadruped template reshaped (bigger barrels, ear bones added so ear_flick finds them);
// birds are the bird template with the wings folded along the body (flap still opens them).
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const S = (id, set) => ({ op: 'edit_shape', id, set });
const sides = [['L', 1], ['R', -1]];
const both = (fn) => sides.flatMap(([sd, sx]) => [].concat(fn(sd, sx)));
const LIMBS = ['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'];
const QBODY = ['chest', 'belly', 'rump', 'flesh:neck', 'head', 'muzzle', 'ear.L', 'ear.R'];
const limbIds = () => LIMBS.flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`]);
const tailIds = (n) => Array.from({ length: n }, (_, i) => `flesh:tail_${i + 1}`);
const coat = (ids, color, material = 'fur') => ids.map((id) => S(id, { color, material }));
// a limb shape's radius (and anything else) on both sides
const limb = (b, radius, extra = {}) => sides.map(([sd]) => S(`flesh:${b}.${sd}`, { radius, ...extra }));
const r3 = (v) => v.map((x) => Math.round(x * 10000) / 10000);
// the point on an ellipsoid (radii) in direction dir, pulled in by `inset` metres: eyes sit half sunk in the head
function onEllipsoid(radii, dir, inset = 0) {
  const [a, b, c] = radii, t = 1 / Math.hypot(dir[0] / a, dir[1] / b, dir[2] / c), n = Math.hypot(...dir);
  return dir.map((d) => d * t - (d / n) * inset);
}
// eyes on the surface of the head ellipsoid (centre at `at` + off, radii) looking out along dir (x = the L side)
const eyesOn = (at, off, radii, dir, r, extra = {}) => both((sd, sx) => {
  const p = onEllipsoid(radii, [sx * dir[0], dir[1], dir[2]], r * 0.45);
  return S(`eye.${sd}`, { center: { at, offset: r3([off[0] + p[0], off[1] + p[1], off[2] + p[2]]) }, radius: r, color: '#141210', material: 'gloss', ...extra });
});
// ear bones on the head (ear_flick needs ear.L / ear.R) carrying a flat leaf-shaped ear (a loft along the bone)
function ears({ at = 'head@0.2', root, tip, width, thick, color, inner, material = 'fur', front = [0, 0, 1], shape = [[0, 0.45, 0.8], [0.45, 1, 1], [0.85, 0.7, 0.8], [1, 0.15, 0.5]], blend = 0.012 }) {
  const ops = [];
  for (const [sd, sx] of sides) {
    ops.push({ op: 'add_bone', name: `ear.${sd}`, parent: 'head', head: { at, offset: [sx * root[0], root[1], root[2]] }, tail: { at, offset: [sx * tip[0], tip[1], tip[2]] }, role: 'antenna' });
    ops.push({ op: 'remove_shape', id: `ear.${sd}` });
    const fr = [sx * front[0], front[1], front[2]];
    ops.push({ op: 'add_shape', id: `ear.${sd}`, kind: 'loft', from: `ear.${sd}.head`, to: `ear.${sd}.tail`, front: fr, sections: shape.map(([t, w, d]) => [t, width * w, thick * d]), bone: `ear.${sd}`, color, material, blend });
    if (inner) ops.push({ op: 'add_shape', id: `ear_inner.${sd}`, kind: 'loft', mode: 'paint', from: { at: `ear.${sd}@0.1`, offset: fr.map((x) => x * thick * 0.9) }, to: { at: `ear.${sd}@0.9`, offset: fr.map((x) => x * thick * 0.9) }, front: fr, sections: shape.map(([t, w]) => [t, width * w * 0.6, thick * 0.6]), color: inner, material: 'skin' });
  }
  return ops;
}
// re-hang the template tail: bone i ends at hips.head + pts[i]; start moves tail_1's root (out of a big rump)
const hangTail = (pts, start) => [
  ...(start ? [{ op: 'move_joint', bone: 'tail_1', end: 'head', to: { at: 'hips.head', offset: start } }] : []),
  ...pts.map((o, i) => ({ op: 'move_joint', bone: `tail_${i + 1}`, end: 'tail', to: { at: 'hips.head', offset: o } })),
];
const nostrils = (at, off, r, dx, color = '#3a2522', bone = 'head') => both((sd, sx) => ({ op: 'add_shape', id: `nostril.${sd}`, kind: 'sphere', center: { at, offset: [sx * dx + off[0], off[1], off[2]] }, radius: r, bone, color, material: 'matte', mode: 'subtract', blend: r * 0.25 }));
const paints = (at, list, color, material = 'fur', pre = 'patch') => list.map(([x, y, z, a, b, c], i) => ({ op: 'add_shape', id: `${pre}${i + 1}`, kind: 'ellipsoid', mode: 'paint', center: { at, offset: [x, y, z] }, radii: [a, b, c], color, material }));
const QGEST = (extra = []) => [{ op: 'gesture', kind: 'footprints', into: 'walk' }, { op: 'gesture', kind: 'ear_flick', into: 'idle' }, { op: 'gesture', kind: 'tail_swish', into: 'idle' }, { op: 'gesture', kind: 'look_around' }, { op: 'gesture', kind: 'breathe', into: 'idle' }, ...extra];

// ---------- cow ----------
{
  const white = '#f3efe6', black = '#262322', pink = '#e9a7a0', hoof = '#3b302a', horn = '#e8dcbc';
  const headC = [0, 0.01, 0], headR = [0.15, 0.16, 0.22];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 1.12, length: 1.35, neckLength: 0.7, tailBones: 4, tailLength: 1.1, legWidth: 1.45 }, flesh: true },
    // a deep barrel body on straight legs
    S('chest', { radii: [0.3, 0.34, 0.42], center: { at: 'chest.mid', offset: [0, -0.06, 0] } }),
    S('belly', { radii: [0.33, 0.36, 0.42], center: { at: 'spine.mid', offset: [0, -0.07, 0] } }),
    S('rump', { radii: [0.3, 0.31, 0.34], center: { at: 'hips.mid', offset: [0, -0.02, -0.03] } }),
    S('flesh:neck', { radius: [0.2, 0.15] }),
    ...hangTail([[0, -0.02, -0.12], [0, -0.22, -0.16], [0, -0.42, -0.17], [0, -0.6, -0.16]]),
    S('head', { radii: headR, center: { at: 'head@0.4', offset: headC } }),
    S('muzzle', { kind: 'ellipsoid', center: { at: 'jaw.tail', offset: [0, 0.02, -0.02] }, radii: [0.15, 0.115, 0.11], radius: null, from: null, to: null, color: pink, material: 'skin', blend: 0.03 }),
    ...coat([...QBODY.filter((x) => x !== 'muzzle'), ...limbIds(), ...tailIds(4)], white),
    ...limb('upperArm', [0.13, 0.085]), ...limb('lowerArm', [0.08, 0.07]), ...limb('hand', [0.075, 0.075], { color: hoof, material: 'leather' }),
    ...limb('upperLeg', [0.14, 0.095]), ...limb('lowerLeg', [0.085, 0.07]), ...limb('foot', [0.07, 0.07]), ...limb('toes', [0.075, 0.075], { color: hoof, material: 'leather' }),
    ...tailIds(4).map((id, i) => S(id, { radius: [0.03 - i * 0.004, 0.026 - i * 0.004] })),
    { op: 'add_shape', id: 'tail_tuft', kind: 'ellipsoid', center: 'tail_4.tail', radii: [0.05, 0.09, 0.05], bone: 'tail_4', color: black, material: 'fur', blend: 0.02 },
    ...eyesOn('head@0.4', headC, headR, [0.8, 0.45, 0.4], 0.028),
    // ears out to the sides, horns curling up and out
    ...ears({ at: 'head@0.15', root: [0.1, 0.06, -0.02], tip: [0.27, 0.05, -0.03], width: 0.06, thick: 0.025, color: white, inner: pink }),
    ...both((sd, sx) => ({ op: 'add_shape', id: `horn.${sd}`, kind: 'capsule', from: { at: 'head@0.1', offset: [sx * 0.07, 0.13, -0.01] }, to: { at: 'head@0.1', offset: [sx * 0.2, 0.24, 0.02] }, radius: [0.042, 0.014], bone: 'head', color: horn, material: 'bone', blend: 0.015 })),
    ...nostrils('jaw.tail', [0, 0.03, 0.075], 0.02, 0.05),
    // black patches painted on
    ...paints('spine.mid', [[0.27, 0.05, 0.25, 0.16, 0.2, 0.18], [-0.29, 0.02, -0.05, 0.19, 0.2, 0.23], [0.3, 0.0, -0.4, 0.16, 0.18, 0.15], [-0.25, 0.15, 0.4, 0.15, 0.15, 0.16], [0, 0.32, -0.2, 0.2, 0.08, 0.18], [0.3, -0.05, 0.75, 0.12, 0.14, 0.12]], black),
    { op: 'add_shape', id: 'patch_face', kind: 'ellipsoid', mode: 'paint', center: { at: 'head@0.3', offset: [0.1, 0.08, -0.02] }, radii: [0.09, 0.1, 0.11], color: black, material: 'fur' },
    // the udder: pink bag under the hips with four teats
    { op: 'add_shape', id: 'udder', kind: 'ellipsoid', center: { at: 'hips.head', offset: [0, -0.36, 0.14] }, radii: [0.14, 0.11, 0.15], bone: 'hips', color: pink, material: 'skin', blend: 0.03 },
    ...[[0.05, 0.06], [-0.05, 0.06], [0.05, -0.04], [-0.05, -0.04]].map(([x, z], i) => ({ op: 'add_shape', id: `teat${i + 1}`, kind: 'capsule', from: { at: 'hips.head', offset: [x, -0.43, 0.14 + z] }, to: { at: 'hips.head', offset: [x, -0.51, 0.14 + z] }, radius: [0.022, 0.016], bone: 'hips', color: pink, material: 'skin', blend: 0.01 })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { feet: 'hoof' }, type: 'cow', aliases: ['cattle', 'heifer', 'dairy_cow', 'milk_cow'], height: 1.4,
    description: 'a black-and-white dairy cow (1.4 m): deep barrel body, patches, pink muzzle and udder, short horns, ears on bones, tufted tail; clips idle and walk',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, nod, footprints), e.g. {op:'gesture', kind:'tail_swish', into:'idle'} or {op:'gesture', kind:'footprints', into:'walk'}; recolour the patches with edit_shape {id:'patch1', set:{color}}. render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'nod' }]) });
}

// ---------- pig ----------
{
  const pink = '#f2a9b4', deep = '#e38797', trot = '#9c5a63';
  const headC = [0, 0.0, -0.01], headR = [0.2, 0.19, 0.19];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.62, length: 0.95, neckLength: 0.35, tailBones: 4, tailLength: 0.4, legWidth: 1.7 }, flesh: true },
    ...coat([...QBODY, ...limbIds(), ...tailIds(4)], pink, 'skin'),
    // a round barrel on short stubby legs
    S('chest', { radii: [0.28, 0.29, 0.32], center: { at: 'chest.mid', offset: [0, -0.04, -0.04] }, blend: 0.09 }),
    S('belly', { radii: [0.3, 0.31, 0.34], center: { at: 'spine.mid', offset: [0, -0.05, 0] }, blend: 0.09 }),
    S('rump', { radii: [0.28, 0.29, 0.28], center: { at: 'hips.mid', offset: [0, -0.04, 0.02] }, blend: 0.09 }),
    S('flesh:neck', { radius: [0.2, 0.17] }),
    S('head', { radii: headR, center: { at: 'head@0.35', offset: headC } }),
    // the snout: a flat pink disc with two nostrils
    S('muzzle', { kind: 'cylinder', from: { at: 'head@0.7', offset: [0, -0.03, 0] }, to: { at: 'head.tail', offset: [0, -0.03, 0.09] }, radius: 0.1, rounding: 0.02, color: deep, material: 'skin', blend: 0.03 }),
    ...nostrils('head.tail', [0, -0.03, 0.09], 0.022, 0.04, '#6e3640'),
    ...eyesOn('head@0.35', headC, headR, [0.55, 0.55, 0.62], 0.022),
    // floppy ears folding forward over the eyes
    ...ears({ at: 'head@0.2', root: [0.1, 0.15, -0.05], tip: [0.21, 0.25, 0.05], width: 0.09, thick: 0.018, color: pink, inner: deep, front: [0.2, 0.3, 1], shape: [[0, 0.5, 1], [0.35, 1, 1], [1, 0.1, 0.6]] }),
    // stubby legs with dark trotters
    ...limb('upperArm', [0.1, 0.08]), ...limb('lowerArm', [0.075, 0.065]), ...limb('hand', [0.065, 0.06], { color: trot }),
    ...limb('upperLeg', [0.12, 0.085]), ...limb('lowerLeg', [0.075, 0.065]), ...limb('foot', [0.065, 0.06]), ...limb('toes', [0.065, 0.06], { color: trot }),
    // the curly tail: a corkscrew out of the rump
    ...hangTail([[0.0, 0.03, -0.25], [0.02, 0.09, -0.3], [0.04, 0.11, -0.24], [0.03, 0.07, -0.22]], [0, 0, -0.2]),
    ...tailIds(4).map((id) => S(id, { radius: 0.016, blend: 0.01 })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { feet: 'hoof' }, type: 'pig', aliases: ['hog', 'swine', 'piglet', 'sow', 'porker'], height: 0.9,
    description: 'a round pink farm pig (0.9 m): barrel body on stubby legs, flat snout with nostrils, floppy ears on bones, curly corkscrew tail, dark trotters; clips idle and walk',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, mud_splat, shake_off, footprints), e.g. {op:'gesture', kind:'ear_flick', into:'idle'} or {op:'gesture', kind:'mud_splat', into:'walk'}; recolour with edit_shape {id:'belly', set:{color}}. render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'mud_splat', into: 'walk' }, { op: 'gesture', kind: 'shake_off' }]) });
}

// ---------- sheep ----------
{
  const wool = '#f1ede2', face = '#35302c', woolly = (seed) => ({ displace: { amp: 0.022, scale: 0.07, octaves: 2, seed } });
  const headC = [0, 0, 0.01], headR = [0.085, 0.1, 0.13];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.62, length: 0.85, neckLength: 0.55, tailBones: 2, tailLength: 0.35, legWidth: 1.4 }, flesh: true },
    ...coat([...QBODY, ...limbIds(), ...tailIds(2)], face, 'skin'),
    // a big cloud of fleece over a short body
    S('chest', { radii: [0.26, 0.26, 0.28], center: { at: 'chest.mid', offset: [0, -0.02, 0] }, color: wool, material: 'fur', blend: 0.07, ...woolly(1) }),
    S('belly', { radii: [0.28, 0.27, 0.3], center: { at: 'spine.mid', offset: [0, -0.03, 0] }, color: wool, material: 'fur', blend: 0.07, ...woolly(2) }),
    S('rump', { radii: [0.26, 0.26, 0.26], center: { at: 'hips.mid', offset: [0, -0.01, -0.02] }, color: wool, material: 'fur', blend: 0.07, ...woolly(3) }),
    S('flesh:neck', { radius: [0.17, 0.12], color: wool, material: 'fur', ...woolly(4) }),
    // bumps of wool on top so the fleece reads as curly
    ...[[0, 0.24, 0.25], [0.12, 0.2, 0.05], [-0.12, 0.2, 0.05], [0, 0.25, -0.12], [0.14, 0.17, -0.3], [-0.14, 0.17, -0.3], [0, 0.22, -0.38], [0.16, 0.16, 0.3], [-0.16, 0.16, 0.3]]
      .map(([x, y, z], i) => ({ op: 'add_shape', id: `wool${i + 1}`, kind: 'sphere', center: { at: 'spine.mid', offset: [x, y, z] }, radius: 0.1, bone: z > 0.15 ? 'chest' : z < -0.15 ? 'hips' : 'spine', color: wool, material: 'fur', blend: 0.05, ...woolly(10 + i) })),
    // a dark face with a woolly cap, ears out to the sides
    S('head', { radii: headR, center: { at: 'head@0.4', offset: headC } }),
    S('muzzle', { radius: [0.06, 0.05] }),
    { op: 'add_shape', id: 'topknot', kind: 'ellipsoid', center: { at: 'head@0.2', offset: [0, 0.08, -0.02] }, radii: [0.09, 0.07, 0.09], bone: 'head', color: wool, material: 'fur', blend: 0.03, ...woolly(30) },
    ...eyesOn('head@0.4', headC, headR, [0.75, 0.35, 0.5], 0.017),
    ...ears({ at: 'head@0.25', root: [0.07, 0.04, -0.02], tip: [0.19, 0.0, -0.02], width: 0.04, thick: 0.014, color: face, inner: '#c98f8a' }),
    // thin dark legs
    ...limb('upperArm', [0.06, 0.045]), ...limb('lowerArm', [0.035, 0.03]), ...limb('hand', [0.032, 0.03]),
    ...limb('upperLeg', [0.07, 0.05]), ...limb('lowerLeg', [0.035, 0.03]), ...limb('foot', [0.03, 0.03]), ...limb('toes', [0.032, 0.03]),
    // a short woolly tail
    ...hangTail([[0, -0.05, -0.27], [0, -0.13, -0.3]], [0, 0, -0.22]),
    ...tailIds(2).map((id) => S(id, { radius: [0.05, 0.04], color: wool, material: 'fur', ...woolly(40) })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { feet: 'hoof' }, type: 'sheep', aliases: ['ewe', 'lamb', 'ram_sheep'], height: 0.9,
    description: 'a woolly sheep (0.9 m): a bumpy cloud of white fleece, dark face and thin dark legs, woolly cap, ears on bones, short woolly tail; clips idle and walk',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, nod, footprints), e.g. {op:'gesture', kind:'ear_flick', into:'idle'} or {op:'gesture', kind:'footprints', into:'walk'}; the fleece is chest/belly/rump/wool1..9 (edit_shape set color to recolour). render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'nod' }]) });
}

// ---------- goat ----------
{
  const brown = '#8a5e3f', dark = '#2f2621', cream = '#efe7da', horn = '#6b625a';
  const headC = [0, 0.0, 0.01], headR = [0.075, 0.085, 0.13];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.58, length: 0.72, neckLength: 1.0, tailBones: 2, tailLength: 0.3, legWidth: 1.2 }, flesh: true },
    ...coat([...QBODY, ...limbIds(), ...tailIds(2)], brown, 'fur'),
    // a lean body on long thin legs
    S('chest', { radii: [0.16, 0.18, 0.23], center: { at: 'chest.mid', offset: [0, -0.03, 0] } }),
    S('belly', { radii: [0.18, 0.19, 0.24], center: { at: 'spine.mid', offset: [0, -0.04, 0] } }),
    S('rump', { radii: [0.16, 0.17, 0.2], center: { at: 'hips.mid', offset: [0, -0.01, -0.02] } }),
    S('flesh:neck', { radius: [0.11, 0.07] }),
    S('head', { radii: headR, center: { at: 'head@0.45', offset: headC } }),
    S('muzzle', { radius: [0.055, 0.045], color: cream }),
    ...eyesOn('head@0.45', headC, headR, [0.8, 0.4, 0.35], 0.016, { color: '#c9a227' }),
    ...both((sd, sx) => ({ op: 'add_shape', id: `pupil.${sd}`, kind: 'box', group: 'pupils', center: { at: 'head@0.45', offset: r3([headC[0] + sx * 0.071, headC[1] + 0.035, headC[2] + 0.044]) }, size: [0.008, 0.006, 0.018], rotation: [0, sx * 55, 0], rounding: 0.002, bone: 'head', color: '#141210', material: 'gloss' })),
    // swept-back horns in two segments, a white beard, ears out to the sides
    ...both((sd, sx) => [
      { op: 'add_shape', id: `horn.${sd}`, kind: 'capsule', from: { at: 'head@0.15', offset: [sx * 0.035, 0.07, 0.0] }, to: { at: 'head@0.15', offset: [sx * 0.05, 0.15, -0.06] }, radius: [0.022, 0.016], bone: 'head', color: horn, material: 'bone', blend: 0.01 },
      { op: 'add_shape', id: `horn_tip.${sd}`, kind: 'capsule', from: { at: 'head@0.15', offset: [sx * 0.05, 0.15, -0.06] }, to: { at: 'head@0.15', offset: [sx * 0.065, 0.14, -0.15] }, radius: [0.016, 0.006], bone: 'head', color: horn, material: 'bone', blend: 0.006 },
    ]),
    { op: 'add_shape', id: 'beard', kind: 'cone', from: { at: 'jaw.tail', offset: [0, -0.02, -0.05] }, to: { at: 'jaw.tail', offset: [0, -0.12, -0.07] }, radius: 0.03, tipRadius: 0.007, bone: 'jaw', color: cream, material: 'fur', blend: 0.012 },
    ...ears({ at: 'head@0.2', root: [0.06, 0.04, -0.02], tip: [0.17, 0.0, 0.01], width: 0.035, thick: 0.012, color: brown, inner: '#d9a99a' }),
    // a dark stripe down the back, a pale belly
    { op: 'add_shape', id: 'stripe', kind: 'capsule', mode: 'paint', from: { at: 'neck@0.3', offset: [0, 0.1, 0] }, to: { at: 'hips.head', offset: [0, 0.16, 0] }, radius: 0.05, color: dark, material: 'fur' },
    { op: 'add_shape', id: 'belly_pale', kind: 'ellipsoid', mode: 'paint', center: { at: 'spine.mid', offset: [0, -0.2, 0.02] }, radii: [0.2, 0.08, 0.2], color: cream, material: 'fur' },
    // thin legs, dark below the knee, little hooves
    ...limb('upperArm', [0.065, 0.045]), ...limb('lowerArm', [0.035, 0.03], { color: dark }), ...limb('hand', [0.032, 0.03], { color: dark, material: 'leather' }),
    ...limb('upperLeg', [0.08, 0.05]), ...limb('lowerLeg', [0.038, 0.03], { color: dark }), ...limb('foot', [0.03, 0.028], { color: dark }), ...limb('toes', [0.032, 0.03], { color: dark, material: 'leather' }),
    // a short tail that flicks up
    ...hangTail([[0, 0.05, -0.12], [0, 0.11, -0.13]], [0, 0, -0.08]),
    ...tailIds(2).map((id, i) => S(id, { radius: i ? [0.02, 0.01] : [0.025, 0.02], color: dark })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'trot' },
  ];
  base({ rich: { feet: 'hoof' }, type: 'goat', aliases: ['billy_goat', 'nanny_goat', 'kid_goat'], height: 0.8,
    description: 'a brown farm goat (0.8 m): lean body on thin legs, swept-back horns, white beard, gold eyes, ears on bones, dark back stripe, short upturned tail; clips idle, walk and trot',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, nod, head_shake, footprints), e.g. {op:'gesture', kind:'head_shake'} or {op:'gesture', kind:'footprints', into:'walk'}; recolour with edit_shape {id:'belly', set:{color}}. render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'head_shake' }]) });
}

// ---------- donkey ----------
{
  const grey = '#76706b', pale = '#e7e1d7', dark = '#2e2925', hoof = '#2b2420';
  const headC = [0, 0.0, 0.0], headR = [0.11, 0.13, 0.21];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.9, length: 1.0, neckLength: 0.95, tailBones: 4, tailLength: 1.0, legWidth: 1.15 }, flesh: true },
    ...coat([...QBODY, ...limbIds(), ...tailIds(4)], grey, 'fur'),
    S('chest', { radii: [0.21, 0.25, 0.32], center: { at: 'chest.mid', offset: [0, -0.04, 0] } }),
    S('belly', { radii: [0.23, 0.26, 0.32], center: { at: 'spine.mid', offset: [0, -0.05, 0] } }),
    S('rump', { radii: [0.21, 0.24, 0.26], center: { at: 'hips.mid', offset: [0, -0.02, -0.02] } }),
    S('flesh:neck', { radius: [0.15, 0.11] }),
    // a long head with a pale muzzle
    S('head', { radii: headR, center: { at: 'head@0.45', offset: headC } }),
    S('muzzle', { kind: 'ellipsoid', center: { at: 'jaw.tail', offset: [0, 0.02, -0.03] }, radii: [0.1, 0.1, 0.1], radius: null, from: null, to: null, color: pale, material: 'fur', blend: 0.04 }),
    ...nostrils('jaw.tail', [0, 0.04, 0.06], 0.016, 0.045),
    ...eyesOn('head@0.45', headC, headR, [0.8, 0.45, 0.3], 0.022),
    { op: 'add_shape', id: 'belly_pale', kind: 'ellipsoid', mode: 'paint', center: { at: 'spine.mid', offset: [0, -0.28, 0] }, radii: [0.26, 0.1, 0.4], color: pale, material: 'fur' },
    // the long ears, pale inside
    ...ears({ at: 'head@0.15', root: [0.05, 0.1, -0.03], tip: [0.12, 0.39, -0.09], width: 0.06, thick: 0.02, color: grey, inner: pale, shape: [[0, 0.5, 0.8], [0.35, 1, 1], [0.8, 0.8, 0.9], [1, 0.2, 0.5]] }),
    // a short dark upright mane and a stripe down the back
    { op: 'add_shape', id: 'mane', kind: 'capsule', from: { at: 'neck.tail', offset: [0, 0.09, -0.09] }, to: { at: 'neck.head', offset: [0, 0.17, -0.03] }, radius: [0.045, 0.05], bone: 'neck', color: dark, material: 'fur', blend: 0.03 },
    { op: 'add_shape', id: 'stripe', kind: 'capsule', mode: 'paint', from: { at: 'chest.tail', offset: [0, 0.2, 0] }, to: { at: 'hips.head', offset: [0, 0.22, 0] }, radius: 0.05, color: dark, material: 'fur' },
    ...limb('upperArm', [0.1, 0.07]), ...limb('lowerArm', [0.06, 0.05]), ...limb('hand', [0.055, 0.055], { color: hoof, material: 'leather' }),
    ...limb('upperLeg', [0.12, 0.08]), ...limb('lowerLeg', [0.06, 0.05]), ...limb('foot', [0.05, 0.05]), ...limb('toes', [0.055, 0.055], { color: hoof, material: 'leather' }),
    // a hanging tail with a dark tuft
    ...hangTail([[0, -0.03, -0.1], [0, -0.18, -0.13], [0, -0.33, -0.14], [0, -0.47, -0.13]], [0, 0, -0.03]),
    ...tailIds(4).map((id, i) => S(id, { radius: [0.028 - i * 0.004, 0.024 - i * 0.004] })),
    { op: 'add_shape', id: 'tail_tuft', kind: 'ellipsoid', center: 'tail_4.tail', radii: [0.04, 0.08, 0.04], bone: 'tail_4', color: dark, material: 'fur', blend: 0.02 },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'trot' },
  ];
  base({ rich: { feet: 'hoof' }, type: 'donkey', aliases: ['burro', 'jenny_donkey'], height: 1.2,
    description: 'a grey donkey (1.2 m to the head, ears above): long ears on bones, pale muzzle and belly, short dark mane, back stripe, tufted tail, dark hooves; clips idle, walk and trot',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, nod, head_shake, footprints), e.g. {op:'gesture', kind:'ear_flick', into:'idle'} or {op:'gesture', kind:'dust_puff', into:'walk'}; recolour with edit_shape {id:'belly', set:{color}}. render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'head_shake' }, { op: 'gesture', kind: 'dust_puff', into: 'walk' }]) });
}

// ---------- mouse ----------
{
  const k = 1.25, m = (v) => (Array.isArray(v) ? v.map((x) => x * k) : v * k);
  const grey = '#9b958f', pink = '#eeb0b3', pale = '#e6e0d8';
  const headC = m([0, 0.0, -0.001]), headR = m([0.014, 0.014, 0.02]);
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: m(0.035), length: m(0.07), neckLength: 0.5, tailBones: 6, tailLength: 1, legWidth: 2.1 }, flesh: true },
    ...coat([...QBODY, ...limbIds()], grey, 'fur'),
    // a round pear of a body sitting low on tiny legs
    S('chest', { radii: m([0.018, 0.017, 0.022]), center: { at: 'chest.mid', offset: m([0, 0.0, -0.002]) }, blend: m(0.008) }),
    S('belly', { radii: m([0.023, 0.02, 0.03]), center: { at: 'spine.mid', offset: m([0, 0.0, -0.003]) }, blend: m(0.008) }),
    S('rump', { radii: m([0.023, 0.02, 0.023]), center: { at: 'hips.mid', offset: m([0, 0.0, 0.0]) }, blend: m(0.008) }),
    { op: 'add_shape', id: 'belly_pale', kind: 'ellipsoid', mode: 'paint', center: { at: 'spine.mid', offset: m([0, -0.018, 0]) }, radii: m([0.024, 0.009, 0.035]), color: pale, material: 'fur' },
    S('flesh:neck', { radius: m([0.014, 0.012]) }),
    // a pointed head with a pink nose
    S('head', { radii: headR, center: { at: 'head@0.35', offset: headC } }),
    S('muzzle', { kind: 'cone', from: 'jaw.head', to: { at: 'jaw.tail', offset: m([0, 0.002, 0.004]) }, radius: m(0.011), tipRadius: m(0.004), blend: m(0.004) }),
    { op: 'add_shape', id: 'nose', kind: 'sphere', center: { at: 'jaw.tail', offset: m([0, 0.002, 0.005]) }, radius: m(0.0035), bone: 'jaw', color: pink, material: 'gloss', blend: m(0.001) },
    ...eyesOn('head@0.35', headC, headR, [0.7, 0.45, 0.55], m(0.0035)),
    // big round ears
    ...ears({ at: 'head@0.2', root: m([0.007, 0.009, -0.004]), tip: m([0.016, 0.03, -0.007]), width: m(0.012), thick: m(0.0018), color: grey, inner: pink, shape: [[0, 0.45, 1], [0.2, 0.85, 1], [0.55, 1, 1], [0.85, 0.75, 1], [1, 0.2, 1]], blend: m(0.002) }),
    // tiny pink paws
    ...limb('upperArm', m([0.008, 0.006])), ...limb('lowerArm', m([0.004, 0.0035]), { color: pink, material: 'skin' }), ...limb('hand', m([0.0035, 0.003]), { color: pink, material: 'skin' }),
    ...limb('upperLeg', m([0.011, 0.008])), ...limb('lowerLeg', m([0.0045, 0.004]), { color: pink, material: 'skin' }), ...limb('foot', m([0.004, 0.0035]), { color: pink, material: 'skin' }), ...limb('toes', m([0.0035, 0.003]), { color: pink, material: 'skin' }),
    // a long thin tail curving down to the floor and along it
    ...hangTail([[0, -0.008, -0.026], [0, -0.016, -0.036], [0.004, -0.022, -0.048], [0.01, -0.025, -0.062], [0.015, -0.025, -0.077], [0.017, -0.023, -0.092]].map(m), m([0, -0.004, -0.018])),
    ...tailIds(6).map((id, i) => S(id, { radius: m([0.0032 - i * 0.0003, 0.0029 - i * 0.0003]), color: pink, material: 'skin', blend: m(0.002) })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { feet: 'own' }, type: 'mouse', aliases: ['mice', 'field_mouse', 'house_mouse', 'barn_mouse'], height: 0.06,
    description: 'a little grey barn mouse (6 cm, 4 cm at the back): round pear body, pointed head with a pink nose, big round ears on bones, pink paws, a long thin tail; clips idle and walk',
    next: "make it act: gestures (ear_flick, tail_swish, look_around, breathe, nod, footprints), e.g. {op:'gesture', kind:'ear_flick', into:'idle'} or {op:'gesture', kind:'tail_swish', into:'walk'}; recolour with edit_shape {id:'belly', set:{color}}. render to see it.",
    ops, gestures: QGEST([{ op: 'gesture', kind: 'nod' }]) });
}

// ---------- rabbit ----------
{
  const brown = '#a27b58', cream = '#efe6d6', pink = '#e9a9aa';
  const mv = (bone, end, to) => ({ op: 'move_joint', bone, end, to });
  const headC = [0, 0.0, 0.0], headR = [0.042, 0.042, 0.05];
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.15, length: 0.2, neckLength: 0.6, tailBones: 1, tailLength: 0.3, legWidth: 1.3 }, flesh: true },
    // sitting pose: the back curves down to a low rump, the hind legs folded under it with long feet flat
    mv('hips', 'head', [0, 0.085, -0.08]), mv('hips', 'tail', [0, 0.11, -0.04]), mv('spine', 'tail', [0, 0.13, 0.015]), mv('chest', 'tail', [0, 0.14, 0.055]),
    mv('neck', 'tail', [0, 0.172, 0.075]), mv('head', 'tail', [0, 0.165, 0.13]), mv('jaw', 'head', [0, 0.16, 0.095]), mv('jaw', 'tail', [0, 0.15, 0.135]),
    ...both((sd, sx) => [
      mv(`upperArm.${sd}`, 'head', [sx * 0.025, 0.115, 0.05]), mv(`upperArm.${sd}`, 'tail', [sx * 0.025, 0.06, 0.062]), mv(`lowerArm.${sd}`, 'tail', [sx * 0.025, 0.012, 0.066]), mv(`hand.${sd}`, 'tail', [sx * 0.025, 0.004, 0.082]),
      mv(`upperLeg.${sd}`, 'head', [sx * 0.045, 0.09, -0.06]), mv(`upperLeg.${sd}`, 'tail', [sx * 0.056, 0.05, -0.015]), mv(`lowerLeg.${sd}`, 'tail', [sx * 0.056, 0.016, -0.08]), mv(`foot.${sd}`, 'tail', [sx * 0.056, 0.007, -0.015]), mv(`toes.${sd}`, 'tail', [sx * 0.056, 0.006, 0.012]),
    ]),
    mv('tail_1', 'head', [0, 0.07, -0.125]), mv('tail_1', 'tail', [0, 0.078, -0.145]),
    ...coat([...QBODY, ...limbIds(), ...tailIds(1)], brown, 'fur'),
    S('rump', { radii: [0.066, 0.062, 0.066], center: { at: 'hips.mid', offset: [0, -0.012, -0.01] }, blend: 0.025 }),
    S('belly', { radii: [0.056, 0.058, 0.058], center: { at: 'spine.mid', offset: [0, -0.008, 0] }, blend: 0.025 }),
    S('chest', { radii: [0.046, 0.052, 0.046], center: { at: 'chest.mid', offset: [0, -0.008, 0] }, blend: 0.02 }),
    { op: 'add_shape', id: 'belly_pale', kind: 'ellipsoid', mode: 'paint', center: { at: 'chest.mid', offset: [0, -0.04, 0.04] }, radii: [0.04, 0.06, 0.03], color: cream, material: 'fur' },
    S('flesh:neck', { radius: [0.036, 0.032] }),
    S('head', { radii: headR, center: { at: 'head@0.4', offset: headC } }),
    S('muzzle', { kind: 'ellipsoid', center: { at: 'jaw.tail', offset: [0, 0.004, -0.014] }, radii: [0.026, 0.02, 0.02], radius: null, from: null, to: null, color: cream, blend: 0.008 }),
    { op: 'add_shape', id: 'nose', kind: 'sphere', center: { at: 'jaw.tail', offset: [0, 0.012, 0.004] }, radius: 0.006, bone: 'head', color: pink, material: 'gloss', blend: 0.002 },
    ...eyesOn('head@0.4', headC, headR, [0.75, 0.35, 0.45], 0.009),
    // long upright ears, pink inside
    ...ears({ at: 'head@0.2', root: [0.016, 0.03, -0.012], tip: [0.042, 0.128, -0.03], width: 0.021, thick: 0.007, color: brown, inner: pink, shape: [[0, 0.55, 0.8], [0.3, 1, 1], [0.8, 0.9, 1], [1, 0.25, 0.6]], blend: 0.004 }),
    // big hind thighs and long flat feet, small front legs
    ...both((sd) => ({ op: 'add_shape', id: `thigh.${sd}`, kind: 'ellipsoid', center: `upperLeg.${sd}.mid`, radii: [0.028, 0.042, 0.05], bone: `upperLeg.${sd}`, color: brown, material: 'fur', blend: 0.015 })),
    ...limb('upperLeg', [0.025, 0.02]), ...limb('lowerLeg', [0.016, 0.014]), ...limb('foot', [0.014, 0.014]), ...limb('toes', [0.014, 0.012], { color: cream }),
    ...limb('upperArm', [0.017, 0.013]), ...limb('lowerArm', [0.012, 0.011]), ...limb('hand', [0.011, 0.011], { color: cream }),
    // the cotton tail
    S('flesh:tail_1', { radius: [0.012, 0.012] }),
    { op: 'add_shape', id: 'cotton_tail', kind: 'sphere', center: 'tail_1.tail', radius: 0.024, bone: 'tail_1', color: '#fbf8f2', material: 'fur', blend: 0.008 },
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'gesture', kind: 'hop', name: 'hop' },
  ];
  base({ rich: { feet: 'own', keep: ['flesh:upperArm.L', 'flesh:lowerArm.L', 'flesh:hand.L', 'flesh:upperLeg.L', 'flesh:lowerLeg.L', 'flesh:foot.L'] }, type: 'rabbit', aliases: ['bunny', 'hare', 'bunny_rabbit', 'cottontail'], height: 0.3,
    description: 'a brown rabbit sitting up (0.3 m with ears): long upright ears on bones, big folded hind legs with long feet, cream muzzle and chest, pink nose, white cotton tail; clips idle and hop',
    next: "make it act: gestures (ear_flick, look_around, breathe, nod, listen), e.g. {op:'gesture', kind:'ear_flick', into:'idle'}; the hop clip hops again and again ({op:'gesture', kind:'hop', height:0.15} for a bigger hop). render to see it.",
    ops, gestures: [{ op: 'gesture', kind: 'ear_flick', into: 'idle' }, { op: 'gesture', kind: 'look_around' }, { op: 'gesture', kind: 'breathe', into: 'idle' }, { op: 'gesture', kind: 'nod' }, { op: 'gesture', kind: 'listen', into: 'idle' }] });
}

// ---------- birds ----------
// fold the template's spread wings back along the sides of the body ellipsoid (centre hips.tail + C, radii rx, ry, rz);
// each wing bone carries a flat loft feather panel, so flap still opens them.
function foldWings({ C, rx, ry, rz, width, thick, color, material = 'matte', tipBack = 1.05, tipUp = 0.2, blend }) {
  const ops = [];
  for (const [sd, sx] of sides) {
    const p = (x, y, z) => ({ at: 'hips.tail', offset: r3([C[0] + sx * x, C[1] + y, C[2] + z]) });
    ops.push({ op: 'move_joint', bone: `wing_1.${sd}`, end: 'head', to: p(0.62 * rx, 0.42 * ry, 0.5 * rz) });
    ops.push({ op: 'move_joint', bone: `wing_1.${sd}`, end: 'tail', to: p(0.97 * rx, 0.28 * ry, 0.15 * rz) });
    ops.push({ op: 'move_joint', bone: `wing_2.${sd}`, end: 'tail', to: p(0.98 * rx, 0.22 * ry, -0.4 * rz) });
    ops.push({ op: 'move_joint', bone: `wing_3.${sd}`, end: 'tail', to: p(0.62 * rx, tipUp * ry, -tipBack * rz) });
    const secs = [[[0, 0.55, 1], [1, 1, 1]], [[0, 1, 1], [1, 0.92, 1]], [[0, 0.92, 1], [0.6, 0.7, 0.9], [1, 0.22, 0.6]]];
    for (let k = 1; k <= 3; k++) {
      ops.push({ op: 'remove_shape', id: `wing:wing_${k}.${sd}` });
      ops.push({ op: 'add_shape', id: `wing_${k}.${sd}`, kind: 'loft', from: `wing_${k}.${sd}.head`, to: `wing_${k}.${sd}.tail`, front: [sx, 0, 0], sections: secs[k - 1].map(([t, w, d]) => [t, width * w, thick * d]), bone: `wing_${k}.${sd}`, color, material, blend: blend ?? thick, group: `wing.${sd}` });
    }
  }
  return ops;
}
const BIRDLEGS = ['upperLeg', 'lowerLeg', 'foot'].flatMap((b) => [`flesh:${b}.L`, `flesh:${b}.R`]);
const TOES = ['toe1', 'toe2', 'toe3'].flatMap((t) => [`${t}:toes.L`, `${t}:toes.R`]);
const BGEST = [{ op: 'gesture', kind: 'footprints', into: 'walk' }, { op: 'gesture', kind: 'nod', count: 4 }, { op: 'gesture', kind: 'look_around' }, { op: 'gesture', kind: 'tail_swish', into: 'idle' }, { op: 'gesture', kind: 'breathe', into: 'idle' }];

// ---------- chicken ----------
{
  const white = '#f6f2e9', red = '#d8262b', yellow = '#f0a830';
  const C = [0, 0.012, -0.004], R = [0.088, 0.088, 0.112];
  const headC = [0, 0.002, 0], headR = [0.033, 0.036, 0.036];
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.4, neckLength: 0.9, legLength: 0.9, tailBones: 2, beakLength: 0.8 }, flesh: true },
    // a plump round body with a full breast
    S('body', { center: { at: 'hips.tail', offset: C }, radii: R, color: white, material: 'matte', blend: 0.03 }),
    S('breast', { center: { at: 'chest.mid', offset: [0, -0.012, 0.01] }, radii: [0.072, 0.078, 0.07], color: white, material: 'matte', blend: 0.03 }),
    ...['flesh:neck_1', 'flesh:neck_2'].map((id) => S(id, { radius: [0.036, 0.03], color: white, material: 'matte', blend: 0.02 })),
    S('head', { center: { at: 'head@0.35', offset: headC }, radii: headR, color: white, material: 'matte' }),
    ...eyesOn('head@0.35', headC, headR, [0.8, 0.3, 0.4], 0.008),
    S('beak', { color: yellow, material: 'plastic' }), S('jaw', { color: yellow, material: 'plastic' }),
    // the red comb (three bumps) and the wattle under the beak
    ...[[0.03, 0.022, 0.013], [0.038, 0.0, 0.015], [0.031, -0.022, 0.012]].map(([y, z, r], i) => ({ op: 'add_shape', id: `comb${i + 1}`, kind: 'sphere', center: { at: 'head@0.35', offset: [0, y, z] }, radius: r, bone: 'head', color: red, material: 'skin', blend: 0.006 })),
    ...both((sd, sx) => ({ op: 'add_shape', id: `wattle.${sd}`, kind: 'ellipsoid', center: { at: 'jaw@0.3', offset: [sx * 0.007, -0.02, -0.004] }, radii: [0.008, 0.016, 0.009], bone: 'jaw', color: red, material: 'skin', blend: 0.004 })),
    ...foldWings({ C, rx: R[0], ry: R[1], rz: R[2], width: 0.04, thick: 0.012, color: '#ece6da' }),
    // the tail sticks up at the back as a tall feather fan
    { op: 'move_joint', bone: 'tail_1', end: 'head', to: { at: 'hips.tail', offset: [0, 0.03, -0.09] } },
    { op: 'move_joint', bone: 'tail_1', end: 'tail', to: { at: 'hips.tail', offset: [0, 0.075, -0.12] } },
    { op: 'move_joint', bone: 'tail_2', end: 'tail', to: { at: 'hips.tail', offset: [0, 0.12, -0.13] } },
    S('tail_fan', { kind: 'loft', center: null, radii: null, from: 'tail_1.head', to: 'tail_2.tail', front: [1, 0, 0], sections: [[0, 0.03, 0.014], [0.6, 0.055, 0.012], [1, 0.035, 0.008]], color: white, material: 'matte', blend: 0.015, bone: null, bones: ['tail_1', 'tail_2'] }),
    // feathered drumsticks, yellow shanks and toes
    S('flesh:upperLeg.L', { radius: [0.03, 0.024], color: white, material: 'matte' }), S('flesh:upperLeg.R', { radius: [0.03, 0.024], color: white, material: 'matte' }),
    S('flesh:lowerLeg.L', { radius: [0.02, 0.01], color: white, material: 'matte' }), S('flesh:lowerLeg.R', { radius: [0.02, 0.01], color: white, material: 'matte' }),
    ...['flesh:foot.L', 'flesh:foot.R'].map((id) => S(id, { radius: 0.008, color: yellow, material: 'plastic' })),
    ...TOES.map((id) => S(id, { radius: 0.0065, color: yellow, material: 'plastic' })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'flap' },
  ];
  base({ type: 'chicken', aliases: ['hen', 'rooster', 'chook', 'cockerel', 'chick'], height: 0.4,
    description: 'a plump white farm chicken (0.4 m): round body, red comb and wattle, yellow beak and legs, wings folded on bones, upright tail fan; clips idle, walk and flap',
    next: "make it act: gestures (nod for pecking, look_around, footprints, tail_swish, breathe), e.g. {op:'gesture', kind:'nod', count:4} or {op:'gesture', kind:'footprints', into:'walk'}; recolour with edit_shape {id:'body', set:{color}}. render to see it.",
    ops, gestures: BGEST });
}

// ---------- duck ----------
{
  const white = '#f7f5ef', orange = '#f29a2e';
  const C = [0, 0.01, -0.012], R = [0.074, 0.06, 0.118];
  const headC = [0, 0.002, 0], headR = [0.032, 0.033, 0.036];
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.35, neckLength: 1.0, legLength: 0.55, tailBones: 2, beakLength: 1.2 }, flesh: true },
    // a long boat of a body on short legs
    S('body', { center: { at: 'hips.tail', offset: C }, radii: R, color: white, material: 'matte', blend: 0.03 }),
    S('breast', { center: { at: 'chest.mid', offset: [0, -0.01, 0.0] }, radii: [0.06, 0.058, 0.06], color: white, material: 'matte', blend: 0.03 }),
    ...['flesh:neck_1', 'flesh:neck_2'].map((id) => S(id, { radius: [0.03, 0.025], color: white, material: 'matte', blend: 0.02 })),
    S('head', { center: { at: 'head@0.35', offset: headC }, radii: headR, color: white, material: 'matte' }),
    ...eyesOn('head@0.35', headC, headR, [0.8, 0.35, 0.35], 0.007),
    // the flat orange bill, upper and lower
    S('beak', { kind: 'ellipsoid', center: { at: 'head.tail', offset: [0, -0.006, 0.006] }, radii: [0.021, 0.008, 0.032], radius: null, tipRadius: null, from: null, to: null, color: orange, material: 'plastic', blend: 0.008 }),
    S('jaw', { kind: 'ellipsoid', center: { at: 'jaw@0.55', offset: [0, -0.002, 0] }, radii: [0.018, 0.005, 0.026], radius: null, tipRadius: null, from: null, to: null, color: orange, material: 'plastic', blend: 0.004 }),
    ...foldWings({ C, rx: R[0], ry: R[1], rz: R[2], width: 0.03, thick: 0.01, color: '#ebe8df', tipUp: 0.35 }),
    // a short upturned tail
    { op: 'move_joint', bone: 'tail_1', end: 'head', to: { at: 'hips.tail', offset: [0, 0.015, -0.1] } },
    { op: 'move_joint', bone: 'tail_1', end: 'tail', to: { at: 'hips.tail', offset: [0, 0.035, -0.135] } },
    { op: 'move_joint', bone: 'tail_2', end: 'tail', to: { at: 'hips.tail', offset: [0, 0.06, -0.15] } },
    S('tail_fan', { kind: 'loft', center: null, radii: null, from: 'tail_1.head', to: 'tail_2.tail', front: [0, 1, 0], sections: [[0, 0.035, 0.016], [0.6, 0.03, 0.012], [1, 0.006, 0.006]], color: white, material: 'matte', blend: 0.015, bone: null, bones: ['tail_1', 'tail_2'] }),
    // short orange legs and webbed feet
    ...BIRDLEGS.map((id) => S(id, { color: orange, material: 'plastic' })),
    S('flesh:upperLeg.L', { radius: [0.022, 0.016], color: white, material: 'matte' }), S('flesh:upperLeg.R', { radius: [0.022, 0.016], color: white, material: 'matte' }),
    ...['flesh:lowerLeg.L', 'flesh:lowerLeg.R', 'flesh:foot.L', 'flesh:foot.R'].map((id) => S(id, { radius: 0.008 })),
    ...TOES.map((id) => S(id, { radius: 0.004, color: orange, material: 'plastic' })),
    ...both((sd) => ({ op: 'add_shape', id: `web.${sd}`, kind: 'ellipsoid', center: { at: `toes.${sd}.head`, offset: [0, 0.001, 0.018] }, radii: [0.022, 0.0035, 0.02], bone: `toes.${sd}`, color: orange, material: 'plastic', blend: 0.004 })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'flap' },
  ];
  base({ type: 'duck', aliases: ['duckling', 'farm_duck', 'drake', 'white_duck'], height: 0.35,
    description: 'a white farm duck (0.35 m): long boat body, flat orange bill, short orange legs with webbed feet, wings folded on bones, little upturned tail; clips idle, walk (waddle) and flap',
    next: "make it act: gestures (nod for dabbling, look_around, footprints, tail_swish, breathe), e.g. {op:'gesture', kind:'tail_swish', into:'idle'} or {op:'gesture', kind:'splash_step', into:'walk'}; recolour with edit_shape {id:'body', set:{color}}. render to see it.",
    ops, gestures: [...BGEST.slice(0, 5), { op: 'gesture', kind: 'splash_step', into: 'walk' }] });
}

// ---------- turkey ----------
{
  const brown = '#4a3122', dark = '#33231a', wingC = '#6d4a30', red = '#c8202a', blue = '#a9c3d6', leg = '#c9a2a0';
  const C = [0, 0.03, 0], R = [0.17, 0.16, 0.2];
  const headC = [0, 0.0, 0], headR = [0.038, 0.044, 0.048];
  const N = 9, fanL = 0.3, fanAt = [0, 0.12, -0.2];
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.8, neckLength: 1.1, legLength: 1.0, tailBones: 2, beakLength: 0.7 }, flesh: true },
    // a big round dark body and a deep breast
    S('body', { center: { at: 'hips.tail', offset: C }, radii: R, color: brown, material: 'matte', blend: 0.05 }),
    S('breast', { center: { at: 'chest.mid', offset: [0, -0.03, 0.03] }, radii: [0.14, 0.15, 0.13], color: dark, material: 'matte', blend: 0.05 }),
    S('flesh:neck_1', { radius: [0.05, 0.035], color: brown, material: 'matte', blend: 0.03 }),
    S('flesh:neck_2', { radius: [0.032, 0.03], color: '#c86f73', material: 'skin', blend: 0.02 }),
    // the bare blue head, the red snood over the beak and the wattle under the throat
    S('head', { center: { at: 'head@0.35', offset: headC }, radii: headR, color: blue, material: 'skin' }),
    ...eyesOn('head@0.35', headC, headR, [0.8, 0.35, 0.35], 0.01),
    S('beak', { color: '#e3c79a', material: 'bone' }), S('jaw', { color: '#e3c79a', material: 'bone' }),
    { op: 'add_shape', id: 'snood', kind: 'capsule', from: { at: 'head@0.6', offset: [0, 0.03, 0.0] }, to: { at: 'head.tail', offset: [0.004, -0.05, 0.02] }, radius: [0.011, 0.008], bone: 'head', color: red, material: 'skin', blend: 0.006 },
    { op: 'add_shape', id: 'wattle', kind: 'ellipsoid', center: { at: 'neck_2@0.8', offset: [0, -0.03, 0.025] }, radii: [0.022, 0.04, 0.022], bone: 'neck_2', color: red, material: 'skin', blend: 0.012 },
    { op: 'add_shape', id: 'beard', kind: 'cone', from: { at: 'chest.tail', offset: [0, -0.01, 0.07] }, to: { at: 'chest.tail', offset: [0, -0.12, 0.1] }, radius: 0.016, tipRadius: 0.006, bone: 'chest', color: '#1d1612', material: 'fur', blend: 0.01 },
    ...foldWings({ C, rx: R[0], ry: R[1], rz: R[2], width: 0.075, thick: 0.02, color: wingC }),
    ...both((sd, sx) => ({ op: 'add_shape', id: `wing_bar.${sd}`, kind: 'ellipsoid', mode: 'paint', center: { at: `wing_2.${sd}.mid`, offset: [sx * 0.01, 0, 0] }, radii: [0.03, 0.035, 0.1], color: '#d9cdb5', material: 'matte' })),
    // the big fanned tail: tail_1 lifts it, the feathers radiate from tail_2
    { op: 'move_joint', bone: 'tail_1', end: 'head', to: { at: 'hips.tail', offset: [0, 0.06, -0.16] } },
    { op: 'move_joint', bone: 'tail_1', end: 'tail', to: { at: 'hips.tail', offset: fanAt } },
    { op: 'move_joint', bone: 'tail_2', end: 'tail', to: { at: 'hips.tail', offset: [0, 0.3, -0.24] } },
    { op: 'remove_shape', id: 'tail_fan' },
    ...Array.from({ length: N }, (_, i) => {
      const a = ((i / (N - 1)) * 2 - 1) * 82 * Math.PI / 180, tip = r3([fanAt[0] + Math.sin(a) * fanL, fanAt[1] + Math.cos(a) * fanL, fanAt[2] - 0.06 * Math.cos(a)]);
      return [
        { op: 'add_shape', id: `fan${i + 1}`, kind: 'loft', from: { at: 'hips.tail', offset: fanAt }, to: { at: 'hips.tail', offset: tip }, front: [0, 0.2, -1], sections: [[0, 0.02, 0.014], [0.45, 0.055, 0.015], [0.9, 0.05, 0.014], [1, 0.03, 0.012]], bone: 'tail_2', color: i % 2 ? '#6b4528' : '#53361f', material: 'matte', blend: 0.01, group: 'fan' },
        { op: 'add_shape', id: `fan_tip${i + 1}`, kind: 'sphere', mode: 'paint', center: { at: 'hips.tail', offset: tip }, radius: 0.045, color: '#e9dcc0', material: 'matte', group: 'fan' },
      ];
    }).flat(),
    // sturdy pinkish legs
    ...BIRDLEGS.map((id) => S(id, { color: leg, material: 'skin' })),
    S('flesh:upperLeg.L', { radius: [0.05, 0.04], color: brown, material: 'matte' }), S('flesh:upperLeg.R', { radius: [0.05, 0.04], color: brown, material: 'matte' }),
    S('flesh:lowerLeg.L', { radius: [0.03, 0.018] }), S('flesh:lowerLeg.R', { radius: [0.03, 0.018] }),
    ...['flesh:foot.L', 'flesh:foot.R'].map((id) => S(id, { radius: 0.014 })),
    ...TOES.map((id) => S(id, { radius: 0.011, color: leg, material: 'skin' })),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'procedural_clip', kind: 'flap' },
  ];
  base({ type: 'turkey', aliases: ['tom_turkey', 'gobbler', 'wild_turkey', 'turkey_hen'], height: 0.8,
    description: 'a farm turkey (0.8 m): big round dark body, a fanned tail of banded feathers, bare blue head with a red snood and wattle, chest beard, wings folded on bones, pink legs; clips idle, walk and flap',
    next: "make it act: gestures (tail_swish to rattle the fan, nod for gobbling, look_around, footprints, breathe), e.g. {op:'gesture', kind:'tail_swish', into:'idle'} or {op:'gesture', kind:'footprints', into:'walk'}; recolour the fan with edit_shape {id:'fan1', set:{color}}. render to see it.",
    ops, gestures: BGEST });
}

await run();
