// acting family tests (node tools/gestures/run.mjs acting)
import { FAMILIES } from '../../core/gestures/index.js';

export default async function (t) {
  const { replay, rigs, Forge, glbCheck } = t;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const rot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2]; return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x]; };
  const qinv = ([x, y, z, w]) => [-x, -y, -z, w];
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) / (Math.PI / 180);
  const bone = (state, n) => state.bones.find((x) => x.name === n);
  // world position of a bind point carried by its bone / a fraction along a bone
  const carried = (state, W, b, pt) => { const bb = bone(state, b), w = W.get(b); const d = rot(w.q, [pt[0] - bb.head[0], pt[1] - bb.head[1], pt[2] - bb.head[2]]); return [w.p[0] + d[0], w.p[1] + d[1], w.p[2] + d[2]]; };
  const along = (state, W, b, f) => { const bb = bone(state, b); return carried(state, W, b, bb.head.map((v, i) => v + (bb.tail[i] - v) * f)); };
  const tailAt = (state, W, b) => along(state, W, b, 1);
  const dirOf = (state, W, b) => { const bb = bone(state, b); const d = rot(W.get(b).q, bb.tail.map((v, i) => v - bb.head[i])); const l = Math.hypot(...d); return d.map((v) => v / l); };
  const B = (name, parent, head, tail) => ({ op: 'add_bone', name, ...(parent ? { parent } : {}), head, tail });
  const humanoidHat = () => [...rigs.humanoid(),
    { op: 'add_bone', name: 'hat', parent: 'head', head: [0, 1.79, 0.018], tail: [0, 1.93, 0.018] },
    { op: 'add_solid', name: 'hat_crown', kind: 'cylinder', from: [0, 1.785, 0.02], to: [0, 1.93, 0.02], radius: 0.1, bone: 'hat' }];
  // a round goblin: a big belly ellipsoid, short arms (named arm/forearm/hand)
  const goblin = () => [B('body', null, [0, 0.4, 0], [0, 0.8, 0]), B('head', 'body', [0, 0.8, 0], [0, 1.1, 0]),
    { op: 'add_shape', kind: 'ellipsoid', center: 'body.mid', radii: [0.3, 0.25, 0.28], bone: 'body', id: 'belly' },
    ...['L', 'R'].flatMap((s) => { const x = s === 'L' ? 1 : -1; return [B(`arm.${s}`, 'body', [0.28 * x, 0.7, 0], [0.45 * x, 0.5, 0]), B(`forearm.${s}`, `arm.${s}`, [0.45 * x, 0.5, 0], [0.55 * x, 0.3, 0]), B(`hand.${s}`, `forearm.${s}`, [0.55 * x, 0.3, 0], [0.6 * x, 0.22, 0])]; })];
  const rigify = () => [B('hips', null, [0, 1, 0], [0, 1.1, 0]), B('spine', 'hips', [0, 1.1, 0], [0, 1.3, 0]), B('chest', 'spine', [0, 1.3, 0], [0, 1.5, 0]), B('neck', 'chest', [0, 1.5, 0], [0, 1.6, 0]), B('head', 'neck', [0, 1.6, 0], [0, 1.8, 0]),
    ...['L', 'R'].flatMap((s) => { const x = s === 'L' ? 1 : -1; return [B(`shoulder.${s}`, 'chest', [0.03 * x, 1.45, 0], [0.17 * x, 1.45, 0]), B(`upper_arm.${s}`, `shoulder.${s}`, [0.17 * x, 1.45, 0], [0.45 * x, 1.25, 0]), B(`forearm.${s}`, `upper_arm.${s}`, [0.45 * x, 1.25, 0], [0.65 * x, 1.05, 0]), B(`hand.${s}`, `forearm.${s}`, [0.65 * x, 1.05, 0], [0.75 * x, 0.97, 0])]; })];
  const mixamo = () => [B('Hips', null, [0, 1, 0], [0, 1.1, 0]), B('Spine', 'Hips', [0, 1.1, 0], [0, 1.3, 0]), B('Spine2', 'Spine', [0, 1.3, 0], [0, 1.5, 0]), B('Neck', 'Spine2', [0, 1.5, 0], [0, 1.6, 0]), B('Head', 'Neck', [0, 1.6, 0], [0, 1.8, 0]),
    ...['Left', 'Right'].flatMap((s) => { const x = s === 'Left' ? 1 : -1; return [B(`${s}Shoulder`, 'Spine2', [0.03 * x, 1.45, 0], [0.17 * x, 1.45, 0]), B(`${s}Arm`, `${s}Shoulder`, [0.17 * x, 1.45, 0], [0.45 * x, 1.25, 0]), B(`${s}ForeArm`, `${s}Arm`, [0.45 * x, 1.25, 0], [0.65 * x, 1.05, 0]), B(`${s}Hand`, `${s}ForeArm`, [0.65 * x, 1.05, 0], [0.75 * x, 0.97, 0])]; })];
  // GLB plays the solve: positions exact (< 0.1 mm); rotations within 0.1 deg (the shared glbExact bar: the engine's
  // GLB rotation readout is fixed, held turns read 0.000 deg)
  const glbOk = async (name, ops) => { const r = await glbCheck(new Forge(name, { ops })); return r.every((g) => g.maxPosErr < 1e-4 && g.maxRotDeg < 0.1) ? '' : JSON.stringify(r.map((g) => [g.clip, g.maxPosErr, g.maxRotDeg, g.worst])); };
  // how deep forearms / hands go into the trunk flesh (normalised ellipsoid distance: < 1 = inside), over a clip
  const trunkPen = (state, clip, fps = 15, fr = [0.2, 0.45, 0.7, 0.95]) => {
    const ell = (state.shapes || []).filter((s) => s.kind === 'ellipsoid' && s.mode !== 'subtract' && /^(hips|spine|chest|body)$/.test(s.bone));
    const segs = state.bones.filter((b) => /^(lowerArm|forearm|hand)\./.test(b.name)).map((b) => b.name);
    const c = state.clips.find((x) => x.name === clip), N = Math.max(2, Math.round(c.duration * fps));
    let worst = 9, at = '';
    for (let i = 0; i <= N; i++) {
      const tt = (c.duration * i) / N, W = t.pose(state, clip, tt);
      for (const s of ell) {
        const [bn, f] = s.center.includes('@') ? s.center.split('@') : [s.center.replace(/\.mid$/, ''), 0.5];
        const cw = along(state, W, bn, +f), iq = qinv(W.get(bn).q);
        for (const sg of segs) for (const ff of fr) {
          const l = rot(iq, along(state, W, sg, ff).map((v, k) => v - cw[k]));
          const d = Math.hypot(l[0] / s.radii[0], l[1] / s.radii[1], l[2] / s.radii[2]);
          if (d < worst) { worst = d; at = `${sg}@${ff} in ${s.id || s.bone} at ${tt.toFixed(2)}`; }
        }
      }
    }
    return { worst, at };
  };
  // the fastest arm bone (local rotation, degrees per 1/30 s) over a clip
  const armSpeed = (state, clip) => {
    const c = state.clips.find((x) => x.name === clip), N = Math.round(c.duration * 30);
    const arms = state.bones.filter((b) => /^(upperArm|lowerArm|hand)\./.test(b.name)).map((b) => b.name);
    const loc = (W, n) => { const p = bone(state, n).parent; return p ? qmul(qinv(W.get(p).q), W.get(n).q) : W.get(n).q; };
    let prev = t.pose(state, clip, 0), top = 0, at = '';
    for (let i = 1; i <= N; i++) { const W = t.pose(state, clip, (c.duration * i) / N); for (const a of arms) { const v = qang(loc(prev, a), loc(W, a)); if (v > top) { top = v; at = `${a}@${((c.duration * i) / N).toFixed(2)}`; } } prev = W; }
    return { top, at };
  };

  const kinds = Object.keys(FAMILIES.acting);
  t.ok(kinds.length >= 27, `acting has ${kinds.length} kinds`);
  // fast-by-nature kinds (a strike, a burst, a yank) may move an arm bone up to 40 deg a frame; the rest stay under 30
  const STRIKE = new Set(['point', 'cheer', 'fist_pump', 'flinch']);

  // every kind: defaults on the bare humanoid, into idle and into walk, with no warnings; layered clips loop closed;
  // one-shots end on the base; no arm pops; forearms and hands stay out of the trunk
  for (const k of kinds) {
    const ops = [...rigs.humanoid(), ...(k === 'tip_hat' ? humanoidHat().slice(1) : []), { op: 'procedural_clip', kind: 'idle' }, { op: 'procedural_clip', kind: 'walk' },
      { op: 'gesture', kind: k }, { op: 'gesture', kind: k, into: 'idle', name: `${k}_idle` }, { op: 'gesture', kind: k, into: 'walk', name: `${k}_walk` }];
    let res;
    try { res = replay(ops); } catch (e) { t.ok(false, `${k}: threw ${e.message}`); continue; }
    const reps = res.results.slice(-3);
    t.ok(reps.every((r) => !r.warn), `${k}: no warnings ${JSON.stringify(reps.map((r) => r.warn).filter(Boolean)).slice(0, 300)}`);
    const st = res.state, walk = st.clips.find((c) => c.name === `${k}_walk`);
    t.ok(walk && walk.loop !== false, `${k}: into walk makes a looping clip`);
    const a = t.pose(st, `${k}_walk`, 0), z = t.pose(st, `${k}_walk`, walk.duration);
    let worst = 0, wb = '';
    for (const [b, w] of a) { const d = dist(w.p, z.get(b).p); if (d > worst) { worst = d; wb = b; } }
    t.ok(worst < 0.01, `${k}: into walk loop closes (worst ${wb} ${worst.toFixed(4)} m)`);
    const own = st.clips.find((c) => c.name === k);
    {
      const a0 = t.pose(st, k, 0), z0 = t.pose(st, k, own.duration);
      let w0 = 0; for (const [b, w] of a0) w0 = Math.max(w0, dist(w.p, z0.get(b).p));
      t.ok(w0 < 0.01, `${k}: ${own.loop === false ? 'one-shot ends where it starts' : 'own loop closes'} (${w0.toFixed(4)} m)`);
    }
    for (const c of [k, `${k}_idle`, `${k}_walk`]) {
      const sp = armSpeed(st, c), cap = STRIKE.has(k) ? 40 : 30;
      t.ok(sp.top < cap, `${c}: no arm pops (fastest ${sp.top.toFixed(1)} deg/frame at ${sp.at}, cap ${cap})`);
      const pen = trunkPen(st, c);
      t.ok(pen.worst > 0.9, `${c}: forearms and hands stay out of the trunk (worst ${pen.worst.toFixed(2)}: ${pen.at})`);
    }
  }

  // ---- measurable properties of the motion
  const H = replay([...humanoidHat(), { op: 'procedural_clip', kind: 'idle' },
    ...['wave', 'salute', 'clap', 'tip_hat', 'point', 'shrug', 'bow', 'look_around', 'facepalm', 'cheer', 'shush', 'head_shake', 'think', 'stretch', 'talk', 'listen', 'arms_crossed', 'fist_shake'].map((k) => ({ op: 'gesture', kind: k, into: 'idle', name: k }))]);
  const S = H.state, P = (c, time) => t.pose(S, c, time);
  const headTop = bone(S, 'head').tail[1];
  // wave: the right hand is above the head mid-wave, and the forearm swings (hand x changes) between waves
  { const W1 = P('wave', 0.9), W2 = P('wave', 1.2); const h1 = tailAt(S, W1, 'hand.R'), h2 = tailAt(S, W2, 'hand.R');
    t.ok(h1[1] > headTop - 0.05 && Math.abs(h1[0] - h2[0]) > 0.08, `wave: hand up (${h1[1].toFixed(2)} vs head ${headTop}) and waving (dx ${Math.abs(h1[0] - h2[0]).toFixed(3)})`); }
  // salute: fingertips at the right temple (out to the side of the head, above the eyes, in front of its centre)
  { const W = P('salute', 1.0), tip = tailAt(S, W, 'hand.R'), hc = along(S, W, 'head', 0.45);
    t.ok(dist(tip, hc) < 0.16 && tip[0] < hc[0] - 0.04 && tip[1] > hc[1] + 0.02 && tip[2] > hc[2], `salute: fingertips at the temple (${tip.map((v) => v.toFixed(3))} head ${hc.map((v) => v.toFixed(3))})`); }
  // clap: palm to palm - the palm centres meet a palm's thickness apart with the hands parallel, and part between claps
  { const D = S.clips.find((c) => c.name === 'clap').duration; let lo = 9, hi = 0, ang = 0;
    for (let i = 0; i <= D * 30; i++) { const W = P('clap', i / 30); if (i / 30 < 0.45 || i / 30 > 1.6) continue; const d = dist(along(S, W, 'hand.L', 0.45), along(S, W, 'hand.R', 0.45)); if (d < lo) { lo = d; const a = dirOf(S, W, 'hand.L'), b = dirOf(S, W, 'hand.R'); ang = Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180 / Math.PI; } hi = Math.max(hi, d); }
    t.ok(lo < 0.08 && hi > 0.15 && ang < 30, `clap: palms meet (${lo.toFixed(3)} m, hands ${ang.toFixed(0)} deg apart) and part (${hi.toFixed(3)} m)`); }
  // tip_hat: the hat lifts and the hand holds its brim
  { const W0 = P('tip_hat', 0), W = P('tip_hat', 1.2); const up = W.get('hat').p[1] - W0.get('hat').p[1];
    const brim = carried(S, W, 'hat', [-0.035, 1.785, 0.17]), tip = tailAt(S, W, 'hand.R');
    t.ok(up > 0.03 && dist(tip, brim) < 0.06, `tip_hat: hat lifts ${up.toFixed(3)} m, hand ${dist(tip, brim).toFixed(3)} m from the brim`); }
  t.ok(H.results.find((r) => r?.clip === 'tip_hat')?.notes?.some((n) => /tipping 'hat'/.test(n)), 'tip_hat: says which hat bone it tips');
  // point: the arm lines up with the target (default: ahead and to the right)
  { const W = P('point', 1.2), sh = W.get('upperArm.R').p, tip = tailAt(S, W, 'lowerArm.R'), d = [tip[0] - sh[0], tip[1] - sh[1], tip[2] - sh[2]];
    t.ok(d[2] > 0.35 && d[0] < 0, `point: arm reaches forward and to the right ${d.map((v) => v.toFixed(2))}`); }
  const aimCos = (state, clip, side, tgt, time) => { const W = t.pose(state, clip, time), sh = W.get(`upperArm.${side}`).p, tip = tailAt(state, W, `lowerArm.${side}`), a = tip.map((v, i) => v - sh[i]), b = tgt.map((v, i) => v - sh[i]); return (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b); };
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'point', target: [2, 2, 2] }]), c = r.state.clips[0];
    t.ok(c.quats?.['upperArm.L'] && !c.quats?.['upperArm.R'], 'point: a target on the left is pointed at with the left hand');
    const cos = aimCos(r.state, 'point', 'L', [2, 2, 2], 1.2); t.ok(cos > 0.98, `point: the arm aims at the target (cos ${cos.toFixed(3)})`); }
  // point at a target behind: the chest and spine turn to it, the head turns toward the pointing side, the arm still lines up
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'point', target: [0, 1.4, -2] }]), W = t.pose(r.state, 'point', 1.3);
    const face = rot(W.get('head').q, [0, 0, 1]), chest = rot(W.get('chest').q, [0, 0, 1]), cos = aimCos(r.state, 'point', 'R', [0, 1.4, -2], 1.3);
    t.ok(face[0] < -0.5 && chest[0] < -0.4 && cos > 0.85, `point behind: head (${face[0].toFixed(2)}) and chest (${chest[0].toFixed(2)}) turn to the pointing side, aim cos ${cos.toFixed(2)}`);
    t.ok(r.results.at(-1).notes?.some((n) => /behind/.test(n)), 'point behind: a note says the body turns'); }
  // point at a moving bone: the head follows it
  { const r = replay([...rigs.humanoid(), B('door', null, [1, 0, 2], [1, 2, 2]), { op: 'add_clip', name: 'swing', duration: 2.4, loop: false, keys: { door: [[0, [0, 0, 0]], [2.4, [0, 0, -60]]] } },
      { op: 'gesture', kind: 'point', target: 'door.tail', base: 'swing', name: 'pt' }]);
    const yaw = (tt) => { const f = rot(t.pose(r.state, 'pt', tt).get('head').q, [0, 0, 1]); return Math.atan2(f[0], f[2]); };
    t.ok(Math.abs(yaw(0.7) - yaw(1.8)) > 0.05, `point: the head follows a moving target (${yaw(0.7).toFixed(2)} -> ${yaw(1.8).toFixed(2)} rad)`); }
  // shrug: the shoulders rise
  { const y0 = P('shrug', 0).get('upperArm.L').p[1], y1 = P('shrug', 0.65).get('upperArm.L').p[1]; t.ok(y1 - y0 > 0.02, `shrug: shoulders rise ${(y1 - y0).toFixed(3)} m`); }
  // bow: the head goes down and forward while the feet stay planted
  { const W0 = P('bow', 0), W = P('bow', 1.2); const dh = W0.get('head').p[1] - W.get('head').p[1], df = dist(W0.get('foot.L').p, W.get('foot.L').p);
    t.ok(dh > 0.08 && W.get('head').p[2] > W0.get('head').p[2] + 0.2 && df < 0.03, `bow: head drops ${dh.toFixed(2)} m, foot moves ${df.toFixed(3)} m`); }
  // look_around: the head faces one way then the other
  { const f = (W) => rot(W.get('head').q, [0, 0, 1])[0]; const a = f(P('look_around', 0.8)), b = f(P('look_around', 1.9)); t.ok(a > 0.5 && b < -0.5, `look_around: head turns both ways (${a.toFixed(2)}, ${b.toFixed(2)})`); }
  // facepalm: the hand is on the face and stays there while the head moves
  { let worst = 0; for (const tt of [0.9, 1.2, 1.5]) { const W = P('facepalm', tt), face = carried(S, W, 'head', [0, 1.72, 0.12]); worst = Math.max(worst, dist(tailAt(S, W, 'hand.R'), face)); }
    t.ok(worst < 0.09, `facepalm: hand stays on the face (worst ${worst.toFixed(3)} m)`); }
  // cheer: both hands above the head at the top
  { const W = P('cheer', 0.72); t.ok(tailAt(S, W, 'hand.L')[1] > headTop && tailAt(S, W, 'hand.R')[1] > headTop, 'cheer: both hands above the head'); }
  // cheer crouches: the hips drop with the feet planted (bare rig)
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'cheer' }]), W0 = t.pose(r.state, 'cheer', 0), W = t.pose(r.state, 'cheer', 0.3);
    const dy = W0.get('hips').p[1] - W.get('hips').p[1], df = Math.max(...['foot.L', 'foot.R'].map((f) => dist(tailAt(r.state, W0, f), tailAt(r.state, W, f))));
    t.ok(dy > 0.04 && df < 0.02, `cheer: crouches ${dy.toFixed(3)} m with the feet planted (${df.toFixed(3)} m)`); }
  // shush: the finger at the lips
  { const W = P('shush', 1.0), lips = carried(S, W, 'head', [0, 1.635, 0.125]); t.ok(dist(tailAt(S, W, 'hand.R'), lips) < 0.06, `shush: finger at the lips (${dist(tailAt(S, W, 'hand.R'), lips).toFixed(3)} m)`); }
  // think: the knuckles at the chin, the elbow in front of the ribs, the other palm under that elbow
  { const W = P('think', 1.0), chin = carried(S, W, 'head', [0, 1.6, 0.08]), knuck = along(S, W, 'hand.R', 0.65), elbow = W.get('lowerArm.R').p, chestF = along(S, W, 'chest', 0.5);
    const cup = dist(along(S, W, 'hand.L', 0.5), elbow);
    t.ok(dist(knuck, chin) < 0.07 && elbow[2] > chestF[2] + 0.1 && cup < 0.1, `think: knuckles ${dist(knuck, chin).toFixed(3)} m from the chin, elbow ${(elbow[2] - chestF[2]).toFixed(2)} m in front of the chest, other palm ${cup.toFixed(3)} m from it`); }
  // stretch: the hands high over the head, the arms nearly straight
  { const W = P('stretch', 1.9), hy = Math.min(tailAt(S, W, 'hand.L')[1], tailAt(S, W, 'hand.R')[1]);
    const el = (sd) => { const a = dirOf(S, W, `upperArm.${sd}`), b = dirOf(S, W, `lowerArm.${sd}`); return Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) * 180 / Math.PI; };
    t.ok(hy > headTop + 0.25 && el('L') < 25 && el('R') < 30, `stretch: hands ${(hy - headTop).toFixed(2)} m over the head, elbows ${el('L').toFixed(0)}/${el('R').toFixed(0)} deg`); }
  // head_shake: yaw alternates
  // (big enough to read on a round head: the face turns > 27 deg each way on the first shakes)
  { const y = (tt) => rot(P('head_shake', tt).get('head').q, [0, 0, 1])[0]; t.ok(y(0.38) > 0.45 && y(0.56) < -0.45, `head_shake: turns both ways, broadly (${y(0.38).toFixed(2)}, ${y(0.56).toFixed(2)})`); }
  // talk: the hands move a lot over the loop (gesticulating), both of them
  { const c = S.clips.find((x) => x.name === 'talk'); let travel = { L: 0, R: 0 }, prev = null;
    for (let i = 0; i <= 60; i++) { const W = P('talk', (c.duration * i) / 60), h = { L: tailAt(S, W, 'hand.L'), R: tailAt(S, W, 'hand.R') }; if (prev) for (const s of ['L', 'R']) travel[s] += dist(h[s], prev[s]); prev = h; }
    t.ok(travel.L > 0.5 && travel.R > 0.7 && c.loop !== false, `talk: loops, the hands travel (L ${travel.L.toFixed(2)} m, R ${travel.R.toFixed(2)} m)`); }
  // listen: the head tilts one way and then the other (roll changes sign), and nods
  { const roll = (tt) => rot(P('listen', tt).get('head').q, [1, 0, 0])[1]; const r1 = roll(0.6), r2 = roll(2.1);
    t.ok(Math.sign(r1) !== Math.sign(r2) && Math.abs(r1) > 0.08 && Math.abs(r2) > 0.08, `listen: tilts both ways (${r1.toFixed(2)}, ${r2.toFixed(2)})`); }
  // arms_crossed: each hand rests on the other side of the chest, the right forearm in front of the left
  { const W = P('arms_crossed', 1.0), hr = along(S, W, 'hand.R', 0.6), hl = along(S, W, 'hand.L', 0.55), mr = along(S, W, 'lowerArm.R', 0.6), ml = along(S, W, 'lowerArm.L', 0.6);
    t.ok(hr[0] > 0.05 && hl[0] < -0.05 && mr[2] > ml[2] && hr[1] < headTop - 0.4, `arms_crossed: hands on the far sides (R x ${hr[0].toFixed(2)}, L x ${hl[0].toFixed(2)}), right forearm in front (${mr[2].toFixed(2)} > ${ml[2].toFixed(2)})`); }
  // fist_shake: the fist is up by the crown and shakes; the hand is curled hard at the wrist (a fist, not a wave's
  // straight hand); the head tips up to glare at it while the chest leans in; the other arm is bent, not hanging
  const bendAt = (state, W, a, b) => { const u = dirOf(state, W, a), v = dirOf(state, W, b); return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * 180 / Math.PI; };
  { const ys = [1.0, 1.05, 1.1, 1.15].map((tt) => along(S, P('fist_shake', tt), 'hand.R', 0)); const spread = Math.max(...ys.map((a) => Math.max(...ys.map((b) => dist(a, b)))));
    t.ok(ys.every((h) => h[1] > headTop - 0.05) && spread > 0.02, `fist_shake: fist up by the crown (wrist ${ys[0][1].toFixed(2)}) and shaking (${spread.toFixed(3)} m)`);
    const W = P('fist_shake', 1.0), curl = bendAt(S, W, 'lowerArm.R', 'hand.R'), look = rot(W.get('head').q, [0, 0, 1])[1], lean = rot(W.get('chest').q, [0, 1, 0])[2], low = bendAt(S, W, 'upperArm.L', 'lowerArm.L');
    t.ok(curl > 70 && look > 0.2 && lean > 0.2 && low > 40, `fist_shake: a curled fist (${curl.toFixed(0)} deg at the wrist), head up (${look.toFixed(2)}), chest leaning in (${lean.toFixed(2)}), the low arm bent (${low.toFixed(0)} deg)`); }
  // shiver loops closed by itself and trembles
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'shiver' }]), c = r.state.clips[0]; t.ok(c.loop !== false && !r.results.at(-1).warn, 'shiver: a clean loop');
    const qs = [0.1, 0.13, 0.16].map((tt) => t.pose(r.state, 'shiver', tt).get('head').q[1]); t.ok(Math.max(...qs) - Math.min(...qs) > 0.005, 'shiver: the head trembles');
    // it must not read as arms_crossed: the hands grip high on the opposite upper arms with the forearms in a steep X
    // (crossed arms are level), the hands rub up and down, and the knees press together while the feet stay put
    const st = r.state, W0 = t.pose(st, 'shiver', 0), B0 = new Map(st.bones.map((b) => [b.name, { p: b.head }])); // (bind: bone heads)
    const fy = (sd) => Math.abs(dirOf(st, W0, `lowerArm.${sd}`)[1]), hr = along(st, W0, 'hand.R', 0.5), hl = along(st, W0, 'hand.L', 0.5);
    t.ok(fy('L') > 0.3 && fy('R') > 0.3 && hr[0] > 0.08 && hl[0] < -0.08 && hr[1] > 1.3 && hl[1] > 1.3, `shiver: hands high on the far upper arms (R ${hr.map((v) => v.toFixed(2))}, L ${hl.map((v) => v.toFixed(2))}), forearms steep (${fy('L').toFixed(2)}, ${fy('R').toFixed(2)})`);
    let lo = 9, hi = -9; for (let i = 0; i <= 40; i++) { const y = along(st, t.pose(st, 'shiver', (c.duration * i) / 40), 'hand.R', 0)[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    t.ok(hi - lo > 0.025, `shiver: the hands rub the arms (${(hi - lo).toFixed(3)} m)`);
    const kn = (W) => dist(W.get('lowerLeg.L').p, W.get('lowerLeg.R').p), ft = Math.max(dist(W0.get('foot.L').p, B0.get('foot.L').p), dist(W0.get('foot.R').p, B0.get('foot.R').p));
    t.ok(kn(B0) - kn(W0) > 0.04 && ft < 0.02, `shiver: knees together (${kn(B0).toFixed(3)} -> ${kn(W0).toFixed(3)} m), feet stay (${ft.toFixed(3)} m)`); }
  // beckon: the curl stays out in front (wrist ahead of the chest, below the chin), and the hand flicks hard at the wrist
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'beckon' }]), st = r.state, W = t.pose(st, 'beckon', 0.73);
    const wr = along(st, W, 'hand.R', 0), tip = tailAt(st, W, 'hand.R'), chin = bone(st, 'head').head[1], flick = bendAt(st, W, 'lowerArm.R', 'hand.R'), fl0 = bendAt(st, t.pose(st, 'beckon', 0.45), 'lowerArm.R', 'hand.R');
    t.ok(wr[2] > 0.25 && tip[1] < chin - 0.05 && flick - fl0 > 60, `beckon: curl out in front (wrist z ${wr[2].toFixed(2)}, tip y ${tip[1].toFixed(2)} < chin ${chin.toFixed(2)}), the hand flicks (${fl0.toFixed(0)} -> ${flick.toFixed(0)} deg)`); }
  // yawn: the slack release falls - the wrist never rises again once it leaves the mouth (no upright-forearm swing)
  { const r = replay([...rigs.humanoid(), { op: 'procedural_clip', kind: 'idle' }, { op: 'gesture', kind: 'yawn' }, { op: 'gesture', kind: 'yawn', into: 'idle', name: 'yi' }]);
    for (const c of ['yawn', 'yi']) { let prev = 9, rise = 0, at = 0; for (let i = 0; i <= 33; i++) { const tt = 1.8 + i / 30, y = along(r.state, t.pose(r.state, c, tt), 'hand.R', 0)[1]; if (y - prev > rise) { rise = y - prev; at = tt; } prev = y; }
      t.ok(rise < 0.01, `${c}: the release falls straight down (worst rise ${rise.toFixed(3)} m at ${at.toFixed(2)})`); } }
  // the hand rides the head: salute on a chibi (big head) still lands
  { const r = replay([{ op: 'new_skeleton', template: 'humanoid', flesh: true, params: { height: 1, headSize: 1.6, legLength: 0.8 } }, { op: 'gesture', kind: 'salute' }]); t.ok(!r.results.at(-1).warn, 'salute on a chibi'); }

  // ---- amount: a subtle take is subtle, a broad one is clamped where it would break
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'cheer', amount: 0.3 }]), W = t.pose(r.state, 'cheer', 0.72);
    t.ok(tailAt(r.state, W, 'hand.L')[1] < bone(r.state, 'head').head[1], `cheer amount 0.3: the arms do not go all the way up (${tailAt(r.state, W, 'hand.L')[1].toFixed(2)})`); }
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'look_around', amount: 2 }]); let top = 0;
    for (let i = 0; i <= 30; i++) { const W = t.pose(r.state, 'look_around', (r.state.clips[0].duration * i) / 30), f = rot(W.get('head').q, [0, 0, 1]); top = Math.max(top, Math.abs(Math.atan2(f[0], f[2])) * 180 / Math.PI); }
    t.ok(top < 92 && r.results.at(-1).notes?.some((n) => /held to 90/.test(n)), `look_around amount 2: the head turns at most ${top.toFixed(0)} deg (no owl heads), with a note`); }
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'bow', amount: 2 }]); t.ok(r.results.at(-1).notes?.some((n) => /held to 80/.test(n)), 'bow amount 2: depth held to 80 with a note'); }

  // ---- rigs that are not the template
  { const r = replay([...rigify(), { op: 'gesture', kind: 'wave' }]), c = r.state.clips[0];
    t.ok(['upper_arm.R', 'forearm.R', 'hand.R'].every((b) => c.quats?.[b]) && !c.quats?.['shoulder.R']?.some?.((k) => Math.abs(k[1][0]) > 0.3), 'Rigify names: the arm is upper_arm/forearm/hand (not the clavicle)'); }
  { const r = replay([...rigify(), { op: 'gesture', kind: 'salute' }]), W = t.pose(r.state, 'salute', 1.0), tip = tailAt(r.state, W, 'hand.R'), hc = along(r.state, W, 'head', 0.45);
    t.ok(dist(tip, hc) < 0.2, `Rigify names: the salute reaches the head (${dist(tip, hc).toFixed(3)} m)`); }
  { const r = replay([...mixamo(), { op: 'gesture', kind: 'salute' }, { op: 'gesture', kind: 'clap' }]), c = r.state.clips[0];
    t.ok(c.quats?.RightArm && c.quats?.RightForeArm && c.quats?.RightHand, 'Mixamo names: RightArm/RightForeArm/RightHand are found'); }
  { const odd = [B('torso', null, [0, 1, 0], [0, 1.5, 0]), B('head', 'torso', [0, 1.5, 0], [0, 1.75, 0]), B('limbA', 'torso', [-0.18, 1.45, 0], [-0.45, 1.2, 0]), B('limbB', 'limbA', [-0.45, 1.2, 0], [-0.62, 1.0, 0]), B('limbC', 'limbB', [-0.62, 1.0, 0], [-0.7, 0.92, 0])];
    const e = t.err(() => replay([...odd, { op: 'gesture', kind: 'wave' }]));
    t.ok(/needs a right arm.*this rig has.*arm:"<upper-arm bone>"/.test(e), `odd names: the error says to pass arm (${e.slice(0, 120)})`);
    const r = replay([...odd, { op: 'gesture', kind: 'wave', arm: 'limbA' }]); t.ok(r.state.clips[0].quats?.limbB, 'arm param: names the arm on an odd rig');
    t.ok(/did you mean 'limbA'/.test(t.err(() => replay([...odd, { op: 'gesture', kind: 'wave', arm: 'limbAA' }]))), 'arm param: did-you-mean for a typo'); }
  // a round goblin: hands go ON the belly, not into it
  { const r = replay([...goblin(), { op: 'gesture', kind: 'laugh' }, { op: 'gesture', kind: 'think' }, { op: 'gesture', kind: 'arms_crossed' }, { op: 'gesture', kind: 'talk' }, { op: 'gesture', kind: 'shiver' }]);
    // (its shoulders sit on the belly's surface, so the elbow end of a forearm folded round it may touch: from mid-forearm on)
    for (const k of ['laugh', 'think', 'arms_crossed', 'talk', 'shiver']) { const pen = trunkPen(r.state, k, 20, [0.45, 0.7, 0.95]); t.ok(pen.worst > 0.9, `goblin ${k}: forearms and hands stay out of the belly (worst ${pen.worst.toFixed(2)}: ${pen.at})`); }
    const W = t.pose(r.state, 'laugh', 1.2), hand = along(r.state, W, 'hand.R', 0.8), cw = along(r.state, W, 'body', 0.5), l = rot(qinv(W.get('body').q), hand.map((v, i) => v - cw[i]));
    const d = Math.hypot(l[0] / 0.3, l[1] / 0.25, l[2] / 0.28); t.ok(d > 0.95 && d < 1.3, `goblin laugh: the hand is on the belly surface (${d.toFixed(2)} radii)`); }
  // a cape is not a hat
  { const r = replay([...rigs.humanoid(), B('cape_1', 'chest', [0, 1.45, -0.12], [0, 1.0, -0.16]), { op: 'gesture', kind: 'tip_hat' }]);
    t.ok(!r.state.clips[0].quats?.cape_1 && !r.state.clips[0].moves?.cape_1 && r.results.at(-1).notes?.some((n) => /no hat bone/.test(n)), 'tip_hat: a cape bone is not taken for the hat'); }
  // four-legged rigs: arm kinds refuse with a reason, head kinds work
  { const q = rigs.quadruped();
    t.ok(/upright characters.*nod, head_shake, look_around, listen/.test(t.err(() => replay([...q, { op: 'gesture', kind: 'wave' }]))), 'quadruped: wave says it is for upright rigs and names the head kinds');
    t.ok(/upright/.test(t.err(() => replay([...q, { op: 'gesture', kind: 'bow' }]))) && /upright/.test(t.err(() => replay([...q, { op: 'gesture', kind: 'shrug' }]))), 'quadruped: bow and shrug refuse too');
    const r = replay([...q, { op: 'gesture', kind: 'nod' }, { op: 'gesture', kind: 'listen' }]); t.ok(r.results.slice(-2).every((x) => !x.warn), 'quadruped: nod and listen work'); }

  // ---- arm IK rigs: the IK target is moved, the hand still lands
  { const r = replay([...rigs.humanoid(), { op: 'add_ik', chain: ['upperArm.R', 'lowerArm.R'], mirror: true }, { op: 'gesture', kind: 'clap' }, { op: 'gesture', kind: 'salute' }]);
    const c = r.state.clips.find((x) => x.name === 'clap');
    t.ok(c.moves?.['lowerArm_target.R'] && !r.results.slice(-2).some((x) => x.warn), 'IK arms: clap moves the IK targets, no warnings');
    let lo = 9; for (let i = 12; i < 50; i++) { const W = t.pose(r.state, 'clap', i / 30); lo = Math.min(lo, dist(along(r.state, W, 'hand.L', 0.45), along(r.state, W, 'hand.R', 0.45))); }
    t.ok(lo < 0.09, `IK arms: clap palms still meet (${lo.toFixed(3)} m)`); }

  // ---- errors teach
  const noArms = [{ op: 'add_bone', name: 'body', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_bone', name: 'head', parent: 'body', head: [0, 1, 0], tail: [0, 1.3, 0] }];
  t.ok(/needs a right arm.*this rig has/.test(t.err(() => replay([...noArms, { op: 'gesture', kind: 'wave' }]))), 'wave: helpful error without arms');
  { const e = t.err(() => replay([...noArms, { op: 'gesture', kind: 'clap' }])); t.ok(/needs a left arm/.test(e) && !/side:/.test(e) && /arms:/.test(e), `clap: helpful error without arms, no side hint (${e.slice(-90)})`); }
  { const oneArm = [...rigs.humanoid()].concat([]); const r = replay(oneArm); void r;
    const left = [B('body', null, [0, 1, 0], [0, 1.5, 0]), B('head', 'body', [0, 1.5, 0], [0, 1.75, 0]), B('upperArm.L', 'body', [0.18, 1.45, 0], [0.45, 1.2, 0]), B('lowerArm.L', 'upperArm.L', [0.45, 1.2, 0], [0.62, 1.0, 0])];
    t.ok(/side:"L"/.test(t.err(() => replay([...left, { op: 'gesture', kind: 'wave' }]))), 'wave: a rig with only a left arm suggests side:"L"'); }
  t.ok(/wings wing_1/.test(t.err(() => replay([{ op: 'new_skeleton', template: 'bird' }, { op: 'gesture', kind: 'salute' }]))), 'bird: the error lists the wings');
  t.ok(/tip_hat\.hat: no bone 'bowler'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'tip_hat', hat: 'bowler' }]))), 'tip_hat: helpful error for a missing hat bone');
  t.ok(/one of R\|L/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'salute', side: 'left' }]))), 'side must be R or L');
  { const e = t.err(() => replay([{ op: 'add_bone', name: 'x', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'gesture', kind: 'nod' }])); t.ok(/needs a head bone.*Pass head:/.test(e) && !/the a param/.test(e), `nod: helpful error without a head (${e.slice(-60)})`); }
  t.ok(/salute\.head: no bone 'haed'.*did you mean 'head'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'salute', head: 'haed' }]))), 'head param: did-you-mean for a typo');
  t.ok(/point\.target.*did you mean 'chest'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'point', target: 'chst.mid' }]))), 'point: a typo in the target bone gets a did-you-mean');
  t.ok(/did you mean 'count'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'nod', cont: 2 }]))), 'gesture param typo hint');
  t.ok(/did you mean 'nod'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'nodd' }]))), 'gesture kind typo hint');
  t.ok(/unknown param 'side'/.test(t.err(() => replay([...rigs.humanoid(), { op: 'gesture', kind: 'flinch', side: 'L' }]))) && replay([...rigs.humanoid(), { op: 'gesture', kind: 'flinch', from: 'L' }]), 'flinch: the scare direction is from (not side)');
  // counts are whole numbers
  { const r = replay([...rigs.humanoid(), { op: 'gesture', kind: 'nod', count: 2.5 }]), c = r.state.clips[0], a0 = t.pose(r.state, 'nod', 0), z0 = t.pose(r.state, 'nod', c.duration);
    t.ok(r.results.at(-1).notes?.some((n) => /rounded to 3/.test(n)) && qang(a0.get('head').q, z0.get('head').q) < 0.1, 'nod count 2.5: rounded to 3 and ends on the start pose'); }
  // into a 1.1 s walk the wave gets two whole loops of it, and the reply gives the real length
  { const r = replay([...rigs.humanoidWalk(), { op: 'gesture', kind: 'wave', into: 'walk' }]); t.ok(Math.abs(r.results.at(-1).duration - 2.2) < 1e-6 && Math.abs(r.state.clips[0].duration - 2.2) < 1e-6, 'wave into walk: two whole walk loops (2.20 s), and the reply says so'); }

  // ---- GLB plays the solve
  for (const k of ['nod', 'wave', 'clap', 'bow']) t.ok(!(await glbOk(`${k}_t`, [...rigs.humanoidWalk(), { op: 'gesture', kind: k, into: 'walk' }])), `${k}: GLB plays the solve`);
  t.ok(!(await glbOk('tiphat_t', [...humanoidHat(), { op: 'gesture', kind: 'tip_hat' }])), 'tip_hat: GLB plays the solve');
  t.ok(!(await glbOk('shiver_t', [...rigs.humanoid(), { op: 'gesture', kind: 'shiver' }])), 'shiver: GLB plays the solve');
  t.ok(!(await glbOk('talk_t', [...rigs.humanoidIdle(), { op: 'gesture', kind: 'talk', into: 'idle' }])), 'talk: GLB plays the solve');
  t.ok(!(await glbOk('think_t', [...rigs.humanoid(), { op: 'gesture', kind: 'think' }])), 'think: GLB plays the solve');
  t.ok(!(await glbOk('cheer_t', [...rigs.humanoid(), { op: 'gesture', kind: 'cheer' }])), 'cheer (with the crouch): GLB plays the solve');
}
