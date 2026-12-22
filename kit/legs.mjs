// Walking machinery: an armoured mech leg (thigh, shin, foot on hinges, IK chain ready for gait_clip, knee ram),
// a glass canopy, a pan-and-tilt sensor head and a ribbed cargo container.
import { r5, add, sub, scale, norm, cross, dot, len, axisVec, perp, ring, lerp3 } from './mech.mjs';
import { ram, lamp, clevis } from './mech.mjs';

// mechLeg(K, name, parent, { hip, knee, ankle, toe }): points at bind (the toe on or near the ground). The knee may
// point forward or back: which way it bends is read from the points and the shin may only bend that way, so the IK
// never flips it. Makes bones <base>_thigh/_shin/_foot<side> (name 'leg_f.L' -> 'leg_f_thigh.L'), hinges about `axis`
// (default x), an IK chain named `name` with a world target `<name>_target` at the toe (orient 'bind': the foot stays
// level), armour, joint drums, a toed foot, and a knee ram sized to the knee's range (skipped, with a note in the
// returned object, when no single-stage ram covers it). gait_clip walks it with no more setup.
export function mechLeg(K, name, parent, { hip, knee, ankle, toe, axis = 'x', width = 0.2, thighMin = -60, thighMax = 60, kneeRange = 100, footMin = -50, footMax = 50, ram: withRam = true, m = 'armour', joint = 'gunmetal', toes = 3 } = {}) {
  const side = name.match(/\.[LR]$/)?.[0] || '', base = name.replace(/\.[LR]$/, ''), B = (p) => `${base}_${p}${side}`;
  const A = axisVec(axis), thigh = B('thigh'), shin = B('shin'), foot = B('foot');
  K.bone(thigh, parent, hip, knee); K.bone(shin, thigh, knee, ankle); K.bone(foot, shin, ankle, toe);
  // which way the knee bends: + about the axis if the shin turns + from the thigh's direction
  const s = Math.sign(dot(cross(sub(knee, hip), sub(ankle, knee)), A)) || 1;
  K.hinge(thigh, axis, thighMin, thighMax);
  K.hinge(shin, axis, s > 0 ? -12 : -kneeRange, s > 0 ? kneeRange : 12);
  K.hinge(foot, axis, footMin, footMax);
  K.O('add_ik', { name, chain: [thigh, shin, foot], orient: 'bind' });
  const w = width, half = scale(A, w / 2);
  // segment armour: a tapered hull round each bone, its far end inside the next drum
  const shell = (n, b, p0, p1, w0, w1, d0, d1) => {
    const D = norm(sub(p1, p0)), [u] = perp(D), V = norm(cross(D, A)).map((x) => x || u[0]);
    const pts = [];
    for (const [p, ww, dd] of [[p0, w0, d0], [p1, w1, d1]]) for (const a of [-1, 1]) for (const v of [-1, 1]) pts.push(add(p, add(scale(A, (a * ww) / 2), scale(V, (v * dd) / 2))));
    K.hull(n, b, pts, m, { radius: Math.min(w0, w1) * 0.08 });
  };
  const rK = w * 0.62, rH = w * 0.7, rA = w * 0.48;
  // hip drum on the body, knee drum on the thigh, ankle drum on the shin; each next segment's boss runs inside it
  K.cyl(`${B('hip')}_drum`, parent, sub(hip, scale(A, w * 0.62)), add(hip, scale(A, w * 0.62)), rH, joint, { segments: 20 });
  shell(`${thigh}_shell`, thigh, lerp3(hip, knee, 0.02), lerp3(hip, knee, 0.92), w * 0.95, w * 0.82, w * 1.15, w * 0.9);
  K.cyl(`${thigh}_knee`, thigh, sub(knee, scale(A, w * 0.55)), add(knee, scale(A, w * 0.55)), rK, joint, { segments: 18 });
  shell(`${shin}_shell`, shin, lerp3(knee, ankle, 0.05), lerp3(knee, ankle, 0.9), w * 0.7, w * 0.6, w * 0.95, w * 0.7);
  K.cyl(`${shin}_boss`, shin, sub(knee, scale(A, w * 0.3)), add(knee, scale(A, w * 0.3)), rK * 0.8, 'steel', { segments: 16 });
  K.cyl(`${shin}_ankle`, shin, sub(ankle, scale(A, w * 0.42)), add(ankle, scale(A, w * 0.42)), rA, joint, { segments: 16 });
  // a greave on the outside of the shin and a bolted plate on the thigh's outboard face (the knee ram's ear sits on it)
  {
    const Ds = norm(sub(ankle, knee)), outS = scale(norm(cross(A, Ds)), s), sOut = side === '.R' ? -1 : 1;
    const g = (f, d) => add(lerp3(knee, ankle, f), scale(outS, d));
    K.hull(`${shin}_greave`, shin, [0.14, 0.82].flatMap((f) => [-1, 1].flatMap((a) => [g(f, w * 0.43), g(f, w * 0.5 + 0.018)].map((p) => add(p, scale(A, a * w * (f < 0.5 ? 0.3 : 0.24)))))), m);
    const Dt = norm(sub(knee, hip)), V = norm(cross(A, Dt)), tp = (f, v, x) => add(add(lerp3(hip, knee, f), scale(V, v)), scale(A, sOut * x));
    K.hull(`${thigh}_plate`, thigh, [0.2, 0.78].flatMap((f) => [-1, 1].flatMap((v) => [tp(f, v * w * 0.42, w * 0.44), tp(f, v * w * 0.38, w * 0.475 + 0.016)])), joint);
    K.facetBolts(`${thigh}_plate_b`, thigh, [tp(0.25, -w * 0.32, w * 0.475 + 0.016), tp(0.73, -w * 0.32, w * 0.475 + 0.016), tp(0.73, w * 0.32, w * 0.475 + 0.016), tp(0.25, w * 0.32, w * 0.475 + 0.016)], scale(A, sOut), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  K.cyl(`${thigh}_boss`, thigh, sub(hip, scale(A, w * 0.4)), add(hip, scale(A, w * 0.4)), rH * 0.8, 'steel', { segments: 16 });
  K.allow(`${thigh}_*`, `${B('hip')}_drum`, 'thigh boss in the hip drum');
  K.allow(`${shin}_*`, `${thigh}_*`, 'shin boss in the knee drum');
  K.allow(`${foot}_*`, `${shin}_*`, 'foot boss in the ankle drum');
  // foot: a pad under the ankle running to the toe, toes splayed ahead of it, a boss in the ankle drum
  // the foot's forward is HORIZONTAL (ankle to toe slopes down; following it sank the toes 137 mm into the ground)
  const F = sub(toe, ankle), fh = [F[0], 0, F[2]], fwd = norm(sub(fh, scale(A, dot(fh, A)))), sole = Math.max(0, Math.min(ankle[1], toe[1]));
  const padH = Math.max(0.05, w * 0.35), padL = len(fh) * 0.95 + w * 0.6, padW = w * 1.25;
  const pc = [ankle[0] + fwd[0] * padL * 0.3, sole + padH / 2 + 0.002, ankle[2] + fwd[2] * padL * 0.3];
  K.cyl(`${foot}_boss`, foot, sub(ankle, scale(A, w * 0.25)), add(ankle, scale(A, w * 0.25)), rA * 0.8, 'steel', { segments: 14 });
  K.hull(`${foot}_strut`, foot, [...ring(ankle, A, rA * 0.55, 8), ...ring(add(pc, [0, padH * 0.3, 0]), [0, 1, 0], w * 0.3, 8)], joint);
  K.box(`${foot}_pad`, foot, pc, [padW, padH, padL * 0.85], 'rubber', { chamfer: padH * 0.25, rotation: [0, r5((Math.atan2(fwd[0], fwd[2]) * 180) / Math.PI), 0] });
  for (let i = 0; i < toes; i++) {
    const off = toes > 1 ? (i / (toes - 1) - 0.5) * padW * 0.8 : 0, root = add(add(pc, scale(fwd, padL * 0.35)), scale(A, off)), tip = add(add(root, scale(fwd, padL * 0.32)), scale(A, off * 0.25));
    K.hull(`${foot}_toe${i}`, foot, [...[-1, 1].flatMap((v) => [add(root, [0, -padH / 2 + 0.004, 0]), add(root, [0, padH / 2 * v * 0.9 + 0.004, 0])]).map((p) => add(p, scale(A, 0))), add(tip, [0, -padH / 2 + 0.006, 0]), add(tip, [0, -padH / 2 + 0.03, 0])].flatMap((p) => [add(p, scale(A, -w * 0.12)), add(p, scale(A, w * 0.12))]), joint);
  }
  // knee ram on the side the knee opens: thigh face to shin face
  let ramNote = null;
  if (withRam) {
    const Dt = norm(sub(knee, hip)), Ds = norm(sub(ankle, knee)), out = scale(norm(sub(Dt, Ds)), -1); // points out of the knee's outer side... the ram runs on the inside of the bend
    const inner = norm(add(scale(Ds, 1), scale(Dt, -1)));
    // beside the leg (offset along the hinge axis, on the outboard side): a straight ram between the pins cut through
    // the bent thigh and shin shells. Each end sits on an ear lug on the shell's side face.
    const outb = side === '.R' ? -1 : 1, rr = w * 0.14, lat = scale(A, outb * (w * 0.55 + rr * 1.2 + 0.012));
    const pinA = add(add(lerp3(hip, knee, 0.3), scale(norm(cross(A, Dt)), -s * w * 0.32)), lat), pinB = add(add(lerp3(knee, ankle, 0.38), scale(norm(cross(A, Ds)), -s * w * 0.26)), lat);
    const face = (p, ww) => sub(p, add(lat, scale(A, -outb * (ww / 2)))); // the point on the shell's side face beside the pin
    try {
      ram(K, `${base}_ram${side}`, { from: pinA, fromBone: thigh, fromRoot: face(pinA, w * 0.9), to: pinB, toBone: shin, toRoot: face(pinB, w * 0.65), axis, radius: rr, swing: { pivot: knee, axis, min: s > 0 ? -12 : -kneeRange, max: s > 0 ? kneeRange : 12 } });
    } catch (e) { ramNote = e.message; }
    void out; void inner;
  }
  return { thigh, shin, foot, ik: name, target: `${base}_target${side}`, kneeSign: s, ramNote }; // add_ik names a sided target <base>_target.<side>
}

// A glass canopy over a rectangle on `bone`: base centre `c` (on the hull top), size [width, height, length]; a frame
// sill and two hoops. Uses the faction glass.
export function canopy(K, name, bone, c, [w, h, l], { frame = 'graphite', rake = 0.25 } = {}) {
  K.need('glass');
  const pts = [];
  for (const [z, s] of [[-l / 2, 1], [l / 2 - l * rake, 1], [l / 2, 0.55]]) for (const [y, f] of [[0, 1], [h * 0.65, 0.92], [h * (s === 1 ? 1 : 0.6), 0.6]]) for (const x of [-1, 1]) pts.push(add(c, [x * (w / 2) * f * (s === 1 ? 1 : 0.85), y, z]));
  K.hull(`${name}_glass`, bone, pts, 'glass');
  K.hull(`${name}_sill`, bone, [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [add(c, [x * (w / 2 + 0.03), -0.012, z * (l / 2 + 0.03)]), add(c, [x * (w / 2 + 0.03), 0.03, z * (l / 2 + 0.03)])])), frame);
  for (const f of [-0.15, 0.25]) K.hull(`${name}_hoop${f > 0 ? 'b' : 'a'}`, bone, [-1, 1].flatMap((x) => [add(c, [x * (w / 2) * 1.01, 0, f * l]), add(c, [x * (w / 2) * 0.93, h * 0.65, f * l]), add(c, [x * (w / 2) * 0.62, h * 1.0, f * l])]).flatMap((p) => [add(p, [0, 0, -0.02]), add(p, [0, 0, 0.02])]), frame);
  K.allow(`${name}_hoop*`, `${name}_glass`, 'canopy frame hoops set into the glass');
  return { parts: [`${name}_glass`, `${name}_sill`] };
}

// Pan-and-tilt sensor head on `parent` at `at` (the mount surface): a yaw bone `${name}_pan` (hinge y) and a pitch
// bone `${name}` (hinge x) carrying a head box with `eyes` glowing lamps looking +Z. Key pan / tilt degrees.
export function sensorHead(K, name, parent, at, { size = [0.36, 0.2, 0.26], eyes = 2, panMax = 120, tiltMin = -30, tiltMax = 40, m = 'graphite' } = {}) {
  // the head tilts about its own centre, held in a yoke either side (a box tilting about a point under it swings its
  // corners down into the base)
  const [w, h, d] = size, pan = `${name}_pan`, baseH = h * 0.35, reach = Math.hypot(d / 2, h / 2) + 0.012, hc = add(at, [0, baseH + reach, 0]);
  K.bone(pan, parent, at, add(at, [0, 0.2, 0])); K.hinge(pan, 'y', -panMax, panMax);
  K.bone(name, pan, hc, add(hc, [0, 0, 0.2])); K.hinge(name, 'x', tiltMin, tiltMax);
  // the base stands ON the mount surface (1 mm up: touching, not buried) and is wide enough at the top to carry the yoke
  const yokeX = w / 2 + 0.006 + Math.max(0.02, w * 0.1);
  K.rev(`${pan}_base`, pan, add(at, [0, 0.001, 0]), add(at, [0, baseH, 0]), [[0, 0], [yokeX * 1.12, 0], [yokeX * 1.05, baseH - 0.001], [0, baseH - 0.001]], 'gunmetal', { segments: 24 });
  K.box(`${name}_head`, name, hc, [w, h, d], m, { chamfer: Math.min(w, h) * 0.12 });
  clevis(K, `${pan}_yoke`, pan, hc, 'x', add(at, [0, baseH, 0]), { eye: w / 2 + 0.004, eyePart: `${name}_head`, t: Math.max(0.02, w * 0.1) });
  for (let i = 0; i < eyes; i++) lamp(K, `${name}_eye${i}`, name, add(hc, [eyes > 1 ? (i / (eyes - 1) - 0.5) * w * 0.55 : 0, h * 0.05, d / 2 - 0.002]), [0, 0, 1], { r: Math.min(w, h) * 0.14, depth: 0.03 });
  return { pan, tilt: name };
}

// Ribbed cargo container on `bone`: a box with vertical ribs along its long sides and corner castings.
export function container(K, name, bone, c, [w, h, l], { ribs = 6, m = 'graphite', rib = 'gunmetal', corners = 'signal' } = {}) {
  K.box(`${name}_box`, bone, c, [w, h, l], m, { chamfer: 0.012 });
  for (const sx of [-1, 1]) K.O('add_solid', { name: `${name}_ribs${sx > 0 ? 'L' : 'R'}`, kind: 'box', center: r5(add(c, [sx * (w / 2 + 0.006), 0, -l / 2 + l / (ribs + 1)])), size: r5([0.02, h * 0.9, 0.05]), pattern: { count: ribs, step: r5([0, 0, l / (ribs + 1)]) }, bone, ...K.M(rib) });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.box(`${name}_corner${sx > 0 ? 'L' : 'R'}${sz > 0 ? 'f' : 'b'}`, bone, add(c, [sx * (w / 2 - 0.03), h / 2 - 0.03, sz * (l / 2 - 0.03)]), [0.08, 0.08, 0.08], corners, { chamfer: 0.008 });
  return { parts: [`${name}_box`] };
}
