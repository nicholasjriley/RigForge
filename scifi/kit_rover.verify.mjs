// Acceptance tests for kit_rover (node scifi/kit_rover.verify.mjs). Generic mechanics come from check's mech_audit
// (declared in the generator) through kit/verify.mjs; this file holds only the rover's own numbers.
import { openUnit } from '../kit/verify.mjs';

const U = await openUnit('kit_rover');
const { check, fix, bones } = U;

const all = U.bounds(/./);
check('size: about 4.5 m long', Math.abs(all.size[2] - 4.5) < 0.3, `${fix(all.size[2])} m long, ${fix(all.size[0])} m wide, ${fix(all.size[1])} m tall`);
check('six wheels, four of them steered', bones.filter((b) => /^wheel_/.test(b.name) && b.joint?.type === 'hinge').length === 6 && bones.filter((b) => /^steer_/.test(b.name)).length === 4, 'wheel and steer joints present');
const S = U.state;
check('at least 60 solids', S.solids.length >= 60, `${S.solids.length} solids`);

// mast deployed: upright and tall; stowed: lies along the deck below the roofline + 0.35 m
const up = U.bounds(/^mast_(dome|eye_)/, U.poseAt('deploy_mast')), down = U.bounds(/^mast_(tube|dome)/, U.poseAt('idle', 0));
check('deploy_mast: sensor head at least 3 m up', up.hi[1] >= 3.0, `head top ${fix(up.hi[1])} m`);
check('stowed mast stays low', down.hi[1] <= 1.32 + 0.35 + 0.25, `stowed top ${fix(down.hi[1])} m`);

// drive: every wheel turns one full turn per loop, so the loop closes on itself (the audit checks the seam)
const F = U.frames('drive'), first = F.worlds[0], mid = F.worlds[Math.floor(F.worlds.length / 2)];
const turned = U.worst(); for (const b of bones.filter((x) => /^wheel_/.test(x.name))) { const a = first.get(b.name).q, c = mid.get(b.name).q; turned.see(2 * Math.acos(Math.min(1, Math.abs(a[0] * c[0] + a[1] * c[1] + a[2] * c[2] + a[3] * c[3]))) * 180 / Math.PI, b.name); }
check('drive: wheels half a turn round at mid-loop', turned.v > 170, `${fix(turned.v, 1)} deg (${turned.where})`);

await U.audit();
U.done();
