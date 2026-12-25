// Poses + clips + linear-blend skinning on the CPU (used by checks, flex tests and GLB export).
// Bind pose has identity rotations. Rotations are XYZ-euler degrees about world-aligned axes at the joint, or one
// number for a bone with a hinge/slide joint (rig.js). Constraints (IK, aim, pistons) are solved in worldPose.
// Sign cheat-sheet (character faces +Z): +X tips "up" vectors forward and "down" vectors (legs) BACKWARD,
// so swing a leg forward with -X. For the LEFT arm (+X side) -Z lowers it, +Z raises it; mirror for the right.
import { sub, add, quatFromEuler, quatRotate, slerp, quatMul, quatInv, quatAxisAngle, norm, cross, dot } from './math.js';
import { Pose, solveConstraints, footOffset, jointLocal } from './rig.js';
import { personMotion, slackHands } from './people/motion.js';

const S = (x) => Math.sin(x);

// ---- walk / run with planted feet (needs the leg bones' bind geometry: upperLeg, lowerLeg, foot, toes? .L/.R)
// Each foot follows a real path on an in-place treadmill: it lands heel first (toes up), rolls flat, slides back at one
// steady speed (the ground speed), peels its heel up about the ball (the toes stay flat on the floor), and swings
// forward with clearance. The legs are solved to reach it (two-bone IK in the leg's side plane, knees forward), so the
// stance foot never sinks or skates. Stride, lift and crouch scale with the leg length, so a goblin takes short steps.
// Returns {legs(t) -> {rot, rootY}, phaseOf(t) -> 0..1 of the left leg} or null when the rig lacks the bones.
const DEG = 180 / Math.PI;
const smooth = (u) => u * u * (3 - 2 * u);
function plantedGait(run, amt, duration, geo) {
  const need = ['upperLeg', 'lowerLeg', 'foot'].flatMap((n) => [n + '.L', n + '.R']);
  if (!geo || need.some((n) => !geo.has(n))) return null;
  // upright bipeds only (the head above the hips): a quadruped's hind legs have a hock that bends the other way and
  // its front legs are arm bones; they keep the swing below (use trot or gait_clip for planted paws)
  const hd = geo.get('head') || geo.get('neck') || geo.get('chest'), hp = geo.get('hips');
  if (hd && hp && hd.head[1] - hp.head[1] < 0.5 * Math.abs(hd.head[2] - hp.head[2])) return null;
  const legs = ['L', 'R'].map((sd) => {
    const th = geo.get('upperLeg.' + sd), sh = geo.get('lowerLeg.' + sd), ft = geo.get('foot.' + sd), to = geo.get('toes.' + sd) || null;
    const H = [th.head[1], th.head[2]], K = [sh.head[1], sh.head[2]], A = [ft.head[1], ft.head[2]], B = [ft.tail[1], ft.tail[2]];
    const T = to ? [to.tail[1], to.tail[2]] : B;
    const l1 = Math.hypot(K[0] - H[0], K[1] - H[1]), l2 = Math.hypot(A[0] - K[0], A[1] - K[1]);
    if (!(l1 > 1e-3 && l2 > 1e-3)) return null;
    return { sd, th, sh, ft, to, H, K, A, B, T, l1, l2, ang1: Math.atan2(K[1] - H[1], K[0] - H[0]), ang2: Math.atan2(A[1] - K[1], A[0] - K[0]) };
  });
  if (legs.some((x) => !x)) return null;
  const L = legs[0].l1 + legs[0].l2;                                   // leg length (hip to ankle)
  const floor = Math.min(legs[0].A[0], legs[0].B[0], legs[0].T[0]);   // the sole's lowest point at bind
  const heel = [floor, legs[0].A[1]];                                  // a heel point under the ankle
  const duty = run ? 0.36 : 0.62;                                      // share of the cycle a foot is planted
  const S = (run ? 0.85 : 0.62) * L * amt;                             // how far the planted foot slides back
  const lift = (run ? 0.30 : 0.13) * L * Math.min(1.5, amt);           // swing clearance
  const heelOff = (run ? 40 : 28) * Math.min(1.4, amt);                // degrees the heel peels up at toe-off
  const toeUp = (run ? 6 : 12) * Math.min(1.4, amt);                   // degrees the toes are up at heel strike
  // the foot's pose in stance at u (0 = heel strike, 1 = toe-off): {ankle [y,z], pitch deg (+ = heel up)}
  const rotYZ = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const poseAt = (leg, u) => {
    const slide = S / 2 - S * u;
    let pitch = 0;
    if (u < 0.15) pitch = -toeUp * (1 - smooth(u / 0.15));             // toes come down after heel strike
    else if (u > 0.62) pitch = heelOff * smooth((u - 0.62) / 0.38);     // heel peels up about the ball
    // pivot: the heel while the toes are up, the ball while the heel is up; it sits on the floor, sliding back
    const piv = pitch < 0 ? [heel[0], heel[1]] : [leg.B[0], leg.B[1]];
    const pv = [floor + (pitch < 0 ? 0 : leg.B[0] - floor), piv[1] + slide];
    // rotating the foot about +X by `a` (rad): positive raises the ankle when pivoting on the ball
    const d = rotYZ([leg.A[0] - piv[0], leg.A[1] - piv[1]], pitch / DEG);
    return { ankle: [pv[0] + d[0], pv[1] + d[1]], pitch };
  };
  const footAt = (leg, p) => {
    if (p < duty) return { ...poseAt(leg, p / duty), planted: true };
    const u = (p - duty) / (1 - duty), e = smooth(u), a = poseAt(leg, 1), b = poseAt(leg, 0);
    const pitch = a.pitch + (b.pitch - a.pitch) * smooth(Math.min(1, u * 1.25));
    // the toes leave the floor flat and ease back in line with the foot over the first part of the swing
    return { ankle: [a.ankle[0] + (b.ankle[0] - a.ankle[0]) * e + lift * Math.sin(Math.PI * u), a.ankle[1] + (b.ankle[1] - a.ankle[1]) * e],
      pitch, toes: -Math.max(0, pitch) * (1 - smooth(Math.min(1, u * 2.5))), planted: false };
  };
  // how far the hips must drop so both feet reach every planted pose with a slightly bent knee
  const reach = 0.985;
  let drop = 0.02 * L;
  for (let i = 0; i <= 40; i++) for (const leg of legs) {
    const f = footAt(leg, (duty * i) / 40), dz = f.ankle[1] - leg.H[1], need = leg.H[0] - f.ankle[0] - Math.sqrt(Math.max(0, (reach * (leg.l1 + leg.l2)) ** 2 - dz * dz));
    drop = Math.max(drop, need);
  }
  drop *= 1.02;
  const bob = (run ? 0.05 : 0.018) * L * amt;
  const solve = (leg, rootY, f) => {
    const hip = [leg.H[0] + rootY, leg.H[1]], dy = f.ankle[0] - hip[0], dz = f.ankle[1] - hip[1];
    const d = Math.min(Math.hypot(dy, dz), (leg.l1 + leg.l2) * 0.9999), base = Math.atan2(dz, dy);
    const c = Math.max(-1, Math.min(1, (leg.l1 * leg.l1 + d * d - leg.l2 * leg.l2) / (2 * leg.l1 * d)));
    // two knee solutions; take the one in FRONT of the hip-ankle line (knees bend forward)
    let best = null;
    for (const sg of [1, -1]) {
      const a1 = base + sg * Math.acos(c), knee = [hip[0] + leg.l1 * Math.cos(a1), hip[1] + leg.l1 * Math.sin(a1)];
      const ankle = [hip[0] + d * Math.cos(base), hip[1] + d * Math.sin(base)];
      const a2 = Math.atan2(ankle[1] - knee[1], ankle[0] - knee[0]);
      if (!best || knee[1] > best.knee[1]) best = { a1, a2, knee };
    }
    const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180; // (atan2 differences can come out a turn off)
    const thigh = wrap((best.a1 - leg.ang1) * DEG), shin = wrap((best.a2 - leg.ang2) * DEG);
    return { thigh, shin: wrap(shin - thigh), foot: wrap(f.pitch - shin), toes: f.toes ?? (f.planted && f.pitch > 0 ? -f.pitch : 0) };
  };
  return {
    drop, S, speed: S / (duty * duration),
    // both legs standing where they are bound while the hips move by rootY (a planted idle)
    stand(rootY) {
      const rot = {};
      for (const leg of legs) {
        const j = solve(leg, rootY, { ankle: leg.A, pitch: 0, planted: true });
        rot['upperLeg.' + leg.sd] = [j.thigh, 0, 0]; rot['lowerLeg.' + leg.sd] = [j.shin, 0, 0]; rot['foot.' + leg.sd] = [j.foot, 0, 0];
        if (leg.to) rot['toes.' + leg.sd] = [j.toes, 0, 0];
      }
      return rot;
    },
    legs(t) {
      const p = (((t / duration) % 1) + 1) % 1;
      // hips: highest at each leg's mid-stance, lowest at double support (walk); low in stance, high in flight (run)
      const rootY = run ? -drop - bob * Math.max(Math.sin(Math.PI * Math.min(1, p / duty)) * (p < duty ? 1 : 0), Math.sin(Math.PI * Math.min(1, (((p + 0.5) % 1) / duty))) * (((p + 0.5) % 1) < duty ? 1 : 0)) + bob * 0.3
        : -drop + bob * 0.5 * (1 + Math.cos(4 * Math.PI * (p - duty / 2)));
      const rot = {};
      for (const leg of legs) {
        const q = leg.sd === 'L' ? p : (p + 0.5) % 1, j = solve(leg, rootY, footAt(leg, q));
        rot['upperLeg.' + leg.sd] = [j.thigh, 0, 0];
        rot['lowerLeg.' + leg.sd] = [j.shin, 0, 0];
        rot['foot.' + leg.sd] = [j.foot, 0, 0];
        if (leg.to) rot['toes.' + leg.sd] = [j.toes, 0, 0];
      }
      return { rot, rootY, p };
    },
  };
}

// ---- four legs on the ground (walk / trot / run / idle of a quadruped whose clip says `planted`)
// plantedGait's idea for four paws: each paw tip follows a real path on an in-place treadmill. While it is down it
// slides back at one steady speed, peeling its heel up about the tip before it lifts; in the air it curls and reaches
// forward. Each leg's upper and lower bones are solved to it (two-bone IK in the side plane, bent the way the bind pose
// bends), so a planted paw never skates. Nothing between hips and shoulders turns: that would drag the front paws.
const GAIT4 = {
  walk: { duty: 0.66, stride: 0.42, lift: 0.1, curl: 35, heel: 22, bob: 0.012, phase: { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 } },
  trot: { duty: 0.48, stride: 0.5, lift: 0.14, curl: 45, heel: 28, bob: 0.024, phase: { HL: 0, FR: 0, HR: 0.5, FL: 0.5 } },
  run: { duty: 0.36, stride: 0.62, lift: 0.2, curl: 60, heel: 34, bob: 0.045, phase: { HL: 0, HR: 0.12, FL: 0.5, FR: 0.62 } },
  idle: { duty: 1, stride: 0, lift: 0, curl: 0, heel: 0, bob: 0.012, phase: { HL: 0, FL: 0, HR: 0, FR: 0 } },
};
const LEGS4 = [['FL', 'upperArm.L', 'lowerArm.L', 'hand.L', null, -1], ['FR', 'upperArm.R', 'lowerArm.R', 'hand.R', null, -1],
  ['HL', 'upperLeg.L', 'lowerLeg.L', 'foot.L', 'toes.L', 1], ['HR', 'upperLeg.R', 'lowerLeg.R', 'foot.R', 'toes.R', 1]];
const rotYZ = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)]; // [y, z] about +X
const wrapDeg = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

// null unless the rig stands on four legs: front paws on the floor too, well ahead of the hind ones
function fourLegs(geo) {
  if (!geo || LEGS4.some(([, a, b, c]) => !geo.has(a) || !geo.has(b) || !geo.has(c))) return null;
  const yz = (p) => [p[1], p[2]];
  const legs = LEGS4.map(([key, a, b, c, d, knee]) => {
    const H = yz(geo.get(a).head), K = yz(geo.get(b).head), J = yz(geo.get(c).head), P = yz(geo.get(c).tail);
    const l1 = Math.hypot(K[0] - H[0], K[1] - H[1]), l2 = Math.hypot(J[0] - K[0], J[1] - K[1]);
    const cross = (K[0] - H[0]) * (J[1] - K[1]) - (K[1] - H[1]) * (J[0] - K[0]);
    return { key, a, b, c, d: d && geo.has(d) ? d : null, H, J, P, l1, l2,
      ang1: Math.atan2(K[1] - H[1], K[0] - H[0]), ang2: Math.atan2(J[1] - K[1], J[0] - K[0]),
      bend: Math.abs(cross) > 0.05 * l1 * l2 ? Math.sign(cross) : knee }; // a straight leg: knees forward, elbows back
  });
  if (legs.some((x) => !(x.l1 > 1e-3 && x.l2 > 1e-3))) return null;
  const h = legs[2], L = h.l1 + h.l2 + Math.hypot(h.P[0] - h.J[0], h.P[1] - h.J[1]); // hind leg, hip to paw
  const floor = Math.min(...legs.map((x) => x.P[0]));
  if (legs[0].P[0] - floor > 0.15 * L || Math.abs(legs[0].H[1] - h.H[1]) < 0.4 * L) return null;
  return { legs, L };
}

function quadGait(kind, amt, duration, geo) {
  const G = GAIT4[kind], Q = G && fourLegs(geo);
  if (!Q) return null;
  const { legs, L } = Q, k = Math.min(1.4, amt), bob = G.bob * L * k;
  const lift = G.lift && Math.max(G.lift * L * k, Math.min(0.008, 0.25 * L)); // a mouse's paw still has to leave the floor
  // no longer a step than the shortest leg can take: sprawled legs (turtle, crocodile) are short seen from the side
  const S = Math.min(G.stride * L * k, ...legs.map((x) => 1.4 * Math.max(0, 0.9 * (x.l1 + x.l2) - Math.abs(x.J[1] - x.H[1]))));
  // the paw at u of its stance (0 = touch-down in front, 1 = toe-off): {J: the joint above the paw, pitch deg}
  const stance = (leg, u) => {
    const pitch = u > 0.7 ? G.heel * k * smooth((u - 0.7) / 0.3) : 0;
    const d = rotYZ([leg.J[0] - leg.P[0], leg.J[1] - leg.P[1]], pitch / DEG);
    return { J: [leg.P[0] + d[0], leg.P[1] + S * (0.5 - u) + d[1]], pitch, toes: -pitch };
  };
  const pawAt = (leg, p) => {
    if (kind === 'idle') return { J: leg.J, pitch: 0, toes: 0 };
    if (p < G.duty) return stance(leg, p / G.duty);
    const u = (p - G.duty) / (1 - G.duty), e = u * u * u * (u * (6 * u - 15) + 10), a = stance(leg, 1), b = stance(leg, 0); // still at both ends
    // the paw TIP flies the arc and the joint above it follows the curl, so a curled paw never dips back to the floor
    const pitch = a.pitch * (1 - smooth(Math.min(1, u * 1.6))) + G.curl * k * Math.sin(Math.PI * u), d = [leg.P[0] - leg.J[0], leg.P[1] - leg.J[1]];
    const tip = (q) => { const r = rotYZ(d, q.pitch / DEG); return [q.J[0] + r[0], q.J[1] + r[1]]; };
    const ta = tip(a), tb = tip(b), r = rotYZ(d, pitch / DEG);
    return { J: [ta[0] + (tb[0] - ta[0]) * e + lift * Math.sin(Math.PI * u) - r[0], ta[1] + (tb[1] - ta[1]) * e - r[1]], pitch, toes: -a.pitch * (1 - smooth(Math.min(1, u * 2))) };
  };
  // the body drops just enough for every paw to reach both ends of its stride with a bent leg
  let drop = kind === 'idle' ? 0 : 0.015 * L;
  for (let i = 0; i <= 40 && kind !== 'idle'; i++) for (const leg of legs) {
    const f = stance(leg, i / 40), dz = f.J[1] - leg.H[1];
    drop = Math.max(drop, leg.H[0] - f.J[0] - Math.sqrt(Math.max(0, (0.99 * (leg.l1 + leg.l2)) ** 2 - dz * dz)));
  }
  const solve = (leg, rootY, f, rot) => {
    const H = [leg.H[0] + rootY, leg.H[1]], dy = f.J[0] - H[0], dz = f.J[1] - H[1];
    const d = Math.max(Math.abs(leg.l1 - leg.l2) + 1e-4, Math.min(Math.hypot(dy, dz), (leg.l1 + leg.l2) * 0.9999)), base = Math.atan2(dz, dy);
    const c = Math.max(-1, Math.min(1, (leg.l1 * leg.l1 + d * d - leg.l2 * leg.l2) / (2 * leg.l1 * d)));
    let best = null;
    for (const sg of [1, -1]) { // the two knee solutions; keep the one that bends like the bind pose
      const a1 = base + sg * Math.acos(c), K = [H[0] + leg.l1 * Math.cos(a1), H[1] + leg.l1 * Math.sin(a1)], J = [H[0] + d * Math.cos(base), H[1] + d * Math.sin(base)];
      const score = leg.bend * ((K[0] - H[0]) * (J[1] - K[1]) - (K[1] - H[1]) * (J[0] - K[0]));
      if (!best || score > best.score) best = { a1, a2: Math.atan2(J[1] - K[1], J[0] - K[0]), score };
    }
    const up = wrapDeg((best.a1 - leg.ang1) * DEG), low = wrapDeg((best.a2 - leg.ang2) * DEG);
    rot[leg.a] = [up, 0, 0]; rot[leg.b] = [wrapDeg(low - up), 0, 0]; rot[leg.c] = [wrapDeg(f.pitch - low), 0, 0];
    if (leg.d) rot[leg.d] = [f.toes, 0, 0];
  };
  return {
    speed: S / (G.duty * duration),
    legs(t) {
      const p = (((t / duration) % 1) + 1) % 1;
      // up and down twice a cycle (walk, trot), once for a gallop; breathing when standing
      const wave = kind === 'run' ? 0.5 * (1 + Math.sin(2 * Math.PI * p)) : kind === 'idle' ? 0.5 * (1 - Math.sin(2 * Math.PI * p)) : 0.5 * (1 + Math.cos(4 * Math.PI * (p - G.duty / 2)));
      const rootY = -(drop + bob) + bob * wave, rot = {};
      for (const leg of legs) solve(leg, rootY, pawAt(leg, (((p - G.phase[leg.key]) % 1) + 1) % 1), rot);
      return { rot, rootY, p };
    },
  };
}

// Returns fn(t) -> { rot: {bone: [rx,ry,rz]}, root: [dx,dy,dz] }
// geo: Map name -> bone (bind geometry) when the caller has it; walk/run then plant the feet (plantedGait)
// planted: keep every foot on the ground (four-legged walk / trot / run / idle, a standing idle for bipeds)
// flap {spread}: the local rotation of each wing_1..3 bone that opens the wing (a named pose's, or 'auto': straight out
// to the side, a little up), and the axis the beat turns it about: the body's +Z seen from that bone's parent, so the
// open wing rises and falls like the plain flap does about a wing drawn open.
const fromTo = (a, b) => { const d = dot(a, b); if (d < -0.999999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; } const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q); return q.map((x) => x / l); };
function wingSpread(spread, geo, pose) {
  if (!spread) return null;
  const out = {};
  for (const [sd, sg] of [['L', 1], ['R', -1]]) {
    let C = [0, 0, 0, 1];
    const T = norm([sg, Math.tan(6 / DEG), 0]);
    for (let k = 1; k <= 3; k++) {
      const n = `wing_${k}.${sd}`, b = geo?.get(n);
      if (!b) break;
      let q;
      if (spread === 'auto') q = fromTo(norm(sub(b.tail, b.head)), quatRotate(quatInv(C), T));
      else q = pose?.[n] || [0, 0, 0, 1];
      out[n] = { q, axis: quatRotate(quatInv(C), [0, 0, 1]) };
      C = quatMul(C, q);
    }
  }
  return Object.keys(out).length ? out : null;
}
function proceduralFn(kind, speed, amt, names, geo = null, drop = 40, planted = false, opts = {}) {
  const has = (n) => names.has(n);
  const tails = [...names].filter((n) => /^tail_\d+$/.test(n)).sort((a, b) => +a.split('_')[1] - +b.split('_')[1]);
  const duration = { idle: 3, walk: 1.1, run: 0.7, wave: 1.6, trot: 0.8, wag: 0.9, slither: 1.6, swim: 1.0, flap: 0.6, undulate: 2.4, scuttle: 0.7 }[kind] / speed;
  // creature chains, in order: spine_1..n, arm<i>_1..k.L/.R, leg<i>_1.L/.R, wing_1..3.L/.R
  const num = (re) => [...names].map((n) => [n, re.exec(n)]).filter(([, m]) => m).sort((a, b) => a[1].slice(1).map(Number).join('.').localeCompare(b[1].slice(1).map(Number).join('.'), undefined, { numeric: true }));
  const spine = num(/^spine_(\d+)$/).map(([n]) => n);
  const w = (2 * Math.PI) / duration;
  const quad = planted ? quadGait(kind, amt, duration, geo) : null;
  const gait = !quad && (kind === 'walk' || kind === 'run' || (planted && kind === 'idle')) ? plantedGait(kind === 'run', amt, duration, geo) : null;
  const open = kind === 'flap' ? wingSpread(opts.spread, geo, opts.spreadPose) : null;
  const fn = (t) => {
    const r = {}, ph = w * t, quats = {};
    let root = [0, 0, 0];
    const armsDown = has('shoulder.L') ? drop : 0;
    if (quad) { // four paws planted; the head and tail carry the life
      const g = quad.legs(t), u = 2 * Math.PI * g.p;
      Object.assign(r, g.rot);
      root = [0, g.rootY, 0];
      if (kind === 'idle') {
        r.neck = [2.5 * amt * Math.sin(u), 0, 0];
        r.head = [-2 * amt * Math.sin(u + 0.8), 7 * amt * Math.sin(u), 0];
        for (const [i, n] of tails.entries()) r[n] = [0, 9 * amt * Math.sin(2 * u - i * 0.6), 0];
      } else {
        const beat = kind === 'run' ? u : 2 * u;
        r.neck = [(kind === 'run' ? 7 : 3.5) * amt * Math.sin(beat), 0, 0];
        r.head = [(kind === 'run' ? -5 : -2.5) * amt * Math.sin(beat), 0, 0];
        for (const [i, n] of tails.entries()) r[n] = [(kind === 'walk' ? 0 : 6) * amt * Math.sin(beat - i * 0.5), 12 * amt * Math.sin(u - i * 0.7), 0];
      }
    } else if (kind === 'idle') {
      r.spine = [2 * amt * S(ph), 0, 0];
      r.chest = [1.5 * amt * S(ph + 0.4), 0, 0];
      r.head = [-2 * amt * S(ph + 0.8), 4 * amt * S(ph * 0.5), 0];
      if (has('upperArm.L')) { r['upperArm.L'] = [0, 0, -armsDown - 2 * amt * S(ph)]; r['upperArm.R'] = [0, 0, armsDown + 2 * amt * S(ph)]; }
      if (has('lowerArm.L')) { r['lowerArm.L'] = [-8, 0, 0]; r['lowerArm.R'] = [-8, 0, 0]; }
      root = [0, -0.006 * amt * (1 + S(ph)), 0];
      if (gait) Object.assign(r, gait.stand(root[1])); // knees take up the breath, the feet stay on the floor
      for (const [i, n] of tails.entries()) r[n] = [0, 10 * amt * S(ph - i * 0.5), 0];
    } else if ((kind === 'walk' || kind === 'run') && gait) {
      const run = kind === 'run', A = (run ? 42 : 28) * amt, g = gait.legs(t);
      Object.assign(r, g.rot);
      // arms and torso counter the legs: the left arm is back when the left foot lands (p = 0)
      const c = Math.cos(2 * Math.PI * g.p);
      r['upperArm.L'] = [A * 0.8 * c, 0, -armsDown];
      r['upperArm.R'] = [-A * 0.8 * c, 0, armsDown];
      r['lowerArm.L'] = [-(run ? 60 : 15) - 10 * amt * c, 0, 0];
      r['lowerArm.R'] = [-(run ? 60 : 15) + 10 * amt * c, 0, 0];
      r.spine = [run ? 12 : 3, 6 * amt * c, 0];
      r.chest = [0, -9 * amt * c, 0];
      r.head = [run ? -8 : -2, 3 * amt * c, 0];
      root = [0, g.rootY, 0];
      for (const [i, n] of tails.entries()) r[n] = [0, 12 * amt * Math.sin(2 * Math.PI * g.p - i * 0.6), 0];
    } else if (kind === 'walk' || kind === 'run') { // no leg geometry (names only): the old swing, feet not planted
      const run = kind === 'run', A = (run ? 42 : 28) * amt;
      r['upperLeg.L'] = [-A * S(ph), 0, 0];
      r['upperLeg.R'] = [A * S(ph), 0, 0];
      r['lowerLeg.L'] = [(run ? 70 : 35) * amt * Math.max(0, S(ph - 1.2)) + 5, 0, 0];
      r['lowerLeg.R'] = [(run ? 70 : 35) * amt * Math.max(0, S(ph + Math.PI - 1.2)) + 5, 0, 0];
      r['foot.L'] = [8 * amt * S(ph + 0.6), 0, 0];
      r['foot.R'] = [-8 * amt * S(ph + 0.6), 0, 0];
      r['upperArm.L'] = [A * 0.8 * S(ph), 0, -armsDown];
      r['upperArm.R'] = [-A * 0.8 * S(ph), 0, armsDown];
      r['lowerArm.L'] = [-(run ? 60 : 15) - 10 * amt * S(ph), 0, 0];
      r['lowerArm.R'] = [-(run ? 60 : 15) + 10 * amt * S(ph), 0, 0];
      r.spine = [run ? 12 : 3, 6 * amt * S(ph), 0];
      r.chest = [0, -9 * amt * S(ph), 0];
      r.head = [run ? -8 : -2, 3 * amt * S(ph), 0];
      root = [0, -(run ? 0.05 : 0.02) * amt * Math.abs(Math.cos(ph)), 0];
      for (const [i, n] of tails.entries()) r[n] = [0, 12 * amt * S(ph - i * 0.6), 0];
    } else if (kind === 'wave') {
      r['upperArm.R'] = [0, 0, -95];
      r['lowerArm.R'] = [0, 0, -25 + 25 * amt * S(ph * 2)];
      r['hand.R'] = [0, 0, 10 * S(ph * 2 + 0.5)];
      r['upperArm.L'] = [0, 0, -armsDown];
      r.head = [0, -10, 4 * S(ph)];
      r.chest = [0, 0, 3 * S(ph)];
    } else if (kind === 'trot') {
      const A = 26 * amt;
      r['upperArm.L'] = [-A * S(ph), 0, 0]; r['upperLeg.R'] = [-A * S(ph), 0, 0];
      r['upperArm.R'] = [A * S(ph), 0, 0]; r['upperLeg.L'] = [A * S(ph), 0, 0];
      r['lowerArm.L'] = [30 * amt * Math.max(0, S(ph + 0.5)), 0, 0]; r['lowerArm.R'] = [30 * amt * Math.max(0, S(ph + Math.PI + 0.5)), 0, 0];
      r['lowerLeg.L'] = [-25 * amt * Math.max(0, S(ph + Math.PI + 0.5)), 0, 0]; r['lowerLeg.R'] = [-25 * amt * Math.max(0, S(ph + 0.5)), 0, 0];
      r.neck = [4 * amt * S(ph * 2), 0, 0];
      r.spine = [0, 0, 3 * amt * S(ph)];
      root = [0, -0.02 * amt * Math.abs(Math.cos(ph)), 0];
      for (const [i, n] of tails.entries()) r[n] = [10 + 5 * S(ph * 2), 18 * amt * S(ph * 2 - i * 0.7), 0];
    } else if (kind === 'wag') {
      for (const [i, n] of tails.entries()) r[n] = [0, 25 * amt * S(ph - i * 0.8), 0];
    } else if (kind === 'slither') { // a side-to-side wave travelling from the head down the body; the head stays aimed
      spine.forEach((n, i) => { r[n] = [0, 13 * amt * S(ph - i * 0.85), 0]; });
      if (spine.length) r.head = [0, -9 * amt * S(ph + 0.5), 0]; // (only with a spine chain: a humanoid's head alone is no snake)
    } else if (kind === 'swim') { // body wave growing toward the tail, fins paddling, jaw breathing
      const n = Math.max(1, spine.length);
      spine.forEach((nm, i) => { r[nm] = [0, (3 + 12 * (i / Math.max(1, n - 1))) * amt * S(ph - i * 0.75), 0]; });
      r.tailfin = [0, 20 * amt * S(ph - n * 0.75), 0];
      r['fin_pectoral.L'] = [0, 0, 18 * amt * S(ph * 2)]; r['fin_pectoral.R'] = [0, 0, -18 * amt * S(ph * 2)];
      r.fin_dorsal = [0, 6 * amt * S(ph - 0.8), 0];
      if (spine.length) { r.jaw = [6 * amt * (1 + S(ph * 0.5)) * 0.5, 0, 0]; r.head = [0, -4 * amt * S(ph + 0.4), 0]; }
    } else if (kind === 'flap') { // wings beat: shoulder leads, forearm and hand follow a little later
      for (const [sd, sg] of [['L', 1], ['R', -1]]) {
        r[`wing_1.${sd}`] = [0, 0, sg * 42 * amt * S(ph)];
        r[`wing_2.${sd}`] = [0, 0, sg * 22 * amt * S(ph - 0.7)];
        r[`wing_3.${sd}`] = [0, 0, sg * 18 * amt * S(ph - 1.2)];
        // spread: the wing is opened first, then beats about the open pose (the same beat, about the body's front axis)
        if (open) for (const k of [1, 2, 3]) { const n = `wing_${k}.${sd}`, o = open[n]; if (o) { quats[n] = quatMul(quatAxisAngle(o.axis, r[n][2] / DEG), o.q); delete r[n]; } }
      }
      if (has('wing_1.L') || has('wing_1.R')) {
        for (const [i, n] of tails.entries()) r[n] = [6 * amt * S(ph - 0.5 - i * 0.4), 0, 0];
        r.head = [-4 * amt * S(ph + 1), 0, 0];
        root = [0, 0.02 * amt * S(ph - Math.PI / 2), 0];
      }
    } else if (kind === 'undulate') { // tentacles curl in waves running out to the tips, each arm a little out of step
      for (const [n, m] of num(/^arm(\d+)_(\d+)\.(L|R)$/)) {
        const i = +m[1], k = +m[2], s = m[3] === 'L' ? 1 : -1;
        r[n] = [7 * amt * S(ph - k * 0.7 + i * 1.3), s * 10 * amt * S(ph * 0.5 - k * 0.6 + i * 0.9), 0];
      }
      r.mantle = [4 * amt * S(ph * 0.5), 3 * amt * S(ph * 0.25), 0];
      root = [0, 0.01 * amt * (1 + S(ph * 0.5)), 0];
    } else if (kind === 'scuttle') { // FK leg cycling, alternating sets (feet slide: for planted feet use add_ik + gait_clip)
      for (const [n, m] of num(/^leg(\d+)_1\.(L|R)$/)) {
        const i = +m[1], sd = m[2], s = sd === 'L' ? 1 : -1, off = ((i + (sd === 'R' ? 1 : 0)) % 2) * Math.PI;
        r[n] = [0, -s * 16 * amt * S(ph + off), s * 13 * amt * Math.max(0, Math.cos(ph + off))];
      }
      for (const [n, m] of num(/^antenna_(\d+)\.(L|R)$/)) r[n] = [5 * amt * S(ph * 2 + +m[1]), (m[2] === 'L' ? 1 : -1) * 6 * amt * S(ph + +m[1]), 0];
      root = [0, -0.004 * amt * Math.abs(S(ph)), 0];
    }
    for (const k of Object.keys(r)) if (!has(k)) delete r[k];
    for (const k of Object.keys(quats)) if (!has(k)) delete quats[k];
    return Object.keys(quats).length ? { rot: r, quats, root } : { rot: r, root };
  };
  return { fn, duration, fk: planted && !!(quad || gait) }; // fk: the legs are solved here, IK must not override them
}

// Keyed clips. keys: {bone: [[t, value], ...]} where value is [rx,ry,rz] euler degrees, or ONE number for a bone
// with a hinge (degrees about its axis) or slide joint (metres along it). moves: {bone: [[t,[dx,dy,dz]]]} parent-frame
// offsets; positions: {bone: [[t,[x,y,z]]]} absolute world points (IK/aim targets); root: hips offsets.
// interp: 'linear' (default; euler channels as typed), 'ease' (stop-and-go: zero speed at every key - robotic moves),
// 'smooth' (monotone cubic through the keys - no overshoot - on euler channels). gait: generated IK foot paths (see rig.js footOffset).
const ease = (u) => u * u * (3 - 2 * u);
// Euler keys interpolate PER CHANNEL, as typed (like Blender/Maya euler curves): [0,0,0] -> [0,200,0] turns +200
// (a quaternion slerp would take the short way, -160, which breaks turntables and turrets). Numbers (hinge/slide)
// and vectors (moves/positions/root) interpolate the same way.
export function interpKeys(keys, t, mode, loop, duration) {
  const n = keys.length;
  if (!n) return null;
  if (n === 1 || t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const [ta, a] = keys[i], [tb, b] = keys[i + 1];
  let u = (t - ta) / (tb - ta || 1);
  if (typeof a === 'number' || typeof b === 'number') {
    if (mode === 'smooth') return catmull(keys, i, u, loop, duration, (v) => [v])[0];
    if (mode === 'ease') u = ease(u);
    return a + (b - a) * u;
  }
  if (mode === 'smooth') return catmull(keys, i, u, loop, duration, (v) => v);
  if (mode === 'ease') u = ease(u);
  return a.map((v, k) => v + (b[k] - v) * u);
}
// A rotation typed or saved with a few decimals is not quite unit length, which scaled the bone a hair here while the GLB's
// player normalises it (0.2 mm apart on a 7 m T. rex). A key that is unit length already is returned untouched.
const unit = (q) => { const l = Math.hypot(...q); return Math.abs(l - 1) < 1e-9 || !(l > 0) ? q : q.map((v) => v / l); };
function slerpKeys(keys, t) {
  const n = keys.length;
  if (n === 1 || t <= keys[0][0]) return unit(keys[0][1]);
  if (t >= keys[n - 1][0]) return unit(keys[n - 1][1]);
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const [ta, a] = keys[i], [tb, b] = keys[i + 1];
  return slerp(unit(a), unit(b), (t - ta) / (tb - ta || 1));
}
// A key list saved before add_clip validated its keys may be empty or hold wrong shapes: skip it, don't crash.
const okKeys = (keys, want) => Array.isArray(keys) && keys.length > 0 && keys.every((k) => Array.isArray(k) && typeof k[0] === 'number' && Number.isFinite(k[0])
  && (want === 'rot' ? (typeof k[1] === 'number' || (Array.isArray(k[1]) && k[1].length === 3)) : Array.isArray(k[1]) && k[1].length === 3));
// Monotone cubic Hermite through the keys (Fritsch-Carlson), per component, aware of uneven key spacing: passes
// every key, never overshoots between two keys (a hinge keyed 0 -> 25 -> 0 never dips below 0), smooth speed.
function catmull(keys, i, u, loop, duration, wrap) {
  const n = keys.length, cyc = loop && keys[0][0] <= 1e-6 && Math.abs(keys[n - 1][0] - duration) < 1e-6 && n > 2;
  const T = (k) => (k < 0 ? (cyc ? keys[n - 2][0] - duration : keys[0][0] - 1) : k >= n ? (cyc ? keys[1][0] + duration : keys[n - 1][0] + 1) : keys[k][0]);
  const V = (k) => wrap(k < 0 ? (cyc ? keys[n - 2][1] : keys[0][1]) : k >= n ? (cyc ? keys[1][1] : keys[n - 1][1]) : keys[k][1]);
  const p0 = V(i - 1), p1 = V(i), p2 = V(i + 1), p3 = V(i + 2);
  const h0 = T(i) - T(i - 1), h = T(i + 1) - T(i) || 1e-9, h2 = T(i + 2) - T(i + 1);
  const tan = (a, b, c, ha, hb) => { // slope at b between segments a-b and b-c
    const d0 = (b - a) / (ha || 1e-9), d1 = (c - b) / (hb || 1e-9);
    if (d0 * d1 <= 0) return 0;
    const m = (d0 + d1) / 2;
    return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(d0), 3 * Math.abs(d1));
  };
  const u2 = u * u, u3 = u2 * u;
  const H00 = 2 * u3 - 3 * u2 + 1, H10 = u3 - 2 * u2 + u, H01 = -2 * u3 + 3 * u2, H11 = u3 - u2;
  return p1.map((_, k) => H00 * p1[k] + H10 * h * tan(p0[k], p1[k], p2[k], h0, h) + H01 * p2[k] + H11 * h * tan(p1[k], p2[k], p3[k], h, h2));
}

// add_clip {onto}: the base clip's pose with this clip's own tracks on top (a keyed bone replaces the base's track,
// root offsets add, morphs / scales / disabled constraints merge). ownIk (add_clip layerIk): the layered clip's ik:false
// turns IK off on top of the base (without it, as older docs played, the base's solve holds)
function layerPose(b, o, ownIk = false) {
  const r = { ...b };
  if (ownIk && o.solve === 'pistons') r.solve = 'pistons';
  for (const k of ['rot', 'quats', 'offs', 'at']) r[k] = { ...(b[k] || {}), ...(o[k] || {}) };
  for (const n of Object.keys(o.rot || {})) delete r.quats[n];
  for (const n of Object.keys(o.quats || {})) delete r.rot[n];
  if (o.scales) r.scales = { ...(b.scales || {}), ...o.scales };
  if (o.morphs) r.morphs = { ...(b.morphs || {}), ...o.morphs };
  r.root = add(b.root || [0, 0, 0], o.root || [0, 0, 0]);
  if (o.off) r.off = [...new Set([...(b.off || []), ...o.off])];
  if (o.carryScale) r.carryScale = true;
  return r;
}
// hands: false = leave out what a person's hands do by themselves (for writing a new clip over this one: they are laid under it again)
export function clipSampler(clip, boneNames, { hands = true } = {}) {
  let s = sampleClip(clip, boneNames); const hide = resting(clip, boneNames);
  if (!hands && clip.motion === 2) { const own = s.fn, mine = boneNames.filter((b) => b?.slack || /^hand\.[LR]$/.test(b?.name)).map((b) => b.name); s = { ...s, fn: (t) => { const p = own(t), rot = { ...(p.rot || {}) }, quats = { ...(p.quats || {}) }; for (const n of mine) { delete rot[n]; delete quats[n]; } return { ...p, rot, quats }; } }; }
  else if (hands && boneNames.some((b) => b?.slack)) { const own = s.fn; s = { ...s, fn: (t) => slackHands(boneNames, own(t), quatFromEuler, clip.hand) }; } // (add_person: hands hang slack in every clip that leaves them alone)
  if (!hide.length) return s;
  return { ...s, fn: (t) => { const p = s.fn(t), scales = { ...(p.scales || {}) }; for (const n of hide) scales[n] = [0, 0, 0]; return { ...p, scales }; } };
}

// Effect parts (a gesture's rest: 'hidden' / 'transient') vanish in every clip that does not play them: one that keys
// nothing on their bone or on the effect bones that carry it.
function resting(clip, bones) {
  if (!bones.some((b) => b?.hideAtRest)) return [];
  const by = new Map(bones.map((b) => [b.name, b]));
  const turns = (q) => Math.abs(Math.abs(q[3]) - 1) > 1e-9, any = (v) => [v].flat().some((x) => Math.abs(x) > 1e-9);
  const plays = (c, n) => !!(c.scales?.[n]?.length || c.positions?.[n]?.length || c.moves?.[n]?.some((k) => any(k[1])) || c.keys?.[n]?.some((k) => any(k[1])) || c.quats?.[n]?.some((k) => turns(k[1])) || (c.layerOn && plays(c.layerOn, n)));
  const scales = (c, n) => !!(c.scales?.[n]?.length || (c.layerOn && scales(c.layerOn, n)));
  return bones.filter((b) => {
    if (!b.hideAtRest) return false;
    if (!b.fx) return !scales(clip, b.name); // a hand-made part (add_bone rest:'hidden'): only a clip that scales it shows it
    for (let x = b; x?.fx; x = by.get(x.parent)) if (plays(clip, x.name)) return false;
    return true;
  }).map((b) => b.name);
}

function sampleClip(clip, boneNames) {
  if (clip.layerOn) {
    const { layerOn, ...own } = clip, B = sampleClip(layerOn, boneNames), O = sampleClip(own, boneNames);
    return { fn: (t) => layerPose(B.fn(t), O.fn(t), !!clip.ikOwn), duration: clip.duration ?? B.duration };
  }
  const names = new Set(boneNames.map((b) => (typeof b === 'string' ? b : b.name)));
  if (clip.procedural) {
    const geo = boneNames.length && typeof boneNames[0] === 'object' ? new Map(boneNames.map((b) => [b.name, b])) : null;
    const own = clip.motion === 2 && geo ? personMotion(clip.procedural, geo, clip) : null;
    // (keys laid into it by hand_clip play on top)
    const laid = own && Object.entries(clip.keys || {}).filter(([b, k]) => names.has(b) && okKeys(k, 'rot')), over = (p, t) => { if (!laid.length) return p; const rot = { ...p.rot }, quats = { ...(p.quats || {}) }; for (const [b, k] of laid) { rot[b] = interpKeys(k, ((t % own.duration) + own.duration) % own.duration, 'smooth', true, own.duration); delete quats[b]; } return { ...p, rot, quats }; };
    if (own) return { fn: (t) => ({ ...over(own.fn(t), t), solve: 'pistons' }), duration: own.duration, stride: own.stride, speed: own.speed };
    const r = proceduralFn(clip.procedural, clip.speed || 1, clip.amount ?? 1, names, geo, clip.armsDown ?? 40, !!clip.planted, clip.spread ? { spread: clip.spread, spreadPose: clip.spreadPose } : {});
    const f = r.fn;
    return { fn: (t) => ({ ...f(t), solve: clip.ik === false || r.fk ? 'pistons' : true }), duration: r.duration };
  }
  const mode = clip.interp || 'linear', loop = clip.loop !== false, D = clip.duration;
  const fn = (t) => {
    const quats = {}, rot = {}, offs = {}, at = {};
    for (const [b, keys] of Object.entries(clip.keys || {})) if (names.has(b) && okKeys(keys, 'rot')) rot[b] = interpKeys(keys, t, mode, loop, D);
    // quaternion keys (retargeted motion): slerp between neighbours, on the nearer hemisphere
    for (const [b, keys] of Object.entries(clip.quats || {})) if (names.has(b) && Array.isArray(keys) && keys.length) { quats[b] = slerpKeys(keys, t); delete rot[b]; }
    for (const [b, keys] of Object.entries(clip.moves || {})) if (names.has(b) && okKeys(keys)) offs[b] = interpKeys(keys, t, mode, loop, D);
    for (const [b, keys] of Object.entries(clip.positions || {})) if (names.has(b) && okKeys(keys)) at[b] = interpKeys(keys, t, mode, loop, D);
    // scale keys (leaf bones): [sx,sy,sz] in the bone's own frame; drops swell, bubbles pop, shoes squash
    let scales = null;
    for (const [b, keys] of Object.entries(clip.scales || {})) if (names.has(b) && okKeys(keys)) (scales ||= {})[b] = interpKeys(keys, t, mode === 'smooth' ? 'linear' : mode, loop, D).map((x) => Math.max(0, x));
    let root = okKeys(clip.root) ? interpKeys(clip.root, t, mode, loop, D) : [0, 0, 0];
    // blend-shape weights (add_morph): linear between keys, held before the first and after the last
    const morphs = {};
    for (const [mn, keys] of Object.entries(clip.morphs || {})) if (Array.isArray(keys) && keys.length) morphs[mn] = interpKeys(keys, t, mode === 'smooth' ? 'linear' : mode, loop, D);
    if (clip.gait) {
      const g = clip.gait, u0 = ((t / D) % 1 + 1) % 1;
      // travel: the body really moves forward at the stance speed and the planted feet stay put in the world
      const dist = g.travel ? (g.stride / (g.duty * D)) * Math.min(D, Math.max(0, t)) : 0, go = [g.dir[0] * dist, g.dir[1] * dist, g.dir[2] * dist];
      for (const leg of g.legs) {
        const o = add(footOffset(((u0 + leg.phase) % 1 + 1) % 1, g), go);
        offs[leg.target] = offs[leg.target] ? add(offs[leg.target], o) : o;
      }
      // body: dips at each footfall (twice per cycle), sways side to side once per cycle
      const w = 2 * Math.PI * u0;
      root = add(add(root, go), [g.sway * Math.sin(w), -(g.crouch || 0) - g.bob * 0.5 * (1 - Math.cos(2 * w)), 0]);
    }
    return { quats, rot, offs, at, root, morphs, ...(scales ? { scales } : {}), ...(scales && clip.scaleChildren ? { carryScale: true } : {}), solve: clip.ik === false ? 'pistons' : true, ...(clip.disable ? { off: clip.disable } : {}) };
  };
  return { fn, duration: D };
}

// procedural_clip flap {spread: pose name}: the named pose's local rotation of each wing_1..3 bone (copied into the clip
// at apply time, as add_clip onto copies its base). A pose from a clip samples that clip.
export function spreadPose(bones, clips, def) {
  let vals = def.joints || {};
  if (def.clip != null) {
    const c = clips.find((x) => x.name === def.clip);
    if (!c) throw new Error(`procedural_clip.spread: the pose takes clip '${def.clip}', which does not exist yet`);
    const s = clipSampler(c, bones), f = s.fn(def.t ?? s.duration);
    vals = { ...(f.rot || {}), ...(f.quats || {}) };
  }
  return Object.fromEntries(bones.filter((b) => /^wing_[123]\.[LR]$/.test(b.name) && vals[b.name] != null).map((b) => [b.name, jointLocal(b, vals[b.name]).q.map((x) => Math.round(x * 1e6) / 1e6)]));
}

// Which bones a procedural kind animates (on any template; tail_N bones are optional extras).
const ALL_TEMPLATE_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'shoulder.L', 'shoulder.R', ...['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot', 'toes'].flatMap((n) => [n + '.L', n + '.R'])];
export function proceduralBones(kind, names) {
  // template names, plus this skeleton's own chains (tails, spines, arms, legs, wings, fins...) that creature clips drive
  const all = new Set([...ALL_TEMPLATE_BONES, ...[...names].filter((n) => /^(tail_\d+|spine_\d+|arm\d+_\d+|leg\d+_\d+|wing_\d|fin_|tailfin|antenna_|mantle)/.test(n))]);
  const { fn, duration } = proceduralFn(kind, 1, 1, all);
  const used = new Set();
  for (let i = 0; i < 8; i++) for (const k of Object.keys(fn((duration * i) / 8).rot)) used.add(k);
  return [...used];
}

// pose: { rot?: {bone: euler | hinge/slide number}, quats?: {bone: q}, offs?: {bone: [dx,dy,dz]}, at?: {bone: world pt},
//         root?: [dx,dy,dz], solve?: true | 'pistons' } -> Map bone -> world {q, p}  (+ .clamped joint-limit hits, .ik residuals)
// Joint types/limits on bones always apply. IK/aim/piston constraints are solved only when pose.solve is set
// (clips set it; check's single-bone flex test does not, so it sees the raw bend).
export function worldPose(bones, pose = {}) {
  const P = new Pose(bones, pose);
  if (pose.solve) solveConstraints(P, pose.solve, pose.off);
  const W = P.map();
  return pose.carryScale && pose.scales ? carryScales(P, W, pose.scales) : W;
}

// add_clip scaleChildren: a scale key on a bone with children carries them, as glTF scale inheritance does: each child's
// offset from its parent is scaled by the parent's (inherited) scale, and its parts are scaled too. Every bind frame is
// world-aligned, so a bone's effective scale is its own key times its ancestors' on the same axes: exact for a uniform
// scale (inflate, shrink) or children that do not turn; a squash on a bone whose children turn is close (the GLB shears
// them a little, as engines do). Entries of carried bones get lt / ls: the local translation and own scale the GLB writes
// (glTF multiplies the parent's scale in again). Constraints were solved before the carry (IK aims at unscaled limbs).
function carryScales(P, W, S) {
  const { bones, par, lo, wq } = P, n = bones.length, eff = new Array(n), np = new Array(n), moved = new Uint8Array(n);
  const mul = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]], one = (s) => Math.abs(s[0] - 1) + Math.abs(s[1] - 1) + Math.abs(s[2] - 1) < 1e-12;
  let any = false;
  for (let i = 0; i < n; i++) {
    const p = par[i], own = S[bones[i].name] || null, up = p >= 0 ? eff[p] : null;
    eff[i] = up && own ? mul(up, own) : up || own;
    if (p >= 0 && (up || moved[p])) { np[i] = add(np[p], quatRotate(wq[p], up ? mul(up, lo[i]) : lo[i])); moved[i] = 1; any = true; } else np[i] = W.get(bones[i].name).p;
  }
  if (!any) return W;
  const out = new Map();
  for (let i = 0; i < n; i++) {
    const b = bones[i], w = W.get(b.name);
    if (!moved[i]) { out.set(b.name, w); continue; }
    const e = eff[i] && !one(eff[i]) ? eff[i] : null;
    out.set(b.name, { q: w.q, p: np[i], ...(e ? { s: e } : {}), ...(eff[par[i]] ? { lt: lo[i], ls: S[b.name] || [1, 1, 1] } : {}) });
  }
  out.clamped = W.clamped; out.ik = W.ik;
  if (W.tracks) out.tracks = W.tracks;
  return out;
}

// Linear blend skinning of one part.
export function skinPart(part, bones, world) {
  const n = part.positions.length / 3, out = new Float32Array(n * 3);
  const W = bones.map((b) => ({ ...world.get(b.name), h: b.head }));
  const scaled = W.some((J) => J.s);
  for (let i = 0; i < n; i++) {
    const v = [part.positions[i * 3], part.positions[i * 3 + 1], part.positions[i * 3 + 2]];
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = part.weights[i * 4 + k];
      if (!w) continue;
      const J = W[part.joints[i * 4 + k]];
      const d = sub(v, J.h), r = quatRotate(J.q, scaled && J.s ? [d[0] * J.s[0], d[1] * J.s[1], d[2] * J.s[2]] : d);
      x += w * (r[0] + J.p[0]); y += w * (r[1] + J.p[1]); z += w * (r[2] + J.p[2]);
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}
