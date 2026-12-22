// Flying machinery: a tilting ducted-fan nacelle and a retracting landing-gear leg (with its bay and door).
import { r5, add, sub, scale, norm, cross, dot, len, axisVec, perp, ring, rotateAbout } from './mech.mjs';
import { wheel } from './mech.mjs';
import { hatch } from './fittings.mjs';

// tiltNacelle(K, name, parent, center, opts): a ducted fan that tilts about `axis` (default x) through its centre.
// dir = where the intake faces at bind (default +Z: cruise); inboard = direction from the nacelle to the structure that
// carries it (its pylon bearing sits there; pylonRoot = a point on that structure the pylon grows from).
// Bones: name (tilt hinge), `${name}_fan` (hinge along the nacelle axis: key it in whole turns so loops close).
// The duct, centre body, stator struts and pylon bearing make one connected load path (the jet's fans floated).
// Returns { bone, fan, hover } where hover = the tilt that points the intake up (exhaust down).
export function tiltNacelle(K, name, parent, c, { axis = 'x', dir = [0, 0, 1], inboard = [-1, 0, 0], pylonRoot, radius: R = 0.5, length: L = 1.4, blades = 7, min = -95, max = 5, m = 'armour', duct = 'graphite' } = {}) {
  const D = norm(dir), A = axisVec(axis), I = norm(inboard), fan = `${name}_fan`;
  const front = add(c, scale(D, L / 2)), back = sub(c, scale(D, L / 2)), fanP = add(c, scale(D, L * 0.22));
  K.bone(name, parent, c, add(c, scale(D, 0.4))); K.hinge(name, axis, min, max);
  K.bone(fan, name, fanP, add(fanP, scale(D, 0.2))); K.hinge(fan, 'roll');
  // duct: a hollow ring with a rounded lip, lighter inner liner
  const Ri = R * 0.8;
  K.rev(`${name}_duct`, name, back, front, [[Ri, 0], [R * 0.93, 0], [R, L * 0.12], [R, L * 0.8], [R * 0.95, L], [Ri * 1.04, L], [Ri, L * 0.94]], m, { segments: 40 });
  K.rev(`${name}_liner`, name, add(back, scale(D, L * 0.04)), add(back, scale(D, L * 0.9)), [[Ri - 0.012, 0], [Ri + 0.002, 0], [Ri + 0.002, L * 0.86], [Ri - 0.012, L * 0.86]], duct, { segments: 40 });
  // centre body: spinner forward of the fan, tail cone aft
  const cb0 = sub(c, scale(D, L * 0.42)), cbR = R * 0.24;
  K.rev(`${name}_core`, name, cb0, add(fanP, scale(D, -0.004)), [[0, 0], [cbR * 0.5, 0], [cbR, L * 0.25], [cbR, len(sub(fanP, cb0)) - 0.004], [0, len(sub(fanP, cb0)) - 0.004]], duct, { segments: 24 });
  // stator struts from the core to the liner, aft of the fan
  const sp = sub(c, scale(D, L * 0.1)), [e1] = perp(D);
  K.O('add_solid', { name: `${name}_stators`, kind: 'hull', points: r5([add(sp, scale(e1, cbR * 0.6)), add(sp, scale(e1, Ri)), add(add(sp, scale(e1, cbR * 0.6)), scale(D, -L * 0.08)), add(add(sp, scale(e1, Ri)), scale(D, -L * 0.08))].flatMap((p) => [add(p, scale(cross(D, e1), 0.012)), add(p, scale(cross(D, e1), -0.012))])), pattern: { count: 4, axis: r5(D), center: r5(sp) }, bone: name, ...K.M('gunmetal') });
  K.allow(`${name}_stators`, `${name}_liner`, 'stator roots in the duct liner');
  // fan: hub against the core, blades with a pitch twist, clear of the liner
  K.rev(`${fan}_hub`, fan, fanP, add(fanP, scale(D, L * 0.1)), [[0, 0], [cbR, 0], [cbR * 0.9, L * 0.08], [cbR * 0.3, L * 0.1], [0, L * 0.1]], 'steel', { segments: 24 });
  K.allow(`${fan}_hub`, `${name}_core`, 'fan hub on its shaft');
  const tw = cross(D, e1), bl = (r, chord, twist) => [add(add(fanP, scale(e1, r)), add(scale(D, L * 0.05 + chord * Math.sin(twist)), scale(tw, chord * Math.cos(twist)))), add(add(fanP, scale(e1, r)), add(scale(D, L * 0.05 - chord * Math.sin(twist)), scale(tw, -chord * Math.cos(twist))))];
  K.O('add_solid', { name: `${fan}_blades`, kind: 'hull', points: r5([...bl(cbR * 0.8, R * 0.16, 0.7), ...bl(Ri - 0.012, R * 0.1, 0.35)].flatMap((p) => [add(p, scale(D, 0.006)), add(p, scale(D, -0.006))])), pattern: { count: blades, axis: r5(D), center: r5(fanP) }, bone: fan, ...K.M('gunmetal') });
  K.allow(`${fan}_blades`, `${fan}_hub`, 'blade roots in the hub');
  // steel intake lip and two graphite bands round the duct, so it reads as a machined nacelle, not a plain can
  K.rev(`${name}_lip`, name, sub(front, scale(D, L * 0.06)), add(front, scale(D, 0.004)), [[R * 0.9, 0], [R * 1.012, 0], [R * 1.012, L * 0.06 + 0.004], [R * 0.9, L * 0.06 + 0.004]], 'steel', { segments: 40 });
  for (const [k, f] of [[0, 0.3], [1, 0.7]]) K.rev(`${name}_band${k}`, name, add(back, scale(D, L * f)), add(back, scale(D, L * f + L * 0.07)), [[R * 0.95, 0], [R * 1.012, 0], [R * 1.012, L * 0.07], [R * 0.95, L * 0.07]], 'graphite', { segments: 40 });
  // exhaust glow ring at the aft lip
  K.rev(`${name}_glow`, name, add(back, scale(D, L * 0.02)), add(back, scale(D, L * 0.05)), [[Ri - 0.006, 0], [Ri + 0.004, 0], [Ri + 0.004, L * 0.03], [Ri - 0.006, L * 0.03]], 'glow', { segments: 40 });
  // tilt drum out of the duct toward the structure, in a bearing on the pylon
  // tilt drum out of the duct toward the structure, ending in a bearing that stands on it. gap = distance from the
  // nacelle's centre to the structure face (pylonRoot) along `inboard`: the drum stops short of it (a drum running into
  // the wing tip was buried 9 cm in it).
  const drumR = R * 0.22, gap = pylonRoot ? dot(sub(pylonRoot, c), I) : R + 0.2;
  if (gap < R + 0.1) throw new Error(`tiltNacelle '${name}': its centre is ${gap.toFixed(3)} m from the structure; it needs at least radius + 0.1 (${(R + 0.1).toFixed(3)}) for the drum and bearing`);
  K.cyl(`${name}_drum`, name, add(c, scale(I, R * 0.9)), add(c, scale(I, gap - 0.03)), drumR, 'steel', { segments: 20 });
  K.allow(`${name}_drum`, `${name}_duct`, 'tilt drum through the duct wall');
  K.cyl(`${name}_bearing`, parent, add(c, scale(I, Math.max(R + 0.03, gap - 0.11))), add(c, scale(I, gap + 0.006)), drumR * 1.35, 'gunmetal', { segments: 20 });
  K.allow(`${name}_drum`, `${name}_bearing`, 'tilt drum in its bearing');
  // which tilt points the intake straight up: +/-90 about the axis, whichever takes D to +Y
  const up = rotateAbout(D, [0, 0, 0], A, -90)[1] > 0.5 ? -90 : 90;
  return { bone: name, fan, hover: up, parts: [`${name}_duct`, `${name}_core`, `${fan}_blades`] };
}

// gearLeg(K, name, parent, opts): a landing-gear leg deployed at bind. pivot = the retract hinge (inside the body),
// foot = where the tyre meets the ground (y 0), side = which way its wheel sits from the strut ([+1,0,0] = outboard on
// the left), retract = degrees about `axis` that fold it into the body. Makes bones name (retract hinge), `${name}_oleo`
// (slide along the strut: - = compressed), `${name}_wheel` (spin about the axle). bay = {part: solid to cut, margin}:
// cuts a bay that holds the folded leg; door = {a, b, toward, size, opens, deg}: a bay door whose hinge FOLLOWS the leg
// (open while deployed, shut when folded). Returns { bone, oleo, wheel, retract, contact }.
export function gearLeg(K, name, parent, { pivot, foot, side = [1, 0, 0], axis = 'z', retract = -85, wheelR = 0.3, wheelW = 0.18, strutR = 0.06, stroke = 0.12, bay = null, door = null, m = 'gunmetal' } = {}) {
  const S = norm(side), wc = add(foot, [0, wheelR, 0]), strutBot = sub(wc, scale(S, wheelW / 2 + strutR + 0.02)), D = norm(sub(strutBot, pivot)), Lr = len(sub(strutBot, pivot));
  const oleo = `${name}_oleo`, wb = `${name}_wheel`;
  K.bone(name, parent, pivot, add(pivot, scale(D, 0.4))); K.hinge(name, axis, Math.min(0, retract), Math.max(0, retract));
  const oTop = add(pivot, scale(D, Lr * 0.45));
  K.bone(oleo, name, oTop, add(oTop, scale(D, 0.3))); K.slide(oleo, 'roll', -stroke, 0.02);
  K.bone(wb, oleo, wc, add(wc, scale(S, 0.2))); K.hinge(wb, r5(S));
  // upper strut + trunnion, oleo piston, fork arm to the axle
  K.cyl(`${name}_strut`, name, pivot, add(pivot, scale(D, Lr * 0.62)), strutR, m, { segments: 16 });
  const A = axisVec(axis);
  K.cyl(`${name}_trunnion`, name, sub(pivot, scale(A, strutR * 1.8)), add(pivot, scale(A, strutR * 1.8)), strutR * 0.9, 'steel', { segments: 14 });
  K.cyl(`${name}_piston`, oleo, add(pivot, scale(D, Lr * 0.4)), strutBot, strutR * 0.68, 'steel', { segments: 16 });
  K.allow(`${name}_piston`, `${name}_strut`, 'oleo piston inside the strut');
  K.hull(`${name}_fork`, oleo, [...ring(strutBot, D, strutR * 0.9, 8), ...ring(sub(wc, scale(S, wheelW / 2 + 0.012)), S, strutR * 0.9, 8)], m);
  const parts = wheel(K, wb, wb, wc, S, { radius: wheelR, width: wheelW, axle: { bone: oleo, to: sub(wc, scale(S, wheelW / 2 + 0.03)) } });
  K.allow(`${wb}_axle`, `${name}_fork`, 'axle in the fork');
  // bay: the box round the folded leg, cut out of the body part
  if (bay) {
    const pts = [pivot, strutBot, ...[-1, 1].flatMap((u) => [-1, 1].flatMap((v) => { const [e1, e2] = perp(S); const rim = add(add(wc, scale(e1, u * wheelR)), scale(e2, v * wheelR)); return [add(rim, scale(S, -wheelW / 2)), add(rim, scale(S, wheelW / 2))]; }))];
    // the bay holds the whole swept volume, not just the two ends: trunnion ends and the strut's girth included, sampled
    // along the fold (a bay sized to the ends alone let the axle and fork cut through the hull mid-swing)
    pts.push(sub(pivot, scale(A, strutR * 1.8)), add(pivot, scale(A, strutR * 1.8)), ...ring(pivot, D, strutR * 1.2, 8), ...ring(strutBot, D, strutR * 1.2, 8), sub(wc, scale(S, wheelW / 2 + 0.035)));
    const all = [];
    for (let k = 0; k <= 12; k++) for (const p of pts) { const q = rotateAbout(p, pivot, A, (retract * k) / 12); if (q[1] > (bay.floor ?? 0.8) - 0.3) all.push(q); }
    const lo = [0, 1, 2].map((i) => Math.min(...all.map((p) => p[i])) - (bay.margin ?? 0.05)), hi = [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i])) + (bay.margin ?? 0.05));
    // trunnion bearings in the bay walls: from the trunnion ends out past the walls into the structure (with the bay
    // cut, the trunnion otherwise touches nothing and the whole leg floats)
    const wall = strutR * 1.8 + (bay.margin ?? 0.05);
    for (const sgn of [-1, 1]) K.cyl(`${name}_bearing${sgn < 0 ? 'a' : 'b'}`, parent, add(pivot, scale(A, sgn * (strutR * 1.8 - 0.012))), add(pivot, scale(A, sgn * (wall + 0.05))), strutR * 1.25, 'graphite', { segments: 14 });
    K.allow(`${name}_trunnion`, `${name}_bearing*`, 'trunnion ends in their bearings');
    const tool = `${name}_bay`;
    K.O('add_solid', { name: tool, kind: 'box', center: r5(lo.map((v, i) => (v + hi[i]) / 2)), size: r5(lo.map((v, i) => hi[i] - v)), bone: parent, ...K.M('graphite') });
    K.cut(bay.part, tool);
  }
  let doorBone = null, doorOpen = 0; // eslint-disable-line no-unused-vars
  if (door) {
    const dg = door.deg ?? 95;
    const h = hatch(K, `${name}_door`, parent, door.a, door.b, { size: door.size, opens: door.opens ?? [0, -1, 0], toward: door.toward, deg: dg, knuckles: 2, m: door.m ?? 'armour' });
    doorBone = h.bone; doorOpen = h.open;
    // the door is a function of the leg's angle (set_joint follow curve): open while the leg is out, shutting over the last
    // `shutFrom` part of the fold, once the wheel is in the bay. Any clip that moves the leg moves the door right, both ways.
    const f = door.shutFrom ?? 0.85;
    K.O('set_joint', { bone: h.bone, type: 'hinge', axis: r5(norm(sub(door.b, door.a))), min: Math.min(0, h.open), max: Math.max(0, h.open), follow: { bone: name, curve: [[0, h.open], [r5(retract * f), h.open], [retract, 0]] } });
  }
  // keys for the leg (the door follows it on its curve): move(T, t0, t1, up0, up1); hold(T, up)
  const L = (up) => (up ? retract : 0);
  const st = (T, a, b, v0, v1) => { const out = []; if (a > 0) out.push([0, r5(v0)]); out.push([r5(a), r5(v0)], [r5(b), r5(v1)]); if (b < T) out.push([T, r5(v1)]); return out; };
  const hold = (T, up) => ({ [name]: [[0, L(up)], [T, L(up)]] });
  const move = (T, t0, t1, up0, up1) => (up0 === up1 ? hold(T, up0) : { [name]: st(T, t0, t1, L(up0), L(up1)) });
  return { bone: name, oleo, wheel: wb, door: doorBone, retract, contact: { bone: oleo, at: r5(foot) }, parts, move, hold };
}
