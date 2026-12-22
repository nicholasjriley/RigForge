// Demo docs for the acting family: models/gx_acting_<kind>.rig.json, each a fleshed humanoid with idle + walk and the
// gesture three ways: on its own (clip <kind>), layered onto the idle (<kind>_idle) and onto the walk (<kind>_walk).
//   node tools/gestures/demos/acting.mjs            all kinds
//   node tools/gestures/demos/acting.mjs wave bow   some
// Prints each gesture's warnings (a kind's demo must have none). Render with the rig-forge MCP render tool:
//   {doc:"gx_acting_wave", clip:"wave", t:0.8, views:1, view:"front", width:560, height:480}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replay } from '../../../core/ops.js';
import { FAMILIES } from '../../../core/gestures/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const only = process.argv.slice(2);
const humanoid = [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'walk' }];
// a hat for tip_hat (a cap bone on the head with a brim + crown)
const hat = [
  { op: 'add_bone', name: 'hat', parent: 'head', head: [0, 1.79, 0.018], tail: [0, 1.93, 0.018] },
  { op: 'add_solid', name: 'hat_brim', kind: 'cylinder', from: [0, 1.775, 0.03], to: [0, 1.79, 0.03], radius: 0.17, bone: 'hat', color: '#3b2a1e', material: 'cloth' },
  { op: 'add_solid', name: 'hat_crown', kind: 'cylinder', from: [0, 1.785, 0.02], to: [0, 1.93, 0.02], radius: 0.1, tipRadius: 0.095, bone: 'hat', color: '#3b2a1e', material: 'cloth' },
  { op: 'add_solid', name: 'hat_band', kind: 'cylinder', from: [0, 1.79, 0.02], to: [0, 1.82, 0.02], radius: 0.103, bone: 'hat', color: '#a33', material: 'cloth' },
];
// a nose for head_shake: a turn of a round egg head only slides its two eye dots; a nose shows which way it faces
const nose = [{ op: 'add_shape', kind: 'ellipsoid', center: { at: 'head@0.4', offset: [0, -0.01, 0.1] }, radii: [0.02, 0.03, 0.042], bone: 'head', id: 'nose', color: 'skin', group: 'body', material: 'skin' }];
const extra = { tip_hat: hat, head_shake: nose };
const special = {};
const B = (name, parent, head, tail) => ({ op: 'add_bone', name, ...(parent ? { parent } : {}), head, tail });
// a round goblin: one body bone with a big belly, a head on top, short arms named arm/forearm/hand, stubby legs
const goblin = [
  B('body', null, [0, 0.4, 0], [0, 0.8, 0]), B('head', 'body', [0, 0.8, 0], [0, 1.1, 0]),
  { op: 'add_shape', kind: 'ellipsoid', center: 'body.mid', radii: [0.3, 0.25, 0.28], bone: 'body', id: 'belly', color: '#6a8f3a', group: 'body', material: 'skin' },
  { op: 'add_shape', kind: 'ellipsoid', center: 'head@0.45', radii: [0.15, 0.14, 0.15], bone: 'head', id: 'goblin_head', color: '#7aa046', group: 'body', material: 'skin' },
  { op: 'add_shape', kind: 'ellipsoid', center: { at: 'head@0.55', offset: [0, -0.02, 0.15] }, radii: [0.04, 0.035, 0.06], bone: 'head', id: 'nose', color: '#7aa046', group: 'body', material: 'skin' },
  ...['L', 'R'].flatMap((s) => { const x = s === 'L' ? 1 : -1; return [
    B(`arm.${s}`, 'body', [0.28 * x, 0.7, 0], [0.45 * x, 0.5, 0]), B(`forearm.${s}`, `arm.${s}`, [0.45 * x, 0.5, 0], [0.55 * x, 0.3, 0]), B(`hand.${s}`, `forearm.${s}`, [0.55 * x, 0.3, 0], [0.6 * x, 0.22, 0]),
    B(`leg.${s}`, 'body', [0.12 * x, 0.42, 0], [0.13 * x, 0.04, 0.02]),
    { op: 'add_shape', kind: 'capsule', from: `arm.${s}@0`, to: `arm.${s}@1`, radius: [0.045, 0.04], bone: `arm.${s}`, color: '#6a8f3a', group: 'body', material: 'skin' },
    { op: 'add_shape', kind: 'capsule', from: `forearm.${s}@0`, to: `forearm.${s}@1`, radius: [0.04, 0.035], bone: `forearm.${s}`, color: '#6a8f3a', group: 'body', material: 'skin' },
    { op: 'add_shape', kind: 'capsule', from: `hand.${s}@0`, to: `hand.${s}@1`, radius: [0.035, 0.03], bone: `hand.${s}`, color: '#7aa046', group: 'body', material: 'skin' },
    { op: 'add_shape', kind: 'capsule', from: `leg.${s}@0`, to: `leg.${s}@1`, radius: [0.07, 0.06], bone: `leg.${s}`, color: '#4a3a2a', group: 'body', material: 'cloth' },
    { op: 'add_shape', kind: 'ellipsoid', center: { at: 'head@0.7', offset: [0.13 * x, 0.02, -0.02] }, radii: [0.1, 0.03, 0.04], rotation: [0, 0, -25 * x], bone: 'head', id: `ear.${s}`, color: '#7aa046', group: 'body', material: 'skin' },
  ]; })];
// Rigify-style names (shoulder = clavicle, upper_arm, forearm) and Mixamo names: the arms must be found right
const rigify = [B('hips', null, [0, 1, 0], [0, 1.1, 0]), B('spine', 'hips', [0, 1.1, 0], [0, 1.3, 0]), B('chest', 'spine', [0, 1.3, 0], [0, 1.5, 0]), B('neck', 'chest', [0, 1.5, 0], [0, 1.6, 0]), B('head', 'neck', [0, 1.6, 0], [0, 1.8, 0]),
  ...['L', 'R'].flatMap((s) => { const x = s === 'L' ? 1 : -1; return [B(`shoulder.${s}`, 'chest', [0.03 * x, 1.45, 0], [0.17 * x, 1.45, 0]), B(`upper_arm.${s}`, `shoulder.${s}`, [0.17 * x, 1.45, 0], [0.45 * x, 1.25, 0]), B(`forearm.${s}`, `upper_arm.${s}`, [0.45 * x, 1.25, 0], [0.65 * x, 1.05, 0]), B(`hand.${s}`, `forearm.${s}`, [0.65 * x, 1.05, 0], [0.75 * x, 0.97, 0])]; }),
  { op: 'flesh_bone', bones: ['spine', 'chest', 'hips'], radius: [0.12, 0.13] }, { op: 'flesh_bone', bones: ['neck'], radius: 0.045 }, { op: 'add_shape', kind: 'ellipsoid', center: 'head@0.45', radii: [0.085, 0.11, 0.095], bone: 'head', id: 'head' },
  { op: 'flesh_bone', bones: ['shoulder.L', 'shoulder.R', 'upper_arm.L', 'upper_arm.R'], radius: [0.045, 0.038] }, { op: 'flesh_bone', bones: ['forearm.L', 'forearm.R'], radius: [0.036, 0.03] }, { op: 'flesh_bone', bones: ['hand.L', 'hand.R'], radius: [0.03, 0.025] }];

const kinds = Object.keys(FAMILIES.acting).filter((k) => !only.length || only.includes(k));
if (only.includes('variants')) kinds.length = 0;
let bad = 0;
for (const k of kinds) {
  const ops = [...humanoid, ...(extra[k] || []),
    { op: 'gesture', kind: k },
    { op: 'gesture', kind: k, into: 'idle', name: `${k}_idle` },
    { op: 'gesture', kind: k, into: 'walk', name: `${k}_walk` },
    ...(special[k] || [])];
  const { state, results } = replay(ops);
  const warns = results.slice(-3).flatMap((r) => r.warn || []);
  const durs = [k, `${k}_idle`, `${k}_walk`].map((c) => state.clips.find((x) => x.name === c)?.duration?.toFixed(2));
  const name = `gx_acting_${k}`;
  fs.writeFileSync(path.join(root, 'models', `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
  console.log(`${name}: ${durs.join(' / ')} s${warns.length ? `  WARN ${warns.join(' | ')}` : ''}`);
  if (warns.length) bad++;
}
// variant docs: other rigs and params
const variants = {
  // the rig with no gesture: the baseline for check scores
  gx_acting_base: [...humanoid],
  // arms with IK chains: the gestures move the IK targets (the IK keeps its own elbows)
  gx_acting_ik: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'add_ik', chain: ['upperArm.R', 'lowerArm.R'], mirror: true }, ...hat.slice(0), { op: 'procedural_clip', kind: 'idle' },
    ...['point', 'salute', 'clap', 'tip_hat', 'wave', 'think'].map((k) => ({ op: 'gesture', kind: k, into: 'idle', name: k }))],
  // a chibi goblin-ish body (big head, short legs): head-relative contacts must still land
  gx_acting_chibi: [{ op: 'new_skeleton', template: 'humanoid', flesh: true, params: { height: 1.0, headSize: 1.6, legLength: 0.8 } }, { op: 'procedural_clip', kind: 'idle' },
    ...['salute', 'facepalm', 'think', 'shush', 'scratch_head', 'clap', 'shiver'].map((k) => ({ op: 'gesture', kind: k, into: 'idle', name: k }))],
  // a round goblin (big belly): hands land ON the belly, arms fold round it
  gx_acting_goblin: [...goblin, ...['laugh', 'think', 'arms_crossed', 'talk', 'fist_shake', 'cheer', 'shiver', 'facepalm', 'salute', 'scratch_head', 'listen'].map((k) => ({ op: 'gesture', kind: k }))],
  // Rigify-style bone names
  gx_acting_rigify: [...rigify, ...['wave', 'salute', 'clap', 'think'].map((k) => ({ op: 'gesture', kind: k }))],
  // amount: a subtle cheer, an owl-proof look_around, a clamped bow; a point at a target behind
  gx_acting_amount: [...humanoid, { op: 'gesture', kind: 'cheer', amount: 0.3, name: 'cheer_subtle' }, { op: 'gesture', kind: 'look_around', amount: 2, name: 'look_big' },
    { op: 'gesture', kind: 'bow', amount: 2, name: 'bow_deep' }, { op: 'gesture', kind: 'point', target: [0, 1.4, -2], name: 'point_behind' }, { op: 'gesture', kind: 'wave', amount: 0.4, name: 'wave_subtle' }],
  // four-legged: the head kinds
  gx_acting_quad: [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'gesture', kind: 'listen' }, { op: 'gesture', kind: 'nod' }, { op: 'gesture', kind: 'look_around' }],
  // params: courtly bow, a hatless tip, left-handed, a pointed-at bone, a big/fast take
  gx_acting_params: [...humanoid,
    { op: 'gesture', kind: 'bow', style: 'courtly', name: 'bow_courtly' },
    { op: 'gesture', kind: 'tip_hat', name: 'tip_brow' },
    { op: 'gesture', kind: 'wave', side: 'L', count: 2, into: 'walk', name: 'wave_left_walk' },
    { op: 'gesture', kind: 'point', target: [1.6, 0.2, 1.4], side: 'L', name: 'point_ground' },
    { op: 'gesture', kind: 'cheer', amount: 1.4, speed: 1.3, name: 'cheer_big' },
    { op: 'gesture', kind: 'nod', count: 3, into: 'walk', name: 'nod_walk' }],
};
for (const [name, ops] of Object.entries(variants)) {
  if (only.length && !only.includes(name) && !only.includes('variants')) continue;
  const { state, results } = replay(ops);
  const warns = results.filter((r) => r?.gesture).flatMap((r) => (r.warn || []).map((w) => `${r.clip}: ${w}`));
  fs.writeFileSync(path.join(root, 'models', `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1));
  console.log(`${name}: ${state.clips.map((c) => `${c.name} ${c.duration?.toFixed(2) ?? "proc"}`).join(', ')}${warns.length ? `  WARN ${warns.join(' | ')}` : ''}`);
  if (warns.length) bad++;
}
if (bad) process.exitCode = 1;
