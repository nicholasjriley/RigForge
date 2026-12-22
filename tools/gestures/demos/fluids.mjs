// Fluids gesture demos: writes models/gx_fluids_*.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/fluids.mjs            all demos
//   node tools/gestures/demos/fluids.mjs boil       only demos whose name contains "boil"
// The rigs are exported too (pot, barrel, jug, fountainBowl, bucket, cart) for the tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replay } from '../../../core/ops.js';
import * as rigs from '../rigs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const models = path.resolve(here, '../../../models');

// ---------------------------------------------------------------- a cooking pot on a little stove, with a lid and handles
// pot bone: from the pot's floor (inside) to its rim; lid: a separate bone resting on the rim.
export function pot({ lid = true, fire = true } = {}) {
  const ops = [
    { op: 'add_bone', name: 'stove', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'stove_box', kind: 'box', center: [0, 0.15, 0], size: [0.56, 0.3, 0.56], chamfer: 0.02, bone: 'stove', color: '#2d3036', material: 'iron' },
    { op: 'add_solid', name: 'stove_ring', kind: 'revolve', from: [0, 0.3, 0], to: [0, 0.32, 0], profile: [[0.1, 0], [0.15, 0], [0.15, 0.02], [0.1, 0.02]], segments: 24, bone: 'stove', color: '#1b1c20', material: 'iron' },
    { op: 'add_bone', name: 'pot', parent: 'stove', head: [0, 0.335, 0], tail: [0, 0.56, 0] },
    // a pot shell: revolve profile [radius, height] from the base, open at the top (outer wall, rim, inner wall)
    { op: 'add_solid', name: 'pot_shell', kind: 'revolve', from: [0, 0.32, 0], to: [0, 0.56, 0], segments: 32, bone: 'pot', color: '#8c4a2f', material: 'metal',
      profile: [[0, 0], [0.19, 0], [0.205, 0.015], [0.205, 0.235], [0.215, 0.24], [0.19, 0.24], [0.19, 0.02], [0, 0.02]] },
  ];
  for (const x of [1, -1]) ops.push({ op: 'add_solid', name: `pot_handle${x > 0 ? 'L' : 'R'}`, kind: 'box', center: [0.24 * x, 0.52, 0], size: [0.07, 0.025, 0.09], round: 0.01, bone: 'pot', color: '#1d1f22', material: 'iron' });
  if (lid) ops.push(
    { op: 'add_bone', name: 'lid', parent: 'pot', head: [0, 0.56, 0], tail: [0, 0.64, 0] },
    { op: 'add_solid', name: 'lid_dome', kind: 'revolve', from: [0, 0.555, 0], to: [0, 0.62, 0], segments: 32, bone: 'lid', color: '#9a9ea6', material: 'chrome',
      profile: [[0, 0.045], [0.08, 0.04], [0.16, 0.022], [0.212, 0.006], [0.212, 0], [0, 0.012]] },
    { op: 'add_solid', name: 'lid_knob', kind: 'sphere', center: [0, 0.615, 0], radius: 0.022, segments: 14, bone: 'lid', color: '#1d1f22', material: 'plastic' },
  );
  if (fire) ops.push({ op: 'add_solid', name: 'flame', kind: 'revolve', from: [0, 0.3, 0], to: [0, 0.335, 0], profile: [[0.13, 0], [0.145, 0], [0.11, 0.03], [0.1, 0.03]], segments: 24, bone: 'stove', color: '#3fa0ff', emissive: 'self', glow: 2 });
  return ops;
}

// ---------------------------------------------------------------- a wooden barrel on its end (leak: a hole near the bottom)
export function barrel() {
  return [
    { op: 'add_bone', name: 'barrel', head: [0, 0, 0], tail: [0, 0.9, 0] },
    { op: 'add_solid', name: 'barrel_body', kind: 'revolve', from: [0, 0, 0], to: [0, 0.9, 0], segments: 24, bone: 'barrel', color: '#9a6a3c', material: 'wood',
      profile: [[0, 0], [0.26, 0], [0.31, 0.2], [0.33, 0.45], [0.31, 0.7], [0.26, 0.9], [0, 0.9]] },
    ...[0.08, 0.32, 0.58, 0.82].map((y, i) => ({ op: 'add_solid', name: `barrel_hoop${i}`, kind: 'revolve', from: [0, y, 0], to: [0, y + 0.03, 0], segments: 24, bone: 'barrel', color: '#3a3d42', material: 'iron',
      profile: [[0, 0], [0.272 + 0.06 * Math.sin((Math.PI * (y + 0.015)) / 0.9) + 0.006, 0], [0.272 + 0.06 * Math.sin((Math.PI * (y + 0.015)) / 0.9) + 0.006, 0.03], [0, 0.03]] })),
    { op: 'add_solid', name: 'barrel_plug', kind: 'cylinder', from: [0, 0.25, 0.3], to: [0, 0.25, 0.33], radius: 0.014, bone: 'barrel', color: '#221a12', material: 'wood' },
  ];
}
// ---------------------------------------------------------------- a garden fountain: basin, pedestal, a spout on top
export function fountainBowl() {
  return [
    { op: 'add_bone', name: 'basin', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'basin_wall', kind: 'revolve', from: [0, 0, 0], to: [0, 0.3, 0], segments: 40, bone: 'basin', color: '#b9b3a6', material: 'stone',
      profile: [[0, 0], [0.9, 0], [0.95, 0.25], [0.95, 0.3], [0.86, 0.3], [0.84, 0.06], [0, 0.06]] },
    { op: 'add_solid', name: 'basin_water', kind: 'cylinder', from: [0, 0.06, 0], to: [0, 0.22, 0], radius: 0.85, segments: 40, bone: 'basin', color: '#3d8fc4', material: 'gloss', rough: 0.05 },
    { op: 'add_bone', name: 'pedestal', parent: 'basin', head: [0, 0.22, 0], tail: [0, 0.75, 0] },
    { op: 'add_solid', name: 'pedestal_col', kind: 'revolve', from: [0, 0.2, 0], to: [0, 0.75, 0], segments: 24, bone: 'pedestal', color: '#c9c3b6', material: 'stone',
      profile: [[0, 0], [0.14, 0], [0.08, 0.1], [0.06, 0.4], [0.16, 0.5], [0.07, 0.55], [0, 0.55]] },
    { op: 'add_bone', name: 'spout', parent: 'pedestal', head: [0, 0.75, 0], tail: [0, 0.8, 0] },
    { op: 'add_solid', name: 'spout_cap', kind: 'cylinder', from: [0, 0.74, 0], to: [0, 0.8, 0], radius: 0.03, tipRadius: 0.018, bone: 'spout', color: '#b08a4a', material: 'gold' },
  ];
}
// ---------------------------------------------------------------- a stone fish on a plinth that spits an arc
export function fishStatue() {
  return [
    { op: 'add_bone', name: 'plinth', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_solid', name: 'plinth_box', kind: 'box', center: [0, 0.25, 0], size: [0.3, 0.5, 0.3], chamfer: 0.02, bone: 'plinth', color: '#a8a296', material: 'stone' },
    { op: 'add_bone', name: 'fish', parent: 'plinth', head: [0, 0.62, -0.1], tail: [0, 0.68, 0.12] },
    { op: 'add_solid', name: 'fish_body', kind: 'sphere', center: [0, 0.64, 0], radius: 0.13, segments: 20, bone: 'fish', color: '#5f9e8f', material: 'stone' },
    { op: 'add_solid', name: 'fish_tail', kind: 'cone', from: [0, 0.62, -0.1], to: [0, 0.6, -0.26], radius: 0.03, tipRadius: 0.1, segments: 4, bone: 'fish', color: '#5f9e8f', material: 'stone' },
    { op: 'add_solid', name: 'fish_lips', kind: 'cylinder', from: [0, 0.69, 0.1], to: [0, 0.71, 0.15], radius: 0.035, tipRadius: 0.025, segments: 12, bone: 'fish', color: '#4c8577', material: 'stone' },
    { op: 'add_bone', name: 'spout', parent: 'fish', head: [0, 0.7, 0.12], tail: [0, 0.71, 0.15] },
  ];
}
// ---------------------------------------------------------------- underwater staging: a sandy floor, a see-through
// body of water and its surface round a swimmer (bubbles), so it reads as underwater and the frame holds the rise
export function waterTank({ size = [0.8, 0.62, 0.9], center = [0, 0, 0] } = {}) {
  const [w, h, d] = size, [cx, cy, cz] = center;
  return [
    { op: 'add_bone', name: 'tank', head: [cx, cy - 0.02, cz - d / 2 - 0.05], tail: [cx, cy - 0.02, cz - d / 2 + 0.05] },
    { op: 'add_solid', name: 'tank_sand', kind: 'box', center: [cx, cy - 0.009, cz], size: [w, 0.024, d], bone: 'tank', color: '#c8b48a', material: 'matte' },
    { op: 'add_solid', name: 'tank_water', kind: 'box', center: [cx, cy + h / 2, cz], size: [w, h, d], bone: 'tank', color: '#2f7fb8', material: 'gloss', rough: 0.1, opacity: 0.13 },
    { op: 'add_solid', name: 'tank_surface', kind: 'box', center: [cx, cy + h - 0.003, cz], size: [w, 0.006, d], bone: 'tank', color: '#8fd0f5', material: 'gloss', rough: 0.05, opacity: 0.35 },
    ...[[-0.25, 0.22], [0.25, -0.28], [0.15, 0.32]].map(([x, z], i) => ({ op: 'add_solid', name: `tank_pebble${i}`, kind: 'sphere', center: [cx + x, cy + 0.01, cz + z], radius: 0.035 - i * 0.007, segments: 10, bone: 'tank', color: '#8a8478', material: 'stone' })),
  ];
}
// ---------------------------------------------------------------- a person holding a jug out to the side (pour)
export function jugHolder() {
  return [
    ...rigs.humanoid(),
    { op: 'add_bone', name: 'jug', parent: 'hand.R', head: 'hand.R.tail', tail: [-0.8, 1.12, 0.02] },
    { op: 'add_solid', name: 'jug_body', kind: 'revolve', from: [-0.8, 0.86, 0.06], to: [-0.8, 1.08, 0.06], segments: 20, bone: 'jug', color: '#d8d2c4', material: 'ceramic',
      profile: [[0, 0], [0.07, 0], [0.09, 0.06], [0.085, 0.15], [0.06, 0.2], [0.065, 0.22], [0, 0.22]] },
    { op: 'add_solid', name: 'jug_band', kind: 'revolve', from: [-0.8, 0.95, 0.06], to: [-0.8, 0.97, 0.06], segments: 20, bone: 'jug', color: '#3d6fb0', material: 'ceramic', profile: [[0.084, 0], [0.091, 0], [0.091, 0.02], [0.084, 0.02]] },
    { op: 'add_bone', name: 'spout', parent: 'jug', head: [-0.8, 1.04, 0.13], tail: [-0.8, 1.08, 0.19] },
    { op: 'add_solid', name: 'spout_lip', kind: 'cone', from: [-0.8, 1.03, 0.11], to: [-0.8, 1.08, 0.19], radius: 0.03, tipRadius: 0.015, segments: 12, bone: 'spout', color: '#d8d2c4', material: 'ceramic' },
  ];
}

// ---------------------------------------------------------------- a bucket of water on the floor (slosh shoves it)
export function bucket() {
  return [
    { op: 'add_bone', name: 'bucket', head: [0, 0, 0], tail: [0, 0.32, 0] },
    { op: 'add_solid', name: 'bucket_shell', kind: 'revolve', from: [0, 0, 0], to: [0, 0.32, 0], segments: 28, bone: 'bucket', color: '#9aa3ad', material: 'metal',
      profile: [[0, 0], [0.15, 0], [0.19, 0.32], [0.2, 0.33], [0.18, 0.33], [0.14, 0.015], [0, 0.015]] },
    { op: 'add_solid', name: 'bucket_band', kind: 'revolve', from: [0, 0.22, 0], to: [0, 0.24, 0], segments: 28, bone: 'bucket', color: '#6a737d', material: 'metal', profile: [[0.176, 0], [0.186, 0], [0.188, 0.02], [0.178, 0.02]] },
  ];
}
// ---------------------------------------------------------------- a person carrying a bucket on a walk (slosh into walk)
export function bucketCarrier() {
  // a small pail hanging under the right hand (its tip is the grip), with a wire bail arching fore and aft over it
  const x = -0.776, y0 = 0.62, y1 = 0.83, gy = 0.975, rr = 0.1, bail = [];
  for (let k = 0; k < 8; k++) {
    const a0 = (Math.PI * k) / 8, a1 = (Math.PI * (k + 1)) / 8, P = (a) => [x, Math.round((y1 + (gy - y1) * Math.sin(a)) * 1e4) / 1e4, Math.round(rr * 1.04 * Math.cos(a) * 1e4) / 1e4];
    bail.push({ op: 'add_solid', name: `bucket_bail${k}`, kind: 'cylinder', from: P(a0), to: P(a1), radius: 0.004, bone: 'bucket', color: '#3a3d42', material: 'iron' });
  }
  return [
    ...rigs.humanoidWalk(),
    { op: 'add_bone', name: 'bucket', parent: 'hand.R', head: [x, y0, 0], tail: [x, y1, 0] },
    { op: 'add_solid', name: 'bucket_shell', kind: 'revolve', from: [x, y0, 0], to: [x, y1, 0], segments: 24, bone: 'bucket', color: '#9aa3ad', material: 'metal',
      profile: [[0, 0], [0.08, 0], [0.1, 0.21], [0.108, 0.215], [0.096, 0.215], [0.076, 0.012], [0, 0.012]] },
    ...bail,
    { op: 'add_solid', name: 'bucket_grip', kind: 'cylinder', from: [x, gy, -0.025], to: [x, gy, 0.025], radius: 0.009, bone: 'bucket', color: '#5b3a22', material: 'wood' },
  ];
}

const DEMOS = {
  drip: () => [...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tap.tail', floor: 0.02 }],
  boil: () => [...pot({ lid: false }), { op: 'gesture', kind: 'boil' }],
  boil_brew: () => [...pot({ lid: false }), { op: 'gesture', kind: 'boil', heat: 'rolling', color: '#7bd13a', steamColor: '#c8f59a' }],
  boil_lid: () => [...pot(), { op: 'gesture', kind: 'boil' }],
  boil_goop: () => [...pot({ lid: false }), { op: 'gesture', kind: 'boil', heat: 'goop' }],
  leak: () => [...barrel(), { op: 'gesture', kind: 'leak', from: 'barrel@0.28' }],
  fountain: () => [...fountainBowl(), { op: 'gesture', kind: 'fountain', height: 0.45 }],
  fountain_ring: () => [...fountainBowl(), { op: 'gesture', kind: 'fountain', mode: 'ring', floor: 0.22, height: 0.25 }],
  fountain_arc: () => [...fishStatue(), { op: 'gesture', kind: 'fountain', mode: 'arc', height: 0.3 }],
  pour: () => [...jugHolder(), { op: 'gesture', kind: 'pour' }],
  splash: () => [{ op: 'add_bone', name: 'marker', head: [0, 0, -0.6], tail: [0, 0.3, -0.6] }, { op: 'gesture', kind: 'splash', at: [0, 0.002, 0], height: 0.18 }],
  splash_walk: () => [...rigs.humanoidWalk(), { op: 'gesture', kind: 'splash', into: 'walk', color: '#5a3b22' }],
  sweat: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'sweat', into: 'idle' }],
  sweat_walk: () => [...rigs.humanoidWalk(), { op: 'gesture', kind: 'sweat', into: 'walk' }],
  sweat_anime: () => [...rigs.humanoid(), { op: 'gesture', kind: 'sweat', mode: 'anime' }],
  drool: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'drool', into: 'idle' }],
  drool_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'drool', color: '#e6f0ff' }],
  sneeze: () => [...rigs.humanoid(), { op: 'gesture', kind: 'sneeze' }],
  sneeze_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'sneeze' }],
  sneeze_idle: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'sneeze', into: 'idle' }],
  bubbles: () => [{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }, ...waterTank(), { op: 'gesture', kind: 'bubbles', base: 'swim', name: 'swim_bubbles', duration: 3, surface: 0.62 }],
  slosh: () => [...bucket(), { op: 'gesture', kind: 'slosh' }],
  slosh_walk: () => [...bucketCarrier(), { op: 'gesture', kind: 'slosh', into: 'walk', color: '#6b3f1f' }],
  ooze: () => [{ op: 'gesture', kind: 'ooze' }],
  ooze_line: () => [{ op: 'gesture', kind: 'ooze', path: 'line', color: '#b04cff', size: 0.12 }],
  shake_off: () => [...rigs.humanoid(), { op: 'gesture', kind: 'shake_off' }],
  shake_off_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'shake_off', color: '#8a6a44' }],
  soaked: () => [...rigs.humanoidWalk(), { op: 'gesture', kind: 'soaked', into: 'walk' }],
  soaked_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'soaked' }],
  snot_bubble: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'snot_bubble', into: 'idle' }],
  snot_bubble_dog: () => [...rigs.quadruped(), { op: 'gesture', kind: 'snot_bubble', color: '#9be05a', breaths: 4 }],
  tears: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'tears', into: 'idle' }],
  tears_waterfall: () => [...rigs.humanoid(), { op: 'gesture', kind: 'tears', mode: 'waterfall' }],
  geyser: () => [{ op: 'gesture', kind: 'geyser' }],
  geyser_toxic: () => [...rigs.humanoid(), { op: 'gesture', kind: 'geyser', at: [0.9, 0, 0.3], color: '#b8e05a', steamColor: '#d8f5b0' }],
  bubbles_diver:() => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'bubbles', into: 'idle', surface: 2.6 }],
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  for (const [k, f] of Object.entries(DEMOS)) {
    if (only.length && !only.some((o) => k.includes(o))) continue;
    const name = `gx_fluids_${k}`, ops = f();
    const t0 = Date.now();
    const { results } = replay(ops);
    const r = results.at(-1);
    fs.writeFileSync(path.join(models, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
    console.log(`${name}: ${r.duration}s ${Date.now() - t0}ms bones+${r.addedBones?.length ?? 0}${r.warn ? ' WARN ' + JSON.stringify(r.warn) : ''} ${(r.notes || []).join(' | ')}`);
  }
}
