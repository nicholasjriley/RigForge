// kit_strider: a four-legged cargo walker built from the kit (second round of kit units).
// Parts used: mechLeg (x4), canopy, sensorHead, container, louvres, lamp, chevrons, handrail.
// Run: node scifi/kit_strider.gen.mjs -> models/kit_strider.rig.json. Units metres, +Y up, faces +Z, left is +X.
import { createDoc, FACTION, SIDES, add, scale, mechLeg, canopy, sensorHead, container, louvres, lamp, chevrons, handrail, loftHull, platePanels, antenna, grabRail, lightBar, stowageBox, hatch } from '../kit/index.mjs';
import { kissLips, kissClips, KISS_CHAINS } from './kiss_lips.mjs';

const BODY = { x: 0.55, y0: 1.24, y1: 1.86, z0: -1.25, z1: 1.32 };
const HIP_Y = 1.42, CROUCH = 0.1, KNEEL = 0.45;
// one leg pair: hip, knee, ankle, toe on the left side (x mirrored for the right)
const LEGS = {
  f: { hip: [0.66, HIP_Y, 0.95], knee: [0.72, 0.86, 1.18], ankle: [0.72, 0.28, 1.0], toe: [0.72, 0.02, 1.32] },   // knee forward
  h: { hip: [0.66, HIP_Y, -0.95], knee: [0.72, 0.86, -1.2], ankle: [0.72, 0.28, -0.98], toe: [0.72, 0.02, -0.66] }, // knee back
};

const K = createDoc('kit_strider', { prefix: 'st_', order: 'kind', maxTris: 200000, palette: { ...FACTION.colors, lips: '#d0102e' } });
const { bone, hull, box } = K;
K.materials(FACTION.materials);

bone('root', null, [0, 0, 0], [0, 0.3, 0]);
bone('body', 'root', [0, 1.55, 0], [0, 1.55, 0.5]);
const { x: bx, y0, y1, z0, z1 } = BODY;
// lofted body (+X half, top centre round to the keel): wedge nose, chamfered edges, a straight midsection between the hips
const mid = [[0, 1.86], [0.5, 1.84], [0.56, 1.7], [0.56, 1.3], [0.46, 1.22], [0, 1.22]];
const BODYH = loftHull(K, 'body_hull', 'body', [
  { z: -1.3, pts: [[0, 1.78], [0.42, 1.76], [0.5, 1.62], [0.5, 1.36], [0.4, 1.26], [0, 1.26]] },
  { z: -1.0, pts: mid }, { z: -0.75, pts: mid }, { z: 0.75, pts: mid }, { z: 1.1, pts: [[0, 1.84], [0.48, 1.82], [0.54, 1.66], [0.54, 1.34], [0.44, 1.24], [0, 1.24]] },
  { z: 1.38, pts: [[0, 1.66], [0.36, 1.64], [0.42, 1.55], [0.42, 1.4], [0.34, 1.32], [0, 1.32]] },
], 'armour', { mirror: true });
const bf = (i, j) => [BODYH.quad(i, j), BODYH.normalOut(i, j)];
for (const j of [2, 7]) { const [q, n] = bf(2, j); platePanels(K, `body_flank${j}`, 'body', q, n, { nu: 4, nv: 1, bolts: true, skip: ['0,0'] }); } // the rearmost plate: the folded hind toes reach it
for (const j of [1, 8]) { const [q, n] = bf(2, j); platePanels(K, `body_chine${j}`, 'body', q, n, { nu: 4, nv: 1, m: 'graphite', h: 0.01, margin: 0.03, gap: 0.03 }); }
for (const j of [3, 6]) { const [q, n] = bf(2, j); platePanels(K, `body_low${j}`, 'body', q, n, { nu: 3, nv: 1, m: 'gunmetal', h: 0.01 }); }
for (const j of [1, 2, 7, 8]) { const [q, n] = bf(4, j); platePanels(K, `body_nose${j}`, 'body', q, n, { nu: 1, nv: 1, h: 0.012, m: j === 1 || j === 8 ? 'graphite' : 'armour' }); }
// belly winch pod and hardpoints
box('body_winch', 'body', [0, 1.17, 0.1], [0.36, 0.1, 0.5], 'graphite', { chamfer: 0.02 });
for (const z of [-0.45, 0.6]) box(`body_lug${z > 0 ? 'f' : 'r'}`, 'body', [0, 1.19, z], [0.12, 0.06, 0.08], 'gunmetal', { chamfer: 0.01 });
antenna(K, 'body_ant', 'body', [0.38, 1.855, -1.1], { h: 0.7 });
lightBar(K, 'body_nose_lights', 'body', [0, 1.6, 1.38 + 0.001], [0, 0, 1], [1, 0, 0], { n: 4, length: 0.5, r: 0.03 });
box('body_belly', 'body', [0, y0 - 0.03, 0], [0.8, 0.07, 1.9], 'gunmetal', { chamfer: 0.015 });
canopy(K, 'cockpit', 'body', [0, y1, 0.42], [0.72, 0.36, 0.72]);
const head = sensorHead(K, 'sensor', 'body', [0, y1 + 0.66, -0.25], { size: [0.34, 0.18, 0.24] }); // on the container roof: clear of the canopy all the way round
container(K, 'cargo', 'body', [0, y1 + 0.33, -0.62], [0.95, 0.66, 1.15]);
louvres(K, 'body_vent', 'body', [0, 1.52, -1.3 - 0.001], [0, 0, -1], 'x', [0.56, 0.2], { count: 6 });
chevrons(K, 'body_hazard', 'body', [0, 1.44, 1.38 + 0.001], [0, 0, 1], 'x', [0.5, 0.07], { count: 5 });
// cargo straps over the container, an ID stripe and lashing lugs
for (const [k, z] of [['a', -1.0], ['b', -0.62]]) { box(`cargo_strap${k}T`, 'body', [0, y1 + 0.66 + 0.006, z], [0.99, 0.012, 0.07], 'gunmetal'); for (const sg of [1, -1]) box(`cargo_strap${k}${sg > 0 ? 'L' : 'R'}`, 'body', [sg * (0.475 + 0.026), y1 + 0.33, z], [0.012, 0.67, 0.07], 'gunmetal'); }
for (const sg of [1, -1]) box(`cargo_id${sg > 0 ? 'L' : 'R'}`, 'body', [sg * (0.475 + 0.018), y1 + 0.5, -0.62], [0.008, 0.08, 0.5], 'signal');
for (const [s, sg] of SIDES) {
  lamp(K, `body_lamp.${s}`, 'body', [sg * 0.27, 1.47, 1.38 + 0.001], [0, 0, 1], { r: 0.045 });
  // high on the flank, above anything a thigh reaches (thighs hang below their hips however they swing)
  { const [q, n] = bf(2, s === 'L' ? 2 : 7), v = s === 'L' ? 0.16 : 0.84; grabRail(K, `body_grab.${s}`, 'body', K.facetPoint(q, 0.62, v), K.facetPoint(q, 0.8, v), n); stowageBox(K, `body_box.${s}`, 'body', add(K.facetPoint(q, 0.36, v), scale(n, 0.012)), [0.1, 0.1, 0.3], { up: n, along: [0, 0, 1] }); }
  handrail(K, `deck_rail.${s}`, 'body', [[sg * 0.5, y1 - 0.003, -0.02], [sg * 0.5, y1 - 0.003, -1.12]], { h: 0.3 });
}

// legs: front knees forward, hind knees back; each an IK chain gait_clip can walk
const legs = [];
for (const [s, sg] of SIDES) for (const [k, L] of Object.entries(LEGS)) {
  const X = (p) => [sg * p[0], p[1], p[2]];
  legs.push(mechLeg(K, `leg_${k}.${s}`, 'body', { hip: X(L.hip), knee: X(L.knee), ankle: X(L.ankle), toe: X(L.toe), width: 0.22 }));
}

// ---------- clips ----------
const level = [[0, [0, -CROUCH, 0]]];
K.O('add_clip', { name: 'idle', duration: 4, interp: 'smooth', root: [[0, [0, -CROUCH, 0]], [2, [0, -CROUCH - 0.02, 0]], [4, [0, -CROUCH, 0]]], keys: { [head.pan]: [[0, 0], [1, 35], [3, -35], [4, 0]], [head.tilt]: [[0, 0], [2, 8], [4, 0]] } });
K.O('gait_clip', { name: 'walk', pattern: 'walk', duration: 1.8, crouch: CROUCH, keys: { [head.pan]: [[0, 0], [0.9, 6], [1.8, 0]] } });
K.O('gait_clip', { name: 'trot', pattern: 'trot', duration: 0.9, crouch: CROUCH + 0.04, keys: { [head.tilt]: [[0, -4], [0.45, -6], [0.9, -4]] } });
K.O('add_clip', { name: 'kneel', duration: 2.4, loop: false, interp: 'ease', root: [[0, [0, -CROUCH, 0]], [0.2, [0, -CROUCH, 0]], [2.2, [0, -KNEEL, 0]], [2.4, [0, -KNEEL, 0]]], keys: { [head.tilt]: [[0, 0], [2.2, -18], [2.4, -18]] } });
K.O('add_clip', { name: 'rise', duration: 2.0, loop: false, interp: 'ease', root: [[0, [0, -KNEEL, 0]], [1.8, [0, -CROUCH, 0]], [2.0, [0, -CROUCH, 0]]], keys: { [head.tilt]: [[0, -18], [1.8, 0], [2.0, 0]] } });
void level;

// ---------- kissing mode (Gearfall): a hatch on the nose deck, cartoon lips and a boop stick ----------
// The hatch sits on the deck just ahead of the canopy, hinged at its rear edge; a dark well plate under it reads as the
// opening. The lips bud is stowed inside the body under it (folded, see scifi/kiss_lips.mjs); pucker lifts it up
// through the hatch, spreads it to ~0.7 m wide lips and brings them down in front of the nose. They float (cartoon).
// The boop stick (bone `boop`, a slide along +Z) is a rod stowed inside the body with a knob at its tip just behind the
// nose; it pokes out 0.9 m through the nose (the game's reach / grab).
// the deck there slopes 0.02 m down over 0.35 m toward the nose and 0.02 m over 0.5 m to either side of a centre ridge
const HATCH = { z: 0.84, w: 0.36, l: 0.24 }, deckY = (x, z) => 1.86 - 0.02 * (Math.abs(x) / 0.5) - 0.02 * Math.max(0, z - 0.75) / 0.35;
const HUP = [0, 0.99837, 0.05705];   // normal of the slope toward the nose: the closed lid lies along it
const noseHatch = hatch(K, 'nose_hatch', 'body', [HATCH.w / 2, deckY(0, HATCH.z), HATCH.z], [-HATCH.w / 2, deckY(0, HATCH.z), HATCH.z], { size: [HATCH.w, HATCH.l, 0.03], opens: HUP, deg: 80 });
{ // the dark well under the lid, laid on the deck (over the ridge, so the hull of its points follows it)
  const pts = [];
  for (const x of [-0.15, 0, 0.15]) for (const z of [0.88, 1.06]) for (const d of [0.0012, -0.003]) pts.push([x, +(deckY(x, z) + d).toFixed(5), z]);
  hull('nose_hatch_well', 'body', pts, 'graphite');
}
const LIPS = [0, 1.49, 0.98], LIPS_S = 0.7;
const LIPS_UP = 0.6, LIPS_OUT = [0, 0.3, 0.56];   // full pucker: lips centre at [0, 1.79, 1.54] (bind), in front of the nose
kissLips(K, { parent: 'body', at: LIPS, s: LIPS_S });
K.allow('lips_*', 'body_hull', 'the lips stow inside the body and pop out through the nose hatch');
K.allow('lips_*', 'nose_hatch_well', 'the lips rise through the hatch opening');
const BOOP = { y: 1.36, z0: 0.35, z1: 1.3, ext: 0.9 };   // under the nose hazard chevrons
bone('boop', 'body', [0, BOOP.y, BOOP.z0], [0, BOOP.y, BOOP.z1]); K.slide('boop', 'roll', 0, BOOP.ext);
box('boop_rod', 'boop', [0, BOOP.y, (BOOP.z0 + BOOP.z1 - 0.05) / 2], [0.05, 0.05, BOOP.z1 - 0.05 - BOOP.z0], 'steel', { chamfer: 0.008 });
K.O('add_solid', { name: 'boop_knob', kind: 'sphere', center: [0, BOOP.y, BOOP.z1 - 0.005], radius: 0.04, segments: 12, bone: 'boop', ...K.M('signal') });
bone('boop_tip', 'boop', [0, BOOP.y, BOOP.z1], [0, BOOP.y, BOOP.z1 + 0.15]); K.fixed('boop_tip');   // the knob: what the game grabs / whacks with
K.allow('boop_*', 'body_hull', 'the boop stick slides in a sleeve inside the body, out through the nose');
K.allow('lips_*', 'boop_*', 'the lips spread only once lifted out of the body (the limit test spreads them where they are stowed, over the stick)');
{ // every kissing clip keeps the idle crouch (root) with IK on, so the feet stay planted and the clips chain with idle;
  // pucker / smooch / unpucker move nothing but the lips and the hatch
  const crouch = (pts) => pts.map(([t, dy]) => [t, [0, -CROUCH + dy, 0]]), still = (T) => ({ root: crouch([[0, 0], [T, 0]]) });
  kissClips(K, { door: noseHatch, UP: LIPS_UP, out: LIPS_OUT, extra: {
    pucker: still(0.4), smooch: still(0.35), unpucker: still(0.5),
    // swoon: the body sags and rocks on its legs, the sensor head droops and lolls, the boop stick wobbles out and in
    swoon: { root: crouch([[0, 0], [0.25, -0.1], [0.55, -0.08], [0.85, -0.08], [1.15, -0.04], [1.5, 0]]), keys: {
      // (pitch only: the legs are planar chains, so a roll or yaw would drag the planted feet)
      body: [[0, [0, 0, 0]], [0.25, [2.5, 0, 0]], [0.55, [-2, 0, 0]], [0.85, [1.5, 0, 0]], [1.15, [-0.8, 0, 0]], [1.5, [0, 0, 0]]],
      [head.tilt]: [[0, 0], [0.3, 35], [0.6, 20], [0.9, 32], [1.5, 0]],
      [head.pan]: [[0, 0], [0.4, 30], [0.8, -25], [1.15, 12], [1.5, 0]],
      boop: [[0, 0], [0.35, 0.3], [0.6, 0.05], [0.9, 0.2], [1.5, 0]] } },
    // victory: happy little bounces with a nod each, the head looks round, the boop stick pumps
    victory: { root: crouch([[0, 0], [0.3, 0], [0.5, -0.08], [0.7, -0.02], [0.9, -0.08], [1.1, -0.02], [1.3, -0.08], [1.5, -0.02], [1.7, 0], [2, 0]]), keys: {
      body: [[0, [0, 0, 0]], [0.3, [0, 0, 0]], [0.5, [-2.5, 0, 0]], [0.7, [1.5, 0, 0]], [0.9, [-2.5, 0, 0]], [1.1, [1.5, 0, 0]], [1.3, [-2.5, 0, 0]], [1.5, [1.5, 0, 0]], [1.7, [0, 0, 0]], [2, [0, 0, 0]]],
      [head.pan]: [[0, 0], [0.4, -40], [0.9, 40], [1.4, -40], [1.8, 0], [2, 0]],
      [head.tilt]: [[0, 0], [0.5, -15], [1.5, -15], [2, 0]],
      boop: [[0, 0], [0.4, 0.8], [0.6, 0.3], [0.8, 0.8], [1.0, 0.3], [1.2, 0.8], [1.6, 0], [2, 0]] } },
  } });
}

K.audit({
  root: ['body_hull'], free: ['lips_*'],
  chains: [['idle', 'kneel'], ['kneel', 'rise'], ['rise', 'idle'], ...KISS_CHAINS],
  contacts: ['idle', 'kneel', 'rise'].flatMap((c) => legs.map((l) => ({ name: `${l.foot} in ${c}`, bone: l.foot, at: `${l.foot}.tail`, clip: c, ground: 0.02 }))),
});
// RF_KIT_NO_WRITE=1: build the doc without writing it (tools/test.mjs imports the generators)
export const doc = process.env.RF_KIT_NO_WRITE ? K.doc() : K.write();
console.log(`ops ${doc.ops.length}, solids ${doc.ops.filter((o) => o.op === 'add_solid').length - doc.ops.filter((o) => o.op === 'boolean').length} net; knees ${legs.map((l) => `${l.thigh}:${l.kneeSign}${l.ramNote ? ' (no ram: ' + l.ramNote.slice(0, 60) + ')' : ''}`).join(', ')}`);
