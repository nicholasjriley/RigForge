// Ground gesture demos: writes models/gx_ground_*.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/ground.mjs            all demos
//   node tools/gestures/demos/ground.mjs prints     only demos whose name contains "prints"
// The rigs are exported for the tests (dogTrot, ikBiped, cart, puddle...).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replay } from '../../../core/ops.js';
import * as rigs from '../rigs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const models = path.resolve(here, '../../../models');

export const walk = () => rigs.humanoidWalk();
export const dogTrot = () => [...rigs.quadruped(), { op: 'procedural_clip', kind: 'trot', name: 'walk' }];

// a humanoid on IK legs (feet kept level) with a gait_clip walk: travel:true moves the root (planted feet still in the
// world), travel:false walks in place
export const ikBiped = (travel = true) => [...rigs.humanoid(),
  { op: 'add_ik', name: 'leg.L', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'], orient: 'bind', pole: [0.15, 0.5, 1], mirror: true },
  { op: 'gait_clip', pattern: 'biped', duration: 1.0, travel }];

// a little go-kart: a body with four hinge wheels (rubber tyres, painted hubs)
export function cart() {
  const ops = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.15, 0] },
    { op: 'add_bone', name: 'body', parent: 'root', head: [0, 0.32, 0], tail: [0, 0.32, 0.5] },
    { op: 'add_solid', name: 'tub', kind: 'box', center: [0, 0.3, 0], size: [0.62, 0.14, 1.2], chamfer: 0.03, bone: 'body', color: '#2f7fd1', material: 'paint' },
    { op: 'add_solid', name: 'seat', kind: 'box', center: [0, 0.45, -0.22], size: [0.38, 0.2, 0.3], chamfer: 0.04, bone: 'body', color: '#1d1f22', material: 'leather' },
    { op: 'add_solid', name: 'nosecone', kind: 'box', center: [0, 0.33, 0.62], size: [0.5, 0.1, 0.16], chamfer: 0.03, bone: 'body', color: '#f2c12e', material: 'paint' },
    { op: 'add_solid', name: 'wheel_bar', kind: 'cylinder', from: [0, 0.45, 0.25], to: [0, 0.62, 0.15], radius: 0.015, bone: 'body', color: '#30343a', material: 'metal' },
    { op: 'add_solid', name: 'steer', kind: 'revolve', from: [0, 0.62, 0.15], to: [0, 0.64, 0.14], profile: [[0.09, 0], [0.11, 0], [0.11, 0.02], [0.09, 0.02]], segments: 20, bone: 'body', color: '#30343a', material: 'rubber' },
  ];
  for (const [side, x] of [['L', 1], ['R', -1]]) for (const [fr, z] of [['f', 0.45], ['r', -0.45]]) {
    const w = `wheel_${fr}.${side}`, x0 = 0.33 * x, x1 = 0.47 * x;
    ops.push({ op: 'add_bone', name: w, parent: 'body', head: [x0, 0.16, z], tail: [x1, 0.16, z] },
      { op: 'set_joint', bone: w, type: 'hinge', axis: 'x' },
      { op: 'add_solid', name: `${w}_tyre`, kind: 'revolve', from: [x0, 0.16, z], to: [x1, 0.16, z], profile: [[0.07, 0], [0.15, 0], [0.16, 0.015], [0.16, 0.125], [0.15, 0.14], [0.07, 0.14]], segments: 26, bone: w, color: '#222326', material: 'rubber' },
      { op: 'add_solid', name: `${w}_hub`, kind: 'cylinder', from: [x0 + 0.01 * x, 0.16, z], to: [x1 - 0.01 * x, 0.16, z], radius: 0.075, segments: 16, bone: w, color: '#d9542b', material: 'paint' },
      { op: 'add_solid', name: `${w}_spoke`, kind: 'box', center: [x1 - 0.005 * x, 0.2, z], size: [0.012, 0.08, 0.02], bone: w, color: '#e8e2d0', material: 'paint', pattern: { count: 4, axis: 'x', center: [x1, 0.16, z] } });
  }
  return ops;
}

export const DEMOS = {
  // the rigs alone (no gesture): what check and glbcheck say before a ground gesture is added
  base_walk: () => walk(),
  base_dog: () => dogTrot(),
  base_ik: () => ikBiped(true),
  base_cart: () => [...cart(), { op: 'beat_clip', name: 'idle', duration: 1, beats: [{ bone: 'body', rotate: [0, 0, 0], at: [0, 1] }] }],
  prints: () => [...walk(), { op: 'gesture', kind: 'footprints', into: 'walk' }],
  prints_trail: () => [...walk(), { op: 'gesture', kind: 'footprints', into: 'walk', duration: 3.3, stay: 2.4 }],
  prints_ik: () => [...ikBiped(true), { op: 'gesture', kind: 'footprints', into: 'walk' }],
  prints_ik_inplace: () => [...ikBiped(false), { op: 'gesture', kind: 'footprints', into: 'walk', style: 'bare' }],
  prints_dog: () => [...dogTrot(), { op: 'gesture', kind: 'footprints', into: 'walk' }],
  squash: () => [...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk' }], // the default: cartoon shoes
  squash_shoe: () => [...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk', mode: 'shoe' }],
  squash_flesh: () => [...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk', mode: 'flesh' }],
  dust: () => [...walk(), { op: 'gesture', kind: 'dust_puff', into: 'walk' }],
  dust_dog: () => [...dogTrot(), { op: 'gesture', kind: 'dust_puff', into: 'walk' }],
  mud: () => [...walk(), { op: 'gesture', kind: 'mud_splat', into: 'walk' }],
  mud_prints: () => [...walk(), { op: 'gesture', kind: 'mud_splat', into: 'walk', field: false }], // muddy prints and clods on a bare floor
  splash: () => [...walk(), { op: 'gesture', kind: 'splash_step', into: 'walk' }],
  splash_dog: () => [...dogTrot(), { op: 'gesture', kind: 'splash_step', into: 'walk' }],
  snow: () => [...walk(), { op: 'gesture', kind: 'snow_prints', into: 'walk' }],
  snow_dog: () => [...dogTrot(), { op: 'gesture', kind: 'snow_prints', into: 'walk' }],
  thud: () => [...walk(), { op: 'gesture', kind: 'thud', into: 'walk', weight: 1.5 }],
  thud_giant: () => [...walk(), { op: 'gesture', kind: 'thud', into: 'walk', weight: 2, cracks: true }],
  thud_dog: () => [...dogTrot(), { op: 'gesture', kind: 'thud', into: 'walk' }],
  sink: () => [...walk(), { op: 'gesture', kind: 'sink', into: 'walk' }],
  sink_dog: () => [...dogTrot(), { op: 'gesture', kind: 'sink', into: 'walk' }],
  sink_ik: () => [...ikBiped(false), { op: 'gesture', kind: 'sink', into: 'walk' }],
  skid: () => [...cart(), { op: 'gesture', kind: 'skid' }],
  skid_feet: () => [...rigs.humanoid(), { op: 'gesture', kind: 'skid' }],
  stomp: () => [...rigs.humanoid(), { op: 'gesture', kind: 'stomp' }],
  stomp_giant: () => [...rigs.humanoid(), { op: 'gesture', kind: 'stomp', weight: 2 }],
  stomp_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'stomp' }],
  burnout: () => [...cart(), { op: 'gesture', kind: 'burnout' }],
  burnout_mud: () => [...cart(), { op: 'gesture', kind: 'burnout', color: '#3b2a1a', rate: 1.5 }],
  grass: () => [...walk(), { op: 'gesture', kind: 'grass_step', into: 'walk' }],
  grass_dog: () => [...dogTrot(), { op: 'gesture', kind: 'grass_step', into: 'walk' }],
  grass_ik: () => [...ikBiped(true), { op: 'gesture', kind: 'grass_step', into: 'walk' }],
  skid_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'skid' }],
  stomp_fast: () => [...rigs.humanoid(), { op: 'gesture', kind: 'stomp', speed: 2 }],
  tracks: () => [...cart(), { op: 'gesture', kind: 'tyre_tracks' }],
  tracks_snow: () => [...cart(), { op: 'gesture', kind: 'tyre_tracks', ground: 'snow', velocity: 2.5 }],
  leaves: () => [...walk(), { op: 'gesture', kind: 'leaf_kick', into: 'walk' }],
  leaves_dog: () => [...dogTrot(), { op: 'gesture', kind: 'leaf_kick', into: 'walk' }],
  sticky: () => [...walk(), { op: 'gesture', kind: 'sticky_step', into: 'walk' }],
  sticky_gum_ik: () => [...ikBiped(false), { op: 'gesture', kind: 'sticky_step', into: 'walk', goo: 'gum', strands: 3 }],
  sticky_tar_dog: () => [...dogTrot(), { op: 'gesture', kind: 'sticky_step', into: 'walk', goo: 'tar' }],
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  for (const [k, f] of Object.entries(DEMOS)) {
    if (only.length && !only.some((o) => k.includes(o))) continue;
    const name = `gx_ground_${k}`, ops = f();
    const { results } = replay(ops);
    const r = results.at(-1) || {};
    fs.writeFileSync(path.join(models, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
    console.log(`${name}: ${r.duration ?? "-"}s${r.warn ? ' WARN ' + JSON.stringify(r.warn) : ''} ${(r.notes || []).join(' | ')}`);
  }
}
