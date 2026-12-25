// gesture family: acting - what a character does with its head, arms and body to say something.
// (Kind format and ctx helpers: core/gestures/index.js. Write beats; let rig-forge solve them.)
//
// Arms are posed by KEY POSES in the character's own frame (the chest: +Z forward, +Y up, +X the character's left),
// not by euler angles: a key says "upper arm points out and up, forearm straight up, hand flat" (directions), or
// "the fingertips are at this point on the head" (a two-bone solve with an elbow hint). The poses are solved to FK
// at every bake frame ON TOP OF whatever the base clip (idle, walk) is doing, so the same key pose reads the same on
// a bare rig in its A-pose, in an idle with the arms hanging, and in a walk with the arms swinging; between keys the
// limb directions swing on arcs round the shoulder and elbow. Elbows and forearms are pushed out of the trunk's flesh
// (an arm never passes through the belly). A rig whose arm has an IK chain gets the same pose through its IK target
// instead (the target is moved to where the solved wrist is, the IK keeps its own elbow).
// The body (spine, chest, neck, head, shoulders) uses ordinary relative rotate beats, so it layers onto any clip.
import { add, sub, scale, norm, len, dot, cross, quatMul, quatInv, quatRotate, quatAxisAngle, quatFromEuler, slerp, clamp, DEG, closestName, mirrorName } from '../math.js';
import { clipSampler, worldPose } from '../anim.js';
import { sortBones } from '../skeleton.js';

// ---------------------------------------------------------------- small maths
const C = 1.70158;
const EASE = {
  smooth: (u) => u * u * (3 - 2 * u),
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  snap: (u) => 1 + (C + 1) * (u - 1) ** 3 + C * (u - 1) ** 2,
  anticipate: (u) => (C + 1) * u ** 3 - C * u * u,
  // arm key poses start from a still pose, so their eases start slow: 'reach' eases in, overshoots ~7% and settles
  // (snap's own curve leaves at almost 5x the average speed: a pop on the first frame); 'soft' overshoots ~2%
  reach: (u) => u * u * u * (u * (u * 6 - 15) + 10) + 6 * u ** 3 * (1 - u) ** 2,
  soft: (u) => u * u * u * (u * (u * 6 - 15) + 10) + 3 * u ** 3 * (1 - u) ** 2,
};
// quaternion -> XYZ euler degrees (the order quatFromEuler composes), so beats round-trip exactly
function eulerXYZ([x, y, z, w]) {
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x), m32 = 2 * (y * z + w * x), m33 = 1 - 2 * (x * x + y * y);
  const ry = Math.asin(clamp(m13, -1, 1));
  const [rx, rz] = Math.abs(m13) < 0.9999999 ? [Math.atan2(-m23, m33), Math.atan2(-m12, m11)] : [Math.atan2(m32, m22), 0];
  return [rx / DEG, ry / DEG, rz / DEG].map((v) => Math.round(v * 1e5) / 1e5);
}
// the shortest rotation taking direction a to direction b
function arc(a, b) {
  a = norm(a); b = norm(b);
  const d = dot(a, b);
  if (d < -0.999999) return quatAxisAngle(norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])), Math.PI);
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q);
  return q.map((x) => x / l);
}
// directions swung on an arc (u may overshoot past 1 or before 0 with snap / anticipate)
function slerpDir(a, b, u) {
  a = norm(a); b = norm(b);
  const th = Math.acos(clamp(dot(a, b), -1, 1));
  if (th < 1e-4) return norm(add(a, scale(sub(b, a), u)));
  if (th > Math.PI - 0.02) { const m = norm(add(cross(a, [0, 0, 1]), [0, 1e-3, 0])); return u < 0.5 ? slerpDir(a, m, u * 2) : slerpDir(m, b, u * 2 - 1); }
  const s = Math.sin(th);
  return norm(add(scale(a, Math.sin((1 - u) * th) / s), scale(b, Math.sin(u * th) / s)));
}
const V = (x, y, z) => norm([x, y, z]);
const lerpN = (a, b, u) => a + (b - a) * u;
const sm01 = (x) => EASE.smooth(clamp(x, 0, 1));
// counts are whole numbers (a 2.5 nod would leave the last dip half done)
const cnt = (p) => Math.max(1, Math.round(p.count ?? 1));
function intCount(ctx, p) { if (p.count != null && cnt(p) !== p.count) { ctx.note(`${ctx.kind}: count ${p.count} rounded to ${cnt(p)}`); p.count = cnt(p); } }

// ---------------------------------------------------------------- finding the body
const SIDES = { L: 1, R: -1 };
const other = (side) => (side === 'R' ? 'L' : 'R');
// which side a bone name is on: upperArm.L, upper_arm_l, L_UpperArm, mixamorig:LeftArm -> 'L'
function sideOfName(n) {
  const s = String(n).replace(/^.*:/, '');
  if (/(^|[._\-\s])(l|left)$/i.test(s) || /^(l|left)[._\-]/i.test(s) || /Left/.test(s)) return 'L';
  if (/(^|[._\-\s])(r|right)$/i.test(s) || /^(r|right)[._\-]/i.test(s) || /Right/.test(s)) return 'R';
  return null;
}
// a bone name without its side and separators: 'upper_arm.R' -> 'upperarm', 'mixamorig:RightForeArm' -> 'forearm'
const stem = (n) => String(n).replace(/^.*:/, '').replace(/Left|Right/g, '').replace(/(^|[._\-\s])(l|r|left|right)$/i, '').replace(/^(l|r|left|right)[._\-]/i, '').replace(/[._\-\s]/g, '').toLowerCase();
const kids = (ctx, n) => ctx.children(n).filter((c) => !ctx.bone(c).fx && !ctx.bone(c).control);
// the upper-arm bone of a side, by name (never a shoulder / clavicle: Rigify's shoulder.R is the clavicle)
function autoArm(ctx, side) {
  let best = null, br = 99;
  for (const b of ctx.state.bones) {
    if (b.fx || b.control || sideOfName(b.name) !== side) continue;
    const st = stem(b.name);
    if (/shoulder|clav|collar|scap|fore|lower|hand|wrist|finger|thumb|leg|wing|twist|pole|target|ctrl|ik/.test(st)) continue;
    let r = ['upperarm', 'uparm', 'armupper', 'arm', 'arm1', 'humerus', 'bicep'].indexOf(st);
    if (r < 0) r = /upper.*arm|arm.*upper/.test(st) ? 10 : /^arm\d*$/.test(st) ? 11 : -1;
    if (r < 0 || !kids(ctx, b.name).length) continue;
    if (r < br) { br = r; best = b.name; }
  }
  return best;
}
function lowerOf(ctx, up) {
  const ks = kids(ctx, up);
  return ks.find((c) => /fore|lower|arm2|elbow|ulna/.test(stem(c))) || (ks.length === 1 ? ks[0] : ks.find((c) => !/hand|finger|thumb/.test(stem(c))) || null);
}
function handOf(ctx, lo) {
  const ks = kids(ctx, lo), L2 = ctx.length(lo);
  return ks.find((c) => /hand|wrist|paw|palm|fist|claw|manus/.test(stem(c))) || (ks.length === 1 && ctx.length(ks[0]) < L2 * 0.9 ? ks[0] : null);
}
// the character's left is +X: which side of the trunk a bone is on
function xSide(ctx, n) { const B = bodyOf(ctx), c = B.chest || B.spine || B.hips; return ctx.head(n)[0] >= (c ? ctx.head(c)[0] : 0) ? 'L' : 'R'; }
function checkBone(ctx, n, param, what) {
  if (ctx.has(n)) return n;
  const h = closestName(n, ctx.bones());
  throw new Error(`gesture ${ctx.kind}.${param}: no bone '${n}'${h ? `; did you mean '${h}'?` : ''} (${what})`);
}
// arm / arms params: the upper-arm bones, named by the user
function explicitArm(ctx, side) {
  const p = ctx.p || {};
  if (p.arms?.length) {
    const ns = p.arms.map((n) => checkBone(ctx, n, 'arms', 'the upper-arm bones, left and right'));
    return ns.find((n) => xSide(ctx, n) === side) || null;
  }
  if (p.arm) {
    checkBone(ctx, p.arm, 'arm', 'the upper-arm bone, whose child is the forearm');
    const own = p.side in SIDES ? p.side : xSide(ctx, p.arm);
    if (own === side) return p.arm;
    const m = mirrorName(p.arm);
    return m !== p.arm && ctx.has(m) ? m : autoArm(ctx, side);
  }
  return null;
}
// arm kinds are for upright characters: a horizontal spine (a quadruped) has legs where the arms are
function upright(ctx) {
  const B = bodyOf(ctx), lo = B.hips || B.spine, hi = B.neck || B.head || B.chest;
  if (!lo || !hi || lo === hi) return;
  const v = norm(sub(ctx.head(hi), ctx.head(lo)));
  if (Math.abs(v[1]) < 0.55) {
    throw new Error(`gesture ${ctx.kind}: is for upright characters, and this rig's spine (${lo} to ${hi}) runs horizontally (a four-legged or bird-like rig?), so its front limbs are legs or wings, not arms. Head kinds work on it: nod, head_shake, look_around, listen. (If those really are arms, name them with arm:"<upper-arm bone>" or arms:[...])`);
  }
}
const KINDS = {};
function armError(ctx, side, why) {
  const ns = ctx.bones().filter((n) => !ctx.bone(n).fx && !ctx.bone(n).control);
  const arms = ns.filter((n) => /arm|hand|shoulder|clav|elbow|wrist/i.test(n)), wings = ns.filter((n) => /wing/i.test(n));
  const params = KINDS[ctx.kind]?.params || {};
  const otherArm = autoArm(ctx, other(side));
  let hint = params.arms ? 'pass arms:["<left upper arm>", "<right upper arm>"]' : params.arm ? 'pass arm:"<upper-arm bone>"' : 'name the bones upperArm.L/R > lowerArm.L/R > hand.L/R';
  if (params.side && otherArm) hint += ` or side:"${other(side)}" (that arm is there: ${otherArm})`;
  const wing = wings.find((n) => sideOfName(n) === side) || wings[0];
  return new Error(`gesture ${ctx.kind}: needs a ${side === 'L' ? 'left' : 'right'} arm${why ? ` ${why}` : ''} (an upper-arm bone such as upperArm.${side}, upper_arm.${side} or ${side === 'L' ? 'Left' : 'Right'}Arm, whose child is the forearm); this rig has ${arms.length ? `arm bones ${arms.slice(0, 16).join(', ')}` : 'no arm bones'}${wings.length ? `; wings ${wings.slice(0, 8).join(', ')} (a wing can stand in: ${params.arms ? 'arms' : 'arm'}:${params.arms ? JSON.stringify(wings.filter((n) => /1/.test(n)).slice(0, 2)) : `"${wing}"`})` : ''}${!arms.length && !wings.length ? ` (bones: ${ns.slice(0, 24).join(', ')}${ns.length > 24 ? '...' : ''})` : ''}. To fix: ${hint}.`);
}
function armOf(ctx, side, why) {
  let up = explicitArm(ctx, side);
  if (!up) { up = autoArm(ctx, side); if (up) upright(ctx); }
  const lo = up ? lowerOf(ctx, up) : null;
  if (!up || !lo) throw armError(ctx, side, why);
  const hand = handOf(ctx, lo);
  const par = ctx.bone(up).parent;
  return {
    side, s: SIDES[side], up, lo, hand,
    shoulder: par && /shoulder|clav|collar|scap/.test(stem(par)) ? par : null,
    L1: ctx.length(up), L2: ctx.length(lo), L3: hand ? ctx.length(hand) : 0,
    bindUp: ctx.dir(up), bindLo: ctx.dir(lo), bindHand: hand ? ctx.dir(hand) : null,
    ...ikOf(ctx, up, lo),
  };
}
// an optional arm: null when the rig has none on that side (but a four-legged rig still says why)
const hasArm = (ctx, side) => { try { return armOf(ctx, side); } catch (e) { if (/upright/.test(e.message)) throw e; return null; } };
// the IK chain driving this arm, if any: its target control and the tip (a bind point on the chain's last bone)
// (own finder: ctx.ikTarget assumes ik.tip is a string, but add_ik stores the resolved point)
function ikOf(ctx, up, lo) {
  for (const b of ctx.state.bones) {
    const ik = b.ik;
    if (!ik?.target || !(ik.chain.includes(lo) || ik.chain.includes(up))) continue;
    const last = ik.chain.at(-1);
    const tip = Array.isArray(ik.tip) ? ik.tip : ik.tip ? ctx.point(ik.tip) : ctx.tail(last);
    return { ik: ik.target, ikLast: last, ikTip: tip };
  }
  return { ik: null };
}
const SIDE = { type: 'enum', enum: ['R', 'L'], default: 'R', desc: 'Which hand (R = the character\'s right).' };
const ARM = { type: 'string', desc: 'The upper-arm bone to use (default: found by name: upperArm.R, upper_arm.R, RightArm...; its child is the forearm). The other arm, when used, is its mirror.' };
const ARMS = { type: 'strings', desc: 'The two upper-arm bones (default: found by name: upperArm.L/R, upper_arm.L/R, LeftArm/RightArm...).' };
const HEAD = { type: 'string', desc: 'Head bone (default: found by name: head, skull...).' };

// the head bone (the head param, else by name; fallback e.g. ['neck'] for kinds that can turn a neck instead)
function headOf(ctx, why, fallback = []) {
  const p = ctx.p || {};
  if (p.head) return checkBone(ctx, p.head, 'head', 'the head bone');
  const h = ctx.find('head', 'skull', '*head*', '*skull*', ...fallback);
  if (h) return h;
  const ns = ctx.bones().filter((n) => !ctx.bone(n).fx && !ctx.bone(n).control);
  throw new Error(`gesture ${ctx.kind}: needs a head bone${why ? ` ${why}` : ''} (looked for head, skull, *head*${fallback.length ? `, ${fallback.join(', ')}` : ''}); this rig has ${ns.slice(0, 24).join(', ')}${ns.length > 24 ? '...' : ''}. Pass head:"<bone>" to name it.`);
}
// the body bones a kind leans with (each may be null on an odd rig)
function bodyOf(ctx) {
  const ph = ctx.p?.head && ctx.has(ctx.p.head) ? ctx.p.head : null;
  const head = ph || ctx.find('head'), neck = ctx.find('neck'), chest = ctx.find('chest'), spine = ctx.find('spine'), hips = ctx.find('hips');
  return { head, neck: neck !== head ? neck : null, chest, spine: spine !== chest ? spine : null, hips: hips !== spine && hips !== chest ? hips : null, jaw: ctx.find('jaw') };
}

// ---------------------------------------------------------------- timing
// with into, ctx.D is the clip being layered onto (a 1.1 s walk); a gesture that needs 2.4 s gets whole loops of it
function clipLen(ctx, c) { return c.duration || clipSampler(c, sortBones(ctx.state.bones)).duration; }
function fit(ctx, p, own) {
  if (p.into && p.duration == null && !ctx.window) { // (start / stop: it fits the window it was given)
    const L = clipLen(ctx, ctx.clip(p.into)), n = Math.max(1, Math.round(own / p.speed / L + 1e-6));
    if (Math.abs(n * L - ctx.D) > 1e-6) { ctx.D = n * L; ctx.note(`clip length ${(n * L).toFixed(2)} s: ${n} loops of '${p.into}' so the ${ctx.kind} has room`); }
  }
  // own seconds -> clip seconds (speed, duration and loop fitting in one factor); layered onto a clip much longer
  // than the gesture (a 3 s idle under a 1.2 s nod), it plays at its own pace and the rest of the clip is the base
  let k = ctx.D / own;
  if (ctx.baseClip && p.duration == null && k > 1.35 / p.speed) k = 1 / p.speed;
  const T = (x) => (Array.isArray(x) ? x.map((v) => Math.max(0, Math.min(ctx.D, v * k))) : Math.max(0, Math.min(ctx.D, x * k)));
  T.k = k; T.hz = (h) => h / k;
  return T;
}
// looping kinds: whole repeats of the kind's own cycle (own s) fill the clip; L(rep, x) maps own seconds in a repeat
function loopFit(ctx, p, own) {
  fit(ctx, p, own);
  const reps = Math.max(1, Math.round(ctx.D / (own / p.speed))), P = ctx.D / reps;
  const L = (rep, x) => clamp(rep * P + (x / own) * P, 0, ctx.D);
  return { reps, P, L, hz: (h) => h * own / P };
}
// does the base clip move the feet (a walk)? leg tricks (crouch, toe taps) only on a standing base
function feetPlanted(ctx) {
  const c = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
  if (!c) return true;
  const ft = ['L', 'R'].map((s) => ctx.find(`foot.${s}`)).filter(Boolean);
  if (!ft.length) return false;
  const D = clipLen(ctx, c), P = ft.map(() => []);
  for (let i = 0; i <= 8; i++) { const W = ctx.world(c, (D * i) / 8); ft.forEach((f, j) => P[j].push(W.get(f).p)); }
  return P.every((ps) => ps.every((q) => len(sub(q, ps[0])) < ctx.size * 0.03));
}
// a knee-bend crouch that keeps the feet planted: the hips drop by h, the thighs pitch forward, the shins back, the
// feet stay flat (relative beats; only for legs hanging straight down, on a base that does not travel the feet)
function crouch(ctx, h, at, ease = 'smooth') {
  const B = bodyOf(ctx);
  if (!B.hips || !feetPlanted(ctx)) return [];
  const legs = kids(ctx, B.hips).filter((c) => /leg|thigh/i.test(c));
  const out = [];
  for (const th of legs) {
    const sh = kids(ctx, th)[0], ft = sh && kids(ctx, sh)[0];
    if (!sh) continue;
    const a = ctx.length(th), b = ctx.length(sh), d0 = len(sub(ctx.tail(sh), ctx.head(th)));
    if (ctx.dir(th)[1] > -0.8) return []; // not a straight standing leg
    const d1 = Math.max(Math.abs(a - b) + 1e-3, d0 - h);
    const al = Math.acos(clamp((a * a + d1 * d1 - b * b) / (2 * a * d1), -1, 1)) - Math.acos(clamp((a * a + d0 * d0 - b * b) / (2 * a * d0), -1, 1));
    const ga = Math.acos(clamp((b * b + d1 * d1 - a * a) / (2 * b * d1), -1, 1)) - Math.acos(clamp((b * b + d0 * d0 - a * a) / (2 * b * d0), -1, 1));
    out.push({ bone: th, rotate: [-al / DEG, 0, 0], at, ease }, { bone: sh, rotate: [(al + ga) / DEG, 0, 0], at, ease });
    if (ft) out.push({ bone: ft, rotate: [-ga / DEG, 0, 0], at, ease });
  }
  if (out.length) out.push({ bone: B.hips, move: [0, -h, 0], at, ease });
  return out;
}
// ...and back up
function uncrouch(ctx, beats, at, ease = 'smooth') { return [...new Set(beats.map((b) => b.bone))].map((bone) => ({ bone, back: true, at, ease })); }

// ---------------------------------------------------------------- the trunk's flesh
// the add-mode ellipsoids / spheres / capsules on the trunk bones (hips .. chest), as bind solids carried by their
// bone; a rig with no flesh gets a capsule estimate round each trunk bone
function trunkFlesh(ctx) {
  if (ctx.__actingFlesh) return ctx.__actingFlesh;
  const B = bodyOf(ctx), trunk = new Set();
  for (let n = B.chest || B.spine || B.hips; n; n = ctx.bone(n)?.parent) { trunk.add(n); if (n === B.hips) break; }
  if (B.hips) trunk.add(B.hips);
  const out = [];
  for (const sh of ctx.state.shapes || []) {
    if (!trunk.has(sh.bone) || sh.mode === 'subtract' || /eye/i.test(`${sh.group || ''} ${sh.id || ''}`)) continue;
    try {
      if (sh.kind === 'ellipsoid' || sh.kind === 'sphere') out.push({ bone: sh.bone, e: true, c: ctx.point(sh.center), R: sh.radii ? [...sh.radii] : [sh.radius, sh.radius, sh.radius], iq: sh.rotation ? quatInv(quatFromEuler(sh.rotation)) : null });
      else if (sh.kind === 'capsule') { const r = Array.isArray(sh.radius) ? sh.radius : [sh.radius, sh.radius]; out.push({ bone: sh.bone, a: ctx.point(sh.from), b: ctx.point(sh.to), r }); }
    } catch { /* a shape on an odd ref: skip it */ }
  }
  if (!out.length) for (const n of trunk) out.push({ bone: n, a: ctx.head(n), b: ctx.tail(n), r: [ctx.size * 0.07, ctx.size * 0.07], est: true });
  ctx.__actingFlesh = out;
  return out;
}
// how far inside the trunk flesh a bind-space point is (1 = on the surface, < 1 inside), each shape grown by `grow`
function fleshAtBind(F, q, grow = 0) {
  let m = 9;
  for (const f of F) {
    if (f.e) { const d = f.iq ? quatRotate(f.iq, sub(q, f.c)) : sub(q, f.c); m = Math.min(m, Math.hypot(d[0] / (f.R[0] + grow), d[1] / (f.R[1] + grow), d[2] / (f.R[2] + grow))); }
    else { const ab = sub(f.b, f.a), u = clamp(dot(sub(q, f.a), ab) / Math.max(1e-9, dot(ab, ab)), 0, 1); m = Math.min(m, len(sub(q, add(f.a, scale(ab, u)))) / (lerpN(f.r[0], f.r[1], u) + grow)); }
  }
  return m;
}
// ...and a world point in pose W (each shape carried by its bone)
function fleshAt(ctx, F, W, p, grow = 0) {
  let m = 9;
  for (const f of F) {
    const w = W.get(f.bone), b = ctx.bone(f.bone);
    m = Math.min(m, fleshAtBind([f], add(b.head, quatRotate(quatInv(w.q), sub(p, w.p))), grow));
  }
  return m;
}
// the radius of a limb bone's flesh (its capsule), for clearances
function fleshR(ctx, bone, dflt) {
  const sh = (ctx.state.shapes || []).find((x) => x.bone === bone && x.mode !== 'subtract' && (x.kind === 'capsule' || x.kind === 'sphere'));
  const r = sh ? (Array.isArray(sh.radius) ? Math.max(...sh.radius) : sh.radius) : null;
  return typeof r === 'number' && r > 0 ? r : dflt;
}
// a point on the FRONT SURFACE of the trunk at a height fraction along the spine (0 = hips, 1 = top of the chest),
// x across (in model heights, + = the character's left), gap = extra clearance (model heights); read from the
// trunk's flesh (a round goblin belly puts the hand on the belly, not in it), plus half a hand's thickness.
// dx: the lateral offset to measure the depth at (default x), for points out by the shoulders, past the trunk's edge
function trunkPt(ctx, f, x = 0, gap = 0, dx = x) {
  const B = bodyOf(ctx), sp = B.spine || B.chest || B.hips, ch = B.chest || B.spine || B.hips;
  const bone = f < 0.5 && sp ? sp : ch, ff = clamp(f < 0.5 && sp !== ch ? f * 2 : sp === ch ? f : (f - 0.5) * 2, 0, 1);
  const o = ctx.point(`${bone}@${ff}`), F = trunkFlesh(ctx), S = ctx.size, pad = fleshR(ctx, ctx.find('hand.R', 'hand.L') || '', S * 0.017) * 0.7;
  let depth = null;
  for (let z = S * 0.6; z >= -S * 0.3; z -= S * 0.004) if (fleshAtBind(F, add(o, [dx * S, 0, z])) < 1) { depth = z; break; }
  depth = depth == null ? S * 0.075 : depth + S * 0.004;
  return (W) => ctx.at(W, { at: `${bone}@${ff}`, offset: [x * S, 0, depth + pad + gap * S] });
}

// a limb pose as wrist direction + reach + elbow plane (chest frame, shoulder at the origin), and back
function limbOf(A, d, rest) {
  const E = scale(norm(d.up), A.L1), w = add(E, scale(norm(d.low), A.L2)), wd = norm(w);
  const perp = sub(E, scale(wd, dot(E, wd)));
  const bend = Math.acos(clamp(dot(norm(d.up), norm(d.low)), -1, 1)); // the elbow angle (0 = straight)
  return { wd, dist: len(w), bend, hint: len(perp) > 1e-6 ? norm(perp) : rest, low: norm(d.low), hand: d.hand, roll: d.roll || 0 };
}
function solveLimb(A, wd, dist, hint) {
  const d0 = clamp(dist, Math.abs(A.L1 - A.L2) + 1e-3, A.L1 + A.L2);
  const h = hint || V(A.s * 0.5, -1, -0.3);
  let perp = sub(h, scale(wd, dot(h, wd)));
  perp = len(perp) < 1e-5 ? norm(cross(wd, [0, 0, 1])) : norm(perp);
  const a = clamp((A.L1 * A.L1 - A.L2 * A.L2 + d0 * d0) / (2 * d0), -A.L1, A.L1), hh = Math.sqrt(Math.max(0, A.L1 * A.L1 - a * a));
  const E = add(scale(wd, a), scale(perp, hh));
  return { up: norm(E), low: norm(sub(scale(wd, d0), E)) };
}

// ---------------------------------------------------------------- the performer: body beats + arm key poses -> one clip
// arms: { R: [{t, ease, pose}], L: [...] } where pose is null (the base clip's own arm) or
//   { up, low, hand?, roll? }            directions in the chest frame (+Z forward, +X the character's left)
//   { world: true, up, low, hand? }      world directions (arms hanging under gravity in a bow)
//   { aim: (W) => point, bend? }         the whole arm straight at a point
//   { tip: (W, i, solved) => worldPoint, elbow, hand?, roll?, palm?, wrist? }   the hand's end (palm: a fraction
//                                         along the hand, wrist: the wrist) on a point at frame i; elbow = a direction
//                                         (chest frame) the elbow bends toward; solved[side].elbow[i] / .wrist[i] are
//                                         the world elbow / wrist of an arm solved earlier (order) at that frame
// a key is reached at t (ease from the previous key); the first key starts from the base at time 0.
// amount < 1 blends direction poses toward the base arm (a subtle cheer); contacts (tip) stay where they are.
// Elbows and forearms are pushed out of the trunk flesh (the bend plane turns outward until they clear).
function perform(ctx, { body = [], arms = {}, extra = [], order = null }) {
  const fps = ctx.state.settings?.fps ?? 30, D = ctx.D, amount = ctx.p?.amount ?? 1;
  const n = Math.max(2, Math.round(D * fps) + 1), times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * D);
  const B = bodyOf(ctx), frameBone = B.chest || B.spine || B.hips;
  // pass 1: the body beats over the base, to know where the shoulders and head are at every frame
  // (unsolved: an IK arm's FK rotations are keyed on top of its unsolved base locals, which the IK then overrides;
  // nothing above the arms is IK-driven, so the shoulders and head are the same either way)
  let clip1 = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
  if (body.length && Object.keys(arms).length) {
    const nm = `__acting_${ctx.kind}`;
    ctx.beats(body, { name: nm, loop: false });
    clip1 = ctx.clip(nm);
    ctx.state.clips = ctx.state.clips.filter((c) => c !== clip1);
  }
  const sb = sortBones(ctx.state.bones), fn1 = clip1 ? clipSampler(clip1, sb, { hands: false }).fn : () => ({});
  const W1 = (t) => worldPose(sb, { ...fn1(t), solve: false });
  const Ws = times.map((t) => W1(t));
  const beats = [...body, ...extra], ikHands = [], solved = {}, F = trunkFlesh(ctx), loop = !!ctx.loop;
  for (const side of order || Object.keys(arms)) {
    const keys = arms[side];
    if (!keys?.length) continue;
    const A = armOf(ctx, side);
    // keys land on bake frames (a clap's contact between two frames would be blended away)
    const grid = (n - 1) / D, ks = keys.map((k) => ({ ...k, t: Math.round(k.t * grid) / grid })).sort((a, b) => a.t - b.t);
    const rest = V(A.s * 0.5, -1, -0.3), outH = V(A.s, -0.3, 0.45);
    const rU = fleshR(ctx, A.up, ctx.size * 0.022), rL = fleshR(ctx, A.lo, ctx.size * 0.018);
    const fr = [];
    for (let i = 0; i < n; i++) {
      const t = times[i], W = Ws[i];
      const Fq = frameBone ? W.get(frameBone).q : [0, 0, 0, 1], iF = quatInv(Fq);
      const wUp = W.get(A.up), wLo = W.get(A.lo), wHand = A.hand ? W.get(A.hand) : null;
      const baseDirs = { up: quatRotate(iF, quatRotate(wUp.q, A.bindUp)), low: quatRotate(iF, quatRotate(wLo.q, A.bindLo)), hand: wHand ? quatRotate(iF, quatRotate(wHand.q, A.bindHand)) : null, roll: 0 };
      const dirsOf = (pose) => {
        if (!pose) return baseDirs;
        let d;
        if (pose.aim) { // the whole arm straight at a point (pointing): shoulder -> point
          const dir = quatRotate(iF, norm(sub(pose.aim(W, i, solved), wUp.p)));
          const bend = pose.bend ? slerpDir(dir, [0, 1, 0], pose.bend) : dir; // a slightly bent elbow reads less robotic
          d = { up: bend, low: dir, hand: pose.hand ? norm(pose.hand) : dir };
        } else if (pose.tip) {
          // two-bone solve in world: shoulder S, wrist goal T (the tip minus the hand), elbow bent toward the hint
          const S = wUp.p, tip = pose.tip(W, i, solved);
          const hd = pose.hand ? quatRotate(Fq, norm(pose.hand)) : null;
          const T = pose.wrist || !hd || !A.hand ? tip : sub(tip, scale(hd, A.L3 * (pose.palm ?? 1)));
          const v = sub(T, S), dl = len(v), n1 = norm(v);
          const d0 = clamp(dl, Math.abs(A.L1 - A.L2) + 1e-3, (A.L1 + A.L2) * 0.999);
          const h = quatRotate(Fq, norm(pose.elbow || [A.s * 0.5, -1, -0.3]));
          let perp = sub(h, scale(n1, dot(h, n1))); perp = len(perp) < 1e-4 ? norm(cross(n1, [0, 0, 1])) : norm(perp);
          const a = (A.L1 * A.L1 - A.L2 * A.L2 + d0 * d0) / (2 * d0), hh = Math.sqrt(Math.max(0, A.L1 * A.L1 - a * a));
          const E = add(S, add(scale(n1, a), scale(perp, hh)));
          d = { up: quatRotate(iF, norm(sub(E, S))), low: quatRotate(iF, norm(sub(add(S, scale(n1, Math.min(dl, (A.L1 + A.L2) * 0.999))), E))), hand: pose.hand ? norm(pose.hand) : null };
        } else if (pose.world) { const w = (x) => (x ? quatRotate(iF, norm(x)) : null); d = { up: w(pose.up), low: w(pose.low), hand: w(pose.hand) }; } // world directions (arms hanging under gravity in a bow)
        else d = { up: norm(pose.up), low: norm(pose.low), hand: pose.hand ? norm(pose.hand) : null };
        if (!d.hand && A.hand) d.hand = quatRotate(arc(A.bindLo, d.low), A.bindHand); // a straight wrist
        d.roll = pose.roll || 0;
        if (!pose.tip && amount < 0.999) { // a subtler take: part of the way from the base arm
          const a = Math.max(0, amount);
          d = { up: slerpDir(baseDirs.up, d.up, a), low: slerpDir(baseDirs.low, d.low, a), hand: d.hand && baseDirs.hand ? slerpDir(baseDirs.hand, d.hand, a) : d.hand, roll: d.roll * a };
        }
        return d;
      };
      // which keys bracket t
      const j = ks.findIndex((k) => k.t >= t - 1e-9);
      let dirs;
      if (j === -1) dirs = dirsOf(ks.at(-1).pose);
      else {
        const k1 = ks[j], k0 = j ? ks[j - 1] : { t: 0, pose: null };
        const span = k1.t - k0.t, r = span > 1e-9 ? clamp((t - k0.t) / span, 0, 1) : 1, E = EASE[k1.ease || 'smooth'], u = E(r);
        // in between, the WRIST travels on an arc round the shoulder (direction slerped, reach lerped) and the elbow
        // swings between its two bend planes; the arm is re-solved from that, so it never folds through itself
        const a = limbOf(A, dirsOf(k0.pose), rest), b = limbOf(A, dirsOf(k1.pose), rest);
        // a nearly straight arm has no bend plane of its own: it takes the other key's (weighted by its bend, so the
        // plane never jumps as a swinging walk arm passes straight)
        // (weights ~ how far each elbow sits off the line; at a key the key's own plane, so a one-shot ends on the base)
        // each key's plane is carried round with the wrist direction (so it never lines up with it and flips sides)
        const wa = Math.sin(a.bend / 2) + 0.15, wb = Math.sin(b.bend / 2) + 0.15, uc = clamp(u, 0, 1);
        const wdc = slerpDir(a.wd, b.wd, u), ta = quatRotate(arc(a.wd, wdc), a.hint), tb = quatRotate(arc(b.wd, wdc), b.hint);
        const hint = slerpDir(ta, tb, (uc * wb) / ((1 - uc) * wa + uc * wb));
        // the reach follows the ELBOW ANGLE (lerped), not the wrist distance: near full stretch a small change of
        // distance is a big change of angle, and a pointing arm would snap straight on its last frames
        // overlapping action: an arm that folds (a hand coming up to the face) bends its elbow a little early; one that
        // straightens (a point, a reach) unfurls late, the forearm whipping out last (smooth, no overshoot)
        const ub = b.bend > a.bend + 0.2 ? sm01(r * 1.25) : b.bend < a.bend - 0.2 ? sm01((r - 0.2) / 0.8) : u;
        const bend = clamp(lerpN(a.bend, b.bend, ub), 0, Math.PI * 0.97);
        dirs = solveLimb(A, wdc, Math.sqrt(A.L1 * A.L1 + A.L2 * A.L2 + 2 * A.L1 * A.L2 * Math.cos(bend)), hint);
        // the hand keeps its bend at the wrist (relative to the forearm), interpolated as a rotation: it rides the
        // forearm and never swings the long way round
        dirs.hand = a.hand && b.hand ? quatRotate(slerp(arc(a.low, a.hand), arc(b.low, b.hand), u), dirs.low) : null;
        dirs.roll = lerpN(a.roll, b.roll, u);
      }
      fr.push({ W, Fq, iF, wUp, wLo, wHand, dirs, baseDirs });
    }
    // keep the elbow, forearm and hand out of the trunk: first turn the bend plane outward (about the shoulder-wrist
    // line) by the least that clears; if that is not enough (short arms round a big goblin belly), bring the wrist
    // forward too. One push amount p: 0..1 turns, 1..2 also moves the wrist forward up to zMax. Smoothed over
    // neighbouring frames so the push leads in and out.
    const zMax = ctx.size * 0.15, rH = A.hand ? fleshR(ctx, A.hand, ctx.size * 0.015) : 0;
    const clear = (f, d) => {
      const S = f.wUp.p, up = quatRotate(f.Fq, d.up), lo = quatRotate(f.Fq, d.low), E = add(S, scale(up, A.L1)), Wr = add(E, scale(lo, A.L2));
      let m = 9;
      for (const u of [0.6, 0.85, 1]) m = Math.min(m, fleshAt(ctx, F, f.W, add(S, scale(up, A.L1 * u)), rU));
      for (const u of [0.3, 0.55, 0.8, 0.95]) m = Math.min(m, fleshAt(ctx, F, f.W, add(E, scale(lo, A.L2 * u)), rL * (u > 0.9 ? 0.6 : 1)));
      if (A.hand && d.hand) m = Math.min(m, fleshAt(ctx, F, f.W, add(Wr, scale(quatRotate(f.Fq, d.hand), A.L3 * 0.4)), rH * 0.3));
      return m;
    };
    const pushed = (f, pp) => {
      const d = f.dirs, w = Math.min(1, pp), dz = Math.max(0, pp - 1) * zMax;
      let wv = add(scale(d.up, A.L1), scale(d.low, A.L2));
      const wd0 = norm(wv), pe = sub(d.up, scale(wd0, dot(d.up, wd0))), cur = len(pe) > 1e-4 ? norm(pe) : rest;
      if (dz > 0) { wv = add(wv, [0, 0, dz]); if (len(wv) > (A.L1 + A.L2) * 0.999) wv = scale(norm(wv), (A.L1 + A.L2) * 0.999); }
      const wd = norm(wv), oh = sub(outH, scale(wd, dot(outH, wd)));
      const h = len(oh) < 0.25 ? cur : slerpDir(cur, norm(oh), w); // (the wrist points the way the turn would go: no turn)
      return { ...d, ...solveLimb(A, wd, len(wv), h) };
    };
    // (the base clip's own arm is the reference: an arm resting against the flank in the idle is not pushed)
    const need = fr.map((f) => {
      const goal = Math.min(1, clear(f, f.baseDirs) - 0.02), c0 = clear(f, f.dirs);
      if (c0 >= goal) return 0;
      let prev = 0, best = 0, bc = c0;
      for (let w = 0.1; w <= 2.001; w += 0.1) {
        const c = clear(f, pushed(f, w));
        if (c >= goal) { let lo = prev, hi = w; for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (clear(f, pushed(f, m)) >= goal) hi = m; else lo = m; } return hi; }
        if (c > bc + 0.01) { bc = c; best = w; }
        prev = w;
      }
      return best;
    });
    if (need.some((w) => w > 0)) {
      const N = loop ? n - 1 : n, at = (i) => (loop ? need[((i % N) + N) % N] : need[clamp(i, 0, n - 1)]), K4 = 4;
      const mx = need.map((_, i) => { let m = 0; for (let d = -K4; d <= K4; d++) m = Math.max(m, at(i + d)); return m; });
      const atm = (i) => (loop ? mx[((i % N) + N) % N] : mx[clamp(i, 0, n - 1)]);
      fr.forEach((f, i) => {
        let s = 0, ws = 0; for (let d = -K4; d <= K4; d++) { const w = K4 + 1 - Math.abs(d); s += atm(i + d) * w; ws += w; }
        // ...faded out where the arm is (nearly) the base arm, so a one-shot still ends exactly on the base
        const dev = Math.max(Math.acos(clamp(dot(f.dirs.up, f.baseDirs.up), -1, 1)), Math.acos(clamp(dot(f.dirs.low, f.baseDirs.low), -1, 1)));
        const w = (s / ws) * sm01(dev / 0.25);
        if (w > 1e-3) f.dirs = pushed(f, Math.min(2, w));
      });
    }
    const out = { up: [], lo: [], hand: [], ik: [], handW: [], locH: [] };
    solved[side] = { elbow: [], wrist: [] };
    for (const { W, Fq, wUp, wLo, wHand, dirs } of fr) {
      // solve the local rotations that put the limb on those directions, on top of the base locals
      const P = ctx.bone(A.up).parent, wP = P ? W.get(P) : { q: [0, 0, 0, 1] };
      const up = quatRotate(Fq, dirs.up), lo = quatRotate(Fq, dirs.low);
      const iP = quatInv(wP.q);
      // via a reference direction (forward and out): a straight shortest arc from an arm hanging down to one held up
      // is nearly a half turn and its twist flips from frame to frame; via forward-out both legs stay well short of it
      const refL = quatRotate(iP, quatRotate(Fq, V(A.s * 0.7, 0, 0.7))), curL = quatRotate(iP, quatRotate(wUp.q, A.bindUp));
      const Ru = quatMul(arc(refL, quatRotate(iP, up)), arc(curL, refL));
      const Qu = quatMul(quatMul(wP.q, quatMul(Ru, iP)), wUp.q);
      const locLo = quatMul(quatInv(wUp.q), wLo.q), iQu = quatInv(Qu);
      let Rl = arc(quatRotate(locLo, A.bindLo), quatRotate(iQu, lo));
      if (dirs.roll) Rl = quatMul(quatMul(iQu, quatMul(quatAxisAngle(lo, dirs.roll * DEG), Qu)), Rl);
      const Ql = quatMul(Qu, quatMul(Rl, locLo));
      let Rh = [0, 0, 0, 1];
      if (A.hand && dirs.hand) {
        const locH = quatMul(quatInv(wLo.q), wHand.q), iQl = quatInv(Ql);
        Rh = arc(quatRotate(locH, A.bindHand), quatRotate(iQl, quatRotate(Fq, dirs.hand)));
      }
      out.up.push(eulerXYZ(Ru)); out.lo.push(eulerXYZ(Rl)); out.hand.push(eulerXYZ(Rh));
      out.handW.push(A.hand && dirs.hand ? quatRotate(Fq, dirs.hand) : null);
      out.locH.push(A.hand ? quatMul(quatInv(wLo.q), wHand.q) : null);
      const elbow = add(wUp.p, scale(up, A.L1));
      solved[side].elbow.push(elbow); solved[side].wrist.push(add(elbow, scale(lo, A.L2)));
      if (A.ik) { // where this FK pose puts the chain's tip: the IK target goes there (the IK picks its own elbow)
        let tipW;
        if (A.ikLast === A.hand && A.hand) { const Qh = quatMul(Ql, quatMul(Rh, quatMul(quatInv(wLo.q), wHand.q))); tipW = add(add(elbow, scale(lo, A.L2)), quatRotate(Qh, sub(A.ikTip, ctx.head(A.hand)))); }
        else tipW = add(elbow, quatRotate(Ql, sub(A.ikTip, ctx.head(A.lo))));
        out.ik.push(sub(tipW, W.get(A.ik).p));
      }
    }
    const emit = (bone, list, field) => {
      beats.push({ bone, [field]: list[0], at: 0 });
      for (let i = 1; i < n; i++) beats.push({ bone, [field]: list[i], at: [times[i - 1], times[i]], ease: 'linear' });
    };
    // IK arms: the target goes where the FK pose puts the tip, and the FK rotations are keyed too: they seed the IK
    // solve, so it bends the elbow the way the pose means (a straight A-pose arm otherwise flips between solutions)
    if (A.ik) { emit(A.ik, out.ik, 'move'); emit(A.up, out.up, 'rotate'); emit(A.lo, out.lo, 'rotate'); if (A.hand && !ctx.state.bones.some((b) => b.ik?.chain.includes(A.hand))) ikHands.push({ A, out }); }
    else { emit(A.up, out.up, 'rotate'); emit(A.lo, out.lo, 'rotate'); if (A.hand) emit(A.hand, out.hand, 'rotate'); }
  }
  // IK arms: the IK picks its own elbow, so the forearm is not where the FK solve put it; aim the hands against
  // the IK-solved forearm (one more compile pass)
  if (ikHands.length) {
    const nm = `__acting_ik_${ctx.kind}`;
    ctx.beats(beats, { name: nm, loop: false });
    const clip = ctx.clip(nm);
    ctx.state.clips = ctx.state.clips.filter((c) => c !== clip);
    const W2 = times.map((t) => ctx.world(clip, t));
    for (const { A, out } of ikHands) {
      const list = times.map((t, i) => {
        if (!out.handW[i]) return [0, 0, 0];
        const iQl = quatInv(W2[i].get(A.lo).q);
        return eulerXYZ(arc(quatRotate(out.locH[i], A.bindHand), quatRotate(iQl, out.handW[i])));
      });
      beats.push({ bone: A.hand, rotate: list[0], at: 0 });
      for (let i = 1; i < n; i++) beats.push({ bone: A.hand, rotate: list[i], at: [times[i - 1], times[i]], ease: 'linear' });
    }
  }
  return ctx.beats(beats);
}

// ---------------------------------------------------------------- body landmarks (bind points carried by their bone)
// head: brow, temple, mouth, chin, top, face; from the head's flesh ellipsoid when it has one, else from the bone
function headPts(ctx, why) {
  const h = headOf(ctx, why);
  const L = ctx.length(h), hb = ctx.bone(h);
  const sh = (ctx.state.shapes || []).find((x) => x.bone === h && x.mode !== 'subtract' && (x.kind === 'ellipsoid' || x.kind === 'sphere') && !/eye/i.test(x.id || ''));
  let c = ctx.point(`${h}@0.45`), R = [L * 0.36, L * 0.47, L * 0.41];
  if (sh) { try { c = ctx.point(sh.center); R = sh.radii ? [...sh.radii] : [sh.radius, sh.radius, sh.radius]; } catch { /* keep the estimate */ } }
  // a bind point carried by the head into pose W
  const carry = (pt) => (W) => { const w = W.get(h); return add(w.p, quatRotate(w.q, sub(pt, hb.head))); };
  // a point relative to the head centre, in head radii: rel([0, -1, 0]) = the bottom, rel([0, 0, 1]) = the face
  const rel = (v, extra = [0, 0, 0]) => carry(add(add(c, [v[0] * R[0], v[1] * R[1], v[2] * R[2]]), extra));
  return {
    h, L, R, c, r: R[2], rel, carry,
    brow: (s) => rel([s * 0.55, 0.32, 0.92]),
    temple: (s) => rel([s * 0.78, 0.5, 0.72]),
    mouth: rel([0, -0.45, 1.0]),
    chin: rel([0, -0.85, 0.6]),
    top: (s) => rel([s * 0.55, 0.85, 0.05]),
    face: rel([0, 0.1, 1.05]),
  };
}
const K = (T, t, pose, ease = 'smooth') => ({ t: T(t), pose, ease });
// integer cycles over the clip, so a looping wiggle closes
const loopHz = (ctx, hz) => Math.max(1, Math.round(hz * ctx.D)) / ctx.D;
// the hat bone: under the head (or neck), named like a hat; not a cape, a hatch or a chain
function hatOf(ctx, head) {
  const under = new Set(), stack = [head, ctx.bone(head)?.parent].filter(Boolean);
  for (const r of stack) for (const c of ctx.children(r)) if (!ctx.bone(c).fx && !ctx.bone(c).control) { under.add(c); if (r === head) stack.push(c); }
  const ok = (n) => !/cape|hatch|escape|chain|catch/i.test(n) && (/^(top_?)?(hat|cap|helmet|helm|bonnet|crown|tophat|beanie|fez|sombrero|bowler|beret|tiara|hood)([._\-\d]|$)/i.test(n) || /[._\-](hat|cap|helmet|helm|bonnet|crown|beret)([._\-\d]|$)/i.test(n) || /(Hat|Cap|Helmet|Crown)$/.test(n));
  return [...under].find(ok) || null;
}

// ---------------------------------------------------------------- the kinds
Object.assign(KINDS, {
  nod: {
    summary: 'Nod yes: the head dips and comes back up, count times, a little snap on each dip; the neck and chest follow a beat behind.',
    params: {
      head: HEAD,
      count: { type: 'number', default: 2, min: 1, desc: 'How many nods (a whole number).' },
    },
    duration: (p) => 0.35 + 0.45 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'nod', count: 3 },
    build(ctx, p) {
      intCount(ctx, p);
      const head = headOf(ctx, 'to nod', ['neck']);
      const T = fit(ctx, p, 0.35 + 0.45 * p.count), B = bodyOf(ctx);
      const beats = [], step = 0.45, dip = ctx.A(16);
      beats.push({ bone: head, rotate: [-dip * 0.2, 0, 0], at: T([0, 0.15]), note: 'chin lifts a touch first' });
      for (let i = 0; i < p.count; i++) {
        const s = 0.15 + i * step, f = i ? 0.8 : 1;
        beats.push({ bone: head, rotate: [dip * f, 0, 0], at: T([s, s + step * 0.4]), ease: 'snap' });
        beats.push({ bone: head, rotate: [-dip * 0.12, 0, 0], at: T([s + step * 0.4, s + step * 0.95]) });
        if (B.neck && B.neck !== head) beats.push({ bone: B.neck, wiggle: { rotate: [dip * 0.25 * f, 0, 0], hz: T.hz(1 / step), phase: -40 }, at: T([s, s + step]) });
      }
      if (B.chest && B.chest !== head) beats.push({ bone: B.chest, wiggle: { rotate: [ctx.A(2.5), 0, 0], hz: T.hz(1 / step), phase: -90 }, at: T([0.1, 0.15 + p.count * step]) });
      beats.push({ bone: head, back: true, at: T([0.15 + p.count * step - 0.05, 0.35 + 0.45 * p.count]) });
      return ctx.beats(beats);
    },
  },

  wave: {
    summary: 'Wave hello: the arm swings up with a little overshoot, the forearm waves side to side with the hand flapping a beat behind, the head tilts toward it, then the arm drops back.',
    params: { side: SIDE, count: { type: 'number', default: 3, min: 1, desc: 'How many waves of the forearm.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.0 + 0.5 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'wave', side: 'R', count: 3 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 1.0 + 0.5 * p.count, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), a = Math.max(1, p.amount);
      const A = armOf(ctx, p.side, 'to wave');
      const up = V(s * 0.85, 0.42, 0.18), half = 0.25, t0 = 0.5;
      const keys = [{ t: t0, ease: 'reach', pose: { up, low: V(s * 0.3, 1, 0.12) } }];
      for (let i = 0; i < 2 * p.count; i++) {
        const out = i % 2 === 0;
        keys.push({ t: t0 + (i + 1) * half, ease: 'smooth', pose: { up, low: out ? V(s * (0.25 + 0.5 * a), 1, 0.15) : V(-s * 0.25 * a, 1, 0.15) } });
      }
      const tEnd = t0 + 2 * p.count * half;
      keys.push({ t: own - 0.02, ease: 'smooth', pose: null });
      const body = [];
      if (A.shoulder) { body.push({ bone: A.shoulder, rotate: [0, 0, s * ctx.A(10)], at: T([0.1, t0]), ease: 'snap' }, { bone: A.shoulder, back: true, at: T([tEnd, own]) }); }
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(3), s * ctx.A(6), -s * ctx.A(9)], at: T([0.2, 0.7]), ease: 'snap' }, { bone: B.head, back: true, at: T([tEnd, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(2), 0, s * ctx.A(3)], at: T([0.1, 0.6]) }, { bone: B.chest, back: true, at: T([tEnd, own]) });
      const extra = A.hand ? [{ bone: A.hand, wiggle: { rotate: [0, 0, ctx.A(22)], hz: T.hz(1 / (2 * half)), phase: -70, fade: T(0.12) }, at: T([t0 - 0.05, tEnd + 0.1]), note: 'the hand flaps a beat behind the forearm' }] : [];
      return perform(ctx, { body, arms: { [p.side]: keys.map((k) => ({ ...k, t: T(k.t) })) }, extra });
    },
  },
  head_shake: {
    summary: 'Shake the head no: quick turns left and right that die away, the neck dragging behind and the chest giving a small counter-turn, chin down a touch in disapproval.',
    params: { count: { type: 'number', default: 3, min: 1, desc: 'Shakes (one = left and right).' }, head: HEAD },
    duration: (p) => 0.7 + 0.36 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'head_shake', count: 3 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 0.7 + 0.36 * p.count, T = fit(ctx, p, own), B = bodyOf(ctx);
      const head = headOf(ctx, 'to shake', ['neck']), half = 0.18, n = 2 * p.count;
      // a round head shows a turn only by its face sliding sideways: the turn must be big (38 deg, dying to ~25) and
      // the head rolls with it (the chin swings, the silhouette tilts) so 'no' reads at gallery scale
      const beats = [{ bone: head, rotate: [ctx.A(8), 0, 0], at: T([0, 0.2]), note: 'chin down' }];
      for (let i = 0; i < n; i++) {
        const amp = ctx.A(38) * (1 - 0.35 * (i / n)), dir = i % 2 ? -1 : 1;
        beats.push({ bone: head, rotate: [ctx.A(8), dir * amp, -dir * amp * 0.22], at: T([0.2 + i * half, 0.2 + (i + 1) * half]), ease: i ? 'smooth' : 'snap' });
      }
      const tEnd = 0.2 + n * half;
      beats.push({ bone: head, back: true, at: T([tEnd, own]) });
      // the neck drags a beat behind, the chest counter-turns, the shoulders roll against it
      if (B.neck && B.neck !== head) beats.push({ bone: B.neck, wiggle: { rotate: [0, ctx.A(10), 0], hz: T.hz(1 / (2 * half)), phase: -60, decay: 0.8 }, at: T([0.2, tEnd + 0.1]) });
      if (B.chest) beats.push({ bone: B.chest, rotate: [ctx.A(3), 0, 0], at: T([0.05, 0.3]) }, { bone: B.chest, wiggle: { rotate: [0, -ctx.A(6), ctx.A(2)], hz: T.hz(1 / (2 * half)), phase: -100 }, at: T([0.15, tEnd + 0.15]) }, { bone: B.chest, back: true, at: T([tEnd, own]) });
      return ctx.beats(beats);
    },
  },

  beckon: {
    summary: 'Come here: the arm reaches forward palm up and the forearm curls in toward the body, count times, the hand flicking a beat behind; the head tilts, the chest leans back a little.',
    params: { side: SIDE, count: { type: 'number', default: 3, min: 1, desc: 'How many curls.' }, arm: ARM, head: HEAD },
    duration: (p) => 0.9 + 0.55 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'beckon', count: 2 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 0.9 + 0.55 * p.count, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx);
      armOf(ctx, p.side, 'to beckon');
      // the curl stays out in front: the upper arm keeps forward, the elbow folds ~25 deg (the wrist stays at chest
      // height, well in front of the body, never at the chin), and the HAND does the beckoning: it flicks up and back
      // toward the body (~100 deg at the wrist) on each curl
      const outP = { up: V(s * 0.33, -0.7, 0.62), low: V(s * 0.12, 0.02, 1), hand: V(s * 0.08, -0.05, 1), roll: -s * 70 };
      const inP = { up: V(s * 0.33, -0.72, 0.6), low: V(s * 0.08, 0.42, 0.9), hand: V(-s * 0.02, 0.8, -0.6), roll: -s * 70 };
      const keys = [K(T, 0.45, outP, 'reach')];
      for (let i = 0; i < p.count; i++) { const t = 0.45 + i * 0.55; keys.push(K(T, t + 0.28, inP, 'smooth'), K(T, t + 0.55, outP, 'smooth')); }
      const tEnd = 0.45 + p.count * 0.55;
      keys.push(K(T, own, null));
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(3), s * ctx.A(5), -s * ctx.A(8)], at: T([0.2, 0.55]), ease: 'snap' }, { bone: B.head, back: true, at: T([tEnd, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(4), s * ctx.A(5), 0], at: T([0.15, 0.5]) }, { bone: B.chest, back: true, at: T([tEnd, own]) });
      return perform(ctx, { body, arms: { [p.side]: keys } });
    },
  },

  point: {
    summary: 'Point at something: the hand draws in, then the arm shoots out straight at the target with a crisp stop, the head and chest turn to look (the spine too for a target behind), hold, and drop back. Picks the hand on the target\'s side. Arm IK rigs move their IK target.',
    params: {
      side: { type: 'enum', enum: ['R', 'L'], desc: 'Which hand (default: the one on the target\'s side; R with no target).' },
      target: { type: 'point', desc: 'What to point at: [x,y,z], a joint ref ("door.mid", tracked by the arm and the eyes if it moves) or {at, offset} (default: ahead, a little to the pointing side).' },
      hold: { type: 'number', default: 1.2, min: 0, desc: 'Seconds held on the target.' },
      arm: ARM, head: HEAD,
    },
    duration: (p) => 1.26 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'point', target: [-2, 1.5, 3] },
    build(ctx, p) {
      const own = 1.26 + p.hold, T = fit(ctx, p, own), B = bodyOf(ctx);
      let fixed = null;
      if (p.target != null) {
        try { fixed = ctx.point(p.target); } catch (e) {
          const bn = ctx.refBone(p.target), h = bn ? closestName(bn, ctx.bones()) : null;
          throw new Error(`gesture point.target: ${e.message}${h && h !== bn ? `; did you mean '${h}'?` : ''} (a point [x,y,z], "bone.head|tail|mid", "bone@0.5" or {at, offset}; bones: ${ctx.bones().filter((n) => !ctx.bone(n).fx).slice(0, 20).join(', ')})`);
        }
      }
      const ref = (B.chest || B.spine) ? ctx.head(B.chest || B.spine) : [0, ctx.size * 0.7, 0];
      const side = p.side || (p.arm ? xSide(ctx, p.arm) : fixed && fixed[0] > ref[0] + ctx.size * 0.05 ? 'L' : 'R');
      const s = SIDES[side], A = armOf(ctx, side, 'to point');
      const sh = ctx.head(A.up);
      if (!fixed) fixed = add(sh, [s * 0.45 * ctx.size, 0.08 * ctx.size, 1.5 * ctx.size]);
      const moving = p.target != null && ctx.refBone(p.target);
      const tgt = moving ? (W) => ctx.at(W, p.target) : () => fixed;
      const tHit = 0.74, tOff = tHit + p.hold;
      const keys = [
        K(T, 0.22, { up: V(s * 0.25, -0.9, 0.2), low: V(-s * 0.25, 0.35, 1) }),
        K(T, tHit, { aim: tgt, bend: 0.05 }, 'reach'),
        K(T, tOff, { aim: tgt, bend: 0.05 }),
        K(T, own, null),
      ];
      // the head and chest turn to look; a target behind turns the whole upper body (hips, spine, chest), and right
      // behind (yaw near 180) it turns toward the pointing arm's side
      const eye = B.head ? ctx.point(`${B.head}@0.6`) : sh;
      const look = (pt) => { const d = sub(pt, eye); let yaw = Math.atan2(d[0], d[2]) / DEG; if (Math.abs(yaw) > 150) yaw = s * Math.abs(yaw); return [yaw, -Math.atan2(d[1], Math.hypot(d[0], d[2])) / DEG]; };
      const parts = (yaw, pitch) => {
        const ay = Math.abs(yaw), sg = Math.sign(yaw);
        const trunk = Math.max(0, ay - 70) * 0.75; // what the head (70 max) cannot reach, the trunk turns (up to 75)
        const tr = Math.min(75, trunk + Math.min(ay, 70) * 0.2);
        return { head: [clamp(pitch, -35, 35) * 0.6, sg * clamp(ay - tr, 0, 70) * 0.8, 0], chest: [0, sg * tr * 0.55, 0], spine: [0, sg * tr * 0.45, 0] };
      };
      const body = [];
      const [yaw0, pitch0] = look(fixed);
      const P0 = parts(yaw0, pitch0);
      if (Math.abs(yaw0) > 100) ctx.note(`point: the target is behind (${Math.round(yaw0)} deg), so the chest and spine turn to it`);
      const lane = (bone, rot, lag) => { if (!bone) return; body.push({ bone, rotate: rot, at: T([0.1 + lag, 0.45 + lag]), ease: lag ? 'smooth' : 'snap' }, { bone, back: true, at: T([tOff, own]) }); };
      // a moving target: the eyes (head) follow it through the hold
      if (moving && B.head) {
        const base = ctx.baseClip ? ctx.clip(ctx.baseClip) : null, steps = 8;
        body.push({ bone: B.head, rotate: P0.head, at: T([0.1, 0.45]), ease: 'snap' });
        for (let i = 1; i <= steps; i++) {
          const t = 0.45 + ((tOff - 0.45) * i) / steps, W = base ? ctx.world(base, T(t)) : ctx.world(null, 0);
          const [y, pt] = look(ctx.at(W, p.target)); body.push({ bone: B.head, rotate: parts(y, pt).head, at: T([0.45 + ((tOff - 0.45) * (i - 1)) / steps, t]), ease: 'linear' });
        }
        body.push({ bone: B.head, back: true, at: T([tOff, own]) });
      } else lane(B.head, P0.head, 0);
      lane(B.chest, P0.chest, 0.05); lane(B.spine, P0.spine, 0.08);
      if (A.shoulder) body.push({ bone: A.shoulder, rotate: [0, -s * ctx.A(8), s * ctx.A(5)], at: T([0.25, tHit]), ease: 'snap' }, { bone: A.shoulder, back: true, at: T([tOff, own]) });
      return perform(ctx, { body, arms: { [side]: keys } });
    },
  },

  shrug: {
    summary: 'Shrug "who knows": the shoulders pop up, the forearms swing out with the palms up, the head tilts, hold, then everything drops back with a little settle.',
    params: { hold: { type: 'number', default: 0.6, min: 0, desc: 'Seconds held at the top.' }, arms: ARMS, head: HEAD },
    duration: (p) => 1.1 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'shrug' },
    build(ctx, p) {
      const own = 1.1 + p.hold, T = fit(ctx, p, own), B = bodyOf(ctx), a = Math.max(1, p.amount), t1 = 0.45, t2 = t1 + p.hold;
      const body = [], arms = {};
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        const A = hasArm(ctx, side);
        if (!A) continue;
        if (A.shoulder) body.push({ bone: A.shoulder, rotate: [0, 0, s * ctx.A(17)], at: T([0.12, t1]), ease: 'snap' }, { bone: A.shoulder, back: true, at: T([t2, own - 0.1]), ease: 'snap' });
        const pose = { up: V(s * 0.42, -0.9, 0.12), low: V(s * (0.4 + 0.35 * a), 0.06, 0.8), hand: V(s * (0.6 + 0.3 * a), 0.3, 0.6), roll: -s * 80 };
        arms[side] = [K(T, t1 + 0.04, pose, 'reach'), K(T, t2, pose), K(T, own, null, 'smooth')];
      }
      if (!Object.keys(arms).length) throw armError(ctx, 'R', 'to shrug');
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(4), ctx.A(5), ctx.A(15)], at: T([0.18, t1 + 0.05]), ease: 'snap' }, { bone: B.head, back: true, at: T([t2 + 0.05, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(4), 0, 0], at: T([0.12, t1]) }, { bone: B.chest, back: true, at: T([t2, own]) });
      return perform(ctx, { body, arms });
    },
  },

  bow: {
    summary: 'Bow: the back folds forward at the hips (the feet stay planted) with the neck and head trailing a beat behind, the arms hang down under their own weight, hold, then rise with the head coming up last. style courtly: one hand on the belly, the other swept back.',
    params: {
      depth: { type: 'number', default: 45, min: 5, max: 80, desc: 'Degrees of bend (12 = a polite nod-bow, 60 = very deep; amount scales it, 80 max).' },
      style: { type: 'enum', enum: ['simple', 'courtly'], default: 'simple', desc: 'simple: arms hang; courtly: right hand across the belly, left arm swept back.' },
      hold: { type: 'number', default: 0.6, min: 0, desc: 'Seconds held at the bottom.' },
      arms: ARMS, head: HEAD,
    },
    duration: (p) => 1.9 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'bow', depth: 40, style: 'courtly' },
    build(ctx, p) {
      upright(ctx);
      const own = 1.9 + p.hold, T = fit(ctx, p, own), B = bodyOf(ctx), t1 = 0.9, t2 = t1 + p.hold;
      let d = ctx.A(p.depth);
      if (d > 80) { ctx.note(`bow: depth ${p.depth} x amount ${p.amount} = ${Math.round(d)} deg, held to 80`); d = 80; }
      // a bow hinges at the hips: the hips pitch and the thighs counter-turn so the legs stay planted
      const legs = B.hips ? ctx.children(B.hips).filter((c) => /leg|thigh/i.test(c)) : [];
      const hinge = B.hips && legs.length ? B.hips : null;
      const parts = [[hinge, 0.4, 0], [B.spine, 0.25, 0.03], [B.chest, 0.2, 0.06], [B.neck, 0.1, 0.12], [B.head, 0.1, 0.18]].filter(([b]) => b);
      if (!parts.length) throw new Error('gesture bow: needs a spine, chest or head bone to bend');
      const tot = parts.reduce((a, [, f]) => a + f, 0), body = [];
      if (hinge) for (const l of legs) {
        body.push({ bone: l, rotate: [-(d * 0.4) / tot, 0, 0], at: T([0.15, t1 - 0.15]) });
        body.push({ bone: l, back: true, at: T([t2, own - 0.25]) });
      }
      for (const [b, f, lag] of parts) {
        body.push({ bone: b, rotate: [(d * f) / tot, 0, 0], at: T([0.15 + lag, t1 - 0.15 + lag]), ease: lag > 0.1 ? 'snap' : 'smooth' });
        body.push({ bone: b, back: true, at: T([t2 + lag * 0.6, own - 0.25 + lag]), ease: lag > 0.1 ? 'snap' : 'smooth' });
      }
      const arms = {};
      const hang = (s) => ({ world: true, up: V(s * 0.12, -1, 0.06), low: V(s * 0.06, -1, 0.12) });
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        if (!hasArm(ctx, side)) continue;
        let pose = hang(s);
        if (p.style === 'courtly' && side === 'R') pose = { tip: trunkPt(ctx, 0.35, -s * 0.01, 0.004), hand: V(-s * 1, 0.05, 0.25), elbow: V(s * 1, -0.3, 0.35) };
        if (p.style === 'courtly' && side === 'L') pose = { world: true, up: V(s * 0.45, -0.75, -0.45), low: V(s * 0.35, -0.55, -0.75) };
        arms[side] = [K(T, t1 + 0.1, pose, 'soft'), K(T, t2 + 0.1, pose), K(T, own - 0.05, null)];
      }
      return perform(ctx, { body, arms });
    },
  },
  tip_hat: {
    summary: 'Tip the hat: the hand rises to the brim, lifts the hat and tilts it forward with a small nod, holds, sets it back and the hand drops away. Finds a hat bone under the head (hat, cap, helmet, bonnet, crown...); with none, the fingers touch the brow (tipping an imaginary hat). Arm IK rigs move their IK target.',
    params: {
      side: SIDE,
      hat: { type: 'string', desc: 'The hat bone (default: found under the head by name: hat, cap, helmet, bonnet...; none = touch the brow).' },
      hold: { type: 'number', default: 0.5, min: 0, desc: 'Seconds the hat is held up.' },
      arm: ARM, head: HEAD,
    },
    duration: (p) => 1.9 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'tip_hat' },
    build(ctx, p) {
      const own = 1.9 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to tip a hat at');
      armOf(ctx, p.side, 'to tip a hat');
      const hat = p.hat ? checkBone(ctx, p.hat, 'hat', 'the hat bone') : hatOf(ctx, H.h);
      if (hat && !p.hat) ctx.note(`tip_hat: tipping '${hat}' (hat:"<bone>" to pick another)`);
      if (!hat) ctx.note('tip_hat: no hat bone under the head, so the fingers touch the brow (hat:"<bone>" names one)');
      const tGrab = 0.6, tUp = 0.95, tDown = tUp + p.hold + 0.35, tLet = tDown + 0.1;
      const body = [];
      let brim;
      if (hat) {
        // the brim, in front of the hat bone's root, on the hand's side
        brim = (W) => ctx.at(W, { at: `${hat}.head`, offset: [s * H.R[0] * 0.4, -H.R[1] * 0.05, H.R[2] * 1.6] });
        const lift = ctx.A(H.L * 0.28);
        body.push({ bone: hat, move: [0, lift, H.L * 0.05], rotate: [ctx.A(16), s * ctx.A(6), 0], at: T([tGrab + 0.05, tUp]), ease: 'snap', note: 'the hat lifts and tips forward' });
        body.push({ bone: hat, back: true, at: T([tUp + p.hold, tDown]), ease: 'smooth' });
      } else brim = H.brow(s * 0.6);
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(9), -s * ctx.A(5), -s * ctx.A(4)], at: T([tGrab, tUp + 0.05]), ease: 'snap' }, { bone: B.head, back: true, at: T([tUp + p.hold, tDown + 0.1]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(3), -s * ctx.A(4), 0], at: T([tGrab - 0.1, tUp]) }, { bone: B.chest, back: true, at: T([tUp + p.hold, tDown + 0.2]) });
      const grip = { tip: brim, hand: V(-s * 0.25, 0.55, -0.8), elbow: V(s * 1, -0.35, 0.45) };
      const keys = [K(T, tGrab, grip, 'reach'), K(T, tDown, grip, 'linear'), K(T, tLet, grip), K(T, own, null, 'smooth')];
      return perform(ctx, { body, arms: { [p.side]: keys } });
    },
  },

  salute: {
    summary: 'Military salute: the hand snaps up to the temple, flat and palm down, with the elbow out, the chest lifts and the chin comes up, hold, then the hand cuts away forward and down.',
    params: { side: SIDE, hold: { type: 'number', default: 0.9, min: 0, desc: 'Seconds held.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.4 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'salute' },
    build(ctx, p) {
      const own = 1.4 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to salute');
      armOf(ctx, p.side, 'to salute');
      const t1 = 0.55, t2 = t1 + p.hold;
      // fingertips at the outer brow / temple, the hand flat and tilted palm-down-and-out, the elbow out to the side
      const at = { tip: H.temple(s), hand: V(-s * 0.75, 0.12, 0.55), elbow: V(s * 1, 0.1, 0.25), roll: s * 50 };
      const keys = [K(T, t1, at, 'soft'), K(T, t2, at), K(T, t2 + 0.3, { up: V(s * 0.75, -0.35, 0.55), low: V(s * 0.45, -0.1, 1) }, 'smooth'), K(T, own, null)];
      const body = [];
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(5), 0, 0], at: T([0.05, t1]), ease: 'snap' }, { bone: B.chest, back: true, at: T([t2, own]) });
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(5), 0, 0], at: T([0.1, t1]), ease: 'snap' }, { bone: B.head, back: true, at: T([t2 + 0.1, own]) });
      return perform(ctx, { body, arms: { [p.side]: keys } });
    },
  },

  clap: {
    summary: 'Clap: both hands swing together palm to palm in front of the chest, count times, accelerating into each clap and bouncing off it; the chest and head bob with the beat.',
    params: { count: { type: 'number', default: 4, min: 1, desc: 'How many claps.' }, every: { type: 'number', default: 0.3, min: 0.12, desc: 'Seconds between claps.' }, arms: ARMS, head: HEAD },
    duration: (p) => 0.8 + p.every * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'clap', count: 5 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 0.8 + p.every * p.count, T = fit(ctx, p, own), B = bodyOf(ctx), e = p.every;
      const A = { L: armOf(ctx, 'L', 'to clap'), R: armOf(ctx, 'R', 'to clap') };
      const reach = (A.L.L1 + A.L.L2) * 0.42, gap = ctx.A(Math.min(0.16, reach * 0.55)) / ctx.size;
      const pad = fleshR(ctx, A.L.hand || A.L.lo, ctx.size * 0.017) / ctx.size; // half a palm's thickness
      const arms = {};
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        // the palms meet on the mid-line: palm centres (0.45 along the hand) a palm-thickness apart, hands forward-up
        const pt = (x) => trunkPt(ctx, 0.85, s * x, reach / ctx.size, 0);
        const open = { tip: pt(gap), palm: 0.45, hand: V(s * 0.1, 0.45, 0.88), elbow: V(s * 0.8, -1, -0.15), roll: -s * 80 };
        const shut = { tip: pt(pad), palm: 0.45, hand: V(-s * 0.08, 0.45, 0.88), elbow: V(s * 0.8, -1, -0.15), roll: -s * 80 };
        const keys = [K(T, 0.4, open, 'reach')];
        for (let i = 0; i < p.count; i++) { const t = 0.4 + i * e; keys.push(K(T, t + e * 0.5, shut, 'in'), K(T, t + e, open, 'smooth')); }
        keys.push(K(T, own, null));
        arms[side] = keys;
      }
      const tEnd = 0.4 + p.count * e, body = [];
      if (B.chest) body.push({ bone: B.chest, wiggle: { rotate: [ctx.A(2.5), 0, 0], hz: T.hz(1 / e), phase: -60 }, at: T([0.4, tEnd]) });
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(3), 0, 0], at: T([0.1, 0.4]) }, { bone: B.head, wiggle: { rotate: [ctx.A(3), 0, 0], hz: T.hz(1 / e), phase: -90 }, at: T([0.4, tEnd]) }, { bone: B.head, back: true, at: T([tEnd, own]) });
      return perform(ctx, { body, arms });
    },
  },

  look_around: {
    summary: 'Look around: the eyes lead, the head turns to one side, holds, sweeps to the other, holds, and comes back; the chest and spine follow later and less (offset timing), with a slight tilt on each look.',
    params: { angle: { type: 'number', default: 55, min: 5, max: 100, desc: 'How far the head turns each way (degrees; with amount, the whole turn from the hips is held to 90).' }, hold: { type: 'number', default: 0.5, min: 0, desc: 'Seconds held on each side.' }, head: HEAD },
    duration: (p) => 1.9 + 2 * p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'look_around' },
    build(ctx, p) {
      const own = 1.9 + 2 * p.hold, T = fit(ctx, p, own), B = bodyOf(ctx), h = p.hold;
      const head = headOf(ctx, 'to look around', ['neck']);
      const chain = [[head, 1, 0, 'snap'], [B.neck, 0.18, 0.06, 'smooth'], [B.chest, 0.22, 0.12, 'smooth'], [B.spine, 0.1, 0.18, 'smooth']].filter(([b], i) => b && (i === 0 || b !== head));
      // the whole turn from the hips is held to 90 deg (no owl heads)
      const tot = chain.reduce((s, [, f]) => s + f, 0);
      let a = ctx.A(p.angle);
      if (a * tot > 90) { ctx.note(`look_around: the turn (${Math.round(a * tot)} deg from the hips) is held to 90`); a = 90 / tot; }
      const seq = [[0.15, 0.55, 1], [0.55 + h, 1.15 + h, -1], [1.15 + 2 * h, own, 0]];
      const beats = [];
      for (const [b, f, lag, ease] of chain) {
        for (const [t0, t1, dir] of seq) {
          const end = Math.min(own, t1 + lag), start = Math.min(end, t0 + lag);
          if (dir === 0) beats.push({ bone: b, back: true, at: T([start, end]), ease: 'smooth' });
          else beats.push({ bone: b, rotate: [b === head ? -ctx.A(4) : 0, dir * a * f, b === head ? -dir * ctx.A(5) : 0], at: T([start, end]), ease });
        }
      }
      for (const side of ['L', 'R']) { const eye = ctx.find(`eye.${side}`); if (eye) for (const [t0, , dir] of seq) beats.push(dir ? { bone: eye, rotate: [0, dir * 25, 0], at: T([t0 - 0.08 < 0 ? 0 : t0 - 0.08, t0 + 0.1]), ease: 'snap' } : { bone: eye, back: true, at: T([t0 - 0.05, t0 + 0.15]) }); }
      return ctx.beats(beats);
    },
  },

  laugh: {
    summary: 'Laugh: the head throws back, then the chest and shoulders bounce with each "ha" while the head bobs, one hand goes to the belly, and the laugh folds the body forward before it settles. The jaw drops if the rig has one.',
    params: { side: SIDE, hz: { type: 'number', default: 5, min: 2, max: 9, desc: 'Ha-ha bounces per second.' }, arm: ARM, head: HEAD },
    duration: 2.6,
    loop: false,
    example: { op: 'gesture', kind: 'laugh' },
    build(ctx, p) {
      const own = 2.6, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), hz = T.hz(p.hz);
      const A = armOf(ctx, p.side, 'to hold the belly');
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(18), 0, -s * ctx.A(4)], at: T([0.1, 0.4]), ease: 'snap' }, { bone: B.head, rotate: [ctx.A(10), 0, s * ctx.A(3)], at: T([1.2, 1.6]) },
        { bone: B.head, wiggle: { rotate: [ctx.A(6), 0, 0], hz, phase: -50, decay: 0.5 }, at: T([0.35, 2.0]) }, { bone: B.head, back: true, at: T([1.9, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(6), 0, 0], at: T([0.1, 0.4]), ease: 'snap' }, { bone: B.chest, rotate: [ctx.A(14), 0, 0], at: T([1.1, 1.6]) },
        { bone: B.chest, wiggle: { rotate: [ctx.A(4), 0, ctx.A(1)], hz, decay: 0.5 }, at: T([0.35, 2.0]) }, { bone: B.chest, back: true, at: T([1.9, own]) });
      if (B.spine) body.push({ bone: B.spine, rotate: [ctx.A(11), 0, 0], at: T([1.1, 1.6]) }, { bone: B.spine, back: true, at: T([1.9, own]) });
      for (const sd of ['L', 'R']) { const ar = hasArm(ctx, sd); if (ar?.shoulder) body.push({ bone: ar.shoulder, wiggle: { rotate: [0, 0, SIDES[sd] * ctx.A(7)], hz, phase: -30, decay: 0.5 }, at: T([0.35, 2.0]) }); }
      if (B.jaw) body.push({ bone: B.jaw, rotate: [ctx.A(18), 0, 0], at: T([0.15, 0.4]), ease: 'snap' }, { bone: B.jaw, wiggle: { rotate: [ctx.A(8), 0, 0], hz }, at: T([0.35, 2.0]) }, { bone: B.jaw, back: true, at: T([1.9, own]) });
      void A;
      const belly = { tip: trunkPt(ctx, 0.4, -s * 0.01, 0.006), hand: V(-s * 1, -0.05, 0.25), elbow: V(s * 1, -0.6, 0.1) };
      return perform(ctx, { body, arms: { [p.side]: [K(T, 0.7, belly, 'soft'), K(T, 1.9, belly), K(T, own, null)] } });
    },
  },

  sigh: {
    summary: 'Sigh: a slow breath in (chest rises, shoulders lift, chin up), a beat, then a long breath out as everything slumps lower than it started (shoulders drop, head hangs), and a slow recovery.',
    params: { head: HEAD },
    duration: 3.2,
    loop: false,
    example: { op: 'gesture', kind: 'sigh' },
    build(ctx, p) {
      const own = 3.2, T = fit(ctx, p, own), B = bodyOf(ctx), beats = [];
      const tIn = [0.1, 1.0], tOut = [1.2, 2.1], tBack = [2.5, own];
      const lane = (bone, inR, outR, lag = 0) => {
        if (!bone) return;
        beats.push({ bone, rotate: inR, at: T([tIn[0] + lag, tIn[1] + lag]), ease: 'smooth' });
        beats.push({ bone, rotate: outR, at: T([tOut[0] + lag, tOut[1] + lag]), ease: 'out' });
        beats.push({ bone, back: true, at: T([tBack[0] + lag * 0.5, tBack[1]]), ease: 'smooth' });
      };
      lane(B.chest, [-ctx.A(6), 0, 0], [ctx.A(9), 0, 0]);
      lane(B.spine, [-ctx.A(2), 0, 0], [ctx.A(5), 0, 0], 0.05);
      lane(B.head, [-ctx.A(10), 0, 0], [ctx.A(20), 0, ctx.A(3)], 0.12);
      lane(B.neck, [-ctx.A(3), 0, 0], [ctx.A(6), 0, 0], 0.08);
      for (const [side, s] of [['L', 1], ['R', -1]]) lane(hasArm(ctx, side)?.shoulder || ctx.find(`shoulder.${side}`), [0, 0, s * ctx.A(9)], [0, 0, -s * ctx.A(7)], 0.03);
      if (!beats.length) throw new Error(`gesture sigh: needs a chest, spine or head bone; this rig has ${ctx.bones().slice(0, 20).join(', ')}. Pass head:"<bone>" to name the head.`);
      return ctx.beats(beats);
    },
  },

  facepalm: {
    summary: 'Facepalm: the hand comes up to the face, the head drops into it and rolls side to side in disbelief, the chest slumps; then the head lifts and the hand drops away.',
    params: { side: SIDE, hold: { type: 'number', default: 1.0, min: 0.2, desc: 'Seconds the face stays in the hand.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.7 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'facepalm' },
    build(ctx, p) {
      const own = 1.7 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to facepalm');
      armOf(ctx, p.side, 'to facepalm');
      const t1 = 0.6, t2 = t1 + 0.25 + p.hold;
      const palm = { tip: H.rel([s * 0.15, 0.35, 1.05]), hand: V(-s * 0.35, 0.75, -0.25), elbow: V(s * 0.5, -1, 0.5) };
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(16), 0, -s * ctx.A(4)], at: T([t1 - 0.1, t1 + 0.2]), ease: 'snap' },
        { bone: B.head, wiggle: { rotate: [0, ctx.A(8), ctx.A(2)], hz: T.hz(1.3) }, at: T([t1 + 0.2, t2]) }, { bone: B.head, back: true, at: T([t2, own - 0.15]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(8), 0, 0], at: T([t1 - 0.05, t1 + 0.35]) }, { bone: B.chest, back: true, at: T([t2, own]) });
      return perform(ctx, { body, arms: { [p.side]: [K(T, t1, palm, 'soft'), K(T, t2 + 0.1, palm), K(T, own, null)] } });
    },
  },
  cheer: {
    summary: 'Cheer: a quick knee-bend crouch with the fists low by the hips (anticipation), then both arms shoot up into a V with the chest arching and the chin up, the fists pump count times, and it all settles back.',
    params: { count: { type: 'number', default: 2, min: 1, desc: 'Fist pumps at the top.' }, arms: ARMS, head: HEAD },
    duration: (p) => 1.5 + 0.36 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'cheer', count: 3 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 1.5 + 0.36 * p.count, T = fit(ctx, p, own), B = bodyOf(ctx), pump = 0.36, tLow = 0.3, tTop = 0.66, tEnd = tTop + p.count * pump;
      const arms = {};
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        armOf(ctx, side, 'to cheer');
        const low = { up: V(s * 0.18, -1, 0.12), low: V(s * 0.05, -0.55, 0.85), hand: V(s * 0.02, -0.3, 1) };
        const upP = { up: V(s * 0.42, 1, 0.08), low: V(s * 0.38, 1, 0.12) };
        const dip = { up: V(s * 0.6, 0.7, 0.1), low: V(s * 0.2, 1, 0.25) };
        const keys = [K(T, tLow, low), K(T, tTop, upP, 'reach')];
        for (let i = 0; i < p.count; i++) { const t = tTop + i * pump; keys.push(K(T, t + pump * 0.45, dip, 'smooth'), K(T, t + pump, upP, 'soft')); }
        keys.push(K(T, own, null, 'smooth'));
        arms[side] = keys;
      }
      const body = [];
      // the crouch: knees bend, hips drop (feet planted; standing bases only, not a walk)
      const cr = crouch(ctx, ctx.A(ctx.size * 0.045), T([0.04, tLow]));
      if (cr.length) body.push(...cr, ...uncrouch(ctx, cr, T([tLow, tTop + 0.05]), 'snap'));
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(8), 0, 0], at: T([0.05, tLow]) }, { bone: B.chest, rotate: [-ctx.A(9), 0, 0], at: T([tLow, tTop + 0.05]), ease: 'snap' },
        { bone: B.chest, wiggle: { rotate: [ctx.A(3), 0, 0], hz: T.hz(1 / pump), phase: 180 }, at: T([tTop, tEnd]) }, { bone: B.chest, back: true, at: T([tEnd, own]) });
      if (B.spine) body.push({ bone: B.spine, rotate: [ctx.A(6), 0, 0], at: T([0.05, tLow]) }, { bone: B.spine, rotate: [-ctx.A(4), 0, 0], at: T([tLow, tTop + 0.05]), ease: 'snap' }, { bone: B.spine, back: true, at: T([tEnd, own]) });
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(8), 0, 0], at: T([0.05, tLow + 0.02]) }, { bone: B.head, rotate: [-ctx.A(16), 0, 0], at: T([tLow + 0.02, tTop + 0.1]), ease: 'snap' },
        { bone: B.head, wiggle: { rotate: [ctx.A(4), 0, 0], hz: T.hz(1 / pump), phase: 120 }, at: T([tTop, tEnd]) }, { bone: B.head, back: true, at: T([tEnd, own]) });
      if (B.jaw) body.push({ bone: B.jaw, rotate: [ctx.A(20), 0, 0], at: T([tLow, tTop]), ease: 'snap' }, { bone: B.jaw, back: true, at: T([tEnd, own]) });
      return perform(ctx, { body, arms });
    },
  },

  flinch: {
    summary: 'Flinch: in a tenth of a second the head whips away and the shoulders hunch, a beat later both forearms cross up in front of the face; a nervous tremble, a peek, then a slow recovery.',
    params: { from: { type: 'enum', enum: ['front', 'L', 'R'], default: 'front', desc: 'Where the scare comes from (the body turns away from it; L = the character\'s left).' }, arms: ARMS, head: HEAD },
    duration: 2.0,
    loop: false,
    example: { op: 'gesture', kind: 'flinch', from: 'L' },
    build(ctx, p) {
      const own = 2.0, T = fit(ctx, p, own), B = bodyOf(ctx), H = headPts(ctx, 'to flinch');
      const away = p.from === 'L' ? -1 : p.from === 'R' ? 1 : 0.5; // turn toward +X (the character's left) unless the scare is there
      const tHit = 0.14, tCalm = 1.25, body = [];
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(10), away * ctx.A(28), -away * ctx.A(6)], at: T([0.02, tHit]), ease: 'snap' },
        { bone: B.head, rotate: [ctx.A(4), away * ctx.A(12), 0], at: T([0.8, 1.0]), note: 'a peek' },
        { bone: B.head, wiggle: { rotate: [ctx.A(1.5), ctx.A(2), ctx.A(1)], hz: T.hz(9), noise: true }, at: T([tHit, tCalm]) }, { bone: B.head, back: true, at: T([tCalm, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(5), away * ctx.A(14), 0], at: T([0.03, tHit + 0.03]), ease: 'snap' },
        { bone: B.chest, wiggle: { rotate: [ctx.A(1), ctx.A(1.5), 0], hz: T.hz(8), noise: true }, at: T([tHit, tCalm]) }, { bone: B.chest, back: true, at: T([tCalm, own]) });
      if (B.spine) body.push({ bone: B.spine, rotate: [-ctx.A(4), away * ctx.A(5), 0], at: T([0.04, tHit + 0.05]), ease: 'snap' }, { bone: B.spine, back: true, at: T([tCalm, own]) });
      const arms = {};
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        const A = hasArm(ctx, side);
        if (!A) continue;
        if (A.shoulder) body.push({ bone: A.shoulder, rotate: [0, 0, s * ctx.A(16)], at: T([0.02, tHit]), ease: 'snap' }, { bone: A.shoulder, back: true, at: T([tCalm, own]) });
        // forearms up in front of the face, palms out, fingers splayed up and out (a beat after the head)
        const guard = { tip: H.rel([s * 0.85, 0.75, 2.6]), hand: V(s * 0.3, 0.9, 0.3), elbow: V(s * 0.5, -1, 0.2), roll: s * 60 };
        arms[side] = [K(T, 0.36 + (s > 0 ? 0.03 : 0), guard, 'soft'), K(T, 0.95, guard), K(T, own - 0.1, null)];
      }
      if (!Object.keys(arms).length) throw armError(ctx, 'R', 'to guard the face');
      return perform(ctx, { body, arms });
    },
  },

  shiver: {
    summary: 'Shiver with cold (loops): a tight hunch (shoulders up round the ears, head pulled down into them, chest curled), the arms hug the body with the hands rubbing the outsides of the opposite upper arms, knees pressed together; the chest, head and shoulders tremble fast and unevenly, the teeth chatter if there is a jaw.',
    params: { hz: { type: 'number', default: 11, min: 4, max: 20, desc: 'Tremble speed.' }, rub: { type: 'number', default: 2.5, min: 0, max: 6, desc: 'Arm rubs per second (0 = a still hug).' }, arms: ARMS, head: HEAD },
    duration: 2.0,
    loop: true,
    example: { op: 'gesture', kind: 'shiver', into: 'idle' },
    build(ctx, p) {
      fit(ctx, p, 2.0);
      const B = bodyOf(ctx), hz = (k) => loopHz(ctx, p.hz * k), body = [];
      const AR = { L: hasArm(ctx, 'L'), R: hasArm(ctx, 'R') };
      // the still must say COLD, not 'arms crossed': shoulders way up, the head sunk between them (neck forward, chin
      // down), the chest curled in; the tremble rides on top
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        const sh = AR[side]?.shoulder;
        if (sh) body.push({ bone: sh, rotate: [0, s * ctx.A(10), s * ctx.A(20)], at: 0 }, { bone: sh, wiggle: { rotate: [0, 0, s * ctx.A(3)], hz: hz(1.13), phase: s * 50, fade: 0 }, at: [0, ctx.D] });
      }
      if (B.spine) body.push({ bone: B.spine, rotate: [ctx.A(5), 0, 0], at: 0 });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(7), 0, 0], at: 0 }, { bone: B.chest, wiggle: { rotate: [ctx.A(1.6), ctx.A(2.4), ctx.A(1.6)], hz: hz(1), fade: 0 }, at: [0, ctx.D] }, { bone: B.chest, wiggle: { rotate: [ctx.A(1), ctx.A(1.3), 0], hz: hz(0.71), phase: 70, fade: 0 }, at: [0, ctx.D] });
      if (B.neck) body.push({ bone: B.neck, rotate: [ctx.A(10), 0, 0], at: 0 });
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(8), 0, 0], at: 0 }, { bone: B.head, wiggle: { rotate: [ctx.A(2), ctx.A(3), ctx.A(1.2)], hz: hz(1.27), phase: 30, fade: 0 }, at: [0, ctx.D] });
      if (B.jaw) body.push({ bone: B.jaw, wiggle: { rotate: [ctx.A(4), 0, 0], hz: hz(1.6), fade: 0 }, at: [0, ctx.D] });
      // knees pressed together (standing bases only): a small knee bend, the thighs turned in and the shins back out
      // so the feet stay where they were
      const legs = crouch(ctx, ctx.size * 0.012, 0);
      if (legs.length) {
        const kn = ctx.A(7), thighs = new Set(legs.filter((b) => b.rotate).map((b) => b.bone).filter((n) => ctx.bone(n).parent === B.hips));
        for (const bt of legs) {
          if (!bt.rotate) continue;
          const th = thighs.has(bt.bone) ? bt.bone : thighs.has(ctx.bone(bt.bone).parent) ? ctx.bone(bt.bone).parent : ctx.bone(ctx.bone(bt.bone).parent).parent;
          const s = SIDES[xSide(ctx, th)], z = thighs.has(bt.bone) ? -s * kn : thighs.has(ctx.bone(bt.bone).parent) ? s * 2 * kn : -s * kn;
          bt.rotate = [bt.rotate[0], 0, z];
        }
        body.push(...legs);
      }
      const arms = {}, rubHz = p.rub > 0 ? loopHz(ctx, p.rub) : 0, rubA = ctx.size * 0.03 * Math.min(1.5, ctx.p.amount ?? 1);
      const fps = ctx.state.settings?.fps ?? 30, nF = Math.max(2, Math.round(ctx.D * fps) + 1);
      if (AR.L && AR.R) for (const [side, s] of [['L', 1], ['R', -1]]) {
        // the hand grips the OUTSIDE of the opposite upper arm high up by the shoulder (fingers wrapping back round it)
        // and rubs it up and down (the two hands in turn); the elbows stay low and in, so the forearms make a steep X
        // over the chest (crossed arms are level and stacked: this is the difference a still shows)
        const sw = Math.abs(ctx.head(AR[other(side)].up)[0] - ctx.head(B.chest || B.spine || B.hips)[0]);
        const base = trunkPt(ctx, 0.9 + (s > 0 ? 0.02 : 0), (-s * sw * 1.2) / ctx.size, 0.035 + (s > 0 ? 0.012 : 0), (-s * sw * 0.55) / ctx.size);
        const tip = (W, i) => { const q = base(W); if (!rubHz) return q; const tt = (i / (nF - 1)) * ctx.D; return add(q, [0, rubA * 0.5 * (1 + Math.sin(2 * Math.PI * rubHz * tt + (s > 0 ? 0 : Math.PI))), 0]); }; // (rubs UP from the grip: a rub down would drive a short arm into a big belly)
        const hug = { tip, palm: 0.6, hand: V(-s * 0.45, 0.15, -0.88), elbow: V(s * 0.15, -1, 0.25) };
        arms[side] = [{ t: 0, pose: hug }, { t: ctx.D, pose: hug }];
      }
      const extra = Object.keys(arms).length ? ['L', 'R'].map((sd, i) => ({ bone: AR[sd].lo, wiggle: { rotate: [ctx.A(2), 0, 0], hz: hz(0.93 + i * 0.2), phase: i * 90, fade: 0 }, at: [0, ctx.D] })) : [];
      return perform(ctx, { body, arms, extra });
    },
  },

  scratch_head: {
    summary: 'Scratch the head, puzzled: the hand goes to the side of the head with the elbow up, the fingers scrub back and forth, the head tilts into the hand and the chest leans; then the hand drops.',
    params: { side: SIDE, hold: { type: 'number', default: 1.0, min: 0.2, desc: 'Seconds of scratching.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.5 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'scratch_head', side: 'L' },
    build(ctx, p) {
      const own = 1.5 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to scratch');
      const A = armOf(ctx, p.side, 'to scratch with');
      const t1 = 0.6, t2 = t1 + p.hold;
      const spot = { tip: H.top(s), hand: V(-s * 0.75, -0.45, 0.25), elbow: V(s * 1, 0.25, 0.35) };
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(5), s * ctx.A(6), -s * ctx.A(12)], at: T([0.3, t1 + 0.1]), ease: 'snap' }, { bone: B.head, back: true, at: T([t2, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [0, 0, -s * ctx.A(3)], at: T([0.3, t1 + 0.1]) }, { bone: B.chest, back: true, at: T([t2, own]) });
      const extra = A.hand ? [{ bone: A.hand, wiggle: { rotate: [ctx.A(16), 0, ctx.A(6)], hz: T.hz(6), fade: T(0.08) }, at: T([t1, t2]), note: 'the fingers scrub' }] : [];
      extra.push({ bone: A.lo, wiggle: { rotate: [ctx.A(4), 0, 0], hz: T.hz(3), phase: 40 }, at: T([t1, t2]) });
      // on the way down the hand comes forward of the face first (it never sweeps through the head)
      const via = { up: V(s * 0.75, -0.2, 0.6), low: V(s * 0.2, 0.3, 1) };
      return perform(ctx, { body, arms: { [p.side]: [K(T, t1, spot, 'soft'), K(T, t2, spot), K(T, t2 + (own - t2) * 0.45, via), K(T, own, null)] }, extra });
    },
  },

  think: {
    summary: 'Think it over: the hand comes to the chin and strokes it slowly, the elbow resting in front of the ribs on the other forearm folded across the body, the head tilts and the eyes go up; then the arms drop.',
    params: { side: SIDE, hold: { type: 'number', default: 1.6, min: 0.4, desc: 'Seconds of thinking.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.5 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'think' },
    build(ctx, p) {
      const own = 1.5 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], o = other(p.side), B = bodyOf(ctx), H = headPts(ctx, 'to think');
      armOf(ctx, p.side, 'for the chin');
      const t1 = 0.7, t2 = t1 + p.hold;
      // the chin hand: knuckles under the chin, the elbow forward and out in front of the ribs
      const chin = (dy) => ({ tip: H.rel([s * 0.05, -0.85 - dy, 0.62]), palm: 0.6, hand: V(-s * 0.15, 0.8, -0.45), elbow: V(s * 0.35, -0.85, 0.45) });
      // up through the front of the chest (the wrist never cuts through it)
      const keys = [K(T, t1 * 0.5, { up: V(s * 0.35, -0.8, 0.45), low: V(s * 0.1, 0.3, 0.95) }), K(T, t1, chin(0), 'soft')];
      const nS = Math.max(1, Math.round(p.hold / 0.7));
      for (let i = 0; i < nS; i++) { const t = t1 + (i + 0.5) * (p.hold / nS), t3 = t1 + (i + 1) * (p.hold / nS); keys.push(K(T, t, chin(0.14), 'smooth'), K(T, t3, chin(0), 'smooth')); }
      // on the way down the hand comes forward, clear of the chest, before it drops
      keys.push(K(T, t2 + (own - t2) * 0.45, { up: V(s * 0.45, -0.75, 0.5), low: V(s * 0.15, 0.1, 1) }), K(T, own, null));
      const arms = { [p.side]: keys };
      const OA = hasArm(ctx, o);
      if (OA) {
        // the other forearm across the body, its palm cupping the chin arm's elbow (wherever that arm put it)
        const rU = fleshR(ctx, armOf(ctx, p.side).lo, ctx.size * 0.02) + fleshR(ctx, OA.hand || OA.lo, ctx.size * 0.017);
        // (aimed at where the elbow settles, so the hand does not chase it on its way up)
        const iSet = Math.round((T(t1) / ctx.D) * (Math.round(ctx.D * (ctx.state.settings?.fps ?? 30)))), under = (W, i, S) => add(S[p.side].elbow[Math.min(S[p.side].elbow.length - 1, Math.max(i, iSet))], [0, -rU, 0]);
        const prop = { tip: under, palm: 0.5, hand: V(s * 1, 0.15, 0.2), elbow: V(-s * 0.6, -1, 0.3) };
        arms[o] = [K(T, t1 * 0.55, { up: V(-s * 0.3, -0.9, 0.3), low: V(-s * 0.15, -0.2, 1) }), K(T, t1 + 0.05, prop, 'soft'), K(T, t2, prop), K(T, t2 + (own - t2) * 0.4, { up: V(-s * 0.3, -0.9, 0.3), low: V(-s * 0.2, -0.35, 0.9) }), K(T, own - 0.05, null)];
      }
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(8), -s * ctx.A(8), -s * ctx.A(9)], at: T([0.35, t1 + 0.3]) }, { bone: B.head, wiggle: { rotate: [ctx.A(2), ctx.A(3), 0], hz: T.hz(0.6), noise: true }, at: T([t1, t2]) }, { bone: B.head, back: true, at: T([t2, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(3), -s * ctx.A(4), 0], at: T([0.25, t1]) }, { bone: B.chest, back: true, at: T([t2, own]) });
      for (const side of ['L', 'R']) { const eye = ctx.find(`eye.${side}`); if (eye) body.push({ bone: eye, rotate: [-20, -s * 10, 0], at: T([0.45, 0.7]) }, { bone: eye, back: true, at: T([t2, t2 + 0.2]) }); }
      return perform(ctx, { body, arms, order: [p.side, o] });
    },
  },

  yawn: {
    summary: 'Yawn: a slow deep breath in that tips the head back and lifts the shoulders, the hand comes up to cover the mouth (the jaw drops if there is one), a long hold, then a slack release and a little shake of the head.',
    params: { side: SIDE, arm: ARM, head: HEAD },
    duration: 3.0,
    loop: false,
    example: { op: 'gesture', kind: 'yawn' },
    build(ctx, p) {
      const own = 3.0, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to yawn');
      armOf(ctx, p.side, 'to cover the mouth');
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(22), 0, s * ctx.A(4)], at: T([0.2, 1.2]), ease: 'smooth' }, { bone: B.head, back: true, at: T([1.8, 2.5]), ease: 'out' },
        { bone: B.head, wiggle: { rotate: [0, ctx.A(5), ctx.A(2)], hz: T.hz(3.5), decay: 2 }, at: T([2.4, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(7), 0, 0], at: T([0.1, 1.1]) }, { bone: B.chest, back: true, at: T([1.8, 2.6]), ease: 'out' });
      if (B.neck) body.push({ bone: B.neck, rotate: [-ctx.A(6), 0, 0], at: T([0.3, 1.2]) }, { bone: B.neck, back: true, at: T([1.8, 2.5]) });
      for (const sd of ['L', 'R']) { const sh = hasArm(ctx, sd)?.shoulder; if (sh) body.push({ bone: sh, rotate: [0, 0, SIDES[sd] * ctx.A(10)], at: T([0.1, 1.1]) }, { bone: sh, back: true, at: T([1.8, 2.5]), ease: 'out' }); }
      if (B.jaw) body.push({ bone: B.jaw, rotate: [ctx.A(28), 0, 0], at: T([0.5, 1.2]) }, { bone: B.jaw, back: true, at: T([1.7, 2.1]) });
      const cover = { tip: H.rel([-s * 0.35, -0.45, 1.1]), hand: V(-s * 0.95, 0.2, 0.15), elbow: V(s * 0.6, -1, 0.2), roll: s * 30 };
      // the slack release falls straight down: a via key with the hand dropped below the mouth in front of the belly
      // (elbow down by the side, forearm forward and down, the hand limp); without it the wrist swings round the
      // shoulder with the elbow still bent and the forearm rises upright beside the head like a wave
      // (two vias: the elbow drops first with the wrist at the chest, then the forearm falls forward-down)
      const drop = { up: V(s * 0.3, -1, 0.25), low: V(s * 0.15, 0.55, 0.82), hand: V(-s * 0.05, -0.5, 0.85), roll: s * 25 };
      const slack = { up: V(s * 0.22, -1, 0.12), low: V(s * 0.05, -0.45, 1), hand: V(-s * 0.1, -0.9, 0.45), roll: s * 15 };
      return perform(ctx, { body, arms: { [p.side]: [K(T, 0.85, cover, 'soft'), K(T, 1.8, cover), K(T, 2.12, drop, 'in'), K(T, 2.38, slack, 'linear'), K(T, 2.85, null, 'out')] } });
    },
  },

  stretch: {
    summary: 'Big stretch: both arms reach up overhead, locked out, the fingers meeting, the back arches, the body bends to one side and then the other (the arms lean with it), the arms drop with a loose shake of the shoulders.',
    params: { arms: ARMS, head: HEAD },
    duration: 3.6,
    loop: false,
    example: { op: 'gesture', kind: 'stretch' },
    build(ctx, p) {
      const own = 3.6, T = fit(ctx, p, own), B = bodyOf(ctx);
      const arms = {}, body = [], frame = B.chest || B.spine || B.hips;
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        const A = armOf(ctx, side, 'to stretch');
        // the fingertips near full reach straight above the shoulders, just touching on the mid-line; held in the
        // chest's frame from the shoulder, so the locked arms lean with the side bend
        const S = ctx.head(A.up), cx = frame ? ctx.head(frame)[0] : 0, Rr = (A.L1 + A.L2 + A.L3) * 0.995, tx = cx + s * 0.012 * ctx.size;
        const dy = Math.sqrt(Math.max(0, Rr * Rr - (S[0] - tx) ** 2)), goal = [tx, S[1] + dy, S[2] - 0.01 * ctx.size];
        const over = { tip: frame ? (W) => add(W.get(A.up).p, quatRotate(W.get(frame).q, sub(goal, S))) : () => goal, hand: norm(sub(goal, S)), elbow: V(s * 1, 0.1, -0.3) };
        // up through the front, down out to the sides (the wrists never swing behind the back)
        arms[side] = [K(T, 0.5, { up: V(s * 0.4, 0.15, 0.9), low: V(s * 0.15, 0.85, 0.5) }), K(T, 0.95, over, 'soft'), K(T, 2.5, over), K(T, 2.82, { up: V(s * 1, 0.25, 0.12), low: V(s * 1, 0.05, 0.15) }), K(T, 3.2, null, 'smooth')];
        if (A.shoulder) body.push({ bone: A.shoulder, rotate: [0, 0, s * ctx.A(14)], at: T([0.4, 1.0]) }, { bone: A.shoulder, back: true, at: T([2.5, 3.0]) }, { bone: A.shoulder, wiggle: { rotate: [0, 0, s * ctx.A(5)], hz: T.hz(4), decay: 3 }, at: T([3.0, own]) });
      }
      if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(9), 0, 0], at: T([0.3, 1.0]) }, { bone: B.chest, rotate: [-ctx.A(6), 0, ctx.A(12)], at: T([1.05, 1.65]) }, { bone: B.chest, rotate: [-ctx.A(6), 0, -ctx.A(12)], at: T([1.65, 2.35]) }, { bone: B.chest, back: true, at: T([2.4, 3.0]) });
      if (B.spine) body.push({ bone: B.spine, rotate: [-ctx.A(4), 0, 0], at: T([0.3, 1.0]) }, { bone: B.spine, rotate: [-ctx.A(3), 0, ctx.A(8)], at: T([1.1, 1.7]) }, { bone: B.spine, rotate: [-ctx.A(3), 0, -ctx.A(8)], at: T([1.7, 2.4]) }, { bone: B.spine, back: true, at: T([2.4, 3.0]) });
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(10), 0, 0], at: T([0.4, 1.1]) }, { bone: B.head, back: true, at: T([2.4, 3.1]) });
      return perform(ctx, { body, arms });
    },
  },

  shush: {
    summary: 'Shh: the index finger comes up to the lips, the head and chest lean in conspiratorially with a little "shh" push, hold, then the hand comes forward and drops.',
    params: { side: SIDE, hold: { type: 'number', default: 1.0, min: 0.2, desc: 'Seconds held.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.4 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'shush' },
    build(ctx, p) {
      const own = 1.4 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx), H = headPts(ctx, 'to shush');
      armOf(ctx, p.side, 'to shush');
      const t1 = 0.5, t2 = t1 + p.hold;
      const lips = { tip: H.rel([0, -0.38, 1.15]), hand: V(-s * 0.05, 1, 0.25), elbow: V(s * 0.45, -1, 0.15) };
      // on the way down the hand comes forward, clear of the chest, before it drops (it never sweeps through the belly)
      const via = { up: V(s * 0.4, -0.75, 0.5), low: V(s * 0.1, 0.1, 1) };
      const body = [];
      if (B.head) body.push({ bone: B.head, rotate: [ctx.A(7), 0, s * ctx.A(3)], at: T([0.25, t1 + 0.05]), ease: 'snap' }, { bone: B.head, wiggle: { rotate: [ctx.A(3), 0, 0], hz: T.hz(2.5), decay: 2.5 }, at: T([t1 + 0.05, t1 + 0.8]) }, { bone: B.head, back: true, at: T([t2, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(6), 0, 0], at: T([0.2, t1]), ease: 'snap' }, { bone: B.chest, back: true, at: T([t2, own]) });
      return perform(ctx, { body, arms: { [p.side]: [K(T, t1, lips, 'soft'), K(T, t2, lips), K(T, t2 + (own - t2) * 0.45, via), K(T, own, null)] } });
    },
  },

  fist_pump: {
    summary: 'Fist pump "yes!": the fist cocks up by the shoulder, then yanks down and back with the elbow driving past the hip, the body crunching forward and the head nodding hard; count pumps.',
    params: { side: SIDE, count: { type: 'number', default: 1, min: 1, desc: 'How many pumps.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.35 + 0.45 * cnt(p),
    loop: false,
    example: { op: 'gesture', kind: 'fist_pump', count: 2 },
    build(ctx, p) {
      intCount(ctx, p);
      const own = 1.35 + 0.45 * p.count, T = fit(ctx, p, own), s = SIDES[p.side], B = bodyOf(ctx);
      armOf(ctx, p.side, 'to pump');
      const cock = { up: V(s * 0.55, -0.45, 0.35), low: V(s * 0.05, 1, 0.15) };
      const yank = { up: V(s * 0.3, -0.85, -0.4), low: V(s * 0.1, 0.75, 0.8) };
      const keys = [], body = [], step = 0.45, t0 = 0.45;
      for (let i = 0; i < p.count; i++) {
        const t = t0 + i * step;
        keys.push(K(T, t, cock, i ? 'smooth' : 'soft'), K(T, t + 0.17, yank, 'reach'));
        if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(4), s * ctx.A(6), 0], at: T([t - 0.2, t]) }, { bone: B.chest, rotate: [ctx.A(10), -s * ctx.A(8), 0], at: T([t, t + 0.17]), ease: 'snap' });
        if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(6), 0, 0], at: T([t - 0.2, t]) }, { bone: B.head, rotate: [ctx.A(12), 0, 0], at: T([t + 0.02, t + 0.2]), ease: 'snap' });
        if (B.spine) body.push({ bone: B.spine, rotate: [ctx.A(6), 0, 0], at: T([t, t + 0.19]), ease: 'snap' });
      }
      const tEnd = t0 + (p.count - 1) * step + 0.17;
      keys.push(K(T, tEnd + 0.35, yank), K(T, own, null));
      for (const b of [B.chest, B.head, B.spine]) if (b) body.push({ bone: b, back: true, at: T([tEnd + 0.3, own]) });
      return perform(ctx, { body, arms: { [p.side]: keys } });
    },
  },

  // ---------------------------------------------------------------- conversation loops and attitude
  talk: {
    summary: 'Talk / gesticulate (loops): the hands explain in front of the body: an open palm offered out, a couple of beats of emphasis, a hand to the chest ("me"), a raised finger, a spread of both hands; the head nods with the words and tilts, the chest turns toward the busy hand, the jaw moves if there is one.',
    params: { hands: { type: 'enum', enum: ['both', 'R', 'L'], default: 'both', desc: 'Which hands talk (the other keeps the base clip\'s arm).' }, jaw: { type: 'bool', default: true, desc: 'false: leave the jaw alone (a closed mouth, or rigid mouth parts).' }, arms: ARMS, head: HEAD },
    duration: 4.0,
    loop: true,
    example: { op: 'gesture', kind: 'talk', into: 'idle' },
    build(ctx, p) {
      const own = 4.0, { reps, L } = loopFit(ctx, p, own), B = bodyOf(ctx);
      const sides = p.hands === 'both' ? ['R', 'L'] : [p.hands];
      const arms = {}, body = [];
      const jit = (k) => ctx.rand(k) * 0.08;
      for (const side of sides) {
        const s = SIDES[side], A = armOf(ctx, side, 'to talk with');
        const ready = { up: V(s * 0.22, -1, 0.12), low: V(s * 0.12, -0.12, 1), hand: V(s * 0.06, 0.05, 1), roll: -s * 30 };
        const open = { up: V(s * 0.4, -0.88, 0.25), low: V(s * 0.62, 0.08, 0.78), hand: V(s * 0.65, 0.25, 0.7), roll: -s * 75 };
        const beatUp = { up: V(s * 0.28, -0.88, 0.32), low: V(s * 0.1, 0.28, 0.95), hand: V(s * 0.05, 0.45, 0.9), roll: -s * 15 };
        const beatDn = { up: V(s * 0.26, -0.92, 0.28), low: V(s * 0.1, -0.04, 1), hand: V(s * 0.05, -0.2, 1), roll: -s * 15 };
        const finger = { up: V(s * 0.45, -0.6, 0.5), low: V(s * 0.12, 1, 0.3), hand: V(s * 0.05, 1, 0.2), roll: 0 };
        const me = { tip: trunkPt(ctx, 0.82, -s * 0.03, 0.004), hand: V(-s * 0.9, 0.3, -0.2), elbow: V(s * 1, -0.6, 0.2) };
        const spread = { up: V(s * 0.45, -0.85, 0.15), low: V(s * 0.85, 0.05, 0.5), hand: V(s * 0.85, 0.2, 0.45), roll: -s * 85 };
        // the two hands take turns (the R hand leads; the L hand answers a beat later)
        const seq = side === 'R'
          ? [[0.45, open, 'soft'], [0.95, ready], [1.25, beatUp], [1.42, beatDn, 'in'], [1.62, beatUp], [1.8, beatDn, 'in'], [2.25, ready], [2.75, finger, 'soft'], [3.25, finger], [3.55, spread, 'soft'], [own, ready]]
          : [[0.7, ready], [1.15, open, 'soft'], [1.8, ready], [2.35, me, 'soft'], [2.9, me], [3.55, spread, 'soft'], [own, ready]];
        const keys = [];
        for (let r = 0; r < reps; r++) {
          if (r === 0 && ctx.loop) keys.push({ t: 0, pose: ready });
          for (const [t, pose, ease] of seq) keys.push({ t: L(r, t === own ? t : t + jit(`${side}${t}${r % 2}`)), pose: !ctx.loop && r === reps - 1 && t === own ? null : pose, ease: ease || 'smooth' });
        }
        arms[side] = keys;
        void A;
      }
      // the head nods with the words (whole cycles per loop), tilts toward the busy hand, back at the loop point
      for (let r = 0; r < reps; r++) {
        if (B.head) body.push({ bone: B.head, rotate: [ctx.A(3), -ctx.A(6), ctx.A(5)], at: [L(r, 0.3), L(r, 0.8)] }, { bone: B.head, rotate: [ctx.A(5), 0, 0], at: [L(r, 1.2), L(r, 1.5)], ease: 'snap' },
          { bone: B.head, rotate: [-ctx.A(3), ctx.A(7), -ctx.A(6)], at: [L(r, 2.2), L(r, 2.7)] }, { bone: B.head, rotate: [ctx.A(2), 0, ctx.A(2)], at: [L(r, 3.3), L(r, 3.6)] }, { bone: B.head, back: true, at: [L(r, 3.6), L(r, own)] });
        if (B.chest) body.push({ bone: B.chest, rotate: [0, -ctx.A(5), ctx.A(1.5)], at: [L(r, 0.2), L(r, 0.7)] }, { bone: B.chest, rotate: [ctx.A(2), ctx.A(4), 0], at: [L(r, 2.0), L(r, 2.6)] }, { bone: B.chest, back: true, at: [L(r, 3.4), L(r, own)] });
      }
      const wig = (h) => Math.max(1, Math.round(h * ctx.D)) / ctx.D;
      if (B.head) body.push({ bone: B.head, wiggle: { rotate: [ctx.A(2.2), ctx.A(0.8), 0], hz: wig(2.3), fade: 0 }, at: [0, ctx.D] });
      // the mouth only OPENS: a held opening with a flutter that never reaches past closed (swinging both ways drove a
      // lower beak up into the upper one). Played once, opening and flutter fade in and out together.
      if (B.jaw && p.jaw !== false) {
        const fade = ctx.loop ? 0 : 0.2;
        body.push({ bone: B.jaw, rotate: [ctx.A(4.5), 0, 0], at: ctx.loop ? 0 : [0, fade] }, { bone: B.jaw, wiggle: { rotate: [ctx.A(3), 0, 0], hz: wig(4.5), fade }, at: [0, ctx.D] }, { bone: B.jaw, wiggle: { rotate: [ctx.A(1.5), 0, 0], hz: wig(2.9), phase: 60, fade }, at: [0, ctx.D] });
        if (!ctx.loop) body.push({ bone: B.jaw, back: true, at: [ctx.D - fade, ctx.D] });
      }
      return perform(ctx, { body, arms });
    },
  },

  listen: {
    summary: 'Listen (loops): the head tilts one way with interest, gives a couple of small nods, tilts the other way, a single nod; the chest leans in a little and breathes. Head and chest only, so it works on four-legged rigs too.',
    params: { head: HEAD },
    duration: 4.0,
    loop: true,
    example: { op: 'gesture', kind: 'listen', into: 'idle' },
    build(ctx, p) {
      const own = 4.0, { reps, L } = loopFit(ctx, p, own), B = bodyOf(ctx), head = headOf(ctx, 'to listen with', ['neck']);
      const beats = [], s = ctx.rand('tilt') < 0 ? -1 : 1;
      for (let r = 0; r < reps; r++) {
        beats.push({ bone: head, rotate: [ctx.A(2), s * ctx.A(4), s * ctx.A(11)], at: [L(r, 0.15), L(r, 0.75)] });
        beats.push({ bone: head, rotate: [ctx.A(9), s * ctx.A(3), s * ctx.A(9)], at: [L(r, 1.1), L(r, 1.32)], ease: 'snap' }, { bone: head, rotate: [ctx.A(1), s * ctx.A(3), s * ctx.A(9)], at: [L(r, 1.32), L(r, 1.58)] });
        beats.push({ bone: head, rotate: [ctx.A(7), s * ctx.A(3), s * ctx.A(8)], at: [L(r, 1.58), L(r, 1.78)], ease: 'snap' }, { bone: head, rotate: [0, s * ctx.A(2), s * ctx.A(8)], at: [L(r, 1.78), L(r, 2.05)] });
        beats.push({ bone: head, rotate: [-ctx.A(1), -s * ctx.A(5), -s * ctx.A(9)], at: [L(r, 2.3), L(r, 2.95)] });
        beats.push({ bone: head, rotate: [ctx.A(8), -s * ctx.A(4), -s * ctx.A(6)], at: [L(r, 3.15), L(r, 3.38)], ease: 'snap' }, { bone: head, back: true, at: [L(r, 3.38), L(r, own)] });
        if (B.neck && B.neck !== head) beats.push({ bone: B.neck, rotate: [ctx.A(2), s * ctx.A(2), s * ctx.A(3)], at: [L(r, 0.25), L(r, 0.9)] }, { bone: B.neck, rotate: [ctx.A(1), -s * ctx.A(2), -s * ctx.A(3)], at: [L(r, 2.4), L(r, 3.1)] }, { bone: B.neck, back: true, at: [L(r, 3.3), L(r, own)] });
      }
      if (B.chest && B.chest !== head) beats.push({ bone: B.chest, rotate: [ctx.A(3), 0, 0], at: 0, note: 'leans in a touch' }, { bone: B.chest, wiggle: { rotate: [ctx.A(1.5), 0, 0], hz: loopHz(ctx, 0.3), fade: 0 }, at: [0, ctx.D], note: 'breathing' });
      return ctx.beats(beats);
    },
  },

  arms_crossed: {
    summary: 'Arms crossed (loops): the forearms fold across the chest, one over the other with the hands tucked by the opposite upper arms; an impatient toe tap, a sideways glance, a breath; a stern or bored wait.',
    params: { side: { type: 'enum', enum: ['R', 'L'], default: 'R', desc: 'Which forearm is on top.' }, tap: { type: 'bool', default: true, desc: 'Tap a foot (only on a standing base, not a walk).' }, arms: ARMS, head: HEAD },
    duration: 3.0,
    loop: true,
    example: { op: 'gesture', kind: 'arms_crossed', into: 'idle' },
    build(ctx, p) {
      const own = 3.0, { reps, L } = loopFit(ctx, p, own), B = bodyOf(ctx), top = p.side, bot = other(top);
      const AR = { L: armOf(ctx, 'L', 'to cross'), R: armOf(ctx, 'R', 'to cross') };
      const arms = {}, body = [];
      for (const side of [top, bot]) {
        const s = SIDES[side], A = AR[side], O = AR[other(side)], isTop = side === top;
        const sw = Math.abs(ctx.head(O.up)[0] - ctx.head(B.chest || B.spine || B.hips)[0]) / ctx.size;
        const rf = fleshR(ctx, A.lo, ctx.size * 0.018) / ctx.size;
        // the top forearm lies in front of the bottom one (a forearm's thickness further out, a little higher); the
        // hands tuck by the opposite upper arm
        const pose = { tip: trunkPt(ctx, isTop ? 0.66 : 0.6, -s * sw * 0.95, isTop ? rf * 2.6 + 0.012 : 0.01, -s * sw * 0.5), palm: isTop ? 0.7 : 0.55, hand: V(-s * 0.9, isTop ? 0.15 : 0.25, isTop ? -0.35 : -0.45), elbow: V(s * 0.85, -0.9, isTop ? 0.45 : 0.25) };
        arms[side] = ctx.loop ? [{ t: 0, pose }, { t: ctx.D, pose }] : [{ t: L(0, 0.55), pose, ease: 'soft' }, { t: L(reps - 1, own - 0.5), pose }, { t: ctx.D, pose: null }];
      }
      for (let r = 0; r < reps; r++) {
        if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(3), ctx.A(14), ctx.A(3)], at: [L(r, 0.9), L(r, 1.15)], ease: 'snap', note: 'a sideways glance' }, { bone: B.head, rotate: [-ctx.A(4), 0, 0], at: [L(r, 1.6), L(r, 1.9)] }, { bone: B.head, back: true, at: [L(r, 2.4), L(r, own)] });
        if (B.chest) body.push({ bone: B.chest, rotate: [-ctx.A(4), 0, 0], at: [L(r, 1.5), L(r, 2.0)], note: 'a breath' }, { bone: B.chest, back: true, at: [L(r, 2.1), L(r, own)] });
      }
      // an impatient toe tap: the foot lifts its toes on the beat (whole taps per loop)
      const foot = ctx.find(`foot.${bot}`);
      if (p.tap && foot && feetPlanted(ctx)) {
        const n = Math.max(1, Math.round(ctx.D * 2.2)), P = ctx.D / n;
        for (let i = 0; i < n; i++) { const t = (i + 0.2) * P; body.push({ bone: foot, rotate: [-ctx.A(16), 0, 0], at: [t, t + P * 0.3] }, { bone: foot, back: true, at: [t + P * 0.3, t + P * 0.55], ease: 'in' }); }
      }
      return perform(ctx, { body, arms, order: [bot, top] });
    },
  },

  fist_shake: {
    summary: 'Shake a fist: the fist goes up above the head and shakes hard (an angry "curse you!" at the sky), the body leans in, the shoulder hunches, the head juts with the shakes and the other fist clenches low; then it drops.',
    params: { side: SIDE, hold: { type: 'number', default: 1.2, min: 0.3, desc: 'Seconds of shaking.' }, arm: ARM, head: HEAD },
    duration: (p) => 1.25 + p.hold,
    loop: false,
    example: { op: 'gesture', kind: 'fist_shake' },
    build(ctx, p) {
      const own = 1.25 + p.hold, T = fit(ctx, p, own), s = SIDES[p.side], o = other(p.side), so = -s, B = bodyOf(ctx);
      const A = armOf(ctx, p.side, 'to shake'), t1 = 0.5, t2 = t1 + p.hold; // (0.5 s up: into a walk the arm swing runs against the rise)
      // a FIST, not a wave: the elbow out and forward at shoulder height, the forearm up and leaning back over the
      // head, and the hand curled hard forward at the wrist (~100 deg: a stick hand hooked over reads as a clenched
      // fist; a straight one reads as a hello)
      const upP = { up: V(s * 0.6, 0.62, 0.5), low: V(-s * 0.1, 1, -0.3), hand: V(-s * 0.05, -0.1, 1), roll: -s * 20 };
      const arms = { [p.side]: [K(T, t1, upP, 'soft'), K(T, t2, upP), K(T, own, null)] };
      // the other fist clenched low and tense: elbow bent, forearm forward-down, the hand curled under
      if (hasArm(ctx, o)) { const clench = { up: V(so * 0.4, -1, -0.2), low: V(so * 0.12, -0.35, 0.93), hand: V(so * 0.05, -1, 0.05) }; arms[o] = [K(T, t1 + 0.1, clench, 'soft'), K(T, t2 + 0.1, clench), K(T, own, null)]; }
      const hz = T.hz(6.5), body = [];
      const extra = [{ bone: A.lo, wiggle: { rotate: [ctx.A(10), 0, ctx.A(5)], hz, noise: true, fade: T(0.08) }, at: T([t1 - 0.05, t2]), note: 'the fist shakes' }, { bone: A.up, wiggle: { rotate: [ctx.A(5), 0, ctx.A(3)], hz, noise: true, phase: 40, fade: T(0.08) }, at: T([t1, t2]) }];
      if (A.hand) extra.push({ bone: A.hand, wiggle: { rotate: [ctx.A(8), 0, 0], hz, noise: true, phase: 90, fade: T(0.06) }, at: T([t1, t2]) });
      const O = hasArm(ctx, o);
      if (O) extra.push({ bone: O.lo, wiggle: { rotate: [ctx.A(3), 0, ctx.A(2)], hz: T.hz(9), noise: true, phase: 30, fade: T(0.1) }, at: T([t1 + 0.1, t2]), note: 'the low fist trembles with tension' });
      if (A.shoulder) body.push({ bone: A.shoulder, rotate: [0, 0, s * ctx.A(14)], at: T([0.15, t1]), ease: 'snap' }, { bone: A.shoulder, back: true, at: T([t2, own]) });
      if (O?.shoulder) body.push({ bone: O.shoulder, rotate: [0, 0, so * ctx.A(8)], at: T([0.15, t1]) }, { bone: O.shoulder, back: true, at: T([t2, own]) });
      // a hunched lean in toward the target (spine and chest pitch forward) while the head and neck crane UP at the
      // fist: the body says 'come on then', the face says 'curse you'
      if (B.spine) body.push({ bone: B.spine, rotate: [ctx.A(8), s * ctx.A(4), 0], at: T([0.1, t1]), ease: 'snap' }, { bone: B.spine, back: true, at: T([t2, own]) });
      if (B.chest) body.push({ bone: B.chest, rotate: [ctx.A(14), s * ctx.A(10), 0], at: T([0.1, t1]), ease: 'snap' }, { bone: B.chest, wiggle: { rotate: [ctx.A(1.5), ctx.A(1.5), 0], hz, noise: true }, at: T([t1, t2]) }, { bone: B.chest, back: true, at: T([t2, own]) });
      if (B.neck) body.push({ bone: B.neck, rotate: [-ctx.A(12), s * ctx.A(6), 0], at: T([0.15, t1 + 0.05]) }, { bone: B.neck, back: true, at: T([t2, own]) });
      if (B.head) body.push({ bone: B.head, rotate: [-ctx.A(34), s * ctx.A(16), -s * ctx.A(8)], at: T([0.15, t1 + 0.05]), ease: 'snap', note: 'glares up at the fist' }, { bone: B.head, wiggle: { rotate: [ctx.A(4), 0, ctx.A(2)], hz, noise: true, phase: 120 }, at: T([t1, t2]) }, { bone: B.head, back: true, at: T([t2, own]) });
      if (B.jaw) body.push({ bone: B.jaw, wiggle: { rotate: [ctx.A(6), 0, 0], hz: T.hz(5), noise: true }, at: T([t1, t2]) });
      return perform(ctx, { body, arms, extra });
    },
  },
});
export default KINDS;
// the performer and its helpers, for other families that pose arms (goblin fidgets, organic...)
export { perform, fit, loopFit, armOf, hasArm, bodyOf, headOf, headPts, trunkPt, trunkFlesh, crouch, V, K, EASE, eulerXYZ, arc, SIDE, ARM, ARMS, HEAD };
