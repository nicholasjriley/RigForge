// organic family tests (node tools/gestures/run.mjs organic)
import { FAMILIES } from '../../core/gestures/index.js';
import { blobRig, wormRig, fernRig, flowerRig, mushroomRig, frogRig, jellyfishRig } from './demos/organic.mjs';

export default async function (t) {
  const { replay, rigs } = t;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const qang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) / (Math.PI / 180);
  const human = () => [{ op: 'new_skeleton', template: 'humanoid', flesh: true }];
  const quad = () => [{ op: 'new_skeleton', template: 'quadruped', flesh: true }];
  const snake = () => [{ op: 'new_skeleton', template: 'serpent', flesh: true }];
  const octo = () => [{ op: 'new_skeleton', template: 'tentacled', flesh: true }];
  const bird = () => [{ op: 'new_skeleton', template: 'bird', flesh: true }];
  const clipOf = (st, n) => st.clips.find((c) => c.name === n);
  const run = (ops) => { const r = replay(ops); return { st: r.state, rep: r.results.at(-1), all: r.results }; };
  // sample a clip: [{t, W}]
  const samples = (st, n, N = 60) => { const c = clipOf(st, n); return Array.from({ length: N + 1 }, (_, i) => { const tt = (c.duration * i) / N; return { t: tt, W: t.pose(st, n, tt) }; }); };
  const sc = (W, b) => W.get(b).s || [1, 1, 1];
  // the clip loops closed: every bone's position, rotation and scale match at 0 and D
  const closes = (st, n) => {
    const c = clipOf(st, n), a = t.pose(st, n, 0), z = t.pose(st, n, c.duration);
    let worst = 0, wb = '';
    for (const [b, w] of a) {
      const e = Math.max(dist(w.p, z.get(b).p), qang(w.q, z.get(b).q) * 0.001, ...sc(a, b).map((v, k) => Math.abs(v - sc(z, b)[k]) * 0.01));
      if (e > worst) { worst = e; wb = b; }
    }
    return worst < 0.002 ? '' : `${wb} off by ${worst.toFixed(4)}`;
  };
  const noWarn = (rep) => !rep.warn;
  const rot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x]; };
  const tailAt = (st, W, n) => { const bb = st.bones.find((x) => x.name === n), w = W.get(n), d = rot(w.q, bb.tail.map((v, i) => v - bb.head[i])); return w.p.map((v, i) => v + d[i]); };
  const stip = (st, W, n) => { const bb = st.bones.find((x) => x.name === n), w = W.get(n), s = w.s || [1, 1, 1], d = rot(w.q, bb.tail.map((v, i) => (v - bb.head[i]) * s[i])); return w.p.map((v, i) => v + d[i]); };
  // GLB playback equals the solve: positions exact; rotations within float32 noise (quaternions near identity on long chains read ~0.1 deg with no child moving)
  const glbClose = async (name, ops) => { const r = await t.glbCheck(new t.Forge(name, { ops })); return r.every((g) => g.maxPosErr < 1e-4 && g.maxRotDeg < 0.25) ? '' : JSON.stringify(r.map((g) => [g.clip, g.maxPosErr, g.maxRotDeg])); };

  const kinds = Object.keys(FAMILIES.organic);
  t.ok(kinds.length >= 14, `organic has ${kinds.length} kinds`);
  for (const k of kinds) { const d = FAMILIES.organic[k]; t.ok(d.summary && d.example && d.example.kind === k && d.params, `${k}: summary, params and example`); }

  // every kind: its example's params on its own rig, no warnings, loops close when looping
  const home = { squash_hop: blobRig, jiggle: blobRig, wobble: blobRig, breathe: human, heartbeat: human, blink: human, tail_swish: quad, slither: snake,
    peristalsis: wormRig, tentacle_curl: octo, unfurl: fernRig, sway: flowerRig, bloom: flowerRig, spore_puff: mushroomRig, gulp: bird, tongue_flick: snake,
    croak: frogRig, wilt: flowerRig, jellyfish_pulse: jellyfishRig };
  for (const k of kinds) {
    const rig = home[k];
    t.ok(!!rig, `${k}: has a home rig in the test`);
    if (!rig) continue;
    for (const ops of [[{ op: 'gesture', kind: k }], [{ ...FAMILIES.organic[k].example, name: `${k}_ex` }]]) {
      let r;
      try { r = run([...rig(), ...ops]); } catch (e) { t.ok(false, `${k}: threw ${e.message}`); continue; }
      t.ok(noWarn(r.rep), `${k}: no warnings ${JSON.stringify(r.rep.warn)}`);
      const c = clipOf(r.st, r.rep.clip);
      if (c.loop !== false) { const e = closes(r.st, r.rep.clip); t.ok(!e, `${k}: loop closes (${e})`); }
      t.ok(!JSON.stringify(r.rep.timeline).includes('NaN'), `${k}: timeline has no NaN times`);
    }
  }
  // speed / amount / duration stress: no throw, no warning, loops close
  for (const k of kinds) for (const extra of [{ speed: 2 }, { amount: 0.4 }, { amount: 2 }, { duration: 1.3 }]) {
    try {
      const r = run([...home[k](), { op: 'gesture', kind: k, ...extra }]);
      const c = clipOf(r.st, r.rep.clip);
      t.ok(noWarn(r.rep) && (c.loop === false || !closes(r.st, r.rep.clip)), `${k} ${JSON.stringify(extra)}: clean (${JSON.stringify(r.rep.warn)} ${c.loop !== false ? closes(r.st, r.rep.clip) : ''})`);
    } catch (e) { t.ok(false, `${k} ${JSON.stringify(extra)}: threw ${e.message}`); }
  }

  // ---------------------------------------------------------------- squash_hop
  {
    const { st } = run([...blobRig(), { op: 'gesture', kind: 'squash_hop' }]);
    const S = samples(st, 'squash_hop', 120);
    const top = Math.max(...S.map((x) => x.W.get('blob').p[1])), minSy = Math.min(...S.map((x) => sc(x.W, 'blob')[1])), maxSy = Math.max(...S.map((x) => sc(x.W, 'blob')[1]));
    t.ok(top > 0.25 && top < 0.5, `squash_hop: hops about 0.36 m (top ${top.toFixed(3)})`);
    t.ok(minSy < 0.7 && maxSy > 1.25, `squash_hop: squashes (${minSy.toFixed(2)}) and stretches (${maxSy.toFixed(2)})`);
    // squashed while on the ground before take-off, stretched in the air
    const pre = S.filter((x) => x.t < 0.3), air = S.filter((x) => x.W.get('blob').p[1] > 0.1);
    t.ok(pre.some((x) => sc(x.W, 'blob')[1] < 0.8) && pre.every((x) => x.W.get('blob').p[1] < 1e-3), 'squash_hop: anticipation squash on the ground');
    t.ok(air.some((x) => sc(x.W, 'blob')[1] > 1.15), 'squash_hop: stretched in the air');
    // volume is kept near 1 through the squash
    t.ok(S.every((x) => { const v = sc(x.W, 'blob'); return v[0] * v[1] * v[2] > 0.85 && v[0] * v[1] * v[2] < 1.2; }), 'squash_hop: volume kept');
    t.ok(/squishy leaf bone/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'squash_hop' }]))), 'squash_hop: humanoid has no leaf body -> clear error');
    t.ok(/only a leaf bone can squash/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'squash_hop', bone: 'spine' }]))), 'squash_hop: non-leaf bone -> leaf error');
    t.ok(/did you mean 'blob'/.test(t.err(() => replay([...blobRig(), { op: 'gesture', kind: 'squash_hop', bone: 'blobb' }]))), 'squash_hop: typo hint');
    t.ok(!(await t.glbExact('org_hop', [...blobRig(), { op: 'gesture', kind: 'squash_hop' }])), 'squash_hop: GLB plays the solve');
    for (const extra of [{ amount: 0 }, { height: 0.005 }, { height: 0.01, amount: 0.3 }]) {
      try { const r2 = run([...blobRig(), { op: 'gesture', kind: 'squash_hop', ...extra }]); t.ok(noWarn(r2.rep) && !closes(r2.st, 'squash_hop'), `squash_hop ${JSON.stringify(extra)}: clean`); } catch (e) { t.ok(false, `squash_hop ${JSON.stringify(extra)}: threw ${e.message}`); }
    }
    const z0 = run([...blobRig(), { op: 'gesture', kind: 'squash_hop', amount: 0 }]);
    t.ok(samples(z0.st, 'squash_hop', 40).every((x) => Math.abs(sc(x.W, 'blob')[1] - 1) < 1e-6 && x.W.get('blob').p[1] < 1e-6), 'squash_hop amount 0: holds still');
  }
  // ---------------------------------------------------------------- jiggle / wobble
  {
    const { st } = run([...blobRig(), { op: 'gesture', kind: 'jiggle', count: 1 }]);
    const S = samples(st, 'jiggle', 120);
    let flips = 0; for (let i = 1; i < S.length; i++) if (Math.sign(sc(S[i].W, 'blob')[1] - 1) !== Math.sign(sc(S[i - 1].W, 'blob')[1] - 1)) flips++;
    t.ok(flips >= 5, `jiggle: quivers after the bump (${flips} crossings)`);
    const early = Math.max(...S.filter((x) => x.t > 0.3 && x.t < 0.6).map((x) => Math.abs(sc(x.W, 'blob')[1] - 1)));
    const late = Math.max(...S.filter((x) => x.t > 1.0).map((x) => Math.abs(sc(x.W, 'blob')[1] - 1)));
    t.ok(late < early * 0.5, `jiggle: settles (early ${early.toFixed(3)}, late ${late.toFixed(3)})`);
    const h = run([...human(), { op: 'gesture', kind: 'jiggle' }]);
    t.ok(h.st.bones.some((b) => b.name === 'belly' && b.parent === 'spine') && h.st.shapes.find((s) => s.id === 'belly').bone === 'belly' && /belly/.test(h.rep.notes?.join(' ')), 'jiggle: humanoid gets a belly bone that owns the belly shape');
    const HS = samples(h.st, 'jiggle', 120), bz = HS.map((x) => x.W.get('belly').p[2]), bsq = Math.min(...HS.map((x) => sc(x.W, 'belly')[1]));
    t.ok(Math.max(...bz) - bz[0] > 0.015 && bsq < 0.8, `jiggle (humanoid): the made belly bounces out ${((Math.max(...bz) - bz[0]) * 100).toFixed(1)} cm and squashes to ${bsq.toFixed(2)}`);
    t.ok(/leave bone out: a leaf belly bone is made/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'jiggle', bone: 'bellly' }]))), 'jiggle: a wrong bone on the humanoid -> says it can be left out');
    const w = run([...blobRig(), { op: 'gesture', kind: 'wobble' }]);
    const W = samples(w.st, 'wobble', 60);
    const vols = W.map((x) => { const v = sc(x.W, 'blob'); return v[0] * v[1] * v[2]; }), sys = W.map((x) => sc(x.W, 'blob')[1]);
    t.ok(Math.max(...sys) - Math.min(...sys) > 0.08 && vols.every((v) => v > 0.9 && v < 1.12), `wobble: squashes ${(Math.max(...sys) - Math.min(...sys)).toFixed(3)} with the volume kept`);
  }
  // ---------------------------------------------------------------- breathe
  {
    const r = run([...human(), { op: 'gesture', kind: 'breathe' }, { op: 'gesture', kind: 'breathe', style: 'heavy', name: 'heavy' }]);
    const chestTurn = (n) => Math.max(...samples(r.st, n, 60).map((x) => qang(x.W.get('chest').q, t.pose(r.st, n, 0).get('chest').q)));
    const calm = chestTurn('breathe'), heavy = chestTurn('heavy');
    t.ok(calm > 1.5 && heavy > calm * 1.6, `breathe: chest rises (calm ${calm.toFixed(1)} deg, heavy ${heavy.toFixed(1)} deg)`);
    // the head stays more level than the chest
    const S = samples(r.st, 'heavy', 60), b0 = t.pose(r.st, 'heavy', 0);
    const headTurn = Math.max(...S.map((x) => qang(x.W.get('head').q, b0.get('head').q)));
    t.ok(headTurn < heavy * 0.6, `breathe: head stays level (${headTurn.toFixed(1)} vs chest ${heavy.toFixed(1)})`);
    const sh = Math.max(...S.map((x) => x.W.get('upperArm.L').p[1] - b0.get('upperArm.L').p[1]));
    t.ok(sh > 0.003, `breathe: shoulders lift (${(sh * 1000).toFixed(1)} mm)`);
    const p = run([...quad(), { op: 'gesture', kind: 'breathe', style: 'pant' }]);
    const jawOpen = qang(t.pose(p.st, 'breathe', 0).get('jaw').q, t.pose(p.st, 'breathe', 0).get('jaw').q) + qang(t.pose(p.st, 'breathe', 1).get('jaw').q, [0, 0, 0, 1]);
    t.ok(jawOpen > 8, `breathe pant: the dog's mouth is open (${jawOpen.toFixed(1)} deg)`);
    const tg = samples(p.st, 'breathe', 30).map((x) => sc(x.W, 'tongue_fx')[0]);
    t.ok(tg.every((v) => Math.abs(v - 12) < 1e-6), 'breathe pant: the tongue is out the whole loop (hidden at bind)');
    // a lying body breathes with its sides: the paws (no IK) stay exactly put, and a snake's tail stays on the floor
    for (const style of ['calm', 'heavy', 'pant']) {
      const q = run([...quad(), { op: 'gesture', kind: 'breathe', style }]), Q = samples(q.st, 'breathe', 48);
      const slide = Math.max(...['hand.L', 'hand.R', 'foot.L', 'foot.R'].map((b) => Math.max(...Q.map((x) => dist(tailAt(q.st, x.W, b), tailAt(q.st, Q[0].W, b))))));
      const sw = Math.max(...Q.map((x) => sc(x.W, 'ribs')[0]));
      t.ok(slide < 5e-3 && sw > 1.02 && noWarn(q.rep), `breathe ${style} (quadruped): the ribs swell (${sw.toFixed(3)}) and the paws stay put (${(slide * 1000).toFixed(1)} mm)`);
    }
    const sn = run([...snake(), { op: 'gesture', kind: 'breathe' }]), SN = samples(sn.st, 'breathe', 48);
    const tailMove = Math.max(...SN.map((x) => dist(x.W.get('spine_12').p, SN[0].W.get('spine_12').p)));
    t.ok(tailMove < 1e-3 && sn.st.bones.some((b) => b.name === 'ribs'), `breathe (serpent): the forebody swells, the tail stays on the ground (${(tailMove * 1000).toFixed(1)} mm)`);
    // the panting tongue starts inside the muzzle and hangs out past the chin
    const pq = run([...quad(), { op: 'gesture', kind: 'breathe', style: 'pant' }]), tb = pq.st.bones.find((b) => b.name === 'tongue_fx'), jb = pq.st.bones.find((b) => b.name === 'jaw');
    const tsol = pq.st.solids.find((x) => x.name === 'pant_tongue'), lowY = Math.min(...tsol.csg.prim.points.map((q) => tb.head[1] + (q[1] - tb.head[1]) * 12));
    t.ok(tb.head[1] < pq.st.bones.find((b) => b.name === 'head').tail[1] - 0.02 && lowY < jb.tail[1] - 0.03, `breathe pant: the tongue comes out of the mouth (root y ${tb.head[1].toFixed(3)}) and hangs below the chin (${lowY.toFixed(3)} < ${jb.tail[1].toFixed(3)})`);
    const bl = run([...blobRig(), { op: 'gesture', kind: 'breathe' }]);
    t.ok(Math.max(...samples(bl.st, 'breathe', 40).map((x) => sc(x.W, 'blob')[2])) > 1.03, 'breathe: a blob swells');
    const wk = run([...human(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'breathe', style: 'heavy', into: 'walk' }]);
    t.ok(noWarn(wk.rep) && !closes(wk.st, 'walk'), 'breathe: into walk, clean loop');
    t.ok(/needs a chest/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'breathe' }]))), 'breathe: no chest -> clear error');
    // layered onto a short clip, body kinds take whole loops of it and stay clean
    for (const k of ['breathe', 'heartbeat', 'blink', 'jiggle', 'gulp']) {
      const L = run([...human(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: k, into: 'walk' }]);
      const c = clipOf(L.st, 'walk'), n = c.duration / 1.1;
      t.ok(noWarn(L.rep) && Math.abs(n - Math.round(n)) < 1e-6 && !closes(L.st, 'walk'), `${k} into walk: ${n.toFixed(2)} whole walk loops, clean (${closes(L.st, 'walk')})`);
    }
    t.ok(Math.abs(clipOf(run([...human(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'breathe', into: 'walk' }]).st, 'walk').duration - 3.3) < 1e-6, 'breathe into walk: a calm breath gets 3 walk loops');
  }
  // ---------------------------------------------------------------- heartbeat
  {
    const r = run([...human(), { op: 'gesture', kind: 'heartbeat', show: true, bpm: 60, duration: 2 }]);
    const S = samples(r.st, 'heartbeat', 200), b0 = t.pose(r.st, 'heartbeat', 0);
    const ang = S.map((x) => qang(x.W.get('chest').q, b0.get('chest').q));
    let peaks = 0; for (let i = 1; i < ang.length - 1; i++) if (ang[i] > ang[i - 1] && ang[i] >= ang[i + 1] && ang[i] > 0.4) peaks++;
    t.ok(peaks === 4, `heartbeat: lub-DUB twice in 2 s at 60 bpm (${peaks} thumps)`);
    const hs = S.map((x) => sc(x.W, 'heart_fx')[0]);
    t.ok(Math.min(...hs) >= 9.4 && Math.max(...hs) > 13, `heartbeat: the cartoon heart shows and pumps (${Math.min(...hs).toFixed(1)}..${Math.max(...hs).toFixed(1)} x its hidden size)`);
    const front = Math.max(...S.map((x) => x.W.get('heart_fx').p[2]));
    t.ok(front > 0.12, `heartbeat: the heart sits out in front of the chest (z ${front.toFixed(3)})`);
    t.ok(r.st.bones.find((b) => b.name === 'heart_fx').control, 'heartbeat: the hidden heart bone takes no skin');
    t.ok(!(await t.glbExact('org_heart', [...human(), { op: 'gesture', kind: 'heartbeat', show: true }])), 'heartbeat: GLB plays the solve');
    // on a quadruped the heart pounds out of the flank, outside the chest flesh (0.12 m to the side); the paws stay put
    const q = run([...quad(), { op: 'gesture', kind: 'heartbeat', show: true }]), Q = samples(q.st, 'heartbeat', 60);
    const hx = Math.min(...Q.map((x) => x.W.get('heart_fx').p[0]));
    t.ok(hx < -0.14, `heartbeat (quadruped): the heart shows outside the flank (x ${hx.toFixed(3)})`);
    const pawSlide = Math.max(...Q.map((x) => dist(tailAt(q.st, x.W, 'hand.L'), tailAt(q.st, Q[0].W, 'hand.L'))));
    t.ok(pawSlide < 1e-3 && noWarn(q.rep), `heartbeat (quadruped): the chest thumps without swinging the legs (${(pawSlide * 1000).toFixed(2)} mm)`);
    t.ok(/leave heart out/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'heartbeat', heart: 'hart' }]))), 'heartbeat: unknown heart bone -> says it can be left out');
  }
  // ---------------------------------------------------------------- blink
  {
    const r = run([...human(), { op: 'gesture', kind: 'blink' }]);
    const S = samples(r.st, 'blink', 360);
    const lid = r.st.bones.find((b) => /^lid_eye\.L/.test(b.name))?.name;
    t.ok(!!lid && /eyelids/.test(r.rep.notes?.join(' ')), 'blink: humanoid gets eyelids');
    let shut = 0; for (let i = 1; i < S.length; i++) if (sc(S[i].W, lid)[1] > 15 && sc(S[i - 1].W, lid)[1] <= 15) shut++;
    t.ok(shut === 3, `blink: count 2 = a blink and a double blink (${shut} closes)`);
    t.ok(sc(S[0].W, lid)[1] === 1 && sc(S.at(-1).W, lid)[1] === 1, 'blink: eyes open (lids hidden) at the loop point');
    const b = run([...blobRig(), { op: 'gesture', kind: 'blink' }, { op: 'gesture', kind: 'squash_hop' }]);
    t.ok(noWarn(b.rep) && b.st.bones.filter((x) => /^lid_/.test(x.name)).every((x) => x.parent == null), 'blink: on a blob the lids ride it from world space, so the blob can still squash');
    const m = run([...human(), { op: 'add_morph', name: 'blink', edits: [{ ids: ['eye.L', 'eye.R'], scale: 0.2 }] }, { op: 'gesture', kind: 'blink' }]);
    t.ok(clipOf(m.st, 'blink').morphs?.blink && !m.st.bones.some((x) => /^lid_/.test(x.name)), 'blink: drives a blink morph when the rig has one');
    t.ok(/needs eyes/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'blink' }]))), 'blink: no eyes -> clear error');
    t.ok(/no morph 'wink'/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'blink', morph: 'wink' }]))), 'blink: unknown morph -> clear error');
    t.ok(!(await t.glbExact('org_blink', [...blobRig(), { op: 'gesture', kind: 'blink' }])), 'blink: GLB plays the solve');
    // speed makes the blinks come more often, not shorter: a blink stays a blink, not a flicker
    const fast = run([...human(), { op: 'gesture', kind: 'blink', speed: 2 }]), FS = samples(fast.st, 'blink', 360);
    const shutT = (SS) => { let best = 0, cur = 0; for (let i = 1; i < SS.length; i++) { if (sc(SS[i].W, lid)[1] > 10) { cur += SS[i].t - SS[i - 1].t; best = Math.max(best, cur); } else cur = 0; } return best; };
    t.ok(shutT(FS) > shutT(S) * 0.8, `blink: speed 2 keeps the blink's own length (${(shutT(FS) * 1000).toFixed(0)} vs ${(shutT(S) * 1000).toFixed(0)} ms mostly shut)`);
    t.ok(/leave eyes out/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'blink', eyes: ['eye.l'] }]))), 'blink: a wrong eye bone -> says it can be left out');
  }
  // ---------------------------------------------------------------- tails, snakes, worms, tentacles
  {
    const r = run([...quad(), { op: 'gesture', kind: 'tail_swish' }, { op: 'gesture', kind: 'tail_swish', style: 'wag', name: 'wag', duration: 2.4 }]);
    const tipX = (n) => samples(r.st, n, 120).map((x) => x.W.get('tail_4').p[0]);
    const sw = tipX('tail_swish'), wg = tipX('wag');
    const range = (a) => Math.max(...a) - Math.min(...a), cross0 = (a) => a.filter((v, i) => i && Math.sign(v) !== Math.sign(a[i - 1])).length;
    t.ok(range(sw) > 0.15, `tail_swish: the tip swings ${range(sw).toFixed(2)} m side to side`);
    t.ok(cross0(wg) > cross0(sw) * 3, `tail_swish: wag is much faster than swish (${cross0(wg)} vs ${cross0(sw)} crossings)`);
    t.ok(/tail param/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'tail_swish' }]))), 'tail_swish: no tail -> clear error');
    const s = run([...snake(), { op: 'gesture', kind: 'slither' }]);
    const S = samples(s.st, 'slither', 80), b0 = t.pose(s.st, 'slither', 0);
    const tail = S.map((x) => x.W.get('spine_12').p[0]), headYaw = Math.max(...S.map((x) => qang(x.W.get('head').q, [0, 0, 0, 1])));
    t.ok(range(tail) > 0.2, `slither: the tail sweeps ${range(tail).toFixed(2)} m`);
    t.ok(headYaw < 12, `slither: the head stays pointed ahead (${headYaw.toFixed(1)} deg)`);
    t.ok(/did you mean 'spine_1'/.test(t.err(() => replay([...snake(), { op: 'gesture', kind: 'slither', chain: 'spine1' }]))), 'slither: typo hint');
    const w = run([...wormRig(), { op: 'gesture', kind: 'peristalsis' }]);
    const P = samples(w.st, 'peristalsis', 80), mid = Math.max(...P.map((x) => x.W.get('spine_6').p[1])), y0 = t.pose(w.st, 'peristalsis', 0).get('spine_6').p[1];
    t.ok(mid - y0 > 0.04, `peristalsis: a hump lifts the middle ${((mid - y0) * 100).toFixed(1)} cm`);
    const tailZ = P.map((x) => x.W.get('spine_12').p[2]);
    t.ok(range(tailZ) > 0.01, `peristalsis: the tail draws in as the hump passes (${(range(tailZ) * 100).toFixed(1)} cm)`);
    // the hump travels toward the head: the front's peak comes after the back's
    const peakT = (b) => P.reduce((a, x) => (x.W.get(b).p[1] > a.y ? { y: x.W.get(b).p[1], t: x.t } : a), { y: -1, t: 0 }).t;
    t.ok(peakT('spine_3') > peakT('spine_9') && peakT('spine_9') < 1.6, `peristalsis: the hump rolls tail -> head (${peakT('spine_9').toFixed(2)} s then ${peakT('spine_3').toFixed(2)} s)`);
    // the body never sinks into the floor (it hangs from its head end, which lifts as the hump arrives)
    for (const [nm, rig] of [['worm', wormRig], ['serpent', snake]]) {
      const q = run([...rig(), { op: 'gesture', kind: 'peristalsis', amount: 2 }]), Q = samples(q.st, 'peristalsis', 80);
      const sink = Math.max(...q.st.bones.filter((b) => /^spine_/.test(b.name)).map((b) => Math.max(...Q.map((x) => b.head[1] - x.W.get(b.name).p[1]))));
      t.ok(sink < 1e-3, `peristalsis (${nm}, amount 2): no bone sinks below its rest height (worst ${(sink * 100).toFixed(2)} cm)`);
    }
    t.ok(/lying body chain/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'peristalsis' }]))), 'peristalsis: an upright humanoid spine -> clear error');
    t.ok(/lying body chain/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'slither' }]))), 'slither: an upright humanoid spine -> clear error');
    t.ok(/carries legs/.test(t.err(() => replay([...quad(), { op: 'gesture', kind: 'peristalsis', chain: 'hips' }]))), 'peristalsis: a legged body -> clear error');
    t.ok(/carries limbs/.test(JSON.stringify(run([...quad(), { op: 'gesture', kind: 'slither', chain: 'hips' }]).rep.warn)), 'slither: a legged body warns');
    const sl = samples(s.st, 'slither', 80);
    const slDip = Math.max(...s.st.bones.filter((b) => /^spine_/.test(b.name)).map((b) => Math.max(...sl.map((x) => b.head[1] - x.W.get(b.name).p[1]))));
    t.ok(slDip < 3e-3, `slither: the belly never dips into the floor (worst ${(slDip * 1000).toFixed(1)} mm)`);
    const lift = Math.max(...s.st.bones.filter((b) => /^spine_/.test(b.name)).map((b) => Math.max(...sl.map((x) => x.W.get(b.name).p[1] - b.head[1]))));
    t.ok(lift > 0.004, `slither: the bends lift a touch (${(lift * 1000).toFixed(1)} mm)`);
    t.ok(/only 1 bone/.test(t.err(() => replay([...blobRig(), { op: 'gesture', kind: 'peristalsis', chain: 'blob' }]))), 'peristalsis: a one-bone chain -> clear error');
    const o = run([...octo(), { op: 'gesture', kind: 'tentacle_curl' }]);
    const OS = samples(o.st, 'tentacle_curl', 96), tipY = OS.map((x) => x.W.get('arm2_6.R').p[1]);
    t.ok(Math.max(...tipY) > 0.15, `tentacle_curl: the tips curl up (${Math.max(...tipY).toFixed(2)} m)`);
    // an octopus stands on its arms: half of them curl, the rest stay planted, and no arm goes into the floor
    const arms = o.st.bones.filter((b) => /^arm\d_\d\./.test(b.name)).map((b) => b.name);
    const dip = Math.max(...arms.map((b) => { const y0 = OS[0].W.get(b).p[1]; return Math.max(...OS.map((x) => y0 - x.W.get(b).p[1])); }));
    t.ok(dip < 2e-3, `tentacle_curl: no arm dips under its rest height (worst ${(dip * 1000).toFixed(1)} mm)`);
    const still = arms.filter((b) => /_6\./.test(b) && OS.every((x) => dist(x.W.get(b).p, OS[0].W.get(b).p) < 1e-4));
    t.ok(still.length === 4 && /every other/.test(o.rep.notes?.join(' ')), `tentacle_curl: 4 arms stay planted to hold the body up (${still.join(', ')})`);
    const all = run([...octo(), { op: 'gesture', kind: 'tentacle_curl', chains: 'arm*' }]);
    t.ok(noWarn(all.rep) && !/every other/.test(all.rep.notes?.join(' ') || ''), 'tentacle_curl: chains:"arm*" curls them all');
    t.ok(/needs a chain/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'tentacle_curl' }]))), 'tentacle_curl: no chain -> clear error');
    const u = run([...fernRig(), { op: 'gesture', kind: 'unfurl' }]);
    const c = clipOf(u.st, 'unfurl'), a0 = t.pose(u.st, 'unfurl', 0).get('frond_12').p, a1 = t.pose(u.st, 'unfurl', c.duration).get('frond_12').p;
    t.ok(a0[1] < 0.6 && a1[1] > 0.75 && c.loop === false, `unfurl: starts wound (tip y ${a0[1].toFixed(2)}) and ends straight (${a1[1].toFixed(2)})`);
    t.ok(!(await glbClose('org_slither', [...snake(), { op: 'gesture', kind: 'slither' }])), 'slither: GLB plays the solve (positions exact)');
    // a one-shot that ends away from where it starts does not replace a looping clip
    const uw = run([...quad(), { op: 'procedural_clip', kind: 'walk' }, { op: 'gesture', kind: 'unfurl', into: 'walk' }]);
    t.ok(noWarn(uw.rep) && uw.rep.clip === 'walk_unfurl' && clipOf(uw.st, 'walk_unfurl').loop === false && clipOf(uw.st, 'walk').loop !== false && !closes(uw.st, 'walk'), `unfurl into walk: a new one-shot clip '${uw.rep.clip}', the walk still loops`);
    const bw = run([...flowerRig(), { op: 'gesture', kind: 'sway' }, { op: 'gesture', kind: 'bloom', into: 'sway' }]);
    t.ok(noWarn(bw.rep) && bw.rep.clip === 'sway_bloom' && clipOf(bw.st, 'sway').loop !== false, `bloom into a loop: new clip (${bw.rep.clip}, ${JSON.stringify(bw.rep.warn)})`);
    // tail styles: lash is bigger and held higher than swish; the tip also travels up and down
    const tl = run([...quad(), { op: 'gesture', kind: 'tail_swish' }, { op: 'gesture', kind: 'tail_swish', style: 'lash', name: 'lash' }]);
    const tip = (n) => samples(tl.st, n, 96).map((x) => tailAt(tl.st, x.W, 'tail_4'));
    const sw4 = tip('tail_swish'), ls4 = tip('lash');
    const rx = (P, k) => Math.max(...P.map((q) => q[k])) - Math.min(...P.map((q) => q[k])), my = (P) => P.reduce((a2, q) => a2 + q[1], 0) / P.length;
    t.ok(rx(ls4, 0) > rx(sw4, 0) * 1.3 && my(ls4) > my(sw4) + 0.1, `tail_swish: lash is wider (${rx(ls4, 0).toFixed(2)} vs ${rx(sw4, 0).toFixed(2)} m) and held higher (${my(ls4).toFixed(2)} vs ${my(sw4).toFixed(2)} m)`);
    t.ok(rx(sw4, 1) > 0.03, `tail_swish: the tip also travels up and down (${(rx(sw4, 1) * 100).toFixed(1)} cm)`);
  }
  // ---------------------------------------------------------------- plants and fungi
  {
    const r = run([...flowerRig(), { op: 'gesture', kind: 'sway' }]);
    const S = samples(r.st, 'sway', 80), x0 = r.st.bones.find((b) => b.name === 'flower').head[0];
    const xs = S.map((x) => x.W.get('flower').p[0] - x0);
    t.ok(xs.reduce((a, b) => a + b, 0) / xs.length > 0.005, `sway: leans downwind on average (${(xs.reduce((a, b) => a + b, 0) / xs.length * 100).toFixed(1)} cm)`);
    const gi = S.findIndex((x) => x.t > 1.6 + 0.5);
    t.ok(Math.max(...xs.slice(gi - 4, gi + 4)) >= Math.max(...xs) * 0.85, 'sway: the gust is the biggest bend');
    const z = run([...flowerRig(), { op: 'gesture', kind: 'sway', wind: [0, 0, -1] }]);
    t.ok(Math.min(...samples(z.st, 'sway', 40).map((x) => x.W.get('flower').p[2])) < -0.05, 'sway: wind direction is followed');
    t.ok(/horizontal direction/.test(t.err(() => replay([...flowerRig(), { op: 'gesture', kind: 'sway', wind: [0, 1, 0] }]))), 'sway: vertical wind -> clear error');
    const b = run([...flowerRig(), { op: 'gesture', kind: 'bloom' }, { op: 'gesture', kind: 'bloom', mode: 'cycle', name: 'cyc' }]);
    const tipGap = (n, tt) => { const W = t.pose(b.st, n, tt); return dist(tailAt(b.st, W, 'petal_1'), tailAt(b.st, W, 'petal_4')); };
    const g0 = tipGap('bloom', 0), g1 = tipGap('bloom', clipOf(b.st, 'bloom').duration);
    t.ok(g0 < 0.06 && g1 > 0.2, `bloom: a closed bud (tips ${g0.toFixed(3)} m apart) opens wide (${g1.toFixed(3)} m)`);
    t.ok(clipOf(b.st, 'bloom').loop === false && clipOf(b.st, 'cyc').loop !== false && !closes(b.st, 'cyc'), 'bloom: open is one-shot; cycle loops closed');
    t.ok(/petal bones/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'bloom' }]))), 'bloom: no petals -> clear error');
    t.ok(/petl_\* matched nothing/.test(t.err(() => replay([...flowerRig(), { op: 'gesture', kind: 'bloom', petals: ['petl_*'] }]))), 'bloom: a glob that matches nothing is named in the error');
    t.ok(/carries limbs/.test(JSON.stringify(run([...human(), { op: 'gesture', kind: 'sway' }]).rep.warn)), 'sway: on a humanoid (no stem) it warns');
    // wilt: the flower head sags well down and comes back; the one-shot ends wilted, perk ends upright
    const wl = run([...flowerRig(), { op: 'gesture', kind: 'wilt', mode: 'cycle' }, { op: 'gesture', kind: 'wilt', name: 'once' }, { op: 'gesture', kind: 'wilt', mode: 'perk', name: 'perk' }]);
    const WL = samples(wl.st, 'wilt', 90), fy = WL.map((x) => x.W.get('flower').p[1]);
    t.ok(Math.min(...fy) < 0.4 && !closes(wl.st, 'wilt') && clipOf(wl.st, 'wilt').loop !== false, `wilt cycle: the head sags from 0.56 to ${Math.min(...fy).toFixed(2)} m and the loop closes`);
    const gives = WL.findIndex((x) => x.W.get('flower').p[1] < 0.5);
    t.ok(gives > 0 && WL.slice(0, gives).some((x) => x.W.get('flower').p[2] < -1e-3), 'wilt: a little lift back before it gives way');
    const leafDrop = Math.min(...WL.map((x) => tailAt(wl.st, x.W, 'leaf.L')[1])) - wl.st.bones.find((b) => b.name === 'leaf.L').tail[1];
    t.ok(leafDrop < -0.04, `wilt: the leaves droop (${(leafDrop * 100).toFixed(1)} cm)`);
    const endY = (n) => t.pose(wl.st, n, clipOf(wl.st, n).duration).get('flower').p[1];
    t.ok(endY('once') < 0.4 && Math.abs(endY('perk') - 0.56) < 1e-3 && t.pose(wl.st, 'perk', 0).get('flower').p[1] < 0.4 && clipOf(wl.st, 'once').loop === false, `wilt: one-shot ends wilted (${endY('once').toFixed(2)}), perk ends upright (${endY('perk').toFixed(2)})`);
    const fw = run([...fernRig(), { op: 'gesture', kind: 'wilt' }]);
    t.ok(noWarn(fw.rep) && t.pose(fw.st, 'wilt', clipOf(fw.st, 'wilt').duration).get('frond_12').p[1] < 0.7, 'wilt: works on the fern frond too');
    t.ok(/horizontal direction/.test(t.err(() => replay([...flowerRig(), { op: 'gesture', kind: 'wilt', side: [0, 1, 0] }]))), 'wilt: vertical side -> clear error');
    const m = run([...mushroomRig(), { op: 'gesture', kind: 'spore_puff' }]);
    const M = samples(m.st, 'spore_puff', 104), spores = m.rep.addedBones;
    t.ok(spores.length === 56, `spore_puff: 56 spores (${spores.length})`);
    const up = Math.max(...M.flatMap((x) => spores.filter((s) => sc(x.W, s)[0] > 3).map((s) => x.W.get(s).p[1])));
    t.ok(up > 0.45, `spore_puff: visible spores rise above the cap (${up.toFixed(2)} m)`);
    t.ok(spores.every((s) => sc(M[0].W, s)[0] === 1 && sc(M.at(-1).W, s)[0] === 1), 'spore_puff: spores hidden in the cap at the loop point');
    t.ok(Math.min(...M.map((x) => sc(x.W, 'cap')[1])) < 0.82, 'spore_puff: the cap squashes before the puff');
    t.ok(/must be a leaf/.test(t.err(() => replay([...mushroomRig(), { op: 'gesture', kind: 'spore_puff', cap: 'stem_2' }]))), 'spore_puff: non-leaf cap -> clear error');
    t.ok(/cap param/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'spore_puff' }]))), 'spore_puff: no cap -> clear error');
    t.ok(!(await t.glbExact('org_spores', [...mushroomRig(), { op: 'gesture', kind: 'spore_puff', count: 6 }])), 'spore_puff: GLB plays the solve');
    for (const every of [1.2, 1.5]) {
      try { const r2 = run([...mushroomRig(), { op: 'gesture', kind: 'spore_puff', every }]); t.ok(noWarn(r2.rep) && !closes(r2.st, 'spore_puff'), `spore_puff every ${every}: clean`); } catch (e) { t.ok(false, `spore_puff every ${every}: threw ${e.message}`); }
    }
    t.ok(/>= 1.2/.test(t.err(() => replay([...mushroomRig(), { op: 'gesture', kind: 'spore_puff', every: 0.8 }]))), 'spore_puff: every below the minimum -> param error, not a crash');
    t.ok(/no cap bone/.test(JSON.stringify(run([...human(), { op: 'gesture', kind: 'spore_puff' }]).rep.warn)), 'spore_puff: falling back to a head warns');
  }
  // ---------------------------------------------------------------- mouths
  {
    for (const [nm, rig, fr] of [['bird', bird, 'neck_1'], ['human', human, 'neck'], ['snake', snake, 'spine_5']]) {
      const r = run([...rig(), { op: 'gesture', kind: 'gulp' }]);
      const S = samples(r.st, 'gulp', 104), lump = r.rep.addedBones[0];
      const vis = S.filter((x) => sc(x.W, lump)[0] > 5);
      t.ok(vis.length > 20, `gulp (${nm}): the lump is visible a good while (${vis.length} samples)`);
      const d0 = dist(vis[0].W.get(lump).p, S[0].W.get(fr).p), d1 = dist(vis.at(-1).W.get(lump).p, S[0].W.get(fr).p);
      t.ok(nm === 'snake' ? vis.at(-1).W.get(lump).p[2] < vis[0].W.get(lump).p[2] - 0.2 : vis.at(-1).W.get(lump).p[1] < vis[0].W.get(lump).p[1] - 0.02, `gulp (${nm}): the lump travels down the throat`);
      t.ok(sc(S.at(-1).W, lump)[0] === 1 && clipOf(r.st, 'gulp').loop === false, `gulp (${nm}): gone at the end, one-shot`);
    }
    const h = run([...human(), { op: 'gesture', kind: 'gulp' }]);
    const lz = Math.max(...samples(h.st, 'gulp', 52).filter((x) => sc(x.W, 'gulp_lump')[0] > 5).map((x) => x.W.get('gulp_lump').p[2]));
    t.ok(lz > 0.02, `gulp: an upright throat bulges at the front (z ${lz.toFixed(3)})`);
    t.ok(/needs a head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'gulp' }]))), 'gulp: no head -> clear error');
    const g = run([...snake(), { op: 'gesture', kind: 'tongue_flick' }]);
    const S = samples(g.st, 'tongue_flick', 96), tip = g.st.bones.find((b) => b.name === 'head').tail;
    const out = S.filter((x) => sc(x.W, 'tongue_fx')[0] > 15);
    let flicks = 0; for (let i = 1; i < S.length; i++) if (sc(S[i].W, 'tongue_fx')[0] > 15 && sc(S[i - 1].W, 'tongue_fx')[0] <= 15) flicks++;
    t.ok(flicks === 2 && out.length >= 8, `tongue_flick: two flicks (${flicks}), out ${out.length} samples`);
    t.ok(sc(S[0].W, 'tongue_fx')[0] === 1, 'tongue_flick: hidden in the mouth at the loop point');
    t.ok(/needs a head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'tongue_flick' }]))), 'tongue_flick: no head -> clear error');
    // a humanoid head points up: the tongue comes out of the face (in front, low), not out of the top of the skull
    const th = run([...human(), { op: 'gesture', kind: 'tongue_flick' }]), TH = samples(th.st, 'tongue_flick', 96);
    const hb = th.st.bones.find((b) => b.name === 'head'), ext = TH.filter((x) => sc(x.W, 'tongue_fx')[0] > 15).map((x) => stip(th.st, x.W, 'tongue_fx'));
    t.ok(ext.length && ext.every((q) => q[2] > hb.head[2] + 0.12 && q[1] < hb.tail[1] - 0.08), `tongue_flick (humanoid): the tongue tip is in front of the face and low (${ext[0]?.map((v) => v.toFixed(3)).join(', ')})`);
    t.ok(/leave tongue out/.test(t.err(() => replay([...snake(), { op: 'gesture', kind: 'tongue_flick', tongue: 'tung' }]))), 'tongue_flick: unknown tongue bone -> says it can be left out');
    t.ok(!(await t.glbExact('org_gulp', [...bird(), { op: 'gesture', kind: 'gulp' }])), 'gulp: GLB plays the solve');
  }
  // ---------------------------------------------------------------- croak
  {
    const r = run([...frogRig(), { op: 'gesture', kind: 'croak' }]), S = samples(r.st, 'croak', 150), sac = r.rep.addedBones[0];
    const hd = r.st.bones.find((b) => b.name === 'head');
    t.ok(sac === 'croak_sac' && r.st.bones.find((b) => b.name === sac).control, 'croak: adds a hidden sac bone that takes no skin');
    let puffs = 0; for (let i = 1; i < S.length; i++) if (sc(S[i].W, sac)[0] > 8 && sc(S[i - 1].W, sac)[0] <= 8) puffs++;
    t.ok(puffs === 2, `croak: two croaks per loop (${puffs})`);
    t.ok(sc(S[0].W, sac)[0] === 1 && sc(S.at(-1).W, sac)[0] === 1, 'croak: the sac is hidden at the loop point');
    const big = S.filter((x) => sc(x.W, sac)[0] > 8);
    t.ok(big.length > 10 && big.every((x) => x.W.get(sac).p[1] < hd.head[1] && x.W.get(sac).p[1] > 0.005), `croak: the sac hangs under the chin, above the floor (y ${big[0] && big[0].W.get(sac).p[1].toFixed(3)})`);
    const hm = run([...human(), { op: 'gesture', kind: 'croak' }]), hb = hm.st.bones.find((b) => b.name === 'croak_sac');
    t.ok(noWarn(hm.rep) && hb.head[2] > 0.03 && hb.head[1] < 1.66, `croak (humanoid): the sac goes under the chin, in front (${hb.head.map((v) => v.toFixed(3)).join(', ')})`);
    t.ok(/needs a head/.test(t.err(() => replay([...rigs.tap(), { op: 'gesture', kind: 'croak' }]))), 'croak: no head -> clear error');
    t.ok(!(await t.glbExact('org_croak', [...frogRig(), { op: 'gesture', kind: 'croak' }])), 'croak: GLB plays the solve');
  }
  // ---------------------------------------------------------------- review fixes, round 2 (stills that read)
  {
    const prim = (st, re) => st.solids.find((s) => re.test(s.name)).csg.prim;
    const near = (S, tt) => S.reduce((a, x) => (Math.abs(x.t - tt) < Math.abs(a.t - tt) ? x : a));
    // jiggle: the quiver still shows half a second in, it leans ~7 deg, and the blob is lifted so its base never sinks
    const j = run([...blobRig(), { op: 'gesture', kind: 'jiggle' }]), JS = samples(j.st, 'jiggle', 156);
    const quiver = Math.max(...JS.filter((x) => x.t > 0.45 && x.t < 0.65).map((x) => Math.abs(sc(x.W, 'blob')[1] - 1)));
    const lean = Math.max(...JS.map((x) => qang(x.W.get('blob').q, [0, 0, 0, 1])));
    t.ok(quiver > 0.05 && lean > 5, `jiggle: the quiver is ${(quiver * 100).toFixed(1)}% at 0.45-0.65 s and it leans ${lean.toFixed(1)} deg (stills read)`);
    const ell = [[[0, 0.09, 0], [0.3, 0.07, 0.28]], [[0, 0.2, 0], [0.25, 0.18, 0.23]]], pts = [];
    for (const [c, r] of ell) for (let a = 0; a < 24; a++) for (let b = 1; b < 12; b++) { const th = (a / 24) * 2 * Math.PI, ph = (b / 12) * Math.PI; pts.push([c[0] + r[0] * Math.sin(ph) * Math.cos(th), c[1] - r[1] * Math.cos(ph), c[2] + r[2] * Math.sin(ph) * Math.sin(th)]); }
    // (scale is in world-aligned axes about the head, after the turn)
    const low = (w, q) => Math.min(...pts.map((v) => w.p[1] + rot(q, v)[1] * (w.s || [1, 1, 1])[1]));
    const sink = Math.max(...JS.map((x) => { const w = x.W.get('blob'); return low({ ...w, p: [0, 0, 0] }, [0, 0, 0, 1]) - low(w, w.q); }));
    t.ok(sink < 3e-3, `jiggle: the leaning blob's base does not sink below where it would sit upright (worst ${(sink * 1000).toFixed(1)} mm)`);
    // breathe on the humanoid: a ribs leaf takes the middle of the chest skin by a weight edit (the shape stays on the
    // chest, so check sees no weight leak) and swells: calm 5%+, heavy 10%+
    const b = run([...human(), { op: 'gesture', kind: 'breathe' }, { op: 'gesture', kind: 'breathe', style: 'heavy', name: 'heavy' }]);
    const rb = b.st.bones.find((x) => x.name === 'ribs');
    t.ok(rb && rb.parent === 'chest' && b.st.shapes.find((s) => s.id === 'chest').bone === 'chest' && b.st.weightEdits.some((e) => e.bone === 'ribs') && b.st.bones.filter((x) => /^ribs/.test(x.name)).length === 1, 'breathe (humanoid): one ribs leaf under the chest, the chest shape stays on the chest, a weight edit gives it the skin');
    const swc = Math.max(...samples(b.st, 'breathe', 40).map((x) => sc(x.W, 'ribs')[0])), swh = Math.max(...samples(b.st, 'heavy', 40).map((x) => sc(x.W, 'ribs')[2]));
    t.ok(swc > 1.05 && swh > 1.1, `breathe (humanoid): the rib cage swells (calm ${swc.toFixed(3)}, heavy ${swh.toFixed(3)})`);
    // tentacle_curl on the octopus: the front arms stay planted (clear of the face), the curl is a smooth arc (no
    // joint bends more than 35 deg) and no curled tip goes into the mantle
    const o = run([...octo(), { op: 'gesture', kind: 'tentacle_curl' }]), OS = samples(o.st, 'tentacle_curl', 96), O0 = OS[0].W;
    const moved = (n) => OS.some((x) => dist(x.W.get(n).p, O0.get(n).p) > 1e-3);
    t.ok(['arm1_6.L', 'arm1_6.R', 'arm3_6.L', 'arm3_6.R'].every((n) => !moved(n)) && ['arm2_6.L', 'arm2_6.R', 'arm4_6.L', 'arm4_6.R'].every(moved), 'tentacle_curl: the arms nearest the face stay planted, the 2nd and 4th pairs curl (symmetric)');
    const full = near(OS, 1.5).W, bd = (W, n) => { const bb = o.st.bones.find((x) => x.name === n), d = rot(W.get(n).q, bb.tail.map((v, i) => v - bb.head[i])), l = Math.hypot(...d); return d.map((v) => v / l); };
    let kink = 0;
    for (const s of ['L', 'R']) for (const a of [2, 4]) for (let k = 1; k < 6; k++) { const d1 = bd(full, `arm${a}_${k}.${s}`), d2 = bd(full, `arm${a}_${k + 1}.${s}`); kink = Math.max(kink, Math.acos(Math.min(1, d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2])) / (Math.PI / 180)); }
    t.ok(kink < 35, `tentacle_curl: a smooth arc at full curl (sharpest joint ${kink.toFixed(1)} deg)`);
    const mc = [0, 0.112 + 0.62 * 0.35, -0.063 * 0.62], mr = [0.126, 0.168, 0.14];
    const into = Math.min(...OS.flatMap((x) => ['L', 'R'].flatMap((s) => [2, 4].map((a) => { const q = tailAt(o.st, x.W, `arm${a}_6.${s}`); return Math.hypot((q[0] - mc[0]) / mr[0], (q[1] - mc[1]) / mr[1], (q[2] - mc[2]) / mr[2]); }))));
    t.ok(into > 1.15, `tentacle_curl: the curled tips stay out of the mantle (closest ${into.toFixed(2)} mantle radii)`);
    const sd = run([...octo(), { op: 'gesture', kind: 'tentacle_curl', dir: 'down' }]), SD = samples(sd.st, 'tentacle_curl', 96);
    const sdDip = Math.max(...sd.st.bones.filter((x) => /^arm\d_\d\./.test(x.name)).map((x) => Math.max(...SD.map((s) => SD[0].W.get(x.name).p[1] - s.W.get(x.name).p[1]))));
    t.ok(noWarn(sd.rep) && sdDip < 2e-3 && !closes(sd.st, 'tentacle_curl'), `tentacle_curl dir:down (lift, tip under): clean, closes, no arm into the floor (${(sdDip * 1000).toFixed(1)} mm)`);
    // spore_puff: dust, not balls - many small motes, and the cloud keeps changing (rises, spreads, thins) after the POOF
    const m = run([...mushroomRig(), { op: 'gesture', kind: 'spore_puff' }]), MS = samples(m.st, 'spore_puff', 130), sp = m.rep.addedBones;
    const big = Math.max(...MS.flatMap((x) => sp.map((s) => sc(x.W, s)[0]))) * prim(m.st, /^spore/).radius;
    t.ok(sp.length >= 50 && big < 0.08 * 0.17, `spore_puff: ${sp.length} motes, the biggest ${(big * 1000).toFixed(1)} mm across ${(big * 2000).toFixed(1)} mm (< 8% of the cap radius)`);
    // (thins = less spore on show: the sum of the motes' squared sizes)
    const cloud = (tt) => { const W = near(MS, tt).W, v = sp.filter((s) => sc(W, s)[0] > 2).map((s) => W.get(s).p); return { n: sp.reduce((a, s) => a + sc(W, s)[0] ** 2, 0), y: v.reduce((a, q) => a + q[1], 0) / Math.max(1, v.length), r: Math.max(...v.map((q) => Math.hypot(q[0], q[2]))) }; };
    const c1 = cloud(0.95), c2 = cloud(1.4);
    t.ok(c2.y > c1.y + 0.03 && c2.r > c1.r && c2.n < c1.n * 0.9, `spore_puff: the cloud rises (${c1.y.toFixed(2)} -> ${c2.y.toFixed(2)} m), spreads (${c1.r.toFixed(2)} -> ${c2.r.toFixed(2)}) and thins (${c1.n.toFixed(0)} -> ${c2.n.toFixed(0)}) from 0.95 to 1.4 s`);
    // gulp on the bird: a lump as wide as the neck that stands out of its front; the head is still tipped up mid-swallow
    const g = run([...bird(), { op: 'gesture', kind: 'gulp' }]), GS = samples(g.st, 'gulp', 104);
    const lr = prim(g.st, /^gulp_lump/).radius * 10;
    t.ok(lr > 0.022 && prim(g.st, /^gulp_lump/).segments >= 64, `gulp (bird): a big lump (${(lr * 1000).toFixed(1)} mm radius vs neck flesh 24 mm), 64+ segments`);
    const headUp = qang(near(GS, 1.0).W.get('head').q, GS[0].W.get('head').q), headPeak = Math.max(...GS.map((x) => qang(x.W.get('head').q, GS[0].W.get('head').q)));
    t.ok(headPeak > 20 && headUp > 8, `gulp: the head tips back ${headPeak.toFixed(1)} deg and is still up ${headUp.toFixed(1)} deg mid-swallow`);
    // how far the lump's surface stands out of the neck flesh (24 mm round the posed neck bones)
    const segD = (q, a, b2) => { const ab = b2.map((v, i) => v - a[i]), u = Math.max(0, Math.min(1, ab.reduce((s2, v, i) => s2 + v * (q[i] - a[i]), 0) / ab.reduce((s2, v) => s2 + v * v, 0))); return dist(q, a.map((v, i) => v + ab[i] * u)); };
    const stand = Math.max(...GS.filter((x) => sc(x.W, g.rep.addedBones[0])[0] > 9).map((x) => { const q = x.W.get(g.rep.addedBones[0]).p; return Math.min(...['neck_1', 'neck_2'].map((n) => segD(q, x.W.get(n).p, tailAt(g.st, x.W, n)))) + lr - 0.024; }));
    t.ok(stand > 0.01, `gulp (bird): the lump stands ${(stand * 1000).toFixed(0)} mm out of the neck`);
    // croak on the frog: the sac at its fullest is narrower than the head and clear of the floor; smooth (96 segments)
    const c = run([...frogRig(), { op: 'gesture', kind: 'croak' }]), CS = samples(c.st, 'croak', 150), cp = prim(c.st, /^croak_sac/);
    const sMax = CS.reduce((a, x) => (sc(x.W, 'croak_sac')[0] > sc(a.W, 'croak_sac')[0] ? x : a)), s3 = sc(sMax.W, 'croak_sac');
    const halfW = cp.radius * s3[0], bottom = sMax.W.get('croak_sac').p[1] + (cp.center[1] - c.st.bones.find((x) => x.name === 'croak_sac').head[1]) * s3[1] - cp.radius * s3[1];
    t.ok(halfW * 2 < 0.136 * 0.75 && bottom > 0.008 && cp.segments >= 96, `croak: at its fullest the sac is ${(halfW * 2000).toFixed(0)} mm wide (head 136 mm) and its bottom ${(bottom * 1000).toFixed(0)} mm above the floor`);
  }
  // ---------------------------------------------------------------- jellyfish_pulse
  {
    const r = run([...jellyfishRig(), { op: 'gesture', kind: 'jellyfish_pulse' }]), S = samples(r.st, 'jellyfish_pulse', 120);
    const by = S.map((x) => x.W.get('body').p[1]), sy = S.map((x) => sc(x.W, 'bell')[1]), sx = S.map((x) => sc(x.W, 'bell')[0]);
    t.ok(Math.max(...by) - by[0] > 0.05, `jellyfish_pulse: each pulse lifts it (${((Math.max(...by) - by[0]) * 100).toFixed(1)} cm) and it sinks back`);
    t.ok(Math.max(...sy) > 1.15 && Math.min(...sx) < 0.92 && Math.max(...sx) > 1.04, `jellyfish_pulse: the bell squeezes tall (${Math.max(...sy).toFixed(2)}) and relaxes wide (${Math.max(...sx).toFixed(2)})`);
    // follow-through: the tentacle tips swing out after the jet
    const tipOut = (x) => { const q = tailAt(r.st, x.W, 'tent1_6'); return Math.hypot(q[0], q[2]); };
    const half = S.slice(0, S.length / 2), pt = half.reduce((a, x, i) => (tipOut(x) > tipOut(half[a]) ? i : a), 0);
    t.ok(pt > 2 && Math.max(...half.map(tipOut)) - tipOut(S[0]) > 0.01, `jellyfish_pulse: the tentacle tips trail and swing out (${((Math.max(...half.map(tipOut)) - tipOut(S[0])) * 100).toFixed(1)} cm, peak at sample ${pt})`);
    t.ok(/needs a bell/.test(t.err(() => replay([...human(), { op: 'gesture', kind: 'jellyfish_pulse' }]))), 'jellyfish_pulse: no bell -> clear error');
    t.ok(/must be a leaf/.test(t.err(() => replay([...jellyfishRig(), { op: 'gesture', kind: 'jellyfish_pulse', bell: 'body' }]))), 'jellyfish_pulse: non-leaf bell -> clear error');
    t.ok(!(await glbClose('org_jelly', [...jellyfishRig(), { op: 'gesture', kind: 'jellyfish_pulse' }])), 'jellyfish_pulse: GLB plays the solve (positions exact)');
  }
}
