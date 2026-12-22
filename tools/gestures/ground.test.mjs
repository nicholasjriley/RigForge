// ground family tests (node tools/gestures/run.mjs ground)
import { FAMILIES } from '../../core/gestures/index.js';
import { walk, dogTrot, ikBiped, cart } from './demos/ground.mjs';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, n) => state.clips.find((c) => c.name === n);
  const P = (state, clip, time, bone) => t.pose(state, clip, time).get(bone);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const qang = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))) * 57.2958;
  // a looping clip ends where it starts on every channel (first frame == last frame)
  const closes = (c) => ['keys', 'quats', 'moves', 'scales', 'morphs'].every((f) => Object.values(c[f] || {}).every((l) => {
    const a = l[0][1], b = l.at(-1)[1];
    return Array.isArray(a) ? a.every((x, i) => Math.abs(x - b[i]) < 2e-3) : Math.abs(a - b) < 2e-3;
  }));
  // what you SEE at the loop point matches: the body bones close channel by channel, and each family of effect lanes
  // (identical fx bones that take turns, e.g. print_foot_L, print_foot_L_2) shows the same set of visible poses at
  // t = 0 and t = D (lanes may swap at the seam: an effect older than one loop lives on another lane)
  // the loop point: every bone (body and effect) is where it started, so players that wrap or interpolate agree
  const seamless = (state, clip) => {
    const c = clipOf(state, clip), A = t.pose(state, clip, 0), Z = t.pose(state, clip, c.duration);
    for (const [b, w] of A) {
      const z = Z.get(b), ds = Math.max(...(w.s || [1, 1, 1]).map((x, i) => Math.abs(x - (z.s || [1, 1, 1])[i])));
      if (dist(w.p, z.p) > 2e-3 || ds > 2e-3 || (Math.min(...(w.s || [1])) > 1e-3 && qang(w.q, z.q) > 0.5)) return `${b} ends ${dist(w.p, z.p).toFixed(4)} m / scale ${ds.toFixed(3)} away`;
    }
    return '';
  };
  const visible = (w) => (w.s ? Math.min(...w.s) : 1) > 0.3;
  // a vector turned by a quaternion (where a bone's local axis points in the world)
  const qr = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x]; };
  const sample = (state, clip, n, fn) => { const c = clipOf(state, clip); for (let i = 0; i <= n; i++) { const tt = (c.duration * i) / n; fn(tt, t.pose(state, clip, tt)); } };

  // GLB plays the solve: positions exact (< 0.1 mm); rotations within 0.5 deg (tumbling clods read ~0.14 deg of float
  // noise on the GLB path, the same noise the acting family notes for plain rotate beats)
  const glbOk = async (name, ops) => { const r = await t.glbCheck(new t.Forge(name, { ops })); return r.every((g) => g.maxPosErr < 1e-4 && g.maxRotDeg < 0.5) ? '' : JSON.stringify(r.map((g) => [g.clip, g.maxPosErr, g.maxRotDeg, g.worst])); };
  const kinds = Object.keys(FAMILIES.ground);
  t.ok(kinds.length >= 10, `ground has ${kinds.length} kinds`);

  // ---- every walk-layer kind: defaults on the humanoid walk and the dog trot, no warnings, loop closes, length kept
  const layered = kinds.filter((k) => !['skid', 'stomp', 'burnout', 'tyre_tracks'].includes(k));
  for (const k of layered) for (const [rig, ops] of [['humanoid', walk()], ['dog', dogTrot()]]) {
    let res;
    try { res = run([...ops, { op: 'gesture', kind: k, into: 'walk' }]); } catch (e) { t.ok(false, `${k} on ${rig}: threw ${e.message}`); continue; }
    const { state, r } = res, c = clipOf(state, 'walk');
    t.ok(!r.warn, `${k} on ${rig}: no warnings ${JSON.stringify(r.warn)}`);
    const seam = seamless(state, 'walk');
    t.ok(c.loop !== false && !seam, `${k} on ${rig}: the loop is seamless ${seam}`);
    // (trail kinds lengthen the clip to whole loops of the walk so the trail can last: it plays the same)
    const base = rig === 'dog' ? 0.8 : 1.1, loops = c.duration / base;
    t.ok(Math.abs(loops - Math.round(loops)) < 1e-6 && (loops < 1.5 || ['footprints', 'snow_prints', 'mud_splat'].includes(k)), `${k} on ${rig}: keeps the walk's length or whole loops of it (${c.duration})`);
  }
  // ---- clear errors
  for (const k of layered) {
    const e = t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: k }]));
    t.ok(/into:"walk"/.test(e), `${k}: without a walk it says to layer into:"walk" (${e.slice(0, 90)})`);
  }
  t.ok(/feet param|no bone 'paw'/.test(t.err(() => replay([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk', feet: ['paw'] }]))), 'footprints: a missing foot names the bone and the rig');
  t.ok(/contacts param/.test(t.err(() => replay([{ op: 'add_bone', name: 'post', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: 'skid' }]))), 'skid: no wheels or feet says to name them with contacts');
  t.ok(/flesh/.test(t.err(() => replay([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'shoe_squash', into: 'walk', mode: 'flesh' }]))), 'shoe_squash mode flesh: a foot with no flesh says to add flesh (or use mode shoe)');
  t.ok(!run([{ op: 'new_skeleton', template: 'humanoid' }, { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'shoe_squash', into: 'walk' }]).r.warn, 'shoe_squash defaults (cartoon shoes) work on a rig with no flesh');

  // ---------------------------------------------------------------- footprints
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk' }]);
    t.ok(r.addedBones.some((b) => b.startsWith('print_foot_L')) && r.addedBones.some((b) => b.startsWith('print_foot_R')), 'footprints: prints for both feet');
    // each foot plants on its own print: when a print appears it is under the foot that made it, and it stays under
    // that foot while it carries the weight (the ground slides back with the planted foot)
    let worst = 0, n = 0;
    const c = clipOf(state, 'walk'), N = 66;
    for (const side of ['L', 'R']) for (const b of r.addedBones.filter((x) => x.startsWith(`print_foot_${side}`))) {
      let prev = 1; // (one already visible at 0 was made in the loop before)
      for (let i = 0; i <= N; i++) {
        const tt = (c.duration * i) / N, W = t.pose(state, 'walk', tt), w = W.get(b), s = w.s ? w.s[0] : 1;
        if (s > 0.5 && prev <= 0.5) for (const dt of [0, 0.1]) {
          const W2 = t.pose(state, 'walk', Math.min(c.duration, tt + dt)), f = W2.get(`foot.${side}`).p, to = W2.get(`toes.${side}`).p, pb = W2.get(b).p;
          worst = Math.max(worst, Math.hypot(pb[0] - (f[0] + to[0]) / 2, pb[2] - (f[2] + to[2]) / 2)); n++;
        }
        prev = s;
      }
    }
    t.ok(n >= 2 && worst < 0.12, `footprints: a print appears under the planting foot and stays under it (${n} checks, worst ${worst.toFixed(3)} m)`);
    // the treadmill: a print slides back (-z) as it ages, at about the stance speed
    const b = r.addedBones[0], vz = [];
    let pw = null;
    sample(state, 'walk', 33, (tt, W) => { const w = W.get(b); if (visible(w) && pw) vz.push((w.p[2] - pw.p[2]) * 30); pw = visible(w) ? w : null; });
    const mean = vz.reduce((x, y) => x + y, 0) / Math.max(1, vz.length);
    t.ok(vz.length > 5 && mean < -1, `footprints: prints trail behind on an in-place walk (${mean.toFixed(2)} m/s)`);
    t.ok(!(await t.glbExact('gx_prints_t', [...walk(), { op: 'gesture', kind: 'footprints', into: 'walk' }])), 'footprints: GLB plays the solve');
  }
  {
    // a travelling IK walk: a print never moves in the world while it is visible
    const { state, r } = run([...ikBiped(true), { op: 'gesture', kind: 'footprints', into: 'walk' }]);
    t.ok(!r.warn, `footprints on a travelling IK walk: clean ${JSON.stringify(r.warn)}`);
    let drift = 0;
    for (const b of r.addedBones) { let first = null; sample(state, 'walk', 30, (tt, W) => { const w = W.get(b); if (w.s && w.s[0] > 0.99) { if (!first) first = w.p; drift = Math.max(drift, dist(first, w.p)); } else first = null; }); }
    t.ok(drift < 0.004, `footprints: prints stay put in the world under root motion (drift ${drift.toFixed(4)} m)`);
    const scroll = run([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk', scroll: false }]);
    let d2 = 0; for (const b of scroll.r.addedBones) { let first = null; sample(scroll.state, 'walk', 30, (tt, W) => { const w = W.get(b); if (w.s && w.s[0] > 0.99) { if (!first) first = w.p; d2 = Math.max(d2, dist(first, w.p)); } else first = null; }); }
    t.ok(d2 < 0.004, `footprints scroll:false: prints stay where they were made (drift ${d2.toFixed(4)} m)`);
    const dog = run([...dogTrot(), { op: 'gesture', kind: 'footprints', into: 'walk' }]);
    t.ok(dog.r.addedBones.filter((b) => /hand|foot/.test(b)).length >= 4 && dog.r.addedParts.some((p) => /print_toe/.test(p)), 'footprints on the dog: four paws, paw prints with toe beans');
  }

  // ---------------------------------------------------------------- shoe_squash
  {
    // mode flesh: blend shapes on the feet
    const ops = [...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk', mode: 'flesh' }];
    const { state } = run(ops);
    const c = clipOf(state, 'walk'), sq = c.morphs?.['squash_foot.L'] || [], st = c.morphs?.['stretch_foot.L'] || [];
    t.ok(sq.length && st.length && Math.max(...sq.map((k) => k[1])) > 0.9 && Math.max(...st.map((k) => k[1])) > 0.75, `shoe_squash flesh: the foot squashes on landing and stretches at push-off (morph weights ${Math.max(...sq.map((k) => k[1]))} / ${Math.max(...st.map((k) => k[1]))})`);
    if (sq.length && st.length) {
      const tSq = sq.reduce((a, k) => (k[1] > a[1] ? k : a))[0], tSt = st.reduce((a, k) => (k[1] > a[1] ? k : a))[0];
      t.ok(((tSt - tSq + 1.1) % 1.1) > 0.1 && ((tSt - tSq + 1.1) % 1.1) < 0.85 * 1.1, `shoe_squash flesh: the stretch comes after the squash, at push-off (the end of a ~60% stance) (${tSq} -> ${tSt})`);
      // the squash is held while the foot carries the weight: weight >= 0.5 for 0.1 s or more (it used to fade at once)
      const held = sq.filter((k) => k[1] >= 0.5).length * (1 / 30);
      t.ok(held >= 0.1, `shoe_squash flesh: the squash is held through the stance (${held.toFixed(2)} s)`);
    }
    // the pad that spreads the foot is about twice the foot's width (it was 1.45x and low: invisible at full body)
    const pad = state.morphs.find((m) => m.name === 'squash_foot.L')?.edits.find((e) => e.add)?.add, foot = state.shapes.find((x) => x.id === 'flesh:foot.L');
    t.ok(pad && pad.radii[0] > 1.9 * Math.max(...[].concat(foot.radius)), `shoe_squash flesh: the pad spreads the foot to ~2x its width (${pad && (pad.radii[0] / Math.max(...[].concat(foot.radius))).toFixed(2)}x)`);
    t.ok(state.morphs.some((m) => m.name === 'squash_foot.R'), 'shoe_squash flesh: both feet get blend shapes');
    t.ok(!(await t.glbExact('gx_squash_t', ops)), 'shoe_squash flesh: GLB plays the solve (morph weights)');
    // the default: cartoon shoes, smooth flesh (rigid shapes in their own fine group), that flatten hard and stretch
    const shoeOps = [...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk' }], shoe = run(shoeOps);
    let lo = 9, hi = 0, wide = 0; sample(shoe.state, 'walk', 66, (tt, W) => { const s = W.get('shoe_foot_L').s || [1, 1, 1]; lo = Math.min(lo, s[1]); hi = Math.max(hi, s[2]); wide = Math.max(wide, s[0]); });
    t.ok(lo < 0.65 && wide > 1.4 && hi > 1.2, `shoe_squash (default shoe): the cartoon shoe flattens (${lo.toFixed(2)}), spreads (${wide.toFixed(2)}) and stretches long (${hi.toFixed(2)})`);
    const sh = shoe.state.shapes.filter((x) => x.group === 'shoe_foot_L');
    t.ok(sh.length >= 8 && sh.every((x) => x.rigid && x.bone === 'shoe_foot_L') && sh.some((x) => x.color === '#f4f0e8') && shoe.state.settings.groupDetail?.shoe_foot_L < 0.01, `shoe_squash: the shoe is smooth flesh on the shoe bone, with white laces, in its own fine group (${sh.length} shapes)`);
    t.ok(!(await glbOk('gx_shoe_t', shoeOps)), 'shoe_squash (shoe): GLB plays the solve');
  }

  // ---------------------------------------------------------------- dust_puff
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'dust_puff', into: 'walk' }]);
    let top = -1, spread = 0;
    sample(state, 'walk', 33, (tt, W) => { for (const b of r.addedBones) { const w = W.get(b); if (!visible(w)) continue; top = Math.max(top, w.p[1]); spread = Math.max(spread, Math.abs(w.p[0])); } });
    t.ok(top > 0.03 && spread > 0.2, `dust_puff: the puffs rise (${top.toFixed(3)} m) and roll out sideways (${spread.toFixed(2)} m from the middle)`);
  }

  // ---------------------------------------------------------------- mud_splat
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'mud_splat', into: 'walk' }]);
    const clods = r.addedBones.filter((b) => /^clod_foot/.test(b)), splats = r.addedBones.filter((b) => /^clod_splat/.test(b));
    let top = -1, flat = 9, spl = 0, lo = 9, hi = 0;
    sample(state, 'walk', 66, (tt, W) => {
      for (const b of clods) { const w = W.get(b); if (!w.s || Math.max(...w.s) < 0.3) continue; top = Math.max(top, w.p[1]); if (w.p[1] < 0.035) flat = Math.min(flat, w.s[1] / w.s[0]); }
      for (const b of splats) { const w = W.get(b); if (w.s && w.s[0] > 0.9) spl++; }
    });
    for (const b of clods) { const sh = state.shapes.filter((x) => x.bone === b); lo = Math.min(lo, sh.length); }
    for (const b of clods) hi = Math.max(hi, state.shapes.find((x) => x.bone === b)?.radii?.[0] || 0);
    t.ok(top > 0.12, `mud_splat: clods fly up (${top.toFixed(3)} m)`);
    t.ok(flat < 0.5, `mud_splat: clods land flattened in a splat (y/x ${flat.toFixed(2)})`);
    t.ok(clods.length >= 12 && lo >= 3 && state.shapes.filter((x) => clods.includes(x.bone)).every((x) => x.rigid && /^blob_/.test(x.group)), `mud_splat: ${clods.length} clods, each a smooth wet blob of blended lumps (not faceted spheres)`);
    t.ok(splats.length === clods.length && spl > 0 && r.addedParts.some((p) => /clod_fleck/.test(p)), `mud_splat: each clod slaps a flat splat with flecks onto the ground where it lands (${spl} samples spread)`);
    t.ok(r.addedParts.some((p) => /^mud_ground/.test(p)) && r.addedParts.some((p) => /^print/.test(p)), 'mud_splat: wet mud underfoot and muddy prints by default');
    const bare = run([...walk(), { op: 'gesture', kind: 'mud_splat', into: 'walk', prints: false, field: false }]);
    t.ok(!bare.r.addedParts.some((p) => /^mud_ground|^print/.test(p)) && Math.abs(clipOf(bare.state, 'walk').duration - 1.1) < 1e-6, 'mud_splat prints:false field:false: clods only, on one loop of the walk');
    t.ok(!(await glbOk('gx_mud_t', [...walk(), { op: 'gesture', kind: 'mud_splat', into: 'walk' }])), 'mud_splat: GLB plays the solve (positions exact)');
  }

  // ---------------------------------------------------------------- splash_step
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'splash_step', into: 'walk' }]);
    let top = -1, ring = 0;
    sample(state, 'walk', 66, (tt, W) => { for (const b of r.addedBones) { const w = W.get(b); if (/drop/.test(b) && w.s && w.s[1] > 0.5) top = Math.max(top, w.p[1]); if (/ring/.test(b) && w.s) ring = Math.max(ring, w.s[0]); } });
    t.ok(top > 0.06, `splash_step: droplets jump (${top.toFixed(3)} m)`);
    t.ok(ring > 2.5, `splash_step: ripples spread (x${ring.toFixed(1)})`);
    t.ok(r.addedParts.some((p) => /^puddle/.test(p)), 'splash_step: a puddle under the walker');
  }

  // ---------------------------------------------------------------- snow_prints
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'snow_prints', into: 'walk' }]);
    t.ok(r.addedParts.some((p) => /^snowfield/.test(p)) && r.addedParts.some((p) => /^print/.test(p)) && state.shapes.some((x) => /^snowchunk/.test(x.bone)) && r.addedParts.some((p) => /powder/.test(p)), 'snow_prints: snowfield, prints, powder and chunks');
    // the snowfield stands clear of the floor grid (it z-fought with it) and slopes down at its edge
    const field = state.solids.find((x) => /^snowfield/.test(x.name)), ys = field.csg.prim.points.map((q) => q[1]);
    t.ok(field.csg.prim.kind === 'hull' && Math.max(...ys) >= 0.01 && Math.min(...ys) < 0, `snow_prints: the snowfield is a solid ${Math.max(...ys).toFixed(3)} m over the floor, sloping down under it at the edge`);
    // the prints stay on the surface all their life (they used to sink into the field as they aged and vanish), so the
    // trail is a line of steps: at the busiest moment 4+ prints show
    const prints = r.addedBones.filter((b) => /^print_/.test(b)), top = Math.max(...ys);
    let under = 0, most = 0;
    sample(state, 'walk', 99, (tt, W) => { let n = 0; for (const b of prints) { const w = W.get(b); if (!visible(w)) continue; n++; if (w.p[1] < top - 1e-4) under++; } most = Math.max(most, n); });
    t.ok(!under && most >= 4, `snow_prints: prints stay on the snow (${under} samples under it) and the trail holds ${most} at once`);
    t.ok(r.addedParts.some((p) => /^print_wall/.test(p)), 'snow_prints: each print has a shaded inner wall inside its raised white rim');
  }

  // ---------------------------------------------------------------- thud
  {
    const drop = (w) => { const { state } = run([...walk(), { op: 'gesture', kind: 'thud', into: 'walk', weight: w }]); const base = run(walk()).state; let d = 0; sample(state, 'walk', 66, (tt, W) => { d = Math.max(d, t.pose(base, 'walk', tt).get('chest').p[1] - W.get('chest').p[1]); }); return d; };
    const d1 = drop(1), d2 = drop(2);
    t.ok(d1 > 0.01 && d2 > d1 * 1.5, `thud: the torso drops on each footfall, more for a heavier walker (${d1.toFixed(3)} / ${d2.toFixed(3)} m)`);
    const base = run(walk()).state, { state } = run([...walk(), { op: 'gesture', kind: 'thud', into: 'walk', weight: 2 }]);
    let foot = 0; sample(state, 'walk', 33, (tt, W) => { foot = Math.max(foot, dist(W.get('toes.L').p, t.pose(base, 'walk', tt).get('toes.L').p)); });
    t.ok(foot < 1e-4, `thud: the planted feet do not move (${foot.toExponential(1)} m)`);
    const cr = run([...walk(), { op: 'gesture', kind: 'thud', into: 'walk', cracks: true }]);
    t.ok(cr.r.addedParts.some((p) => /crack/.test(p)), 'thud cracks:true: the ground cracks');
  }

  // ---------------------------------------------------------------- grass_step
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'grass_step', into: 'walk' }]);
    let bent = 0;
    sample(state, 'walk', 66, (tt, W) => { for (const b of r.addedBones) { const w = W.get(b); if (visible(w)) bent = Math.max(bent, qang(w.q, [0, 0, 0, 1])); } });
    t.ok(bent > 45, `grass_step: trodden tufts bend flat (${bent.toFixed(0)} deg)`);
  }

  // ---------------------------------------------------------------- sink
  {
    const base = run(walk()).state, { state, r } = run([...walk(), { op: 'gesture', kind: 'sink', into: 'walk' }]);
    let deep = 0; sample(state, 'walk', 66, (tt, W) => { deep = Math.max(deep, t.pose(base, 'walk', tt).get('toes.L').p[1] - W.get('toes.L').p[1]); });
    t.ok(deep > 0.035, `sink: the foot sinks into the mud (${deep.toFixed(3)} m)`);
    t.ok(r.addedParts.some((p) => /^mud(_\d+)?$/.test(p)) && r.addedParts.some((p) => /mud_strand/.test(p)), 'sink: a mud patch and a strand');
    const ik = run([...ikBiped(false), { op: 'gesture', kind: 'sink', into: 'walk' }]);
    t.ok(!ik.r.warn && ik.r.notes.some((n) => /IK targets/.test(n)), `sink on IK legs: moves the IK targets ${JSON.stringify(ik.r.warn)}`);
  }

  // ---------------------------------------------------------------- skid
  {
    const ops = [...cart(), { op: 'gesture', kind: 'skid' }];
    const { state, r } = run(ops);
    t.ok(!r.warn && clipOf(state, 'skid').loop === false, `skid on a cart: a clean one-shot ${JSON.stringify(r.warn)}`);
    const c = clipOf(state, 'skid'), spin = c.keys['wheel_f.L'], mark = c.scales[r.addedBones.find((b) => /skid_mark/.test(b))];
    const lockAt = spin.findIndex(([, v], i) => i > 0 && Math.abs(v - spin[i - 1][1]) < 1e-6);
    t.ok(lockAt > 0 && Math.abs(spin.at(-1)[1] - spin[lockAt][1]) < 3, 'skid: the wheels roll, then lock (hold their angle, give or take a shudder)');
    t.ok(mark[0][1][2] < 0.01 && mark.at(-1)[1][2] > 0.99, 'skid: the skid mark lays down from nothing to its full length');
    let pitch = 0; sample(state, 'skid', 48, (tt, W) => { pitch = Math.max(pitch, qang(W.get('body').q, [0, 0, 0, 1])); });
    t.ok(pitch > 2 && qang(P(state, 'skid', c.duration, 'body').q, [0, 0, 0, 1]) < 0.5, `skid: the body pitches (${pitch.toFixed(1)} deg) and settles`);
    t.ok(!(await t.glbExact('gx_skid_t', ops)), 'skid: GLB plays the solve');
    const feet = run([...rigs.humanoid(), { op: 'gesture', kind: 'skid' }]);
    t.ok(!feet.r.warn && feet.r.notes.some((n) => /feet/.test(n)), `skid on feet: clean ${JSON.stringify(feet.r.warn)}`);
  }

  // ---------------------------------------------------------------- stomp
  {
    const ops = [...rigs.humanoid(), { op: 'gesture', kind: 'stomp' }];
    const { state, r } = run(ops), c = clipOf(state, 'stomp');
    t.ok(!r.warn && c.loop === false, `stomp: a clean one-shot ${JSON.stringify(r.warn)}`);
    let knee = 0, kneeT = 0; sample(state, 'stomp', 54, (tt, W) => { const y = W.get('lowerLeg.R').p[1]; if (y > knee) { knee = y; kneeT = tt; } });
    const end = P(state, 'stomp', c.duration, 'foot.R').p, bind = state.bones.find((b) => b.name === 'foot.R').head;
    t.ok(knee > 0.65 && kneeT < 0.6, `stomp: the knee winds up high (${knee.toFixed(2)} m at ${kneeT.toFixed(2)} s)`);
    t.ok(dist(end, bind) < 0.01, `stomp: the foot comes back down where it stood (${dist(end, bind).toFixed(4)} m)`);
    let ring = 0; sample(state, 'stomp', 54, (tt, W) => { const w = W.get(r.addedBones.find((b) => /stomp_ring/.test(b))); if (w.s) ring = Math.max(ring, w.s[0]); });
    t.ok(ring > 3 && r.addedParts.some((p) => /stomp_crack/.test(p)), `stomp: a shock ring (x${ring.toFixed(1)}) and cracks`);
    const dog = run([...rigs.quadruped(), { op: 'gesture', kind: 'stomp' }]);
    t.ok(!dog.r.warn, `stomp on the dog: clean ${JSON.stringify(dog.r.warn)}`);
    t.ok(/foot param/.test(t.err(() => replay([{ op: 'add_bone', name: 'post', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: 'stomp' }]))), 'stomp: no foot says to name it');
  }

  // ---------------------------------------------------------------- burnout
  {
    const ops = [...cart(), { op: 'gesture', kind: 'burnout' }];
    const { state, r } = run(ops), c = clipOf(state, 'burnout');
    t.ok(!r.warn && c.loop !== false, `burnout: clean, loops ${JSON.stringify(r.warn)}`);
    t.ok(!seamless(state, 'burnout'), `burnout: seamless loop ${seamless(state, 'burnout')}`);
    const rear = c.keys['wheel_r.L'], front = c.keys['wheel_f.L'];
    t.ok(rear && Math.abs(rear.at(-1)[1] - rear[0][1]) >= 360 && (!front || Math.abs(front.at(-1)[1] - front[0][1]) < 1), 'burnout: the rear wheels spin, the front ones do not');
    let back = 0; sample(state, 'burnout', 48, (tt, W) => { for (const b of r.addedBones.filter((x) => /spray/.test(x))) { const w = W.get(b); if (visible(w)) back = Math.min(back, w.p[2]); } });
    t.ok(back < -0.9, `burnout: dirt sprays out behind (${back.toFixed(2)} m)`);
    // the wheels stay on the ground while the body squats and shakes (the old squat lifted the front tyres 3-4 cm)
    const W0 = t.pose(state, 'burnout', 0);
    let wheelMove = 0, nose = 0; sample(state, 'burnout', 96, (tt, W) => { for (const w of ['wheel_f.L', 'wheel_f.R', 'wheel_r.L', 'wheel_r.R']) wheelMove = Math.max(wheelMove, dist(W.get(w).p, state.bones.find((b) => b.name === w).head)); nose = Math.max(nose, qr(W.get('body').q, [0, 0, 0.6])[1]); });
    t.ok(wheelMove < 1e-3 && nose > 0.02 && W0, `burnout: the wheels stay put (${(wheelMove * 1000).toFixed(2)} mm) while the body squats and shakes`);
    const spray = r.addedBones.filter((x) => /^spray/.test(x));
    t.ok(spray.length >= 60, `burnout: a dense rooster tail (${spray.length} bits a loop)`);
    t.ok(/wheels param/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'burnout' }]))), 'burnout: no wheels says to name them');
    t.ok(!(await glbOk('gx_burnout_t', ops)), 'burnout: GLB plays the solve (positions exact)');
  }

  // ================================================================ review fixes (round 2)
  const fxVisibleAt = (state, clip, tt) => { const W = t.pose(state, clip, tt); return state.bones.filter((b) => b.fx && (W.get(b.name).s ? Math.min(...W.get(b.name).s) : 1) > 0.05).map((b) => b.name); };
  // ---- a clip with no steps: every walk-reading kind says so instead of inventing contacts
  for (const k of layered) {
    const e = t.err(() => replay([...rigs.humanoidIdle(), { op: 'gesture', kind: k, into: 'idle' }]));
    t.ok(/no steps/.test(e) && /walk/.test(e), `${k} into an idle: says the clip has no steps (${e.slice(0, 80)})`);
  }
  // ---- readSteps: the loop length of a procedural walk is read from the clip (the whole-loops warning fires)
  {
    const { r } = run([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk', duration: 2.0 }]);
    t.ok((r.warn || []).some((w) => /not a whole number of 'walk' loops \(1.1 s\)/.test(w) && /2\.2/.test(w)), `footprints duration 2.0 on a 1.1 s walk: warns with the right loop (${JSON.stringify(r.warn)})`);
  }
  // ---- footprints: with no duration the clip grows to whole loops, so a real trail of prints stays on the ground
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk' }]);
    const c = clipOf(state, 'walk');
    let most = 0; sample(state, 'walk', 44, (tt, W) => { most = Math.max(most, r.addedBones.filter((b) => visible(W.get(b))).length); });
    t.ok(Math.abs(c.duration - 2.2) < 1e-6 && most >= 3 && r.notes.some((n) => /2 loops/.test(n)), `footprints: the trail holds ${most} prints at once on a ${c.duration} s clip (2 walk loops)`);
    const one = run([...walk(), { op: 'gesture', kind: 'footprints', into: 'walk', duration: 1.1 }]);
    t.ok(clipOf(one.state, 'walk').duration === 1.1 && !one.r.warn, 'footprints duration 1.1: keeps one loop when asked');
  }
  // ---- thud cracks: the crack star appears under the foot that landed (it used to sit 1.8 m behind)
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'thud', into: 'walk', weight: 2, cracks: true }]);
    const c = clipOf(state, 'walk'), N = 66;
    let worst = 0, n = 0;
    for (const b of r.addedBones.filter((x) => /thud_crack/.test(x))) {
      let prev = 1;
      for (let i = 0; i <= N; i++) {
        const tt = (c.duration * i) / N, W = t.pose(state, 'walk', tt), w = W.get(b), s = w.s ? w.s[0] : 1;
        if (s > 0.5 && prev <= 0.5) { worst = Math.max(worst, Math.min(...['L', 'R'].map((side) => { const f = W.get(`foot.${side}`).p, to = W.get(`toes.${side}`).p; return Math.hypot(w.p[0] - (f[0] + to[0]) / 2, w.p[2] - (f[2] + to[2]) / 2); }))); n++; }
        prev = s;
      }
    }
    t.ok(n >= 1 && worst < 0.2, `thud cracks: each crack appears under the landing foot (${n} cracks, worst ${worst.toFixed(3)} m)`);
  }
  // ---- stomp: a one-shot that starts clean (no leftover ring, dust or pebbles at t = 0), at speed 1 and 2
  for (const sp of [1, 2]) {
    const { state, r } = run([...rigs.humanoid(), { op: 'gesture', kind: 'stomp', speed: sp }]);
    const vis = fxVisibleAt(state, 'stomp', 0), end = fxVisibleAt(state, 'stomp', clipOf(state, 'stomp').duration);
    t.ok(!vis.length && !r.warn, `stomp speed ${sp}: nothing on screen at t=0 (${vis.slice(0, 4)})`);
    t.ok(!end.length, `stomp speed ${sp}: the effects are over by the end (${end.slice(0, 4)})`);
  }
  t.ok(/one-shot/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'stomp', loop: true }]))), 'stomp loop:true: says it is a one-shot');
  // ---- stomp on four legs: the other three paws stay planted (no rearing up), the head acts the wind-up
  {
    const { state, r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'stomp' }]);
    const bind = new Map(state.bones.map((b) => [b.name, b.head]));
    let worst = 0; sample(state, 'stomp', 54, (tt, W) => { for (const b of ['hand.L', 'hand.R', 'foot.L']) worst = Math.max(worst, dist(W.get(b).p, bind.get(b))); });
    let knee = 0; sample(state, 'stomp', 54, (tt, W) => { knee = Math.max(knee, W.get('foot.R').p[1] - bind.get('foot.R')[1]); });
    t.ok(worst < 0.01, `stomp on a quadruped: the other three paws stay put (${worst.toFixed(4)} m)`);
    t.ok(knee > 0.05 && r.notes.some((n) => /three paws/.test(n)), `stomp on a quadruped: the hind paw still winds up (${knee.toFixed(3)} m)`);
  }
  // ---- skid: fits any clip length, refuses loops, travels, braces, and stands on four paws
  {
    const sp2 = run([...cart(), { op: 'gesture', kind: 'skid', speed: 2 }]);
    t.ok(clipOf(sp2.state, 'skid').duration === 1.2, 'skid speed 2: fits a 1.2 s clip (no beat outside the clip)');
    const idle = run([...cart(), { op: 'beat_clip', name: 'idle', duration: 1, beats: [{ bone: 'body', rotate: [0, 0, 0], at: [0, 1] }] }, { op: 'gesture', kind: 'skid', into: 'idle' }]);
    t.ok(!idle.r.warn && clipOf(idle.state, 'idle').loop === false, `skid into a 1 s idle: fits, a clean one-shot ${JSON.stringify(idle.r.warn)}`);
    const short = t.err(() => replay([...cart(), { op: 'gesture', kind: 'skid', duration: 0.5 }]));
    t.ok(/needs at least/.test(short) && /duration/.test(short), `skid in 0.5 s: says how long it needs (${short.slice(0, 80)})`);
    t.ok(/one-shot/.test(t.err(() => replay([...cart(), { op: 'gesture', kind: 'skid', loop: true }]))), 'skid loop:true: says it is a one-shot (burnout loops)');
    // travel: the cart comes in and stops beyond where it locked; the marks stay put in the world
    const { state, r } = run([...cart(), { op: 'gesture', kind: 'skid' }]);
    const c = clipOf(state, 'skid'), z0 = P(state, 'skid', 0, 'root').p[2], z1 = P(state, 'skid', c.duration, 'root').p[2];
    const mark = r.addedBones.find((b) => /skid_mark/.test(b));
    let drift = 0; const m0 = P(state, 'skid', 0, mark).p; sample(state, 'skid', 24, (tt, W) => { drift = Math.max(drift, dist(W.get(mark).p, m0)); });
    t.ok(z1 - z0 > 1 && drift < 1e-4, `skid travel: the cart moves ${(z1 - z0).toFixed(2)} m, the marks stay put (${drift.toExponential(1)} m)`);
    // feet: the hips drop into a brace, the knees bend, and the soles stay on the ground
    const feet = run([...rigs.humanoid(), { op: 'gesture', kind: 'skid' }]);
    let lowH = 9, footY = 0, knee = 0;
    const bind = new Map(feet.state.bones.map((b) => [b.name, b.head]));
    sample(feet.state, 'skid', 48, (tt, W) => { lowH = Math.min(lowH, W.get('hips').p[1]); for (const s of ['L', 'R']) { footY = Math.max(footY, Math.abs(W.get(`foot.${s}`).p[1] - bind.get(`foot.${s}`)[1])); knee = Math.max(knee, W.get(`lowerLeg.${s}`).p[2] - W.get('hips').p[2]); } });
    t.ok(bind.get('hips')[1] - lowH > 0.06 && footY < 0.012 && knee > 0.03, `skid on feet: hips drop ${(bind.get('hips')[1] - lowH).toFixed(3)} m, knees forward ${knee.toFixed(3)} m, ankles within ${footY.toFixed(4)} m of the floor height`);
    const dog = run([...rigs.quadruped(), { op: 'gesture', kind: 'skid' }]);
    const dbind = new Map(dog.state.bones.map((b) => [b.name, b.head]));
    let paws = 0; sample(dog.state, 'skid', 48, (tt, W) => { for (const b of ['hand.L', 'hand.R', 'foot.L', 'foot.R']) paws = Math.max(paws, Math.abs(W.get(b).p[1] - dbind.get(b)[1])); });
    t.ok(!dog.r.warn && dog.r.notes.some((n) => /four paws/.test(n)) && paws < 0.005, `skid on a quadruped: four paws slide, none lifts (${paws.toFixed(4)} m) ${JSON.stringify(dog.r.warn)}`);
  }
  // ---- sink on IK legs: the knee never flips between baked keys (the targets stay inside the leg's reach)
  {
    const ops = [...ikBiped(false), { op: 'gesture', kind: 'sink', into: 'walk' }];
    const g = await t.glbCheck(new t.Forge('gx_sink_ik_t', { ops }));
    t.ok(g.every((x) => x.maxPosErr < 1e-4 && x.betweenKeysRotDeg < 5), `sink on IK legs: GLB exact, between keys ${g.map((x) => x.betweenKeysRotDeg.toFixed(2))} deg (was 87.6)`);
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'sink', into: 'walk' }]);
    const base = run(walk()).state;
    let drop = 0; sample(state, 'walk', 44, (tt, W) => { drop = Math.max(drop, t.pose(base, 'walk', tt).get('hips').p[1] - W.get('hips').p[1]); });
    let strand = 0; const sb = r.addedBones.find((b) => /^mud_strand/.test(b)); sample(state, 'walk', 66, (tt, W) => { const w = W.get(sb); if (w.s) strand = Math.max(strand, w.s[1] * 0.1); });
    t.ok(drop > 0.04 && strand > 0.12, `sink: the walker settles into the mud (${drop.toFixed(3)} m) and the strand stretches ${strand.toFixed(2)} m before it snaps`);
    // the strand is pulled UP from the hole (it used to run from the dragging toe, flat along the mud)
    let rise = 0; sample(state, 'walk', 66, (tt, W) => { const w = W.get(sb); if (w.s && w.s[0] > 0.2) rise = Math.max(rise, w.p[1] + qr(w.q, [0, 0.1 * w.s[1], 0])[1] - w.p[1]); });
    t.ok(rise > 0.06, `sink: the strand rises ${rise.toFixed(3)} m above the hole`);
    // the mud is one solid that reaches under the floor (a sunk foot is never seen below it) with its edges sloping
    // down to the floor (no hard raised board edge); the holes are dark pits, no tread lines
    const mud = state.solids.find((x) => /^mud(_\d+)?$/.test(x.name)), my = mud.csg.prim.points.map((q) => q[1]);
    t.ok(mud.csg.prim.kind === 'hull' && Math.min(...my) < -0.015 && Math.max(...my) > 0.02, `sink: the mud is a solid from ${Math.min(...my).toFixed(3)} to ${Math.max(...my).toFixed(3)} m, sloping at the edge`);
    t.ok(r.addedParts.some((p) => /^print_deep/.test(p)) && !r.addedParts.some((p) => /^print_tread/.test(p)) && r.addedParts.filter((p) => /^mud_patch/.test(p)).length >= 10, 'sink: holes are dark pits (no tread), and wet patches ride over the mud');
  }
  // ---- shoe_squash: the cartoon shoe tucks the toes in
  {
    const { state } = run([...walk(), { op: 'gesture', kind: 'shoe_squash', into: 'walk', mode: 'shoe' }]);
    const c = clipOf(state, 'walk');
    t.ok(state.morphs.some((m) => /^shoe_in_foot.L/.test(m.name)) && c.morphs['shoe_in_foot.L'].every((k) => k[1] === 1), 'shoe_squash mode shoe: a held blend shape tucks the toes inside the shoe');
  }
  // ---- grass_step: a full meadow; the trodden tufts stand at full height when the foot lands
  {
    const { state, r } = run([...walk(), { op: 'gesture', kind: 'grass_step', into: 'walk' }]);
    let least = 99; sample(state, 'walk', 33, (tt, W) => { least = Math.min(least, r.addedBones.filter((b) => /^grass/.test(b) && visible(W.get(b))).length); });
    t.ok(least >= 25, `grass_step: at least ${least} tufts stand on the strip at any moment`);
    const ik = run([...ikBiped(true), { op: 'gesture', kind: 'grass_step', into: 'walk' }]);
    t.ok(!ik.r.warn, `grass_step on a travelling IK walk: clean ${JSON.stringify(ik.r.warn)}`);
  }
  // ================================================================ new kinds
  // ---- tyre_tracks
  {
    const ops = [...cart(), { op: 'gesture', kind: 'tyre_tracks' }];
    const { state, r } = run(ops), c = clipOf(state, 'tyre_tracks');
    t.ok(!r.warn && c.loop !== false && !seamless(state, 'tyre_tracks'), `tyre_tracks on a cart: clean, seamless loop ${JSON.stringify(r.warn)} ${seamless(state, 'tyre_tracks')}`);
    const k = c.keys['wheel_r.L'], turns = (k.at(-1)[1] - k[0][1]) / 360;
    t.ok(Math.abs(turns) >= 1 && Math.abs(turns - Math.round(turns)) < 1e-3, `tyre_tracks: the wheels roll whole turns per loop (${turns.toFixed(3)})`);
    // the blocks slide back at the ground speed and tile the trail without gaps
    const tb = r.addedBones.filter((b) => /^track_wheel_r_L/.test(b));
    const speed = +r.notes[0].match(/at ([\d.]+) m\/s/)[1];
    let vz = []; for (const b of tb.slice(0, 3)) { let pw = null; sample(state, 'tyre_tracks', 32, (tt, W) => { const w = W.get(b); if (visible(w) && pw) vz.push((w.p[2] - pw.p[2]) * 32 / c.duration); pw = visible(w) ? w : null; }); }
    const mean = vz.sort((a, b) => a - b)[vz.length >> 1]; // (median: a block that is laid anew jumps forward once)
    t.ok(Math.abs(mean + speed) < 0.1 * speed, `tyre_tracks: the track slides back at the ground speed (${mean.toFixed(2)} vs ${speed})`);
    let gap = 0; sample(state, 'tyre_tracks', 16, (tt, W) => { const zs = tb.map((b) => W.get(b)).filter((w) => w.s && Math.min(...w.s) > 0.95).map((w) => w.p[2]).sort((a, b) => a - b); for (let i = 1; i < zs.length; i++) gap = Math.max(gap, zs[i] - zs[i - 1]); });
    const pitch = speed * c.duration / tb.length;
    t.ok(gap < pitch * 1.1, `tyre_tracks: the blocks tile the trail (largest step ${gap.toFixed(3)} m, pitch ${pitch.toFixed(3)} m)`);
    t.ok(/wheels param/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'tyre_tracks' }]))), 'tyre_tracks: no wheels says to name them');
    // into a clip that already rolls the wheels: keeps that roll and reads the speed from it
    const roll = run([...cart(), { op: 'beat_clip', name: 'drive', duration: 1.6, beats: ['wheel_f.L', 'wheel_f.R', 'wheel_r.L', 'wheel_r.R'].map((w) => ({ bone: w, value: 720, at: [0, 1.6], ease: 'linear' })) }, { op: 'gesture', kind: 'tyre_tracks', into: 'drive' }]);
    t.ok(roll.r.notes[0].includes("read from 'drive'") && Math.abs(+roll.r.notes[0].match(/at ([\d.]+) m\/s/)[1] - (2 * 2 * Math.PI * 0.16) / 1.6) < 0.02, `tyre_tracks into a drive: speed read from the wheels (${roll.r.notes[0].slice(0, 120)})`);
    t.ok(!(await glbOk('gx_tracks_t', ops)), 'tyre_tracks: GLB plays the solve');
  }
  // ---- leaf_kick
  {
    const ops = [...walk(), { op: 'gesture', kind: 'leaf_kick', into: 'walk' }];
    const { state, r } = run(ops), c = clipOf(state, 'walk');
    const kicked = r.addedBones.filter((b) => /^leaf(_\d+)?$/.test(b)).slice(0, 6);
    let top = 0, topT = 0, landT = 0, b0 = kicked[0];
    const N = 110; let up = false;
    for (let i = 0; i <= N; i++) { const tt = (c.duration * i) / N, w = t.pose(state, 'walk', tt).get(b0); if (visible(w) && w.p[1] > top) { top = w.p[1]; topT = tt; up = true; } }
    const gy = 0.012; // the leaf earth's surface (it stands clear of the floor grid)
    for (let i = 0; i <= 2 * N; i++) { const tt = topT + (c.duration * i) / N, w = t.pose(state, 'walk', tt % c.duration).get(b0); if (w.p[1] < gy + 0.004) { landT = tt; break; } }
    const freeFall = Math.sqrt((2 * (top - gy)) / 9.81);
    t.ok(top > 0.3, `leaf_kick: a kicked leaf flips up ${top.toFixed(3)} m`);
    t.ok(landT - topT > 1.6 * freeFall, `leaf_kick: it flutters down slowly (${(landT - topT).toFixed(2)} s vs ${freeFall.toFixed(2)} s free fall)`);
    let flat = 0; sample(state, 'walk', 66, (tt, W) => { for (const b of kicked) { const w = W.get(b); if (visible(w) && w.p[1] < gy + 0.002) flat = Math.max(flat, qang(w.q, [0, 0, 0, 1])); } });
    t.ok(flat < 3, `leaf_kick: kicked leaves lie flat once landed (${flat.toFixed(2)} deg)`);
    t.ok(r.addedBones.filter((b) => /^leaf/.test(b)).length >= 70, 'leaf_kick: a carpet of fallen leaves');
    // the kick goes forward: the leaf flies out ahead of where the toe kicked it, relative to the walker (the old kick
    // left at lift-off behind the body and drifted back with the ground)
    let ahead = -9; const w0 = t.pose(state, 'walk', topT).get(b0); ahead = w0.p[2];
    t.ok(ahead > -0.05, `leaf_kick: at the top of its flight the leaf is beside or ahead of the walker (z ${ahead.toFixed(2)} m)`);
    // no litter leaf lies off the strip's edge
    const earth = state.solids.find((x) => /^leaf_earth/.test(x.name)), ex = Math.max(...earth.csg.prim.points.filter((q) => q[1] > 0.005).map((q) => Math.abs(q[0])));
    const litter = r.addedBones.filter((b) => /^leaf/.test(b) && !/earth/.test(b)).slice(10);
    let off = 0; sample(state, 'walk', 22, (tt, W) => { for (const b of litter) { const w = W.get(b); if (visible(w) && Math.abs(w.p[0]) > ex) off++; } });
    t.ok(!off, `leaf_kick: the litter stays on the leaf earth (${off} off the edge)`);
    t.ok(!(await glbOk('gx_leaves_t', ops)), 'leaf_kick: GLB plays the solve');
  }
  // ---- sticky_step
  {
    const len3 = (goo) => { const { state, r } = run([...walk(), { op: 'gesture', kind: 'sticky_step', into: 'walk', goo }]); let m = 0; for (const b of r.addedBones.filter((x) => /goo_strand/.test(x))) sample(state, 'walk', 66, (tt, W) => { const w = W.get(b); if (w.s) m = Math.max(m, w.s[1] * 0.1); }); return { m, state, r }; };
    const gum = len3('gum'), tar = len3('tar');
    t.ok(gum.m > 0.15 && tar.m < gum.m, `sticky_step: strands stretch and snap (gum ${gum.m.toFixed(2)} m, tar ${tar.m.toFixed(2)} m)`);
    t.ok(gum.r.addedParts.some((p) => /goo_splat/.test(p)), 'sticky_step: glossy splats where the feet land');
    // the splat lies under the part of the sole that touches (it sat behind the toe), and the strands rise from it to
    // the sole (they ran flat along the floor)
    const sl = len3('slime'), splat = sl.r.addedBones.find((b) => /^goo_foot_L/.test(b)), st = sl.r.addedBones.find((b) => /^goo_strand/.test(b));
    let gap = 9, rise = 0;
    sample(sl.state, 'walk', 66, (tt, W) => {
      const w = W.get(splat); if (!w.s || w.s[0] < 0.95) return;
      const toe = W.get('toes.L').p; if (toe[1] < 0.03) gap = Math.min(gap, Math.hypot(toe[0] - w.p[0], toe[2] - w.p[2]));
    });
    sample(sl.state, 'walk', 66, (tt, W) => { const w = W.get(st); if (w.s && w.s[0] > 0.2) rise = Math.max(rise, qr(w.q, [0, 0.1 * w.s[1], 0])[1]); });
    t.ok(gap < 0.08 && rise > 0.1, `sticky_step: the splat is under the planted toes (${gap.toFixed(3)} m) and the strands rise ${rise.toFixed(3)} m to the sole`);
    t.ok(!(await glbOk('gx_sticky_t', [...walk(), { op: 'gesture', kind: 'sticky_step', into: 'walk' }])), 'sticky_step: GLB plays the solve');
  }
  t.ok(!(await glbOk('gx_grass_t', [...walk(), { op: 'gesture', kind: 'grass_step', into: 'walk' }])), 'grass_step: GLB plays the solve');
}
