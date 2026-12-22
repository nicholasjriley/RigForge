// Goblin family demos: writes models/gx_goblin_<kind>.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/goblin.mjs            all
//   node tools/gestures/demos/goblin.mjs cackle     one
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// a small hunched goblin: humanoid template, big head, long arms, short legs, long ears (ear.L -> earTip.L),
// a hooked nose bone, a jaw with teeth, yellow eyes, rag clothes
export function goblinRig() {
  const skin = '#5d8a30', dark = '#4f7428', rag = '#7a5634', rag2 = '#5a4030';
  return [
    { op: 'new_skeleton', template: 'humanoid', flesh: true, params: { height: 0.95, headSize: 1.7, legLength: 0.8, armLength: 1.25, neckLength: 0.7, shoulderWidth: 0.95 } },
    // bones: jaw, nose, long ears with floppy tips
    { op: 'add_bone', name: 'jaw', parent: 'head', head: [0, 0.808, 0.02], tail: [0, 0.772, 0.1] },
    { op: 'add_bone', name: 'nose', parent: 'head', head: [0, 0.842, 0.082], tail: [0, 0.808, 0.172] },
    { op: 'add_bone', name: 'ear.L', parent: 'head', head: [0.066, 0.858, -0.005], tail: [0.155, 0.9, -0.03], mirror: true },
    { op: 'add_bone', name: 'earTip.L', parent: 'ear.L', head: [0.155, 0.9, -0.03], tail: [0.245, 0.93, -0.06], mirror: true },
    // skin and rags
    ...['head', 'flesh:neck', 'flesh:lowerArm.L', 'flesh:lowerArm.R', 'flesh:hand.L', 'flesh:hand.R'].map((id) => ({ op: 'edit_shape', id, set: { color: skin, material: 'skin' } })),
    { op: 'edit_shape', id: 'head', set: { center: { at: 'head@0.42', offset: [0, 0, 0.008] }, radii: [0.084, 0.082, 0.08] } },
    ...['chest', 'belly', 'flesh:shoulder.L', 'flesh:shoulder.R', 'flesh:upperArm.L', 'flesh:upperArm.R'].map((id) => ({ op: 'edit_shape', id, set: { color: rag, material: 'cloth' } })),
    { op: 'edit_shape', id: 'belly', set: { radii: [0.08, 0.07, 0.075], center: { at: 'spine.mid', offset: [0, -0.005, 0.018] } } },
    ...['pelvis', 'flesh:upperLeg.L', 'flesh:upperLeg.R'].map((id) => ({ op: 'edit_shape', id, set: { color: rag2, material: 'cloth' } })),
    ...['flesh:lowerLeg.L', 'flesh:lowerLeg.R', 'flesh:foot.L', 'flesh:foot.R', 'flesh:toes.L', 'flesh:toes.R'].map((id) => ({ op: 'edit_shape', id, set: { color: skin, material: 'skin' } })),
    { op: 'edit_shape', id: 'flesh:foot.L', set: { radius: [0.03, 0.021] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:toes.L', set: { radius: [0.021, 0.012] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:hand.L', set: { radius: [0.024, 0.018] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:upperArm.L', set: { radius: [0.027, 0.021] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:lowerArm.L', set: { radius: [0.021, 0.018] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:upperLeg.L', set: { radius: [0.042, 0.031] }, mirror: true },
    { op: 'edit_shape', id: 'flesh:lowerLeg.L', set: { radius: [0.03, 0.022] }, mirror: true },
    // face: brow ridge, cheeks, a hooked nose, a dark mouth line, big yellow eyes with slit pupils
    { op: 'add_shape', id: 'brow.L', kind: 'capsule', from: { at: 'head.head', offset: [0.008, 0.125, 0.082] }, to: { at: 'head.head', offset: [0.058, 0.14, 0.064] }, radius: 0.013, color: dark, material: 'skin', bone: 'head', mirror: true },
    { op: 'add_shape', id: 'cheek.L', kind: 'sphere', center: { at: 'head.head', offset: [0.045, 0.07, 0.062] }, radius: 0.03, color: skin, material: 'skin', bone: 'head', mirror: true },
    { op: 'add_shape', id: 'nose', kind: 'capsule', from: 'nose.head', to: 'nose.tail', radius: [0.022, 0.009], color: skin, material: 'skin', bone: 'nose', blend: 0.015 },
    { op: 'add_shape', id: 'nose_hook', kind: 'sphere', center: { at: 'nose.tail', offset: [0, -0.006, -0.004] }, radius: 0.011, color: dark, material: 'skin', bone: 'nose' },
    { op: 'add_shape', id: 'jaw', kind: 'ellipsoid', center: { at: 'jaw@0.55', offset: [0, -0.008, -0.01] }, radii: [0.062, 0.03, 0.05], color: skin, material: 'skin', bone: 'jaw', group: 'jaw' },
    { op: 'add_shape', id: 'chin', kind: 'sphere', center: { at: 'jaw.tail', offset: [0, -0.018, -0.008] }, radius: 0.02, color: skin, material: 'skin', bone: 'jaw', group: 'jaw' },
    { op: 'add_shape', id: 'mouth', kind: 'ellipsoid', center: { at: 'head.head', offset: [0, 0.052, 0.082] }, radii: [0.05, 0.016, 0.03], color: '#3a1218', mode: 'paint', bone: 'head' },
    { op: 'edit_shape', id: 'eye.L', set: { radius: 0.019, color: '#f3d84a', material: 'gloss', emissive: '#a08a10', glow: 0.25, center: { at: 'head@0.5', offset: [0.036, 0.016, 0.07] } }, mirror: true },
    { op: 'add_shape', id: 'pupil.L', kind: 'ellipsoid', center: { at: 'head@0.5', offset: [0.04, 0.017, 0.087] }, radii: [0.0035, 0.011, 0.004], color: '#140c08', material: 'gloss', bone: 'head', mirror: true },
    // ears: flat leaves, pink inside
    { op: 'add_shape', id: 'ear.L', kind: 'ellipsoid', center: 'ear.L.mid', radii: [0.055, 0.03, 0.011], rotation: [0, 15, 25], color: skin, material: 'skin', bone: 'ear.L', blend: 0.02, mirror: true },
    { op: 'add_shape', id: 'earTip.L', kind: 'ellipsoid', center: { at: 'earTip.L@0.45' }, radii: [0.06, 0.019, 0.0115], rotation: [0, 18, 18], color: skin, material: 'skin', bone: 'earTip.L', blend: 0.02, mirror: true },
    { op: 'add_shape', id: 'earIn.L', kind: 'ellipsoid', center: { at: 'ear.L.mid', offset: [0, 0, 0.006] }, radii: [0.045, 0.018, 0.006], rotation: [0, 15, 25], color: '#c07a6a', mode: 'paint', bone: 'ear.L', mirror: true },
    // teeth (solids on the jaw and head), a belt and a rag skirt
    { op: 'add_solid', name: 'fang.L', kind: 'cone', from: { at: 'jaw.tail', offset: [0.028, 0.002, -0.02] }, to: { at: 'jaw.tail', offset: [0.03, 0.03, -0.024] }, radius: 0.0065, color: '#efe6c8', material: 'bone', bone: 'jaw', mirror: true },
    { op: 'add_solid', name: 'tooth', kind: 'cone', from: { at: 'head.head', offset: [0.012, 0.05, 0.096] }, to: { at: 'head.head', offset: [0.012, 0.034, 0.096] }, radius: 0.006, color: '#efe6c8', material: 'bone', bone: 'head' },
    { op: 'add_shape', id: 'belt', kind: 'torus', center: { at: 'hips.tail', offset: [0, 0, 0.008] }, radius: 0.072, thickness: 0.011, color: '#3b2a1c', material: 'leather', bone: 'hips' },
    { op: 'add_shape', id: 'skirt', kind: 'loft', from: { at: 'hips.tail', offset: [0, 0.005, 0.005] }, to: { at: 'hips.head', offset: [0, -0.07, 0.005] }, sections: [[0, 0.08, 0.068], [1, 0.11, 0.09]], folds: { count: 7, depth: 0.12, from: 0.3, to: 1 }, color: rag2, material: 'cloth', bones: ['hips', 'upperLeg.L', 'upperLeg.R'] },
  ];
}

const kinds = {
  rig: [], // the goblin alone: the baseline for check
  cackle: [{ op: 'gesture', kind: 'cackle' }],
  hand_rub: [{ op: 'gesture', kind: 'hand_rub' }],
  sniff: [{ op: 'gesture', kind: 'sniff' }],
  twitch: [{ op: 'gesture', kind: 'twitch' }],
  ear_flick: [{ op: 'gesture', kind: 'ear_flick' }],
  head_tilt: [{ op: 'gesture', kind: 'head_tilt' }],
  gnaw: [{ op: 'gesture', kind: 'gnaw' }],
  tiptoe: [{ op: 'gesture', kind: 'tiptoe' }],
  tiptoe_walk: [{ op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'tiptoe', into: 'walk' }],
  scurry: [{ op: 'gesture', kind: 'scurry' }],
  pounce: [{ op: 'gesture', kind: 'pounce' }],
  tantrum: [{ op: 'gesture', kind: 'tantrum' }],
  peek: [{ op: 'gesture', kind: 'peek' }],
  gloat: [{ op: 'gesture', kind: 'gloat' }],
  itch: [{ op: 'gesture', kind: 'itch' }, { op: 'gesture', kind: 'itch', where: 'butt', side: 'L', name: 'itch_butt' }, { op: 'gesture', kind: 'itch', where: 'belly', name: 'itch_belly' }],
  fidget: [{ op: 'gesture', kind: 'fidget' }],
  cower: [{ op: 'gesture', kind: 'cower' }],
  victory_jig: [{ op: 'gesture', kind: 'victory_jig' }],
  grovel: [{ op: 'gesture', kind: 'grovel' }],
  gnaw_bare: [{ op: 'gesture', kind: 'gnaw', food: false }], // empty fists (for a prop of your own)
  scurry_walk: [{ op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'scurry', into: 'walk' }],
  pounce_far: [{ op: 'gesture', kind: 'pounce', distance: 0.6, wiggles: 0 }],
};

// the same gestures on the plain humanoid template (no ears, jaw or nose): they must still read
const human = [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'gesture', kind: 'hand_rub' }, { op: 'gesture', kind: 'gloat' }, { op: 'gesture', kind: 'tiptoe' }, { op: 'gesture', kind: 'pounce' }, { op: 'gesture', kind: 'itch' }, { op: 'gesture', kind: 'cower' }, { op: 'gesture', kind: 'victory_jig' }, { op: 'gesture', kind: 'grovel' }];

export function writeDemos(only = []) {
  const out = [];
  if (!only.length || only.includes('humanoid')) { fs.writeFileSync(path.join(root, 'models', 'gx_goblin_humanoid.rig.json'), JSON.stringify({ format: 'rig-forge/1', name: 'gx_goblin_humanoid', ops: human }, null, 1)); out.push('gx_goblin_humanoid'); }
  for (const [k, ops] of Object.entries(kinds)) {
    if (only.length && !only.includes(k)) continue;
    const name = `gx_goblin_${k}`, file = path.join(root, 'models', `${name}.rig.json`);
    fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name, ops: [...goblinRig(), ...ops] }, null, 1));
    out.push(name);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(writeDemos(process.argv.slice(2)).join('\n'));
