// Mech gesture demos: writes models/gx_mech_*.rig.json (render them with the rig-forge MCP render tool).
//   node tools/gestures/demos/mech.mjs            all demos
//   node tools/gestures/demos/mech.mjs strut      only demos whose name contains "strut"
// The rigs are exported too (buggy, turret, engine, press, gears, panel, crate, jack, robot) for the tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replay } from '../../../core/ops.js';
import * as rigs from '../rigs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const models = path.resolve(here, '../../../models');
const M = { paint: 'paint', metal: 'metal', chrome: 'chrome', rubber: 'rubber' };

// ---------------------------------------------------------------- a little buggy: slide-joint struts with coils, spinning wheels
export function buggy({ antenna = true, beacon = true, exhaust = true, wipers = true, gun = false } = {}) {
  const ops = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'body', parent: 'root', head: [0, 0.6, 0], tail: [0, 0.6, 0.6] },
    { op: 'add_solid', name: 'tub', kind: 'box', center: [0, 0.6, 0], size: [0.78, 0.2, 1.5], chamfer: 0.04, bone: 'body', color: '#d9542b', material: M.paint },
    { op: 'add_solid', name: 'nose', kind: 'box', center: [0, 0.66, 0.62], size: [0.7, 0.12, 0.3], chamfer: 0.03, bone: 'body', color: '#d9542b', material: M.paint },
    { op: 'add_solid', name: 'cabin', kind: 'box', center: [0, 0.86, -0.12], size: [0.66, 0.32, 0.66], chamfer: 0.03, bone: 'body', color: '#e8e2d0', material: M.paint },
    { op: 'add_solid', name: 'screen', kind: 'box', center: [0, 0.86, 0.215], size: [0.56, 0.22, 0.012], bone: 'body', color: '#7fb8d8', material: 'gloss' },
    { op: 'add_solid', name: 'bumper', kind: 'box', center: [0, 0.52, 0.79], size: [0.84, 0.07, 0.06], round: 0.02, bone: 'body', color: '#303338', material: M.metal },
  ];
  for (const [side, x] of [['L', 1], ['R', -1]]) for (const [fr, z] of [['f', 0.5], ['r', -0.5]]) {
    const sx = 0.45 * x, s = `strut_${fr}.${side}`, c = `coil_${fr}.${side}`, w = `wheel_${fr}.${side}`;
    ops.push(
      { op: 'add_bone', name: s, parent: 'body', head: [sx, 0.62, z], tail: [sx, 0.3, z] },
      { op: 'set_joint', bone: s, type: 'slide', axis: 'y', min: -0.12, max: 0.1 },
      { op: 'add_solid', name: `${s}_housing`, kind: 'cylinder', from: [sx, 0.45, z], to: [sx, 0.72, z], radius: 0.03, segments: 12, bone: 'body', color: '#2b2e33', material: M.metal },
      { op: 'add_solid', name: `${s}_rod`, kind: 'cylinder', from: [sx, 0.27, z], to: [sx, 0.6, z], radius: 0.017, segments: 10, bone: s, color: '#d8dde2', material: M.chrome },
      { op: 'add_solid', name: `${s}_arm`, kind: 'box', center: [sx + 0.06 * x, 0.25, z], size: [0.13, 0.04, 0.05], bone: s, color: '#2b2e33', material: M.metal },
      { op: 'allow_overlap', a: `${s}_housing`, b: `${s}_rod`, why: 'damper rod telescoping in its housing' },
      { op: 'add_bone', name: c, parent: s, head: [sx, 0.33, z], tail: [sx, 0.62, z] },
      { op: 'add_solid', name: `${c}_rings`, kind: 'revolve', from: [sx, 0.335, z], to: [sx, 0.35, z], profile: [[0.032, 0], [0.048, 0], [0.048, 0.013], [0.032, 0.013]], segments: 14, pattern: { count: 7, step: [0, 0.042, 0] }, bone: c, color: '#f2c12e', material: M.paint },
      { op: 'add_bone', name: w, parent: s, head: [sx + 0.13 * x, 0.25, z], tail: [sx + 0.28 * x, 0.25, z] },
      { op: 'set_joint', bone: w, type: 'hinge', axis: 'x' },
      { op: 'add_solid', name: `${w}_tyre`, kind: 'revolve', from: [sx + 0.12 * x, 0.25, z], to: [sx + 0.29 * x, 0.25, z], profile: [[0.14, 0], [0.235, 0], [0.25, 0.02], [0.25, 0.15], [0.235, 0.17], [0.14, 0.17]], segments: 26, bone: w, color: '#222326', material: M.rubber },
      { op: 'add_solid', name: `${w}_rim`, kind: 'cylinder', from: [sx + 0.14 * x, 0.25, z], to: [sx + 0.27 * x, 0.25, z], radius: 0.145, segments: 20, bone: w, color: '#c9ccd1', material: M.metal },
      { op: 'add_solid', name: `${w}_spoke`, kind: 'box', center: [sx + 0.275 * x, 0.32, z], size: [0.02, 0.12, 0.035], bone: w, color: '#d9542b', material: M.paint, pattern: { count: 5, axis: 'x', center: [sx + 0.275 * x, 0.25, z] } },
    );
  }
  if (antenna) {
    for (let i = 1; i <= 4; i++) ops.push({ op: 'add_bone', name: `antenna_${i}`, parent: i === 1 ? 'body' : `antenna_${i - 1}`, head: [0.26, 1.02 + 0.16 * (i - 1), -0.36], tail: [0.26, 1.02 + 0.16 * i, -0.36] },
      { op: 'add_solid', name: `antenna_${i}_rod`, kind: 'cylinder', from: [0.26, 1.02 + 0.16 * (i - 1), -0.36], to: [0.26, 1.02 + 0.16 * i, -0.36], radius: 0.009 - i * 0.0012, segments: 8, bone: `antenna_${i}`, color: '#1d1f22', material: M.metal });
    ops.push({ op: 'add_solid', name: 'antenna_ball', kind: 'sphere', center: [0.26, 1.66, -0.36], radius: 0.028, segments: 12, bone: 'antenna_4', color: '#ff4d2e', material: 'gloss' },
      { op: 'add_solid', name: 'antenna_base', kind: 'cylinder', from: [0.26, 1.0, -0.36], to: [0.26, 1.04, -0.36], radius: 0.025, bone: 'body', color: '#1d1f22', material: M.metal });
  }
  if (beacon) ops.push({ op: 'add_bone', name: 'beacon', parent: 'body', head: [-0.18, 1.02, -0.2], tail: [-0.18, 1.1, -0.2] },
    { op: 'add_solid', name: 'beacon_base', kind: 'cylinder', from: [-0.18, 1.0, -0.2], to: [-0.18, 1.04, -0.2], radius: 0.05, bone: 'body', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'beacon_lens', kind: 'sphere', center: [-0.18, 1.07, -0.2], radius: 0.042, segments: 14, bone: 'beacon', color: '#ffb020', material: 'gloss' });
  if (exhaust) ops.push({ op: 'add_bone', name: 'exhaust', parent: 'body', head: [-0.26, 0.5, -0.72], tail: [-0.26, 0.53, -0.86] },
    { op: 'add_solid', name: 'exhaust_pipe', kind: 'cylinder', from: [-0.26, 0.5, -0.7], to: [-0.26, 0.53, -0.86], radius: 0.03, segments: 12, bone: 'exhaust', color: '#8a8f99', material: M.chrome });
  if (wipers) for (const [side, x] of [['L', 1], ['R', -1]]) ops.push(
    { op: 'add_bone', name: `wiper.${side}`, parent: 'body', head: [0.25 * x, 0.765, 0.226], tail: [0.03 * x, 0.765, 0.226] },
    { op: 'set_joint', bone: `wiper.${side}`, type: 'hinge', axis: x > 0 ? '-z' : 'z', min: 0, max: 120 },
    { op: 'add_solid', name: `wiper.${side}_arm`, kind: 'box', center: [0.14 * x, 0.765, 0.23], size: [0.22, 0.012, 0.012], bone: `wiper.${side}`, color: '#1d1f22', material: M.metal });
  if (gun) ops.push(
    { op: 'add_bone', name: 'turret', parent: 'body', head: [0, 1.02, -0.12], tail: [0, 1.12, -0.12] },
    { op: 'set_joint', bone: 'turret', type: 'hinge', axis: 'y' },
    { op: 'add_solid', name: 'turret_ring', kind: 'cylinder', from: [0, 1.0, -0.12], to: [0, 1.1, -0.12], radius: 0.16, segments: 18, bone: 'turret', color: '#556048', material: M.paint },
    { op: 'add_bone', name: 'gun', parent: 'turret', head: [0, 1.15, -0.05], tail: [0, 1.15, 0.1] },
    { op: 'set_joint', bone: 'gun', type: 'hinge', axis: 'x', min: -30, max: 20 },
    { op: 'add_solid', name: 'gun_block', kind: 'box', center: [0, 1.15, -0.06], size: [0.12, 0.11, 0.22], chamfer: 0.015, bone: 'gun', color: '#3b4135', material: M.metal },
    { op: 'add_bone', name: 'barrel', parent: 'gun', head: [0, 1.15, 0.0], tail: [0, 1.15, 0.5] },
    { op: 'set_joint', bone: 'barrel', type: 'slide', axis: 'roll', min: -0.1, max: 0 },
    { op: 'add_solid', name: 'barrel_tube', kind: 'cylinder', from: [0, 1.15, 0.0], to: [0, 1.15, 0.5], radius: 0.022, segments: 12, bone: 'barrel', color: '#2b2e33', material: M.metal },
    { op: 'allow_overlap', a: 'barrel_tube', b: 'gun_block', why: 'the barrel recoils into the gun body' },
    { op: 'add_solid', name: 'barrel_brake', kind: 'cylinder', from: [0, 1.15, 0.44], to: [0, 1.15, 0.5], radius: 0.034, segments: 12, bone: 'barrel', color: '#2b2e33', material: M.metal },
  );
  return ops;
}

// ---------------------------------------------------------------- a turret on a plinth: yaw hinge, pitch hinge, recoiling barrel
export function turret() {
  return [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'plinth', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.32, 0], radius: 0.28, tipRadius: 0.2, segments: 8, bone: 'base', color: '#5d646c', material: M.metal },
    { op: 'add_bone', name: 'turret', parent: 'base', head: [0, 0.32, 0], tail: [0, 0.62, 0] },
    { op: 'set_joint', bone: 'turret', type: 'hinge', axis: 'y' },
    { op: 'add_solid', name: 'turret_body', kind: 'box', center: [0, 0.48, -0.04], size: [0.46, 0.3, 0.5], chamfer: 0.05, bone: 'turret', color: '#6f7d4f', material: M.paint },
    { op: 'add_solid', name: 'turret_eye', kind: 'sphere', center: [0.16, 0.6, 0.18], radius: 0.04, bone: 'turret', color: '#ff3b2e', emissive: 'self', glow: 1.5 },
    { op: 'add_bone', name: 'gun', parent: 'turret', head: [0, 0.5, 0.2], tail: [0, 0.5, 0.36] },
    { op: 'set_joint', bone: 'gun', type: 'hinge', axis: 'x', min: -40, max: 15 },
    { op: 'add_solid', name: 'mantlet', kind: 'box', center: [0, 0.5, 0.24], size: [0.2, 0.18, 0.12], chamfer: 0.03, bone: 'gun', color: '#56613d', material: M.paint },
    { op: 'add_bone', name: 'barrel', parent: 'gun', head: [0, 0.5, 0.22], tail: [0, 0.5, 0.95] },
    { op: 'set_joint', bone: 'barrel', type: 'slide', axis: 'roll', min: -0.16, max: 0 },
    { op: 'add_solid', name: 'barrel_tube', kind: 'cylinder', from: [0, 0.5, 0.22], to: [0, 0.5, 0.95], radius: 0.035, segments: 14, bone: 'barrel', color: '#33373c', material: M.metal },
    { op: 'allow_overlap', a: 'barrel_tube', b: 'turret_body', why: 'the barrel recoils into the turret breech' },
    { op: 'allow_overlap', a: 'barrel_tube', b: 'mantlet', why: 'the barrel runs through the mantlet' },
    { op: 'add_solid', name: 'barrel_brake', kind: 'box', center: [0, 0.5, 0.91], size: [0.11, 0.06, 0.08], chamfer: 0.01, bone: 'barrel', color: '#33373c', material: M.metal },
  ];
}

// ---------------------------------------------------------------- a little steam engine: crosshead piston on a Scotch-yoke crank + flywheel
export function engine() {
  const Z = 0.19, cy = 0.36, r = 0.1;
  return [
    { op: 'add_bone', name: 'frame', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_solid', name: 'bed', kind: 'box', center: [0, 0.04, 0.02], size: [0.7, 0.08, 0.5], chamfer: 0.015, bone: 'frame', color: '#3a3d42', material: M.metal },
    { op: 'add_solid', name: 'pedestal', kind: 'box', center: [0, 0.18, 0.02], size: [0.14, 0.22, 0.1], chamfer: 0.01, bone: 'frame', color: '#4d5560', material: M.metal },
    { op: 'add_solid', name: 'guides', kind: 'box', center: [0.2, 0.78, Z], size: [0.035, 0.62, 0.05], bone: 'frame', color: '#8b3a2a', material: M.paint, pattern: { count: 2, step: [-0.4, 0, 0] } },
    { op: 'add_solid', name: 'cylinder', kind: 'cylinder', from: [0, 0.98, Z], to: [0, 1.22, Z], radius: 0.1, segments: 22, bone: 'frame', color: '#2f6f8f', material: M.paint },
    { op: 'add_solid', name: 'cylinder_cap', kind: 'cylinder', from: [0, 1.22, Z], to: [0, 1.25, Z], radius: 0.115, segments: 22, bone: 'frame', color: '#c9a44a', material: M.metal },
    { op: 'add_solid', name: 'cylinder_band', kind: 'box', center: [0, 1.0, Z], size: [0.44, 0.05, 0.06], bone: 'frame', color: '#8b3a2a', material: M.paint },
    // the crank: a disk with a pin, turning about z
    { op: 'add_bone', name: 'crank', parent: 'frame', head: [0, cy, 0.08], tail: [0, cy, 0.12] },
    { op: 'set_joint', bone: 'crank', type: 'hinge', axis: 'z' },
    { op: 'add_solid', name: 'crank_disk', kind: 'cylinder', from: [0, cy, 0.08], to: [0, cy, 0.12], radius: 0.14, segments: 26, bone: 'crank', color: '#c9ccd1', material: M.chrome },
    { op: 'add_solid', name: 'crank_pin', kind: 'cylinder', from: [0, cy + r, 0.12], to: [0, cy + r, 0.23], radius: 0.018, segments: 10, bone: 'crank', color: '#d9542b', material: M.paint },
    // the piston: a slotted yoke round the pin, a rod up to a crosshead between the guides, a rod into the cylinder
    { op: 'add_bone', name: 'piston', parent: 'frame', head: [0, 1.05, Z], tail: [0, cy + r, Z] },
    { op: 'set_joint', bone: 'piston', type: 'slide', axis: 'y', min: -2 * r - 0.01, max: 0 },
    { op: 'add_solid', name: 'yoke_bars', kind: 'box', center: [0, cy + r + 0.035, Z], size: [0.34, 0.025, 0.03], bone: 'piston', color: '#f2c12e', material: M.paint, pattern: { count: 2, step: [0, -0.07, 0] } },
    { op: 'add_solid', name: 'yoke_ends', kind: 'box', center: [0.17, cy + r, Z], size: [0.025, 0.095, 0.03], bone: 'piston', color: '#f2c12e', material: M.paint, pattern: { count: 2, step: [-0.34, 0, 0] } },
    { op: 'add_solid', name: 'yoke_rod', kind: 'cylinder', from: [0, cy + r + 0.045, Z], to: [0, 0.74, Z], radius: 0.018, segments: 10, bone: 'piston', color: '#d8dde2', material: M.chrome },
    { op: 'add_solid', name: 'crosshead', kind: 'box', center: [0, 0.76, Z], size: [0.37, 0.07, 0.07], chamfer: 0.01, bone: 'piston', color: '#9aa1aa', material: M.metal },
    { op: 'add_solid', name: 'piston_rod', kind: 'cylinder', from: [0, 0.78, Z], to: [0, 1.15, Z], radius: 0.022, segments: 10, bone: 'piston', color: '#d8dde2', material: M.chrome },
    { op: 'allow_overlap', a: 'piston_rod', b: 'cylinder', why: 'piston rod sliding into its cylinder' },
    // the flywheel on the same axle, behind
    { op: 'add_bone', name: 'flywheel', parent: 'frame', head: [0, cy, -0.04], tail: [0, cy, -0.1] },
    { op: 'set_joint', bone: 'flywheel', type: 'hinge', axis: 'z' },
    { op: 'add_solid', name: 'flywheel_rim', kind: 'revolve', from: [0, cy, -0.1], to: [0, cy, -0.04], profile: [[0.22, 0], [0.27, 0], [0.27, 0.06], [0.22, 0.06]], segments: 32, bone: 'flywheel', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'flywheel_spokes', kind: 'box', center: [0, cy + 0.12, -0.07], size: [0.03, 0.22, 0.025], bone: 'flywheel', color: '#2b2e33', material: M.metal, pattern: { count: 6, axis: 'z', center: [0, cy, -0.07] } },
  ];
}

// ---------------------------------------------------------------- a steam press: two rams in a frame (hammer style)
export function press() {
  const ops = [
    { op: 'add_bone', name: 'frame', head: [0, 0, 0], tail: [0, 1.2, 0] },
    { op: 'add_solid', name: 'anvil', kind: 'box', center: [0, 0.1, 0], size: [0.9, 0.2, 0.4], chamfer: 0.02, bone: 'frame', color: '#3a3d42', material: M.metal },
    { op: 'add_solid', name: 'post', kind: 'box', center: [0.42, 0.65, 0], size: [0.08, 1.1, 0.12], bone: 'frame', color: '#8b3a2a', material: M.paint, pattern: { count: 2, step: [-0.84, 0, 0] } },
    { op: 'add_solid', name: 'ingot', kind: 'box', center: [0.18, 0.215, 0], size: [0.12, 0.03, 0.1], bone: 'frame', color: '#ff7a1a', emissive: 'self', glow: 1.2, pattern: { count: 2, step: [-0.36, 0, 0] } },
    { op: 'add_solid', name: 'beam', kind: 'box', center: [0, 1.22, 0], size: [0.96, 0.16, 0.2], chamfer: 0.02, bone: 'frame', color: '#8b3a2a', material: M.paint },
  ];
  for (const [n, x] of [['ram.L', 0.18], ['ram.R', -0.18]]) ops.push(
    { op: 'add_solid', name: `${n}_cyl`, kind: 'cylinder', from: [x, 0.78, 0], to: [x, 1.16, 0], radius: 0.07, segments: 18, bone: 'frame', color: '#c9ccd1', material: M.chrome },
    { op: 'add_bone', name: n, parent: 'frame', head: [x, 1.1, 0], tail: [x, 0.62, 0] },
    { op: 'set_joint', bone: n, type: 'slide', axis: 'y', min: -0.42, max: 0 },
    { op: 'add_solid', name: `${n}_rod`, kind: 'cylinder', from: [x, 0.7, 0], to: [x, 1.14, 0], radius: 0.03, segments: 12, bone: n, color: '#d8dde2', material: M.chrome },
    { op: 'allow_overlap', a: `${n}_rod`, b: `${n}_cyl`, why: 'ram rod sliding in its cylinder' },
    { op: 'add_solid', name: `${n}_die`, kind: 'box', center: [x, 0.66, 0], size: [0.18, 0.1, 0.18], chamfer: 0.015, bone: n, color: '#f2c12e', material: M.paint },
  );
  return ops;
}

// ---------------------------------------------------------------- a gear train on a wall plate (meshing + same axle + a fan)
export function gears() {
  const gear = (name, c, r, n, color, parent = 'plate', z0 = 0.02, ph = 0) => [
    { op: 'add_bone', name, parent, head: [c[0], c[1], z0], tail: [c[0], c[1], z0 + 0.05] },
    { op: 'set_joint', bone: name, type: 'hinge', axis: 'z' },
    { op: 'add_solid', name: `${name}_disk`, kind: 'cylinder', from: [c[0], c[1], z0], to: [c[0], c[1], z0 + 0.04], radius: r, segments: 32, bone: name, color, material: M.metal },
    { op: 'add_solid', name: `${name}_teeth`, kind: 'box', center: [c[0] + (r + 0.012) * Math.cos((90 + ph) * Math.PI / 180), c[1] + (r + 0.012) * Math.sin((90 + ph) * Math.PI / 180), z0 + 0.02], rotation: [0, 0, ph], size: [Math.min(0.03, (2 * Math.PI * r) / n / 2.2), 0.03, 0.04], bone: name, color, material: M.metal, pattern: { count: n, axis: 'z', center: [c[0], c[1], z0 + 0.02] } },
    { op: 'add_solid', name: `${name}_spoke`, kind: 'box', center: [c[0], c[1] + r * 0.5, z0 + 0.045], size: [0.025, r * 0.8, 0.01], bone: name, color: '#2b2e33', material: M.metal, pattern: { count: 3, axis: 'z', center: [c[0], c[1], z0 + 0.045] } },
  ];
  return [
    { op: 'add_bone', name: 'plate', head: [0, 0, -0.02], tail: [0, 1, -0.02] },
    { op: 'add_solid', name: 'wall', kind: 'box', center: [0.05, 0.55, -0.02], size: [1.1, 1.1, 0.03], bone: 'plate', color: '#6b5a44', material: 'wood' },
    ...gear('gear_big', [-0.18, 0.5], 0.2, 24, '#c9a44a'),
    ...gear('gear_small', [-0.18 + 0.2 + 0.1 + 0.024, 0.5], 0.1, 12, '#b8bcc2', 'plate', 0.02, 15),
    ...gear('gear_top', [0.144, 0.5 + 0.1 + 0.0667 + 0.024], 0.0667, 8, '#c9a44a'),
    ...gear('pulley', [0.144, 0.5], 0.05, 6, '#d9542b', 'plate', 0.07),
    { op: 'add_bone', name: 'fan', parent: 'plate', head: [0.144, 0.6907, 0.07], tail: [0.144, 0.6907, 0.12] },
    { op: 'set_joint', bone: 'fan', type: 'hinge', axis: 'z' },
    { op: 'add_solid', name: 'fan_blades', kind: 'box', center: [0.144, 0.6907 + 0.055, 0.09], size: [0.035, 0.09, 0.01], bone: 'fan', color: '#3fa0d8', material: M.paint, pattern: { count: 4, axis: 'z', center: [0.144, 0.6907, 0.09] } },
  ];
}

// ---------------------------------------------------------------- a control panel (gauges + lamps get built on it)
export function panel() {
  return [
    { op: 'add_bone', name: 'console', head: [0, 0, 0], tail: [0, 0.9, 0] },
    { op: 'add_solid', name: 'cabinet', kind: 'box', center: [0, 0.45, 0], size: [0.7, 0.9, 0.3], chamfer: 0.03, bone: 'console', color: '#4f6b5a', material: M.paint },
    { op: 'add_solid', name: 'screen_plate', kind: 'box', center: [0, 0.62, 0.152], size: [0.6, 0.42, 0.01], bone: 'console', color: '#2b2e33', material: M.metal },
  ];
}

// ---------------------------------------------------------------- a crate with a hinged lid
export function crate() {
  return [
    { op: 'add_bone', name: 'box', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_solid', name: 'box_floor', kind: 'box', center: [0, 0.03, 0], size: [0.7, 0.06, 0.5], bone: 'box', color: '#8a6a3e', material: 'wood' },
    { op: 'add_solid', name: 'box_side', kind: 'box', center: [0.33, 0.25, 0], size: [0.04, 0.5, 0.5], bone: 'box', color: '#8a6a3e', material: 'wood', pattern: { count: 2, step: [-0.66, 0, 0] } },
    { op: 'add_solid', name: 'box_end', kind: 'box', center: [0, 0.25, 0.23], size: [0.62, 0.5, 0.04], bone: 'box', color: '#8a6a3e', material: 'wood', pattern: { count: 2, step: [0, 0, -0.46] } },
    { op: 'add_solid', name: 'treasure', kind: 'sphere', center: [-0.18, 0.42, 0], radius: 0.06, segments: 10, bone: 'box', color: '#f2c12e', material: 'gold', pattern: { count: 5, step: [0.09, 0.006, 0] } },
    { op: 'add_solid', name: 'box_bands', kind: 'box', center: [0, 0.16, 0.255], size: [0.72, 0.05, 0.015], bone: 'box', color: '#2b2e33', material: M.metal, pattern: { count: 2, step: [0, 0.2, 0] } },
    { op: 'add_bone', name: 'lid', parent: 'box', head: [0, 0.5, -0.25], tail: [0, 0.5, 0.25] },
    { op: 'set_joint', bone: 'lid', type: 'hinge', axis: 'x', min: -115, max: 0 },
    { op: 'add_solid', name: 'lid_plate', kind: 'box', center: [0, 0.53, 0], size: [0.74, 0.06, 0.54], chamfer: 0.015, bone: 'lid', color: '#9b7a48', material: 'wood' },
    { op: 'add_solid', name: 'lid_latch', kind: 'box', center: [0, 0.5, 0.275], size: [0.08, 0.08, 0.02], bone: 'lid', color: '#c9a44a', material: M.metal },
  ];
}

// ---------------------------------------------------------------- a jack-in-the-box: a coil spring and a head riding it
export function jack() {
  return [
    { op: 'add_bone', name: 'box', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'box_body', kind: 'box', center: [0, 0.15, 0], size: [0.36, 0.3, 0.36], chamfer: 0.015, bone: 'box', color: '#d9542b', material: M.paint },
    { op: 'add_bone', name: 'spring', parent: 'box', head: [0, 0.3, 0], tail: [0, 0.62, 0] },
    { op: 'add_solid', name: 'spring_coils', kind: 'revolve', from: [0, 0.3, 0], to: [0, 0.316, 0], profile: [[0.045, 0], [0.06, 0], [0.06, 0.016], [0.045, 0.016]], segments: 16, pattern: { count: 8, step: [0, 0.042, 0] }, bone: 'spring', color: '#c9ccd1', material: M.chrome },
    { op: 'add_bone', name: 'head', parent: 'box', head: [0, 0.62, 0], tail: [0, 0.82, 0] },
    { op: 'add_solid', name: 'head_ball', kind: 'sphere', center: [0, 0.71, 0], radius: 0.1, segments: 20, bone: 'head', color: '#f4d9b0', material: M.paint },
    { op: 'add_solid', name: 'head_nose', kind: 'sphere', center: [0, 0.71, 0.1], radius: 0.025, bone: 'head', color: '#e23a2a', material: 'gloss' },
    { op: 'add_solid', name: 'head_eyes', kind: 'sphere', center: [0.035, 0.75, 0.085], radius: 0.014, bone: 'head', color: '#111111', pattern: { count: 2, step: [-0.07, 0, 0] } },
    { op: 'add_solid', name: 'head_ruff', kind: 'cylinder', from: [0, 0.6, 0], to: [0, 0.64, 0], radius: 0.085, tipRadius: 0.05, segments: 12, bone: 'head', color: '#ffffff', material: M.paint },
    { op: 'allow_overlap', a: 'spring_coils', b: 'head_*', why: 'the top coil seats in the head collar' },
    { op: 'add_solid', name: 'head_hat', kind: 'cone', from: [0, 0.79, 0], to: [0, 0.95, 0], radius: 0.07, bone: 'head', color: '#3a6fd8', material: M.paint },
  ];
}

// ---------------------------------------------------------------- a walking robot (humanoid template + a tin helmet and an antenna)
export function robot() {
  return [
    ...rigs.humanoidWalk(),
    { op: 'add_solid', name: 'helmet', kind: 'box', center: 'head.mid', size: [0.22, 0.2, 0.24], chamfer: 0.02, bone: 'head', color: '#b8bcc2', material: M.metal },
    { op: 'add_solid', name: 'chestplate', kind: 'box', center: 'chest.mid', size: [0.34, 0.26, 0.24], chamfer: 0.03, bone: 'chest', color: '#9aa1aa', material: M.metal },
    { op: 'add_bone', name: 'antenna_1', parent: 'head', head: 'head.tail', tail: { at: 'head.tail', offset: [0.02, 0.12, 0] } },
    { op: 'add_bone', name: 'antenna_2', parent: 'antenna_1', head: 'antenna_1.tail', tail: { at: 'antenna_1.tail', offset: [0.01, 0.12, 0] } },
    { op: 'add_solid', name: 'antenna_1_rod', kind: 'cylinder', from: 'antenna_1.head', to: 'antenna_1.tail', radius: 0.006, bone: 'antenna_1', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'antenna_2_rod', kind: 'cylinder', from: 'antenna_2.head', to: 'antenna_2.tail', radius: 0.005, bone: 'antenna_2', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'antenna_bulb', kind: 'sphere', center: 'antenna_2.tail', radius: 0.02, bone: 'antenna_2', color: '#ff4d2e', emissive: 'self', glow: 1 },
  ];
}

// ---------------------------------------------------------------- a tin robot: the humanoid walk skeleton with NO flesh, built
// from rigid metal parts (boxes, tubes, ball joints, heavy boots, a glowing visor), so clank_step reads as a machine
export function tinRobot() {
  const steel = '#a3aab3', dark = '#3a3f46', accent = '#d9772b';
  const tube = (bone, r, color = steel, tip = r) => ({ op: 'add_solid', name: `${bone}_tube`, kind: 'cylinder', from: `${bone}.head`, to: `${bone}.tail`, radius: r, tipRadius: tip, segments: 14, bone, color, material: M.metal });
  const ball = (name, at, r, bone) => ({ op: 'add_solid', name, kind: 'sphere', center: at, radius: r, segments: 14, bone, color: dark, material: M.metal });
  const ops = [
    { op: 'new_skeleton', template: 'humanoid', flesh: false },
    { op: 'procedural_clip', kind: 'walk' },
    { op: 'add_solid', name: 'pelvis', kind: 'box', center: 'hips.head', size: [0.36, 0.15, 0.22], chamfer: 0.025, bone: 'hips', color: dark, material: M.metal },
    { op: 'add_solid', name: 'waist', kind: 'cylinder', from: 'spine.head', to: 'spine.tail', radius: 0.09, segments: 16, bone: 'spine', color: dark, material: M.metal },
    { op: 'add_solid', name: 'torso', kind: 'box', center: 'chest.mid', size: [0.42, 0.3, 0.26], chamfer: 0.03, bone: 'chest', color: steel, material: M.metal },
    { op: 'add_solid', name: 'chest_plate', kind: 'box', center: { at: 'chest.mid', offset: [0, 0.02, 0.135] }, size: [0.22, 0.12, 0.02], chamfer: 0.008, bone: 'chest', color: accent, material: M.paint },
    { op: 'add_solid', name: 'chest_lights', kind: 'sphere', center: { at: 'chest.mid', offset: [-0.06, 0.02, 0.148] }, radius: 0.014, segments: 10, bone: 'chest', color: '#5cf08a', emissive: 'self', glow: 1, pattern: { count: 3, step: [0.06, 0, 0] } },
    { op: 'add_solid', name: 'shoulder_pad', kind: 'box', center: { at: 'upperArm.L.head', offset: [0.02, 0.03, 0] }, size: [0.13, 0.08, 0.15], chamfer: 0.02, bone: 'shoulder.L', color: accent, material: M.paint },
    { op: 'add_solid', name: 'shoulder_pad_r', kind: 'box', center: { at: 'upperArm.R.head', offset: [-0.02, 0.03, 0] }, size: [0.13, 0.08, 0.15], chamfer: 0.02, bone: 'shoulder.R', color: accent, material: M.paint },
    { op: 'add_solid', name: 'neck_tube', kind: 'cylinder', from: 'neck.head', to: 'neck.tail', radius: 0.04, segments: 12, bone: 'neck', color: dark, material: M.metal },
    { op: 'add_solid', name: 'helmet', kind: 'box', center: 'head.mid', size: [0.24, 0.22, 0.24], chamfer: 0.025, bone: 'head', color: steel, material: M.metal },
    { op: 'add_solid', name: 'visor', kind: 'box', center: { at: 'head.mid', offset: [0, 0.02, 0.122] }, size: [0.18, 0.05, 0.02], chamfer: 0.006, bone: 'head', color: '#4fd8ff', emissive: 'self', glow: 1.2, material: 'glow' },
    { op: 'add_solid', name: 'ear_bolt', kind: 'cylinder', from: { at: 'head.mid', offset: [0.12, 0, 0] }, to: { at: 'head.mid', offset: [0.15, 0, 0] }, radius: 0.035, segments: 12, bone: 'head', color: dark, material: M.metal },
    { op: 'add_solid', name: 'ear_bolt_r', kind: 'cylinder', from: { at: 'head.mid', offset: [-0.12, 0, 0] }, to: { at: 'head.mid', offset: [-0.15, 0, 0] }, radius: 0.035, segments: 12, bone: 'head', color: dark, material: M.metal },
  ];
  for (const s of ['L', 'R']) {
    ops.push(
      tube(`upperArm.${s}`, 0.042), ball(`elbow_${s}`, `lowerArm.${s}.head`, 0.05, `lowerArm.${s}`), tube(`lowerArm.${s}`, 0.04, steel, 0.034),
      { op: 'add_solid', name: `hand_${s}`, kind: 'box', center: `hand.${s}.mid`, size: [0.07, 0.07, 0.07], chamfer: 0.01, bone: `hand.${s}`, color: dark, material: M.metal },
      ball(`hip_${s}`, `upperLeg.${s}.head`, 0.07, `upperLeg.${s}`), tube(`upperLeg.${s}`, 0.062), ball(`knee_${s}`, `lowerLeg.${s}.head`, 0.066, `lowerLeg.${s}`),
      tube(`lowerLeg.${s}`, 0.056, steel, 0.046), ball(`ankle_${s}`, `foot.${s}.head`, 0.05, `foot.${s}`),
      // one rigid boot heel to toe on the foot bone (the toe bone's bend would split it), an orange toe cap on it
      { op: 'add_solid', name: `boot_${s}`, kind: 'box', center: { at: `foot.${s}.tail`, offset: [0, 0.028, -0.06] }, size: [0.13, 0.065, 0.33], chamfer: 0.015, bone: `foot.${s}`, color: dark, material: M.metal },
      { op: 'add_solid', name: `toecap_${s}`, kind: 'box', center: { at: `foot.${s}.tail`, offset: [0, 0.032, 0.06] }, size: [0.136, 0.06, 0.09], chamfer: 0.014, bone: `foot.${s}`, color: accent, material: M.paint },
    );
  }
  ops.push(
    { op: 'allow_overlap', a: '*', b: '*', why: 'a tin robot: rigid plates meet at ball joints' },
    { op: 'add_bone', name: 'antenna_1', parent: 'head', head: 'head.tail', tail: { at: 'head.tail', offset: [0.02, 0.12, 0] } },
    { op: 'add_bone', name: 'antenna_2', parent: 'antenna_1', head: 'antenna_1.tail', tail: { at: 'antenna_1.tail', offset: [0.01, 0.12, 0] } },
    { op: 'add_solid', name: 'antenna_1_rod', kind: 'cylinder', from: 'antenna_1.head', to: 'antenna_1.tail', radius: 0.006, bone: 'antenna_1', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'antenna_2_rod', kind: 'cylinder', from: 'antenna_2.head', to: 'antenna_2.tail', radius: 0.005, bone: 'antenna_2', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'antenna_bulb', kind: 'sphere', center: 'antenna_2.tail', radius: 0.02, bone: 'antenna_2', color: '#ff4d2e', emissive: 'self', glow: 1 },
  );
  return ops;
}

// ---------------------------------------------------------------- a periscope: three nested slide stages and a turning head
export function periscope() {
  const ops = [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'base_box', kind: 'box', center: [0, 0.21, 0], size: [0.36, 0.42, 0.36], chamfer: 0.03, bone: 'base', color: '#556048', material: M.paint },
    { op: 'add_solid', name: 'base_rim', kind: 'cylinder', from: [0, 0.42, 0], to: [0, 0.45, 0], radius: 0.09, segments: 18, bone: 'base', color: '#2b2e33', material: M.metal },
  ];
  const R = [0.07, 0.055, 0.04], C = ['#9aa1aa', '#b8bcc2', '#d8dde2'];
  for (let i = 1; i <= 3; i++) {
    const n = `stage_${i}`;
    ops.push(
      { op: 'add_bone', name: n, parent: i === 1 ? 'base' : `stage_${i - 1}`, head: [0, 0.02 + 0.03 * i, 0], tail: [0, 0.32 + 0.03 * i, 0] },
      { op: 'set_joint', bone: n, type: 'slide', axis: 'roll', min: 0, max: 0.28 },
      { op: 'add_solid', name: `${n}_tube`, kind: 'cylinder', from: [0, 0.02 + 0.03 * i, 0], to: [0, 0.32 + 0.03 * i, 0], radius: R[i - 1], segments: 18, bone: n, color: C[i - 1], material: M.metal },
      { op: 'add_solid', name: `${n}_collar`, kind: 'cylinder', from: [0, 0.3 + 0.03 * i, 0], to: [0, 0.32 + 0.03 * i, 0], radius: R[i - 1] + 0.008, segments: 18, bone: n, color: '#2b2e33', material: M.metal },
    );
  }
  ops.push(
    { op: 'allow_overlap', a: 'stage_*', b: 'stage_*', why: 'nested telescope stages' },
    { op: 'allow_overlap', a: 'stage_*', b: 'base_*', why: 'stages stowed in the base' },
    { op: 'add_bone', name: 'scope_head', parent: 'stage_3', head: [0, 0.41, 0], tail: [0, 0.52, 0] },
    { op: 'set_joint', bone: 'scope_head', type: 'hinge', axis: 'y' },
    { op: 'add_solid', name: 'scope_box', kind: 'box', center: [0, 0.48, 0.02], size: [0.11, 0.11, 0.16], chamfer: 0.015, bone: 'scope_head', color: '#556048', material: M.paint },
    { op: 'add_solid', name: 'scope_lens', kind: 'cylinder', from: [0, 0.49, 0.1], to: [0, 0.49, 0.115], radius: 0.04, segments: 16, bone: 'scope_head', color: '#5fd0ff', emissive: 'self', glow: 0.8, material: 'gloss' },
    { op: 'allow_overlap', a: 'scope_*', b: 'stage_3_*', why: 'the head sits on the top stage' },
  );
  return ops;
}

// ---------------------------------------------------------------- a little helicopter: a two-blade main rotor and a tail rotor
export function heli() {
  return [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'body', parent: 'root', head: [0, 0.5, 0], tail: [0, 0.5, 0.4] },
    { op: 'add_solid', name: 'cabin', kind: 'box', center: [0, 0.5, 0.05], size: [0.5, 0.42, 0.8], round: 0.14, bone: 'body', color: '#e0b030', material: M.paint },
    { op: 'add_solid', name: 'canopy', kind: 'sphere', center: [0, 0.56, 0.3], radius: 0.22, segments: 18, bone: 'body', color: '#7fb8d8', material: 'gloss' },
    { op: 'allow_overlap', a: 'canopy', b: 'cabin', why: 'the bubble canopy sits in the cabin' },
    { op: 'add_solid', name: 'boom', kind: 'cylinder', from: [0, 0.58, -0.3], to: [0, 0.66, -1.1], radius: 0.06, tipRadius: 0.035, segments: 12, bone: 'body', color: '#e0b030', material: M.paint },
    { op: 'allow_overlap', a: 'boom', b: 'cabin', why: 'the tail boom is built into the cabin' },
    { op: 'add_solid', name: 'fin', kind: 'box', center: [0, 0.78, -1.08], size: [0.02, 0.24, 0.14], bone: 'body', color: '#d9542b', material: M.paint },
    { op: 'add_solid', name: 'skid', kind: 'cylinder', from: [0.22, 0.04, -0.4], to: [0.22, 0.04, 0.45], radius: 0.018, segments: 10, bone: 'body', color: '#2b2e33', material: M.metal, pattern: { count: 2, step: [-0.44, 0, 0] } },
    { op: 'add_solid', name: 'skid_leg', kind: 'cylinder', from: [0.22, 0.04, -0.2], to: [0.15, 0.32, -0.2], radius: 0.014, segments: 8, bone: 'body', color: '#2b2e33', material: M.metal, pattern: { count: 2, step: [0, 0, 0.42] } },
    { op: 'add_solid', name: 'skid_leg_r', kind: 'cylinder', from: [-0.22, 0.04, -0.2], to: [-0.15, 0.32, -0.2], radius: 0.014, segments: 8, bone: 'body', color: '#2b2e33', material: M.metal, pattern: { count: 2, step: [0, 0, 0.42] } },
    { op: 'add_solid', name: 'mast', kind: 'cylinder', from: [0, 0.7, 0], to: [0, 0.86, 0], radius: 0.03, segments: 10, bone: 'body', color: '#555a60', material: M.metal },
    { op: 'add_bone', name: 'rotor', parent: 'body', head: [0, 0.86, 0], tail: [0, 0.94, 0] },
    { op: 'set_joint', bone: 'rotor', type: 'hinge', axis: 'y' },
    { op: 'add_solid', name: 'rotor_hub', kind: 'cylinder', from: [0, 0.86, 0], to: [0, 0.92, 0], radius: 0.045, segments: 12, bone: 'rotor', color: '#30333a', material: M.metal },
    { op: 'add_solid', name: 'rotor_blade', kind: 'box', center: [0.5, 0.9, 0], size: [0.92, 0.014, 0.08], bone: 'rotor', color: '#30333a', material: M.paint, pattern: { count: 2, axis: 'y', center: [0, 0.9, 0] } },
    { op: 'add_bone', name: 'tail_rotor', parent: 'body', head: [0.04, 0.72, -1.06], tail: [0.1, 0.72, -1.06] },
    { op: 'set_joint', bone: 'tail_rotor', type: 'hinge', axis: 'x' },
    { op: 'add_solid', name: 'tail_rotor_blade', kind: 'box', center: [0.05, 0.8, -1.06], size: [0.012, 0.17, 0.035], bone: 'tail_rotor', color: '#30333a', material: M.paint, pattern: { count: 2, axis: 'x', center: [0.05, 0.72, -1.06] } },
  ];
}

// ---------------------------------------------------------------- a humanoid with a pistol in the right hand (hand-held recoil)
export function gunman() {
  return [
    ...rigs.humanoid(),
    { op: 'add_bone', name: 'gun', parent: 'hand.R', head: 'hand.R.tail', tail: { at: 'hand.R.tail', offset: [0, 0, 0.22] } },
    { op: 'add_solid', name: 'gun_barrel', kind: 'box', center: { at: 'hand.R.tail', offset: [0, 0.02, 0.1] }, size: [0.035, 0.045, 0.22], chamfer: 0.006, bone: 'gun', color: '#2b2e33', material: M.metal },
    { op: 'add_solid', name: 'gun_grip', kind: 'box', center: { at: 'hand.R.tail', offset: [0, -0.03, 0.0] }, size: [0.03, 0.09, 0.045], chamfer: 0.006, bone: 'gun', color: '#4a3a2a', material: 'wood' },
  ];
}

// ---------------------------------------------------------------- a cabinet with a free (jointless) door bone running across its width
export function cabinet() {
  return [
    { op: 'add_bone', name: 'cabinet', head: [0, 0, 0], tail: [0, 1, 0] },
    { op: 'add_solid', name: 'cab_body', kind: 'box', center: [0, 0.5, 0], size: [0.6, 1, 0.4], chamfer: 0.02, bone: 'cabinet', color: '#8a6a3e', material: 'wood' },
    { op: 'add_solid', name: 'cab_shelf', kind: 'box', center: [0, 0.35, 0.05], size: [0.5, 0.025, 0.3], bone: 'cabinet', color: '#6b5232', material: 'wood', pattern: { count: 2, step: [0, 0.3, 0] } },
    { op: 'add_bone', name: 'door', parent: 'cabinet', head: [-0.3, 0.5, 0.21], tail: [0.3, 0.5, 0.21] },
    { op: 'add_solid', name: 'door_panel', kind: 'box', center: [0, 0.5, 0.215], size: [0.6, 0.96, 0.025], chamfer: 0.006, bone: 'door', color: '#b08a50', material: 'wood' },
    { op: 'add_solid', name: 'door_knob', kind: 'sphere', center: [0.24, 0.5, 0.245], radius: 0.022, bone: 'door', color: '#c9a44a', material: M.metal },
  ];
}

// ---------------------------------------------------------------- the demos: name -> ops
export const DEMOS = {
  strut_land: () => [...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'land' }],
  strut_bump: () => [...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'bump' }],
  strut_hop: () => [...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'hop' }],
  strut_idle: () => [...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'idle' }],
  strut_lowrider: () => [...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'lowrider' }],
  piston: () => [...engine(), { op: 'gesture', kind: 'piston_pump' }],
  hammer: () => [...press(), { op: 'gesture', kind: 'piston_pump' }],
  engine: () => [...buggy(), { op: 'gesture', kind: 'engine_idle' }],
  recoil: () => [...turret(), { op: 'gesture', kind: 'recoil', count: 3, every: 0.5 }],
  recoil_buggy: () => [...buggy({ gun: true, antenna: false, wipers: false }), { op: 'gesture', kind: 'recoil' }],
  scan: () => [...turret(), { op: 'gesture', kind: 'servo_scan' }],
  gauge: () => [...panel(), { op: 'gesture', kind: 'gauge_flicker', at: { at: 'console@0.7', offset: [-0.14, 0, 0.16] } }],
  antenna: () => [...buggy(), { op: 'gesture', kind: 'antenna_whip' }],
  hatch: () => [...crate(), { op: 'gesture', kind: 'hatch' }],
  gears: () => [...gears(), { op: 'gesture', kind: 'gear_spin' }],
  gears_tick: () => [...gears(), { op: 'gesture', kind: 'gear_spin', mode: 'tick' }],
  spring: () => [...jack(), { op: 'gesture', kind: 'spring_boing' }],
  clank: () => [...tinRobot(), { op: 'gesture', kind: 'clank_step', into: 'walk', weight: 1.4 }],
  blinker: () => [...buggy(), { op: 'gesture', kind: 'blinker', pattern: 'beacon' }],
  blinker_panel: () => [...panel(), { op: 'gesture', kind: 'blinker', at: { at: 'console@0.7', offset: [0.16, 0, 0.16] }, facing: [0, 0, 1], pattern: 'double', color: '#40ff60' }],
  wiper: () => [...buggy(), { op: 'gesture', kind: 'wiper' }],
  telescope: () => [...periscope(), { op: 'gesture', kind: 'telescope' }],
  power: () => [...robot(), { op: 'gesture', kind: 'power_down' }],
  power_quad: () => [...rigs.quadruped(), { op: 'gesture', kind: 'power_down' }],
  recoil_hand: () => [...gunman(), { op: 'gesture', kind: 'recoil', count: 2, every: 0.6 }],
  hatch_door: () => [...cabinet(), { op: 'gesture', kind: 'hatch' }],
  clank_quad: () => [...rigs.quadruped(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'clank_step', into: 'walk', weight: 1.5 }],
  drive: () => [...buggy(), { op: 'gesture', kind: 'drive' }],
  drive_dyno: () => [...buggy(), { op: 'gesture', kind: 'drive', travel: false }],
  engine_start: () => [...buggy(), { op: 'gesture', kind: 'engine_start' }],
  engine_stall: () => [...buggy(), { op: 'gesture', kind: 'engine_start', mode: 'stall' }],
  rotor_spinup: () => [...heli(), { op: 'gesture', kind: 'rotor_spin' }],
  rotor_run: () => [...heli(), { op: 'gesture', kind: 'rotor_spin', mode: 'run' }],
  rotor_winddown: () => [...heli(), { op: 'gesture', kind: 'rotor_spin', mode: 'winddown' }],
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  for (const [k, f] of Object.entries(DEMOS)) {
    if (only.length && !only.some((o) => k.includes(o))) continue;
    const name = `gx_mech_${k}`, ops = f();
    const { results } = replay(ops);
    const r = results.at(-1);
    fs.writeFileSync(path.join(models, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
    console.log(`${name}: ${r.duration}s${r.warn ? ' WARN ' + JSON.stringify(r.warn) : ''} ${(r.notes || []).join(' | ')}`);
  }
}
