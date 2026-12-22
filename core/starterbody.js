// Starter bodies, version 2 (new_skeleton {flesh: true, body: 2}): the humanoid and quadruped built the way good rigs
// are, from lofted cross-sections with a face, hands / paws and ground-flat feet. Version 1 (creatures.js starterBody)
// stays as it was: saved docs and the ready bases edit its shapes by id, so they must keep building the same.
// The ids an AI already knows are kept (chest, belly, pelvis | rump, flesh:<bone>, head, muzzle, ear.*, eye.*).
const r5 = (x) => Math.round(x * 1e5) / 1e5;

const HEADS = { humanoid: 'head', quadruped: 'head' };

export function richBody(template, byName, p, H_) {
  return template === 'humanoid' ? human(byName, p, H_) : beast(byName, p, H_);
}

const at = (byName, bone, t) => { const b = byName.get(bone); return b.head.map((v, i) => r5(v + (b.tail[i] - v) * t)); };
const plus = (a, b) => a.map((v, i) => r5(v + b[i]));

// stations [pos, rx, rz, ox, oz] along one axis -> a loft over stations i0..i1. All the pieces of one silhouette are
// sampled from ONE curve through every station, so where neighbours overlap their surfaces coincide: no seam.
function span(stations, i0, i1, from = stations[i0][0], to = stations[i1][0]) {
  const a = from, z = to, N = stations.length;
  const tan = stations.map((q, i) => { const p = stations[Math.max(0, i - 1)], n = stations[Math.min(N - 1, i + 1)], d = n[0] - p[0] || 1; return q.map((_, k) => (n[k] - p[k]) / d); });
  const at = (x) => {
    let i = 0; while (i < N - 2 && x > stations[i + 1][0]) i++;
    const h = stations[i + 1][0] - stations[i][0], u = (x - stations[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return stations[i].map((v, k) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * tan[i][k] + (-2 * u3 + 3 * u2) * stations[i + 1][k] + (u3 - u2) * h * tan[i + 1][k]);
  };
  return { a, z, sections: (power) => Array.from({ length: 13 }, (_, j) => { const [, rx, rz, ox = 0, oz = 0] = at(a + (z - a) * (j / 12)); return [r5(j / 12), r5(rx), r5(rz), power, r5(ox), r5(oz)]; }) };
}

function human(byName, p, { shape, both, flatWing, cap }) {
  const s = p.height / 1.8, hs = p.headSize * s, sw = p.shoulderWidth;
  const skin = 'skin', shirt = '#5b6f8a', pants = '#3d3a52', hair = '#3a2a20';
  const yHip = byName.get('hips').head[1], T = byName.get('chest').tail[1] - yHip;
  // the face and hands are meshed finer than the body and keep their own triangles
  const settings = { groupDetail: { face: r5(0.0065 * s), eyes: r5(0.0028 * s), hair: r5(0.004 * s), ...(p.fingers ? {} : { hands: r5(0.0048 * s) }) }, groupTris: { face: 5000, hair: 2200, eyes: 800, ...(p.fingers ? { 'skin_hand.L': 5000, 'skin_hand.R': 5000 } : { hands: 3000 }) }, maxTris: p.fingers ? 29000 : 22000, paintEdges: true };
  const loft = (id, from, to, sections, o) => shape({ id, kind: 'loft', from, to, sections: sections.map((q) => q.map(r5)), ...o });

  // torso: one silhouette (hips, waist, ribcage, shoulders) cut into the three shapes
  const row = (f, rx, rz, oz = 0) => [yHip + f * T, rx * s, rz * s, 0, oz * s];
  const legX = byName.get('upperLeg.L').head[0], pw = Math.max(1, (legX / s + 0.064) / 0.168); // hips cover the leg joints
  const st = [row(-0.14, 0.092, 0.066), row(0.02, 0.168 * pw, 0.108, -0.006), row(0.2, 0.154 * pw, 0.098), row(0.4, 0.132, 0.09, 0.004), row(0.58, 0.146, 0.102, 0.008),
    row(0.76, 0.17 * sw, 0.114, 0.01), row(0.9, 0.176 * sw, 0.104, 0.004), row(1.0, 0.142 * sw, 0.084, -0.004), row(1.08, 0.06, 0.052, -0.004)];
  // (trousers and shirt overlap by little, under the belt)
  for (const [id, bone, f0, f1, color] of [['pelvis', 'hips', -0.14, 0.25, pants], ['belly', 'spine', 0.21, 0.76, shirt], ['chest', 'chest', 0.6, 1.08, shirt]]) {
    const c = span(st, 0, 8, yHip + f0 * T, yHip + f1 * T);
    loft(id, [0, r5(c.a), 0], [0, r5(c.z), 0], c.sections(2.4), { bone, color, material: 'cloth', blend: r5(0.004 * s) });
  }
  shape({ id: 'belt', kind: 'box', mode: 'paint', center: [0, r5(yHip + 0.23 * T), 0], size: [r5(0.5 * s * pw), r5(0.052 * s), r5(0.4 * s)], color: '#33241c', material: 'leather' });

  cap('neck', 0.047 * s, 0.045 * s, { color: skin, material: 'skin', blend: 0.009 * s, ext0: 0.2, ext1: 0.2 });
  for (const [sd, m] of [['L', 1], ['R', -1]]) {
    const b = (n) => `${n}.${sd}`, seg = (id, bone, t0, t1, sections, o) => loft(id, `${bone}@${t0}`, `${bone}@${t1}`, sections, { bone, blend: r5(0.022 * s), ...o });
    const k = (rows) => rows.map(([t, rx, rz, n = 2, ox = 0, oz = 0]) => [t, rx * s * 1.12, rz * s * 1.12, n, ox * s, oz * s]);
    shape({ id: `flesh:${b('shoulder')}`, kind: 'capsule', from: `${b('shoulder')}@0.35`, to: `${b('upperArm')}@0.08`, radius: [r5(0.056 * s), r5(0.056 * s)], color: shirt, material: 'cloth', bone: b('shoulder'), blend: r5(0.035 * s) });
    seg(`flesh:${b('upperArm')}`, b('upperArm'), 0, 1.02, k([[0, 0.052, 0.055], [0.35, 0.047, 0.05], [0.75, 0.039, 0.04], [1, 0.035, 0.035]]), { color: shirt, material: 'cloth' });
    seg(`flesh:${b('lowerArm')}`, b('lowerArm'), -0.02, 1.02, k([[0, 0.033, 0.034], [0.25, 0.036, 0.039], [0.7, 0.024, 0.031], [1, 0.0185, 0.027]]), { color: skin, material: 'skin', blend: r5(0.005 * s) });
    if (!p.fingers) { // a shaped hand on the one hand bone: palm, four fingers, thumb (fingers: true gives jointed ones)
      const hand = b('hand'), flesh = { bone: hand, color: skin, material: 'skin', group: 'hands' };
      seg(`flesh:${hand}`, hand, -0.08, 0.56, k([[0, 0.019, 0.027], [0.45, 0.018, 0.037], [1, 0.014, 0.039]]), { ...flesh, blend: r5(0.008 * s) });
      const finger = (id, t0, z0, t1, z1, r0, r1) => shape({ id, kind: 'capsule', from: { at: `${hand}@${t0}`, offset: [0, 0, r5(z0 * s)] }, to: { at: `${hand}@${t1}`, offset: [0, 0, r5(z1 * s)] }, radius: [r5(r0 * s), r5(r1 * s)], blend: r5(0.004 * s), ...flesh });
      [[0.027, 0.98], [0.009, 1.06], [-0.009, 1.0], [-0.027, 0.88]].forEach(([z, t], i) => finger(`finger${i + 1}.${sd}`, 0.45, z, t, z * 1.12, 0.0098, 0.0083));
      finger(`thumb.${sd}`, 0.08, 0.02, 0.6, 0.064, 0.013, 0.0092);
    }
    seg(`flesh:${b('upperLeg')}`, b('upperLeg'), -0.08, 1.02, k([[0, 0.058, 0.07], [0.22, 0.08, 0.088], [0.65, 0.061, 0.065], [1, 0.047, 0.051]]), { color: pants, material: 'cloth', blend: r5(0.02 * s) });
    seg(`flesh:${b('lowerLeg')}`, b('lowerLeg'), -0.02, 1.0, k([[0, 0.048, 0.052], [0.28, 0.049, 0.057, 2, 0, -0.007], [0.66, 0.038, 0.041], [1, 0.036, 0.038]]), { color: pants, material: 'cloth', blend: r5(0.012 * s) });
    // shoes, their soles flat on the floor: cross-sections sit on y = 0
    const ft = byName.get(b('foot')), x = ft.head[0], heel = ft.head[2] - 0.042 * s, toe = byName.get(b('toes'))?.tail[2] ?? ft.tail[2];
    const shoe = [[heel, 0.032, 0.034], [heel + 0.022 * s, 0.047, 0.05], [ft.head[2] + 0.03 * s, 0.05, 0.045], [ft.tail[2] - 0.02 * s, 0.052, 0.034], [ft.tail[2] + 0.025 * s, 0.05, 0.029], [toe + 0.014 * s, 0.03, 0.017]]
      .map(([z, rx, ry], i) => [z, rx * s, ry * s, 0, (ry + (i ? 0 : 0.008)) * s]); // (the heel's back edge is bevelled up: a heel strike lands on it)
    for (const [bone, i0, i1] of [[b('foot'), 0, 4], [b('toes'), 3, 5]]) {
      const c = span(shoe, i0, i1);
      loft(`flesh:${bone}`, [x, 0, r5(c.a)], [x, 0, r5(c.z)], c.sections(3), { bone, front: 'y', color: '#4b3224', material: 'leather', blend: r5(0.008 * s) });
    }

    // face halves
    const c = at(byName, 'head', 0.45), f = (dx, dy, dz) => plus(c, [dx * hs * m, dy * hs, dz * hs]);
    shape({ id: `ear.${sd}`, kind: 'ellipsoid', center: f(0.08, -0.008, -0.008), radii: [0.013 * hs, 0.028 * hs, 0.02 * hs], color: skin, material: 'skin', bone: 'head', group: 'face', blend: r5(0.006 * hs) });
    shape({ id: `eye.${sd}`, kind: 'sphere', center: f(0.031, 0.01, 0.0765), radius: 0.0135 * hs, color: '#f2eee8', material: 'gloss', bone: 'head', group: 'eyes' });
    shape({ id: `iris.${sd}`, kind: 'sphere', mode: 'paint', center: f(0.031, 0.01, 0.0905), radius: r5(0.0072 * hs), color: '#3b2718', group: 'eyes', blend: 0.0006 });
    shape({ id: `brow.${sd}`, kind: 'capsule', from: f(0.014, 0.036, 0.0905), to: f(0.045, 0.036, 0.079), radius: r5(0.0036 * hs), color: hair, material: 'hard', bone: 'head', group: 'hair', blend: 0.001 });
  }
  if (byName.has('wing_1.L')) ['wing_1.L', 'wing_2.L', 'wing_3.L'].forEach((nm, i) => flatWing(nm, [0.5, 0.44, 0.34][i] * s, '#e8e4d8', 'cloth', 0.02 * s));
  const tails = [...byName.keys()].filter((n) => /^tail_\d+$/.test(n));
  tails.forEach((nm, i) => cap(nm, 0.05 * s * (1 - (i / tails.length) * 0.8), 0.05 * s * (1 - ((i + 1) / tails.length) * 0.8), { color: skin, material: 'skin', blend: 0.03 * s }));

  const c = at(byName, 'head', 0.45), f = (dy, dz) => plus(c, [0, dy * hs, dz * hs]);
  const face = (o) => shape({ color: skin, material: 'skin', bone: 'head', group: 'face', blend: r5(0.022 * hs), ...o });
  face({ id: HEADS.humanoid, kind: 'ellipsoid', center: f(0.014, -0.002), radii: [0.08 * hs, 0.1 * hs, 0.096 * hs] });
  face({ id: 'chin', kind: 'ellipsoid', center: f(-0.042, 0.02), radii: [0.056 * hs, 0.052 * hs, 0.066 * hs], blend: r5(0.028 * hs) });
  face({ id: 'nose', kind: 'capsule', from: f(0.004, 0.09), to: f(-0.022, 0.104), radius: [r5(0.0078 * hs), r5(0.012 * hs)], blend: r5(0.008 * hs) });
  shape({ id: 'mouth', kind: 'capsule', mode: 'paint', group: 'face', from: plus(c, [-0.022 * hs, -0.047 * hs, 0.086 * hs]), to: plus(c, [0.022 * hs, -0.047 * hs, 0.086 * hs]), radius: r5(0.0048 * hs), color: '#a5594f', blend: 0.0012 });
  // the hair is a mesh of its own, so the hairline is where two surfaces cross and not a colour smeared over triangles
  face({ id: 'hair', kind: 'ellipsoid', center: f(0.043, -0.02), radii: [0.0875 * hs, 0.087 * hs, 0.101 * hs], color: hair, material: 'hard', group: 'hair' });

  return { settings, clips: ['idle', 'walk'] };
}

function beast(byName, p, { shape, eye, flatWing, cap, minR, neckTaper }) {
  const H = p.height, L = p.length, wf = 0.5 + 0.5 * p.legWidth;
  const fur = '#a2774c', light = '#dcc5a0', dark = '#1d1613';
  const yb = byName.get('hips').head[1], nE = byName.get('neck').tail;
  const loft = (id, from, to, sections, o) => shape({ id, kind: 'loft', from, to, sections: sections.map((q) => q.map(r5)), color: fur, material: 'fur', ...o });
  const paint = (id, center, radii, color) => shape({ id, kind: 'ellipsoid', mode: 'paint', center, radii, color });
  const G = 1.14 * H; // the head's own scale, about the neck's end
  const head = (dy, dz, dx = 0) => [r5(dx * G), r5(nE[1] + dy * G), r5(nE[2] + dz * G)];
  const g = (rows) => rows.map(([t, rx, rz]) => [t, rx * G, rz * G, 2, 0, 0]);

  // torso: rounded rump, tucked waist, deep chest
  const row = (f, rx, rz, oy) => [f * L, rx * H * wf * 1.12, rz * H * 1.1, 0, oy * H];
  const st = [row(-0.6, 0.045, 0.05, 0), row(-0.53, 0.122, 0.128, -0.012), row(-0.39, 0.155, 0.168, -0.033), row(-0.14, 0.118, 0.128, -0.014), row(0.07, 0.14, 0.162, -0.045),
    row(0.28, 0.168, 0.212, -0.082), row(0.45, 0.15, 0.188, -0.058), row(0.58, 0.065, 0.085, -0.02)];
  for (const [id, bone, i0, i1] of [['rump', 'hips', 0, 3], ['belly', 'spine', 2, 5], ['chest', 'chest', 4, 7]]) {
    const c = span(st, i0, i1);
    loft(id, [0, r5(yb), r5(c.a)], [0, r5(yb), r5(c.z)], c.sections(2.2), { bone, front: 'y', blend: r5(0.004 * H) });
  }
  const h = (rows) => rows.map(([t, rx, rz, n = 2, ox = 0, oz = 0]) => [t, rx * H, rz * H, n, ox * H, oz * H]);
  // the loft ends in a flat cap 5 % past the neck's tip. Its top-back corner used to stand about 0.092 H out from the axis,
  // outside the skull on every starter (a sharp horn behind the head, worse on a steep neck or a smaller head): neckTaper
  // closes the neck to 0.05 H, which keeps the corner inside the head ellipsoid.
  const neckRows = neckTaper ? [[0, 0.132, 0.185], [0.35, 0.11, 0.14], [0.72, 0.083, 0.104], [0.9, 0.068, 0.078], [1, 0.05, 0.05]]
    : [[0, 0.132, 0.185], [0.35, 0.11, 0.14], [0.72, 0.083, 0.104], [1, 0.076, 0.092]];
  loft('flesh:neck', 'neck@-0.2', 'neck@1.05', h(neckRows), { bone: 'neck', blend: r5(0.05 * H) });

  for (const [sd, m] of [['L', 1], ['R', -1]]) {
    const b = (n) => `${n}.${sd}`, seg = (bone, t0, t1, sections, blend) => loft(`flesh:${bone}`, `${bone}@${t0}`, `${bone}@${t1}`, h(sections.map(([t, rx, rz]) => [t, rx * 1.2, rz * 1.16])), { bone, blend: r5(blend * H) });
    seg(b('upperArm'), -0.1, 1.04, [[0, 0.047, 0.1], [0.42, 0.049, 0.084], [0.8, 0.042, 0.052], [1, 0.037, 0.046]], 0.04);
    seg(b('lowerArm'), -0.02, 1.02, [[0, 0.037, 0.048], [0.25, 0.033, 0.04], [0.8, 0.0245, 0.027], [1, 0.028, 0.032]], 0.016);
    seg(b('hand'), -0.05, 0.75, [[0, 0.028, 0.031], [0.5, 0.026, 0.027], [1, 0.03, 0.03]], 0.012);
    seg(b('upperLeg'), -0.16, 1.04, [[0, 0.06, 0.11], [0.32, 0.073, 0.122], [0.76, 0.052, 0.074], [1, 0.04, 0.052]], 0.045);
    seg(b('lowerLeg'), -0.02, 1.02, [[0, 0.042, 0.057], [0.3, 0.033, 0.043], [0.85, 0.023, 0.028], [1, 0.026, 0.036]], 0.016);
    seg(b('foot'), -0.03, 0.96, [[0, 0.027, 0.035], [0.4, 0.023, 0.026], [1, 0.028, 0.03]], 0.012);
    // paws sit flat on the floor
    for (const [id, bone] of [[`paw.${sd}`, b('hand')], [`flesh:${b('toes')}`, b('toes')]]) {
      if (!byName.has(bone)) continue;
      const bn = byName.get(bone), front = bone.startsWith('hand'), z = front ? bn.tail[2] - 0.012 * H : (bn.head[2] + bn.tail[2]) / 2 + 0.006 * H;
      shape({ id, kind: 'ellipsoid', center: [r5(bn.tail[0]), r5(0.035 * H), r5(z)], radii: [0.052 * H, 0.035 * H, 0.066 * H], color: light, material: 'fur', bone, blend: r5(0.012 * H) });
    }
    loft(`ear.${sd}`, head(0.06, 0.035, 0.055 * m), head(0.185, 0.005, 0.092 * m), g([[0, 0.043, 0.03], [0.5, 0.034, 0.025], [1, 0.017, 0.017]]), { bone: 'head', blend: r5(0.016 * H) });
    paint(`ear_inner.${sd}`, head(0.12, 0.04, 0.074 * m), [0.022 * G, 0.05 * G, 0.022 * G], '#b98470');
    eye(`eye.${sd}`, 'head', head(0.02, 0.125, 0.068 * m), 0.021 * G);
    paint(`brow.${sd}`, head(0.052, 0.12, 0.055 * m), [0.024 * G, 0.014 * G, 0.024 * G], light);
  }

  // head: skull, muzzle on the head bone, lower jaw on the jaw bone (it opens), nose
  shape({ id: HEADS.quadruped, kind: 'ellipsoid', center: head(0, 0.065), radii: [0.093 * G, 0.094 * G, 0.112 * G], color: fur, material: 'fur', bone: 'head', blend: r5(0.035 * H) });
  loft('muzzle', head(-0.012, 0.09), head(-0.06, 0.3), g([[0, 0.066, 0.058], [0.5, 0.047, 0.043], [1, 0.037, 0.035]]), { bone: 'head', blend: r5(0.028 * H) });
  shape({ id: 'jaw', kind: 'capsule', from: head(-0.06, 0.075), to: head(-0.098, 0.268), radius: [r5(0.036 * G), r5(0.022 * G)], color: light, material: 'fur', bone: 'jaw', blend: r5(0.008 * H) });
  shape({ id: 'nose', kind: 'ellipsoid', center: head(-0.043, 0.325), radii: [0.027 * G, 0.022 * G, 0.022 * G], color: dark, material: 'gloss', bone: 'head', group: 'eyes' });

  paint('patch_muzzle', head(-0.07, 0.26), [0.07 * G, 0.045 * G, 0.11 * G], light);
  paint('patch_chest', [0, r5(yb - 0.14 * H), r5(0.5 * L)], [0.12 * H * wf, 0.19 * H, 0.17 * L], light);
  paint('patch_belly', [0, r5(yb - 0.24 * H), r5(0.03 * L)], [0.13 * H * wf, 0.11 * H, 0.42 * L], light);

  const tails = [...byName.keys()].filter((n) => /^tail_\d+$/.test(n));
  const tr = (i) => Math.max(minR, H * (0.075 - 0.045 * (i / tails.length) ** 1.6));
  tails.forEach((nm, i) => cap(nm, tr(i), tr(i + 1), { color: fur, material: 'fur', blend: 0.025 * H }));
  if (byName.has('wing_1.L')) ['wing_1.L', 'wing_2.L', 'wing_3.L'].forEach((nm, i) => flatWing(nm, [0.62, 0.55, 0.42][i] * H, '#6b4a3a', 'leather', 0.02 * H));

  return { settings: { groupDetail: { eyes: r5(0.0065 * H) } }, clips: ['idle', 'walk', 'trot'] };
}
