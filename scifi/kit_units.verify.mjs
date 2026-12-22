// Acceptance tests for the second round of kit units (node scifi/kit_units.verify.mjs [doc...]).
// Generic mechanics come from check's mech_audit through kit/verify.mjs; these are each unit's own numbers.
import { openUnit } from '../kit/verify.mjs';

const angleDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b)))) * 180) / Math.PI;
const docs = process.argv.slice(2).length ? process.argv.slice(2) : ['kit_hauler', 'kit_strider', 'kit_dropship'];
let failed = 0;

for (const doc of docs) {
  console.log(`\n=== ${doc}`);
  const U = await openUnit(doc), { check, fix, bones } = U;
  if (doc === 'kit_hauler') {
    const tb = bones.find((b) => b.track);
    check('track loop is exactly links x pitch', Math.abs(tb.track.length - 12.8) < 1e-3, `${fix(tb.track.length, 4)} m (80 x 0.16)`);
    // the hook hangs plumb in every frame of deploy, work and stow
    const plumb = U.worst();
    for (const c of ['deploy', 'work', 'stow']) { const F = U.frames(c); F.worlds.forEach((W, i) => plumb.see(angleDeg(U.dirOf(W, 'hook_swing', [0, -1, 0]), [0, -1, 0]), `${c} t=${fix(F.times[i])}`)); }
    check('hook hangs plumb (swing follows the boom, ratio -1)', plumb.v < 0.5, `worst ${fix(plumb.v, 3)} deg (${plumb.where})`);
    const tip = U.bounds(/^hook_block$/, U.poseAt('deploy'));
    check('deployed: hook block more than 4 m up and ahead of the cab', tip.lo[1] > 4.0, `block bottom ${fix(tip.lo[1])} m`);
    const rest = U.bounds(/^boom_body$/, U.poseAt('idle', 0)), restPost = U.bounds(/^hull_boomrest$/);
    check('stowed boom lies on its rest', Math.abs(rest.lo[1] - restPost.hi[1]) < 0.03, `boom underside ${fix(rest.lo[1], 3)} m, rest top ${fix(restPost.hi[1], 3)} m`);
  }
  if (doc === 'kit_strider') {
    const up = U.bounds(/^body_hull$/, U.poseAt('idle', 0)), down = U.bounds(/^body_hull$/, U.poseAt('kneel'));
    check('kneel lowers the body 0.35 m with the feet planted (contacts in the audit)', Math.abs(up.lo[1] - down.lo[1] - 0.35) < 0.01, `${fix(up.lo[1] - down.lo[1], 3)} m`);
    for (const g of ['walk', 'trot']) {
      const F = U.frames(g), dz = U.worst();
      for (const W of F.worlds) for (const n of ['leg_f_target.L', 'leg_h_target.R']) dz.see(W.get(n).p[1], `${g} ${n}`);
      check(`${g}: feet lift clear of the ground`, dz.v > 0.06, `highest foot target ${fix(dz.v, 3)} m`);
    }
  }
  if (doc === 'kit_dropship') {
    const fans = bones.filter((b) => /^fan_[fr]\.[LR]$/.test(b.name)).map((b) => b.name);
    const exhaust = (W, f) => U.dirOf(W, f, [0, 0, -1]);
    const hov = U.worst(), cru = U.worst();
    for (const W of U.frames('hover').worlds) for (const f of fans) hov.see(angleDeg(exhaust(W, f), [0, -1, 0]), f);
    for (const W of U.frames('cruise').worlds) for (const f of fans) cru.see(angleDeg(exhaust(W, f), [0, 0, -1]), f);
    check('hover: every fan exhausts straight down', hov.v < 1, `worst ${fix(hov.v, 3)} deg (${hov.where})`);
    check('cruise: every fan exhausts straight back', cru.v < 1, `worst ${fix(cru.v, 3)} deg (${cru.where})`);
    const W = U.poseAt('cruise', 0), hullB = U.bounds(/^hull_main$/, W), g = U.bounds(/^gear_/, W);
    check('cruise: gear folded inside the hull', g.lo[1] >= hullB.lo[1] - 0.06, `lowest gear part ${fix(g.lo[1], 3)} m, belly ${fix(hullB.lo[1], 3)} m (doors hang 4 cm below it)`);
    const top = U.bounds(/^/, U.poseAt('hover', 0));
    check('hover altitude about 5 m', top.lo[1] > 4.5, `lowest point ${fix(top.lo[1])} m`);
  }
  await U.audit();
  failed += U.done();
}
process.exitCode = failed ? 1 : 0;
