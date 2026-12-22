// The models in the light viewer (tools/make-viewer.mjs): finished examples and bases with a smaller texture, simpler LOD
// levels and, where it suits, a few more clips. Each level is a complete GLB of its own, one mesh, same bones and clips.
//
// blends: ready-made mixes (tools/viewer/blend.js), each checked by eye.
//   base   the clip underneath: a name, {speed: [stand, walk, run]} (the Speed slider), or {steps: [[clip, seconds, fade-in seconds (0 = a cut)], ...]}
//   over   clips laid on top: {clip, on: [bones, each with its children], soft: [bones that follow at half strength, so the
//          join does not show], every: seconds of rest between two goes (left out: it loops), wait: seconds before the first}
import fs from 'node:fs';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).ops;
const act = (kind, more = {}) => ({ op: 'gesture', kind, base: 'idle', ...more });
const LIGHT = { op: 'settings', textureSize: 512, vertices: 'weld', single: true };
const THIN = [0.5, 0.22, 0.08], WINGS = [0.5, 0.25], PARTS = [0.4, 'far', 'hull_far']; // a machine's boxes do not thin: drop small parts, then box the rest
const NECK = { on: ['neck_1'], soft: ['chest'] };

export const MODELS = [
  { id: 'trex', group: 'Creatures', title: 'T. rex', lods: THIN, ops: () => [...read('bases/trex.json'), LIGHT], blends: [
    { name: 'Roar on the run', base: 'run', over: [{ clip: 'roar', ...NECK, every: 1.6, wait: 0.6 }] },
    { name: 'Walk and snap', base: 'walk', over: [{ clip: 'attack', on: ['neck_1'], every: 1.8, wait: 0.8 }] },
    { name: 'The hunt', base: { steps: [['idle', 2.4], ['walk', 3.2], ['run', 3.4]] }, over: [{ clip: 'roar', ...NECK, every: 7, wait: 6 }] },
    { name: 'Stand to run', base: { speed: ['idle', 'walk', 'run'] } }] },
  { id: 'velociraptor', group: 'Creatures', title: 'Velociraptor', lods: THIN, ops: () => [...read('bases/velociraptor.json'), LIGHT], blends: [
    { name: 'Snap on the run', base: 'run', over: [{ clip: 'attack', on: ['neck_1'], every: 1.4, wait: 0.6 }] },
    { name: 'Stop and look', base: { steps: [['run', 2.4], ['walk', 1.4], ['idle', 2.6]] } },
    { name: 'Stand to run', base: { speed: ['idle', 'walk', 'run'] } }] },
  // a person has a triangle budget of its own (add_person tris); below about 6,000 a long coat tears
  { id: 'fisherman', group: 'Creatures', title: 'Fisherman', tris: [12000, 9000, 6800], ops: (tris) => [{ ...read('examples/fisherman.rig.json')[0], tris }, act('wave'), act('talk'), act('point'), act('nod'), act('shrug'), { ...LIGHT, single: false }], blends: [
    { name: 'Walk and wave', base: 'walk', over: [{ clip: 'wave', on: ['shoulder.R', 'shoulder.L', 'neck'], every: 1.4, wait: 0.6 }] },
    { name: 'Walk and talk', base: 'walk', over: [{ clip: 'talk', on: ['shoulder.R', 'shoulder.L', 'neck'] }] },
    { name: 'Stop and point', base: { steps: [['walk', 3], ['idle', 3.6]] }, over: [{ clip: 'point', on: ['shoulder.R', 'neck'], every: 3.6, wait: 3 }] },
    { name: 'Stand to walk', base: { speed: ['idle', 'walk'] } }] },
  { id: 'kitten', group: 'Creatures', title: 'Kitten', lods: THIN, ops: () => [...read('bases/kitten.json'), act('look_around'), act('tail_swish'), act('ear_flick'), LIGHT], blends: [
    { name: 'Curious stroll', base: 'walk', over: [{ clip: 'look_around', on: ['neck'], every: 1, wait: 0.5 }, { clip: 'tail_swish', on: ['tail_1'] }] },
    { name: 'Walk, swish and flick', base: 'walk', over: [{ clip: 'tail_swish', on: ['tail_1'] }, { clip: 'ear_flick', on: ['ear.L', 'ear.R'] }] },
    { name: 'Stop and look', base: { steps: [['walk', 2.4], ['idle', 3.4]] }, over: [{ clip: 'look_around', on: ['neck'], every: 2.8, wait: 2.4 }, { clip: 'tail_swish', on: ['tail_1'] }] }] },
  { id: 'eagle', group: 'Creatures', title: 'Eagle', lods: WINGS, ops: () => [...read('bases/eagle.json'), LIGHT], blends: [
    { name: 'Glide and beat', base: { steps: [['soar', 3.2], ['flap', 4]], fade: 0.7 } },
    { name: 'Dive and climb', base: { steps: [['soar', 2.6], ['stoop', 1.5], ['flap', 4]], fade: 0.45 } }] },
  { id: 'battle_tank', group: 'Machines', title: 'Battle tank', lods: PARTS, ops: () => [...read('bases/battle_tank.json'), LIGHT], blends: [
    { name: 'Aim on the move', base: 'drive', over: [{ clip: 'aim', on: ['yaw'] }] },
    { name: 'Fire on the move', base: 'drive', over: [{ clip: 'aim', on: ['yaw'] }, { clip: 'fire', on: ['recoil'], every: 1.2, wait: 1 }] }] },
  { id: 'strider', group: 'Machines', title: 'Strider', lods: [0.5, 'far'], ops: () => [...read('examples/strider.rig.json'), { op: 'add_clip', name: 'scan', duration: 5, loop: true, interp: 'smooth', keys: { sensor_pan: [[0, 0], [1, 38], [1.7, 38], [3.1, -38], [3.8, -38], [5, 0]] } }, LIGHT], blends: [
    { name: 'Patrol', base: 'walk', over: [{ clip: 'scan', on: ['sensor_pan'] }] },
    { name: 'Halt and scan', base: { steps: [['walk', 3.6], ['idle', 4]] }, over: [{ clip: 'scan', on: ['sensor_pan'] }] },
    { name: 'Stand to trot', base: { speed: ['idle', 'walk', 'trot'] } }] },
  { id: 'tank_2126', group: 'Machines', title: 'Walking tank', lods: PARTS, ops: () => [...read('examples/tank_2126.rig.json'), LIGHT], blends: [
    { name: 'Walking fire', base: 'walk', over: [{ clip: 'aim', on: ['yaw'] }, { clip: 'fire', on: ['recoil'], every: 1.4, wait: 1 }] },
    { name: 'Drive and aim', base: 'drive', over: [{ clip: 'aim', on: ['yaw'] }] },
    { name: 'Launch the drones', base: { steps: [['deploy', 5], ['stow', 4.8]] } }] },
  // a set of RTS robots: they build themselves, work, fight and fall apart (simplified further, the painted
  // bands sink into the barrels)
  { id: 'rts_worker', group: 'RTS robots', title: 'Worker', lods: [0.5, { like: 'lite', error: 0.02 }], ops: () => [...read('examples/rts_worker.rig.json'), LIGHT], blends: [
    { name: 'A short career', base: { steps: [['spawn', 1.9, 0], ['move', 2.7], ['gather', 3.6], ['move', 1.8], ['build', 3.6], ['explode', 3.4]], fade: 0.2 } },
    { name: 'Weld on the move', base: 'move', over: [{ clip: 'build', on: ['armL', 'armR'] }] }] },
  { id: 'rts_steamroller', group: 'RTS robots', title: 'Steamroller', lods: [0.5, 'far'], ops: () => [...read('examples/rts_steamroller.rig.json'), LIGHT], blends: [
    { name: 'Roll and ram', base: { steps: [['move', 4], ['attack', 1.7]], fade: 0.2 } },
    { name: 'Built, used, blown up', base: { steps: [['spawn', 1.9, 0], ['move', 4], ['attack', 1.7], ['explode', 3.4]], fade: 0.2 } }] },
  { id: 'rts_tower', group: 'RTS robots', title: 'Gun tower', lods: [0.5], ops: () => [...read('examples/rts_tower.rig.json'), LIGHT], blends: [
    { name: 'Track and fire', base: 'idle', over: [{ clip: 'attack', on: ['pitch'], every: 0.9, wait: 0.6 }] },
    { name: 'Built, used, blown up', base: { steps: [['construct', 5.6, 0], ['attack', 1], ['idle', 1], ['attack', 1], ['explode', 5]], fade: 0.2 } }] },
  // capsule hotel pieces: glass, so the parts stay apart (one mesh would make it solid)
  { id: 'capsule_pod', group: 'Capsule hotel', title: 'Capsule', lods: [0.4, 'hull_mid'], ops: () => [...read('examples/capsule_pod.rig.json'), { ...LIGHT, single: false }], blends: [
    { name: 'Settle in for the night', base: { steps: [['drawer_open', 1.4], ['drawer_close', 1.4], ['close', 2.6], ['open', 2.2]], fade: 0.2 } }] },
  { id: 'claw_machine', group: 'Capsule hotel', title: 'Claw machine', lods: ['lite'], ops: () => [...read('examples/claw_machine.rig.json'), { ...LIGHT, single: false }], blends: [
    { name: 'Win a prize', base: 'run', over: [{ clip: 'open', on: ['flap'], every: 5.8, wait: 5.2, fade: 0.3 }] }] },
];
