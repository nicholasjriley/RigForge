// fluids family tests (node tools/gestures/run.mjs fluids)
import { pot, barrel, fountainBowl, fishStatue, jugHolder, bucket, bucketCarrier } from './demos/fluids.mjs';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, name) => state.clips.find((c) => c.name === name);
  const near = (a, b, tol) => (Array.isArray(a) ? a.every((x, i) => Math.abs(x - b[i]) < tol) : Math.abs(a - b) < tol);
  // a looping clip ends where it starts, on every channel
  const closes = (c) => ['keys', 'quats', 'moves', 'scales'].every((f) => Object.values(c[f] || {}).every((l) => near(l[0][1], l.at(-1)[1], 2e-3) || (f === 'quats' && near(l[0][1], l.at(-1)[1].map((x) => -x), 2e-3)))); // q and -q are the same turn
  // the GLB plays the solve: positions to 0.1 mm, rotations to 0.1 deg (glbcheck's rotation readout is exact now)
  const glbOk = (name, ops) => t.glbExact(name, ops);
  const qang = (q) => (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI;
  const quatRot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
  // sample every added bone over the clip: f(W, t) for each of n+1 times
  const sample = (state, clip, D, f, n = 60) => { for (let i = 0; i <= n; i++) f(t.pose(state, clip, (D * i) / n), (D * i) / n); };
  const visible = (w) => !w.s || w.s[1] > 0.15;
  const clean = (r, what) => t.ok(!r.warn, `${what}: no warnings ${JSON.stringify(r.warn)}`);

  // ---------------------------------------------------------------- drip
  {
    const ops = [...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tap.tail', floor: 0.02 }];
    const { state, r } = run(ops);
    t.ok(r.addedBones?.length >= 1 && r.addedParts?.length >= 1 && !r.warn, `drip: adds fx bones + parts, no warnings ${JSON.stringify(r.warn)}`);
    const c = clipOf(state, 'drip');
    t.ok(closes(c), 'drip: loop closes (wrapped cycles)');
    let low = Infinity;
    sample(state, 'drip', c.duration, (W) => { for (const b of r.addedBones) if (/^drip(_\d+)?$/.test(b) && W.get(b).s?.[1] > 0.1) low = Math.min(low, W.get(b).p[1]); }, 40);
    t.ok(low < 0.15, `drip: a visible drop reaches the floor (lowest ${low})`);
    t.ok(/needs|required param 'from'/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'drip' }]))), 'drip: from is required');
    t.ok(/above the floor/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'drip', from: [0, 0.001, 0] }]))), 'drip: a point on the floor says so');
    t.ok(!(await glbOk('drip_t', ops)), 'drip: GLB plays the solve (scale tracks)');
  }
  { // a drip on a walking head follows it (rides the point while it forms)
    const { state, r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'drip', from: 'head.tail', into: 'walk' }]);
    clean(r, 'drip into walk');
    t.ok(closes(clipOf(state, 'walk')), 'drip into walk: loop closes');
  }

  // ---------------------------------------------------------------- boil
  {
    const ops = [...pot({ lid: false }), { op: 'gesture', kind: 'boil' }];
    const { state, r } = run(ops);
    clean(r, 'boil');
    const c = clipOf(state, 'boil'), D = c.duration, S = 0.335 + 0.85 * (0.56 - 0.335);
    let hiBubble = -Infinity, loBubble = Infinity, hiSteam = -Infinity, spit = -Infinity;
    sample(state, 'boil', D, (W) => {
      for (const b of r.addedBones) {
        const w = W.get(b);
        if (/^boil_bubble/.test(b) && visible(w)) { hiBubble = Math.max(hiBubble, w.p[1]); loBubble = Math.min(loBubble, w.p[1]); }
        if (/^boil_steam/.test(b) && visible(w)) hiSteam = Math.max(hiSteam, w.p[1]);
      }
    });
    for (const b of r.addedBones.filter((x) => /^boil_spit(_\d+)?$/.test(x))) sample(state, 'boil', D, (W) => { const w = W.get(b); if (visible(w)) spit = Math.max(spit, w.p[1]); }, 120);
    t.ok(loBubble < S - 0.005 && hiBubble > S - 0.004, `boil: bubbles rise from under the surface to it (${loBubble.toFixed(3)}..${hiBubble.toFixed(3)}, surface ${S.toFixed(3)})`);
    t.ok(hiSteam > S + 0.15, `boil: steam rises well above the pot (${hiSteam.toFixed(3)})`);
    t.ok(spit > S + 0.01, `boil: popping bubbles spit droplets up (${spit.toFixed(3)})`);
    t.ok(closes(c), 'boil: loop closes');
    t.ok(!(await glbOk('boil_t', ops)), 'boil: GLB plays the solve');
  }
  {
    const { state, r } = run([...pot(), { op: 'gesture', kind: 'boil' }]);
    clean(r, 'boil with lid');
    let tilt = 0, lift = 0;
    sample(state, 'boil', r.duration, (W) => { const w = W.get('lid'); tilt = Math.max(tilt, qang(w.q)); lift = Math.max(lift, w.p[1] - 0.56); }, 120);
    t.ok(tilt > 2 && lift > 0.002, `boil: the lid rattles (tilts ${tilt.toFixed(1)} deg, hops ${(lift * 1000).toFixed(1)} mm)`);
    t.ok(!r.addedBones.some((b) => /bubble/.test(b)) && (r.notes || []).some((n) => /hides the liquid/.test(n)), 'boil: under a lid, no bubbles, and says why');
    t.ok(closes(clipOf(state, 'boil')), 'boil with lid: loop closes');
  }
  t.ok(/needs pot/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'boil' }]))), 'boil: helpful error without a pot');

  // ---------------------------------------------------------------- leak
  {
    const { state, r } = run([...barrel(), { op: 'gesture', kind: 'leak', from: [0, 0.25, 0.33] }]);
    clean(r, 'leak');
    const c = clipOf(state, 'leak');
    let far = 0, low = Infinity;
    sample(state, 'leak', c.duration, (W) => { for (const b of r.addedBones) if (/^leak_drop(_\d+)?$/.test(b) && visible(W.get(b))) { far = Math.max(far, W.get(b).p[2] - 0.33); low = Math.min(low, W.get(b).p[1]); } });
    t.ok(far > 0.12 && low < 0.03, `leak: the stream squirts out (${far.toFixed(3)} m) and down to the floor (${low.toFixed(3)})`);
    t.ok(r.addedBones.includes('leak_puddle') && closes(c), 'leak: a puddle, and the loop closes');
  }
  t.ok(/above the floor/.test(t.err(() => replay([...barrel(), { op: 'gesture', kind: 'leak', from: [0, 0.01, 0.3] }]))), 'leak: a hole at the floor says so');

  // ---------------------------------------------------------------- fountain
  {
    const { state, r } = run([...fountainBowl(), { op: 'gesture', kind: 'fountain', floor: 0.22, height: 0.45 }]);
    clean(r, 'fountain jet');
    let top = 0;
    sample(state, 'fountain', r.duration, (W) => { for (const b of r.addedBones) if (/^fountain_drop(_\d+)?$/.test(b) && visible(W.get(b))) top = Math.max(top, W.get(b).p[1]); });
    t.ok(top > 0.8 + 0.3 && top < 0.8 + 0.6, `fountain: the jet rises about its height (${(top - 0.8).toFixed(3)} m)`);
    t.ok(closes(clipOf(state, 'fountain')), 'fountain: loop closes');
  }
  {
    const { r } = run([...fountainBowl(), { op: 'gesture', kind: 'fountain', mode: 'ring', jets: 5, floor: 0.22 }]);
    t.ok(!r.warn && r.addedBones.filter((b) => /^fountain_arc/.test(b)).length === 5, 'fountain ring: one standing arc per jet');
  }
  {
    const { r } = run([...fishStatue(), { op: 'gesture', kind: 'fountain', mode: 'arc', height: 0.3 }]);
    t.ok(!r.warn && r.addedBones.some((b) => /^fountain_arc/.test(b)), 'fountain arc: finds the spout by name');
  }
  t.ok(/needs from/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'fountain' }]))), 'fountain: helpful error without a nozzle');

  // ---------------------------------------------------------------- pour
  {
    const ops = [...jugHolder(), { op: 'gesture', kind: 'pour' }];
    const { state, r } = run(ops);
    clean(r, 'pour');
    const c = clipOf(state, 'pour'), D = c.duration;
    t.ok(c.loop === false, 'pour: a one-shot clip');
    t.ok(qang(t.pose(state, 'pour', D * 0.5).get('jug').q) > 40 && qang(t.pose(state, 'pour', D).get('jug').q) < 3, 'pour: the jug tips, then comes back');
    let low = Infinity;
    sample(state, 'pour', D, (W) => { for (const b of r.addedBones) if (/^pour_drop(_\d+)?$/.test(b) && visible(W.get(b))) low = Math.min(low, W.get(b).p[1]); });
    t.ok(low < 0.05, `pour: the stream reaches the floor (${low.toFixed(3)})`);
    const pud = (x) => t.pose(state, 'pour', x).get('pour_puddle').s?.[0] ?? 1;
    t.ok(pud(0.05) < 0.05 && pud(D * 0.95) > 0.9, 'pour: the puddle spreads from nothing');
    t.ok(!(await glbOk('pour_t', ops)), 'pour: GLB plays the solve');
  }
  t.ok(/needs from/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'pour' }]))), 'pour: helpful error without a spout');

  // ---------------------------------------------------------------- splash
  {
    const ops = [{ op: 'add_bone', name: 'marker', head: [0, 0, -0.6], tail: [0, 0.3, -0.6] }, { op: 'gesture', kind: 'splash', at: [0, 0.002, 0], height: 0.18 }];
    const { state, r } = run(ops);
    clean(r, 'splash');
    let top = 0;
    sample(state, 'splash', r.duration, (W) => { for (const b of r.addedBones) if (/^splash_drop(_\d+)?$/.test(b) && visible(W.get(b))) top = Math.max(top, W.get(b).p[1]); }, 80);
    t.ok(top > 0.07, `splash: the crown throws droplets up (${top.toFixed(3)} m)`);
    t.ok(closes(clipOf(state, 'splash')), 'splash: loop closes');
    t.ok(!(await glbOk('splash_t', ops)), 'splash: GLB plays the solve');
  }
  {
    const { state, r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'splash', into: 'walk' }]);
    clean(r, 'splash into walk');
    t.ok(r.addedBones.some((b) => /^splash1_/.test(b)) && r.addedBones.some((b) => /^splash2_/.test(b)) && closes(clipOf(state, 'walk')), 'splash into walk: a splash under each foot, loop closes');
  }
  t.ok(/needs at/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'splash' }]))), 'splash: helpful error without at or into');

  // ---------------------------------------------------------------- sweat
  {
    const { state, r } = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'sweat', into: 'idle' }]);
    clean(r, 'sweat');
    let hi = -Infinity, lo = Infinity;
    sample(state, 'idle', r.duration, (W) => { for (const b of r.addedBones) { const w = W.get(b); if (visible(w)) { hi = Math.max(hi, w.p[1]); lo = Math.min(lo, w.p[1]); } } }, 90);
    t.ok(hi > 1.7 && hi - lo > 0.1, `sweat: beads well up on the brow (${hi.toFixed(3)}) and run down (${(hi - lo).toFixed(3)} m)`);
    t.ok(r.addedBones.every((b) => state.bones.find((x) => x.name === b).parent === 'head'), 'sweat: the beads ride the head');
    t.ok(closes(clipOf(state, 'idle')), 'sweat: loop closes');
  }
  {
    const { r } = run([...rigs.humanoid(), { op: 'gesture', kind: 'sweat', mode: 'anime' }]);
    t.ok(!r.warn && r.addedBones.length === 1 && r.addedParts.length === 2, 'sweat anime: one big teardrop');
  }
  t.ok(/needs head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'sweat' }]))), 'sweat: helpful error without a head');

  // ---------------------------------------------------------------- drool
  {
    const { state, r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'drool' }]);
    clean(r, 'drool');
    const mouth = state.bones.find((b) => b.name === 'jaw');
    let lowBlob = Infinity, longest = 0;
    sample(state, 'drool', r.duration, (W) => { for (const b of r.addedBones) { const w = W.get(b); if (/^drool_blob/.test(b) && visible(w)) lowBlob = Math.min(lowBlob, w.p[1]); if (/^drool_strand/.test(b)) longest = Math.max(longest, w.s?.[1] ?? 0); } }, 120);
    t.ok(longest * 0.1 > 0.08, `drool: the strand stretches (${(longest * 0.1).toFixed(3)} m)`);
    t.ok(lowBlob < 0.08 && mouth, `drool: the blob snaps off and drops to the floor (${lowBlob.toFixed(3)})`);
    t.ok(closes(clipOf(state, 'drool')), 'drool: loop closes');
  }
  t.ok(/needs head or jaw/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'drool' }]))), 'drool: helpful error without a mouth');

  // ---------------------------------------------------------------- sneeze
  for (const [rig, nm] of [[rigs.humanoid(), 'humanoid'], [rigs.quadruped(), 'quadruped']]) {
    const { state, r } = run([...rig, { op: 'gesture', kind: 'sneeze' }]);
    clean(r, `sneeze ${nm}`);
    const c = clipOf(state, 'sneeze'), D = c.duration;
    const head = (x) => t.pose(state, 'sneeze', x).get('head').q;
    t.ok(c.loop === false && qang(head(D * 0.4)) > 6 && qang(head(D * 0.57)) > 12, `sneeze ${nm}: ah... (head back), CHOO (head forward)`);
    let reach = 0;
    const h0 = state.bones.find((b) => b.name === 'head').head;
    sample(state, 'sneeze', D, (W) => { for (const b of r.addedBones) if (/^sneeze_drop(_\d+)?$/.test(b) && visible(W.get(b))) reach = Math.max(reach, W.get(b).p[2] - h0[2]); }, 80);
    t.ok(reach > 0.3, `sneeze ${nm}: the spray flies forward (${reach.toFixed(2)} m)`);
    if (nm === 'quadruped') { let lift = 0; sample(state, 'sneeze', D, (W) => { lift = Math.max(lift, Math.abs(W.get('hand.L').p[1] - 0.08)); }, 30); t.ok(lift < 0.01, `sneeze quadruped: the front feet stay down (${lift.toFixed(3)})`); }
  }

  // ---------------------------------------------------------------- bubbles
  {
    const { state, r } = run([{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }, { op: 'gesture', kind: 'bubbles', base: 'swim', name: 'sb', duration: 3 }]);
    clean(r, 'bubbles');
    let hi = 0;
    sample(state, 'sb', 3, (W) => { for (const b of r.addedBones) if (visible(W.get(b))) hi = Math.max(hi, W.get(b).p[1]); }, 90);
    t.ok(hi > 0.14 + 0.2, `bubbles: they rise (${(hi - 0.14).toFixed(3)} m)`);
    t.ok(closes(clipOf(state, 'sb')), 'bubbles: loop closes');
  }
  {
    const { r } = run([{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }, { op: 'gesture', kind: 'bubbles', into: 'swim' }]);
    t.ok(!r.warn && (r.notes || []).some((n) => /rise .* at most/.test(n)), 'bubbles: a short clip keeps them short and says so (no seam)');
  }

  // ---------------------------------------------------------------- slosh
  {
    const ops = [...bucket(), { op: 'gesture', kind: 'slosh' }];
    const { state, r } = run(ops);
    clean(r, 'slosh');
    const c = clipOf(state, 'slosh');
    let tilt = 0, moved = 0;
    sample(state, 'slosh', c.duration, (W) => { tilt = Math.max(tilt, qang(W.get('slosh_liquid').q)); moved = Math.max(moved, W.get('bucket').p[0]); }, 90);
    t.ok(tilt > 8 && tilt < 30 && moved > 0.15, `slosh: the bucket is shoved (${moved.toFixed(2)} m) and the surface tips (${tilt.toFixed(1)} deg)`);
    t.ok(closes(c), 'slosh: loop closes (steady-state slosh)');
    // the waves die away while the bucket stands still after the shove (damped)
    const winMax = (a, b) => { let m = 0; for (let i = 0; i <= 20; i++) m = Math.max(m, qang(t.pose(state, 'slosh', c.duration * (a + ((b - a) * i) / 20)).get('slosh_liquid').q)); return m; };
    const early = winMax(0.28, 0.36), late = winMax(0.46, 0.53);
    t.ok(late < early * 0.8, `slosh: it settles (${late.toFixed(1)} deg late vs ${early.toFixed(1)} just after the shove)`);
    t.ok(!(await glbOk('slosh_t', ops)), 'slosh: GLB plays the solve');
  }
  {
    const { state, r } = run([...bucketCarrier(), { op: 'gesture', kind: 'slosh', into: 'walk' }]);
    clean(r, 'slosh into walk');
    // the liquid stays nearer level in the world than the swinging bucket
    let lv = 0, bk = 0;
    sample(state, 'walk', r.duration, (W) => { lv = Math.max(lv, qang(W.get('slosh_liquid').q)); bk = Math.max(bk, qang(W.get('bucket').q)); }, 60);
    t.ok(closes(clipOf(state, 'walk')) && lv < bk + 25, `slosh into walk: loop closes, surface ${lv.toFixed(0)} deg vs bucket ${bk.toFixed(0)} deg`);
  }
  t.ok(/needs container/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'slosh' }]))), 'slosh: helpful error without a container');

  // ---------------------------------------------------------------- ooze
  {
    const ops = [{ op: 'gesture', kind: 'ooze' }];
    const { state, r } = run(ops);
    clean(r, 'ooze (no rig at all)');
    const c = clipOf(state, 'ooze');
    let span = 0, squash = 0;
    sample(state, 'ooze', c.duration, (W) => { span = Math.max(span, Math.hypot(W.get('ooze').p[0], W.get('ooze').p[2])); const s = W.get('ooze_body').s; if (s) squash = Math.max(squash, s[2] / s[1]); }, 90);
    t.ok(span > 0.5 && squash > 1.4, `ooze: it creeps round (${span.toFixed(2)} m) stretching as it goes (${squash.toFixed(2)})`);
    t.ok(closes(c), 'ooze: loop closes');
    t.ok(!(await glbOk('ooze_t', ops)), 'ooze: GLB plays the solve');
  }
  {
    const { state, r } = run([{ op: 'gesture', kind: 'ooze', path: 'line' }]);
    const c = clipOf(state, 'ooze'), end = t.pose(state, 'ooze', c.duration).get('ooze').p[2];
    t.ok(!r.warn && c.loop === false && end > 0.6, `ooze line: crawls ahead once (${end.toFixed(2)} m)`);
  }

  // ---------------------------------------------------------------- shake_off
  for (const [rig, nm] of [[rigs.humanoid(), 'humanoid'], [rigs.quadruped(), 'quadruped']]) {
    const { state, r } = run([...rig, { op: 'gesture', kind: 'shake_off' }]);
    clean(r, `shake_off ${nm}`);
    const D = r.duration;
    let turn = 0, far = 0, slide = 0;
    const foot0 = t.pose(state, 'shake_off', 0).get('foot.L').p;
    sample(state, 'shake_off', D, (W) => {
      turn = Math.max(turn, qang(W.get('chest').q));
      slide = Math.max(slide, Math.hypot(W.get('foot.L').p[0] - foot0[0], W.get('foot.L').p[1] - foot0[1]));
      for (const b of r.addedBones) if (visible(W.get(b))) far = Math.max(far, Math.hypot(W.get(b).p[0], W.get(b).p[2] - (nm === 'quadruped' ? 0 : 0)));
    }, 120);
    t.ok(turn > 8 && far > 0.6, `shake_off ${nm}: the body shakes (${turn.toFixed(0)} deg) and flings water off (${far.toFixed(2)} m)`);
    t.ok(slide < 0.06, `shake_off ${nm}: the feet stay put (${slide.toFixed(3)} m)`);
  }
  t.ok(/needs a body chain/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'shake_off' }]))), 'shake_off: helpful error without a body');

  // ---------------------------------------------------------------- soaked
  {
    const { state, r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'soaked', into: 'walk' }]);
    clean(r, 'soaked into walk');
    let low = Infinity;
    sample(state, 'walk', r.duration, (W) => { for (const b of r.addedBones) if (visible(W.get(b))) low = Math.min(low, W.get(b).p[1]); }, 90);
    t.ok(r.addedBones.length >= 3 && low < 0.05 && closes(clipOf(state, 'walk')), `soaked: drips from hands and chin to the floor (${low.toFixed(3)}), loop closes`);
  }
  {
    const { r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'soaked' }]);
    t.ok(!r.warn && r.addedBones.length >= 3, 'soaked: finds chin, tail tip and belly on an animal (not the paws on the ground)');
  }
  t.ok(/found nothing to drip from/.test(t.err(() => replay([{ op: 'add_bone', name: 'rock', head: [0, 0, 0], tail: [0, 0.02, 0] }, { op: 'gesture', kind: 'soaked' }]))), 'soaked: helpful error with nothing to drip from');

  // ================================================================ review fixes (the cases a small model hits first)
  const QW = () => [...rigs.quadruped(), { op: 'procedural_clip', kind: 'walk' }];
  // a visible jump at the loop point: leaf bones (no children) that show on either side of the seam
  const seamPop = (state, clip) => {
    const c = clipOf(state, clip), bs = t.sortBones(state.bones), { fn, duration: D } = t.clipSampler(c, bs);
    const A = t.worldPose(bs, fn(D - 1e-4)), B = t.worldPose(bs, fn(1e-4)), out = [];
    for (const b of state.bones) {
      if (state.bones.some((x) => x.parent === b.name)) continue;
      const a = A.get(b.name), z = B.get(b.name), sa = a.s ? Math.max(...a.s) : 1, sz = z.s ? Math.max(...z.s) : 1;
      if (Math.max(sa, sz) < 0.05) continue;
      if (Math.hypot(a.p[0] - z.p[0], a.p[1] - z.p[1], a.p[2] - z.p[2]) > 0.01 || Math.abs(sa - sz) > 0.15) out.push(b.name);
    }
    return out;
  };
  // small amounts, big amounts, fast and slow: no crash, no warning (boil spat droplets, ooze trails, speed vs life)
  {
    const bad = [];
    const cases = [
      [() => [...pot({ lid: false }), { op: 'gesture', kind: 'boil' }], [{ amount: 0.1 }, { amount: 0.3 }, { amount: 3 }, { heat: 'simmer', amount: 0.1 }, { heat: 'goop' }, { speed: 3 }]],
      [() => [{ op: 'gesture', kind: 'ooze', path: 'line' }], [{ speed: 3 }, { speed: 0.5 }, { amount: 0.1 }]],
      [() => [...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tap.tail', floor: 0.02 }], [{ speed: 3 }, { speed: 0.5 }, { amount: 0.2 }]],
      [() => [...fountainBowl(), { op: 'gesture', kind: 'fountain' }], [{ speed: 3 }, { mode: 'ring', speed: 3 }, { amount: 0.3 }]],
      [() => [...rigs.quadruped(), { op: 'gesture', kind: 'soaked' }], [{ speed: 3 }, { amount: 3 }]],
      [() => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'sweat', into: 'idle' }], [{ speed: 2 }, { speed: 0.5 }]],
      [() => [...rigs.humanoidIdle(), { op: 'gesture', kind: 'drool', into: 'idle' }], [{ speed: 0.5 }, { amount: 2 }]],
    ];
    for (const [mk, vars] of cases) for (const v of vars) {
      const ops = mk(); Object.assign(ops.at(-1), v);
      try { const r = replay(ops).results.at(-1); if (r.warn) bad.push(`${ops.at(-1).kind} ${JSON.stringify(v)}: ${r.warn[0]}`); } catch (e) { bad.push(`${ops.at(-1).kind} ${JSON.stringify(v)} threw: ${e.message.slice(0, 120)}`); }
    }
    t.ok(!bad.length, `amount / speed sweep: no crash or warning ${JSON.stringify(bad)}`);
  }
  // amount 0 means nothing at all (not amount 1)
  {
    const { state, r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'shake_off', amount: 0 }]);
    t.ok(!r.addedBones && (r.notes || []).some((n) => /amount 0/.test(n)) && qang(t.pose(state, 'shake_off', 1.2).get('chest').q) < 0.01, 'amount 0: no shake, no drops, and the reply says why');
  }
  // a typo in a point gets a did-you-mean; a bare bone name means its tip
  t.ok(/no bone 'tapp'; did you mean 'tap'/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tapp.tail' }]))), 'drip: a typo in from says did you mean');
  t.ok(!run([...rigs.tap(), { op: 'gesture', kind: 'drip', from: 'tap', floor: 0.02 }]).r.warn, 'drip: from:"tap" (a bare bone) drips from its tip');
  t.ok(/did you mean 'lid'/.test(t.err(() => replay([...pot(), { op: 'gesture', kind: 'boil', lid: 'lidd' }]))), 'boil: a lid typo says did you mean');

  // shake_off on an animal: the paws stay planted (pinned by IK every frame, with a braced crouch)
  {
    const { state, r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'shake_off' }]);
    clean(r, 'shake_off quadruped (pinned)');
    let slide = 0, ylo = Infinity, yhi = -Infinity, turn = 0;
    const tips = ['hand.L', 'hand.R', 'toes.L', 'toes.R'].map((n) => state.bones.find((b) => b.name === n));
    sample(state, 'shake_off', r.duration, (W) => {
      turn = Math.max(turn, qang(W.get('chest').q));
      for (const b of tips) { const w = W.get(b.name), d = [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]]; const R = quatRot(w.q, d), p = [w.p[0] + R[0], w.p[1] + R[1], w.p[2] + R[2]]; slide = Math.max(slide, Math.hypot(p[0] - b.tail[0], p[2] - b.tail[2])); ylo = Math.min(ylo, p[1] - b.tail[1]); yhi = Math.max(yhi, p[1] - b.tail[1]); }
    }, 156);
    t.ok(turn > 8 && slide < 0.02 && ylo > -0.012 && yhi < 0.012, `shake_off quadruped: the body rolls (${turn.toFixed(0)} deg) and every paw stays put (slide ${(slide * 100).toFixed(1)} cm, height ${(ylo * 100).toFixed(1)}..${(yhi * 100).toFixed(1)} cm)`);
  }
  // splash into a walk: one splash per footfall (two per stride on a person, about half a loop apart); paws too
  {
    const { r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'splash', into: 'walk' }]);
    const st = (r.timeline || []).filter((l) => /^splash\d*_crown:/.test(l)).map((l) => Number(/, ([\d.]+)-/.exec(l)[1]));
    const gap = st.length === 2 ? Math.abs(st[0] - st[1]) : 0;
    t.ok(st.length === 2 && gap > 0.4 && gap < 0.7, `splash into walk: two footfalls per loop, ${gap.toFixed(2)} s apart (${JSON.stringify(st)})`);
    const q = run([...QW(), { op: 'gesture', kind: 'splash', into: 'walk' }]).r;
    t.ok((q.timeline || []).filter((l) => /^splash\d*_crown:/.test(l)).length === 4 && !q.warn, 'splash into a quadruped walk: all four paws splash');
  }
  // sweat and drool into a walk: fitted to the 1.1 s loop, no warning, no seam pop
  for (const kind of ['sweat', 'drool', 'soaked']) {
    for (const [base, nm] of [[rigs.humanoidWalk(), 'humanoid'], [QW(), 'quadruped']]) {
      if (kind === 'sweat' && nm === 'quadruped') continue;
      const { state, r } = run([...base, { op: 'gesture', kind, into: 'walk' }]);
      const pops = seamPop(state, 'walk');
      t.ok(!r.warn && closes(clipOf(state, 'walk')) && !pops.length, `${kind} into a ${nm} walk: no warning, closes, no pop ${JSON.stringify(r.warn || pops)}`);
    }
  }
  // sweat keeps clear of the eyes (hangs on the brow ridge above them)
  {
    const { state, r } = run([...rigs.humanoid(), { op: 'gesture', kind: 'sweat' }]);
    const eyes = state.shapes.filter((s) => s.bone === 'head' && /eye/.test(s.id)).map((s) => [s.center.offset, s.radius]);
    const head = state.bones.find((b) => b.name === 'head'), at5 = [head.head[0], head.head[1] + (head.tail[1] - head.head[1]) * 0.5, head.head[2]];
    let near = Infinity;
    sample(state, 'sweat', r.duration, (W) => { for (const b of r.addedBones) { const w = W.get(b); if (!w.s || w.s[1] < 0.3) continue; for (const [o, er] of eyes) near = Math.min(near, Math.hypot(w.p[0] - at5[0] - o[0], w.p[1] - at5[1] - o[1], w.p[2] - at5[2] - o[2]) - er); } }, 160);
    t.ok(near > 0.004, `sweat: no bead touches an eye (closest ${(near * 1000).toFixed(1)} mm)`);
  }
  // drool on a person lands ON the chest (no falling through the body)
  {
    const { state, r } = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'drool', into: 'idle' }]);
    let low = Infinity;
    sample(state, 'idle', r.duration, (W) => { for (const b of r.addedBones) if (/^drool_blob/.test(b) && visible(W.get(b))) low = Math.min(low, W.get(b).p[1]); }, 150);
    t.ok(low > 1.3, `drool on a person: the blob stops on the chest (lowest ${low.toFixed(3)} m), not at the floor`);
  }
  // leak from a plain bone ref: the hole is moved out to the barrel's skin
  {
    const { state, r } = run([...barrel(), { op: 'gesture', kind: 'leak', from: 'barrel@0.3' }]);
    let inside = 0, n = 0;
    sample(state, 'leak', r.duration, (W) => { for (const b of r.addedBones) if (/^leak_drop(_\d+)?$/.test(b) && visible(W.get(b))) { n++; if (Math.hypot(W.get(b).p[0], W.get(b).p[2]) < 0.3) inside++; } }, 40);
    t.ok((r.notes || []).some((x) => /moved it out/.test(x)) && n > 20 && inside < n * 0.05, `leak "barrel@0.3": squirts from the barrel's surface (${inside}/${n} drops inside it)`);
  }
  // fountain: lands on its basin's water by default; on a moving nozzle no ring pops at the seam
  {
    const { r } = run([...fountainBowl(), { op: 'gesture', kind: 'fountain' }]);
    t.ok((r.notes || []).some((x) => /water surface at y=0.220/.test(x)) && !r.warn, 'fountain: finds the basin water to land on');
    const m = run([...QW(), { op: 'gesture', kind: 'fountain', from: 'head.tail', mode: 'arc', into: 'walk' }]);
    t.ok(!m.r.warn && !seamPop(m.state, 'walk').length && !m.r.addedBones.some((b) => /fountain_arc/.test(b)), `fountain on a moving nozzle: drops only, no seam pop ${JSON.stringify(seamPop(m.state, 'walk'))}`);
  }
  // sneeze layered into idle: no warnings (the mist goes back); into a short walk: a hint to use base
  {
    const { state, r } = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'sneeze', into: 'idle' }]);
    t.ok(!r.warn && closes(clipOf(state, 'idle')), `sneeze into idle: no warnings, loop closes ${JSON.stringify(r.warn)}`);
    { const w = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'sneeze', into: 'walk' }]);
      t.ok(w.r.duration > 1.15 && Math.abs(w.r.duration / 1.1 - Math.round(w.r.duration / 1.1)) < 1e-6 && !w.r.warn && closes(clipOf(w.state, 'walk')), `sneeze into a 1.1 s walk: whole loops of it (${w.r.duration} s), clean ${JSON.stringify(w.r.warn)}`); }
  }
  // bubbles into a 1 s swim: they still rise a good way
  {
    const { state, r } = run([{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }, { op: 'gesture', kind: 'bubbles', into: 'swim' }]);
    let hi = 0;
    sample(state, 'swim', r.duration, (W) => { for (const b of r.addedBones) if (visible(W.get(b))) hi = Math.max(hi, W.get(b).p[1]); }, 60);
    t.ok(!r.warn && hi - 0.12 > 0.2, `bubbles into a 1 s swim: they rise ${(hi - 0.12).toFixed(2)} m`);
  }
  // pour: loops cleanly when asked (the puddle soaks away), refuses a clip too short to pour in
  {
    const { state, r } = run([...jugHolder(), { op: 'gesture', kind: 'pour', loop: true }]);
    const c = clipOf(state, 'pour'), pud = (x) => t.pose(state, 'pour', x).get('pour_puddle').s?.[0] ?? 1;
    t.ok(!r.warn && closes(c) && pud(c.duration - 0.001) < 0.02 && pud(c.duration * 0.6) > 0.5, 'pour loop:true: the puddle spreads, then soaks away before the loop');
    t.ok(qang(t.pose(state, 'pour', c.duration * 0.4).get('hand.R').q) > 8, 'pour: the wrist turns with the jug');
    { const w = run([...jugHolder(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'pour', into: 'walk' }]);
      t.ok(w.r.duration > 1.15 && Math.abs(w.r.duration / 1.1 - Math.round(w.r.duration / 1.1)) < 1e-6 && !w.r.warn && closes(clipOf(w.state, 'walk')), `pour into a 1.1 s walk: whole loops of it (${w.r.duration} s), clean ${JSON.stringify(w.r.warn)}`); }
  }
  // soaked: many drip points on a person, and wet footprints on a walk
  {
    const { r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'soaked', into: 'walk' }]);
    t.ok(r.addedBones.filter((b) => /^soaked(_\d+)?$/.test(b)).length >= 7 && r.addedBones.filter((b) => /^soaked_print/.test(b)).length === 2, `soaked: drips from 7+ points on a person and leaves wet prints (${r.addedBones.length} bones)`);
  }
  // boil goop: big lazy bubbles that stretch up before they burp
  {
    const { state, r } = run([...pot({ lid: false }), { op: 'gesture', kind: 'boil', heat: 'goop' }]);
    let tall = 0;
    sample(state, 'boil', r.duration, (W) => { for (const b of r.addedBones) if (/^boil_bubble/.test(b)) { const s = W.get(b).s; if (s && s[0] > 0.3) tall = Math.max(tall, s[1] / s[0]); } }, 150);
    t.ok(!r.warn && tall > 1.4 && closes(clipOf(state, 'boil')), `boil goop: bubbles stretch tall before they burp (${tall.toFixed(2)})`);
  }

  // ================================================================ snot_bubble
  {
    const ops = [...rigs.humanoidIdle(), { op: 'gesture', kind: 'snot_bubble', into: 'idle' }];
    const { state, r } = run(ops);
    clean(r, 'snot_bubble');
    const c = clipOf(state, 'idle'), D = c.duration;
    const sc = (x) => t.pose(state, 'idle', x).get('snot_bubble').s?.[0] ?? 1;
    let peak = 0, tPeak = 0; sample(state, 'idle', D, (W, x) => { const s = W.get('snot_bubble').s?.[0] ?? 0; if (s > peak) { peak = s; tPeak = x; } }, 180);
    const grow = [0.2, 0.45, 0.7].map((f) => sc(D * f * 0.76));
    t.ok(peak > 1 && sc(D - 0.02) < 0.01 && grow[2] > grow[0], `snot_bubble: swells over the breaths (${grow.map((x) => x.toFixed(2))}), peaks ${peak.toFixed(2)}, pops before the loop`);
    // the sniff: the head turns away from the plain idle's head just after the pop
    const ref = run(rigs.humanoidIdle()).state, rel = (x) => { const a = t.pose(state, 'idle', x).get('head').q, b = t.pose(ref, 'idle', x).get('head').q; return (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180) / Math.PI; };
    t.ok(r.addedBones.filter((b) => /^snot_drop/.test(b)).length >= 4 && closes(c), 'snot_bubble: it pops in a spray of droplets; loop closes');
    t.ok(rel(tPeak + 0.12) > 5 && rel(D - 0.01) < 0.5, `snot_bubble: a sniff (head jerks ${rel(tPeak + 0.12).toFixed(1)} deg) that settles back`);
    t.ok(!(await glbOk('snot_t', ops)), 'snot_bubble: GLB plays the solve');
    const dog = run([...rigs.quadruped(), { op: 'gesture', kind: 'snot_bubble' }]);
    const tip = dog.state.bones.find((b) => b.name === 'jaw').tail, P = dog.state.bones.find((b) => b.name === 'snot_bubble').head;
    t.ok(!dog.r.warn && Math.hypot(P[0] - tip[0], P[1] - tip[1], P[2] - tip[2]) < 0.06, 'snot_bubble on a dog: blows from the muzzle tip');
  }
  t.ok(/needs head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'snot_bubble' }]))), 'snot_bubble: helpful error without a head');

  // ================================================================ tears
  {
    const { state, r } = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'tears', into: 'idle' }]);
    clean(r, 'tears');
    let hi = -Infinity, lo = Infinity;
    sample(state, 'idle', r.duration, (W) => { for (const b of r.addedBones) if (/^tear(_\d+)?$/.test(b) && visible(W.get(b))) { hi = Math.max(hi, W.get(b).p[1]); lo = Math.min(lo, W.get(b).p[1]); } }, 150);
    t.ok(hi - lo > 0.1 && r.addedBones.filter((b) => /^tears_streak/.test(b)).length === 2, `tears: they run down both cheeks (${(hi - lo).toFixed(3)} m) over wet streaks`);
    t.ok(closes(clipOf(state, 'idle')) && !seamPop(state, 'idle').length, 'tears: loop closes, no pop');
    let sob = 0; sample(state, 'idle', r.duration, (W, x) => { sob = Math.max(sob, qang(W.get('chest').q)); }, 120);
    t.ok(sob > 1.5, `tears: the chest hitches in sobs (${sob.toFixed(1)} deg)`);
  }
  {
    const ops = [...rigs.humanoid(), { op: 'gesture', kind: 'tears', mode: 'waterfall' }];
    const { state, r } = run(ops);
    clean(r, 'tears waterfall');
    let low = Infinity, far = 0;
    sample(state, 'tears', r.duration, (W) => { for (const b of r.addedBones) if (/^tears_stream(_\d+)?$/.test(b) && visible(W.get(b))) { low = Math.min(low, W.get(b).p[1]); far = Math.max(far, W.get(b).p[2]); } }, 60);
    t.ok(low < 0.05 && far > 0.25 && r.addedBones.filter((b) => /^tears_puddle/.test(b)).length === 2 && closes(clipOf(state, 'tears')), `tears waterfall: two gushes arc out (${far.toFixed(2)} m) into two puddles`);
  }
  t.ok(/needs head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'tears' }]))), 'tears: helpful error without a head');

  // ================================================================ geyser
  {
    const ops = [{ op: 'gesture', kind: 'geyser' }];
    const { state, r } = run(ops);
    clean(r, 'geyser (no rig)');
    const c = clipOf(state, 'geyser'), D = c.duration;
    let top = 0, tTop = 0, rain = 0;
    sample(state, 'geyser', D, (W, x) => { const s = W.get('geyser_column').s; if (s && s[1] * 1.6 > top) { top = s[1] * 1.6; tTop = x; } for (const b of r.addedBones) if (/^geyser_drop(_\d+)?$/.test(b) && visible(W.get(b))) rain = Math.max(rain, Math.hypot(W.get(b).p[0], W.get(b).p[2])); }, 240);
    const quiet = (t.pose(state, 'geyser', D * 0.2).get('geyser_column').s?.[1] ?? 1);
    t.ok(top > 1.6 && top < 2 && tTop > D * 0.45 && quiet < 0.01, `geyser: quiet, then erupts past its height and settles (peak ${top.toFixed(2)} m at ${tTop.toFixed(2)} s)`);
    t.ok(rain > 0.4 && closes(c), `geyser: rains back round the vent (${rain.toFixed(2)} m out); loop closes`);
    t.ok(!(await glbOk('geyser_t', ops)), 'geyser: GLB plays the solve');
  }
  // ================================================================ review fixes (fountain jet, splash, bubbles, slosh, soaked)
  const solidsOf = (state, re) => state.solids.filter((s) => re.test(s.name)).map((s) => s.csg?.prim || s);
  const profR = (s) => Math.max(...s.profile.map((q) => q[0]));
  // fountain jet: a column that ends in a breaking head (not a cone widening to a flat cut-off top), an umbrella of
  // falling water all round, foam where it lands, and big enough ripples
  {
    const { state, r } = run([...fountainBowl(), { op: 'gesture', kind: 'fountain', height: 0.45 }]);
    const segs = solidsOf(state, /^fountain_column_seg/), widen = Math.max(...segs.map((s) => s.tipRadius)) / Math.min(...segs.map((s) => s.radius));
    const falls = r.addedBones.filter((b) => /^fountain_fall/.test(b)).length, blobs = solidsOf(state, /^fountain_crest_blob/).length;
    t.ok(!r.warn && widen < 1.5 && solidsOf(state, /^fountain_column_cap/).length === 1 && blobs >= 8, `fountain jet: the column swells only a little (${widen.toFixed(2)}x) and ends in a rounded head breaking into ${blobs} blobs`);
    t.ok(falls >= 8 && r.addedBones.some((b) => /^fountain_foam/.test(b)) && Math.min(...solidsOf(state, /^fountain_ring/).map(profR)) > 0.025, `fountain jet: an umbrella of ${falls} falling sheets, foam where it lands, ripples you can see`);
  }
  // splash: the crown's rim breaks into points with beads (not a smooth cup), the puddle is a thin irregular patch about
  // as wide as the crown (not a wide plate)
  {
    const { state, r } = run([{ op: 'add_bone', name: 'marker', head: [0, 0, -0.6], tail: [0, 0.3, -0.6] }, { op: 'gesture', kind: 'splash', at: [0, 0.002, 0], height: 0.18 }]);
    const crownR = profR(solidsOf(state, /^splash_crown(_\d+)?$/)[0]), pud = solidsOf(state, /^splash_puddle/), reach = Math.max(...pud.map((s) => profR(s) + Math.hypot(s.from[0], s.from[2])));
    const thick = Math.max(...pud.map((s) => s.to[1] - s.from[1]));
    t.ok(solidsOf(state, /^splash_crown_point(_\d+)?$/).length === 14 && solidsOf(state, /^splash_crown_bead/).length === 14, 'splash: the crown rim breaks into 14 points, each with a bead');
    t.ok(pud.length >= 4 && reach < crownR * 1.8 && thick < 0.002, `splash: the puddle is a thin (${(thick * 1000).toFixed(1)} mm) irregular patch reaching ${reach.toFixed(3)} m (crown rim ${crownR.toFixed(3)} m)`);
  }
  // splash into a walk in place: centred under the shoe as it lands, and it rides the ground sliding back with the
  // stance foot (stays round the shoe)
  {
    const { state, r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'splash', into: 'walk' }]);
    const c = clipOf(state, 'walk'), solo = (W, f) => { const b = state.bones.find((x) => x.name === f), w = W.get(f), tl = quatRot(w.q, [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]]); return [w.p[0] + tl[0] * 0.55, w.p[2] + tl[2] * 0.55]; };
    const st = (r.timeline || []).filter((l) => /^splash\d*_crown:/.test(l)).map((l) => [l.split('_')[0], Number(/, ([\d.]+)-/.exec(l)[1])]);
    let worst = 0;
    for (const [tag, t0] of st) {
      const ground = `${tag}_ground`, foot = () => { let best = null; for (const f of ['foot.L', 'foot.R']) { const W = t.pose(state, 'walk', t0 % c.duration), s = solo(W, f), g = W.get(ground).p, d = Math.hypot(s[0] - g[0], s[1] - g[2]); if (!best || d < best.d) best = { f, d }; } return best.f; };
      const f = foot();
      for (const dt of [0.01, 0.06, 0.1]) { const W = t.pose(state, 'walk', (t0 + dt) % c.duration), s = solo(W, f), g = W.get(ground).p; worst = Math.max(worst, Math.hypot(s[0] - g[0], s[1] - g[2])); }
    }
    t.ok(!(await glbOk('splash_walk_t', [...rigs.humanoidWalk(), { op: 'gesture', kind: 'splash', into: 'walk' }])), 'splash into a walk: GLB plays the riding ground');
    t.ok(st.length === 2 && worst < 0.06 && !r.warn && closes(c), `splash into a walk in place: the splash stays under the shoe as it lands and slides (worst ${(worst * 100).toFixed(1)} cm)`);
  }
  // bubbles: a steady stream (several on screen at once), see-through, with a glint
  {
    const { state, r } = run([{ op: 'new_skeleton', template: 'fish', flesh: true }, { op: 'procedural_clip', kind: 'swim' }, { op: 'gesture', kind: 'bubbles', base: 'swim', name: 'sb', duration: 3 }]);
    let tot = 0, least = Infinity, n = 0;
    sample(state, 'sb', r.duration, (W) => { let k = 0; for (const b of r.addedBones) { const s = W.get(b).s; if (s && s[1] > 0.2) k++; } tot += k; least = Math.min(least, k); n++; }, 60);
    const body = solidsOf(state, /^bubble(_\d+)?$/)[0], glints = state.solids.filter((s) => /^bubble_glint/.test(s.name)).length;
    t.ok(tot / n >= 5 && least >= 2, `bubbles: a steady stream (${(tot / n).toFixed(1)} on screen on average, never fewer than ${least})`);
    t.ok(state.solids.find((s) => /^bubble(_\d+)?$/.test(s.name)).opacity <= 0.35 && glints >= 2 * r.addedBones.length && body, 'bubbles: clear (see-through) with two glints, not chrome beads');
  }
  // slosh on its own: the bucket leans into the shove on its bottom edge (never through the floor), the liquid rides up
  // the wall in a crest and throws spray
  {
    const { state, r } = run([...bucket(), { op: 'gesture', kind: 'slosh' }]);
    const c = clipOf(state, 'slosh');
    let lean = 0, low = Infinity, crest = 0, spray = -Infinity;
    sample(state, 'slosh', c.duration, (W) => {
      const w = W.get('bucket'); lean = Math.max(lean, qang(w.q));
      for (let a = 0; a < 8; a++) { const e = [0.15 * Math.cos((a * Math.PI) / 4), 0, 0.15 * Math.sin((a * Math.PI) / 4)], q = quatRot(w.q, e); low = Math.min(low, w.p[1] + q[1]); }
      const cs = W.get('slosh_crest').s; if (cs) crest = Math.max(crest, cs[1]);
      for (const b of r.addedBones) if (/^slosh_drop(_\d+)?$/.test(b) && visible(W.get(b))) spray = Math.max(spray, W.get(b).p[1] - W.get('slosh_liquid').p[1]);
    }, 150);
    t.ok(!r.warn && lean > 4 && lean < 12 && low > -0.004, `slosh: the bucket leans into the shove (${lean.toFixed(1)} deg) on its bottom edge (lowest ${(low * 1000).toFixed(1)} mm)`);
    t.ok(crest > 0.3 && spray > 0.02 && closes(c), `slosh: a crest rides up the wall (${crest.toFixed(2)}) and spray leaps ${(spray * 100).toFixed(1)} cm`);
  }
  // slosh into a walk with the bucket in a hand: it hangs plumb from the hand and swings a little (not 40 degrees with
  // the arm), the grip stays in the hand, and it keeps clear of the leg
  {
    const { state, r } = run([...bucketCarrier(), { op: 'gesture', kind: 'slosh', into: 'walk' }]);
    const c = clipOf(state, 'walk'), bk = state.bones.find((b) => b.name === 'bucket'), hand = state.bones.find((b) => b.name === 'hand.R');
    const ax0 = [bk.tail[0] - bk.head[0], bk.tail[1] - bk.head[1], bk.tail[2] - bk.head[2]], L0 = Math.hypot(...ax0);
    let off = 0, slip = 0, legGap = Infinity;
    sample(state, 'walk', c.duration, (W) => {
      const w = W.get('bucket'), a = quatRot(w.q, ax0); off = Math.max(off, (Math.acos(Math.min(1, a[1] / L0)) * 180) / Math.PI);
      const hw = W.get('hand.R'), tip = quatRot(hw.q, [hand.tail[0] - hand.head[0], hand.tail[1] - hand.head[1], hand.tail[2] - hand.head[2]]), G = [hw.p[0] + tip[0], hw.p[1] + tip[1], hw.p[2] + tip[2]];
      const g = quatRot(w.q, [hand.tail[0] - bk.head[0], hand.tail[1] - bk.head[1], hand.tail[2] - bk.head[2]]); slip = Math.max(slip, Math.hypot(w.p[0] + g[0] - G[0], w.p[1] + g[1] - G[1], w.p[2] + g[2] - G[2]));
      legGap = Math.min(legGap, -(w.p[0] + a[0] / 2) - 0.11 - 0.146);
    }, 60);
    t.ok(!r.warn && off < 17 && slip < 0.005 && closes(c), `slosh into walk: the bucket hangs from the hand (at most ${off.toFixed(1)} deg off plumb, grip slips ${(slip * 1000).toFixed(1)} mm)`);
    t.ok(!(await glbOk('slosh_hang_t', [...bucketCarrier(), { op: 'gesture', kind: 'slosh', into: 'walk' }])), 'slosh into walk: GLB plays the hanging bucket');
    t.ok(legGap > 0.045, `slosh into walk: the hanging bucket's edge stays ${(legGap * 100).toFixed(1)} cm out from the leg's axis (clear of the leg)`);
    const rig = run([...bucketCarrier(), { op: 'gesture', kind: 'slosh', into: 'walk', hang: false }]);
    t.ok(!(rig.r.notes || []).some((x) => /hangs plumb/.test(x)) && (r.notes || []).some((x) => /hangs plumb/.test(x)), 'slosh into walk: hang:false leaves the bucket turning with the hand');
  }
  // soaked: the body itself looks wet (beads and rivulets on the skin), and the wet prints are dark shoe prints under the
  // shoe as it stands, trailing behind on a walk in place
  {
    const { state, r } = run([...rigs.humanoidWalk(), { op: 'gesture', kind: 'soaked', into: 'walk' }]);
    const beads = state.solids.filter((s) => /^soaked_bead/.test(s.name)).length, trails = state.solids.filter((s) => /^soaked_trail/.test(s.name)).length;
    t.ok(!r.warn && beads >= 150 && trails >= 30, `soaked: ${beads} beads and ${trails} rivulets on the skin`);
    const pr = state.solids.find((s) => /^soaked_print(_\d+)?$/.test(s.name)), [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(pr.color.slice(i, i + 2), 16) / 255);
    t.ok(0.2126 * cr + 0.7152 * cg + 0.0722 * cb < 0.12 && state.solids.some((s) => /^soaked_print_heel/.test(s.name)), `soaked: the prints are dark (${pr.color}) with a heel`);
    const c = clipOf(state, 'walk'), lines = (r.timeline || []).filter((l) => /^soaked_print(_\d+)?:/.test(l));
    let worst = 0, trail = 0;
    for (const l of lines) {
      const bn = l.split(':')[0], t0 = Number(/, ([\d.]+)-[\d.]+ {2}scale \[0\.72/.exec(l)[1]);
      for (const dt of [0.03, 0.1]) {
        const W = t.pose(state, 'walk', (t0 + dt) % c.duration), p = W.get(bn).p;
        let best = Infinity;
        for (const f of ['foot.L', 'foot.R']) { const b = state.bones.find((x) => x.name === f), w = W.get(f), tl = quatRot(w.q, [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]]); best = Math.min(best, Math.hypot(w.p[0] + tl[0] * 0.5 - p[0], w.p[2] + tl[2] * 0.5 - p[2])); }
        worst = Math.max(worst, best);
      }
      trail = Math.max(trail, Math.hypot(...['x', 'z'].map((_, i) => t.pose(state, 'walk', (t0 + 0.7) % c.duration).get(bn).p[i * 2] - t.pose(state, 'walk', (t0 + 0.05) % c.duration).get(bn).p[i * 2])));
    }
    t.ok(lines.length === 2 && worst < 0.05 && trail > 0.3, `soaked: each print lies under its shoe as it stands (worst ${(worst * 100).toFixed(1)} cm) and trails away behind (${trail.toFixed(2)} m)`);
  }
}
