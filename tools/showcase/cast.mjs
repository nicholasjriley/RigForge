// The showcase examples that show people, monsters, creature heads and copies (docs/SHOWCASE.md, the top of the README).
//   node tools/showcase/cast.mjs [folder]      writes examples/<name>.rig.json (or into the folder)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newDefaults } from '../../core/defaults.js';

const OUT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../examples'));
const save = (name, ops) => fs.writeFileSync(path.join(OUT, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops: newDefaults(ops) }, null, 1) + '\n');
const base = (name) => JSON.parse(fs.readFileSync(new URL(`../../bases/${name}.json`, import.meta.url), 'utf8')).ops;

// the most lifelike style: pores, stubble, strands of hair, woven cloth
save('detective', [
  { op: 'add_person', style: 'real', seed: 21, age: 44, sex: 'male', skin: 0.35, hair: 'side_part', hairColor: 'dark', beard: 'stubble', top: 'shirt', topColor: '#e6e2d6', trims: { tie: '#7c2230' },
    over: 'coat', overColor: '#a98a5c', bottom: 'trousers', bottomColor: '#3a3b42', shoes: 'shoes', shoeColor: '#4a2f20', hat: 'wide_brim', hatColor: '#5b4a3a', hatTrim: '#2a211b' },
  { op: 'gesture', kind: 'think' },
  { op: 'gesture', kind: 'tip_hat' },
]);
// a monster is a person of another species: the same clothes, clips and skeleton
save('skeleton_butler', [
  { op: 'add_person', species: 'skeleton', style: 'natural', seed: 4, top: 'shirt', topColor: '#f1efe8', over: 'tailcoat', overColor: '#23252e', waistcoat: '#7d1f2b', bottom: 'trousers', bottomColor: '#2b2d36',
    shoes: 'boots', shoeColor: '#17181c', trims: { bow_tie: '#f4f2ea' } },
  // (a skull has no hair to press down, so his hat is three solids on the head bone)
  { op: 'add_solid', name: 'hat_brim', kind: 'cylinder', bone: 'head', from: [0, 1.733, 0.045], to: [0, 1.742, 0.044], radius: 0.128, color: '#1d1e25' },
  { op: 'add_solid', name: 'hat_crown', kind: 'cylinder', bone: 'head', from: [0, 1.734, 0.045], to: [0, 1.9, 0.036], radius: 0.083, color: '#1d1e25' },
  { op: 'add_solid', name: 'hat_band', kind: 'cylinder', bone: 'head', from: [0, 1.743, 0.0445], to: [0, 1.772, 0.043], radius: 0.0865, color: '#7d1f2b' },
  { op: 'gesture', kind: 'tip_hat' },
  { op: 'gesture', kind: 'bow' },
]);
save('orc', [
  { op: 'add_person', species: 'orc', style: 'stylised', seed: 9, sex: 'male', muscle: 0.8, top: 'jerkin', topColor: '#6b4630', bottom: 'breeches', bottomColor: '#4a4038', belt: '#2d2019', shoes: 'boots', shoeColor: '#33261d' },
  { op: 'gesture', kind: 'fist_pump' },
  { op: 'gesture', kind: 'laugh' },
]);
save('ambassador', [
  { op: 'add_person', species: 'cephalopod', style: 'stylised', seed: 6, over: 'tunic', overColor: '#28406b', overTrim: '#d9b04c', bottom: 'trousers', bottomColor: '#1f2a40', shoes: 'boots', trims: { medals: '#d9b04c', sash: '#b8323f', epaulettes: '#d9b04c' } },
  { op: 'gesture', kind: 'wave' },
  { op: 'gesture', kind: 'talk' },
]);
// a finished head on the starter body, then the neck and head copied twice
const COAT = '#4a4350', DARK = '#322d38';
save('cerberus', [
  { op: 'new_skeleton', template: 'quadruped', flesh: true, body: 2, smooth: true, neckTaper: true },
  { op: 'add_creature_head', kind: 'dog', bone: 'head', size: 0.4, color: COAT, snoutColor: DARK, iris: '#ff9a2e', teeth: 'fangs', ears: 'pointed' },
  ...['rump', 'belly', 'chest', 'flesh:neck', ...['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot'].flatMap((b) => ['L', 'R'].map((k) => `flesh:${b}.${k}`)), ...[1, 2, 3, 4].map((i) => `flesh:tail_${i}`)].map((id) => ({ op: 'edit_shape', id, set: { color: COAT } })),
  ...['paw.L', 'paw.R', 'flesh:toes.L', 'flesh:toes.R', 'patch_chest', 'patch_belly'].map((id) => ({ op: 'edit_shape', id, set: { color: '#b06a3c' } })),
  { op: 'add_solid', name: 'collar', kind: 'torus', bone: 'neck', center: [0, 0.885, 0.705], radius: 0.112, thickness: 0.017, facing: [0, 0.7, 0.72], color: '#a3202c' },
  ...[[1, 40], [2, -40]].map(([i, turn]) => ({ op: 'copy_body', from: 'neck', as: `h${i + 1}`, move: [turn > 0 ? 0.075 : -0.075, -0.03, -0.03], turn, scale: 0.92, delay: 0.12 * i })),
]);
// a family: one duck, copied
const DOWN = { '#f7f5ef': '#ffd95c', '#ebe8df': '#f3c63f' };
save('duck_family', [
  ...base('duck'),
  ...[[0.03, -0.36, 0.56, 0.12], [-0.05, -0.61, 0.52, 0.27], [0.04, -0.84, 0.56, 0.4]].map(([x, z, scale, delay], i) => ({ op: 'copy_body', from: 'hips', as: `duckling${i + 1}`, move: [x, 0, z], scale, delay, recolor: DOWN })),
]);
// a realistic head and its moods: one op for the head, one for each mood
save('dragon_moods', [
  { op: 'settings', textures: 'bake', textureSize: 2048, detail: 0.012, maxTris: 9000 },
  { op: 'add_bone', name: 'root', head: [0, 0, -0.34], tail: [0, 0.3, -0.34], role: 'root' },
  { op: 'add_bone', name: 'neck1', parent: 'root', head: [0, 0.3, -0.34], tail: [0, 0.72, -0.36], role: 'neck' },
  { op: 'add_bone', name: 'neck2', parent: 'neck1', head: [0, 0.72, -0.36], tail: [0, 1, -0.16], role: 'neck' },
  { op: 'add_creature_head', style: 'real', kind: 'dragon', parent: 'neck2', size: 1, detail: 0.0105, front: [0, -0.32, 1], color: '#7a2f1f', jawColor: '#d9a878', horn: '#d9c08a', iris: '#ffb020' },
  { op: 'add_shape', id: 'neck', kind: 'loft', group: 'body', from: 'neck1.head', via: ['neck1.tail'], to: 'neck2.tail', sections: [[0, 0.341, 0.363], [0.5, 0.264, 0.286], [1, 0.209, 0.209]], bones: ['neck1', 'neck2'], color: '#7a2f1f', material: 'hide', blend: 0.05 },
  { op: 'add_clip', name: 'idle', duration: 4, keys: { neck2: [[0, [0, 0, 0]], [1, [1.5, 3, 0]], [2, [0, 0, 0]], [3, [1.5, -3, 0]], [4, [0, 0, 0]]], neck1: [[0, [0, 0, 0]], [2, [1.5, 0, 0]], [4, [0, 0, 0]]] }, interp: 'smooth' },
  { op: 'add_clip', name: 'roar', duration: 3, loop: false, keys: { neck1: [[0, [0, 0, 0]], [0.7, [-7, 0, 0]], [1.1, [7, 0, 0]], [2.2, [6, 0, 0]], [3, [0, 0, 0]]], neck2: [[0, [0, 0, 0]], [0.7, [-9, 0, 0]], [1.1, [5, 0, 0]], [2.2, [3, 0, 0]], [3, [0, 0, 0]]], jaw: [[0, 0], [0.7, 6], [1.1, 40], [1.9, 36], [2.7, 0], [3, 0]] }, interp: 'smooth' },
  { op: 'face_clip', mood: 'fury', into: 'roar', at: 0.35, in: 0.5, hold: 1.4, out: 0.6 },
  ...['snarl', 'frown', 'sneer', 'grin', 'worried', 'sad', 'surprised', 'sleepy'].map((mood) => ({ op: 'face_clip', mood, into: 'idle', name: mood })),
]);
// what moves by itself: a ball on a chain and a slack hose (add_rope)
const PILL = (l, r) => [90, 270].flatMap((a) => Array.from({ length: 9 }, (_, i) => { const t = ((a + i * 22.5) * Math.PI) / 180; return [Math.round(((a === 90 ? r - l : l - r) + r * Math.cos(t)) * 1e4) / 1e4, Math.round(r * Math.sin(t) * 1e4) / 1e4]; }));
const YEL = '#e8a51c', INK = '#2e3138', IRON = '#6b6f76';
save('wrecking_crane', [
  { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.9, 0], role: 'root' },
  { op: 'add_bone', name: 'turret', parent: 'root', head: [0, 1.02, 0], tail: [0, 2, 0] },
  { op: 'set_joint', bone: 'turret', type: 'hinge', axis: 'y', min: -180, max: 180 },
  // crawler tracks, deck, cab, engine and counterweight
  ...[1, -1].flatMap((x) => { const s = x > 0 ? 'L' : 'R'; return [
    { op: 'add_solid', name: `track.${s}`, kind: 'extrude', profile: PILL(1.65, 0.36), depth: 0.52, center: [1.05 * x, 0.36, 0], rotation: [0, 90, 0], bone: 'root', color: INK, material: 'rubber' },
    { op: 'add_solid', name: `track_frame.${s}`, kind: 'extrude', profile: PILL(1.4, 0.2), depth: 0.6, center: [1.05 * x, 0.36, 0], rotation: [0, 90, 0], bone: 'root', color: YEL, material: 'paint' },
    { op: 'add_solid', name: `wheels.${s}`, kind: 'cylinder', from: [1.3 * x, 0.38, -0.95], to: [1.39 * x, 0.38, -0.95], radius: 0.17, bone: 'root', color: IRON, material: 'iron', pattern: { count: 5, step: [0, 0, 0.475] } },
  ]; }),
  { op: 'add_solid', name: 'chassis', kind: 'box', size: [1.7, 0.36, 2], center: [0, 0.62, 0], chamfer: 0.06, bone: 'root', color: INK, material: 'iron' },
  { op: 'add_solid', name: 'ring', kind: 'cylinder', from: [0, 0.78, 0], to: [0, 1.02, 0], radius: 0.62, bone: 'root', color: IRON, material: 'steel' },
  { op: 'add_solid', name: 'deck', kind: 'box', size: [2, 0.24, 3], center: [0, 1.14, -0.35], chamfer: 0.05, bone: 'turret', color: INK, material: 'iron' },
  { op: 'add_solid', name: 'engine', kind: 'box', size: [1.9, 1.05, 1.35], center: [0, 1.76, -1], chamfer: 0.12, bone: 'turret', color: YEL, material: 'paint' },
  { op: 'add_solid', name: 'vents', kind: 'box', size: [1.96, 0.045, 0.8], center: [0, 1.62, -1], bone: 'turret', color: INK, material: 'matte', pattern: { count: 5, step: [0, 0.11, 0] } },
  { op: 'add_solid', name: 'counterweight', kind: 'box', size: [2.1, 0.95, 0.5], center: [0, 1.52, -1.92], round: 0.14, bone: 'turret', color: '#3c4048', material: 'iron' },
  { op: 'add_solid', name: 'exhaust', kind: 'tube', points: [[-0.6, 2.2, -1.3], [-0.6, 2.62, -1.3], [-0.6, 2.78, -1.46]], radii: [0.06, 0.06, 0.06], sides: 12, bone: 'turret', color: IRON, material: 'steel' },
  { op: 'add_solid', name: 'cab', kind: 'box', size: [0.82, 1.35, 1.2], center: [0.62, 1.94, 0.5], chamfer: 0.1, bone: 'turret', color: YEL, material: 'paint' },
  { op: 'add_solid', name: 'glass_front', kind: 'box', size: [0.62, 0.72, 0.03], center: [0.62, 2.14, 1.1], round: 0.012, bone: 'turret', color: '#1d2b36', material: 'gloss' },
  { op: 'add_solid', name: 'glass_side', kind: 'box', size: [0.03, 0.72, 0.82], center: [1.03, 2.14, 0.5], round: 0.012, bone: 'turret', color: '#1d2b36', material: 'gloss' },
  // the boom: four chords that meet at the tip, with rungs, and a stay back to the engine deck
  ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y], i) => ({ op: 'add_solid', name: `chord_${i + 1}`, kind: 'tube', points: [[-0.25 + 0.2 * x, 1.42 + 0.2 * y, 0.62 - 0.14 * y], [-0.25 + 0.07 * x, 5.9 + 0.07 * y, 4.4 - 0.06 * y]], radii: [0.045, 0.035], sides: 10, bone: 'turret', color: YEL, material: 'paint' })),
  ...Array.from({ length: 9 }, (_, i) => { const u = (i + 0.6) / 9.4, w = 0.2 - 0.13 * u, c = [-0.25, 1.42 + 4.48 * u, 0.62 + 3.78 * u], k = i % 2 ? 1 : -1; return [1, -1].map((y) => ({ op: 'add_solid', name: `rung_${i + 1}_${y > 0 ? 'top' : 'low'}`, kind: 'tube', points: [[c[0] - w * k, c[1] + w * y - 0.16, c[2] - 0.7 * w * y - 0.135], [c[0] + w * k, c[1] + w * y + 0.16, c[2] - 0.7 * w * y + 0.135]], radii: [0.022, 0.022], sides: 8, bone: 'turret', color: YEL, material: 'paint' })); }).flat(),
  { op: 'add_solid', name: 'boom_foot', kind: 'cylinder', from: [-0.62, 1.38, 0.6], to: [0.12, 1.38, 0.6], radius: 0.2, bone: 'turret', color: IRON, material: 'steel' },
  { op: 'add_solid', name: 'boom_head', kind: 'cylinder', from: [-0.4, 5.92, 4.42], to: [-0.1, 5.92, 4.42], radius: 0.17, bone: 'turret', color: IRON, material: 'steel' },
  { op: 'add_solid', name: 'stay', kind: 'tube', points: [[-0.25, 2.24, -1.45], [-0.25, 5.98, 4.36]], radii: [0.022, 0.022], sides: 8, bone: 'turret', color: INK, material: 'steel' },
  // the ball swings on its chain; the hose hangs between the deck and the boom
  { op: 'add_rope', name: 'chain', look: 'chain', from: { bone: 'turret', at: [-0.25, 5.76, 4.52] }, length: 2.5, radius: 0.028, width: 0.15, load: 60, hang: 1, drag: 0.12, color: '#4a4c52', avoid: false },
  { op: 'add_rope', name: 'hose', look: 'rope', from: { bone: 'turret', at: [-0.56, 1.6, 0.2] }, to: { bone: 'turret', at: [-0.42, 3.9, 2.66] }, slack: 1.12, radius: 0.03, color: '#1f2126', material: 'rubber', load: 0, drag: 0.5, avoid: false },
  { op: 'add_solid', name: 'ball', kind: 'sphere', center: [-0.25, 2.7, 4.52], radius: 0.5, segments: 40, smooth: true, bone: 'chain_12', color: '#565a62', material: 'iron' },
  { op: 'add_solid', name: 'ball_lug', kind: 'cylinder', from: [-0.25, 3.1, 4.52], to: [-0.25, 3.27, 4.52], radius: 0.09, bone: 'chain_12', color: IRON, material: 'steel' },
  { op: 'add_clip', name: 'swing', duration: 6, loop: true, interp: 'smooth', keys: { turret: [[0, 35], [1.3, -35], [3, -35], [4.3, 35], [6, 35]] } },
]);
// a body in the air: only the poses are keyed, airborne_clip works out the arc and the turn
const both = (bone, keys) => Object.fromEntries(['L', 'R'].map((k) => [`${bone}.${k}`, keys.map(([t, x, y = 0, z = 0]) => [t, [x, k === 'L' ? y : -y, k === 'L' ? z : -z]])]));
const T = [0, 0.45, 0.55, 0.62, 0.9, 1.2, 1.46, 1.62, 2.3], keys = (...v) => T.map((t, i) => [t, ...[v[i]].flat()]);
save('acrobat', [
  { op: 'add_person', style: 'stylised', seed: 3, sex: 'female', age: 24, hair: 'bun', top: 'tee', topColor: '#d8342c', bottom: 'leggings', bottomColor: '#23305e', shoes: 'sneakers', shoeColor: '#f2efe6' },
  { op: 'add_clip', name: 'somersault', duration: 2.3, loop: false, interp: 'smooth',
    root: [0, -0.25, -0.05, 0.085, 0.4, 0.4, -0.03, -0.25, 0].map((y, i) => [T[i], [0, y, 0]]),
    keys: { ...both('upperLeg', keys(0, -50, -24, 0, -112, -112, -18, -50, 0)), ...both('lowerLeg', keys(0, 100, 48, 4, 128, 128, 36, 100, 0)), ...both('foot', keys(0, -50, -18, 34, 30, 30, -18, -50, 0)),
      spine: [[0, [0, 0, 0]], [0.45, [14, 0, 0]], [0.62, [-4, 0, 0]], [0.9, [24, 0, 0]], [1.2, [24, 0, 0]], [1.46, [4, 0, 0]], [1.62, [14, 0, 0]], [2.3, [0, 0, 0]]],
      chest: [[0, [0, 0, 0]], [0.45, [12, 0, 0]], [0.62, [-6, 0, 0]], [0.9, [26, 0, 0]], [1.2, [26, 0, 0]], [1.46, [4, 0, 0]], [1.62, [12, 0, 0]], [2.3, [0, 0, 0]]],
      head: [[0, [0, 0, 0]], [0.45, [-16, 0, 0]], [0.62, [-8, 0, 0]], [0.9, [24, 0, 0]], [1.2, [20, 0, 0]], [1.46, [0, 0, 0]], [1.62, [-16, 0, 0]], [2.3, [0, 0, 0]]],
      ...both('upperArm', keys([0, 0, -50], [40, 0, -40], [-70, 0, -30], [-150, 0, -20], [-50, 0, -45], [-50, 0, -45], [-60, 0, 10], [-40, 0, -10], [0, 0, -50])), ...both('lowerArm', keys(-8, -10, -9, -8, -70, -70, -8, -12, -8)) } },
  { op: 'airborne_clip', clip: 'somersault', gravity: 9.81, from: 0.62, to: 1.46, spin: [300, 0, 0] },
]);
// skin one sees into: bones, a lit gut and a lure, painted as they show through
const FISH = [0.5, 0.26, 0.02, -0.24, -0.5, -0.74], spineY = 0.62, ray = (bone, pts) => ({ bones: [bone], points: pts });
save('lantern_fish', [
  { op: 'settings', textures: 'bake', textureSize: 1024, detail: 0.0075, maxTris: 14000, groupDetail: { eyes: 0.004 } },
  { op: 'add_skin', name: 'hide', kind: 'bare', size: 0.02, rough: 0.25 },
  { op: 'add_bone', name: 'root', head: [0, spineY, 0.02], tail: [0, spineY + 0.1, 0.02], role: 'root' },
  { op: 'add_bone', name: 'chest', parent: 'root', head: [0, spineY, 0.02], tail: [0, spineY, 0.26], role: 'spine' },
  { op: 'add_bone', name: 'head', parent: 'chest', head: [0, spineY, 0.26], tail: [0, spineY - 0.01, 0.6], role: 'head' },
  ...[1, 2, 3].map((i) => ({ op: 'add_bone', name: `spine_${i}`, parent: i > 1 ? `spine_${i - 1}` : 'root', head: [0, spineY, FISH[i + 1]], tail: [0, spineY, FISH[i + 2]], role: 'spine' })),
  { op: 'add_bone', name: 'jaw', parent: 'head', head: [0, spineY - 0.1, 0.34], tail: [0, spineY - 0.12, 0.6], role: 'jaw' },
  { op: 'set_joint', bone: 'jaw', type: 'hinge', axis: 'x', min: 0, max: 40, kind: 'mouth' },
  { op: 'add_shape', id: 'body', kind: 'loft', from: [0, spineY, 0.63], to: [0, spineY, -0.78], sections: [[0, 0.02, 0.02], [0.05, 0.075, 0.07], [0.18, 0.12, 0.17], [0.36, 0.135, 0.225], [0.55, 0.1, 0.17], [0.78, 0.045, 0.075], [0.93, 0.022, 0.045], [1, 0.012, 0.04]], bones: ['head', 'chest', 'spine_1', 'spine_2', 'spine_3'], color: '#d9b6b4', material: 'hide' },
  { op: 'add_shape', id: 'chin', kind: 'loft', from: [0, spineY - 0.1, 0.3], to: [0, spineY - 0.055, 0.665], sections: [[0, 0.07, 0.06], [0.5, 0.08, 0.05], [0.9, 0.055, 0.034], [1, 0.02, 0.016]], bones: ['jaw'], color: '#e6cdc6', material: 'hide', group: 'chin', blend: 0.02 },
  { op: 'add_shape', id: 'mouth', kind: 'ellipsoid', mode: 'subtract', bone: 'head', center: [0, spineY - 0.078, 0.56], radii: [0.12, 0.022, 0.16] },
  ...[1, -1].flatMap((x) => { const s = x > 0 ? 'L' : 'R'; return [
    { op: 'add_solid', name: `eye.${s}`, kind: 'sphere', center: [0.088 * x, spineY + 0.045, 0.45], radius: 0.046, segments: 32, smooth: true, bone: 'head', color: '#0d1216', material: 'gloss' },
    { op: 'add_solid', name: `eye_ring.${s}`, kind: 'torus', center: [0.1 * x, spineY + 0.046, 0.452], radius: 0.041, thickness: 0.007, facing: [x, 0.05, 0.25], segments: 36, smooth: true, bone: 'head', color: '#7be8d2', material: 'glow', glow: 0.8 },
    ...[0, 1, 2, 3, 4].map((i) => ({ op: 'add_solid', name: `tooth_${i + 1}.${s}`, kind: 'tube', points: [[(0.066 - 0.011 * i) * x, spineY - 0.07, 0.46 + 0.04 * i], [(0.07 - 0.011 * i) * x, spineY - 0.035, 0.468 + 0.04 * i], [(0.066 - 0.011 * i) * x, spineY - 0.005 + 0.012 * (i % 2), 0.462 + 0.04 * i]], radii: [0.0075, 0.0055, 0], sides: 8, smooth: true, bone: 'jaw', color: '#f3efe2', material: 'bone' })),
    { op: 'add_bone', name: `pectoral.${s}`, parent: 'chest', head: [0.125 * x, spineY - 0.06, 0.16], tail: [0.28 * x, spineY - 0.11, 0.02], role: 'fin' },
    { op: 'add_membrane', name: `fan.${s}`, rays: [0, 1, 2, 3, 4].map((i) => ray(`pectoral.${s}`, [[0.12 * x, spineY - 0.05 - 0.013 * i, 0.16], [0.19 * x, spineY - 0.02 - 0.034 * i, 0.09 - 0.008 * i], [0.25 * x, spineY + 0.005 - 0.056 * i, 0 - 0.008 * Math.abs(i - 2)]])), edge: 'points', edgeDepth: 0.12, colors: ['#c98f98', '#e9c9c6', '#f4e6e0'], veinColor: '#7be8d2', glow: 0.5, glowOn: 'veins', opacity: [0.9, 0.5], through: 1, textureSize: 512, across: 4, along: 8 },
  ]; }),
  { op: 'add_membrane', name: 'sail', rays: [0, 1, 2, 3, 4, 5, 6].map((i) => { const u = i / 6, z = 0.14 - 0.62 * u, y = spineY + 0.215 - 0.155 * u ** 1.15, h = 0.04 + 0.2 * Math.sin(Math.PI * (0.18 + 0.72 * u)); return ray(z > 0.02 ? 'chest' : z > -0.24 ? 'spine_1' : 'spine_2', [[0, y - 0.03, z], [0, y + h * 0.5, z - 0.05], [0, y + h, z - 0.13]]); }), edge: 'points', edgeDepth: 0.16, colors: ['#c98f98', '#e9c9c6', '#f4e6e0'], veinColor: '#7be8d2', glow: 0.5, glowOn: 'veins', opacity: [0.9, 0.5], through: 1, textureSize: 1024, across: 4, along: 8 },
  { op: 'add_bone', name: 'tail_1', parent: 'spine_3', head: [0, spineY, -0.74], tail: [0, spineY, -0.98], role: 'fin' },
  { op: 'add_membrane', name: 'tail', rays: [-3, -2, -1, 0, 1, 2, 3].map((i) => ray('tail_1', [[0, spineY + 0.011 * i, -0.755], [0, spineY + 0.055 * i, -0.88], [0, spineY + 0.098 * i, -0.99 - 0.035 * Math.abs(i)]])), edge: 'scallop', edgeDepth: 0.12, colors: ['#c98f98', '#e9c9c6', '#f4e6e0'], veinColor: '#7be8d2', glow: 0.5, glowOn: 'veins', opacity: [0.9, 0.5], through: 1, textureSize: 512, across: 4, along: 8 },
  // the lure: a stalk of three bones that trails behind every move
  ...[[0, [0, 0.79, 0.34], [0, 0.98, 0.46]], [1, [0, 0.98, 0.46], [0, 1.02, 0.64]], [2, [0, 1.02, 0.64], [0, 0.93, 0.79]]].map(([i, head, tail]) => ({ op: 'add_bone', name: `lure_${i + 1}`, parent: i ? `lure_${i}` : 'head', head, tail })),
  { op: 'add_solid', name: 'stalk', kind: 'tube', points: [[0, 0.74, 0.32], [0, 0.98, 0.46], [0, 1.02, 0.64], [0, 0.93, 0.79]], radii: [0.016, 0.009, 0.007, 0.006], sides: 10, rings: 8, smooth: true, bones: ['lure_1', 'lure_2', 'lure_3'], color: '#d9b6b4', material: 'hide' },
  { op: 'add_solid', name: 'lamp', kind: 'sphere', center: [0, 0.905, 0.805], radius: 0.034, segments: 24, smooth: true, bone: 'lure_3', color: '#ffc95a', material: 'glow', glow: 1 },
  { op: 'add_spring', bones: ['lure_1', 'lure_2', 'lure_3'], stiffness: 0.35, damping: 0.25 },
  { op: 'add_insides', material: 'hide', depth: 0.028, flesh: '#e08a80', skeleton: { color: '#8f4f52', ribs: ['chest', 'spine_1', 'spine_2'], ribReach: 140 }, veins: { color: '#8f1f3a', size: 0.09 }, organs: [
    { name: 'heart', points: [[0, spineY - 0.08, 0.27], [0, spineY - 0.1, 0.2]], radius: [0.045, 0.03], color: '#ff6a4a', glow: 1.4, light: 0.5, phase: [0.1, 0.2] },
    { name: 'gut', points: [[0, spineY - 0.07, 0.13], [0.03, spineY - 0.1, 0.02], [-0.03, spineY - 0.06, -0.08], [0, spineY - 0.03, -0.2]], radius: [0.05, 0.062, 0.05, 0.025], color: '#46f0cf', glow: 1.5, light: 1.6, phase: [0.25, 0.6] },
    { name: 'cord', points: [[0, spineY, -0.28], [0, spineY, -0.5], [0, spineY, -0.72]], radius: [0.016, 0.012, 0.008], color: '#46f0cf', glow: 1.2, light: 0.5, phase: [0.62, 1] },
  ] },
  { op: 'add_clip', name: 'swim', duration: 3, interp: 'smooth', keys: { ...Object.fromEntries([['chest', 3, 0.5], ['head', 4, 0.6], ['spine_1', 7, 0], ['spine_2', 12, -0.12], ['spine_3', 16, -0.25], ['tail_1', 20, -0.38]].map(([b, a, lag]) => [b, Array.from({ length: 9 }, (_, i) => [i * 0.375, [0, Math.round(a * Math.sin(2 * Math.PI * (i / 8 + lag)) * 100) / 100, 0]])])), ...both('pectoral', [[0, 0, 0, 0], [0.75, 0, -14, 16], [1.5, 0, 0, 0], [2.25, 0, -14, 16], [3, 0, 0, 0]]), jaw: [[0, 2], [1.5, 12], [3, 2]] } },
  { op: 'glow_clip', clip: 'swim', level: 0.55, waves: [{ t: 0.2, dur: 1.6, width: 0.16, gain: 1.6 }] },
]);
// a whale at rest in a bank of cloud, with cloud for breath
save('cloud_whale', [
  ...base('whale'),
  { op: 'add_bone', name: 'sky', head: [0, 0, 0], tail: [0, 0.6, 0] },
  { op: 'add_cloud', name: 'bank', style: 'cumulus', at: [0, -1.1, 0.4], size: [10.5, 3.1, 15], on: 'sky', color: '#fff4e6', shade: '#9fa6cf', seed: 4 },
  { op: 'add_cloud', name: 'breath', style: 'wisp', points: [[0, 4.1, 4.62], [0, 5.3, 4.5], [0, 6.5, 4.0], [0, 7.3, 3.1]], radius: [0.16, 0.42, 0.75, 0.5], on: 'spout', color: '#ffffff', shade: '#c9d2ec', seed: 2 },
]);
