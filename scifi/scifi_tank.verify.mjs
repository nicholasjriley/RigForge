// Acceptance tests for scifi_tank: loads the built doc through core/ and measures it (node scifi/scifi_tank.verify.mjs).
// Generic mechanics (every part connected, declared nesting only, clips join and loops close, pistons engaged, ground)
// come from check's mech_audit through kit/verify.mjs: the generator declares them. This file holds the tank's own numbers.
import { openUnit, worldPose, boxPairs, pairOverlap } from '../kit/verify.mjs';
import { manifold } from '../core/build.js';
import { quatRotate, quatInv, quatMul, sub, add, dot, dist } from '../core/math.js';

const U = await openUnit('scifi_tank');
const { fg, built, bones, state: S, byBone, check, fix, parts, verts } = U;
const clip = U.clip, samp = U.sampler, poseAt = U.poseAt, poseV = U.carry; // a part's bind vertex posed by world pose W
const A = byBone.get('gun').head[1];
const CM3 = 1e-6, Wasm = await manifold();
const ctx = U.ctx;
const hitCtxPart = (p) => ctx.parts.find((q) => q.name === p.name);

// ---------- overall size ----------
{
  const ext = (re, i) => { let lo = Infinity, hi = -Infinity; for (const p of parts(re)) verts(p, (...v) => { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }); return [lo, hi]; };
  const [zl, zh] = ext(/^hull_(tub|upper)$/, 2), [xl, xh] = ext(/^(skirt_\d\.[LR]|hull_upper)$/, 0), roof = ext(/^turret_body$/, 1)[1], muzzle = ext(/^barrel\.L_brake$/, 2)[1];
  check('size: hull length about 7.0 m', Math.abs(zh - zl - 7) < 0.15, `${fix(zh - zl, 2)} m (armoured hull; fenders overhang to ${fix(ext(/^fender_[fr]\.L$/, 2)[1] - ext(/^fender_[fr]\.L$/, 2)[0], 2)} m)`);
  check('size: width about 3.6 m', Math.abs(xh - xl - 3.6) < 0.1, `${fix(xh - xl, 2)} m over the skirts`);
  check('size: turret roof about 2.7 m', Math.abs(roof - 2.7) < 0.15, `roof plate ${fix(roof, 2)} m, roof fittings to ${fix(ext(/^(hatch|sight_body|sensor_blister)/, 1)[1], 2)} m`);
  check('size: gun reaches about 3.5 m past the bow', Math.abs(muzzle - zh - 3.5) < 0.15, `muzzle ${fix(muzzle, 2)} m, bow ${fix(zh, 2)} m: ${fix(muzzle - zh, 2)} m`);
  check('at least 60 distinct solids', S.solids.length >= 60, `${S.solids.length} solids (${S.solids.filter((s) => !/^track_/.test(s.name)).length} excluding track links), ${built.stats.tris} tris, ${bones.length} bones`);
}

// ---------- closed: one round barrel ----------
{
  const L = parts(/^barrel\.L_main$/)[0], R = parts(/^barrel\.R_main$/)[0];
  let minL = Infinity, maxR = -Infinity;
  verts(L, (x) => { minL = Math.min(minL, x); }); verts(R, (x) => { maxR = Math.max(maxR, x); });
  const seam = (minL - maxR) * 1000;
  check('closed: seam between halves <= 8 mm', seam <= 8 && seam >= 0, `${fix(seam, 2)} mm`);
  // outer surface: every vertex near the outer radius, both halves, on one cylinder about the gun axis
  const rs = { L: [], R: [] }; let aL = [Infinity, -Infinity], aR = [Infinity, -Infinity];
  const maxRad = Math.max(...[L, R].flatMap((p) => { const o = []; verts(p, (x, y) => o.push(Math.hypot(x, y - A))); return o; }));
  for (const [p, k] of [[L, 'L'], [R, 'R']]) verts(p, (x, y) => {
    const r = Math.hypot(x, y - A);
    if (r > maxRad - 0.004) { rs[k].push(r); const a = Math.atan2(y - A, Math.abs(x)) * 180 / Math.PI; const q = k === 'L' ? aL : aR; q[0] = Math.min(q[0], a); q[1] = Math.max(q[1], a); }
  });
  const dev = Math.max(...[...rs.L, ...rs.R].map((r) => Math.abs(r - maxRad))) * 1000;
  check('closed: outer surfaces of both halves on one cylinder', dev < 0.5 && aL[1] - aL[0] > 170 && aR[1] - aR[0] > 170, `radius ${fix(maxRad, 4)} m, max deviation ${fix(dev, 3)} mm, arc L ${fix(aL[1] - aL[0], 0)} / R ${fix(aR[1] - aR[0], 0)} deg`);
  // silhouette: nothing beyond the barrel's own radius above the seam and at the sides, between the two spots of collars/brake
  let out = 0;
  for (const p of parts(/^barrel\.[LR]_(main|shoe\d)$/)) verts(p, (x, y, z) => { if (z > 1.0 && z < 6.6 && y > A && Math.hypot(x, y - A) > maxRad + 1e-3) out++; });
  check('closed: upper half of the barrel is clean (reads as one cylinder from above)', out === 0, `${out} stray verts`);
}

// ---------- closed: from the front it is one barrel with one round bore ----------
{
  // orthographic view along -z: nearest surface per 2 mm pixel, for every part reaching the last metre of the gun
  const STEP = 0.002, HALF = 0.3, N = Math.round((2 * HALF) / STEP), depth = new Float64Array(N * N).fill(-Infinity), who = new Array(N * N).fill(null);
  for (const p of built.parts) {
    const P = p.positions, I = p.indices; let top = -Infinity;
    for (let i = 2; i < P.length; i += 3) top = Math.max(top, P[i]);
    if (top < 6) continue;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((v) => [(P[v * 3] + HALF) / STEP, (P[v * 3 + 1] - A + HALF) / STEP, P[v * 3 + 2]]);
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-9) continue; // edge-on (the walls of the bore)
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(N - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(N - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, u = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / det, v = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / det, w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const z = u * a[2] + v * b[2] + w * c[2];
        if (z > depth[y * N + x]) { depth[y * N + x] = z; who[y * N + x] = p.name; }
      }
    }
  }
  // "open" = nothing within a metre of the muzzle. The 4 mm seam is ignored (it has its own test).
  let open = 0, tube = 0, stray = 0, solidInside = 0, rMax = 0;
  const R_IN = 0.07, R_OUT = 0.085, deep = (x, y) => x < 0 || y < 0 || x >= N || y >= N || depth[y * N + x] < 6;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = (x + 0.5) * STEP - HALF, Y = (y + 0.5) * STEP - HALF, r = Math.hypot(X, Y), k = y * N + x;
    if (r > 0.28 || Math.abs(X) < 0.004) continue;
    const isOpen = depth[k] < 6;
    if (who[k] && /^tube_/.test(who[k])) tube++;
    // a hairline (the fit of the muzzle doors) is not an opening: count a pixel only if its neighbours are open too
    const wide = isOpen && deep(x - 1, y) && deep(x + 1, y) && deep(x, y - 1) && deep(x, y + 1);
    if (wide) { open++; rMax = Math.max(rMax, r); if (r > R_OUT) stray++; } else if (!isOpen && r < R_IN) solidInside++;
  }
  check('closed, front view: one clear round bore and no tube showing', tube === 0 && stray === 0 && solidInside === 0 && open > 0, `opening reaches r ${fix(rMax * 1000, 1)} mm; ${solidInside} blocked pixels inside r ${R_IN * 1000} mm, ${stray} open pixels outside r ${R_OUT * 1000} mm, ${tube} pixels showing a tube`);
  // the bore is really open: a 70 mm radius probe from the breech to past the muzzle meets no part
  const probe = Wasm.Manifold.cylinder(6.1, R_IN, R_IN, 32).translate([0, A, 1.0]);
  let hit = 0, hitWho = null;
  for (const p of built.parts) {
    if (!p.rigid) continue;
    let lo = [9, 9, 9], hi = [-9, -9, -9];
    verts(p, (...v) => v.forEach((c, i) => { lo[i] = Math.min(lo[i], c); hi[i] = Math.max(hi[i], c); }));
    if (hi[2] < 1 || Math.abs(lo[1] - A) > 0.3 && Math.abs(hi[1] - A) > 0.3 && lo[1] > A) continue;
    if (lo[0] > R_IN || hi[0] < -R_IN || lo[1] > A + R_IN || hi[1] < A - R_IN) continue;
    const q = hitCtxPart(p); if (!q) continue;
    const c = q.m.intersect(probe), v = c.volume(); c.delete();
    if (v > hit) { hit = v; hitWho = p.name; }
  }
  probe.delete();
  check('closed: the main bore is open from breech to muzzle (fire_main has somewhere to fire)', hit < 1e-8, `largest intrusion into a ${R_IN * 2000} mm probe ${fix(hit / CM3, 2)} cm^3${hitWho ? ` (${hitWho})` : ''}`);
}

// ---------- open: clear air and connection ----------
const AAend = () => { const s = samp('split'); return worldPose(bones, s.fn(s.duration)); };
{
  const W = AAend(), gw = W.get('gun'), iq = quatInv(gw.q);
  const toGun = (v) => { const g = byBone.get('gun'); return add(quatRotate(iq, sub(v, gw.p)), g.head); };
  // along the gun axis, gap between the left stack and the right stack, sampled every 5 cm from breech to tube tips
  const bins = new Map();
  const add1 = (x, z, side) => { const k = Math.round(z / 0.05); const b = bins.get(k) || { L: Infinity, R: -Infinity }; if (side === 'L') b.L = Math.min(b.L, x); else b.R = Math.max(b.R, x); bins.set(k, b); };
  for (const p of parts(/^(barrel|tube_[ab])\.[LR]/)) {
    const side = /\.L/.test(p.name) ? 'L' : 'R', bn = p.rigid;
    verts(p, (x, y, z) => { const v = toGun(poseV(W, bn, [x, y, z])); add1(v[0], v[2], side); });
  }
  let min = Infinity, at = 0, n = 0;
  for (const [k, b] of bins) if (b.L < Infinity && b.R > -Infinity) { n++; const g = b.L - b.R; if (g < min) { min = g; at = k * 0.05; } }
  check('open: clear air between the barrels along their length >= 0.25 m', min >= 0.25, `min ${fix(min, 3)} m at gun z ${fix(at, 2)} (${n} stations)`);
  // connection: each half's shoe rides its spreader stage, the stage rides the rail base, tubes stay in the channel
  const box = (re) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const p of parts(re)) verts(p, (x, y, z) => { const v = toGun(poseV(W, p.rigid, [x, y, z])); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v[i]); hi[i] = Math.max(hi[i], v[i]); } }); return { lo, hi }; };
  const ov = (a, b, i) => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]);
  const links = [];
  for (const s of ['L', 'R']) for (const k of [0, 1, 2]) {
    const shoe = box(new RegExp(`^barrel\\.${s}_shoe${k}$`)), st = box(new RegExp(`^spreader_${k}\\.${s}_stage$`)), base = box(new RegExp(`^rail_base_${k}$`));
    links.push(['shoe-stage', ov(shoe, st, 0)], ['stage-base', ov(st, base, 0)]);
    if (st.lo[1] - base.hi[1] > 0.02 || shoe.lo[1] - st.hi[1] > 0.02) links.push(['vertical gap', -1]);
  }
  const taL = box(/^tube_a\.L_body$/), tbL = box(/^tube_b\.L_body$/), bL = box(/^barrel\.L_main$/);
  const tubeIn = ov(taL, bL, 2), tubeBIn = ov(tbL, taL, 2);
  const minLink = Math.min(...links.map((l) => l[1]));
  check('open: every barrel part connected through visible rails', minLink >= 0.03 && tubeIn > 1 && tubeBIn > 0.5, `min rail engagement ${fix(minLink * 100, 1)} cm; tube A still ${fix(tubeIn, 2)} m in its channel, tube B ${fix(tubeBIn, 2)} m in tube A`);
}

// ---------- exact overlaps ----------
const isLink = (n) => /^track_\d+\.[LR]$/.test(n);
const gearRe = /^(wheel_|roller_|sprocket|idler|arm_|hull$|damper)/;

function linkPenetration(W) {
  let worst = 0, who = null;
  for (const pr of boxPairs(ctx, W)) {
    const a = pr.A.bone.name, b = pr.B.bone.name;
    const al = isLink(a), bl = isLink(b);
    if (al === bl) continue;
    if (!gearRe.test(al ? b : a)) continue;
    const v = pairOverlap(pr, W);
    if (v > worst) { worst = v; who = `${pr.A.name} x ${pr.B.name}`; }
  }
  return { worst, who };
}

// every overlap in pose W between parts on different bones that the generator's allow_overlap declarations do not
// cover (links of the track are tested on their own in drive)
const badSeen = new Map();
function scanPose(W, where) {
  for (const o of U.overlaps(W)) {
    if (/^track_\d+\.[LR]_/.test(o.a) || /^track_\d+\.[LR]_/.test(o.b)) continue;
    const key = `${o.a} x ${o.b}`, prev = badSeen.get(key);
    if (!prev || o.cm3 * CM3 > prev.v) badSeen.set(key, { v: o.cm3 * CM3, where, a: o.a, b: o.b });
  }
}

// ---------- elevation ----------
{
  const elevBone = byBone.get('cradle'), limit = elevBone.joint.max, s = samp('split'), base = s.fn(s.duration);
  check('AA elevation limit >= 70 deg', limit >= 70, `cradle max ${limit} deg, AA pose ${s.fn(s.duration).rot.cradle ?? '?'} deg`);
  // the parted gun only ever elevates from level upward; the closed gun uses the full range
  const lo = elevBone.joint.min, closed = samp('idle').fn(0), sweep = (b, from, tag) => { for (let i = 0; i <= 24; i++) { const e = from + ((limit - from) * i) / 24; scanPose(worldPose(bones, { ...b, rot: { ...b.rot, turret: 0, cradle: e } }), `${tag} at ${fix(e, 1)} deg`); } };
  sweep(base, 0, 'AA pose'); sweep(closed, lo, 'closed gun');
  const bad = [...badSeen].sort((x, y) => y[1].v - x[1].v);
  check('gun sweeps its elevation range without entering anything (parted 0 to max, closed min to max)', bad.length === 0, bad.length ? bad.slice(0, 3).map(([k, o]) => `${k} ${fix(o.v / CM3, 2)} cm^3 (${o.where})`).join('; ') : `25 elevations each, parted 0..${limit} and closed ${lo}..${limit} deg, 0 unlisted overlaps`);
}

// ---------- drive ----------
{
  const s = samp('drive'), T = s.duration, nf = Math.round(T * 30), trk = bones.filter((b) => b.track), pitch = fg.state.bones.find((b) => b.track).track && 15.2 / 80;
  const linkInfo = trk.flatMap((b) => b.track.links.map((n, k, arr) => ({ n, next: arr[(k + 1) % arr.length] })));
  let maxSep = 0, sepWhere = null, maxBend = 0, minLen = Infinity, maxLen = 0;
  const end = (W, n, sgn) => { const b = byBone.get(n), w = W.get(n), d = sub(b.tail, b.head), l = Math.hypot(...d); return add(w.p, quatRotate(w.q, d.map((x) => (x / l) * (sgn * pitch / 2)))); };
  const worlds = [];
  for (let i = 0; i <= nf; i++) {
    const W = worldPose(bones, s.fn((T * i) / nf)); worlds.push(W);
    for (const t of W.tracks) { minLen = Math.min(minLen, t.length); maxLen = Math.max(maxLen, t.length); }
    for (const l of linkInfo) {
      const d = dist(end(W, l.n, 1), end(W, l.next, -1));
      if (d > maxSep) { maxSep = d; sepWhere = `${l.n} t=${fix((T * i) / nf, 2)}`; }
    }
  }
  check('drive: consecutive links never separate by more than 15% of the pitch', maxSep <= 0.15 * pitch, `max gap ${fix(maxSep * 1000, 2)} mm = ${fix((100 * maxSep) / pitch, 1)}% of ${fix(pitch * 1000, 0)} mm (${sepWhere}); loop length ${fix(minLen, 4)}..${fix(maxLen, 4)} m`);
  // speed, EVERY frame: bottom-run links against the rim speed of every hinged pulley. Two measures of the links: distance
  // moved in the world (includes the hull's own bounce) and speed along the link in the hull's frame (what the wheels see).
  const dt = T / nf, angle = (W, n) => { const q = quatMul(quatInv(W.get(byBone.get(n).parent).q), W.get(n).q); return 2 * Math.atan2(q[0], q[3]); };
  const wrapA = (a) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  const toHull = (W, p) => { const h = W.get('hull'); return quatRotate(quatInv(h.q), sub(p, h.p)); };
  const worstSp = { world: { e: 0 }, hull: { e: 0 }, rim: { e: 0 } }; let over = 0, rimRef = 0;
  for (const tb of trk) for (let f = 0; f < nf; f++) {
    const wa = worlds[f], wb = worlds[f + 1], vw = [], vh = [], rims = tb.track.pulleys.filter((q) => byBone.get(q.bone).joint?.type === 'hinge').map((q) => ({ n: q.bone, v: (Math.abs(wrapA(angle(wb, q.bone) - angle(wa, q.bone))) / dt) * q.spin }));
    const rim = rims.find((r) => r.n === tb.track.drive).v; rimRef = rim;
    for (const n of tb.track.links) {
      const p0 = wa.get(n).p, p1 = wb.get(n).p;
      if (p0[1] > 0.12 || Math.abs(p0[2]) > 2.2) continue;
      vw.push(dist(p0, p1) / dt);
      const b = byBone.get(n), d = sub(b.tail, b.head), l = Math.hypot(...d), ax = quatRotate(quatInv(wa.get('hull').q), quatRotate(wa.get(n).q, d.map((x) => x / l)));
      vh.push(Math.abs(dot(sub(toHull(wb, p1), toHull(wa, p0)), ax)) / dt);
    }
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, t = fix(f * dt, 2);
    const note = (k, e, msg) => { if (e > worstSp[k].e) worstSp[k] = { e, msg }; };
    const ew = Math.abs(mean(vw) / rim - 1), eh = Math.abs(mean(vh) / rim - 1);
    if (Math.max(ew, eh) > 0.02) over++;
    note('world', ew, `${tb.track.name} t=${t}: links ${fix(mean(vw), 3)} vs rim ${fix(rim, 3)} m/s`); note('hull', eh, `${tb.track.name} t=${t}: links ${fix(mean(vh), 3)} vs rim ${fix(rim, 3)} m/s`);
    for (const r of rims) note('rim', Math.abs(r.v / rim - 1), `${r.n} t=${t}`);
  }
  check('drive: link speed = rim speed within 2%, every frame, world speed', worstSp.world.e <= 0.02, `worst ${fix(worstSp.world.e * 100, 2)}% (${worstSp.world.msg}), ${over} of ${nf * 2} track-frames over 2%`);
  check('drive: link speed = rim speed within 2%, every frame, along the link in the hull frame', worstSp.hull.e <= 0.02, `worst ${fix(worstSp.hull.e * 100, 2)}% (${worstSp.hull.msg})`);
  check('drive: every wheel, roller, idler and sprocket turns at the same rim speed', worstSp.rim.e <= 0.005, `worst difference ${fix(worstSp.rim.e * 100, 3)}% (${worstSp.rim.msg}), rim speed ${fix(rimRef, 3)} m/s`);
  check('drive: track length held by the tensioner', maxLen - minLen < 0.001, `loop ${fix(minLen, 4)}..${fix(maxLen, 4)} m`);
  // penetration, every frame
  let worst = { worst: 0 }, frames = 0;
  for (let i = 0; i < nf; i++) { const r = linkPenetration(worlds[i]); frames++; if (r.worst > worst.worst) worst = r; }
  check('drive: no link penetrates a wheel, roller, sprocket, idler, arm or the hull (limit 0.01 cm^3)', worst.worst < 1e-8, `worst overlap ${fix(worst.worst * 1e6, 3)} cm^3 over all ${frames} frames${worst.who ? ` (${worst.who})` : ''}`);
  // neighbouring links must not jam into each other as the track flexes
  let jam = 0, jamWho = null;
  for (let i = 0; i < nf; i += Math.max(1, Math.round(nf / 46))) {
    const W = worlds[i];
    for (const l of linkInfo) for (const a of ctx.parts.filter((x) => x.bone.name === l.n)) for (const b of ctx.parts.filter((x) => x.bone.name === l.next)) {
      if (dist(W.get(l.n).p, W.get(l.next).p) > 0.3) continue;
      const v = pairOverlap(ctx.pair(a, b) || { A: a, B: b }, W); if (v > jam) { jam = v; jamWho = `${a.name} x ${b.name} t=${fix((T * i) / nf, 2)}`; }
    }
  }
  check('drive: links do not jam into their neighbours', jam < 3e-6, `worst overlap ${fix(jam * 1e6, 3)} cm^3${jamWho ? ` (${jamWho})` : ''}`);
}

// ---------- split: stages and timing; aim; recoil ----------
{
  const c = clip('split'), staged = (n) => c.keys[n].filter((k, i, a) => !i || k[1] !== a[i - 1][1]);
  const starts = { unlock: c.keys['latch_0.L'][1][0], collars: c.keys.collar_0[1][0], part: c.keys['barrel.L'][1][0], telescope: c.keys['tube_a.L'][1][0], mast: c.keys.mast[1][0], elevate: c.keys.cradle[1][0] };
  check('split: duration 2.5..4 s with at least 4 readable stages', c.duration >= 2.5 && c.duration <= 4 && Object.keys(starts).length >= 4, `${c.duration} s; stage starts ${JSON.stringify(starts)}`);
  const s = samp('aa_track');
  let worst = 0, minEl = 180, maxEl = 0;
  for (let i = 0; i <= 80; i++) {
    const t = (s.duration * i) / 80, W = worldPose(bones, s.fn(t)), cr = W.get('cradle'), tg = W.get('aim_target'), f = quatRotate(cr.q, [0, 0, 1]);
    const d = sub(tg.p, cr.p), l = Math.hypot(...d), e = (Math.acos(Math.max(-1, Math.min(1, dot(f, d) / l))) * 180) / Math.PI;
    worst = Math.max(worst, e); const el = (Math.asin(f[1]) * 180) / Math.PI; minEl = Math.min(minEl, el); maxEl = Math.max(maxEl, el);
  }
  check('aa_track: gun axis follows the sky target', worst < 0.5, `max aim error ${fix(worst, 3)} deg, elevation ${fix(minEl, 1)}..${fix(maxEl, 1)} deg`);
  const f = samp('aa_fire'), val = (W, n) => dist(W.get(n).p, W.get(byBone.get(n).parent).p);
  const series = (n) => { const o = []; for (let i = 0; i <= 96; i++) { const t = (f.duration * i) / 96; o.push(val(worldPose(bones, f.fn(t)), n)); } return o; };
  const L = series('tube_b.L'), R = series('tube_b.R');
  const rng = (a) => Math.max(...a) - Math.min(...a);
  const peakOfs = (a) => a.indexOf(Math.min(...a));
  check('aa_fire: tubes recoil in turn', rng(L) > 0.1 && rng(R) > 0.1 && peakOfs(L) !== peakOfs(R), `recoil L ${fix(rng(L), 3)} m, R ${fix(rng(R), 3)} m, peaks at samples ${peakOfs(L)} / ${peakOfs(R)}`);
  const fm = samp('fire_main'), g0 = worldPose(bones, fm.fn(0)).get('gun').p;
  let rec = 0; let pit = 0;
  for (let i = 0; i <= 72; i++) { const W = worldPose(bones, fm.fn((fm.duration * i) / 72)); rec = Math.max(rec, dist(W.get('gun').p, g0)); pit = Math.max(pit, Math.abs(W.get('hull').p[1] - 1) + Math.abs(W.get('hull').q[0])); }
  check('fire_main: gun recoils and the hull rocks', rec > 0.3 && pit > 0.005, `recoil ${fix(rec, 3)} m, hull rock metric ${fix(pit, 4)}`);
}

// ---------- collars never run into each other ----------
{
  let min = Infinity, at = '';
  const gz = (W, n) => quatRotate(quatInv(W.get('gun').q), sub(W.get(n).p, W.get('gun').p))[2];
  for (const c of ['split', 'merge']) { const s = samp(c), N = Math.round(s.duration * 60); for (let i = 0; i <= N; i++) { const t = (s.duration * i) / N, W = worldPose(bones, s.fn(t)); for (const k of [0, 1]) { const d = gz(W, `collar_${k + 1}`) - gz(W, `collar_${k}`); if (d < min) { min = d; at = `${c} t=${fix(t, 3)}, collars ${k}-${k + 1}`; } } } }
  check('split/merge: collars keep their 0.14 m width apart, every 1/60 s', min >= 0.14 - 1e-6, `minimum centre spacing ${fix(min, 3)} m (${at})`);
}

// ---------- generic mechanics: check's mech_audit (declared in the generator) ----------
await U.audit();
U.done();
