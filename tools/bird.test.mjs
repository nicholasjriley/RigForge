// Tests of kit/bird.mjs (the bird species card). `npm test` calls runBirdTests(ok); it builds three birds (about 40 s).
//   node tools/bird.test.mjs   runs it alone (through tools/lock-run.mjs on a shared machine)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../core/forge.js';
import { replay } from '../core/ops.js';
import { measure, measurer, measureMove } from '../core/contract.js';
import { quatRotate } from '../core/math.js';
import { posed, looker } from './seen.mjs';
import { bird, birdOps, makePoser, qAxis } from '../kit/bird.mjs';

const DEG = Math.PI / 180;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / DEG;

export async function runBirdTests(ok) {
  const t0 = Date.now();
  // ---- the cards: a small songbird with a crest (spec span 1.5 x D), the same with a wider open wing, a big fan-tailed walker
  const D = 2.0, songbird = (openSpan) => ({ name: 't_songbird', D, kind: 'songbird', wing: { openSpan }, crest: { len: 0.2, base: 0.08, thick: 0.03 }, throat: true,
    colors: { throat: '#dd5f24' }, marks: [{ id: 'pt_breast', frame: 'body', at: [0, 0.5, -0.58], radii: [1.02, 0.86, 0.9], color: '#dd5f24', blend: 0.02 }, { use: 'wingStrip', id: 'wbar', panel: 'arm', t: [0.1, 0.55], s: [0.34, 0.44], color: '#9c8a62', raise: 0.35 }],
    clips: { gait: { kind: 'hop' }, fly: { style: 'bound' } } });
  const cardA = songbird(1.5 * D), cardB = songbird(1.9 * D);
  const cardC = { name: 't_fanbird', D: 6.2, kind: 'big', tail: { fan: { n: 9, open: 85, rest: 14 } }, clips: { gait: { kind: 'walk' }, display: {} } };

  // ---- (e) pure and deterministic; the ops replay
  const A = birdOps(cardA), A2 = birdOps(cardA);
  ok(JSON.stringify(A) === JSON.stringify(A2), 'bird: birdOps is deterministic (two calls give identical JSON)');
  ok(JSON.stringify(cardA) === JSON.stringify(songbird(1.5 * D)), 'bird: birdOps does not change the species card');
  let stA = null;
  try { stA = replay(A.ops).state; } catch (e) { ok(false, `bird: replay(birdOps(card).ops) failed: ${e.message}`); return; }
  ok(['idle', 'hop', 'fly', 'peck'].every((n) => stA.clips.some((c) => c.name === n)), `bird: a songbird card writes idle, hop, fly and peck (${stA.clips.map((c) => c.name).join(', ')})`);
  ok(A.ops.some((o) => o.op === 'mech_audit' && o.contacts?.length === 4), 'bird: the mech_audit carries the planted feet of idle and peck as contacts');
  ok(A.moves.length === 2 && A.moves[0].kind === 'hop' && A.moves[0].metresPerLoop > 0 && A.moves[1].kind === 'fly' && A.moves[1].style === 'bound', `bird: moves list the hop and the flight (${JSON.stringify(A.moves)})`);
  ok(A.facts.warnings.length === 0, `bird: the default clips raise no poser warnings (${A.facts.warnings.join('; ')})`);
  const pref = birdOps({ ...cardA, materialPrefix: 'eu_' }).ops;
  ok(pref.some((o) => o.op === 'add_material' && o.name === 'eu_signal') && !pref.some((o) => typeof o.material === 'string' && o.material.startsWith('bird_')), 'bird: materialPrefix renames every bird_* material');
  let threw = '';
  try { birdOps({ name: 'x' }); } catch (e) { threw = e.message; }
  ok(/name and D/.test(threw), 'bird: a card without D is refused with a message that says what it needs');

  // ---- the poser never drops a key silently: extra leaf bones are keyed, unknown keys are recorded
  {
    const B = bird(cardA), PO = makePoser(B), q = qAxis([1, 0, 0], 20);
    const r = PO.solve({ throat: q, nonsense: q, 'wing_3.L': q });
    ok(r.lq.throat === q, 'bird: makePoser.solve keys an extra leaf bone (throat)');
    ok(B.warnings.length === 2 && /nonsense/.test(B.warnings[0]) && /wing_3\.L/.test(B.warnings[1]), `bird: keys the poser cannot use are recorded in B.warnings, not dropped silently (${B.warnings.length})`);
    let strict = false; try { makePoser(B, { strict: true }).solve({ nonsense: q }); } catch { strict = true; }
    ok(strict, 'bird: makePoser {strict: true} throws on a key it cannot use');
  }

  // ---- (a) the songbird builds clean
  const fgA = new Forge(cardA.name, { ops: A.ops, moves: A.moves });
  const repA = await fgA.check({ flex: true }), builtA = await fgA.build();
  const errs = repA.problems.filter((p) => p.severity === 'error');
  ok(repA.score >= 95, `bird: the songbird card checks at >= 95 (score ${repA.score}: ${repA.problems.filter((p) => p.severity !== 'info').map((p) => p.code).join(', ') || 'no warnings'})`);
  ok(errs.length === 0, `bird: the songbird card has no error problems (${errs.map((p) => `${p.code}: ${p.msg}`).join('; ').slice(0, 300)})`);
  const MA = measurer(fgA.state, builtA), metaA = measure(fgA.state, builtA, { M: MA });

  // ---- (b) the open wing is independent of the folded wing
  const Bo = birdOps(cardB), fgB = new Forge(cardB.name, { ops: Bo.ops });
  const builtB = await fgB.build(), metaB = measure(fgB.state, builtB);
  const spanA = metaA.clips.fly.span, spanB = metaB.clips.fly.span;
  ok(Math.abs(spanA - 1.5 * D) <= 0.1 * 1.5 * D, `bird: the fly clip reaches the spec span 1.5 x D = ${1.5 * D} m within 10% (measured ${spanA})`);
  ok(Math.abs(spanB - 1.9 * D) <= 0.1 * 1.9 * D, `bird: a wider openSpan (${1.9 * D} m) is reached within 10% (measured ${spanB})`);
  ok(spanB > spanA + 0.5, `bird: a larger openSpan gives a wider fly clip (${spanA} -> ${spanB})`);
  ok(Math.abs(metaA.size.width - metaB.size.width) < 0.03 && Math.abs(metaA.size.length - metaB.size.length) < 0.03, `bird: the folded bind pose is the same whatever the open span (width ${metaA.size.width} / ${metaB.size.width}, length ${metaA.size.length} / ${metaB.size.length})`);
  ok(A.facts.wing.openSpan > A.facts.wing.naturalSpan && Bo.facts.wing.openK > A.facts.wing.openK, `bird: facts report the open wing (natural ${A.facts.wing.naturalSpan}, asked ${A.facts.wing.openSpan}, k ${A.facts.wing.openK} / ${Bo.facts.wing.openK})`);
  ok(Math.abs(metaA.clips.idle.span - metaA.size.width) < 0.25, `bird: the wing stays its folded size in idle (span ${metaA.clips.idle.span}, bind width ${metaA.size.width})`);

  // ---- (d) gait foot skate: hop
  const hop = measureMove(MA, { clip: 'hop', kind: 'hop', metresPerLoop: A.moves[0].metresPerLoop });
  ok(hop.plantedFrames > 2 && hop.skateMm < 10, `bird: hop feet plant exactly (skate ${hop.skateMm} mm over ${hop.plantedFrames} planted frames)`);
  ok(Math.abs(hop.seconds * 30 - Math.round(hop.seconds * 30)) < 1e-3, `bird: the hop loop is a whole number of frames (${hop.seconds} s)`);

  // ---- (c) the tail fan opens to the asked angle, on the right sides; (d) walk
  const C = birdOps(cardC), fgC = new Forge(cardC.name, { ops: C.ops, moves: C.moves });
  const builtC = await fgC.build(), MC = measurer(fgC.state, builtC);
  const F = MC.frames('display'), n = 9, dirAt = (W, name) => { const b = MC.byBone.get(name); return quatRotate(W.get(name).q, sub(b.tail, b.head)); };
  if (!MC.byBone.has('tf1') || !MC.byBone.has(`tf${n}`)) ok(false, 'bird: tail.fan adds the feather bones tf1..tfN');
  else {
    let best = null;
    for (const W of F.worlds) { const a = angle(dirAt(W, 'tf1'), dirAt(W, `tf${n}`)); if (!best || a > best.a) best = { a, W }; }
    const mid = dirAt(best.W, `tf${(n + 1) / 2}`), a1 = angle(dirAt(best.W, 'tf1'), mid), a9 = angle(dirAt(best.W, `tf${n}`), mid);
    ok(Math.abs(a1 - 85) <= 5 && Math.abs(a9 - 85) <= 5, `bird: the tail fan opens to the asked +-85 deg (outer feathers at ${a1.toFixed(1)} and ${a9.toFixed(1)} deg from the middle one)`);
    const b1 = MC.byBone.get('tf1'), b9 = MC.byBone.get(`tf${n}`), x1 = dirAt(best.W, 'tf1')[0], x9 = dirAt(best.W, `tf${n}`)[0];
    ok(x1 * x9 < 0 && x1 * (b1.tail[0] - b1.head[0]) > 0 && x9 * (b9.tail[0] - b9.head[0]) > 0, `bird: each fan feather opens to its own side (tf1 x ${x1.toFixed(2)}, tf${n} x ${x9.toFixed(2)})`);
    ok(Math.abs(a1 - a9) < 1, `bird: the fan is symmetric (${a1.toFixed(2)} / ${a9.toFixed(2)})`);
  }
  const walk = measureMove(MC, { clip: 'walk', kind: 'walk', metresPerLoop: C.moves.find((m) => m.kind === 'walk')?.metresPerLoop });
  ok(walk.plantedFrames > 4 && walk.skateMm < 10, `bird: walk feet plant exactly (skate ${walk.skateMm} mm over ${walk.plantedFrames} planted frames)`);
  ok(builtC.stats.tris > 500 && C.facts.tailFan?.open === 85, `bird: the big fan-tailed card builds (${builtC.stats.tris} tris, fan ${JSON.stringify(C.facts.tailFan)})`);
  await runFlyerTests(ok);
  return { seconds: (Date.now() - t0) / 1000, score: repA.score, spanA, spanB, hop: hop.skateMm, walk: walk.skateMm, tris: [builtA.stats.tris, builtB.stats.tris, builtC.stats.tris] };
}

// the shipped flyers: the feet are outside the body in flight (the eagle's were folded into its belly, a hummingbird's ran up into its chest)
export async function runFlyerTests(ok) {
  for (const [type, ...shots] of [['eagle', ['soar', 1], ['flap', 0.4], ['stoop', 0.05], ['stoop', 0.17], ['stoop', 0.4]], ['hummingbird', ['hover', 0.1], ['fly', 0.1]], ['songbird', ['fly', 0.1]]]) {
    const m = await posed(JSON.parse(fs.readFileSync(new URL(`../bases/${type}.json`, import.meta.url), 'utf8')).ops), toes = new Set(m.bones.flatMap((b, i) => (/^toes/.test(b.name) ? [i] : [])));
    const foot = (p, i) => [0, 1, 2, 3].reduce((s, j) => s + (toes.has(p.joints[i * 4 + j]) ? p.weights[i * 4 + j] : 0), 0) > 0.6;
    for (const [clip, t] of shots) {
      const parts = m.at(clip, t), look = looker(parts, (p, tri) => !tri.some((i) => foot(p, i))); let n = 0, clear = 0;
      for (const p of parts) for (let i = 0; i < p.positions.length / 3; i++) if (foot(p, i)) { n++; if (!look([...p.positions.slice(i * 3, i * 3 + 3)], [0, -1, 0])) clear++; }
      ok(n > 20 && clear > n * 0.75, `${type} ${clip} at ${t} s: ${clear} of ${n} points of the feet are clear of the body, seen from below`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let pass = 0, fail = 0;
  const r = await runBirdTests((cond, msg) => { if (cond) pass++; else fail++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); });
  console.log(`${pass} passed, ${fail} failed${r ? ` in ${r.seconds.toFixed(1)} s` : ''}`);
  process.exit(fail ? 1 : 0);
}
