// kit_hauler: a tracked crane carrier built from the kit (second round of kit units, to grow reusable parts).
// Parts used: trackUnit, turretRing, boom (telescopic, luffing ram), hookBlock, hatch, handrail, exhaust, glassPane,
// platePanels, lightBar, stowageBox, antenna (refinement pass: plated skirts and house, cab visor and work lights).
// Run: node scifi/kit_hauler.gen.mjs -> models/kit_hauler.rig.json. Units metres, +Y up, faces +Z, left is +X.
import { createDoc, FACTION, SIDES, add, scale, trackUnit, turretRing, boom, hookBlock, hatch, handrail, exhaust, glassPane, lamp, chevrons, louvres, stage, r5, platePanels, antenna, lightBar, stowageBox } from '../kit/index.mjs';

// ---------- layout ----------
const TRACK = { x: 1.15, hullX: 0.82, links: 80, pitch: 0.16, width: 0.5, wheels: [1.75, 1.05, 0.35, -0.35, -1.05, -1.75], rollers: { z: [-1.0, 0.7] }, sprocket: { y: 0.66, z: -2.55 }, idler: { y: 0.62, z: [2.2, 3.2] } };
const DECK = 1.06, HULL = { x: 0.82, z0: -2.75, z1: 2.85 };
const RING = [0, DECK, -0.95], RING_R = 0.62;
const HEEL = [0, 2.0, -0.62], BOOM_LEN = 3.0;
const DRIVE_T = 4;

const K = createDoc('kit_hauler', { prefix: 'hl_', order: 'kind', maxTris: 200000, palette: { ...FACTION.colors, lips: '#d0102e' } });
const { bone, fixed, box, hull, cyl } = K;
K.materials(FACTION.materials);

bone('root', null, [0, 0, 0], [0, 0.3, 0]); fixed('root');
bone('hull', 'root', [0, 0.8, 0], [0, 0.8, 0.5]);

// ---------- hull: tub between the tracks, fenders over them, deck ----------
const { x: hx, z0, z1 } = HULL;
hull('hull_tub', 'hull', [[hx, 0.42, z1 - 0.35], [-hx, 0.42, z1 - 0.35], [hx, 0.42, z0 + 0.3], [-hx, 0.42, z0 + 0.3], [hx, DECK, z1], [-hx, DECK, z1], [hx, DECK, z0], [-hx, DECK, z0], [hx, 0.72, z1], [-hx, 0.72, z1], [hx, 0.7, z0], [-hx, 0.7, z0]], 'graphite');
for (const [s, sg] of SIDES) {
  hull(`hull_fender.${s}`, 'hull', [[sg * (hx - 0.02), DECK - 0.04, z1 + 0.05], [sg * 1.43, DECK - 0.04, z1 - 0.05], [sg * (hx - 0.02), DECK + 0.03, z1 + 0.05], [sg * 1.43, DECK + 0.01, z1 - 0.05], [sg * (hx - 0.02), DECK - 0.04, z0 - 0.05], [sg * 1.43, DECK - 0.04, z0 + 0.05], [sg * (hx - 0.02), DECK + 0.03, z0 - 0.05], [sg * 1.43, DECK + 0.01, z0 + 0.05]], 'armour');
  K.plateX(`hull_skirt.${s}`, 'hull', sg * 1.44, 0, 0, [[z1 - 0.1, DECK + 0.005], [z1 - 0.4, 0.62], [z0 + 0.4, 0.62], [z0 + 0.1, DECK + 0.005]], 0.03, 'armour', { chamfer: 0.008 });
  chevrons(K, `hull_hazard.${s}`, 'hull', [sg * 1.457, 0.82, z1 - 0.6], [sg, 0, 0], [0, 0, 1], [0.6, 0.12], { count: 4 });
  lamp(K, `hull_lamp.${s}`, 'hull', [sg * 0.62, 0.92, z1 + 0.002], [0, 0, 1], { r: 0.055 });
  const sk = (y0, y1) => [[sg * 1.455, y0, -2.3], [sg * 1.455, y0, 2.4], [sg * 1.455, y1, 2.4], [sg * 1.455, y1, -2.3]];
  platePanels(K, `hull_skirtband.${s}`, 'hull', sk(0.63, 0.72), [sg, 0, 0], { nu: 6, nv: 1, m: 'graphite', h: 0.01, margin: 0.015, gap: 0.03 });
  platePanels(K, `hull_skirtplate.${s}`, 'hull', sk(0.72, 1.045), [sg, 0, 0], { nu: 6, nv: 1, margin: 0.03, bolts: true, skip: ['5,0'] });
  lamp(K, `hull_tail.${s}`, 'hull', [sg * 0.62, 0.95, z0 - 0.002], [0, 0, -1], { r: 0.045 });
}
box('hull_deck', 'hull', [0, DECK + 0.015, 0], [1.66, 0.03, 5.5], 'gunmetal', { chamfer: 0.008 });
louvres(K, 'hull_vent', 'hull', [-0.42, DECK + 0.03, -2.1], 'y', 'x', [0.6, 0.5], { count: 6 });
platePanels(K, 'hull_glacis', 'hull', [[0.5, 0.72, z1], [-0.5, 0.72, z1], [-0.5, DECK, z1], [0.5, DECK, z1]], [0, 0, 1], { nu: 2, nv: 1, margin: 0.04, bolts: true });
platePanels(K, 'hull_rearplate', 'hull', [[-0.5, 0.7, z0], [0.5, 0.7, z0], [0.5, DECK, z0], [-0.5, DECK, z0]], [0, 0, -1], { nu: 2, nv: 1, margin: 0.04, bolts: true });
for (const sg of [1, -1]) box(`hull_toweye${sg > 0 ? 'L' : 'R'}`, 'hull', [sg * 0.45, 0.6, 2.72], [0.08, 0.1, 0.14], 'signal', { chamfer: 0.012 });
box('hull_pintle', 'hull', [0, 0.62, -2.76], [0.16, 0.1, 0.14], 'gunmetal', { chamfer: 0.015 });
for (const z of [0.15, 0.9]) stowageBox(K, `hull_box${z < 0.5 ? 'a' : 'b'}`, 'hull', [-1.1, 1.08, z], [0.34, 0.24, 0.6], { up: [0, 1, 0], along: [0, 0, 1] });

// ---------- running gear (kit trackUnit: arms, wheels, rollers, sprocket, idler on a tensioner, 70 links) ----------
const tracks = SIDES.map(([s]) => trackUnit(K, { side: s, frame: 'hull', hullPart: 'hull_tub', ...TRACK }));

// ---------- cab: front left, glazed ----------
const C = { x0: 0.3, x1: 1.34, y1: 1.92, z0: 1.55, z1: 2.55 };
hull('hull_cab', 'hull', [[C.x0, DECK, C.z0], [C.x1, DECK, C.z0], [C.x0, DECK, C.z1], [C.x1, DECK, C.z1], [C.x0, C.y1, C.z0], [C.x1, C.y1, C.z0], [C.x0 + 0.04, C.y1, C.z1 - 0.3], [C.x1 - 0.04, C.y1, C.z1 - 0.3]], 'armour');
const W1 = [[C.x1 - 0.1, DECK + 0.42, C.z1 + 0.001], [C.x0 + 0.1, DECK + 0.42, C.z1 + 0.001], [C.x0 + 0.08, C.y1 - 0.06, C.z1 - 0.29], [C.x1 - 0.08, C.y1 - 0.06, C.z1 - 0.29]];
glassPane(K, 'hull_windscreen', 'hull', W1, [0, 0.5, 1]);
glassPane(K, 'hull_sidewindow', 'hull', [[C.x1 + 0.001, DECK + 0.45, C.z0 + 0.12], [C.x1 + 0.001, DECK + 0.45, C.z1 - 0.38], [C.x1 + 0.001, C.y1 - 0.12, C.z1 - 0.38], [C.x1 + 0.001, C.y1 - 0.12, C.z0 + 0.12]], [1, 0, 0]);
const roofHatch = hatch(K, 'cab_hatch', 'hull', [0.62, C.y1, C.z0 + 0.12], [1.02, C.y1, C.z0 + 0.12], { size: [0.4, 0.42, 0.035], opens: [0, 1, 0], deg: 100 });
handrail(K, 'cab_rail', 'hull', [[C.x0 + 0.06, C.y1, C.z0 + 0.08], [C.x0 + 0.06, C.y1, C.z1 - 0.38]], { h: 0.16 });
const stack = exhaust(K, 'stack', 'hull', [1.1, DECK + 0.03, 1.2], { h: 0.95, r: 0.07 });
hull('hull_cab_visor', 'hull', [[0.36, 1.9, 2.22], [1.28, 1.9, 2.22], [0.36, 1.94, 2.22], [1.28, 1.94, 2.22], [0.38, 1.885, 2.4], [1.26, 1.885, 2.4], [0.38, 1.905, 2.4], [1.26, 1.905, 2.4]], 'graphite');
lightBar(K, 'cab_lights', 'hull', [0.82, 1.958, 2.17], [0, 0, 1], [1, 0, 0], { n: 4, length: 0.7, r: 0.03 });
K.cyl('hull_mirror_arm', 'hull', [1.28, 1.72, 2.12], [1.52, 1.72, 2.2], 0.012, 'steel', { segments: 8 });
box('hull_mirror', 'hull', [1.53, 1.66, 2.21], [0.03, 0.2, 0.13], 'graphite', { chamfer: 0.008 });
platePanels(K, 'hull_cabside', 'hull', [[C.x1, 1.1, 1.6], [C.x1, 1.1, 2.1], [C.x1, 1.42, 2.1], [C.x1, 1.42, 1.6]], [1, 0, 0], { nu: 2, nv: 1, h: 0.012, margin: 0.03, bolts: true });
antenna(K, 'cab_ant', 'hull', [1.22, C.y1, 1.62], { h: 1.0 });
handrail(K, 'deck_rail', 'hull', [[-1.35, DECK + 0.01, 1.9], [-1.35, DECK + 0.01, 0.6], [-1.35, DECK + 0.01, -0.6]], { h: 0.42 });
// boom rest on the deck: carries the stowed boom
hull('hull_boomrest', 'hull', [[-0.18, DECK + 0.02, 2.05], [0.18, DECK + 0.02, 2.05], [-0.18, DECK + 0.02, 2.35], [0.18, DECK + 0.02, 2.35], [-0.13, HEEL[1] - 0.17, 2.12], [0.13, HEEL[1] - 0.17, 2.12], [-0.13, HEEL[1] - 0.17, 2.28], [0.13, HEEL[1] - 0.17, 2.28]], 'gunmetal');

// ---------- crane: slewing ring, house with counterweight, telescopic boom, hook ----------
const slew = turretRing(K, 'slew', 'hull', RING, { radius: RING_R, height: 0.1 });
const HY = slew.top[1];
hull('slew_house', 'slew', [[-0.44, HY, -0.25], [0.44, HY, -0.25], [-0.44, HY, -1.55], [0.44, HY, -1.55], [-0.4, HY + 0.62, -0.32], [0.4, HY + 0.62, -0.32], [-0.4, HY + 0.62, -1.5], [0.4, HY + 0.62, -1.5]], 'armour');
box('slew_counterweight', 'slew', [0, HY + 0.3, -1.7], [0.9, 0.5, 0.32], 'gunmetal', { chamfer: 0.03 });
chevrons(K, 'slew_hazard', 'slew', [0, HY + 0.3, -1.861], [0, 0, -1], [1, 0, 0], [0.7, 0.14], { count: 5 });
lamp(K, 'slew_beacon', 'slew', [0.3, HY + 0.62, -1.0], [0, 1, 0], { r: 0.05, depth: 0.06 });
for (const [s, sg] of SIDES) {
  const q = [[sg * 0.44, HY, -0.25], [sg * 0.44, HY, -1.55], [sg * 0.4, HY + 0.62, -1.5], [sg * 0.4, HY + 0.62, -0.32]], n = K.facetNormal(q, [sg, 0.06, 0]);
  platePanels(K, `slew_side.${s}`, 'slew', q, n, { nu: 3, nv: 2, margin: 0.05, bolts: true, skip: sg > 0 ? ['1,1', '2,1'] : [] });
  if (sg > 0) louvres(K, 'slew_vent', 'slew', add(K.facetPoint(q, 0.62, 0.72), scale(n, 0.001)), n, [0, 0, 1], [0.7, 0.18], { count: 7 });
  lamp(K, `slew_worklamp.${s}`, 'slew', [sg * 0.32, HY + 0.45, -0.25 - 0.07 * (0.45 / 0.62) + 0.001], [0, 0.113, 1], { r: 0.045 });
  box(`slew_cw_eye.${s}`, 'slew', [sg * 0.3, HY + 0.585, -1.7], [0.05, 0.08, 0.12], 'gunmetal', { chamfer: 0.01 });
}
antenna(K, 'slew_ant', 'slew', [-0.28, HY + 0.62, -1.38], { h: 0.8 });
const B = boom(K, 'boom', 'slew', HEEL, [0, 0, 1], { length: BOOM_LEN, size: [0.28, 0.34], axis: 'x', min: -62, max: 0, stages: [{ length: 2.5 }, { length: 2.1 }],
  heelRoot: [0, HY + 0.62, HEEL[2]], ram: { from: [0, HY + 0.32, -0.2], fromRoot: [0, HY + 0.32, -0.29], at: 0.6 } });
const H = hookBlock(K, 'hook', B, { drop: 0.55, winch: [-0.15, 0.9] });
// the boom body tapers to 92% width at its end: the side face is 0.1310 m off the axis at 2.4 m along
for (const [s, sg] of SIDES) chevrons(K, `boom_hazard.${s}`, 'boom', [sg * 0.1316, HEEL[1], HEEL[2] + 2.4], [sg, 0, 0], [0, 0, 1], [0.6, 0.12], { count: 4 });

// ---------- clips ----------
const D = DRIVE_T;
K.O('add_clip', { name: 'idle', duration: 3, keys: { [stack.cap]: [[0, 0], [1.5, 12], [3, 0]] }, interp: 'smooth' });
K.O('add_clip', { name: 'drive', duration: D, keys: { ...Object.assign({}, ...tracks.map((t) => t.driveKeys(D))), [stack.cap]: [[0, 0], [D / 4, 28], [D / 2, 8], [(3 * D) / 4, 30], [D, 0]] }, interp: 'linear' });
{ // deploy: open the cab hatch, raise the boom off its rest, slew 35 deg, run the stages out, pay out the winch
  const T = 6;
  K.O('add_clip', { name: 'deploy', duration: T, loop: false, interp: 'ease', keys: {
    [roofHatch.bone]: stage(0.1, 0.8, 0, roofHatch.open, T), boom: stage(0.6, 2.6, 0, -55, T), slew: stage(2.4, 3.6, 0, 35, T),
    ...B.extendKeys(T, 3.4, 4.8, 0.9), hook: stage(4.6, 5.8, 0, 0.8, T) } });
}
{ // work (loop, boom out): slew to and fro, the hook goes up and down
  const T = 6, out = Object.fromEntries(B.stages.map((s) => [s.bone, [[0, r5(s.ext * 0.9)], [T, r5(s.ext * 0.9)]]]));
  K.O('add_clip', { name: 'work', duration: T, interp: 'smooth', keys: { [roofHatch.bone]: [[0, roofHatch.open], [T, roofHatch.open]], boom: [[0, -55], [T / 2, -48], [T, -55]], slew: [[0, 35], [T / 2, -25], [T, 35]], ...out, hook: [[0, 0.8], [T / 4, 0.1], [T / 2, 0.1], [(3 * T) / 4, 0.8], [T, 0.8]] } });
}
{ // stow: the reverse, in another order
  const T = 6;
  K.O('add_clip', { name: 'stow', duration: T, loop: false, interp: 'ease', keys: {
    hook: stage(0.1, 1.0, 0.8, 0, T), ...B.extendKeys(T, 0.8, 2.2, 0, 0.9), slew: stage(2.0, 3.3, 35, 0, T), boom: stage(3.1, 5.2, -55, 0, T), [roofHatch.bone]: stage(5.1, 5.9, roofHatch.open, 0, T) } });
}

// ---------- kissing mode (Gearfall): cartoon lips that pop out of the cab roof by the hatch ----------
// Bone `lips` (free: the game may move it anywhere) carries two hinged halves, lips.L / lips.R, each an upper and a lower
// lip. At bind the halves are folded up (both point +Y, overlapping) into a 0.34 x 0.2 m bud stowed INSIDE the cab, so
// ordinary play looks as before. pucker lifts the bud up through the roof just ahead of the opening hatch, unfolds the
// halves to ~1.0 m wide lips and pushes them forward. They float (cartoon), so the audit lists them as free.
const LIPS = [0.82, 1.3, 2.0];            // stowed centre: under the hatch, inside the cab
const LIPS_UP = 1.0, LIPS_FWD = 0.6;      // pucker: centre ends at [0.82, 2.30, 2.60]
const LIPS_OPEN = 90;                     // lips.L / lips.R hinge value with the lips spread
K.materials([['lips', 'gloss', { rough: 0.16, metal: 0 }]]);
bone('lips', 'hull', LIPS, add(LIPS, [0, 0, 0.2]));
for (const [s, sg] of SIDES) {
  bone(`lips.${s}`, 'lips', LIPS, add(LIPS, [0, 0.25, 0]));
  K.hinge(`lips.${s}`, sg > 0 ? '-z' : 'z', 0, LIPS_OPEN);
}
K.O('add_pose', { name: 'lips_open', joints: { 'lips.L': LIPS_OPEN, 'lips.R': LIPS_OPEN } });
{ // [lateral distance from the centre, y, z] in the lips' own frame, authored spread (pose lips_open)
  const upper = [[0.01, 0.105, 0.07], [0.09, 0.15, 0.06], [0.22, 0.12, 0.045], [0.36, 0.07, 0.02], [0.47, 0.03, -0.03],
    [0.01, 0.03, 0.085], [0.15, 0.03, 0.075], [0.32, 0.03, 0.045], [0.01, 0.1, -0.05], [0.2, 0.1, -0.06], [0.35, 0.05, -0.05], [0.01, 0.015, -0.03], [0.3, 0.015, -0.04]];
  const lower = [[0.01, -0.03, 0.085], [0.15, -0.03, 0.075], [0.32, -0.03, 0.045], [0.46, -0.03, -0.03], [0.01, -0.09, 0.1], [0.15, -0.085, 0.09], [0.3, -0.06, 0.06],
    [0.01, -0.165, 0.05], [0.15, -0.15, 0.04], [0.3, -0.1, 0.02], [0.01, -0.13, -0.05], [0.2, -0.1, -0.06], [0.01, -0.02, -0.04], [0.3, -0.03, -0.05]];
  const at = (sg, [u, y, z]) => add(LIPS, [sg * u, y, z]);
  for (const [s, sg] of SIDES) for (const [part, pts] of [['upper', upper], ['lower', lower]]) hull(`lips_${part}.${s}`, `lips.${s}`, pts.map((p) => at(sg, p)), 'lips', { radius: 0.022, pose: 'lips_open' });
  // the mouth line: a dark strip set back between the lips, so they read as two lips from far off
  for (const [s, sg] of SIDES) hull(`lips_mouth.${s}`, `lips.${s}`, [[0.01, 0.012, 0.07], [0.3, 0.012, 0.045], [0.44, 0.005, -0.02], [0.01, -0.012, 0.07], [0.3, -0.012, 0.045], [0.44, -0.005, -0.02], [0.01, 0.012, -0.03], [0.01, -0.012, -0.03], [0.3, 0, -0.03]].map((p) => at(sg, p)), 'graphite', { pose: 'lips_open' });
}
K.allow('lips_*', 'hull_cab', 'the lips stow inside the cab and pop out through its roof by the hatch');
K.allow('lips_*.L', 'lips_*.R', 'lip halves fold over each other when stowed and meet at the centre when spread');
{ // clips: only the lips, the hatch, and (swoon / victory) the hull, boom and slew. One-shots.
  const H = roofHatch.bone, OPEN = roofHatch.open, out = [0, LIPS_UP, LIPS_FWD], halves = (k) => ({ 'lips.L': k, 'lips.R': k });
  K.O('add_clip', { name: 'pucker', duration: 0.4, loop: false, fps: 60, interp: 'smooth', keys: { [H]: [[0, 0], [0.16, OPEN], [0.4, OPEN]], ...halves([[0, 0], [0.18, 0], [0.3, LIPS_OPEN], [0.4, LIPS_OPEN]]) },
    moves: { lips: [[0, [0, 0, 0]], [0.04, [0, 0, 0]], [0.2, [0, LIPS_UP, 0]], [0.27, [0, LIPS_UP, 0]], [0.4, out]] } });
  K.O('add_clip', { name: 'smooch', duration: 0.35, loop: false, fps: 60, interp: 'smooth', keys: { [H]: [[0, OPEN], [0.35, OPEN]], ...halves([[0, LIPS_OPEN], [0.14, LIPS_OPEN - 12], [0.35, LIPS_OPEN]]) },
    moves: { lips: [[0, out], [0.14, [0, LIPS_UP + 0.02, LIPS_FWD + 0.35]], [0.35, out]] } });
  K.O('add_clip', { name: 'swoon', duration: 1.5, loop: false, interp: 'smooth', keys: {
    hull: [[0, [0, 0, 0]], [0.25, [-1.4, 0, 1.2]], [0.55, [0.9, 0, -1.2]], [0.85, [-0.6, 0, 0.7]], [1.15, [0.3, 0, -0.4]], [1.5, [0, 0, 0]]],
    boom: [[0, 0], [0.25, -28], [0.5, -10], [0.7, -18], [0.9, -6], [1.1, -11], [1.3, -3], [1.5, 0]],
    [H]: [[0, OPEN], [0.2, 60], [0.35, OPEN], [0.5, 55], [0.65, OPEN], [0.8, 70], [0.95, OPEN], [1.5, OPEN]],
    lips: [[0, [0, 0, 0]], [0.5, [0, 0, 8]], [1.0, [0, 0, -6]], [1.5, [0, 0, 0]]],
    ...halves([[0, LIPS_OPEN], [0.4, LIPS_OPEN - 8], [0.8, LIPS_OPEN], [1.1, LIPS_OPEN - 6], [1.5, LIPS_OPEN]]) },
    moves: { lips: [[0, out], [0.4, [0, LIPS_UP - 0.08, LIPS_FWD + 0.02]], [1.0, [0, LIPS_UP - 0.05, LIPS_FWD]], [1.5, out]],
      hull: [[0, [0, 0, 0]], [0.25, [0, 0.03, 0]], [0.55, [0, 0.025, 0]], [0.85, [0, 0.012, 0]], [1.15, [0, 0.005, 0]], [1.5, [0, 0, 0]]] } });
  K.O('add_clip', { name: 'victory', duration: 2, loop: false, interp: 'smooth', keys: {
    boom: [[0, 0], [0.35, -38], [0.6, -50], [0.85, -36], [1.1, -50], [1.35, -36], [1.65, -30], [2, 0]],
    slew: [[0, 0], [0.35, 0], [0.55, 18], [0.8, -18], [1.05, 18], [1.3, -18], [1.5, 0], [2, 0]],
    [H]: [[0, OPEN], [0.5, 70], [0.7, OPEN], [0.9, 70], [1.1, OPEN], [2, OPEN]],
    ...halves([[0, LIPS_OPEN], [0.6, LIPS_OPEN - 10], [0.8, LIPS_OPEN], [1.2, LIPS_OPEN - 10], [1.4, LIPS_OPEN], [2, LIPS_OPEN]]) },
    moves: { lips: [[0, out], [0.6, [0, LIPS_UP + 0.05, LIPS_FWD + 0.15]], [0.8, out], [1.2, [0, LIPS_UP + 0.05, LIPS_FWD + 0.15]], [1.4, out], [2, out]] } });
  // unpucker: pucker in reverse (pull back, fold, sink into the cab, shut the hatch), back to the bind pose
  K.O('add_clip', { name: 'unpucker', duration: 0.5, loop: false, fps: 60, interp: 'smooth', keys: { [H]: [[0, OPEN], [0.36, OPEN], [0.5, 0]], ...halves([[0, LIPS_OPEN], [0.1, LIPS_OPEN], [0.24, 0], [0.5, 0]]) },
    moves: { lips: [[0, out], [0.12, [0, LIPS_UP, 0]], [0.2, [0, LIPS_UP, 0]], [0.36, [0, 0, 0]], [0.5, [0, 0, 0]]] } });
}

K.audit({ root: ['hull_*'], free: ['lips_*'], chains: [['idle', 'drive'], ['drive', 'idle'], ['idle', 'deploy'], ['deploy', 'work'], ['work', 'stow'], ['stow', 'idle'],
  ['idle', 'pucker'], ['pucker', 'smooch'], ['smooch', 'smooch'], ['pucker', 'swoon'], ['smooch', 'swoon'], ['pucker', 'victory'], ['smooch', 'victory'], ['swoon', 'unpucker'], ['victory', 'unpucker'], ['unpucker', 'idle']] });
// RF_KIT_NO_WRITE=1: build the doc without writing it (tools/test.mjs imports the generators)
export const doc = process.env.RF_KIT_NO_WRITE ? K.doc() : K.write();
console.log(`ops ${doc.ops.length}, solids ${doc.ops.filter((o) => o.op === 'add_solid').length - doc.ops.filter((o) => o.op === 'boolean').length} net, idler z ${tracks[0].idlerZ.toFixed(3)}, wheel y ${tracks[0].wheelY.toFixed(4)}, loop ${tracks[0].length.toFixed(4)} m`);
