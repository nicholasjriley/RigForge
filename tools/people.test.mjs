// add_person: every style, age, garment and hairstyle builds a clean, skinned, animated person.
// Part of `npm test` (--only=people). Alone, six parts that can run at the same time (four together: about a minute):
//   node tools/people.test.mjs core | real | hair | wardrobe | species | monsters | motion      (no word: all)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { replay, OPS, validate, parseColor } from '../core/ops.js';
import { build } from '../core/build.js';
import { Forge } from '../core/forge.js';
import { scaffold } from '../mcp/lite.js';
import { human } from '../core/people/data.js';
import { buildPerson, FACE_NAMES } from '../core/people/person.js';
import { personOptions } from '../core/people/index.js';
import { HAIR } from '../core/people/hair.js';
import { TOPS, OVERS, BOTTOMS, DRESSES } from '../core/people/wear.js';
import { TRIMS, HATS_TALL } from '../core/people/formal.js';
import { SPECIES, SPECIES_NAMES } from '../core/people/species.js';
import { cross, dot, quatRotate, sub } from '../core/math.js';
import { clipSampler, worldPose } from '../core/anim.js';
import { newDefaults } from '../core/defaults.js';
import { posed, looker } from './seen.mjs';
import { NodeIO } from '@gltf-transform/core';

const err = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
const P = (o = {}) => ({ op: 'add_person', ...o });
const make = (o) => buildPerson(personOptions(validate('add_person', P(o))), parseColor);

// of the points of garment `lo` that have `hi` near (5 cm straight out, 2 cm straight in), how many have all of it on the inside
function comesThrough(r, lo, hi) {
  const [A, B] = [lo, hi].map((n) => r.parts.find((p) => p.name === n)), v3 = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], tris = [];
  for (let t = 0; t < B.indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => v3(B.positions, B.indices[t + k])), u = sub(b, a), v = sub(c, a), x = cross(u, v), l = Math.hypot(...x); if (l > 1e-12) tris.push({ a, u, v, x: x.map((e) => e / l) }); }
  let past = 0, n = 0;
  for (let i = 0; i < A.positions.length / 3; i++) {
    const q = v3(A.positions, i), m = v3(A.normals, i); if (q[1] > r.height * 0.78 || q[0] * m[0] + q[2] * m[2] < 0) continue; // (not the collar, not a lining: that faces in)
    let best = -Infinity;
    for (const { a, u, v, x } of tris) {
      const d = dot(x, m); if (d < 0.3) continue; const s = dot(sub(a, q), x) / d; if (s < -0.02 || s > 0.05 || s <= best) continue;
      const p = sub(q.map((e, k) => e + m[k] * s), a), uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), pu = dot(p, u), pv = dot(p, v), D = uu * vv - uv * uv, g = (vv * pu - uv * pv) / D, h = (uu * pv - uv * pu) / D;
      if (g >= 0 && h >= 0 && g + h <= 1) best = s;
    }
    if (best > -Infinity) { n++; if (best < -0.0005) past++; }
  }
  return { past, n };
}

export async function runPeopleTests(ok, part) {
const on = (x) => !part || part === x;
if (on('core')) {
// the packed body data: whole, closed under its own numbers, weights sum to one
{
  const D = human(); let bad = 0, sum = 0;
  for (const q of D.quads) if (!(q >= 0 && q < D.n)) bad++;
  for (let i = 0; i < D.nMesh; i++) { let s = 0; for (let k = 0; k < 4; k++) s += D.ww[i * 4 + k]; if (Math.abs(s - 255) > 3) sum++; }
  ok(!bad && !sum && D.names.length > 200, `data: ${bad} bad indices, ${sum} bad weight sums, ${D.names.length} targets`);
}
}
// every number finite, every normal a unit, every weight set sums to one, nothing under the floor or over the budget
function sound(r, label, budget) {
  let nan = 0, nrm = 0, low = 0;
  for (const p of r.parts) {
    for (const v of p.positions) if (!Number.isFinite(v)) nan++;
    for (let i = 0; i < p.normals.length; i += 3) { const l = Math.hypot(p.normals[i], p.normals[i + 1], p.normals[i + 2]); if (!(Math.abs(l - 1) < 0.02)) nrm++; }
    for (let i = 1; i < p.positions.length; i += 3) low = Math.min(low, p.positions[i]);
    for (const i of p.indices) if (!(i < p.positions.length / 3)) nan++;
  }
  ok(!nan && nrm < 20 && low > -0.02, `${label}: ${nan} bad numbers, ${nrm} bad normals, lowest ${low.toFixed(3)}`);
  if (budget) ok(r.tris < budget * 1.12, `${label}: ${r.tris} tris for a budget of ${budget}`);
}
if (on('core')) {
for (const [style, budget] of [['natural', 16000], ['stylised', 13000], ['lowpoly', 1800]]) for (const [age, sex] of [[5, 'female'], [30, 'male'], [80, 'female']]) sound(make({ style, age, sex, seed: age }), `${style} ${age} ${sex}`, budget);
for (const [weight, muscle] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) sound(make({ weight, muscle, seed: 2, sex: 'male', tris: 6000 }), `weight ${weight} muscle ${muscle}`);
{ const a = make({ seed: 'ann', tris: 3000 }), b = make({ seed: 'ann', tris: 3000 }), c = make({ seed: 'bob', tris: 3000 });
  ok(JSON.stringify(a.parts.map((p) => [...p.positions])) === JSON.stringify(b.parts.map((p) => [...p.positions])), 'the same seed is the same person');
  ok(a.parts[0].positions.join() !== c.parts[0].positions.join(), 'another seed is another person'); }
for (const height of [1.2, 1.75, 2.1]) { const r = replay([P({ height, seed: 3, hair: 'bald', shoes: 'barefoot' })]); ok(Math.abs((r.results?.[0]?.height ?? height) - height) < 0.02, `height ${height}: ${r.results?.[0]?.height}`); }
}
if (on('real')) { // style 'real': groomed, with what web/people.js needs in the GLB; the other styles carry none of it
  const json = (g) => JSON.parse(Buffer.from(g).subarray(20, 20 + Buffer.from(g).readUInt32LE(12))), attrs = (j) => new Set(j.meshes.flatMap((m) => m.primitives.flatMap((p) => Object.keys(p.attributes))));
  for (const o of [{ age: 9, hair: 'pigtails', freckles: 0.7 }, { age: 46, sex: 'male', beard: 'stubble', hair: 'side_part', over: 'jacket' }, { age: 70, hair: 'bald', beard: 'beard', sex: 'male', gloves: '#443322' }, { age: 30, dress: 'gown', hair: 'long', ancestry: 'african' }]) sound(make({ style: 'real', seed: 9, ...o }), `real ${JSON.stringify(o)}`, 30000);
  const m = make({ style: 'real', age: 46, sex: 'male', beard: 'beard', seed: 23 }), F = m.look, eye = m.bones.find((b) => b.name === 'eye.L').head;
  ok(Math.abs(F.eye[1] - eye[1]) < 0.004 && Math.abs(F.span - eye[0]) < 0.004, `real: the eyes are where the bones are (${F.eye}, ${eye})`);
  ok(F.nose[1] < -0.6 && F.nose[1] > -2.2 && F.nose[2] > 1 && F.lip[1] < F.nose[1] && Math.abs(F.lip[0]) < 0.1, `real: nose ${F.nose} above lips ${F.lip}`);
  ok(F.brow.length === 5 && F.brow.every((b, i) => b[1] > F.eye[1] && (!i || b[0] > F.brow[i - 1][0])), 'real: the brow line runs outwards above the eyes');
  ok(['skin', 'hair', 'beard'].every((n) => m.parts.find((p) => p.name === n)?.edge?.every((v) => v >= 0 && v <= 1)) && m.parts.some((p) => p.name === 'brows'), 'real: edges on skin, hair and beard, brows apart');
  const plain = new Forge('r_plain', { ops: [P({ style: 'natural', seed: 23 })] }), real = new Forge('r_real', { ops: [P({ style: 'real', seed: 23, freckles: 0.4 })] }), a = json(await plain.glb()), b = json(await real.glb()), big = json(await real.glb({}, { scale: 2 }));
  ok(!a.scenes[0].extras?.people && !attrs(a).has('_EDGE'), 'natural: nothing new in its GLB'); ok(b.scenes[0].extras.people.freckles === 0.4 && attrs(b).has('_EDGE') && !b.materials.some((x) => /^glow/.test(x.name)), 'real: the GLB carries the face, the edges and no painted eye sparkle');
  ok(Math.abs(big.scenes[0].extras.people.span - 2 * b.scenes[0].extras.people.span) < 1e-6 && big.scenes[0].extras.people.scale === 2, 'real: export scale reaches the face measurements');
  const baked = new Forge('r_bake', { ops: [P({ style: 'real', seed: 23 }), { op: 'settings', textures: 'bake' }] }); ok((await baked.check({ flex: false })).problems.some((p) => p.code === 'person-look'), 'real + bake: check says the look is lost');
  ok(/freckles must be/.test(err(() => replay([P({ style: 'real', freckles: 3 })]))), 'freckles has limits');
}
if (on('hair')) for (const hair of Object.keys(HAIR)) sound(make({ hair, seed: 4, tris: 4000 }), `hair ${hair}`);
if (on('wardrobe')) {
  for (const top of Object.keys(TOPS)) for (const sex of ['female', 'male']) sound(make({ top, sex, seed: 5, tris: 4000, weight: sex === 'male' ? 0.8 : -0.3 }), `top ${top} ${sex}`);
  for (const bottom of Object.keys(BOTTOMS)) sound(make({ bottom, seed: 6, tris: 4000 }), `bottom ${bottom}`);
  for (const dress of Object.keys(DRESSES)) sound(make({ dress, seed: 7, tris: 4000 }), `dress ${dress}`);
  for (const over of Object.keys(OVERS)) sound(make({ over, seed: 8, tris: 4000 }), `over ${over}`);
}
if (on('species')) {
  // formal wear: every trim and tall hat adds something, on both sexes; a wrong name lists the right one
  const plain = Object.fromEntries(['female', 'male'].map((sex) => [sex, make({ sex, seed: 12, tris: 4000, top: 'shirt', over: 'tailcoat', bottom: 'trousers', hair: 'short' })]));
  for (const sex of ['female', 'male']) for (const t of Object.keys(TRIMS)) { const r = make({ sex, seed: 12, tris: 4000, top: 'shirt', over: 'tailcoat', bottom: 'trousers', hair: 'short', trims: [t] }); sound(r, `trim ${t} ${sex}`); ok(r.parts.length > plain[sex].parts.length, `trim ${t} ${sex} is there`); }
  for (const hat of Object.keys(HATS_TALL)) sound(make({ hat, seed: 13, tris: 4000, hair: 'long' }), `hat ${hat}`);
  sound(make({ sex: 'male', seed: 14, waistcoat: '#f4f2ea', gloves: '#ffffff', over: 'tailcoat' }), 'waistcoat and gloves'); sound(make({ sex: 'female', seed: 14, dress: 'evening', gloves: '#ffffff', longGloves: true }), 'long gloves');
  ok(/did you mean 'bow_tie'/.test(err(() => make({ trims: ['bowtie'] }))), 'a wrong trim says the close one');
}
if (on('species') || on('monsters')) {
  // species: each builds clean on both sexes, keeps the person's skeleton and clips, and is replaced whole when the op is run again
  for (const [i, species] of SPECIES_NAMES.entries()) { if (part && (i < SPECIES_NAMES.length / 2) !== (part === 'species')) continue;
    const sex = i % 2 ? 'male' : 'female', fg = new Forge(`sp_${species}`, { ops: [P({ species, sex, seed: 20 + i })] }), c = await fg.check({ flex: false });
    ok(!c.problems.some((p) => p.level === 'error' || p.code === 'z-fight-faces'), `species ${species} ${sex}: ${c.problems.map((p) => `${p.code} ${p.msg.slice(0, 160)}`).join(' | ')}`);
    const s = replay([P({ species, sex: sex === 'male' ? 'female' : 'male', seed: 40 + i })]).state, names = JSON.stringify(s.bones); ok(['hips', 'chest', 'head', 'hand.L', 'hand.R', 'foot.L'].every((b) => names.includes(`"${b}"`)), `species ${species}: the person's bones`);
    const again = replay([P({ species, seed: 3 }), P({ seed: 3 })]).state; ok(!again.solids.some((q) => q.name.startsWith('sp_')) && !again.shapes.some((q) => String(q.id).startsWith('sp_')), `species ${species} to human leaves no parts behind`);
    ok(SPECIES[species].about.length > 20, `species ${species} says what it is`);
  }
}
if (on('monsters')) {
  // horns and tails are one skin each, not a stack of pieces; a tail's skin rides its whole chain of bones
  for (const [species, horns, tail] of [['demon', 2, true], ['minotaur', 2, true], ['imp', 2, true], ['kobold', 2, true], ['gnoll', 0, true], ['satyr', 2, true]]) {
    const { solids } = replay([P({ species, style: 'lowpoly', seed: 5 })]).state, tubes = solids.filter((q) => q.csg.prim?.kind === 'tube'), t = tubes.filter((q) => /tail/.test(q.name)), h = tubes.filter((q) => /horn/.test(q.name) && !/ring/.test(q.name));
    if (tail) ok(t.length === 1 && t[0].bones?.length >= 2, `${species}: one skin for the whole tail (${t.length} parts)`); ok(h.length >= horns, `${species}: a horn is one tube (${h.length})`);
  }
  // hands: four fingers and a thumb each, skinned along their own bones, so they can close round a handle
  for (const species of ['goblin', 'orc', 'ogre', 'kobold', 'demon', 'ghoul', 'troll']) { const { solids } = replay([P({ species, style: 'lowpoly', seed: 5 })]).state; for (const sd of ['L', 'R']) { const d = solids.filter((q) => q.csg.prim?.kind === 'tube' && new RegExp(`digit_(index|middle|ring|little|thumb).*${sd}$`).test(q.name)); ok(d.length === 5 && d.every((q) => q.bones?.length === 3), `${species}: five digits on hand ${sd} (${d.length})`); } }
  // the tube itself: closed, bends as one piece, and says what is wrong
  { const bones = [1, 2, 3].map((i) => ({ op: 'add_bone', name: `t${i}`, head: [0, 0, (i - 1) * 0.2], tail: [0, 0, i * 0.2], parent: i > 1 ? `t${i - 1}` : undefined })), T = (x = {}) => ({ op: 'add_solid', name: 'tail', kind: 'tube', points: ['t1.head', 't2.head', 't3.head', 't3.tail'], radii: [0.05, 0.04, 0.03, 0], bones: ['t1', 't2', 't3'], color: '#884422', ...x });
    const fg = new Forge('tube', { ops: [...bones, T()] }), c = await fg.check({ flex: false }); ok(!c.problems.some((p) => p.level === 'error'), `a tube on three bones builds clean: ${c.problems.map((p) => p.code).join(' ')}`);
    for (const [x, re] of [[{ radii: [0.05, 0.04] }, /one per point/], [{ radii: [0.05, 0, 0.03, 0] }, /only the last/], [{ sides: 2 }, /3\.\.64/], [{ tipFrom: 0.5 }, /goes with tipColor/], [{ kind: 'sphere', center: [0, 0, 0], points: undefined, radius: 0.1, bones: undefined, bone: 't1' }, /tube solids/]]) ok(re.test(err(() => replay([...bones, T(x)]))), `tube: ${JSON.stringify(x).slice(0, 60)} is explained: ${err(() => replay([...bones, T(x)])).slice(0, 120)}`); }
  // blades, straps and rims: the same tube with a profile. The scythe is the guide's own example
  { const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, blade = { op: 'add_solid', name: 'blade.L', kind: 'tube', profile: 'blade', points: [[0.05, 0.84, 0], [0.05, 0.88, 0.2], [0.05, 0.86, 0.4], [0.05, 0.76, 0.58], [0.05, 0.6, 0.72]], radii: [[0.009, 0.08], [0.009, 0.075], [0.009, 0.06], [0.009, 0.04], 0], front: '-y', color: '#787f8d', edgeColor: '#cfe4ee', bone: 'root' };
    const made = async (ops) => { const { state } = replay([root, ...ops]), m = await build(state); return { state, m, p: Object.fromEntries(m.parts.map((q) => [q.name, q])) }; }, hues = (q) => new Set(Array.from({ length: q.indices.length / 3 }, (_, t) => [0, 1, 2].map((i) => q.colors[q.indices[t * 3] * 3 + i].toFixed(2)).join())).size;
    const cloud = (q, sx = 1) => [...new Set(Array.from({ length: q.positions.length / 3 }, (_, i) => [sx * q.positions[i * 3], q.positions[i * 3 + 1], q.positions[i * 3 + 2]].map((x) => (Math.round(x * 1e4) / 1e4 + 0).toFixed(4)).join()))].sort().join(';');
    const a = await made([{ ...blade, mirror: true }]); ok(a.p['blade.L'] && a.p['blade.R'] && !a.m.warnings.length, `a scythe blade is one part a side: ${a.m.warnings.join(' ')}`); ok(hues(a.p['blade.L']) === 2 && hues(a.p['blade.R']) === 2, 'its edge has a colour of its own, on the mirrored one too'); ok(cloud(a.p['blade.L']) === cloud(a.p['blade.R'], -1), 'the mirrored blade is the mirror image');
    const lo = Math.min(...Array.from({ length: a.p['blade.L'].positions.length / 3 }, (_, i) => (a.p['blade.L'].positions[i * 3 + 2] < 0.02 ? a.p['blade.L'].positions[i * 3 + 1] : 9))); ok(Math.abs(lo - 0.76) < 0.012, `the edge lies one width toward front (${lo.toFixed(3)})`);
    const rim = await made([{ op: 'add_solid', name: 'rim', kind: 'tube', closed: true, points: [[0.3, 0, 0], [0, 0.4, 0], [-0.3, 0, 0], [0, -0.4, 0]], radii: [0.02, 0.02, 0.02, 0.02], color: '#aa8833', bone: 'root' }]); { const q = rim.p.rim, e = new Map(), at = (v) => [0, 1, 2].map((k) => q.positions[v * 3 + k].toFixed(5)).join(); for (let t = 0; t < q.indices.length; t += 3) for (let k = 0; k < 3; k++) { const x = at(q.indices[t + k]), y = at(q.indices[t + (k + 1) % 3]), id = x < y ? x + '|' + y : y + '|' + x; e.set(id, (e.get(id) || 0) + 1); } ok([...e.values()].every((n) => n === 2) && new Set([...e.keys()].flatMap((k) => k.split('|'))).size - e.size + q.indices.length / 3 === 0, 'closed: a watertight ring with a hole through it'); }
    const strap = { op: 'add_solid', name: 'strap', kind: 'tube', profile: 'strap', points: [[0, 0, 0.1], [0, 0.3, 0.12], [0, 0.4, 0], [0, 0.3, -0.12], [0, 0, -0.1]], radii: [0, 0, 0, 0, 0].map(() => [0.03, 0.006]), front: [[0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 0, -1], [0, 0, -1]], bones: ['root', 'root', 'top', 'root', 'root'], color: '#553311' }, s = await made([{ op: 'add_bone', name: 'top', head: [0, 0.35, 0], tail: [0, 0.5, 0], parent: 'root' }, strap]), q = s.p.strap; ok(q && !s.m.warnings.length, 'a strap over a shoulder: a front per point, a bone that comes twice');
    for (const [x, re] of [[{ closed: true, bones: ['root'], bone: undefined, radii: [0.1, 0.1, 0.1, 0.1, 0.1] }, /rides one bone/], [{ profile: 'knife' }, /blade/], [{ front: 'up' }, /front/], [{ edgeColor: 'nocolour' }, /colou?r/i]]) { const e = err(() => replay([root, JSON.parse(JSON.stringify({ ...blade, ...x }))])); ok(re.test(e), `blade: ${JSON.stringify(x).slice(0, 50)} is explained: ${e.slice(0, 100)}`); }
    // check names a curve built of pieces, and the op it gives is that curve in one skin
    const arc = Array.from({ length: 8 }, (_, i) => [0.3 * Math.cos(i * 0.35), 0.3 * Math.sin(i * 0.35), 0]), bits = arc.slice(1).map((p, i) => ({ op: 'add_solid', name: `horn_${i}`, kind: 'cone', from: arc[i], to: p, radius: 0.04 - i * 0.005, tipRadius: 0.035 - i * 0.005, color: '#ddccaa', bone: 'root' })), seg = async (ops) => (await new Forge('seg', { ops: [root, ...ops] }).check({ flex: false })).problems.find((p) => p.code === 'segmented-curve');
    const h = await seg(bits); ok(h?.severity === 'info' && /7 pieces/.test(h.msg) && h.fix?.kind === 'tube' && h.fix.points.length === 8, `check: segmented-curve on seven cones: ${h?.msg?.slice(0, 80)}`); if (h) ok(!(await seg([h.fix])), 'its fix builds, and is quiet');
    ok(!(await seg(Array.from({ length: 6 }, (_, i) => ({ op: 'add_solid', name: `rail_${i}`, kind: 'cylinder', from: [i * 0.2, 0, 0], to: [(i + 1) * 0.2, 0, 0], radius: 0.02, bone: 'root' })))), 'a straight row is left alone'); }
  ok(/did you mean 'fungal'/.test(err(() => replay([P({ species: 'fungle' })]))) || /one of human/.test(err(() => replay([P({ species: 'fungle' })]))), 'a wrong species lists the names');
  ok(/adult/.test(err(() => replay([P({ species: 'moth', age: 9 })]))), 'species are adults');
}
if (on('wardrobe')) for (const [lo, hi, o] of [ // worn over, never through (each of these came through before layers.js)
  ['top', 'over', { style: 'natural', sex: 'male', top: 'hoodie', bottom: 'shorts', over: 'jacket', weight: -1, seed: 25 }],
  ['bottom', 'over', { style: 'natural', age: 16, top: 'hoodie', bottom: 'long_skirt', over: 'coat', seed: 34 }],
  ['top', 'over', { style: 'lowpoly', sex: 'male', top: 'sweater', bottom: 'jeans', over: 'coat', seed: 14 }]]) {
  const r = make({ ...o, hair: 'bald' }), u = comesThrough(r, lo, hi); ok(u.n > 40 && u.past <= u.n * 0.06, `${o.style} ${o.over} over ${lo}: ${u.past} of ${u.n} points come through`);
}
if (on('wardrobe')) { // the same in motion, at few triangles: cm2 of sweater seen lying on the coat, from around the shoulders
  const person = await posed([P({ style: 'stylised', age: 62, sex: 'male', weight: 0.3, beard: 'beard', top: 'sweater', over: 'coat', bottom: 'trousers', shoes: 'boots', seed: 12, tris: 6800 }), { op: 'gesture', kind: 'shrug' }]);
  for (const [clip, t] of [['shrug', 0.8], ['walk', 0.3], ['idle', 0]]) {
    const look = looker(person.at(clip, t)), S = 0.004; let cm2 = 0;
    for (const yaw of [0, 50, -50, 180]) for (let i = -75; i <= 75; i++) for (let j = -60; j <= 25; j++) {
      const a = yaw * Math.PI / 180, q = 0.5, d = [-Math.sin(a) * Math.cos(q), -Math.sin(q), -Math.cos(a) * Math.cos(q)], c = Math.cos(a), s = Math.sin(a);
      const h = look([c * i * S + s * Math.cos(q) * 2, 1.45 + j * S + Math.sin(q) * 2, -s * i * S + c * Math.cos(q) * 2], d); if (h?.part !== 'top' || h.back || (h.point[2] > 0.1 && Math.abs(h.point[0]) < 0.1)) continue; // (not along the open front: there it lies beside the coat's edge)
      const u = look(h.point.map((x, k) => x + d[k] * 1e-4), d); if (u && /^over/.test(u.part) && !u.back && u.d < 0.02) cm2 += S * S * 1e4;
    }
    ok(cm2 < 4.5, `${clip}: ${cm2.toFixed(1)} cm2 of the sweater comes through the coat`);
  }
}
if (on('wardrobe')) { // and nothing under a coat is left out that its opening shows: a vest hangs clear of the shirt below the bust
  const look = looker((await posed([P({ style: 'natural', sex: 'female', top: 'tee', over: 'vest', bottom: 'skirt', seed: 5 })])).at()); let bare = 0, seen = 0;
  for (const yaw of [0, 20, -20]) for (let i = -10; i <= 10; i++) for (let j = 0; j < 60; j++) { const a = yaw * Math.PI / 180, h = look([Math.sin(a) * 2 + Math.cos(a) * i * 0.004, 1.0 + j * 0.004, Math.cos(a) * 2 - Math.sin(a) * i * 0.004], [-Math.sin(a), 0, -Math.cos(a)]); if (h?.part === 'top') seen++; if (h && (h.part === 'skin' || (h.back && !/^over/.test(h.part)))) bare++; }
  ok(seen > 300 && bare <= 3, `the opening of a vest shows the shirt (${seen}), not skin or a hole (${bare})`);
}
if (on('motion')) {
  // (the foot is planted while it lies flat; after that it peels up over its toes)
  const KINDS = ['idle', 'walk', 'run', 'stroll', 'turn'];
  ok(newDefaults([P()])[0].motion === 2 && newDefaults([P({ motion: 1 })])[0].motion === 1, 'new people get motion 2');
  for (const o of [{ age: 30 }, { age: 30, sex: 'male', weight: 0.9 }, { age: 6 }, { age: 80 }, ...SPECIES_NAMES.map((species) => ({ age: 30, species }))]) {
    const { state } = replay([P({ seed: 3, motion: 2, clips: KINDS, ...o })]), by = new Map(state.bones.map((b) => [b.name, b])), who = o.species || JSON.stringify(o), bad = [];
    for (const c of state.clips) {
      const s = clipSampler(c, state.bones), N = 40, moved = new Set(), last = {}, v = (c.ground?.speed || 0) * s.duration / N; let low = 9, slip = 0, gap = 0, first;
      for (let i = 0; i <= N; i++) {
        const pose = s.fn((s.duration * i) / N), W = worldPose(state.bones, pose); first ||= W; for (const [n, q] of [...Object.entries(pose.rot), ...Object.entries(pose.quats || {})]) if ([q].flat().slice(0, 3).some((x) => Math.abs(x) > 1e-4)) moved.add(n);
        if (i === N) for (const [n, q] of W) gap = Math.max(gap, Math.hypot(...sub(q.p, first.get(n).p)));
        for (const sd of ['L', 'R']) { const f = by.get(`foot.${sd}`), t = by.get(`toes.${sd}`), at = (b, p) => { const w = W.get(b.name); return quatRotate(w.q, sub(p, b.head)).map((x, k) => x + w.p[k]); };
          for (const [k, p] of [['heel', at(f, [f.head[0], 0, f.head[2] - 0.5 * (t.head[2] - f.head[2])])], ['ball', at(f, [t.head[0], 0, t.head[2]])]]) { low = Math.min(low, p[1]); const was = last[sd + k]; if (was && was[1] < 0.0015 && p[1] < 0.0015 && c.name !== 'turn' && (k === 'heel' || last[`${sd}heel`][1] < 0.0015)) slip = Math.max(slip, Math.abs(p[2] - was[2] + v)); last[sd + k] = p; } }
      }
      const parts = state.bones.filter((b) => b.name.startsWith('sp_') && b.role), still = [...parts, ...state.bones.filter((b) => b.role === 'finger')].filter((b) => !moved.has(b.name)).map((b) => b.name);
      if (low < -0.002) bad.push(`${c.name}: a sole ${Math.round(-low * 1000)} mm under the floor`); if (slip > 0.001) bad.push(`${c.name}: a planted foot slides ${(slip * 1000).toFixed(1)} mm a frame`); if (gap > 1e-4) bad.push(`${c.name}: the loop jumps ${(gap * 1000).toFixed(1)} mm`); if (still.length) bad.push(`${c.name}: ${still.slice(0, 4).join(', ')} never move`);
    }
    ok(!bad.length, `${who} moves: ${bad.join('; ')}`);
  }
  // hands: slack when they hang, a pointing finger when raised, closed round a handle
  { const s = replay([P({ motion: 2 }), { op: 'gesture', kind: 'point', name: 'pt' }, { op: 'hand_clip', into: 'walk', pose: 'grip', radius: 0.015, hands: ['hand.R'] }]).state, at = (n, t) => { const c = s.clips.find((x) => x.name === n), m = clipSampler(c, s.bones); return m.fn(m.duration * t).rot; };
    const a = at('pt', 0.5), z = at('pt', 0), g = at('walk', 0.3); ok(a['index1.R'] < -5 && a['middle2.R'] > 60 && z['middle2.R'] > 20 && z['middle2.R'] < 50, `point: index ${a['index1.R']}, middle ${a['middle2.R']}, at ease ${z['middle2.R']}`);
    ok(g['middle2.R'] > 45 && Math.abs(g['middle2.L'] - 33) < 15 && s.sockets.some((q) => q.name === 'grip.R'), `grip in the walk: ${g['middle2.R']}, other hand ${g['middle2.L']}`);
    const f = (r) => replay([P({ motion: 2 }), { op: 'hand_clip', name: 'g', pose: 'grip', radius: r }]).state.clips.find((c) => c.name === 'g').keys['middle2.R'][0][1]; ok(f(0.01) > f(0.03) + 10, `a thin handle closes the hand further: ${f(0.01)}, ${f(0.03)}`); }
  // a saved person stays as it was
  { const s = replay([P({ seed: 3 })]).state; ok(!s.bones.some((b) => b.slack) && s.clips.every((c) => c.motion == null && c.amount === (c.name === 'walk' ? 0.74 : 1)), 'without motion the old clips stay'); }
  ok(/no clip 'jog'/.test(err(() => replay([P({ motion: 2, clips: ['jog'] })]))), 'an unknown clip is named');
}
if (!on('core')) return;
// what it refuses, and what it says
ok(/one of natural\|real\|stylised\|lowpoly/.test(err(() => replay([P({ style: 'cartoon' })]))), 'a wrong style lists the styles');
ok(/Close: .*nose-scale-vert/.test(err(() => replay([P({ features: { 'nose-size': 1 } })]))), 'a wrong slider lists the close ones');
ok(/always dressed/.test(err(() => replay([P({ age: 9, top: 'none' })]))) && /always dressed/.test(err(() => replay([P({ age: 17, bottom: 'none' })]))), 'under 18: always dressed');
ok(/adult/.test(err(() => replay([P({ age: 15, bust: 0.5 })]))) && /too young/.test(err(() => replay([P({ age: 12, beard: 'beard' })]))), 'under 18: no adult body sliders');
for (const f of ['buttocks-volume', 'stomach-pregnant']) ok(/adult/.test(err(() => replay([P({ age: 17, features: { [f]: 0.5 } })]))) && !err(() => replay([P({ age: 18, features: { [f]: 0.5 } })])), `under 18: ${f} is refused`);
for (const o of [{ sex: 'female', top: 'none' }, { sex: 'female', bottom: 'none' }, { sex: 'male', bottom: 'none' }]) { const cl = make({ ...o, tris: 4000 }).parts.map((p) => p.name); ok(cl.includes(o.top ? 'top' : 'bottom'), `${JSON.stringify(o)} keeps underwear: ${cl}`); }
ok(/not made of shapes/.test(err(() => replay([P(), { op: 'edit_shape', id: 'head', set: { color: '#ff0000' } }]))), 'edit_shape on a person says how to change one');
// the whole pipeline: gestures, hands, sockets, gear, a clean check, a GLB with morphs, skin and clips
{
  const fg = new Forge('people_t', { ops: [P({ seed: 9, hair: 'bob', expression: { smile: 0.5 } }), { op: 'gesture', kind: 'wave' }, { op: 'gesture', kind: 'talk' }, { op: 'hand_clip', name: 'grab', pose: 'fist' }, { op: 'template_sockets' },
    { op: 'add_solid', name: 'badge', kind: 'box', center: [0.08, 1.2, 0.2], size: [0.05, 0.05, 0.02], bone: 'chest', color: '#ffcc33' }] });
  const r = await fg.check({}), warn = r.problems.filter((p) => p.severity !== 'info');
  ok(r.score >= 95 && !warn.length, `check ${r.score}: ${warn.map((p) => p.msg.slice(0, 160)).join(' ; ')}`);
  const root = (await new NodeIO().readBinary(await fg.glb())).getRoot(), names = new Set(root.listMeshes().flatMap((m) => m.getExtras().targetNames || []));
  ok(FACE_NAMES.every((f) => names.has(f)), `GLB blend shapes: ${[...names]}`);
  ok(['idle', 'walk', 'wave', 'talk', 'grab'].every((c) => root.listAnimations().some((a) => a.getName() === c)) && root.listSkins().length === 1, 'GLB clips and one skin');
  ok(root.listAnimations().some((a) => a.listChannels().some((c) => c.getTargetPath() === 'weights')), 'idle blinks in the GLB');
}
{ const b = await build(replay([P({ seed: 5, style: 'lowpoly' }), { op: 'settings', style: 'faceted' }]).state); ok(b.stats.tris > 1000, `a person in a faceted doc is still there: ${b.stats.tris}`); }
// a prop made in its own doc goes into the person's hand
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ppl-')), keep = process.env.RF_MODELS; process.env.RF_MODELS = tmp;
  try {
    fs.writeFileSync(path.join(tmp, 'p_ball.rig.json'), JSON.stringify({ ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_solid', name: 'ball', kind: 'box', center: [0, 0.05, 0], size: [0.1, 0.1, 0.1], bone: 'root' }] }));
    fs.writeFileSync(path.join(tmp, 'p_kid.rig.json'), JSON.stringify({ ops: [P({ age: 9 })] }));
    const s = replay([P({ seed: 5 }), { op: 'template_sockets' }, { op: 'include', doc: 'p_ball', socket: 'grip.R' }]).state;
    ok(s.person && s.solids.length === 1, `include on a person: ${s.solids.length} solids`);
    ok(/other way round/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'include', doc: 'p_kid' }]))), 'a person inside another model is refused, with the way that works');
  } finally { if (keep === undefined) delete process.env.RF_MODELS; else process.env.RF_MODELS = keep; fs.rmSync(tmp, { recursive: true, force: true }); }
}
// new_model and the guide lead here
{ const s = scaffold('ann', { type: 'person', size: [0.6, 1.7, 0.4] }).ops[0], w = scaffold('x', { type: 'old woman' }).ops[0]; ok(s.op === 'add_person' && s.height === 1.7 && w.age > 60 && w.sex === 'female' && scaffold('g', { type: 'goblin' }).ops[0].op === 'new_skeleton', `new_model person -> ${JSON.stringify(s)}`); }
ok(OPS.add_person.summary.includes('ANY person'), 'the op says when to use it');
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/people.test.mjs')) {
  let fail = 0, n = 0;
  await runPeopleTests((c, m) => { n++; if (!c) { fail++; console.log('FAIL', m); } }, process.argv[2]);
  console.log(fail ? `${fail} of ${n} FAILED` : `people ${process.argv[2] || ''}: all ${n} ok`);
  process.exit(fail ? 1 : 0);
}
