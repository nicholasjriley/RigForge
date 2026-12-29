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
