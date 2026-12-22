// kit_dropship: a four-fan tilt-rotor dropship built from the kit (second round of kit units, refined).
// Parts used: loftHull, platePanels, tiltNacelle (x4), gearLeg (x4, bays + doors that follow the legs), hatch (rear ramp),
// glassPane, antenna, grabRail, lightBar, lamp, chevrons, louvres.
// Run: node scifi/kit_dropship.gen.mjs -> models/kit_dropship.rig.json. Units metres, +Y up, faces +Z, left is +X.
import { createDoc, FACTION, SIDES, add, sub, scale, tiltNacelle, gearLeg, hatch, glassPane, lamp, chevrons, louvres, stage, r5, loftHull, platePanels, antenna, grabRail, lightBar } from '../kit/index.mjs';

const F = { x: 1.15, y0: 0.85, y1: 2.75, z0: -4.4, z1: 3.3, nose: 4.6 };
const ALT = 5;

const K = createDoc('kit_dropship', { prefix: 'ds_', order: 'kind', maxTris: 250000 });
const { bone, hull, box } = K;
K.materials(FACTION.materials);

bone('root', null, [0, 0, 0], [0, 0.3, 0]);
bone('body', 'root', [0, 1.8, 0], [0, 1.8, 0.5]);
const { y0, z0 } = F;
// ---------- fuselage: lofted through sections (the +X half, top centre round to the keel), chined, tapering to the nose ----------
const HULL = loftHull(K, 'hull_main', 'body', [
  { z: -4.4, pts: [[0, 2.62], [0.95, 2.55], [1.08, 2.2], [1.08, 1.05], [0.92, 0.86], [0, 0.86]] },
  { z: -3.2, pts: [[0, 2.78], [1.0, 2.7], [1.15, 2.3], [1.15, 1.0], [0.95, 0.85], [0, 0.85]] },
  { z: 1.6, pts: [[0, 2.82], [1.02, 2.74], [1.17, 2.32], [1.17, 1.0], [0.97, 0.85], [0, 0.85]] },
  { z: 3.3, pts: [[0, 2.76], [0.98, 2.66], [1.12, 2.25], [1.12, 1.1], [0.9, 0.9], [0, 0.9]] },
  { z: 4.3, pts: [[0, 2.35], [0.62, 2.28], [0.8, 1.95], [0.8, 1.35], [0.6, 1.15], [0, 1.12]] },
  { z: 4.78, pts: [[0, 1.95], [0.32, 1.9], [0.4, 1.72], [0.4, 1.5], [0.3, 1.4], [0, 1.38]] },
], 'armour', { mirror: true });
// edges round the outline (j): 0 roof +X, 1 upper chine +X, 2 side +X, 3 lower chine +X, 4 belly +X, 5 belly -X, 6 lower chine -X, 7 side -X, 8 upper chine -X, 9 roof -X
const facet = (i, j) => [HULL.quad(i, j), HULL.normalOut(i, j)];
// windscreen: both roof facets of the nose segment, framed by the hull between them; canopy side windows on the upper chines
for (const j of [0, 9]) { const [q, n] = facet(3, j); glassPane(K, `hull_windscreen${j}`, 'body', [0.08, 0.82].flatMap((u) => [0.12, 0.9].map((v) => K.facetPoint(q, u, v))).sort(() => 0).filter((_, k) => k !== -1).slice(0, 4).map((p, k, a) => a[[0, 2, 3, 1][k]]), n, { inset: 0.003 }); }
for (const j of [1, 8]) { const [q, n] = facet(3, j); glassPane(K, `hull_sidescreen${j}`, 'body', [[0.1, 0.15], [0.62, 0.15], [0.62, 0.85], [0.1, 0.85]].map(([u, v]) => K.facetPoint(q, u, v)), n, { inset: 0.003 }); }
// plating with seams: flanks, upper chines, roof of the cabin section, and the tail cone
for (const j of [2, 7]) { const [q, n] = facet(2, j); platePanels(K, `hull_flank${j}`, 'body', q, n, { nu: 5, nv: 2, bolts: true, skip: j === 7 ? ['3,0', '3,1'] : [] }); }
for (const j of [0, 9]) { const [q, n] = facet(2, j); platePanels(K, `hull_top${j}`, 'body', q, n, { nu: 5, nv: 1, h: 0.01 }); }
for (const j of [1, 8]) { const [q, n] = facet(2, j); platePanels(K, `hull_chine${j}`, 'body', q, n, { nu: 6, nv: 1, h: 0.012, m: 'graphite', margin: 0.04, gap: 0.03 }); } // a dark band along the upper chines
for (const j of [2, 7, 1, 8]) { const [q, n] = facet(1, j); platePanels(K, `hull_tail${j}`, 'body', q, n, { nu: 1, nv: j < 3 || j > 6 ? 2 : 1, h: 0.012 }); }
// crew door on the left flank (the skipped plates): a frame, a window, a grab rail and a step light
{
  const [q, n] = facet(2, 7), P = (u, v, d = 0) => add(K.facetPoint(q, u, v), scale(n, d));
  const fr = [[0.58, 0.1], [0.73, 0.1], [0.73, 0.9], [0.58, 0.9]];
  for (const [k, [a, b]] of [[0, [0, 1]], [1, [1, 2]], [2, [2, 3]], [3, [3, 0]]]) hull(`hull_door_frame${k}`, 'body', [fr[a], fr[b]].flatMap(([u, v]) => [P(u, v, -0.004), P(u, v, 0.022)]).flatMap((p) => [p, add(p, scale(sub(P(0.655, 0.5), p), 0.05))]), 'graphite');
  glassPane(K, 'hull_door_window', 'body', [[0.61, 0.62], [0.7, 0.62], [0.7, 0.82], [0.61, 0.82]].map(([u, v]) => K.facetPoint(q, u, v)), n, { inset: 0.004 });
  grabRail(K, 'hull_door_rail', 'body', P(0.755, 0.35), P(0.755, 0.7), n);
  lamp(K, 'hull_door_light', 'body', P(0.655, 0.05), n, { r: 0.03, depth: 0.02 });
}
// dorsal spine with intakes, antennas, beacon
hull('hull_spine', 'body', [[-0.3, 2.78, -3.0], [0.3, 2.78, -3.0], [-0.3, 2.8, 2.4], [0.3, 2.8, 2.4], [-0.22, 2.98, -2.6], [0.22, 2.98, -2.6], [-0.22, 2.98, 1.6], [0.22, 2.98, 1.6]], 'armour');
louvres(K, 'hull_intake', 'body', [0, 2.981, -0.6], [0, 1, 0], [0, 0, 1], [1.6, 0.34], { count: 10 });
antenna(K, 'hull_ant_a', 'body', [0.1, 2.98, 1.2], { h: 0.8 }); antenna(K, 'hull_ant_b', 'body', [-0.1, 2.98, -2.2], { h: 0.55 });
lamp(K, 'hull_beacon', 'body', [0, 2.98, 0.4], [0, 1, 0], { r: 0.05, depth: 0.05 });
for (const [s, sg] of SIDES) {
  // stub wings (tapered, raked tips), tail plane, fins seated on the tail cone
  hull(`wing.${s}`, 'body', [[sg * 1.0, 2.26, -0.05], [sg * 1.0, 2.26, 1.35], [sg * 1.0, 2.48, 0.05], [sg * 1.0, 2.48, 1.2], [sg * 3.3, 2.33, 0.3], [sg * 3.3, 2.33, 1.05], [sg * 3.3, 2.43, 0.35], [sg * 3.3, 2.43, 1.0]], 'armour');
  hull(`wing_edge.${s}`, 'body', [[sg * 1.1, 2.33, 1.3], [sg * 1.1, 2.41, 1.3], [sg * 3.28, 2.36, 1.04], [sg * 3.28, 2.41, 1.04], [sg * 1.1, 2.33, 1.42], [sg * 3.28, 2.37, 1.1]], 'graphite');
  hull(`tailplane.${s}`, 'body', [[sg * 0.9, 2.6, -3.85], [sg * 0.9, 2.6, -3.0], [sg * 0.9, 2.72, -3.85], [sg * 0.9, 2.72, -3.1], [sg * 1.95, 2.66, -3.75], [sg * 1.95, 2.66, -3.2], [sg * 1.95, 2.74, -3.75], [sg * 1.95, 2.74, -3.25]], 'armour');
  hull(`fin.${s}`, 'body', [[sg * 0.82, 2.56, -4.05], [sg * 0.82, 2.66, -3.2], [sg * 0.98, 3.45, -4.15], [sg * 0.98, 3.45, -3.75], [sg * 0.74, 2.56, -4.05], [sg * 0.74, 2.66, -3.2], [sg * 0.9, 3.45, -4.15], [sg * 0.9, 3.45, -3.75]], 'graphite');
  lamp(K, `nav.${s}`, 'body', [sg * 3.05, 2.38, 1.074], [0, 0, 1], { r: 0.035, depth: 0.025 });
  lamp(K, `finlight.${s}`, 'body', [sg * 0.94, 3.44, -3.95], [0, 1, 0], { r: 0.025, depth: 0.02 });
  // hazard chevrons on the tail cone flanks, landing lights under the nose, a light bar on each flank
  { const [q, n] = facet(0, s === 'L' ? 2 : 7); chevrons(K, `hazard.${s}`, 'body', add(K.facetPoint(q, 0.6, 0.35), scale(n, 0.001)), n, [0, 0, 1], [0.8, 0.14], { count: 5 }); }
  lamp(K, `landing.${s}`, 'body', [sg * 0.45, 0.9 - 0.001, 3.1], [0, -1, 0], { r: 0.06 });
  { const [q, n] = facet(2, s === 'L' ? 2 : 7); lightBar(K, `hull_lights.${s}`, 'body', add(K.facetPoint(q, 0.94, 0.25), scale(n, 0)), n, [0, 1, 0], { n: 3, length: 0.42, r: 0.03 }); }
}

// fans: two on the wing tips, two on the tail plane
const fans = [];
for (const [s, sg] of SIDES) {
  fans.push(tiltNacelle(K, `fan_f.${s}`, 'body', [sg * 4.02, 2.38, 0.65], { inboard: [-sg, 0, 0], pylonRoot: [sg * 3.3, 2.38, 0.65], radius: 0.55, length: 1.4 }));
  fans.push(tiltNacelle(K, `fan_r.${s}`, 'body', [sg * 2.52, 2.7, -3.48], { inboard: [-sg, 0, 0], pylonRoot: [sg * 1.95, 2.7, -3.48], radius: 0.4, length: 1.1, blades: 6 }));
}

// gear: front legs fold forward, rear legs back, into bays cut from the hull; bay doors geared to the legs
const gear = [];
// both pairs fold aft, so each bay lies in the straight midsection (z -3.2..1.6); door hinges sit ON the lower-chine facet
const chineAt = (sg, z) => HULL.at(1, sg > 0 ? 3 : 6, (z + 3.2) / 4.8, sg > 0 ? 0.85 : 0.15);
for (const [s, sg] of SIDES) for (const [k, z] of [['f', 1.5], ['r', -1.9]]) {
  const dz = [z - 1.2, z + 0.1];
  gear.push(gearLeg(K, `gear_${k}.${s}`, 'body', { pivot: [sg * 0.62, 1.35, z], foot: [sg * 0.82, 0, z], side: [sg, 0, 0], axis: 'x', retract: 85, wheelR: 0.3, wheelW: 0.18,
    bay: { part: 'hull_main', margin: 0.05, floor: y0 }, door: { a: chineAt(sg, dz[0]), b: chineAt(sg, dz[1]), toward: [-sg, 0, 0], opens: HULL.normalOut(1, sg > 0 ? 3 : 6), size: [dz[1] - dz[0], 0.22, 0.035], deg: 95 } }));
}

// rear ramp: hinged at the bottom of the tail, lies up the rear face when shut
const ramp = hatch(K, 'ramp', 'body', [-0.85, y0 + 0.02, z0], [0.85, y0 + 0.02, z0], { size: [1.7, 1.6, 0.08], opens: [0, 0, -1], toward: [0, 1, 0], restOn: 0, knuckles: 3 });

// ---------- clips (fans turn whole revolutions in every clip, so every seam and loop closes) ----------
const spin = (T, turns) => Object.fromEntries(fans.map((f) => [f.fan, [[0, 0], [T, 360 * turns]]]));
const tilt = (v0, v1, t0, t1, T) => Object.fromEntries(fans.map((f) => [f.bone, stage(t0, t1, v0 ? f.hover : 0, v1 ? f.hover : 0, T)]));
const hold = (T, v) => Object.fromEntries(fans.map((f) => [f.bone, [[0, v ? f.hover : 0], [T, v ? f.hover : 0]]]));
const gearTo = (T, t0, t1, up0, up1) => Object.assign({}, ...gear.map((g) => g.move(T, t0, t1, up0, up1)));
const at = (y) => [0, y, 0];
K.O('add_clip', { name: 'parked', duration: 3, keys: { ...spin(3, 1), ...hold(3, true), ...gearTo(3, 0, 3, false, false), [ramp.bone]: [[0, ramp.open], [3, ramp.open]] } });
K.O('add_clip', { name: 'close', duration: 2.4, loop: false, interp: 'ease', keys: { ...spin(2.4, 2), ...hold(2.4, true), ...gearTo(2.4, 0, 2.4, false, false), [ramp.bone]: stage(0.2, 2.2, ramp.open, 0, 2.4) } });
K.O('add_clip', { name: 'takeoff', duration: 6, loop: false, interp: 'smooth', root: [[0, at(0)], [1.2, at(0)], [5.4, at(ALT)], [6, at(ALT)]], keys: { ...spin(6, 10), ...hold(6, true), ...gearTo(6, 2.4, 4.8, false, true) } });
K.O('add_clip', { name: 'hover', duration: 2, interp: 'smooth', root: [[0, at(ALT)], [1, at(ALT + 0.06)], [2, at(ALT)]], keys: { ...spin(2, 5), ...hold(2, true), ...gearTo(2, 0, 2, true, true) } });
K.O('add_clip', { name: 'to_cruise', duration: 5, loop: false, interp: 'ease', root: [[0, at(ALT)], [5, at(ALT)]], keys: { ...spin(5, 14), ...tilt(true, false, 0.8, 4.2, 5), ...gearTo(5, 0, 5, true, true) } });
K.O('add_clip', { name: 'cruise', duration: 2, root: [[0, at(ALT)], [2, at(ALT)]], keys: { ...spin(2, 6), ...hold(2, false), ...gearTo(2, 0, 2, true, true) } });
K.O('add_clip', { name: 'to_hover', duration: 5, loop: false, interp: 'ease', root: [[0, at(ALT)], [5, at(ALT)]], keys: { ...spin(5, 14), ...tilt(false, true, 0.8, 4.2, 5), ...gearTo(5, 0, 5, true, true) } });
K.O('add_clip', { name: 'land', duration: 6, loop: false, interp: 'smooth', root: [[0, at(ALT)], [0.6, at(ALT)], [5.0, at(0)], [6, at(0)]], keys: { ...spin(6, 8), ...hold(6, true), ...gearTo(6, 0.8, 3.4, true, false) } });
K.O('add_clip', { name: 'open', duration: 2.4, loop: false, interp: 'ease', keys: { ...spin(2.4, 1), ...hold(2.4, true), ...gearTo(2.4, 0, 2.4, false, false), [ramp.bone]: stage(0.2, 2.2, 0, ramp.open, 2.4) } });

K.audit({
  root: ['hull_main'],
  chains: [['parked', 'close'], ['close', 'takeoff'], ['takeoff', 'hover'], ['hover', 'to_cruise'], ['to_cruise', 'cruise'], ['cruise', 'to_hover'], ['to_hover', 'hover'], ['hover', 'land'], ['land', 'open'], ['open', 'parked']],
  contacts: [...['parked', 'close', 'open'].flatMap((c) => gear.map((g) => ({ name: `${g.wheel} in ${c}`, ...g.contact, clip: c }))),
    ...gear.map((g) => ({ name: `${g.wheel} after landing`, ...g.contact, clip: 'land', from: 5.0 })),
    { name: 'ramp lip on the ground', bone: ramp.bone, at: r5([0, y0 + 0.02 + 1.6, z0 - 0.05]), clip: 'parked', slide: false, height: 0.06 }],
});
// RF_KIT_NO_WRITE=1: build the doc without writing it (tools/test.mjs imports the generators)
export const doc = process.env.RF_KIT_NO_WRITE ? K.doc() : K.write();
console.log(`ops ${doc.ops.length}, solids ${doc.ops.filter((o) => o.op === 'add_solid').length - doc.ops.filter((o) => o.op === 'boolean').length} net; fans hover ${fans.map((f) => f.hover).join(',')}`);
