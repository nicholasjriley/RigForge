// Shipped bases, category "small": frog, snail, butterfly, bee, ladybug, worm, shark, whale, dolphin, seal.
// node small.mjs [--write] [--only=frog,snail]
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const r3 = (v) => Math.round(v * 100000) / 100000;
const P = (a) => (Array.isArray(a) ? a.map(r3) : a);
const B = (name, parent, head, tail, extra = {}) => ({ op: 'add_bone', name, ...(parent ? { parent } : {}), head: P(head), tail: P(tail), ...extra });
const S = (id, kind, bone, f) => ({ op: 'add_shape', id, kind, bone, ...f });
const paint = (id, kind, bone, color, geo) => S(id, kind, bone, { mode: 'paint', color, ...geo });
const G = (...list) => list.map((g) => (typeof g === 'string' ? (() => { const [kind, into] = g.split('>'); return { op: 'gesture', kind, ...(into ? { into } : {}) }; })() : { op: 'gesture', ...g }));
const hinge = (b, axis, min, max, mirror) => ({ op: 'set_joint', bone: b, type: 'hinge', axis, min, max, ...(mirror ? { mirror: true } : {}) });
const solid = (name, kind, bone, f) => ({ op: 'add_solid', name, kind, bone, ...f });
const off = (at, o) => ({ at, offset: P(o) });
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const add = (a, b, k = 1) => a.map((x, i) => x + b[i] * k);

// =====================================================================================================
// FROG (0.12 m sitting): a plump green frog tipped up at the front, big gold eyes on top of a wide flat head, a
// cheek-to-cheek mouth line, a pale belly and throat, dark back spots, folded back legs on webbed feet
{
  const g = '#4f9e3c', dark = '#2f6b26', pale = '#d9e39a', lip = '#1d3a17';
  const ops = [
    B('body', null, [0, 0.045, -0.055], [0, 0.075, 0.028]),
    B('head', 'body', [0, 0.075, 0.028], [0, 0.083, 0.108]),
    B('jaw', 'head', [0, 0.07, 0.04], [0, 0.066, 0.1]),
    B('upperLeg.L', 'body', [0.036, 0.04, -0.044], [0.076, 0.03, 0.0], { mirror: true }),
    B('lowerLeg.L', 'upperLeg.L', [0.076, 0.03, 0.0], [0.052, 0.016, -0.06], { mirror: true }),
    B('foot.L', 'lowerLeg.L', [0.052, 0.016, -0.06], [0.082, 0.004, 0.012], { mirror: true }),
    B('upperArm.L', 'body', [0.032, 0.056, 0.036], [0.046, 0.028, 0.06], { mirror: true }),
    B('hand.L', 'upperArm.L', [0.046, 0.028, 0.06], [0.056, 0.004, 0.082], { mirror: true }),
    { op: 'settings', groupDetail: { eyes: 0.0009 } },
    // the knee is folded flat at rest: it opens (a hop, a kick) about the leg's own plane
    hinge('lowerLeg.L', [0.6, 0.66, -0.4], -50, 50, true),
    S('body', 'ellipsoid', 'body', { center: [0, 0.058, -0.012], radii: [0.058, 0.04, 0.064], color: g, material: 'gloss', blend: 0.016 }),
    S('belly', 'ellipsoid', 'body', { center: [0, 0.046, 0.002], radii: [0.047, 0.032, 0.055], color: pale, material: 'skin', blend: 0.012 }),
    S('head', 'ellipsoid', 'head', { center: [0, 0.08, 0.066], radii: [0.058, 0.03, 0.05], color: g, material: 'gloss', blend: 0.016 }),
    S('chin', 'ellipsoid', 'jaw', { center: [0, 0.069, 0.07], radii: [0.048, 0.016, 0.038], color: pale, material: 'skin', blend: 0.012 }),
    // the big eyes sit ON TOP of the head, with a green lid bump round each
    S('lid.L', 'sphere', 'head', { center: [0.03, 0.097, 0.066], radius: 0.019, color: g, material: 'gloss', blend: 0.008, mirror: true }),
    S('eye.L', 'sphere', 'head', { center: [0.032, 0.108, 0.075], radius: 0.02, color: '#e8c63a', material: 'gloss', group: 'eyes', blend: 0.001, mirror: true }),
    S('pupil.L', 'ellipsoid', 'head', { center: [0.0368, 0.1118, 0.0935], radii: [0.0105, 0.006, 0.0045], color: '#101010', material: 'gloss', group: 'eyes', blend: 0.001, mirror: true }),
    // wide mouth: a dark line from cheek to cheek round the front of the head
    paint('mouth', 'ellipsoid', 'head', lip, { center: [0, 0.0735, 0.07], radii: [0.06, 0.0028, 0.048], blend: 0.0015 }),
    paint('nostril.L', 'sphere', 'head', lip, { center: [0.008, 0.089, 0.114], radius: 0.0022, blend: 0.001, mirror: true }),
    // dark spots on the back and head
    ...[[0.02, 0.095, -0.01, 0.011], [-0.026, 0.09, -0.03, 0.01], [0.006, 0.092, -0.045, 0.009], [-0.012, 0.098, 0.006, 0.008], [0.034, 0.08, -0.04, 0.009], [-0.04, 0.078, -0.008, 0.008], [0.0, 0.11, 0.04, 0.0065]].map(([x, y, z, r], i) => paint(`spot${i}`, 'sphere', i === 6 ? 'head' : 'body', dark, { center: [x, y, z], radius: r, blend: 0.002 })),
    // legs: a fat thigh folded beside the body, a shin back under it, a long webbed foot forward
    S('upperLeg.L', 'capsule', 'upperLeg.L', { from: [0.036, 0.04, -0.044], to: [0.076, 0.03, 0.0], radius: [0.022, 0.015], color: g, material: 'gloss', blend: 0.01, mirror: true }),
    S('lowerLeg.L', 'capsule', 'lowerLeg.L', { from: [0.076, 0.03, 0.0], to: [0.054, 0.016, -0.058], radius: [0.013, 0.009], color: g, material: 'gloss', blend: 0.004, group: 'shins', mirror: true }),
    S('foot.L', 'ellipsoid', 'foot.L', { center: [0.07, 0.006, -0.018], radii: [0.016, 0.0055, 0.04], rotation: [0, 22, 0], color: g, material: 'gloss', blend: 0.006, group: 'shins', mirror: true }),
    S('web.L', 'ellipsoid', 'foot.L', { center: [0.084, 0.004, 0.012], radii: [0.021, 0.004, 0.014], rotation: [0, 22, 0], color: g, material: 'gloss', blend: 0.004, group: 'shins', mirror: true }),
    S('upperArm.L', 'capsule', 'upperArm.L', { from: [0.032, 0.056, 0.036], to: [0.046, 0.028, 0.06], radius: [0.013, 0.01], color: g, material: 'gloss', blend: 0.008, mirror: true }),
    S('hand.L', 'capsule', 'hand.L', { from: [0.046, 0.028, 0.06], to: [0.055, 0.008, 0.078], radius: [0.0095, 0.0075], color: g, material: 'gloss', blend: 0.005, mirror: true }),
    // three toe pads splayed out on each hand
    ...[-35, 0, 35].map((a, i) => { const r = (a * Math.PI) / 180, c = [0.056 + Math.sin(r) * 0.009, 0.0045, 0.082 + Math.cos(r) * 0.009]; return S(`finger${i}.L`, 'sphere', 'hand.L', { center: P(c), radius: 0.0045, color: g, material: 'gloss', blend: 0.004, mirror: true }); }),
    { op: 'gesture', kind: 'breathe', name: 'idle' },
    { op: 'gesture', kind: 'hop', name: 'hop' },
  ];
  base({ type: 'frog', aliases: ['toad', 'bullfrog', 'tree_frog', 'froggy'], height: 0.12,
    description: 'a sitting green frog (0.12 m tall): plump body tipped up at the front, big gold eyes on top of a wide flat head, a cheek-to-cheek mouth line, pale belly and throat (jaw bone), dark back spots, folded back legs on webbed feet; root bone body; clips idle (breathing) and hop',
    next: "make it act: gestures croak (the throat sac balloons), hop, tongue_flick (catches a fly), blink, look_around, e.g. {op:'gesture', kind:'croak', into:'idle'}. render to see it.",
    ops,
    gestures: G('croak', 'hop', 'tongue_flick', 'blink', 'croak>idle', 'look_around') });
}

// =====================================================================================================
// WORM (0.2 m long): a pink earthworm lying on the ground: the serpent template, ribbed with a ring at every
// segment, a pale saddle near the front, a rounded head with tiny eyes and a smile, a blunt tail
{
  const n = 10, pink = '#e08c86', rib = '#c8706b', saddle = '#f2b49a', R = 0.0085;
  const ops = [
    { op: 'new_skeleton', template: 'serpent', flesh: true, params: { length: 0.2, segments: n, radius: R, jaw: false } },
    ...Array.from({ length: n }, (_, i) => ({ op: 'edit_shape', id: `flesh:spine_${i + 1}`, set: { color: pink, material: 'gloss', radius: i < n - 2 ? R : [R * (1 - (i - n + 3) * 0.12), R * (1 - (i - n + 4) * 0.12)] } })),
    { op: 'edit_shape', id: 'head', set: { color: pink, material: 'gloss' } },
    { op: 'edit_shape', id: 'eye.L', set: { radius: 0.0018, color: '#151010', material: 'gloss' } },
    { op: 'edit_shape', id: 'eye.R', set: { radius: 0.0018, color: '#151010', material: 'gloss' } },
    // a raised ring at each segment join and mid-segment: the ribbed worm look
    ...Array.from({ length: n * 2 - 1 }, (_, k) => { const i = Math.floor(k / 2) + 1, t = k % 2 ? 0.5 : 0; const rr = i >= n - 1 ? R * (1 - (i - n + 2) * 0.12) : R;
      return S(`ring${k}`, 'torus', `spine_${i}`, { center: `spine_${i}@${t}`, radius: r3(rr * 0.98), thickness: r3(R * 0.14), rotation: [90, 0, 0], color: rib, material: 'gloss', blend: 0.0015 }); }),
    { op: 'settings', detail: 0.0011 },
    S('saddle', 'capsule', 'spine_3', { from: 'spine_2@0.5', to: 'spine_3@0.9', radius: r3(R * 1.22), color: saddle, material: 'gloss', blend: 0.003 }),
    paint('smile', 'torus', 'head', '#7a2f2c', { center: { at: 'head@0.75', offset: [0, -0.0018, 0.003] }, radius: 0.0042, thickness: 0.0008, rotation: [0, 0, 0], blend: 0.0005 }),
    { op: 'procedural_clip', kind: 'slither', name: 'wriggle', amount: 0.8 },
    { op: 'gesture', kind: 'peristalsis', name: 'crawl' },
  ];
  base({ type: 'worm', aliases: ['earthworm', 'nightcrawler', 'wormy'], height: 0.017,
    description: 'a pink earthworm (0.2 m long, 0.017 m thick) lying on the ground: serpent bones spine_1..10 with head forward, a raised ring at every segment, a pale saddle (clitellum) near the front, tiny eyes and a smile; clips wriggle (S-wave) and crawl (a hump rolls along it)',
    next: "make it act: gestures peristalsis (inches along), slither, nod, look_around, e.g. {op:'gesture', kind:'look_around'}. render to see it.",
    ops,
    gestures: G('peristalsis', 'slither', 'nod', 'look_around') });
}

// =====================================================================================================
// SNAIL (0.08 m tall): a soft grey-olive foot (LEAF bone body, it wobbles), a neck and head with two eye stalks
// (eyestalk_1..2.L/.R) and two short feelers, a coiled brown shell (spiral of balls) on bone shell
{
  const skin = '#857f66', skinD = '#6a6552', shellC = '#b06d34', stripe = '#6e3d1a', eyeC = '#151515';
  const ops = [
    B('root', null, [0, 0, -0.03], [0, 0, 0.0]),
    B('body', 'root', [0, 0, -0.005], [0, 0.022, -0.005]),
    B('neck', 'root', [0, 0.012, 0.03], [0, 0.026, 0.06]),
    B('head', 'neck', [0, 0.026, 0.06], [0, 0.03, 0.078]),
    B('eyestalk_1.L', 'head', [0.007, 0.034, 0.068], [0.011, 0.048, 0.073], { mirror: true }),
    B('eyestalk_2.L', 'eyestalk_1.L', [0.011, 0.048, 0.073], [0.015, 0.062, 0.078], { mirror: true }),
    B('shell', 'root', [0, 0.018, -0.012], [0, 0.08, -0.012]),
    { op: 'settings', groupDetail: { eyes: 0.0007, body: 0.0012 } },
    // the foot: a long low slug, flat underneath, tapering to a point at the back
    { op: 'settings', ownership: 8 },
    S('foot', 'loft', 'body', { from: [0, 0.0085, -0.062], to: [0, 0.0085, 0.042], sections: [[0, 0.002, 0.002], [0.25, 0.011, 0.006], [0.6, 0.0155, 0.0085], [1, 0.0145, 0.0085]], front: [0, 1, 0], color: skin, material: 'gloss', blend: 0.006, power: 3 }),
    S('hump', 'ellipsoid', 'body', { center: [0, 0.014, -0.014], radii: [0.0135, 0.009, 0.026], color: skinD, material: 'gloss', blend: 0.008 }),
    S('skirt', 'ellipsoid', 'body', { center: [0, 0.003, -0.008], radii: [0.0185, 0.003, 0.05], color: skinD, material: 'gloss', blend: 0.004 }),
    S('neck', 'capsule', 'neck', { from: [0, 0.012, 0.03], to: [0, 0.026, 0.062], radius: [0.0125, 0.0105], color: skin, material: 'gloss', blend: 0.008 }),
    S('head', 'ellipsoid', 'head', { center: [0, 0.028, 0.066], radii: [0.0115, 0.01, 0.012], color: skin, material: 'gloss', blend: 0.006 }),
    S('eyestalk_1.L', 'capsule', 'eyestalk_1.L', { from: [0.006, 0.03, 0.067], to: [0.011, 0.048, 0.073], radius: [0.0032, 0.0026], color: skin, material: 'gloss', blend: 0.003, mirror: true }),
    S('eyestalk_2.L', 'capsule', 'eyestalk_2.L', { from: [0.011, 0.048, 0.073], to: [0.015, 0.06, 0.078], radius: [0.0026, 0.0022], color: skin, material: 'gloss', blend: 0.002, mirror: true }),
    S('eye.L', 'sphere', 'eyestalk_2.L', { center: [0.0153, 0.0628, 0.079], radius: 0.0042, color: eyeC, material: 'gloss', rough: 0.45, group: 'eyes', blend: 0.0004, mirror: true }),
    S('glint.L', 'sphere', 'eyestalk_2.L', { center: [0.0165, 0.065, 0.0825], radius: 0.0012, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    S('feeler.L', 'capsule', 'head', { from: [0.006, 0.024, 0.074], to: [0.011, 0.02, 0.084], radius: [0.0022, 0.0016], color: skin, material: 'gloss', blend: 0.002, mirror: true }),
    paint('mouth', 'ellipsoid', 'head', '#4a4a35', { center: [0, 0.021, 0.0765], radii: [0.004, 0.0009, 0.002], blend: 0.0005 }),
  ];
  // the shell: a planispiral of balls coiling inward (axis = x), each whorl resting on the one outside it
  const C = [0, 0.05, -0.016], c = 0.38, q = (1 - c) / (1 + c), D0 = 0.027, steps = 56, turns = 2.7, W = 1.75;
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * turns * 2 * Math.PI, d = D0 * Math.pow(q, th / (2 * Math.PI)), t = c * d;
    const p = [C[0], C[1] - d * Math.cos(th), C[2] - d * Math.sin(th)];
    ops.push(S(`whorl${i}`, 'ellipsoid', 'shell', { center: P(p), radii: P([t * W, t, t]), color: shellC, material: 'gloss', group: 'shell', blend: 0.003, rigid: true }));
    if (i % 2 === 0 && t > 0.0025) for (const sx of [1, -1]) ops.push(paint(`stripe${i}${sx > 0 ? 'L' : 'R'}`, 'sphere', 'shell', stripe, { center: P([sx * t * W * 0.9, p[1], p[2]]), radius: r3(t * 0.4), group: 'shell', rigid: true, blend: 0.001 }));
  }
  ops.push(
    S('shell_core', 'sphere', 'shell', { center: C, radius: 0.006, color: stripe, material: 'gloss', group: 'shell', rigid: true, blend: 0.002 }),
    // the glide: the foot ripples (scale), the neck stretches and bobs, the eye stalks sway
    { op: 'add_clip', name: 'glide', duration: 4, interp: 'smooth', keys: {
      neck: [[0, [0, 0, 0]], [1, [-6, 4, 0]], [2, [0, 0, 0]], [3, [-6, -4, 0]], [4, [0, 0, 0]]],
      head: [[0, [0, 0, 0]], [1, [5, 3, 2]], [2, [0, 0, 0]], [3, [5, -3, -2]], [4, [0, 0, 0]]],
      'eyestalk_1.L': [[0, [0, 0, 0]], [1.3, [8, 0, -10]], [2.6, [-6, 0, 6]], [4, [0, 0, 0]]],
      'eyestalk_1.R': [[0, [0, 0, 0]], [1.5, [-6, 0, 8]], [2.8, [8, 0, -6]], [4, [0, 0, 0]]],
      shell: [[0, [0, 0, 0]], [1, [2, 0, 1.5]], [2, [0, 0, 0]], [3, [2, 0, -1.5]], [4, [0, 0, 0]]] },
      scales: { body: [[0, 1], [1, [0.97, 1.03, 1.04]], [2, 1], [3, [0.97, 1.03, 1.04]], [4, 1]] } },
  );
  base({ type: 'snail', aliases: ['garden_snail', 'escargot', 'land_snail'], height: 0.08,
    description: 'a garden snail (0.08 m tall, 0.11 m long): a soft grey-olive foot on the LEAF bone body (it wobbles and squashes), neck and head with eye stalks eyestalk_1..2.L/.R (eyes on the tips) and two short feelers, a coiled brown shell with a spiral stripe on bone shell; clip glide (slow: the foot ripples, the neck bobs, the eye stalks sway)',
    next: "make it act: gestures wobble (the soft body), jiggle, look_around, tentacle_curl {chains:['eyestalk_1.L','eyestalk_1.R']}, e.g. {op:'gesture', kind:'wobble', into:'glide'}. render to see it.",
    ops,
    gestures: G('wobble', 'jiggle', 'look_around', { kind: 'tentacle_curl', chains: ['eyestalk_1.L', 'eyestalk_1.R'] }, 'wobble>glide') });
}

// rotate a local [x,z] offset about +y by deg (three.js Euler y: x' = x cos + z sin, z' = -x sin + z cos)
const roty = ([x, z], deg) => { const a = (deg * Math.PI) / 180; return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)]; };
// a point on an ellipsoid's surface in direction d (for paint spots that sit ON a curved surface)
const onEllipsoid = (c, r, d) => { const k = 1 / Math.hypot(d[0] / r[0], d[1] / r[1], d[2] / r[2]); return c.map((v, i) => v + d[i] * k); };
// a flat rounded plate (wing, fin) in the XZ plane at height c[1]: the hull of small spheres round an ellipse outline
// (half-axes rx along local x, rz along local z, turned rot degrees about y), thickness 2*th
const ellPts = (c, rx, rz, rot, n = 18) => Array.from({ length: n }, (_, i) => { const t = (i / n) * 2 * Math.PI, [dx, dz] = roty([Math.cos(t) * rx, Math.sin(t) * rz], rot); return P([c[0] + dx, c[1], c[2] + dz]); });
const plate = (name, bone, c, rx, rz, rot, th, look, extra = {}) => solid(name, 'hull', bone, { points: ellPts(c, rx - th, rz - th, rot), radius: th, segments: 6, ...look, ...extra });

// =====================================================================================================
// BUTTERFLY (0.1 m wingspan, flying ~0.05 m up): a fuzzy dark body, big dark eyes, clubbed antennae
// (antenna_1..2.L/.R), and four big patterned wings: black with orange panels, black veins and white edge dots;
// each side's fore + hind wing is one rigid part on wing_1.L/.R (hinge z), so the flap clip claps them together
{
  const Y = 0.05, black = '#1b1512', orange = '#f08a1c', white = '#fbf6ea', bodyC = '#2e2622';
  const fw = { c: [0.0245, Y + 0.0008, 0.009], r: [0.0265, 0.0008, 0.0145], rot: -24 };
  const hw = { c: [0.0185, Y, -0.0105], r: [0.019, 0.0008, 0.0135], rot: 38 };
  const ops = [
    B('thorax', null, [0, Y, -0.003], [0, Y, 0.007]),
    B('head', 'thorax', [0, Y, 0.007], [0, Y + 0.001, 0.016]),
    B('abdomen', 'thorax', [0, Y, -0.003], [0, Y - 0.002, -0.028]),
    B('antenna_1.L', 'head', [0.0015, Y + 0.004, 0.013], [0.006, Y + 0.012, 0.024], { mirror: true }),
    B('antenna_2.L', 'antenna_1.L', [0.006, Y + 0.012, 0.024], [0.0105, Y + 0.019, 0.034], { mirror: true }),
    B('wing_1.L', 'thorax', [0.003, Y + 0.0012, 0.003], [0.045, Y + 0.0012, 0.003], { mirror: true }),
    hinge('wing_1.L', 'z', -40, 85, true),
    { op: 'settings', detail: 0.00045, groupDetail: { eyes: 0.0003 } },
    S('thorax', 'ellipsoid', 'thorax', { center: [0, Y, 0.002], radii: [0.0042, 0.0045, 0.0068], color: bodyC, material: 'fur', blend: 0.002 }),
    S('abdomen', 'capsule', 'abdomen', { from: [0, Y, -0.004], to: [0, Y - 0.002, -0.026], radius: [0.0033, 0.0016], color: bodyC, material: 'fur', blend: 0.002 }),
    S('head', 'sphere', 'head', { center: [0, Y + 0.0005, 0.0112], radius: 0.0034, color: bodyC, material: 'fur', blend: 0.0015 }),
    S('eye.L', 'sphere', 'head', { center: [0.0027, Y + 0.0012, 0.0122], radius: 0.0023, color: '#120e0c', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    S('glint.L', 'sphere', 'head', { center: [0.0038, Y + 0.0025, 0.0133], radius: 0.0006, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    S('proboscis', 'torus', 'head', { center: [0, Y - 0.0035, 0.0142], radius: 0.0016, thickness: 0.0005, rotation: [0, 90, 90], color: black, material: 'gloss', group: 'eyes', blend: 0.0004 }),
    solid('antenna_1.L', 'cylinder', 'antenna_1.L', { from: [0.0015, Y + 0.004, 0.013], to: [0.006, Y + 0.012, 0.024], radius: 0.0005, segments: 6, color: black, material: 'matte', mirror: true }),
    solid('antenna_2.L', 'cylinder', 'antenna_2.L', { from: [0.006, Y + 0.012, 0.024], to: [0.0103, Y + 0.0187, 0.0335], radius: 0.0005, segments: 6, color: black, material: 'matte', mirror: true }),
    solid('club.L', 'sphere', 'antenna_2.L', { center: [0.0105, Y + 0.019, 0.034], radius: 0.0014, segments: 8, color: black, material: 'matte', mirror: true }),
  ];
  // the wings (rigid on wing_1.L, own part each side): black base, orange panels, black veins, white edge dots
  const M = { mirror: true };
  for (const [n, w] of [['fore', fw], ['hind', hw]]) {
    ops.push(plate(`${n}wing.L`, 'wing_1.L', w.c, w.r[0], w.r[2], w.rot, 0.0005, { color: black, material: 'matte' }, M));
    ops.push(plate(`${n}panel.L`, 'wing_1.L', [w.c[0] - 0.0015, w.c[1], w.c[2]], w.r[0] * 0.74, w.r[2] * 0.68, w.rot, 0.00065, { color: orange, material: 'matte' }, M));
    // veins: thin black bars fanning out from the wing root across the orange
    for (const [k, a] of [[0, -16], [1, 0], [2, 16]].map(([k, a]) => [k, a + w.rot])) {
      const [dx, dz] = roty([w.r[0] * 0.5, 0], a), vc = [0.006 + dx, w.c[1], (n === 'fore' ? 0.004 : -0.005) + dz];
      ops.push(solid(`${n}vein${k}.L`, 'box', 'wing_1.L', { center: P(vc), size: P([w.r[0] * 1.0, 0.0015, 0.0006]), rotation: [0, a, 0], color: black, material: 'matte', mirror: true }));
    }
    // white dots round the outer edge
    for (let j = 0; j < 7; j++) {
      const t = ((n === 'fore' ? -70 : -110) + j * 26) * (Math.PI / 180), loc = [Math.cos(t) * w.r[0] * 0.87, Math.sin(t) * w.r[2] * 0.83];
      const [dx, dz] = roty(loc, w.rot);
      if (dx + w.c[0] < 0.012) continue;
      const q = [w.c[0] + dx, w.c[1], w.c[2] + dz];
      ops.push(solid(`${n}dot${j}.L`, 'cylinder', 'wing_1.L', { from: P([q[0], q[1] - 0.0007, q[2]]), to: P([q[0], q[1] + 0.0007, q[2]]), radius: 0.0011, segments: 8, color: white, material: 'matte', mirror: true }));
    }
  }
  ops.push(
    // flap: the wings clap up over the back and sweep down, the body bobs against each stroke
    { op: 'add_clip', name: 'flap', duration: 0.5, interp: 'smooth', fps: 60, keys: {
      'wing_1.L': [[0, -30], [0.2, 75], [0.5, -30]], 'wing_1.R': [[0, -30], [0.2, 75], [0.5, -30]],
      abdomen: [[0, [6, 0, 0]], [0.2, [-8, 0, 0]], [0.5, [6, 0, 0]]],
      'antenna_1.L': [[0, [-5, 0, 0]], [0.25, [6, 0, 0]], [0.5, [-5, 0, 0]]], 'antenna_1.R': [[0, [-5, 0, 0]], [0.25, [6, 0, 0]], [0.5, [-5, 0, 0]]] },
      moves: { thorax: [[0, [0, 0.003, 0]], [0.2, [0, -0.004, 0]], [0.5, [0, 0.003, 0]]] } },
    // rest: perched-style slow open and close of the wings
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: {
      'wing_1.L': [[0, 10], [1.2, 80], [1.6, 80], [3, 10]], 'wing_1.R': [[0, 10], [1.2, 80], [1.6, 80], [3, 10]],
      'antenna_1.L': [[0, [0, 0, 0]], [1.5, [-8, 0, 4]], [3, [0, 0, 0]]], 'antenna_1.R': [[0, [0, 0, 0]], [1.5, [-8, 0, -4]], [3, [0, 0, 0]]] } },
  );
  base({ type: 'butterfly', aliases: ['monarch_butterfly'], height: 0.05,
    description: 'a butterfly in flight (0.1 m wingspan, hovering about 0.05 m up, it does not touch the ground): fuzzy dark body (root thorax, head, abdomen), big dark eyes, a curled proboscis, clubbed antennae antenna_1..2.L/.R, four big black wings with orange panels, black veins and white edge dots; each side is one part on wing_1.L/.R (hinge z, -40..85 deg, 85 = up over the back); clips flap (fast loop) and idle (slow open and close)',
    next: "make it act: gestures hover (drifts and bobs), sparkle {at:'thorax'}, look_around, nod, e.g. {op:'gesture', kind:'hover', into:'flap'}. The wing pattern is solids: forewing.L/hindwing.L (black), forepanel.L/hindpanel.L (orange), dots and veins. render clip 'flap' to see it.",
    ops,
    gestures: G('hover>flap', 'hover', { kind: 'sparkle', at: 'thorax' }, 'look_around', 'nod') });
}

// =====================================================================================================
// BEE (0.05 m long: about twice a real bumblebee, so it is workable; hovering ~0.04 m up): black fuzzy thorax and
// head, big eyes, elbowed antennae, a round yellow abdomen with black stripes, a stinger on bone stinger, six dangling
// legs, and clear wings on wing_1.L/.R (hinge z) that buzz
{
  const Y = 0.04, yel = '#f4c22b', blk = '#1d1a17', wingC = '#dff1ff';
  const ab = { c: [0, Y - 0.002, -0.0145], r: [0.0115, 0.0108, 0.0155] };
  const ops = [
    B('thorax', null, [0, Y, -0.003], [0, Y, 0.009]),
    B('head', 'thorax', [0, Y, 0.009], [0, Y, 0.021]),
    B('abdomen', 'thorax', [0, Y, -0.003], [0, Y - 0.004, -0.027]),
    B('stinger', 'abdomen', [0, Y - 0.004, -0.0285], [0, Y - 0.0065, -0.0365]),
    B('antenna_1.L', 'head', [0.0022, Y + 0.0055, 0.0185], [0.004, Y + 0.0125, 0.021], { mirror: true }),
    B('antenna_2.L', 'antenna_1.L', [0.004, Y + 0.0125, 0.021], [0.0075, Y + 0.0145, 0.0295], { mirror: true }),
    B('wing_1.L', 'thorax', [0.003, Y + 0.0075, 0.005], [0.03, Y + 0.0075, -0.006], { mirror: true }),
    hinge('wing_1.L', 'z', -30, 70, true),
    { op: 'settings', detail: 0.0004, groupDetail: { eyes: 0.0003, legs: 0.0003 } },
    S('thorax', 'sphere', 'thorax', { center: [0, Y + 0.0005, 0.003], radius: 0.0088, color: blk, material: 'fur', blend: 0.003 }),
    S('collar', 'ellipsoid', 'thorax', { center: [0, Y + 0.002, 0.0075], radii: [0.0085, 0.0075, 0.0045], color: yel, material: 'fur', blend: 0.003 }),
    S('abdomen', 'ellipsoid', 'abdomen', { center: ab.c, radii: ab.r, rotation: [-8, 0, 0], color: yel, material: 'fur', blend: 0.003 }),
    ...[-0.0085, -0.016, -0.0235].map((z, i) => paint(`stripe${i}`, 'box', 'abdomen', blk, { center: [0, Y - 0.002, z], size: [0.03, 0.03, 0.0036], rotation: [-8, 0, 0], blend: 0.0006 })),
    S('tail', 'sphere', 'abdomen', { center: [0, Y - 0.0045, -0.0283], radius: 0.0032, color: blk, material: 'fur', blend: 0.002 }),
    S('stinger', 'cone', 'stinger', { from: [0, Y - 0.0045, -0.0295], to: [0, Y - 0.0068, -0.0372], radius: 0.0014, tipRadius: 0.0002, color: '#111111', material: 'gloss', blend: 0.001 }),
    S('head', 'ellipsoid', 'head', { center: [0, Y - 0.0005, 0.0155], radii: [0.0068, 0.0066, 0.0055], color: blk, material: 'fur', blend: 0.002 }),
    S('eye.L', 'ellipsoid', 'head', { center: [0.0047, Y + 0.0008, 0.0168], radii: [0.0028, 0.0042, 0.0036], rotation: [0, 25, 0], color: '#2a1f18', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    S('glint.L', 'sphere', 'head', { center: [0.0066, Y + 0.0028, 0.0188], radius: 0.0008, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    solid('antenna_1.L', 'cylinder', 'antenna_1.L', { from: [0.0022, Y + 0.0055, 0.0185], to: [0.004, Y + 0.0125, 0.021], radius: 0.0006, segments: 6, color: blk, material: 'matte', mirror: true }),
    solid('elbow.L', 'sphere', 'antenna_1.L', { center: [0.004, Y + 0.0125, 0.021], radius: 0.0006, segments: 6, color: blk, material: 'matte', mirror: true }),
    solid('antenna_2.L', 'cylinder', 'antenna_2.L', { from: [0.004, Y + 0.0125, 0.021], to: [0.0075, Y + 0.0145, 0.0295], radius: 0.0006, tipRadius: 0.0008, segments: 6, color: blk, material: 'matte', mirror: true }),
  ];
  // six legs dangling under the thorax (no bones: they ride on the thorax)
  for (const [i, z] of [[1, 0.007], [2, 0.002], [3, -0.003]]) {
    const hip = [0.004, Y - 0.006, z], knee = [0.0085 + i * 0.0005, Y - 0.011, z - 0.001 + (i - 2) * 0.002], foot = [0.0075 + i * 0.0008, Y - 0.018, z - 0.003 + (i - 2) * 0.003];
    ops.push(S(`leg${i}a.L`, 'capsule', 'thorax', { from: hip, to: P(knee), radius: [0.001, 0.0008], color: blk, material: 'matte', group: 'legs', blend: 0.0004, mirror: true }));
    ops.push(S(`leg${i}b.L`, 'capsule', 'thorax', { from: P(knee), to: P(foot), radius: [0.0008, 0.0006], color: blk, material: 'matte', group: 'legs', blend: 0.0004, mirror: true }));
  }
  // wings: clear, glossy, a long forewing and a small hind wing per side, one rigid part on wing_1.L/.R
  const WL = { color: wingC, material: 'gloss', opacity: 0.45 };
  ops.push(
    plate('forewing.L', 'wing_1.L', [0.0165, Y + 0.0078, -0.0015], 0.0155, 0.0058, 24, 0.0003, WL, { mirror: true }),
    plate('hindwing.L', 'wing_1.L', [0.0125, Y + 0.0072, -0.0085], 0.0105, 0.0042, 38, 0.0003, WL, { mirror: true }),
    solid('wingvein.L', 'box', 'wing_1.L', { center: [0.0145, Y + 0.0078, 0.0021], size: [0.026, 0.0007, 0.0005], rotation: [0, 24, 0], color: '#7a6a4a', material: 'matte', mirror: true }),
    // buzz: the wings beat fast (12 beats a second) while the body bobs and the abdomen pumps
    { op: 'add_clip', name: 'buzz', duration: 1, fps: 120, keys: {
      'wing_1.L': Array.from({ length: 25 }, (_, k) => [k / 24, k % 2 ? 55 : -25]), 'wing_1.R': Array.from({ length: 25 }, (_, k) => [k / 24, k % 2 ? 55 : -25]),
      abdomen: [[0, [0, 0, 0]], [0.25, [5, 0, 0]], [0.5, [0, 0, 0]], [0.75, [5, 0, 0]], [1, [0, 0, 0]]],
      'antenna_1.L': [[0, [0, 0, 0]], [0.5, [-8, 0, 3]], [1, [0, 0, 0]]], 'antenna_1.R': [[0, [0, 0, 0]], [0.5, [-8, 0, -3]], [1, [0, 0, 0]]] },
      moves: { thorax: [[0, [0, 0, 0]], [0.5, [0, 0.003, 0]], [1, [0, 0, 0]]] } },
  );
  base({ type: 'bee', aliases: ['bumblebee', 'honeybee', 'honey_bee', 'bumble_bee'], height: 0.04,
    description: 'a cartoon bumblebee (0.05 m long, about twice life size so it is workable; hovering about 0.04 m up, it does not touch the ground): black fuzzy thorax with a yellow collar, a round yellow abdomen with three black stripes, a stinger on bone stinger, big dark eyes, elbowed antennae antenna_1..2.L/.R, six dangling legs, clear glossy wings on wing_1.L/.R (hinge z, -30..70 deg); clip buzz (wings beat 12 times a second, the body bobs)',
    next: "make it act: gestures hover (drifts and bobs), look_around, nod, dust_motes (pollen in the air), symbols {style:'hearts'}, e.g. {op:'gesture', kind:'hover', into:'buzz'}. render clip 'buzz' to see it.",
    ops,
    gestures: G('hover>buzz', 'look_around', 'nod', 'dust_motes', { kind: 'symbols', style: 'hearts' }) });
}

// =====================================================================================================
// LADYBUG (0.03 m long: about 4x life size so it is workable): a red domed back made of two hollow wing cases
// (case.L/.R, hinge z, they lift open) with black spots, a black head with white cheek patches and eyes, a black
// pronotum with white sides, short antennae, six black legs (insect template), folded clear wings under the cases
// (wing_1.L/.R) that swing out and beat in the fly clip
{
  const red = '#d8231b', blk = '#141210', wht = '#f4f0e6';
  const dome = { c: [0, 0.0078, -0.007], r: [0.0135, 0.0127, 0.0155] };
  const ops = [
    { op: 'new_skeleton', template: 'arthropod', params: { style: 'insect', size: 0.03, legLength: 0.75, bodyHeight: 0.5, antennae: 0, mandibles: 0, wings: 0 } },
    { op: 'add_chain', name: 'antenna.L', parent: 'head', from: [0.0022, 0.0115, 0.0145], to: [0.006, 0.0135, 0.0205], count: 2, mirror: true },
    B('case.L', 'thorax', [0.0004, 0.0205, 0.006], [0.0004, 0.0205, -0.02], { mirror: true }),
    hinge('case.L', 'z', 0, 75, true),
    B('wing_1.L', 'thorax', [0.0015, 0.0151, 0.003], [0.004, 0.0151, -0.016], { mirror: true }),
    { op: 'settings', detail: 0.0003, maxTris: 16000, groupDetail: { spots_L: 0.0005, spots_R: 0.0005 } },
    // underside and body (black), pronotum, head
    S('body', 'ellipsoid', 'abdomen', { center: [0, 0.0088, -0.007], radii: [0.0108, 0.0055, 0.0138], color: blk, material: 'gloss', blend: 0.0015 }),
    S('pronotum', 'ellipsoid', 'thorax', { center: [0, 0.011, 0.0065], radii: [0.0098, 0.0062, 0.0052], color: blk, material: 'gloss', blend: 0.0015 }),
    paint('pronotum_side.L', 'sphere', 'thorax', wht, { center: [0.0082, 0.0122, 0.0084], radius: 0.0021, blend: 0.0003, mirror: true }),
    S('head', 'ellipsoid', 'head', { center: [0, 0.0088, 0.0118], radii: [0.0055, 0.0042, 0.0042], color: blk, material: 'gloss', blend: 0.0012 }),
    paint('cheek.L', 'sphere', 'head', wht, { center: [0.0037, 0.0094, 0.0146], radius: 0.0009, blend: 0.0002, mirror: true }),
    S('eye.L', 'sphere', 'head', { center: [0.0028, 0.0108, 0.0148], radius: 0.0016, color: wht, material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    S('pupil.L', 'sphere', 'head', { center: [0.0031, 0.011, 0.0161], radius: 0.0008, color: '#050505', material: 'gloss', group: 'eyes', blend: 0.0004, mirror: true }),
    ...[1, 2].map((k) => S(`antenna_${k}.L`, 'capsule', `antenna_${k}.L`, { from: `antenna_${k}.L.head`, to: `antenna_${k}.L.tail`, radius: [0.00045, k === 2 ? 0.0007 : 0.00045], color: blk, material: 'matte', group: 'eyes', blend: 0.0002, mirror: true })),
  ];
  // legs: thin black capsules on the template leg bones
  for (let i = 1; i <= 3; i++) for (let k = 1; k <= 3; k++) {
    const b = `leg${i}_${k}.L`, rr = [0.0011, 0.0009, 0.0007][k - 1];
    ops.push(S(b, 'capsule', b, { from: `${b}.head`, to: k === 3 ? { at: `${b}.tail`, offset: [0, rr * 0.9, 0] } : `${b}.tail`, radius: [rr, rr * 0.85], color: blk, material: 'matte', group: 'legs', blend: 0.0004, mirror: true }));
  }
  // wing cases: a hollow half-dome each (shell of the dome ellipsoid, cut to its own side), red with black spots
  const CL = { bone: 'case.L', rigid: true };
  ops.push(
    S('case.L', 'ellipsoid', 'case.L', { ...CL, center: dome.c, radii: dome.r, color: red, material: 'gloss', blend: 0.001, mirror: true }),
    S('case_hollow.L', 'ellipsoid', 'case.L', { ...CL, mode: 'subtract', center: dome.c, radii: dome.r.map((v) => r3(v - 0.0011)), blend: 0.0003, mirror: true }),
    S('case_cut.L', 'box', 'case.L', { ...CL, mode: 'intersect', center: [0.0103, 0.0175, -0.006], size: [0.02, 0.02, 0.04], blend: 0.0006, mirror: true }),
  );
  for (const [i, d, r] of [[0, [0.35, 0.8, 0.55], 0.0026], [1, [0.75, 0.45, 0.05], 0.0027], [2, [0.45, 0.75, -0.5], 0.0025], [3, [0.8, 0.3, -0.6], 0.0019], [4, [0.25, 0.6, -0.9], 0.0018]])
    for (const sd of ['L', 'R']) { // crisp spots: low black caps in their own part on each case (paint came out blotchy)
      const q = onEllipsoid(dome.c, dome.r, d), n = norm([(q[0] - dome.c[0]) / dome.r[0] ** 2, (q[1] - dome.c[1]) / dome.r[1] ** 2, (q[2] - dome.c[2]) / dome.r[2] ** 2]), R = r * 1.75, c = add(q, n, -R * 0.83);
      ops.push(S(`spot${i}.${sd}`, 'sphere', `case.${sd}`, { center: P(sd === 'L' ? c : [-c[0], c[1], c[2]]), radius: r3(R), color: blk, material: 'gloss', rigid: true, group: `spots_${sd}`, blend: 0.0002 }));
    }
  // folded hind wings under the cases (clear, glossy)
  ops.push(plate('wing.L', 'wing_1.L', [0.0042, 0.0151, -0.0068], 0.0036, 0.0098, -8, 0.00025, { color: '#e6eef2', material: 'gloss', opacity: 0.55 }, { mirror: true }));
  ops.push(
    { op: 'procedural_clip', kind: 'scuttle', name: 'walk', speed: 0.8 },
    // fly: the cases lift, the wings swing out from under them and beat, the bug lifts off and hovers
    { op: 'add_clip', name: 'fly', duration: 1.2, fps: 60, interp: 'smooth', keys: {
      'case.L': [[0, 0], [0.25, 60], [1.2, 60]], 'case.R': [[0, 0], [0.25, 60], [1.2, 60]],
      'wing_1.L': [[0, [0, 0, 0]], [0.3, [0, -75, 0]], ...Array.from({ length: 9 }, (_, k) => [0.4 + k * 0.1, [0, -75, k % 2 ? -25 : 35]])],
      'wing_1.R': [[0, [0, 0, 0]], [0.3, [0, 75, 0]], ...Array.from({ length: 9 }, (_, k) => [0.4 + k * 0.1, [0, 75, k % 2 ? 25 : -35]])] },
      moves: { thorax: [[0, [0, 0, 0]], [0.35, [0, 0, 0]], [0.8, [0, 0.012, 0]], [1.2, [0, 0.014, 0]]] }, loop: false },
  );
  base({ type: 'ladybug', aliases: ['ladybird', 'lady_beetle', 'ladybird_beetle'], height: 0.021,
    description: 'a ladybug (0.03 m long, 0.021 m tall: about 4x life size so it is workable): a red domed back of two hollow wing cases case.L/.R (hinge z, 0..75 deg, they lift open) with black spots, black head with white cheeks and eyes, black pronotum with white sides, short antennae antenna_1..2.L/.R, six black legs on the insect-template leg bones, clear hind wings folded under the cases on wing_1.L/.R; clips walk (scuttle) and fly (cases open, wings swing out and beat, it lifts off: one-shot)',
    next: "make it act: gestures hatch {bone:'case.L'} (a wing case pops open), look_around, nod, hover, e.g. {op:'gesture', kind:'look_around', into:'walk'}. render clip 'fly' at t 1 to see it flying.",
    ops,
    gestures: G({ kind: 'hatch', bone: 'case.L' }, 'look_around>walk', 'nod', 'hover') });
}

// ---------- swimmer helpers ----------
// a body loft along z: secs = [[z, halfWidth, halfHeight], ...] from tail to nose (front = up, so rz is the height)
const bodyLoft = (id, Yc, secs, bones, look, extra = {}) => {
  const z0 = secs[0][0], z1 = secs[secs.length - 1][0];
  return S(id, 'loft', undefined, { from: [0, Yc, z0], to: [0, Yc, z1], front: [0, 1, 0], sections: secs.map(([z, rx, ry, oy]) => P([(z - z0) / (z1 - z0), rx, ry, 2, 0, oy || 0])), bones, ...look, ...extra });
};
// linear section lookup (half width, half height) at z
const secAt = (secs, z) => { for (let i = 1; i < secs.length; i++) { const [za, wa, ha] = secs[i - 1], [zb, wb, hb] = secs[i]; if (z <= zb) { const u = (z - za) / (zb - za); return [wa + (wb - wa) * u, ha + (hb - ha) * u]; } } return secs[secs.length - 1].slice(1, 3); };
// half width of the body at height dy above the axis, at z
const widthAt = (secs, z, dy) => { const [w, h] = secAt(secs, z); return w * Math.sqrt(Math.max(0, 1 - (dy / h) ** 2)); };
// a travelling wave of rotations about one axis (0 x pitch, 1 y yaw, 2 z roll) over bones, for a looping clip
const wave = (bones, amps, axis, dur, lag, n = 8, phase = 0) => Object.fromEntries(bones.map((b, i) => [b, Array.from({ length: n + 1 }, (_, k) => { const v = [0, 0, 0]; v[axis] = r3(amps[i] * Math.sin((2 * Math.PI * k) / n - i * lag + phase)); return [r3((k / n) * dur), v]; })]));
const fishBones = (Yc, zs, headTip, extra = []) => [
  ...zs.slice(0, -1).map((z, i) => B(`spine_${i + 1}`, i ? `spine_${i}` : null, [0, Yc, z], [0, Yc, zs[i + 1]])),
  B('head', 'spine_1', [0, Yc, zs[0]], [0, Yc, headTip]),
  ...extra,
];

// =====================================================================================================
// SHARK (3 m long, swimming with its belly about 0.25 m up): a slate-grey torpedo with a white belly, pointed snout,
// a toothy grin (lower jaw on bone jaw), gill slits, a tall dorsal fin, swept pectorals, a crescent tail with a big
// upper lobe; fish-template bone names (spine_1..5, head, jaw, tailfin, fin_dorsal, fin_pectoral.L/.R)
{
  const Yc = 0.62, grey = '#667788', belly = '#eef0ee', dark = '#2a2f36', tooth = '#fbfbf4';
  const secs = [[-1.16, 0.045, 0.06], [-0.8, 0.12, 0.15], [-0.4, 0.2, 0.24], [0.15, 0.25, 0.3], [0.7, 0.24, 0.27], [1.15, 0.165, 0.17, 0.01], [1.38, 0.08, 0.085, 0.02], [1.5, 0.02, 0.03, 0.025]];
  const zs = [0.75, 0.38, 0.0, -0.38, -0.76, -1.12];
  const yM = -0.1; // mouth height below the axis
  const ops = [
    ...fishBones(Yc, zs, 1.5, [
      B('jaw', 'head', [0, Yc - 0.16, 0.92], [0, Yc - 0.165, 1.26]),
      B('tailfin', 'spine_5', [0, Yc, -1.12], [0, Yc + 0.1, -1.5]),
      B('fin_pectoral.L', 'spine_1', [0.17, Yc - 0.13, 0.62], [0.6, Yc - 0.36, 0.34], { mirror: true }),
      B('fin_dorsal', 'spine_2', [0, Yc + 0.27, 0.38], [0, Yc + 0.72, -0.1]),
    ]),
    { op: 'settings', ownership: 5, detail: 0.014, groupDetail: { eyes: 0.006 } },
    bodyLoft('body', Yc, secs, ['spine_1', 'spine_2', 'spine_3', 'spine_4', 'spine_5', 'head'], { color: grey, material: 'skin', blend: 0.04 }),
    S('chin', 'ellipsoid', 'jaw', { center: [0, Yc - 0.165, 1.08], radii: [0.13, 0.05, 0.2], color: belly, material: 'skin', blend: 0.05 }),
    paint('belly', 'ellipsoid', 'spine_2', belly, { center: [0, Yc - 0.27, 0.1], radii: [0.3, 0.17, 1.35], blend: 0.03 }),
    // the mouth: a slot carved under the snout (slightly open at rest), dark inside
    S('mouth', 'ellipsoid', 'head', { mode: 'subtract', center: [0, Yc + yM - 0.022, 1.08], radii: [0.32, 0.024, 0.24], blend: 0.01 }),
    paint('mouth_in', 'ellipsoid', 'head', dark, { center: [0, Yc + yM - 0.022, 1.06], radii: [0.34, 0.045, 0.27], blend: 0.006 }),
    ...[0, 1, 2, 3, 4].map((i) => { const z = 0.93 - i * 0.055; return paint(`gill${i}.L`, 'ellipsoid', 'spine_1', dark, { center: [widthAt(secs, z, -0.02), Yc - 0.02, z].map(r3), radii: [0.03, 0.085 - i * 0.005, 0.007], rotation: [0, 0, -8], blend: 0.004, mirror: true }); }),
    S('eye.L', 'sphere', 'head', { center: [r3(widthAt(secs, 1.2, 0.04) - 0.004), Yc + 0.04, 1.2], radius: 0.026, color: '#0b0c0e', material: 'gloss', group: 'eyes', blend: 0.003, mirror: true }),
    // fins: thin rounded plates
    solid('dorsal', 'hull', 'fin_dorsal', { points: [[0, Yc + 0.2, 0.48], [0, Yc + 0.2, -0.08], [0, Yc + 0.73, -0.13], [0, Yc + 0.6, 0.1]], radius: 0.022, segments: 6, color: grey, material: 'skin' }),
    solid('dorsal2', 'hull', 'spine_4', { points: [[0, Yc + 0.1, -0.68], [0, Yc + 0.08, -0.84], [0, Yc + 0.2, -0.86]], radius: 0.012, segments: 6, color: grey, material: 'skin' }),
    solid('anal', 'hull', 'spine_4', { points: [[0, Yc - 0.1, -0.72], [0, Yc - 0.07, -0.88], [0, Yc - 0.19, -0.88]], radius: 0.012, segments: 6, color: grey, material: 'skin' }),
    solid('pectoral.L', 'hull', 'fin_pectoral.L', { points: [[0.15, Yc - 0.12, 0.72], [0.15, Yc - 0.16, 0.46], [0.62, Yc - 0.38, 0.3], [0.5, Yc - 0.31, 0.42]], radius: 0.018, segments: 6, color: grey, material: 'skin', mirror: true }),
    solid('pelvic.L', 'hull', 'spine_3', { points: [[0.08, Yc - 0.2, -0.2], [0.07, Yc - 0.18, -0.36], [0.2, Yc - 0.27, -0.4]], radius: 0.012, segments: 6, color: grey, material: 'skin', mirror: true }),
    solid('tail_upper', 'hull', 'tailfin', { points: [[0, Yc + 0.02, -1.06], [0, Yc - 0.04, -1.2], [0, Yc + 0.66, -1.52], [0, Yc + 0.6, -1.42]], radius: 0.018, segments: 6, color: grey, material: 'skin' }),
    solid('tail_lower', 'hull', 'tailfin', { points: [[0, Yc - 0.01, -1.1], [0, Yc + 0.06, -1.24], [0, Yc - 0.36, -1.36]], radius: 0.016, segments: 6, color: grey, material: 'skin' }),
  ];
  // teeth: white cones round the U of the mouth, upper row on the head hanging down, lower row on the jaw pointing up
  const tz = [1.0, 1.06, 1.12, 1.18, 1.235, 1.28];
  for (const [row, b, y0, y1] of [['up', 'head', yM + 0.01, yM - 0.036], ['lo', 'jaw', yM - 0.056, yM - 0.012]]) {
    tz.forEach((z, i) => {
      const x = widthAt(secs, z, y0) - 0.016;
      for (const sx of i === tz.length - 1 ? [0.4] : [1, -1]) {
        const xx = r3(sx * x * (i === tz.length - 1 ? 0 : 1));
        ops.push(solid(`tooth_${row}${i}${sx > 0 ? 'L' : 'R'}`, 'cone', b, { from: [xx, Yc + y0, z], to: [xx, Yc + y1, z + 0.004], radius: 0.017, tipRadius: 0.001, segments: 6, color: tooth, material: 'bone' }));
      }
    });
  }
  ops.push(
    { op: 'procedural_clip', kind: 'swim', speed: 0.8 },
    // bite: the head rears, the jaw drops wide, then SNAPS shut with a lunge and a shake
    { op: 'add_clip', name: 'bite', duration: 1.1, loop: false, interp: 'smooth', fps: 60, keys: {
      jaw: [[0, [0, 0, 0]], [0.3, [32, 0, 0]], [0.45, [34, 0, 0]], [0.55, [-2, 0, 0]], [0.62, [3, 0, 0]], [1.1, [0, 0, 0]]],
      head: [[0, [0, 0, 0]], [0.3, [-10, 0, 0]], [0.55, [4, 0, 0]], [0.7, [0, 6, 0]], [0.82, [0, -6, 0]], [1.1, [0, 0, 0]]],
      spine_2: [[0, [0, 0, 0]], [0.3, [-3, 0, 0]], [0.55, [2, 0, 0]], [0.7, [0, -4, 0]], [0.82, [0, 4, 0]], [1.1, [0, 0, 0]]],
      tailfin: [[0, [0, 0, 0]], [0.45, [0, 18, 0]], [0.6, [0, -22, 0]], [1.1, [0, 0, 0]]] },
      moves: { spine_1: [[0, [0, 0, 0]], [0.3, [0, 0, -0.08]], [0.55, [0, 0, 0.22]], [1.1, [0, 0, 0]]] } },
  );
  base({ type: 'shark', aliases: ['great_white', 'great_white_shark', 'reef_shark', 'mako'], height: 1.37,
    description: 'a shark (3 m long, 1.1 m from belly to fin tip; it swims with its belly about 0.25 m above y = 0): slate-grey torpedo with a white belly, pointed snout, a toothy grin (lower teeth on bone jaw), gill slits, a tall dorsal fin on fin_dorsal, swept pectorals on fin_pectoral.L/.R, a crescent tail on tailfin; fish-template bones spine_1..5 + head; clips swim (loop) and bite (jaw gapes and snaps shut with a lunge, one-shot)',
    next: "make it act: gestures gulp (jaw opens, snaps, a lump goes down), bubbles (from the mouth), splash {at:'tailfin.tail'}, look_around, nod, e.g. {op:'gesture', kind:'bubbles', into:'swim'}. render clip 'bite' at t 0.4 to see the teeth.",
    ops,
    gestures: G('gulp', 'bubbles>swim', 'look_around', 'nod', { kind: 'splash', at: 'tailfin.tail' }) });
}

// =====================================================================================================
// WHALE (15 m long, life size; it swims with its belly about 0.4 m up): a huge dark blue whale with a big rounded
// head, a pale grooved throat, a long mouth line (lower jaw on bone jaw), small eyes, long humpback flippers, a small
// dorsal fin, broad horizontal flukes; bone spout on top of the head is the blowhole (fountain / steam find it)
{
  const Yc = 2.35, blue = '#3e5874', pale = '#c9d5df', groove = '#8197aa', dark = '#1d2733';
  const secs = [[-5.9, 0.3, 0.4], [-4.2, 0.85, 0.95], [-1.5, 1.6, 1.7], [1.5, 1.95, 1.95], [4.3, 1.85, 1.8], [6.4, 1.35, 1.3, 0.05], [7.3, 0.6, 0.6, 0.05], [7.5, 0.15, 0.2, 0]];
  const zs = [3.9, 1.6, -0.7, -3.0, -5.6];
  const ops = [
    ...fishBones(Yc, zs, 7.5, [
      B('jaw', 'head', [0, Yc - 0.95, 3.9], [0, Yc - 0.95, 7.2]),
      B('spout', 'head', [0, Yc + 1.7, 4.6], [0, Yc + 2.15, 4.65]),
      B('tailfin', 'spine_4', [0, Yc, -5.6], [0, Yc, -7.0]),
      B('fin_pectoral.L', 'spine_1', [1.7, Yc - 0.85, 3.1], [3.9, Yc - 1.9, 1.5], { mirror: true }),
      B('fin_dorsal', 'spine_3', [0, Yc + 1.3, -1.9], [0, Yc + 1.9, -2.9]),
    ]),
    { op: 'settings', ownership: 9 },
    { op: 'settings', detail: 0.07, groupDetail: { eyes: 0.025 } },
    bodyLoft('body', Yc, secs, ['spine_1', 'spine_2', 'spine_3', 'spine_4', 'head'], { color: blue, material: 'skin', blend: 0.3 }),
    S('chin', 'ellipsoid', 'jaw', { center: [0, Yc - 1.05, 5.0], radii: [1.55, 0.8, 2.4], color: pale, material: 'skin', blend: 0.4 }),
    paint('throat', 'ellipsoid', 'jaw', pale, { center: [0, Yc - 1.6, 3.8], radii: [1.75, 0.75, 3.6], blend: 0.15 }),
    ...[-1.05, -0.7, -0.35, 0, 0.35, 0.7, 1.05].map((x, i) => paint(`groove${i}`, 'ellipsoid', 'jaw', groove, { center: [x, Yc - 1.9, 4.2], radii: [0.045, 0.5, 2.6], blend: 0.03 })),
    // the mouth line: a thin slab round the head, tipped so it rises toward the snout
    paint('mouth', 'ellipsoid', 'head', dark, { center: [0, Yc - 0.55, 5.0], radii: [2.6, 0.075, 2.75], rotation: [-7, 0, 0], blend: 0.03 }),
    S('eye.L', 'sphere', 'head', { center: [r3(widthAt(secs, 3.9, -0.3) - 0.06), Yc - 0.3, 3.9], radius: 0.17, color: '#0b0c0e', material: 'gloss', group: 'eyes', blend: 0.02, mirror: true }),
    S('glint.L', 'sphere', 'head', { center: [r3(widthAt(secs, 3.9, -0.3) + 0.06), Yc - 0.24, 3.98], radius: 0.05, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.01, mirror: true }),
    paint('blowhole.L', 'ellipsoid', 'spout', dark, { center: [0.12, Yc + 1.73, 4.62], radii: [0.07, 0.1, 0.22], blend: 0.02, mirror: true }),
    // fins and flukes: rounded plates
    solid('flipper.L', 'hull', 'fin_pectoral.L', { points: [[1.6, Yc - 0.8, 3.4], [1.55, Yc - 0.95, 2.7], [4.0, Yc - 2.0, 1.45], [3.7, Yc - 1.8, 1.9]], radius: 0.13, segments: 8, color: blue, material: 'skin', mirror: true }),
    solid('dorsal', 'hull', 'fin_dorsal', { points: [[0, Yc + 1.25, -1.6], [0, Yc + 1.2, -2.9], [0, Yc + 1.85, -2.95]], radius: 0.09, segments: 6, color: blue, material: 'skin' }),
    solid('fluke.L', 'hull', 'tailfin', { points: [[0, Yc, -5.5], [0.5, Yc, -5.65], [2.7, Yc, -6.85], [2.5, Yc, -7.3], [0.9, Yc, -6.9], [0, Yc, -6.6]], radius: 0.14, segments: 8, color: blue, material: 'skin', mirror: true }),
    // swim: a slow up-and-down wave, growing toward the flukes; the flippers roll a little
    { op: 'add_clip', name: 'swim', duration: 4, interp: 'smooth', keys: {
      ...wave(['head', 'spine_1', 'spine_2', 'spine_3', 'spine_4', 'tailfin'], [-2, 2, 4, 7, 10, 16], 0, 4, 0.6),
      ...wave(['fin_pectoral.L', 'fin_pectoral.R'], [8, -8], 2, 4, 0, 4, 1) } },
  ];
  base({ type: 'whale', aliases: ['blue_whale', 'humpback', 'humpback_whale', 'grey_whale'], height: 4.4,
    description: 'a whale (15 m long, life size; 4 m deep; it swims with its belly about 0.4 m above y = 0): huge dark blue body with a big rounded head, a pale grooved throat on the lower jaw (bone jaw), a long mouth line, small eyes, long flippers on fin_pectoral.L/.R, a small dorsal fin, broad horizontal flukes on tailfin; bone spout on top of the head is the blowhole (fountain and steam find it); fish-template bones spine_1..4 + head; clip swim (slow up-and-down, loops)',
    next: "make it act: gestures fountain {floor:3.65, ripples:false} (the blow: a water spout from the blowhole, falling back on its back), steam {from:'spout.tail', dir:[0,1,0]} (a misty blow), bubbles, nod, gulp, e.g. {op:'gesture', kind:'fountain', into:'swim', floor:3.65, ripples:false}. render clip 'swim' to see it.",
    ops,
    gestures: G({ kind: 'fountain', into: 'swim', floor: 3.65, ripples: false }, { kind: 'fountain', name: 'spout', floor: 3.65, ripples: false }, { kind: 'steam', from: 'spout.tail', dir: [0, 1, 0] }, 'bubbles', 'nod', 'gulp') });
}

// =====================================================================================================
// DOLPHIN (2.5 m long, swimming with its belly about 0.25 m up): a grey dolphin with a pale belly, a round melon
// forehead, a beak with a smiling mouth (lower beak on bone jaw), a hooked dorsal fin, small flippers and horizontal
// flukes; fish-template bone names
{
  const Yc = 0.52, grey = '#71879a', belly = '#e4e9ee', dark = '#243038';
  const secs = [[-0.98, 0.04, 0.055], [-0.65, 0.12, 0.15], [-0.2, 0.22, 0.25], [0.3, 0.24, 0.26], [0.7, 0.19, 0.2], [0.92, 0.1, 0.12, -0.02]];
  const zs = [0.62, 0.3, -0.05, -0.4, -0.95];
  const ops = [
    ...fishBones(Yc, zs, 1.24, [
      B('jaw', 'head', [0, Yc - 0.085, 0.8], [0, Yc - 0.085, 1.25]),
      B('tailfin', 'spine_4', [0, Yc, -0.95], [0, Yc, -1.25]),
      B('fin_pectoral.L', 'spine_1', [0.17, Yc - 0.12, 0.45], [0.34, Yc - 0.26, 0.28], { mirror: true }),
      B('fin_dorsal', 'spine_2', [0, Yc + 0.24, 0.02], [0, Yc + 0.52, -0.26]),
    ]),
    { op: 'settings', ownership: 5 },
    { op: 'settings', detail: 0.014, groupDetail: { eyes: 0.003 } },
    bodyLoft('body', Yc, secs, ['spine_1', 'spine_2', 'spine_3', 'spine_4', 'head'], { color: grey, material: 'gloss', blend: 0.05 }),
    S('melon', 'ellipsoid', 'head', { center: [0, Yc + 0.03, 0.76], radii: [0.155, 0.16, 0.19], color: grey, material: 'gloss', blend: 0.07 }),
    S('beak', 'capsule', 'head', { from: [0, Yc - 0.045, 0.88], to: [0, Yc - 0.055, 1.19], radius: [0.07, 0.04], color: grey, material: 'gloss', blend: 0.05 }),
    S('lower_beak', 'capsule', 'jaw', { from: [0, Yc - 0.1, 0.82], to: [0, Yc - 0.088, 1.22], radius: [0.085, 0.038], color: belly, material: 'gloss', blend: 0.04 }),
    paint('belly', 'ellipsoid', 'spine_2', belly, { center: [0, Yc - 0.22, 0.15], radii: [0.26, 0.15, 0.95], blend: 0.03 }),
    paint('mouth', 'ellipsoid', 'head', dark, { center: [0, Yc - 0.075, 0.98], radii: [0.16, 0.009, 0.3], rotation: [9, 0, 0], blend: 0.004 }),
    S('eye.L', 'sphere', 'head', { center: [r3(widthAt(secs, 0.7, -0.02) - 0.008), Yc - 0.02, 0.72], radius: 0.026, color: '#0b0c0e', material: 'gloss', group: 'eyes', blend: 0.003, mirror: true }),
    S('glint.L', 'sphere', 'head', { center: [r3(widthAt(secs, 0.7, -0.02) + 0.012), Yc - 0.008, 0.733], radius: 0.007, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.002, mirror: true }),
    paint('blowhole', 'ellipsoid', 'head', dark, { center: [0, Yc + 0.25, 0.58], radii: [0.035, 0.03, 0.015], blend: 0.004 }),
    solid('flipper.L', 'hull', 'fin_pectoral.L', { points: [[0.16, Yc - 0.1, 0.52], [0.16, Yc - 0.13, 0.4], [0.37, Yc - 0.28, 0.24], [0.33, Yc - 0.24, 0.32]], radius: 0.016, segments: 6, color: grey, material: 'gloss', mirror: true }),
    solid('fluke.L', 'hull', 'tailfin', { points: [[0, Yc, -0.9], [0.08, Yc, -0.93], [0.4, Yc, -1.15], [0.36, Yc, -1.24], [0.12, Yc, -1.16], [0, Yc, -1.1]], radius: 0.018, segments: 6, color: grey, material: 'gloss', mirror: true }),
  ];
  // the hooked dorsal fin: flattened balls along a curve that sweeps up and back, blended into the back
  for (let i = 0; i <= 14; i++) {
    const s = i / 14, b0 = [0.06, 0.2], c1 = [0.0, 0.47], b2 = [-0.3, 0.52]; // [z, y] bezier
    const z = (1 - s) ** 2 * b0[0] + 2 * (1 - s) * s * c1[0] + s * s * b2[0], y = (1 - s) ** 2 * b0[1] + 2 * (1 - s) * s * c1[1] + s * s * b2[1];
    ops.push(S(`dorsal${i}`, 'ellipsoid', 'fin_dorsal', { center: P([0, Yc + y, z]), radii: P([0.032 - s * 0.018, 0.05 - s * 0.03, 0.17 - s * 0.15]), rotation: [r3(-s * 40), 0, 0], color: grey, material: 'gloss', blend: 0.03 }));
  }
  ops.push(
    { op: 'add_clip', name: 'swim', duration: 1.4, interp: 'smooth', keys: {
      ...wave(['head', 'spine_1', 'spine_2', 'spine_3', 'spine_4', 'tailfin'], [-3, 2, 5, 9, 13, 20], 0, 1.4, 0.6),
      ...wave(['fin_pectoral.L', 'fin_pectoral.R'], [10, -10], 2, 1.4, 0, 4, 1) } },
  );
  base({ type: 'dolphin', aliases: ['bottlenose', 'bottlenose_dolphin'], height: 1.1,
    description: 'a bottlenose dolphin (2.5 m long, 1.1 m to the fin tip; it swims with its belly about 0.25 m above y = 0): sleek grey body with a pale belly, a round melon forehead, a beak with a smiling mouth (lower beak on bone jaw), a blowhole, a hooked dorsal fin on fin_dorsal, flippers on fin_pectoral.L/.R and horizontal flukes on tailfin; fish-template bones spine_1..4 + head; clip swim (up-and-down kick, loops)',
    next: "make it act: gestures splash {at:'head.tail'}, bubbles (from the beak), spin {bone:'spine_1', axis:'z'} (a barrel roll), nod, gulp, e.g. {op:'gesture', kind:'bubbles', into:'swim'}. render clip 'swim' to see it.",
    ops,
    gestures: G({ kind: 'splash', at: 'head.tail' }, 'bubbles>swim', { kind: 'spin', bone: 'spine_1', axis: 'z', period: 2 }, 'nod', 'gulp') });
}

// =====================================================================================================
// SEAL (1.5 m long, lying on the ground): a plump grey harbour seal propped up on its front flippers, head raised:
// a sausage body, a round head with big dark eyes, a whiskered muzzle and black nose, front flippers on humanoid arm
// bones (upperArm/lowerArm/hand.L/.R, so clap finds them), rear flippers on the tail chain (tail_1..2)
{
  const grey = '#6c737b', pale = '#b9bec4', spot = '#41464d', dark = '#1a1b1e';
  const ops = [
    B('hips', null, [0, 0.2, -0.32], [0, 0.22, -0.05]),
    B('spine', 'hips', [0, 0.22, -0.05], [0, 0.25, 0.18]),
    B('chest', 'spine', [0, 0.25, 0.18], [0, 0.32, 0.36]),
    B('neck', 'chest', [0, 0.32, 0.36], [0, 0.44, 0.47]),
    B('head', 'neck', [0, 0.44, 0.47], [0, 0.47, 0.68]),
    B('jaw', 'head', [0, 0.42, 0.6], [0, 0.41, 0.7]),
    B('tail_1', 'hips', [0, 0.18, -0.34], [0, 0.11, -0.56]),
    B('tail_2', 'tail_1', [0, 0.11, -0.56], [0, 0.06, -0.72]),
    B('upperArm.L', 'chest', [0.15, 0.24, 0.3], [0.21, 0.13, 0.35], { mirror: true }),
    B('lowerArm.L', 'upperArm.L', [0.21, 0.13, 0.35], [0.24, 0.05, 0.41], { mirror: true }),
    B('hand.L', 'lowerArm.L', [0.24, 0.05, 0.41], [0.29, 0.02, 0.55], { mirror: true }),
    { op: 'settings', ownership: 5, groupDetail: { eyes: 0.0018 } },
    S('belly', 'ellipsoid', 'spine', { center: [0, 0.192, -0.02], radii: [0.23, 0.19, 0.42], color: grey, material: 'gloss', blend: 0.08 }),
    S('chest', 'ellipsoid', 'chest', { center: [0, 0.255, 0.27], radii: [0.2, 0.2, 0.2], color: grey, material: 'gloss', blend: 0.08 }),
    S('rump', 'ellipsoid', 'hips', { center: [0, 0.155, -0.33], radii: [0.17, 0.15, 0.2], color: grey, material: 'gloss', blend: 0.08 }),
    S('tail_1', 'capsule', 'tail_1', { from: [0, 0.15, -0.38], to: [0, 0.1, -0.58], radius: [0.12, 0.07], color: grey, material: 'gloss', blend: 0.06 }),
    S('neck', 'capsule', 'neck', { from: [0, 0.33, 0.37], to: [0, 0.43, 0.48], radius: [0.15, 0.13], color: grey, material: 'gloss', blend: 0.06 }),
    S('head', 'sphere', 'head', { center: [0, 0.465, 0.54], radius: 0.13, color: grey, material: 'gloss', blend: 0.05 }),
    S('muzzle', 'ellipsoid', 'head', { center: [0, 0.432, 0.655], radii: [0.085, 0.06, 0.065], color: pale, material: 'gloss', blend: 0.03 }),
    S('chin', 'ellipsoid', 'jaw', { center: [0, 0.395, 0.635], radii: [0.055, 0.035, 0.05], color: pale, material: 'gloss', blend: 0.02 }),
    paint('belly_pale', 'ellipsoid', 'spine', pale, { center: [0, 0.05, 0.05], radii: [0.2, 0.12, 0.55], blend: 0.05 }),
    paint('throat', 'ellipsoid', 'neck', pale, { center: [0, 0.32, 0.5], radii: [0.12, 0.13, 0.08], blend: 0.05 }),
    ...[[0.12, 0.36, 0.1, 0.03], [-0.14, 0.33, 0.0, 0.025], [0.05, 0.38, -0.12, 0.028], [-0.08, 0.37, 0.22, 0.022], [0.16, 0.3, -0.22, 0.024], [-0.15, 0.27, -0.3, 0.022], [0.02, 0.37, 0.2, 0.018], [0.11, 0.42, 0.33, 0.016]].map(([x, y, z, r], i) =>
      paint(`spot${i}`, 'sphere', i > 5 ? 'chest' : 'spine', spot, { center: [x, y, z], radius: r, blend: 0.006 })),
    paint('nose', 'ellipsoid', 'head', dark, { center: [0, 0.462, 0.715], radii: [0.03, 0.018, 0.012], blend: 0.004 }),
    paint('mouth', 'ellipsoid', 'head', '#3a3c40', { center: [0, 0.408, 0.68], radii: [0.045, 0.004, 0.03], blend: 0.003 }),
    S('eye.L', 'sphere', 'head', { center: [0.072, 0.495, 0.635], radius: 0.034, color: '#08090b', material: 'gloss', group: 'eyes', blend: 0.004, mirror: true }),
    S('glint.L', 'sphere', 'head', { center: [0.088, 0.51, 0.661], radius: 0.009, color: '#ffffff', material: 'gloss', group: 'eyes', blend: 0.002, mirror: true }),
    // front flippers: a short arm in the body and a flat paddle on the ground
    S('upperArm.L', 'capsule', 'upperArm.L', { from: [0.15, 0.24, 0.3], to: [0.21, 0.13, 0.35], radius: [0.07, 0.055], color: grey, material: 'gloss', blend: 0.04, mirror: true }),
    S('lowerArm.L', 'capsule', 'lowerArm.L', { from: [0.21, 0.13, 0.35], to: [0.24, 0.055, 0.41], radius: [0.05, 0.04], color: grey, material: 'gloss', blend: 0.03, mirror: true }),
    S('hand.L', 'ellipsoid', 'hand.L', { center: [0.268, 0.025, 0.49], radii: [0.055, 0.02, 0.1], rotation: [0, 22, 0], color: spot, material: 'gloss', blend: 0.03, mirror: true }),
    // rear flippers: two splayed paddles at the tail
    S('rear_flipper.L', 'ellipsoid', 'tail_2', { center: [0.07, 0.05, -0.75], radii: [0.06, 0.022, 0.13], rotation: [0, -25, 0], color: spot, material: 'gloss', blend: 0.03, mirror: true }),
  ];
  // whiskers: thin pale rods fanning out from the muzzle (solids on the head)
  for (let i = 0; i < 4; i++) {
    const y = 0.445 - i * 0.012, a = (-12 + i * 9) * (Math.PI / 180);
    ops.push(solid(`whisker${i}.L`, 'cylinder', 'head', { from: [0.06, y, 0.69], to: P([0.06 + 0.13 * Math.cos(a), y + 0.13 * Math.sin(a), 0.69 + 0.04 - i * 0.012]), radius: 0.0025, segments: 5, color: '#efeee8', material: 'matte', mirror: true }));
  }
  ops.push(
    { op: 'add_clip', name: 'idle', duration: 3.2, interp: 'smooth', keys: {
      head: [[0, [0, 0, 0]], [0.8, [-8, 12, 4]], [1.6, [0, 0, 0]], [2.4, [-6, -12, -4]], [3.2, [0, 0, 0]]],
      neck: [[0, [0, 0, 0]], [0.8, [-4, 5, 0]], [1.6, [0, 0, 0]], [2.4, [-3, -5, 0]], [3.2, [0, 0, 0]]],
      tail_1: [[0, [0, 0, 0]], [1.6, [-6, 0, 0]], [3.2, [0, 0, 0]]], tail_2: [[0, [0, 0, 0]], [1.6, [-10, 0, 0]], [3.2, [0, 0, 0]]] } },
    // flop: the galumph on land: the chest heaves up on the flippers, the hips hump up and push, the head bobs
    { op: 'add_clip', name: 'flop', duration: 1.2, interp: 'smooth', keys: {
      chest: [[0, [0, 0, 0]], [0.3, [-10, 0, 0]], [0.6, [6, 0, 0]], [0.9, [2, 0, 0]], [1.2, [0, 0, 0]]],
      spine: [[0, [0, 0, 0]], [0.3, [4, 0, 0]], [0.6, [-8, 0, 0]], [0.9, [-4, 0, 0]], [1.2, [0, 0, 0]]],
      head: [[0, [0, 0, 0]], [0.3, [8, 0, 0]], [0.6, [-6, 0, 0]], [1.2, [0, 0, 0]]],
      tail_1: [[0, [0, 0, 0]], [0.6, [-14, 0, 0]], [0.9, [6, 0, 0]], [1.2, [0, 0, 0]]], tail_2: [[0, [0, 0, 0]], [0.7, [-16, 0, 0]], [1.0, [8, 0, 0]], [1.2, [0, 0, 0]]],
      'upperArm.L': [[0, [0, 0, 0]], [0.3, [-25, 0, 0]], [0.6, [15, 0, 0]], [1.2, [0, 0, 0]]], 'upperArm.R': [[0, [0, 0, 0]], [0.3, [-25, 0, 0]], [0.6, [15, 0, 0]], [1.2, [0, 0, 0]]] },
      root: [[0, [0, 0, 0]], [0.3, [0, 0.05, 0.02]], [0.6, [0, 0.01, 0.06]], [1.2, [0, 0, 0]]] },
    // clap: it rears up and claps its front flippers together in front of its chest, three times, head bobbing
    { op: 'add_clip', name: 'clap', duration: 1.8, interp: 'smooth', keys: {
      chest: [[0, [0, 0, 0]], [0.3, [-14, 0, 0]], [1.4, [-14, 0, 0]], [1.8, [0, 0, 0]]],
      neck: [[0, [0, 0, 0]], [0.3, [-6, 0, 0]], [1.4, [-6, 0, 0]], [1.8, [0, 0, 0]]],
      head: [[0, [0, 0, 0]], [0.3, [-10, 0, 0]], [0.5, [6, 0, 0]], [0.65, [-8, 0, 0]], [0.8, [6, 0, 0]], [0.95, [-8, 0, 0]], [1.1, [6, 0, 0]], [1.8, [0, 0, 0]]],
      ...Object.fromEntries(['L', 'R'].map((sd) => { const k = sd === 'L' ? 1 : -1, open = [-55, 0, k * -10], shut = [-60, 0, k * -56];
        return [`upperArm.${sd}`, [[0, [0, 0, 0]], [0.3, open], [0.45, shut], [0.6, open], [0.75, shut], [0.9, open], [1.05, shut], [1.3, open], [1.8, [0, 0, 0]]]]; })) } },
  );
  base({ type: 'seal', aliases: ['harbor_seal', 'harbour_seal', 'grey_seal', 'seal_pup'], height: 0.6,
    description: 'a harbour seal (1.5 m long, 0.6 m tall to the top of its raised head; lying on the ground, y = 0): plump spotted grey sausage body with a pale belly, propped on its front flippers, round head with big dark eyes, a pale whiskered muzzle (whiskers are thin solids) and black nose, lower jaw on bone jaw; front flippers on upperArm/lowerArm/hand.L/.R, rear flippers on tail_1..2; root bone hips; clips idle (looks about), flop (the galumph on land) and clap (rears up and claps its front flippers)',
    next: "make it act: play clip 'clap' (flipper clapping); gestures nod, head_shake, look_around, tail_swish (the rear flippers), blink, e.g. {op:'gesture', kind:'nod', into:'clap'}. render to see it.",
    ops,
    gestures: G('nod>clap', 'head_shake', 'look_around', 'tail_swish', 'blink') });
}

await run();
