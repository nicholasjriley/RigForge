// Shipped bases: characters (all on the humanoid template so the acting gestures land).
// Each is written on the plain template in chunky toy proportions (big head, thick limbs), recoloured, and given costume
// shapes and props; `rich:` on a base then moves it onto the shaped starter body (face, fingered hands, shoes: rich.mjs).
// Hats ride a 'hat' / 'crown' / 'helmet' bone under the head (tip_hat finds them), held props ride
// their own bone above the fist (staff, broom, sceptre, spoon: effects find them; the hand's skin stays on the hand).
// node characters.mjs [--write] [--only=wizard,witch]
import { base, run } from './lib.mjs';
import { Forge } from '../../core/forge.js';

// ---- helpers -------------------------------------------------------------------------------------------------
const TOY = { height: 1.7, headSize: 1.85, legLength: 0.8, armLength: 1, shoulderWidth: 1.05, hipWidth: 1.05 };
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const LIMBS = ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'];
const sides = (b) => [`flesh:${b}.L`, `flesh:${b}.R`];
// recolour template shapes: paint({ chest: [color, material], upperArm: [...] (both sides), neck: [...] })
function paint(map) {
  const ops = [];
  for (const [k, [color, material]] of Object.entries(map)) {
    const ids = LIMBS.includes(k) ? sides(k) : k === 'neck' ? ['flesh:neck'] : [k];
    for (const id of ids) ops.push({ op: 'edit_shape', id, set: { color, material } });
  }
  return ops;
}
// the template plus chunky toy proportions: thicker torso and limbs, mitten hands, big feet. The radii are read off
// the template at generation time and written out as plain edit_shape ops (the base stays a plain op list).
const CHUNK = { chest: 1.45, belly: 1.5, pelvis: 1.35, 'flesh:neck': 1.5, shoulder: 1.5, upperArm: 1.6, lowerArm: 1.7, hand: 1.8, upperLeg: 1.35, lowerLeg: 1.5, foot: 1.5, toes: 1.5, head: 1, eye: 1.3 };
function skel(params = {}, chunk = {}) {
  const op = { op: 'new_skeleton', template: 'humanoid', flesh: true, params: { ...TOY, ...params } };
  const fg = new Forge('tmp_chunk', { ops: [op] });
  const k = { ...CHUNK, ...chunk }, out = [op];
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  for (const s of fg.state.shapes) {
    const key = s.id.replace(/^flesh:/, '').replace(/\.[LR]$/, '');
    const f = k[key] ?? k[s.id];
    if (!f || f === 1 || s.id.endsWith('.R')) continue;
    const set = s.radii ? { radii: s.radii.map((v) => r5(v * f)) } : { radius: Array.isArray(s.radius) ? s.radius.map((v) => r5(v * f)) : r5(s.radius * f) };
    out.push({ op: 'edit_shape', id: s.id, set, ...(s.id.endsWith('.L') ? { mirror: true } : {}) });
  }
  return out;
}
// a point on the template head's front surface: x across, t = fraction up the head bone, sink = how far inside
function headPoint(params, x, t, sink = 0.003) {
  const fg = new Forge('tmp_head', { ops: skel(params) });
  const hb = fg.state.bones.find((b) => b.name === 'head'), hs = fg.state.shapes.find((q) => q.id === 'head');
  const c = hb.head.map((v, i) => v + (hb.tail[i] - v) * 0.45), y = hb.head[1] + (hb.tail[1] - hb.head[1]) * t;
  const [rx, ry, rz] = hs.radii, dy = y - c[1];
  const z = c[2] + rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (dy / ry) ** 2)) - sink;
  return [r4(x), r4(y), r4(z)];
}
const clips = (walk = 1) => [{ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'walk', ...(walk !== 1 ? { amount: walk } : {}) }];
// add_shape shorthand
const S = (id, kind, o) => ({ op: 'add_shape', id, kind, ...o });
// a pole held upright in the right hand, on its own bone (it starts above the fist, so the hand's skin stays on
// the hand and only the rigid prop rides it). down = how far the pole reaches below the fist, up = above it.
function heldPole(name, { down = 0.78, up = 0.55, color = '#6b4a2b', material = 'wood', radius = 0.022 } = {}) {
  return [
    { op: 'add_bone', name, parent: 'hand.R', head: { at: 'hand.R.mid', offset: [0, 0.14, 0] }, tail: { at: 'hand.R.mid', offset: [0, up, 0] } },
    { op: 'add_solid', name: `${name}_shaft`, kind: 'cylinder', from: { at: 'hand.R.mid', offset: [0, -down, 0] }, to: `${name}.tail`, radius, segments: 8, color, material, bone: name },
  ];
}
// a long robe / dress from the waist flaring to above the ankles, on the hips only (a separate cloth mesh: the
// legs walk inside it; skinning it to the legs tore it between them)
function robe(color, { hem = 0.1, top = [0.16, 0.12], mid = [0.22, 0.16], bottom = [0.26, 0.2], folds = 0.06, trim, trimMat = 'gold', id = 'robe' } = {}) {
  const ops = [S(id, 'loft', { from: 'hips.tail', to: { at: 'lowerLeg.L.tail', offset: [-0.143, hem, 0] }, sections: [[0, ...top], [0.5, ...mid], [1, ...bottom]], folds: { count: 7, depth: folds, from: 0.4, to: 1 }, bone: 'hips', group: id, color, material: 'cloth', blend: 0.03 })];
  if (trim) ops.push(S(`${id}_hem`, 'torus', { center: { at: 'lowerLeg.L.tail', offset: [-0.143, hem + 0.012, 0] }, radius: bottom[0] - 0.015, thickness: 0.02, bone: 'hips', group: id, color: trim, material: trimMat, blend: 0.01 }));
  return ops;
}
const hatBone = (name = 'hat', up = 0.3) => ({ op: 'add_bone', name, parent: 'head', head: 'head@0.72', tail: { at: 'head.tail', offset: [0, up, 0] } });
const noEyes = () => [{ op: 'remove_shape', id: 'eye.L', mirror: true }];
const gest = (kind, o = {}) => ({ op: 'gesture', kind, ...o });

// ---- wizard --------------------------------------------------------------------------------------------------
{
  const blue = '#3b3f9e', trim = '#e2b43a', beard = '#ecebe6', wood = '#6b4a2b';
  base({
    rich: { drop: ['nose', 'brows', 'mouth'], hair: '#ecebe6', grip: ['R'], keep: ['pelvis', 'flesh:upperLeg.L'] }, type: 'wizard', aliases: ['sorcerer', 'mage', 'warlock', 'magician'], height: 1.7,
    description: 'a toy-like wizard (1.7 m): long blue robe with gold trim, tall pointed hat (bone hat), big white beard, a wooden staff with a glowing orb in the right hand (bone staff); clips idle and walk',
    next: "make it act: gestures (sparkle at the staff, point, wave, cheer, think, tip_hat), e.g. {op:'gesture', kind:'sparkle', at:'staff.tail', into:'idle'} or {op:'gesture', kind:'wave', side:'L', into:'walk'}; recolour the robe with edit_shape {id:'robe', set:{color}}. render to see it.",
    ops: [
      ...skel(),
      ...paint({ chest: [blue, 'cloth'], belly: [blue, 'cloth'], pelvis: [blue, 'cloth'], shoulder: [blue, 'cloth'], upperArm: [blue, 'cloth'], lowerArm: [blue, 'cloth'], upperLeg: [blue, 'cloth'], lowerLeg: ['#4a2f1c', 'leather'], foot: ['#4a2f1c', 'leather'], toes: ['#4a2f1c', 'leather'] }),
      ...robe(blue, { trim }),
      S('sleeve.L', 'cone', { from: 'lowerArm.L@0.2', to: 'lowerArm.L.tail', radius: 0.055, tipRadius: 0.085, bone: 'lowerArm.L', color: blue, material: 'cloth', blend: 0.015, mirror: true }),
      S('belt', 'torus', { center: 'hips.tail', radius: 0.17, thickness: 0.022, bone: 'hips', color: trim, material: 'gold', blend: 0.005 }),
      // a big tapering beard from the chin down over the chest, a moustache, bushy brows, a round nose
      S('beard', 'cone', { from: { at: 'head@0.2', offset: [0, 0, 0.12] }, to: { at: 'chest@0.25', offset: [0, 0, 0.2] }, radius: 0.12, tipRadius: 0.025, bone: 'head', color: beard, material: 'fur', blend: 0.04 }),
      S('moustache.L', 'ellipsoid', { center: { at: 'head@0.33', offset: [0.05, 0, 0.16] }, radii: [0.06, 0.024, 0.03], rotation: [0, 0, -20], bone: 'head', color: beard, material: 'fur', blend: 0.01, mirror: true }),
      S('brow.L', 'ellipsoid', { center: { at: 'head@0.6', offset: [0.06, 0, 0.145] }, radii: [0.042, 0.015, 0.022], bone: 'head', color: beard, material: 'fur', blend: 0.005, mirror: true }),
      S('nose', 'sphere', { center: { at: 'head@0.43', offset: [0, 0, 0.175] }, radius: 0.032, bone: 'head', color: '#e8b496', material: 'skin', blend: 0.01 }),
      // the hat: a wide brim and a tall cone bent back
      hatBone('hat', 0.4),
      S('hat_brim', 'cylinder', { from: 'head@0.72', to: { at: 'head@0.72', offset: [0, 0.022, 0] }, radius: 0.3, rounding: 0.009, bone: 'hat', group: 'hat', color: blue, material: 'cloth', blend: 0.01 }),
      S('hat_cone', 'cone', { from: { at: 'head@0.72', offset: [0, 0.01, 0] }, to: { at: 'head.tail', offset: [0, 0.42, -0.12] }, radius: 0.17, tipRadius: 0.015, bone: 'hat', group: 'hat', color: blue, material: 'cloth', blend: 0.012 }),
      S('hat_band', 'torus', { center: { at: 'head@0.72', offset: [0, 0.045, -0.005] }, radius: 0.158, thickness: 0.022, bone: 'hat', group: 'hat', color: trim, material: 'gold', blend: 0.005 }),
      // the staff, a knob and a glowing orb on top
      ...heldPole('staff', { down: 0.78, up: 0.6, color: wood, radius: 0.024 }),
      { op: 'add_solid', name: 'staff_knob', kind: 'sphere', center: 'staff.tail', radius: 0.05, segments: 10, color: wood, material: 'wood', bone: 'staff' },
      { op: 'add_solid', name: 'staff_orb', kind: 'sphere', center: { at: 'staff.tail', offset: [0, 0.075, 0] }, radius: 0.06, segments: 12, color: '#7fd6ff', material: 'glow', emissive: 'self', glow: 1.5, bone: 'staff' },
      ...clips(0.6),
    ],
    gestures: [gest('sparkle', { at: 'staff.tail', into: 'idle' }), gest('point'), gest('wave', { side: 'L', into: 'walk' }), gest('cheer'), gest('think'), gest('tip_hat', { side: 'L' })],
  });
}

// ---- witch ---------------------------------------------------------------------------------------------------
{
  const black = '#26222e', dress = '#3b2a52', purple = '#6a3d9a', green = '#93c26e', hair = '#2b2b2b', straw = '#d9b45a', wood = '#5c3d22';
  base({
    rich: { drop: ['nose', 'chin', 'hair'], brow: '#2b2b2b', lips: '#557a3c', grip: ['R'], keep: ['pelvis', 'flesh:upperLeg.L'] }, type: 'witch', aliases: ['hag', 'sorceress', 'crone'], height: 1.7,
    description: 'a toy-like witch (1.7 m): green skin, long pointy nose, black dress with a ragged hem, tall crooked black hat with a purple band (bone hat), long black hair, a broom held bristles-down in the right hand (bone broom); clips idle and walk',
    next: "make it act: gestures (cackle, hand_rub, point, wave, fist_shake, tip_hat), e.g. {op:'gesture', kind:'cackle'} or {op:'gesture', kind:'wave', side:'L', into:'walk'}; recolour the dress with edit_shape {id:'dress', set:{color}}. render to see it.",
    ops: [
      ...skel({}, { chest: 1.3, belly: 1.3, upperArm: 1.4, lowerArm: 1.4 }),
      ...paint({ head: [green, 'skin'], neck: [green, 'skin'], hand: [green, 'skin'], chest: [dress, 'cloth'], belly: [dress, 'cloth'], pelvis: [dress, 'cloth'], shoulder: [dress, 'cloth'], upperArm: [dress, 'cloth'], lowerArm: [dress, 'cloth'], upperLeg: [dress, 'cloth'], lowerLeg: ['#2a2230', 'cloth'], foot: [black, 'leather'], toes: [black, 'leather'] }),
      ...robe(dress, { id: 'dress', folds: 0.14, bottom: [0.27, 0.21] }),
      S('sleeve.L', 'cone', { from: 'lowerArm.L@0.25', to: 'lowerArm.L.tail', radius: 0.05, tipRadius: 0.09, bone: 'lowerArm.L', color: dress, material: 'cloth', blend: 0.015, mirror: true }),
      S('belt', 'torus', { center: 'hips.tail', radius: 0.165, thickness: 0.02, bone: 'hips', color: purple, material: 'cloth', blend: 0.005 }),
      // face: a long pointy nose with a wart, a pointed chin
      S('nose', 'cone', { from: { at: 'head@0.45', offset: [0, 0, 0.15] }, to: { at: 'head@0.36', offset: [0, 0, 0.29] }, radius: 0.035, tipRadius: 0.01, bone: 'head', color: green, material: 'skin', blend: 0.015 }),
      S('wart', 'sphere', { center: { at: 'head@0.42', offset: [0.018, 0, 0.22] }, radius: 0.016, bone: 'head', group: 'warts', color: '#6f9a4c', material: 'skin', blend: 0.004 }),
      S('chin', 'cone', { from: { at: 'head@0.2', offset: [0, 0, 0.1] }, to: { at: 'head@0.06', offset: [0, 0, 0.17] }, radius: 0.06, tipRadius: 0.015, bone: 'head', color: green, material: 'skin', blend: 0.03 }),
      // long black hair falling down the back
      S('hair', 'ellipsoid', { center: { at: 'head@0.5', offset: [0, 0.01, -0.035] }, radii: [0.165, 0.2, 0.165], bone: 'head', group: 'hair', color: hair, material: 'fur', blend: 0.03 }),
      S('hair_back', 'loft', { from: { at: 'head@0.45', offset: [0, 0, -0.08] }, to: { at: 'chest@0.35', offset: [0, 0, -0.17] }, sections: [[0, 0.16, 0.1], [0.6, 0.17, 0.06], [1, 0.12, 0.03]], folds: { count: 6, depth: 0.12, from: 0.3, to: 1 }, bone: 'head', group: 'hair', color: hair, material: 'fur', blend: 0.03 }),
      // the hat: a wide brim, a tall cone with a crooked bent tip, a purple band with a gold buckle
      hatBone('hat', 0.4),
      S('hat_brim', 'cylinder', { from: 'head@0.72', to: { at: 'head@0.72', offset: [0, 0.022, 0] }, radius: 0.32, rounding: 0.009, bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.01 }),
      S('hat_cone', 'cone', { from: { at: 'head@0.72', offset: [0, 0.01, 0] }, to: { at: 'head.tail', offset: [0, 0.34, -0.06] }, radius: 0.165, tipRadius: 0.04, bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.012 }),
      S('hat_tip', 'cone', { from: { at: 'head.tail', offset: [0, 0.32, -0.055] }, to: { at: 'head.tail', offset: [0.03, 0.31, -0.27] }, radius: 0.044, tipRadius: 0.01, bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.03 }),
      S('hat_band', 'torus', { center: { at: 'head@0.72', offset: [0, 0.05, -0.003] }, radius: 0.153, thickness: 0.026, bone: 'hat', group: 'hat', color: purple, material: 'cloth', blend: 0.005 }),
      S('hat_buckle', 'box', { center: { at: 'head@0.72', offset: [0, 0.05, 0.175] }, size: [0.06, 0.05, 0.02], rounding: 0.006, bone: 'hat', group: 'hat', color: '#e2b43a', material: 'gold', blend: 0.004 }),
      // the broom: a long handle and a bundle of straw at the bottom
      ...heldPole('broom', { down: 0.6, up: 0.62, color: wood, radius: 0.02 }),
      { op: 'add_solid', name: 'broom_bristles', kind: 'cone', from: { at: 'hand.R.mid', offset: [0, -0.56, 0] }, to: { at: 'hand.R.mid', offset: [0, -0.79, 0] }, radius: 0.04, tipRadius: 0.14, segments: 10, color: straw, material: 'matte', bone: 'broom' },
      { op: 'add_solid', name: 'broom_tie', kind: 'cylinder', from: { at: 'hand.R.mid', offset: [0, -0.55, 0] }, to: { at: 'hand.R.mid', offset: [0, -0.59, 0] }, radius: 0.046, segments: 10, color: purple, material: 'cloth', bone: 'broom' },
      ...clips(0.7),
    ],
    gestures: [gest('cackle'), gest('hand_rub'), gest('point'), gest('wave', { side: 'L', into: 'walk' }), gest('fist_shake', { side: 'L' }), gest('tip_hat', { side: 'L' })],
  });
}

// ---- skeleton ------------------------------------------------------------------------------------------------
{
  const bone = '#efe8d6', dark = '#1d1a1a';
  const B = { color: bone, material: 'bone' };
  const ribs = [];
  [[0.88, 0.13], [0.7, 0.15], [0.52, 0.155], [0.34, 0.145], [0.16, 0.125]].forEach(([t, r], i) =>
    ribs.push(S(`rib${i + 1}`, 'torus', { center: { at: `chest@${t}`, offset: [0, 0, r - 0.05] }, radius: r, thickness: 0.019, bone: 'chest', ...B, blend: 0.012 })));
  base({
    rich: { face: false, keep: ['flesh:neck', 'flesh:shoulder.L', 'flesh:upperArm.L', 'flesh:lowerArm.L', 'flesh:upperLeg.L', 'flesh:lowerLeg.L', 'flesh:foot.L', 'flesh:toes.L', 'pelvis'] }, type: 'skeleton', aliases: ['skelly', 'bones', 'skeletal_warrior'], height: 1.7,
    description: 'a toy-like walking skeleton (1.7 m): big skull with dark eye holes, nose hole and teeth, open ribcage on a spine column, thin bone-white limbs with knobbly joints; clips idle, walk and rattle (a twitchy bone-rattling idle)',
    next: "make it act: gestures (victory_jig, cackle, wave, point, shiver, head_shake), e.g. {op:'gesture', kind:'victory_jig'} or {op:'gesture', kind:'wave', into:'walk'}. render to see it.",
    ops: [
      ...skel({}, { chest: 1, belly: 1, pelvis: 1, 'flesh:neck': 0.65, shoulder: 0.55, upperArm: 0.55, lowerArm: 0.6, hand: 1.15, upperLeg: 0.55, lowerLeg: 0.6, foot: 1.1, toes: 1.1 }),
      ...paint({ head: [bone, 'bone'], neck: [bone, 'bone'], shoulder: [bone, 'bone'], upperArm: [bone, 'bone'], lowerArm: [bone, 'bone'], hand: [bone, 'bone'], upperLeg: [bone, 'bone'], lowerLeg: [bone, 'bone'], foot: [bone, 'bone'], toes: [bone, 'bone'] }),
      ...noEyes(),
      { op: 'edit_shape', id: 'head', set: { radii: [0.16, 0.175, 0.17] } },
      // the torso: no flesh, a spine column, an open ribcage with a breastbone, a flat pelvis
      { op: 'remove_shape', id: 'chest' }, { op: 'remove_shape', id: 'belly' },
      S('spine_col', 'capsule', { from: 'hips.tail', to: 'neck.head', radius: [0.035, 0.03], bones: ['hips', 'spine', 'chest'], ...B, blend: 0.02 }),
      ...ribs,
      S('sternum', 'capsule', { from: { at: 'chest@0.9', offset: [0, 0, 0.21] }, to: { at: 'chest@0.3', offset: [0, 0, 0.24] }, radius: 0.024, bone: 'chest', ...B, blend: 0.015 }),
      S('collarbone.L', 'capsule', { from: { at: 'chest@0.88', offset: [0.03, 0, 0.1] }, to: 'shoulder.L.tail', radius: 0.02, bone: 'chest', ...B, blend: 0.015, mirror: true }),
      { op: 'edit_shape', id: 'pelvis', set: { radii: [0.15, 0.075, 0.09], ...B } },
      // knobbly joints
      S('elbow.L', 'sphere', { center: 'lowerArm.L.head', radius: 0.034, bone: 'upperArm.L', ...B, blend: 0.015, mirror: true }),
      S('knee.L', 'sphere', { center: 'lowerLeg.L.head', radius: 0.042, bone: 'upperLeg.L', ...B, blend: 0.015, mirror: true }),
      // the skull: a jaw, dark eye holes, a nose hole, a row of teeth
      S('jaw', 'ellipsoid', { center: { at: 'head@0.2', offset: [0, 0, 0.06] }, radii: [0.11, 0.07, 0.11], bone: 'head', ...B, blend: 0.03 }),
      S('cheek.L', 'sphere', { center: { at: 'head@0.4', offset: [0.085, 0, 0.11] }, radius: 0.05, bone: 'head', ...B, blend: 0.03, mirror: true }),
      S('socket.L', 'sphere', { center: { at: 'head@0.52', offset: [0.062, 0, 0.165] }, radius: 0.05, bone: 'head', mode: 'subtract', color: dark, blend: 0.012, mirror: true }),
      S('socket_dark.L', 'sphere', { center: { at: 'head@0.52', offset: [0.062, 0, 0.15] }, radius: 0.06, bone: 'head', mode: 'paint', color: dark, material: 'matte', mirror: true }),
      S('nose_hole', 'ellipsoid', { center: { at: 'head@0.37', offset: [0, 0, 0.175] }, radii: [0.022, 0.03, 0.03], bone: 'head', mode: 'paint', color: dark, material: 'matte' }),
      S('mouth', 'box', { center: { at: 'head@0.23', offset: [0, 0, 0.16] }, size: [0.13, 0.05, 0.08], bone: 'head', mode: 'paint', color: dark, material: 'matte' }),
      ...[-0.048, -0.024, 0, 0.024, 0.048].map((x, i) => S(`tooth${i + 1}`, 'box', { center: { at: 'head@0.23', offset: [x, 0, 0.168 - Math.abs(x) * 0.5] }, size: [0.02, 0.036, 0.02], rounding: 0.004, bone: 'head', group: 'teeth', ...B })),
      ...clips(),
      gest('twitch', { base: 'idle', name: 'rattle' }),
    ],
    gestures: [gest('victory_jig'), gest('cackle'), gest('wave', { into: 'walk' }), gest('point'), gest('shiver', { into: 'idle' }), gest('head_shake')],
  });
}

// ---- pirate --------------------------------------------------------------------------------------------------
{
  const red = '#a3262a', black = '#1f1f24', cream = '#efe6cf', gold = '#e2b43a', wood = '#7a5230', steel = '#b9c0c8', beard = '#2a1d15';
  // the hook: a J of steel cylinders in the plane of the hand (rigid on hand.L)
  const W = [0.609, 0.844, 0], u = [0.819, -0.574, 0], v = [0.574, 0.819, 0];
  const P = (a, b) => W.map((w, i) => Math.round((w + u[i] * a + v[i] * b) * 1e4) / 1e4);
  const hookPts = [P(0.02, 0), P(0.11, 0), ...[-60, -20, 20, 60, 100, 140].map((d) => P(0.11 + 0.07 * Math.cos((d * Math.PI) / 180), 0.07 + 0.07 * Math.sin((d * Math.PI) / 180)))];
  const hookR = (i) => (i < 1 ? 0.018 : Math.max(0.008, 0.017 - i * 0.0013));
  const hook = hookPts.slice(1).flatMap((p, i) => [
    { op: 'add_solid', name: `hook${i + 1}`, kind: 'cylinder', from: hookPts[i], to: p, radius: hookR(i), tipRadius: hookR(i + 1), segments: 10, color: steel, material: 'steel', bone: 'hand.L' },
    { op: 'add_solid', name: `hook_joint${i + 1}`, kind: 'sphere', center: p, radius: hookR(i + 1), segments: 8, color: steel, material: 'steel', bone: 'hand.L' }]);
  base({
    rich: { drop: ['nose', 'mouth', 'eye.R', 'iris.R', 'brow.R'], hair: '#2a1d15' }, type: 'pirate', aliases: ['buccaneer', 'corsair', 'pirate_captain'], height: 1.7,
    description: 'a toy-like pirate captain (1.7 m): black hat with a skull badge (bone hat), eye patch, black beard, red long coat with gold buttons, a steel hook for a left hand and a wooden peg leg on the right; clips idle and walk',
    next: "make it act: gestures (point, laugh, fist_shake, wave with the hook, salute, tip_hat), e.g. {op:'gesture', kind:'laugh'} or {op:'gesture', kind:'wave', side:'L', into:'walk'}; recolour the coat with edit_shape {id:'coat_tail', set:{color}} and the same for chest and belly. render to see it.",
    ops: [
      ...skel(),
      ...paint({ chest: [red, 'cloth'], belly: [red, 'cloth'], pelvis: [black, 'cloth'], shoulder: [red, 'cloth'], upperArm: [red, 'cloth'], lowerArm: [red, 'cloth'], upperLeg: ['#3a3340', 'cloth'], lowerLeg: [black, 'leather'], foot: [black, 'leather'], toes: [black, 'leather'] }),
      // shirt front, buttons, belt and buckle, coat tails to above the knee
      S('shirt', 'ellipsoid', { center: { at: 'chest@0.6', offset: [0, 0, 0.11] }, radii: [0.07, 0.12, 0.04], bone: 'chest', mode: 'paint', color: cream, material: 'cloth' }),
      ...[0.15, 0.45, 0.75].map((t, i) => S(`button${i + 1}.L`, 'sphere', { center: { at: `chest@${t}`, offset: [0.085, 0, 0.125 + (0.75 - t) * 0.02] }, radius: 0.02, bone: 'chest', group: 'buttons', color: gold, material: 'gold', blend: 0.004, mirror: true })),
      S('coat_tail', 'loft', { from: { at: 'hips.tail', offset: [0, 0, -0.01] }, to: { at: 'upperLeg.L@0.85', offset: [-0.151, 0, -0.01] }, sections: [[0, 0.19, 0.145], [1, 0.25, 0.19]], folds: { count: 5, depth: 0.05, from: 0.3, to: 1 }, bone: 'hips', group: 'coat', color: red, material: 'cloth', blend: 0.02 }),
      { op: 'add_shape', id: 'coat_opening', kind: 'box', center: { at: 'hips.tail', offset: [0, -0.28, 0.2] }, size: [0.22, 0.5, 0.26], bone: 'hips', group: 'coat', mode: 'subtract', blend: 0.02 },
      S('belt', 'torus', { center: 'hips.tail', radius: 0.185, thickness: 0.024, bone: 'hips', color: black, material: 'leather', blend: 0.005 }),
      S('buckle', 'box', { center: { at: 'hips.tail', offset: [0, 0, 0.205] }, size: [0.07, 0.055, 0.02], rounding: 0.006, bone: 'hips', color: gold, material: 'gold', blend: 0.004 }),
      S('cuff.L', 'cylinder', { from: 'lowerArm.L@0.72', to: 'lowerArm.L@0.98', radius: 0.058, rounding: 0.01, bone: 'lowerArm.L', color: gold, material: 'gold', blend: 0.01, mirror: true }),
      // the hook replaces the left hand
      { op: 'remove_shape', id: 'flesh:hand.L' },
      S('hook_mount', 'capsule', { from: 'hand.L.head', to: 'hand.L@0.55', radius: [0.04, 0.026], bone: 'hand.L', color: '#8d949c', material: 'steel', blend: 0.012 }),
      ...hook,
      // the peg leg replaces the right shin and foot
      { op: 'remove_shape', id: 'flesh:foot.R' }, { op: 'remove_shape', id: 'flesh:toes.R' },
      { op: 'edit_shape', id: 'flesh:lowerLeg.R', set: { radius: [0.045, 0.028], color: wood, material: 'wood' } },
      S('peg_tip', 'capsule', { from: 'lowerLeg.R@0.7', to: { at: 'lowerLeg.R.tail', offset: [0, -0.045, 0] }, radius: 0.028, bone: 'lowerLeg.R', color: wood, material: 'wood', blend: 0.01 }),
      S('peg_cup', 'ellipsoid', { center: 'lowerLeg.R@0.08', radii: [0.075, 0.06, 0.075], bone: 'lowerLeg.R', color: '#3a3340', material: 'cloth', blend: 0.02 }),
      S('boot_top.L', 'cylinder', { from: 'lowerLeg.L@0.05', to: 'lowerLeg.L@0.2', radius: 0.08, rounding: 0.01, bone: 'lowerLeg.L', color: black, material: 'leather', blend: 0.01 }),
      // face: black beard and moustache, a red nose, the eye patch with its strap
      S('beard', 'ellipsoid', { center: { at: 'head@0.17', offset: [0, 0, 0.1] }, radii: [0.12, 0.09, 0.09], bone: 'head', color: beard, material: 'fur', blend: 0.035 }),
      S('moustache.L', 'ellipsoid', { center: { at: 'head@0.33', offset: [0.05, 0, 0.16] }, radii: [0.06, 0.022, 0.03], rotation: [0, 0, 15], bone: 'head', color: beard, material: 'fur', blend: 0.01, mirror: true }),
      S('nose', 'sphere', { center: { at: 'head@0.43', offset: [0, 0, 0.172] }, radius: 0.03, bone: 'head', color: '#e0a084', material: 'skin', blend: 0.01 }),
      S('patch', 'ellipsoid', { center: { at: 'head@0.5', offset: [-0.058, 0.003, 0.148] }, radii: [0.045, 0.04, 0.02], bone: 'head', group: 'eyes', color: black, material: 'leather', blend: 0.004 }),
      S('strap', 'torus', { center: { at: 'head@0.53', offset: [0, 0, 0.012] }, radius: 0.165, thickness: 0.013, rotation: [0, 0, -18], bone: 'head', mode: 'paint', color: black, material: 'leather' }),
      // the hat: a black crown and a tall bicorne brim across it with a skull badge
      hatBone('hat', 0.1),
      S('hat_crown', 'ellipsoid', { center: { at: 'head@0.78', offset: [0, 0.02, 0.017] }, radii: [0.165, 0.11, 0.165], bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.01 }),
      S('hat_brim', 'cylinder', { from: { at: 'head@0.72', offset: [0, 0, 0.017] }, to: { at: 'head@0.72', offset: [0, 0.025, 0.017] }, radius: 0.27, rounding: 0.01, bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.01 }),
      // three flaps turned up: at the back and the two front sides, so the corners point front, left-back, right-back
      ...[180, 60, -60].map((a, i) => S(`hat_flap${i + 1}`, 'ellipsoid', { center: { at: 'head@0.72', offset: [r4(Math.sin((a * Math.PI) / 180) * 0.215), 0.075, r4(0.017 + Math.cos((a * Math.PI) / 180) * 0.215)] }, radii: [0.21, 0.085, 0.024], rotation: [0, a, 0], bone: 'hat', group: 'hat', color: black, material: 'cloth', blend: 0.02 })),
      ...[180, 60, -60].map((a, i) => S(`hat_trim${i + 1}`, 'ellipsoid', { center: { at: 'head@0.72', offset: [r4(Math.sin((a * Math.PI) / 180) * 0.215), 0.158, r4(0.017 + Math.cos((a * Math.PI) / 180) * 0.215)] }, radii: [0.23, 0.028, 0.05], rotation: [0, a, 0], bone: 'hat', group: 'hat', mode: 'paint', color: gold, material: 'gold' })),
      S('skull_badge', 'sphere', { center: { at: 'head@0.72', offset: [0, 0.09, 0.13] }, radius: 0.032, bone: 'hat', group: 'hat', color: '#f2f0ea', material: 'bone', blend: 0.004 }),
      ...clips(0.8),
    ],
    gestures: [gest('point'), gest('laugh'), gest('fist_shake'), gest('wave', { side: 'L', into: 'walk' }), gest('salute'), gest('tip_hat')],
  });
}

// ---- viking --------------------------------------------------------------------------------------------------
{
  const tunic = '#3f6b3a', fur = '#7a5a3c', steel = '#9aa1ab', horn = '#efe3c4', ginger = '#d9792b', leather = '#5a3a22', wood = '#8a5a30', red = '#b3202a';
  const shieldAt = (x) => ({ at: 'lowerArm.L.mid', offset: [x, 0.0, 0] });
  base({
    rich: { drop: ['nose', 'mouth'], hair: '#d9792b' }, type: 'viking', aliases: ['norseman', 'viking_warrior', 'norse_warrior'], height: 1.7,
    description: 'a toy-like viking (1.7 m): steel helmet with two big horns and a nose guard (bone helmet), bushy ginger beard with braids, fur mantle, green tunic, bare forearms with leather bracers, a round painted shield on the left arm (bone shield); clips idle and walk',
    next: "make it act: gestures (cheer, fist_pump, fist_shake, stomp, laugh, point), e.g. {op:'gesture', kind:'cheer'} or {op:'gesture', kind:'stomp'}; recolour the tunic with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops: [
      ...skel({ shoulderWidth: 1.15 }, { chest: 1.6, belly: 1.6, upperArm: 1.75, lowerArm: 1.8, hand: 1.9 }),
      ...paint({ chest: [tunic, 'cloth'], belly: [tunic, 'cloth'], pelvis: [leather, 'leather'], shoulder: [tunic, 'cloth'], upperArm: [tunic, 'cloth'], upperLeg: ['#6b4f33', 'cloth'], lowerLeg: [fur, 'fur'], foot: [leather, 'leather'], toes: [leather, 'leather'] }),
      S('mantle', 'torus', { center: { at: 'chest@0.88', offset: [0, 0, -0.01] }, radius: 0.19, thickness: 0.07, bone: 'chest', color: fur, material: 'fur', blend: 0.03, displace: { amp: 0.012, seed: 3 } }),
      S('belt', 'torus', { center: 'hips.tail', radius: 0.2, thickness: 0.026, bone: 'hips', color: leather, material: 'leather', blend: 0.005 }),
      S('tunic_hem', 'loft', { from: { at: 'hips.tail', offset: [0, 0.02, 0] }, to: { at: 'upperLeg.L@0.4', offset: [-0.155, 0, 0] }, sections: [[0, 0.2, 0.16], [1, 0.25, 0.19]], folds: { count: 6, depth: 0.05, from: 0.3, to: 1 }, bone: 'hips', group: 'tunic', color: tunic, material: 'cloth', blend: 0.02 }),
      S('buckle', 'box', { center: { at: 'hips.tail', offset: [0, 0, 0.222] }, size: [0.08, 0.06, 0.022], rounding: 0.008, bone: 'hips', color: '#e2b43a', material: 'gold', blend: 0.004 }),
      S('bracer.L', 'cylinder', { from: 'lowerArm.L@0.45', to: 'lowerArm.L@0.92', radius: 0.06, rounding: 0.01, bone: 'lowerArm.L', color: leather, material: 'leather', blend: 0.01, mirror: true }),
      // the beard: big and ginger, with two braids, a drooping moustache
      S('beard', 'ellipsoid', { center: { at: 'head@0.18', offset: [0, 0, 0.1] }, radii: [0.15, 0.13, 0.1], bone: 'head', color: ginger, material: 'fur', blend: 0.04 }),
      S('braid.L', 'capsule', { from: { at: 'head@0.05', offset: [0.06, 0, 0.14] }, to: { at: 'chest@0.55', offset: [0.06, 0, 0.21] }, radius: [0.03, 0.02], bone: 'head', color: ginger, material: 'fur', blend: 0.015, mirror: true }),
      S('bead.L', 'sphere', { center: { at: 'chest@0.55', offset: [0.06, 0, 0.21] }, radius: 0.024, bone: 'head', color: '#e2b43a', material: 'gold', blend: 0.004, mirror: true }),
      S('moustache.L', 'ellipsoid', { center: { at: 'head@0.32', offset: [0.055, 0, 0.165] }, radii: [0.065, 0.024, 0.03], rotation: [0, 0, 28], bone: 'head', color: ginger, material: 'fur', blend: 0.01, mirror: true }),
      S('nose', 'sphere', { center: { at: 'head@0.43', offset: [0, 0, 0.172] }, radius: 0.032, bone: 'head', color: '#e8a888', material: 'skin', blend: 0.01 }),
      // the helmet: a steel dome, a rim, a nose guard, two horns curving out and up
      hatBone('helmet', 0),
      S('helm_dome', 'ellipsoid', { center: { at: 'head@0.62', offset: [0, 0, 0] }, radii: [0.165, 0.15, 0.18], bone: 'helmet', group: 'helmet', color: steel, material: 'steel', blend: 0.01 }),
      { op: 'add_shape', id: 'helm_cut', kind: 'box', center: { at: 'head@0.62', offset: [0, -0.1, 0] }, size: [0.5, 0.2, 0.5], bone: 'helmet', group: 'helmet', mode: 'subtract', blend: 0.004 },
      S('helm_rim', 'torus', { center: { at: 'head@0.62', offset: [0, 0.005, 0] }, radius: 0.168, thickness: 0.018, bone: 'helmet', group: 'helmet', color: '#6c7178', material: 'iron', blend: 0.006 }),
      S('helm_ridge', 'capsule', { from: { at: 'head@0.62', offset: [0, 0.02, 0.17] }, to: { at: 'head@0.62', offset: [0, 0.15, 0] }, radius: 0.016, bone: 'helmet', group: 'helmet', color: '#6c7178', material: 'iron', blend: 0.01 }),
      S('nose_guard', 'box', { center: { at: 'head@0.53', offset: [0, 0, 0.183] }, size: [0.03, 0.09, 0.02], rounding: 0.006, bone: 'helmet', group: 'helmet', color: '#6c7178', material: 'iron', blend: 0.006 }),
      S('horn.L', 'cone', { from: { at: 'head@0.7', offset: [0.14, 0, 0] }, to: { at: 'head@0.7', offset: [0.3, 0.1, 0.02] }, radius: 0.045, tipRadius: 0.02, bone: 'helmet', group: 'helmet', color: horn, material: 'bone', blend: 0.015, mirror: true }),
      S('horn_tip.L', 'cone', { from: { at: 'head@0.7', offset: [0.29, 0.09, 0.02] }, to: { at: 'head@0.7', offset: [0.33, 0.24, 0.04] }, radius: 0.022, tipRadius: 0.004, bone: 'helmet', group: 'helmet', color: horn, material: 'bone', blend: 0.015, mirror: true }),
      // the round shield on the left forearm: steel rim, wooden face, red ring, steel boss
      { op: 'add_bone', name: 'shield', parent: 'lowerArm.L', head: shieldAt(0.14), tail: shieldAt(0.2) },
      { op: 'add_solid', name: 'shield_strap', kind: 'box', center: shieldAt(0.06), size: [0.06, 0.05, 0.05], color: leather, material: 'leather', bone: 'shield' },
      { op: 'add_solid', name: 'shield_rim', kind: 'cylinder', from: shieldAt(0.085), to: shieldAt(0.115), radius: 0.25, segments: 20, color: steel, material: 'steel', bone: 'shield' },
      { op: 'add_solid', name: 'shield_face', kind: 'cylinder', from: shieldAt(0.082), to: shieldAt(0.12), radius: 0.23, segments: 20, color: wood, material: 'wood', bone: 'shield' },
      { op: 'add_solid', name: 'shield_ring', kind: 'cylinder', from: shieldAt(0.1), to: shieldAt(0.124), radius: 0.16, segments: 20, color: red, material: 'paint', bone: 'shield' },
      { op: 'add_solid', name: 'shield_inner', kind: 'cylinder', from: shieldAt(0.1), to: shieldAt(0.126), radius: 0.11, segments: 20, color: wood, material: 'wood', bone: 'shield' },
      { op: 'add_solid', name: 'shield_boss', kind: 'sphere', center: shieldAt(0.12), radius: 0.06, segments: 12, color: steel, material: 'steel', bone: 'shield' },
      ...clips(),
    ],
    gestures: [gest('cheer'), gest('fist_pump'), gest('fist_shake'), gest('stomp'), gest('laugh'), gest('point')],
  });
}

// ---- ninja ---------------------------------------------------------------------------------------------------
{
  const suit = '#23252d', wrap = '#4d515c', red = '#c4262e', skin = '#f0c8a0';
  base({
    rich: { drop: ['nose', 'mouth', 'hair', 'ears', 'chin', 'brows'] }, type: 'ninja', aliases: ['shinobi'], height: 1.7,
    description: 'a toy-like ninja (1.7 m): dark suit and hood with only the eyes showing, red headband with trailing tails, red sash belt, grey wraps on forearms and shins, a katana slung across the back; clips idle and walk',
    next: "make it act: gestures (bow, tiptoe into the walk for a sneak, shush, look_around, point), e.g. {op:'gesture', kind:'tiptoe', into:'walk'} or {op:'gesture', kind:'bow'}; recolour the suit with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops: [
      ...skel({}, { chest: 1.35, belly: 1.35, upperArm: 1.45, lowerArm: 1.5, hand: 1.6 }),
      ...paint({ head: [suit, 'cloth'], neck: [suit, 'cloth'], chest: [suit, 'cloth'], belly: [suit, 'cloth'], pelvis: [suit, 'cloth'], shoulder: [suit, 'cloth'], upperArm: [suit, 'cloth'], lowerArm: [suit, 'cloth'], hand: [suit, 'leather'], upperLeg: [suit, 'cloth'], lowerLeg: [suit, 'cloth'], foot: [suit, 'cloth'], toes: [suit, 'cloth'] }),
      // the eye slit: a band of skin across the hood, the eyes in it, stern brows
      S('eye_slit', 'box', { center: { at: 'head@0.5', offset: [0, 0, 0.13] }, size: [0.26, 0.075, 0.12], rounding: 0.02, bone: 'head', mode: 'paint', color: skin, material: 'skin' }),
      S('brow.L', 'box', { center: { at: 'head@0.57', offset: [0.058, 0, 0.165] }, size: [0.05, 0.012, 0.02], rotation: [0, 0, -12], bone: 'head', group: 'eyes', color: '#1a1a1a', material: 'matte', blend: 0.003, mirror: true }),
      // the headband and its two tails trailing behind
      S('headband', 'torus', { center: { at: 'head@0.66', offset: [0, 0, 0.01] }, radius: 0.142, thickness: 0.022, bone: 'head', color: red, material: 'cloth', blend: 0.006 }),
      S('knot', 'sphere', { center: { at: 'head@0.64', offset: [0, 0, -0.15] }, radius: 0.03, bone: 'head', color: red, material: 'cloth', blend: 0.01 }),
      S('band_tail.L', 'capsule', { from: { at: 'head@0.63', offset: [0.01, 0, -0.16] }, to: { at: 'head@0.3', offset: [0.08, 0, -0.27] }, radius: [0.02, 0.012], bone: 'head', color: red, material: 'cloth', blend: 0.01, mirror: true }),
      // the sash with a knot at the side and hanging ends
      S('sash', 'torus', { center: 'hips.tail', radius: 0.185, thickness: 0.034, bone: 'hips', color: red, material: 'cloth', blend: 0.008 }),
      S('sash_knot', 'sphere', { center: { at: 'hips.tail', offset: [0.15, 0, 0.12] }, radius: 0.04, bone: 'hips', color: red, material: 'cloth', blend: 0.01 }),
      S('sash_end', 'capsule', { from: { at: 'hips.tail', offset: [0.16, -0.03, 0.13] }, to: { at: 'hips.tail', offset: [0.2, -0.2, 0.12] }, radius: [0.026, 0.016], bone: 'hips', color: red, material: 'cloth', blend: 0.01 }),
      // wraps on the forearms and shins
      S('wrap_arm.L', 'capsule', { from: 'lowerArm.L@0.35', to: 'lowerArm.L@1', radius: 0.07, bone: 'lowerArm.L', mode: 'paint', color: wrap, material: 'cloth', mirror: true }),
      S('wrap_leg.L', 'capsule', { from: 'lowerLeg.L@0.4', to: 'lowerLeg.L@1', radius: 0.085, bone: 'lowerLeg.L', mode: 'paint', color: wrap, material: 'cloth', mirror: true }),
      // the katana across the back: scabbard, guard and wrapped grip over the right shoulder
      { op: 'add_solid', name: 'scabbard', kind: 'cylinder', from: [0.2, 0.74, -0.15], to: [-0.12, 1.2, -0.16], radius: 0.026, segments: 8, color: '#111114', material: 'gloss', bone: 'chest' },
      { op: 'add_solid', name: 'guard', kind: 'cylinder', from: [-0.115, 1.193, -0.16], to: [-0.128, 1.212, -0.16], radius: 0.05, segments: 10, color: '#c9a24a', material: 'gold', bone: 'chest' },
      { op: 'add_solid', name: 'grip', kind: 'cylinder', from: [-0.127, 1.21, -0.16], to: [-0.22, 1.345, -0.16], radius: 0.02, segments: 8, color: red, material: 'cloth', bone: 'chest' },
      ...clips(),
    ],
    gestures: [gest('bow'), gest('tiptoe', { into: 'walk' }), gest('shush'), gest('look_around'), gest('point')],
  });
}

// ---- astronaut -----------------------------------------------------------------------------------------------
{
  const white = '#eef0f2', grey = '#9aa0a8', visor = '#20304f', orange = '#e8742a';
  base({
    rich: { face: false, keep: ['flesh:upperArm.L', 'flesh:lowerArm.L', 'flesh:upperLeg.L', 'flesh:lowerLeg.L', 'pelvis'] }, type: 'astronaut', aliases: ['cosmonaut', 'spaceman', 'spacewoman', 'space_explorer'], height: 1.7,
    description: 'a toy-like astronaut (1.7 m): puffy white space suit, round helmet with a dark glossy visor, life-support backpack with a jet nozzle (bone jetpack), chest control panel with glowing buttons, grey gloves and boots, orange arm patches and cuffs; clips idle and walk',
    next: "make it act: gestures (wave, salute, point, look_around, thruster from the jetpack, hover), e.g. {op:'gesture', kind:'thruster', into:'idle'} or {op:'gesture', kind:'hover', name:'float'}; recolour the suit with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops: [
      ...skel({}, { chest: 1.6, belly: 1.65, pelvis: 1.5, 'flesh:neck': 1.9, shoulder: 1.75, upperArm: 1.85, lowerArm: 1.95, hand: 2, upperLeg: 1.6, lowerLeg: 1.75, foot: 1.7, toes: 1.7 }),
      ...paint({ chest: [white, 'plastic'], belly: [white, 'plastic'], pelvis: [white, 'plastic'], neck: [grey, 'plastic'], shoulder: [white, 'plastic'], upperArm: [white, 'plastic'], lowerArm: [white, 'plastic'], hand: [grey, 'rubber'], upperLeg: [white, 'plastic'], lowerLeg: [white, 'plastic'], foot: [grey, 'rubber'], toes: [grey, 'rubber'] }),
      ...noEyes(),
      // the helmet: a round white shell, a big dark visor, a grey neck ring
      { op: 'edit_shape', id: 'head', set: { radii: [0.2, 0.205, 0.2], color: white, material: 'plastic' } },
      S('visor', 'ellipsoid', { center: { at: 'head@0.47', offset: [0, 0, 0.115] }, radii: [0.155, 0.12, 0.1], bone: 'head', color: visor, material: 'gloss', rough: 0.08, blend: 0.006 }),
      // the backpack and its jet nozzle
      S('backpack', 'box', { center: { at: 'chest@0.6', offset: [0, 0, -0.2] }, size: [0.34, 0.36, 0.16], rounding: 0.04, bone: 'chest', rigid: true, group: 'pack', color: white, material: 'plastic', blend: 0.02 }),
      S('pack_lid', 'box', { center: { at: 'chest@0.6', offset: [0, 0.1, -0.28] }, size: [0.26, 0.1, 0.03], rounding: 0.008, bone: 'chest', rigid: true, group: 'pack', color: grey, material: 'plastic', blend: 0.006 }),
      { op: 'add_bone', name: 'jetpack', parent: 'chest', head: { at: 'chest@0.6', offset: [0, -0.2, -0.26] }, tail: { at: 'chest@0.6', offset: [0, -0.27, -0.27] } },
      { op: 'add_solid', name: 'nozzle', kind: 'cylinder', from: { at: 'chest@0.6', offset: [0, -0.17, -0.25] }, to: { at: 'chest@0.6', offset: [0, -0.26, -0.265] }, radius: 0.04, tipRadius: 0.06, segments: 12, color: '#5c6270', material: 'metal', bone: 'jetpack' },
      // the chest panel with three glowing buttons
      S('panel', 'box', { center: { at: 'chest@0.5', offset: [0, 0, 0.19] }, size: [0.16, 0.1, 0.04], rounding: 0.01, bone: 'chest', color: grey, material: 'plastic', blend: 0.01 }),
      ...[['#ff4a4a', -0.045], ['#ffd23a', 0], ['#3ad1ff', 0.045]].map(([c, x], i) => S(`button${i + 1}`, 'sphere', { center: { at: 'chest@0.5', offset: [x, 0, 0.21] }, radius: 0.016, bone: 'chest', group: 'buttons', color: c, material: 'glow', emissive: 'self', glow: 1.2 })),
      // arm patches, cuffs, knee pads, a belt
      S('patch.L', 'sphere', { center: { at: 'upperArm.L@0.3', offset: [0.02, 0.04, 0] }, radius: 0.05, bone: 'upperArm.L', mode: 'paint', color: orange, material: 'cloth', mirror: true }),
      S('cuff.L', 'cylinder', { from: 'lowerArm.L@0.8', to: 'lowerArm.L@1', radius: 0.07, rounding: 0.012, bone: 'lowerArm.L', color: orange, material: 'rubber', blend: 0.01, mirror: true }),
      S('knee.L', 'sphere', { center: { at: 'lowerLeg.L.head', offset: [0, 0, 0.055] }, radius: 0.06, bone: 'lowerLeg.L', color: grey, material: 'rubber', blend: 0.015, mirror: true }),
      S('boot_top.L', 'cylinder', { from: 'lowerLeg.L@0.7', to: 'lowerLeg.L@0.95', radius: 0.082, rounding: 0.012, bone: 'lowerLeg.L', color: grey, material: 'rubber', blend: 0.01, mirror: true }),
      ...clips(0.8),
    ],
    gestures: [gest('wave', { into: 'walk' }), gest('salute'), gest('point'), gest('look_around'), gest('thruster', { into: 'idle' }), gest('hover', { name: 'float' })],
  });
}

// ---- chef ----------------------------------------------------------------------------------------------------
{
  const white = '#f6f5f0', black = '#22222a', red = '#c8312e', wood = '#b88a55';
  base({
    rich: { drop: ['nose'], hair: '#22222a', grip: ['R'] }, type: 'chef', aliases: ['cook', 'head_chef'], height: 1.7,
    description: 'a toy-like chef (1.7 m): tall puffy white toque (bone hat), white double-breasted jacket with black buttons, red neckerchief, white apron over dark trousers, curly black moustache, a wooden spoon in the right hand (bone spoon); clips idle and walk',
    next: "make it act: gestures (wave, clap, cheer, point, think, tip_hat), e.g. {op:'gesture', kind:'clap'} or {op:'gesture', kind:'wave', side:'L', into:'walk'}; recolour the apron with edit_shape {id:'apron', set:{color}}. render to see it.",
    ops: [
      ...skel({}, { belly: 1.75, pelvis: 1.45 }),
      ...paint({ chest: [white, 'cloth'], belly: [white, 'cloth'], pelvis: [black, 'cloth'], shoulder: [white, 'cloth'], upperArm: [white, 'cloth'], lowerArm: [white, 'cloth'], upperLeg: [black, 'cloth'], lowerLeg: [black, 'cloth'], foot: [black, 'leather'], toes: [black, 'leather'] }),
      ...[0.2, 0.5, 0.8].map((t, i) => S(`button${i + 1}.L`, 'sphere', { center: { at: `chest@${t}`, offset: [0.075, 0, 0.13 + (0.8 - t) * 0.03] }, radius: 0.02, bone: 'chest', group: 'buttons', color: black, material: 'plastic', blend: 0.004, mirror: true })),
      S('neckerchief', 'torus', { center: { at: 'neck@0.3' }, radius: 0.085, thickness: 0.03, bone: 'neck', color: red, material: 'cloth', blend: 0.01 }),
      S('kerchief_knot', 'ellipsoid', { center: { at: 'neck@0.2', offset: [0, -0.03, 0.1] }, radii: [0.04, 0.045, 0.03], bone: 'chest', color: red, material: 'cloth', blend: 0.01 }),
      S('cuff.L', 'cylinder', { from: 'lowerArm.L@0.75', to: 'lowerArm.L@0.98', radius: 0.06, rounding: 0.01, bone: 'lowerArm.L', color: white, material: 'cloth', blend: 0.01, mirror: true }),
      // the apron: a waist band and a skirt panel in front, down to the knees
      S('apron_band', 'torus', { center: 'hips.tail', radius: 0.215, thickness: 0.02, bone: 'hips', color: white, material: 'cloth', blend: 0.005 }),
      S('apron', 'loft', { from: { at: 'hips.tail', offset: [0, 0, 0.05] }, to: { at: 'upperLeg.L.tail', offset: [-0.151, 0.02, 0.06] }, sections: [[0, 0.2, 0.17, 2, 0, 0], [1, 0.27, 0.19, 2, 0, 0]], bone: 'hips', group: 'apron', color: white, material: 'cloth', blend: 0.02 }),
      { op: 'add_shape', id: 'apron_back_cut', kind: 'box', center: { at: 'hips.mid', offset: [0, -0.2, -0.2] }, size: [0.7, 0.6, 0.36], bone: 'hips', group: 'apron', mode: 'subtract', blend: 0.01 },
      // face: a curly black moustache, a round nose, rosy cheeks
      S('moustache.L', 'ellipsoid', { center: { at: 'head@0.33', offset: [0.055, 0.005, 0.16] }, radii: [0.065, 0.024, 0.03], rotation: [0, 0, -22], bone: 'head', color: black, material: 'fur', blend: 0.01, mirror: true }),
      S('curl.L', 'sphere', { center: { at: 'head@0.37', offset: [0.115, 0.01, 0.135] }, radius: 0.02, bone: 'head', color: black, material: 'fur', blend: 0.01, mirror: true }),
      S('nose', 'sphere', { center: { at: 'head@0.43', offset: [0, 0, 0.175] }, radius: 0.034, bone: 'head', color: '#eaa48a', material: 'skin', blend: 0.01 }),
      S('cheek.L', 'sphere', { center: { at: 'head@0.4', offset: [0.1, 0, 0.13] }, radius: 0.035, bone: 'head', mode: 'paint', color: '#f0a090', material: 'skin', mirror: true }),
      // the toque: a tall band and a puffy top
      hatBone('hat', 0.36),
      S('toque_band', 'cylinder', { from: 'head@0.7', to: { at: 'head@0.7', offset: [0, 0.2, 0] }, radius: 0.16, rounding: 0.015, bone: 'hat', group: 'hat', color: white, material: 'cloth', blend: 0.01 }),
      S('toque_puff', 'ellipsoid', { center: { at: 'head@0.7', offset: [0, 0.27, 0] }, radii: [0.22, 0.12, 0.21], bone: 'hat', group: 'hat', color: white, material: 'cloth', blend: 0.04, displace: { amp: 0.014, scale: 0.08, seed: 5 } }),
      // the wooden spoon
      ...heldPole('spoon', { down: 0.06, up: 0.36, color: wood, radius: 0.014 }),
      { op: 'add_solid', name: 'spoon_bowl', kind: 'sphere', center: { at: 'spoon.tail', offset: [0, 0.05, 0] }, radius: 0.05, segments: 12, color: wood, material: 'wood', bone: 'spoon' },
      ...clips(),
    ],
    gestures: [gest('wave', { side: 'L', into: 'walk' }), gest('clap'), gest('cheer'), gest('point'), gest('think'), gest('tip_hat', { side: 'L' })],
  });
}

// ---- king ----------------------------------------------------------------------------------------------------
{
  const red = '#5b2d8c', cape = '#a3192e', gold = '#e2b43a', ermine = '#f4f1ea', beard = '#d9d6cf', ruby = '#d0193a';
  const C = (x, y, z) => ({ at: 'head@0.74', offset: [x, y, z] });
  base({
    rich: { drop: ['nose', 'mouth'], hair: '#d9d6cf', grip: ['R'], keep: ['pelvis', 'flesh:upperLeg.L'] }, type: 'king', aliases: ['monarch', 'sovereign'], height: 1.7,
    description: 'a toy-like king (1.7 m): gold crown with points and rubies (bone crown), long purple robe with ermine trim, a flowing red cape on its own bone chain (cape_1..4), white beard, a gold sceptre with a glowing ruby in the right hand (bone sceptre); clips idle and walk',
    next: "make it act: gestures (bow, wave, point, tip_hat lifts the crown, flag makes the cape billow), e.g. {op:'gesture', kind:'flag', into:'walk'} or {op:'gesture', kind:'wave', side:'L'}; recolour the robe with edit_shape {id:'robe', set:{color}}. render to see it.",
    ops: [
      ...skel({}, { belly: 1.7, pelvis: 1.45 }),
      ...paint({ chest: [red, 'cloth'], belly: [red, 'cloth'], pelvis: [red, 'cloth'], shoulder: [red, 'cloth'], upperArm: [red, 'cloth'], lowerArm: [red, 'cloth'], upperLeg: [red, 'cloth'], lowerLeg: ['#3a2a20', 'leather'], foot: ['#3a2a20', 'leather'], toes: ['#3a2a20', 'leather'] }),
      ...robe(red, { trim: ermine, trimMat: 'fur', bottom: [0.28, 0.22], mid: [0.24, 0.19] }),
      S('belt', 'torus', { center: 'hips.tail', radius: 0.2, thickness: 0.024, bone: 'hips', color: gold, material: 'gold', blend: 0.005 }),
      S('cuff.L', 'cylinder', { from: 'lowerArm.L@0.75', to: 'lowerArm.L@0.98', radius: 0.062, rounding: 0.012, bone: 'lowerArm.L', color: ermine, material: 'fur', blend: 0.01, mirror: true }),
      // ermine collar (white fur with black tail tips) and the cape on a chain behind
      S('collar', 'torus', { center: { at: 'chest@0.9', offset: [0, 0, -0.01] }, radius: 0.18, thickness: 0.06, bone: 'chest', color: ermine, material: 'fur', blend: 0.03 }),
      ...[[0.12, 0.17], [-0.12, 0.17], [0.2, 0.05], [-0.2, 0.05], [0, 0.22]].map(([x, z], i) => S(`spot${i + 1}`, 'sphere', { center: { at: 'chest@0.9', offset: [x, 0.04, z] }, radius: 0.016, bone: 'chest', color: '#1a1a1a', material: 'matte', blend: 0.004 })),
      { op: 'add_chain', name: 'cape', parent: 'chest', from: { at: 'chest@0.8', offset: [0, 0, -0.19] }, to: [0, 0.16, -0.46], count: 4 },
      S('cape', 'loft', { from: { at: 'chest@0.8', offset: [0, 0, -0.18] }, to: [0, 0.12, -0.47], sections: [[0, 0.2, 0.04], [0.4, 0.3, 0.04], [1, 0.36, 0.04]], folds: { count: 6, depth: 0.12, from: 0.3, to: 1 }, bones: ['cape_1', 'cape_2', 'cape_3', 'cape_4'], group: 'cape', color: cape, material: 'cloth', blend: 0.02 }),
      // beard and moustache, a round nose
      S('beard', 'ellipsoid', { center: { at: 'head@0.15', offset: [0, 0, 0.1] }, radii: [0.14, 0.13, 0.1], bone: 'head', color: beard, material: 'fur', blend: 0.04 }),
      S('moustache.L', 'ellipsoid', { center: { at: 'head@0.32', offset: [0.055, 0, 0.165] }, radii: [0.065, 0.025, 0.03], rotation: [0, 0, 15], bone: 'head', color: beard, material: 'fur', blend: 0.01, mirror: true }),
      S('nose', 'sphere', { center: { at: 'head@0.43', offset: [0, 0, 0.174] }, radius: 0.032, bone: 'head', color: '#e8a888', material: 'skin', blend: 0.01 }),
      // the crown: a red velvet cap, a gold band, six points with balls on top, rubies round the band
      hatBone('crown', 0.2),
      S('crown_cap', 'ellipsoid', { center: C(0, 0.06, 0.017), radii: [0.13, 0.09, 0.135], bone: 'crown', group: 'crown', color: cape, material: 'cloth', blend: 0.01 }),
      { op: 'add_solid', name: 'crown_band', kind: 'cylinder', from: C(0, 0, 0.017), to: C(0, 0.07, 0.017), radius: 0.155, segments: 18, color: gold, material: 'gold', bone: 'crown' },
      { op: 'add_solid', name: 'crown_points', kind: 'cone', from: C(0, 0.06, 0.017 + 0.14), to: C(0, 0.16, 0.017 + 0.14), radius: 0.04, tipRadius: 0.004, segments: 6, pattern: { count: 6, axis: 'y', center: C(0, 0, 0.017), degrees: 360 }, color: gold, material: 'gold', bone: 'crown' },
      { op: 'add_solid', name: 'crown_balls', kind: 'sphere', center: C(0, 0.165, 0.017 + 0.14), radius: 0.017, segments: 8, pattern: { count: 6, axis: 'y', center: C(0, 0, 0.017), degrees: 360 }, color: gold, material: 'gold', bone: 'crown' },
      { op: 'add_solid', name: 'crown_rubies', kind: 'sphere', center: C(0, 0.035, 0.017 + 0.155), radius: 0.02, segments: 8, pattern: { count: 6, axis: 'y', center: C(0, 0, 0.017), degrees: 360 }, color: ruby, material: 'gloss', bone: 'crown' },
      // the sceptre: a gold rod, a collar and a glowing ruby on top
      ...heldPole('sceptre', { down: 0.22, up: 0.42, color: gold, material: 'gold', radius: 0.018 }),
      { op: 'add_solid', name: 'sceptre_collar', kind: 'sphere', center: 'sceptre.tail', radius: 0.035, segments: 10, color: gold, material: 'gold', bone: 'sceptre' },
      { op: 'add_solid', name: 'sceptre_gem', kind: 'hull', points: [[0, 0.015, 0], [0, 0.13, 0], ...[0, 60, 120, 180, 240, 300].map((d) => [0.038 * Math.cos((d * Math.PI) / 180), 0.06, 0.038 * Math.sin((d * Math.PI) / 180)])].map((o) => ({ at: 'sceptre.tail', offset: o.map((x) => Math.round(x * 1e4) / 1e4) })), color: ruby, material: 'glow', emissive: 'self', glow: 1.2, bone: 'sceptre' },
      ...clips(0.6),
    ],
    gestures: [gest('bow'), gest('wave', { side: 'L' }), gest('point', { side: 'L' }), gest('tip_hat', { side: 'L' }), gest('flag', { into: 'walk' })],
  });
}

// ---- scarecrow -----------------------------------------------------------------------------------------------
{
  const sack = '#cfae72', straw = '#e8c860', plaid = '#b8452f', denim = '#4a6a9a', hatc = '#d9b85c', patch1 = '#e0b43a', patch2 = '#6a8f3a', stitch = '#3a2a1a';
  const SC = { height: 1.8, headSize: 1.7, legLength: 0.9, armLength: 1.1, armAngle: 20 };
  const tuft = (id, at, dirs, bone, r = 0.03) => dirs.map((d, i) => S(`${id}${i + 1}`, 'cone', { from: at, to: { at: typeof at === 'string' ? at : at.at, offset: d.map((x, k) => 1.8 * x + ((typeof at === 'object' && at.offset) ? at.offset[k] : 0)) }, radius: r, tipRadius: 0.004, bone, group: 'straw', color: straw, material: 'matte', blend: 0.004 }));
  base({
    rich: { drop: ['nose', 'mouth', 'hair', 'ears', 'chin', 'brows', 'iris'], beads: true }, type: 'scarecrow', aliases: ['strawman', 'straw_man', 'tattie_bogle'], height: 1.8,
    description: 'a toy-like scarecrow (1.8 m) that walks: burlap sack head with button eyes, stitched grin and a carrot nose, floppy straw hat (bone hat), red plaid shirt and blue overalls with patches, straw poking out of the cuffs, collar and trouser legs; clips idle and walk',
    next: "make it act: gestures (wave, shrug, scratch_head, look_around, leaf_kick into the walk), e.g. {op:'gesture', kind:'leaf_kick', into:'walk'} or {op:'gesture', kind:'shrug'}; recolour the shirt with edit_shape {id:'chest', set:{color}}. render to see it.",
    ops: [
      ...skel(SC, { chest: 1.3, belly: 1.2, upperArm: 1.3, lowerArm: 1.3, hand: 1.2, upperLeg: 1.25, lowerLeg: 1.3 }),
      ...paint({ head: [sack, 'cloth'], neck: [sack, 'cloth'], chest: [plaid, 'cloth'], belly: [denim, 'cloth'], pelvis: [denim, 'cloth'], shoulder: [plaid, 'cloth'], upperArm: [plaid, 'cloth'], lowerArm: [plaid, 'cloth'], hand: [straw, 'matte'], upperLeg: [denim, 'cloth'], lowerLeg: [denim, 'cloth'], foot: ['#5a3a22', 'leather'], toes: ['#5a3a22', 'leather'] }),
      // overall bib and straps, patches
      S('bib', 'box', { center: { at: 'chest@0.3', offset: [0, 0, 0.12] }, size: [0.2, 0.2, 0.08], rounding: 0.02, bone: 'chest', color: denim, material: 'cloth', blend: 0.03 }),
      S('strap.L', 'capsule', { from: { at: 'chest@0.4', offset: [0.08, 0, 0.15] }, to: { at: 'chest@0.95', offset: [0.1, 0, 0.0] }, radius: 0.02, bone: 'chest', color: denim, material: 'cloth', blend: 0.012, mirror: true }),
      S('patch_knee', 'box', { center: { at: 'upperLeg.L@0.8', offset: [0, 0, 0.075] }, size: [0.1, 0.1, 0.03], rotation: [0, 0, 12], bone: 'upperLeg.L', color: patch1, material: 'cloth', blend: 0.006 }),
      S('patch_bib', 'box', { center: { at: 'chest@0.3', offset: [-0.045, 0.02, 0.165] }, size: [0.08, 0.08, 0.02], rotation: [0, 0, -10], bone: 'chest', color: patch2, material: 'cloth', blend: 0.005 }),
      S('patch_arm', 'box', { center: { at: 'upperArm.R@0.6', offset: [0, 0.04, 0] }, size: [0.08, 0.06, 0.12], bone: 'upperArm.R', mode: 'paint', color: patch1, material: 'cloth' }),
      S('plaid_h', 'box', { center: { at: 'chest@0.6' }, size: [0.6, 0.02, 0.5], bone: 'chest', mode: 'paint', color: '#7a2a1e', material: 'cloth' }),
      S('plaid_v.L', 'box', { center: { at: 'chest@0.6', offset: [0.1, 0, 0] }, size: [0.02, 0.5, 0.5], bone: 'chest', mode: 'paint', color: '#7a2a1e', material: 'cloth', mirror: true }),
      // the face: big button eyes, a carrot nose, a stitched grin
      { op: 'edit_shape', id: 'eye.L', set: { radius: 0.03 }, mirror: true },
      S('nose', 'cone', { from: { at: 'head@0.43', offset: [0, 0, 0.15] }, to: { at: 'head@0.4', offset: [0, -0.01, 0.27] }, radius: 0.03, tipRadius: 0.006, bone: 'head', color: '#e87a24', material: 'matte', blend: 0.01 }),
      // a stitched grin: dark thread across the sack and short stitches over it (exact solids: too fine for the voxels)
      ...[-0.075, -0.045, -0.015, 0.015, 0.045].map((x, i) => ({ op: 'add_solid', name: `grin${i + 1}`, kind: 'cylinder', from: headPoint(SC, x - 0.004, 0.27 + 6 * (x - 0.004) ** 2 / 0.405), to: headPoint(SC, x + 0.034, 0.27 + 6 * (x + 0.034) ** 2 / 0.405), radius: 0.007, segments: 6, bone: 'head', color: stitch, material: 'matte' })),
      ...[-0.06, -0.02, 0.02, 0.06].map((x, i) => ({ op: 'add_solid', name: `stitch${i + 1}`, kind: 'cylinder', from: headPoint(SC, x, 0.27 + 6 * x * x / 0.405 - 0.06), to: headPoint(SC, x, 0.27 + 6 * x * x / 0.405 + 0.06), radius: 0.006, segments: 6, bone: 'head', color: stitch, material: 'matte' })),
      // straw at the collar, the cuffs and the trouser legs
      ...tuft('straw_neck', { at: 'neck.head', offset: [0, 0, 0.06] }, [[0.06, 0.05, 0.06], [-0.06, 0.05, 0.06], [0, 0.03, 0.08], [0.08, 0.04, -0.02], [-0.08, 0.04, -0.02]], 'chest', 0.032),
      ...tuft('straw_cuff.L', 'lowerArm.L.tail', [[0.07, -0.02, 0.05], [0.08, -0.06, -0.03], [0.03, -0.09, 0.02]], 'hand.L'),
      ...tuft('straw_cuff.R', 'lowerArm.R.tail', [[-0.07, -0.02, 0.05], [-0.08, -0.06, -0.03], [-0.03, -0.09, 0.02]], 'hand.R'),
      ...tuft('straw_leg.L', 'lowerLeg.L@0.82', [[0.07, -0.06, 0.03], [-0.04, -0.07, 0.06], [0.03, -0.07, -0.07]], 'lowerLeg.L'),
      ...tuft('straw_leg.R', 'lowerLeg.R@0.82', [[-0.07, -0.06, 0.03], [0.04, -0.07, 0.06], [-0.03, -0.07, -0.07]], 'lowerLeg.R'),
      // the floppy straw hat, a little tilted, with a band
      hatBone('hat', 0.2),
      S('hat_brim', 'ellipsoid', { center: { at: 'head@0.72', offset: [0, 0.01, 0] }, radii: [0.33, 0.025, 0.31], rotation: [-6, 0, 6], bone: 'hat', group: 'hat', color: hatc, material: 'matte', blend: 0.01, displace: { amp: 0.008, scale: 0.06, seed: 2 } }),
      S('hat_crown', 'cylinder', { from: { at: 'head@0.72', offset: [0, 0, 0] }, to: { at: 'head@0.72', offset: [0.02, 0.15, -0.015] }, radius: 0.15, rounding: 0.04, bone: 'hat', group: 'hat', color: hatc, material: 'matte', blend: 0.015 }),
      S('hat_band', 'torus', { center: { at: 'head@0.72', offset: [0.005, 0.04, -0.004] }, radius: 0.152, thickness: 0.02, rotation: [-6, 0, 6], bone: 'hat', group: 'hat', color: '#8a3a2a', material: 'cloth', blend: 0.005 }),
      ...clips(),
    ],
    gestures: [gest('wave', { into: 'walk' }), gest('shrug'), gest('scratch_head'), gest('look_around'), gest('leaf_kick', { into: 'walk' })],
  });
}

// ---- mermaid -------------------------------------------------------------------------------------------------
{
  const teal = '#5257c9', tealDark = '#3a3e9e', fin = '#9fa8ff', shell = '#ff8a6b', hair = '#e7b955', skin = '#d9a07a';
  const tailBones = ['tail_1', 'tail_2', 'tail_3', 'tail_4', 'tail_5'];
  base({
    rich: { drop: ['hair'], brow: '#b8862e', lips: '#c4524a' }, type: 'mermaid', aliases: ['sea_maiden', 'mermaiden', 'merfolk'], height: 1.7,
    description: 'a toy-like mermaid (1.7 m): human upper body with a coral shell top and long golden hair with a starfish, a blue-violet fish tail on a 5-bone chain (tail_1..5) curling forward to a big two-lobed fluke; clips idle and swim (floats, the tail sweeps)',
    next: "make it act: gestures into:'swim' (wave, bubbles, laugh, point, clap), e.g. {op:'gesture', kind:'wave', into:'swim'} or {op:'gesture', kind:'bubbles', into:'swim'}; tail_swish works on the tail chain. render to see it.",
    ops: [
      ...skel({ legLength: 1.05 }, { chest: 1.3, belly: 1.25, pelvis: 1.3, upperArm: 1.35, lowerArm: 1.4, hand: 1.5 }),
      ...paint({ chest: [skin, 'skin'], belly: [skin, 'skin'], shoulder: [skin, 'skin'], upperArm: [skin, 'skin'], lowerArm: [skin, 'skin'], pelvis: [teal, 'gloss'] }),
      // no legs: a tail chain from the hips instead
      ...['upperLeg', 'lowerLeg', 'foot', 'toes'].map((b) => ({ op: 'remove_shape', id: `flesh:${b}.L`, mirror: true })),
      ...['toes', 'foot', 'lowerLeg', 'upperLeg'].map((b) => ({ op: 'remove_bone', name: `${b}.L`, mirror: true })),
      { op: 'add_chain', name: 'tail', parent: 'hips', from: 'hips.head', to: [0, 0.1, 0.12], count: 5 },
      S('tail', 'loft', { from: { at: 'hips.mid' }, to: [0, 0.08, 0.13], sections: [[0, 0.17, 0.13], [0.3, 0.16, 0.13], [0.7, 0.085, 0.075], [1, 0.035, 0.03]], bones: ['hips', ...tailBones], color: teal, material: 'gloss', blend: 0.03 }),
      S('scale_band1', 'torus', { center: { at: 'tail_1@0.2' }, radius: 0.165, thickness: 0.018, bone: 'tail_1', color: fin, material: 'gloss', blend: 0.01 }),
      ...[0.15, 0.4, 0.65].map((t, i) => S(`scales${i + 1}`, 'loft', { from: [0, 0.6 - t * 0.6, 0.02 + t * 0.1], to: [0, 0.6 - t * 0.6 - 0.05, 0.025 + t * 0.1], sections: [[0, 0.2 - t * 0.17, 0.2 - t * 0.15], [1, 0.2 - t * 0.17, 0.2 - t * 0.15]], bones: tailBones, mode: 'paint', color: tealDark, material: 'gloss' })),
      // the fluke: two big lobes splayed left and right, small side fins
      S('fluke.L', 'ellipsoid', { center: [0.11, 0.06, 0.15], radii: [0.15, 0.055, 0.022], rotation: [0, 0, 28], bone: 'tail_5', color: fin, material: 'gloss', blend: 0.03, mirror: true }),
      S('side_fin.L', 'ellipsoid', { center: { at: 'tail_2@0.5', offset: [0.14, 0, 0] }, radii: [0.07, 0.04, 0.015], rotation: [0, 0, -30], bone: 'tail_2', color: fin, material: 'gloss', blend: 0.02, mirror: true }),
      // shell top and long hair with a starfish
      S('shell.L', 'ellipsoid', { center: { at: 'chest@0.45', offset: [0.075, 0, 0.13] }, radii: [0.075, 0.065, 0.035], rotation: [0, 18, 0], bone: 'chest', color: shell, material: 'gloss', blend: 0.01, mirror: true }),
      S('hair', 'ellipsoid', { center: { at: 'head@0.5', offset: [0, 0.01, -0.035] }, radii: [0.165, 0.2, 0.165], bone: 'head', group: 'hair', color: hair, material: 'fur', blend: 0.03 }),
      S('hair_back', 'loft', { from: { at: 'head@0.45', offset: [0, 0, -0.08] }, to: { at: 'chest@0.1', offset: [0, 0, -0.17] }, sections: [[0, 0.17, 0.1], [0.6, 0.19, 0.07], [1, 0.14, 0.04]], folds: { count: 6, depth: 0.14, from: 0.2, to: 1 }, bone: 'head', group: 'hair', color: hair, material: 'fur', blend: 0.03 }),
      S('hair_side.L', 'capsule', { from: { at: 'head@0.55', offset: [0.14, 0, 0.02] }, to: { at: 'chest@0.7', offset: [0.15, 0, 0.06] }, radius: [0.05, 0.035], bone: 'head', group: 'hair', color: hair, material: 'fur', blend: 0.02, mirror: true }),
      S('starfish', 'sphere', { center: { at: 'head@0.7', offset: [0.12, 0.05, 0.08] }, radius: 0.035, bone: 'head', group: 'hair', color: '#ff6f61', material: 'matte', blend: 0.01 }),
      { op: 'procedural_clip', kind: 'idle' },
      gest('tail_swish', { tail: 'tail_1', style: 'swish', into: 'idle' }),
      gest('tail_swish', { tail: 'tail_1', style: 'swish', base: 'idle', name: 'swim', amount: 1.6 }),
      gest('hover', { into: 'swim', height: 0.15 }),
    ],
    gestures: [gest('wave', { into: 'swim' }), gest('bubbles', { into: 'swim' }), gest('laugh'), gest('point'), gest('clap')],
  });
}

// ---- knight --------------------------------------------------------------------------------------------------
// (replaces the earlier spindly knight from make_knight.mjs, in the same toy style as the rest)
{
  const steel = '#b9bfc7', darkSteel = '#7d848d', blue = '#2f5fa8', gold = '#e2b43a', red = '#c0262e', leather = '#5a3a22', slit = '#141518';
  const plate = (id) => ({ op: 'edit_shape', id, set: { color: steel, material: 'metal', metal: 0.55, rough: 0.55 } });
  const shieldAt = (x, y = 0, z = 0) => ({ at: 'lowerArm.L.mid', offset: [x, y, z] });
  const swordAt = (y, z = 0) => ({ at: 'hand.R.mid', offset: [0, y, z] });
  base({
    rich: { face: false, helmet: true, grip: ['R'], round: 0.6 }, type: 'knight', aliases: ['armoured_knight', 'armored_knight', 'paladin', 'soldier_in_armour', 'warrior'], height: 1.7,
    description: 'a toy-like knight (1.7 m) in brushed steel plate: round helm with a visor slit, breathing holes and a red plume, big pauldrons, a blue surcoat with a gold cross, a sword held up in the right hand (bone sword) and a blue heater shield with a gold cross on the left arm (bone shield); clips idle and walk',
    next: "make it act: gestures (bow, salute, wave, point, cheer, footprints into the walk), e.g. {op:'gesture', kind:'salute'} or {op:'gesture', kind:'footprints', into:'walk'}; recolour the surcoat with edit_shape {id:'surcoat', set:{color}} and the same for chest and belly. render to see it.",
    ops: [
      ...skel({ shoulderWidth: 1.12 }, { chest: 1.6, belly: 1.6, pelvis: 1.45, shoulder: 1.7, upperArm: 1.75, lowerArm: 1.85, hand: 1.9, upperLeg: 1.45, lowerLeg: 1.6, foot: 1.6, toes: 1.6 }),
      ...noEyes(),
      ...['flesh:neck', 'head', ...['shoulder', 'upperArm', 'lowerArm', 'upperLeg', 'lowerLeg', 'foot', 'toes'].flatMap(sides)].map(plate),
      ...paint({ chest: [blue, 'cloth'], belly: [blue, 'cloth'], pelvis: [leather, 'leather'], hand: [darkSteel, 'iron'] }),
      // surcoat: blue over the chest with a gold cross, a skirt to mid-thigh split at the front, a belt
      S('cross_v', 'box', { center: { at: 'chest@0.45', offset: [0, -0.02, 0.135] }, size: [0.055, 0.25, 0.04], rounding: 0.006, bone: 'chest', group: 'heraldry', color: gold, material: 'cloth', blend: 0.004 }),
      S('cross_h', 'box', { center: { at: 'chest@0.6', offset: [0, 0, 0.13] }, size: [0.19, 0.055, 0.04], rounding: 0.006, bone: 'chest', group: 'heraldry', color: gold, material: 'cloth', blend: 0.004 }),
      S('surcoat', 'loft', { from: { at: 'hips.tail', offset: [0, 0.02, 0] }, to: { at: 'upperLeg.L@0.55', offset: [-0.155, 0, 0] }, sections: [[0, 0.21, 0.165], [1, 0.26, 0.2]], folds: { count: 6, depth: 0.05, from: 0.3, to: 1 }, bone: 'hips', group: 'surcoat', color: blue, material: 'cloth', blend: 0.02 }),
      { op: 'add_shape', id: 'surcoat_split', kind: 'box', center: { at: 'hips.tail', offset: [0, -0.26, 0.2] }, size: [0.09, 0.4, 0.2], bone: 'hips', group: 'surcoat', mode: 'subtract', blend: 0.01 },
      S('belt', 'torus', { center: 'hips.tail', radius: 0.205, thickness: 0.026, bone: 'hips', color: leather, material: 'leather', blend: 0.005 }),
      S('buckle', 'box', { center: { at: 'hips.tail', offset: [0, 0, 0.228] }, size: [0.08, 0.06, 0.022], rounding: 0.008, bone: 'hips', color: gold, material: 'gold', blend: 0.004 }),
      // pauldrons, elbow and knee cops, a gorget
      S('pauldron.L', 'ellipsoid', { center: { at: 'shoulder.L.tail', offset: [0.02, 0.03, 0] }, radii: [0.11, 0.075, 0.105], bone: 'shoulder.L', color: steel, material: 'metal', metal: 0.55, rough: 0.55, blend: 0.012, mirror: true }),
      S('pauldron_rim.L', 'ellipsoid', { center: { at: 'shoulder.L.tail', offset: [0.03, 0.0, 0] }, radii: [0.12, 0.04, 0.115], bone: 'shoulder.L', color: darkSteel, material: 'iron', blend: 0.01, mirror: true }),
      S('elbow.L', 'sphere', { center: 'lowerArm.L.head', radius: 0.07, bone: 'upperArm.L', color: darkSteel, material: 'iron', blend: 0.012, mirror: true }),
      S('knee.L', 'sphere', { center: { at: 'lowerLeg.L.head', offset: [0, 0, 0.04] }, radius: 0.075, bone: 'lowerLeg.L', color: darkSteel, material: 'iron', blend: 0.012, mirror: true }),
      S('gorget', 'torus', { center: 'neck@0.3', radius: 0.085, thickness: 0.04, bone: 'neck', color: darkSteel, material: 'iron', blend: 0.012 }),
      // the helm: a rounded steel bucket over the head, a dark visor slit, breathing holes, a crest and a red plume
      { op: 'edit_shape', id: 'head', set: { radii: [0.17, 0.2, 0.18] } },
      S('visor_slit', 'box', { center: { at: 'head@0.53', offset: [0, 0, 0.18] }, size: [0.2, 0.026, 0.06], rounding: 0.006, bone: 'head', group: 'visor', color: slit, material: 'matte', blend: 0.004 }),
      S('visor_ridge', 'capsule', { from: { at: 'head@0.75', offset: [0, 0, 0.17] }, to: { at: 'head@0.25', offset: [0, 0, 0.17] }, radius: 0.016, bone: 'head', color: darkSteel, material: 'iron', blend: 0.01 }),
      ...[[-0.06, 0.36], [-0.03, 0.33], [0.03, 0.33], [0.06, 0.36]].map(([x, t], i) => S(`vent${i + 1}`, 'sphere', { center: { at: `head@${t}`, offset: [x, 0, 0.165] }, radius: 0.012, bone: 'head', group: 'visor', color: slit, material: 'matte', blend: 0.003 })),
      S('helm_band', 'torus', { center: { at: 'head@0.62', offset: [0, 0, 0.017] }, radius: 0.176, thickness: 0.016, bone: 'head', color: gold, material: 'gold', blend: 0.006 }),
      S('plume', 'capsule', { from: { at: 'head.tail', offset: [0, -0.02, 0.04] }, to: { at: 'head.tail', offset: [0, 0.14, -0.16] }, radius: [0.06, 0.04], bone: 'head', group: 'plume', color: red, material: 'fur', blend: 0.02 }),
      S('plume_tip', 'capsule', { from: { at: 'head.tail', offset: [0, 0.14, -0.16] }, to: { at: 'head.tail', offset: [0, 0.04, -0.33] }, radius: [0.04, 0.016], bone: 'head', group: 'plume', color: red, material: 'fur', blend: 0.02 }),
      // the sword, held up in the right hand: grip through the fist, pommel, crossguard, blade with a point
      { op: 'add_bone', name: 'sword', parent: 'hand.R', head: swordAt(0.14), tail: swordAt(0.78) },
      { op: 'add_solid', name: 'sword_grip', kind: 'cylinder', from: swordAt(-0.1), to: swordAt(0.08), radius: 0.016, segments: 8, color: leather, material: 'leather', bone: 'sword' },
      { op: 'add_solid', name: 'sword_pommel', kind: 'sphere', center: swordAt(-0.11), radius: 0.028, segments: 10, color: gold, material: 'gold', bone: 'sword' },
      { op: 'add_solid', name: 'sword_guard', kind: 'box', center: swordAt(0.085), size: [0.2, 0.028, 0.035], chamfer: 0.006, color: gold, material: 'gold', bone: 'sword' },
      { op: 'add_solid', name: 'sword_blade', kind: 'box', center: swordAt(0.42), size: [0.055, 0.64, 0.014], chamfer: 0.005, color: '#d5dade', material: 'brushed', rough: 0.35, bone: 'sword' },
      { op: 'add_solid', name: 'sword_tip', kind: 'extrude', center: swordAt(0.77), profile: [[-0.0275, 0], [0.0275, 0], [0, 0.07]], depth: 0.014, color: '#d5dade', material: 'brushed', rough: 0.35, bone: 'sword' },
      // the heater shield on the left forearm, facing out: blue field, gold rim and cross
      { op: 'add_bone', name: 'shield', parent: 'lowerArm.L', head: shieldAt(0.14), tail: shieldAt(0.2) },
      { op: 'add_solid', name: 'shield_strap', kind: 'box', center: shieldAt(0.075), size: [0.07, 0.05, 0.05], color: leather, material: 'leather', bone: 'shield' },
      { op: 'add_solid', name: 'shield_rim', kind: 'extrude', center: shieldAt(0.11), profile: [[-0.2, 0.22], [0.2, 0.22], [0.2, 0.0], [0.11, -0.17], [0, -0.26], [-0.11, -0.17], [-0.2, 0.0]], depth: 0.03, round: 0.02, rotation: [0, 90, 0], color: gold, material: 'gold', bone: 'shield' },
      { op: 'add_solid', name: 'shield_face', kind: 'extrude', center: shieldAt(0.116), profile: [[-0.18, 0.2], [0.18, 0.2], [0.18, 0.0], [0.1, -0.155], [0, -0.235], [-0.1, -0.155], [-0.18, 0.0]], depth: 0.03, round: 0.02, rotation: [0, 90, 0], color: blue, material: 'paint', bone: 'shield' },
      { op: 'add_solid', name: 'shield_cross_v', kind: 'box', center: shieldAt(0.132, -0.01), size: [0.012, 0.34, 0.06], color: gold, material: 'gold', bone: 'shield' },
      { op: 'add_solid', name: 'shield_cross_h', kind: 'box', center: shieldAt(0.132, 0.07), size: [0.012, 0.06, 0.28], color: gold, material: 'gold', bone: 'shield' },
      ...clips(0.85),
    ],
    gestures: [gest('bow'), gest('salute'), gest('wave', { side: 'L' }), gest('point', { side: 'L' }), gest('cheer'), gest('footprints', { into: 'walk' })],
  });
}

await run();
