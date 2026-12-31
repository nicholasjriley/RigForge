// add_person {species}: people who are not human. The body, hands, clothes, skeleton and weights are the human's own, reshaped
// (height, proportions, neck, fingers, a second pair of arms); what is different (head, tail, wings, talons, scales) is
// written here as ordinary shapes and solids on the bones, placed from this body's joints, so it fits every height and build.
// A species: { about, adult options (what add_person gets unless the op says otherwise), plan, ops(k) }.
//   plan: headless (the skin stops at the neck), neckCut, shanks (template height the skin of the legs stops at), browless,
//         face(P, D): moves the sculpt's own points
//   ops(k): k.H(x, y, z) a point in head heights from the chin (y 1 = where a human crown would be, z forward), k.U the head
//         height, k.J(joint) a joint, k.shape / k.solid / k.bone / k.eye write parts (names get the prefix sp_)
import { add, sub, scale, norm, cross } from '../math.js';
import { rng } from './body.js';
import { MONSTERS, parts, sculpt } from './monsters.js';

const TAU = Math.PI * 2, lerp = (a, b, t) => a + (b - a) * t, mixC = (a, b, t) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join(''); };
const SHAPE = { head: 1.15, eyes: 0.7 };

export const SPECIES = {
  // ------------------------------------------------------------------ very large, grey, trunk and tusks
  elephantine: {
    about: '2.5 m and massive: domed skull, fan ears, a trunk, capped tusks',
    skins: ['#8d8791', '#a0938d', '#77808a', '#9c8a94'],
    person: { height: 2.35, weight: 0.85, muscle: 0.35, features: { 'neck-scale-horiz': 1, 'neck-scale-depth': 1 }, shape: { ...SHAPE, head: 1.3, hands: 1.35, feet: 1.25, legs: 0.9, neckWidth: 1.5, noFingers: ['little'] } },
    plan: { headless: true, neckCut: 5.75 },
    ops(k) {
      const { H, U, skin, male } = k, dk = mixC(skin, '#2b2630', 0.28), pink = mixC(skin, '#c78f88', 0.45);
      k.group('head', U / 40, 3000); k.group('ears', U / 46, 1500);
      k.loft('neck', H(0, -0.62, 0.05), H(0, 0.45, 0.02), [[0, 0.38, 0.27], [0.5, 0.36, 0.36], [1, 0.3, 0.3]], { bones: ['chest', 'neck', 'head'] });
      k.ell('skull', H(0, 0.66, 0.0), [0.4, 0.44, 0.46], { blend: 0.1 });
      k.both((s, n) => { k.ell(`dome${n}`, H(0.15 * s, 0.94, 0.0), [0.21, 0.2, 0.27], { blend: 0.09 }); k.ell(`cheek${n}`, H(0.25 * s, 0.36, 0.2), [0.18, 0.24, 0.22], { blend: 0.1 }); k.ell(`brow${n}`, H(0.22 * s, 0.745, 0.32), [0.11, 0.03, 0.08], { blend: 0.09 }); });
      k.ell('face', H(0, 0.5, 0.34), [0.24, 0.3, 0.18], { blend: 0.1 });
      k.ell('chin', H(0, 0.14, 0.24), [0.17, 0.13, 0.17], { blend: 0.07, bone: 'jaw' });
      // trunk: hangs over the chin and curls up at the tip
      const T = [[0, 0.58, 0.2], [0, 0.28, 0.56], [0, -0.16, 0.66], [0, -0.5, 0.68], [0, -0.7, 0.8], [0, -0.66, 0.97]].map((p) => H(...p)), names = [];
      for (let i = 1; i < T.length; i++) names.push(k.bone(`trunk${i}`, i === 1 ? 'head' : `sp_trunk${i - 1}`, T[i - 1], T[i], 'tentacle'));
      k.shape('trunk', { kind: 'loft', from: T[0], via: T.slice(1, -1), to: T.at(-1), sections: [[0, 0.17, 0.16], [0.25, 0.145, 0.14], [0.6, 0.1, 0.1], [0.92, 0.075, 0.075], [1, 0.06, 0.06]].map(([t, a, b]) => [t, a * U, b * U]), bones: ['head', ...names], blend: 0.05 * U });
      // ears: broad thin fans on their own bones
      k.both((s, n) => {
        k.bone(`ear${n}`, 'head', H(0.36 * s, 0.68, -0.05), H(0.86 * s, 0.5, -0.24), 'ear');
        k.shape(`ear${n}`, { kind: 'loft', from: H(0.32 * s, 0.66, 0.0), to: H(0.96 * s, 0.52, -0.26), front: norm([s * 0.36, 0, 0.93]), sections: [[0, 0.16, 0.06], [0.3, 0.42, 0.05], [0.65, 0.5, 0.048], [0.9, 0.38, 0.044], [1, 0.2, 0.036]].map(([t, a, b]) => [t, a * U, b * U, 2, t > 0.2 ? -s * 0.06 * U : 0]), camber: 0.12, group: 'sp_ears', bone: `sp_ear${n}` });
        k.shape(`earin${n}`, { kind: 'ellipsoid', center: H(0.66 * s, 0.56, -0.06), radii: [0.24 * U, 0.34 * U, 0.09 * U], rotation: [0, s * 21, 0], mode: 'paint', color: pink, group: 'sp_ears', bone: `sp_ear${n}` });
        k.eye(`eye${n}`, H(0.285 * s, 0.58, 0.33), 0.06, [s * 0.62, 0, 0.78], { iris: '#7a5a2a', lid: dk });
        const a = H(0.17 * s, 0.33, 0.44), b = H(0.23 * s, 0.17, 0.66), c = H(0.25 * s, 0.25, male ? 0.92 : 0.8);
        k.solid(`tusk${n}`, { kind: 'hull', points: [a, b], radius: 0.05 * U, segments: 10, smooth: true, color: '#efe6d2', material: 'bone', bone: 'head' });
        k.solid(`tuskb${n}`, { kind: 'cone', from: b, to: c, radius: 0.05 * U, tipRadius: 0.026 * U, segments: 12, smooth: true, color: '#efe6d2', material: 'bone', bone: 'head' });
        const d = norm(sub(c, b)); k.solid(`cap${n}`, { kind: 'cone', from: sub(c, scale(d, 0.055 * U)), to: add(c, scale(d, 0.025 * U)), radius: 0.037 * U, tipRadius: 0.017 * U, segments: 12, smooth: true, color: '#d8b36c', material: 'gold', bone: 'head' });
      });
      if (male) k.ell('tuft', H(0, 1.13, -0.06), [0.1, 0.07, 0.14], { group: 'sp_hair', color: '#5b545c', material: 'fur' }); else { k.solid('comb', { kind: 'torus', center: H(0, 1.04, -0.02), radius: 0.24 * U, thickness: 0.018 * U, degrees: 180, rotation: [90, 0, 0], tubeSegments: 6, color: '#d8b36c', material: 'gold', bone: 'head' }); for (const x of [-0.16, 0, 0.16]) k.solid(`gem${x < 0 ? 'a' : x ? 'c' : 'b'}`, { kind: 'sphere', center: H(x, 1.04 + Math.sqrt(0.0576 - x * x), -0.02), radius: 0.035 * U, segments: 10, smooth: true, color: '#7fd4d8', material: 'gloss', bone: 'head' }); }
    },
  },
  // ------------------------------------------------------------------ octopus head, tentacle beard
  cephalopod: {
    about: 'an octopus head: a swept-back mantle, wide golden eyes, a beard of tentacles, a water collar',
    skins: ['#c9705a', '#4f8f8c', '#9a6fae', '#d59a5b'],
    person: { height: 1.74, weight: -0.2, features: {}, shape: { ...SHAPE, hands: 1.12, noFingers: ['little'] } },
    plan: { headless: true },
    ops(k) {
      const { H, U, skin, r } = k, lt = mixC(skin, '#fff1de', 0.5), dk = mixC(skin, '#2a1836', 0.4);
      k.group('head', U / 42, 2900);
      k.loft('neck', H(0, -0.55, -0.03), H(0, 0.4, 0), [[0, 0.33, 0.31], [0.35, 0.28, 0.27], [0.7, 0.21, 0.21], [1, 0.2, 0.2]], { bones: ['neck', 'head'] });
      k.shape('mantle', { kind: 'loft', from: H(0, 0.3, 0.12), via: [H(0, 0.72, 0.0), H(0, 1.1, -0.22)], to: H(0, 1.34, -0.6), sections: [[0, 0.2, 0.2], [0.25, 0.32, 0.32], [0.55, 0.4, 0.38], [0.82, 0.29, 0.27], [1, 0.07, 0.07]].map(([t, a, b]) => [t, a * U, b * U]), bone: 'head', blend: 0.08 * U });
      k.ell('face', H(0, 0.34, 0.18), [0.26, 0.24, 0.24], { blend: 0.1 });
      k.both((s, n) => {
        k.ell(`socket${n}`, H(0.27 * s, 0.5, 0.2), [0.14, 0.15, 0.15], { blend: 0.07 });
        k.eye(`eye${n}`, H(0.315 * s, 0.51, 0.27), 0.105, [s * 0.66, 0.02, 0.75], { white: '#e9c04a', iris: '#d79a22', pupil: 'slot', lid: dk, lidUp: 0.75 });
        k.shape(`fin${n}`, { kind: 'loft', from: H(0.3 * s, 0.98, -0.22), to: H(0.6 * s, 1.1, -0.46), sections: [[0, 0.2, 0.06], [0.6, 0.18, 0.045], [1, 0.06, 0.035]].map(([t, a, b]) => [t, a * U, b * U]), front: [0, 0.55, 0.83], bone: 'head', color: lt, blend: 0.03 * U });
      });
      for (let i = 0; i < 18; i++) { const a = i * 2.4 + r() * 0.5, t = 0.12 + 0.75 * ((i * 0.618) % 1), y = 0.62 + t * 0.6, q = 0.36 - Math.abs(t - 0.45) * 0.16, w = 0.075 + r() * 0.05; k.ell(`spot${i}`, H(Math.sin(a) * q, y + Math.cos(a) * q * 0.5, 0.05 - t * 0.48 + Math.cos(a) * q * 0.85), [w, w, w].map((e) => e * 1.35), { mode: 'paint', color: i % 3 ? lt : dk }); }
      // the beard: eight arms falling over the shirt front
      k.group('bearda', U / 38, 1800); k.group('beardb', U / 38, 1800);
      for (let i = 0; i < 8; i++) {
        const x = (i - 3.5) / 3.5, L = 0.62 + 0.24 * (1 - Math.abs(x)) + 0.06 * (i % 2), z = 0.36 - 0.16 * x * x, P = [H(0.17 * x, 0.2, z), H(0.23 * x, -0.02, z + 0.12), H(0.26 * x, -L * 0.55, z + 0.17), H(0.3 * x + 0.05 * Math.sign(x || 1), -L, z + 0.2), H(0.36 * x + 0.1 * Math.sign(x || 1), -L * 0.97, z + 0.27)];
        const a = k.bone(`arm${i}a`, 'head', P[0], P[2], 'tentacle'), b = k.bone(`arm${i}b`, a, P[2], P[4], 'tentacle');
        k.shape(`arm${i}`, { kind: 'loft', from: P[0], via: P.slice(1, -1), to: P[4], sections: [[0, 0.062], [0.4, 0.052], [0.8, 0.032], [1, 0.012]].map(([t, q]) => [t, q * U, q * U]), group: `sp_beard${i % 2 ? 'b' : 'a'}`, bones: ['head', a, b], color: i % 2 ? skin : mixC(skin, dk, 0.35), blend: 0.004 });
      }
      // breathing collar: water in a glass ring between brass bands
      const y = -0.13, R = 0.37; k.solid('water', { kind: 'torus', center: H(0, y, -0.02), radius: R * U, thickness: 0.085 * U, segments: 20, tubeSegments: 9, smooth: true, color: '#6fd0d8', material: 'gloss', opacity: 0.45, bone: 'chest' });
      for (const [n, d] of [['a', 0.075], ['b', -0.075]]) k.solid(`band${n}`, { kind: 'torus', center: H(0, y + d, -0.02), radius: R * U, thickness: 0.022 * U, segments: 20, tubeSegments: 6, smooth: true, color: '#d8b36c', material: 'gold', bone: 'chest' });
    },
  },
  // ------------------------------------------------------------------ bird
  avian: {
    about: 'a crested bird: hooked beak, feathered neck and hands, bare taloned shanks in spats, tail feathers',
    skins: ['#efe8da', '#2f4f6e', '#7b2f3a', '#3f6b52'],
    person: { height: 1.82, weight: -0.4, muscle: 0.1, features: { 'torso-vshape': 0.4 }, shape: { ...SHAPE, neck: 1.35, noFingers: ['little', 'ring'], hands: 1.15 }, shoes: 'barefoot', bottom: 'trousers', legLength: 0.6 },
    plan: { headless: true, shanks: -3.75, skin: 'plumage' },
    ops(k) {
      const { H, U, skin, r, J } = k, acc = k.accent, horn = '#d9a03c', dk = mixC(skin, '#15131c', 0.35);
      k.group('head', U / 42, 2900);
      k.loft('neck', H(0, -0.75, -0.02), H(0, 0.55, 0.02), [[0, 0.32, 0.3], [0.25, 0.27, 0.26], [0.6, 0.21, 0.21], [1, 0.24, 0.26]], { bones: ['chest', 'neck', 'head'], displace: { amp: 0.018 * U, scale: 0.1 * U, stretch: [1, 0.4, 1] } });
      k.ell('skull', H(0, 0.62, 0.05), [0.29, 0.3, 0.37], { blend: 0.09 });
      k.both((s, n) => { k.ell(`cheek${n}`, H(0.16 * s, 0.46, 0.16), [0.16, 0.17, 0.2], { blend: 0.08 }); k.ell(`patch${n}`, H(0.27 * s, 0.6, 0.2), [0.12, 0.13, 0.2], { mode: 'paint', color: acc }); k.ell(`brow${n}`, H(0.19 * s, 0.785, 0.2), [0.06, 0.03, 0.15], { blend: 0.04, color: dk }); k.eye(`eye${n}`, H(0.225 * s, 0.63, 0.26), 0.075, [s * 0.8, 0, 0.6], { white: '#f0b93a', iris: '#e08a1c', lid: dk }); });
      k.shape('beak', { kind: 'loft', from: H(0, 0.58, 0.26), via: [H(0, 0.56, 0.6)], to: H(0, 0.36, 0.92), sections: [[0, 0.17, 0.14], [0.35, 0.115, 0.115], [0.75, 0.06, 0.075], [1, 0.014, 0.02]].map(([t, a, b]) => [t, a * U, b * U]), group: 'sp_beak', bone: 'head', color: horn, material: 'bone', blend: 0.004 });
      k.shape('mandible', { kind: 'loft', from: H(0, 0.44, 0.24), to: H(0, 0.37, 0.74), sections: [[0, 0.13, 0.05], [0.5, 0.075, 0.04], [1, 0.015, 0.015]].map(([t, a, b]) => [t, a * U, b * U]), group: 'sp_jaw', bone: 'jaw', color: mixC(horn, '#6a3f12', 0.3), material: 'bone', blend: 0.004 });
      const feather = (id, a, b, w, color, bone, face = [0, 0.2, 1]) => { const n = norm(cross(sub(b, a), face)), pt = (t, x) => add(add(a, scale(sub(b, a), t)), scale(n, x * w)), th = scale(norm(cross(n, sub(b, a))), 0.05 * w); const pts = []; for (const [t, x] of [[0, 0.18], [0.35, 0.8], [0.7, 1], [0.92, 0.6], [1, 0]]) for (const s of x ? [1, -1] : [1]) for (const q of [1, -1]) pts.push(add(pt(t, x * s), scale(th, q))); k.solid(id, { kind: 'hull', points: pts, color, material: 'plumage', bone }); };
      const nc = k.male ? 5 : 7; k.bone('crest', 'head', H(0, 0.82, 0.05), H(0, 1.2, -0.3), 'ear'); for (let i = 0; i < nc; i++) { const t = i / (nc - 1), x = (t - 0.5) * 0.34; feather(`crest${i}`, H(x * 0.5, 0.84, 0.1 - Math.abs(x) * 0.4), H(x * 1.5, 1.42 - Math.abs(x) * 1.1, -0.36 - 0.1 * (i % 2)), 0.05 * U, i % 2 ? acc : dk, 'sp_crest', [1, 0, 0.25]); }
      // tail under the coat
      const hip = J('hips'), h = k.h; k.bone('tail', 'hips', add(hip, [0, 0.03 * h, -0.08 * h]), add(hip, [0, -0.2 * h, -0.17 * h]), 'tail'); for (let i = 0; i < 5; i++) { const x = (i - 2) / 2; feather(`tail${i}`, add(hip, [x * 0.03 * h, 0.01 * h, (-0.095 + 0.006 * Math.abs(x)) * h]), add(hip, [x * 0.085 * h, (-0.31 + 0.035 * Math.abs(x)) * h, -0.2 * h]), 0.03 * h, i % 2 ? acc : dk, 'sp_tail', [0, 0.3, -1]); }
      // hands: feathers off the outer edge of the forearm and hand
      k.both((s, n) => { const a = J(`lowerArm${n}`), b = J(`hand${n}`), c = J(`hand${n}`, 1), d = norm(sub(b, a)); for (let i = 0; i < 3; i++) feather(`plume${i}${n}`, add(lerp3(a, c, 0.74 + i * 0.09), [0, 0, -0.012 * h]), add(add(lerp3(a, c, 0.74 + i * 0.09), scale(d, 0.075 * h)), [0, 0, (-0.05 + 0.008 * i) * h]), 0.013 * h, i % 2 ? acc : dk, `lowerArm${n}`, [0, 1, 0]); });
      // legs: scaled shank, spat, three toes forward and one back
      k.group('legs', h / 200, 1900);
      k.both((s, n) => {
        const kn = J(`lowerLeg${n}`), an = J(`foot${n}`), f = `foot${n}`, t = `toes${n}`, g = [an[0], 0.012 * h, an[2]]; k.shape(`shank${n}`, { kind: 'loft', from: lerp3(kn, an, 0.12), to: [an[0], 0.03 * h, an[2]], sections: [[0, 0.028], [0.4, 0.022], [0.75, 0.017], [1, 0.021]].map(([q, w]) => [q, w * h, w * h]), group: 'sp_legs', bones: [`lowerLeg${n}`, f], color: horn, material: 'scaly', blend: 0.01 * h });
        for (const [i, a] of [-0.5, 0.05, 0.6].entries()) { const L = (i === 1 ? 0.135 : 0.11) * h, e = [g[0] + Math.sin(a * s) * L, 0.011 * h, g[2] + Math.cos(a) * L]; k.shape(`toe${i}${n}`, { kind: 'capsule', from: [g[0], 0.022 * h, g[2]], to: e, radius: [0.017 * h, 0.011 * h], group: 'sp_legs', bones: [f, t], color: horn, material: 'scaly', blend: 0.008 * h }); k.solid(`claw${i}${n}`, { kind: 'cone', from: e, to: [e[0] + Math.sin(a * s) * 0.03 * h, 0.002 * h, e[2] + Math.cos(a) * 0.03 * h], radius: 0.0095 * h, tipRadius: 0.001, segments: 7, smooth: true, color: '#2b2623', material: 'bone', bone: t }); }
        k.shape(`spur${n}`, { kind: 'capsule', from: [g[0], 0.022 * h, g[2]], to: [g[0], 0.011 * h, g[2] - 0.06 * h], radius: [0.015 * h, 0.008 * h], group: 'sp_legs', bone: f, color: horn, material: 'scaly', blend: 0.008 * h });
        k.solid(`spat${n}`, { kind: 'revolve', from: [an[0], 0.03 * h, an[2]], to: [an[0], 0.13 * h, an[2]], profile: [[0, 0], [0.034 * h, 0], [0.029 * h, 0.03 * h], [0.026 * h, 0.075 * h], [0.028 * h, 0.08 * h], [0, 0.08 * h]], segments: 14, smooth: true, color: '#ece8dd', material: 'cloth', bone: `lowerLeg${n}` });
      });
    },
  },
  // ------------------------------------------------------------------ living stone, hot inside
  stone: {
    about: 'slabs of basalt over a molten core that glows through the seams',
    skins: ['#46444c', '#5a4a44', '#3a4148', '#6a6258'],
    person: { height: 1.86, weight: 0.45, muscle: 0.8, features: { 'neck-scale-horiz': 1 }, shape: { ...SHAPE, head: 1.3, hands: 1.3, neckWidth: 1.25, noFingers: ['little'] } },
    plan: { headless: true, neckCut: 5.8, skin: 'stone' },
    ops(k) {
      k.allow('sp_neck*', 'sp_*', 'loose slabs that slide'); k.allow('sp_throat', 'sp_*', 'the core behind the slabs'); k.allow('sp_jaw', 'sp_*', 'loose slabs that slide'); const { H, U, skin, r } = k, hot = '#ff7a1e', lt = mixC(skin, '#d8cfc4', 0.18), dk = mixC(skin, '#0d0c10', 0.3);
      k.solid('core', { kind: 'hull', points: [H(0, 0.32, 0.02), H(0, 0.72, -0.02), H(0, 0.5, 0.12)], radius: 0.235 * U, segments: 10, smooth: true, color: hot, emissive: hot, glow: 0.95, material: 'glow', bone: 'head' });
      k.solid('throat', { kind: 'cylinder', from: H(0, -0.5, -0.03), to: H(0, 0.3, 0), radius: 0.19 * U, segments: 10, smooth: true, color: '#c4470f', emissive: hot, glow: 0.6, material: 'glow', bone: 'neck' });
      const slab = (id, c, s, color = skin, bone = 'head', j = 0.16) => { const pts = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const v = [x, y, z].map((q, i) => c[i] + q * s[i] * 1.16 * (1 - r() * j)); pts.push(H(...v)); } for (const [x, y, z] of [[1.12, 0, 0], [-1.12, 0, 0], [0, 1.1, 0], [0, 0, 1.12], [0, 0, -1.12]]) pts.push(H(c[0] + x * s[0], c[1] + y * s[1], c[2] + z * s[2])); k.solid(id, { kind: 'hull', points: pts, color, material: 'stone', bone }); };
      slab('brow', [0, 0.72, 0.27], [0.27, 0.07, 0.11], dk); slab('nose', [0, 0.52, 0.36], [0.065, 0.12, 0.09], lt);
      k.both((s, n) => { slab(`cheek${n}`, [0.2 * s, 0.41, 0.2], [0.125, 0.1, 0.14], s > 0 ? lt : skin); slab(`side${n}`, [0.29 * s, 0.6, -0.02], [0.075, 0.19, 0.18]); slab(`top${n}`, [0.14 * s, 0.92, 0.03], [0.13, 0.1, 0.24], s > 0 ? skin : lt); slab(`neck${n}`, [0.17 * s, -0.1, 0.03], [0.13, 0.27, 0.19], dk, 'neck'); k.solid(`eye${n}`, { kind: 'box', center: H(0.14 * s, 0.6, 0.31), size: [0.15 * U, 0.062 * U, 0.08 * U], rotation: [0, s * 14, -s * 4], color: '#ffd27a', emissive: '#ffc45a', glow: 1, material: 'glow', bone: 'head' }); });
      slab('back', [0, 0.62, -0.28], [0.24, 0.26, 0.09]); slab('nape', [0, 0.1, -0.2], [0.24, 0.23, 0.1], dk); slab('jaw', [0, 0.17, 0.2], [0.22, 0.095, 0.17], skin, 'jaw'); slab('chin', [0, 0.1, 0.36], [0.1, 0.075, 0.055], lt, 'jaw');
      // basalt columns stand up like brushed hair, or are swept up tall
      const cols = k.male ? [[0, 0.02], [-0.11, 0], [0.11, 0], [-0.06, -0.13], [0.06, -0.13], [-0.17, -0.12], [0.17, -0.12], [0, -0.24]] : [[0, -0.02], [-0.1, -0.04], [0.1, -0.04], [-0.05, -0.14], [0.05, -0.14], [0, -0.23], [-0.13, -0.16], [0.13, -0.16]];
      cols.forEach(([x, z], i) => { const top = k.male ? 1.1 + r() * 0.08 : 1.3 + r() * 0.2 - Math.abs(x); k.solid(`col${i}`, { kind: 'cylinder', from: H(x, 0.92, z), to: H(x * 1.05, top, z - (k.male ? 0.02 : 0.1)), radius: 0.062 * U, segments: 6, color: i % 3 ? dk : skin, material: 'stone', bone: 'head' }); });
      k.both((s, n) => { const a = k.J(`hand${n}`), c = k.J(`hand${n}`, 1), h = k.h; k.solid(`knuckle${n}`, { kind: 'hull', points: [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [0.2, 0.85].map((t) => add(lerp3(a, c, t), [0, (x > 0 ? 0.0145 : 0.004) * h, z * 0.02 * h])))), color: dk, material: 'stone', bone: `hand${n}` }); });
    },
  },
  // ------------------------------------------------------------------ moth
  moth: {
    about: 'a moth: great dark eyes, feathered antennae, a fur ruff, patterned wings folded like an opera cloak',
    skins: ['#e6d3b1', '#b9a8c4', '#9c8468', '#c7d3bd'],
    person: { height: 1.62, weight: -0.55, features: {}, shape: { ...SHAPE, noFingers: ['little', 'ring'], arms: 1.04 } },
    plan: { headless: true },
    ops(k) {
      const { H, U, skin, h, J } = k, acc = k.accent, dk = mixC(skin, '#2a1c22', 0.6), lt = mixC(skin, '#fffaf0', 0.5);
      k.group('head', U / 42, 2300);
      const fz = { amp: 0.022 * U, scale: 0.075 * U };
      k.loft('neck', H(0, -0.5, -0.02), H(0, 0.4, 0), [[0, 0.3, 0.29], [0.35, 0.24, 0.24], [1, 0.17, 0.17]], { bones: ['neck', 'head'] });
      k.ell('skull', H(0, 0.54, 0.0), [0.32, 0.34, 0.32], { blend: 0.08, material: 'fur', displace: fz });
      k.ell('muzzle', H(0, 0.3, 0.22), [0.13, 0.12, 0.13], { blend: 0.08, color: lt }); k.ell('crown', H(0, 0.82, 0.05), [0.17, 0.12, 0.17], { blend: 0.08, color: lt, material: 'fur', displace: fz });
      k.shape('ruff', { kind: 'torus', center: H(0, -0.16, -0.01), radius: 0.3 * U, thickness: 0.15 * U, group: 'sp_ruff', bone: 'chest', color: lt, material: 'fur', displace: { amp: 0.045 * U, scale: 0.09 * U, stretch: [1, 0.5, 1] } });
      k.solid('sip', { kind: 'torus', center: H(0, 0.24, 0.36), radius: 0.055 * U, thickness: 0.016 * U, segments: 12, tubeSegments: 6, degrees: 300, rotation: [0, 0, 90], smooth: true, color: dk, material: 'chitin', bone: 'jaw' });
      k.both((s, n) => {
        k.solid(`eye${n}`, { kind: 'hull', points: [H(0.2 * s, 0.6, 0.18), H(0.21 * s, 0.48, 0.18)], radius: 0.155 * U, segments: 14, smooth: true, color: '#2a0f1c', material: 'gloss', bone: 'head' });
        k.solid(`glint${n}`, { kind: 'sphere', center: H(0.255 * s, 0.67, 0.3), radius: 0.03 * U, segments: 8, smooth: true, color: '#ffffff', emissive: '#ffffff', glow: 0.7, material: 'glow', bone: 'head' });
        const P = [H(0.09 * s, 0.84, 0.16), H(0.2 * s, 1.12, 0.26), H(0.42 * s, 1.36, 0.2), H(0.62 * s, 1.4, 0.02)]; const b = k.bone(`ant${n}`, 'head', P[0], P[3], 'antenna');
        for (let i = 0; i < 3; i++) k.solid(`shaft${i}${n}`, { kind: 'cylinder', from: P[i], to: P[i + 1], radius: (0.02 - 0.004 * i) * U, tipRadius: (0.016 - 0.004 * i) * U, segments: 6, smooth: true, color: dk, material: 'chitin', bone: b });
        const n2 = k.male ? 9 : 7; for (let i = 0; i < n2; i++) { const t = (i + 0.7) / n2 * 3, q = Math.min(2, Math.floor(t)), c = lerp3(P[q], P[q + 1], t - q), d = norm(sub(P[q + 1], P[q])), w = norm(cross(d, [0, 0.3, 1])), L = (k.male ? 0.17 : 0.1) * U * Math.sin(Math.PI * (0.16 + 0.8 * i / n2)); for (const e of [1, -1]) k.solid(`barb${i}${e > 0 ? 'u' : 'd'}${n}`, { kind: 'hull', points: [c, add(c, scale(d, 0.03 * U)), add(add(c, scale(w, e * L)), scale(d, 0.09 * U)), add(add(c, scale(w, e * L * 0.5)), [0, 0, 0.012 * U])], color: lt, material: 'fur', bone: b }); }
        // the wings: two leaves each, hanging from the shoulders
        const ch = J('chest'), top = J(`upperArm${n}`), W = k.bone(`wing${n}`, 'chest', [s * 0.035 * h, top[1] + 0.005 * h, ch[2] - 0.085 * h], [s * 0.14 * h, 0.3 * h, ch[2] - 0.13 * h], 'wing_1'), back = ch[2] - 0.098 * h, y1 = top[1] + 0.02 * h;
        const prof = (g) => [[0.006, 0], [0.1, 0.012], [0.16, -0.05], [0.205, -0.2], [0.215, -0.4], [0.18, -0.545], [0.11, -0.6], [0.035, -0.555], [0.006, -0.4]].map(([x, y]) => [g[0] + x * g[2], y1 + (y * g[2] + g[1]) * h]);
        const out = prof([0, 0, 1]), mk = (id, pts, z, th, color) => k.solid(id, { kind: 'extrude', center: [0, 0, back + z], profile: pts.map(([x, y]) => [s * x * h, y]), depth: th, color, material: 'cloth', bone: W });
        mk(`leaf${n}`, out, -0.012 * h, 0.007 * h, acc); mk(`edge${n}`, [[0.2185, -0.399], [0.183, -0.5475], [0.111, -0.6035], [0.032, -0.558], [0.03, -0.505], [0.11, -0.545], [0.16, -0.5], [0.188, -0.39]].map(([x, y]) => [x, y1 + y * h]), -0.012 * h, 0.0098 * h, lt); mk(`band${n}`, [[0.01, -0.3], [0.1, -0.27], [0.207, -0.24], [0.209, -0.265], [0.1, -0.3], [0.01, -0.33]].map(([x, y]) => [x, y1 + y * h]), -0.012 * h, 0.009 * h, dk);
        for (const [i, R, c, th] of [[0, 0.043, lt, 0.0108], [1, 0.031, dk, 0.0122], [2, 0.014, '#e6b54a', 0.0136]]) k.solid(`spot${i}${n}`, { kind: 'cylinder', from: [s * 0.118 * h, y1 - 0.42 * h, back + (-0.012 - th / 2) * h], to: [s * 0.118 * h, y1 - 0.42 * h, back + (-0.012 + th / 2) * h], radius: R * h, segments: 16, color: c, material: 'cloth', bone: W });
        k.solid(`clasp${n}`, { kind: 'sphere', center: [s * 0.03 * h, y1 - 0.012 * h, back - 0.012 * h], radius: 0.013 * h, segments: 10, smooth: true, color: '#d8b36c', material: 'gold', bone: W });
      });
    },
  },
  // ------------------------------------------------------------------ tall, four arms, long neck, human enough to smile
  four_armed: {
    about: 'tall and slender with four arms, a long neck, no ears and two swept-back horns; the human face and its expressions',
    skins: ['#8fa4c9', '#a98fc4', '#7fb5a5', '#c79aa6'],
    person: { height: 2.12, weight: -0.5, proportions: 0.8, hair: 'bald', variety: 0.6, features: { 'eye-scale': 0.4, 'nose-scale-depth': -0.9, 'nose-scale-horiz': -0.8, 'nose-hump': -0.6, 'chin-width': -0.6, 'cheek-bones': 0.8, 'head-scale-horiz': -0.3 }, shape: { ...SHAPE, head: 1.02, eyes: 1.1, neck: 1.75, neckWidth: 0.86, arms: 1.05, hands: 1.05, noFingers: ['little'], arms2: { drop: 0.105, size: 0.9 } } },
    plan: {
      browless: true, earless: true,
      face(P, D) { const ear = new Map(); // ears melt into the head; a ridge runs from the bridge of the nose over the crown
        for (let i = 0; i < D.nMesh; i++) { const x = D.pos[i * 3], y = D.pos[i * 3 + 1], z = D.pos[i * 3 + 2], ax = Math.abs(x); if (y < 6.4) continue; if (ax > 0.62 && y > 6.5 && y < 7.85 && z > -0.35 && z < 0.8) { const f = 1; void f; ear.set(i, []); } if (y > 7.45) { const u = Math.min(1, (y - 7.45) / 0.3), q = Math.exp(-(ax * ax) / 0.012) * 0.1 + Math.exp(-((ax - 0.3) ** 2) / 0.012) * 0.05, c = [0, 7.3, 0.55], d = norm([P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]]); for (let e = 0; e < 3; e++) P[i * 3 + e] += d[e] * q * u; } }
        for (let t = 0; t < D.quads.length; t += 4) for (let e = 0; e < 4; e++) { const a = D.quads[t + e], b = D.quads[t + ((e + 1) % 4)]; if (a === b) continue; ear.get(a)?.push(b); ear.get(b)?.push(a); }
        for (let n = 0; n < 260; n++) for (const [i, nb] of ear) if (nb.length) for (let e = 0; e < 3; e++) { let q = 0; for (const j of nb) q += P[j * 3 + e]; P[i * 3 + e] = q / nb.length; }
      },
    },
    eyes: '#e8c65a', sclera: '#2a2233',
    ops(k) {
      const { H, U, skin } = k, horn = mixC(skin, '#f4ead6', 0.62), dk = mixC(skin, '#241a3a', 0.45);
      k.group('head', U / 40, 900);
      k.both((s, n) => {
        const P = [H(0.18 * s, 0.74, 0.2), H(0.32 * s, 1.08, 0.0), H(0.36 * s, 1.24, -0.36), H(0.27 * s, 1.36, -0.72)]; k.shape(`horn${n}`, { kind: 'loft', from: P[0], via: P.slice(1, 3), to: P[3], sections: [[0, 0.085], [0.3, 0.068], [0.7, 0.042], [1, 0.012]].map(([t, q]) => [t, q * U, q * U]), bone: 'head', color: horn, material: 'bone', blend: 0.004 });
        for (const [i, t] of [0.24, 0.31].entries()) { const c = lerp3(P[0], P[1], t * 3), d = norm(sub(P[1], P[0])); k.solid(`ring${i}${n}`, { kind: 'torus', center: c, radius: (0.083 - 0.008 * i) * U, thickness: 0.012 * U, segments: 14, tubeSegments: 5, rotation: [(Math.atan2(d[2], d[1]) * 180) / Math.PI, 0, (-Math.atan2(d[0], Math.hypot(d[1], d[2])) * 180) / Math.PI], smooth: true, color: '#d8b36c', material: 'gold', bone: 'head' }); }
        for (let i = 0; i < 3; i++) k.solid(`mark${i}${n}`, { kind: 'sphere', center: k.onFace((0.42 + i * 0.12) * s, 7.02 + i * 0.13), radius: (0.026 - i * 0.004) * U, segments: 8, smooth: true, color: dk, material: 'skin', bone: 'head' });
      });
    },
  },
  // ------------------------------------------------------------------ small, scaled, long tail
  scaled: {
    about: 'a small pangolin: long snout, overlapping scales from brow to tail tip',
    skins: ['#8a6a48', '#6f6257', '#9a5f3d', '#5f6b52'],
    person: { height: 1.12, weight: 0.45, features: {}, shape: { ...SHAPE, head: 1.25, legs: 0.8, hands: 1.2, feet: 1.15, noFingers: ['little', 'ring'] } },
    plan: { headless: true },
    ops(k) {
      const { H, U, skin, h, J, male } = k, belly = mixC(skin, '#f0dcc0', 0.62), dk = mixC(skin, '#1f140e', 0.35), lt = mixC(skin, '#f3d9a8', 0.25);
      k.group('head', U / 42, 1900);
      k.loft('neck', H(0, -0.45, -0.03), H(0, 0.4, 0), [[0, 0.33, 0.31], [0.4, 0.27, 0.26], [1, 0.22, 0.22]], { bones: ['neck', 'head'], color: belly });
      k.ell('skull', H(0, 0.5, 0.0), [0.27, 0.28, 0.32], { blend: 0.1, color: belly });
      k.shape('snout', { kind: 'loft', from: H(0, 0.47, 0.12), via: [H(0, 0.4, 0.42)], to: H(0, 0.27, 0.76), sections: [[0, 0.23, 0.22], [0.45, 0.13, 0.125], [0.85, 0.07, 0.07], [1, 0.045, 0.045]].map(([t, a, b]) => [t, a * U, b * U]), bone: 'head', color: belly, blend: 0.07 * U });
      k.ell('chin', H(0, 0.26, 0.3), [0.09, 0.055, 0.2], { bone: 'jaw', color: belly, blend: 0.04 }); k.ell('nose', H(0, 0.285, 0.79), [0.05, 0.042, 0.035], { color: '#2b2022', blend: 0.01 });
      k.both((s, n) => { k.ell(`ear${n}`, H(0.27 * s, 0.56, -0.02), [0.035, 0.09, 0.065], { color: belly, blend: 0.02 }); k.eye(`eye${n}`, H(0.175 * s, 0.53, 0.22), 0.062, [s * 0.72, 0.05, 0.69], { white: '#1d1412', iris: '#3a2418', lid: belly, lidUp: 0.95 }); });
      // scales: shingled rows, each a shallow shield whose tip lies on the next row
      const scaleAt = (id, c, n, down, w, l, color, bone) => { n = norm(n); down = norm(sub(down, scale(n, down[0] * n[0] + down[1] * n[1] + down[2] * n[2]))); const x = norm(cross(n, down)), p = (a, b, u) => add(add(add(c, scale(x, a * w)), scale(down, b * l)), scale(n, u * l)); k.solid(id, { kind: 'hull', points: [p(-0.45, -0.5, -0.1), p(0.45, -0.5, -0.1), p(-0.6, 0.05, -0.02), p(0.6, 0.05, -0.02), p(-0.42, 0.45, 0.04), p(0.42, 0.45, 0.04), p(0, 0.72, 0.1), p(0, 0.1, 0.13), p(0, 0.6, 0.02), p(0, -0.45, -0.02)], color, material: 'chitin', bone }); };
      let c = 0; const C0 = [0, 0.5, 0]; for (let row = 0; row < 6; row++) { const el = 1.05 + row * 0.36, m = [3, 4, 5, 5, 5, 4][row]; for (let i = 0; i < m; i++) { const sp = [0.55, 0.8, 1.05, 1.15, 1.1, 0.85][row], az = m > 1 ? (i / (m - 1) - 0.5) * 2 * sp : 0, d = [Math.sin(az), Math.cos(az) * Math.sin(el), Math.cos(az) * Math.cos(el)], q = 1 / Math.hypot(d[0] / 0.29, d[1] / 0.3, d[2] / 0.34); const e2 = el + 0.3, dn = sub([Math.sin(az), Math.cos(az) * Math.sin(e2), Math.cos(az) * Math.cos(e2)], d); scaleAt(`sc${c++}`, H(C0[0] + d[0] * q, C0[1] + d[1] * q, C0[2] + d[2] * q), d, dn, 0.24 * U, 0.27 * U, [skin, dk, lt][(row + i) % 3], 'head'); } }
      // tail: four bones, scales over a loft
      const hp = J('hips'), P = [[0, 0.0, -0.1], [0, -0.12, -0.21], [0, -0.3, -0.33], [0, -0.42, -0.52], [0, -0.44, -0.74]].map(([x, y, z]) => { const p = add(hp, [x * h, y * h, z * h]); p[1] = Math.max(p[1], 0.035 * h); return p; }), nm = []; for (let i = 0; i < 4; i++) nm.push(k.bone(`tail${i + 1}`, i ? nm[i - 1] : 'hips', P[i], P[i + 1], 'tail'));
      k.group('tail', h / 130, 700); k.allow('sp_ts*', 'sp_*', 'scales slide over one another'); k.shape('tail', { kind: 'loft', from: P[0], via: P.slice(1, -1), to: P[4], sections: [[0, 0.056], [0.35, 0.062], [0.7, 0.045], [1, 0.014]].map(([t, q]) => [t, q * h, q * 0.8 * h]), group: 'sp_tail', bones: ['hips', ...nm], color: belly });
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const t = (j + 0.4) / 3, a = P[i], b = P[i + 1], p = lerp3(a, b, t), d = norm(sub(b, a)), up = norm(cross(d, [1, 0, 0])), U2 = up[1] < 0 || (Math.abs(up[1]) < 0.2 && up[2] > 0) ? scale(up, -1) : up, u = (i + t) / 4, R = lerp(0.066, 0.02, u) * h; if (i === 0 && j === 0) continue; for (const x of [-1, 0, 1]) { const n = norm(add(scale(U2, 1), [x * 1.05, 0, 0])); scaleAt(`ts${i}${j}${x + 1}`, add(p, scale(n, R * 0.92)), n, d, R * 1.5, 0.085 * h * (1 - u * 0.35), [skin, dk, lt][(i * 3 + j + x + 1) % 3], nm[i]); } }
      if (male) { k.solid('monocle', { kind: 'torus', center: H(0.222, 0.53, 0.272), radius: 0.085 * U, thickness: 0.012 * U, segments: 16, tubeSegments: 6, rotation: [90, 46, 0], smooth: true, color: '#d8b36c', material: 'gold', bone: 'head' }); }
    },
  },
  // ------------------------------------------------------------------ mushroom
  fungal: {
    about: 'a mushroom: a pale stalk with a mild face under a broad spotted cap (their hat, with a ribbon), a frilled collar',
    skins: ['#efe2cc', '#e8d6d2', '#dfe0cc', '#ecdcc0'],
    person: { height: 1.42, weight: 0.5, muscle: -0.6, features: {}, shape: { ...SHAPE, legs: 0.88, hands: 1.15, noFingers: ['little'] } },
    plan: { headless: true },
    ops(k) {
      const { H, U, skin, male, r } = k, cap = k.accent, dk = mixC(cap, '#22101a', 0.4), gill = mixC(skin, '#b98d78', 0.4), R = male ? 0.74 : 0.86, yb = 0.86;
      k.group('head', U / 40, 1300);
      k.loft('stalk', H(0, -0.5, -0.02), H(0, 1.0, 0), [[0, 0.24, 0.24], [0.3, 0.25, 0.25], [0.55, 0.34, 0.33], [0.8, 0.31, 0.3], [1, 0.24, 0.24]], { bones: ['neck', 'head'] });
      k.ell('nose', H(0, 0.44, 0.345), [0.05, 0.042, 0.05], { blend: 0.03, color: mixC(skin, '#d8917c', 0.4) });
      k.both((s, n) => { k.ell(`cheek${n}`, H(0.17 * s, 0.4, 0.26), [0.1, 0.085, 0.09], { blend: 0.06 }); k.ell(`blush${n}`, H(0.19 * s, 0.4, 0.33), [0.065, 0.045, 0.06], { mode: 'paint', color: mixC(skin, '#d8806f', 0.45) }); k.eye(`eye${n}`, H(0.13 * s, 0.56, 0.305), 0.052, [s * 0.28, 0, 0.96], { white: '#1c1518', iris: '#2b1d1a', lid: skin, lidUp: 1.05 }); });
      k.ell('mouth', H(0, 0.315, 0.33), [0.085, 0.014, 0.05], { mode: 'paint', color: '#8a4a45' });
      k.allow('sp_frill', 'sp_frill2', 'two layers of one ruffle'); const cx = [0, 0.0, -0.02], top = male ? 0.64 : 0.5, prof = [[0.2, 0.02], [R * 0.93, -0.16], [R, -0.15], [R * 1.0, -0.1], [R * 0.9, 0.05], [R * 0.76, 0.2], [R * 0.6, 0.55 * top + 0.02], [R * 0.4, 0.8 * top], [R * 0.2, 0.96 * top], [0, top]], on = (f) => { for (let i = prof.length - 1; i > 3; i--) if (f * R <= prof[i - 1][0]) { const [a, b] = [prof[i], prof[i - 1]], t = (f * R - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * t, norm([-(b[1] - a[1]), b[0] - a[0], 0])]; } return [0, [1, 0, 0]]; };
      k.solid('cap', { kind: 'revolve', from: H(cx[0], yb, cx[2]), to: H(cx[0], yb + 0.5, cx[2]), profile: [[0, 0.02], ...prof].map(([a, b]) => [a * U, (b + (male ? 0 : 0.0)) * U]), segments: 28, smooth: true, color: cap, material: 'gloss', rough: 0.42, bone: 'head' });
      k.solid('gills', { kind: 'revolve', from: H(0, yb, cx[2]), to: H(0, yb + 0.5, cx[2]), profile: [[0.18, 0.0], [R * 0.9, -0.178], [R * 0.95, -0.155], [0.18, 0.03]].map(([a, b]) => [a * U, b * U]), segments: 28, color: gill, material: 'cloth', bone: 'head' });
      // the ribbon lies on the cap where a hat band would be
      const band = (id, r0, y0, r1, y1, c, th) => k.solid(id, { kind: 'revolve', from: H(0, yb, cx[2]), to: H(0, yb + 0.5, cx[2]), profile: [[r0 - 0.03, y0], [r0 + th, y0 + 0.004], [r1 + th, y1], [r1 - 0.03, y1]].map(([a, b]) => [a * U, b * U]), segments: 28, smooth: true, color: c, material: 'cloth', bone: 'head' });
      band('ribbon', R * 0.945, -0.02, R * 0.84, 0.115, dk, 0.012);
      for (let i = 0; i < 13; i++) { const a = i * 2.4 + 0.5, f = 0.16 + 0.58 * ((i * 0.618) % 1), q = f * R, [y, m] = on(f), n = norm([Math.sin(a) * Math.abs(m[0]), Math.abs(m[1]), Math.cos(a) * Math.abs(m[0])]), c = H(Math.sin(a) * q, yb + y, cx[2] + Math.cos(a) * q), w = (0.05 + 0.03 * r()) * U; k.solid(`spot${i}`, { kind: 'cylinder', from: sub(c, scale(n, 0.05 * U)), to: add(c, scale(n, 0.016 * U)), radius: w, tipRadius: w * 0.8, segments: 10, smooth: true, color: '#f4ead8', material: 'cloth', bone: 'head' }); }
      // the frill round the neck
      k.solid('frill', { kind: 'extrude', center: H(0, -0.13, -0.02), rotation: [90, 0, 0], profile: Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * TAU, q = (i % 2 ? 0.5 : 0.43) * U; return [Math.cos(a) * q, Math.sin(a) * q]; }), depth: 0.045 * U, color: '#f6f0e4', material: 'cloth', bone: 'chest' });
      k.solid('frill2', { kind: 'extrude', center: H(0, -0.075, -0.02), rotation: [90, 0, 0], profile: Array.from({ length: 44 }, (_, i) => { const a = (i / 44) * TAU, q = (i % 2 ? 0.42 : 0.36) * U; return [Math.cos(a) * q, Math.sin(a) * q]; }), depth: 0.045 * U, color: '#ece4d4', material: 'cloth', bone: 'neck' });
    },
  },
  // ------------------------------------------------------------------ a tall, graceful star-farer: a human face, a crest for hair
  starborn: {
    about: 'a graceful star-farer: a human face and its expressions, jewel-coloured skin with pale markings, swept ears, bright eyes and a swept-back crest for hair',
    skins: ['#4f8fa8', '#7a5fae', '#b0644a', '#3f8f78', '#5a68b8'], eyes: '#ffc648', sclera: '#f4f0e4', blush: '#8f7fc4',
    person: { height: 1.9, weight: -0.3, muscle: 0.4, hair: 'bald', top: 'bodysuit', topColor: '#23263a', bottom: 'leggings', bottomColor: '#23263a', shoes: 'boots', brows: '#1d2038', variety: 0.6, features: { 'cheek-bones': 0.7, 'nose-scale-horiz': -0.5, 'nose-scale-depth': -0.3, 'eye-scale': 0.2 }, shape: { ...SHAPE, head: 1.12, eyes: 0.9, neck: 1.1 } },
    plan: { face: sculpt({ ears: { dir: [0.35, 0.72, -0.6], len: 0.5, wide: 1.15 } }), tint: (r, c, mix) => { // (pale markings: brow to temple, down the neck, over the shoulders and forearms)
      const ax = Math.abs(r[6]), y = r[7], z = r[8], arm = r[12] > 0.5, pale = c.map((x) => x * 0.42 + 0.56), dot3 = (u, v) => Math.cos(u) * Math.cos(v), sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      let k = 0; if (arm) k = sm(0.35, 0.75, dot3(r[6] * 5.2, y * 5.2)) * sm(2.2, 1.2, y) * 0.8 + sm(0.3, 0.7, dot3(r[6] * 6, y * 6)) * sm(4.3, 5.2, y) * 0.6;
      else if (y > 5.9) { const u = (ax - 0.62) * 0.8 + (y - 7.12) * 0.6, v = (y - 7.12) * 0.8 - (ax - 0.62) * 0.6; k = 0.22 * Math.exp(-((u / 0.34) ** 2) - ((v / 0.16) ** 2)) * sm(0.3, 0.9, z) + 0.3 * Math.exp(-((ax / 0.13) ** 2)) * sm(7.45, 7.9, y) * sm(0.6, 1.2, z); } // (one soft sweep along each cheekbone and up the brow: a face has too few corners for spots)
      else if (y > 3.6) k = sm(0.35, 0.75, dot3(ax * 6.5, y * 6.5 + z)) * sm(0.3, 0.7, ax) * 0.7;
      return mix(y > 7.6 ? mix(c, c.map((x) => x * 0.55), sm(7.75, 8.2, y)) : c, pale, 0.9 * k); } },
    ops(k) { const m = parts(k), { H, U, accent, skin } = k, a = k.given || mixC(skin, '#f2c86a', 0.55), b = mixC(a, skin, 0.55); void accent; const lock = (n, x0, z0, y0, x1, w, c, len) => m.tail(n, 'head', [H(x0 * 0.86, y0 - 0.09, z0 - 0.02), H(x0 * 1.02, y0 + 0.045, z0 - 0.02), H(x0 * 0.8 + x1 * 0.4, 1.12 - Math.abs(x0) * 0.35, z0 - 0.32), H(x1, 0.72, -0.62), H(x1 * 1.15, 0.72 - 0.55 * len, -0.74), H(x1 * 1.05, 0.72 - 1.02 * len, -0.62)], [0.03 * U, 0.075 * U, w * U, w * 0.95 * U, w * 0.62 * U, 0], c, { n: 12, material: 'skin', role: 'hair', flat: 0.55, smooth: true });
      lock('crest', 0, 0.3, 0.93, 0, 0.15, a, 1); k.both((s, n) => { lock('crestb' + n, 0.17 * s, 0.24, 0.9, 0.2 * s, 0.125, b, 0.9); lock('crestc' + n, 0.31 * s, 0.1, 0.8, 0.36 * s, 0.1, a, 0.72); const e = k.onFace(0.14 * s, 7.85); k.solid('gem' + n, { kind: 'sphere', center: e, radius: 0.026 * U, color: a, material: 'gloss', bone: 'head', segments: 8, smooth: true }); }); },
  },
  // (the monsters, in a file of their own)
  ...MONSTERS,
};
export const SPECIES_NAMES = Object.keys(SPECIES);
const lerp3 = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const LID = 0.9, ACCENT = ['#1f6f73', '#7d1f2b', '#5c2a55', '#22355f', '#b5642c', '#2f6a4c'];

// what add_person does without being told, for a species: under the op's own params
export function speciesDefaults(p) {
  const s = SPECIES[p.species], q = { ...s.person }, r = rng('species' + (p.seed ?? 1)), out = { ...q, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v != null)) };
  out.features = { ...q.features, ...p.features }; out.shape = { ...q.shape, ...p.shape };
  for (const k of ['weight', 'muscle', 'proportions', 'variety']) if (p[k] === 0 || p[k] === 0.3 || (k === 'variety' && p[k] === 1)) out[k] = q[k] ?? p[k]; // (left at the op's own default)
  if (p.dress && !p.top) delete out.top;
  if (p.dress && !p.bottom) { delete out.bottom; if (p.legLength == null) delete out.legLength; } // (breeches' length is not a gown's)
  out.skin = p.skin ?? s.skins[Math.floor(r() * s.skins.length)]; if (s.eyes) out.eyes = p.eyes ?? s.eyes;
  return out;
}
// run(op): applies one op to the doc. body: makeBody's; o: the resolved person
export function speciesParts(o, body, run) {
  const s = SPECIES[o.species], D = body.D, T = body.T, P = body.P, by = new Map(body.bones.map((b) => [b.name, b])), near = (x, y, z) => { let b = 0, bd = 1e9; const [v0, v1] = D.meshes.body.v; for (let i = v0; i < v1; i++) { const d = (T[i * 3] - x) ** 2 + (T[i * 3 + 1] - y) ** 2 + (T[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } } return [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]; };
  const chin = near(0, 6, 1.38), crown = near(0, 8.49, 0.5), U = crown[1] - chin[1], z0 = by.get('head').head[2], q = Math.max(0.16, Math.min(1.3, o.tris / 9000)), detail = {}, tris = {}, skinName = o.skin;
  const allowed = [], nm = (n) => `sp_${n}`, k = {
    body, style: body.style, gone: body.style.noFingers || [], tint: s.plan.tint, eyeColor: o.eyes, given: o.accent, U, h: o.height || crown[1], r: rng('sp' + o.seed), skin: skinName, male: o.sex === 'male', accent: o.accent || ACCENT[Math.floor(rng('accent' + o.seed)() * ACCENT.length)],
    H: (x, y, z) => [x * U, chin[1] + y * U, z0 + z * U], J: (b, t = 0) => (t ? by.get(b).tail : by.get(b).head), onFace: (x, y) => { let best = null, bd = 9; const [v0, v1] = D.meshes.body.v; for (let i = v0; i < v1; i++) { if (T[i * 3 + 2] < 0.6) continue; const d = Math.hypot(T[i * 3] - x, T[i * 3 + 1] - y); if (d < bd) { bd = d; best = i; } } return [P[best * 3], P[best * 3 + 1], P[best * 3 + 2]]; },
    both: (f) => { f(1, '.L'); f(-1, '.R'); },
    allow: (a, b, why) => { allowed.push({ op: 'allow_overlap', a, b, why }); },
    group: (g, d, t) => { detail[nm(g)] = d; tris[nm(g)] = Math.round(t * q); },
    shape: (id, sh) => run({ op: 'add_shape', id: nm(id), group: 'sp_head', color: skinName, material: 'skin', ...sh }),
    ell: (id, c, r3, x = {}) => k.shape(id, { kind: 'ellipsoid', center: c, radii: r3.map((v) => v * U), ...(x.bones ? {} : { bone: 'head' }), ...x, ...(x.mode === 'paint' ? {} : { blend: (x.blend ?? 0.06) * U }) }),
    loft: (id, a, b, sec, x = {}) => k.shape(id, { kind: 'loft', from: a, to: b, sections: sec.map(([t, u, v]) => [t, u * U, v * U]), blend: 0.08 * U, ...x }),
    solid: (id, sd) => run({ op: 'add_solid', name: nm(id), ...(o.tris < 5000 && sd.segments ? { ...sd, segments: Math.max(5, Math.round(sd.segments * 0.6)), ...(sd.tubeSegments ? { tubeSegments: 4 } : {}) } : sd) }),
    bone: (n, parent, a, b, role) => { run({ op: 'add_bone', name: nm(n), parent, head: a, tail: b, deform: false, ...(role ? { role } : {}) }); return nm(n); },
    // an eyeball with iris, pupil and glint, and a lid of flesh over the top of it. r: in head heights; d: where it looks
    eye(id, c, r1, d, { white = '#efe9dc', iris = '#5a3b22', pupil = 'round', lid = skinName, lidUp = LID } = {}) {
      const R = r1 * U; d = norm(d); const on = { segments: 12, smooth: true, bone: 'head' };
      k.solid(`${id}`.replace(/(\.[LR])$/, '_ball$1'), { kind: 'sphere', center: c, radius: R, color: white, material: 'gloss', ...on });
      k.solid(id.replace(/(\.[LR])$/, '_iris$1'), { kind: 'sphere', center: add(c, scale(d, R * 0.45)), radius: R * 0.62, color: iris, material: 'gloss', ...on, segments: 10 });
      if (pupil === 'slot') { const x = norm(cross([0, 1, 0], d)); k.solid(id.replace(/(\.[LR])$/, '_pupil$1'), { kind: 'hull', points: [-1, 1].map((q2) => add(add(c, scale(d, R * 0.88)), scale(x, q2 * R * 0.26))), radius: R * 0.24, color: '#120c10', material: 'gloss', ...on, segments: 8 }); }
      else k.solid(id.replace(/(\.[LR])$/, '_pupil$1'), { kind: 'sphere', center: add(c, scale(d, R * 0.76)), radius: R * 0.36, color: '#120c10', material: 'gloss', ...on, segments: 8 });
      k.solid(id.replace(/(\.[LR])$/, '_glint$1'), { kind: 'sphere', center: add(add(c, scale(d, R * 0.97)), [R * 0.24, R * 0.32, 0]), radius: R * 0.13, color: '#ffffff', emissive: '#ffffff', glow: 0.8, material: 'glow', ...on, segments: 6 });
      k.shape(id.replace(/(\.[LR])$/, '_lid$1'), { kind: 'ellipsoid', center: add(add(c, scale(d, -R * 0.12)), [0, R * lidUp, 0]), radii: [R * 1.2, R * 0.6, R * 1.2], bone: 'head', color: lid, blend: R * 0.25 });
    },
  };
  s.ops(k); allowed.forEach(run); run({ op: 'settings', groupDetail: detail, groupTris: tris, unfold: true });
  return k;
}
