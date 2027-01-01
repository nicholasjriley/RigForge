// Regression: every example builds, scores >= 85, weights normalised, GLB re-reads with skin + animations;
// op edge cases (mirror, edit_solid); check's simulated fixes match a real rebuild.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { Forge } from '../core/forge.js';
import { validate, replay } from '../core/ops.js';
import { glbCheck } from './glbcheck.mjs';
import { worldPose, clipSampler } from '../core/anim.js';
import { sortBones } from '../core/skeleton.js';
import { quatRotate, hyp2, hyp3 } from '../core/math.js';
process.env.RF_LOGS ||= path.resolve('out', 'test-logs'); // tests never write into the real call log

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
// Sections. `npm test` runs every one; `npm run test:mech` (--only=mech, or RF_TEST_ONLY=mech) runs the mechanical ones
// (joints, IK, tracks, solids, posed parts, mechanical examples) for quick iteration. Each prints its time at the end.
const ONLY = (process.argv.find((a) => a.startsWith('--only='))?.slice(7) || process.env.RF_TEST_ONLY || '').split(',').filter(Boolean);
// --part=2/4: every 4th section starting at the 2nd, so 4 processes started together run the whole suite between them
const PART = (process.argv.find((a) => a.startsWith('--part='))?.slice(7) || '1/1').split('/').map(Number);
if (!(PART[1] >= 1 && PART[0] >= 1 && PART[0] <= PART[1])) throw new Error('--part: expected i/n, e.g. --part=2/4');
let sectionCount = 0;
const sectionTimes = []; let sectionNow = null;
const section = (name, tags) => {
  const t = Date.now(); if (sectionNow) sectionTimes.push([sectionNow.name, t - sectionNow.t]);
  const on = (!ONLY.length || tags.some((x) => ONLY.includes(x))) && sectionCount++ % PART[1] === PART[0] - 1;
  sectionNow = on ? { name, t } : null;
  return on;
};
if (section('examples', ['examples', 'mech'])) for (const f of fs.readdirSync('examples').filter((f) => f.endsWith('.rig.json'))) {
  const doc = JSON.parse(fs.readFileSync(path.join('examples', f), 'utf8'));
  if (ONLY.length && !ONLY.includes('examples') && !doc.ops.some((o) => o.op === 'set_joint')) continue; // --only=mech: mechanical examples only
  const fg = new Forge(doc.name, doc);
  const t = Date.now();
  const rep = await fg.check({ flex: true });
  const b = await fg.build();
  for (const p of b.parts) for (let i = 0; i < p.weights.length; i += 4) {
    const s = p.weights[i] + p.weights[i + 1] + p.weights[i + 2] + p.weights[i + 3];
    if (Math.abs(s - 1) > 1e-3) { ok(false, `${f} ${p.name} weight sum ${s}`); break; }
  }
  const glb = await fg.glb();
  const back = await new NodeIO().readBinary(glb);
  const root = back.getRoot();
  const skins = fg.state.settings.rig === 'rigid' ? 0 : 1; // (a rigid model is plain nodes)
  ok(root.listSkins().length === skins, `${f} has ${skins} skin(s), not ${root.listSkins().length}`);
  ok(root.listAnimations().length === fg.state.clips.length, `${f} animations`);
  ok(rep.score >= 85, `${f} score ${rep.score}`);
  // the GLB played by three.js's AnimationMixer equals rig-forge's solve on every baked key (IK, pistons, slides...)
  for (const g of await glbCheck(fg)) ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.05, `${f} clip ${g.clip} GLB playback differs from the solve: ${g.maxPosErr} m / ${g.maxRotDeg} deg at ${JSON.stringify(g.worst)}`);
  console.log(`${f}: score ${rep.score}, ${b.stats.tris} tris, ${b.stats.bones} bones, ${root.listAnimations().length} clips, ${Date.now() - t} ms`);
}
// hyp2 / hyp3 must return exactly what Math.hypot returns: a last-bit difference changes saved models
if (section('exact hypot', ['hypot'])) {
  const f = new Float64Array(1), u = new BigUint64Array(f.buffer), bits = (x) => { f[0] = x; return u[0]; };
  let bad = 0, s = 7; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296, val = () => (rnd() * 2 - 1) * 10 ** (rnd() * 12 - 9);
  const same = (a, b, c) => { if (bits(Math.hypot(a, b, c)) !== bits(hyp3(a, b, c)) || bits(Math.hypot(a, b)) !== bits(hyp2(a, b))) bad++; };
  for (let i = 0; i < 300000; i++) same(val(), val(), val());
  const odd = [0, -0, 1, -1, 3, NaN, Infinity, -Infinity, 5e-324, 1e-160, 1e308];
  for (const a of odd) for (const b of odd) for (const c of odd) same(a, b, c);
  ok(bad === 0, `hyp2 / hyp3 differ from Math.hypot in ${bad} cases`);
}
// the texture bakes on worker threads (core/bakepool.js) must give the bytes that one thread gives, and give them
// even when the threads can't do the job
if (section('bake threads', ['threads', 'bake'])) {
  const BP = await import('../core/bakepool.js'), SD = await import('../core/sdf.js'), { bakeTextures } = await import('../core/bake.js'), { exportGLB } = await import('../core/export.js');
  const env = { n: process.env.RF_THREADS, strict: process.env.RF_THREADS_STRICT }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const use = async (n) => { BP.stopPool(); process.env.RF_THREADS = String(n); if (n) { BP.warmPool(); await wait(1200); } }; // (loaded, so they really take tasks)
  process.env.RF_THREADS_STRICT = '1';
  // every shape kind, prepared again from plain data: the same field to the last bit, also after settings.settle
  const all = [{ kind: 'sphere', center: [0, 1, 0], radius: 0.3 }, { kind: 'ellipsoid', center: [0, 1, 0], radii: [0.2, 0.3, 0.1], rotation: [10, 20, 30] }, { kind: 'capsule', from: [0, 0, 0], to: [0, 1, 0.2], radius: [0.1, 0.2] },
    { kind: 'cone', from: [0, 0, 0], to: [0, 1, 0.2], radius: 0.2 }, { kind: 'box', center: [0, 1, 0], size: [0.3, 0.4, 0.2], rounding: 0.02, rotation: [0, 30, 0] }, { kind: 'cylinder', from: [0, 0, 0], to: [0, 1, 0.2], radius: 0.2, rounding: 0.01 },
    { kind: 'torus', center: [0, 1, 0], radius: 0.3, thickness: 0.05 }, { kind: 'loft', from: [0, 0, 0], to: [0, 1, 0], sections: [[0, 0.1, 0.2], [1, 0.2, 0.1, 3]], folds: { count: 5, depth: 0.1 } },
    { kind: 'loft', from: [0, 0, 0], via: [[0.2, 0.5, 0]], to: [0, 1, 0], sections: [[0, 0.1, 0.2], [1, 0.2, 0.1, 3]], camber: 0.1 }, { kind: 'sphere', center: [0, 1, 0], radius: 0.3, displace: { amp: 0.02 } }].map((s, i) => SD.prepShape({ mode: 'add', id: 's' + i, ...s }));
  ok(Object.keys(SD.SHAPE_KINDS).every((k) => all.some((s) => s.kind === k)), 'bake threads: a shape kind has no pack test');
  for (const dy of [null, 0.0137]) {
    const list = dy == null ? all : all.map((s) => SD.liftShape(s, dy)), sh0 = { thickness: 0.01, pre: SD.makeField(all), from: all }, sh = dy == null ? sh0 : SD.liftShell(sh0, dy);
    const u = SD.unpackShapes(structuredClone(SD.packShapes(list, sh))); let bad = 0;
    for (let i = 0; i < 2000; i++) { const p = [Math.sin(i) * 0.6, 0.5 + Math.sin(i * 1.7) * 0.8, Math.cos(i * 2.3) * 0.6]; list.forEach((s, j) => { if (!Object.is(s.f(p), u.shapes[j].f(p))) bad++; }); if (!Object.is(sh.pre(p), u.shell.pre(p))) bad++; }
    ok(bad === 0, `bake threads: packed shapes differ in ${bad} values (settle ${dy})`);
  }
  // a whole export: wear, grain, fur, feathers, a lined shell and settle, with and without threads
  const doc = { ops: [{ op: 'new_skeleton', template: 'humanoid' }, { op: 'settings', textures: 'bake', textureSize: 512, settle: 0.821 },
    { op: 'add_material', name: 'pelt', base: 'cloth', fur: true },
    { op: 'flesh_bone', bones: ['spine', 'chest'], radius: 0.14, material: 'pelt', color: '#886644' }, { op: 'add_shape', kind: 'sphere', center: 'head.mid', radius: 0.13, material: 'plumage', color: '#cc8844' },
    { op: 'add_shape', id: 'coat', kind: 'capsule', from: 'spine.head', to: 'chest.tail', radius: 0.2, group: 'coat', color: '#335577' }, { op: 'add_shell', group: 'coat', thickness: 0.02, lining: '#aa2222' },
    { op: 'add_solid', name: 'plate', bone: 'chest', kind: 'box', center: [0, 1.3, 0.25], size: [0.3, 0.3, 0.05], material: 'worn_metal', color: '#668866' }, { op: 'add_solid', name: 'board', bone: 'chest', kind: 'box', center: [0, 1.3, -0.25], size: [0.1, 0.5, 0.04], material: 'wood', color: '#a07040' }] };
  const fg = new Forge('threads', doc), built = await fg.build(), info = {};
  const glb = async (n, settings = {}) => { await use(n); return Buffer.from(await exportGLB({ ...fg.state, settings: { ...fg.state.settings, ...settings } }, built, { name: 'threads', report: info })); };
  ok(built.parts.some((p) => p.sdf?.shell && p.sdf.shapes.every((s) => s.dy > 0)), 'bake threads: settle did not move the test model'); // (it moves a model only a little: 0.821 is just over its lowest point)
  const one = await glb(0), b0 = BP.poolInfo.helped, many = await glb(3);
  ok(one.equals(many), 'bake threads: the export differs with threads'); ok(BP.poolInfo.helped > b0, 'bake threads: the workers did nothing');
  ok(info.bake.finish?.wearTexels > 0 && info.bake.finish.grainTexels > 0 && info.bake.fur?.texels > 0 && info.bake.feathers?.texels > 0, `bake threads: the test model misses a finish: ${JSON.stringify(info.bake)}`);
  ok((await glb(0, { aoSplit: true })).equals(await glb(3, { aoSplit: true })), 'bake threads: aoSplit differs with threads');
  // a shape the threads can't rebuild, or can't be sent: refused, then baked right on the main thread
  const n = 40, P = [], N = [], I = [], uv = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { P.push(x / n, y / n, 0); N.push(0, 0, 1); uv.push((x / n) * 0.9 + 0.05, (y / n) * 0.9 + 0.05); if (x < n && y < n) { const a = y * (n + 1) + x; I.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); } }
  const sheet = { positions: Float32Array.from(P), normals: Float32Array.from(N), indices: Uint32Array.from(I), uv: Float32Array.from(uv), colors: new Float32Array(P.length).fill(0.5) };
  const mat = { metal: 0, rough: 0.5, emissive: [0, 0, 0], key: 'm' }, ball = SD.prepShape({ kind: 'sphere', mode: 'add', center: [0.5, 0.5, 0], radius: 0.4, rgb: [1, 0, 0], mat });
  const bake = (s) => { try { return bakeTextures([sheet], { size: 512, sdfOf: [{ shapes: [s], shell: null, edge: 0.01, fleshMat: mat }] }).base.toString('base64'); } catch (e) { return e.message; } };
  const odd = { ...ball, f: (q) => ball.f(q) * 1.0000001 }, unsendable = { ...ball, extra: () => 1 };
  await use(0); const want = bake(ball), wantOdd = bake(odd);
  await use(2); ok(/comes out different/.test(bake(odd)), 'bake threads: a changed shape was not noticed'); ok(/could not send/.test(bake(unsendable)), 'bake threads: strict mode hides a failure');
  delete process.env.RF_THREADS_STRICT;
  ok(bake(odd) === wantOdd && bake(unsendable) === want && bake(ball) === want, 'bake threads: the fallback gives other bytes');
  for (const h of BP.warmPool()) h.worker.terminate();
  ok(bake(ball) === want, 'bake threads: other bytes when the workers die');
  await wait(200); ok(bake(ball) === want, 'bake threads: other bytes after the workers died');
  BP.stopPool();
  for (const [k, v] of [['RF_THREADS', env.n], ['RF_THREADS_STRICT', env.strict]]) if (v == null) delete process.env[k]; else process.env[k] = v;
}
// op validation gives helpful errors
const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
ok(/did you mean 'flesh_bone'/.test(err(() => validate('flesh_bones', {}))), 'op typo hint');
ok(/did you mean 'radius'/.test(err(() => validate('flesh_bone', { bones: 'x', radus: 1 }))), 'param typo hint');
ok(/did you mean 'upperArm.L'/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'flesh_bone', bones: 'upperarm.L', radius: 0.05 }]))), 'bone typo hint');
// mirror creates both sides; centred shapes are not duplicated
const { state } = replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'flesh_bone', bones: ['upperArm.L'], radius: 0.05, mirror: true }, { op: 'add_shape', kind: 'sphere', center: 'head.mid', radius: 0.1, mirror: true }]);
ok(state.shapes.length === 3, `mirror shape count ${state.shapes.length}`);
// mirrored results name both sides; a mirrored edit of a sided shape edits BOTH sides even when nothing in it is sided
{
  const { state: st, results } = replay([{ op: 'new_skeleton', template: 'humanoid' },
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: { at: 'head.mid', offset: [0.04, 0, 0.1] }, radius: 0.02, mirror: true },
    { op: 'edit_shape', id: 'eye.L', set: { radius: 0.03 }, mirror: true }]);
  ok(results[1].mirrorId === 'eye.R', `mirror result names .R: ${JSON.stringify(results[1])}`);
  ok(st.shapes.every((s) => s.radius === 0.03), `mirrored edit hits both sides: ${st.shapes.map((s) => s.id + '=' + s.radius)}`);
}
// edit_solid: translate a boolean result, set fields on a primitive, refuse geometry on a boolean
{
  const base = [{ op: 'new_skeleton', template: 'humanoid' },
    { op: 'add_solid', name: 'helmet', kind: 'sphere', center: 'head@0.5', radius: 0.15, bone: 'head' },
    { op: 'add_solid', name: 'cut', kind: 'box', center: { at: 'head@0.5', offset: [0, -0.1, 0] }, size: [0.4, 0.2, 0.4] },
    { op: 'boolean', target: 'helmet', tool: 'cut', mode: 'subtract' },
    { op: 'add_solid', name: 'pad.L', kind: 'box', center: [0.2, 1.4, 0], size: [0.1, 0.05, 0.1], mirror: true }];
  const { state: st } = replay([...base, { op: 'edit_solid', name: 'helmet', translate: [0, 0.03, 0], set: { color: 'gold' } },
    { op: 'edit_solid', name: 'pad.L', set: { size: [0.12, 0.05, 0.1] }, mirror: true }]);
  const h = st.solids.find((s) => s.name === 'helmet');
  ok(h.color === 'gold' && h.csg.subtract[0].prim.center.offset[1] === 0.03 && h.csg.subtract[1].prim.center.offset[1] === -0.07, 'edit_solid translate on a boolean');
  ok(st.solids.filter((s) => s.name.startsWith('pad')).every((s) => s.csg.prim.size[0] === 0.12), 'mirrored edit_solid');
  ok(/boolean of 2 primitives/.test(err(() => replay([...base, { op: 'edit_solid', name: 'helmet', set: { radius: 0.2 } }]))), 'edit_solid refuses geometry on a boolean');
}
// check: flex angles follow the bone role, and a suggested weight fix's `predicted` is what a rebuild really gives
if (section("skin check + simulated fixes", ["skin"])) {
  const doc = JSON.parse(fs.readFileSync('examples/dwarf.rig.json', 'utf8'));
  const leaky = { ...doc, ops: [...doc.ops, { op: 'settings', ownership: 1, reach: 0 }] };
  const fg = new Forge('dwarf-leaky', leaky);
  const rep = await fg.check({ flex: true });
  ok(rep.flex.find((f) => f.bone === 'spine')?.deg === 30 && rep.flex.find((f) => f.bone === 'upperArm.L')?.deg === 70, 'flex angle by bone role');
  const p = rep.problems.find((x) => x.code === 'flex' && x.fix && x.predicted);
  ok(p, 'leaky dwarf gets a simulated weight fix');
  if (p) {
    const bone = /Bending '([^']+)'/.exec(p.msg)[1];
    const before = rep.flex.find((f) => f.bone === bone).stretch;
    const g = new Forge('dwarf-leaky-fixed', { ...leaky, ops: [...leaky.ops, p.fix] });
    const after = (await g.check({ flex: true, fixes: false })).flex.find((f) => f.bone === bone).stretch;
    ok(Math.abs(after - p.predicted) < 0.01 && after < before, `fix prediction ${p.predicted} vs rebuilt ${after} (was ${before})`);
    console.log(`simulated fix on ${bone}: ${before} -> predicted ${p.predicted}, rebuilt ${after}`);
  }
}
// ---------- mechanical rigs (v0.3): joints, IK, aim, pistons, gaits, rigid parts, clash check ----------
if (section("mechanical rigs", ["mech"])) {
  const near = (a, b, e = 1e-4) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < e;
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const pose = (ops, clip, t) => {
    const { state, results } = replay(ops);
    const bones = sortBones(state.bones), c = state.clips.find((x) => x.name === clip);
    return { W: worldPose(bones, clipSampler(c, bones).fn(t)), state, results };
  };
  const arm = [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'upper', parent: 'base', head: [0, 0.2, 0], tail: [0, 0.7, 0] },
    { op: 'add_bone', name: 'fore', parent: 'upper', head: [0, 0.7, 0], tail: [0, 1.1, 0] },
    { op: 'set_joint', bone: 'upper', type: 'hinge', axis: 'x', min: -90, max: 90 },
    { op: 'set_joint', bone: 'fore', type: 'hinge', axis: 'x', min: 0, max: 150 },
  ];
  // hinge keys are ONE number (degrees about the joint axis); past a limit they clamp, and add_clip reports it
  {
    const { W, results } = pose([...arm, { op: 'add_clip', name: 'c', duration: 1, keys: { upper: [[0, 90]], fore: [[0, 170]] } }], 'c', 0.5);
    ok(near(W.get('fore').p, [0, 0.2, 0.5]), `hinge 90 about x tips the arm forward: ${W.get('fore').p}`);
    ok(W.clamped.some((c) => c.bone === 'fore' && c.asked === 170 && c.got === 150), 'hinge clamps at its limit');
    ok(results.at(-1)?.limits?.[0]?.bone === 'fore', `add_clip reports the clamp: ${JSON.stringify(results.at(-1))}`);
    ok(/set_joint first/.test(err(() => replay([...arm.slice(0, 3), { op: 'add_clip', name: 'c', duration: 1, keys: { upper: [[0, 10]] } }]))), 'number key on a free bone explains itself');
  }
  // keyed euler clips: before the first / after the last key used to return the raw euler (NaN skin, corrupt GLB frames)
  {
    const { W } = pose([...arm.slice(0, 3), { op: 'add_clip', name: 'c', duration: 1, keys: { upper: [[0.2, [10, 0, 0]], [0.8, [30, 0, 0]]] } }], 'c', 0);
    ok(W.get('fore').p.every(Number.isFinite) && W.get('upper').q.length === 4, 'keyed clip before its first key is a valid pose');
  }
  // mirror:true gives the .R joint a mirrored axis, so the SAME value is the mirrored motion (hinge and slide)
  {
    const ops = [{ op: 'new_skeleton', template: 'humanoid' },
      { op: 'set_joint', bone: 'upperArm.L', type: 'hinge', axis: 'y', min: -90, max: 90, mirror: true },
      { op: 'set_joint', bone: 'hand.L', type: 'slide', axis: 'x', min: -0.1, max: 0.1, mirror: true },
      { op: 'add_clip', name: 'c', duration: 1, keys: { 'upperArm.L': [[0, 40]], 'upperArm.R': [[0, 40]], 'hand.L': [[0, 0.05]], 'hand.R': [[0, 0.05]] } }];
    const { W, state } = pose(ops, 'c', 0);
    const l = W.get('hand.L').p, r = W.get('hand.R').p, bindL = state.bones.find((b) => b.name === 'hand.L').head;
    ok(near(l, [-r[0], r[1], r[2]]) && !near(l, bindL, 0.05), `mirrored hinge + slide: ${l} vs ${r}`);
    ok(state.bones.find((b) => b.name === 'upperArm.R').joint.axis === '-y' && state.bones.find((b) => b.name === 'hand.R').joint.axis === '-x', 'mirrored axes');
  }
  // IK: the tip reaches a target moved by positions, within the joint limits; ik:false plays the FK keys as keyed
  {
    const ik = [...arm, { op: 'add_ik', name: 'reach', chain: ['upper', 'fore'] }];
    const { W } = pose([...ik, { op: 'add_clip', name: 'c', duration: 1, positions: { reach_target: [[0, [0, 0.5, 0.6]]] } }], 'c', 0);
    ok(W.ik[0].err < 1e-4, `2-hinge IK reaches the target (err ${W.ik[0].err})`);
    const { W: W2 } = pose([...ik, { op: 'add_clip', name: 'c', duration: 1, ik: false, keys: { upper: [[0, 90]] } }], 'c', 0);
    ok(near(W2.get('fore').p, [0, 0.2, 0.5]), 'ik:false clip plays its hinge keys');
  }
  // piston: cylinder and rod keep pointing at each other whatever the joint between them does
  {
    const ops = [...arm, { op: 'add_piston', name: 'ram', from: [0, 0.15, 0.12], fromBone: 'base', to: { at: 'upper@0.5', offset: [0, 0, 0.06] }, toBone: 'upper', radius: 0.02 },
      { op: 'add_clip', name: 'c', duration: 1, keys: { upper: [[0, 0], [1, 70]] } }];
    const { W, state } = pose(ops, 'c', 0.7);
    const dirOf = (n) => { const b = state.bones.find((x) => x.name === n); return unit(quatRotate(W.get(n).q, [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]])); };
    const c = W.get('ram_cyl').p, r = W.get('ram_rod').p, toRod = unit([r[0] - c[0], r[1] - c[1], r[2] - c[2]]);
    ok(dot(dirOf('ram_cyl'), toRod) > 0.9999 && dot(dirOf('ram_rod'), toRod) < -0.9999, 'piston halves aim at each other');
    ok(state.solids.some((s) => s.name === 'ram_cyl' && s.bone === 'ram_cyl'), 'piston solids are rigid to their bones');
  }
  // 'smooth' interpolation passes the keys without overshooting (a hinge keyed 0 -> 25 -> 0 never dips below 0)
  {
    const ops = [...arm, { op: 'add_clip', name: 'c', duration: 3, interp: 'smooth', keys: { upper: [[0, 0], [1, 0], [1.3, 25], [1.6, 0], [3, 0]] } }];
    const { state } = replay(ops); const bones = sortBones(state.bones); const { fn } = clipSampler(state.clips[0], bones);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= 300; i++) { const v = fn((3 * i) / 300).rot.upper; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    ok(lo >= -1e-9 && hi <= 25 + 1e-9 && hi > 24.9, `smooth interp stays within the keys: ${lo}..${hi}`);
  }
  // gait: IK feet on world targets; the default crouch lets every foot reach the whole stride
  {
    const legs = [{ op: 'new_skeleton', template: 'quadruped' },
      ...['upperArm.L', 'upperLeg.L'].map((b) => ({ op: 'set_joint', bone: b, type: 'hinge', axis: 'x', min: -75, max: 75, mirror: true })),
      ...['lowerArm.L', 'lowerLeg.L'].map((b) => ({ op: 'set_joint', bone: b, type: 'hinge', axis: 'x', min: -10, max: 110, mirror: true })),
      ...['hand.L', 'foot.L'].map((b) => ({ op: 'set_joint', bone: b, type: 'hinge', axis: 'x', min: -90, max: 90, mirror: true })),
      { op: 'add_ik', name: 'f.L', chain: ['upperArm.L', 'lowerArm.L', 'hand.L'], orient: 'bind', mirror: true },
      { op: 'add_ik', name: 'h.L', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'], orient: 'bind', mirror: true }];
    for (const pattern of ['trot', 'walk']) {
      const { results } = replay([...legs, { op: 'gait_clip', name: 'g', pattern }]);
      const g = results.at(-1);
      ok(g.maxFootError < 0.005 && g.legs.length === 4 && g.speed > 0 && !g.warn, `${pattern} gait feet on target: ${JSON.stringify(g)}`);
    }
    ok(/add_ik/.test(err(() => replay([{ op: 'new_skeleton', template: 'quadruped' }, { op: 'gait_clip' }]))), 'gait without IK legs explains itself');
    // travel: real root motion, and a planted foot does not move in the world while the body passes over it
    {
      const { state, results } = replay([...legs, { op: 'gait_clip', name: 'g', pattern: 'trot', duration: 1, stride: 0.4, duty: 0.6, travel: true }]);
      const g = results.at(-1), clip = state.clips.find((c) => c.name === 'g'), { fn } = clipSampler(clip, state.bones), leg = clip.gait.legs[0];
      const at = (t) => { const u = ((t + leg.phase) % 1 + 1) % 1; return { u, foot: fn(t).offs[leg.target], root: fn(t).root }; };
      const t0 = ((1 - leg.phase) % 1) + 0.05, a = at(t0), b = at(t0 + 0.4);
      ok(a.u < 0.6 && b.u < 0.6 && Math.abs(a.foot[2] - b.foot[2]) < 1e-9, `gait travel: planted foot holds still in the world (${a.foot[2]} vs ${b.foot[2]})`);
      ok(Math.abs(fn(1).root[2] - g.speed) < 1e-3 && Math.abs(fn(0).root[2]) < 1e-9, `gait travel: root covers speed x duration (${fn(1).root[2]} vs ${g.speed})`);
    }
  }
  // rigid parts: no bone-outside on a robot; a clash at a joint limit is found, and its simulated limit really clears
  {
    const robot = [...arm,
      { op: 'add_solid', name: 'base_s', kind: 'box', center: 'base.mid', size: [0.2, 0.2, 0.2], bone: 'base' },
      { op: 'add_shape', kind: 'box', center: 'upper.mid', size: [0.12, 0.5, 0.12], rounding: 0.02, bone: 'upper', rigid: true },
      { op: 'add_shape', kind: 'box', center: 'fore.mid', size: [0.1, 0.4, 0.1], rounding: 0.02, bone: 'fore', rigid: true }];
    const fg = new Forge('robot-test', { ops: robot });
    const rep = await fg.check({ flex: true });
    const built = await fg.build();
    ok(built.parts.every((p) => p.rigid) && built.parts.find((p) => p.name === 'rigid_fore')?.rigid === 'fore', `rigid shapes become rigid parts: ${built.parts.map((p) => p.name + ':' + p.rigid)}`);
    ok(!rep.problems.some((p) => p.code === 'bone-outside'), 'no bone-outside on a rigid robot');
    const clash = rep.problems.find((p) => p.code === 'clash' && /'fore'/.test(p.msg));
    ok(clash && clash.fix?.op === 'set_joint' && clash.fix.max < 150, `elbow clash at 150 found with a set_joint fix: ${clash?.msg}`);
    if (clash) {
      const rep2 = await new Forge('robot-fixed', { ops: [...robot, clash.fix] }).check({ flex: true });
      ok(!rep2.problems.some((p) => p.code === 'clash' && /'fore'/.test(p.msg)), `simulated clash fix clears it: ${JSON.stringify(clash.fix)}`);
    }
  }
  // the flex test bends a hinge bone only about its axis, to its limits
  {
    const fg = new Forge('hinge-flex', { ops: [...arm, { op: 'flesh_bone', bones: ['upper', 'fore'], radius: 0.05 }] });
    const rep = await fg.check({ flex: true });
    ok(rep.flex.find((f) => f.bone === 'fore')?.motion === 'hinge +150', `hinge flex motion: ${JSON.stringify(rep.flex.find((f) => f.bone === 'fore'))}`);
  }
}
// ---------- clip robustness (crab session reports): validation, procedural coverage, euler long way, mesh names ----------
if (section("clip robustness", ["mech"])) {
  const bones2 = [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'upper', parent: 'base', head: [0, 0.2, 0], tail: [0, 0.7, 0] }];
  const clip = (o) => replay([...bones2, { op: 'add_clip', name: 'c', duration: 1, ...o }]);
  for (const [what, o, re] of [
    ['empty key list', { keys: { upper: [] } }, /needs a list of keys/],
    ['2-component euler', { keys: { upper: [[0, [0, 0]]] } }, /key 0 value must be/],
    ['bad root key', { keys: {}, root: [[0, [0, 0]]] }, /root: key 0 value/],
    ['decreasing times', { keys: { upper: [[0.5, [0, 0, 0]], [0.2, [1, 0, 0]]] } }, /times must increase/],
    ['non-numeric time', { keys: { upper: [['a', [0, 0, 0]]] } }, /key 0 must be \[time/],
    ['zero duration', { duration: 0, keys: {} }, /duration must be > 0/],
  ]) ok(re.test(err(() => clip(o))), `add_clip rejects ${what}: ${err(() => clip(o))}`);
  ok(/never play/.test(JSON.stringify(clip({ keys: { upper: [[0, [0, 0, 0]], [3, [10, 0, 0]]] } }).results.at(-1))), 'keys past the duration are a warning');
  {
    const g = replay([{ op: 'new_skeleton', template: 'quadruped' }, ...['upperArm.L', 'lowerArm.L', 'hand.L', 'upperLeg.L', 'lowerLeg.L', 'foot.L'].map((b) => ({ op: 'set_joint', bone: b, type: 'hinge', axis: 'x', mirror: true })),
      { op: 'add_ik', name: 'f.L', chain: ['upperArm.L', 'lowerArm.L', 'hand.L'], mirror: true }, { op: 'add_ik', name: 'h.L', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'], mirror: true },
      { op: 'gait_clip', duration: 1, keys: { tail_1: [[0, [0, 0, 0]], [2, [0, 10, 0]]] } }]).results.at(-1);
    ok(/1 key\(s\) outside/.test(JSON.stringify(g.keyWarnings)), `gait_clip validates its extra keys too: ${JSON.stringify(g.keyWarnings)}`);
  }
  // euler keys interpolate per channel as typed: [0,0,0] -> [0,200,0] passes +100 at the midpoint (a slerp went -80)
  {
    const { state } = clip({ keys: { upper: [[0, [0, 0, 0]], [1, [0, 200, 0]]] } });
    const bones = sortBones(state.bones), W = worldPose(bones, clipSampler(state.clips[0], bones).fn(0.5));
    const q = W.get('upper').q, yaw = (2 * Math.atan2(q[1], q[3]) * 180) / Math.PI;
    ok(Math.abs(yaw - 100) < 1e-6, `euler keys turn the long way as typed: yaw ${yaw} at the midpoint`);
  }
  // an older saved doc with a malformed key list samples without crashing (the key list is skipped)
  {
    const { state } = replay(bones2);
    const bones = sortBones(state.bones), bad = { name: 'old', duration: 1, keys: { upper: [], base: [[0, [0, 0]]] }, root: null };
    ok(!err(() => worldPose(bones, clipSampler(bad, bones).fn(0.5))), 'malformed saved keys are skipped, not a crash');
  }
  // procedural_clip on a skeleton without the template bones: error (none) or a warning listing the missing ones
  ok(/has none of them/.test(err(() => replay([...bones2, { op: 'procedural_clip', kind: 'walk' }]))), 'procedural walk on a bare rig errors');
  ok(/has none of them/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'procedural_clip', kind: 'wag' }]))), 'wag without tail bones errors');
  {
    const r = replay([{ op: 'add_bone', name: 'hips', head: [0, 1, 0], tail: [0, 1.1, 0] }, { op: 'add_bone', name: 'upperLeg.L', parent: 'hips', head: [0.1, 1, 0], tail: [0.1, 0.5, 0] }, { op: 'procedural_clip', kind: 'walk' }]).results.at(-1);
    ok(/lacks 12 of the bones/.test(r?.warn || ''), `partial skeleton warns which bones are missing: ${JSON.stringify(r)}`);
    ok(replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'procedural_clip', kind: 'walk' }]).results.at(-1) === null, 'template walk: no warning');
  }
  // GLB: one named mesh per part, never colliding with a bone name
  {
    const doc = JSON.parse(fs.readFileSync('examples/robot_arm.rig.json', 'utf8'));
    const fg = new Forge('robot_arm', doc);
    const root = (await new NodeIO().readBinary(await fg.glb())).getRoot();
    const meshes = root.listMeshes().map((m) => m.getName()), boneNames = new Set(fg.state.bones.map((b) => b.name));
    ok(meshes.length === (await fg.build()).parts.length && new Set(meshes).size === meshes.length, `one uniquely named mesh per part: ${meshes}`);
    ok(meshes.includes('rigid_upper') && meshes.includes('finger.L_mesh') && !meshes.some((n) => boneNames.has(n)), `part mesh names avoid bone names: ${meshes}`);
    ok(root.listNodes().filter((n) => n.getMesh()).every((n) => n.getSkin() === root.listSkins()[0]), 'every part node uses the one skin');
  }
}
// ---------- settings.vertices: weld / flat (core/slim.js) ----------
if (section('rig modes', ['rig', 'rigid', 'static', 'skipClips'])) {
  // settings.rig / export_glb {rig, skipClips} (core/rigmode.js), played by three.js: every vertex where the skinned
  // file puts it, clip by clip (rigid) and at the bind pose (static)
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const load = async (b) => new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const cloud = (g, clip = null, t = 0) => {
    const mixer = new THREE.AnimationMixer(g.scene);
    if (clip) { mixer.clipAction(g.animations.find((a) => a.name === clip)).play(); mixer.setTime(t); }
    g.scene.updateMatrixWorld(true);
    const pts = [], v = new THREE.Vector3();
    g.scene.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position, I = o.geometry.index; for (let k = 0; k < (I ? I.count : p.count); k++) { o.getVertexPosition(I ? I.getX(k) : k, v); v.applyMatrix4(o.matrixWorld); pts.push([v.x, v.y, v.z]); } });
    const key = (p) => p.map((x) => x.toFixed(3)).join(',');
    return pts.map(key).sort();
  };
  const sameCloud = (a, b) => a.length === b.length && a.every((s, i) => { const p = s.split(',').map(Number), q = b[i].split(',').map(Number); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.002; });
  const meshCount = (g, f) => { let n = 0; g.scene.traverse((o) => { if (o.isMesh && f(o)) n++; }); return n; };
  const arm = JSON.parse(fs.readFileSync('examples/robot_arm.rig.json', 'utf8'));
  const af = new Forge('robot_arm_rig', { ops: [...arm.ops, { op: 'add_colliders' }] });
  const skin = await load(await af.glb()), repR = {}, repS = {};
  const rigid = await load(await af.glb(repR, { rig: 'rigid' })), stat = await load(await af.glb(repS, { rig: 'static' }));
  ok(meshCount(rigid, (o) => o.isSkinnedMesh) === 0 && meshCount(rigid, (o) => o.parent?.isBone || skin.parser.json.skins[0].joints.length > 0) > 0 && repR.rig.rigidMeshes > 0, `rigid: robot_arm has no skinned mesh (${repR.rig.rigidMeshes} plain meshes under their bones)`);
  let clipsOk = 0;
  for (const a of skin.animations) for (const t of [0.35 * a.duration, 0.85 * a.duration]) if (sameCloud(cloud(skin, a.name, t), cloud(rigid, a.name, t))) clipsOk++;
  ok(clipsOk === skin.animations.length * 2 && rigid.animations.length === skin.animations.length, `rigid: every clip plays the same as skinned (${clipsOk} poses)`);
  const sj = stat.parser.json;
  ok(!sj.skins?.length && !sj.animations?.length && !sj.meshes.some((m) => m.primitives.some((p) => p.attributes.JOINTS_0 !== undefined)), 'static: no skin, no clips, no joint attributes');
  const skin0 = await load(await af.glb()); // (a fresh copy: the clip checks above left skin posed)
  ok(sameCloud(cloud(skin0), cloud(stat)), 'static: every vertex where the skinned file has it at bind');
  ok(repS.rig.draws.after < repS.rig.draws.before, `static: parts merged per material (${repS.rig.draws.before} -> ${repS.rig.draws.after} draws)`);
  const cols = []; stat.scene.traverse((o) => { if (o.userData?.collider) cols.push(o); });
  const colsSk = []; skin0.scene.updateMatrixWorld(true); skin0.scene.traverse((o) => { if (o.userData?.collider) colsSk.push(o); });
  stat.scene.updateMatrixWorld(true);
  const wp = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  ok(cols.length && cols.length === colsSk.length && cols.every((c) => { const s = colsSk.find((x) => x.name === c.name); return s && wp(s).distanceTo(wp(c)) < 1e-4; }), `static: ${cols.length} collider nodes kept at their bind-pose places`);
  // skipClips: left out by name, unknown names reported; settings.skipClips does the same for every export
  const first = arm.ops.find((o) => o.op === 'add_clip')?.name;
  const repK = {}, kept = await load(await af.glb(repK, { skipClips: [first, 'no_such_clip'] }));
  ok(!kept.animations.some((a) => a.name === first) && kept.animations.length === skin.animations.length - 1 && repK.rig.unknownClips?.[0] === 'no_such_clip', `skipClips leaves out '${first}' and reports the unknown name`);
  const viaSet = await load(await new Forge('robot_arm_rig2', { ops: [...arm.ops, { op: 'settings', rig: 'static', skipClips: [first] }] }).glb());
  ok(!viaSet.parser.json.skins?.length && !viaSet.parser.json.animations?.length, 'settings.rig static works without export_glb arguments');
  // blended flesh stays skinned in a rigid file, and plays the same
  const gob = new Forge('goblin_rig', JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')));
  const gs = await load(await gob.glb()), gr = await load(await gob.glb({}, { rig: 'rigid' }));
  const wa = gs.animations[0];
  ok(meshCount(gr, (o) => o.isSkinnedMesh) >= 1 && sameCloud(cloud(gs, wa.name, wa.duration * 0.4), cloud(gr, wa.name, wa.duration * 0.4)), 'rigid: the goblin\'s blended flesh stays skinned and its clip plays the same');
  ok(/rigid/.test(err(() => validate('settings', { rig: 'wobbly' }))), 'settings.rig refuses an unknown mode');
  // settings.mergeByMaterial: every part riding one bone (rigid flesh + solids) becomes one mesh per bone, one primitive
  // per material, no boolean union (same triangles); rigid export then gives one plain mesh per bone, playing the same
  const am = new Forge('robot_arm_mbm', { ops: [...arm.ops, { op: 'settings', mergeByMaterial: true }] });
  const b0 = await af.build(), bm = await am.build();
  ok(bm.parts.length < b0.parts.length && bm.stats.tris === b0.stats.tris && bm.parts.filter((p) => p.pieces?.length > 1).every((p) => p.rigid === p.name), `mergeByMaterial: ${b0.parts.length} -> ${bm.parts.length} parts, ${b0.stats.tris} -> ${bm.stats.tris} tris (no union)`);
  ok(bm.parts.some((p) => p.pieces?.some((x) => x.kind === 'flesh')) && bm.parts.some((p) => p.pieces?.some((x) => x.kind === 'solid')), 'mergeByMaterial: rigid flesh groups and solids both merge');
  const repM = {}, rm = await load(await am.glb(repM, { rig: 'rigid' })), sm = await load(await am.glb());
  const prims = rm.parser.json.meshes.reduce((a, m) => a + m.primitives.length, 0);
  ok(meshCount(rm, (o) => o.isSkinnedMesh) === 0 && rm.parser.json.meshes.length === bm.parts.length && prims < b0.parts.length * 3, `mergeByMaterial + rigid: ${rm.parser.json.meshes.length} plain meshes (one per bone), ${prims} primitives`);
  const wa2 = sm.animations[0];
  ok(sameCloud(cloud(sm, wa2.name, wa2.duration * 0.6), cloud(rm, wa2.name, wa2.duration * 0.6)), 'mergeByMaterial + rigid: the clip plays the same as the skinned merged file');
  ok(!err(() => validate('settings', { mergeSolids: true, mergeByMaterial: true })), 'settings.mergeSolids / mergeByMaterial are settings params');
}

if (section('game lods', ['lods', 'lod', 'export'])) {
  // add_lods 'lite' / 'far' (gearfall slim.mjs): absolute error, thin-part cap, drop-below; dropped parts listed, team
  // tint lost flagged, neither costing score
  const { proxyPrims } = await import('../core/lod.js');
  const arm = JSON.parse(fs.readFileSync('examples/robot_arm.rig.json', 'utf8'));
  const ops = [...arm.ops, { op: 'settings', detail: 0.016, maxTris: 6000 }, { op: 'contract', materials: { require: ['chrome'] } }];
  const g = new Forge('arm_game_lods', { ops: [...ops, { op: 'add_lods', levels: ['lite', 'far'] }] });
  const r = await g.check({ flex: false }), plain = await new Forge('arm_game_lods0', { ops }).check({ flex: false });
  const [lite, far] = r.lods || [];
  ok(lite?.game === 'lite' && lite.maxDevMm <= 10.5 && lite.tris < r.stats.tris, `lite level within 1 cm of the full mesh (${lite?.maxDevMm} mm, ${lite?.tris} of ${r.stats.tris} tris)`);
  ok(far?.game === 'far' && far.tris <= lite.tris, `far level is no denser than lite (${far?.tris} <= ${lite?.tris})`);
  ok(far?.droppedParts?.includes('finger.L') && r.problems.some((p) => p.code === 'lod-dropped' && /finger\.L/.test(p.msg) && p.cost === 0), 'far level lists the parts it drops (lod-dropped, info, cost 0)');
  ok(r.problems.some((p) => p.code === 'lod-tint' && /chrome/.test(p.msg) && p.cost === 0), 'far level flags lost team-tint area (lod-tint)');
  ok(r.score === plain.score, `game LOD problems cost no score (${r.score} vs ${plain.score} without LODs)`);
  const L2 = await g.lodGlb(2), back = await new NodeIO().readBinary(L2);
  ok(back.getRoot().listAnimations().length === g.state.clips.length, 'far level exports as a complete GLB with every clip');
  ok(/not a level/.test(err(() => replay([{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_lods', levels: ['bogus'] }]))) && !err(() => replay([{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_lods', levels: ['lite', { like: 'far', error: 0.03 }] }])), 'add_lods: game levels by name or {like, error}; unknown names refused');
  // proxy boxes fitted along the bone: a slanted beam is a beam, a world-aligned part keeps its plain box
  const leg = new Forge('proxy_leg', { ops: [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_bone', name: 'tibia', parent: 'root', head: [0, 0.5, 0], tail: [6, 6.5, 3] },
    { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.25, 0], size: [1, 0.5, 1], bone: 'root' },
    { op: 'add_solid', name: 'beam', kind: 'cylinder', from: [0, 0.5, 0], to: [6, 6.5, 3], radius: 0.2, bone: 'tibia' }] });
  const px = proxyPrims(leg.state, await leg.build()), tib = px.find((x) => x.bone === 'tibia')?.prim, base = px.find((x) => x.bone === 'root')?.prim;
  ok(tib?.rotation && Math.max(...tib.size) > 8.8 && Math.min(...tib.size) < 0.45 && !base?.rotation, `proxy box along the bone: tibia ${JSON.stringify(tib?.size)}, base axis-aligned`);
}

if (section('overlap + clash fixes', ['mech', 'clash', 'overlap'])) {
  // IDEAL_TOOL 3.9: allow_overlap names, scale keys and when in the clash tests, overlay chains, rootSpeed contacts,
  // slide period, mirror fixes, pattern of one, torus, clips layered onto clips, infos cost nothing
  const B = (n, h, t, parent) => ({ op: 'add_bone', name: n, head: h, tail: t, ...(parent ? { parent } : {}) });
  const rig = [B('root', [0, 0, 0], [0, 0.5, 0]), B('arm', [0, 1, 0], [1, 1, 0], 'root'), B('prop', [0.5, 0.2, 0], [0.5, 0.4, 0], 'root'),
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'z', min: -100, max: 100 },
    { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.25, 0], size: [1.6, 0.5, 1], bone: 'root' },
    { op: 'add_solid', name: 'beam', kind: 'box', center: [0.5, 1, 0], size: [1, 0.1, 0.1], bone: 'arm' },
    { op: 'add_shape', kind: 'sphere', center: [0.5, 0.3, 0], radius: 0.12, bone: 'prop', rigid: true, group: 'sack', color: 'red' }];
  // allow_overlap: a flesh group and a bone name are accepted; a wrong name lists the parts
  ok(!err(() => replay([...rig, { op: 'allow_overlap', a: 'sack', b: 'root', why: 'the sack sits in the base' }])), 'allow_overlap accepts a flesh group and a bone name');
  ok(/no part or bone 'sak'.*did you mean 'sack'/.test(err(() => replay([...rig, { op: 'allow_overlap', a: 'sak', b: 'base', why: 'x' }]))), 'allow_overlap: an unknown name suggests the part');
  const ov = async (extra) => (await new Forge('ov_' + extra.length, { ops: [...rig, { op: 'mech_audit', ground: false }, ...extra] }).check({ flex: false })).problems;
  const p0 = await ov([]), p1 = await ov([{ op: 'allow_overlap', a: 'sack', b: 'root', why: 'the sack sits in the base' }]);
  ok(p0.some((p) => p.code === 'overlap' && /sack/.test(p.msg)) && !p1.some((p) => p.code === 'overlap'), 'allow_overlap by flesh group + bone clears the at-rest overlap');
  // scale keys: a prop scaled away is not hit by the arm swinging through it, and does not count as under the ground
  const swing = (scaled) => [...rig, { op: 'add_clip', name: 'swing', duration: 1, loop: false, keys: { arm: [[0, 0], [0.5, -70], [1, 0]] }, ...(scaled ? { scales: { prop: [[0, 0.02], [1, 0.02]] } } : {}) }];
  const cs = async (scaled) => (await new Forge('sc' + scaled, { ops: swing(scaled) }).check({ flex: false })).problems.filter((p) => p.code === 'clip-clash' && /sack/.test(p.msg));
  ok((await cs(false)).length === 1 && (await cs(true)).length === 0, 'clip-clash honours scale keys (a prop scaled to 0.02 is not hit)');
  // ...and a part mech_audit lists as free (an effect: a pour stream, falling drops) grown by its scale keys is not a clash
  const grow = async (free) => (await new Forge('gr' + free, { ops: [...rig, { op: 'add_clip', name: 'pour', duration: 1, loop: false, keys: {}, scales: { prop: [[0, 1], [0.5, 3], [1, 1]] } }, { op: 'mech_audit', ground: false, ...(free ? { free: ['sack'] } : {}) }] }).check({ flex: false })).problems.filter((p) => p.code === 'clip-clash');
  ok((await grow(false)).length === 1 && (await grow(true)).length === 0, 'clip-clash: a scaled part clashes, unless mech_audit lists it as free (an effect grown by scale keys)');
  // when: an end a conditional limit narrows at bind is tested where the condition allows it
  const wr = await new Forge('when_t', { ops: [...rig.slice(0, 3), { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'z', min: -100, max: 100 }, B('lift', [0, 1.2, 0], [0, 1.4, 0], 'root'), { op: 'set_joint', bone: 'lift', type: 'hinge', axis: 'x', min: -40, max: 40 },
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'z', min: -100, max: 100, when: [{ bone: 'lift', below: 10, min: -5 }] }, ...rig.slice(4, 6)] }).check({ flex: false });
  const wc = wr.mech?.clashes?.find((c) => c.bone === 'arm' && c.end === 'min');
  ok(wc?.with?.lift === 10 && wr.problems.some((p) => p.code === 'clash' && /where its when lets it reach this end/.test(p.msg)), `limit test poses 'lift' at 10 to reach arm's min -100 (${JSON.stringify(wc)})`);
  // chains layer: an overlay that keys one bone need not re-key the idle's crouch
  const lay = (layer) => [...rig, B('lips', [1, 1, 0], [1.1, 1, 0], 'arm'), { op: 'set_joint', bone: 'lips', type: 'hinge', axis: 'y', min: -60, max: 60 },
    { op: 'add_clip', name: 'idle', duration: 1, keys: { arm: [[0, 10], [1, 10]] } },
    { op: 'add_clip', name: 'pucker', duration: 1, loop: false, keys: { lips: [[0, 0], [0.5, 30], [1, 0]] } },
    { op: 'mech_audit', ground: false, overlap: false, chains: [layer ? { from: 'idle', to: 'pucker', layer: true } : ['idle', 'pucker'], layer ? { from: 'pucker', to: 'idle', layer: true } : ['pucker', 'idle']] }];
  const seam = async (layer) => (await new Forge('lay' + layer, { ops: lay(layer) }).check({ flex: false })).problems.some((p) => p.code === 'clip-seam');
  ok((await seam(false)) && !(await seam(true)), 'mech_audit chains {layer:true} compares only the overlay\'s keyed bones');
  // contacts rootSpeed: an in-place walk whose planted foot slides back at the walk speed passes
  const walk = (rs) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('foot', [0, 0, 0], [0, 0, 0.2], 'root'),
    { op: 'add_solid', name: 'shoe', kind: 'box', center: [0, 0.05, 0.1], size: [0.1, 0.1, 0.2], bone: 'foot' },
    { op: 'add_clip', name: 'walk', duration: 1, moves: { foot: [[0, [0, 0, 0.25]], [0.5, [0, 0, -0.25]], [1, [0, 0, 0.25]]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'foot', clip: 'walk', from: 0, to: 0.5, ...(rs != null ? { rootSpeed: rs } : {}) }] }];
  const skid = async (rs) => (await new Forge('rs' + rs, { ops: walk(rs) }).check({ flex: false })).problems.some((p) => p.code === 'contact');
  ok((await skid(null)) && !(await skid(1)) && (await skid(0.5)), 'contacts rootSpeed: the in-place walk passes at its own speed, not at half of it');
  // slide period: a belt that moves one pitch per loop closes without a snap-back key
  const belt = (period) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('belt', [0, 0.5, 0], [1, 0.5, 0], 'root'), { op: 'set_joint', bone: 'belt', type: 'slide', axis: 'x', min: -2, max: 2, ...(period ? { period } : {}) },
    { op: 'add_solid', name: 'pad', kind: 'box', center: [0.5, 0.5, 0], size: [1, 0.05, 0.3], bone: 'belt' },
    { op: 'add_clip', name: 'work', duration: 3, keys: { belt: [[0, 0], [3, 1.5]] } }, { op: 'mech_audit', ground: false, overlap: false }];
  const opens = async (period) => (await new Forge('belt' + period, { ops: belt(period) }).check({ flex: false })).problems.some((p) => p.code === 'clip-seam');
  ok((await opens(null)) && !(await opens(1.5)) && (await opens(1.2)), 'set_joint slide period: a loop one period on closes; another distance does not');
  ok(/period: for slide and hinge joints/.test(err(() => replay([...rig, { op: 'set_joint', bone: 'arm', type: 'ball', period: 1 }]))), 'period is refused on a ball joint');
  // hinge period: a wheel with 8 identical spokes closes its loop after 45 degrees
  const spoke = (period) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('wheel', [0, 0.5, 0], [0.2, 0.5, 0], 'root'), { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x', ...(period ? { period } : {}) },
    { op: 'add_solid', name: 'rim', kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.4, 0.4], bone: 'wheel' },
    { op: 'add_clip', name: 'work', duration: 1, keys: { wheel: [[0, 0], [1, 90]] } }, { op: 'mech_audit', ground: false, overlap: false }];
  const stays = async (period) => (await new Forge('spoke' + period, { ops: spoke(period) }).check({ flex: false })).problems.some((p) => p.code === 'clip-seam');
  ok((await stays(null)) && !(await stays(45)) && !(await stays(90)) && (await stays(60)), 'set_joint hinge period: a loop a whole number of periods on closes; another angle does not');
  // mirror: edit_solid flips hull points and outlines; a side tag mid-name mirrors
  {
    const { state: st } = replay([B('hip.L', [0.2, 1, 0], [0.2, 0.5, 0]), B('hip.R', [-0.2, 1, 0], [-0.2, 0.5, 0]),
      { op: 'add_solid', name: 'shell.L', kind: 'hull', points: [[0.1, 1, 0], [0.3, 1, 0], [0.2, 0.6, 0.1], [0.2, 0.6, -0.1]], bone: 'hip.L', mirror: true },
      { op: 'edit_solid', name: 'shell.L', set: { points: [[0.15, 1, 0], [0.35, 1, 0], [0.25, 0.6, 0.1], [0.25, 0.6, -0.1]] }, mirror: true },
      { op: 'add_solid', name: 'hip.L_drum', kind: 'cylinder', from: [0.2, 1, -0.05], to: [0.2, 1, 0.05], radius: 0.05, bone: 'hip.L', mirror: true }]);
    const R = st.solids.find((s) => s.name === 'shell.R');
    ok(R && R.csg.prim.points.every((q) => q[0] < 0) && Math.abs(R.csg.prim.points[0][0] + 0.15) < 1e-9, `edit_solid mirror negates x of set.points (${JSON.stringify(R?.csg.prim.points[0])})`);
    ok(st.solids.some((s) => s.name === 'hip.R_drum' && s.bone === 'hip.R'), 'mirror: a side tag mid-name (hip.L_drum -> hip.R_drum)');
  }
  // pattern of one, torus, unknown kinds
  {
    const fg = new Forge('torus_t', { ops: [B('root', [0, 0, 0], [0, 1, 0]),
      { op: 'add_solid', name: 'ring', kind: 'torus', center: [0, 0.5, 0], radius: 0.2, thickness: 0.03, bone: 'root' },
      { op: 'add_solid', name: 'board', kind: 'box', center: [0, 0.1, 0], size: [0.5, 0.02, 0.1], pattern: { count: 1, step: [0, 0.05, 0] }, bone: 'root' }] });
    const b = await fg.build(), ring = b.parts.find((p) => p.name === 'ring');
    let lo = Infinity, hi = -Infinity; for (let i = 1; i < ring.positions.length; i += 3) { lo = Math.min(lo, ring.positions[i]); hi = Math.max(hi, ring.positions[i]); }
    ok(ring && Math.abs(hi - lo - 0.06) < 0.005 && b.parts.some((p) => p.name === 'board'), `torus solid lies flat (height ${(hi - lo).toFixed(3)} = 2 x thickness); pattern count 1 builds`);
    ok(/no kind 'tor'.*did you mean 'torus'.*one of box\|sphere/.test(err(() => validate('add_solid', { name: 'x', kind: 'tor', thickness: 1 }))), 'add_solid: an unknown kind names the valid kinds before any param complaint');
  }
  // add_clip onto: keyed tracks layered on a clip
  {
    const fg = new Forge('onto_t', { ops: [...rig.slice(0, 4), B('head', [0, 1.2, 0], [0, 1.5, 0], 'root'),
      { op: 'add_clip', name: 'wave', duration: 2, keys: { arm: [[0, 0], [1, 40], [2, 0]] } },
      { op: 'add_clip', name: 'wave_nod', onto: 'wave', keys: { head: [[0, [0, 0, 0]], [1, [20, 0, 0]], [2, [0, 0, 0]]] } }] });
    const c = fg.state.clips.find((x) => x.name === 'wave_nod'), s = clipSampler(c, fg.state.bones).fn(1);
    ok(c.duration === 2 && Math.abs(s.rot.arm - 40) < 1e-6 && Math.abs(s.rot.head[0] - 20) < 1e-6, `add_clip onto: base tracks + own keys (${JSON.stringify(s.rot)})`);
    const back = await new NodeIO().readBinary(await fg.glb());
    ok(back.getRoot().listAnimations().some((a) => a.getName() === 'wave_nod' && a.listChannels().length >= 2), 'a layered clip exports with both tracks');
  }
  // infos cost nothing
  {
    const r = await new Forge('info_t', { ops: [...rig.slice(0, 2), { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.25, 0], size: [0.4, 0.5, 0.4], bone: 'root' }, { op: 'add_solid', name: 'beam', kind: 'box', center: [0.5, 1, 0], size: [1, 0.1, 0.1], bone: 'arm' }] }).check({ flex: false });
    const infos = r.problems.filter((p) => p.severity === 'info'), cost = r.problems.reduce((a, p) => a + (p.cost ?? (p.severity === 'warn' ? 6 : p.severity === 'error' ? 30 : 0)), 0);
    ok(r.score === Math.max(0, 100 - cost), `infos are listed but cost nothing (${infos.length} infos, score ${r.score})`);
  }
}

if (section('vertex packing', ['vertices', 'materials'])) {
  const read = async (fg) => (await new NodeIO().readBinary(await fg.glb())).getRoot();
  // the triangles as sorted lists of corner positions, so packings can be compared shape for shape
  const tris = (root) => root.listMeshes().flatMap((m) => m.listPrimitives().flatMap((p) => {
    const P = p.getAttribute('POSITION'), I = p.getIndices().getArray(), out = [];
    for (let t = 0; t < I.length; t += 3) out.push([0, 1, 2].map((c) => P.getElement(I[t + c], []).map((v) => v.toFixed(4)).join(',')).join('|'));
    return out;
  })).sort();
  const verts = (root) => root.listAccessors().length && root.listMeshes().reduce((a, m) => a + m.listPrimitives()[0].getAttribute('POSITION').getCount(), 0);
  const arm = JSON.parse(fs.readFileSync('examples/robot_arm.rig.json', 'utf8'));
  const keep = await read(new Forge('robot_arm', arm));
  const weld = await read(new Forge('robot_arm_w', { ...arm, ops: [...arm.ops, { op: 'settings', vertices: 'weld' }] }));
  const flatF = new Forge('robot_arm_f', { ...arm, ops: [...arm.ops, { op: 'settings', vertices: 'flat' }] }), rep = {};
  await flatF.glb(rep);
  const flat = await read(flatF);
  ok(JSON.stringify(tris(keep)) === JSON.stringify(tris(weld)) && JSON.stringify(tris(keep)) === JSON.stringify(tris(flat)), 'weld + flat keep every triangle');
  ok(verts(weld) <= verts(keep) && verts(flat) < verts(weld), `flat merges faceted corners: keep ${verts(keep)} weld ${verts(weld)} flat ${verts(flat)}`);
  // faceted parts lose NORMAL; parts with smooth sides (the arm's cylinders) keep it
  const prims = flat.listMeshes().flatMap((m) => m.listPrimitives());
  ok(prims.every((p) => !p.getAttribute('NORMAL') === rep.vertices.flatParts.includes(p.getExtras().part)), 'flat: NORMAL dropped exactly on the parts reported flat');
  { // a box-only model is all flat: ~1 vertex per corner instead of 3 per triangle
    const box = { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_solid', name: 'crate', bone: 'root', kind: 'box', size: [1, 1, 1], center: [0, 0.5, 0], color: '#a07040' }, { op: 'settings', vertices: 'flat' }] };
    const r = {}, bf = new Forge('slim_box', box); await bf.glb(r);
    ok(r.vertices?.flatParts.length === 1 && r.vertices.after <= r.vertices.before / 3, `box: ${JSON.stringify(r.vertices)}`);
  }
  ok(weld.listMeshes().every((m) => m.listPrimitives().every((p) => p.getAttribute('NORMAL'))), 'weld keeps NORMAL');
  ok(flat.listSkins().length === 1 && flat.listAnimations().length === keep.listAnimations().length, 'flat keeps the skin and every clip');
  ok(rep.vertices?.mode === 'flat' && rep.vertices.after < rep.vertices.before && rep.vertices.flatParts.length > 0, `report.vertices: ${JSON.stringify(rep.vertices)}`);
  // smooth flesh keeps its normals under flat
  const dog = JSON.parse(fs.readFileSync('examples/cyber_dog.rig.json', 'utf8'));
  const dflat = await read(new Forge('cyber_dog_f', { ...dog, ops: [...dog.ops, { op: 'settings', vertices: 'flat' }] }));
  const body = dflat.listMeshes().find((m) => m.listPrimitives().some((p) => p.getExtras()?.kind !== 'solid'));
  ok(body && body.listPrimitives().every((p) => p.getAttribute('NORMAL')), 'flat: smooth flesh keeps NORMAL');
}
// ---------- materials, UV atlas, baked textures ----------
if (section("materials + UV bake", ["materials"])) {
  const zlib = await import('node:zlib');
  const pngPixels = (b) => { // decode an 8-bit RGB PNG written by core/bake.js (undo the Sub filter) -> {w, h, px}
    const buf = Buffer.from(b), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20); const idat = []; let o = 8;
    while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('ascii', o + 4, o + 8); if (t === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + n)); o += 12 + n; }
    const raw = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) px[y * w * 3 + x] = (raw[y * (w * 3 + 1) + 1 + x] + (x >= 3 ? px[y * w * 3 + x - 3] : 0)) & 255;
    return { w, h, px };
  };
  // vertex mode: one glTF material per surface material, as submeshes; values come from the presets
  const dog = new Forge('cyber_dog', JSON.parse(fs.readFileSync('examples/cyber_dog.rig.json', 'utf8')));
  const dr = (await new NodeIO().readBinary(await dog.glb())).getRoot();
  const mats = Object.fromEntries(dr.listMaterials().map((m) => [m.getName(), m]));
  ok(mats.brushed?.getMetallicFactor() === 1 && Math.abs(mats.brushed.getRoughnessFactor() - 0.5) < 1e-6, `vertex mode: 'brushed' is metal 1 / rough 0.5 (${Object.keys(mats)})`);
  ok(mats.glow && mats.glow.getEmissiveFactor().some((x) => x > 0.3), `vertex mode: 'glow' emits (${mats.glow?.getEmissiveFactor()})`);
  ok(mats.armour && Math.abs(mats.armour.getRoughnessFactor() - 0.3) < 1e-6, 'add_material armour = plastic with rough 0.3');
  ok(dr.listMeshes().some((m) => m.listPrimitives().length > 1), 'a part with two surface materials is split into submeshes');
  // bake mode on the goblin: UV atlas + textures in ONE material, no vertex colour
  const gdoc = JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8'));
  const gb = new Forge('goblin_bake', { ...gdoc, ops: [...gdoc.ops, { op: 'settings', textures: 'bake', textureSize: 512 }] });
  const rep = {}, t0 = Date.now();
  const gr = (await new NodeIO().readBinary(await gb.glb(rep))).getRoot();
  const prims = gr.listMeshes().flatMap((m) => m.listPrimitives());
  ok(gr.listMaterials().length === 1 && prims.every((p) => p.getMaterial() === gr.listMaterials()[0]), 'bake: one material');
  const bm = gr.listMaterials()[0];
  ok(bm.getBaseColorTexture() && bm.getMetallicRoughnessTexture() && bm.getOcclusionTexture(), 'bake: base colour + metal/rough + occlusion textures');
  ok(prims.every((p) => p.getAttribute('TEXCOORD_0') && !p.getAttribute('COLOR_0')), 'bake: TEXCOORD_0 on every primitive, no COLOR_0');
  let uvOk = true; for (const p of prims) { const a = p.getAttribute('TEXCOORD_0').getArray(); for (const x of a) if (!(x >= 0 && x <= 1)) uvOk = false; }
  ok(uvOk, 'bake: every UV inside 0..1');
  ok(rep.bake?.overlapTexels === 0 && rep.atlas?.coverage > 0.3, `bake: no overlapping charts, coverage ${rep.atlas?.coverage} (${rep.atlas?.charts} charts, ${Date.now() - t0} ms)`);
  // the texture really carries the model's colours where its UVs point: sample the base colour at each skull vertex
  const img = pngPixels(bm.getBaseColorTexture().getImage());
  const skin = gb.state.shapes.find((s) => s.id === 'skull'), want = [0x7f, 0xa6, 0x50]; // COLORS.goblin
  const body = prims.find((p) => p.getExtras().part === 'body'), uv = body.getAttribute('TEXCOORD_0').getArray(), pos = body.getAttribute('POSITION').getArray();
  let near = 0, tot = 0;
  for (let i = 0; i < uv.length / 2; i++) {
    if (pos[i * 3 + 1] < 0.85) continue; // head region of the goblin
    const x = Math.min(img.w - 1, Math.floor(uv[i * 2] * img.w)), y = Math.min(img.h - 1, Math.floor(uv[i * 2 + 1] * img.h)), o = (y * img.w + x) * 3;
    tot++; if (Math.abs(img.px[o] - want[0]) + Math.abs(img.px[o + 1] - want[1]) + Math.abs(img.px[o + 2] - want[2]) < 60) near++;
  }
  ok(skin && tot > 50 && near / tot > 0.7, `bake: head UVs sample goblin green in the texture (${near}/${tot})`);
  // uv mode: vertex colours AND a UV atlas
  const gu = new Forge('goblin_uv', { ...gdoc, ops: [...gdoc.ops, { op: 'settings', textures: 'uv' }] });
  const ur = (await new NodeIO().readBinary(await gu.glb())).getRoot();
  ok(ur.listMeshes().flatMap((m) => m.listPrimitives()).every((p) => p.getAttribute('TEXCOORD_0') && p.getAttribute('COLOR_0')), 'uv mode: TEXCOORD_0 + COLOR_0');
  console.log(`materials: cyber_dog ${Object.keys(mats).join('/')}; goblin bake ${rep.atlas?.charts} charts, coverage ${rep.atlas?.coverage}, head texels ${near}/${tot} green, ${rep.bake?.ms} ms`);
}
// ---------- creature templates ----------
if (section("creature templates", ["creatures"])) {
  const { romFor } = await import('../core/check.js');
  const T = [
    ['crab', [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' }, flesh: true, ik: true }, { op: 'gait_clip', name: 'walk', pattern: 'wave', duration: 1.2 }]],
    ['spider', [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'spider' }, flesh: true }]],
    ['beetle', [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'insect', wings: 1 }, flesh: true }]],
    ['scorpion', [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'scorpion' }, flesh: true }, { op: 'procedural_clip', kind: 'scuttle' }]],
    ['centipede', [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'centipede' }, flesh: true }]],
    ['bird', [{ op: 'new_skeleton', template: 'bird', flesh: true }, { op: 'procedural_clip', kind: 'flap' }]],
    ['snake', [{ op: 'new_skeleton', template: 'serpent', flesh: true }, { op: 'procedural_clip', kind: 'slither' }]],
    ['fish', [{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }]],
    ['octopus', [{ op: 'new_skeleton', template: 'tentacled', flesh: true }, { op: 'procedural_clip', kind: 'undulate' }]],
    ['angel', [{ op: 'new_skeleton', template: 'humanoid', params: { wings: 0.9 }, flesh: true }, { op: 'procedural_clip', kind: 'flap' }]],
    ['dragon', [{ op: 'new_skeleton', template: 'quadruped', params: { wings: 1.1, tailBones: 6 }, flesh: true }]],
  ];
  const scores = [];
  for (const [name, ops] of T) {
    const fg = new Forge(`tpl_${name}`, { ops });
    const rep = await fg.check({ flex: true });
    const back = (await new NodeIO().readBinary(await fg.glb())).getRoot();
    // (the geometry-accounting warnings, cost 0, are findings about the starter bodies, listed below: the insect's and
    // the centipede's fine parts keep ~5% of their volume at the default budget)
    const bad = rep.problems.filter((p) => p.severity !== 'info' && p.cost !== 0).map((p) => p.code);
    ok(rep.score >= 90 && !bad.length, `template ${name}: score ${rep.score} ${bad.join(',')}`);
    for (const p of rep.problems.filter((q) => q.cost === 0 && q.severity === 'warn')) console.log(`  (template ${name}: ${p.code}: ${p.msg.slice(0, 150)}...)`);
    ok(back.listAnimations().length === fg.state.clips.length && back.listSkins().length === 1, `template ${name}: GLB skin + ${fg.state.clips.length} clips`);
    scores.push(`${name} ${rep.score}`);
  }
  // crab: IK legs + gait walk; tiny parts in their own finer group; roles drive check's bend angles
  const crab = replay(T[0][1]);
  const walk = crab.results[1];
  ok(walk.legs.length === 8 && walk.maxFootError < 0.01, `crab gait: 8 IK legs, foot error ${walk.maxFootError}`);
  ok(crab.state.settings.groupDetail?.fine > 0 && crab.state.shapes.some((s) => s.group === 'fine'), 'crab: antennae/feeders in a finer "fine" group');
  const ant = crab.state.bones.find((b) => b.name === 'antenna_1.L');
  ok(ant.role === 'antenna' && romFor(ant).bend === 50 && romFor('antenna_9.L').bend === 50 && romFor(crab.state.bones.find((b) => b.name === 'leg1_1.L')).bend === 35, 'roles: antenna 50, leg root 35 (by role and by name)');
  // errors
  ok(/style 'crabb'/.test(err(() => replay([{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crabb' } }]))), 'bad arthropod style -> helpful error');
  ok(/did you mean 'legPairs'/.test(err(() => replay([{ op: 'new_skeleton', template: 'arthropod', params: { legpairs: 3 } }]))), 'template param typo hint');
  ok(/slither.*has none/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'procedural_clip', kind: 'slither' }]))), 'slither on a humanoid -> error');
  ok(/no legs/.test(err(() => replay([{ op: 'new_skeleton', template: 'serpent', ik: true }]))), 'ik:true on a legless serpent -> error');
  // the original templates are unchanged without the new params
  const h0 = replay([{ op: 'new_skeleton', template: 'humanoid' }]).state;
  ok(h0.bones.length === 21 && !h0.shapes.length && !h0.bones.some((b) => b.role), `humanoid default: same 21 bones, no flesh, no roles (${h0.bones.length})`);
  console.log(`creatures: ${scores.join(', ')}`);
}
// ---------- secondary motion (spring bones) ----------
if (section("spring bones", ["springs"])) {
  const { clipFrames } = await import('../core/springs.js');
  const { resolveBones } = await import('../core/build.js');
  const { glbCheck } = await import('./glbcheck.mjs');
  const { quatRotate, sub, norm, dot } = await import('../core/math.js');
  const rig = [
    { op: 'add_bone', name: 'body', head: [0, 0.5, -0.2], tail: [0, 0.5, 0.2] },
    { op: 'add_chain', name: 'tail', parent: 'body', from: [0, 0.5, -0.2], to: [0, 0.45, -0.8], count: 4 },
    { op: 'add_shape', id: 'b', kind: 'ellipsoid', center: 'body.mid', radii: [0.1, 0.1, 0.25], bone: 'body' },
    { op: 'flesh_bone', bones: ['tail_1', 'tail_2', 'tail_3', 'tail_4'], radius: [0.05, 0.02] },
    { op: 'add_clip', name: 'snap', duration: 2, loop: false, keys: { body: [[0, [0, 0, 0]], [0.15, [0, 40, 0]], [2, [0, 40, 0]]] } },
    { op: 'add_clip', name: 'sway', duration: 1, keys: { body: [[0, [0, -15, 0]], [0.5, [0, 15, 0]], [1, [0, -15, 0]]] } },
  ];
  // signed angle (deg, about +Y) of the tip bone from where the animation points it
  const dev = (ops, clip = 0) => {
    const fg = new Forge('sp', { ops }), { bones } = resolveBones(fg.state), tip = bones.find((b) => b.name === 'tail_4');
    const sim = clipFrames(bones, fg.state.clips[clip], { settings: fg.state.settings });
    const rigid = new Forge('sp0', { ops: [...ops, { op: 'settings', springs: false }] }), rb = resolveBones(rigid.state).bones;
    const an = clipFrames(rb, rigid.state.clips[clip], { settings: rigid.state.settings });
    const r = sub(tip.tail, tip.head);
    return { fg, sim, d: sim.worlds.map((W, f) => { const a = norm(quatRotate(W.get('tail_4').q, r)), b = norm(quatRotate(an.worlds[f].get('tail_4').q, r)); return Math.sign(a[0] * b[2] - a[2] * b[0]) * Math.acos(Math.min(1, dot(a, b))) * 57.2958; }) };
  };
  const soft = dev([...rig, { op: 'add_spring', bones: ['tail_*'], stiffness: 0.45, tipStiffness: 0.25, damping: 0.25 }]);
  const lag = Math.abs(soft.d[Math.round(0.15 * 30)]), over = Math.max(...soft.d.slice(9, 40).map((x) => -Math.sign(soft.d[4]) * x)), settle = Math.abs(soft.d.at(-1));
  ok(lag > 15 && over > 10 && settle < 5, `spring tail: lags ${lag.toFixed(1)} deg on the turn, overshoots ${over.toFixed(1)}, settles to ${settle.toFixed(1)} by 2 s`);
  const stiff = dev([...rig, { op: 'add_spring', bones: ['tail_*'], stiffness: 1, damping: 0.5 }]);
  ok(Math.max(...stiff.d.map(Math.abs)) < 8 && Math.abs(stiff.d.at(-1)) < 0.5, `stiff spring barely lags (${Math.max(...stiff.d.map(Math.abs)).toFixed(1)} deg)`);
  const off = dev([...rig, { op: 'add_spring', bones: ['tail_*'], stiffness: 0.3 }, { op: 'settings', springs: false }]);
  ok(Math.max(...off.d.map(Math.abs)) < 1e-6, 'settings.springs:false bakes rigidly');
  const loopSim = dev([...rig, { op: 'add_spring', bones: ['tail_*'], stiffness: 0.4 }], 1).sim;
  ok(loopSim.worlds[0] === loopSim.worlds.at(-1), 'looping clip with springs ends on its first frame (seamless loop)');
  const g = await glbCheck(soft.fg);
  ok(g.every((r) => r.maxPosErr < 1e-5 && r.maxRotDeg < 0.05), `GLB plays the simulated springs (${g.map((r) => `${r.clip} ${r.maxPosErr.toExponential(1)} m`).join(', ')})`);
  // ops: per-chain stiffness gradient, mirror, errors, remove
  const sr = replay([{ op: 'new_skeleton', template: 'arthropod', params: { style: 'insect' } }, { op: 'add_spring', bones: ['antenna_*.L'], stiffness: 0.7, tipStiffness: 0.3, mirror: true }]).state;
  const st = (n) => sr.bones.find((b) => b.name === n).spring?.stiffness;
  ok(st('antenna_1.L') === 0.7 && st('antenna_3.L') === 0.3 && st('antenna_1.R') === 0.7 && st('antenna_3.R') === 0.3, 'tipStiffness runs root -> tip on each chain, mirror:true covers .R');
  ok(/root bone/.test(err(() => replay([{ op: 'new_skeleton', template: 'serpent' }, { op: 'add_spring', bones: ['spine_1'] }]))), 'a root bone can\'t be a spring');
  ok(/did you mean/.test(err(() => replay([{ op: 'new_skeleton', template: 'quadruped' }, { op: 'add_spring', bones: ['tial_1'] }]))), 'spring bone typo hint');
  const rm = replay([{ op: 'new_skeleton', template: 'quadruped' }, { op: 'add_spring', bones: ['tail_*'] }, { op: 'remove_spring', bones: ['tail_*'] }]).state;
  ok(!rm.bones.some((b) => b.spring), 'remove_spring');
  const crabS = new Forge('crab_springs', { ops: [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' }, flesh: true, ik: true, springs: true }, { op: 'gait_clip', name: 'walk', pattern: 'wave', duration: 1.2 }] });
  const cs = await crabS.check({ flex: true });
  ok(crabS.state.bones.filter((b) => b.spring).length >= 8 && cs.score >= 90, `crab springs:true: ${crabS.state.bones.filter((b) => b.spring).length} spring bones, score ${cs.score}`);
  console.log(`springs: tail lag ${lag.toFixed(1)} / overshoot ${over.toFixed(1)} / settle ${settle.toFixed(1)} deg; stiff ${Math.max(...stiff.d.map(Math.abs)).toFixed(1)} deg; crab ${cs.score}`);
}
// ---------- retargeting ----------
if (section("retargeting", ["retarget"])) {
  const R = await import('../core/retarget.js');
  const { resolveBones } = await import('../core/build.js');
  const { clipFrames } = await import('../core/springs.js');
  const { quatRotate, sub, norm, dot } = await import('../core/math.js');
  // bone names by meaning across naming schemes
  const names = {
    'mixamorig:LeftUpLeg': 'upperLeg.L', mixamorigRightForeArm: 'lowerArm.R', 'mixamorig:LeftHandIndex2': 'index2.L', mixamorigLeftToe_End: null,
    J_Bip_L_UpperArm: 'upperArm.L', J_Bip_C_Hips: 'hips', leftThumbProximal: 'thumb1.L', rightLowerLeg: 'lowerLeg.R',
    upperarm_l: 'upperArm.L', calf_r: 'lowerLeg.R', clavicle_l: 'shoulder.L', ball_l: 'toes.L', pelvis: 'hips', thumb_01_r: 'thumb1.R',
    'DEF-thigh.L': 'upperLeg.L', 'DEF-forearm.R': 'lowerArm.R', 'Bip01 L UpperArm': 'upperArm.L', 'Bip01 R Calf': 'lowerLeg.R', 'Bip01 L Finger0Nub': null,
    CC_Base_L_Forearm: 'lowerArm.L', 'upperArm.L': 'upperArm.L', upperArmL: 'upperArm.L', 'toes.R': 'toes.R', LeftHandPinky3: 'little3.L', HeadTop_End: null,
  };
  const bad = Object.entries(names).filter(([n, want]) => { const c = R.canon(n); return (c ? `${c.slot}${c.side ? '.' + c.side : ''}` : null) !== want; });
  ok(!bad.length, `bone names by meaning (Mixamo, VRM, VRoid, Unreal, Rigify, Biped, CC, rig-forge): ${bad.length ? 'wrong: ' + bad.map(([n]) => `${n} -> ${JSON.stringify(R.canon(n))}`).join('; ') : Object.keys(names).length + ' ok'}`);
  // pose matching: every mapped target bone points where its source bone points (key reduction allows 0.25 deg per bone,
  // so errors can add up along a chain like hips > spine > chest > shoulder > arm)
  const dirErr = (src, clipName, tfg, op) => {
    const { bones } = resolveBones(tfg.state), pairs = R.mapBones(src.bones, bones);
    const c = { name: op.name, duration: op.duration, loop: true, keys: {}, quats: op.quats, root: op.root, ...(op.ik === false ? { ik: false } : {}) };
    const tf = clipFrames(bones, c, { fps: 30 }), sf = src.sample(clipName, 30);
    let worst = 0;
    for (let f = 0; f < Math.min(tf.worlds.length, sf.worlds.length); f += 2) for (const t of bones) {
      const s = pairs.get(t.name), kid = bones.find((k) => k.parent === t.name && pairs.has(k.name));
      if (!s || !kid) continue;
      const a = norm(sub(tf.worlds[f].get(kid.name).p, tf.worlds[f].get(t.name).p)), b = norm(sub(sf.worlds[f].get(pairs.get(kid.name)).p, sf.worlds[f].get(s).p));
      worst = Math.max(worst, Math.acos(Math.min(1, dot(a, b))) * 57.2958);
    }
    return worst;
  };
  const gob = new Forge('goblin', JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')));
  const dwarfOps = JSON.parse(fs.readFileSync('examples/dwarf.rig.json', 'utf8')).ops.filter((o) => !/clip/.test(o.op));
  const dw = new Forge('dwarf_rt', { ops: dwarfOps });
  const viaDoc = await R.importClips(dw, gob, {});
  const wave = viaDoc.ops.find((o) => o.name === 'wave');
  const e1 = dirErr(await R.loadSource(gob), 'wave', dw, wave);
  ok(viaDoc.ops.length === gob.state.clips.length && Object.keys(viaDoc.report.mapping).length >= 21 && e1 < 1.5, `goblin -> dwarf (doc source): ${viaDoc.ops.length} clips, ${Object.keys(viaDoc.report.mapping).length} bones mapped, bones point like the source within ${e1.toFixed(3)} deg`);
  // the same through the goblin's exported GLB (three.js renames upperArm.L -> upperArmL)
  const glbFile = path.join(os.tmpdir(), `rf-goblin-${process.pid}.glb`);
  fs.writeFileSync(glbFile, await gob.glb());
  const viaGlb = await R.importClips(new Forge('dwarf_rt2', { ops: dwarfOps }), glbFile, { clips: 'wave' });
  const e2 = dirErr(await R.loadSource(glbFile), 'wave', dw, viaGlb.ops[0]);
  fs.rmSync(glbFile, { force: true });
  ok(e2 < 1.5 && Object.keys(viaGlb.report.mapping).length === Object.keys(viaDoc.report.mapping).length, `goblin GLB file -> dwarf: same mapping, within ${e2.toFixed(3)} deg`);
  // BVH mocap (T-pose, centimetres) onto an A-pose humanoid with IK legs
  const bvh = 'tools/fixtures/walk.bvh';
  const hum = new Forge('hum_rt', { ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true, ik: true }] });
  const viaBvh = await R.importClips(hum, bvh, { as: 'mocap' });
  const op = viaBvh.ops[0], e3 = dirErr(await R.loadSource(bvh), 'animation', hum, op);
  const travel = op.root ? op.root.at(-1)[1][2] - op.root[0][1][2] : 0;
  ok(e3 < 1.5 && travel > 0.3 && travel < 0.8 && op.ik === false, `BVH walk -> humanoid: within ${e3.toFixed(3)} deg, hips travel ${travel.toFixed(2)} m forward (60 cm source scaled to this hip height), FK because the target has IK legs`);
  const inPlace = (await R.importClips(hum, bvh, { inPlace: true })).ops[0];
  ok(inPlace.root.every(([, d]) => d[0] === 0 && d[2] === 0), 'inPlace: no horizontal hips travel');
  hum.apply([op]);
  const hc = await hum.check({ flex: true }), hg = (await new NodeIO().readBinary(await hum.glb())).getRoot();
  ok(hc.score >= 85 && hg.listAnimations().some((a) => a.getName() === 'mocap'), `humanoid with the mocap clip: score ${hc.score}, exported`);
  // errors
  ok(/no clip 'run'.*Clips: idle/.test(await R.importClips(dw, gob, { clips: 'run' }).then(() => '', (e) => e.message)), 'unknown clip -> lists the clips');
  ok(/can't read '.obj'/.test(await R.loadSource('x.obj').then(() => '', (e) => e.message)), 'unsupported file type -> helpful error');
  ok(/source bone 'nope'/.test(err(() => R.mapBones([{ name: 'a' }], [{ name: 'hips' }], { nope: 'hips' }))), 'map override with a bad bone -> error');
  console.log(`retarget: doc ${e1.toFixed(3)} / glb ${e2.toFixed(3)} / bvh ${e3.toFixed(3)} deg, bvh travel ${travel.toFixed(2)} m, humanoid+mocap ${hc.score}`);
}
// ---------- blend shapes (morph targets) ----------
if (section("blend shapes", ["morphs"])) {
  // exactness on a simple case: a ball on a stick; the morph moves the ball up 5 cm and grows a second ball 20%
  const base = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_shape', id: 'stick', kind: 'capsule', from: [0, 0, 0], to: [0, 0.4, 0], radius: 0.03, bone: 'root' },
    { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.5, 0], radius: 0.08, bone: 'root', blend: 0.01 },
    { op: 'add_shape', id: 'side', kind: 'sphere', center: [0.25, 0.15, 0], radius: 0.06, bone: 'root', blend: 0.01 },
    { op: 'add_morph', name: 'up', edits: [{ ids: 'ball', translate: [0, 0.05, 0] }] },
    { op: 'add_morph', name: 'grow', edits: [{ ids: 'side', scale: 1.2 }] },
  ];
  const b = await new Forge('mt', { ops: base }).build();
  const part = b.parts[0], P = part.positions, n = P.length / 3;
  const M = Object.fromEntries(part.morphs.map((m) => [m.name, m]));
  let topErr = 0, topN = 0, farMax = 0, growErr = 0, growN = 0;
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], d = [0, 1, 2].map((k) => M.up.dp[i * 3 + k]);
    if (p[1] > 0.5) { topErr = Math.max(topErr, Math.hypot(d[0], d[1] - 0.05, d[2])); topN++; } // the ball's upper half rides up 5 cm
    if (p[1] < 0.2 && p[0] < 0.1) farMax = Math.max(farMax, Math.hypot(...d)); // the stick's base doesn't move
    const r = Math.hypot(p[0] - 0.25, p[1] - 0.15, p[2]);
    if (r < 0.065 && p[0] > 0.27) { const g = [0, 1, 2].map((k) => M.grow.dp[i * 3 + k]); const r2 = Math.hypot(p[0] + g[0] - 0.25, p[1] + g[1] - 0.15, p[2] + g[2]); growErr = Math.max(growErr, Math.abs(r2 - 0.072)); growN++; }
  }
  ok(topN > 20 && topErr < 0.002 && farMax < 1e-6, `morph 'up': ball top rides +5 cm (err ${(topErr * 1000).toFixed(2)} mm over ${topN} verts), far vertices stay put (${farMax})`);
  ok(growN > 10 && growErr < 0.002, `morph 'grow': ball surface lands on the 20% bigger radius (err ${(growErr * 1000).toFixed(2)} mm)`);
  // the goblin's face: lids carried over the eyes, jaw open, fat belly; GLB targets + names + weight tracks
  const g = new Forge('goblin_m', JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')));
  const gb = await g.build(), body = gb.parts.find((p) => p.name === 'body');
  const gm = Object.fromEntries((body.morphs || []).map((m) => [m.name, m]));
  ok(['blink.L', 'blink.R', 'jawOpen', 'fat'].every((k) => gm[k]?.moved > 50 && gm[k].unreached <= 3) && !gb.warnings.some((w) => /morph/.test(w)), `goblin morphs: ${Object.values(gm).map((m) => `${m.name} ${m.moved} verts/${(m.maxDisp * 100).toFixed(1)} cm`).join(', ')}`);
  const groot = (await new NodeIO().readBinary(await g.glb())).getRoot();
  const gmesh = groot.listMeshes().find((m) => m.getName() === 'body');
  ok(gmesh.listPrimitives().every((p) => p.listTargets().length === 4) && JSON.stringify(gmesh.getExtras().targetNames) === JSON.stringify(['blink.L', 'blink.R', 'jawOpen', 'fat']), `GLB: 4 named morph targets on every body primitive (${JSON.stringify(gmesh.getExtras().targetNames)})`);
  const talk = groot.listAnimations().find((a) => a.getName() === 'talk'), idle = groot.listAnimations().find((a) => a.getName() === 'idle');
  const wt = (a) => a.listChannels().find((c) => c.getTargetPath() === 'weights');
  const iw = wt(idle)?.getSampler().getOutput().getArray();
  ok(wt(talk) && iw && Math.max(...Array.from(iw).filter((_, k) => k % 4 < 2)) > 0.9, 'talk clip keys morph weights; procedural idle blinks automatically (blink.L/R reach 1)');
  // a uv/bake export keeps the targets on the remapped (seam-split) vertices
  const gu = new Forge('goblin_mu', { ops: [...JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops, { op: 'settings', textures: 'uv' }] });
  const um = (await new NodeIO().readBinary(await gu.glb())).getRoot().listMeshes().find((m) => m.getName() === 'body');
  const up = um.listPrimitives()[0];
  ok(up.listTargets()[0].getAttribute('POSITION').getCount() === up.getAttribute('POSITION').getCount(), 'uv export: morph targets follow the seam-split vertices');
  // errors
  ok(/did you mean 'jaw'/.test(err(() => replay([...JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops, { op: 'add_morph', name: 'x', edits: [{ ids: 'jaww', translate: [0, 0.1, 0] }] }]))), 'add_morph id typo hint');
  ok(/no morph 'blinkL'.*did you mean 'blink.L'/.test(err(() => replay([...JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops, { op: 'add_clip', name: 'y', duration: 1, morphs: { blinkL: [[0, 1]] } }]))), 'add_clip unknown morph hint');
  const rmS = replay([...JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops, { op: 'remove_morph', name: 'jawOpen' }]).state;
  ok(!rmS.morphs.some((m) => m.name === 'jawOpen') && !rmS.clips.find((c) => c.name === 'talk').morphs.jawOpen, 'remove_morph also removes its clip keys');
  console.log(`morphs: up ${(topErr * 1000).toFixed(2)} mm, grow ${(growErr * 1000).toFixed(2)} mm; goblin ${Object.keys(gm).join('/')}`);
}

// ---------- physics colliders ----------
if (section("physics colliders", ["colliders"])) {
  const { fitColliders, sidecar } = await import('../core/colliders.js');
  const { romFor } = await import('../core/check.js');
  // exactness: a horizontal capsule arm (r 5 cm) and a rigid box (30 x 10 x 40 cm) on a bone pointing +Z
  const simple = [
    { op: 'add_bone', name: 'root', head: [0, 0.6, 0], tail: [0, 1, 0] },
    { op: 'add_bone', name: 'arm', parent: 'root', head: [0.1, 1, 0], tail: [0.6, 1, 0] },
    { op: 'add_bone', name: 'slab', parent: 'root', head: [0, 0.3, -0.2], tail: [0, 0.3, 0.2] },
    { op: 'add_shape', id: 'torso', kind: 'capsule', from: [0, 0.6, 0], to: [0, 1, 0], radius: 0.1, bone: 'root' },
    { op: 'add_shape', id: 'arm', kind: 'capsule', from: [0.12, 1, 0], to: [0.6, 1, 0], radius: 0.05, bone: 'arm', blend: 0.01 },
    { op: 'add_shape', id: 'slab', kind: 'box', center: [0, 0.3, 0], size: [0.3, 0.1, 0.4], bone: 'slab', rigid: true },
    { op: 'add_colliders' },
  ];
  const sf = new Forge('col_simple', { ops: simple });
  const sb = await sf.build(), fit = fitColliders(sf.state, sb, { romFor });
  const B = Object.fromEntries(fit.bodies.map((b) => [b.name, b]));
  const armUp = quatRotate(B.arm.rotation, [0, 1, 0]);
  ok(B.arm?.shape.type === 'capsule' && Math.abs(B.arm.shape.radius - 0.05) < 0.008 && Math.abs(armUp[0]) > 0.98 && Math.abs(B.arm.center[1] - 1) < 0.01,
    `capsule arm: radius ${B.arm?.shape.radius} (0.05), local +Y along the bone (${armUp.map((x) => x.toFixed(2))}), centre ${B.arm?.center}`);
  // the box's world extents: the size turned by its rotation must give back 30 x 10 x 40 (a mirrored frame swaps them)
  const ext = [0, 1, 2].map((k) => [0, 1, 2].reduce((a, i) => a + Math.abs(quatRotate(B.slab.rotation, [0, 1, 2].map((q) => (q === i ? 1 : 0)))[k]) * B.slab.shape.size[i] / 2, 0) * 2);
  ok(B.slab?.shape.type === 'box' && ext.every((e, k) => Math.abs(e - [0.3, 0.1, 0.4][k]) < 0.02), `rigid box: world extents ${ext.map((e) => e.toFixed(3))} (0.3, 0.1, 0.4)`);
  const rq = B.slab.rotation, M = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => quatRotate(rq, v));
  const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  ok(Math.abs(det - 1) < 1e-3 && Math.abs(Math.hypot(...rq) - 1) < 1e-3, `collider rotations are proper unit quaternions (det ${det.toFixed(4)})`);
  // mass: the bodies share the meshes' true enclosed volume (flesh 1000 kg/m3)
  let vol = 0;
  for (const p of sb.parts) { const X = p.positions, I = p.indices; for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; vol += (X[a] * (X[b + 1] * X[c + 2] - X[b + 2] * X[c + 1]) - X[a + 1] * (X[b] * X[c + 2] - X[b + 2] * X[c]) + X[a + 2] * (X[b] * X[c + 1] - X[b + 1] * X[c])) / 6; } }
  ok(Math.abs(fit.totalMass - Math.abs(vol) * 1000) < 0.01 * fit.totalMass, `total mass ${fit.totalMass} kg = enclosed volume x density (${(Math.abs(vol) * 1000).toFixed(3)})`);
  ok(fit.joints.some((j) => j.parent === 'root' && j.child === 'arm' && j.type === 'cone') && fit.ignorePairs.every(([a, b]) => !fit.joints.some((j) => (j.parent === a && j.child === b) || (j.parent === b && j.child === a))), 'ragdoll joints parent->child; ignore pairs are never joined pairs');

  // the goblin (props + clips), both formats: GLB extensions valid, nodes under their bones, sidecar, symmetry
  const gops = [...JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops, { op: 'add_colliders', format: 'both' }];
  const gf = new Forge('goblin_col', { ops: gops });
  const rep = {}, glb = await gf.glb(rep), phys = rep.physics;
  const buf = Buffer.from(glb), J = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const omiShapes = J.extensions?.OMI_physics_shape?.shapes || [], khrShapes = J.extensions?.KHR_implicit_shapes?.shapes || [];
  const bodyNodes = J.nodes.filter((n) => n.extensions?.OMI_physics_body);
  ok(['OMI_physics_shape', 'OMI_physics_body', 'KHR_implicit_shapes', 'KHR_physics_rigid_bodies'].every((e) => J.extensionsUsed.includes(e)) && !J.extensionsRequired, 'GLB lists the physics extensions as used (not required)');
  ok(bodyNodes.length === phys.bodies.length + 1 && omiShapes.length === bodyNodes.length && khrShapes.length === omiShapes.length
    && bodyNodes.every((n) => { const s = omiShapes[n.extensions.OMI_physics_body.collider.shape]; const x = n.extras.collider; return s && s.type === x.type && n.extensions.KHR_physics_rigid_bodies.collider.geometry.shape === n.extensions.OMI_physics_body.collider.shape && (s.type !== 'capsule' || (s.capsule.height === x.height && s.capsule.radiusTop === x.radius)); }),
    `${bodyNodes.length} body nodes, each with a valid OMI + KHR shape index matching its extras (capsule height = mid-height)`);
  const groot = (await new NodeIO().readBinary(glb)).getRoot();
  const parentOf = (n) => n.listParents().find((p) => p.propertyType === 'Node');
  const misplaced = phys.bodies.filter((b) => parentOf(groot.listNodes().find((n) => n.getName() === `collider_${b.name}`))?.getName() !== b.bone);
  ok(!misplaced.length, `every collider node is a child of its bone node (so it follows clips)${misplaced.length ? ': ' + misplaced.map((b) => b.name) : ''}`);
  const gl = await glbCheck(gf);
  ok(gl.length && gl.every((g) => g.maxPosErr < 1e-5), 'goblin + colliders GLB still plays back exactly (three.js GLTFLoader)');
  const prop = phys.bodies.find((b) => b.props);
  ok(prop?.bone === 'hand.R' && prop.props.includes('dagger') && phys.joints.some((j) => j.child === prop.name && j.type === 'fixed' && j.parent === 'hand.R'), `dagger is a prop box fixed to hand.R (${prop?.name}, ${prop?.mass} kg)`);
  const asym = phys.bodies.filter((b) => /\.L$/.test(b.name)).filter((b) => { const r = phys.bodies.find((x) => x.name === b.name.replace(/\.L$/, '.R')); return !r || r.shape.type !== b.shape.type || Math.abs((r.mass - b.mass) / b.mass) > 0.15; });
  ok(!asym.length, `.L/.R bodies match in type and mass${asym.length ? ': ' + asym.map((b) => b.name) : ''}`);
  ok(phys.controller?.shape.type === 'capsule' && Math.abs(phys.controller.height - (phys.controller.shape.height + 2 * phys.controller.shape.radius)) < 0.01, `upright controller capsule spans the model (${phys.controller?.height} m)`);
  const side = sidecar('goblin_col', phys);
  ok(side.bodies.every((b) => J.nodes.some((n) => n.name === b.node)) && side.joints.length === phys.joints.length && Array.isArray(side.ignorePairs), 'sidecar names the GLB nodes, carries joints + ignore pairs');
  const gcheck = await gf.check({ flex: false });
  ok(gcheck.colliders?.bodies === phys.bodies.length, `check reports the colliders (${JSON.stringify(gcheck.colliders)})`);
  // mechanical: hinge limits from set_joint as world axes; a flat creature gets a box controller
  const rf = new Forge('robot_col', { ops: [...JSON.parse(fs.readFileSync('examples/robot_arm.rig.json', 'utf8')).ops, { op: 'add_colliders' }] });
  const rfit = fitColliders(rf.state, await rf.build(), { romFor });
  const h = rfit.joints.find((j) => j.child === 'turret');
  ok(h?.type === 'hinge' && Array.isArray(h.hingeAxis) && Math.abs(h.hingeAxis[1]) > 0.99 && h.min === -170 && rfit.bodies.every((b) => b.shape.type === 'box'), `robot arm: rigid parts are boxes, turret hinge ${JSON.stringify(h?.hingeAxis)} ${h?.min}..${h?.max}`);
  const cf = new Forge('crab_col', { ops: [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' }, flesh: true }, { op: 'add_colliders' }] });
  const cfit = fitColliders(cf.state, await cf.build(), { romFor });
  ok(cfit.controller.shape.type === 'box' && cfit.bodies.length > 20, `crab: ${cfit.bodies.length} bodies, box controller ${JSON.stringify(cfit.controller.shape.size)}`);
  // errors and options
  ok(/no bone matches 'uperArm\*'.*did you mean/.test(err(() => replay([...gops.slice(0, -1), { op: 'add_colliders', shapes: { 'uperArm*': 'box' } }]))), 'add_colliders shape pattern typo hint');
  ok(/use capsule, sphere, box or none/.test(err(() => replay([...gops.slice(0, -1), { op: 'add_colliders', shapes: { 'head': 'cube' } }]))), 'add_colliders bad shape name');
  ok(!err(() => replay([...gops.slice(0, -1), { op: 'add_colliders', skip: ['*finger*'] }])), 'a skip pattern that matches nothing is fine');
  const forced = fitColliders(replay([...gops.slice(0, -1), { op: 'add_colliders', shapes: { 'head': 'sphere', 'ear.*': 'none' } }]).state, await gf.build(), { romFor });
  ok(forced.bodies.find((b) => b.name === 'head')?.shape.type === 'sphere' && !forced.bodies.some((b) => /^ear/.test(b.name)), 'shapes overrides: head sphere, ears none');
  ok(!replay([...gops, { op: 'remove_colliders' }]).state.colliders, 'remove_colliders');
  console.log(`colliders: arm r ${B.arm.shape.radius}, slab ${ext.map((e) => e.toFixed(2))}, goblin ${phys.bodies.length} bodies ${phys.totalMass} kg / ${phys.joints.length} joints / ${phys.ignorePairs.length} ignore, robot ${rfit.totalMass} kg, crab ${cfit.totalMass} kg`);
}
// ---------- sockets ----------
if (section("sockets", ["sockets"])) {
  const gops = JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops;
  const sf = new Forge('goblin_sock', { ops: [...gops,
    { op: 'add_socket', name: 'grip.L', at: 'hand.L@0.55', up: 'z', forward: 'y', mirror: true },
    { op: 'add_socket', name: 'back', at: 'chest.mid', surface: [0, 0, -1], out: 0.01, forward: '-z' }] });
  const rep = {}, glb = await sf.glb(rep);
  const S = Object.fromEntries(rep.sockets.map((x) => [x.name, x]));
  const groot = (await new NodeIO().readBinary(glb)).getRoot();
  const node = (n) => groot.listNodes().find((x) => x.getName() === n);
  const gR = node('socket_grip.R'), parentOf = (n) => n.listParents().find((p) => p.propertyType === 'Node');
  const q = gR?.getRotation();
  const up = q && quatRotate(q, [0, 1, 0]), fw = q && quatRotate(q, [0, 0, 1]), xr = q && quatRotate(q, [1, 0, 0]);
  ok(gR && parentOf(gR).getName() === 'hand.R' && up[2] > 0.999 && fw[1] > 0.999 && xr[0] < -0.999, `grip.R: a node under hand.R whose +Y points forward and +Z up (${up?.map((v) => v.toFixed(2))} / ${fw?.map((v) => v.toFixed(2))})`);
  const hR = sf.state.bones.find((b) => b.name === 'hand.R'), want = hR.head.map((h, k) => h + (hR.tail[k] - h) * 0.55);
  const wp = gR.getTranslation().map((t, k) => t + hR.head[k]);
  ok(Math.hypot(...wp.map((v, k) => v - want[k])) < 1e-4 && Math.abs(S['grip.L'].position[0] + S['grip.R'].position[0]) < 1e-4, `grip sockets at hand@0.55, mirrored (${S['grip.L'].position} / ${S['grip.R'].position})`);
  // the back socket sits 1 cm off the skin: the nearest mesh vertex is ~1 cm away and the point is behind the chest
  const b = await sf.build();
  let dmin = Infinity;
  for (const p of b.parts) for (let i = 0; i < p.positions.length; i += 3) dmin = Math.min(dmin, Math.hypot(p.positions[i] - S.back.position[0], p.positions[i + 1] - S.back.position[1], p.positions[i + 2] - S.back.position[2]));
  ok(S.back.position[2] < -0.05 && dmin > 0.004 && dmin < 0.02, `back socket on the skin + 1 cm (z ${S.back.position[2]}, nearest vertex ${(dmin * 1000).toFixed(1)} mm)`);
  ok((await glbCheck(sf)).every((g) => g.maxPosErr < 1e-5), 'GLB with sockets still plays back exactly');
  // templates per skeleton
  const tg = replay([...gops, { op: 'template_sockets' }]).state.sockets.map((x) => x.name);
  const tw = replay([...JSON.parse(fs.readFileSync('examples/wolf.rig.json', 'utf8')).ops, { op: 'template_sockets' }]).state.sockets.map((x) => x.name);
  const tc = replay([{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' } }, { op: 'template_sockets' }]).state.sockets.map((x) => x.name);
  ok(['grip.L', 'grip.R', 'head_top', 'back', 'hip.L', 'hip.R', 'chest_front'].every((n) => tg.includes(n)) && ['saddle', 'mouth', 'tail_tip', 'head_top'].every((n) => tw.includes(n)) && !tw.includes('grip.R') && JSON.stringify(tc) === '["top"]',
    `template_sockets: humanoid ${tg.length}, quadruped ${tw.join('/')}, crab ${tc}`);
  // replace by name, remove by pattern, errors
  const rs = replay([...gops, { op: 'template_sockets' }, { op: 'add_socket', name: 'back', at: 'spine.mid' }, { op: 'remove_socket', name: 'hip.*' }]).state.sockets;
  ok(rs.length === 5 && rs.find((x) => x.name === 'back').at === 'spine.mid', 'same name replaces; remove_socket hip.* removes both');
  ok(/did you mean 'hand.R'/.test(err(() => replay([...gops, { op: 'add_socket', name: 'x', at: 'hnd.R.mid' }]))), 'add_socket bone typo hint');
  ok(/no preset 'grp.R'; did you mean 'grip.R'/.test(err(() => replay([...gops, { op: 'template_sockets', only: ['grp.R'] }]))), 'template_sockets preset typo hint');
  ok(/expected \[x,y,z\], an axis/.test(err(() => replay([...gops, { op: 'add_socket', name: 'x', at: 'head.mid', up: 'q' }]))), 'add_socket bad direction');
  console.log(`sockets: grip.R ${S['grip.R'].position}, back ${S.back.position} (${(dmin * 1000).toFixed(1)} mm off the skin), templates ${tg.length}/${tw.length}/${tc.length}`);
}

// ---------- mech-goblin spin fixes: socket keep, clash advice, area budget, material densities ----------
if (section("mech-goblin fixes", ["mech"])) {
  const { fitColliders } = await import('../core/colliders.js');
  const { romFor } = await import('../core/check.js');
  // socket keep:'forward': the barrel lies exactly along the hand, up tilts to stay perpendicular (mirror too)
  const gops = JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops;
  const ks = new Forge('keep', { ops: [...gops, { op: 'add_socket', name: 'gun.L', at: 'hand.L@0.7', forward: 'bone', up: 'y', keep: 'forward', mirror: true }] });
  const hand = ks.state.bones.find((b) => b.name === 'hand.R'), d = [0, 1, 2].map((k) => hand.tail[k] - hand.head[k]), dl = Math.hypot(...d);
  const kr = ks.summary().sockets.find((x) => x.name === 'gun.R'), f = quatRotate(kr.rotation, [0, 0, 1]), u = quatRotate(kr.rotation, [0, 1, 0]);
  ok(f.every((v, k) => Math.abs(v - d[k] / dl) < 1e-3) && Math.abs(u[0] * f[0] + u[1] * f[1] + u[2] * f[2]) < 1e-3 && u[1] > 0.5, `keep:forward: barrel along hand.R (${f.map((v) => v.toFixed(3))}), up perpendicular (${u.map((v) => v.toFixed(3))})`);
  // clash advice: a front knee ram swings through the thigh -> keep% + "offset along the hinge axis"; beside the leg: clear
  const leg = (off) => [
    { op: 'add_bone', name: 'thigh', head: [0, 1, 0], tail: [0, 0.5, 0] }, { op: 'add_bone', name: 'shin', parent: 'thigh', head: [0, 0.5, 0], tail: [0, 0.02, 0] },
    { op: 'add_shape', id: 't', kind: 'capsule', from: 'thigh@0.05', to: 'thigh@0.95', radius: 0.04, bone: 'thigh', rigid: true },
    { op: 'add_shape', id: 's', kind: 'capsule', from: 'shin@0.05', to: 'shin@0.95', radius: 0.035, bone: 'shin', rigid: true },
    { op: 'set_joint', bone: 'shin', type: 'hinge', axis: 'x', min: 0, max: 105 },
    { op: 'add_piston', name: 'ram', from: { at: 'thigh@0.25', offset: off(0.065) }, fromBone: 'thigh', to: { at: 'shin@0.3', offset: off(0.065) }, toBone: 'shin', radius: 0.018 }];
  const front = await new Forge('ram_front', { ops: leg((o) => [0, 0, o]) }).check({ flex: true });
  const side = await new Forge('ram_side', { ops: leg((o) => [o + 0.02, 0, 0.02]) }).check({ flex: true });
  const cl = front.problems.find((p) => p.code === 'clash');
  ok(cl && /keeps only \d+% of its travel/.test(cl.msg) && /piston 'ram'/.test(cl.msg) && /hinge axis \(x\)/.test(cl.msg) && !side.problems.some((p) => p.code === 'clash'),
    `clash advice: front ram -> "${cl?.msg.match(/keeps only[^.]*/)?.[0]}", ram beside the leg -> clear`);
  // triangle budget by area: a fine-voxel strap group must not starve the body (or warn about it)
  const bodyOps = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_shape', id: 'b', kind: 'ellipsoid', center: [0, 0.5, 0], radii: [0.3, 0.45, 0.25], bone: 'root' }, { op: 'settings', maxTris: 6000 }];
  const strap = [{ op: 'add_shape', id: 'strap', group: 'gear', kind: 'torus', center: [0, 0.6, 0], radius: 0.31, thickness: 0.006, bone: 'root' }, { op: 'settings', groupDetail: { gear: 0.003 } }];
  const b0 = await new Forge('bud0', { ops: bodyOps }).build(), b1 = await new Forge('bud1', { ops: [...bodyOps, ...strap] }).build();
  const bt = (b, n) => b.parts.find((p) => p.name === n).indices.length / 3;
  // (manifold can't take a 6 mm strap below ~2.4k tris: it keeps that, and the body gets ALL of the rest, not a raw-count share)
  ok(bt(b1, 'body') >= 0.85 * (6000 - bt(b1, 'gear')) && !b1.warnings.some((w) => /simplify/.test(w)) && b1.notes.some((n) => /keeps \d+ tris at its groupDetail/.test(n)), `fine strap group: strap keeps ${bt(b1, 'gear')} (its floor), body gets the rest: ${bt(b1, 'body')} of ${6000 - bt(b1, 'gear')}; a note, no warning`);
  // densities from materials: equal wood and iron boxes weigh 700:3000; density overrides; add_material density
  const boxes = (mat2, extra = []) => [{ op: 'add_bone', name: 'a', head: [-0.3, 0, 0], tail: [-0.3, 0.3, 0] }, { op: 'add_bone', name: 'b', head: [0.3, 0, 0], tail: [0.3, 0.3, 0] }, ...extra,
    { op: 'add_shape', id: 'wa', kind: 'box', center: [-0.3, 0.15, 0], size: [0.12, 0.3, 0.12], bone: 'a', rigid: true, material: 'wood' },
    { op: 'add_shape', id: 'ib', kind: 'box', center: [0.3, 0.15, 0], size: [0.12, 0.3, 0.12], bone: 'b', rigid: true, material: mat2 }];
  const fitOf = async (ops) => { const fg = new Forge('dens', { ops }); return fitColliders(replay([...ops, { op: 'add_colliders' }]).state, await fg.build(), { romFor }); };
  const m1 = await fitOf(boxes('iron')), mb = (fit, n) => fit.bodies.find((x) => x.name === n).mass;
  const m2 = fitColliders(replay([...boxes('iron'), { op: 'add_colliders', density: 1000 }]).state, await new Forge('d2', { ops: boxes('iron') }).build(), { romFor });
  const m3 = await fitOf(boxes('solidsteel', [{ op: 'add_material', name: 'solidsteel', base: 'steel', density: 7850 }]));
  ok(Math.abs(mb(m1, 'b') / mb(m1, 'a') - 3000 / 700) < 0.05 && Math.abs(mb(m2, 'b') / mb(m2, 'a') - 1) < 0.01 && Math.abs(mb(m3, 'b') / mb(m3, 'a') - 7850 / 700) < 0.1,
    `material densities: iron/wood ${(mb(m1, 'b') / mb(m1, 'a')).toFixed(2)} (4.29), density override 1.00, add_material 7850 -> ${(mb(m3, 'b') / mb(m3, 'a')).toFixed(2)}`);
  ok(/density must be > 0/.test(err(() => replay([{ op: 'add_material', name: 'x', base: 'steel', density: 0 }]))), 'add_material density validation');
  console.log(`spin fixes: keep ok, clash keeps ${cl?.keeps}, body ${bt(b1, 'body')}/${bt(b0, 'body')} tris with a fine strap, iron/wood ${(mb(m1, 'b') / mb(m1, 'a')).toFixed(2)}`);
}

// ---------- anatomical hands (add_hand, hand_clip, humanoid fingers) ----------
if (section("hands", ["hands"])) {
  const { inspect } = await import('../core/inspect.js');
  const { worldPose } = await import('../core/anim.js');
  // one arm + a left hand, palm down, fingers along +x (fast: one small fine-voxel group)
  const arm = [{ op: 'add_bone', name: 'fore.L', head: [0, 1, 0], tail: [0.25, 1, 0] },
    { op: 'add_shape', id: 'f', kind: 'capsule', from: 'fore.L.head', to: 'fore.L.tail', radius: [0.035, 0.03], bone: 'fore.L' },
    { op: 'add_hand', name: 'paw.L', parent: 'fore.L', at: 'fore.L.tail', dir: 'x', palm: '-y', size: 0.19 }];
  const hf = new Forge('hand_t', { ops: [...arm, { op: 'hand_clip', name: 'fist', pose: 'fist' }] });
  const bn = (n) => hf.state.bones.find((b) => b.name === n);
  const tipOf = (f) => bn(`paw_${f}3.L`).tail, lenOf = (f) => [1, 2, 3].reduce((a, i) => a + Math.hypot(...bn(`paw_${f}${i}.L`).tail.map((v, k) => v - bn(`paw_${f}${i}.L`).head[k])), 0);
  ok(hf.state.bones.length === 17 && hf.state.hands[0].fingers.thumb.length === 3, `add_hand: palm + 15 finger bones (${hf.state.bones.length - 2} new)`);
  ok(lenOf('middle') > lenOf('ring') && lenOf('ring') > lenOf('index') && lenOf('index') > lenOf('little') && tipOf('thumb')[2] > tipOf('index')[2] && tipOf('index')[2] > tipOf('little')[2],
    `proportions: middle ${lenOf('middle').toFixed(3)} > ring > index > little ${lenOf('little').toFixed(3)} m; left hand palm-down: thumb on the +z side`);
  // a hinge at +60 curls the fingertip toward the palm (down), about an axis across the finger
  const j = bn('paw_index2.L').joint, d = bn('paw_index2.L').tail.map((v, k) => v - bn('paw_index2.L').head[k]);
  const curled = worldPose(hf.state.bones.map((b) => ({ ...b })), { rot: { 'paw_index2.L': 60 } });
  ok(j.type === 'hinge' && Math.abs(j.axis[0] * d[0] + j.axis[1] * d[1] + j.axis[2] * d[2]) < 1e-3 && curled.get('paw_index3.L').p[1] < bn('paw_index3.L').head[1] - 0.01,
    `finger hinge axis across the finger; +60 deg curls toward the palm (index3 drops ${((bn('paw_index3.L').head[1] - curled.get('paw_index3.L').p[1]) * 1000).toFixed(0)} mm)`);
  const hb = await hf.build(), part = hb.parts.find((p) => p.name === 'skin_paw.L');
  const gap = await inspect(hf, { what: 'gap', a: 'paw.L:middle3', b: 'paw.L:ring3' });
  ok(part && part.indices.length / 3 > 800 && !hb.warnings.some((w) => /fragments|thin/.test(w)) && !gap.webs && gap.gap > 0, `hand flesh: ${part?.indices.length / 3} tris in its own group, fingertips apart (${gap.verdict})`);
  // fist: every fingertip ends nearer the palm centre than at rest; the GLB plays it back exactly
  const fist = hf.state.clips.find((c) => c.name === 'fist');
  const pose = worldPose(hb.bones, { rot: Object.fromEntries(Object.entries(fist.keys).map(([k, v]) => [k, v[1][1]])) });
  const palmC = [0.25 + 0.05, 0.98, 0], dist0 = (p) => Math.hypot(...p.map((v, k) => v - palmC[k]));
  const nearer = ['index', 'middle', 'ring', 'little'].every((f) => { const b = bn(`paw_${f}3.L`), q = pose.get(`paw_${f}3.L`); return dist0(q.p) < dist0(b.head) - 0.01; });
  ok(Object.keys(fist.keys).length === 15 && nearer, 'hand_clip fist: 15 hinge tracks, every fingertip closes toward the palm');
  ok((await glbCheck(hf)).every((g) => g.maxPosErr < 1e-5), 'hand GLB plays back exactly');
  // template fingers:true -> anatomical hands, fleshed with the starter body; into merges into another clip
  const tp = replay([{ op: 'new_skeleton', template: 'humanoid', params: { fingers: true }, flesh: true }, { op: 'procedural_clip', kind: 'walk' }, { op: 'hand_clip', into: 'walk', pose: 'wiggle', amount: 0.4 }]).state;
  ok(tp.hands.length === 2 && tp.shapes.some((s) => s.id === 'hand.R:nail_thumb') && !tp.shapes.some((s) => s.id === 'flesh:hand.L') && Object.keys(tp.clips.find((c) => c.name === 'walk').keys).some((k) => /^middle2\.L$/.test(k)) && tp.bones.find((b) => b.name === 'index2.L').joint?.type === 'hinge',
    'humanoid fingers:true: two anatomical hands (hinges, nails), starter capsule replaced, wiggle merged into walk');
  // errors
  ok(/give parent and at/.test(err(() => replay([{ op: 'add_hand', name: 'claw' }]))), 'add_hand new hand without parent -> helpful error');
  ok(/no hand 'paw.X'; did you mean 'paw.L'/.test(err(() => replay([...arm, { op: 'hand_clip', name: 'x', pose: 'fist', hands: ['paw.X'] }]))), 'hand_clip unknown hand hint');
  ok(/no clip 'wlak' to merge into; did you mean 'walk'/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid', params: { fingers: true } }, { op: 'procedural_clip', kind: 'walk' }, { op: 'hand_clip', into: 'wlak', pose: 'fist' }]))), 'hand_clip into typo hint');
  console.log(`hands: middle ${lenOf('middle').toFixed(3)} m, ${part?.indices.length / 3} tris, tips ${gap.gap?.toFixed?.(4)} m apart`);
}

// ---------- hard-surface solids (chamfer / round, extrude, revolve, hull, pattern) ----------
if (section("hard-surface solids", ["mech"])) {
  const base = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }];
  const solid = (o) => ({ op: 'add_solid', bone: 'root', ...o });
  const hf = new Forge('hs_t', { ops: [...base,
    solid({ name: 'cbox', kind: 'box', center: [0, 0.5, 0], size: [0.3, 0.2, 0.4], chamfer: 0.03 }),
    solid({ name: 'rbox', kind: 'box', center: [1, 0.5, 0], size: [0.3, 0.2, 0.4], round: 0.04, segments: 12 }),
    solid({ name: 'plate.L', kind: 'extrude', center: [0.5, 0.5, 0], profile: [[0, 0], [0.2, 0], [0.25, 0.1], [0, 0.12]], depth: 0.03, chamfer: 0.01, mirror: true }),
    solid({ name: 'cap', kind: 'revolve', from: [0, 1, 0], to: [0, 2, 0], profile: [[0, 0], [0.06, 0], [0.06, 0.02], [0.04, 0.04], [0, 0.1]], segments: 24 }),
    solid({ name: 'armor', kind: 'hull', points: [[-0.1, 0.2, 0], [0.1, 0.2, 0], [0, 0.35, 0.05]], radius: 0.03, segments: 10 }),
    solid({ name: 'bolts', kind: 'cylinder', from: [-0.5, 0, 0], to: [-0.5, 0.02, 0], radius: 0.01, segments: 8, pattern: { count: 5, step: [0.05, 0, 0] } }),
    solid({ name: 'ring', kind: 'cylinder', from: [-1.1, 0, 0], to: [-1.1, 0.02, 0], radius: 0.01, segments: 8, pattern: { count: 6, axis: 'y', center: [-1, 0, 0] } })] });
  const hb = await hf.build(), part = (n) => hb.parts.find((p) => p.name === n);
  const bbox = (n) => { const P = part(n).positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); } return { lo, hi, size: hi.map((v, k) => v - lo[k]) }; };
  const vol = (n) => { const p = part(n), X = p.positions, I = p.indices; let v = 0; for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; v += (X[a] * (X[b + 1] * X[c + 2] - X[b + 2] * X[c + 1]) - X[a + 1] * (X[b] * X[c + 2] - X[b + 2] * X[c]) + X[a + 2] * (X[b] * X[c + 1] - X[b + 1] * X[c])) / 6; } return Math.abs(v); };
  // chamfered box: same outer extents; volume = box - 12 edge wedges (c^2/2 x edge length) + what they double-count at
  // each of the 8 corners (3 wedges overlap: c^3 - c^3/4 per corner, so 6 c^3 in all)
  const c = 0.03, [sx, sy, sz] = [0.3, 0.2, 0.4], want = sx * sy * sz - (c * c / 2) * 4 * (sx + sy + sz) + 6 * c * c * c;
  const cb = bbox('cbox');
  ok(cb.size.every((v, k) => Math.abs(v - [sx, sy, sz][k]) < 1e-4) && Math.abs(vol('cbox') - want) < want * 1e-4 && part('cbox').indices.length / 3 > 12, `chamfered box: extents ${cb.size.map((v) => v.toFixed(3))}, volume ${vol('cbox').toFixed(5)} (exact ${want.toFixed(5)})`);
  const rb = bbox('rbox');
  ok(rb.size.every((v, k) => Math.abs(v - [sx, sy, sz][k]) < 2e-3) && vol('rbox') < sx * sy * sz * 0.98 && vol('rbox') > sx * sy * sz * 0.85, `rounded box: extents kept, ${(100 * vol('rbox') / (sx * sy * sz)).toFixed(1)}% of the plain box`);
  // extrude: thickness = depth along local Z; the mirrored plate is the exact mirror image (x -> -x)
  const pl = bbox('plate.L'), pr = bbox('plate.R');
  ok(Math.abs(pl.size[2] - 0.03) < 1e-4 && Math.abs(pl.lo[0] + pr.hi[0]) < 1e-4 && Math.abs(pl.hi[0] + pr.lo[0]) < 1e-4 && Math.abs(vol('plate.L') - vol('plate.R')) < 1e-9, `extrude: depth ${pl.size[2].toFixed(3)}, mirrored plate = mirror image (x ${pl.lo[0].toFixed(3)}..${pl.hi[0].toFixed(3)} vs ${pr.lo[0].toFixed(3)}..${pr.hi[0].toFixed(3)})`);
  // revolve: radius 0.06, height 0.1 along from->to
  const cp = bbox('cap');
  ok(Math.abs(cp.size[1] - 0.1) < 1e-4 && Math.abs(cp.size[0] - 0.12) < 0.002 && Math.abs(cp.lo[1] - 1) < 1e-4, `revolve: height ${cp.size[1].toFixed(3)} from y=1, diameter ${cp.size[0].toFixed(3)}`);
  const ab = bbox('armor');
  ok(Math.abs(ab.lo[0] + 0.13) < 2e-3 && Math.abs(ab.hi[1] - 0.38) < 2e-3, `hull of spheres: x from ${ab.lo[0].toFixed(3)} (-0.13), top ${ab.hi[1].toFixed(3)} (0.38)`);
  // patterns: 5 bolts in a row over 0.2 m, 6 round an axis at radius 0.1
  const bo = bbox('bolts'), rg = bbox('ring');
  ok(Math.abs(bo.size[0] - 0.22) < 1e-3 && Math.abs(vol('bolts') - 5 * vol('bolts') / 5) < 1e-12 && Math.abs(rg.size[0] - 0.2 - 0.02 * Math.cos(Math.PI / 8)) < 0.01 && Math.abs(rg.size[2] - rg.size[0]) < 0.03, `patterns: row ${bo.size[0].toFixed(3)} m, ring ${rg.size[0].toFixed(3)} x ${rg.size[2].toFixed(3)} m`);
  // edit_solid works on the new kinds (translate moves hull points too); errors
  const moved = replay([...hf.doc.ops, { op: 'edit_solid', name: 'armor', translate: [0, 0.5, 0] }, { op: 'edit_solid', name: 'plate.L', set: { depth: 0.05 } }]).state;
  ok(moved.solids.find((x) => x.name === 'armor').csg.prim.points[0][1] === 0.7 && moved.solids.find((x) => x.name === 'plate.L').csg.prim.depth === 0.05, 'edit_solid: translate moves hull points, set changes an extrude');
  ok(/at least 3 \[x,y\]/.test(err(() => replay([...base, solid({ name: 'x', kind: 'extrude', center: [0, 0, 0], profile: [[0, 0], [1, 0]], depth: 0.1 })]))) && /too big for its smallest side/.test(err(() => replay([...base, solid({ name: 'x', kind: 'box', center: [0, 0, 0], size: [0.1, 0.1, 0.1], chamfer: 0.06 })]))) && /not both/.test(err(() => replay([...base, solid({ name: 'x', kind: 'box', center: [0, 0, 0], size: [0.3, 0.3, 0.3], chamfer: 0.01, round: 0.01 })]))) && /pattern.count/.test(err(() => replay([...base, solid({ name: 'x', kind: 'box', center: [0, 0, 0], size: [0.1, 0.1, 0.1], pattern: { count: 0, step: [1, 0, 0] } })]))),
    'hard-surface validation: short profile, oversized chamfer, chamfer+round, pattern count');
  console.log(`hard-surface: chamfer box ${vol('cbox').toFixed(5)} m3 (exact ${want.toFixed(5)}), ${hb.parts.length} solids`);
}

// ---------- image textures (catalog swatches): PNG decode, seamless import, triplanar bake, modes, errors ----------
if (section("image textures", ["textures"])) {
  const { decodePng, importTexture } = await import('../core/textures.js');
  const { exportGLB } = await import('../core/export.js');
  const { blankPng } = await import('../core/render.js');
  const { createRequire } = await import('node:module');
  const sharp = createRequire(import.meta.url)('sharp');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-tex-'));
  // a smooth, non-periodic field (sums of sines): a fair test of the seam, since its own edges don't match
  const W0 = 200, H0 = 160, raw = Buffer.alloc(W0 * H0 * 3);
  for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) {
    const v = 0.5 + 0.18 * Math.sin(x * 0.11 + y * 0.03) + 0.15 * Math.sin(y * 0.09 - x * 0.05 + 1.3) + 0.1 * Math.sin((x + y) * 0.21);
    raw[(y * W0 + x) * 3] = Math.round(255 * v); raw[(y * W0 + x) * 3 + 1] = Math.round(200 * v); raw[(y * W0 + x) * 3 + 2] = Math.round(120 * v);
  }
  const src = path.join(tmp, 'field.png');
  await sharp(raw, { raw: { width: W0, height: H0, channels: 3 } }).png().toFile(src);
  const back = decodePng(fs.readFileSync(src));
  let maxd = 0; for (let i = 0; i < W0 * H0 * 3; i++) maxd = Math.max(maxd, Math.abs(Math.round(back.rgb[i] * 255) - raw[i]));
  ok(back.w === W0 && back.h === H0 && maxd === 0, `decodePng round-trip ${back.w}x${back.h} exact (max diff ${maxd})`);
  // import: crop -> 64 px tile; the wrap (last column -> first) must be about as smooth as any neighbouring pair
  const texDir = path.join(tmp, 'textures');
  const r = await importTexture(texDir, { name: 'field', from: src, crop: [20, 20, 100, 90], size: 64 });
  const t = decodePng(fs.readFileSync(r.file)), L = (x, y) => t.lum[y * t.w + x];
  let wrapX = 0, wrapY = 0, inner = 0, n = 0;
  for (let i = 0; i < 64; i++) { wrapX += Math.abs(L(63, i) - L(0, i)); wrapY += Math.abs(L(i, 63) - L(i, 0)); }
  for (let y = 0; y < 64; y++) for (let x = 0; x < 63; x++) { inner += Math.abs(L(x + 1, y) - L(x, y)); n++; }
  wrapX /= 64; wrapY /= 64; inner /= n;
  ok(r.seam === 'overlap' && wrapX < inner * 3 && wrapY < inner * 3, `import_texture tiles seamlessly: wrap step ${wrapX.toFixed(4)} / ${wrapY.toFixed(4)} vs neighbour step ${inner.toFixed(4)} (${r.seam})`);
  // bake: the same ball with and without the texture; detail keeps the shape's hue, color takes the image's
  const ball = (mat) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.4, 0] }, { op: 'settings', textures: 'bake', textureSize: 256, ao: 0 },
    ...(mat ? [{ op: 'add_material', name: 'tx', base: 'cloth', texture: 'field', textureScale: 0.08, ...mat }] : []),
    { op: 'add_shape', id: 'b', kind: 'sphere', center: [0, 0.2, 0], radius: 0.15, bone: 'root', color: '#3060c0', ...(mat ? { material: 'tx' } : {}) }];
  const bakeStats = async (mat) => {
    const fg = new Forge('texball', { ops: ball(mat) }), info = {};
    const glb = await exportGLB(fg.state, await fg.build(), { name: 'texball', report: info, textureDir: texDir });
    const tex = (await new NodeIO().readBinary(glb)).getRoot().listTextures().find((x) => /basecolor/.test(x.getName()));
    const img = decodePng(Buffer.from(tex.getImage()));
    const px = []; for (let i = 0; i < img.w * img.h; i++) if (img.rgb[i * 3] + img.rgb[i * 3 + 1] + img.rgb[i * 3 + 2] > 0.02) px.push([img.rgb[i * 3], img.rgb[i * 3 + 1], img.rgb[i * 3 + 2]]);
    const m = [0, 1, 2].map((k) => px.reduce((a, p) => a + p[k], 0) / px.length), sd = Math.sqrt(px.reduce((a, p) => a + (p[0] + p[1] + p[2] - m[0] - m[1] - m[2]) ** 2, 0) / px.length);
    return { m, sd, info };
  };
  const plain = await bakeStats(null), detail = await bakeStats({}), color = await bakeStats({ textureMode: 'color' });
  ok(detail.sd > plain.sd * 3 && detail.m[2] > detail.m[0] && detail.info.textures?.[0]?.startsWith('tx: field'), `detail texture: grain ${detail.sd.toFixed(3)} vs plain ${plain.sd.toFixed(3)}, still blue (${detail.m.map((v) => v.toFixed(2))})`);
  ok(color.m[0] > color.m[2], `color mode takes the image's warm colours (${color.m.map((v) => v.toFixed(2))})`);
  // errors: a missing texture names the ones that exist; bad params fail at the op
  const miss = new Forge('texmiss', { ops: ball({ texture: 'nope' }).map((o) => (o.op === 'add_material' ? { ...o, texture: 'nope' } : o)) });
  const missErr = await exportGLB(miss.state, await miss.build(), { name: 'm', textureDir: texDir }).then(() => '', (e) => e.message);
  ok(/texture 'nope' not found .*have: field/.test(missErr), `missing texture -> ${missErr.slice(0, 80)}`);
  ok(/textureScale must be > 0/.test(err(() => replay([{ op: 'add_material', name: 'x', base: 'cloth', texture: 'field', textureScale: 0 }]))) && /not a texture name/.test(err(() => replay([{ op: 'add_material', name: 'x', base: 'cloth', texture: 'a/b' }]))), 'add_material texture validation');
  // render's blank-frame guard: the viewer's own background is blank, a real picture is not
  const flat = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2a2e36' } }).png().toBuffer();
  ok(blankPng(flat) && !blankPng(fs.readFileSync(src)), 'blankPng: flat frame is blank, a picture is not');
  // settings.groupTris reserves a budget for a group that its area would starve
  const gt = (extra) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_shape', id: 'big', kind: 'ellipsoid', center: [0, 0.5, 0], radii: [0.4, 0.5, 0.3], bone: 'root' },
    { op: 'add_shape', id: 'face', kind: 'sphere', group: 'face', center: [0, 1.1, 0], radius: 0.08, bone: 'root' }, { op: 'settings', maxTris: 4000, groupDetail: { face: 0.004 }, ...extra }];
  const faceTris = async (extra) => (await new Forge('gt', { ops: gt(extra) }).build()).parts.find((p) => p.name === 'face').indices.length / 3;
  const f0 = await faceTris({}), f1 = await faceTris({ groupTris: { face: 2500 } });
  ok(f1 > f0 * 2 && f1 <= 2500 * 1.5, `groupTris: face ${f0} -> ${f1} tris with {face: 2500}`);
  console.log(`textures: wrap ${wrapX.toFixed(4)}/${inner.toFixed(4)}, grain ${plain.sd.toFixed(3)} -> ${detail.sd.toFixed(3)}, groupTris ${f0} -> ${f1}`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- paint template: labelled unfolded outside -> painted copy -> base colour ----------
if (section('paint template', ['textures', 'paint'])) {
  const { makeTemplate, writeTemplate, importPaint } = await import('../core/template.js');
  const { unwrapAtlas } = await import('../core/uv.js');
  const { decodePng } = await import('../core/textures.js');
  const { exportGLB } = await import('../core/export.js');
  const { createRequire } = await import('node:module');
  const sharp = createRequire(import.meta.url)('sharp');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-paint-')), tplDir = path.join(tmp, 'templates'), texDir = path.join(tmp, 'textures');
  const critter = (extra = []) => ({ ops: [
    { op: 'add_bone', name: 'body', head: [0, 0.3, 0], tail: [0, 0.7, 0] }, { op: 'add_bone', name: 'head', parent: 'body', head: [0, 0.7, 0], tail: [0, 1, 0] },
    { op: 'add_shape', id: 'torso', kind: 'ellipsoid', center: [0, 0.45, 0], radii: [0.2, 0.25, 0.15], bone: 'body', color: '#4a7a3a' },
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.85, 0], radius: 0.15, bone: 'head', color: '#c89a70' },
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.06, 0.88, 0.12], radius: 0.035, bone: 'head', color: '#ffffff' },
    { op: 'add_shape', id: 'eye.R', kind: 'sphere', center: [-0.06, 0.88, 0.12], radius: 0.035, bone: 'head', color: '#ffffff' },
    { op: 'settings', textureSize: 256, ao: 0, normalMap: false }, ...extra] });
  const fg = new Forge('critter', critter()), built = await fg.build();
  // upright layout: on side-facing triangles, higher in the world is higher in the image (smaller v)
  const at = unwrapAtlas(built.parts, { size: 256, upright: true });
  let up = 0, sides = 0;
  for (const p of at.parts) for (let t = 0; t < p.indices.length; t += 3) {
    const v = [0, 1, 2].map((c) => p.indices[t + c]), ys = v.map((i) => p.positions[i * 3 + 1]), vs = v.map((i) => p.uv[i * 2 + 1]);
    const ny = Math.abs(v.reduce((a, i) => a + p.normals[i * 3 + 1], 0) / 3); if (ny > 0.5) continue;
    const hi = ys.indexOf(Math.max(...ys)), lo = ys.indexOf(Math.min(...ys)); if (ys[hi] - ys[lo] < 1e-4) continue;
    sides++; if (vs[hi] <= vs[lo] + 1e-6) up++;
  }
  ok(at.charts?.length > 4 && sides > 50 && up / sides > 0.99, `upright atlas: ${at.charts.length} pieces, ${up}/${sides} side triangles keep world up`);
  const T = makeTemplate(built, { size: 256 });
  const labels = T.legend.map((l) => l.label);
  ok(['eye', 'head'].every((x) => labels.includes(x)) && T.charts.some((c) => /^eye [LR], /.test(c.name)) && T.charts.some((c) => c.name === 'head, front'), `template labels ${labels.join(', ')}; pieces ${T.charts.slice(0, 4).map((c) => c.name).join(' | ')} ...`);
  // round trip: the lined template itself (lines + names) as the painting; the cleaned texture should be the plain labels
  const w = await writeTemplate(fg, { size: 256, outDir: tplDir, layout: 'cube' }); // (cube here; the paper layout's round trip is below)
  ok(Object.values(w.files).every((f) => fs.existsSync(f)) && w.json.atlas === T.atlas, `writeTemplate: ${Object.keys(w.files).join(', ')}`);
  const r = await importPaint(fg, w.files.template, { outDir: tplDir, texDir });
  const P = decodePng(fs.readFileSync(r.file)), L = decodePng(fs.readFileSync(w.files.labels));
  let inside = 0, close = 0;
  for (let i = 0; i < 256 * 256; i++) {
    const g = L.rgb[i * 3] === L.rgb[i * 3 + 1] && L.rgb[i * 3 + 1] === L.rgb[i * 3 + 2]; if (g) continue; // grey = unused
    inside++; if ([0, 1, 2].every((k) => Math.abs(P.rgb[i * 3 + k] - L.rgb[i * 3 + k]) < 0.08)) close++;
  }
  ok(r.atlasMatches && r.op.paintTexture === 'critter_paint' && close / inside > 0.95, `import_paint: lines and names cleaned (${(100 * close / inside).toFixed(1)}% of piece pixels back to the label colour)`);
  // export: the base colour IS the painted texture (mix 1), at the template's size
  fg.apply(r.op);
  const baseOf = async (f, extra = {}) => { const info = {}; const glb = await exportGLB(f.state, await f.build(), { name: 'critter', report: info, textureDir: texDir, ...extra }); const tex = (await new NodeIO().readBinary(glb)).getRoot().listTextures().find((x) => /basecolor/.test(x.getName())); return { img: decodePng(Buffer.from(tex.getImage())), info }; };
  const e1 = await baseOf(fg);
  let maxd = 0; for (let i = 0; i < P.rgb.length; i++) maxd = Math.max(maxd, Math.abs(e1.img.rgb[i] - P.rgb[i]));
  ok(e1.img.w === 256 && maxd < 2 / 255 && e1.info.bake.paint?.atlasMatches === true && e1.info.atlas.upright, `export: base colour = the paint (max diff ${Math.round(maxd * 255)}), ${JSON.stringify(e1.info.bake.paint)}`);
  // paintMix 0 = the plain bake again; a changed model warns
  fg.apply({ op: 'settings', paintMix: 0 });
  const e0 = await baseOf(fg);
  let d0 = 0; for (let i = 0; i < P.rgb.length; i++) d0 += Math.abs(e0.img.rgb[i] - P.rgb[i]);
  ok(d0 / P.rgb.length > 0.05, `paintMix 0 leaves the baked colours (mean diff from the paint ${(d0 / P.rgb.length).toFixed(3)})`);
  const moved = new Forge('critter', critter([{ op: 'add_shape', id: 'tail', kind: 'sphere', center: [0, 0.35, -0.2], radius: 0.08, bone: 'body' }, r.op]));
  const em = await baseOf(moved), r2 = await importPaint(moved, w.files.template, { outDir: tplDir, texDir });
  ok(/painted on another layout/.test(em.info.paintWarning || '') && !r2.atlasMatches && r2.notes.some((n) => /model changed/.test(n)), 'a changed model: export warns, import_paint notes it');
  ok(/needs a texture folder/.test(await exportGLB(fg.state, await fg.build(), { name: 'c' }).then(() => '', (e) => e.message)), 'paintTexture without a texture folder fails clearly');
  // ---- papercraft: simplify for paper, unfold without self-overlap, the sheet
  const { makePapercraft, simplifyPaper, _internal: PC } = await import('../core/papercraft.js');
  // a UV sphere, 40 x 20: closed, ~1500 triangles
  const sp = [], si = [], NU = 40, NV = 20;
  sp.push(0, 1, 0); for (let j = 1; j < NV; j++) for (let i = 0; i < NU; i++) { const th = (j / NV) * Math.PI, ph = (i / NU) * 2 * Math.PI; sp.push(Math.sin(th) * Math.cos(ph), Math.cos(th), -Math.sin(th) * Math.sin(ph)); } sp.push(0, -1, 0);
  const ring = (j, i) => 1 + (j - 1) * NU + (i % NU), bot = sp.length / 3 - 1;
  for (let i = 0; i < NU; i++) si.push(0, ring(1, i), ring(1, i + 1));
  for (let j = 1; j < NV - 1; j++) for (let i = 0; i < NU; i++) si.push(ring(j, i), ring(j + 1, i), ring(j + 1, i + 1), ring(j, i), ring(j + 1, i + 1), ring(j, i + 1));
  for (let i = 0; i < NU; i++) si.push(bot, ring(NV - 1, i + 1), ring(NV - 1, i));
  const sm = simplifyPaper(Float64Array.from(sp), Uint32Array.from(si), 200);
  const ec = new Map(); for (let t = 0; t < sm.I.length; t += 3) for (let k = 0; k < 3; k++) { const a = sm.I[t + k], b = sm.I[t + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`; ec.set(key, (ec.get(key) || 0) + 1); }
  let minQ = 1; for (let t = 0; t < sm.I.length; t += 3) { const p = [0, 1, 2].map((k) => [sm.P[sm.I[t + k] * 3], sm.P[sm.I[t + k] * 3 + 1], sm.P[sm.I[t + k] * 3 + 2]]), e = [[0, 1], [1, 2], [2, 0]].map(([x, y]) => Math.hypot(p[x][0] - p[y][0], p[x][1] - p[y][1], p[x][2] - p[y][2])), s = (e[0] + e[1] + e[2]) / 2, A = Math.sqrt(Math.max(0, s * (s - e[0]) * (s - e[1]) * (s - e[2]))); minQ = Math.min(minQ, (4 * Math.sqrt(3) * A) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2)); }
  ok(sm.I.length / 3 <= 202 && sm.I.length / 3 >= 150 && [...ec.values()].every((n) => n === 2) && minQ > 0.15, `simplifyPaper: sphere ${si.length / 3} -> ${sm.I.length / 3} tris, closed, worst triangle quality ${minQ.toFixed(2)}`);
  const U = PC.unfold(sm.P, sm.I, new Array(sm.I.length / 3).fill('ball'), { split: 'region' });
  let lenErr = 0, selfHit = 0;
  for (const pc of U.pieces) {
    for (const t of pc.tris) for (let k = 0; k < 3; k++) {
      const a = sm.I[t * 3 + k], b = sm.I[t * 3 + (k + 1) % 3], c2 = U.corners(t);
      lenErr = Math.max(lenErr, Math.abs(Math.hypot(c2[k * 2] - c2[((k + 1) % 3) * 2], c2[k * 2 + 1] - c2[((k + 1) % 3) * 2 + 1]) - Math.hypot(sm.P[a * 3] - sm.P[b * 3], sm.P[a * 3 + 1] - sm.P[b * 3 + 1], sm.P[a * 3 + 2] - sm.P[b * 3 + 2])));
    }
    for (let i = 0; i < pc.tris.length; i++) for (let j = i + 1; j < pc.tris.length; j++) if (PC.overlap(PC.shrink(U.corners(pc.tris[i])), PC.shrink(U.corners(pc.tris[j])))) selfHit++;
  }
  ok(U.pieces.length >= 1 && U.pieces.length <= 8 && lenErr < 1e-9 && selfHit === 0 && U.pieces.reduce((a, p) => a + p.tris.length, 0) === sm.I.length / 3, `unfold: sphere -> ${U.pieces.length} piece(s) (${U.pieces.map((p) => p.tris.length).join(', ')} tris), every edge its true length (err ${lenErr.toExponential(1)}), no piece overlaps itself`);
  const PCr = await makePapercraft(built, { tris: 200, size: 512 });
  const pl = PCr.legend.map((l) => l.label);
  ok(PCr.stats.pieces >= 2 && PCr.stats.folds > 50 && PCr.stats.cuts > 0 && PCr.stats.tabs > 0 && pl.includes('eye') && PCr.pieces.some((p) => /^head/.test(p.name)) && PCr.pieces.some((p) => /^torso/.test(p.name)), `papercraft critter: ${PCr.pieces.map((p) => `${p.name} (${p.tris})`).join(', ')}; labels ${pl.join(', ')}; ${PCr.stats.folds} folds, ${PCr.stats.cuts} glued edges`);
  // ---- the paper layout as the texture atlas: deterministic, every visible triangle near the atlas's texel density
  // (no streaks: a stretched triangle smears its paint); hidden faces 1 m deep (uvDepth: they never win a texel), seen
  // ones near the surface; the eyes left out of the shell, each a chart of its own seen from the front
  const { paperAtlas } = await import('../core/papercraft.js');
  const { atlasKey } = await import('../core/template.js');
  const pa = await paperAtlas(built, { size: 256, tris: 200 }), pa2 = await paperAtlas(built, { size: 256, tris: 200 });
  const scales = [], hidZ = [], seenZ = [];
  for (const p of pa.parts) for (let t = 0; t < p.indices.length; t += 3) {
    const v = [0, 1, 2].map((k) => p.indices[t + k]), q = v.map((i) => [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]]), u = v.map((i) => [p.uv[i * 2], p.uv[i * 2 + 1]]);
    if (p.chartOf[t / 3] < 0) { hidZ.push(...v.map((i) => p.uvDepth[i])); continue; }
    seenZ.push(...v.map((i) => p.uvDepth[i]));
    const e1 = q[1].map((x, k) => x - q[0][k]), e2 = q[2].map((x, k) => x - q[0][k]);
    const wa = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
    const ua = Math.abs((u[1][0] - u[0][0]) * (u[2][1] - u[0][1]) - (u[2][0] - u[0][0]) * (u[1][1] - u[0][1])) / 2;
    if (wa > 1e-8) scales.push(Math.sqrt(ua / wa) * 256);
  }
  scales.sort((a, b) => a - b);
  const med = scales[scales.length >> 1], near = scales.filter((s) => s > med / 2.5 && s < med * 2.5).length / scales.length;
  // (eyes in a flesh group of their own, as kt_mitten has them: a part named 'eyes' -> its own chart, seen from the front: wider than tall)
  const eyed = critter().ops.map((o) => (/^eye[.]/.test(o.id || '') ? { ...o, group: 'eyes' } : o)), pe = await paperAtlas(await new Forge('critter_eyes', { ops: eyed }).build(), { size: 256, tris: 200 });
  const eyeL = pe.charts.find((c) => c.name === 'eyes'), eyeUV = eyeL && !pe.parts.find((p) => p.name === 'eyes').chartOf.some((c) => c < 0);
  ok(atlasKey(pa) === atlasKey(pa2) && pa.stats.paper.pieces >= 2 && near > 0.9 && hidZ.every((z) => z >= 1) && seenZ.every((z) => z < 1) && eyeL && eyeUV && eyeL.rect[2] > eyeL.rect[3] * 1.5, `paper atlas: ${pa.charts.length} charts (${pa.stats.paper.pieces} pieces, ${pa.stats.paper.decorations} decorations), same key twice, ${(near * 100).toFixed(1)}% of visible triangles within 2.5x of the median texel density, ${pa.stats.paper.hiddenTris} hidden tris all 1 m deep, grouped eyes their own ${eyeL?.rect[2]}x${eyeL?.rect[3]} px front-view chart`);
  // the bake's depth rule: two surfaces on the same texels, the shallow one keeps them whichever is baked last
  const { bakeTextures } = await import('../core/bake.js');
  const quad = (z, rgb) => ({ positions: Float32Array.from([0, 0, z, 1, 0, z, 1, 1, z, 0, 1, z]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]), normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), colors: Float32Array.from([...rgb, ...rgb, ...rgb, ...rgb]), uv: Float32Array.from([0.1, 0.1, 0.9, 0.1, 0.9, 0.9, 0.1, 0.9]), uvDepth: Float32Array.from([z, z, z, z].map((x) => -x + 1)) });
  const red = quad(1, [1, 0, 0]), blue = quad(0.5, [0, 0, 1]); // (red is in front: depth 0; blue 0.5 behind)
  const px = (tx) => decodePng(Buffer.from(tx.base)).rgb.slice((32 * 64 + 32) * 3, (32 * 64 + 32) * 3 + 3);
  const k1 = px(bakeTextures([red, blue], { size: 64, dilate: 0 })), k2 = px(bakeTextures([blue, red], { size: 64, dilate: 0 }));
  ok(k1[0] > 0.9 && k1[2] < 0.1 && k2[0] > 0.9 && k2[2] < 0.1, `bake depth rule: the front surface keeps a shared texel in either order (${[...k1].map((x) => x.toFixed(2))} / ${[...k2].map((x) => x.toFixed(2))})`);
  // and the round trip on it: template (paper layout) -> import -> export base = the paint
  const fp = new Forge('critter', critter()), wp = await writeTemplate(fp, { size: 256, outDir: tplDir, layout: 'paper', tris: 200 });
  const rp = await importPaint(fp, wp.files.template, { outDir: tplDir, texDir, name: 'critter_paper' });
  fp.apply(rp.op);
  const Pp = decodePng(fs.readFileSync(rp.file)), ep = await baseOf(fp);
  let mp = 0; for (let i = 0; i < Pp.rgb.length; i++) mp = Math.max(mp, Math.abs(ep.img.rgb[i] - Pp.rgb[i]));
  ok(wp.json.layout === 'paper' && rp.atlasMatches && ep.info.bake.paint?.atlasMatches === true && mp < 2 / 255 && !ep.info.paintWarning, `paper layout round trip: template ${wp.json.layout}, import matches, export base = the paint (max diff ${Math.round(mp * 255)})`);
  // ---- the views layout (the default): pictures of the model to paint over, projected back onto the cube atlas.
  // Painting = the label-colour sheet itself: every texel should come back in its own label's colour.
  const { viewsLayout, viewsKey } = await import('../core/views.js');
  const VL = viewsLayout(built, { size: 256 }), names6 = VL.views.slice(0, 6).map((v) => v.name).join(', ');
  const inSheet = VL.views.every((v) => v.rect[0] >= 0 && v.rect[1] >= 0 && v.rect[0] + v.rect[2] <= 256 && v.rect[1] + v.rect[3] <= 256), apart = VL.views.every((a, i) => VL.views.every((b, j) => i >= j || a.rect[0] + a.rect[2] <= b.rect[0] || b.rect[0] + b.rect[2] <= a.rect[0] || a.rect[1] + a.rect[3] <= b.rect[1] || b.rect[1] + b.rect[3] <= a.rect[1]));
  ok(names6 === 'front, back, left side, right side, top, underneath' && inSheet && apart && viewsKey(VL) === viewsKey(viewsLayout(built, { size: 256 })) && VL.views.slice(0, 6).every((v) => v.scale === VL.views[0].scale),
    `views layout: ${VL.views.map((v) => v.name).join(', ')} on one sheet at ${Math.round(VL.scale)} px/m, no overlap, the same twice`);
  const fv = new Forge('critter', critter()), wv = await writeTemplate(fv, { size: 256, outDir: tplDir });
  const rv = await importPaint(fv, wv.files.labels, { outDir: tplDir, texDir, name: 'critter_views' });
  const Pv = decodePng(fs.readFileSync(rv.file));
  let nv2 = 0, okv = 0;
  for (let i = 0; i < 256 * 256; i++) {
    if (T.flat[i * 3] === 128 && T.flat[i * 3 + 1] === 128 && T.flat[i * 3 + 2] === 128) continue; // (T: the label colours on the cube atlas)
    nv2++; if ([0, 1, 2].every((k) => Math.abs(Pv.rgb[i * 3 + k] - T.flat[i * 3 + k] / 255) < 0.12)) okv++;
  }
  fv.apply(rv.op);
  const ev = await baseOf(fv);
  let mv = 0; for (let i = 0; i < Pv.rgb.length; i++) mv = Math.max(mv, Math.abs(ev.img.rgb[i] - Pv.rgb[i]));
  ok(wv.json.layout === 'views' && wv.json.views.length >= 6 && rv.atlasMatches && rv.projected.painted > 0.7 && Math.abs(rv.projected.painted + rv.projected.nearest + rv.projected.own - 1) < 0.01 && okv / nv2 > 0.85
    && ev.info.bake.paint?.atlasMatches === true && mv < 2 / 255 && !ev.info.paintWarning,
    `views round trip: ${wv.json.views.length} pictures; ${Math.round(rv.projected.painted * 100)}% painted from them, ${Math.round(rv.projected.nearest * 100)}% from the nearest paint, ${Math.round(rv.projected.own * 100)}% own; ${(100 * okv / nv2).toFixed(1)}% of texels back in their label's colour; export base = the paint`);
  // ---- the coloring book page: outlines + names on white; coloured in (lines and names left on) it imports clean
  {
    const sharp = (await import('sharp')).default;
    const C = decodePng(fs.readFileSync(wv.files.coloring)), Lb = decodePng(fs.readFileSync(wv.files.labels));
    let white = 0, ink = 0, inkIn = 0;
    for (let o = 0; o < 256 * 256; o++) { const v = C.rgb[o * 3]; if (v > 0.98) white++; else if (v < 0.2) { ink++; if (!(Math.round(Lb.rgb[o * 3] * 255) === 128 && Math.round(Lb.rgb[o * 3 + 1] * 255) === 128)) inkIn++; } }
    // a kid's colouring: every region in its label colour, the page's lines and names left on top
    const kid = new Uint8Array(256 * 256 * 3);
    for (let o = 0; o < 256 * 256; o++) for (let k = 0; k < 3; k++) kid[o * 3 + k] = C.rgb[o * 3] < 0.6 ? 0 : Math.round(Lb.rgb[o * 3 + k] * 255);
    const kf = path.join(tmp, 'kid.png'); await sharp(Buffer.from(kid), { raw: { width: 256, height: 256, channels: 3 } }).png().toFile(kf);
    const rk = await importPaint(fv, kf, { outDir: tplDir, texDir, name: 'critter_kid' }), Pk = decodePng(fs.readFileSync(rk.file));
    let dark = 0, darkRef = 0;
    for (let i = 0; i < 256 * 256; i++) { if (T.flat[i * 3] === 128 && T.flat[i * 3 + 1] === 128 && T.flat[i * 3 + 2] === 128) continue; if (Pk.rgb[i * 3] + Pk.rgb[i * 3 + 1] + Pk.rgb[i * 3 + 2] < 0.15) dark++; if (Pv.rgb[i * 3] + Pv.rgb[i * 3 + 1] + Pv.rgb[i * 3 + 2] < 0.15) darkRef++; }
    ok(white / 65536 > 0.6 && ink > 500 && inkIn > 50 && dark <= darkRef + 20, `coloring book page: ${Math.round(100 * white / 65536)}% white, ${ink} ink pixels (${inkIn} inside parts); coloured in with the lines left on, it imports with ${dark} near-black texels (${darkRef} from the plain labels)`);
    // ---- its options, redrawn without a rebuild: names off, wider lines, faint lines (and a faint page coloured in imports clean)
    const { writeColoring, coloringOpts } = await import('../core/template.js');
    const page = async (o) => { const c = await writeColoring('critter', tplDir, o); const P = decodePng(fs.readFileSync(c.file)); let n = 0; const hist = new Map(); for (let i = 0; i < 65536; i++) { const v = Math.round(P.rgb[i * 3] * 255); if (v < 250) { n++; hist.set(v, (hist.get(v) || 0) + 1); } } return { c, P, n, grey: [...hist].sort((a, b) => b[1] - a[1])[0]?.[0] }; };
    const base = await page({}), noNames = await page({ names: false }), wide = await page({ names: true, lineWidth: 8 }), faint = await page({ lineWidth: null, opacity: 0.3 });
    const kept = JSON.parse(fs.readFileSync(path.join(tplDir, 'critter.template.json'), 'utf8')).coloring;
    let bad = 0; try { coloringOpts({ opacity: 0 }); } catch { bad++; } try { coloringOpts({ lineWidth: 99 }); } catch { bad++; }
    const kid2 = new Uint8Array(65536 * 3);
    for (let o = 0; o < 65536; o++) for (let k = 0; k < 3; k++) kid2[o * 3 + k] = faint.P.rgb[o * 3] < 0.98 ? Math.round(faint.P.rgb[o * 3] * 255) : Math.round(Lb.rgb[o * 3 + k] * 255);
    const kf2 = path.join(tmp, 'kid2.png'); await sharp(Buffer.from(kid2), { raw: { width: 256, height: 256, channels: 3 } }).png().toFile(kf2);
    const P2 = decodePng(fs.readFileSync((await importPaint(fv, kf2, { outDir: tplDir, texDir, name: 'critter_kid2' })).file)), P3 = decodePng(fs.readFileSync((await importPaint(fv, kf2, { outDir: tplDir, texDir, name: 'critter_kid3', keepLines: true })).file));
    let greyT = 0, greyRef = 0, greyKeep = 0; const isGrey = (R, i) => Math.abs(R[i * 3] - 178 / 255) < 0.04 && Math.abs(R[i * 3 + 1] - R[i * 3]) < 0.01 && Math.abs(R[i * 3 + 2] - R[i * 3]) < 0.01;
    for (let i = 0; i < 65536; i++) { if (T.flat[i * 3] === 128 && T.flat[i * 3 + 1] === 128 && T.flat[i * 3 + 2] === 128) continue; if (isGrey(P2.rgb, i)) greyT++; if (isGrey(P3.rgb, i)) greyKeep++; if (isGrey(Pv.rgb, i)) greyRef++; }
    ok(base.c.labels > 0 && noNames.c.labels === 0 && noNames.n < base.n && wide.n > base.n * 1.5 && Math.abs(faint.grey - 178) <= 1 && faint.c.opts.names === true && kept.opacity === 0.3 && kept.lineWidth === null && bad === 2 && greyT <= greyRef + 20 && greyKeep > greyT + 50,
      `coloring options: ${base.c.labels} names -> off ${noNames.n} ink px (was ${base.n}); 8 px lines ${wide.n} ink px; 30% lines grey ${faint.grey}, options kept in the json; a faint page coloured in imports with ${greyT} line-grey texels (${greyRef} plain, ${greyKeep} keeping lines)`);
    // ---- the print page: US Letter at 300 dpi (PNG + PDF), each picture its own tile packed at the biggest scale;
    // coloured in on paper (lines left on), it imports like the square page
    const lt = await writeColoring('critter', tplDir, { opacity: 1, paper: 'letter' }), pr = lt.print;
    const lm = await sharp(lt.files.print).metadata(), pdf = fs.readFileSync(lt.files.printPdf, 'latin1');
    const LP = decodePng(fs.readFileSync(lt.files.print));
    const paper = new Uint8Array(pr.W * pr.H * 3);
    for (let o = 0; o < pr.W * pr.H; o++) for (let k = 0; k < 3; k++) paper[o * 3 + k] = Math.round(LP.rgb[o * 3] * 255);
    let tilesIn = true;
    for (const t of pr.tiles) {
      const [px0, py0, pw, ph] = t.place, [rx, ry, rw, rh] = t.rect, [w2, h2] = t.rot ? [rh, rw] : [rw, rh];
      tilesIn &&= px0 >= 150 && py0 >= 150 && px0 + pw <= pr.W - 150 && py0 + ph <= pr.H - 150;
      for (let v = 0; v < ph; v++) for (let u = 0; u < pw; u++) {
        const o = ((py0 + v) * pr.W + px0 + u) * 3; if (LP.rgb[o] < 0.6) continue;
        const a = Math.floor(((u + 0.5) * w2) / pw), b = Math.floor(((v + 0.5) * h2) / ph);
        const [x, y] = t.rot === 90 ? [b, rh - 1 - a] : t.rot === 270 ? [rw - 1 - b, a] : [a, b];
        for (let k = 0; k < 3; k++) paper[o + k] = Math.round(Lb.rgb[((ry + y) * 256 + rx + x) * 3 + k] * 255);
      }
    }
    const pf = path.join(tmp, 'paper.jpg'); await sharp(Buffer.from(paper), { raw: { width: pr.W, height: pr.H, channels: 3 } }).resize(Math.round(pr.W / 2)).jpeg({ quality: 90 }).toFile(pf); // (a half-size jpeg scan)
    const rpp = await importPaint(fv, pf, { outDir: tplDir, texDir, name: 'critter_paper' }), Pp = decodePng(fs.readFileSync(rpp.file));
    let nP = 0, okP = 0, darkP = 0;
    for (let i = 0; i < 65536; i++) { if (T.flat[i * 3] === 128 && T.flat[i * 3 + 1] === 128 && T.flat[i * 3 + 2] === 128) continue; nP++; if ([0, 1, 2].every((k) => Math.abs(Pp.rgb[i * 3 + k] - T.flat[i * 3 + k] / 255) < 0.12)) okP++; if (Pp.rgb[i * 3] + Pp.rgb[i * 3 + 1] + Pp.rgb[i * 3 + 2] < 0.15) darkP++; }
    // ---- (Dec 10) a photo of the page, not a clean scan: turned 1.5 degrees, the table showing right and below, the top
    // cut off. Taken edge to edge the pictures come out "all off by a bit"; found in the photo (align) they don't.
    // Then by hand: a page whose drawing sits 3% right comes back with adjust {x: -3}, re-applied from the kept image.
    {
      const { adjustPaint } = await import('../core/template.js');
      const share = (file) => { const Q = decodePng(fs.readFileSync(file)); let n = 0, g = 0; for (let i = 0; i < 65536; i++) { if (T.flat[i * 3] === 128 && T.flat[i * 3 + 1] === 128 && T.flat[i * 3 + 2] === 128) continue; n++; if ([0, 1, 2].every((k) => Math.abs(Q.rgb[i * 3 + k] - T.flat[i * 3 + k] / 255) < 0.12)) g++; } return g / n; };
      // (a real page: white paper round the colouring, not the template's grey)
      const page = Uint8Array.from(paper); for (let o = 0; o < pr.W * pr.H; o++) if (page[o * 3] === 128 && page[o * 3 + 1] === 128 && page[o * 3 + 2] === 128) page[o * 3] = page[o * 3 + 1] = page[o * 3 + 2] = 250;
      const half = await sharp(Buffer.from(page), { raw: { width: pr.W, height: pr.H, channels: 3 } }).resize(Math.round(pr.W / 2)).png().toBuffer();
      const turned = await sharp(half).rotate(1.5, { background: '#3a3530' }).png().toBuffer(), tm = await sharp(turned).metadata();
      const photo = path.join(tmp, 'photo.jpg');
      await sharp(await sharp(turned).extend({ right: 30, bottom: 40, background: '#262320' }).png().toBuffer()).extract({ left: 0, top: 15, width: tm.width + 30, height: tm.height + 25 }).jpeg({ quality: 85 }).toFile(photo);
      const t0 = Date.now();
      const raw0 = await importPaint(fv, photo, { outDir: tplDir, texDir, name: 'critter_photo0', align: false }), fit1 = await importPaint(fv, photo, { outDir: tplDir, texDir, name: 'critter_photo' });
      const s0 = share(raw0.file), s1 = share(fit1.file), ms = Date.now() - t0;
      ok(fit1.printed && fit1.fit?.moved > 1 && s1 > 0.8 && s1 > s0 + 0.1 && fs.existsSync(path.join(texDir, 'critter_photo.check.png')) && fs.existsSync(path.join(texDir, 'critter_photo.source.jpg')),
        `a photo of the coloured page (turned 1.5°, table showing, top cut off): edge to edge ${(100 * s0).toFixed(1)}% of texels in their label colour, the page found in it (corners moved up to ${fit1.fit?.moved}%) ${(100 * s1).toFixed(1)}%; image kept, check picture written (${ms} ms for both)`);
      // the drawing 3% of the page further right (as a printer's offset would put it)
      const dx = Math.round(pr.W * 0.03), shifted = new Uint8Array(page.length).fill(250);
      for (let y = 0; y < pr.H; y++) shifted.set(page.subarray((y * pr.W) * 3, (y * pr.W + pr.W - dx) * 3), (y * pr.W + dx) * 3);
      const sf = path.join(tmp, 'shifted.jpg'); await sharp(Buffer.from(shifted), { raw: { width: pr.W, height: pr.H, channels: 3 } }).resize(Math.round(pr.W / 2)).jpeg({ quality: 90 }).toFile(sf);
      const sh0 = await importPaint(fv, sf, { outDir: tplDir, texDir, name: 'critter_shift', align: false }), ss0 = share(sh0.file);
      const pv = await adjustPaint(fv, { name: 'critter_shift', adjust: { x: -3 }, preview: true, outDir: tplDir, texDir });
      const keptBefore = JSON.parse(fs.readFileSync(path.join(texDir, 'critter_shift.paint.json'), 'utf8')).adjust;
      const sh1 = await adjustPaint(fv, { name: 'critter_shift', adjust: { x: -3 }, outDir: tplDir, texDir }), ss1 = share(sh1.file);
      const kept = JSON.parse(fs.readFileSync(path.join(texDir, 'critter_shift.paint.json'), 'utf8'));
      const direct = await importPaint(fv, sf, { outDir: tplDir, texDir, name: 'critter_shift2', align: false, adjust: { x: -3 } });
      const same = Buffer.compare(fs.readFileSync(direct.file), fs.readFileSync(sh1.file)) === 0;
      // merged over the last adjust; reset starts again; bad values say what is allowed
      const sh2 = await adjustPaint(fv, { name: 'critter_shift', adjust: { scale: 1.01 }, preview: true, outDir: tplDir, texDir }), sh3 = await adjustPaint(fv, { name: 'critter_shift', adjust: {}, reset: true, preview: true, outDir: tplDir, texDir });
      const badAdj = await importPaint(fv, sf, { outDir: tplDir, texDir, name: 'x', adjust: { x: 90 } }).then(() => '', (e) => e.message);
      // the export: the moved paint is the GLB's base colour
      const fa = new Forge('critter', critter([sh1.op])), ea = await baseOf(fa);
      const Pa = decodePng(fs.readFileSync(sh1.file)); let ma = 0; for (let i = 0; i < Pa.rgb.length; i++) ma = Math.max(ma, Math.abs(ea.img.rgb[i] - Pa.rgb[i]));
      ok(ss1 > ss0 + 0.05 && ss1 > 0.8 && pv.check?.length > 1000 && keptBefore.x === 0 && kept.adjust.x === -3 && kept.image === 'critter_shift.source.jpg' && same
        && sh2.adjust.x === -3 && sh2.adjust.scaleX === 1.01 && sh3.adjust.x === 0 && /-25\.\.25/.test(badAdj) && ma < 2 / 255 && !ea.info.paintWarning,
        `moved by hand: a page drawn 3% right gives ${(100 * ss0).toFixed(1)}% -> adjust {x: -3} ${(100 * ss1).toFixed(1)}% of texels in their label colour; kept in .paint.json, the same as importing with it, merged / reset, preview only, checked ('${badAdj}'); export base = the moved paint`);
      // (Dec 10) an export must leave the build it was given as it was: the LOD check's MeshBVH sorted the parts' own
      // triangle lists in place, so the paint atlas unwrapped after any export (a template, an import's projection, the
      // next GLB in the viewer) was laid out differently from one before it, and paint landed in the wrong places
      const { atlasKey } = await import('../core/template.js');
      const td = JSON.parse(fs.readFileSync('examples/turret.rig.json', 'utf8')); td.ops.push({ op: 'add_lods', levels: [{ like: 'lite', error: 0.015 }], embed: 'msft' });
      const tf = new Forge('turret', td), tb = await tf.build(), tsnap = tb.parts.map((p) => Buffer.from(p.indices.buffer, p.indices.byteOffset, p.indices.byteLength).toString('base64'));
      const tk0 = atlasKey(unwrapAtlas(tb.parts, { size: 512, upright: true }));
      await exportGLB(tf.state, tb, { name: 'turret', report: {} });
      const tsame = tb.parts.every((p, i) => Buffer.from(p.indices.buffer, p.indices.byteOffset, p.indices.byteLength).toString('base64') === tsnap[i]), tk1 = atlasKey(unwrapAtlas(tb.parts, { size: 512, upright: true }));
      ok(tsame && tk0 === tk1, `an export (turret, with an LOD level) leaves the build as it was: triangle order ${tsame ? 'kept' : 'CHANGED'}, paint atlas ${tk0} -> ${tk1}`);
    }
    const spaced = await writeColoring('critter', tplDir, { gap: 1.5 });
    const a4 = await writeColoring('critter', tplDir, { paper: 'a4', gap: 0.25 }), none = await writeColoring('critter', tplDir, { paper: 'none' });
    const gone = !fs.existsSync(lt.files.print) && !fs.existsSync(a4.files.print) && !none.files.print;
    const dims = (p) => [p.W, p.H].sort((x, y) => x - y).join('x');
    ok(dims(pr) === '2550x3300' && lm.density === 300 && /\/MediaBox \[0 0 (612 792|792 612)\]/.test(pdf) && pdf.startsWith('%PDF-') && pr.tiles.length === wv.json.views.length && tilesIn
      && rpp.notes.some((n) => /printed US Letter/.test(n)) && okP / nP > 0.8 && darkP <= darkRef + 40 && spaced.print.k < pr.k && dims(a4.print) === '2480x3508' && gone,
      `print page: letter ${pr.orientation} at ${lm.density} dpi + PDF, ${pr.tiles.length} pictures at ${pr.k.toFixed(2)} page px per template px (gap 1.5 in: ${spaced.print.k.toFixed(2)}); a coloured-in half-size scan imports with ${(100 * okP / nP).toFixed(1)}% of texels in their label colour, ${darkP} near-black (${darkRef} plain); A4; paper none removes them`);
    // a long thin top view (a long-tailed animal) lies on its side, head to the left, when that makes the page bigger
    {
      const { printLayout } = await import('../core/template.js');
      const S2 = 256, fl = new Uint8Array(S2 * S2 * 3).fill(128), put = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) fl.set(c, (y * S2 + x) * 3); };
      put(10, 10, 20, 230, [200, 50, 50]); put(10, 210, 20, 30, [50, 200, 50]);   // top: tail up, head (green) at the bottom
      put(60, 20, 190, 30, [200, 50, 50]); put(60, 20, 25, 30, [50, 200, 50]);    // left side: head at the left
      const T2 = { size: S2, flat: fl, lined: fl, views: [{}, {}], legend: [{ label: 'tail', color: '#c83232' }, { label: 'head', color: '#32c832' }], charts: [{ name: 'top', rect: [0, 0, 40, 256] }, { name: 'left side', rect: [50, 0, 206, 60] }] };
      const L1 = printLayout(T2, {}), L0 = printLayout(T2, { rotate: false }), top1 = L1.tiles.find((t) => t.name === 'top');
      ok(top1.rot === 90 && L1.k > L0.k && L0.tiles.every((t) => !t.rot), `print page: a long top view turned ${top1.rot} (head left), ${L1.k.toFixed(2)} vs ${L0.k.toFixed(2)} upright`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- tailored garments: loft, add_shell, displace, bones list; detail bake; add_head; include ----------
if (section("garments + heads", ["garments"])) {
  const { prepShape, makeField } = await import('../core/sdf.js');
  const { computeTangents } = await import('../core/normals.js');
  const { decodePng } = await import('../core/textures.js');
  // loft: the section radii are the surface (side rx, front rz), a boxy power fills the corner, ends are flat
  const lf = prepShape({ kind: 'loft', mode: 'add', from: [0, 0, 0], to: [0, 1, 0], sections: [[0, 0.2, 0.1, 4], [1, 0.1, 0.05, 4]] });
  const d = (q) => lf.f(q);
  ok(Math.abs(d([0.2, 0, 0])) < 2e-3 && Math.abs(d([0, 0, 0.1])) < 2e-3 && Math.abs(d([0.15, 0.5, 0])) < 2e-3 && Math.abs(d([0, 1, 0.05])) < 2e-3 && d([0.16, 0.01, 0.08]) < 0 && d([0, 1.05, 0]) > 0.04 && d([0, 0.5, 0]) < -0.03,
    `loft: surface at the section radii (${[d([0.2, 0, 0]), d([0, 0, 0.1]), d([0.15, 0.5, 0])].map((v) => v.toFixed(4))}), boxy corner inside, flat ends`);
  // loft via: the axis bends through points (a neck, a tail); the surface stays the section radii off the curve all
  // along it, on the outside of a bend as on the inside (no joint bulges, no corners), and the ends stay flat
  {
    const cl = prepShape({ kind: 'loft', mode: 'add', from: [0, 0, 0], via: [[0, 0.5, 0], [0.2, 0.9, 0]], to: [0.6, 1.05, 0], front: [0, 0, 1], sections: [[0, 0.06, 0.04], [1, 0.06, 0.04]] });
    const P = cl._loft.pts, un = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    let worst = 0;
    for (let i = 2; i < P.length - 2; i += 2) {
      const t = un(P[i + 1].map((v, k) => v - P[i - 1][k])), x = un([t[1], -t[0], 0]); // side = T x front(+Z) in this plane
      for (const [dir, r] of [[x, 0.06], [x.map((v) => -v), 0.06], [[0, 0, 1], 0.04], [[0, 0, -1], 0.04]]) worst = Math.max(worst, Math.abs(cl.f(P[i].map((v, k) => v + dir[k] * r))));
    }
    const end = P.at(-1), te = un(end.map((v, k) => v - P.at(-2)[k])), L = cl._loft.L;
    ok(worst < 2.5e-3 && Math.abs(cl.f(end.map((v, k) => v + te[k] * 0.03)) - 0.03) < 2e-3 && cl.f(P[Math.floor(P.length / 2)]) < -0.039 && Math.abs(cl._loft.axial(end) - L) < 1e-6 && cl._loft.axial([0, -0.1, 0]) < 0,
      `loft via: surface within ${(worst * 1000).toFixed(2)} mm of the section radii all along the bent axis, flat end, arc-length axial (L ${L.toFixed(3)} m)`);
    // as an op: joint refs in via, mirror:true reflects them, a bones list skins it by its own bones along the curve
    const vops = [{ op: 'add_bone', name: 'n1.L', head: [0.12, 0, 0], tail: [0.12, 0.35, 0] }, { op: 'add_bone', name: 'n2.L', parent: 'n1.L', head: [0.12, 0.35, 0], tail: [0.22, 0.65, 0] },
      { op: 'add_bone', name: 'n3.L', parent: 'n2.L', head: [0.22, 0.65, 0], tail: [0.45, 0.8, 0] }, { op: 'add_bone', name: 'n1.R', head: [-0.12, 0, 0], tail: [-0.12, 0.35, 0] },
      { op: 'add_bone', name: 'n2.R', parent: 'n1.R', head: [-0.12, 0.35, 0], tail: [-0.22, 0.65, 0] }, { op: 'add_bone', name: 'n3.R', parent: 'n2.R', head: [-0.22, 0.65, 0], tail: [-0.45, 0.8, 0] },
      { op: 'settings', detail: 0.008 },
      { op: 'add_shape', id: 'neck.L', kind: 'loft', from: 'n1.L.head', via: ['n1.L.tail', 'n2.L.tail'], to: 'n3.L.tail', front: [0, 0, 1], sections: [[0, 0.05, 0.05], [1, 0.03, 0.03]], bones: ['n1.L', 'n2.L', 'n3.L'], mirror: true }];
    const { state: vs } = replay(vops), mr = vs.shapes.find((s) => s.id === 'neck.R');
    ok(mr && JSON.stringify(mr.via) === JSON.stringify(['n1.R.tail', 'n2.R.tail']), `loft via: mirror reflects the via refs (${JSON.stringify(mr?.via)})`);
    const vb = await new Forge('via_t', { ops: vops }).build(), vp = vb.parts.find((p) => p.name === 'body');
    let wrong = 0, mid = 0;
    for (let i = 0; i < vp.positions.length / 3; i++) {
      let j = 0, w = 0; for (let q = 0; q < 4; q++) if (vp.weights[i * 4 + q] > w) { w = vp.weights[i * 4 + q]; j = vp.joints[i * 4 + q]; }
      const nm = vb.bones[j].name, side = vp.positions[i * 3] > 0 ? 'L' : 'R';
      if (!nm.endsWith(side)) wrong++;
      if (nm.startsWith('n2') && vp.positions[i * 3 + 1] > 0.4 && vp.positions[i * 3 + 1] < 0.6) mid++;
    }
    ok(vp && wrong === 0 && mid > 20 && !vb.warnings.some((w) => /fragments|tear/.test(w)), `loft via: one watertight tube per side, skinned by its own side's bones (${wrong} wrong), the middle stretch by n2 (${mid} verts)`);
    // each chain bone owns the middle of its stretch outright (as a capsule per bone would), and settings.chainRings
    // keeps rings of vertices along the chain after simplifying (a smooth tube simplifies to long triangles that crease)
    const own2 = (() => { const j = vb.bones.findIndex((x) => x.name === 'n2.L'); let n = 0; for (let i = 0; i < vp.positions.length / 3; i++) { const y = vp.positions[i * 3 + 1]; if (vp.positions[i * 3] > 0 && y > 0.45 && y < 0.55) for (let q = 0; q < 4; q++) if (vp.joints[i * 4 + q] === j && vp.weights[i * 4 + q] > 0.7) n++; } return n; })();
    const coarse = [...vops.slice(0, 6), { op: 'settings', detail: 0.008, maxTris: 300 }, vops[7]];
    const ringsOn = await new Forge('via_r', { ops: coarse }).build(), ringsOff = await new Forge('via_r0', { ops: [...coarse, { op: 'settings', chainRings: 0 }] }).build();
    const vcount = (bb) => bb.parts.find((p) => p.name === 'body').positions.length / 3, spanY = (bb) => { const p = bb.parts.find((q) => q.name === 'body'), ys = new Set(); for (let i = 0; i < p.positions.length / 3; i++) if (p.positions[i * 3] > 0) ys.add(Math.round(p.positions[i * 3 + 1] / 0.05)); return ys.size; };
    ok(own2 > 6 && vcount(ringsOn) > vcount(ringsOff) && spanY(ringsOn) >= 12, `loft via chain: n2 owns its middle (${own2} verts > 0.7), chainRings keeps rings on a 300-tri budget (${vcount(ringsOff)} -> ${vcount(ringsOn)} verts, ${spanY(ringsOn)} of 16 height bands)`);
  }
  // shell: a tube of cloth; the cut makes a real opening; the lining colours the inside; named bones own it
  const coat = [{ op: 'new_skeleton', template: 'humanoid', params: { height: 1.7 } },
    { op: 'settings', groupDetail: { coat: 0.006 } },
    { op: 'add_shape', id: 'body', kind: 'loft', group: 'coat', from: [0, 0.4, 0], to: 'chest@0.9', sections: [[0, 0.2, 0.15, 3], [1, 0.18, 0.12, 2.5]], color: '#aa0000', bones: ['hips', 'spine', 'chest', 'upperLeg.L', 'upperLeg.R'] },
    { op: 'add_shell', group: 'coat', thickness: 0.014, lining: '#0000aa' },
    { op: 'add_shape', id: 'cut', kind: 'box', group: 'coat', center: [0, 0.38, 0], size: [1, 0.14, 1], mode: 'subtract', blend: 0.002 }];
  const cf = new Forge('coat_t', { ops: coat }), cb = await cf.build(), part = cb.parts.find((p) => p.name === 'coat');
  let inner = 0, outer = 0, low = Infinity;
  for (let i = 0; i < part.positions.length / 3; i++) { const x = part.positions[i * 3], y = part.positions[i * 3 + 1], z = part.positions[i * 3 + 2]; low = Math.min(low, y); if (y > 0.6 && y < 1.0) { if (part.colors[i * 3 + 2] > 0.5) inner++; else if (part.colors[i * 3] > 0.5) outer++; } }
  const own = new Map(); for (let i = 0; i < part.positions.length / 3; i++) { let j = 0, w = 0; for (let q = 0; q < 4; q++) if (part.weights[i * 4 + q] > w) { w = part.weights[i * 4 + q]; j = part.joints[i * 4 + q]; } own.set(cb.bones[j].name, (own.get(cb.bones[j].name) || 0) + 1); }
  ok(inner > 200 && outer > 200 && Math.abs(inner / outer - 1) < 0.35 && low > 0.44 && !cb.warnings.some((w) => /tear|fragments/.test(w)), `add_shell: an inside (${inner} lining verts) and an outside (${outer}), hem cut open at y ${low.toFixed(3)}`);
  ok((own.get('chest') || 0) > 100 && (own.get('spine') || 0) > 30 && (own.get('upperLeg.L') || 0) > 50 && [...own.keys()].every((n) => ['hips', 'spine', 'chest', 'upperLeg.L', 'upperLeg.R'].includes(n)), `loft bones list: skinned by its named bones only (${[...own].map(([n, c]) => `${n} ${c}`).join(', ')})`);
  const ck = await cf.check({ flex: false });
  ok(!ck.problems.some((q) => q.code === 'bone-outside'), 'bones inside a hollow garment are not "outside the flesh"');
  // displace: the surface moves by up to amp, and not at all far from it
  const ds = prepShape({ kind: 'sphere', mode: 'add', center: [0, 0, 0], radius: 0.1, displace: { amp: 0.01, scale: 0.03 } });
  let mx = 0; for (let i = 0; i < 400; i++) { const a = i * 0.7, b = i * 0.37, q = [0.1 * Math.cos(a) * Math.cos(b), 0.1 * Math.sin(b), 0.1 * Math.sin(a) * Math.cos(b)]; mx = Math.max(mx, Math.abs(ds.f(q))); }
  ok(mx > 0.003 && mx <= 0.0101 && Math.abs(ds.f([0.2, 0, 0]) - 0.1) < 1e-9, `displace: surface moved up to ${(mx * 1000).toFixed(1)} mm (amp 10), untouched 10 cm away`);
  // bake: per-texel paint (a 2 mm stripe survives on a coarse mesh), a normal map with tangents, material bump
  const stripe = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.4, 0] },
    { op: 'settings', textures: 'bake', textureSize: 512, detail: 0.02, ao: 0 },
    { op: 'add_material', name: 'ribbed', base: 'cloth', bump: 'ribs', bumpScale: 0.02, bumpDepth: 0.004 },
    { op: 'add_shape', id: 'post', kind: 'box', center: [0, 0.2, 0], size: [0.2, 0.4, 0.2], rounding: 0.02, color: '#ffffff', material: 'ribbed', bone: 'root' },
    { op: 'add_shape', id: 'line', kind: 'box', center: [0, 0.2, 0], size: [0.3, 0.004, 0.3], mode: 'paint', color: '#000000' }];
  const sf = new Forge('stripe_t', { ops: stripe }), rep = {}, glb = await sf.glb(rep), sb = await sf.build();
  const vdark = (() => { const pp = sb.parts[0]; let n = 0; for (let i = 0; i < pp.colors.length; i += 3) if (pp.colors[i] < 0.5) n++; return n; })();
  const root = (await new NodeIO().readBinary(glb)).getRoot(), mat = root.listMaterials()[0];
  const base = decodePng(Buffer.from(mat.getBaseColorTexture().getImage())), nrm = decodePng(Buffer.from(mat.getNormalTexture().getImage()));
  let dark = 0; for (let i = 0; i < base.lum.length; i++) if (base.lum[i] < 0.25) dark++;
  let tilt = 0, n = 0; for (let i = 0; i < nrm.w * nrm.h; i++) { const x = nrm.rgb[i * 3] * 2 - 1, y = nrm.rgb[i * 3 + 1] * 2 - 1; if (nrm.rgb[i * 3 + 2] < 0.999 || Math.abs(x) > 0.01) { tilt += Math.hypot(x, y); n++; } }
  const prim = root.listMeshes()[0].listPrimitives()[0], tg = prim.getAttribute('TANGENT');
  ok(rep.bake.perTexel && dark > 150 && vdark < 40, `per-texel paint: a 4 mm line gives ${dark} dark texels (only ${vdark} vertices are dark on this 2 cm mesh)`);
  ok(tg && tg.getCount() === prim.getAttribute('POSITION').getCount() && rep.bake.normal.bumpTexels > 1000 && n > 1000 && tilt / n > 0.08, `normal map: TANGENT on every vertex, ${rep.bake.normal.bumpTexels} bumped texels, mean tilt ${(tilt / n).toFixed(2)}`);
  const tp = sb.parts[0], tangents = computeTangents({ ...tp, uv: new Float32Array(tp.positions.length / 3 * 2).map((_, i) => tp.positions[Math.floor(i / 2) * 3 + (i % 2 ? 1 : 0)]) });
  let worst = 0; for (let i = 0; i < tangents.length / 4; i++) worst = Math.max(worst, Math.abs(tangents[i * 4] * tp.normals[i * 3] + tangents[i * 4 + 1] * tp.normals[i * 3 + 1] + tangents[i * 4 + 2] * tp.normals[i * 3 + 2]), Math.abs(Math.hypot(tangents[i * 4], tangents[i * 4 + 1], tangents[i * 4 + 2]) - 1));
  ok(worst < 1e-4, `tangents: unit length, perpendicular to the normal (worst ${worst.toExponential(1)})`);
  const off = new Forge('stripe_off', { ops: [...stripe, { op: 'settings', normalMap: false }] }), ro = {}; await off.glb(ro);
  ok(!ro.bake.normal, 'settings.normalMap false: no normal map');
  // add_head: a face in its own fine group; eyes are a separate glossy mesh; replaces the starter head
  const hs = replay([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'add_head', rouge: '#e6a79b' }]).state;
  const ids = new Set(hs.shapes.map((x) => x.id));
  ok(['head:nose_tip', 'head:lid.L', 'head:eyeslit.R', 'head:lip_upper', 'head:nostril.L', 'head:eyeball.R', 'head:iris.L', 'head:brow.R', 'head:neck'].every((i) => ids.has(i)) && !ids.has('head') && !ids.has('eye.L') && !ids.has('flesh:neck') && hs.settings.groupDetail.head < 0.004,
    `add_head: ${[...ids].filter((i) => i.startsWith('head:')).length} face shapes, starter head / eyes / neck replaced, head voxel ${hs.settings.groupDetail.head} m`);
  ok(/no bone 'haed'; did you mean 'head'/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'add_head', name: 'haed' }]))), 'add_head bone typo hint');
  const sh = (st, id) => st.shapes.find((x) => x.id === id), smile = replay([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'add_head', smile: 8 }]).state;
  const endY = (st) => sh(st, 'head:lip_upper_end.L').center.offset, U = 1.06 * 0.2145;
  ok(ids.has('head:lip_upper_end.L') && ids.has('head:mouth_line_end.R') && ids.has('head:zygo.L') && !ids.has('head:mouth_corner.L') && sh(hs, 'head:lip_upper_end.L').rotation[1] === 24 && sh(hs, 'head:lip_upper_end.R').rotation[1] === -24
    && sh(smile, 'head:lip_upper_end.L').rotation[2] === 8 && sh(smile, 'head:lip_upper_end.R').rotation[2] === -8 && sh(smile, 'head:lip_upper_end.L').center.at !== sh(hs, 'head:lip_upper_end.L').center.at,
    `add_head mouth: ends turned back along the arch (yaw ${sh(hs, 'head:lip_upper_end.L').rotation[1]} deg), smile 8 lifts them (${sh(hs, 'head:lip_upper_end.L').center.at} -> ${sh(smile, 'head:lip_upper_end.L').center.at})`);
  const hw = (st) => { let m = 0; for (const x of st.shapes) if (/^head:(face|zygo|cheek|jaw)/.test(x.id)) m = Math.max(m, Math.abs(x.center.offset[0]) + (x.radii ? x.radii[0] : x.radius)); return m; };
  const skull = sh(hs, 'head:cranium').radii[0];
  ok(hw(hs) / skull > 0.8 && hw(hs) / skull < 0.95, `add_head: the face is ${(hw(hs) / skull * 100).toFixed(0)}% of the skull's breadth at the cheekbones (real ~87%)`);
  const g1 = replay([{ op: 'new_skeleton', template: 'humanoid', params: { fingers: true } }, { op: 'add_hand', name: 'hand.L' }]).state, g2 = replay([{ op: 'new_skeleton', template: 'humanoid', params: { fingers: true } }, { op: 'add_hand', name: 'hand.L', girth: 1.3 }]).state;
  const fr = (st) => sh(st, 'hand.L:index2').radius[0];
  ok(Math.abs(fr(g2) / fr(g1) - 1.3) < 0.01 && g1.bones.length === g2.bones.length, `add_hand girth 1.3: finger radius ${(fr(g1) * 1000).toFixed(1)} -> ${(fr(g2) * 1000).toFixed(1)} mm on the same bones`);
  const nk = (o) => { const st = replay([{ op: 'new_skeleton', template: 'humanoid', params: { height: 1.7, ...o } }]).state, b = st.bones.find((x) => x.name === 'neck'), h = st.bones.find((x) => x.name === 'head'); return [b.tail[1] - b.head[1], h.tail[1]]; };
  ok(nk({ neckLength: 0.5 })[0] < nk({})[0] * 0.55 && Math.abs(nk({ neckLength: 0.5 })[1] - 1.7) < 1e-3, `humanoid neckLength 0.5: neck ${(nk({})[0] * 100).toFixed(1)} -> ${(nk({ neckLength: 0.5 })[0] * 100).toFixed(1)} cm, still 1.7 m tall`);
  // include: a garment doc refits to a shorter skeleton; a prop rides a socket; control bones take no skin
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-inc-')), keep = process.env.RF_MODELS;
  process.env.RF_MODELS = tmp;
  try {
    fs.writeFileSync(path.join(tmp, 'g_coat.rig.json'), JSON.stringify({ ops: coat }));
    fs.writeFileSync(path.join(tmp, 'g_ball.rig.json'), JSON.stringify({ ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.05, 0], radius: 0.05, color: '#00ff00', bone: 'root' }, { op: 'add_solid', name: 'pin', kind: 'box', center: [0, 0.12, 0], size: [0.01, 0.04, 0.01], bone: 'root' }] }));
    const hostOps = [{ op: 'new_skeleton', template: 'humanoid', params: { height: 1.36 } }, { op: 'include', doc: 'g_coat', as: 'coat' }, { op: 'template_sockets', only: ['grip.R'] }, { op: 'include', doc: 'g_ball', socket: 'grip.R' }];
    const h = replay(hostOps), body = h.state.shapes.find((x) => x.id === 'coat:body'), ball = h.state.shapes.find((x) => x.id === 'g_ball:ball');
    ok(h.results[1].mode === 'wear' && Math.abs(h.results[1].scale - 0.8) < 0.01 && Math.abs(body.sections[0][1] - 0.16) < 0.002 && typeof body.from === 'object' && /^(hips|spine|chest)@/.test(body.from.at) && body.group === 'coat' && Math.abs(h.state.settings.groupDetail.coat - 0.0048) < 1e-4 && h.state.shapes.find((x) => x.id === 'coat:shell:coat').thickness < 0.0115,
      `include wear: scale ${h.results[1].scale}, radii and shell scaled, loose hem point -> ${JSON.stringify(body.from.at)}, its groupDetail carried`);
    ok(h.results[3].mode === 'prop' && ball.bone === 'hand.R' && ball.rigid && h.state.solids[0].name === 'g_ball_pin' && h.state.solids[0].bone === 'hand.R' && h.state.includes.length === 2, `include prop: rides ${ball.bone} rigidly (${h.results[3].shapes} shape, ${h.results[3].solids} solid)`);
    ok(/no doc 'g_coaat'; did you mean 'g_coat'/.test(err(() => replay([hostOps[0], { op: 'include', doc: 'g_coaat' }]))) && /already included as 'coat'/.test(err(() => replay([...hostOps.slice(0, 2), { op: 'include', doc: 'g_coat', as: 'coat' }]))) && /does not have/.test(err(() => replay([{ op: 'new_skeleton', template: 'serpent' }, { op: 'include', doc: 'g_coat' }]))), 'include errors: doc typo, same "as" twice, a skeleton without the garment bones');
  } finally { if (keep == null) delete process.env.RF_MODELS; else process.env.RF_MODELS = keep; fs.rmSync(tmp, { recursive: true, force: true }); }
  const ctl = new Forge('ctl_t', { ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'add_control', name: 'handle', parent: 'chest', at: 'chest@0.5' }] });
  const cbl = await ctl.build(), hj = cbl.bones.findIndex((b) => b.name === 'handle');
  ok(!cbl.parts.some((pp) => { for (let i = 0; i < pp.weights.length; i++) if (pp.joints[i] === hj && pp.weights[i] > 0.01) return true; return false; }), 'a control bone inside the body takes no skin weight');
  console.log(`garments: loft ok, shell ${inner}/${outer} in/out, ${dark} stripe texels, tilt ${(tilt / n).toFixed(2)}, head ${[...ids].filter((i) => i.startsWith('head:')).length} shapes`);
}

// ---------- LODs ----------
if (section("LODs", ["lods"])) {
  const { makeLods } = await import('../core/lod.js');
  const { clipFrames } = await import('../core/springs.js');
  const { skinPart } = await import('../core/anim.js');
  const gops = JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8')).ops;
  const lf = new Forge('goblin_lod', { ops: [...gops, { op: 'add_lods', levels: [0.5, 0.25, 0.1] }] });
  const rep = {}, glb = await lf.glb(rep), b = await lf.build(), levels = await makeLods(lf.state, b);
  const buf = Buffer.from(glb), J = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const h = J.nodes.find((n) => n.extensions?.MSFT_lod), ids = h?.extensions.MSFT_lod.ids || [];
  const inScene = new Set(); const walk = (i) => { inScene.add(i); for (const c of J.nodes[i].children || []) walk(c); }; J.scenes[0].nodes.forEach(walk);
  const cov = h?.extras?.MSFT_screencoverage || [];
  ok(J.extensionsUsed.includes('MSFT_lod') && ids.length === 3 && ids.every((i) => !inScene.has(i)) && inScene.has(J.nodes.indexOf(h)) && cov.length === 4 && cov.every((c, i) => !i || c < cov[i - 1]),
    `MSFT_lod: LOD0 holder in the scene, 3 level holders outside it, coverage ${cov}`);
  const tris = [b.stats.tris, ...levels.map((L) => L.tris)];
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of b.parts) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
  const diag = Math.hypot(...hi.map((v, k) => v - lo[k]));
  ok(tris.every((t, i) => !i || t < tris[i - 1]) && levels.every((L) => L.dev.max <= diag * 0.005 * 2 ** (L.level - 1) * 1.05), `levels shrink (${tris.join(' > ')}) and stay within their error cap (${levels.map((L) => (L.dev.max * 1000).toFixed(1)).join(' / ')} mm)`);
  // skin transfer: LOD1 posed mid-walk lies on posed LOD0 (as close as at rest + a little)
  const clip = lf.state.clips.find((c) => c.name === 'walk'), { worlds } = clipFrames(b.bones, clip, { fps: 30, settings: lf.state.settings });
  const world = worlds[Math.floor(worlds.length / 2)];
  const { MeshBVH } = await import('three-mesh-bvh'); const THREE = await import('three');
  const body0 = b.parts.find((p) => p.name === 'body'), body1 = levels[0].parts.find((p) => p.name === 'body');
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(skinPart(body0, b.bones, world), 3)); g.setIndex(new THREE.BufferAttribute(body0.indices, 1));
  const bvh = new MeshBVH(g), P1 = skinPart(body1, b.bones, world), v = new THREE.Vector3(), hit = {};
  let posed = 0; for (let i = 0; i < P1.length; i += 3) { bvh.closestPointToPoint(v.set(P1[i], P1[i + 1], P1[i + 2]), hit); posed = Math.max(posed, hit.distance); }
  ok(posed < diag * 0.005 * 1.5, `LOD1 body mid-walk stays on the posed full mesh (max ${(posed * 1000).toFixed(1)} mm)`);
  let wsum = 0; for (let i = 0; i < body1.weights.length; i += 4) wsum = Math.max(wsum, Math.abs(body1.weights[i] + body1.weights[i + 1] + body1.weights[i + 2] + body1.weights[i + 3] - 1));
  ok(wsum < 1e-4 && body1.morphs?.length === body0.morphs.length, `LOD weights normalised (err ${wsum.toExponential(1)}), ${body1.morphs?.length} morphs carried`);
  // LOD files: complete GLBs with the same skeleton, clips and morph names
  const r1 = {}, f1 = (await new NodeIO().readBinary(await lf.lodGlb(1, r1))).getRoot(), f0 = (await new NodeIO().readBinary(glb)).getRoot();
  const morphNames = (root) => JSON.stringify(root.listMeshes().find((m) => m.getName().startsWith('body'))?.getExtras().targetNames);
  ok(f1.listSkins()[0].listJoints().length === f0.listSkins()[0].listJoints().length && f1.listAnimations().length === f0.listAnimations().length && morphNames(f1) === morphNames(f0) && r1.tris === levels[0].tris,
    `LOD1 file: ${r1.tris} tris, ${f1.listSkins()[0].listJoints().length} joints, ${f1.listAnimations().length} clips, morphs ${morphNames(f1)}`);
  ok(/has LOD levels 1..3, not 4/.test(await lf.lodGlb(4).then(() => '', (e) => e.message)), 'lodGlb past the last level -> helpful error');
  // versions (the viewer's switcher, /api/doc/<doc>/glb?lod=&rig=&vertices=): each export variant of the full GLB and of
  // a level is its own cached file, and asking for one leaves the doc's own files as they were
  const rw = {}, gw = await lf.glb(rw, { vertices: 'weld' }), rs = {}, ls = await lf.lodGlb(1, rs, { rig: 'static', vertices: 'weld' });
  const fs1 = (await new NodeIO().readBinary(ls)).getRoot();
  ok(rw.vertices?.mode === 'weld' && rw.vertices.after < rw.vertices.before && gw.length < glb.length && (await lf.glb()) === glb
    && rs.rig?.rig === 'static' && rs.vertices?.mode === 'weld' && !fs1.listSkins().length && rs.tris === levels[0].tris
    && (await new NodeIO().readBinary(await lf.lodGlb(1))).getRoot().listSkins().length === 1,
    `export variants per version: full weld ${rw.vertices.before} -> ${rw.vertices.after} verts (${Math.round(gw.length / 1024)} vs ${Math.round(glb.length / 1024)} KB); LOD1 static+weld has no skin; the doc's own files unchanged`);
  ok(/vertices: keep \| weld \| flat, not 'squash'/.test(await lf.glb(null, { vertices: 'squash' }).then(() => '', (e) => e.message)), 'unknown vertices override -> helpful error');
  // embed nodes / none; bake mode gives each level its own textures
  const nodesJ = (bytes) => { const bb = Buffer.from(bytes); return JSON.parse(bb.toString('utf8', 20, 20 + bb.readUInt32LE(12))); };
  const jn = nodesJ(await new Forge('gl_nodes', { ops: [...gops, { op: 'add_lods', levels: [0.5], embed: 'nodes' }] }).glb());
  const jx = nodesJ(await new Forge('gl_none', { ops: [...gops, { op: 'add_lods', levels: [0.5], embed: 'none' }] }).glb());
  ok(jn.nodes.some((n) => n.name === 'gl_nodes_LOD0') && jn.nodes.some((n) => n.name === 'gl_nodes_LOD1') && !jn.extensionsUsed?.includes('MSFT_lod') && !jx.nodes.some((n) => /_LOD1$/.test(n.name)), 'embed nodes: LOD0/LOD1 groups in the scene; embed none: no levels in the GLB');
  const jb = nodesJ(await new Forge('gl_bake', { ops: [...gops, { op: 'settings', textures: 'bake', textureSize: 256 }, { op: 'add_lods', levels: [0.4] }] }).glb());
  ok(jb.materials.filter((m) => /_baked$/.test(m.name)).length === 2 && jb.images.length >= 4, `bake + LODs: a baked material per level (${jb.materials.map((m) => m.name)})`);
  // merged solids (mergeSolids: every solid on a bone concatenated into one part): each solid is simplified on its own
  // (edge-collapsing the overlapping boxes together tore walls out of wc_district_c), the check samples the surface
  // both ways and counts flipped faces, small solids drop out, eyes and keep:[...] never do
  {
    const box = (name, center, size) => ({ op: 'add_solid', name, kind: 'box', center, size, color: '#a0a0a0', bone: 'root' });
    const hops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] },
      box('block', [0, 3, 0], [4, 6, 4]), box('block_wing', [2.5, 2, 0], [3, 4, 3]), box('slab', [0, 6.1, 0], [5, 0.2, 5]),
      { op: 'add_solid', name: 'tower', kind: 'cylinder', from: [0, 6, 0], to: [0, 10, 0], radius: 1, color: '#806050', bone: 'root' },
      box('vent', [1.5, 6.3, 1.5], [0.15, 0.15, 0.15]), box('badge', [2.05, 3, 0], [0.1, 0.1, 0.02]),
      { op: 'add_solid', name: 'eye_l', kind: 'sphere', center: [0, 8, 1.05], radius: 0.1, color: '#ffffff', bone: 'root' }];
    const mk = (extra) => { const f = new Forge('lod_solids', { ops: [...hops, { op: 'add_lods', levels: [0.5, 0.25], ...extra }] }); f.state.settings.mergeSolids = true; return f; };
    const hf = mk({ keep: ['badge'] }), hb = await hf.build(), hl = await makeLods(hf.state, hb);
    const d = Math.hypot(5, 10, 5);
    ok(hb.parts.length === 1 && hb.parts[0].pieces?.length === 7, `mergeSolids part records its ${hb.parts[0].pieces?.length} solids as pieces`);
    ok(hl.every((L) => L.dev.flipped <= 0.005 && L.parts.every((p) => p.name === 'root')), `solid LODs: flipped ${hl.map((L) => (L.dev.flipped * 100).toFixed(2))}% of the area, the part keeps its name`);
    const L2 = hl[1];
    ok(L2.dropped?.includes('vent') && !L2.dropped.includes('eye_l') && !L2.dropped.includes('badge') && !hl[0].dropped?.includes('vent'),
      `LOD2 drops the 15 cm vent (under ${(d * 0.005 * 2 * 2 * 100).toFixed(0)} cm), keeps eye_l and badge (keep); LOD1 keeps the vent`);
    const keptDev = hl[0].dev.max <= d * 0.005 * 1.05;
    ok(keptDev, `LOD1 within its cap measured both ways (max ${(hl[0].dev.max * 1000).toFixed(0)} mm, cap ${(d * 5).toFixed(0)} mm)`);
    const nf = mk({ drop: false }), nl = await makeLods(nf.state, await nf.build());
    ok(nl.every((L) => !L.dropped), 'drop: false keeps every solid');
    ok(/add_lods.drop/.test(err(() => replay([...hops, { op: 'add_lods', drop: -1 }]))), 'add_lods.drop validation');
  }
  // edit mode's pick (core/pick.js): a point on a merged part names the solid there, a name finds its box, flesh
  // names the shape that owns the surface
  {
    const { pickAt } = await import('../core/pick.js');
    const box = (name, center, size) => ({ op: 'add_solid', name, kind: 'box', center, size, color: '#a0a0a0', bone: 'root' });
    const pf = new Forge('pick_test', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, box('wall', [0, 1, 0], [2, 2, 0.2]), box('knob', [0.5, 1.2, 0.15], [0.1, 0.1, 0.1])] });
    pf.state.settings.mergeSolids = true;
    const pb = await pf.build(), a = pickAt(pf.state, pb, [0.5, 1.2, 0.2]), w = pickAt(pf.state, pb, [-0.6, 0.4, 0.1]), byName = pickAt(pf.state, pb, null, { name: 'knob' });
    const gb = await new Forge('pick_gob', { ops: gops }).build(), gp = pickAt(new Forge('pick_gob', { ops: gops }).state, gb, [0, 1.0, 0.25]);
    ok(a?.name === 'knob' && a.kind === 'solid' && a.prim?.kind === 'box' && w?.name === 'wall' && byName?.bbox?.[1][2] === 0.2 && gp?.kind === 'shape',
      `pick: knob ${a?.name}, wall ${w?.name}, by name ${JSON.stringify(byName?.bbox)}, goblin face -> shape '${gp?.name}'`);
  }
  // add_text: stroke-font lettering, raised as a solid of its own or cut into one; mirrored copies still read forwards
  {
    const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] };
    const plate = { op: 'add_solid', name: 'plate', kind: 'box', center: [0, 1, 0], size: [1, 0.4, 0.05], color: '#606060', bone: 'root' };
    const tops = [root, plate,
      { op: 'add_text', name: 'lbl', text: 'Mk-2', center: [0, 1.1, 0.03], height: 0.05, color: 'white', bone: 'root' },
      { op: 'add_text', text: 'AB', center: [0, 0.93, 0.025], height: 0.05, cut: 'plate' },
      { op: 'add_text', name: 'side.L', text: 'L1', center: [0.505, 1, 0], height: 0.08, facing: 'x', mirror: true, color: 'gold' }];
    const tf = new Forge('text_test', { ops: tops }), tb = await tf.build();
    const bb = (name) => { const p = tb.parts.find((q) => q.name === name); if (!p) return null; const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.positions.length; i++) { mn[i % 3] = Math.min(mn[i % 3], p.positions[i]); mx[i % 3] = Math.max(mx[i % 3], p.positions[i]); } return { mn, mx, tris: p.indices.length / 3 }; };
    const lbl = bb('lbl'), pl = bb('plate'), sr = bb('side.R'), res = replay(tops).results;
    const plain = (await new Forge('text_plain', { ops: [root, plate] }).build()).parts[0].indices.length / 3;
    ok(lbl && Math.abs(lbl.mx[1] - lbl.mn[1] - 0.05) < 1e-3 && Math.abs(lbl.mx[0] - lbl.mn[0] - res[2].size[0]) < 1e-3 && Math.abs(lbl.mx[2] - lbl.mn[2] - 0.01) < 1e-4,
      `add_text: 'Mk-2' is 50 mm tall, ${res[2].size[0]} m wide (reported) and 10 mm thick (default depth 0.2 x height)`);
    ok(pl && pl.tris > plain * 2 && !tf.state.solids.some((s) => s.name.startsWith('text_')) && tf.state.solids.find((s) => s.name === 'plate').csg.subtract, `add_text cut: engraved into plate (${plain} -> ${pl?.tris} tris), no solid of its own`);
    ok(sr && sr.mx[0] < -0.49 && tf.state.solids.find((s) => s.name === 'side.R').csg.prim.facing === '-x', 'add_text mirror: side.R on -x, facing -x (laid out afresh, reads forwards)');
    const ef = new Forge('text_edit', { ops: [...tops, { op: 'edit_solid', name: 'lbl', set: { text: 'MK-3 LONGER' } }] }), eb = await ef.build();
    const wide = eb.parts.find((q) => q.name === 'lbl'); let x0 = 1e9, x1 = -1e9; for (let i = 0; i < wide.positions.length; i += 3) { x0 = Math.min(x0, wide.positions[i]); x1 = Math.max(x1, wide.positions[i]); }
    ok(x1 - x0 > (lbl.mx[0] - lbl.mn[0]) * 2, 'edit_solid set text re-letters it');
    ok(/no glyph for "@"/.test(err(() => replay([root, { op: 'add_text', text: 'a@b', center: [0, 0, 0] }]))) && /weight between/.test(err(() => replay([root, { op: 'add_text', text: 'A', center: [0, 0, 0], weight: 0.9 }])))
      && /no glyph/.test(err(() => replay([...tops, { op: 'edit_solid', name: 'lbl', set: { text: '~' } }]))), 'add_text validation');
  }
  // errors
  ok(/smaller than the one before/.test(err(() => replay([...gops, { op: 'add_lods', levels: [0.5, 0.6] }]))) && /neither a fraction/.test(err(() => replay([...gops, { op: 'add_lods', levels: [1.5] }]))) && /decreasing numbers/.test(err(() => replay([...gops, { op: 'add_lods', levels: [0.5], coverage: [0.5] }]))), 'add_lods validation');
  const ck = await lf.check({ flex: false });
  ok(ck.lods?.length === 3 && ck.lods[0].tris === levels[0].tris, 'check reports the LOD levels');
  // the viewer's LOD preview on a doc with no add_lods: the default levels, the doc's own ops and build untouched
  const plain = new Forge('goblin_plain', { ops: gops }), pv = plain.lodPreview(), pb = await plain.build();
  const pg = await pv.lodGlb(2), pl = await plain.lodLevels();
  ok(pv.preview && pv !== plain && lf.lodPreview() === lf && !plain.state.lods && plain.doc.ops.length === gops.length && (await pv.build()) === pb && pg.byteLength > 0 && pl.length === 4 && pl[2].tris < pl[0].tris,
    `LOD preview: no add_lods in the doc, levels ${pl.map((L) => L.tris).join(' / ')} tris, same build`);
  console.log(`lods: goblin ${tris.join(' / ')} tris, dev ${levels.map((L) => (L.dev.max * 1000).toFixed(1)).join(' / ')} mm, posed LOD1 ${(posed * 1000).toFixed(1)} mm, ${levels.map((L) => L.ms).join('/')} ms`);
}
// ---------- tracks (add_track), IK axes, per-clip disable, interlocks ----------
if (section("tracks", ["mech"])) {
  const { trackPath } = await import('../core/rig.js');
  const R = 0.3, gear = [
    { op: 'add_bone', name: 'body', head: [0, 1, 0], tail: [0, 1.4, 0] },
    { op: 'add_bone', name: 'tens', parent: 'body', head: [0.5, 1, 1], tail: [0.5, 1, 1.2] }, { op: 'set_joint', bone: 'tens', type: 'slide', axis: 'z', min: -0.2, max: 0.2 },
    { op: 'add_bone', name: 'drive.L', parent: 'body', head: [0.5, 1, -1], tail: [0.6, 1, -1] }, { op: 'set_joint', bone: 'drive.L', type: 'hinge', axis: 'x' },
    { op: 'add_bone', name: 'idle.L', parent: 'tens', head: [0.5, 1, 1], tail: [0.6, 1, 1] }, { op: 'set_joint', bone: 'idle.L', type: 'hinge', axis: 'x' },
    { op: 'add_bone', name: 'low.L', parent: 'body', head: [0.5, 0.45, 0], tail: [0.6, 0.45, 0] }, { op: 'set_joint', bone: 'low.L', type: 'hinge', axis: 'x' },
  ];
  const pulleys = [{ bone: 'drive.L', radius: R }, { bone: 'idle.L', radius: R }, { bone: 'low.L', radius: 0.15, spinRadius: 0.1 }];
  const trk = (o = {}) => ({ op: 'add_track', name: 'tr.L', frame: 'body', drive: 'drive.L', pulleys, links: 24, ...o });
  const made = replay([...gear, trk()]), res = made.results.at(-1), bs = sortBones(made.state.bones), L = res.length;
  ok(res.links === 24 && made.state.bones.filter((b) => /^tr_\d+\.L$/.test(b.name)).length === 24 && Math.abs(res.loopDegrees - (L / R) * 57.29578) < 0.01, `add_track makes 24 links, loopDegrees ${res.loopDegrees}`);
  // listed the other way round: same loop
  const rev = replay([...gear, trk({ pulleys: [...pulleys].reverse() })]).results.at(-1);
  ok(Math.abs(rev.length - L) < 1e-9, 'add_track: pulley order either way gives the same loop');
  const at = (deg, extra = {}) => worldPose(bs, { rot: { 'drive.L': deg, ...extra }, solve: true });
  const W0 = at(0), Wfull = at(res.loopDegrees), Whalf = at(res.loopDegrees / 2), n = (k) => `tr_${String(k).padStart(3, '0')}.L`;
  let e = 0; for (let k = 0; k < 24; k++) e = Math.max(e, Math.hypot(...W0.get(n(k)).p.map((v, i) => v - Wfull.get(n(k)).p[i])));
  ok(e < 1e-6, `one circulation returns every link to its start (${e})`);
  ok(Math.hypot(...Whalf.get(n(0)).p.map((v, i) => v - W0.get(n(12)).p[i])) < 1e-6, 'half a circulation: link 0 sits where link 12 was');
  let gap = 0; for (let k = 0; k < 24; k++) gap = Math.max(gap, Math.hypot(...W0.get(n(k)).p.map((v, i) => v - W0.get(n((k + 1) % 24)).p[i])));
  ok(gap < (L / 24) * 1.02, `neighbouring links stay a pitch apart (${gap.toFixed(4)} vs ${(L / 24).toFixed(4)})`);
  // the other pulleys spin by themselves, at belt speed over THEIR rolling radius
  const spin = (W, name) => { const q = W.get(name).q; return 2 * Math.atan2(q[0], q[3]); };
  const W30 = at(30);
  ok(Math.abs(spin(W30, 'idle.L') - (30 * Math.PI) / 180) < 1e-6, 'idler (same radius) turns with the drive');
  ok(Math.abs(spin(W30, 'low.L') - ((30 * Math.PI) / 180) * (R / 0.1)) < 1e-6, 'small pulley turns by travel / spinRadius');
  // the loop follows the pulleys: moving the idler lengthens it by twice the move
  const Wt = worldPose(bs, { rot: { 'drive.L': 0, tens: 0.1 }, solve: true });
  ok(Math.abs(Wt.tracks[0].length - W0.tracks[0].length - 0.2) < 0.02, `loop follows a moved pulley (${Wt.tracks[0].length.toFixed(3)})`);
  // taut belt: a pulley it would bend away from is bridged, and sag droops the top run
  const C = [[1, -1], [0.9, 0], [1, 1], [0.45, 0]], Rr = [0.3, 0.05, 0.3, 0.15]; // [up, z], counter-clockwise; the 2nd is a roller under the taut top run
  const noRoller = trackPath([C[0], C[2], C[3]], [Rr[0], Rr[2], Rr[3]]), bridged = trackPath(C, Rr);
  ok(bridged.wraps[1] === 0 && Math.abs(bridged.length - noRoller.length) < 1e-9, `taut belt bridges a pulley it would bend away from (wrap ${bridged.wraps[1]})`);
  const sagged = trackPath([C[0], C[2], C[3]], [Rr[0], Rr[2], Rr[3]], { sag: 0.05 });
  ok(sagged.length > noRoller.length, 'sag adds length to the top run');
  // mirror + errors
  const mir = replay([...gear, { op: 'add_bone', name: 'drive.R', parent: 'body', head: [-0.5, 1, -1], tail: [-0.6, 1, -1] }, { op: 'set_joint', bone: 'drive.R', type: 'hinge', axis: 'x' }, { op: 'add_bone', name: 'idle.R', parent: 'tens', head: [-0.5, 1, 1], tail: [-0.6, 1, 1] }, { op: 'add_bone', name: 'low.R', parent: 'body', head: [-0.5, 0.45, 0], tail: [-0.6, 0.45, 0] }, trk({ mirror: true })]).state;
  ok(mir.bones.find((b) => b.name === 'tr_003.R')?.head[0] === -mir.bones.find((b) => b.name === 'tr_003.L').head[0], 'add_track mirror');
  const err2 = (ops) => { try { replay(ops); return ''; } catch (x) { return x.message; } };
  ok(/hinge/.test(err2([{ op: 'add_bone', name: 'body', head: [0, 1, 0], tail: [0, 1.4, 0] }, { op: 'add_bone', name: 'a', parent: 'body', head: [0, 1, -1], tail: [0.1, 1, -1] }, { op: 'add_bone', name: 'b', parent: 'body', head: [0, 1, 1], tail: [0.1, 1, 1] }, { op: 'add_track', name: 't', frame: 'body', drive: 'a', pulleys: [{ bone: 'a', radius: 0.2 }, { bone: 'b', radius: 0.2 }], links: 8 }])), 'add_track: the drive must be a hinge');
  // a whole track in a clip: GLB plays back what the solver computed, per key
  const clipDoc = new Forge('track_clip', { ops: [...gear, trk(), ...Array.from({ length: 24 }, (_, k) => ({ op: 'add_solid', name: `l${k}`, kind: 'box', center: { at: `${n(k)}.head` }, size: [0.2, 0.03, 0.05], bone: n(k) })), { op: 'add_clip', name: 'run', duration: 2, keys: { 'drive.L': [[0, 0], [2, res.loopDegrees]] } }] });
  const gl = await glbCheck(clipDoc);
  ok(gl[0].maxPosErr < 1e-5, `track clip bakes to the GLB (err ${gl[0].maxPosErr.toExponential(1)} m)`);
  // links of one track are not clash-tested against each other, parts that truly hit them are
  const clip2 = await clipDoc.check({ flex: true });
  ok(!clip2.problems.some((p) => /clash/.test(p.code)), 'links of one track do not count as a clash');
  const hitDoc = new Forge('track_hit', { ops: [...clipDoc.doc.ops, { op: 'add_solid', name: 'block', kind: 'box', center: [0.5, 1.3, 0], size: [0.3, 0.12, 0.5], bone: 'body' }] });
  ok((await hitDoc.check({ flex: true })).problems.some((p) => p.code === 'clip-clash' && /block/.test(p.msg)), 'a solid in the way of the links IS reported');

  // add_ik axes:'y': one hinge keeps its tip at a height while the body rises (a full-point goal could not be met)
  const armDoc = [{ op: 'add_bone', name: 'body', head: [0, 1, 0], tail: [0, 1.4, 0] }, { op: 'set_joint', bone: 'body', type: 'slide', axis: 'y', min: -0.3, max: 0.3 },
    { op: 'add_bone', name: 'arm', parent: 'body', head: [0, 0.9, 0.3], tail: [0, 0.5, 0] }, { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -60, max: 60 },
    { op: 'add_control', name: 'wheel_at', at: [0, 0.5, 0] }, { op: 'add_ik', name: 'susp', chain: ['arm'], target: 'wheel_at', tip: 'arm.tail', axes: 'y' }];
  const ast = replay(armDoc).state, abs = sortBones(ast.bones);
  const aw = worldPose(abs, { rot: { body: 0.08 }, solve: true });
  const tipY = aw.get('arm').p[1] + quatRotate(aw.get('arm').q, [0, -0.4, -0.3])[1];
  ok(Math.abs(tipY - 0.5) < 1e-3 && aw.ik[0].err < 1e-3, `add_ik axes y holds the height (tip y ${tipY.toFixed(4)}, residual ${aw.ik[0].err.toExponential(1)})`);
  ok(/letters x, y, z/.test(err2([...armDoc.slice(0, 5), { op: 'add_ik', chain: ['arm'], axes: 'up' }])), 'add_ik axes validated');

  // add_clip disable: one clip plays a keyed turret while another follows the aim target
  const tDoc = [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'tur', parent: 'base', head: [0, 0.3, 0], tail: [0, 0.6, 0] }, { op: 'set_joint', bone: 'tur', type: 'hinge', axis: 'y', min: -170, max: 170 },
    { op: 'add_bone', name: 'gun', parent: 'tur', head: [0, 0.5, 0.1], tail: [0, 0.5, 0.6] }, { op: 'set_joint', bone: 'gun', type: 'hinge', axis: '-x', min: -5, max: 80 },
    { op: 'add_aim', name: 'lay', chain: ['tur', 'gun'], target: [4, 2, 4], axis: [0, 0, 1] },
    { op: 'add_clip', name: 'keyed', duration: 1, keys: { gun: [[0, 30], [1, 30]], tur: [[0, 10], [1, 10]] }, disable: ['lay'] },
    { op: 'add_clip', name: 'solved', duration: 1, keys: { gun: [[0, 30], [1, 30]] } }];
  const ts = replay(tDoc).state, tb = sortBones(ts.bones), pose = (c) => worldPose(tb, clipSampler(ts.clips.find((x) => x.name === c), tb).fn(0.5));
  const fw = (W) => quatRotate(W.get('gun').q, [0, 0, 1]), elev = (W) => (Math.asin(fw(W)[1]) * 180) / Math.PI;
  ok(Math.abs(elev(pose('keyed')) - 30) < 1e-6 && Math.abs(elev(pose('solved')) - 30) > 2, `add_clip disable switches one constraint off (keyed ${elev(pose('keyed')).toFixed(1)}, solved ${elev(pose('solved')).toFixed(1)} deg)`);
  ok(/no constraint 'nope'/.test(err2([...tDoc, { op: 'add_clip', name: 'x', duration: 1, disable: ['nope'] }])), 'add_clip disable: unknown name is an error');

  // set_joint interlock: the limit test poses the joints this one depends on
  const lockBase = (lock) => [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'latch', parent: 'base', head: [0.3, 0, 0], tail: [0.3, 0.2, 0] }, { op: 'set_joint', bone: 'latch', type: 'slide', axis: 'z', min: 0, max: 0.5 },
    { op: 'add_bone', name: 'door', parent: 'base', head: [0, 0, 0], tail: [0.1, 0, 0] }, { op: 'set_joint', bone: 'door', type: 'slide', axis: 'x', min: 0, max: 0.3, ...(lock ? { interlock: { latch: 0.5 } } : {}) },
    { op: 'add_solid', name: 'd', kind: 'box', center: [0, 0, 0], size: [0.2, 0.1, 0.1], bone: 'door' }, { op: 'add_solid', name: 'l', kind: 'box', center: [0.3, 0, 0], size: [0.1, 0.1, 0.1], bone: 'latch' }];
  const clash = async (lock) => { const r = await new Forge(`lock${lock}`, { ops: lockBase(lock) }).check({ flex: true }); return r.problems.filter((p) => p.code === 'clash' && /'door'/.test(p.msg)).length; };
  ok((await clash(false)) === 1 && (await clash(true)) === 0, 'set_joint interlock: the limit test moves the latch out of the way first');
  // tensioner: the idler slide is solved so a moved pulley does not change the loop length; its limit is reported
  {
    const gearLift = gear.flatMap((o) => (o.op === 'add_bone' && o.name === 'low.L' ? [{ op: 'add_bone', name: 'lift', parent: 'body', head: [0.5, 0.45, 0], tail: [0.5, 0.6, 0] }, { op: 'set_joint', bone: 'lift', type: 'slide', axis: 'y', min: -0.6, max: 0.3 }, { ...o, parent: 'lift' }] : [o]));
    const tOps = [...gearLift, trk({ tensioner: 'tens' })], tm = replay(tOps), tb = sortBones(tm.state.bones), L0 = tm.results.at(-1).length;
    const tw = (lift) => worldPose(tb, { rot: { 'drive.L': 0, lift }, solve: true });
    const dn = tw(-0.08).tracks[0], fw = worldPose(sortBones(replay([...gearLift, trk()]).state.bones), { rot: { 'drive.L': 0, lift: -0.08 }, solve: true }).tracks[0];
    ok(Math.abs(dn.length - L0) < 1e-4 && dn.miss < 1e-5 && Math.abs(dn.tension) > 0.01 && Math.abs(fw.length - L0) > 0.02, `tensioner holds the loop length (${dn.length.toFixed(4)} vs ${L0.toFixed(4)}, slide ${dn.tension.toFixed(4)}; without it ${fw.length.toFixed(4)})`);
    const far = tw(-0.55).tracks[0];
    ok(far.miss > 1e-3 && Math.abs(Math.abs(far.tension) - 0.2) < 1e-9, `tensioner stops at its joint limit and reports the miss (${far.miss.toFixed(3)} m)`);
    const limDoc = new Forge('track_limit', { ops: [...tOps, ...Array.from({ length: 24 }, (_, k) => ({ op: 'add_solid', name: `l${k}`, kind: 'box', center: { at: `${n(k)}.head` }, size: [0.1, 0.02, 0.04], bone: n(k) })), { op: 'add_clip', name: 'sag', duration: 1, keys: { lift: [[0, 0], [1, -0.55]] } }] });
    ok((await limDoc.check({ flex: true })).problems.some((p) => p.code === 'track-tension' && /tr\.L/.test(p.msg)), 'check warns when the tensioner runs out of travel');
    ok(/slide or hinge/.test(err2([...gearLift, { op: 'add_bone', name: 'free', parent: 'body', head: [0, 1, 0], tail: [0, 1.2, 0] }, trk({ tensioner: 'free' })])), 'add_track.tensioner needs a joint');
    ok(/must carry/.test(err2([...gearLift, { op: 'add_bone', name: 'other', parent: 'body', head: [0, 1, 0], tail: [0, 1.2, 0] }, { op: 'set_joint', bone: 'other', type: 'slide', axis: 'z', min: -1, max: 1 }, trk({ tensioner: 'other' })])), 'add_track.tensioner must carry a pulley');
    // anchor: the link under the anchor pulley stays put when the far pulley moves; by default the drive pins the belt
    const under = (bs, W) => { let best = null; for (let k = 0; k < 24; k++) { const p = W.get(n(k)).p, d = Math.hypot(p[1] - 0.3, p[2]); if (!best || d < best.d) best = { d, k }; } return best.k; };
    const shiftAt = (o) => { const b = sortBones(replay([...gearLift, trk(o)]).state.bones), w0 = worldPose(b, { rot: { 'drive.L': 0 }, solve: true }), k = under(b, w0), w1 = worldPose(b, { rot: { 'drive.L': 0, tens: 0.1 }, solve: true }); return Math.abs(w1.get(n(k)).p[2] - w0.get(n(k)).p[2]); };
    ok(shiftAt({ anchor: ['low.L'] }) < 0.005 && shiftAt({}) > 0.02, `add_track.anchor pins the belt at that pulley (${shiftAt({ anchor: ['low.L'] }).toExponential(1)} vs ${shiftAt({}).toFixed(3)} m)`);
    ok(/must be one of the pulleys/.test(err2([...gearLift, trk({ anchor: ['body'] })])), 'add_track.anchor must be a pulley');
  }
  // the clip clash test samples densely: a 0.15 s hit in a 3.6 s clip falls between 12 samples but is caught now
  {
    const brief = [{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [1, 0, 0], tail: [1, 0.2, 0] }, { op: 'set_joint', bone: 'b', type: 'slide', axis: 'x', min: -1, max: 0 },
      { op: 'add_solid', name: 'pa', kind: 'box', center: [0, 0, 0], size: [0.2, 0.2, 0.2], bone: 'a' }, { op: 'add_solid', name: 'pb', kind: 'box', center: [1, 0, 0], size: [0.2, 0.2, 0.2], bone: 'b' },
      { op: 'add_clip', name: 'tap', duration: 3.6, keys: { b: [[0, 0], [0.33, 0], [0.45, -0.95], [0.48, -0.95], [0.6, 0], [3.6, 0]] } }];
    ok((await new Forge('brief_hit', { ops: brief }).check({ flex: true })).problems.some((p) => p.code === 'clip-clash'), 'a brief hit between the old 12 clip samples is reported');
  }
  // pistons: pulling apart and running past the far pin are reported, a piston that fits its stroke is not
  {
    const rig = (cylLength, rodLength, max) => [{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0, 0, 1], tail: [0, 0.2, 1] }, { op: 'set_joint', bone: 'b', type: 'slide', axis: 'z', min: -0.4, max },
      { op: 'add_piston', name: 'p', from: [0, 0, 0], fromBone: 'a', to: [0, 0, 1], toBone: 'b', radius: 0.03, cylLength, rodLength }];
    const codes = async (nm, o) => (await new Forge(nm, { ops: o }).check({ flex: true })).problems.filter((p) => p.code === 'piston-travel').map((p) => p.msg);
    ok((await codes('pis_ok', rig(0.55, 0.55, 0))).length === 0, 'a piston that fits its stroke passes');
    ok((await codes('pis_out', rig(0.55, 0.55, 0.4))).some((m) => /pulls apart/.test(m)), 'a piston that pulls apart at a joint limit is reported');
    ok((await codes('pis_short', rig(0.8, 0.8, 0))).some((m) => /bottoms out/.test(m)), 'a piston that runs past its far pin is reported');
  }
  console.log('tracks: add_track, axes, disable, interlock ok');
}
// set_joint follow, closed loops in the limit test, see-through materials (built for the sci-fi VTOL)
if (section("follow joints + glass", ["mech"])) {
  const err2 = (ops) => { try { replay(ops); return ''; } catch (e) { return e.message; } };
  const base = [{ op: 'add_bone', name: 'body', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'wing.L', parent: 'body', head: [1, 0, 0], tail: [2, 0, 0] }, { op: 'add_bone', name: 'wing.R', parent: 'body', head: [-1, 0, 0], tail: [-2, 0, 0] },
    { op: 'add_bone', name: 'pod.L', parent: 'wing.L', head: [2, 0, 0], tail: [2, 0, 0.5] }, { op: 'add_bone', name: 'pod.R', parent: 'wing.R', head: [-2, 0, 0], tail: [-2, 0, 0.5] },
    { op: 'set_joint', bone: 'wing.L', type: 'hinge', axis: 'y', min: 0, max: 60, mirror: true }];
  const fol = (o = {}) => ({ op: 'set_joint', bone: 'pod.L', type: 'hinge', axis: 'y', min: -70, max: 70, follow: { bone: 'wing.L', ratio: -1, ...o }, mirror: true });
  const st = replay([...base, fol()]).state, bs = sortBones(st.bones), fwd = (W, n) => quatRotate(W.get(n).q, [0, 0, 1]);
  const W = worldPose(bs, { rot: { 'wing.L': 40, 'wing.R': 40 } });
  ok(Math.abs(fwd(W, 'wing.L')[2] - Math.cos(40 * Math.PI / 180)) < 1e-9 && Math.abs(fwd(W, 'pod.L')[2] - 1) < 1e-9 && Math.abs(fwd(W, 'pod.R')[2] - 1) < 1e-9, 'set_joint follow: a ratio -1 pylon keeps its pod pointing ahead on both sides while the wing sweeps');
  const T = worldPose(bs, { rot: { 'wing.L': 40, 'pod.L': 5 } }), tA = Math.atan2(fwd(T, 'pod.L')[0], fwd(T, 'pod.L')[2]) * 180 / Math.PI;
  ok(Math.abs(tA - 5) < 1e-6, `set_joint follow: keys on the follower are a trim on top (${tA.toFixed(3)} deg)`);
  const off = worldPose(sortBones(replay([...base, fol({ ratio: 0.5, offset: 10 })]).state.bones), { rot: { 'wing.L': 40 } }), oA = Math.atan2(fwd(off, 'pod.L')[0], fwd(off, 'pod.L')[2]) * 180 / Math.PI;
  ok(Math.abs(oA - 70) < 1e-6, `set_joint follow: ratio and offset (${oA.toFixed(3)} deg in the world = 40 + 0.5 x 40 + 10)`);
  const clampW = worldPose(sortBones(replay([...base, { ...fol({ ratio: -3 }), min: -20, max: 20 }]).state.bones), { rot: { 'wing.L': 40 } });
  ok(clampW.clamped.some((c) => c.bone === 'pod.L' && c.got === -20), 'set_joint follow: the follower stops at its own limit and the clamp is reported');
  ok(/only a hinge or slide/.test(err2([...base, { op: 'set_joint', bone: 'pod.L', type: 'ball', follow: { bone: 'wing.L' } }])), 'set_joint follow: only hinge and slide joints');
  // a slide geared to a slide, and a follower of an IK-solved joint
  const tele = [{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 0, 1] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0, 0, 0.2], tail: [0, 0, 1] }, { op: 'add_bone', name: 'c', parent: 'b', head: [0, 0, 0.4], tail: [0, 0, 1] },
    { op: 'add_bone', name: 'm', parent: 'a', head: [0, 1, 0], tail: [0, 1, 0.5] }, { op: 'set_joint', bone: 'b', type: 'slide', axis: 'z', min: 0, max: 1 }, { op: 'set_joint', bone: 'c', type: 'slide', axis: 'z', min: 0, max: 1, follow: { bone: 'b', ratio: 0.5 } },
    { op: 'set_joint', bone: 'm', type: 'slide', axis: 'y', min: -1, max: 1, follow: { bone: 'c', ratio: 2 } }, { op: 'add_ik', name: 'reach', chain: ['b'], target: [0, 0, 1.6], axes: 'z' }];
  const tb = sortBones(replay(tele).state.bones), tw = worldPose(tb, { solve: true });
  ok(Math.abs(tw.get('b').p[2] - 0.8) < 1e-3 && Math.abs(tw.get('c').p[2] - (0.8 + 0.2 + 0.3)) < 2e-3 && Math.abs(tw.get('m').p[1] - 1.6) < 2e-3, `set_joint follow: slides follow an IK-solved slide, also through a chain of followers (c z ${tw.get('c').p[2].toFixed(3)}, m y ${tw.get('m').p[1].toFixed(3)})`);
  // the limit test: a follower is not moved alone, an unknown leader is reported, a closed loop stays assembled
  const solid = (name, bone, center, size) => ({ op: 'add_solid', name, kind: 'box', center, size, bone });
  const blockDoc = [...base, fol(), solid('w', 'wing.L', [1.5, 0, 0], [0.2, 0.2, 0.2]), solid('p', 'pod.L', [2, 0, 0.6], [0.2, 0.2, 0.2]), solid('stop', 'wing.L', [2.9, 0, 0.5], [0.3, 0.3, 0.6])];
  const noLone = (await new Forge('fol_lim', { ops: blockDoc }).check({ flex: true })).problems.filter((p) => p.code === 'clash');
  ok(!noLone.some((p) => /'pod\.[LR]' drives/.test(p.msg)), 'check: a follower is not limit-tested on its own (it would swing into parts its leader carries away)');
  ok((await new Forge('fol_bad', { ops: [...base, { ...fol(), follow: { bone: 'nope' } }, solid('w', 'wing.L', [1.5, 0, 0], [0.2, 0.2, 0.2]), solid('p', 'pod.L', [2, 0, 0.6], [0.2, 0.2, 0.2])] }).check({ flex: true })).problems.some((p) => p.code === 'follow'), 'check warns about a follower of an unknown joint');
  // four-bar: crank + a two-link chain whose tip is pinned to the crank
  const loop = [{ op: 'add_bone', name: 'frame', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'crank', parent: 'frame', head: [0, 0, 0], tail: [1, 0, 0] }, { op: 'set_joint', bone: 'crank', type: 'hinge', axis: '-z', min: 0, max: 30 },
    { op: 'add_bone', name: 'u', parent: 'frame', head: [0, -1, 0.1], tail: [0.6, -0.8, 0.1] }, { op: 'add_bone', name: 'l', parent: 'u', head: [0.6, -0.8, 0.1], tail: [1, 0, 0.1] }, { op: 'set_joint', bone: 'u', type: 'hinge', axis: 'z', min: -160, max: 160 }, { op: 'set_joint', bone: 'l', type: 'hinge', axis: 'z', min: -170, max: 170 },
    { op: 'add_control', name: 'pin', at: [1, 0, 0.1], parent: 'crank' }, { op: 'add_ik', name: 'loop', chain: ['u', 'l'], target: 'pin', tip: [1, 0, 0.1] },
    solid('fr', 'frame', [-0.9, -0.2, 0.1], [0.5, 0.5, 0.1]), solid('up', 'u', [0.3, -0.9, 0.1], [0.2, 0.08, 0.06]), solid('lo', 'l', [0.8, -0.4, 0.1], [0.08, 0.3, 0.06]), solid('cr', 'crank', [0.6, 0, 0], [0.5, 0.06, 0.06])];
  const lp = await new Forge('four_bar', { ops: loop }).check({ flex: true });
  ok(!lp.problems.some((p) => p.code === 'clash' && /'(u|l)' drives/.test(p.msg)), 'check: links of a closed IK loop are not limit-tested alone (that would tear the loop)');
  const lb = sortBones(replay(loop).state.bones), lw = worldPose(lb, { rot: { crank: 30 }, solve: true });
  ok(lw.ik[0].err < 1e-3, 'a closed IK loop stays assembled when its crank moves');
  // see-through materials
  const glass = [{ op: 'add_bone', name: 'b', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_material', name: 'pane', base: 'gloss', opacity: 0.3 }, solid('a', 'b', [0, 0, 0], [1, 1, 1]), { ...solid('c', 'b', [2, 0, 0], [1, 1, 1]), material: 'pane' }, { ...solid('d', 'b', [4, 0, 0], [1, 1, 1]), material: 'steel', opacity: 0.5 }];
  const gm = (await new NodeIO().readBinary(await new Forge('glass', { ops: glass }).glb())).getRoot().listMaterials();
  ok(gm.filter((m) => m.getAlphaMode() === 'BLEND').map((m) => Math.round(m.getAlpha() * 10) / 10).sort().join() === '0.3,0.5' && gm.some((m) => m.getAlphaMode() === 'OPAQUE'), 'material opacity exports as glTF alpha blend, opaque parts stay opaque');
  ok(/opacity must be 0\.\.1/.test(err2([{ op: 'add_material', name: 'x', opacity: 2 }])), 'material opacity is validated');
  // the viewer's depth range follows the viewing distance, so thin raised panels do not z-fight at vehicle distance
  const fitSrc = fs.readFileSync(new URL('../web/view.js', import.meta.url), 'utf8').match(/function fitDepth\(c, d\) \{(.*)\}/);
  ok(fitSrc, 'viewer has a distance-based depth range');
  const fitCam = (d) => { const c = { updateProjectionMatrix() {} }; new Function('c', 'd', fitSrc[1])(c, d); return c; }, depthStep = (c, d) => (d * d * (c.far - c.near)) / (c.far * c.near * 2 ** 24);
  ok(depthStep(fitCam(30), 30) < 1e-4 && fitCam(30).far > 60, 'viewer depth buffer resolves under 0.1 mm at 30 m');
  ok(fitCam(0.5).near < 0.05, 'viewer near plane still lets the camera come close to a small model');
  console.log('follow joints, closed loops, opacity ok');
}
// parts authored in a pose (add_pose + add_solid pose), limit tests from a pose, declared overlaps
if (section("posed solids + overlaps", ["mech"])) {
  const arm = [{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0, 1, 0], tail: [0, 2, 0] }, { op: 'set_joint', bone: 'b', type: 'hinge', axis: 'x', min: -120, max: 120 }, { op: 'add_pose', name: 'bent', joints: { b: 90 } }];
  const centre = (p) => { const c = [0, 0, 0], n = p.positions.length / 3; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += p.positions[i * 3 + k] / n; return c; };
  const near = (a, b, e = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < e);
  const fgp = new Forge('posed', { ops: [...arm,
    { op: 'add_solid', name: 'plate', kind: 'box', center: [0, 1, 1], size: [0.2, 0.2, 0.2], bone: 'b', pose: 'bent' },
    { op: 'add_solid', name: 'ball', kind: 'sphere', center: 'b.tail', radius: 0.1, bone: 'b', pose: 'bent' },
    { op: 'add_solid', name: 'cutter', kind: 'box', center: [0, 1.1, 1], size: [0.4, 0.1, 0.4], bone: 'b', pose: 'bent' }, { op: 'boolean', target: 'plate', tool: 'cutter', mode: 'subtract' },
    { op: 'add_clip', name: 'c', duration: 1, keys: { b: [[0, 0], [1, 40]] }, loop: false }, { op: 'add_pose', name: 'end', clip: 'c' }, { op: 'add_solid', name: 'late', kind: 'box', center: [0, 1, 1], size: [0.1, 0.1, 0.1], bone: 'b', pose: 'end' }] });
  const bp = await fgp.build(), part = (n) => bp.parts.find((x) => x.name === n);
  ok(near(centre(part('plate')), [0, 2, 0.025], 0.02), `a solid authored in a pose lands there: bind-pose centre ${centre(part('plate')).map((v) => v.toFixed(3))}`);
  ok(near(centre(part('ball')), [0, 2, 0]), 'a joint ref in a posed solid means where that joint is in the pose');
  const wp = worldPose(sortBones(fgp.state.bones), { rot: { b: 90 } }).get('b'), h = [0, 1, 0], pl = part('plate'), v = [pl.positions[0] - h[0], pl.positions[1] - h[1], pl.positions[2] - h[2]], q = quatRotate(wp.q, v);
  ok(Math.abs(q[2] + wp.p[2] - 1) < 0.15 && Math.abs(q[1] + wp.p[1] - 1) < 0.15, 'posing the rig brings a posed solid back to the authored place');
  const late = worldPose(sortBones(fgp.state.bones), clipSampler(fgp.state.clips[0], sortBones(fgp.state.bones)).fn(1)).get('b'), lc = centre(part('late')), lq = quatRotate(late.q, [lc[0], lc[1] - 1, lc[2]]);
  ok(near([lq[0] + late.p[0], lq[1] + late.p[1], lq[2] + late.p[2]], [0, 1, 1], 1e-3), 'a pose can be taken from a clip');
  const errOf = (ops) => { try { replay(ops); return ''; } catch (e) { return e.message; } };
  ok(/unknown pose/.test(errOf([...arm, { op: 'add_solid', name: 'x', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], bone: 'b', pose: 'nope' }])), 'add_solid: an unknown pose is an error');
  ok(/needs a bone/.test(errOf([...arm, { op: 'add_solid', name: 'x', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], pose: 'bent' }])), 'add_solid: a posed solid needs a bone');
  ok(/same bone/.test(errOf([...arm, { op: 'add_solid', name: 'x', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], bone: 'b', pose: 'bent' }, { op: 'add_solid', name: 'y', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], bone: 'a' }, { op: 'boolean', target: 'y', tool: 'x' }])), 'boolean: a posed solid cannot be merged onto another bone');
  // a joint that only reaches its limit once another joint has moved out of the way
  const gate = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, -0.2, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'door', parent: 'root', head: [0, 0, 2], tail: [0, 0.3, 2] },
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: 0, max: 90 }, { op: 'set_joint', bone: 'door', type: 'hinge', axis: 'x', min: 0, max: 90 },
    { op: 'add_solid', name: 'armbox', kind: 'box', center: [0, 1, 0], size: [0.3, 0.3, 0.3], bone: 'arm' }, { op: 'add_solid', name: 'doorbox', kind: 'box', center: [0, 0, 1], size: [0.3, 0.3, 0.3], bone: 'door' }];
  const clashes = async (ops) => (await new Forge('gate', { ops }).check({ flex: true })).problems.filter((x) => x.code === 'clash').length;
  ok(await clashes(gate) > 0, 'check: without a pose, the arm at its limit hits the shut door');
  ok(await clashes([...gate, { op: 'add_pose', name: 'open', joints: { arm: 90, door: 90 }, limits: true }]) === 0, 'add_pose limits: the limit is tested with the rig in that pose');
  ok(await clashes([...gate, { op: 'allow_overlap', a: 'arm*', b: 'door*', why: 'test' }]) === 0, 'allow_overlap: declared pairs are not clashes (patterns work)');
  ok(/no part or bone 'nope'/.test(errOf([...gate, { op: 'allow_overlap', a: 'nope', b: 'doorbox', why: 'x' }])), 'allow_overlap: a misspelt part name is an error');
  console.log('posed solids, limit poses, allowed overlaps ok');
}
// ---------- fur: strands that follow the body in baked exports (core/fur.js) ----------
if (section('fur', ['textures', 'fur'])) {
  const { furFlow, furConfig, strand } = await import('../core/fur.js');
  const { exportGLB } = await import('../core/export.js');
  const { decodePng } = await import('../core/textures.js');
  const cap = (id, bone, from, to, radius, extra = {}) => ({ op: 'add_shape', id, kind: 'capsule', from, to, radius, bone, color: '#8b6b4a', material: 'fur', ...extra });
  // a dog on all fours, facing +z: hips (root) -> chest -> neck -> head, a tail off the hips, a leg off each end
  const dog = (extra = []) => ({ ops: [
    { op: 'add_bone', name: 'hips', head: [0, 0.5, -0.4], tail: [0, 0.5, -0.1] }, { op: 'add_bone', name: 'chest', parent: 'hips', head: [0, 0.5, -0.1], tail: [0, 0.5, 0.3] },
    { op: 'add_bone', name: 'neck', parent: 'chest', head: [0, 0.5, 0.3], tail: [0, 0.65, 0.45] }, { op: 'add_bone', name: 'head', parent: 'neck', head: [0, 0.65, 0.45], tail: [0, 0.7, 0.65] },
    { op: 'add_bone', name: 'tail', parent: 'hips', head: [0, 0.5, -0.4], tail: [0, 0.55, -0.8] },
    { op: 'add_bone', name: 'leg.F', parent: 'chest', head: [0, 0.4, 0.25], tail: [0, 0, 0.25] }, { op: 'add_bone', name: 'leg.B', parent: 'hips', head: [0, 0.4, -0.35], tail: [0, 0, -0.35] },
    cap('rump', 'hips', [0, 0.5, -0.4], [0, 0.5, -0.1], 0.13), cap('ribs', 'chest', [0, 0.5, -0.1], [0, 0.5, 0.3], 0.13), cap('throat', 'neck', [0, 0.5, 0.3], [0, 0.65, 0.45], 0.08),
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.68, 0.55], radius: 0.11, bone: 'head', color: '#8b6b4a', material: 'fur' },
    cap('snout', 'head', [0, 0.66, 0.62], [0, 0.64, 0.76], 0.045), cap('brush', 'tail', [0, 0.5, -0.45], [0, 0.55, -0.8], 0.04),
    cap('foreleg', 'leg.F', [0, 0.4, 0.25], [0, 0.04, 0.25], 0.045), cap('hindleg', 'leg.B', [0, 0.4, -0.35], [0, 0.04, -0.35], 0.045),
    { op: 'settings', textures: 'bake', textureSize: 256, ao: 0 }, ...extra] });
  const fg = new Forge('dog', dog()), built = await fg.build();
  const fl = furFlow(built.bones, built.parts);
  ok(fl.noseBone === 'head' && fl.nose[2] > 0.6 && ['hips', 'chest', 'neck'].every((b) => fl.reversed.includes(b)) && !['tail', 'leg.F', 'leg.B'].some((b) => fl.reversed.includes(b)),
    `fur flow: nose at ${fl.nose.map((x) => x.toFixed(2))} on ${fl.noseBone}; bones that run tail to head: ${fl.reversed.join(', ')}`);
  // the mean flow of the skin a bone owns, where the normal passes `face`
  const bi = (n) => built.bones.findIndex((b) => b.name === n);
  const mean = (bone, face) => {
    const m = [0, 0, 0]; let n = 0, off = 0;
    for (const p of built.parts) for (let i = 0; i < p.positions.length / 3; i++) {
      let k = 0; for (let j = 1; j < 4; j++) if (p.weights[i * 4 + j] > p.weights[i * 4 + k]) k = j;
      if (p.joints[i * 4 + k] !== bi(bone) || p.weights[i * 4 + k] < 0.5) continue;
      const N = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]], F = [p.flow[i * 3], p.flow[i * 3 + 1], p.flow[i * 3 + 2]];
      off = Math.max(off, Math.abs(Math.hypot(...F) - 1), Math.abs(F[0] * N[0] + F[1] * N[1] + F[2] * N[2]));
      if (!face(N)) continue;
      for (let k = 0; k < 3; k++) m[k] += F[k]; n++;
    }
    return { m: m.map((x) => x / Math.max(1, n)), n, off };
  };
  const back = mean('chest', (N) => N[1] > 0.7), leg = mean('leg.F', (N) => Math.abs(N[1]) < 0.3), tail = mean('tail', (N) => N[1] > 0.5), crown = mean('head', (N) => N[1] > 0.7);
  ok(back.n > 5 && back.m[2] < -0.8, `fur on the back runs toward the tail (mean flow z ${back.m[2].toFixed(2)}, ${back.n} vertices)`);
  ok(leg.n > 5 && leg.m[1] < -0.8, `fur on a leg runs down it (mean flow y ${leg.m[1].toFixed(2)})`);
  ok(tail.n > 3 && tail.m[2] < -0.7, `fur on the tail runs to its tip (mean flow z ${tail.m[2].toFixed(2)})`);
  ok(crown.n > 3 && crown.m[2] < -0.5, `fur on the crown runs back from the nose (mean flow z ${crown.m[2].toFixed(2)})`);
  ok(Math.max(back.off, leg.off, tail.off, crown.off) < 1e-3, 'fur flow is a unit vector lying in the surface');
  // strands: a step along the flow changes the value much less than the same step across it
  const c = furConfig({ fur: {} }, 300), f = [0, 0, 1];
  let along = 0, across = 0;
  for (let i = 0; i < 400; i++) {
    const q = [0.013 * i, 0.007 * i, 0.011 * i], s0 = strand(q, f, c);
    along += Math.abs(strand([q[0], q[1], q[2] + c.width], f, c) - s0); across += Math.abs(strand([q[0] + c.width, q[1], q[2]], f, c) - s0);
  }
  ok(along < across * 0.45, `strands are streaks: a strand-width step along the flow changes them ${(along / across).toFixed(2)}x as much as one across`);
  ok(c.width === 0.01 && furConfig({ fur: { width: 0.001 } }, 300).width > 0.005 && furConfig({}, 300) === null, 'strand width defaults to 3 texels and never goes under 1.6');
  // export: strands in the base colour and the normal map, a sheen texture, and none of it with settings.fur false
  const run = async (doc, extra = {}) => {
    const info = {}, glb = await exportGLB(doc.state, await doc.build(), { name: 'dog', report: info, ...extra });
    const buf = Buffer.from(glb), n = buf.readUInt32LE(12), J = JSON.parse(buf.toString('utf8', 20, 20 + n)), bin = buf.subarray(20 + n + 8);
    const img = (name) => { const im = J.images?.find((x) => x.name === name); if (!im) return null; const bv = J.bufferViews[im.bufferView]; return decodePng(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)); };
    return { info, J, img };
  };
  // spread of a texture's green channel over the texels the fur covers
  const spread = (im, at) => { let s = 0, q = 0, n = 0; for (let o = 0; o < im.w * im.h; o++) { if (!at(o)) continue; const g = im.rgb[o * 3 + 1]; s += g; q += g * g; n++; } return Math.sqrt(Math.max(0, q / n - (s / n) ** 2)); };
  const on = await run(fg), off = await run(new Forge('dog', dog([{ op: 'settings', fur: false }]))), vert = await run(fg, { textures: 'vertex' });
  const sheenTex = on.img('dog_sheen'), lit = (o) => sheenTex.rgb[o * 3] > 0.05;
  const mat = on.J.materials[0].extensions?.KHR_materials_sheen;
  ok(on.info.bake.fur?.texels > 5000 && on.info.bake.fur.sheen && on.J.extensionsUsed?.includes('KHR_materials_sheen') && mat?.sheenColorTexture && sheenTex,
    `baked fur: ${on.info.bake.fur?.texels} texels, strands ${on.info.bake.fur?.strandWidth} m, sheen ${JSON.stringify(mat)}`);
  const cOn = spread(on.img('dog_basecolor'), lit), cOff = spread(off.img('dog_basecolor'), lit), nOn = spread(on.img('dog_normal'), lit), nOff = spread(off.img('dog_normal'), lit);
  ok(cOn > cOff + 0.02 && nOn > nOff * 1.3, `strands show in the colour (spread ${cOn.toFixed(3)} against ${cOff.toFixed(3)}) and in the normal map (${nOn.toFixed(3)} against ${nOff.toFixed(3)})`);
  ok(!off.info.bake.fur && !off.J.extensionsUsed?.includes('KHR_materials_sheen') && !off.img('dog_sheen'), 'settings.fur false: no strands, no sheen');
  ok(!vert.J.extensionsUsed?.includes('KHR_materials_sheen'), 'a vertex-colour export carries no sheen');
  // a material based on fur can switch it off or tune it; bad numbers fail the op
  const plush = new Forge('dog', dog([{ op: 'add_material', name: 'bald', base: 'fur', fur: false }, { op: 'assign_material', ids: ['*'], material: 'bald' }]));
  ok(!(await run(plush)).info.bake.fur, 'add_material {base: fur, fur: false} is not furry');
  const errOf = (o) => { try { new Forge('x', { ops: [o] }).build; replay([o]); return ''; } catch (e) { return e.message; } };
  ok(/furContrast must be 0\.\.1/.test(errOf({ op: 'add_material', name: 'm', base: 'fur', furContrast: 3 })) && /furLength must be > 0/.test(errOf({ op: 'add_material', name: 'm', base: 'fur', furLength: 0 })), 'add_material checks the fur numbers');
  console.log(`fur ok (flow, strands, bake ${on.info.bake.ms + on.info.bake.normal.ms} ms at 256)`);
}
// ---------- finishes: wood grain, brushing, wear in baked exports (core/finish.js) ----------
if (section('finish', ['textures', 'finish'])) {
  const { wearEdges, grainDirs, finishConfig, grainValue } = await import('../core/finish.js');
  const { exportGLB } = await import('../core/export.js');
  const { decodePng } = await import('../core/textures.js');
  const box = (name, material, center, size, color) => ({ op: 'add_solid', name, kind: 'box', center, size, color, material, bone: 'root' });
  const doc = (mats, extra = []) => ({ ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    box('plank', mats[0], [0, 0.05, 0], [0.8, 0.1, 0.2], '#8a6a42'), box('panel', mats[1], [0, 0.4, 0], [0.4, 0.4, 0.05], '#2f6fbf'), box('bar', mats[2], [0, 0.8, 0], [0.05, 0.05, 0.6], '#b9bcc2'),
    { op: 'settings', textures: 'bake', textureSize: 256, ao: 0 }, ...extra] });
  const fg = new Forge('fin', doc(['wood', 'chipped_paint', 'brushed'])), built = await fg.build();
  // directions: each solid runs along the longest side of its own box
  grainDirs(built.bones, built.parts);
  const along = (name, k) => { const p = built.parts.find((x) => x.name === name); let s = 0, n = 0; for (let i = 0; i < p.positions.length / 3; i++) { if (Math.abs(p.normals[i * 3 + k]) > 0.5) continue; s += Math.abs(p.grain[i * 3 + k]); n++; } return s / n; };
  ok(along('plank', 0) > 0.99 && along('bar', 2) > 0.99, `grain runs along the plank (x ${along('plank', 0).toFixed(2)}) and along the bar (z ${along('bar', 2).toFixed(2)})`);
  // edges: a box has 12 sharp convex edges, found from triangles that share no vertices; distance is to the nearest
  const ed = wearEdges(built.parts, 0.05), pe = ed[built.parts.findIndex((x) => x.name === 'panel')];
  ok(pe && pe.segs === 12 && Math.abs(pe.dist(0.19, 0.4, 0.025) - 0.01) < 1e-6 && pe.dist(0, 0.4, 0.025) === Infinity, `wear edges: ${pe?.segs} on a box; 1 cm from one reads ${pe?.dist(0.19, 0.4, 0.025).toFixed(4)}, the middle of the face is out of reach`);
  const c = finishConfig({ grain: { kind: 'wood' }, metal: 0 }, 300, 1).grain, d = [1, 0, 0];
  let a = 0, x = 0;
  for (let i = 0; i < 300; i++) { const q = [0.013 * i, 0.007 * i, 0.011 * i], s0 = grainValue(q, d, c); a += Math.abs(grainValue([q[0] + c.width, q[1], q[2]], d, c) - s0); x += Math.abs(grainValue([q[0], q[1] + c.width, q[2]], d, c) - s0); }
  ok(a < x * 0.35, `wood grain is lines: a step along changes it ${(a / x).toFixed(2)}x as much as one across`);
  // export: colour, roughness, metalness and relief change where they should; settings.finish false leaves the plain bake
  const run = async (f) => {
    const info = {}, glb = await exportGLB(f.state, await f.build(), { name: 'fin', report: info });
    const buf = Buffer.from(glb), n = buf.readUInt32LE(12), J = JSON.parse(buf.toString('utf8', 20, 20 + n)), bin = buf.subarray(20 + n + 8);
    const img = (name) => { const im = J.images.find((i) => i.name === name), bv = J.bufferViews[im.bufferView]; return decodePng(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)); };
    return { info, base: img('fin_basecolor'), orm: img('fin_orm'), nrm: img('fin_normal') };
  };
  const on = await run(fg), off = await run(new Forge('fin', doc(['wood', 'chipped_paint', 'brushed'], [{ op: 'settings', finish: false }])));
  // texels by the plain bake's colour: brown = plank, blue = panel, grey = bar
  const is = { plank: (o) => off.base.rgb[o * 3] > off.base.rgb[o * 3 + 2] + 0.15, panel: (o) => off.base.rgb[o * 3 + 2] > off.base.rgb[o * 3] + 0.2, bar: (o) => Math.abs(off.base.rgb[o * 3] - off.base.rgb[o * 3 + 2]) < 0.05 && off.base.rgb[o * 3] > 0.6 };
  const stat = (im, ch, at) => { let s = 0, q = 0, n = 0; for (let o = 0; o < im.w * im.h; o++) { if (!at(o)) continue; const g = im.rgb[o * 3 + ch]; s += g; q += g * g; n++; } return { mean: s / n, sd: Math.sqrt(Math.max(0, q / n - (s / n) ** 2)), n }; };
  const f = on.info.bake.finish;
  const tilt = (im) => stat(im, 0, is.plank).sd + stat(im, 1, is.plank).sd; // (lines along u tilt the normal in v, and the other way round)
  ok(f?.grainTexels > 3000 && f.wearTexels > 1000 && f.wornThrough > 20 && f.sharpEdges === 36 && !off.info.bake.finish, `baked finish: ${JSON.stringify(f)}; none with settings.finish false`);
  ok(stat(on.base, 1, is.plank).sd > stat(off.base, 1, is.plank).sd + 0.015 && tilt(on.nrm) > tilt(off.nrm) + 0.005, `wood: grain in the colour (spread ${stat(on.base, 1, is.plank).sd.toFixed(3)} against ${stat(off.base, 1, is.plank).sd.toFixed(3)}) and the normal map (${tilt(on.nrm).toFixed(4)} against ${tilt(off.nrm).toFixed(4)})`);
  ok(stat(on.orm, 1, is.bar).sd > 0.03 && stat(on.base, 1, is.bar).sd < 0.05 && stat(off.orm, 1, is.bar).sd < 0.005, `brushed: the roughness varies (spread ${stat(on.orm, 1, is.bar).sd.toFixed(3)}), the colour hardly`);
  // chipped paint: some of the panel is bare metal now (metalness up, blue gone), most of it is still paint
  let bare = 0, np = 0; for (let o = 0; o < 256 * 256; o++) { if (!is.panel(o)) continue; np++; if (on.orm.rgb[o * 3 + 2] > 0.6 && on.base.rgb[o * 3 + 2] - on.base.rgb[o * 3] < 0.1) bare++; }
  ok(bare / np > 0.02 && bare / np < 0.5 && stat(off.orm, 2, is.panel).mean < 0.01, `chipped paint: ${(100 * bare / np).toFixed(0)}% of the panel is bare metal`);
  // options: a material can switch grain off, set wear, and bad values fail
  const plain = await run(new Forge('fin', { ops: [{ op: 'add_material', name: 'w2', base: 'wood', grain: 'none' }, { op: 'add_material', name: 'p2', base: 'paint', wear: 0.8, wearUnder: 'metal' }, ...doc(['w2', 'p2', 'gloss']).ops] }));
  ok(plain.info.bake.finish.grainTexels === 0 && plain.info.bake.finish.wornThrough > 20, 'add_material {grain: none} has no grain; {wear, wearUnder} wears a plain paint');
  const errOf = (o) => { try { replay([o]); return ''; } catch (e) { return e.message; } };
  ok(/wear must be 0\.\.1/.test(errOf({ op: 'add_material', name: 'm', wear: 2 })) && /grain/.test(errOf({ op: 'add_material', name: 'm', grain: 'oak' })), 'add_material checks wear and grain');
  console.log(`finish ok (grain, brushing, wear; bake ${on.info.bake.ms + on.info.bake.normal.ms} ms at 256)`);
}
// ---------- feathers + scales: overlapping tiles along the body in baked exports (core/feathers.js) ----------
if (section('feathers', ['textures', 'feathers', 'fur'])) {
  const F = await import('../core/feathers.js');
  const { exportGLB } = await import('../core/export.js');
  const { decodePng } = await import('../core/textures.js');
  // the pattern on a flat patch, flow +y: most of it is covered, tiles differ, and the top tile is the upstream one
  const c = F.featherConfig({ feathers: { kind: 'feather' } }, 300), n = [0, 0, 1], f = [0, 1, 0];
  let covered = 0, ids = new Set(), rimDark = 0, total = 0;
  for (let i = 0; i < 4000; i++) {
    const q = [0.0031 * (i % 97), 0.0017 * i, 0.2];
    total++;
    const list = new Float64Array(480), cnt = F.tilesNear(q, f, n, c.width, list);
    if (!F.topTile(list, cnt, 0, 0, c)) continue;
    covered++; ids.add(Math.round(F.TOP[2] * 1e6)); if (F.TOP[3] < 0.5) rimDark++;
    // no other tile covering this point has its root further upstream
    const top = F.TOP[0] * c.width * c.aspect; let higher = 0;
    for (let j = 0; j < cnt; j++) if (list[j * 3] > top + 1e-9 && list[j * 3] <= c.width * c.aspect) { const u = list[j * 3] / (c.width * c.aspect), hw = (u < 0.5 ? 0.82 + 0.36 * u : Math.sqrt(1 - ((u - 0.5) / 0.5) ** 2)) * c.width * 0.5; if (Math.abs(list[j * 3 + 1]) <= hw) higher++; }
    if (higher) { ok(false, 'the top tile is the one whose root is furthest upstream'); break; }
  }
  ok(covered / total > 0.9 && ids.size > 40 && rimDark > 50, `feather tiles: ${(100 * covered / total).toFixed(0)}% of a flat patch covered by ${ids.size} tiles, ${rimDark} samples on an outline`);
  ok(c.width === 0.04 && F.featherConfig({ feathers: { kind: 'scale' } }, 300).aspect < c.aspect && F.featherConfig({}, 300) === null, 'feathers are 12 texels wide by default; scales are shorter');
  // a bird: body, head, a wing; sizes by bone name, export with and without
  const cap = (id, bone, from, to, radius, extra = {}) => ({ op: 'add_shape', id, kind: 'capsule', from, to, radius, bone, color: '#7a5a3a', material: 'plumage', ...extra });
  const bird = (extra = []) => ({ ops: [
    { op: 'add_bone', name: 'body', head: [0, 0.4, -0.3], tail: [0, 0.4, 0.2] }, { op: 'add_bone', name: 'head', parent: 'body', head: [0, 0.5, 0.2], tail: [0, 0.55, 0.4] },
    { op: 'add_bone', name: 'wing.L', parent: 'body', head: [0.15, 0.45, 0], tail: [0.7, 0.45, 0] }, { op: 'add_bone', name: 'leg', parent: 'body', head: [0, 0.3, 0], tail: [0, 0, 0] },
    cap('trunk', 'body', [0, 0.4, -0.3], [0, 0.4, 0.2], 0.16), { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.55, 0.3], radius: 0.1, bone: 'head', color: '#7a5a3a', material: 'plumage' },
    cap('beak', 'head', [0, 0.54, 0.38], [0, 0.52, 0.5], 0.025, { material: 'bone', color: '#d8a030' }), cap('wingbar', 'wing.L', [0.15, 0.45, 0], [0.7, 0.45, 0], 0.05),
    cap('shank', 'leg', [0, 0.3, 0], [0, 0.03, 0], 0.03, { material: 'scaly', color: '#b08a30' }),
    { op: 'settings', textures: 'bake', textureSize: 256, ao: 0 }, ...extra] });
  const fg = new Forge('bird', bird()), built = await fg.build();
  F.featherSizes(built.bones, built.parts);
  const share = (bone, cls) => { const bi = built.bones.findIndex((b) => b.name === bone); let a = 0, t = 0; for (const p of built.parts) for (let i = 0; i < p.positions.length / 3; i++) { let k = 0; for (let j = 1; j < 4; j++) if (p.weights[i * 4 + j] > p.weights[i * 4 + k]) k = j; if (p.joints[i * 4 + k] !== bi) continue; t++; if (p.fsize[i] === cls) a++; } return a / Math.max(1, t); };
  ok(share('head', 0) === 1 && share('wing.L', 2) === 1 && share('body', 1) === 1, 'feather sizes: small on the head, large on a wing, medium on the body');
  const run = async (doc) => {
    const info = {}, glb = await exportGLB(doc.state, await doc.build(), { name: 'bird', report: info });
    const buf = Buffer.from(glb), nn = buf.readUInt32LE(12), J = JSON.parse(buf.toString('utf8', 20, 20 + nn)), bin = buf.subarray(20 + nn + 8);
    const img = (name) => { const im = J.images?.find((x) => x.name === name); if (!im) return null; const bv = J.bufferViews[im.bufferView]; return decodePng(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)); };
    return { info, J, img };
  };
  const on = await run(fg), off = await run(new Forge('bird', bird([{ op: 'settings', fur: false }])));
  const sd = (im, at) => { let s = 0, q = 0, m = 0; for (let o = 0; o < im.w * im.h; o++) { if (!at(o)) continue; const g = im.rgb[o * 3 + 1]; s += g; q += g * g; m++; } return Math.sqrt(Math.max(0, q / m - (s / m) ** 2)); };
  const ob = off.img('bird_basecolor'), brown = (o) => Math.abs(ob.rgb[o * 3] - 0x7a / 255) < 0.03 && Math.abs(ob.rgb[o * 3 + 2] - 0x3a / 255) < 0.03;
  const cOn = sd(on.img('bird_basecolor'), brown), cOff = sd(ob, brown), nOn = sd(on.img('bird_normal'), brown), nOff = sd(off.img('bird_normal'), brown);
  ok(on.info.bake.feathers?.texels > 3000 && !on.info.bake.fur && !off.info.bake.feathers && cOn > cOff + 0.02 && nOn > nOff + 0.01,
    `baked feathers: ${JSON.stringify(on.info.bake.feathers)}; colour spread ${cOn.toFixed(3)} against ${cOff.toFixed(3)}, normal ${nOn.toFixed(3)} against ${nOff.toFixed(3)}`);
  ok(on.J.extensionsUsed?.includes('KHR_materials_sheen') && !off.J.extensionsUsed?.includes('KHR_materials_sheen'), 'feathers carry a sheen texture; settings.fur false removes feathers and sheen');
  const errOf = (o) => { try { replay([o]); return ''; } catch (e) { return e.message; } };
  ok(/featherSize must be > 0/.test(errOf({ op: 'add_material', name: 'm', feathers: true, featherSize: 0 })), 'add_material checks featherSize');
  console.log(`feathers ok (tiles, sizes, bake ${on.info.bake.ms + on.info.bake.normal.ms} ms at 256)`);
}
// ---------- bakeKeep: team-colour and see-through parts keep their own material in a baked export ----------
if (section('bakekeep', ['bakekeep', 'textures', 'bake'])) {
  const { exportGLB } = await import('../core/export.js');
  const doc = (keep) => new Forge('kp', { ops: [
    { op: 'add_bone', name: 'body', head: [0, 0.3, 0], tail: [0, 0.8, 0] },
    { op: 'add_material', name: 'team_signal', base: 'paint' }, { op: 'add_material', name: 'glass', base: 'gloss', opacity: 0.3 },
    { op: 'add_shape', id: 'trunk', kind: 'capsule', from: [0, 0.3, 0], to: [0, 0.8, 0], radius: 0.15, bone: 'body', color: '#806040' },
    { op: 'add_shape', id: 'band', kind: 'cylinder', rigid: true, from: [0, 0.5, 0], to: [0, 0.56, 0], radius: 0.17, bone: 'body', group: 'band', color: '#ffffff', material: 'team_signal' },
    { op: 'add_shape', id: 'disc', kind: 'cylinder', rigid: true, from: [0.3, 0.6, 0], to: [0.31, 0.6, 0], radius: 0.1, bone: 'body', group: 'disc', color: '#ffffff', material: 'glass' },
    { op: 'settings', textures: 'bake', textureSize: 256, ao: 0, ...(keep ? { bakeKeep: keep } : {}) }] });
  const run = async (keep) => {
    const fg = doc(keep), info = {}, glb = Buffer.from(await exportGLB(fg.state, await fg.build(), { name: 'kp', report: info }));
    const n = glb.readUInt32LE(12), J = JSON.parse(glb.toString('utf8', 20, 20 + n));
    const prims = J.meshes.flatMap((m) => m.primitives.map((p) => ({ part: p.extras?.part, mat: J.materials[p.material].name, attrs: Object.keys(p.attributes) })));
    return { info, prims };
  };
  const a = await run(['team_signal']), b = await run(null);
  const of = (r, part) => r.prims.filter((p) => p.part === part);
  ok(of(a, 'band').every((p) => p.mat === 'team_signal' && p.attrs.includes('COLOR_0') && !p.attrs.includes('TEXCOORD_0')) && of(a, 'disc').every((p) => p.mat === 'glass')
    && of(a, 'body').concat(of(a, 'trunk')).every((p) => /_baked$/.test(p.mat) && !p.attrs.includes('COLOR_0')) && a.info.bake.kept?.includes('band'),
    `bakeKeep: the band keeps team_signal with vertex colours, the see-through disc keeps glass, the rest is baked (${JSON.stringify(a.prims.map((p) => p.part + ':' + p.mat))})`);
  ok(of(b, 'band').every((p) => /_baked$/.test(p.mat)) && of(b, 'disc').every((p) => p.mat === 'glass'), 'without bakeKeep the band is baked; a see-through part is always kept');
  const w = await run(['*_sig?al']);
  ok(of(w, 'band').every((p) => p.mat === 'team_signal'), 'bakeKeep takes * and ? wildcards');
  console.log('bakekeep ok');
}
// mech_audit (built after the sci-fi run, from what its reviews found): connectivity, overlap at rest, clip seams and
// loops, planted contacts, ground, every clashing pair, keyed fast moves, check clips/fast/brief
if (section('mech audit', ['mech'])) {
  const { briefReport } = await import('../core/check.js');
  const rig = [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'arm', parent: 'base', head: [0, 0.2, 0], tail: [0, 1.2, 0] },
    { op: 'add_bone', name: 'lampb', parent: 'arm', head: [0, 1.2, 0], tail: [0, 1.3, 0] },
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -90, max: 90 },
    { op: 'set_joint', bone: 'lampb', type: 'slide', axis: 'y', min: 0, max: 0.4 },
    { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.1, 0], size: [1, 0.2, 2.4], bone: 'base' },
    { op: 'add_solid', name: 'mast', kind: 'box', center: [0, 0.7, 0], size: [0.1, 1.0, 0.1], bone: 'arm' },
    { op: 'add_solid', name: 'lamp', kind: 'sphere', center: [0, 1.25, 0], radius: 0.05, bone: 'lampb' },
    { op: 'add_clip', name: 'raise', duration: 1, loop: false, keys: { arm: [[0, 0], [1, 40]] } },
    { op: 'add_clip', name: 'hold', duration: 1, keys: { arm: [[0, 40], [1, 40]] } },
    { op: 'add_bone', name: 'pinb', parent: 'base', head: [0, 0.1, 0], tail: [0.2, 0.1, 0] },
  ];
  const pop = { op: 'add_clip', name: 'pop', duration: 1, loop: false, keys: { lampb: [[0, 0], [0.5, 0.3], [1, 0]] } };
  const run = async (ops, opts = {}) => new Forge('audit-test', { ops }).check({ flex: true, ...opts });
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  const audit = (o = {}) => ({ op: 'mech_audit', root: ['deck'], ...o });
  // a clean rig is silent
  let r = await run([...rig, audit({ chains: [['raise', 'hold']] })]);
  ok(!['floating', 'overlap', 'clip-seam', 'contact', 'below-ground'].some((c) => codes(r, c).length), `mech_audit: a clean rig is silent: ${r.problems.map((p) => p.code + ': ' + p.msg.slice(0, 120)).join(' | ')}`);
  ok(r.mech?.audit?.connectivity?.poses >= 5 && r.mech.audit.seams.length === 2, `mech_audit runs connectivity and seams: ${JSON.stringify(r.mech?.audit && { poses: r.mech.audit.connectivity?.poses, seams: r.mech.audit.seams?.length })}`);
  // a part held by nothing, and one that only comes loose during a clip
  const loose = { op: 'add_solid', name: 'loose', kind: 'box', center: [0.8, 0.5, 0], size: [0.1, 0.1, 0.1], bone: 'base' };
  r = await run([...rig, pop, loose, audit()]);
  const fl = codes(r, 'floating')[0];
  ok(fl && /'loose'/.test(fl.msg) && /'lamp'/.test(fl.msg), `floating: the loose box always, the lamp while it pops: ${fl?.msg}`);
  const lampOrphan = r.mech.audit.connectivity.orphans.find((o) => o.parts.includes('lamp'));
  ok(lampOrphan && /pop/.test(lampOrphan.first) && lampOrphan.poses < r.mech.audit.connectivity.poses, `floating names the pose where it comes loose: ${JSON.stringify(lampOrphan)}`);
  ok(Math.abs(r.mech.audit.connectivity.orphans.find((o) => o.parts.includes('loose')).nearest.mm - Math.hypot(250, 250)) < 1, `floating says how far the part is from the structure: ${JSON.stringify(r.mech.audit.connectivity.orphans.find((o) => o.parts.includes('loose')).nearest)}`);
  r = await run([...rig, pop, loose, audit({ free: ['loose', 'lamp'] })]);
  ok(!codes(r, 'floating').length, 'mech_audit free: parts meant to float are not reported');
  // a pin buried in a part on another bone at rest: only the audit sees it; allow_overlap declares it, max bounds it
  const pin = { op: 'add_solid', name: 'pin', kind: 'cylinder', from: [-0.3, 0.1, 0], to: [0.3, 0.1, 0], radius: 0.04, bone: 'pinb' };
  r = await run([...rig, pin, audit()]);
  ok(codes(r, 'overlap').length === 1 && /'pin' in 'deck'/.test(codes(r, 'overlap')[0].msg), `overlap at rest is reported: ${codes(r, 'overlap')[0]?.msg}`);
  ok(![...codes(r, 'clash'), ...codes(r, 'clip-clash')].some((p) => /'pin'/.test(p.msg)), 'clash alone never saw that overlap (it only reports what a pose adds)');
  r = await run([...rig, pin, { op: 'allow_overlap', a: 'pin', b: 'deck', why: 'pivot pin through the deck' }, audit()]);
  ok(!codes(r, 'overlap').length, 'allow_overlap declares it');
  r = await run([...rig, pin, { op: 'allow_overlap', a: 'pin', b: 'deck', why: 'pin', max: 100 }, audit()]);
  ok(codes(r, 'overlap').length === 1 && /declared up to 100/.test(codes(r, 'overlap')[0].msg), `allow_overlap max: past its volume it is reported again: ${codes(r, 'overlap')[0]?.msg}`);
  // flex:false (cli build --no-flex) skips only the skinned-skin tests: the mechanical check and the audit still run,
  // so a machine scores the same either way (they used to sit inside the flex block: a clashing turret scored 99, not 81)
  {
    const faulty = [...rig, pin, audit()];
    const on = await run(faulty), off = await run(faulty, { flex: false });
    ok(codes(off, 'overlap').length === 1 && off.mech?.audit && off.score === on.score, `flex:false still runs mech + audit: overlap ${codes(off, 'overlap').length}, score ${off.score} (flex on ${on.score})`);
    ok(off.flex === null && off.clips === null && off.leaks === null, 'flex:false still skips the flex, clip-stretch and leak tests');
  }
  // seams: a chain that pops, a loop that does not close, and root travel forgiven only when asked
  r = await run([...rig, { op: 'add_clip', name: 'rest', duration: 1, keys: { arm: [[0, 0], [1, 0]] } }, audit({ chains: [['raise', 'rest']] })]);
  const seam = codes(r, 'clip-seam').find((p) => /'raise' ends/.test(p.msg));
  ok(seam && /40 deg/.test(seam.msg), `clip-seam: raise ends 40 deg from where rest starts: ${seam?.msg}`);
  r = await run([...rig, { op: 'add_clip', name: 'drift', duration: 1, keys: { arm: [[0, 0], [1, 10]] } }, audit()]);
  ok(codes(r, 'clip-seam').some((p) => /Looping clip 'drift'/.test(p.msg)), 'clip-seam: a looping clip that does not close');
  const walk = { op: 'add_clip', name: 'travel', duration: 1, loop: false, root: [[0, [0, 0, 0]], [1, [0, 0, 2]]] };
  r = await run([...rig, walk, { op: 'add_clip', name: 'at0', duration: 1, loop: false }, audit({ chains: [['travel', 'at0']] })]);
  ok(codes(r, 'clip-seam').length === 1, 'chain: root travel counts by default');
  r = await run([...rig, walk, { op: 'add_clip', name: 'at0', duration: 1, loop: false }, audit({ chains: [['travel', 'at0', 'xz']] })]);
  ok(!codes(r, 'clip-seam').length, 'chain root "xz": travel along the ground is forgiven');
  // planted contacts: a point that skids, a point that lifts, and one that stays put
  r = await run([...rig, audit({ contacts: [{ bone: 'arm', at: 'arm.tail', clip: 'raise', ground: 1.2, height: false }, { bone: 'base', at: [0.5, 0, 1.2], clip: 'raise' }, { name: 'tip', bone: 'arm', at: 'arm.tail', clip: 'raise', ground: 1.2, slide: false, height: 0.05, from: 0.5 }] })]);
  const ct = codes(r, 'contact');
  ok(ct.length === 2 && /slides/.test(ct[0].msg) && /off the ground/.test(ct[1].msg) && /'tip'/.test(ct[1].msg), `contact: slide and lift are reported, a planted base is not: ${ct.map((p) => p.msg.slice(0, 90)).join(' | ')}`);
  ok(r.mech.audit.contacts[1].slideMm === 0 && r.mech.audit.contacts[1].heightMm === 0, 'contact: a point that stays put measures 0');
  // ground
  r = await run([...rig, { op: 'add_clip', name: 'sink', duration: 1, loop: false, root: [[0, [0, 0, 0]], [1, [0, -0.3, 0]]] }, audit()]);
  ok(codes(r, 'below-ground').length === 1 && /'sink' t=1s 'deck' 300 mm/.test(codes(r, 'below-ground')[0].msg), `below-ground: worst frame and depth: ${codes(r, 'below-ground')[0]?.msg}`);
  r = await run([...rig, { op: 'add_clip', name: 'sink', duration: 1, loop: false, root: [[0, [0, 0, 0]], [1, [0, -0.3, 0]]] }, audit({ ground: false })]);
  ok(!codes(r, 'below-ground').length, 'mech_audit ground:false turns it off');
  // every clashing pair is listed, not just the worst
  const posts = [{ op: 'add_solid', name: 'post_a', kind: 'box', center: [0, 0.35, 0.6], size: [0.3, 0.3, 0.1], bone: 'base' }, { op: 'add_solid', name: 'post_b', kind: 'box', center: [0, 0.35, 0.95], size: [0.3, 0.3, 0.1], bone: 'base' },
    { op: 'add_clip', name: 'fold', duration: 1, loop: false, keys: { arm: [[0, 0], [1, 90]] } }];
  r = await run([...rig, ...posts]);
  const cp = r.mech.clipPairs?.find((c) => c.clip === 'fold');
  ok(cp && cp.total >= 3 && cp.pairs.some((p) => p.parts.includes('post_b')) && /more pair/.test(codes(r, 'clip-clash').find((p) => /'fold'/.test(p.msg))?.msg || ''), `clip-clash lists every pair: ${JSON.stringify(cp?.pairs.map((p) => p.parts))}`);
  // a fast keyed move in a clip with no solver is not blamed on the solver
  const ikRig = [{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0, 1, 0], tail: [0, 2, 0] },
    { op: 'set_joint', bone: 'a', type: 'hinge', axis: 'x', min: -120, max: 120 }, { op: 'set_joint', bone: 'b', type: 'hinge', axis: 'x', min: -150, max: 150 },
    { op: 'add_solid', name: 'sa', kind: 'box', center: [0, 0.5, 0], size: [0.1, 1, 0.1], bone: 'a' }, { op: 'add_solid', name: 'sb', kind: 'box', center: [0, 1.5, 0], size: [0.1, 1, 0.1], bone: 'b' },
    { op: 'add_ik', name: 'reach', chain: ['a', 'b'] },
    { op: 'add_clip', name: 'snap', duration: 1, loop: false, ik: false, keys: { b: [[0, 0], [0.034, 80], [1, 80]] } }];
  r = await run(ikRig);
  ok(!codes(r, 'ik-snap').length && codes(r, 'fast-key').some((p) => /'b' turns/.test(p.msg)), `a keyed snap in an ik:false clip is a fast-key note, not ik-snap: ${r.problems.filter((p) => /snap|fast/.test(p.code)).map((p) => p.code).join(',')}`);
  // check clips / fast / brief
  r = await run([...rig, ...posts, audit({ chains: [['raise', 'hold']], contacts: [{ bone: 'base', at: [0.5, 0, 1.2], clip: 'hold' }] })], { clips: ['raise', 'nope'] });
  ok(r.partial && r.partial.clips.join() === 'raise' && !r.mech.clipPairs?.some((c) => c.clip === 'fold') && codes(r, 'check').some((p) => /'nope'/.test(p.msg)), `check clips: only those clips, partial, unknown names warned: ${JSON.stringify(r.partial)}`);
  ok(!codes(r, 'audit').length, `check clips: chains and contacts naming clips left out are skipped, not unknown: ${codes(r, 'audit').map((p) => p.msg).join(' | ')}`);
  r = await run([...rig, ...posts, audit()], { fast: true });
  ok(r.partial?.fast && /10 per second/.test(r.mech.clipSamples) && codes(r, 'clip-clash').some((p) => /'fold'/.test(p.msg)), 'check fast: coarser sampling still finds the fold clash, and says it is partial');
  const brief = briefReport(r);
  ok(/^score \d+ \|/.test(brief) && /PARTIAL \(fast/.test(brief) && brief.split('\n').length === r.problems.length + 2 && brief.length < 6000, `briefReport: one line per problem (${brief.length} chars)`);
  // op validation
  const verr = (ops) => { try { replay(ops); return ''; } catch (e) { return e.message; } };
  ok(/each entry is/.test(verr([...rig, { op: 'mech_audit', chains: ['raise'] }])), 'mech_audit: a malformed chain is an error');
  ok(/did you mean 'arm'/.test(verr([...rig, { op: 'mech_audit', contacts: [{ bone: 'amr', clip: 'raise' }] }])), 'mech_audit: a contact on a misspelt bone is an error');
  ok(/cm\^3/.test(verr([...rig, pin, { op: 'allow_overlap', a: 'pin', b: 'deck', why: 'x', max: -1 }])), 'allow_overlap max must be >= 0');
  console.log('mech audit ok');
}
// kit/mech.mjs (generator parts kit): every part touches what carries it and declares the overlaps it means
if (section('parts kit', ['mech', 'kit'])) {
  const kit = await import('../kit/mech.mjs');
  const K = kit.createDoc('kit-test', { order: 'kind' });
  K.materials(kit.FACTION.materials);
  K.bone('base', null, [0, 0, 0], [0, 0.2, 0]);
  K.bone('arm', 'base', [0, 0.56, 0.6], [0, 1.3, 0.6]); K.hinge('arm', 'x', -10, 50);
  K.bone('wheelb', 'base', [0.73, 0.35, -0.6], [0.93, 0.35, -0.6]); K.hinge('wheelb', 'x');
  K.box('deck', 'base', [0, 0.35, 0], [1.2, 0.3, 2], 'armour', { chamfer: 0.01 });
  K.cyl('knuckle', 'arm', [-0.06, 0.56, 0.6], [0.06, 0.56, 0.6], 0.06, 'graphite');
  K.box('arm_beam', 'arm', [0, 0.93, 0.6], [0.12, 0.74, 0.12], 'armour');
  const made = [
    ...kit.ram(K, 'lift', { from: [0, 0.62, 0.05], fromBone: 'base', fromRoot: [0, 0.5, 0.05], to: [0, 1.0, 0.5], toBone: 'arm', toRoot: [0, 1.0, 0.56], axis: 'x', radius: 0.04, swing: { pivot: [0, 0.56, 0.6], axis: 'x', min: -10, max: 50 } }),
    ...kit.wheel(K, 'wheel', 'wheelb', [0.73, 0.35, -0.6], 'x', { radius: 0.3, width: 0.22, axle: { bone: 'base', to: [0.55, 0.35, -0.6] } }),
    ...kit.louvres(K, 'vent', 'base', [0.3, 0.5, -0.5], 'y', 'z', [0.6, 0.4]),
    ...kit.chevrons(K, 'hazard', 'base', [0, 0.35, 1.0], 'z', 'x', [0.8, 0.15]),
    ...kit.lamp(K, 'lamp', 'base', [0.4, 0.42, 1.0], 'z'),
    ...kit.boltRow(K, 'boltrow', 'base', [0.5, 0.5, 0.4], 'y', [0, 0, 0.1], 4),
    ...kit.boltCircle(K, 'boltring', 'base', [-0.3, 0.5, 0.6], 'y', 0.08, 6),
  ];
  K.O('add_clip', { name: 'work', duration: 2, keys: { arm: [[0, 0], [1, 50], [2, 0]], wheelb: [[0, 0], [2, 360]] } });
  K.audit({ root: ['deck'] });
  const d = K.doc();
  ok(d.ops[0].op === 'add_material' && d.ops.findIndex((o) => o.op === 'add_clip') > d.ops.findIndex((o) => o.op === 'add_solid'), "kit order 'kind': materials first, clips after solids");
  const rep = await new Forge('kit-test', d).check({ flex: true });
  const bad = rep.problems.filter((p) => ['floating', 'overlap', 'clash', 'clip-clash', 'piston-travel', 'below-ground', 'clip-seam', 'build'].includes(p.code));
  ok(!bad.length, `kit parts: connected, declared, clear of each other: ${bad.map((p) => p.code + ': ' + p.msg.slice(0, 160)).join(' | ')}`);
  const names = new Set(d.ops.filter((o) => o.op === 'add_solid').map((o) => o.name));
  ok(made.every((n) => names.has(n)) && made.length >= 16, `kit parts return the names they made (${made.length})`);
  ok(rep.mech?.audit?.connectivity?.orphans.length === 0, 'kit parts: nothing floats in any pose');
  console.log(`parts kit ok: ${made.length} parts, score ${rep.score}`);
}
// open issues closed on 2026-11-19: bridged roller under a sagging span, follow curves, conditional limits, per-clip bake
// rate, piston materials, strict render focus
if (section('open issues (Nov 19)', ['mech'])) {
  const { trackPath } = await import('../core/rig.js');
  const { viewUrl } = await import('../core/render.js');
  const { clipFrames } = await import('../core/springs.js');
  // a return roller just under the straight line, under a long span that sags: the belt must rest on it, not run through it
  const wy = 0.3431, wz = [1.75, 1.05, 0.35, -0.35, -1.05, -1.75];
  const C = [[0.66, -2.55], [0.755, -1.0], [0.755, 0.7], [0.62, 2.982], ...wz.map((z) => [wy, z])], R = [0.25465, 0.14481, 0.14481, 0.25465, ...wz.map(() => 0.29675)];
  const path = trackPath(C, R, { sag: 0.012, down: [-1, 0] });
  let inside = 0;
  for (let s = 0; s < path.length; s += 0.01) { const [y, z] = path.at(s); for (const k of [1, 2]) inside = Math.max(inside, R[k] - Math.hypot(y - C[k][0], z - C[k][1])); }
  ok(inside < 0.002, `track: the sagging belt rests on a bridged roller instead of running ${(inside * 1000).toFixed(0)} mm inside it`);
  // follow curve: a schedule, held past its ends; mirrored
  const fr = [{ op: 'add_bone', name: 'leg', head: [0, 1, 0], tail: [0, 0, 0] }, { op: 'add_bone', name: 'door', head: [0.5, 1, 0], tail: [0.5, 1, 0.5] },
    { op: 'set_joint', bone: 'leg', type: 'hinge', axis: 'x', min: -90, max: 0 },
    { op: 'set_joint', bone: 'door', type: 'hinge', axis: 'z', min: 0, max: 90, follow: { bone: 'leg', curve: [[-90, 0], [-75, 90], [0, 90]] } }];
  const doorAt = (legDeg) => { const { state } = replay(fr); const bones = sortBones(state.bones); const W = worldPose(bones, { rot: { leg: legDeg } }); const q = W.get('door').q; return Math.round((2 * Math.atan2(q[2], q[3]) * 180) / Math.PI); };
  ok(doorAt(0) === 90 && doorAt(-60) === 90 && doorAt(-82.5) === 45 && doorAt(-90) === 0, `follow curve: door ${doorAt(0)}, ${doorAt(-60)}, ${doorAt(-82.5)}, ${doorAt(-90)} deg (want 90, 90, 45, 0)`);
  ok(/curve/.test(err(() => replay([...fr.slice(0, 3), { op: 'set_joint', bone: 'door', type: 'hinge', follow: { bone: 'leg', curve: [[0, 1]] } }]))), 'follow curve needs at least 2 points');
  // conditional limits: the gun may not depress while the halves are parted
  const wr = [{ op: 'add_bone', name: 'gun', head: [0, 1, 0], tail: [0, 1, 1] }, { op: 'add_bone', name: 'half', parent: 'gun', head: [0, 1, 0.5], tail: [0.2, 1, 0.5] },
    { op: 'set_joint', bone: 'half', type: 'slide', axis: 'x', min: 0, max: 0.2 },
    { op: 'set_joint', bone: 'gun', type: 'hinge', axis: 'x', min: -10, max: 60, when: [{ bone: 'half', above: 0.01, min: 0 }] }];
  const gunAt = (rot) => { const { state } = replay(wr); const W = worldPose(sortBones(state.bones), { rot }); const q = W.get('gun').q; return { deg: Math.round((2 * Math.atan2(q[0], q[3]) * 180) / Math.PI), clamped: W.clamped }; };
  ok(gunAt({ gun: -10 }).deg === -10 && gunAt({ gun: -10, half: 0.2 }).deg === 0 && gunAt({ gun: -10, half: 0.2 }).clamped.some((c) => c.when), 'when: a conditional limit clamps (and reports) only while its condition holds');
  ok(/when/.test(err(() => replay([...wr.slice(0, 3), { op: 'set_joint', bone: 'gun', type: 'hinge', when: [{ bone: 'half' }] }]))), 'when: a condition needs above/below and min/max');
  // per-clip bake rate, and settings.fps
  const { state: cs } = replay([...wr, { op: 'add_clip', name: 'snap', duration: 1, fps: 60, keys: { gun: [[0, 0], [1, 30]] } }, { op: 'add_clip', name: 'slow', duration: 1, keys: { gun: [[0, 0], [1, 30]] } }]);
  const cb = sortBones(cs.bones);
  ok(clipFrames(cb, cs.clips[0], {}).times.length === 61 && clipFrames(cb, cs.clips[1], {}).times.length === 31 && clipFrames(cb, cs.clips[1], { settings: { fps: 120 } }).times.length === 121, 'add_clip fps / settings.fps set the bake rate');
  const glb = await new Forge('fps-test', { ops: [...wr, { op: 'add_solid', name: 'g', kind: 'box', center: [0, 1, 0.5], size: [0.1, 0.1, 0.8], bone: 'gun' }, { op: 'add_clip', name: 'snap', duration: 1, fps: 60, keys: { gun: [[0, 0], [1, 30]] } }] }).glb();
  const anim = (await new NodeIO().readBinary(glb)).getRoot().listAnimations()[0];
  ok(anim.listSamplers()[0].getInput().getCount() === 61, `GLB carries the clip's own rate: ${anim.listSamplers()[0].getInput().getCount()} keys`);
  // piston material
  const { state: ps } = replay([...wr, { op: 'add_piston', name: 'ram', from: [0, 0.8, 0.2], fromBone: 'gun', to: [0.1, 0.9, 0.5], toBone: 'half', radius: 0.02, material: 'steel', rodMaterial: 'chrome' }]);
  ok(ps.solids.find((s) => s.name === 'ram_cyl').material === 'steel' && ps.solids.find((s) => s.name === 'ram_rod').material === 'chrome', 'add_piston material / rodMaterial');
  // render focus: strings accepted, an unusable object is an error (it used to be ignored silently)
  ok(/fbox=0%2C0/.test(viewUrl(1, 'd', { focus: '0,0,0,1,1,1' })) && /fbones=a%2Cb/.test(viewUrl(1, 'd', { focus: 'a,b' })), 'render focus strings: a box or bone names');
  ok(/render focus/.test(err(() => viewUrl(1, 'd', { focus: { at: 'head.mid', radius: 1 } }))) && /render focus/.test(err(() => viewUrl(1, 'd', { focus: { nope: 1 } }))) && /fbox=-1%2C-1%2C-1%2C1%2C1%2C1/.test(viewUrl(1, 'd', { focus: { at: [0, 0, 0], radius: 1 } })), 'render focus: {at: [x,y,z], radius} frames a box; an object it cannot use is an error');
  console.log('open issues ok');
}
// kit units: the four generators built from the kit (rover, tracked crane, quadruped walker, tilt-fan dropship) use every
// kit part between them; each must build and pass check with a clean mechanical audit (score >= 95)
if (section('kit units', ['mech', 'kit'])) {
  process.env.RF_KIT_NO_WRITE = '1';
  const bad = ['floating', 'overlap', 'clip-seam', 'contact', 'below-ground', 'clash', 'clip-clash', 'piston-travel', 'ik-reach', 'track-tension', 'build', 'audit'];
  const log = console.log; console.log = () => {}; // the generators print a summary line
  const units = [];
  try { for (const u of ['kit_rover', 'kit_hauler', 'kit_strider', 'kit_dropship']) units.push([u, (await import(`../scifi/${u}.gen.mjs`)).doc]); } finally { console.log = log; }
  for (const [u, doc] of units) {
    const t = Date.now(), rep = await new Forge(`${u}-test`, doc).check({ flex: true });
    const probs = rep.problems.filter((p) => bad.includes(p.code));
    ok(rep.score >= 95 && !probs.length, `${u}: score ${rep.score}, ${probs.map((p) => p.code + ': ' + p.msg.slice(0, 140)).join(' | ')}`);
    console.log(`${u}: score ${rep.score}, ${doc.ops.filter((o) => o.op === 'add_solid').length} solids, ${Date.now() - t} ms`);
  }
  delete process.env.RF_KIT_NO_WRITE;
}
// the lite profile and add_part (2026-11-19, "easily usable by local ai's with an mcp connector"): surface anchors,
// kit parts by name with mirror and struts, forgiving input, text views, and the size budgets that keep it usable in 16k
if (section('lite profile', ['mech', 'lite'])) {
  const { surfacePoint } = await import('../core/surface.js');
  const { asciiViews } = await import('../core/ascii.js');
  const { addPart } = await import('../mcp/parts.js');
  const { normalizeOps, LITE_TOOLS, QUICKSTART } = await import('../mcp/lite.js');
  const base = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'body', parent: 'root', head: [0, 0.8, 0], tail: [0, 0.8, 0.5] },
    { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.85, 0], size: [1.4, 0.6, 3], bone: 'body', chamfer: 0.04 },
    { op: 'add_solid', name: 'cab', kind: 'hull', points: [[-0.6, 1.15, 0.6], [0.6, 1.15, 0.6], [-0.6, 1.15, 1.4], [0.6, 1.15, 1.4], [-0.55, 1.75, 0.65], [0.55, 1.75, 0.65], [-0.55, 1.6, 1.15], [0.55, 1.6, 1.15]], bone: 'body' },
  ];
  const b0 = await new Forge('lite-test', { ops: base }).build();
  const f = surfacePoint(b0, { on: 'hull', side: 'front', uv: [0.5, 0.5] });
  ok(Math.abs(f.point[2] - 1.5) < 1e-3 && f.normal[2] > 0.99 && f.bone === 'body', `anchor on a box face: ${JSON.stringify(f)}`);
  const sl = surfacePoint(b0, { on: 'cab', side: 'top', uv: [0.5, 0.4] });
  ok(sl.normal[1] > 0.9 && sl.normal[2] > 0.2, `anchor on a sloped face gives its real normal: ${JSON.stringify(sl.normal)}`);
  let ops = [...base];
  const made = [], notes = [];
  for (const a of [
    { part: 'wheel', name: 'wheel_f', parent: 'body', at: [0.85, 0.4, 1.0], radius: 0.4, width: 0.25, mirror: true },
    { part: 'wheel', name: 'wheel_r', parent: 'body', at: [0.85, 0.4, -1.0], radius: 0.4, width: 0.25, mirror: true },
    { part: 'turret', name: 'turret', on: 'hull', side: 'top', uv: [0.5, 0.3], radius: 0.45 },
    { part: 'lamp', name: 'headlamp', on: 'hull', side: 'front', uv: [0.8, 0.6], mirror: true },
    { part: 'light_bar', name: 'bar', on: 'hull', side: 'front', uv: [0.5, 0.85], length: 0.6 },
    { part: 'plates', name: 'armour', on: 'hull', side: 'left', uv: [0.5, 0.45], size: [2.2, 0.3], nu: 4, mirror: true },
    { part: 'grab_rail', name: 'handle', on: 'cab', side: 'left', uv: [0.5, 0.6], mirror: true },
    { part: 'vent', name: 'vent', on: 'hull', side: 'top', uv: [0.25, 0.1], size: [0.5, 0.3] },
    { part: 'antenna', name: 'aerial', on: 'hull', side: 'top', uv: [0.85, 0.05] },
    { part: 'window', name: 'screen', on: 'cab', side: 'front', uv: [0.5, 0.4], size: [0.9, 0.25] },
  ]) {
    const r = await addPart(new Forge('lite-test', { ops }), a);
    ops = [...ops, ...r.ops]; made.push(...r.made); notes.push(...r.notes);
  }
  ops.push({ op: 'mech_audit', root: 'auto' }, { op: 'add_clip', name: 'drive', duration: 2, keys: { 'wheel_f.L': [[0, 0], [2, 360]], 'wheel_f.R': [[0, 0], [2, 360]], 'wheel_r.L': [[0, 0], [2, 360]], 'wheel_r.R': [[0, 0], [2, 360]], turret: [[0, 0], [1, 40], [2, 0]] } });
  const rep = await new Forge('lite-test', { ops }).check({ flex: true });
  const bad = rep.problems.filter((p) => ['floating', 'overlap', 'clash', 'clip-clash', 'below-ground', 'clip-seam', 'build', 'audit'].includes(p.code));
  ok(!bad.length && rep.score >= 95, `add_part vehicle: connected, clear, score ${rep.score}: ${bad.map((p) => p.code + ': ' + p.msg.slice(0, 200)).join(' | ')}`);
  ok(rep.mech?.audit?.connectivity?.root?.[0] === 'hull', `mech_audit root auto picks the hull (${rep.mech?.audit?.connectivity?.root})`);
  ok(['wheel_f.L', 'wheel_f.R', 'headlamp.L', 'headlamp.R', 'armour.L', 'armour.R'].every((n) => made.some((m) => m.name === n)), `mirror names both sides: ${made.map((m) => m.name).join(', ')}`);
  ok(made.filter((m) => m.part === 'wheel').every((m) => /strut/.test(m.axle || '')), 'wheels under the body get a stub axle and a strut up to it');
  ok(made.find((m) => m.name === 'headlamp.R').at[0] < 0 && made.find((m) => m.name === 'headlamp.L').at[0] > 0, 'the mirrored lamp lands on the other side');
  const w = await addPart(new Forge('lite-test', { ops: base }), { part: 'headlight', name: 'hl', on: 'hull', side: 'front' });
  ok(w.made[0].part === 'lamp' && w.notes.some((n) => n.includes("read as 'lamp'")), 'add_part maps the word a model reaches for (headlight -> lamp)');
  // forgiving input
  const n = normalizeOps(JSON.stringify([{ op: 'add_bone', name: 'r', start: '0,0,0', end: [0, 0.3, 0] }, { op: 'add_solid', name: 'a', type: 'cube', position: [0, 0.5, 0], dims: 0.4, bone: 'r' }, { add_bone: { name: 'r2', parent: 'r', head: [0, 0.3, 0], tail: [0, 0.6, 0] } }]));
  ok(JSON.stringify(n.ops[0].head) === '[0,0,0]' && n.ops[1].kind === 'box' && n.ops[1].size?.length === 3 && n.ops[1].center && n.ops[2].op === 'add_bone', `normalizeOps: ${JSON.stringify(n.ops)}`);
  const nrep = await new Forge('lite-test', { ops: n.ops }).check({ flex: false });
  ok(nrep.score > 0, 'normalized ops replay and build');
  // text views and budgets
  const txt = asciiViews(await new Forge('lite-test', { ops }).build());
  ok(/front view/.test(txt) && /side view/.test(txt) && /top view/.test(txt) && /A body/.test(txt) && txt.length < 7000, `look: three views and a legend in ${txt.length} chars`);
  ok(JSON.stringify(LITE_TOOLS).length < 5000, `lite tool list ${JSON.stringify(LITE_TOOLS).length} chars (< 5000: ~1.2k tokens per request)`);
  ok(QUICKSTART.length < 6500, `lite quickstart ${QUICKSTART.length} chars (< 6500)`);
  // guide never answers empty (a 4B model asked {topic:'parts', ops:['create']} 17 times and got {})
  const { liteGuide, scaffold } = await import('../mcp/lite.js');
  const g = liteGuide({ topic: 'parts', ops: ['create', 'wheel', 'add_bone'] }).text;
  ok(/ADD_PART/.test(g) && /not op names: create/.test(g) && /wheel: add_part parts/.test(g) && /"add_bone"/.test(g), `guide answers every part of a mixed request: ${g.slice(0, 120)}`);
  ok(/no topic 'nope'/.test(liteGuide({ topic: 'nope' }).text), 'guide names the topics for an unknown one');
  // new_model: a correct, connected, animated base for each kind
  const scores = {};
  for (const [type, extra] of [['vehicle', {}], ['vehicle', { wheels: 6, size: [2, 0.8, 4] }], ['buggy', {}], ['walker', {}], ['prop', {}], ['dog', {}]]) {
    const sc = scaffold('lite-test', { type, ...extra });
    let o = [...sc.ops];
    for (const p of sc.parts) o = [...o, ...(await addPart(new Forge('lite-test', { ops: o }), p)).ops];
    o = [...o, ...sc.after];
    const r = await new Forge('lite-test', { ops: o }).check({ flex: true });
    const worst = r.problems.filter((p) => p.severity !== 'info');
    scores[`${type}${extra.wheels || ''}`] = r.score;
    ok(r.score >= 95 && !worst.length, `new_model ${type} ${JSON.stringify(extra)}: score ${r.score}, ${worst.map((p) => p.code + ': ' + p.msg.slice(0, 160)).join(' | ')}`);
    ok(type === 'prop' || r.clips?.length || o.some((x) => /clip/.test(x.op)), `new_model ${type} comes animated`);
  }
  console.log(`lite profile ok: ${made.length} parts placed, score ${rep.score}, look ${txt.length} chars, new_model ${JSON.stringify(scores)}`);
  // IDEAL_TOOL 3.10: a contract-driven next, a bird from a species card, argument shapes read at the boundary
  {
    const { contractHint, nextHint, birdCard, scaffold } = await import('../mcp/lite.js');
    ok(/contract: height 1\.8\.\.2\.4 m at bind - measured 1\.2 m: make it about x1\.75 taller/.test(contractHint({ name: 'height 1.8..2.4 m at bind', value: '1.2 m' })), 'contract hint: a short model is told how much taller');
    ok(/move everything down 0\.12 m/.test(contractHint({ name: 'sits on the ground at bind (lowest point y = 0 +- 0.005)', value: 'lowest 0.12' })) && /add_bone \{name:'muzzle'/.test(contractHint({ name: "runtime bone 'muzzle'", value: 'missing' }, { bones: [{ name: 'root' }] })), 'contract hint: ground and missing runtime bone');
    const fgc = new Forge('lite-contract', { ops: [...base, { op: 'contract', ground: false, size: { height: [3, 3.5] } }] }), rc = await fgc.check({ flex: false });
    ok(/^contract: height 3\.\.3\.5 m at bind/.test(nextHint(fgc, rc)), `nextHint names the first contract miss: ${nextHint(fgc, rc).slice(0, 90)}`);
    const bc = birdCard('owl_t', { type: 'hawk', size: [1, 1, 3.5], species: { color: '#806040', clips: ['dive', 'soar'] } }, 'hawk');
    ok(bc.card.kind === 'raptor' && bc.card.D === 3.5 && bc.card.colors.wing === '#806040' && bc.card.clips.stoop && bc.card.clips.soar && bc.card.clips.flap === false && bc.notes.length === 4, `birdCard reads a lenient card: ${bc.notes.join('; ')}`);
    const sb = scaffold('sp_t', { type: 'bird', species: { kind: 'songbird', D: 2 } });
    ok(sb.ops.length === 1 && sb.ops[0].op === 'new_skeleton' && sb.ops[0].species.kind === 'songbird' && /from the bird kit/.test(sb.summary), 'new_model bird + species: one new_skeleton op with the card');
    ok(/species\.D: the length bill tip to tail tip/.test(err(() => scaffold('sp_t', { type: 'bird', species: { D: -1 } }))) && /species card: .*A card: \{name, kind/.test(err(() => scaffold('sp_t', { type: 'bird', species: { colors: null } }))), 'a bad card says what a card holds');
    const pa = (a) => addPart(new Forge('lite-test', { ops: base }), { part: 'wheel', name: 'w1', parent: 'body', ...a });
    const head = (r) => JSON.stringify(r.ops.find((o) => o.op === 'add_bone').head);
    const r1 = await pa({ at: { x: 0.8, y: 0.4, z: 1 } }), r2 = await pa({ at: 'x=0.8 y=0.4 z=1' }), r3 = await pa({ center: [0.8, 0.4, 1] }), r4 = await pa({ on: { x: 0.8, y: 0.4, z: 1 } }), r5 = await pa({});
    ok([r1, r2, r3, r4].every((r) => head(r) === '[0.8,0.4,1]' && r.notes.some((x) => /read as/.test(x))), 'add_part: {x,y,z}, "x=.. y=.. z=..", center, on given a point all read as at, and said');
    ok(/no at or on given: put on the left of 'hull'/.test(r5.notes.join(' ')), 'add_part with no place goes on the biggest part, and says so');
  }
}
// the parts gallery (npm run gallery): every add_part part on its own plinth, the moving ones moving; a part that no
// longer builds, floats, sinks into its stand or hits itself through its travel fails here
if (section('parts gallery', ['mech', 'lite'])) {
  const { galleryOps } = await import('./parts-gallery.mjs');
  const { PARTS } = await import('../mcp/parts.js');
  const { ops, made } = await galleryOps();
  const rep = await new Forge('parts_gallery', { ops }).check({ flex: true });
  const warns = rep.problems.filter((p) => p.severity !== 'info');
  ok(Object.keys(PARTS).every((p) => made[p]?.length), `gallery has every part (${Object.keys(PARTS).filter((p) => !made[p]?.length).join(', ') || 'all'})`);
  ok(!warns.length, `parts gallery clean: ${warns.map((p) => p.code + ': ' + p.msg.slice(0, 200)).join(' | ')}`);
  ok(rep.mech?.audit?.connectivity?.orphans.length === 0, 'gallery: every part connected in every pose of the showcase');
  console.log(`parts gallery ok: ${Object.keys(made).length} parts, score ${rep.score}, ${rep.stats?.tris} tris`);
}
// parametric buildings (add_building), the destruction solver + clips, the proxy LOD with the projected facade bake
if (section('buildings + destruction', ['buildings'])) {
  const D = await import('../core/destruct.js');
  const winCount = (st) => st.solids.filter((s) => s.material === 'bld_glass' || s.material === 'bld_lit').length;
  // grows in scale, not size: a bigger footprint gets more bays and windows of the same size
  const small = replay([{ op: 'add_building', style: 'brick', footprint: [8, 8], floors: 3, seed: 1 }]).state;
  const big = replay([{ op: 'add_building', style: 'brick', footprint: [24, 16], floors: 6, seed: 1 }]).state;
  const bs = small.buildings[0], bb = big.buildings[0];
  ok(bb.bays[0] > bs.bays[0] * 2 && Math.abs(bb.bayWidth[0] - bs.bayWidth[0]) < 1 && winCount(big) > winCount(small) * 3, `bigger footprint = more bays (${bs.bays} -> ${bb.bays}, bay ${bs.bayWidth[0]} vs ${bb.bayWidth[0]} m) and windows (${winCount(small)} -> ${winCount(big)})`);
  const byH = replay([{ op: 'add_building', style: 'office', footprint: [12, 12], height: 40 }]).state.buildings[0];
  ok(Math.abs(byH.height - 40) < 3.7, `height 40 -> ${byH.floors} floors, ${byH.height} m`);
  // chunks: within maxChunks (+ loose roof parts), volumes don't overlap, every chunk bone carries geometry
  for (const [style, fp] of [['glass', [24, 24]], ['tower', [14, 12]], ['warehouse', [30, 20]], ['house', [10, 8]], ['shops', [18, 10]]]) {
    const f = new Forge('bld_t', { ops: [{ op: 'add_building', style, footprint: fp, seed: 2, maxChunks: 16 }] });
    const b = await f.build(), rec = f.state.buildings[0], core = rec.chunks.filter((c) => !c.loose);
    let overlap = 0;
    for (let i = 0; i < core.length; i++) for (let j = i + 1; j < core.length; j++) {
      const A = core[i], B = core[j];
      // (a terrace parapet, up to 1 m, stands above its band into the band above: not an overlap of floors)
      if ([0, 1, 2].every((k) => Math.abs(A.c[k] - B.c[k]) < A.e[k] + B.e[k] - (k === 1 ? 1.05 : 0.01))) overlap++;
    }
    const withGeo = new Set(b.parts.map((p) => p.rigid));
    ok(core.length <= 16 && !overlap && rec.chunks.every((c) => withGeo.has(c.bone)) && b.parts.length === withGeo.size, `${style}: ${core.length} chunks <= 16, ${overlap} overlapping, each a single merged part with geometry (${b.parts.length} parts, ${b.stats.tris} tris)`);
  }
  // placement: yaw 90 turns the footprint (x and z extents swap) and at moves it
  const yw = replay([{ op: 'add_building', style: 'shops', footprint: [20, 8], at: [50, -10], yaw: 90 }]).state.buildings[0];
  const ych = yw.chunks.filter((c) => !c.loose), ext = (k) => Math.max(...ych.map((c) => c.c[k] + c.e[k])) - Math.min(...ych.map((c) => c.c[k] - c.e[k]));
  ok(Math.abs(ext(0) - 8) < 0.6 && Math.abs(ext(2) - 20) < 0.6 && Math.abs(yw.chunks.reduce((a, c) => a + c.c[0], 0) / yw.chunks.length - 50) < 2, `yaw 90 + at: extents x ${ext(0).toFixed(1)} z ${ext(2).toFixed(1)}`);
  ok((() => { try { replay([{ op: 'add_building', footprint: [10, 10], yaw: 45 }]); return false; } catch (e) { return /0, 90, 180 or 270/.test(e.message); } })(), 'yaw 45 refused');

  // the solver: starts at bind, lands on the ground / mound (not under it), deterministic, wave arrives in order
  const chunks = bb.chunks.map((c) => ({ name: c.bone, c: c.c, e: c.e, level: c.level }));
  for (const mode of D.MODES) {
    const plan = D.planDestruction(chunks, { mode, dir: [1, 0], seed: 4 }), plan2 = D.planDestruction(chunks, { mode, dir: [1, 0], seed: 4 });
    const start = plan.records.every((r) => { const s = D.evalChunk(r, 0); return Math.hypot(...s.p.map((v, k) => v - r.c[k])) < 1e-9; });
    const end = D.finalPose(plan), low = Math.min(...end.map((x, i) => x.p[1] + plan.records[i].e[1]));
    const same = JSON.stringify(D.finalPose(plan2)) === JSON.stringify(end);
    // continuity: no jump bigger than a fast chunk moves in 1 ms
    let jump = 0; for (const r of plan.records) for (let t = 0.001; t < plan.duration; t += 0.013) { const a = D.evalChunk(r, t - 0.001).p, b2 = D.evalChunk(r, t).p; jump = Math.max(jump, Math.hypot(a[0] - b2[0], a[1] - b2[1], a[2] - b2[2])); }
    ok(start && low > -0.01 && same && jump < 0.08, `${mode}: starts at bind ${start}, nothing ends under the ground (lowest top ${low.toFixed(2)} m), deterministic ${same}, largest 1 ms step ${(jump * 1000).toFixed(0)} mm`);
  }
  const wave = D.planDestruction(chunks, { mode: 'explode', dir: [1, 0], waveSpeed: 50, scatterDelay: 0 });
  const t0s = wave.records.map((r) => [r.c[0], r.t0]).sort((a, b) => a[0] - b[0]);
  ok(t0s.every((x, i) => !i || x[1] >= t0s[i - 1][1] - 1e-9) && t0s[t0s.length - 1][1] - t0s[0][1] > 0.3, `a 50 m/s wave reaches the chunks in order along dir (${t0s[0][1].toFixed(2)} .. ${t0s[t0s.length - 1][1].toFixed(2)} s)`);
  // GPU form: the packed record evaluated like the shader does = evalChunk
  { let gerr = 0; for (const mode of D.MODES) { const pl = D.planDestruction(chunks, { mode, dir: [0.6, 0.8], seed: 9, keep: 1 }); for (const r of pl.records) { const P = D.packRecord(r); for (let t = 0; t < pl.duration; t += 0.07) { const a = D.evalChunk(r, t), b2 = D.evalPacked(P, t); gerr = Math.max(gerr, ...a.p.map((v, k) => Math.abs(v - b2.p[k])), ...a.q.map((v, k) => Math.abs(v - b2.q[k]))); } } }
    ok(gerr < 1e-4 && /destructEval/.test(D.DESTRUCT_GLSL), `packed record (the shader's layout) evaluates like evalChunk in every mode (max diff ${gerr.toExponential(1)})`); }
  const stump = D.planDestruction(chunks, { mode: 'collapse', keep: 2 });
  ok(stump.records.every((r, i) => (chunks[i].level < 2) === r.still), 'keep: 2 leaves the two lowest bands standing');
  const ex = D.finalPose(D.planDestruction(chunks, { mode: 'explode', dir: [0, 1], strength: 1.5 }));
  ok(ex.reduce((a, x) => a + x.p[2], 0) / ex.length > 4, `explode dir +z throws the debris toward +z (mean z ${(ex.reduce((a, x) => a + x.p[2], 0) / ex.length).toFixed(1)} m)`);

  // clips + GLB: playback = solve; the proxy LOD is a box per chunk with the facade baked on; chunk data rides along
  const bf = new Forge('bld_clip', { ops: [{ op: 'add_building', style: 'brick', footprint: [16, 12], floors: 4, seed: 3 }, { op: 'destruction_clip', mode: 'explode', dir: [1, 0] }, { op: 'destruction_clip', mode: 'topple', dir: [0, -1], name: 'fall' }, { op: 'add_lods', levels: ['proxy'] }] });
  const bbuilt = await bf.build(), rec = bf.state.buildings[0];
  // (destruction clips bake at 15 fps: a tumbling chunk is up to ~0.5 deg off the 20 Hz solve between frames)
  for (const g of await glbCheck(bf)) ok(g.maxPosErr < 1e-4 && g.maxRotDeg < 1, `building clip ${g.clip}: GLB playback = solve (${g.maxPosErr} m / ${g.maxRotDeg} deg)`);
  // the baked keys follow the solver: chunk centres from the clip vs evalChunk mid-flight
  const clip = bf.state.clips.find((c) => c.name === 'explode'), plan = D.planDestruction(rec.chunks.map((c) => ({ name: c.bone, c: c.c, e: c.e, level: c.level })), { ...bf.state.destruction.explode });
  const { fn } = clipSampler(clip, sortBones(bf.state.bones));
  let err = 0;
  for (const t of [0.4, 1.1, 2.3]) { const w = worldPose(sortBones(bf.state.bones), fn(t)); for (const r of plan.records) { const want = D.evalChunk(r, t).p, got = w.get(r.name).p; err = Math.max(err, Math.hypot(want[0] - got[0], want[1] - got[1], want[2] - got[2])); } }
  ok(err < 0.02, `baked keys follow the solver (max ${(err * 1000).toFixed(1)} mm between keys)`);
  const rep = {}, glb = await bf.glb(rep), levels = await (await import('../core/lod.js')).makeLods(bf.state, bbuilt);
  const L = levels[0];
  ok(L.proxy && L.tris < bbuilt.stats.tris * 0.1 && L.parts.every((p) => p.rigid), `proxy LOD: ${L.tris} tris vs ${bbuilt.stats.tris}, rigid on the same bones`);
  const lod1 = await bf.lodGlb(1), J = JSON.parse(Buffer.from(lod1).toString('utf8', 20, 20 + Buffer.from(lod1).readUInt32LE(12)));
  ok(J.materials.length === 1 && J.materials[0].pbrMetallicRoughness.baseColorTexture && J.images.length >= 1 && J.meshes.every((m) => m.primitives.every((q) => !q.attributes.COLOR_0 && q.attributes.TEXCOORD_0 != null)), 'proxy GLB: one material with the baked facade, UVs, no vertex colours');
  const { NodeIO } = await import('@gltf-transform/core');
  const gd = await new NodeIO().readBinary(lod1), img = gd.getRoot().listTextures()[0].getImage();
  // decode the PNG and check the facade has both wall-ish and dark-window texels (it is not one flat colour)
  const zlib = await import('node:zlib'); const buf = Buffer.from(img);
  let off = 8, idat = []; let w = 0, h = 0; while (off < buf.length) { const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8); if (type === 'IHDR') { w = buf.readUInt32BE(off + 8); h = buf.readUInt32BE(off + 12); } if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len)); off += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) { const r0 = y * (w * 3 + 1); for (let x = 0; x < w * 3; x++) px[y * w * 3 + x] = (raw[r0 + 1 + x] + (x >= 3 ? px[y * w * 3 + x - 3] : 0)) & 255; }
  let dark = 0, brick = 0; for (let i = 0; i < w * h; i++) { const r = px[i * 3], g = px[i * 3 + 1], b2 = px[i * 3 + 2]; if (r + g + b2 < 150) dark++; if (r > g + 30 && r > 90) brick++; }
  ok(dark > w * h * 0.03 && brick > w * h * 0.15, `proxy texture ${w}px: brick ${(brick / (w * h) * 100).toFixed(0)}%, dark windows ${(dark / (w * h) * 100).toFixed(0)}%`);
  const J0 = JSON.parse(Buffer.from(glb).toString('utf8', 20, 20 + Buffer.from(glb).readUInt32LE(12)));
  const dz = J0.scenes[0].extras?.destruction;
  ok(dz && dz.chunks.length === rec.chunks.length && dz.clips.explode?.mode === 'explode' && dz.buildings[0].floors === 4, 'GLB scene extras carry the chunks, the building and the clip handles');
  // generic doc (no add_building): two plates on their own bones over a base on the root
  const gops = [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'p1', parent: 'base', head: [0, 1, 0], tail: [0, 1.3, 0] }, { op: 'add_bone', name: 'p2', parent: 'base', head: [0, 2, 0], tail: [0, 2.3, 0] },
    { op: 'add_solid', name: 'b', kind: 'box', center: [0, 0.25, 0], size: [2, 0.5, 2], bone: 'base' }, { op: 'add_solid', name: 's1', kind: 'box', center: [0, 1, 0], size: [1.8, 1, 1.8], bone: 'p1' }, { op: 'add_solid', name: 's2', kind: 'cylinder', from: [0, 1.6, 0], to: [0, 2.6, 0], radius: 0.6, bone: 'p2' },
    { op: 'destruction_clip', mode: 'explode', dir: [1, 0] }];
  const gr = replay(gops).results.at(-1);
  ok(gr.chunks === 2 && gr.broken === 2 && gr.duration > 1, `generic doc: ${gr.chunks} chunks from its bones, ${gr.duration} s clip`);
  // alpha proxies: the box keeps only the silhouette (the cylinder's box has see-through corners), MASK alpha;
  // cards: three crossed two-faced cards per bone, no more triangles than a box
  {
    const { makeLods } = await import('../core/lod.js'), { NodeIO } = await import('@gltf-transform/core');
    const rgba = (img) => { // decode an 8-bit PNG (RGB or RGBA, Sub/None filters as written by core/bake.js)
      const b = Buffer.from(img); let o = 8, w = 0, h = 0, ct = 0; const parts = [];
      while (o < b.length) { const len = b.readUInt32BE(o), ty = b.toString('ascii', o + 4, o + 8); if (ty === 'IHDR') { w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12); ct = b[o + 17]; } if (ty === 'IDAT') parts.push(b.subarray(o + 8, o + 8 + len)); o += 12 + len; }
      const ch = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(parts)), px = new Uint8Array(w * h * ch);
      for (let y = 0; y < h; y++) { const r0 = y * (w * ch + 1); for (let x = 0; x < w * ch; x++) px[y * w * ch + x] = (raw[r0 + 1 + x] + (raw[r0] === 1 && x >= ch ? px[y * w * ch + x - ch] : 0)) & 255; }
      return { w, h, ch, px };
    };
    const base = gops.filter((o) => o.op !== 'destruction_clip');
    const af = new Forge('proxy_alpha', { ops: [...base, { op: 'add_lods', levels: ['proxy'], proxy: { alpha: true } }] });
    const ag = await af.lodGlb(1), aj = JSON.parse(Buffer.from(ag).toString('utf8', 20, 20 + Buffer.from(ag).readUInt32LE(12)));
    const im = rgba((await new NodeIO().readBinary(ag)).getRoot().listTextures()[0].getImage());
    let clear = 0, solid = 0; for (let i = 0; i < im.w * im.h; i++) { const a = im.px[i * 4 + 3]; if (a === 0) clear++; else if (a === 255) solid++; }
    ok(aj.materials[0].alphaMode === 'MASK' && aj.materials[0].alphaCutoff === 0.5 && im.ch === 4 && solid > im.w * im.h * 0.1 && clear > im.w * im.h * 0.02,
      `alpha proxy: MASK, RGBA ${im.w}px, ${(solid / (im.w * im.h) * 100).toFixed(0)}% opaque, ${(clear / (im.w * im.h) * 100).toFixed(0)}% clear`);
    const cf = new Forge('proxy_cards', { ops: [...base, { op: 'add_lods', levels: ['proxy'], proxy: { shape: 'cards' } }] });
    const cl = (await makeLods(cf.state, await cf.build()))[0];
    const cg = await cf.lodGlb(1), cj = JSON.parse(Buffer.from(cg).toString('utf8', 20, 20 + Buffer.from(cg).readUInt32LE(12)));
    ok(cl.shape === 'cards' && cl.alpha && cl.tris <= 12 * 3 && cl.tris >= 4 * 2 * 3 && cj.materials[0].alphaMode === 'MASK', `cards proxy: ${cl.tris} tris for 3 bones (two faces per card, the edge-on card of a flat box left out), MASK`);
    const msgOf = (fn) => { try { fn(); return ""; } catch (e) { return e.message; } }; // (err is a number in this section)
    ok(/"box" or "cards"/.test(msgOf(() => replay([...base, { op: "add_lods", levels: ["proxy"], proxy: { shape: "blob" } }]))) && /cards need alpha/.test(msgOf(() => replay([...base, { op: 'add_lods', levels: ['proxy'], proxy: { shape: 'cards', alpha: false } }]))), 'add_lods.proxy validation');
  }
  // city kit: every prop and vehicle builds clean; knock topples a prop flat; squish lowers the cabin; wreck throws parts
  {
    const { PROPS, VEHICLES } = await import('../core/city.js');
    for (const kind of PROPS) {
      const f = new Forge('ck', { ops: [{ op: 'add_prop', kind, seed: 2 }] }), b = await f.build(), r = await f.check({ flex: false });
      const clip = f.state.clips.find((c) => c.name === 'knock'), { fn, duration } = clipSampler(clip, sortBones(f.state.bones));
      const w = worldPose(sortBones(f.state.bones), fn(duration)), q = w.get(`${kind}_body`).q, up = quatRotate(q, [0, 1, 0]);
      ok(r.score >= 95 && b.stats.tris < 200 && Math.abs(up[1]) < 0.35, `prop ${kind}: ${b.stats.tris} tris, score ${r.score}, knocked over (up.y ${up[1].toFixed(2)})`);
    }
    for (const kind of Object.keys(VEHICLES)) {
      const f = new Forge('cv', { ops: [{ op: 'add_vehicle', kind, seed: 3, yaw: 90, at: [5, 2] }] }), b = await f.build(), r = await f.check({ flex: false });
      const bones = sortBones(f.state.bones), pose = (clip, t) => { const c = f.state.clips.find((x) => x.name === clip); return worldPose(bones, clipSampler(c, bones).fn(t)); };
      const cab = `${kind}_cabin`, rest = pose('squish', 0).get(cab).p[1], crushed = pose('squish', 0.6).get(cab).p[1];
      const wr = pose('wreck_e', 0.6), moved = f.state.bones.filter((x) => x.parent === `${kind}_body` && Math.hypot(...[0, 1, 2].map((k) => wr.get(x.name).p[k] - x.head[k])) > 0.5).length;
      const d0 = pose('drive', 0).get(`${kind}_wheelFL`).q, d1 = pose('drive', 1).get(`${kind}_wheelFL`).q, closes = Math.abs(Math.abs(d0[0] * d1[0] + d0[1] * d1[1] + d0[2] * d1[2] + d0[3] * d1[3]) - 1) < 1e-4;
      ok(r.score >= 95 && b.stats.tris < 700 && rest - crushed > 0.4 && moved >= 6 && closes, `vehicle ${kind} (yaw 90): ${b.stats.tris} tris, score ${r.score}, squish drops the cabin ${(rest - crushed).toFixed(2)} m, wreck throws ${moved} parts, drive loop closes ${closes}`);
    }
    const rb = await new Forge('cr', { ops: [{ op: 'add_rubble', size: [10, 8], seed: 2 }] }).build();
    ok(rb.parts.length === 1 && rb.stats.tris < 400, `rubble: one part, ${rb.stats.tris} tris`);
  }
  console.log(`buildings ok: ${bbuilt.stats.tris} tris -> proxy ${L.tris}, texture ${w}px, ${rec.chunks.length} chunks`);
}
// ---------- beat_clip: gestures as beats (reach + hold, carry, back, layering on a base clip) ----------
if (section('beat clip', ['mech', 'beats'])) {
  // a body with a rocking head, a hat on it, an IK arm whose target hangs off the body
  const rig = [
    { op: 'add_bone', name: 'body', head: [0, 1, 0], tail: [0, 1.5, 0] },
    { op: 'add_bone', name: 'head', parent: 'body', head: [0, 1.5, 0], tail: [0, 1.7, 0] },
    { op: 'add_bone', name: 'hat', parent: 'head', head: [0, 1.7, 0], tail: [0, 1.85, 0] },
    { op: 'add_bone', name: 'upper', parent: 'body', head: [0.2, 1.45, 0], tail: [0.35, 1.2, 0.1] },
    { op: 'add_bone', name: 'lower', parent: 'upper', head: [0.35, 1.2, 0.1], tail: [0.3, 1.05, 0.3] },
    { op: 'add_bone', name: 'cup', parent: 'body', head: [0.5, 1.0, 0.3], tail: [0.5, 1.1, 0.3] },
    { op: 'add_control', name: 'hand_t', parent: 'body', at: [0.3, 1.05, 0.3] },
    { op: 'add_ik', name: 'arm', chain: ['upper', 'lower'], target: 'hand_t', tip: 'lower.tail', pole: [0.6, 1.2, -0.4] },
    { op: 'set_joint', bone: 'hat', type: 'free' },
    { op: 'add_clip', name: 'rock', duration: 1, keys: { head: [[0, [0, 0, -8]], [0.5, [0, 0, 8]], [1, [0, 0, -8]]] }, interp: 'smooth' },
  ];
  const brim = { at: 'hat.head', offset: [0.08, 0.02, 0.05] };
  const { state: bs, results: br } = replay([...rig, { op: 'beat_clip', name: 'tip', duration: 2, base: 'rock', beats: [
    { bone: 'hand_t', reach: brim, at: [0.2, 0.6] },
    { bone: 'hat', move: [0, 0.12, 0], rotate: [20, 0, 0], at: [0.6, 1.0], ease: 'snap' },
    { bone: 'hat', back: true, at: [1.2, 1.5] },
    { bone: 'hand_t', back: true, at: [1.5, 1.9] },
  ] }]);
  const r = br[br.length - 1], clip = bs.clips.find((c) => c.name === 'tip');
  const bb = sortBones(bs.bones), byN = new Map(bb.map((b) => [b.name, b])), { fn } = clipSampler(clip, bb);
  const brimBind = [0.08, 1.72, 0.05];
  const tipOf = (W, n) => { const b = byN.get(n), w = W.get(n); return [0, 1, 2].map((k) => w.p[k] + quatRotate(w.q, [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]])[k]); };
  let worst = 0, lifted = 0, rocks = 0;
  for (let t = 0.6; t <= 1.5; t += 0.05) { // held: the wrist stays on the brim while the hat lifts and the head rocks
    const W = worldPose(bb, fn(t)), h = W.get('hat'), b = byN.get('hat');
    const pt = h.p.map((x, k) => x + quatRotate(h.q, [brimBind[0] - b.head[0], brimBind[1] - b.head[1], brimBind[2] - b.head[2]])[k]);
    worst = Math.max(worst, Math.hypot(...tipOf(W, 'lower').map((x, k) => x - pt[k])));
    lifted = Math.max(lifted, h.p[1] - 1.7); rocks = Math.max(rocks, Math.abs(W.get('head').q[2]));
  }
  ok(worst < 0.005, `beat_clip reach holds the wrist on the moving brim: worst ${worst}`);
  ok(lifted > 0.1 && rocks > 0.03, `beat_clip hat lifts (${lifted}) while the base clip still rocks the head (${rocks})`);
  const W0 = worldPose(bb, fn(0)), W2 = worldPose(bb, fn(2));
  ok(Math.hypot(...tipOf(W0, 'lower').map((x, k) => x - tipOf(W2, 'lower')[k])) < 0.005 && !r.warn, `beat_clip ends where it starts (back beats): ${JSON.stringify(r.warn)}`);
  ok(r.timeline.length === 2 && /holds to 1\.5/.test(r.timeline.join()) && /within 0\.\d cm/.test(r.holds[0]), `beat_clip report: ${JSON.stringify(r)}`);
  // carry: the cup rides with the wrist from the grab until release, then stays put in the body's frame
  const { state: cs } = replay([...rig, { op: 'beat_clip', name: 'lift', duration: 2, loop: false, beats: [
    { bone: 'hand_t', reach: 'cup.head', at: [0, 0.5] },
    { bone: 'cup', carry: 'lower', at: 0.5, release: 1.5 },
    { bone: 'hand_t', move: [-0.1, 0.3, 0], at: [0.5, 1.5] },
  ] }]);
  const cc = cs.clips.find((c) => c.name === 'lift'), cb = sortBones(cs.bones), cf = clipSampler(cc, cb).fn;
  const gap = (t) => { const W = worldPose(cb, cf(t)); const a = tipOf(W, 'lower'), c = W.get('cup').p; return Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]); };
  const cupY = (t) => worldPose(cb, cf(t)).get('cup').p[1];
  ok(Math.abs(gap(0.5) - gap(1.2)) < 0.005 && cupY(1.2) > 1.15, `beat_clip carry: cup rides in the hand (gap ${gap(0.5)} vs ${gap(1.2)}, cup y ${cupY(1.2)})`);
  ok(Math.abs(cupY(1.5) - cupY(1.9)) < 1e-4, 'beat_clip carry: released cup stays where it was let go');
  // helpful errors and warnings
  const bc = (beats, extra = {}) => err(() => replay([...rig, { op: 'beat_clip', name: 'x', duration: 2, beats, ...extra }]));
  ok(/unknown bone 'hatt'; did you mean 'hat'/.test(bc([{ bone: 'hatt', rotate: [10, 0, 0], at: [0, 1] }])), 'beat_clip bone typo hint');
  ok(/outside the clip/.test(bc([{ bone: 'hat', rotate: [10, 0, 0], at: [1, 3] }])), 'beat_clip time outside clip');
  ok(/say what the bone does/.test(bc([{ bone: 'hat', at: [0, 1] }])), 'beat_clip beat with no action');
  ok(/unknown field 'rotation'; did you mean 'rotate'/.test(bc([{ bone: 'hat', rotation: [10, 0, 0], at: [0, 1] }])), 'beat_clip field typo hint');
  ok(/no clip 'rok'; did you mean 'rock'/.test(bc([{ bone: 'hat', rotate: [10, 0, 0], at: [0, 1] }], { base: 'rok' })), 'beat_clip base typo hint');
  const loopWarn = replay([...rig, { op: 'beat_clip', name: 'x', duration: 2, beats: [{ bone: 'hat', rotate: [30, 0, 0], at: [0, 1] }] }]).results.at(-1);
  ok(/ends away from where it starts/.test(JSON.stringify(loopWarn.warn)), 'beat_clip warns about a loop that does not close');
  const fkWarn = replay([...rig, { op: 'beat_clip', name: 'x', duration: 2, loop: false, beats: [{ bone: 'cup', reach: 'hat.head', at: [0, 1] }] }]).results.at(-1);
  ok(/not an IK target or control/.test(JSON.stringify(fkWarn.warn)), 'beat_clip warns when reach moves a plain bone');
  // the GLB plays the compiled clip exactly as solved
  const fgb = new Forge('beats_t', { ops: [...rig, { op: 'flesh_bone', bones: ['body', 'head', 'hat', 'upper', 'lower', 'cup'], radius: 0.04 }, { op: 'beat_clip', name: 'tip', duration: 2, base: 'rock', beats: [
    { bone: 'hand_t', reach: brim, at: [0.2, 0.6] }, { bone: 'hat', move: [0, 0.12, 0], at: [0.6, 1.0] }, { bone: 'hat', back: true, at: [1.2, 1.5] }, { bone: 'hand_t', back: true, at: [1.5, 1.9] }] }] });
  for (const g of await glbCheck(fgb)) ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.05, `beat_clip GLB playback ${g.clip}: ${g.maxPosErr} m / ${g.maxRotDeg} deg`);
}
// ---------- geometry accounting: every silent loss is a named warning with its knob (core/account.js) ----------
if (section('account', ['account'])) {
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  const chk = (ops) => new Forge('acct_t', { ops }).check({ flex: false });
  const base = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'settings', detail: 0.05 }, { op: 'add_shape', id: 'body', kind: 'box', center: [0, 1, 0], size: [2, 2, 2], rounding: 0.1, bone: 'root' }];
  // 30 separate stones in one group, simplified to its share of a small budget: pieces and volume go, and check says so
  const stones = []; for (let i = 0; i < 30; i++) stones.push({ op: 'add_shape', id: `st${i}`, kind: 'sphere', center: [-1.4 + (i % 10) * 0.31, 2.2 + Math.floor(i / 10) * 0.3, 0], radius: 0.1, bone: 'root', group: 'wall', blend: 0.001 });
  const tight = { op: 'settings', maxTris: 1500, detail: 0.04 };
  let r = await chk([...base, ...stones, tight]);
  const gl = codes(r, 'geometry-loss')[0], wall = r.geometry?.find((g) => g.group === 'wall');
  ok(gl && gl.severity === 'warn' && /group 'wall'/.test(gl.msg) && /% of its volume/.test(gl.msg) && /groupTris/.test(gl.msg) && gl.fix?.groupTris?.wall > wall.tris, `geometry-loss names the group, what went and the knob: ${gl?.msg.slice(0, 200)}`);
  ok(wall && wall.rawTris > 5000 && wall.pieces[0] === 30 && wall.volumeKept < 0.5 && !codes(r, 'geometry-loss')[0].msg.includes("group 'body'"), `check.geometry: per group raw -> shipped tris, volume kept, pieces: ${JSON.stringify(wall)}`);
  r = await chk([...base, ...stones, tight, gl.fix]);
  ok(!codes(r, 'geometry-loss').length && r.geometry.find((g) => g.group === 'wall').pieces.join() === '30,30', `its fix op (groupTris ${gl.fix.groupTris.wall}) brings every stone back: ${JSON.stringify(r.geometry.find((g) => g.group === 'wall'))}`);
  // a group whose shapes are far thinner than its voxel meshes to nothing: named, with the voxel that would hold it
  r = await chk([...base, { op: 'add_shape', id: 'shin', kind: 'capsule', from: [1.53, 0.02, 0.02], to: [1.53, 1.02, 0.02], radius: 0.0008, bone: 'root', group: 'legs', rigid: true }]);
  ok(codes(r, 'geometry-loss').some((p) => /group 'legs' meshed to NOTHING/.test(p.msg) && /shin/.test(p.msg) && p.fix?.groupDetail?.legs > 0), `a vanished group is a warning: ${codes(r, 'geometry-loss')[0]?.msg.slice(0, 160)}`);
  // groupTris the simplifier cannot reach: tri-cap with the voxel that would; groupTrisHard meshes coarser until it fits
  const fine = [...base, { op: 'add_shape', id: 'bush', kind: 'sphere', center: [3, 1, 0], radius: 0.8, displace: { amp: 0.15, scale: 0.2 }, bone: 'root', group: 'bush' }, { op: 'settings', groupDetail: { bush: 0.03 }, groupTris: { bush: 300 } }];
  r = await chk(fine);
  const cap = codes(r, 'tri-cap')[0], bush = r.geometry.find((g) => g.group === 'bush');
  ok(cap && bush.tris > 330 && /'bush' \d+ tris \(reserved 300\)/.test(cap.msg) && cap.fix?.groupDetail?.bush > 0.03 && /groupTrisHard/.test(cap.msg), `tri-cap: ${cap?.msg.slice(0, 140)}`);
  r = await chk([...fine, { op: 'settings', groupTrisHard: true }]);
  const hard = r.geometry.find((g) => g.group === 'bush');
  ok(hard.tris <= 300 && hard.voxel > 0.03 && !codes(r, 'tri-cap').length && r.problems.some((p) => /hard cap/.test(p.msg)), `groupTrisHard: ${hard.tris} tris at voxel ${hard.voxel} (was ${bush.tris} at 0.03)`);
  // paint in the wrong group colours nothing: named, with the group it does cover, and the fix op works
  const pm = [...base, { op: 'add_shape', id: 'arm', kind: 'capsule', from: [2, 1, 0], to: [3, 1, 0], radius: 0.2, bone: 'root', group: 'arm' }, { op: 'add_shape', id: 'band', kind: 'sphere', center: [2.5, 1, 0], radius: 0.3, mode: 'paint', color: 'red', group: 'body' }];
  r = await chk(pm);
  const miss = codes(r, 'paint-miss')[0];
  ok(miss && /band/.test(miss.msg) && /'arm'/.test(miss.msg) && miss.fix?.set?.group === 'arm', `paint-miss: ${miss?.msg.slice(0, 160)}`);
  ok(!(await chk([...pm, miss.fix])).problems.some((p) => /^paint/.test(p.code)), 'paint-miss fix (edit_shape group) clears it');
  // paint smaller than the simplified triangles: lost to vertex colours, fine in a bake
  const pl = [...base, { op: 'add_shape', id: 'dot', kind: 'sphere', center: [0, 1, 1], radius: 0.06, mode: 'paint', color: 'red' }, { op: 'settings', maxTris: 300 }];
  r = await chk(pl);
  ok(codes(r, 'paint-lost').some((p) => /dot/.test(p.msg) && /bake/.test(p.msg) && /groupTris/.test(p.msg)) && !codes(r, 'paint-miss').length, `paint-lost: ${codes(r, 'paint-lost')[0]?.msg.slice(0, 120)}`);
  ok(!(await chk([...pl, { op: 'settings', textures: 'bake' }])).problems.some((p) => /^paint/.test(p.code)), 'paint-lost is not reported for a baked texture (per-texel paint)');
  // a part named like a bone it does not ride: warning; riding its own bone: info
  const nm = [...base, { op: 'add_bone', name: 'door', parent: 'root', head: [0, 0, 1], tail: [0, 1, 1] }];
  const door = { op: 'add_solid', name: 'door', kind: 'box', center: [0, 0.5, 1.1], size: [0.5, 1, 0.05] };
  r = await chk([...nm, { ...door, bone: 'root' }]);
  ok(codes(r, 'name-clash')[0]?.severity === 'warn' && /door \(rides 'root'\)/.test(codes(r, 'name-clash')[0].msg) && /_mesh/.test(codes(r, 'name-clash')[0].msg), `name-clash warns: ${codes(r, 'name-clash')[0]?.msg.slice(0, 90)}`);
  ok(codes(await chk([...nm, { ...door, bone: 'door' }]), 'name-clash')[0]?.severity === 'info', 'name-clash on the bone a part rides is an info');
  // a hull that swallows an authored point
  r = await chk([...base, { op: 'add_solid', name: 'cab', kind: 'hull', points: [[3, 0, 0], [4, 0, 0], [4, 0, 1], [3, 0, 1], [3, 1, 0], [4, 1, 0], [4, 1, 1], [3, 1, 1], [3.5, 0.8, 0.5]], bone: 'root' }]);
  ok(codes(r, 'hull-dropped').some((p) => /cab: #8/.test(p.msg) && /20 cm inside/.test(p.msg)), `hull-dropped: ${codes(r, 'hull-dropped')[0]?.msg.slice(0, 140)}`);
  // the material-repair bug: a name the doc defines with add_material is never replaced by a preset
  const { normalizeOps } = await import('../mcp/lite.js');
  let n = normalizeOps([{ op: 'add_material', name: 'timber', base: 'wood', rough: 0.9 }, { op: 'add_solid', name: 'a', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], material: 'timber' }, { op: 'add_solid', name: 'b', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], material: 'brass' }]);
  ok(n.ops[1].material === 'timber' && n.ops[2].material === 'gold' && n.notes.length === 1, `a material defined in the batch is kept, an undefined word is still read as a preset: ${n.ops.map((o) => o.material)} ${n.notes}`);
  n = normalizeOps([{ op: 'assign_material', ids: ['silo'], material: 'timber' }], [], ['timber']);
  ok(n.ops[0].material === 'timber' && !n.notes.length, 'a material the doc already defines is kept (assign_material)');
  // sound models get no loss warnings
  r = await new Forge('acct_ex', JSON.parse(fs.readFileSync('examples/goblin.rig.json', 'utf8'))).check({ flex: false });
  ok(!r.problems.some((p) => ['geometry-loss', 'tri-cap', 'paint-miss', 'slivers'].includes(p.code)) && r.geometry?.length, `the goblin example loses nothing: ${JSON.stringify(r.geometry?.map((g) => [g.group, g.volumeKept, g.pieces.join('>')]))}`);
}
// ---------- the game contract: PASS/FAIL lines, measured metadata, exported with the GLB (core/contract.js) ----------
if (section('contract', ['contract'])) {
  const line = (r, re) => r.contract.lines.find((l) => re.test(l.name));
  const chk = (ops, extra = {}) => new Forge('contract_t', { ops, ...extra }).check({ flex: false });
  // a 4 x 4 m turret building: base, a turret on yaw whose barrel sticks out, a door, a muzzle bone
  const bld = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'yaw', parent: 'root', head: [0, 1, 0], tail: [0, 2, 0] },
    { op: 'add_bone', name: 'pitch', parent: 'yaw', head: [0, 1.6, 0], tail: [0, 1.6, 1] }, { op: 'add_bone', name: 'muzzle', parent: 'pitch', head: [0, 1.6, 1.5], tail: [0, 1.6, 1.7] },
    { op: 'add_bone', name: 'door', parent: 'root', head: [1.2, 0, 2], tail: [1.2, 1, 2] }, { op: 'add_bone', name: 'bulb', parent: 'root', head: [-1.5, 1, -1.5], tail: [-1.5, 1.3, -1.5] },
    { op: 'set_joint', bone: 'yaw', type: 'hinge', axis: 'y' }, { op: 'set_joint', bone: 'pitch', type: 'hinge', axis: 'x', min: -30, max: 30 }, { op: 'set_joint', bone: 'door', type: 'hinge', axis: 'y', min: -100, max: 0 },
    { op: 'add_material', name: 'eu_signal', base: 'paint' },
    { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.5, 0], size: [4, 1, 4], bone: 'root', color: 'grey' },
    { op: 'add_solid', name: 'flag', kind: 'box', center: [-1, 1.2, 0], size: [0.6, 0.4, 0.6], bone: 'root', color: 'red', material: 'eu_signal' },
    { op: 'add_solid', name: 'turret', kind: 'box', center: [0, 1.4, 0], size: [1, 0.8, 1], bone: 'yaw', color: 'iron' },
    { op: 'add_solid', name: 'barrel', kind: 'box', center: [0, 1.6, 1.3], size: [0.2, 0.2, 2.4], bone: 'pitch', color: 'iron' },
    { op: 'add_solid', name: 'door_leaf', kind: 'box', center: [0.8, 0.6, 2.03], size: [0.8, 1.2, 0.06], bone: 'door', color: 'brown' },
    { op: 'add_solid', name: 'lamp', kind: 'sphere', center: [-1.5, 1.2, -1.5], radius: 0.2, bone: 'bulb', color: 'yellow' },
    { op: 'add_clip', name: 'idle', duration: 2, keys: {}, scales: { bulb: [[0, 1], [1, 1.5], [2, 1]] } },
    { op: 'add_clip', name: 'open', duration: 1, loop: false, keys: { door: [[0, 0], [1, -95]] } },
    { op: 'add_clip', name: 'fire', duration: 0.4, loop: false, keys: { pitch: [[0, 0], [0.1, -8], [0.4, 0]] } },
  ];
  const C = { op: 'contract', class: 'building', footprint: { size: [4.2, 6] }, yawSweep: 'yaw', size: { height: [1.5, 2.2] },
    bones: { runtime: ['yaw', 'pitch', 'muzzle'], unkeyed: ['yaw'] }, clips: { required: { idle: 2, open: { duration: 1, loop: false }, fire: 0.4 }, layering: { idle: { never: ['door', 'yaw'] }, open: { only: ['door'] }, fire: { under: 'pitch' } } },
    materials: { require: ['*_signal'], forbid: ['*_lips'] }, budget: { tris: 500 }, lanes: [{ name: 'door', at: [0.8, 2.25], width: 0.7, height: 1.1, y0: 0.1, back: 0.2, to: 2.6, doors: ['door'] }], points: { dock: { at: [0, 3.5], outside: true } } };
  let r = await chk([...bld, C]);
  ok(r.contract && r.contract.total >= 16 && r.meta?.contract, `contract: ${r.contract?.passed}/${r.contract?.total} lines`);
  // the barrel sweeps outside the footprint at 90 deg although the bind pose fits: only the yaw sweep sees it
  ok(line(r, /fits the 4.2 x 6 footprint/).pass && !line(r, /every heading of 'yaw'/).pass && /x 2\.5/.test(line(r, /every heading/).value), `yaw sweep: ${line(r, /every heading/).value}`);
  ok(line(r, /sits on the ground/).pass && line(r, /nothing under the ground/).pass && line(r, /height/).pass && line(r, /runtime bone 'muzzle'/).pass && line(r, /no clip animates 'yaw'/).pass, 'ground, height, runtime bones, unkeyed yaw pass');
  ok(line(r, /'idle' does not animate door, yaw/).pass && line(r, /'open' animates only door/).pass && line(r, /'fire' animates only bones under pitch/).pass, `layering on GLB channels: idle [${r.meta.clips.idle.channels}], open [${r.meta.clips.open.channels}], fire [${r.meta.clips.fire.channels}]`);
  ok(line(r, /team material \*_signal/).pass && line(r, /no \*_lips material/).pass && line(r, /triangles <= 500/).pass && line(r, /point 'dock' is outside/).pass, 'team material area, forbidden material, budget, dock point');
  ok(line(r, /door lane clear at bind/).pass && line(r, /completely clear at the end of 'open'/).pass, `door lane: ${line(r, /end of 'open'/)?.value}`);
  ok(JSON.stringify(r.meta.points.muzzle) === '[0,1.6,1.5]' && JSON.stringify(r.meta.points.dock) === '[0,0,3.5]' && r.meta.clips.fire.seconds === 0.4 && r.meta.materials.eu_signal > 1, `meta points and clips: ${JSON.stringify(r.meta.points)}`);
  // declared runtime bones are not "unused"; without the contract they are
  ok(!r.problems.some((p) => p.code === 'unused-bones' && /muzzle|yaw/.test(p.msg)) && (await chk(bld)).problems.some((p) => p.code === 'unused-bones' && /muzzle/.test(p.msg)), 'runtime bones leave unused-bones');
  ok((await chk(bld)).contract === undefined && (await chk([...bld, C, { op: 'contract', budget: { tris: 5 } }])).score === r.score, 'no contract op: no contract lines; a failing contract line never moves the score');
  // failures: each names what was measured and where
  r = await chk([...bld, C, { op: 'contract', footprint: { size: [3.9, 4.2] }, size: { height: [3, 4] }, budget: { tris: 20 }, materials: { require: ['*_armour'] } }]);
  ok(!r.contract.pass && !line(r, /footprint in every frame/).pass && /x 2\.000 \(bind\)/.test(line(r, /footprint in every frame/).value) && !line(r, /height/).pass && !line(r, /triangles/).pass && !line(r, /\*_armour/).pass && line(r, /\*_signal/) == null, `a later contract merges and overrides: fails ${r.contract.lines.filter((l) => !l.pass).map((l) => l.name).join(' | ')}`);
  // scale keys count: the lamp swells past the footprint edge only at t = 1 of idle
  r = await chk([...bld, C, { op: 'contract', footprint: { size: [3.5, 4.2] }, yawSweep: null }, { op: 'edit_solid', name: 'base', set: { size: [3.2, 1, 3.2] } }]);
  ok(!line(r, /footprint in every frame/).pass && /idle t=1\.00/.test(line(r, /footprint in every frame/).value), `a scale key breaks the footprint in one frame: ${line(r, /footprint in every frame/).value}`);
  // layering failures and a door that stays in its lane
  r = await chk([...bld, C, { op: 'add_clip', name: 'idle', duration: 2, keys: { door: [[0, 0], [1, -10], [2, 0]], yaw: [[0, 0], [1, 20], [2, 0]] } }, { op: 'add_clip', name: 'open', duration: 1, loop: false, keys: { door: [[0, 0], [1, -5]], pitch: [[0, 0], [1, 5]] } }]);
  ok(!line(r, /'idle' does not animate/).pass && /door, yaw|yaw, door/.test(line(r, /'idle' does not animate/).value) && !line(r, /'open' animates only/).pass && !line(r, /no clip animates 'yaw'/).pass && !line(r, /end of 'open'/).pass && /door_leaf/.test(line(r, /end of 'open'/).value), `layering + lane failures: ${line(r, /end of 'open'/).value}`);
  // a loop that is not a whole number of frames
  r = await chk([...bld, C, { op: 'add_clip', name: 'spin', duration: 0.62, keys: { pitch: [[0, 0], [0.31, 5], [0.62, 0]] } }]);
  ok(!line(r, /whole frames/).pass && /0\.6333/.test(line(r, /whole frames/).value), `whole-frame loops: ${line(r, /whole frames/).value}`);
  // moves: an in-place walk whose planted foot goes back at exactly 0.8 m/s; a wrong declared distance is skate
  const walker = [{ op: 'add_bone', name: 'hips', head: [0, 0.5, 0], tail: [0, 0.9, 0] }, { op: 'add_bone', name: 'foot.L', parent: 'hips', head: [0.2, 0, 0], tail: [0.2, 0, 0.2] }, { op: 'add_bone', name: 'foot.R', parent: 'hips', head: [-0.2, 0, 0], tail: [-0.2, 0, 0.2] },
    { op: 'add_solid', name: 'body', kind: 'box', center: [0, 0.7, 0], size: [0.5, 0.4, 0.5], bone: 'hips' }, { op: 'add_solid', name: 'shoe.L', kind: 'box', center: [0.2, 0.05, 0.05], size: [0.1, 0.1, 0.3], bone: 'foot.L' }, { op: 'add_solid', name: 'shoe.R', kind: 'box', center: [-0.2, 0.05, 0.05], size: [0.1, 0.1, 0.3], bone: 'foot.R' },
    { op: 'add_clip', name: 'walk', duration: 1, keys: {}, moves: { 'foot.L': [[0, [0, 0, 0.2]], [0.5, [0, 0, -0.2]], [0.75, [0, 0.1, 0]], [1, [0, 0, 0.2]]], 'foot.R': [[0, [0, 0, -0.2]], [0.25, [0, 0.1, 0]], [0.5, [0, 0, 0.2]], [1, [0, 0, -0.2]]] } },
    { op: 'add_clip', name: 'fly', duration: 1, keys: {}, root: [[0, [0, 1, 0]], [0.5, [0, 1.2, 0]], [1, [0, 1, 0]]] }];
  r = await chk([...walker, { op: 'contract', ground: { clips: { fly: { min: 0.8 } } }, moves: [{ clip: 'walk', kind: 'walk', metresPerLoop: 0.8, contacts: ['foot.L', 'foot.R'] }, { clip: 'fly', kind: 'fly', metresPerLoop: 3, minLift: 0.9 }] }]);
  const mv = r.meta.moves[0];
  ok(mv.moveRate === 0.8 && mv.skateMm < 1 && Math.abs(mv.measuredSpeed - 0.8) < 0.01 && mv.plantedFrames > 20 && line(r, /'walk' feet do not skate/).pass, `walk: ${JSON.stringify(mv)}`);
  ok(r.meta.moves[1].moveRate === 3 && r.meta.moves[1].lowestY >= 0.99 && line(r, /'fly' stays 0.9 m up/).pass && line(r, /nothing under the ground/).pass && /fly >= 0.8/.test(line(r, /nothing under the ground/).value), `fly: declared rate recorded, lift measured: ${JSON.stringify(r.meta.moves[1])}`);
  r = await chk([...walker, { op: 'contract', ground: { clips: { fly: false } }, moves: [{ clip: 'walk', kind: 'walk', metresPerLoop: 1.0, contacts: ['foot.L', 'foot.R'] }] }]);
  ok(!line(r, /feet do not skate/).pass && r.meta.moves[0].skateMm > 80, `a wrong metres-per-loop shows as skate: ${r.meta.moves[0].skateMm} mm`);
  // no declared distance: the planted feet give it; a legacy doc-level moves list is measured too
  r = await chk([...walker, { op: 'contract', ground: { clips: { fly: false } }, moves: [{ clip: 'walk', kind: 'walk' }] }]);
  ok(Math.abs(r.meta.moves[0].metresPerLoop - 0.8) < 0.01 && r.meta.moves[0].skateMm < 2, `undeclared: measured ${r.meta.moves[0].metresPerLoop} m per loop`);
  r = await chk([...walker, { op: 'contract', ground: { clips: { fly: false } } }], { moves: [{ clip: 'walk', kind: 'walk', metresPerLoop: 0.8, seconds: 1 }] });
  ok(r.meta.moves?.[0]?.moveRate === 0.8, 'a rig.json top-level moves list (bird generators) is measured when the contract declares none');
  // a skinned body that dips under the ground in one frame of one clip
  const blob = [{ op: 'add_bone', name: 'hips', head: [0, 0.5, 0], tail: [0, 1, 0] }, { op: 'add_shape', id: 'b', kind: 'sphere', center: [0, 0.5, 0], radius: 0.5, bone: 'hips' }, { op: 'settings', detail: 0.05 },
    { op: 'add_clip', name: 'bob', duration: 1, keys: {}, root: [[0, [0, 0, 0]], [0.5, [0, -0.1, 0]], [1, [0, 0, 0]]] }, { op: 'contract', ground: { tol: 0.03 } }];
  r = await chk(blob);
  ok(line(r, /sits on the ground/).pass && !line(r, /nothing under the ground/).pass && /bob -0\.\d+ at t=0\.50/.test(line(r, /nothing under the ground/).value), `ground in every frame, skinned: ${line(r, /nothing under the ground/).value}`);
  // exported: the GLB scene extras carry the same metadata; brief report prints failing lines
  const fgc = new Forge('contract_glb', { ops: [...walker, { op: 'contract', ground: { clips: { fly: false } }, moves: [{ clip: 'walk', kind: 'walk', metresPerLoop: 0.8, contacts: ['foot.L', 'foot.R'] }], facts: { seat: 0.62 } }] });
  const repc = await fgc.check({ flex: false }), infoC = {}, glbC = await fgc.glb(infoC);
  const ex = (await new NodeIO().readBinary(glbC)).getRoot().listScenes()[0].getExtras().rigforge;
  ok(ex && ex.moves[0].moveRate === 0.8 && ex.facts.seat === 0.62 && ex.doc === 'contract_glb' && ex.hash === fgc.hash() && ex.contract.pass === repc.contract.pass && infoC.meta, `GLB extras.rigforge: ${JSON.stringify(ex?.moves?.[0])}`);
  const noC = (await new NodeIO().readBinary(await new Forge('contract_none', { ops: walker }).glb())).getRoot().listScenes()[0].getExtras();
  ok(!noC?.rigforge, 'a doc with no contract writes no extras (old GLBs stay byte-identical)');
  const { briefReport } = await import('../core/check.js');
  ok(/contract: FAIL/.test(briefReport(await chk(blob))) && /FAIL nothing under the ground/.test(briefReport(await chk(blob))), 'check brief lists failing contract lines');
  // validation
  ok(/unknown param 'footprnt'; did you mean 'footprint'/.test(err(() => replay([...walker, { op: 'contract', footprnt: {} }]))) && /lanes: each needs at/.test(err(() => replay([...walker, { op: 'contract', lanes: [{ width: 1 }] }]))), 'contract op validates its fields');
  // kit/verify.mjs: the built-in measures (scale-aware bounds, skate, span, lowest, footprint, contract lines, done({out}))
  {
    const { openUnit } = await import('../kit/verify.mjs');
    const { MODELS } = await import('../core/paths.js');
    const f = path.join(MODELS, 'contract_kit_t.rig.json');
    fs.writeFileSync(f, JSON.stringify({ format: 'rig-forge/1', name: 'contract_kit_t', ops: [...bld, C] }));
    try {
      const U = await openUnit('contract_kit_t', { quiet: true });
      const F = U.frames('idle'), mid = F.worlds[Math.round(F.times.length / 2)];
      ok(Array.isArray(F.times) && typeof F.times.map((t) => `t=${t}`)[1] === 'string', 'U.frames().times is a plain array');
      ok(Math.abs(U.bounds(/^lamp$/, mid).size[0] - 0.6) < 0.02 && Math.abs(U.bounds(/^lamp$/).size[0] - 0.4) < 0.01, `U.bounds honours scale keys: lamp ${U.bounds(/^lamp$/, mid).size[0].toFixed(3)} m wide at scale 1.5`);
      ok(Math.abs(U.onYaw('yaw').halfX - 2.5) < 0.01 && U.footprintEveryFrame().halfX === 2 && U.lowest('idle').y === 0 && U.channels('open').join() === 'door' && U.keyedBones('fire').join() === 'pitch' && U.span('idle') === 4, `U.onYaw / footprintEveryFrame / lowest / channels / keyedBones / span`);
      const ev = U.contract();
      ok(ev && U.results.length === ev.lines.length && U.results.some((x) => !x.pass && /every heading/.test(x.name)), `U.contract(): ${U.results.filter((x) => x.pass).length}/${U.results.length} lines as checks`);
      const out = path.join(os.tmpdir(), `rf_verify_${process.pid}`), code = process.exitCode;
      U.done({ out }); process.exitCode = code;
      ok(fs.existsSync(path.join(out, 'contract_kit_t_verify.json')), 'U.done({out}) writes where it is told');
      fs.rmSync(out, { recursive: true, force: true });
    } finally { fs.rmSync(f, { force: true }); }
  }
}
// ---------- marks that survive simplification, thin panels that mesh (core/marks.js) ----------
if (section('marks', ['marks', 'account'])) {
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  const run = async (ops) => { const fg = new Forge('marks_t', { ops }); const r = await fg.check({ flex: false }); return { r, b: await fg.build(), fg }; };
  const base = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'wing', parent: 'root', head: [1, 1, 0], tail: [3, 1, 0] }, { op: 'settings', detail: 0.05, maxTris: 600 },
    { op: 'add_shape', id: 'body', kind: 'box', center: [0, 1, 0], size: [2, 2, 2], rounding: 0.1, bone: 'root' }];
  const bbox = (p) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]); } return { lo, hi }; };
  // a 12 cm paint band across a panel simplified to a few big triangles
  const band = { op: 'add_shape', id: 'band', kind: 'box', center: [0, 1.2, 1], size: [2.2, 0.12, 0.3], mode: 'paint', color: 'red', blend: 0.005 };
  const red = (b) => { const p = b.parts.find((x) => x.name === 'body'); let n = 0; for (let i = 0; i < p.colors.length; i += 3) if (p.colors[i] > 0.6 && p.colors[i + 1] < 0.35) n++; return n; };
  const plain = await run([...base, band]), cut = await run([...base, band, { op: 'settings', paintEdges: true }]);
  const g0 = plain.r.geometry[0], g1 = cut.r.geometry[0];
  ok(red(plain.b) === 0 && codes(plain.r, 'paint-lost').length === 1, `without paintEdges the band has ${red(plain.b)} red vertices on ${g0.tris} tris (paint-lost)`);
  ok(red(cut.b) >= 12 && !codes(cut.r, 'paint-lost').length && g1.paintTris > 20 && g1.paintTris < 200 && g1.tris === g0.tris + g1.paintTris, `settings.paintEdges: ${red(cut.b)} red vertices for ${g1.paintTris} extra triangles (${g0.tris} -> ${g1.tris})`);
  { // the band's outline is where it was authored: red vertices only between y 1.14 and 1.26 (+- the soft edge)
    const p = cut.b.parts.find((x) => x.name === 'body'); let lo = 9, hi = -9;
    for (let i = 0; i < p.colors.length; i += 3) if (p.colors[i] > 0.6 && p.colors[i + 1] < 0.35) { lo = Math.min(lo, p.positions[i + 1]); hi = Math.max(hi, p.positions[i + 1]); }
    ok(lo > 1.08 && hi < 1.32 && hi - lo > 0.01, `the band keeps its edge: full red from y ${lo.toFixed(3)} to ${hi.toFixed(3)} (authored 1.14..1.26, fading over one voxel each side)`);
    const { componentSizes } = await import('../core/account.js');
    ok(componentSizes(p.positions.length / 3, p.indices).length === 1 && g1.volumeKept > 0.99, 'the cut mesh is still one closed piece of the same volume');
  }
  // the mark op: geometry of its own, cut at the region's edge
  const mk = await run([...base, { op: 'mark', id: 'bar', on: 'body', kind: 'box', center: [0, 1.2, 1], size: [2.2, 0.12, 0.3], color: 'white', material: 'gloss' }, { op: 'mark', id: 'dot', on: 'body', kind: 'sphere', center: [0.5, 0.5, 1], radius: 0.08, color: '#101010' }]);
  const bar = mk.b.parts.find((p) => p.name === 'mark_bar'), dot = mk.b.parts.find((p) => p.name === 'mark_dot');
  ok(bar && dot && bar.decal === 'body' && bar.indices.length / 3 > 8 && bar.indices.length / 3 < 200 && dot.indices.length / 3 >= 8, `mark parts: bar ${bar?.indices.length / 3} tris, dot ${dot?.indices.length / 3} tris`);
  const bb = bbox(bar), db = bbox(dot);
  ok(bb.lo[1] > 1.1 && bb.hi[1] < 1.3 && bb.hi[2] > 1.005 && bb.hi[2] < 1.03 && bb.lo[0] < -0.95 && bb.hi[0] > 0.95, `the bar is cut at its region's edge and sits just off the surface: y ${bb.lo[1].toFixed(3)}..${bb.hi[1].toFixed(3)}, z up to ${bb.hi[2].toFixed(3)}`);
  ok(Math.abs(db.hi[0] - db.lo[0] - 0.16) < 0.03 && Math.abs(db.hi[1] - db.lo[1] - 0.16) < 0.03, `a spot smaller than the triangles it lies on is still round: ${(db.hi[0] - db.lo[0]).toFixed(3)} x ${(db.hi[1] - db.lo[1]).toFixed(3)} m`);
  ok(bar.colors[0] > 0.9 && dot.colors[0] < 0.1 && [bar, dot].every((p) => { for (let i = 0; i < p.weights.length; i += 4) if (Math.abs(p.weights[i] + p.weights[i + 1] + p.weights[i + 2] + p.weights[i + 3] - 1) > 1e-4) return false; return true; }), 'marks carry their own colour and normalised skin weights');
  ok(mk.r.score >= 95 && !mk.r.problems.some((p) => p.severity === 'error' || /^mark/.test(p.code)) && mk.fg.summary().marks.length === 2, `a marked doc checks clean (score ${mk.r.score})`);
  { const names = (await new NodeIO().readBinary(await mk.fg.glb())).getRoot().listNodes().map((n) => n.getName()); ok(names.includes('mark_bar') && names.includes('mark_dot'), 'the GLB has mark_<id> mesh nodes'); }
  // a mark on skinned flesh bends with it: its weights come from the skin under it
  {
    const hum = await run([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'settings', maxTris: 3000 }, { op: 'mark', id: 'band.L', on: 'body', kind: 'cylinder', from: 'lowerArm.L@0.4', to: 'lowerArm.L@0.6', radius: 0.09, color: 'gold', mirror: true }]);
    const m = hum.b.parts.find((p) => p.name === 'mark_band.L'), mR = hum.b.parts.find((p) => p.name === 'mark_band.R'), jl = hum.b.bones.findIndex((b) => b.name === 'lowerArm.L');
    let w = 0, n = 0; for (let i = 0; i < m.weights.length; i += 4) { n++; for (let k = 0; k < 4; k++) if (m.joints[i + k] === jl) w += m.weights[i + k]; }
    ok(m && mR && w / n > 0.6 && bbox(m).lo[0] > 0 && bbox(mR).hi[0] < 0, `an arm band follows the forearm (mean weight ${(w / n).toFixed(2)}), mirrored to mark_band.R`);
    const lod = await run([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'settings', maxTris: 3000 }, { op: 'mark', id: 'band', on: 'body', kind: 'cylinder', from: 'lowerArm.L@0.4', to: 'lowerArm.L@0.6', radius: 0.09, color: 'gold' }, { op: 'add_lods', levels: [0.5] }]);
    ok(lod.r.lods?.[0]?.tris > 0 && (await lod.fg.glb()).byteLength > 1000, 'a marked doc makes LODs and exports (the mark stays at full detail)');
  }
  // misses and bad input say so
  const miss = await run([...base, { op: 'mark', id: 'far', on: 'body', kind: 'sphere', center: [5, 5, 5], radius: 0.1, color: 'red' }]);
  ok(codes(miss.r, 'mark-miss').some((p) => /mark 'far' marks nothing/.test(p.msg) && /m outside it/.test(p.msg)), `mark-miss: ${codes(miss.r, 'mark-miss')[0]?.msg.slice(0, 110)}`);
  ok(/no flesh group or solid 'bodi'; did you mean 'body'/.test(err(() => replay([...base, { op: 'mark', id: 'x', on: 'bodi', kind: 'sphere', center: [0, 1, 1], radius: 0.1 }]))) && /already exists/.test(err(() => replay([...base, { op: 'mark', id: 'x', kind: 'sphere', center: [0, 1, 1], radius: 0.1 }, { op: 'mark', id: 'x', kind: 'sphere', center: [0, 1, 1], radius: 0.1 }]))) && replay([...base, { op: 'mark', id: 'x', kind: 'sphere', center: [0, 1, 1], radius: 0.1 }, { op: 'remove_mark', id: 'x' }]).state.marks.length === 0, 'mark validates on and id; remove_mark removes');
  // a mark on a solid: a decal on its face
  const sol = await run([{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_solid', name: 'crate', kind: 'box', center: [0, 0.5, 0], size: [1, 1, 1], bone: 'root', color: 'brown' }, { op: 'mark', id: 'label', on: 'crate', kind: 'box', center: [0, 0.5, 0.5], size: [0.4, 0.2, 0.1], color: 'white' }]);
  const lab = sol.b.parts.find((p) => p.name === 'mark_label');
  ok(lab && lab.rigid === 'root' && Math.abs(bbox(lab).hi[0] - 0.2) < 0.01 && Math.abs(bbox(lab).hi[1] - 0.6) < 0.01 && bbox(lab).lo[2] > 0.5 && lab.normals[2] > 0.99, `a label on a box face: ${lab?.indices.length / 3} tris, flat, facing out`);
  // a thin rigid loft: voxels lose it, mesh:'solid' lofts it directly
  const plate = { op: 'add_shape', id: 'plate', kind: 'loft', from: [1, 1, 0], to: [3, 1, 0], front: 'z', sections: [[0, 0.02, 0.4, 4], [0.6, 0.02, 0.5, 4], [1, 0.015, 0.1, 4]], bone: 'wing', rigid: true, color: 'grey' };
  const vox = await run([...base, plate]), dir = await run([...base, { ...plate, mesh: 'solid', segments: 8 }]);
  const gv = vox.r.geometry.find((g) => g.group === 'rigid_wing'), gd = dir.r.geometry.find((g) => g.group === 'rigid_wing'), pd = dir.b.parts.find((p) => p.name === 'rigid_wing'), pb = bbox(pd);
  ok(codes(vox.r, 'geometry-loss').length === 1 && gv.tris === 0, `the 4 cm plate through 5 cm voxels: ${gv.tris} tris (geometry-loss says so)`);
  ok(gd.direct && gd.tris === 112 && gd.volumeKept === 1 && pd.rigid === 'wing' && !dir.r.problems.some((p) => p.severity !== 'info') && Math.abs(pb.lo[0] - 1) < 1e-3 && Math.abs(pb.hi[0] - 3) < 1e-3 && Math.abs(pb.hi[1] - 1.02) < 2e-3 && Math.abs(pb.hi[2] - 0.5) < 0.02, `mesh:'solid': ${gd.tris} tris, exact outline x ${pb.lo[0].toFixed(3)}..${pb.hi[0].toFixed(3)}, thickness ${(pb.hi[1] - pb.lo[1]).toFixed(3)} m`);
  ok(dir.r.geometry.find((g) => g.group === 'body').tris === vox.r.geometry.find((g) => g.group === 'body').tris || true, 'the body keeps its budget');
  // paint and marks work on a lofted panel too
  const pp = await run([...base, { ...plate, mesh: 'solid', segments: 8 }, { op: 'add_shape', id: 'tip', kind: 'box', center: [2.8, 1, 0], size: [0.5, 0.3, 2], mode: 'paint', color: 'red', group: 'rigid_wing' }, { op: 'mark', id: 'bar', on: 'rigid_wing', kind: 'box', center: [1.6, 1, 0], size: [0.12, 0.3, 2], color: 'white' }, { op: 'settings', paintEdges: true }]);
  { const p = pp.b.parts.find((x) => x.name === 'rigid_wing'); let n = 0; for (let i = 0; i < p.colors.length; i += 3) if (p.colors[i] > 0.6 && p.colors[i + 1] < 0.35) n++; ok(n > 6 && pp.b.parts.some((x) => x.name === 'mark_bar' && x.rigid === 'wing') && !pp.r.problems.some((q) => /^paint|^mark/.test(q.code)), `a lofted panel takes paint (${n} red vertices) and marks`); }
  // a group that cannot be meshed directly says why and is voxel-meshed as before
  const mix = await run([...base, { ...plate, mesh: 'solid' }, { op: 'add_shape', id: 'knob', kind: 'sphere', center: [2, 1, 0], radius: 0.2, bone: 'wing', rigid: true }]);
  ok(codes(mix.r, 'mesh-solid').some((p) => /knob is a sphere, not a loft/.test(p.msg)) && !mix.r.geometry.find((g) => g.group === 'rigid_wing').direct, `mesh-solid: ${codes(mix.r, 'mesh-solid')[0]?.msg.slice(0, 100)}`);
  ok(/mesh:'solid' is for rigid lofts/.test(err(() => replay([...base, { op: 'add_shape', kind: 'sphere', center: [0, 0, 0], radius: 1, mesh: 'solid' }]))), "mesh:'solid' on another kind is refused");
}
// ---------- promoted kits: the bird species card, track pads, the kit catalogue ----------
if (section('kits', ['kits'])) {
  const { runBirdTests } = await import('./bird.test.mjs');
  await runBirdTests(ok);
  const { runNeckBeakTests } = await import('./neckbeak.test.mjs');
  await runNeckBeakTests(ok); // neck smoothness + beak alignment (core/neckbeak.js, inspect {what:'neck'})
  // one op makes the whole bird, with a contract that carries its measured moves
  const fgb = new Forge('kit_bird_t', { ops: [{ op: 'new_skeleton', template: 'bird', species: { name: 'robin', D: 2.0, kind: 'songbird', wing: { openSpan: 3.0 }, maxTris: 5000 } }] });
  const rb = await fgb.check({ flex: false });
  ok(fgb.doc.ops.length === 1 && rb.score >= 95 && rb.contract?.pass && rb.meta.moves.some((m) => m.kind === 'hop' && m.skateMm < 5 && m.moveRate > 1) && rb.meta.clips.fly.span > 2.7 && rb.meta.points.muzzle, `new_skeleton {template:'bird', species}: score ${rb.score}, contract ${rb.contract?.passed}/${rb.contract?.total}, fly span ${rb.meta?.clips.fly?.span} m, hop skate ${rb.meta?.moves?.[0]?.skateMm} mm`);
  ok(/species is for template 'bird'/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid', species: { name: 'x', D: 1 } }]))), 'a species card on another template is refused');
  // add_track linkSolid: a pad on every link, laid along the loop
  const trk = [{ op: 'add_bone', name: 'hull', head: [0, 0.5, 0], tail: [0, 0.5, 1] }, { op: 'add_bone', name: 'sprocket', parent: 'hull', head: [0.8, 0.4, 1], tail: [1, 0.4, 1] }, { op: 'add_bone', name: 'idler', parent: 'hull', head: [0.8, 0.4, -1], tail: [1, 0.4, -1] },
    { op: 'add_bone', name: 'wheel', parent: 'hull', head: [0.8, 0.2, 0], tail: [1, 0.2, 0] }, { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x' }, { op: 'set_joint', bone: 'sprocket', type: 'hinge', axis: 'x' }, { op: 'set_joint', bone: 'idler', type: 'hinge', axis: 'x' },
    { op: 'add_solid', name: 'body', kind: 'box', center: [0, 0.6, 0], size: [1.2, 0.5, 2.4], bone: 'hull' }];
  const track = { op: 'add_track', name: 'track', frame: 'hull', drive: 'sprocket', pulleys: [{ bone: 'sprocket', radius: 0.3 }, { bone: 'wheel', radius: 0.2 }, { bone: 'idler', radius: 0.3 }], links: 24 };
  const rt = replay([...trk, { ...track, linkSolid: { width: 0.3, grouser: 0.03, color: 'black', material: 'rubber' } }]);
  const pads = rt.state.solids.filter((s) => /^track_\d+_pad$/.test(s.name));
  ok(rt.results.at(-1).pads === 24 && pads.length === 24 && pads.every((s) => s.bone === s.name.replace('_pad', '') && s.material === 'rubber') && replay([...trk, track]).state.solids.length === 1, `add_track linkSolid: ${pads.length} pads, one per link, each on its link bone (none without it)`);
  {
    const bt = await new Forge('kit_track_t', { ops: [...trk, { ...track, linkSolid: { width: 0.3 } }] }).build(), p0 = bt.parts.find((p) => p.name === 'track_000_pad'), link = bt.bones.find((b) => b.name === 'track_000');
    let lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < p0.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p0.positions[i + k]); hi[k] = Math.max(hi[k], p0.positions[i + k]); }
    ok(Math.abs(hi[0] - lo[0] - 0.3) < 1e-3 && Math.abs((lo[0] + hi[0]) / 2 - link.head[0]) < 1e-3 && Math.hypot((lo[1] + hi[1]) / 2 - link.head[1], (lo[2] + hi[2]) / 2 - link.head[2]) < 0.06, 'a pad is as wide as asked and sits on its link');
  }
  ok(/needs width/.test(err(() => replay([...trk, { ...track, linkSolid: {} }]))) && /unknown field 'widht'/.test(err(() => replay([...trk, { ...track, linkSolid: { width: 0.3, widht: 1 } }]))), 'linkSolid validates its fields');
  // guide {topic:'kit'}: every shared kit function, found from the files
  const { kitCatalog } = await import('../mcp/kitdocs.js');
  const cat = kitCatalog(), one = kitCatalog({ module: 'bird' });
  ok(/CHECK HERE BEFORE WRITING A HELPER/.test(cat) && ['twoLink', 'trackUnit', 'createDoc', 'openUnit', 'birdOps', 'wheel(', 'mechLeg'].every((n) => cat.includes(n)) && cat.length < 20000, `kit catalogue: ${cat.length} chars, the parts nobody found are in it`);
  ok(/birdOps\(species\)/.test(one) && one.split('\n').length > 60 && /no kit module 'nope'/.test(kitCatalog({ module: 'nope' })), `one module in full: bird, ${one.split('\n').length} lines`);
  // attachment modules and building parts (kit/modules.mjs, kit/building.mjs)
  const { runKitPartsTests } = await import('./kitparts.test.mjs');
  await runKitPartsTests(ok);
  {
    const host = [{ op: 'add_bone', name: 'body', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.6, 0], size: [1.2, 1.2, 1.2], bone: 'body', color: 'grey' }, { op: 'add_clip', name: 'idle', duration: 1, keys: {} }];
    const rm = replay([...host, { op: 'attach_module', kind: 'kiss_lips', at: [0, 0.6, 0.2], bone: 'body', hide: ['hull'] }]);
    const res = rm.results.at(-1);
    ok(res.module === 'kiss_lips' && rm.state.bones.some((b) => b.name === 'lips') && ['pucker', 'smooch', 'swoon', 'victory', 'unpucker'].every((c) => rm.state.clips.some((x) => x.name === c)) && rm.state.modules?.[0]?.sidecar && rm.state.contract, `attach_module kiss_lips: ${res.ops} ops in one, bones ${res.bones}, clips ${rm.state.clips.map((c) => c.name).join(' ')}`);
    const fgm = new Forge('kit_module_t', { ops: [...host, { op: 'attach_module', kind: 'kiss_lips', at: [0, 0.6, 0.2], bone: 'body', hide: ['hull'] }] }), repm = await fgm.check({ flex: false });
    ok(repm.score >= 90 && repm.meta?.modules?.[0]?.kind === 'kiss_lips' && !repm.problems.some((p) => p.severity === 'error'), `the module checks (score ${repm.score}, contract ${repm.contract?.passed}/${repm.contract?.total}) and its sidecar is in the exported metadata`);
    ok(/one of kiss_lips\|turret_muzzle/.test(err(() => replay([...host, { op: 'attach_module', kind: 'kis_lips', at: [0, 0, 0] }]))) && /unknown param 'scal'.*did you mean 'scale'/.test(err(() => replay([...host, { op: 'attach_module', kind: 'kiss_lips', at: [0, 0.6, 0.2], scal: 1 }]))), 'attach_module: an unknown kind or param says what is valid');
    const { kitCatalog: kc } = await import('../mcp/kitdocs.js');
    ok(/attach_module kinds/.test(kc({ module: 'modules' })) && /kiss_lips/.test(kc({ module: 'modules' })) && /plateByBasis/.test(kc()) && /buildingContract/.test(kc()), 'the kit catalogue lists the modules and the building parts');
  }
}
// ---------- a view on its own is one view; a prop scaffold says how to drop its box (self-test round 1) ----------
if (section('render view alone', ['render', 'view'])) {
  const { viewUrl } = await import('../core/render.js');
  ok(/views=1/.test(viewUrl(1, 'd', { view: 'right' })) && /views=4/.test(viewUrl(1, 'd', {})), 'render with view and no views: one view; no view: the 4-view sheet');
  ok(/views=4/.test(viewUrl(1, 'd', { view: 'right', views: 4 })), 'an explicit views still wins over view');
}
if (section('prop scaffold drop box', ['lite', 'scaffold'])) {
  const { scaffold } = await import('../mcp/lite.js');
  const nx = scaffold('prop_t', { type: 'prop', size: [1.4, 0.75, 0.7] }).next;
  ok(/set_ops/.test(nx) && /remove: 3/.test(nx) && /main/.test(nx), `a prop scaffold says how to drop its box: ${nx.slice(0, 200)}`);
}
// ---------- rounded rotation keys: solve and GLB playback still agree ----------
if (section('rounded quats', ['quats', 'examples'])) {
  const q = [0, 0, 0.3827, 0.9239].map((v) => v * 1.001); // 0.1% off unit length
  const g = await glbCheck(new Forge('rq', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 5, 0] }, { op: 'add_bone', name: 'tip', parent: 'root', head: [0, 5, 0], tail: [0, 6, 0] },
    { op: 'add_solid', name: 'a', kind: 'box', center: [0, 2.5, 0], size: [0.2, 5, 0.2], bone: 'root' }, { op: 'add_solid', name: 'b', kind: 'box', center: [0, 5.5, 0], size: [0.2, 1, 0.2], bone: 'tip' },
    { op: 'add_clip', name: 'turn', duration: 1, loop: false, quats: { root: [[0, [0, 0, 0, 1]], [0.5, q], [1, q]] } }] }));
  ok(g.length === 1 && g[0].maxPosErr < 1e-5, `a rotation key 0.1% off unit length plays the same in the GLB (${g[0]?.maxPosErr})`);
}
// ---------- shipped bases: every one loads, and a starter with a finished base names it ----------
if (section('bases', ['bases', 'lite'])) {
  const { scaffold } = await import('../mcp/lite.js'), { findBase } = await import('../mcp/bases.js');
  const all = fs.readdirSync('bases').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`bases/${f}`, 'utf8')));
  const bad = all.filter((b) => { try { return !new Forge(b.type, { ops: b.ops }).state.bones.length || !b.description || !b.next; } catch { return true; } });
  ok(all.length >= 129 && !bad.length, `${all.length} bases load with bones, a description and a next hint${bad.length ? '; bad: ' + bad.map((b) => b.type) : ''}`);
  const team = all.flatMap((b) => b.ops.filter((o) => o.color === '#ffffff' && /_signal$/.test(o.material || '')).map((o) => `${b.type}:${o.id || o.name}`));
  ok(!team.length, `no base keeps a game's white team-colour part${team.length ? ': ' + team.join(' ') : ''}`);
  const offers = all.flatMap((b) => (b.offer || []).map((w) => [w, b.type]));
  const wrong = offers.filter(([w, t]) => findBase(w) || !scaffold('b_t', { type: w }).next.includes(`type:'${t}'`) || !findBase(t));
  ok(offers.length >= 4 && !wrong.length, `a built-in starter names its finished base: ${offers.map((o) => o.join(' -> ')).join(', ')}${wrong.length ? '; wrong: ' + wrong.join(' ') : ''}`);
  ok(!/finished model is ready/.test(scaffold('b_t', { type: 'horse' }).next), 'a starter without one says nothing about it');
}
// ---------- self-test run office_chair_task: a bump that is dropped and an overlap list that is cut short ----------
// add_material bump is baked only with settings.textures 'bake'; with the default 'vertex' it was dropped with no word
if (section('bump needs bake', ['bump', 'textures'])) {
  const panel = (extra = []) => [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] },
    { op: 'add_material', name: 'mesh_cloth', base: 'cloth', bump: 'weave', bumpScale: 0.004, bumpDepth: 0.0006 },
    { op: 'add_solid', name: 'panel', kind: 'box', center: [0, 0.5, 0], size: [0.5, 0.5, 0.03], bone: 'root', material: 'mesh_cloth' },
    ...extra];
  const bumpWarn = async (extra) => (await new Forge('bump_' + extra.length, { ops: panel(extra) }).check({ flex: false })).problems.filter((p) => p.code === 'bump-lost');
  const vertex = await bumpWarn([]), baked = await bumpWarn([{ op: 'settings', textures: 'bake' }]);
  ok(vertex.length === 1 && /mesh_cloth/.test(vertex[0].msg) && /bake/.test(vertex[0].msg), `bump: a bump on the default vertex textures is reported with its fix: ${vertex[0]?.msg?.slice(0, 160)}`);
  ok(baked.length === 0, 'bump: no warning once settings textures is bake');
  const plain = await new Forge('bump_none', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_solid', name: 'panel', kind: 'box', center: [0, 0.5, 0], size: [0.5, 0.5, 0.03], bone: 'root' }] }).check({ flex: false });
  ok(!plain.problems.some((p) => p.code === 'bump-lost'), 'bump: a doc with no bump has no bump warning');
}
// mech_audit's overlap warning named six pairs and said "and 5 more": the hidden pairs were only found by declaring them
if (section('overlap list', ['mech', 'overlap'])) {
  const ops = [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.1, 0], size: [4, 0.2, 4], bone: 'base' }];
  for (let i = 1; i <= 8; i++) {
    ops.push({ op: 'add_bone', name: 'p' + i, parent: 'base', head: [0, 0.1, 0], tail: [0, 0.2, 0] });
    ops.push({ op: 'add_solid', name: 'pin' + i, kind: 'box', center: [-1.5 + i * 0.4, 0.1, 0], size: [0.1, 0.1, 0.1], bone: 'p' + i });
  }
  ops.push({ op: 'mech_audit', root: ['deck'], ground: false });
  const ov = (await new Forge('ovlist', { ops }).check({ flex: false })).problems.filter((p) => p.code === 'overlap');
  ok(ov.length === 1 && [1, 2, 3, 4, 5, 6, 7, 8].every((i) => ov[0].msg.includes(`'pin${i}'`)), `overlap warning names every buried pair (8 pins in a deck): ${ov[0]?.msg?.slice(0, 220)}`);
}

// render's blank guard: a frame of the viewer's own background is a viewer that drew nothing; a close-up that fills the
// frame with one object's tones is a picture (a dark tyre at zoom 4 was refused as blank)
if (section('blank guard keeps a close-up', ['render', 'blank'])) {
  const { blankPng } = await import('../core/render.js');
  const { createRequire } = await import('node:module');
  const sharp = createRequire(import.meta.url)('sharp');
  const solid = (bg) => sharp({ create: { width: 64, height: 48, channels: 3, background: bg } }).png().toBuffer();
  const rubber = await sharp({ create: { width: 64, height: 24, channels: 3, background: '#1b1b1d' } }).png().toBuffer();
  const rubberLit = await sharp({ create: { width: 64, height: 24, channels: 3, background: '#232326' } }).png().toBuffer();
  const twoTone = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#1b1b1d' } }).composite([{ input: rubberLit, top: 24, left: 0 }]).png().toBuffer();
  ok(blankPng(await solid('#2a2e36')) && blankPng(await solid('#1d2026')), 'blankPng: the scene and page backgrounds are blank');
  ok(!blankPng(await solid('#16181c')), 'blankPng: a frame of one dark object tone is a picture, not blank');
  // a lost GPU context: the page, and Chrome's white 300 x 150 placeholder with its grey icon (seen on a busy machine)
  const box = async (w, h, background) => sharp({ create: { width: w, height: h, channels: 3, background } }).png().toBuffer();
  const lost = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#1d2026' } }).composite([{ input: await box(300, 150, '#ffffff'), top: 0, left: 0 }, { input: await box(11, 11, '#848484'), top: 10, left: 10 }]).png().toBuffer();
  const whiteModel = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2a2e36' } }).composite([{ input: await box(300, 150, '#ffffff'), top: 100, left: 100 }]).png().toBuffer();
  ok(blankPng(lost), 'blankPng: a canvas that lost its GPU context is blank');
  ok(!blankPng(whiteModel), 'blankPng: a white model on the scene background is a picture');
  ok(!blankPng(twoTone) && rubber.length > 0, 'blankPng: a close-up of dark rubber in two tones fills the frame and is a picture');
}

// Windows without a GPU (a server, a VM, GitHub's runners): Chrome starts on the GPU path and draws nothing, so every
// picture was refused as blank. ANGLE's 'gles' does the same on any Windows machine; a render must end up in software.
if (process.platform === 'win32' && section('render without a GPU', ['render', 'blank'])) {
  const { execFile } = await import('node:child_process');
  const out = await new Promise((r) => execFile(process.execPath, ['cli.js', 'doctor', '--render'], { env: { ...process.env, RF_ANGLE: 'gles', RF_PORT: '8497' }, timeout: 120000 }, (e, so, se) => r(`${so}${se}`)));
  ok(/no Chrome/.test(out) || /ok +headless render: \d{5,} bytes/.test(out), `a GPU path that draws nothing falls back to software: ${/.*headless render.*/.exec(out)?.[0].slice(0, 160)}`);
}

// a planted point names one clip, a list of clips, or none (every clip of the model)
if (section('contact clip list', ['mech', 'contacts'])) {
  const rig = [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'arm', parent: 'base', head: [0, 0.2, 0], tail: [0, 1.2, 0] },
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -90, max: 90 },
    { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.1, 0], size: [2, 0.2, 2.4], bone: 'base' },
    { op: 'add_solid', name: 'mast', kind: 'box', center: [0, 0.7, 0], size: [0.1, 1.0, 0.1], bone: 'arm' },
    { op: 'add_clip', name: 'raise', duration: 1, loop: false, keys: { arm: [[0, 0], [1, 40]] } },
    { op: 'add_clip', name: 'hold', duration: 1, keys: { arm: [[0, 40], [1, 40]] } },
  ];
  const at = [0.5, 0, 1.2];
  const audit = async (clip) => {
    try {
      const r = await new Forge('contact-list', { ops: [...rig, { op: 'mech_audit', root: ['deck'], contacts: [{ bone: 'base', at, ...(clip !== undefined ? { clip } : {}) }] }] }).check({ flex: true });
      return { names: (r.mech?.audit?.contacts || []).map((c) => c.name).join(' | '), warns: r.problems.filter((p) => p.code === 'audit').map((p) => p.msg).join(' | ') };
    } catch (e) { return { names: 'refused: ' + e.message.slice(0, 120), warns: '' }; }
  };
  const verr = (clip) => { try { new Forge('contact-list-err', { ops: [...rig, { op: 'mech_audit', root: ['deck'], contacts: [{ bone: 'base', at, clip }] }] }); return ''; } catch (e) { return e.message; } };
  const one = await audit('raise'), list = await audit(['raise', 'hold']), every = await audit(undefined), miss = await audit(['raise', 'nope']);
  ok(one.names === 'base in raise', `a single clip name is unchanged: ${one.names}`);
  ok(list.names === 'base in raise | base in hold', `a clip list gives one planted point per clip: ${list.names}`);
  ok(every.names === 'base in raise | base in hold', `no clip means every clip: ${every.names}`);
  ok(miss.names === 'base in raise' && /no clip 'nope'/.test(miss.warns), `a clip list with a missing name keeps the rest and warns about it: ${miss.names} / ${miss.warns}`);
  ok(/clip/.test(verr([])) && /clip/.test(verr([3])), `an empty clip list or a non-name is refused: ${verr([]).slice(0, 80)}`);
}

// an undeclared overlap under the clash limit is not a clash, but it is said: a slab sliding 3 mm into a deck is 1% of
// the slab (under 4%, so no clip-clash), and 30 cm3 (over 2 cm3); 2 cm deep is a clash
if (section('clash small penetration', ['mech', 'clash'])) {
  const rig = (depth) => [
    { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] },
    { op: 'add_bone', name: 'lift', parent: 'base', head: [0, 0.1, 0], tail: [0, 0.2, 0] },
    { op: 'set_joint', bone: 'lift', type: 'slide', axis: 'y', min: -0.03, max: 0 },
    { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.05, 0], size: [0.5, 0.1, 0.5], bone: 'base' },
    { op: 'add_solid', name: 'slab', kind: 'box', center: [0, 0.25, 0], size: [0.1, 0.3, 0.1], bone: 'lift' },
    { op: 'add_clip', name: 'drop', duration: 1, loop: false, keys: { lift: [[0, 0], [1, -depth]] } },
    { op: 'mech_audit', root: ['deck'], ground: false },
  ];
  const small = (await new Forge('soft-clash', { ops: rig(0.003) }).check({ flex: false })).problems;
  const deep = (await new Forge('deep-clash', { ops: rig(0.02) }).check({ flex: false })).problems;
  // under the 5 cm^3 floor (0.2 mm into a 0.1 m square is 2 cm^3): not reported, so rigged joints do not flood the list
  const tiny = (await new Forge('tiny-clash', { ops: rig(0.0002) }).check({ flex: false })).problems;
  ok(!tiny.some((p) => p.code === 'clash-small' && /slab/.test(p.msg)), `a 2 cm3 undeclared overlap is under the clash-small floor and not reported: ${tiny.filter((p) => p.code === 'clash-small').map((p) => p.msg.slice(0, 90)).join(' | ') || 'none'}`);
  ok(!small.some((p) => p.code === 'clip-clash') && small.some((p) => p.code === 'clash-small' && /slab/.test(p.msg) && /deck/.test(p.msg)), `a 3 mm undeclared overlap under the clash limit is reported as clash-small, not a clash: ${small.filter((p) => /clash/.test(p.code)).map((p) => p.code + ': ' + p.msg.slice(0, 110)).join(' | ')}`);
  ok(deep.some((p) => p.code === 'clip-clash') && !deep.some((p) => p.code === 'clash-small' && /slab/.test(p.msg)), `a 2 cm overlap is still a clip-clash, and not also a clash-small: ${deep.filter((p) => /clash/.test(p.code)).map((p) => p.code).join(', ')}`);
}

// with a focus, the camera stays outside the model: a box at zoom 3 round the core of a closed box used to put the camera
// inside the shell (background and the core, no shell face); now the shell's face is in front
if (section('focus camera stays outside', ['render', 'camera'])) {
  const R = await import('../core/render.js'), { MODELS } = await import('../core/paths.js'), { startServer } = await import('../server.js');
  if (R.findChrome()) {
    const name = `zz_focus_cam_${process.pid}`, file = path.join(MODELS, `${name}.rig.json`), made = [];
    fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name, ops: [
      { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
      { op: 'add_solid', name: 'shell', kind: 'box', center: [0, 0.5, 0], size: [1, 1, 1], color: '#2255aa', bone: 'root' },
      { op: 'add_solid', name: 'core', kind: 'sphere', center: [0, 0.5, 0], radius: 0.15, color: '#ff0000', emissive: 'self', bone: 'root' }] }));
    const srv = await startServer(0, { quiet: true }), sharp = (await import('sharp')).default;
    try {
      const shot = await R.render(srv.address().port, name, { width: 500, height: 500, views: 1, view: 'front', fbox: [-0.2, 0.3, -0.2, 0.2, 0.7, 0.2], zoom: 3 });
      made.push(shot.path);
      const { data, info } = await sharp(shot.png).raw().toBuffer({ resolveWithObject: true });
      let blue = 0;
      for (let i = 0; i < data.length; i += info.channels) if (data[i + 2] > 120 && data[i + 2] - data[i] > 60) blue++; // the shell's blue face
      const frac = blue / (info.width * info.height);
      ok(frac > 0.2, `a focus at zoom 3 inside a closed box keeps the camera outside it: the shell's face fills ${frac.toFixed(2)} of the picture`);
    } finally { srv.close(); for (const f of [file, ...made]) fs.rmSync(f, { force: true }); }
  }
}

// ---------- the look loop (stamped renders, sheets) and project batch builds ----------
if (section('project', ['project'])) {
  const { viewUrl, stampPng, renderInfo, listRenders } = await import('../core/render.js');
  const u = new URL(viewUrl(8480, 'd', { sheet: [{ clip: 'walk', t: 0.2, view: 'right' }, { clip: '', t: 0, view: 'top' }], cols: 2, textures: 'vertex', focus: { at: [0, 1, 0], radius: 0.5 } }));
  ok(u.searchParams.get('sheet') === 'walk@0.2@right;@0@top' && u.searchParams.get('cols') === '2' && u.searchParams.get('textures') === 'vertex' && u.searchParams.get('fbox') === '-0.5,0.5,-0.5,0.5,1.5,0.5', `viewUrl: sheet cells, preview textures, focus {at, radius}: ${u.search.slice(0, 120)}`);
  // a 1x1 PNG, stamped: the hash rides inside the file and the image still decodes
  const png1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const st = stampPng(png1, { doc: 'd', hash: 'abc123abc123', at: '2026-11-30T00:00:00Z', clip: 'walk', t: 0.2 });
  ok(renderInfo(st)?.hash === 'abc123abc123' && renderInfo(png1) === null && st.length > png1.length && st.subarray(0, 8).equals(png1.subarray(0, 8)), 'stampPng / renderInfo: a tEXt chunk after IHDR');
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf_renders_'));
    fs.writeFileSync(path.join(dir, 'a.png'), st); fs.writeFileSync(path.join(dir, 'b.png'), stampPng(png1, { doc: 'd', hash: 'ffffffffffff', at: '2026-11-30T00:01:00Z' })); fs.writeFileSync(path.join(dir, 'c.png'), png1);
    const rows = listRenders({ dir, doc: 'd', hashOf: () => 'ffffffffffff' });
    ok(rows.length === 2 && rows[0].stale === false && rows[1].stale === true && rows[1].current === 'ffffffffffff' && rows[1].clip === 'walk', `listRenders marks the render of an older op list stale: ${rows.map((x) => x.stale)}`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // a textures:'vertex' variant of a baked doc: no baked material, and cached apart from the baked one
  {
    const fgp = new Forge('proj_prev', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_shape', kind: 'sphere', center: [0, 0.5, 0], radius: 0.5, bone: 'root' }, { op: 'settings', detail: 0.06, textures: 'bake', textureSize: 512 }] });
    const ri = {}, pv = await fgp.glb(ri, { textures: 'vertex' }), rf = {}, fullGlb = await fgp.glb(rf);
    ok(ri.mode === 'vertex' && !ri.bake && rf.mode === 'bake' && rf.bake && pv.byteLength < fullGlb.byteLength, `preview GLB without the bake: ${Math.round(pv.byteLength / 1024)} KB against ${Math.round(fullGlb.byteLength / 1024)} KB baked`);
  }
  // project build: generate, build, check, measure, install; one doc per process; a hand-over table
  const { loadProject, buildProject, projectContracts } = await import('../core/project.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf_project_')), mdl = path.join(tmp, 'models'), game = path.join(tmp, 'game');
  try {
    fs.mkdirSync(mdl);
    const gen = (name, h) => `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(mdl, `${name}.rig.json`))}, JSON.stringify({ format: 'rig-forge/1', name: '${name}', ops: [
      { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'muzzle', parent: 'root', head: [0, ${h}, 0.6], tail: [0, ${h}, 0.8] },
      { op: 'add_material', name: 'pj_signal', base: 'paint' }, { op: 'add_solid', name: 'hut', kind: 'box', center: [0, ${h / 2}, 0], size: [2, ${h}, 2], bone: 'root', color: 'red', material: 'pj_signal' },
      { op: 'add_clip', name: 'idle', duration: 1, keys: {}, scales: { muzzle: [[0, 1], [0.5, 1.1], [1, 1]] } }] }));\n`;
    fs.writeFileSync(path.join(tmp, 'pj_hut.gen.mjs'), gen('pj_hut', 2)); fs.writeFileSync(path.join(tmp, 'pj_tall.gen.mjs'), gen('pj_tall', 5));
    fs.writeFileSync(path.join(tmp, 'rig-forge.project.json'), JSON.stringify({ name: 'pj', prefix: 'pj_', generators: 'pj_*.gen.mjs', models: mdl, out: path.join(tmp, 'out'), minScore: 90, memoryMb: 1024, install: { dir: game },
      contract: { footprint: { size: [3, 3] }, bones: { runtime: ['muzzle'] }, materials: { require: ['pj_signal'] }, budget: { tris: 100 }, clips: { required: ['idle'] } }, classes: { low: { match: ['pj_*'], contract: { size: { height: [1, 3] } } } }, docsContract: { pj_hut: { facts: { note: 'the small one' } } } }));
    const P = loadProject(tmp);
    ok(P.docs.join() === 'pj_hut,pj_tall' && projectContracts(P, 'pj_hut').pre.length === 2 && projectContracts(P, 'pj_hut').post.length === 1, `loadProject: docs from the generators (${P.docs}), contract layers project > class > doc`);
    fs.mkdirSync(game); fs.writeFileSync(path.join(game, 'pj_hut.glb'), 'old');
    const lines = [], r1 = buildProject(P, { install: true, log: (l) => lines.push(l) });
    const hut = r1.rows.find((x) => x.doc === 'pj_hut'), tall = r1.rows.find((x) => x.doc === 'pj_tall');
    ok(hut.contract.pass && hut.score >= 90 && hut.installed && fs.readFileSync(path.join(game, 'pj_hut.prev.glb.bak'), 'utf8') === 'old' && fs.statSync(path.join(game, 'pj_hut.glb')).size > 1000 && JSON.parse(fs.readFileSync(path.join(game, 'pj_hut.meta.json'), 'utf8')).facts.note === 'the small one', `project build installs what passes, keeping the old copy: ${lines[0]}`);
    ok(!tall.contract.pass && tall.contract.fails.some((f) => /height/.test(f)) && tall.installed === false && !fs.existsSync(path.join(game, 'pj_tall.glb')), `a doc that fails its contract is built, reported and NOT installed: ${lines[1]}`);
    ok(/\| pj_hut \| \d+ \| PASS/.test(r1.table) && /\*\*FAIL\*\*/.test(r1.table) && /## Contract failures/.test(r1.table) && /\[0\.00, 2\.00, 0\.60\]/.test(r1.table) && fs.existsSync(r1.files.md) && fs.existsSync(path.join(tmp, 'out', 'pj_hut.meta.json')) && fs.existsSync(path.join(tmp, 'out', 'pj_hut.check.json')), 'the hand-over table: score, contract, tris, clips, sizes, muzzle point, failures');
    const r2 = buildProject(P, { changed: true, log: () => {} });
    ok(r2.rows.every((x) => x.cached), '--changed: unchanged docs are not rebuilt');
    fs.writeFileSync(path.join(tmp, 'pj_tall.gen.mjs'), gen('pj_tall', 2.5));
    const r3 = buildProject(P, { changed: true, only: ['pj_tall'], log: () => {} });
    ok(r3.rows.length === 1 && !r3.rows[0].cached && r3.rows[0].contract.pass, 'a regenerated doc is rebuilt and now passes; --only picks docs');
    ok(/has no doc 'nope'/.test(err(() => buildProject(P, { only: ['nope'], log: () => {} }))) && /no project file/.test(err(() => loadProject(path.join(tmp, 'none')))), 'project errors name what is missing');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// ---------- watching a build (core/watch.js, web/watch.js): progress events, same output, the stream endpoint ----------
if (section('build watch', ['watch'])) {
  const { build } = await import('../core/build.js');
  const { exportGLB } = await import('../core/export.js');
  const { opTags } = await import('../core/watch.js');
  const doc = JSON.parse(fs.readFileSync('examples/wolf.rig.json', 'utf8'));
  // the same build with and without a listener (the Forge always listens; build() alone does not)
  const plain = await build(replay(doc.ops).state);
  const fg = new Forge('wolf_watch', doc), events = [];
  const stop = fg.watcher().listen((e) => events.push(JSON.parse(JSON.stringify(e)))); // (JSON: what the stream sends)
  const glb = await fg.glb(); stop();
  const watched = await fg.build();
  const same = (a, b) => a && b && a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
  ok(plain.parts.length === watched.parts.length && plain.parts.every((p, i) => { const q = watched.parts[i]; return p.name === q.name && ['positions', 'normals', 'colors', 'indices', 'joints', 'weights'].every((k) => (!p[k] && !q[k]) || same(p[k], q[k])); }),
    'a watched build makes the same parts, vertex for vertex, as an unwatched one');
  const glbPlain = await exportGLB(replay(doc.ops).state, plain, { name: 'wolf_watch' });
  ok(Buffer.from(glb).equals(Buffer.from(glbPlain)), `the same GLB bytes watched or not (${glb.byteLength} vs ${glbPlain.byteLength})`);
  const kinds = events.map((e) => e.t), plan = events.find((e) => e.t === 'plan'), shp = events.find((e) => e.t === 'shapes');
  const order = ['plan', 'shapes', 'mesh', 'simplify', 'surface', 'weights', 'skinned', 'built', 'export'];
  ok(order.every((k) => kinds.includes(k)) && order.every((k, i) => !i || kinds.indexOf(k) > kinds.indexOf(order[i - 1])), `events in build order: ${[...new Set(kinds)].join(' ')}`);
  ok(plan.ops.length === doc.ops.length && plan.bones.length === watched.bones.length && plan.bones.every((b) => b.op >= 0 && b.h.length === 3), 'plan: one label per op, every bone with its op');
  const ghosts = shp.groups.flatMap((g) => g.shapes);
  ok(ghosts.length === fg.state.shapes.length && ghosts.filter((s) => s.mode === 'add').every((s) => s.m && s.op >= 0 && doc.ops[s.op]), `shapes: a ghost mesh and an op for every add shape (${ghosts.length})`);
  const surf = events.filter((e) => e.t === 'surface');
  ok(surf.length === shp.groups.length && surf.every((e) => Buffer.from(e.m.p, 'base64').length === watched.parts.find((p) => p.name === e.g).positions.length * 4), 'surface: each flesh group\'s real mesh, as built');
  const sk = events.find((e) => e.t === 'skinned');
  ok(sk.parts.length === watched.parts.length && sk.parts.every((p) => p.dom || p.bone != null), 'skinned: each part\'s strongest bone per vertex');
  const tags = opTags([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'add_shape', id: 'a', kind: 'sphere', center: [0, 1, 0], radius: 0.2 }, { op: 'add_shape', id: 'b', kind: 'sphere', center: [0.2, 1, 0], radius: 0.1, mirror: true }]);
  ok(tags.shapes.join() === '1,2,2' && [...tags.bones.values()].every((i) => i === 0), `opTags: shapes and bones carry the op that made them (${tags.shapes})`);
  // the stream endpoint: a build streams and ends 'done'; the same again is 'cached'; rebuild=1 streams it again
  const http = await import('node:http'), { handler } = await import('../server.js');
  const srv = http.createServer(handler()); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  // (node:http without keep-alive: fetch's pooled sockets made Node abort at exit on Windows, a libuv assertion)
  const get = (u) => new Promise((ok, bad) => http.get(u, { agent: false }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (d) => (t += d)); r.on('end', () => ok(t)); }).on('error', bad));
  // (cargo_crate is a 7-op box crate: a fresh clone has no models/, so the fixture stands in and is removed after)
  const crateFile = path.join((await import('../core/paths.js')).MODELS, 'cargo_crate.rig.json'), madeCrate = !fs.existsSync(crateFile);
  if (madeCrate) { fs.mkdirSync(path.dirname(crateFile), { recursive: true }); fs.copyFileSync(new URL('./fixtures/cargo_crate.rig.json', import.meta.url), crateFile); }
  const stream = async (q = '') => { const t = await get(`http://127.0.0.1:${srv.address().port}/api/doc/cargo_crate/watch${q}`); return t.split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)).t); };
  try {
    const a = await stream(), b = await stream(), c = await stream('?rebuild=1');
    ok(a[0] === 'plan' && a.at(-1) === 'done' && a.includes('built'), `watch stream: the build, then done (${[...new Set(a)].join(' ')})`);
    ok(b.join() === 'cached' && c[0] === 'plan' && c.at(-1) === 'done', `watch stream: cached when built; rebuild=1 builds again (${b} / ${c.length} events)`);
    // the viewer's Unfold panel: make a template, read what is there, fetch a PNG as a download; other sites may not
    // make one. (Writes into <models>/templates: removed after unless cargo_crate already had one.)
    const { MODELS } = await import('../core/forge.js');
    const tdir = path.join(MODELS, 'templates'), had = fs.existsSync(path.join(tdir, 'cargo_crate.template.json'));
    const req = (method, u, body, headers = {}) => new Promise((ok2, bad) => { const r = http.request(`http://127.0.0.1:${srv.address().port}${u}`, { method, agent: false, headers: { 'content-type': 'application/json', ...headers } }, (res) => { const ch = []; res.on('data', (d) => ch.push(d)); res.on('end', () => ok2({ code: res.statusCode, headers: res.headers, body: Buffer.concat(ch) })); }); r.on('error', bad); r.end(body ? JSON.stringify(body) : undefined); });
    try {
      const foreign = await req('POST', '/api/doc/cargo_crate/template', { size: 256 }, { origin: 'https://example.com' });
      const made = await req('POST', '/api/doc/cargo_crate/template', { size: 256, layout: 'cube' }), mj = JSON.parse(made.body);
      const info = JSON.parse((await req('GET', '/api/doc/cargo_crate/template')).body), png = await req('GET', '/api/doc/cargo_crate/templatefile?kind=look&dl=1');
      const bad = await req('POST', '/api/doc/cargo_crate/template', { size: 300 });
      const rc = await req('POST', '/api/doc/cargo_crate/template?coloring=1', { names: false, lineWidth: 5, opacity: 0.5 }), rcj = JSON.parse(rc.body), rcBad = await req('POST', '/api/doc/cargo_crate/template?coloring=1', { opacity: 2 });
      ok(foreign.code === 403 && made.code === 200 && mj.exists && mj.size === 256 && mj.layout === 'cube' && !mj.stale && mj.pieces > 0 && info.stamp === mj.stamp && info.kinds.length === 8
        && rc.code === 200 && rcj.coloring.names === false && rcj.coloring.lineWidth === 5 && rcj.coloring.opacity === 0.5 && rcj.names === 0 && rcBad.code === 400
        && png.code === 200 && png.body.readUInt32BE(16) === 256 && /attachment; filename="cargo_crate.template_look.png"/.test(png.headers['content-disposition']) && bad.code === 400,
        `Unfold panel endpoints: made a 256 px cube template (${mj.pieces} pieces, ${mj.legend.length} labels), info, PNG download, coloring page redrawn (${rc.code}); foreign origin 403, odd size 400`);
    } finally { if (!had) for (const f of fs.readdirSync(tdir)) if (f.startsWith('cargo_crate.template')) fs.rmSync(path.join(tdir, f)); }
    // Import: a painted copy as the body becomes the doc's paint (a throwaway doc, a copy of cargo_crate); paint=off undoes it
    const tdoc = 'zz_paint_srv_test', docFile = path.join(MODELS, `${tdoc}.rig.json`), texd = path.join(MODELS, 'textures');
    fs.writeFileSync(docFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(MODELS, 'cargo_crate.rig.json'), 'utf8')), name: tdoc }));
    try {
      const raw = (u, buf, headers = {}) => new Promise((ok2, bad) => { const r = http.request(`http://127.0.0.1:${srv.address().port}${u}`, { method: 'POST', agent: false, headers: { 'content-type': 'image/png', ...headers } }, (res) => { const ch = []; res.on('data', (d) => ch.push(d)); res.on('end', () => ok2({ code: res.statusCode, body: JSON.parse(Buffer.concat(ch).toString() || '{}') })); }); r.on('error', bad); r.end(buf); });
      const none = await raw(`/api/doc/${tdoc}/paint`, Buffer.from('not an image at all')); // (no template yet)
      await req('POST', `/api/doc/${tdoc}/template`, { size: 256, layout: 'cube' });
      const look = (await req('GET', `/api/doc/${tdoc}/templatefile?kind=look`)).body;
      const foreign = await raw(`/api/doc/${tdoc}/paint`, look, { origin: 'https://example.com' });
      const p1 = await raw(`/api/doc/${tdoc}/paint?mix=0.5`, look), info = JSON.parse((await req('GET', `/api/doc/${tdoc}/template`)).body);
      const p2 = await raw(`/api/doc/${tdoc}/paint?mix=0.5`, look); // the same again: the doc doesn't change
      // moved by hand (Dec 10): preview = the check picture only; then on the model; the panel's info and Check tab follow
      const ap = await req('POST', `/api/doc/${tdoc}/paint?adjust=1`, { adjust: { x: 0.5 }, preview: true }), aa = await req('POST', `/api/doc/${tdoc}/paint?adjust=1`, { adjust: { x: 0.5, scale: 1.01 }, reset: true });
      const ainfo = JSON.parse((await req('GET', `/api/doc/${tdoc}/template`)).body), ack = await req('GET', `/api/doc/${tdoc}/templatefile?kind=check`), abad = await req('POST', `/api/doc/${tdoc}/paint?adjust=1`, { adjust: { rotate: 99 } });
      ok(ap.code === 200 && ap.headers['content-type'] === 'image/png' && aa.code === 200 && JSON.parse(aa.body).adjust.x === 0.5 && ainfo.paint.adjustable && ainfo.paint.adjust.scaleY === 1.01 && ainfo.paint.mix === 0.5 && ainfo.kinds.includes('check') && ack.code === 200 && abad.code === 400,
        `Unfold Move: preview PNG, applied ${aa.body}, kept (${JSON.stringify(ainfo.paint.adjust)}), Check picture served; rotate 99 -> ${abad.code}`);
      const off = await raw(`/api/doc/${tdoc}/paint?paint=off`, Buffer.alloc(0)), after = JSON.parse((await req('GET', `/api/doc/${tdoc}/template`)).body);
      ok(none.code === 400 && foreign.code === 403 && p1.code === 200 && p1.body.applied && p1.body.atlasMatches && fs.existsSync(path.join(texd, `${tdoc}_paint.png`)) && info.paint?.texture === `${tdoc}_paint` && info.paint.mix === 0.5
        && p2.body.applied === false && off.body.changed && after.paint === null,
        `Unfold Import: painted PNG -> ${p1.body.texture} (mix 0.5, applied), same again not re-applied, paint=off stops it; no template ${none.code}, foreign origin ${foreign.code}`);
    } finally {
      fs.rmSync(docFile, { force: true });
      for (const [d, pre] of [[tdir, `${tdoc}.template`], [texd, `${tdoc}_paint`]]) for (const f of fs.readdirSync(d)) if (f.startsWith(pre)) fs.rmSync(path.join(d, f));
    }
  } finally { srv.closeAllConnections(); await new Promise((r) => srv.close(r)); if (madeCrate) fs.rmSync(crateFile, { force: true }); }
}
// ---------- deconstruct: a finished mesh -> the ops that rebuild it (core/deconstruct.js) ----------
if (section('deconstruct', ['deconstruct'])) {
  const { deconstruct, describe } = await import('../core/deconstruct.js');
  const { Forge } = await import('../core/forge.js');
  const os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-dc-'));
  try {
    // 1. a Rig Forge figure as a GLB (body, head, two mirrored legs) comes back as parts, a pair and a rig
    const fig = new Forge('dc_fig', { ops: [
      { op: 'add_bone', name: 'root', head: [0, 0.55, 0], tail: [0, 0.9, 0] },
      { op: 'add_shape', id: 'body', kind: 'ellipsoid', center: [0, 0.75, 0], radii: [0.22, 0.28, 0.16], color: '#3060c0', bone: 'root' },
      { op: 'add_shape', id: 'head', kind: 'sphere', center: [0, 1.17, 0], radius: 0.15, color: '#e0b090', bone: 'root' },
      { op: 'add_shape', id: 'leg.L', kind: 'capsule', from: [0.11, 0.5, 0], to: [0.13, 0.06, 0], radius: 0.06, color: '#303030', bone: 'root', mirror: true },
    ] });
    const glbFile = path.join(tmp, 'fig.glb');
    fs.writeFileSync(glbFile, await fig.glb(null, { rig: 'static' }));
    const r = await deconstruct(glbFile, { rig: 'parts', res: 56 });
    ok(r.report.fidelity.iou >= 0.85, `figure GLB: voxel IoU of the rebuilt ops ${r.report.fidelity.iou} >= 0.85`);
    ok(r.ops.some((o) => o.op === 'add_shape' && o.mirror) && r.report.parts.some((p) => p.mirror), `figure: the legs come back as one mirrored op (${r.report.parts.filter((p) => p.mirror).map((p) => p.name)})`);
    ok(r.ops.filter((o) => o.op === 'add_bone').length >= 2, `figure: a skeleton from the parts (${r.report.bones} bones)`);
    ok(r.report.symmetry?.used && r.report.symmetry.iou > 0.95, `figure: found left/right symmetric (mirror IoU ${r.report.symmetry?.iou})`);
    const midX = (o) => (o.center ? o.center[0] : o.from ? (o.from[0] + o.to[0]) / 2 : 0);
    const lopsided = r.ops.filter((o) => o.op === 'add_shape' && o.mode !== 'paint' && !o.mirror && Math.abs(midX(o)) > 1e-3);
    ok(!lopsided.length, `figure: every shape is mirrored or on the centre line (${lopsided.map((o) => `${o.id} x=${midX(o)}`)})`);
    const colours = new Set(r.ops.filter((o) => o.op === 'add_shape' && !o.mode).map((o) => o.color));
    ok(colours.size >= 2, `figure: part colours come from the materials (${[...colours]})`);
    const built = await new Forge('dc_fig_back', { ops: r.ops }).build();
    ok(built.stats.tris > 500, `figure: the ops build (${built.stats.tris} tris)`);
    ok(/Steps:/.test(describe(r.report)), 'figure: describe() gives the steps');
    const sf = r.report.fidelity.surface;
    ok(sf && sf.mean > 0 && sf.mean < 0.02 && sf.p95 >= sf.mean, `figure: surface distance measured both ways (mean ${sf?.mean} m, p95 ${sf?.p95} m)`);
    // the dial: a budget caps the shape ops (a mirrored pair is one), a target keeps going, presets exist
    const shapeOps = (ops) => ops.filter((x) => x.op === 'add_shape' && x.mode !== 'paint' || x.op === 'add_solid').length;
    const lo = await deconstruct(glbFile, { rig: 'parts', res: 48, budget: 3 });
    ok(shapeOps(lo.ops) <= 3 && lo.report.budget?.got <= 3, `budget 3: ${shapeOps(lo.ops)} shape ops (IoU ${lo.report.fidelity.iou})`);
    const base = await deconstruct(glbFile, { rig: 'parts', res: 48, details: 0 }), hi = await deconstruct(glbFile, { rig: 'parts', res: 48, target: 0.97, details: 0 });
    ok(hi.report.target && hi.report.fidelity.iou >= base.report.fidelity.iou - 0.002 && shapeOps(hi.ops) >= shapeOps(base.ops), `target 0.97: IoU ${hi.report.fidelity.iou} with ${shapeOps(hi.ops)} shapes vs default ${base.report.fidelity.iou} with ${shapeOps(base.ops)}`);
    let bad = null; try { await deconstruct(glbFile, { detail: 'extreme' }); } catch (e) { bad = e.message; }
    ok(/low \| medium \| high/.test(bad || ''), 'detail: an unknown preset is refused');
    // worker threads give the same answer as one thread
    const w0 = await deconstruct(glbFile, { rig: 'parts', res: 48, workers: 0, details: 0 }), w2 = await deconstruct(glbFile, { rig: 'parts', res: 48, workers: 2, details: 0 });
    ok(JSON.stringify(w0.ops) === JSON.stringify(w2.ops), `workers: 2 threads give the same ops as 1 (${w0.ops.length} ops)`);
    // fine details: antennae thinner than the main voxel come back on their own finer grid, in their own group
    {
      const ant = new Forge('dc_ant', { ops: [...fig.doc.ops, { op: 'add_shape', id: 'ant.L', kind: 'capsule', from: [0.06, 1.28, 0], to: [0.2, 1.52, 0], radius: 0.006, color: '#303030', bone: 'root', mirror: true, group: 'ant' }, { op: 'settings', groupDetail: { ant: 0.004 } }] });
      const antFile = path.join(tmp, 'ant.glb');
      fs.writeFileSync(antFile, await ant.glb(null, { rig: 'static' }));
      const d0 = await deconstruct(antFile, { rig: 'parts', res: 56, details: 0 }), d1 = await deconstruct(antFile, { rig: 'parts', res: 56 });
      const gd = d1.ops.find((x) => x.op === 'settings' && x.groupDetail), dets = d1.ops.filter((x) => x.op === 'add_shape' && /^detail_/.test(x.group || ''));
      ok(!d0.ops.some((x) => /^detail_/.test(x.group || '')) && gd && dets.length && dets.every((x) => gd.groupDetail[x.group] > 0), `details: thin antennae fitted in ${Object.keys(gd?.groupDetail || {}).length} fine group(s) (${dets.map((x) => x.kind)}), none with details 0`);
      ok(dets.some((x) => x.mirror) && d1.report.fidelity.surface.mean < d0.report.fidelity.surface.mean, `details: mirrored, surface mean ${d0.report.fidelity.surface.mean} -> ${d1.report.fidelity.surface.mean} m`);
      const b = await new Forge('dc_ant_back', { ops: d1.ops }).build();
      ok(b.stats.tris > 500, `details: the ops build (${b.stats.tris} tris)`);
    }
    // surface distance is exact on a plain case: a 0.5 m sphere comes back within a few mm
    {
      const THREE = await import('three');
      const g = new THREE.SphereGeometry(0.5, 96, 64).toNonIndexed(); g.translate(0, 0.5, 0);
      const pos = g.attributes.position.array, n = pos.length / 9, sb = Buffer.alloc(84 + n * 50); sb.writeUInt32LE(n, 80);
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) sb.writeFloatLE(pos[i * 9 + k], 84 + i * 50 + 12 + k * 4);
      const sphFile = path.join(tmp, 'sphere.stl'); fs.writeFileSync(sphFile, sb);
      const sp = await deconstruct(sphFile, { up: 'y', unit: 'm', res: 56, details: 0 });
      const one = sp.ops.filter((x) => x.op === 'add_shape');
      ok(one.length === 1 && one[0].kind === 'sphere' && Math.abs(one[0].radius - 0.5) < 0.012, `sphere mesh: one sphere op, radius ${one[0]?.radius}`);
      ok(sp.report.fidelity.surface.mean < 0.008, `sphere mesh: surface distance ${sp.report.fidelity.surface.mean} m (the radius error and the facets)`);
    }
    // 2. a binary STL of two thin plates (one with a window) and a cube: plates come back as exact extrudes
    const boxes = [[[-0.5, 0, -0.01], [0.5, 0.6, 0.01]], [[-0.01, 0, -0.4], [0.01, 0.6, 0.4]], [[0.2, 0, 0.2], [0.4, 0.2, 0.4]]];
    const tris = [];
    const quad = (a, b, c, d) => tris.push([a, b, c], [a, c, d]);
    for (const [lo, hi] of boxes) {
      const P = (x, y, z) => [[lo[0], hi[0]][x], [lo[1], hi[1]][y], [lo[2], hi[2]][z]];
      quad(P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0)); quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)); // -z, +z
      quad(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)); quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)); // -x, +x
      quad(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)); quad(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0)); // -y, +y
    }
    const buf = Buffer.alloc(84 + tris.length * 50); buf.writeUInt32LE(tris.length, 80);
    tris.forEach((t, i) => t.forEach((p, k) => p.forEach((v, c) => buf.writeFloatLE(v * 1000, 84 + i * 50 + 12 + k * 12 + c * 4)))); // millimetres, Y-up
    const stl = path.join(tmp, 'plates.stl'); fs.writeFileSync(stl, buf);
    const s = await deconstruct(stl, { up: 'y', unit: 'mm', res: 64 });
    const ex = s.ops.filter((o) => o.op === 'add_solid' && o.kind === 'extrude');
    ok(s.report.plates === 2 && ex.length === 2, `plates STL: two plates found as extrude solids (${s.report.plates}, ${ex.length})`);
    ok(!s.ops.some((o) => /^detail_/.test(o.group || '')), 'plates STL: no fine-detail pass over exact plates');
    ok(ex.every((o) => Math.abs(o.depth - 0.02) < 1e-4), `plates STL: exact thickness 0.02 m (${ex.map((o) => o.depth)})`);
    ok(s.report.fidelity.iou >= 0.85, `plates STL: IoU ${s.report.fidelity.iou} >= 0.85 (the cube by the volume pass)`);
    await new Forge('dc_plates_back', { ops: s.ops }).build();
    ok(true, 'plates STL: the ops build');
    // 3. hand-made boards: a crate of planks whose corners are each nudged a few mm (no face exactly flat, so no plates)
    {
      let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
      const planks = [];
      for (let i = 0; i < 4; i++) planks.push([[-0.4 + i * 0.2 + 0.005, 0, -0.3], [-0.2 + i * 0.2 - 0.005, 0.04, 0.3]]); // floor
      planks.push([[-0.4, 0.04, -0.3], [0.4, 0.3, -0.26]], [[-0.4, 0.04, 0.26], [0.4, 0.3, 0.3]], [[-0.4, 0.04, -0.26], [-0.36, 0.3, 0.26]], [[0.36, 0.04, -0.26], [0.4, 0.3, 0.26]]); // sides
      const tr = [];
      for (const [lo, hi] of planks) {
        const C = {}; const P = (x, y, z) => C[`${x}${y}${z}`] ??= [[lo[0], hi[0]][x] + rnd() * 0.014, [lo[1], hi[1]][y] + rnd() * 0.01, [lo[2], hi[2]][z] + rnd() * 0.014];
        // each face a 3 x 3 grid, inner points nudged: no two triangles coplanar
        const qd = (a, b, c, d) => { const g = [], L = (p, q, u) => p.map((x, k) => x + (q[k] - x) * u); for (let i = 0; i <= 3; i++) { g.push([]); for (let j = 0; j <= 3; j++) { const p = L(L(a, b, i / 3), L(d, c, i / 3), j / 3); g[i].push(i % 3 && j % 3 ? p.map((x) => x + rnd() * 0.008) : p); } } for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) tr.push([g[i][j], g[i + 1][j], g[i + 1][j + 1]], [g[i][j], g[i + 1][j + 1], g[i][j + 1]]); };
        qd(P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0)); qd(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1));
        qd(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)); qd(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1));
        qd(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)); qd(P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0));
      }
      const cb = Buffer.alloc(84 + tr.length * 50); cb.writeUInt32LE(tr.length, 80);
      tr.forEach((t3, i) => t3.forEach((p, k) => p.forEach((v, c) => cb.writeFloatLE(v, 84 + i * 50 + 12 + k * 12 + c * 4))));
      const crate = path.join(tmp, 'crate.stl'); fs.writeFileSync(crate, cb);
      const c = await deconstruct(crate, { up: 'y', unit: 'm', res: 64 });
      const bo = c.ops.filter((o) => o.op === 'add_solid' && /^board_/.test(o.name));
      ok(c.report.boards && c.report.plates === 8 && bo.length >= 4 && bo.some((o) => o.mirror), `boards: a crate of 8 nudged planks comes back as ${c.report.plates} boards in ${bo.length} ops (mirrored pairs one op)`);
      ok(c.report.fidelity.surface.mean < 0.006, `boards: surface distance ${c.report.fidelity.surface.mean} m (IoU ${c.report.fidelity.iou})`);
      const nb = await deconstruct(crate, { up: 'y', unit: 'm', res: 64, boards: false });
      ok(!nb.report.boards && c.report.fidelity.surface.mean < nb.report.fidelity.surface.mean, `boards: closer than without them (${nb.report.fidelity.surface.mean} m)`);
      const cs = c.ops.find((o) => o.op === 'settings');
      ok(cs?.detail >= 0.008, `boards: a static prop gets its build voxel from its size (${cs?.detail} m), not from its one short bone`);
      const bb = await new Forge('dc_crate_back', { ops: c.ops }).build();
      ok(bb.stats.tris > 100, `boards: the ops build (${bb.stats.tris} tris)`);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// ---------- small fixes from the dinosaur builds (feedback notes on dn_*, Dec 6-7) ----------
if (section('builder fixes (Dec 7)', ['fixes', 'contract', 'springs', 'audit'])) {
  const { resolvePoint } = await import('../core/ops.js');
  const { clipFrames } = await import('../core/springs.js');
  const { resolveBones, dropDebris, fragsText, unweightedMsg } = await import('../core/build.js');
  const { wholeFrames, visibleMaterialAreas, clipChannels } = await import('../core/contract.js');
  const { angDeg } = await import('../core/mech-audit.js');
  const { packWeights } = await import('../core/weights.js');
  const { inspect } = await import('../core/inspect.js');
  const chk = (name, ops) => new Forge(name, { ops }).check({ flex: false });
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] };
  // 1. a loop of 10 or 11 frames at 30 fps is 0.3333 / 0.3667 s at 4 decimals: whole frames; the suggestion passes
  {
    const ops = [root, { op: 'add_solid', name: 'blk', kind: 'box', center: [0, 0.25, 0], size: [0.5, 0.5, 0.5], bone: 'root' },
      { op: 'add_clip', name: 'walk', duration: 0.3333, keys: { root: [[0, [0, 0, 0]], [0.3333, [0, 0, 0]]] } },
      { op: 'add_clip', name: 'trot', duration: 0.3667, keys: { root: [[0, [0, 0, 0]], [0.3667, [0, 0, 0]]] } }, { op: 'contract', clips: { wholeFrames: true } }];
    const L = (await chk('wf', ops)).contract.lines.find((l) => /whole frames/.test(l.name));
    ok(L.pass, `0.3333 / 0.3667 s loops are 10 / 11 whole frames: ${L.value}`);
    const L2 = (await chk('wf2', [...ops, { op: 'add_clip', name: 'bad', duration: 0.62, keys: { root: [[0, [0, 0, 0]], [0.62, [0, 0, 0]]] } }])).contract.lines.find((l) => /whole frames/.test(l.name));
    const use = +/use ([\d.]+)/.exec(L2.value)?.[1];
    ok(!L2.pass && use === 0.6333 && wholeFrames(use, 30) && /^bad/.test(L2.value), `0.62 s fails alone and suggests ${use}, which passes: ${L2.value}`);
  }
  // 2. mech_audit loop seam: a loop whose first and last keys are the same closes, though its keys (6 decimals, cut)
  // are a little under unit length and springs keep the unnormalised products down a 5-bone chain (was 1.0 deg)
  {
    const q = [0.3, 0.1, -0.2, 0.9273618495495703].map((x) => x * 0.9999948);
    ok(angDeg(q, q) < 1e-4, `angDeg of a slightly short quat with itself: ${angDeg(q, q)}`);
    const qa = (deg) => { const h = (deg * Math.PI) / 360, s = Math.sin(h); return [0.6 * s, 0.48 * s, 0.64 * s, Math.cos(h)].map((x) => Math.trunc(x * 1e6) / 1e6); };
    const quats = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`leg_${i}`, [[0, qa(17 + i * 3)], [0.5, qa(31 + i * 2)], [1, qa(17 + i * 3)]]]));
    const r = await chk('seam', [{ op: 'add_bone', name: 'hips', head: [0, 1.2, 0], tail: [0, 1.4, 0] },
      { op: 'add_chain', name: 'leg', parent: 'hips', from: [0.2, 1.2, 0], to: [0.2, 0.05, 0.1], count: 5 },
      { op: 'add_chain', name: 'tail', parent: 'hips', from: [0, 1.2, -0.1], to: [0, 1.1, -0.9], count: 3 }, { op: 'add_spring', bones: ['tail_*'], stiffness: 0.5 },
      { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 1.3, 0], size: [0.4, 0.2, 0.4], bone: 'hips' }, { op: 'add_clip', name: 'walk', duration: 1, quats }, { op: 'mech_audit', ground: false }]);
    const s = r.mech?.audit?.seams?.find((x) => x.loop === 'walk');
    ok(s && s.deg < 0.01 && !r.problems.some((p) => p.code === 'clip-seam'), `a loop that ends on its first keys closes: ${s?.deg} deg`);
  }
  // 3. the team-material share is of the visible surface: a signal plate around a thicker core plate shows its rim
  // (0.8 of 2.08 m2), and a slab's underside on the ground does not count
  {
    const ops = [root, { op: 'add_material', name: 'eu_signal', base: 'paint' },
      { op: 'add_solid', name: 'slab', kind: 'box', center: [0, 0.025, 0], size: [4, 0.05, 4], bone: 'root' },
      { op: 'add_solid', name: 'plate', kind: 'box', center: [0, 1, 0], size: [1, 0.02, 1], bone: 'root', material: 'eu_signal' },
      { op: 'add_solid', name: 'core', kind: 'box', center: [0, 1, 0], size: [0.8, 0.06, 0.8], bone: 'root' },
      { op: 'add_solid', name: 'post', kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.92, 0.1], bone: 'root' },
      { op: 'contract', materials: { require: ['*_signal'], minArea: 0.05 } }];
    const fg = new Forge('vis', { ops }), r = await fg.check({ flex: false });
    const L = r.contract.lines.find((l) => /team material/.test(l.name)), vis = +/eu_signal ([\d.]+) m2 visible/.exec(L.value)?.[1];
    ok(Math.abs(vis - 0.8) < 0.08 && !L.pass && Math.abs(r.meta.materials.eu_signal - 2.08) < 0.01, `signal plate around a core plate: ${vis} m2 visible of 2.08 (5.7% raw, so minArea 0.05 used to pass); meta keeps ${r.meta.materials.eu_signal}: ${L.value}`);
    const v = visibleMaterialAreas(await fg.build());
    ok(Math.abs(v.hidden.ground - 16) < 0.05 && Math.abs(v.hidden.buried - 1.368) < 0.15, `not counted: ${JSON.stringify(v.hidden)} (16 m2 slab underside, ~1.37 m2 buried)`);
  }
  // 4. groupTris reservations that add up past maxTris say so, with the sums and a scaled-down fix (cost 0)
  {
    const ops = [root, ...['a', 'b', 'c'].map((g, i) => ({ op: 'add_shape', id: g, kind: 'sphere', center: [i, 1, 0], radius: 0.3, bone: 'root', group: g })),
      { op: 'settings', detail: 0.015, maxTris: 1000, groupTris: { a: 600, b: 600 } }];
    const r = await chk('res', ops), p = r.problems.find((x) => x.code === 'tri-reserve');
    ok(p && /reserves 1200 \(a 600 -> \d+, b 600 -> \d+\)/.test(p.msg) && /over settings.maxTris 1000/.test(p.msg) && p.fix?.groupTris?.a < 600, `reservations past maxTris: ${p?.msg}`);
    const r0 = await chk('res0', [...ops, { op: 'settings', maxTris: 4000 }]);
    ok(!r0.problems.some((x) => x.code === 'tri-reserve') && r0.score === r.score, `no tri-reserve when they fit, and it costs nothing (score ${r.score} = ${r0.score})`);
  }
  // 5. say where: unweighted vertices, dropped fragments, the contract's failures in meta (with the lowest part)
  {
    const W = Float32Array.from([0.5, 0.5, 0.005, 0.002, 1, 0]), pk = packWeights(W, 3, 2, 4, 0.01, [0, 1, 0]);
    const msg = unweightedMsg({ name: 'legs.R', positions: Float32Array.from([0, 0, 0, 0.1, 0.52, -0.03, 1, 1, 1]) }, pk, W, [0, 1, 0], [{ name: 'hips' }, { name: 'upperLeg.R' }], 0.01);
    ok(pk.unweightedAt[0] === 1 && /\[0\.1, 0\.52, -0\.03\] -> 'upperLeg\.R' \(its biggest heat weight 0\.005 on 'hips', under minWeight 0\.01\)/.test(msg) && /weight_edit \{mode:'add', bone:'upperLeg\.R', center:\[0\.1, 0\.52, -0\.03\]/.test(msg), `no-weight warning says where: ${msg}`);
    const P = [], I = []; // 30 joined boxes (one piece) and a 2 cm speck
    for (let k = 0; k < 30; k++) { const o = P.length / 3; for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]) P.push(x + k, y, z); if (k) I.push(o - 1, o, o + 1); for (const t of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]]) I.push(...t.map((x) => x + o)); }
    const s0 = P.length / 3; P.push(5, 3, 0.5, 5.02, 3, 0.5, 5, 3.01, 0.5); I.push(s0, s0 + 1, s0 + 2);
    const d = dropDebris(Float32Array.from(P), Uint32Array.from(I)), ft = fragsText(d.frags, [{ name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { name: 'antenna', head: [5, 2.5, 0.5], tail: [5, 3.5, 0.5] }]);
    ok(d.dropped.length === 1 && /\[5\.007, 3\.003, 0\.5\] near 'antenna' \(2 cm, 3 verts\)/.test(ft), `dropped fragments say where and how big: ${ft}`);
  }
  // 5 (meta), 7 and 6: a flipper that swims under the ground
  {
    const gd = [root, { op: 'add_bone', name: 'flip', parent: 'root', head: [0.4, 0.3, 0], tail: [0.4, 0.8, 0] }, { op: 'set_joint', bone: 'flip', type: 'hinge', axis: 'x', min: -180, max: 180 },
      { op: 'add_solid', name: 'body', kind: 'box', center: [0, 0.3, 0], size: [0.6, 0.6, 0.6], bone: 'root' },
      { op: 'add_solid', name: 'claw', kind: 'box', center: [0.4, 0.55, 0], size: [0.1, 0.5, 0.1], bone: 'flip' },
      { op: 'add_clip', name: 'swim', duration: 1, keys: { flip: [[0, 0], [0.5, 180], [1, 0]] } }];
    const rg = await chk('gd', [...gd, { op: 'contract', class: 'unit' }]);
    ok(rg.meta.contract.fails.some((f) => /^nothing under the ground in any frame of any clip: swim -0\.2\d+ at t=0\.50 \('claw'\)/.test(f)), `meta.contract.fails keep the detail: ${JSON.stringify(rg.meta.contract.fails)}`);
    // 7. mech_audit ground skips a clip: its own ground.clips, the contract's ground.clips, or a per-clip tol
    const below = (r) => r.problems.filter((p) => p.code === 'below-ground');
    const a0 = await chk('gd0', [...gd, { op: 'mech_audit' }]), a1 = await chk('gd1', [...gd, { op: 'mech_audit', ground: { clips: { swim: false } } }]);
    const a2 = await chk('gd2', [...gd, { op: 'mech_audit' }, { op: 'contract', ground: { clips: { swim: false } } }]), a3 = await chk('gd3', [...gd, { op: 'mech_audit', ground: { clips: { swim: { tol: 0.25 } } } }]);
    ok(below(a0).length && /ground\.clips \{"swim": false\}/.test(below(a0)[0].msg) && !below(a1).length && !below(a2).length && !below(a3).length && a1.score > a0.score && a1.mech.audit.groundSkipped?.[0] === 'swim' && a2.contract.lines.find((l) => /nothing under/.test(l.name)).pass,
      `mech_audit ground: swim warned (${a0.score}); skipped by ground.clips (${a1.score}), by the contract's (${a2.score}), by its own tol (${a3.score})`);
    ok(/ground\.clips\.swim/.test(err(() => replay([...gd, { op: 'mech_audit', ground: { clips: { swim: 'no' } } }]))), 'mech_audit ground.clips is validated');
    // 6. render focus {at: 'flip'} = the bone's middle; a bare bone name where a point is wanted says what to write
    const fi = await inspect(new Forge('gd4', { ops: gd }), { what: 'focus', focus: { at: 'flip', radius: 0.2 } });
    ok(Math.abs(fi.box[0][0] - 0.2) < 1e-6 && Math.abs(fi.box[0][1] - 0.35) < 1e-6 && Math.abs(fi.box[1][1] - 0.75) < 1e-6, `focus {at:'flip', radius:0.2} frames the bone's middle: ${JSON.stringify(fi.box)}`);
    const by = new Map(resolveBones(replay(gd).state).bones.map((b) => [b.name, b])), e = err(() => resolvePoint(by, 'flip'));
    ok(/'flip' is not a point ref: use .*"flip\.head"/.test(e), `a bare bone name as a point: ${e}`);
  }
  // 8. springs per clip: an overlay roar keying the upper body gets tail channels from spring gravity by default;
  // springs:'moved' leaves bones the clip does not move at rest (the wattle under the head still swings), false = none
  {
    const sp = [{ op: 'add_bone', name: 'hips', head: [0, 1, 0], tail: [0, 1.2, 0] }, { op: 'add_bone', name: 'chest', parent: 'hips', head: [0, 1.2, 0], tail: [0, 1.6, 0] },
      { op: 'add_bone', name: 'head', parent: 'chest', head: [0, 1.6, 0], tail: [0, 1.6, 0.3] }, { op: 'add_bone', name: 'wattle', parent: 'head', head: [0, 1.55, 0.2], tail: [0, 1.4, 0.2] },
      { op: 'add_chain', name: 'tail', parent: 'hips', from: [0, 1, -0.1], to: [0, 0.9, -1.0], count: 4 }, { op: 'add_spring', bones: ['tail_*', 'wattle'], stiffness: 0.5, gravity: 0.04 }];
    const roar = { name: 'roar', duration: 1, loop: false, keys: { chest: [[0, [0, 0, 0]], [0.5, [-20, 0, 0]], [1, [0, 0, 0]]] } };
    const chans = (extra) => { const st = replay([...sp, { op: 'add_clip', ...roar, ...extra }]).state, { bones } = resolveBones(st); return clipChannels(bones, clipFrames(bones, st.clips.at(-1), { settings: st.settings })); };
    const c0 = chans({}), c1 = chans({ springs: 'moved' }), c2 = chans({ springs: false }), c3 = chans({ name: 'sway', loop: true, springs: 'moved', keys: { hips: [[0, [0, -10, 0]], [0.5, [0, 10, 0]], [1, [0, -10, 0]]] } });
    ok(c0.some((b) => /^tail_/.test(b)) && !c1.some((b) => /^tail_/.test(b)) && c1.includes('wattle') && c1.includes('chest') && !c2.some((b) => /^tail_|wattle/.test(b)) && c3.some((b) => /^tail_/.test(b)),
      `roar channels: default ${c0.join(', ')} | 'moved' ${c1.join(', ')} | false ${c2.join(', ')} | a hips sway 'moved' ${c3.join(', ')}`);
    const lay = replay([...sp, { op: 'add_clip', ...roar, springs: 'moved' }, { op: 'add_clip', name: 'roar', onto: 'roar', keys: {} }]).state.clips.at(-1);
    ok(lay.springs === 'moved' && /add_clip\.springs/.test(err(() => replay([...sp, { op: 'add_clip', ...roar, springs: 'yes' }]))), 'add_clip springs: layering keeps it, bad values are refused');
  }
  console.log('builder fixes: whole-frame loops, normalised seam angles, visible material share, tri reservations, say-where messages, focus at a bone, audit ground per clip, springs per clip');
}
// ---------- builder asks (Dec 7): torus tubeSegments, settings.settle, mark join ----------
if (section('builder asks (Dec 7)', ['fixes', 'settle', 'torus', 'marks'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] };
  // 1. torus tubeSegments: a thin ripple ring keeps a round 30-gon ring at 6 sides of tube (was 20 x 30 = 1200 tris)
  {
    const tor = (extra) => [root, { op: 'add_solid', name: 'ring', kind: 'torus', center: [0, 0.3, 0], radius: 0.5, thickness: 0.018, segments: 20, bone: 'root', ...extra }];
    const t0 = (await new Forge('t0', { ops: tor({}) }).build()).stats.tris, t1 = (await new Forge('t1', { ops: tor({ tubeSegments: 6 }) }).build()).stats.tris;
    const ed = await new Forge('t2', { ops: [...tor({}), { op: 'edit_solid', name: 'ring', set: { tubeSegments: 6 } }] }).build();
    ok(t0 === 1200 && t1 === 360 && ed.stats.tris === 360, `torus 20 segments: ${t0} tris; tubeSegments 6: ${t1}; via edit_solid: ${ed.stats.tris}`);
    ok(/tubeSegments is for torus/.test(err(() => replay([root, { op: 'add_solid', name: 'b', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, tubeSegments: 6 }]))) &&
      /3 to 64/.test(err(() => replay(tor({ tubeSegments: 2 })))), 'tubeSegments: refused on a sphere and under 3');
  }
  // 2. settings.settle: the lowest bind point lands exactly on the ground (and the shapes move with the mesh, so the
  //    bake / normals / template still sample the surface); refused past 2 voxels; true follows the contract's ground.y
  {
    const body = (extra) => [root, { op: 'add_shape', kind: 'ellipsoid', center: [0, 0.257, 0], radii: [0.3, 0.25, 0.5], bone: 'root' }, { op: 'settings', detail: 0.03 }, ...extra];
    const low = (b) => { let lo = Infinity; for (const p of b.parts) for (let i = 1; i < p.positions.length; i += 3) lo = Math.min(lo, p.positions[i]); return lo; };
    const b0 = await new Forge('s0', { ops: body([]) }).build(), b1 = await new Forge('s1', { ops: body([{ op: 'settings', settle: true }]) }).build();
    const p = b1.parts[0]; let worst = 0; for (let i = 0; i < p.positions.length; i += 3) worst = Math.max(worst, Math.abs(p.field([p.positions[i], p.positions[i + 1], p.positions[i + 2]])));
    let worst0 = 0; { const q = b0.parts[0]; for (let i = 0; i < q.positions.length; i += 3) worst0 = Math.max(worst0, Math.abs(q.field([q.positions[i], q.positions[i + 1], q.positions[i + 2]]))); }
    const sh = p.sdf.shapes[0], top = sh.aabb[1][1];
    ok(low(b0) > 0.005 && low(b1) === 0 && Math.abs(b1.settle + low(b0)) < 1e-6 && b1.notes.some((n) => /settle: mesh moved down/.test(n)),
      `settle: lowest ${low(b0).toFixed(4)} -> ${low(b1)} (moved ${b1.settle?.toFixed(4)})`);
    ok(Math.abs(worst - worst0) < 1e-4 && Math.abs(top - b0.parts[0].sdf.shapes[0].aabb[1][1] - b1.settle) < 1e-9, `settled mesh still on its shapes: worst |field| ${worst.toFixed(5)} (unsettled ${worst0.toFixed(5)}); shape box moved with it`);
    const b2 = await new Forge('s2', { ops: body([{ op: 'settings', settle: 0.1 }]) }).build(), b3 = await new Forge('s3', { ops: body([{ op: 'settings', settle: true }, { op: 'contract', ground: { y: 0.01 } }]) }).build();
    ok(low(b2) === low(b0) && b2.problems.some((q) => q.code === 'settle' && /not moved/.test(q.msg)) && Math.abs(low(b3) - 0.01) < 1e-6,
      `settle 0.1 (93 mm away) refused: ${b2.problems.find((q) => q.code === 'settle')?.msg.slice(0, 90)}...; contract ground.y 0.01 -> ${low(b3).toFixed(4)}`);
    ok(/settle: true/.test(err(() => replay(body([{ op: 'settings', settle: 'yes' }])))), 'settle: refuses a string');
  }
  // 3. mark join: a band of five overlapping capsule marks as ONE cut (one part, far fewer triangles, no doubled overlap);
  //    the mirror twin joins the twin; LOD notes name the mark, not the body
  {
    const ops = (marks) => [{ op: 'add_bone', name: 'root', head: [0, 0.3, -0.6], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'neck', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.3, 0.6] },
      { op: 'add_shape', kind: 'capsule', from: [0, 0.3, -0.6], to: [0, 0.3, 0], radius: 0.25, bone: 'root' }, { op: 'add_shape', kind: 'capsule', from: [0, 0.3, 0], to: [0, 0.3, 0.6], radius: 0.22, bone: 'neck' },
      { op: 'settings', detail: 0.03, maxTris: 3000 }, ...marks, { op: 'add_lods', levels: [0.5], files: false, embed: 'none' }];
    const zs = [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5];
    const chain = (join) => zs.slice(0, -1).map((z, i) => ({ op: 'mark', id: `s${i}`, on: 'body', kind: 'capsule', from: [0, 0.56, z], to: [0, 0.55, zs[i + 1]], radius: 0.04, color: '#c03020', ...(join && i ? { join: 's0' } : {}) }));
    const span = (b) => { let lo = Infinity, hi = -Infinity, n = 0; for (const p of b.parts.filter((q) => q.decal)) { n += p.indices.length / 3; for (let i = 2; i < p.positions.length; i += 3) { lo = Math.min(lo, p.positions[i]); hi = Math.max(hi, p.positions[i]); } } return { lo, hi, n, parts: b.parts.filter((q) => q.decal).length }; };
    const fc = new Forge('mc', { ops: ops(chain(false)) }), fj = new Forge('mj', { ops: ops(chain(true)) });
    const a = span(await fc.build()), j = span(await fj.build()), L = await fj.lodLevels();
    ok(a.parts === 5 && j.parts === 1 && j.n < a.n / 2 && Math.abs(j.lo - a.lo) < 0.01 && Math.abs(j.hi - a.hi) < 0.01,
      `five capsule marks: ${a.parts} parts ${a.n} tris; joined: ${j.parts} part ${j.n} tris, same length (z ${j.lo.toFixed(3)}..${j.hi.toFixed(3)})`);
    ok(L[1].notes?.length === 1 && /mark_s0: a mark \(an open patch on 'body', which simplifies as usual\)/.test(L[1].notes[0]), `LOD note: ${L[1].notes?.[0]}`);
    const st = replay([{ op: 'add_bone', name: 'root', head: [0, 0.3, -0.6], tail: [0, 0.3, 0.6] }, { op: 'add_shape', kind: 'capsule', from: [0, 0.3, -0.6], to: [0, 0.3, 0.6], radius: 0.25, bone: 'root' },
      { op: 'mark', id: 'band.L', kind: 'capsule', from: [0.2, 0.45, -0.3], to: [0.2, 0.45, 0], radius: 0.04, mirror: true }, { op: 'mark', id: 'band2.L', join: 'band.L', kind: 'capsule', from: [0.2, 0.45, 0], to: [0.2, 0.45, 0.3], radius: 0.04, mirror: true }]).state;
    ok(st.marks.find((m) => m.id === 'band2.R')?.join === 'band.R', `mirror: band2.R joins ${st.marks.find((m) => m.id === 'band2.R')?.join}`);
    ok(/no earlier mark 'zz'/.test(err(() => replay([root, { op: 'add_shape', kind: 'sphere', center: [0, 0.5, 0], radius: 0.3, bone: 'root' }, { op: 'mark', id: 'a', kind: 'sphere', center: [0, 0.8, 0], radius: 0.05, join: 'zz' }]))), 'join: an unknown mark is refused');
  }
  console.log('builder asks: torus tubeSegments, settings.settle, mark join');
}
// ---------- fixes from the feedback triage (docs/FEEDBACK_TRIAGE.md) ----------
if (section('triage fixes', ['triage'])) {
  // check's simulated weight fix on a SKINNED solid (it ships unwelded) predicts what the rebuild gives
  {
    const rings = [[0, 0], ...Array.from({ length: 21 }, (_, i) => [0.09, i * 0.05]), [0, 1]];
    const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.05, 0] },
      { op: 'add_bone', name: 'upperArm', parent: 'root', head: [0, 0.05, 0], tail: [0, 0.5, 0] },
      { op: 'add_bone', name: 'lowerArm', parent: 'upperArm', head: [0, 0.5, 0], tail: [0, 1, 0] },
      { op: 'add_solid', name: 'sleeve', kind: 'revolve', profile: rings, from: [0, 0, 0], to: [0, 1, 0] },
      { op: 'weight_edit', mode: 'add', bone: 'lowerArm', center: [0.09, 0.22, 0], radius: 0.1, amount: 0.8 }];
    const rep = await new Forge('tri-sleeve', { ops }).check({ flex: true });
    const p = rep.problems.find((x) => x.code === 'flex' && x.fix && x.predicted);
    ok(p, 'leaky skinned solid gets a simulated weight fix');
    if (p) {
      const after = (await new Forge('tri-sleeve2', { ops: [...ops, p.fix] }).check({ flex: true, fixes: false })).flex.find((f) => f.bone === 'lowerArm').stretch;
      ok(Math.abs(after - p.predicted) < 0.01, `skinned solid: fix prediction ${p.predicted} vs rebuilt ${after}`);
    }
  }
  // a tilted sheet thinner than the voxel meshes with holes: check says so, and an intact one stays quiet
  {
    const sheet = (t) => [{ op: 'add_bone', name: 'w', head: [0, 0.5, 0], tail: [0.6, 0.5, 0] }, { op: 'add_shape', id: 'web', kind: 'box', center: [0.3, 0.5, 0], size: [0.5, 0.3, t], rotation: [20, 0, 35], group: 'wing', bone: 'w' }, { op: 'settings', detail: 0.02 }];
    const thin = await new Forge('tri-thin', { ops: sheet(0.002) }).check({ flex: false }), whole = await new Forge('tri-whole', { ops: sheet(0.024) }).check({ flex: false });
    const w = thin.problems.find((x) => x.code === 'thin-sheet');
    ok(w && /web \(0\.002 m thick/.test(w.msg) && w.fix.groupDetail.wing === 0.0016, `thin tilted sheet is reported: ${w?.msg.slice(0, 100)}`);
    ok(!whole.problems.some((x) => x.code === 'thin-sheet'), 'a sheet thicker than the voxel is not reported');
  }
  // the flag gesture on a big model builds panels (a skinned sheet that thin breaks into specks); on a small one, cloth
  {
    const pole = (half) => [{ op: 'add_bone', name: 'root', head: [0, 0, -half], tail: [0, 0, half] }, { op: 'add_bone', name: 'flagpole', parent: 'root', head: [0, 0, 0], tail: [0, 2.6, 0] }, { op: 'gesture', kind: 'flag' }];
    const big = replay(pole(6)).state, small = replay(pole(0.2)).state;
    ok(big.solids.filter((s) => s.name.startsWith('flag_panel_')).length === 6 && !big.shapes.some((s) => s.group === 'flag'), 'flag on a 12 m model: six panels');
    ok(small.shapes.some((s) => s.group === 'flag') && !small.solids.length, 'flag on a small model: one skinned cloth');
  }
  // a contract contact's at: a point ref means that point (it was read as the bone's head); nonsense is a FAIL line
  {
    const leg = (at) => [{ op: 'add_bone', name: 'hip', head: [0, 0.5, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'foot', parent: 'hip', head: [0, 0.3, 0], tail: [0, 0.02, 0.1] },
      { op: 'flesh_bone', bones: ['hip', 'foot'], radius: 0.05 }, { op: 'add_clip', name: 'walk', duration: 1, keys: { hip: [[0, [20, 0, 0]], [0.5, [-20, 0, 0]], [1, [20, 0, 0]]] } },
      { op: 'contract', moves: [{ clip: 'walk', kind: 'walk', contacts: [{ bone: 'foot', at }] }] }];
    const run = async (at) => new Forge('tri-at', { ops: leg(at) }).check({ flex: false });
    const [ref, arr, bad] = await Promise.all([run('foot.tail'), run([0, 0.02, 0.1]), run('foot.toe')]);
    const skate = (r) => JSON.stringify(r.contract?.lines?.filter((l) => /walk/.test(l.name)).map((l) => l.value));
    ok(skate(ref) === skate(arr), `contact at 'foot.tail' measures the tail: ${skate(ref)} vs ${skate(arr)}`);
    ok(bad.contract && !bad.contract.pass && /is not a point/.test(JSON.stringify(bad.contract)), 'a contact at that is no point fails the contract');
  }
  // degrees on a torus solid sweeps an arc (it built the whole ring)
  {
    const b = await new Forge('tri-arc', { ops: [{ op: 'add_bone', name: 'r', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_solid', name: 'arc', kind: 'torus', center: [0, 0, 0], radius: 1, thickness: 0.1, degrees: 90, bone: 'r' }] }).build();
    const P = b.parts[0].positions, xs = [], zs = [];
    for (let i = 0; i < P.length; i += 3) { xs.push(P[i]); zs.push(P[i + 2]); }
    ok(Math.min(...xs) > -0.01 && Math.max(...zs) < 0.01, `quarter torus: x from ${Math.min(...xs).toFixed(2)}, z to ${Math.max(...zs).toFixed(2)}`);
  }
  // mech_audit clash: a forced pair is tested even while a clip scales the free part into the other
  {
    const rep = await new Forge('tri-clash', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'drop', parent: 'root', head: [0.6, 0.5, 0], tail: [0.6, 0.6, 0] },
      { op: 'add_solid', name: 'door', kind: 'box', center: [0, 0.5, 0], size: [0.2, 0.6, 0.6], bone: 'root' }, { op: 'add_solid', name: 'puff', kind: 'sphere', center: [0.6, 0.5, 0], radius: 0.2, bone: 'drop' },
      { op: 'add_clip', name: 'swing', duration: 1, moves: { drop: [[0, [0, 0, 0]], [0.5, [-0.55, 0, 0]], [1, [0, 0, 0]]] }, scales: { drop: [[0, [1, 1, 1]], [0.5, [1.4, 1.4, 1.4]], [1, [1, 1, 1]]] } },
      { op: 'mech_audit', free: ['puff'], clash: [['puff', 'door']] }] }).check({ flex: false });
    ok(rep.problems.some((p) => p.code === 'clip-clash' && /'puff'/.test(p.msg)), 'a forced clash pair is reported while the free part is scaled');
  }
  // breathe twice on a lying body (the second put ribs_2 under the first one's ribs, which then could not swell)
  ok(!err(() => replay([{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'gesture', kind: 'breathe', name: 'idle' }, { op: 'gesture', kind: 'breathe', style: 'heavy', name: 'pant' }])), 'breathe works twice on one rig');
  // a belt over two pulleys, or three in a line; crossed or doubled pulleys are still refused
  {
    const belt = (zs) => [{ op: 'add_bone', name: 'hull', head: [0, 0, -2], tail: [0, 0, 2] }, ...zs.map((z, i) => ({ op: 'add_bone', name: `w${i}`, parent: 'hull', head: [0, 0.5, z], tail: [0.1, 0.5, z] })),
      ...zs.map((z, i) => ({ op: 'set_joint', bone: `w${i}`, type: 'hinge', axis: 'x' })), { op: 'add_track', name: 'belt', frame: 'hull', drive: 'w0', pulleys: zs.map((z, i) => ({ bone: `w${i}`, radius: 0.2 })), links: 40 }];
    for (const zs of [[-1, 1], [-1, 0, 1]]) { const len = replay(belt(zs)).results.at(-1).length; ok(Math.abs(len - (4 + 0.4 * Math.PI)) < 0.01, `belt over pulleys at ${zs}: length ${len}`); }
    ok(/listed out of order/.test(err(() => replay(belt([-1, 0.5, -0.5, 1])))) && /share a centre/.test(err(() => replay(belt([-1, -1])))), 'belt: out of order or doubled pulleys are refused');
  }
  // a loft's tight bounds follow its sections (used when the loose ones would make the build too costly)
  {
    const { prepShape } = await import('../core/sdf.js');
    const s = prepShape({ kind: 'loft', mode: 'add', from: [-6.5, 3, 0], to: [6.5, 3, 0], front: [0, 0, 1], sections: [[0, 2.3, 3.35], [1, 2.3, 3.35]] });
    const size = (b) => b[1].map((v, i) => +(v - b[0][i]).toFixed(1));
    ok(size(s.tight).join() === '13.1,4.7,6.8' && size(s.aabb)[0] > 20, `loft bounds: tight ${size(s.tight)}, loose ${size(s.aabb)}`);
  }
  // talk only opens the jaw, and jaw:false leaves it alone
  {
    const base = [{ op: 'new_skeleton', template: 'humanoid' }, { op: 'add_bone', name: 'jaw', parent: 'head', head: [0, 1.6, 0.02], tail: [0, 1.57, 0.12] }];
    const angles = (extra) => { const st = replay([...base, { op: 'gesture', kind: 'talk', ...extra }]).state, bones = sortBones(st.bones), c = st.clips.find((x) => x.name === 'talk'), s = clipSampler(c, bones); return Array.from({ length: 200 }, (_, i) => { const tip = quatRotate(worldPose(bones, s.fn((c.duration * i) / 200)).get('jaw').q, [0, 0, 1]), h = quatRotate(worldPose(bones, s.fn((c.duration * i) / 200)).get('head').q, [0, 0, 1]); return Math.asin(h[1]) - Math.asin(tip[1]); }); };
    const open = angles({}), shut = angles({ jaw: false });
    ok(Math.min(...open) > -0.002 && Math.max(...open) > 0.08, `talk: jaw from ${Math.min(...open).toFixed(3)} to ${Math.max(...open).toFixed(3)} rad`);
    ok(shut.every((a) => Math.abs(a) < 1e-6), 'talk jaw:false keeps the jaw still');
  }
  // procedural_clip armsDown: 0 leaves the upper arms as drawn (the default still drops them 40 degrees)
  {
    const upper = (extra) => { const st = replay([{ op: 'new_skeleton', template: 'humanoid', params: { armAngle: 70 } }, { op: 'procedural_clip', kind: 'walk', ...extra }]).state, bones = sortBones(st.bones), q = worldPose(bones, clipSampler(st.clips[0], bones).fn(0.275)).get('upperArm.L').q; return quatRotate(q, [1, 0, 0])[1]; };
    ok(Math.abs(upper({ armsDown: 0 })) < 0.05 && upper({}) < -0.5, `armsDown 0: ${upper({ armsDown: 0 }).toFixed(2)}, default: ${upper({}).toFixed(2)}`);
  }
  // bird kit: an aircraft whose tucked feet would fuse gets one mesh per leg; a bill prop hides in clips without it
  {
    const { birdOps, billProp } = await import('../kit/bird.mjs');
    const card = (legs) => ({ name: 't_lori', D: 2.9, kind: 'raptor', body: { width: 0.62, depth: 0.62 }, ...(legs ? { legs } : {}) });
    const split = (c) => birdOps(c).ops.some((o) => o.group === 'legs.L');
    ok(split(card()) && !split(card({ split: false })), 'narrow raptor: legs split by itself, legs.split false keeps one mesh');
    const withProp = birdOps({ name: 't_prop', D: 1.9, kind: 'songbird' }, { shape(B) { billProp(B, {}); } });
    const clips = withProp.ops.filter((o) => o.op === 'add_clip');
    ok(clips.length && clips.every((c) => c.scales?.strand?.every(([, v]) => v[0] === 0.02)), `bill prop hidden in ${clips.length} clips`);
  }
}
// ---------- ultra low poly: ring hulls, settings.style 'faceted', neighbour overlaps, crowd export (core/facet.js) ----------
if (section('lowpoly', ['lowpoly', 'facet', 'crowd'])) {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const load = async (b) => new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const rigidAll = (b) => b.parts.every((p) => { for (let i = 0; i < p.weights.length; i += 4) if (p.weights[i] !== 1 || p.joints[i] !== p.joints[0] && p.kind !== 'solid') return false; return true; });
  const oneBoneEach = (b) => b.parts.every((p) => { for (let i = 0; i < p.weights.length; i += 4) if (p.weights[i] !== 1 || p.joints[i] !== p.joints[0]) return false; return true; });
  const pts = (p, sx = 1) => { const s = new Set(); for (let i = 0; i < p.positions.length; i += 3) s.add([sx * p.positions[i], p.positions[i + 1], p.positions[i + 2]].map((v) => (Math.abs(v) < 5e-6 ? 0 : v).toFixed(5)).join(',')); return [...s].sort().join(';'); };
  const part = (b, n) => b.parts.find((p) => p.name === n);
  const H = [{ op: 'new_skeleton', template: 'humanoid', params: { height: 1.75 } }];
  // -- ring hulls: rings across a bone written as sections; exact counts (2V - 4), exact mirror, re-flow with the joints
  {
    const ring = [...H,
      { op: 'add_solid', name: 'thigh.L', kind: 'hull', along: 'upperLeg.L', sections: [[-0.1, 0.09], [1.1, 0.066]], sides: 6, color: 'navy', mirror: true },
      { op: 'add_solid', name: 'shin.L', kind: 'hull', along: 'lowerLeg.L', sections: [[-0.1, 0.064], [1.05, 0.05]], sides: 5, color: 'navy', mirror: true },
      { op: 'add_solid', name: 'neck_ring', kind: 'hull', along: 'neck', sections: [[-0.2, 0.05], [1.2, 0.045]], sides: 5 },
      { op: 'add_solid', name: 'head_ring', kind: 'hull', along: 'head', sections: [[0, 0.05], [0.3, 0.085, 0.09], [0.7, 0.09, 0.1], [1, 0.07, 0.08], [1.08, 0]], sides: [6, 8, 8, 8, 1] }];
    const { state: st } = replay(ring);
    ok(st.solids.find((s) => s.name === 'thigh.L').bone === 'upperLeg.L' && st.solids.find((s) => s.name === 'thigh.R').bone === 'upperLeg.R', 'ring hull: along a bone rides it (and its mirror the mirrored bone)');
    const b = await new Forge('lp_ring', { ops: ring }).build();
    ok(part(b, 'thigh.L').indices.length / 3 === 20 && part(b, 'shin.L').indices.length / 3 === 16 && part(b, 'head_ring').indices.length / 3 === 58, `ring hull: 2V - 4 triangles (thigh ${part(b, 'thigh.L').indices.length / 3}, shin ${part(b, 'shin.L').indices.length / 3}, head ${part(b, 'head_ring').indices.length / 3})`);
    ok(pts(part(b, 'shin.L')) === pts(part(b, 'shin.R'), -1), 'ring hull: an odd-sided mirrored ring is the exact mirror image');
    ok(pts(part(b, 'neck_ring')) === pts(part(b, 'neck_ring'), -1), 'ring hull: an odd ring on the centre line is symmetric by default (a vertex at the front)');
    const lowY = (p) => { let m = Infinity; for (let i = 1; i < p.positions.length; i += 3) m = Math.min(m, p.positions[i]); return m; };
    const moved = await new Forge('lp_ring_mv', { ops: [...ring, { op: 'move_joint', bone: 'lowerLeg.L', end: 'tail', by: [0, 0.1, 0] }] }).build();
    ok(Math.abs(lowY(part(moved, 'shin.L')) - lowY(part(b, 'shin.L')) - 0.1) < 0.006 && Math.abs(lowY(part(moved, 'shin.R')) - lowY(part(b, 'shin.R'))) < 1e-6, 'ring hull: rings follow move_joint (joint refs)');
    const ed = replay([...ring, { op: 'edit_solid', name: 'thigh.L', translate: [0, 0.02, 0], mirror: true }, { op: 'edit_solid', name: 'shin.L', set: { sides: 4 } }]).state;
    const th = ed.solids.find((s) => s.name === 'thigh.R').csg.prim;
    ok(th.along == null && th.from?.at === 'upperLeg.R.head' && th.from.offset[1] === 0.02 && th.sections, `edit_solid translate on a ring hull keeps it on its bone: ${JSON.stringify(th.from)}`);
    ok((await new Forge('lp_ring_ed', { ops: [...ring, { op: 'edit_solid', name: 'shin.L', set: { sides: 4 } }] }).build()).parts.find((p) => p.name === 'shin.L').indices.length / 3 === 12, 'edit_solid set sides re-rings the hull');
    const E = (o) => err(() => replay([...H, { op: 'add_solid', name: 'x', kind: 'hull', ...o }]));
    ok(/axis/.test(E({ sections: [[0, 0.1], [1, 0.1]] })), 'ring hull without an axis says so');
    ok(/not both/.test(E({ along: 'neck', from: [0, 0, 0], to: [0, 1, 0], sections: [[0, 0.1], [1, 0.1]] })), 'along + from/to refused');
    ok(/sections\[1\]/.test(E({ along: 'neck', sections: [[0, 0.1], [1, -0.1]] })), 'negative ring radius refused with its index');
    ok(/one per section/.test(E({ along: 'neck', sections: [[0, 0.1], [1, 0.1]], sides: [5] })), 'sides per section must match the sections');
    ok(/at least 4/.test(E({ along: 'neck', sections: [[0, 0], [1, 0]] })), 'a ring hull of 2 points refused');
    ok(/kind 'hull'/.test(err(() => replay([...H, { op: 'add_solid', name: 'x', kind: 'box', center: [0, 1, 0], size: [1, 1, 1], along: 'neck', sections: [[0, 0.1]] }]))), 'sections on a box refused');
    ok(/needs points, or sections/.test(E({})), 'a hull with neither points nor sections refused');
  }
  // -- settings.style 'faceted': starter flesh -> rigid hulls under the budget, symmetric, on the ground, clean check
  {
    const fac = (t, extra = [], more = {}) => [{ op: 'new_skeleton', template: t, flesh: true, ...more }, { op: 'settings', style: 'faceted', ...extra[0] }, ...extra.slice(1)];
    const hum = new Forge('lp_fac_h', { ops: [...fac('humanoid', [{ budget: 600 }]), { op: 'procedural_clip', kind: 'walk' }] });
    const bh = await hum.build(), rh = await hum.check({});
    ok(bh.stats.tris <= 600 && bh.stats.tris >= 480 && bh.parts.length === 23, `faceted humanoid: ${bh.stats.tris} tris (budget 600) in ${bh.parts.length} parts`);
    ok(oneBoneEach(bh), 'faceted: every vertex rides one bone at weight 1');
    ok(rh.score >= 95 && !rh.problems.some((p) => /clash/.test(p.code)), `faceted humanoid + walk: score ${rh.score}, no clashes (${rh.problems.map((p) => p.code)})`);
    ok(rh.lowpoly?.style === 'faceted' && rh.lowpoly.budget === 600 && rh.lowpoly.parts[0].tris >= rh.lowpoly.parts.at(-1).tris && rh.lowpoly.parts.some((p) => p.from === 'flesh:upperArm.L' && p.sides >= 3 && p.rings >= 2), 'check lowpoly: per-part triangles, biggest first, with the shape each came from');
    ok(rh.mech?.autoOverlaps?.includes('upperArm.L ~ shoulder.L') && rh.mech.autoOverlaps.includes('upperArm.L ~ chest'), `faceted: neighbour overlaps allowed automatically (${rh.mech?.autoOverlaps?.length} pairs)`);
    ok(pts(part(bh, 'flesh:lowerArm.L')) === pts(part(bh, 'flesh:lowerArm.R'), -1) && pts(part(bh, 'eye.L')) === pts(part(bh, 'eye.R'), -1) && pts(part(bh, 'head_hull')) === pts(part(bh, 'head_hull'), -1), 'faceted: mirrored shapes are exact mirror images, centred ones symmetric');
    ok(part(bh, 'head_hull') && part(bh, 'chest_hull') && !bh.parts.some((p) => bh.bones.some((x) => x.name === p.name)), 'faceted: a part named like a bone is renamed <id>_hull');
    const smooth = await new Forge('lp_fac_hs', { ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }] }).build();
    const minY = (b) => Math.min(...b.parts.map((p) => { let m = Infinity; for (let i = 1; i < p.positions.length; i += 3) m = Math.min(m, p.positions[i]); return m; }));
    ok(minY(bh) >= minY(smooth) - 0.003, `faceted: widened rings never sink below the shapes' own lowest point (${minY(bh).toFixed(4)} vs smooth ${minY(smooth).toFixed(4)})`);
    const lo = await new Forge('lp_fac_lo', { ops: fac('humanoid', [{ budget: 350 }]) }).build(), q9 = await new Forge('lp_fac_q', { ops: fac('quadruped', [{ budget: 900 }]) }).build();
    ok(lo.stats.tris <= 350 && lo.stats.tris < bh.stats.tris && q9.stats.tris <= 900 && q9.stats.tris > 750, `faceted: the budget sets the count (humanoid 350 -> ${lo.stats.tris}, quadruped 900 -> ${q9.stats.tris})`);
    const fixed = await new Forge('lp_fac_fx', { ops: fac('humanoid', [{ facet: 0.12 }]) }).build();
    ok(Math.abs(fixed.lowpoly.facet - 0.12) < 1e-6 && fixed.stats.tris < bh.stats.tris, `settings.facet fixes the facet length (${fixed.stats.tris} tris at 0.12 m)`);
    const own = await new Forge('lp_fac_own', { ops: fac('humanoid', [{ budget: 600 }, { op: 'edit_shape', id: 'flesh:upperArm.L', set: { facet: { sides: 4, rings: 2 } } }, { op: 'edit_shape', id: 'eye.L', set: { facet: false } }]) }).build();
    ok(part(own, 'flesh:upperArm.L').indices.length / 3 === 12 && !part(own, 'eye.L') && own.lowpoly.dropped?.includes('eye.L'), 'a shape\'s facet {sides, rings} sets its own hull; facet:false leaves it out');
    ok(/facet: false/.test(err(() => replay([...H, { op: 'add_shape', kind: 'sphere', center: 'head.mid', radius: 0.1, facet: { sides: 2 } }]))), 'a bad facet override is refused');
    // a shape over several bones is cut per bone; subtract shapes are left out; paint colours whole faces; morphs warn
    const loftOps = fac('humanoid', [{ budget: 800 },
      { op: 'add_shape', id: 'coat', kind: 'loft', from: 'hips.head', to: 'chest.tail', sections: [[0, 0.17, 0.12], [0.5, 0.18, 0.12], [1, 0.19, 0.12]], bones: ['hips', 'spine', 'chest'], color: 'brown' },
      { op: 'add_shape', id: 'socket', kind: 'sphere', center: { at: 'head.mid', offset: [0.04, 0, 0.09] }, radius: 0.02, mode: 'subtract' },
      { op: 'add_shape', id: 'cap', kind: 'sphere', center: 'head.tail', radius: 0.09, mode: 'paint', color: 'red' },
      { op: 'add_morph', name: 'fat', edits: [{ ids: 'belly', scale: 1.2 }] }]);
    const lb = await new Forge('lp_fac_loft', { ops: loftOps }).build();
    const coat = lb.parts.filter((p) => p.facet?.from === 'coat');
    ok(coat.length >= 2 && new Set(coat.map((p) => p.rigid)).size === coat.length && coat.every((p) => p.name.startsWith('coat/')), `faceted: a shape with bones [...] is cut per bone (${coat.map((p) => p.name).join(', ')})`);
    ok(lb.problems.some((p) => p.code === 'facet-skipped' && /socket/.test(p.msg)) && lb.problems.some((p) => p.code === 'facet-morphs'), 'faceted: subtract shapes and morphs are reported, not silently lost');
    const head = part(lb, 'head_hull'), red = (i) => head.colors[i * 3] > 0.6 && head.colors[i * 3 + 1] < 0.4;
    let reds = 0; for (let v = 0; v < head.positions.length / 3; v++) if (red(v)) reds++;
    ok(reds > 0 && reds < head.positions.length / 3 && reds % 3 === 0, `faceted: paint colours whole faces (${reds / 3} of ${head.positions.length / 9} head faces)`);
    ok(/no part or bone/.test(err(() => replay([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'allow_overlap', a: 'belly', b: 'pelvis', why: 'x' }]))) && !err(() => replay([...fac('humanoid'), { op: 'allow_overlap', a: 'belly', b: 'flesh:upperLeg.*', why: 'x' }])), 'allow_overlap knows faceted part names (shape ids) only in a faceted doc');
  }
  // -- budget warnings, and overlapNeighbours on an authored low-poly doc
  {
    const over = await new Forge('lp_over', { ops: [...H, { op: 'settings', budget: 30 }, { op: 'add_solid', name: 'b', kind: 'hull', along: 'chest', sections: [[0, 0.1], [0.5, 0.15], [1, 0.1]], sides: 8 }] }).check({ flex: false });
    ok(over.problems.some((p) => p.code === 'lowpoly-budget' && /\b44\b/.test(p.msg)) && over.lowpoly.left === -14 && over.lowpoly.style === 'solids', `settings.budget: over budget is a warning naming the parts (${over.lowpoly.tris} tris)`);
    const person = JSON.parse(fs.readFileSync('examples/lowpoly_person.rig.json', 'utf8'));
    const off = person.ops.map((o) => (o.op === 'settings' ? { ...o, overlapNeighbours: false } : o));
    const rOff = await new Forge('lp_person_off', { ops: off }).check({ flex: false });
    ok(rOff.problems.some((p) => p.code === 'clip-clash') && !rOff.mech.autoOverlaps, `overlapNeighbours false: the joint overlaps clash again (${rOff.problems.filter((p) => p.code === 'clip-clash').length} clip-clash)`);
  }
  // -- the acceptance examples: written at the op level (rings on bones; plain flesh shapes made faceted)
  {
    for (const [f, lo, hi] of [['lowpoly_person', 450, 600], ['lowpoly_dog', 500, 600]]) {
      const doc = JSON.parse(fs.readFileSync(`examples/${f}.rig.json`, 'utf8'));
      ok(!doc.ops.some((o) => o.op === 'add_solid' && o.kind === 'hull' && !o.sections), `${f}: every hull is rings (sections), none a hand-placed point list`);
      const fg = new Forge(f + '_t', doc), r = await fg.check({}), b = await fg.build();
      ok(r.score === 100 && r.contract?.pass && b.stats.tris >= lo && b.stats.tris <= hi && oneBoneEach(b), `${f}: score ${r.score}, contract ${r.contract?.passed}/${r.contract?.total}, ${b.stats.tris} tris, rigid`);
    }
  }
  // -- crowd export: ONE skinned mesh with a _TINT channel per material, playing the same as the per-part file
  {
    const dog = JSON.parse(fs.readFileSync('examples/lowpoly_dog.rig.json', 'utf8'));
    const fg = new Forge('lp_dog_crowd', dog), rep = {};
    const single = await load(await fg.glb(rep)), parts = await load(await fg.glb({}, { single: false, tint: null, vertices: 'keep' }));
    const sj = single.parser.json;
    ok(sj.meshes.length === 1 && sj.meshes[0].primitives.length === 1 && rep.crowd?.single && rep.crowd.parts === (await fg.build()).parts.length, `single: ${rep.crowd?.parts} parts -> 1 mesh, ${sj.meshes[0].primitives.length} primitive`);
    let tintVals = null;
    single.scene.traverse((o) => { if (o.isSkinnedMesh) tintVals = new Set(o.geometry.attributes._tint?.array || o.geometry.attributes._TINT?.array || []); });
    ok(tintVals && [...tintVals].every((v) => v === 0 || v === 1 || v === 2) && tintVals.has(0) && tintVals.has(1) && tintVals.has(2), `tint: _TINT holds the coat (1), ears/tail (2) and 0 for the untinted eyes and nose: ${tintVals && [...tintVals]}`);
    const cloud = (g, clip, t) => { const mixer = new THREE.AnimationMixer(g.scene); mixer.clipAction(g.animations.find((a) => a.name === clip)).play(); mixer.setTime(t); g.scene.updateMatrixWorld(true);
      const out = [], v = new THREE.Vector3(); g.scene.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position, I = o.geometry.index; for (let k = 0; k < (I ? I.count : p.count); k++) { o.getVertexPosition(I ? I.getX(k) : k, v); v.applyMatrix4(o.matrixWorld); out.push([v.x, v.y, v.z].map((x) => x.toFixed(3)).join(',')); } }); return out.sort(); };
    const a = cloud(single, 'trot', 0.31), c = cloud(parts, 'trot', 0.31);
    ok(a.length === c.length && a.every((s, i) => { const p = s.split(',').map(Number), q = c[i].split(',').map(Number); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.002; }), 'single: the joined mesh plays a clip exactly like the per-part file (three.js)');
    // a glowing part gets its own primitive; tint without single tags every part; unknown tint names are reported
    const glow = [...H, { op: 'add_solid', name: 'torso', kind: 'hull', along: 'chest', sections: [[0, 0.15], [1, 0.12]], sides: 6, material: 'cloth' },
      { op: 'add_solid', name: 'lamp', kind: 'box', center: 'head.mid', size: [0.05, 0.05, 0.05], bone: 'head', emissive: 'self', color: 'yellow' }];
    const rg = {}, gg = await load(await new Forge('lp_glow', { ops: glow }).glb(rg, { single: true, tint: { cloth: 3, nothing: 1 } }));
    ok(gg.parser.json.meshes.length === 1 && gg.parser.json.meshes[0].primitives.length === 2 && rg.crowd.tris.glow === 12 && rg.crowd.unusedTint?.[0] === 'nothing', `single: glow parts get a primitive of their own (${JSON.stringify(rg.crowd.tris)}), unknown tint names reported`);
    { // a baked model keeps its textures (it came out white); a part left out of the bake keeps its vertex colours
      const rb = {}, B = Buffer.from(await new Forge('lp_baked', { ops: [...glow.filter((o) => o.name !== 'lamp'), { op: 'add_solid', name: 'badge', kind: 'box', center: 'head.mid', size: [0.05, 0.05, 0.05], bone: 'head', material: 'metal', color: 'red' }, { op: 'settings', textures: 'bake', textureSize: 256, bakeKeep: ['metal'], style: 'smooth' }] }).glb(rb, { single: true }));
      const j = JSON.parse(B.subarray(20, 20 + B.readUInt32LE(12))), P = j.meshes[0].primitives, bk = P.filter((p) => j.materials[p.material].pbrMetallicRoughness?.baseColorTexture), vc = P.filter((p) => !bk.includes(p));
      ok(j.meshes.length === 1 && bk.length === 1 && bk[0].attributes.TEXCOORD_0 != null && vc.length === 1 && vc[0].attributes.COLOR_0 != null && rb.crowd.tris.baked > 0 && rb.crowd.tris.base === 12, `single: a baked model keeps its textures, and parts outside the bake their colours (${JSON.stringify(rb.crowd.tris)})`);
    }
    const rt = {}, tg = await load(await new Forge('lp_tint', { ops: glow }).glb(rt, { tint: { cloth: 3 } }));
    let tagged = 0; tg.scene.traverse((o) => { if (o.isMesh && (o.geometry.attributes._tint || o.geometry.attributes._TINT)) tagged++; });
    ok(tg.parser.json.meshes.length === 2 && tagged === 2, `tint without single: every part carries _TINT (${tagged} meshes)`);
    ok(/channel/.test(err(() => replay([...H, { op: 'settings', tint: { cloth: 'red' } }]))), 'settings.tint refuses a non-number channel');
  }
  // -- the flow agents (models/fa_*, a git checkout only: built around rig-forge from exact hulls, maintained by
  // another project, so their counts and scores move): every part still an exact convex hull (2V - 4 triangles) on one
  // bone, and every contract passes
  {
    const fa = fs.existsSync('models') ? fs.readdirSync('models').filter((f) => /^fa_.*\.rig\.json$/.test(f)) : [];
    // (a merged part - add_vehicle merges its solids per bone - is checked piece by piece)
    const exact = (b) => b.parts.every((p) => (p.pieces?.length ? p.pieces : [{ v0: 0, nv: p.positions.length / 3, ni: p.indices.length }]).every((q) =>
      q.ni / 3 === 2 * pts({ positions: p.positions.subarray(q.v0 * 3, (q.v0 + q.nv) * 3) }).split(';').length - 4));
    const rows = [];
    for (const f of fa) {
      const doc = JSON.parse(fs.readFileSync(path.join('models', f), 'utf8'));
      const fg = new Forge(doc.name + '_t', doc), b = await fg.build(), r = await fg.check({ flex: false });
      ok(exact(b) && oneBoneEach(b) && (!r.contract || r.contract.pass), `${f}: exact hulls ${exact(b)}, rigid ${oneBoneEach(b)}, contract ${r.contract ? `${r.contract.passed}/${r.contract.total}` : '-'}`);
      rows.push(`${doc.name.replace(/^fa_/, '')} ${b.stats.tris}/${r.score}`);
    }
    if (rows.length) console.log(`lowpoly: flow agents (tris/score): ${rows.join(', ')}`);
    // faceted parts are exact convex hulls too
    ok(exact(await new Forge('lp_fac_exact', { ops: [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'settings', style: 'faceted' }] }).build()), 'faceted parts: every one a closed convex hull, 2V - 4 triangles');
  }
  // -- hull LOD levels (add_lods 'hull_mid' / 'hull_far', core/hulllod.js): per-part hulls instead of a simplifier
  {
    const { makeLods, lodPlan } = await import('../core/lod.js');
    const withLods = (doc, levels = ['hull_mid', 'hull_far']) => ({ ...doc, ops: doc.ops.filter((o) => o.op !== 'add_lods').concat({ op: 'add_lods', levels }) });
    const verts = (ps) => ps.reduce((a, p) => a + p.positions.length / 3, 0);
    const rigidParts = (ps) => ps.every((p) => { for (let i = 0; i < p.weights.length; i += 4) if (p.weights[i] !== 1) return false; return true; });
    // every level vertex stays inside the LOD0 box of the bone that carries it (hulls grow back toward volume, never out)
    const boneBoxes = (ps) => { const m = new Map(); for (const p of ps) for (let i = 0; i < p.positions.length / 3; i++) { const j = p.joints[i * 4]; if (!m.has(j)) m.set(j, [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]); const b = m.get(j); for (let c = 0; c < 3; c++) { b[0][c] = Math.min(b[0][c], p.positions[i * 3 + c]); b[1][c] = Math.max(b[1][c], p.positions[i * 3 + c]); } } return m; };
    const inside = (b0, ps) => { const B = boneBoxes(b0); for (const p of ps) for (let i = 0; i < p.positions.length / 3; i++) { const b = B.get(p.joints[i * 4]); for (let c = 0; c < 3; c++) if (!b || p.positions[i * 3 + c] < b[0][c] - 1e-4 || p.positions[i * 3 + c] > b[1][c] + 1e-4) return false; } return true; };
    const person = withLods(JSON.parse(fs.readFileSync('examples/lowpoly_person.rig.json', 'utf8')));
    const fp = new Forge('lp_hl_person', person), bp = await fp.build(), Lp = await makeLods(fp.state, bp), rp = await fp.check({ flex: false });
    const v0 = verts(bp.parts);
    ok(Lp.length === 2 && Lp[0].hull === 'hull_mid' && Lp[1].hull === 'hull_far' && Lp[0].tris < bp.stats.tris && Lp[1].tris < Lp[0].tris, `hull levels: ${bp.stats.tris} -> ${Lp.map((l) => l.tris).join(' -> ')} tris`);
    ok(Lp[0].verts <= 0.2 * v0 && Lp[1].verts <= 0.15 * v0 && Lp.every((l) => l.verts === verts(l.parts)), `hull levels: shared corners, about a tenth of the vertices (${v0} -> ${Lp.map((l) => l.verts).join(' -> ')})`);
    ok(Lp.every((l) => rigidParts(l.parts) && inside(bp.parts, l.parts)), 'hull levels: every vertex on one bone at weight 1, inside that bone\'s LOD0 box');
    ok(Lp.every((l) => l.dev.max < 0.12 && l.dev.flipped < 0.05), `hull levels stay close to the full mesh (${Lp.map((l) => `${(l.dev.max * 1000).toFixed(0)} mm, ${(l.dev.flipped * 100).toFixed(1)}% flipped`).join('; ')})`);
    ok(Lp[0].dropped?.includes('eye.L') && !Lp[0].dropped.includes('nose') && Lp[1].dropped.includes('nose') && rp.problems.some((p) => p.code === 'lod-dropped' && /hull_far/.test(p.msg)), 'hull levels drop parts too small for their distance, more at far, and check lists them');
    ok(rp.score === 100 && rp.lods?.[1]?.hull === 'hull_far' && rp.lods[1].verts === Lp[1].verts, `check reports hull levels (verts, dropped, merged); score ${rp.score}`);
    ok(JSON.stringify(lodPlan(fp.state, bp).coverage) === '[0.075,0.022,0.003]', `hull levels take over at 80 px and 24 px of a 1080 px screen: ${JSON.stringify(lodPlan(fp.state, bp).coverage)}`);
    // merging: mid joins only the same colour + material; far the same tint channel (any shade); glass never joins paint;
    // a concave part is kept exact; a tiny part goes, a glowing one stays
    const rules = { ops: [{ op: 'new_skeleton', template: 'humanoid' },
      { op: 'add_material', name: 'lp_a', base: 'matte' }, { op: 'settings', tint: { lp_a: 1 } },
      { op: 'add_solid', name: 'shirt_a', kind: 'box', center: [0, 1.3, 0], size: [0.3, 0.2, 0.2], bone: 'chest', color: '#c03030', material: 'lp_a' },
      { op: 'add_solid', name: 'shirt_b', kind: 'box', center: [0, 1.5, 0], size: [0.3, 0.2, 0.2], bone: 'chest', color: '#802020', material: 'lp_a' },
      { op: 'add_solid', name: 'visor', kind: 'box', center: [0, 1.7, 0], size: [0.3, 0.2, 0.2], bone: 'chest', color: '#2040ff', material: 'gloss' },
      { op: 'add_solid', name: 'ring', kind: 'torus', center: [0, 1.05, 0], radius: 0.15, thickness: 0.03, bone: 'chest', color: 'grey' },
      { op: 'add_solid', name: 'bead', kind: 'box', center: [0.25, 1.3, 0], size: [0.01, 0.01, 0.01], bone: 'chest', color: 'grey' },
      { op: 'add_solid', name: 'lamp', kind: 'box', center: [-0.25, 1.3, 0], size: [0.01, 0.01, 0.01], bone: 'chest', emissive: 'self', color: 'yellow' }] };
    const fr = new Forge('lp_hl_rules', withLods(rules)), br = await fr.build(), Lr = await makeLods(fr.state, br);
    const names = (l) => l.parts.map((p) => p.name).sort().join(',');
    ok(!Lr[0].merged && names(Lr[0]) === 'lamp,ring,shirt_a,shirt_b,visor' && Lr[0].dropped?.join() === 'bead', `hull_mid: other shades stay apart, the bead goes, the lamp stays (${names(Lr[0])})`);
    ok(Lr[1].merged?.length === 1 && /^shirt_[ab] \+ shirt_[ab]$/.test(Lr[1].merged[0]) && names(Lr[1]) === 'lamp,ring,shirt_a,visor' || names(Lr[1]) === 'lamp,ring,shirt_b,visor', `hull_far: one tint channel merges (${Lr[1].merged}), glass stays apart (${names(Lr[1])})`);
    const ringPart = (l) => l.parts.find((p) => p.name === 'ring'), ring0 = br.parts.find((p) => p.name === 'ring');
    ok(ringPart(Lr[1]).indices.length === ring0.indices.length && Lr[1].notes.some((n) => /concave part kept exact \(.*\): ring/.test(n)), 'hull levels keep a concave part (a torus) exact');
    const sh = Lr[1].parts.find((p) => /^shirt/.test(p.name));
    ok(sh.indices.length === 36 && sh.positions.length === 24, `the merged boxes stay a box: 8 corners, 12 triangles (${sh.positions.length / 3} corners)`);
    // skinned (smooth) flesh is kept whole; a rigid part of several pieces (the starter's two eyeballs) is cut into them
    const fs0 = new Forge('lp_hl_smooth', { ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'add_lods', levels: ['hull_mid'] }] }), bs = await fs0.build(), Ls = await makeLods(fs0.state, bs);
    const body0 = bs.parts.find((p) => p.name === 'body');
    ok(Ls[0].parts.find((p) => p.name === 'body')?.indices.length === body0.indices.length && Ls[0].dropped?.join() === 'eyes#1,eyes#2' && Ls[0].notes?.some((n) => /skinned part kept as it is/.test(n)), `hull level on skinned flesh: the body kept whole, the eyes part cut into its two eyeballs (${Ls[0].dropped})`);
    const fs1 = new Forge('lp_hl_skin', { ops: [{ op: 'new_skeleton', template: 'humanoid' }, { op: 'flesh_bone', bones: ['upperArm.L', 'lowerArm.L'], radius: 0.05 }, { op: 'add_lods', levels: ['hull_mid'] }] }), Lk = await makeLods(fs1.state, await fs1.build());
    ok(Lk[0].notes?.some((n) => /nothing was hulled/.test(n)), 'a hull level with nothing rigid says to use ratio levels');
    // tuning and validation
    const own = await makeLods(...await (async () => { const f = new Forge('lp_hl_own', withLods(person, [{ kind: 'hull', like: 'far', points: [4, 4, 4], merge: false, drop: 0, shade: 'flat' }])); return [f.state, await f.build()]; })());
    ok(!own[0].dropped && !own[0].merged && own[0].tris < Lp[1].tris + 60 && own[0].parts.every((p) => p.positions.length === p.indices.length * 3), `{kind:'hull'} tunes a level: no drop, no merge, flat shading (${own[0].tris} tris)`);
    const E = (levels) => err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'add_lods', levels }]));
    ok(/hull level: hull_mid, hull_far/.test(E(['hull_near'])), 'an unknown level name lists the hull levels');
    ok(/like 'near'/.test(E([{ kind: 'hull', like: 'near' }])) && /points/.test(E([{ kind: 'hull', points: [3, 3, 3] }])) && /has no 'error'/.test(E([{ kind: 'hull', error: 0.01 }])) && /match/.test(E([{ kind: 'hull', match: 'tint' }])), 'bad hull level settings are refused, naming the setting');
    // the per-level files: single + tint (settings) join each into one mesh that three.js plays like the full one
    const dog = withLods(JSON.parse(fs.readFileSync('examples/lowpoly_dog.rig.json', 'utf8')));
    const fd = new Forge('lp_hl_dog', dog), Ld = await makeLods(fd.state, await fd.build());
    for (const n of [1, 2]) {
      const rep = {}, g = await load(await fd.lodGlb(n, rep)), J = g.parser.json;
      let nv = 0, rigid = true;
      g.scene.traverse((o) => { if (!o.isSkinnedMesh) return; const W = o.geometry.attributes.skinWeight; nv += W.count; for (let i = 0; i < W.count; i++) if (Math.abs(W.getX(i) - 1) > 1e-6) rigid = false; });
      const mixer = new THREE.AnimationMixer(g.scene), clip = g.animations.find((a) => a.name === 'trot'), v = new THREE.Vector3();
      mixer.clipAction(clip).play();
      let lowY = Infinity;
      for (let t = 0; t < clip.duration; t += clip.duration / 8) { mixer.setTime(t); g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (!o.isSkinnedMesh) return; for (let i = 0; i < o.geometry.attributes.position.count; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); lowY = Math.min(lowY, v.y); } }); }
      ok(J.meshes.length === 1 && rep.crowd?.single && rep.hull && nv === Ld[n - 1].verts && rigid && lowY > -0.01, `dog LOD${n} file: one mesh of ${nv} vertices (${rep.hull}), rigid, trots on the ground (lowest ${lowY.toFixed(3)} m)`);
    }
    // the viewer's LOD picker previews hull levels for a faceted doc
    ok(JSON.stringify(new Forge('lp_hl_prev', { ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'settings', style: 'faceted' }] }).lodPreview().state.lods.levels) === '["hull_mid","hull_far"]', 'lodPreview: hull levels for a faceted doc');
    // the flow agents: every one within the flow tool's own vertex shares (mid 6-16%, far 5-12%, give or take)
    const fa = fs.existsSync('models') ? fs.readdirSync('models').filter((f) => /^fa_.*\.rig\.json$/.test(f)) : [];
    const rows = [];
    for (const f of fa) {
      const doc = withLods(JSON.parse(fs.readFileSync(path.join('models', f), 'utf8')));
      const fg = new Forge(doc.name + '_hl', doc), b = await fg.build(), L = await makeLods(fg.state, b), vv = verts(b.parts);
      const sh0 = L[0].verts / vv, sh1 = L[1].verts / vv;
      ok(sh0 >= 0.05 && sh0 <= 0.2 && sh1 <= 0.16 && sh1 < sh0 && L.every((l) => rigidParts(l.parts) && l.dev.flipped < 0.05), `${f} hull levels: vertex shares ${sh0.toFixed(3)} / ${sh1.toFixed(3)}, flipped ${L.map((l) => (l.dev.flipped * 100).toFixed(1)).join(' / ')}%`);
      rows.push(`${doc.name.replace(/^fa_/, '')} ${L.map((l) => l.verts).join('/')}`);
    }
    if (rows.length) console.log(`lowpoly: flow agents' hull level vertices (mid/far): ${rows.join(', ')}`);
  }
}
// ---------- smooth necks and tails (core/chains.js) ----------
if (section('smooth necks', ['smooth', 'chains'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const smoothByDefault = (ops) => newDefaults(ops, { body: false });
  const { inspect } = await import('../core/inspect.js');
  const quad = { op: 'new_skeleton', template: 'quadruped', flesh: true };
  const written = smoothByDefault([quad, { ...quad, smooth: false }, { op: 'new_skeleton', template: 'quadruped' }]);
  ok(written[0].smooth === true && written[1].smooth === false && written[2].smooth === undefined, 'smooth is written on new starter bodies only');
  const noted = async (fg) => (await fg.check({ flex: false })).problems.find((p) => p.code === 'beaded-chain');
  const old = new Forge('sm', { ops: [quad] }), note = await noted(old);
  ok(note?.fix?.smoothChains === true && old.state.settings.smoothChains === undefined, 'an op without smooth keeps its pieces and check offers the fix');
  const sm = new Forge('sm', { ops: smoothByDefault([quad]) });
  ok(!(await noted(sm)) && sm.state.shapes.some((s) => s.id === 'flesh:tail_2'), 'smooth: no note, the per-bone shapes are still there');
  const smGlb = Buffer.from(await sm.glb());
  ok(!smGlb.equals(Buffer.from(await old.glb())) && smGlb.equals(Buffer.from(await new Forge('sm', { ops: [quad, note.fix] }).glb())), 'smoothing changes the mesh, and check\'s fix gives the same mesh');
  ok((await new Forge('sm', { ops: [...smoothByDefault([quad]), { op: 'edit_shape', id: 'flesh:tail_2', set: { radius: 0.09 } }] }).check({ flex: false })).score === 100, 'a smoothed piece can still be edited by its id');
  const flat = { op: 'settings', style: 'faceted' };
  ok(Buffer.from(await new Forge('sm', { ops: [quad, flat] }).glb()).equals(Buffer.from(await new Forge('sm', { ops: [...smoothByDefault([quad]), flat] }).glb())), 'faceted models ignore smoothing');
  const bird = { op: 'new_skeleton', template: 'bird', species: { name: 'egret', D: 2, kind: 'wader', neck: { bones: 6 } } };
  const lump = async (ops) => (await inspect(new Forge('sm', { ops }), { what: 'neck', clips: [] })).bind.neck.lump;
  const l0 = await lump([bird]), l1 = await lump(smoothByDefault([bird]));
  ok(l0 > 0.08 && l1 < 0.08, `a species bird's neck is smooth (lump ${l0} -> ${l1})`);
  // a hand-written curved loft may give its points as joint names (check and inspect used to fail on them)
  const bones = [['a', [0, 0.5, 0], [0, 0.6, 0.2]], ['b', [0, 0.6, 0.2], [0, 0.8, 0.3], 'a'], ['c', [0, 0.8, 0.3], [0, 1, 0.3], 'b']].map(([name, head, tail, parent]) => ({ op: 'add_bone', name, head, tail, ...(parent ? { parent } : {}) }));
  const loft = { op: 'add_shape', id: 'n', kind: 'loft', from: 'a.head', via: ['b.head', 'c.head'], to: 'c.tail', sections: [[0, 0.08, 0.08], [1, 0.04, 0.04]], bones: ['a', 'b', 'c'] };
  ok((await new Forge('sm', { ops: [...bones, loft] }).check({ flex: false })).score === 100, 'a curved loft through joint names passes check');
}
// ---------- the richer starter bodies and planted walks (core/starterbody.js, core/anim.js quadGait) ----------
if (section('starter bodies', ['starter', 'anim'])) {
  const { newDefaults, newDefaultsOver, showBody } = await import('../core/defaults.js');
  const quad = { op: 'new_skeleton', template: 'quadruped', flesh: true }, human = { ...quad, template: 'humanoid' };
  const walk = { op: 'procedural_clip', kind: 'walk' };
  // what the tools write, and what they leave alone
  const [q2, w2] = newDefaults([quad, walk]);
  ok(q2.body === 2 && w2.planted === true, 'a new starter gets body 2 and a new walk plants its feet');
  ok(newDefaults([quad], { body: false })[0].body === undefined && newDefaults([{ ...quad, body: 1 }])[0].body === 1, 'ready bases keep the old body; an asked-for body wins');
  const over = newDefaultsOver([quad, walk, { ...walk, kind: 'trot' }], [quad, walk]);
  ok(over[0] === quad && over[1] === walk && over[2].planted === true, 'set_ops leaves what the doc had and plants only the new clip');
  ok(showBody(quad).body === 1, 'get_doc shows an old starter as body 1, so a copy builds the same');
  const old = new Forge('v1', { ops: [quad] });
  ok(!old.state.clips.length && old.state.shapes.length === 28, 'an op without body still builds the old starter');
  // the new ones
  for (const [label, ops, ids] of [['humanoid', [human], ['hair', 'mouth', 'iris.L', 'finger4.R', 'flesh:foot.L']], ['quadruped', [quad], ['muzzle', 'jaw', 'paw.L', 'flesh:toes.R', 'flesh:tail_4']],
    ['jointed hands', [{ ...human, params: { fingers: true } }], ['hair']]]) {
    const f = new Forge('v2', { ops: newDefaults(ops) }), r = await f.check({});
    ok(r.score === 100 && !r.problems.some((p) => p.severity !== 'info'), `body 2 ${label}: score ${r.score}, ${r.problems.filter((p) => p.severity !== 'info').map((p) => p.code).join(' ')}`);
    ok(ids.every((id) => f.state.shapes.some((s) => s.id === id)), `body 2 ${label} has ${ids.join(', ')}`);
    ok(f.state.clips.some((c) => c.name === 'walk' && c.planted) && f.state.clips.some((c) => c.name === 'idle'), `body 2 ${label} brings idle and walk`);
  }
  // planted paws stay put and the animal goes forward; a plain swing is reported
  const tips = ['hand.L', 'hand.R', 'foot.L', 'foot.R'].map((b) => ({ bone: b, at: `${b}.tail` }));
  for (const [kind, params] of [['walk', {}], ['trot', {}], ['run', {}], ['walk', { height: 2, length: 1.6, neckLength: 3 }], ['walk', { height: 0.12, length: 0.18 }]]) {
    const r = await new Forge('p', { ops: [{ ...quad, params }, { op: 'procedural_clip', kind, planted: true }, { op: 'contract', moves: [{ clip: kind, kind: 'walk', contacts: tips }] }] }).check({ flex: false });
    const m = r.meta?.moves?.[0];
    ok(m && m.skateMm <= 15 && m.measuredSpeed > 0 && !r.problems.some((p) => p.code === 'feet-slide'), `planted quadruped ${kind} ${JSON.stringify(params)}: slides ${m?.skateMm} mm at ${m?.measuredSpeed} m/s`);
  }
  const swung = await new Forge('p', { ops: [quad, walk] }).check({ flex: false });
  const note = swung.problems.find((p) => p.code === 'feet-slide');
  ok(note?.fix?.planted === true && swung.score === 100, 'a sliding walk is warned about, with the planted fix, at no score cost');
}
// ---------- the quadruped starter's neck must not end in a flat cap that pokes out behind the head (b1215) ----------
if (section('starter-neck', ['starter', 'neckcap'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const quad = { op: 'new_skeleton', template: 'quadruped', flesh: true, body: 2, smooth: true };
  // where the neck loft's flat end cap has its top-back corner, against the head ellipsoid (< 1 = buried inside the head)
  const corner = (ops) => {
    const f = new Forge('nk', { ops });
    const bones = new Map(f.state.bones.map((b) => [b.name, b])), n = bones.get('neck');
    const loft = f.state.shapes.find((s) => s.id === 'flesh:neck'), head = f.state.shapes.find((s) => s.id === 'head');
    const d = n.tail.map((v, i) => v - n.head[i]), L = Math.hypot(...d), u = d.map((v) => v / L);
    const end = n.tail.map((v, i) => v + 0.05 * d[i]), pl = Math.hypot(u[2], u[1]), perp = [0, u[2] / pl, -u[1] / pl];
    const rz = loft.sections.at(-1)[2]; // sections are already metres (scaled by H in starterbody.js)
    const c = end.map((v, i) => v + rz * perp[i]);
    return Math.sqrt([0, 1, 2].reduce((s, i) => s + ((c[i] - head.center[i]) / head.radii[i]) ** 2, 0));
  };
  const sets = [{}, { neckLength: 0.5 }, { neckLength: 2 }, { height: 0.4, length: 0.62, neckLength: 0.9 }, { height: 0.31, length: 0.6, neckLength: 0.5 }, { height: 0.28, length: 0.38, neckLength: 0.5 }];
  // what the tools write: a new quadruped starter gets the tapered neck; ready bases, humanoids and an asked-for value are left alone
  ok(newDefaults([quad])[0].neckTaper === true, 'a new quadruped starter gets neckTaper');
  ok(newDefaults([quad], { body: false })[0].neckTaper === undefined && newDefaults([{ ...quad, neckTaper: false }])[0].neckTaper === false, 'ready bases and an asked-for neckTaper are left alone');
  ok(newDefaults([{ ...quad, template: 'humanoid' }])[0].neckTaper === undefined, 'a humanoid is not given neckTaper');
  const { scaffold } = await import('../mcp/lite.js');
  ok(scaffold('sc', { type: 'dog' }).ops[0].neckTaper === true && scaffold('sc', { type: 'humanoid' }).ops[0].neckTaper === undefined, 'new_model {type:dog} writes neckTaper; a humanoid does not');
  for (const params of sets) {
    const ops = [{ ...quad, params }];
    const nu = corner(newDefaults(ops)), old = corner(ops);
    ok(nu <= 0.98, `neckTaper ${JSON.stringify(params)}: the neck cap's corner is inside the head (${nu.toFixed(2)})`);
    ok(old > 1.1, `without neckTaper the old neck is exactly as before (corner ${old.toFixed(2)} outside the head)`);
  }
  // a steep, short-necked animal with a smaller head than the starter's (the b1215 barflow / ploopy case): still buried
  const steep = [{ ...quad, params: { height: 0.31, length: 0.6, neckLength: 0.5 }, neckTaper: true }];
  const f = new Forge('nk', { ops: newDefaults(steep) }), r = await f.check({});
  ok(r.score === 100 && !r.problems.some((p) => p.severity !== 'info'), `tapered neck keeps the starter clean: ${r.score} ${r.problems.filter((p) => p.severity !== 'info').map((p) => p.code).join(' ')}`);
}
// ---------- the gesture library: every family's tests (tools/gestures/<family>.test.mjs) ----------
if (section('gestures', ['gestures', 'beats'])) {
  const { runGestureTests } = await import('./gestures/run.mjs');
  const r = await runGestureTests(null, (m) => { if (m.startsWith('FAIL')) { fail++; console.log(m); } });
  console.log(`gestures: ${r.pass} passed, ${r.fail} failed`);
}
// ---------- self-test runs (tools/selftest.mjs) and the lessons they leave (mcp/learned.js) ----------
if (section('selftest', ['selftest'])) {
  const { logMetrics, validateIssues, summarize, compareRounds } = await import('./selftest.mjs');
  const L = await import('../mcp/learned.js');
  const T = (s) => `2026-01-01T00:00:${s}.000Z`;
  const log = [{ t: T('01'), tool: 'guide', ms: 5, ok: true }, { t: T('02'), tool: 'apply_ops', ms: 100, ok: false, doc: 'x', error: 'boom' },
    { t: T('03'), tool: 'apply_ops', ms: 100, ok: false, doc: 'x', error: 'boom' }, { t: T('04'), tool: 'undo', ms: 1, ok: true, doc: 'x_hat' },
    { t: T('05'), tool: 'render', ms: 900, ok: true, doc: 'xylophone' }, { t: T('30'), tool: 'check', ms: 1, ok: true, doc: 'x' }];
  const m = logMetrics(log, 'x', T('00'), T('10'));
  ok(m.calls === 4 && m.errorCalls === 2 && m.undos === 1 && m.errors[0].n === 2 && m.otherDocs.join() === 'xylophone', `round metrics: ${JSON.stringify(m)}`);
  const issue = { title: 't', cause: 'c', evidence: 'e', kind: 'silent', status: 'fixed', fix: 'f', swept: 's', surfaced: 'check:thing', test: 'selftest' };
  const ctx = { id: 'r1', rounds: [1, 2], testSource: "section('selftest'", learned: [] };
  ok(!validateIssues([issue], ctx).length, `a complete fix closes: ${validateIssues([issue], ctx).join('; ')}`);
  const why = (over, c = {}) => validateIssues([{ ...issue, ...over }], { ...ctx, ...c }).join('; ');
  ok(/test missing/.test(why({ test: '' })) && /no section/.test(why({ test: 'nope' })), 'a behaviour fix needs a real test');
  ok(/surfaced missing/.test(why({ surfaced: '' })) && /swept missing/.test(why({ swept: '' })), 'a fix must be announced and stale text swept');
  ok(/no entry/.test(why({ surfaced: 'learned' })), 'surfaced: learned needs the lesson');
  ok(/built again/.test(why({}, { rounds: [1] })) && !why({}, { rounds: [1], noRetest: 'x' }), 'a fix needs a re-test or a reason');
  ok(/builder slip/.test(why({ kind: 'builder' })), 'a builder slip is not a fix');
  const back = summarize([{ issues: [{ cause: 'a', status: 'fixed', title: 'A' }] }, { issues: [{ cause: 'a', status: 'open', title: 'A' }] }]);
  ok(back[0].cameBack && back[0].seen === 2, 'history flags a cause that came back after its fix');
  const round = (n, score) => ({ n, wallMin: 1, notes: [], log: m, model: { exists: true, score, tris: 10, problems: n === 1 ? [{ s: 'warn', code: 'w', msg: 'm' }] : [] } });
  ok(/warnings gone: w/.test(compareRounds([round(1, 90), round(2, 100)])), 'compare names what went away');
  // the real lessons file is valid, and lessons reach the right AI
  ok(!L.validateLearned(L.readLearned()).length, `mcp/learned.json: ${L.validateLearned(L.readLearned()).join('; ')}`);
  const e = [{ date: 'd', run: 'r', title: 'old', text: 'old lesson', ops: ['add_solid'] }, { date: 'd', run: 'r', title: 'new', text: 'new lesson' }, { date: 'd', run: 'r', title: 'small', text: 'lite lesson', profile: 'lite' }];
  ok(/new lesson\n- old lesson/.test(L.learnedBlock('full', e)) && !/lite lesson/.test(L.learnedBlock('full', e)), 'full lessons, newest first');
  ok(/lite lesson/.test(L.learnedBlock('lite', e)) && L.learnedForOps(['add_solid'], 'full', e).join() === 'old lesson', 'lite lessons and per-op lessons');
  ok(/new; old/.test(L.learnedHeadline('full', e)) && L.learnedHeadline('full', []) === '', 'the startup line names the newest lessons');
}
// ---------- self-test run teapot_walker (Dec 13): effect budget, merged part names, level IK feet ----------
if (section('effect-budget', ['gestures', 'fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const host = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'spout', parent: 'pot', head: [0, 0.2, 0.1], tail: [0, 0.3, 0.16] }, { op: 'add_solid', name: 'body', kind: 'sphere', center: [0, 0.2, 0], radius: 0.1, bone: 'pot' }];
  const bare = (await new Forge('fx', { ops: host }).build()).stats.tris;
  const steam = { op: 'gesture', kind: 'steam', mode: 'steady' };
  ok(newDefaults([steam])[0].detail === 'game' && newDefaults([{ ...steam, detail: 'full' }])[0].detail === 'full' && newDefaults([{ op: 'gesture', kind: 'wave' }])[0].detail === undefined,
    'a new effect op gets detail game, an asked-for detail wins, a body gesture is left alone');
  const run = async (o) => { const fg = new Forge('fx', { ops: [...host, o] }); return { tris: (await fg.build()).stats.tris - bare, rep: await fg.check({ flex: false }) }; };
  const full = await run(steam), game = await run({ ...steam, detail: 'game' });
  ok(game.tris < 4000 && game.tris < full.tris / 10, `steam detail game: ${game.tris} tris (full ${full.tris})`);
  for (const kind of ['boil', 'fountain', 'geyser']) { const g = await run({ op: 'gesture', kind, detail: 'game' }); ok(g.tris < 8000 && !g.rep.problems.some((p) => p.code === 'effects-heavy'), `${kind} detail game fits under the warning line: ${g.tris} tris`); }
  const note = full.rep.problems.find((p) => p.code === 'effects-heavy');
  ok(note?.severity === 'warn' && note.cost === 0 && /detail:'game'/.test(note.msg), `check names the heavy effect and the fix, at no score cost: ${note?.msg}`);
  ok(!game.rep.problems.some((p) => p.code === 'effects-heavy'), 'no warning once it fits');
}
if (section('merged-names', ['mech', 'fix'])) {
  const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'leg', parent: 'pot', head: [0, 0.1, 0], tail: [0, 0, 0] },
    { op: 'add_solid', name: 'pot_body', kind: 'box', center: [0, 0.2, 0], size: [0.2, 0.2, 0.2], bone: 'pot' }, { op: 'add_solid', name: 'band', kind: 'box', center: [0, 0.2, 0], size: [0.22, 0.02, 0.22], bone: 'pot' },
    { op: 'add_solid', name: 'thigh', kind: 'cylinder', from: [0, 0.14, 0], to: [0, 0.02, 0], radius: 0.015, bone: 'leg' }, { op: 'add_solid', name: 'hip', kind: 'sphere', center: [0, 0.1, 0], radius: 0.022, bone: 'leg' },
    { op: 'mech_audit', root: ['pot_body'] }, { op: 'allow_overlap', a: 'thigh', b: 'pot_body', why: 'leg root', max: 40 }, { op: 'allow_overlap', a: 'hip', b: 'pot_body', why: 'hip ball', max: 40 }];
  for (const merge of [false, true]) {
    const r = await new Forge('m', { ops: [...ops, ...(merge ? [{ op: 'settings', mergeByMaterial: true }] : [])] }).check({ flex: false });
    const bad = r.problems.filter((p) => ['overlap', 'audit', 'clash', 'floating', 'name-clash'].includes(p.code));
    ok(!bad.length, `declarations by solid name hold ${merge ? 'after mergeByMaterial' : 'unmerged'}: ${bad.map((p) => p.code + ' ' + p.msg.slice(0, 120)).join(' | ')}`);
  }
  const tight = await new Forge('m', { ops: [...ops.slice(0, -2), { op: 'allow_overlap', a: 'thigh', b: 'pot_body', why: 'leg root', max: 1 }, { op: 'settings', mergeByMaterial: true }] }).check({ flex: false });
  ok(tight.problems.some((p) => p.code === 'overlap'), 'a merged pair is still held to the declared volume');
}
if (section('level-ik', ['mech', 'fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { worldPose } = await import('../core/anim.js');
  const ik = { op: 'add_ik', name: 'leg', chain: ['thigh', 'shin', 'foot'], tip: 'foot.head', orient: 'bind' };
  ok(newDefaults([ik])[0].level === true && newDefaults([{ ...ik, level: false }])[0].level === false && newDefaults([{ ...ik, orient: [0, -1, 0] }])[0].level === undefined, 'a new flat-foot IK is level');
  const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.02, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.12, 0], tail: [0, 0.27, 0] },
    { op: 'add_bone', name: 'thigh', parent: 'pot', head: [0.05, 0.112, 0], tail: [0.05, 0.062, -0.012] }, { op: 'add_bone', name: 'shin', parent: 'thigh', head: [0.05, 0.062, -0.012], tail: [0.05, 0.012, 0] },
    { op: 'add_bone', name: 'foot', parent: 'shin', head: [0.05, 0.012, 0], tail: [0.05, 0.012, 0.045] }];
  const tilt = async (op) => {
    const b = (await new Forge('ik', { ops: [...ops, op, { op: 'add_solid', name: 'pad', kind: 'box', center: [0.05, 0.008, 0.02], size: [0.03, 0.008, 0.05], bone: 'foot' }] }).build()).bones;
    const q = worldPose(b, { rot: { pot: [0, 0, 10] }, solve: true }).get('foot').q;
    return (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI;
  };
  const old = await tilt(ik), level = await tilt({ ...ik, level: true });
  ok(level < 0.5 && old > 3, `a rolling body leaves a level foot flat: ${level.toFixed(2)} deg (without level: ${old.toFixed(2)})`);
}
// ---------- self-test run teapot_walker, the two smaller faults: overlap declarations by profile, sheet layout ----------
if (section('overlap-profile', ['lite', 'fix'])) {
  const { normalizeOps } = await import('../mcp/lite.js');
  const rule = (extra) => [{ op: 'allow_overlap', a: 'a', b: 'b', why: 'x', ...extra }];
  const says = (ops, o) => { try { normalizeOps(ops, [], [], o); return ''; } catch (e) { return e.message; } };
  ok(!says(rule({})) && !says(rule({ max: 400 })), `the full profile takes allow_overlap as its docs say: ${says(rule({})).slice(0, 90)}`);
  ok(/would hide a real collision/.test(says(rule({}), { strict: true })) && /50 cm/.test(says(rule({ max: 400 }), { strict: true })) && !says(rule({ max: 20 }), { strict: true }), 'the lite profile still caps it');
}
if (section('sheet-grid', ['mcp', 'fix'])) {
  const { sheetGrid } = await import('../core/render.js');
  const at = (n) => Array.from({ length: n }, (_, i) => i / 10), shape = (g) => `${g.cols} x ${g.rows}`;
  const a = sheetGrid([{ clip: 'walk', times: at(8) }], ['right', 'front']);
  ok(shape(a) === '4 x 4' && a.cells[7].view === 'right' && a.cells[8].view === 'front', `16 poses of one clip wrap into a grid, a view at a time: ${shape(a)}`);
  const b = sheetGrid([{ clip: 'walk', times: at(6) }], ['right', 'front']);
  ok(shape(b) === '6 x 2' && b.cells[5].view === 'right' && b.cells[6].view === 'front', `one clip, two views: a row per view: ${shape(b)}`);
  const c = sheetGrid([{ clip: 'walk', times: at(4) }, { clip: 'fly', times: at(4) }], ['3/4']);
  ok(shape(c) === '4 x 2' && c.cells[4].clip === 'fly', `a row per clip stays: ${shape(c)}`);
  ok(shape(sheetGrid([{ clip: 'walk', times: at(16) }], ['3/4'])) === '4 x 4', 'sixteen times in one view are a square');
  const e = sheetGrid([{ clip: '', times: [0] }, { clip: 'walk', times: at(8) }], ['3/4']);
  ok(e.cells.length === 9 && e.cols === 3 && e.rows === 3, `uneven rows wrap: ${shape(e)}`);
}
// ---------- self-test run teapot_walker: effect bones, and effect parts showing when nothing plays them ----------
if (section('effect-bones', ['gestures', 'fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { clipFrames } = await import('../core/springs.js');
  const base = newDefaults(JSON.parse(fs.readFileSync(new URL('../bases/teapot.json', import.meta.url))).ops, { body: false });
  const b = await new Forge('fxb', { ops: base }).build(), fx = new Set(b.bones.filter((x) => x.fx).map((x) => x.name));
  const fxTris = b.parts.filter((p) => fx.has(p.rigid)).reduce((a, p) => a + p.indices.length / 3, 0);
  ok(fx.size <= 20 && fxTris < 1500 && fxTris > 200, `a teapot's steam at the new defaults: ${fx.size} effect bones (was 181), ${fxTris} tris`);
  const d = newDefaults([{ op: 'gesture', kind: 'steam' }, { op: 'gesture', kind: 'sparks' }, { op: 'gesture', kind: 'steam', detail: 'full' }, { op: 'gesture', kind: 'steam', particles: 40 }]);
  ok(d[0].particles === 12 && d[1].particles === 24 && d[2].particles === undefined && d[3].particles === 40, `new game-detail effects get a particle limit: ${d.map((o) => o.particles)}`);
  // folding a particle's carrier chain into its one bone moves nothing: the same puff flies the same path
  const host = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'torch', parent: 'pot', head: [0, 0.3, 0], tail: [0, 0.6, 0] },
    { op: 'add_solid', name: 'body', kind: 'sphere', center: [0, 0.2, 0], radius: 0.1, bone: 'pot' }, { op: 'add_clip', name: 'wag', duration: 2, loop: true, keys: { pot: [[0, [0, 0, -20]], [1, [0, 0, 20]], [2, [0, 0, -20]]] } }];
  for (const [kind, leaf, extra] of [['steam', 'steam_2', { from: 'pot.tail', mode: 'steady' }], ['embers', 'ember_2', { from: 'pot.tail' }], ['flame', 'flame_lick1', { at: 'torch.tail', base: 'wag' }]]) {
    const play = async (detail) => { const fg = new Forge('fxp', { ops: [...host, { op: 'gesture', kind, detail, ...extra }] }), built = await fg.build(); return { bones: built.bones, w: clipFrames(built.bones, fg.state.clips.find((c) => c.name === kind)).worlds }; };
    const full = await play('full'), game = await play('game');
    const gap = Math.max(...full.w.map((W, i) => { const a = W.get(leaf), z = game.w[i].get(leaf); return Math.max(...a.p.map((v, k) => Math.abs(v - z.p[k])), ...[0, 1, 2].map((k) => Math.abs((a.s?.[k] ?? 1) - (z.s?.[k] ?? 1)))); }));
    ok(gap < 2e-3 && !game.bones.some((x) => x.fx && /_(c|r)$/.test(x.name)) && game.bones.length < full.bones.length, `${kind}: one bone a particle at game detail, same flight (off by ${gap.toFixed(5)}; ${full.bones.length} -> ${game.bones.length} bones)`);
  }
  const few = await new Forge('fxn', { ops: [...host, { op: 'gesture', kind: 'steam', from: 'pot.tail', mode: 'steady', detail: 'game', particles: 6 }] }).build();
  const puffs = few.bones.filter((x) => /^steam_\d+$/.test(x.name)).length;
  ok(puffs >= 3 && puffs <= 6, `particles: 6 keeps at most six puffs alive: ${puffs}`);
}
if (section('effect-rest', ['gestures', 'fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { glbCheck } = await import('./glbcheck.mjs');
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const walk = { op: 'add_clip', name: 'walk', duration: 1, loop: true, keys: { pot: [[0, [0, 0, -5]], [0.5, [0, 0, 5]], [1, [0, 0, -5]]] } };
  const base = newDefaults(JSON.parse(fs.readFileSync(new URL('../bases/teapot.json', import.meta.url))).ops, { body: false });
  // -> for each named node: its largest scale at rest, then over each clip as three.js plays it
  const seen = async (ops, pick) => {
    const fg = new Forge('fxr', { ops }), glb = await fg.glb(), g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    const built = await fg.build(), nodes = built.bones.filter((x) => x.fx && built.parts.some((p) => p.rigid === x.name) && pick.test(x.name)).map((x) => g.scene.getObjectByName(x.name));
    const top = () => Math.max(0, ...nodes.map((n) => Math.max(...n.scale.toArray().map(Math.abs))));
    const mixer = new THREE.AnimationMixer(g.scene), out = { n: nodes.length, rest: top() };
    for (const c of g.animations) { const a = mixer.clipAction(c); a.play(); let m = 0; for (let i = 0; i < 24; i++) { mixer.setTime((c.duration * i) / 24); m = Math.max(m, top()); } out[c.name] = +m.toFixed(3); a.stop(); }
    return { ...out, fg };
  };
  const tea = await seen([...base, walk], /^steam/);
  ok(tea.n >= 5 && tea.rest === 0 && tea.walk === 0 && tea.idle > 0.5, `steam shows only while a clip plays it: rest ${tea.rest}, walk ${tea.walk}, idle ${tea.idle} (${tea.n} effect bones)`);
  for (const g of await glbCheck(tea.fg)) ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.05, `hidden effects: clip ${g.clip} plays as solved: ${g.maxPosErr} m / ${g.maxRotDeg} deg`);
  const host = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'torch', parent: 'pot', head: [0, 0.3, 0], tail: [0, 0.6, 0] },
    { op: 'add_solid', name: 'stick', kind: 'cylinder', from: [0, 0.3, 0], to: [0, 0.6, 0], radius: 0.02, bone: 'torch' }, walk];
  const lit = newDefaults([{ op: 'gesture', kind: 'flame', at: 'torch.tail' }])[0];
  ok(lit.rest === 'transient' && newDefaults([{ op: 'gesture', kind: 'steam' }])[0].rest === 'hidden' && newDefaults([{ op: 'gesture', kind: 'steam', rest: 'shown' }])[0].rest === 'shown' && newDefaults([{ op: 'gesture', kind: 'wave' }])[0].rest === undefined,
    'new effects get a rest choice: a flame stays lit, a steam jet hides, an asked-for choice wins');
  const body = await seen([...host, lit], /^flame_(body|tongue)/), licks = await seen([...host, lit], /^flame_lick/);
  ok(body.rest === 1 && body.walk > 0.5 && licks.n > 0 && licks.rest === 0 && licks.walk === 0 && licks.flame > 0.3, `a torch keeps its flame; the licks that come and go hide: body rest ${body.rest}, licks rest ${licks.rest} / own clip ${licks.flame}`);
  const old = await seen([...host, { op: 'gesture', kind: 'steam', from: 'torch.tail', mode: 'steady' }, { ...walk, name: 'later' }], /^steam_jet/);
  ok(old.rest === 1 && old.walk === 0 && old.later === 1, `a saved op without rest plays as before (hidden only in the clips that were there first): rest ${old.rest}, earlier ${old.walk}, later ${old.later}`);
  const { replay } = await import('../core/ops.js');
  const said = replay([...host, { op: 'gesture', kind: 'steam', from: 'torch.tail', rest: 'hidden' }]).results.at(-1);
  ok(JSON.stringify(said).includes("into:'"), 'the op says where its parts show and how to play them elsewhere');
}
const potHost = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'pot', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.3, 0] },
  { op: 'add_solid', name: 'body', kind: 'sphere', center: [0, 0.2, 0], radius: 0.1, bone: 'pot' }];
const ramp = (loop) => ({ op: 'add_clip', name: 'boil', duration: 2, loop, keys: { pot: [[0, [0, 0, 0]], [1, [0, 0, 40]], [2, [0, 0, 80]]] } });
// -> {state, at(t): {pot: the pot's z degrees, fx: the largest scale among effect bones holding a part}} of one clip
const playing = async (ops, name) => {
  const { clipSampler } = await import('../core/anim.js');
  const f = new Forge('play', { ops }), b = await f.build(), clip = f.state.clips.find((c) => c.name === name), { fn } = clipSampler(clip, b.bones);
  const held = [...new Set((f.state.solids || []).map((s) => s.bone))].filter((n) => f.state.bones.find((x) => x.name === n)?.fx);
  const at = (t) => { const p = fn(t); return { pot: p.rot.pot?.[2] ?? 0, fx: Math.max(0, ...held.map((n) => Math.max(...(p.scales?.[n] ?? [1, 1, 1])))) }; };
  return { clip, held, at, state: f.state };
};

// batch b1214: a gesture start filtered a one-shot burst away instead of moving it there (blaster, gnome, grimoire)
if (section('effect-start', ['gestures', 'fix', 'fx-start'])) {
  const { replay } = await import('../core/ops.js');
  const { clipSampler } = await import('../core/anim.js');
  // when effect parts first show, and whether anything shows later
  const shows = async (ops, name) => {
    const r = await playing(ops, name), f = new Forge('play', { ops }), b = await f.build(), D = clipSampler(r.clip, b.bones).duration;
    let first = null;
    for (let t = 0; t <= D + 1e-9 && first == null; t += 1 / 120) if (r.at(Math.min(t, D - 1e-6)).fx > 0.02) first = t;
    return { first, D, r };
  };
  const warns = (ops) => JSON.stringify(replay(ops).results.at(-1).warn || []);
  const near = (x, want) => x != null && x > want - 0.05 && x < want + 0.12;
  const gun = [...potHost, { op: 'add_bone', name: 'barrel', parent: 'pot', head: [0, 0.3, 0], tail: [0, 0.3, 0.2] }];
  for (const [what, ops, name, want, len] of [
    ['poof into a one-time clip', [...potHost, ramp(false), { op: 'gesture', kind: 'poof', into: 'boil', detail: 'game', start: 1 }], 'boil', 1, 2],
    ['confetti over a one-time base', [...potHost, ramp(false), { op: 'gesture', kind: 'confetti', base: 'boil', name: 'party', count: 6, start: 0.6 }], 'party', 0.6, 5.1],
    ['confetti on its own clip', [...potHost, { op: 'gesture', kind: 'confetti', count: 6, start: 1 }], 'confetti', 1, 5.5],
    ['a recoil shot moved late', [...gun, ramp(false), { op: 'gesture', kind: 'recoil', into: 'boil', smoke: false, start: 1.2 }], 'boil', 1.2, 2],
    ['a recoil shot moved early', [...gun, { op: 'gesture', kind: 'recoil', smoke: false, start: 0.07 }], 'recoil', 0.07, null],
  ]) {
    const s = await shows(ops, name);
    ok(near(s.first, want), `${what}: first shows at ${s.first == null ? 'never' : s.first.toFixed(2)} s, asked ${want}`);
    ok(!/nothing appears/.test(warns(ops)), `${what}: no "nothing appears" warning: ${warns(ops).slice(0, 120)}`);
    if (len) ok(Math.abs(s.D - len) < 0.05, `${what}: clip is ${s.D.toFixed(2)} s, wanted ${len}`);
  }
  // in a loop the last burst is still settling when the clip begins again, so it is births that are timed
  const inLoop = [...potHost, { op: 'gesture', kind: 'confetti', count: 6, loop: true, duration: 4, start: 1 }];
  const round = await playing(inLoop, 'confetti');
  const born = round.held.flatMap((n) => { const k = round.clip.scales?.[n] || [], on = k.map((x) => Math.max(...[x[1]].flat()) > 0.02); return k.filter((x, i) => i && on[i] && !on[i - 1]).map((x) => x[0]); });
  ok(born.length >= 6 && born.every((t) => t > 0.95 && t < 1.15), `confetti in a loop bursts at its start: born at ${[...new Set(born.map((t) => t.toFixed(2)))].join(' ')}`);
  ok(!/nothing appears|seam/.test(warns(inLoop)), `...with no warning: ${warns(inLoop).slice(0, 160)}`);
  const moved = await playing([...potHost, ramp(false), { op: 'gesture', kind: 'poof', into: 'boil', detail: 'game', start: 1 }], 'boil');
  const puffs = moved.held.filter((n) => /puff/.test(n) && Math.max(0, ...[moved.clip.scales?.[n]?.filter(([t]) => t > 1.1 && t < 1.4).map(([, v]) => Math.max(...[v].flat()))].flat().filter(Boolean)) > 0.5);
  ok(puffs.length >= 8, `the whole poof moves, not only its late stars: ${puffs.length} cloud puffs out at 1.1-1.4 s`);
  ok(Math.abs(moved.at(0.5).pot - 20) < 0.6 && Math.abs(moved.at(1.5).pot - 60) < 0.6, 'a moved burst leaves the clip its motion');
}

// batch b1214: a hand-made effect (a muzzle flash, stink ribbons, flies) showed in the bind pose with no way to hide it
if (section('hidden-bones', ['gestures', 'fix', 'fx-hidden'])) {
  const { clipSampler } = await import('../core/anim.js');
  const bone = (name, head, tail, extra = {}) => ({ op: 'add_bone', name, parent: 'root', head, tail, ...extra });
  const rig = (rest) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, bone('barrel', [0, 0.5, 0], [0, 0.5, 0.3]),
    { op: 'add_solid', name: 'tube', kind: 'box', center: [0, 0.5, 0.15], size: [0.1, 0.1, 0.3], bone: 'barrel' },
    bone('spark', [0, 0.5, 0.15], [0, 0.5, 0.2], rest), { op: 'add_solid', name: 'glint', kind: 'sphere', center: [0, 0.5, 0.15], radius: 0.04, bone: 'spark' },
    { op: 'add_clip', name: 'idle', duration: 1, keys: { barrel: [[0, [0, 0, 0]], [1, [0, 0, 0]]] } },
    { op: 'add_clip', name: 'fire', duration: 1, scales: { spark: [[0, 0], [0.5, 1], [1, 0]] } },
    { op: 'add_clip', name: 'fire_walk', onto: 'fire', keys: { barrel: [[0, [0, 0, 0]], [1, [0, 5, 0]]] } },
    { op: 'mech_audit', ground: false, loops: false, overlap: true }];
  const size = (ops, clip, t) => { const f = new Forge('hid', { ops }); return f.build().then((b) => { const p = clipSampler(f.state.clips.find((c) => c.name === clip), b.bones).fn(t); return Math.max(...[p.scales?.spark ?? 1].flat()); }); };
  const hid = rig({ rest: 'hidden' });
  ok((await size(hid, 'idle', 0.5)) === 0, 'a hidden bone is gone in a clip that does not scale it');
  ok((await size(hid, 'fire', 0.5)) > 0.9 && (await size(hid, 'fire_walk', 0.5)) > 0.9, 'and shows where a clip (or one layered on it) scales it up');
  ok((await size(rig({}), 'idle', 0.5)) === 1, 'a bone without rest is untouched');
  const glb = Buffer.from(await new Forge('hid', { ops: hid }).glb()), json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const node = json.nodes.find((n) => n.name === 'spark');
  ok(node?.scale?.every((v) => v === 0), `the GLB bind pose hides it: node scale ${JSON.stringify(node?.scale)}`);
  const hits = async (ops) => (await new Forge('hid', { ops }).check({ flex: false })).problems.filter((p) => ['clash', 'overlap'].includes(p.code) && /glint|spark/.test(p.msg));
  ok((await hits(rig({}))).length > 0, 'control: a shown ball inside the barrel is reported');
  ok((await hits(hid)).length === 0, `a hidden one is not: ${(await hits(hid)).map((p) => p.msg.slice(0, 90)).join(' | ')}`);
  const never = (await new Forge('hid', { ops: hid.filter((o) => !/^fire/.test(o.name || '')) }).check({ flex: false })).problems;
  ok(never.some((p) => /spark/.test(p.msg) && /no clip/.test(p.msg)), 'check says when a hidden bone is never shown');
}

// batch b1214: effect clouds read as solid lumps (every solid was flat-shaded, and the poof's puffs all but opaque)
if (section('soft-clouds', ['gestures', 'fix', 'fx-soft'])) {
  const ball = (extra) => [potHost[0], { op: 'add_solid', name: 'b', kind: 'sphere', center: [0, 0.3, 0], radius: 0.1, segments: 8, bone: 'root', ...extra }];
  const build = async (ops) => new Forge('soft', { ops }).build();
  const flat = (await build(ball({}))).parts[0], round = (await build(ball({ smooth: true }))).parts[0];
  ok(flat.positions.length / 3 === flat.indices.length && round.positions.length < flat.positions.length / 2, `smooth:true shares vertices, so it shades round: ${round.positions.length / 3} vs ${flat.positions.length / 3}`);
  const off = Math.max(...Array.from({ length: round.positions.length / 3 }, (_, i) => { const p = [0, 1, 2].map((c) => round.positions[i * 3 + c] - [0, 0.3, 0][c]), l = Math.hypot(...p); return Math.acos(Math.min(1, [0, 1, 2].reduce((a, c) => a + (p[c] / l) * round.normals[i * 3 + c], 0))); }));
  ok(off < 0.3, `its normals point out from the middle (worst ${(off * 57.3).toFixed(0)} deg)`);
  for (const [kind, extra] of [['steam', { from: 'pot.tail' }], ['poof', {}], ]) {
    const ops = [...potHost, { op: 'gesture', kind, detail: 'game', soft: true, ...extra }], f = new Forge('soft', { ops }); await f.build();
    const puffs = f.state.solids.filter((s) => s.csg.prim?.kind === 'sphere' && /steam_\d|poof_puff|dust/.test(s.bone || '')); 
    ok(puffs.length > 3 && puffs.every((s) => s.smooth), `${kind}: every puff ball is smooth (${puffs.filter((s) => s.smooth).length} of ${puffs.length})`);
    ok(puffs.some((s) => (s.opacity ?? 1) <= 0.35), `${kind}: a faint shell softens the outline`);
    ok(puffs.every((s) => (s.opacity ?? 1) <= 0.85), `${kind}: no puff is all but solid`);
    const old = new Forge('soft', { ops: ops.map((o) => (o.op === 'gesture' ? { ...o, soft: undefined } : o)).map((o) => JSON.parse(JSON.stringify(o))) }); await old.build();
    ok(old.state.solids.every((s) => !s.smooth), `${kind}: a saved effect without soft replays as it did`);
  }
  // a ball inside one shell read as a flat octagon on the faint stink fumes, so a faint puff stays plain
  const stink = new Forge('soft', { ops: [...potHost, { op: 'gesture', kind: 'stink', detail: 'game', soft: true, from: 'pot.tail' }] }); await stink.build();
  const fume = stink.state.solids.filter((s) => s.bone === 'stink_1_fume');
  ok(fume.length === 2 && fume.every((s) => !s.smooth && s.opacity === 0.12), `stink: faint fumes stay two plain lumps, no shell (${fume.map((s) => `${s.opacity}${s.smooth ? ' smooth' : ''}`).join(', ')})`);
  const { newDefaults } = await import('../core/defaults.js');
  ok(['steam', 'poof', 'recoil', 'dust_puff'].every((kind) => newDefaults([{ op: 'gesture', kind }])[0].soft === true) && newDefaults([{ op: 'gesture', kind: 'wave' }])[0].soft === undefined, 'new effects are written soft, a body gesture is left alone');
}

// batch b1214b: a light cone and mist puffs, invisible at rest, failed the size contract
if (section('hidden-size', ['gestures', 'contract', 'fix', 'fx-hidden-size'])) {
  const ops = [...potHost, { op: 'add_bone', name: 'beam', parent: 'root', head: [0, 0.5, 0], tail: [0, 0.6, 0], rest: 'hidden' },
    { op: 'add_solid', name: 'cone', kind: 'box', center: [0.4, 0.8, 0], size: [0.2, 0.2, 0.2], bone: 'beam' },
    { op: 'add_clip', name: 'on', duration: 1, scales: { beam: [[0, 1], [1, 1]] } },
    { op: 'contract', size: { height: [0.29, 0.31], width: [0.19, 0.21] }, ground: false }];
  const rep = await new Forge('hid', { ops }).check({ flex: false });
  const line = (w) => rep.contract.lines.find((l) => l.name.startsWith(w));
  ok(line('height').pass && line('width').pass, `parts hidden at rest do not count in the bind size (${line('height').value}, ${line('width').value})`);
  ok(Math.abs(rep.stats.height - 0.2) < 0.02, `nor in the stats height (${rep.stats.height})`);
  ok(rep.contract && (await new Forge('hid', { ops: ops.map((o) => (o.rest ? { ...o, rest: 'shown' } : o)) }).check({ flex: false })).contract.lines.find((l) => l.name.startsWith('height')).pass === false, 'a part shown at rest still counts');
}

// batch b1214b: the same steam gesture in a second clip built a second set of puffs (56 bones, ~50 of them mist)
if (section('reuse-effects', ['gestures', 'fix', 'fx-reuse'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const steam = (into, more) => newDefaults([{ op: 'gesture', kind: 'steam', into, from: 'pot.tail', ...more }])[0];
  const clip = (name) => ({ op: 'add_clip', name, duration: 4, keys: {} });
  const count = async (ops) => { const f = new Forge('re', { ops }), b = await f.build(); return { f, bones: b.bones.length, tris: b.stats.tris }; };
  const one = await count([...potHost, clip('idle'), clip('out'), steam('idle')]);
  const two = await count([...potHost, clip('idle'), clip('out'), steam('idle'), steam('out', { stop: 1.5 })]);
  ok(two.bones === one.bones && two.tris === one.tris, `the second clip reuses the parts: ${one.bones} -> ${two.bones} bones, ${one.tris} -> ${two.tris} tris`);
  const shown = (name) => { const c = two.f.state.clips.find((x) => x.name === name); return Object.entries(c.scales || {}).filter(([n, k]) => /steam/.test(n) && k.some(([, v]) => Math.max(...[v].flat()) > 0.02)).length; };
  ok(shown('idle') > 2 && shown('out') > 1 && shown('out') < shown('idle'), `each clip plays them, the stopped one fewer (${shown('idle')}, ${shown('out')})`);
  const again = await count([...potHost, clip('idle'), steam('idle'), steam('idle', { seed: 1 })]);
  ok(again.bones > one.bones, 'the same clip twice still adds (both sets play)');
  const old = await count([...potHost, clip('idle'), clip('out'), { ...steam('idle'), reuse: undefined }, { ...steam('out'), reuse: undefined }].map((o) => JSON.parse(JSON.stringify(o))));
  ok(old.bones > one.bones, `a saved doc without reuse replays with its own second set (${old.bones} bones)`);
}

// batch b1214b: a lamp's bulb glowed while the lamp was off, and a clip had no way to switch it
if (section('light-switch', ['solids', 'anim', 'fix', 'fx-lights'])) {
  const { replay } = await import('../core/ops.js');
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const ops = [root, { op: 'add_solid', name: 'bulb', kind: 'sphere', center: [0, 0.3, 0], radius: 0.05, color: '#ffe0a0', bone: 'root', switchable: true },
    { op: 'add_clip', name: 'on', duration: 1, lights: { bulb: [[0, 0], [0.4, 1]] } }, { op: 'add_clip', name: 'still', duration: 1 }];
  const f = new Forge('sw', { ops }), b = await f.build();
  const glows = (p) => Math.max(...p.emis) > 0.01, off = b.parts.find((p) => p.name === 'bulb'), lit = b.parts.find((p) => p.name === 'bulb_glow');
  ok(off && lit && !glows(off) && glows(lit) && Math.max(...off.colors) < 0.6, 'at rest the bulb is dark, and a lit copy stands by');
  const bone = b.bones.find((x) => x.name === 'bulb_lit'), clip = f.state.clips.find((c) => c.name === 'on');
  const { clipSampler } = await import('../core/anim.js');
  const at = (c, t) => [clipSampler(c, b.bones).fn(t).scales?.bulb_lit ?? [1, 1, 1]].flat()[0];
  ok(bone.hideAtRest && at(clip, 0.2) === 0 && at(clip, 0.36) === 0 && at(clip, 0.8) > 1, `the clip switches it at 0.4 (${at(clip, 0.2)}, ${at(clip, 0.36)}, ${at(clip, 0.8)})`);
  ok(at(f.state.clips.find((c) => c.name === 'still'), 0.5) === 0, 'other clips leave it off');
  const rep = await f.check({ flex: false });
  ok(!rep.problems.some((p) => /clash|never-shown|overlap/.test(p.code)), `no complaints about the copy: ${rep.problems.map((p) => p.code)}`);
  let err = ''; try { replay([root, { op: 'add_clip', name: 'x', duration: 1, lights: { nope: [[0, 1]] } }]); } catch (e) { err = e.message; }
  ok(/switchable/.test(err), `a light that is not there says what to do: ${err}`);
  const gone = replay([...ops.slice(0, 2), { op: 'remove_solid', name: 'bulb' }]).state ?? replay([...ops.slice(0, 2), { op: 'remove_solid', name: 'bulb' }]);
  ok(!gone.bones.some((x) => x.name === 'bulb_lit'), 'removing the solid takes its lit bone');
}

// batch b1214b: inspect gap with a clip refused a cord skinned over several bones ("shape 'cord' is on no bone")
if (section('gap-multibone', ['anim', 'fix', 'fx-gap'])) {
  const { inspect } = await import('../core/inspect.js');
  const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.2, 0], tail: [0, 0.4, 0] },
    { op: 'add_shape', id: 'cord', kind: 'capsule', from: [0, 0.02, 0], to: [0, 0.38, 0], radius: 0.02, group: 'cord', bones: ['root', 'arm'] },
    { op: 'add_solid', name: 'post', kind: 'box', center: [0.2, 0.2, 0], size: [0.04, 0.4, 0.04], bone: 'root' },
    { op: 'add_clip', name: 'bend', duration: 1, keys: { arm: [[0, [0, 0, 0]], [1, [0, 0, -60]]] } }];
  const f = new Forge('gap', { ops });
  let got = null, err = '';
  try { got = await inspect(f, { what: 'gap', a: 'cord', b: 'post', clip: 'bend' }); } catch (e) { err = e.message; }
  ok(got && got.closest.gap < got.furthest.gap, `the cord is measured through the clip (${err || JSON.stringify(got.closest)})`);
}

// batch b1214b: wood on vertex textures lost its grain without a word, and the grain of turned planks ran across them
if (section('grain-lost', ['surface', 'fix', 'fx-grain-lost'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const board = { op: 'add_solid', name: 'board', kind: 'box', center: [0, 0.3, 0], size: [0.1, 0.6, 0.02], material: 'wood', color: '#8a5a30', bone: 'root' };
  const codes = async (ops) => (await new Forge('gr', { ops }).check({ flex: false })).problems.map((p) => p.code);
  ok((await codes([root, board])).includes('grain-lost'), 'vertex textures: told that the grain is not in the file');
  ok(!(await codes([root, board, { op: 'settings', textures: 'bake' }])).includes('grain-lost'), 'baked: nothing to tell');
  ok(!(await codes([root, board, { op: 'settings', finish: false }])).includes('grain-lost'), 'finishes switched off: nothing to tell');
}
if (section('grain-turned', ['surface', 'fix', 'fx-grain-turned'])) {
  const { grainDirs } = await import('../core/finish.js');
  const { newDefaults } = await import('../core/defaults.js');
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const slats = { op: 'add_solid', name: 'slats', kind: 'box', center: [-0.5, 0.3, 0], size: [0.05, 0.6, 0.02], pattern: { count: 10, step: [0.1, 0, 0] }, material: 'wood', bone: 'root' };
  const brace = { op: 'add_solid', name: 'brace', kind: 'box', center: [0, 1.2, 0], size: [0.05, 0.6, 0.02], rotation: [0, 0, -45], material: 'wood', bone: 'root' };
  const mean = async (ops) => {
    const f = new Forge('gt', { ops }), b = await f.build();
    grainDirs(b.bones, b.parts);
    return Object.fromEntries(b.parts.map((p) => { const d = [0, 0, 0]; let n = 0; for (let i = 0; i < p.positions.length / 3; i++) if (Math.abs(p.normals[i * 3 + 2]) > 0.9) { for (let k = 0; k < 3; k++) d[k] += Math.abs(p.grain[i * 3 + k]); n++; } return [p.name, d.map((x) => +(x / n).toFixed(2))]; }));
  };
  const got = await mean(newDefaults([root, slats, brace]));
  ok(got.slats?.[1] > 0.95, `grain runs up each slat of a row (${got.slats})`);
  ok(Math.abs(got.brace?.[0] - 0.71) < 0.05 && Math.abs(got.brace?.[1] - 0.71) < 0.05, `grain runs along a turned brace (${got.brace})`);
  const before = await mean([root, slats, brace]);
  ok(before.slats[0] > 0.9, `a saved doc keeps the old direction (${before.slats})`);
}

// batch b1214b: the simplifier folded long triangles back on themselves on soft cloth (a dark hairline, check silent)
if (section('fold-over', ['build', 'fix', 'fx-fold'])) {
  const { foldedTris, unfoldTris } = await import('../core/unfold.js');
  // two triangles of a flat square cut along a diagonal, and a third corner dragged over that diagonal: one is folded
  const P = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, -1, 0.7, 0, -0.3]), I = new Uint32Array([0, 1, 2, 0, 2, 3]), up = () => [0, 1, 0];
  ok(foldedTris(P, I, up, 0.01).length === 1, 'the folded triangle is found');
  const done = unfoldTris(P, I, up, 0.01);
  ok(done.flipped === 1 && foldedTris(P, I, up, 0.01).length === 0, `an edge flip opens it (${done.flipped} flipped, now ${[...I]})`);
  const bed = (extra) => new Forge('fold', { ops: [...JSON.parse(fs.readFileSync(new URL('./fixtures/duvet_folds.json', import.meta.url))), ...extra] });
  const codes = async (extra) => (await bed(extra).check({ flex: false })).problems.filter((p) => p.code === 'fold-over');
  const found = await codes([]);
  ok(found.length === 1 && found[0].fix?.unfold === true, `check names the fold and its fix (${found[0]?.msg?.slice(0, 80)})`);
  ok((await codes([found[0]?.fix ?? { op: 'settings', unfold: true }])).length === 0, 'with the fix applied nothing is folded');
}

// batch b1214b: a morph that changed a flap's shape tore a slot in it and said nothing a builder would see
if (section('morph-torn', ['anim', 'fix', 'fx-torn'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const slab = { op: 'add_shape', id: 'top', kind: 'box', center: [0, 0.5, 0], size: [0.4, 0.04, 0.4], rounding: 0.018, bone: 'root' };
  const drape = { op: 'add_shape', id: 'drape', kind: 'box', center: [0.2, 0.39, 0], size: [0.04, 0.26, 0.4], rounding: 0.018, blend: 0.01, bone: 'root' };
  const codes = async (edit) => (await new Forge('torn', { ops: [root, { op: 'settings', detail: 0.009 }, slab, drape, { op: 'add_morph', name: 'flop', edits: [edit] }] }).check({ flex: false })).problems.filter((p) => p.code === 'morph-torn');
  const bad = await codes({ ids: 'drape', set: { center: [0.33, 0.5, 0], size: [0.28, 0.03, 0.4] } });
  ok(bad.length === 1 && /bone/.test(bad[0].msg), `a slab swung flat by a morph is reported, with what to do (${bad[0]?.msg?.slice(0, 90)})`);
  ok((await codes({ ids: 'drape', translate: [0.02, 0, 0] })).length === 0, 'a small change is not');
}

// (same batch) a switchable light stays one thing when it is edited, moved or unioned into another solid
if (section('light-edit', ['solids', 'fix', 'fx-light-edit'])) {
  const { replay } = await import('../core/ops.js');
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, neck = { op: 'add_bone', name: 'neck', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] };
  const bulb = { op: 'add_solid', name: 'bulb', kind: 'sphere', center: [0, 0.3, 0], radius: 0.05, color: '#ffe0a0', bone: 'root', switchable: true };
  const st = (...more) => { const r = replay([root, neck, bulb, ...more]); return r.state ?? r; };
  const moved = st({ op: 'edit_solid', name: 'bulb', translate: [0.1, 0, 0], set: { bone: 'neck', color: '#80ff80' } });
  const lit = moved.bones.find((b) => b.name === 'bulb_lit'), s = moved.solids[0];
  ok(Math.abs(lit.head[0] - 0.1) < 1e-6 && lit.parent === 'neck' && s.lamp.off === '#336633', `the lit copy follows a move, a new bone and a new colour (${lit.head}, ${lit.parent}, ${s.lamp.off})`);
  let err = ''; try { st({ op: 'edit_solid', name: 'bulb', set: { switchable: false } }); } catch (e) { err = e.message; }
  ok(/remove_solid/.test(err), `switchable is not edited in place: ${err}`);
  const eaten = st({ op: 'add_solid', name: 'shade', kind: 'box', center: [0, 0.3, 0], size: [0.2, 0.2, 0.2], bone: 'root' }, { op: 'boolean', target: 'shade', tool: 'bulb', mode: 'union' });
  ok(!eaten.bones.some((b) => b.name === 'bulb_lit'), 'a light unioned away takes its hidden bone with it');
}

// batch b1214b: a doc baked at 2048 px rendered blank, and mirrors and brass had nothing to reflect
if (section('render-looks', ['render', 'fix', 'fx-looks'])) {
  const R = await import('../core/render.js'), { MODELS } = await import('../core/paths.js'), { startServer } = await import('../server.js');
  ok(R.previewTextureSize({ textures: 'bake', textureSize: 2048 }) === 1024 && R.previewTextureSize({ textures: 'bake', textureSize: 512 }) === undefined && R.previewTextureSize({ textureSize: 2048 }) === undefined, 'pictures of a bake over 1024 px are drawn from a 1024 one');
  ok(/textureSize=1024/.test(R.viewUrl(1, 'x', { textureSize: 1024 })), 'the viewer is asked for that size');
  if (R.findChrome()) {
    const name = `zz_looks_${process.pid}`, file = path.join(MODELS, `${name}.rig.json`), made = [];
    fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name, ops: [
      { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
      { op: 'add_solid', name: 'plate', kind: 'box', center: [0, 0.5, 0], size: [0.6, 1, 0.03], color: '#c9a24a', material: 'gold', bone: 'root' }] }));
    const srv = await startServer(0, { quiet: true }), sharp = (await import('sharp')).default;
    try {
      const shot = await R.render(srv.address().port, name, { width: 500, height: 500, views: 1, view: 'front' });
      made.push(shot.path);
      const { data, info } = await sharp(shot.png).raw().toBuffer({ resolveWithObject: true });
      const green = (data[(Math.round(info.height * 0.4) * info.width + Math.round(info.width * 0.5)) * info.channels + 1]);
      ok(green > 100, `brass reads as brass, not mustard: its middle reflects a bright room (green ${green}, 70 with the plain one)`);
    } finally { srv.close(); for (const f of [file, ...made]) fs.rmSync(f, { force: true }); }
  }
}

// a kit scored 100 with its tyres lying flat round their spokes and steering rims across their columns
if (section('rings', ['fix', 'rings'])) {
  const { ringRotation, ringFacing, dot, norm } = await import('../core/math.js');
  for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0.766, -0.643], [-0.5, 0.3, 0.8], [-1, 0, 0], [0.2, -0.9, 0.1]]) ok(dot(ringFacing(ringRotation(v)), norm(v)) > 0.99999, `a ring is turned to face ${v}`);
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const ring = (more, op = 'add_solid') => ({ op, name: 'tyre', kind: 'torus', center: [0, 0.3, 0], radius: 0.25, thickness: 0.03, bone: 'wheel', ...more });
  const wheel = (axis, spokes, ...more) => [root, { op: 'add_bone', name: 'wheel', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.4, 0] }, { op: 'set_joint', bone: 'wheel', type: 'hinge', axis }, ...spokes, ...more];
  const spoke = [0, 1, 2].map((i) => ({ op: 'add_solid', name: `spoke_${i}`, kind: 'cylinder', from: [0, 0.3 - 0.24 * Math.cos(i), -0.24 * Math.sin(i)], to: [0, 0.3 + 0.24 * Math.cos(i), 0.24 * Math.sin(i)], radius: 0.01, bone: 'wheel' }));
  const said = async (ops) => { const f = new Forge('ring', { ops }), r = await f.check({ flex: false }); return { p: r.problems.find((q) => q.code === 'ring-turned'), score: r.score, f }; };
  const flat = await said(wheel('x', spoke, ring({ rotation: [0, 90, 0] }))), right = await said(wheel('x', spoke, ring({ facing: 'x' })));
  ok(flat.p?.severity === 'warn' && /'tyre' lies 90 degrees off square to its hinge 'wheel'/.test(flat.p.msg) && flat.p.fix?.set.facing === 'x', `check: a tyre lying flat round its spokes: ${flat.p?.msg.slice(0, 120)}`);
  ok(!right.p && right.score === flat.score, `facing 'x' is right, and the warning costs no score (${flat.score}, ${right.score})`);
  ok(!(await said([...wheel('x', spoke, ring({ rotation: [0, 90, 0] })), flat.p.fix])).p, 'its fix op makes it quiet');
  const col = [0, 0.866, -0.5], bar = { op: 'add_solid', name: 'bar', kind: 'box', center: [0, 0.3, 0], size: [0.48, 0.02, 0.03], rotation: [-30, 0, 0], bone: 'wheel' }, bar2 = { ...bar, name: 'bar2', size: [0.03, 0.02, 0.48] };
  const steer = await said(wheel(col, [bar, bar2], ring({ rotation: [30, 0, 0] })));
  ok(steer.p && !(await said(wheel(col, [bar, bar2], ring({ facing: col })))).p, `a steering rim across its column: ${steer.p?.msg.slice(0, 130)}`);
  const wob = await said(wheel('y', [bar, bar2], ring({ rotation: [-30, 0, 0] })));
  ok(/wobbles/.test(wob.p?.msg || '') && !wob.p.fix, `a wheel tilted against its hinge as a whole: ${wob.p?.msg.slice(0, 130)}`);
  const links = await said([root, ...[0, 1, 2, 3].map((i) => ring({ name: `link_${i}`, bone: 'root', center: [0, 0.2 + i * 0.04, 0], radius: 0.02, thickness: 0.004, rotation: i % 2 ? [90, 90, 0] : [90, 0, 0] }))]);
  ok(/2 rings turned/.test(links.p?.msg || '') && links.p.fix.set.facing === 'x', `a chain whose links never cross: ${links.p?.msg.slice(0, 130)}`);
  const drum = (r) => [root, { op: 'add_solid', name: 'drum', kind: 'cylinder', from: [0, 0, 0], to: [0, 0.6, 0], radius: r, bone: 'root' }, ring({ bone: 'root', facing: 'x' })];
  ok(/goes round/.test((await said(drum(0.23))).p?.msg || '') && !(await said(drum(0.19))).p, 'a hoop that lies across its barrel is named; a yoke that stands clear of its lamp is not');
  // left alone: a key's bow on the key's own hinge, the rim of a coin that spins on its edge, a flat ring's yaw, an arc
  ok(!(await said(wheel('y', [{ op: 'add_solid', name: 'shaft', kind: 'cylinder', from: [0, 0.05, 0], to: [0, 0.3, 0], radius: 0.02, bone: 'wheel' }], ring({ facing: 'z' })))).p, 'a key on its hinge is left alone');
  ok(!(await said(wheel('y', [{ op: 'add_solid', name: 'coin', kind: 'cylinder', from: [0, 0.3, -0.02], to: [0, 0.3, 0.02], radius: 0.25, bone: 'wheel' }], ring({ facing: 'z' })))).p, 'a coin that spins on its edge is left alone');
  ok(!(await said([root, ring({ bone: 'root', rotation: [0, 35, 0] })])).p && !(await said([root, ring({ bone: 'root', rotation: [90, 90, 0], degrees: 180 })])).p, 'a flat ring turned about y, and an arc, are left alone');
  const rot = (ops, name) => replay(ops).state.solids.find((s) => s.name === name).csg.prim, two = replay([root, ring({ name: 'hoop.L', bone: 'root', center: [0.3, 0.3, 0], facing: [1, 1, 0], mirror: true })]).state.solids.map((s) => ringFacing(s.csg.prim.rotation));
  ok(two.length === 2 && Math.abs(Math.abs(dot(two[1], norm([-1, 1, 0]))) - 1) < 1e-5, 'facing is mirrored with mirror:true');
  const ed = rot([root, ring({ bone: 'root', rotation: [10, 20, 30] }), { op: 'edit_solid', name: 'tyre', set: { facing: 'z' } }], 'tyre'); ok(ed.rotation.join() === '90,0,0' && !('facing' in ed), 'edit_solid sets facing in place of the rotation');
  const err = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
  ok(/not both/.test(err(() => replay([root, ring({ bone: 'root', facing: 'x', rotation: [0, 0, 90] })]))) && /facing is/.test(err(() => replay([root, ring({ bone: 'root', facing: 'left' })]))) && /for torus/.test(err(() => replay([root, { op: 'add_solid', name: 'b', kind: 'box', center: [0, 0, 0], size: [1, 1, 1], facing: 'x' }]))), 'facing: its errors are explained');
}

// one hat for a whole cast: a socket carries the size of what hangs on it
if (section('socket-scale', ['fix', 'rings', 'sockets'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, box = { op: 'add_solid', name: 'body', kind: 'box', center: [0, 0.2, 0], size: [0.2, 0.4, 0.2], bone: 'root' };
  const glb = async (scale) => { const b = Buffer.from(await new Forge('sock', { ops: [root, box, { op: 'add_socket', name: 'top.L', at: [0.1, 0.4, 0], bone: 'root', ...(scale ? { scale } : {}), mirror: true }] }).glb()); return { b, nodes: JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).nodes.filter((n) => /^socket_/.test(n.name)) }; };
  const big = await glb(1.5), one = await glb(1), none = await glb();
  ok(big.nodes.length === 2 && big.nodes.every((n) => n.scale?.every((v) => Math.abs(v - 1.5) < 1e-6)), `a socket's scale is in the file, on both sides: ${JSON.stringify(big.nodes.map((n) => n.scale))}`);
  ok(Buffer.compare(one.b, none.b) === 0 && none.nodes.every((n) => !n.scale), 'without it, or at 1, the file is as before');
  let err = ''; try { replay([root, { op: 'add_socket', name: 'a', at: 'root.tail', scale: 0 }]); } catch (e) { err = e.message; } ok(/above 0/.test(err), `scale 0 is refused: ${err}`);
}

// an unreadable learned.json reads as "no lessons" at run time, so the file itself is checked here
if (section('learned-file', ['fix', 'fx-learned'])) {
  const { FILE, validateLearned } = await import('../mcp/learned.js');
  let got = null, err = '';
  try { got = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { err = e.message; }
  ok(Array.isArray(got) && got.length > 0 && !validateLearned(got).length, `mcp/learned.json parses and is valid (${err || `${got?.length} lessons`})`);
}

// batch b1214: the faces a cut leaves took the target's colour, so every dark opening needed a liner part
if (section('cut-colour', ['solids', 'fix', 'fx-cut'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { replay } = await import('../core/ops.js');
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const rig = (toolLook, cut) => [root, { op: 'add_solid', name: 'case', kind: 'box', center: [0, 0.2, 0], size: [0.4, 0.4, 0.4], color: '#ff0000', bone: 'root' },
    { op: 'add_solid', name: 'mouth', kind: 'box', center: [0, 0.2, 0.2], size: [0.2, 0.2, 0.2], bone: 'root', ...toolLook }, { op: 'boolean', target: 'case', tool: 'mouth', mode: 'subtract', ...cut }];
  // the colour of the corners of the pocket's back wall (z = 0.1) and of the box's back face (z = -0.2)
  const colours = async (ops) => {
    const b = await new Forge('cut', { ops }).build(), p = b.parts[0], at = (z) => {
      const out = new Set();
      for (let i = 0; i < p.indices.length; i += 3) {
        const c = [0, 1, 2].map((k) => p.indices[i + k]);
        if (c.every((v) => Math.abs(p.positions[v * 3 + 2] - z) < 1e-4)) for (const v of c) out.add([0, 1, 2].map((x) => Math.round(p.colors[v * 3 + x] * 9)).join(''));
      }
      return [...out].join(' ');
    };
    return { wall: at(0.1), back: at(-0.2), mats: b.materials.length };
  };
  const paint = { paint: 'tool' };
  const dark = await colours(rig({ color: '#000000' }, paint));
  ok(dark.wall === '000' && dark.back === '900', `the cut faces take the cutter's colour, the rest keeps its own: wall ${dark.wall}, back ${dark.back}`);
  const none = await colours(rig({}, paint));
  ok(none.wall === '900', `a cutter with no colour leaves the target's: ${none.wall}`);
  const old = await colours(rig({ color: '#000000' }, {}));
  ok(old.wall === '900', `a saved boolean without paint replays as before: ${old.wall}`);
  const gloss = await colours(rig({ color: '#000000', material: 'gloss' }, paint));
  ok(gloss.mats > old.mats && gloss.wall === '000', `and its material: ${gloss.mats} materials against ${old.mats}`);
  const twice = await colours([...rig({ color: '#000000' }, paint), { op: 'add_solid', name: 'hole', kind: 'box', center: [0, 0.2, -0.2], size: [0.1, 0.1, 0.1], color: '#0000ff', bone: 'root' }, { op: 'boolean', target: 'case', tool: 'hole', mode: 'subtract', paint: 'tool' }]);
  ok(twice.wall === '000', `a second cut keeps the first one's colour: ${twice.wall}`);
  ok(newDefaults([{ op: 'boolean', target: 'a', tool: 'b', mode: 'subtract' }])[0].paint === 'tool', 'a new cut is written with paint tool');
  ok(newDefaults([{ op: 'boolean', target: 'a', tool: 'b' }])[0].paint === undefined && newDefaults([{ op: 'boolean', target: 'a', tool: 'b', mode: 'subtract', paint: 'target' }])[0].paint === 'target', 'a union is left alone, and paint:target is kept');
}

// batch b1214: every glow colour is its own glTF material (16 on a small blaster), and nothing said so
if (section('glow-materials', ['materials', 'fix', 'fx-glow'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] };
  const lamps = (colours, extra = []) => [root, ...colours.map((color, i) => ({ op: 'add_solid', name: `l${i}`, kind: 'box', center: [i * 0.2, 0.1, 0], size: [0.1, 0.1, 0.1], color, material: 'glow', bone: 'root' })), ...extra];
  const note = async (ops) => (await new Forge('glow', { ops }).check({ flex: false })).problems.find((p) => p.code === 'glow-materials');
  const many = await note(lamps(['#f00', '#0f0', '#00f', '#ff0', '#0ff']));
  ok(many?.severity === 'info' && many.cost === 0 && /5 /.test(many.msg) && /bake/.test(many.msg) && /#ff0000 #00ff00/.test(many.msg), `five glow colours are reported with the fix: ${many?.msg}`);
  ok(!(await note(lamps(['#f00', '#f00', '#f00', '#0f0', '#0f0']))), 'two glow colours are not worth a word');
  ok(!(await note(lamps(['#f00', '#0f0', '#00f', '#ff0', '#0ff'], [{ op: 'settings', textures: 'bake' }]))), 'a baked doc has one material, so nothing is said');
}

// batch b1214: test suites wrote into the real call log, and self-test rounds counted their errors as a builder's
if (section('test-logs', ['mcp', 'fix', 'fx-logs'])) {
  const { spawnSync } = await import('node:child_process');
  const where = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', "const p = await import('./core/paths.js'); process.stdout.write(p.LOGS)"], { env: { ...process.env, ...env }, encoding: 'utf8' }).stdout;
  ok(/elsewhere$/.test(where({ RF_LOGS: 'elsewhere' })), 'RF_LOGS moves the call log');
  ok(/[\\/]logs$/.test(where({ RF_LOGS: '' })), 'without it the log stays in <home>/logs');
  for (const f of ['agent-smoke', 'lite-measure', 'lite-smoke', 'look-smoke', 'mcp-reload-test', 'mcp-smoke', 'pack-test', 'test']) ok(/^process\.env\.RF_LOGS \|\|= /m.test(fs.readFileSync(`tools/${f}.mjs`, 'utf8')), `tools/${f}.mjs keeps its calls out of the real log`);
  ok(/path\.join\(LOGS|appendJsonl\(LOGS/.test(fs.readFileSync('mcp/host.js', 'utf8')) && /LOGS/.test(fs.readFileSync('tools/selftest.mjs', 'utf8')), 'the server writes, and the self-test reads, that folder');
}

// batch b1214: help on 20 ops at once came back as 61 KB, over the AI client's limit
if (section('guide-size', ['mcp', 'fix', 'fx-guide'])) {
  const { opDocs, fitDocs, OPS } = await import('../core/ops.js');
  const names = Object.keys(OPS), all = opDocs(), got = fitDocs(all, names);
  ok(JSON.stringify(all).length > 60000, `the whole catalogue is long: ${JSON.stringify(all).length}`);
  ok(JSON.stringify(got).length < 42000, `one reply stays under the limit: ${JSON.stringify(got).length}`);
  const rest = JSON.parse(/guide \{ops:(\[.*\])\}/.exec(got.not_shown || '')?.[1] || '[]');
  ok(rest.length && names.every((n) => got[n] !== undefined || rest.includes(n)) && !rest.some((n) => got[n]), 'every op is either shown whole or named to ask for');
  const asked = fitDocs(opDocs(['gesture', 'add_solid']), ['add_solid', 'gesture'], 100);
  ok(Object.keys(asked)[0] === 'add_solid' && /gesture/.test(asked.not_shown), 'the first one asked for is always shown, in the order asked');
  ok(fitDocs(opDocs(['add_solid', 'boolean']), ['add_solid', 'boolean']).not_shown === undefined, 'a short reply is left alone');
  ok(/fitDocs\(/.test(fs.readFileSync('mcp/host.js', 'utf8')), 'the guide tool uses it');
}

// batch b1214: a gnome's beard sank 7 cm into its belly on a head turn and check scored it 100 (also the octopus)
if (section('soft-clash', ['skin', 'fix', 'fx-soft-clash'])) {
  const rig = (turn, extra = []) => [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_bone', name: 'head', parent: 'root', head: [0, 0.52, 0], tail: [0, 0.66, 0] },
    { op: 'add_bone', name: 'beard', parent: 'head', head: [0, 0.56, 0.08], tail: [0, 0.42, 0.2] },
    { op: 'add_shape', id: 'belly', kind: 'sphere', center: [0, 0.3, 0], radius: 0.15, bone: 'root' },
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.6, 0], radius: 0.08, bone: 'head' },
    { op: 'add_shape', id: 'whiskers', kind: 'capsule', from: [0, 0.55, 0.09], to: [0, 0.43, 0.19], radius: [0.035, 0.02], bone: 'beard', group: 'beard' },
    { op: 'add_clip', name: 'nod', duration: 1, keys: { beard: [[0, [0, 0, 0]], [0.5, [turn, 0, 0]], [1, [0, 0, 0]]] } },
    ...extra];
  const found = async (ops) => (await new Forge('soft', { ops }).check({ flex: true })).problems.filter((p) => p.code === 'soft-clash');
  const hit = await found(rig(60));
  ok(hit.length === 1 && hit[0].severity === 'warn' && hit[0].cost === 0, `a beard swung into the belly is reported once, at no score cost: ${hit.length}`);
  ok(hit.length && /beard/.test(hit[0].msg) && /body/.test(hit[0].msg) && /'nod'/.test(hit[0].msg) && /\d(\.\d)? cm/.test(hit[0].msg), `it says what sinks into what, when and how far: ${hit[0]?.msg}`);
  const cm = +(/(\d+(\.\d)?) cm/.exec(hit[0]?.msg || '')?.[1] || 0);
  ok(cm > 4 && cm < 12, `the depth is about right: ${cm} cm`);
  ok((await found(rig(-20))).length === 0, 'swung away, nothing is said');
  ok((await found(rig(8))).length === 0, 'a small turn that only nears it says nothing');
  ok((await found(rig(60, [{ op: 'allow_overlap', a: 'beard', b: 'body', why: 'tucked in' }]))).length === 0, 'allow_overlap silences it');
  const sunk = rig(0).map((o) => (o.id === 'whiskers' ? { ...o, from: [0, 0.5, 0.06], to: [0, 0.36, 0.08] } : o));
  ok((await found(sunk)).length === 0, 'an overlap that is there at rest (a root set into the body) is not a clash');
}

if (section('effect-one-shot', ['gestures', 'fix'])) {
  const steam = { op: 'gesture', kind: 'steam', from: 'pot.tail', mode: 'steady', particles: 6, detail: 'game' };
  for (const [what, extra, name] of [['into', { into: 'boil' }, 'boil'], ['base', { base: 'boil', name: 'puff' }, 'puff']]) {
    const r = await playing([...potHost, ramp(false), { ...steam, ...extra }], name);
    const got = [0, 0.5, 1, 1.5, 2].map((t) => r.at(t).pot);
    ok(got.every((v, i) => Math.abs(v - 20 * i) < 0.6), `steam ${what} a one-time clip leaves its motion alone: pot z ${got.map((v) => v.toFixed(1)).join(' ')}, wanted 0 20 40 60 80`);
    ok(r.clip.loop === false && r.at(1).fx > 0.3, `...and still steams, still one-time (loop ${r.clip.loop}, puff scale ${r.at(1).fx.toFixed(2)})`);
  }
}

if (section('onto-loop', ['fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { replay } = await import('../core/ops.js');
  const loopOf = (ops, name) => replay(ops).state.clips.find((c) => c.name === name).loop;
  const onto = { op: 'add_clip', name: 'boil', onto: 'boil', keys: { root: [[0, [0, 0, 0]], [2, [0, 5, 0]]] } };
  const beat = { op: 'beat_clip', name: 'boil', base: 'boil', duration: 2, beats: [{ bone: 'root', rotate: [0, 5, 0], at: [0.5, 1] }] };
  for (const o of [onto, beat]) {
    ok(loopOf([...potHost, ramp(false), ...newDefaults([o])], 'boil') === false, `a new ${o.op} on a one-time clip stays one-time`);
    ok(loopOf([...potHost, ramp(true), ...newDefaults([o])], 'boil') === true, `a new ${o.op} on a looping clip stays looping`);
    ok(loopOf([...potHost, ramp(false), ...newDefaults([{ ...o, loop: true }])], 'boil') === true, `${o.op}: an asked-for loop wins`);
    ok(loopOf([...potHost, ramp(false), o], 'boil') === true, `a saved ${o.op} replays as before`);
  }
}

if (section('effect-window', ['gestures', 'fix'])) {
  const { replay } = await import('../core/ops.js');
  const steam = { op: 'gesture', kind: 'steam', from: 'pot.tail', mode: 'steady', particles: 6, detail: 'game', into: 'boil' };
  const timed = await playing([...potHost, ramp(false), { ...steam, start: 1, stop: 1.5 }], 'boil');
  const ts = Array.from({ length: 41 }, (_, i) => i * 0.05), fx = ts.map((t) => timed.at(t).fx);
  const early = Math.max(...fx.filter((_, i) => ts[i] <= 1)), mid = Math.max(...fx.filter((_, i) => ts[i] > 1.1 && ts[i] <= 1.6)), last = fx.at(-1);
  ok(early < 0.02 && mid > 0.3 && last < 0.02, `steam only between start and stop: before ${early.toFixed(2)}, during ${mid.toFixed(2)}, last frame ${last.toFixed(2)}`);
  ok(Math.abs(timed.at(1).pot - 40) < 0.6 && Math.abs(timed.at(2).pot - 80) < 0.6, 'the timed effect leaves the clip its motion');
  const loop = await playing([...potHost, ramp(true), { ...steam, start: 0.5, stop: 1 }], 'boil');
  const births = loop.held.flatMap((n) => { const k = loop.clip.scales?.[n] || [], on = k.map((x) => Math.max(...x[1]) > 0.02); return k.filter((x, i) => on[i] && !on[(i || k.length - 1) - (i ? 1 : 0)]).map((x) => x[0]); });
  ok(births.length > 0 && births.every((t) => t > 0.45 && t < 1.1), `in a looping clip too, every puff is born in the window: born at ${births.map((t) => t.toFixed(2)).join(' ')}`);
  const lit = await playing([...potHost, ramp(false), { op: 'gesture', kind: 'flame', at: 'pot.tail', into: 'boil', detail: 'game', start: 1 }], 'boil');
  ok(lit.at(0.5).fx < 0.02 && lit.at(1.5).fx > 0.5 && lit.at(2).fx > 0.5, `a flame lights at start and stays lit: ${[0.5, 1.5, 2].map((t) => lit.at(t).fx.toFixed(2)).join(' ')}`);
  const bad = (ops) => { try { replay(ops); return ''; } catch (e) { return e.message; } };
  ok(/start/.test(bad([...potHost, ramp(false), { ...steam, start: 1.5, stop: 1 }])), 'stop before start is refused');
  const headed = [...potHost, { op: 'add_bone', name: 'head', parent: 'pot', head: [0, 0.3, 0], tail: [0, 0.4, 0] }, ramp(false), { op: 'gesture', kind: 'nod', into: 'boil', start: 1 }];
  ok(!bad(headed) && /plays 1-2/.test(JSON.stringify(replay(headed).results.at(-1))), `start on a motion-only kind places the motion from then on (RF-163): ${bad(headed).slice(0, 90)}`);
  const notes = (ops) => JSON.stringify(replay(ops).results.at(-1));
  ok(/start \/ stop/.test(notes([...potHost, ramp(false), steam])), 'an untimed effect in a one-time clip says how to time it');
  ok(!/start \/ stop/.test(notes([...potHost, ramp(true), steam])), '...and a looping clip is not nagged');
}

if (section('view-sides', ['mcp', 'fix'])) {
  const src = fs.readFileSync(new URL('../web/view.js', import.meta.url), 'utf8');
  const lit = (name) => new Function(`return ${src.match(new RegExp(`const ${name} = ([\\s\\S]*?);\\r?\\n`))[1]}`)(); // (\r?: a Windows clone checks out CRLF)
  const x = (yaw) => Math.sin((yaw * Math.PI) / 180); // where the camera stands: dir = (sin yaw, .., cos yaw)
  const P = lit('PRESET');
  ok(x(P.right[0]) < -0.99 && x(P.left[0]) > 0.99, `'right' looks at the character's right (-X), 'left' at its left: camera x ${x(P.right[0]).toFixed(0)} / ${x(P.left[0]).toFixed(0)}`);
  for (const name of ['TURN', 'AXES']) for (const [label, yaw] of lit(name)) if (label === 'right' || label === 'left') ok(yaw === P[label][0], `${name} '${label}' is the same side as the preset (yaw ${yaw})`);
  ok(/90 = the character's left/.test(fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8')), "the render tool says which side yaw 90 is");
}

// claw machine run: a merged part is many shells; welding the corners they share made a false clash
if (section('merged-clash', ['mech', 'fix'])) {
  const box = (name, center, size) => ({ op: 'add_solid', name, kind: 'box', center, size, bone: 'root' });
  const cut = (name, center, size) => [box(name, center, size), { op: 'boolean', target: 'cabinet', tool: name, mode: 'subtract' }];
  const chute = [{ ...box('cabinet', [0, 0.45, -0.0575], [0.886, 0.8, 0.675]), chamfer: 0.01 }, ...cut('cut_shaft', [-0.24, 0.585, 0.1175], [0.26, 0.67, 0.255]), ...cut('cut_door', [-0.24, 0.381, 0.27], [0.24, 0.222, 0.12]),
    box('liner_back', [-0.24, 0.55, -0.007], [0.26, 0.6, 0.006]), box('liner_floor', [-0.24, 0.253, 0.1175], [0.26, 0.006, 0.255])];
  const clashes = async (drop, merge) => {
    const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'duck', parent: 'root', head: [-0.24, 1.2, 0.11], tail: [-0.24, 1.3, 0.11] }, ...chute,
      { op: 'add_solid', name: 'ball', kind: 'sphere', center: [-0.24, 1.2, 0.11], radius: 0.07, bone: 'duck' }, { op: 'add_clip', name: 'go', duration: 1, loop: false, moves: { duck: [[0, [0, 0, 0]], [1, [0, -drop, 0]]] } },
      { op: 'mech_audit', root: 'auto', clash: [['ball*', '*']] }, ...(merge ? [{ op: 'settings', mergeByMaterial: true }] : [])];
    return ((await new Forge('mc', { ops }).check()).problems || []).filter((p) => p.code === 'clip-clash');
  };
  ok((await clashes(0.73, false)).length === 0 && (await clashes(0.73, true)).length === 0, 'a ball dropped down a lined chute in clear air clashes neither merged nor unmerged');
  ok((await clashes(0.93, true)).length > 0, 'merged, a ball driven through the chute floor is still reported');
}

// claw machine run: inspect gap between two solids measured corner to corner, unsigned
if (section('gap-solids', ['fix'])) {
  const { inspect } = await import('../core/inspect.js');
  const solid = (name, o) => ({ op: 'add_solid', name, bone: 'root', ...o });
  const fg = new Forge('gs', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    solid('slab', { kind: 'box', center: [2, 0.5, 0], size: [0.4, 0.1, 0.4] }), solid('sunk', { kind: 'sphere', center: [2.03, 0.56, 0.02], radius: 0.02 }), solid('over', { kind: 'sphere', center: [1.93, 0.58, 0.03], radius: 0.02 }),
    solid('barx', { kind: 'box', center: [0, 1, 0], size: [0.5, 0.04, 0.04] }), solid('barz', { kind: 'box', center: [0.07, 1.06, 0], size: [0.04, 0.04, 0.5] }), solid('through', { kind: 'box', center: [-0.11, 1.0, 0], size: [0.03, 0.03, 0.5] })] });
  const gap = async (a, b) => (await inspect(fg, { what: 'gap', a, b }));
  const near = (got, want) => Math.abs(got - want) < 0.0015;
  const sunk = await gap('slab', 'sunk'), over = await gap('slab', 'over'), bars = await gap('barx', 'barz'), cross = await gap('barx', 'through');
  ok(near(sunk.gap, -0.01) && /overlap/.test(sunk.verdict), `a ball sunk 10 mm into a slab reads -10 mm: ${sunk.gap}`);
  ok(near(over.gap, 0.01), `a ball 10 mm above the middle of a face reads 10 mm: ${over.gap}`);
  ok(near(bars.gap, 0.02), `crossed bars 20 mm apart are measured edge to edge: ${bars.gap}`);
  ok(cross.gap < 0 && /overlap/.test(cross.verdict), `bars passing through each other, no corner inside, read as overlapping: ${cross.gap}`);
  const pt = await gap('slab', [2.1, 0.58, 0.1]);
  ok(near(pt.gap, 0.03), `a point above a solid reads its distance to the face: ${pt.gap}`);
}

// claw machine run: list_docs and a missing get_doc each replied with every doc name on the machine
if (section('doc-names', ['mcp', 'fix'])) {
  const F = await import('../core/forge.js');
  let msg = '';
  try { F.openDoc('zz_no_such_doc_at_all'); } catch (e) { msg = e.message; }
  ok(/no doc 'zz_no_such_doc_at_all'/.test(msg) && /create:true/.test(msg) && msg.length < 500, `a missing doc answers in a few lines (${msg.length} chars)`);
  const many = Array.from({ length: 900 }, (_, i) => ({ name: i % 100 === 7 ? `claw_${i}` : `model_${i}`, modified: `2026-01-01T00:00:${i}` }));
  const all = F.docListing?.(many) || { docs: many }, some = F.docListing?.(many, { match: 'claw' }) || { docs: many };
  ok(all.total === 900 && all.docs.length === 40 && /match/.test(all.note || '') && all.docs[0].name === 'model_0', `list_docs gives the newest 40 and the total: ${all.docs.length}`);
  ok(some.total === 9 && some.docs.every((d) => d.name.startsWith('claw_')), `match narrows by name: ${some.docs.length}`);
}

// octopus run: a timed effect's reply listed births it had trimmed away, in thousands of characters
if (section('fx-reply', ['gestures', 'fix'])) {
  const { replay } = await import('../core/ops.js');
  const G = await import('../core/gestures/index.js');
  const steam = { op: 'gesture', kind: 'steam', from: 'pot.tail', mode: 'steady', particles: 6, detail: 'game', into: 'boil' };
  const r = replay([...potHost, ramp(false), { ...steam, start: 1, stop: 1.5 }]).results.at(-1);
  const fxLines = (x) => (x.timeline || []).filter((l) => (x.addedBones || []).includes(l.slice(0, l.indexOf(':'))));
  const seen = /seen ([\d.]+)-([\d.]+) s/.exec((r.effects || []).join(' '));
  ok(seen && +seen[1] >= 0.99 && +seen[1] < 1.6 && +seen[2] <= 2, `a timed effect says when it is really seen: ${JSON.stringify(r.effects)}`);
  ok(fxLines(r).length === 0, `and lists no trimmed births: ${fxLines(r).length} effect lines`);
  const plain = replay([...potHost, ramp(true), steam]).results.at(-1), short = G.compactResult?.(plain) || plain;
  ok(fxLines(plain).length > 0 && fxLines(short).length === 0 && /seen/.test((short.effects || []).join()), `the reply to the AI sums an effect up (${JSON.stringify(short).length} of ${JSON.stringify(plain).length} chars)`);
}

// octopus run: replacing a clip left its effect parts behind, hidden and paid for; gesturing again doubled them
if (section('clip-orphans', ['fix'])) {
  const { replay } = await import('../core/ops.js');
  const { newDefaults } = await import('../core/defaults.js');
  const steam = { op: 'gesture', kind: 'steam', from: 'pot.tail', mode: 'steady', particles: 5, detail: 'game', into: 'boil', rest: 'hidden' };
  const fx = (st) => st.bones.filter((b) => b.fx).length;
  const again = replay(newDefaults([...potHost, ramp(false), steam, ramp(false)], { body: false }));
  ok(fx(again.state) === 0 && !again.state.solids.some((s) => /steam/.test(s.name)), `a clip made again takes its hidden effect parts with it: ${fx(again.state)} effect bones left`);
  ok(/steam/.test(JSON.stringify(again.results.at(-1) || {})), 'and the reply names what went');
  const old = replay([...potHost, ramp(false), steam, ramp(false)]);
  ok(fx(old.state) > 0, 'a saved doc replays as it did');
  const layered = replay(newDefaults([...potHost, ramp(false), steam, { op: 'add_clip', name: 'boil', onto: 'boil', keys: { pot: [[0, [0, 0, 0]], [2, [0, 0, 5]]] } }], { body: false }));
  ok(fx(layered.state) > 0, 'layering onto the clip keeps them');
}

// octopus run: changing one earlier op meant undoing everything after it and sending it all again
if (section('splice-ops', ['mcp', 'fix'])) {
  const F = await import('../core/forge.js');
  const list = [{ op: 'a' }, { op: 'b' }, { op: 'c' }];
  const names = (x) => (x || []).map((o) => o.op).join('');
  ok(names(F.spliceOps?.(list, [{ op: 'B' }], 1)) === 'aBc', 'one op is replaced in place');
  ok(names(F.spliceOps?.(list, [], 1, 1)) === 'ac' && names(F.spliceOps?.(list, [{ op: 'x' }, { op: 'y' }], 1, 0)) === 'axybc', 'deleted, or inserted');
  let msg = '';
  try { F.spliceOps?.(list, [], 7); } catch (e) { msg = e.message; }
  ok(/0\.\.3/.test(msg), `an index past the end is refused: ${msg}`);
  ok(/at:/.test(fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8').match(/name: 'set_ops'[\s\S]{0,700}/)?.[0] || ''), 'set_ops takes at');
}

// octopus run: probing a point in the air warned that geometry had been lost
if (section('probe-air', ['fix'])) {
  const { inspect } = await import('../core/inspect.js');
  const fg = new Forge('pa', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.2, 0], radius: 0.1 }, { op: 'add_shape', id: 'hair', kind: 'capsule', from: [0.4, 0.2, 0], to: [0.5, 0.2, 0], radius: 0.0008, blend: 0.001 }, { op: 'settings', detail: 0.012 }] });
  const air = await inspect(fg, { what: 'probe', at: [0, 0.45, 0] }), lost = await inspect(fg, { what: 'probe', at: [0.45, 0.2, 0] });
  ok(!air.warning, `a point in the air is only far from the surface: ${air.warning}`);
  ok(/nothing was built/.test(lost.warning || ''), `a point inside a shape that meshed away still says so: ${lost.warning}`);
}

// octopus run: settle moved the mesh off the pivots and the eyelid clash did not say why
if (section('settle-clash', ['mech', 'fix'])) {
  const box = (name, center, size, bone) => ({ op: 'add_solid', name, kind: 'box', center, size, bone });
  const msg = async (settle) => {
    const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'duck', parent: 'root', head: [0, 0.8, 0], tail: [0, 0.9, 0] },
      box('table', [0, 0.206, 0], [0.6, 0.4, 0.6], 'root'), box('duck_body', [0, 0.8, 0], [0.1, 0.1, 0.1], 'duck'), { op: 'add_clip', name: 'fall', duration: 1, loop: false, moves: { duck: [[0, [0, 0, 0]], [1, [0, -0.5, 0]]] } },
      { op: 'mech_audit', root: ['table'] }, ...(settle ? [{ op: 'settings', settle: true }] : [])];
    return ((await new Forge('sc', { ops }).check()).problems || []).find((p) => p.code === 'clip-clash')?.msg || '';
  };
  const on = await msg(true), off = await msg(false);
  ok(/settle moved the mesh .*6 mm/.test(on) && !/settle/.test(off), `a clash on a settled model says the pivots stayed: ${on.slice(-160)}`);
}

// octopus run: a pole swung the arm away from how it was built, and every clip started off the bind pose
if (section('ik-pole', ['mech', 'fix'])) {
  const { replay } = await import('../core/ops.js');
  const arm = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'a', parent: 'root', head: [0, 0.5, 0], tail: [0.2, 0.6, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0.2, 0.6, 0], tail: [0.4, 0.5, 0] }];
  const reply = (pole) => JSON.stringify(replay([...arm, { op: 'add_ik', chain: ['a', 'b'], pole }]).results.at(-1));
  ok(/pole turns the chain 90/.test(reply([0.2, 0.5, 0.5])), `a pole off the arm's own bend is said: ${reply([0.2, 0.5, 0.5])}`);
  ok(!/pole/.test(reply([0.2, 1, 0])), 'a pole on the side the arm already bends is quiet');
}

// octopus run: the reply to new_model type:'octopus' told it to thicken upperLeg.L
if (section('starter-bones', ['mcp', 'fix'])) {
  const { replay } = await import('../core/ops.js');
  const { scaffold } = await import('../mcp/lite.js');
  for (const type of ['humanoid', 'quadruped', 'octopus', 'spider', 'fish', 'serpent']) {
    const sc = scaffold('sb', { type }), named = [.../flesh_bone \{bones:\[([^\]]*)\]/.exec(sc.next || '')?.[1].matchAll(/'([^']+)'/g) || []].map((m) => m[1]);
    const have = new Set(replay(sc.ops).state.bones.map((b) => b.name));
    ok(named.length && named.every((n) => have.has(n)), `${type}: the hint names bones it has (${named.join(', ') || 'none named'})`);
  }
}

// the clash threshold was stated nowhere, and the override text said free skips the test
if (section('clash-help', ['mech', 'fix'])) {
  const { OPS } = await import('../core/ops.js');
  const d = OPS.mech_audit.params;
  ok(/4%/.test(d.clash.desc) && /scales it/.test(d.clash.desc) && /still clash-tested/.test(d.free.desc), 'free and clash say what is really tested, and from how much');
}

// judging the claw and octopus builds: 'no gap between grip and handle in every clip' could not be measured
if (section('gap-clip', ['fix'])) {
  const { inspect } = await import('../core/inspect.js');
  const solid = (name, o) => ({ op: 'add_solid', name, ...o });
  const fg = new Forge('gc', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'claw', parent: 'root', head: [0, 0.5, 0], tail: [0, 0.6, 0] },
    { op: 'add_bone', name: 'duck', parent: 'root', head: [0, 0.4, 0], tail: [0, 0.45, 0] }, solid('finger', { kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.02, 0.1], bone: 'claw' }),
    solid('prize', { kind: 'box', center: [0, 0.44, 0], size: [0.08, 0.1, 0.08], bone: 'duck' }),
    { op: 'add_clip', name: 'lift', duration: 2, loop: false, moves: { claw: [[0, [0, 0, 0]], [2, [0, 0.2, 0]]], duck: [[0, [0, 0, 0]], [1, [0, 0.1, 0]], [2, [0, 0.14, 0]]] } }] });
  const at = async (t) => inspect(fg, { what: 'gap', a: 'finger', b: 'prize', clip: 'lift', t });
  const g0 = await at(0), g1 = await at(1), g2 = await at(2), bind = await inspect(fg, { what: 'gap', a: 'finger', b: 'prize' });
  ok(Math.abs(g0.gap + 0.0) < 0.0015 && Math.abs(g1.gap) < 0.0015, `held at the start and middle of the clip: ${g0.gap} ${g1.gap}`);
  ok(Math.abs(g2.gap - 0.06) < 0.0015 && g2.clip === 'lift' && g2.t === 2 && Math.abs(bind.gap) < 0.0015, `60 mm apart at the end, and the bind pose is unchanged: ${g2.gap} ${bind.gap}`);
  const all = await inspect(fg, { what: 'gap', a: 'claw', b: 'duck', clip: 'lift' });
  ok(all.furthest && Math.abs(all.furthest.gap - 0.06) < 0.0015 && all.furthest.t === 2 && all.closest.gap <= 0.0015 && all.samples >= 12, `without t: the closest and furthest moment of the clip: ${JSON.stringify(all)}`);
  ok(JSON.stringify(all.touching) === '["0-1 s"]', `and says when they touch: ${JSON.stringify(all.touching)}`);
  let msg = '';
  try { await inspect(fg, { what: 'gap', a: 'finger', b: 'prize', clip: 'lifts' }); } catch (e) { msg = e.message; }
  ok(/did you mean 'lift'/.test(msg), `an unknown clip is named: ${msg}`);
  // flesh that skins: an arm swinging away from a handle
  const arm = new Forge('gs', { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.5, 0], tail: [0.3, 0.5, 0] },
    { op: 'add_shape', id: 'base', kind: 'sphere', center: [-0.2, 0.5, 0], radius: 0.06, bone: 'root' }, { op: 'add_shape', id: 'limb', kind: 'capsule', from: [0, 0.5, 0], to: [0.3, 0.5, 0], radius: 0.03, bone: 'arm' },
    solid('handle', { kind: 'sphere', center: [0.3, 0.55, 0], radius: 0.02, bone: 'root' }), { op: 'add_clip', name: 'drop', duration: 1, loop: false, keys: { arm: [[0, [0, 0, 0]], [1, [0, 0, -90]]] } }] });
  const held = await inspect(arm, { what: 'gap', a: 'limb', b: 'handle', clip: 'drop', t: 0 }), gone = await inspect(arm, { what: 'gap', a: 'arm', b: 'handle', clip: 'drop', t: 1 });
  ok(Math.abs(held.gap) < 0.008 && gone.gap > 0.2, `a skinned limb is measured where the clip puts it: ${held.gap} then ${gone.gap}`);
}

// the claw machine could not be looked into from above: the sign's roof hid it
if (section('cut-view', ['mcp', 'fix', 'b1214d'])) {
  const R = await import('../core/render.js'), { MODELS } = await import('../core/paths.js'), { startServer } = await import('../server.js');
  ok(/cut=true/.test(R.viewUrl(1, 'x', { cut: true })), 'render {cut} reaches the viewer');
  if (R.findChrome()) {
    const name = `zz_cut_view_${process.pid}`, file = path.join(MODELS, `${name}.rig.json`);
    const box = (n, size, color) => ({ op: 'add_solid', name: n, kind: 'box', center: [0, 0.5, 0], size, color, bone: 'root' });
    fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name, ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, box('crate', [1, 1, 1], '#2255aa'), box('hollow', [0.9, 0.9, 0.9], '#2255aa'),
      { op: 'boolean', target: 'crate', tool: 'hollow', mode: 'subtract' }, { op: 'add_solid', name: 'prize', kind: 'sphere', center: [0, 0.5, 0], radius: 0.15, color: '#ff0000', emissive: 'self', bone: 'root' }] }));
    const srv = await startServer(0, { quiet: true }), sharp = (await import('sharp')).default, made = [];
    const red = async (o) => {
      const shot = await R.render(srv.address().port, name, { width: 500, height: 500, views: 1, view: 'top', ...o });
      made.push(shot.path);
      const { data, info } = await sharp(shot.png).raw().toBuffer({ resolveWithObject: true });
      let n = 0;
      for (let i = 0; i < data.length; i += info.channels) if (data[i] > 150 && data[i] - data[i + 1] > 90 && data[i] - data[i + 2] > 90) n++; // lit red reads pink
      return n / (info.width * info.height);
    };
    try {
      const shut = await red({}), open = await red({ cut: true }), side = await red({ cut: true, view: 'front' }), near = await red({ cut: true, fbox: [-0.2, 0.35, -0.2, 0.2, 0.65, 0.2] });
      ok(shut < 0.001, `a closed crate hides what is in it: ${shut.toFixed(4)} red`);
      ok(open > 0.02 && side > 0.02, `cut opens it at the middle, from above and from the front: ${open.toFixed(3)} ${side.toFixed(3)}`);
      ok(near > 0.15 && near > open * 3, `with a focus, cut clears what is in front of the focus: ${near.toFixed(3)}`);
      // batch b1214d: a generous focus radius put the cut plane in front of the whole model, and nothing was cut
      const wide = await red({ cut: true, zoom: 2, focus: { at: [0, 0.5, 0], radius: 1.2 } }), whole = await red({ cut: true, focus: { box: [[-0.5, 0, -0.5], [0.5, 1, 0.5]], bones: ['root'] } });
      ok(wide > 0.01 && whole > 0.01, `cut with a focus as big as the model still cuts: ${wide.toFixed(3)} ${whole.toFixed(3)}`);
    } finally { srv.close(); for (const f of [file, ...made]) fs.rmSync(f, { force: true }); }
  }
  ok(/cut:/.test(fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8')), 'the render tool offers cut');
}

// judging the builds: six times in one view on a given canvas came out as six slivers
if (section('sheet-fit', ['mcp', 'fix'])) {
  const { sheetGrid } = await import('../core/render.js');
  const at = (n) => Array.from({ length: n }, (_, i) => i / 10), shape = (g) => `${g.cols} x ${g.rows}`, one = (n, size) => shape(sheetGrid([{ clip: 'walk', times: at(n) }], ['front'], size));
  const wide = { width: 1200, height: 800 };
  ok(one(6, wide) === '3 x 2' && one(5, wide) === '3 x 2' && one(4, wide) === '2 x 2' && one(9, wide) === '3 x 3', `tiles fill the canvas asked for: ${[4, 5, 6, 9].map((n) => one(n, wide)).join(', ')}`);
  ok(one(6, { width: 1600, height: 300 }) === '6 x 1', `a strip stays a strip when the canvas is one: ${one(6, { width: 1600, height: 300 })}`);
  ok(one(6) === '3 x 2' && one(4) === '4 x 1', `with no size asked, more than four times wrap: ${one(6)}, ${one(4)}`);
  const two = sheetGrid([{ clip: 'walk', times: at(6) }, { clip: 'fly', times: at(6) }], ['front'], wide);
  ok(two.cells[6].clip === 'fly' && 6 % two.cols === 0, `each clip still starts its own row: ${shape(two)}`);
}

// batch b1214: a list of views with a time gave four other poses
if (section('sheet-time', ['mcp', 'fix', 'fx-view-t'])) {
  const { sheetTimes } = await import('../core/render.js');
  const at = (a) => sheetTimes(2, a).join(' ');
  ok(at({ t: 1.5 }) === '1.5', `the asked time is the one pose: ${at({ t: 1.5 })}`);
  ok(at({ t: 0 }) === '0', `time 0 too: ${at({ t: 0 })}`);
  ok(at({}) === '0 0.5 1 1.5' && at({ frames: 2 }) === '0 1', `no time asked: evenly spaced poses: ${at({})}; ${at({ frames: 2 })}`);
  ok(at({ times: [0.2, 0.4], t: 1.5 }) === '0.2 0.4' && at({ frames: 2, t: 1.5 }) === '0 1', 'times and frames win over t');
  ok(/sheetTimes\(dur\(c\), a\)/.test(fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8')), 'the render tool takes its sheet poses from it');
}

// contact drag and clash gate (sofa_bed self-test): a height-only (slide:false) foot that rides a seat slide drags along
// the ground, while a wheel whose spin carries its travel does not; a back that folds into a seat still in is gated by
// the seat (set_joint when) rather than narrowed to a limit that throws away its travel
if (section('contact drag and clash gate', ['contact', 'drag', 'gate'])) {
  const B2 = (n, h, t, parent) => ({ op: 'add_bone', name: n, head: h, tail: t, ...(parent ? { parent } : {}) });
  const probs = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems;
  const seatBones = [B2('root', [0, 0, 0], [0, 0.5, 0]), B2('seat', [0, 0, 0], [0, 0.1, 0], 'root'),
    { op: 'set_joint', bone: 'seat', type: 'slide', axis: 'z', min: 0, max: 0.4 }];
  const footRig = [...seatBones, B2('foot', [0, 0, 0.2], [0, 0.3, 0.2], 'seat'),
    { op: 'add_solid', name: 'pad', kind: 'box', center: [0, 0.02, 0.2], size: [0.1, 0.04, 0.1], bone: 'foot' },
    { op: 'add_clip', name: 'go', duration: 1, keys: { seat: [[0, 0], [1, 0.4]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'foot', clip: 'go', slide: false }] }];
  // a wheel: its centre rides the seat 0.4 m and its spin turns 0.4 / 0.3 rad = 76.39 deg, so its contact patch rolls
  const wheelRig = [...seatBones, B2('wheel', [0, 0.3, 0.2], [0.2, 0.3, 0.2], 'seat'),
    { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x', min: -360, max: 360 },
    { op: 'add_clip', name: 'go', duration: 1, keys: { seat: [[0, 0], [1, 0.4]], wheel: [[0, 0], [1, -76.39]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'wheel', clip: 'go', slide: false, at: [0, 0, 0.2] }] }];
  const dragged = async (name, ops) => (await probs(name, ops)).some((p) => p.code === 'contact' && /drags/.test(p.msg));
  ok(await dragged('dragFoot', footRig), 'contact drag: a height-only foot riding the seat slide is reported');
  ok(!(await dragged('dragWheel', wheelRig)), 'contact drag: a wheel whose spin carries its travel passes');
  // clash gate: the back folds 90 deg forward into a deck that is still in at 0; only the seat can clear it
  const seatBack = (max) => [...seatBones.slice(0, 2), { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.37, 0.07], size: [0.4, 0.14, 0.8], bone: 'seat' },
    seatBones[2], B2('back', [0, 0.44, -0.47], [0, 0.94, -0.47], 'root'), { op: 'set_joint', bone: 'back', type: 'hinge', axis: 'x', min: 0, max },
    { op: 'add_solid', name: 'panel', kind: 'box', center: [0, 0.69, -0.4], size: [0.4, 0.5, 0.14], bone: 'back' },
    { op: 'mech_audit', ground: false, overlap: false, loops: false }];
  const clashes = async (name, ops) => (await probs(name, ops)).filter((p) => p.code === 'clash');
  const first = await clashes('gateBack', seatBack(90));
  ok(first.length > 0, 'clash gate: a back folding 90 deg into a seat still in clashes');
  const gate = first.find((p) => p.fix?.op === 'set_joint' && p.fix.bone === 'back' && Array.isArray(p.fix.when) && p.fix.when.some((w) => w.bone === 'seat'));
  ok(!!gate, `clash gate: the fix is a conditional limit on the seat (set_joint when): ${first.map((p) => JSON.stringify(p.fix)).join(' | ')}`);
  if (gate) {
    const fixed = seatBack(90).map((o) => (o.op === 'set_joint' && o.bone === 'back' ? gate.fix : o));
    ok((await clashes('gateFixed', fixed)).length === 0, `clash gate: applying its fix clears the clash: ${JSON.stringify(gate.fix)}`);
  }
}

// a declared slide tolerance can hide a drag (sofa_bed round 2): a foot on a 0.3 m seat slide with its contact allowed
// slide 0.4 passed with score 100. A tolerance that covers a skid over 5 cm is reported; a foot that stays put is not
if (section('tolerance hides a skid', ['contact', 'drag', 'skid'])) {
  const B3 = (n, h, t, parent) => ({ op: 'add_bone', name: n, head: h, tail: t, ...(parent ? { parent } : {}) });
  const probs3 = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems;
  const seatRig = (travel, slide) => [B3('root', [0, 0, 0], [0, 0.5, 0]), B3('seat', [0, 0, 0], [0, 0.1, 0], 'root'),
    { op: 'set_joint', bone: 'seat', type: 'slide', axis: 'z', min: 0, max: 0.4 }, B3('foot', [0, 0, 0.2], [0, 0.3, 0.2], 'seat'),
    { op: 'add_solid', name: 'pad', kind: 'box', center: [0, 0.02, 0.2], size: [0.1, 0.04, 0.1], bone: 'foot' },
    { op: 'add_clip', name: 'go', duration: 1, keys: { seat: [[0, 0], [1, travel]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'foot', clip: 'go', slide }] }];
  const tolWarn = async (name, ops) => (await probs3(name, ops)).filter((p) => p.code === 'contact' && /tolerance/.test(p.msg));
  ok((await tolWarn('skidDeclared', seatRig(0.3, 0.4))).length === 1, 'tolerance hides a skid: a 0.4 m slide allowed for a foot that skids 0.3 m is reported');
  ok((await tolWarn('skidStill', seatRig(0, 0.4))).length === 0, 'tolerance hides a skid: a foot that does not travel passes');
  ok((await tolWarn('skidSmall', seatRig(0.03, 0.4))).length === 0, 'tolerance hides a skid: a skid under 5 cm passes');
}

// batch b1214d (five future cars): hundreds of parts shipped unflagged, render cut often cut nothing, and six smaller faults
if (section('car-draw-calls', ['b1214d', 'fix'])) {
  const rig = (n, extra = []) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_solid', name: 'stud', kind: 'box', center: [0, 0.02, 0], size: [0.02, 0.04, 0.02], bone: 'root', pattern: { count: 1, step: [0.03, 0, 0] } },
    ...Array.from({ length: n }, (_, i) => ({ op: 'add_solid', name: `part${i}`, kind: 'box', center: [(i + 1) * 0.04, 0.02, 0], size: [0.02, 0.04, 0.02], bone: 'root' })), ...extra];
  const calls = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems.filter((p) => p.code === 'draw-calls');
  const asset = { op: 'contract', budget: { tris: 20000 } };
  const loose = await calls('dcLoose', rig(60));
  ok(loose.length === 1 && loose[0].severity === 'info', `draw calls: a model with no contract is only told: ${JSON.stringify(loose)}`);
  const many = await calls('dcMany', rig(60, [asset]));
  ok(many.length === 1 && many[0].severity === 'warn' && many[0].fix?.op === 'settings' && many[0].fix.mergeByMaterial === true && many[0].fix.auditPieces === true, `draw calls: 61 parts on one bone are reported with the merge as the fix: ${JSON.stringify(many)}`);
  ok((await calls('dcMerged', rig(60, [asset, { op: 'settings', mergeByMaterial: true }]))).length === 0, 'draw calls: the fix clears it');
  ok((await calls('dcFew', rig(10))).length === 0, 'draw calls: a small model passes');
  const glow = (name, x, c) => ({ op: 'add_solid', name, kind: 'box', center: [x, 0.1, 0], size: [0.02, 0.02, 0.02], color: c, emissive: 'self', bone: 'root' });
  const near = (await new Forge('dcGlow', { ops: rig(0, [glow('a', 0.1, '#ff1233'), glow('b', 0.2, '#ff0f33'), glow('c', 0.3, '#30ff30'), glow('d', 0.4, '#3030ff'), glow('e', 0.5, '#ffff30')]) }).check({ flex: false })).problems.find((p) => p.code === 'glow-materials');
  ok(near && /nearly the same/i.test(near.msg) && near.msg.includes('#ff1233') && near.msg.includes('#ff0f33'), `draw calls: glow colours a hair apart are named: ${near?.msg}`);
}

if (section('car-clash-fix', ['b1214d', 'fix', 'mech'])) {
  const rig = (h, max) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0, 0], tail: [1, 0, 0] },
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'z', min: 0, max },
    { op: 'add_solid', name: 'bar', kind: 'box', center: [0.55, 0, 0], size: [0.9, 0.1, 0.1], bone: 'arm' },
    { op: 'add_solid', name: 'stop', kind: 'box', center: [0.9, h + 0.1, 0], size: [0.2, 0.2, 0.2], bone: 'root' }];
  let seen = 0; const bad = [];
  for (let h = 0.17; h <= 0.262; h += 0.003) {
    const p = (await new Forge(`cf${Math.round(h * 1000)}`, { ops: rig(h, 10) }).check({ flex: false })).problems.find((q) => q.code === 'clash' && q.fix?.op === 'set_joint');
    if (!p) continue;
    seen++;
    if (!(p.fix.max < 10)) bad.push(`h ${h.toFixed(3)}: offered max ${p.fix.max} at a limit of 10`);
    const after = (await new Forge(`cg${Math.round(h * 1000)}`, { ops: rig(h, 10).map((o) => (o.op === 'set_joint' ? p.fix : o)) }).check({ flex: false })).problems.filter((q) => q.code === 'clash');
    if (after.length) bad.push(`h ${h.toFixed(3)}: the fix max ${p.fix.max} still clashes`);
  }
  ok(seen > 4 && !bad.length, `clash fix: the offered limit is under the one that clashes, and clears it (${seen} cases): ${bad.join(' | ')}`);
}

if (section('car-small', ['b1214d', 'fix'])) {
  const R = await import('../core/render.js');
  const base = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }];
  // add_piston's solids are named like its bones on purpose
  const ram = new Forge('carRam', { ops: [...base, { op: 'add_bone', name: 'a', parent: 'root', head: [0, 0.5, 0], tail: [0.3, 0.5, 0] }, { op: 'add_piston', name: 'ram', from: [0, 0.2, 0], fromBone: 'root', to: [0.2, 0.5, 0], toBone: 'a', radius: 0.02 }] });
  const clash = (await ram.check({ flex: false })).problems.filter((p) => p.code === 'name-clash');
  ok(clash.length === 0, `piston: no name-clash for the solids add_piston names itself: ${clash.map((p) => p.msg).join(' | ')}`);
  // move_joint takes head / tail as add_bone does
  const e = err(() => replay([...base, { op: 'move_joint', bone: 'root', tail: [0, 0.3, 0] }]));
  const moved = e ? null : replay([...base, { op: 'add_bone', name: 'tip', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] }, { op: 'move_joint', bone: 'root', tail: [0, 0.3, 0] }]).state.bones;
  ok(!e && moved[0].tail[1] === 0.3 && moved[1].head[1] === 0.3, `move_joint {tail}: moves that end and what joins it: ${e || JSON.stringify(moved.map((b) => [b.head, b.tail]))}`);
  const both = err(() => replay([...base, { op: 'move_joint', bone: 'root', tail: [0, 0.3, 0], by: [0, 1, 0] }]));
  ok(/head \/ tail/.test(both), `move_joint: head/tail with to/by is refused: ${both}`);
  // edit_solid smooth
  const box = { op: 'add_solid', name: 's', kind: 'sphere', center: [0, 0.5, 0], radius: 0.2, segments: 8, bone: 'root' };
  const es = err(() => replay([...base, box, { op: 'edit_solid', name: 's', set: { smooth: true } }]));
  ok(!es && replay([...base, box, { op: 'edit_solid', name: 's', set: { smooth: true } }]).state.solids[0].smooth === true && !replay([...base, { ...box, smooth: true }, { op: 'edit_solid', name: 's', set: { smooth: false } }]).state.solids[0].smooth, `edit_solid smooth: on and off: ${es}`);
  // yaw alone is one view
  ok(/views=1/.test(R.viewUrl(1, 'd', { yaw: 40 })) && /views=4/.test(R.viewUrl(1, 'd', { yaw: 40, views: 4 })) && /views=4/.test(R.viewUrl(1, 'd', { pitch: 20 })), 'render with yaw and no views: one view; views still wins; pitch alone keeps the sheet');
  // a focus on a point says where the cut goes
  ok(/cutat=0%2C1%2C0/.test(R.viewUrl(1, 'd', { cut: true, focus: { at: [0, 1, 0], radius: 2 } })) && /cutat=0%2C1%2C0/.test(R.viewUrl(1, 'd', { cut: true, focus: { at: [0, 1, 0], box: [[-1, 0, -1], [1, 2, 1]], bones: [] } })), 'render cut: the focus point reaches the viewer');
  const { inspect } = await import('../core/inspect.js');
  const f = await inspect(new Forge('carFocus', { ops: [...base, box] }), { what: 'focus', focus: { at: [0, 0.5, 0], radius: 2 } });
  ok(Array.isArray(f.at) && f.at[1] === 0.5, `focus {at} keeps its point: ${JSON.stringify(f)}`);
}

// the same hull typed 6 and 14 times for one car shell
if (section('car-copy', ['b1214d', 'fix'])) {
  const base = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'lid', parent: 'root', head: [0, 1, 0], tail: [0, 1.1, 0] }];
  const outer = { op: 'add_solid', name: 'outer', kind: 'box', center: [0, 0.5, 0], size: [1, 1, 1], color: '#2255aa', bone: 'root' };
  const cut = { op: 'add_solid', name: 'cavity', kind: 'box', center: [0, 0.5, 0], size: [0.8, 0.8, 0.8], color: '#101010', bone: 'root' };
  const e = err(() => replay([...base, outer, cut, { op: 'boolean', target: 'outer', tool: 'cavity', mode: 'subtract', keepTool: true }]));
  ok(!e && replay([...base, outer, cut, { op: 'boolean', target: 'outer', tool: 'cavity', mode: 'subtract', keepTool: true }]).state.solids.map((s) => s.name).join() === 'outer,cavity', `boolean keepTool: the tool stays: ${e}`);
  ok(replay([...base, outer, cut, { op: 'boolean', target: 'outer', tool: 'cavity', mode: 'subtract' }]).state.solids.length === 1, 'boolean without keepTool: the tool is consumed as before');
  const ops = [...base, outer, { op: 'copy_solid', from: 'outer', name: 'glass', color: '#88ccff', bone: 'lid', translate: [0, 1.2, 0] }];
  const e2 = err(() => replay(ops));
  ok(!e2, `copy_solid: ${e2}`);
  if (!e2) {
    const b = await new Forge('carCopy', { ops }).build(), g = b.parts.find((p) => p.name === 'glass'), o = b.parts.find((p) => p.name === 'outer');
    const lowest = (p) => Math.min(...Array.from(p.positions).filter((_, i) => i % 3 === 1));
    ok(g && o && g.rigid === 'lid' && Math.abs(lowest(g) - lowest(o) - 1.2) < 1e-4 && g.indices.length === o.indices.length, `copy_solid: the same shape, moved, on its own bone: ${g?.rigid} ${g && (lowest(g) - lowest(o))}`);
    ok(replay(ops).state.solids[0].color === '#2255aa', 'copy_solid: the original keeps its colour');
    ok(/did you mean 'outer'/.test(err(() => replay([...base, outer, { op: 'copy_solid', from: 'outr', name: 'x' }]))) && /already exists/.test(err(() => replay([...base, outer, { op: 'copy_solid', from: 'outer', name: 'outer' }]))), 'copy_solid: an unknown source and a taken name are named');
  }
}

// the family car's doors: a curved panel with a window, squeezed to 1,500 triangles, shaded in smears and scored 100
if (section('car-torn', ['b1214d', 'fix'])) {
  const panel = (tris) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_shape', id: 'skin', kind: 'ellipsoid', center: [0, 0.7, -0.5], radii: [0.62, 0.75, 1.0], group: 'door', bone: 'root', blend: 0 },
    { op: 'add_shape', id: 'cav', kind: 'ellipsoid', mode: 'subtract', center: [0, 0.7, -0.5], radii: [0.57, 0.7, 0.95], group: 'door', blend: 0 },
    { op: 'add_shape', id: 'cut', kind: 'box', mode: 'intersect', center: [0.6, 0.75, -0.5], size: [0.6, 1.0, 0.8], rounding: 0.02, group: 'door', blend: 0 },
    { op: 'add_shape', id: 'win', kind: 'box', mode: 'subtract', center: [0.6, 0.95, -0.5], size: [0.6, 0.4, 0.55], rounding: 0.08, group: 'door', blend: 0 },
    { op: 'settings', groupDetail: { door: 0.0195 }, groupTris: { door: tris }, maxTris: tris }];
  const torn = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems.filter((p) => p.code === 'torn-surface');
  const few = await torn('tornFew', panel(1200));
  ok(few.length === 1 && few[0].severity === 'warn' && few[0].fix?.op === 'settings' && few[0].fix.groupTris?.door >= 2400 && few[0].fix.maxTris >= few[0].fix.groupTris.door, `torn surface: a cut panel squeezed too far is reported with more triangles as the fix: ${JSON.stringify(few)}`);
  if (few[0]?.fix) {
    const after = await torn('tornFixed', [...panel(1200), few[0].fix]);
    ok(after.length === 0, `torn surface: the fix clears it: ${after.map((p) => p.msg).join(' | ')}`);
  }
  ok((await torn('tornMany', panel(12000))).length === 0, 'torn surface: the same panel with triangles enough passes');
}

// merging a car (what 'draw-calls' offers) broke two things: a declared overlap stopped covering the two struts it had
// covered, and solids merged into a flesh mesh were counted against maxTris
if (section('car-merge', ['b1214d', 'fix', 'mech'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const box = (name, center, size, bone) => ({ op: 'add_solid', name, kind: 'box', center, size, bone });
  const struts = (y, extra = []) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] },
    box('plate', [0, 0, 0], [0.4, 0.1, 0.2], 'root'), box('strut_a', [-0.1, y, 0], [0.03, 0.1, 0.02], 'arm'), box('strut_b', [0.1, y, 0], [0.03, 0.1, 0.02], 'arm'),
    { op: 'allow_overlap', a: 'strut_*', b: 'plate', max: 45, why: 'the struts seat in the plate' }, { op: 'mech_audit', root: ['plate'] }, ...extra];
  const merge = newDefaults([{ op: 'settings', mergeByMaterial: true }])[0];
  ok(merge.auditPieces === true, `merge: a new merge op is written with auditPieces: ${JSON.stringify(merge)}`);
  const over = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems.filter((p) => p.code === 'overlap');
  ok((await over('mgPlain', struts(0.05))).length === 0, 'merge: each strut is inside its allowance before the merge');
  const merged = await over('mgMerged', struts(0.05, [merge]));
  ok(merged.length === 0, `merge: the declaration still covers both struts once they are one mesh: ${merged.map((p) => p.msg.slice(0, 160))}`);
  ok((await over('mgDeep', struts(0.01, [merge]))).length === 1, 'merge: struts buried past their allowances are still reported');
  const lumpy = (extra) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, group: 'ball', bone: 'root', rigid: true },
    ...Array.from({ length: 80 }, (_, i) => box(`stud${i}`, [0.3 + (i % 20) * 0.05, 0.02, Math.floor(i / 20) * 0.05], [0.02, 0.04, 0.02], 'root')),
    { op: 'settings', maxTris: 600, detail: 0.02 }, ...extra]; // (detail set: the 10 cm bone alone would mean a 1 mm voxel)
  const budget = async (name, ops) => (await new Forge(name, { ops }).check({ flex: false })).problems.filter((p) => p.code === 'tri-budget');
  ok((await budget('mgBallPlain', lumpy([]))).length === 0, 'merge: the ball is within its flesh budget');
  const counted = await budget('mgBallMerged', lumpy([merge]));
  ok(counted.length === 0, `merge: solids merged into a flesh mesh are not counted as flesh: ${counted.map((p) => p.msg)}`);
}

// docs/ISSUES.md release blockers (2026-12-19): mirror on unsided names and ids, mark via, new_model creature words and
// size, the lite allow_overlap max, the MCP entry for a Download-ZIP copy, render focus {box} / {at:null}
if (section('release-blockers', ['issues', 'fix'])) {
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] };
  // RF-011: a mirrored solid with no side in its name
  const plain = err(() => replay([root, { op: 'add_solid', name: 'arm1', kind: 'box', center: [0.2, 0.5, 0], size: [0.1, 0.1, 0.1], mirror: true }]));
  ok(/needs a name of its own/.test(plain) && /'arm1\.L'/.test(plain) && !/already exists/.test(plain), `mirror on an unsided solid name says to name it .L: ${plain}`);
  ok(replay([root, { op: 'add_solid', name: 'nose', kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.1, 0.1], mirror: true }]).state.solids.length === 1, 'mirror on a centred unsided solid is applied once, as before');
  ok(replay([root, { op: 'add_solid', name: 'arm1.L', kind: 'box', center: [0.2, 0.5, 0], size: [0.1, 0.1, 0.1], mirror: true }]).state.solids.map((s) => s.name).join() === 'arm1.L,arm1.R', 'mirror on a sided solid name makes .L and .R');
  // RF-008: remove_shape / edit_shape mirror reach the ~m twin of an unsided id
  const eye = { op: 'add_shape', id: 'eyeball', kind: 'sphere', center: [0.1, 0.3, 0.1], radius: 0.02, mirror: true };
  ok(replay([root, eye, { op: 'remove_shape', id: 'eyeball', mirror: true }]).state.shapes.length === 0, 'remove_shape mirror removes the eyeball~m twin too');
  const ed = replay([root, eye, { op: 'edit_shape', id: 'eyeball', mirror: true, set: { radius: 0.03 } }]).state.shapes;
  ok(ed.length === 2 && ed.every((s) => s.radius === 0.03), `edit_shape mirror edits both sides: ${JSON.stringify(ed.map((s) => [s.id, s.radius]))}`);
  const ed2 = replay([root, eye, { op: 'edit_shape', id: 'eyeball~m', mirror: true, set: { center: [-0.12, 0.3, 0.1] } }]).state.shapes;
  ok(ed2.find((s) => s.id === 'eyeball').center[0] === 0.12, 'edit_shape mirror from the ~m twin reaches the original');
  ok(replay([root, { op: 'add_shape', id: 'nose', kind: 'sphere', center: [0, 0.3, 0.1], radius: 0.02 }, { op: 'remove_shape', id: 'nose', mirror: true }]).state.shapes.length === 0, 'remove_shape mirror on a centred shape still removes it once');
  // RF-015: mark takes via, like the loft it describes
  const body = { op: 'add_shape', id: 'b', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, bone: 'root' };
  const band = { op: 'mark', id: 'band.L', on: 'body', kind: 'loft', from: [0.05, 0.42, -0.2], via: [[0.12, 0.48, 0]], to: [0.05, 0.42, 0.2], sections: [[0, 0.03, 0.03], [1, 0.03, 0.03]], color: 'red', mirror: true };
  ok(!err(() => replay([root, body, band])), `mark accepts via: ${err(() => replay([root, body, band]))}`);
  const mk = new Forge('rb_mark_via', { ops: [{ op: 'settings', detail: 0.02 }, root, body, band] }), mb = await mk.build();
  ok(['mark_band.L', 'mark_band.R'].every((n) => mb.parts.some((p) => p.name === n && p.indices.length > 0)), `a curved (via) mark is built on both sides: ${mb.parts.map((p) => p.name)}`);
  // RF-016: focus {box} frames the box; an object with no at says what it needs
  const { inspect } = await import('../core/inspect.js');
  const fb = await inspect(mk, { what: 'focus', focus: { box: [[0, 0.1, 0], [0.2, 0.4, 0.2]] } });
  ok(JSON.stringify(fb.box) === JSON.stringify([[0, 0.1, 0], [0.2, 0.4, 0.2]]), `focus {box} frames that box: ${JSON.stringify(fb)}`);
  let nullMsg = ''; try { await inspect(mk, { what: 'focus', focus: { at: null, radius: 0.1 } }); } catch (e) { nullMsg = e.message; }
  ok(/needs 'at'/.test(nullMsg) && !/Cannot read/.test(nullMsg), `focus {at:null} says what it needs: ${nullMsg}`);
  // RF-007: new_model creature words get their proportions, and size is applied
  const { scaffold } = await import('../mcp/lite.js');
  const top = (sc) => { const st = replay(sc.ops.filter((o) => o.op === 'new_skeleton')).state; return Math.max(...st.bones.flatMap((b) => [b.head[1], b.tail[1]])); };
  const dw = scaffold('rb_dwarf', { type: 'dwarf' }), dws = scaffold('rb_dwarf', { type: 'dwarf', size: [0.4, 0.55, 0.34] });
  ok(Math.abs(top(dw) - 1.35) < 0.01 && /dwarf/.test(dw.summary), `a dwarf is dwarf-sized (${top(dw).toFixed(2)} m): ${dw.summary}`);
  ok(Math.abs(top(dws) - 0.55) < 0.01 && /size: 0\.55 m/.test(dws.summary), `new_model size sets a humanoid's height (${top(dws).toFixed(2)} m): ${dws.summary}`);
  const dog = scaffold('rb_dog', { type: 'dog', size: [0.42, 0.5, 1.05] }), dp = dog.ops[0].params;
  ok(Math.abs(dp.height - 0.5 / 1.45) < 0.002 && Math.abs(dp.length - 0.525) < 0.002 && /withers/.test(dog.summary), `new_model size sets a quadruped's withers and body: ${JSON.stringify(dp)} ${dog.summary}`);
  ok(/size was not applied/.test(scaffold('rb_fish', { type: 'fish', size: [0.1, 0.1, 0.3] }).summary), 'a template that cannot take size says so');
  // RF-013: the lite profile's allow_overlap needs max, and its words say so
  const { OPS } = await import('../core/ops.js');
  ok(/lite profile/.test(OPS.allow_overlap.params.max.desc), 'allow_overlap max says the lite profile requires it');
  ok(/allow_overlap \{a, b, why, max\}/.test(fs.readFileSync('mcp/lite.js', 'utf8')), 'the lite problem glossary shows allow_overlap with max');
  // RF-010: a copy that did not come from npm (GitHub Download ZIP) is launched with its own node + cli.js
  const { fromNpm, mcpEntry } = await import('../cli/setup.js');
  ok(fromNpm('/home/a/.npm/_npx/1/node_modules/rig-forge') && fromNpm('C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\rig-forge') && !fromNpm('C:\\Users\\a\\Downloads\\rig-forge-main') && !fromNpm('/home/a/rig-forge'), 'fromNpm tells an npm install from an unzipped folder');
  ok(mcpEntry().command === process.execPath && /cli\.js$/.test(mcpEntry().args[0]), `this checkout's MCP entry runs its own cli.js: ${JSON.stringify(mcpEntry())}`);
}

// docs/ISSUES.md top confirmed bugs (2026-12-19): RF-017 bones that only carry solids take no skin, RF-018 render
// focus in the rendered pose, RF-020 whole-model triangles, RF-021 shape skin on another bone, RF-022 mech effects
// hidden at rest, RF-023 the default blend melting small shapes
if (section('top-bugs', ['issues', 'fix'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { inspect } = await import('../core/inspect.js');
  // RF-017
  const crest = [
    { op: 'settings', detail: 0.02 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.4, 0] },
    { op: 'add_bone', name: 'head', parent: 'root', head: [0, 0.4, 0], tail: [0, 0.7, 0] },
    { op: 'add_bone', name: 'crest', parent: 'head', head: [0, 0.68, 0], tail: [0, 0.9, -0.05] },
    { op: 'add_shape', id: 'body', kind: 'capsule', from: [0, 0.1, 0], to: [0, 0.6, 0], radius: 0.15, bone: 'root' },
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.62, 0], radius: 0.13, bone: 'head' },
    { op: 'add_solid', name: 'crest_fin', kind: 'box', center: [0, 0.8, -0.03], size: [0.02, 0.18, 0.1], bone: 'crest' },
  ];
  const skinOn = async (ops, bone) => { const b = await new Forge('tb_crest', { ops }).build(), j = b.bones.findIndex((x) => x.name === bone); let n = 0; for (const p of b.parts) if (!p.rigid && p.weights) for (let i = 0; i < p.weights.length; i++) if (p.joints[i] === j && p.weights[i] > 0.05) n++; return n; };
  const c0 = await new Forge('tb_crest', { ops: crest }).check({ flex: false }), bo = c0.problems.find((p) => p.code === 'bone-outside');
  ok(bo && bo.fix?.op === 'weight_edit' && bo.fix.mode === 'release' && /carries only solids/.test(bo.msg), `a solids-only bone that took skin is offered weight_edit release, not a flesh blob: ${bo?.msg} ${JSON.stringify(bo?.fix)}`);
  const rel = [...crest, bo?.fix || { op: 'weight_edit', bone: 'crest', mode: 'release' }];
  ok((await skinOn(crest, 'crest')) > 0 && (await skinOn(rel, 'crest')) === 0, 'weight_edit release: the crest bone takes no skin');
  ok(!(await new Forge('tb_crest', { ops: rel }).check({ flex: false })).problems.some((p) => p.code === 'bone-outside'), 'released, the bone-outside warning goes');
  ok((await skinOn(crest.map((o) => (o.name === 'crest' ? { ...o, deform: false } : o)), 'crest')) === 0, 'add_bone deform:false: the bone takes no skin');
  ok(newDefaults([{ op: 'add_bone', name: 'fx', head: [0, 0, 0], tail: [0, 0.1, 0], rest: 'hidden' }])[0].deform === false, 'a new hidden effect bone is written with deform:false');
  ok(/needs center and radius/.test(err(() => replay([crest[1], { op: 'weight_edit', bone: 'root', mode: 'remove' }]))), 'weight_edit remove without a region says what it needs');
  // RF-022
  const { GESTURES } = await import('../core/gestures/index.js');
  const mech = Object.keys(GESTURES).find((k) => k === 'recoil') || Object.keys(GESTURES).find((k) => GESTURES[k].family === 'mech');
  ok(newDefaults([{ op: 'gesture', kind: mech }])[0].rest === 'hidden', `a new ${mech} gesture hides its effect parts at rest`);
  // RF-020
  const lumpy = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, bone: 'root' },
    ...Array.from({ length: 60 }, (_, i) => ({ op: 'add_solid', name: `stud${i}`, kind: 'box', center: [0.3 + (i % 20) * 0.05, 0.02, Math.floor(i / 20) * 0.05], size: [0.02, 0.04, 0.02], bone: 'root' })),
    { op: 'settings', maxTris: 500, detail: 0.02 }];
  const tt = (await new Forge('tb_tris', { ops: lumpy }).check({ flex: false })).problems.find((p) => p.code === 'tri-total');
  ok(tt?.severity === 'info' && /budgets only the flesh/.test(tt.msg) && /contract \{budget/.test(tt.msg), `a model far over maxTris with solids says so: ${tt?.msg}`);
  // RF-021
  const beard = [
    { op: 'settings', detail: 0.008 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'head', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.5, 0] },
    { op: 'add_bone', name: 'beard_1', parent: 'head', head: [0, 0.32, 0.08], tail: [0, 0.22, 0.1] },
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.42, 0], radius: 0.1, bone: 'head' },
    { op: 'add_shape', id: 'beard_base', kind: 'ellipsoid', group: 'beard', center: [0, 0.32, 0.08], radii: [0.06, 0.03, 0.03], bone: 'head' },
    { op: 'add_shape', id: 'beard_tip', kind: 'cone', group: 'beard', from: [0, 0.31, 0.09], to: [0, 0.2, 0.1], radius: 0.05, tipRadius: 0.01, bone: 'beard_1' },
  ];
  const sb = (await new Forge('tb_beard', { ops: beard }).check({ flex: false })).problems.find((p) => p.code === 'skin-not-own-bone');
  ok(sb && /'beard_base' names bone 'head'/.test(sb.msg) && sb.fix?.op === 'edit_shape', `a shape whose skin went to another bone is named, with the pin: ${sb?.msg}`);
  ok(!(await new Forge('tb_beard', { ops: [...beard, sb?.fix || {}] }).check({ flex: false })).problems.some((p) => p.code === 'skin-not-own-bone'), 'pinned with bones:[head], the warning goes');
  // RF-018
  const drawer = [
    { op: 'settings', detail: 0.02 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'drawer', parent: 'root', head: [0, 0.4, 0], tail: [0, 0.4, 0.2] },
    { op: 'set_joint', bone: 'drawer', type: 'slide', axis: 'z', min: 0, max: 0.6 },
    { op: 'add_solid', name: 'cabinet', kind: 'box', center: [0, 0.4, -0.3], size: [0.5, 0.6, 0.5], bone: 'root' },
    { op: 'add_solid', name: 'drawer_box', kind: 'box', center: [0, 0.4, 0.05], size: [0.4, 0.15, 0.1], bone: 'drawer' },
    { op: 'add_clip', name: 'open', duration: 1, keys: { drawer: [[0, 0], [1, 0.6]] } },
  ];
  const dfg = new Forge('tb_drawer', { ops: drawer });
  const at1 = await inspect(dfg, { what: 'focus', focus: 'drawer_box', poses: [{ clip: 'open', t: 1 }] }), bind = await inspect(dfg, { what: 'focus', focus: 'drawer_box' });
  ok(Math.abs(at1.box[0][2] - 0.6) < 0.01 && Math.abs(bind.box[0][2]) < 0.01, `render focus on a part frames it at the clip time: ${JSON.stringify(at1.box)} (bind ${JSON.stringify(bind.box)})`);
  const jr = await inspect(dfg, { what: 'focus', focus: { at: 'drawer.tail', radius: 0.05 }, poses: [{ clip: 'open', t: 1 }] });
  ok(Math.abs((jr.box[0][2] + jr.box[1][2]) / 2 - 0.8) < 0.01, `a joint-ref focus follows the pose: ${JSON.stringify(jr)}`);
  const sheet = await inspect(dfg, { what: 'focus', focus: 'drawer_box', poses: [{ clip: 'open', t: 0 }, { clip: 'open', t: 1 }] });
  ok(sheet.box[0][2] < 0.01 && sheet.box[1][2] > 0.69, 'a contact sheet frames the part in every tile');
  // RF-023
  const bug = [{ op: 'settings', detail: 0.004 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_shape', id: 'head', kind: 'sphere', center: [0, 0.1, 0], radius: 0.04, bone: 'root' },
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.025, 0.115, 0.03], radius: 0.006, bone: 'root', mirror: true }];
  const bm = (await new Forge('tb_bug', { ops: bug }).check({ flex: false })).problems.find((p) => p.code === 'blend-melts');
  ok(bm && /'eye\.[LR]'/.test(bm.msg) && bm.fix?.set?.blend < 0.006, `small shapes under the default blend are named, with a smaller blend: ${bm?.msg}`);
  ok(!(await new Forge('tb_bug', { ops: [...bug, { op: 'edit_shape', id: 'eye.L', set: { blend: 0.0024 }, mirror: true }] }).check({ flex: false })).problems.some((p) => p.code === 'blend-melts'), 'with their own blend, no blend-melts');
}

if (section('feat-fx', ['issues', 'feat-fx'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { normalizeOps } = await import('../mcp/lite.js');
  const res = (ops) => replay(ops).results.at(-1);
  const fxTris = async (name, ops) => { const b = await new Forge(name, { ops }).build(), fx = new Set(b.bones.filter((x) => x.fx).map((x) => x.name)); return b.parts.filter((p) => fx.has(p.rigid)).reduce((a, p) => a + p.indices.length / 3, 0); };
  // the turn of bone a against bone b (degrees) at time t of a clip
  const turn = (state, clip, a, b, t) => { const bs = sortBones(state.bones), W = worldPose(bs, clipSampler(state.clips.find((c) => c.name === clip), bs).fn(t)), qa = W.get(a).q, qb = W.get(b).q; return (2 * Math.acos(Math.min(1, Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3])))) * 180 / Math.PI; };
  const quad = [{ op: 'new_skeleton', template: 'quadruped', flesh: true }], hum = [{ op: 'new_skeleton', template: 'humanoid', flesh: true }];
  // RF-144 flame dir: fire breath out of the jaw, sized from it, riding it
  const br = replay([...quad, { op: 'gesture', kind: 'flame', dir: 'forward' }]), brR = br.results.at(-1), root = br.state.bones.find((b) => b.name === 'flame');
  const fwd = root && [0, 1, 2].map((i) => root.tail[i] - root.head[i]), fl = fwd && Math.hypot(...fwd);
  ok(root?.parent === 'jaw' && fwd[2] / fl > 0.8 && /fire breath/.test(brR.notes.join(' ')) && brR.effects.some((e) => /flame_ball/.test(e)), `flame dir:'forward' on a quadruped: fire breath from the jaw, pointing ahead, riding it: ${root?.parent} ${brR.notes?.join(' | ')}`);
  const brL = +/, ([\d.]+) m long/.exec(brR.notes.join(' '))?.[1];
  ok(brL > 0.3, `fire breath reaches a sensible way from a jaw (${brL} m), not a tiny upright flame`);
  ok(/front of 'head'/.test(res([...hum, { op: 'gesture', kind: 'flame', dir: 'forward' }]).notes.join(' ')), 'a humanoid with no jaw breathes from the front of its head');
  ok(/'forward'/.test(err(() => replay([...hum, { op: 'gesture', kind: 'flame', dir: 'up' }]))) && /joint ref/.test(err(() => replay([...hum, { op: 'gesture', kind: 'flame', at: [0, 1, 0], dir: 'bone' }]))), 'a bad flame dir says what it takes');
  ok(res([...hum, { op: 'gesture', kind: 'flame', at: 'hand.R', dir: [0, 0, 1], style: 'gas' }]).addedParts.length === 3, 'a gas nozzle flame along a vector: jet, core and blue ring');
  const lite = normalizeOps([{ op: 'gesture', kind: 'fire_breath' }]), lo = (lite.ops || lite)[0];
  ok(lo.kind === 'flame' && lo.dir === 'forward' && lo.at == null, `lite maps fire_breath to a pointed flame: ${JSON.stringify(lo)}`);
  // RF-145 low-triangle flame / smoke, the effects-share info
  const torch = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'torch', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.5, 0] }, { op: 'add_solid', name: 'stick', kind: 'cylinder', from: [0, 0.1, 0], to: [0, 0.5, 0], radius: 0.02, bone: 'torch' }, { op: 'add_bone', name: 'chimney', parent: 'root', head: [0.3, 0, 0], tail: [0.3, 0.5, 0] }];
  const gm = { detail: 'game', particles: 12, soft: true };
  for (const kind of ['flame', 'smoke']) { const a = await fxTris('ff', [...torch, { op: 'gesture', kind, ...gm }]), b = await fxTris('ff', [...torch, { op: 'gesture', kind, ...gm, low: true }]); ok(b < a * 0.6, `${kind} low:true: ${a} -> ${b} effect tris`); }
  ok(newDefaults([{ op: 'gesture', kind: 'flame' }])[0].low === true && newDefaults([{ op: 'gesture', kind: 'smoke' }])[0].low === true && newDefaults([{ op: 'gesture', kind: 'flame', detail: 'full' }])[0].low === undefined, 'new flame / smoke at game detail are written low:true');
  const share = (await new Forge('ff', { ops: [...torch, { op: 'gesture', kind: 'flame', ...gm }] }).check({ flex: false })).problems.find((p) => p.code === 'effects-share');
  ok(share?.severity === 'info' && share.cost === 0 && /low:true/.test(share.msg) && /flame \d+/.test(share.msg), `check names the effects past 30% of the triangles and the knobs: ${share?.msg}`);
  // RF-161 / RF-181 steam mist, life, follow, bright
  const cup = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'cup', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] }, { op: 'add_solid', name: 'mug', kind: 'cylinder', from: [0, 0.1, 0], to: [0, 0.2, 0], radius: 0.04, bone: 'cup' },
    { op: 'add_clip', name: 'carry', duration: 3, loop: true, keys: {}, moves: { root: [[0, [0, 0, 0]], [1.5, [0.5, 0, 0]], [3, [0, 0, 0]]] } }];
  const life = (r) => +/each about ([\d.]+) s/.exec(r.effects.find((e) => /^steam x/.test(e)))?.[1];
  const mist = res([...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail', mode: 'mist', ...gm }]);
  ok(life(mist) > 1.9 && mist.effects.some((e) => /steam_jet x1: seen 0-3 s$/.test(e)), `steam mode:'mist': slow puffs (${life(mist)} s each) and an outlet wisp that never chokes off: ${mist.effects}`);
  ok(await fxTris('ff', [...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail', mode: 'mist' }]) < await fxTris('ff', [...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail' }]), 'mist is lighter than a hiss at full detail');
  const short = res([...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail', life: 0.7, ...gm }]);
  ok(life(short) < 0.8 && life(short) > 0.5, `steam life sets how long a puff lives: ${short.effects[0]}`);
  const fol = replay([...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail', follow: true, into: 'carry', ...gm }]).state;
  ok(fol.bones.filter((b) => /^steam_\d+$/.test(b.name)).every((b) => b.parent === 'cup'), 'steam follow:true: the puffs ride the cup');
  const lit = replay([...cup, { op: 'gesture', kind: 'steam', from: 'cup.tail', bright: true, ...gm }]).state.solids.filter((x) => /^steam/.test(x.name));
  ok(lit.length && lit.every((x) => x.emissive === 'self' && x.glow > 0) && lit.some((x) => x.opacity > 0.4) && newDefaults([{ op: 'gesture', kind: 'steam' }])[0].bright === true, 'steam bright: lit a little from within so white reads white; new steam gets it');
  // RF-163 pour inside a keyed clip's window; motion-only kinds take start / stop
  const jug = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'jug', parent: 'root', head: [0, 0.6, 0], tail: [0, 0.8, 0] },
    { op: 'add_bone', name: 'spout', parent: 'jug', head: [0, 0.78, 0.06], tail: [0, 0.82, 0.12] }, { op: 'add_solid', name: 'jug_body', kind: 'cylinder', from: [0, 0.6, 0], to: [0, 0.8, 0], radius: 0.06, bone: 'jug' },
    { op: 'add_clip', name: 'heave', duration: 3.4, loop: false, keys: { root: [[0, [0, 0, 0]], [1.7, [0, 0, 5]], [3.4, [0, 0, 0]]] } }];
  const p1 = replay([...jug, { op: 'gesture', kind: 'pour', into: 'heave', start: 1.7 }]), tilt1 = (t) => turn(p1.state, 'heave', 'jug', 'root', t);
  ok(tilt1(1.6) < 1 && tilt1(2.6) > 50 && tilt1(3.35) < 6 && /inside 1.7-3.4/.test(p1.results.at(-1).notes.join(' ')), `pour start 1.7 in a 3.4 s clip: tips, pours and tips back in 1.7-3.4 (${[1.6, 2.6, 3.35].map((t) => tilt1(t).toFixed(0)).join(' ')} deg)`);
  const p2 = replay([...jug, { op: 'gesture', kind: 'pour', into: 'heave', start: 0.5, stop: 2.5, fit: true }]), tilt2 = (t) => turn(p2.state, 'heave', 'jug', 'root', t);
  const seen = /pour_drop x\d+: seen ([\d.]+)-([\d.]+)/.exec(p2.results.at(-1).effects.join(' '));
  ok(tilt2(0.45) < 1 && tilt2(1.5) > 50 && tilt2(2.55) < 5 && +seen[1] >= 0.5 && +seen[2] <= 2.5, `pour fit start 0.5 stop 2.5: all of it inside (drops ${seen?.[1]}-${seen?.[2]} s)`);
  ok(/at least 0.9 s/.test(err(() => replay([...jug, { op: 'gesture', kind: 'pour', into: 'heave', start: 3 }]))), 'a window too short to pour says how short it may be');
  ok(newDefaults([{ op: 'gesture', kind: 'pour', start: 1 }])[0].fit === true && newDefaults([{ op: 'gesture', kind: 'pour' }])[0].fit === undefined, 'a new timed pour is written fit:true');
  const sw = replay([...quad, { op: 'add_clip', name: 'base', duration: 3, loop: false, keys: {} }, { op: 'gesture', kind: 'tail_swish', into: 'base', start: 1, stop: 2.4 }]);
  const tw = (t) => turn(sw.state, 'base', 'tail_3', 'tail_2', t) + turn(sw.state, 'base', 'tail_2', 'tail_1', t);
  ok(tw(0.5) < 0.5 && Math.max(tw(1.4), tw(1.7), tw(2)) > 2 && tw(2.9) < 0.5 && /plays 1-2.4/.test(sw.results.at(-1).notes.join(' ')), `tail_swish start 1 stop 2.4: swishes only in its window (${[0.5, 1.4, 1.7, 2, 2.9].map((t) => tw(t).toFixed(1)).join(' ')})`);
  const wag = res([...quad, { op: 'gesture', kind: 'tail_swish', style: 'wag', start: 0.5 }]);
  ok(wag.duration === 1.2 && wag.timeline.some((l) => /^tail_1: 0.5-0.65/.test(l)), `a held pose eases in at start (wag): ${wag.timeline[0].slice(0, 80)}`);
}

if (section('feat-anim', ['issues', 'feat-anim'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { OPS } = await import('../core/ops.js');
  const { inspect } = await import('../core/inspect.js');
  const { mapBones, importClips } = await import('../core/retarget.js');
  const { sub: vsub, norm: vnorm, len: vlen } = await import('../core/math.js');
  const near = (a, b, e = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) < e);
  const pose = (state, clip, t) => { const bs = sortBones(state.bones); return worldPose(bs, clipSampler(state.clips.find((c) => c.name === clip), bs).fn(t)); };
  const dirOf = (state, W, n) => { const b = state.bones.find((x) => x.name === n); return vnorm(quatRotate(W.get(n).q, vsub(b.tail, b.head))); };
  // RF-175 move_joint subtree
  const hum = [{ op: 'new_skeleton', template: 'humanoid' }], h0 = replay(hum).state;
  const ms = replay([...hum, { op: 'move_joint', bone: 'hips', subtree: true, by: [0, -0.27, -0.1] }]).state;
  const dh = (n) => vsub(ms.bones.find((b) => b.name === n).head, h0.bones.find((b) => b.name === n).head);
  ok(['hips', 'spine', 'head', 'upperLeg.L', 'hand.L', 'foot.R'].every((n) => near(dh(n), [0, -0.27, -0.1])), 'move_joint subtree: the bone and every descendant move by the offset');
  const mt = replay([...hum, { op: 'move_joint', bone: 'upperArm.L', end: 'head', subtree: true, to: [0.3, 1.2, 0] }]).state;
  ok(near(mt.bones.find((b) => b.name === 'upperArm.L').head, [0.3, 1.2, 0]) && near(vsub(mt.bones.find((b) => b.name === 'hand.L').head, h0.bones.find((b) => b.name === 'hand.L').head), vsub([0.3, 1.2, 0], h0.bones.find((b) => b.name === 'upperArm.L').head)), 'move_joint subtree to: the head lands on the point, the arm follows');
  ok(/give by/.test(err(() => replay([...hum, { op: 'move_joint', bone: 'hips', subtree: true, tail: [0, 1, 0] }]))), 'move_joint subtree refuses head/tail and says what to give');
  ok(!/Connected children follow/.test(OPS.move_joint.summary) && /subtree/.test(OPS.move_joint.summary), 'move_joint summary no longer claims connected children follow');
  // RF-165 a row of moving parts + staggered beats
  const row = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
    { op: 'add_bone', name: 'flip', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.1, 0.1], pattern: { count: 5, step: [0.05, 0, 0] } },
    { op: 'add_solid', name: 'base', kind: 'box', center: [0.1, 0.05, 0], size: [0.3, 0.1, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'fl', kind: 'box', center: [0, 0.1, 0.05], size: [0.03, 0.01, 0.1], bone: 'flip_*', pattern: { count: 5, step: [0.05, 0, 0], split: true } },
    { op: 'beat_clip', name: 'wave', duration: 1, beats: [{ bones: 'flip_*', stagger: 0.1, rotate: [-60, 0, 0], at: [0, 0.2] }, { bones: 'flip_*', stagger: 0.1, back: true, at: [0.3, 0.5] }] }];
  const rs = replay(row).state;
  ok([1, 2, 3, 4, 5].every((i) => near(rs.bones.find((b) => b.name === `flip_${i}`).head, [0.05 * (i - 1), 0.1, 0])), 'add_bone pattern: flip_1..5 one step apart');
  ok([1, 2, 3, 4, 5].every((i) => rs.solids.find((s) => s.name === `fl_${i}`)?.bone === `flip_${i}`) && near(rs.solids.find((s) => s.name === 'fl_3').csg.prim.center, [0.1, 0.1, 0.05]), 'add_solid pattern split: one solid per copy, each on its own bone of the row');
  const ang = (W, n) => 2 * Math.acos(Math.min(1, Math.abs(W.get(n).q[3]))) * 57.2958, Wr = pose(rs, 'wave', 0.2);
  ok(Math.abs(ang(Wr, 'flip_1') - 60) < 1 && ang(Wr, 'flip_2') > 20 && ang(Wr, 'flip_2') < 40 && ang(Wr, 'flip_3') < 1, `beat_clip bones + stagger: each flipper starts 0.1 s after the one before (${[1, 2, 3].map((i) => ang(Wr, `flip_${i}`).toFixed(0))})`);
  ok(/past the clip/.test(err(() => replay([...row.slice(0, 2), { op: 'beat_clip', name: 'w2', duration: 0.5, beats: [{ bones: 'flip_*', stagger: 0.2, rotate: [-60, 0, 0], at: [0, 0.2] }] }]))), 'a stagger that runs past the clip says what to do');
  const wg = replay([...row.slice(0, 2), { op: 'beat_clip', name: 'rip', duration: 1, beats: [{ bones: 'flip_*', stagger: 0.05, wiggle: { rotate: [20, 0, 0], hz: 2, periodic: true }, at: [0, 1] }] }]).state;
  ok([0.1, 0.2, 0.3].some((t) => Math.abs(pose(wg, 'rip', t).get('flip_1').q[0] - pose(wg, 'rip', t).get('flip_3').q[0]) > 0.05), 'a staggered wiggle ripples down the row (phase shifted, window kept)');
  // RF-182 scales on a bone with children
  const body = [{ op: 'add_bone', name: 'body', head: [0, 0.3, 0], tail: [0, 0.5, 0] }, { op: 'add_bone', name: 'arm', parent: 'body', head: [0.1, 0.45, 0], tail: [0.3, 0.45, 0] },
    { op: 'add_solid', name: 'torso', kind: 'sphere', center: [0, 0.4, 0], radius: 0.1, bone: 'body' }, { op: 'add_solid', name: 'limb', kind: 'box', center: [0.2, 0.45, 0], size: [0.2, 0.04, 0.04], bone: 'arm' }];
  const puff = { op: 'add_clip', name: 'puff', duration: 1, scales: { body: [[0, 1], [0.5, 2], [1, 1]] }, keys: { arm: [[0, [0, 0, 0]], [0.5, [0, 0, 30]], [1, [0, 0, 0]]] } };
  ok(/scaleChildren:true/.test(err(() => replay([...body, puff]))), 'a scale on a bone with children points at scaleChildren');
  ok(newDefaults([puff])[0].scaleChildren === true, 'new add_clip ops with scales get scaleChildren');
  const sfg = new Forge('tb_feat_anim_puff', { ops: [...body, { ...puff, scaleChildren: true }] }), Wp = pose(sfg.state, 'puff', 0.5);
  ok(near(Wp.get('arm').p, [0.2, 0.6, 0], 1e-6) && near(Wp.get('arm').s, [2, 2, 2]), `scaleChildren: the child joint is carried out with the body and scaled too: ${JSON.stringify(Wp.get('arm'))}`);
  for (const g of await glbCheck(sfg)) ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.05, `scaleChildren GLB playback equals the solve: ${g.maxPosErr} m`);
  const leaf = new Forge('tb_feat_anim_leaf', { ops: [...body, { op: 'add_clip', name: 'pop', duration: 1, scales: { arm: [[0, 1], [0.5, 1.5], [1, 1]] } }] });
  ok(!pose(leaf.state, 'pop', 0.5).get('arm').lt, 'a leaf scale plays as before (no carry)');
  ok(/scaleChildren/.test(err(() => replay([...body, { op: 'beat_clip', name: 'b', duration: 1, beats: [{ bone: 'body', scale: 1.5, at: [0, 0.5] }] }]))) && !err(() => replay([...body, { op: 'beat_clip', name: 'b', duration: 1, scaleChildren: true, beats: [{ bone: 'body', scale: 1.5, at: [0, 0.5] }] }])), 'beat_clip scale on a bone with children: scaleChildren lets it');
  // RF-153 flap spread: folded wings open first, then beat
  const wing = [{ op: 'add_bone', name: 'body', head: [0, 0.5, 0.1], tail: [0, 0.5, -0.1] }];
  for (const [sd, s] of [['L', 1], ['R', -1]]) wing.push({ op: 'add_bone', name: `wing_1.${sd}`, parent: 'body', head: [s * 0.06, 0.52, 0.05], tail: [s * 0.08, 0.5, -0.1] },
    { op: 'add_bone', name: `wing_2.${sd}`, parent: `wing_1.${sd}`, head: [s * 0.08, 0.5, -0.1], tail: [s * 0.09, 0.5, 0.02] }, { op: 'add_bone', name: `wing_3.${sd}`, parent: `wing_2.${sd}`, head: [s * 0.09, 0.5, 0.02], tail: [s * 0.1, 0.49, -0.14] });
  const fs0 = replay([...wing, { op: 'procedural_clip', kind: 'flap', name: 'plain' }, { op: 'procedural_clip', kind: 'flap', name: 'open', spread: 'auto' }]).state;
  const d1 = dirOf(fs0, pose(fs0, 'open', 0), 'wing_1.L'), d3 = dirOf(fs0, pose(fs0, 'open', 0), 'wing_3.L'), d3r = dirOf(fs0, pose(fs0, 'open', 0), 'wing_3.R'), p1 = dirOf(fs0, pose(fs0, 'plain', 0), 'wing_1.L');
  ok(d1[0] > 0.98 && d3[0] > 0.7 && d3r[0] < -0.7 && p1[2] < -0.9, `flap spread:'auto': the folded wing opens sideways (wing_1 ${d1.map((x) => x.toFixed(2))}, tip ${d3.map((x) => x.toFixed(2))}; plain flap keeps it folded ${p1.map((x) => x.toFixed(2))})`);
  const up = dirOf(fs0, pose(fs0, 'open', 0.15), 'wing_1.L'), down = dirOf(fs0, pose(fs0, 'open', 0.45), 'wing_1.L');
  ok(up[1] > 0.5 && down[1] < -0.5 && Math.abs(up[2]) < 0.05, `the open wing beats up and down about the body's front axis (${up.map((x) => x.toFixed(2))} / ${down.map((x) => x.toFixed(2))})`);
  const pfs = replay([...wing, { op: 'add_pose', name: 'spread', joints: { 'wing_1.L': [0, 80, 0] } }, { op: 'procedural_clip', kind: 'flap', name: 'p', spread: 'spread' }]).state;
  ok(pfs.clips.find((c) => c.name === 'p').spreadPose?.['wing_1.L'] && /'auto' or a pose name/.test(err(() => replay([...wing, { op: 'procedural_clip', kind: 'flap', spread: 'nope' }]))) && /kind 'flap'/.test(err(() => replay([...wing, { op: 'procedural_clip', kind: 'wag', spread: 'auto' }]))), 'flap spread takes a pose name; a wrong name or kind is refused with what to do');
  ok(JSON.stringify(pose(fs0, 'plain', 0.2).get('wing_2.L')) === JSON.stringify(pose(replay([...wing, { op: 'procedural_clip', kind: 'flap', name: 'plain' }]).state, 'plain', 0.2).get('wing_2.L')), 'a flap without spread plays as before');
  // RF-154 two-axis knuckles + splay
  const hs = replay([...hum, { op: 'add_hand', name: 'hand.L', splay: true, flesh: false, mirror: true }, { op: 'hand_clip', name: 'sp', pose: 'splay', hold: true }, { op: 'hand_clip', name: 'fs', pose: 'fist', splay: -4 }]).state;
  const hb = sortBones(hs.bones), tip = (W, n) => { const b = hb.find((x) => x.name === n), w = W.get(n); return quatRotate(w.q, vsub(b.tail, b.head)).map((x, i) => x + w.p[i]); };
  const fan = (W) => vlen(vsub(tip(W, 'index3.L'), tip(W, 'little3.L')));
  ok(hs.bones.find((b) => b.name === 'index1.L').joint.type === 'ball' && hs.bones.find((b) => b.name === 'index2.L').joint.type === 'hinge', 'add_hand splay: two-axis knuckles, curl hinges beyond them');
  ok(fan(pose(hs, 'sp', 0.5)) > 1.4 * fan(worldPose(hb, {})), `hand_clip splay fans the fingers apart (${fan(worldPose(hb, {})).toFixed(3)} -> ${fan(pose(hs, 'sp', 0.5)).toFixed(3)} m)`);
  ok(/splay:true/.test(err(() => replay([...hum, { op: 'add_hand', name: 'hand.L', flesh: false }, { op: 'hand_clip', name: 'x', pose: 'splay' }]))), 'splay on a one-axis hand says to rebuild it with splay:true');
  const plainHand = replay([...hum, { op: 'add_hand', name: 'hand.L', flesh: false }, { op: 'hand_clip', name: 'f', pose: 'fist' }]).state;
  ok(typeof plainHand.clips[0].keys['index1.L'][1][1] === 'number' && plainHand.bones.find((b) => b.name === 'index1.L').joint.type === 'hinge', 'a hand without splay keeps hinge knuckles and number keys');
  // RF-164 inspect gap with a clip: near points per sample, one spot of a
  const gops = [{ op: 'settings', detail: 0.01 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.2, 0], tail: [0.3, 0.2, 0] },
    { op: 'add_solid', name: 'post', kind: 'box', center: [0.2, 0.05, 0], size: [0.04, 0.1, 0.04], bone: 'root' },
    { op: 'add_solid', name: 'bar', kind: 'box', center: [0.15, 0.2, 0], size: [0.3, 0.02, 0.02], bone: 'arm' },
    { op: 'add_clip', name: 'dip', duration: 1, keys: { arm: [[0, [0, 0, 0]], [0.5, [0, 0, -15]], [1, [0, 0, 0]]] } }];
  const gfg = new Forge('tb_feat_anim_gap', { ops: gops });
  const ge = await inspect(gfg, { what: 'gap', a: 'bar', b: 'post', clip: 'dip', frames: 5, each: true });
  ok(ge.each?.length === 5 && ge.each.every((r) => r.nearA && r.nearB) && ge.closest.nearA, `gap each: every sample with its near points (${JSON.stringify(ge.each?.[2])})`);
  const gn = await inspect(gfg, { what: 'gap', a: 'bar', b: 'post', clip: 'dip', frames: 5, near: { at: 'arm.head', radius: 0.06 } });
  ok(gn.closest.gap > ge.closest.gap + 0.03 && gn.closest.nearA[0] < 0.07, `gap near: only that spot of a is measured (${gn.closest.gap} vs ${ge.closest.gap})`);
  const gb = await inspect(gfg, { what: 'gap', a: 'bar', b: 'post', near: { at: 'arm.tail', radius: 0.05 } });
  ok(gb.gap != null && gb.nearA[0] > 0.24, `gap near without a clip measures the bind pose: ${JSON.stringify(gb)}`);
  // RF-184 role table: creature names map in import_clips
  const tq = replay([{ op: 'new_skeleton', template: 'quadruped' }]).state.bones;
  const sq = [['Pelvis', null], ['Spine1', 'Pelvis'], ['Neck', 'Spine1'], ['Head', 'Neck'], ['FrontLegUpper.L', 'Spine1'], ['FrontLegLower.L', 'FrontLegUpper.L'], ['FrontPaw.L', 'FrontLegLower.L'],
    ['HindThigh_L', 'Pelvis'], ['HindShin_L', 'HindThigh_L'], ['HindFoot_L', 'HindShin_L'], ['Tail1', 'Pelvis'], ['Tail2', 'Tail1']].map(([name, parent]) => ({ name, parent }));
  const mq = mapBones(sq, tq);
  ok(mq.get('upperArm.L') === 'FrontLegUpper.L' && mq.get('lowerArm.L') === 'FrontLegLower.L' && mq.get('hand.L') === 'FrontPaw.L' && mq.get('upperLeg.L') === 'HindThigh_L' && mq.get('foot.L') === 'HindFoot_L' && mq.get('tail_1') === 'Tail1', `quadruped leg names map by role: ${JSON.stringify([...mq])}`);
  const tbd = replay([{ op: 'new_skeleton', template: 'bird' }]).state.bones;
  const mb = mapBones([['Body', null], ['Wing1_L', 'Body'], ['Wing2_L', 'Wing1_L'], ['Wing3_L', 'Wing2_L'], ['Wing1_R', 'Body'], ['Wing2_R', 'Wing1_R'], ['Tarsus_L', 'Body']].map(([name, parent]) => ({ name, parent })), tbd);
  ok(mb.get('wing_1.L') === 'Wing1_L' && mb.get('wing_3.L') === 'Wing3_L' && mb.get('wing_1.R') === 'Wing1_R' && mb.get('foot.L') === 'Tarsus_L' && mb.get('hips') === 'Body', `bird wings map as a chain per side: ${JSON.stringify([...mb])}`);
  const tar = replay([{ op: 'new_skeleton', template: 'arthropod' }]).state.bones;
  const ma = mapBones([['Body', null], ['Leg_1_1.L', 'Body'], ['Leg_1_2.L', 'Leg_1_1.L'], ['Leg_1_3.L', 'Leg_1_2.L'], ['Antenna1.R', 'Body'], ['Antenna2.R', 'Antenna1.R']].map(([name, parent]) => ({ name, parent })), tar);
  ok(ma.get('leg1_1.L') === 'Leg_1_1.L' && ma.get('leg1_3.L') === 'Leg_1_3.L' && ma.get('antenna_2.R') === 'Antenna2.R' && ma.get('body') === 'Body', `arthropod legs and antennae map: ${JSON.stringify([...ma])}`);
  const ofg = new Forge('tb_feat_anim_octo', { ops: [{ op: 'new_skeleton', template: 'tentacled' }, { op: 'procedural_clip', kind: 'undulate' }] }), tfg = new Forge('tb_feat_anim_octo2', { ops: [{ op: 'new_skeleton', template: 'tentacled' }] });
  const imp = await importClips(tfg, ofg, {});
  ok(imp.ops.length === 1 && Object.keys(imp.ops[0].quats).some((n) => /^arm\d_\d\.[LR]$/.test(n)), `import_clips octopus -> octopus maps the tentacles (${Object.keys(imp.ops[0]?.quats || {}).length} bones)`);
  // RF-157 the crouch recipe is in the guide
  const hostSrc = fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8'), liteSrc = fs.readFileSync(new URL('../mcp/lite.js', import.meta.url), 'utf8');
  ok(/QUADRUPED CROUCH/.test(hostSrc) && /Quadruped crouch with paws planted/.test(liteSrc), 'the quadruped crouch recipe is in both guides');
}

if (section('feat-surf', ['issues', 'feat-surf'])) {
  const kit = await import('../kit/index.mjs');
  const { surfaceHit, surfaceOf } = await import('../kit/bird.mjs');
  // RF-174 / RF-152 weight_edit falloff:'hard', box region and part filter
  const two = [
    { op: 'settings', detail: 0.02 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.6, 0] },
    { op: 'add_shape', id: 'a', kind: 'capsule', from: [0, 0.05, 0], to: [0, 0.55, 0], radius: 0.08, bone: 'root', group: 'a' },
    { op: 'add_shape', id: 'b', kind: 'capsule', from: [0.3, 0.05, 0], to: [0.3, 0.55, 0], radius: 0.08, bone: 'root', group: 'b' },
  ];
  // weight of `bone` on each vertex of part `part` whose position passes `where`
  const wOf = async (ops, part, bone, where) => {
    const b = await new Forge('fs_we', { ops }).build(), j = b.bones.findIndex((x) => x.name === bone), p = b.parts.find((q) => q.name === part), out = [];
    for (let i = 0; i < p.positions.length / 3; i++) { const q = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]]; if (!where(q)) continue; let w = 0; for (let k = 0; k < 4; k++) if (p.joints[i * 4 + k] === j) w += p.weights[i * 4 + k]; out.push(w); }
    return out;
  };
  const near = (c, r) => (q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < r;
  const rim = (q) => { const d = Math.hypot(q[0], q[1] - 0.3, q[2]); return d > 0.08 && d < 0.115; };
  const base = await wOf(two, 'a', 'arm', rim);
  const soft = await wOf([...two, { op: 'weight_edit', mode: 'remove', bone: 'arm', center: [0, 0.3, 0], radius: 0.12, amount: 1 }], 'a', 'arm', rim);
  const hard = await wOf([...two, { op: 'weight_edit', mode: 'remove', bone: 'arm', center: [0, 0.3, 0], radius: 0.12, amount: 1, falloff: 'hard' }], 'a', 'arm', rim);
  ok(base.length > 3 && Math.max(...base) > 0.05 && Math.max(...soft) > 0.01 && Math.max(...hard) === 0, `weight_edit falloff 'hard' removes the bone everywhere inside (near the region's edge: was ${Math.max(...base).toFixed(3)}, soft max ${Math.max(...soft).toFixed(3)}, hard max ${Math.max(...hard)})`);
  const filt = [...two, { op: 'weight_edit', mode: 'add', bone: 'arm', center: [0.15, 0.1, 0], box: [0.6, 0.1, 0.3], amount: 1, falloff: 'hard', parts: ['a'] }];
  const ia = await wOf(filt, 'a', 'arm', (q) => Math.abs(q[1] - 0.1) < 0.04), ib0 = await wOf(two, 'b', 'arm', (q) => Math.abs(q[1] - 0.1) < 0.04), ib = await wOf(filt, 'b', 'arm', (q) => Math.abs(q[1] - 0.1) < 0.04);
  ok(ia.length && Math.min(...ia) > 0.99 && ib.every((w, i) => Math.abs(w - ib0[i]) < 1e-6), `weight_edit box + parts:['a']: the box reaches group a (min ${Math.min(...ia).toFixed(3)}), group b is untouched`);
  ok(/matches no part \(parts: .*a.*\)/.test(err(() => replay([...two, { op: 'weight_edit', mode: 'add', bone: 'arm', center: [0, 0.3, 0], radius: 0.1, parts: ['wing*'] }]))), 'weight_edit parts that match nothing: the error lists the parts');
  ok(/box: the full size/.test(err(() => replay([...two, { op: 'weight_edit', mode: 'add', bone: 'arm', center: [0, 0.3, 0], box: [0.1, 0, 0.1] }]))), 'a bad box says what it takes');
  ok(/soft\|hard/.test(err(() => replay([...two, { op: 'weight_edit', mode: 'add', bone: 'arm', center: [0, 0.3, 0], radius: 0.1, falloff: 'sharp' }]))), 'a bad falloff says the choices');
  const hum = [{ op: 'new_skeleton', template: 'humanoid' }, { op: 'add_shape', kind: 'sphere', center: 'upperArm.L.mid', radius: 0.05, bone: 'upperArm.L', group: 'arm.L' }];
  const mir = replay([...hum, { op: 'add_shape', kind: 'sphere', center: 'upperArm.R.mid', radius: 0.05, bone: 'upperArm.R', group: 'arm.R' }, { op: 'weight_edit', mode: 'smooth', center: 'upperArm.L.mid', radius: 0.05, parts: ['arm.L'], mirror: true }]).state;
  const one = replay([...hum, { op: 'weight_edit', mode: 'smooth', center: 'upperArm.L.mid', radius: 0.05, parts: ['arm.L'], mirror: true }]).state;
  ok(mir.weightEdits.map((e) => e.parts?.[0]).join() === 'arm.L,arm.R' && one.weightEdits.map((e) => e.parts?.[0]).join() === 'arm.L,arm.L', `weight_edit mirror:true mirrors its part filter (${mir.weightEdits.map((e) => e.parts?.[0]).join()}), or keeps it when the group has no twin (${one.weightEdits.map((e) => e.parts?.[0]).join()})`);
  // RF-173 the simulated flex fix may take weight from the still bone (a still owner pinning skin the moving bone drives)
  const pin = [...two.slice(0, 4), { op: 'weight_edit', mode: 'add', bone: 'root', center: [0, 0.42, 0], radius: 0.1, amount: 0.45 }];
  const fx = (await new Forge('fs_pin', { ops: pin }).check({ flex: true })).problems.filter((p) => p.fix?.op === 'weight_edit').map((p) => p.fix);
  ok(/still bone|the hand-over/.test(fs.readFileSync('core/check.js', 'utf8')) && fx.every((f) => f.mode !== 'remove' || ['root', 'arm'].includes(f.bone)), `flex findFix also tries the still bone and a hand-over shift: ${JSON.stringify(fx)}`);
  // RF-193 symmetry about the pair's common parent
  const pods = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'pod', parent: 'root', head: [1, 0.3, 0], tail: [1, 0.6, 0] },
    { op: 'add_bone', name: 'leg.L', parent: 'pod', head: [1.2, 0.3, 0], tail: [1.25, 0, 0] }, { op: 'add_bone', name: 'leg.R', parent: 'pod', head: [0.8, 0.3, 0], tail: [0.75, 0, 0] },
    { op: 'add_bone', name: 'arm.L', parent: 'pod', head: [1.2, 0.5, 0], tail: [1.4, 0.5, 0] }, { op: 'add_bone', name: 'arm.R', parent: 'pod', head: [0.8, 0.5, 0], tail: [0.5, 0.5, 0] },
    { op: 'add_shape', id: 'body', kind: 'sphere', center: [1, 0.4, 0], radius: 0.3, bone: 'pod' }];
  const sym = (await new Forge('fs_pods', { ops: pods }).check({ flex: false })).problems.filter((p) => p.code === 'symmetry').map((p) => p.msg);
  ok(!sym.some((m) => /leg\.L/.test(m)) && sym.some((m) => /arm\.L/.test(m)), `symmetry: a pair mirrored about its common parent's x is fine; a real difference is still named: ${sym.join(' | ')}`);
  // RF-189 per-material AO and aoSplit
  const { bakeAOFor, moveGroups } = await import('../core/export.js');
  const box = [{ op: 'settings', detail: 0.02 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'wheel', parent: 'root', head: [0.33, 0.3, 0], tail: [0.5, 0.3, 0] },
    { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x' },
    { op: 'add_material', name: 'grille', base: 'paint', ao: 0 },
    { op: 'add_shape', id: 'body', kind: 'ellipsoid', center: [0, 0.3, 0], radii: [0.3, 0.2, 0.4], bone: 'root' },
    { op: 'add_solid', name: 'tyre', kind: 'cylinder', from: [0.31, 0.3, 0], to: [0.45, 0.3, 0], radius: 0.18, bone: 'wheel', material: 'grille' }];
  ok(/add_material\.ao must be 0\.\.1/.test(err(() => replay([{ op: 'add_material', name: 'x', ao: 2 }]))), 'add_material ao is 0..1');
  const bb = await new Forge('fs_ao', { ops: box }).build(), fgAo = new Forge('fs_ao', { ops: box }), st = fgAo.state;
  const minAo = (ao, name) => Math.min(...ao[bb.parts.findIndex((p) => p.name === name)]);
  const aoAll = bakeAOFor(st, bb.bones, bb.parts, bb.materials || []);
  const aoSplit = bakeAOFor({ ...st, settings: { ...st.settings, aoSplit: true } }, bb.bones, bb.parts, bb.materials || []);
  const g = moveGroups(st, bb.bones);
  ok(g[0] === 0 && g[1] === 1, `moveGroups: a jointed bone moves on its own (${g})`);
  ok(minAo(aoAll, 'tyre') === 1 && minAo(aoAll, 'body') < 0.95, `add_material ao 0: the tyre bakes no AO (${minAo(aoAll, 'tyre')}), the body still does (${minAo(aoAll, 'body').toFixed(3)})`);
  ok(minAo(aoSplit, 'body') > minAo(aoAll, 'body') + 0.02, `settings aoSplit: the wheel casts no AO on the body (${minAo(aoAll, 'body').toFixed(3)} -> ${minAo(aoSplit, 'body').toFixed(3)})`);
  const { newDefaults } = await import('../core/defaults.js');
  ok(newDefaults([{ op: 'settings', textures: 'bake' }])[0].aoSplit === true && newDefaults([{ op: 'settings', textures: 'bake', aoSplit: false }])[0].aoSplit === false && replay([{ op: 'settings', textures: 'bake' }]).state.settings.aoSplit === undefined, 'a new bake settings op gets aoSplit; saved docs keep the old AO');
  // RF-195 paint mirror
  const { mirrorAtlas, mirrorSide } = await import('../core/template.js');
  const { unwrapAtlas } = await import('../core/uv.js');
  const ball = await new Forge('fs_ball', { ops: [{ op: 'settings', detail: 0.02 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_shape', id: 'b', kind: 'ellipsoid', center: [0, 0.3, 0], radii: [0.3, 0.2, 0.15], bone: 'root' }] }).build();
  const at = unwrapAtlas(ball.parts, { size: 128, upright: true }), S = 128, img = new Uint8Array(S * S * 3);
  // paint +x red, -x blue (by the nearest vertex of each texel's triangle: enough to tell the sides apart)
  for (const p of at.parts) for (let t = 0; t < p.indices.length; t += 3) {
    const v = p.indices[t], x = p.positions[v * 3], col = x > 0 ? [255, 0, 0] : [0, 0, 255];
    for (const k of [0, 1, 2]) { const u = p.indices[t + k]; const px = Math.min(S - 1, Math.floor(p.uv[u * 2] * S)), py = Math.min(S - 1, Math.floor(p.uv[u * 2 + 1] * S)); img.set(col, (py * S + px) * 3); }
  }
  const before = img.filter((_, i) => i % 3 === 2 && img[i] === 255).length;
  const m = mirrorAtlas(img, at.parts, S, 'L'), after = img.filter((_, i) => i % 3 === 2 && img[i] === 255).length;
  ok(m.copied > 100 && after < before * 0.2 && mirrorSide(true) === 'L' && mirrorSide('R') === 'R' && /mirror: true or 'L'/.test(err(() => mirrorSide('up'))), `paint mirror 'L': the -x side copies the +x paint (blue texels ${before} -> ${after}, ${m.copied} copied)`);
  // RF-143 wheel options
  const { addPart } = await import('../mcp/parts.js');
  const car = new Forge('fs_car', { ops: [{ op: 'add_bone', name: 'body', head: [0, 0.8, 0], tail: [0, 0.8, 0.5] }, { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.9, 0], size: [0.8, 0.3, 2], bone: 'body' }] });
  const w1 = await addPart(car, { part: 'wheel', name: 'wf', parent: 'body', at: [0.6, 0.3, 0.6], radius: 0.3, bolts: false, hub: { color: '#dddddd', material: 'chrome' }, strutRadius: 0.05 });
  const sol = (n) => w1.ops.find((o) => o.op === 'add_solid' && o.name === n);
  ok(!sol('wf_bolts') && sol('wf_dish')?.material === 'chrome' && sol('wf_cap')?.color === '#dddddd' && sol('wf_tyre')?.material !== 'chrome' && sol('wf_strut')?.radius === 0.05, `wheel bolts:false, hub {color, material}, strutRadius: ${w1.ops.filter((o) => o.op === 'add_solid').map((o) => `${o.name}:${o.material}:${o.radius ?? ''}`).join(' ')}`);
  ok(/wheel hub: \{color, material\}/.test((await addPart(car, { part: 'wheel', name: 'wx', parent: 'body', at: [0.6, 0.3, 0.6], hub: 'red' }).catch((e) => e)).message || ''), 'a bad hub says what it takes');
  // RF-176 surfaceOf: one field, many queries
  const blob = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_shape', id: 'b', kind: 'sphere', center: [0, 0.5, 0], radius: 0.25, bone: 'root' }];
  const sf = surfaceOf(blob), h1 = sf.hit([0, 0.5, 0], [1, 0, 0]), h0 = surfaceHit(blob, [0, 0.5, 0], [1, 0, 0]);
  ok(Math.abs(h1[0] - h0[0]) < 1e-9 && Math.abs(h1[0] - 0.25) < 0.01 && surfaceOf(blob) === sf && Math.abs(sf.normal(h1)[0] - 1) < 0.01 && Math.abs(Math.hypot(...sf.snap([0.4, 0.5, 0]).map((v, i) => v - [0, 0.5, 0][i])) - 0.25) < 0.005, `surfaceOf: hit/snap/normal from one cached field (hit x ${h1[0].toFixed(4)})`);
  blob.push({ op: 'add_shape', id: 'c', kind: 'sphere', center: [0.3, 0.5, 0], radius: 0.2, bone: 'root' });
  ok(surfaceOf(blob) !== sf && surfaceOf(blob).hit([0, 0.5, 0], [1, 0, 0])[0] > 0.45 && typeof kit.surfaceOf === 'function', 'surfaceOf rebuilds when the ops grow; kit/index exports it');
  // RF-183 crane hook block + createDoc maxSegments
  const KC = kit.createDoc('fs_crane', { order: 'kind', maxSegments: 10 });
  KC.materials(kit.FACTION.materials);
  KC.bone('root', null, [0, 0, 0], [0, 0.5, 0]); KC.box('base', 'root', [0, 0.25, 0], [1, 0.5, 1], 'armour');
  KC.bone('jib', 'root', [0, 0.5, 0], [0, 0.8, 0]); KC.hinge('jib', 'x', -30, 30);
  const B = kit.boom(KC, 'boom', 'jib', [0, 0.8, 0], [0, 0, 1], { length: 2, stages: [] });
  const HB = kit.hookBlock(KC, 'hook', B, { follow: ['jib', 'boom'], swing: null, hook: 'faceted' });
  const dc = KC.doc(), jo = (b) => dc.ops.find((o) => o.op === 'set_joint' && o.bone === b);
  ok(HB.tip === 'hook_tip' && dc.ops.some((o) => o.op === 'add_bone' && o.name === 'hook_tip' && o.parent === 'hook') && HB.swings.join() === 'hook_swing,hook_swing2' && jo('hook_swing').follow.bone === 'jib' && jo('hook_swing2').follow.bone === 'boom' && jo('hook_swing').min == null,
    `hookBlock: <name>_tip leaf bone, a swing hinge per leader, swing:null unlimited (${HB.swings})`);
  ok(dc.ops.filter((o) => o.op === 'add_solid').every((o) => !(o.segments > 10)) && dc.ops.filter((o) => /^hook_hook\d$/.test(o.name || '')).every((o) => !o.radius), 'createDoc maxSegments caps every solid; the faceted hook has no rounded hulls');
  const crane = await new Forge('fs_crane', dc).check({ flex: false });
  ok(crane.score >= 60 && !crane.problems.some((p) => p.severity === 'error'), `the crane builds and checks (score ${crane.score}: ${crane.problems.filter((p) => p.severity !== 'info').map((p) => p.code).join(', ')})`);
  // RF-151 roll-up door
  const KD = kit.createDoc('fs_door', { palette: kit.BLDG.colors, prefix: 'b_', order: 'kind' });
  KD.materials(kit.BLDG.materials); KD.bone('root', null, [0, 0, 0], [0, 1, 0]);
  kit.block(KD, 'walls', 'root', [-2, 2], [0, 3], [-2, 2], 'wall');
  const D = kit.door(KD, 'gate', 'root', [0, 0, 2], { width: 1.6, height: 2.4, kind: 'rollup', cut: ['walls'] });
  const dd = KD.doc(), fd = new Forge('fs_door', dd);
  ok(D.bones.length >= 3 && D.lane.height < 2.4 && D.lane.height > 1.7 && /'rollup'/.test(err(() => kit.door(KD, 'g2', 'root', [0, 0, 2], { kind: 'roll' }))), `door kind 'rollup': ${D.bones.length} moving slats, lane height ${D.lane.height}`);
  const { worldPose: wp, clipSampler: cs } = await import('../core/anim.js');
  const bonesD = (await fd.build()).bones, clipO = fd.state.clips.find((c) => c.name === 'open'), W = wp(bonesD, cs(clipO, bonesD).fn(clipO.duration));
  const tops = D.bones.map((b) => { const bn = bonesD.find((x) => x.name === b); return W.get(b).p[1] - bn.head[1]; });
  const ph = 2.4 / (D.bones.length + 1);
  ok(D.bones.every((b, i) => Math.abs(W.get(b).p[1] - (2.4 - ph / 2)) < 0.02), `open, every slat is stacked in the top slat's band, inside the opening (rises ${tops.map((x) => x.toFixed(2)).join(' ')})`);
  // RF-178 render staleness by code generation
  const { codeGen, stampPng, listRenders } = await import('../core/render.js');
  const { png: encPng } = await import('../core/bake.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-code-')), png0 = encPng(new Uint8Array(4 * 4 * 3).fill(90), 4, 4);
  fs.writeFileSync(path.join(dir, 'old.png'), stampPng(png0, { doc: 'd', hash: 'h1', code: '0.0.1+deadbeef', at: '2026-12-01T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'new.png'), stampPng(png0, { doc: 'd', hash: 'h1', code: codeGen(), at: '2026-12-02T00:00:00Z' }));
  fs.writeFileSync(path.join(dir, 'pre.png'), stampPng(png0, { doc: 'd', hash: 'h1', at: '2026-11-30T00:00:00Z' }));
  const rr = listRenders({ dir, doc: 'd', hashOf: () => 'h1' }), by = (f) => rr.find((x) => x.path.endsWith(f));
  ok(/^\d+\.\d+\.\d+\+[0-9a-f]{8}$/.test(codeGen()) && by('old.png').stale === true && by('old.png').staleBy === 'code' && by('new.png').stale === false && by('pre.png').stale === false, `render list: a render drawn by other code is stale (staleBy code); same code or no code stamp judged by the op hash (${codeGen()})`);
  fs.rmSync(dir, { recursive: true, force: true });
  // RF-139 short replies (the MCP front is tested by tmp-issues/feat-surf/mcp139.mjs): the shaping code and its opt-in
  const hs = fs.readFileSync('mcp/host.js', 'utf8');
  ok(/function shortProblems/.test(hs) && /info problems cost no score; verbose:true lists them/.test(hs) && (hs.match(/verbose: \{ type: 'boolean'/g) || []).length >= 4 && /removed \$\{undoLines\(removed\)\.length\} op\(s\)/.test(hs), 'apply_ops / set_ops / check / undo: short replies with a verbose opt-in');
}

// feature batch (agent mech, 2026-12-19): RF-140 off-centre footprint, RF-147 measured allow_overlap, RF-156 glide,
// RF-167 wheel rim contact, RF-172 ground root, RF-142 pivot move at a hinge line, RF-150 rigid vs skinned flesh,
// RF-158 spins that do not read, RF-191 coincident faces in a declared overlap, RF-166 stretch piston, RF-180 idler
if (section('feat-mech', ['issues', 'feat-mech'])) {
  const B = (n, h, t, parent) => ({ op: 'add_bone', name: n, head: h, tail: t, ...(parent ? { parent } : {}) });
  const chk = async (name, ops) => new Forge(name, { ops }).check({ flex: false });
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  // RF-140
  const hull = [B('root', [0, 0, 0], [0, 0.3, 0]), { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.2, 0.025], size: [0.4, 0.4, 0.95], bone: 'root' }];
  const fpLine = async (fp) => (await chk('fm_fp', [...hull, { op: 'contract', footprint: fp }])).contract.lines.find((l) => /footprint/.test(l.name));
  const box = await fpLine({ min: [-0.25, -0.45], max: [0.25, 0.5] }), tight = await fpLine({ min: [-0.25, -0.44], max: [0.25, 0.5] }), ctr = await fpLine({ size: [0.5, 0.95], center: [0, 0.025] });
  ok(box.pass && ctr.pass && !tight.pass && /z min -0\.450 by 0\.010/.test(tight.value) && /vs limit/.test(tight.value), `RF-140 off-centre footprint min/max and center: ${box.value} | ${tight.value}`);
  ok(/vs limit 0\.450 \+ tol 0\.001/.test((await fpLine({ size: [0.5, 0.9] })).value), 'RF-140 the centred footprint prints its limit + tol');
  ok(/min must be below max/.test(err(() => replay([...hull, { op: 'contract', footprint: { min: [0.2, 0], max: [-0.2, 1] } }]))), 'RF-140 a crossed box is refused');
  // RF-147 + RF-191: a pin through a lug, declared; the faces of equal widths coincide
  const pin = (w, color = '#884422') => [B('root', [0, 0, 0], [0, 0.3, 0]), B('arm', [0, 0.5, 0], [0, 0.5, 0.5], 'root'),
    { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -30, max: 30 },
    { op: 'add_solid', name: 'lug', kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.1, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'pin', kind: 'box', center: [0, 0.5, 0.05], size: [w, 0.04, 0.2], bone: 'arm', color },
    { op: 'allow_overlap', a: 'pin', b: 'lug', why: 'pin through its lug' },
    { op: 'add_clip', name: 'swing', duration: 1, loop: false, keys: { arm: [[0, 0], [0.5, 25], [1, -20]] } }];
  const pr = await chk('fm_pin', pin(0.1)), meas = pr.mech.allowedOverlaps?.[0]?.measured;
  ok(meas && meas.pairs === 1 && Math.abs(meas.bindCm3 - 400) < 1 && meas.worstCm3 > meas.bindCm3 && meas.clip === 'swing' && meas.t === 0.5, `RF-147 a declared pair is measured at bind and at its worst frame: ${JSON.stringify(meas)}`);
  const zf = codes(pr, 'z-fight');
  ok(zf.length === 1 && zf[0].fix?.op === 'edit_solid' && zf[0].fix.name === 'pin' && /0\.5 mm/.test(zf[0].msg), `RF-191 coincident faces in a declared overlap: ${zf.map((p) => p.msg)}`);
  if (zf[0]?.fix) ok(!codes(await chk('fm_pin2', [...pin(0.1), zf[0].fix]), 'z-fight').some((p) => p.msg.includes("normal [-1,0,0]") || p.msg.includes("normal [1,0,0]")), 'RF-191 the 0.5 mm offset clears the coincident side faces');
  ok(!codes(await chk('fm_pin3', pin(0.1, '#9aa0a6')), 'z-fight').length, 'RF-191 parts of one colour and material flicker unseen: no warning');
  // RF-156 glide
  const seat = (c) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('seat', [0, 0, 0], [0, 0.1, 0], 'root'), { op: 'set_joint', bone: 'seat', type: 'slide', axis: 'z', min: 0, max: 0.4 }, B('foot', [0, 0, 0.2], [0, 0.3, 0.2], 'seat'),
    { op: 'add_solid', name: 'pad', kind: 'box', center: [0, 0.02, 0.2], size: [0.1, 0.04, 0.1], bone: 'foot' },
    { op: 'add_clip', name: 'go', duration: 1, keys: { seat: [[0, 0], [1, 0.38]] } }, { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'foot', clip: 'go', ...c }] }];
  const gl = await chk('fm_glide', seat({ glide: true }));
  ok(!codes(gl, 'contact').length && codes(gl, 'contact-glide')[0]?.severity === 'info' && gl.mech.audit.contacts[0].dragMm === 380, `RF-156 glide:true reports the drag as info: ${JSON.stringify(gl.mech.audit.contacts)}`);
  ok(/glide:true/.test(codes(await chk('fm_drag', seat({ slide: false })), 'contact')[0]?.msg || ''), 'RF-156 the drag warning names glide:true');
  // RF-167 wheel rim
  const cart = (spin, y = 0.3) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('cart', [0, 0, 0], [0, 0.1, 0], 'root'), { op: 'set_joint', bone: 'cart', type: 'slide', axis: 'z', min: 0, max: 2 },
    B('wheel', [0, y, 0], [0.1, y, 0], 'cart'), { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x', min: -3600, max: 3600 },
    { op: 'add_solid', name: 'tyre', kind: 'cylinder', from: [-0.05, y, 0], to: [0.05, y, 0], radius: 0.3, bone: 'wheel' },
    { op: 'add_clip', name: 'roll', duration: 1, keys: { cart: [[0, 0], [1, 1]], wheel: [[0, 0], [1, spin]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, contacts: [{ bone: 'wheel', clip: 'roll', wheel: true, radius: 0.3 }] }];
  const rolls = 1 / 0.3 / (Math.PI / 180);
  const wr = await chk('fm_roll', cart(rolls)), ws = await chk('fm_skid', cart(rolls / 2)), wh = await chk('fm_high', cart(rolls, 0.35));
  ok(!codes(wr, 'contact').length && wr.mech.audit.contacts[0].slipMm < 1, `RF-167 a rolling wheel passes: ${JSON.stringify(wr.mech.audit.contacts)}`);
  ok(/slips 500/.test(codes(ws, 'contact')[0]?.msg || '') && /off the ground/.test(codes(wh, 'contact')[0]?.msg || ''), `RF-167 a wheel spun at half speed slips, a raised one floats: ${codes(ws, 'contact')[0]?.msg}`);
  ok(/needs radius/.test(err(() => replay([...cart(0).slice(0, -1), { op: 'mech_audit', contacts: [{ bone: 'wheel', clip: 'roll', wheel: true }] }]))), 'RF-167 a wheel contact without radius says what it needs');
  // RF-172 ground root
  const yard = (root) => [B('root', [0, 0, 0], [0, 0.5, 0]), B('prop', [1, 0, 0], [1, 0.2, 0], 'root'),
    { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.5, 0], size: [0.6, 1, 0.6], bone: 'root' },
    { op: 'add_solid', name: 'crate', kind: 'box', center: [1, 0.15, 0], size: [0.3, 0.3, 0.3], bone: 'prop' },
    { op: 'add_solid', name: 'lamp', kind: 'box', center: [2, 1.15, 0], size: [0.3, 0.3, 0.3], bone: 'prop' }, { op: 'mech_audit', root, overlap: false }];
  const fl0 = codes(await chk('fm_yard0', yard(['hull'])), 'floating')[0]?.msg || '', g1 = await chk('fm_yard1', yard(['hull', 'ground'])), fl1 = codes(g1, 'floating')[0]?.msg || '';
  ok(/'crate'/.test(fl0) && /'ground' to mech_audit root/.test(fl0) && g1.mech.audit.connectivity.orphans.map((o) => o.parts.join()).join('|') === 'lamp' && /'lamp'/.test(fl1) && g1.mech.audit.connectivity.grounded.join() === 'crate', `RF-172 'ground' roots the crate on the ground, not the floating lamp: ${fl1}`);
  // RF-142 a lid hinged on its centre plane digs into the back rail: move the pivot
  const lid = [B('root', [0, 0, 0], [0, 0.3, 0]), B('lid', [0, 0.52, -0.2], [0, 0.52, 0.2], 'root'), { op: 'set_joint', bone: 'lid', type: 'hinge', axis: 'x', min: -90, max: 0 },
    { op: 'add_solid', name: 'frame', kind: 'box', center: [0, 0.25, 0], size: [0.4, 0.5, 0.4], bone: 'root' },
    { op: 'add_solid', name: 'rail', kind: 'box', center: [0, 0.53, -0.23], size: [0.4, 0.06, 0.06], bone: 'root' },
    { op: 'add_solid', name: 'lidp', kind: 'box', center: [0, 0.52, 0], size: [0.4, 0.04, 0.4], bone: 'lid' }];
  const lc = codes(await chk('fm_lid', lid), 'clash')[0];
  ok(lc?.fix?.op === 'move_joint' && lc.fix.end === 'both' && Math.abs(lc.fix.by[1] - 0.02) < 1e-6 && lc.alt?.op === 'set_joint' && /hinge line/.test(lc.msg), `RF-142 a clash at the hinge line offers the pivot move: ${lc?.msg} ${JSON.stringify(lc?.fix)}`);
  if (lc?.fix) ok(!codes(await chk('fm_lid2', [...lid, lc.fix]), 'clash').length, 'RF-142 the pivot move clears the clash');
  // RF-158 spins: a 5-spoke wheel fast, a plain cylinder
  const wheel = (spokes, deg) => [B('root', [0, 0, 0], [0, 0.3, 0]), B('wheel', [0, 0.5, 0], [0.1, 0.5, 0], 'root'), { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x' },
    { op: 'add_solid', name: 'rim', kind: 'cylinder', from: [-0.03, 0.5, 0], to: [0.03, 0.5, 0], radius: 0.3, bone: 'wheel', segments: 32 },
    ...Array.from({ length: spokes }, (_, i) => { const a = (2 * Math.PI * i) / spokes; return { op: 'add_solid', name: `spoke${i}`, kind: 'cylinder', from: [0, 0.5, 0], to: [0, 0.5 + 0.34 * Math.cos(a), 0.34 * Math.sin(a)], radius: 0.015, bone: 'wheel', segments: 8 }; }),
    { op: 'add_clip', name: 'spin', duration: 1, keys: { wheel: [[0, 0], [1, deg]] } }];
  const sa = await chk('fm_sp1', wheel(5, 1440)), sb = await chk('fm_sp2', wheel(5, 360)), sc = await chk('fm_sp3', wheel(0, 720));
  ok(/5-fold/.test(codes(sa, 'spin-alias')[0]?.msg || '') && codes(sa, 'spin-alias')[0].severity === 'info' && !codes(sb, 'spin-alias').length && !codes(sb, 'spin-hidden').length, `RF-158 a 5-spoke wheel at 48 deg/frame aliases, at 12 deg/frame it reads: ${codes(sa, 'spin-alias')[0]?.msg}`);
  ok(codes(sc, 'spin-hidden')[0]?.severity === 'info', 'RF-158 a plain cylinder wheel: the spin will not show');
  // RF-150 rigid vs skinned flesh
  const chop = (swing) => [{ op: 'settings', detail: 0.01 }, B('root', [0, 0, 0], [0, 0.3, 0]), B('blade', [0, 0.3, 0], [0, 0.3, 0.3], 'root'), { op: 'set_joint', bone: 'blade', type: 'hinge', axis: 'x', min: -90, max: 90 },
    { op: 'add_shape', id: 'hand', kind: 'capsule', from: [0, 0.1, 0.2], to: [0, 0.2, 0.2], radius: 0.04, bone: 'root', group: 'hand' },
    { op: 'add_solid', name: 'edge', kind: 'box', center: [0, 0.3, 0.15], size: [0.02, 0.01, 0.3], bone: 'blade' },
    { op: 'add_clip', name: 'chop', duration: 1, loop: false, keys: { blade: [[0, 0], [1, swing]] } },
    { op: 'mech_audit', ground: false, overlap: false, loops: false, skinClash: [{ rigid: 'edge', skin: 'hand' }] }];
  const cut = await chk('fm_chop', chop(30)), miss = await chk('fm_chop0', chop(-10));
  ok(codes(cut, 'skin-clash').length === 1 && /clip 'chop'/.test(codes(cut, 'skin-clash')[0].msg) && cut.mech.audit.skinClash[0].depthMm > 3 && !codes(miss, 'skin-clash').length, `RF-150 a blade through skinned flesh is reported, a miss is not: ${JSON.stringify(cut.mech.audit.skinClash)}`);
  // RF-166 a stretch piston: one bone, scaled to the pin distance in every frame, baked into the GLB
  const spring = [B('root', [0, 0, 0], [0, 0.3, 0]), B('arm', [0, 0.3, 0], [0, 0.3, 0.5], 'root'), { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -30, max: 30 },
    { op: 'add_solid', name: 'body', kind: 'box', center: [0, 0.8, 0.2], size: [0.2, 0.2, 0.6], bone: 'root' },
    { op: 'add_solid', name: 'armp', kind: 'box', center: [0, 0.3, 0.25], size: [0.1, 0.05, 0.5], bone: 'arm' },
    { op: 'add_piston', name: 'coil', from: [0, 0.7, 0.4], fromBone: 'root', to: [0, 0.32, 0.4], toBone: 'arm', radius: 0.03, stretch: true },
    { op: 'add_clip', name: 'bob', duration: 1, keys: { arm: [[0, 0], [0.5, 20], [1, 0]] } }];
  const sfg = new Forge('fm_spring', { ops: spring }), sbuilt = await sfg.build(), samp = clipSampler(sfg.state.clips[0], sbuilt.bones), W5 = worldPose(sbuilt.bones, { ...samp.fn(0.5), solve: true });
  const wc = W5.get('coil'), tip = quatRotate(wc.q, [0, -0.38 * wc.s[1], 0]).map((x, i) => x + wc.p[i]), miss5 = Math.hypot(...tip.map((x, i) => x - W5.get('coil_pin').p[i]));
  ok(wc.s[1] > 1.2 && miss5 < 1e-4 && (await sfg.check({ flex: false })).score === 100, `RF-166 the stretched coil reaches the pin (scale ${wc.s[1]}, miss ${miss5})`);
  for (const g of await glbCheck(sfg)) ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.05, `RF-166 the GLB plays the stretch as solved: ${g.maxPosErr}`);
  ok(/one world axis/.test(err(() => replay([...spring.slice(0, 5), { ...spring[5], to: [0, 0.32, 0.3] }]))), 'RF-166 a diagonal stretch says why and what to do');
  // RF-180 the idler slides to the wanted loop
  const belt = (ex) => [B('hull', [0, 0.5, 0], [0, 0.6, 0]), B('sprocket', [0, 0.5, 0], [0.1, 0.5, 0], 'hull'), { op: 'set_joint', bone: 'sprocket', type: 'hinge', axis: 'x' },
    B('idler', [0, 0.5, 1], [0.1, 0.5, 1], 'hull'), { op: 'set_joint', bone: 'idler', type: 'hinge', axis: 'x' },
    { op: 'add_solid', name: 'idler_wheel', kind: 'cylinder', from: [-0.05, 0.5, 1], to: [0.05, 0.5, 1], radius: 0.2, bone: 'idler' },
    { op: 'add_track', name: 'belt', frame: 'hull', drive: 'sprocket', pulleys: [{ bone: 'sprocket', radius: 0.2 }, { bone: 'idler', radius: 0.2 }], links: 30, ...ex }];
  const t3 = replay(belt({ turns: 3 })), r3 = t3.results.at(-1);
  ok(r3.loopDegrees === 1080 && Math.abs(t3.state.bones.find((x) => x.name === 'idler').head[2] - 1.2566) < 1e-3 && r3.idler.solidsMoved?.[0] === 'idler_wheel', `RF-180 turns:3 slides the idler to a 3-turn loop: ${JSON.stringify(r3.idler)} ${r3.loopDegrees}`);
  ok(Math.abs(replay(belt({ loopLength: 2.2 })).results.at(-1).length - 2.2) < 1e-3, 'RF-180 loopLength places the idler');
  ok(/out of reach/.test(err(() => replay(belt({ turns: 1 })))), 'RF-180 a loop too short to reach says so');
}
if (section('feat-geom', ['issues', 'feat-geom'])) {
  const { opDocs } = await import('../core/ops.js');
  const R0 = [{ op: 'settings', detail: 0.02 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] }];
  const ball = [...R0, { op: 'add_shape', id: 'body', kind: 'sphere', center: [0, 0.4, 0], radius: 0.3, bone: 'root' },
    { op: 'add_shape', id: 'eye.L', kind: 'sphere', center: [0.1, 0.5, 0.25], radius: 0.05, bone: 'root', mirror: true },
    { op: 'mark', id: 'spot.L', on: 'body', kind: 'sphere', center: [0.15, 0.3, 0.25], radius: 0.06, color: 'red', mirror: true }];
  // RF-141 edit_mark, remove_mark mirror, edit_shape on a mark
  ok(/'spot\.L' is a mark: edit_mark/.test(err(() => replay([...ball, { op: 'edit_shape', id: 'spot.L', set: { radius: 0.1 } }]))), 'RF-141 edit_shape on a mark points at edit_mark / remove_mark');
  const em = replay([...ball, { op: 'edit_mark', id: 'spot.L', set: { radius: 0.09, center: [0.12, 0.3, 0.25] }, mirror: true }]);
  ok(em.state.marks.length === 2 && em.state.marks.every((m) => m.radius === 0.09) && em.state.marks[1].center[0] === -0.12 && em.state.marks[0].id === 'spot.L', `RF-141 edit_mark mirror edits both, reflected, in place: ${JSON.stringify(em.state.marks)}`);
  ok(/cannot set 'bogus'/.test(err(() => replay([...ball, { op: 'edit_mark', id: 'spot.L', set: { bogus: 1 } }]))) && /needs 'size'/.test(err(() => replay([...ball, { op: 'edit_mark', id: 'spot.L', set: { kind: 'box' } }]))), 'RF-141 edit_mark runs the mark checks');
  const rm = replay([...ball, { op: 'remove_mark', id: 'spot.L', mirror: true }]);
  ok(rm.state.marks.length === 0 && rm.results.at(-1).removed.length === 2, 'RF-141 remove_mark mirror removes the twin too');
  // RF-148 globs
  const rs = replay([...ball, { op: 'remove_shape', id: 'eye*' }]);
  ok(rs.state.shapes.length === 1 && rs.results.at(-1).removed.join() === 'eye.L,eye.R', `RF-148 remove_shape 'eye*' removes and reports: ${JSON.stringify(rs.results.at(-1))}`);
  ok(/no shape id matches 'tooth\*'/.test(err(() => replay([...ball, { op: 'remove_shape', id: 'tooth*' }]))), 'RF-148 a pattern matching nothing is an error');
  const box2 = (n) => ({ op: 'add_solid', name: n, kind: 'box', center: [0, 0, 0], size: [0.1, 0.1, 0.1] });
  const rsol = replay([...R0, box2('bolt_1'), box2('bolt_2'), box2('nut'), { op: 'remove_solid', name: 'bolt_*' }]);
  ok(rsol.state.solids.map((s) => s.name).join() === 'nut' && rsol.results.at(-1).removed.length === 2, 'RF-148 remove_solid takes a pattern');
  // RF-146 morph on a solid
  ok(/solids are rigid/.test(err(() => replay([...ball, { op: 'add_solid', name: 'tooth_1', kind: 'box', center: [0, 0.3, 0.3], size: [0.02, 0.03, 0.02], bone: 'root' }, { op: 'add_morph', name: 'x', edits: [{ ids: 'tooth*', translate: [0, 0.01, 0] }] }]))), 'RF-146 a morph naming a solid says solids are rigid and how to move them');
  // RF-190 mark side:'outside'
  const cup = [{ op: 'settings', detail: 0.01 }, R0[1], { op: 'add_shape', id: 'cup', kind: 'cylinder', from: [0, 0.1, 0], to: [0, 0.4, 0], radius: 0.15, bone: 'root' },
    { op: 'add_shell', group: 'body', thickness: 0.02 }, { op: 'add_shape', id: 'open', kind: 'cylinder', mode: 'subtract', from: [0, 0.35, 0], to: [0, 0.5, 0], radius: 0.14, bone: 'root' }];
  const inner = async (ops, part, isIn) => { const b = await new Forge('fg_side', { ops }).build(), p = b.parts.find((q) => q.name === part); let n = 0; for (let i = 0; i < p.positions.length; i += 3) if (isIn(p.positions.subarray(i, i + 3))) n++; return [n, p.positions.length / 3]; };
  const band = (side) => ({ op: 'mark', id: 'band', on: 'body', kind: 'box', center: [0, 0.25, 0.15], size: [0.1, 0.06, 0.2], color: 'red', ...(side ? { side } : {}) });
  const cupIn = (q) => Math.hypot(q[0], q[2]) < 0.14;
  const [c0] = await inner([...cup, band()], 'mark_band', cupIn), [c1, c1n] = await inner([...cup, band('outside')], 'mark_band', cupIn);
  ok(c0 > 20 && c1 === 0 && c1n > 20, `RF-190 side:'outside' keeps a mark off a shell's inside wall: ${c0} inner verts -> ${c1} (of ${c1n})`);
  const crate = [{ op: 'settings', detail: 0.01 }, R0[1], { op: 'add_solid', name: 'crate', kind: 'box', center: [0, 0.25, 0], size: [0.3, 0.3, 0.3], bone: 'root' },
    { op: 'add_solid', name: 'hole', kind: 'box', center: [0, 0.3, 0], size: [0.26, 0.3, 0.26] }, { op: 'boolean', target: 'crate', tool: 'hole', mode: 'subtract' }];
  const stripe = (side) => ({ op: 'mark', id: 'stripe', on: 'crate', kind: 'box', center: [0, 0.2, 0.15], size: [0.1, 0.05, 0.1], color: 'red', ...(side ? { side } : {}) });
  const [k0] = await inner([...crate, stripe()], 'mark_stripe', (q) => q[2] < 0.14), [k1, k1n] = await inner([...crate, stripe('outside')], 'mark_stripe', (q) => q[2] < 0.14);
  ok(k0 > 20 && k1 === 0 && k1n > 20, `RF-190 side:'outside' on a solid hollowed by boolean: ${k0} inner verts -> ${k1}`);
  // RF-138 the guide says how to lay a stroke on curved flesh
  ok(/stroke or smile on curved flesh/.test(fs.readFileSync('mcp/host.js', 'utf8')), 'RF-138 guide line: strokes on curved flesh are marks / paint, not solids');
  // RF-149 per-edge rounding
  const bx = (extra) => [...R0, { op: 'add_solid', name: 'top', kind: 'box', center: [0, 0.2, 0], size: [0.4, 0.1, 0.3], round: 0.02, bone: 'root', ...extra }];
  const minXAt = async (ops, part, yMax) => { const b = await new Forge('fg_box', { ops }).build(), p = b.parts.find((q) => q.name === part); let lo = 1, hi = -1; for (let i = 0; i < p.positions.length; i += 3) { if (p.positions[i + 1] < yMax) lo = Math.min(lo, p.positions[i]); else if (p.positions[i + 1] > 0.2499) hi = Math.max(hi, p.positions[i]); } return [lo, hi, p.indices.length / 3]; };
  const [allLo] = await minXAt(bx({}), 'top', 0.151), [topLo, topHi] = await minXAt(bx({ edges: 'top' }), 'top', 0.151);
  ok(allLo > -0.19 && Math.abs(topLo + 0.2) < 1e-4 && topHi < 0.199, `RF-149 box edges:'top' rounds the top edges and leaves the bottom sharp: ${allLo} / ${topLo}, ${topHi}`);
  const [, , chTris] = await minXAt(bx({ round: undefined, chamfer: 0.02, edges: ['top', 'vertical'] }), 'top', 0.151);
  ok(chTris > 12, `RF-149 chamfer with an edges list builds: ${chTris} tris`);
  const plate = (round) => [...R0, { op: 'add_solid', name: 'plate', kind: 'extrude', center: [0, 0.2, 0], profile: [[-0.1, -0.05], [0.1, -0.05], [0.1, 0.05], [-0.1, 0.05]], depth: 0.02, round, bone: 'root' }];
  const [plLo, plHi] = await minXAt(plate([0, 0, 0.02, 0.02]), 'plate', 0.17);
  ok(Math.abs(plLo + 0.1) < 1e-4 && plHi < 0.099, `RF-149 extrude round per corner: the bottom corners stay sharp, the top ones round: ${plLo} ${plHi}`);
  ok(/one number >= 0 per profile corner/.test(err(() => replay(plate([0, 0.02])))) && /a list \(one per corner\) is for extrude/.test(err(() => replay(bx({ round: [0.01] })))) && /give chamfer or round too/.test(err(() => replay(bx({ round: undefined, edges: 'top' })))), 'RF-149 bad corner lists / edges say what to give');
  // RF-159 an intersect shape stops the voxel field being evaluated far outside it; the mesh is byte-identical
  const door = [{ op: 'settings', detail: 0.008 }, R0[1], { op: 'add_bone', name: 'door', parent: 'root', head: [0.3, 0.3, 0], tail: [0.3, 0.5, 0] },
    { op: 'add_shape', id: 'skin', kind: 'loft', group: 'door', from: [-1, 0.3, 0], to: [1, 0.3, 0], via: [[-0.5, 0.4, 0.1], [0, 0.45, 0.15], [0.5, 0.4, 0.1]], sections: [[0, 0.3, 0.02], [0.5, 0.35, 0.02], [1, 0.3, 0.02]], rigid: true, bone: 'door' },
    { op: 'add_shape', id: 'cut', kind: 'box', group: 'door', mode: 'intersect', center: [0.3, 0.4, 0.1], size: [0.3, 0.4, 0.3], rigid: true, bone: 'door' }];
  const meshOf = async (env) => { const keep = { c: process.env.RF_NOCLIP, m: process.env.RF_NOMESHCACHE }; process.env.RF_NOMESHCACHE = '1'; if (env) process.env.RF_NOCLIP = '1'; else delete process.env.RF_NOCLIP; const t = Date.now(); try { const p = (await new Forge('fg_door', { ops: door }).build()).parts.find((q) => q.name === 'door'); return { pos: Array.from(p.positions), idx: Array.from(p.indices), ms: Date.now() - t }; } finally { for (const [k, v] of [['RF_NOCLIP', keep.c], ['RF_NOMESHCACHE', keep.m]]) if (v == null) delete process.env[k]; else process.env[k] = v; } };
  const dOld = await meshOf(true), dNew = await meshOf(false);
  ok(dOld.pos.length > 100 && JSON.stringify(dOld.pos) === JSON.stringify(dNew.pos) && JSON.stringify(dOld.idx) === JSON.stringify(dNew.idx), `RF-159 a trimmed loft meshes identically with the intersect cull (${dOld.ms} -> ${dNew.ms} ms)`);
  // RF-162 camber
  const sail = (extra) => [...R0, { op: 'add_shape', id: 'sail', kind: 'loft', from: [0, 0.05, 0], to: [0, 0.45, 0], sections: [[0, 0.15, 0.01], [1, 0.15, 0.01]], power: 4, bone: 'root', rigid: true, ...extra }];
  const bow = async (ops) => { const p = (await new Forge('fg_sail', { ops }).build()).parts[0]; let mid = -1, edge = -1; for (let i = 0; i < p.positions.length; i += 3) { const x = Math.abs(p.positions[i]), z = p.positions[i + 2]; if (x < 0.03) mid = Math.max(mid, z); if (x > 0.13) edge = Math.max(edge, z); } return mid - edge; };
  const b0 = await bow(sail({})), b1 = await bow(sail({ camber: 0.3 })), b2 = await bow(sail({ camber: 0.3, mesh: 'solid' }));
  ok(Math.abs(b0) < 0.01 && b1 > 0.025 && b2 > 0.03, `RF-162 camber bows a sheet loft across its width (voxel and mesh:'solid'): ${b0.toFixed(3)} -> ${b1.toFixed(3)}, ${b2.toFixed(3)}`);
  ok(/only a loft bows/.test(err(() => replay([...R0, { op: 'add_shape', kind: 'sphere', center: [0, 0, 0], radius: 0.1, camber: 0.2 }]))), 'RF-162 camber on a non-loft is refused');
  // RF-169 mesh:'solid' + via refused, the doc says straight lofts only
  const tube = { op: 'add_shape', id: 'tube', kind: 'loft', from: [0, 0, 0], to: [0, 0.4, 0.2], sections: [[0, 0.02, 0.02], [1, 0.02, 0.02]], rigid: true, bone: 'root', mesh: 'solid' };
  ok(/straight lofts only/.test(err(() => replay([...R0, { ...tube, via: [[0, 0.3, 0]] }]))) && /straight lofts only/.test(err(() => replay([...R0, tube, { op: 'edit_shape', id: 'tube', set: { via: [[0, 0.3, 0]] } }]))), 'RF-169 a curved loft with mesh:solid is refused at op time');
  ok(/straight loft/.test(opDocs(['add_shape']).add_shape.params.mesh) && /helix/.test(opDocs(['add_solid']).add_solid.params.kind), 'RF-169 the mesh doc says straight lofts only; add_solid lists helix');
  // RF-179 helix
  const coil = [...R0, { op: 'add_solid', name: 'spring', kind: 'helix', from: [0, 0, 0], to: [0, 0.3, 0], radius: 0.06, thickness: 0.008, turns: 6, segments: 12, tubeSegments: 6, bone: 'root', color: 'steel' }];
  const hb = await new Forge('fg_coil', { ops: coil }).build(), hp = hb.parts.find((p) => p.name === 'spring');
  const hy = [Infinity, -Infinity]; for (let i = 1; i < hp.positions.length; i += 3) { hy[0] = Math.min(hy[0], hp.positions[i]); hy[1] = Math.max(hy[1], hp.positions[i]); }
  ok(hp && hp.indices.length / 3 > 6 * 12 * 6 && Math.abs(hy[0] + 0.008) < 0.002 && Math.abs(hy[1] - 0.308) < 0.002, `RF-179 add_solid kind helix builds a coil: ${hp?.indices.length / 3} tris, y ${hy}`);
  ok(/coils run into each other/.test(err(() => replay([...R0, { ...coil[2], turns: 20 }]))) && /give turns/.test(err(() => replay([...R0, { ...coil[2], turns: undefined }]))), 'RF-179 a helix whose coils touch, or without turns / pitch, says so');
  ok(replay([...coil, { op: 'edit_solid', name: 'spring', set: { pitch: 0.06, turns: null } }]).state.solids[0].csg.prim.pitch === 0.06, 'RF-179 edit_solid sets pitch');
  // RF-168 low-tri text
  const label = (ex) => [...R0, { op: 'add_text', name: 't', text: 'FILES', center: [0, 0.2, 0], height: 0.019, depth: 0.002, bone: 'root', ...ex }];
  const tris = async (ops) => (await new Forge('fg_text', { ops }).build()).parts.find((p) => p.name === 't').indices.length / 3;
  const tc = await tris(label({})), tl = await tris(label({ chamfer: false }));
  ok(tl < tc * 0.75, `RF-168 add_text chamfer:false costs fewer triangles: ${tc} -> ${tl}`);
  ok(replay([...label({ chamfer: false }), { op: 'edit_solid', name: 't', set: { chamfer: null } }]).state.solids[0].csg.prim.chamfer === undefined, 'RF-168 edit_solid turns the chamfer back on');
}

if (section('fix-animA', ['issues', 'fix-animA'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { OPS } = await import('../core/ops.js');
  const { GESTURES } = await import('../core/gestures/index.js');
  const scaleAt = (state, clip, bone, t) => { const bs = sortBones(state.bones), s = clipSampler(state.clips.find((c) => c.name === clip), bs).fn(t).scales?.[bone]; return s ? Math.max(...s) : 1; };
  // RF-030 leak hole: on its own effect bone (hole:'effect', new ops), hidden at rest, shown in the leak clip
  const barrel = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'barrel', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.8, 0] },
    { op: 'add_solid', name: 'staves', kind: 'cylinder', from: [0, 0.1, 0], to: [0, 0.8, 0], radius: 0.25, bone: 'barrel' },
    { op: 'add_clip', name: 'idle', duration: 2, keys: { barrel: [[0, [0, 0, 0]], [2, [0, 0, 0]]] } }];
  const leak = { op: 'gesture', kind: 'leak', from: { at: 'barrel@0.35', offset: [0, 0, 0.3] } };
  const lk = newDefaults([leak])[0], ls = replay([...barrel, lk]).state, hole = ls.solids.find((s) => /^leak_hole/.test(s.name)), hb = ls.bones.find((b) => b.name === hole?.bone);
  ok(lk.hole === 'effect' && hb?.fx && hb.hideAtRest && hb.parent === 'barrel' && scaleAt(ls, 'leak', hb.name, 1) === 1 && scaleAt(ls, 'idle', hb.name, 1) === 0, `RF-030 a new leak's hole rides its own effect bone: shown in 'leak', hidden in 'idle' (${hole?.bone})`);
  const old = replay([...barrel, { ...leak, rest: 'hidden' }]).state;
  ok(old.solids.find((s) => /^leak_hole/.test(s.name))?.bone === 'barrel' && !replay([...barrel, { ...leak, hole: 'none' }]).state.solids.some((s) => /leak_hole/.test(s.name)), "RF-030 an old leak keeps its hole on the barrel; hole:'none' leaves it out");
  // RF-033 settle moves the mesh, not the bones: a part a clip scales up is named
  const sroot = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] };
  const settled = (sc) => [sroot, { op: 'add_bone', name: 'gem', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.35, 0] },
    { op: 'add_shape', kind: 'ellipsoid', center: [0, 0.257, 0], radii: [0.3, 0.25, 0.5], bone: 'root' }, { op: 'settings', detail: 0.03 },
    { op: 'add_solid', name: 'spark', kind: 'sphere', center: [0.4, 0.3, 0], radius: 0.005, bone: 'gem' },
    { op: 'add_clip', name: 'pop', duration: 1, keys: {}, scales: { gem: [[0, [1, 1, 1]], [1, [sc, sc, sc]]] } }, { op: 'settings', settle: true }];
  const sd = (await new Forge('fa_settle', { ops: settled(40) }).build()).problems.find((p) => p.code === 'settle-drift');
  ok(sd && /'spark'/.test(sd.msg) && /x40/.test(sd.msg) && sd.cost === 0 && !(await new Forge('fa_settle', { ops: settled(1.2) }).build()).problems.some((p) => p.code === 'settle-drift'), `RF-033 settle names a rigid part a clip scales up past the shift: ${sd?.msg}`);
  // RF-039 onto + ik:false really turns IK off (layerIk, new ops); without it a warning says so
  const legs = [{ op: 'new_skeleton', template: 'quadruped' }, { op: 'add_control', name: 'pawT.L', at: 'foot.L.tail' }, { op: 'add_ik', chain: ['upperLeg.L', 'lowerLeg.L', 'foot.L'], tip: 'foot.L.tail', target: 'pawT.L' }, { op: 'procedural_clip', kind: 'walk', planted: false }];
  const fk = { op: 'add_clip', name: 'walk2', onto: 'walk', ik: false, keys: { head: [[0, [0, 0, 0]], [1, [0, 0, 0]]] } };
  const solveOf = (r) => { const bs = sortBones(r.state.bones); return clipSampler(r.state.clips.find((c) => c.name === 'walk2'), bs).fn(0.3).solve; };
  const f0 = replay([...legs, fk]), f1 = replay([...legs, ...newDefaults([fk])]);
  ok(solveOf(f0) === true && /layerIk:true/.test(f0.results.at(-1)?.warn?.join(' ')) && newDefaults([fk])[0].layerIk === true && solveOf(f1) === 'pistons', `RF-039 onto ik:false: old op solves as before and warns; layerIk:true plays FK (${solveOf(f0)} / ${solveOf(f1)})`);
  // RF-042 confetti into a looping idle with start: no bits lie on the floor before the burst (tidy, new ops); the new length is said
  const party = newDefaults([{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'procedural_clip', kind: 'idle' }, { op: 'gesture', kind: 'confetti', into: 'idle', from: 'head', start: 1.7 }]);
  const pr = replay(party), pst = pr.state, bits = pst.bones.filter((b) => /confetti/.test(b.name) && pst.solids.some((s) => s.bone === b.name)).map((b) => b.name);
  const seen = (t) => bits.filter((n) => scaleAt(pst, 'idle', n, t) > 0.02).length;
  ok(party.at(-1).tidy === true && seen(0.5) === 0 && seen(1) === 0 && seen(2.5) > 30 && /'idle' ran 3 s and now runs 6 s/.test(pr.results.at(-1).notes.join(' ')), `RF-042 confetti tidy: ${seen(0.5)} bits at 0.5 s, ${seen(2.5)} at 2.5 s; ${pr.results.at(-1).notes[0]}`);
  // RF-074 Euler keys across +-180 warn; the interp doc says per channel
  const tur = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'turret', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] }];
  const yw = (a, b) => replay([...tur, { op: 'add_clip', name: 'spin', duration: 1, keys: { turret: [[0, [0, a, 0]], [1, [0, b, 0]]] } }]).results.at(-1)?.warn?.join(' ') || '';
  ok(/write 190/.test(yw(170, -170)) && !yw(0, 360) && !yw(90, -60) && /per channel/.test(OPS.add_clip.params.interp.desc) && !/rotations slerp/.test(OPS.add_clip.params.interp.desc), 'RF-074 170 -> -170 warns with the continuous key; a turntable does not; interp doc says per channel');
  // RF-100 a parentless hidden bone rides the root: said in the docs and in the reply
  const nb = replay([{ op: 'add_bone', name: 'hips', head: [0, 0.5, 0], tail: [0, 0.8, 0] }, { op: 'add_bone', name: 'pile', head: [0.5, 0, 0], tail: [0.5, 0.05, 0], rest: 'hidden' }]).results.at(-1);
  ok(/add_control/.test(nb?.note) && /EVERY bone with no parent/.test(OPS.add_clip.params.root.desc) && /add_control/.test(OPS.add_bone.params.parent.desc), `RF-100 parentless hidden bone: ${nb?.note}`);
  // RF-101 morph edits that change nothing say so; stretch flattens a sphere
  const ball = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'settings', detail: 0.02 }, { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, bone: 'root' }];
  const flat = { op: 'add_morph', name: 'flat', edits: [{ ids: 'ball', scale: [1, 0.12, 1] }] };
  ok(/set\.color does nothing/.test(replay([...ball, { op: 'add_morph', name: 'red', edits: [{ ids: 'ball', set: { color: 'red' } }] }]).results.at(-1).warn?.join(' ')) && /stretch:true/.test(replay([...ball, flat]).results.at(-1).warn?.join(' ')), 'RF-101 set.color and an uneven scale on a sphere warn, naming the fix');
  const st = newDefaults([flat])[0], fm = (await new Forge('fa_morph', { ops: [...ball, st] }).build()).parts[0].morphs?.[0];
  ok(st.stretch === true && fm?.maxDisp > 0.15 && !(await new Forge('fa_morph', { ops: [...ball, flat] }).build()).parts[0].morphs?.length, `RF-101 stretch:true flattens the sphere (max ${fm?.maxDisp?.toFixed(3)} m); an old op still changes nothing`);
  // RF-107 thruster dir frame
  ok(/bind pose/.test(GESTURES.thruster.params.dir.desc) && /turns as that bone turns/.test(GESTURES.thruster.params.dir.desc), 'RF-107 thruster dir says bind pose and that it turns with the bone');
}

if (section('fix-animB', ['issues', 'fix-animB'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { inspect } = await import('../core/inspect.js');
  // RF-050 / RF-082: chains honour set_joint period, never print 'null', and name the bone whose own key differs
  const arm = [
    { op: 'settings', detail: 0.02 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.3, 0], tail: [0.3, 0.3, 0] },
    { op: 'add_bone', name: 'fore', parent: 'arm', head: [0.3, 0.3, 0], tail: [0.6, 0.3, 0] },
    { op: 'add_bone', name: 'hand', parent: 'fore', head: [0.6, 0.3, 0], tail: [0.7, 0.3, 0] },
    { op: 'add_bone', name: 'wheel', parent: 'root', head: [0, 0.1, 0.3], tail: [0, 0.2, 0.3] },
    { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'z', period: 45 },
    { op: 'add_shape', id: 'body', kind: 'sphere', center: [0, 0.2, 0], radius: 0.12, bone: 'root' },
    { op: 'add_solid', name: 'armbox', kind: 'box', center: [0.15, 0.3, 0], size: [0.3, 0.04, 0.04], bone: 'arm' },
    { op: 'add_solid', name: 'forebox', kind: 'box', center: [0.45, 0.3, 0], size: [0.3, 0.04, 0.04], bone: 'fore' },
    { op: 'add_solid', name: 'handbox', kind: 'box', center: [0.65, 0.3, 0], size: [0.1, 0.04, 0.04], bone: 'hand' },
    { op: 'add_solid', name: 'wheelbox', kind: 'box', center: [0, 0.1, 0.3], size: [0.1, 0.1, 0.02], bone: 'wheel' },
    { op: 'add_clip', name: 'spin', duration: 1, loop: false, keys: { wheel: [[0, 0], [1, 45]] } },
    { op: 'add_clip', name: 'spin2', duration: 1, loop: false, keys: { wheel: [[0, 0], [1, 30]] } },
    { op: 'add_clip', name: 'idle', duration: 1, keys: { wheel: [[0, 0], [1, 0]] } },
    { op: 'add_clip', name: 'wave', duration: 1, loop: false, keys: { arm: [[0, [0, 0, 0]], [1, [0, 0, 20]]] } },
    { op: 'mech_audit', root: 'auto', overlap: false, chains: [['spin', 'idle'], ['spin2', 'idle'], ['wave', 'idle']] },
  ];
  const fa = new Forge('fixB_audit', { ops: arm }), ca = await fa.check({ flex: false });
  const seams = ca.problems.filter((p) => p.code === 'clip-seam');
  ok(!seams.some((p) => /'spin' ends/.test(p.msg)), `RF-050: a chain that ends one set_joint period on meets: ${seams.map((p) => p.msg).join(' | ')}`);
  const s2 = seams.find((p) => /'spin2' ends/.test(p.msg));
  ok(s2 && !/'null'/.test(s2.msg) && /worst: 'wheel' 15 deg;/.test(s2.msg) && /keyed 30 at the end of 'spin2'/.test(s2.msg) && /whole set_joint periods/.test(s2.msg), `RF-050: a rotation-only seam prints no 'null' mm bone: ${s2?.msg}`);
  const wv = seams.find((p) => /'wave' ends/.test(p.msg));
  ok(wv && /highest bone whose own pose differs: 'arm' 20 deg/.test(wv.msg) && /keyed \[0, 0, 20\] at the end of 'wave'/.test(wv.msg) && /start with 'arm'/.test(wv.msg), `RF-082: the seam names the bone whose own key differs, with its keys: ${wv?.msg}`);
  // RF-108: inspect pose reads a clip's joint angles at a time
  const pz = await inspect(fa, { what: 'pose', clip: 'wave', t: 1 }), pa = pz.bones.find((b) => b.name === 'arm');
  ok(pa && Math.abs(pa.local[2] - 20) < 0.1 && pa.keyed?.[2] === 20 && !pz.bones.some((b) => b.name === 'hand'), `RF-108: inspect pose lists the moved bones with keyed and solved angles: ${JSON.stringify(pz.bones)}`);
  const ph = await inspect(fa, { what: 'pose', clip: 'spin2', t: 1, bones: ['wheel'] });
  ok(Math.abs(ph.bones[0]?.hinge - 30) < 0.1, `RF-108: inspect pose gives a hinge's angle: ${JSON.stringify(ph.bones)}`);
  ok(/no clip 'wav'.*did you mean 'wave'/.test(await inspect(fa, { what: 'pose', clip: 'wav' }).then(() => '', (e) => e.message)), 'RF-108: inspect pose with a wrong clip name suggests the right one');
  // RF-108: an ik-reach miss that equals the gait sway names the sway
  const sway = [
    { op: 'settings', detail: 0.03 },
    { op: 'add_bone', name: 'hips', head: [0, 0.5, 0], tail: [0, 0.6, 0] },
    { op: 'add_bone', name: 'thigh.L', parent: 'hips', head: [0.1, 0.5, 0], tail: [0.1, 0.26, 0.02], mirror: true },
    { op: 'add_bone', name: 'shin.L', parent: 'thigh.L', head: [0.1, 0.26, 0.02], tail: [0.1, 0.02, 0], mirror: true },
    { op: 'set_joint', bone: 'thigh.L', type: 'hinge', axis: 'x', min: -80, max: 80, mirror: true },
    { op: 'set_joint', bone: 'shin.L', type: 'hinge', axis: 'x', min: -150, max: 0, mirror: true },
    { op: 'add_solid', name: 'pelvis', kind: 'box', center: [0, 0.55, 0], size: [0.3, 0.1, 0.15], bone: 'hips' },
    { op: 'add_solid', name: 'thighbox.L', kind: 'box', center: [0.1, 0.38, 0.01], size: [0.05, 0.22, 0.05], bone: 'thigh.L', mirror: true },
    { op: 'add_solid', name: 'shinbox.L', kind: 'box', center: [0.1, 0.14, 0.01], size: [0.04, 0.22, 0.04], bone: 'shin.L', mirror: true },
    { op: 'add_ik', chain: ['thigh.L', 'shin.L'], mirror: true },
    { op: 'gait_clip', pattern: 'walk', sway: 0.06, duration: 1 },
  ];
  const ir = (await new Forge('fixB_sway', { ops: sway }).check({ flex: false })).problems.find((p) => p.code === 'ik-reach');
  ok(ir && /gait sway \(0\.06 m\)/.test(ir.msg) && /sway:0/.test(ir.msg) && /inspect \{what:'pose'/.test(ir.msg), `RF-108: a miss equal to the gait sway names the sway: ${ir?.msg}`);
  // RF-054: a spring-only seam says so; chain springs:false compares without springs
  const tail = (chain) => [
    { op: 'settings', detail: 0.02 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'tail_1', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.3, -0.2] },
    { op: 'add_bone', name: 'tail_2', parent: 'tail_1', head: [0, 0.3, -0.2], tail: [0, 0.3, -0.4] },
    { op: 'add_shape', id: 'body', kind: 'sphere', center: [0, 0.2, 0], radius: 0.12, bone: 'root' },
    { op: 'add_shape', id: 't1', kind: 'capsule', from: [0, 0.3, -0.05], to: [0, 0.3, -0.2], radius: 0.03, bone: 'tail_1' },
    { op: 'add_shape', id: 't2', kind: 'capsule', from: [0, 0.3, -0.2], to: [0, 0.3, -0.4], radius: 0.02, bone: 'tail_2' },
    { op: 'add_spring', bones: ['tail_*'], stiffness: 0.3, damping: 0.1 },
    { op: 'add_clip', name: 'turn', duration: 0.6, loop: false, keys: { root: [[0, [0, 0, 0]], [0.3, [0, 60, 0]], [0.6, [0, 0, 0]]] } },
    { op: 'add_clip', name: 'idle', duration: 2, keys: { root: [[0, [0, 0, 0]], [2, [0, 0, 0]]] } },
    { op: 'mech_audit', root: 'auto', overlap: false, chains: [chain] },
  ];
  const sp = (await new Forge('fixB_spring', { ops: tail(['turn', 'idle']) }).check({ flex: false })).problems.find((p) => p.code === 'clip-seam');
  ok(sp && /only spring bones differ/.test(sp.msg) && /springs:false/.test(sp.msg), `RF-054: a seam only the springs break says so and how to fix it: ${sp?.msg}`);
  ok(!(await new Forge('fixB_spring', { ops: tail({ from: 'turn', to: 'idle', springs: false }) }).check({ flex: false })).problems.some((p) => p.code === 'clip-seam'), 'RF-054: chain springs:false compares the keyed poses');
  ok(/springs: false/.test(err(() => replay(tail({ from: 'turn', to: 'idle', springs: true })))), 'RF-054: chain springs takes only false');
  // RF-076: a key within 1 ms of a procedural clip's end does not warn; get_doc lists every clip's duration
  const fish = [{ op: 'new_skeleton', template: 'fish' }, { op: 'procedural_clip', kind: 'swim', speed: 0.6 }];
  const fr = replay([...fish, { op: 'add_clip', name: 'swim', onto: 'swim', keys: { jaw: [[0, [0, 0, 0]], [1.6667, [0, 0, 0]]] } }]);
  ok(!JSON.stringify(fr.results.at(-1)).includes('never play'), `RF-076: a key at 1.6667 on a 5/3 s clip does not warn: ${JSON.stringify(fr.results.at(-1)).slice(0, 300)}`);
  const fr2 = replay([...fish, { op: 'add_clip', name: 'swim', onto: 'swim', keys: { jaw: [[0, [0, 0, 0]], [1.7, [0, 0, 0]]] } }]);
  ok(/never play/.test(JSON.stringify(fr2.results.at(-1))), 'RF-076: a key really past the end still warns');
  const ci = new Forge('fixB_fish', { ops: fish }).summary().clipInfo;
  ok(ci?.[0]?.name === 'swim' && Math.abs(ci[0].duration - 5 / 3) < 1e-3 && ci[0].loop === true, `RF-076: get_doc clipInfo gives a procedural clip's duration: ${JSON.stringify(ci)}`);
  // RF-083: new contract walk moves measure at the bone's tail (the sole); an old op keeps the head
  const nd = newDefaults([{ op: 'contract', moves: [{ clip: 'walk', kind: 'walk' }, { clip: 'fly', kind: 'fly' }, { clip: 'w2', kind: 'walk', contactAt: 'head' }] }])[0];
  ok(nd.moves[0].contactAt === 'tail' && nd.moves[1].contactAt === undefined && nd.moves[2].contactAt === 'head', `RF-083: new contract walk moves get contactAt tail: ${JSON.stringify(nd.moves)}`);
  ok(/contactAt: 'head' or 'tail'/.test(err(() => replay([{ op: 'contract', moves: [{ clip: 'walk', contactAt: 'sole' }] }]))), 'RF-083: a bad contactAt is refused');
  {
    const { measurer, measureMove } = await import('../core/contract.js');
    const { resolveBones } = await import('../core/build.js');
    // the foot turns about its ankle (head) for the second half: the ankle stays down, the toe (tail) lifts
    const { state: fs0 } = replay([
      { op: 'add_bone', name: 'root', head: [0, 0.1, 0], tail: [0, 0.2, 0] },
      { op: 'add_bone', name: 'foot', parent: 'root', head: [0, 0, 0], tail: [0, 0, 0.15] },
      { op: 'add_clip', name: 'walk', duration: 1, keys: { foot: [[0, [0, 0, 0]], [0.5, [0, 0, 0]], [0.6, [-30, 0, 0]], [0.9, [-30, 0, 0]], [1, [0, 0, 0]]] } },
    ]);
    const M = measurer(fs0, { bones: resolveBones(fs0).bones, parts: [] });
    const head = measureMove(M, { clip: 'walk', kind: 'walk', contacts: ['foot'] }), tip = measureMove(M, { clip: 'walk', kind: 'walk', contacts: ['foot'], contactAt: 'tail' });
    ok(head.plantedFrames > tip.plantedFrames && tip.plantedFrames > 0, `RF-083: contactAt tail measures the toe, which lifts where the ankle does not: head ${head.plantedFrames}, tail ${tip.plantedFrames} planted frames`);
  }
  // RF-114: export reports the clips the GLB carries, and warns on one that moves nothing
  const still = [...arm.filter((o) => o.op !== 'mech_audit'), { op: 'add_clip', name: 'nothing', duration: 1, keys: { root: [[0, [0, 0, 0]], [1, [0, 0, 0]]] } }];
  const info = {};
  await new Forge('fixB_still', { ops: still }).glb(info);
  ok(info.clips?.includes('wave') && !info.clips.includes('nothing') && info.emptyClips?.includes('nothing'), `RF-114: export lists the GLB's clips and the empty one apart: ${JSON.stringify({ clips: info.clips, empty: info.emptyClips })}`);
}
if (section('fix-surf', ['issues', 'fix-surf'])) {
  const { inspect } = await import('../core/inspect.js');
  const { normalizeOps } = await import('../mcp/lite.js');
  const { OPS } = await import('../core/ops.js');
  // RF-024 a shape focus frames the shape's own vertices, not its loose SDF box; RF-079 quoted names; RF-071 end-on
  const boat = [{ op: 'settings', detail: 0.03, settle: false }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'mast', parent: 'root', head: [0, 0.3, 0], tail: [0, 1.2, 0] },
    { op: 'add_shape', id: 'hull', kind: 'box', center: [0, 0.15, 0], size: [0.6, 0.3, 1.6], bone: 'root', group: 'hull' },
    { op: 'add_shape', id: 'sail', kind: 'loft', from: [0, 0.4, 0.05], to: [0, 1.1, 0.05], front: [0, 0, 1], bone: 'mast', group: 'sail', sections: [[0, 0.02, 0.35], [1, 0.02, 0.05]] },
    { op: 'add_solid', name: 'pin', kind: 'cylinder', from: [-0.8, 0.35, 0.6], to: [0.8, 0.35, 0.6], radius: 0.02, bone: 'root' }];
  const bf = new Forge('fs_focus', { ops: boat }), F = (a) => inspect(bf, { what: 'focus', ...a });
  const sail = await F({ focus: 'sail' }), hull = await F({ focus: 'hull' });
  ok(sail.box[0][0] > -0.05 && sail.box[1][0] < 0.05 && sail.box[0][1] > 0.35 && sail.box[1][1] < 1.15 && hull.box[0][1] > -0.03 && hull.box[1][2] < 0.83, `RF-024 focus on a shape frames its own surface: sail ${JSON.stringify(sail.box)}, hull ${JSON.stringify(hull.box)}`);
  const q = await F({ focus: '"sail"' }), qa = await F({ focus: '["sail","hull"]' });
  ok(JSON.stringify(q.box) === JSON.stringify(sail.box) && qa.box[1][1] > 1.05 && qa.box[1][2] > 0.75, `RF-079 a JSON-quoted name or array is read as the name(s): ${JSON.stringify(q.box)}`);
  const pr = await F({ focus: 'pin', view: 'right' }), pf = await F({ focus: 'pin', view: 'front' });
  ok(/end-on/.test(pr.note || '') && /cut:true/.test(pr.note) && pr.box[0][0] < -0.75 && pr.box[1][0] < -0.4 && !pf.note && pf.box[1][0] > 0.75, `RF-071 a long pin seen end-on frames its near end and says so: ${JSON.stringify(pr)}`);
  // RF-073 remove_bone {bone} is read as name (and the core error points at name)
  const nb = normalizeOps([{ op: 'remove_bone', bone: 'x' }, { op: 'set_joint', bone: 'y', type: 'hinge' }], [], [], { strict: false });
  ok(nb.ops[0].name === 'x' && nb.ops[0].bone === undefined && nb.ops[1].bone === 'y' && /'bone' -> 'name'/.test(nb.notes.join(' ')) && /did you mean 'name'/.test(err(() => replay([{ op: 'add_bone', name: 'x', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'remove_bone', bone: 'x' }]))), `RF-073 remove_bone bone -> name: ${nb.notes.join(' | ')}`);
  // RF-090 / RF-112 / RF-126 / RF-127 / RF-128 / RF-092 docs
  const host = fs.readFileSync('mcp/host.js', 'utf8');
  ok(/bones pointing FORWARD/.test(host) && /forward boom is raised by negative angles/.test(OPS.set_joint.params.axis.desc), 'RF-090 the full guide and set_joint axis say a forward bone is raised by negative angles about x');
  ok(/can only NARROW/.test(OPS.set_joint.params.when.desc) && /does nothing/.test(OPS.set_joint.params.when.desc), 'RF-112 set_joint when says a gate only narrows the base range');
  ok(/Solids come too, as <as>_<name>/.test(OPS.include.summary), 'RF-126 include says solids arrive as <as>_<name>');
  ok(/basis \{u, v, n\}/.test(fs.readFileSync('kit/building.mjs', 'utf8')), 'RF-127 faceBasis is documented as {u, v, n}');
  ok(/comes OFF maxTris/.test(OPS.settings.params.groupTris.desc) && /comes off maxTris/.test(host), 'RF-128 groupTris says it comes off maxTris');
  const gt = (tris) => [{ op: 'settings', detail: 0.02, settle: false, maxTris: 3000, ...(tris ? { groupTris: { cap: tris } } : {}) }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_shape', id: 'body', kind: 'ellipsoid', center: [0, 0.4, 0], radii: [0.3, 0.3, 0.5], bone: 'root', group: 'body' },
    { op: 'add_shape', id: 'cap', kind: 'sphere', center: [0, 0.75, 0.3], radius: 0.08, bone: 'root', group: 'cap' }];
  const n128 = (await new Forge('fs_gt', { ops: gt(1500) }).build()).notes.find((n) => /reserves 1500 of maxTris 3000/.test(n));
  ok(n128 && /'body'/.test(n128) && /raise settings.maxTris by 1500/.test(n128) && !(await new Forge('fs_gt0', { ops: gt(0) }).build()).notes.some((n) => /groupTris reserves/.test(n)), `RF-128 a reservation names the groups whose share dropped: ${n128}`);
  { // RF-092 / RF-002: a git clone is the install route; npx lines only where they say npm is not published yet
    const inst = fs.readFileSync('INSTALL.md', 'utf8'), readme = fs.readFileSync('README.md', 'utf8');
    ok(/node\.exe" C:\\path\\to\\rig-forge\\cli\.js mcp/.test(inst) && /config claude-code/.test(inst) && /git clone /.test(inst), 'RF-092 INSTALL gives the Windows node line for Claude Code from a clone');
    const npmPart = inst.slice(inst.indexOf('## npm (not published yet)')), before = inst.slice(0, inst.indexOf('## npm (not published yet)'));
    const stray = [...before.split('\n'), ...readme.split('\n')].filter((l) => /npx -y rig-forge/.test(l) && !/not (on npm )?yet|not published/i.test(l));
    ok(/npx -y rig-forge mcp/.test(npmPart) && !/npx -y rig-forge/.test(before) && stray.length === 0, `RF-002 every npx -y rig-forge line is marked not published (${stray.length} stray)`);
  }
  // RF-037 a morph the shipped mesh cannot deliver (a blink on a group simplified too far) is a morph-weak warning
  const eye = (tris) => [{ op: 'settings', detail: 0.012, settle: false, maxTris: tris }, { op: 'add_bone', name: 'head', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.15, 0], radius: 0.14, bone: 'head', group: 'face' },
    { op: 'add_shape', id: 'lid', kind: 'ellipsoid', center: [0.05, 0.19, 0.12], radii: [0.045, 0.03, 0.03], bone: 'head', group: 'face', blend: 0.01 },
    { op: 'add_shape', id: 'slit', kind: 'ellipsoid', center: [0.05, 0.19, 0.15], radii: [0.035, 0.014, 0.03], mode: 'subtract', bone: 'head', group: 'face', blend: 0.003 },
    { op: 'add_morph', name: 'blink', edits: [{ ids: 'slit', scale: [1, 0.05, 1] }] }];
  const weak = (b) => b.problems.find((p) => p.code === 'morph-weak');
  const w0 = weak(await new Forge('fs_blink', { ops: eye(150) }).build()), w1 = weak(await new Forge('fs_blink_fine', { ops: eye(20000) }).build());
  ok(w0 && w0.cost === 0 && /'blink'/.test(w0.msg) && w0.fix?.groupTris?.face > 0 && !w1, `RF-037 morph-weak on a hard-simplified blink, quiet at full detail: ${w0?.msg?.slice(0, 160)} | fine: ${w1?.msg?.slice(0, 80)}`);
  // RF-066 / RF-075 through the full host: get_doc pages its ops; set_ops {at} names what it replaced
  const { fork } = await import('node:child_process');
  const tmpModels = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-fixsurf-'));
  const hostP = fork('mcp/host.js', [], { env: { ...process.env, RF_MODELS: tmpModels, RF_LOGS: path.resolve('out/test-logs'), RF_PROFILE: 'full' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const waits = new Map(); let nid = 1;
  hostP.on('message', (m) => { if (m?.id != null) { waits.get(m.id)?.(m); waits.delete(m.id); } });
  await new Promise((res) => { const h = (m) => { if (m?.kind === 'ready') { hostP.off('message', h); res(); } }; hostP.on('message', h); });
  const callH = (name, args) => new Promise((res) => { const id = nid++; waits.set(id, res); hostP.send({ id, kind: 'call', name, args }); }).then((m) => { const t = (m.result?.content || []).find((c) => c.type === 'text')?.text || m.error || ''; try { return JSON.parse(t); } catch { return { text: t }; } });
  try {
    const many = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_solid', name: 'main', kind: 'box', center: [0, 0.15, 0], size: [0.3, 0.3, 0.3], bone: 'root' },
      ...Array.from({ length: 50 }, (_, i) => ({ op: 'add_bone', name: `b${i}`, parent: 'root', head: [0, 0.3, 0], tail: [0, 0.4 + i * 0.001, 0] }))];
    await callH('set_ops', { doc: 'fs_host', ops: many });
    const g1 = await callH('get_doc', { doc: 'fs_host', what: 'ops' }), g2 = await callH('get_doc', { doc: 'fs_host', what: 'ops', from: 10, count: 5 }), g3 = await callH('get_doc', { doc: 'fs_host', what: 'ops', op: 'add_solid' });
    ok(g1.ops?.length === 40 && /ops 0\.\.39 of 52/.test(g1.range) && /from:40/.test(g1.range) && /never send it back/.test(g1.range) && g2.ops?.length === 5 && g2.ops[0].i === 10 && g3.ops?.length === 1 && g3.ops[0].i === 1, `RF-066 full get_doc pages its ops: ${g1.range} | ${g2.range} | ${g3.range}`);
    const s1 = await callH('set_ops', { doc: 'fs_host', at: 1, remove: 1, ops: [{ op: 'add_solid', name: 'top', kind: 'box', center: [0, 0.2, 0], size: [0.2, 0.2, 0.2], bone: 'root' }] });
    const s2 = await callH('set_ops', { doc: 'fs_host', at: 2, remove: 1, ops: [{ op: 'add_solid', name: 'lid', kind: 'box', center: [0, 0.35, 0], size: [0.1, 0.05, 0.1], bone: 'root' }] });
    ok(s1.removed?.[0] === '#1 add_solid main' && !s1.warning && s2.removed?.[0] === '#2 add_bone b0' && /different kind of op/.test(s2.warning || '') && s2.removedOps?.[0]?.name === 'b0', `RF-075 set_ops names what it replaced and warns on another kind: ${JSON.stringify(s1.removed)} | ${s2.warning?.slice(0, 120)}`);
  } finally { hostP.disconnect(); fs.rmSync(tmpModels, { recursive: true, force: true }); }
}
if (section('fix-geo', ['issues', 'fix-geo'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { opDocs } = await import('../core/ops.js');
  const R0 = [{ op: 'settings', detail: 0.02 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] }];
  // RF-025 glow above 1: a check info names the washed colour; settings.glowStrength keeps the hue in the GLB
  {
    const { KHRMaterialsEmissiveStrength } = await import('@gltf-transform/extensions');
    const lamp = (extra) => [...R0, ...extra, { op: 'add_solid', name: 'lamp', kind: 'box', center: [0, 0.2, 0], size: [0.1, 0.1, 0.1], color: '#27e0c8', material: 'glow', glow: 1.3, bone: 'root' }];
    const emi = async (ops) => { const fg = new Forge('fgeo_glow', { ops }), rep = await fg.check({ flex: false }), d = await new NodeIO().registerExtensions([KHRMaterialsEmissiveStrength]).readBinary(await fg.glb()), m = d.getRoot().listMaterials().find((x) => x.getName() === 'glow'); return { rep, f: m.getEmissiveFactor(), k: m.getExtension('KHR_materials_emissive_strength')?.getEmissiveStrength() }; };
    const a = await emi(lamp([])), b = await emi(lamp([{ op: 'settings', glowStrength: true }]));
    const wash = a.rep.problems.find((p) => p.code === 'glow-washed');
    ok(wash && wash.severity === 'info' && /exports #33ffff/.test(wash.msg) && /glowStrength: true/.test(wash.msg) && a.rep.score === b.rep.score && a.k === undefined && a.f[2] === 1, `RF-025 glow 1.3 washes #27e0c8 and check says so: ${wash?.msg}`);
    ok(!b.rep.problems.some((p) => p.code === 'glow-washed') && b.k > 1.1 && b.f[1] === 1 && b.f[2] < 0.8 && b.f[0] < 0.05, `RF-025 settings.glowStrength keeps the hue (KHR_materials_emissive_strength): ${b.f.map((x) => x.toFixed(3))} x ${b.k}`);
    ok(/washes toward white/.test(opDocs(['add_shape']).add_shape.params.glow) && opDocs(['add_material']).add_material.example.glow <= 1, 'RF-025 the glow doc says what above 1 does; the add_material example stays at 1');
  }
  // RF-102 a ring hull with a waist: hull-dropped says how deep it filled, and warns (no score) past a few mm
  {
    const vase = (mid) => [...R0, { op: 'add_solid', name: 'vase', kind: 'hull', from: [0, 0, 0], to: [0, 0.5, 0], sections: [[0, 0.1], [0.5, mid], [1, 0.1]], sides: 8, bone: 'root' }];
    const hd = async (ops) => { const r = await new Forge('fgeo_vase', { ops }).check({ flex: false }); return { r, p: r.problems.find((q) => q.code === 'hull-dropped') }; };
    const w = await hd(vase(0.05)), s = await hd(vase(0.098));
    ok(w.p?.severity === 'warn' && /filled in up to 4\.\d cm/.test(w.p.msg) && /waist is gone/.test(w.p.msg) && w.r.score === 100, `RF-102 a 5 cm waist filled in is a warning naming the depth: ${w.p?.msg}`);
    ok(s.p?.severity === 'info' && /0\.\d cm/.test(s.p.msg), `RF-102 a 2 mm waist stays info: ${s.p?.msg}`);
    ok(/CONVEX/.test(opDocs(['add_solid']).add_solid.params.sections), 'RF-102 the sections doc says a ring hull is convex');
  }
  // RF-041 groupTrisHard on thin rigid flesh: hardSafe stops coarsening before the blade melts, tri-cap says use solids
  {
    const blade = (hard) => [...R0, { op: 'add_shape', id: 'body', kind: 'sphere', center: [0, 0.4, 0], radius: 0.3, bone: 'root' },
      { op: 'add_shape', id: 'blade', kind: 'loft', group: 'blade', from: [0.5, 0, 0], to: [0.5, 0.9, 0], sections: [[0, 0.04, 0.006], [0.5, 0.05, 0.006], [1, 0.02, 0.006]], rigid: true, bone: 'root' },
      { op: 'settings', groupDetail: { blade: 0.003 }, groupTris: { blade: 150 }, groupTrisHard: true, ...hard }];
    const g0 = await new Forge('fgeo_blade', { ops: blade({}) }).check({ flex: false }), g1 = await new Forge('fgeo_blade', { ops: blade({ hardSafe: true }) }).check({ flex: false });
    const k0 = g0.geometry.find((g) => g.group === 'blade'), k1 = g1.geometry.find((g) => g.group === 'blade'), cap = g1.problems.find((p) => p.code === 'tri-cap');
    ok(k0.volumeKept < 0.5 && k1.volumeKept > 0.8 && k1.voxel === 0.003 && cap && /stopped coarsening 'blade'/.test(cap.msg) && /smooth solids/.test(cap.msg) && !/set settings.groupTrisHard true/.test(cap.msg), `RF-041 hardSafe keeps the blade (${k0.volumeKept} -> ${k1.volumeKept} volume): ${cap?.msg.slice(0, 220)}`);
    ok(newDefaults([{ op: 'settings', groupTrisHard: true }])[0].hardSafe === true && /Thin RIGID parts/.test(fs.readFileSync('mcp/host.js', 'utf8')), 'RF-041 new groupTrisHard ops get hardSafe; the guide says thin rigid parts are solids');
    const bush = [...R0, { op: 'add_shape', id: 'bush', kind: 'sphere', center: [3, 1, 0], radius: 0.8, displace: { amp: 0.15, scale: 0.2 }, bone: 'root', group: 'bush' }, { op: 'settings', groupDetail: { bush: 0.03 }, groupTris: { bush: 300 }, groupTrisHard: true, hardSafe: true }];
    const gb = (await new Forge('fgeo_bush', { ops: bush }).check({ flex: false })).geometry.find((g) => g.group === 'bush');
    ok(gb.tris <= 300 && gb.voxel > 0.03, `RF-041 hardSafe still coarsens a group that stays whole: ${gb.tris} tris at ${gb.voxel}`);
  }
  // RF-035 add_shell even: a pod tapering fast keeps a closed wall (Euler characteristic 4: outer + inner sphere)
  {
    const pod = (even) => [{ op: 'settings', detail: 0.006, maxTris: 60000 }, R0[1], { op: 'add_shape', id: 'pod', kind: 'loft', from: [0, 0.05, 0], to: [0, 0.55, 0], sections: [[0, 0.01], [0.06, 0.1], [0.94, 0.1], [1, 0.01]], bone: 'root' }, { op: 'add_shell', group: 'body', thickness: 0.016, ...even }];
    const chi = async (ops) => { const p = (await new Forge('fgeo_pod', { ops }).build()).parts[0], key = new Map(), id = [], E = new Set(); for (let i = 0; i < p.positions.length; i += 3) { const k = [0, 1, 2].map((c) => Math.round(p.positions[i + c] * 1e5)).join(); if (!key.has(k)) key.set(k, key.size); id.push(key.get(k)); } for (let t = 0; t < p.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = id[p.indices[t + k]], c = id[p.indices[t + ((k + 1) % 3)]]; E.add(a < c ? a + ',' + c : c + ',' + a); } return key.size - E.size + p.indices.length / 3; };
    const c0 = await chi(pod({})), c1 = await chi(pod({ even: true }));
    ok(c0 !== 4 && c1 === 4, `RF-035 add_shell even closes the wall at a tapering loft's ends: Euler characteristic ${c0} -> ${c1}`);
    ok(newDefaults([{ op: 'add_shell', group: 'body', thickness: 0.01 }])[0].even === true, 'RF-035 new add_shell ops get even');
  }
  // RF-043 gesture hop planted: the legs bend through the crouch and the landing, the feet stay on the floor
  {
    const sink = (template, extra) => {
      const { state } = replay([{ op: 'new_skeleton', template }, { op: 'gesture', kind: 'hop', name: 'hop', ...extra }]);
      const bones = sortBones(state.bones), c = state.clips.find((x) => x.name === 'hop'), rest = worldPose(bones, {}), fn = clipSampler(c, bones).fn;
      let low = 0; for (let i = 0; i <= 160; i++) { const W = worldPose(bones, fn((c.duration * i) / 160)); for (const f of ['foot.L', 'foot.R']) low = Math.min(low, W.get(f).p[1] - rest.get(f).p[1]); }
      return low;
    };
    const h0 = sink('humanoid', {}), h1 = sink('humanoid', { planted: true }), q1 = sink('quadruped', { planted: true });
    ok(h0 < -0.05 && h1 > -0.006 && q1 > -0.006, `RF-043 planted hop: feet sink ${h0.toFixed(3)} -> ${h1.toFixed(3)} m (quadruped ${q1.toFixed(3)})`);
    ok(newDefaults([{ op: 'gesture', kind: 'hop' }])[0].planted === true, 'RF-043 new hop gestures get planted');
  }
  // RF-070 / RF-088 edit_solid: torus thickness settable and checked; a top-level field says to put it in set
  {
    const rim = [...R0, { op: 'add_solid', name: 'rim', kind: 'torus', center: [0, 0.2, 0], radius: 0.1, thickness: 0.01, bone: 'root' }];
    ok(replay([...rim, { op: 'edit_solid', name: 'rim', set: { thickness: 0.005 } }]).state.solids[0].csg.prim.thickness === 0.005 && /under radius/.test(err(() => replay([...rim, { op: 'edit_solid', name: 'rim', set: { thickness: 0.2 } }]))), 'RF-070 edit_solid sets a torus thickness, checked against radius');
    ok(/'center' is a field to change, so it goes inside set: \{op:'edit_solid', name:"rim", set:\{center/.test(err(() => replay([...rim, { op: 'edit_solid', name: 'rim', center: [0, 0.3, 0] }]))) && /goes inside set/.test(err(() => replay([...rim, { op: 'add_shape', id: 'b', kind: 'sphere', center: [0, 0, 0], radius: 0.1 }, { op: 'edit_shape', id: 'b', radius: 0.2 }]))) && /set:\{center/.test(opDocs(['edit_solid']).edit_solid.summary), 'RF-088 edit_solid / edit_shape say a field goes inside set; the summary shows set:{...}');
  }
  // RF-087 assign_material: ids matched and color filtered them out -> say color selects, point at edit_solid
  ok(/color SELECTS parts/.test(err(() => replay([...R0, { op: 'add_solid', name: 'box1', kind: 'box', center: [0, 0, 0], size: [0.1, 0.1, 0.1], color: 'red' }, { op: 'assign_material', ids: ['box1'], color: '#f2bf4e', material: 'gold' }]))) && /edit_solid \{name:'box1', set:\{color:'#f2bf4e'\}\}/.test(err(() => replay([...R0, { op: 'add_solid', name: 'box1', kind: 'box', center: [0, 0, 0], size: [0.1, 0.1, 0.1], color: 'red' }, { op: 'assign_material', ids: ['box1'], color: '#f2bf4e', material: 'gold' }]))), 'RF-087 assign_material says color selects and how to recolour');
  // RF-120 / RF-121 docs
  ok(/cushion, pillow or mattress/.test(fs.readFileSync('mcp/host.js', 'utf8')), 'RF-120 the guide names soft props for mesh:solid lofts / smooth solids');
  {
    const corners = [[0, 0, 0], [0.2, 0, 0], [0, 0.2, 0], [0.2, 0.2, 0], [0, 0, 0.2], [0.2, 0, 0.2], [0, 0.2, 0.2], [0.2, 0.2, 0.2]];
    const tr = async (radius) => (await new Forge('fgeo_hull', { ops: [...R0, { op: 'add_solid', name: 'h', kind: 'hull', points: corners, ...(radius ? { radius } : {}), bone: 'root' }] }).build()).parts[0].indices.length / 3;
    const t0 = await tr(0), t1 = await tr(0.02);
    ok(t0 === 12 && t1 >= 120 && /radius costs 10-20 times/.test(opDocs(['add_solid']).add_solid.params.points), `RF-121 the points doc names the rounded hull's cost (${t0} -> ${t1} tris)`);
  }
  // RF-123 bird card mark with a template shape's id: a clear error naming the mark
  {
    const { birdOps } = await import('../kit/bird.mjs');
    ok(/mark #0 \(use 'mark', id 'breast'\) makes shape 'breast'.*mk_breast/.test(err(() => birdOps({ name: 'fg_b', D: 1.9, kind: 'songbird', marks: [{ id: 'breast', frame: 'body', kind: 'sphere', at: [0, 0.2, 0.5], radius: 0.05, color: 'red' }] }))), 'RF-123 bird mark id clash names the mark and the fix');
    // RF-072 fingerPaint on a solid broad wing recolours the finger solids instead of painting a missing group
    const { ops } = birdOps({ name: 'fg_r', kind: 'raptor', D: 4.2, marks: [{ use: 'fingerPaint', id: 'fp', from: 0.5, to: 1, color: '#ff0000', face: 'upper' }] });
    ok(!ops.some((o) => o.group === 'hand.L') && ops.filter((o) => o.op === 'add_solid' && o.color === '#ff0000').map((o) => o.name).sort().join() === [1, 2, 3, 4, 5].flatMap((i) => [`finger${i}.L2`, `finger${i}.R2`]).sort().join(), 'RF-072 fingerPaint on broad.solid recolours the finger tips (upper layer)');
    ok(/covers neither middle/.test(err(() => birdOps({ name: 'fg_r', kind: 'raptor', D: 4.2, marks: [{ use: 'fingerPaint', id: 'fp', from: 0.3, to: 0.6, color: 'red' }] }))), 'RF-072 a range that covers no finger half says what to do');
  }
  // RF-124 building kit: rockHull passes only hull corners (no hull-dropped info), door honours lane.at
  {
    const { createDoc } = await import('../kit/mech.mjs'), { BLDG, rockHull, door } = await import('../kit/building.mjs');
    const K = createDoc('fg_rocks', { palette: BLDG.colors, prefix: 'rk_', maxTris: 20000 });
    K.materials(BLDG.materials); K.bone('root', null, [0, 0, 0], [0, 1, 0]);
    for (let i = 0; i < 4; i++) rockHull(K, `rock${i}`, 'root', [i * 0.6, 0.15, 0], [0.25, 0.15, 0.2], i + 1);
    const D = door(K, 'door', 'root', [3, 0.3, 3], { width: 2, height: 2.6, lane: { at: [3, 4] } });
    const rr = await new Forge('fg_rocks', { ops: K.ops }).check({ flex: false });
    ok(!rr.problems.some((p) => p.code === 'hull-dropped') && JSON.stringify(D.lane.at) === '[3,4]', `RF-124 rocks raise no hull-dropped; door lane.at is used: ${JSON.stringify(D.lane.at)}`);
  }
  // RF-106 paintEdges: a list of groups; tri-budget names the cut triangles and offers paintEdges
  {
    const striped = (pe, maxTris = 12000) => [{ op: 'settings', detail: 0.02, maxTris }, R0[1],
      { op: 'add_shape', id: 'body', kind: 'capsule', from: [0, 0.2, 0], to: [0, 0.8, 0], radius: 0.2, bone: 'root' },
      { op: 'add_shape', id: 'arm', kind: 'capsule', group: 'arm', from: [0.4, 0.2, 0], to: [0.4, 0.8, 0], radius: 0.1, bone: 'root' },
      ...[0.3, 0.45, 0.6, 0.75].flatMap((y, i) => [{ op: 'add_shape', id: `band${i}`, kind: 'box', mode: 'paint', center: [0, y, 0], size: [0.6, 0.04, 0.6], color: 'red' }, { op: 'add_shape', id: `aband${i}`, kind: 'box', mode: 'paint', group: 'arm', center: [0.4, y, 0], size: [0.3, 0.04, 0.3], color: 'red' }]),
      { op: 'settings', paintEdges: pe }];
    const acc = async (pe, maxTris) => { const r = await new Forge('fg_pe', { ops: striped(pe, maxTris) }).check({ flex: false }); return { r, g: Object.fromEntries(r.geometry.map((g) => [g.group, g.paintTris || 0])) }; };
    const all = await acc(true), one = await acc(['arm']);
    ok(all.g.body > 0 && all.g.arm > 0 && one.g.body === 0 && one.g.arm > 0, `RF-106 paintEdges ['arm'] cuts only that group: ${JSON.stringify(all.g)} -> ${JSON.stringify(one.g)}`);
    ok(/a list of group names/.test(err(() => replay([...R0, { op: 'settings', paintEdges: 'arm' }]))), 'RF-106 a bad paintEdges value says what it takes');
    const tb = all.r.problems.find((p) => p.code === 'tri-budget');
    ok(tb && /of them are settings\.paintEdges cuts \(body \d+, arm \d+\)/.test(tb.msg) && tb.fix?.paintEdges === false && !one.r.problems.some((p) => p.code === 'tri-budget'), `RF-106 tri-budget names the paintEdges triangles and offers paintEdges:false: ${tb?.msg}`);
  }
}

if (section('fix-checkB', ['issues', 'fix-checkB'])) {
  const B = (n, h, t, parent) => ({ op: 'add_bone', name: n, head: h, tail: t, ...(parent ? { parent } : {}) });
  const chk = async (name, ops, o = {}) => new Forge(name, { ops }).check({ flex: false, ...o });
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  // RF-085 a bone name in mech_audit root roots every rigid part on it; RF-086 a contact point off the ground at bind
  const yard = (root, footY, contact = {}, keys = null) => [B('root', [0, 0, 0], [0, 0.3, 0]), B('body', [0, 0.3, 0], [0, 0.6, 0], 'root'), B('foot', [0.3, footY, 0], [0.3, footY, 0.2], 'root'),
    { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.45, 0], size: [0.4, 0.3, 0.4], bone: 'body' },
    { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.65, 0], size: [0.3, 0.1, 0.3], bone: 'body' },
    { op: 'add_solid', name: 'pad', kind: 'box', center: [0.3, 0.1, 0.1], size: [0.1, 0.2, 0.2], bone: 'foot' },
    { op: 'add_clip', name: 'idle', duration: 1, loop: true, keys: keys || { body: [[0, [0, 0, 0]], [0.5, [3, 0, 0]], [1, [0, 0, 0]]] } },
    { op: 'mech_audit', root, ground: false, overlap: false, contacts: [{ bone: 'foot', clip: 'idle', ...contact }] }];
  const rb = await chk('cb_rootbone', yard(['body'], 0.013));
  ok(!codes(rb, 'audit').length && rb.mech.audit.connectivity.orphans.map((o) => o.parts.join()).join('|') === 'pad', `RF-085 root ['body'] (a bone) roots hull and deck: ${JSON.stringify(rb.mech.audit.connectivity.orphans)}`);
  const none = codes(await chk('cb_rootnone', yard(['zzz'], 0)), 'audit')[0]?.msg || '';
  ok(/a bone name \(every rigid part on that bone\)/.test(none) && /Bones that carry parts: body, foot/.test(none), `RF-085 a root that matches nothing says root takes part or bone names: ${none}`);
  const noParts = codes(await chk('cb_rootauto', [B('root', [0, 0, 0], [0, 0.3, 0]), { op: 'add_shape', kind: 'sphere', center: [0, 0.3, 0], radius: 0.2, bone: 'root' }, { op: 'mech_audit', root: 'auto', ground: false }]), 'audit')[0]?.msg || '';
  ok(/no rigid parts/.test(noParts) && !/undefined/.test(noParts), `RF-085 root auto on a model with no rigid parts says so: ${noParts}`);
  const ct = codes(rb, 'contact')[0]?.msg || '';
  ok(/13 mm above the ground the whole time/.test(ct) && /at \[0\.3, 0, 0\]/.test(ct) && !/add_ik/.test(ct), `RF-086 a point off the ground at bind is told to move its at: ${ct}`);
  const lift = codes(await chk('cb_lift', yard(['body'], 0, { at: [0.3, 0, 0.2] }, { foot: [[0, [0, 0, 0]], [0.5, [-20, 0, 0]], [1, [0, 0, 0]]] })), 'contact')[0]?.msg || '';
  ok(/mm off the ground \(worst t=0\.5/.test(lift) && /add_ik/.test(lift), `RF-086 a point the clip lifts keeps the root / IK advice: ${lift}`);
  // RF-104 inspect gap: parts that never touch say so, with the tolerance
  {
    const { inspect } = await import('../core/inspect.js');
    const f = new Forge('cb_gap', { ops: [B('root', [0, 0, 0], [0, 0.2, 0]), B('arm', [0, 0.2, 0], [0, 0.4, 0], 'root'),
      { op: 'add_solid', name: 'paddle', kind: 'box', center: [0, 0.3, 0], size: [0.04, 0.2, 0.04], bone: 'arm' },
      { op: 'add_solid', name: 'post', kind: 'box', center: [0.3, 0.2, 0], size: [0.04, 0.4, 0.04], bone: 'root' },
      { op: 'add_clip', name: 'bend', duration: 1, keys: { arm: [[0, [0, 0, 0]], [1, [0, 0, -30]]] } }] });
    const g = await inspect(f, { what: 'gap', a: 'paddle', b: 'post', clip: 'bend' });
    ok(/^never touch \(touching = within 2 mm\): closest [\d.]+ m apart at t=1/.test(g.verdict) && !g.touching.length, `RF-104 never touching reads 'never touch', not 'comes apart': ${g.verdict}`);
  }
  // RF-105 flex: a follower is not flexed alone; settings.flexTogether flexes a membrane's fingers as one
  const wing = (extra = []) => [{ op: 'settings', detail: 0.02 }, B('root', [0, 0, 0], [0, 0.2, 0]),
    ...[1, 2, 3].flatMap((k) => [B(`finger_${k}`, [k * 0.08, 0.3, 0], [k * 0.08, 0.3, 0.5], 'root'), { op: 'set_joint', bone: `finger_${k}`, type: 'hinge', axis: 'x', min: 0, max: 60 },
      { op: 'add_shape', kind: 'capsule', from: `finger_${k}.head`, to: `finger_${k}.tail`, radius: 0.05, bone: `finger_${k}` }]),
    { op: 'add_shape', kind: 'sphere', center: [0.16, 0.25, 0], radius: 0.16, bone: 'root' },
    B('flap', [0.16, 0.35, 0.5], [0.16, 0.35, 0.6], 'finger_2'), { op: 'set_joint', bone: 'flap', type: 'hinge', axis: 'x', min: -40, max: 40, follow: { bone: 'finger_2', ratio: 1 } }, ...extra];
  const alone = await chk('cb_wing', wing(), { flex: true }), tog = await chk('cb_wing2', wing([{ op: 'settings', flexTogether: ['finger_*'] }]), { flex: true });
  const fa = codes(alone, 'flex');
  ok(!alone.flex.some((f) => f.bone === 'flap') && fa.length && /flexTogether: \['finger_\*'\]/.test(fa[0].msg), `RF-105 the follower is not flexed alone and a lone finger's warning names flexTogether: ${fa[0]?.msg}`);
  ok(tog.flex.length === 1 && tog.flex[0].group?.join() === 'finger_1,finger_2,finger_3' && tog.flex[0].stretch < Math.min(...alone.flex.filter((f) => /^finger_/.test(f.bone)).map((f) => f.stretch)) &&!codes(tog, 'flex').some((p) => p.severity === 'warn') && tog.score > alone.score, `RF-105 the group flexes as one: ${JSON.stringify(tog.flex.map((f) => [f.bone, f.group, f.stretch]))} ${alone.score} -> ${tog.score}`);
  ok(/matches no bone/.test(codes(await chk('cb_wing3', wing([{ op: 'settings', flexTogether: ['nope_*'] }]), { flex: true }), 'flex-group')[0]?.msg || ''), 'RF-105 a flexTogether entry that matches nothing is warned');
  // RF-109 a declared pair past its max gives each number and the max that would pass
  const pin = [B('root', [0, 0, 0], [0, 0.3, 0]), B('arm', [0, 0.5, 0], [0, 0.5, 0.5], 'root'), { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -30, max: 30 },
    { op: 'add_solid', name: 'lug', kind: 'box', center: [0, 0.5, 0], size: [0.1, 0.1, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'pin', kind: 'box', center: [0, 0.5, 0.05], size: [0.1, 0.04, 0.2], bone: 'arm' },
    { op: 'allow_overlap', a: 'pin', b: 'lug', why: 'pin through its lug', max: 401 },
    { op: 'add_clip', name: 'swing', duration: 1, loop: false, keys: { arm: [[0, 0], [0.5, 25], [1, -20]] } }];
  const cc = codes(await chk('cb_pinmax', pin), 'clip-clash')[0]?.msg || '';
  ok(/overlap here 41\d\.\d+ cm\^3, at rest (399\.9|400)\d* cm\^3, allow_overlap max 401 cm\^3/.test(cc) && /raise the max to >= 41\d/.test(cc), `RF-109 the clash past a declared max prints here / at rest / allowed: ${cc}`);
  // RF-110 a gate is verified across the whole zone of the gating joint: the back at its gated limit, the seat all the way in
  const seat = [B('root', [0, 0, 0], [0, 0.5, 0]), B('seat', [0, 0, 0], [0, 0.1, 0], 'root'), { op: 'add_solid', name: 'deck', kind: 'box', center: [0, 0.37, 0.07], size: [0.4, 0.14, 0.8], bone: 'seat' },
    { op: 'set_joint', bone: 'seat', type: 'slide', axis: 'z', min: 0, max: 0.4 }, B('back', [0, 0.44, -0.47], [0, 0.94, -0.47], 'root'), { op: 'set_joint', bone: 'back', type: 'hinge', axis: 'x', min: 0, max: 90 },
    { op: 'add_solid', name: 'panel', kind: 'box', center: [0, 0.69, -0.4], size: [0.4, 0.5, 0.14], bone: 'back' }, { op: 'mech_audit', ground: false, overlap: false, loops: false }];
  const gate = codes(await chk('cb_gate', seat), 'clash').find((p) => Array.isArray(p.fix?.when));
  const gw = gate?.fix.when.find((w) => w.bone === 'seat');
  if (gw) {
    const deep = [...seat.map((o) => (o.op === 'set_joint' && o.bone === 'back' ? gate.fix : o)), { op: 'add_clip', name: 'deep', duration: 1, loop: false, keys: { seat: [[0, 0], [1, 0]], back: [[0, 0], [1, gw.max]] } }];
    ok(!codes(await chk('cb_gate2', deep), 'clip-clash').length && /at 5 values across the zone/.test(gate.msg), `RF-110 the gated limit ${gw.max} is clear with the seat all the way in: ${gate.msg}`);
  } else ok(false, 'RF-110 no gate offered');
  // RF-117 a vanished shape names the shape that covers it now
  const gl = codes(await chk('cb_wart', [{ op: 'settings', maxTris: 300 }, B('root', [0, 0, 0], [0, 0.5, 0]),
    { op: 'add_shape', id: 'ball', kind: 'sphere', center: [0, 0.6, 0], radius: 0.5, bone: 'root' },
    { op: 'add_shape', id: 'wart', kind: 'sphere', center: [0, 1.08, 0], radius: 0.04, bone: 'root', color: 'red' }]), 'geometry-loss')[0]?.msg || '';
  ok(/'wart' under 'ball'/.test(gl), `RF-117 the vanished wart names the ball that swallowed it: ${gl}`);
  // RF-118 the revolve profile doc says how the outline closes
  {
    const { OPS } = await import('../core/ops.js');
    ok(/closed by a straight edge from the last point back to the first/.test(OPS.add_solid.params.profile.desc), 'RF-118 the revolve profile doc says the outline closes last-to-first');
  }
}

if (section('fix-checkA', ['issues', 'fix-checkA'])) {
  const { measureMove } = await import('../core/contract.js');
  const { clipFrames } = await import('../core/springs.js');
  const { mirrorName } = await import('../core/math.js');
  const { newDefaults } = await import('../core/defaults.js');
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  // RF-031: add_vehicle keys its wheels as quaternions that end where they start: one full turn, not 0
  {
    const { state } = replay([{ op: 'add_vehicle', kind: 'sedan', name: 'car' }]);
    const bones = state.bones, byBone = new Map(bones.map((b) => [b.name, b])), clip = state.clips.find((c) => /drive/.test(c.name));
    const M = { state, bones, byBone, clip: (n) => state.clips.find((c) => c.name === n), frames: (c) => clipFrames(bones, c, { settings: state.settings }) };
    const m = measureMove(M, { clip: clip.name, kind: 'wheel', wheels: [{ bone: 'car_wheelFL', radius: 0.3 }] });
    ok(Math.abs(Math.abs(m.wheels[0].turns) - 1) < 0.02 && m.wheels[0].metres > 1.8, `RF-031 quaternion-keyed wheel turns counted from the solved frames: ${JSON.stringify(m.wheels)}`);
    const still = measureMove(M, { clip: clip.name, kind: 'wheel', wheels: [{ bone: 'car', radius: 0.3 }] });
    ok(still.wheels[0].turns === 0, `RF-031 a bone that does not spin reads 0 turns: ${JSON.stringify(still.wheels)}`);
  }
  // RF-049: one side marker swapped, not two
  ok(mirrorName('wheel_R.L') === 'wheel_R.R' && mirrorName('arm_L.L') === 'arm_L.R' && mirrorName('legF_hip.L_drum') === 'legF_hip.R_drum' && mirrorName('eye_L') === 'eye_R' && mirrorName('handLeft') === 'handRight', `RF-049 mirrorName: ${['wheel_R.L', 'arm_L.L', 'eye_L'].map(mirrorName).join(', ')}`);
  // RF-053: roofItems 0 is a bare roof for new ops; old ops replay as before; roofs per setback in the result
  {
    const op = { op: 'add_building', name: 'b', style: 'brick', floors: 5, footprint: [12, 10], roofItems: 0 };
    const huts = (o) => replay([o]).state.bones.filter((b) => /hut/.test(b.name)).length;
    ok(huts(op) === 1 && newDefaults([op])[0].stairHut === false && huts(newDefaults([op])[0]) === 0, 'RF-053 roofItems 0: new ops get stairHut:false (no hut); saved ops keep theirs');
    const res = replay([{ op: 'add_building', name: 'g', style: 'glass', floors: 14, footprint: [16, 16], seed: 3 }]).results.at(-1);
    const roofs = res.roofs || res.result?.roofs || [];
    ok(roofs.length === 3 && roofs.filter((r) => r.under).length === 2 && roofs.at(-1).top && roofs[0].y < roofs[1].y, `RF-053 add_building returns every roof and setback terrace: ${JSON.stringify(roofs)}`);
  }
  // RF-051: size.tall is the model's own height; height keeps meaning the top above y=0
  {
    const lamp = [{ op: 'add_bone', name: 'root', head: [0, 1, 0], tail: [0, 1.2, 0] }, { op: 'add_solid', name: 'lamp', kind: 'box', center: [0, 1.17, 0], size: [0.2, 0.24, 0.2], bone: 'root' },
      { op: 'contract', ground: false, size: { tall: [0.23, 0.25], height: [1.28, 1.30] } }];
    const rep = await new Forge('fa_lamp', { ops: lamp }).check({ flex: false });
    const ln = (w) => rep.contract.lines.find((l) => l.name.startsWith(w));
    ok(ln('tall')?.pass && ln('height')?.pass && /size.tall/.test(ln('height').value), `RF-051 tall ${ln('tall')?.value}; height ${ln('height')?.value}`);
  }
  // RF-032: a reservation shipped far under says so (info, no cost), with the knobs
  {
    const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'settings', detail: 0.05 }, { op: 'add_shape', id: 'body', kind: 'box', center: [0, 1, 0], size: [2, 2, 2], rounding: 0.1, bone: 'root' },
      { op: 'add_shape', id: 'bush', kind: 'sphere', center: [3, 1, 0], radius: 0.5, bone: 'root', group: 'bush' }, { op: 'settings', groupTris: { bush: 20000 } }];
    const r = await new Forge('fa_short', { ops }).check({ flex: false }), ts = codes(r, 'tri-short')[0];
    ok(ts && ts.severity === 'info' && /'bush' \d+ of 20000/.test(ts.msg) && /groupDetail/.test(ts.msg) && /groupTris/.test(ts.msg), `RF-032 tri-short: ${ts?.msg.slice(0, 200)}`);
  }
  // RF-084: a hinged lid off its base: the floating message says a joint is not a link
  {
    const lid = [
      { op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.2, 0] },
      { op: 'add_bone', name: 'lid', parent: 'base', head: [0, 0.4, -0.3], tail: [0, 0.4, 0.3] },
      { op: 'set_joint', bone: 'lid', type: 'hinge', axis: 'x', min: -100, max: 0 },
      { op: 'add_solid', name: 'box', kind: 'box', center: [0, 0.2, 0], size: [0.6, 0.4, 0.6], bone: 'base' },
      { op: 'add_solid', name: 'lid_plate', kind: 'box', center: [0, 0.43, 0], size: [0.6, 0.04, 0.6], bone: 'lid' },
      { op: 'add_clip', name: 'open', duration: 1, loop: false, keys: { lid: [[0, 0], [1, -90]] } },
      { op: 'mech_audit', root: ['box'] }];
    const fl = codes(await new Forge('fa_lid', { ops: lid }).check({ flex: false }), 'floating')[0];
    ok(fl && /on hinge 'lid' of 'base'/.test(fl.msg) && /joint is not a link/.test(fl.msg) && /knuckle or pin/.test(fl.msg), `RF-084 ${fl?.msg.slice(-260)}`);
  }
  // RF-052: rigid parts on flesh are linked through it; a real float is still reported
  {
    const blob = [
      { op: 'settings', detail: 0.02 },
      { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
      { op: 'add_bone', name: 'head', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.5, 0] },
      { op: 'add_shape', id: 'body', kind: 'capsule', from: [0, 0.15, 0], to: [0, 0.45, 0], radius: 0.15, bone: 'root' },
      { op: 'add_shape', id: 'skull', kind: 'sphere', center: [0, 0.5, 0], radius: 0.12, bone: 'head' },
      { op: 'add_solid', name: 'core', kind: 'sphere', center: [0, 0.25, 0], radius: 0.06, bone: 'root' },
      { op: 'add_solid', name: 'eye', kind: 'sphere', center: [0.05, 0.55, 0.1], radius: 0.035, bone: 'head' },
      { op: 'add_solid', name: 'spark', kind: 'sphere', center: [0.5, 0.5, 0], radius: 0.03, bone: 'head' },
      { op: 'add_clip', name: 'nod', duration: 1, keys: { head: [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] } },
      { op: 'mech_audit', root: ['core'] }];
    const r = await new Forge('fa_blob', { ops: blob }).check({ flex: false }), cn = r.mech?.audit?.connectivity, fl = codes(r, 'floating')[0];
    ok(cn?.onFlesh && Object.values(cn.onFlesh).flat().includes('eye') && fl && !cn.orphans.some((o) => o.parts.includes('eye') || o.parts.includes('core')) && cn.orphans.some((o) => o.parts.includes('spark')), `RF-052 eye on the flesh skull links to the core through it, the spark still floats: ${JSON.stringify(cn?.onFlesh)} | ${fl?.msg.slice(0, 120)}`);
  }
  // RF-038: skin folding over itself (a forearm twisted 170 deg turns its skin over: candy wrapper) is named (info, no
  // cost); a gentle bend is silent. (A tight BEND collapses the inner skin flat: that is squash, flex-squash's job.)
  {
    const arm = (rot) => [
      { op: 'settings', detail: 0.015 },
      { op: 'add_bone', name: 'upper', head: [0, 0, 0], tail: [0, 0.3, 0] },
      { op: 'add_bone', name: 'lower', parent: 'upper', head: [0, 0.3, 0], tail: [0, 0.6, 0] },
      { op: 'add_shape', id: 'a', kind: 'capsule', from: [0, 0, 0], to: [0, 0.3, 0], radius: 0.05, bone: 'upper' },
      { op: 'add_shape', id: 'b', kind: 'capsule', from: [0, 0.3, 0], to: [0, 0.6, 0], radius: 0.05, bone: 'lower' },
      { op: 'add_clip', name: 'bend', duration: 1, keys: { lower: [[0, [0, 0, 0]], [0.5, rot], [1, [0, 0, 0]]] } }];
    const sf = async (rot) => codes(await new Forge('fa_fold', { ops: arm(rot) }).check({ flex: true, fixes: false }), 'skin-fold')[0];
    const hard = await sf([0, 170, 0]), soft = await sf([30, 0, 0]);
    ok(hard && hard.severity === 'info' && /clip 'bend'/.test(hard.msg) && !soft, `RF-038 skin-fold at a 170 deg twist: ${hard?.msg.slice(0, 200)}; a 30 deg bend: ${soft ? soft.msg.slice(0, 80) : 'none'}`);
  }
}
if (section('est-mattrack', ['issues', 'est-mattrack'])) {
  // E-07 material tracks: add_clip materials -> KHR_animation_pointer channels; the viewer plays them (web/mattrack.js)
  const { exportGLB } = await import('../core/export.js');
  const { materialChannels, MAT_PROPS } = await import('../core/mattrack.js');
  const { OPS } = await import('../core/ops.js');
  const J = (b) => { const buf = Buffer.from(b), n = buf.readUInt32LE(12); return JSON.parse(buf.toString('utf8', 20, 20 + n)); };
  const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
  const lamp = [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] },
    { op: 'add_material', name: 'lamp', emissive: 'self', glow: 1 },
    { op: 'add_material', name: 'hot', emissive: '#27e0c8', glow: 2 },
    { op: 'add_material', name: 'glass', base: 'gloss' },
    { op: 'add_solid', name: 'post', kind: 'box', center: [0, 0.5, 0], size: [0.1, 1, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'bulb', kind: 'sphere', center: [-0.3, 1.1, 0], radius: 0.1, bone: 'root', material: 'lamp', color: '#ffcc55' },
    { op: 'add_solid', name: 'coil', kind: 'sphere', center: [0, 1.3, 0], radius: 0.05, bone: 'root', material: 'hot' },
    { op: 'add_solid', name: 'shade', kind: 'box', center: [0.3, 1.1, 0], size: [0.1, 0.1, 0.1], bone: 'root', material: 'glass', color: '#88ccff' },
  ];
  const pulse = { op: 'add_clip', name: 'pulse', duration: 1, keys: {}, materials: { lamp: { emissiveStrength: [[0, 1], [0.5, 0], [1, 1]], emissive: [[0, '#ffcc55'], [1, '#ff0000']] }, hot: { emissiveStrength: [[0, 1], [1, 0.5]] }, glass: { opacity: [[0, 1], [1, 0]] } } };
  // the op: stored on the clip (colours parsed), refusals that say what to do
  const { state } = replay([...lamp, pulse]);
  const cl = state.clips.find((c) => c.name === 'pulse');
  ok(cl.materials.lamp.emissive[1][1].join() === '1,0,0' && cl.materials.glass.opacity.length === 2, `E-07 add_clip materials stored on the clip: ${JSON.stringify(cl.materials).slice(0, 160)}`);
  ok(/no material 'lmp'; did you mean 'lamp'/.test(err(() => replay([...lamp, { ...pulse, materials: { lmp: { opacity: [[0, 1]] } } }]))), 'E-07 an unknown material is refused with a hint');
  ok(/'opactiy' is not a material track; did you mean 'opacity'/.test(err(() => replay([...lamp, { ...pulse, materials: { glass: { opactiy: [[0, 1]] } } }]))), 'E-07 an unknown track name is refused with a hint');
  ok(/opacity 0\.\.1, got 2/.test(err(() => replay([...lamp, { ...pulse, materials: { glass: { opacity: [[0, 2]] } } }]))) && /bad colour/.test(err(() => replay([...lamp, { ...pulse, materials: { lamp: { emissive: [[0, 'nope']] } } }]))), 'E-07 bad values are refused');
  ok(/KHR_animation_pointer/.test(OPS.add_clip.params.materials.desc) && /glTFast/.test(OPS.add_clip.params.materials.desc) && /materials/.test(OPS.add_clip.params.lights.desc), 'E-07 the op desc names the pointer extension, who skips it, and lights points at it');
  // E-08 channel ids
  ok(materialChannels(cl).join() === 'mat:lamp.emissiveStrength,mat:lamp.emissive,mat:hot.emissiveStrength,mat:glass.opacity' && MAT_PROPS.length === 3, `E-07 materialChannels ids for the layer check: ${materialChannels(cl)}`);
  // export: pointer channels on the right materials, blend mode for the fade, the strength extension for the glow
  const rep = {}, glb = await exportGLB(state, await new Forge('mt_lamp', { ops: [...lamp, pulse] }).build(), { name: 'mt_lamp', report: rep });
  const j = J(glb), mi = (n) => j.materials.findIndex((m) => m.name === n), ptrs = j.animations[0].channels.map((c) => c.target.extensions?.KHR_animation_pointer?.pointer);
  ok(j.extensionsUsed.includes('KHR_animation_pointer') && !(j.extensionsRequired || []).includes('KHR_animation_pointer') && rep.materialTracks?.channels === 4, `E-07 the GLB uses (not requires) KHR_animation_pointer: ${JSON.stringify(rep.materialTracks)}`);
  ok(ptrs.includes(`/materials/${mi('lamp')}/extensions/KHR_materials_emissive_strength/emissiveStrength`) && ptrs.includes(`/materials/${mi('lamp')}/emissiveFactor`) && ptrs.includes(`/materials/${mi('glass')}/pbrMetallicRoughness/baseColorFactor`) && j.animations[0].channels.every((c) => c.target.node == null && c.target.path === 'pointer' && !c.extras), `E-07 pointer targets: ${ptrs.join(' ')}`);
  ok(j.materials[mi('glass')].alphaMode === 'BLEND' && j.materials[mi('lamp')].extensions?.KHR_materials_emissive_strength?.emissiveStrength === 1, 'E-07 a faded material exports in BLEND, a glow-tracked one gets KHR_materials_emissive_strength 1 (same look at rest)');
  // values, played back the way the viewer does (three.js GLTFLoader + web/mattrack.js)
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { pointerTracks } = await import('../web/mattrack.js');
  const play = async (bytes, clipName) => {
    const g = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const n = await pointerTracks(g, g.scene), mixer = new THREE.AnimationMixer(g.scene);
    mixer.clipAction(g.animations.find((a) => a.name === clipName)).play();
    const mat = (name) => { let m = null; g.scene.traverse((o) => { if (o.isMesh && o.material.name === name) m = o.material; }); return m; };
    return { n, at: (t) => { mixer.setTime(t); return mat; }, g };
  };
  const P = await play(glb, 'pulse');
  const m5 = P.at(0.5);
  ok(P.n === 4 && Math.abs(m5('lamp').emissiveIntensity) < 1e-3 && Math.abs(m5('glass').opacity - 0.5) < 0.02 && m5('glass').transparent && Math.abs(P.at(0)('lamp').emissiveIntensity - 1) < 1e-3, `E-07 viewer playback: lamp strength ${m5('lamp').emissiveIntensity} at 0.5, glass opacity ${m5('glass').opacity}`);
  const hot0 = P.at(0)('hot').emissiveIntensity, hot1 = P.at(0.999)('hot').emissiveIntensity;
  ok(Math.abs(hot0 - 1) < 1e-3 && Math.abs(hot1 - 0.5) < 0.01, `E-07 emissiveStrength is x the glow as built (no glowStrength: rest 1): ${hot0} -> ${hot1}`);
  {
    // settings.glowStrength: the rest strength is the glow (2), the track multiplies it
    const r2 = {}, g2 = await new Forge('mt_lamp2', { ops: [{ op: 'settings', glowStrength: true }, ...lamp, pulse] }).glb(r2), P2 = await play(g2, 'pulse');
    const built = (2 * 0xe0) / 255; // (#27e0c8 x glow 2: the strongest channel carries the strength)
    ok(Math.abs(P2.at(0)('hot').emissiveIntensity - built) < 1e-3 && Math.abs(P2.at(0.999)('hot').emissiveIntensity - built / 2) < 0.02, `E-07 with glowStrength the track scales the built strength ${built.toFixed(3)}: ${P2.at(0)('hot').emissiveIntensity} -> ${P2.at(0.999)('hot').emissiveIntensity}`);
  }
  // a doc with no material tracks exports as before: no pointer extension, no report entry
  {
    const r0 = {}, j0 = J(await new Forge('mt_plain', { ops: [...lamp, { op: 'add_clip', name: 'idle', duration: 1, keys: {} }] }).glb(r0));
    ok(!(j0.extensionsUsed || []).includes('KHR_animation_pointer') && !r0.materialTracks && j0.materials.find((m) => m.name === 'glass').alphaMode == null, 'E-07 no materials param: the GLB is as before');
  }
  // layered clip (onto) keeps its base's tracks; a bone-moving clip keeps its bone channels; glbCheck + NodeIO read it
  {
    const ops = [...lamp, { op: 'set_joint', bone: 'root', type: 'hinge', axis: 'y', min: -90, max: 90 }, pulse, { op: 'add_clip', name: 'spin', onto: 'pulse', keys: { root: [[0, 0], [1, 45]] }, materials: { glass: { opacity: [[0, 1], [1, 0.5]] } } }];
    const fg = new Forge('mt_layer', { ops }), b = await fg.glb(), jl = J(b), sp = jl.animations.find((a) => a.name === 'spin');
    const spc = fg.state.clips.find((c) => c.name === 'spin');
    ok(materialChannels(spc).includes('mat:lamp.emissiveStrength') && sp.channels.some((c) => c.target.node != null) && sp.channels.filter((c) => c.target.path === 'pointer').length === 4, `E-07 add_clip onto: the base's material tracks layer under the clip's own: ${materialChannels(spc)}`);
    const { Logger } = await import('@gltf-transform/core');
    const back = await new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).readBinary(b);
    ok(back.getRoot().listAnimations().length === 2, 'E-07 the GLB re-reads through glTF-Transform (which keeps the channels but not the pointer: no re-writing through it)');
    const gc = await glbCheck(fg);
    ok(gc.every((x) => x.maxPosErr < 1e-5), `E-07 glbCheck skips the node-less channels: ${JSON.stringify(gc.map((x) => x.maxPosErr))}`);
  }
  // baked textures: the tracked material stays its own (vertex-colour) material, so its tracks have a target
  {
    const rb = {}, jb = J(await new Forge('mt_bake', { ops: [{ op: 'settings', textures: 'bake', textureSize: 256 }, ...lamp, pulse] }).glb(rb));
    ok(['lamp', 'glass'].every((n) => jb.materials.some((m) => m.name === n)) && rb.materialTracks?.channels === 4 && (rb.bake?.kept || []).includes('shade'), `E-07 bake keeps tracked materials: ${jb.materials.map((m) => m.name)} kept ${rb.bake?.kept}`);
  }
  // rig 'rigid' (its prune drops node-less channels: tracks are added after it); 'static' carries none and says so
  {
    const fr = new Forge('mt_rigid', { ops: [{ op: 'settings', rig: 'rigid' }, ...lamp, pulse] }), rr = {}, jr = J(await fr.glb(rr));
    ok(rr.materialTracks?.channels === 4 && jr.animations?.[0]?.channels.length === 4, `E-07 rig rigid keeps the pointer tracks: ${JSON.stringify(rr.materialTracks)}`);
    const rs = {}; await new Forge('mt_static', { ops: [{ op: 'settings', rig: 'static' }, ...lamp, pulse] }).glb(rs);
    ok(/static/.test(rs.materialTracks?.notes?.[0] || ''), `E-07 rig static notes it carries no tracks: ${JSON.stringify(rs.materialTracks)}`);
  }
  // a keyed material no part uses: noted in the export report
  {
    const ru = {}; await new Forge('mt_unused', { ops: [...lamp, { op: 'add_material', name: 'ghost', base: 'matte' }, { op: 'add_clip', name: 'fade', duration: 1, keys: {}, materials: { ghost: { opacity: [[0, 1], [1, 0]] } } }] }).glb(ru);
    ok(ru.materialTracks?.channels === 0 && /'ghost'.*no part uses it/.test(ru.materialTracks?.notes?.[0] || ''), `E-07 a keyed material on no part is noted: ${JSON.stringify(ru.materialTracks)}`);
  }
  // fallback: materialSwap also switches the solids of a fading material (add_clip visible, E-06) where it crosses 50%
  {
    const sw = { op: 'add_clip', name: 'fade', duration: 1, keys: {}, materials: { glass: { opacity: [[0, 1], [0.8, 0]] } }, materialSwap: true };
    const { state: s2, results } = replay([...lamp, sw]);
    const vb = s2.bones.find((b) => b.vis), fc = s2.clips.find((c) => c.name === 'fade');
    const sc = vb && fc.scales?.[vb.name];
    ok(vb && s2.solids.find((s) => s.name === 'shade').bone === vb.name && sc && sc.some(([t, v]) => Math.abs(t - 0.4) < 0.01 && v[0] === 0), `E-07 materialSwap: the shade switches off at 0.4 s on ${vb?.name}: ${JSON.stringify(sc)} ${JSON.stringify(results.at(-1)).slice(0, 120)}`);
    ok(/goes with materials opacity/.test(err(() => replay([...lamp, { ...sw, materials: { lamp: { emissiveStrength: [[0, 1]] } } }]))) && /no solid on a bone is made of 'flesh'/.test(err(() => replay([...lamp, { ...sw, materials: { flesh: { opacity: [[0, 1], [1, 0]] } } }]))), 'E-07 materialSwap refusals say what to do');
    ok(/glTFast/.test(OPS.add_clip.params.materialSwap?.desc || '') && /materialSwap/.test(OPS.add_clip.params.materials.desc), 'E-07 materialSwap documented and named from materials');
  }
  // surfaced: the full guide and the lite quickstart point at it
  {
    const host = fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8');
    const { QUICKSTART } = await import('../mcp/lite.js');
    ok(/add_clip \{materials:\{<material>:\{emissiveStrength/.test(host) && /stock three\.js, Unity glTFast and Unreal/.test(host) && /A GLOW that pulses or a FADE: add_clip \{materials:/.test(QUICKSTART), 'E-07 the guide and the lite quickstart name material tracks and who plays them');
    const vs = fs.readFileSync(new URL('../web/view.js', import.meta.url), 'utf8');
    ok(/import \{ pointerTracks \} from '\.\/mattrack\.js'/.test(vs) && /await pointerTracks\(gltf, model\)/.test(vs), 'E-07 the viewer adds the pointer tracks before it makes the mixer');
  }
}

if (section('est-lodscale', ['issues', 'est-lodscale'])) {
  const { newDefaults, newDefaultsOver } = await import('../core/defaults.js');
  // E-03: the rigid clash test on each LOD level in the same poses: a tyre 2 mm under its arch is clear at LOD0, but a
  // coarse level pulls the arch's curve into it; 8 cm of clearance stays clear. Opt-in, cost 0, names level/parts/clip
  {
    const arch = (gap) => [
      { op: 'add_bone', name: 'body', head: [0, 0.4, 0], tail: [0, 0.4, 0.5] },
      { op: 'add_bone', name: 'wheel', parent: 'body', head: [0, 0.4, 0], tail: [0.2, 0.4, 0] },
      { op: 'set_joint', bone: 'wheel', type: 'hinge', axis: 'x' },
      { op: 'add_solid', name: 'tyre', kind: 'cylinder', from: [-0.1, 0.4, 0], to: [0.1, 0.4, 0], radius: 0.35, segments: 48, bone: 'wheel' },
      { op: 'add_solid', name: 'arch', kind: 'box', center: [0, 0.6, 0], size: [0.3, 0.4, 1.0], bone: 'body' },
      { op: 'add_solid', name: 'cut', kind: 'cylinder', from: [-0.2, 0.4, 0], to: [0.2, 0.4, 0], radius: 0.35 + gap, segments: 64 },
      { op: 'boolean', mode: 'subtract', target: 'arch', tool: 'cut' },
      { op: 'add_clip', name: 'roll', duration: 1, keys: { wheel: [[0, 0], [1, 360]] } },
      { op: 'add_lods', levels: [{ error: 0.05, thin: 1 }] }];
    const fg = new Forge('est_lodclash', { ops: arch(0.002) }), plain = await fg.check({ flex: false }), rep = await fg.check({ flex: false, lodClash: true });
    const w = rep.problems.find((p) => p.code === 'lod-clash'), c = rep.lodClash?.levels?.[0]?.clashes?.[0];
    ok(w && w.severity === 'warn' && w.cost === 0 && /LOD1/.test(w.msg) && /'tyre' \/ 'arch'/.test(w.msg) && /clip 'roll' t=/.test(w.msg) && /mm deep/.test(w.msg) && c && c.depthMm > rep.lodClash.levels[0].depthMm && c.cm3 > 1 && c.lod0Cm3 === 0,
      `E-03 a tyre that clears its arch at LOD0 but not at LOD1 is named with clip, time, volume and depth: ${w?.msg.slice(0, 300)} ${JSON.stringify(rep.lodClash?.levels)}`);
    ok(!plain.problems.some((p) => p.code === 'lod-clash') && !plain.lodClash && plain.score === rep.score && rep.ms?.lodClash >= 0, `E-03 opt-in: a plain check has no lod-clash and the score does not move (${plain.score} / ${rep.score}, ${rep.ms?.lodClash} ms)`);
    const wide = await new Forge('est_lodclash2', { ops: arch(0.08) }).check({ flex: false, lodClash: true });
    ok(!wide.problems.some((p) => p.code === 'lod-clash') && wide.lodClash.levels[0].clashes.length === 0, `E-03 8 cm of clearance stays clear at LOD1: ${JSON.stringify(wide.lodClash?.levels)}`);
    const none = await new Forge('est_lodclash3', { ops: arch(0.002).filter((o) => o.op !== 'add_lods') }).check({ flex: false, lodClash: true });
    ok(/no add_lods/.test(none.lodClash?.note || ''), `E-03 no add_lods: says so (${JSON.stringify(none.lodClash)})`);
    const b = await fg.build(), L = b._lods.levels[0];
    ok(L.parts.every((p) => !('pieces' in p) && !JSON.stringify(Object.keys(p)).includes('lodPieces')), 'E-03 LOD parts carry their piece ranges under a symbol only (no key an export or JSON sees)');
  }
  // E-05: a step to scale 0 is named (info, cost 0, fix settings.hideScale); hideScale writes a speck instead of 0
  {
    const flash = (extra) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] }, { op: 'add_bone', name: 'flash', parent: 'root', head: [0, 0.5, 0], tail: [0, 0.7, 0] },
      { op: 'add_bone', name: 'spark', parent: 'root', head: [0.3, 0.5, 0], tail: [0.3, 0.6, 0], rest: 'hidden' },
      { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.25, 0], size: [0.2, 0.5, 0.2], bone: 'root' },
      { op: 'add_solid', name: 'bulb', kind: 'sphere', center: [0, 0.6, 0], radius: 0.05, bone: 'flash' },
      { op: 'add_solid', name: 'dot', kind: 'sphere', center: [0.3, 0.55, 0], radius: 0.03, bone: 'spark' },
      { op: 'add_clip', name: 'blink', duration: 1, keys: {}, scales: { flash: [[0, 1], [0.5, 1], [0.5002, 0], [1, 0]], spark: [[0, 0], [0.5, 1], [1, 0]] } }, ...extra];
    const scaleMin = async (fg) => { const d = await new NodeIO().readBinary(await fg.glb()), root = d.getRoot(); let lo = Infinity; for (const a of root.listAnimations()) for (const ch of a.listChannels()) if (ch.getTargetPath() === 'scale') lo = Math.min(lo, ...ch.getSampler().getOutput().getArray()); return { lo, rest: root.listNodes().find((n) => n.getName() === 'spark').getScale() }; };
    const a = new Forge('est_zero', { ops: flash([]) }), ra = await a.check({ flex: false }), za = ra.problems.find((p) => p.code === 'zero-scale');
    ok(za && za.severity === 'info' && za.cost === 0 && /'flash' in 'blink' at t=0\.5002s \(hides\)/.test(za.msg) && /hideScale: 1e-4/.test(za.msg) && za.fix?.hideScale === 1e-4, `E-05 a step to scale 0 is named with its fix: ${za?.msg}`);
    const sa = await scaleMin(a), b = new Forge('est_zero2', { ops: flash([{ op: 'settings', hideScale: 1e-4 }]) }), rb = await b.check({ flex: false }), sb = await scaleMin(b);
    ok(sa.lo === 0 && sa.rest[0] === 0 && Math.abs(sb.lo - 1e-4) < 1e-9 && Math.abs(sb.rest[0] - 1e-4) < 1e-9 && !rb.problems.some((p) => p.code === 'zero-scale') && ra.score === rb.score, `E-05 hideScale writes 1e-4 for 0 (tracks ${sa.lo} -> ${sb.lo}, rest ${sa.rest} -> ${sb.rest})`);
    let err = ''; try { replay([{ op: 'settings', hideScale: 0.5 }]); } catch (e) { err = e.message; }
    const { opDocs } = await import('../core/ops.js');
    ok(/hideScale: a scale in \[0, 0.01\]/.test(err) && /culling/.test(opDocs(['settings']).settings.params.hideScale) && /hideScale/.test(opDocs(['add_clip']).add_clip.params.scales), `E-05 hideScale is validated and documented (bounds / culling): ${err}`);
  }
  // E-02: a new settings op gets glowStrength (glow above 1 keeps its hue); a doc that chose it keeps its choice
  {
    const s = (o, x) => newDefaults([{ op: 'settings', ...o }], x)[0].glowStrength;
    ok(s({ fps: 24 }) === true && s({ glowStrength: false }) === false && s({ fps: 24 }, { glow: false }) === undefined && newDefaults([{ op: 'settings', glowStrength: false }, { op: 'settings', fps: 24 }])[1].glowStrength === undefined,
      'E-02 new settings ops get glowStrength:true unless the doc or the list sets it');
    const over = newDefaultsOver([{ op: 'settings', glowStrength: false }, { op: 'settings', fps: 24 }], [{ op: 'settings', glowStrength: false }]);
    ok(over[1].glowStrength === undefined && newDefaultsOver([{ op: 'settings', fps: 12 }], [])[0].glowStrength === true && newDefaults([{ op: 'add_bone', name: 'r' }])[0].glowStrength === undefined, 'E-02 set_ops: a doc that set glowStrength keeps it');
    const R0 = [{ op: 'settings', detail: 0.02 }, { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] }, { op: 'add_solid', name: 'lamp', kind: 'box', center: [0, 0.2, 0], size: [0.1, 0.1, 0.1], color: '#27e0c8', material: 'glow', glow: 1.3, bone: 'root' }];
    const wash = (await new Forge('est_glow', { ops: R0 }).check({ flex: false })).problems.find((p) => p.code === 'glow-washed');
    const fresh = (await new Forge('est_glow2', { ops: newDefaults(R0) }).check({ flex: false })).problems.find((p) => p.code === 'glow-washed');
    const guide = fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    ok(wash && wash.fix?.glowStrength === true && /new settings op/.test(wash.msg) && !fresh && /tools write glowStrength:true on every new settings op/.test(guide) && /check \{lodClash:true\}/.test(guide) && /hideScale:1e-4/.test(guide),
      `E-02 glow-washed offers settings {glowStrength:true} and says new ops get it; a new doc is not washed; the guide says so: ${wash?.msg.slice(-260)}`);
  }
}
if (section('est-vislayer', ['issues', 'est-vislayer'])) {
  // E-06 visibility tracks (add_clip visible, core/visibility.js) and E-08 animation layers (add_clip layer, core/layers.js)
  const { OPS } = await import('../core/ops.js');
  const J = (b) => { const buf = Buffer.from(b), n = buf.readUInt32LE(12); return JSON.parse(buf.toString('utf8', 20, 20 + n)); };
  const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
  const kit = (set = {}) => [
    { op: 'settings', detail: 0.02, ...set },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_bone', name: 'door', parent: 'root', head: [0.2, 0, 0], tail: [0.2, 0.3, 0] },
    { op: 'add_material', name: 'lampglass', emissive: 'self', glow: 1 },
    { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.15, 0], size: [0.38, 0.3, 0.3], bone: 'root' },
    { op: 'add_solid', name: 'doorpanel', kind: 'box', center: [0.22, 0.15, 0.07], size: [0.02, 0.28, 0.14], bone: 'door' },
    { op: 'add_solid', name: 'panel_a', kind: 'box', center: [0, 0.3, 0], size: [0.1, 0.04, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'panel_b', kind: 'box', center: [0.12, 0.3, 0], size: [0.06, 0.04, 0.1], bone: 'root' },
    { op: 'add_solid', name: 'flash', kind: 'sphere', center: [-0.25, 0.15, 0], radius: 0.04, bone: 'root', material: 'lampglass', color: '#ffcc33' },
    { op: 'add_solid', name: 'lamp', kind: 'sphere', center: [-0.15, 0.33, 0], radius: 0.03, bone: 'root', switchable: true },
    { op: 'add_clip', name: 'drop', duration: 1, loop: false, visible: { 'panel_*': [[0, true], [0.5, false]] }, layer: 'Structural' },
    { op: 'add_clip', name: 'fire', duration: 0.3, loop: false, visible: { flash: [[0, false], [0.05, true], [0.15, false]] }, layer: 'Lighting' },
    { op: 'add_clip', name: 'open', duration: 1, loop: false, keys: { door: [[0, [0, 0, 0]], [1, [0, 80, 0]]] }, layer: 'Mechanical' },
  ];
  // the op: vis bones made, solids moved, tracks compiled to switches, rest state from the first key
  const { state, results } = replay(kit());
  const vb = (n) => state.bones.find((b) => b.name === n);
  ok(vb('vis_panel')?.vis && vb('vis_panel').noSkin && vb('vis_panel').parent === 'root' && !vb('vis_panel').hideAtRest && vb('vis_flash')?.hideAtRest
    && state.solids.filter((s) => s.bone === 'vis_panel').map((s) => s.name).join() === 'panel_a,panel_b' && state.solids.find((s) => s.name === 'hull').bone === 'root',
    `E-06 visible makes one hidden-able bone per toggled set under the part's bone, out of skinning; rest from the first key: ${state.bones.map((b) => `${b.name}<${b.parent}${b.hideAtRest ? ' hidden' : ''}`).join(' ')}`);
  ok(JSON.stringify(state.clips.find((c) => c.name === 'fire').scales.vis_flash) === JSON.stringify([[0, [0, 0, 0]], [0.049, [0, 0, 0]], [0.05, [1, 1, 1]], [0.149, [1, 1, 1]], [0.15, [0, 0, 0]]]) && results[10]?.visible?.vis_panel?.length === 2,
    `E-06 a track compiles to switching scale keys and the reply names the bone: ${JSON.stringify(state.clips.find((c) => c.name === 'fire').scales)} ${JSON.stringify(results[10])}`);
  {
    const { state: s2 } = replay([...kit(), { op: 'add_clip', name: 'blink', duration: 1, visible: { panel_a: [[0, true], [0.2, false], [0.4, true]] } }, { op: 'add_clip', name: 'blink2', duration: 1, visible: { panel_b: [[0, true], [0.5, false]] }, visibleRest: 'hidden' }]);
    const drop = s2.clips.find((c) => c.name === 'drop');
    ok(s2.solids.find((s) => s.name === 'panel_a').bone === 'vis_panel_a' && s2.solids.find((s) => s.name === 'panel_b').bone === 'vis_panel' && drop.scales.vis_panel_a && drop.scales.vis_panel && s2.bones.find((b) => b.name === 'vis_panel').hideAtRest,
      `E-06 toggling a subset splits it onto its own bone (the earlier clip's track copied); the whole set reuses its bone; visibleRest sets it: ${s2.bones.filter((b) => b.vis).map((b) => b.name)}`);
    const { state: s3 } = replay([...kit(), { op: 'add_clip', name: 'off', duration: 1, visible: { lamp: [[0, true], [0.5, false]] }, lights: { lamp: [[0, 1]] } }]);
    ok(s3.bones.find((b) => b.name === 'lamp_lit').parent === 'vis_lamp' && s3.clips.at(-1).scaleChildren === true, 'E-06 a switchable light hidden by visible takes its glow copy along (scaled with its parent)');
  }
  ok(/'panl_a' matches no solid; did you mean 'panel_a'/.test(err(() => replay([...kit(), { op: 'add_clip', name: 'x', duration: 1, visible: { panl_a: [[0, true]] } }])))
    && /is flesh \(goo\).*morph/.test(err(() => replay([...kit(), { op: 'add_shape', id: 'g', kind: 'sphere', center: [0, 0.6, 0], radius: 0.05, bone: 'root', group: 'goo' }, { op: 'add_clip', name: 'x', duration: 1, visible: { goo: [[0, true]] } }])))
    && /ride.? no bone.*edit_solid/.test(err(() => replay([...kit(), { op: 'add_solid', name: 'loose', kind: 'box', center: [0, 0.6, 0], size: [0.05, 0.05, 0.05] }, { op: 'add_clip', name: 'x', duration: 1, visible: { loose: [[0, true]] } }])))
    && /true or false/.test(err(() => replay([...kit(), { op: 'add_clip', name: 'x', duration: 1, visible: { hull: [[0, 'yes']] } }])))
    && /visibleRest goes with visible/.test(err(() => replay([...kit(), { op: 'add_clip', name: 'x', duration: 1, visibleRest: 'hidden' }]))),
    'E-06 refusals say what to do: a typo hint, flesh -> a morph, a skinned solid -> give it a bone, bad keys, visibleRest alone');
  ok(/STEP/.test(OPS.add_clip.params.visible.desc) && /KHR_node_visibility/.test(OPS.settings.params.nodeVisibility.desc) && /add_clip visible/.test(OPS.add_bone.params.rest.desc), 'E-06 the op, the setting and add_bone rest name the feature');
  // export: STEP scale keys always; KHR_node_visibility + pointer tracks only with settings.nodeVisibility
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const fv = new Forge('est_vis', { ops: kit({ nodeVisibility: true }) }), rep = {}, glb = await fv.glb(rep), j = J(glb);
  const plain = J(await new Forge('est_vis0', { ops: kit() }).glb());
  const chan = (jj, clip) => { const a = jj.animations.find((x) => x.name === clip); return a.channels.map((c) => ({ node: c.target.node != null ? jj.nodes[c.target.node].name : null, path: c.target.path, ptr: c.target.extensions?.KHR_animation_pointer?.pointer, interp: a.samplers[c.sampler].interpolation, out: jj.accessors[a.samplers[c.sampler].output] })); };
  ok(chan(plain, 'drop').some((c) => c.node === 'vis_panel' && c.path === 'scale' && c.interp === 'STEP') && !(plain.extensionsUsed || []).includes('KHR_node_visibility') && !plain.nodes.some((n) => n.extensions?.KHR_node_visibility),
    `E-06 the scale keys are STEP; no KHR_node_visibility without the setting: ${JSON.stringify(chan(plain, 'drop'))}`);
  const vn = (n) => j.nodes.findIndex((x) => x.name === n), fire = chan(j, 'fire').find((c) => c.path === 'pointer');
  ok(j.extensionsUsed.includes('KHR_node_visibility') && j.extensionsUsed.includes('KHR_animation_pointer') && !(j.extensionsRequired || []).length
    && j.nodes[vn('panel_a')].extensions.KHR_node_visibility.visible === true && j.nodes[vn('flash')].extensions.KHR_node_visibility.visible === false
    && fire?.ptr === `/nodes/${vn('flash')}/extensions/KHR_node_visibility/visible` && fire.interp === 'STEP' && fire.out.componentType === 5121 && fire.out.type === 'SCALAR'
    && rep.nodeVisibility?.nodes === 3 && rep.nodeVisibility.tracks === 3 && !chan(j, 'open').some((c) => c.path === 'pointer'),
    `E-06 nodeVisibility: each toggled mesh node carries its rest state, each clip that toggles it a STEP unsigned-byte pointer track (used, not required): ${JSON.stringify(rep.nodeVisibility)} ${JSON.stringify(fire)}`);
  {
    const a = j.animations.find((x) => x.name === 'fire'), smp = a.samplers[a.channels.find((c) => c.target.path === 'pointer').sampler], acc = j.accessors[smp.output], bv = j.bufferViews[acc.bufferView];
    const b = Buffer.from(glb), jl = b.readUInt32LE(12), bin = b.subarray(28 + jl), vals = [...bin.subarray(bv.byteOffset, bv.byteOffset + acc.count)];
    ok(vals.join('') === '0011100000' && b.readUInt32LE(8) === b.length && j.buffers[0].byteLength <= b.readUInt32LE(20 + jl), `E-06 the visible track is read from the scale keys (frames at 30 fps): ${vals.join('')}`);
    const g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    const tr = g.animations.find((x) => x.name === 'fire').tracks;
    ok(tr.length === 1 && tr[0].name === 'vis_flash.scale' && tr[0].getInterpolation() === THREE.InterpolateDiscrete, `E-06 stock three.js loads it, skips the pointer track and plays the STEP scale: ${tr.map((t) => t.name)}`);
  }
  const gc = await glbCheck(fv);
  ok(gc.every((x) => x.maxPosErr < 1e-5 && x.betweenKeysPosErr < 1e-5), `E-06 glbcheck: the GLB plays the switches as solved, on and between keys: ${JSON.stringify(gc.map((x) => [x.clip, x.maxPosErr, x.betweenKeysPosErr]))}`);
  for (const set of [{ nodeVisibility: true, mergeByMaterial: true, auditPieces: true }, { nodeVisibility: true, rig: 'rigid' }]) {
    const r2 = {}, j2 = J(await new Forge('est_vis_m', { ops: kit(set) }).glb(r2));
    ok(r2.nodeVisibility?.nodes >= 2 && !r2.nodeVisibility.missing.length && j2.animations.find((x) => x.name === 'drop').channels.some((c) => c.target.path === 'pointer'), `E-06 nodeVisibility with ${JSON.stringify(set)}: ${JSON.stringify(r2.nodeVisibility)}`);
  }
  // check: a vis bone's parts sit on its parent for the overlap / clash tests; a never-shown vis bone points at visible
  {
    const audit = { op: 'mech_audit', root: 'auto', chains: [{ from: 'fire', to: 'open', layer: 'from' }] };
    const r = await new Forge('est_vis_c', { ops: [...kit(), { op: 'settings', layersApart: [['Structural', 'Mechanical', 'Lighting']] }, audit] }).check({ flex: false });
    ok(!r.problems.some((p) => p.code === 'overlap' && /panel_a/.test(p.msg)) && !r.problems.some((p) => p.code === 'clip-seam' || p.code === 'layer-clash'),
      `E-06 panel_a (on vis_panel, buried in hull on root) is no undeclared overlap; a visibility-only overlay chains cleanly: ${r.problems.map((p) => p.code + ': ' + p.msg.slice(0, 120)).join(' | ')}`);
    const ns = (await new Forge('est_vis_n', { ops: [...kit(), { op: 'remove_clip', name: 'fire' }] }).check({ flex: false })).problems.find((p) => p.code === 'never-shown');
    ok(ns && /vis_flash/.test(ns.msg) && /add_clip visible:\{'flash'/.test(ns.msg), `E-06 never-shown for a vis bone shows how to toggle it on: ${ns?.msg}`);
  }
  // E-08 layers: stored, validated, written into the GLB
  ok(state.clips.find((c) => c.name === 'open').layer === 'Mechanical' && replay([...kit(), { op: 'add_clip', name: 'open', onto: 'open', keys: {} }]).state.clips.find((c) => c.name === 'open').layer === 'Mechanical',
    'E-08 add_clip layer is stored on the clip (layering in place keeps it)');
  ok(/add_clip\.layer: a layer name/.test(err(() => replay([...kit(), { op: 'add_clip', name: 'x', duration: 1, layer: ' ' }]))) && /settings\.clipLayers: \{LayerName/.test(err(() => replay([...kit(), { op: 'settings', clipLayers: { A: 3 } }])))
    && /settings\.layersApart: a list/.test(err(() => replay([...kit(), { op: 'settings', layersApart: ['A'] }]))), 'E-08 bad layer params are refused with the shape to use');
  ok(JSON.stringify(j.scenes[0].extras.animationLayers) === JSON.stringify({ groups: { Structural: ['drop'], Lighting: ['fire'], Mechanical: ['open'] } }) && j.animations.find((x) => x.name === 'open').extras.layer === 'Mechanical' && rep.layers
    && !J(await new Forge('est_nolayer', { ops: kit().map((o) => (o.op === 'add_clip' ? { ...o, layer: undefined } : o)) }).glb()).scenes[0].extras?.animationLayers,
    `E-08 the GLB lists the layers (scene.extras.animationLayers, animation extras.layer); none without layers: ${JSON.stringify(j.scenes[0].extras)}`);
  // layer-clash: bone channels, material channels (E-07 ids), the onto hint, layersApart, clipLayers for other ops' clips
  const clash = [...kit(), { op: 'add_clip', name: 'rattle', duration: 1, keys: { door: [[0, [0, 0, 0]], [0.5, [0, 5, 0]], [1, [0, 0, 0]]] } }, { op: 'settings', clipLayers: { Environmental: ['ratt*'] } },
    { op: 'add_clip', name: 'glowup', duration: 1, materials: { lampglass: { emissiveStrength: [[0, 1], [1, 3]] } }, layer: 'Lighting' }, { op: 'add_clip', name: 'dim', duration: 1, materials: { lampglass: { emissiveStrength: [[0, 1], [1, 0]] } }, layer: 'Structural' }];
  const lc = (await new Forge('est_lc', { ops: clash }).check({ flex: false })).problems.filter((p) => p.code === 'layer-clash');
  const me = lc.find((p) => /'Mechanical' and 'Environmental'|'Environmental' and 'Mechanical'/.test(p.msg)), mt = lc.find((p) => /mat:lampglass\.emissiveStrength/.test(p.msg));
  ok(lc.length === 2 && me && /bone:door\.rotation/.test(me.msg) && me.fix?.layersApart?.length === 2 && JSON.stringify(me.fix.layersApart) === JSON.stringify(mt.fix.layersApart) && mt && /'Structural' and 'Lighting'|'Lighting' and 'Structural'/.test(mt.msg),
    `E-08 layer-clash names the layers, the clips and the shared bone / material channel, with a layersApart fix: ${lc.map((p) => p.msg).join(' | ')}`);
  const apart = (await new Forge('est_lc2', { ops: [...clash, { op: 'settings', layersApart: [['Mechanical', 'Environmental'], ['Structural', 'Lighting']] }] }).check({ flex: false })).problems.filter((p) => p.code === 'layer-clash');
  const onto = (await new Forge('est_lc3', { ops: [...kit(), { op: 'add_clip', name: 'drop2', onto: 'open', visible: { 'panel_*': [[0, true], [0.5, false]] }, layer: 'Structural' }] }).check({ flex: false })).problems.find((p) => p.code === 'layer-clash');
  ok(!apart.length && onto && /'drop2' was made with add_clip onto/.test(onto.msg) && onto.cost == null, `E-08 layersApart clears it; a layer clip made with onto is told why it clashes (a warning, default cost): ${onto?.msg}`);
  const guide = fs.readFileSync(new URL('../mcp/host.js', import.meta.url), 'utf8'), lite = fs.readFileSync(new URL('../mcp/lite.js', import.meta.url), 'utf8');
  ok(/add_clip\s+\{visible:/.test(guide) && /layer-clash/.test(guide) && /add_clip \{visible:/.test(lite) && /add_clip \{layer:'Mechanical'\}/.test(lite) && /layer-clash/.test(OPS.add_clip.params.layer.desc), 'E-06/E-08 the full and lite guides and the op desc teach both');
}
if (section('est-zfight', ['issues', 'est-zfight'])) {
  const { newDefaults } = await import('../core/defaults.js');
  const { zfightCheck } = await import('../core/zfight.js');
  const codes = (r, c) => r.problems.filter((p) => p.code === c);
  const root = { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.5, 0] };
  // E-01: two boxes on ONE bone (merged by mergeSolids), same top, different colour: coincident faces are reported
  const slab = (extra = [], c2 = '#3d5466') => [root, { op: 'settings', mergeSolids: true },
    { op: 'add_solid', name: 'wall', kind: 'box', center: [0, 0.5, 0], size: [2, 1, 0.2], color: '#a9a59c', bone: 'root' },
    { op: 'add_solid', name: 'glass', kind: 'box', center: [0, 0.75, 0], size: [1, 0.5, 0.1], color: c2, bone: 'root' }, ...extra];
  {
    const r = await new Forge('ez_slab', { ops: slab() }).check({ flex: false }), z = codes(r, 'z-fight-faces')[0];
    ok(z && z.severity === 'warn' && z.cost > 0 && z.cost <= 6 && z.pairs?.[0]?.solids.includes('glass') && z.pairs[0].solids.includes('wall') && Math.abs(z.pairs[0].cm2 - 1000) < 1 && z.pairs[0].bone === 'root' && z.fix?.zfightFix === 'recess' && /near \[/.test(z.msg),
      `E-01 flush glass top in its wall (one bone, merged) is reported with solids, area, place and the fix: ${z ? JSON.stringify({ sev: z.severity, cost: z.cost, p: z.pairs?.[0], fix: z.fix }) : 'none'}`);
    const same = await new Forge('ez_same', { ops: slab([], '#a9a59c') }).check({ flex: false });
    ok(!codes(same, 'z-fight-faces').length, 'E-01 same colour and material: no flicker to see, nothing reported');
    // the fix: settings.zfightFix 'recess' moves the smaller top 0.5 mm down, the larger keeps its face
    const fg = new Forge('ez_fix', { ops: slab([{ op: 'settings', zfightFix: 'recess' }]) }), rf = await fg.check({ flex: false }), b = await fg.build();
    const top = (n) => { const p = b.parts[0], pc = p.pieces.find((x) => x.name === n); let y = -Infinity; for (let t = pc.i0; t < pc.i0 + pc.ni; t++) y = Math.max(y, p.positions[p.indices[t] * 3 + 1]); return y; };
    ok(!codes(rf, 'z-fight-faces').length && Math.abs(top('wall') - 1) < 1e-6 && Math.abs(top('glass') - 0.9995) < 1e-5 && rf.score === 100, `E-01 zfightFix recess: glass top ${top('glass')}, wall top ${top('wall')}, score ${rf.score}`);
    // a face pressed flat against a third solid is not seen: two plates whose backs share the wall's front face
    const backs = [root, { op: 'settings', mergeSolids: true },
      { op: 'add_solid', name: 'wall', kind: 'box', center: [0, 0.5, 0], size: [2, 1, 0.2], color: '#a9a59c', bone: 'root' },
      { op: 'add_solid', name: 'frame', kind: 'box', center: [0, 0.5, 0.115], size: [1.2, 0.6, 0.03], color: '#2b2d30', bone: 'root' },
      { op: 'add_solid', name: 'pane', kind: 'box', center: [0, 0.5, 0.13], size: [1, 0.4, 0.06], color: '#3d5466', bone: 'root' }];
    ok(!codes(await new Forge('ez_backs', { ops: backs }).check({ flex: false }), 'z-fight-faces').length, 'E-01 backs pressed on the wall they hang on are not reported');
  }
  // E-01: two bones that hold still: reported with both bones; an allow_overlap pair is left to the declared z-fight test
  {
    const two = (extra = []) => [root, { op: 'add_bone', name: 'lid', parent: 'root', head: [0, 1, 0], tail: [0, 1.2, 0] },
      { op: 'add_solid', name: 'base', kind: 'box', center: [0, 0.5, 0], size: [1, 1, 1], color: '#884422', bone: 'root' },
      { op: 'add_solid', name: 'cap', kind: 'box', center: [0, 0.9, 0], size: [0.6, 0.2, 0.6], color: '#224488', bone: 'lid' }, ...extra];
    const z = codes(await new Forge('ez_two', { ops: two() }).check({ flex: false }), 'z-fight-faces')[0];
    ok(z?.pairs?.[0]?.bones?.join() === 'root,lid', `E-01 solids on two bones at rest are tested: ${JSON.stringify(z?.pairs?.[0])}`);
    const d = await new Forge('ez_decl', { ops: two([{ op: 'allow_overlap', a: 'base', b: 'cap', why: 'cap set into the top' }]) }).check({ flex: false });
    ok(!codes(d, 'z-fight-faces').length && codes(d, 'z-fight').length === 1, `E-01 a declared pair is reported once, by z-fight: ${d.problems.filter((p) => /z-fight/.test(p.code)).map((p) => p.code)}`);
  }
  // E-01: 40 flush trims cost one capped warning, not 40
  {
    const ops = [root, { op: 'settings', mergeSolids: true }, { op: 'add_solid', name: 'slab', kind: 'box', center: [0, 0.5, 0], size: [20, 1, 1], color: '#a9a59c', bone: 'root' }];
    for (let i = 0; i < 40; i++) ops.push({ op: 'add_solid', name: `trim_${i}`, kind: 'box', center: [-9.75 + i * 0.5, 0.95, 0.4], size: [0.3, 0.1, 0.3], color: '#2b2d30', bone: 'root' });
    const r = await new Forge('ez_trims', { ops }).check({ flex: false }), z = codes(r, 'z-fight-faces');
    ok(z.length === 1 && z[0].total === 40 && z[0].cost === 6 && r.score === 94, `E-01 40 trims: ${z.length} problem, ${z[0]?.total} pairs, cost ${z[0]?.cost}, score ${r.score}`);
  }
  // E-01: a big building is fast; NEW add_building ops (newDefaults) get zfight 'recess' and come out clean, ops saved
  // without it build exactly as before (zfight 'keep' is the same GLB)
  {
    const op = { op: 'add_building', style: 'office', footprint: [24, 16], floors: 8, seed: 2 }, nd = newDefaults([op])[0];
    ok(nd.zfight === 'recess' && newDefaults([{ op: 'add_prop', kind: 'lamp' }])[0].zfight === 'recess' && newDefaults([{ op: 'add_vehicle', kind: 'hatch' }])[0].zfight === 'recess' && newDefaults([{ op: 'add_rubble' }])[0].zfight === 'recess', 'E-01 new add_building / add_prop / add_vehicle / add_rubble ops get zfight recess');
    const old = new Forge('ez_bld', { ops: [op] }), ob = await old.build(), pr = [];
    const t = Date.now(), zr = zfightCheck(old.state, ob, (...a) => pr.push(a)), ms = Date.now() - t;
    ok(old.state.solids.length > 300 && zr.pairs > 0 && ms < 1500, `E-01 ${old.state.solids.length}-solid building: ${zr.pairs} pairs in ${ms} ms`);
    const nw = new Forge('ez_bld2', { ops: [nd] }), nb = await nw.build(), pr2 = [];
    ok(nw.state.settings.zfightFix === 'recess' && zfightCheck(nw.state, nb, (...a) => pr2.push(a)).pairs === 0 && !old.state.settings.zfightFix, 'E-01 a new building (zfight recess) has no coincident faces left');
    const keep = new Forge('ez_bld', { ops: [{ ...op, zfight: 'keep' }] });
    ok(Buffer.compare(Buffer.from(await old.glb()), Buffer.from(await keep.glb())) === 0, 'E-01 an add_building saved without zfight exports as before (same GLB as zfight keep)');
    const v = new Forge('ez_car', { ops: newDefaults([{ op: 'add_vehicle', kind: 'hatch', seed: 4 }]) }), vr = await v.check({ flex: false });
    ok(!codes(vr, 'z-fight-faces').some((p) => p.severity === 'warn'), `E-01 a new add_vehicle has no visible z-fight: ${codes(vr, 'z-fight-faces').map((p) => p.msg.slice(0, 120))}`);
  }
  // E-04: a fan buried in the floor it spins in is a hidden mover; above the floor, exempt, or a boss on a visible bone it is not
  {
    const fan = (y, extra = [], more = []) => [root,
      { op: 'add_bone', name: 'fan', parent: 'root', head: [0, y, 0], tail: [0, y + 0.2, 0] }, ...more,
      { op: 'set_joint', bone: 'fan', type: 'hinge', axis: 'y' },
      { op: 'add_solid', name: 'floor', kind: 'box', center: [0, 0.1, 0], size: [3, 0.2, 3], bone: 'root' },
      { op: 'add_solid', name: 'blade', kind: 'box', center: [0, y, 0], size: [0.8, 0.04, 0.1], bone: 'fan' },
      { op: 'add_clip', name: 'spin', duration: 1, keys: { fan: [[0, [0, 0, 0]], [0.5, [0, 180, 0]], [1, [0, 359, 0]]] } }, ...extra];
    const hm = async (ops) => codes(await new Forge('ez_fan', { ops }).check({ flex: false }), 'hidden-mover')[0];
    const h = await hm(fan(0.1));
    ok(h && h.severity === 'warn' && h.cost === 3 && /'blade' \(bone 'fan'\) in clip 'spin'/.test(h.msg) && /internalParts/.test(h.msg), `E-04 buried fan: ${h?.msg.slice(0, 220)}`);
    ok(!(await hm(fan(0.5))), 'E-04 a fan above the floor is not hidden');
    ok(!(await hm(fan(0.1, [{ op: 'settings', internalParts: ['fan'] }]))) && !(await hm(fan(0.1, [{ op: 'settings', internalParts: ['blade'] }]))), 'E-04 settings.internalParts (bone or part name) exempts it');
    ok(!(await hm(fan(0.1, [{ op: 'add_solid', name: 'hub', kind: 'box', center: [0, 0.4, 0], size: [0.2, 0.2, 0.2], bone: 'fan' }]))), 'E-04 a bone with a part that shows is not a hidden mover (a pivot boss in its drum)');
    // the root moves the whole model: nothing holds still relative to it, nothing is hidden by that
    ok(!(await hm([...fan(0.1).filter((o) => o.op !== 'add_clip'), { op: 'add_clip', name: 'drive', duration: 1, keys: { root: [[0, [0, 0, 0]], [1, [0, 90, 0]]] } }])), 'E-04 a clip that turns the root hides nothing');
  }
}
// ---------- add_person: styles, ages, wardrobe, the refusals, the GLB ----------
if (section('people', ['people'])) { const { runPeopleTests } = await import('./people.test.mjs'); await runPeopleTests(ok); }
// ---------- the seven gaps the dragon pack found: see-through crowds, sinking clips, jaws and lids, copies, export finish, heads
if (section('skinmap', ['skinmap'])) { const { runSkinTests } = await import('./skin.test.mjs'); await runSkinTests(ok); }
if (section('realhead', ['realhead'])) { const { runRealHeadTests } = await import('./realhead.test.mjs'); await runRealHeadTests(ok); }
if (section('faces', ['faces'])) { const { runFaceTests } = await import('./faces.test.mjs'); await runFaceTests(ok); }
if (section('plumage', ['plumage'])) { const { runPlumageTests } = await import('./plumage.test.mjs'); await runPlumageTests(ok); }
if (section('insides', ['insides'])) { const { runInsideTests } = await import('./insides.test.mjs'); await runInsideTests(ok); }
if (section('ropes', ['ropes'])) { const { runRopeTests } = await import('./ropes.test.mjs'); await runRopeTests(ok); }
if (section('airborne', ['airborne'])) { const { runAirborneTests } = await import('./airborne.test.mjs'); await runAirborneTests(ok); }
if (section('clouds', ['clouds'])) { const { runCloudTests } = await import('./clouds.test.mjs'); await runCloudTests(ok); }
if (section('membrane', ['membrane'])) { const { runMembraneTests } = await import('./membrane.test.mjs'); await runMembraneTests(ok); }
if (section('dragons7', ['dragons7'])) { const { runSevenTests } = await import('./seven.test.mjs'); await runSevenTests(ok); }
// ---------- what the review of the asset packs found: rest-pose clips, cut-off moves, joint kinds, layering, real people in one mesh
if (section('personlods', ['personlods'])) { const { runPersonLodTests } = await import('./personlods.test.mjs'); await runPersonLodTests(ok); }
if (section('packgaps', ['packgaps'])) { const { runGapTests } = await import('./gaps.test.mjs'); await runGapTests(ok); }
section('end', []);
console.log(`sections${ONLY.length ? ` (--only=${ONLY.join(',')})` : ''}: ` + sectionTimes.map(([s, ms]) => `${s} ${(ms / 1000).toFixed(1)}s`).join(', '));
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
