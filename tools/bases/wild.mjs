// Shipped bases, category "wild": fox, bear, deer, elephant, giraffe, lion, monkey, penguin, owl, bat, crocodile, turtle.
// Four-legged ones are the quadruped template (bones only) dressed with hand-sized flesh from quadFlesh() below,
// plus ear bones (ear.L/.R, so ear_flick finds them) and per-animal parts.
// node wild.mjs [--only=fox,bear] [--write]
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const r3 = (v) => Math.round(v * 10000) / 10000;
const S = (id, kind, bone, f) => ({ op: 'add_shape', id, kind, bone, ...f });
// quadruped flesh, sized by hand. o: {c (main colour), mat, blend, chest, belly, rump ([rx,ry,rz]), neck ([r0,r1]),
// head (radii), headAt, arm:[upper,lower,hand] leg:[upper,lower,foot,toes] (each [r0,r1]), legC (colour per segment
// index or null), tail ([[r0,r1],...] per tail bone), tailC, eye (radius), eyeAt (offset from head@eyeT), eyeT}
function quadFlesh(o) {
  const c = o.c, mat = o.mat || 'fur', bl = o.blend, H = o.H, tb = o.torsoBlend ?? bl;
  const f = (extra) => ({ color: c, material: mat, blend: bl, ...extra });
  const at = (ref, dy) => (dy ? { at: ref, offset: [0, dy, 0] } : ref);
  const ops = [
    S('chest', 'ellipsoid', 'chest', f({ center: at('chest.mid', o.drop?.[0]), radii: o.chest, blend: tb })),
    S('belly', 'ellipsoid', 'spine', f({ center: at('spine.mid', o.drop?.[1]), radii: o.belly, blend: tb })),
    S('rump', 'ellipsoid', 'hips', f({ center: at('hips.mid', o.drop?.[2]), radii: o.rump, blend: tb })),
    S('neck', 'capsule', 'neck', f({ from: o.neckFrom || 'neck@0.05', to: o.neckTo || 'neck@0.95', radius: o.neck })),
    S('head', 'ellipsoid', 'head', f({ center: o.headAt || 'head@0.3', radii: o.head, ...(o.headRot ? { rotation: o.headRot } : {}) })),
  ];
  // legs: capsules per bone; the ground-touching ends are lifted so the lowest point sits on y = 0
  const segs = [['upperArm', 'lowerArm', 'hand'], ['upperLeg', 'lowerLeg', 'foot', 'toes']];
  const groundY = { 'lowerArm.tail': 0.1 * H, 'hand.head': 0.1 * H, 'hand.tail': 0.015 * H, 'lowerLeg.tail': 0.2 * H, 'foot.head': 0.2 * H, 'foot.tail': 0.02 * H, 'toes.head': 0.02 * H, 'toes.tail': 0.015 * H };
  [o.arm, o.leg].forEach((radii, k) => segs[k].forEach((b, i) => {
    const col = (k ? o.legC : o.armC)?.[i] || c;
    const r = Array.isArray(radii[i]) ? radii[i] : [radii[i], radii[i]];
    const end = (e, rr) => { const g = groundY[`${b}.${e}`]; return g != null && rr > g ? { at: `${b}.L.${e}`, offset: [0, r3(rr - g), 0] } : `${b}.L.${e}`; };
    ops.push(S(`${b}.L`, 'capsule', `${b}.L`, f({ from: end('head', r[0]), to: end('tail', r[1]), radius: r, color: col, blend: o.legBlend ?? bl * 0.6, mirror: true })));
  }));
  // optional flat paws / feet (ellipsoids resting on the ground at the hand / toes tips)
  for (const [bn, rad, fwd] of [['hand', o.pawF, o.pawFwd ?? 0], ['toes', o.pawB, o.pawFwd ?? 0]]) {
    if (!rad) continue;
    const g = bn === 'hand' ? 0.015 * H : 0.015 * H;
    ops.push(S(`paw_${bn}.L`, 'ellipsoid', `${bn}.L`, f({ center: { at: `${bn}.L.tail`, offset: [0, r3(rad[1] - g + (o.pawLift || 0)), fwd] }, radii: rad, color: o.pawC || (bn === 'hand' ? o.armC?.[2] : o.legC?.[3]) || c, blend: o.legBlend ?? bl * 0.6, mirror: true })));
  }
  (o.tail || []).forEach((rad, i) => ops.push(S(`tail_${i + 1}`, 'capsule', `tail_${i + 1}`, f({ from: `tail_${i + 1}.head`, to: `tail_${i + 1}.tail`, radius: rad, color: o.tailC?.[i] || c, blend: bl * 0.7 }))));
  if (o.eye) ops.push(S('eye.L', 'sphere', 'head', { center: { at: `head@${o.eyeT ?? 0.35}`, offset: o.eyeAt }, radius: o.eye, color: o.eyeC || '#141210', material: 'gloss', group: 'eyes', mirror: true }));
  return ops;
}
const paint = (id, kind, bone, color, geo) => S(id, kind, bone, { mode: 'paint', color, ...geo });
// ear bones on the head (ear_flick looks for ear.L / ear.R); from/to are offsets from head@at
const G = (...list) => list.map((g) => { const [kind, into] = g.split('>'); return { op: 'gesture', kind, ...(into ? { into } : {}) }; });
const earBones =(at, from, to) => ({ op: 'add_bone', name: 'ear.L', parent: 'head', head: { at: `head@${at}`, offset: from }, tail: { at: `head@${at}`, offset: to }, mirror: true });

// ---------- fox ----------
{
  const orange = '#d4672a', cream = '#f2ebdf', sock = '#2b2421';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: 0.3, length: 0.48, tailBones: 4, tailLength: 1.15 } },
    earBones(0.15, [0.03, 0.03, -0.005], [0.048, 0.1, -0.012]),
    ...quadFlesh({ c: orange, blend: 0.025, torsoBlend: 0.05, H: 0.3,
      chest: [0.068, 0.078, 0.12], belly: [0.062, 0.068, 0.11], rump: [0.066, 0.072, 0.09], neck: [0.05, 0.042],
      head: [0.05, 0.046, 0.055], headAt: 'head@0.22',
      arm: [[0.032, 0.022], [0.019, 0.016], [0.017, 0.018]], leg: [[0.048, 0.03], [0.022, 0.016], [0.016, 0.016], [0.017, 0.016]],
      armC: [null, sock, sock], legC: [null, sock, sock, sock],
      tail: [[0.03, 0.05], [0.055, 0.064], [0.064, 0.056], [0.056, 0.022]], tailC: [null, null, null, cream],
      eye: 0.009, eyeT: 0.4, eyeAt: [0.03, 0.022, 0.006] }),
    // pointed snout + black nose
    S('snout', 'cone', 'head', { from: 'head@0.45', to: { at: 'head.tail', offset: [0, -0.008, 0.035] }, radius: 0.032, tipRadius: 0.009, color: orange, material: 'fur', blend: 0.02 }),
    S('nose', 'sphere', 'head', { center: { at: 'head.tail', offset: [0, -0.006, 0.036] }, radius: 0.011, color: '#161210', material: 'gloss', blend: 0.004 }),
    // tall pointed ears with dark backs
    S('ear.L', 'cone', 'ear.L', { from: 'ear.L.head', to: 'ear.L.tail', radius: 0.03, tipRadius: 0.004, color: orange, material: 'fur', blend: 0.01, mirror: true }),
    paint('earback.L', 'sphere', 'ear.L', sock, { center: { at: 'ear.L.tail', offset: [0, -0.01, -0.012] }, radius: 0.028, mirror: true }),
    // white chin, throat and chest, white tail tip
    paint('bib', 'ellipsoid', 'neck', cream, { center: { at: 'neck@0.5', offset: [0, -0.03, 0.02] }, radii: [0.05, 0.06, 0.05] }),
    paint('chin', 'ellipsoid', 'head', cream, { center: { at: 'head@0.6', offset: [0, -0.03, 0] }, radii: [0.045, 0.03, 0.06] }),
    paint('chestfur', 'ellipsoid', 'chest', cream, { center: { at: 'chest.tail', offset: [0, -0.04, 0] }, radii: [0.07, 0.05, 0.06] }),
    paint('tailtip', 'sphere', 'tail_4', cream, { center: 'tail_4.mid', radius: 0.06 }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'trot' },
  ];
  base({ type: 'fox', aliases: ['red_fox', 'vixen'], height: 0.45,
    description: 'a red fox (0.45 m): orange coat, white bib and chin, black socks, tall pointed ears, a bushy white-tipped tail; clips idle and trot',
    next: "make it act: gestures (footprints, ear_flick, tail_swish, look_around, shake_off, breathe), e.g. {op:'gesture', kind:'footprints', into:'trot'} or {op:'gesture', kind:'tail_swish', into:'idle'}; recolour with edit_shape {id:'chest', set:{color}} (also belly, rump, neck, head, snout). render to see it.", ops,
    gestures: G('footprints>trot', 'ear_flick', 'tail_swish>idle', 'look_around', 'shake_off', 'breathe') });
}

// ---------- bear ----------
{
  const H = 0.95, brown = '#5b3a22', tan = '#a97f55', dark = '#2e2017';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 1.15, neckLength: 0.55, tailBones: 1, tailLength: 0.3, legWidth: 1.8 } },
    earBones(0.12, [0.1, 0.1, -0.02], [0.13, 0.16, -0.03]),
    ...quadFlesh({ c: brown, blend: 0.07, torsoBlend: 0.12, H, drop: [-0.03, -0.06, -0.04],
      chest: [0.3, 0.32, 0.38], belly: [0.3, 0.29, 0.34], rump: [0.29, 0.3, 0.3], neck: [0.22, 0.19],
      head: [0.17, 0.16, 0.18], headAt: 'head@0.15',
      arm: [[0.13, 0.105], [0.1, 0.095], [0.09, 0.085]], leg: [[0.15, 0.115], [0.11, 0.095], [0.09, 0.085], [0.085, 0.08]],
      pawF: [0.1, 0.06, 0.13], pawB: [0.1, 0.06, 0.14], pawFwd: 0.02, pawC: dark, pawLift: 0.012,
      tail: [[0.07, 0.05]], eye: 0.022, eyeT: 0.35, eyeAt: [0.09, 0.07, 0.07] }),
    // shoulder hump
    S('hump', 'ellipsoid', 'chest', { center: { at: 'chest@0.3', offset: [0, 0.2, 0] }, radii: [0.22, 0.14, 0.24], color: brown, material: 'fur', blend: 0.1 }),
    // round muzzle, black nose
    S('muzzle', 'capsule', 'head', { from: 'head@0.45', to: { at: 'head.tail', offset: [0, -0.02, 0.03] }, radius: [0.11, 0.08], color: tan, material: 'fur', blend: 0.05 }),
    S('nose', 'ellipsoid', 'head', { center: { at: 'head.tail', offset: [0, 0.01, 0.1] }, radii: [0.045, 0.03, 0.03], color: '#141010', material: 'gloss', blend: 0.01 }),
    // small round ears
    S('ear.L', 'sphere', 'ear.L', { center: 'ear.L.mid', radius: 0.065, color: brown, material: 'fur', blend: 0.03, mirror: true }),
    paint('earin.L', 'sphere', 'ear.L', tan, { center: { at: 'ear.L.mid', offset: [0, 0, 0.05] }, radius: 0.045, mirror: true }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.7, amount: 0.8 },
  ];
  base({ type: 'bear', aliases: ['brown_bear', 'grizzly', 'grizzly_bear'], height: 1.2,
    description: 'a brown bear on all fours (1.2 m): heavy round body with a shoulder hump, thick legs and dark paws, round ears, a tan muzzle; clips idle and walk',
    next: "make it act: gestures (footprints, ear_flick, look_around, shake_off, breathe, listen), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'shake_off'}; recolour with edit_shape {id:'chest', set:{color}} (also belly, rump, hump, neck, head). render to see it.", ops,
    gestures: G('footprints>walk', 'ear_flick', 'look_around', 'shake_off', 'breathe', 'listen>idle') });
}

// ---------- deer ----------
{
  const H = 1.25, tan = '#8a5f3a', cream = '#eee3cc', hoof = '#2a2420', antler = '#d9c7a0';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 1.05, neckLength: 1.25, tailBones: 2, tailLength: 0.28, legWidth: 0.85 } },
    { op: 'move_joint', bone: 'head', end: 'tail', by: [0, 0.04, -0.1] },
    { op: 'move_joint', bone: 'jaw', end: 'both', by: [0, 0.05, -0.1] },
    earBones(0.12, [0.07, 0.05, -0.02], [0.2, 0.12, -0.06]),
    ...quadFlesh({ c: tan, blend: 0.05, torsoBlend: 0.1, H, drop: [-0.04, -0.06, -0.03],
      chest: [0.17, 0.25, 0.3], belly: [0.16, 0.21, 0.3], rump: [0.17, 0.22, 0.24], neck: [0.11, 0.075],
      head: [0.085, 0.09, 0.12], headAt: 'head@0.25',
      arm: [[0.075, 0.05], [0.035, 0.03], [0.03, 0.03]], leg: [[0.11, 0.06], [0.042, 0.032], [0.03, 0.03], [0.032, 0.032]],
      armC: [null, null, hoof], legC: [null, null, null, hoof], legBlend: 0.025,
      tail: [[0.05, 0.05], [0.05, 0.03]], tailC: [cream, cream], eye: 0.018, eyeT: 0.3, eyeAt: [0.07, 0.035, 0.0] }),
    S('snout', 'capsule', 'head', { from: 'head@0.45', to: { at: 'head.tail', offset: [0, -0.01, 0.02] }, radius: [0.07, 0.05], color: tan, material: 'fur', blend: 0.04 }),
    S('nose', 'sphere', 'head', { center: { at: 'head.tail', offset: [0, 0.0, 0.06] }, radius: 0.03, color: '#1c1715', material: 'gloss', blend: 0.01 }),
    paint('chin', 'ellipsoid', 'head', cream, { center: { at: 'head@0.7', offset: [0, -0.06, 0] }, radii: [0.07, 0.04, 0.09] }),
    paint('throat', 'ellipsoid', 'neck', cream, { center: { at: 'neck@0.8', offset: [0, -0.05, 0.06] }, radii: [0.08, 0.08, 0.05] }),
    paint('bellyfur', 'ellipsoid', 'spine', cream, { center: { at: 'spine.mid', offset: [0, -0.24, 0] }, radii: [0.2, 0.1, 0.4] }),
    paint('rumpwhite', 'ellipsoid', 'hips', cream, { center: { at: 'hips.head', offset: [0, -0.02, -0.12] }, radii: [0.12, 0.14, 0.08] }),
    // long ears out to the side
    S('ear.L', 'ellipsoid', 'ear.L', { center: 'ear.L.mid', radii: [0.09, 0.045, 0.026], rotation: [0, 15, 30], color: tan, material: 'fur', blend: 0.015, mirror: true }),
    // antlers: a main beam that sweeps up, out and back, with three tines (own fine group)
    { op: 'settings', groupDetail: { antlers: 0.008 } },
  ];
  const ab = 'head@0.15';
  const beam = [[0.05, 0.08, 0], [0.17, 0.22, -0.07], [0.27, 0.38, -0.06], [0.3, 0.54, 0.03]];
  for (let i = 0; i < beam.length - 1; i++)
    ops.push(S(`beam${i}.L`, 'capsule', 'head', { from: { at: ab, offset: beam[i] }, to: { at: ab, offset: beam[i + 1] }, radius: [0.024 - i * 0.004, 0.02 - i * 0.004], color: antler, material: 'bone', blend: 0.01, group: 'antlers', mirror: true }));
  for (const [k, [b, d]] of [[0.15, [0.05, 0.15, 0.12]], [1.4, [0.0, 0.17, 0.12]], [2.2, [-0.06, 0.14, 0.04]]].entries()) {
    const i = Math.floor(b), t = b - i, p = beam[i].map((v, j) => r3(v + (beam[i + 1][j] - v) * t));
    ops.push(S(`tine${k}.L`, 'capsule', 'head', { from: { at: ab, offset: p }, to: { at: ab, offset: p.map((v, j) => r3(v + d[j])) }, radius: [0.016, 0.008], color: antler, material: 'bone', blend: 0.01, group: 'antlers', mirror: true }));
  }
  ops.push({ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.8 }, { op: 'procedural_clip', kind: 'trot' });
  base({ type: 'deer', aliases: ['stag', 'red_deer', 'buck', 'whitetail'], height: 2.2,
    description: 'a stag (1.3 m at the shoulder, antler tips at 2.2 m): slim tan body, cream belly, throat and rump, long slim legs with dark hooves, side ears, branching antlers; clips idle, walk and trot',
    next: "make it act: gestures (footprints, ear_flick, tail_swish, look_around, listen, nod), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'ear_flick', into:'idle'}; antlers are shapes beam*/tine* in group 'antlers' (remove_shape them for a doe). render to see it.", ops,
    gestures: G('footprints>walk', 'ear_flick', 'tail_swish>idle', 'look_around', 'listen>idle', 'nod') });
}

// ---------- lion ----------
{
  const H = 0.82, tawny = '#c99a55', mane = '#7a4720', light = '#e6c999', dark = '#3b2415';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 1.2, neckLength: 0.7, tailBones: 5, tailLength: 1.35, legWidth: 1.3 } },
    earBones(0.3, [0.09, 0.1, -0.02], [0.11, 0.16, -0.03]),
    ...quadFlesh({ c: tawny, blend: 0.05, torsoBlend: 0.1, H, drop: [-0.02, -0.05, -0.03],
      chest: [0.22, 0.27, 0.34], belly: [0.2, 0.23, 0.3], rump: [0.21, 0.24, 0.25], neck: [0.15, 0.13],
      head: [0.14, 0.14, 0.15], headAt: 'head@0.35',
      arm: [[0.11, 0.08], [0.07, 0.06], [0.06, 0.055]], leg: [[0.13, 0.09], [0.07, 0.06], [0.055, 0.05], [0.05, 0.05]],
      pawF: [0.065, 0.04, 0.08], pawB: [0.065, 0.04, 0.08], pawFwd: 0.02,
      tail: [[0.04, 0.035], [0.035, 0.03], [0.03, 0.025], [0.025, 0.022], [0.022, 0.02]], eye: 0.02, eyeT: 0.5, eyeAt: [0.065, 0.06, 0.07], eyeC: '#2a1a08' }),
    S('muzzle', 'ellipsoid', 'head', { center: { at: 'head.tail', offset: [0, 0.0, -0.01] }, radii: [0.085, 0.07, 0.08], color: light, material: 'fur', blend: 0.04 }),
    S('nose', 'ellipsoid', 'head', { center: { at: 'head.tail', offset: [0, 0.035, 0.065] }, radii: [0.03, 0.02, 0.02], color: '#5a2e22', material: 'gloss', blend: 0.01 }),
    // the mane: a big shaggy ruff round the head and neck (own group so it stays chunky)
    S('mane', 'ellipsoid', 'neck', { center: { at: 'neck@0.6', offset: [0, 0.02, -0.07] }, radii: [0.27, 0.29, 0.16], color: mane, material: 'fur', blend: 0.06, displace: { amp: 0.025, scale: 0.1, seed: 3 } }),
    S('mane_back', 'ellipsoid', 'neck', { center: { at: 'neck@0.1', offset: [0, 0.05, -0.04] }, radii: [0.22, 0.24, 0.2], color: mane, material: 'fur', blend: 0.08, displace: { amp: 0.02, scale: 0.1, seed: 4 } }),
    S('ear.L', 'sphere', 'ear.L', { center: 'ear.L.mid', radius: 0.045, color: tawny, material: 'fur', blend: 0.02, mirror: true }),
    S('tuft', 'ellipsoid', 'tail_5', { center: 'tail_5.tail', radii: [0.05, 0.05, 0.07], color: dark, material: 'fur', blend: 0.02 }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.75 },
  ];
  base({ type: 'lion', aliases: ['lioness'], height: 1.1,
    description: 'a male lion (1.1 m): tawny body, a big shaggy dark mane, light muzzle, round ears, padded paws, a long tail with a dark tuft; clips idle and walk',
    next: "make it act: gestures (footprints, tail_swish, look_around, breathe, ear_flick, shake_off), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'tail_swish', into:'idle', style:'lash'}; remove_shape mane and mane_back for a lioness. render to see it.", ops,
    gestures: G('footprints>walk', 'tail_swish>idle', 'look_around', 'breathe', 'ear_flick', 'shake_off') });
}

// ---------- elephant ----------
{
  const H = 2.35, grey = '#706c72', ivory = '#efe6cf', nail = '#d8d0c0', inner = '#b99a98';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 2.4, neckLength: 0.35, tailBones: 3, tailLength: 0.6, legWidth: 1.45 } },
    earBones(0.1, [0.42, 0.05, -0.15], [0.62, -0.55, -0.3]),
    // the trunk: a 6-bone chain hanging from the face, so it can curl
    { op: 'add_chain', name: 'trunk', parent: 'head', from: { at: 'head.tail', offset: [0, 0.05, -0.15] }, to: { at: 'head.tail', offset: [0, -1.6, 0.35] }, count: 6, droop: 0 },
    ...quadFlesh({ c: grey, mat: 'skin', blend: 0.12, torsoBlend: 0.25, H, drop: [-0.1, -0.15, -0.1],
      chest: [0.62, 0.68, 0.72], belly: [0.62, 0.64, 0.7], rump: [0.6, 0.64, 0.6], neck: [0.5, 0.46],
      head: [0.46, 0.55, 0.5], headAt: 'head@0.25',
      arm: [[0.3, 0.26], [0.25, 0.24], [0.25, 0.25]], leg: [[0.32, 0.27], [0.25, 0.24], [0.24, 0.24], [0.24, 0.24]],
      pawF: [0.28, 0.12, 0.28], pawB: [0.28, 0.12, 0.28], pawFwd: 0.03, legBlend: 0.08, pawLift: 0.024,
      tail: [[0.06, 0.04], [0.04, 0.03], [0.03, 0.03]], eye: 0.045, eyeT: 0.6, eyeAt: [0.28, 0.16, 0.06] }),
  ];
  for (let i = 1; i <= 6; i++) { const r0 = r3(0.2 - (i - 1) * 0.022), r1 = r3(0.2 - i * 0.022); ops.push(S(`trunk_${i}`, 'capsule', `trunk_${i}`, { from: `trunk_${i}.head`, to: `trunk_${i}.tail`, radius: [r0, r1], color: grey, material: 'skin', blend: 0.06 })); }
  ops.push(
    // big flat ears with a pink inside
    S('ear.L', 'ellipsoid', 'ear.L', { center: { at: 'ear.L.mid', offset: [0.05, 0.05, -0.05] }, radii: [0.08, 0.62, 0.5], rotation: [0, 40, 0], color: grey, material: 'skin', blend: 0.06, mirror: true }),
    paint('earin.L', 'ellipsoid', 'ear.L', inner, { center: { at: 'ear.L.mid', offset: [0.1, 0.05, 0.12] }, radii: [0.06, 0.5, 0.38], rotation: [0, 40, 0], mirror: true }),
    // tusks curving forward out of the face
    S('tusk.L', 'cone', 'head', { from: { at: 'head.tail', offset: [0.2, -0.2, -0.2] }, to: { at: 'head.tail', offset: [0.26, -0.75, 0.35] }, radius: 0.075, tipRadius: 0.02, color: ivory, material: 'bone', blend: 0.02, rigid: true, mirror: true }),
    // toenails
    paint('nailsF.L', 'ellipsoid', 'hand.L', nail, { center: { at: 'hand.L.tail', offset: [0, 0.07, 0.3] }, radii: [0.22, 0.07, 0.06], mirror: true }),
    paint('nailsB.L', 'ellipsoid', 'toes.L', nail, { center: { at: 'toes.L.tail', offset: [0, 0.07, 0.3] }, radii: [0.22, 0.07, 0.06], mirror: true }),
    S('tailtuft', 'ellipsoid', 'tail_3', { center: 'tail_3.tail', radii: [0.05, 0.08, 0.05], color: '#3a3738', material: 'fur', blend: 0.02 }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.55, amount: 0.7 },
  );
  base({ type: 'elephant', aliases: ['african_elephant', 'pachyderm', 'tusker'], height: 3,
    description: 'an African elephant (3 m): massive grey body on pillar legs with toenails, huge flat ears, ivory tusks, and a trunk that is a 6-bone chain (trunk_1..6) so it can curl; clips idle and walk',
    next: "make it act: gestures (footprints, ear_flick flaps the big ears, tail_swish, look_around, breathe, tentacle_curl curls the trunk), e.g. {op:'gesture', kind:'tentacle_curl', chains:['trunk_1']} or {op:'gesture', kind:'footprints', into:'walk'}. render to see it.", ops,
    gestures: [...G('footprints>walk', 'ear_flick', 'tail_swish>idle', 'look_around', 'breathe'), { op: 'gesture', kind: 'tentacle_curl', chains: ['trunk_1'] }] });
}

// ---------- giraffe ----------
{
  const H = 2.75, yellow = '#e2b866', spot = '#8a4b1f', dark = '#3a2618', hoof = '#2a221c';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 1.6, neckLength: 2.4, tailBones: 3, tailLength: 1.1, legWidth: 0.7 } },
    { op: 'move_joint', bone: 'head', end: 'tail', by: [0, 0.12, -0.35] },
    { op: 'move_joint', bone: 'jaw', end: 'both', by: [0, 0.18, -0.3] },
    { op: 'settings', detail: 0.04, groupDetail: { eyes: 0.015 } },
    earBones(0.22, [0.07, 0.07, -0.02], [0.19, 0.11, -0.06]),
    ...quadFlesh({ c: yellow, blend: 0.08, torsoBlend: 0.16, H, drop: [0.0, -0.1, -0.2],
      chest: [0.36, 0.5, 0.5], belly: [0.33, 0.43, 0.45], rump: [0.31, 0.36, 0.34], neck: [0.19, 0.1],
      head: [0.1, 0.11, 0.17], headAt: 'head@0.35',
      arm: [[0.14, 0.08], [0.065, 0.055], [0.055, 0.055]], leg: [[0.17, 0.09], [0.065, 0.055], [0.055, 0.055], [0.055, 0.055]],
      armC: [null, null, hoof], legC: [null, null, null, hoof], legBlend: 0.04,
      tail: [[0.045, 0.04], [0.04, 0.035], [0.035, 0.035]], eye: 0.035, eyeT: 0.3, eyeAt: [0.085, 0.05, 0.0] }),
    S('snout', 'capsule', 'head', { from: 'head@0.55', to: { at: 'head.tail', offset: [0, -0.01, 0.0] }, radius: [0.085, 0.07], color: '#d9a85a', material: 'fur', blend: 0.05 }),
    // ossicones (the two horn knobs) and ears
    S('ossicone.L', 'capsule', 'head', { from: { at: 'head@0.15', offset: [0.04, 0.06, 0] }, to: { at: 'head@0.15', offset: [0.06, 0.22, -0.04] }, radius: [0.025, 0.022], color: yellow, material: 'fur', blend: 0.02, mirror: true }),
    S('knob.L', 'sphere', 'head', { center: { at: 'head@0.15', offset: [0.06, 0.23, -0.04] }, radius: 0.035, color: dark, material: 'fur', blend: 0.01, mirror: true }),
    S('ear.L', 'ellipsoid', 'ear.L', { center: 'ear.L.mid', radii: [0.09, 0.045, 0.04], rotation: [0, 15, 20], color: yellow, material: 'fur', blend: 0.015, mirror: true }),
    // short dark mane along the back of the neck
    S('mane', 'capsule', 'neck', { from: { at: 'neck@0.08', offset: [0, 0.14, -0.1] }, to: { at: 'neck@0.97', offset: [0, 0.04, -0.09] }, radius: [0.05, 0.035], color: '#7a4a22', material: 'fur', blend: 0.03 }),
    S('tuft', 'ellipsoid', 'tail_3', { center: 'tail_3.tail', radii: [0.05, 0.1, 0.05], color: dark, material: 'fur', blend: 0.02 }),
  ];
  // spots: a seeded scatter of brown patches over the body, neck and upper legs (paint only)
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spotOn = (bone, n, along, spread, rr) => { for (let i = 0; i < n; i++) {
    const t = r3(along[0] + (along[1] - along[0]) * rnd()), a = rnd() * Math.PI * 2, s = spread;
    ops.push(paint(`spot_${bone}_${i}`, 'sphere', bone, spot, { center: { at: `${bone}@${t}`, offset: [r3(Math.cos(a) * s[0]), r3(Math.sin(a) * s[1] + (s[2] || 0)), r3((rnd() - 0.5) * (s[3] || 0))] }, radius: r3(rr[0] + rnd() * (rr[1] - rr[0])) }));
  } };
  spotOn('chest', 26, [0, 1], [0.36, 0.5, 0, 0.6], [0.1, 0.14]);
  spotOn('spine', 20, [0, 1], [0.33, 0.43, -0.1, 0.45], [0.1, 0.14]);
  spotOn('hips', 16, [0, 1], [0.31, 0.36, -0.2, 0.3], [0.1, 0.13]);
  spotOn('neck', 30, [0.05, 0.95], [0.16, 0.14, 0, 0.15], [0.065, 0.085]);
  for (const b of ['upperArm.L', 'upperArm.R', 'upperLeg.L', 'upperLeg.R']) spotOn(b, 5, [0.1, 0.8], [0.12, 0.1, 0, 0.12], [0.06, 0.08]);
  ops.push({ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.6, amount: 0.8 });
  base({ type: 'giraffe', aliases: ['camelopard'], height: 5,
    description: 'a giraffe (5 m): very long neck with a short dark mane, brown patches over a golden coat, ossicones with dark knobs, long legs with dark hooves, a tufted tail; clips idle and walk',
    next: "make it act: gestures (footprints, ear_flick, tail_swish, look_around, nod, listen), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'look_around'}; the spots are paint shapes spot_*. render to see it.", ops,
    gestures: G('footprints>walk', 'ear_flick', 'tail_swish>idle', 'look_around', 'nod', 'listen>idle') });
}

// splay a quadruped's legs sideways (a lizard / turtle sprawl): elbows and knees out by `out`, feet by `feet`
const sprawl = (out, feet, lift = 0) => [
  { op: 'move_joint', bone: 'upperArm.L', end: 'tail', by: [out, lift, 0], mirror: true },
  { op: 'move_joint', bone: 'lowerArm.L', end: 'tail', by: [feet, 0, 0], mirror: true },
  { op: 'move_joint', bone: 'hand.L', end: 'tail', by: [feet, 0, 0.0], mirror: true },
  { op: 'move_joint', bone: 'upperLeg.L', end: 'tail', by: [out, lift, 0], mirror: true },
  { op: 'move_joint', bone: 'lowerLeg.L', end: 'tail', by: [feet, 0, 0], mirror: true },
  { op: 'move_joint', bone: 'foot.L', end: 'tail', by: [feet, 0, 0], mirror: true },
  { op: 'move_joint', bone: 'toes.L', end: 'tail', by: [feet, 0, 0], mirror: true },
];

// ---------- crocodile ----------
{
  const H = 0.3, L = 1.3, yB = 0.92 * H, zBack = -0.5 * L, green = '#45602f', dark = '#2e4124', belly = '#cfc68e', tooth = '#f4efe0';
  const NT = 6, tl = 0.24;
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: L, neckLength: 0.45, tailBones: NT, tailLength: 1.85, legWidth: 2.4 } },
    // the tail runs back nearly level, sinking gently to the tip
    ...Array.from({ length: NT }, (_, i) => ({ op: 'move_joint', bone: `tail_${i + 1}`, end: 'tail', to: [0, r3(yB - 0.02 - 0.024 * (i + 1)), r3(zBack - tl * (i + 1))] })),
    // a long flat snout: the head and jaw run well forward
    { op: 'move_joint', bone: 'head', end: 'tail', to: [0, r3(yB + 0.02), 1.08] },
    { op: 'move_joint', bone: 'jaw', end: 'head', to: [0, r3(yB - 0.02), 0.72] },
    { op: 'move_joint', bone: 'jaw', end: 'tail', to: [0, r3(yB - 0.03), 1.07] },
    ...sprawl(0.09, 0.1, 0.02),
    ...quadFlesh({ c: green, mat: 'leather', blend: 0.03, torsoBlend: 0.11, H, drop: [-0.02, -0.03, -0.02],
      chest: [0.17, 0.1, 0.3], belly: [0.19, 0.105, 0.3], rump: [0.16, 0.095, 0.24], neck: [0.12, 0.1],
      head: [0.11, 0.07, 0.13], headAt: 'head@0.08',
      arm: [[0.05, 0.04], [0.035, 0.03], [0.03, 0.025]], leg: [[0.06, 0.045], [0.04, 0.032], [0.03, 0.028], [0.028, 0.025]],
      pawF: [0.045, 0.02, 0.05], pawB: [0.05, 0.02, 0.06], pawFwd: 0.015, pawC: dark,
      tail: Array.from({ length: NT }, (_, i) => [r3(0.13 - i * 0.02), r3(0.11 - i * 0.02)]), eye: 0.022, eyeT: 0.05, eyeAt: [0.06, 0.075, 0] }),
    // snout (upper jaw on the head, lower jaw on the jaw bone), nostril bumps and eye bumps
    S('snout', 'ellipsoid', 'head', { center: 'head@0.55', radii: [0.085, 0.045, 0.26], color: green, material: 'leather', blend: 0.04 }),
    S('lowerjaw', 'ellipsoid', 'jaw', { center: 'jaw@0.55', radii: [0.078, 0.03, 0.2], color: belly, material: 'leather', blend: 0.02 }),
    S('nostrils', 'ellipsoid', 'head', { center: { at: 'head.tail', offset: [0, 0.035, -0.04] }, radii: [0.04, 0.022, 0.03], color: dark, material: 'leather', blend: 0.02 }),
    S('brow.L', 'sphere', 'head', { center: { at: 'head@0.05', offset: [0.055, 0.06, 0] }, radius: 0.035, color: green, material: 'leather', blend: 0.03, mirror: true }),
    paint('bellypale', 'ellipsoid', 'spine', belly, { center: { at: 'spine.mid', offset: [0, -0.11, 0] }, radii: [0.22, 0.05, 0.65] }),
    { op: 'settings', groupDetail: { teeth: 0.005 } },
  ];
  // teeth along both sides of the upper jaw
  for (let i = 0; i < 6; i++) ops.push(S(`tooth${i}.L`, 'cone', 'head', { from: { at: `head@${r3(0.25 + i * 0.12)}`, offset: [r3(0.07 - i * 0.004), -0.03, 0] }, to: { at: `head@${r3(0.25 + i * 0.12)}`, offset: [r3(0.074 - i * 0.004), -0.06, 0] }, radius: 0.011, tipRadius: 0.002, color: tooth, material: 'bone', group: 'teeth', mirror: true }));
  // ridges: two rows of scutes down the back, one tall row down the tail
  for (const [bone, n] of [['chest', 3], ['spine', 3], ['hips', 2]]) for (let i = 0; i < n; i++)
    ops.push(S(`scute_${bone}${i}.L`, 'cone', bone, { from: { at: `${bone}@${r3((i + 0.5) / n)}`, offset: [0.05, 0.07, 0] }, to: { at: `${bone}@${r3((i + 0.5) / n)}`, offset: [0.05, 0.12, 0] }, radius: 0.028, tipRadius: 0.006, color: dark, material: 'leather', blend: 0.015, mirror: true }));
  for (let i = 1; i <= NT; i++) for (const t of (i === NT ? [0.3] : [0.3, 0.8])) {
    const h = r3(Math.max(0.03, 0.075 - i * 0.008)), r = r3(Math.max(0.02, 0.11 - i * 0.02));
    ops.push(S(`ridge_${i}_${t * 10}`, 'cone', `tail_${i}`, { from: { at: `tail_${i}@${t}`, offset: [0, r3(r * 0.7), 0] }, to: { at: `tail_${i}@${t}`, offset: [0, r3(r * 0.7 + h), 0] }, radius: r3(Math.max(0.026, 0.035 - i * 0.002)), tipRadius: 0.006, color: dark, material: 'leather', blend: 0.012 }));
  }
  ops.push({ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.6, amount: 0.7 });
  base({ type: 'crocodile', aliases: ['croc', 'alligator', 'gator', 'caiman'], height: 0.45,
    description: 'a crocodile (4 m long, 0.45 m high): long low armoured body, sprawled legs, a long toothy snout with a jaw bone, ridged scutes down the back and a long ridged tail (tail_1..6); clips idle and walk',
    next: "make it act: gestures (footprints, tail_swish, look_around, breathe, blink, nod), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'tail_swish', into:'idle', style:'lash'}; the lower jaw is the bone 'jaw'. render to see it.", ops,
    gestures: G('footprints>walk', 'tail_swish>idle', 'look_around', 'breathe', 'blink', 'nod') });
}

// ---------- turtle ----------
{
  const H = 0.13, skin = '#7d8f4e', shellC = '#45361d', plate = '#9a8048', under = '#d8c98e';
  const ops = [
    { op: 'new_skeleton', template: 'quadruped', params: { height: H, length: 0.26, neckLength: 1.4, tailBones: 2, tailLength: 0.6, legWidth: 2.4 } },
    { op: 'move_joint', bone: 'head', end: 'tail', to: [0, 0.155, 0.31] },
    { op: 'move_joint', bone: 'jaw', end: 'both', by: [0, 0, 0.03] },
    ...sprawl(0.05, 0.05),
    ...quadFlesh({ c: skin, mat: 'skin', blend: 0.015, torsoBlend: 0.03, H, drop: [-0.01, -0.01, -0.01],
      chest: [0.1, 0.06, 0.12], belly: [0.11, 0.06, 0.1], rump: [0.1, 0.055, 0.08], neck: [0.035, 0.03],
      head: [0.038, 0.034, 0.05], headAt: 'head@0.55',
      arm: [[0.03, 0.026], [0.026, 0.024], [0.024, 0.022]], leg: [[0.032, 0.027], [0.027, 0.025], [0.024, 0.023], [0.023, 0.022]],
      pawF: [0.03, 0.016, 0.035], pawB: [0.03, 0.016, 0.035], pawFwd: 0.01,
      tail: [[0.022, 0.016], [0.016, 0.006]], eye: 0.009, eyeT: 0.75, eyeAt: [0.028, 0.014, 0] }),
    // the shell: a dome (rigid on the spine, own group) cut flat underneath, a pale plastron, and a rim
    S('shell', 'ellipsoid', 'spine', { center: { at: 'spine.mid', offset: [0, -0.02, 0] }, radii: [0.16, 0.14, 0.2], color: shellC, material: 'chitin', rough: 0.55, rigid: true, group: 'shell' }),
    S('shell_cut', 'box', 'spine', { center: { at: 'spine.mid', offset: [0, -0.15, 0] }, size: [0.5, 0.2, 0.6], mode: 'subtract', rigid: true, group: 'shell', blend: 0.01 }),
    S('rim', 'ellipsoid', 'spine', { center: { at: 'spine.mid', offset: [0, -0.04, 0] }, radii: [0.17, 0.025, 0.21], color: plate, material: 'chitin', rigid: true, group: 'shell', blend: 0.02 }),
    S('plastron', 'ellipsoid', 'spine', { center: { at: 'spine.mid', offset: [0, -0.05, 0] }, radii: [0.14, 0.02, 0.18], color: under, material: 'chitin', rigid: true, group: 'shell', blend: 0.02 }),
  ];
  // scute plates: lighter patches in a central row and two side rows
  const sc = [[0, 0.115, 0.1], [0, 0.125, 0], [0, 0.115, -0.1], [0.085, 0.085, 0.07], [0.09, 0.09, -0.04], [-0.085, 0.085, 0.07], [-0.09, 0.09, -0.04]];
  sc.forEach(([x, y, z], i) => ops.push(paint(`scute${i}`, 'sphere', 'spine', plate, { center: { at: 'spine.mid', offset: [x, r3(y - 0.02), z] }, radius: 0.045, rigid: true, group: 'shell' })));
  ops.push({ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'trot', name: 'walk', speed: 0.45, amount: 0.6 });
  base({ type: 'turtle', aliases: ['tortoise', 'terrapin'], height: 0.25,
    description: 'a tortoise (0.25 m): a high domed shell with plates, a pale underside and rim, short sprawled legs, a head on a long neck that pokes out the front; clips idle and walk',
    next: "make it act: gestures (footprints, look_around, nod, blink, breathe, tail_swish), e.g. {op:'gesture', kind:'footprints', into:'walk'} or {op:'gesture', kind:'look_around'}; the shell is rigid on 'spine' (group 'shell'). render to see it.", ops,
    gestures: G('footprints>walk', 'look_around', 'nod', 'blink', 'breathe', 'tail_swish>idle') });
}

// ---------- monkey ----------
{
  const fur = '#6b4426', face = '#e0b48a', dark = '#2a1c14';
  const set = (id, s) => ({ op: 'edit_shape', id, set: s });
  const ops = [
    { op: 'new_skeleton', template: 'humanoid', params: { height: 0.6, headSize: 1.6, armLength: 1.5, legLength: 0.85, shoulderWidth: 1.1, armAngle: 62, tailBones: 5 }, flesh: true },
    // a long tail that curls up behind like a question mark
    ...[[0, -0.04, -0.07], [0, -0.03, -0.15], [0, 0.03, -0.21], [0, 0.11, -0.22], [0, 0.16, -0.16]].map((p, i) => ({ op: 'move_joint', bone: `tail_${i + 1}`, end: 'tail', to: { at: 'hips.head', offset: p } })),
    { op: 'add_bone', name: 'ear.L', parent: 'head', head: { at: 'head@0.45', offset: [0.045, 0, -0.005] }, tail: { at: 'head@0.45', offset: [0.075, 0.005, -0.01] }, mirror: true },
    set('chest', { radii: [0.065, 0.06, 0.052], color: fur, material: 'fur' }),
    set('belly', { radii: [0.06, 0.052, 0.05], color: fur, material: 'fur' }),
    set('pelvis', { radii: [0.052, 0.04, 0.044], color: fur, material: 'fur' }),
    set('flesh:neck', { radius: [0.025, 0.025], color: fur, material: 'fur' }),
    set('head', { radii: [0.056, 0.056, 0.052], color: fur, material: 'fur' }),
    ...['shoulder', 'upperArm', 'upperLeg', 'lowerLeg'].map((b) => set(`flesh:${b}.L`, { color: fur, material: 'fur' })),
    ...['shoulder', 'upperArm', 'upperLeg', 'lowerLeg'].map((b) => set(`flesh:${b}.R`, { color: fur, material: 'fur' })),
    ...['L', 'R'].flatMap((s) => [
      set(`flesh:upperArm.${s}`, { radius: [0.02, 0.016] }),
      set(`flesh:lowerArm.${s}`, { radius: [0.016, 0.013], color: fur, material: 'fur' }),
      set(`flesh:hand.${s}`, { radius: [0.019, 0.017], color: face, material: 'skin' }),
      set(`flesh:upperLeg.${s}`, { radius: [0.03, 0.022] }),
      set(`flesh:lowerLeg.${s}`, { radius: [0.021, 0.017] }),
      set(`flesh:foot.${s}`, { radius: [0.016, 0.015], color: face, material: 'skin' }),
      set(`flesh:toes.${s}`, { radius: [0.014, 0.013], color: face, material: 'skin' }),
    ]),
    ...[1, 2, 3, 4, 5].map((i) => set(`flesh:tail_${i}`, { radius: [r3(0.014 - (i - 1) * 0.0012), r3(0.014 - i * 0.0012)], color: fur, material: 'fur' })),
    // the face: a pale heart-shaped mask, a round muzzle, a dark nose and mouth line, eyes set in the mask
    S('facemask', 'ellipsoid', 'head', { center: { at: 'head@0.42', offset: [0, 0.0, 0.034] }, radii: [0.043, 0.039, 0.03], color: face, material: 'skin', blend: 0.006 }),
    paint('hairline', 'ellipsoid', 'head', fur, { center: { at: 'head@0.78', offset: [0, 0.0, 0.035] }, radii: [0.05, 0.018, 0.04] }),
    S('muzzle', 'ellipsoid', 'head', { center: { at: 'head@0.3', offset: [0, -0.005, 0.05] }, radii: [0.032, 0.024, 0.022], color: face, material: 'skin', blend: 0.012 }),
    S('nostrils', 'ellipsoid', 'head', { center: { at: 'head@0.33', offset: [0, 0.006, 0.07] }, radii: [0.01, 0.005, 0.004], color: dark, material: 'matte', blend: 0.003 }),
    paint('mouth', 'box', 'head', dark, { center: { at: 'head@0.22', offset: [0, 0, 0.068] }, size: [0.03, 0.003, 0.02] }),
    paint('bellyface', 'ellipsoid', 'spine', face, { center: { at: 'spine.mid', offset: [0, 0, 0.04] }, radii: [0.035, 0.05, 0.02] }),
    set('eye.L', { center: { at: 'head@0.5', offset: [0.016, 0.008, 0.055] }, radius: 0.0085, color: '#1a120c' }),
    set('eye.R', { center: { at: 'head@0.5', offset: [-0.016, 0.008, 0.055] }, radius: 0.0085, color: '#1a120c' }),
    // big round ears on the sides
    S('ear.L', 'ellipsoid', 'ear.L', { center: 'ear.L.mid', radii: [0.012, 0.022, 0.02], color: face, material: 'skin', blend: 0.008, mirror: true }),
    { op: 'procedural_clip', kind: 'idle' },
    { op: 'procedural_clip', kind: 'walk' },
  ];
  base({ rich: { face: false, eyes: true, beads: true }, type: 'monkey', aliases: ['capuchin', 'macaque'], height: 0.6,
    description: 'a monkey (0.6 m): brown fur, long arms, short legs, a pale face mask with a round muzzle, big side ears, a long tail that curls up behind (tail_1..5); humanoid bones; clips idle and walk',
    next: "make it act: gestures (wave, scratch_head, clap, cheer, look_around, tail_swish; also laugh, yawn, ear_flick), e.g. {op:'gesture', kind:'scratch_head'} or {op:'gesture', kind:'tail_swish', into:'walk'}. render to see it.", ops,
    gestures: G('wave', 'scratch_head', 'clap', 'cheer', 'look_around', 'tail_swish>idle') });
}

// re-pose a template's bones: [[bone, end, point], ...] -> move_joint ops (absolute points)
const pose = (list, mirror = true) => list.map(([bone, end, to]) => ({ op: 'move_joint', bone, end, to, ...(bone.endsWith('.L') && mirror ? { mirror: true } : {}) }));

// ---------- penguin ----------
{
  const blk = '#1c1f27', white = '#f4f3ee', orange = '#f08a24', yel = '#f6c443';
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.7, wingSpan: 0.9, neckBones: 2, legLength: 0.5, tailBones: 1 } },
    // stand it upright: hips and chest stacked, the head on top looking forward, flippers hanging at the sides
    ...pose([
      ['hips', 'head', [0, 0.17, -0.02]], ['hips', 'tail', [0, 0.32, -0.01]], ['chest', 'tail', [0, 0.47, 0]],
      ['neck_1', 'tail', [0, 0.51, 0.005]], ['neck_2', 'tail', [0, 0.55, 0.01]], ['head', 'tail', [0, 0.6, 0.1]],
      ['jaw', 'head', [0, 0.565, 0.09]], ['jaw', 'tail', [0, 0.56, 0.2]],
      ['wing_1.L', 'head', [0.12, 0.45, 0]], ['wing_1.L', 'tail', [0.155, 0.37, 0]], ['wing_2.L', 'tail', [0.18, 0.29, 0]], ['wing_3.L', 'tail', [0.195, 0.22, 0.0]],
      ['upperLeg.L', 'head', [0.065, 0.16, 0]], ['upperLeg.L', 'tail', [0.07, 0.1, 0.02]], ['lowerLeg.L', 'tail', [0.07, 0.045, 0.0]],
      ['foot.L', 'tail', [0.07, 0.012, 0.02]], ['toes.L', 'tail', [0.075, 0.008, 0.09]],
      ['tail_1', 'head', [0, 0.17, -0.12]], ['tail_1', 'tail', [0, 0.08, -0.2]],
    ]),
    S('belly', 'ellipsoid', 'hips', { center: { at: 'hips.mid', offset: [0, 0.02, 0] }, radii: [0.17, 0.19, 0.155], color: blk, material: 'gloss', rough: 0.45, blend: 0.08 }),
    S('chest', 'ellipsoid', 'chest', { center: 'chest.mid', radii: [0.135, 0.15, 0.125], color: blk, material: 'gloss', rough: 0.45, blend: 0.08 }),
    S('head', 'ellipsoid', 'head', { center: { at: 'head.head', offset: [0, 0.035, 0.015] }, radii: [0.1, 0.095, 0.1], color: blk, material: 'gloss', rough: 0.45, blend: 0.05 }),
    S('neck', 'capsule', 'neck_1', { from: 'neck_1.head', to: 'neck_2.tail', radius: 0.1, color: blk, material: 'gloss', rough: 0.45, blend: 0.05 }),
    // white front and face patches, a yellow throat flush
    paint('front', 'ellipsoid', 'hips', white, { center: { at: 'hips.mid', offset: [0, 0.03, 0.1] }, radii: [0.13, 0.25, 0.1] }),
    paint('frontup', 'ellipsoid', 'chest', white, { center: { at: 'chest.mid', offset: [0, 0.02, 0.09] }, radii: [0.09, 0.14, 0.08] }),
    paint('throat', 'ellipsoid', 'neck_2', yel, { center: { at: 'neck_2.head', offset: [0, -0.02, 0.09] }, radii: [0.06, 0.035, 0.04] }),
    paint('cheek.L', 'ellipsoid', 'head', yel, { center: { at: 'head.head', offset: [0.09, 0.015, 0.0] }, radii: [0.04, 0.05, 0.045], mirror: true }),
    paint('eyering.L', 'sphere', 'head', white, { center: { at: 'head.head', offset: [0.066, 0.059, 0.087] }, radius: 0.022, mirror: true }),
    S('eye.L', 'sphere', 'head', { center: { at: 'head.head', offset: [0.066, 0.059, 0.087] }, radius: 0.015, color: '#0c0d10', material: 'gloss', group: 'eyes', mirror: true }),
    S('beak', 'cone', 'head', { from: { at: 'head.head', offset: [0, 0.03, 0.08] }, to: { at: 'head.head', offset: [0, 0.012, 0.2] }, radius: 0.028, tipRadius: 0.006, color: blk, material: 'gloss', blend: 0.015 }),
    S('lowerbeak', 'cone', 'jaw', { from: 'jaw.head', to: 'jaw.tail', radius: 0.024, tipRadius: 0.005, color: orange, material: 'gloss', blend: 0.01 }),
    S('tail', 'cone', 'tail_1', { from: 'tail_1.head', to: 'tail_1.tail', radius: 0.05, tipRadius: 0.012, color: blk, material: 'gloss', blend: 0.04 }),
    // short orange legs, wide flat feet
    S('leg.L', 'capsule', 'upperLeg.L', { from: 'upperLeg.L.head', to: 'lowerLeg.L.tail', radius: [0.035, 0.022], color: blk, material: 'gloss', blend: 0.03, mirror: true }),
    S('shin.L', 'capsule', 'lowerLeg.L', { from: 'lowerLeg.L.head', to: { at: 'foot.L.tail', offset: [0, 0.01, 0] }, radius: [0.02, 0.018], color: orange, material: 'rubber', blend: 0.01, mirror: true }),
    S('foot.L', 'ellipsoid', 'toes.L', { center: { at: 'toes.L.mid', offset: [0, 0.008, 0] }, radii: [0.045, 0.016, 0.06], color: orange, material: 'rubber', blend: 0.012, mirror: true }),
  ];
  // flippers: flat paddles down each side
  [['wing_1', [0.024, 0.06, 0.05]], ['wing_2', [0.022, 0.055, 0.045]], ['wing_3', [0.018, 0.045, 0.032]]].forEach(([b, rr]) =>
    ops.push(S(`${b}.L`, 'ellipsoid', `${b}.L`, { center: `${b}.L.mid`, radii: rr, rotation: [0, 0, 17], color: blk, material: 'gloss', rough: 0.45, blend: 0.025, group: 'flippers', mirror: true })));
  // waddle: rock side to side on stiff legs, flippers out for balance, a little bob each step
  const T = 0.8, k = (a, b) => [[0, a], [T / 2, b], [T, a]];
  ops.push({ op: 'procedural_clip', kind: 'idle' },
    { op: 'add_clip', name: 'waddle', duration: T, interp: 'smooth', keys: {
      hips: k([0, 0, 9], [0, 0, -9]), chest: k([0, 0, -3], [0, 0, 3]), head: k([0, 0, -4], [0, 0, 4]),
      'upperLeg.L': [[0, [-22, 0, 0]], [0.2, [-10, 0, 0]], [0.4, [12, 0, 0]], [0.6, [0, 0, 0]], [0.8, [-22, 0, 0]]],
      'upperLeg.R': [[0, [12, 0, 0]], [0.2, [0, 0, 0]], [0.4, [-22, 0, 0]], [0.6, [-10, 0, 0]], [0.8, [12, 0, 0]]],
      'wing_1.L': k([0, 0, 22], [0, 0, 8]), 'wing_1.R': k([0, 0, -8], [0, 0, -22]),
      tail_1: k([0, 0, -10], [0, 0, 10]),
    }, root: [[0, [0, 0, 0]], [0.2, [0, 0.018, 0]], [0.4, [0, 0, 0]], [0.6, [0, 0.018, 0]], [0.8, [0, 0, 0]]] });
  base({ type: 'penguin', aliases: ['emperor_penguin', 'king_penguin'], height: 0.7,
    description: 'an emperor-style penguin (0.7 m): upright black egg body with a white front, white cheek patches, yellow throat, short beak, flat flippers (wing_1..3), wide orange feet; clips idle and waddle',
    next: "make it act: gestures (footprints, look_around, blink, shake_off, hop, head_tilt), e.g. {op:'gesture', kind:'footprints', into:'waddle'} or {op:'gesture', kind:'shake_off'}; flippers are wing_1..3.L/.R. render to see it.", ops,
    gestures: G('footprints>waddle', 'look_around', 'blink', 'shake_off', 'hop', 'head_tilt') });
}

// ---------- owl ----------
{
  const brown = '#86603c', wingC = '#6a4a2c', front = '#dcc69c', disc = '#efe3c8', streak = '#7a5434', yel = '#f5b82e', talon = '#3a3230', foot = '#c9a86a';
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.35, wingSpan: 2.4, neckBones: 1, legLength: 0.6, tailBones: 1, beakLength: 0.6 } },
    // perched upright, wings folded down the sides, tail pointing down
    ...pose([
      ['hips', 'head', [0, 0.075, -0.02]], ['hips', 'tail', [0, 0.15, -0.005]], ['chest', 'tail', [0, 0.215, 0.0]],
      ['neck_1', 'tail', [0, 0.24, 0.0]], ['head', 'tail', [0, 0.27, 0.06]], ['jaw', 'head', [0, 0.245, 0.05]], ['jaw', 'tail', [0, 0.232, 0.085]],
      ['wing_1.L', 'head', [0.07, 0.2, 0.0]], ['wing_1.L', 'tail', [0.085, 0.155, -0.035]], ['wing_2.L', 'tail', [0.08, 0.1, -0.06]], ['wing_3.L', 'tail', [0.055, 0.05, -0.085]],
      ['upperLeg.L', 'head', [0.035, 0.075, 0.01]], ['upperLeg.L', 'tail', [0.036, 0.048, 0.025]], ['lowerLeg.L', 'tail', [0.036, 0.022, 0.02]],
      ['foot.L', 'tail', [0.036, 0.008, 0.03]], ['toes.L', 'tail', [0.036, 0.005, 0.06]],
      ['tail_1', 'head', [0, 0.085, -0.06]], ['tail_1', 'tail', [0, 0.035, -0.095]],
    ]),
    // ear tufts on their own bones, so ear_flick finds them
    { op: 'settings', groupDetail: { talons: 0.002 } },
    { op: 'add_bone', name: 'ear.L', parent: 'head', head: { at: 'head.head', offset: [0.045, 0.09, 0.02] }, tail: { at: 'head.head', offset: [0.065, 0.135, 0.0] }, mirror: true },
    S('belly', 'ellipsoid', 'hips', { center: { at: 'hips.mid', offset: [0, 0.0, 0.0] }, radii: [0.085, 0.095, 0.08], color: brown, material: 'fur', blend: 0.04 }),
    S('chest', 'ellipsoid', 'chest', { center: 'chest.mid', radii: [0.08, 0.075, 0.072], color: brown, material: 'fur', blend: 0.04 }),
    S('head', 'ellipsoid', 'head', { center: { at: 'head.head', offset: [0, 0.04, 0.015] }, radii: [0.088, 0.075, 0.07], color: brown, material: 'fur', blend: 0.035 }),
    paint('front', 'ellipsoid', 'hips', front, { center: { at: 'hips.mid', offset: [0, 0.02, 0.06] }, radii: [0.065, 0.11, 0.05] }),
    paint('frontup', 'ellipsoid', 'chest', front, { center: { at: 'chest.mid', offset: [0, 0.0, 0.06] }, radii: [0.055, 0.06, 0.04] }),
    // the facial disc: two pale rings round the eyes, big yellow eyes with black pupils, a small hooked beak
    S('disc.L', 'ellipsoid', 'head', { center: { at: 'head.head', offset: [0.036, 0.042, 0.068] }, radii: [0.042, 0.045, 0.018], color: disc, material: 'fur', blend: 0.012, mirror: true }),
    S('eye.L', 'sphere', 'head', { center: { at: 'head.head', offset: [0.034, 0.046, 0.08] }, radius: 0.021, color: yel, material: 'gloss', group: 'eyes', mirror: true }),
    S('pupil.L', 'sphere', 'head', { center: { at: 'head.head', offset: [0.034, 0.046, 0.095] }, radius: 0.0105, color: '#0a0a0a', material: 'gloss', group: 'eyes', blend: 0.002, mirror: true }),
    S('beak', 'cone', 'head', { from: { at: 'head.head', offset: [0, 0.028, 0.078] }, to: { at: 'head.head', offset: [0, 0.0, 0.1] }, radius: 0.012, tipRadius: 0.003, color: '#3b3530', material: 'bone', blend: 0.005 }),
    S('ear.L', 'cone', 'ear.L', { from: 'ear.L.head', to: 'ear.L.tail', radius: 0.018, tipRadius: 0.004, color: brown, material: 'fur', blend: 0.01, mirror: true }),
    S('tail', 'ellipsoid', 'tail_1', { center: 'tail_1.mid', radii: [0.045, 0.035, 0.015], rotation: [-45, 0, 0], color: wingC, material: 'fur', blend: 0.02 }),
    // feathered legs, pale feet with dark talons
    S('leg.L', 'capsule', 'upperLeg.L', { from: 'upperLeg.L.head', to: 'lowerLeg.L.tail', radius: [0.022, 0.014], color: front, material: 'fur', blend: 0.015, mirror: true }),
    S('foot.L', 'ellipsoid', 'toes.L', { center: { at: 'toes.L@0.3', offset: [0, 0.004, 0] }, radii: [0.022, 0.008, 0.024], color: foot, material: 'skin', blend: 0.006, mirror: true }),
    ...[-0.012, 0, 0.012].map((dx, i) => S(`talon${i}.L`, 'cone', 'toes.L', { from: { at: 'toes.L.tail', offset: [dx, 0.006, -0.008] }, to: { at: 'toes.L.tail', offset: [r3(dx * 1.3), 0.002, 0.008] }, radius: 0.0065, tipRadius: 0.002, color: talon, material: 'bone', blend: 0.003, group: 'talons', mirror: true })),
  ];
  // chest streaks
  [[0.03, 0.03], [-0.03, 0.03], [0, 0.0], [0.035, -0.03], [-0.035, -0.03], [0.0, -0.06]].forEach(([x, y], i) =>
    ops.push(paint(`streak${i}`, 'ellipsoid', 'hips', streak, { center: { at: 'hips.mid', offset: [x, r3(y + 0.03), 0.09] }, radii: [0.008, 0.012, 0.03] })));
  // folded wings: long feathered panels down each side (own group: they lift off the body when the owl flaps)
  [['wing_1', [0.026, 0.04, 0.045]], ['wing_2', [0.024, 0.045, 0.045]], ['wing_3', [0.018, 0.04, 0.035]]].forEach(([b, rr]) =>
    ops.push(S(`${b}.L`, 'ellipsoid', `${b}.L`, { center: `${b}.L.mid`, radii: rr, rotation: [-30, 0, 0], color: wingC, material: 'fur', blend: 0.02, group: 'wings', mirror: true })));
  ops.push(...[0.25, 0.6].map((t, i) => paint(`wingbar${i}.L`, 'ellipsoid', 'wing_2.L', front, { center: { at: `wing_2.L@${t}`, offset: [0.02, 0, 0] }, radii: [0.012, 0.006, 0.04], group: 'wings', mirror: true })));
  ops.push({ op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'flap', amount: 0.8 });
  base({ type: 'owl', aliases: ['horned_owl', 'eagle_owl', 'owlet'], height: 0.35,
    description: 'a horned owl perched upright (0.35 m): round brown body with a streaked pale front, a pale facial disc with huge yellow eyes, small hooked beak, ear tufts on bones (ear.L/.R), folded wings, feathered legs and talons; clips idle and flap',
    next: "make it act: gestures (look_around turns the head, blink, ear_flick twitches the tufts, head_tilt, hop, breathe), e.g. {op:'gesture', kind:'look_around', into:'idle'} or {op:'gesture', kind:'head_tilt'}. render to see it.", ops,
    gestures: G('look_around', 'blink', 'ear_flick', 'head_tilt', 'hop', 'breathe') });
}

// ---------- bat ----------
{
  const fur = '#4a372d', ruff = '#7a5c48', wingC = '#2a2024', bone = '#8a7068', pink = '#c98a8a';
  // the wing plane rises with distance from the body: y at a given x
  const wy = (x) => r3(0.1 + 0.72 * Math.max(0, x - 0.016)), WX = [0.068, 0.122, 0.172];
  const ops = [
    { op: 'new_skeleton', template: 'bird', params: { height: 0.15, wingSpan: 2.67, neckBones: 1, tailBones: 1 } },
    // in flight: level body, arms out to the sides, legs trailing back
    ...pose([
      ['hips', 'head', [0, 0.1, -0.06]], ['hips', 'tail', [0, 0.1, -0.012]], ['chest', 'tail', [0, 0.101, 0.032]],
      ['neck_1', 'tail', [0, 0.104, 0.048]], ['head', 'tail', [0, 0.104, 0.085]], ['jaw', 'head', [0, 0.097, 0.06]], ['jaw', 'tail', [0, 0.095, 0.086]],
      // wings raised in a V (about 30 deg dihedral): the tips ride well above the body
      ['wing_1.L', 'head', [0.016, 0.106, 0.02]], ['wing_1.L', 'tail', [WX[0], wy(WX[0]), 0.036]], ['wing_2.L', 'tail', [WX[1], wy(WX[1]), 0.018]], ['wing_3.L', 'tail', [WX[2], wy(WX[2]), -0.028]],
      ['upperLeg.L', 'head', [0.014, 0.097, -0.05]], ['upperLeg.L', 'tail', [0.028, 0.095, -0.075]], ['lowerLeg.L', 'tail', [0.038, 0.094, -0.098]],
      ['foot.L', 'tail', [0.041, 0.093, -0.108]], ['toes.L', 'tail', [0.042, 0.093, -0.118]],
      ['tail_1', 'head', [0, 0.1, -0.06]], ['tail_1', 'tail', [0, 0.099, -0.1]],
    ]),
    { op: 'add_bone', name: 'ear.L', parent: 'head', head: { at: 'head@0.2', offset: [0.011, 0.012, 0] }, tail: { at: 'head@0.2', offset: [0.024, 0.045, -0.006] }, mirror: true },
    { op: 'settings', groupDetail: { eyes: 0.0008 } },
    S('body', 'ellipsoid', 'hips', { center: { at: 'hips.tail', offset: [0, 0, -0.006] }, radii: [0.03, 0.028, 0.046], color: fur, material: 'fur', blend: 0.014, displace: { amp: 0.0016, scale: 0.006, seed: 2 } }),
    S('chest', 'ellipsoid', 'chest', { center: 'chest.mid', radii: [0.028, 0.026, 0.028], color: fur, material: 'fur', blend: 0.014, displace: { amp: 0.0016, scale: 0.006, seed: 5 } }),
    paint('ruff', 'ellipsoid', 'chest', ruff, { center: { at: 'chest.tail', offset: [0, 0.006, -0.004] }, radii: [0.032, 0.03, 0.022] }),
    S('head', 'sphere', 'head', { center: 'head@0.25', radius: 0.02, color: fur, material: 'fur', blend: 0.01 }),
    S('snout', 'cone', 'head', { from: 'head@0.45', to: { at: 'head.tail', offset: [0, -0.003, 0.004] }, radius: 0.013, tipRadius: 0.005, color: fur, material: 'fur', blend: 0.006 }),
    S('nose', 'sphere', 'head', { center: { at: 'head.tail', offset: [0, -0.001, 0.005] }, radius: 0.005, color: pink, material: 'skin', blend: 0.002 }),
    S('ear.L', 'cone', 'ear.L', { from: 'ear.L.head', to: 'ear.L.tail', radius: 0.012, tipRadius: 0.003, color: fur, material: 'skin', blend: 0.004, mirror: true }),
    paint('earin.L', 'sphere', 'ear.L', pink, { center: { at: 'ear.L.mid', offset: [0, 0, 0.009] }, radius: 0.008, mirror: true }),
    S('eye.L', 'sphere', 'head', { center: { at: 'head@0.45', offset: [0.011, 0.008, 0.008] }, radius: 0.0035, color: '#0a0a0a', material: 'gloss', group: 'eyes', mirror: true }),
    S('fang.L', 'cone', 'jaw', { from: { at: 'jaw.tail', offset: [0.0055, 0.002, -0.003] }, to: { at: 'jaw.tail', offset: [0.0055, -0.004, -0.002] }, radius: 0.0013, tipRadius: 0.0004, color: '#f2eee4', material: 'bone', group: 'eyes', mirror: true }),
    S('leg.L', 'capsule', 'upperLeg.L', { from: 'upperLeg.L.head', to: 'lowerLeg.L.tail', radius: [0.006, 0.004], color: fur, material: 'skin', blend: 0.004, mirror: true }),
    S('foot.L', 'capsule', 'foot.L', { from: 'foot.L.head', to: 'toes.L.tail', radius: 0.004, color: bone, material: 'skin', blend: 0.002, mirror: true }),
  ];
  // the wings: thin membrane panels (exact hull solids, rigid on each arm bone, so they never smear) stretching back
  // to the legs, with dark finger bones along their edges and a thumb claw at the wrist
  // a broad chord: finger tips far back, inward points between them deep enough to scallop the trailing edge
  const P = (x, z) => [x, r3(wy(x) + 0.3 * z), z];   // the trailing edge sits lower: a cambered, nose-up membrane that shows its face
  const F5 = P(0.072, -0.118), F4 = P(0.136, -0.1), M1 = P(0.05, -0.078), M2 = P(0.102, -0.07), M3 = P(0.158, -0.05);
  const panel = (name, bone, points) => ({ op: 'add_solid', name, kind: 'hull', points, radius: 0.0016, bone, color: wingC, material: 'leather', mirror: true });
  const finger = (name, bone, from, to, r) => ({ op: 'add_solid', name, kind: 'cylinder', from, to, radius: r, tipRadius: r * 0.6, segments: 8, bone, color: bone_c, material: 'skin', mirror: true });
  const bone_c = bone;
  ops.push(
    // each panel is split at an inward point between the finger tips, so the trailing edge is scalloped
    panel('membrane_1a.L', 'wing_1.L', ['wing_1.L.head', 'wing_1.L.tail', F5, M1]),
    panel('membrane_1b.L', 'wing_1.L', ['wing_1.L.head', M1, [0.032, 0.093, -0.088], [0.017, 0.098, -0.03]]),
    panel('membrane_2a.L', 'wing_2.L', ['wing_2.L.head', 'wing_2.L.tail', F4]),
    panel('membrane_2b.L', 'wing_2.L', ['wing_2.L.head', F4, M2]),
    panel('membrane_2c.L', 'wing_2.L', ['wing_2.L.head', M2, F5]),
    panel('membrane_3a.L', 'wing_3.L', ['wing_3.L.head', 'wing_3.L.tail', M3]),
    panel('membrane_3b.L', 'wing_3.L', ['wing_3.L.head', M3, F4]),
    finger('arm.L', 'wing_1.L', 'wing_1.L.head', 'wing_1.L.tail', 0.0035),
    finger('hand.L', 'wing_2.L', 'wing_2.L.head', 'wing_2.L.tail', 0.003),
    finger('finger3.L', 'wing_3.L', 'wing_3.L.head', 'wing_3.L.tail', 0.0026),
    finger('finger4.L', 'wing_2.L', 'wing_2.L.head', F4, 0.0024),
    finger('finger5.L', 'wing_2.L', 'wing_2.L.head', F5, 0.0024),
    // furry upper arms and a thin tail inside a tail membrane between the legs
    S('arm.L', 'capsule', 'wing_1.L', { from: 'wing_1.L.head', to: 'wing_1.L.tail', radius: [0.009, 0.0045], color: fur, material: 'fur', blend: 0.005, mirror: true }),
    S('tail', 'capsule', 'tail_1', { from: 'tail_1.head', to: 'tail_1.tail', radius: [0.006, 0.003], color: fur, material: 'skin', blend: 0.004 }),
    { op: 'add_solid', name: 'tail_membrane', kind: 'hull', points: [[0, 0.099, -0.055], 'tail_1.tail', [0.04, 0.094, -0.105], [-0.04, 0.094, -0.105]], radius: 0.0014, bone: 'tail_1', color: wingC, material: 'leather' },
    { op: 'add_solid', name: 'thumb.L', kind: 'cone', from: 'wing_1.L.tail', to: { at: 'wing_1.L.tail', offset: [0.004, 0.003, 0.011] }, radius: 0.003, tipRadius: 0.0006, segments: 8, bone: 'wing_1.L', color: bone, material: 'bone', mirror: true },
  );
  ops.push({ op: 'procedural_clip', kind: 'flap', speed: 1.6 }, { op: 'gesture', kind: 'hover', name: 'idle' });
  base({ type: 'bat', aliases: ['fruit_bat', 'vampire_bat', 'flying_fox'], height: 0.15,
    description: 'a bat in flight (0.15 m body, 0.4 m wingspan): round fuzzy body with a pale ruff, big pink-lined ears on bones, tiny fangs, broad membrane wings raised in a V on wing_1..3, with finger bones, a thumb claw and a scalloped trailing edge; clips flap and idle (hovering)',
    next: "make it act: gestures (ear_flick, blink, look_around, hover, spin, nod), e.g. {op:'gesture', kind:'ear_flick', into:'flap'} or {op:'gesture', kind:'spin'}; it is a flyer (no ground contact). render to see it.", ops,
    gestures: G('ear_flick', 'blink', 'look_around', 'hover', 'spin', 'nod') });
}

await run();
