// Acceptance-test harness for a unit's verify script (scifi/<doc>.verify.mjs). It loads the built doc through core/,
// gives posed geometry helpers and a PASS/FAIL table, and turns check's mechanical audit (mech_audit: connectivity,
// overlap at rest, clip seams and loops, planted contacts, ground; clashes, piston travel, IK reach) into test lines,
// so a verify script holds only what is unique to its unit.
//
//   import { openUnit } from '../kit/verify.mjs';
//   const U = await openUnit('scifi_tank');
//   U.check('hull length 7.0 m', Math.abs(len - 7) < 0.1, `${U.fix(len)} m`);
//   await U.audit();          // check's audit as PASS/FAIL lines (put a mech_audit op in the generator)
//   U.done();                 // summary, out/scifi/<doc>_verify.json, exit code (U.done({out: 'out/birds'}) elsewhere)
//
// Measures every faction verify script used to write by hand are built in (all honour scale keys and skinning, and
// walk the frames the GLB carries):
//   U.contract()                         the doc's `contract` as PASS/FAIL lines (footprint, ground, lanes, layering...)
//   U.meta()                             everything measured: sizes, per-clip extents and channels, moves, points
//   U.lowest(clip) -> {y, t}             lowest point in a clip          U.span(clip) -> metres (2 x widest |x|)
//   U.footprintEveryFrame() -> {halfX, halfZ, at: [where, where]}        U.onYaw('yaw') -> {halfX, halfZ} at any heading
//   U.skate({clip, metresPerLoop, contacts: ['toes.L','toes.R']}) -> {skateMm, moveRate, plantedFrames, ...}
//   U.keyedBones(clip)  (hand keys)      U.channels(clip)  (bones the GLB animation moves)
//   U.skinned(clip, t) -> [{part, positions}]   posed vertices of every part   U.bounds(re, W)  posed bounds
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDoc } from '../core/forge.js';
import { clipSampler, worldPose } from '../core/anim.js';
import { clipFrames } from '../core/springs.js';
import { clashCtx, boxPairs, pairOverlap, posedBox, posedPart } from '../core/mech-check.js';
import { quatRotate, sub, add } from '../core/math.js';
import { measurer, measure, measureMove, evaluate, clipChannels, keyedBones, posedPositions } from '../core/contract.js';

import { HOME } from '../core/paths.js'; // the work folder (the checkout itself in a git checkout)
// audit families: problem codes from check, and what passing means
const FAMILIES = [
  ['floating', 'every part connected to the structure in every pose tested'],
  ['overlap', 'no undeclared overlap between parts on different bones at rest'],
  ['clip-seam', 'chained clips join and looping clips close'],
  ['contact', 'planted points stay planted'],
  ['below-ground', 'nothing goes under the ground'],
  ['clash', 'no part collides at a joint limit'],
  ['clip-clash', 'no part collides during a clip (allow_overlap max included)'],
  ['piston-travel', 'pistons stay engaged and never bottom out'],
  ['ik-reach', 'IK targets reached in every clip'],
  ['track-tension', 'track lengths held'],
];

export async function openUnit(doc, { quiet = false } = {}) {
  const fg = openDoc(doc), built = await fg.build(), bones = built.bones, S = fg.state;
  const byBone = new Map(bones.map((b) => [b.name, b]));
  const results = [];
  const U = {
    doc, fg, built, bones, state: S, byBone, results,
    fix: (x, n = 2) => (x == null ? '-' : Number(x).toFixed(n)),
    clip: (n) => { const c = S.clips.find((x) => x.name === n); if (!c) throw new Error(`no clip '${n}' (clips: ${S.clips.map((x) => x.name).join(', ')})`); return c; },
    sampler: (n) => { const c = U.clip(n); return { c, ...clipSampler(c, bones) }; },
    // the frames the GLB carries (30 fps, springs simulated): {times, worlds}. times is a plain array (a Float32Array's
    // .map cannot make strings)
    frames: (n) => { const F = clipFrames(bones, U.clip(n), { settings: S.settings }); return { ...F, times: Array.from(F.times) }; },
    poseAt: (n, t) => { const s = U.sampler(n); return worldPose(bones, s.fn(t ?? s.duration)); },
    // a bind-pose point on `bone`, carried to where pose W puts it
    // (scale keys honoured: a part on a bone scaled to 0 is at the bone's head)
    carry: (W, bone, p) => { const w = W.get(bone), b = byBone.get(bone), d = sub(p, b.head); return add(w.p, quatRotate(w.q, w.s ? [d[0] * w.s[0], d[1] * w.s[1], d[2] * w.s[2]] : d)); },
    dirOf: (W, bone, d) => quatRotate(W.get(bone).q, d),
    parts: (re) => built.parts.filter((p) => re.test(p.name)),
    verts: (p, fn) => { for (let i = 0; i < p.positions.length; i += 3) fn(p.positions[i], p.positions[i + 1], p.positions[i + 2]); },
    // posed bounds of the parts matching re
    bounds(re, W = null) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      // (posed with scale keys, and skinned parts through their weights: it used to carry every part by p.rigid alone)
      for (const p of U.parts(re)) { const P = W ? posedPositions(p, bones, byBone, W) : p.positions; for (let k = 0; k < P.length; k += 3) for (let i = 0; i < 3; i++) { const v = P[k + i]; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; } }
      return { lo, hi, size: hi.map((h, i) => h - lo[i]) };
    },
    // ---- built-in measures (core/contract.js): every frame, scale and skinning honoured
    _M: null,
    get M() { return (U._M ||= measurer(S, built)); },
    meta: () => (U._meta ||= measure(S, built, { moves: fg.doc.moves || null, M: U.M })),
    skinned(n, t) { const W = U.poseAt(n, t); return built.parts.map((part) => ({ part, positions: posedPositions(part, bones, byBone, W) })); },
    lowest(n) { const m = U.meta().clips[n]; if (!m) throw new Error(`no clip '${n}'`); return { y: m.lowest, t: m.lowestAt }; },
    span: (n) => (n ? U.meta().clips[n]?.span : Math.max(U.meta().size.span, ...Object.values(U.meta().clips).map((c) => c.span))),
    footprintEveryFrame: () => U.meta().footprint,
    onYaw(bone = 'yaw', step = 10) {
      const on = U.M.under(bone), b = byBone.get(bone); let halfX = 0, halfZ = 0;
      for (let a = 0; a < 360; a += step) { const h = (a * Math.PI) / 360, q = [0, Math.sin(h), 0, Math.cos(h)]; for (const p of built.parts) { if (!on.has(p.rigid)) continue; U.verts(p, (x, _y, z) => { const r = quatRotate(q, [x - b.head[0], 0, z - b.head[2]]); halfX = Math.max(halfX, Math.abs(r[0] + b.head[0])); halfZ = Math.max(halfZ, Math.abs(r[2] + b.head[2])); }); } }
      return { halfX, halfZ };
    },
    keyedBones: (n) => keyedBones(U.clip(n)),
    channels: (n) => clipChannels(bones, clipFrames(bones, U.clip(n), { settings: S.settings })),
    skate: (move) => measureMove(U.M, move),
    // the doc's contract as test lines (run U.audit() first so chained clips report their seams)
    contract() {
      if (!S.contract) { U.check('doc declares a contract', false, 'add a contract op to the generator (or build it through a project file)'); return null; }
      const ev = evaluate(S, built, { rep: U.report || null, moves: fg.doc.moves || null });
      for (const l of ev.lines) U.check(`contract: ${l.name}`, l.pass, l.value);
      return ev;
    },
    // worst-of accumulator for every-frame measures: const w = U.worst(); w.see(err, 'clip t=..'); w.v, w.where
    worst: (init = -Infinity) => { const w = { v: init, where: null, see(v, where) { if (v > w.v) { w.v = v; w.where = where; } return w; } }; return w; },
    check(name, pass, value) { results.push({ name, pass: !!pass, value: String(value) }); if (!quiet) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${value}`); return pass; },
    // clash context with the doc's own allow_overlap declarations; overlaps(W) = every overlap in pose W between
    // parts on different bones that no declaration covers, or that passes its declared max (absolute volume, cm^3)
    _ctx: null,
    get ctx() { return (U._ctx ||= clashCtx(built, S.overlaps || [])); },
    overlaps(W, { minCm3 = 0.01 } = {}) {
      const out = [];
      for (const pr of boxPairs(U.ctx, W)) {
        const v = pairOverlap(pr, W) * 1e6;
        if (v <= minCm3 || (pr.allow && v <= pr.allow.max)) continue;
        out.push({ a: pr.A.name, b: pr.B.name, cm3: +v.toFixed(3), ...(pr.allow ? { declared: pr.allow.max } : {}) });
      }
      return out.sort((x, y) => y.cm3 - x.cm3);
    },
    // check's mechanical audit as test lines: one PASS/FAIL per family (the doc needs a mech_audit op for the audit
    // families; clashes, piston travel and IK reach are always tested). opts.clips / fast pass through to check.
    async audit({ minScore = 85, ...opts } = {}) {
      const t = Date.now(), rep = await fg.check({ flex: true, ...opts });
      U.report = rep;
      if (!S.audit) U.check('doc declares mech_audit', false, 'add a mech_audit op to the generator (root, chains, contacts...)');
      for (const [code, what] of FAMILIES) {
        const ps = rep.problems.filter((p) => p.code === code);
        const covered = rep.mech?.audit ? true : !['floating', 'overlap', 'clip-seam', 'contact', 'below-ground'].includes(code);
        if (!covered) continue;
        U.check(`audit: ${what}`, ps.length === 0, ps.length ? ps.map((p) => p.msg).join(' || ').slice(0, 900) : auditDetail(code, rep));
      }
      U.check(`check score >= ${minScore}`, rep.score >= minScore, `score ${rep.score}, ${rep.problems.length} problems (${rep.problems.map((p) => p.code).join(', ') || 'none'}), ${Date.now() - t} ms`);
      return rep;
    },
    // out: a folder (-> <out>/<doc>_verify.json) or a .json file; relative to the work folder. Default out/scifi.
    done({ out = null } = {}) {
      U._ctx?.done();
      const fails = results.filter((r) => !r.pass);
      const target = path.resolve(HOME, out || path.join('out', 'scifi')), file = /\.json$/i.test(target) ? target : path.join(target, `${doc}_verify.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ doc, passed: results.length - fails.length, total: results.length, results }, null, 1));
      console.log(`\n${results.length - fails.length}/${results.length} passed${fails.length ? `; FAILED: ${fails.map((f) => f.name).join('; ')}` : ''}`);
      process.exitCode = fails.length ? 1 : 0;
      return fails.length;
    },
  };
  return U;
}

function auditDetail(code, rep) {
  const a = rep.mech?.audit || {};
  switch (code) {
    case 'floating': return a.connectivity ? `${a.connectivity.poses} poses, contact within ${a.connectivity.gapMm} mm` : 'no root declared';
    case 'overlap': return 'declared nesting only';
    case 'clip-seam': return a.seams ? `${a.seams.length} seams/loops, worst ${Math.max(...a.seams.map((s) => s.mm))} mm / ${Math.max(...a.seams.map((s) => s.deg))} deg` : 'none declared';
    case 'contact': return a.contacts ? a.contacts.map((c) => `${c.name} slide ${c.slideMm} mm, height ${c.heightMm} mm`).join('; ') : 'none declared';
    case 'clip-clash': return rep.mech?.clipSamples || 'no rigid parts';
    default: return 'ok';
  }
}

// re-exports a verify script tends to want
export { worldPose, clipSampler, posedBox, posedPart, boxPairs, pairOverlap };
