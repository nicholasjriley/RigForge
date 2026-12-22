// Fittings that most machines carry: a slewing ring (turret / crane / sensor base), a hinged hatch, handrails, an
// exhaust stack and glass panels. Each creates what it needs (bones, joints, solids, overlap declarations) and returns
// the names, so a unit only chooses sizes and places.
import { r5, add, sub, scale, norm, cross, dot, len, axisVec, perp, ring, rotateAbout } from './mech.mjs';

// Slewing ring on `parent` at `center` (the top of the deck it sits on), turning about `axis` (default up): a fixed race
// on the parent and a turning ring on a new hinge bone `name`. Build the superstructure on bone `name` from `top` up.
// Returns { bone, top, parts }.
export function turretRing(K, name, parent, center, { radius = 0.8, height = 0.1, axis = 'y', min = null, max = null, bolts = 24 } = {}) {
  const A = axisVec(axis), top = add(center, scale(A, height)), mid = add(center, scale(A, height * 0.5));
  K.bone(name, parent, center, add(center, scale(A, 0.4)));
  K.hinge(name, axis, min, max);
  // race: a flanged ring sunk 1 cm into the deck; ring: sits on it with a 2 mm gap, wider lip over the race
  K.rev(`${name}_race`, parent, sub(center, scale(A, 0.01)), mid, [[radius * 0.78, 0], [radius * 1.04, 0], [radius * 1.04, height * 0.5 + 0.01], [radius * 0.78, height * 0.5 + 0.01]], 'graphite', { segments: 40 });
  K.rev(`${name}_ring`, name, add(mid, scale(A, 0.002)), top, [[radius * 0.6, 0], [radius * 1.0, 0], [radius * 1.0, height * 0.5 - 0.002], [radius * 0.6, height * 0.5 - 0.002]], 'gunmetal', { segments: 40 });
  K.O('add_solid', { name: `${name}_bolts`, kind: 'cylinder', from: r5(add(add(top, scale(perp(A)[0], radius * 0.9)), scale(A, -0.004))), to: r5(add(add(top, scale(perp(A)[0], radius * 0.9)), scale(A, 0.012))), radius: Math.max(0.008, radius * 0.018), segments: 6, pattern: { count: bolts, axis: r5(A), center: r5(top) }, bone: name, ...K.M('steel') });
  return { bone: name, top, parts: [`${name}_race`, `${name}_ring`, `${name}_bolts`] };
}

// A hatch hinged along a->b on `parent`: lid = {center, size [along hinge, across, thick]} in the closed pose, `opens`
// = which way the free edge swings (a direction), deg = how far. Knuckles on the lid and the frame, a hinge pin
// through them (declared). Returns { bone, open: deg (the key that opens it), parts }.
// a and b lie ON the parent's surface; the hinge line rides one knuckle radius above it and the closed lid lies on it.
// toward (optional): the direction from the hinge line into the closed panel (a ramp hinged at its bottom edge: up).
// Without it the panel lies on the side of a->b that the right-hand rule picks with `opens`.
// restOn = y: solve the opening angle so the open panel's lowest corner rests on that height (a ramp on the ground).
export function hatch(K, name, parent, a0, b0, { size = [0.6, 0.6, 0.04], opens = [0, 1, 0], deg = 105, knuckles = 3, toward = null, joint = {}, restOn = null, m = 'armour', frame = 'graphite' } = {}) {
  const kr = Math.max(0.018, size[2] * 0.6), lift = scale(axisVec(opens), kr), a = add(a0, lift), b = add(b0, lift);
  const H = norm(sub(b, a)), L = len(sub(b, a)), mid = scale(add(a0, b0), 0.5);
  // the lid lies on the side of the hinge line away from `opens`' rotation: its centre is half its width across from the hinge
  const up = axisVec(opens), across = toward ? scale(norm(sub(toward, scale(H, dot(toward, H)))), -1) : norm(cross(H, up));
  // closed lid: across the hinge line (the across direction picks the side that rises when it opens)
  const c = add(mid, add(scale(across, -size[1] / 2 - kr), scale(up, size[2] / 2 + 0.0015)));
  const corners = [];
  for (const u of [-1, 1]) for (const v of [-1, 1]) for (const w of [-1, 1]) corners.push(add(c, add(add(scale(H, (u * size[0]) / 2), scale(across, (v * size[1]) / 2)), scale(up, (w * size[2]) / 2))));
  K.bone(name, parent, a, b);
  // the sign that lifts the free edge: rotating `across` about H by +deg must move it toward `up`
  const sign = dot(cross(H, scale(across, -1)), up) >= 0 ? 1 : -1;
  if (restOn != null) { // bisect the angle at which the lowest corner reaches restOn (+3 mm)
    const low = (d) => Math.min(...corners.map((p) => rotateAbout(p, a, H, sign * d)[1]));
    let lo = 0, hi = 180;
    if (low(hi) > restOn) throw new Error(`hatch '${name}': the panel never reaches y ${restOn} (lowest ${low(hi).toFixed(3)} at 180 deg): make it longer or hinge it lower`);
    for (let i = 0; i < 40; i++) { const m2 = (lo + hi) / 2; if (low(m2) > restOn + 0.003) lo = m2; else hi = m2; }
    deg = Math.round(lo * 100) / 100;
  }
  K.hinge(name, r5(H), sign > 0 ? 0 : -deg, sign > 0 ? deg : 0, joint); // joint: extra set_joint fields (follow: a door geared to its gear leg)
  K.hull(`${name}_lid`, name, corners, m);
  const n = Math.max(2, knuckles), seg = L / (2 * n - 1);
  for (let i = 0; i < 2 * n - 1; i++) {
    const p0 = add(a, scale(H, i * seg + 0.002)), p1 = add(a, scale(H, (i + 1) * seg - 0.002));
    K.cyl(`${name}_knuckle_${i}`, i % 2 ? parent : name, p0, p1, kr, i % 2 ? frame : m, { segments: 12 });
  }
  K.cyl(`${name}_pin`, parent, sub(a, scale(H, 0.01)), add(b, scale(H, 0.01)), kr * 0.45, 'steel', { segments: 10 });
  K.allow(`${name}_pin`, `${name}_knuckle_*`, 'hinge pin through the knuckles');
  K.allow(`${name}_knuckle_*`, `${name}_lid`, 'knuckles welded to the lid edge');
  return { bone: name, open: sign * deg, parts: [`${name}_lid`, `${name}_pin`] };
}

// Handrail: posts standing h from each base point (on a surface of `bone`, sunk 1 cm), a rail joining their tops.
export function handrail(K, name, bone, pts, { h = 0.38, r = 0.016, up = 'y', m = 'signal' } = {}) {
  const U = axisVec(up), tops = pts.map((p) => add(p, scale(U, h)));
  pts.forEach((p, i) => K.cyl(`${name}_post${i}`, bone, sub(p, scale(U, 0.01)), add(tops[i], scale(U, r)), r, m, { segments: 8 }));
  for (let i = 0; i + 1 < tops.length; i++) K.cyl(`${name}_rail${i}`, bone, tops[i], tops[i + 1], r, m, { segments: 8 });
  return { parts: [...pts.map((_, i) => `${name}_post${i}`), ...tops.slice(1).map((_, i) => `${name}_rail${i}`)] };
}

// Exhaust stack from `base` (on a surface, sunk 1 cm) up `h` along `up`, with a flange, a slanted rain cap on a hinge
// bone (`${name}_cap`, keyed to flutter) and a glowing heat ring.
export function exhaust(K, name, bone, base, { h = 0.6, r = 0.07, up = 'y', m = 'graphite' } = {}) {
  const U = axisVec(up), top = add(base, scale(U, h)), [e1] = perp(U);
  K.rev(`${name}_flange`, bone, sub(base, scale(U, 0.01)), add(base, scale(U, 0.04)), [[r * 0.9, 0], [r * 1.6, 0], [r * 1.6, 0.025], [r * 1.05, 0.05], [r * 0.9, 0.05]], 'gunmetal', { segments: 20 });
  K.rev(`${name}_pipe`, bone, base, top, [[r * 0.82, 0], [r, 0], [r, h], [r * 0.82, h]], m, { segments: 20 });
  K.rev(`${name}_ring`, bone, add(base, scale(U, h * 0.55)), add(base, scale(U, h * 0.55 + 0.03)), [[r * 0.98, 0], [r * 1.12, 0], [r * 1.12, 0.03], [r * 0.98, 0.03]], 'glow', { segments: 20 });
  // hinged at the lid's own edge, about e1 x U, so a positive angle lifts the far side away from the pipe
  const hinge = add(top, add(scale(e1, -r * 1.1), scale(U, 0.003)));
  K.bone(`${name}_cap`, bone, hinge, add(hinge, scale(e1, 2 * r)));
  K.hinge(`${name}_cap`, r5(cross(e1, U)), 0, 35);
  K.hull(`${name}_lid`, `${name}_cap`, [...ring(add(top, scale(U, 0.003)), U, r * 1.1, 12), ...ring(add(top, scale(U, 0.018)), U, r * 1.05, 12)], 'gunmetal');
  // hinge lug from the pipe rim out to the hinge line, and a barrel on the hinge axis: the lid stays carried when open
  const ax = norm(cross(e1, U)), lugR = Math.max(0.008, r * 0.12);
  K.hull(`${name}_lug`, bone, [add(top, add(scale(e1, -r * 0.9), scale(U, -0.001))), add(hinge, scale(U, -0.003)), add(top, add(scale(e1, -r * 0.9), scale(U, -0.04))), add(hinge, scale(U, -0.04))].flatMap((p) => [add(p, scale(ax, -r * 0.2)), add(p, scale(ax, r * 0.2))]), 'gunmetal');
  K.cyl(`${name}_barrel`, bone, add(hinge, scale(ax, -r * 0.3)), add(hinge, scale(ax, r * 0.3)), lugR, 'steel', { segments: 10 });
  K.allow(`${name}_barrel`, `${name}_lid`, 'rain-cap hinge barrel');
  return { cap: `${name}_cap`, parts: [`${name}_flange`, `${name}_pipe`, `${name}_ring`, `${name}_lid`, `${name}_lug`, `${name}_barrel`] };
}

// A glass pane as a thin hull over 4 corners (in order) on `bone`, t thick, pushed `out` along its normal (outward
// = which side is out). Uses the faction glass material (K.need('glass')).
export function glassPane(K, name, bone, quad, outward, { t = 0.012, inset = 0 } = {}) {
  K.need('glass');
  const n = K.facetNormal(quad, axisVec(outward));
  const P = (p, d) => add(p, scale(n, d));
  K.hull(name, bone, [...quad.map((p) => P(p, inset - t / 2)), ...quad.map((p) => P(p, inset + t / 2))], 'glass');
  return { parts: [name] };
}
