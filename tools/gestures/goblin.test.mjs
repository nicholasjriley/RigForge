// goblin family tests (node tools/gestures/run.mjs goblin)
import { goblinRig } from './demos/goblin.mjs';
import { FAMILIES } from '../../core/gestures/index.js';

export default async function (t) {
  const { replay, rigs } = t;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const ang = (q) => (2 * Math.acos(Math.min(1, Math.abs(q[3]))) * 180) / Math.PI;
  const qang = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180) / Math.PI;
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
  const rot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x]; };
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, n) => state.clips.find((c) => c.name === n);
  const samples = (D, n = 40) => Array.from({ length: n + 1 }, (_, i) => (D * i) / n);
  const tailOf = (state, W, b) => { const bb = state.bones.find((x) => x.name === b), w = W.get(b); return rot(w.q, [bb.tail[0] - bb.head[0], bb.tail[1] - bb.head[1], bb.tail[2] - bb.head[2]]).map((v, k) => v + w.p[k]); };
  // the loop closes: every bone at t=0 is where it is at t=D
  const loopGap = (state, name) => {
    const c = clipOf(state, name), A = t.pose(state, name, 0), Z = t.pose(state, name, c.duration);
    let worst = 0; for (const [b, w] of A) worst = Math.max(worst, dist(w.p, Z.get(b).p)); return worst;
  };
  // how far a bone's head wanders from where it was at t=0 over the clip
  const drift = (state, name, bone) => { const c = clipOf(state, name), p0 = t.pose(state, name, 0).get(bone).p; return Math.max(...samples(c.duration).map((x) => dist(t.pose(state, name, x).get(bone).p, p0))); };
  // the biggest per-frame (30 fps) change of any limb joint's LOCAL rotation: a knee or elbow flipping shows as ~180
  const LIMB = /^(upper|lower)(Arm|Leg)\.|^(hand|foot|toes)\./;
  const maxStep = (state, name) => {
    const c = clipOf(state, name), n = Math.round(c.duration * 30), bs = state.bones.filter((b) => LIMB.test(b.name));
    let prev = null, worst = 0, where = '';
    for (let i = 0; i <= n; i++) {
      const W = t.pose(state, name, (c.duration * i) / n), loc = new Map(bs.map((b) => [b.name, qmul(qinv(b.parent ? W.get(b.parent).q : [0, 0, 0, 1]), W.get(b.name).q)]));
      if (prev) for (const [b, q] of loc) { const d = qang(q, prev.get(b)); if (d > worst) { worst = d; where = `${b}@${((c.duration * i) / n).toFixed(2)}`; } }
      prev = loc;
    }
    return { worst, where };
  };
  // the lowest toe / foot point over the clip
  const lowFoot = (state, name, n = 60) => { const c = clipOf(state, name); let lo = Infinity; for (const x of samples(c.duration, n)) { const W = t.pose(state, name, x); for (const b of ['toes.L', 'toes.R']) if (W.get(b)) lo = Math.min(lo, W.get(b).p[1], tailOf(state, W, b)[1]); } return lo; };

  const H = rigs.humanoid(), G = goblinRig(), GW = [...G, { op: 'procedural_clip', kind: 'walk' }];
  const kinds = Object.keys(FAMILIES.goblin);
  t.ok(kinds.length >= 18, `goblin has ${kinds.length} kinds`);
  const body = kinds.filter((k) => k !== 'ear_flick');
  // every body kind runs with zero params on the bare humanoid AND on the goblin rig, with a clean report
  for (const k of body) for (const [rn, rig] of [['humanoid', H], ['goblin', G]]) {
    let res = null; const e = t.err(() => { res = run([...rig, { op: 'gesture', kind: k }]); });
    t.ok(!e, `${k} on ${rn}: runs (${e})`);
    if (res) t.ok(res.r.clip === k && !res.r.warn, `${k} on ${rn}: clean report ${JSON.stringify(res.r.warn)}`);
  }

  // robustness: speed, amount, duration and into never throw or warn, loops close, and no limb joint flips
  // (the reviewer's knee flips were 90-173 deg in one frame). pounce can't go into a loop: it says how instead.
  const bind = run(G).state, floorG = Math.min(...['toes.L', 'foot.L'].flatMap((b) => { const x = bind.bones.find((y) => y.name === b); return [x.head[1], x.tail[1]]; }));
  const variants = [['speed 2', { speed: 2 }], ['speed 0.5', { speed: 0.5 }], ['amount 0.3', { amount: 0.3 }], ['amount 2', { amount: 2 }], ['duration 1.2', { duration: 1.2 }], ['into walk', { into: 'walk' }]];
  for (const k of kinds) for (const [vn, v] of variants) {
    if (k === 'pounce' && v.into) { t.ok(/cannot layer into the looping clip 'walk'.*base:"walk"/.test(t.err(() => run([...GW, { op: 'gesture', kind: k, ...v }]))), 'pounce into walk: error says to use base'); continue; }
    let res = null; const e = t.err(() => { res = run([...(v.into ? GW : G), { op: 'gesture', kind: k, ...v }]); });
    if (!t.ok(!e && res && !res.r.warn, `${k} ${vn}: runs clean (${e || JSON.stringify(res?.r.warn)})`) && e) continue;
    if (!res) continue;
    const c = clipOf(res.state, res.r.clip);
    if (c.loop !== false) { const g = loopGap(res.state, res.r.clip); t.ok(g < 2e-3, `${k} ${vn}: loop closes (${g.toFixed(4)} m)`); }
    const st = maxStep(res.state, res.r.clip), lim = vn === 'speed 2' || vn === 'duration 1.2' ? 150 : 100;
    t.ok(st.worst < lim, `${k} ${vn}: no joint flips (worst ${st.worst.toFixed(0)} deg/frame at ${st.where})`);
    if (!v.into) { const lo = lowFoot(res.state, res.r.clip, 40); t.ok(lo > floorG - 0.005, `${k} ${vn}: feet stay on or above the floor (lowest ${(lo - floorG).toFixed(4)} m)`); }
  }

  // looping kinds close their loops (all bones, positions)
  for (const k of ['hand_rub', 'twitch', 'gnaw', 'tiptoe', 'scurry', 'tantrum', 'fidget', 'ear_flick', 'victory_jig', 'grovel']) {
    const { state } = run([...G, { op: 'gesture', kind: k }]);
    const g = loopGap(state, k);
    t.ok(clipOf(state, k).loop !== false && g < 1e-3, `${k}: loop closes (gap ${g.toFixed(5)} m)`);
  }
  // one-shots end back at the rest pose (except pounce, which lands forward)
  for (const k of ['cackle', 'sniff', 'head_tilt', 'peek', 'gloat', 'itch', 'cower']) {
    const { state } = run([...G, { op: 'gesture', kind: k }]);
    const c = clipOf(state, k), Z = t.pose(state, k, c.duration), B = t.pose(state, k, 0);
    let worst = 0; for (const [b, w] of B) worst = Math.max(worst, dist(w.p, Z.get(b).p));
    t.ok(c.loop === false && worst < 2e-3, `${k}: one-shot ends at rest (${worst.toFixed(4)} m)`);
  }
  // planted feet stay planted while the trunk hunches, shakes and leans (the two-bone solve)
  for (const k of ['cackle', 'hand_rub', 'sniff', 'head_tilt', 'gnaw', 'peek', 'gloat', 'cower', 'grovel']) {
    const { state } = run([...G, { op: 'gesture', kind: k }]);
    const d = Math.max(drift(state, k, 'foot.L'), drift(state, k, 'foot.R'));
    t.ok(d < 0.004, `${k}: ankles stay planted (drift ${(d * 1000).toFixed(1)} mm)`);
  }
  // timing: a one-shot into a short loop gets whole loops of it (not squeezed into one 1.1 s walk cycle)
  {
    const { state, r } = run([...GW, { op: 'gesture', kind: 'peek', into: 'walk' }]);
    const c = clipOf(state, 'walk');
    t.ok(Math.abs(c.duration - 3.3) < 1e-3 && Math.abs(r.duration - 3.3) < 1e-3, `peek into walk: 3 loops of the walk (${c.duration} s) and the reply says so`);
    const s2 = run([...G, { op: 'gesture', kind: 'cackle', duration: 1 }]);
    t.ok(/laughs fit this clip/.test(JSON.stringify(s2.r.notes)), 'cackle duration 1: fewer laughs, and says so');
  }
  // amount scales motion, not posture: the tiptoe crouch at amount 2 is no deeper than the legs allow
  {
    const hipLow = (amount) => { const { state } = run([...G, { op: 'gesture', kind: 'tiptoe', amount }]); return Math.min(...samples(2.6, 26).map((x) => t.pose(state, 'tiptoe', x).get('hips').p[1])); };
    const h1 = hipLow(1), h2 = hipLow(2);
    t.ok(h1 - h2 < 0.03, `tiptoe amount 2: crouch capped (hips ${h1.toFixed(3)} -> ${h2.toFixed(3)})`);
  }

  // cackle: the chest bounces at least laughs-1 times, the hands clutch the belly
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'cackle', laughs: 8 }]);
    const ts = samples(r.duration, 300), pitch = ts.map((x) => t.pose(state, 'cackle', x).get('chest').q[0]);
    let turns = 0; for (let i = 2; i < pitch.length; i++) if ((pitch[i] - pitch[i - 1]) * (pitch[i - 1] - pitch[i - 2]) < 0) turns++;
    t.ok(turns >= 14, `cackle: chest shakes with the laughs (${turns} turns)`);
    const W = t.pose(state, 'cackle', r.duration * 0.5), belly = W.get('spine').p;
    t.ok(dist(W.get('hand.L').p, belly) < 0.16 && dist(W.get('hand.R').p, belly) < 0.16, 'cackle: hands on the belly');
    const J = ts.map((x) => ang(t.pose(state, 'cackle', x).get('jaw').q) - ang(t.pose(state, 'cackle', x).get('head').q));
    t.ok(Math.max(...J) - Math.min(...J) > 8, 'cackle: jaw chatters');
  }
  // hand_rub: the wrists stay together and circle round each other
  {
    const { state, r } = run([...H, { op: 'gesture', kind: 'hand_rub' }]);
    const ts = samples(r.duration, 24), gaps = ts.map((x) => { const W = t.pose(state, 'hand_rub', x); return dist(W.get('hand.L').p, W.get('hand.R').p); });
    t.ok(Math.max(...gaps) < 0.16, `hand_rub: wrists stay close (max ${Math.max(...gaps).toFixed(3)} m)`);
    t.ok(Math.max(...gaps) - Math.min(...gaps) > 0.01, 'hand_rub: and rub (the gap changes)');
    t.ok(/needs two arms/.test(t.err(() => replay([{ op: 'add_bone', name: 'head', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'gesture', kind: 'hand_rub' }]))), 'hand_rub: helpful error without arms');
    const fast = run([...G, { op: 'gesture', kind: 'hand_rub', rate: 8 }]);
    t.ok((clipOf(fast.state, 'hand_rub').fps || 30) >= 90, `hand_rub rate 8: baked fast enough to show the rubs (${clipOf(fast.state, 'hand_rub').fps} fps)`);
  }
  // sniff: the head points somewhere new on each sniff; the nose twitches
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'sniff', count: 4 }]);
    const yaws = [0, 1, 2, 3].map((i) => t.pose(state, 'sniff', 0.3 + i * 0.36 + 0.12).get('head').q[1]);
    t.ok(Math.max(...yaws) - Math.min(...yaws) > 0.08, 'sniff: darts to different spots');
    t.ok(clipOf(state, 'sniff').scales?.nose, 'sniff: the nose flares (scale track)');
  }
  // twitch: seeds differ
  {
    const a = run([...G, { op: 'gesture', kind: 'twitch', seed: 1 }]), b = run([...G, { op: 'gesture', kind: 'twitch', seed: 2 }]);
    let d = 0;
    for (const x of samples(3, 30)) { const pa = t.pose(a.state, 'twitch', x), pb = t.pose(b.state, 'twitch', x); for (const [n, w] of pa) d = Math.max(d, dist(w.p, pb.get(n).p)); }
    t.ok(d > 0.01, `twitch: another seed, another pattern (${d.toFixed(3)})`);
    // it reads at full-body scale: most frames show some part (head, paw, ear, nose, elbow) clearly out of the
    // held hunch, not a still idle with the odd 45 ms blip (the reviewer saw three of five frames as plain idle)
    const pts = ['head', 'hand.L', 'hand.R', 'ear.L', 'ear.R', 'nose', 'upperArm.L', 'upperArm.R'], P = [];
    for (const x of samples(3, 90)) { const W = t.pose(a.state, 'twitch', x); P.push(pts.map((b) => tailOf(a.state, W, b))); }
    const med = pts.map((_, j) => [0, 1, 2].map((k) => { const v = P.map((q) => q[j][k]).sort((m, n) => m - n); return v[v.length >> 1]; }));
    const busy = P.filter((q) => Math.max(...q.map((p, j) => dist(p, med[j]))) > 0.03).length / P.length;
    t.ok(busy > 0.7, `twitch: twitching most of the time (${(busy * 100).toFixed(0)}% of frames have a part > 3 cm out of the hold)`);
  }
  // ear_flick: an ear swings well back; clear error without ears; works on a four-legged rig with ears
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'ear_flick' }]);
    const m = Math.max(...samples(r.duration, 120).map((x) => ang(t.pose(state, 'ear_flick', x).get('ear.L').q)));
    t.ok(m > 25, `ear_flick: the ear flicks (${m.toFixed(0)} deg)`);
    // on a standing biped it is not a bind-pose statue: the arms hang (hands well below the shoulders) and the head
    // flinches visibly; into a walk the walk keeps its arms (only the ears and head are layered on)
    const W = t.pose(state, 'ear_flick', 0.5), hy = Math.max(tailOf(state, W, 'hand.L')[1], tailOf(state, W, 'hand.R')[1]);
    t.ok(hy < W.get('upperArm.L').p[1] - 0.3, `ear_flick: arms hang at the sides, not the bind pose (hands ${(W.get('upperArm.L').p[1] - hy).toFixed(2)} m under the shoulder)`);
    const h0 = W.get('head').q, flinch = Math.max(...samples(r.duration, 120).map((x) => qang(t.pose(state, 'ear_flick', x).get('head').q, h0)));
    t.ok(flinch > 10, `ear_flick: the head flinches toward the ear (${flinch.toFixed(1)} deg)`);
    const wk = run([...GW, { op: 'gesture', kind: 'ear_flick', into: 'walk' }]), ch = /upperArm|lowerArm|hand\.|shoulder/;
    t.ok(!(wk.r.timeline || []).some((l) => ch.test(l.slice(0, l.indexOf(':')))), 'ear_flick into walk: the walk keeps its arms');
    t.ok(/needs ear bones.*add_bone/.test(t.err(() => replay([...H, { op: 'gesture', kind: 'ear_flick' }]))), 'ear_flick: error says how to add ears');
    t.ok(/no L ear/.test(t.err(() => replay([...H, { op: 'add_bone', name: 'ear.R', parent: 'head', head: [-0.05, 1.7, 0], tail: [-0.15, 1.75, 0] }, { op: 'gesture', kind: 'ear_flick', ear: 'L' }]))), 'ear_flick: error for a missing side');
    const q = t.err(() => replay([...rigs.quadruped(), { op: 'add_bone', name: 'ear.L', parent: 'head', head: 'head@0.5', tail: { at: 'head@0.5', offset: [0.06, 0.08, -0.02] }, mirror: true }, { op: 'gesture', kind: 'ear_flick' }]));
    t.ok(!q, `ear_flick: runs on a four-legged rig with ears (${q})`);
  }
  // head_tilt: rolls to the chosen side
  {
    const roll = (side) => { const { state } = run([...H, { op: 'gesture', kind: 'head_tilt', side }]); return t.pose(state, 'head_tilt', 0.7).get('head').q[2]; };
    const rR = roll('R'), rL = roll('L');
    t.ok(rR > 0.12 && rL < -0.12, `head_tilt: cocks to the side asked (${rR.toFixed(2)}, ${rL.toFixed(2)})`);
  }
  // gnaw: the food is held across the mouth (fists by the mouth, never inside the face, elbows low and tucked);
  // the drumstick comes by default (the reviewer read empty fists as nail-biting), food:false leaves the fists empty
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'gnaw' }]);
    const at = (W, b, off) => rot(W.get(b).q, off).map((v, k) => v + W.get(b).p[k]), s = 0.95, hb = state.bones.find((x) => x.name === 'head');
    for (const x of [0.3, 0.8, 1.5]) {
      const W = t.pose(state, 'gnaw', x), mouth = at(W, 'head', [0, 0.05 * s, 0.12 * s]), hc = at(W, 'head', [0, 0.42 * (hb.tail[1] - hb.head[1]), 0.008]);
      const fist = (h) => tailOf(state, W, h), shY = W.get('upperArm.L').p[1];
      t.ok(['hand.L', 'hand.R'].every((h) => dist(fist(h), mouth) < 0.14), `gnaw @${x}: fists at the mouth (${['hand.L', 'hand.R'].map((h) => dist(fist(h), mouth).toFixed(3))})`);
      t.ok(['hand.L', 'hand.R'].every((h) => dist(fist(h), hc) > 0.12), `gnaw @${x}: no fist inside the face (${['hand.L', 'hand.R'].map((h) => dist(fist(h), hc).toFixed(3))} m from the head centre)`);
      t.ok(['lowerArm.L', 'lowerArm.R'].every((b) => Math.abs(W.get(b).p[0]) < 0.23 && W.get(b).p[1] < shY - 0.15), `gnaw @${x}: elbows low and tucked`);
    }
    t.ok(r.addedParts?.length === 3 && state.solids.filter((x) => /^drumstick/.test(x.name)).every((x) => x.bone === 'hand.R'), `gnaw: a drumstick on the right hand by default (${JSON.stringify(r.addedParts)})`);
    // the meat sits across the mouth and pokes out past the left cheek (so it shows from the front and 3/4)
    const W = t.pose(state, 'gnaw', 0.3), meat = state.solids.find((x) => x.name === 'drumstick_meat');
    const tip = at(W, 'hand.R', (meat.to || meat.csg.prim.to).map((v, k) => v - state.bones.find((b) => b.name === 'hand.R').head[k])), mouth = at(W, 'head', [0, 0.05 * s, 0.12 * s]);
    t.ok(tip[0] - mouth[0] > 0.06 && dist(tip, mouth) < 0.14, `gnaw: the meat pokes out past the cheek (${(tip[0] - mouth[0]).toFixed(3)} m to the side)`);
    const bare = run([...G, { op: 'gesture', kind: 'gnaw', food: false }]);
    t.ok(!bare.r.addedParts?.length && !bare.state.solids.some((x) => /^drumstick/.test(x.name)), 'gnaw food:false: empty fists');
  }
  // tiptoe: feet lift in turn and stand on their toes; into walk: stance balls on the floor, one foot always down
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'tiptoe' }]);
    const ts = samples(r.duration, 80), yL = ts.map((x) => t.pose(state, 'tiptoe', x).get('foot.L').p[1]), yR = ts.map((x) => t.pose(state, 'tiptoe', x).get('foot.R').p[1]);
    t.ok(Math.max(...yL) - Math.min(...yL) > 0.05, `tiptoe: knees lift (${(Math.max(...yL) - Math.min(...yL)).toFixed(3)} m)`);
    t.ok(yL.some((y, i) => y > Math.min(...yL) + 0.05 && yR[i] < Math.min(...yR) + 0.003), 'tiptoe: one foot up while the other stands');
    t.ok(Math.min(...yL) > 0.07, `tiptoe: stance on the toes (ankle never lower than ${Math.min(...yL).toFixed(3)} m; flat foot 0.044)`);
    t.ok(/move the root forward at/.test(JSON.stringify(r.notes)), 'tiptoe: reply says the travel speed');
    const w = run([...GW, { op: 'gesture', kind: 'tiptoe', into: 'walk' }]);
    t.ok(w.state.clips.length === 1 && w.state.clips[0].name === 'walk' && !w.r.warn, 'tiptoe into walk: replaces the walk cleanly');
    let worstDown = 0, under = 0;
    for (const x of samples(1.1, 66)) {
      const W = t.pose(w.state, 'walk', x), tips = ['toes.L', 'toes.R'].map((b) => tailOf(w.state, W, b)[1]), balls = ['toes.L', 'toes.R'].map((b) => W.get(b).p[1]);
      worstDown = Math.max(worstDown, Math.min(...balls) - floorG - 0.002); under = Math.min(under, ...tips.map((y) => y - floorG));
    }
    t.ok(worstDown < 0.005, `tiptoe into walk: a ball of a foot is always on the floor (worst ${(worstDown * 1000).toFixed(1)} mm up)`);
    t.ok(under > -0.003, `tiptoe into walk: toes never go through the floor (${(under * 1000).toFixed(1)} mm)`);
    const idle = run([...G, { op: 'procedural_clip', kind: 'idle' }, { op: 'gesture', kind: 'tiptoe', into: 'idle' }]);
    t.ok(/no steps, so the feet step in place/.test(JSON.stringify(idle.r.notes)) && !idle.r.warn, 'tiptoe into idle: steps in place and says so');
  }
  // scurry: feet patter
  {
    const { state, r } = run([...H, { op: 'gesture', kind: 'scurry' }]);
    const ys = samples(r.duration, 60).map((x) => t.pose(state, 'scurry', x).get('foot.R').p[1]);
    t.ok(Math.max(...ys) - Math.min(...ys) > 0.04, 'scurry: feet patter');
  }
  // pounce: coils low, flies stretched out with both feet off the floor, lands `distance` forward and says so
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'pounce', distance: 0.4 }]);
    const D = r.duration, hips = (x) => t.pose(state, 'pounce', x).get('hips').p;
    t.ok(hips(0.8)[1] < hips(0)[1] - 0.1, 'pounce: coils low first (anticipation)');
    const air = 1.32 + 0.18, W = t.pose(state, 'pounce', air);
    t.ok(W.get('toes.L').p[1] > 0.06 && W.get('toes.R').p[1] > 0.06, 'pounce: both feet off the floor mid-leap');
    const chestDir = rot(W.get('chest').q, [0, 1, 0]), lean = Math.acos(chestDir[1]) * 180 / Math.PI;
    t.ok(lean > 45 && chestDir[2] > 0, `pounce: body stretched forward along the leap (chest ${lean.toFixed(0)} deg from vertical)`);
    t.ok(Math.abs(hips(D)[2] - hips(0)[2] - 0.4) < 0.01 && Math.abs(t.pose(state, 'pounce', D).get('foot.L').p[2] - t.pose(state, 'pounce', 0).get('foot.L').p[2] - 0.4) < 0.01, 'pounce: lands distance forward, feet and all');
    t.ok(/ends 0.4 m forward/.test(JSON.stringify(r.notes)), 'pounce: reply says where it ends');
    t.ok(lowFoot(state, 'pounce', 150) > floorG - 0.003, `pounce: toes never go through the floor (${(lowFoot(state, 'pounce', 150) - floorG).toFixed(4)})`);
    const z = run([...G, { op: 'gesture', kind: 'pounce', distance: 0 }]);
    t.ok(Math.abs(t.pose(z.state, 'pounce', z.r.duration).get('hips').p[2] - t.pose(z.state, 'pounce', 0).get('hips').p[2]) < 0.005, 'pounce: distance 0 jumps in place');
    const nw = run([...G, { op: 'gesture', kind: 'pounce', wiggles: 0 }]);
    const yawMax = Math.max(...samples(1.1, 40).map((x) => Math.abs(t.pose(nw.state, 'pounce', 0.42 + x * 0.6).get('hips').q[1])));
    t.ok(yawMax < 0.01, `pounce wiggles 0: no butt wiggle (${yawMax.toFixed(3)})`);
    const lp = run([...G, { op: 'gesture', kind: 'pounce', loop: true }]);
    t.ok(clipOf(lp.state, 'pounce').loop === false && /loop is ignored/.test(JSON.stringify(lp.r.notes)), 'pounce loop:true: stays a one-shot and says so');
  }
  // tantrum: stomps lift each foot, fists travel up and down; into walk keeps the walk's stepping under the stamps
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'tantrum' }]);
    const ts = samples(r.duration, 96), fl = ts.map((x) => t.pose(state, 'tantrum', x).get('foot.L').p[1]), hy = ts.map((x) => t.pose(state, 'tantrum', x).get('hand.R').p[1]);
    t.ok(Math.max(...fl) - Math.min(...fl) > 0.09, 'tantrum: knee yanked up for the stamp');
    t.ok(Math.max(...hy) - Math.min(...hy) > 0.2, 'tantrum: fists pound');
    const w = run([...GW, { op: 'gesture', kind: 'tantrum', into: 'walk' }]), b = run(GW);
    const zw = samples(1.1, 22).map((x) => t.pose(w.state, 'walk', x).get('foot.L').p[2]), zb = samples(1.1, 22).map((x) => t.pose(b.state, 'walk', x).get('foot.L').p[2]);
    t.ok(Math.max(...zw.map((v, i) => Math.abs(v - zb[i]))) < 0.05 && Math.max(...zw) - Math.min(...zw) > 0.1, 'tantrum into walk: the feet keep walking');
  }
  // peek: the head goes out to the side asked, then comes back
  {
    const side = (sd) => { const { state } = run([...G, { op: 'gesture', kind: 'peek', side: sd }]); return t.pose(state, 'peek', 1.3).get('head').p[0] - t.pose(state, 'peek', 0).get('head').p[0]; };
    const xR = side('R'), xL = side('L');
    t.ok(xR < -0.05 && xL > 0.05, `peek: leans out to the side asked (${xR.toFixed(3)}, ${xL.toFixed(3)})`);
  }
  // gloat: hands on the hips
  {
    const { state } = run([...G, { op: 'gesture', kind: 'gloat' }]);
    const W = t.pose(state, 'gloat', 1.4), hips = W.get('hips').p;
    t.ok(dist(W.get('hand.L').p, hips) < 0.16 && dist(W.get('hand.R').p, hips) < 0.16, 'gloat: hands on hips');
  }
  // itch: the hand goes to the spot asked
  {
    const at = (where, side, bone) => { const { state } = run([...G, { op: 'gesture', kind: 'itch', where, side }]); const W = t.pose(state, 'itch', 1.3); return dist(W.get(`hand.${side}`).p, W.get(bone).p); };
    t.ok(at('head', 'R', 'head') < 0.17, 'itch: hand to the head');
    t.ok(at('butt', 'L', 'hips') < 0.16, 'itch: hand to the butt');
    t.ok(/needs a L arm|needs a R arm/.test(t.err(() => replay([{ op: 'add_bone', name: 'head', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'gesture', kind: 'itch' }]))), 'itch: helpful error without the arm');
  }
  // fidget: never still
  { const { state } = run([...G, { op: 'gesture', kind: 'fidget' }]); t.ok(drift(state, 'fidget', 'nose') > 0.03, 'fidget: restless'); }
  // cower: crouches low with both hands clamped on the head; a peek pulls one hand down to the brow
  {
    const { state } = run([...G, { op: 'gesture', kind: 'cower', peeks: 1 }]);
    const W = t.pose(state, 'cower', 0.7), top = tailOf(state, W, 'head');
    t.ok(dist(W.get('hand.L').p, top) < 0.12 && dist(W.get('hand.R').p, top) < 0.12, `cower: hands on top of the head (${dist(W.get('hand.L').p, top).toFixed(3)})`);
    t.ok(W.get('hips').p[1] < t.pose(state, 'cower', 0).get('hips').p[1] - 0.06, 'cower: crouched low');
    const Wp = t.pose(state, 'cower', 1.25), hp = ['L', 'R'].map((s) => Wp.get(`hand.${s}`).p[1]);
    t.ok(Math.abs(hp[0] - hp[1]) > 0.03, `cower: one hand comes down for the peek (${hp.map((v) => v.toFixed(3))})`);
  }
  // victory_jig: the knees pump in turn and a fist punches above the head
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'victory_jig' }]);
    const ts = samples(r.duration, 96), aL = ts.map((x) => t.pose(state, 'victory_jig', x).get('foot.L').p[1]), aR = ts.map((x) => t.pose(state, 'victory_jig', x).get('foot.R').p[1]);
    t.ok(Math.max(...aL) - Math.min(...aL) > 0.08 && Math.max(...aR) - Math.min(...aR) > 0.08 && aL.some((y, i) => y > Math.min(...aL) + 0.08 && aR[i] < Math.min(...aR) + 0.03), 'victory_jig: knees pump in turn');
    const headTop = Math.max(...ts.map((x) => tailOf(state, t.pose(state, 'victory_jig', x), 'head')[1]));
    t.ok(ts.some((x) => { const W = t.pose(state, 'victory_jig', x); return tailOf(state, W, 'hand.L')[1] > headTop - 0.02; }), 'victory_jig: a fist punches the sky');
  }
  // grovel: bows (the chest dips) the asked number of times; hands together in front
  {
    const { state, r } = run([...G, { op: 'gesture', kind: 'grovel', bows: 3 }]);
    const ts = samples(r.duration, 150), cy = ts.map((x) => t.pose(state, 'grovel', x).get('neck').p[1]);
    const mean = (Math.max(...cy) + Math.min(...cy)) / 2; let dips = 0;
    for (let i = 1; i < cy.length; i++) if (cy[i] < mean && cy[i - 1] >= mean) dips++;
    t.ok(dips === 3 && Math.max(...cy) - Math.min(...cy) > 0.03, `grovel: 3 bows (${dips} dips, ${(Math.max(...cy) - Math.min(...cy)).toFixed(3)} m)`);
    const W = t.pose(state, 'grovel', 1);
    t.ok(dist(W.get('hand.L').p, W.get('hand.R').p) < 0.12, 'grovel: hands wringing together');
  }
  // layering: a body gesture into an idle keeps one clip and stays clean
  { const { state, r } = run([...rigs.humanoidIdle(), { op: 'gesture', kind: 'hand_rub', into: 'idle' }]); t.ok(state.clips.length === 1 && !r.warn, 'hand_rub into idle: clean'); }

  // ---- rigs it can't or can handle, and the errors
  const noNull = (msg) => msg && !/null/.test(msg);
  const quad = t.err(() => replay([...rigs.quadruped(), { op: 'gesture', kind: 'hand_rub' }]));
  t.ok(/upright two-legged rigs.*ear_flick/.test(quad), `hand_rub on a quadruped: says goblin kinds need an upright biped (${quad.slice(0, 80)})`);
  t.ok(/upright two-legged/.test(t.err(() => replay([{ op: 'new_skeleton', template: 'bird', flesh: true }, { op: 'gesture', kind: 'tiptoe' }]))), 'tiptoe on a bird: the same clear error');
  // a hand-built biped with a trunk bone named 'trunk': works, and errors never mention 'null'
  const trunk = [
    { op: 'add_bone', name: 'trunk', head: [0, 0.9, 0], tail: [0, 1.45, 0] },
    { op: 'add_bone', name: 'head', parent: 'trunk', head: [0, 1.45, 0], tail: [0, 1.7, 0] },
    { op: 'add_bone', name: 'upperArm.L', parent: 'trunk', head: [0.18, 1.4, 0], tail: [0.4, 1.2, 0], mirror: true },
    { op: 'add_bone', name: 'lowerArm.L', parent: 'upperArm.L', head: [0.4, 1.2, 0], tail: [0.6, 1.05, 0.02], mirror: true },
    { op: 'add_bone', name: 'hand.L', parent: 'lowerArm.L', head: [0.6, 1.05, 0.02], tail: [0.7, 0.98, 0.02], mirror: true },
    { op: 'add_bone', name: 'upperLeg.L', parent: 'trunk', head: [0.12, 0.88, 0], tail: [0.12, 0.48, 0.02], mirror: true },
    { op: 'add_bone', name: 'lowerLeg.L', parent: 'upperLeg.L', head: [0.12, 0.48, 0.02], tail: [0.12, 0.08, 0], mirror: true },
    { op: 'add_bone', name: 'foot.L', parent: 'lowerLeg.L', head: [0.12, 0.08, 0], tail: [0.12, 0.02, 0.15], mirror: true },
  ];
  for (const k of ['cackle', 'hand_rub', 'tiptoe', 'pounce', 'gloat', 'peek', 'cower', 'victory_jig']) {
    const e = t.err(() => replay([...trunk, { op: 'gesture', kind: k }]));
    t.ok(!e, `${k} on a rig whose trunk is one bone named 'trunk': runs (${e})`);
  }
  const noArms = t.err(() => replay([trunk[0], trunk[1], { op: 'gesture', kind: 'cackle', hands: 'belly' }]));
  t.ok(!noArms || noNull(noArms), `cackle without arms: runs or errors sensibly (${noArms})`);
  for (const k of ['hand_rub', 'gnaw', 'itch', 'tiptoe', 'pounce', 'tantrum', 'victory_jig']) {
    const e = t.err(() => replay([trunk[0], trunk[1], { op: 'gesture', kind: k }]));
    t.ok(/needs .*chain .*recognised/.test(e) && noNull(e), `${k} without limbs: names the chain it needs (${e.slice(0, 90)})`);
  }
  // Mixamo-style names are recognised
  const mx = (n) => `mixamorig:${n}`, side = (S) => (S === 'L' ? 'Left' : 'Right'), sx = (S) => (S === 'L' ? 1 : -1);
  const mixamo = [
    { op: 'add_bone', name: mx('Hips'), head: [0, 0.95, 0], tail: [0, 1.05, 0] },
    { op: 'add_bone', name: mx('Spine'), parent: mx('Hips'), head: [0, 1.05, 0], tail: [0, 1.2, 0] },
    { op: 'add_bone', name: mx('Spine2'), parent: mx('Spine'), head: [0, 1.2, 0], tail: [0, 1.45, 0] },
    { op: 'add_bone', name: mx('Neck'), parent: mx('Spine2'), head: [0, 1.45, 0], tail: [0, 1.55, 0] },
    { op: 'add_bone', name: mx('Head'), parent: mx('Neck'), head: [0, 1.55, 0], tail: [0, 1.78, 0] },
    ...['L', 'R'].flatMap((S) => [
      { op: 'add_bone', name: mx(`${side(S)}Arm`), parent: mx('Spine2'), head: [sx(S) * 0.18, 1.42, 0], tail: [sx(S) * 0.42, 1.24, 0] },
      { op: 'add_bone', name: mx(`${side(S)}ForeArm`), parent: mx(`${side(S)}Arm`), head: [sx(S) * 0.42, 1.24, 0], tail: [sx(S) * 0.63, 1.08, 0.02] },
      { op: 'add_bone', name: mx(`${side(S)}Hand`), parent: mx(`${side(S)}ForeArm`), head: [sx(S) * 0.63, 1.08, 0.02], tail: [sx(S) * 0.74, 1.0, 0.02] },
      { op: 'add_bone', name: mx(`${side(S)}UpLeg`), parent: mx('Hips'), head: [sx(S) * 0.1, 0.93, 0], tail: [sx(S) * 0.1, 0.5, 0.02] },
      { op: 'add_bone', name: mx(`${side(S)}Leg`), parent: mx(`${side(S)}UpLeg`), head: [sx(S) * 0.1, 0.5, 0.02], tail: [sx(S) * 0.1, 0.08, 0] },
      { op: 'add_bone', name: mx(`${side(S)}Foot`), parent: mx(`${side(S)}Leg`), head: [sx(S) * 0.1, 0.08, 0], tail: [sx(S) * 0.1, 0.02, 0.14] },
    ]),
  ];
  for (const k of ['hand_rub', 'tiptoe', 'itch', 'gloat']) {
    const e = t.err(() => replay([...mixamo, { op: 'gesture', kind: k }]));
    t.ok(!e, `${k} on Mixamo-named bones: runs (${e})`);
  }
  t.ok(/needs a head bone.*add_bone/.test(t.err(() => replay([{ op: 'add_bone', name: 'x', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: 'cackle' }]))), 'cackle: helpful error without a head');
  t.ok(/did you mean 'laughs'/.test(t.err(() => replay([...H, { op: 'gesture', kind: 'cackle', laugh: 3 }]))), 'cackle: param typo hint');
  // no error from any kind names a param that does not exist ("Name it with the a param")
  for (const k of kinds) { const e = t.err(() => replay([{ op: 'add_bone', name: 'x', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: k }])); t.ok(e && !/with the \w+ param/.test(e) && noNull(e), `${k}: error on a bare bone is clean (${e.slice(0, 70)})`); }

  // GLB plays the solve (glbExact; positions < 0.1 mm, rotation within half a degree: see the doc on the engine's
  // ~0.1-0.2 deg rotation readback, which nod in acting shows too)
  for (const [k, rig] of [['hand_rub', H], ['tiptoe', H], ['pounce', G], ['cower', G], ['ear_flick', G]]) {
    const res = await t.glbExact(`gob_${k}_t`, [...rig, { op: 'gesture', kind: k }]);
    const rows = res ? JSON.parse(res) : [];
    t.ok(rows.every(([, pos, rotDeg]) => pos < 1e-4 && rotDeg < 0.5), `${k}: GLB plays the solve ${res ? JSON.stringify(rows.map((r) => [r[0], r[1].toExponential(1), r[2].toFixed(3)])) : 'exactly'}`);
  }
}
