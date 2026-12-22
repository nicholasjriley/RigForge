// gesture family: ground - what happens where feet (and wheels) meet the ground: prints in mud and snow, dust puffs,
// mud clods, puddle splashes, sinking into mud, squashing shoes, skid marks, heavy thuds, grass that springs back.
// (Kind format and ctx helpers: core/gestures/index.js; beats: core/beats.js.)
//
// Every kind here reads the STEPS of a clip (into:'walk'): for each foot, when it touches down, when it lifts, where
// it is planted, which way it points, and how fast the ground slides under it. Two kinds of walk:
//  - in place (procedural_clip walk/trot, gait_clip without travel): the body stays put and the planted foot slides
//    BACK. The ground is a treadmill: prints, puffs and clods ride backwards at the stance speed, so a print stays
//    under the foot that made it and then trails away behind, exactly as if the character were walking forward.
//    (scroll:false keeps them where they were made instead.)
//  - travelling (gait_clip travel:true, any clip with root motion): a planted foot is still in the world; prints stay
//    where they were made, in world space (fx bones with no parent do not ride the root).
// Effects that outlive one loop (a trail of prints) use lanes: identical fx bones that take turns, written over
// three loops and cropped to the middle one (ctx.beats wrap), so the loop is seamless.
import { add, sub, scale, norm, len, dist, dot, cross, quatRotate, quatInv, quatAxisAngle, quatFromEuler, r4, rv } from '../math.js';
import { clipSampler } from '../anim.js';
import { sortBones } from '../skeleton.js';

const G = 9.81;
const UP = [0, 1, 0];
const hz = (v) => [v[0], 0, v[2]];
// a quaternion -> the XYZ euler degrees the beats take (quatFromEuler's order; three.js 'XYZ')
function eulerOf([x, y, z, w]) {
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w), m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  const [rx, rz] = Math.abs(m13) < 0.9999999 ? [Math.atan2(-m23, m33), Math.atan2(-m12, m11)] : [Math.atan2(m32, m22), 0];
  return rv([rx, ry, rz].map((a) => a * 180 / Math.PI));
}

// ---------------------------------------------------------------- finding feet
// an effect bone that is also a control: the flesh auto-skinning skips controls but not fx bones, so an fx bone
// standing on the floor next to a foot steals some of the foot's skin (check: 'owned by thud_ring 17%'). Marking it
// a control keeps the skin on the body (controls: never skinned, ignore root motion, like fx).
const fxb = (ctx, name, opts) => { const b = ctx.fxBone(name, opts); ctx.bone(b).control = true; return b; };
const isLeaf = (ctx, n) => !ctx.children(n).length;
const leafTip = (ctx, n) => { let b = n; for (;;) { const k = ctx.children(b).filter((c) => !ctx.bone(c).fx && !ctx.bone(c).control); if (!k.length) return b; b = k[0]; } };
const rigList = (ctx) => { const ns = ctx.bones().filter((n) => !ctx.bone(n).fx); return ns.slice(0, 24).join(', ') + (ns.length > 24 ? '...' : ''); };

// a clip's loop length (procedural clips have no .duration: ask the sampler, as the gesture op does)
const clipLen = (ctx, clip) => clip.duration || clipSampler(clip, sortBones(ctx.state.bones)).duration || ctx.D;
function needClip(ctx, kind) {
  const clip = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
  if (!clip) throw new Error(`gesture ${kind}: layer it onto a walk: into:"walk" (make one first: procedural_clip {kind:"walk"} on a humanoid, {kind:"trot"} on a quadruped, or gait_clip on IK legs). Clips here: ${ctx.state.clips.map((c) => c.name).join(', ') || 'none'}`);
  return clip;
}

// sole model of one foot: the bone that carries it, its leaf tip (toes), and bind points for heel / ball / toe
function soleOf(ctx, f) {
  const tip = leafTip(ctx, f), fl = ctx.floor;
  const fb = ctx.bone(f), tb = ctx.bone(tip);
  const rad = (n) => { const s = (ctx.state.shapes || []).find((x) => x.bone === n && x.kind === 'capsule'); return s ? Math.max(...[].concat(s.radius)) : Math.max(0.012, ctx.length(n) * 0.3); };
  const toe = tb.tail, heel0 = fb.head;
  let fwd = hz(sub(toe, heel0));
  if (len(fwd) < 1e-4) fwd = [0, 0, 1];
  fwd = norm(fwd);
  const rf = rad(f), rt = rad(tip);
  // a plantigrade foot (shoe, bare foot): the sole runs from under the ankle to the toe tip. A digitigrade leg
  // (dog hind leg: the "foot" head is a hock high off the ground) walks on its toes: the sole is just the tip.
  const plant = heel0[1] - fl < Math.max(0.12, dist(heel0, toe) * 0.6) && f !== tip;
  const heel = plant ? add([heel0[0], fl, heel0[2]], scale(fwd, -rf * 0.9)) : add([toe[0], fl, toe[2]], scale(fwd, -rt * 2.2));
  const toeP = add([toe[0], fl, toe[2]], scale(fwd, rt * 0.9));
  const width = plant ? Math.max(rf, rt) * 2.9 : rt * 3.2;
  return { foot: f, tip, heel, toe: toeP, heelBone: plant ? f : tip, toeBone: tip, length: dist(heel, toeP), width, plant, side: Math.sign(ctx.head(f)[0]) || 1 };
}

// the feet of this rig that touch the ground in `clip`
function findFeet(ctx, kind, clip, want) {
  if (want?.length) return want.map((n) => {
    const b = ctx.find(n);
    if (!b) throw new Error(`gesture ${kind}.feet: no bone '${n}'; this rig has ${rigList(ctx)}`);
    return b;
  });
  const W = [0, 0.25, 0.5, 0.75].map((x) => ctx.world(clip, x * clipLen(ctx, clip)));
  const lowest = (n) => Math.min(...W.map((w) => ctx.at(w, `${leafTip(ctx, n)}.tail`)[1]));
  const reaches = (n) => lowest(n) - ctx.floor < 0.06 * ctx.size;
  let feet = [];
  // many-legged rigs (spider, crab, insect: chains leg<i>_<k>.L/R): every chain's TIP is a foot (the role finder
  // used to pick leg1_1.L, the first segment of one leg, which barely moves, so a spider "never lifted its feet")
  const chains = new Map();
  for (const n of ctx.bones()) { const m = /^leg(\d+)_(\d+)\.(L|R)$/.exec(n); if (m) { const k = `${m[1]}.${m[3]}`, seg = +m[2]; if (!chains.has(k) || seg > chains.get(k).seg) chains.set(k, { n, seg }); } }
  if (chains.size >= 4) feet = [...chains.values()].map((c) => leafTip(ctx, c.n)).filter((n, i, a) => a.indexOf(n) === i);
  if (!feet.length) for (const r of ['foot.L', 'foot.R']) { const b = ctx.has(r) ? r : ctx.find(r); if (b && !feet.includes(b)) feet.push(b); }
  for (const r of ['hand.L', 'hand.R']) if (ctx.has(r) && reaches(r)) feet.push(r); // front paws of a quadruped
  if (!feet.length) feet = ctx.bones().filter((n) => /foot|toe|paw|hoof|shin|leg/i.test(n) && isLeaf(ctx, n) && !ctx.bone(n).fx && reaches(n));
  // drop a bone whose ancestor is already a foot (toes under a foot)
  feet = feet.filter((n) => !feet.some((m) => m !== n && ancestors(ctx, n).includes(m)));
  feet = feet.filter(reaches);
  if (!feet.length) throw new Error(`gesture ${kind}: found no feet that touch the ground in '${clip.name}' (looked for foot.L/R, front paws hand.L/R, and foot/toe/paw/hoof leaf bones); this rig has ${rigList(ctx)}. Name them with the feet param.`);
  return feet;
}
// feet that stand on the floor in the bind pose (both feet of a biped, all four paws of a quadruped)
function standingFeet(ctx) {
  const out = [];
  for (const r of ['foot.L', 'foot.R', 'hand.L', 'hand.R']) {
    const b = ctx.has(r) ? r : r.startsWith('foot') ? ctx.find(r) : null;
    if (b && !out.includes(b) && ctx.tail(leafTip(ctx, b))[1] - ctx.floor < 0.06 * ctx.size) out.push(b);
  }
  return out;
}
function ancestors(ctx, n) { const out = []; for (let b = ctx.bone(n)?.parent; b; b = ctx.bone(b)?.parent) out.push(b); return out; }

// world sole points of every foot at every frame of the clip: {D, dt, n, frames: [{heel, toe, mid, low}] per foot}
function sampleSoles(ctx, clip, soles, fps = 60) {
  const D = clipLen(ctx, clip), n = Math.max(16, Math.round(D * fps)), dt = D / n;
  const per = soles.map(() => []);
  const root = ctx.find('hips', 'root', 'pelvis', 'body', 'spine');
  const rootP = [];
  for (let i = 0; i <= n; i++) {
    const W = ctx.world(clip, i * dt);
    if (root) rootP.push(W.get(root).p);
    soles.forEach((s, k) => {
      const heel = ctx.at(W, { at: `${s.heelBone}.head`, offset: sub(s.heel, ctx.head(s.heelBone)) });
      const toe = ctx.at(W, { at: `${s.toeBone}.head`, offset: sub(s.toe, ctx.head(s.toeBone)) });
      const tipT = ctx.at(W, `${s.toeBone}.tail`), ball = ctx.at(W, `${s.foot}.tail`);
      per[k].push({ heel, toe, mid: s.plant ? scale(add(heel, toe), 0.5) : toe, low: Math.min(heel[1], toe[1], tipT[1], ball[1]) });
    });
  }
  const travel = rootP.length ? dist(hz(rootP[0]), hz(rootP[n])) : 0;
  return { D, n, dt, per, travelling: travel > 0.03 * ctx.size, delta: rootP.length ? hz(sub(rootP[n], rootP[0])) : [0, 0, 0] };
}

// the steps of each foot: [{t0 touchdown, t1 lift-off, tm, p (sole centre on the floor at touchdown), fwd, u (ground
// velocity under the foot, m/s: zero when the body travels), toeLift (toe tip at lift-off), stance}]
function footSteps(ctx, clip, soles, { scroll = true } = {}) {
  const S = sampleSoles(ctx, clip, soles);
  const { D, n, dt } = S;
  const bodyFwd = norm(soles.reduce((a, s) => add(a, sub(s.toe, s.heel)), [0, 0, 0]).map((v, i) => (i === 1 ? 0 : v))) ;
  return soles.map((s, k) => {
    const F = S.per[k];
    const lows = F.slice(0, n).map((f) => f.low), lo = Math.min(...lows), hi = Math.max(...lows);
    // a foot that never lifts (an idle, a pose) takes no steps: readSteps says so instead of inventing contacts
    if (hi - lo < LIFT * ctx.size) return [];
    const thr = lo + Math.max(0.004, 0.3 * (hi - lo));
    // positions round the loop: a travelling clip ends one cycle (delta) ahead, so wrap with that shift
    const Dl = S.travelling ? S.delta : [0, 0, 0];
    const at = (i) => (i < 0 ? sub(F[i + n].mid, Dl) : i >= n ? add(F[i - n].mid, Dl) : F[i].mid);
    const vel = (i) => scale(hz(sub(at(i + 1), at(i - 1))), 1 / (2 * dt));
    const V = Array.from({ length: n }, (_, i) => vel(i));
    const along = V.map((v) => dot(v, bodyFwd)), speed = V.map(len);
    const vmax = Math.max(1e-6, ...speed), amax = Math.max(1e-6, ...along.map(Math.abs));
    const on = Array.from({ length: n }, (_, i) => lows[i] <= thr && (S.travelling ? speed[i] < 0.3 * vmax : along[i] < -0.12 * amax));
    // runs on the circle of frames; close gaps of 1-2 frames
    for (let i = 0; i < n; i++) if (!on[i] && on[(i - 1 + n) % n] && (on[(i + 1) % n] || on[(i + 2) % n])) on[i] = true;
    const runs = [];
    if (on.every(Boolean)) runs.push([0, n - 1]);
    else {
      let start = on.findIndex((x, i) => x && !on[(i - 1 + n) % n]);
      if (start >= 0) for (let c = 0, i = start; c < n; c++, i = (i + 1) % n) {
        if (on[i] && !on[(i - 1 + n) % n]) runs.push([i, i]);
        else if (on[i] && runs.length) runs.at(-1)[1] = i;
      }
    }
    const steps = runs.map(([a, b]) => { const L = ((b - a + n) % n) + 1; return { i0: a, L }; }).filter((r) => r.L >= 3);
    return steps.map(({ i0, L }) => {
      const i1 = i0 + L - 1, f0 = F[i0 % n], f1 = F[i1 % n], fm = F[(i0 + (L >> 1)) % n];
      const t0 = i0 * dt, stance = (L - 1) * dt;
      let u = S.travelling || !scroll ? [0, 0, 0] : scale(hz(sub(f1.mid, f0.mid)), 1 / Math.max(dt, stance));
      const fwdv = hz(sub(fm.toe, fm.heel));
      let low = Infinity; for (let j = i0; j <= i1; j++) low = Math.min(low, F[j % n].low);
      return { foot: s.foot, sole: s, t0: r4(t0), t1: r4(t0 + stance), stance: r4(stance), p: rv([f0.mid[0], ctx.floor, f0.mid[2]]),
        fwd: rv(len(fwdv) > 1e-5 ? norm(fwdv) : [0, 0, 1]), u: rv(u), toeLift: rv(i1 >= n ? add(f1.toe, Dl) : f1.toe), heelLand: rv(f0.heel), low: r4(low), D, travel: S.travelling ? rv(S.delta) : null };
    });
  });
}

// all steps of all feet, sorted by touchdown, with their loop length
// opts.life: how long this kind's longest effect lives; when the user gave no duration and that is longer than one
// loop of the walk, the clip becomes the fewest whole loops (at most 4) that hold it, so a trail really trails
function readSteps(ctx, kind, p, opts = {}) {
  const clip = needClip(ctx, kind);
  const Dw = clipLen(ctx, clip);
  if (opts.life && p.duration == null && clip.loop !== false && opts.life > ctx.D - 0.04) {
    const n = Math.min(4, Math.ceil((opts.life + 0.04) / Dw - 1e-6));
    if (n > Math.round(ctx.D / Dw)) { ctx.D = r4(n * Dw); ctx.note(`${kind}: the clip is now ${n} loops of '${clip.name}' (${ctx.D} s, it plays the same) so the trail lasts ${r4(Math.min(opts.life, ctx.D - 0.04))} s; give duration: ${r4(Dw)} to keep one loop`); }
  }
  setSpan(ctx, false); // step effects are written over three loops (ctx.beats wrap)
  const feet = findFeet(ctx, kind, clip, p.feet);
  const soles = feet.map((f) => soleOf(ctx, f));
  const per = footSteps(ctx, clip, soles, opts);
  const still = feet.filter((f, i) => !per[i].length);
  if (still.length === feet.length) throw new Error(`gesture ${kind}: clip '${clip.name}' has no steps (the feet ${feet.join(', ')} never lift and plant); layer it into a walk: procedural_clip {kind:"walk"} (or "trot" on a quadruped), or gait_clip on IK legs, then into:"walk". If this rig's motion slides its feet instead of planting them (a procedural scuttle, swim or slither), ground effects cannot go on it: skip them`);
  if (still.length) ctx.warn(`${kind}: ${still.join(', ')} never lift in '${clip.name}': no effects under them`);
  // the clip may be several loops of the walk (duration: 3 loops for a longer trail): the steps repeat every loop
  const reps = Math.max(1, Math.round(ctx.D / Dw));
  const all = per.flat().flatMap((s) => Array.from({ length: reps }, (_, j) => ({ ...s, t0: r4(s.t0 + j * Dw), t1: r4(s.t1 + j * Dw), ...(s.travel ? { travel: s.travel } : {}), rep: j }))).sort((a, b) => a.t0 - b.t0);
  // the ground: where the soles actually are while planted (a procedural walk may push the toes a little below y=0)
  // (the rig's floor: a procedural walk may push the toes a little below it, but the ground is where the rig stands)
  const ground = r4(ctx.floor);
  for (const s of all) s.p = [s.p[0], ground, s.p[2]];
  if (Math.abs(ctx.D - reps * Dw) > 1e-3) ctx.warn(`${kind}: the clip is ${r4(ctx.D)} s, not a whole number of '${clip.name}' loops (${r4(Dw)} s): the steps will jump at the loop; use duration ${r4(reps * Dw)}`);
  return { clip, feet: feet.filter((f) => !still.includes(f)), soles: soles.filter((x) => !still.includes(x.foot)), steps: all, perFoot: per.filter((x) => x.length), ground };
}

// every occurrence of a step in the wrap span [0, 3D) (and the ones just before, whose effects are still running)
function occurrences(ctx, steps, life) {
  if (ONE) return steps.map((s, si) => ({ ...s, si, k: 0, T: s.t0, off: [0, 0, 0] })); // a one-shot: each step once
  const D = ctx.D, out = [];
  const back = Math.ceil(life / D) + 1;
  steps.forEach((s, si) => { for (let k = -back; k < 3; k++) { const T = s.t0 + k * D; if (T + life < 0 || T >= 3 * D) continue; out.push({ ...s, si, k, T, off: rv(scale(s.travel || [0, 0, 0], k - 1)) }); } });
  return out;
}

// a flat 2D outline -> an extrude solid lying on the floor. pts: [[right, forward], ...] metres, in the frame of a
// print pointing along fwd; turned into world XZ (the extrude lies flat with rotation [90,0,0]: local X -> world X,
// local Y -> world Z)
function flatPiece(ctx, bone, name, center, fwd, pts, { y = 0.0015, depth = 0.003, color, material = 'matte', rough, opacity } = {}) {
  const right = [-fwd[2], 0, fwd[0]];
  const prof = pts.map(([r, f]) => { const w = add(scale(right, r), scale(fwd, f)); return [r4(w[0]), r4(w[2])]; });
  return ctx.part(bone, { name, kind: 'extrude', center: [center[0], center[1] + y, center[2]], profile: prof, depth, rotation: [90, 0, 0], color, material: material === 'wet' ? 'matte' : material, ...(material === 'wet' ? { rough: 0.62 } : rough != null ? { rough } : {}), ...(opacity != null ? { opacity } : {}) });
}
const oval = (cx, cy, rx, ry, n = 14) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
// a shoe sole outline (length L, width W; side +1 = left foot): heel, waist, wide ball, round toe set to the inside
function shoeOutline(L, W, side) {
  const half = (y) => { // half width at y in [-0.5, 0.5] (fraction of L)
    const k = [[-0.5, 0.0], [-0.47, 0.2], [-0.42, 0.3], [-0.3, 0.33], [-0.1, 0.28], [0.08, 0.36], [0.22, 0.44], [0.34, 0.44], [0.42, 0.38], [0.47, 0.26], [0.5, 0.0]];
    for (let i = 1; i < k.length; i++) if (y <= k[i][0]) { const u = (y - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * u; }
    return 0;
  };
  const N = 16, ys = Array.from({ length: N + 1 }, (_, i) => -0.5 + i / N);
  const inside = -side; // the big toe side (left foot: towards +right... the inside of a left foot is its right)
  const R = ys.map((y) => [half(y) * W * (1 + 0.12 * inside * Math.max(0, y)), y * L]);
  const Lf = ys.slice().reverse().map((y) => [-half(y) * W * (1 - 0.12 * inside * Math.max(0, y)), y * L]);
  return [...R.slice(1, -1), ...Lf.slice(0, -1)].map(([x, y]) => [x + inside * 0.04 * W * Math.max(0, y / L), y]);
}

// a squished-out rim: the outline pushed out by a lumpy, seeded amount (mud oozes out unevenly)
function lumpy(pts, amt, seed) {
  const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
  return pts.map((q, i) => { const d = [q[0] - c[0], q[1] - c[1]], l = Math.hypot(...d) || 1, k = amt * (0.55 + 0.45 * Math.sin(i * 2.3 + seed) * Math.sin(i * 0.9 + seed * 1.7)); return [q[0] + (d[0] / l) * k, q[1] + (d[1] / l) * k]; });
}
// print geometry on lane bone b at c (world floor point), pointing along fwd
// col.lift: the rim is a raised ridge this tall (snow: a crumbly lip lit on top and shaded on its sides) and the print
// lies on top of it; col.wall: a band of this colour just inside the rim (the shaded inner wall of the hole)
function printParts(ctx, b, style, sole, c, fwd, col0) {
  const L = sole.length, Wd = sole.width, up = col0.lift || 0;
  const parts = [];
  // every piece but the rim is raised by the lift; the rim grows down to the ground
  const flatPiece2 = (cx, bb, name, cc, ff, pts, o) => (name === 'print_rim' ? flatPiece(cx, bb, name, cc, ff, pts, { ...o, y: (0.0016 + up) / 2, depth: 0.0016 + up }) : flatPiece(cx, bb, name, cc, ff, pts, { ...o, y: o.y + up }));
  const col = col0;
  if (col.wall) parts.push(flatPiece2(ctx, b, 'print_wall', c, fwd, style === 'shoe' ? shoeOutline(L * 1.1, Wd * 1.22, sole.side) : style === 'hole' ? oval(0, 0, Wd * 0.68, L * 0.48, 18) : oval(0, 0, Math.max(Wd, L * 0.5) * 0.62, Math.max(Wd, L * 0.5) * 0.66, 16), { y: 0.0019, depth: 0.0004, color: col.wall, material: 'matte' }));
  if (style === 'hole') { // a hole left in deep mud: a squished-out lumpy lip round a dark pit, darkest in the middle
    parts.push(flatPiece2(ctx, b, 'print_rim', c, fwd, lumpy(oval(0, 0, Wd * 0.8, L * 0.56, 18), Wd * 0.22, sole.side * 3), { y: 0.0008, depth: 0.0016, color: col.rim, material: 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print', c, fwd, oval(0, 0, Wd * 0.58, L * 0.44, 18), { y: 0.0016, depth: 0.0018, color: col.dent, material: 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print_deep', c, fwd, lumpy(oval(0, 0.03 * L, Wd * 0.36, L * 0.3, 14), Wd * 0.05, sole.side), { y: 0.0026, depth: 0.0006, color: col.deep, material: 'matte' }));
    return parts;
  }
  if (style === 'shoe') {
    parts.push(flatPiece2(ctx, b, 'print_rim', c, fwd, lumpy(shoeOutline(L * 1.04, Wd * 1.1, sole.side), Wd * 0.2, sole.side * 3), { y: 0.0008, depth: 0.0016, color: col.rim, material: 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print', c, fwd, shoeOutline(L, Wd, sole.side), { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' }));
    for (let i = 0; i < 4; i++) { const y = (0.08 + i * 0.1) * L, w = Wd * 0.3; parts.push(flatPiece2(ctx, b, 'print_tread', c, fwd, [[-w, y - 0.012 * L], [w, y - 0.012 * L], [w, y + 0.012 * L], [-w, y + 0.012 * L]], { y: 0.0026, depth: 0.0006, color: col.deep, material: 'matte' })); }
    parts.push(flatPiece2(ctx, b, 'print_heel', c, fwd, oval(0, -0.36 * L, Wd * 0.22, L * 0.1, 12), { y: 0.0026, depth: 0.0006, color: col.deep, material: 'matte' }));
  } else if (style === 'bare') {
    parts.push(flatPiece2(ctx, b, 'print_rim', c, fwd, oval(0, -0.05 * L, Wd * 0.62, L * 0.5, 18), { y: 0.0008, depth: 0.0016, color: col.rim }));
    parts.push(flatPiece2(ctx, b, 'print_heel', c, fwd, oval(0, -0.3 * L, Wd * 0.3, L * 0.17), { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print_ball', c, fwd, oval(sole.side * -0.04 * Wd, 0.12 * L, Wd * 0.44, L * 0.15), { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print_arch', c, fwd, [[sole.side * 0.25 * Wd, -0.2 * L], [sole.side * 0.38 * Wd, 0.02 * L], [sole.side * 0.1 * Wd, 0.02 * L], [sole.side * 0.02 * Wd, -0.2 * L]], { y: 0.0016, depth: 0.0018, color: col.dent }));
    for (let i = 0; i < 5; i++) { const x = (-0.36 + i * 0.18) * Wd * -sole.side, y = (0.36 - Math.abs(i - (sole.side > 0 ? 4 : 0)) * 0.012 - (i === (sole.side > 0 ? 4 : 0) ? -0.02 : 0)) * L; parts.push(flatPiece2(ctx, b, 'print_toe', c, fwd, oval(x, y, Wd * (i === (sole.side > 0 ? 4 : 0) ? 0.11 : 0.075), L * 0.055, 10), { y: 0.0016, depth: 0.0018, color: col.dent })); }
  } else if (style === 'hoof') {
    const r = Math.max(Wd, L * 0.5) * 0.55, arc = [];
    for (let i = 0; i <= 12; i++) { const a = Math.PI * (-0.15 + 1.3 * (i / 12)); arc.push([Math.cos(a) * r, Math.sin(a) * r * 1.1]); }
    for (let i = 12; i >= 0; i--) { const a = Math.PI * (-0.15 + 1.3 * (i / 12)); arc.push([Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62 * 1.1 - r * 0.08]); }
    parts.push(flatPiece2(ctx, b, 'print_rim', c, fwd, oval(0, 0, r * 1.25, r * 1.3, 16), { y: 0.0008, depth: 0.0016, color: col.rim }));
    parts.push(flatPiece2(ctx, b, 'print', c, fwd, arc, { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' }));
    parts.push(flatPiece2(ctx, b, 'print_frog', c, fwd, [[0, r * 0.45], [r * 0.22, -r * 0.45], [-r * 0.22, -r * 0.45]], { y: 0.0016, depth: 0.0018, color: col.deep }));
  } else { // paw: a lobed main pad and four toe beans in an arc ahead
    const r = Math.max(Wd * 0.5, 0.012);
    parts.push(flatPiece2(ctx, b, 'print_rim', c, fwd, lumpy(oval(0, r * 0.2, r * 1.05, r * 1.2, 16), r * 0.25, sole.side * 5), { y: 0.0008, depth: 0.0016, color: col.rim }));
    const pad = []; for (let i = 0; i < 20; i++) { const a = (i / 20) * 2 * Math.PI, lobe = 1 + 0.16 * Math.max(0, -Math.sin(a)) * Math.cos(3 * a) ** 2; pad.push([Math.cos(a) * r * 0.62 * lobe, -r * 0.3 + Math.sin(a) * r * 0.46 * lobe]); }
    parts.push(flatPiece2(ctx, b, 'print', c, fwd, pad, { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' }));
    for (let i = 0; i < 4; i++) { const a = Math.PI * (0.2 + 0.2 * i), d = r * (i === 1 || i === 2 ? 0.9 : 0.78); parts.push(flatPiece2(ctx, b, 'print_toe', c, fwd, oval(Math.cos(a) * d * 1.05, r * 0.05 + Math.sin(a) * d, r * 0.21, r * 0.27, 10), { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' })); }
  }
  return parts;
}
function styleFor(sole, want, ctx) {
  if (want && want !== 'auto') return want;
  if (!sole.plant) return 'paw';
  return /hoof/i.test(sole.foot) ? 'hoof' : 'shoe';
}

// shoe_squash mode:'shoe': a rounded cartoon shoe on a leaf fx bone under each foot, squashed with scale (scale is
// about the bone head, along the bind world axes: put the head on the sole so the squash keeps it on the ground)
function cartoonShoes(ctx, p, steps, soles) {
  const shoes = new Map(), beats = [];
  for (const s of soles) {
    const fwd = norm(hz(sub(s.toe, s.heel))), right = [-fwd[2], 0, fwd[0]];
    const W = s.width * 1.15, rr = W * 0.36, y0 = s.heel[1] + 0.001, L = s.length * 1.08;
    const heel = add(s.heel, scale(fwd, -s.length * 0.04)), mid = scale(add(heel, add(heel, scale(fwd, L))), 0.5);
    const b = fxb(ctx, `shoe_${s.foot.replace(/\W+/g, '_')}`, { parent: s.foot, at: [mid[0], y0, mid[2]], dir: UP, length: rr });
    const at = (f, r, h) => rv(add(add(heel, scale(fwd, L * f)), [right[0] * r, y0 - heel[1] + h, right[2] * r]));
    // the shoe is smooth flesh (rigid shapes on the shoe bone, one mesh per shoe, normals from the field): solids are
    // flat-shaded, and the reviewer read the old sphere-and-cylinder shoe as faceted low-poly sausages with a flat
    // white chip for a lace. A rounded toe box, a heel, an ankle collar and a rubber sole blend into one shoe; the
    // laces are three white cords across the instep and a bow on top
    const yaw = r4(Math.atan2(fwd[0], fwd[2]) * 180 / Math.PI), grp = `shoe_${s.foot.replace(/\W+/g, '_')}`;
    const sh = (spec) => ctx.op('add_shape', { bone: b, rigid: true, group: grp, color: p.color, material: 'gloss', ...spec });
    // its own fine voxel (the body's default is a 90th of the height: a shoe would be five voxels wide, the laces lost)
    // and its own triangle budget, so it stays smooth without taking triangles from the body
    ctx.op('settings', { groupDetail: { [grp]: r4(Math.max(0.002, rr * 0.13)) }, groupTris: { [grp]: 1600 } });
    sh({ kind: 'ellipsoid', center: at(0.74, 0, rr * 1.15), radii: rv([rr * 1.55, rr * 1.2, L * 0.27]), rotation: [0, yaw, 0], blend: rr * 0.5 });
    sh({ kind: 'capsule', from: at(0.16, 0, rr * 1.05), to: at(0.6, 0, rr * 1.2), radius: [rr * 1.12, rr * 1.32], blend: rr * 0.6 });
    sh({ kind: 'ellipsoid', center: at(0.3, 0, rr * 1.75), radii: rv([rr * 1.0, rr * 0.8, rr * 1.15]), rotation: [0, yaw, 0], blend: rr * 0.5 });
    sh({ kind: 'box', center: at(0.52, 0, rr * 0.22), size: rv([rr * 2.25, rr * 0.6, L * 0.95]), rounding: rr * 0.28, rotation: [0, yaw, 0], color: shade(p.color, 0.3), material: 'rubber', blend: rr * 0.25 });
    // the laces sit ON the instep: the top of the upper at f is its axis height plus its radius there
    const top = (f) => { const u = Math.max(0, Math.min(1, (f - 0.16) / 0.44)); return rr * (1.05 + 0.15 * u + 1.12 + 0.2 * u); };
    const white = { color: '#f4f0e8', material: 'cloth', blend: rr * 0.08 };
    for (let i = 0; i < 3; i++) {
      const f = 0.44 + 0.1 * i, h = top(f), m = at(f, 0, h + rr * 0.02);
      for (const sd of [-1, 1]) sh({ kind: 'capsule', from: m, to: at(f - 0.03, sd * rr * 0.75, h - rr * 0.25), radius: rr * 0.2, ...white });
    }
    for (const sd of [-1, 1]) sh({ kind: 'ellipsoid', center: at(0.38, sd * rr * 0.36, top(0.38) + rr * 0.12), radii: rv([rr * 0.5, rr * 0.24, rr * 0.34]), rotation: [0, r4(yaw + sd * 30), r4(sd * 15)], ...white });
    sh({ kind: 'sphere', center: at(0.38, 0, top(0.38) + rr * 0.1), radius: rr * 0.22, ...white });
    shoes.set(s.foot, { b, along: Math.abs(fwd[0]) > Math.abs(fwd[2]) ? 0 : 2 });
    // the real toes would poke out under the shoe when they bend: a blend shape tucks them in (held on all clip long)
    const shapes = ctx.state.shapes || [], tc = s.tip !== s.foot ? shapes.find((x) => x.bone === s.tip && x.mode !== 'subtract') : null;
    if (tc) { const nm = ctx.uniq(`shoe_in_${s.foot}`); ctx.op('add_morph', { name: nm, edits: [{ ids: tc.id, scale: 0.5, translate: [0, rr * 0.5, 0] }] }); beats.push({ morph: nm, weight: 1, at: 0 }); }
    beats.push({ bone: b, scale: 1, at: 0 });
  }
  const k = ctx.A(p.squash), e = ctx.A(p.stretch);
  const sc = (wide, tall, long, ax) => (ax === 2 ? [wide, tall, long] : [long, tall, wide]);
  eachOccurrence(ctx, steps, 0.01, steps.map(() => [null]), (o) => {
    const { b, along } = shoes.get(o.foot), t0 = o.T, t1 = o.T + o.stance, land = Math.min(0.07, o.stance * 0.25), peel = Math.min(0.16, o.stance * 0.4);
    // (bigger than before: the reviewer read the old 32% spread as 'a shoe on', not as squashing; the squash is now
    // held, spread, through the stance until the push-off stretch takes over)
    const kq = Math.min(1.8, k);
    beats.push({ bone: b, scale: sc(1 - 0.12 * e, 1 + 0.2 * e, 1 + 0.08 * e, along), at: [t0 - 0.12, t0 - 0.03], note: 'toe reaches for the ground' });
    beats.push({ bone: b, scale: sc(1 + 0.5 * kq, 1 - 0.45 * Math.min(1.5, kq), 1 + 0.16 * kq, along), at: [t0 - 0.03, t0 + land], ease: 'out', note: 'SPLAT' });
    const carry = Math.max(t0 + land + 0.02, Math.min(t0 + land + 0.12, t1 - 0.06));
    beats.push({ bone: b, scale: sc(1 + 0.3 * kq, 1 - 0.28 * Math.min(1.5, kq), 1 + 0.1 * kq, along), at: [t0 + land, carry], ease: 'snap', note: 'carries the weight' });
    beats.push({ bone: b, scale: sc(1 - 0.16 * e, 1 + 0.12 * e, 1 + 0.3 * e, along), at: [Math.max(carry, t1 - peel), Math.max(carry + 0.03, t1 - 0.01)], ease: 'in', note: 'push-off stretch' });
    beats.push({ bone: b, scale: 1, at: [t1 + 0.03, t1 + 0.19], ease: 'snap' });
    if (p.wobble) beats.push({ bone: b, wiggle: { scale: sc(0.07, -0.09, 0.04, along), hz: 8, decay: 8, fade: 0.02 }, at: [t1 + 0.06, t1 + 0.5] });
  });
  ctx.note(`shoe_squash: cartoon shoes on ${[...shoes.keys()].join(', ')}`);
  return ctx.beats(clampBeats(ctx, beats), { wrap: true });
}

// an effect's life, trimmed to fit one loop (each step's effect then loops exactly on its own bones); a longer
// trail needs a longer clip: duration = a few loops of the walk
function fitLife(ctx, life, what = null) {
  const max = ONE ? Math.max(0.1, ctx.D - ONE.last - 0.03) : ctx.D - 0.04;
  if (life <= max) return life;
  if (what) ctx.note(`${what} last ${r4(max)} s here (one loop); for a longer trail give duration: ${r4(Math.ceil(life / ctx.D + 1) * ctx.D)} (whole loops of the walk)`);
  return max;
}
// lanes: n identical fx bones per step that take turns, enough that one is free whenever a new effect starts
const lanesFor = (life, D) => Math.max(1, Math.floor(life / D) + 1);

// write a step-effect over the wrap span: for each occurrence of each step, pick its lane and let fn push the beats
function eachOccurrence(ctx, steps, life, lanes, fn) {
  const occ = occurrences(ctx, steps, life);
  for (const o of occ) fn(o, lanes[o.si][((o.k % lanes[o.si].length) + lanes[o.si].length) % lanes[o.si].length]);
}

// ---------------------------------------------------------------- the beat helpers used below
// a linear move from offset `from` to `to` over [t0, t1]; split at 0 when it started before the span (an effect left
// over from the loop before), so the part inside the span is exact
// (and cut at the end of the wrap span, SPAN = 3 loops: a beat clamped there would change its speed)
let SPAN = Infinity;
// ONE: a one-shot build (stomp, skid): no wrap, each step happens once, effects end inside the clip ({last: the
// latest step time}); null for the looping, wrapped kinds
let ONE = null;
const LIFT = 0.03; // a foot must lift 3% of the model height to count as stepping
// one bake frame (clips bake at 30 fps) and a hair: an effect that jumps to a new start stays hidden this long, so the
// jump (spread over the frame before it) is never seen as a slide
const HOLD = 1 / 30 + 0.002;
function setSpan(ctx, oneShot, last = 0) { ONE = oneShot ? { last } : null; SPAN = oneShot ? ctx.D : 3 * ctx.D; }
function lin(beats, bone, t0, t1, from, to) {
  if (t0 >= SPAN) return;
  if (t1 > SPAN) { const u = (SPAN - t0) / (t1 - t0); to = from.map((v, i) => v + (to[i] - v) * u); t1 = SPAN; }
  if (t1 <= 0) { beats.push({ bone, move: rv(to), at: 0 }); return; }
  if (t0 < 0) { const u = -t0 / (t1 - t0); beats.push({ bone, move: rv(from.map((v, i) => v + (to[i] - v) * u)), at: 0 }); t0 = 0; }
  beats.push({ bone, move: rv(to), at: [t0, t1], ease: 'linear' });
}
// ride along the ground at the treadmill speed u for `dur` seconds from offset `from`
const ride = (beats, bone, t, dur, from, u, extra = [0, 0, 0]) => lin(beats, bone, t, t + dur, from, add(add(from, scale(u, dur)), extra));
// a ballistic arc from offset a with velocity v (m/s) for T seconds, in `segs` linear pieces (+ treadmill drift u)
function arc(beats, bone, t, a, v, T, segs = 6, u = [0, 0, 0], g = G) {
  const at = (s) => [a[0] + (v[0] + u[0]) * s, a[1] + v[1] * s - 0.5 * g * s * s, a[2] + (v[2] + u[2]) * s];
  for (let i = 1; i <= segs; i++) lin(beats, bone, t + (T * (i - 1)) / segs, t + (T * i) / segs, at((T * (i - 1)) / segs), at((T * i) / segs));
  return at(T);
}
// follow a path pos(age) (offset from the fx bone's bind, world) for `life` seconds from T, in `segs` linear pieces
function path(beats, bone, T, life, pos, segs = 6) {
  beats.push({ bone, move: rv(pos(0)), at: [T, T] });
  for (let i = 1; i <= segs; i++) lin(beats, bone, T + (life * (i - 1)) / segs, T + (life * i) / segs, pos((life * (i - 1)) / segs), pos((life * i) / segs));
}
// scale keys over an effect's life: knots [[age, scale, ease?], ...] (the first is instant)
function scales(beats, bone, T, knots) {
  let prev = -Infinity;
  knots.forEach(([a, sc, ease], i) => {
    a = Math.max(a, prev + 0.004); // knots squeezed by a short life stay in order
    if (!i) beats.push({ bone, scale: sc, at: [T + a, T + a] });
    else beats.push({ bone, scale: sc, at: [T + prev, T + a], ...(ease ? { ease } : {}) });
    prev = a;
  });
}
// clamp the beats a step-effect writes to the wrap span: a beat that ended before 0 becomes an instant at 0 (its end
// state, exact), one that straddles 0 starts at 0 (close enough: only the first loop, which is cropped, sees it)
function clampBeats(ctx, beats) {
  const S = SPAN;
  return beats.filter((b) => (Array.isArray(b.at) ? b.at[0] : b.at) < S).map((b) => {
    const at = Array.isArray(b.at) ? b.at : [b.at, b.at];
    if (at[1] <= 0) { const { ease, ...r } = b; return { ...r, at: 0 }; }
    if (at[0] < 0) return { ...b, at: [0, Math.min(S, at[1])] };
    return at[1] > S ? { ...b, at: [at[0], S] } : b;
  });
}
// every lane starts hidden (the first beat of each lane bone, at 0)
const hideAll = (bones) => bones.map((bone) => ({ bone, scale: 0, at: 0 }));

// how long a print lives: it stays, then dries away
const printLife = (stay) => stay + Math.min(0.5, stay * 0.4);
// footprint lanes + beats for these steps (shared by footprints, snow_prints, sink)
function printBeats(ctx, steps, { style = 'auto', stay = 1.6, col = MUD, depth = 0.002, sizeK = 1, wide = 1 } = {}) {
  const D = ctx.D, life = fitLife(ctx, printLife(stay), 'prints'), fade = Math.min(0.5, life * 0.3);
  const beats = [], lanes = steps.map((s) => {
    const st = styleFor(s.sole, style, ctx), sole = sizeK === 1 && wide === 1 ? s.sole : { ...s.sole, length: s.sole.length * sizeK, width: s.sole.width * sizeK * wide };
    return Array.from({ length: lanesFor(life, D) }, () => {
      const b = fxb(ctx, `print_${s.foot.replace(/\W+/g, '_')}`, { at: s.p, dir: UP, length: 0.02 });
      printParts(ctx, b, st, sole, s.p, s.fwd, col);
      return b;
    });
  });
  beats.push(...hideAll(lanes.flat()));
  const press = (s) => Math.min(0.12, Math.max(0.04, s.stance * 0.35));
  eachOccurrence(ctx, steps, life, lanes, (o, b) => {
    const T = o.T + 0.001, pr = press(o);
    beats.push({ bone: b, move: o.off, at: [T, T] });
    beats.push({ bone: b, scale: [0.55, 1, 0.55], at: [T, T] });
    beats.push({ bone: b, scale: [1.06, 1, 1.06], at: [T, T + pr], ease: 'out', note: 'pressed in as the weight lands' });
    beats.push({ bone: b, scale: [1, 1, 1], at: [T + pr, T + pr + 0.08] });
    ride(beats, b, T, life, o.off, o.u, [0, -depth, 0]);
    beats.push({ bone: b, scale: [0.82, 1, 0.82], at: [T + life - fade, T + life - fade * 0.35], ease: 'in', note: 'dries away' });
    beats.push({ bone: b, scale: 0, at: [T + life - fade * 0.35, T + life] });
  });
  ctx.note(`${steps.length} prints per loop (${[...new Set(steps.map((s) => styleFor(s.sole, style, ctx)))].join('/')}), each stays ${r4(life)} s${steps.some((s) => len(s.u) > 0) ? `; in-place walk: the ground slides back at ${r4(len(steps[0].u))} m/s (scroll:false keeps prints where they were made)` : ''}`);
  return beats;
}


// dust puffs at touchdown (5 clusters rolling out low and sideways, swelling, rising and thinning) and at push-off
// (each cluster: three soft lumps and a big faint halo round them, so it reads as dust, not popcorn)
function puffBeats(ctx, steps, { size = 1, color = '#c9b79a', push = true, opacity = 0.55, tag = 'dust' } = {}) {
  const D = ctx.D, beats = [];
  const maxSt = Math.max(...steps.map((s) => s.stance));
  const life = fitLife(ctx, 0.75 + 0.15 * size), lifeP = Math.max(0.15, Math.min(0.5, D - maxSt - 0.04));
  const mk = (s, w, n, R, at) => Array.from({ length: n }, (_, c) => {
    const b = fxb(ctx, `${tag}_${w}_${s.foot.replace(/\W+/g, '_')}`, { at, dir: UP, length: R });
    for (let k = 0; k < 3; k++) { const a = c * 1.9 + k * 2.1; ctx.part(b, { name: tag, kind: 'sphere', center: rv(add(at, [Math.cos(a) * R * 0.55, R * (0.86 + 0.2 * k), Math.sin(a) * R * 0.55])), radius: rv([R * (0.8 - 0.18 * k)])[0], segments: 16, color: shade(color, 1 - 0.07 * k), material: 'matte', opacity, ...(ctx.soft ? { smooth: true } : {}) }); }
    ctx.part(b, { name: `${tag}_haze`, kind: 'sphere', center: rv(add(at, [0, R * 1.05, 0])), radius: r4(R * 1.35), segments: 16, color: shade(color, 1.12), material: 'matte', opacity: r4(opacity * 0.4) });
    return b;
  });
  const R = Math.max(0.015, ctx.size * 0.034) * size;
  const landL = steps.map((s) => Array.from({ length: lanesFor(life, D) }, () => mk(s, 'land', 5, R, s.p)));
  const pushL = push ? steps.map((s) => Array.from({ length: lanesFor(lifeP + maxSt, D) }, () => mk(s, 'push', 2, R * 0.7, [s.toeLift[0], s.p[1], s.toeLift[2]]))) : null;
  beats.push(...hideAll([...landL.flat(2), ...(pushL ? pushL.flat(2) : [])]));
  const puff = (bones, o, T, L, dirs, reach, rise, u) => bones.forEach((b, c) => {
    const d = dirs[c], j = 1 + 0.2 * ctx.rand(`${tag}${o.si}_${c}`), tau = L * 0.2; // jitter keyed by step + cluster: every loop the same
    path(beats, b, T, L, (a) => add(add(add(o.off, scale(d, reach * j * (1 - Math.exp(-a / tau)))), [0, rise * Math.pow(a / L, 0.8), 0]), scale(u, a)), 6);
    scales(beats, b, T, [[0, 0.15], [L * 0.25, 1.1 * j, 'out'], [L * 0.65, 1.45 * j], [L, 0, 'in']]);
  });
  eachOccurrence(ctx, steps, life, landL, (o, lane) => {
    const right = [-o.fwd[2], 0, o.fwd[0]];
    const dirs = [right, scale(right, -1), norm(add(scale(o.fwd, -1), scale(right, 0.6))), norm(add(scale(o.fwd, -1), scale(right, -0.6))), norm(add(scale(o.fwd, 0.8), scale(right, 0.4)))];
    puff(lane, o, o.T + 0.01, life, dirs, R * 3.2, R * 1.8, o.u);
  });
  if (pushL) eachOccurrence(ctx, steps, lifeP + maxSt, pushL, (o, lane) => {
    const right = [-o.fwd[2], 0, o.fwd[0]], back = scale(o.fwd, -1);
    puff(lane, o, o.T + o.stance, lifeP, [norm(add(back, scale(right, 0.5))), norm(add(back, scale(right, -0.5)))], R * 3, R * 2.8, o.u);
  });
  return beats;
}

// small bits flung from the foot (mud clods, snow chunks, pebbles): pop out of the sole, arc with gravity (tumbling and
// stretched along the flight), land with a splat, sit riding the ground, then sink away
// blob: each bit is smooth flesh (rigid shapes, its own fine mesh group) instead of flat-shaded spheres: wet mud with a
// sheen, not faceted pebbles. decal: a flat splat (a lumpy star with flecks round it) slaps onto the ground where it
// lands and spreads, so a landing reads as a SPLAT even from far away. sizes: the spread of sizes (big clods and
// small flecks), 0 = all about the same.
function flingBeats(ctx, steps, { count = 4, size = 1, color = '#4a3220', wet = true, stay = 0.6, when = 'lift', speed = 1, up = 1, spread = 0.6, back = 1, tag = 'clod', splat = 1, segs = 7, blob = false, decal = false, sizes = 0, rough = 0.3, streak = false } = {}) {
  const D = ctx.D, beats = [], k = Math.sqrt(ctx.size / 1.7) * speed;
  const R = Math.max(0.008, ctx.size * 0.017) * size;
  const ground = steps[0].p[1];
  const spec = (si, c) => {
    const r1 = ctx.rand(`${tag}v${si}_${c}`), r2 = ctx.rand(`${tag}u${si}_${c}`), r3 = ctx.rand(`${tag}s${si}_${c}`);
    const big = sizes ? 1 + sizes * (c % 3 === 0 ? 0.45 : c % 3 === 1 ? -0.35 : 0) : 1; // every third a big clod, then a fleck
    return { vb: (0.9 + 0.4 * r1) * k * back, vy: (1.9 + 0.45 * r2) * k * up, vs: (((c + 0.5) / count) * 2 - 1 + 0.25 * r3) * spread * k, rr: R * (0.8 + 0.35 * r3) * big };
  };
  const flight = (q) => { const h = q.rr * 0.8; return (q.vy + Math.sqrt(q.vy * q.vy + 2 * G * h)) / G; };
  let maxLife = 0;
  steps.forEach((s, si) => { for (let c = 0; c < count; c++) maxLife = Math.max(maxLife, flight(spec(si, c)) + stay + 0.3 + (when === 'lift' ? s.stance : 0)); });
  // everything (flight, splat, sink) fits in one loop, so each step's clods are one set of bones that loops exactly:
  // a long flight on a quick gait is thrown lower, then the splat is shortened
  const budget = ONE ? D - ONE.last - 0.03 : D - 0.04;
  const lifeOf = () => { let m = 0, tf = 0; steps.forEach((s, si) => { for (let c = 0; c < count; c++) { const f = flight(spec(si, c)); tf = Math.max(tf, f); m = Math.max(m, f + stay + 0.3 + (when === 'lift' ? s.stance : 0)); } }); return { m, tf }; };
  if (maxLife > budget) {
    stay = Math.max(0.06, stay - (maxLife - budget));
    const { m, tf } = lifeOf();
    if (m > budget) up *= Math.max(0.3, (tf - (m - budget)) / tf); // still too long: a lower throw (flight time ~ up)
    maxLife = Math.min(budget, lifeOf().m);
  }
  const L = 1, decals = new Map();
  const bones = steps.map((s, si) => {
    const start = when === 'lift' ? [s.toeLift[0], s.p[1] + R * 1.2, s.toeLift[2]] : [s.p[0], s.p[1] + R * 1.2, s.p[2]];
    return Array.from({ length: L }, () => Array.from({ length: count }, (_, c) => {
      const q = spec(si, c), b = fxb(ctx, `${tag}_${s.foot.replace(/\W+/g, '_')}`, { at: start, dir: UP, length: q.rr });
      if (blob) { // a smooth irregular lump: three blended blobs on the clod's own fine mesh group
        const grp = `blob_${b}`, j = (key) => ctx.rand(`${tag}${key}${si}_${c}`);
        const sh = (center, radii, col) => ctx.op('add_shape', { kind: 'ellipsoid', center: rv(center), radii: rv(radii), bone: b, rigid: true, group: grp, color: col, material: 'flesh', rough: wet ? rough : 0.9, blend: r4(q.rr * 0.4) });
        sh(start, [q.rr * (1 + 0.12 * j('a')), q.rr * 0.82, q.rr * (0.95 - 0.1 * j('a'))], color);
        sh(add(start, [q.rr * 0.62, q.rr * 0.18, -q.rr * 0.3 * j('b')]), [q.rr * 0.6, q.rr * 0.52, q.rr * 0.6], shade(color, 0.88));
        sh(add(start, [-q.rr * 0.45, -q.rr * 0.1, q.rr * 0.5]), [q.rr * 0.5, q.rr * 0.45, q.rr * 0.55], shade(color, 1.08));
        ctx.op('settings', { groupDetail: { [grp]: r4(Math.max(0.0025, q.rr * 0.24)) }, groupTris: { [grp]: 240 } });
      } else if (streak) { // a streak is one small stretched blob: few triangles (a burnout throws ~80 a loop)
        ctx.part(b, { name: tag, kind: 'sphere', center: start, radius: r4(q.rr), segments: 8, color, material: 'matte', ...(wet ? { rough: 0.35 } : {}) });
      } else {
        ctx.part(b, { name: tag, kind: 'sphere', center: start, radius: r4(q.rr), segments: 12, color, material: 'matte', ...(wet ? { rough: 0.35 } : {}) });
        ctx.part(b, { name: `${tag}_lump`, kind: 'sphere', center: rv(add(start, [q.rr * 0.6, q.rr * 0.25, -q.rr * 0.3])), radius: r4(q.rr * 0.62), segments: 10, color: shade(color, 0.85), material: 'matte', ...(wet ? { rough: 0.35 } : {}) });
      }
      if (decal) { // the splat it leaves: a lumpy star of mud and a few flecks, flat on the ground under the throw
        const at0 = [start[0], ground, start[2]], d = fxb(ctx, `${tag}_splat_${s.foot.replace(/\W+/g, '_')}`, { at: at0, dir: UP, length: q.rr });
        const star = Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * 2 * Math.PI, rr = q.rr * (i % 2 ? 1.0 : 1.75 + 0.5 * ctx.rand(`${tag}st${si}_${c}_${i}`)); return [Math.cos(a) * rr, Math.sin(a) * rr]; });
        flatPiece(ctx, d, `${tag}_splat`, at0, [0, 0, 1], lumpy(star, q.rr * 0.15, c + si), { y: 0.0012, depth: 0.0016, color: shade(color, 0.8), material: wet ? 'wet' : 'matte' });
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + c, dd = q.rr * (2.4 + 0.5 * ctx.rand(`${tag}fd${si}_${c}_${i}`)); flatPiece(ctx, d, `${tag}_fleck`, at0, [0, 0, 1], oval(Math.cos(a) * dd, Math.sin(a) * dd, q.rr * 0.28, q.rr * 0.2, 8), { y: 0.0012, depth: 0.0016, color: shade(color, 0.8), material: wet ? 'wet' : 'matte' }); }
        decals.set(b, d);
      }
      return b;
    }));
  });
  beats.push(...hideAll([...bones.flat(2), ...decals.values()]));
  eachOccurrence(ctx, steps, maxLife, bones, (o, lane) => {
    const right = [-o.fwd[2], 0, o.fwd[0]], t = o.T + (when === 'lift' ? o.stance - 0.02 : 0.01);
    lane.forEach((b, c) => {
      const q = spec(o.si, c), T = flight(q);
      const v = add(add(scale(o.fwd, -q.vb), [0, q.vy, 0]), scale(right, q.vs));
      beats.push({ bone: b, move: o.off, at: [t, t] });
      const end = arc(beats, b, t, o.off, v, T, segs, o.u);
      if (streak) { // a spray: each bit is a streak drawn out along its flight (aimed down the arc), not a tumbling lump
        const aim = (w) => { const n = norm(w); return rv([Math.atan2(n[2], n[1]) * 180 / Math.PI, 0, -Math.asin(Math.max(-1, Math.min(1, n[0]))) * 180 / Math.PI]); };
        const vAt = (a) => add(add(v, o.u), [0, -G * a, 0]);
        beats.push({ bone: b, rotate: aim(vAt(0)), at: [t, t] });
        for (let i = 1; i <= 3; i++) beats.push({ bone: b, rotate: aim(vAt((T * i) / 3)), at: [t + (T * (i - 1)) / 3, t + (T * i) / 3], ease: 'linear', ...(i === 1 ? { note: 'streaks out' } : {}) });
        scales(beats, b, t, [[0, 0], [HOLD, 0], [HOLD + 0.03, [0.55, 2.1, 0.55], 'out'], [T * 0.5, [0.7, 1.6, 0.7]], [T, [0.85, 1.3, 0.85]]]);
        beats.push({ bone: b, rotate: [0, 0, 0], at: [t + T, t + T + 0.03] });
      } else {
        beats.push({ bone: b, rotate: [0, 0, 0], at: [t, t] });
        // (a blob from mud_splat / snow_prints stays hidden for a bake frame after the jump back to the foot, as the
        // leaves do; the plain lumps other kinds throw keep their old timing)
        scales(beats, b, t, [[0, 0], ...(blob ? [[HOLD, 0]] : []), [(blob ? HOLD : 0) + 0.05, [0.75, 1.35, 0.75], 'out'], [T * 0.5, [1, 1, 1]], [T, [0.8, 1.3, 0.8]]]);
        const tr = ctx.rand(`${tag}r${o.si}_${c}`);
        beats.push({ bone: b, rotate: [200 * tr, 90 * tr, 160 * (1 - Math.abs(tr))], at: [t, t + T * 0.9], ease: 'linear', note: 'tumbles' });
        beats.push({ bone: b, rotate: [0, 0, 0], at: [t + T * 0.9, t + T + 0.02] });
      }
      const tl = t + T;
      beats.push({ bone: b, scale: [1 + 0.9 * splat, 1 - 0.65 * Math.min(1, splat), 1 + 0.9 * splat], at: [tl, tl + 0.06], ease: 'out', note: 'SPLAT' });
      beats.push({ bone: b, scale: [1 + 0.7 * splat, 1 - 0.55 * Math.min(1, splat), 1 + 0.7 * splat], at: [tl + 0.06, tl + 0.16], ease: 'snap' });
      lin(beats, b, tl, tl + stay + 0.25, end, add(add(end, scale(o.u, stay + 0.25)), [0, -q.rr * 0.5, 0]));
      beats.push({ bone: b, scale: [1.2, 0.15, 1.2], at: [tl + stay, tl + stay + 0.18], ease: 'in', note: 'sinks away' });
      beats.push({ bone: b, scale: 0, at: [tl + stay + 0.18, tl + stay + 0.25] });
      const d = decals.get(b);
      if (d) { // the splat slaps flat round the landing point, spreads, rides the ground and goes with the clod
        const e0 = [end[0], 0, end[2]], tw = ctx.rand(`${tag}w${o.si}_${c}`) * 180;
        beats.push({ bone: d, move: rv(e0), at: [tl, tl] }, { bone: d, rotate: [0, r4(tw), 0], at: [tl, tl] });
        scales(beats, d, tl, [[0, 0], [HOLD, 0], [HOLD + 0.05, [1.05, 1, 1.05], 'out'], [stay + 0.05, [1.15, 1, 1.15]], [stay + 0.25, 0, 'in']]);
        lin(beats, d, tl, tl + stay + 0.25, e0, add(e0, scale(o.u, stay + 0.25)));
      }
    });
  });
  return beats;
}

/// a lip of mud round a foot: one revolved lip (a rolled rim, so it reads as a continuous ooze, not blobs) with a
// few half-buried lumps on it; the bone's scale bulges it up and slumps it
function mudLip(ctx, bone, c, W, col) {
  const prof = [[0.6, 0], [1.3, 0], [1.22, 0.14], [1.08, 0.27], [0.92, 0.3], [0.76, 0.22], [0.64, 0.1]].map(([r, y]) => rv([r * W, y * W]));
  ctx.part(bone, { name: 'mud_collar', kind: 'revolve', from: rv(c), to: rv(add(c, [0, W * 0.3, 0])), profile: prof, segments: 24, color: shade(col, 0.9), material: 'matte', rough: 0.85 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 2 * Math.PI + 0.5 * ctx.rand(`ml${i}`), rr = W * (0.22 + 0.06 * ctx.rand(`mlr${i}`));
    ctx.part(bone, { name: 'mud_lump', kind: 'sphere', center: rv(add(c, [Math.cos(a) * W * 1.02, W * 0.12, Math.sin(a) * W * 1.02])), radius: r4(rr), segments: 12, color: shade(col, 0.85 + 0.08 * ctx.rand(`mlk${i}`)), material: 'matte', rough: 0.85 });
  }
}
// which point of a sole (f: 0 heel .. 1 toe) is highest off the ground while the foot pulls away over [t0, t0 + dur]
// (pointAt(f, t) -> world point): where a strand pulled up from the ground hangs from
function liftSpot(pointAt, t0, dur) {
  let best = 0.5, top = -Infinity;
  for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1]) { const h = pointAt(f, t0 + dur * 0.4)[1] + pointAt(f, t0 + dur * 0.8)[1]; if (h > top + 0.004) { top = h; best = f; } }
  return best;
}
// a gooey strand on a leaf fx bone standing at q: thick at the hole, thin in the middle, a gob at the top, H0 tall at
// bind; strandBeats stretches (scale y), aims (rotate) and moves it so it always spans hole -> tip, then snaps it
const H0 = 0.1;
function strandBone(ctx, q, rs, col, name = 'mud_strand', { material = 'matte', rough = 0.85, tone = 0.7 } = {}) {
  const b = fxb(ctx, name, { at: q, dir: UP, length: H0 });
  const m = add(q, [0, H0 * 0.55, 0]), top = add(q, [0, H0, 0]), look = { color: shade(col, tone), material, ...(rough != null ? { rough } : {}) };
  ctx.part(b, { name, kind: 'cone', from: rv(q), to: rv(m), radius: r4(rs * 2.2), tipRadius: r4(rs * 0.8), segments: 12, ...look });
  ctx.part(b, { name: `${name}_top`, kind: 'cone', from: rv(m), to: rv(top), radius: r4(rs * 0.8), tipRadius: r4(rs * 1.5), segments: 12, ...look });
  return { b, q };
}
// stretch a strand from the hole (hole(t): offset of the hole from the bone's bind point) to a moving tip (tip(t):
// world point) from t0 for up to dur seconds; it SNAPS once it is longer than maxLen (or at the end): the two halves
// spring back, the strand drops and is gone
function strandBeats(beats, st, o, t0, { dur = 0.3, hole, tip, maxLen, minLen, segs = 7 }) {
  const { b, q } = st;
  const at = (t) => {
    const h = hole(t), v = sub(tip(t), add(q, h)), L = Math.max(minLen, len(v)), n = len(v) > 1e-6 ? scale(v, 1 / len(v)) : UP;
    return { h, L, raw: len(v), rot: rv([Math.atan2(n[2], n[1]) * 180 / Math.PI, 0, -Math.asin(Math.max(-1, Math.min(1, n[0]))) * 180 / Math.PI]) };
  };
  let A = at(t0), tEnd = t0 + dur;
  beats.push({ bone: b, move: rv(A.h), at: [t0, t0] }, { bone: b, rotate: A.rot, at: [t0, t0] }, { bone: b, scale: [1, A.L / H0, 1], at: [t0, t0] });
  for (let i = 1; i <= segs; i++) {
    const ta = t0 + (dur * (i - 1)) / segs, tb = t0 + (dur * i) / segs, B = at(tb), thin = Math.max(0.35, 1 - 0.65 * (i / segs));
    lin(beats, b, ta, tb, A.h, B.h);
    beats.push({ bone: b, rotate: B.rot, at: [ta, tb], ease: 'linear' });
    beats.push({ bone: b, scale: [thin, B.L / H0, thin], at: [ta, tb], ease: 'linear', ...(i === 1 ? { note: 'the strand stretches' } : {}) });
    A = B;
    if (B.raw > maxLen) { tEnd = tb; break; }
  }
  beats.push({ bone: b, scale: [0.25, (A.L / H0) * 0.2, 0.25], at: [tEnd, tEnd + 0.06], ease: 'in', note: 'SNAPS and drops back' });
  beats.push({ bone: b, scale: 0, at: [tEnd + 0.06, tEnd + 0.09] });
  return tEnd + 0.09;
}

/// a strip of ground things (grass tufts, fallen leaves) that the walker crosses: each thing appears at the far front
// edge, rides back with the ground (in-place walk) or stays put while a travelling walker passes it, and goes at the
// back edge one loop later, so every bone loops exactly and the strip always looks full.
//   S.walker(t): the walker's offset along the ground at span time t; S.pass(beats, b, Ta, P, aT): one crossing of
//   bone b appearing at Ta, at offset P (span frame) aT seconds after it appears; S.filler(j, M): the j-th of M
//   untrodden places {x, ph, P0} (lateral offset, phase in the loop, bind point at the front edge)
function groundStrip(ctx, clip, steps, ground) {
  const D = ctx.D;
  const cS = scale(steps.reduce((a, s) => add(a, s.p), [0, 0, 0]), 1 / steps.length);
  const F = norm(hz(steps.reduce((a, s) => add(a, s.fwd), [0, 0, 0]))), Rt = [-F[2], 0, F[0]];
  const spread = Math.max(...steps.map((s) => dist(hz(s.p), hz(cS)) + s.sole.length));
  const u = steps.reduce((a, s) => (len(s.u) > len(a) ? s.u : a), [0, 0, 0]), travel = steps[0].travel;
  const hipsB = ctx.find('hips', 'root', 'pelvis', 'body', 'spine');
  const hip0 = hipsB ? ctx.world(clip, 0).get(hipsB).p : cS, c0 = [hip0[0], ground, hip0[2]]; // the walker's centre: its hips
  const walker = (t) => {
    if (!travel || !hipsB) return [0, 0, 0];
    const k = Math.floor(t / D), w = ctx.world(clip, ((t % D) + D) % D).get(hipsB).p;
    return add(hz(sub(w, hip0)), scale(travel, k - 1));
  };
  const v = travel ? len(travel) / D : len(u); // how fast the ground passes the walker
  const moving = v > 1e-3, life = D - 0.03, Fr = Math.min(0.3 * ctx.size + spread, 0.55 * v * life), Wd = Math.max(0.45 * ctx.size, spread * 1.5);
  const pass = (beats, b, Ta, P, aT) => {
    path(beats, b, Ta, life, (a) => add(P, scale(u, a - aT)), 4);
    scales(beats, b, Ta, [[0, 0], [0.12, 1, 'out'], [life - 0.12, 1], [life, 0, 'in']]);
  };
  const lanesX = steps.map((s) => dot(sub(hz(s.p), hz(c0)), Rt));
  const filler = (j, M) => {
    let x = (((j * 0.618034) % 1) * 2 - 1) * Wd;
    for (const lx of lanesX) if (Math.abs(x - lx) < spread * 0.45) x = lx + Math.sign(x - lx || 1) * spread * 0.45;
    const ph = ((j + 0.5) / Math.max(1, M)) * D;
    const P0 = moving ? add(add(c0, scale(Rt, x)), scale(F, Fr * (1 + 0.1 * ctx.rand(`gf${j}`)))) : add(add(c0, scale(Rt, x)), scale(F, (((j * 0.3819) % 1) * 2 - 1) * Fr));
    return { x, ph, P0 };
  };
  // the crossings of a filler bone over the wrap span
  const fillerPasses = (beats, b, ph) => { beats.push({ bone: b, scale: 0, at: 0 }); for (let k = -1; k < 3; k++) { const Ta = ph + k * D; if (Ta + life < 0 || Ta >= 3 * D) continue; pass(beats, b, Ta, walker(Ta), 0); } };
  // when a thing at ground point Q (span frame) at time T must appear at the front edge to be there at T
  const leadTo = (Q, T, maxLead) => Math.max(0.05, Math.min(maxLead, (Fr - dot(sub(hz(Q), add(hz(c0), walker(T))), F)) / Math.max(v, 1e-3)));
  // the field under it: its back edge reaches the strip's back edge
  const fieldTrail = () => (moving && len(u) > 1e-3 ? Math.max(0.1, (v * life - Fr + 0.15 + dot(sub(hz(cS), hz(c0)), F) - spread) / len(u)) : life);
  return { c0, F, Rt, spread, u, v, moving, life, Fr, Wd, walker, pass, filler, fillerPasses, leadTo, fieldTrail };
}

// the same steps with their ground point at height y
const atLevel = (steps, y) => steps.map((s) => ({ ...s, p: [s.p[0], y, s.p[2]] }));
// how far above the floor a ground surface (snowfield, mud, leaf earth) lies: the viewer draws its grid at the floor,
// and a surface only a few millimetres above it z-fights with the grid lines at full-body distance (the reviewer saw
// the grid drawn over the snowfield)
const FIELD_UP = 0.012;
// a flat patch of ground under the walker (puddle, snowfield, mud): big enough for the effects to ride across it
// slope: true makes it one solid (a convex hull) whose top is the surface and whose edges slope gently down to just
// under the floor: no thin plate floating over the grid with a hard edge and a shadow gap (the reviewer read the old
// deep-mud slab as a board with a raised end); a thick field's hull reaches `thick` below its surface to hide what sinks.
function fieldBeats(ctx, steps, ground, { name = 'field', color, material = 'matte', opacity, y = -0.002, trail = 1, thick = 0.003, rough, slope = false } = {}) {
  const c = scale(steps.reduce((a, s) => add(a, s.p), [0, 0, 0]), 1 / steps.length);
  const spread = Math.max(...steps.map((s) => dist(hz(s.p), hz(c)) + s.sole.length));
  const u = steps.reduce((a, s) => (len(s.u) > len(a) ? s.u : a), [0, 0, 0]);
  const b = fxb(ctx, name, { at: [c[0], ground, c[2]], dir: UP, length: 0.05 });
  // a thick field (deep mud) is a thin surface plus a body set well in from its edges: the body hides whatever sinks
  // below the surface, and from any view above ~15 degrees its sides stay hidden under the surface (the viewer's grid
  // is drawn at y = 0, so a slab's sides showing under it read as a raised platform)
  const th = 0.003, body = thick > th ? thick : 0, extra = { ...(opacity != null ? { opacity } : {}), ...(rough != null ? { rough } : {}) };
  if (len(u) < 1e-3) { // a still walker / a travelling one: a round patch round the feet
    const R = Math.max(0.6 * ctx.size, spread * 1.6);
    if (slope) {
      const top = ground + y, bot = Math.min(ctx.floor - 0.002, top - thick), run = Math.max(0.03, (top - ctx.floor) * 3);
      const ring = (rad, h) => Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return rv([c[0] + Math.cos(a) * rad, h, c[2] + Math.sin(a) * rad]); });
      ctx.part(b, { name, kind: 'hull', points: [...ring(R, top), ...ring(R + run, ctx.floor - 0.002), ...ring(R + run, bot)], color, material, ...extra });
      return [{ bone: b, scale: 1, at: 0 }];
    }
    ctx.part(b, { name, kind: 'cylinder', from: [c[0], ground + y - th, c[2]], to: [c[0], ground + y, c[2]], radius: r4(R), segments: 48, color, material, ...extra });
    if (body) ctx.part(b, { name: `${name}_body`, kind: 'cylinder', from: [c[0], ground + y - body, c[2]], to: [c[0], ground + y - th, c[2]], radius: r4(Math.max(spread * 1.05, R - body * 3.5)), segments: 32, color: shade(color, 0.75), material });
  } else { // a treadmill: a strip running back under the trail (as long as the effects ride on it)
    const back = norm(u), front = 0.45 * ctx.size + spread, tail = len(u) * trail + spread, W = Math.max(0.9 * ctx.size, spread * 3);
    const mid = add(c, scale(back, (tail - front) / 2));
    const stad = (r, Lh) => { const st = []; for (let i = 0; i <= 12; i++) { const a = Math.PI * (i / 12); st.push([Math.cos(a) * r, Lh - r + Math.sin(a) * r]); } for (let i = 0; i <= 12; i++) { const a = Math.PI * (1 + i / 12); st.push([Math.cos(a) * r, -(Lh - r) + Math.sin(a) * r]); } return st; };
    const r = W / 2, Lh = (front + tail) / 2;
    if (slope) {
      const top = ground + y, bot = Math.min(ctx.floor - 0.002, top - thick), run = Math.max(0.03, (top - ctx.floor) * 3), F = scale(back, -1), Rt = [-F[2], 0, F[0]];
      const at = (pts, h) => pts.map(([x, f]) => rv([mid[0] + Rt[0] * x + F[0] * f, h, mid[2] + Rt[2] * x + F[2] * f]));
      ctx.part(b, { name, kind: 'hull', points: [...at(stad(r, Lh), top), ...at(stad(r + run, Lh + run), ctx.floor - 0.002), ...at(stad(r + run, Lh + run), bot)], color, material, ...extra });
      return [{ bone: b, scale: 1, at: 0 }];
    }
    flatPiece(ctx, b, name, [mid[0], ground, mid[2]], scale(back, -1), stad(r, Lh), { y: y - th / 2, depth: th, color, material, opacity, rough });
    if (body) { const inset = Math.max(body * 3.5, r - spread * 1.05), rb = Math.max(0.05, r - inset); flatPiece(ctx, b, `${name}_body`, [mid[0], ground, mid[2]], scale(back, -1), stad(rb, Math.max(rb, Lh - inset)), { y: y - th - (body - th) / 2, depth: body - th, color: shade(color, 0.75), material }); }
  }
  return [{ bone: b, scale: 1, at: 0 }];
}

// a flat ring (revolve) lying on the floor at c: inner radius r0, outer r1, height h
const ringPart = (ctx, b, name, c, r0, r1, h, color, extra = {}) => ctx.part(b, { name, kind: 'revolve', from: c, to: [c[0], c[1] + h, c[2]], profile: [[r0, 0], [r1, 0], [r1, h], [r0, h]].map(rv), segments: 28, color, ...extra });
// the IK target driving a chain that holds bone n (ctx.ikTarget throws when a chain's tip is a point array, so look here)
const ikTargetOf = (ctx, n) => { for (const b of ctx.state.bones) if (b.ik && b.ik.chain?.includes(n)) return b.ik.target || null; return null; };
const jointType = (ctx, n) => ctx.bone(n)?.joint?.type || 'free';

const MUD = { dent: '#3b2a1a', deep: '#22160b', rim: '#584029', wet: true };
// prints in a mud field (mud_splat): darker, wetter dents and a lighter squished-out rim, so they read on the mud
const MUD_ON_MUD = { dent: '#24170c', deep: '#140c05', rim: '#6b4c31', wet: true };
const SNOW = { dent: '#8eaad0', deep: '#7591bb', rim: '#ffffff', wet: false };
// snow_prints in a snowfield: a raised crumbly white lip (lit on top, shaded on its sides), a soft grey-blue inner wall
// and a pale blue-grey floor (the old saturated blue read as blue dashes from a distance)
const SNOW_FIELD = { dent: '#97abc9', deep: '#879cbd', rim: '#ffffff', wall: '#bfcde1', lift: 0.007, wet: false };
const SAND = { dent: '#b8955e', deep: '#a07e4a', rim: '#d9bd86', wet: false };
const shade = (hex, k) => { const n = parseInt(String(hex).replace('#', ''), 16); if (!Number.isFinite(n)) return hex; const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k)))); return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''); };
const palette = (base, color) => (color ? { dent: color, deep: shade(color, 0.7), rim: shade(color, 1.45), wet: base.wet } : base);

const FEET = { type: 'strings', desc: 'Foot bones (default: foot.L/R, front paws that reach the floor, or foot/toe/paw/hoof leaves).' };
const SCROLL = { type: 'bool', default: true, desc: 'On an in-place walk, the ground slides back under the feet (a treadmill) so effects trail behind; false keeps them where they were made.' };

export default {
  // ============================================================ footprints
  footprints: {
    summary: 'Layer onto a walk: a print presses into the mud under each planted foot (shoe, bare, paw or hoof, oriented with the foot, left and right mirrored), stays a while as a trail, then dries away. Reads the steps from the clip; on an in-place walk the trail slides back like the ground under a walker.',
    params: {
      feet: FEET,
      style: { type: 'enum', enum: ['auto', 'shoe', 'bare', 'paw', 'hoof'], default: 'auto', desc: 'Print shape (auto: shoe for a flat foot, paw for a toe-walking leg, hoof for a bone named hoof).' },
      stay: { type: 'number', default: 1.6, min: 0.2, desc: 'Seconds a print stays before it fades.' },
      ground: { type: 'enum', enum: ['mud', 'sand', 'snow'], default: 'mud', desc: 'Colours of the print (mud = dark and wet, sand = pale, snow = blue shadows and a white rim).' },
      color: { type: 'color', desc: 'Your own print colour (the rim and deep parts are shaded from it).' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'footprints', into: 'walk' },
    build(ctx, p) {
      const { steps } = readSteps(ctx, 'footprints', p, { scroll: p.scroll, life: printLife(p.stay) });
      const beats = printBeats(ctx, steps, { style: p.style, stay: p.stay, col: palette({ mud: MUD, sand: SAND, snow: SNOW }[p.ground], p.color) });
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ shoe_squash
  shoe_squash: {
    summary: 'Layer onto a walk: big cartoon shoes squash flat and wide as the weight lands, stay spread while they carry the body, stretch long at push-off as the toe peels away, then spring back with a wobble in the air. mode:"flesh" squashes the foot mesh itself with blend shapes instead (subtle from far away).',
    params: {
      feet: FEET,
      squash: { type: 'number', default: 1, min: 0, desc: 'How much the shoe spreads on landing (2 = rubber clown shoes).' },
      stretch: { type: 'number', default: 1, min: 0, desc: 'How much it stretches long at push-off.' },
      wobble: { type: 'bool', default: true, desc: 'The shoe jiggles after it leaves the ground.' },
      mode: { type: 'enum', enum: ['shoe', 'flesh'], default: 'shoe', desc: 'shoe: a big cartoon shoe on each foot squashes and stretches (reads from far away, works on any rig); flesh: blend shapes squash the foot mesh itself (needs flesh on the feet; clear close up, subtle at full-body distance).' },
      color: { type: 'color', default: '#b8322a', desc: 'shoe mode: the shoe colour (the sole is darker).' },
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'shoe_squash', into: 'walk' },
    build(ctx, p) {
      const { steps, soles } = readSteps(ctx, 'shoe_squash', p, { scroll: false });
      if (p.mode === 'shoe') return cartoonShoes(ctx, p, steps, soles);
      const shapes = ctx.state.shapes || [];
      const capOf = (n) => shapes.find((x) => x.bone === n && x.kind === 'capsule' && x.mode !== 'subtract') || shapes.find((x) => x.bone === n && x.mode !== 'subtract');
      const morphs = new Map();
      for (const s of soles) {
        const fc = capOf(s.foot), tc = s.tip !== s.foot ? capOf(s.tip) : null;
        if (!fc) throw new Error(`gesture shoe_squash: foot '${s.foot}' has no flesh shape to squash (add flesh, or new_skeleton {flesh:true}); shapes are on ${[...new Set(shapes.map((x) => x.bone))].slice(0, 12).join(', ') || 'no bones'}`);
        const r = Math.max(...[].concat(fc.radius ?? fc.radii ?? 0.03)), L = s.length, k = ctx.A(p.squash), e = ctx.A(p.stretch);
        const fwd = norm(hz(sub(s.toe, s.heel))), yaw = Math.atan2(fwd[0], fwd[2]) * 180 / Math.PI;
        const mid = scale(add(s.heel, s.toe), 0.5), sideOut = [fwd[2] * s.side, 0, -fwd[0] * s.side];
        const nm = (w) => ctx.uniq(`${w}_${s.foot}`);
        const sq = nm('squash'), st = nm('stretch');
        // squash: a flat, wide pad under the sole that the shoe bulges out onto, and a lower instep
        // squash: the foot keeps its own shape (shrinking the capsule tears the mesh at the ankle); a flat, wide pad
        // grows under the ball of the foot (the part that carries the weight in a heel-up stance) and bulges out to
        // the sides, and the toes spread and press down
        // (the pad was 1.45x the foot's width and sat low: on a toe-down walk it was under the sole and the reviewer
        // saw no change at full-body distance. It is now about twice the foot's width, as tall as half the foot, at
        // the height of the foot's own axis, so the whole front of the foot reads as squashed flat and wide.)
        const ball = add(scale(s.heel, 0.4), scale(s.toe, 0.6)), kk = Math.min(1.6, k);
        ctx.op('add_morph', { name: sq, edits: [
          { ids: fc.id, translate: [0, -r * 0.1 * kk, 0] },
          ...(tc ? [{ ids: tc.id, scale: 1 + 0.15 * kk, translate: [0, -r * 0.12 * kk, 0] }] : []),
          { add: { id: `${sq}_pad`, kind: 'ellipsoid', center: rv(add(ball, [sideOut[0] * r * 0.15 * kk, r * 0.7, sideOut[2] * r * 0.15 * kk])), radii: rv([r * (1.4 + 0.8 * kk), r * 0.8, L * (0.32 + 0.06 * kk)]), rotation: [0, r4(yaw), 0], bone: s.foot, color: fc.color, material: fc.material, blend: r * 1.1 } },
        ] });
        // stretch: the toe reaches forward as it peels off the ground (the foot itself stays whole)
        ctx.op('add_morph', { name: st, edits: [
          ...(tc ? [{ ids: tc.id, scale: 1 - 0.08 * Math.min(1.5, e), set: { to: { at: `${s.tip}@1`, offset: rv(scale(fwd, L * 0.14 * e)) } } }] : [{ ids: fc.id, set: { to: { at: `${s.foot}@1`, offset: rv(scale(fwd, L * 0.12 * e)) } } }]),
        ] });
        morphs.set(s.foot, { sq, st });
      }
      const beats = [];
      for (const { sq, st } of morphs.values()) beats.push({ morph: sq, weight: 0, at: 0 }, { morph: st, weight: 0, at: 0 });
      eachOccurrence(ctx, steps, 0.01, steps.map(() => [null]), (o) => {
        const { sq, st } = morphs.get(o.foot), t0 = o.T, t1 = o.T + o.stance, land = Math.min(0.07, o.stance * 0.25);
        const peel = Math.min(0.16, o.stance * 0.4);
        beats.push({ morph: st, weight: 0.25, at: [t0 - 0.08, t0 - 0.01], note: 'reaching for the ground' });
        beats.push({ morph: st, weight: 0, at: [t0 - 0.01, t0 + land * 0.6] });
        // the squash lands a hair before the contact is detected (the sole is already on the floor) and is HELD,
        // spread, through the stance: a quick walk's stance is only a few frames, so a squash that faded at once
        // was never seen
        beats.push({ morph: sq, weight: 1.15, at: [t0 - 0.03, t0 + land], ease: 'out', note: 'SPLAT: the weight lands' });
        beats.push({ morph: sq, weight: 0.85, at: [t0 + land, t0 + land + 0.1], ease: 'snap', note: 'carries the weight' });
        beats.push({ morph: sq, weight: 0, at: [Math.max(t0 + land + 0.1, t1 - peel * 0.5), t1 + 0.02] });
        beats.push({ morph: st, weight: 1, at: [t1 - peel, t1 - 0.01], ease: 'in', note: 'push-off: the toe peels away' });
        beats.push({ morph: st, weight: 0, at: [t1 + 0.03, t1 + 0.17], ease: 'snap', note: 'springs back' });
        if (p.wobble) beats.push({ morph: sq, wiggle: { weight: 0.35, hz: 9, decay: 9, fade: 0.02 }, at: [t1 + 0.04, t1 + 0.45] });
      });
      ctx.note(`shoe_squash: blend shapes ${[...morphs.values()].map((m) => `${m.sq}/${m.st}`).join(', ')}`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ dust_puff
  dust_puff: {
    summary: 'Layer onto a walk: a soft puff of dust bursts out from under each foot as it lands (it rolls out low and sideways, swells, drifts up and thins away), and a smaller one kicks off the toe at push-off.',
    params: {
      feet: FEET,
      size: { type: 'number', default: 1, min: 0.1, desc: 'Puff size (2 = a big cartoon cloud).' },
      color: { type: 'color', default: '#c9b79a', desc: 'Dust colour (#e8e8e8 for flour or snow powder, #8a7a66 for dark earth).' },
      push: { type: 'bool', default: true, desc: 'Also a small puff at push-off.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'dust_puff', into: 'walk' },
    build(ctx, p) {
      const { steps } = readSteps(ctx, 'dust_puff', p, { scroll: p.scroll });
      const beats = puffBeats(ctx, steps, { size: ctx.A(p.size), color: p.color, push: p.push });
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ mud_splat
  mud_splat: {
    summary: 'Layer onto a walk through mud: wet clods of mud fling off the back of each foot as it peels away from the ground; they tumble through an arc, land with a SPLAT (a splash of mud slaps flat round them), sit flattened for a moment and sink away. Comes with a strip of wet mud underfoot and muddy footprints.',
    params: {
      feet: FEET,
      count: { type: 'number', default: 6, min: 1, max: 10, desc: 'Clods per step (big clods and small flecks).' },
      size: { type: 'number', default: 1, min: 0.2, desc: 'Clod size.' },
      color: { type: 'color', default: '#4a3220', desc: 'Mud colour (#6b4a2a for clay, #3d4a22 for swamp muck).' },
      stay: { type: 'number', default: 0.5, min: 0, desc: 'Seconds a splat sits on the ground before it sinks away.' },
      prints: { type: 'bool', default: true, desc: 'Also leave muddy footprints (false: clods only).' },
      field: { type: 'bool', default: true, desc: 'A strip of wet mud under the walker (false: the clods fly off whatever floor you have).' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'mud_splat', into: 'walk' },
    build(ctx, p) {
      // (the reviewer saw glossy faceted pebbles in a tight cluster flying off a clean floor: the clods are now smooth wet
      // blobs of mixed sizes spread wider, each lands with a flat splat, and the walker is in mud with prints by default)
      const { steps: st0 } = readSteps(ctx, 'mud_splat', p, { scroll: p.scroll, ...(p.prints ? { life: printLife(1.2) } : {}) });
      const steps = p.field ? atLevel(st0, ctx.floor + FIELD_UP) : st0, ground = steps[0].p[1];
      const beats = [
        ...(p.field ? fieldBeats(ctx, steps, ground, { name: 'mud_ground', color: shade(p.color, 0.95), material: 'flesh', rough: 0.72, y: -0.0005, slope: true, trail: Math.min(ctx.D - 0.04, p.prints ? printLife(1.2) : 1) }) : []),
        ...(p.prints ? printBeats(ctx, steps, { stay: 1.2, col: p.field ? MUD_ON_MUD : palette(MUD, null), depth: p.field ? 0 : 0.002 }) : []),
        ...flingBeats(ctx, steps, { count: Math.round(p.count), size: p.size * 1.7, spread: 1.1, color: p.color, stay: p.stay, speed: Math.sqrt(ctx.A(1)), tag: 'clod', blob: true, decal: true, sizes: 1, rough: 0.28 }),
      ];
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ splash_step
  splash_step: {
    summary: 'Layer onto a walk through puddles: every footfall splashes: a crown of water jumps up round the foot, droplets arc out and fall, and ripple rings spread across a shallow puddle under the walker.',
    params: {
      feet: FEET,
      drops: { type: 'number', default: 7, min: 0, max: 14, desc: 'Droplets per splash.' },
      size: { type: 'number', default: 1, min: 0.2, desc: 'Splash size.' },
      color: { type: 'color', default: '#8fcfff', desc: 'Water colour (#7fbf4a for slime, #c9a36b for muddy water).' },
      puddle: { type: 'bool', default: true, desc: 'A shallow puddle under the walker (the splashes need something to land in).' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'splash_step', into: 'walk' },
    build(ctx, p) {
      // the water surface is the rig's floor (with a puddle): the feet go into the water a little while planted
      const { steps: st0 } = readSteps(ctx, 'splash_step', p, { scroll: p.scroll }), steps = atLevel(st0, p.puddle ? ctx.floor + 0.004 : st0[0].p[1]), ground = steps[0].p[1];
      const D = ctx.D, sz = p.size * Math.sqrt(ctx.A(1)), beats = [], col = p.color;
      const water = { material: 'gloss', opacity: 0.72 }, k = Math.sqrt(ctx.size / 1.7);
      if (p.puddle) beats.push(...fieldBeats(ctx, steps, ground, { name: 'puddle', color: shade(col, 0.7), material: 'gloss', opacity: 0.86, trail: 0.8, y: -0.0005 }));
      const life = fitLife(ctx, 0.75);
      const L = 1;
      const lanes = steps.map((s) => Array.from({ length: L }, () => {
        const c = [s.p[0], ground + 0.001, s.p[2]], r = Math.max(s.sole.length * 0.42, ctx.size * 0.065) * p.size;
        const ring = fxb(ctx, 'splash_ring', { at: c, dir: UP, length: r });
        ringPart(ctx, ring, 'splash_ring', c, r * 0.82, r, 0.004, shade(col, 1.25), water);
        const ring2 = fxb(ctx, 'splash_ring', { at: c, dir: UP, length: r });
        ringPart(ctx, ring2, 'splash_ring', c, r * 0.6, r * 0.72, 0.003, shade(col, 1.15), water);
        const crown = fxb(ctx, 'splash_crown', { at: c, dir: UP, length: r });
        const H = r * 1.05;
        ctx.part(crown, { name: 'splash_crown', kind: 'revolve', from: c, to: [c[0], c[1] + H * 0.4, c[2]], profile: [[r * 0.8, 0], [r * 0.88, 0], [r * 1.0, H * 0.4], [r * 0.93, H * 0.36]].map(rv), segments: 28, color: shade(col, 1.2), ...water });
        for (let i = 0; i < 9; i++) { // the crown's points, leaning out, each a little different
          const a = (i / 9) * 2 * Math.PI + 0.2 * ctx.rand(`cp${i}`), hh = H * (0.75 + 0.3 * ctx.rand(`ch${i}`)), base = add(c, [Math.cos(a) * r * 0.94, H * 0.3, Math.sin(a) * r * 0.94]);
          ctx.part(crown, { name: 'splash_point', kind: 'cone', from: rv(base), to: rv(add(base, [Math.cos(a) * hh * 0.35, hh * 0.7, Math.sin(a) * hh * 0.35])), radius: r4(r * 0.12), tipRadius: 0, segments: 8, color: shade(col, 1.25), ...water });
          ctx.part(crown, { name: 'splash_bead', kind: 'sphere', center: rv(add(base, [Math.cos(a) * hh * 0.38, hh * 0.76, Math.sin(a) * hh * 0.38])), radius: r4(r * 0.07), segments: 8, color: shade(col, 1.3), material: 'gloss', opacity: 0.85 });
        }
        const drops = Array.from({ length: Math.round(p.drops) }, (_, i) => {
          const a = (i / Math.max(1, p.drops)) * 2 * Math.PI + 0.4 * ctx.rand(`da${i}`), st = add(c, [Math.cos(a) * r * 0.9, H * 0.6, Math.sin(a) * r * 0.9]);
          const d = fxb(ctx, 'splash_drop', { at: st, dir: UP, length: 0.01 });
          ctx.part(d, { name: 'splash_drop', kind: 'sphere', center: st, radius: r4(Math.max(0.005, ctx.size * 0.0095) * sz * (0.8 + 0.3 * ctx.rand(`dr${i}`))), segments: 10, color: shade(col, 1.2), material: 'gloss', opacity: 0.85 });
          return { d, a };
        });
        return { ring, ring2, crown, drops, r, H };
      }));
      beats.push(...hideAll(lanes.flat().flatMap((l) => [l.ring, l.ring2, l.crown, ...l.drops.map((x) => x.d)])));
      eachOccurrence(ctx, steps, life, lanes, (o, l) => {
        const T = o.T + 0.005;
        // the crown jumps up as the foot slaps the water, flares, then slumps back
        path(beats, l.crown, T, 0.5, (a) => add(o.off, scale(o.u, a)), 3);
        scales(beats, l.crown, T, [[0, [0.7, 0.05, 0.7]], [0.09, [1.05, 1.15, 1.05], 'out'], [0.2, [1.3, 0.9, 1.3]], [0.42, [1.55, 0, 1.55], 'in']]);
        // two ripples race out, flatten and fade
        path(beats, l.ring, T, life, (a) => add(o.off, scale(o.u, a)), 4);
        scales(beats, l.ring, T, [[0, 0.6], [life * 0.8, [3.6 * p.size, 0.6, 3.6 * p.size], 'out'], [life, 0, 'in']]);
        path(beats, l.ring2, T + 0.12, life - 0.15, (a) => add(o.off, scale(o.u, a + 0.12)), 4);
        scales(beats, l.ring2, T + 0.12, [[0, 0.5], [(life - 0.15) * 0.85, [3.0 * p.size, 0.5, 3.0 * p.size], 'out'], [life - 0.15, 0, 'in']]);
        // droplets arc out of the crown and fall back
        l.drops.forEach(({ d, a }, i) => {
          const j = ctx.rand(`dv${o.si}_${i}`), vy = (1.35 + 0.35 * j) * k * Math.sqrt(p.size), vr = (0.55 + 0.25 * ctx.rand(`dh${o.si}_${i}`)) * k * Math.sqrt(p.size);
          const v = [Math.cos(a) * vr, vy, Math.sin(a) * vr], h = l.H * 0.6, Tf = (vy + Math.sqrt(vy * vy + 2 * G * h)) / G, t = T + 0.04;
          beats.push({ bone: d, move: o.off, at: [t, t] });
          scales(beats, d, t, [[0, 0], [0.04, [0.8, 1.5, 0.8], 'out'], [Tf * 0.45, [1, 1, 1]], [Tf, [0.7, 1.6, 0.7]], [Tf + 0.05, [1.8, 0.2, 1.8], 'out'], [Tf + 0.12, 0, 'in']]);
          arc(beats, d, t, o.off, v, Tf, 6, o.u);
        });
      });
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ snow_prints
  snow_prints: {
    summary: 'Layer onto a walk through snow: each foot punches a deep blue-shadowed print with a crumbly white rim, a puff of powder bursts out as it lands, and chunks of snow flick off the toe as it lifts. The trail stays behind and slowly fills in.',
    params: {
      feet: FEET,
      style: { type: 'enum', enum: ['auto', 'shoe', 'bare', 'paw', 'hoof'], default: 'auto', desc: 'Print shape (auto from the foot).' },
      stay: { type: 'number', default: 2.4, min: 0.2, desc: 'Seconds a print stays before it fills in.' },
      powder: { type: 'bool', default: true, desc: 'A puff of powder at each landing.' },
      chunks: { type: 'number', default: 3, min: 0, max: 8, desc: 'Snow chunks flicked off the toe per step.' },
      field: { type: 'bool', default: true, desc: 'A snowfield under the walker (the prints are holes in it).' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'snow_prints', into: 'walk' },
    build(ctx, p) {
      // the snow surface stands a little above the rig's floor: the feet sink below it while planted (they push into
      // the snow), and the viewer's grid at the floor no longer z-fights with it. (Review fixes: the prints were narrow
      // saturated blue dashes that sank into the field as they aged and vanished, so the trail looked sparse; they are
      // now wider, pale blue-grey in a raised white lip with a shaded inner wall, and stay on the surface; the chunks
      // are bigger smooth lumps.)
      const { steps: st0 } = readSteps(ctx, 'snow_prints', p, { scroll: p.scroll, life: printLife(p.stay) }), steps = atLevel(st0, p.field ? ctx.floor + FIELD_UP : st0[0].p[1]);
      const life = Math.min(printLife(p.stay), ctx.D - 0.04);
      const beats = [
        ...(p.field ? fieldBeats(ctx, steps, steps[0].p[1], { name: 'snowfield', color: '#eef3fb', y: 0, trail: life, slope: true }) : []),
        ...printBeats(ctx, steps, { style: p.style, stay: p.stay, col: p.field ? SNOW_FIELD : SNOW, sizeK: 1.15, wide: 1.25, depth: 0 }),
        ...(p.powder ? puffBeats(ctx, steps, { size: 0.8 * ctx.A(1), color: '#f6f9ff', push: false, opacity: 0.7, tag: 'powder' }) : []),
        ...(p.chunks > 0 ? flingBeats(ctx, steps, { count: Math.round(p.chunks), size: 1.5, color: '#dfe8f5', wet: false, stay: 0.35, speed: 0.8, up: 0.9, back: 0.8, tag: 'snowchunk', splat: 0.5, blob: true, sizes: 0.6 }) : []),
      ];
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ thud
  thud: {
    summary: 'Layer onto a walk for something HEAVY: every footfall thumps: a shock ring races out over the ground, pebbles hop and settle, a little dust lifts, and the body shudders from the impact up (the torso drops onto the hips, the chest, head and arms jiggle a beat later). cracks:true splits the ground under each foot.',
    params: {
      feet: FEET,
      weight: { type: 'number', default: 1, min: 0, desc: 'How heavy: 2 = a giant (bigger shudder, rings and hops).' },
      cracks: { type: 'bool', default: false, desc: 'The ground cracks under each footfall (cracks race out, linger, fade).' },
      pebbles: { type: 'number', default: 4, min: 0, max: 10, desc: 'Pebbles that hop at each footfall.' },
      color: { type: 'color', default: '#8f8270', desc: 'Ground colour for the ring, pebbles and dust.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'thud', into: 'walk', weight: 1.5 },
    build(ctx, p) {
      const { steps, ground, feet } = readSteps(ctx, 'thud', p, { scroll: p.scroll });
      const D = ctx.D, Wt = ctx.A(p.weight), sz = ctx.size, beats = [];
      // ---- the ground: shock ring (+ cracks) per footfall
      const life = fitLife(ctx, 0.55), lifeC = p.cracks ? fitLife(ctx, 1.4) : life;
      const L = 1;
      const lanes = steps.map((s) => Array.from({ length: L }, () => {
        const c = [s.p[0], ground + 0.001, s.p[2]], r = s.sole.length * 0.5;
        const ring = fxb(ctx, 'thud_ring', { at: c, dir: UP, length: r });
        ringPart(ctx, ring, 'thud_ring', c, r * 0.86, r, 0.006, shade(p.color, 1.15), { material: 'matte' });
        let crack = null;
        if (p.cracks) {
          crack = fxb(ctx, 'thud_crack', { at: c, dir: UP, length: r });
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * 2 * Math.PI + 0.5 * ctx.rand(`ca${i}`), l1 = s.sole.length * (0.55 + 0.25 * ctx.rand(`cl${i}`)) * Math.sqrt(Math.max(0.5, Wt)), w = Math.max(0.006, sz * 0.008);
            const d = [Math.cos(a), 0, Math.sin(a)], kink = a + 0.5 * ctx.rand(`ck${i}`), d2 = [Math.cos(kink), 0, Math.sin(kink)];
            const m = add(c, scale(d, l1 * 0.55)), e = add(m, scale(d2, l1 * 0.5));
            const seg = (p0, p1, ww, y) => { const dd = sub(p1, p0); ctx.part(crack, { name: 'thud_crack', kind: 'box', center: rv(add(scale(add(p0, p1), 0.5), [0, y, 0])), size: rv([ww, 0.002, len(dd) + ww]), rotation: [0, r4(Math.atan2(dd[0], dd[2]) * 180 / Math.PI), 0], color: '#1b1712', material: 'matte' }); };
            seg(c, m, w, 0.0015); seg(m, e, w * 0.65, 0.002);
          }
        }
        return { ring, crack };
      }));
      beats.push(...hideAll(lanes.flat().flatMap((l) => [l.ring, ...(l.crack ? [l.crack] : [])])));
      eachOccurrence(ctx, steps, lifeC, lanes, (o, l) => {
        const T = o.T + 0.004;
        path(beats, l.ring, T, life, (a) => add(o.off, scale(o.u, a)), 3);
        scales(beats, l.ring, T, [[0, [0.5, 1, 0.5]], [life * 0.75, [3.2 + 1.6 * Wt, 0.4, 3.2 + 1.6 * Wt], 'out'], [life, 0, 'in']]);
        if (l.crack) {
          beats.push({ bone: l.crack, move: o.off, at: [T, T] }); // under this footfall (ride only keys the end)
          ride(beats, l.crack, T, lifeC, o.off, o.u);
          scales(beats, l.crack, T, [[0, [0.05, 1, 0.05]], [0.07, [1.08, 1, 1.08], 'out'], [0.14, 1, 'smooth'], [lifeC - 0.3, 1], [lifeC, [0.6, 0, 0.6], 'in']]);
        }
      });
      if (p.pebbles > 0) beats.push(...flingBeats(ctx, steps, { count: Math.round(p.pebbles), size: 0.55, color: shade(p.color, 0.8), wet: false, stay: 0.3, when: 'land', speed: 0.55 * Math.sqrt(Math.max(0.3, Wt)), up: 0.7, back: 0, spread: 1.2, tag: 'pebble', splat: 0.1, segs: 5 }));
      beats.push(...puffBeats(ctx, steps, { size: 0.6 * Math.max(0.6, Wt), color: shade(p.color, 1.25), push: false, opacity: 0.55, tag: 'thud_dust' }));
      // ---- the body: shudder from the ground up. Bones that carry a planted foot never jolt (the foot would skid);
      // the torso drops onto the hips with a spine move (the hips carry the legs, so the feet stay planted)
      const carries = (b) => feet.some((f) => ancestors(ctx, f).includes(b) || f === b);
      const free = (n) => n && !ctx.bone(n).fx && jointType(ctx, n) === 'free' && !carries(n);
      const spine = ctx.find('spine', 'spine_1', 'torso'), chest = ctx.find('chest', 'spine_3', 'upperChest'), neck = ctx.find('neck'), head = ctx.find('head');
      const arms = ['upperArm.L', 'upperArm.R'].map((r) => (ctx.has(r) ? r : null)).filter((n) => n && free(n));
      const tail = ctx.find('tail_1', 'tail');
      for (const s of steps) for (let k = 0; k < 3; k++) {
        const t = s.t0 + k * D + 0.004, side = Math.sign(ctx.head(s.foot)[0]) || 1;
        if (t > 3 * D - 0.4) continue;
        if (free(spine)) {
          beats.push({ bone: spine, move: [0, -0.012 * sz * Wt, 0], at: [t, t + 0.05], ease: 'out', note: 'the weight lands' });
          beats.push({ bone: spine, move: [0, 0, 0], at: [t + 0.05, t + 0.28], ease: 'snap' });
          beats.push({ bone: spine, wiggle: { rotate: [3 * Wt, 0, -side * 2 * Wt], hz: 9, decay: 10, fade: 0.01 }, at: [t, t + 0.4] });
        }
        if (free(chest) && chest !== spine) beats.push({ bone: chest, wiggle: { rotate: [-2.5 * Wt, 0, side * 1.6 * Wt], hz: 11, decay: 11, fade: 0.01 }, at: [t + 0.03, t + 0.4] });
        if (free(neck)) beats.push({ bone: neck, wiggle: { rotate: [4 * Wt, 0, 0], hz: 8, decay: 9, fade: 0.01 }, at: [t + 0.05, t + 0.45] });
        if (free(head)) beats.push({ bone: head, wiggle: { rotate: [5 * Wt, 1.5 * Wt, side * 2 * Wt], hz: 7, decay: 8, fade: 0.01 }, at: [t + 0.07, t + 0.5] });
        for (const a of arms) beats.push({ bone: a, wiggle: { rotate: [0, 0, (a.endsWith('.L') ? 1 : -1) * 6 * Wt], hz: 6, decay: 7, fade: 0.01 }, at: [t + 0.05, t + 0.5] });
        if (free(tail)) beats.push({ bone: tail, wiggle: { rotate: [8 * Wt, 4 * Wt, 0], hz: 6, decay: 6, fade: 0.01 }, at: [t + 0.06, t + 0.5] });
      }
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ grass_step
  grass_step: {
    summary: 'Layer onto a walk through a meadow: a strip of grass tufts (some with flowers) on green ground; the tufts round each footfall get trodden flat (bent away from the foot) as it lands and spring back up with a wobble when it lifts. On an in-place walk the meadow scrolls past like ground under a walker; on a travelling walk it stays put.',
    params: {
      feet: FEET,
      tufts: { type: 'number', default: 4, min: 1, max: 8, desc: 'Tufts round each footfall (the ones that get trodden).' },
      meadow: { type: 'number', default: 30, min: 0, max: 60, desc: 'Untrodden filler tufts across the strip (0 = only the trodden ones).' },
      height: { type: 'number', desc: 'Grass height in metres (default 9% of the model height).' },
      color: { type: 'color', default: '#5a9e3a', desc: 'Grass colour (#c9b45a for dry straw, #3f7a5a for marsh reeds).' },
      flowers: { type: 'bool', default: true, desc: 'A few tufts carry a little flower.' },
      field: { type: 'bool', default: true, desc: 'Green ground under the meadow.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'grass_step', into: 'walk' },
    build(ctx, p) {
      const { clip, steps, ground } = readSteps(ctx, 'grass_step', p, { scroll: p.scroll });
      const H = p.height ?? ctx.size * 0.09, beats = [], n = Math.round(p.tufts);
      const S = groundStrip(ctx, clip, steps, ground), { moving, life } = S;
      // a tuft: 5 blades leaning out (and a flower)
      const tuft = (c, i, flower) => {
        const b = fxb(ctx, 'grass', { at: c, dir: UP, length: H });
        for (let j = 0; j < 5; j++) {
          const a = j * 1.26 + i, lean = [Math.cos(a) * H * 0.22, 0, Math.sin(a) * H * 0.22], hh = H * (0.75 + 0.3 * ((j * 7 + i * 3) % 5) / 4);
          const base = add(c, [Math.cos(a) * H * 0.05, 0, Math.sin(a) * H * 0.05]);
          ctx.part(b, { name: 'grass_blade', kind: 'cone', from: rv(base), to: rv(add(add(base, lean), [0, hh, 0])), radius: r4(Math.max(0.003, H * 0.055)), tipRadius: 0, segments: 5, color: shade(p.color, 0.85 + 0.08 * (j % 3)), material: 'matte' });
        }
        if (flower) ctx.part(b, { name: 'grass_flower', kind: 'sphere', center: rv(add(c, [0, H * 1.05, 0])), radius: r4(H * 0.09), segments: 8, color: ['#f4e04d', '#f2f2f2', '#e88ad0'][i % 3], material: 'matte' });
        return b;
      };
      // ---- the trodden tufts: round each footfall, where the foot lands
      const spots = (s, si) => Array.from({ length: n }, (_, i) => {
        const right = [-s.fwd[2], 0, s.fwd[0]], a = (i / n) * 2 * Math.PI + 0.6 * ctx.rand(`ga${si}_${i}`) + 0.3;
        const rr = s.sole.length * (0.42 + 0.12 * ctx.rand(`gr${si}_${i}`));
        const off = add(scale(right, Math.cos(a) * rr * 0.75), scale(s.fwd, Math.sin(a) * rr));
        return { off, away: norm(off), near: 1 - 0.35 * Math.abs(Math.sin(a)) };
      });
      const lanes = steps.map((s, si) => [spots(s, si).map((q, i) => tuft(add([s.p[0], ground, s.p[2]], q.off), i + si, p.flowers && (i + si) % 3 === 0))]);
      if (moving) beats.push(...hideAll(lanes.flat(2)));
      eachOccurrence(ctx, steps, life + ctx.D, lanes, (o, lane) => {
        const sp = spots(o, o.si), tl = o.T + o.stance;
        lane.forEach((b, i) => {
          const q = sp[i];
          if (moving) { const aT = S.leadTo(add(add(o.p, o.off), q.off), o.T, life - o.stance - 0.3); S.pass(beats, b, o.T - aT, o.off, aT); }
          const ax = 72 * q.near * Math.min(1.4, ctx.A(1)), rot = [ax * q.away[2], 0, -ax * q.away[0]];
          beats.push({ bone: b, rotate: [0, 0, 0], at: [o.T - 0.2, o.T - 0.2] });
          beats.push({ bone: b, rotate: rot.map((x) => x * 0.15), at: [o.T - 0.06, o.T - 0.01], note: 'pushed by the foot coming down' });
          beats.push({ bone: b, rotate: rot, at: [o.T - 0.01, o.T + 0.06], ease: 'out', note: 'trodden flat' });
          beats.push({ bone: b, rotate: [0, 0, 0], at: [tl, tl + 0.28], ease: 'snap', note: 'springs back' });
          beats.push({ bone: b, wiggle: { rotate: [10 * q.away[2], 0, -10 * q.away[0]], hz: 3.2, decay: 4, fade: 0.03 }, at: [tl + 0.2, tl + Math.max(0.3, Math.min(0.9, life - o.stance - 0.25))] });
        });
      });
      // ---- the meadow: untrodden tufts spread over the strip (kept out of the feet's lanes), swaying a little
      const M = Math.round(p.meadow);
      for (let j = 0; j < M; j++) {
        const { ph, P0 } = S.filler(j, M), b = tuft(P0, j + 3, p.flowers && j % 4 === 1);
        if (moving) S.fillerPasses(beats, b, ph);
        beats.push({ bone: b, wiggle: { rotate: [4, 0, 3], hz: Math.max(1, Math.round(1.3 * ctx.D)) / ctx.D, fade: 0, phase: 60 * j }, at: [0, 3 * ctx.D] });
      }
      if (p.field) beats.push(...fieldBeats(ctx, steps, ground, { name: 'meadow', color: shade(p.color, 0.62), y: -0.0005, trail: S.fieldTrail() }));
      ctx.note(`grass_step: ${steps.length * n} trodden tufts + ${M} meadow tufts${moving ? `; the meadow crosses a ${r4(S.v * life)} m strip once a loop` : ''}`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ sink
  sink: {
    summary: 'Layer onto a walk through deep mud: each planted foot sinks in as it takes the weight (the mud bulges up round it), sticks, and pulls out with a sucking stretch: the foot lags behind the leg, a strand of mud stretches up after it and snaps, the mud slumps back and a deep hole is left behind.',
    params: {
      feet: FEET,
      depth: { type: 'number', desc: 'How deep each foot sinks, metres (default 3% of the model height).' },
      color: { type: 'color', default: '#4a3522', desc: 'Mud colour.' },
      mud: { type: 'bool', default: true, desc: 'A patch of mud under the walker for the feet to sink into (hides the sunk part of the foot).' },
      strand: { type: 'bool', default: true, desc: 'A strand of mud stretches up after each foot and snaps.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'sink', into: 'walk' },
    build(ctx, p) {
      const { clip, steps: st0, soles } = readSteps(ctx, 'sink', p, { scroll: p.scroll });
      const D = ctx.D, d = ctx.A(p.depth ?? 0.03 * ctx.size), beats = [], col = p.color;
      // deep mud: its surface stands a little above the floor (the feet are always a little in it) and its body
      // reaches just under the floor, so a sunk foot is hidden from any view but straight from below
      const level = p.mud ? ctx.floor + Math.max(0.004, Math.min(0.6 * d, 0.05 * ctx.size)) : st0[0].p[1], steps = atLevel(st0, level);
      // the mud has a body (a slab whose top is the surface), so a sunk foot is never seen hanging under it
      // (review fixes: the mud was a flat tan slab with a hard raised edge, like a board, and the holes were shoe prints
      // with tread lines that read as drain grates. The mud is now one wet dark solid whose edges slope down under the
      // floor, with darker wet patches riding across it, and each foot leaves a dark pit in a lumpy lip.)
      if (p.mud) {
        beats.push(...fieldBeats(ctx, steps, level, { name: 'mud', color: col, material: 'flesh', rough: 0.75, y: -0.0005, trail: Math.min(1.6, 2 * D), thick: level - ctx.floor + 0.018, slope: true }));
        const S = groundStrip(ctx, clip, steps, level), M = 16;
        for (let j = 0; j < M; j++) {
          const rr = ctx.size * (0.05 + 0.03 * ctx.rand(`mp${j}`)), f = S.filler(j, M), xMax = Math.max(0, S.Wd - rr * 1.3), ph = f.ph; // kept on the mud, off its edge
          const P0 = Math.abs(f.x) > xMax ? add(f.P0, scale(S.Rt, Math.sign(f.x) * xMax - f.x)) : f.P0, b = fxb(ctx, 'mud_patch', { at: P0, dir: UP, length: 0.05 });
          flatPiece(ctx, b, 'mud_patch', P0, [Math.sin(j * 2.4), 0, Math.cos(j * 2.4)], lumpy(oval(0, 0, rr, rr * 0.7, 14), rr * 0.25, j), { y: 0.0004, depth: 0.0008, color: shade(col, j % 3 ? 0.7 : 0.82), material: 'wet' });
          if (S.moving) S.fillerPasses(beats, b, ph); else beats.push({ bone: b, scale: 1, at: 0 });
        }
      }
      beats.push(...printBeats(ctx, steps, { style: 'hole', stay: Math.min(1.3, (D - 0.05) / 1.4), depth: 0, col: { dent: shade(col, 0.45), deep: shade(col, 0.22), rim: shade(col, 1.25), wet: true } }));
      // ---- the body goes down: each planted foot sinks as it takes the weight and is sucked back out at lift-off.
      // The hips drop with the deepest planted foot (the whole walker settles into the mud, knees stay as bent as in
      // the walk); on IK legs each target also follows its own foot's depth (so the lifting foot lags: the suck), kept
      // inside the leg's reach so the knee never flips
      const prof = (o) => { const T = o.T, S = o.stance; return [[T - 0.02, 0], [T + 0.3 * S, 0.7], [T + 0.85 * S, 1], [T + S + 0.02, 1.05], [T + S + 0.11, 0.6], [T + S + 0.17, -0.15], [T + S + 0.32, 0]]; };
      const depthAt = (K, t) => { if (t <= K[0][0] || t >= K.at(-1)[0]) return 0; for (let i = 1; i < K.length; i++) if (t <= K[i][0]) { const u = (t - K[i - 1][0]) / (K[i][0] - K[i - 1][0]); return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * u * u * (3 - 2 * u); } return 0; };
      const occ = occurrences(ctx, steps, 0.6);
      const depthOf = (foot, t) => { let v = 0, any = false; for (const o of occ) if (o.foot === foot) { const K = prof(o); if (t > K[0][0] && t < K.at(-1)[0]) { const x = depthAt(K, t); v = any ? Math.max(v, x) : x; any = true; } } return v; };
      const feet = soles.map((s) => s.foot), hips = (() => { let b = feet[0]; while (ctx.bone(b).parent) b = ctx.bone(b).parent; return b; })();
      const hipDrop = (t) => d * Math.max(0, ...feet.map((f) => depthOf(f, t)));
      const parentQ = new Map(); // memo: clip time -> world pose of the base clip
      const pose = (t) => { const k = r4(((t % D) + D) % D); if (!parentQ.has(k)) parentQ.set(k, ctx.world(clip, k)); return parentQ.get(k); };
      const local = (bone, t, w) => { const par = ctx.bone(bone).parent; if (!par) return w; return quatRotate(quatInv(pose(t).get(par).q), w); };
      const N = Math.max(12, Math.round(SPAN * 30)), times = Array.from({ length: N + 1 }, (_, i) => (SPAN * i) / N);
      const curve = (bone, fn, note) => { let prev = fn(0); beats.push({ bone, move: rv(prev), at: 0, ...(note ? { note } : {}) }); for (let i = 1; i <= N; i++) { const v = fn(times[i]); lin(beats, bone, times[i - 1], times[i], prev, v); prev = v; } };
      const hipsFree = jointType(ctx, hips) === 'free' && feet.every((f) => ancestors(ctx, f).includes(hips));
      if (hipsFree) curve(hips, (t) => local(hips, t, [0, -hipDrop(t), 0]), 'settles into the mud');
      const targets = [];
      for (const s of soles) {
        const tg = ikTargetOf(ctx, s.foot);
        if (!tg || !ctx.has(tg)) { if (!hipsFree) curve(s.foot, (t) => local(s.foot, t, [0, -d * depthOf(s.foot, t), 0])); continue; }
        const ch = ctx.state.bones.find((b) => b.ik?.target === tg)?.ik?.chain || [];
        const reach = ch.reduce((a, n) => a + ctx.length(n), 0) * 0.985, root = ch[0];
        targets.push(tg);
        curve(tg, (t) => {
          let dy = d * depthOf(s.foot, t);
          if (root && reach > 0) { // keep the target inside the leg's reach from the dropped hip
            const W = pose(t), hp = sub(W.get(root).p, [0, hipsFree ? hipDrop(t) : 0, 0]), tp = W.get(tg).p;
            for (let k = 0; k < 8 && dist(hp, sub(tp, [0, dy, 0])) > reach && dy > 0; k++) dy *= 0.7;
          }
          return local(tg, t, [0, -dy, 0]);
        });
      }
      // where a foot's toe is at clip time t (span time: the travel offset of its loop added), with the sink applied
      // a point on the sole (f: 0 heel .. 1 toe tip) at span time t, with the sink applied
      const soleAt = (sole, f, t) => {
        const k = Math.floor(t / D), tr = steps[0].travel ? scale(steps[0].travel, k - 1) : [0, 0, 0];
        const sink = targets.length ? d * depthOf(sole.foot, t) : hipsFree ? hipDrop(t) : d * depthOf(sole.foot, t);
        const W = pose(t), toe = ctx.at(W, `${sole.toeBone}.tail`), heel = ctx.at(W, { at: `${sole.heelBone}.head`, offset: sub(sole.heel, ctx.head(sole.heelBone)) });
        return add(add(add(scale(toe, f), scale(heel, 1 - f)), tr), [0, -sink, 0]);
      };
      // the strand hangs from the part of the sole that rises most as the foot pulls out (the heel on a heel-up walk
      // that drags its toes: from the toe the strand ran flat along the mud, a smear, not a pulled string)
      const spot = new Map(), spotOf = (o) => { if (!spot.has(o.si)) spot.set(o.si, liftSpot((f, t) => soleAt(o.sole, f, t), o.T + o.stance - 0.03, 0.3)); return spot.get(o.si); };
      const toeAt = (sole, t, o) => soleAt(sole, o ? spotOf(o) : 0.6, t);
      // ---- the mud: a lumpy lip bulges up round the foot as it sinks, is sucked up as it pulls out, then slumps; a
      // strand stretches from the hole to the toe and snaps
      const maxSt = Math.max(...steps.map((s) => s.stance)), life = Math.max(0.3, Math.min(0.8, D - 0.04 - maxSt));
      const lanes = steps.map((s) => {
        const c = s.p, Wd = Math.max(s.sole.width, s.sole.length * 0.32) * 0.62, E = Math.max(1, Math.min(1.8, (s.sole.length * 0.6) / Wd));
        const collar = fxb(ctx, 'mud_collar', { at: c, dir: UP, length: Wd });
        mudLip(ctx, collar, c, Wd, col);
        const ax = Math.abs(s.fwd[0]) > Math.abs(s.fwd[2]) ? 0 : 2, sc3 = (w, h) => (ax === 2 ? [w, h, w * E] : [w * E, h, w]);
        const strand = p.strand ? strandBone(ctx, [s.toeLift[0], c[1] - 0.004, s.toeLift[2]], Math.max(0.008, s.sole.width * 0.13), col) : null;
        return [{ collar, sc3, strand }];
      });
      beats.push(...hideAll(lanes.flat().flatMap((l) => [l.collar, ...(l.strand ? [l.strand.b] : [])])));
      eachOccurrence(ctx, steps, life + 0.5, lanes, (o, l) => {
        const T = o.T, S = o.stance, tl = T + S, k = l.sc3;
        path(beats, l.collar, T, S + life, (a) => add(o.off, scale(o.u, a)), 6);
        scales(beats, l.collar, T, [[0, k(0.8, 0.05)], [0.3 * S, k(1, 0.8), 'out'], [S, k(1.04, 1)], [S + 0.1, k(0.84, 1.6), 'in'], [S + 0.26, k(1.12, 0.5), 'snap'], [S + life - 0.3, k(1.15, 0.4)], [S + life, k(1.2, 0), 'in']]);
        if (l.strand) { // the hole is where the toe leaves the mud; it rides the ground from there
          // (the hole: the middle of the lip the foot leaves, riding the ground with it)
          const t0 = tl - 0.03, h0 = add(add(o.p, o.off), scale(o.u, t0 - o.T)), hole0 = sub([h0[0], level - 0.004, h0[2]], l.strand.q);
          strandBeats(beats, l.strand, o, t0, { dur: 0.34, hole: (t) => add(hole0, scale(o.u, t - t0)), tip: (t) => toeAt(o.sole, t, o), maxLen: 0.16 * ctx.size, minLen: 0.02 * ctx.size });
        }
      });
      ctx.note(`sink: feet sink ${r4(d)} m; ${hipsFree ? `the hips (${hips}) settle with the planted foot` : 'the feet move'}${targets.length ? ` and the IK targets (${targets.join(', ')}) follow each foot, kept in reach` : ''}`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ skid
  skid: {
    summary: 'A skid to a stop: the rig comes in fast, the brakes lock (wheels stop spinning, or the feet plant and the knees brace), it slides to a stop leaving black skid marks (or gouges in the dirt for feet) on the ground, smoke or dust billows where it slid, the body pitches forward as it stops, rocks back and settles. Works on wheeled rigs (hinge wheels), on two feet and on four paws. One-shot.',
    params: {
      contacts: { type: 'strings', desc: 'Wheel or foot bones that skid (default: every hinge bone named wheel/tyre/tire, else the feet on the floor: foot.L/R, and hand.L/R on four legs).' },
      distance: { type: 'number', desc: 'Slide length in metres (default 0.9 x the model length / height).' },
      lean: { type: 'number', default: 1, min: 0, desc: 'How far the body pitches forward at the stop (and leans back while sliding, on feet).' },
      smoke: { type: 'bool', default: true, desc: 'Tyre smoke / dust billows from each contact while it slides.' },
      travel: { type: 'bool', default: true, desc: 'The rig really moves: it comes in rolling and slides forward to a stop over the marks (false: it stays on the spot and the ground slides out from under it).' },
      color: { type: 'color', desc: 'Mark colour (default: rubber black for wheels, dark earth for feet).' },
      heading: { type: 'vec3', default: [0, 0, 1], desc: 'Direction of travel.' },
    },
    duration: 2.4,
    loop: false,
    example: { op: 'gesture', kind: 'skid' },
    build(ctx, p) {
      if (p.loop) throw new Error('gesture skid: a skid is a one-shot (it ends stopped, somewhere else); leave loop off. For a looping wheelspin use kind burnout');
      const fwd = norm(hz(p.heading)), right = [-fwd[2], 0, fwd[0]];
      let cs = p.contacts?.length ? p.contacts.map((n) => { const b = ctx.find(n); if (!b) throw new Error(`gesture skid.contacts: no bone '${n}'; this rig has ${rigList(ctx)}`); return b; })
        : ctx.bones().filter((n) => /wheel|tyre|tire/i.test(n) && jointType(ctx, n) === 'hinge');
      const wheels = cs.length > 0 && cs.every((n) => jointType(ctx, n) === 'hinge');
      if (!cs.length) cs = standingFeet(ctx);
      if (!cs.length) cs = ['foot.L', 'foot.R'].map((r) => ctx.find(r)).filter((n, i, a) => n && a.indexOf(n) === i);
      if (!cs.length) throw new Error(`gesture skid: found no wheels (hinge bones named wheel/tyre/tire) or feet (foot.L/R); this rig has ${rigList(ctx)}. Name them with the contacts param.`);
      const quad = !wheels && cs.length >= 4;
      const floor = ctx.floor, D = ctx.D;
      // the rig's extent along the heading sets the default slide
      let lo = Infinity, hi = -Infinity; for (const n of ctx.bones()) { if (ctx.bone(n).fx) continue; for (const q of [ctx.head(n), ctx.tail(n)]) { const x = dot(q, fwd); lo = Math.min(lo, x); hi = Math.max(hi, x); } }
      const S = ctx.A(p.distance ?? 0.9 * Math.max(hi - lo, ctx.size * 0.6));
      // fit the timeline into the clip: come in, lock, slide (constant deceleration), stop, rock and settle
      const tLock = Math.min(0.3, D * 0.12), avail = D - tLock - 0.02;
      const need = r4(tLock + 0.3 + 0.35 + 0.02);
      if (avail < 0.65) throw new Error(`gesture skid: needs at least ${need} s (got ${r4(D)} s${ctx.baseClip ? ` from clip '${ctx.baseClip}'` : ''}); give duration: ${Math.max(1.2, need)} or a lower speed`);
      let Ts = Math.max(0.5, Math.sqrt(S) * 0.95), settle = 0.8;
      if (Ts + settle > avail) { settle = Math.max(0.35, Math.min(0.8, avail - Ts)); Ts = Math.max(0.3, Math.min(Ts, avail - settle)); }
      const ks = settle / 0.8, tStop = tLock + Ts, v0 = (2 * S) / Ts;
      setSpan(ctx, true, tStop);
      const slid = (t) => { const u = Math.min(1, Math.max(0, (t - tLock) / Ts)); return S * (1 - (1 - u) * (1 - u)); }; // constant deceleration
      const xAt = (t) => (t < tLock ? v0 * (t - tLock) : slid(t)); // where the rig is along the heading (0 at the lock)
      const beats = [], col = p.color ?? (wheels ? '#151515' : '#3a2c1e'), L = ctx.A(p.lean), travel = p.travel;
      // the contact points: under each wheel (its radius from its solids) or under each foot's sole
      const contact = (n) => {
        if (wheels) { const h = ctx.head(n), sol = (ctx.state.solids || []).filter((x) => x.bone === n); const w = sol.length ? Math.max(0.02, ...sol.map((x) => { const q = x.csg?.prim || x; return q.from && q.to ? dist(q.from, q.to) : 0.05; })) : 0.08; return { at: [h[0] + (ctx.tail(n)[0] - h[0]) * 0.5, floor, h[2]], w }; }
        const so = soleOf(ctx, n); return { at: [(so.heel[0] + so.toe[0]) / 2, floor, (so.heel[2] + so.toe[2]) / 2], w: so.width * 0.8 };
      };
      const ax = Math.abs(fwd[0]) > Math.abs(fwd[2]) ? 0 : 2, sc = (k) => (ax === 2 ? [1, 1, k] : [k, 1, 1]);
      for (const n of cs) {
        const c = contact(n), b = fxb(ctx, `skid_mark_${n.replace(/\W+/g, '_')}`, { at: c.at, dir: UP, length: 0.05 });
        // a streak from where the brakes locked: it grows with the slide (forward under a travelling rig, back from
        // a still one as the ground slides out from under it)
        const g = travel ? 1 : -1;
        flatPiece(ctx, b, 'skid_mark', c.at, fwd, [[-c.w / 2, 0], [c.w / 2, 0], [c.w / 2 * 0.9, g * S], [-c.w / 2 * 0.9, g * S]].map(([r, f]) => (g > 0 ? [r, f] : [r, f])), { y: 0.001, depth: 0.0015, color: col, material: 'matte' });
        if (!wheels) flatPiece(ctx, b, 'skid_ridge', c.at, fwd, [[c.w / 2, g * -0.02], [c.w / 2 + c.w * 0.25, g * -0.01], [c.w / 2 + c.w * 0.18, g * S * 0.9], [c.w / 2, g * S * 0.95]], { y: 0.0015, depth: 0.003, color: shade(col, 1.6), material: 'matte' });
        beats.push({ bone: b, scale: sc(0), at: 0 });
        for (let i = 1; i <= 8; i++) { const ta = tLock + (Ts * (i - 1)) / 8, tb = tLock + (Ts * i) / 8; beats.push({ bone: b, scale: sc(Math.max(0.001, slid(tb) / S)), at: [ta, tb], ease: 'linear', ...(i === 1 ? { note: 'the mark lays down as it slides' } : {}) }); }
        // smoke / dust: puffs released along the slide, left behind on the ground, swelling and rising
        if (p.smoke) for (let k = 0; k < 4; k++) {
          const tr = tLock + (Ts * k) / 4.2, life = Math.min(0.9, D - tr - 0.02);
          if (life < 0.2) continue;
          const R = Math.max(0.03, c.w * 0.7) * (wheels ? 1.2 : 0.9), pb = fxb(ctx, 'skid_smoke', { at: c.at, dir: UP, length: R });
          for (let j = 0; j < 3; j++) { const a = j * 2.1 + k; ctx.part(pb, { name: 'skid_smoke', kind: 'sphere', center: rv(add(c.at, [Math.cos(a) * R * 0.5, R * (0.82 + 0.3 * j), Math.sin(a) * R * 0.5])), radius: r4(R * (0.8 - 0.15 * j)), segments: 14, color: wheels ? shade('#d8d8d8', 1 - 0.06 * j) : shade('#bba78a', 1 - 0.06 * j), material: 'matte', opacity: 0.55 }); }
          beats.push({ bone: pb, scale: 0, at: 0 });
          const s0 = slid(tr);
          // travelling: the puff stays where it was released (the rig drives on); still: it slides back with the ground
          const base = (a) => (travel ? scale(fwd, s0) : scale(fwd, -(slid(tr + a) - s0)));
          path(beats, pb, tr, life, (a) => add(base(a), add(scale(right, 0.25 * R * Math.sin(k * 1.7) * (a / life)), [0, R * 1.6 * Math.pow(a / life, 0.8), 0])), 5);
          scales(beats, pb, tr, [[0, 0.2], [life * 0.3, 1.1, 'out'], [life * 0.75, 1.5], [life, 0, 'in']]);
        }
      }
      // wheels: rolling, then locked (they stop dead at the lock)
      if (wheels) for (const n of cs) {
        const j = ctx.bone(n).joint, axv = typeof j.axis === 'string' ? { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] }[j.axis] || [1, 0, 0] : Array.isArray(j.axis) ? norm(j.axis) : [1, 0, 0];
        const R = Math.max(0.05, ctx.head(n)[1] - floor), sign = Math.sign(dot(axv, cross(UP, fwd))) || 1;
        beats.push({ bone: n, value: sign * ((v0 * tLock) / R) * (180 / Math.PI), at: [0, tLock], ease: 'linear', note: 'rolling' });
        beats.push({ bone: n, wiggle: { value: 2, hz: 18, decay: 6 }, at: [tLock, tLock + 0.4] });
      }
      // the whole rig travels (its top bone carries it; on feet the hips also drop into a brace while sliding)
      const topOf = (n) => { let b = n; while (ctx.bone(b).parent) b = ctx.bone(b).parent; return b; };
      const top = topOf(cs[0]);
      const legs = !wheels && !quad ? cs.map((f) => { const sh = ctx.bone(f).parent, th = sh && ctx.bone(sh).parent; return th && ctx.bone(th).parent && jointType(ctx, th) === 'free' && jointType(ctx, sh) === 'free' && !ikTargetOf(ctx, f) ? { f, sh, th } : null; }).filter(Boolean) : [];
      const crouch = legs.length === cs.length && top === ctx.bone(legs[0].th).parent ? 0.06 * ctx.size * Math.min(1.5, L) : 0;
      const env = (t) => { // 0..1 brace: in at the lock, held through the slide, out after the stop
        const sm = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
        return sm((t - (tLock - 0.1)) / 0.25) * (1 - sm((t - tStop - 0.05) / (0.45 * ks)));
      };
      if ((travel || crouch) && jointType(ctx, top) === 'free') {
        const N = 30, pos = (t) => add(travel ? scale(fwd, xAt(t)) : [0, 0, 0], [0, -crouch * env(t), 0]);
        beats.push({ bone: top, move: rv(pos(0)), at: 0, note: travel ? 'comes in fast' : 'braces' });
        for (let i = 1; i <= N; i++) { const ta = (D * (i - 1)) / N, tb = (D * i) / N; beats.push({ bone: top, move: rv(pos(tb)), at: [ta, tb], ease: 'linear' }); }
        // the legs bend so the feet stay on the ground under the dropped hips (two-bone solve in the leg's plane)
        if (crouch) for (const { f, sh, th } of legs) {
          const l1 = dist(ctx.head(th), ctx.head(sh)), l2 = dist(ctx.head(sh), ctx.head(f)), d0 = Math.min(l1 + l2 - 1e-4, dist(ctx.head(th), ctx.head(f)));
          const ang = (d) => { const a = Math.acos(Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), b = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)))); return [a, b]; };
          const [a0, b0] = ang(d0), deg = 180 / Math.PI;
          const rot = (x) => rv([x * fwd[2], 0, -x * fwd[0]]);
          const at = (t) => { const [a, b] = ang(d0 - crouch * env(t)); const da = (a - a0) * deg, db = (b0 - b) * deg; return { th: rot(-da), sh: rot(db), f: rot(da - db) }; };
          for (const [bone, key] of [[th, 'th'], [sh, 'sh'], [f, 'f']]) {
            beats.push({ bone, rotate: [0, 0, 0], at: 0 });
            for (let i = 1; i <= N; i++) { const ta = (D * (i - 1)) / N, tb = (D * i) / N; beats.push({ bone, rotate: at(tb)[key], at: [ta, tb], ease: 'linear', ...(i === 1 && key === 'th' ? { note: 'knees bend into a brace' } : {}) }); }
          }
        }
      }
      // the body: (feet) leans back and braces while it slides, arms out; then everything pitches forward at the stop
      // and rocks back and settles. On four paws the spine carries the front legs, so the head and tail act it out.
      const rot = (deg) => rv([deg * fwd[2], 0, -deg * fwd[0]]); // pitch about the axis across the heading: + = nose / chest forward-down
      const after = (x) => Math.min(D - 0.01, tStop + x * ks);
      const body = wheels ? ctx.find('body', 'chassis', 'hull', 'frame') : quad ? null : ctx.find('spine', 'chest', 'torso');
      const chest = wheels || quad ? null : ctx.find('chest');
      if (body && body !== top && jointType(ctx, body) === 'free') {
        const k = wheels ? 3.5 : 14;
        beats.push({ bone: body, rotate: rot(wheels ? 1.2 * L : -k * L), at: [tLock - 0.12, tLock + 0.12], ease: 'out', note: wheels ? 'the nose dips as the brakes bite' : 'leans back and braces' });
        beats.push({ bone: body, rotate: rot((wheels ? k : 0.6 * k) * L), at: [tStop - 0.22, tStop + 0.06], ease: 'in', note: 'pitches forward as it stops' });
        beats.push({ bone: body, rotate: rot(-0.35 * k * L), at: [tStop + 0.06, after(0.32)], ease: 'out', note: 'rocks back' });
        beats.push({ bone: body, rotate: [0, 0, 0], at: [after(0.32), after(0.75)], ease: 'snap', note: 'settles' });
      }
      if (chest && chest !== body && jointType(ctx, chest) === 'free') {
        const k = 14;
        beats.push({ bone: chest, rotate: rot(-0.5 * k * L), at: [tLock - 0.05, tLock + 0.2], ease: 'out' });
        beats.push({ bone: chest, rotate: rot(0.7 * k * L), at: [tStop - 0.15, tStop + 0.12], ease: 'in', note: 'follow-through' });
        beats.push({ bone: chest, rotate: [0, 0, 0], at: [tStop + 0.12, after(0.7)], ease: 'snap' });
      }
      const head = ctx.find('head'), neck = ctx.find('neck'), tail = ctx.find('tail_1', 'tail');
      if (!wheels) {
        const hb = quad && neck && jointType(ctx, neck) === 'free' ? neck : head, hk = quad ? 1.8 : 1;
        if (hb && jointType(ctx, hb) === 'free') { beats.push({ bone: hb, rotate: rot(-6 * L * hk), at: [tLock, tLock + 0.2], note: 'head back as it brakes' }); beats.push({ bone: hb, rotate: rot(12 * L * hk), at: [tStop - 0.05, tStop + 0.2], ease: 'snap', note: 'head flung forward' }); beats.push({ bone: hb, rotate: [0, 0, 0], at: [tStop + 0.25, after(0.8)], ease: 'snap' }); }
        if (tail && jointType(ctx, tail) === 'free') { beats.push({ bone: tail, rotate: rot(-25 * L), at: [tLock, tLock + 0.25], ease: 'out', note: 'tail up for balance' }); beats.push({ bone: tail, rotate: rot(15 * L), at: [tStop - 0.05, tStop + 0.2], ease: 'snap' }); beats.push({ bone: tail, rotate: [0, 0, 0], at: [tStop + 0.25, after(0.8)], ease: 'snap' }); }
      }
      const carries = (b) => cs.some((x) => x === b || ancestors(ctx, x).includes(b));
      if (!wheels) for (const a of ['upperArm.L', 'upperArm.R'].filter((x) => ctx.has(x) && jointType(ctx, x) === 'free' && !carries(x))) {
        const sd = a.endsWith('.L') ? 1 : -1;
        beats.push({ bone: a, rotate: [-25 * L, 0, sd * 35 * L], at: [tLock - 0.05, tLock + 0.18], ease: 'out', note: 'arms out for balance' });
        beats.push({ bone: a, wiggle: { rotate: [0, 0, sd * 12 * L], hz: 3, fade: 0.1 }, at: [tLock + 0.15, tStop] });
        beats.push({ bone: a, rotate: [20 * L, 0, sd * 10 * L], at: [tStop - 0.1, tStop + 0.15], ease: 'out', note: 'flung forward' });
        beats.push({ bone: a, rotate: [0, 0, 0], at: [tStop + 0.2, after(0.8)], ease: 'snap' });
      }
      ctx.note(`skid: ${wheels ? 'wheels' : quad ? 'four paws' : 'feet'} ${cs.join(', ')} lock at ${r4(tLock)} s and slide ${r4(S)} m to a stop at ${r4(tStop)} s${travel ? ` (the rig travels: ${top} moves ${r4(S + v0 * tLock)} m along the heading)` : ''}${settle < 0.8 ? '; the settle is shortened to fit the clip' : ''}`);
      return ctx.beats(clampBeats(ctx, beats), { loop: false }); // a one-shot, even layered into a looping clip
    },
  },

  // ============================================================ stomp
  stomp: {
    summary: 'A big angry STOMP: the knee winds up high (the body leans back, arms lift), hangs for a beat, then the foot slams down: the ground cracks, a shock ring and a ring of dust burst out, pebbles hop, and the whole body shudders and settles. One foot, on the spot.',
    params: {
      foot: { type: 'string', desc: 'Which foot stomps (default foot.R, else foot.L or the first foot bone).' },
      weight: { type: 'number', default: 1, min: 0, desc: 'How hard: 2 = a giant (bigger cracks, ring, dust and shudder).' },
      cracks: { type: 'bool', default: true, desc: 'The ground cracks under the foot.' },
      color: { type: 'color', default: '#8f8270', desc: 'Ground colour for the ring, dust and pebbles.' },
    },
    duration: 1.8,
    loop: false,
    example: { op: 'gesture', kind: 'stomp' },
    build(ctx, p) {
      const f = p.foot ? ctx.need('foot (the foot param)', p.foot) : ctx.find('foot.R', 'foot.L', '*foot*', '*paw*', 'toes.R');
      if (!f) throw new Error(`gesture stomp: needs a foot (looked for foot.R, foot.L, *foot*, *paw*); this rig has ${rigList(ctx)}. Name it with the foot param.`);
      if (p.loop) throw new Error('gesture stomp: a stomp is a one-shot (it ends back on the spot); leave loop off');
      const D = ctx.D, Wt = ctx.A(p.weight), sz = ctx.size, beats = [];
      const sole = soleOf(ctx, f), side = sole.side;
      const thigh = ancestors(ctx, f)[1] && jointType(ctx, ancestors(ctx, f)[1]) !== 'fixed' ? ancestors(ctx, f)[1] : null, shin = ancestors(ctx, f)[0];
      const tg = ikTargetOf(ctx, f);
      const tUp = 0.32 * (D / 1.8), tHang = 0.46 * (D / 1.8), tHit = Math.min(D - 0.4, tHang + 0.09 * Math.min(1, D / 1.8) + 0.03);
      if (tHit < 0.2) throw new Error(`gesture stomp: needs at least 0.7 s (got ${r4(D)} s); give a longer duration or a lower speed`);
      setSpan(ctx, true, tHit); // a one-shot: no wrap, each effect once and over before the clip ends
      const fwd = norm(hz(sub(sole.toe, sole.heel)));
      const step = { foot: f, sole, t0: r4(tHit), t1: r4(tHit + 0.4), stance: 0.4, p: rv([(sole.heel[0] + sole.toe[0]) / 2, ctx.floor, (sole.heel[2] + sole.toe[2]) / 2]), fwd: rv(fwd), u: [0, 0, 0], toeLift: rv(sole.toe), D, travel: null };
      const lift = Math.min(0.4, 0.22 * sz);
      // the other feet stay planted: a bone that carries one of them (a quadruped's spine and front legs) never moves
      const others = standingFeet(ctx).filter((x) => x !== f);
      const quad = others.length >= 3;
      const carries = (b) => others.some((x) => x === b || ancestors(ctx, x).includes(b));
      const free = (n) => !!n && ctx.has(n) && !ctx.bone(n).fx && jointType(ctx, n) === 'free' && !ancestors(ctx, f).includes(n) && n !== f && !carries(n);
      const end = (t) => Math.min(D - 0.01, t);
      // the leg: wind up (knee high), hang, SLAM (accelerating), a little rebound
      if (tg && ctx.bone(tg).control) {
        beats.push({ bone: tg, move: rv(add(scale(fwd, lift * 0.35), [0, lift, 0])), at: [0.05, tUp], ease: 'out', note: 'winds up' });
        beats.push({ bone: tg, move: rv(add(scale(fwd, lift * 0.38), [0, lift * 1.06, 0])), at: [tUp, tHang] });
        beats.push({ bone: tg, move: [0, 0, 0], at: [tHang, tHit], ease: 'in', note: 'SLAM' });
      } else if (thigh && shin) {
        const k = Math.min(1.3, Wt) * (quad ? 0.55 : 1); // a quadruped's hind leg lifts less (it would sit down)
        beats.push({ bone: thigh, rotate: [-62 * k, 0, side * 6], at: [0.05, tUp], ease: 'out', note: 'knee winds up high' });
        beats.push({ bone: shin, rotate: [75 * k, 0, 0], at: [0.05, tUp], ease: 'out' });
        beats.push({ bone: f, rotate: [-15, 0, 0], at: [0.1, tUp] });
        beats.push({ bone: thigh, rotate: [-68 * k, 0, side * 7], at: [tUp, tHang], note: 'hangs there' });
        beats.push({ bone: thigh, rotate: [0, 0, 0], at: [tHang, tHit], ease: 'in', note: 'SLAM' });
        beats.push({ bone: shin, rotate: [0, 0, 0], at: [tHang, tHit], ease: 'in' });
        beats.push({ bone: f, rotate: [0, 0, 0], at: [tHang, tHit], ease: 'in' });
      } else beats.push({ bone: f, wiggle: { rotate: [8, 0, 0], hz: 3 }, at: [0.05, tHit] });
      // the body: lean back on the wind-up, slam forward, shudder from the ground up, settle
      const spine = ctx.find('spine', 'spine_1', 'torso'), chest = ctx.find('chest'), head = ctx.find('head'), neck = ctx.find('neck'), tail = ctx.find('tail_1', 'tail');
      if (free(spine)) {
        beats.push({ bone: spine, rotate: [-7, 0, -side * 4], at: [0.05, tUp], ease: 'out', note: 'leans back' });
        beats.push({ bone: spine, rotate: [9 * Math.min(1.5, Wt), 0, side * 2], at: [tHang, tHit + 0.03], ease: 'in', note: 'throws its weight down' });
        beats.push({ bone: spine, rotate: [0, 0, 0], at: [tHit + 0.12, end(tHit + 0.55)], ease: 'snap' });
        beats.push({ bone: spine, wiggle: { rotate: [3 * Wt, 0, 2 * Wt], hz: 10, decay: 9, fade: 0.01 }, at: [tHit, end(tHit + 0.45)] });
      }
      if (free(chest) && chest !== spine) beats.push({ bone: chest, wiggle: { rotate: [-3 * Wt, 0, 2 * Wt], hz: 12, decay: 10, fade: 0.01 }, at: [tHit + 0.02, end(tHit + 0.45)] });
      // no free spine (a quadruped: the spine carries the front legs): the head and neck tell the wind-up instead
      const nodK = free(spine) ? 1 : 2.4;
      if (free(neck)) beats.push({ bone: neck, rotate: [-6 * nodK, 0, 0], at: [tHang - 0.12, tHang + 0.05], note: 'head up' }, { bone: neck, rotate: [6 * (nodK - 1), 0, 0], at: [tHang + 0.05, tHit + 0.02], ease: 'in', note: 'head down with the slam' }, { bone: neck, rotate: [0, 0, 0], at: [tHit + 0.04, end(tHit + 0.34)], ease: 'snap' });
      if (free(head)) beats.push({ bone: head, wiggle: { rotate: [6 * Wt, 2 * Wt, 3 * Wt], hz: 8, decay: 7, fade: 0.01 }, at: [tHit + 0.04, end(tHit + 0.55)] });
      if (free(tail)) beats.push({ bone: tail, rotate: [-22, 0, 0], at: [0.05, tUp], ease: 'out', note: 'tail up' }, { bone: tail, rotate: [0, 0, 0], at: [tHit, end(tHit + 0.4)], ease: 'snap' }, { bone: tail, wiggle: { rotate: [8 * Wt, 6 * Wt, 0], hz: 6, decay: 6, fade: 0.01 }, at: [tHit + 0.03, end(tHit + 0.6)] });
      for (const a of ['upperArm.L', 'upperArm.R'].filter((x) => free(x))) {
        const sd = a.endsWith('.L') ? 1 : -1;
        beats.push({ bone: a, rotate: [-30, 0, sd * 30], at: [0.05, tUp], ease: 'out', note: 'arms up for the wind-up' });
        beats.push({ bone: a, rotate: [10, 0, -sd * 4], at: [tHang, tHit + 0.02], ease: 'in', note: 'fists down with the slam' });
        beats.push({ bone: a, rotate: [0, 0, 0], at: [tHit + 0.1, end(tHit + 0.6)], ease: 'snap' });
      }
      // the ground: shock ring, cracks, dust ring, pebbles (the step machinery, one step, once)
      const steps = [step], life = Math.max(0.2, Math.min(D - tHit - 0.03, 1.2)), rl = Math.min(0.65, life);
      const c = [step.p[0], ctx.floor + 0.001, step.p[2]], r = sole.length * 0.5;
      const ring = fxb(ctx, 'stomp_ring', { at: c, dir: UP, length: 0.02 });
      ringPart(ctx, ring, 'stomp_ring', c, r * 0.86, r, 0.008, shade(p.color, 1.15), { material: 'matte' });
      beats.push({ bone: ring, scale: 0, at: 0 });
      let crack = null;
      if (p.cracks) {
        crack = fxb(ctx, 'stomp_crack', { at: c, dir: UP, length: 0.02 });
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * 2 * Math.PI + 0.5 * ctx.rand(`sa${i}`), l1 = sole.length * (0.7 + 0.35 * ctx.rand(`sl${i}`)) * Math.sqrt(Math.max(0.5, Wt)), w = Math.max(0.007, sz * 0.009 * Math.sqrt(Math.max(0.5, Wt)));
          const d = [Math.cos(a), 0, Math.sin(a)], kink = a + 0.5 * ctx.rand(`sk${i}`), d2 = [Math.cos(kink), 0, Math.sin(kink)];
          const m = add(c, scale(d, l1 * 0.55)), e = add(m, scale(d2, l1 * 0.5));
          const seg = (p0, p1, ww, y) => { const dd = sub(p1, p0); ctx.part(crack, { name: 'stomp_crack', kind: 'box', center: rv(add(scale(add(p0, p1), 0.5), [0, y, 0])), size: rv([ww, 0.002, len(dd) + ww]), rotation: [0, r4(Math.atan2(dd[0], dd[2]) * 180 / Math.PI), 0], color: '#1b1712', material: 'matte' }); };
          seg(c, m, w, 0.0015); seg(m, e, w * 0.6, 0.002);
        }
        beats.push({ bone: crack, scale: 0, at: 0 });
      }
      const T = tHit + 0.003;
      scales(beats, ring, T, [[0, [0.5, 1, 0.5]], [rl * 0.77, [4 + 2 * Wt, 0.4, 4 + 2 * Wt], 'out'], [rl, 0, 'in']]);
      if (crack) scales(beats, crack, T, [[0, [0.05, 1, 0.05]], [0.06, [1.1, 1, 1.1], 'out'], [0.12, 1], [Math.max(0.16, life - 0.25), 1], [life, [0.7, 0, 0.7], 'in']]);
      beats.push(...puffBeats(ctx, steps, { size: 1.1 * Math.max(0.7, Wt), color: shade(p.color, 1.3), push: false, tag: 'stomp_dust' }));
      beats.push(...flingBeats(ctx, steps, { count: 6, size: 0.6, color: shade(p.color, 0.8), wet: false, stay: 0.25, when: 'land', speed: 0.7 * Math.sqrt(Math.max(0.3, Wt)), up: 0.8, back: 0, spread: 1.3, tag: 'stomp_pebble', splat: 0.1, segs: 5 }));
      if (quad) ctx.note('stomp: on four legs the other three paws stay planted, so the spine and front legs keep still; the head, neck and tail tell the wind-up');
      return ctx.beats(clampBeats(ctx, beats), { loop: false });
    },
  },

  // ============================================================ burnout
  burnout: {
    summary: 'Wheels stuck and spinning: the driven wheels spin flat out, a rooster tail of dirt (or mud) sprays out behind them, tyre smoke billows, and the body shakes and squats on its haunches. Loops.',
    params: {
      wheels: { type: 'strings', desc: 'Spinning wheels (default: the rear hinge wheels, by the heading).' },
      color: { type: 'color', default: '#5a4128', desc: 'Dirt colour (#4a3522 mud, #c9b07a sand, #f2f6ff snow).' },
      rate: { type: 'number', default: 1, min: 0.2, desc: 'How much dirt: clods per second scale.' },
      smoke: { type: 'bool', default: true, desc: 'Tyre smoke.' },
      heading: { type: 'vec3', default: [0, 0, 1], desc: 'The way the vehicle faces (the spray goes the other way).' },
    },
    duration: 1.6,
    example: { op: 'gesture', kind: 'burnout' },
    build(ctx, p) {
      const fwd = norm(hz(p.heading));
      const hinge = ctx.bones().filter((n) => /wheel|tyre|tire/i.test(n) && jointType(ctx, n) === 'hinge');
      let wh = p.wheels?.length ? p.wheels.map((n) => { const b = ctx.find(n); if (!b) throw new Error(`gesture burnout.wheels: no bone '${n}'; this rig has ${rigList(ctx)}`); return b; }) : null;
      if (!wh) {
        if (!hinge.length) throw new Error(`gesture burnout: needs wheels: hinge bones named wheel/tyre/tire (set_joint {type:"hinge"}); this rig has ${rigList(ctx)}. Name them with the wheels param.`);
        const zs = hinge.map((n) => dot(ctx.head(n), fwd)), mid = (Math.min(...zs) + Math.max(...zs)) / 2;
        wh = hinge.filter((n, i) => zs[i] <= mid + 1e-6);
      }
      const D = ctx.D, beats = [], floor = ctx.floor;
      setSpan(ctx, false);
      const axisOf = (n) => { const j = ctx.bone(n).joint || {}; return typeof j.axis === 'string' ? { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] }[j.axis] || [1, 0, 0] : Array.isArray(j.axis) ? norm(j.axis) : [1, 0, 0]; };
      // spin: whole turns per loop (seamless), flat out
      const turns = Math.max(2, Math.round(D * 4 * Math.sqrt(ctx.A(1))));
      for (const n of hinge.filter((x) => wh.includes(x))) {
        const sign = Math.sign(dot(axisOf(n), cross(UP, fwd))) || 1;
        beats.push({ bone: n, value: sign * 360 * turns * 3, at: [0, 3 * D], ease: 'linear', note: 'spinning flat out' });
      }
      // the spray: a clod thrown from each wheel's contact several times a loop (each a "step" of the fling machinery)
      // (denser, bigger and closer than before: the reviewer read 8 tiny specks a loop flung far back as gnats)
      const per = Math.max(3, Math.round(D * 9 * p.rate));
      const steps = wh.flatMap((n) => {
        const h = ctx.head(n), tl = ctx.tail(n), c = [(h[0] + tl[0]) / 2, floor, h[2]];
        const sole = { foot: n, length: 0.1, width: 0.08, side: Math.sign(h[0]) || 1 };
        return Array.from({ length: per }, (_, i) => ({ foot: n, sole, t0: r4((i / per) * D + 0.013 * i), t1: r4((i / per) * D + 0.02), stance: 0.02, p: rv(add(c, scale(fwd, -0.04))), fwd: rv(fwd), u: [0, 0, 0], toeLift: rv(add(c, scale(fwd, -0.04))), D, travel: null }));
      });
      // sized by the wheels, not the rig's height (a go-kart is short but its wheels are not small)
      const wr = Math.max(...wh.map((n) => ctx.head(n)[1] - floor)), ks = 1 / Math.sqrt(ctx.size / 1.7);
      beats.push(...flingBeats(ctx, steps, { count: 3, size: (wr * 0.2) / Math.max(0.008, ctx.size * 0.017), color: p.color, wet: true, stay: 0.12, when: 'land', speed: 1.05 * ks * Math.sqrt(wr / 0.16), up: 1.45, back: 1.3, spread: 0.25, tag: 'spray', splat: 0.6, segs: 6, streak: true, sizes: 0.5 }));
      if (p.smoke) {
        const sm = steps.filter((s, i) => i % 3 === 0); // (about as many smoke puffs as before the spray got denser)
        beats.push(...puffBeats(ctx, sm, { size: (wr * 0.36) / Math.max(0.015, ctx.size * 0.034), color: '#cfcfcf', push: false, opacity: 0.5, tag: 'burn_smoke' }));
      }
      // the body squats back onto the spinning wheels and shakes with the engine. The wheels hang from the body, so
      // every wheel is moved back by the body's own motion (its centre stays where it was in the world): the old squat
      // tipped the whole kart, lifting the front tyres 3-4 cm off the floor and pushing the rear ones into it
      const body = ctx.find('body', 'chassis', 'hull', 'frame');
      if (body && jointType(ctx, body) === 'free') {
        const lat = norm(cross(UP, fwd)), hb = ctx.head(body), fps = 30, nL = Math.max(8, Math.round(D * fps)), N = 3 * nL;
        const squat = 3 * Math.sqrt(ctx.A(1)), h1 = Math.round(13 * D) / D, h2 = Math.round(7 * D) / D;
        // shake: two engine rates beating against each other, whole cycles per loop (seamless); on the bake frames
        const rotAt = (t) => {
          const a = Math.sin(2 * Math.PI * h1 * t), c = Math.sin(2 * Math.PI * h2 * t + 0.7);
          const pitch = -squat + 1.0 * a + 0.7 * c, roll = 1.2 * a - 0.8 * c, yaw = 0.4 * a + 0.25 * c;
          // pitch about the lateral axis (nose up = negative about +lat for a +z heading), roll about the heading
          return rv([pitch * lat[0] + roll * fwd[0], yaw, pitch * lat[2] + roll * fwd[2]]);
        };
        const kids = ctx.children(body).filter((n) => !ctx.bone(n).fx && !ctx.bone(n).control);
        for (let i = 0; i <= N; i++) {
          const t = (i / N) * 3 * D, t0 = ((i - 1) / N) * 3 * D, r = rotAt(t), q = quatFromEuler(r), qi = quatInv(q);
          beats.push(i ? { bone: body, rotate: r, at: [t0, t], ease: 'linear', ...(i === 1 ? { note: 'squats back and shakes with the engine' } : {}) } : { bone: body, rotate: r, at: 0 });
          for (const n of kids) { // undo the body's turn at the wheel: move it (in the body's frame) back to where it hung
            const rel = sub(ctx.head(n), hb), m = rv(sub(quatRotate(qi, rel), rel));
            beats.push(i ? { bone: n, move: m, at: [t0, t], ease: 'linear' } : { bone: n, move: m, at: 0 });
          }
        }
      }
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },
  // ============================================================ tyre_tracks
  tyre_tracks: {
    summary: 'Wheels rolling along leave a continuous tread trail in mud, sand, snow or dirt: the wheels roll at a steady speed (or keep the roll of into), and a chevron tread track is laid under each wheel lane and slides away behind like the ground under a moving vehicle. Loops; for cars, carts, bikes, wagons.',
    params: {
      wheels: { type: 'strings', desc: 'Rolling wheels (default: every hinge bone named wheel/tyre/tire).' },
      ground: { type: 'enum', enum: ['mud', 'sand', 'snow', 'dirt'], default: 'mud', desc: 'What the tracks are pressed into (sets the colours).' },
      velocity: { type: 'number', min: 0.05, desc: 'Ground speed in m/s (default: read from the wheels turning in into, else about 9 wheel radii per second); rounded so the wheels turn a whole number of times per loop. (speed is the tempo, as for every gesture.)' },
      field: { type: 'bool', default: true, desc: 'A strip of that ground under the vehicle for the tracks to lie in.' },
      heading: { type: 'vec3', default: [0, 0, 1], desc: 'The way the vehicle faces (the tracks trail the other way).' },
    },
    duration: 1.6,
    example: { op: 'gesture', kind: 'tyre_tracks' },
    build(ctx, p) {
      setSpan(ctx, false);
      const D = ctx.D, floor = ctx.floor, fwd = norm(hz(p.heading)), right = [-fwd[2], 0, fwd[0]], beats = [];
      const hinge = ctx.bones().filter((n) => /wheel|tyre|tire/i.test(n) && jointType(ctx, n) === 'hinge');
      const wh = p.wheels?.length ? p.wheels.map((n) => { const b = ctx.find(n); if (!b) throw new Error(`gesture tyre_tracks.wheels: no bone '${n}'; this rig has ${rigList(ctx)}`); if (jointType(ctx, b) !== 'hinge') throw new Error(`gesture tyre_tracks.wheels: '${b}' is not a hinge joint (set_joint {bone:"${b}", type:"hinge", axis:"x"}) so it cannot roll`); return b; }) : hinge;
      if (!wh.length) throw new Error(`gesture tyre_tracks: needs wheels: hinge bones named wheel/tyre/tire (set_joint {type:"hinge"}); this rig has ${rigList(ctx)}. Name them with the wheels param.`);
      const axisOf = (n) => { const j = ctx.bone(n).joint || {}; return typeof j.axis === 'string' ? { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] }[j.axis] || [1, 0, 0] : Array.isArray(j.axis) ? norm(j.axis) : [1, 0, 0]; };
      const radius = (n) => Math.max(0.03, ctx.head(n)[1] - floor);
      const width = (n) => { const sol = (ctx.state.solids || []).filter((x) => x.bone === n); return sol.length ? Math.max(0.02, ...sol.map((x) => { const q = x.csg?.prim || x; return q.from && q.to ? dist(q.from, q.to) : 0.05; })) : Math.max(0.03, radius(n) * 0.6); };
      // the ground speed: from the roll already in the clip, the param, or the wheel size
      const into = ctx.baseClip ? ctx.clip(ctx.baseClip) : null;
      let speed = p.velocity, spin = true;
      if (speed == null && into?.keys?.[wh[0]]) {
        const k = into.keys[wh[0]], rate = (k.at(-1)[1] - k[0][1]) / Math.max(1e-6, k.at(-1)[0] - k[0][0]);
        const sp = Math.abs(rate) * (Math.PI / 180) * radius(wh[0]);
        if (sp > 0.05) { speed = sp; spin = false; }
      }
      speed = ctx.A(speed ?? Math.max(0.6, 9 * radius(wh[0])));
      if (spin) for (const n of wh) {
        const R = radius(n), turns = Math.max(1, Math.round((speed * D) / (2 * Math.PI * R))), sign = Math.sign(dot(axisOf(n), cross(UP, fwd))) || 1;
        beats.push({ bone: n, value: sign * 360 * turns * 3, at: [0, 3 * D], ease: 'linear', ...(n === wh[0] ? { note: 'rolling' } : {}) });
        if (n === wh[0]) speed = (turns * 2 * Math.PI * R) / D;
      }
      // one track per lane (front and rear wheels on one side share a lane), laid under the rearmost wheel in it
      const lanes = [];
      for (const n of [...wh].sort((a, b) => dot(ctx.head(a), fwd) - dot(ctx.head(b), fwd))) {
        const x = dot(ctx.head(n), right) + dot(sub(ctx.tail(n), ctx.head(n)), right) / 2, w = width(n);
        if (!lanes.some((l) => Math.abs(l.x - x) < Math.max(l.w, w) * 0.6)) lanes.push({ x, w, n, c: rv(add(add(scale(right, x), scale(fwd, dot(ctx.head(n), fwd))), [0, floor, 0])) });
      }
      const col = { mud: MUD, sand: SAND, snow: SNOW, dirt: { dent: '#5b4632', deep: '#3e2f20', rim: '#7a6148', wet: false } }[p.ground];
      const fieldCol = { mud: '#5e432b', sand: '#d8bf8a', snow: '#eef3fb', dirt: '#6e5640' }[p.ground];
      const n = Math.max(4, Math.round((speed * D) / Math.max(lanes[0].w * 1.3, 0.06))), P = D / n, pitch = speed * P, u = scale(fwd, -speed);
      const life = D - 0.04;
      // the blocks of track: one bone per block per lane, each laid once a loop under its wheel
      const steps = lanes.flatMap((l) => Array.from({ length: n }, (_, i) => ({ foot: l.n, t0: r4(i * P), t1: r4(i * P + 0.01), stance: 0.01, p: l.c, fwd: rv(fwd), u: rv(u), sole: { length: pitch, width: l.w, side: Math.sign(l.x) || 1 }, toeLift: l.c, D, travel: null })));
      const bones = steps.map((s) => {
        const b = fxb(ctx, `track_${s.foot.replace(/\W+/g, '_')}`, { at: s.p, dir: UP, length: 0.02 }), W = s.sole.width, L = pitch * 1.03;
        flatPiece(ctx, b, 'track_rim', s.p, fwd, [[-W * 0.62, -L / 2], [W * 0.62, -L / 2], [W * 0.62, L / 2], [-W * 0.62, L / 2]], { y: 0.0008, depth: 0.0016, color: col.rim });
        flatPiece(ctx, b, 'track', s.p, fwd, [[-W / 2, -L / 2], [W / 2, -L / 2], [W / 2, L / 2], [-W / 2, L / 2]], { y: 0.0016, depth: 0.0018, color: col.dent, material: col.wet ? 'wet' : 'matte' });
        for (let k = 0; k < 2; k++) { // chevron tread bars, pointing the way the wheel rolled
          const y = (k - 0.5) * L * 0.5, t = L * 0.1, d = W * 0.18;
          flatPiece(ctx, b, 'track_tread', s.p, fwd, [[-W * 0.45, y - d], [0, y], [W * 0.45, y - d], [W * 0.45, y - d + t], [0, y + t], [-W * 0.45, y - d + t]], { y: 0.0026, depth: 0.0006, color: col.deep });
        }
        return [b];
      });
      beats.push(...hideAll(bones.flat()));
      eachOccurrence(ctx, steps, life, bones, (o, b) => {
        beats.push({ bone: b, move: o.off, at: [o.T, o.T] }, { bone: b, scale: 1, at: [o.T, o.T] });
        ride(beats, b, o.T, life, o.off, o.u);
        beats.push({ bone: b, scale: [0.6, 1, 0.6], at: [o.T + life - 0.3, o.T + life - 0.06], note: 'fades into the distance' });
        beats.push({ bone: b, scale: 0, at: [o.T + life - 0.06, o.T + life] });
      });
      if (p.field) beats.push(...fieldBeats(ctx, steps.filter((s, i) => i % n === 0), floor, { name: 'track_field', color: fieldCol, y: -0.0005, trail: life }));
      // the body rumbles a little over the ground (whole cycles per loop)
      const body = ctx.find('body', 'chassis', 'hull', 'frame');
      if (body && jointType(ctx, body) === 'free' && !wh.includes(body)) beats.push({ bone: body, wiggle: { move: [0, 0.004 * Math.sqrt(speed), 0], rotate: [0.4, 0, 0.5], hz: Math.max(1, Math.round(9 * D)) / D, fade: 0 }, at: [0, 3 * D] });
      ctx.note(`tyre_tracks: ${lanes.length} track lanes under ${lanes.map((l) => l.n).join(', ')}, ${n} blocks each, at ${r4(speed)} m/s${spin ? ' (the wheels roll a whole number of turns per loop)' : ` (read from '${into.name}')`}`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ leaf_kick
  leaf_kick: {
    summary: 'Layer onto a walk through fallen leaves: a carpet of autumn leaves on the ground, and each foot kicks a few up as it swings through: they flip up off the toe, then flutter down slowly, rocking side to side like real falling leaves, land flat and lie there as the walker goes on.',
    params: {
      feet: FEET,
      count: { type: 'number', default: 5, min: 0, max: 10, desc: 'Leaves kicked up per step.' },
      litter: { type: 'number', default: 70, min: 0, max: 120, desc: 'Leaves lying on the ground strip.' },
      colors: { type: 'strings', default: ['#d9822b', '#c2451e', '#e8b231', '#8f5a2a', '#b83a1b'], desc: 'Leaf colours (autumn by default; greens for a summer lawn).' },
      size: { type: 'number', default: 1, min: 0.3, desc: 'Leaf size.' },
      field: { type: 'bool', default: true, desc: 'Brown earth under the leaves.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'leaf_kick', into: 'walk' },
    build(ctx, p) {
      // (review fixes: the kick barely happened - the leaves left the toe at lift-off, behind the body, and drifted
      // back at the ground speed, 1-3 cm off the toe - and the carpet was tiny confetti on a board. Now each foot
      // kicks as its toe scoops forward through the litter (the lowest point of its swing; at lift-off for a high
      // step), the leaves fly forward and up ~30 cm before they flutter down, and they and the carpet are bigger.)
      const { clip, steps: st0 } = readSteps(ctx, 'leaf_kick', p, { scroll: p.scroll });
      const steps = p.field ? atLevel(st0, ctx.floor + FIELD_UP) : st0, ground = steps[0].p[1];
      const D = ctx.D, Dw = clipLen(ctx, clip), beats = [], S = groundStrip(ctx, clip, steps, ground), Lf = Math.max(0.05, ctx.size * 0.085) * p.size;
      const cols = p.colors.length ? p.colors : ['#d9822b'];
      const leafShape = (L) => { const pts = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * 2 * Math.PI, y = Math.cos(a) * L * 0.5, w = Math.sin(a) * L * 0.3 * (1 - 0.35 * Math.max(0, Math.cos(a))) * (1 + 0.12 * Math.sin(5 * a)); pts.push([w, y]); } return pts; };
      const leaf = (c, key, i, big = 1) => {
        const b = fxb(ctx, 'leaf', { at: c, dir: UP, length: Lf * 0.5 }), yaw = ctx.rand(`ly${key}`) * Math.PI, d = [Math.sin(yaw), 0, Math.cos(yaw)], L = Lf * big * (0.8 + 0.3 * ctx.rand(`ls${key}`));
        const col = cols[Math.abs(Math.round(ctx.rand(`lc${key}`) * 7 + i)) % cols.length];
        flatPiece(ctx, b, 'leaf', c, d, leafShape(L), { y: 0.002, depth: 0.0015, color: col, material: 'matte' });
        flatPiece(ctx, b, 'leaf_rib', c, d, [[-L * 0.025, -L * 0.62], [L * 0.025, -L * 0.62], [L * 0.02, L * 0.42], [-L * 0.02, L * 0.42]], { y: 0.0032, depth: 0.0008, color: shade(col, 0.6), material: 'matte' });
        return b;
      };
      // ---- when each step's foot kicks: the lowest point of the toe's swing while it moves forward (it scoops
      // through the leaves), or just after lift-off when the swing stays high. {a: seconds after touchdown, at: the
      // toe there, in the frame of the step's own loop}
      const tr = steps[0].travel || [0, 0, 0];
      const toeAt = (s, t) => { const k = Math.floor(t / Dw), W = ctx.world(clip, t - k * Dw); return add(ctx.at(W, `${s.sole.toeBone}.tail`), scale(tr, k)); };
      const kickOf = new Map(), kickFor = (o) => {
        const t0 = ((o.t0 % Dw) + Dw) % Dw, key = `${o.foot}:${r4(t0)}`;
        if (kickOf.has(key)) return kickOf.get(key);
        const a0 = o.stance + 0.03, a1 = Dw - 0.08, n = 40;
        let best = null;
        for (let i = 0; i <= n; i++) {
          const a = a0 + ((a1 - a0) * i) / n, P = toeAt(o, t0 + a), Q = toeAt(o, t0 + a + 0.02), vf = dot(sub(Q, P), o.fwd) / 0.02;
          if (vf > 0.3 && (!best || P[1] < best.y)) best = { a, y: P[1], P };
        }
        const k = best && best.y - ctx.floor < 0.05 * ctx.size ? { a: best.a, at: best.P } : { a: o.stance + 0.04, at: toeAt(o, t0 + o.stance + 0.04) };
        kickOf.set(key, k);
        return k;
      };
      // ---- kicked leaves: flip up off the toe, then flutter down (slow fall, a sway with the leaf rocking into each
      // swing), land flat, lie, and go
      const g = Math.sqrt(ctx.size / 1.7), U = Math.max(...steps.map((s) => len(s.u))), kick = (o, c) => {
        const r1 = ctx.rand(`kv${o.si}_${c}`), r2 = ctx.rand(`ks${o.si}_${c}`), r3 = ctx.rand(`kr${o.si}_${c}`);
        return { vy: (2.9 + 0.4 * r1) * g, vf: U + (0.7 + 0.35 * r2) * g, vs: ((c + 0.5) / Math.max(1, p.count) - 0.5) * 1.8 * g, ph: r3 * Math.PI, f: 1.8 + 0.5 * r2 };
      };
      const budget = D - 0.06;
      const plan = (q, avail) => { // time to the top of the flip, the top height, the fall time (fits the loop), the rest
        const tUp = Math.min(0.32, q.vy / G), h = q.vy * tUp - 0.5 * G * tUp * tUp;
        let rest = Math.min(0.2, avail * 0.18), vt = Math.max(0.35 * g, h / Math.max(0.12, avail - tUp - rest));
        return { tUp, h, tFall: h / vt, rest, vt };
      };
      const lanes = steps.map((s, si) => [Array.from({ length: Math.round(p.count) }, (_, c) => leaf([s.toeLift[0], ground, s.toeLift[2]], `k${si}_${c}`, c, 1.3))]); // kicked leaves a little bigger: they are seen edge-on half the flip
      beats.push(...hideAll(lanes.flat(2)));
      eachOccurrence(ctx, steps, D + Dw, lanes, (o, lane) => {
        const right = [-o.fwd[2], 0, o.fwd[0]], K = kickFor(o), t0 = o.T + K.a, avail = budget;
        // where the toe kicks, as an offset from the leaf bones' bind point (on the ground under the toe at lift-off)
        const at0 = add(o.off, hz(sub(K.at, o.toeLift)));
        lane.forEach((b, c) => {
          const q = kick(o, c), pl = plan(q, avail), A = 0.035 * ctx.size * p.size, life = pl.tUp + pl.tFall + pl.rest, tau = 0.3;
          const side = scale(right, 1), drift = (a) => scale(o.u, a);
          const pos = (a) => {
            const go = tau * (1 - Math.exp(-a / tau)), lat = add(scale(o.fwd, q.vf * go), scale(side, q.vs * go));
            if (a <= pl.tUp) return add(add(add(at0, lat), [0, q.vy * a - 0.5 * G * a * a, 0]), drift(a));
            const f = Math.min(a - pl.tUp, pl.tFall), sway = A * Math.sin(2 * Math.PI * q.f * f + q.ph) * Math.min(1, f / 0.1) * (1 - f / (pl.tFall + 0.05));
            return add(add(add(at0, lat), add(scale(side, sway), [0, Math.max(0, pl.h - pl.vt * f), 0])), drift(a));
          };
          beats.push({ bone: b, rotate: [0, 0, 0], at: [t0, t0] });
          // (hidden for one bake frame first: the clip is baked at 30 fps, and the jump from where the leaf last lay
          // to the toe is spread over the frame before; grown in after it, the leaf never slides in from behind)
          scales(beats, b, t0, [[0, 0], [HOLD, 0], [HOLD + 0.04, 1, 'out'], [life - 0.14, 1], [life, 0, 'in']]);
          path(beats, b, t0, life, pos, 16);
          // the tumble of the flip, then rocking into each swing, then flat on the ground
          // (rotations made as quaternions and handed to the beats as XYZ euler: one whole flip, then rocking about the
          // way it was kicked, dying away as it lands)
          const ax = norm(add(right, scale(o.fwd, 0.4 * q.ph)));
          const rotAt = (a) => {
            if (a <= pl.tUp) return quatAxisAngle(ax, 2 * Math.PI * (a / pl.tUp));
            const f = Math.min(a - pl.tUp, pl.tFall), rock = 38 * Math.cos(2 * Math.PI * q.f * f + q.ph) * Math.min(1, f / 0.08) * Math.max(0, 1 - f / pl.tFall) ** 0.7;
            return quatAxisAngle(o.fwd, rock * Math.PI / 180);
          };
          const segs = 16;
          for (let i = 1; i <= segs; i++) { const a0 = ((pl.tUp + pl.tFall) * (i - 1)) / segs, a1 = ((pl.tUp + pl.tFall) * i) / segs; beats.push({ bone: b, rotate: eulerOf(rotAt(a1)), at: [t0 + a0, t0 + a1], ease: 'linear', ...(i === 1 ? { note: 'kicked up, tumbling' } : i === 6 ? { note: 'flutters down, rocking' } : {}) }); }
          beats.push({ bone: b, rotate: [0, 0, 0], at: [t0 + pl.tUp + pl.tFall, t0 + pl.tUp + pl.tFall + 0.05], note: 'lands flat' });
        });
      });
      // ---- the litter: leaves lying over the strip, crossing it once a loop
      const M = Math.round(p.litter);
      // (kept off the strip's edge: a leaf's length in from the side, so none lies on the bare floor)
      const xMax = S.Wd - Lf * 0.8;
      for (let j = 0; j < M; j++) { const f = S.filler(j, M), P0 = Math.abs(f.x) > xMax ? add(f.P0, scale(S.Rt, Math.sign(f.x) * xMax - f.x)) : f.P0, b = leaf(P0, `l${j}`, j); if (S.moving) S.fillerPasses(beats, b, f.ph); }
      if (p.field) beats.push(...fieldBeats(ctx, steps, ground, { name: 'leaf_earth', color: '#4a3424', y: -0.0005, trail: S.fieldTrail(), slope: true }));
      ctx.note(`leaf_kick: ${Math.round(p.count)} leaves kicked per step, ${M} on the ground`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },

  // ============================================================ sticky_step
  sticky_step: {
    summary: 'Layer onto a walk over something sticky (slime, gum, tar, honey): every footfall leaves a glossy splat, and as the foot lifts, gooey strands stretch from the splat up to the sole, thin out and SNAP, the ends springing back. Works on any floor (no mud needed).',
    params: {
      feet: FEET,
      goo: { type: 'enum', enum: ['slime', 'gum', 'tar', 'honey'], default: 'slime', desc: 'What it is (colour, shine and how far it stretches before it snaps: gum stretches longest, tar least).' },
      strands: { type: 'number', default: 3, min: 1, max: 4, desc: 'Strands per step.' },
      color: { type: 'color', desc: 'Your own goo colour.' },
      scroll: SCROLL,
    },
    duration: 1.2,
    example: { op: 'gesture', kind: 'sticky_step', into: 'walk' },
    build(ctx, p) {
      const { clip, steps } = readSteps(ctx, 'sticky_step', p, { scroll: p.scroll });
      const D = ctx.D, beats = [], G0 = { slime: ['#7fd13b', 0.2, 'gloss'], gum: ['#ff86bf', 0.28, 'matte'], tar: ['#24201c', 0.12, 'gloss'], honey: ['#e3a52a', 0.22, 'gloss'] }[p.goo];
      const col = p.color ?? G0[0], stretch = G0[1] * ctx.A(1), mat = G0[2], ns = Math.round(p.strands);
      const poseC = new Map(), pose = (t) => { const k = r4(((t % D) + D) % D); if (!poseC.has(k)) poseC.set(k, ctx.world(clip, k)); return poseC.get(k); };
      // a point on the sole (0 = heel, 1 = toe, x across) at span time t, in the span frame
      const soleAt = (sole, f, x, t) => {
        const W = pose(t), k = Math.floor(t / D), tr = steps[0].travel ? scale(steps[0].travel, k - 1) : [0, 0, 0];
        const toe = ctx.at(W, { at: `${sole.toeBone}.head`, offset: sub(sole.toe, ctx.head(sole.toeBone)) }), heel = ctx.at(W, { at: `${sole.heelBone}.head`, offset: sub(sole.heel, ctx.head(sole.heelBone)) });
        const fw = norm(hz(sub(toe, heel))), rt = [-fw[2], 0, fw[0]];
        return add(add(add(scale(heel, 1 - f), scale(toe, f)), scale(rt, x)), tr);
      };
      // (review fixes: the splat sat behind the toe - centred between the heel and toe of a foot that lands toe-down -
      // and the strands ran from the toe, which drags low on this walk, so they lay flat on the floor and were too thin
      // to see from a distance. The splat is now centred on the part of the sole that really touches the floor, and
      // the strands are thicker and hang from the part of the sole that rises highest as the foot lifts.)
      const life = fitLife(ctx, 1.2), rs = Math.max(0.006, steps[0].sole.width * 0.14);
      // the contact patch of a step: the sole points within 1.5 cm of the lowest at mid-stance, carried back to the
      // touchdown (the ground slides under the foot meanwhile); an offset from s.p
      const contact = (s) => {
        const tm = D + (((s.t0 + s.stance * 0.5) % D) + D) % D, pts = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((f) => soleAt(s.sole, f, 0, tm));
        const lo = Math.min(...pts.map((q) => q[1])), sel = pts.filter((q) => q[1] < lo + 0.015), c = scale(sel.reduce((a, q) => add(a, q), [0, 0, 0]), 1 / sel.length);
        return hz(sub(sub(c, scale(s.u, s.stance * 0.5)), s.p));
      };
      const lanes = steps.map((s, si) => {
        const cOff = contact(s), c = add(s.p, cOff), L = s.sole.length * 0.62, W = s.sole.width * 1.35;
        const b = fxb(ctx, `goo_${s.foot.replace(/\W+/g, '_')}`, { at: c, dir: UP, length: 0.02 });
        flatPiece(ctx, b, 'goo_splat', c, s.fwd, lumpy(oval(0, 0, W * 0.5, L * 0.5, 18), W * 0.18, s.sole.side * 2), { y: 0.0012, depth: 0.0024, color: col, material: mat, ...(mat === 'gloss' ? {} : { rough: 0.5 }) });
        flatPiece(ctx, b, 'goo_shine', c, s.fwd, oval(-0.12 * W, 0.1 * L, W * 0.12, L * 0.16, 10), { y: 0.0026, depth: 0.0006, color: shade(col, 1.35), material: mat });
        // where the strands leave the splat (spread over it) and which sole points they hang from (round the highest)
        const fTop = liftSpot((f, t) => soleAt(s.sole, f, 0, t), D + ((s.t0 + s.stance - 0.04) % D), 0.35);
        const spots = Array.from({ length: ns }, (_, i) => { const u = ns === 1 ? 0 : i / (ns - 1) - 0.5; return { f: Math.max(0, Math.min(1, fTop + u * 0.3)), x: u * 0.6, hf: u * 0.5 }; });
        const strands = spots.map((q) => { const at = add(add(c, scale(s.fwd, q.hf * L * 0.6)), scale([-s.fwd[2], 0, s.fwd[0]], q.x * W * 0.4)); return strandBone(ctx, rv([at[0], s.p[1] + 0.001, at[2]]), rs, col, 'goo_strand', { material: mat, rough: mat === 'gloss' ? 0.25 : 0.5, tone: 0.85 }); });
        return [{ b, strands, spots }];
      });
      beats.push(...hideAll(lanes.flat().flatMap((l) => [l.b, ...l.strands.map((x) => x.b)])));
      eachOccurrence(ctx, steps, life, lanes, (o, l) => {
        const T = o.T + 0.002, tl = o.T + o.stance;
        beats.push({ bone: l.b, move: o.off, at: [T, T] }, { bone: l.b, scale: [0.5, 1, 0.5], at: [T, T] });
        beats.push({ bone: l.b, scale: [1.08, 1, 1.08], at: [T, T + 0.08], ease: 'out', note: 'splat' }, { bone: l.b, scale: 1, at: [T + 0.08, T + 0.18], ease: 'snap' });
        ride(beats, l.b, T, life, o.off, o.u);
        beats.push({ bone: l.b, scale: [0.7, 1, 0.7], at: [T + life - 0.3, T + life - 0.05], ease: 'in' }, { bone: l.b, scale: 0, at: [T + life - 0.05, T + life] });
        l.strands.forEach((st, i) => {
          // the strand leaves its spot on the splat (riding the ground with it) for its point on the sole
          const q = l.spots[i], t0 = tl - 0.04 + 0.03 * i, hole0 = add(o.off, scale(o.u, t0 - o.T));
          strandBeats(beats, st, o, t0, { dur: Math.min(0.45, life - o.stance - 0.1), hole: (t) => add(hole0, scale(o.u, t - t0)), tip: (t) => soleAt(o.sole, q.f, q.x * o.sole.width * 0.5, t), maxLen: stretch * ctx.size * (0.85 + 0.3 * ctx.rand(`gs${o.si}_${i}`)), minLen: 0.008 * ctx.size, segs: 8 });
        });
      });
      ctx.note(`sticky_step: ${p.goo} splats and ${ns} strand(s) per step, snapping at about ${r4(stretch * ctx.size)} m`);
      return ctx.beats(clampBeats(ctx, beats), { wrap: true });
    },
  },
};

