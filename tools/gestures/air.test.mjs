// air family tests (node tools/gestures/run.mjs air)
import { resolvePoint } from '../../core/ops.js';
import { DEMOS, cottage, campfire, steamPipe, grinder, anvil, tractor, smoker, wizard, teslaCoils, flagpole, tree, stinkySock, attic, candle, rocket, jetpacker, torchWalker, capeWalker } from './demos/air.mjs';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, name) => state.clips.find((c) => c.name === name);
  const near = (a, b, tol) => (Array.isArray(a) ? a.every((x, i) => Math.abs(x - b[i]) < tol) : Math.abs(a - b) < tol);
  // a looping clip ends where it starts, on every channel (q and -q are the same turn)
  const closes = (c) => ['keys', 'quats', 'moves', 'scales'].every((f) => Object.values(c[f] || {}).every((l) => near(l[0][1], l.at(-1)[1], 2e-3) || (f === 'quats' && near(l[0][1], l.at(-1)[1].map((x) => -x), 2e-3))));
  // GLB plays the solve: positions to 0.1 mm; rotations within 0.25 deg (glbcheck's acos metric reads ~0.1-0.17 deg
  // on a perfect match of a 6-decimal quaternion; see engine requests in docs/gestures/air.md and fluids.md)
  const glbOk = async (name, ops) => { const r = await t.glbCheck(new t.Forge(name, { ops })); return r.every((g) => g.maxPosErr < 1e-4 && g.maxRotDeg < 0.25) ? '' : JSON.stringify(r.map((g) => [g.clip, g.maxPosErr, g.maxRotDeg, g.worst])); };
  const sample = (state, clip, D, f, n = 60) => { for (let i = 0; i <= n; i++) f(t.pose(state, clip, (D * i) / n), (D * i) / n); };
  const vis = (w) => !w.s || w.s[1] > 0.1;
  const clean = (r, what) => t.ok(!r.warn, `${what}: no warnings ${JSON.stringify(r.warn)}`);
  const bonesOf = (r, re) => (r.addedBones || []).filter((b) => re.test(b));
  // rotate v by unit quaternion q
  const rot = (q, v) => { const [x, y, z, w] = q, c1 = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]].map((a) => 2 * a); return [v[0] + w * c1[0] + y * c1[2] - z * c1[1], v[1] + w * c1[1] + z * c1[0] - x * c1[2], v[2] + w * c1[2] + x * c1[1] - y * c1[0]]; };
  // visible effect leaves that JUMP (more than cut m between samples dt apart while bigger than 0.08): respawn ghosts
  const jumps = (state, r, perSec = 240, cut = 0.05) => {
    const leaves = (r.addedBones || []).filter((b) => (state.solids || []).some((s) => s.bone === b)), N = Math.round(r.duration * perSec);
    let prev = null, n = 0, ex = '';
    for (let i = 0; i <= N; i++) { const W = t.pose(state, r.clip, (r.duration * i) / N); if (prev) for (const b of leaves) { const a = W.get(b), p = prev.get(b), sa = a.s ? Math.max(...a.s) : 1, sp = p.s ? Math.max(...p.s) : 1; if (Math.min(sa, sp) >= 0.08 && Math.hypot(a.p[0] - p.p[0], a.p[1] - p.p[1], a.p[2] - p.p[2]) > cut) { n++; ex ||= `${b}@${((r.duration * i) / N).toFixed(3)}`; } } prev = W; }
    return { n, ex };
  };
  // the flesh ellipsoids of a template body, carried into pose W: is point P inside one?
  const inBody = (state, W, P) => state.shapes.filter((s) => s.kind === 'ellipsoid').some((s) => { const b = state.bones.find((x) => x.name === s.bone), w = W.get(b.name), c0 = resolvePoint(new Map(state.bones.map((x) => [x.name, x])), s.center), C = w.p.map((v, k) => v + rot(w.q, c0.map((u, j) => u - b.head[j]))[k]); return Math.hypot(...P.map((v, k) => (v - C[k]) / s.radii[k])) < 1; });

  // ---------------------------------------------------------------- every demo: runs clean, loops close, effect bones never skinned
  for (const [k, f] of Object.entries(DEMOS)) {
    const { state, r } = run(f());
    clean(r, `demo ${k}`);
    const c = clipOf(state, r.clip);
    if (c.loop !== false) t.ok(closes(c), `demo ${k}: loop closes`);
    t.ok((r.addedBones || []).every((b) => state.bones.find((x) => x.name === b).control), `demo ${k}: effect bones are marked control (never skinned)`);
  }

  // ---------------------------------------------------------------- smoke
  {
    const { state, r } = run([...cottage(), { op: 'gesture', kind: 'smoke' }]);
    const D = r.duration, top = 2.05;
    let hi = -Infinity, big = 0, xHi = 0, nHi = 0, xLo = 0, nLo = 0;
    sample(state, 'smoke', D, (W) => { for (const b of bonesOf(r, /_pale$/)) { const w = W.get(b); if (!vis(w)) continue; hi = Math.max(hi, w.p[1]); big = Math.max(big, w.s?.[0] ?? 1); if (w.p[1] > top + 0.6) { xHi += w.p[0]; nHi++; } else if (w.p[1] < top + 0.25) { xLo += w.p[0]; nLo++; } } });
    t.ok(hi > top + 0.7, `smoke: puffs rise well above the chimney (${hi.toFixed(2)})`);
    t.ok(big > 2, `smoke: puffs swell (${big.toFixed(2)}x)`);
    t.ok(nHi && nLo && xHi / nHi > xLo / nLo + 0.1, `smoke: the plume bends downwind (x ${(xLo / nLo).toFixed(2)} low -> ${(xHi / nHi).toFixed(2)} high)`);
    t.ok(/needs from/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'smoke' }]))), 'smoke: helpful error without a chimney');
    t.ok(/did you mean 'chimney'/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'smoke', from: 'chimny.tail' }]))), 'smoke: did-you-mean on a bone typo');
    t.ok(!(await glbOk('smoke_t', [...cottage(), { op: 'gesture', kind: 'smoke' }])), 'smoke: GLB plays the solve');
  }
  { // smoke from a pipe on an idling smoker trails from where the bowl is
    const { state, r } = run([...smoker(), { op: 'gesture', kind: 'smoke', from: { at: 'pipe.tail', offset: [0, 0.05, 0] }, into: 'idle' }]);
    clean(r, 'smoke into idle');
    t.ok(closes(clipOf(state, 'idle')), 'smoke into idle: loop closes');
  }

  // ---------------------------------------------------------------- flame
  {
    const { state, r } = run([...campfire(), { op: 'gesture', kind: 'flame' }]);
    const D = r.duration;
    let lo = Infinity, hi = -Infinity, tipHi = -Infinity;
    sample(state, 'flame', D, (W) => { const s = W.get('flame_body1').s?.[1] ?? 1; lo = Math.min(lo, s); hi = Math.max(hi, s); tipHi = Math.max(tipHi, W.get('flame_body3').p[1]); }, 90);
    t.ok(hi - lo > 0.2, `flame: the body flickers (scale y ${lo.toFixed(2)}..${hi.toFixed(2)})`);
    t.ok(bonesOf(r, /^flame_tongue/).length === 4 && bonesOf(r, /^flame_lick\d+$/).length >= 1, 'flame: side tongues and breakaway licks');
    t.ok(!(await glbOk('flame_t', [...campfire(), { op: 'gesture', kind: 'flame' }])), 'flame: GLB plays the solve');
    const c = run([...candle(), { op: 'gesture', kind: 'flame', style: 'calm' }]);
    t.ok(!bonesOf(c.r, /tongue|lick/).length && c.r.addedBones.length <= 8, 'flame calm: one steady flame, no tongues or licks');
    t.ok(/needs at/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'flame' }]))), 'flame: helpful error without a fire bone');
  }
  { // a torch carried on a walk: the flame follows its tip, stays UPRIGHT (leaning back a little as it swings), torch-sized
    const { state, r } = run([...torchWalker(), { op: 'gesture', kind: 'flame', into: 'walk' }]);
    clean(r, 'flame on a walking torch');
    const tb = state.bones.find((x) => x.name === 'torch'), L = Math.hypot(...tb.tail.map((v, i) => v - tb.head[i])), n = Math.round(r.duration * 30);
    let off = 0, tilt = 0, tiltMin = 90;
    for (let i = 0; i <= n; i++) { // on the baked frames
      const W = t.pose(state, 'walk', (r.duration * i) / n), tw = W.get('torch'), f = W.get('flame'), q = tw.q;
      const tip = [0, 1, 2].map((k) => tw.p[k] + rot(q, tb.tail.map((v, j) => v - tb.head[j]))[k]);
      off = Math.max(off, Math.hypot(...f.p.map((v, k) => v - tip[k])));
      const up = rot(f.q, [0, 1, 0]), a = (Math.acos(Math.min(1, up[1])) * 180) / Math.PI; tilt = Math.max(tilt, a); tiltMin = Math.min(tiltMin, a);
    }
    void L;
    t.ok(off < 2e-3, `flame: follows the carried torch tip (off by ${off.toExponential(1)} m on the frames)`);
    t.ok(tilt < 15 && tilt > 2, `flame: stays upright on a swinging torch, trailing a little (root tilt ${tiltMin.toFixed(1)}..${tilt.toFixed(1)} deg; it rode the torch to 48 before)`);
    const body = state.solids.find((s) => s.bone === 'flame_body1'), R = Math.max(...(body.profile || body.csg?.profile || [[0]]).map((q) => q[0]));
    t.ok(R < 0.07, `flame: a torch-sized flame on a thin stick (radius ${R.toFixed(3)} m, not a 0.1 m fireball)`);
  }

  // ---------------------------------------------------------------- embers
  {
    const { state, r } = run([...campfire(), { op: 'gesture', kind: 'embers' }]);
    let hi = -Infinity;
    sample(state, 'embers', r.duration, (W) => { for (const b of bonesOf(r, /^ember_\d+$/)) { const w = W.get(b); if (vis(w)) hi = Math.max(hi, w.p[1]); } });
    t.ok(hi > 0.5, `embers: float well up (${hi.toFixed(2)} m)`);
  }

  // ---------------------------------------------------------------- steam
  {
    const ops = [...steamPipe(), { op: 'gesture', kind: 'steam' }];
    const { state, r } = run(ops);
    const D = r.duration, N = 120, near0 = [];
    let far = 0;
    sample(state, 'steam', D, (W) => {
      let n = 0;
      for (const b of bonesOf(r, /^steam_\d+$/)) { const w = W.get(b); if (!vis(w)) continue; far = Math.max(far, w.p[0] - 0.12); if (Math.hypot(w.p[0] - 0.12, w.p[1] - 0.82) < 0.12) n++; }
      near0.push(n);
    }, N);
    t.ok(far > 0.25, `steam: the jet carries out along the vent (${far.toFixed(2)} m)`);
    t.ok(near0.some((n) => n === 0) && near0.some((n) => n >= 2), `steam hiss: bursts with gaps at the nozzle (${Math.min(...near0)}..${Math.max(...near0)} puffs)`);
    const st = run([...steamPipe(), { op: 'gesture', kind: 'steam', mode: 'steady' }]);
    const gaps = [];
    sample(st.state, 'steam', st.r.duration, (W) => { let n = 0; for (const b of bonesOf(st.r, /^steam_\d+$/)) { const w = W.get(b); if (vis(w) && Math.hypot(w.p[0] - 0.12, w.p[1] - 0.82) < 0.2) n++; } gaps.push(n); }, N);
    t.ok(gaps.every((n) => n > 0), 'steam steady: never stops');
    t.ok(!(await glbOk('steam_t', ops)), 'steam: GLB plays the solve');
    // review fix: a continuous hiss cone on the nozzle (on in a blast, off in the pause), and the vent never goes dead
    // between blasts: lazy wisps rise from it, so a drifting cloud stays joined to the pipe
    let jon = 0, joff = 0, dead = 0, high = 0;
    sample(state, 'steam', D, (W) => {
      const j = W.get('steam_jet').s?.[1] ?? 1;
      if (j > 0.8) jon++; else if (j < 0.01) joff++;
      let near = 0;
      for (const b of bonesOf(r, /^steam_\d+$/)) { const w = W.get(b); if (vis(w) && Math.hypot(w.p[0] - 0.12, w.p[1] - 0.82) < 0.22) near++; if (vis(w) && j < 0.01 && Math.abs(w.p[0] - 0.12) < 0.25) high = Math.max(high, w.p[1] - 0.82); }
      if (!near && j < 0.01) dead++;
    }, N);
    t.ok(jon > N * 0.2 && joff > N * 0.1, `steam: the hiss cone snaps on in a blast and off in the pause (${jon} on, ${joff} off of ${N + 1})`);
    t.ok(dead === 0, `steam: the vent is never dead between blasts (${dead} empty samples)`);
    t.ok(high > 0.2, `steam: pause wisps rise in a trail above the vent (${high.toFixed(2)} m)`);
    t.ok(state.solids.some((x) => /^steam_\d+_haze$/.test(x.bone)), 'steam: puffs have a soft haze fringe (not the look of the smoke kinds)');
  }

  // ---------------------------------------------------------------- sparks
  {
    const ops = [...grinder(), { op: 'gesture', kind: 'sparks', from: { at: 'grinder.head', offset: [0, -0.04, 0.09] }, dir: [0, -0.35, 1] }];
    const { state, r } = run(ops);
    let low = Infinity, bounced = 0;
    for (const b of bonesOf(r, /^spark_\d+$/).slice(0, 8)) {
      let prevY = null, wasLow = false;
      sample(state, 'sparks', r.duration, (W) => { const w = W.get(b); if (!vis(w)) { prevY = null; wasLow = false; return; } low = Math.min(low, w.p[1]); if (w.p[1] < 0.03) wasLow = true; if (wasLow && prevY != null && w.p[1] > prevY + 0.002) bounced++; prevY = w.p[1]; }, 240);
    }
    t.ok(low < 0.03, `sparks: reach the floor (${low.toFixed(3)})`);
    t.ok(bounced > 0, 'sparks: bounce up off the floor');
    t.ok(!(await glbOk('sparks_t', ops)), 'sparks: GLB plays the solve');
    const a = run([...anvil(), { op: 'gesture', kind: 'sparks', from: 'anvil.tail', mode: 'burst' }]);
    let first = Infinity, last = -Infinity;
    sample(a.state, 'sparks', a.r.duration, (W, tt) => { for (const b of bonesOf(a.r, /^spark_\d+$/)) { const w = W.get(b); if (vis(w) && Math.hypot(w.p[0], w.p[1] - 0.76, w.p[2]) < 0.05) { first = Math.min(first, tt); last = Math.max(last, tt); } } }, 200);
    t.ok(last - first < 0.2, `sparks burst: all leave the anvil together (${first.toFixed(2)}..${last.toFixed(2)} s)`);
    t.ok(/needs from/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'sparks' }]))), 'sparks: helpful error without a grinder / anvil');
  }

  // ---------------------------------------------------------------- exhaust
  {
    const { state, r } = run([...tractor(), { op: 'gesture', kind: 'exhaust', backfire: 3 }]);
    let kick = 0, flash = 0;
    sample(state, 'exhaust', r.duration, (W) => { const q = W.get('exhaust').q; kick = Math.max(kick, (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI); const f = W.get('exhaust_flash'); if (f.s && f.s[1] > 0.5) flash++; }, 270);
    t.ok(kick > 0.5, `exhaust: the pipe kicks on each chuff (${kick.toFixed(1)} deg)`);
    t.ok(flash > 0, 'exhaust: backfire flashes');
    t.ok(/needs from/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'exhaust' }]))), 'exhaust: helpful error without a pipe');
  }
  { // on a walk the puffs are fitted to whole chuffs per loop
    const ops = [...rigs.humanoidWalk(), { op: 'add_bone', name: 'exhaust', parent: 'chest', head: [0, 1.3, -0.15], tail: [0, 1.5, -0.2] }, { op: 'gesture', kind: 'exhaust', into: 'walk', period: 0.3 }];
    const { state, r } = run(ops);
    clean(r, 'exhaust into walk');
    t.ok(closes(clipOf(state, 'walk')), 'exhaust into walk: loop closes');
  }

  // ---------------------------------------------------------------- smoke_ring
  {
    const { state, r } = run([...smoker(), { op: 'gesture', kind: 'smoke_ring', from: 'mouth' }]);
    let fwd = 0, wide = 0;
    sample(state, 'smoke_ring', r.duration, (W) => { for (const b of bonesOf(r, /^smoke_ring_\d+$/)) { const w = W.get(b); if (vis(w)) { fwd = Math.max(fwd, w.p[2] - 0.1); wide = Math.max(wide, w.s?.[0] ?? 1); } } });
    t.ok(fwd > 0.3, `smoke_ring: rings glide forward out of the mouth (${fwd.toFixed(2)} m)`);
    t.ok(wide > 1.8, `smoke_ring: rings widen (${wide.toFixed(2)}x)`);
    // review fix: a ring never threads round the pipe held in the mouth (the default path tilts clear of it)
    t.ok((r.notes || []).some((n) => /tilted the rings/.test(n)), 'smoke_ring: says it tilted the rings clear of the pipe');
    const bind = (n) => state.bones.find((x) => x.name === n), pb = bind('pipe');
    const pipePts = [[0.03, 1.63, 0.1], [0.04, 1.615, 0.175], [0.05, 1.6, 0.25], [0.05, 1.62, 0.25], [0.05, 1.65, 0.25]];
    const prim = (x) => x.csg?.prim || x;
    const ringR = (b) => { const sp = state.solids.map(prim).find((x, i) => state.solids[i].bone === b && x.kind === 'revolve'); const xs = sp.profile.map((q) => q[0]); return (Math.max(...xs) + Math.min(...xs)) / 2; };
    let thread = 0, ex = '';
    sample(state, 'smoke_ring', r.duration, (W, tt) => {
      const wp = W.get('pipe'), pts = pipePts.map((P) => wp.p.map((v, k) => v + rot(wp.q, P.map((u, j) => u - pb.head[j]))[k]));
      for (const b of bonesOf(r, /^smoke_ring_\d+$/)) {
        const w = W.get(b); if (!vis(w)) continue;
        const ax = rot(w.q, [0, 1, 0]), R = ringR(b) * (w.s?.[0] ?? 1);
        for (const Q of pts) { const v = Q.map((x, k) => x - w.p[k]), a = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2], rho = Math.hypot(v[0] - a * ax[0], v[1] - a * ax[1], v[2] - a * ax[2]); if (Math.abs(a) < R * 0.4 && rho < R * 1.2) { thread++; ex ||= `${b}@${tt.toFixed(2)}`; } }
      }
    }, 120);
    t.ok(thread === 0, `smoke_ring: no ring threads round the pipe (${thread} ${ex})`);
    const dr = run([...smoker(), { op: 'gesture', kind: 'smoke_ring', from: 'mouth', dir: [0, 0, 1] }]);
    t.ok(!(dr.r.notes || []).some((n) => /tilted/.test(n)), 'smoke_ring: an explicit dir is kept as given');
    t.ok(state.solids.filter((x) => x.bone === 'smoke_ring_1').length > 6, 'smoke_ring: a ring is soft lumps round a faint core, not one hard torus');
  }

  // ---------------------------------------------------------------- campfire
  {
    const ops = [...campfire(), { op: 'gesture', kind: 'campfire' }];
    const { r } = run(ops);
    t.ok(bonesOf(r, /^flame_body/).length === 3 && bonesOf(r, /^campfire_ember_\d+$/).length > 3 && bonesOf(r, /^campfire_smoke_\d+_pale$/).length > 2, 'campfire: flame + embers + smoke in one clip');
    const n = run([...campfire(), { op: 'gesture', kind: 'campfire', smoke: false, embers: false }]);
    t.ok(!bonesOf(n.r, /smoke|ember/).length, 'campfire: smoke and embers can be turned off');
  }

  // ---------------------------------------------------------------- sparkle
  {
    const { state, r } = run([...wizard({ idle: false }), { op: 'gesture', kind: 'sparkle' }]);
    const hub = 'sparkle', D = r.duration;
    let dmin = Infinity, dmax = 0, moved = 0, smin = Infinity, smax = 0, fall = 0;
    const g0 = t.pose(state, 'sparkle', 0).get('sparkle_glint').p;
    sample(state, 'sparkle', D, (W) => {
      const h = W.get(hub).p;
      for (const b of bonesOf(r, /^sparkle_glint/)) { const p = W.get(b).p, d = Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]); dmin = Math.min(dmin, d); dmax = Math.max(dmax, d); }
      const g = W.get('sparkle_glint'); moved = Math.max(moved, Math.hypot(g.p[0] - g0[0], g.p[1] - g0[1], g.p[2] - g0[2])); smin = Math.min(smin, g.s?.[0] ?? 1); smax = Math.max(smax, g.s?.[0] ?? 1);
      for (const b of bonesOf(r, /^sparkle_dust_\d+$/)) { const w = W.get(b); if (vis(w)) fall = Math.max(fall, h[1] - w.p[1]); }
    }, 90);
    t.ok(dmin > 0.06 && dmax < 0.15, `sparkle: glints stay on their orbits (${dmin.toFixed(3)}..${dmax.toFixed(3)} m from the tip)`);
    t.ok(moved > 0.08, 'sparkle: glints travel round the tip');
    t.ok(smax > 1.2 && smin < 0.5, `sparkle: glints twinkle (scale ${smin.toFixed(2)}..${smax.toFixed(2)})`);
    // review fixes: big enough to read at full-body framing; no glint passes through the wand's stick
    const spike = Math.max(...state.solids.filter((x) => x.bone === 'sparkle_glint' && (x.csg?.prim || x).kind === 'cone').map((x) => x.csg?.prim || x).map((x) => Math.hypot(...x.to.map((v, i) => v - x.from[i]))));
    t.ok(spike > 0.03, `sparkle: star spikes read at full-body scale (${(spike * 100).toFixed(1)} cm)`);
    const A = state.bones.find((x) => x.name === 'hand.R').tail, B = [-0.86, 1.22, 0.12];
    const segD = (P) => { const ab = B.map((v, i) => v - A[i]), L2 = ab.reduce((q, v) => q + v * v, 0), u = Math.max(0, Math.min(1, ab.reduce((q, v, i) => q + v * (P[i] - A[i]), 0) / L2)); return Math.hypot(...P.map((v, i) => v - A[i] - ab[i] * u)); };
    let shaft = Infinity;
    sample(state, 'sparkle', D, (W) => { for (const b of bonesOf(r, /^sparkle_glint/)) shaft = Math.min(shaft, segD(W.get(b).p)); }, 90);
    t.ok(shaft > 0.05, `sparkle: no glint passes through the wand stick (closest ${(shaft * 100).toFixed(1)} cm)`);
    t.ok(fall > 0.1, `sparkle: fairy dust drifts down (${fall.toFixed(2)} m)`);
    t.ok(/needs at/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'sparkle' }]))), 'sparkle: helpful error without a wand');
  }

  // ---------------------------------------------------------------- confetti
  {
    const ops = [...rigs.humanoid(), { op: 'gesture', kind: 'confetti' }];
    const { state, r } = run(ops);
    const c = clipOf(state, 'confetti');
    t.ok(c.loop === false, 'confetti: one-shot by default');
    const W = t.pose(state, 'confetti', r.duration), W1 = t.pose(state, 'confetti', 0.6);
    const bits = bonesOf(r, /^confetti_\d+$/);
    t.ok(bits.every((b) => W.get(b).p[1] < 0.02), `confetti: every bit lands on the floor (highest ${Math.max(...bits.map((b) => W.get(b).p[1])).toFixed(3)})`);
    t.ok(bits.every((b) => { const q = W.get(b).q, up = 2 * (q[0] * q[0] + q[2] * q[2]); return up < 0.05; }), 'confetti: bits lie flat when they land');
    t.ok(Math.max(...bits.map((b) => W1.get(b).p[1])) > 2.3, 'confetti: the burst goes up above the head first');
    t.ok(!(await glbOk('confetti_t', ops)), 'confetti: GLB plays the solve (one-shot)');
  }

  // ---------------------------------------------------------------- electric_arc
  {
    const ops = [...teslaCoils(), { op: 'gesture', kind: 'electric_arc' }];
    const { state, r } = run(ops);
    const segs = bonesOf(r, /^arc_seg/), D = r.duration;
    const A = [-0.39, 0.84, 0], B = [0.39, 0.84, 0];
    let gap = 0, first0 = 0, lastB = 0;
    const mid = [];
    sample(state, 'electric_arc', D, (W) => {
      const tipOf = (b) => { const w = W.get(b), bb = state.bones.find((x) => x.name === b), L = bb.tail[1] - bb.head[1], s = w.s?.[1] ?? 1, [x, y, z, ww] = w.q; return [w.p[0] + 2 * (x * y - ww * z) * L * s, w.p[1] + (1 - 2 * (x * x + z * z)) * L * s, w.p[2] + 2 * (y * z + ww * x) * L * s]; };
      first0 = Math.max(first0, Math.hypot(...W.get(segs[0]).p.map((v, i) => v - A[i])));
      lastB = Math.max(lastB, Math.hypot(...tipOf(segs.at(-1)).map((v, i) => v - B[i])));
      for (let i = 0; i + 1 < segs.length; i++) gap = Math.max(gap, Math.hypot(...tipOf(segs[i]).map((v, k) => v - W.get(segs[i + 1]).p[k])));
      mid.push(W.get(segs[segs.length / 2]).p[1]);
    }, Math.round(D * 30)); // on the baked frames: between frames a jitter pattern morphs into the next
    t.ok(first0 < 1e-3 && lastB < 2e-3, `electric_arc: the chain runs from one electrode to the other (${first0.toExponential(1)}, ${lastB.toExponential(1)} m)`);
    t.ok(gap < 2e-3, `electric_arc: the segments join up (gap ${gap.toExponential(1)} m)`);
    t.ok(Math.max(...mid) - Math.min(...mid) > 0.03, 'electric_arc: the arc re-jitters');
    t.ok(!(await glbOk('arc_t', ops)), 'electric_arc: GLB plays the solve');
    t.ok(/needs from/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'electric_arc' }]))), 'electric_arc: helpful error without electrodes or hands');
    const g = run([...teslaCoils().slice(0, 7), { op: 'gesture', kind: 'electric_arc' }]);
    t.ok(!g.r.warn && bonesOf(g.r, /^arc_seg/).length > 0, 'electric_arc: one electrode strikes down to the floor');
  }

  // ---------------------------------------------------------------- dust_motes / fireflies
  {
    const { state, r } = run([{ op: 'gesture', kind: 'dust_motes' }]);
    clean(r, 'dust_motes on an empty doc');
    let far = 0, smin = Infinity, smax = 0;
    sample(state, 'dust_motes', r.duration, (W) => { for (const b of bonesOf(r, /^dust_mote/)) { const w = W.get(b); far = Math.max(far, Math.hypot(w.p[0], w.p[1] - 0.5, w.p[2])); smin = Math.min(smin, w.s?.[0] ?? 1); smax = Math.max(smax, w.s?.[0] ?? 1); } }, 40);
    t.ok(far < 0.45 * 1.5, `dust_motes: stay in the air round the middle (${far.toFixed(2)} m)`);
    t.ok(smax - smin > 0.8, 'dust_motes: they twinkle');
    const f = run([...tree({ color: '#2f6b3a' }), { op: 'gesture', kind: 'fireflies' }]);
    let lo = Infinity, hi = 0;
    sample(f.state, 'fireflies', f.r.duration, (W) => { const s = W.get('firefly_1_glow').s?.[0] ?? 1; lo = Math.min(lo, s); hi = Math.max(hi, s); }, 120);
    t.ok(hi > 0.9 && hi < 1.15 && lo < 0.5, `fireflies: blink on and off (${lo.toFixed(2)}..${hi.toFixed(2)})`);
    // review fixes: about half the swarm is lit at a time, and no bug flies into the trunk or canopy (the demo's wander
    // ball round [0,1,0] r 1 crosses both)
    const d = run(DEMOS.fireflies());
    clean(d.r, 'fireflies demo');
    t.ok(closes(clipOf(d.state, 'fireflies')), 'fireflies: loop closes (wrapped blinks)');
    const segd = (P, a, b, rad) => { const ab = b.map((x, i) => x - a[i]), L2 = ab.reduce((q, x) => q + x * x, 0), u = L2 > 0 ? Math.max(0, Math.min(1, ab.reduce((q, x, i) => q + x * (P[i] - a[i]), 0) / L2)) : 0; return Math.hypot(...P.map((x, i) => x - a[i] - ab[i] * u)) - rad; };
    let litSum = 0, n = 0, inside = Infinity;
    sample(d.state, 'fireflies', d.r.duration, (W) => {
      for (const b of bonesOf(d.r, /^firefly_\d+_glow$/)) { if ((W.get(b).s?.[0] ?? 1) > 0.8) litSum++; n++; }
      for (const b of bonesOf(d.r, /^firefly_\d+_c$/)) { const P = W.get(b).p; inside = Math.min(inside, segd(P, [0, 0, 0], [0, 1.55, 0], 0.12), segd(P, [0, 2, 0], [0, 2, 0], 0.6), segd(P, [0.38, 1.82, 0.12], [0.38, 1.82, 0.12], 0.4), segd(P, [-0.36, 1.85, -0.1], [-0.36, 1.85, -0.1], 0.42)); }
    }, 90);
    t.ok(litSum / n > 0.33, `fireflies: a good share of the swarm glows at once (${((100 * litSum) / n).toFixed(0)}% lit)`);
    t.ok(inside > 0.03, `fireflies: no bug enters the trunk or canopy (closest ${(inside * 100).toFixed(1)} cm)`);
  }

  // ---------------------------------------------------------------- flag
  {
    const ops = [...flagpole(), { op: 'gesture', kind: 'flag' }];
    const { state, r } = run(ops);
    t.ok(state.bones.some((b) => b.name === 'flag_6') && (state.shapes || []).some((s) => s.group === 'flag'), 'flag: builds a cloth flag on the pole');
    const yaw = (q) => Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[2] * q[2])) * 180 / Math.PI;
    let lo = Infinity, hi = -Infinity, lag = 0;
    sample(state, 'flag', r.duration, (W) => { const y = yaw(W.get('flag_6').q); lo = Math.min(lo, y); hi = Math.max(hi, y); }, 60);
    t.ok(hi - lo > 25, `flag: the tip flutters (${(hi - lo).toFixed(0)} deg)`);
    // a travelling wave: the root and tip peak at different times
    let tRoot = 0, tTip = 0, mRoot = -Infinity, mTip = -Infinity;
    sample(state, 'flag', r.duration, (W, tt) => { const a = yaw(W.get('flag_2').q), b = yaw(W.get('flag_6').q); if (a > mRoot) { mRoot = a; tRoot = tt; } if (b > mTip) { mTip = b; tTip = tt; } }, 120);
    lag = Math.abs(tTip - tRoot);
    t.ok(lag > 0.02, `flag: the wave travels from the pole to the tip (peaks ${tRoot.toFixed(2)} vs ${tTip.toFixed(2)} s)`);
    t.ok(!(await glbOk('flag_t', ops)), 'flag: GLB plays the solve');
    const ch = run([...flagpole(), { op: 'add_chain', name: 'banner', parent: 'flagpole', from: [0, 2, 0], to: [0.8, 2, 0], count: 4 }, { op: 'gesture', kind: 'flag' }]);
    t.ok(!ch.state.bones.some((b) => b.name === 'flag_1'), 'flag: animates an existing banner chain instead of building one');
    t.ok(/needs pole/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'flag' }]))), 'flag: helpful error without a pole or chain');
  }

  // ---------------------------------------------------------------- falling_leaves
  {
    const { state, r } = run([...tree(), { op: 'gesture', kind: 'falling_leaves' }]);
    let landed = 0, flat = 0, swing = 0;
    for (const b of bonesOf(r, /^leaf_\d+$/).slice(0, 6)) {
      let xs = [];
      sample(state, 'falling_leaves', r.duration, (W) => { const w = W.get(b); if (!vis(w)) return; if (w.p[1] < 0.01) { landed++; const q = w.q; if (2 * (q[0] * q[0] + q[2] * q[2]) < 0.02) flat++; } else xs.push(w.p[0]); }, 120);
      if (xs.length > 4) swing = Math.max(swing, Math.max(...xs) - Math.min(...xs));
    }
    t.ok(landed > 0 && flat / landed > 0.9, `falling_leaves: leaves land and lie flat (${flat}/${landed})`);
    t.ok(swing > 0.15, `falling_leaves: they swing side to side as they fall (${swing.toFixed(2)} m)`);
    t.ok(/needs from/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'falling_leaves' }]))), 'falling_leaves: helpful error without a canopy');
    const sn = run([...tree({ color: '#e8eef4' }), { op: 'gesture', kind: 'falling_leaves', style: 'snow', duration: 8 }]);
    clean(sn.r, 'falling_leaves snow');
    t.ok(closes(clipOf(sn.state, 'falling_leaves')), 'falling_leaves snow: loop closes');
  }
  { // electric zap: dark gaps between bursts
    const { state, r } = run([...teslaCoils(), { op: 'gesture', kind: 'electric_arc', mode: 'zap' }]);
    clean(r, 'electric_arc zap');
    const on = [];
    sample(state, 'electric_arc', r.duration, (W) => on.push(bonesOf(r, /^arc_seg/).some((b) => vis(W.get(b)))), 60);
    t.ok(on.some((x) => x) && on.some((x) => !x), 'electric_arc zap: crackles in bursts with dark gaps');
    const g = run([...candle(), { op: 'gesture', kind: 'flame', style: 'gas' }]);
    t.ok(!g.r.warn && bonesOf(g.r, /flame_base/).length === 1, 'flame gas: a blue base under a calm flame');
  }

  // ---------------------------------------------------------------- stink
  {
    const { state, r } = run([...stinkySock(), { op: 'gesture', kind: 'stink' }]);
    let hi = -Infinity;
    sample(state, 'stink', r.duration, (W) => { for (const b of bonesOf(r, /^stink_\d+$/)) { const w = W.get(b); if (vis(w)) hi = Math.max(hi, w.p[1]); } });
    t.ok(hi > 0.75, `stink: lines curl up off the sock (${hi.toFixed(2)})`);
    t.ok(bonesOf(r, /^stink_fly_\d+$/).length === 2, 'stink: two flies buzz round');
    const h = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'stink', into: 'idle', flies: 1 }]);
    clean(h.r, 'stink on a goblin-ish idle (from the hips)');
  }

  // ---------------------------------------------------------------- amount 0 does nothing; dust on the attic demo works
  {
    const { r } = run([...cottage(), { op: 'gesture', kind: 'smoke', amount: 0 }]);
    t.ok(!r.addedBones && (r.notes || []).some((n) => /amount 0/.test(n)), 'amount 0: nothing happens, and it says so');
    const a = run([...attic(), { op: 'gesture', kind: 'dust_motes', beam: true }]);
    t.ok(bonesOf(a.r, /dust_beam/).length === 1, 'dust_motes: beam adds a light shaft');
  }
  // ================================================================ review fixes
  { // respawn: a particle never slides back to its emitter between baked frames (it stays hidden a frame each side)
    for (const k of ['sparks', 'steam', 'falling_petals', 'sparkle', 'smoke_pipe', 'thruster']) {
      const { state, r } = run(DEMOS[k]());
      const j = jumps(state, r);
      t.ok(j.n === 0, `${k}: no respawn ghosts (visible leaf jumps > 5 cm in 1/240 s: ${j.n} ${j.ex})`);
    }
  }
  { // lanes never overlap when lives outlast a short loop: leaves fade in the air, sparks burn out / skip the bounce
    const lv = run([...tree(), { op: 'gesture', kind: 'falling_leaves', duration: 1.5 }]);
    t.ok(!(lv.r.notes || []).some((n) => /were cut/.test(n)) && (lv.r.notes || []).some((n) => /fade out on the way down/.test(n)), 'falling_leaves: a short loop says leaves fade in the air (and nothing is silently cut)');
    t.ok(jumps(lv.state, lv.r, 240, 0.1).n === 0, 'falling_leaves: no leaf is yanked mid-fall in a 1.5 s loop');
    const sw = run([...rigs.humanoidWalk(), { op: 'add_bone', name: 'sword', parent: 'hand.R', head: 'hand.R.tail', tail: [-0.6, 0.7, 0.3] }, { op: 'gesture', kind: 'sparks', into: 'walk' }]);
    clean(sw.r, 'sparks into walk');
    t.ok(jumps(sw.state, sw.r, 240, 0.1).n === 0, 'sparks into a 1.1 s walk: no spark is yanked mid-flight');
  }
  { // sparkle: speed applies once (angular speed doubles at speed 2, not quadruples)
    const sweep = (speed) => {
      const { state, r } = run([...wizard({ idle: false }), { op: 'gesture', kind: 'sparkle', speed }]);
      const v = (tt) => { const W = t.pose(state, 'sparkle', tt), h = W.get('sparkle').p, g = W.get('sparkle_glint').p; return g.map((x, i) => x - h[i]); };
      let tot = 0, prev = v(0);
      for (let i = 1; i <= 300; i++) { const c = v((r.duration * i) / 300); tot += Math.acos(Math.max(-1, Math.min(1, (c[0] * prev[0] + c[1] * prev[1] + c[2] * prev[2]) / Math.hypot(...c) / Math.hypot(...prev)))); prev = c; }
      return tot / r.duration;
    };
    const ratio = sweep(2) / sweep(1);
    t.ok(ratio > 1.8 && ratio < 2.2, `sparkle: orbit speed is linear in speed (x${ratio.toFixed(2)} at speed 2)`);
  }
  { // confetti: no bits inside the head or body; a walk loop is too short (teaching error); base walk works
    const { state, r } = run(DEMOS.confetti());
    let inside = 0;
    for (let i = 0; i <= 40; i++) { const W = t.pose(state, 'confetti', (r.duration * i) / 40); for (const b of bonesOf(r, /^confetti_\d+$/)) if (vis(W.get(b)) && inBody(state, W, W.get(b).p)) inside++; }
    t.ok(inside === 0, `confetti: no bit falls through the head or body (${inside} inside)`);
    { const w = replay([...rigs.humanoidWalk(), { op: 'gesture', kind: 'confetti', into: 'walk' }]), wr = w.results.at(-1), wc = clipOf(w.state, 'walk');
      t.ok(wr.duration > 1.15 && Math.abs(wr.duration / 1.1 - Math.round(wr.duration / 1.1)) < 1e-6 && !wr.warn && closes(wc), `confetti into a 1.1 s walk: whole loops of it (${wr.duration} s), clean ${JSON.stringify(wr.warn)}`); }
    const pt = run(DEMOS.confetti_party());
    t.ok(pt.r.duration > 3 && closes(clipOf(pt.state, 'party')), `confetti base walk: a ${pt.r.duration} s party loop that closes`);
  }
  { // stink on a character with no stinky bone: from behind the hips, never inside the body; quadruped: behind the rump
    const { state, r } = run(DEMOS.stink_goblin());
    let inside = 0, n = 0;
    for (let i = 0; i <= 40; i++) {
      const W = t.pose(state, 'idle', (r.duration * i) / 40);
      for (const b of bonesOf(r, /^stink_(\d+|fly_\d+)$/)) { const w = W.get(b); if (!vis(w)) continue; n++; for (const f of [0, 0.5, 1]) { const P = w.p.map((v, k) => v + rot(w.q, [0, 0.12 * f * (w.s?.[1] ?? 1), 0])[k]); if (inBody(state, W, P)) { inside++; break; } } }
    }
    t.ok(n > 20 && inside === 0, `stink: lines and flies stay outside a humanoid's body (${inside} of ${n} inside)`);
    const q = run([...rigs.quadruped(), { op: 'gesture', kind: 'stink' }]);
    const W = t.pose(q.state, 'stink', q.r.duration / 2), zs = bonesOf(q.r, /^stink_\d+$/).map((b) => W.get(b)).filter(vis).map((w) => w.p[2]);
    t.ok(zs.length && Math.max(...zs) < -0.6, `stink on a quadruped: wafts from behind the rump (z <= ${Math.max(...zs).toFixed(2)})`);
  }
  { // flag on a hanging chain = a cape: billows BACK on a walk, no sideways rocking; limp flag pleats, not in-plane curl
    const { state, r } = run(DEMOS.flag_cape());
    const b5 = state.bones.find((b) => b.name === 'cape_5');
    let zMax = -Infinity, xs = [];
    sample(state, 'walk', r.duration, (W) => { const w = W.get('cape_5'), tip = w.p.map((v, k) => v + rot(w.q, b5.tail.map((u, j) => u - b5.head[j]))[k]); zMax = Math.max(zMax, -(tip[2] - b5.tail[2])); xs.push(tip[0]); }, 40);
    t.ok(zMax > 0.15, `flag cape: the hem flies out behind on a walk (${zMax.toFixed(2)} m)`);
    t.ok(Math.max(...xs) - Math.min(...xs) < 0.12, `flag cape: no sideways rocking (hem x range ${(Math.max(...xs) - Math.min(...xs)).toFixed(3)} m)`);
    const lp = run(DEMOS.flag_limp()), fl = run(DEMOS.flag());
    const reachOf = (x) => { const W = t.pose(x.state, 'flag', 0.5), b = x.state.bones.find((bb) => bb.name === 'flag_6'), w = W.get('flag_6'), tip = w.p.map((v, k) => v + rot(w.q, b.tail.map((u, j) => u - b.head[j]))[k]); return [Math.hypot(tip[0], tip[2]), tip[1]]; };
    const [rl, yl] = reachOf(lp), [rf, yf] = reachOf(fl);
    t.ok(rl < rf * 0.95 && Math.abs(yl - yf) < 0.1, `flag limp: pleats in toward the pole (reach ${rl.toFixed(2)} vs ${rf.toFixed(2)} m) without bending in its own plane (tip height ${yl.toFixed(2)} vs ${yf.toFixed(2)})`);
  }
  { // electric arc on a walk: the ends stay ON the hands every frame, and the arc bows out in front of the body
    const { state, r } = run(DEMOS.electric_arc_walk());
    const segs = bonesOf(r, /^arc_seg/), hl = state.bones.find((b) => b.name === 'hand.L'), n = Math.round(r.duration * 30);
    let gap = 0, front = Infinity;
    for (let i = 0; i <= n; i++) {
      const W = t.pose(state, 'walk', (r.duration * i) / n), h = W.get('hand.L'), tip = h.p.map((v, k) => v + rot(h.q, hl.tail.map((u, j) => u - hl.head[j]))[k]);
      gap = Math.max(gap, Math.hypot(...W.get(segs[0]).p.map((v, k) => v - tip[k])));
      front = Math.min(front, W.get(segs[segs.length / 2]).p[2]);
    }
    t.ok(gap < 2e-3, `electric_arc: the arc's end stays on the walking hand on every frame (${gap.toExponential(1)} m; lagged 6.6 cm before)`);
    t.ok(front > 0.15, `electric_arc: between the hands it bows out in front of the body (middle z >= ${front.toFixed(2)})`);
    t.ok(/front paws/.test(t.err(() => replay([...rigs.quadruped(), { op: 'gesture', kind: 'electric_arc' }]))), 'electric_arc: a four-legged rig gets a teaching error, not an arc between its paws');
  }
  { // effect parts are hidden in the doc's other (keyed) clips
    const { state, r } = run([...cottage(), { op: 'add_bone', name: 'door_b', parent: 'house', head: [0, 0.4, 0.6], tail: [0, 0.8, 0.6] }, { op: 'beat_clip', name: 'other', duration: 1, beats: [{ bone: 'door_b', rotate: [0, 30, 0], at: [0, 0.5] }] }, { op: 'gesture', kind: 'smoke' }]);
    const W = t.pose(state, 'other', 0.3), shown = bonesOf(r, /_(pale|soot)$/).filter((b) => vis(W.get(b)));
    t.ok(!shown.length && (r.notes || []).some((n) => /hidden in the other clips \(other\)/.test(n)), `smoke: its parts are hidden in another clip (${shown.length} shown)`);
  }
  { // exhaust backfire counts real chuffs; bad values teach
    const b8 = run([...tractor(), { op: 'gesture', kind: 'exhaust', backfire: 8 }]);
    let fl = 0, on = false;
    sample(b8.state, 'exhaust', b8.r.duration, (W) => { const s = W.get('exhaust_flash').s, v = s && s[1] > 0.5; if (v && !on) fl++; on = v; }, 540);
    t.ok(fl >= 1 && (b8.r.notes || []).some((n) => /every 8 chuffs/.test(n)), `exhaust: backfire 8 flashes (${fl} per loop) with the chuffs refitted`);
    t.ok(/whole N of 1 or more/.test(t.err(() => replay([...tractor(), { op: 'gesture', kind: 'exhaust', backfire: 0.4 }]))), 'exhaust: backfire 0.4 teaches');
    t.ok(/expected (a point )?\[x,y,z\]/.test(t.err(() => replay([...steamPipe(), { op: 'gesture', kind: 'steam', from: [0, 1] }]))), 'a two-number point is caught with a [x,y,z] hint');
  }
  { // smoke wind is in m/s for every size of puff
    const { state, r } = run([...smoker(), { op: 'gesture', kind: 'smoke', from: { at: 'pipe.tail', offset: [0, 0.05, 0] }, wind: [0.5, 0, 0], into: 'idle' }]);
    let dx = 0;
    sample(state, 'idle', r.duration, (W) => { for (const b of bonesOf(r, /_pale$/)) { const w = W.get(b); if (vis(w)) dx = Math.max(dx, w.p[0] - 0.05); } }, 60);
    t.ok(dx > 0.5, `smoke: wind [0.5,0,0] m/s carries a pipe's puffs well downwind (${dx.toFixed(2)} m)`);
  }
  { // bone names match whole words: no sparks from a shoulderblade, no sparkle on an orbit
    const ops = [...rigs.humanoid(), { op: 'add_bone', name: 'shoulderblade.L', parent: 'chest', head: [0.1, 1.4, -0.1], tail: [0.15, 1.3, -0.12] }];
    t.ok(/needs from/.test(t.err(() => replay([...ops, { op: 'gesture', kind: 'sparks' }]))), 'sparks: a shoulderblade is not a blade');
    t.ok(/needs at/.test(t.err(() => replay([...rigs.humanoid(), { op: 'add_bone', name: 'orbit_cam', head: [0, 2, 1], tail: [0, 2, 1.2] }, { op: 'gesture', kind: 'sparkle' }]))), 'sparkle: an orbit bone is not an orb');
  }

  // ================================================================ thruster
  {
    const ops = [...rocket(), { op: 'gesture', kind: 'thruster' }];
    const { state, r } = run(ops);
    let lo = Infinity, hi = 0, smokeX = Infinity;
    sample(state, 'thruster', r.duration, (W) => { const s = W.get('thruster_plume').s?.[1] ?? 1; lo = Math.min(lo, s); hi = Math.max(hi, s); for (const b of bonesOf(r, /^thruster_smoke_\d+$/)) { const w = W.get(b); if (vis(w)) smokeX = Math.min(smokeX, w.p[0]); } }, 120);
    t.ok(hi - lo > 0.12, `thruster: the plume roars (length flicker ${lo.toFixed(2)}..${hi.toFixed(2)})`);
    t.ok(smokeX < -1.2, `thruster rocket: the smoke trail streams out behind the nozzle (to x ${smokeX.toFixed(2)})`);
    const pl0 = state.solids.find((s) => s.bone === 'thruster_plume'), pl = pl0.csg?.prim || pl0, dir = pl.to.map((v, i) => v - pl.from[i]);
    t.ok(dir[0] < -0.4 && Math.abs(dir[1]) < 1e-6, 'thruster: the plume points out of the nozzle bone (along -x on a sideways rocket)');
    t.ok(!(await glbOk('thruster_t', ops)), 'thruster: GLB plays the solve');
    const j = run(DEMOS.thruster_jet());
    t.ok(bonesOf(j.r, /^thruster_diamond/).length === 4 && !bonesOf(j.r, /smoke/).length, 'thruster jet: shock diamonds, no smoke');
    const ig = run(DEMOS.thruster_ignite()), c = clipOf(ig.state, 'thruster');
    const sAt = (tt) => t.pose(ig.state, 'thruster', tt).get('thruster_plume').s?.[1] ?? 1;
    let bang = 0; for (let i = 0; i <= 60; i++) bang = Math.max(bang, sAt(0.8 + (0.4 * i) / 60));
    t.ok(c.loop === false && sAt(0) < 0.01 && bang > 1.4 && Math.abs(sAt(ig.r.duration) - 1) < 0.3, `thruster ignite: one shot, dark at the start, a bang (${bang.toFixed(2)}x) that settles (${sAt(ig.r.duration).toFixed(2)})`);
    t.ok(/needs from/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'thruster' }]))), 'thruster: helpful error without a nozzle');
  }

  // ================================================================ poof
  {
    const ops = [...rigs.humanoid(), { op: 'gesture', kind: 'poof' }];
    const { state, r } = run(ops);
    const puffs = bonesOf(r, /^poof_puff/), C = [0, 0.9 + 1.8 * 0.06, 0];
    const W1 = t.pose(state, 'poof', 0.35), W2 = t.pose(state, 'poof', r.duration);
    const around = puffs.filter((b) => vis(W1.get(b)) && Math.hypot(...W1.get(b).p.map((v, k) => v - C[k])) < 0.9).length;
    t.ok(around >= puffs.length * 0.8, `poof: the cloud bursts out round the body (${around}/${puffs.length} puffs round it)`);
    t.ok(puffs.every((b) => !vis(W2.get(b))), 'poof: it clears completely by the end');
    t.ok(clipOf(state, 'poof').loop === false, 'poof: one-shot by default');
    const lp = run([...rigs.humanoid(), { op: 'gesture', kind: 'poof', loop: true }]);
    t.ok(closes(clipOf(lp.state, 'poof')), 'poof loop: closes');
    t.ok(!(await glbOk('poof_t', ops)), 'poof: GLB plays the solve');
  }

  // ================================================================ breath_fog
  {
    const { state, r } = run(DEMOS.breath_fog());
    const counts = [];
    let front = -Infinity;
    sample(state, 'idle', r.duration, (W) => { let n = 0; for (const b of bonesOf(r, /^breath_\d+$/)) { const w = W.get(b); if (vis(w)) { n++; front = Math.max(front, w.p[2]); } } counts.push(n); }, 90);
    t.ok(counts.some((n) => n === 0) && counts.some((n) => n >= 3), `breath_fog: puffs come in exhales with clear gaps (${Math.min(...counts)}..${Math.max(...counts)})`);
    t.ok(front > 0.2, `breath_fog: the vapour goes out in front of the face (z ${front.toFixed(2)})`);
    t.ok(/needs from/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'breath_fog' }]))), 'breath_fog: helpful error without a mouth or head');
  }

  // ================================================================ symbols
  {
    const z = run(DEMOS.symbols_zzz());
    let hi = -Infinity;
    sample(z.state, 'idle', z.r.duration, (W) => { for (const b of bonesOf(z.r, /^symbol_\d+$/)) { const w = W.get(b); if (vis(w)) hi = Math.max(hi, w.p[1]); } }, 60);
    t.ok(hi > 2.1, `symbols zzz: Zs float up above the head (${hi.toFixed(2)} m)`);
    const a = run(DEMOS.symbols_anger());
    let far = 0;
    const a0 = t.pose(a.state, 'idle', 0).get('head').p;
    sample(a.state, 'idle', a.r.duration, (W) => { const h = W.get('head').p; for (const b of bonesOf(a.r, /^symbol_\d+$/)) { const w = W.get(b); if (vis(w)) far = Math.max(far, Math.hypot(...w.p.map((v, k) => v - h[k]))); } }, 60);
    void a0;
    t.ok(far < 0.35, `symbols anger: the mark stays at the temple (${far.toFixed(2)} m from the head)`);
    const st = run(DEMOS.symbols_stars());
    const p0 = t.pose(st.state, 'idle', 0).get('dizzy_star').p, p1 = t.pose(st.state, 'idle', st.r.duration * 0.3).get('dizzy_star').p;
    t.ok(Math.hypot(...p0.map((v, k) => v - p1[k])) > 0.1, 'symbols stars: the stars circle the head');
    t.ok(/needs at/.test(t.err(() => replay([...cottage(), { op: 'gesture', kind: 'symbols' }]))), 'symbols: helpful error without a head');
    t.ok(!(await glbOk('symbols_t', DEMOS.symbols_hearts())), 'symbols: GLB plays the solve');
  }

}
