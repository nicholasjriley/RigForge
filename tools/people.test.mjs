// add_person: every style, age, garment and hairstyle builds a clean, skinned, animated person.
// Part of `npm test` (--only=people). Alone, three parts that can run at the same time (about 20 s each):
//   node tools/people.test.mjs core | hair | wardrobe      (no word: all)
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
import { cross, dot, sub } from '../core/math.js';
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
if (on('hair')) for (const hair of Object.keys(HAIR)) sound(make({ hair, seed: 4, tris: 4000 }), `hair ${hair}`);
if (on('wardrobe')) {
  for (const top of Object.keys(TOPS)) for (const sex of ['female', 'male']) sound(make({ top, sex, seed: 5, tris: 4000, weight: sex === 'male' ? 0.8 : -0.3 }), `top ${top} ${sex}`);
  for (const bottom of Object.keys(BOTTOMS)) sound(make({ bottom, seed: 6, tris: 4000 }), `bottom ${bottom}`);
  for (const dress of Object.keys(DRESSES)) sound(make({ dress, seed: 7, tris: 4000 }), `dress ${dress}`);
  for (const over of Object.keys(OVERS)) sound(make({ over, seed: 8, tris: 4000 }), `over ${over}`);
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
if (!on('core')) return;
// what it refuses, and what it says
ok(/one of natural\|stylised\|lowpoly/.test(err(() => replay([P({ style: 'cartoon' })]))), 'a wrong style lists the styles');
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
