// Creature templates beyond humanoid/quadruped: arthropods (crab, spider, insect, scorpion, centipede), birds,
// serpents, fish and tentacled creatures; wings and tails for any template; and for every template an optional
// starter body (new_skeleton flesh:true) and IK legs (ik:true) so gait_clip can walk it.
// Conventions as everywhere: metres, +Y up, the creature faces +Z, its LEFT is +X; sided bones end in .L/.R.
// Bones carry a `role` (leg_root, antenna, wing_1, fin, tentacle...) that check uses for realistic bend angles.
import { mirrorName, mirrorPoint, DEG } from './math.js';
import { richBody } from './starterbody.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const clampInt = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(x)));

// Bone list builder; BS adds a left bone and its mirrored right twin.
function Rig() {
  const bones = [];
  const B = (name, parent, head, tail, role) => { bones.push({ name, parent, head: head.map(r5), tail: tail.map(r5), ...(role ? { role } : {}) }); return name; };
  const BS = (name, parent, head, tail, role) => { B(name, parent, head, tail, role); B(mirrorName(name), parent ? mirrorName(parent) : parent, mirrorPoint(head), mirrorPoint(tail), role); return name; };
  // a straight chain of n bones from a to b (optionally bent by `bend(t)` -> offset), names base_1..base_n(.L)
  const chain = (base, parent, a, b, n, role, sided, bend) => {
    const sfx = sided ? '.L' : '', names = [];
    let prev = parent;
    for (let k = 0; k < n; k++) {
      const p0 = add3(lerp3(a, b, k / n), bend ? bend(k / n) : [0, 0, 0]), p1 = add3(lerp3(a, b, (k + 1) / n), bend ? bend((k + 1) / n) : [0, 0, 0]);
      const nm = `${base}_${k + 1}${sfx}`;
      (sided ? BS : B)(nm, prev, p0, p1, typeof role === 'function' ? role(k, n) : role);
      names.push(nm); prev = nm;
    }
    return names;
  };
  return { bones, B, BS, chain };
}

// ---------------------------------------------------------------- arthropods
export const ARTHROPOD_STYLES = {
  crab: { size: 0.22, width: 1.35, height: 0.42, legPairs: 4, legSegments: 3, legLength: 1.25, segments: 1, claws: 1, eyestalks: true, antennae: 2, antennaLength: 0.45, feeders: 3, mandibles: false, tail: 0, stinger: false, wings: 0, fan: [35, -45], color: '#c0392b', legColor: '#d35400', tipColor: '#2c1b14' },
  spider: { size: 0.16, width: 0.8, height: 0.55, legPairs: 4, legSegments: 3, legLength: 2.6, segments: 2, claws: 0, eyestalks: false, antennae: 0, feeders: 0, mandibles: true, tail: 0, stinger: false, wings: 0, fan: [60, -60], legAngles: [45, -30, -70], color: '#2b2420', legColor: '#3a302a', tipColor: '#1c1714' },
  insect: { size: 0.2, width: 0.45, height: 0.4, legPairs: 3, legSegments: 3, legLength: 1.15, segments: 3, claws: 0, eyestalks: false, antennae: 3, antennaLength: 0.9, feeders: 0, mandibles: true, tail: 0, stinger: false, wings: 0, fan: [40, -40], legAngles: [25, -35, -70], color: '#2f4a2c', legColor: '#24301f', tipColor: '#161c12' },
  scorpion: { size: 0.2, width: 0.55, height: 0.35, legPairs: 4, legSegments: 3, legLength: 1.2, segments: 2, claws: 1, eyestalks: false, antennae: 0, feeders: 0, mandibles: true, tail: 5, stinger: true, wings: 0, fan: [35, -45], color: '#b5893b', legColor: '#a07a35', tipColor: '#4a3418' },
  centipede: { size: 0.5, width: 0.16, height: 0.35, legPairs: 10, legSegments: 2, legLength: 0.4, segments: 10, claws: 0, eyestalks: false, antennae: 3, antennaLength: 0.3, feeders: 0, mandibles: true, tail: 0, stinger: false, wings: 0, fan: [12, -12], color: '#7a3b1e', legColor: '#b5652c', tipColor: '#4a2410' },
};
const LEG_PROFILE = { 2: { f: [0.45, 0.55], a: [20, -65] }, 3: { f: [0.32, 0.4, 0.28], a: [35, -40, -75] }, 4: { f: [0.16, 0.3, 0.3, 0.24], a: [15, 40, -45, -78] } };

export function arthropod(p) {
  const st = ARTHROPOD_STYLES[p.style];
  if (!st) throw new Error(`arthropod style '${p.style}': use ${Object.keys(ARTHROPOD_STYLES).join(', ')}`);
  const v = (k) => p[k] ?? st[k];
  const L = v('size'), W = L * (p.bodyWidth ?? st.width), Hb = L * (p.bodyHeight ?? st.height);
  const nb = clampInt(v('segments'), 1, 30), nSeg = clampInt(v('legSegments'), 2, 4);
  const nLeg = clampInt(nb >= 4 ? Math.min(v('legPairs'), nb) : v('legPairs'), 0, 12);
  const prof = LEG_PROFILE[nSeg], angles = st.legAngles && nSeg === 3 ? st.legAngles : prof.a;
  const legTotal = L * v('legLength'), lens = prof.f.map((f) => f * legTotal);
  let drop = 0; lens.forEach((l, k) => { drop += l * Math.sin(angles[k] * DEG); });
  const Ya = Math.max(Hb * 0.3, -drop); // leg attach height: the feet land on y = 0
  const Yc = Ya + Hb * 0.12; // body centre
  const R = Rig(), { B, BS, chain } = R;
  const meta = { kind: 'arthropod', style: p.style, L, W, Hb, Yc, legs: [], st, v };

  // body segments + where the legs attach
  const legSites = []; // [{bone, z, hw}]
  const spread = (z0, z1, n) => Array.from({ length: n }, (_, i) => (n === 1 ? (z0 + z1) / 2 : lerp(z0, z1, i / (n - 1))));
  const ell = (zc, hz, hw) => (z) => hw * Math.sqrt(Math.max(0.08, 1 - ((z - zc) / hz) ** 2));
  let F; // the front segment: {bone, z (front tip), y, w, h}
  if (nb === 1) {
    B('body', null, [0, Yc, -L / 2], [0, Yc, L / 2], 'body');
    for (const z of spread(L * 0.26, -L * 0.3, nLeg)) legSites.push({ bone: 'body', z, hw: ell(0, L / 2, (W / 2) * 0.92)(z) });
    F = { bone: 'body', z: L / 2, y: Yc, w: W, h: Hb };
    meta.body = [{ bone: 'body', c: [0, Yc, 0], r: [W / 2, Hb / 2, L / 2] }];
  } else if (nb === 2) {
    B('cephalothorax', null, [0, Yc, L * 0.02], [0, Yc, L * 0.5], 'body');
    B('abdomen', 'cephalothorax', [0, Yc, L * 0.02], [0, Yc + Hb * 0.12, -L * 0.5], 'body');
    // with claws in front (scorpion), the walking legs start further back so the first pair doesn't web into the claw arm
    const [za, zb] = v('claws') ? [L * 0.28, L * 0.04] : [L * 0.4, L * 0.1];
    for (const z of spread(za, zb, nLeg)) legSites.push({ bone: 'cephalothorax', z, hw: ell(L * 0.26, L * 0.24, W * 0.4)(z) });
    F = { bone: 'cephalothorax', z: L * 0.5, y: Yc, w: W * 0.8, h: Hb * 0.85 };
    const big = p.style === 'spider' ? 1.15 : 0.9;
    meta.body = [{ bone: 'cephalothorax', c: [0, Yc, L * 0.27], r: [W * 0.4, Hb * 0.42, L * 0.25] }, { bone: 'abdomen', c: [0, Yc + Hb * 0.08, -L * 0.24], r: [W * 0.5 * big, Hb * 0.55 * big, L * 0.28 * big] }];
  } else if (nb === 3) {
    B('thorax', null, [0, Yc, -L * 0.12], [0, Yc, L * 0.18], 'body');
    B('head', 'thorax', [0, Yc, L * 0.18], [0, Yc + L * 0.03, L * 0.42], 'head');
    B('abdomen', 'thorax', [0, Yc, -L * 0.12], [0, Yc + L * 0.05, -L * 0.58], 'body');
    for (const z of spread(L * 0.13, -L * 0.07, nLeg)) legSites.push({ bone: 'thorax', z, hw: (W / 2) * 0.85 });
    F = { bone: 'head', z: L * 0.42, y: Yc + L * 0.02, w: W * 0.8, h: Hb * 0.8 };
    meta.body = [{ bone: 'thorax', c: [0, Yc, L * 0.03], r: [W / 2, Hb / 2, L * 0.17] }, { bone: 'head', c: [0, Yc + L * 0.02, L * 0.3], r: [W * 0.38, Hb * 0.38, L * 0.12] }, { bone: 'abdomen', c: [0, Yc + L * 0.03, -L * 0.34], r: [W * 0.55, Hb * 0.55, L * 0.25] }];
  } else {
    const s = L / nb;
    meta.body = [];
    for (let k = 1; k <= nb; k++) {
      B(`seg_${k}`, k === 1 ? null : `seg_${k - 1}`, [0, Yc, L / 2 - (k - 1) * s], [0, Yc, L / 2 - k * s], 'body');
      if (k <= nLeg) legSites.push({ bone: `seg_${k}`, z: L / 2 - (k - 0.5) * s, hw: W / 2 });
      meta.body.push({ bone: `seg_${k}`, c: [0, Yc, L / 2 - (k - 0.5) * s], r: [W / 2, Hb / 2, s * 0.62] });
    }
    B('head', 'seg_1', [0, Yc, L / 2], [0, Yc + s * 0.1, L / 2 + s * 0.9], 'head');
    F = { bone: 'head', z: L / 2 + s * 0.9, y: Yc, w: W * 0.9, h: Hb * 0.9 };
    meta.body.push({ bone: 'head', c: [0, Yc, L / 2 + s * 0.45], r: [W * 0.47, Hb * 0.45, s * 0.6] });
  }

  // legs: fan out from front to back, each a chain going up-and-out then down to the ground
  const fan = v('fan') || [35, -45];
  legSites.forEach((site, i) => {
    const th = lerp(fan[0], fan[1], legSites.length === 1 ? 0.5 : i / (legSites.length - 1)) * DEG;
    const dirH = [Math.cos(th), 0, Math.sin(th)];
    let p0 = [site.hw, Ya, site.z], prev = site.bone;
    const names = [];
    for (let k = 0; k < nSeg; k++) {
      const a = angles[k] * DEG, d = [Math.cos(a) * dirH[0], Math.sin(a), Math.cos(a) * dirH[2]];
      const p1 = add3(p0, mul3(d, lens[k]));
      const nm = `leg${i + 1}_${k + 1}.L`;
      BS(nm, prev, p0, p1, k === 0 ? 'leg_root' : k === nSeg - 1 ? 'leg_tip' : 'leg_mid');
      names.push(nm); prev = nm; p0 = p1;
    }
    meta.legs.push(names);
  });

  // front features
  const fz = F.z, top = F.y + F.h * 0.4;
  if (v('eyestalks')) {
    const a = [W * 0.11, top - Hb * 0.1, fz - L * 0.12], b = [W * 0.16, top + L * 0.3, fz - L * 0.02], m = lerp3(a, b, 0.5);
    BS('eyestalk_1.L', F.bone, a, m, 'eyestalk'); BS('eyestalk_2.L', 'eyestalk_1.L', m, b, 'eyestalk');
    meta.eyestalks = true;
  }
  const na = clampInt(v('antennae') || 0, 0, 8);
  if (na) {
    const AL = L * (v('antennaLength') || 0.5), a = [W * 0.06, F.y + F.h * 0.15, fz - L * 0.01];
    meta.antennae = chain('antenna', F.bone, a, add3(a, [0.38 * AL, 0.3 * AL, 0.87 * AL]), na, 'antenna', true, (t) => [0, Math.sin(t * Math.PI) * 0.06 * AL, 0]);
  }
  if (v('mandibles')) {
    if (p.style === 'spider') BS('fang.L', F.bone, [W * 0.08, F.y - F.h * 0.05, fz - L * 0.02], [W * 0.06, F.y - F.h * 0.55, fz + L * 0.03], 'fang');
    else { const mw = Math.max(W, L * 0.3); BS('mandible.L', F.bone, [mw * 0.12, F.y - F.h * 0.22, fz - L * 0.03], [mw * 0.07, F.y - F.h * 0.3, fz + L * 0.09], 'mandible'); }
    meta.mandibles = true;
  }
  const nf = clampInt(v('feeders') || 0, 0, 4);
  meta.feeders = [];
  for (let f = 1; f <= nf; f++) {
    const x0 = L * (0.02 + 0.042 * (f - 1)), z0 = fz - L * (0.07 + 0.035 * (f - 1)), y0 = F.y - F.h * 0.32;
    const m = [x0 * 1.08, y0 - L * 0.07, z0 + L * 0.05], t = [x0 * 1.15, y0 - L * 0.14, z0 + L * 0.09];
    BS(`feeder${f}_1.L`, F.bone, [x0, y0, z0], m, 'feeder'); BS(`feeder${f}_2.L`, `feeder${f}_1.L`, m, t, 'feeder');
    meta.feeders.push([`feeder${f}_1.L`, `feeder${f}_2.L`]);
  }
  if (v('claws')) {
    const cs = p.style === 'scorpion' ? 1.25 : 1;
    const c0 = [W * 0.34, Yc - Hb * 0.05, fz - L * 0.14];
    const c1 = add3(c0, mul3([0.28, 0.02, 0.32], L * cs)), c2 = add3(c1, mul3([0.02, 0.04, 0.26], L * cs)), c3 = add3(c2, mul3([-0.17, 0.0, 0.33], L * cs));
    BS('claw_1.L', F.bone, c0, c1, 'claw'); BS('claw_2.L', 'claw_1.L', c1, c2, 'claw'); BS('claw_3.L', 'claw_2.L', c2, c3, 'palm');
    // the moving finger (dactyl) hinges on the palm's top, above the fixed finger
    const ph = add3(lerp3(c2, c3, 0.62), [L * 0.03 * cs, L * 0.06 * cs, 0]);
    BS('pincer.L', 'claw_3.L', ph, add3(c3, mul3([-0.07, 0.04, 0.2], L * cs)), 'pincer');
    meta.claws = { cs };
  }
  const nt = clampInt(v('tail') || 0, 0, 12);
  if (nt) { // scorpion tail: arcs up and forward over the back
    const back = meta.body.at(-1), start = [0, Yc + Hb * 0.1, back.c[2] - back.r[2] * 0.9], Rr = L * 0.42, C = add3(start, [0, Rr, 0]);
    const at = (a) => add3(C, [0, -Rr * Math.cos(a), -Rr * Math.sin(a)]);
    let prev = meta.body.at(-1).bone;
    meta.tail = [];
    for (let k = 1; k <= nt; k++) { const nm = `tail_${k}`; B(nm, prev, at((k - 1) / nt * 200 * DEG), at(k / nt * 200 * DEG), 'tail'); meta.tail.push(nm); prev = nm; }
    if (v('stinger')) { const e = at(200 * DEG); B('stinger', prev, e, add3(e, [0, -L * 0.12, L * 0.1]), 'stinger'); meta.stinger = true; }
  }
  const nw = clampInt(v('wings') || 0, 0, 2);
  meta.wings = [];
  for (let w = 1; w <= nw; w++) {
    const site = nb === 3 ? 'thorax' : F.bone, z = (nb === 3 ? L * 0.1 : L * 0.2) - (w - 1) * L * 0.1;
    const a = [W * 0.15, Yc + Hb * 0.42, z], b = [W * 0.15 + L * 0.5, Yc + Hb * 0.5, z - L * 0.55];
    BS(`wing${w}.L`, site, a, b, 'wing'); meta.wings.push(`wing${w}.L`);
  }
  return { bones: R.bones, meta };
}

// ---------------------------------------------------------------- birds
export function bird(p) {
  const H = p.height, ll = p.legLength, nl = p.neckLength, R = Rig(), { B, BS, chain } = R;
  const legH = 0.36 * H * ll, Yb = legH + 0.12 * H; // body centre height
  B('hips', null, [0, Yb, -0.12 * H], [0, Yb + 0.02 * H, 0.02 * H], 'body');
  B('chest', 'hips', [0, Yb + 0.02 * H, 0.02 * H], [0, Yb + 0.08 * H, 0.16 * H], 'body');
  const neckTop = [0, Yb + 0.3 * H * nl, 0.24 * H];
  const neck = chain('neck', 'chest', [0, Yb + 0.08 * H, 0.16 * H], neckTop, clampInt(p.neckBones, 1, 8), 'neck', false, (t) => [0, 0, Math.sin(t * Math.PI) * -0.03 * H * nl]);
  const headEnd = add3(neckTop, [0, 0.03 * H, 0.14 * H]);
  B('head', neck.at(-1), neckTop, headEnd, 'head');
  B('jaw', 'head', add3(neckTop, [0, -0.02 * H, 0.08 * H]), add3(headEnd, [0, -0.04 * H, 0.06 * H * p.beakLength]), 'jaw');
  // wings spread straight out (the easiest bind pose to skin), slightly swept back
  const span = p.wingSpan * H, sh = [0.07 * H, Yb + 0.07 * H, 0.1 * H], wl = Math.max(0.05 * H, span / 2 - sh[0]);
  let w0 = sh; const fr = [0.32, 0.3, 0.38], wn = [];
  fr.forEach((f, k) => { const w1 = add3(w0, [wl * f, 0, -wl * f * 0.18]); BS(`wing_${k + 1}.L`, k ? `wing_${k}.L` : 'chest', w0, w1, `wing_${k + 1}`); wn.push(`wing_${k + 1}.L`); w0 = w1; });
  // legs: thigh hidden in the body, drumstick back-down, the "backward knee" (ankle), toes forward
  const hip = [0.07 * H, Yb - 0.04 * H, -0.02 * H], fx = 0.1 * H; // feet a body-width apart, so the inner toes don't meet
  const knee = [0.085 * H, Yb - 0.16 * H, 0.05 * H], ankle = [fx, legH * 0.42, -0.04 * H], foot = [fx, 0.02 * H, 0.0], toe = [fx, 0.008 * H, 0.09 * H];
  BS('upperLeg.L', 'hips', hip, knee, 'bird_thigh'); BS('lowerLeg.L', 'upperLeg.L', knee, ankle, 'bird_shin');
  BS('foot.L', 'lowerLeg.L', ankle, foot, 'bird_tarsus'); BS('toes.L', 'foot.L', foot, toe, 'toes');
  const tails = clampInt(p.tailBones, 0, 6) ? chain('tail', 'hips', [0, Yb + 0.02 * H, -0.12 * H], [0, Yb - 0.02 * H, -0.42 * H], clampInt(p.tailBones, 1, 6), 'tail', false) : [];
  return { bones: R.bones, meta: { kind: 'bird', H, Yb, neck, wings: wn, wl, tails, legs: [['upperLeg.L', 'lowerLeg.L', 'foot.L']] } };
}

// ---------------------------------------------------------------- serpents (snake, worm, eel)
export function serpent(p) {
  const Ls = p.length, n = clampInt(p.segments, 3, 40), r = p.radius ?? 0.022 * Ls, R = Rig(), { B } = R;
  const hl = Math.max(r * 2.6, Ls * 0.07), s = (Ls - hl) / n, z0 = Ls / 2 - hl;
  const sp = [];
  for (let k = 1; k <= n; k++) { const nm = `spine_${k}`; B(nm, k === 1 ? null : `spine_${k - 1}`, [0, r, z0 - (k - 1) * s], [0, r, z0 - k * s], 'spine'); sp.push(nm); }
  B('head', 'spine_1', [0, r, z0], [0, r * 1.05, Ls / 2], 'head');
  if (p.jaw) B('jaw', 'head', [0, r * 0.75, z0 + hl * 0.2], [0, r * 0.55, Ls / 2 - hl * 0.08], 'jaw');
  return { bones: R.bones, meta: { kind: 'serpent', r, hl, spine: sp, Ls } };
}

// ---------------------------------------------------------------- fish
export function fish(p) {
  const Lf = p.length, D = Lf * p.depth, n = clampInt(p.segments, 2, 12), R = Rig(), { B, BS } = R;
  const Y = D * 0.9, hl = Lf * 0.24, tl = Lf * 0.16, s = (Lf - hl - tl) / n, z0 = Lf / 2 - hl;
  const sp = [];
  for (let k = 1; k <= n; k++) { const nm = `spine_${k}`; B(nm, k === 1 ? null : `spine_${k - 1}`, [0, Y, z0 - (k - 1) * s], [0, Y, z0 - k * s], 'spine'); sp.push(nm); }
  const zt = z0 - n * s;
  B('head', 'spine_1', [0, Y, z0], [0, Y, Lf / 2], 'head');
  B('jaw', 'head', [0, Y - D * 0.18, z0 + hl * 0.35], [0, Y - D * 0.16, Lf / 2 - hl * 0.02], 'jaw');
  B('tailfin', sp.at(-1), [0, Y, zt], [0, Y, zt - tl], 'tailfin');
  if (p.fins) {
    BS('fin_pectoral.L', 'spine_1', [D * 0.2, Y - D * 0.12, z0 - s * 0.1], [D * 0.2 + Lf * 0.13, Y - D * 0.2, z0 - s * 0.1 - Lf * 0.08], 'fin');
    B('fin_dorsal', sp[Math.min(1, n - 1)], [0, Y + D * 0.42, z0 - s * 0.6], [0, Y + D * 0.48, z0 - s * 0.6 - Lf * 0.2], 'fin');
  }
  return { bones: R.bones, meta: { kind: 'fish', Lf, D, Y, spine: sp, s, hl, tl, fins: p.fins } };
}

// ---------------------------------------------------------------- tentacled (octopus, squid-ish)
export function tentacled(p) {
  const S = p.size, pairs = clampInt(p.armPairs, 1, 8), nb = clampInt(p.armBones, 2, 16), AL = S * p.armLength, R = Rig(), { B, chain } = R;
  const Y0 = S * 0.32;
  B('mantle', null, [0, Y0, 0], [0, Y0 + S, -S * 0.18], 'body');
  const arms = [];
  for (let i = 1; i <= pairs; i++) {
    const ph = lerp(22, 158, pairs === 1 ? 0.5 : (i - 1) / (pairs - 1)) * DEG, d = [Math.sin(ph), 0, Math.cos(ph)];
    const a = add3([0, Y0, 0], mul3(d, S * 0.24)), b = add3(a, mul3(d, AL));
    // drop to the floor quickly, then lie along it with a slight curl up at the tip
    const names = chain(`arm${i}`, 'mantle', [a[0], 0, a[2]], [b[0], 0, b[2]], nb, 'tentacle', true,
      (t) => [0, Y0 * (1 - t) ** 2.4 + S * 0.03 + Math.max(0, t - 0.8) * S * 0.25, 0]);
    arms.push(names);
  }
  return { bones: R.bones, meta: { kind: 'tentacled', S, Y0, arms, AL } };
}

// ---------------------------------------------------------------- wings + tails for humanoid / quadruped
// Wing chain wing_1..3 (.L/.R) from `root` (left side) towards `dir`, total `span` metres per side.
export function addWings(bones, parent, root, dirs, span) {
  const R = Rig(); let w0 = root;
  const fr = [0.3, 0.3, 0.4];
  fr.forEach((f, k) => { const w1 = add3(w0, mul3(dirs[k], span * f)); R.BS(`wing_${k + 1}.L`, k ? `wing_${k}.L` : parent, w0, w1, `wing_${k + 1}`); w0 = w1; });
  bones.push(...R.bones);
  return ['wing_1.L', 'wing_2.L', 'wing_3.L'];
}
export function addTail(bones, parent, from, to, n, droop = 0) {
  const R = Rig();
  const names = R.chain('tail', parent, from, to, n, 'tail', false, (t) => [0, -Math.sin(t * Math.PI) * droop, 0]);
  bones.push(...R.bones);
  return names;
}

// ---------------------------------------------------------------- starter flesh
// Shapes in the same format add_shape / flesh_bone store. Radii respect the voxel (thin parts below ~0.7 voxel go
// to a 'fine' group with its own finer detail, so antennae and feeders don't shatter), and blends stay below each
// part's own radius (so neighbouring legs and feeders don't web together).
// version (new_skeleton body): 2 = the richer humanoid / quadruped of starterbody.js, which also brings clips
export function starterFlesh(template, bones, meta, p, version = 1, opts = {}) {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bones) for (const q of [b.head, b.tail]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  const edge = Math.max(...hi.map((h, i) => h - lo[i])) / 90, minR = edge * 0.7, minFlat = edge * 0.95; // flat panels (fins, wings) break up below ~1 voxel thick
  const shapes = [], fine = [];
  const byName = new Map(bones.map((b) => [b.name, b]));
  const both = (name, fn) => { fn(name, 1); if (/\.L(?=$|_|@)/.test(name)) fn(mirrorName(name), -1); };
  const cap = (bone, r0, r1, o = {}) => {
    const thin = Math.min(r0, r1) < minR;
    const s = { id: `flesh:${bone}`, kind: 'capsule', from: `${bone}@${-(o.ext0 ?? 0)}`, to: `${bone}@${1 + (o.ext1 ?? 0)}`, radius: [r0, r1].map(r5), blend: r5(o.blend ?? Math.max(0.0008, Math.min(r0, r1) * 0.5)), color: o.color, bone, mode: 'add', group: o.group || 'body', ...(o.material ? { material: o.material } : {}) };
    if (thin && o.fine) { s.group = 'fine'; fine.push(Math.min(r0, r1)); } else if (thin) s.radius = s.radius.map((r) => r5(Math.max(r, minR)));
    shapes.push(s); return s;
  };
  const shape = (s) => { shapes.push({ mode: 'add', group: 'body', ...s, ...(s.radius != null && !Array.isArray(s.radius) ? { radius: r5(s.radius) } : {}), ...(s.radii ? { radii: s.radii.map(r5) } : {}) }); };
  const eye = (id, bone, center, r) => shape({ id, kind: 'sphere', center, radius: Math.max(r, minR), color: 'black', bone, group: 'eyes', material: 'gloss' });
  const yaw = (b) => -Math.atan2(b.tail[2] - b.head[2], b.tail[0] - b.head[0]) / DEG; // rotation about Y mapping +X onto the bone
  const len = (b) => Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]);
  // a flat feather/membrane panel along a wing bone, trailing behind it
  const flatWing = (name, chord, color, material, thick, group = 'body') => both(name, (n) => {
    const b = byName.get(n);
    // panels overlap their neighbours (0.66 x bone length each side) and blend, so the wing reads as one membrane
    shape({ id: `wing:${n}`, kind: 'ellipsoid', center: { at: `${n}.mid`, offset: [0, 0, r5(-chord * 0.3)] }, radii: [len(b) * 0.66, Math.max(thick, minFlat), chord / 2], rotation: [0, r5(yaw(b)), 0], color, bone: n, blend: r5(Math.max(minR, thick * 1.5, chord * 0.12)), material, group });
  });
  const settings = {};

  if (template === 'arthropod') {
    const { L, W, Hb, st } = meta, col = st.color, lc = st.legColor, tc = st.tipColor;
    meta.body.forEach((b, i) => shape({ id: i ? `body_${i + 1}` : 'body', kind: 'ellipsoid', center: b.c.map(r5), radii: b.r, color: col, bone: b.bone, blend: r5(Math.min(...b.r) * 0.35), material: 'chitin' }));
    for (const leg of meta.legs) {
      const lt = Math.max(minR * 1.15, 0.055 * L * Math.min(1.3, meta.v('legLength'))), n = leg.length;
      leg.forEach((nm, k) => both(nm, (bn) => cap(bn, lt * (1 - 0.18 * k), k === n - 1 ? Math.max(minR, lt * 0.3) : lt * (1 - 0.18 * (k + 1)), { color: k === n - 1 ? tc : lc, material: 'chitin', blend: k === 0 ? lt * 0.9 : lt * 0.45 })));
    }
    if (meta.eyestalks) {
      for (const nm of ['eyestalk_1.L', 'eyestalk_2.L']) both(nm, (bn) => cap(bn, Math.max(minR, L * 0.035), Math.max(minR, L * 0.03), { color: col, material: 'chitin', blend: L * 0.015 }));
      both('eyestalk_2.L', (bn, s) => eye(`eye${s > 0 ? '.L' : '.R'}`, bn, `${bn}.tail`, L * 0.055));
    } else {
      const front = meta.body.find((b) => b.bone === 'head') || meta.body[0];
      const ez = front.c[2] + front.r[2] * 0.7, ey = front.c[1] + front.r[1] * 0.55, ex = front.r[0] * 0.55;
      for (const s of [1, -1]) eye(`eye${s > 0 ? '.L' : '.R'}`, front.bone, [r5(ex * s), r5(ey), r5(ez)], Math.min(front.r[0], front.r[1]) * 0.28);
    }
    for (const nm of meta.antennae || []) both(nm, (bn) => cap(bn, L * 0.012, L * 0.008, { color: lc, material: 'chitin', fine: true, blend: L * 0.004 }));
    for (const f of meta.feeders) for (const nm of f) both(nm, (bn) => cap(bn, L * 0.014, L * 0.01, { color: lc, material: 'chitin', fine: true, blend: L * 0.004 }));
    if (meta.mandibles) both(byName.has('fang.L') ? 'fang.L' : 'mandible.L', (bn) => cap(bn, Math.min(L * 0.03, Math.max(W, L * 0.3) * 0.045), L * 0.008, { color: tc, material: 'gloss', fine: true, blend: L * 0.004 }));
    if (meta.claws) {
      const cs = meta.claws.cs, rc = Math.max(minR, L * 0.06 * cs);
      both('claw_1.L', (bn) => cap(bn, rc * 0.8, rc, { color: col, material: 'chitin', blend: rc * 0.8 }));
      both('claw_2.L', (bn) => cap(bn, rc, rc * 1.15, { color: col, material: 'chitin', blend: rc * 0.6 }));
      both('claw_3.L', (bn) => cap(bn, rc * 1.4, rc * 1.05, { color: col, material: 'chitin', blend: rc * 0.6 }));
      // fixed finger: a cone off the palm tip, below the moving finger (a gap between them, so the pincer opens)
      both('claw_3.L', (bn) => { const b = byName.get(bn), d = [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]].map((x) => x / len(b));
        shapes.push({ id: `finger:${bn}`, kind: 'cone', from: { at: `${bn}.tail`, offset: [0, r5(-rc * 0.35), 0] }, to: { at: `${bn}.tail`, offset: d.map((x, i) => r5(x * L * 0.26 * cs + (i === 1 ? -rc * 0.3 : 0))) }, radius: r5(rc * 0.75), tipRadius: r5(minR * 0.8), color: tc, bone: bn, mode: 'add', group: 'body', blend: r5(rc * 0.3), material: 'chitin' }); });
      both('pincer.L', (bn) => cap(bn, Math.max(minR, rc * 0.55), minR, { color: tc, material: 'chitin', blend: rc * 0.25 }));
    }
    if (meta.tail) {
      const rt = Math.max(minR, L * 0.075);
      meta.tail.forEach((nm, k) => cap(nm, rt * (1 - 0.06 * k), rt * (1 - 0.06 * (k + 1)), { color: col, material: 'chitin', blend: rt * 0.5 }));
      if (meta.stinger) shape({ id: 'stinger', kind: 'cone', from: 'stinger.head', to: 'stinger.tail', radius: rt * 0.9, tipRadius: minR * 0.8, color: tc, bone: 'stinger', blend: rt * 0.3, material: 'gloss' });
    }
    // insect wings are their own mesh (like wing cases): blended into the body they'd web into the back legs
    for (const nm of meta.wings) flatWing(nm, L * 0.3, '#c9d6de', 'gloss', L * 0.012, 'wings');
    if (meta.wings.length) settings.groupDetail = { ...(settings.groupDetail || {}), wings: r5(edge * 0.6) }; // thin panels: a finer voxel for that group only
  } else if (template === 'bird') {
    const H = meta.H, body = '#7a5a3c', wingC = '#5e4532', bill = '#d9a03a';
    shape({ id: 'body', kind: 'ellipsoid', center: { at: 'hips.tail', offset: [0, 0.01 * H, 0.0] }, radii: [0.15 * H, 0.15 * H, 0.24 * H], color: body, bone: 'hips', blend: 0.04 * H, material: 'cloth' });
    shape({ id: 'breast', kind: 'ellipsoid', center: 'chest.mid', radii: [0.13 * H, 0.14 * H, 0.14 * H], color: '#b08560', bone: 'chest', blend: 0.04 * H, material: 'cloth' });
    for (const nm of meta.neck) cap(nm, 0.06 * H, 0.05 * H, { color: body, material: 'cloth', blend: 0.03 * H });
    shape({ id: 'head', kind: 'ellipsoid', center: 'head@0.35', radii: [0.065 * H, 0.07 * H, 0.08 * H], color: body, bone: 'head', blend: 0.025 * H, material: 'cloth' });
    shape({ id: 'beak', kind: 'cone', from: 'head@0.55', to: { at: 'head.tail', offset: [0, r5(-0.005 * H), r5(0.06 * H * p.beakLength)] }, radius: 0.03 * H, tipRadius: minR * 0.8, color: bill, bone: 'head', blend: 0.01 * H, material: 'bone' });
    shape({ id: 'jaw', kind: 'cone', from: 'jaw@0.2', to: 'jaw.tail', radius: 0.022 * H, tipRadius: minR * 0.8, color: bill, bone: 'jaw', blend: 0.006 * H, material: 'bone' });
    for (const s of [1, -1]) eye(`eye${s > 0 ? '.L' : '.R'}`, 'head', { at: 'head@0.4', offset: [r5(0.05 * H * s), r5(0.02 * H), 0] }, 0.016 * H);
    const chords = [0.3, 0.27, 0.22].map((c) => c * H);
    meta.wings.forEach((nm, k) => flatWing(nm, chords[k], wingC, 'cloth', 0.016 * H));
    both('upperLeg.L', (bn) => cap(bn, 0.05 * H, 0.04 * H, { color: body, material: 'cloth', blend: 0.03 * H }));
    both('lowerLeg.L', (bn) => cap(bn, 0.035 * H, 0.016 * H, { color: body, material: 'cloth', blend: 0.012 * H }));
    both('foot.L', (bn) => cap(bn, 0.014 * H, 0.012 * H, { color: bill, material: 'bone', blend: 0.006 * H }));
    both('toes.L', (bn, s) => { for (const [i, a] of [[0, -18], [1, 5], [2, 35]]) shapes.push({ id: `toe${i + 1}:${bn}`, kind: 'capsule', from: `${bn}.head`, to: { at: `${bn}.head`, offset: [r5(Math.sin(a * DEG) * 0.09 * H * s), 0, r5(Math.cos(a * DEG) * 0.09 * H)] }, radius: [r5(Math.max(minR, 0.011 * H)), r5(minR)], blend: r5(0.004 * H), color: bill, bone: bn, mode: 'add', group: 'body', material: 'bone' }); });
    if (meta.tails.length) shape({ id: 'tail_fan', kind: 'ellipsoid', center: `${meta.tails.at(-1)}.head`, radii: [0.09 * H, Math.max(minFlat, 0.014 * H), 0.16 * H], color: wingC, bone: meta.tails.at(-1), blend: 0.02 * H, material: 'cloth' });
  } else if (template === 'serpent') {
    const { r, hl, spine } = meta, n = spine.length, col = '#4f7a3a';
    spine.forEach((nm, k) => {
      const prof = (t) => (t < 0.12 ? 0.8 + t * 1.6 : 1 - 0.88 * Math.max(0, (t - 0.5) / 0.5) ** 1.4);
      cap(nm, r * prof(k / n), r * prof((k + 1) / n), { color: col, material: 'chitin', blend: r * 0.5 });
    });
    shape({ id: 'head', kind: 'ellipsoid', center: 'head@0.45', radii: [r * 1.3, r * 0.85, hl * 0.55], color: col, bone: 'head', blend: r * 0.5, material: 'chitin' });
    if (byName.has('jaw')) shape({ id: 'jaw', kind: 'ellipsoid', center: 'jaw.mid', radii: [r * 1.05, r * 0.4, hl * 0.42], color: '#d8c890', bone: 'jaw', blend: r * 0.3, material: 'chitin' });
    for (const s of [1, -1]) eye(`eye${s > 0 ? '.L' : '.R'}`, 'head', { at: 'head@0.6', offset: [r5(r * 0.95 * s), r5(r * 0.35), 0] }, r * 0.28);
  } else if (template === 'fish') {
    const { Lf, D, spine, s, hl, tl } = meta, n = spine.length, col = '#8fa7bd', finC = '#c96f3a';
    // long overlapping segments with a big blend: one smooth tapering body, not a string of beads
    spine.forEach((nm, k) => {
      const t = (k + 0.5) / n, h = D * 0.5 * (1 - 0.7 * t ** 1.6);
      shape({ id: `flesh:${nm}`, kind: 'ellipsoid', center: `${nm}.mid`, radii: [h * 0.45, h, s * 1.35], color: col, bone: nm, blend: h * 0.9, material: 'gloss' });
    });
    shape({ id: 'head', kind: 'ellipsoid', center: 'head@0.3', radii: [D * 0.23, D * 0.42, hl * 0.72], color: col, bone: 'head', blend: D * 0.3, material: 'gloss' });
    shape({ id: 'jaw', kind: 'ellipsoid', center: 'jaw.mid', radii: [D * 0.13, D * 0.06, hl * 0.32], color: '#d9d4c4', bone: 'jaw', blend: D * 0.04, material: 'gloss' });
    for (const sg of [1, -1]) eye(`eye${sg > 0 ? '.L' : '.R'}`, 'head', { at: 'head@0.55', offset: [r5(D * 0.2 * sg), r5(D * 0.12), 0] }, D * 0.07);
    // forked tail: two flat lobes swept up and down from the tail tip
    for (const sg of [1, -1]) shape({ id: `tailfin${sg > 0 ? '_upper' : '_lower'}`, kind: 'ellipsoid', center: { at: 'tailfin@0.65', offset: [0, r5(sg * D * 0.24), 0] }, radii: [Math.max(minFlat, Lf * 0.012), D * 0.3, tl * 0.55], rotation: [r5(sg * 35), 0, 0], color: finC, bone: 'tailfin', blend: D * 0.1, material: 'gloss' });
    if (meta.fins) {
      both('fin_pectoral.L', (bn) => { const b = byName.get(bn); shape({ id: `fin:${bn}`, kind: 'ellipsoid', center: `${bn}.mid`, radii: [len(b) * 0.55, Math.max(minFlat, Lf * 0.008), Lf * 0.05], rotation: [0, r5(yaw(b)), 0], color: finC, bone: bn, blend: Lf * 0.01, material: 'gloss' }); });
      const db = byName.get('fin_dorsal');
      shape({ id: 'fin:fin_dorsal', kind: 'ellipsoid', center: { at: 'fin_dorsal.mid', offset: [0, r5(-D * 0.06), 0] }, radii: [Math.max(minFlat, Lf * 0.01), D * 0.16, len(db) * 0.55], color: finC, bone: 'fin_dorsal', blend: D * 0.06, material: 'gloss' });
    }
  } else if (template === 'tentacled') {
    const { S, arms } = meta, col = '#b5523b';
    shape({ id: 'mantle', kind: 'ellipsoid', center: 'mantle@0.62', radii: [S * 0.36, S * 0.48, S * 0.4], color: col, bone: 'mantle', blend: S * 0.12, material: 'skin' });
    shape({ id: 'head', kind: 'ellipsoid', center: { at: 'mantle.head', offset: [0, r5(S * 0.12), 0] }, radii: [S * 0.32, S * 0.24, S * 0.32], color: col, bone: 'mantle', blend: S * 0.12, material: 'skin' });
    for (const s of [1, -1]) eye(`eye${s > 0 ? '.L' : '.R'}`, 'mantle', { at: 'mantle.head', offset: [r5(S * 0.24 * s), r5(S * 0.25), r5(S * 0.16)] }, S * 0.07);
    for (const arm of arms) {
      const n = arm.length, r0 = S * 0.1;
      arm.forEach((nm, k) => both(nm, (bn) => cap(bn, Math.max(minR, r0 * (1 - k / n) ** 0.9), Math.max(minR, r0 * (1 - (k + 1) / n) ** 0.9), { color: col, material: 'skin', blend: k === 0 ? r0 * 0.8 : r0 * 0.35 })));
    }
  } else if ((template === 'humanoid' || template === 'quadruped') && version >= 2) {
    const rich = richBody(template, byName, p, { shape, cap, both, eye, minR, flatWing, neckTaper: !!opts.neckTaper });
    const own = rich.settings.groupDetail || {};
    return { shapes, clips: rich.clips, settings: { ...settings, ...rich.settings, groupDetail: { ...(settings.groupDetail || {}), ...own, ...(fine.length ? { fine: r5(Math.max(edge / 5, Math.min(edge, Math.min(...fine) / 0.8))) } : {}) } } };
  } else if (template === 'humanoid' || template === 'quadruped') {
    starterBody(template, byName, p, { shape, cap, both, eye, minR, flatWing, bones });
  }
  if (fine.length) settings.groupDetail = { ...(settings.groupDetail || {}), fine: r5(Math.max(edge / 5, Math.min(edge, Math.min(...fine) / 0.8))) };
  return { shapes, settings };
}

// Simple starter bodies for the original templates (no change unless new_skeleton asks for flesh:true).
function starterBody(template, byName, p, { shape, cap, both, eye, flatWing, minR }) {
  const has = (n) => byName.has(n);
  if (template === 'humanoid') {
    const k = p.height / 1.8, hs = p.headSize, skin = 'skin', shirt = '#5b6f8a', pants = '#3d3a52';
    shape({ id: 'chest', kind: 'ellipsoid', center: 'chest.mid', radii: [0.15 * k * p.shoulderWidth, 0.13 * k, 0.1 * k], color: shirt, bone: 'chest', blend: 0.05 * k, material: 'cloth' });
    shape({ id: 'belly', kind: 'ellipsoid', center: 'spine.mid', radii: [0.13 * k, 0.11 * k, 0.095 * k], color: shirt, bone: 'spine', blend: 0.05 * k, material: 'cloth' });
    shape({ id: 'pelvis', kind: 'ellipsoid', center: 'hips.mid', radii: [0.135 * k * p.hipWidth, 0.09 * k, 0.1 * k], color: pants, bone: 'hips', blend: 0.05 * k, material: 'cloth' });
    cap('neck', 0.045 * k, 0.042 * k, { color: skin, material: 'skin', blend: 0.03 * k });
    shape({ id: 'head', kind: 'ellipsoid', center: 'head@0.45', radii: [0.085 * k * hs, 0.11 * k * hs, 0.095 * k * hs], color: skin, bone: 'head', blend: 0.03 * k, material: 'skin' });
    for (const s of [1, -1]) eye(`eye${s > 0 ? '.L' : '.R'}`, 'head', { at: 'head@0.5', offset: [r5(0.033 * k * hs * s), r5(0.005 * k), r5(0.082 * k * hs)] }, 0.012 * k * hs);
    both('shoulder.L', (bn) => cap(bn, 0.05 * k, 0.048 * k, { color: shirt, material: 'cloth', blend: 0.04 * k }));
    both('upperArm.L', (bn) => cap(bn, 0.045 * k, 0.038 * k, { color: shirt, material: 'cloth', blend: 0.03 * k }));
    both('lowerArm.L', (bn) => cap(bn, 0.036 * k, 0.03 * k, { color: skin, material: 'skin', blend: 0.025 * k }));
    both('hand.L', (bn) => cap(bn, 0.032 * k, 0.026 * k, { color: skin, material: 'skin', blend: 0.02 * k }));
    both('upperLeg.L', (bn) => cap(bn, 0.07 * k, 0.05 * k, { color: pants, material: 'cloth', blend: 0.04 * k }));
    both('lowerLeg.L', (bn) => cap(bn, 0.05 * k, 0.04 * k, { color: pants, material: 'cloth', blend: 0.03 * k }));
    both('foot.L', (bn) => cap(bn, 0.04 * k, 0.034 * k, { color: 'leather', material: 'leather', blend: 0.025 * k }));
    both('toes.L', (bn) => cap(bn, 0.033 * k, 0.03 * k, { color: 'leather', material: 'leather', blend: 0.02 * k }));
    if (has('wing_1.L')) ['wing_1.L', 'wing_2.L', 'wing_3.L'].forEach((nm, i) => flatWing(nm, [0.5, 0.44, 0.34][i] * k, '#e8e4d8', 'cloth', 0.02 * k));
    const tails = [...byName.keys()].filter((n) => /^tail_\d+$/.test(n));
    tails.forEach((nm, i) => cap(nm, 0.05 * k * (1 - i / tails.length * 0.8), 0.05 * k * (1 - (i + 1) / tails.length * 0.8), { color: skin, material: 'skin', blend: 0.03 * k }));
  } else {
    const H = p.height, L = p.length, fur = '#8b6b4a', w = p.legWidth;
    shape({ id: 'chest', kind: 'ellipsoid', center: 'chest.mid', radii: [0.15 * H * w, 0.19 * H, 0.22 * L], color: fur, bone: 'chest', blend: 0.06 * H, material: 'fur' });
    shape({ id: 'belly', kind: 'ellipsoid', center: 'spine.mid', radii: [0.14 * H * w, 0.16 * H, 0.2 * L], color: fur, bone: 'spine', blend: 0.06 * H, material: 'fur' });
    shape({ id: 'rump', kind: 'ellipsoid', center: 'hips.mid', radii: [0.15 * H * w, 0.17 * H, 0.17 * L], color: fur, bone: 'hips', blend: 0.06 * H, material: 'fur' });
    cap('neck', 0.12 * H, 0.08 * H, { color: fur, material: 'fur', blend: 0.05 * H });
    shape({ id: 'head', kind: 'ellipsoid', center: 'head@0.35', radii: [0.09 * H, 0.1 * H, 0.15 * H], color: fur, bone: 'head', blend: 0.04 * H, material: 'fur' });
    shape({ id: 'muzzle', kind: 'capsule', from: 'jaw.head', to: 'jaw.tail', radius: [0.055 * H, 0.04 * H], color: fur, bone: 'jaw', blend: 0.03 * H, material: 'fur' });
    for (const s of [1, -1]) {
      shape({ id: `ear${s > 0 ? '.L' : '.R'}`, kind: 'cone', from: { at: 'head@0.2', offset: [r5(0.055 * H * s), r5(0.07 * H), 0] }, to: { at: 'head@0.2', offset: [r5(0.08 * H * s), r5(0.17 * H), r5(-0.02 * H)] }, radius: 0.035 * H, tipRadius: minR, color: fur, bone: 'head', blend: 0.015 * H, material: 'fur' });
      eye(`eye${s > 0 ? '.L' : '.R'}`, 'head', { at: 'head@0.45', offset: [r5(0.07 * H * s), r5(0.04 * H), 0] }, 0.018 * H);
    }
    both('upperArm.L', (bn) => cap(bn, 0.075 * H, 0.05 * H, { color: fur, material: 'fur', blend: 0.04 * H }));
    both('lowerArm.L', (bn) => cap(bn, 0.045 * H, 0.035 * H, { color: fur, material: 'fur', blend: 0.03 * H }));
    both('hand.L', (bn) => cap(bn, 0.035 * H, 0.032 * H, { color: fur, material: 'fur', blend: 0.02 * H }));
    both('upperLeg.L', (bn) => cap(bn, 0.09 * H, 0.06 * H, { color: fur, material: 'fur', blend: 0.05 * H }));
    both('lowerLeg.L', (bn) => cap(bn, 0.05 * H, 0.035 * H, { color: fur, material: 'fur', blend: 0.03 * H }));
    both('foot.L', (bn) => cap(bn, 0.035 * H, 0.03 * H, { color: fur, material: 'fur', blend: 0.02 * H }));
    both('toes.L', (bn) => cap(bn, 0.033 * H, 0.03 * H, { color: fur, material: 'fur', blend: 0.02 * H }));
    const tails = [...byName.keys()].filter((n) => /^tail_\d+$/.test(n));
    tails.forEach((nm, i) => cap(nm, Math.max(minR, 0.05 * H * (1 - (i / tails.length) * 0.7)), Math.max(minR, 0.05 * H * (1 - ((i + 1) / tails.length) * 0.7)), { color: fur, material: 'fur', blend: 0.025 * H }));
    if (has('wing_1.L')) ['wing_1.L', 'wing_2.L', 'wing_3.L'].forEach((nm, i) => flatWing(nm, [0.62, 0.55, 0.42][i] * H, '#6b4a3a', 'leather', 0.02 * H));
  }
}

// IK legs for gait_clip: [{name, chain}] (left side; add_ik mirror:true makes the right).
export function templateLegs(template, meta) {
  if (template === 'arthropod') return meta.legs.map((chain, i) => ({ name: `leg${i + 1}.L`, chain }));
  if (template === 'bird') return [{ name: 'leg.L', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'] }];
  if (template === 'humanoid') return [{ name: 'leg.L', chain: ['upperLeg.L', 'lowerLeg.L'], tip: 'foot.L.head', orient: null }];
  if (template === 'quadruped') return [{ name: 'front.L', chain: ['upperArm.L', 'lowerArm.L'], tip: 'hand.L.head' }, { name: 'hind.L', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'], tip: 'toes.L.head' }];
  return [];
}
