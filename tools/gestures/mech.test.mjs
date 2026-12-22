// mech family tests (node tools/gestures/run.mjs mech)
import { quatRotate } from '../../core/math.js';
import { buggy, turret, engine, press, gears, panel, crate, jack, robot, tinRobot, periscope, heli, gunman, cabinet } from './demos/mech.mjs';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const P = (state, clip, time, bone) => t.pose(state, clip, time).get(bone);
  const clipOf = (state, name) => state.clips.find((c) => c.name === name);
  const span = (f, D, n = 48) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i <= n; i++) { const v = f((D * i) / n); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const closes = (c) => ['keys', 'quats', 'moves', 'scales'].every((f) => Object.values(c[f] || {}).every((l) => { const a = l[0][1], b = l.at(-1)[1]; return Array.isArray(a) ? a.every((x, i) => Math.abs(x - b[i]) < 2e-3) : Math.abs(a - b) < 0.05 || Math.abs(Math.abs(a - b) % 360) < 0.05 || Math.abs((Math.abs(a - b) % 360) - 360) < 0.05; }));
  const qang = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))) * 57.2958;

  // ---------------------------------------------------------------- strut_flex
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'strut_flex' }]);
    t.ok(r.clip === 'strut_flex' && !r.warn, `strut_flex land: clean ${JSON.stringify(r.warn)}`);
    const D = r.duration;
    const body = span((x) => P(state, 'strut_flex', x, 'body').p[1], D), wheel = span((x) => P(state, 'strut_flex', x, 'wheel_f.L').p[1], D);
    t.ok(body > 0.05 && wheel < 0.004, `strut_flex land: the body drops ${body.toFixed(3)} m while the wheels stay planted (${wheel.toFixed(4)} m)`);
    const coil = span((x) => P(state, 'strut_flex', x, 'coil_f.L').s?.[1] ?? 1, D);
    t.ok(coil > 0.15, `strut_flex land: the coils squash (${coil.toFixed(2)})`);
    t.ok(closes(clipOf(state, 'strut_flex')), 'strut_flex land: loop closes');
    t.ok(!(await t.glbExact('gx_strut_t', [...buggy({ antenna: false, wipers: false, beacon: false, exhaust: false }), { op: 'gesture', kind: 'strut_flex' }])), 'strut_flex: GLB plays the solve');
  }
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'bump' }]);
    t.ok(!r.warn && r.addedBones?.includes('bump'), `strut_flex bump: clean, adds the bump ${JSON.stringify(r.warn)}`);
    const c = clipOf(state, 'strut_flex'), spin = c.keys['wheel_f.L'];
    t.ok(spin && Math.abs(spin.at(-1)[1]) >= 359, 'strut_flex bump: the wheels spin whole turns');
    const lift = span((x) => P(state, 'strut_flex', x, 'wheel_f.L').p[1], r.duration);
    t.ok(lift > 0.05, `strut_flex bump: the front wheel rides over the bump (${lift.toFixed(3)} m)`);
    t.ok(closes(c), 'strut_flex bump: loop closes');
  }
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'hop' }]);
    const up = span((x) => P(state, 'strut_flex', x, 'wheel_r.R').p[1], r.duration);
    t.ok(!r.warn && up > 0.15, `strut_flex hop: the wheels leave the ground ${up.toFixed(3)} m ${JSON.stringify(r.warn)}`);
  }
  for (const mode of ['idle', 'lowrider']) {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode }]);
    const wheel = span((x) => P(state, 'strut_flex', x, 'wheel_r.L').p[1], r.duration);
    t.ok(!r.warn && closes(clipOf(state, 'strut_flex')) && wheel < 0.01, `strut_flex ${mode}: clean, loops, wheels planted (${wheel.toFixed(4)})`);
  }
  { // a rig without slide joints: leaf strut legs scale (a lander)
    const ops = [
      { op: 'add_bone', name: 'pod', head: [0, 0.6, 0], tail: [0, 0.9, 0] },
      ...[[0.3, 0.3], [-0.3, 0.3], [0, -0.35]].map(([x, z], i) => ({ op: 'add_bone', name: `strut_${i}`, parent: 'pod', head: [x * 0.6, 0.6, z * 0.6], tail: [x, 0, z] })),
      { op: 'gesture', kind: 'strut_flex' },
    ];
    const { state, r } = run(ops);
    const D = r.duration, foot = (x) => { const W = t.pose(state, 'strut_flex', x); const w = W.get('strut_0'), b = state.bones.find((q) => q.name === 'strut_0'); const d = [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]].map((v, i) => v * (w.s?.[i] ?? 1)); return w.p[1] + quatRotate(w.q, d)[1]; };
    t.ok(!r.warn && span((x) => P(state, 'strut_flex', x, 'pod').p[1], D) > 0.02 && span(foot, D) < 0.01, `strut_flex: leaf struts scale and their feet stay down (${span(foot, D).toFixed(4)})`);
  }
  t.ok(/needs suspension struts/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'strut_flex' }]))), 'strut_flex: helpful error without struts');

  // ---------------------------------------------------------------- piston_pump
  {
    const { state, r } = run([...engine(), { op: 'gesture', kind: 'piston_pump' }]);
    t.ok(!r.warn && /crank 'crank'/.test(r.notes.join()), `piston_pump crank: clean ${JSON.stringify(r.warn)}`);
    // the yoke follows the crank pin exactly: the pin's height minus the piston's offset is constant
    const pinY = (x) => { const w = t.pose(state, 'piston_pump', x).get('crank'); return w.p[1] + quatRotate(w.q, [0, 0.1, 0.095])[1]; };
    const gap = span((x) => pinY(x) - P(state, 'piston_pump', x, 'piston').p[1], r.duration);
    const travel = span((x) => P(state, 'piston_pump', x, 'piston').p[1], r.duration);
    t.ok(travel > 0.18 && gap < 0.005, `piston_pump crank: piston travels ${travel.toFixed(3)} m locked to the pin (drift ${gap.toFixed(4)})`);
    t.ok(clipOf(state, 'piston_pump').keys.flywheel, 'piston_pump: the flywheel turns with the crank');
    t.ok(closes(clipOf(state, 'piston_pump')), 'piston_pump crank: loop closes');
  }
  {
    const ops = [...press(), { op: 'gesture', kind: 'piston_pump' }];
    const { state, r } = run(ops);
    const lo = Math.min(...Array.from({ length: 49 }, (_, i) => P(state, 'piston_pump', (r.duration * i) / 48, 'ram.L').p[1]));
    t.ok(!r.warn && 1.1 - lo > 0.3, `piston_pump hammer: the ram strikes down ${(1.1 - lo).toFixed(3)} m ${JSON.stringify(r.warn)}`);
    t.ok(closes(clipOf(state, 'piston_pump')), 'piston_pump hammer: loop closes (wrapped)');
    t.ok(!(await t.glbExact('gx_hammer_t', ops)), 'piston_pump hammer: GLB plays the solve');
  }
  t.ok(/needs a piston/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'piston_pump' }]))), 'piston_pump: helpful error without slides');

  // ---------------------------------------------------------------- engine_idle
  {
    const ops = [...buggy({ antenna: false, wipers: false, beacon: false }), { op: 'gesture', kind: 'engine_idle' }];
    const { state, r } = run(ops);
    t.ok(!r.warn && r.addedBones.filter((b) => b.startsWith('puff')).length >= 2, `engine_idle: puffs ${JSON.stringify(r.warn)}`);
    const c = clipOf(state, 'engine_idle');
    t.ok(closes(c), 'engine_idle: loop closes');
    const shake = span((x) => P(state, 'engine_idle', x, 'body').p[1], r.duration, 90), wheel = span((x) => P(state, 'engine_idle', x, 'wheel_f.L').p[1], r.duration, 90);
    t.ok(shake > 0.002 && wheel < 0.0015, `engine_idle: the body rumbles ${shake.toFixed(4)} m, wheels stay planted (${wheel.toFixed(4)})`);
    let seen = 0; for (let i = 0; i <= 20; i++) { const W = t.pose(state, 'engine_idle', (r.duration * i) / 20); if (r.addedBones.some((b) => (W.get(b).s?.[0] ?? 1) > 0.5)) seen++; }
    t.ok(seen > 12, `engine_idle: smoke is in the air most of the time (${seen}/21)`);
    t.ok(!(await t.glbExact('gx_engine_t', ops)), 'engine_idle: GLB plays the solve');
    const h = run([...rigs.humanoid(), { op: 'gesture', kind: 'engine_idle' }]);
    t.ok(/hips|spine|body/.test(h.r.notes.join()) && !h.r.warn, 'engine_idle: runs on a humanoid with zero params (shivers)');
  }

  // ---------------------------------------------------------------- recoil
  {
    const { state, r } = run([...turret(), { op: 'gesture', kind: 'recoil' }]);
    t.ok(!r.warn && !clipOf(state, 'recoil').loop, `recoil: clean one-shot ${JSON.stringify(r.warn)}`);
    const z = (x) => P(state, 'recoil', x, 'barrel').p[2];
    t.ok(z(0.1) - z(0.285) > 0.12 && Math.abs(z(r.duration) - z(0)) < 1e-3, `recoil: the barrel slams back ${(z(0.1) - z(0.285)).toFixed(3)} m and runs out again`);
    const fl = r.addedBones.find((b) => b.startsWith('flash'));
    t.ok((P(state, 'recoil', 0.27, fl).s?.[0] ?? 1) > 0.8 && (P(state, 'recoil', 0.5, fl).s?.[0] ?? 1) < 0.01, 'recoil: the flash pops and is gone');
    const climb = qang(P(state, 'recoil', 0.3, 'gun').q, P(state, 'recoil', 0, 'gun').q);
    t.ok(climb > 4, `recoil: the mount kicks up ${climb.toFixed(1)} deg`);
    const b = run([...buggy({ gun: true, antenna: false, wipers: false }), { op: 'gesture', kind: 'recoil', count: 2, every: 0.5 }]);
    t.ok(!b.r.warn && /on its struts/.test(b.r.notes.join()), 'recoil: a gun on a buggy rocks it on its struts');
    t.ok(/needs a gun bone/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'recoil' }]))), 'recoil: helpful error without a gun');
  }

  // ---------------------------------------------------------------- servo_scan
  {
    const { state, r } = run([...turret(), { op: 'gesture', kind: 'servo_scan' }]);
    const k = clipOf(state, 'servo_scan').keys.turret.map(([, v]) => v);
    t.ok(!r.warn && Math.min(...k) < -20 && Math.max(...k) > 20 && Math.abs(k.at(-1)) < 0.5 && clipOf(state, 'servo_scan').keys.gun, `servo_scan: sweeps both ways (${Math.min(...k).toFixed(0)}..${Math.max(...k).toFixed(0)}), tilts the gun, ends centred`);
    const h = run([...rigs.humanoid(), { op: 'gesture', kind: 'servo_scan' }]);
    t.ok(!h.r.warn && /'head'/.test(h.r.notes.join()), 'servo_scan: a humanoid head with zero params');
  }

  // ---------------------------------------------------------------- gauge_flicker
  {
    const ops = [...panel(), { op: 'gesture', kind: 'gauge_flicker', at: { at: 'console@0.7', offset: [0, 0, 0.16] } }];
    const { state, r } = run(ops);
    const v = clipOf(state, 'gauge_flicker').keys[r.addedBones[0]].map(([, x]) => x);
    t.ok(!r.warn && Math.max(...v) > 180 && Math.min(...v) > 40 && r.addedParts.length >= 5, `gauge_flicker: builds a gauge, needle surges to ${Math.max(...v).toFixed(0)} deg`);
    t.ok(closes(clipOf(state, 'gauge_flicker')), 'gauge_flicker: loop closes');
    t.ok(!(await t.glbExact('gx_gauge_t', ops)), 'gauge_flicker: GLB plays the solve');
    t.ok(/needs a needle bone .* or at/.test(t.err(() => replay([...panel(), { op: 'gesture', kind: 'gauge_flicker' }]))), 'gauge_flicker: helpful error');
  }

  // ---------------------------------------------------------------- antenna_whip
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'antenna_whip' }]);
    const tip = (x) => P(state, 'antenna_whip', x, 'antenna_4').p[2];
    t.ok(!r.warn && tip(0.3) - tip(0) > 0.05 && tip(0.55) < tip(0.3), `antenna_whip: the tip flings forward (${(tip(0.3) - tip(0)).toFixed(3)}) and whips back`);
    t.ok(Math.abs(tip(r.duration) - tip(0)) < 0.01, 'antenna_whip: settles back');
    const rb = run([...robot(), { op: 'gesture', kind: 'antenna_whip', jolt: 'hit' }]);
    t.ok(!rb.r.warn, 'antenna_whip: a robot head antenna, side hit');
    t.ok(/needs an antenna chain/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'antenna_whip' }]))), 'antenna_whip: helpful error');
  }

  // ---------------------------------------------------------------- hatch
  {
    const { state, r } = run([...crate(), { op: 'gesture', kind: 'hatch' }]);
    const v = clipOf(state, 'hatch').keys.lid.map(([, x]) => x);
    t.ok(!r.warn && Math.min(...v) < -100 && Math.abs(v.at(-1)) < 0.5, `hatch: opens ${Math.min(...v).toFixed(0)} deg (past its stop of -108, clamped by the limit) and shuts`);
    t.ok(/needs a hatch/.test(t.err(() => replay([...turret(), { op: 'gesture', kind: 'hatch' }]))), 'hatch: helpful error');
  }

  // ---------------------------------------------------------------- gear_spin
  {
    const { state, r } = run([...gears(), { op: 'gesture', kind: 'gear_spin' }]);
    const K = clipOf(state, 'gear_spin').keys, end = (b) => K[b].at(-1)[1];
    t.ok(!r.warn && Math.abs(end('gear_small') / end('gear_big') + 2) < 1e-6 && Math.abs(end('gear_top') / end('gear_big') - 3) < 1e-6 && end('fan') === end('gear_top') && end('pulley') === end('gear_small'), `gear_spin: meshing ratios -2 and 3, axle-mates turn together ${JSON.stringify(r.warn)}`);
    t.ok(closes(clipOf(state, 'gear_spin')), 'gear_spin: whole turns, loop closes');
    const tk = run([...gears(), { op: 'gesture', kind: 'gear_spin', mode: 'tick' }]);
    t.ok(!tk.r.warn && clipOf(tk.state, 'gear_spin').loop, 'gear_spin tick: a seamless clockwork loop');
    const su = run([...gears(), { op: 'gesture', kind: 'gear_spin', mode: 'spinup' }]);
    t.ok(!su.r.warn && !clipOf(su.state, 'gear_spin').loop, 'gear_spin spinup: one-shot');
    t.ok(/needs gears/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'gear_spin' }]))), 'gear_spin: helpful error');
  }

  // ---------------------------------------------------------------- spring_boing
  {
    const { state, r } = run([...jack(), { op: 'gesture', kind: 'spring_boing' }]);
    const top = (x) => { const W = t.pose(state, 'spring_boing', x); return W.get('spring').p[1] + 0.32 * (W.get('spring').s?.[1] ?? 1); };
    const gap = span((x) => P(state, 'spring_boing', x, 'head').p[1] - top(x), r.duration);
    const h = span((x) => P(state, 'spring_boing', x, 'head').p[1], r.duration);
    t.ok(!r.warn && h > 0.2 && gap < 0.003, `spring_boing: the head rides the spring top (travel ${h.toFixed(3)}, drift ${gap.toFixed(4)})`);
    t.ok(closes(clipOf(state, 'spring_boing')), 'spring_boing: loop closes');
    t.ok(/cannot scale/.test(t.err(() => replay([{ op: 'add_bone', name: 'spring', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'top', parent: 'spring', head: [0, 1, 0], tail: [0, 1.2, 0] }, { op: 'gesture', kind: 'spring_boing' }]))), 'spring_boing: helpful error when the spring has children');
  }

  // ---------------------------------------------------------------- clank_step
  {
    const { state, r } = run([...robot(), { op: 'gesture', kind: 'clank_step', into: 'walk' }]);
    t.ok(!r.warn && state.clips.length === 1 && /2 footfalls/.test(r.notes.join()), `clank_step: layered into walk ${JSON.stringify(r.warn)}`);
    const base = replay(robot()).state;
    let d = 0; for (let i = 0; i <= 40; i++) { const x = (r.duration * i) / 40; d = Math.max(d, qang(P(state, 'walk', x, 'head').q, t.pose(base, 'walk', x).get('head').q)); }
    t.ok(d > 2, `clank_step: the head rattles on top of the walk (${d.toFixed(1)} deg)`);
    t.ok(closes(clipOf(state, 'walk')), 'clank_step: loop closes (wrapped)');
    t.ok(/layer it onto a walk/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'clank_step' }]))), 'clank_step: helpful error without a walk');
  }

  // ---------------------------------------------------------------- blinker
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'blinker' }]);
    const halo = r.addedBones.find((b) => b.startsWith('halo'));
    const s = Array.from({ length: 41 }, (_, i) => P(state, 'blinker', (r.duration * i) / 40, halo).s?.[0] ?? 1);
    t.ok(!r.warn && Math.min(...s) < 0.01 && Math.max(...s) > 0.99, 'blinker: the halo flashes on and off');
    t.ok(closes(clipOf(state, 'blinker')), 'blinker: loop closes');
    const bc = run([...buggy(), { op: 'gesture', kind: 'blinker', pattern: 'beacon' }]);
    t.ok(!bc.r.warn && clipOf(bc.state, 'blinker').keys[bc.r.addedBones.find((b) => b.startsWith('beam'))], 'blinker beacon: a beam turns');
    const pn = run([...panel(), { op: 'gesture', kind: 'blinker', at: 'console.tail', pattern: 'double' }]);
    t.ok(!pn.r.warn && pn.r.addedParts.includes('lamp_lens'), 'blinker: builds a lamp at a point');
    const al = run([...panel(), { op: 'gesture', kind: 'blinker', at: 'console.tail', pattern: 'alternate' }]);
    t.ok(/two or more lamps/.test(al.r.warn?.join()), 'blinker alternate: warns with a single lamp');
    t.ok(/needs a lamp bone/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'blinker' }]))), 'blinker: helpful error');
  }

  // ---------------------------------------------------------------- wiper
  {
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'wiper' }]);
    const v = clipOf(state, 'wiper').keys['wiper.L'].map(([, x]) => x);
    t.ok(!r.warn && Math.max(...v) > 90 && Math.abs(v.at(-1)) < 0.5, `wiper: sweeps ${Math.max(...v).toFixed(0)} deg and parks`);
    t.ok(/needs wiper arms/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'wiper' }]))), 'wiper: helpful error');
  }
  // ---------------------------------------------------------------- telescope
  {
    const ops = [...periscope(), { op: 'gesture', kind: 'telescope' }];
    const { state, r } = run(ops);
    const y = (x) => P(state, 'telescope', x, 'scope_head').p[1];
    t.ok(!r.warn && y(1.2) - y(0) > 0.6 && Math.abs(y(r.duration) - y(0)) < 1e-3, `telescope: the head rises ${(y(1.2) - y(0)).toFixed(2)} m and comes back down`);
    const K = clipOf(state, 'telescope').keys;
    t.ok(K.scope_head && Math.max(...K.scope_head.map(([, v]) => v)) > 30, 'telescope: the head looks round while up');
    const first = (n) => K[n].findIndex(([, v]) => v > 0.05);
    t.ok(first('stage_1') < first('stage_2') && first('stage_2') < first('stage_3'), 'telescope: stages go out one after another');
    t.ok(!(await t.glbExact('gx_tele_t', ops)), 'telescope: GLB plays the solve');
    t.ok(/needs telescoping stages/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'telescope' }]))), 'telescope: helpful error');
  }

  // ---------------------------------------------------------------- power_down
  {
    const { state, r } = run([...rigs.humanoid(), { op: 'gesture', kind: 'power_down' }]);
    const head = (x) => P(state, 'power_down', x, 'head').p[1];
    t.ok(!r.warn && head(0) - head(2.2) > 0.04 && qang(P(state, 'power_down', 2.2, 'head').q, P(state, 'power_down', 0, 'head').q) > 40 && Math.abs(head(r.duration) - head(0)) < 1e-3, `power_down: zero params on a humanoid, the head sags ${(head(0) - head(2.2)).toFixed(2)} m and reboots`);
    t.ok(closes(clipOf(state, 'power_down')), 'power_down reboot: loop closes');
    const off = run([...rigs.humanoid(), { op: 'gesture', kind: 'power_down', mode: 'off' }]);
    t.ok(!off.r.warn && !clipOf(off.state, 'power_down').loop, 'power_down off: one-shot, stays down');
    const w = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'power_down', into: 'walk', mode: 'off' }]);
    t.ok(w.state.clips.length === 1, 'power_down: layers into a walk (winds down mid-stride)');
  }

  // ================================================================ review regressions (defects found by trying to break the family)
  const runs = (ops) => { try { return run(ops); } catch (e) { return { err: e.message }; } };
  const keyRange = (state, clip, bone) => { const k = clipOf(state, clip).keys?.[bone] || []; return [Math.min(...k.map(([, v]) => v)), Math.max(...k.map(([, v]) => v))]; };
  const minY = (state, clip, bone, D, n = 96) => Math.min(...Array.from({ length: n + 1 }, (_, i) => P(state, clip, (D * i) / n, bone).p[1]));
  { // engine_idle: short clips, slow rpm and fast tempo used to hang (puff lanes); now they run, quickly
    for (const g of [{ duration: 0.3 }, { duration: 0.9 }, { rpm: 0.2 }, { speed: 2.5 }]) {
      const t0 = Date.now(), r = runs([...buggy(), { op: 'gesture', kind: 'engine_idle', ...g }]);
      t.ok(!r.err && !r.r.warn && Date.now() - t0 < 3000 && closes(clipOf(r.state, 'engine_idle')), `engine_idle ${JSON.stringify(g)}: runs and loops ${r.err || ''}`);
    }
    const f = run([...buggy(), { op: 'gesture', kind: 'engine_idle', speed: 2 }]), s = run([...buggy(), { op: 'gesture', kind: 'engine_idle' }]);
    const puffs = (r) => Number(/(\d+) puffs per loop/.exec(r.r.notes.join())[1]) / r.r.duration;
    t.ok(puffs(f) > 1.7 * puffs(s), `engine_idle: speed 2 puffs faster (${puffs(f).toFixed(1)} vs ${puffs(s).toFixed(1)} per s)`);
    t.ok(/exhaust: no bone 'exhuast' \(did you mean 'exhaust'\?\)/.test(t.err(() => replay([...buggy(), { op: 'gesture', kind: 'engine_idle', exhaust: 'exhuast.tail' }]))), 'engine_idle: a misspelt exhaust names the param and the bone');
  }
  { // recoil: tempo, short clips, layering and machine-gun fire used to throw
    for (const [rig, g] of [[turret, { count: 6, every: 0.1 }], [turret, { speed: 2 }], [turret, { duration: 0.8 }], [turret, { count: 4, every: 0.08 }]]) {
      const r = runs([...rig(), { op: 'gesture', kind: 'recoil', ...g }]);
      t.ok(!r.err && !r.r.warn, `recoil ${JSON.stringify(g)}: runs ${r.err || JSON.stringify(r.r?.warn) || ''}`);
    }
    const mg = run([...turret(), { op: 'gesture', kind: 'recoil', count: 6, every: 0.1 }]);
    t.ok(mg.r.addedBones.filter((b) => b.startsWith('gunsmoke')).length >= 5, 'recoil: a machine gun gets enough smoke lanes');
    const walk = runs([...gunman(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'recoil', into: 'walk' }]);
    t.ok(!walk.err && walk.state.clips.length === 1, `recoil: layers into a walk ${walk.err || ''}`);
    const h = run([...gunman(), { op: 'gesture', kind: 'recoil' }]);
    const hk = (x) => P(h.state, 'recoil', x, 'hand.R').p[1];
    t.ok(/the arm kicks/.test(h.r.notes.join()) && hk(0.3) - hk(0) > 0.015, `recoil: a hand-held gun kicks the hand up ${((hk(0.3) - hk(0)) * 100).toFixed(1)} cm`);
  }
  { // antenna_whip: tempo used to throw; into a walk it no longer lurches the head; the wheels do not skid
    const r = runs([...buggy(), { op: 'gesture', kind: 'antenna_whip', speed: 2 }]);
    t.ok(!r.err && !r.r.warn, `antenna_whip speed 2: runs ${r.err || ''}`);
    const w = run([...robot(), { op: 'gesture', kind: 'antenna_whip', into: 'walk' }]);
    t.ok(!/lurches/.test(w.r.notes.join()) && !clipOf(w.state, 'walk').quats?.head?.length !== undefined, 'antenna_whip into walk: only the whip, no head lurch');
    const s = run([...buggy(), { op: 'gesture', kind: 'antenna_whip' }]);
    const skid = span((x) => P(s.state, 'antenna_whip', x, 'wheel_f.L').p[2], s.r.duration, 96);
    t.ok(skid < 0.008, `antenna_whip: the wheels do not skid when the body lurches (${(skid * 1000).toFixed(1)} mm)`);
    const rb = run([...robot(), { op: 'gesture', kind: 'antenna_whip', jolt: 'hit' }]);
    t.ok(/'chest' lurches/.test(rb.r.notes.join()), 'antenna_whip: a head antenna lurches the chest, never the head');
  }
  { // strut_flex: hop on a short clip lowers the jump; amount never overruns the struts; bump amount is linear
    for (const g of [{ mode: 'hop', speed: 2 }, { mode: 'hop', duration: 1.2 }]) {
      const r = runs([...buggy(), { op: 'gesture', kind: 'strut_flex', ...g }]);
      t.ok(!r.err && !r.r.warn && /room for/.test(r.r.notes.join()), `strut_flex ${JSON.stringify(g)}: fits by jumping lower ${r.err || ''}`);
    }
    for (const mode of ['land', 'bump', 'lowrider', 'hop']) {
      const r = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode, amount: 2 }]);
      const [lo, hi] = keyRange(r.state, 'strut_flex', 'strut_f.L'), wy = minY(r.state, 'strut_flex', 'wheel_f.L', r.r.duration);
      t.ok(lo >= -0.12 - 1e-6 && hi <= 0.1 + 1e-6 && wy > 0.245, `strut_flex ${mode} amount 2: the struts stay in their travel (${lo.toFixed(3)}..${hi.toFixed(3)}) and the wheel never sinks (${wy.toFixed(3)})`);
    }
    const b1 = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'bump', amount: 0.5 }]), b2 = run([...buggy(), { op: 'gesture', kind: 'strut_flex', mode: 'bump', amount: 1 }]);
    const lift = (r) => span((x) => P(r.state, 'strut_flex', x, 'wheel_f.L').p[1], r.r.duration);
    t.ok(Math.abs(lift(b2) / lift(b1) - 2) < 0.25, `strut_flex bump: the bump scales linearly with amount (${(lift(b2) / lift(b1)).toFixed(2)}x)`);
    const l = run([...buggy(), { op: 'gesture', kind: 'strut_flex' }]);
    const skid = span((x) => P(l.state, 'strut_flex', x, 'wheel_f.L').p[2], l.r.duration, 96);
    const ant = qang(P(l.state, 'strut_flex', 0.5, 'antenna_4').q, P(l.state, 'strut_flex', 0.5, 'body').q) - qang(P(l.state, 'strut_flex', 0, 'antenna_4').q, P(l.state, 'strut_flex', 0, 'body').q);
    t.ok(skid < 0.006 && Math.abs(ant) > 2, `strut_flex land: wheels do not skid (${(skid * 1000).toFixed(1)} mm) and the antenna follows through (${ant.toFixed(1)} deg)`);
    t.ok(/strut_flex.struts: no strut 'strut_fx.R'; did you mean 'strut_f.R'/.test(t.err(() => replay([...buggy(), { op: 'gesture', kind: 'strut_flex', struts: ['strut_f.L', 'strut_fx.R'] }]))), 'strut_flex: a misspelt strut names the param and the closest bone');
  }
  { // piston_pump / telescope never take suspension for pistons; the hammer housing walks up past slide parents
    t.ok(/carry wheels: they are suspension/.test(t.err(() => replay([...buggy(), { op: 'gesture', kind: 'piston_pump' }]))), 'piston_pump: refuses to pump a car\'s suspension, says why');
    t.ok(/needs telescoping stages/.test(t.err(() => replay([...buggy(), { op: 'gesture', kind: 'telescope' }]))), 'telescope: the struts are not a telescope');
    const ps = runs([...periscope(), { op: 'gesture', kind: 'piston_pump' }]);
    t.ok(!ps.err && !ps.r.warn, `piston_pump hammer on nested slides: the shudder goes to the base ${ps.err || ''}`);
    const fast = run([...press(), { op: 'gesture', kind: 'piston_pump', speed: 2 }]), slow = run([...press(), { op: 'gesture', kind: 'piston_pump' }]);
    const per = (r) => Number(/(\d+) strikes per loop/.exec(r.r.notes.join())[1]) / r.r.duration;
    t.ok(Math.abs(per(fast) / per(slow) - 2) < 0.3, `piston_pump: speed 2 strikes twice as often (${per(fast).toFixed(2)} vs ${per(slow).toFixed(2)} /s)`);
    const big = run([...press(), { op: 'gesture', kind: 'piston_pump', amount: 2 }]);
    t.ok(keyRange(big.state, 'piston_pump', 'ram.L')[0] >= -0.42 && /92%/.test(big.r.notes.join()), 'piston_pump amount 2: held inside the ram\'s travel, with a note');
    t.ok(/list them base to tip/.test(t.err(() => replay([...periscope(), { op: 'gesture', kind: 'telescope', stages: ['stage_3', 'stage_1'] }]))), 'telescope: stages out of order get a clear error');
  }
  { // spring_boing: big amounts clamp; a slide spring stays above the floor and inside its limits
    const r = runs([...jack(), { op: 'gesture', kind: 'spring_boing', amount: 2.5 }]);
    t.ok(!r.err && !r.r.warn, `spring_boing amount 2.5: runs ${r.err || ''}`);
    const pogo = [{ op: 'add_bone', name: 'base', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'spring', parent: 'base', head: [0, 0.1, 0], tail: [0, 0.6, 0] }, { op: 'set_joint', bone: 'spring', type: 'slide', axis: 'roll', min: -0.3, max: 0.3 }, { op: 'add_bone', name: 'seat', parent: 'spring', head: [0, 0.6, 0], tail: [0, 0.75, 0] }, { op: 'gesture', kind: 'spring_boing' }];
    const pg = run(pogo);
    t.ok(minY(pg.state, 'spring_boing', 'spring', pg.r.duration) > -0.002, `spring_boing: a slide spring stops at the floor (${minY(pg.state, 'spring_boing', 'spring', pg.r.duration).toFixed(3)})`);
  }
  { // hatch: a free door bone across its width swings OUT on a vertical hinge; amount works with limits
    const r = run([...cabinet(), { op: 'gesture', kind: 'hatch' }]);
    const tip = (x) => { const W = t.pose(r.state, 'hatch', x), w = W.get('door'); return [w.p[0] + quatRotate(w.q, [0.6, 0, 0])[0], w.p[2] + quatRotate(w.q, [0.6, 0, 0])[2], w.p[1] + quatRotate(w.q, [0.6, 0, 0])[1]]; };
    t.ok(tip(1.3)[1] - 0.21 > 0.4 && Math.abs(tip(1.3)[2] - 0.5) < 0.01, `hatch: a free door swings out of the cabinet (far edge z ${tip(1.3)[1].toFixed(2)}, height kept)`);
    const a = run([...crate(), { op: 'gesture', kind: 'hatch', amount: 0.5 }]);
    t.ok(Math.abs(keyRange(a.state, 'hatch', 'lid')[0]) < 60, 'hatch: amount 0.5 opens a limited lid about half way');
  }
  { // gear_spin: tempo keeps the tick loop seamless; spinup overshoot keeps the mesh ratio
    const tk = run([...gears(), { op: 'gesture', kind: 'gear_spin', mode: 'tick', speed: 2 }]);
    t.ok(clipOf(tk.state, 'gear_spin').loop && Math.abs(tk.r.duration - 6) < 1e-6, 'gear_spin tick speed 2: twice the tick rate, still a seamless loop');
    const su = run([...gears(), { op: 'gesture', kind: 'gear_spin', mode: 'spinup' }]), K = clipOf(su.state, 'gear_spin').keys;
    const mid = Math.floor(K.gear_big.length * 0.9), rat = K.gear_small[mid][1] / K.gear_big[mid][1];
    t.ok(Math.abs(rat + 2) < 0.02, `gear_spin spinup: the coast-and-rock keeps the meshing ratio (${rat.toFixed(3)})`);
  }
  { // blinker: no flash dropped at the loop seam; speed raises the rate
    const r = run([...buggy(), { op: 'gesture', kind: 'blinker', rate: 8 }]), halo = r.r.addedBones.find((b) => b.startsWith('halo'));
    let starts = 0, prev = false; for (let i = 0; i <= 240; i++) { const on = (P(r.state, 'blinker', (r.r.duration * i) / 240, halo).s?.[0] ?? 1) > 0.5; if (on && !prev) starts++; prev = on; }
    t.ok(starts >= 15, `blinker rate 8: every flash is there, the seam included (${starts} of 16)`);
    t.ok(closes(clipOf(r.state, 'blinker')), 'blinker: wrapped flashes loop cleanly');
  }
  { // wiper / gauge: amount held inside the limits
    const w = run([...buggy(), { op: 'gesture', kind: 'wiper', amount: 2 }]);
    t.ok(keyRange(w.state, 'wiper', 'wiper.L')[1] <= 120, `wiper amount 2: stays inside its 120 deg stop (${keyRange(w.state, 'wiper', 'wiper.L')[1].toFixed(0)})`);
    const g = run([...panel(), { op: 'gesture', kind: 'gauge_flicker', at: 'console.tail', facing: [0, 1, 0], amount: 2 }]);
    t.ok(keyRange(g.state, 'gauge_flicker', g.r.addedBones[0])[1] < 245, 'gauge_flicker amount 2: the needle stops at the end of the dial');
  }
  { // servo_scan / power_down into a short walk: not frantic
    const s = run([...robot(), { op: 'gesture', kind: 'servo_scan', into: 'walk' }]);
    t.ok(/2 stops/.test(s.r.notes.join()), 'servo_scan into a 1.1 s walk: 2 stops, not 5');
    const p = run([...robot(), { op: 'gesture', kind: 'power_down', into: 'walk' }]);
    t.ok(Math.abs(clipOf(p.state, 'walk').duration - 4.4) < 0.01 && closes(clipOf(p.state, 'walk')), 'power_down into a walk: spans whole loops of it (4.4 s) and closes');
  }
  { // power_down on a quadruped: the forelegs are legs (no splay), the feet stay planted, the hips sink
    const q = run([...rigs.quadruped(), { op: 'gesture', kind: 'power_down' }]), D = q.r.duration;
    const hx = span((x) => P(q.state, 'power_down', x, 'hand.L').p[0], D), hz = span((x) => P(q.state, 'power_down', x, 'hand.L').p[2], D), hy = span((x) => P(q.state, 'power_down', x, 'hand.L').p[1], D);
    const hips = span((x) => P(q.state, 'power_down', x, 'hips').p[1], D);
    t.ok(hx < 0.005 && hz < 0.01 && hy < 0.008 && hips > 0.04, `power_down quadruped: front paws planted (${(Math.max(hx, hy, hz) * 1000).toFixed(1)} mm), hips sink ${(hips * 100).toFixed(1)} cm`);
    const h = run([...rigs.humanoid(), { op: 'gesture', kind: 'power_down' }]);
    const fy = span((x) => P(h.state, 'power_down', x, 'toes.L').p[1], h.r.duration), fz = span((x) => P(h.state, 'power_down', x, 'toes.L').p[2], h.r.duration);
    t.ok(fy < 0.008 && fz < 0.008, `power_down humanoid: knees buckle, toes stay planted (${(Math.max(fy, fz) * 1000).toFixed(1)} mm)`);
  }
  { // clank_step: the weight lands (the torso sinks), dust kicks up, quadruped forepaws count and do not skid
    const r = run([...robot(), { op: 'gesture', kind: 'clank_step', into: 'walk' }]), base = replay(robot()).state;
    let d = 0; for (let i = 0; i <= 44; i++) { const x = (r.r.duration * i) / 44; d = Math.max(d, t.pose(base, 'walk', x).get('chest').p[1] - P(r.state, 'walk', x, 'chest').p[1]); }
    t.ok(d > 0.008 && r.r.addedBones.some((b) => b.startsWith('clank_dust')), `clank_step: the torso sinks ${(d * 100).toFixed(1)} cm on each footfall and dust kicks up`);
    const q = run([...rigs.quadruped(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'clank_step', into: 'walk' }]), qb = replay([...rigs.quadruped(), { op: 'procedural_clip', kind: 'walk' }]).state;
    let slip = 0; for (let i = 0; i <= 44; i++) { const x = (q.r.duration * i) / 44; const a = P(q.state, 'walk', x, 'hand.L').p, b = t.pose(qb, 'walk', x).get('hand.L').p; slip = Math.max(slip, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
    t.ok(/hand\.L/.test(q.r.notes.join()) && slip < 0.004, `clank_step quadruped: forepaw footfalls clank, the paws do not skid (${(slip * 1000).toFixed(2)} mm; the rest is the 30 fps re-bake of the walk)`);
  }

  // ================================================================ new kinds
  { // drive
    const ops = [...buggy({ wipers: false, beacon: false, exhaust: false }), { op: 'gesture', kind: 'drive' }];
    const { state, r } = run(ops), D = r.duration;
    const z = (x) => P(state, 'drive', x, 'root').p[2];
    t.ok(!r.warn && z(D) > 1.5 && !clipOf(state, 'drive').loop, `drive: travels ${z(D).toFixed(2)} m, one-shot ${JSON.stringify(r.warn)}`);
    // the wheels roll without skidding: the wheel angle times the radius is the distance travelled
    const ang = clipOf(state, 'drive').keys['wheel_f.L'], rr = 0.25;
    t.ok(Math.abs((ang.at(-1)[1] * Math.PI / 180) * rr - z(D)) < 0.01, `drive: the wheels roll exactly the distance (${((ang.at(-1)[1] * Math.PI / 180) * rr).toFixed(3)} vs ${z(D).toFixed(3)})`);
    const pitch = (x) => { const w = P(state, 'drive', x, 'body'); return quatRotate(w.q, [0, 0, 1])[1]; };
    t.ok(pitch(0.65) > 0.01 && pitch(2.5) < -0.01, `drive: squats nose-up as it pulls away (${pitch(0.65).toFixed(3)}), dives at the stop (${pitch(2.5).toFixed(3)})`);
    const wy = span((x) => P(state, 'drive', x, 'wheel_f.L').p[1], D, 96);
    t.ok(wy < 0.006, `drive: the wheels stay on the ground (${(wy * 1000).toFixed(1)} mm)`);
    t.ok(!(await t.glbExact('gx_drive_t', ops)), 'drive: GLB plays the solve');
    const st = run([...buggy(), { op: 'gesture', kind: 'drive', mode: 'stop', speed: 2 }]);
    t.ok(!st.r.warn && /travels/.test(st.r.notes.join()), 'drive stop at speed 2: runs');
    t.ok(/needs suspension struts/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'drive' }]))), 'drive: helpful error without struts');
  }
  { // engine_start
    const ops = [...buggy({ wipers: false, beacon: false }), { op: 'gesture', kind: 'engine_start' }];
    const { state, r } = run(ops), D = r.duration;
    t.ok(!r.warn && !clipOf(state, 'engine_start').loop && r.addedBones.some((b) => b.startsWith('puff')), `engine_start: one-shot with smoke ${JSON.stringify(r.warn)}`);
    const roll = (a, b) => span((x) => quatRotate(P(state, 'engine_start', x, 'body').q, [1, 0, 0])[1], b - a, 60) ;
    const rollAt = (x) => quatRotate(P(state, 'engine_start', x, 'body').q, [1, 0, 0])[1];
    let pk = 0; for (let i = 0; i <= 30; i++) pk = Math.max(pk, Math.abs(rollAt(1.05 + i * 0.005)));
    let early = 0; for (let i = 0; i <= 30; i++) early = Math.max(early, Math.abs(rollAt(0.15 + i * 0.03)));
    t.ok(pk > 1.8 * early && pk > 0.03, `engine_start: the catch is the big lurch (${pk.toFixed(3)} vs cranking ${early.toFixed(3)})`); void roll;
    const wy = span((x) => P(state, 'engine_start', x, 'wheel_f.L').p[1], D, 96);
    t.ok(wy < 0.004, `engine_start: wheels planted on the struts (${(wy * 1000).toFixed(1)} mm)`);
    t.ok(!(await t.glbExact('gx_estart_t', ops)), 'engine_start: GLB plays the solve');
    const sl = run([...buggy(), { op: 'gesture', kind: 'engine_start', mode: 'stall' }]);
    const endRoll = Math.abs(quatRotate(P(sl.state, 'engine_start', sl.r.duration, 'body').q, [1, 0, 0])[1]);
    t.ok(!sl.r.warn && endRoll < 1e-3, `engine_start stall: sputters and comes to rest (${endRoll.toFixed(4)})`);
    const h = run([...rigs.humanoid(), { op: 'gesture', kind: 'engine_start' }]);
    t.ok(!h.r.warn && /no exhaust/.test(h.r.notes.join()), 'engine_start: runs on a humanoid with zero params');
  }
  { // rotor_spin
    const { state, r } = run([...heli(), { op: 'gesture', kind: 'rotor_spin' }]), D = r.duration, K = clipOf(state, 'rotor_spin').keys.rotor;
    const rate = (x) => { const i = K.findIndex(([tt]) => tt >= x); return (K[i + 1][1] - K[i - 1][1]) / (K[i + 1][0] - K[i - 1][0]); };
    t.ok(!r.warn && rate(0.8) < rate(1.6) && rate(1.6) < rate(2.6) && Math.abs(rate(2.6) / 360 - 4) < 0.15, `rotor_spin spinup: accelerates to 4 turns/s (${(rate(0.8) / 360).toFixed(2)}, ${(rate(1.6) / 360).toFixed(2)}, ${(rate(2.6) / 360).toFixed(2)})`);
    const disc = r.addedBones.find((b) => b.startsWith('blur'));
    t.ok((P(state, 'rotor_spin', 0.3, disc).s?.[0] ?? 1) < 0.01 && (P(state, 'rotor_spin', 2.6, disc).s?.[0] ?? 1) > 0.95, 'rotor_spin: the blur disc appears only when it is fast');
    const yaw = (x) => quatRotate(P(state, 'rotor_spin', x, 'body').q, [0, 0, 1])[0];
    t.ok(Math.abs(yaw(1.2)) > 0.02 && Math.abs(yaw(D)) < 0.01, `rotor_spin: the airframe leans against the torque while it spins up (${yaw(1.2).toFixed(3)}), then settles`);
    const run2 = run([...heli(), { op: 'gesture', kind: 'rotor_spin', mode: 'run' }]);
    t.ok(!run2.r.warn && clipOf(run2.state, 'rotor_spin').loop && closes(clipOf(run2.state, 'rotor_spin')), 'rotor_spin run: a seamless loop of whole turns');
    const wd = run([...heli(), { op: 'gesture', kind: 'rotor_spin', mode: 'winddown' }]);
    t.ok(!wd.r.warn && !clipOf(wd.state, 'rotor_spin').loop, 'rotor_spin winddown: one-shot');
    t.ok(!(await t.glbExact('gx_rotor_t', [...heli(), { op: 'gesture', kind: 'rotor_spin', mode: 'run' }])), 'rotor_spin: GLB plays the solve');
    const quad = [{ op: 'add_bone', name: 'frame', head: [0, 0.2, 0], tail: [0, 0.2, 0.2] }, ...[[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([x, z], i) => [{ op: 'add_bone', name: `prop_${i}`, parent: 'frame', head: [0.3 * x, 0.25, 0.3 * z], tail: [0.3 * x, 0.3, 0.3 * z] }, { op: 'set_joint', bone: `prop_${i}`, type: 'hinge', axis: 'y' }, { op: 'add_solid', name: `prop_${i}_b`, kind: 'box', center: [0.3 * x, 0.26, 0.3 * z], size: [0.24, 0.01, 0.03], bone: `prop_${i}` }])];
    const qd = run([...quad, { op: 'gesture', kind: 'rotor_spin', alternate: true }]);
    t.ok(!/leans/.test(qd.r.notes.join()) && /counter-rotating/.test(qd.r.notes.join()), 'rotor_spin: counter-rotating quad props cancel their torque');
    t.ok(/needs a rotor/.test(t.err(() => replay([...crate(), { op: 'gesture', kind: 'rotor_spin' }]))), 'rotor_spin: helpful error');
  }

  // ================================================================ visual review fixes (2026-11-24)
  const partsOn = (state, bones) => state.solids.filter((x) => bones.includes(x.bone));
  { // engine_idle: the puffs are soft see-through smoke (smooth, layered shells), not opaque faceted stones
    const { state, r } = run([...buggy({ antenna: false, wipers: false, beacon: false }), { op: 'gesture', kind: 'engine_idle' }]);
    const ps = partsOn(state, r.addedBones.filter((b) => b.startsWith('puff')));
    t.ok(ps.length >= 12 && ps.every((x) => x.opacity < 0.6 && x.csg.prim.segments >= 16), `engine_idle: every puff part is see-through (< 60%, no solid shadow) and smooth (${ps.length} parts)`);
    const big = Math.max(...ps.map((x) => x.csg.prim.radius));
    t.ok(big > 0.03, `engine_idle: the puffs are big enough to read next to the buggy (${(big * 100).toFixed(1)} cm outer shell, before it grows 2.6x)`);
  }
  { // blinker beacon: beams glow in the light's own colour (dark base, emissive at strength 1: no washed-out beige), fade
    // along their length, and tilt up so their lower edge never dips below the lamp into the roof
    const { state, r } = run([...buggy(), { op: 'gesture', kind: 'blinker', pattern: 'beacon' }]);
    const bm = state.solids.filter((x) => /^beam/.test(x.name) && x.csg.prim.kind === 'cone');
    const lum = (h) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255); };
    t.ok(bm.length >= 8 && bm.every((x) => x.emissive === '#ff8a1a' && x.glow <= 1 && lum(x.color) < 120 && x.opacity < 0.6), `blinker beacon: ${bm.length} beam parts glow orange in the light's own colour, see-through`);
    const fade = ['near', 'mid', 'far', 'end'].map((k) => bm.find((x) => x.name === `beam_${k}`).opacity);
    t.ok(fade.every((o, i) => !i || o < fade[i - 1]), `blinker beacon: the beam fades along its length (${fade.join(' > ')})`);
    const lamp = [-0.18, 1.07, -0.2], lowest = Math.min(...bm.flatMap((x) => [x.csg.prim.from[1] - x.csg.prim.radius, x.csg.prim.to[1] - x.csg.prim.tipRadius]));
    t.ok(lowest > 1.04, `blinker beacon: the beams' lower edge stays above the roof (${lowest.toFixed(3)} m; roof 1.00, lamp ${lamp[1]})`);
    const pn = run([...panel(), { op: 'gesture', kind: 'blinker', at: 'console.tail', pattern: 'double' }]);
    t.ok(['halo_flare', 'halo_star'].every((n) => pn.r.addedParts.includes(n)), 'blinker double: a flare and a four-point star make the strobe read from across a room');
  }
  { // clank_step: the dust is soft, and sits under the foot that struck (on this treadmill walk it rides back with it)
    const { state, r } = run([...tinRobot(), { op: 'gesture', kind: 'clank_step', into: 'walk' }]);
    const dust = r.addedBones.filter((b) => b.startsWith('clank_dust')), ps = partsOn(state, dust);
    t.ok(!r.warn && dust.length === 2 && ps.every((x) => x.opacity < 0.6 && x.csg.prim.segments >= 16), `clank_step: soft see-through dust, one puff per footfall ${JSON.stringify(r.warn)}`);
    const D = r.duration, sole = (W, f) => { const a = W.get(`foot.${f}`).p, b = W.get(`toes.${f}`).p; return [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]; };
    let near = 0, seen = 0;
    for (let i = 0; i < 44; i++) {
      const x = (D * i) / 44, W = t.pose(state, 'walk', x);
      for (const b of dust) {
        const w = W.get(b); if ((w.s?.[0] ?? 1) < 0.9) continue;
        seen++;
        const own = w.p[0] > 0 ? 'L' : 'R', other = own === 'L' ? 'R' : 'L', d = (f) => Math.hypot(sole(W, f)[0] - w.p[0], sole(W, f)[1] - w.p[2]);
        if (d(own) < 0.12 && d(own) < d(other)) near++;
      }
    }
    t.ok(seen > 8 && near / seen > 0.9, `clank_step: while it is up, the dust stays round the foot that struck (${near}/${seen} samples)`);
    t.ok(closes(clipOf(state, 'walk')), 'clank_step tin robot: loop closes');
  }
}
