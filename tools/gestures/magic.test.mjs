// magic family: hover, orbit, spin (core/gestures/magic.js), and the crystal solid shortcut
import { normalizeOps } from '../../mcp/lite.js';
import { crystalPoints } from '../../core/gestures/magic.js';

export default async function (t) {
  const { replay, rigs } = t;
  const run = (ops) => { const { state, results } = replay(ops); return { state, r: results.at(-1) }; };
  const clipOf = (state, n) => state.clips.find((c) => c.name === n);
  const near = (a, b, e) => [a].flat().every((x, i) => Math.abs(x - [b].flat()[i]) < e);
  const closes = (c) => ['keys', 'quats', 'moves', 'scales'].every((f) => Object.values(c[f] || {}).every((l) => near(l[0][1], l.at(-1)[1], 2e-3) || (f === 'quats' && near(l[0][1], l.at(-1)[1].map((x) => -x), 2e-3))));
  const body = () => [{ op: 'add_bone', name: 'body', head: [0, 0.4, 0], tail: [0, 1.2, 0] }, { op: 'add_solid', name: 'core', kind: 'box', center: [0, 0.8, 0], size: [0.3, 0.6, 0.3], bone: 'body' }];

  // ---- hover: lifted the whole time, bobbing, loop closes
  {
    const { state, r } = run([...rigs.humanoid(), { op: 'gesture', kind: 'hover', height: 0.3 }]);
    const c = clipOf(state, 'hover');
    let lo = 9, hi = -9;
    for (let i = 0; i <= 24; i++) { const y = t.pose(state, 'hover', (c.duration * i) / 24).get('hips').p[1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const bind = state.bones.find((b) => b.name === 'hips').head[1];
    t.ok(lo > bind + 0.2 && hi < bind + 0.42 && hi - lo > 0.02, `hover: the hips float ${(lo - bind).toFixed(2)}..${(hi - bind).toFixed(2)} m up and bob`);
    t.ok(!r.warn && closes(c), `hover: loops cleanly ${JSON.stringify(r.warn)}`);
  }
  // ---- orbit: makes its pieces, they circle the centre and come back round
  {
    const { state, r } = run([...body(), { op: 'gesture', kind: 'orbit', count: 5, shape: 'crystal' }]);
    const sats = r.addedBones.filter((b) => /^orbit_crystal/.test(b));
    t.ok(sats.length === 5 && r.addedParts.length === 5, `orbit: 5 crystal pieces with parts (${sats.length} bones, ${r.addedParts.length} parts)`);
    const c = clipOf(state, 'orbit'), s0 = sats[0];
    const ang = (time) => { const p = t.pose(state, 'orbit', time).get(s0).p; return Math.atan2(p[2], p[0]); };
    const a0 = ang(0), aq = ang(c.duration / 4), a1 = ang(c.duration * 0.999);
    t.ok(Math.abs(Math.abs(((aq - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) - Math.PI / 2) < 0.35, `orbit: a quarter of the clip moves a piece a quarter turn (${((aq - a0) / Math.PI * 180).toFixed(0)} deg)`);
    t.ok(Math.abs(Math.sin(a1 - a0)) < 0.05 && !r.warn && closes(c), `orbit: back where it started at the loop ${JSON.stringify(r.warn)}`);
    t.ok(!(await t.glbExact('gx_magic_orbit_t', [...body(), { op: 'gesture', kind: 'orbit', count: 3 }])), 'orbit: GLB plays the solve');
    const into = run([...rigs.humanoid(), { op: 'gesture', kind: 'hover' }, { op: 'gesture', kind: 'orbit', into: 'hover', shape: 'orb', glow: 0.6 }]);
    t.ok(into.r.clip === 'hover' && into.r.addedParts.length === 5 && !into.r.warn, 'orbit into hover: orbs added to the floating clip');
  }
  // ---- spin: one full turn per period, loop closes
  {
    const { state, r } = run([...body(), { op: 'gesture', kind: 'spin', bone: 'body', period: 2 }]);
    const c = clipOf(state, 'spin');
    const yaw = (time) => { const q = t.pose(state, 'spin', time).get('body').q; return 2 * Math.atan2(q[1], q[3]); };
    t.ok(Math.abs(Math.abs(yaw(0.5)) - Math.PI / 2) < 0.1 && closes(c), `spin: a quarter turn at a quarter period (${(yaw(0.5) / Math.PI * 180).toFixed(0)} deg), loop closes`);
    t.ok(/bone/.test(t.err(() => replay([...body(), { op: 'gesture', kind: 'spin', bone: 'bodyy' }]))), 'spin: a wrong bone names the param');
    const dflt = run([{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'top', parent: 'root', head: [0, 0.2, 0], tail: [0, 0.6, 0] }, { op: 'gesture', kind: 'spin' }]);
    t.ok(dflt.r.clip === 'spin' && Object.keys(clipOf(dflt.state, 'spin').quats || {}).includes('root'), 'spin with no bone turns the root (the whole model)');
  }
  // ---- point params that name a PART or a bone by its words
  {
    const rig = () => [{ op: 'add_bone', name: 'body', head: [0, 0.3, 0], tail: [0, 0.8, 0] }, { op: 'add_bone', name: 'exhaust_cap', parent: 'body', head: [0.3, 0.4, -0.4], tail: [0.3, 0.45, -0.45] },
      { op: 'add_solid', name: 'tap', kind: 'cylinder', from: [0.2, 0.7, 0], to: [0.35, 0.7, 0], radius: 0.02, bone: 'body' }];
    const a = run([...rig(), { op: 'gesture', kind: 'drip', from: 'tap.tail' }]);
    const drop = a.state.bones.find((b) => a.r.addedBones.includes(b.name));
    t.ok(drop && Math.abs(drop.head[0] - 0.35) < 0.06, `drip from:'tap.tail' (a solid) drips at the tap's end (x ${drop?.head[0].toFixed(2)})`);
    const b = run([...rig(), { op: 'gesture', kind: 'smoke', from: 'exhaust.tail' }]);
    t.ok(b.r.clip === 'smoke', "smoke from:'exhaust.tail' finds the bone exhaust_cap by its word");
    const e = t.err(() => replay([...rig(), { op: 'gesture', kind: 'drip', from: 'spout.tail' }]));
    t.ok(/no bone or part named 'spout'/.test(e) && /Parts: tap/.test(e), 'a name that is neither lists the bones and the parts');
    const { ops } = normalizeOps([{ op: 'gesture', kind: 'sparkle', from: 'wand' }]);
    t.ok(ops[0].at === 'wand', "a plain name in from goes to the kind's point param (sparkle at:'wand')");
  }
  // ---- edit_solid on a flesh shape (and the reverse) is done with the op that edits it
  {
    const { expandKindEdits } = await import('../../mcp/lite.js');
    const notes = [], out = expandKindEdits([{ op: 'edit_solid', name: 'bell', set: { color: '#fff' } }, { op: 'edit_shape', id: 'tap', set: { color: '#000' } }], [{ name: 'tap' }], notes, [{ id: 'bell' }]);
    t.ok(out[0].op === 'edit_shape' && out[0].id === 'bell' && out[0].name === undefined && out[1].op === 'edit_solid' && out[1].name === 'tap', 'edit_solid on a shape id -> edit_shape; edit_shape on a solid -> edit_solid');
    const e = t.err(() => replay([{ op: 'add_bone', name: 'b', head: [0, 0, 0], tail: [0, 1, 0] }, { op: 'add_shape', id: 'blob', kind: 'ellipsoid', center: [0, 0.5, 0], radii: [0.2, 0.2, 0.2], bone: 'b' }, { op: 'edit_solid', name: 'zzz', set: { color: '#fff' } }]));
    t.ok(/no solids, its body is flesh shapes \(blob\)/.test(e), 'edit_solid on a shapes-only model says to use edit_shape');
    const again = expandKindEdits([{ op: 'add_solid', name: 'hull', kind: 'box', center: [0, 1, 0], size: [1, 1, 1] }], [{ name: 'hull' }], [], []);
    t.ok(again.length === 2 && again[0].op === 'remove_solid' && again[1].op === 'add_solid', 'add_solid under an existing name replaces the old solid');
    const { warnAdvice } = await import('../../mcp/lite.js');
    t.ok(/edit_solid \{name:'hull', translate:\[0, 0\.11, 0\]\}/.test(warnAdvice({ code: 'below-ground', msg: "Parts go under the ground (y = 0, tolerance 10 mm): bind 'hull' 100 mm." })), 'below-ground at rest names the edit_solid translate that lifts it');
  }
  // ---- hop: the whole body leaves the ground and comes back, loop closes
  {
    const { state, r } = run([...rigs.quadruped(), { op: 'gesture', kind: 'hop' }]);
    const c = clipOf(state, 'hop'), bind = state.bones.find((b) => b.name === 'hips').head[1];
    let hi = -9; for (let i = 0; i <= 32; i++) hi = Math.max(hi, t.pose(state, 'hop', (c.duration * i) / 32).get('hips').p[1]);
    t.ok(hi - bind > 0.15 && !r.warn && closes(c), `hop: the quadruped leaves the ground ${(hi - bind).toFixed(2)} m and the loop closes`);
    const fix = normalizeOps([{ op: 'procedural_clip', kind: 'jump' }, { op: 'procedural_clip', kind: 'walk' }]).ops;
    t.ok(fix[0].op === 'gesture' && fix[0].kind === 'hop' && fix[1].op === 'procedural_clip', 'procedural_clip kind jump is read as gesture hop; walk stays procedural');
  }
  // ---- the crystal solid shortcut
  {
    const pts = crystalPoints([0, 1, 0], { length: 0.6, radius: 0.1, sides: 6 });
    const ys = pts.map((p) => p[1]);
    t.ok(pts.length === 14 && Math.abs(Math.max(...ys) - 1.3) < 1e-6 && Math.abs(Math.min(...ys) - 0.7) < 1e-6, 'crystalPoints: 6-sided prism with a tip at each end, the right length');
    const { ops, notes } = normalizeOps([{ op: 'add_solid', kind: 'crystal', center: [0, 0.8, 0], length: 0.5, radius: 0.1, bone: 'body', color: '#7fe3ff' }]);
    t.ok(ops[0].kind === 'hull' && ops[0].points.length === 14 && /faceted hull/.test(notes.join(' ')), 'add_solid kind crystal becomes a faceted hull');
    const { state } = run([{ op: 'add_bone', name: 'body', head: [0, 0.4, 0], tail: [0, 1.2, 0] }, ...ops]);
    t.ok(state.solids.length === 1, 'the crystal hull builds as a solid');
  }
}
