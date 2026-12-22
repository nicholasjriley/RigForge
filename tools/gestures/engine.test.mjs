// The shared gesture engine (core/gestures/index.js, core/beats.js): the pieces the families asked for in review.
//   node tools/gestures/run.mjs engine
import { EASES } from '../../core/beats.js';
import { GESTURE_OPS, GESTURES } from '../../core/gestures/index.js';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, name) => state.clips.find((c) => c.name === name);
  const near = (a, b, e) => [a].flat().every((x, i) => Math.abs(x - [b].flat()[i]) < e);
  const H = rigs.humanoid(), W = rigs.humanoidWalk();

  // ---- eases: reach / soft leave from rest and overshoot a little
  {
    const d = (f, u) => (f(u + 1e-4) - f(u)) / 1e-4, peak = (f) => Math.max(...Array.from({ length: 101 }, (_, i) => f(i / 100)));
    for (const [k, lo, hi] of [['reach', 1.04, 1.1], ['soft', 1.005, 1.04]]) {
      const f = EASES[k];
      t.ok(Math.abs(f(0)) < 1e-9 && Math.abs(f(1) - 1) < 1e-9 && Math.abs(d(f, 0)) < 1e-3 && Math.abs(d(f, 1 - 1e-4)) < 0.02, `ease ${k}: 0 -> 1 with zero speed at both ends`);
      t.ok(peak(f) > lo && peak(f) < hi, `ease ${k}: overshoots ${((peak(f) - 1) * 100).toFixed(1)}%`);
    }
    t.ok(d(EASES.snap, 0) > 3, 'ease snap still leaves fast (the pop reach/soft avoid)');
  }

  // ---- periodic wiggles close a loop exactly; seeds vary them
  {
    const mk = (w) => clipOf(run([...H, { op: 'beat_clip', name: 'w', duration: 2, beats: [{ bone: 'head', at: [0, 2], wiggle: { rotate: [12, 6, 0], hz: 3.3, ...w } }] }]).state, 'w').quats.head;
    const a = mk({ periodic: true, noise: true }), b = mk({ periodic: true }), c = mk({ periodic: true, noise: true, seed: 7 });
    t.ok(near(a[0][1], a.at(-1)[1], 1e-6) && near(b[0][1], b.at(-1)[1], 1e-6), 'wiggle periodic: noise and sine both end where they start');
    t.ok(a.some((k, i) => !near(k[1], c[i][1], 1e-3)), 'wiggle seed: another seed, another shake');
    t.ok(Math.max(...a.map((k) => Math.abs(k[1][0]))) > 0.03, 'wiggle periodic: no fade by default (full strength at the seam)');
    t.ok(/periodic/.test(t.err(() => replay([...H, { op: 'beat_clip', name: 'w', duration: 1, beats: [{ bone: 'head', at: [0, 1], wiggle: { rotate: [1, 0, 0], periodic: 'yes' } }] }]))), 'wiggle periodic: must be true/false');
  }

  // ---- beat times: instants land on their bake frame; NaN is refused; ties keep the written order
  {
    const q = clipOf(run([...H, { op: 'beat_clip', name: 's', duration: 1, beats: [{ bone: 'head', at: 0.3334, rotate: [20, 0, 0] }] }]).state, 's').quats.head;
    const f10 = q.find((k) => Math.abs(k[0] - 0.3333) < 5e-5);
    t.ok(f10 && Math.abs(f10[1][0]) > 0.1, 'an instant 0.1 ms after a frame shows ON that frame');
    t.ok(/at must be/.test(t.err(() => replay([...H, { op: 'beat_clip', name: 'n', duration: 1, beats: [{ bone: 'head', at: NaN, rotate: [1, 0, 0] }] }]))), 'at: NaN is refused');
    const o = clipOf(run([...H, { op: 'add_bone', name: 'fx', head: [0, 2, 0], tail: [0, 2.05, 0] }, { op: 'beat_clip', name: 'o', duration: 1, beats: [
      { bone: 'fx', at: [0.3332, 0.6], move: [0, 0.5, 0] }, { bone: 'fx', at: 0.3331, move: [0, -0.5, 0] }] }]).state, 'o').moves.fx;
    t.ok(o.at(-1)[1][1] > 0.4, 'beats that snap to one frame keep the order they were written in (the earlier time first)');
  }

  // ---- the gesture op: whole loops for a one-shot into a walk, the real length in the reply
  {
    const w = run([...W, { op: 'gesture', kind: 'wave', into: 'walk' }]);
    t.ok(Math.abs(w.r.duration - 2.2) < 1e-6 && Math.abs(clipOf(w.state, 'walk').duration - 2.2) < 1e-6, `wave into a 1.1 s walk: 2 whole loops, reply duration ${w.r.duration}`);
    const d = run([...W, { op: 'gesture', kind: 'wave', into: 'walk', duration: 1.1 }]);
    t.ok(Math.abs(d.r.duration - 1.1) < 1e-6, 'an explicit duration wins');
  }

  // ---- param checks: an array is never an {at} point; common names cannot be redefined by a kind
  {
    const e = t.err(() => replay([{ op: 'add_bone', name: 'a', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: 'drip', from: [0, 1] }]));
    t.ok(/drip\.from: expected \[x,y,z\]/.test(e), `a two-number point is a param error (${e.slice(0, 60)})`);
    t.ok(!!GESTURE_OPS.gesture, 'the gesture op is registered');
  }

  // ---- ctx: ikTarget on a real add_ik chain (its tip is a resolved point), need names the param
  {
    const ops = [...H, { op: 'add_ik', name: 'arm.R', chain: ['upperArm.R', 'lowerArm.R'] }];
    const { state } = run(ops);
    const ik = state.bones.find((b) => b.ik);
    t.ok(ik && !(typeof ik.ik.tip === 'string'), 'add_ik stores its tip as a point (the case that crashed ctx.ikTarget)');
    const e = t.err(() => replay([...ops, { op: 'gesture', kind: 'wave' }]));
    t.ok(!/startsWith/.test(e), `gesture on an add_ik arm does not crash in ikTarget (${e.slice(0, 80) || 'ok'})`);
    const e2 = t.err(() => replay([...H, { op: 'gesture', kind: 'tip_hat', hat: 'hatt' }]));
    t.ok(/hat/.test(e2), `a missing bone names its param (${e2.slice(0, 90)})`);
  }

  // ---- contacts on an in-place (treadmill) walk: stance found even though the planted foot slides back
  {
    const { state } = run([...W, { op: 'gesture', kind: 'footprints', into: 'walk' }]);
    t.ok(state.bones.filter((b) => b.fx).length >= 2, 'footprints on the procedural treadmill walk: prints are made');
  }

  // ---- wrap seams: a real jump warns; a particle that respawns while vanished does not
  {
    const k = '__engine_seam';
    const one = (bts) => { GESTURES[k] = { family: 'engine', summary: 'test', params: {}, duration: 1, build: (ctx) => { ctx.fxBone('p', { at: [0, 1, 0] }); return ctx.beats(bts(ctx), { wrap: true }); } };
      try { return run([{ op: 'add_bone', name: 'b', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: k }]).r; } finally { delete GESTURES[k]; } };
    const drift = one(() => [{ bone: 'p', at: [0, 3], by: [0, 1, 0], ease: 'linear' }]); // drifts up for three loops, never comes back
    t.ok(drift.warn?.some((w) => /^seam: .*p \(moves/.test(w)), `wrap: a bone that never comes back warns about the seam ${JSON.stringify(drift.warn)}`);
    const hid = one((ctx) => ctx.cycleStarts(1).flatMap((t0, i) => [{ bone: 'p', at: t0, scale: 0 }, { bone: 'p', at: t0 + 0.01, move: [0, 0, 0] }, { bone: 'p', at: t0 + 0.02, scale: 1 },
      { bone: 'p', at: [t0 + 0.02, t0 + 0.9], move: [0, i % 2 ? 0.4 : 0.6, 0] }, { bone: 'p', at: [t0 + 0.9, t0 + 0.95], scale: 0 }]));
    t.ok(!hid.warn, `wrap: a particle hidden at the seam is not a seam ${JSON.stringify(hid.warn)}`);
    const drip = run([...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tap.tail' }]);
    t.ok(!drip.r.warn, `drip: wrapped, no seam warning ${JSON.stringify(drip.r.warn)}`);
  }

  // ---- effect bones never take skin by being near (heat weights), even right on the surface
  {
    const { heatWeights } = await import('../../core/weights.js');
    // a 0.2 m cube around a body bone, an fx bone touching its +x face
    const P = [], I = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3];
    for (const z of [-0.1, 0.1]) for (const [x, y] of [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]]) P.push(x, y + 0.5, z);
    const pos = new Float32Array(P), nrm = new Float32Array(P.map((v, i) => (i % 3 === 1 ? v - 0.5 : v) * 5));
    const bones = [{ name: 'body', head: [0, 0.4, 0], tail: [0, 0.6, 0] }, { name: 'drop', head: [0.1, 0.5, 0], tail: [0.12, 0.5, 0], fx: true }];
    const { W } = heatWeights({ positions: pos, normals: nrm, indices: new Uint32Array(I), bones, hints: null });
    let onFx = 0; for (let v = 0; v < 8; v++) onFx = Math.max(onFx, W[v * 2 + 1] ?? W[1]?.[v] ?? 0);
    t.ok(onFx < 1e-6, `heat weights: an fx bone on the surface takes no skin (max ${onFx})`);
  }

  // ---- instant changes are steps: no slide from the previous frame, in the solve or the GLB; flat scale = gone
  {
    const ops = [{ op: 'add_bone', name: 'b', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'p', head: [0, 1, 0], tail: [0, 1.05, 0] },
      { op: 'add_solid', name: 'ps', kind: 'sphere', center: [0, 1.02, 0], radius: 0.02, bone: 'p' },
      { op: 'beat_clip', name: 'tp', duration: 1, loop: false, beats: [{ bone: 'p', at: 0.5, move: [1, 0, 0], step: true }, { bone: 'p', at: 0.7, scale: [1.5, 0, 1.5] }] }];
    const { state } = run(ops), c = clipOf(state, 'tp');
    t.ok(Array.isArray(c.steps) && c.steps.some((x) => Math.abs(x - 0.4998) < 1e-3), `an instant beat leaves a step time in the clip (${JSON.stringify(c.steps)})`);
    const px = (time) => t.pose(state, 'tp', time).get('p').p[0];
    t.ok(px(0.49) < 1e-3 && px(0.5) > 0.999, `the solve holds until the jump (x ${px(0.49).toFixed(3)} at 0.49 s, ${px(0.5).toFixed(3)} at 0.5 s)`);
    t.ok(c.scales.p.filter(([x]) => x >= 0.7).every(([, v]) => v.every((s) => s === 0)), 'a scale flattened to 0 on one axis is gone on all three');
    const { Forge, glbCheck } = t;
    const g = (await glbCheck(new Forge('gx_engine_step', { ops })))[0];
    t.ok(g.maxPosErr < 1e-4 && g.betweenKeysPosErr < 1e-3, `GLB: the jump is a step (keys ${g.maxPosErr.toExponential(1)} m, between keys ${g.betweenKeysPosErr.toExponential(1)} m)`);
  }

  // ---- GLB playback: a plain held turn reads 0 degrees of error now (the old acos readout said 0.1-0.2)
  {
    const { Forge, glbCheck } = t;
    const fg = new Forge('gx_engine_rot', { ops: [...H, { op: 'beat_clip', name: 'r', duration: 1, loop: false, beats: [{ bone: 'head', rotate: [16, 0, 0], at: [0, 0.5] }] }] });
    const g = (await glbCheck(fg))[0];
    t.ok(g.maxPosErr < 1e-5 && g.maxRotDeg < 0.01, `glbcheck: a held turn reads ${g.maxRotDeg.toFixed(4)} deg / ${g.maxPosErr.toExponential(1)} m`);
  }
}
