// Air gesture demos: writes models/gx_air_*.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/air.mjs            all demos
//   node tools/gestures/demos/air.mjs smoke      only demos whose name contains "smoke"
// The little rigs are exported for the tests (cottage, campfire, vent, flagpole, wizard, teslaCoil, grinder, tree...).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replay } from '../../../core/ops.js';
import * as rigs from '../rigs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const models = path.resolve(here, '../../../models');

// ---------------------------------------------------------------- a cottage with a brick chimney on the roof
export function cottage() {
  return [
    { op: 'add_bone', name: 'house', head: [0, 0, 0], tail: [0, 1.2, 0] },
    { op: 'add_solid', name: 'walls', kind: 'box', center: [0, 0.6, 0], size: [1.6, 1.2, 1.2], bone: 'house', color: '#d9c9a8', material: 'stone' },
    { op: 'add_solid', name: 'roof', kind: 'extrude', profile: [[-0.95, 0], [0.95, 0], [0, 0.75]], depth: 1.4, center: [0, 1.2, 0], bone: 'house', color: '#8a3b2a', material: 'wood' },
    { op: 'add_solid', name: 'door', kind: 'box', center: [0, 0.42, 0.61], size: [0.34, 0.84, 0.04], bone: 'house', color: '#5a3a22', material: 'wood' },
    { op: 'add_solid', name: 'window', kind: 'box', center: [0.5, 0.7, 0.61], size: [0.3, 0.3, 0.03], bone: 'house', color: '#ffd77a', emissive: 'self', glow: 0.8 },
    { op: 'add_bone', name: 'chimney', parent: 'house', head: [0.45, 1.35, -0.2], tail: [0.45, 2.05, -0.2] },
    { op: 'add_solid', name: 'chimney_stack', kind: 'box', center: [0.45, 1.65, -0.2], size: [0.26, 0.8, 0.26], bone: 'chimney', color: '#9a4a36', material: 'stone' },
    { op: 'add_solid', name: 'chimney_cap', kind: 'box', center: [0.45, 2.04, -0.2], size: [0.32, 0.06, 0.32], bone: 'chimney', color: '#6b3226', material: 'stone' },
  ];
}
// ---------------------------------------------------------------- a campfire: a teepee of logs in a ring of stones
export function campfire() {
  const ops = [
    { op: 'add_bone', name: 'ground', head: [0, 0, 0], tail: [0, 0.05, 0] },
    { op: 'add_solid', name: 'ash', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.015, 0], radius: 0.3, segments: 24, bone: 'ground', color: '#2b2622', material: 'matte' },
    { op: 'add_bone', name: 'fire', parent: 'ground', head: [0, 0.02, 0], tail: [0, 0.1, 0] },
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * Math.PI + 0.3, x = Math.cos(a), z = Math.sin(a);
    ops.push({ op: 'add_solid', name: `log${i}`, kind: 'cylinder', from: [x * 0.24, 0.03, z * 0.24], to: [x * 0.03, 0.3, z * 0.03], radius: 0.035, segments: 8, bone: 'fire', color: i % 2 ? '#5b3a20' : '#4a2e18', material: 'wood' });
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 2 * Math.PI, x = Math.cos(a), z = Math.sin(a);
    ops.push({ op: 'add_solid', name: `stone${i}`, kind: 'sphere', center: [x * 0.38, 0.04, z * 0.38], radius: 0.05 + 0.012 * Math.sin(i * 2.3), segments: 7, bone: 'ground', color: i % 3 ? '#77736c' : '#8e8a82', material: 'stone' });
  }
  return ops;
}
// ---------------------------------------------------------------- a candle on a saucer
export function candle() {
  return [
    { op: 'add_bone', name: 'candle', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_solid', name: 'saucer', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.012, 0], radius: 0.07, segments: 24, bone: 'candle', color: '#b08a4a', material: 'gold' },
    { op: 'add_solid', name: 'wax', kind: 'cylinder', from: [0, 0.01, 0], to: [0, 0.18, 0], radius: 0.025, segments: 18, bone: 'candle', color: '#f2ead8', material: 'ceramic' },
    { op: 'add_bone', name: 'wick', parent: 'candle', head: [0, 0.18, 0], tail: [0, 0.195, 0] },
    { op: 'add_solid', name: 'wick_s', kind: 'cylinder', from: [0, 0.178, 0], to: [0, 0.195, 0], radius: 0.002, bone: 'wick', color: '#222222' },
  ];
}

// ---------------------------------------------------------------- a steam pipe out of the floor with a valve and an angled vent
export function steamPipe() {
  return [
    { op: 'add_bone', name: 'pipe', head: [0, 0, 0], tail: [0, 0.7, 0] },
    { op: 'add_solid', name: 'pipe_s', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.7, 0], radius: 0.05, bone: 'pipe', color: '#6f7a80', material: 'metal' },
    { op: 'add_solid', name: 'pipe_flange', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.03, 0], radius: 0.11, bone: 'pipe', color: '#4a5257', material: 'iron' },
    { op: 'add_solid', name: 'valve_wheel', kind: 'revolve', from: [0.06, 0.45, 0], to: [0.08, 0.45, 0], profile: [[0.07, 0], [0.085, 0], [0.085, 0.02], [0.07, 0.02]], segments: 18, bone: 'pipe', color: '#b8312a', material: 'paint' },
    { op: 'add_bone', name: 'vent', parent: 'pipe', head: [0, 0.7, 0], tail: [0.12, 0.82, 0] },
    { op: 'add_solid', name: 'vent_s', kind: 'cylinder', from: [0, 0.68, 0], to: [0.12, 0.82, 0], radius: 0.045, tipRadius: 0.035, bone: 'vent', color: '#8a959b', material: 'brushed' },
    { op: 'add_solid', name: 'vent_lip', kind: 'cylinder', from: [0.11, 0.81, 0], to: [0.125, 0.825, 0], radius: 0.045, bone: 'vent', color: '#4a5257', material: 'iron' },
  ];
}
// ---------------------------------------------------------------- a bench grinder on a stand (sparks fly off the front of the wheel)
export function grinder() {
  return [
    { op: 'add_bone', name: 'stand', head: [0, 0, 0], tail: [0, 0.85, 0] },
    { op: 'add_solid', name: 'stand_leg', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.85, 0], radius: 0.04, bone: 'stand', color: '#3b6e4a', material: 'paint' },
    { op: 'add_solid', name: 'stand_foot', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.03, 0], radius: 0.22, bone: 'stand', color: '#2e5a3c', material: 'paint' },
    { op: 'add_solid', name: 'motor', kind: 'cylinder', from: [-0.12, 0.95, 0], to: [0.12, 0.95, 0], radius: 0.08, bone: 'stand', color: '#3b6e4a', material: 'paint' },
    { op: 'add_solid', name: 'motor_base', kind: 'box', center: [0, 0.87, 0], size: [0.2, 0.06, 0.14], bone: 'stand', color: '#2e5a3c', material: 'paint' },
    { op: 'add_bone', name: 'grinder', parent: 'stand', head: [0.2, 0.95, 0], tail: [0.2, 0.95, 0.1] },
    { op: 'add_solid', name: 'grinder_wheel', kind: 'cylinder', from: [0.18, 0.95, 0], to: [0.22, 0.95, 0], radius: 0.1, segments: 24, bone: 'grinder', color: '#9a958c', material: 'stone' },
    { op: 'add_solid', name: 'grinder_guard', kind: 'revolve', from: [0.17, 0.95, 0], to: [0.23, 0.95, 0], degrees: 200, profile: [[0.11, 0], [0.12, 0], [0.12, 0.06], [0.11, 0.06]], segments: 16, bone: 'grinder', color: '#3b6e4a', material: 'paint' },
  ];
}
// ---------------------------------------------------------------- an anvil on a stump
export function anvil() {
  return [
    { op: 'add_bone', name: 'stump', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_solid', name: 'stump_s', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.5, 0], radius: 0.2, segments: 14, bone: 'stump', color: '#6b4a2c', material: 'wood' },
    { op: 'add_bone', name: 'anvil', parent: 'stump', head: [0, 0.5, 0], tail: [0, 0.76, 0] },
    { op: 'add_solid', name: 'anvil_body', kind: 'extrude', profile: [[-0.18, 0], [0.18, 0], [0.12, 0.12], [0.26, 0.18], [0.3, 0.26], [-0.34, 0.26], [-0.2, 0.18], [-0.12, 0.12]], depth: 0.14, center: [0, 0.5, 0], bone: 'anvil', color: '#3a3d42', material: 'iron' },
  ];
}
// ---------------------------------------------------------------- a little tractor with an upright exhaust stack
export function tractor() {
  const ops = [
    { op: 'add_bone', name: 'body', head: [0, 0.45, -0.3], tail: [0, 0.45, 0.5] },
    { op: 'add_solid', name: 'hood', kind: 'box', center: [0, 0.55, 0.25], size: [0.42, 0.34, 0.6], round: 0.04, bone: 'body', color: '#c8342a', material: 'paint' },
    { op: 'add_solid', name: 'cab', kind: 'box', center: [0, 0.72, -0.22], size: [0.5, 0.6, 0.4], round: 0.03, bone: 'body', color: '#c8342a', material: 'paint' },
    { op: 'add_solid', name: 'roof', kind: 'box', center: [0, 1.05, -0.22], size: [0.6, 0.05, 0.5], bone: 'body', color: '#eeeeee', material: 'paint' },
    { op: 'add_bone', name: 'exhaust', parent: 'body', head: [0.13, 0.72, 0.4], tail: [0.13, 1.08, 0.4] },
    { op: 'add_solid', name: 'exhaust_pipe', kind: 'cylinder', from: [0.13, 0.7, 0.4], to: [0.13, 1.08, 0.4], radius: 0.03, bone: 'exhaust', color: '#2a2a2e', material: 'iron' },
  ];
  for (const [x, z, r] of [[0.3, -0.25, 0.32], [-0.3, -0.25, 0.32], [0.26, 0.42, 0.18], [-0.26, 0.42, 0.18]]) ops.push({ op: 'add_solid', name: `wheel_${x > 0 ? 'L' : 'R'}${z > 0 ? 'f' : 'b'}`, kind: 'cylinder', from: [x - 0.06 * Math.sign(x), r, z], to: [x + 0.06 * Math.sign(x), r, z], radius: r, segments: 18, bone: 'body', color: '#1e1e22', material: 'rubber' });
  return ops;
}
// ---------------------------------------------------------------- a pipe smoker: a mouth bone pointing forward, and a pipe with a bowl
export function smoker() {
  return [
    ...rigs.humanoidIdle(),
    { op: 'add_bone', name: 'mouth', parent: 'head', head: [0, 1.635, 0.04], tail: [0, 1.64, 0.1] },
    { op: 'add_bone', name: 'pipe', parent: 'head', head: [0.03, 1.63, 0.12], tail: [0.05, 1.6, 0.25] },
    { op: 'add_solid', name: 'pipe_stem', kind: 'cylinder', from: [0.03, 1.63, 0.1], to: [0.05, 1.6, 0.25], radius: 0.007, bone: 'pipe', color: '#2a1c12', material: 'wood' },
    { op: 'add_solid', name: 'pipe_bowl', kind: 'cylinder', from: [0.05, 1.59, 0.25], to: [0.05, 1.65, 0.25], radius: 0.022, tipRadius: 0.026, bone: 'pipe', color: '#5a3820', material: 'wood' },
  ];
}

// ---------------------------------------------------------------- a wizard holding a wand out (sparkle; arcs between the hands)
export function wizard({ idle = true } = {}) {
  return [
    ...(idle ? rigs.humanoidIdle() : rigs.humanoid()),
    { op: 'add_bone', name: 'wand', parent: 'hand.R', head: 'hand.R.tail', tail: [-0.86, 1.22, 0.12] },
    { op: 'add_solid', name: 'wand_stick', kind: 'cylinder', from: 'hand.R.tail', to: [-0.86, 1.22, 0.12], radius: 0.008, tipRadius: 0.005, bone: 'wand', color: '#4a2e1a', material: 'wood' },
    { op: 'add_solid', name: 'wand_tip', kind: 'sphere', center: [-0.86, 1.22, 0.12], radius: 0.012, bone: 'wand', color: '#ffe9a0', emissive: 'self', glow: 1 },
  ];
}
// ---------------------------------------------------------------- a pair of tesla-coil towers with ball electrodes
export function teslaCoils() {
  const ops = [];
  for (const [x, nm] of [[-0.45, 'L'], [0.45, 'R']]) ops.push(
    { op: 'add_bone', name: `coil.${nm}`, head: [x, 0, 0], tail: [x, 0.8, 0] },
    { op: 'add_solid', name: `coil_base.${nm}`, kind: 'cylinder', from: [x, 0, 0], to: [x, 0.08, 0], radius: 0.12, bone: `coil.${nm}`, color: '#2b2d33', material: 'iron' },
    { op: 'add_solid', name: `coil_wind.${nm}`, kind: 'cylinder', from: [x, 0.08, 0], to: [x, 0.62, 0], radius: 0.06, bone: `coil.${nm}`, color: '#b8732f', material: 'metal' },
    { op: 'add_solid', name: `coil_torus.${nm}`, kind: 'revolve', from: [x, 0.62, 0], to: [x, 0.7, 0], profile: [[0.04, 0.04], [0.09, 0], [0.14, 0.04], [0.09, 0.08]], segments: 24, bone: `coil.${nm}`, color: '#c9ccd2', material: 'chrome' },
    { op: 'add_bone', name: `electrode.${nm}`, parent: `coil.${nm}`, head: [x, 0.8, 0], tail: [x - Math.sign(x) * 0.06, 0.84, 0] },
    { op: 'add_solid', name: `electrode_ball.${nm}`, kind: 'sphere', center: [x - Math.sign(x) * 0.06, 0.84, 0], radius: 0.035, bone: `electrode.${nm}`, color: '#d8dbe0', material: 'chrome' },
    { op: 'add_solid', name: `electrode_rod.${nm}`, kind: 'cylinder', from: [x, 0.7, 0], to: [x - Math.sign(x) * 0.06, 0.84, 0], radius: 0.01, bone: `electrode.${nm}`, color: '#c9ccd2', material: 'chrome' },
  );
  return ops;
}
// ---------------------------------------------------------------- a flagpole on a little plinth
export function flagpole() {
  return [
    { op: 'add_bone', name: 'flagpole', head: [0, 0, 0], tail: [0, 2.2, 0] },
    { op: 'add_solid', name: 'plinth', kind: 'box', center: [0, 0.06, 0], size: [0.3, 0.12, 0.3], bone: 'flagpole', color: '#a8a296', material: 'stone' },
    { op: 'add_solid', name: 'pole', kind: 'cylinder', from: [0, 0, 0], to: [0, 2.2, 0], radius: 0.022, bone: 'flagpole', color: '#d8dade', material: 'brushed' },
    { op: 'add_solid', name: 'finial', kind: 'sphere', center: [0, 2.23, 0], radius: 0.035, bone: 'flagpole', color: '#d4a640', material: 'gold' },
  ];
}
// ---------------------------------------------------------------- a stylised tree: a trunk and a round canopy
export function tree({ color = '#c8682a' } = {}) {
  return [
    { op: 'add_bone', name: 'trunk', head: [0, 0, 0], tail: [0, 1.5, 0] },
    { op: 'add_solid', name: 'trunk_s', kind: 'cylinder', from: [0, 0, 0], to: [0, 1.55, 0], radius: 0.12, tipRadius: 0.07, segments: 10, bone: 'trunk', color: '#5a3d26', material: 'wood' },
    { op: 'add_bone', name: 'canopy', parent: 'trunk', head: [0, 1.5, 0], tail: [0, 2.1, 0] },
    { op: 'add_solid', name: 'canopy_a', kind: 'sphere', center: [0, 2.0, 0], radius: 0.6, segments: 12, bone: 'canopy', color, material: 'matte' },
    { op: 'add_solid', name: 'canopy_b', kind: 'sphere', center: [0.38, 1.82, 0.12], radius: 0.4, segments: 10, bone: 'canopy', color, material: 'matte' },
    { op: 'add_solid', name: 'canopy_c', kind: 'sphere', center: [-0.36, 1.85, -0.1], radius: 0.42, segments: 10, bone: 'canopy', color, material: 'matte' },
  ];
}
// ---------------------------------------------------------------- an old sock on a bin lid (stink)
export function stinkySock() {
  return [
    { op: 'add_bone', name: 'bin', head: [0, 0, 0], tail: [0, 0.55, 0] },
    { op: 'add_solid', name: 'bin_body', kind: 'revolve', from: [0, 0, 0], to: [0, 0.55, 0], profile: [[0, 0], [0.2, 0], [0.24, 0.55], [0, 0.55]], segments: 20, bone: 'bin', color: '#5d6a70', material: 'metal' },
    { op: 'add_solid', name: 'bin_lid', kind: 'cylinder', from: [0, 0.55, 0], to: [0, 0.58, 0], radius: 0.26, segments: 20, bone: 'bin', color: '#4a555a', material: 'metal' },
    { op: 'add_bone', name: 'sock', parent: 'bin', head: [0, 0.58, 0], tail: [0, 0.64, 0] },
    { op: 'add_solid', name: 'sock_leg', kind: 'cylinder', from: [-0.08, 0.6, 0], to: [0.06, 0.6, 0], radius: 0.03, bone: 'sock', color: '#d8d0b0', material: 'cloth' },
    { op: 'add_solid', name: 'sock_foot', kind: 'cylinder', from: [0.06, 0.6, 0], to: [0.07, 0.6, 0.12], radius: 0.03, bone: 'sock', color: '#d8d0b0', material: 'cloth' },
    { op: 'add_solid', name: 'sock_toe', kind: 'sphere', center: [0.07, 0.6, 0.12], radius: 0.032, bone: 'sock', color: '#8a7a50', material: 'cloth' },
  ];
}
// ---------------------------------------------------------------- an empty attic: a floor board, a chair (dust motes need nothing)
export function attic() {
  return [
    { op: 'add_bone', name: 'room', head: [0, 0, 0], tail: [0, 0.45, 0] },
    { op: 'add_solid', name: 'floor', kind: 'box', center: [0, -0.02, 0], size: [2, 0.04, 1.4], bone: 'room', color: '#6b4a30', material: 'wood' },
    { op: 'add_solid', name: 'seat', kind: 'box', center: [0.3, 0.45, 0], size: [0.42, 0.05, 0.42], bone: 'room', color: '#7a5636', material: 'wood' },
    { op: 'add_solid', name: 'back', kind: 'box', center: [0.3, 0.75, -0.19], size: [0.42, 0.6, 0.04], bone: 'room', color: '#7a5636', material: 'wood' },
    ...[[0.12, 0.18], [0.48, 0.18], [0.12, -0.18], [0.48, -0.18]].map(([x, z], i) => ({ op: 'add_solid', name: `leg${i}`, kind: 'box', center: [x, 0.22, z], size: [0.04, 0.44, 0.04], bone: 'room', color: '#5a3d26', material: 'wood' })),
    { op: 'add_bone', name: 'rafter', parent: 'room', head: [0, 0.45, 0], tail: [0, 1.6, 0] },
  ];
}

// ---------------------------------------------------------------- a toy rocket flying sideways (thruster)
export function rocket() {
  const ops = [
    { op: 'add_bone', name: 'body', head: [-0.5, 1, 0], tail: [0.5, 1, 0] },
    { op: 'add_solid', name: 'hull', kind: 'revolve', from: [-0.5, 1, 0], to: [0.6, 1, 0], profile: [[0.15, 0], [0.17, 0.1], [0.17, 0.7], [0.11, 0.95], [0, 1.1]], segments: 20, bone: 'body', color: '#e8e4dc', material: 'paint' },
    { op: 'add_solid', name: 'band', kind: 'cylinder', from: [0.12, 1, 0], to: [0.18, 1, 0], radius: 0.173, segments: 20, bone: 'body', color: '#c8342a', material: 'paint' },
    { op: 'add_solid', name: 'porthole', kind: 'sphere', center: [0.28, 1, 0.15], radius: 0.045, bone: 'body', color: '#7fc8ff', material: 'gloss' },
    { op: 'add_bone', name: 'engine', parent: 'body', head: [-0.48, 1, 0], tail: [-0.56, 1, 0] },
    { op: 'add_solid', name: 'engine_bell', kind: 'cone', from: [-0.5, 1, 0], to: [-0.58, 1, 0], radius: 0.07, tipRadius: 0.1, segments: 16, bone: 'engine', color: '#4a4f56', material: 'iron' },
  ];
  for (const [c, sz] of [[[-0.36, 1.2, 0], [0.24, 0.1, 0.015]], [[-0.36, 0.8, 0], [0.24, 0.1, 0.015]], [[-0.36, 1, 0.2], [0.24, 0.015, 0.1]], [[-0.36, 1, -0.2], [0.24, 0.015, 0.1]]]) ops.push({ op: 'add_solid', name: `fin${ops.length}`, kind: 'box', center: c, size: sz, bone: 'body', color: '#c8342a', material: 'paint' });
  return ops;
}
// ---------------------------------------------------------------- a humanoid with a jetpack on its back (nozzle pointing down)
export function jetpacker() {
  return [
    ...rigs.humanoidIdle(),
    { op: 'add_solid', name: 'pack', kind: 'box', center: [0, 1.3, -0.16], size: [0.26, 0.32, 0.1], round: 0.03, bone: 'chest', color: '#8a8f96', material: 'metal' },
    { op: 'add_bone', name: 'jetpack', parent: 'chest', head: [0, 1.2, -0.2], tail: [0, 1.1, -0.2] },
    { op: 'add_solid', name: 'jet_nozzle', kind: 'cone', from: [0, 1.16, -0.2], to: [0, 1.1, -0.2], radius: 0.03, tipRadius: 0.042, segments: 14, bone: 'jetpack', color: '#3a3d42', material: 'iron' },
  ];
}
// ---------------------------------------------------------------- a walker carrying a torch in the right hand
export function torchWalker() {
  return [
    ...rigs.humanoidWalk(),
    { op: 'add_bone', name: 'torch', parent: 'hand.R', head: 'hand.R.tail', tail: [-0.8, 1.2, 0.05] },
    { op: 'add_solid', name: 'torch_stick', kind: 'cylinder', from: 'hand.R.tail', to: [-0.8, 1.2, 0.05], radius: 0.02, bone: 'torch', color: '#5a3a22', material: 'wood' },
    { op: 'add_solid', name: 'torch_head', kind: 'cylinder', from: [-0.792, 1.15, 0.038], to: [-0.8, 1.2, 0.05], radius: 0.03, bone: 'torch', color: '#3a2a1a', material: 'cloth' },
  ];
}
// ---------------------------------------------------------------- a walker in a cape (a chain hanging from the chest)
export function capeWalker() {
  return [
    ...rigs.humanoidWalk(),
    { op: 'add_chain', name: 'cape', parent: 'chest', from: [0, 1.45, -0.14], to: [0, 0.6, -0.2], count: 5 },
    { op: 'add_shape', kind: 'box', center: [0, 1.02, -0.17], size: [0.5, 0.85, 0.02], bones: ['cape_1', 'cape_2', 'cape_3', 'cape_4', 'cape_5'], color: '#7a1f2a', material: 'cloth' },
  ];
}

export const DEMOS = {
  smoke: () => [...cottage(), { op: 'gesture', kind: 'smoke' }],
  flame: () => [...campfire(), { op: 'gesture', kind: 'flame' }],
  flame_candle: () => [...candle(), { op: 'gesture', kind: 'flame', style: 'calm' }],
  embers: () => [...campfire(), { op: 'gesture', kind: 'embers' }],
  campfire: () => [...campfire(), { op: 'gesture', kind: 'campfire' }],
  steam: () => [...steamPipe(), { op: 'gesture', kind: 'steam' }],
  steam_whoosh: () => [...steamPipe(), { op: 'gesture', kind: 'steam', mode: 'whoosh' }],
  sparks: () => [...grinder(), { op: 'gesture', kind: 'sparks', from: { at: 'grinder.head', offset: [0, -0.04, 0.09] }, dir: [0, -0.35, 1] }],
  sparks_anvil: () => [...anvil(), { op: 'gesture', kind: 'sparks', from: 'anvil.tail', mode: 'burst' }],
  exhaust: () => [...tractor(), { op: 'gesture', kind: 'exhaust', backfire: 4 }],
  smoke_ring: () => [...smoker(), { op: 'gesture', kind: 'smoke_ring', from: 'mouth', base: 'idle', name: 'rings' }],
  smoke_pipe: () => [...smoker(), { op: 'gesture', kind: 'smoke', from: { at: 'pipe.tail', offset: [0, 0.05, 0] }, into: 'idle', every: 0.25, wind: [0.02, 0, 0.01] }],
  sparkle: () => [...wizard(), { op: 'gesture', kind: 'sparkle', into: 'idle' }],
  confetti: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'confetti' }],
  confetti_loop: () => [...rigs.humanoid(), { op: 'gesture', kind: 'confetti', loop: true, duration: 5 }],
  electric_arc: () => [...teslaCoils(), { op: 'gesture', kind: 'electric_arc' }],
  electric_arc_hands: () => [...wizard({ idle: false }), { op: 'gesture', kind: 'electric_arc', color: '#d58cff', mode: 'zap' }],
  dust_motes: () => [...attic(), { op: 'gesture', kind: 'dust_motes', beam: true }],
  fireflies: () => [...tree({ color: '#2f6b3a' }), { op: 'gesture', kind: 'fireflies', at: [0, 1, 0], radius: 1 }],
  flag: () => [...flagpole(), { op: 'gesture', kind: 'flag' }],
  flag_limp: () => [...flagpole(), { op: 'gesture', kind: 'flag', wind: 0.3, color: '#2f6bd8' }],
  falling_leaves: () => [...tree(), { op: 'gesture', kind: 'falling_leaves' }],
  falling_petals: () => [...tree({ color: '#f4b6cc' }), { op: 'gesture', kind: 'falling_leaves', style: 'petals', every: 0.3, duration: 8 }],
  stink: () => [...stinkySock(), { op: 'gesture', kind: 'stink' }],
  stink_goblin: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'stink', into: 'idle' }],
  flame_torch: () => [...torchWalker(), { op: 'gesture', kind: 'flame', into: 'walk' }],
  flag_cape: () => [...capeWalker(), { op: 'gesture', kind: 'flag', into: 'walk' }],
  electric_arc_walk: () => [...rigs.humanoidWalk(), { op: 'gesture', kind: 'electric_arc', into: 'walk' }],
  confetti_party: () => [...rigs.humanoidWalk(), { op: 'gesture', kind: 'confetti', base: 'walk', name: 'party', loop: true }],
  thruster: () => [...rocket(), { op: 'gesture', kind: 'thruster' }],
  thruster_jet: () => [...jetpacker(), { op: 'gesture', kind: 'thruster', style: 'jet', into: 'idle' }],
  thruster_ignite: () => [...rocket(), { op: 'gesture', kind: 'thruster', style: 'jet', throttle: 'ignite' }],
  poof: () => [...rigs.humanoid(), { op: 'gesture', kind: 'poof' }],
  breath_fog: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'breath_fog', into: 'idle' }],
  symbols_zzz: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'zzz', into: 'idle' }],
  symbols_hearts: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'hearts', into: 'idle' }],
  symbols_notes: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'notes', into: 'idle' }],
  symbols_anger: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'anger', into: 'idle' }],
  symbols_question: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'question', into: 'idle' }],
  symbols_stars: () => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'symbols', style: 'stars', into: 'idle' }],
};

// the same rigs without any gesture, to compare check scores against (node tools/gestures/demos/air.mjs base)
export const BASES = { cottage, campfire, steamPipe, grinder, tractor, smoker: () => smoker(), wizard: () => wizard(), teslaCoils, flagpole, tree: () => tree(), stinkySock, attic, rocket, jetpacker, torchWalker, capeWalker, humanoidIdle: () => rigs.humanoidIdle(), humanoidWalk: () => rigs.humanoidWalk() };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  if (only.includes('base')) for (const [k, f] of Object.entries(BASES)) { const name = `gx_air_base_${k}`; fs.writeFileSync(path.join(models, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops: f() }, null, 1)); console.log(name); }
  for (const [k, f] of Object.entries(DEMOS)) {
    if (only.length && !only.some((o) => k.includes(o))) continue;
    const name = `gx_air_${k}`, ops = f();
    const t0 = Date.now();
    const { results } = replay(ops);
    const r = results.at(-1);
    fs.writeFileSync(path.join(models, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
    console.log(`${name}: ${r.duration}s ${Date.now() - t0}ms bones+${r.addedBones?.length ?? 0} parts+${r.addedParts?.length ?? 0}${r.warn ? ' WARN ' + JSON.stringify(r.warn) : ''} ${(r.notes || []).join(' | ')}`);
  }
}
