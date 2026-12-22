// scifi_tank: a tank whose single main gun splits lengthwise into two half-barrels and becomes a twin anti-air mount.
// Run: node scifi/scifi_tank.gen.mjs   -> models/scifi_tank.rig.json
// Units metres, +Y up, the tank faces +Z, its left is +X. Every dimension that matters is a named constant here.
import fs from 'node:fs';
import { createDoc, FACTION, r5, boxPts, both, SIDES, arc, lerp3 } from '../kit/mech.mjs';
import { trackPath, trackLinks } from '../core/rig.js';
import { kissLips, kissClips, KISS_CHAINS } from './kiss_lips.mjs';

// ---------- palette ----------
const COL = { armour: '#c9c6bb', graphite: '#2c3036', gunmetal: '#4a5058', signal: '#e8622a', glow: '#3fe0ff', rubber: '#1d1f22', steel: '#8b929b', lips: '#d0102e' };

// ---------- running gear ----------
const LINKS = 80, PITCH = 0.19, TRACK_LEN = LINKS * PITCH;  // 15.2 m of track per side
const TRACK_X = 1.44, TRACK_W = 0.6;                        // track centre line, full width
const PIN_H = 0.055;                                        // pin line above the ground on the bottom run (= pad thickness outside the pins)
const LINK_IN = 0.035;                                      // inner running face, inside the pin line
const HORN = 0.115;                                         // guide horn tip, inside the pin line
const RIM_CLEAR = 0.015;                                    // road wheel rim to link face on a straight run (a dipped wheel wraps the track: the straight links' chord comes this close)
const K_WHEEL = 8, K_ROLLER = 20, SPROCKET_TEETH = 10;      // whole turns per circulation: this is what makes the loop close
const R_WHEEL = TRACK_LEN / (2 * Math.PI * K_WHEEL);        // 0.3024 road wheel rim
const R_ROLLER = TRACK_LEN / (2 * Math.PI * K_ROLLER);      // 0.1210 return roller rim
const R_SPROCKET = (SPROCKET_TEETH * PITCH) / (2 * Math.PI);// 0.3024 pin circle of sprocket and idler
const WHEEL_Y = PIN_H + LINK_IN + RIM_CLEAR + R_WHEEL;      // road wheel centre height
const WHEEL_Z = [2.46, 1.64, 0.82, 0, -0.82, -1.64, -2.46];  // 7 road wheels, front to rear
const ARM_DZ = 0.40, ARM_DY = 0.30, ARM_X = 1.125;          // trailing arm: pivot ahead of and above the wheel
const SPROCKET = { y: 0.78, z: -3.33 }, IDLER_Y = 0.74;
const ROLLER_Z = [-1.65, 0, 1.65], ROLLER_TOP = [1.095, 1.095, 1.08]; // pin line over each roller: crowned, or the taut track would bridge a roller below the line
const ROLLER_CLEAR = 0.016;                                 // roller rim to link face (a sagging link's chord dips toward the roller)
const TRACK_SAG = 0.012;
const ROLLER_PATH = R_ROLLER + LINK_IN + ROLLER_CLEAR, ROLLER_YS = ROLLER_TOP.map((y) => y - ROLLER_PATH);
const WHEEL_GAP = 0.05, WHEEL_W = 0.19;                     // each wheel of a pair: inner face WHEEL_GAP off the track centre line
const TOOTH_IN = 0.235, TOOTH_OUT = 0.285;                  // sprocket ring between these offsets from the track centre
const DRIVE_TIME = 4.6;                                     // one full circulation

// ---------- hull / turret ----------
const HULL_L = 7.0, DECK_Y = 1.58, TURRET_RING_Y = 1.68, ROOF_Y = 2.6;
const TURRET_Z = -0.2, WELL_HALF = 0.56, WELL_REAR = -0.6, WELL_FLOOR = 1.69;

// ---------- main gun ----------
const A = 2.18, TRUNNION_Z = 0.55;          // gun axis height, trunnion station
const R_GUN = 0.225, R_BORE = 0.08, FACE = 0.002;  // barrel radius, the one open main bore, half-gap at the seam (seam = 2 FACE = 4 mm)
const BRAKE_FACE = 0.0004;                  // the muzzle brake halves close tighter, so no light shows through at the muzzle
const BARREL_Z0 = 0.95, BRAKE_Z = 6.62, MUZZLE_Z = 7.0, R_BRAKE = 0.285;
const SLEEVE_Z0 = 0.33;                     // fixed breech sleeve from here to BARREL_Z0
const SPREAD = 0.22;                        // each half moves this far sideways
const STATIONS = [1.4, 3.05, 4.7];          // spreader rail stations along the keel
const KEEL_Z = [0.25, 5.0];                 // the keel runs back under the breech: it is the slide the gun recoils on
const COLLARS = [{ z: 2.25, park: 0.56 }, { z: 3.9, park: 0.72 }, { z: 5.55, park: 0.88 }];
const COLLAR_W = 0.14, COLLAR_R = 0.262, COLLAR_IN = 0.229;
// each half's flat face has the half-bore and, above it, a U channel holding that half's autocannon tube
const TUBE_X = 0.05, TUBE_Y = 0.143, CHANNEL_R = 0.047, TUBE_A_R = 0.044, TUBE_A_BORE = 0.032, TUBE_B_R = 0.03, TUBE_A_Z = [3.2, 6.55], TUBE_B_Z = [3.6, 6.6];
const TUBE_A_OUT = 0.95, TUBE_B_OUT = 1.15, RECOIL_MAIN = 0.42, RECOIL_AA = 0.2;
const ELEV_AA = 75, ELEV_MAX = 82, ELEV_MIN = -4;
const LATCH_OPEN = 130, FLAP_OPEN = 115, DOOR_OPEN = 165; // past 137 degrees a latch dog would swing into its own collar
const RAM_X = 0.415, RAM_BASE_Y = 1.775, BUFFER_X = 0.28;  // elevating rams and recoil buffers
const MAST_LEN = 0.85, MAST_PIVOT = [0, 2.66, -0.8];

// ---------- op helpers and materials: the shared kit (kit/mech.mjs) ----------
const K = createDoc('scifi_tank', { palette: COL, prefix: 'tk_', segments: { cyl: 16, rev: 28 } });
const { ops, O, M, bone, hinge, slide, box, cyl, rev, hull, cut, join, plateX, plateZ, plateY, facetPoint, facetNormal, facetPlate, facetBolts } = K;
K.materials(FACTION.materials);

// ---------- skeleton: chassis ----------
bone('root', null, [0, 0, 0], [0, 0.4, 0]);
bone('chassis_heave', 'root', [0, 1.0, 0], [0, 1.3, 0]);
slide('chassis_heave', 'y', -0.08, 0.08);
bone('chassis_pitch', 'chassis_heave', [0, 1.0, 0], [0, 1.0, 0.4]);
hinge('chassis_pitch', 'x', -4, 4);
bone('hull', 'chassis_pitch', [0, 1.0, 0], [0, 1.4, 0]);
hinge('hull', 'z', -3, 3);

// the idler is placed so the loop is exactly LINKS * PITCH long
const loopAt = (idlerZ) => {
  const C = [[SPROCKET.y, SPROCKET.z], ...ROLLER_Z.map((z, i) => [ROLLER_YS[i], z]), [IDLER_Y, idlerZ], ...WHEEL_Z.map((z) => [WHEEL_Y, z])];
  const R = [R_SPROCKET, ...ROLLER_Z.map(() => ROLLER_PATH), R_SPROCKET, ...WHEEL_Z.map(() => PIN_H === 0 ? 0 : WHEEL_Y - PIN_H)];
  return { C, R, path: trackPath(C, R, { sag: TRACK_SAG, down: [-1, 0] }) };
};
let lo = 3.0, hi = 3.8;
for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (loopAt(m).path.length > TRACK_LEN) hi = m; else lo = m; }
const IDLER_Z = (lo + hi) / 2, LOOP = loopAt(IDLER_Z);
const BIND_LINKS = trackLinks(LOOP.path, LINKS, 0, 0);
const R_ROLLER_PATH = ROLLER_PATH, R_WHEEL_PATH = WHEEL_Y - PIN_H;

// ---------- running gear, one side ----------
const toothPhase = (() => {
  // link centres on the sprocket arc: the teeth sit in the windows at the link centres
  const apothem = R_SPROCKET * Math.cos(Math.PI / SPROCKET_TEETH);
  const on = BIND_LINKS.map((l) => ({ d: Math.hypot(l.c[0] - SPROCKET.y, l.c[1] - SPROCKET.z), a: Math.atan2(l.c[1] - SPROCKET.z, l.c[0] - SPROCKET.y) })).filter((q) => Math.abs(q.d - apothem) < 0.002);
  return on[0].a;
})();
const sprocketOutline = () => {
  const out = [], n = SPROCKET_TEETH, rt = 0.238, tip = R_SPROCKET * Math.cos(Math.PI / n) + 0.006;
  for (let i = 0; i < n; i++) {
    const a = toothPhase + (i * 2 * Math.PI) / n, wb = Math.asin(0.027 / rt), wt = Math.asin(0.014 / tip), hp = Math.PI / n;
    const P = (r, t) => [r * Math.sin(a + t), r * Math.cos(a + t)]; // [z, y] with a measured from +y toward +z
    out.push(P(rt, -hp), P(rt, -wb), P(tip, -wt), P(tip, wt), P(rt, wb));
  }
  return out;
};

function runningGear(sd, sg) {
  const X = (dx) => sg * (TRACK_X + dx), side = `.${sd}`;
  const xArmHull = sg * 1.06;
  // road wheels on trailing arms
  WHEEL_Z.forEach((z, i0) => {
    const i = i0 + 1, arm = `arm_${i}${side}`, wh = `wheel_${i}${side}`;
    const pivot = [sg * ARM_X, WHEEL_Y + ARM_DY, z + ARM_DZ], hub = [sg * ARM_X, WHEEL_Y, z];
    bone(arm, 'hull', pivot, hub); hinge(arm, 'x', -26, 13);
    bone(wh, arm, [X(0), WHEEL_Y, z], [X(0.12), WHEEL_Y, z]); hinge(wh, 'x');
    O('add_control', { name: `wheel_target_${i}${side}`, at: r5([X(0), WHEEL_Y, z]) });
    O('add_ik', { name: `susp_${i}${side}`, chain: [arm], target: `wheel_target_${i}${side}`, tip: r5([X(0), WHEEL_Y, z]), axes: 'y' });
    // arm: forged tapered link + torsion housing
    const wa = 0.055;
    hull(`${arm}_body`, arm, [
      ...[-1, 1].flatMap((s) => [[sg * ARM_X + s * wa, pivot[1] + 0.085, pivot[2] + 0.03], [sg * ARM_X + s * wa, pivot[1] - 0.085, pivot[2] - 0.03], [sg * ARM_X + s * wa, WHEEL_Y + 0.07, z + 0.03], [sg * ARM_X + s * wa, WHEEL_Y - 0.07, z - 0.03]]),
    ], 'gunmetal');
    cyl(`${arm}_pin`, arm, [xArmHull * 0.98, pivot[1], pivot[2]], [sg * (ARM_X + wa + 0.01), pivot[1], pivot[2]], 0.075, 'graphite');
    cyl(`${arm}_axle`, arm, [sg * (ARM_X - wa), WHEEL_Y, z], [X(-WHEEL_GAP - WHEEL_W + 0.015), WHEEL_Y, z], 0.062, 'steel');
    // wheel pair: steel dish + rubber tyre + bolted hub
    for (const [w, s] of [['i', -1], ['o', 1]]) {
      const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + WHEEL_W));
      rev(`${wh}_dish_${w}`, wh, [x0, WHEEL_Y, z], [x1, WHEEL_Y, z], [[0, 0.03], [0.1, 0.03], [0.17, 0.012], [R_WHEEL - 0.046, 0.008], [R_WHEEL - 0.041, 0.182], [0.17, 0.178], [0.115, 0.14], [0.07, 0.205], [0, 0.205]], 'gunmetal', { segments: 26 });
      rev(`${wh}_tyre_${w}`, wh, [x0, WHEEL_Y, z], [x1, WHEEL_Y, z], [[R_WHEEL - 0.05, 0], [R_WHEEL - 0.006, 0], [R_WHEEL, 0.008], [R_WHEEL, 0.182], [R_WHEEL - 0.006, 0.19], [R_WHEEL - 0.05, 0.19]], 'rubber', { segments: 30 });
    }
    cyl(`${wh}_axle`, wh, [X(-WHEEL_GAP - 0.03), WHEEL_Y, z], [X(WHEEL_GAP + 0.03), WHEEL_Y, z], 0.12, 'graphite');
    O('add_solid', { name: `${wh}_bolts`, kind: 'cylinder', from: r5([X(WHEEL_GAP + 0.144), WHEEL_Y + 0.13, z]), to: r5([X(WHEEL_GAP + 0.168), WHEEL_Y + 0.13, z]), radius: 0.018, segments: 6, pattern: { count: 8, axis: 'x', center: r5([X(0), WHEEL_Y, z]) }, bone: wh, ...M('steel') });
    // road-arm damper: hull to arm, the small piston you can see behind the skirt
    O('add_piston', { name: `damper_${i}${side}`, from: r5([sg * 1.13, WHEEL_Y + ARM_DY + 0.27, z + ARM_DZ - 0.62]), fromBone: 'hull', to: r5([sg * ARM_X, WHEEL_Y + 0.14, z + 0.1]), toBone: arm, radius: 0.032, rodRadius: 0.016, color: COL.graphite, rodColor: COL.steel, segments: 10, cylLength: 0.6, rodLength: 0.8 });
    bump(`stop_${i}${side}`, sg, z);
  });

  // return rollers
  ROLLER_Z.forEach((z, i0) => {
    const r = `roller_${i0 + 1}${side}`, ROLLER_Y = ROLLER_YS[i0];
    bone(r, 'hull', [X(0), ROLLER_Y, z], [X(0.1), ROLLER_Y, z]); hinge(r, 'x');
    for (const s of [-1, 1]) {
      const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + 0.15));
      rev(`${r}_w${s > 0 ? 'o' : 'i'}`, r, [x0, ROLLER_Y, z], [x1, ROLLER_Y, z], [[0, 0], [R_ROLLER - 0.008, 0], [R_ROLLER, 0.01], [R_ROLLER, 0.14], [R_ROLLER - 0.008, 0.15], [0.05, 0.15], [0.05, 0.17], [0, 0.17]], 'gunmetal', { segments: 20 });
    }
    cyl(`${r}_axle`, r, [X(-WHEEL_GAP - 0.01), ROLLER_Y, z], [X(WHEEL_GAP + 0.01), ROLLER_Y, z], 0.028, 'steel', { segments: 10 });
    cyl(`${r}_stub`, 'hull', [xArmHull * 0.97, ROLLER_Y, z], [X(-WHEEL_GAP - 0.16), ROLLER_Y, z], 0.04, 'graphite', { segments: 10 });
  });

  // drive sprocket: two toothed rings on a hub, final drive behind it
  const Sp = `sprocket${side}`, sy = SPROCKET.y, sz = SPROCKET.z;
  bone(Sp, 'hull', [X(0), sy, sz], [X(0.14), sy, sz]); hinge(Sp, 'x');
  for (const [t, s] of [['i', -1], ['o', 1]]) {
    plateX(`${Sp}_ring_${t}`, Sp, X(s * (TOOTH_IN + TOOTH_OUT) / 2), sy, sz, sprocketOutline(), TOOTH_OUT - TOOTH_IN, 'gunmetal');
    cutLighten(`${Sp}_ring_${t}`, Sp, X(s * (TOOTH_IN + TOOTH_OUT) / 2), sy, sz, 0.17, 0.045, 6, TOOTH_OUT - TOOTH_IN + 0.02);
  }
  rev(`${Sp}_hub`, Sp, [X(-TOOTH_IN - 0.005), sy, sz], [X(TOOTH_IN + 0.005), sy, sz], [[0, 0], [0.13, 0], [0.13, 0.47], [0, 0.47]], 'graphite', { segments: 18 });
  rev(`${Sp}_cap`, Sp, [X(TOOTH_OUT), sy, sz], [X(TOOTH_OUT + 0.06), sy, sz], [[0, 0], [0.15, 0], [0.12, 0.05], [0.05, 0.06], [0, 0.06]], 'steel', { segments: 18 });
  rev(`final_drive${side}`, 'hull', [xArmHull, sy, sz], [X(-TOOTH_OUT - 0.005), sy, sz], [[0, 0], [0.225, 0], [0.225, 0.05], [0.18, 0.07], [0.19, Math.abs(X(-TOOTH_OUT - 0.005) - xArmHull)], [0, Math.abs(X(-TOOTH_OUT - 0.005) - xArmHull)]], 'graphite', { segments: 22 });

  // idler on a tensioner crank
  const Id = `idler${side}`, iz = IDLER_Z, iy = IDLER_Y;
  // the idler rides a carrier that slides in guides on the hull: add_track moves it to keep the loop at its length
  const Ts = `idler_slide${side}`;
  bone(Ts, 'hull', [X(0), iy, iz], [X(0), iy, iz + 0.2]); slide(Ts, 'z', -0.06, 0.06);
  bone(Id, Ts, [X(0), iy, iz], [X(0.14), iy, iz]); hinge(Id, 'x');
  const RI = R_SPROCKET * Math.cos(Math.PI / SPROCKET_TEETH) - LINK_IN - 0.012;
  for (const [t, s] of [['i', -1], ['o', 1]]) {
    const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + 0.18));
    rev(`${Id}_w${t}`, Id, [x0, iy, iz], [x1, iy, iz], [[0, 0.025], [0.09, 0.025], [0.16, 0.012], [RI - 0.012, 0], [RI, 0.012], [RI, 0.17], [RI - 0.012, 0.18], [0.16, 0.17], [0.1, 0.135], [0.07, 0.2], [0, 0.2]], 'gunmetal', { segments: 28 });
    cutLighten(`${Id}_w${t}`, Id, (x0 + x1) / 2, iy, iz, 0.155, 0.036, 6, 0.26);
  }
  cyl(`${Id}_axle`, Id, [X(-WHEEL_GAP - 0.03), iy, iz], [X(WHEEL_GAP + 0.03), iy, iz], 0.09, 'graphite');
  box(`idler_carrier${side}`, Ts, [sg * 1.1175, iy, iz], [0.135, 0.14, 0.18], 'gunmetal', { chamfer: 0.01 });
  cyl(`idler_pin${side}`, Ts, [sg * 1.1, iy, iz], [X(-WHEEL_GAP - 0.03), iy, iz], 0.05, 'steel', { segments: 12 });
  for (const [t, d] of [['u', 1], ['l', -1]]) box(`idler_guide_${t}${side}`, 'hull', [sg * 1.08, iy + d * 0.088, iz - 0.05], [0.2, 0.035, 0.4], 'graphite', { chamfer: 0.006 });

  O('add_track', { name: `track${side}`, frame: 'hull', drive: Sp, links: LINKS, sag: TRACK_SAG, tensioner: Ts, anchor: WHEEL_Z.map((z, i) => `wheel_${i + 1}${side}`), pulleys: [
    { bone: Sp, radius: R_SPROCKET },
    ...ROLLER_Z.map((z, i) => ({ bone: `roller_${i + 1}${side}`, radius: R_ROLLER_PATH, spinRadius: R_ROLLER })),
    { bone: Id, radius: R_SPROCKET },
    ...WHEEL_Z.map((z, i) => ({ bone: `wheel_${i + 1}${side}`, radius: R_WHEEL_PATH, spinRadius: R_WHEEL })),
  ] });
  trackLinkSolids(sd, sg);
}
function bump(name, sg, z) { // rubber bump stop on the hull above each arm
  box(name, 'hull', [sg * 1.085, WHEEL_Y + ARM_DY + 0.23, z - 0.06], [0.08, 0.07, 0.12], 'rubber', { chamfer: 0.015 }); // inner face 15 mm into the hull side (it hovered 10-14 mm off it)
}
function cutLighten(target, b, x, y, z, rad, r, n, depth) { // lightening holes round an axle (axis X)
  O('add_solid', { name: `${target}__h`, kind: 'cylinder', from: r5([x - depth / 2, y + rad, z]), to: r5([x + depth / 2, y + rad, z]), radius: r, segments: 10, pattern: { count: n, axis: 'x', center: r5([x, y, z]) }, bone: b, ...M('graphite') });
  cut(target, `${target}__h`);
}

// one link: rubber pad outside, steel carrier with two pin barrels, running face and guide horn inside. The windows
// between the barrels at the sprocket offset are where the teeth go.
function trackLinkSolids(sd, sg) {
  const X0 = sg * TRACK_X;
  BIND_LINKS.forEach((l, k) => {
    const name = `track_${String(k).padStart(3, '0')}.${sd}`;
    const t = [Math.cos(l.a), Math.sin(l.a)], o = [t[1], -t[0]];     // (y, z) tangent and outside normal
    const alpha = (Math.atan2(o[1], o[0]) * 180) / Math.PI;           // Euler X that takes local +Y to the outside
    const c = [X0, l.c[0], l.c[1]];
    const P = (s, n, dx = 0) => [X0 + dx, l.c[0] + t[0] * s + o[0] * n, l.c[1] + t[1] * s + o[1] * n];
    // local x = -tangent, local y = outward, extruded along world X
    const ex = (nm, prof, depth, m) => O('add_solid', { name: nm, kind: 'extrude', center: r5(c), rotation: [r5(alpha), 90, 0], profile: r5(prof), depth, bone: name, ...M(m) });
    ex(`${name}_pad`, [[-0.083, 0.012], [0.083, 0.012], [0.083, 0.042], [0.05, 0.042], [0.036, PIN_H], [-0.036, PIN_H], [-0.05, 0.042], [-0.083, 0.042]], TRACK_W, 'rubber');
    ex(`${name}_core`, [[-0.079, -LINK_IN], [0.079, -LINK_IN], [0.079, 0.016], [-0.079, 0.016]], 0.42, 'gunmetal');
    ex(`${name}_horn`, [[-0.066, -LINK_IN + 0.004], [0.066, -LINK_IN + 0.004], [0.034, -HORN], [-0.034, -HORN]], 0.07, 'gunmetal');
    join(`${name}_core`, `${name}_horn`);
    for (const [q, s] of [['a', 0.063], ['b', -0.063]]) {
      cyl(`${name}_pin${q}`, name, P(s, -0.002, -TRACK_W / 2 + 0.004), P(s, -0.002, TRACK_W / 2 - 0.004), 0.023, 'gunmetal', { segments: 8 });
      join(`${name}_core`, `${name}_pin${q}`);
    }
  });
}

// ---------- hull armour ----------
function buildHull() {
  // lower tub between the tracks
  hull('hull_tub', 'hull', both([[1.06, 0.5, -3.05], [1.06, 0.5, 2.75], [1.02, 0.96, 3.46], [1.02, 1.3, 3.5], [1.06, 1.3, -3.42], [1.06, 0.95, -3.5]]), 'graphite');
  // upper wedge: long shallow glacis, sloped sponsons over the tracks
  hull('hull_upper', 'hull', both([[1.3, DECK_Y, 1.78], [1.3, DECK_Y, -2.45], [1.74, 1.24, 2.45], [1.74, 1.24, -3.12], [1.04, 1.25, 3.5], [1.32, 1.34, -3.5], [1.74, 1.24, -3.3]]), 'armour');
  // glacis applique: three faceted plates, a raised centre spine and seams between them
  const gy = (z) => DECK_Y + 0.012 + ((1.25 - DECK_Y) * (z - 1.78)) / (3.5 - 1.78);
  hull('glacis_c', 'hull', both([[0.42, gy(1.9) , 1.9], [0.42, gy(3.3), 3.3], [0.34, gy(3.3) + 0.04, 3.3], [0.34, gy(1.9) + 0.04, 1.9]]), 'armour');
  for (const [s, sg] of SIDES) {
    hull(`glacis_${s}`, 'hull', [[0.47, gy(1.9), 1.9], [0.47, gy(3.3), 3.3], [0.99, gy(3.3), 3.3], [1.24, gy(1.9), 1.9], [0.5, gy(1.9) + 0.03, 1.92], [0.5, gy(3.3) + 0.03, 3.26], [0.96, gy(3.3) + 0.03, 3.26], [1.2, gy(1.9) + 0.03, 1.92]].map(([x, y, z]) => [sg * x, y, z]), 'armour');
    // headlight cluster and tow eye on the bow
    box(`headlamp_box.${s}`, 'hull', [sg * 0.78, 1.17, 3.5], [0.26, 0.09, 0.08], 'graphite', { chamfer: 0.012 });
    box(`headlamp.${s}`, 'hull', [sg * 0.78, 1.17, 3.545], [0.19, 0.03, 0.012], 'glow');
    cyl(`tow_eye.${s}`, 'hull', [sg * 0.55, 0.9, 3.42], [sg * 0.55, 0.9, 3.56], 0.05, 'steel', { segments: 10 });
    // fender running forward over the idler, with a turned-down lip
    hull(`fender_f.${s}`, 'hull', [[1.04, 1.25, 2.3], [1.76, 1.24, 2.3], [1.04, 1.25, 3.55], [1.76, 1.2, 3.4], [1.04, 1.21, 3.72], [1.72, 1.14, 3.72], [1.04, 1.29, 3.5], [1.74, 1.28, 2.32]].map(([x, y, z]) => [sg * x, y, z]), 'armour');
    box(`fender_lip.${s}`, 'hull', [sg * 1.4, 1.135, 3.73], [0.66, 0.05, 0.03], 'graphite', { chamfer: 0.008 });
    hull(`fender_r.${s}`, 'hull', [[1.04, 1.32, -3.05], [1.76, 1.24, -3.05], [1.04, 1.3, -3.62], [1.74, 1.22, -3.62], [1.04, 1.25, -3.62], [1.74, 1.17, -3.62], [1.04, 1.26, -3.05], [1.76, 1.2, -3.05]].map(([x, y, z]) => [sg * x, y, z]), 'armour');
    // side skirts: six overlapping panels with a raked lower edge, hazard chevrons on the first
    const zs = [3.2, 2.15, 1.1, 0.05, -1.0, -2.05, -3.1];
    for (let i = 0; i < 6; i++) {
      const z1 = zs[i] - 0.015, z0 = zs[i + 1] + 0.015, mid = (z0 + z1) / 2, hw = (z1 - z0) / 2;
      const low = 0.6 + (i === 0 ? 0 : 0.02 * (i % 2));
      const out = i === 0
        ? [[hw, 1.2 - 0.03], [hw + 0.02, 0.98], [hw - 0.28, low + 0.02], [-hw, low], [-hw, 1.21], [hw - 0.06, 1.21]]
        : [[hw, 1.21], [hw, low + 0.08], [hw - 0.09, low], [-hw + 0.09, low], [-hw, low + 0.08], [-hw, 1.21]];
      plateX(`skirt_${i}.${s}`, 'hull', sg * 1.775, 0, mid, out, 0.045, 'armour', { chamfer: 0.012 });
      // raised stiffener rib and a bolt row along the top
      box(`skirt_rib_${i}.${s}`, 'hull', [sg * 1.803, 0.9, mid], [0.014, 0.05, hw * 1.7], 'armour');
      // two hangers from the hull edge down onto the panel (the panels hung 12.5 mm clear of everything: mech_audit)
      for (const k of [-1, 1]) box(`skirt_hanger_${i}_${k < 0 ? 'a' : 'b'}.${s}`, 'hull', [sg * 1.748, 1.228, mid + k * hw * 0.55], [0.034, 0.05, 0.07], 'graphite', { chamfer: 0.006 });
      O('add_solid', { name: `skirt_bolts_${i}.${s}`, kind: 'cylinder', from: r5([sg * 1.797, 1.15, mid - hw + 0.08]), to: r5([sg * 1.806, 1.15, mid - hw + 0.08]), radius: 0.011, segments: 6, pattern: { count: 6, step: [0, 0, r5((2 * hw - 0.16) / 5)] }, bone: 'hull', ...M('gunmetal') });
    }
    for (let c = 0; c < 4; c++) { // hazard chevrons on the bow skirt
      const z = 2.42 + c * 0.14;
      plateX(`chevron_${c}.${s}`, 'hull', sg * 1.8, 0.85, z, [[0.03, 0.14], [0.085, 0.14], [0.005, 0], [0.085, -0.14], [0.03, -0.14], [-0.05, 0]], 0.012, 'signal');
    }
    // deck edge: stowage box and a sensor bar
    box(`stow_${s}`, 'hull', [sg * 1.48, 1.33, -1.4], [0.42, 0.16, 1.5], 'graphite', { chamfer: 0.025 });
    box(`stow_lid_${s}`, 'hull', [sg * 1.48, 1.416, -1.4], [0.36, 0.02, 1.38], 'gunmetal', { chamfer: 0.006 });
    box(`stow_f_${s}`, 'hull', [sg * 1.48, 1.32, 1.3], [0.44, 0.12, 1.0], 'armour', { chamfer: 0.03 });
    // exhaust stack at the rear deck edge
    box(`exhaust_${s}`, 'hull', [sg * 0.95, 1.5, -3.35], [0.5, 0.16, 0.22], 'gunmetal', { chamfer: 0.02 });
    O('add_solid', { name: `exhaust_slats_${s}`, kind: 'box', center: r5([sg * 0.77, 1.5, -3.465]), size: [0.03, 0.09, 0.012], pattern: { count: 7, step: [sg * 0.06, 0, 0] }, bone: 'hull', ...M('graphite') });
  }
  // cyan energy seam along each sponson, raised access panels on the deck, a reactive-block row across the glacis
  for (const [s, sg] of SIDES) {
    box(`hull_seam.${s}`, 'hull', [sg * 1.742, 1.262, -0.4], [0.012, 0.022, 4.6], 'glow');
    box(`hull_seam_dark.${s}`, 'hull', [sg * 1.74, 1.262, -0.4], [0.03, 0.05, 4.64], 'graphite');
    for (const [i, z, len] of [[0, 1.26, 0.86], [1, -1.75, 1.1]]) { // the front panel stops short of the turret race
      box(`deck_panel_${i}.${s}`, 'hull', [sg * 0.92, DECK_Y + 0.008, z], [0.62, 0.02, len], 'armour', { chamfer: 0.008 });
      O('add_solid', { name: `deck_panel_bolts_${i}.${s}`, kind: 'cylinder', from: r5([sg * 0.65, DECK_Y + 0.016, z - len / 2 + 0.07]), to: r5([sg * 0.65, DECK_Y + 0.03, z - len / 2 + 0.07]), radius: 0.012, segments: 6, pattern: { count: 5, step: [0, 0, r5((len - 0.14) / 4)] }, bone: 'hull', ...M('gunmetal') });
    }
    // sensor pod on the front corner of each fender
    hull(`fender_pod.${s}`, 'hull', boxPts(1.5, 1.68, 1.27, 1.33, 2.75, 3.05).map(([x, y, z]) => [sg * x, y, z]), 'graphite');
    box(`fender_eye.${s}`, 'hull', [sg * 1.59, 1.3, 3.054], [0.1, 0.022, 0.01], 'glow'); // set into the pod face (was 5 mm proud of it)
    box(`fender_tag.${s}`, 'hull', [sg * 1.59, 1.3, 2.55], [0.16, 0.012, 0.3], 'signal');
  }
  for (let i = 0; i < 6; i++) { // reactive blocks stepped across the lower glacis
    const x = (i - 2.5) * 0.3, z = 3.05 - Math.abs(x) * 0.12;
    hull(`era_${i}`, 'hull', [[x - 0.13, gy(z - 0.12) + 0.03, z - 0.12], [x + 0.13, gy(z - 0.12) + 0.03, z - 0.12], [x - 0.13, gy(z + 0.14) + 0.03, z + 0.14], [x + 0.13, gy(z + 0.14) + 0.03, z + 0.14],
      [x - 0.1, gy(z - 0.1) + 0.085, z - 0.1], [x + 0.1, gy(z - 0.1) + 0.085, z - 0.1], [x - 0.1, gy(z + 0.1) + 0.085, z + 0.1], [x + 0.1, gy(z + 0.1) + 0.085, z + 0.1]], i === 0 || i === 5 ? 'graphite' : 'armour');
  }
  // deck: louvred intakes on the rear panels, lifting eyes and tie-down seams on the front ones
  for (const [s, sg] of SIDES) {
    box(`deck_intake.${s}`, 'hull', [sg * 0.98, DECK_Y + 0.024, -1.75], [0.36, 0.016, 0.82], 'graphite', { chamfer: 0.004 });
    O('add_solid', { name: `deck_intake_slats.${s}`, kind: 'box', center: r5([sg * 0.98, DECK_Y + 0.036, -2.08]), size: [0.3, 0.012, 0.03], pattern: { count: 9, step: [0, 0, 0.083] }, bone: 'hull', ...M('gunmetal') });
    box(`deck_seam_f.${s}`, 'hull', [sg * 1.0, DECK_Y + 0.019, 1.26], [0.012, 0.004, 0.74], 'graphite');
    for (const z of [0.98, 1.54]) cyl(`deck_eye_${z < 1 ? 'r' : 'f'}.${s}`, 'hull', [sg * 1.1, DECK_Y + 0.018, z], [sg * 1.1, DECK_Y + 0.05, z], 0.03, 'steel', { segments: 8 });
  }
  // engine deck: grille frame with slats
  box('deck_frame', 'hull', [0, DECK_Y - 0.01, -2.72], [1.7, 0.1, 1.05], 'graphite', { chamfer: 0.02 });
  O('add_solid', { name: 'deck_slats', kind: 'box', center: [-0.72, DECK_Y + 0.05, -2.72], size: [0.09, 0.03, 0.9], pattern: { count: 11, step: [0.144, 0, 0] }, bone: 'hull', ...M('gunmetal') });
  // driver station on the glacis: hatch, periscopes
  hull('driver_hatch', 'hull', both([[0.2, gy(2.15) + 0.038, 2.15], [0.2, gy(2.75) + 0.038, 2.75], [0.2, gy(2.15) + 0.088, 2.2], [0.2, gy(2.75) + 0.078, 2.7]]), 'graphite'); // seated on the glacis (was 10 mm above it)
  O('add_solid', { name: 'driver_glow', kind: 'box', center: r5([-0.1, gy(2.13) + 0.06, 2.12]), size: [0.05, 0.025, 0.02], pattern: { count: 3, step: [0.1, 0, 0] }, bone: 'hull', ...M('glow') });
  // rear plate
  box('rear_plate', 'hull', [0, 1.1, -3.5], [1.7, 0.34, 0.05], 'gunmetal', { chamfer: 0.015 });
  box('rear_mark', 'hull', [0, 1.1, -3.53], [0.6, 0.06, 0.012], 'signal');
}

// ---------- turret ----------
function buildTurret() {
  const T = 'turret', yb = TURRET_RING_Y, yt = ROOF_Y, tz = TURRET_Z;
  bone(T, 'hull', [0, DECK_Y, tz], [0, DECK_Y + 0.5, tz]); hinge(T, 'y', -170, 170);
  rev('turret_ring', T, [0, DECK_Y - 0.005, tz], [0, yb + 0.01, tz], [[0, 0], [1.08, 0], [1.08, 0.03], [1.02, 0.05], [1.02, 0.105], [0, 0.105]], 'gunmetal', { segments: 40 });
  rev('hull_race', 'hull', [0, DECK_Y - 0.03, tz], [0, DECK_Y + 0.02, tz], [[0.9, 0], [1.16, 0], [1.16, 0.03], [1.12, 0.05], [0.9, 0.05]], 'graphite', { segments: 40 });
  // flat angular body: plan is a stretched hexagon, walls raked inward
  const lower = [[0.62, 1.78], [1.3, 0.55], [1.42, -0.85], [1.08, -2.05]], upper = [[0.56, 1.5], [1.14, 0.42], [1.24, -0.82], [0.94, -1.86]];
  hull('turret_body', T, both([...lower.map(([x, z]) => [x, yb, z]), ...upper.map(([x, z]) => [x, yt, z]), [0.74, yb + 0.3, 1.84]]), 'armour');
  box('well_cut', T, [0, 3.0, (WELL_REAR + 3.4) / 2], [2 * WELL_HALF, 2 * (3.0 - WELL_FLOOR), 3.4 - WELL_REAR], 'graphite');
  cut('turret_body', 'well_cut');
  // well lining and floor, so the opening reads as machinery, not as a hole
  box('well_floor', T, [0, WELL_FLOOR - 0.01, 0.55], [2 * WELL_HALF - 0.02, 0.05, 2.25], 'graphite', { chamfer: 0.01 });
  for (const [s, sg] of SIDES) {
    box(`well_liner.${s}`, T, [sg * (WELL_HALF - 0.006), 2.17, 0.45], [0.02, 0.86, 2.0], 'graphite');
    // cheek armour: a raised angular plate, seam line round it
    hull(`cheek.${s}`, T, [[0.66, yb + 0.1, 1.82], [1.3, yb + 0.1, 0.62], [1.36, yb + 0.1, 0.22], [0.66, yt - 0.03, 1.5], [1.13, yt - 0.03, 0.5], [1.2, yt - 0.03, 0.14], [0.6, yt - 0.02, 1.34], [1.05, yt - 0.02, 0.42]].map(([x, y, z]) => [sg * x, y, z]), 'armour');
    box(`trunnion_block.${s}`, T, [sg * (WELL_HALF + 0.05), A, TRUNNION_Z], [0.15, 0.34, 0.36], 'gunmetal', { chamfer: 0.03 });
    cyl(`trunnion_cap.${s}`, T, [sg * (WELL_HALF + 0.05), A, TRUNNION_Z], [sg * (WELL_HALF + 0.135), A, TRUNNION_Z], 0.115, 'steel', { segments: 18 });
    // rear side lockers
    hull(`locker.${s}`, T, [[1.28, yb + 0.14, -0.2], [1.36, yb + 0.14, -0.85], [1.1, yb + 0.14, -1.7], [1.2, yb + 0.56, -0.25], [1.28, yb + 0.56, -0.85], [1.02, yb + 0.56, -1.62], [1.42, yb + 0.2, -0.3], [1.48, yb + 0.2, -0.85], [1.22, yb + 0.2, -1.62], [1.4, yb + 0.5, -0.32], [1.46, yb + 0.5, -0.85], [1.2, yb + 0.5, -1.6]].map(([x, y, z]) => [sg * x, y, z]), 'graphite');
    // smoke dischargers on the cheek shoulder
    O('add_solid', { name: `smoke.${s}`, kind: 'cylinder', from: r5([sg * 1.3, yb + 0.5, 0.2]), to: r5([sg * 1.43, yb + 0.55, 0.42]), radius: 0.042, segments: 8, pattern: { count: 4, step: [0, 0.095, 0] }, bone: T, ...M('gunmetal') });
    box(`smoke_base.${s}`, T, [sg * 1.3, yb + 0.66, 0.2], [0.12, 0.42, 0.14], 'graphite', { chamfer: 0.015 });
    // hazard mark and unit stripe on the cheek
    hull(`cheek_mark.${s}`, T, [[0.98, yb + 0.28, 1.06], [1.08, yb + 0.28, 0.87], [0.99, yb + 0.68, 0.84], [0.9, yb + 0.68, 1.03], [0.99, yb + 0.28, 1.075], [1.09, yb + 0.28, 0.885], [1.0, yb + 0.68, 0.855], [0.91, yb + 0.68, 1.045]].map(([x, y, z]) => [sg * (x + 0.045), y + 0.01, z + 0.03]), 'signal');
    // roof hatch either side of the mast
    rev(`hatch.${s}`, T, [sg * 0.72, yt - 0.01, -0.35], [sg * 0.72, yt + 0.05, -0.35], [[0, 0], [0.27, 0], [0.27, 0.03], [0.24, 0.055], [0, 0.06]], 'graphite', { segments: 18 });
    box(`hatch_grip.${s}`, T, [sg * 0.72, yt + 0.06, -0.35], [0.14, 0.015, 0.03], 'steel');
  }
  // side strake with a cyan seam, a bolted applique panel and an intake on the flank
  for (const [s, sg] of SIDES) {
    hull(`strake.${s}`, T, [[1.36, yb + 0.08, 0.44], [1.47, yb + 0.08, -0.85], [1.13, yb + 0.08, -1.98], [1.39, yb + 0.12, 0.42], [1.5, yb + 0.12, -0.85], [1.16, yb + 0.12, -1.96]].map(([x, y, z]) => [sg * x, y, z]), 'graphite');
    box(`turret_seam.${s}`, T, [sg * 1.405, yb + 0.1, -0.05], [0.012, 0.018, 0.75], 'glow');
    hull(`flank_panel.${s}`, T, [[1.3, yb + 0.24, 0.42], [1.3, yb + 0.66, 0.34], [1.34, yb + 0.28, 0.36], [1.34, yb + 0.62, 0.3], [1.2, yb + 0.2, 1.0], [1.14, yb + 0.66, 0.9], [1.26, yb + 0.26, 0.98], [1.2, yb + 0.6, 0.86]].map(([x, y, z]) => [sg * x, y, z]), 'armour');
    O('add_solid', { name: `flank_vent.${s}`, kind: 'box', center: r5([sg * 1.2, yb + 0.82, -0.2]), size: [0.05, 0.015, 0.34], pattern: { count: 4, step: [0, -0.05, 0] }, bone: T, ...M('graphite') });
  }
  // close-range surface: bolted applique panels and a seam on each cheek facet, roof seams, flank grab rails
  for (const [s, sg] of SIDES) {
    const X = ([x, y, z]) => [sg * x, y, z];
    const face = [[0.66, yb + 0.1, 1.82], [1.3, yb + 0.1, 0.62], [1.13, yt - 0.03, 0.5], [0.66, yt - 0.03, 1.5]].map(X), out = [sg * 0.8, 0.3, 0.5];
    facetPlate(`cheek_panel_a.${s}`, T, face, out, [0.06, 0.43], [0.1, 0.52], 0.012, 'armour');
    facetPlate(`cheek_panel_b.${s}`, T, face, out, [0.06, 0.43], [0.58, 0.9], 0.012, 'armour');
    facetPlate(`cheek_seam.${s}`, T, face, out, [0.47, 0.485], [0.08, 0.92], 0.003, 'graphite');
    facetBolts(`cheek_bolt_a.${s}`, T, face, out, [0.1, 0.17, 0.24, 0.31, 0.38].map((u) => [u, 0.48]));
    facetBolts(`cheek_bolt_b.${s}`, T, face, out, [0.1, 0.17, 0.24, 0.31, 0.38].map((u) => [u, 0.62]));
    box(`roof_seam_a.${s}`, T, [sg * 0.66, yt + 0.002, 0.42], [0.012, 0.006, 1.6], 'graphite');
    box(`roof_seam_b.${s}`, T, [sg * 0.9, yt + 0.002, -1.2], [0.012, 0.006, 1.0], 'graphite');
    box(`roof_vent.${s}`, T, [sg * 0.82, yt + 0.008, 0.72], [0.24, 0.016, 0.34], 'graphite', { chamfer: 0.004 });
    O('add_solid', { name: `roof_vent_slats.${s}`, kind: 'box', center: r5([sg * 0.82, yt + 0.019, 0.59]), size: [0.2, 0.008, 0.022], pattern: { count: 6, step: [0, 0, 0.052] }, bone: T, ...M('gunmetal') });
    for (const z of [-0.45, -1.35]) cyl(`grab_post_${z < -1 ? 'r' : 'f'}.${s}`, T, [sg * 1.27, yb + 0.56, z], [sg * 1.32, yb + 0.68, z], 0.012, 'gunmetal', { segments: 6 });
    cyl(`grab_rail.${s}`, T, [sg * 1.32, yb + 0.68, -0.4], [sg * 1.32, yb + 0.68, -1.4], 0.014, 'steel', { segments: 8 });
  }
  // whip antennae on the rear roof corners and a low sensor blister
  for (const [s, sg] of SIDES) {
    cyl(`antenna_base.${s}`, T, [sg * 0.82, yt, -1.5], [sg * 0.82, yt + 0.05, -1.5], 0.05, 'graphite', { segments: 10 });
    cyl(`antenna.${s}`, T, [sg * 0.82, yt + 0.04, -1.5], [sg * 0.82, yt + 1.05, -1.62], 0.009, 'gunmetal', { segments: 6, tipRadius: 0.004 });
  }
  hull('sensor_blister', T, [[0.85, yt, 0.2], [1.1, yt, 0.2], [0.85, yt, -0.15], [1.1, yt, -0.15], [0.89, yt + 0.09, 0.14], [1.06, yt + 0.09, 0.14], [0.89, yt + 0.09, -0.1], [1.06, yt + 0.09, -0.1]], 'gunmetal');
  box('sensor_lens', T, [0.975, yt + 0.05, 0.19], [0.1, 0.03, 0.02], 'glow');
  plateY('roof_plate', T, 0, yt + 0.008, -1.25, [[0.72, 0.62], [-0.72, 0.62], [-0.72, -0.5], [-0.5, -0.62], [0.5, -0.62], [0.72, -0.5]], 0.02, 'graphite', { chamfer: 0.01 });
  // commander's sight: a low angular head with a cyan eye
  hull('sight_body', T, [[0.92, yt, 0.12], [1.08, yt, 0.12], [0.92, yt, -0.18], [1.08, yt, -0.18], [0.94, yt + 0.11, 0.08], [1.06, yt + 0.11, 0.08], [0.94, yt + 0.11, -0.16], [1.06, yt + 0.11, -0.16]].map(([x, y, z]) => [-x, y, z]), 'gunmetal');
  box('sight_eye', T, [-1.0, yt + 0.065, 0.1], [0.09, 0.04, 0.02], 'glow');
  // rear bustle: a stowage rack and cooling vanes
  O('add_solid', { name: 'bustle_vanes', kind: 'box', center: [-0.72, yb + 0.4, -2.0], size: [0.1, 0.4, 0.05], pattern: { count: 8, step: [0.205, 0, 0] }, bone: T, ...M('gunmetal') });
  box('bustle_rail', T, [0, yb + 0.61, -2.0], [1.6, 0.03, 0.06], 'graphite'); // resting on the vanes (was 15 mm above them)
  box('rear_glow', T, [0, yb + 0.14, -2.02], [0.7, 0.02, 0.012], 'glow');

  // ----- radar mast: folded flat on the rear roof, a ram pulls it upright, array head spins
  const [mx, my, mz] = MAST_PIVOT, ry = my, rz = mz - MAST_LEN;
  // the rotary joint lies in a pocket in the roof when stowed
  for (const [tool, target] of [['radar_well_cut', 'turret_body'], ['radar_well_plate_cut', 'roof_plate']]) { box(tool, T, [0, 2.63, rz - 0.07], [0.22, 0.17, 0.24], 'graphite'); cut(target, tool); }
  box('radar_well_floor', T, [0, 2.548, rz - 0.07], [0.22, 0.012, 0.24], 'graphite');
  for (const sg of [-1, 1]) { box(`radar_well_wall${sg > 0 ? 'L' : 'R'}`, T, [sg * 0.108, 2.58, rz - 0.07], [0.004, 0.06, 0.24], 'graphite'); box(`radar_well_end${sg > 0 ? 'F' : 'B'}`, T, [0, 2.58, rz - 0.07 + sg * 0.118], [0.22, 0.06, 0.004], 'graphite'); }
  bone('mast', T, [mx, my, mz], [mx, my, mz - MAST_LEN]); hinge('mast', 'x', 0, 90);
  hull('mast_beam', 'mast', boxPts(-0.05, 0.05, my - 0.025, my + 0.03, mz - MAST_LEN, mz + 0.03), 'gunmetal');
  cyl('mast_pin', 'mast', [-0.11, my, mz], [0.11, my, mz], 0.022, 'steel', { segments: 12 });
  for (const sg of [-1, 1]) box(`mast_clevis${sg > 0 ? 'L' : 'R'}`, T, [sg * 0.135, my - 0.015, mz], [0.05, 0.08, 0.14], 'graphite', { chamfer: 0.01 });
  bone('radar', 'mast', [mx, my, rz], [mx, my, rz - 0.3]); hinge('radar', 'roll');
  rev('radar_drum', 'radar', [0, ry, rz + 0.0], [0, ry, rz - 0.14], [[0, 0], [0.09, 0], [0.09, 0.14], [0, 0.14]], 'graphite', { segments: 14 });
  hull('radar_panel', 'radar', [[-0.55, ry + 0.025, rz - 0.14], [0.55, ry + 0.025, rz - 0.14], [-0.47, ry + 0.025, rz - 0.56], [0.47, ry + 0.025, rz - 0.56], [-0.55, ry - 0.02, rz - 0.14], [0.55, ry - 0.02, rz - 0.14], [-0.47, ry - 0.02, rz - 0.56], [0.47, ry - 0.02, rz - 0.56]], 'armour');
  O('add_solid', { name: 'radar_cells', kind: 'box', center: r5([-0.4, ry + 0.031, rz - 0.3]), size: [0.09, 0.008, 0.2], pattern: { count: 7, step: [0.1333, 0, 0] }, bone: 'radar', ...M('glow') });
  box('radar_crest', 'radar', [0, ry, rz - 0.575], [0.2, 0.05, 0.03], 'signal');
  // the back of the array: stiffening ribs and a processor housing with cooling fins (it clears the roof when stowed)
  O('add_solid', { name: 'radar_ribs', kind: 'box', center: r5([-0.42, ry - 0.026, rz - 0.35]), size: [0.022, 0.014, 0.36], pattern: { count: 7, step: [0.14, 0, 0] }, bone: 'radar', ...M('gunmetal') });
  hull('radar_housing', 'radar', [[-0.2, ry - 0.02, rz - 0.25], [0.2, ry - 0.02, rz - 0.25], [-0.2, ry - 0.02, rz - 0.53], [0.2, ry - 0.02, rz - 0.53], [-0.16, ry - 0.056, rz - 0.28], [0.16, ry - 0.056, rz - 0.28], [-0.16, ry - 0.056, rz - 0.5], [0.16, ry - 0.056, rz - 0.5]], 'graphite');
  O('add_solid', { name: 'radar_fins', kind: 'box', center: r5([-0.12, ry - 0.06, rz - 0.39]), size: [0.012, 0.012, 0.19], pattern: { count: 7, step: [0.04, 0, 0] }, bone: 'radar', ...M('steel') });
  // the mast ram runs beside the beam, clear of the hinge clevis
  const ramX = 0.2, ramF = [ramX, my + 0.03, mz + 0.55], ramT = [ramX, my + 0.02, mz - 0.42];
  box('mast_ram_base', T, [ramX, 2.63, ramF[2]], [0.08, 0.07, 0.09], 'graphite', { chamfer: 0.01 });
  box('mast_ram_arm', 'mast', [(0.04 + ramX + 0.02) / 2, ramT[1], ramT[2]], [ramX + 0.02 - 0.04, 0.03, 0.05], 'gunmetal', { chamfer: 0.006 });
  O('add_piston', { name: 'mast_ram', from: r5(ramF), fromBone: T, to: r5(ramT), toBone: 'mast', radius: 0.034, rodRadius: 0.018, color: COL.graphite, rodColor: COL.steel, segments: 10, cylLength: 0.5, rodLength: 0.62 });
}

// ---------- the gun ----------
const uChannel = (r, x0) => [[x0, TUBE_Y + r], ...arc(r, 90, -90, 10).map(([x, y]) => [TUBE_X + x, TUBE_Y + y]), [x0, TUBE_Y - r]];
function halfProfile(R, sg, face = FACE) { // D section; its flat face carries the U channel for the tube and, below it, half of the main bore
  const a0 = (Math.acos(face / R) * 180) / Math.PI, b0 = (Math.acos(face / R_BORE) * 180) / Math.PI;
  return [...arc(R, -a0, a0, 40), ...uChannel(CHANNEL_R, face), ...arc(R_BORE, b0, -b0, 20)].map(([x, y]) => [sg * x, y]);
}
function boreLiner(sg) { // dark half-round lining, so the bore reads as a bore
  const r0 = R_BORE + 0.0015, r1 = R_BORE - 0.002, a = (r) => (Math.acos(FACE / r) * 180) / Math.PI;
  return [...arc(r0, -a(r0), a(r0), 20), ...arc(r1, a(r1), -a(r1), 20)].map(([x, y]) => [sg * x, y]);
}
const FLAPS_OPEN = { 'flap.L': FLAP_OPEN, 'flap.R': FLAP_OPEN };
const COLLARS_CLEAR = { ...FLAPS_OPEN, ...Object.fromEntries(COLLARS.flatMap((c, k) => [[`collar_${k}`, c.park - c.z], [`latch_${k}.L`, LATCH_OPEN], [`latch_${k}.R`, LATCH_OPEN]])) };
function buildGun() {
  const T = 'turret';
  bone('cradle', T, [0, A, TRUNNION_Z], [0, A, TRUNNION_Z + 0.8]); hinge('cradle', '-x', ELEV_MIN, ELEV_MAX, { when: [{ bone: 'barrel.L', above: 0.01, min: 0 }] }); // parted, the gun may not depress below level (its spread shoes reach the elevating rams)
  bone('gun', 'cradle', [0, A, TRUNNION_Z], [0, A, TRUNNION_Z + 0.6]); slide('gun', 'z', -RECOIL_MAIN - 0.03, 0);
  // cradle: two cheeks, a floor, trunnion pins, guideways for the recoil slide
  for (const [s, sg] of SIDES) {
    plateX(`cradle_cheek.${s}`, 'cradle', sg * 0.5, A, TRUNNION_Z, [[0.6, 0.12], [0.6, -0.3], [0.1, -0.4], [-0.24, -0.4], [-0.3, -0.1], [-0.16, 0.2], [0.2, 0.2]], 0.06, 'gunmetal', { chamfer: 0.012 });
    cyl(`trunnion.${s}`, 'cradle', [sg * 0.46, A, TRUNNION_Z], [sg * (WELL_HALF + 0.06), A, TRUNNION_Z], 0.085, 'steel', { segments: 16 });
    // clevis for the elevating ram: the cylinder fits between the ears, so it can run right up to the pin
    for (const [e, d] of [['i', -1], ['o', 1]]) box(`ram_ear_${e}.${s}`, 'cradle', [sg * (RAM_X + d * 0.0775), A - 0.27, 1.07], [0.03, 0.1, 0.13], 'graphite', { chamfer: 0.008 });
    cyl(`ram_pin.${s}`, 'cradle', [sg * (RAM_X - 0.09), A - 0.27, 1.07], [sg * (RAM_X + 0.09), A - 0.27, 1.07], 0.02, 'steel', { segments: 10 });
    box(`slide_way.${s}`, 'cradle', [sg * 0.0755, A - 0.37625, 0.69], [0.04, 0.0525, 0.62], 'steel');
    box(`buffer_lug.${s}`, 'cradle', [sg * 0.306, A - 0.3, 1.1], [0.034, 0.06, 0.08], 'graphite');
  }
  box('cradle_floor', 'cradle', [0, A - 0.42, TRUNNION_Z + 0.0], [1.0, 0.035, 0.34], 'gunmetal', { chamfer: 0.01 });
  box('cradle_nose', 'cradle', [0, A - 0.42, TRUNNION_Z + 0.29], [0.66, 0.035, 0.26], 'gunmetal', { chamfer: 0.01 });

  // mantlet on the cradle: brow over the slot and a chin under it. The wide opening lets the halves part and the collars
  // run back through it; two flaps close the rest of it while the gun is a single barrel.
  hull('mantlet_brow', 'cradle', both([[0.53, A + 0.272, 1.14], [0.53, A + 0.272, 1.235], [0.5, A + 0.44, 1.1], [0.5, A + 0.44, 1.19]]), 'armour');
  box('mantlet_brow_lip', 'cradle', [0, A + 0.285, 1.232], [0.9, 0.02, 0.01], 'graphite');
  hull('mantlet_chin', 'cradle', both([[0.33, A - 0.4025, 0.97], [0.33, A - 0.4025, 1.235], [0.33, A - 0.42, 0.97], [0.3, A - 0.42, 1.22]]), 'gunmetal');
  for (const [s, sg] of SIDES) {
    box(`mantlet_post.${s}`, 'cradle', [sg * 0.5, A + 0.19, 1.16], [0.06, 0.18, 0.1], 'gunmetal', { chamfer: 0.01 });
    const f = `flap.${s}`, hy = A + 0.262, hz = 1.245;
    bone(f, 'cradle', [sg * 0.355, hy, hz], [sg * 0.355, hy - 0.3, hz]); hinge(f, '-x', 0, FLAP_OPEN);
    cyl(`flap_pin.${s}`, 'cradle', [sg * 0.24, hy, hz], [sg * 0.47, hy, hz], 0.01, 'steel', { segments: 10 });
    plateZ(`${f}_plate`, f, 0, A, hz - 0.02, hz, [[0.24, 0.2505], [0.47, 0.2505], [0.47, -0.16], [0.4, -0.232], [0.24, -0.232]].map(([x, y]) => [sg * x, y]), 'armour', { chamfer: 0.005 });
    plateZ(`${f}_rib`, f, 0, A, hz, hz + 0.008, [[0.27, 0.2], [0.44, 0.2], [0.44, 0.17], [0.27, 0.17]].map(([x, y]) => [sg * x, y]), 'graphite');
    plateZ(`${f}_panel`, f, 0, A, hz, hz + 0.006, [[0.27, 0.13], [0.44, 0.13], [0.44, -0.14], [0.385, -0.195], [0.27, -0.195]].map(([x, y]) => [sg * x, y]), 'armour');
    for (let c = 0; c < 3; c++) plateZ(`${f}_mark${c}`, f, 0, A, hz + 0.006, hz + 0.009, [[0.3 + c * 0.05, -0.15], [0.325 + c * 0.05, -0.15], [0.325 + c * 0.05, -0.1], [0.3 + c * 0.05, -0.1]].map(([x, y]) => [sg * x, y]), 'signal');
  }

  // breech: fixed sleeve the collars park on, breech ring, and the saddle and yoke that tie them to the keel
  rev('breech_sleeve', 'gun', [0, A, SLEEVE_Z0], [0, A, BARREL_Z0], [[0, 0], [R_GUN, 0], [R_GUN, BARREL_Z0 - SLEEVE_Z0], [0, BARREL_Z0 - SLEEVE_Z0]], 'graphite', { segments: 40 });
  rev('breech_block', 'gun', [0, A, SLEEVE_Z0 - 0.12], [0, A, SLEEVE_Z0 + 0.02], [[0, 0], [0.27, 0], [0.285, 0.03], [0.285, 0.11], [0.27, 0.14], [0, 0.14]], 'gunmetal', { segments: 28 });
  box('breech_mark', 'gun', [0, A + 0.285, SLEEVE_Z0 - 0.05], [0.12, 0.012, 0.09], 'signal');
  box('breech_saddle', 'gun', [0, A - 0.27, (KEEL_Z[0] + BARREL_Z0) / 2], [0.24, 0.13, BARREL_Z0 - KEEL_Z[0]], 'gunmetal', { chamfer: 0.01 });
  box('breech_yoke', 'gun', [0, A - 0.2985, 0.3], [0.66, 0.073, 0.1], 'gunmetal', { chamfer: 0.012 });

  // keel: from the breech to under the barrel. Its rear runs between the guideways on the cradle: that is the recoil slide
  hull('keel', 'gun', both([[0.055, A - 0.335, KEEL_Z[0]], [0.055, A - 0.335, KEEL_Z[1]], [0.055, A - 0.345, KEEL_Z[0]], [0.055, A - 0.395, KEEL_Z[0] + 0.15], [0.055, A - 0.39, 1.25], [0.04, A - 0.36, KEEL_Z[1] + 0.2], [0.03, A - 0.335, KEEL_Z[1] + 0.2]]), 'gunmetal');
  STATIONS.forEach((z, k) => {
    box(`rail_base_${k}`, 'gun', [0, A - 0.3125, z], [0.47, 0.045, 0.14], 'graphite', { chamfer: 0.008 });
    for (const [s, sg] of SIDES) {
      const b = `spreader_${k}.${s}`;
      bone(b, 'gun', [sg * 0.13, A - 0.27, z], [sg * 0.3, A - 0.27, z]); slide(b, sg > 0 ? 'x' : '-x', 0, SPREAD / 2);
      box(`${b}_stage`, b, [sg * 0.1275, A - 0.2675, z], [0.215, 0.041, 0.1], 'steel', { chamfer: 0.006 });
    }
  });

  // the two halves
  for (const [s, sg] of SIDES) {
    const b = `barrel.${s}`;
    bone(b, 'gun', [sg * 0.1, A, 3.5], [sg * 0.1, A, 4.5]); slide(b, sg > 0 ? 'x' : '-x', 0, SPREAD, { interlock: COLLARS_CLEAR });
    plateZ(`${b}_main`, b, 0, A, BARREL_Z0, BRAKE_Z, halfProfile(R_GUN, sg), 'armour', { segments: 16 });
    plateZ(`${b}_bore`, b, 0, A, BARREL_Z0 + 0.01, MUZZLE_Z, boreLiner(sg), 'graphite');
    // a pocket under each collar for its latch dog
    COLLARS.forEach((c, k) => { box(`${b}_pocket${k}`, b, [sg * 0.18, A - 0.16, c.z], [0.124, 0.084, 0.146], 'graphite'); cut(`${b}_main`, `${b}_pocket${k}`); });
    // two shallow longitudinal flutes per half with a cyan energy line in the upper one
    for (const [f, ang] of [['u', 32], ['l', -22]]) {
      const c = Math.cos((ang * Math.PI) / 180), sn = Math.sin((ang * Math.PI) / 180), r0 = R_GUN - 0.012, n = [sg * c, sn], tan = [-sg * sn * 1, c];
      const W = 0.022, z0 = BARREL_Z0 + 0.25, z1 = BRAKE_Z - 0.18;
      const pts = [[r0, -W], [r0, W], [r0 + 0.03, -W], [r0 + 0.03, W]].flatMap(([rr, w]) => [z0, z1].map((z) => [n[0] * rr + tan[0] * w, A + n[1] * rr + tan[1] * w, z]));
      hull(`${b}_flute_${f}`, b, pts, 'graphite');
      cut(`${b}_main`, `${b}_flute_${f}`);
      if (f === 'u') hull(`${b}_line`, b, [[r0 - 0.004, -0.009], [r0 - 0.004, 0.009], [r0 + 0.004, -0.009], [r0 + 0.004, 0.009]].flatMap(([rr, w]) => [z0 + 0.03, z1 - 0.03].map((z) => [n[0] * rr + tan[0] * w, A + n[1] * rr + tan[1] * w, z])), 'glow');
      else hull(`${b}_liner`, b, [[r0 - 0.003, -W], [r0 - 0.003, W], [r0 + 0.002, -W], [r0 + 0.002, W]].flatMap(([rr, w]) => [z0, z1].map((z) => [n[0] * rr + tan[0] * w, A + n[1] * rr + tan[1] * w, z])), 'graphite');
    }
    // muzzle brake half: heavier section with three baffle windows
    plateZ(`${b}_brake`, b, 0, A, BRAKE_Z, MUZZLE_Z, halfProfile(R_BRAKE, sg, BRAKE_FACE), 'gunmetal');
    for (let w = 0; w < 3; w++) {
      const z = BRAKE_Z + 0.08 + w * 0.105;
      box(`${b}_win${w}`, b, [sg * 0.24, A, z], [0.2, 0.26, 0.052], 'graphite');
      cut(`${b}_brake`, `${b}_win${w}`);
    }
    plateZ(`${b}_brake_band`, b, 0, A, BRAKE_Z - 0.035, BRAKE_Z, halfProfile(R_GUN + 0.014, sg), 'signal');
    // shoes that ride the spreader rails, one per station
    STATIONS.forEach((z, k) => {
      box(`${b}_shoe${k}`, b, [sg * 0.13, A - 0.208, z], [0.12, 0.078, 0.2], 'gunmetal', { chamfer: 0.012 });
      O('add_solid', { name: `${b}_shoe_bolts${k}`, kind: 'cylinder', from: r5([sg * 0.195, A - 0.205, z - 0.07]), to: r5([sg * 0.195 + sg * 0.008, A - 0.205, z - 0.07]), radius: 0.01, segments: 6, pattern: { count: 3, step: [0, 0, 0.07] }, bone: b, ...M('steel') });
    });
    // lower strakes between the shoes: they ride with the half and close the line under the barrel
    [[1.82, 2.965], [3.135, 4.615], [4.785, 5.2]].forEach(([z0, z1], j) => box(`${b}_strake${j}`, b, [sg * 0.1425, A - 0.285, (z0 + z1) / 2], [0.165, 0.1, z1 - z0], 'armour', { chamfer: 0.008 }));
    // guide bush at the muzzle end of the channel, clipped at the flat face
    const bush = `${b}_bush`, ty = A + TUBE_Y;
    rev(bush, b, [sg * TUBE_X, ty, BRAKE_Z - 0.09], [sg * TUBE_X, ty, BRAKE_Z + 0.01], [[TUBE_A_R + 0.0015, 0], [0.056, 0], [0.056, 0.1], [TUBE_A_R + 0.0015, 0.1]], 'steel', { segments: 14 });
    box(`${bush}_clip`, b, [sg * (FACE - 0.05), ty, BRAKE_Z - 0.04], [0.1, 0.2, 0.2], 'steel');
    cut(bush, `${bush}_clip`);
    // muzzle door over the channel: closed, the muzzle shows the one round bore; it flips up before the tube comes out
    const door = `muzzle_door.${s}`, hy = ty + CHANNEL_R + 0.004;
    bone(door, b, [sg * TUBE_X, hy, MUZZLE_Z], [sg * (TUBE_X + 0.05), hy, MUZZLE_Z]); hinge(door, '-x', 0, DOOR_OPEN);
    plateZ(`${door}_plate`, door, 0, A, MUZZLE_Z - 0.015, MUZZLE_Z, uChannel(CHANNEL_R - 0.001, FACE + 0.001).map(([x, y]) => [sg * x, y]), 'gunmetal');
    cyl(`${b}_door_pin`, b, [sg * (FACE + 0.002), hy, MUZZLE_Z], [sg * (TUBE_X + CHANNEL_R), hy, MUZZLE_Z], 0.004, 'graphite', { segments: 8 });

    // autocannon tube, two telescoping stages nested in the channel
    const ta = `tube_a.${s}`, tb = `tube_b.${s}`, tx = sg * TUBE_X, doorOpen = { [door]: DOOR_OPEN };
    bone(ta, b, [tx, ty, TUBE_A_Z[0]], [tx, ty, TUBE_A_Z[1]]); slide(ta, 'z', 0, TUBE_A_OUT, { interlock: doorOpen });
    bone(tb, ta, [tx, ty, TUBE_B_Z[0]], [tx, ty, TUBE_B_Z[1]]); slide(tb, 'z', 0, TUBE_B_OUT, { interlock: doorOpen });
    cyl(`${ta}_body`, ta, [tx, ty, TUBE_A_Z[0]], [tx, ty, TUBE_A_Z[1]], TUBE_A_R, 'gunmetal', { segments: 14 });
    cyl(`${ta}_bore`, ta, [tx, ty, TUBE_A_Z[0] - 0.01], [tx, ty, TUBE_A_Z[1] + 0.01], TUBE_A_BORE, 'graphite', { segments: 12 });
    cut(`${ta}_body`, `${ta}_bore`); // the inner stage really runs inside the outer one
    rev(`${ta}_gland`, ta, [tx, ty, TUBE_A_Z[1] - 0.05], [tx, ty, TUBE_A_Z[1]], [[TUBE_A_BORE, 0], [TUBE_A_R + 0.001, 0], [TUBE_A_R + 0.001, 0.05], [TUBE_A_BORE, 0.05]], 'steel', { segments: 14 });
    cyl(`${tb}_body`, tb, [tx, ty, TUBE_B_Z[0]], [tx, ty, TUBE_B_Z[1] - 0.04], TUBE_B_R, 'steel', { segments: 12 });
    rev(`${tb}_flash`, tb, [tx, ty, TUBE_B_Z[1] - 0.05], [tx, ty, TUBE_B_Z[1] + 0.02], [[0, 0], [TUBE_B_R, 0], [0.042, 0.04], [0.042, 0.07], [0.024, 0.07], [0.024, 0.05], [0, 0.05]], 'graphite', { segments: 12 });
  }

  // locking collars: horseshoe clamps over the top of the barrel, open at the bottom so they pass over the rail shoes
  COLLARS.forEach((c, k) => {
    const b = `collar_${k}`;
    bone(b, 'gun', [0, A, c.z], [0, A, c.z + 0.2]); slide(b, 'z', c.park - c.z, 0, { interlock: { ...FLAPS_OPEN, [`latch_${k}.L`]: LATCH_OPEN, [`latch_${k}.R`]: LATCH_OPEN } });
    const prof = [...arc(COLLAR_R, -30, 210, 36), ...arc(COLLAR_IN, 210, -30, 36)];
    plateZ(`${b}_ring`, b, 0, A, c.z - COLLAR_W / 2, c.z + COLLAR_W / 2, prof, 'graphite');
    plateZ(`${b}_stripe`, b, 0, A, c.z - 0.012, c.z + 0.012, [...arc(COLLAR_R + 0.005, 60, 120, 8), ...arc(COLLAR_R - 0.01, 120, 60, 8)], 'signal');
    for (const [s, sg] of SIDES) {
      const a = (-30 * Math.PI) / 180, px = sg * COLLAR_R * Math.cos(a), py = A + COLLAR_R * Math.sin(a);
      const l = `latch_${k}.${s}`;
      bone(l, b, [px, py, c.z - COLLAR_W / 2], [px, py, c.z + COLLAR_W / 2]); hinge(l, sg > 0 ? 'z' : '-z', 0, LATCH_OPEN);
      box(`${l}_dog`, l, [px - sg * 0.057, py - 0.016, c.z], [0.081, 0.036, COLLAR_W * 0.86], 'gunmetal', { chamfer: 0.004 }); // from the pin inward, so it swings clear of the ring
      cyl(`${l}_pin`, b, [px, py, c.z - COLLAR_W / 2 + 0.004], [px, py, c.z + COLLAR_W / 2 - 0.004], 0.016, 'steel', { segments: 8 });
    }
  });

  // recoil buffers (cylinder on the cradle, rod pulled back by the breech yoke) and elevating rams (turret floor to cradle)
  for (const [s, sg] of SIDES) {
    O('add_piston', { name: `recoil.${s}`, from: r5([sg * BUFFER_X, A - 0.3, 1.1]), fromBone: 'cradle', to: r5([sg * BUFFER_X, A - 0.3, 0.3]), toBone: 'gun', radius: 0.036, rodRadius: 0.02, color: COL.gunmetal, rodColor: COL.steel, segments: 10, cylLength: 0.88, rodLength: 0.9 });
    O('add_piston', { name: `elev_ram.${s}`, from: r5([sg * RAM_X, RAM_BASE_Y, 1.72]), fromBone: T, to: r5([sg * RAM_X, A - 0.27, 1.07]), toBone: 'cradle', radius: 0.05, rodRadius: 0.028, color: COL.graphite, rodColor: COL.steel, segments: 12, cylLength: 0.948, rodLength: 0.948 });
    box(`elev_base.${s}`, T, [sg * RAM_X, WELL_FLOOR + 0.012, 1.71], [0.22, 0.024, 0.14], 'gunmetal', { chamfer: 0.006 });
    for (const [e, d] of [['i', -1], ['o', 1]]) box(`elev_ear_${e}.${s}`, T, [sg * (RAM_X + d * 0.0775), RAM_BASE_Y - 0.01, 1.72], [0.03, 0.12, 0.13], 'gunmetal', { chamfer: 0.008 });
    cyl(`elev_pin.${s}`, T, [sg * (RAM_X - 0.09), RAM_BASE_Y, 1.72], [sg * (RAM_X + 0.09), RAM_BASE_Y, 1.72], 0.02, 'steel', { segments: 10 });
  }
  O('add_control', { name: 'aim_target', at: [0, A, TRUNNION_Z + 60] });
  O('add_aim', { name: 'gun_aim', chain: ['turret', 'cradle'], target: 'aim_target', axis: [0, 0, 1] });
}

// ---------- assemble ----------
for (const [sd, sg] of SIDES) runningGear(sd, sg);
buildHull();
buildTurret();
buildGun();
O('settings', { maxTris: 150000 });

// ---------- clips ----------
const wheelBones = (fn) => SIDES.flatMap(([sd]) => WHEEL_Z.map((z, i) => fn(`.${sd}`, i, z)));
const TAU = 2 * Math.PI;
const steps = (T, dt) => { const n = Math.round(T / dt); return Array.from({ length: n + 1 }, (_, i) => (T * i) / n); };
const RT = (x) => Math.round(x * 1e4) / 1e4;
const LOOP_DEG = (TRACK_LEN / R_SPROCKET) * (180 / Math.PI); // 2880 deg: 8 turns of the sprocket = every link once round

// joint values in anti-air mode
const AA = {
  latch: LATCH_OPEN, flap: FLAP_OPEN, door: DOOR_OPEN, barrel: SPREAD, spreader: SPREAD / 2, tube_a: TUBE_A_OUT, tube_b: TUBE_B_OUT, cradle: ELEV_AA, mast: 90,
  collar: COLLARS.map((c) => c.park - c.z),
};
// a key list that holds 0 until t0, moves to v by t1 and then holds
const stage = (t0, t1, v0, v1, T) => { const k = []; if (t0 > 0) k.push([0, v0]); k.push([t0, v0], [t1, v1]); if (t1 < T) k.push([T, v1]); return k; };
function stageKeys(T, times, dir) {
  const [a, b] = dir > 0 ? [0, 1] : [1, 0], K = {};
  const put = (name, t0, t1, v) => { K[name] = stage(RT(t0), RT(t1), RT(a * v), RT(b * v), T); };
  COLLARS.forEach((c, k) => {
    for (const [s] of SIDES) put(`latch_${k}.${s}`, ...times.latch(k), AA.latch);
    put(`collar_${k}`, ...times.collar(k), AA.collar[k]);
  });
  for (const [s] of SIDES) {
    put(`flap.${s}`, ...times.flap, AA.flap);
    put(`muzzle_door.${s}`, ...times.door, AA.door);
    put(`barrel.${s}`, ...times.barrel, AA.barrel);
    STATIONS.forEach((z, k) => put(`spreader_${k}.${s}`, ...times.barrel, AA.spreader));
    put(`tube_a.${s}`, ...times.tubeA, AA.tube_a);
    put(`tube_b.${s}`, ...times.tubeB, AA.tube_b);
  }
  put('mast', ...times.mast, AA.mast);
  put('cradle', ...times.elev, AA.cradle);
  return K;
}

// where the aim target sits at rest, and straight along the gun in the AA pose (the first frame of aa_track)
const AIM_REST = [0, A, TRUNNION_Z + 60];
const skyAt = (az, el, D = 60) => { const tr = TRUNNION_Z - TURRET_Z; return [RT((D * Math.cos(el) + tr) * Math.sin(az)), RT(A + D * Math.sin(el)), RT(TURRET_Z + (D * Math.cos(el) + tr) * Math.cos(az))]; };
const AIM_SKY = skyAt(0, (ELEV_AA * Math.PI) / 180);
function buildClips() {
  // idle: engine shiver through the suspension, turret breathing a few degrees
  {
    const T = 4, keys = { chassis_heave: [], chassis_pitch: [], turret: [] };
    for (const t of steps(T, 0.1)) {
      const u = t / T;
      keys.chassis_heave.push([RT(t), RT(0.004 * Math.sin(TAU * 3 * u))]);
      keys.chassis_pitch.push([RT(t), RT(0.08 * Math.sin(TAU * 2 * u + 1) - 0.08 * Math.sin(1))]);
      keys.turret.push([RT(t), RT(2.5 * Math.sin(TAU * u))]);
    }
    O('add_clip', { name: 'idle', duration: T, loop: true, keys, disable: ['gun_aim'] });
  }
  // drive: one full circulation. The ground rolls past under the wheels: two bumps per loop travel front to back and
  // each wheel rides over them (its IK target rises), the hull answers with a little heave and pitch.
  {
    const T = DRIVE_TIME, v = TRACK_LEN / T, Lb = TRACK_LEN / 2, W = 1.7, Amp = 0.045;
    // (the bumps are dips: a wheel pressed DOWN into a dip keeps the taut track wrapped round it; a wheel lifted above
    // its neighbours would just leave the track, which bridges it)
    const h = (z, t) => { let d = ((z - (3.4 - v * t)) % Lb + Lb) % Lb; if (d > Lb / 2) d -= Lb; return Math.abs(d) < W / 2 ? -Amp * Math.cos((Math.PI * d) / W) ** 2 : 0; };
    const moves = {}, keys = { chassis_heave: [], chassis_pitch: [], hull: [] };
    for (const [sd] of SIDES) { keys[`sprocket.${sd}`] = [[0, 0], [T, LOOP_DEG]]; WHEEL_Z.forEach((z, i) => { moves[`wheel_target_${i + 1}.${sd}`] = []; }); }
    for (const t of steps(T, T / 92)) {
      const ks = WHEEL_Z.map((z) => h(z, t)), mean = ks.reduce((a, b) => a + b, 0) / ks.length;
      const fr = (ks[0] + ks[1]) / 2, re = (ks[5] + ks[6]) / 2;
      keys.chassis_heave.push([RT(t), RT(mean * 0.55)]);
      keys.chassis_pitch.push([RT(t), RT((-(fr - re) / 3.8) * (180 / Math.PI) * 0.55)]);
      keys.hull.push([RT(t), RT(0.25 * Math.sin((TAU * 2 * t) / T))]);
      for (const [sd] of SIDES) WHEEL_Z.forEach((z, i) => moves[`wheel_target_${i + 1}.${sd}`].push([RT(t), [0, RT(ks[i]), 0]]));
    }
    O('add_clip', { name: 'drive', duration: T, loop: true, keys, moves, disable: ['gun_aim'] });
  }
  // fire_main: gun slams back on its buffers and runs out; the shot rocks the hull back on its suspension (wheels stay planted by IK)
  {
    const T = 2.4;
    O('add_clip', { name: 'fire_main', duration: T, loop: false, interp: 'smooth', fps: 60, disable: ['gun_aim'], keys: { // 0.42 m recoil in 0.05 s: 60 fps keys
      gun: [[0, 0], [0.05, -RECOIL_MAIN], [0.22, -RECOIL_MAIN * 0.88], [0.8, -0.05], [1.15, 0], [T, 0]],
      cradle: [[0, 0], [0.06, 1.3], [0.32, 0.5], [0.8, -0.2], [1.25, 0], [T, 0]],
      chassis_pitch: [[0, 0], [0.13, -1.35], [0.48, 0.7], [0.92, -0.34], [1.4, 0.14], [1.9, -0.05], [T, 0]],
      chassis_heave: [[0, 0], [0.12, 0.022], [0.5, -0.012], [1.0, 0.005], [1.6, 0], [T, 0]],
    } });
  }
  // split: closed gun to twin AA in stages
  {
    const T = 3.8;
    const keys = stageKeys(T, {
      flap: [0, 0.38], door: [0.1, 0.5],
      latch: (k) => [0.05 + k * 0.05, 0.35 + k * 0.05],
      collar: (k) => [0.42 + (2 - k) * 0.06, 1.3],
      barrel: [1.35, 2.05], tubeA: [1.95, 2.45], tubeB: [2.3, 2.8], mast: [2.3, 3.15], elev: [2.75, T],
    }, 1);
    keys.radar = [[0, 0], [3.05, 0], [T, 720]];
    O('add_clip', { name: 'split', duration: T, loop: false, interp: 'ease', keys, positions: { aim_target: [[0, AIM_REST], [T, AIM_SKY]] }, disable: ['gun_aim'] });
  }
  const aaKeys = (T) => stageKeys(T, { flap: [0, T], door: [0, T], latch: () => [0, T], collar: () => [0, T], barrel: [0, T], tubeA: [0, T], tubeB: [0, T], mast: [0, T], elev: [0, T] }, 1);
  const holdAA = (T, drop = []) => {
    const k = {};
    COLLARS.forEach((c, i) => { for (const [s] of SIDES) k[`latch_${i}.${s}`] = [[0, AA.latch]]; k[`collar_${i}`] = [[0, AA.collar[i]]]; });
    for (const [s] of SIDES) { k[`flap.${s}`] = [[0, AA.flap]]; k[`muzzle_door.${s}`] = [[0, AA.door]]; k[`barrel.${s}`] = [[0, AA.barrel]]; STATIONS.forEach((z, i) => { k[`spreader_${i}.${s}`] = [[0, AA.spreader]]; }); k[`tube_a.${s}`] = [[0, AA.tube_a]]; k[`tube_b.${s}`] = [[0, AA.tube_b]]; }
    k.mast = [[0, AA.mast]]; k.cradle = [[0, AA.cradle]];
    return k;
  };
  // aa_track: the aim constraint follows a sky target along a closed path; turret and elevation are solved
  {
    const T = 8, keys = holdAA(T), P = [], D = 60;
    keys.radar = [[0, 0], [T, 360 * 8]];
    keys.turret = [[0, 0]];
    for (const t of steps(T, 0.1)) {
      const u = t / T, az = (30 * Math.sin(TAU * u) * Math.PI) / 180, el = ((ELEV_AA - 2.5 * (1 - Math.cos(TAU * 2 * u))) * Math.PI) / 180;
      // the target direction is expressed from the trunnion as it stands at this turret yaw, so the first frame is exactly the split's last
      P.push([RT(t), skyAt(az, el, D)]);
    }
    O('add_clip', { name: 'aa_track', duration: T, loop: true, keys, positions: { aim_target: P } });
  }
  // aa_fire: the two tubes recoil in turn
  {
    const T = 1.2, keys = holdAA(T), shots = 3, per = T / shots, rec = RECOIL_AA;
    keys.radar = [[0, 0], [T, 360]];
    const tube = (off) => {
      const k = [];
      for (let i = 0; i < shots; i++) {
        const t0 = i * per + off * per;
        k.push([t0, AA.tube_b], [t0 + 0.025, AA.tube_b - rec], [t0 + 0.08, AA.tube_b - rec * 0.7], [t0 + 0.19, AA.tube_b]);
      }
      return k.map(([t, v]) => [RT(t), RT(v)]);
    };
    const wrap = (k) => { const out = [...k]; if (out[0][0] > 0) out.unshift([0, AA.tube_b]); if (out[out.length - 1][0] < T) out.push([T, AA.tube_b]); return out; };
    keys['tube_b.L'] = wrap(tube(0)); keys['tube_b.R'] = wrap(tube(0.5));
    keys.chassis_pitch = steps(T, T / 24).map((t) => [RT(t), RT(0.12 * Math.sin((TAU * 6 * t) / T))]);
    O('add_clip', { name: 'aa_fire', duration: T, loop: true, fps: 60, keys, positions: { aim_target: [[0, AIM_SKY]] }, disable: ['gun_aim'] });
  }
  // merge: back to the main gun, a different order and rhythm from split
  {
    const T = 3.6;
    const keys = stageKeys(T, {
      flap: [3.08, 3.55], door: [1.52, 1.95],
      latch: (k) => [3.1 - k * 0.05, 3.5 - k * 0.05],
      collar: (k) => [2.15 + (2 - k) * 0.05, 3.05], // the front collar leads, so none runs into the one ahead of it
      barrel: [1.45, 2.1], tubeA: [0.95, 1.5], tubeB: [0.65, 1.15], mast: [0.1, 0.95], elev: [0, 1.05],
    }, -1);
    keys.radar = [[0, 0], [0.7, 360], [T, 360]];
    O('add_clip', { name: 'merge', duration: T, loop: false, interp: 'ease', keys, positions: { aim_target: [[0, AIM_SKY], [T, AIM_REST]] }, disable: ['gun_aim'] });
  }
}
buildClips();

// ---------- kissing mode (Gearfall): the gun puckers ----------
// The lips bud is stowed folded back along the bore (kiss_lips.mjs, fold 'back') inside the solid breech sleeve, on
// `gun`, so it recoils, elevates and slews with the gun and never shows. pucker flips the left muzzle door up, shoots
// the bud down the barrel (inside its walls) and out of the muzzle brake, and spreads it into ~1 m wide lips in front
// of the muzzle: the turret aims the kiss (swing), the cradle raises it (lift) and the recoil slide lunges it (reach).
// They float (cartoon).
const LIPS_AT = [0, A, 0.8], LIPS_S = 1.0;
const LIPS_OUT = [0, 0, MUZZLE_Z - 0.8 + 0.3];   // full pucker: lips centre on the bore axis, 0.3 m in front of the muzzle
bone('muzzle_tip', 'gun', [0, A, MUZZLE_Z], [0, A, MUZZLE_Z + 0.3]); K.fixed('muzzle_tip');   // the whack / grab point for the game
kissLips(K, { parent: 'gun', at: LIPS_AT, s: LIPS_S, fold: 'back' });
for (const b of ['breech_*', 'barrel.*', 'collar_*', 'latch_*', 'muzzle_door*', 'tube_*', 'spreader_*', 'keel', 'rail_base_*']) K.allow('lips_*', b, 'the lips stow in the breech and shoot down inside the barrel to the muzzle');
kissClips(K, { door: { bone: 'muzzle_door.L', open: DOOR_OPEN }, UP: 0, rise: [0, 0, MUZZLE_Z - 0.8 + 0.56], out: LIPS_OUT, peck: [0, 0, 0.3], disable: ['gun_aim'], extra: {
  // swoon: the tank rocks on its suspension (tracks stay planted), the gun nods and the lips with it, the turret drifts,
  // the radar mast flops up and down and the array spins dizzy
  swoon: { keys: {
    chassis_pitch: [[0, 0], [0.25, -0.9], [0.55, 0.8], [0.85, -0.5], [1.15, 0.25], [1.5, 0]],
    hull: [[0, 0], [0.3, 1.0], [0.6, -0.8], [0.9, 0.5], [1.2, -0.25], [1.5, 0]],
    chassis_heave: [[0, 0], [0.3, -0.03], [0.7, -0.015], [1.1, -0.01], [1.5, 0]],
    turret: [[0, 0], [0.35, 9], [0.7, -6], [1.05, 4], [1.5, 0]],
    cradle: [[0, 0], [0.25, -3], [0.5, 8], [0.75, -3], [1.0, 5], [1.25, -1], [1.5, 0]],
    mast: [[0, 0], [0.35, 40], [0.7, 8], [1.0, 28], [1.5, 0]],
    radar: [[0, 0], [1.5, 360]] } },
  // victory: the turret wiggles, the gun pumps up and down and fires blanks, the radar pops up and spins, the tank bounces
  victory: { keys: {
    turret: [[0, 0], [0.3, 0], [0.55, 18], [0.85, -18], [1.15, 18], [1.45, -18], [1.75, 0], [2, 0]],
    cradle: [[0, 0], [0.35, 22], [0.6, 6], [0.85, 26], [1.1, 6], [1.35, 22], [1.7, 0], [2, 0]],
    gun: [[0, 0], [0.4, 0], [0.48, -0.25], [0.7, 0], [0.9, 0], [0.98, -0.25], [1.2, 0], [2, 0]],
    mast: [[0, 0], [0.2, 0], [0.7, 90], [1.5, 90], [1.95, 0], [2, 0]],
    radar: [[0, 0], [0.7, 0], [1.5, 720], [2, 720]],
    chassis_heave: [[0, 0], [0.45, 0], [0.55, -0.05], [0.7, 0.04], [0.85, 0], [1.0, -0.05], [1.15, 0.04], [1.3, 0], [2, 0]],
    chassis_pitch: [[0, 0], [0.48, 0], [0.56, -1.2], [0.8, 0.5], [0.98, -1.2], [1.25, 0.5], [1.6, 0], [2, 0]] } },
} });

// ---------- mechanical audit (check): parts meant to nest, and what must hold ----------
// (was scifi_tank.nested.mjs + the verify script's contact graph, overlap scan and clip joins)
const NESTED = [
  ['turret_ring', 'hull_race', 28500, 'turret ring seated in its race in the deck'], ['turret_ring', 'hull_upper', 28500, 'turret ring seated in its race in the deck'],
  ...['trunnion_block.*', 'trunnion_cap.*', 'turret_body', 'well_liner.*'].map((b) => ['trunnion.*', b, 2000, 'trunnion pin in its bearing']),
  ['idler_pin.*', 'idler.*_wi', 1350, 'idler spindle in the wheel hub'], ['arm_*_pin', 'hull_tub', 400, 'road-arm torsion pin in the hull'],
  ['arm_*_axle', 'wheel_*_dish_i', 380, 'road-arm axle in the wheel hub'], ['roller_*_stub', 'roller_*_wi', 50, 'return-roller stub axle in its hub'],
  ['arm_*_body', 'damper_*_rod.*', 20, 'damper rod eye in the road arm'], ['breech_yoke', 'recoil_rod.*', 160, 'recoil rod eye in the breech yoke'],
  ['buffer_lug.*', 'recoil_cyl.*', 100, 'buffer cylinder eye in its lug'], ['ram_pin.*', 'elev_ram_rod.*', 105, 'clevis pin through the ram rod eye'],
  ['elev_pin.*', 'elev_ram_cyl.*', 135, 'clevis pin through the ram cylinder eye'], ['mast_ram_arm', 'mast_ram_rod', 65, 'mast ram rod eye in its arm'],
  ['mast_ram_base', 'mast_ram_cyl', 22, 'mast ram cylinder eye in its base'],
];
for (const [a, b, max, why] of NESTED) K.allow(a, b, why, max);
K.audit({
  root: ['hull*'], free: ['lips_*'],
  chains: [['idle', 'split'], ['split', 'aa_track'], ['aa_track', 'aa_fire'], ['aa_fire', 'merge'], ['merge', 'idle'], ['idle', 'fire_main'], ['fire_main', 'idle'], ['idle', 'drive'], ['drive', 'idle'], ...KISS_CHAINS],
  // drive runs the road wheels through dips in the ground (a taut track cannot follow a raised wheel), so the bottom
  // run goes below y = 0 where the ground is lower: the pads and links are left out of the ground test
  ground: { y: 0, tol: 0.01, skip: ['track_*'] },
});
const doc = K.write();
console.log(`ops ${ops.length}, solids ${ops.filter((o) => o.op === 'add_solid').length - ops.filter((o) => o.op === 'boolean').length} net, idler z ${IDLER_Z.toFixed(4)}, loop ${LOOP.path.length.toFixed(4)}, R_WHEEL ${R_WHEEL.toFixed(4)}, R_ROLLER ${R_ROLLER.toFixed(4)}`);
