// Mechanical audit (op mech_audit), run by check through mechCheck. These are the faults that the sci-fi builds
// (tank, VTOL, walker) passed their own tests with and only an independent review found:
//   - a part that is connected to nothing (the tank's breech floated free once the gun had split),
//   - parts on different bones buried in each other at rest (a pin through a crank: clash only sees NEW overlap),
//   - clips that pop where they chain into each other, or loops that do not close,
//   - wheels and feet that should be planted but skid or lift (the VTOL's gear slid on touchdown),
//   - parts that go under the ground (track links on a dip).
// Each is measured on the frames the GLB will carry (clipFrames, 30 fps) and reported at its worst frame.
// mech-check.js passes its clash context and posing helpers in (this module must not import it: it awaits manifold).
import { worldPose, clipSampler, skinPart } from './anim.js';
import { keyedBones } from './contract.js';
import { clipFrames } from './springs.js';
import { poseWorlds } from './build.js';
import { resolvePoint } from './ops.js';
import { quatRotate, quatInv, quatMul, sub, add, dist, r4, DEG, mirrorName, cross, scale, dot, norm } from './math.js';
import { axisOf, jointType, twistAngle } from './rig.js';

export const AUDIT_DEFAULTS = { gap: 0.005, every: 0.5, overlap: true, loops: true, ground: { y: 0, tol: 0.01 }, poseMm: 1, poseDeg: 0.5 };
// overlap at rest worth reporting: more than 0.5 cm^3 and more than 1% of the smaller part (a grazing bevel is not)
const OVERLAP_MIN = { abs: 0.5e-6, frac: 0.01 };

const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
const matcher = (pats) => { const rs = [pats || []].flat().filter(Boolean).map(globRe); return (n) => rs.some((r) => r.test(n)); };
// (normalised: world quats are products down a chain of keyed quats, each a few 1e-6 off unit length, and with springs
// the products are not renormalised; acos of an unnormalised q.q read a quat compared with itself as 0.5 deg)
export const angDeg = (a, b) => {
  const la = Math.hypot(a[0], a[1], a[2], a[3]), lb = Math.hypot(b[0], b[1], b[2], b[3]);
  return (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) / ((la * lb) || 1)))) / DEG;
};
const list = (a, n = 6) => a.slice(0, n).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');

// Worst position and rotation difference between two solved poses, over the bones that carry something.
// rootMode 'xz' forgives the root's travel along the ground, 'all' any root travel (root motion between clips).
export function poseDiff(bones, Wa, Wb, rootMode = null) {
  let off = [0, 0, 0];
  const root = bones.find((b) => !b.parent && !b.control);
  if (rootMode && root) { const d = sub(Wb.get(root.name).p, Wa.get(root.name).p); off = rootMode === 'xz' ? [d[0], 0, d[2]] : d; }
  const w = { mm: 0, mmBone: null, deg: 0, degBone: null };
  for (const b of bones) {
    if (b.control) continue;
    const a = Wa.get(b.name), c = Wb.get(b.name);
    const mm = dist(add(a.p, off), c.p) * 1000, deg = angDeg(a.q, c.q);
    if (mm > w.mm) { w.mm = mm; w.mmBone = b.name; }
    if (deg > w.deg) { w.deg = deg; w.degBone = b.name; }
  }
  return { mm: r4(w.mm), mmBone: w.mmBone, deg: r4(w.deg), degBone: w.degBone };
}

// Overlay clips (mech_audit chains {layer}): compare only some bones, in their PARENT's frame (a one-shot that keys the
// lips plays on top of an idle that crouches the root: what must meet is the lips' own motion, not where the crouch
// carries them).
export function poseDiffLocal(bones, Wa, Wb, names) {
  const byName = new Map(bones.map((b) => [b.name, b])), w = { mm: 0, mmBone: null, deg: 0, degBone: null };
  const local = (W, b) => {
    const x = W.get(b.name), pa = b.parent ? W.get(b.parent) : null;
    if (!pa) return x;
    const iq = quatInv(pa.q);
    return { q: quatMul(iq, x.q), p: quatRotate(iq, sub(x.p, pa.p)) };
  };
  for (const n of names) {
    const b = byName.get(n); if (!b || b.control) continue;
    const a = local(Wa, b), c = local(Wb, b), mm = dist(a.p, c.p) * 1000, deg = angDeg(a.q, c.q);
    if (mm > w.mm) { w.mm = mm; w.mmBone = n; }
    if (deg > w.deg) { w.deg = deg; w.degBone = n; }
  }
  return { mm: r4(w.mm), mmBone: w.mmBone, deg: r4(w.deg), degBone: w.degBone };
}
const hiddenIn = (w) => !!w?.s && Math.max(w.s[0], w.s[1], w.s[2]) < 0.05;

// The HIGHEST bone (nearest the root) whose own pose, in its parent's frame, differs between two solved poses: the
// bone to re-key. (poseDiff's worst bone is the far descendant that the difference swings furthest: a raised upper arm
// shows as the fingertip.) names: only these bones; rootMode as poseDiff (the root's travel forgiven).
export function ownDiff(bones, Wa, Wb, { tolMm = 1, tolDeg = 0.5, names = null, rootMode = null } = {}) {
  const byName = new Map(bones.map((b) => [b.name, b])), only = names && new Set(names);
  const depth = (b) => { let d = 0; for (let x = b; x?.parent && d < 99; x = byName.get(x.parent)) d++; return d; };
  const order = bones.filter((b) => !b.control && (!only || only.has(b.name))).map((b, i) => [depth(b), i, b]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  for (const [, , b] of order) {
    const a = Wa.get(b.name), c = Wb.get(b.name), pa = b.parent && Wa.get(b.parent), pc = b.parent && Wb.get(b.parent);
    if (!a || !c) continue;
    let la = a, lc = c;
    if (pa && pc) { const ia = quatInv(pa.q), ic = quatInv(pc.q); la = { q: quatMul(ia, a.q), p: quatRotate(ia, sub(a.p, pa.p)) }; lc = { q: quatMul(ic, c.q), p: quatRotate(ic, sub(c.p, pc.p)) }; }
    let dp = sub(lc.p, la.p);
    if (!b.parent && rootMode) dp = rootMode === 'xz' ? [0, dp[1], 0] : [0, 0, 0];
    const mm = Math.hypot(...dp) * 1000, deg = angDeg(la.q, lc.q);
    if (mm > tolMm || deg > tolDeg) return { bone: b.name, mm: r4(mm), deg: r4(deg) };
  }
  return null;
}
// "(worst: 'hand' 104 mm, 'hand' 20 deg; the highest bone whose own pose differs: 'arm' 20 deg, keyed [0,0,20] at the
// end and [0,0,0] at the start)"; Pe / Ps: the keyed (unsolved) poses at the two sides, for the key values
const fmtV = (v) => (typeof v === 'number' ? `${r4(v)}` : Array.isArray(v) ? `[${v.map((x) => r4(x)).join(', ')}]` : null);
function seamWorst(d, own, Pe, Ps, sides = ['the end', 'the start']) {
  const w = [d.mmBone && d.mm > 0 ? `'${d.mmBone}' ${d.mm} mm` : null, d.degBone && d.deg > 0 ? `'${d.degBone}' ${d.deg} deg` : null].filter(Boolean).join(', ');
  let o = '';
  if (own) {
    const n = own.bone, val = (P) => fmtV(P?.quats?.[n] ?? P?.rot?.[n]), off = (P) => fmtV(P?.offs?.[n]);
    const ve = val(Pe), vs = val(Ps), oe = off(Pe), os = off(Ps);
    const keys = ve != null || vs != null ? `, rotation keyed ${ve ?? 'not'} at ${sides[0]} and ${vs ?? 'not'} at ${sides[1]}` : '';
    const moves = (oe != null || os != null) && oe !== os ? `, move keyed ${oe ?? 'not'} at ${sides[0]} and ${os ?? 'not'} at ${sides[1]}` : '';
    const what = [own.deg > 0 ? `${own.deg} deg` : null, own.mm > 0 ? `${own.mm} mm` : null].filter(Boolean).join(' / ');
    const same = ve != null && ve === vs && !moves ? ' (its keys match: IK, a constraint or a spring moves it)' : '';
    o = `; the highest bone whose own pose differs: '${n}' ${what} in its parent's frame${keys}${moves}${same}`;
  }
  return `(worst: ${w || 'none'}${o})`;
}

// opts: fast (connectivity at clip ends only), allClips (every clip name, when check was limited to some: a chain or
// contact naming a clip left out of this partial check is skipped, not reported as unknown)
export function runAudit(state, built, ctx, H, P, { fast = false, allClips = null } = {}) {
  const A = { ...AUDIT_DEFAULTS, ...state.audit };
  const bones = built.bones, byName = new Map(bones.map((b) => [b.name, b]));
  const t0 = Date.now();
  const out = {};
  const W0 = worldPose(bones, {});
  const frames = (clip) => clipFrames(bones, clip, { settings: state.settings });
  const clipBy = new Map(state.clips.map((c) => [c.name, c]));
  const poseOf = poseWorlds(state, bones);
  const skipped = (n) => !clipBy.has(n) && allClips?.includes(n); // left out of a partial check (check clips)

  // ---- 1. overlap at rest between parts on different bones (pins through lugs must be declared) ----
  if (A.overlap !== false && ctx.parts.length > 1) {
    const found = [];
    for (const pr of H.boxPairs(ctx, W0)) {
      const v = H.overlap(pr.A, pr.B, W0);
      const [S, L] = pr.A.vol <= pr.B.vol ? [pr.A, pr.B] : [pr.B, pr.A]; // "the smaller part in the bigger one"
      if (pr.allow) { if (v > pr.allow.max * 1e-6 + 1e-7) found.push({ a: S.name, b: L.name, cm3: r4(v * 1e6), over: pr.allow.max }); continue; }
      if (v > OVERLAP_MIN.abs && v / S.vol > OVERLAP_MIN.frac) found.push({ a: S.name, b: L.name, cm3: r4(v * 1e6), pct: Math.round((100 * v) / S.vol) });
    }
    found.sort((x, y) => y.cm3 - x.cm3);
    out.overlaps = found;
    // a mirrored pair is one finding
    const shown = found.filter((f) => !(/\.R$/.test(f.a) || /\.R$/.test(f.b)) || !found.some((g) => g.a === mirrorName(f.a) && g.b === mirrorName(f.b)));
    if (shown.length) {
      const desc = shown.map((f) => `'${f.a}' in '${f.b}' ${f.cm3} cm^3${f.over != null ? ` (declared up to ${f.over})` : ` (${f.pct}%)`}`);
      P('warn', 'overlap', `At rest, ${found.length} pair${found.length > 1 ? 's' : ''} of parts on different bones ${found.length > 1 ? 'are' : 'is'} buried in each other without a declaration: ${list(desc, 24)}. If it is meant (a pin through its lug, a rod in its guide), declare it: allow_overlap {a, b, why, max: cm^3}. Otherwise move or trim the parts. (clash only reports overlap that a pose ADDS, so this is the only test that sees it.)`);
    }
  }

  // ---- 2. every part connected to the structure, in every pose ----
  if (A.root) {
    const isFree0 = matcher(A.free), parts = ctx.parts, fxParts = new Set(parts.filter((p) => p.bone?.fx || p.bone?.hideAtRest).map((p) => p.name));
    const aka = new Map(parts.map((p) => [p.name, p.also || []])); // names a merged part was built from
    const isFree = (n) => fxParts.has(n) || isFree0(n) || !!aka.get(n)?.some(isFree0); // effect parts (gesture fx bones) float by design
    // root "auto": the biggest part on the shallowest bone that carries rigid parts (the hull of a vehicle, the pelvis
    // plate of a robot), so a model that never named its structure still gets the floating-part test
    // 'ground' among the roots: every part within gap of the ground at bind is rooted (crates, bollards and props that
    // stand on the ground beside the structure rather than on it)
    const rootList = [A.root].flat(), named = rootList.filter((r) => r !== 'ground'), onGround = named.length < rootList.length;
    const auto = named.length === 1 && named[0] === 'auto';
    const depth = (b) => { let d = 0; for (let x = b; x?.parent && d < 99; x = byName.get(x.parent)) d++; return d; };
    const dmin = auto && parts.length ? Math.min(...parts.map((p) => depth(p.bone))) : 0;
    let roots = auto ? parts.filter((p) => depth(p.bone) === dmin).sort((a, b) => b.vol - a.vol).slice(0, 1) : parts.filter(((m) => (p) => m(p.name) || !!p.also?.some(m))(matcher(rootList)));
    // a root entry that names no part but names a bone (as allow_overlap accepts) roots every rigid part on that bone
    // a flesh group is a link (eyes on a flesh stalk, a core in a gel body): rigid parts that sit on one flesh group at
    // bind, where it is skinned to their own bone chain, are joined through it in every pose (H.fleshContacts)
    const flesh = H.fleshContacts && built.parts.some((p) => !p.rigid && p.weights) ? H.fleshContacts(A.gap) : [];
    // a root entry that names a flesh group roots every rigid part sitting on it
    const fleshRoot = auto ? [] : named.filter((r) => !parts.some((p) => matcher(r)(p.name) || !!p.also?.some(matcher(r))) && flesh.some((f) => matcher(r)(f.flesh) || (f.group && matcher(r)(f.group))));
    if (fleshRoot.length) { const m = matcher(fleshRoot); for (const f of flesh) if (m(f.flesh) || (f.group && m(f.group))) for (const i of f.parts) if (!roots.includes(parts[i])) roots = [...roots, parts[i]]; }
    const byBone = auto ? [] : named.filter((r) => !fleshRoot.includes(r) && !parts.some((p) => matcher(r)(p.name) || !!p.also?.some(matcher(r))) && bones.some((b) => matcher(r)(b.name)));
    if (byBone.length) { const m = matcher(byBone); roots = [...roots, ...parts.filter((p) => !roots.includes(p) && !fxParts.has(p.name) && p.bone && (m(p.bone.name) || (p.bone.vis && m(p.bone.parent))))]; } // (a visible-track bone's parts count as its parent's)
    let grounded = [];
    if (onGround) {
      const gy = A.ground?.y ?? 0;
      grounded = parts.filter((p) => !roots.includes(p) && !fxParts.has(p.name) && p.lo[1] <= gy + A.gap);
      roots = [...roots, ...grounded];
    }
    const rootDesc = (auto ? `auto ('${roots[0]?.name}')` : named.length ? JSON.stringify(named) : '') + (onGround ? `${named.length ? ' + ' : ''}ground (${grounded.length} part${grounded.length === 1 ? '' : 's'} within ${A.gap * 1000} mm of y = ${A.ground?.y ?? 0} at bind)` : '');
    if (!parts.length) P('warn', 'audit', `mech_audit root ${JSON.stringify(A.root)}: this model has no rigid parts (add_solid, or shapes with rigid:true), so there is nothing to root and the floating-part test is skipped. Drop root from mech_audit, or build the structure it should test as solids.`);
    else if (!roots.length) P('warn', 'audit', `mech_audit root ${rootDesc} matches no rigid part. root takes part names or patterns ("hull*"), a bone name (every rigid part on that bone), or a flesh group (every rigid part sitting on it). Parts: ${list(parts.map((p) => p.name), 8)}. Bones that carry parts: ${list([...new Set(parts.map((p) => p.bone?.name).filter(Boolean))], 8)}.`);
    else {
      const poses = [['bind', W0]];
      for (const name of Object.keys(state.poses || {})) { try { poses.push([`pose '${name}'`, poseOf(name)]); } catch { /* a pose taken from a missing clip is reported by the build */ } }
      for (const clip of state.clips) {
        const F = frames(clip), n = F.times.length, D = F.times[n - 1];
        const idx = new Set([0, n - 1]);
        if (!fast && A.every > 0) for (let t = A.every; t < D; t += A.every) idx.add(Math.round((t / D) * (n - 1)));
        for (const i of [...idx].sort((a, b) => a - b)) poses.push([`clip '${clip.name}' t=${r4(F.times[i])}s`, F.worlds[i]]);
      }
      // a track (add_track) is a chain by design: its links are pinned to each other and carried by its pulleys, so they
      // count as joined (their pins are not modelled as touching geometry; the clash test makes the same assumption).
      // The chain joins only the BIGGEST part on each pulley (the wheel body): the rest of a wheel (bolts, caps) must
      // still touch it, or a floating bolt circle would hide behind the track.
      const joined = flesh.filter((f) => f.parts.length > 1).map((f) => [...f.parts]);
      for (const b of bones) if (b.track) {
        const links = new Set(b.track.links), chain = parts.filter((p) => links.has(p.bone.name)).map((p) => p.i);
        for (const q of [...(b.track.pulleys || []).map((x) => x.bone), b.track.drive]) {
          const body = parts.filter((p) => p.bone.name === q).sort((x, y) => y.vol - x.vol)[0];
          if (body) chain.push(body.i);
        }
        joined.push(chain);
      }
      const memo = new Map(); // pair -> {rel, d}: parts whose relative placement did not change cost nothing
      const orphans = new Map(); // signature -> {parts, poses, nearest}
      for (const [where, W] of poses) {
        const r = connect(parts, W, A.gap, H, memo, joined);
        const rootSet = new Set(roots.map((p) => r.find(p.i)));
        // (a part a clip scales away, a hidden held prop, is not there to float)
        const lost = parts.filter((p) => !rootSet.has(r.find(p.i)) && !isFree(p.name) && !hiddenIn(W.get(p.bone.name)));
        if (!lost.length) { r.done(); continue; }
        // group by component
        const comps = new Map();
        for (const p of lost) { const k = r.find(p.i); if (!comps.has(k)) comps.set(k, []); comps.get(k).push(p); }
        for (const comp of comps.values()) {
          const sig = comp.map((p) => p.name).sort().join('|');
          const o = orphans.get(sig) || { parts: comp.map((p) => p.name), poses: [], nearest: null };
          o.poses.push(where);
          if (!o.nearest) o.nearest = nearest(comp, parts.filter((p) => rootSet.has(r.find(p.i))), W, H);
          orphans.set(sig, o);
        }
        r.done();
      }
      out.connectivity = { root: roots.map((p) => p.name), ...(onGround ? { grounded: grounded.map((p) => p.name) } : {}), ...(flesh.length ? { onFlesh: Object.fromEntries(flesh.map((f) => [f.flesh, f.parts.map((i) => parts[i].name)])) } : {}), poses: poses.length, gapMm: A.gap * 1000, orphans: [...orphans.values()].map((o) => ({ parts: o.parts, poses: o.poses.length, first: o.poses[0], nearest: o.nearest })) };
      // one warning: a vehicle can have dozens of loose bolts, and each group is listed in mech.audit.connectivity
      const groups = [...orphans.values()].sort((a, b) => b.parts.length - a.parts.length || a.poses.length - b.poses.length);
      if (groups.length) {
        // a group carried by a hinge (or slide) whose parent bone holds the structure: the joint is not a link here,
        // only touching geometry is, so the knuckle or pin at the axis must be modelled (RF-084)
        const partBy = new Map(parts.map((p) => [p.name, p])), held = new Set(parts.filter((p) => !groups.some((o) => o.parts.includes(p.name))).map((p) => p.bone?.name));
        const jointOf = (o) => { for (const n of o.parts) for (let b = partBy.get(n)?.bone; b?.parent; b = byName.get(b.parent)) { const t = jointType(b); if ((t === 'hinge' || t === 'slide') && held.has(b.parent)) return { bone: b.name, type: t, parent: b.parent }; if (held.has(b.name)) break; } return null; };
        const hinged = [];
        const desc = groups.map((o) => { const j = jointOf(o); if (j) hinged.push(j); return `${o.parts.length === 1 ? `'${o.parts[0]}'` : `[${list(o.parts.map((n) => `'${n}'`), 3)}]`} from ${o.poses[0]}${o.poses.length < poses.length ? ` (${o.poses.length} of ${poses.length} poses)` : ''}${o.nearest ? `, ${o.nearest.mm} mm from '${o.nearest.other}'` : ''}${j ? ` (on ${j.type} '${j.bone}' of '${j.parent}')` : ''}`; });
        const hingeTip = hinged.length ? ` A joint is not a link: only touching geometry counts, so for ${list([...new Set(hinged.map((j) => `'${j.bone}'`))], 4)} model the ${hinged.some((j) => j.type === 'hinge') ? 'knuckle or pin at the hinge axis' : 'rail or guide the slide runs in'}, touching both sides (a cylinder along the joint axis through the parent's lug and the swinging part; allow_overlap it), so the part stays linked through its whole swing.` : '';
        P('warn', 'floating', `${groups.length} part group${groups.length > 1 ? 's are' : ' is'} connected to nothing that leads to ${rootDesc} (no contact within ${A.gap * 1000} mm; ${poses.length} poses tested): ${list(desc, 8)}. Add the linkage that carries each (a bracket, a rail, a pin; the gap says how far off it sits), or list it in mech_audit free if it is meant to float (a plume, a projectile)${onGround ? '' : ", or add 'ground' to mech_audit root if it stands on the ground beside the structure (a crate, a bollard)"}. Every group: mech.audit.connectivity.${hingeTip}`);
      }
    }
  }

  // ---- 3. clips that chain or loop must meet ----
  const tolMm = A.poseMm, tolDeg = A.poseDeg, seams = [];
  const edge = (clip, end) => { const F = frames(clip); return F.worlds[end ? F.worlds.length - 1 : 0]; };
  const failing = (x) => x.mm > tolMm || x.deg > tolDeg;
  // set_joint {period}: a belt that moves one cassette pitch per loop, or a wheel that turns one of its 8 bolts on,
  // looks the same a period later. keyPose: the clip's keyed pose at its start or end (no springs); wrapPeriods takes
  // each periodic joint of e back by whole periods toward s0 (both loops and chains)
  const periodic = bones.filter((b) => (b.joint?.type === 'slide' || b.joint?.type === 'hinge') && b.joint.period > 0);
  const keyPose = (clip, end) => { const S = clipSampler(clip, bones); return S.fn(end ? S.duration : 0); };
  const wrapPeriods = (e, s0) => {
    let wrapped = 0;
    for (const b of periodic) {
      const ve = e.rot?.[b.name], vs = s0.rot?.[b.name] ?? 0;
      if (typeof ve !== 'number') continue;
      const k = Math.round((ve - vs) / b.joint.period);
      if (k) { e.rot = { ...e.rot, [b.name]: ve - k * b.joint.period }; wrapped++; }
    }
    return wrapped;
  };
  for (const c of A.chains || []) {
    const [from, to, root] = Array.isArray(c) ? c : [c.from, c.to, c.root];
    const a = clipBy.get(from), b = clipBy.get(to);
    if (!a || !b) { if ((!a && !skipped(from)) || (!b && !skipped(to))) P('warn', 'audit', `mech_audit chains: no clip '${!a ? from : to}' (clips: ${list((allClips || state.clips.map((x) => x.name)), 12)}).`); continue; }
    // layer: an overlay one-shot (pucker, a wave) that plays on top of another clip: compare only the bones the overlay
    // keys (true = whichever of the two keys fewer; 'from' / 'to' = that one), in their parent's frame; bones: patterns
    let only = null;
    if (!Array.isArray(c) && c.bones) { const m = matcher(c.bones); only = bones.filter((x) => m(x.name)).map((x) => x.name); }
    else if (!Array.isArray(c) && c.layer) {
      // (layer true: the one-shot of the two is the overlay; both or neither one-shots: the one keying fewer bones; a tie: 'to')
      const pose = (l) => l.filter((n) => !bones.find((x) => x.name === n)?.vis); // (add_clip visible bones: a switch, not a pose to meet)
      const kf = pose(keyedBones(a)), kt = pose(keyedBones(b)), oneA = a.loop === false, oneB = b.loop === false;
      only = c.layer === 'from' ? kf : c.layer === 'to' ? kt : oneA !== oneB ? (oneA ? kf : kt) : kf.length < kt.length ? kf : kt;
    }
    const cmp = (Wa, Wb) => (only ? poseDiffLocal(bones, Wa, Wb, only) : poseDiff(bones, Wa, Wb, root || null));
    // springs:false = compare the keyed poses without spring motion (an engine that crossfades clips hides the
    // spring's jump); otherwise the baked frames, springs and all
    const noSprings = !Array.isArray(c) && c.springs === false;
    let Wa = edge(a, true), Wb = edge(b, false), d = noSprings ? null : cmp(Wa, Wb), Pe = null, Ps = null, extra = {}, springOnly = false;
    if (noSprings || failing(d)) {
      Pe = keyPose(a, true); Ps = keyPose(b, false);
      const Ka = worldPose(bones, Pe), Kb = worldPose(bones, Ps), raw = cmp(Ka, Kb);
      const wrapped = periodic.length && failing(raw) ? wrapPeriods(Pe, Ps) : 0;
      const Wk = wrapped ? worldPose(bones, Pe) : Ka, dk = wrapped ? cmp(Wk, Kb) : raw;
      if (noSprings || wrapped) { Wa = Wk; Wb = Kb; d = dk; extra = { ...(wrapped ? { period: wrapped } : {}), ...(noSprings ? { springs: false } : {}) }; }
      // the keys meet but the baked frames do not: every clip simulates its springs on its own, so the pop is the
      // spring bones' state, not a key
      else if (!failing(dk) && (frames(a).springs || frames(b).springs)) { springOnly = true; extra = { springs: true }; }
    }
    seams.push({ from, to, ...d, ...extra, ...(only ? { layer: only.length } : {}) });
    if (failing(d)) {
      const own = ownDiff(bones, Wa, Wb, { tolMm, tolDeg, names: only, rootMode: only ? null : root || null });
      if (springOnly) P('warn', 'clip-seam', `Clip '${from}' ends ${d.mm} mm / ${d.deg} deg away from where '${to}' starts, and only spring bones differ ${seamWorst(d, null)}: the keys meet, but every clip simulates its springs on its own (a one-shot starts them at rest, a loop at its steady swing), so the springs jump when one plays after the other. End '${from}' on a held pose (key its last ~0.5-1 s still) so its springs settle, give '${from}' or '${to}' add_clip springs:'moved' (springs only where that clip moves them) or springs:false, or give the chain springs:false if your engine crossfades clips (the keyed poses are then compared without springs).`);
      else P('warn', 'clip-seam', `Clip '${from}' ends ${d.mm} mm / ${d.deg} deg away from where '${to}' starts ${seamWorst(d, own, keyPose(a, true), Ps || keyPose(b, false), [`the end of '${from}'`, `the start of '${to}'`])}${extra.period ? ` (after taking ${extra.period} periodic joint${extra.period > 1 ? 's' : ''} back by whole set_joint periods)` : ''}; tolerance ${tolMm} mm / ${tolDeg} deg, so the model pops when one plays after the other. Key the end of '${from}' to the start of '${to}'${own ? ` (start with '${own.bone}')` : ''}${root || only ? '' : ', or give the chain root:"xz" if the root travels on purpose'}.`);
    }
  }
  if (A.loops !== false) {
    const travel = matcher(A.travel);
    for (const clip of state.clips) {
      if (clip.loop === false) continue;
      const rm = clip.gait?.travel || travel(clip.name) ? 'xz' : null;
      let Wa = edge(clip, true), Wb = edge(clip, false), d = poseDiff(bones, Wa, Wb, rm), e = null, s0 = null;
      // compare the end with each periodic joint taken back by whole periods (the solve without springs, on both sides)
      if (failing(d) && periodic.length) {
        e = keyPose(clip, true); s0 = keyPose(clip, false);
        const wrapped = wrapPeriods(e, s0);
        if (wrapped) { Wa = worldPose(bones, e); Wb = worldPose(bones, s0); d = { ...poseDiff(bones, Wa, Wb, rm), period: wrapped }; }
      }
      seams.push({ loop: clip.name, ...d });
      if (failing(d)) {
        const own = ownDiff(bones, Wa, Wb, { tolMm, tolDeg, rootMode: rm });
        P('warn', 'clip-seam', `Looping clip '${clip.name}' does not close: its last frame is ${d.mm} mm / ${d.deg} deg from its first ${seamWorst(d, own, keyPose(clip, true), s0 || keyPose(clip, false), ['the end', 'the start'])}${d.period ? ` (after taking ${d.period} periodic joint${d.period > 1 ? 's' : ''} back by whole set_joint periods)` : ''}, so it jumps every time it wraps. End it on its first pose${own ? ` (start with '${own.bone}')` : ''}, or make it loop:false if it plays once.`);
      }
    }
  }
  if (seams.length) out.seams = seams;

  // ---- 4. planted contacts: wheels on the ground, feet that must not skid ----
  const contacts = [];
  // clip: one name, a list of names, or none (every clip of the model); each clip is a planted point of its own
  const plants = (A.contacts || []).flatMap((c) => {
    const names = c.clip == null ? [...clipBy.keys()] : Array.isArray(c.clip) ? c.clip : [c.clip];
    return names.map((clip) => ({ ...c, clip, name: c.name && names.length > 1 ? `${c.name} in ${clip}` : c.name }));
  });
  for (const c of plants) {
    const b = byName.get(c.bone), clip = clipBy.get(c.clip);
    if (!b || !clip) { if (b && skipped(c.clip)) continue; P('warn', 'audit', `mech_audit contact: no ${!b ? `bone '${c.bone}'` : `clip '${c.clip}'`}.`); continue; }
    if (c.wheel) { const r = wheelContact(c, b, clip, frames(clip), byName, A, P); if (r) contacts.push(r); continue; }
    const local = sub(resolvePoint(byName, c.at ?? `${c.bone}.head`), b.head);
    const F = frames(clip), D = F.times[F.times.length - 1], lo = c.from ?? 0, hi = c.to ?? D;
    const g = c.ground ?? A.ground?.y ?? 0, slideTol = c.slide ?? 0.01, hTol = c.height ?? 0.01;
    // rootSpeed: the clip walks in place and the game moves the root at this velocity (m/s; a number = along +z), so
    // the ground slides back under the model: a planted point must move back with it
    const v = c.rootSpeed == null ? null : typeof c.rootSpeed === 'number' ? [0, 0, c.rootSpeed] : c.rootSpeed;
    let p0 = null, t0 = null, hp0 = null, q0 = null, slide = { v: 0, t: lo }, height = { v: 0, t: lo }, drag = { v: 0, t: lo }, yLo = Infinity, yHi = -Infinity;
    for (let i = 0; i < F.times.length; i++) {
      const t = F.times[i];
      if (t < lo - 1e-6 || t > hi + 1e-6) continue;
      const w = F.worlds[i].get(b.name);
      hp0 ||= w.p; q0 ||= w.q;
      let p = add(w.p, quatRotate(w.q, local));
      yLo = Math.min(yLo, p[1]); yHi = Math.max(yHi, p[1]);
      if (t0 == null) t0 = t;
      if (v) p = add(p, [v[0] * (t - t0), v[1] * (t - t0), v[2] * (t - t0)]);
      p0 ||= p;
      const s = Math.hypot(p[0] - p0[0], p[2] - p0[2]), h = Math.abs(p[1] - g);
      if (s > slide.v) slide = { v: s, t };
      if (h > height.v) height = { v: h, t };
      // a height-only contact may travel along the ground only as far as its bone rolls it: a wheel's centre moves its
      // radius per radian of spin, while a foot that rides a slide moves with no spin at all (a drag)
      const turn = 2 * Math.acos(Math.min(1, Math.abs(w.q.reduce((a, x, k) => a + x * q0[k], 0))));
      const drift = Math.hypot(w.p[0] - hp0[0], w.p[2] - hp0[2]) - Math.hypot(...local) * turn;
      if (drift > drag.v) drag = { v: drift, t };
    }
    const name = c.name || `${c.bone} in ${c.clip}`;
    // glide: a foot on a slide that drags on purpose. The slide and drag are measured and said (info), not warned
    const glide = c.glide === true;
    const res = { name, ...(v ? { rootSpeed: v } : {}), ...(glide ? { glide: true } : {}), slideMm: r4(slide.v * 1000), slideT: r4(slide.t), heightMm: r4(height.v * 1000), heightT: r4(height.t), ...(c.slide === false || glide ? { dragMm: r4(drag.v * 1000) } : {}) };
    contacts.push(res);
    const bad = [];
    if (!glide && slideTol !== false && slide.v > slideTol) bad.push(`slides ${res.slideMm} mm (worst t=${res.slideT}s, allowed ${slideTol * 1000})`);
    // a declared tolerance can hide a drag: a planted point that skids more than 5 cm is reported even when its allowance covers the skid
    else if (!glide && slideTol !== false && slideTol > 0.05 && slide.v > 0.05) bad.push(`slides ${res.slideMm} mm, which its declared slide tolerance of ${slideTol * 1000} mm hides: a drag declared away (worst t=${res.slideT}s; if it slides on purpose say glide:true)`);
    // off the ground by about the same amount all the time: the point itself is not at ground level (it was off at
    // bind), so moving the root or an IK leg is the wrong advice: put the point where the foot meets the ground
    const offset = (yLo + yHi) / 2 - g, steady = hTol !== false && height.v > hTol && yHi - yLo <= hTol && Math.abs(offset) > hTol;
    let atFix = null;
    if (steady) {
      const atBind = resolvePoint(byName, c.at ?? `${c.bone}.head`), ql = Math.hypot(...q0) || 1;
      atFix = add(atBind, quatRotate(quatInv(q0.map((x) => x / ql)), [0, -offset, 0])).map(r4);
      const bindMm = r4((atBind[1] - g) * 1000);
      bad.push(`is ${r4(Math.abs(offset) * 1000)} mm ${offset > 0 ? 'above' : 'below'} the ground the whole time and hardly moves (${r4((yHi - yLo) * 1000)} mm of travel; ${bindMm} mm at bind, allowed ${hTol * 1000}): the point is not at ground level, the clip is not lifting it. Give the contact's at at ground level: at [${atFix.join(', ')}] (or lower the part to the ground, or set mech_audit ground y)`);
    } else if (hTol !== false && height.v > hTol) bad.push(`is ${res.heightMm} mm off the ground (worst t=${res.heightT}s, allowed ${hTol * 1000})`);
    if (!glide && c.slide === false && drag.v > 0.01) bad.push(`drags ${r4(drag.v * 1000)} mm along the ground (worst t=${r4(drag.t)}s) with nothing rolling it: a height-only contact may travel only as far as its bone turns it (a foot that slides on purpose: glide:true)`);
    if (bad.length) P('warn', 'contact', `Planted point '${name}' (${r4(lo)}..${r4(hi)} s) ${bad.join(' and ')}.${steady && bad.length === 1 ? '' : ' A planted wheel or foot must stay put: move the root with it (pitch about the contact, not the centre of gravity), or solve the leg to it (add_ik with a target there).'}`);
    if (glide && (slide.v > 0.001 || drag.v > 0.001)) P('info', 'contact-glide', `Planted point '${name}' (${r4(lo)}..${r4(hi)} s) glides ${res.slideMm} mm along the ground (worst t=${res.slideT}s), ${res.dragMm} mm of it with nothing rolling it: declared glide:true, so it is measured, not warned.`);
  }
  if (contacts.length) out.contacts = contacts;

  // ---- 5. nothing under the ground ----
  if (A.ground && A.ground.off !== true && ctx.parts.length) {
    const gy = A.ground.y ?? 0, tol = A.ground.tol ?? 0.01, skip = matcher(A.ground.skip);
    const hulls = ctx.parts.filter((p) => !skip(p.name)).map((p) => {
      const h = p.m.hull(), mesh = h.getMesh(); h.delete();
      return { p, v: mesh.vertProperties, np: mesh.numProp };
    });
    const lowest = (W) => {
      let best = { y: Infinity, part: null };
      for (const { p, v, np } of hulls) {
        const w = W.get(p.bone.name), hd = p.bone.head, s = w.s || [1, 1, 1]; // (a clip's scale key shrinks a hidden prop)
        for (let i = 0; i < v.length; i += np) {
          const y = w.p[1] + quatRotate(w.q, [(v[i] - hd[0]) * s[0], (v[i + 1] - hd[1]) * s[1], (v[i + 2] - hd[2]) * s[2]])[1];
          if (y < best.y) best = { y, part: p.name };
        }
      }
      return best;
    };
    const under = [], notTested = [];
    const note = (where, clip, t, W) => { const l = lowest(W); if (l.y < gy - tol) under.push({ where, clip, t, part: l.part, mm: r4((gy - l.y) * 1000) }); };
    note('bind', null, null, W0);
    // per clip: mech_audit ground.clips {swim: false, dig: {tol: 0.05}}, else the contract's ground.clips (one place to
    // say that a swim clip's legs hang under the water line); {min} (an airborne clip) is the contract's own test
    const rules = { ...(state.contract?.ground?.clips || {}), ...(A.ground.clips || {}) };
    for (const clip of state.clips) {
      const rule = rules[clip.name];
      if (rule === false) { notTested.push(clip.name); continue; }
      const ctol = typeof rule === 'object' && rule?.tol != null ? Math.max(tol, rule.tol) : tol;
      const F = frames(clip);
      let worst = null;
      for (let i = 0; i < F.times.length; i++) {
        const l = lowest(F.worlds[i]);
        if (l.y < gy - ctol && (!worst || l.y < worst.y)) worst = { ...l, t: F.times[i] };
      }
      if (worst) under.push({ where: `clip '${clip.name}'`, clip: clip.name, t: r4(worst.t), part: worst.part, mm: r4((gy - worst.y) * 1000) });
    }
    if (notTested.length) out.groundSkipped = notTested;
    if (under.length) {
      out.ground = under;
      P('warn', 'below-ground', `Parts go under the ground (y = ${gy}, tolerance ${tol * 1000} mm): ${list(under.map((u) => `${u.where}${u.t != null ? ` t=${u.t}s` : ''} '${u.part}' ${u.mm} mm`), 4)}. Raise the root or the part there, skip parts that are meant to dig in (mech_audit ground.skip), or skip a clip that goes under on purpose (mech_audit ground.clips {"${under.find((u) => u.clip)?.clip || 'swim'}": false}; the contract's ground.clips counts too).`);
    }
  }
  // ---- 6. rigid parts against skinned flesh (blades over fingers, a plate over knuckles) ----
  if (A.skinClash?.length) out.skinClash = skinClashes(state, built, ctx, A, frames, W0, H, P, fast);
  out.ms = Date.now() - t0;
  return out;
}

// A rolling wheel rim (mech_audit contacts {wheel: true, radius, axis?}): in every frame of the window the lowest point
// of the rim (centre `at`, radius, axle `axis`) stays on the ground, and the rim point touching the ground does not move
// along it. A rolling wheel's centre travels radius x its spin; a skid, or a spin that does not match the travel,
// slides the contact patch (slip), summed over the window and reported per frame at its worst.
function wheelContact(c, b, clip, F, byName, A, P) {
  const name = c.name || `${c.bone} in ${c.clip}`;
  if (c.axis == null && jointType(b) !== 'hinge') { P('warn', 'audit', `mech_audit contact '${name}': a wheel needs axis (the axle direction at bind: 'x', 'z' or [x,y,z]); '${b.name}' has no hinge joint to take it from.`); return null; }
  const ax = norm(c.axis != null ? axisOf(b, c.axis) : axisOf(b)), local = sub(resolvePoint(byName, c.at ?? `${c.bone}.head`), b.head);
  const D = F.times[F.times.length - 1], lo = c.from ?? 0, hi = c.to ?? D, g = c.ground ?? A.ground?.y ?? 0, r = c.radius;
  const slipTol = c.glide ? false : c.slide ?? 0.01, hTol = c.height ?? 0.01;
  const v = c.rootSpeed == null ? null : typeof c.rootSpeed === 'number' ? [0, 0, c.rootSpeed] : c.rootSpeed;
  let prev = null, t0 = null, height = { v: 0, t: lo }, slip = 0, worst = { v: 0, t: lo }, frames = 0;
  for (let i = 0; i < F.times.length; i++) {
    const t = F.times[i];
    if (t < lo - 1e-6 || t > hi + 1e-6) continue;
    if (t0 == null) t0 = t;
    const w = F.worlds[i].get(b.name);
    let C = add(w.p, quatRotate(w.q, local));
    if (v) C = add(C, scale(v, t - t0));
    const aw = norm(quatRotate(w.q, ax)), perp = [aw[0] * aw[1], aw[1] * aw[1] - 1, aw[2] * aw[1]], pl = Math.hypot(...perp);
    if (pl < 0.05) { prev = null; continue; } // the axle stands upright here: no rim point is lowest
    const dn = scale(perp, 1 / pl), h = Math.abs(C[1] + dn[1] * r - g);
    frames++;
    if (h > height.v) height = { v: h, t };
    if (prev) {
      // the contact point's motion over the frame: the centre's travel plus the spin carrying the rim point round
      const am = norm(add(aw, prev.aw)), dth = twistAngle(quatMul(w.q, quatInv(prev.q)), am) * DEG, rc = scale(norm(add(dn, prev.dn)), r);
      const sv = add(sub(C, prev.C), cross(scale(am, dth), rc)), s = Math.hypot(sv[0], sv[2]);
      slip += s;
      if (s > worst.v) worst = { v: s, t };
    }
    prev = { C, q: w.q, aw, dn };
  }
  const res = { name, wheel: true, radius: r, ...(v ? { rootSpeed: v } : {}), heightMm: r4(height.v * 1000), heightT: r4(height.t), slipMm: r4(slip * 1000), slipFrameMm: r4(worst.v * 1000), slipT: r4(worst.t) };
  if (!frames) { P('warn', 'audit', `mech_audit contact '${name}': the wheel's axle stands upright in every frame of ${r4(lo)}..${r4(hi)} s, so no rim point is lowest: check axis.`); return res; }
  const bad = [];
  if (hTol !== false && height.v > hTol) bad.push(`its lowest rim point is ${res.heightMm} mm off the ground (worst t=${res.heightT}s, allowed ${hTol * 1000})`);
  if (slipTol !== false && slip > slipTol) bad.push(`its contact patch slips ${res.slipMm} mm along the ground over the window (worst ${res.slipFrameMm} mm in one frame at t=${res.slipT}s, allowed ${slipTol * 1000}): the spin does not match the travel`);
  if (bad.length) P('warn', 'contact', `Wheel '${name}' (radius ${r} m, ${r4(lo)}..${r4(hi)} s) ${bad.join(' and ')}. A rolling wheel turns travel / radius radians (${r4(1 / r / DEG)} deg per metre here): key its spin to the travel, check radius is the rim's, or raise / lower the axle.`);
  return res;
}

// ---- rigid parts vs skinned flesh (mech_audit skinClash [{rigid, skin, min}]) ----
// The rigid part's closed surface in its own bind frame; each posed skin vertex near it is carried into that frame and
// tested: inside (a ray along +x crosses it an odd number of times) = it cuts into the skin, depth = distance to the
// surface; with min, a vertex outside but nearer than min counts too.
function surfaceOf(P, I, np = 3) {
  const n = I.length / 3, T = new Float64Array(n * 9), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const x = P[I[t * 3 + k] * np + c]; T[t * 9 + k * 3 + c] = x; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; }
  const cell = Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 24), flat = new Map(), solid = new Map();
  const put = (m, k, t) => { const l = m.get(k); if (l) l.push(t); else m.set(k, [t]); };
  for (let t = 0; t < n; t++) {
    const a = [0, 1, 2].map((c) => Math.floor(Math.min(T[t * 9 + c], T[t * 9 + 3 + c], T[t * 9 + 6 + c]) / cell)), b = [0, 1, 2].map((c) => Math.floor(Math.max(T[t * 9 + c], T[t * 9 + 3 + c], T[t * 9 + 6 + c]) / cell));
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) { put(flat, `${y},${z}`, t); for (let x = a[0]; x <= b[0]; x++) put(solid, `${x},${y},${z}`, t); }
  }
  return { T, n, cell, flat, solid, lo, hi };
}
function insideOf(S, p) {
  const y = p[1] + 1.37e-7, z = p[2] + 2.91e-7, T = S.T;
  let hits = 0;
  for (const t of S.flat.get(`${Math.floor(y / S.cell)},${Math.floor(z / S.cell)}`) || []) {
    const o = t * 9, ay = T[o + 1] - y, az = T[o + 2] - z, by = T[o + 4] - y, bz = T[o + 5] - z, cy = T[o + 7] - y, cz = T[o + 8] - z;
    const u = by * cz - bz * cy, v = cy * az - cz * ay, w = ay * bz - az * by;
    if (!((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0))) continue;
    if ((u * T[o] + v * T[o + 3] + w * T[o + 6]) / (u + v + w) > p[0]) hits++;
  }
  return hits % 2 === 1;
}
// squared distance from p to triangle t (closest point on a triangle, Ericson)
function triD2(T, t, p) {
  const o = t * 9, a = [T[o], T[o + 1], T[o + 2]], ab = [T[o + 3] - a[0], T[o + 4] - a[1], T[o + 5] - a[2]], ac = [T[o + 6] - a[0], T[o + 7] - a[1], T[o + 8] - a[2]];
  const d2 = (q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2, ap = sub(p, a);
  const d1 = dot(ab, ap), e2 = dot(ac, ap);
  if (d1 <= 0 && e2 <= 0) return d2(a);
  const bp = sub(ap, ab), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return d2(add(a, ab));
  const vc = d1 * d4 - d3 * e2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return d2(add(a, scale(ab, d1 / (d1 - d3))));
  const cp = sub(ap, ac), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return d2(add(a, ac));
  const vb = d5 * e2 - d1 * d6;
  if (vb <= 0 && e2 >= 0 && d6 <= 0) return d2(add(a, scale(ac, e2 / (e2 - d6))));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const b = add(a, ab), c = add(a, ac), w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return d2(add(b, scale(sub(c, b), w))); }
  const k = 1 / (va + vb + vc);
  return d2(add(a, add(scale(ab, vb * k), scale(ac, vc * k))));
}
// distance from p to the surface: searched in the cells within rmax (Infinity past it); rmax null = every triangle
function surfDist(S, p, rmax = null) {
  let m = Infinity;
  if (rmax == null) { for (let t = 0; t < S.n; t++) m = Math.min(m, triD2(S.T, t, p)); return Math.sqrt(m); }
  const a = p.map((x) => Math.floor((x - rmax) / S.cell)), b = p.map((x) => Math.floor((x + rmax) / S.cell)), seen = new Set();
  for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (const t of S.solid.get(`${x},${y},${z}`) || []) { if (seen.has(t)) continue; seen.add(t); m = Math.min(m, triD2(S.T, t, p)); }
  return Math.sqrt(m) <= rmax ? Math.sqrt(m) : Infinity;
}
function skinClashes(state, built, ctx, A, framesOf, W0, H, P, fast) {
  const bones = built.bones, flesh = built.parts.filter((p) => !p.rigid && p.weights && p.joints && !p.decal), out = [];
  for (const rule of A.skinClash) {
    const mr = matcher(rule.rigid), ms = matcher(rule.skin), min = rule.min ?? 0;
    const rigid = ctx.parts.filter((p) => mr(p.name) || !!p.also?.some(mr)), skin = flesh.filter((p) => ms(p.name));
    if (!rigid.length || !skin.length) { P('warn', 'audit', `mech_audit skinClash: ${!rigid.length ? `rigid ${JSON.stringify(rule.rigid)} matches no rigid part (${list(ctx.parts.map((p) => p.name), 8)})` : `skin ${JSON.stringify(rule.skin)} matches no skinned flesh part (${list(flesh.map((p) => p.name), 8) || 'none'})`}.`); continue; }
    const surf = rigid.map((R) => { const mesh = R.m.getMesh(); return surfaceOf(mesh.vertProperties, mesh.triVerts, mesh.numProp); });
    // the worst of one pose: deepest skin vertex inside a rigid part, or (min) the nearest one outside
    const measure = (W) => {
      let w = { v: -Infinity, rigid: null, skin: null, n: 0 };
      const posed = skin.map((S) => skinPart(S, bones, W));
      rigid.forEach((R, ri) => {
        const wr = W.get(R.bone.name);
        if (hiddenIn(wr)) return;
        const box = H.posedBox(R, wr), pad = min + 1e-4, iq = quatInv(wr.q), S = surf[ri], s = wr.s || [1, 1, 1];
        skin.forEach((Sk, si) => {
          const V = posed[si];
          let n = 0, deepest = -Infinity;
          for (let i = 0; i < V.length; i += 3) {
            if (V[i] < box.lo[0] - pad || V[i] > box.hi[0] + pad || V[i + 1] < box.lo[1] - pad || V[i + 1] > box.hi[1] + pad || V[i + 2] < box.lo[2] - pad || V[i + 2] > box.hi[2] + pad) continue;
            const d = quatRotate(iq, [V[i] - wr.p[0], V[i + 1] - wr.p[1], V[i + 2] - wr.p[2]]), X = [R.bone.head[0] + d[0] / Math.max(s[0], 1e-4), R.bone.head[1] + d[1] / Math.max(s[1], 1e-4), R.bone.head[2] + d[2] / Math.max(s[2], 1e-4)];
            let v;
            if (X[0] >= S.lo[0] && X[0] <= S.hi[0] && X[1] >= S.lo[1] && X[1] <= S.hi[1] && X[2] >= S.lo[2] && X[2] <= S.hi[2] && insideOf(S, X)) v = n < 64 ? min + surfDist(S, X) : min; // (depth of the first 64 only: a buried hand costs no more)
            else if (min > 0) { const g = surfDist(S, X, min); if (g === Infinity) continue; v = min - g; }
            else continue;
            if (v > 5e-4) { n++; if (v > deepest) deepest = v; }
          }
          if (n && deepest > w.v) w = { v: deepest, rigid: R.name, skin: Sk.name, n };
        });
      });
      return w;
    };
    const bind = measure(W0);
    let worst = { ...bind, where: 'bind', clip: null, t: null };
    for (const clip of state.clips) {
      const F = framesOf(clip), N = F.times.length, idx = fast ? [0, N - 1] : Array.from({ length: Math.min(N, 120) }, (_, k) => Math.round((k * (N - 1)) / Math.max(1, Math.min(N, 120) - 1)));
      for (const i of new Set(idx)) { const m = measure(F.worlds[i]); if (m.v > worst.v) worst = { ...m, where: `clip '${clip.name}' t=${r4(F.times[i])}s`, clip: clip.name, t: r4(F.times[i]) }; }
    }
    // depthMm: how deep the skin goes into the part (< 0: how near it comes, when that is under min); null = clear
    const mm = (m) => (m.v > 0 ? r4((m.v - min) * 1000) : null);
    const row = { rigid: rule.rigid, skin: rule.skin, ...(min ? { minMm: min * 1000 } : {}), depthMm: mm(worst), ...(worst.v > 0 ? { parts: [worst.rigid, worst.skin], where: worst.where, verts: worst.n } : {}), bindDepthMm: mm(bind) };
    out.push(row);
    if (worst.v > 5e-4) {
      const depth = worst.v - min, how = depth > 0 ? `cuts ${r4(depth * 1000)} mm into skin '${worst.skin}'` : `comes within ${r4((min - worst.v) * 1000)} mm of skin '${worst.skin}' (min ${min * 1000} mm)`;
      P('warn', 'skin-clash', `Rigid '${worst.rigid}' ${how} at ${worst.where} (${worst.n} skin vertices${min ? ` inside or nearer than ${min * 1000} mm` : ' inside'}; at bind ${row.bindDepthMm == null ? 'clear' : row.bindDepthMm > 0 ? `${row.bindDepthMm} mm in` : `${-row.bindDepthMm} mm away`}). Move or trim the part, turn the joint less there, or weight that skin to the part's bone so it rides with it (weight_edit). Render it (clip, t) to see it.`);
    }
  }
  return out;
}

// Union-find over parts that touch (within gap) in pose W. Pairs are tested only while they are in different groups,
// and each pair remembers its relative placement, so a pose where little moved costs little.
function connect(parts, W, gap, H, memo, joined = []) {
  const up = parts.map((_, i) => i);
  const find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (const g of joined) for (const i of g.slice(1)) { const a = find(g[0]), b = find(i); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); }
  const posed = new Map();
  const get = (p) => { let m = posed.get(p.i); if (!m) { m = H.posedPart(p, W.get(p.bone.name)); posed.set(p.i, m); } return m; };
  const items = parts.filter((p) => !hiddenIn(W.get(p.bone.name))).map((p) => { const b = H.posedBox(p, W.get(p.bone.name)); return { p, lo: b.lo.map((x) => x - gap), hi: b.hi.map((x) => x + gap) }; }).sort((x, y) => x.lo[0] - y.lo[0]);
  let active = [];
  for (const it of items) {
    active = active.filter((a) => a.hi[0] >= it.lo[0]);
    for (const a of active) {
      if (a.lo[1] > it.hi[1] || it.lo[1] > a.hi[1] || a.lo[2] > it.hi[2] || it.lo[2] > a.hi[2]) continue;
      const ra = find(a.p.i), rb = find(it.p.i);
      if (ra === rb) continue;
      const [P, Q] = a.p.i < it.p.i ? [a.p, it.p] : [it.p, a.p];
      const key = P.i * parts.length + Q.i, rel = relKey(W, P, Q), m = memo.get(key);
      let d;
      if (m && m.rel === rel) d = m.d;
      else { d = get(P).minGap(get(Q), gap); memo.set(key, { rel, d }); }
      if (d < gap) up[Math.max(ra, rb)] = Math.min(ra, rb);
    }
    active.push(it);
  }
  return { find, done: () => { for (const m of posed.values()) m.delete(); } };
}
// relative placement of Q's bone in P's bone frame, rounded (0.01 mm, ~1e-6 rad) as a memo key
function relKey(W, P, Q) {
  const a = W.get(P.bone.name), b = W.get(Q.bone.name);
  if (P.bone === Q.bone && !a.s) return 'same';
  const iq = quatInv(a.q), sk = a.s || b.s ? `|${a.s || ''}|${b.s || ''}` : '';
  const q = quatMul(iq, b.q), p = quatRotate(iq, sub(b.p, a.p));
  // the quaternion's sign is arbitrary: make w >= 0 so the same placement gives the same key
  const s = q[3] < 0 ? -1 : 1;
  return [...q.map((x) => Math.round(s * x * 1e6)), ...p.map((x) => Math.round(x * 1e5))].join(',') + sk;
}
// The closest gap between an orphaned group and the structure (to say where the link is missing).
function nearest(comp, structure, W, H) {
  const box = (p) => H.posedBox(p, W.get(p.bone.name));
  const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.lo[k] - b.hi[k], b.lo[k] - a.hi[k])));
  const cands = [];
  for (const p of comp) { const bp = box(p); for (const q of structure) cands.push({ p, q, g: boxGap(bp, box(q)) }); }
  cands.sort((x, y) => x.g - y.g);
  let best = null;
  for (const c of cands.slice(0, 24)) {
    const a = H.posedPart(c.p, W.get(c.p.bone.name)), b = H.posedPart(c.q, W.get(c.q.bone.name));
    const d = a.minGap(b, 2);
    a.delete(); b.delete();
    if (!best || d < best.d) best = { d, part: c.p.name, other: c.q.name };
  }
  return best && { part: best.part, other: best.other, mm: r4(best.d * 1000) };
}
