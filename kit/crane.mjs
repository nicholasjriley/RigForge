// Crane parts: a luffing telescopic boom with a clevis heel and a luffing ram, and a hook block that hangs plumb on a
// winch cable. Also good for loader arms, sensor masts on booms and gantry arms.
import { r5, add, sub, scale, norm, cross, axisVec, ring } from './mech.mjs';
import { clevis, ram } from './mech.mjs';

// boom(K, name, parent, pivot, dir, opts): heel at `pivot` on `parent`, pointing along `dir` at bind, luffing about
// `axis`. opts: length, size [width along the axis, depth], min/max (degrees: + about axis), stages [{length, ext}]
// telescoping out of the end (each starts 85% inside the one before; ext defaults to 60% of its length),
// heelRoot (a point on the parent's surface under the heel: the clevis grows from there), ram {from, fromRoot, at
// (fraction along the boom, default 0.35), drop (how far below the boom's underside the rod pin sits)}.
// Returns { bone, stages: [{bone, ext}], tip: {bone, point}, axis, extendKeys(T, t0, t1, frac, from?) }.
export function boom(K, name, parent, pivot, dir, { length = 3, size = [0.3, 0.36], axis = 'x', min = -10, max = 70, stages = [], heelRoot, ram: ramOpt = null, m = 'armour', stageM = 'steel' } = {}) {
  const D = norm(dir), A = axisVec(axis), V = norm(cross(D, A)); // V: the boom's "up" side (A x D x ... chosen so V, D, A are right-handed)
  const box = (n, b, s0, s1, w, h, mm) => K.hull(n, b, [s0, s1].flatMap((s, i) => [-1, 1].flatMap((u) => [-1, 1].map((v) => add(add(pivot, scale(D, s)), add(scale(A, (u * w * (i ? 0.92 : 1)) / 2), scale(V, (v * h * (i ? 0.88 : 1)) / 2)))))), mm);
  const [w0, h0] = size;
  K.bone(name, parent, pivot, add(pivot, scale(D, 0.4)));
  K.hinge(name, r5(A), min, max);
  box(`${name}_body`, name, -h0 * 0.35, length, w0, h0, m);
  const bossR = h0 * 0.55;
  K.cyl(`${name}_boss`, name, add(pivot, scale(A, -w0 / 2)), add(pivot, scale(A, w0 / 2)), bossR, 'gunmetal', { segments: 20 });
  if (heelRoot) { clevis(K, `${name}_heel`, parent, pivot, A, heelRoot, { eye: w0 / 2 + 0.004, eyePart: `${name}_boss`, t: Math.max(0.03, w0 * 0.14) }); K.allow(`${name}_heel_pin`, `${name}_body`, 'heel pin through the boom foot'); }
  // telescoping stages
  let prevBone = name, prevPart = `${name}_body`, s0 = 0, L = length, w = w0, h = h0;
  const out = [];
  stages.forEach((st, i) => {
    const Ls = st.length, ext = st.ext ?? Ls * 0.6, b = `${name}_s${i + 1}`;
    const start = s0 + L - 0.85 * Ls; w -= 0.05; h -= 0.06;
    K.bone(b, prevBone, add(pivot, scale(D, start)), add(pivot, scale(D, start + 0.3)));
    K.slide(b, 'roll', 0, r5(ext));
    box(`${b}_body`, b, start, start + Ls, w, h, stageM);
    K.allow(`${b}_body`, `${name}_body`, 'telescoping stage inside the boom'); if (i) K.allow(`${b}_body`, `${name}_s*_body`, 'telescoping stages nest');
    out.push({ bone: b, ext: r5(ext) });
    prevBone = b; prevPart = `${b}_body`; s0 = start; L = Ls;
  });
  // boom head on the last section: carries the sheave far enough ahead that the hanging cable clears the boom when it
  // is luffed steeply (hauler: with the sheave at the end face the cable ran through the boom at 55 degrees)
  const end = add(pivot, scale(D, s0 + L)), sr = Math.min(h, w) * 0.42, headLen = h * 0.9 + sr, sc = add(end, scale(D, headLen));
  K.hull(`${name}_head`, prevBone, [-1, 1].flatMap((u) => [add(add(end, scale(D, -0.02)), scale(A, (u * w * 0.4))), add(add(sc, scale(V, sr * 0.6)), scale(A, (u * w * 0.36))), add(add(sc, scale(V, -sr * 0.6)), scale(A, (u * w * 0.36))), add(add(end, scale(D, -0.02)), add(scale(A, (u * w * 0.4)), scale(V, h * 0.3)))]), 'gunmetal');
  K.allow(`${name}_sheave`, `${name}_head`, 'sheave pin in the boom head');
  K.rev(`${name}_sheave`, prevBone, add(sc, scale(A, -w * 0.32)), add(sc, scale(A, w * 0.32)), [[0, 0], [sr, 0], [sr * 0.86, w * 0.32], [sr, w * 0.64], [0, w * 0.64]], 'gunmetal', { segments: 20 });
  // luffing ram under the boom
  if (ramOpt) {
    const f = ramOpt.at ?? 0.35, drop = ramOpt.drop ?? 0.09, on = add(pivot, scale(D, f * length));
    ram(K, `${name}_ram`, { from: ramOpt.from, fromBone: parent, fromRoot: ramOpt.fromRoot, to: add(on, scale(V, -(h0 / 2 + drop))), toBone: name, toRoot: add(on, scale(V, -(h0 / 2 - 0.002))), axis: A, radius: ramOpt.radius ?? Math.min(0.07, w0 * 0.22), swing: { pivot, axis: A, min, max } });
  }
  return {
    bone: name, stages: out, axis: A, tip: { bone: prevBone, point: sc, sheaveR: sr },
    // keys that run every stage out to `frac` of its travel between t0 and t1 (all stages together)
    extendKeys: (T, t0, t1, frac = 1, from = 0) => Object.fromEntries(out.map((s) => [s.bone, [[0, r5(s.ext * from)], [t0, r5(s.ext * from)], [t1, r5(s.ext * frac)], [T, r5(s.ext * frac)]]])),
  };
}

// hookBlock(K, name, B, opts): a hook on a cable from boom B's tip sheave, kept plumb (its swing joint follows the boom's
// luffing joint, ratio -1). drop = cable length at bind; winch = [min, max] metres the hook may be raised (-) or
// lowered (+). Returns { swing, swings, hook, tip, winch: [min, max] }; key `hook` (a slide, metres) to work the winch.
// follow: the luffing joints the hook must cancel to hang plumb (default [B.bone]; a boom on a luffing jib or a tilting
// house: [jib, boom]), one swing hinge per leader, chained, all about B.axis. swing: [min, max] degrees of each swing
// hinge (default [-180, 180]); null = no limit. hook: 'round' (default: rounded capsules) or 'faceted' (square-section
// hulls, a few dozen triangles). tip: true (default) adds a leaf bone `<name>_tip` at the bottom of the hook's bowl,
// for a socket, an IK target or a load to hang on.
export function hookBlock(K, name, B, { drop = 1.4, winch = [-0.6, 1.2], size = [0.26, 0.34, 0.18], cable = 0.014, follow = null, swing: swingLim = [-180, 180], hook: hookStyle = 'round', tip = true } = {}) {
  K.need('cable');
  const down = [0, -1, 0], top = B.tip.point, swing = `${name}_swing`, hook = name;
  const leaders = follow == null ? [B.bone] : [follow].flat(), swings = [];
  leaders.forEach((L, i) => {
    const sb = i ? `${swing}${i + 1}` : swing;
    K.bone(sb, i ? swings[i - 1] : B.tip.bone, top, add(top, scale(down, 0.3)));
    K.hinge(sb, r5(B.axis), swingLim ? swingLim[0] : null, swingLim ? swingLim[1] : null, { follow: { bone: L, ratio: -1 } });
    swings.push(sb);
  });
  const last = swings[swings.length - 1];
  const blockC = add(top, scale(down, drop + size[1] / 2));
  K.bone(hook, last, add(top, scale(down, drop)), add(top, scale(down, drop + 0.3)));
  K.slide(hook, 'roll', winch[0], winch[1]);
  const [bw, bh, bd] = size;
  K.box(`${name}_block`, hook, blockC, [bw, bh, bd], 'signal', { chamfer: 0.02 });
  K.cyl(`${name}_sheave`, hook, add(blockC, [-bw * 0.32, bh * 0.18, 0]), add(blockC, [bw * 0.32, bh * 0.18, 0]), bh * 0.3, 'gunmetal', { segments: 16 });
  // the hook: a J of capsules (or square-section hulls when faceted), unioned
  const r = bw * 0.09, base = add(blockC, [0, -bh / 2 + 0.01, 0]);
  const J = [[0, 0], [0, -0.16], [0.03, -0.24], [0.1, -0.26], [0.16, -0.21], [0.16, -0.15]].map(([u, v]) => add(base, [0, v * (bw / 0.26), u * (bw / 0.26)]));
  const sq = (p) => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => add(p, [a * r, b * r * 0.8, c * r * 0.8])))); // (a small box round each J point)
  for (let i = 0; i + 1 < J.length; i++) hookStyle === 'faceted' ? K.hull(`${name}_hook${i}`, hook, [...sq(J[i]), ...sq(J[i + 1])], 'steel') : K.hull(`${name}_hook${i}`, hook, [J[i], J[i + 1]], 'steel', { radius: r });
  for (let i = 1; i + 1 < J.length; i++) K.join(`${name}_hook0`, `${name}_hook${i}`);
  // the leaf bone at the bottom of the bowl (J[3]: the lowest point of the J)
  const tipBone = tip ? `${name}_tip` : null;
  if (tipBone) K.bone(tipBone, hook, J[3], add(J[3], scale(down, 0.08)));
  // cable: N segments that spread with the winch (see telescope); the last one ends inside the block
  const segs = telescope(K, `${name}_cable`, last, top, down, { leader: hook, length: drop, range: winch, radius: cable, m: 'cable', endInside: bh * 0.8 });
  K.allow(`${segs[0]}_rod`, `${B.bone}_sheave`, 'cable leaving the tip sheave');
  K.allow(`${segs[0]}_rod`, `${B.bone}_head`, 'cable leaving the boom head');
  K.allow(`${name}_cable_*`, `${name}_block`, 'cable entering the hook block');
  K.allow(`${name}_cable_*`, `${name}_sheave`, 'cable round the block sheave');
  return { swing, swings, hook, ...(tipBone ? { tip: tipBone } : {}), winch };
}

// telescope(K, name, parent, from, dir, opts): a cable, antenna or multi-stage tube from `from` along `dir` (on bone
// `parent`) whose far end follows the slide joint `leader` (metres, range [min, max] from a bind length `length`).
// It is made of N overlapping segments on slide bones geared to the leader (ratio (k-1)/N, set_joint follow), so they
// spread evenly however far the leader goes: a piston only spans about 1.8:1, this spans any range. endInside = how
// much the last segment may overshoot the far end at the shortest (hide it in the part it enters). Returns the bones.
export function telescope(K, name, parent, from, dir, { leader, length, range = [0, 1], radius = 0.014, m = 'cable', endInside = 0.1, n = null } = {}) {
  if (m === 'cable') K.need('cable');
  const U = norm(dir), dMin = length + range[0], dMax = length + range[1];
  const N = n ?? Math.max(2, Math.ceil((1.08 * dMax - dMin) / Math.max(0.02, endInside)));
  const Ls = (1.08 * dMax) / N, out = [];
  for (let k = 1; k <= N; k++) {
    const b = `${name}_${k}`, f = (k - 1) / N, top = add(from, scale(U, f * length));
    K.bone(b, parent, top, add(top, scale(U, Math.min(0.2, Ls))));
    K.slide(b, 'roll', r5(f * range[0]), r5(f * range[1]), { follow: { bone: leader, ratio: r5(f) } });
    K.cyl(`${b}_rod`, b, top, add(top, scale(U, Ls)), radius * (1 - 0.06 * (k - 1) / N), m, { segments: 8 });
    out.push(b);
  }
  K.allow(`${name}_*`, `${name}_*`, 'segments of one telescope slide over each other');
  return out;
}
