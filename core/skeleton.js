// Skeleton templates. Conventions: metres, +Y up, character faces +Z, character's LEFT is +X.
// Bone = { name, parent, head:[x,y,z], tail:[x,y,z] } in world space at bind pose.
// Bind pose has identity rotations, so animation rotations are about the world-aligned axes:
//   X = pitch (nod / swing forward-back), Y = twist around vertical, Z = roll sideways.
import { mirrorName, mirrorPoint, DEG } from './math.js';
import { arthropod, bird, serpent, fish, tentacled, addWings, addTail, ARTHROPOD_STYLES } from './creatures.js';

const N = (d, desc) => ({ type: 'number', default: d, desc });
export const TEMPLATES = {
  humanoid: {
    summary: 'Biped: hips, spine, chest, neck, head, shoulders, arms, hands, legs, feet, toes (VRM-style names with .L/.R).',
    params: {
      height: { type: 'number', default: 1.8, desc: 'Total height in metres (top of head).' },
      headSize: { type: 'number', default: 1, desc: 'Head height multiplier (1.6 = chibi/goblin).' },
      legLength: { type: 'number', default: 1, desc: 'Leg length multiplier.' },
      neckLength: { type: 'number', default: 1, desc: 'Neck length multiplier (0.75 = a short neck, head nearer the shoulders).' },
      armLength: { type: 'number', default: 1, desc: 'Arm length multiplier.' },
      shoulderWidth: { type: 'number', default: 1, desc: 'Shoulder width multiplier.' },
      hipWidth: { type: 'number', default: 1, desc: 'Hip width multiplier.' },
      armAngle: { type: 'number', default: 35, desc: 'Arm angle below horizontal in degrees (0 = T-pose, 35 = A-pose, better shoulders).' },
      fingers: { type: 'bool', default: false, desc: 'Add 3-segment thumb/index/middle/ring/little fingers.' },
      wings: N(0, 'Wing span per side in metres (0 = none): wing_1..3.L/.R from the upper back (angels, gargoyles, demons).'),
      tailBones: N(0, 'Tail bones from the hips (0 = none): tail_1..n (lizardfolk, demons, catfolk).'),
    },
    build: humanoid,
  },
  quadruped: {
    summary: 'Four legs + tail: hips, spine, chest, neck, head, jaw, front legs (upperArm/lowerArm/hand), back legs (upperLeg/lowerLeg/foot/toes), tail_1..n.',
    params: {
      height: { type: 'number', default: 0.8, desc: 'Shoulder (withers) height in metres.' },
      length: { type: 'number', default: 1.2, desc: 'Body length chest-front to hips-back in metres.' },
      neckLength: { type: 'number', default: 1, desc: 'Neck length multiplier.' },
      tailBones: { type: 'number', default: 4, desc: 'Number of tail bones (0 = none).' },
      tailLength: { type: 'number', default: 1, desc: 'Tail length multiplier.' },
      legWidth: { type: 'number', default: 1, desc: 'Distance between left and right legs multiplier.' },
      wings: N(0, 'Wing span per side in metres (0 = none): wing_1..3.L/.R from the shoulders (dragons, griffins, pegasi).'),
    },
    build: quadruped,
  },
  arthropod: {
    summary: `Many-legged: style ${Object.keys(ARTHROPOD_STYLES).join(' | ')} sets every other param (override any). Body (body | cephalothorax+abdomen | head+thorax+abdomen | seg_1..n), legs leg<i>_<k>.L/.R, claw_1..3 + pincer, eyestalk_1..2, antenna_1..n, feeder<i>_1..2, mandible/fang, tail_1..n + stinger, wing<i>.`,
    params: {
      style: { type: 'string', default: 'crab', desc: `Preset: ${Object.entries(ARTHROPOD_STYLES).map(([k, s]) => `${k} (${s.legPairs} leg pairs${s.claws ? ', claws' : ''}${s.eyestalks ? ', eyestalks' : ''}${s.tail ? ', tail+stinger' : ''})`).join(', ')}.` },
      size: N(null, 'Body length in metres (crab 0.22, spider 0.16, insect 0.2, scorpion 0.2, centipede 0.5).'),
      bodyWidth: N(null, 'Body width as a fraction of its length (crab 1.35 = wider than long).'),
      bodyHeight: N(null, 'Body thickness as a fraction of its length.'),
      legPairs: N(null, 'Pairs of walking legs (0-12).'), legSegments: N(null, 'Bones per leg (2-4).'),
      legLength: N(null, 'Leg length as a multiple of the body length (spider 2.6).'),
      segments: N(null, 'Body segments: 1 (crab), 2 (spider, scorpion), 3 (insect), 4+ (centipede: one leg pair per segment).'),
      claws: N(null, 'Pincer arms (0/1).'), eyestalks: { type: 'bool', default: null, desc: 'Eyes on stalks.' },
      antennae: N(null, 'Bones per antenna (0 = none).'), feeders: N(null, 'Pairs of small mouth feeders (crab maxillipeds, 0-4).'),
      mandibles: { type: 'bool', default: null, desc: 'Mandibles (fangs for a spider).' },
      tail: N(null, 'Tail bones arching over the back (scorpion 5).'), stinger: { type: 'bool', default: null, desc: 'Stinger bone at the tail tip.' },
      wings: N(null, 'Pairs of flat wings (0-2).'),
    },
    build: arthropod,
  },
  bird: {
    summary: 'Bird: hips, chest, neck_1..n, head, jaw (lower beak), wing_1..3.L/.R spread, legs upperLeg/lowerLeg/foot/toes (backward "knee"), tail_1..n.',
    params: {
      height: N(0.4, 'Standing height in metres (roughly to the top of the head).'), wingSpan: N(2.2, 'Wing span as a multiple of height.'),
      neckLength: N(1, 'Neck length multiplier.'), neckBones: N(2, 'Neck bones.'), legLength: N(1, 'Leg length multiplier.'),
      tailBones: N(2, 'Tail bones (0 = none).'), beakLength: N(1, 'Beak length multiplier.'),
    },
    build: bird,
  },
  serpent: {
    summary: 'Snake / worm / eel lying on the ground: spine_1..n from the neck back to the tail tip (root spine_1), head (+ jaw) forward.',
    params: { length: N(1.6, 'Total length in metres.'), segments: N(12, 'Spine bones.'), radius: N(null, 'Body radius in metres (default 2.2% of length).'), jaw: { type: 'bool', default: true, desc: 'Jaw bone.' } },
    build: serpent,
  },
  fish: {
    summary: 'Fish: spine_1..n (root spine_1, behind the head) back to tailfin, head + jaw forward, fin_pectoral.L/.R, fin_dorsal.',
    params: { length: N(0.5, 'Length in metres.'), depth: N(0.32, 'Body depth as a fraction of length.'), segments: N(4, 'Spine bones.'), fins: { type: 'bool', default: true, desc: 'Pectoral + dorsal fin bones.' } },
    build: fish,
  },
  tentacled: {
    summary: 'Octopus-like: mantle (root, the head/body sack) and arm<i>_1..n.L/.R tentacles resting on the floor around it.',
    params: { size: N(0.35, 'Mantle height in metres.'), armPairs: N(4, 'Pairs of arms (4 = octopus).'), armBones: N(6, 'Bones per arm.'), armLength: N(2.2, 'Arm length as a multiple of the mantle height.') },
    build: tentacled,
  },
};

function humanoid(p) {
  const H = p.height, hs = p.headSize, ll = p.legLength, al = p.armLength, sw = p.shoulderWidth, hw = p.hipWidth;
  // Vertical budget: legs (to hips) + torso + neck + head, scaled so the top of the head = H.
  const legH = 0.50 * ll, torsoH = 0.32, neckH = 0.05 * (p.neckLength ?? 1), headH = 0.13 * hs;
  const k = H / (legH + torsoH + neckH + headH);
  const yHip = legH * k, yChestTop = yHip + torsoH * k, yNeck = yChestTop + neckH * k, yTop = yNeck + headH * k;
  const bones = [];
  const B = (name, parent, head, tail) => bones.push({ name, parent, head, tail });
  B('hips', null, [0, yHip, 0], [0, yHip + 0.06 * k, 0]);
  B('spine', 'hips', [0, yHip + 0.06 * k, 0], [0, yHip + 0.16 * k, 0.005 * k]);
  B('chest', 'spine', [0, yHip + 0.16 * k, 0.005 * k], [0, yChestTop, 0]);
  B('neck', 'chest', [0, yChestTop, 0], [0, yNeck, 0.01 * k]);
  B('head', 'neck', [0, yNeck, 0.01 * k], [0, yTop, 0.01 * k]);
  const yShoulder = yChestTop - 0.035 * k;
  const shoulderX = 0.02 * k, armRootX = 0.095 * k * sw;
  const upper = 0.17 * k * al, lower = 0.15 * k * al, hand = 0.09 * k * al;
  const a = p.armAngle * DEG, dx = Math.cos(a), dy = -Math.sin(a);
  const side = [];
  side.push(['shoulder.L', 'chest', [shoulderX, yShoulder, -0.005 * k], [armRootX, yShoulder, -0.01 * k]]);
  const elbow = [armRootX + dx * upper, yShoulder + dy * upper, -0.015 * k];
  const wrist = [elbow[0] + dx * lower, elbow[1] + dy * lower, 0];
  const handEnd = [wrist[0] + dx * hand, wrist[1] + dy * hand, 0];
  side.push(['upperArm.L', 'shoulder.L', [armRootX, yShoulder, -0.01 * k], elbow]);
  side.push(['lowerArm.L', 'upperArm.L', elbow, wrist]);
  side.push(['hand.L', 'lowerArm.L', wrist, handEnd]);
  if (p.fingers) {
    const fingers = [['thumb', 0.025, 0.6], ['index', 0.018, 0], ['middle', 0.006, 0], ['ring', -0.006, 0], ['little', -0.017, 0]];
    for (const [f, off, tz] of fingers) {
      let prev = 'hand.L';
      const base = [wrist[0] + dx * hand * (f === 'thumb' ? 0.25 : 0.45), wrist[1] + dy * hand * (f === 'thumb' ? 0.25 : 0.45), off * k * 0.9 + tz * 0.02 * k];
      const seg = (f === 'thumb' ? 0.022 : 0.025) * k * al;
      let h = base;
      for (let i = 1; i <= 3; i++) {
        const t = [h[0] + dx * seg, h[1] + dy * seg, h[2] + (f === 'thumb' ? 0.012 * k : 0)];
        side.push([`${f}${i}.L`, prev, h, t]); prev = `${f}${i}.L`; h = t;
      }
    }
  }
  const legX = 0.09 * k * hw;
  const yKnee = yHip * 0.52, yAnkle = 0.045 * k;
  side.push(['upperLeg.L', 'hips', [legX, yHip - 0.02 * k, 0], [legX * 0.95, yKnee, 0.01 * k]]);
  side.push(['lowerLeg.L', 'upperLeg.L', [legX * 0.95, yKnee, 0.01 * k], [legX * 0.9, yAnkle, -0.01 * k]]);
  side.push(['foot.L', 'lowerLeg.L', [legX * 0.9, yAnkle, -0.01 * k], [legX * 0.9, 0.012 * k, 0.09 * k]]);
  side.push(['toes.L', 'foot.L', [legX * 0.9, 0.012 * k, 0.09 * k], [legX * 0.9, 0.01 * k, 0.14 * k]]);
  for (const s of side) {
    B(...s);
    B(mirrorName(s[0]), mirrorName(s[1]), mirrorPoint(s[2]), mirrorPoint(s[3]));
  }
  if (p.wings > 0) { // from the upper back, sweeping up, out and back
    const span = p.wings;
    addWings(bones, 'chest', [0.05 * k, yShoulder + 0.01 * k, -0.08 * k], [[0.55, 0.65, -0.5], [0.85, 0.35, -0.4], [0.95, -0.2, -0.25]].map((d) => { const l = Math.hypot(...d); return d.map((x) => x / l); }), span);
  }
  if (p.tailBones > 0) addTail(bones, 'hips', [0, yHip, -0.08 * k], [0, yHip * 0.35, -0.75 * k], Math.round(p.tailBones), 0.05 * k);
  return bones;
}

function quadruped(p) {
  const H = p.height, L = p.length, nl = p.neckLength, w = 0.13 * H * p.legWidth;
  const bones = [];
  const B = (name, parent, head, tail) => bones.push({ name, parent, head, tail });
  const zBack = -0.5 * L, zFront = 0.5 * L, yBody = H * 0.92;
  B('hips', null, [0, yBody, zBack], [0, yBody + 0.02 * H, zBack + 0.25 * L]);
  B('spine', 'hips', [0, yBody + 0.02 * H, zBack + 0.25 * L], [0, yBody + 0.03 * H, zBack + 0.6 * L]);
  B('chest', 'spine', [0, yBody + 0.03 * H, zBack + 0.6 * L], [0, yBody + 0.02 * H, zFront]);
  const neckEnd = [0, yBody + 0.32 * H * nl, zFront + 0.18 * L * nl];
  B('neck', 'chest', [0, yBody + 0.02 * H, zFront], neckEnd);
  const headEnd = [0, neckEnd[1] - 0.08 * H, neckEnd[2] + 0.32 * H];
  B('head', 'neck', neckEnd, headEnd);
  B('jaw', 'head', [0, neckEnd[1] - 0.08 * H, neckEnd[2] + 0.06 * H], [0, headEnd[1] - 0.08 * H, headEnd[2] - 0.02 * H]);
  let prev = 'hips', h = [0, yBody + 0.02 * H, zBack];
  const tl = 0.6 * L * p.tailLength / Math.max(1, p.tailBones);
  for (let i = 1; i <= p.tailBones; i++) {
    const t = [0, h[1] - tl * 0.35, h[2] - tl];
    B(`tail_${i}`, prev, h, t); prev = `tail_${i}`; h = t;
  }
  const side = [];
  const zF = zFront - 0.08 * L;
  side.push(['upperArm.L', 'chest', [w, yBody - 0.05 * H, zF], [w, H * 0.5, zF + 0.03 * L]]);
  side.push(['lowerArm.L', 'upperArm.L', [w, H * 0.5, zF + 0.03 * L], [w, H * 0.1, zF + 0.01 * L]]);
  side.push(['hand.L', 'lowerArm.L', [w, H * 0.1, zF + 0.01 * L], [w, 0.015 * H, zF + 0.07 * L]]);
  const zB = zBack + 0.08 * L;
  side.push(['upperLeg.L', 'hips', [w, yBody - 0.05 * H, zB], [w, H * 0.52, zB + 0.1 * L]]);
  side.push(['lowerLeg.L', 'upperLeg.L', [w, H * 0.52, zB + 0.1 * L], [w, H * 0.2, zB - 0.06 * L]]);
  side.push(['foot.L', 'lowerLeg.L', [w, H * 0.2, zB - 0.06 * L], [w, 0.02 * H, zB - 0.03 * L]]);
  side.push(['toes.L', 'foot.L', [w, 0.02 * H, zB - 0.03 * L], [w, 0.015 * H, zB + 0.04 * L]]);
  for (const s of side) {
    B(...s);
    B(mirrorName(s[0]), mirrorName(s[1]), mirrorPoint(s[2]), mirrorPoint(s[3]));
  }
  if (p.wings > 0) { // dragon / griffin: from the shoulders, spread out and slightly up and back
    addWings(bones, 'chest', [w * 0.8, yBody + 0.12 * H, zFront - 0.15 * L], [[0.85, 0.45, -0.25], [0.95, 0.15, -0.3], [0.9, -0.25, -0.35]].map((d) => { const l = Math.hypot(...d); return d.map((x) => x / l); }), p.wings);
  }
  return bones;
}

// Full build: bones + the generator's notes (what each part is, used for starter flesh and IK legs).
export function buildTemplateFull(name, params = {}) {
  const T = TEMPLATES[name];
  const p = {};
  for (const [k, spec] of Object.entries(T.params)) p[k] = params[k] ?? spec.default;
  const out = T.build(p);
  const bones = (Array.isArray(out) ? out : out.bones).map((b) => ({ ...b, head: [...b.head], tail: [...b.tail] }));
  return { bones, meta: Array.isArray(out) ? { kind: name } : out.meta, p };
}

export function buildTemplate(name, params = {}) { return buildTemplateFull(name, params).bones; }

// Topological order (parents before children) — glTF + skinning need it.
export function sortBones(bones) {
  const byName = new Map(bones.map((b) => [b.name, b]));
  const out = [], seen = new Set();
  const visit = (b) => {
    if (seen.has(b.name)) return;
    if (b.parent && byName.has(b.parent)) visit(byName.get(b.parent));
    seen.add(b.name); out.push(b);
  };
  bones.forEach(visit);
  return out;
}
