// kit_rover: a six-wheeled scout rover built with the parts kit (kit/mech.mjs), as the trial unit for the speed-up work.
// Rocker-bogie suspension, steering front and rear wheels, a folding telescopic sensor mast, a rear ramp.
// Run: node scifi/kit_rover.gen.mjs -> models/kit_rover.rig.json. Units metres, +Y up, faces +Z, left is +X.
import { createDoc, FACTION, SIDES, ring, add, scale, wheel, louvres, chevrons, lamp, boltRow, stage, platePanels, antenna, lightBar, stowageBox, grabRail, hatch } from '../kit/index.mjs';
import { kissLips, kissClips, KISS_CHAINS } from './kiss_lips.mjs';

// ---------- dimensions ----------
const R_WHEEL = 0.38, W_WHEEL = 0.3, TRACK_X = 1.12;           // wheel radius, width, wheel centre-plane x
const WZ = { f: 1.55, m: 0, r: -1.45 };                          // wheel stations
const BODY = { x: 0.78, y0: 0.72, y1: 1.32, z0: -2.0, z1: 2.15 };  // hull
const ROCKER_PIVOT = [0.86, 0.98, 0.35], BOGIE_PIVOT = [0.86, 0.97, -0.72];
const ARM_X = TRACK_X - 0.23;                                    // where beams and knuckles end, clear of the wheel's inner face
const MAST_PIVOT = [0, 1.66, -1.55], MAST_LEN = 1.1, MAST_EXT = 0.75;
const RAMP_HINGE = [0, 0.74, -2.0], RAMP_LEN = 0.8, RAMP_W = 1.1, RAMP_DOWN = -151; // closed (vertical) to the lip on the ground
const DRIVE_T = 2.4;                                             // one wheel turn per drive loop

const K = createDoc('kit_rover', { prefix: 'rv_', order: 'kind', palette: { ...FACTION.colors, lips: '#d0102e' } });
const { bone, hinge, slide, fixed, box, cyl, hull } = K;
K.materials(FACTION.materials);

// ---------- body ----------
bone('root', null, [0, 0, 0], [0, 0.3, 0]); fixed('root');
bone('body', 'root', [0, 1.0, 0], [0, 1.0, 0.5]);
const { x: bx, y0, y1, z0, z1 } = BODY;
hull('body', 'body', [[bx, y1, z1 - 0.35], [-bx, y1, z1 - 0.35], [bx, y1, z0], [-bx, y1, z0], [bx, y0 + 0.12, z1], [-bx, y0 + 0.12, z1], [bx, y0, z1 - 0.3], [-bx, y0, z1 - 0.3], [bx, y0, z0], [-bx, y0, z0], [bx * 0.86, y1 + 0.08, z1 - 0.55], [-bx * 0.86, y1 + 0.08, z1 - 0.55], [bx * 0.86, y1 + 0.08, z0 + 0.1], [-bx * 0.86, y1 + 0.08, z0 + 0.1]], 'armour');
box('deck', 'body', [0, y1 + 0.095, -0.2], [1.2, 0.04, 2.6], 'graphite', { chamfer: 0.01 });
box('belly', 'body', [0, y0 - 0.03, 0], [1.2, 0.08, 3.6], 'gunmetal', { chamfer: 0.015 });
louvres(K, 'vent', 'body', [0.32, y1 + 0.115, 0.55], 'y', 'z', [0.8, 0.36], { count: 7 });
louvres(K, 'vent2', 'body', [-0.32, y1 + 0.115, 0.55], 'y', 'z', [0.8, 0.36], { count: 7 });
// the sloped nose facet carries a band, hazard chevrons and the headlamps
const NOSE = [[bx, y0 + 0.12, z1], [-bx, y0 + 0.12, z1], [-bx, y1, z1 - 0.35], [bx, y1, z1 - 0.35]], OUT = [0, 0.4, 1];
const nN = K.facetNormal(NOSE, OUT), onNose = (u, v, d = 0) => add(K.facetPoint(NOSE, u, v), scale(nN, d));
K.facetPlate('nose_band', 'body', NOSE, OUT, [0.04, 0.96], [0.3, 0.46], 0.02, 'graphite');
chevrons(K, 'nose_hazard', 'body', onNose(0.5, 0.38, 0.02), nN, [1, 0, 0], [1.0, 0.1], { count: 6 });
for (const [s, sg] of SIDES) {
  lamp(K, `headlamp.${s}`, 'body', onNose(0.5 - sg * 0.32, 0.72), nN, { r: 0.06 });
  boltRow(K, `deck_bolts.${s}`, 'body', [sg * 0.56, y1 + 0.115, -1.4], 'y', [0, 0, 0.25], 10);
  // flank plating (the plate over the rocker drum left out), a dark band on the top chamfer, side markers, grab rails
  const side = [[sg * bx, y0, z0], [sg * bx, y0, z1 - 0.3], [sg * bx, y1, z1 - 0.35], [sg * bx, y1, z0]];
  platePanels(K, `flank.${s}`, 'body', side, [sg, 0, 0], { nu: 5, nv: 2, bolts: true });
  const cham = [[sg * bx, y1, z0], [sg * bx, y1, z1 - 0.35], [sg * bx * 0.86, y1 + 0.08, z1 - 0.55], [sg * bx * 0.86, y1 + 0.08, z0 + 0.1]];
  platePanels(K, `chamfer.${s}`, 'body', cham, [sg, 1, 0], { nu: 6, nv: 1, m: 'graphite', h: 0.01, margin: 0.03, gap: 0.03 });
  lamp(K, `marker_r.${s}`, 'body', [sg * (bx + 0.001), y1 - 0.03, z0 + 0.15], [sg, 0, 0], { r: 0.022, depth: 0.015 });
  // boarding handles on the rear face either side of the ramp
  grabRail(K, `grab.${s}`, 'body', [sg * 0.7, 0.92, z0 - 0.001], [sg * 0.7, 1.22, z0 - 0.001], [0, 0, -1], { standoff: 0.05 });
  // front wheel arch: flat at deck level over the kingpin (its top rises to 1.31 at the rocker limit; this underside is at 1.335),
  // then sloping down outboard of it to a lip over the tyre (tyre top 0.97 at the limit), bolts along the fold, a marker on the lip
  const arch = (nm, pts, m) => hull(nm, 'body', [1.17, 1.95].flatMap((z) => pts.map(([x, y, t]) => [sg * x, y, z + (t ? (z > 1.5 ? -0.04 : 0.04) : 0)])), m);
  arch(`fender.${s}`, [[0.72, 1.335], [0.7, 1.39, 1], [0.99, 1.39, 1], [0.99, 1.335]], 'armour');
  arch(`fender_slope.${s}`, [[0.97, 1.335], [0.97, 1.39, 1], [1.31, 1.2, 1], [1.31, 1.14]], 'armour');
  arch(`fender_lip.${s}`, [[1.27, 1.04], [1.31, 1.04], [1.31, 1.2, 1], [1.27, 1.2]], 'graphite');
  boltRow(K, `fender_bolts.${s}`, 'body', [sg * 0.94, 1.39, 1.25], 'y', [0, 0, 0.105], 7);
  lamp(K, `marker_f.${s}`, 'body', [sg * 1.311, 1.12, 1.85], [sg, 0, 0], { r: 0.022, depth: 0.015 });
  // deck stowage boxes either side of the stowed mast, antennas at the rear corners
  stowageBox(K, `deck_box.${s}`, 'body', [sg * 0.4, y1 + 0.115, -0.95], [0.26, 0.16, 0.5], { up: [0, 1, 0], along: [0, 0, 1] });
  antenna(K, `ant.${s}`, 'body', [sg * 0.5, y1 + 0.08, -1.75], { h: sg > 0 ? 0.9 : 0.6 });
}
// front bumper with tow hooks, and a light bar across the nose top
box('bumper', 'body', [0, y0 + 0.06, z1 + 0.04], [1.3, 0.12, 0.1], 'graphite', { chamfer: 0.02 });
for (const sg of [1, -1]) box(`bumper_arm${sg > 0 ? 'L' : 'R'}`, 'body', [sg * 0.3, 0.77, 2.06], [0.08, 0.06, 0.2], 'gunmetal', { chamfer: 0.008 }); // brackets back into the nose
for (const sg of [1, -1]) { box(`tow_${sg > 0 ? 'L' : 'R'}`, 'body', [sg * 0.42, y0 + 0.02, z1 + 0.12], [0.06, 0.06, 0.08], 'signal', { chamfer: 0.01 }); }
lightBar(K, 'nose_lights', 'body', onNose(0.5, 0.92, 0.0), nN, [1, 0, 0], { n: 5, length: 0.9, r: 0.03 });

// ---------- rocker-bogie suspension, one side at a time ----------
for (const [s, sg] of SIDES) {
  const X = (p) => [sg * p[0], p[1], p[2]];
  const rk = `rocker.${s}`, bg = `bogie.${s}`;
  bone(rk, 'body', X(ROCKER_PIVOT), X([ROCKER_PIVOT[0], ROCKER_PIVOT[1], ROCKER_PIVOT[2] + 0.4])); hinge(rk, 'x', -10, 10);
  bone(bg, rk, X(BOGIE_PIVOT), X([BOGIE_PIVOT[0], BOGIE_PIVOT[1], BOGIE_PIVOT[2] - 0.4])); hinge(bg, 'x', -6, 6);
  // rocker: pivot drum on the hull side, hub, and a beam forward to the front steering head and back to the bogie pivot
  cyl(`${rk}_drum`, 'body', X([bx - 0.01, ROCKER_PIVOT[1], ROCKER_PIVOT[2]]), X([ROCKER_PIVOT[0] - 0.04, ROCKER_PIVOT[1], ROCKER_PIVOT[2]]), 0.09, 'gunmetal');
  cyl(`${rk}_hub`, rk, X([ROCKER_PIVOT[0] - 0.05, ROCKER_PIVOT[1], ROCKER_PIVOT[2]]), X([ROCKER_PIVOT[0] + 0.07, ROCKER_PIVOT[1], ROCKER_PIVOT[2]]), 0.11, 'graphite');
  K.allow(`${rk}_hub`, `${rk}_drum`, 'rocker hub on its pivot drum');
  const fHead = X([ARM_X, 1.0, WZ.f]), rHead = X([ARM_X, 0.97, WZ.r]), bPiv = X(BOGIE_PIVOT);
  hull(`${rk}_beam`, rk, [...ring(X(ROCKER_PIVOT), 'x', 0.07, 8), ...ring(add(fHead, [0, 0, -0.1]), 'x', 0.055, 8), ...ring(bPiv, 'x', 0.06, 8)], 'armour');
  // bogie: pivot boss, a beam down to the mid axle and on to the rear steering head
  cyl(`${bg}_boss`, bg, X([bx + 0.016, BOGIE_PIVOT[1], BOGIE_PIVOT[2]]), X([BOGIE_PIVOT[0] + 0.08, BOGIE_PIVOT[1], BOGIE_PIVOT[2]]), 0.085, 'graphite');
  K.allow(`${bg}_boss`, `${rk}_beam`, 'bogie pivot boss in the rocker end');
  const mAx = X([ARM_X, R_WHEEL, WZ.m]);
  hull(`${bg}_beam`, bg, [...ring(bPiv, 'x', 0.065, 8), ...ring(add(mAx, [0, 0.03, 0]), 'x', 0.06, 8), ...ring(add(rHead, [0, 0, 0.1]), 'x', 0.055, 8)], 'armour');
  // steering heads (front on the rocker, rear on the bogie): a vertical kingpin, knuckle down to the axle, wheel
  for (const [end, parent, head, z] of [['f', rk, fHead, WZ.f], ['r', bg, rHead, WZ.r]]) {
    const st = `steer_${end}.${s}`, wh = `wheel_${end}.${s}`;
    bone(st, parent, head, add(head, [0, -0.3, 0])); hinge(st, 'y', -25, 25);
    bone(wh, st, X([TRACK_X, R_WHEEL, z]), X([TRACK_X + 0.2, R_WHEEL, z])); hinge(wh, 'x');
    cyl(`${st}_kingpin`, parent, add(head, [0, 0.1, 0]), add(head, [0, -0.06, 0]), 0.05, 'steel');
    hull(`${st}_knuckle`, st, [...ring(add(head, [0, -0.04, 0]), 'y', 0.07, 8), ...ring(X([ARM_X, R_WHEEL, z]), 'x', 0.075, 8)], 'gunmetal');
    K.allow(`${st}_kingpin`, `${st}_knuckle`, 'kingpin through the steering knuckle');
    K.allow(`${st}_kingpin`, `${parent}_beam`, 'kingpin seated in the beam end');
    wheel(K, wh, wh, X([TRACK_X, R_WHEEL, z]), [sg, 0, 0], { radius: R_WHEEL, width: W_WHEEL, axle: { bone: st, to: X([ARM_X - 0.02, R_WHEEL, z]) } });
  }
  bone(`wheel_m.${s}`, bg, X([TRACK_X, R_WHEEL, WZ.m]), X([TRACK_X + 0.2, R_WHEEL, WZ.m])); hinge(`wheel_m.${s}`, 'x');
  wheel(K, `wheel_m.${s}`, `wheel_m.${s}`, X([TRACK_X, R_WHEEL, WZ.m]), [sg, 0, 0], { radius: R_WHEEL, width: W_WHEEL, axle: { bone: bg, to: X([ARM_X - 0.02, R_WHEEL, WZ.m]) } });
}

// ---------- sensor mast: folds flat along the deck, a geared motor raises it, it telescopes, the head spins ----------
bone('mast', 'body', MAST_PIVOT, add(MAST_PIVOT, [0, 0, MAST_LEN])); hinge('mast', 'x', -90, 0); // 0 = stowed forward along the deck, -90 = upright
bone('mast_ext', 'mast', add(MAST_PIVOT, [0, 0, MAST_LEN - 0.2]), add(MAST_PIVOT, [0, 0, MAST_LEN + 0.3])); slide('mast_ext', 'roll', 0, MAST_EXT);
bone('mast_head', 'mast_ext', add(MAST_PIVOT, [0, 0, MAST_LEN + 0.3]), add(MAST_PIVOT, [0, 0, MAST_LEN + 0.5])); hinge('mast_head', 'roll');
const deckTop = y1 + 0.115, cheekH = MAST_PIVOT[1] + 0.05 - deckTop;
for (const sg of [1, -1]) box(`mast_cheek${sg > 0 ? 'L' : 'R'}`, 'body', [sg * 0.19, deckTop + cheekH / 2 - 0.004, MAST_PIVOT[2]], [0.06, cheekH, 0.2], 'gunmetal', { chamfer: 0.01 });
cyl('mast_hinge', 'mast', add(MAST_PIVOT, [-0.17, 0, 0]), add(MAST_PIVOT, [0.17, 0, 0]), 0.07, 'graphite');
K.allow('mast_hinge', 'mast_cheek*', 'mast hinge drum through its cheeks');
cyl('mast_motor', 'body', [0.218, MAST_PIVOT[1], MAST_PIVOT[2]], [0.34, MAST_PIVOT[1], MAST_PIVOT[2]], 0.075, 'graphite'); // geared motor on the outside of the cheek
box('mast_tube', 'mast', add(MAST_PIVOT, [0, 0, MAST_LEN / 2]), [0.16, 0.16, MAST_LEN], 'armour', { chamfer: 0.015 });
// the stage is longer than its stroke: still 10 cm inside the tube at full extension
box('mast_inner', 'mast_ext', add(MAST_PIVOT, [0, 0, MAST_LEN - 0.275]), [0.11, 0.11, 1.15], 'steel', { chamfer: 0.008 });
K.allow('mast_inner', 'mast_tube', 'telescoping stage inside the mast tube');
hull('mast_dome', 'mast_head', [...ring(add(MAST_PIVOT, [0, 0, MAST_LEN + 0.28]), 'z', 0.2, 12), ...ring(add(MAST_PIVOT, [0, 0, MAST_LEN + 0.42]), 'z', 0.14, 12)], 'graphite');
K.allow('mast_inner', 'mast_dome', 'stage end in the sensor head bearing');
lamp(K, 'mast_eye', 'mast_head', add(MAST_PIVOT, [0, 0.17, MAST_LEN + 0.36]), [0, 1, 0], { r: 0.045 });

// ---------- rear ramp: hinged at the bottom of the rear face, driven by motors at the hinge ends ----------
bone('ramp', 'body', RAMP_HINGE, add(RAMP_HINGE, [0, RAMP_LEN, 0])); hinge('ramp', 'x', RAMP_DOWN, 0); // - tips the top rearward and down
box('ramp_plate', 'ramp', add(RAMP_HINGE, [0, RAMP_LEN / 2 + 0.02, -0.042]), [RAMP_W, RAMP_LEN - 0.04, 0.07], 'armour', { chamfer: 0.012 });
cyl('ramp_hinge', 'body', add(RAMP_HINGE, [-RAMP_W / 2, 0, 0]), add(RAMP_HINGE, [RAMP_W / 2, 0, 0]), 0.045, 'graphite');
K.allow('ramp_hinge', 'ramp_plate', 'ramp hinge barrel');
for (const sg of [1, -1]) cyl(`ramp_motor${sg > 0 ? 'L' : 'R'}`, 'body', add(RAMP_HINGE, [sg * (RAMP_W / 2 + 0.002), 0, 0]), add(RAMP_HINGE, [sg * (RAMP_W / 2 + 0.11), 0, 0]), 0.07, 'graphite');
chevrons(K, 'ramp_hazard', 'ramp', add(RAMP_HINGE, [0, RAMP_LEN - 0.12, -0.077]), [0, 0, -1], 'x', [0.9, 0.12], { count: 5 });

// ---------- clips ----------
const wheels = SIDES.flatMap(([s]) => ['f', 'm', 'r'].map((e) => `wheel_${e}.${s}`));
K.O('add_clip', { name: 'idle', duration: 3, keys: { mast_head: [[0, 0], [3, 0]] } });
{ // drive in place on flat ground: wheels turn, steering trims (the suspension only articulates over terrain)
  const T = DRIVE_T, keys = Object.fromEntries(wheels.map((w) => [w, [[0, 0], [T, 360]]]));
  for (const e of ['f', 'r']) for (const [s] of SIDES) keys[`steer_${e}.${s}`] = [[0, 0], [T / 2, e === 'f' ? 6 : -6], [T, 0]];
  K.O('add_clip', { name: 'drive', duration: T, interp: 'smooth', keys });
}
{ const T = 3.2; K.O('add_clip', { name: 'deploy_mast', duration: T, loop: false, interp: 'ease', keys: { mast: stage(0.2, 1.6, 0, -90, T), mast_ext: stage(1.7, 2.6, 0, MAST_EXT, T), mast_head: [[0, 0], [2.6, 0], [T, 120]] } }); }
{ const T = 2.6; K.O('add_clip', { name: 'ramp_down', duration: T, loop: false, interp: 'ease', keys: { ramp: stage(0.15, 2.4, 0, RAMP_DOWN, T) } }); }
{ const T = 2.6; K.O('add_clip', { name: 'ramp_up', duration: T, loop: false, interp: 'ease', keys: { ramp: stage(0.2, 2.45, RAMP_DOWN, 0, T) } }); }

// ---------- kissing mode (Gearfall): a roof hatch on the nose deck and cartoon lips that pop out of it ----------
// The hatch is hinged at its rear edge and lifts its front edge up and back; under it a dark well plate reads as the
// opening. The lips bud is stowed inside the hull under the hatch (folded, see scifi/kiss_lips.mjs); pucker lifts it
// up through the hatch, spreads it to ~0.9 m wide lips and pushes them out over the nose. They float (cartoon).
const NOSE_HATCH = { z: 1.12, w: 0.44, l: 0.42 }, ROOF = y1 + 0.08;
const noseHatch = hatch(K, 'nose_hatch', 'body', [NOSE_HATCH.w / 2, ROOF, NOSE_HATCH.z], [-NOSE_HATCH.w / 2, ROOF, NOSE_HATCH.z], { size: [NOSE_HATCH.w, NOSE_HATCH.l, 0.035], opens: [0, 1, 0], deg: 80 });
box('nose_hatch_well', 'body', [0, ROOF - 0.0005, NOSE_HATCH.z + 0.02 + NOSE_HATCH.l / 2], [NOSE_HATCH.w - 0.06, 0.002, NOSE_HATCH.l - 0.06], 'graphite');
const LIPS = [0, 0.9, 1.34], LIPS_S = 0.9;
const LIPS_UP = 0.74, LIPS_OUT = [0, 0.65, 0.95];  // full pucker: lips centre at [0, 1.55, 2.29], over the nose
kissLips(K, { parent: 'body', at: LIPS, s: LIPS_S });
K.allow('lips_*', 'body', 'the lips stow inside the hull and pop out through the nose hatch');
K.allow('lips_*', 'nose_hatch_well', 'the lips rise through the hatch opening');
kissClips(K, { door: noseHatch, UP: LIPS_UP, out: LIPS_OUT, extra: {
  // swoon: the body rocks and sinks on its springs, the mast flops up and down, the sensor head spins dizzy, the ramp sags
  swoon: { keys: {
    body: [[0, [0, 0, 0]], [0.25, [-1.2, 0, 1.2]], [0.55, [0.8, 0, -1.0]], [0.85, [-0.5, 0, 0.6]], [1.15, [0.25, 0, -0.3]], [1.5, [0, 0, 0]]],
    mast: [[0, 0], [0.25, -34], [0.5, -8], [0.7, -22], [0.9, -5], [1.1, -12], [1.3, -2], [1.5, 0]],
    mast_head: [[0, 0], [1.5, 360]],
    ramp: [[0, 0], [0.3, -14], [0.6, -4], [0.9, -10], [1.2, -2], [1.5, 0]],
    'steer_f.L': [[0, 0], [0.4, 12], [0.8, -9], [1.2, 5], [1.5, 0]], 'steer_f.R': [[0, 0], [0.4, -12], [0.8, 9], [1.2, -5], [1.5, 0]] },
    // (it floats up off its wheels as it rocks, so no tyre dips into the ground)
    moves: { body: [[0, [0, 0, 0]], [0.25, [0, 0.06, 0]], [0.55, [0, 0.045, 0]], [0.85, [0, 0.03, 0]], [1.15, [0, 0.014, 0]], [1.5, [0, 0, 0]]] } },
  // victory: the mast pumps up and down, telescopes, the head spins, the body wiggles and hops
  victory: { keys: {
    mast: [[0, 0], [0.35, -70], [0.6, -45], [0.85, -80], [1.1, -45], [1.35, -80], [1.7, -50], [2, 0]],
    mast_ext: [[0, 0], [0.5, 0], [0.75, 0.5], [1.0, 0.1], [1.25, 0.6], [1.55, 0], [2, 0]],
    mast_head: [[0, 0], [0.4, 0], [1.7, 720], [2, 720]],
    body: [[0, [0, 0, 0]], [0.4, [0, 0, 0]], [0.6, [0, 7, 0]], [0.85, [0, -7, 0]], [1.1, [0, 7, 0]], [1.35, [0, -7, 0]], [1.6, [0, 0, 0]], [2, [0, 0, 0]]] },
    moves: { body: [[0, [0, 0, 0]], [0.4, [0, 0, 0]], [0.6, [0, 0.08, 0]], [0.72, [0, 0, 0]], [1.1, [0, 0.08, 0]], [1.22, [0, 0, 0]], [2, [0, 0, 0]]] } },
} });

// ---------- audit: what must hold (check reports any of it) ----------
K.audit({
  root: ['body'],
  free: ['lips_*'],
  chains: [['idle', 'drive'], ['drive', 'idle'], ['idle', 'ramp_down'], ['ramp_down', 'ramp_up'], ['ramp_up', 'idle'], ['idle', 'deploy_mast'], ...KISS_CHAINS],
  contacts: [
    ...SIDES.flatMap(([s, sg]) => [['f', `steer_f.${s}`], ['m', `bogie.${s}`], ['r', `steer_r.${s}`]].map(([e, b]) => ({ name: `tyre_${e}.${s}`, bone: b, at: [sg * TRACK_X, 0, WZ[e]], clip: 'drive', slide: 0.03, height: 0.01 }))),
    { name: 'ramp lip on the ground', bone: 'ramp', at: add(RAMP_HINGE, [0, RAMP_LEN, -0.077]), clip: 'ramp_down', from: 2.4, slide: false, height: 0.02 },
  ],
});
// RF_KIT_NO_WRITE=1: build the doc without writing it (tools/test.mjs imports the generators)
export const doc = process.env.RF_KIT_NO_WRITE ? K.doc() : K.write();
console.log(`ops ${doc.ops.length}, solids ${doc.ops.filter((o) => o.op === 'add_solid').length - doc.ops.filter((o) => o.op === 'boolean').length} net`);
