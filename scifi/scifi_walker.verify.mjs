// Acceptance tests for scifi_walker: loads the built doc through core/ and prints PASS/FAIL per item.
//   node scifi/scifi_walker.verify.mjs            everything (about a minute)
//   node scifi/scifi_walker.verify.mjs --ball     only the folded-shell tests
//   node scifi/scifi_walker.verify.mjs --fit      lists every part reaching past the inner shell in the folded pose, and shell misses by region
//   node scifi/scifi_walker.verify.mjs --clash    also lists each part pair that overlaps in fold/unfold
import { openDoc } from '../core/forge.js';
import { worldPose, clipSampler } from '../core/anim.js';
import { resolveBones, manifold } from '../core/build.js';
import { clashCtx, posedPart } from '../core/mech-check.js';
import { C, R, RG, ARMOUR_MATS, LAUNCH, IMPACT, FOLD_T, UNFOLD_T, flightAt, G } from './scifi_walker.gen.mjs';
import { add, sub, dot, cross, norm, quatRotate, DEG } from '../core/math.js';

const argv = process.argv.slice(2), has = (f) => argv.includes(f);
const fg = openDoc('scifi_walker'), built = await fg.build(), { bones } = resolveBones(fg.state), byBone = new Map(bones.map((b) => [b.name, b]));
const clips = Object.fromEntries(fg.state.clips.map((c) => [c.name, c]));
const sampler = Object.fromEntries(fg.state.clips.map((c) => [c.name, clipSampler(c, bones)]));
const poseAt = (name, t) => worldPose(bones, sampler[name].fn(t));
const results = [];
const check = (item, pass, value) => { results.push({ item, pass, value }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${item}: ${value}`); };
const f3 = (x, n = 3) => (typeof x === 'number' ? x.toFixed(n) : x);

const solidParts = built.parts.filter((p) => p.rigid);
const matNames = built.materials || null;
const partVerts = (p, world) => {
  const b = byBone.get(p.rigid), w = world.get(p.rigid), n = p.positions.length / 3, out = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { const v = quatRotate(w.q, [p.positions[i * 3] - b.head[0], p.positions[i * 3 + 1] - b.head[1], p.positions[i * 3 + 2] - b.head[2]]); out[i * 3] = v[0] + w.p[0]; out[i * 3 + 1] = v[1] + w.p[1]; out[i * 3 + 2] = v[2] + w.p[2]; }
  return out;
};
const solidMat = new Map(fg.state.solids.map((s) => [s.name, s.material]));
const fibDir = (i, n) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return [r * Math.cos(a), y, r * Math.sin(a)]; };

// ---------- the folded ball ----------
function foldedShell(N = 2000) {
  const world = poseAt('fold', clips.fold.duration), c = world.get('ball').p, tris = [];
  let maxR = 0, maxWho = '';
  const reach = [];
  for (const p of solidParts) {
    const V = partVerts(p, world); let pr = 0;
    for (let i = 0; i < V.length; i += 3) pr = Math.max(pr, Math.hypot(V[i] - c[0], V[i + 1] - c[1], V[i + 2] - c[2]));
    if (pr > maxR) { maxR = pr; maxWho = p.name; }
    reach.push({ name: p.name, r: pr, mat: solidMat.get(p.name) });
    const armour = ARMOUR_MATS.includes(solidMat.get(p.name));
    for (let t = 0; t < p.indices.length; t += 3) {
      const a = p.indices[t] * 3, b = p.indices[t + 1] * 3, d = p.indices[t + 2] * 3, A = [V[a] - c[0], V[a + 1] - c[1], V[a + 2] - c[2]], B = [V[b] - c[0], V[b + 1] - c[1], V[b + 2] - c[2]], D = [V[d] - c[0], V[d + 1] - c[1], V[d + 2] - c[2]];
      const ra = Math.hypot(...A), rb = Math.hypot(...B), rd = Math.hypot(...D);
      if (Math.max(ra, rb, rd) < 0.7 * R) continue;
      const m = norm(add(add(A, B), D)), cap = Math.min(dot(m, norm(A)), dot(m, norm(B)), dot(m, norm(D)));
      tris.push({ A, B, D, m, cap: cap - 1e-4, armour, name: p.name });
    }
  }
  let good = 0; const miss = [];
  for (let i = 0; i < N; i++) {
    const d = fibDir(i, N); let best = -1, bt = null;
    for (const T of tris) {
      if (dot(d, T.m) < T.cap) continue;
      const e1 = sub(T.B, T.A), e2 = sub(T.D, T.A), h = cross(d, e2), a = dot(e1, h);
      if (Math.abs(a) < 1e-12) continue;
      const f = 1 / a, s = [-T.A[0], -T.A[1], -T.A[2]], u = f * dot(s, h); if (u < -1e-9 || u > 1 + 1e-9) continue;
      const q = cross(s, e1), v = f * dot(d, q); if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const t = f * dot(e2, q); if (t > best) { best = t; bt = T; }
    }
    const ok = bt && bt.armour && best >= 0.92 * R && best <= 1.06 * R;
    if (ok) good++; else miss.push({ lat: Math.asin(d[1]) / DEG, lon: Math.atan2(d[0], d[2]) / DEG, r: best, part: bt?.name || null });
  }
  return { N, good, miss, maxR, maxWho, reach };
}

if (has('--fit')) {
  const S = foldedShell(4000);
  console.log(`coverage ${(100 * S.good / S.N).toFixed(2)}%  max radius ${S.maxR.toFixed(4)} (${S.maxWho})`);
  const inner = S.reach.filter((p) => p.r > 0.905 && !/plate|^(dome|chest|head_crown|abdomen|back|pauldron|shield|heel|shinguard|hock)/.test(p.name)).sort((a, b) => b.r - a.r);
  console.log('structure reaching past r 0.905:'); for (const p of inner) console.log(`  ${p.name.padEnd(22)} ${p.r.toFixed(3)}`);
  const by = new Map(); for (const m of S.miss) { const k = `${m.part || 'nothing'}@${m.r < 0 ? '-' : m.r.toFixed(1)}`; by.set(k, (by.get(k) || 0) + 1); }
  console.log('misses by what they hit:', [...by].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${k}:${v}`).join('  '));
  const grid = new Map(); for (const m of S.miss) { const k = `${Math.round(m.lat / 15) * 15},${Math.round(m.lon / 15) * 15}`; grid.set(k, (grid.get(k) || 0) + 1); }
  console.log('miss clusters lat,lon:', [...grid].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => `${k}:${v}`).join('  '));
  process.exit(0);
}

// standing size
{
  let lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const p of solidParts) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]); }
  check('standing height about 3.4 m', Math.abs(hi[1] - lo[1] - 3.4) < 0.1, `${f3(hi[1] - lo[1])} m (ground ${f3(lo[1])}), width ${f3(hi[0] - lo[0])}, depth ${f3(hi[2] - lo[2])}`);
  check('at least 60 distinct solids', solidParts.length >= 60, `${solidParts.length} rigid parts`);
}
{
  const S = foldedShell(2000);
  const pct = (100 * S.good) / S.N;
  check('folded: rays from the centre hit armour within 0.92-1.06 R (outermost surface, >= 97%)', pct >= 97, `${pct.toFixed(2)}% of ${S.N} rays (${S.miss.length} miss)`);
  check('folded: nothing past 1.08 R', S.maxR <= 1.08 * R, `max radius ${f3(S.maxR, 4)} R (${S.maxWho})`);
}
if (has('--ball')) process.exit(results.every((r) => r.pass) ? 0 : 1);

// ---------- clip joins ----------
const poseErr = (A, B, ignoreRootXZ = false) => {
  let dp = 0, dq = 0, who = '';
  const off = ignoreRootXZ ? sub(A.get('root').p, B.get('root').p) : [0, 0, 0]; if (ignoreRootXZ) off[1] = 0;
  for (const b of bones) {
    if (b.control) continue;
    const a = A.get(b.name), c = B.get(b.name), d = Math.hypot(a.p[0] - c.p[0] - off[0], a.p[1] - c.p[1] - off[1], a.p[2] - c.p[2] - off[2]), g = 2 * Math.acos(Math.min(1, Math.abs(a.q[0] * c.q[0] + a.q[1] * c.q[1] + a.q[2] * c.q[2] + a.q[3] * c.q[3]))) / DEG;
    if (d > dp) { dp = d; who = b.name; } dq = Math.max(dq, g);
  }
  return { dp, dq, who };
};
for (const [a, b, rel] of [['idle', 'fold'], ['fold', 'charge'], ['charge', 'launch'], ['launch', 'impact'], ['impact', 'unfold'], ['unfold', 'idle', true]]) {
  const e = poseErr(poseAt(a, clips[a].duration), poseAt(b, 0), rel);
  check(`join ${a} -> ${b}${rel ? ' (root travel carried over)' : ''}`, e.dp < 1e-3 && e.dq < 0.5, `${f3(e.dp * 1000)} mm, ${f3(e.dq)} deg (${e.who})`);
}
for (const c of ['idle', 'walk', 'charge']) { const e = poseErr(poseAt(c, 0), poseAt(c, clips[c].duration)); check(`loop ${c} closes`, e.dp < 1e-3 && e.dq < 0.5, `${f3(e.dp * 1000)} mm, ${f3(e.dq)} deg (${e.who})`); }

// ---------- walk ----------
{
  const c = clips.walk, g = c.gait, D = c.duration, speed = g.stride / (g.duty * D), N = 180;
  const footPt = (W, sd) => { const b = byBone.get(`foot.${sd}`), w = W.get(b.name); return add(w.p, quatRotate(w.q, sub(b.tail, b.head))); };
  let slip = 0, yErr = 0, solveMiss = 0;
  for (const leg of g.legs) {
    const sd = leg.name.slice(-1); let first = null;
    for (let i = 0; i <= N; i++) {
      const t = (D * i) / N, u = ((t / D + leg.phase) % 1), W = poseAt('walk', t), p = footPt(W, sd), tgt = W.get(leg.target).p;
      solveMiss = Math.max(solveMiss, Math.hypot(...sub(p, tgt)));
      if (u < g.duty * 0.999) { // stance: in the ground frame (the body travels at `speed`) the foot must not move
        const gp = [p[0], p[1], p[2] + speed * (u * D)];
        if (!first || Math.abs(u) < 1e-9) first = first && u > 0 ? first : gp;
        slip = Math.max(slip, Math.hypot(gp[0] - first[0], gp[2] - first[2])); yErr = Math.max(yErr, Math.abs(p[1] - 0.24));
      }
    }
  }
  check('walk: planted feet slide under 1 cm (ground frame)', slip < 0.01, `${f3(slip * 1000, 2)} mm, body speed ${f3(speed)} m/s, IK miss ${f3(solveMiss * 1000, 2)} mm`);
  check('walk: planted feet on the ground within 1 cm', yErr < 0.01, `ankle height error ${f3(yErr * 1000, 2)} mm`);
  // soles really on y = 0 while planted
  let solO = 1e9, solU = -1e9;
  for (const leg of g.legs) { const sd = leg.name.slice(-1), P = solidParts.find((p) => p.name === `sole.${sd}`); for (let i = 0; i <= 60; i++) { const t = (D * i) / 60, u = (t / D + leg.phase) % 1; if (u > g.duty * 0.98) continue; const V = partVerts(P, poseAt('walk', t)); let m = 1e9; for (let k = 1; k < V.length; k += 3) m = Math.min(m, V[k]); solO = Math.min(solO, m); solU = Math.max(solU, m); } }
  check('walk: sole on y = 0 while planted (within 1 cm)', Math.abs(solO) < 0.01 && Math.abs(solU) < 0.01, `lowest sole point ${f3(solO * 1000, 1)} to ${f3(solU * 1000, 1)} mm`);
  // no foot through the other leg
  const ctx = clashCtx(built), W2 = await manifold(), legRe = (s) => new RegExp(`^(foot|toe|tarsus|shin|keel|sole|heel|hock|ankle|knee|shinguard|toe_plate|thigh).*\\.${s}$`);
  const footRe = (s) => new RegExp(`^(foot_b|sole|toe_b|heel|toe_plate|hock|tarsus_b|ankle_drum)[^.]*\\.${s}$`);
  let worst = 0, pair = '';
  for (let i = 0; i < 30; i++) {
    const t = (D * i) / 30, W = poseAt('walk', t);
    for (const [s, o] of [['L', 'R'], ['R', 'L']]) for (const A of ctx.parts.filter((p) => footRe(s).test(p.name))) for (const B of ctx.parts.filter((p) => legRe(o).test(p.name))) {
      const a = posedPart(A, W.get(A.bone.name)), b = posedPart(B, W.get(B.bone.name)), x = a.intersect(b), v = x.volume(); a.delete(); b.delete(); x.delete();
      if (v > worst) { worst = v; pair = `${A.name} / ${B.name} t=${f3(t, 2)}`; }
    }
  }
  check('walk: no foot passes through the other leg', worst < 1e-7, worst ? `${f3(worst * 1e6, 2)} cm3 (${pair})` : 'no overlap at 30 poses');
  ctx.done();
}

// ---------- fold ----------
{
  const c = clips.fold, D = c.duration, soles = ['L', 'R'].map((s) => solidParts.find((p) => p.name === `sole.${s}`));
  check('fold: 2 to 3 s', D >= 2 && D <= 3, `${D} s`);
  let drift = 0, lowAll = 1e9, lowWho = '';
  const lowOf = (W) => { let m = 1e9, who = ''; for (const P of solidParts) { const V = partVerts(P, W); for (let k = 1; k < V.length; k += 3) if (V[k] < m) { m = V[k]; who = P.name; } } return { m, who }; };
  const footAt = (W) => ['L', 'R'].map((s) => { const b = byBone.get(`foot.${s}`), w = W.get(b.name); return add(w.p, quatRotate(w.q, sub(b.tail, b.head))); });
  const f0 = footAt(poseAt('fold', 0));
  for (let i = 0; i <= 84; i++) {
    const t = (D * i) / 84, W = poseAt('fold', t), f = footAt(W);
    if (t <= FOLD_T.lift) f.forEach((p, k) => { drift = Math.max(drift, Math.hypot(...sub(p, f0[k]))); });
    if (i % 3 === 0) { const q = lowOf(W); if (q.m < lowAll) { lowAll = q.m; lowWho = `${q.who} t=${f3(t, 2)}`; } }
  }
  check(`fold: feet stay planted until t = ${FOLD_T.lift} s (of ${D})`, drift < 0.005, `max foot drift ${f3(drift * 1000, 2)} mm`);
  check('fold: nothing goes under the ground', lowAll > -0.01, `lowest point ${f3(lowAll * 1000, 1)} mm (${lowWho})`);
  let low = 1e9, lw = ''; for (let i = 0; i <= 40; i++) { const t = (clips.unfold.duration * i) / 40, q = lowOf(poseAt('unfold', t)); if (q.m < low) { low = q.m; lw = `${q.who} t=${f3(t, 2)}`; } }
  check('unfold: nothing goes under the ground', low > -0.01, `lowest point ${f3(low * 1000, 1)} mm (${lw})`);
}

// ---------- launch ----------
{
  const K = LAUNCH, D = clips.launch.duration, c0 = (t) => poseAt('launch', t).get('ball').p;
  const N = 100; let se = 0, maxE = 0;
  const pts = [];
  for (let i = 0; i <= N; i++) { const tau = (K.Tf * i) / N, t = K.t1 + tau, q = c0(t), ref = flightAt(tau), e = Math.hypot(q[1] - ref[1], q[2] - ref[2], q[0]); se += e * e; maxE = Math.max(maxE, e); pts.push([tau, q[1], q[2]]); }
  // an independent fit: y as a free parabola of time, z as a line
  const fit = (col, deg) => { // least squares on 1, t, t^2
    const n = deg + 1, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
    for (const p of pts) { const row = [1, p[0], p[0] * p[0]].slice(0, n); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += row[i] * row[j]; A[i][n] += row[i] * p[col]; } }
    for (let i = 0; i < n; i++) { let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r; [A[i], A[m]] = [A[m], A[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k]; } }
    return A.map((r, i) => r[n] / r[i]);
  };
  const cy = fit(1, 2), cz = fit(2, 1); let sf = 0; for (const p of pts) sf += (p[1] - (cy[0] + cy[1] * p[0] + cy[2] * p[0] ** 2)) ** 2 + (p[2] - (cz[0] + cz[1] * p[0])) ** 2;
  const rmsFit = Math.sqrt(sf / pts.length);
  check('launch: centre follows a parabola within 3 cm RMS', rmsFit < 0.03 && Math.sqrt(se / (N + 1)) < 0.03, `RMS to a free fit ${f3(rmsFit * 1000, 2)} mm (fitted g ${f3(-2 * cy[2], 2)} m/s2), RMS to the design path ${f3(Math.sqrt(se / (N + 1)) * 1000, 2)} mm`);
  const start = c0(0), end = c0(D), dz = end[2] - start[2];
  check('launch: 10 to 12 m forward', dz >= 10 && dz <= 12, `${f3(dz)} m, apex ${f3(Math.max(...pts.map((p) => p[1])))} m, flight ${f3(K.Tf, 2)} s`);
  // turns in flight, from the ball hinge itself
  const angle = (t) => sampler.launch.fn(t).rot.ball, turns = (angle(D) - angle(K.t1)) / 360;
  check('launch: 2 to 4 full turns in flight', turns >= 2 && turns <= 4, `${f3(turns, 2)} turns`);
  // spin about the centre: every plate vertex keeps its distance from the ball centre, and the centre stays on the path
  const shell = solidParts.filter((p) => /^(dome|chest|back|pauldron|shield|heel|shinguard|hock)/.test(p.name));
  let spread = 0; const W0 = poseAt('launch', K.t1), c = W0.get('ball').p, d0 = shell.map((p) => { const V = partVerts(p, W0); return Array.from({ length: V.length / 3 }, (_, i) => Math.hypot(V[i * 3] - c[0], V[i * 3 + 1] - c[1], V[i * 3 + 2] - c[2])); });
  for (let i = 1; i <= 24; i++) { const W = poseAt('launch', K.t1 + (K.Tf * i) / 24), q = W.get('ball').p; shell.forEach((p, k) => { const V = partVerts(p, W); for (let v = 0; v < V.length / 3; v += 5) spread = Math.max(spread, Math.abs(Math.hypot(V[v * 3] - q[0], V[v * 3 + 1] - q[1], V[v * 3 + 2] - q[2]) - d0[k][v])); }); }
  check('spin is about the ball centre (plate radii constant in flight)', spread < 1e-3, `largest radius change ${f3(spread * 1000, 3)} mm; centre error from the path ${f3(maxE * 1000, 2)} mm`);
  // lowest point of the whole mesh over launch and impact
  let low = 1e9, who = '', at = 0;
  for (const [nm, n] of [['charge', 16], ['launch', 72], ['impact', 60]]) for (let i = 0; i <= n; i++) { const t = (clips[nm].duration * i) / n, W = poseAt(nm, t); for (const P of solidParts) { const V = partVerts(P, W); for (let k = 1; k < V.length; k += 3) if (V[k] < low) { low = V[k]; who = P.name; at = `${nm} t=${f3(t, 2)}`; } } }
  check('launch: the ball never goes under the ground (charge, launch, impact)', low > -0.005, `lowest point ${f3(low * 1000, 1)} mm (${who}, ${at})`);
  const ram = ['ram_pad'].map((n) => solidParts.find((p) => p.name === n))[0]; let sl = 0;
  for (let i = 0; i <= 12; i++) { const t = K.t0 + (K.tk * i) / 12, V = partVerts(ram, poseAt('launch', t)); let m = 1e9, mz = 0; for (let k = 0; k < V.length; k += 3) if (V[k + 1] < m) { m = V[k + 1]; mz = V[k + 2]; } sl = Math.max(sl, Math.abs(m)); }
  check('catapult: the ram foot stays on the ground while it drives', sl < 0.03, `pad height within ${f3(sl * 1000, 1)} mm of y = 0 through the stroke`);
  const iEnd = poseAt('impact', clips.impact.duration).get('ball').p;
  check('impact: the ball stops upright on the ground', Math.abs(iEnd[1] - RG) < 1e-3, `centre y ${f3(iEnd[1])}, ${f3(iEnd[2])} m from the start`);
}

// ---------- overlaps through the fold ----------
// The brief's question: does a shell plate pass through the torso where it can be seen? Parts of the torso group are the ones riding
// ball, torso, waist, neck and the lights; every other pair (limb against limb, plate against limb) is listed, not failed: see scifi_walker.md.
if (!has('--noclash')) {
  const ctx = clashCtx(built, fg.state.overlaps || []), out = new Map(), big = ctx.parts;
  const plateRe = /^(dome|chest(_pad|_seam|_mark|_chev|_bolts)?|head_crown|crown|abdomen|abd_|tail_plate|keel_|pauld|back|cheek_plate|collar_plate|shield|sh_pad|sh_mark|sh_seam|sh_bolts|shf_plate|sha_plate|heel|toe_plate|shinguard|guard_|knee_plate|hock($|\.|_pad))/;
  const torsoBones = new Set(['ball', 'torso', 'waist', 'neck', 'head_yaw', 'head', 'ram1', 'ram2']);
  const shell = (p) => plateRe.test(p.name) && p.bone.name !== 'torso' && p.bone.name !== 'waist';
  for (const nm of ['fold', 'unfold']) {
    const D = clips[nm].duration, N = Math.ceil(D * 15);
    for (let i = 0; i <= N; i++) {
      const t = (D * i) / N, W = poseAt(nm, t), boxes = big.map((p) => { const w = W.get(p.bone.name), lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let k = 0; k < 8; k++) { const c = [k & 1 ? p.hi[0] : p.lo[0], k & 2 ? p.hi[1] : p.lo[1], k & 4 ? p.hi[2] : p.lo[2]], q = add(w.p, quatRotate(w.q, sub(c, p.bone.head))); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); } } return { lo, hi }; });
      for (let a = 0; a < big.length; a++) for (let b = a + 1; b < big.length; b++) {
        const pr = ctx.pair(big[a], big[b]); if (!pr) continue;
        const A = boxes[a], B = boxes[b]; if (A.lo[0] > B.hi[0] || B.lo[0] > A.hi[0] || A.lo[1] > B.hi[1] || B.lo[1] > A.hi[1] || A.lo[2] > B.hi[2] || B.lo[2] > A.hi[2]) continue;
        const pa = posedPart(big[a], W.get(big[a].bone.name)), pb = posedPart(big[b], W.get(big[b].bone.name)), x = pa.intersect(pb), v = x.volume();
        if (v > 1e-5) {
          const k = `${big[a].name} / ${big[b].name}`, e = out.get(k);
          if (!e || v > e.v) { const box = x.boundingBox(), c = W.get('ball').p, rr = Math.max(...[box.min, box.max].flatMap((m) => [box.min, box.max].map((n) => Math.hypot(m[0] - c[0], n[1] - c[1], m[2] - c[2])))); out.set(k, { v, clip: nm, t, a: big[a], b: big[b], rr }); }
        }
        pa.delete(); pb.delete(); x.delete();
      }
    }
  }
  const list = [...out].sort((p, q) => q[1].v - p[1].v);
  const vsTorso = list.filter(([, e]) => (shell(e.a) && torsoBones.has(e.b.bone.name)) || (shell(e.b) && torsoBones.has(e.a.bone.name)));
  const worst = vsTorso[0];
  check('fold/unfold: no moving shell plate passes through the torso, pelvis or head', vsTorso.length === 0, vsTorso.length ? `${vsTorso.length} pairs, worst ${worst[0]} ${f3(worst[1].v * 1e6, 0)} cm3 at ${worst[1].clip} t=${f3(worst[1].t, 2)}` : 'no overlap above 10 cm3 at 15 poses per second');
  console.log(`INFO  other overlaps above 10 cm3 while folding (limb against limb or plate): ${list.length - vsTorso.length} pairs, largest ${list[0] ? `${list[0][0]} ${f3(list[0][1].v * 1e6, 0)} cm3 (${list[0][1].clip} t=${f3(list[0][1].t, 2)})` : 'none'}`);
  if (has('--clash')) for (const [k, e] of list.slice(0, 50)) console.log(`   ${k}  ${f3(e.v * 1e6, 1)} cm3  ${e.clip} t=${f3(e.t, 2)}`);
  ctx.done();
}
const failed = results.filter((r) => !r.pass);
console.log(failed.length ? `${failed.length} FAILED` : 'all pass');
process.exit(0);
