// gesture family: organic - living, squishy, plant and creature motion: breathing, heartbeats, jelly wobble, blob
// hops, gulps, tails, tentacles, plants in the wind, blooming, spore puffs, worms, snakes, blinks, sprouting.
// (Kind format and ctx helpers: core/gestures/index.js; beats: core/beats.js.)
//
// Conventions here:
// - Squash and stretch is SCALE on a leaf bone, kept near volume-preserving (sy down -> sx, sz up by 1/sqrt(sy)).
//   A leaf bone scales about its HEAD, so a blob whose bone starts at the floor squashes onto the floor.
// - Rotations are degrees about world-aligned axes at the joint (beats.js), so a chain wave is written as one world
//   axis per chain (the bend axis: perpendicular to the chain and to up, or to the side for a lying chain).
// - Looping kinds use whole cycles of their own period fitted to the clip (cyc), and periodic wiggles (fade 0,
//   hz a whole number of cycles per clip), so every loop closes exactly.
import { add, sub, scale, norm, len, cross, dot, closestName } from '../math.js';

const G = 9.81;
// time to the top of a hop of h metres under cartoon gravity (0.55 g); floored so a tiny hop still has room for its beats
const hopUp = (h) => Math.max(0.14, Math.sqrt((2 * Math.max(h, 0)) / (G * 0.55)));
const UP = [0, 1, 0];
const real = (ctx, n) => { const b = ctx.bone(n); return !!b && !b.fx && !b.control; };
const kids = (ctx, n) => ctx.children(n).filter((c) => real(ctx, c));
const isLeaf = (ctx, n) => ctx.children(n).length === 0;
const realBones = (ctx) => ctx.bones().filter((n) => real(ctx, n));
const rigList = (ctx) => { const ns = realBones(ctx); return `${ns.slice(0, 24).join(', ')}${ns.length > 24 ? '...' : ''}`; };
const rootOf = (ctx, n) => { let b = ctx.bone(n); while (b?.parent && ctx.has(b.parent)) b = ctx.bone(b.parent); return b.name; };
const ancestors = (ctx, n) => { const out = []; for (let b = ctx.bone(n); b?.parent; b = ctx.bone(b.parent)) out.push(b.parent); return out; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// volume-preserving squash: sy -> [sx, sy, sx]
const vol = (sy) => { const s = Math.max(0.05, sy); const k = 1 / Math.sqrt(s); return [k, s, k]; };
// a hz that fits a whole number of cycles in the span (periodic wiggles close the loop)
const loopHz = (ctx, hz, span = ctx.D) => Math.max(1, Math.round(hz * span)) / span;

// a named bone param: the bone itself, or a clear error with a hint (alt: what happens if the param is left out)
function boneP(ctx, param, n, alt = null) {
  if (n == null) return null;
  if (ctx.has(n)) return n;
  const all = ctx.bones(), low = n.toLowerCase();
  const near = all.find((b) => b.toLowerCase() === low) || closestName(n, all) || all.find((b) => b.toLowerCase().includes(low) || low.includes(b.toLowerCase()));
  throw new Error(`gesture ${ctx.kind}.${param}: no bone '${n}'${near ? `; did you mean '${near}'?` : ''}. This rig has ${rigList(ctx)}.${alt ? ` Or leave ${param} out: ${alt}.` : ''}`);
}
const isUp = (ctx, b) => Math.abs(ctx.dir(b)[1]) > 0.6;
// limb bones hanging off a chain (arms, legs, wings): a body chain that carries them is not a worm / snake
const LIMB = /arm|leg|shoulder|clavicle|hand|foot|paw|wing|thigh|shin/i;
const limbKids = (ctx, ch) => { const s = new Set(ch); return ch.flatMap((b) => kids(ctx, b).filter((k) => !s.has(k) && LIMB.test(k))); };
// a lying body chain (worm, snake): refuse an upright spine, which gives nonsense
function needLying(ctx, ch, what) {
  const up = ch.filter((b) => isUp(ctx, b)).length;
  if (up * 2 > ch.length) throw new Error(`gesture ${ctx.kind}: needs a lying body chain (${what}); the chain ${ch.slice(0, 5).join(' > ')} is upright (a standing spine). Use a serpent / worm rig, or name a lying chain with the chain param.`);
}

// ---- rough flesh geometry (for placing effect parts outside / inside the body)
const solidShapes = (ctx) => (ctx.state.shapes || []).filter((s) => s.mode !== 'subtract' && s.mode !== 'paint');
function shapeCenter(ctx, s) {
  try {
    if (s.center != null) return ctx.point(s.center);
    if (s.from != null && s.to != null) return scale(add(ctx.point(s.from), ctx.point(s.to)), 0.5);
  } catch { /* an unresolvable ref */ }
  return null;
}
function shapeHas(ctx, s, q) {
  try {
    if (s.kind === 'sphere') return len(sub(q, ctx.point(s.center))) <= s.radius;
    if (s.kind === 'ellipsoid') {
      const d = sub(q, ctx.point(s.center)), r = s.radii;
      if (s.rotation && s.rotation.some((v) => Math.abs(v) > 1e-6)) { const m = (r[0] + r[1] + r[2]) / 3; return len(d) <= m; }
      return (d[0] / r[0]) ** 2 + (d[1] / r[1]) ** 2 + (d[2] / r[2]) ** 2 <= 1;
    }
    if (['capsule', 'cylinder', 'cone', 'loft'].includes(s.kind) && s.from != null && s.to != null) {
      const a = ctx.point(s.from), b = ctx.point(s.to), ab = sub(b, a), L2 = dot(ab, ab);
      if (L2 < 1e-12) return false;
      let u = dot(sub(q, a), ab) / L2;
      if (s.kind !== 'capsule' && (u < 0 || u > 1)) return false;
      u = clamp(u, 0, 1);
      const r0 = Array.isArray(s.radius) ? s.radius[0] : s.radius ?? 0.02, r1 = Array.isArray(s.radius) ? s.radius[1] : s.tipRadius ?? r0;
      return len(sub(q, add(a, scale(ab, u)))) <= r0 + (r1 - r0) * u;
    }
  } catch { /* an unresolvable ref */ }
  return false;
}
const inFlesh = (ctx, q, S = solidShapes(ctx)) => S.some((s) => shapeHas(ctx, s, q));
// how far from q along d until out of all the flesh (0 when q is already outside)
function exitAlong(ctx, q, d, max = ctx.size) {
  const S = solidShapes(ctx), st = Math.max(0.002, ctx.size / 400);
  for (let x = 0; x <= max; x += st) if (!inFlesh(ctx, add(q, scale(d, x)), S)) return x;
  return max;
}
// a leaf bone at a shape's centre that takes the shape over (so it can swell on its own); reuses one made before
function leafForShape(ctx, bone, name) {
  const mine = (s) => !s.bones && (s.bone === bone || (ctx.bone(s.bone)?.parent === bone && isLeaf(ctx, s.bone) && s.bone.startsWith(name)));
  const sh = solidShapes(ctx).filter(mine).filter((s) => ['ellipsoid', 'sphere', 'capsule'].includes(s.kind))
    .map((s) => ({ s, r: s.kind === 'ellipsoid' ? s.radii[0] * s.radii[1] * s.radii[2] : s.kind === 'sphere' ? s.radius ** 3 : (Array.isArray(s.radius) ? Math.max(...s.radius) : s.radius) ** 2 * len(sub(ctx.point(s.to), ctx.point(s.from))) }))
    .sort((a, b) => b.r - a.r)[0]?.s;
  if (!sh) return null;
  if (sh.bone !== bone) return sh.bone;
  let c = shapeCenter(ctx, sh);
  if (!c) return null;
  // flesh resting on the floor (a snake) swells UP from its underside, not into the ground
  const ry = sh.kind === 'ellipsoid' ? sh.radii[1] : Array.isArray(sh.radius) ? Math.max(...sh.radius) : sh.radius;
  if (c[1] - ry < ctx.floor + 0.012) c = [c[0], c[1] - ry * 0.95, c[2]];
  const nm = ctx.uniq(name), ext = Math.max(0.02, fleshRadius(ctx, bone) * 0.6);
  ctx.op('add_bone', { name: nm, parent: bone, head: c, tail: add(c, scale(ctx.dir(bone), ext)) });
  ctx.op('edit_shape', { id: sh.id, set: { bone: nm } });
  return nm;
}
// an upright rib cage that can swell: a leaf 'ribs' at the centre of the chest's flesh that takes the middle of that
// skin by a soft weight_edit (the shape stays on the chest). Moving the shape onto the leaf (leafForShape) made the
// shoulders' weight on the chest skin a sibling's, which check reports as a weight leak. In every other clip the leaf
// rides the chest rigidly, so the skin moves exactly as before. Reuses a ribs leaf made before.
function uprightRibs(ctx, chest) {
  const old = kids(ctx, chest).find((k) => /^ribs/.test(k) && isLeaf(ctx, k));
  if (old) return old;
  const sh = solidShapes(ctx).filter((s) => s.bone === chest && (s.kind === 'ellipsoid' || s.kind === 'sphere'))
    .sort((a, b) => (b.radii ? b.radii[0] * b.radii[1] * b.radii[2] : b.radius ** 3) - (a.radii ? a.radii[0] * a.radii[1] * a.radii[2] : a.radius ** 3))[0];
  if (!sh) return null;
  const c = ctx.point(sh.center), r = sh.radii ? Math.max(...sh.radii) : sh.radius, nm = ctx.uniq('ribs');
  ctx.op('add_bone', { name: nm, parent: chest, head: c, tail: add(c, scale(ctx.dir(chest), Math.max(0.02, r * 0.4))) });
  ctx.op('weight_edit', { mode: 'add', bone: nm, center: c, radius: r * 1.05, amount: 0.9 });
  return nm;
}
// the mouth of a head: a point just inside the lips and the way out of it {M, fwd, upright}
function mouthOf(ctx, head, jaw) {
  const hd = ctx.dir(head), upright = isUp(ctx, head);
  if (!upright) {
    if (jaw && real(ctx, jaw) && jaw !== head) {
      const fwd = norm(add(ctx.dir(jaw), hd));
      const M = sub(add(ctx.tail(jaw), scale(sub(ctx.tail(head), ctx.tail(jaw)), 0.25)), scale(fwd, ctx.length(jaw) * 0.1));
      return { M, fwd, upright };
    }
    return { M: sub(ctx.tail(head), scale(hd, ctx.length(head) * 0.08)), fwd: hd, upright };
  }
  // an upright head faces where its eyes are (else +Z); the mouth is low on the face, just under the skin
  const A = ctx.point(`${head}@0.28`);
  const eyes = solidShapes(ctx).filter((s) => s.bone === head && /(^|[._:])eye/i.test(s.id || '')).map((s) => shapeCenter(ctx, s)).filter(Boolean);
  let fwd = [0, 0, 1];
  if (eyes.length) { const e = scale(eyes.reduce((s, q) => add(s, q), [0, 0, 0]), 1 / eyes.length), f = [e[0] - A[0], 0, e[2] - A[2]]; if (len(f) > 1e-3) fwd = norm(f); }
  const depth = exitAlong(ctx, A, fwd, ctx.length(head));
  return { M: add(A, scale(fwd, Math.max(0, depth - Math.min(0.012, depth * 0.3)))), fwd, upright };
}
function needFound(ctx, param, what, found, looked) {
  if (found) return found;
  throw new Error(`gesture ${ctx.kind}: needs ${what} (looked for ${looked.slice(0, 7).join(', ')}); this rig has ${rigList(ctx)}. Name it with the ${param} param.`);
}
// a chain of bones from `start` down to its tip: follow the real child that best continues the direction
function chainFrom(ctx, start, max = 64) {
  const out = [start];
  let cur = start;
  while (out.length < max) {
    const ks = kids(ctx, cur);
    if (!ks.length) break;
    const d = ctx.dir(cur);
    const next = ks.length === 1 ? ks[0] : ks.reduce((a, b) => (dot(ctx.dir(b), d) > dot(ctx.dir(a), d) ? b : a));
    // a branch that turns back hard is not the same chain
    if (dot(ctx.dir(next), d) < -0.2) break;
    out.push(next); cur = next;
  }
  return out;
}
// chains from a glob / list param: "tail_*" -> the bones in name order; a single bone -> its chain down
function chainsP(ctx, param, given) {
  const list = Array.isArray(given) ? given : [given];
  const out = [];
  for (const g of list) {
    if (/[*?]/.test(g)) {
      const hits = ctx.findAll(g).filter((n) => real(ctx, n));
      if (!hits.length) throw new Error(`gesture ${ctx.kind}.${param}: '${g}' matches no bone. This rig has ${rigList(ctx)}.`);
      // group by chain: bones whose parent is not in the hit list start a chain
      const set = new Set(hits);
      for (const h of hits) if (!set.has(ctx.bone(h).parent)) out.push(chainFrom(ctx, h).filter((n) => set.has(n)));
    } else out.push(chainFrom(ctx, boneP(ctx, param, g)));
  }
  return out;
}
// whole repeats of a cycle of `own` seconds (the kind's own timing) in the clip: S(i, x) maps own seconds in repeat i
function cyc(ctx, p, own) {
  const n = Math.max(1, Math.round(ctx.D / (own / p.speed))), P = ctx.D / n, k = P / own;
  const one = (i, v) => { if (!Number.isFinite(v)) throw new Error(`gesture ${ctx.kind}: internal timing error (time ${v}); please report`); return clamp(i * P + v * k, 0, ctx.D); };
  const S = (i, x) => (Array.isArray(x) ? x.map((v) => one(i, v)) : one(i, x));
  return { n, P, k, S, hz: (h) => h / k };
}
// a world bend axis for a chain: perpendicular to its run and to `toward` (up by default; a lying chain bends up/down
// about its side axis with toward = side)
function bendAxis(ctx, chain, toward = UP) {
  const d = norm(sub(ctx.tail(chain.at(-1)), ctx.head(chain[0])));
  let a = cross(toward, d);
  if (len(a) < 1e-3) a = cross([0, 0, 1], d);
  if (len(a) < 1e-3) a = [1, 0, 0];
  return norm(a);
}
const rotAbout = (axis, deg) => [axis[0] * deg, axis[1] * deg, axis[2] * deg];
// colour + material of the flesh on a bone (for effect parts that should look like the body)
function fleshOf(ctx, bones, fallback = '#c98f6b') {
  const S = ctx.state.shapes || [];
  for (const b of bones) { const s = S.find((x) => x.bone === b && x.mode !== 'subtract' && x.mode !== 'paint' && x.color); if (s) return { color: s.color, material: s.material || 'skin' }; }
  const s = S.find((x) => x.mode !== 'subtract' && x.mode !== 'paint' && x.color);
  return s ? { color: s.color, material: s.material || 'skin' } : { color: fallback, material: 'skin' };
}
// rough flesh radius around a bone point (largest shape radius on the bone), for sizing bulges
function fleshRadius(ctx, bone) {
  let r = 0;
  for (const s of ctx.state.shapes || []) {
    if (s.bone !== bone || s.mode === 'subtract' || s.mode === 'paint') continue;
    const rr = Array.isArray(s.radius) ? Math.max(...s.radius) : s.radius ?? (s.radii ? Math.min(s.radii[0], s.radii[2] ?? s.radii[0]) : 0);
    r = Math.max(r, rr || 0);
  }
  return r || ctx.length(bone) * 0.3;
}

// the squishy body of a blob / jelly / slime: a leaf bone (scales about its head)
const BODY_CANDS = ['blob', 'slime', 'jelly', '*blob*', '*slime*', '*jelly*', 'body', 'belly', 'cap'];
function softBody(ctx, p, what, alt = null) {
  if (p.bone) {
    let auto = null;
    if (!ctx.has(p.bone)) { for (const c of BODY_CANDS) { const f = ctx.find(c); if (f && real(ctx, f) && isLeaf(ctx, f)) { auto = f; break; } } }
    const b = boneP(ctx, 'bone', p.bone, alt || (auto ? `it uses '${auto}'` : null));
    if (!isLeaf(ctx, b)) throw new Error(`gesture ${ctx.kind}.bone: '${b}' has child bones (${ctx.children(b).slice(0, 4).join(', ')}), and only a leaf bone can squash; give the squishy part its own leaf bone (add_bone ... parent '${b}') and its flesh bone:'<that bone>'`);
    return b;
  }
  for (const c of BODY_CANDS) { const f = ctx.find(c); if (f && real(ctx, f) && isLeaf(ctx, f)) return f; }
  const leafs = realBones(ctx).filter((n) => isLeaf(ctx, n));
  if (realBones(ctx).length === 1) return realBones(ctx)[0];
  throw new Error(`gesture ${ctx.kind}: needs a squishy leaf bone ${what} (looked for blob, slime, jelly, body, belly, cap: none is a leaf); this rig's leaf bones are ${leafs.slice(0, 16).join(', ') || 'none'}. Name it with the bone param.`);
}


// a belly to jiggle: a leaf belly bone, or (humanoid flesh) a new leaf 'belly' bone that takes over the 'belly' shape
function bellyOf(ctx, p) {
  const shp = (ctx.state.shapes || []).find((s) => /belly|tummy|gut/i.test(s.id || '') && s.bone && ctx.has(s.bone) && s.mode !== 'paint' && s.mode !== 'subtract');
  if (p.bone) return { bone: softBody(ctx, p, 'to jiggle', shp && !ctx.has(p.bone) ? `a leaf belly bone is made from the '${shp.id}' shape` : null), made: false };
  const leafBelly = ctx.findAll('*belly*').find((n) => real(ctx, n) && isLeaf(ctx, n));
  if (leafBelly) return { bone: leafBelly, made: false };
  for (const c of BODY_CANDS) { const f = ctx.find(c); if (f && real(ctx, f) && isLeaf(ctx, f)) return { bone: f, made: false }; }
  const sh = (ctx.state.shapes || []).find((s) => /belly|tummy|gut/i.test(s.id || '') && s.bone && ctx.has(s.bone) && s.mode !== 'paint' && s.mode !== 'subtract');
  if (sh) {
    const c = ctx.point(sh.center ?? sh.from), rz = sh.radii ? sh.radii[2] : Array.isArray(sh.radius) ? sh.radius[0] : sh.radius || 0.1;
    const nm = ctx.uniq('belly'), head = add(c, [0, 0, -rz * 0.55]), par = sh.bone;
    ctx.op('add_bone', { name: nm, parent: par, head, tail: add(head, [0, 0, rz]) });
    ctx.op('edit_shape', { id: sh.id, set: { bone: nm } });
    ctx.note(`added a leaf bone '${nm}' (child of ${par}) and gave it the '${sh.id}' shape, so the belly can wobble on its own`);
    return { bone: nm, made: true };
  }
  return { bone: softBody(ctx, p, 'to jiggle (or a shape with id belly)'), made: false };
}
// an eye pair for blinking: [{bone, how:'scale'}] or a morph name
function blinkRig(ctx, p) {
  const ms = (ctx.state.morphs || []).map((m) => m.name);
  if (p.morph) { if (!ms.includes(p.morph)) throw new Error(`gesture blink.morph: no morph '${p.morph}'${ms.length ? `. Morphs: ${ms.join(', ')}` : ' (this rig has no morphs; leave morph out and blink squashes the eyes)'}`); return { morphs: [p.morph] }; }
  const both = ms.find((m) => /^(blink|eyesClosed|eyes_closed|eyeBlink)$/i.test(m));
  if (both) return { morphs: [both] };
  const pair = ms.filter((m) => /^(blink|eyeBlink|eyeClose)[._]?(L|R|Left|Right)$/i.test(m));
  if (pair.length) return { morphs: pair };
  // eye leaf bones: squash them shut about their middle
  const eyes = (p.eyes?.length ? p.eyes.map((e) => boneP(ctx, 'eyes', e, 'blink uses a blink morph, leaf eye bones, or adds lids over the eye shapes')) : realBones(ctx).filter((n) => /(^|[._])eye/i.test(n) && !/brow|lid|lash|stalk/i.test(n)).filter((n) => isLeaf(ctx, n)));
  if (eyes.length) return { bones: eyes };
  // eye shapes: add a lid per eye (a skin-coloured cap on an fx bone at the top of the eye, scaled 0 while open; it
  // grows DOWN over the eye from the brow when it blinks). Pupils / irises in front are covered too.
  const S = (ctx.state.shapes || []).filter((s) => s.mode !== 'subtract' && s.mode !== 'paint' && s.bone && ctx.has(s.bone));
  const eyeS = S.filter((s) => /(^|[._:])eye/i.test(s.id || '') && !/brow|lash|socket|lid|stalk/i.test(s.id) && (s.kind === 'sphere' || s.kind === 'ellipsoid'));
  if (eyeS.length) {
    const rad = (s) => (s.kind === 'sphere' ? s.radius : Math.max(...s.radii));
    const extra = S.filter((s) => /pupil|iris/i.test(s.id || '') && (s.kind === 'sphere' || s.kind === 'ellipsoid'));
    const lids = [], carriers = [];
    for (const e of eyeS) {
      const c = ctx.point(e.center), r0 = rad(e);
      let r = r0 * 1.08;
      for (const x of extra) { const d = len(sub(ctx.point(x.center), c)); if (d < r0 * 1.2) r = Math.max(r, (d + rad(x)) * 1.06); }
      const skin = S.filter((s) => s.bone === e.bone && s !== e && !eyeS.includes(s) && !extra.includes(s) && s.color)
        .sort((a, b) => (rad(b.kind === 'sphere' || b.kind === 'ellipsoid' ? b : { kind: 'sphere', radius: 0 }) || 0) - (rad(a.kind === 'sphere' || a.kind === 'ellipsoid' ? a : { kind: 'sphere', radius: 0 }) || 0))[0];
      // the cap is built tiny (1/LID_K) at the top point, so at bind (and in every other clip) the eyes are open
      const top = add(c, [0, r * 1.02, 0]), soft = isLeaf(ctx, e.bone);
      const lid = fxInside(ctx, `lid_${e.id.replace(/[^A-Za-z0-9.]/g, '')}`, { parent: soft ? null : e.bone, at: top, dir: [0, -1, 0], length: r });
      ctx.part(lid, { name: `${lid}_cap`, kind: 'sphere', center: add(top, scale(sub(c, top), 1 / LID_K)), radius: r / LID_K, segments: 30, color: skin?.color || '#c98f6b', material: skin?.material || 'skin' });
      if (soft) carriers.push([lid, e.bone]);
      lids.push(lid);
    }
    ctx.note(`added eyelids (${lids.join(', ')}): skin-coloured caps that grow down over the eyes`);
    return { lids, carriers };
  }
  throw new Error(`gesture blink: needs eyes: a blink morph (blink / blink.L + blink.R), leaf eye bones (eye.L...), or eye shapes (ids eye.L, eye.R...). This rig has bones ${rigList(ctx)}${ms.length ? ` and morphs ${ms.join(', ')}` : ''}. Name them with eyes:[...] or morph.`);
}
// arm / tentacle / frond chains: the chains param, else the rig's arm*_1 roots, tentacles, extra candidates, the tail
function armChains(ctx, p, extra = []) {
  if (p.chains?.length) return chainsP(ctx, 'chains', p.chains);
  const roots = [...ctx.findAll('arm*_1.*'), ...ctx.findAll('arm*_1'), ...ctx.findAll('tentacle*_1*')].filter((n, i, a) => real(ctx, n) && a.indexOf(n) === i);
  if (roots.length) return roots.map((r) => chainFrom(ctx, r));
  for (const c of extra) { const hits = (/[*?]/.test(c) ? ctx.findAll(c) : ctx.has(c) ? [c] : []).filter((n) => real(ctx, n)); if (hits.length) return hits.map((r) => chainFrom(ctx, r)); }
  const t = ctx.find('tail');
  if (t) return [chainFrom(ctx, t)];
  throw new Error(`gesture ${ctx.kind}: needs a chain to curl (looked for arm*_1.*, tentacle*_1, ${extra.length ? extra.join(', ') + ', ' : ''}tail_1); this rig has ${rigList(ctx)}. Name the first bone(s) with the chains param, e.g. chains:["tentacle_1"].`);
}
// the axis that curls a chain's tip UP and back over (a lying arm), or forward (a standing stem)
function curlAxis(ctx, ch) {
  const d = norm(sub(ctx.tail(ch.at(-1)), ctx.head(ch[0])));
  const a = Math.abs(d[1]) > 0.8 ? cross(d, [0, 0, 1]) : cross(d, UP);
  return norm(a);
}
// the axis that tips a bone's tip UP (a lying head, a nodding flower) or BACK (a standing head: chin up)
function liftAxis(ctx, b) {
  const d = ctx.dir(b), target = Math.abs(d[1]) > 0.8 ? [0, 0, -Math.sign(d[1])] : UP;
  const a = cross(d, target);
  return len(a) < 1e-4 ? [1, 0, 0] : norm(a);
}
// which way a body faces (horizontal): from its eye shapes seen from c0, else +Z
function faceDir(ctx, c0) {
  const eyes = solidShapes(ctx).filter((s) => /(^|[._:])eye/i.test(s.id || '')).map((s) => shapeCenter(ctx, s)).filter(Boolean);
  if (eyes.length) { const e = scale(eyes.reduce((s, q) => add(s, q), [0, 0, 0]), 1 / eyes.length), f = [e[0] - c0[0], 0, e[2] - c0[2]]; if (len(f) > 1e-3) return norm(f); }
  return [0, 0, 1];
}
// plant stems: stem* / stalk* / trunk* / frond* chains, else the chain up from the rig's root
function stemChains(ctx) {
  for (const g of ['stem*', 'stalk*', 'trunk*', 'frond*']) {
    const hits = ctx.findAll(g).filter((n) => real(ctx, n));
    if (hits.length) return chainsP(ctx, 'stems', g);
  }
  const roots = realBones(ctx).filter((n) => !ctx.bone(n).parent || !ctx.has(ctx.bone(n).parent));
  const r = roots.find((n) => kids(ctx, n).length) || roots[0];
  if (!r) throw new Error(`gesture ${ctx.kind}: needs a stem (bones named stem*, stalk*, trunk* or frond*, or a chain from the root); this rig has no bones`);
  const ch = chainFrom(ctx, r);
  if (ch.length < 2) throw new Error(`gesture ${ctx.kind}: needs a stem chain (looked for stem*, stalk*, trunk*, frond*, then a chain up from the root '${r}'); this rig has ${rigList(ctx)}. Name the first stem bone with the stems param.`);
  const legs = limbKids(ctx, ch);
  if (legs.length) ctx.warn(`no stem* / stalk* / trunk* / frond* bones, so the ${ctx.kind} uses the chain up from the root (${ch.slice(0, 4).join(' > ')}), which carries limbs (${legs.slice(0, 3).join(', ')}): this is a plant gesture; name a stem with the stems param`);
  return [ch];
}
const LID_K = 20;
// an fx bone that sits INSIDE flesh (a lid in an eye, a heart in a chest, a lump in a throat): flagged control too,
// because the build's heat weights skip control bones but not fx bones, and an fx bone inside the flesh would
// otherwise take that skin (and scale it). Engine request: heat weights should skip fx bones as they skip controls.
function fxInside(ctx, name, opts) { const b = ctx.fxBone(name, opts); ctx.bone(b).control = true; return b; }
const shoulderPair = (ctx) => { const L = ctx.find('shoulder.L', 'clavicle.L', '*shoulder*.L') || ctx.find('upperArm.L'); const R = ctx.find('shoulder.R', 'clavicle.R', '*shoulder*.R') || ctx.find('upperArm.R'); return L && R ? [L, R] : []; };

const KINDS = {
  // ================================================================ blobs and jelly
  squash_hop: {
    summary: 'A blob hops: it squashes down to wind up, stretches tall as it springs off, rounds out at the top, stretches again as it falls, splats flat on landing and wobbles back into shape. In place, loops.',
    params: {
      bone: { type: 'string', desc: 'The squishy leaf bone (default: blob / slime / jelly / body, or the only bone). Its head should sit at the floor.' },
      height: { type: 'number', min: 0, desc: 'Hop height in metres (default 0.9 x the model height x amount).' },
      count: { type: 'number', default: 1, min: 1, desc: 'Hops per loop.' },
    },
    duration: (p, ctx) => { const h = p.height ?? ctx.size * 0.9 * p.amount; return (0.36 + 2 * hopUp(h) + 0.6) * Math.round(p.count); },
    example: { op: 'gesture', kind: 'squash_hop' },
    build(ctx, p) {
      const body = softBody(ctx, p, 'to squash'), mover = rootOf(ctx, body);
      const h = p.height ?? ctx.size * 0.9 * p.amount, g = G * 0.55; // cartoon gravity: a floatier, readable hop
      const tUp = hopUp(h), own = 0.36 + 2 * tUp + 0.6, spring = Math.min(0.08, tUp * 0.4);
      const C = cyc(ctx, p, own), beats = [];
      const sq = Math.min(0.55, 0.32 * Math.sqrt(p.amount));
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x), a1 = 0.36, top = a1 + tUp, land = a1 + 2 * tUp;
        beats.push({ bone: body, scale: vol(1 - sq), at: S([0.02, a1]), note: 'winds up: squashes down' });
        beats.push({ bone: body, scale: vol(1 + sq * 1.3), at: S([a1, a1 + spring]), ease: 'out', note: 'springs off: stretches tall' });
        beats.push({ bone: body, scale: vol(1 - sq * 0.1), at: S([a1 + spring, top]), note: 'rounds out at the top' });
        beats.push({ bone: body, scale: vol(1 + sq * 0.8), at: S([top + tUp * 0.25, land]), ease: 'in', note: 'stretches as it falls' });
        beats.push({ bone: body, scale: vol(1 - sq * 1.5), at: S([land, land + 0.06]), ease: 'out', note: 'splat' });
        beats.push({ bone: body, scale: vol(1 + sq * 0.45), at: S([land + 0.06, land + 0.2]), note: 'rebounds' });
        beats.push({ bone: body, back: true, at: S([land + 0.2, own - 0.04]), ease: 'snap', note: 'settles' });
        beats.push({ bone: body, wiggle: { scale: [0.04 * p.amount, -0.06 * p.amount, 0.04 * p.amount], hz: C.hz(6), decay: 5 / C.k }, at: S([land + 0.2, own]) });
        if (h > 1e-4) {
          beats.push({ bone: mover, move: [0, h, 0], at: S([a1 + Math.min(0.02, spring * 0.3), top]), ease: 'out', note: 'up (ease out: decelerates like a thrown ball)' });
          beats.push({ bone: mover, move: [0, 0, 0], at: S([top, land]), ease: 'in', note: 'down (ease in: gravity)' });
        }
        beats.push({ bone: body, wiggle: { rotate: [3 * p.amount, 0, 2 * p.amount], hz: C.hz(4), decay: 4 / C.k }, at: S([land, own]) });
      }
      return ctx.beats(beats);
    },
  },

  jiggle: {
    summary: 'A belly or a jelly gets a bump and wobbles: it squashes, springs back past round and quivers to a stop, with a lagging sway on top. count bumps per loop. On the humanoid template it gives the belly shape its own bone first.',
    params: {
      bone: { type: 'string', desc: 'The squishy leaf bone (default: a belly bone, blob / jelly / body, or the humanoid belly shape).' },
      count: { type: 'number', default: 2, min: 1, desc: 'Bumps per loop.' },
      hz: { type: 'number', default: 5.5, min: 1, desc: 'Wobble rate (jelly ~6, a big belly ~4).' },
    },
    duration: (p) => 1.3 * Math.round(p.count),
    example: { op: 'gesture', kind: 'jiggle', count: 2 },
    build(ctx, p) {
      const { bone, made } = bellyOf(ctx, p), C = cyc(ctx, p, 1.3), beats = [];
      // a belly made from a slim shape needs a bigger push to read, and a forward bounce so the side view changes
      const a = p.amount * (made ? 1.5 : 1), push = made ? fleshRadius(ctx, bone) * 0.18 * p.amount : 0;
      if (made) ctx.note('a round belly shape reads best; a slim one shows the jiggle mostly from the side');
      const host = ctx.bone(bone).parent && real(ctx, ctx.bone(bone).parent) ? ctx.bone(bone).parent : null;
      // a body whose bone starts at the floor (a blob) leans about its base centre: its root lifts by the base edge's dip
      const onFloor = ctx.head(bone)[1] < ctx.floor + 0.01 + 0.02 * ctx.size, lift = onFloor && !made ? rootOf(ctx, bone) : null;
      // how far the lowest point of its flesh drops when it leans th degrees about its head (ellipsoids and spheres)
      const hb = ctx.head(bone), round = solidShapes(ctx).filter((s) => s.bone === bone && (s.kind === 'ellipsoid' || s.kind === 'sphere'))
        .map((s) => { const c = sub(ctx.point(s.center), hb), r = s.radii || [s.radius, s.radius, s.radius]; return { cy: c[1], ch: Math.hypot(c[0], c[2]), ry: r[1], rh: Math.max(r[0], r[2]) }; });
      const lowAt = (th) => { const a = (th * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a); return Math.min(...round.map((s) => s.cy * co - s.ch * si - Math.hypot(s.rh * si, s.ry * co))); };
      // (x 1.15: the squash scales it in world axes after the turn, and the body is up to ~15% taller meanwhile)
      const dip = (th) => (round.length ? 1.15 * Math.max(0, lowAt(0) - lowAt(Math.abs(th))) : 0);
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x), j = 1 + 0.15 * ctx.rand(`j${i % C.n}`);
        if (push) {
          beats.push({ bone, move: [0, -push * 0.3, push], at: S([0, 0.07]), ease: 'out', note: 'the belly bounces out' });
          beats.push({ bone, move: [0, 0, -push * 0.4], at: S([0.07, 0.17]) });
          beats.push({ bone, move: [0, 0, 0], at: S([0.17, 0.32]) });
          beats.push({ bone, wiggle: { move: [0, 0, push * 0.35], hz: C.hz(p.hz), decay: 4.5 / C.k, fade: 0.02 }, at: S([0.25, 1.3]) });
        }
        // big enough to read in stills: a deep squash, a tall rebound, a second smaller squash, then a quiver that is
        // still ~6% at half a second (it used to be gone to the eye by then)
        beats.push({ bone, scale: vol(1 - 0.24 * a * j), at: S([0, 0.08]), ease: 'out', note: 'the bump squashes it' });
        beats.push({ bone, scale: vol(1 + 0.17 * a * j), at: S([0.08, 0.17]), note: 'springs back past round, tall' });
        beats.push({ bone, scale: vol(1 + 0.15 * a * j), at: S([0.17, 0.24]), note: 'hangs tall a moment' });
        beats.push({ bone, scale: vol(1 - 0.1 * a * j), at: S([0.24, 0.34]), note: 'and squashes again, smaller' });
        beats.push({ bone, scale: 1, at: S([0.34, 0.46]) }); // (scale only: a back beat would also pull the lean and lift back)
        beats.push({ bone, wiggle: { scale: [0.09 * a, -0.14 * a, 0.09 * a], hz: C.hz(p.hz), decay: 2.1 / C.k, fade: 0.02 }, at: S([0.34, 1.3]), note: 'quivers to a stop' });
        // a lagging sway (follow-through), keyed swing by swing so a body standing on the floor can be lifted by
        // exactly the dip of its base edge: the lean is ~7 deg and reads in stills, and the base never sinks
        const h = 0.5 / (p.hz * 0.6), lax = norm([1, 0, 0.55 * (ctx.rand(`x${i % C.n}`) > 0 ? 1 : -1)]);
        let tk = 0.05;
        for (let k = 0; tk + h <= 1.25; k++, tk += h) {
          const th = 7 * p.amount * j * Math.exp(-2.4 * (tk + h / 2)) * (k % 2 ? -1 : 1), pk = tk + h / 2;
          beats.push({ bone, rotate: rotAbout(lax, th), at: S([tk, pk]), ease: 'out', ...(k ? {} : { note: 'a lagging sway (follow-through)' }) });
          beats.push({ bone, rotate: [0, 0, 0], at: S([pk, tk + h]), ease: 'in' });
          if (lift) {
            beats.push({ bone: lift, move: [0, dip(th), 0], at: S([tk, pk]), ease: 'out', ...(k ? {} : { note: 'lifted by the dip of the leaning base edge, so it stays on the floor' }) });
            beats.push({ bone: lift, move: [0, 0, 0], at: S([pk, tk + h]), ease: 'in' });
          }
        }
        if (host) beats.push({ bone: host, wiggle: { rotate: [1.2 * a, 0, 0], hz: C.hz(3), decay: 6 / C.k, fade: 0.02 }, at: S([0, 0.6]), note: 'the bump itself' });
      }
      return ctx.beats(beats);
    },
  },

  wobble: {
    summary: 'A jelly idle: a soft leaf part (a jelly, a slime, a pudding, a belly) wobbles on and on, volume kept, with a slow lean that rolls round it. Loops.',
    params: {
      bone: { type: 'string', desc: 'The squishy leaf bone (default: blob / slime / jelly / body / belly, or the only bone).' },
      hz: { type: 'number', default: 1.6, min: 0.2, desc: 'Main wobble rate.' },
    },
    duration: 2.5,
    example: { op: 'gesture', kind: 'wobble' },
    build(ctx, p) {
      const bone = softBody(ctx, p, 'to wobble'), a = p.amount, D = ctx.D, hz = loopHz(ctx, p.hz * p.speed), beats = [];
      // three periodic layers at whole-loop rates: a breathing squash, a faster quiver, a rolling lean
      beats.push({ bone, wiggle: { scale: [0.045 * a, -0.07 * a, 0.045 * a], hz, fade: 0 }, at: [0, D], note: 'squash and stretch (volume kept)' });
      beats.push({ bone, wiggle: { scale: [0.02 * a, -0.025 * a, 0.03 * a], hz: loopHz(ctx, hz * 2.6), phase: 60, fade: 0 }, at: [0, D], note: 'a faster quiver' });
      beats.push({ bone, wiggle: { rotate: [3.5 * a, 0, 3.5 * a], hz: loopHz(ctx, hz * 0.5), spread: 90, fade: 0 }, at: [0, D], note: 'a lean that rolls round (x and z a quarter turn apart)' });
      return ctx.beats(beats);
    },
  },

  // ================================================================ breath and pulse
  breathe: {
    summary: 'Breathing: the chest rises and opens on the in-breath, the shoulders lift a beat later, the head stays level, a belly (or a blob) swells; then a longer, softer out-breath and a little rest. style calm, heavy (after a run: big, fast, shoulders heave) or pant (a dog: quick and shallow, mouth open).',
    params: {
      style: { type: 'enum', enum: ['calm', 'heavy', 'pant'], default: 'calm', desc: 'calm (one breath ~3.6 s), heavy (~1.6 s, big), pant (~0.36 s, shallow; with a jaw: mouth open and a tongue lolling out, flapping with each pant).' },
      chest: { type: 'string', desc: 'The rib-cage bone (default: chest / spine / body).' },
      belly: { type: 'string', desc: 'A leaf bone to swell with each breath (default: a leaf belly bone or a soft blob body, if any).' },
    },
    duration: (p) => ({ calm: 3.6, heavy: 3.2, pant: 2.88 }[p.style]),
    example: { op: 'gesture', kind: 'breathe', style: 'heavy' },
    build(ctx, p) {
      const own = { calm: 3.6, heavy: 1.6, pant: 0.36 }[p.style], C = cyc(ctx, p, own), a = p.amount;
      const big = { calm: 1, heavy: 2.6, pant: 0.6 }[p.style];
      let chest = p.chest ? boneP(ctx, 'chest', p.chest) : ctx.find('chest');
      let belly = p.belly ? boneP(ctx, 'belly', p.belly) : ctx.findAll('*belly*').find((n) => real(ctx, n) && isLeaf(ctx, n)) || null;
      if (!belly && !p.belly) for (const c of BODY_CANDS) { const f = ctx.find(c); if (f && real(ctx, f) && isLeaf(ctx, f)) { belly = f; break; } }
      if (belly && !isLeaf(ctx, belly)) throw new Error(`gesture breathe.belly: '${belly}' has child bones, and only a leaf bone can swell; give the belly its own leaf bone`);
      if (chest && (!real(ctx, chest) || chest === belly)) chest = null;
      if (!chest && !belly) throw new Error(`gesture breathe: needs a chest (looked for chest, spine_3, torso, spine, body) or a soft leaf body to swell; this rig has ${rigList(ctx)}. Name it with the chest or belly param.`);
      const neck = ctx.find('neck'), head = ctx.find('head'), jaw = p.style === 'pant' ? ctx.find('jaw') : null;
      // a standing torso pitches back to open. A LYING torso (a dog, a snake) must not pitch: its legs hang off the
      // chest and would swing, and a long body would lift. Its rib cage and belly swell instead (leaf bones made from
      // the flesh shapes, which ride the body rigidly in every other clip).
      const upright = chest && isUp(ctx, chest);
      const swells = [];
      if (chest && !upright) {
        const tors = [chest], par = ctx.bone(chest).parent, d = ctx.dir(chest);
        // (not a ribs / belly leaf an earlier breathe made: ribs_2 under it left 'ribs' unable to swell)
        const nx = kids(ctx, chest).find((k) => !isUp(ctx, k) && dot(ctx.dir(k), d) > 0.8 && !/neck|head|tail|arm|leg/i.test(k) && !(/^(ribs|belly)/.test(k) && isLeaf(ctx, k)));
        if (nx) tors.push(nx);
        if (par && real(ctx, par) && !isUp(ctx, par) && !/neck|head/i.test(par)) tors.push(par);
        tors.forEach((b) => { const lf = leafForShape(ctx, b, b === chest ? 'ribs' : b === par ? 'belly' : 'ribs_2'); if (lf) swells.push(lf); });
        if (swells.length) ctx.note(`a lying body breathes with its sides: ${swells.join(', ')} (leaf bones holding the flesh of ${tors.join(', ')}) swell instead of the chest pitching, so the legs and the rest of the body stay put`);
        else ctx.warn(`the lying chest '${chest}' has no flesh shape to swell; add flesh (new_skeleton flesh:true) for breathing to show`);
        if (belly && swells.includes(belly)) belly = null;
      }
      const pitch = chest && upright ? chest : null;
      // an upright rib cage also SWELLS (a pitch alone hardly shows on a slim torso): a leaf made from the chest flesh
      // widens and deepens on the in-breath
      if (pitch) { const rb = uprightRibs(ctx, chest); if (rb && rb !== belly) swells.push(rb); }
      const spine = pitch ? ctx.find('spine') : null, sh = pitch ? shoulderPair(ctx) : [];
      const lift = pitch ? [-1, 0, 0] : null, CP = 3.2; // chest pitch per breath, degrees (x big)
      const beats = [];
      const inF = p.style === 'calm' ? 0.38 : p.style === 'heavy' ? 0.42 : 0.45, outF = p.style === 'calm' ? 0.82 : 0.95;
      let tongue = null;
      if (jaw) {
        beats.push({ bone: jaw, rotate: [14 * Math.min(1.5, a), 0, 0], at: 0, note: 'mouth open to pant (the whole loop)' });
        // a tongue lolls out of the front of the mouth and hangs down past the chin (hidden 1/K at bind, so only this
        // clip shows it)
        if (head && real(ctx, jaw)) {
          const K = 12, { M, fwd } = mouthOf(ctx, head, jaw), L = ctx.length(head) * 0.45;
          const sd = norm(cross(fwd, UP));
          const T = (q) => add(M, scale(sub(q, M), 1 / K)), P = (f, d, w = 0) => add(add(add(M, scale(fwd, L * f)), [0, -L * d, 0]), scale(sd, L * w));
          tongue = fxInside(ctx, 'tongue_fx', { parent: jaw, at: M, dir: fwd, length: L / K });
          // a wide, flat, rounded tongue: out over the lower lip and hanging down, narrowing to a round tip
          const rows = [[-0.1, 0.02, 0.13], [0.3, 0.06, 0.17], [0.52, 0.22, 0.19], [0.58, 0.52, 0.17], [0.52, 0.76, 0.11]];
          const pts = rows.flatMap(([f, d, w]) => [P(f, d, w), P(f, d, -w)]).concat([P(0.46, 0.84, 0)]);
          ctx.part(tongue, { name: 'pant_tongue', kind: 'hull', points: pts.map(T), radius: (L * 0.06) / K, color: '#d9566b', material: 'gloss' });
          beats.push({ bone: tongue, scale: K, at: 0, note: 'the tongue lolls out' });
          beats.push({ bone: tongue, wiggle: { rotate: rotAbout(norm(cross(fwd, UP)), 9 * a), hz: loopHz(ctx, 1 / C.P), phase: -100, fade: 0 }, at: [0, ctx.D], note: 'and flaps with each pant' });
        }
      }
      // swell perpendicular to a bone (world axes): sides and back out, hardly any along the body
      const swellOf = (b, sw) => ctx.dir(b).map((v) => 1 + sw * (1 - 0.75 * Math.abs(v)));
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, Array.isArray(x) ? x.map((v) => v * own) : x * own), j = 1 + 0.08 * ctx.rand(`b${i % C.n}`);
        const inn = [0.02, inF], out = [inF + 0.04, outF];
        if (pitch) {
          beats.push({ bone: chest, rotate: rotAbout(lift, CP * big * a * j), at: S(inn), note: 'in-breath: the chest rises' });
          beats.push({ bone: chest, rotate: [0, 0, 0], at: S(out), ease: p.style === 'pant' ? 'smooth' : 'out', note: 'out-breath' });
          if (spine && spine !== chest) { beats.push({ bone: spine, rotate: rotAbout(lift, 0.8 * big * a * j), at: S([0.06, inF + 0.04]) }); beats.push({ bone: spine, rotate: [0, 0, 0], at: S([inF + 0.08, outF]) }); }
          if (sh.length) {
            const up = 3.2 * big * a * j;
            beats.push({ bone: sh[0], rotate: [0, 0, up], at: S([0.1, inF + 0.08]), note: 'shoulders lift a beat behind' });
            beats.push({ bone: sh[1], rotate: [0, 0, -up], at: S([0.1, inF + 0.08]) });
            for (const b of sh) beats.push({ bone: b, rotate: [0, 0, 0], at: S([inF + 0.1, Math.min(1, outF + 0.06)]) });
          }
          // the head stays level: counter the chest's pitch at the neck (or the head)
          const keep = neck && neck !== head ? neck : head;
          if (keep && keep !== chest) {
            beats.push({ bone: keep, rotate: rotAbout(lift, -CP * big * a * j * (spine ? 1.25 : 0.9)), at: S([0.06, inF + 0.04]) });
            beats.push({ bone: keep, rotate: [0, 0, 0], at: S([inF + 0.06, outF]) });
          }
        }
        // the lying body: rib cage first, then the belly a beat behind (the diaphragm); in a long body front to back
        swells.forEach((b, k) => {
          // (an upright chest: calm 6.5%, heavy 13%, so it shows framed on the torso)
          const sw = pitch ? Math.min(0.16, { calm: 0.065, heavy: 0.13, pant: 0.04 }[p.style] * a * j) : 0.06 * big * a * j * (k ? 0.85 : 1), d = Math.min(0.12, k * 0.05);
          beats.push({ bone: b, scale: swellOf(b, sw), at: S([0.02 + d, inF + d * 0.5]), ...(i || k ? {} : { note: 'in-breath: the sides swell' }) });
          beats.push({ bone: b, back: true, at: S([inF + 0.04 + d * 0.5, outF]), ease: p.style === 'pant' ? 'smooth' : 'out', ...(i || k ? {} : { note: 'out-breath' }) });
        });
        if (swells.length && neck && neck !== head && !isUp(ctx, chest) && p.style !== 'calm') {
          // a hard-breathing animal's head bobs with each breath
          const nb = (p.style === 'pant' ? 1.2 : 2.2) * a * j;
          beats.push({ bone: neck, rotate: rotAbout(liftAxis(ctx, neck), nb), at: S([0.05, inF + 0.05]) });
          beats.push({ bone: neck, rotate: [0, 0, 0], at: S([inF + 0.08, outF]) });
        }
        if (belly) {
          const sw = 0.045 * big * a * j;
          beats.push({ bone: belly, scale: [1 + sw * 0.6, 1 + sw * 0.35, 1 + sw], at: S(chest ? [0.0, inF - 0.04] : inn), note: 'the belly swells' });
          beats.push({ bone: belly, back: true, at: S(chest ? [inF, outF - 0.04] : out), ease: 'out' });
        }
      }
      if (jaw) beats.push({ bone: jaw, wiggle: { rotate: [ctx.A(3), 0, 0], hz: loopHz(ctx, 1 / C.P), phase: -60, fade: 0 }, at: [0, ctx.D] });
      return ctx.beats(beats);
    },
  },

  heartbeat: {
    summary: 'A heartbeat: lub-DUB, rest, lub-DUB. The chest gives a small double thump (and a heart bone, if the rig has one, pumps). show:true adds a cartoon heart that pounds out of the chest (love-struck, scared).',
    params: {
      bpm: { type: 'number', default: 80, min: 20, max: 240, desc: 'Beats per minute (fitted so the loop is seamless).' },
      show: { type: 'bool', default: false, desc: 'Add a cartoon heart in front of the chest that pounds out with each beat.' },
      chest: { type: 'string', desc: 'The bone that thumps (default: chest / spine / body / the root).' },
      heart: { type: 'string', desc: 'A leaf bone to pump (default: a leaf bone named heart, if any).' },
      size: { type: 'number', desc: 'Cartoon heart size in metres (default 9% of the model height).' },
      color: { type: 'color', default: '#e0203a', desc: 'Cartoon heart colour.' },
    },
    duration: (p) => (60 / p.bpm) * 3,
    example: { op: 'gesture', kind: 'heartbeat', show: true, bpm: 110 },
    build(ctx, p) {
      const own = 60 / p.bpm, C = cyc(ctx, p, own), a = p.amount, beats = [];
      if (p.show && p.heart) throw new Error('gesture heartbeat: show (a cartoon heart) or heart (pump a heart bone of the rig), not both');
      const roots = realBones(ctx).filter((n) => !ctx.bone(n).parent);
      const chest = p.chest ? boneP(ctx, 'chest', p.chest) : ctx.find('chest') || ctx.find('spine') || roots[0] || null;
      if (!chest) throw new Error('gesture heartbeat: needs a body bone; this rig has no bones. Add a skeleton first.');
      const heart = p.heart ? boneP(ctx, 'heart', p.heart, 'the chest thumps on its own, and show:true adds a cartoon heart') : ctx.findAll('*heart*').find((n) => real(ctx, n) && isLeaf(ctx, n)) || null;
      if (heart && !isLeaf(ctx, heart)) throw new Error(`gesture heartbeat.heart: '${heart}' has child bones; only a leaf bone can pump`);
      const r = (p.size ?? Math.max(0.03, ctx.size * 0.09)) * 0.5;
      let fx = null, out = null, nrm = null;
      const K = 10;
      if (p.show) {
        // shown out of the chest's front (an upright torso: +Z) or its side (a lying body: the dog's flank faces the
        // camera in a side view), just past the flesh; built 1/K size at the chest's middle, inside the flesh, so at
        // bind and in every other clip it is hidden; this clip grows it and puts it outside
        const h0 = ctx.point(`${chest}.mid`), lying = !isUp(ctx, chest) && Math.abs(ctx.dir(chest)[0]) < 0.7;
        nrm = lying ? [-1, 0, 0] : [0, 0, 1];
        const e1 = norm(cross(UP, nrm)), e2 = UP, at = (o) => add(c, add(add(scale(e1, o[0]), scale(e2, o[1])), scale(nrm, o[2])));
        const c = add(h0, scale(nrm, exitAlong(ctx, h0, nrm) + r * 0.75));
        const T = (q) => add(h0, scale(sub(q, c), 1 / K));
        out = sub(c, h0);
        fx = fxInside(ctx, 'heart_fx', { parent: chest, at: h0, dir: [0, 1, 0], length: r / K });
        const lobe = { kind: 'sphere', radius: (r * 0.56) / K, segments: 28, color: p.color, material: 'gloss' };
        ctx.part(fx, { name: 'heart_lobe', ...lobe, center: T(at([-r * 0.42, r * 0.22, 0])) });
        ctx.part(fx, { name: 'heart_lobe', ...lobe, center: T(at([r * 0.42, r * 0.22, 0])) });
        ctx.part(fx, { name: 'heart_point', kind: 'hull', points: [[-r * 0.8, r * 0.12, 0], [r * 0.8, r * 0.12, 0], [0, -r * 1.0, 0], [0, r * 0.15, r * 0.28], [0, r * 0.15, -r * 0.28]].map((o) => T(at(o))), radius: (r * 0.14) / K, color: p.color, material: 'gloss' });
        if (lying) ctx.note('the heart pounds out of the right flank (-X), facing the right and 3/4 views');
        beats.push({ bone: fx, scale: K, at: 0, note: 'the heart shows' }, { bone: fx, move: out, at: 0 });
      }
      const ax = isUp(ctx, chest) ? [-1, 0, 0] : bendAxis(ctx, [chest]).map((v) => -v);
      // a lying chest thumps by swelling its rib cage (a leaf made from its flesh), since pitching it would swing the legs
      const ribs = !isUp(ctx, chest) && ctx.children(chest).length ? leafForShape(ctx, chest, 'ribs') : null;
      if (ribs) ctx.note(`a lying chest thumps by swelling '${ribs}' (a leaf bone holding the chest flesh), so the legs stay put`);
      // lub at 0.02, DUB 0.22 of a 0.75 s beat later (squeezed for fast rates)
      const u = Math.min(1, own / 0.75), lub = 0.02, dub = lub + 0.22 * u, e = 0.05 * u;
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x);
        if (ribs) {
          const sw = (k) => ctx.dir(ribs).map((v) => 1 + k * a * (1 - 0.8 * Math.abs(v)));
          beats.push({ bone: ribs, scale: sw(0.018), at: S([lub, lub + e]), ease: 'out', note: 'lub' });
          beats.push({ bone: ribs, scale: sw(0.003), at: S([lub + e, dub]) });
          beats.push({ bone: ribs, scale: sw(0.03), at: S([dub, dub + e]), ease: 'out', note: 'DUB' });
          beats.push({ bone: ribs, back: true, at: S([dub + e, dub + 0.3 * u]) });
        } else {
          beats.push({ bone: chest, rotate: rotAbout(ax, 0.7 * a), at: S([lub, lub + e]), ease: 'out', note: 'lub' });
          beats.push({ bone: chest, rotate: rotAbout(ax, 0.1 * a), at: S([lub + e, dub]) });
          beats.push({ bone: chest, rotate: rotAbout(ax, 1.1 * a), at: S([dub, dub + e]), ease: 'out', note: 'DUB' });
          beats.push({ bone: chest, rotate: [0, 0, 0], at: S([dub + e, dub + 0.3 * u]) });
        }
        for (const hb of [heart, fx].filter(Boolean)) {
          const k = hb === fx ? 1.6 : 1, b0 = hb === fx ? K : 1;
          beats.push({ bone: hb, scale: b0 * (1 + 0.12 * k * a), at: S([lub, lub + e]), ease: 'out' });
          beats.push({ bone: hb, scale: b0 * (1 + 0.03 * k * a), at: S([lub + e, dub]) });
          beats.push({ bone: hb, scale: b0 * (1 + 0.22 * k * a), at: S([dub, dub + e]), ease: 'out' });
          beats.push({ bone: hb, scale: b0, at: S([dub + e, Math.min(own * 0.97, dub + 0.45 * u)]), ease: 'snap' });
        }
        if (fx) {
          beats.push({ bone: fx, move: add(out, scale(nrm, r * 0.9 * a)), at: S([dub, dub + e]), ease: 'out', note: 'pounds out of the chest' });
          beats.push({ bone: fx, move: out, at: S([dub + e, Math.min(own * 0.97, dub + 0.4 * u)]), ease: 'snap' });
        }
      }
      return ctx.beats(beats);
    },
  },

  blink: {
    summary: 'Blinks: quick lid-down, a hair of a hold, slower lid-up, at uneven gaps, the last one a double blink. Uses a blink morph if the rig has one, else squashes leaf eye bones shut, else adds skin-coloured lids over the eye shapes.',
    params: {
      count: { type: 'number', default: 2, min: 1, desc: 'Blinks per loop (the last a double blink when count >= 2).' },
      eyes: { type: 'strings', desc: 'Leaf eye bones to squash shut (default: bones named eye...).' },
      morph: { type: 'string', desc: 'A blink morph to drive (default: blink / blink.L + blink.R, if the rig has them).' },
    },
    duration: (p) => 1.8 * Math.round(p.count),
    example: { op: 'gesture', kind: 'blink' },
    build(ctx, p) {
      const R = blinkRig(ctx, p), C = cyc(ctx, p, 1.8), beats = [], n = C.n;
      for (const [l, b] of R.carriers || []) beats.push({ bone: l, carry: b, at: 0, note: 'rides the soft body' });
      // the blink itself keeps real-time speed (a fast blink is a flicker); only the gaps follow speed, unless the
      // cycles get too short to hold a double blink
      const bk = clamp(C.k * 2, 0.5, 1), closeT = 0.07 * bk, hold = 0.03 * bk, openT = 0.13 * bk;
      const shut = (t0, first) => {
        const t1 = t0 + closeT, t2 = t1 + hold, t3 = t2 + openT;
        for (const m of R.morphs || []) { beats.push({ morph: m, weight: 1, at: [t0, t1], ease: 'in' }); beats.push({ morph: m, weight: 0, at: [t2, t3], ease: 'out' }); }
        (R.bones || []).forEach((b, j) => {
          const d = j * 0.008 * bk; // a hair apart: alive, not mechanical
          beats.push({ bone: b, scale: [1.06, 0.06, 1], at: [t0 + d, t1 + d], ease: 'in', ...(first && !j ? { note: 'lid down (fast)' } : {}) });
          beats.push({ bone: b, back: true, at: [t2 + d, t3 + d], ease: 'out', ...(first && !j ? { note: 'lid up (slower)' } : {}) });
        });
        for (const l of R.lids || []) {
          const K = LID_K, f = first && l === R.lids[0];
          beats.push({ bone: l, scale: [K, 0.02 * K, K], at: t0, ...(f ? { note: 'lid appears at the brow' } : {}) });
          beats.push({ bone: l, scale: K, at: [t0, t1], ease: 'in', ...(f ? { note: 'lid down (fast)' } : {}) });
          beats.push({ bone: l, scale: [K, 0.02 * K, K], at: [t2, t3], ease: 'out', ...(f ? { note: 'lid up (slower)' } : {}) });
          beats.push({ bone: l, scale: 1, at: t3 });
        }
        return t3 + 0.01 * bk;
      };
      for (let i = 0; i < n; i++) {
        const end = shut(C.S(i, 0.35 + 0.35 * Math.abs(ctx.rand(`k${i % n}`))), i === 0);
        if (n >= 2 && i === n - 1) shut(end + 0.05 * bk, false); // a double blink
      }
      return ctx.beats(beats);
    },
  },

  // ================================================================ chains: tails, tentacles, snakes, worms
  tail_swish: {
    summary: 'A tail swishes: a wave runs from the root to the tip, each bone a beat behind the one before, so the tip whips. style swish (a lazy cat), wag (a happy dog: fast, from the root, the hips join in) or lash (angry: big, with a snap at each end).',
    params: {
      tail: { type: 'string', desc: 'The first tail bone or a glob like "tail_*" (default: tail_1 / tail / *tail*).' },
      style: { type: 'enum', enum: ['swish', 'wag', 'lash'], default: 'swish', desc: 'swish (slow, ~1.2 s a swing), wag (fast, ~0.3 s), lash (angry, ~0.7 s, snapping).' },
    },
    duration: (p) => ({ swish: 2.4, wag: 1.2, lash: 2.1 }[p.style]),
    example: { op: 'gesture', kind: 'tail_swish', style: 'wag' },
    build(ctx, p) {
      const first = p.tail ?? needFound(ctx, 'tail', 'a tail', ctx.find('tail'), ['tail_1', 'tail', '*tail*']);
      const ch = chainsP(ctx, 'tail', first)[0], n = ch.length, a = p.amount, D = ctx.D;
      const d = norm(sub(ctx.tail(ch.at(-1)), ctx.head(ch[0])));
      let side = cross([1, 0, 0], d); if (len(side) < 0.3) side = cross(UP, d);
      side = norm(side);
      const lift = norm(cross(d, side)); // the other bend axis (up/down for a tail that points back)
      const S = { swish: { hz: 1 / 2.4, amp: 30, lag: 38, grow: 0.7, up: 14, hold: 0 }, wag: { hz: 1 / 0.3, amp: 34, lag: 14, grow: -0.35, up: 6, hold: 8 }, lash: { hz: 1 / 0.7, amp: 48, lag: 50, grow: 1.1, up: 18, hold: 22 } }[p.style];
      const hz = loopHz(ctx, S.hz * p.speed), beats = [];
      const per = (i) => (S.amp / n) * (1 + S.grow * (n > 1 ? i / (n - 1) : 0)) * a;
      // the lift axis tips the tail UP (sign checked against the tip's height)
      const upAx = (() => { const t = ctx.tail(ch.at(-1)), h = ctx.head(ch[0]), v = sub(t, h); const q = add(h, add(v, scale(cross(lift, v), 0.05))); return q[1] > t[1] ? lift : scale(lift, -1); })();
      // a happy wag holds the tail a little up, an angry lash holds it high (a constant bend: the loop still closes)
      if (S.hold) ch.slice(0, Math.max(1, Math.ceil(n / 2))).forEach((b, i) => beats.push({ bone: b, rotate: rotAbout(upAx, (S.hold * a) / Math.ceil(n / 2)), at: 0, ...(i ? {} : { note: p.style === 'lash' ? 'held high: an angry tail' : 'held up: a happy tail' }) }));
      ch.forEach((b, i) => {
        beats.push({ bone: b, wiggle: { rotate: rotAbout(side, per(i)), hz, phase: -i * S.lag, fade: 0 }, at: [0, D], ...(i ? {} : { note: `a wave from root to tip (${S.lag} deg behind per bone)` }) });
        // up/down at twice the rate: the tip draws a figure-eight instead of a flat arc
        beats.push({ bone: b, wiggle: { rotate: rotAbout(upAx, (S.up / n) * a * (0.5 + i / Math.max(1, n - 1))), hz: loopHz(ctx, hz * 2), phase: -i * S.lag * 2 + 90, fade: 0 }, at: [0, D] });
        if (p.style === 'lash') beats.push({ bone: b, wiggle: { rotate: rotAbout(side, per(i) * 0.3), hz: loopHz(ctx, hz * 3), phase: -i * S.lag * 3, fade: 0 }, at: [0, D], ...(i ? {} : { note: 'a third harmonic: the snap at each end' }) });
      });
      const host = ctx.bone(ch[0]).parent;
      if (p.style === 'wag' && host && real(ctx, host)) beats.push({ bone: host, wiggle: { rotate: rotAbout(side, -4 * a), hz, phase: 180, fade: 0 }, at: [0, D], note: 'the hips wag too' });
      return ctx.beats(beats);
    },
  },

  slither: {
    summary: 'A snake (or eel, or worm) slithers in place: an S-wave runs from the head down the body to the tail, the tail swings widest, and the head stays pointed ahead. Loops (move the root for travel).',
    params: {
      chain: { type: 'string', desc: 'The first body bone, or a glob like "spine_*" (default: spine_1 / spine / body, then down the chain).' },
      waves: { type: 'number', default: 1.2, min: 0.3, desc: 'How many S-bends fit along the body.' },
      hz: { type: 'number', default: 0.8, min: 0.1, desc: 'Wave rate.' },
    },
    duration: 2.5,
    example: { op: 'gesture', kind: 'slither' },
    build(ctx, p) {
      const first = p.chain ?? needFound(ctx, 'chain', 'a body chain', ctx.find('spine_1', 'spine', 'body', 'seg_1'), ['spine_1', 'spine', 'body', 'seg_1']);
      const ch = chainsP(ctx, 'chain', first)[0], n = ch.length, a = p.amount;
      if (n < 3) throw new Error(`gesture slither: the chain from '${ch[0]}' is only ${n} bone(s) (${ch.join(', ')}); a slither needs a chain of 3+ (a serpent template, or add_chain). Name its first bone with the chain param.`);
      needLying(ctx, ch, 'a snake, an eel, a worm');
      const legs = limbKids(ctx, ch);
      if (legs.length) ctx.warn(`the body chain carries limbs (${legs.slice(0, 4).join(', ')}): they swing with the wave (a lizard); for a legged walk use a walk clip`);
      const hz = loopHz(ctx, p.hz * p.speed), lag = (360 * p.waves) / n, beats = [];
      // a curvature wave: per-bone swing a so the heading swings ~35 deg (a / (2 sin(lag/2)) is the heading amplitude)
      const per = (i) => 35 * 2 * Math.sin((lag * Math.PI) / 360) * a * (0.6 + 0.6 * (i / (n - 1)));
      ch.forEach((b, i) => beats.push({ bone: b, wiggle: { rotate: [0, per(i), 0], hz, phase: -i * lag, fade: 0 }, at: [0, ctx.D], ...(i ? {} : { note: 'an S-wave from the head to the tail' }) }));
      // the head looks ahead: counter its root's swing
      const head = ctx.find('head');
      if (head && ctx.bone(head).parent === ch[0]) beats.push({ bone: head, wiggle: { rotate: [0, per(0) * 0.9, 0], hz, phase: 180, fade: 0 }, at: [0, ctx.D], note: 'the head stays pointed ahead' });
      // the body lifts a touch where it bends hardest (a sidewinder hint): every other bone rises straight up and the
      // next one cancels it (moves along world Y commute with the yaw wave, so nothing else shifts); the lift runs
      // 0..max (one-sided), so the belly never dips into the floor
      const up = fleshRadius(ctx, ch[Math.floor(n / 2)]) * 0.28 * a;
      for (let i = 1; i + 1 < n; i += 2) {
        const ph = -i * lag * 2 - 90;
        [[i, 1], [i + 1, -1]].forEach(([k, m]) => {
          beats.push({ bone: ch[k], move: [0, up * m * 0.5, 0], at: 0 });
          beats.push({ bone: ch[k], wiggle: { move: [0, up * m * 0.5, 0], hz: loopHz(ctx, hz * 2), phase: ph, fade: 0 }, at: [0, ctx.D], ...(i === 1 && m === 1 ? { note: 'the bends lift a touch (never dipping into the floor)' } : {}) });
        });
      }
      return ctx.beats(beats);
    },
  },

  peristalsis: {
    summary: 'A worm (or caterpillar, or inchworm) crawls in place: a hump rises at the tail, rolls forward along the body and sets down at the head, the tail drawing in as it passes; the head lifts and probes at the end of each wave. Loops.',
    params: {
      chain: { type: 'string', desc: 'The first body bone (head end) or a glob like "spine_*" (default: spine_1 / spine / body / seg_1, then down the chain).' },
      every: { type: 'number', default: 1.6, min: 0.3, desc: 'Seconds per wave.' },
      height: { type: 'number', desc: 'Hump height in metres (default 9% of the body length x amount).' },
    },
    duration: (p) => p.every * 2,
    example: { op: 'gesture', kind: 'peristalsis' },
    build(ctx, p) {
      const first = p.chain ?? needFound(ctx, 'chain', 'a body chain', ctx.find('spine_1', 'seg_1', 'spine', 'body'), ['spine_1', 'seg_1', 'spine', 'body']);
      const ch = chainsP(ctx, 'chain', first)[0], n = ch.length;
      if (n < 4) throw new Error(`gesture peristalsis: the chain from '${ch[0]}' is only ${n} bone(s); a crawl needs 4+ bones in a row (a serpent template, or add_chain). Name its first bone with the chain param.`);
      needLying(ctx, ch, 'a worm, a caterpillar, a snake');
      const legs = limbKids(ctx, ch);
      if (legs.length) throw new Error(`gesture peristalsis: the body chain ${ch.slice(0, 4).join(' > ')} carries legs (${legs.slice(0, 4).join(', ')}); a worm crawl needs a legless lying body (a serpent / worm rig). Name such a chain with the chain param.`);
      const Ls = ch.map((b) => ctx.length(b)), s0 = []; let acc = 0; for (const L of Ls) { s0.push(acc); acc += L; }
      const total = acc, H = p.height ?? total * 0.09 * p.amount, W = Math.max(total * 0.2, (H * Math.PI) / 1.6); // a big hump widens (slope <= 0.8)
      // the hump travels from the tail end toward the head end (s = 0 is the chain's first bone, the head end)
      const C = cyc(ctx, p, p.every), fps = Math.max(24, ctx.state.settings?.fps ?? 30);
      const bump = (x) => (Math.abs(x) >= 1 ? 0 : (1 + Math.cos(Math.PI * x)) / 2);
      const hAt = (s, u) => { const c = total + W - (total + 2 * W) * u; return H * bump((s - c) / W); };
      const axes = ch.map((b) => { const d = ctx.dir(b); const a = cross(d, UP); return len(a) < 1e-3 ? [1, 0, 0] : norm(a); });
      const head = ctx.find('head'), headKid = head && ctx.bone(head).parent === ch[0] ? head : null;
      const hAx = headKid ? norm(cross(ctx.dir(headKid), UP)) : null;
      const beats = [];
      const N = Math.max(8, Math.round(C.P * fps));
      for (let i = 0; i < C.n; i++) for (let f = 0; f <= N; f++) {
        if (i > 0 && f === 0) continue;
        const u = f / N, t = C.S(i, u * p.every);
        // the chain hangs from its first bone, so lift that by the hump's height there: the body never sinks
        beats.push({ bone: ch[0], move: [0, hAt(0, u), 0], at: f === 0 ? 0 : [C.S(i, ((f - 1) / N) * p.every), t], ease: 'linear' });
        let prev = 0;
        ch.forEach((b, j) => {
          const phi = Math.asin(clamp((hAt(s0[j] + Ls[j], u) - hAt(s0[j], u)) / Ls[j], -1, 1)) * (180 / Math.PI); // asin: each joint lands exactly at the hump height
          const loc = phi - prev; prev = phi;
          beats.push({ bone: b, rotate: rotAbout(axes[j], loc), at: f === 0 ? 0 : [C.S(i, ((f - 1) / N) * p.every), t], ease: 'linear' });
        });
        if (headKid) {
          // keep the head level against its root's tilt, and lift it to probe as the wave reaches the front
          const phi0 = Math.asin(clamp((hAt(Ls[0], u) - hAt(0, u)) / Ls[0], -1, 1)) * (180 / Math.PI);
          const probe = 14 * p.amount * Math.sin(Math.PI * clamp((u - 0.72) / 0.28, 0, 1)) ** 2;
          beats.push({ bone: headKid, rotate: rotAbout(hAx, -phi0 * 0.85 + probe), at: f === 0 ? 0 : [C.S(i, ((f - 1) / N) * p.every), t], ease: 'linear' });
        }
      }
      ctx.note(`a ${(H * 100).toFixed(1)} cm hump rolls from the tail to the head every ${C.P.toFixed(2)} s`);
      return ctx.beats(beats);
    },
  },

  tentacle_curl: {
    summary: 'Tentacles curl: after a little wind-up, a curl rolls from the root to the tip until the arm is a spiral, holds with a little writhe, and unrolls (root first, like a party blower) with a springy settle. Several arms ripple one after another. On an octopus standing on its arms, every other arm curls and the rest hold it up. Loops.',
    params: {
      chains: { type: 'strings', desc: 'First bones or globs of the arms (default: the arm*_1.* / tentacle*_1 / tail_1 chains; on a body standing on 6+ arms, every other one; chains:"arm*" curls them all).' },
      curl: { type: 'number', min: 30, desc: 'Total curl along an arm in degrees (360 = a full loop; default 300, less on short arms: 42 per bone; an arm standing on the floor: 27 per bone, 42% of it lifting the arm, the rest curling the tip).' },
      dir: { type: 'enum', enum: ['up', 'down'], desc: 'Curl the tips up and back over (up, the default for a free arm) or under (down). An arm standing on the floor always lifts first; its tip curls under, away from the body, unless dir is up.' },
    },
    duration: 3.2,
    example: { op: 'gesture', kind: 'tentacle_curl', chains: ['arm1_1.L', 'arm1_1.R'] },
    build(ctx, p) {
      let chains = armChains(ctx, p);
      // an arm lying on the floor (an octopus stands on them)
      const fl = ctx.floor, tol = Math.max(0.02, 0.08 * ctx.size);
      const grounded = (ch) => { const d = norm(sub(ctx.tail(ch.at(-1)), ctx.head(ch[0]))); return Math.abs(d[1]) < 0.6 && Math.min(...ch.map((b) => Math.min(ctx.head(b)[1], ctx.tail(b)[1]))) < fl + tol; };
      if (!p.chains?.length && chains.length >= 6 && chains.filter(grounded).length * 2 >= chains.length) {
        // curl every other arm round each side, so the rest keep it standing. The arms nearest the face stay planted (a
        // raised front arm crossed the face and eyes), then every other one going back round each side.
        const c0 = scale(chains.reduce((s, ch) => add(s, ctx.head(ch[0])), [0, 0, 0]), 1 / chains.length);
        const fwd = faceDir(ctx, c0), rt = [fwd[2], 0, -fwd[0]];
        const ang = (ch) => { const v = sub(ctx.tail(ch[0]), c0); return Math.atan2(dot(v, rt), dot(v, fwd)); };
        const pick = new Set();
        for (const sgn of [1, -1]) {
          const side = chains.filter((ch) => (sgn > 0 ? ang(ch) > 1e-3 : ang(ch) < -1e-3)).sort((x, y) => Math.abs(ang(x)) - Math.abs(ang(y)));
          side.forEach((ch, i) => { if (i % 2 === 1) pick.add(ch); });
        }
        chains = chains.filter((ch) => pick.has(ch));
        ctx.note(`curling ${chains.length} arms (${chains.map((c) => c[0]).join(', ')}): every other one round each side, starting behind the front arms (they stay planted clear of the face), so the rest hold it up; chains:"arm*" curls them all`);
      }
      const C = cyc(ctx, p, 3.2), beats = [], m = chains.length;
      chains.forEach((ch, c) => {
        const n = ch.length, down = grounded(ch);
        // Each joint's turn about the curl axis (+ = the tip up and back over the root).
        // A free arm (hanging, a tail) curls one way: a short arm evenly, a long one tighter at the tip.
        // An arm STANDING on the floor curls up and over in a gentle arc (25 deg a joint: at 42 a joint, six bones
        // made hard-elbowed hooks whose tips pressed into the top of the mantle); dir:'down' lifts it from the root
        // and curls the tip under, away from the body (an S, the tip turns up to ~42 deg).
        let turns;
        if (down && p.dir !== 'down') {
          // up and over in one smooth arc, ~25 deg a joint (tighter toward the tip), so the tip ends above the arm's
          // own root region, short of the mantle (it used to curl 42 deg a joint, hooking back into the mantle top)
          const total = (p.curl ?? Math.min(300, 25 * n)) * p.amount, per = total / n;
          turns = Array.from({ length: n }, (_, j) => per * (0.85 + 0.3 * (j / Math.max(1, n - 1))));
        } else if (down) {
          const total = (p.curl ?? Math.min(300, 27 * n)) * p.amount, tip = -1;
          const nl = Math.max(1, Math.round(n * 0.45)), lw = Array.from({ length: nl }, (_, j) => nl - j), cw = Array.from({ length: n - nl }, (_, j) => j + 2);
          const ls = lw.reduce((s, v) => s + v, 0), cs = cw.reduce((s, v) => s + v, 0) || 1;
          turns = [...lw.map((v) => (total * 0.42 * v) / ls), ...cw.map((v) => (tip * total * 0.58 * v) / cs)];
        } else {
          const total = p.curl ?? Math.min(300, 42 * n), per = (total * p.amount) / n, sgn = p.dir === 'down' ? -1 : 1;
          turns = Array.from({ length: n }, (_, j) => { const f = j / Math.max(1, n - 1); return sgn * per * (n < 8 ? 0.8 + 0.4 * f : 0.55 + 0.9 * f); });
        }
        const ax = curlAxis(ctx, ch), mean = turns.reduce((s, v) => s + Math.abs(v), 0) / n, sCurl = down && p.dir === 'down';
        const off = (m > 1 ? (c / m) * 0.5 : 0) + 0.05 * ctx.rand(`c${c}`);
        // the wind-up: a little uncurl, or for an arm lying on the floor (it cannot go down) a small sideways draw back
        const side = down ? rotAbout(UP, (c % 2 ? 1 : -1) * mean * 0.35) : rotAbout(ax, -turns[0] * 0.25);
        for (let i = 0; i < C.n; i++) {
          const S = (x) => C.S(i, Array.isArray(x) ? x.map((v) => Math.min(3.2, v + off * 0.6)) : Math.min(3.2, x + off * 0.6));
          ch.forEach((b, j) => {
            const tw = turns[j];
            const t0 = 0.3 + j * (0.9 / n), t1 = t0 + 0.55;
            if (j === 0) beats.push({ bone: b, rotate: side, at: S([0.02, 0.3]), note: down ? 'anticipation: the arm draws back a little along the floor' : 'anticipation: a little uncurl first' });
            beats.push({ bone: b, rotate: rotAbout(ax, tw), at: S([t0, t1]), ...(j === 0 ? { note: sCurl ? 'the arm lifts from the root and its tip curls under, root to tip' : 'the curl rolls root to tip' } : {}) });
            beats.push({ bone: b, wiggle: { rotate: rotAbout(ax, tw * 0.08), hz: C.hz(2.2), phase: -j * 50 }, at: S([t1, 2.0]) });
            if (down) {
              // the overshoot cannot go down: it lands a hair high, bounces once and settles. An S-curl (dir down)
              // uncurls its tip first, then lays the arm down (root last), so the curled-under tip never swings into
              // the floor; an arc unrolls root first, like a party blower.
              const u0 = 2.0 + (sCurl ? n - 1 - j : j) * (0.5 / n), u2 = Math.min(3.0, u0 + 0.42);
              beats.push({ bone: b, rotate: rotAbout(ax, Math.abs(tw) * 0.05), at: S([u0, u2]), ease: 'out', ...(j === 0 ? { note: sCurl ? 'the tip uncurls, then the arm lays itself down on the floor' : 'unrolls root first and lands on the floor' } : {}) });
              beats.push({ bone: b, rotate: [0, 0, 0], at: S([u2, Math.min(3.15, u2 + 0.14)]), ...(j === 0 ? { note: 'a little bounce and settle' } : {}) });
            } else {
              const u0 = 2.0 + j * (0.5 / n), u1 = u0 + 0.5;
              beats.push({ bone: b, rotate: [0, 0, 0], at: S([u0, Math.min(3.1, u1)]), ease: 'snap', ...(j === 0 ? { note: 'unrolls root first, overshoots a hair and settles' } : {}) });
            }
          });
        }
      });
      return ctx.beats(beats);
    },
  },

  unfurl: {
    summary: 'A curled thing unrolls: a fern fiddlehead, a tongue, a party blower, a frond, a tail. It starts wound into a spiral, then unrolls from the root to the tip with a springy overshoot and settles straight. One-shot.',
    params: {
      chains: { type: 'strings', desc: 'First bones or globs (default: frond*_1 / fern* / stem* / arm*_1.* / tail_1 chains).' },
      curl: { type: 'number', default: 420, min: 30, desc: 'How wound it starts, in degrees along the chain (tightest at the tip).' },
      dir: { type: 'enum', enum: ['up', 'down'], default: 'down', desc: 'Which way it is wound: down (a fiddlehead, tip tucked in under) or up.' },
    },
    duration: 2.2,
    loop: false,
    endsAway: () => true,
    example: { op: 'gesture', kind: 'unfurl', chains: ['frond_1'] },
    build(ctx, p) {
      const chains = armChains(ctx, p, ['frond*_1', 'frond_1', 'fern*_1', 'stem_1', 'stem*_1']);
      const k = ctx.D / 2.2, beats = [];
      chains.forEach((ch, c) => {
        const n = ch.length, per = (p.curl * p.amount) / n, sgn = p.dir === 'up' ? 1 : -1;
        const ax = curlAxis(ctx, ch).map((v) => v * sgn), off = c * 0.12;
        ch.forEach((b, j) => {
          const w = 0.1 + 2 * (j / Math.max(1, n - 1)) ** 1.5; // the base stays nearly upright, the tip is wound tight
          beats.push({ bone: b, rotate: rotAbout(ax, per * w), at: 0, ...(j === 0 ? { note: 'wound up' } : {}) });
          beats.push({ bone: b, wiggle: { rotate: rotAbout(ax, per * 0.05), hz: 3 / k }, at: [0.05 * k, (0.35 + off) * k] });
          const t0 = (0.35 + off + j * (0.95 / n)) * k, t1 = Math.min(ctx.D, t0 + 0.5 * k);
          beats.push({ bone: b, rotate: [0, 0, 0], at: [t0, t1], ease: 'snap', ...(j === 0 ? { note: 'unrolls root to tip, each bone overshooting a hair' } : {}) });
          beats.push({ bone: b, wiggle: { rotate: rotAbout(ax, -per * 0.07 * w), hz: 3.5 / k, decay: 3 / k }, at: [t1, ctx.D] });
        });
      });
      return ctx.beats(beats);
    },
  },

  // ================================================================ plants and fungi
  sway: {
    summary: 'A plant in the wind: the stem leans a little downwind and sways on an organic, never-repeating-looking rhythm (layered whole-loop waves) that runs up the stem, leaves flutter, and once a loop a gust bends it further and it springs back past upright. Loops.',
    params: {
      stems: { type: 'strings', desc: 'First stem bones or globs (default: stem* / stalk* / trunk* / frond* chains, else the chain up from the root).' },
      leaves: { type: 'strings', desc: 'Leaf bones or globs to flutter (default: leaf* / petal* / frond* / blade* bones that are not stems).' },
      wind: { type: 'vec3', default: [1, 0, 0], desc: 'Wind direction (horizontal; the stem leans and gusts this way).' },
      gust: { type: 'bool', default: true, desc: 'A stronger gust once per loop.' },
    },
    duration: 4,
    example: { op: 'gesture', kind: 'sway', wind: [1, 0, 0.3] },
    build(ctx, p) {
      const stems = p.stems?.length ? chainsP(ctx, 'stems', p.stems) : stemChains(ctx);
      const inStem = new Set(stems.flat());
      const leafList = p.leaves?.length ? p.leaves.flatMap((g) => (/[*?]/.test(g) ? ctx.findAll(g) : [boneP(ctx, 'leaves', g)])).filter((n) => real(ctx, n))
        : realBones(ctx).filter((n) => /leaf|petal|frond|blade|needle/i.test(n) && !inStem.has(n));
      let w = [p.wind[0], 0, p.wind[2]];
      if (len(w) < 1e-6) throw new Error('gesture sway.wind: give a horizontal direction, e.g. [1,0,0]');
      w = norm(w);
      const a = p.amount, D = ctx.D, beats = [], s = p.speed;
      const H = [loopHz(ctx, 0.31 * s), loopHz(ctx, 0.73 * s), loopHz(ctx, 1.63 * s)], AMP = [1, 0.45, 0.2];
      const g0 = D * 0.4, g1 = g0 + Math.min(0.5, D * 0.12), g2 = Math.min(D - 0.02, g1 + Math.min(1.3, D * 0.35));
      stems.forEach((ch, c) => {
        const n = ch.length;
        const along = norm(sub(ctx.tail(ch.at(-1)), ctx.head(ch[0])));
        let ax = cross(along, w); if (len(ax) < 1e-3) ax = cross(UP, w);
        ax = norm(ax); // +deg tips the stem downwind ((along x wind) x along = wind)
        const crossAx = norm(cross(ax, along)); // twist-free side sway axis (across the wind)
        ch.forEach((b, i) => {
          const f = 0.35 + 0.65 * (i / Math.max(1, n - 1)), per = (a * f * 14) / n, lag = i * 22 + c * 37;
          beats.push({ bone: b, rotate: rotAbout(ax, per * 0.5), at: 0, ...(i ? {} : { note: 'leans a little downwind' }) });
          H.forEach((hz, k) => beats.push({ bone: b, wiggle: { rotate: rotAbout(ax, per * AMP[k]), hz, phase: -lag * (k + 1) + 47 * k + 90 * c, fade: 0 }, at: [0, D], ...(i || k ? {} : { note: 'sways: three whole-loop waves (slow, medium, quick) running up the stem' }) }));
          beats.push({ bone: b, wiggle: { rotate: rotAbout(crossAx, per * 0.35), hz: H[1], phase: -lag + 120, fade: 0 }, at: [0, D] });
          if (p.gust) {
            beats.push({ bone: b, rotate: rotAbout(ax, per * 0.5 + per * 1.6 * f), at: [g0 + i * 0.03, g1 + i * 0.03], ease: 'out', ...(i ? {} : { note: 'a gust bends it further' }) });
            beats.push({ bone: b, rotate: rotAbout(ax, per * 0.5), at: [g1 + i * 0.03, Math.min(D - 0.01, g2 + i * 0.03)], ease: 'snap', ...(i ? {} : { note: 'springs back past upright and settles' }) });
          }
        });
      });
      leafList.forEach((l, j) => {
        const d = ctx.dir(l); let ax = cross(d, UP); if (len(ax) < 1e-3) ax = cross(d, [0, 0, 1]);
        ax = norm(ax);
        beats.push({ bone: l, wiggle: { rotate: rotAbout(ax, 7 * a), hz: loopHz(ctx, (3.3 + 0.7 * ((j * 7) % 3)) * s), phase: j * 71, fade: 0 }, at: [0, D], ...(j ? {} : { note: 'leaves flutter' }) });
        beats.push({ bone: l, wiggle: { rotate: rotAbout(d, 5 * a), hz: loopHz(ctx, (2.1 + 0.4 * (j % 4)) * s), phase: j * 113, fade: 0 }, at: [0, D] });
        if (p.gust) beats.push({ bone: l, wiggle: { rotate: rotAbout(ax, 14 * a), hz: 7 * s, phase: j * 50, noise: true }, at: [g0, g2] });
      });
      return ctx.beats(beats);
    },
  },

  bloom: {
    summary: 'A flower blooms: the closed bud swells and trembles, then the petals open one after another, each overshooting a little and settling, the flower head lifts, and the middle pops up. mode close folds it shut for the night; cycle opens, holds and closes in a loop.',
    params: {
      petals: { type: 'strings', desc: 'Petal bones or globs (default: petal* bones). Model them OPEN; the bud is worked out.' },
      mode: { type: 'enum', enum: ['open', 'close', 'cycle'], default: 'open', desc: 'open (one-shot, from a bud), close (one-shot, folds shut), cycle (loop: open, hold, close).' },
    },
    duration: (p) => ({ open: 2.6, close: 2.0, cycle: 6 }[p.mode]),
    loop: false,
    endsAway: (p) => p.mode !== 'cycle',
    example: { op: 'gesture', kind: 'bloom' },
    build(ctx, p) {
      const globs = p.petals?.length ? p.petals : ['petal*'];
      const petals = globs.flatMap((g) => (/[*?]/.test(g) ? ctx.findAll(g) : [boneP(ctx, 'petals', g)])).filter((n) => real(ctx, n));
      if (petals.length < 2) {
        const none = globs.filter((g) => /[*?]/.test(g) && !ctx.findAll(g).length);
        throw new Error(`gesture bloom: needs 2+ petal bones (looked for ${globs.join(', ')}; found ${petals.length}${none.length ? `; ${none.join(', ')} matched nothing` : ''}); this rig has ${rigList(ctx)}. Name them with the petals param, e.g. petals:["leaf_*"]. Model the petals open.`);
      }
      const head = ctx.bone(petals[0]).parent && petals.every((x) => ctx.bone(x).parent === ctx.bone(petals[0]).parent) ? ctx.bone(petals[0]).parent : null;
      // the flower's axis: the mean petal direction (open petals splay round it), else up
      let U = norm(petals.reduce((s, x) => add(s, ctx.dir(x)), [0, 0, 0]));
      if (!(len(U) > 0.5)) U = head ? ctx.dir(head) : UP;
      const closed = petals.map((x) => { const d = ctx.dir(x), k = cross(d, U), ang = Math.acos(clamp(dot(d, U), -1, 1)) * (180 / Math.PI); return len(k) < 1e-4 ? [0, 0, 0] : rotAbout(norm(k), ang * 0.97); });
      const open = (x, j) => { const d = ctx.dir(x), k = cross(d, U); return len(k) < 1e-4 ? [0, 0, 0] : norm(k); };
      const mid = realBones(ctx).filter((n) => /stamen|pistil|center|centre|pollen|eye_of/i.test(n) && isLeaf(ctx, n));
      const stem = head ? ctx.bone(head).parent : null;
      const liftAx = head ? liftAxis(ctx, head) : null;
      const beats = [], a = p.amount, D = ctx.D;
      const order = petals.map((x, j) => j).sort((i, j) => ((i % 2) - (j % 2)) || i - j); // every other petal first: the outer ring
      const openAt = (T0, span) => {
        order.forEach((j, r) => {
          const x = petals[j], t0 = T0 + r * (span * 0.45 / petals.length), t1 = Math.min(D, t0 + span * 0.55);
          beats.push({ bone: x, rotate: rotAbout(open(x, j), -8 * a), at: [t0, t1], ease: 'snap', ...(r ? {} : { note: 'petals open one after another, a little past open' }) });
          beats.push({ bone: x, rotate: [0, 0, 0], at: [t1, Math.min(D, t1 + span * 0.3)], ...(r ? {} : { note: 'and settle' }) });
        });
        for (const m of mid) { beats.push({ bone: m, scale: 1.25, at: [T0 + span * 0.4, T0 + span * 0.6], ease: 'out', note: 'the middle pops' }); beats.push({ bone: m, scale: 1, at: [T0 + span * 0.6, Math.min(D, T0 + span)], ease: 'snap' }); }
        if (head && real(ctx, head)) { beats.push({ bone: head, rotate: rotAbout(liftAx, 6 * a), at: [T0, T0 + span * 0.5], note: 'the head lifts to the light' }); beats.push({ bone: head, rotate: [0, 0, 0], at: [T0 + span * 0.5, Math.min(D, T0 + span)], ease: 'snap' }); }
      };
      const closeAt = (T0, span, ease = 'smooth') => {
        petals.forEach((x, j) => beats.push({ bone: x, rotate: closed[j], at: [T0 + j * (span * 0.25 / petals.length), T0 + span], ease, ...(j ? {} : { note: 'the petals fold shut' }) }));
        for (const m of mid) beats.push({ bone: m, scale: 0.6, at: [T0, T0 + span * 0.6] });
        if (head && real(ctx, head)) { beats.push({ bone: head, rotate: rotAbout(liftAx, -5 * a), at: [T0, T0 + span] }); }
      };
      const bud = (T0, T1) => petals.forEach((x, j) => beats.push({ bone: x, wiggle: { rotate: rotAbout(open(x, j), 3 * a), hz: 6, noise: true }, at: [T0, T1], ...(j ? {} : { note: 'the bud swells and trembles' }) }));
      if (p.mode === 'open') {
        petals.forEach((x, j) => beats.push({ bone: x, rotate: closed[j], at: 0, ...(j ? {} : { note: 'a closed bud' }) }));
        for (const m of mid) beats.push({ bone: m, scale: 0.6, at: 0 });
        if (head && real(ctx, head)) beats.push({ bone: head, rotate: rotAbout(liftAx, -5 * a), at: 0 });
        bud(0.05 * D, 0.32 * D);
        openAt(0.3 * D, 0.7 * D);
      } else if (p.mode === 'close') {
        closeAt(0.05 * D, 0.8 * D, 'smooth');
      } else {
        // cycle: closed at the loop point; open, hold, close
        petals.forEach((x, j) => beats.push({ bone: x, rotate: closed[j], at: 0 }));
        for (const m of mid) beats.push({ bone: m, scale: 0.6, at: 0 });
        if (head && real(ctx, head)) beats.push({ bone: head, rotate: rotAbout(liftAx, -5 * a), at: 0 });
        bud(0.02 * D, 0.14 * D);
        openAt(0.12 * D, 0.3 * D);
        closeAt(0.66 * D, 0.3 * D);
      }
      if (stem && real(ctx, stem) && p.mode !== 'close') beats.push({ bone: stem, wiggle: { rotate: rotAbout(liftAx || [1, 0, 0], 2 * a), hz: 2.5, decay: 3 }, at: [p.mode === 'open' ? 0.35 * D : 0.15 * D, p.mode === 'open' ? D : 0.5 * D] });
      return ctx.beats(beats, p.mode === 'cycle' ? { loop: p.loop ?? true } : {});
    },
  },

  spore_puff: {
    summary: 'A mushroom puffs spores: the cap squashes down slowly (the wind-up), then POOF - it springs up, a cloud of spores bursts out of the top and drifts up and away, growing and thinning, while the cap wobbles and the stem rocks. Loops.',
    params: {
      cap: { type: 'string', desc: 'The cap leaf bone (default: cap / *cap* / head / the top leaf).' },
      count: { type: 'number', default: 56, min: 1, max: 120, desc: 'Spores per puff (a dusty cloud of small motes).' },
      every: { type: 'number', default: 2.6, min: 1.2, desc: 'Seconds per puff (fitted so the loop is seamless).' },
      color: { type: 'color', default: '#e6d77a', desc: 'Spore colour (try #b8f070 for toxic, #c9a0ff for magic).' },
      size: { type: 'number', desc: 'Spore radius in metres (default 5% of the cap radius, each spore 0.6-1.4x of it: dust, not balls).' },
    },
    duration: (p) => p.every,
    example: { op: 'gesture', kind: 'spore_puff', color: '#b8f070' },
    build(ctx, p) {
      const cap = p.cap ? boneP(ctx, 'cap', p.cap) : needFound(ctx, 'cap', 'a mushroom cap leaf bone', [ctx.find('cap', '*cap*', 'head')].find((n) => n && isLeaf(ctx, n)), ['cap', '*cap*', 'head (a leaf)']);
      if (!p.cap && !/cap/i.test(cap)) ctx.warn(`no cap bone, so the spores puff from the '${cap}' bone (a mushroom-headed creature?); name a mushroom cap with the cap param`);
      if (!isLeaf(ctx, cap)) throw new Error(`gesture spore_puff.cap: '${cap}' has child bones (${ctx.children(cap).slice(0, 4).join(', ')}), and the cap squashes, so it must be a leaf bone`);
      const C = cyc(ctx, p, p.every), a = p.amount, K = 10, beats = [];
      const capR = fleshRadius(ctx, cap), base = ctx.head(cap), capH = ctx.length(cap);
      const rs = p.size ?? capR * 0.05, stem = ctx.bone(cap).parent && real(ctx, ctx.bone(cap).parent) ? ctx.bone(cap).parent : null;
      const rock = stem ? curlAxis(ctx, [stem]) : null;
      // a mote's life, and how long the burst keeps coming (both fit inside one puff)
      const life = clamp(p.every - 1.0, 0.4, 1.9), stagger = clamp(p.every - 0.62 - life, 0, 0.24), sp1 = Math.min(0.5, life * 0.6);
      // spores: built tiny (1/K) inside the cap, so they are hidden at bind and in other clips. Small and many (they
      // were 18 balls an eighth of the cap wide: tennis balls, grapes), low-poly is fine at this size.
      const hidden = add(base, [0, capH * 0.35, 0]);
      const spores = [];
      for (let j = 0; j < p.count; j++) {
        const sp = fxInside(ctx, 'spore', { parent: null, at: hidden, dir: UP, length: rs / K });
        ctx.part(sp, { name: 'spore', kind: 'sphere', center: hidden, radius: rs / K, segments: 8, color: p.color, material: 'matte' });
        spores.push(sp);
      }
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x), poof = 0.55;
        beats.push({ bone: cap, scale: vol(1 - 0.22 * Math.min(1.5, a)), at: S([0.02, poof]), ease: 'in', ...(i ? {} : { note: 'wind-up: the cap squashes down' }) });
        beats.push({ bone: cap, scale: vol(1 + 0.2 * Math.min(1.5, a)), at: S([poof, poof + 0.07]), ease: 'out', ...(i ? {} : { note: 'POOF' }) });
        beats.push({ bone: cap, back: true, at: S([poof + 0.07, poof + 0.45]), ease: 'snap' });
        beats.push({ bone: cap, wiggle: { scale: [0.05 * a, -0.08 * a, 0.05 * a], hz: C.hz(7), decay: 5 / C.k }, at: S([poof + 0.1, Math.min(p.every, poof + 1.2)]) });
        if (stem) {
          beats.push({ bone: stem, rotate: rotAbout(rock, -2.5 * a), at: S([0.1, poof]) });
          beats.push({ bone: stem, wiggle: { rotate: rotAbout(rock, 4 * a), hz: C.hz(2.6), decay: 3 / C.k }, at: S([poof, Math.min(p.every, poof + 1.4)]), ...(i ? {} : { note: 'the stem rocks' }) });
          beats.push({ bone: stem, rotate: [0, 0, 0], at: S([poof, poof + 0.2]) });
        }
        spores.forEach((sp, j) => {
          // golden-angle spread round the cap, elevations from a low ring to straight up, so the cloud is full
          const key = `${j}`, ang = j * 2.39996 + ctx.rand(`a${key}`) * 0.4, el = 0.25 + 1.2 * Math.abs(ctx.rand(`e${key}`));
          const out = [Math.cos(ang) * Math.cos(el), Math.sin(el), Math.sin(ang) * Math.cos(el)];
          const start = { at: `${cap}.head`, offset: add([0, capH * 0.55, 0], scale([out[0], 0, out[2]], capR * 0.5 * Math.abs(ctx.rand(`o${key}`)))) };
          // the burst keeps coming for a quarter second and billows out for half a second, so the POOF spans frames
          const t0 = poof + 0.02 + stagger * Math.abs(ctx.rand(`t${key}`)) ** 1.5, t2 = t0 + life;
          const reach = (0.7 + 1.3 * Math.abs(ctx.rand(`r${key}`))) * capR * Math.sqrt(a);
          // each mote thins out at its own time: the cloud rises, spreads and gets sparser, not one hold then a blink
          const f0 = 0.15 + 0.45 * Math.abs(ctx.rand(`f${key}`));
          beats.push({ bone: sp, scale: K * 0.5, at: S(t0), ...(i || j ? {} : { note: 'a cloud of spores bursts out of the top' }) });
          beats.push({ bone: sp, reach: start, at: S([t0, t0]) });
          beats.push({ bone: sp, by: scale(out, reach), at: S([t0, t0 + sp1]), ease: 'out' });
          beats.push({ bone: sp, by: [out[0] * capR * 0.8, capR * (1.4 + 1.4 * Math.abs(ctx.rand(`u${key}`))), out[2] * capR * 0.8], at: S([t0 + sp1, t2]), ease: 'smooth', ...(i || j ? {} : { note: 'drifts up and away, spreading' }) });
          beats.push({ bone: sp, wiggle: { move: [capR * 0.14, capR * 0.07, capR * 0.14], hz: C.hz(1.3), noise: true }, at: S([t0 + Math.min(0.1, life * 0.3), t2]) });
          beats.push({ bone: sp, scale: K * (0.6 + 0.8 * Math.abs(ctx.rand(`s${key}`))), at: S([t0, t0 + life * 0.2]), ease: 'out' });
          beats.push({ bone: sp, scale: 0, at: S([t0 + life * f0, t2]), ease: 'smooth', ...(i || j ? {} : { note: 'thins out' }) });
          beats.push({ bone: sp, move: [0, 0, 0], at: S(Math.min(p.every - 0.01, t2 + 0.01)) });
          beats.push({ bone: sp, scale: 1, at: S(Math.min(p.every - 0.01, t2 + 0.01)), ...(i || j ? {} : { note: 'back inside the cap, unseen' }) });
        });
      }
      return ctx.beats(beats);
    },
  },

  // ================================================================ mouths and throats
  gulp: {
    summary: 'A big swallow: the head tips back and the jaw opens, it snaps shut, and a lump slides down the throat (a bird\'s neck, a human throat, a snake\'s body for an egg), the neck rippling as it passes, until it sinks into the body; then a satisfied little settle. One-shot.',
    params: {
      chain: { type: 'strings', desc: 'The bones the lump travels down, mouth end first (default: the neck bones under the head; a snake: 60% of the body).' },
      size: { type: 'number', desc: 'Lump radius in metres (default: 0.72 x the neck flesh radius at the front of an upright throat; 1.35 x, all round, for a lying body).' },
      color: { type: 'color', desc: 'Lump colour (default: the neck flesh colour).' },
    },
    duration: 2.6,
    loop: false,
    example: { op: 'gesture', kind: 'gulp' },
    build(ctx, p) {
      const head = ctx.find('head');
      let path;
      if (p.chain?.length) path = p.chain.flatMap((g) => (/[*?]/.test(g) ? ctx.findAll(g).filter((n) => real(ctx, n)) : [boneP(ctx, 'chain', g)]));
      else {
        if (!head) throw new Error(`gesture gulp: needs a head (looked for head, skull) with a neck under it, or a chain param (the bones the lump goes down, mouth end first); this rig has ${rigList(ctx)}`);
        const anc = []; for (const n of ancestors(ctx, head)) { if (/neck|throat/i.test(n)) anc.push(n); else break; }
        if (anc.length) path = anc;
        else {
          const par = ctx.bone(head).parent;
          if (!par) throw new Error(`gesture gulp: the head '${head}' has no neck or body under it; give the chain param (bones the lump goes down, mouth end first)`);
          const body = chainFrom(ctx, par);
          path = body.length >= 4 ? body.slice(0, Math.max(2, Math.ceil(body.length * 0.6))) : body;
        }
      }
      if (!path.length) throw new Error('gesture gulp.chain: no bones');
      const mouth = head ? ctx.point(`${head}@0.6`) : ctx.head(path[0]);
      // walk each bone from the end nearer the mouth: point refs along the throat
      const neckR = Math.max(...path.map((b) => fleshRadius(ctx, b)));
      // a thick neck under a small head (a bird: neck ~ head width) swallows something big: a bigger lump that stands
      // further out (it was a tiny bump on the bird); a person's throat keeps an Adam's-apple-sized one
      const thick = head && neckR > 0.75 * fleshRadius(ctx, head);
      const pts = [];
      let from = mouth;
      for (const b of path) {
        const hd = ctx.head(b), tl = ctx.tail(b), rev = len(sub(tl, from)) < len(sub(hd, from));
        // an upright throat bulges at the FRONT (an Adam's-apple gulp); a lying body (a snake) all round
        const up = Math.abs(ctx.dir(b)[1]) > 0.6, fr = fleshRadius(ctx, b);
        for (const f of [0.2, 0.55, 0.9]) pts.push(up ? { at: `${b}@${(rev ? 1 - f : f).toFixed(2)}`, offset: [0, 0, fr * (thick ? 0.62 : 0.6)] } : `${b}@${(rev ? 1 - f : f).toFixed(2)}`);
        from = rev ? hd : tl;
      }
      const upright = path.filter((b) => Math.abs(ctx.dir(b)[1]) > 0.6).length > path.length / 2;
      const r = p.size ?? neckR * (upright ? (thick ? 1.0 : 0.72) : 1.35), look = fleshOf(ctx, path), K = 10;
      const lump = fxInside(ctx, 'gulp_lump', { parent: null, at: mouth, dir: UP, length: r / K });
      // (64 segments: rigid parts are flat-shaded, so a coarse sphere showed its facets)
      ctx.part(lump, { name: 'gulp_lump', kind: 'sphere', center: mouth, radius: r / K, segments: 64, color: p.color ?? look.color, material: look.material });
      const k = ctx.D / 2.6, T = (x) => clamp(x * k, 0, ctx.D), beats = [], a = p.amount;
      const jaw = ctx.find('jaw');
      const tipAx = head ? liftAxis(ctx, head) : null;
      // the neck bones the lump goes down (not a snake's body) stretch the throat up with the head
      const necks = path.filter((b) => b !== head && /neck|throat/i.test(b) && real(ctx, b));
      if (head) {
        // the head tips back well past what a still can miss, gulps forward, and STAYS tipped up while the lump goes
        // down (a bird swallowing), then settles
        beats.push({ bone: head, rotate: rotAbout(tipAx, 24 * a), at: [T(0.05), T(0.4)], note: 'head tips back' });
        beats.push({ bone: head, rotate: rotAbout(tipAx, -4 * a), at: [T(0.4), T(0.55)], ease: 'snap', note: 'GULP' });
        beats.push({ bone: head, rotate: rotAbout(tipAx, 11 * a), at: [T(0.55), T(0.9)], note: 'stays tipped up while it swallows' });
        beats.push({ bone: head, rotate: [0, 0, 0], at: [T(1.8), T(2.45)], ease: 'snap' });
        necks.forEach((b, j) => {
          beats.push({ bone: b, rotate: rotAbout(liftAxis(ctx, b), 7 * a), at: [T(0.05 + j * 0.04), T(0.45)], ...(j ? {} : { note: 'the neck stretches up' }) });
          beats.push({ bone: b, rotate: [0, 0, 0], at: [T(1.7 + j * 0.05), T(2.4)] });
        });
      }
      if (jaw && jaw !== head && real(ctx, jaw)) {
        // a quick, wide-open mouth: a small gap on a beak read as a jagged crack
        beats.push({ bone: jaw, rotate: rotAbout(curlAxis(ctx, [jaw]), -(thick ? 30 : 20) * a), at: [T(0.12), T(0.32)], ease: 'out', note: 'jaw opens' });
        beats.push({ bone: jaw, rotate: [0, 0, 0], at: [T(0.36), T(0.44)], ease: 'snap', note: 'snaps shut' });
      }
      // the lump: appears in the throat, slides down the points, sinks into the body
      const t0 = 0.45, t1 = 1.85, step = (t1 - t0) / pts.length;
      beats.push({ bone: lump, reach: pts[0], at: T(t0) });
      beats.push({ bone: lump, scale: K * 0.4, at: T(t0), note: 'a lump appears in the throat' });
      beats.push({ bone: lump, scale: K, at: [T(t0), T(t0 + 0.15)], ease: 'out' });
      pts.forEach((pt, j) => { if (j) beats.push({ bone: lump, reach: pt, at: [T(t0 + (j - 1) * step), T(t0 + j * step)], ease: j === 1 ? 'in' : j === pts.length - 1 ? 'out' : 'linear', ...(j === 1 ? { note: 'slides down the throat' } : {}) }); });
      beats.push({ bone: lump, scale: K * 0.3, at: [T(t1 - 0.15), T(t1 + 0.2)], ease: 'in', note: 'sinks into the body' });
      beats.push({ bone: lump, scale: 1, at: T(t1 + 0.21) });
      beats.push({ bone: lump, move: [0, 0, 0], at: T(t1 + 0.21) });
      // the throat ripples as the lump passes each bone
      path.forEach((b, j) => {
        const tm = t0 + (j + 0.5) * 3 * step;
        if (b === head) return;
        beats.push({ bone: b, wiggle: { rotate: rotAbout(curlAxis(ctx, [b]), 4 * a), hz: 3 / k }, at: [T(tm - 1.5 * step), T(Math.min(2.5, tm + 1.5 * step))] });
      });
      const chest = ctx.find('chest');
      if (chest && !path.includes(chest) && real(ctx, chest)) beats.push({ bone: chest, wiggle: { rotate: rotAbout(Math.abs(ctx.dir(chest)[1]) > 0.6 ? [-1, 0, 0] : curlAxis(ctx, [chest]), 2 * a), hz: 2.5 / k, decay: 2 / k }, at: [T(t1), T(2.6)], note: 'a satisfied settle' });
      return ctx.beats(beats);
    },
  },

  tongue_flick: {
    summary: 'A lizard or snake tastes the air: a forked tongue darts out of the mouth, flickers up and down, and snaps back, twice in quick succession, then a pause. Uses a tongue bone if the rig has one, else adds a forked tongue that is hidden in the mouth between flicks. Loops.',
    params: {
      tongue: { type: 'string', desc: 'A leaf tongue bone (default: tongue*; none = add a forked tongue at the mouth).' },
      count: { type: 'number', default: 2, min: 1, desc: 'Flicks per burst.' },
      color: { type: 'color', default: '#c8304e', desc: 'Tongue colour (added tongue).' },
      length: { type: 'number', desc: 'Tongue length in metres (added tongue; default 0.9 x the head length).' },
    },
    duration: 1.6,
    example: { op: 'gesture', kind: 'tongue_flick' },
    build(ctx, p) {
      const head = ctx.find('head'), jaw = ctx.find('jaw');
      let tongue = p.tongue ? boneP(ctx, 'tongue', p.tongue, 'a forked tongue is added at the mouth') : ctx.findAll('*tongue*').find((n) => real(ctx, n) && isLeaf(ctx, n)) || null;
      if (tongue && !isLeaf(ctx, tongue)) throw new Error(`gesture tongue_flick.tongue: '${tongue}' has child bones; give a leaf tongue bone`);
      if (!tongue && !head) throw new Error(`gesture tongue_flick: needs a head (looked for head, skull) to put a tongue in, or a tongue bone (tongue param); this rig has ${rigList(ctx)}`);
      const K = 20, a = p.amount, C = cyc(ctx, p, 1.6), beats = [];
      let made = false, dirT, L;
      if (!tongue) {
        // the mouth: between the jaws of a lying head (a snake, a dog), low on the face of an upright one (a person)
        const mo = mouthOf(ctx, head, jaw), M = mo.M;
        dirT = mo.fwd; L = p.length ?? ctx.length(head) * (mo.upright ? 0.4 : 0.9);
        if (mo.upright && !jaw) ctx.note('an upright head: the tongue pokes out of the front of the face, low down (a blep); a lizard or snake head reads best');
        let side = cross(dirT, UP); side = len(side) < 1e-3 ? [1, 0, 0] : norm(side);
        const T = (q) => add(M, scale(sub(q, M), 1 / K)), at = (f, s = 0) => add(add(M, scale(dirT, L * f)), scale(side, L * s));
        tongue = fxInside(ctx, 'tongue_fx', { parent: jaw && real(ctx, jaw) ? jaw : head, at: M, dir: dirT, length: L / K });
        ctx.part(tongue, { name: 'tongue', kind: 'cylinder', from: T(at(0)), to: T(at(0.66)), radius: (L * 0.045) / K, tipRadius: (L * 0.035) / K, segments: 10, color: p.color, material: 'gloss' });
        for (const sgn of [1, -1]) ctx.part(tongue, { name: 'tongue_fork', kind: 'cone', from: T(at(0.63)), to: T(at(1, 0.13 * sgn)), radius: (L * 0.034) / K, segments: 8, color: p.color, material: 'gloss' });
        made = true;
        ctx.note(`added a forked tongue '${tongue}' (${(L * 100).toFixed(1)} cm), hidden in the mouth between flicks`);
      } else { dirT = ctx.dir(tongue); L = ctx.length(tongue); }
      const flick = len(cross(dirT, UP)) > 1e-3 ? norm(cross(dirT, UP)) : [1, 0, 0];
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x);
        for (let f = 0; f < p.count; f++) {
          const t0 = 0.1 + f * 0.34, out = t0 + 0.06, hold = out + 0.16, back = hold + 0.06;
          if (made) {
            beats.push({ bone: tongue, scale: K * 0.05, at: S(t0), ...(i || f ? {} : { note: 'darts out' }) });
            beats.push({ bone: tongue, scale: K * (0.9 + 0.1 * a), at: S([t0, out]), ease: 'out' });
            beats.push({ bone: tongue, scale: K * 0.05, at: S([hold, back]), ease: 'in', ...(i || f ? {} : { note: 'snaps back' }) });
            beats.push({ bone: tongue, scale: 1, at: S(back) });
          } else {
            beats.push({ bone: tongue, move: scale(dirT, L * 0.9 * a), at: S([t0, out]), ease: 'out', ...(i || f ? {} : { note: 'darts out' }) });
            beats.push({ bone: tongue, move: [0, 0, 0], at: S([hold, back]), ease: 'in' });
          }
          beats.push({ bone: tongue, wiggle: { rotate: rotAbout(flick, 22 * a), hz: C.hz(13), fade: 0.03 }, at: S([out - 0.02, hold + 0.02]), ...(i || f ? {} : { note: 'flickers up and down' }) });
        }
        if (jaw && real(ctx, jaw) && jaw !== tongue) {
          const end = 0.1 + p.count * 0.34;
          beats.push({ bone: jaw, rotate: rotAbout(curlAxis(ctx, [jaw]), -5 * a), at: S([0.04, 0.12]) });
          beats.push({ bone: jaw, rotate: [0, 0, 0], at: S([end, Math.min(1.55, end + 0.12)]) });
        }
        if (head && real(ctx, head)) {
          const up = liftAxis(ctx, head);
          beats.push({ bone: head, rotate: rotAbout(up, 4 * a), at: S([0.0, 0.15]), ...(i ? {} : { note: 'the head lifts to taste' }) });
          beats.push({ bone: head, rotate: [0, 0, 0], at: S([0.1 + p.count * 0.34, Math.min(1.58, 0.35 + p.count * 0.34)]) });
        }
      }
      return ctx.beats(beats);
    },
  },
  // ================================================================ throats
  croak: {
    summary: 'A frog croaks: it draws a breath (the chin lifts), then the throat sac balloons out under the chin, buzzes while it holds, and snaps flat again; twice per loop, the second bigger. The sac is added (hidden at bind). Works on any head: a frog, a toad, a lizard, even a person doing a bullfrog. Loops.',
    params: {
      count: { type: 'number', default: 2, min: 1, desc: 'Croaks per loop (every other one a little bigger).' },
      size: { type: 'number', desc: 'Sac radius in metres (default 0.85 x the head flesh radius).' },
      color: { type: 'color', desc: 'Sac colour (default: the throat flesh, paler).' },
    },
    duration: (p) => 1.25 * Math.round(p.count),
    example: { op: 'gesture', kind: 'croak' },
    build(ctx, p) {
      const head = ctx.find('head');
      if (!head || !real(ctx, head)) throw new Error(`gesture croak: needs a head (looked for head, skull) to hang the throat sac under; this rig has ${rigList(ctx)}`);
      const { fwd, upright } = mouthOf(ctx, head, ctx.find('jaw'));
      // the throat: under the chin of a lying head (forward, clear of the front legs), under the chin of an upright one
      const Q = ctx.point(`${head}@${upright ? 0.12 : 0.62}`);
      const dOut = norm(upright ? add(scale(fwd, 0.75), [0, -0.66, 0]) : add([0, -1, 0], scale([fwd[0], 0, fwd[2]], 0.4)));
      const hr = fleshRadius(ctx, head), K = 12, a = p.amount;
      // the sac at its fullest is [1.15, 0.85, 1] x 1.32 of rS (snap past full on the bigger croak). Default: about two
      // thirds of the head's width at full (it was wider than the head, hung to the floor and swallowed the front arms)
      const PEAK = 1.12 * 1.18, full = (m) => [K * m * 1.15, K * m * 0.85, K * m * 1.0];
      let rS = p.size ?? hr * 0.5;
      const ex = exitAlong(ctx, Q, dOut, hr * 3);
      let A = add(Q, scale(dOut, Math.max(0, ex - rS * 0.3)));
      // and its bottom stays clear of the floor (bottom = A.y + (0.8 dOut.y - 1) rS 0.85 PEAK)
      if (p.size == null) {
        const room = A[1] - ctx.floor - 0.12 * hr, per = (1 - 0.8 * dOut[1]) * 0.85 * PEAK * Math.sqrt(Math.max(1, a));
        if (rS * per > room && room > 0) { rS = room / per; A = add(Q, scale(dOut, Math.max(0, ex - rS * 0.3))); }
      }
      const c = add(A, scale(dOut, rS * 0.8));
      const look = fleshOf(ctx, [head, ctx.bone(head).parent].filter(Boolean));
      const mix = [255, 242, 214];
      const pale = /^#[0-9a-f]{6}$/i.test(look.color) ? `#${[1, 3, 5].map((i, j) => Math.round(parseInt(look.color.slice(i, i + 2), 16) * 0.55 + mix[j] * 0.45).toString(16).padStart(2, '0')).join('')}` : '#f3dfb0';
      const sac = fxInside(ctx, 'croak_sac', { parent: head, at: A, dir: dOut, length: rS / K });
      // (96 segments: rigid parts are flat-shaded, and a glossy 40-segment ball showed every facet)
      ctx.part(sac, { name: 'croak_sac', kind: 'sphere', center: add(A, scale(sub(c, A), 1 / K)), radius: rS / K, segments: 96, color: p.color ?? pale, material: 'gloss' });
      ctx.note(`added a throat sac '${sac}' (${(rS * 200).toFixed(1)} cm across), hidden until it croaks`);
      // the sac is a sphere on a bone that scales in world axes: wider than tall, a balloon under the chin
      const C = cyc(ctx, p, 1.25), beats = [];
      const body = [ctx.find('chest'), ctx.find('spine'), ctx.bone(head).parent].find((b) => b && real(ctx, b) && b !== head);
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, x), m = (1 + 0.18 * (i % 2)) * Math.sqrt(Math.max(0.2, a));
        beats.push({ bone: head, rotate: rotAbout(liftAxis(ctx, head), 5 * a), at: S([0.02, 0.28]), ...(i ? {} : { note: 'draws a breath: the chin lifts' }) });
        beats.push({ bone: sac, scale: full(0.15), at: S(0.24) });
        beats.push({ bone: sac, scale: full(1.12 * m), at: S([0.24, 0.42]), ease: 'out', ...(i ? {} : { note: 'the sac balloons out' }) });
        beats.push({ bone: sac, scale: full(m), at: S([0.42, 0.56]), ease: 'snap' });
        beats.push({ bone: sac, wiggle: { scale: [0.06, -0.07, 0.05], hz: C.hz(21), fade: 0.04 }, at: S([0.45, 0.86]), ...(i ? {} : { note: 'and buzzes with the croak' }) });
        beats.push({ bone: sac, scale: full(0.12), at: S([0.86, 0.98]), ease: 'in', ...(i ? {} : { note: 'snaps flat' }) });
        beats.push({ bone: sac, scale: 1, at: S(0.99) });
        beats.push({ bone: head, rotate: [0, 0, 0], at: S([0.86, 1.15]), ease: 'snap' });
        if (body) beats.push({ bone: body, wiggle: { rotate: rotAbout(isUp(ctx, body) ? [1, 0, 0] : bendAxis(ctx, [body]), 1.4 * a), hz: C.hz(16), fade: 0.05 }, at: S([0.42, 0.88]), ...(i ? {} : { note: 'the body shivers with it' }) });
      }
      return ctx.beats(beats);
    },
  },

  // ================================================================ plants
  wilt: {
    summary: 'A plant wilts: one last little lift, then the top gives way and the stem sags over joint by joint, the flower head hangs, leaves and petals droop, and it bobs to a stop. mode perk brings it back (a sag, then it springs up root first with an overshoot and a happy shake); cycle wilts, hangs and perks up in a loop.',
    params: {
      mode: { type: 'enum', enum: ['wilt', 'perk', 'cycle'], default: 'wilt', desc: 'wilt (one-shot: droops), perk (one-shot: from drooped, springs back), cycle (loop: wilt, hang, perk up).' },
      stems: { type: 'strings', desc: 'First stem bones or globs (default: stem* / stalk* / trunk* / frond* chains, else the chain up from the root).' },
      side: { type: 'vec3', desc: 'Which way it sags (horizontal; default: the way the stem already leans, else +Z, toward the viewer).' },
      droop: { type: 'number', default: 105, min: 10, max: 200, desc: 'How far the stem bends over, in degrees in total (90 = the top points sideways).' },
    },
    duration: (p) => ({ wilt: 2.6, perk: 2.2, cycle: 6 }[p.mode]),
    loop: false,
    endsAway: (p) => p.mode !== 'cycle',
    example: { op: 'gesture', kind: 'wilt', mode: 'cycle' },
    build(ctx, p) {
      const stems = p.stems?.length ? chainsP(ctx, 'stems', p.stems) : stemChains(ctx);
      const inStem = new Set(stems.flat()), a = p.amount, D = ctx.D, beats = [];
      let s = p.side ? [p.side[0], 0, p.side[2]] : null;
      if (s && len(s) < 1e-6) throw new Error('gesture wilt.side: give a horizontal direction, e.g. [0,0,1]');
      if (!s) { const ch = stems[0], v = sub(ctx.tail(ch.at(-1)), ctx.head(ch[0])); s = len([v[0], 0, v[2]]) > 0.05 * len(v) ? [v[0], 0, v[2]] : [0, 0, 1]; }
      s = norm(s);
      const heads = [...new Set(stems.flatMap((ch) => kids(ctx, ch.at(-1)).filter((k) => !inStem.has(k) && !/leaf|petal|blade|needle/i.test(k))))];
      const petals = realBones(ctx).filter((n) => /petal/i.test(n) && !inStem.has(n));
      const leaves = realBones(ctx).filter((n) => /leaf|blade|needle/i.test(n) && !inStem.has(n));
      const bendTo = (b, t, deg) => { let k = cross(ctx.dir(b), t); if (len(k) < 1e-4) k = cross(UP, t); return rotAbout(norm(k), deg); };
      // the droop pose: each stem bone bends more toward the top (top-heavy), the head hangs, leaves and petals droop.
      // order: 0 = gives way first (the top), larger = later
      const pose = [];
      stems.forEach((ch) => {
        const n = ch.length, W = ch.map((_, i) => (i + 1) ** 1.25), Ws = W.reduce((x, y) => x + y, 0);
        ch.forEach((b, i) => pose.push({ b, r: bendTo(b, s, (p.droop * a * W[i]) / Ws), order: n - 1 - i, kind: 'stem' }));
      });
      heads.forEach((h) => pose.push({ b: h, r: bendTo(h, s, 38 * a), order: -1, kind: 'head' }));
      // petals sag half shut, folding in toward the flower's own axis (not world down: the head itself has turned over)
      const U = petals.length ? norm(petals.reduce((q, x) => add(q, ctx.dir(x)), [0, 0, 0])) : UP;
      petals.forEach((x, j) => pose.push({ b: x, r: bendTo(x, U, Math.acos(clamp(dot(ctx.dir(x), U), -1, 1)) * (180 / Math.PI) * 0.4 * Math.min(1.5, a)), order: -1 - (j % 3) * 0.3, kind: 'petal' }));
      leaves.forEach((x, j) => pose.push({ b: x, r: bendTo(x, [0, -1, 0], 32 * a), order: 1 + (j % 2) * 0.5, kind: 'leaf' }));
      const maxO = Math.max(...pose.map((q) => q.order)), minO = Math.min(...pose.map((q) => q.order));
      const rel = (q) => (q.order - minO) / Math.max(1e-6, maxO - minO);
      const wiltAt = (T0, span) => {
        // one last little lift (anticipation), then it gives way from the top down
        for (const ch of stems) beats.push({ bone: ch.at(-1), rotate: bendTo(ch.at(-1), scale(s, -1), 4 * a), at: [T0, T0 + span * 0.12], note: 'one last little lift' });
        pose.forEach((q, j) => {
          const t0 = T0 + span * (0.14 + 0.32 * rel(q)), t1 = Math.min(D, t0 + span * 0.5);
          beats.push({ bone: q.b, rotate: q.r, at: [t0, t1], ease: q.kind === 'stem' ? 'in' : 'smooth', ...(j ? {} : { note: 'the top gives way and it sags over, joint by joint' }) });
        });
        heads.forEach((h) => beats.push({ bone: h, wiggle: { rotate: bendTo(h, s, 5 * a), hz: 2.2 / (span / 2.6), decay: 3 / (span / 2.6) }, at: [T0 + span * 0.8, T0 + span], note: 'and bobs to a stop' }));
      };
      const perkAt = (T0, span) => {
        pose.forEach((q, j) => {
          beats.push({ bone: q.b, rotate: q.r.map((v) => v * 1.1), at: [T0, T0 + span * 0.18], ...(j ? {} : { note: 'sags a touch more (the wind-up)' }) });
          // root first, the top last, each overshooting a hair (snap)
          const t0 = T0 + span * (0.2 + 0.35 * (1 - rel(q))), t1 = Math.min(D, t0 + span * 0.4);
          beats.push({ bone: q.b, rotate: [0, 0, 0], at: [t0, t1], ease: 'snap', ...(j ? {} : { note: 'springs back up, root first, each joint overshooting a hair' }) });
        });
        heads.forEach((h) => beats.push({ bone: h, wiggle: { rotate: bendTo(h, cross(UP, s), 6 * a), hz: 3 / (span / 2.2), decay: 2.5 / (span / 2.2) }, at: [T0 + span * 0.72, Math.min(D, T0 + span)], note: 'a happy little shake' }));
      };
      if (p.mode === 'wilt') wiltAt(0.02 * D, 0.98 * D);
      else if (p.mode === 'perk') {
        pose.forEach((q, j) => beats.push({ bone: q.b, rotate: q.r, at: 0, ...(j ? {} : { note: 'wilted' }) }));
        perkAt(0.02 * D, 0.96 * D);
      } else {
        wiltAt(0.02 * D, 0.4 * D);
        heads.forEach((h) => beats.push({ bone: h, wiggle: { rotate: bendTo(h, cross(UP, s), 2.5 * a), hz: 0.9, noise: true }, at: [0.44 * D, 0.6 * D], note: 'hangs, sadly swaying' }));
        perkAt(0.6 * D, 0.38 * D);
      }
      return ctx.beats(beats, p.mode === 'cycle' ? { loop: p.loop ?? true } : {});
    },
  },
  // ================================================================ swimmers
  jellyfish_pulse: {
    summary: 'A jellyfish swims: the bell squeezes (tall and narrow), jets the body up, relaxes wide past round and settles, while the tentacles trail behind in a wave from root to tip and drift as it coasts and sinks back. Loops (it bobs in place).',
    params: {
      bell: { type: 'string', desc: 'The bell leaf bone that squeezes (default: bell / *bell* / dome / cap / blob / jelly / body).' },
      tentacles: { type: 'strings', desc: 'First bones or globs of the trailing chains (default: every chain hanging off the bell\'s parent: tentacle*, arm*, ...).' },
      every: { type: 'number', default: 1.5, min: 0.6, desc: 'Seconds per pulse (fitted so the loop is seamless).' },
      rise: { type: 'number', desc: 'How far each pulse lifts it, in metres (default 10% of the model height x amount; it sinks back as it coasts).' },
    },
    duration: (p) => p.every * 2,
    example: { op: 'gesture', kind: 'jellyfish_pulse' },
    build(ctx, p) {
      let bell = p.bell ? boneP(ctx, 'bell', p.bell) : null;
      if (!bell) for (const c of ['bell', '*bell*', 'dome', '*dome*', 'cap', ...BODY_CANDS]) { const f = ctx.find(c); if (f && real(ctx, f) && isLeaf(ctx, f)) { bell = f; break; } }
      if (!bell) throw new Error(`gesture jellyfish_pulse: needs a bell: a LEAF bone that squeezes (looked for bell, *bell*, dome, cap, blob, jelly, body); this rig has ${rigList(ctx)}. Give the bell flesh its own leaf bone (its head at the rim) and name it with the bell param; hang the tentacles from its parent.`);
      if (!isLeaf(ctx, bell)) throw new Error(`gesture jellyfish_pulse.bell: '${bell}' has child bones (${ctx.children(bell).slice(0, 4).join(', ')}); the bell squeezes, so it must be a leaf: hang the tentacles from its parent`);
      const host = ctx.bone(bell).parent && real(ctx, ctx.bone(bell).parent) ? ctx.bone(bell).parent : null;
      let chains = [];
      if (p.tentacles?.length) chains = chainsP(ctx, 'tentacles', p.tentacles);
      else if (host) chains = kids(ctx, host).filter((k) => k !== bell).map((k) => chainFrom(ctx, k)).filter((ch) => ch.length >= 2);
      const mover = rootOf(ctx, bell), a = p.amount, beats = [];
      const rise = p.rise ?? ctx.size * 0.1 * a;
      const C = cyc(ctx, p, p.every), own = p.every, f = (x) => x * own;
      const c0 = ctx.head(host || bell);
      for (let i = 0; i < C.n; i++) {
        const S = (x) => C.S(i, Array.isArray(x) ? x.map(f) : f(x));
        // the squeeze: tall and narrow (volume kept), then wide past round, then back
        beats.push({ bone: bell, scale: vol(1 + 0.24 * Math.min(1.5, a)), at: S([0.02, 0.2]), ease: 'out', ...(i ? {} : { note: 'the bell squeezes (tall and narrow)' }) });
        beats.push({ bone: bell, scale: vol(1 - 0.12 * Math.min(1.5, a)), at: S([0.2, 0.52]), ease: 'snap', ...(i ? {} : { note: 'relaxes wide, past round' }) });
        beats.push({ bone: bell, back: true, at: S([0.52, 0.85]) });
        if (rise > 1e-4) {
          beats.push({ bone: mover, move: [0, rise, 0], at: S([0.06, 0.45]), ease: 'out', ...(i ? {} : { note: 'the jet lifts it' }) });
          beats.push({ bone: mover, move: [0, 0, 0], at: S([0.45, 0.99]), ease: 'smooth', ...(i ? {} : { note: 'and it sinks back as it coasts' }) });
        }
        // the tentacles trail: a wave from root to tip that starts as the body jets up (follow-through), then drifts
        chains.forEach((ch, c) => {
          const r = sub(ctx.head(ch[0]), c0), out = norm(len([r[0], 0, r[2]]) > 1e-4 ? [r[0], 0, r[2]] : [1, 0, 0]);
          ch.forEach((b, j) => {
            let ax = cross(ctx.dir(b), out); ax = len(ax) < 1e-4 ? [1, 0, 0] : norm(ax);
            const lagT = 0.05 + j * 0.035, amp = (6 + 3 * j) * a * (1 + 0.15 * ctx.rand(`t${c}`));
            // + bends the tip outward (the root drags in when the bell squeezes, the tip lags out), then sways back
            beats.push({ bone: b, wiggle: { rotate: rotAbout(ax, amp), hz: C.hz(1.25 / own), phase: -j * 38 - c * 9, decay: 2.2 / C.k, fade: Math.min(0.1, own * 0.08) }, at: [C.S(i, lagT), S(0.98)], ...(i || c || j ? {} : { note: 'the tentacles trail in a wave from root to tip' }) });
          });
        });
      }
      return ctx.beats(beats);
    },
  },
};

// layered onto a short clip (into a 1.1 s walk), a kind gets whole loops of it, enough for its own timing: a calm
// breath or a gulp is not squeezed into one step
function fitInto(ctx, p, def) {
  if (!p.into || p.duration != null || ctx.window) return; // (start / stop: it fits the window it was given)
  const own = typeof def.duration === 'function' ? def.duration(p, ctx) : def.duration ?? 2;
  const L = ctx.D, m = Math.max(1, Math.round(own / p.speed / L + 1e-6));
  if (m > 1) { ctx.D = m * L; ctx.note(`clip length ${(m * L).toFixed(2)} s: ${m} loops of '${p.into}' so the ${ctx.kind} has room`); }
}
// a one-shot that ends somewhere else than it starts (unfurl, bloom open / close, wilt / perk) cannot replace a looping
// clip: it would pop at the seam. Layered into one, it makes a NEW one-shot clip '<into>_<kind>' over it instead.
function oneShotInto(ctx, p, def) {
  if (!p.into || !def.endsAway?.(p) || p.loop != null || p.name != null || !ctx.loop) return;
  ctx.clipName = `${p.into}_${ctx.kind}`;
  ctx.loop = false;
  ctx.note(`${ctx.kind} is a one-shot that ends away from where it starts, so it made a new clip '${ctx.clipName}' over '${p.into}' (which keeps looping) instead of replacing it; give name to choose the clip name`);
}
for (const def of Object.values(KINDS)) { const b = def.build; def.build = (ctx, p) => { fitInto(ctx, p, def); oneShotInto(ctx, p, def); return b(ctx, p); }; }

export default KINDS;
