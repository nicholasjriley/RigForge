// Tests of kit/modules.mjs (attachment modules: kiss_lips, turret_muzzle) and kit/building.mjs (building parts).
// `npm test` calls runKitPartsTests(ok); it builds two small docs (a machine with a kiss rig, a building).
//   node tools/kitparts.test.mjs   runs it alone (through tools/lock-run.mjs on a shared machine)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../core/forge.js';
import { replay } from '../core/ops.js';
import { createDoc, FACTION } from '../kit/mech.mjs';
import { MODULES, attachModule, ctxFromOps, ctxFromState, doorPart, moduleDocs } from '../kit/modules.mjs';
import { BLDG, block, faceBasis, eulerFromBasis, plateByBasis, plate2D, windowRow, awning, bulbs, stringLights, sign, rockHull, door, doorClips, turret, sweptRadius, buildingContract, mergeContract,
  hold, seq, sway, wave, pulse, spin } from '../kit/building.mjs';

// a small machine: a body on the ground, a head that turns, an antenna that sways in idle
export function kitMachine(name = 't_kit_machine') {
  const K = createDoc(name, { palette: FACTION.colors, prefix: 'tm_', order: 'kind', maxTris: 12000 });
  K.materials(FACTION.materials);
  K.bone('body', null, [0, 0.4, 0], [0, 0.4, 0.4]);
  K.box('body_box', 'body', [0, 0.4, 0], [1.2, 0.8, 1.6], 'armour', { chamfer: 0.03 });
  K.bone('head', 'body', [0, 0.8, 0.3], [0, 1.3, 0.3]); K.hinge('head', 'y', -45, 45);
  K.box('head_box', 'head', [0, 1.15, 0.3], [0.7, 0.7, 0.7], 'signal', { chamfer: 0.03 });
  K.bone('antenna', 'head', [0.2, 1.5, 0.1], [0.2, 2.0, 0.1]); K.hinge('antenna', 'x', -25, 25);
  K.cyl('antenna_rod', 'antenna', [0.2, 1.5, 0.1], [0.2, 2.0, 0.1], 0.02, 'steel', { segments: 6 });
  K.O('add_clip', { name: 'idle', duration: 2, keys: { antenna: sway(2, 8, 1) } });
  K.audit({ root: ['body_box'] });
  K.O('contract', { class: 'unit', bones: { runtime: ['head'] }, clips: { required: { idle: 2 } } });
  return K.doc().ops;
}
export const KISS = { kind: 'kiss_lips', at: [0, 1.0, 0.3], bone: 'head', scale: 0.6, unit: 'tester', model: 't_kit_machine',
  door: { kind: 'hinge', center: [0, 1.15, 0.662], size: [0.5, 0.4, 0.03], edge: 'top', open: 95, hide: ['head_box'] }, hide: ['head_box'],
  controls: { swing: { bone: 'head', axis: [0, 1, 0], degrees: [-45, 45], speed: 1.4 }, lift: { bone: 'antenna', axis: [1, 0, 0], degrees: [-25, 25], speed: 0.9 }, grab: 'antenna' } };

// a small building made only of kit/building.mjs parts; returns { K, D (door), T (turret), contract }
export function kitBuilding(name = 't_kit_bldg', footprint = [8, 8]) {
  const K = createDoc(name, { palette: BLDG.colors, prefix: 'tb_', order: 'kind', maxTris: 20000 });
  K.materials(BLDG.materials);
  K.bone('root', null, [0, 0, 0], [0, 1, 0]);
  block(K, 'base', 'root', [-3.5, 3.5], [0, 0.3], [-3.5, 3.5], 'stone', { chamfer: 0.04 });
  block(K, 'walls', 'root', [-3, 3], [0.3, 3.3], [-3, 3], 'wall');
  const side = faceBasis('x'), front = faceBasis('z');
  windowRow(K, 'win', 'root', [3, 2.0, 0], side.u, side.v, 3, 1.7, 0.9, 1.0);
  awning(K, 'awn', 'root', [0, 3.3, 3], front.u, front.v, 3, { out: 0.9, drop: 0.3 });
  bulbs(K, 'lamps', 'root', [-2.6, 3.05, 3.05], [0.65, 0, 0], 2, { r: 0.07 });
  sign(K, 'name', 'root', [2.2, 1.6, 3], 'z', 'KIT', 0.3);
  rockHull(K, 'rock', 'root', [-3.1, 0.5, 3.1], [0.3, 0.25, 0.3], 7);
  const D = door(K, 'door', 'root', [0, 0.3, 3], { width: 1.8, height: 2.4, cut: ['walls'] });
  const T = turret(K, 'root', [0, 3.3, 0], { radius: 0.9, footprint });
  // a flag on the roof, so idle animates something that is neither a door nor the turret
  K.cyl('flag_pole', 'root', [-2.5, 3.29, -2.5], [-2.5, 4.3, -2.5], 0.03, 'steel', { segments: 6 });
  K.bone('flag', 'root', [-2.5, 4.1, -2.5], [-2.1, 4.1, -2.5]); K.hinge('flag', 'y', -30, 30);
  K.box('flag_cloth', 'flag', [-2.22, 4.1, -2.5], [0.5, 0.3, 0.02], 'signal');
  K.O('add_clip', { name: 'idle', duration: 4, keys: { flag: sway(4, 20, 2) } });
  const contract = buildingContract({ footprint, height: [4, 4.6], doors: [D], turret: T, clips: { idle: 4 }, team: '*_signal', budget: 20000 });
  K.O('contract', contract);
  return { K, D, T, contract };
}

export async function runKitPartsTests(ok) {
  const t0 = Date.now(), errs = (r) => r.problems.filter((p) => p.severity === 'error'), show = (r) => r.problems.filter((p) => p.severity !== 'info').map((p) => `${p.severity} ${p.code}: ${p.msg.slice(0, 140)}`).join(' | ');
  const failing = (r) => r.contract.lines.filter((l) => !l.pass).map((l) => `${l.name} [${l.value}]`).join(' | ');

  // ---- modules: pure, deterministic, helpful errors
  const base = kitMachine(), ctx = ctxFromOps(base), before = JSON.stringify(ctx);
  const A = attachModule(ctx, KISS), A2 = attachModule(ctxFromOps(kitMachine()), JSON.parse(JSON.stringify(KISS)));
  ok(JSON.stringify(A) === JSON.stringify(A2), 'modules: attachModule is deterministic (two calls give identical JSON)');
  ok(JSON.stringify(ctx) === before && KISS.door.open === 95, 'modules: attachModule changes neither the ctx nor the params');
  ok(A.ops.every((o) => typeof o.op === 'string') && ['add_material', 'add_bone', 'set_joint', 'add_pose', 'add_solid', 'allow_overlap', 'add_clip', 'contract', 'mech_audit'].every((n) => A.ops.some((o) => o.op === n)), `modules: kiss_lips returns ordinary ops (${[...new Set(A.ops.map((o) => o.op))].join(', ')})`);
  let msg = '';
  const thrown = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
  msg = thrown(() => attachModule(ctx, { kind: 'kiss_lip', at: [0, 1, 0] }));
  ok(/unknown kind 'kiss_lip'/.test(msg) && /did you mean 'kiss_lips'/.test(msg) && Object.keys(MODULES).every((k) => msg.includes(k)), `modules: an unknown kind lists the kinds (${msg.slice(0, 90)}...)`);
  msg = thrown(() => attachModule(ctx, { ...KISS, scal: 0.5 }));
  ok(/unknown param 'scal'/.test(msg) && /did you mean 'scale'/.test(msg), `modules: an unknown param suggests the closest (${msg.slice(0, 70)}...)`);
  ok(/'at' is required/.test(thrown(() => attachModule(ctx, { kind: 'kiss_lips' }))) && /no bone 'hed'/.test(thrown(() => attachModule(ctx, { ...KISS, bone: 'hed' }))) && /fold: one of up, back/.test(thrown(() => attachModule(ctx, { ...KISS, fold: 'sideways' }))) && /scale: number/.test(thrown(() => attachModule(ctx, { ...KISS, scale: 'big' }))),
    'modules: a missing required param, an unknown bone, a bad enum and a wrong type each say what to fix');
  ok(/moduleDocs|kiss_lips/.test(moduleDocs()) && Object.values(MODULES).every((m) => m.summary && Object.values(m.params).every((d) => d.type && d.desc)), 'modules: every module has a summary and typed, described params');

  // ---- the ops replay; the sidecar names bones that exist; the contract's clips exist
  let st = null;
  try { st = replay([...base, ...A.ops]).state; } catch (e) { ok(false, `modules: replay(machine + kiss_lips ops) failed: ${e.message}`); return; }
  const bones = new Set(st.bones.map((b) => b.name)), S = A.sidecar;
  const named = [S.door, S.swing?.bone, S.lift?.bone, S.reach?.bone, S.grab, S.lips.bone, ...S.lips.halves, S.doorOpen?.bone].filter(Boolean);
  ok(named.length >= 7 && named.every((b) => bones.has(b)), `modules: every bone the kiss sidecar names exists (${named.join(', ')})`);
  ok(S.unit === 'tester' && S.door === 'kiss_door' && S.swing.min === -0.7854 && S.swing.max === 0.7854 && Math.abs(S.doorOpen.max - 1.6581) < 1e-4 && JSON.stringify(S.doorOpen.axis) === '[-1,0,0]' && S.reach === null && S.lipsReach === 1.2 && S.clips.pucker === 0.4,
    `modules: the sidecar has the key-map shape of assets/kiss/*.json, in radians (door ${JSON.stringify(S.doorOpen)})`);
  const req = st.contract.clips.required;
  ok(['idle', 'pucker', 'smooch', 'swoon', 'victory', 'unpucker'].every((n) => n in req && st.clips.some((c) => c.name === n)) && st.contract.bones.runtime.join() === 'head,lips,kiss_door' && st.contract.class === 'unit',
    `modules: the contract fragment merges over the doc's (required ${Object.keys(req).join(', ')}; runtime ${st.contract.bones.runtime.join(', ')})`);
  ok(st.audit?.root?.[0] === 'body_box' && st.audit.free.includes('lips_*') && st.audit.chains.some((c) => c[0] === 'idle' && c[1] === 'pucker'), 'modules: the mech_audit keeps the doc\'s root and gains the free lips and the kiss chains');
  ok(st.materials.tm_lips && st.materials.tm_lipline && !A.ops.some((o) => /armour|signal/.test(o.material || '') && /^lips/.test(o.name || '')), 'modules: the lips take <prefix>lips / <prefix>lipline, guessed from the doc (tm_), never a team-colour material');
  const back = attachModule(ctxFromState(st.bones.length ? replay(base).state : st), { ...KISS, fold: 'back', facing: '-x', door: { bone: 'antenna', open: 20, axis: 'x' } });
  ok(back.sidecar.door === 'antenna' && back.ops.filter((o) => o.op === 'add_bone').length === 3 && !thrown(() => replay([...base, ...back.ops])), 'modules: fold back, another facing and an existing bone as the door replay too (ctxFromState)');
  const dp = doorPart(ctx, { kind: 'slide', center: [0, 1.15, 0.662], size: [0.5, 0.4, 0.03], dir: 'up', parent: 'head' }, { prefix: 'tm_' });
  ok(dp.unit === 'm' && dp.open === 0.4 && dp.sidecar.dist === 0.4 && dp.ops.some((o) => o.op === 'set_joint' && o.type === 'slide'), 'modules: doorPart builds a slide door on its own (reusable by another module)');
  const tm = attachModule(ctx, { kind: 'turret_muzzle', at: [0, 0.8, -0.4], bone: 'body', radius: 0.3, footprint: [3, 3] });
  ok(tm.sidecar.swing.bone === 'yaw' && tm.sidecar.grab === 'muzzle' && tm.ops.some((o) => o.op === 'contract' && o.yawSweep === 'yaw' && o.bones.runtime.join() === 'head,yaw,pitch,muzzle') && !thrown(() => replay([...base, ...tm.ops])),
    `modules: turret_muzzle adds yaw / pitch / muzzle as runtime bones and replays (sweep ${tm.sidecar.sweep.radius} m)`);
  ok(/leaves the 1 x 1 footprint/.test(thrown(() => attachModule(ctx, { kind: 'turret_muzzle', at: [0, 0.8, -0.4], bone: 'body', radius: 0.3, footprint: [1, 1] }))), 'modules: turret_muzzle refuses a turret that sweeps outside the footprint');

  // ---- build 1: the machine with its kiss rig
  const repM = await new Forge('t_kit_machine', { ops: [...base, ...A.ops] }).check({ flex: false });
  ok(repM.score >= 90 && !errs(repM).length, `modules: machine + kiss_lips checks at ${repM.score} with no errors${show(repM) ? ` (${show(repM)})` : ''}`);
  ok(repM.contract?.pass, `modules: its contract passes ${repM.contract?.passed}/${repM.contract?.total}${repM.contract?.pass ? '' : `: ${failing(repM)}`}`);

  // ---- building parts: placing maths and key shapes
  const e = eulerFromBasis([0, 0, -1], [0, 1, 0]);
  ok(JSON.stringify(e) === '[0,90,0]' && JSON.stringify(eulerFromBasis([1, 0, 0], [0, 1, 0])) === '[0,0,0]' && JSON.stringify(faceBasis('x').u) === '[0,0,-1]' && plate2D === plateByBasis, `building: eulerFromBasis / faceBasis place a face looking along +X (${JSON.stringify(e)})`);
  ok(JSON.stringify(hold(2, 5)) === '[[0,5],[2,5]]' && JSON.stringify(hold(1, { a: 3 })) === '{"a":[[0,3],[1,3]]}' && JSON.stringify(seq([[0, { a: 0 }], [1, { a: 4, b: 2 }]])) === '{"a":[[0,0],[1,4]],"b":[[1,2]]}'
    && JSON.stringify(sway(2, 8, 1)) === '[[0,0],[0.5,8],[1,0],[1.5,-8],[2,0]]' && wave(1, 4, 2).at(-1)[1] === 0 && pulse(1, 4, 6)[2][1] === 6 && JSON.stringify(spin(1, 360)) === '[[0,0],[0.25,90],[0.5,180],[0.75,270],[1,360]]',
  'building: hold / seq / sway / wave / pulse / spin give the key shapes the faction kits each rewrote');
  ok(JSON.stringify(mergeContract({ bones: { runtime: ['a'] }, lanes: [{ name: 'd' }] }, { bones: { runtime: ['a', 'b'], unkeyed: ['a'] } })) === '{"bones":{"runtime":["a","b"],"unkeyed":["a"]},"lanes":[{"name":"d"}]}', 'building: mergeContract joins lists and merges objects');

  // ---- build 2: a building made only of kit parts, with the contract its parts declare
  const B = kitBuilding(), opsB = B.K.doc().ops;
  ok(B.D.lane.at.join() === '0,3' && B.D.lane.width === 1.8 && B.D.lane.doors.join() === 'door' && B.contract.lanes.length === 1 && B.contract.yawSweep === 'yaw' && B.contract.bones.runtime.join() === 'door,yaw,pitch,muzzle'
    && B.contract.clips.layering.idle.never.join() === 'door,yaw,pitch' && B.contract.clips.layering.open.only.join() === 'door' && 'close' in B.contract.clips.required,
  `building: door() and turret() return the declarations for the contract (lane ${JSON.stringify(B.D.lane)})`);
  const sw = sweptRadius(opsB, 'yaw');
  ok(sw.radius > 1.5 && sw.radius < 2.6 && /barrel|muzzle/.test(sw.part) && !sw.unknown.length, `building: sweptRadius measures what rides the yaw bone (${sw.radius} m, furthest ${sw.part})`);
  msg = thrown(() => kitBuilding('t_kit_small', [3.5, 8]));
  ok(/turret 'yaw'/.test(msg) && /leaves the 3.5 x 8 footprint/.test(msg) && /shorten the barrel/.test(msg), `building: turret() throws when its sweep leaves the footprint (${msg.slice(0, 110)}...)`);
  msg = thrown(() => { const K = createDoc('x', { palette: BLDG.colors }); K.materials(BLDG.materials); K.bone('root', null, [0, 0, 0], [0, 1, 0]); const T = turret(K, 'root', [0, 1, 0], { radius: 0.5, footprint: [4, 4] }); K.box('boom', T.yaw, [0, 2, 2], [0.2, 0.2, 4], 'wall'); T.check(); });
  ok(/furthest: boom/.test(msg), 'building: T.check() after building on the turret catches a later part that sweeps outside');
  const two = thrown(() => { const K = createDoc('x', { palette: BLDG.colors }); K.materials(BLDG.materials); K.bone('root', null, [0, 0, 0], [0, 1, 0]); const a = door(K, 'gate', 'root', [-2, 0, 3], { kind: 'double', clips: false }), b = door(K, 'hatch', 'root', [2, 0, 3], { kind: 'hinge', side: 'R', clips: false }); doorClips(K, [a, b]); const s = replay(K.doc().ops).state; if (Object.keys(s.clips.find((c) => c.name === 'open').keys).join() !== 'gateL,gateR,hatch') throw new Error('keys'); stringLights(K, 'sl', 'root', [0, 3, 0], [2, 3, 0], 4); replay(K.doc().ops); });
  ok(!two && /no dots/.test(thrown(() => door(createDoc('x'), 'door.L', 'root', [0, 0, 0]))), `building: hinged and double doors share one open / close pair through doorClips; a dotted door name is refused${two ? ` (${two})` : ''}`);
  const repB = await new Forge('t_kit_bldg', { ops: opsB }).check({ flex: false });
  ok(repB.score >= 90 && !errs(repB).length, `building: a building of kit parts checks at ${repB.score} with no errors${show(repB) ? ` (${show(repB)})` : ''}`);
  const line = (re) => repB.contract.lines.find((l) => re.test(l.name));
  ok(repB.contract.pass && repB.contract.total >= 14, `building: its contract passes every line (${repB.contract.passed}/${repB.contract.total})${repB.contract.pass ? '' : `: ${failing(repB)}`}`);
  ok(line(/lane completely clear at the end of 'open'/)?.pass && line(/lane clear at bind/)?.pass && line(/every heading of 'yaw'/)?.pass && line(/'open' animates only door/)?.pass && line(/'idle' does not animate/)?.pass,
    `building: the door lane is clear at the end of open, and the footprint holds at every yaw heading (${line(/every heading/)?.value})`);
  return { seconds: (Date.now() - t0) / 1000, machine: repM.score, building: repB.score, contract: `${repB.contract.passed}/${repB.contract.total}` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let pass = 0, fail = 0;
  const r = await runKitPartsTests((cond, msg) => { if (cond) pass++; else fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); });
  console.log(`${pass} passed, ${fail} failed${r ? ` in ${r.seconds.toFixed(1)} s (machine ${r.machine}, building ${r.building}, contract ${r.contract})` : ''}`);
  process.exit(fail ? 1 : 0);
}
