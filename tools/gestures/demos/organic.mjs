// Organic family demos: writes models/gx_organic_<name>.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/organic.mjs            all
//   node tools/gestures/demos/organic.mjs hop        one
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const B = (name, parent, head, tail, extra = {}) => ({ op: 'add_bone', name, ...(parent ? { parent } : {}), head, tail, ...extra });

// a slime blob: ONE leaf bone from the floor up (so it squashes onto the floor), glossy body, a drip of a top knot,
// big googly eyes and a little mouth, all on the one bone
export function blobRig() {
  const g = '#5fd35a';
  return [
    B('blob', null, [0, 0, 0], [0, 0.4, 0]),
    { op: 'add_shape', id: 'body', kind: 'ellipsoid', center: [0, 0.2, 0], radii: [0.25, 0.18, 0.23], color: g, material: 'gloss', bone: 'blob', blend: 0.06 },
    { op: 'add_shape', id: 'base', kind: 'ellipsoid', center: [0, 0.09, 0], radii: [0.3, 0.07, 0.28], color: g, material: 'gloss', bone: 'blob', blend: 0.08 },
    { op: 'add_shape', id: 'knot', kind: 'cone', from: [0, 0.33, 0], to: [0.02, 0.45, -0.02], radius: 0.07, tipRadius: 0.012, color: g, material: 'gloss', bone: 'blob', blend: 0.05 },
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.075, 0.25, 0.17], radius: 0.05, color: '#ffffff', material: 'gloss', bone: 'blob', group: 'eyes', mirror: true },
    { op: 'add_shape', id: 'pupil.L', kind: 'sphere', center: [0.07, 0.255, 0.212], radius: 0.022, color: '#111111', material: 'gloss', bone: 'blob', group: 'eyes', mirror: true },
    { op: 'add_shape', id: 'mouth', kind: 'ellipsoid', center: [0, 0.165, 0.222], radii: [0.04, 0.012, 0.02], color: '#0e2a0e', mode: 'paint', bone: 'blob' },
  ];
}

// an earthworm: the serpent template, pink, segmented with paint bands, a saddle (clitellum) near the front
export function wormRig() {
  const n = 12, pink = '#d9877f';
  return [
    { op: 'new_skeleton', template: 'serpent', flesh: true, params: { length: 0.9, segments: n, radius: 0.028, jaw: false } },
    ...Array.from({ length: n }, (_, i) => ({ op: 'edit_shape', id: `flesh:spine_${i + 1}`, set: { color: pink, material: 'gloss' } })),
    { op: 'edit_shape', id: 'head', set: { color: pink, material: 'gloss' } },
    { op: 'remove_shape', id: 'eye.L' }, { op: 'remove_shape', id: 'eye.R' },
    ...Array.from({ length: n }, (_, i) => ({ op: 'add_shape', id: `band${i}`, kind: 'torus', center: `spine_${i + 1}.head`, radius: 0.028, thickness: 0.006, rotation: [90, 0, 0], color: '#b86a63', mode: 'paint', bone: `spine_${i + 1}` })),
    { op: 'add_shape', id: 'saddle', kind: 'capsule', from: 'spine_3@0.2', to: 'spine_4@0.6', radius: 0.033, color: '#e8a097', material: 'gloss', bone: 'spine_3', blend: 0.02 },
  ];
}
// a fern frond: a stem of 8 bones from the ground with pairs of leaflets that shrink to the tip
export function fernRig() {
  const n = 12, green = '#4f9a3a';
  return [
    { op: 'add_bone', name: 'pot', head: [0, 0, 0], tail: [0, 0.12, 0] },
    { op: 'add_chain', name: 'frond', parent: 'pot', from: [0, 0.12, 0], to: [0, 0.82, 0], count: n },
    ...Array.from({ length: n }, (_, i) => ({ op: 'add_shape', id: `stem${i}`, kind: 'capsule', from: `frond_${i + 1}.head`, to: `frond_${i + 1}.tail`, radius: [0.013 - i * 0.0005, 0.0125 - i * 0.0005], color: '#5d7f2e', material: 'skin', bone: `frond_${i + 1}` })),
    ...Array.from({ length: n - 1 }, (_, i) => { const w = 0.1 * (1 - i / n) + 0.02; return { op: 'add_shape', id: `leaf${i}.L`, kind: 'ellipsoid', center: { at: `frond_${i + 1}.mid`, offset: [w * 0.9, 0.01, 0] }, radii: [w, 0.012, 0.006], rotation: [0, 0, 18], color: green, material: 'skin', bone: `frond_${i + 1}`, blend: 0.01, mirror: true }; }),
    { op: 'add_shape', id: 'pot', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.14, 0], radius: 0.09, color: '#a0522d', material: 'ceramic', bone: 'pot', group: 'pot', rigid: true },
  ];
}

// a potted flower: a 4-bone stem, two leaves, a flower head with six petals (modelled OPEN) and a stamen
export function flowerRig() {
  const n = 6, petals = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * 2 * Math.PI + 0.3, e = 0.62, d = [Math.cos(th) * Math.cos(e), Math.sin(e), Math.sin(th) * Math.cos(e)];
    const h = [d[0] * 0.012, 0.585, d[2] * 0.012], t = [h[0] + d[0] * 0.13, h[1] + d[1] * 0.13, h[2] + d[2] * 0.13];
    const side = [-Math.sin(th), 0, Math.cos(th)], nrm = [side[1] * d[2] - side[2] * d[1], side[2] * d[0] - side[0] * d[2], side[0] * d[1] - side[1] * d[0]];
    petals.push(B(`petal_${i + 1}`, 'flower', h, t),
      { op: 'add_shape', id: `petal_${i + 1}`, kind: 'loft', from: h, to: t, sections: [[0, 0.01, 0.007], [0.55, 0.042, 0.009], [1, 0.014, 0.007]], front: nrm.map((v) => -v), color: i % 2 ? '#f27aa9' : '#f590b8', material: 'skin', bone: `petal_${i + 1}`, group: `petal_${i + 1}` });
  }
  return [
    B('pot', null, [0, -0.13, 0], [0, 0, 0]),
    { op: 'add_chain', name: 'stem', parent: 'pot', from: [0, 0, 0], to: [0, 0.56, 0], count: 4 },
    B('flower', 'stem_4', [0, 0.56, 0], [0, 0.6, 0]),
    B('stamen', 'flower', [0, 0.585, 0], [0, 0.62, 0]),
    B('leaf.L', 'stem_2', [0.005, 0.21, 0], [0.16, 0.27, 0.02], { mirror: true }),
    ...[1, 2, 3, 4].map((i) => ({ op: 'add_shape', id: `stem${i}`, kind: 'capsule', from: `stem_${i}.head`, to: `stem_${i}.tail`, radius: 0.011, color: '#4c8a32', material: 'skin', bone: `stem_${i}` })),
    { op: 'add_shape', id: 'calyx', kind: 'sphere', center: [0, 0.578, 0], radius: 0.026, color: '#4c8a32', material: 'skin', bone: 'flower' },
    { op: 'add_shape', id: 'stamen', kind: 'sphere', center: [0, 0.605, 0], radius: 0.024, color: '#f5c518', material: 'skin', bone: 'stamen', group: 'stamen' },
    { op: 'add_shape', id: 'leaf.L', kind: 'loft', from: [0.005, 0.21, 0], to: [0.16, 0.27, 0.02], sections: [[0, 0.006, 0.006], [0.5, 0.035, 0.007], [1, 0.006, 0.005]], front: [0, 1, 0], color: '#5aa83c', material: 'skin', bone: 'leaf.L', mirror: true },
    ...petals,
    { op: 'add_shape', id: 'pot', kind: 'cylinder', from: [0, -0.13, 0], to: [0, 0.01, 0], radius: 0.08, color: '#b5603a', material: 'ceramic', bone: 'pot', group: 'pot', rigid: true },
  ];
}
// a toadstool with a face: a 2-bone stem and a leaf cap bone (the cap squashes about its underside)
export function mushroomRig() {
  return [
    B('stem_1', null, [0, 0, 0], [0, 0.12, 0]), B('stem_2', 'stem_1', [0, 0.12, 0], [0, 0.24, 0]), B('cap', 'stem_2', [0, 0.24, 0], [0, 0.36, 0]),
    { op: 'add_shape', id: 'stem', kind: 'capsule', from: [0, 0.05, 0], to: [0, 0.25, 0], radius: [0.055, 0.042], color: '#efe4cc', material: 'skin', bones: ['stem_1', 'stem_2'], blend: 0.03 },
    { op: 'add_shape', id: 'foot', kind: 'ellipsoid', center: [0, 0.05, 0], radii: [0.068, 0.045, 0.068], color: '#efe4cc', material: 'skin', bone: 'stem_1', blend: 0.03 },
    { op: 'add_shape', id: 'cap', kind: 'ellipsoid', center: [0, 0.285, 0], radii: [0.17, 0.1, 0.17], color: '#d4372b', material: 'gloss', bone: 'cap', group: 'cap' },
    { op: 'add_shape', id: 'gills', kind: 'ellipsoid', center: [0, 0.265, 0], radii: [0.155, 0.035, 0.155], color: '#f1e7d0', material: 'skin', bone: 'cap', group: 'cap', blend: 0.01 },
    // white spots ON the cap (centred on its surface, so each paints a full disc; several used to sit too deep to show)
    ...[[0.5, 0.75, 0.45, 0.034], [-0.55, 0.7, 0.35, 0.03], [0.05, 1, -0.1, 0.032], [0.8, 0.35, -0.45, 0.026], [-0.35, 0.5, -0.8, 0.028], [-0.85, 0.3, 0.35, 0.024], [0.1, 0.4, 0.95, 0.025], [0.45, 0.55, -0.85, 0.022]].map(([x, y, z, r], i) => {
      const k = 1 / Math.hypot(x / 0.17, y / 0.1, z / 0.17);
      return { op: 'add_shape', id: `spot${i}`, kind: 'sphere', center: [x * k, 0.285 + y * k, z * k], radius: r, color: '#fff6e6', mode: 'paint', bone: 'cap', group: 'cap', blend: 0.003 };
    }),
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.02, 0.16, 0.044], radius: 0.009, color: '#1b1b1b', material: 'gloss', bone: 'stem_2', group: 'face', mirror: true },
    // a little mouth as its own dark shape in the face group (paint on the stem smeared: the stem's simplified mesh
    // is long vertical slivers, so a 6 mm painted mouth rendered as a pink wedge)
    { op: 'add_shape', id: 'mouth', kind: 'ellipsoid', center: [0, 0.128, 0.0485], radii: [0.011, 0.0042, 0.004], color: '#3a1410', material: 'gloss', bone: 'stem_2', group: 'face', blend: 0.001 },
  ];
}

// a little sitting frog: a body tipped up at the front, a wide flat head (no jaw), bulging eyes, folded legs
export function frogRig() {
  const g = '#5aa548', pale = '#c9dc8a';
  return [
    B('body', null, [0, 0.055, -0.07], [0, 0.095, 0.035]),
    B('head', 'body', [0, 0.095, 0.035], [0, 0.105, 0.135]),
    B('upperLeg.L', 'body', [0.045, 0.05, -0.055], [0.095, 0.035, 0.0], { mirror: true }),
    B('lowerLeg.L', 'upperLeg.L', [0.095, 0.035, 0.0], [0.065, 0.015, -0.075], { mirror: true }),
    B('foot.L', 'lowerLeg.L', [0.065, 0.015, -0.075], [0.1, 0.004, 0.01], { mirror: true }),
    B('upperArm.L', 'body', [0.04, 0.07, 0.045], [0.058, 0.035, 0.075], { mirror: true }),
    B('hand.L', 'upperArm.L', [0.058, 0.035, 0.075], [0.07, 0.004, 0.1], { mirror: true }),
    { op: 'add_shape', id: 'body', kind: 'ellipsoid', center: [0, 0.072, -0.015], radii: [0.072, 0.05, 0.08], color: g, material: 'gloss', bone: 'body', blend: 0.02 },
    { op: 'add_shape', id: 'belly', kind: 'ellipsoid', center: [0, 0.058, 0.0], radii: [0.058, 0.04, 0.068], color: pale, material: 'skin', bone: 'body', blend: 0.015 },
    { op: 'add_shape', id: 'head', kind: 'ellipsoid', center: [0, 0.1, 0.08], radii: [0.068, 0.036, 0.062], color: g, material: 'gloss', bone: 'head', blend: 0.02 },
    // (blend ~0: the default 2 cm smooth union swallowed the 1 cm pupils into the eyeballs: plain yellow eyes)
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.036, 0.13, 0.085], radius: 0.022, color: '#e6d24a', material: 'gloss', bone: 'head', group: 'eyes', mirror: true, blend: 0.002 },
    { op: 'add_shape', id: 'pupil.L', kind: 'ellipsoid', center: [0.04, 0.134, 0.1], radii: [0.012, 0.009, 0.012], color: '#111111', material: 'gloss', bone: 'head', group: 'eyes', mirror: true, blend: 0.002 },
    { op: 'settings', groupDetail: { eyes: 0.0012 } }, // round, crisp pupils (the eyes are their own small group)
    // a frog's wide mouth line from cheek to cheek round the front of the head (crisp paint: small blend)
    { op: 'add_shape', id: 'mouth', kind: 'ellipsoid', center: [0, 0.093, 0.1], radii: [0.075, 0.0035, 0.05], color: '#24461c', mode: 'paint', bone: 'head', blend: 0.002 },
    ...['upperLeg', 'lowerLeg', 'foot', 'upperArm', 'hand'].map((n) => ({ op: 'add_shape', id: `${n}.L`, kind: 'capsule', from: `${n}.L.head`, to: `${n}.L.tail`, radius: n === 'upperLeg' ? 0.02 : n === 'lowerLeg' ? 0.014 : 0.01, color: g, material: 'gloss', bone: `${n}.L`, blend: 0.01, mirror: true })),
  ];
}
// a jellyfish: a root body, a LEAF bell (its head at the rim, so it squeezes in about the rim), eight trailing
// tentacles and four frilly oral arms hanging from the body
export function jellyfishRig() {
  const pink = '#f29ac8', ops = [B('body', null, [0, 0.545, 0], [0, 0.575, 0]), B('bell', 'body', [0, 0.6, 0], [0, 0.78, 0])];
  ops.push({ op: 'add_shape', id: 'bell', kind: 'ellipsoid', center: [0, 0.655, 0], radii: [0.2, 0.125, 0.2], color: pink, material: 'gloss', bone: 'bell' });
  ops.push({ op: 'add_shape', id: 'hollow', kind: 'ellipsoid', center: [0, 0.585, 0], radii: [0.17, 0.085, 0.17], mode: 'subtract', bone: 'bell' });
  ops.push({ op: 'add_shape', id: 'inner', kind: 'ellipsoid', center: [0, 0.71, 0], radii: [0.09, 0.05, 0.09], color: '#d0508f', mode: 'paint', bone: 'bell' });
  for (let i = 0; i < 8; i++) {
    const th = (i / 8) * 2 * Math.PI + 0.2, r = 0.165, x = Math.cos(th) * r, z = Math.sin(th) * r, n = `tent${i + 1}`;
    ops.push({ op: 'add_chain', name: n, parent: 'body', from: [x, 0.58, z], to: [x * 1.25, 0.08, z * 1.25], count: 6 });
    for (let j = 1; j <= 6; j++) ops.push({ op: 'add_shape', id: `${n}_${j}`, kind: 'capsule', from: `${n}_${j}.head`, to: `${n}_${j}.tail`, radius: [0.0105 - j * 0.0007, 0.0099 - j * 0.0007], color: '#f7c0dc', material: 'gloss', bone: `${n}_${j}` });
  }
  for (let i = 0; i < 4; i++) {
    const th = (i / 4) * 2 * Math.PI + Math.PI / 4, r = 0.03, x = Math.cos(th) * r, z = Math.sin(th) * r, n = `oral${i + 1}`;
    ops.push({ op: 'add_chain', name: n, parent: 'body', from: [x * 1.5, 0.53, z * 1.5], to: [x * 2.4, 0.26, z * 2.4], count: 4 });
    for (let j = 1; j <= 4; j++) ops.push({ op: 'add_shape', id: `${n}_${j}`, kind: 'capsule', from: `${n}_${j}.head`, to: `${n}_${j}.tail`, radius: [0.022 - j * 0.003, 0.019 - j * 0.003], color: '#e47ab4', material: 'gloss', bone: `${n}_${j}`, blend: 0.01 });
  }
  return ops;
}

const humanoid = () => [{ op: 'new_skeleton', template: 'humanoid', flesh: true }];
const quad = () => [{ op: 'new_skeleton', template: 'quadruped', flesh: true }];

const kinds = {
  blob: [blobRig(), []],
  hop: [blobRig(), [{ op: 'gesture', kind: 'squash_hop' }]],
  jiggle: [blobRig(), [{ op: 'gesture', kind: 'jiggle' }]],
  wobble: [blobRig(), [{ op: 'gesture', kind: 'wobble' }]],
  blink_blob: [blobRig(), [{ op: 'gesture', kind: 'blink' }, { op: 'gesture', kind: 'breathe', name: 'breathe' }]],
  human: [humanoid(), []],
  jiggle_human: [humanoid(), [{ op: 'gesture', kind: 'jiggle' }]],
  breathe: [humanoid(), [{ op: 'gesture', kind: 'breathe' }, { op: 'gesture', kind: 'breathe', style: 'heavy', name: 'breathe_heavy' }]],
  breathe_walk: [humanoid(), [{ op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'breathe', style: 'heavy', into: 'walk' }]],
  pant: [quad(), [{ op: 'gesture', kind: 'breathe', style: 'pant' }]],
  heartbeat: [humanoid(), [{ op: 'gesture', kind: 'heartbeat', show: true, bpm: 110 }]],
  blink: [humanoid(), [{ op: 'gesture', kind: 'blink' }]],
  quad: [quad(), []],
  tail_swish: [quad(), [{ op: 'gesture', kind: 'tail_swish' }, { op: 'gesture', kind: 'tail_swish', style: 'wag', name: 'wag' }, { op: 'gesture', kind: 'tail_swish', style: 'lash', name: 'lash' }]],
  snake: [[{ op: 'new_skeleton', template: 'serpent', flesh: true }], []],
  slither: [[{ op: 'new_skeleton', template: 'serpent', flesh: true }], [{ op: 'gesture', kind: 'slither' }]],
  worm: [wormRig(), []],
  peristalsis: [wormRig(), [{ op: 'gesture', kind: 'peristalsis' }]],
  octopus: [[{ op: 'new_skeleton', template: 'tentacled', flesh: true }], []],
  tentacle_curl: [[{ op: 'new_skeleton', template: 'tentacled', flesh: true }], [{ op: 'gesture', kind: 'tentacle_curl' }]],
  fern: [fernRig(), []],
  fern_sway: [fernRig(), [{ op: 'gesture', kind: 'sway' }]],
  flower: [flowerRig(), []],
  sway: [flowerRig(), [{ op: 'gesture', kind: 'sway' }]],
  bloom: [flowerRig(), [{ op: 'gesture', kind: 'bloom' }, { op: 'gesture', kind: 'bloom', mode: 'cycle', name: 'bloom_cycle' }, { op: 'gesture', kind: 'bloom', mode: 'close', name: 'bloom_close' }]],
  mushroom: [mushroomRig(), []],
  spore_puff: [mushroomRig(), [{ op: 'gesture', kind: 'spore_puff' }]],
  bird: [[{ op: 'new_skeleton', template: 'bird', flesh: true }], []],
  gulp: [[{ op: 'new_skeleton', template: 'bird', flesh: true }], [{ op: 'gesture', kind: 'gulp' }]],
  gulp_human: [humanoid(), [{ op: 'gesture', kind: 'gulp' }]],
  gulp_snake: [[{ op: 'new_skeleton', template: 'serpent', flesh: true }], [{ op: 'gesture', kind: 'gulp', size: 0.05 }]],
  tongue_flick: [[{ op: 'new_skeleton', template: 'serpent', flesh: true }], [{ op: 'gesture', kind: 'tongue_flick' }, { op: 'gesture', kind: 'slither', name: 'slither' }]],
  unfurl: [fernRig(), [{ op: 'gesture', kind: 'unfurl' }]],
  breathe_quad: [quad(), [{ op: 'gesture', kind: 'breathe', style: 'heavy' }]],
  heartbeat_quad: [quad(), [{ op: 'gesture', kind: 'heartbeat', show: true, bpm: 120 }]],
  tongue_human: [humanoid(), [{ op: 'gesture', kind: 'tongue_flick' }]],
  frog: [frogRig(), []],
  croak: [frogRig(), [{ op: 'gesture', kind: 'croak' }]],
  wilt: [flowerRig(), [{ op: 'gesture', kind: 'wilt', mode: 'cycle' }, { op: 'gesture', kind: 'wilt', name: 'wilt_once' }]],
  wilt_fern: [fernRig(), [{ op: 'gesture', kind: 'wilt', mode: 'cycle' }]],
  jellyfish: [jellyfishRig(), []],
  jellyfish_pulse: [jellyfishRig(), [{ op: 'gesture', kind: 'jellyfish_pulse' }]],
};

export function writeDemos(only = []) {
  const out = [];
  for (const [k, [rig, ops]] of Object.entries(kinds)) {
    if (only.length && !only.includes(k)) continue;
    const name = `gx_organic_${k}`, file = path.join(root, 'models', `${name}.rig.json`);
    fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name, ops: [...rig, ...ops] }, null, 1));
    out.push(name);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(writeDemos(process.argv.slice(2)).join('\n'));
