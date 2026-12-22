// Tracked running gear for one side of a vehicle: drive sprocket, idler on a tensioner slide, road wheels on trailing
// arms (IK-held to the ground), return rollers, and individual track links circulating on add_track. Extracted from
// the sci-fi tank (scifi/scifi_tank.gen.mjs) and made parametric: every size follows the link pitch and track width.
//
//   const T = trackUnit(K, { side: 'L', frame: 'hull', x: 1.15, hullX: 0.82, links: 70, pitch: 0.16, width: 0.5,
//     wheels: [1.7, 1.0, 0.3, -0.4, -1.1, -1.8], rollers: { z: [-1.2, 0.4], top: 0.86 },
//     sprocket: { y: 0.66, z: -2.6 }, idler: { y: 0.6, z: [2.2, 3.0] } });
//   clip keys: T.driveKeys(4) turns the sprocket one full circulation in 4 s (the loop closes: every wheel, roller and
//   the idler make whole turns, because links is a multiple of teeth and the radii come from whole turns).
//
// Rules it enforces (it throws, with the numbers, when a layout breaks them): links a multiple of teeth; the idler
// range holds a loop of exactly links x pitch; the arms and idler carrier fit between the hull side and the wheels.
import { trackPath, trackLinks } from '../core/rig.js';
import { r5 } from './mech.mjs';

const TAU = Math.PI * 2;

export function trackUnit(K, o) {
  const { side, frame = 'hull', x: TX, hullX, links: LINKS, pitch: PITCH = 0.19, width: W = 0.6, wheels, rollers = { z: [] }, sprocket, idler,
    teeth: TEETH = 10, kWheel = 8, kRoller = 20, sag = 0.012, arms = {}, hullPart = 'hull*', prefix = '' } = o;
  const sg = side === 'L' ? 1 : -1, sd = `.${side}`, P = (n) => `${prefix}${n}${sd}`;
  if (LINKS % TEETH) throw new Error(`trackUnit: links (${LINKS}) must be a multiple of teeth (${TEETH}) so the sprocket makes whole turns and the drive loop closes`);
  const k = PITCH / 0.19, G = W / 0.6;                             // in-plane scale (pitch) and lateral scale (width), from the tank
  const PIN_H = o.padH ?? 0.055 * k, LINK_IN = o.linkIn ?? 0.035 * k, HORN = o.horn ?? 0.115 * k, RIM_CLEAR = 0.015 * k, ROLLER_CLEAR = 0.016 * k;
  const LEN = LINKS * PITCH;
  const R_WHEEL = LEN / (TAU * kWheel), R_ROLLER = LEN / (TAU * kRoller), R_SPROCKET = (TEETH * PITCH) / TAU;
  const WHEEL_Y = PIN_H + LINK_IN + RIM_CLEAR + R_WHEEL, ROLLER_PATH = R_ROLLER + LINK_IN + ROLLER_CLEAR;
  const WHEEL_GAP = 0.05 * G, WHEEL_W = 0.19 * G, TOOTH_IN = 0.235 * G, TOOTH_OUT = 0.285 * G;
  const ARM_X = arms.x ?? hullX + 0.065, ARM_DZ = arms.dz ?? 0.4 * (R_WHEEL / 0.3024), ARM_DY = arms.dy ?? 0.3 * (R_WHEEL / 0.3024), wa = 0.055 * G;
  const X = (dx) => sg * (TX + dx);
  if (TX - WHEEL_GAP - WHEEL_W - (ARM_X + wa) < 0.008) throw new Error(`trackUnit: no room for the road arms between the hull side (${hullX}) and the inner wheel face (${(TX - WHEEL_GAP - WHEEL_W).toFixed(3)}): move the track out (x) or the hull in`);
  const wheelZ = [...wheels].sort((a, b) => b - a), rollerZ = [...rollers.z].sort((a, b) => a - b); // bottom run front -> rear; top run rear -> front
  // Return rollers carry the top run. By default each sits on the line from the sprocket's top to the idler's top,
  // crowned by about a centimetre, so the belt rests on every one: a roller left below a long span is bridged by the
  // path solver and the span's sag then droops straight through it (found on the hauler: 13 cm into roller 1).
  const crown = rollers.crown ?? 0.012 * k;
  const rollerYs = (iz) => rollerZ.map((z, i) => {
    if (typeof rollers.top === 'number') return rollers.top - ROLLER_PATH;
    if (Array.isArray(rollers.top)) return rollers.top[i] - ROLLER_PATH;
    const f = (z - sprocket.z) / (iz - sprocket.z), top = sprocket.y + R_SPROCKET + f * (idler.y - sprocket.y) + crown;
    return top - ROLLER_PATH;
  });

  // the idler sits where the loop is exactly LINKS x PITCH long
  const loopAt = (iz) => {
    const RY = rollerYs(iz);
    const C = [[sprocket.y, sprocket.z], ...rollerZ.map((z, i) => [RY[i], z]), [idler.y, iz], ...wheelZ.map((z) => [WHEEL_Y, z])];
    const R = [R_SPROCKET, ...rollerZ.map(() => ROLLER_PATH), R_SPROCKET, ...wheelZ.map(() => WHEEL_Y - PIN_H)];
    return trackPath(C, R, { sag, down: [-1, 0] });
  };
  let [lo, hi] = idler.z;
  if ((loopAt(lo).length - LEN) * (loopAt(hi).length - LEN) > 0) throw new Error(`trackUnit: no idler position in z ${lo}..${hi} gives a ${LEN.toFixed(3)} m loop (lengths ${loopAt(lo).length.toFixed(3)}..${loopAt(hi).length.toFixed(3)}): widen idler.z or change links`);
  const up = loopAt(hi).length > loopAt(lo).length;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if ((loopAt(m).length > LEN) === up) hi = m; else lo = m; }
  const IZ = (lo + hi) / 2, PATH = loopAt(IZ), BIND = trackLinks(PATH, LINKS, 0, 0), ROLLER_YS = rollerYs(IZ);
  // the belt must ride over every roller, never through one (sampled along the top run)
  for (let s = 0; s < PATH.length; s += PITCH / 4) {
    const [y, z] = PATH.at(s);
    rollerZ.forEach((rz, i) => { const d = Math.hypot(y - ROLLER_YS[i], z - rz); if (d < ROLLER_PATH - 0.004) throw new Error(`trackUnit: the belt passes ${((ROLLER_PATH - d) * 1000).toFixed(0)} mm inside return roller ${i + 1} (at z ${rz}): raise it (rollers.top) or leave rollers.top unset so they sit on the sprocket-idler line`); });
  }

  const names = { sprocket: P('sprocket'), idler: P('idler'), slide: P('idler_slide'), wheels: [], arms: [], rollers: [], links: [], targets: [], track: P('track') };
  const { O, bone, hinge, slide, box, cyl, rev, hull, cut, join, plateX, allow } = K;
  const lighten = (target, b, x, y, z, rad, r, n, depth) => { O('add_solid', { name: `${target}__h`, kind: 'cylinder', from: r5([x - depth / 2, y + rad, z]), to: r5([x + depth / 2, y + rad, z]), radius: r, segments: 10, pattern: { count: n, axis: 'x', center: r5([x, y, z]) }, bone: b, ...K.M('graphite') }); cut(target, `${target}__h`); };
  const sw = R_WHEEL / 0.3024; // road wheel profile scale

  // ---- road wheels on trailing arms ----
  wheelZ.forEach((z, i0) => {
    const i = i0 + 1, arm = P(`arm_${i}`), wh = P(`wheel_${i}`), pivot = [sg * ARM_X, WHEEL_Y + ARM_DY, z + ARM_DZ];
    names.wheels.push(wh); names.arms.push(arm);
    bone(arm, frame, pivot, [sg * ARM_X, WHEEL_Y, z]); hinge(arm, 'x', arms.min ?? -26, arms.max ?? 13);
    bone(wh, arm, [X(0), WHEEL_Y, z], [X(0.12), WHEEL_Y, z]); hinge(wh, 'x');
    if (arms.ik !== false) {
      const tg = P(`wheel_target_${i}`); names.targets.push(tg);
      O('add_control', { name: tg, at: r5([X(0), WHEEL_Y, z]) });
      O('add_ik', { name: P(`susp_${i}`), chain: [arm], target: tg, tip: r5([X(0), WHEEL_Y, z]), axes: 'y' });
    }
    hull(`${arm}_body`, arm, [-1, 1].flatMap((s) => [[sg * ARM_X + s * wa, pivot[1] + 0.085 * sw, pivot[2] + 0.03 * sw], [sg * ARM_X + s * wa, pivot[1] - 0.085 * sw, pivot[2] - 0.03 * sw], [sg * ARM_X + s * wa, WHEEL_Y + 0.07 * sw, z + 0.03 * sw], [sg * ARM_X + s * wa, WHEEL_Y - 0.07 * sw, z - 0.03 * sw]]), 'gunmetal');
    cyl(`${arm}_pin`, arm, [sg * hullX * 0.98, pivot[1], pivot[2]], [sg * (ARM_X + wa + 0.01), pivot[1], pivot[2]], 0.075 * sw, 'graphite');
    cyl(`${arm}_axle`, arm, [sg * (ARM_X - wa), WHEEL_Y, z], [X(-WHEEL_GAP - WHEEL_W + 0.015 * G), WHEEL_Y, z], 0.062 * sw, 'steel');
    allow(`${arm}_pin`, hullPart, 'road-arm torsion pin in the hull side');
    for (const [w, s] of [['i', -1], ['o', 1]]) {
      const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + WHEEL_W)), h = (v) => v * G, r = (v) => v * sw;
      rev(`${wh}_dish_${w}`, wh, [x0, WHEEL_Y, z], [x1, WHEEL_Y, z], [[0, h(0.03)], [r(0.1), h(0.03)], [r(0.17), h(0.012)], [R_WHEEL - r(0.046), h(0.008)], [R_WHEEL - r(0.041), h(0.182)], [r(0.17), h(0.178)], [r(0.115), h(0.14)], [r(0.07), h(0.205)], [0, h(0.205)]], 'gunmetal', { segments: 26 });
      rev(`${wh}_tyre_${w}`, wh, [x0, WHEEL_Y, z], [x1, WHEEL_Y, z], [[R_WHEEL - r(0.05), 0], [R_WHEEL - r(0.006), 0], [R_WHEEL, h(0.008)], [R_WHEEL, h(0.182)], [R_WHEEL - r(0.006), h(0.19)], [R_WHEEL - r(0.05), h(0.19)]], 'rubber', { segments: 30 });
    }
    cyl(`${wh}_axle`, wh, [X(-WHEEL_GAP - 0.03 * G), WHEEL_Y, z], [X(WHEEL_GAP + 0.03 * G), WHEEL_Y, z], 0.12 * sw, 'graphite');
    // bolts seated on the outer dish's sloped face (its height at bolt radius 0.13 is about 0.15 of the width)
    O('add_solid', { name: `${wh}_bolts`, kind: 'cylinder', from: r5([X(WHEEL_GAP + 0.144 * G), WHEEL_Y + 0.13 * sw, z]), to: r5([X(WHEEL_GAP + 0.168 * G), WHEEL_Y + 0.13 * sw, z]), radius: 0.018 * sw, segments: 6, pattern: { count: 8, axis: 'x', center: r5([X(0), WHEEL_Y, z]) }, bone: wh, ...K.M('steel') });
    allow(`${arm}_axle`, `${wh}_dish_i`, 'road-arm axle in the wheel hub');
  });

  // ---- return rollers on stub axles from the hull ----
  rollerZ.forEach((z, i0) => {
    const r = P(`roller_${i0 + 1}`), y = ROLLER_YS[i0]; names.rollers.push(r);
    bone(r, frame, [X(0), y, z], [X(0.1), y, z]); hinge(r, 'x');
    for (const s of [-1, 1]) {
      const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + 0.15 * G)), q = R_ROLLER / 0.121;
      rev(`${r}_w${s > 0 ? 'o' : 'i'}`, r, [x0, y, z], [x1, y, z], [[0, 0], [R_ROLLER - 0.008 * q, 0], [R_ROLLER, 0.01 * G], [R_ROLLER, 0.14 * G], [R_ROLLER - 0.008 * q, 0.15 * G], [0.05 * q, 0.15 * G], [0.05 * q, 0.17 * G], [0, 0.17 * G]], 'gunmetal', { segments: 20 });
    }
    cyl(`${r}_axle`, r, [X(-WHEEL_GAP - 0.01 * G), y, z], [X(WHEEL_GAP + 0.01 * G), y, z], 0.028 * (R_ROLLER / 0.121), 'steel', { segments: 10 });
    cyl(`${r}_stub`, frame, [sg * hullX * 0.97, y, z], [X(-WHEEL_GAP - 0.16 * G), y, z], 0.04 * (R_ROLLER / 0.121), 'graphite', { segments: 10 });
    allow(`${r}_stub`, `${r}_wi`, 'return-roller stub axle in its hub');
  });

  // ---- drive sprocket: two toothed rings on a hub, final drive from the hull ----
  const toothPhase = (() => {
    const ap = R_SPROCKET * Math.cos(Math.PI / TEETH);
    const on = BIND.map((l) => ({ d: Math.hypot(l.c[0] - sprocket.y, l.c[1] - sprocket.z), a: Math.atan2(l.c[1] - sprocket.z, l.c[0] - sprocket.y) })).sort((p, q) => Math.abs(p.d - ap) - Math.abs(q.d - ap));
    return on[0].a;
  })();
  const ss = R_SPROCKET / 0.3024, rt = 0.238 * ss, tip = R_SPROCKET * Math.cos(Math.PI / TEETH) + 0.006 * k;
  const outline = [];
  for (let i = 0; i < TEETH; i++) {
    const a = toothPhase + (i * TAU) / TEETH, wb = Math.asin(0.027 * k / rt), wt = Math.asin(0.014 * k / tip), hp = Math.PI / TEETH;
    const pt = (r, t) => [r * Math.sin(a + t), r * Math.cos(a + t)];
    outline.push(pt(rt, -hp), pt(rt, -wb), pt(tip, -wt), pt(tip, wt), pt(rt, wb));
  }
  const Sp = names.sprocket, sy = sprocket.y, sz = sprocket.z;
  bone(Sp, frame, [X(0), sy, sz], [X(0.14), sy, sz]); hinge(Sp, 'x');
  for (const [t, s] of [['i', -1], ['o', 1]]) {
    plateX(`${Sp}_ring_${t}`, Sp, X(s * (TOOTH_IN + TOOTH_OUT) / 2), sy, sz, outline, TOOTH_OUT - TOOTH_IN, 'gunmetal');
    lighten(`${Sp}_ring_${t}`, Sp, X(s * (TOOTH_IN + TOOTH_OUT) / 2), sy, sz, 0.17 * ss, 0.045 * ss, 6, TOOTH_OUT - TOOTH_IN + 0.02);
  }
  rev(`${Sp}_hub`, Sp, [X(-TOOTH_IN - 0.005), sy, sz], [X(TOOTH_IN + 0.005), sy, sz], [[0, 0], [0.13 * ss, 0], [0.13 * ss, 2 * TOOTH_IN + 0.01], [0, 2 * TOOTH_IN + 0.01]], 'graphite', { segments: 18 });
  rev(`${Sp}_cap`, Sp, [X(TOOTH_OUT), sy, sz], [X(TOOTH_OUT + 0.06 * G), sy, sz], [[0, 0], [0.15 * ss, 0], [0.12 * ss, 0.05 * G], [0.05 * ss, 0.06 * G], [0, 0.06 * G]], 'steel', { segments: 18 });
  const fdLen = Math.abs(X(-TOOTH_OUT - 0.003) - sg * hullX);
  rev(P('final_drive'), frame, [sg * hullX, sy, sz], [X(-TOOTH_OUT - 0.003), sy, sz], [[0, 0], [0.225 * ss, 0], [0.225 * ss, 0.05 * G], [0.18 * ss, 0.07 * G], [0.19 * ss, fdLen], [0, fdLen]], 'graphite', { segments: 22 });

  // ---- idler on a carrier sliding in guides: add_track moves it to hold the loop's length ----
  const Id = names.idler, Ts = names.slide, iy = idler.y;
  bone(Ts, frame, [X(0), iy, IZ], [X(0), iy, IZ + 0.2]); slide(Ts, 'z', -0.06 * k, 0.06 * k);
  bone(Id, Ts, [X(0), iy, IZ], [X(0.14), iy, IZ]); hinge(Id, 'x');
  const RI = R_SPROCKET * Math.cos(Math.PI / TEETH) - LINK_IN - 0.012 * k, qi = RI / 0.2406;
  for (const [t, s] of [['i', -1], ['o', 1]]) {
    const x0 = X(s * WHEEL_GAP), x1 = X(s * (WHEEL_GAP + 0.18 * G));
    rev(`${Id}_w${t}`, Id, [x0, iy, IZ], [x1, iy, IZ], [[0, 0.025 * G], [0.09 * qi, 0.025 * G], [0.16 * qi, 0.012 * G], [RI - 0.012 * qi, 0], [RI, 0.012 * G], [RI, 0.17 * G], [RI - 0.012 * qi, 0.18 * G], [0.16 * qi, 0.17 * G], [0.1 * qi, 0.135 * G], [0.07 * qi, 0.2 * G], [0, 0.2 * G]], 'gunmetal', { segments: 28 });
    lighten(`${Id}_w${t}`, Id, (x0 + x1) / 2, iy, IZ, 0.155 * qi, 0.036 * qi, 6, 0.26 * G);
  }
  cyl(`${Id}_axle`, Id, [X(-WHEEL_GAP - 0.03 * G), iy, IZ], [X(WHEEL_GAP + 0.03 * G), iy, IZ], 0.09 * qi, 'graphite');
  const cw = TX - WHEEL_GAP - 0.18 * G - hullX - 0.025;           // carrier from 1 cm inside the hull side to near the inner idler wheel
  if (cw < 0.04) throw new Error(`trackUnit: no room for the idler carrier between the hull side and the idler (${cw.toFixed(3)} m)`);
  box(P('idler_carrier'), Ts, [sg * (hullX - 0.01 + cw / 2), iy, IZ], [cw, 0.14 * k, 0.18 * k], 'gunmetal', { chamfer: 0.01 });
  cyl(P('idler_pin'), Ts, [sg * (hullX + cw * 0.3), iy, IZ], [X(-WHEEL_GAP - 0.03 * G), iy, IZ], 0.05 * qi, 'steel', { segments: 12 });
  for (const [t, d] of [['u', 1], ['l', -1]]) box(P(`idler_guide_${t}`), frame, [sg * (hullX + 0.02), iy + d * (0.07 * k + 0.0185), IZ - 0.05 * k], [0.2, 0.035, 0.4 * k], 'graphite', { chamfer: 0.006 });
  allow(P('idler_pin'), `${Id}_wi`, 'idler spindle in the wheel hub');
  allow(P('idler_carrier'), hullPart, 'idler carrier sliding in the hull side');

  O('add_track', { name: names.track, frame, drive: Sp, links: LINKS, sag, tensioner: Ts, anchor: names.wheels, pulleys: [
    { bone: Sp, radius: r5(R_SPROCKET) },
    ...names.rollers.map((b) => ({ bone: b, radius: r5(ROLLER_PATH), spinRadius: r5(R_ROLLER) })),
    { bone: Id, radius: r5(R_SPROCKET) },
    ...names.wheels.map((b) => ({ bone: b, radius: r5(WHEEL_Y - PIN_H), spinRadius: r5(R_WHEEL) })),
  ] });

  // ---- links: rubber pad outside, steel carrier with two pin barrels and a guide horn inside ----
  const X0 = sg * TX;
  BIND.forEach((l, i) => {
    const name = P(`${'track'}_${String(i).padStart(3, '0')}`); names.links.push(name);
    const t = [Math.cos(l.a), Math.sin(l.a)], ou = [t[1], -t[0]], alpha = (Math.atan2(ou[1], ou[0]) * 180) / Math.PI;
    const c = [X0, l.c[0], l.c[1]], at = (s, n, dx = 0) => [X0 + dx, l.c[0] + t[0] * s + ou[0] * n, l.c[1] + t[1] * s + ou[1] * n];
    const ex = (nm, prof, depth, m) => O('add_solid', { name: nm, kind: 'extrude', center: r5(c), rotation: [r5(alpha), 90, 0], profile: r5(prof), depth: r5(depth), bone: name, ...K.M(m) });
    ex(`${name}_pad`, [[-0.083 * k, 0.012 * k], [0.083 * k, 0.012 * k], [0.083 * k, 0.042 * k], [0.05 * k, 0.042 * k], [0.036 * k, PIN_H], [-0.036 * k, PIN_H], [-0.05 * k, 0.042 * k], [-0.083 * k, 0.042 * k]], W, 'rubber');
    ex(`${name}_core`, [[-0.079 * k, -LINK_IN], [0.079 * k, -LINK_IN], [0.079 * k, 0.016 * k], [-0.079 * k, 0.016 * k]], 0.42 * G, 'gunmetal');
    ex(`${name}_horn`, [[-0.066 * k, -LINK_IN + 0.004 * k], [0.066 * k, -LINK_IN + 0.004 * k], [0.034 * k, -HORN], [-0.034 * k, -HORN]], 0.07 * G, 'gunmetal');
    join(`${name}_core`, `${name}_horn`);
    for (const [q, s] of [['a', 0.063 * k], ['b', -0.063 * k]]) {
      cyl(`${name}_pin${q}`, name, at(s, -0.002 * k, -W / 2 + 0.004), at(s, -0.002 * k, W / 2 - 0.004), 0.023 * k, 'gunmetal', { segments: 8 });
      join(`${name}_core`, `${name}_pin${q}`);
    }
  });

  const loopDeg = (LEN / R_SPROCKET) * (180 / Math.PI);
  return {
    ...names, wheelY: WHEEL_Y, idlerZ: IZ, length: PATH.length, radii: { wheel: R_WHEEL, roller: R_ROLLER, sprocket: R_SPROCKET }, loopDeg,
    // keys that drive the loop `circuits` times round in T seconds (a looping clip closes on itself)
    driveKeys: (T, circuits = 1) => ({ [names.sprocket]: [[0, 0], [T, r5(loopDeg * circuits)]] }),
  };
}
