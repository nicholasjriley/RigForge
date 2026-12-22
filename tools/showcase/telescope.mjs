// Showcase hard-surface prop: a brass field telescope on a wooden tripod.
// Solids only (revolve, extrude, chamfered boxes, patterns), a pan/tilt head (hinges), a two-stage draw tube
// (slides, the second geared to the first), baked wood grain + worn brass. node tools/showcase/telescope.mjs [name] -> examples/<name>.rig.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const EXAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../examples');
const name = process.argv[2] || 'telescope';
const ops = [];
const op = (o) => ops.push(o);
const H = 1.12;          // pivot height of the tube
const P = [0, H, 0];
const at = (z, dy = 0) => [0, +(H + dy).toFixed(4), z];
const BRASS = '#c8a04a', DARK = '#2a2622', WOOD = '#7a4f2a', BLACK = '#141414', GLASS = '#1d3550';

op({ op: 'settings', textures: 'bake', textureSize: 1024, maxTris: 24000, mergeByMaterial: true, auditPieces: true });
op({ op: 'add_material', name: 'old_brass', base: 'brushed', metal: 1, rough: 0.32, wear: 0.45, wearUnder: 'polish' });
op({ op: 'add_material', name: 'tripod_wood', base: 'wood', rough: 0.55 });
op({ op: 'add_material', name: 'lens_glass', base: 'gloss', metal: 0, rough: 0.05 });

// ---- skeleton: stand, pan (y hinge), tilt (x hinge), two draw tubes (slides back along -z)
op({ op: 'add_bone', name: 'stand', head: [0, 0, 0], tail: [0, 0.9, 0] });
op({ op: 'add_bone', name: 'pan', parent: 'stand', head: [0, 0.98, 0], tail: [0, 1.04, 0] });
op({ op: 'add_bone', name: 'tilt', parent: 'pan', head: P, tail: at(0.12) });
op({ op: 'add_bone', name: 'draw1', parent: 'tilt', head: at(-0.2), tail: at(-0.3) });
op({ op: 'add_bone', name: 'draw2', parent: 'draw1', head: at(-0.32), tail: at(-0.42) });
op({ op: 'set_joint', bone: 'pan', type: 'hinge', axis: 'y', min: -180, max: 180, period: 360 });
op({ op: 'set_joint', bone: 'tilt', type: 'hinge', axis: 'x', min: -35, max: 25 });
op({ op: 'set_joint', bone: 'draw1', type: 'slide', axis: '-z', min: 0, max: 0.16 });
op({ op: 'set_joint', bone: 'draw2', type: 'slide', axis: '-z', min: 0, max: 0.16, follow: { bone: 'draw1', ratio: 1 } });

// ---- tripod: three splayed legs (one leg + a pattern round y), brass feet, a hub and a spreader ring
op({ op: 'add_solid', name: 'leg', kind: 'box', center: [0, 0.48, 0.2], size: [0.034, 1.02, 0.022], rotation: [-22.5, 0, 0], chamfer: 0.006, color: WOOD, material: 'tripod_wood', bone: 'stand', pattern: { count: 3, axis: 'y', center: [0, 0, 0] } });
op({ op: 'add_solid', name: 'foot', kind: 'cone', from: [0, 0.05, 0.375], to: [0, 0, 0.397], radius: 0.022, tipRadius: 0.008, segments: 12, color: BRASS, material: 'old_brass', bone: 'stand', pattern: { count: 3, axis: 'y', center: [0, 0, 0] } });
op({ op: 'add_solid', name: 'hub', kind: 'revolve', from: [0, 0.9, 0], to: [0, 1, 0], profile: [[0, 0], [0.075, 0], [0.085, 0.02], [0.085, 0.05], [0.05, 0.07], [0.03, 0.08], [0, 0.08]], segments: 24, color: BRASS, material: 'old_brass', bone: 'stand' });
op({ op: 'add_solid', name: 'spreader', kind: 'torus', center: [0, 0.42, 0], radius: 0.16, thickness: 0.008, segments: 24, tubeSegments: 6, color: BRASS, material: 'old_brass', bone: 'stand' });
op({ op: 'add_solid', name: 'spreader_arm', kind: 'cylinder', from: [0, 0.42, 0.01], to: [0, 0.42, 0.165], radius: 0.006, segments: 8, color: BRASS, material: 'old_brass', bone: 'stand', pattern: { count: 3, axis: 'y', center: [0, 0, 0] } });
op({ op: 'add_solid', name: 'column', kind: 'cylinder', from: [0, 0.3, 0], to: [0, 0.98, 0], radius: 0.014, segments: 12, color: DARK, material: 'iron', bone: 'stand' });

// ---- pan head: turntable + fork (two extruded cheeks) + clamp knob
op({ op: 'add_solid', name: 'turntable', kind: 'revolve', from: [0, 0.98, 0], to: [0, 1.1, 0], profile: [[0, 0], [0.06, 0], [0.065, 0.012], [0.05, 0.03], [0, 0.03]], segments: 24, color: BRASS, material: 'old_brass', bone: 'pan' });
const cheek = [[-0.04, -0.11], [0.04, -0.11], [0.035, 0.02], [0, 0.04], [-0.035, 0.02]];
for (const s of [1, -1]) op({ op: 'add_solid', name: s > 0 ? 'fork.L' : 'fork.R', kind: 'extrude', center: [s * 0.072, H - 0.01, 0], rotation: [0, 90, 0], profile: cheek, depth: 0.012, chamfer: 0.004, color: DARK, material: 'iron', bone: 'pan' });
op({ op: 'add_solid', name: 'fork_bridge', kind: 'box', center: [0, 1.015, 0], size: [0.16, 0.014, 0.07], chamfer: 0.004, color: DARK, material: 'iron', bone: 'pan' });
op({ op: 'add_solid', name: 'pan_knob', kind: 'cylinder', from: [0, 1.0, 0.05], to: [0, 1.0, 0.09], radius: 0.012, segments: 10, color: BLACK, material: 'rubber', bone: 'pan' });

// ---- the main tube on the tilt bone: body, dew shield, objective lens, trunnions, finder scope
op({ op: 'add_solid', name: 'tube', kind: 'revolve', from: at(-0.2), to: at(0.5), profile: [[0, 0], [0.04, 0], [0.04, 0.012], [0.046, 0.016], [0.046, 0.6], [0.054, 0.605], [0.054, 0.7], [0, 0.7]], segments: 28, color: BRASS, material: 'old_brass', bone: 'tilt' });
op({ op: 'add_solid', name: 'lens', kind: 'cylinder', from: at(0.493), to: at(0.501), radius: 0.047, segments: 28, color: GLASS, material: 'lens_glass', bone: 'tilt' });
op({ op: 'add_solid', name: 'band', kind: 'torus', center: at(0.02), radius: 0.047, thickness: 0.005, rotation: [90, 0, 0], segments: 28, tubeSegments: 6, color: DARK, material: 'iron', bone: 'tilt', pattern: { count: 3, step: [0, 0, 0.17] } });
op({ op: 'add_solid', name: 'trunnion.L', kind: 'cylinder', from: [0.042, H, 0], to: [0.084, H, 0], radius: 0.011, segments: 12, color: BRASS, material: 'old_brass', bone: 'tilt', mirror: true });
op({ op: 'add_solid', name: 'finder', kind: 'cylinder', from: at(0.0, 0.075), to: at(0.2, 0.075), radius: 0.013, segments: 14, color: BRASS, material: 'old_brass', bone: 'tilt' });
op({ op: 'add_solid', name: 'finder_post', kind: 'box', center: at(0.1, 0.06), size: [0.012, 0.03, 0.05], chamfer: 0.002, color: DARK, material: 'iron', bone: 'tilt', pattern: { count: 2, step: [0, 0, -0.1] } });

// ---- draw tubes: slide out of the back of the main tube
op({ op: 'add_solid', name: 'draw1_tube', kind: 'revolve', from: at(0.0), to: at(-0.26), profile: [[0, 0], [0.034, 0], [0.034, 0.25], [0.04, 0.252], [0.04, 0.26], [0, 0.26]], segments: 24, color: BRASS, material: 'old_brass', bone: 'draw1' });
op({ op: 'add_solid', name: 'draw2_tube', kind: 'revolve', from: at(-0.06), to: at(-0.36), profile: [[0, 0], [0.025, 0], [0.025, 0.28], [0.03, 0.283], [0.03, 0.3], [0, 0.3]], segments: 20, color: BRASS, material: 'old_brass', bone: 'draw2' });
op({ op: 'add_solid', name: 'eyepiece', kind: 'revolve', from: at(-0.36), to: at(-0.44), profile: [[0, 0], [0.022, 0], [0.022, 0.05], [0.027, 0.06], [0.027, 0.08], [0, 0.08]], segments: 20, color: BLACK, material: 'rubber', bone: 'draw2' });
op({ op: 'allow_overlap', a: 'draw1_tube', b: 'tube', why: 'the first draw tube slides inside the main tube' });
op({ op: 'allow_overlap', a: 'draw2_tube', b: 'draw1_tube', why: 'the second draw tube slides inside the first' });
op({ op: 'allow_overlap', a: 'draw2_tube', b: 'tube', why: 'the second draw tube rests inside the main tube too' });
op({ op: 'allow_overlap', a: 'trunnion.L', b: 'fork.L', why: 'trunnion pin through the fork cheek' });
op({ op: 'allow_overlap', a: 'trunnion.R', b: 'fork.R', why: 'trunnion pin through the fork cheek' });
op({ op: 'allow_overlap', a: 'turntable', b: 'hub', why: 'the turntable sits in the hub socket' });
op({ op: 'allow_overlap', a: 'turntable', b: 'column', why: 'the column pin runs up into the turntable' });

// ---- clips
op({ op: 'add_clip', name: 'survey', duration: 6, interp: 'smooth', keys: {
  pan: [[0, 0], [1.5, 40], [3, 40], [4.5, -35], [6, 0]],
  tilt: [[0, 0], [1.5, -12], [3, -18], [4.5, -6], [6, 0]] } });
op({ op: 'add_clip', name: 'focus', duration: 3, interp: 'ease', keys: { draw1: [[0, 0], [1.2, 0.15], [1.8, 0.15], [3, 0]] } });
op({ op: 'add_clip', name: 'stow', duration: 2, loop: false, interp: 'ease', keys: { draw1: [[0, 0.15], [1, 0]], tilt: [[0, 0], [1.2, 20], [2, 20]], pan: [[0, 0], [2, 90]] } });
op({ op: 'mech_audit', root: ['leg*', 'hub', 'column'] });

fs.writeFileSync(path.join(EXAMPLES, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1) + '\n');
console.log('wrote', name, ops.length, 'ops');
