// Acceptance tests for scifi_vtol: loads the built doc through core/ and measures it.
//   node scifi/scifi_vtol.verify.mjs [--fast] [--overlaps]     --fast = 10 clash samples per second instead of 30
import { openDoc } from '../core/forge.js';
import { clipSampler, worldPose } from '../core/anim.js';
import { clashCtx, boxPairs, overlap, posedBox, posedPart, pistonsOf, pistonSpan } from '../core/mech-check.js';
import { materialDensity } from '../core/material.js';
import { quatRotate, quatInv, quatMul, sub, add, dot, dist } from '../core/math.js';
import { INFO, LAND, MASS, CG, PLATES } from './scifi_vtol.gen.mjs';
import { NESTED } from './scifi_vtol.nested.mjs';

const FAST = process.argv.includes('--fast'), LIST = process.argv.includes('--overlaps');
const fg = openDoc('scifi_vtol'), built = await fg.build(), bones = built.bones, S = fg.state;
const byBone = new Map(bones.map((b) => [b.name, b]));
const clips = Object.fromEntries(S.clips.map((c) => [c.name, c]));
const samplers = Object.fromEntries(S.clips.map((c) => [c.name, clipSampler(c, bones)]));
const poseAt = (n, t) => worldPose(bones, samplers[n].fn(t));
const results = [];
const check = (name, pass, value) => { results.push({ name, pass, value }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${value}`); };
const fix = (x, n = 2) => (x == null ? '-' : Number(x).toFixed(n));
const CM3 = 1e-6, DEGR = 180 / Math.PI;
const carry = (W, bone, p) => { const w = W.get(bone), b = byBone.get(bone); return add(w.p, quatRotate(w.q, sub(p, b.head))); };
const dirOf = (W, bone, d) => quatRotate(W.get(bone).q, d);
const angTo = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b) / Math.hypot(...a) / Math.hypot(...b)))) * DEGR;
const frames = (name, fps = 30) => { const D = clips[name].duration, n = Math.round(D * fps); return Array.from({ length: n + 1 }, (_, i) => (i * D) / n); };
const parts = (re) => built.parts.filter((p) => re.test(p.name));
const posed = (p, W, fn) => { const P = p.positions; for (let i = 0; i < P.length; i += 3) fn(carry(W, p.rigid, [P[i], P[i + 1], P[i + 2]])); };
const { NAC, SW_EXIT, SW2, SW1, WING, wingPlan, POD, NAC_OFF, STAB, ELEVON_C, ABRAKE_OPEN, PYLON, T_TIP } = INFO;
const solidParts = () => built.parts.filter((p) => p.rigid && !/^plume/.test(p.name));
const nacExit = { L: [NAC[0], NAC[1], NAC[2] - 2.12], R: [-NAC[0], NAC[1], NAC[2] - 2.12] }, NOZ_EXIT = [0, SW2[1], SW_EXIT];

// ---------- size + counts ----------
{
  const ext = (W, re, i) => { let lo = Infinity, hi = -Infinity; for (const p of parts(re)) posed(p, W, (v) => { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }); return [lo, hi]; };
  const W = poseAt('cruise', 0), every = /^(?!plume)/, [z0, z1] = ext(W, every, 2), [x0, x1] = ext(W, every, 0), [cx0, cx1] = ext(W, /^cowl\./, 0);
  check('size: overall length about 15 m (every part except the plumes)', Math.abs(z1 - z0 - 15) < 0.4, `${fix(z1 - z0)} m, z ${fix(z0)} to ${fix(z1)}`);
  check('size: overall span about 12 m in cruise (every part except the plumes)', Math.abs(x1 - x0 - 12) < 0.6, `${fix(x1 - x0)} m overall, ${fix(cx1 - cx0)} m over the cowls`);
  check('at least 60 distinct solids', S.solids.length >= 60, `${S.solids.length} solids, ${built.stats.tris} tris, ${bones.length} bones`);
}

// ---------- centre of gravity: the named mass budget, carried by the pose ----------
const budget = (W, weight = (m) => m.kg) => { let M = 0, C = [0, 0, 0]; for (const m of MASS) { const k = weight(m); if (!k) continue; const p = carry(W, m.bone, m.at); M += k; C = add(C, p.map((x) => x * k)); } return { M, c: C.map((x) => x / M) }; };
// two stand-ins, kept only to show how far the answer depends on the assumed distribution
function solidCentre(W) {
  let M = 0, C = [0, 0, 0]; const dens = new Map(S.solids.map((s) => [s.name, materialDensity(S, s.material || 'hard')]));
  for (const p of solidParts()) { const rho = dens.get(p.name) ?? 2000, I = p.indices, P = p.positions, v = (k) => carry(W, p.rigid, [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]); for (let t = 0; t < I.length; t += 3) { const a = v(I[t]), b = v(I[t + 1]), c = v(I[t + 2]), V = (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; M += rho * V; for (let i = 0; i < 3; i++) C[i] += (rho * V * (a[i] + b[i] + c[i])) / 4; } }
  return C.map((x) => x / M);
}
function skinCentre(W) {
  let A = 0, C = [0, 0, 0];
  for (const p of solidParts()) { const I = p.indices, P = p.positions, v = (k) => carry(W, p.rigid, [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]); for (let t = 0; t < I.length; t += 3) { const a = v(I[t]), b = v(I[t + 1]), c = v(I[t + 2]), e = sub(b, a), f = sub(c, a), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], da = Math.hypot(...n) / 2; A += da; for (let i = 0; i < 3; i++) C[i] += (da * (a[i] + b[i] + c[i])) / 3; } }
  return C.map((x) => x / A);
}
const thrustPts = (W) => [carry(W, 'nacelle.L', nacExit.L), carry(W, 'nacelle.R', nacExit.R), carry(W, 'sw3', NOZ_EXIT)];
const planOff = (P, c) => { const m = P.reduce((a, p) => add(a, p), [0, 0, 0]).map((x) => x / 3); return Math.hypot(m[0] - c[0], m[2] - c[2]); };

// ---------- hover ----------
{
  let nacW = 0, nozW = 0, offMax = 0;
  const down = [0, -1, 0];
  for (const t of frames('hover')) {
    const W = poseAt('hover', t);
    for (const s of ['L', 'R']) nacW = Math.max(nacW, angTo(dirOf(W, `nacelle.${s}`, [0, 0, -1]), down));
    nozW = Math.max(nozW, angTo(dirOf(W, 'sw3', [0, 0, -1]), down));
  }
  check('hover: each nacelle thrust axis within 3 deg of straight down (every frame)', nacW <= 3, `worst ${fix(nacW)} deg`);
  check('hover: tail nozzle within 5 deg of down (every frame)', nozW <= 5, `worst ${fix(nozW)} deg`);
  for (const t of frames('hover', 8)) { const W = poseAt('hover', t); offMax = Math.max(offMax, planOff(thrustPts(W), budget(W).c)); }
  const W0 = poseAt('hover', 0), B0 = budget(W0), P0 = thrustPts(W0), mz = (P0[0][2] + P0[1][2] + P0[2][2]) / 3, cg = B0.c, root = W0.get('airframe').p, design = add(root, [0, 0, 0]);
  const groups = {}; for (const m of MASS) groups[m.group] = (groups[m.group] || 0) + m.kg;
  console.log(`      mass budget: ${fix(B0.M, 0)} kg total; ${Object.entries(groups).map(([k, v]) => `${k} ${fix(v, 0)} (${fix((100 * v) / B0.M, 1)}%)`).join(', ')}`);
  console.log(`      hover t=0: CG x ${fix(cg[0], 3)} y ${fix(cg[1] - root[1] + CG[1], 3)} z ${fix(cg[2], 3)}; thrust points z L ${fix(P0[0][2])} R ${fix(P0[1][2])} tail ${fix(P0[2][2])} (x L ${fix(P0[0][0])}); mean z ${fix(mz, 3)}`);
  check('hover: mean of the three thrust points within 0.3 m of the budget CG in plan (every sampled frame)', offMax <= 0.3, `worst ${fix(offMax, 3)} m`);
  check('the pitch and roll pivots sit on the budget CG (within 5 cm)', Math.hypot(cg[2] - design[2], cg[1] - design[1]) <= 0.05, `pivot z ${fix(design[2], 3)} y ${fix(design[1] - root[1] + CG[1] - CG[1] + CG[1], 3)}, budget z ${fix(cg[2], 3)} y ${fix(cg[1] - root[1] + CG[1], 3)}`);
  // sensitivity: the same test with the mass moved about
  const by = (f) => (m) => m.kg * f(m), nacelle = (m) => m.group === 'nacelle', named = (re) => (m) => re.test(m.name);
  const cases = [['no fuel', by((m) => (m.fuel ? 0 : 1))], ['half fuel', by((m) => (m.fuel ? 0.5 : 1))], ['forward tank dry', by((m) => (m.name === 'forward tank' ? 0 : 1))], ['aft tank dry', by((m) => (m.name === 'aft tank' ? 0 : 1))], ['wing tanks dry', by((m) => (/^wing tank/.test(m.name) ? 0 : 1))], ['nacelles +25%', by((m) => (nacelle(m) ? 1.25 : 1))], ['nacelles -25%', by((m) => (nacelle(m) ? 0.75 : 1))], ['core engine +20%', by((m) => (named(/^core/)(m) ? 1.2 : 1))], ['structure +15%', by((m) => (m.group === 'structure' ? 1.15 : 1))], ['no pilot', by((m) => (m.group === 'crew' ? 0 : 1))]];
  let worst = 0, who = ''; const lines = [];
  for (const [n, w] of cases) { const d = planOff(P0, budget(W0, w).c); lines.push(`${n} ${fix(d, 3)}`); if (d > worst) { worst = d; who = n; } }
  check('hover balance holds across fuel states and +-25% nacelle mass (limit 0.3 m)', worst <= 0.3, `worst ${fix(worst, 3)} m (${who}); ${lines.join(', ')}`);
  let lo = null, hi = null; for (let k = 0.1; k <= 3.001; k += 0.01) { const d = planOff(P0, budget(W0, by((m) => (nacelle(m) ? k : 1))).c); if (d <= 0.3) { lo = lo ?? k; hi = k; } }
  const nm = MASS.filter(nacelle).reduce((a, m) => a + m.kg, 0), frac = (k) => (100 * k * nm) / (B0.M + (k - 1) * nm);
  console.log(`      balance stays inside 0.3 m for nacelle mass x${fix(lo)} to x${fix(hi)}, which is ${fix(frac(lo), 1)}% to ${fix(frac(hi), 1)}% of aircraft mass (budget ${fix(frac(1), 1)}%)`);
  console.log(`      stand-ins, for comparison only: solid-block CG z ${fix(solidCentre(W0)[2], 3)} (offset ${fix(planOff(P0, solidCentre(W0)), 3)} m); uniform-skin CG z ${fix(skinCentre(W0)[2], 3)} (offset ${fix(planOff(P0, skinCentre(W0)), 3)} m)`);
  const zn = P0[0][2], zt = P0[2][2], share = (zn - cg[2]) / (zn - zt);
  console.log(`      thrust split that balances pitch exactly: tail ${fix(100 * share, 1)}%, each nacelle ${fix(50 * (1 - share), 1)}%`);
  // where the wing is: the sweep has to bring its area over the CG
  const wc = (W) => carry(W, 'wing.L', wingPlan.c), Wc = poseAt('cruise', 0), hz = wc(W0)[2] - cg[2], cz = wc(Wc)[2] - budget(Wc).c[2];
  check('hover: wing area centre over the CG (within 0.6 m), and closer to it than in cruise', Math.abs(hz) <= 0.6 && Math.abs(hz) < Math.abs(cz), `${fix(wingPlan.area, 2)} m^2 per wing; centre ${fix(hz, 2)} m from the CG in hover, ${fix(cz, 2)} m in cruise (aft of it)`);
  const stab = (W) => carry(W, 'stab.L', [STAB.x0, STAB.y, STAB.z])[2], el = carry(Wc, 'wing.L', ELEVON_C)[2], cc = budget(Wc).c[2];
  check('pitch control has a real arm: tailplane at least 4 m, elevon at least 1 m behind the cruise CG', cc - stab(Wc) >= 4 && cc - el >= 1, `tailplane ${fix(cc - stab(Wc))} m, elevon ${fix(cc - el)} m`);
  // load path of the tip joint, in numbers
  const near = (p, r) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.positions.length; i += 3) if (Math.hypot(p.positions[i] - PYLON[0], p.positions[i + 2] - PYLON[2]) <= r) { lo = Math.min(lo, p.positions[i + 1]); hi = Math.max(hi, p.positions[i + 1]); } return hi - lo; };
  const core = built.parts.find((p) => p.name === 'wing_core.L'), depth = near(core, POD.r + 0.01), spread = 2 * (POD.h + 0.037), T = (B0.M * 9.81 * (1 - share)) / 2, arm = Math.hypot(NAC_OFF[0], NAC_OFF[2]), M = T * arm, F = M / spread, tau = F / (Math.PI * POD.pin * POD.pin);
  check('tip joint: pod at least 0.3 m deep, pin radius at least 0.12 m, clevis plates at least 0.35 m apart', depth >= 0.3 && POD.pin >= 0.12 && spread >= 0.35, `pod ${fix(depth, 3)} m deep, pin radius ${fix(POD.pin, 3)} m, plate spread ${fix(spread, 3)} m (wing half thickness at the tip ${fix(T_TIP, 3)} m)`);
  console.log(`      tip joint estimate: thrust per nacelle ${fix(T / 1000, 1)} kN at ${fix(arm, 2)} m from the pin gives ${fix(M / 1000, 0)} kN m, ${fix(F / 1000, 0)} kN per plate, ${fix(tau / 1e6, 1)} MPa shear in the pin`);
}

if (process.argv.includes('--balance')) process.exit(0);

// ---------- cruise ----------
{
  let sw = Infinity, lev = 0, plan = 0;
  for (const t of frames('cruise')) {
    const W = poseAt('cruise', t), rel = quatMul(quatInv(W.get('airframe').q), W.get('wing.L').q);
    sw = Math.min(sw, 2 * Math.atan2(rel[1], rel[3]) * DEGR);
    for (const s of ['L', 'R']) {
      const d = dirOf(W, `nacelle.${s}`, [0, 0, 1]);
      lev = Math.max(lev, Math.abs(Math.asin(d[1])) * DEGR); plan = Math.max(plan, Math.abs(Math.atan2(d[0], d[2])) * DEGR);
    }
  }
  check('cruise: wing sweep at least 35 deg', sw >= 35, `${fix(sw)} deg`);
  check('cruise: nacelles level within 2 deg (world, every frame)', lev <= 2, `worst ${fix(lev)} deg nose up or down`);
  check('cruise: nacelles stay pointed along the flight path while the wing is swept', plan <= 2, `worst ${fix(plan)} deg in plan (pylon counter-rotates through set_joint follow)`);
}

// ---------- gear stowed in cruise, doors shut ----------
{
  const W = poseAt('cruise', 0), toBody = (v) => { const a = W.get('airframe'), b = byBone.get('airframe'); return add(quatRotate(quatInv(a.q), sub(v, a.p)), b.head); };
  const { BAY: B, ND } = INFO, lowY = (x) => 1.25 + ((x - 1.0) / 1.62) * 1.17, belly = (z) => 1.27 + (z - 3.3) * ((1.554 - 1.27) / 2.3);
  let out = 0, n = 0, worst = '';
  for (const p of parts(/^(mg|ng)(_|\.|$)/)) {
    if (/_(brg_[ab]|apin|ablk|qblk)/.test(p.name)) continue; // fixed fittings in the bay
    posed(p, W, (w) => {
      const v = toBody(w), x = Math.abs(v[0]); n++;
      const nose = /^ng/.test(p.name);
      const inside = nose ? x <= ND.x && v[2] >= ND.z0 && v[2] <= ND.z1 && v[1] >= belly(v[2]) + 0.04 && v[1] <= 2.3
        : x >= B.xi - 1e-3 && x <= B.xo + 1e-3 && v[2] >= B.z0 && v[2] <= B.z1 && v[1] >= (x < 1 ? 1.3 : lowY(x) + 0.05) && v[1] <= 2.76;
      if (!inside) { out++; worst = `${p.name} at [${v.map((c) => fix(c, 3))}]`; }
    });
  }
  check('cruise: gear entirely inside its bays', out === 0, `${out} of ${n} vertices outside${out ? `, e.g. ${worst}` : ''}`);
  const doors = /^(mdoor_[ab]|ndoor|tdoor)\.[LR]$/;
  let maxOpen = 0;
  for (const t of frames('cruise', 10)) { const v = samplers.cruise.fn(t).rot; for (const b of bones) if (doors.test(b.name)) maxOpen = Math.max(maxOpen, Math.abs(v[b.name] ?? 0)); }
  check('cruise: every bay and tail door shut', maxOpen < 0.01, `largest door angle ${fix(maxOpen, 3)} deg`);
}

// ---------- wheels on the ground ----------
{
  const tyres = parts(/_tyre_[ab]/);
  const lowest = (W) => { const o = {}; for (const p of tyres) { let lo = Infinity; posed(p, W, (v) => { lo = Math.min(lo, v[1]); }); o[p.name] = lo; } return o; };
  let parkedW = 0, under = 0, contactW = 0, first = {}, lastAir = Infinity;
  for (const name of ['parked']) for (const t of frames(name, 15)) for (const v of Object.values(lowest(poseAt(name, t)))) parkedW = Math.max(parkedW, Math.abs(v));
  check('parked: all 6 tyres on y = 0 within 1 cm (every sampled frame)', parkedW <= 0.01, `worst ${fix(parkedW * 1000, 1)} mm`);
  // land: from each tyre's first touch to the end of the clip it stays on the ground
  for (const t of frames('land')) {
    const L = lowest(poseAt('land', t));
    for (const [k, v] of Object.entries(L)) { under = Math.min(under, v); if (first[k] == null && v <= 0.01) first[k] = t; if (first[k] != null) contactW = Math.max(contactW, Math.abs(v)); }
  }
  const ft = Object.values(first);
  check('land: every tyre touches and then stays on y = 0 within 1 cm', ft.length === 6 && contactW <= 0.01, `first contact t = ${fix(Math.min(...ft))} s (mains) to ${fix(Math.max(...ft))} s (nose); worst after contact ${fix(contactW * 1000, 1)} mm; lowest ${fix(under * 1000, 1)} mm`);
  // takeoff: on the ground until the wheel leaves, never below it
  let toW = 0, gone = {}, toUnder = 0;
  for (const t of frames('takeoff')) {
    const L = lowest(poseAt('takeoff', t));
    for (const [k, v] of Object.entries(L)) { toUnder = Math.min(toUnder, v); if (v > 0.01) gone[k] = gone[k] ?? t; else if (gone[k] == null) toW = Math.max(toW, Math.abs(v)); }
  }
  check('takeoff: tyres stay on the ground until they lift', toW <= 0.01 && toUnder >= -0.01, `worst on the ground ${fix(toW * 1000, 1)} mm, lowest ${fix(toUnder * 1000, 1)} mm, lift-off t = ${fix(Math.min(...Object.values(gone)))} s`);
  // no solid part of the aircraft under the ground in any clip (plumes are tested on their own below)
  let low = Infinity, who = '';
  const skip = /^plume/;
  for (const name of Object.keys(clips)) for (const t of frames(name, 6)) { const W = poseAt(name, t); for (const p of built.parts) { if (!p.rigid || skip.test(p.name)) continue; posed(p, W, (v) => { if (v[1] < low) { low = v[1]; who = `${p.name} in ${name} t=${fix(t)}`; } }); } }
  check('nothing goes under the ground', low >= -0.01, `lowest ${fix(low * 1000, 1)} mm (${who})`);
}

// ---------- what the clips must show ----------
{
  const val = (c, b, t) => samplers[c].fn(t).rot[b];
  const series = (c, b) => frames(c).map((t) => val(c, b, t));
  const swH = val('hover', 'wing.L', 0);
  check('hover: wings swung forward to near straight', Math.abs(swH) <= 8, `${fix(swH, 1)} deg of sweep (cruise ${fix(val('cruise', 'wing.L', 0), 1)})`);
  const land = series('land', 'mg_oleo.L'), nose = series('land', 'ng_oleo');
  check('land: oleos extended in the air, compress on touchdown, settle', land[0] - Math.min(...land) > 0.1 && nose[0] - Math.min(...nose) > 0.08, `main ${fix(land[0], 3)} m extended, ${fix(Math.min(...land), 3)} m at full compression, ${fix(land.at(-1), 3)} m parked; nose ${fix(nose[0], 3)} / ${fix(Math.min(...nose), 3)} / ${fix(nose.at(-1), 3)} m`);
  const rps = (c, t0, t1) => (val(c, 'fan.L', t1) - val(c, 'fan.L', t0)) / (t1 - t0) / 360;
  const dL = clips.land.duration, dT = clips.takeoff.duration;
  check('engines spool: down in land, to rest in parked, up in takeoff', rps('land', 0, 0.5) > 4 * rps('land', dL - 0.5, dL) && rps('parked', 4, 5) < 0.02 && rps('takeoff', 0, 0.5) < 0.2 && rps('takeoff', dT - 0.5, dT) > 4, `land ${fix(rps('land', 0, 0.5))} to ${fix(rps('land', dL - 0.5, dL))} rev/s, parked end ${fix(rps('parked', 4, 5))}, takeoff ${fix(rps('takeoff', 0, 0.5))} to ${fix(rps('takeoff', dT - 0.5, dT))}`);
  const can = series('parked', 'canopy');
  check('parked: canopy opens', can.at(-1) > 30 && can[0] < 1, `${fix(can[0], 1)} to ${fix(can.at(-1), 1)} deg`);
  const gt = series('takeoff', 'mg.L'), yEnd = samplers.takeoff.fn(dT).root[1];
  check('takeoff: rises on root motion and ends with the gear up', gt.at(-1) < 0.01 && gt[0] > 89 && yEnd > 7, `gear ${fix(gt[0], 0)} to ${fix(gt.at(-1), 1)} deg, root height ${fix(yEnd, 2)} m`);
}

// ---------- constraints ----------
{
  let worstIK = 0, whoIK = '', minE = Infinity, minR = Infinity, whoP = '';
  const pistons = pistonsOf(bones);
  for (const name of Object.keys(clips)) for (const t of frames(name, 15)) {
    const W = poseAt(name, t);
    for (const r of W.ik || []) if (r.err != null && r.err > worstIK) { worstIK = r.err; whoIK = `${r.name} in ${name} t=${fix(t)}`; }
    for (const p of pistons) { const s = pistonSpan(p, W); if (s.engaged < minE) { minE = s.engaged; whoP = `${p.name} in ${name}`; } minR = Math.min(minR, s.room); }
  }
  check('folding braces and torque links stay closed (IK residual under 1 mm in every clip)', worstIK < 1e-3, `worst ${fix(worstIK * 1000, 3)} mm${whoIK ? ` (${whoIK})` : ''}`);
  check('all rams stay engaged and do not bottom out', minE > 0.01 && minR > 0, `${pistons.length} rams: least engagement ${fix(minE * 1000, 1)} mm (${whoP}), least room ${fix(minR * 1000, 1)} mm`);
}

// ---------- to_hover runs in order ----------
{
  const c = clips.to_hover, first = (bone, eps) => { const k = c.keys[bone]; if (!k || k.length < 2) return Infinity; for (const [t, v] of k) if (Math.abs(v - k[0][1]) > eps) return t; return Infinity; };
  const seq = [['slow (airbrakes)', first('abrake.L', 0.5)], ['wing sweep', first('wing.L', 0.3)], ['nacelle tilt', first('nacelle.L', 0.3)], ['tail door', first('tdoor.L', 0.3)], ['nozzle', first('sw2', 0.5)], ['bay doors', first('mdoor_a.L', 0.3)], ['gear', first('mg.L', 0.3)]];
  const rev = (t0, t1) => (samplers.to_hover.fn(t1).rot['fan.L'] - samplers.to_hover.fn(t0).rot['fan.L']) / (t1 - t0) / 360, r0 = rev(0, 0.1), r1 = rev(1.4, 1.6), peakB = Math.max(...frames('to_hover').map((t) => samplers.to_hover.fn(t).rot['abrake.L']));
  check('to_hover: the slow stage shows: airbrakes open at least 40 deg and fans drop at least 25% before the wings move', peakB >= 40 && r1 <= 0.75 * r0 && seq[0][1] < seq[1][1], `airbrakes ${fix(peakB, 0)} deg, fans ${fix(r0)} to ${fix(r1)} rev/s, wings start at ${fix(seq[1][1])} s`);
  check('to_hover is ordered: slow, sweep, tilt, tail door, nozzle, bay doors, gear', seq.every(([, t], i) => t < Infinity && (!i || t > seq[i - 1][1])), seq.map(([n, t]) => `${n} ${fix(t)}`).join(', '));
}

// ---------- chains and loops ----------
{
  const CHAIN = [['cruise', 'to_hover'], ['to_hover', 'hover'], ['hover', 'land'], ['land', 'parked'], ['parked', 'takeoff'], ['takeoff', 'to_cruise'], ['to_cruise', 'cruise']];
  const gap = (A, B) => { let p = 0, r = 0, who = ''; for (const b of bones) { const a = A.get(b.name), c = B.get(b.name); const d = dist(a.p, c.p), q = Math.abs(dot4(a.q, c.q)), an = 2 * Math.acos(Math.min(1, q)) * DEGR; if (d > p) { p = d; who = b.name; } if (an > r) r = an; } return { p, r, who }; };
  const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let wp = 0, wr = 0, w = '';
  for (const [a, b] of CHAIN) { const g = gap(poseAt(a, clips[a].duration), poseAt(b, 0)); if (g.p > wp) { wp = g.p; w = `${a}>${b} ${g.who}`; } wr = Math.max(wr, g.r); }
  check('chain cruise > to_hover > hover > land > parked > takeoff > to_cruise > cruise joins', wp < 1e-3 && wr < 0.5, `worst ${fix(wp * 1000, 3)} mm (${w}), ${fix(wr, 3)} deg`);
  let lp = 0, lr = 0;
  for (const n of ['cruise', 'hover']) { const g = gap(poseAt(n, 0), poseAt(n, clips[n].duration)); lp = Math.max(lp, g.p); lr = Math.max(lr, g.r); }
  check('loops close (cruise, hover)', lp < 1e-3 && lr < 0.5, `${fix(lp * 1000, 3)} mm, ${fix(lr, 3)} deg`);
  const mid = gap(poseAt('hover', 0), poseAt('hover', 2));
  check('hover really moves (not a frozen loop)', mid.p > 0.02, `bones move up to ${fix(mid.p * 100, 1)} cm between t = 0 and 2 s`);
}

// ---------- doors move at the pace of the rest of the transition ----------
{
  const doors = ['mdoor_a.L', 'mdoor_b.L', 'ndoor.L', 'tdoor.L']; let minT = Infinity, whoT = '', peak = 0, whoP = '';
  for (const c of ['to_hover', 'takeoff', 'to_cruise']) for (const b of doors) {
    const n = Math.round(clips[c].duration * 120), v = Array.from({ length: n + 1 }, (_, i) => samplers[c].fn((i * clips[c].duration) / n).rot[b] ?? 0), a = v[0], z = v[n], span = z - a; if (Math.abs(span) < 1) continue;
    const at = (f) => v.findIndex((x) => (x - a) / span >= f) / 120, T = at(0.95) - at(0.05); if (T < minT) { minT = T; whoT = `${b} in ${c}`; }
    for (let i = 4; i <= n; i += 4) { const d = Math.abs(v[i] - v[i - 4]); if (d > peak) { peak = d; whoP = `${b} in ${c}`; } }
  }
  check('doors take at least 0.7 s from 5% to 95% and never exceed 6 deg per 30 fps frame', minT >= 0.7 && peak <= 6, `shortest ${fix(minT)} s (${whoT}), peak ${fix(peak)} deg per frame (${whoP})`);
}

// ---------- planted wheels do not skid ----------
{
  const set = { 'mg_wheel.L': /^mg_tyre_[ab]\.L/, 'mg_wheel.R': /^mg_tyre_[ab]\.R/, ng_wheel: /^ng_tyre_[ab]/ }; let worst = 0, who = '';
  for (const c of ['land', 'parked', 'takeoff']) for (const [wb, re] of Object.entries(set)) {
    let ref = null; const ps = parts(re);
    for (const t of frames(c)) { const W = poseAt(c, t); let lo = Infinity; for (const p of ps) posed(p, W, (v) => { lo = Math.min(lo, v[1]); }); const q = W.get(wb).p; if (lo <= 0.01) { ref = ref || q; const d = Math.hypot(q[0] - ref[0], q[2] - ref[2]); if (d > worst) { worst = d; who = `${wb} in ${c} t=${fix(t)}`; } } else ref = null; }
  }
  check('wheels do not slide while on the ground (under 1 cm of travel, land, parked, takeoff)', worst <= 0.01, `worst ${fix(worst * 100, 2)} cm (${who})`);
}

// ---------- plumes stay above the ground ----------
{
  let low = Infinity, who = ''; const ps = parts(/^plume/);
  for (const name of Object.keys(clips)) for (const t of frames(name, 15)) { const W = poseAt(name, t); for (const p of ps) posed(p, W, (v) => { if (v[1] < low) { low = v[1]; who = `${p.name} in ${name} t=${fix(t)}`; } }); }
  check('plumes never reach below the ground', low >= 0, `lowest ${fix(low * 1000, 1)} mm (${who})`);
}

// ---------- surface plates really stand proud of the skin ----------
{
  const hosts = new Map(); let min = Infinity, who = '', tested = 0, off = 0;
  const hostTris = (n) => { if (!hosts.has(n)) { const p = built.parts.find((q) => q.name === n); hosts.set(n, p); } return hosts.get(n); };
  for (const pl of PLATES) {
    const h = hostTris(pl.host); if (!h) continue; const P = h.positions, I = h.indices, O = pl.at, D = pl.n.map((x) => -x); let best = Infinity;
    for (let t = 0; t < I.length; t += 3) { // Moller-Trumbore
      const v = (k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]], a = v(0), e1 = sub(v(1), a), e2 = sub(v(2), a), px = [D[1] * e2[2] - D[2] * e2[1], D[2] * e2[0] - D[0] * e2[2], D[0] * e2[1] - D[1] * e2[0]], det = dot(e1, px); if (Math.abs(det) < 1e-12) continue;
      const tv = sub(O, a), u = dot(tv, px) / det; if (u < 0 || u > 1) continue; const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]], w = dot(D, q) / det; if (w < 0 || u + w > 1) continue; const d = dot(e2, q) / det; if (d > -0.05 && d < best) best = d;
    }
    if (best === Infinity || best > 0.1) { off++; continue; } tested++; if (LIST && best < 0.006) console.log(`   PLATE ${fix(best * 1000, 1)} mm  ${pl.g} on ${pl.host} at ${pl.at.map((x) => fix(x, 2))}`); if (best < min) { min = best; who = `${pl.g} on ${pl.host}`; }
  }
  check('surface plates and seams stand at least 6 mm proud of the skin', min >= 0.006, `${tested} measured, least ${fix(min * 1000, 1)} mm (${who}); ${off} sit over a cut-out or edge`);
}

const ctx = clashCtx(built);
// ---------- everything is held by something: contact graph from the fuselage outward, and the named joints ----------
{
  const TOL = 0.01, JT = 0.005, all = ctx.parts.filter((p) => !/^plume/.test(p.name)), byName = new Map(all.map((p) => [p.name, p]));
  const poses = [['cruise', 'cruise', 0], ['slowing', 'to_hover', 1.2], ['sweeping', 'to_hover', 2.8], ['tilting', 'to_hover', 5], ['nozzle turning', 'to_hover', 7.2], ['doors opening', 'to_hover', 8.5], ['gear half down', 'to_hover', 9.5], ['hover', 'hover', 0], ['touchdown', 'land', 5.2], ['parked, canopy shut', 'parked', 0], ['parked, canopy open', 'parked', 5], ['lift-off', 'takeoff', 3.6], ['gear half up', 'takeoff', 5.4], ['transition', 'to_cruise', 4.5]];
  const near = (a, b, tol) => a.lo.every((x, i) => x - tol <= b.hi[i] && b.lo[i] - tol <= a.hi[i]);
  const JOINTS = []; for (const sd of ['L', 'R']) { const X = (n) => `${n}.${sd}`; JOINTS.push(['can_ram_cyl.' + sd, X('can_base')], ['can_ram_rod.' + sd, X('can_ear')], [X('can_ear'), `can_sill2.${sd}`], [X('pyl_roll'), `wrail_steel.${sd}`], [X('pyl_pin'), X('wing_core')], ['swp_ram_cyl.' + sd, X('swp_anc')], ['swp_ram_rod.' + sd, X('wing_sl')], [X('wing_pin'), X('wing_sl')], ['ab_ram_rod.' + sd, X('abrake_r')]); for (const g of ['mg']) JOINTS.push([X(`${g}_tu_s`), X(`${g}_tpin_u`)], [X(`${g}_tpin_u`), X(`${g}_tlug_u`)], [X(`${g}_tl_s`), X(`${g}_tpin_l`)], [X(`${g}_tpin_l`), X(`${g}_tlug_l`)], [X(`${g}_tk`), X(`${g}_tu_s`)]); }
  JOINTS.push(['ng_tu_s', 'ng_tpin_u'], ['ng_tpin_u', 'ng_tlug_u'], ['ng_tl_s', 'ng_tpin_l'], ['ng_tpin_l', 'ng_tlug_l'], ['ng_tk', 'ng_tu_s']);
  const missing = JOINTS.flat().filter((n) => !byName.has(n)); if (missing.length) console.log('      joint test: no part named ' + [...new Set(missing)].join(', '));
  const loose = new Map(); let jw = 0, jwho = '';
  for (const [label, c, t] of poses) {
    const W = poseAt(c, t), box = new Map(all.map((p) => [p, posedBox(p, W.get(p.bone.name))])), man = new Map(), M3 = (p) => { if (!man.has(p)) man.set(p, posedPart(p, W.get(p.bone.name))); return man.get(p); };
    let front = all.filter((p) => p.name === 'fuselage'), rest = all.filter((p) => p.name !== 'fuselage');
    while (front.length && rest.length) { const next = []; for (const a of front) rest = rest.filter((q) => { if (!near(box.get(a), box.get(q), TOL)) return true; if (M3(a).minGap(M3(q), TOL * 2) > TOL) return true; next.push(q); return false; }); front = next; }
    for (const q of rest) (loose.get(q.name) || loose.set(q.name, []).get(q.name)).push(label);
    for (const [a, b] of JOINTS) { const A = byName.get(a), B = byName.get(b); if (!A || !B) continue; const g = M3(A).minGap(M3(B), 0.1); if (g > jw) { jw = g; jwho = `${a} to ${b} (${label})`; } if (LIST && g > JT) console.log(`   JOINT ${fix(g * 1000, 1)} mm  ${a} to ${b} (${label})`); }
    for (const m of man.values()) m.delete();
  }
  const list = [...loose].map(([n, w]) => `${n} (${w.length === poses.length ? 'all poses' : w.join(', ')})`);
  check('every part connects to the fuselage through touching parts, in 14 poses (10 mm contact tolerance)', list.length === 0, list.length ? `${list.length} loose: ${list.slice(0, 14).join('; ')}` : `${all.length} parts`);
  check('named joints touch in every pose: canopy rams, torque links, tip bearing, roller on rail, sweep ram (5 mm)', jw <= JT && !missing.length, `${JOINTS.length} joints, largest gap ${fix(jw * 1000, 2)} mm${jwho ? ` (${jwho})` : ''}`);
  if (LIST) for (const l of list) console.log('   LOOSE ' + l);
}

// ---------- no part inside another, all clips: absolute volume, nothing subtracted ----------
{
  const skip = /^$/, seen = new Map(), bad = new Map(), nestSeen = new Map();
  const nestedOf = (a, b) => NESTED.find((n) => (n.a.test(a) && n.b.test(b)) || (n.a.test(b) && n.b.test(a)));
  const memo = new Map(), t0 = Date.now(); let poses = 0;
  const generic = (n) => n.replace(/\.[LR]$/, '');
  const test = (W, where) => {
    poses++;
    for (const pr of boxPairs(ctx, W)) {
      const { A, B } = pr; if (skip.test(A.name) || skip.test(B.name)) continue;
      const wa = W.get(A.bone.name), wb = W.get(B.bone.name), iq = quatInv(wa.q), rq = quatMul(iq, wb.q), rp = quatRotate(iq, sub(wb.p, wa.p));
      const key = `${A.i}|${B.i}`, m = memo.get(key);
      let v;
      if (m && Math.abs(m.q[0] - rq[0]) + Math.abs(m.q[1] - rq[1]) + Math.abs(m.q[2] - rq[2]) + Math.abs(m.q[3] - rq[3]) < 1e-7 && dist(m.p, rp) < 1e-6) v = m.v;
      else { v = overlap(A, B, W); memo.set(key, { q: rq, p: rp, v }); }
      if (v < 2e-7) continue; // 0.2 cm^3: numerical contact
      const n = nestedOf(A.name, B.name), k = `${generic(A.name)} x ${generic(B.name)}`, tab = n && v <= n.max * CM3 ? nestSeen : bad, o = tab.get(k);
      if (!o || v > o.v) tab.set(k, { v, where, a: A.name, b: B.name });
    }
  };
  const fps = FAST ? 10 : 30;
  for (const name of Object.keys(clips)) for (const t of frames(name, fps)) test(poseAt(name, t), `${name} t=${fix(t)}`);
  void seen; ctx.done();
  const list = [...bad.entries()].sort((a, b) => b[1].v - a[1].v);
  check('no wing, nacelle, door, gear or other part inside another in any clip (absolute volume)', list.length === 0, `${poses} poses, ${fps} per second, ${((Date.now() - t0) / 1000).toFixed(0)} s; ${list.length} unlisted pairs${list.length ? `; worst: ${list.slice(0, 5).map(([k, o]) => `${k} ${fix(o.v / CM3, 1)} cm^3 (${o.where})`).join('; ')}` : ''}; ${nestSeen.size} pairs nested by design`);
  if (LIST) { for (const [k, o] of list) console.log(`   BAD   ${fix(o.v / CM3, 2).padStart(9)}  ${k}  (${o.a} x ${o.b}, ${o.where})`); for (const [k, o] of nestSeen) console.log(`   ok    ${fix(o.v / CM3, 2).padStart(9)}  ${k}`); }
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
void LAND;
process.exit(failed.length ? 1 : 0);
