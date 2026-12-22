// Attachment modules: a rig that many units share, added as one unit of bones, joints, materials, solids, clips,
// overlap declarations, a contract fragment and the key-map sidecar the game reads. The first is `kiss_lips`, which
// twelve Gearfall factions each forked as a "kiss kit" (the lip outlines were byte-identical in all twelve).
//
//   import { attachModule, ctxFromOps } from '../kit/modules.mjs';
//   const { ops, sidecar, notes } = attachModule(ctxFromOps(doc.ops), {
//     kind: 'kiss_lips', bone: 'head', at: 'head.head', scale: 0.65,
//     door: { kind: 'hinge', center: [0, 1.6, 0.31], size: [0.5, 0.3, 0.03], edge: 'top', open: 95 },
//     hide: ['head_*'], prefix: 'rv_' });
//   doc.ops.push(...ops);                       // ordinary Rig Forge ops, nothing else
//   fs.writeFileSync('assets/kiss/rover.json', JSON.stringify(sidecar, null, 2));
//
// A module is pure: build(ctx, params) reads a summary of the doc so far and returns plain data. It writes no files
// and is deterministic (the same ctx and params give the same JSON).
//   ctx = { bones: [{name, parent, head, tail}], solids: [names], materials: {name: ...}, clips: [names],
//           contract?: the doc's contract so far, audit?: its mech_audit so far }
// (contract and audit are optional: with them the module emits merged ops, because a later `contract` op replaces
// lists and a later `mech_audit` replaces fields; without them it emits only its own fragment.)
import { createDoc, r5, RT, add, scale, norm, axisVec, DEG, SIDES } from './mech.mjs';
import { turret, mergeContract } from './building.mjs';

const RAD = (deg) => +(deg * DEG).toFixed(4);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// ---------- the doc summary a module reads ----------
// from a replayed state (core/ops.js replay(ops).state, or Forge state)
export function ctxFromState(state) {
  return { bones: state.bones.map((b) => ({ name: b.name, parent: b.parent ?? null, head: [...b.head], tail: [...b.tail] })), solids: state.solids.map((s) => s.name),
    materials: { ...(state.materials || {}) }, clips: state.clips.map((c) => c.name), ...(state.contract ? { contract: state.contract } : {}), ...(state.audit ? { audit: state.audit } : {}) };
}
// from an op list, without replaying it (generator scripts: bones added by add_bone with explicit points only)
export function ctxFromOps(ops) {
  const ctx = { bones: [], solids: [], materials: {}, clips: [] };
  for (const o of ops) {
    if (o.op === 'add_bone' && Array.isArray(o.head) && Array.isArray(o.tail)) ctx.bones.push({ name: o.name, parent: o.parent ?? null, head: o.head, tail: o.tail });
    else if (o.op === 'add_solid' || (o.op === 'add_text' && !o.cut && o.name)) ctx.solids.push(o.name);
    else if (o.op === 'add_material') ctx.materials[o.name] = { base: o.base };
    else if (o.op === 'add_clip' || o.op === 'gait_clip' || o.op === 'beat_clip') ctx.clips.push(o.name);
    else if (o.op === 'boolean') { const i = ctx.solids.indexOf(o.tool); if (i >= 0) ctx.solids.splice(i, 1); } else if (o.op === 'contract') { const { op, ...def } = o; ctx.contract = { ...(ctx.contract || {}) }; for (const [k, v] of Object.entries(def)) ctx.contract[k] = isObj(v) && isObj(ctx.contract[k]) ? { ...ctx.contract[k], ...v } : v; } else if (o.op === 'mech_audit') { const { op, ...def } = o; ctx.audit = { ...(ctx.audit || {}), ...def }; }
  }
  return ctx;
}
const normCtx = (ctx) => ({ bones: ctx?.bones || [], solids: ctx?.solids || [], materials: ctx?.materials || {}, clips: ctx?.clips || [], contract: ctx?.contract || null, audit: ctx?.audit || null });

// a point: [x, y, z], a joint ref ("head", "head.tail", "head.mid", "head@0.3"), or {at: ref, offset: [x, y, z]}
export function resolveAt(ctx, ref, what = 'at') {
  if (Array.isArray(ref)) { if (ref.length !== 3 || ref.some((v) => typeof v !== 'number' || !Number.isFinite(v))) throw new Error(`${what}: a point is [x, y, z] in metres, got ${JSON.stringify(ref)}`); return { point: ref.slice(), bone: null }; }
  if (isObj(ref)) { const p = resolveAt(ctx, ref.at, what); return { point: add(p.point, ref.offset || [0, 0, 0]), bone: p.bone }; }
  if (typeof ref !== 'string') throw new Error(`${what}: a point [x, y, z], a joint ref like "head.tail", or {at, offset}; got ${JSON.stringify(ref)}`);
  const by = new Map(ctx.bones.map((b) => [b.name, b]));
  let bone = ref, t = 0, m;
  if (!by.has(ref)) { if ((m = /^(.+)\.(head|tail|mid)$/.exec(ref))) { bone = m[1]; t = { head: 0, tail: 1, mid: 0.5 }[m[2]]; } else if ((m = /^(.+)@(-?[\d.]+)$/.exec(ref))) { bone = m[1]; t = Number(m[2]); } }
  const b = by.get(bone);
  if (!b) throw new Error(`${what}: no bone '${bone}' in the doc (bones: ${ctx.bones.map((x) => x.name).slice(0, 30).join(', ') || 'none'})`);
  return { point: b.head.map((v, i) => v + (b.tail[i] - v) * t), bone };
}
// the turn about +Y that takes +Z to `facing` ('z', '-x', [x, y, z], or degrees of yaw), as {deg, rot(p)}
export function facingYaw(facing = 'z') {
  let deg;
  if (typeof facing === 'number') deg = facing; else { const f = axisVec(facing); if (!f || Math.hypot(f[0], f[2]) < 1e-6) throw new Error(`facing: a horizontal direction ("z", "-x", [x, 0, z]) or degrees of yaw, got ${JSON.stringify(facing)}`); deg = Math.atan2(f[0], f[2]) / DEG; }
  deg = Math.round(deg * 1e4) / 1e4 + 0;
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  return { deg, rot: deg === 0 ? (p) => p.slice() : ([x, y, z]) => r5([x * c + z * s, y, -x * s + z * c]) };
}
// the common prefix of the doc's material names up to the first '_' ('rv_'), or `fallback`
const guessPrefix = (ctx, fallback) => { const n = {}; for (const k of Object.keys(ctx.materials)) { const m = /^([a-z0-9]+_)/i.exec(k); if (m) n[m[1]] = (n[m[1]] || 0) + 1; } const best = Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]; return best ? best[0] : fallback; };
const roots = (ctx) => ctx.bones.filter((b) => !b.parent).map((b) => b.name);
// a small builder for a module's own ops: palette names -> <prefix><name> materials, defined only when the doc lacks them
function builder(ctx, prefix, palette, mats) {
  const K = createDoc('module', { palette, prefix });
  K.materials(mats.filter(([n]) => !(`${prefix}${n}` in ctx.materials)));
  return K;
}

// ---------- a door: the part that covers a module at rest (kiss lips today; a seat hatch or a missile bay tomorrow) ----------
// spec:
//   'none' | null                      no door
//   {bone, open, slide?, axis?, flap?} an EXISTING bone of the doc (a hatch, a visor): open in degrees, or metres with
//                                      slide: true; axis = its joint axis, for the sidecar
//   {kind: 'hinge', center, size: [w, h, t], edge: 'top'|'bottom'|'left'|'right', open: 100, ...}
//                                      a new panel centred at `center` (a point or joint ref), facing `facing`, hinged
//                                      along that edge; + opens it outward
//   {kind: 'slide', center, size, dir: 'up'|'down'|'left'|'right', open: metres (default its own size), ...}
//   common: name ('door' -> bone `name`, solid `name_panel`), parent, material (an existing material name; default
//   <prefix>door in `color`), flap (0..1: how far it flutters shut in reaction clips, default 0.8), hide: [patterns it
//   lies in]
// Returns { ops, bone, open, shut: 0, flap, unit: 'deg' | 'm', axis, parts, sidecar: {bone, axis, min, max} | {bone, move, dist} }.
export function doorPart(ctx0, spec, { prefix = null, facing = 'z', parent = null, name = 'door' } = {}) {
  const ctx = normCtx(ctx0);
  if (spec == null || spec === false || spec === 'none') return { ops: [], bone: null, open: 0, shut: 0, flap: 0.8, unit: 'deg', axis: null, parts: [], sidecar: null };
  if (!isObj(spec)) throw new Error(`door: 'none', {bone, open} for an existing bone, or {kind: 'hinge' | 'slide', center, size, ...}; got ${JSON.stringify(spec)}`);
  const known = ['bone', 'open', 'slide', 'axis', 'flap', 'kind', 'center', 'size', 'edge', 'dir', 'name', 'parent', 'material', 'color', 'hide', 'chamfer'];
  for (const k of Object.keys(spec)) if (!known.includes(k)) throw new Error(`door: unknown field '${k}'${suggest(k, known)} (fields: ${known.join(', ')})`);
  const flap = spec.flap ?? 0.8, F = facingYaw(facing);
  if (spec.bone != null && spec.kind == null) { // an existing bone
    if (!ctx.bones.some((b) => b.name === spec.bone)) throw new Error(`door: no bone '${spec.bone}' in the doc (give kind, center and size to build a new door; bones: ${ctx.bones.map((b) => b.name).slice(0, 30).join(', ')})`);
    if (typeof spec.open !== 'number') throw new Error(`door: an existing bone needs open (its joint value when open: degrees, or metres with slide: true)`);
    const ax = spec.axis ? r5(norm(axisVec(spec.axis))) : null;
    return { ops: [], bone: spec.bone, open: spec.open, shut: 0, flap, unit: spec.slide ? 'm' : 'deg', axis: ax, parts: [],
      sidecar: spec.slide ? { bone: spec.bone, ...(ax ? { move: ax } : {}), dist: spec.open } : { bone: spec.bone, ...(ax ? { axis: ax } : {}), min: 0, max: RAD(spec.open) } };
  }
  if (!['hinge', 'slide'].includes(spec.kind)) throw new Error(`door.kind: 'hinge' or 'slide', got ${JSON.stringify(spec.kind)}`);
  if (!Array.isArray(spec.size) || spec.size.length !== 3) throw new Error('door.size: [width, height, thickness] in metres');
  const at = resolveAt(ctx, spec.center, 'door.center'), c = at.point, par = spec.parent ?? parent ?? at.bone, bone = spec.name ?? name;
  if (!par || !ctx.bones.some((b) => b.name === par)) throw new Error(`door.parent: a bone of the doc, got ${JSON.stringify(par)}`);
  if (bone.includes('.')) throw new Error(`door.name '${bone}': no dots (three.js strips them from node names, and the game looks the door up by name)`);
  if (ctx.bones.some((b) => b.name === bone)) throw new Error(`door: bone '${bone}' already exists (pass {bone: '${bone}', open} to use it, or another name)`);
  const pre = prefix ?? guessPrefix(ctx, 'kit_'), [w, h, t] = spec.size;
  const own = !spec.material, K = builder(ctx, pre, { door: spec.color ?? '#55606b' }, own ? [['door', 'paint', { rough: 0.55, metal: 0.3 }]] : []);
  let axis, open, unit, head, tail;
  if (spec.kind === 'hinge') {
    const E = { top: [[0, h / 2, 0], [-1, 0, 0]], bottom: [[0, -h / 2, 0], [1, 0, 0]], left: [[w / 2, 0, 0], [0, 1, 0]], right: [[-w / 2, 0, 0], [0, -1, 0]] }[spec.edge ?? 'top'];
    if (!E) throw new Error(`door.edge: 'top', 'bottom', 'left' or 'right' (the hinged edge; left = the unit's left, +X when it faces +Z), got ${JSON.stringify(spec.edge)}`);
    // the hinge line lies on the panel's BACK face (the surface it covers), so the open panel still touches what carries it
    head = add(c, F.rot([E[0][0], E[0][1], -t / 2])); tail = add(head, F.rot(scale(E[0], -0.6))); axis = r5(F.rot(E[1])); open = spec.open ?? 100; unit = 'deg';
    K.bone(bone, par, head, tail); K.hinge(bone, axis, Math.min(0, open), Math.max(0, open));
  } else {
    const D = { up: [[0, 1, 0], h], down: [[0, -1, 0], h], left: [[1, 0, 0], w], right: [[-1, 0, 0], w] }[spec.dir ?? 'up'];
    if (!D) throw new Error(`door.dir: 'up', 'down', 'left' or 'right', got ${JSON.stringify(spec.dir)}`);
    axis = r5(F.rot(D[0])); open = spec.open ?? D[1]; unit = 'm'; head = c.slice(); tail = add(c, scale(axis, Math.max(0.1, D[1] * 0.5)));
    K.bone(bone, par, head, tail); K.slide(bone, axis, Math.min(0, open), Math.max(0, open));
  }
  const fields = { ...(F.deg ? { rotation: [0, F.deg, 0] } : {}), ...(spec.chamfer ? { chamfer: spec.chamfer } : {}) };
  if (own) K.box(`${bone}_panel`, bone, c, [w, h, t], 'door', fields);
  else K.O('add_solid', { name: `${bone}_panel`, kind: 'box', center: r5(c), size: r5([w, h, t]), bone, material: spec.material, ...(spec.color ? { color: spec.color } : {}), ...fields });
  for (const p of spec.hide || []) K.allow(`${bone}_*`, p, 'the door lies in the surface it covers');
  return { ops: K.doc().ops, bone, open, shut: 0, flap, unit, axis, parts: [`${bone}_panel`],
    sidecar: unit === 'm' ? { bone, move: axis, dist: open } : { bone, axis, min: 0, max: RAD(open) } };
}

// ---------- kiss_lips ----------
// The Hauler's lips, one half, [lateral distance from the centre, y, z] at scale 1, authored spread and facing +Z
// (identical in all twelve faction kits).
const UPPER = [[0.01, 0.105, 0.07], [0.09, 0.15, 0.06], [0.22, 0.12, 0.045], [0.36, 0.07, 0.02], [0.47, 0.03, -0.03],
  [0.01, 0.03, 0.085], [0.15, 0.03, 0.075], [0.32, 0.03, 0.045], [0.01, 0.1, -0.05], [0.2, 0.1, -0.06], [0.35, 0.05, -0.05], [0.01, 0.015, -0.03], [0.3, 0.015, -0.04]];
const LOWER = [[0.01, -0.03, 0.085], [0.15, -0.03, 0.075], [0.32, -0.03, 0.045], [0.46, -0.03, -0.03], [0.01, -0.09, 0.1], [0.15, -0.085, 0.09], [0.3, -0.06, 0.06],
  [0.01, -0.165, 0.05], [0.15, -0.15, 0.04], [0.3, -0.1, 0.02], [0.01, -0.13, -0.05], [0.2, -0.1, -0.06], [0.01, -0.02, -0.04], [0.3, -0.03, -0.05]];
const LINE = [[0.01, 0.012, 0.07], [0.3, 0.012, 0.045], [0.44, 0.005, -0.02], [0.01, -0.012, 0.07], [0.3, -0.012, 0.045], [0.44, -0.005, -0.02], [0.01, 0.012, -0.03], [0.01, -0.012, -0.03], [0.3, 0, -0.03]];
export const LIPS = { upper: UPPER, lower: LOWER, line: LINE, open: 90 };
export const KISS_CLIPS = { pucker: 0.4, smooch: 0.35, swoon: 1.5, victory: 2, unpucker: 0.5 };
// seams the audit should test (the entries naming idle apply only when the doc has an idle clip)
export const KISS_CHAINS = [['idle', 'pucker'], ['pucker', 'smooch'], ['smooch', 'smooch'], ['pucker', 'swoon'], ['smooch', 'swoon'], ['pucker', 'victory'], ['smooch', 'victory'],
  ['swoon', 'smooch'], ['victory', 'smooch'], ['swoon', 'unpucker'], ['victory', 'unpucker'], ['unpucker', 'idle']];

function kissLips(ctx, p) {
  const at = resolveAt(ctx, p.at, 'kiss_lips.at'), parent = p.bone ?? at.bone, s = p.scale, F = facingYaw(p.facing), O = LIPS.open;
  if (!parent) throw new Error('kiss_lips.bone: the bone that carries the lips (required when `at` is a point, not a joint ref)');
  if (!ctx.bones.some((b) => b.name === parent)) throw new Error(`kiss_lips.bone: no bone '${parent}' in the doc (bones: ${ctx.bones.map((b) => b.name).slice(0, 30).join(', ') || 'none'})`);
  for (const b of ['lips', 'lips.L', 'lips.R']) if (ctx.bones.some((x) => x.name === b)) throw new Error(`kiss_lips: the doc already has a bone '${b}' (one kiss rig per unit: the game looks the lips up by that name)`);
  const taken = Object.keys(KISS_CLIPS).filter((c) => ctx.clips.includes(c));
  if (taken.length) throw new Error(`kiss_lips: the doc already has clip(s) ${taken.join(', ')} (the module writes pucker, smooch, swoon, victory and unpucker)`);
  if (!['up', 'back'].includes(p.fold)) throw new Error(`kiss_lips.fold: 'up' (a tall bud, for heads and upright bodies) or 'back' (a long low bud, for low bodies), got ${JSON.stringify(p.fold)}`);
  if (!(s > 0)) throw new Error(`kiss_lips.scale: a positive number (0.65 = lips 0.6 m wide), got ${JSON.stringify(s)}`);
  const prefix = p.prefix ?? guessPrefix(ctx, 'kiss_'), c = at.point;
  const K = builder(ctx, prefix, { lips: p.color, lipline: p.lineColor }, [['lips', 'gloss', { rough: 0.16, metal: 0 }], ['lipline', 'paint', { rough: 0.7, metal: 0 }]]);
  const D = doorPart(ctx, p.door, { prefix, facing: p.facing, parent, name: 'kiss_door' });
  for (const o of D.ops) K.O(o.op, (({ op, ...rest }) => rest)(o));
  // bones: lips (free: the clips and the game move it) and two hinged halves, folded into a bud at bind
  K.bone('lips', parent, c, add(c, F.rot([0, 0, 0.2 * s])));
  for (const [side, sg] of SIDES) {
    K.bone(`lips.${side}`, 'lips', c, add(c, p.fold === 'up' ? [0, 0.25 * s, 0] : F.rot([0, 0, -0.25 * s])));
    const ax = p.fold === 'up' ? (F.deg ? F.rot([0, 0, sg > 0 ? -1 : 1]) : sg > 0 ? '-z' : 'z') : sg > 0 ? '-y' : 'y';
    K.hinge(`lips.${side}`, ax, 0, O);
  }
  K.O('add_pose', { name: 'lips_open', joints: { 'lips.L': O, 'lips.R': O } });
  const P = (sg, [u, y, z]) => add(c, F.rot(scale([sg * u, y, z], s)));
  const parts = [];
  for (const [side, sg] of SIDES) {
    for (const [part, pts] of [['upper', UPPER], ['lower', LOWER]]) { K.hull(`lips_${part}.${side}`, `lips.${side}`, pts.map((q) => P(sg, q)), 'lips', { radius: r5(0.022 * s), pose: 'lips_open' }); parts.push(`lips_${part}.${side}`); }
    K.hull(`lips_mouth.${side}`, `lips.${side}`, LINE.map((q) => P(sg, q)), 'lipline', { pose: 'lips_open' }); parts.push(`lips_mouth.${side}`);
  }
  K.allow('lips_*.L', 'lips_*.R', 'lip halves fold over each other when stowed and meet at the centre when spread');
  for (const h of p.hide) K.allow('lips_*', h, 'the lips stow inside it and come out on a kiss');
  if (D.bone) K.allow('lips_*', D.parts.length ? `${D.bone}_*` : `${D.bone}*`, 'the lips come out through their door');
  // clips: the timing every faction settled on (cc / rm / mf / sw / vr kits)
  const rise = F.rot(p.rise ?? [0, 0, RT(0.46 * s)]), out = F.rot(p.out ?? [0, RT(0.11 * s), RT(0.65 * s)]), Z = [0, 0, 0];
  const plus = (v) => out.map((x, i) => +(x + F.rot(v)[i]).toFixed(4)), halves = (k) => ({ 'lips.L': k, 'lips.R': k }), roll = (d) => F.rot([0, 0, d]);
  const dk = (keys) => (D.bone ? { [D.bone]: keys } : {}), open = D.open, FLAP = +(open * D.flap).toFixed(4);
  const rootHold = (T) => (p.rootHold ? { root: [[0, p.rootHold], [T, p.rootHold]] } : {});
  const clip = (name, T, keys, moves, fps, extra = {}) => K.O('add_clip', { name, duration: T, loop: false, ...(fps ? { fps } : {}), interp: 'smooth', ...(extra.root ? { root: extra.root } : rootHold(T)),
    keys: { ...keys, ...(extra.keys || {}) }, moves: { ...moves, ...(extra.moves || {}) } });
  clip('pucker', 0.4, { ...dk([[0, 0], [0.12, open], [0.4, open]]), ...halves([[0, 0], [0.23, 0], [0.34, O], [0.4, O]]) }, { lips: [[0, Z], [0.08, Z], [0.22, rise], [0.27, rise], [0.4, out]] }, 60);
  clip('smooch', 0.35, { ...dk([[0, open], [0.35, open]]), ...halves([[0, O], [0.14, O - 12], [0.35, O]]) }, { lips: [[0, out], [0.14, plus(p.peck)], [0.35, out]] }, 60);
  clip('swoon', 1.5, { ...dk([[0, open], [0.2, FLAP], [0.35, open], [0.5, FLAP], [0.65, open], [0.8, FLAP], [0.95, open], [1.5, open]]),
    lips: [[0, Z], [0.5, roll(8)], [1.0, roll(-6)], [1.5, Z]], ...halves([[0, O], [0.4, O - 8], [0.8, O], [1.1, O - 6], [1.5, O]]) },
  { lips: [[0, out], [0.4, plus([0, -0.06, 0.02])], [1.0, plus([0, -0.04, 0])], [1.5, out]] }, 0, p.swoon);
  clip('victory', 2, { ...dk([[0, open], [0.5, FLAP], [0.7, open], [0.9, FLAP], [1.1, open], [2, open]]), ...halves([[0, O], [0.6, O - 10], [0.8, O], [1.2, O - 10], [1.4, O], [2, O]]) },
    { lips: [[0, out], [0.6, plus([0, 0.04, 0.1])], [0.8, out], [1.2, plus([0, 0.04, 0.1])], [1.4, out], [2, out]] }, 0, p.victory);
  clip('unpucker', 0.5, { ...dk([[0, open], [0.36, open], [0.5, 0]]), ...halves([[0, O], [0.04, O], [0.16, 0], [0.5, 0]]) }, { lips: [[0, out], [0.14, rise], [0.2, rise], [0.34, Z], [0.5, Z]] }, 60);
  // declarations: what the game drives, what must exist, what each clip may touch
  const only = ['lips*', ...(D.bone ? [D.bone] : []), ...(p.rootHold ? roots(ctx) : [])], never = ['lips*', ...(D.bone ? [D.bone] : [])];
  const mine = { bones: { runtime: ['lips', ...(D.bone && !D.bone.includes('.') ? [D.bone] : [])] },
    clips: { required: Object.fromEntries(Object.entries(KISS_CLIPS).map(([n, T]) => [n, { duration: T, tol: 0.05, loop: false }])),
      layering: { pucker: { only }, smooch: { only }, unpucker: { only }, ...(ctx.clips.includes('idle') ? { idle: { never } } : {}) } } };
  if (p.contract) {
    const prev = ctx.contract || {}, m = mergeContract({ bones: { runtime: prev.bones?.runtime || [] }, clips: { required: Array.isArray(prev.clips?.required) ? Object.fromEntries(prev.clips.required.map((n) => [n, {}])) : prev.clips?.required || {}, layering: prev.clips?.layering || {} } }, mine);
    K.O('contract', m);
  }
  const chains = KISS_CHAINS.filter((ch) => ch.every((n) => n !== 'idle' || ctx.clips.includes('idle')));
  const audit = { free: ['lips_*'], chains };
  if (ctx.audit) { const { free = [], chains: had = [], ...rest } = ctx.audit; K.O('mech_audit', { ...rest, ...mergeContract({ free: [free].flat(), chains: had }, audit) }); }
  // the key map the game reads (assets/kiss/<unit>.json): radians, axes in the bone's local frame (= world at bind)
  const ctl = controls(ctx, p.controls, [D.bone].filter(Boolean));
  const notes = [];
  if (D.bone && D.bone.includes('.')) notes.push(`door bone '${D.bone}' has a dot: three.js drops it (the game sees '${D.bone.replace(/\./g, '')}')`);
  if (!D.bone) notes.push('no door: the stowed lips must lie wholly inside the parts listed in hide, or they show in ordinary play');
  if (!p.hide.length) notes.push('hide is empty: declare the parts the stowed bud sits inside, or check reports them as clashing');
  for (const k of ['swing', 'lift', 'reach', 'grab']) if (ctl[k] == null) notes.push(`controls.${k} is null: the game skips that key on this unit`);
  notes.push(`lips ${RT(0.94 * s)} m wide at full pucker, ${JSON.stringify(out)} from the stowed bud; render the rest pose (lips hidden) and the end of pucker`);
  const sidecar = { unit: p.unit ?? null, model: p.model ?? null, door: D.bone, swing: ctl.swing, lift: ctl.lift, reach: ctl.reach, grab: ctl.grab,
    ...(p.labels ? { labels: p.labels } : {}), notes: p.notes ?? `Space opens ${D.bone ?? 'nothing'} and the lips come out of ${parent}. Bone names as in Rig Forge: three.js drops the dot (lips.L -> lipsL).`,
    lipsReach: p.lipsReach,
    lips: { bone: 'lips', parent, halves: ['lips.L', 'lips.R'], open: RAD(O), out: r5(out), width: RT(0.94 * s), material: `${prefix}lips` },
    ...(D.sidecar ? { doorOpen: D.sidecar } : {}), clips: { ...KISS_CLIPS } };
  return { ops: K.doc().ops, sidecar, notes, audit, contract: mine, bones: ['lips', 'lips.L', 'lips.R', ...(D.ops.length ? [D.bone] : [])], parts: [...parts, ...D.parts] };
}
// the unit's own key map entries, checked against the doc: {swing, lift, reach: {bone | bones, axis | move, min, max
// (radians) | degrees: [min, max], dist, speed, wrap}, grab: bone}
function controls(ctx, c = {}, extraBones = []) {
  const has = (b) => ctx.bones.some((x) => x.name === b) || extraBones.includes(b), out = { swing: null, lift: null, reach: null, grab: null };
  for (const k of Object.keys(c || {})) if (!(k in out)) throw new Error(`kiss_lips.controls: unknown entry '${k}'${suggest(k, Object.keys(out))} (entries: swing, lift, reach, grab)`);
  for (const k of ['swing', 'lift', 'reach']) {
    const e = c?.[k];
    if (e == null) continue;
    if (!isObj(e)) throw new Error(`kiss_lips.controls.${k}: {bone, axis, min, max, speed} (radians) or {bone, move, dist}, got ${JSON.stringify(e)}`);
    const names = e.bones ?? [e.bone];
    for (const b of names) if (!has(b)) throw new Error(`kiss_lips.controls.${k}: no bone '${b}' in the doc`);
    const { degrees, ...rest } = e;
    out[k] = { ...rest, ...(degrees ? { min: RAD(degrees[0]), max: RAD(degrees[1]) } : {}) };
  }
  if (c?.grab != null) { if (!has(c.grab)) throw new Error(`kiss_lips.controls.grab: no bone '${c.grab}' in the doc`); out.grab = c.grab; }
  return out;
}

// ---------- turret_muzzle: yaw + pitch + muzzle, declared runtime bones (kit/building.mjs turret, as a module) ----------
function turretMuzzle(ctx, p) {
  const at = resolveAt(ctx, p.at, 'turret_muzzle.at'), parent = p.bone ?? at.bone;
  if (!parent || !ctx.bones.some((b) => b.name === parent)) throw new Error(`turret_muzzle.bone: a bone of the doc to stand the ring on, got ${JSON.stringify(parent)}`);
  const names = { yaw: 'yaw', pitch: 'pitch', muzzle: 'muzzle', recoil: 'recoil', ...p.names };
  for (const b of [names.yaw, names.pitch, names.muzzle, ...(p.recoil ? [names.recoil] : [])]) if (ctx.bones.some((x) => x.name === b)) throw new Error(`turret_muzzle: the doc already has a bone '${b}' (pass names: {yaw, pitch, muzzle} for a second turret)`);
  const prefix = p.prefix ?? guessPrefix(ctx, 'kit_');
  const K = builder(ctx, prefix, { turret: p.color, gun: p.gunColor, ring: p.ringColor }, [['turret', 'paint', { rough: 0.6, metal: 0.1 }], ['gun', 'steel', { rough: 0.48, metal: 0.75 }], ['ring', 'paint', { rough: 0.55, metal: 0.25 }]]);
  K.bone(parent, null, [0, 0, 0], [0, 1, 0]); // a stand-in so sweeps can be measured; dropped from the ops below
  const T = turret(K, parent, at.point, { names, radius: p.radius, ringHeight: p.ringHeight, house: p.house === false ? false : (p.house || {}), barrel: p.barrel || {}, pitch: p.pitch || {}, recoil: p.recoil, bolts: p.bolts,
    footprint: p.footprint ?? null, m: { race: 'ring', ring: 'ring', bolts: 'gun', house: 'turret', barrel: 'gun', muzzle: 'gun' } });
  const mine = T.contract;
  if (p.contract) {
    const prev = ctx.contract || {};
    K.O('contract', { yawSweep: [...new Set([prev.yawSweep, T.yaw].flat().filter(Boolean))].length > 1 ? [...new Set([prev.yawSweep, T.yaw].flat().filter(Boolean))] : T.yaw,
      ...mergeContract({ bones: { runtime: prev.bones?.runtime || [], unkeyed: prev.bones?.unkeyed || [] }, clips: { layering: prev.clips?.layering || {} } }, { bones: mine.bones, clips: mine.clips }) });
  }
  const P = { min: -5, max: 35, ...(p.pitch || {}) }, s = T.sweep();
  const sidecar = { swing: { bone: T.yaw, axis: [0, 1, 0], min: -3.1416, max: 3.1416, speed: 1.6, wrap: true }, lift: { bone: T.pitch, axis: [-1, 0, 0], min: RAD(P.min), max: RAD(P.max), speed: 0.9 }, grab: T.muzzle,
    muzzle: { bone: T.muzzle, at: T.tip }, sweep: { bone: T.yaw, radius: s.radius } };
  return { ops: K.doc().ops.filter((o) => !(o.op === 'add_bone' && o.name === parent)), sidecar, contract: mine, bones: [T.yaw, T.pitch, T.muzzle, ...(p.recoil ? [T.recoil] : [])], parts: T.parts,
    notes: [`what rides '${T.yaw}' sweeps ${s.radius} m round [${r5(at.point[0])}, ${r5(at.point[2])}]${p.footprint ? '' : ' (pass footprint: [x, z] to have the module refuse a turret that leaves it)'}`,
      `the game drives ${T.yaw} and ${T.pitch}: no clip may key them; a fire clip keys only bones under ${T.pitch}`] };
}

// ---------- the catalogue ----------
const PT = 'a point [x, y, z] or a joint ref ("head", "head.tail", "head@0.3", {at, offset})';
export const MODULES = {
  kiss_lips: {
    summary: 'Gearfall kissing rig: glossy lips folded into a bud inside the body (bones lips, lips.L, lips.R), a door that hides them, the five play-once clips (pucker, smooch, swoon, victory, unpucker), overlap and contract declarations, and the key-map sidecar the game reads.',
    params: {
      at: { type: 'point', required: true, desc: `Centre of the stowed bud, inside the body: ${PT}.` },
      bone: { type: 'string', desc: 'Bone that carries the lips (default: the bone `at` refers to).' },
      scale: { type: 'number', default: 0.65, desc: 'Size: the spread lips are 0.94 x scale metres wide; the bud is x +-0.19s, y 0..0.49s (fold up).' },
      facing: { type: 'dir', default: 'z', desc: 'Horizontal direction the lips face and come out along ("z", "-x", [x, 0, z] or degrees of yaw).' },
      fold: { type: 'enum', enum: ['up', 'back'], default: 'up', desc: 'How the halves stow: up = a tall bud (heads, upright bodies); back = a long low bud lying behind the centre (low bodies).' },
      door: { type: 'any', default: 'none', desc: "The part that covers the lips: 'none', {bone, open, slide?, axis?, flap?} for an existing bone, or {kind: 'hinge'|'slide', center, size: [w, h, t], edge | dir, open, name, material, color, flap, hide}. It opens in pucker and shuts in unpucker." },
      hide: { type: 'strings', default: [], desc: 'Part names or patterns the stowed bud sits inside and passes through on its way out (declared as allow_overlap).' },
      prefix: { type: 'string', desc: "Material prefix: the lips are <prefix>lips and <prefix>lipline (default: the doc's commonest material prefix, else 'kiss_')." },
      color: { type: 'color', default: '#d0102e', desc: 'Lip colour.' },
      lineColor: { type: 'color', default: '#1e0a0d', desc: 'Colour of the dark mouth line.' },
      rise: { type: 'vec3', desc: 'Offset that brings the folded bud out through the surface before it spreads, in the facing frame [left, up, forward] (default [0, 0, 0.46 x scale]).' },
      out: { type: 'vec3', desc: 'Offset of the lips at full pucker from the stowed centre, in the facing frame (default [0, 0.11 x scale, 0.65 x scale]).' },
      peck: { type: 'vec3', default: [0, 0.02, 0.25], desc: "The smooch's peck from full pucker, in the facing frame." },
      rootHold: { type: 'vec3', desc: 'Root offset every kiss clip holds (the idle crouch), so a kiss reaction never pops the body.' },
      swoon: { type: 'object', default: {}, desc: '{keys, moves, root}: the unit\'s own reaction merged into swoon (body rock, drooping limbs).' },
      victory: { type: 'object', default: {}, desc: '{keys, moves, root}: the unit\'s own wiggle merged into victory.' },
      controls: { type: 'object', default: {}, desc: 'The unit\'s key map for the sidecar: {swing, lift, reach: {bone | bones, axis, min, max (radians) or degrees: [min, max], speed, wrap} or {bone, move, dist}, grab: bone}. Missing entries are null (the game skips them).' },
      unit: { type: 'string', desc: 'Game unit key for the sidecar (the file is assets/kiss/<unit>.json).' },
      model: { type: 'string', desc: 'Model (GLB) name for the sidecar.' },
      labels: { type: 'object', desc: 'Sidecar labels {swing, lift, reach, grab, door}.' },
      notes: { type: 'string', desc: 'Sidecar notes: what E/D, R/F, T/G and H do on this unit.' },
      lipsReach: { type: 'number', default: 1.2, desc: 'Sidecar lipsReach.' },
      contract: { type: 'bool', default: true, desc: 'Emit a contract op: lips (and the door) as runtime bones, the five clips required with their lengths, pucker / smooch / unpucker animating only the lips and the door.' },
    },
    build: kissLips,
  },
  turret_muzzle: {
    summary: 'A turret the game drives: slewing ring, house, gun on a pitch hinge, muzzle ring and the yaw / pitch / muzzle bones declared as runtime bones, with the yaw sweep in the contract.',
    params: {
      at: { type: 'point', required: true, desc: `Centre of the ring, on top of what it stands on: ${PT}.` },
      bone: { type: 'string', desc: 'Bone the fixed race sits on (default: the bone `at` refers to).' },
      radius: { type: 'number', default: 0.8, desc: 'Ring radius in metres; the house and gun are sized from it.' },
      ringHeight: { type: 'number', default: 0.1, desc: 'Height of the ring.' },
      house: { type: 'any', default: {}, desc: '{size: [x, y, z], chamfer} of the house on the ring, or false for none.' },
      barrel: { type: 'object', default: {}, desc: '{length, radius} of the gun (default 1.6 x and 0.11 x the ring radius).' },
      pitch: { type: 'object', default: {}, desc: '{min, max} elevation in degrees (default -5..35; + raises the gun).' },
      recoil: { type: 'bool', default: false, desc: 'Add a recoil slide carrying the barrel (for a fire clip).' },
      bolts: { type: 'number', default: 16, desc: 'Bolts round the ring (0 = none).' },
      names: { type: 'object', default: {}, desc: '{yaw, pitch, muzzle, recoil} bone names (no dots).' },
      footprint: { type: 'any', desc: '[x, z] full size: the module refuses a turret whose sweep leaves it at any heading.' },
      prefix: { type: 'string', desc: "Material prefix (default: the doc's commonest material prefix, else 'kit_')." },
      color: { type: 'color', default: '#c9c6bb', desc: 'House colour (<prefix>turret).' },
      gunColor: { type: 'color', default: '#4a5058', desc: 'Gun colour (<prefix>gun).' },
      ringColor: { type: 'color', default: '#2c3036', desc: 'Ring colour (<prefix>ring).' },
      contract: { type: 'bool', default: true, desc: 'Emit a contract op: yawSweep, runtime and unkeyed bones, fire animating only bones under pitch.' },
    },
    build: turretMuzzle,
  },
};

// closest names to a mistyped one: " (did you mean 'scale'?)" or ''
function suggest(name, names) {
  const dist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  const n = String(name).toLowerCase(), best = names.map((k) => [k.toLowerCase().startsWith(n) || n.startsWith(k.toLowerCase()) ? 0.5 : dist(n, k.toLowerCase()), k]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(2, n.length / 3) ? ` (did you mean '${best[1]}'?)` : '';
}
const TYPE_OK = {
  number: (v) => typeof v === 'number' && Number.isFinite(v), string: (v) => typeof v === 'string', bool: (v) => typeof v === 'boolean', object: isObj, any: () => true,
  point: (v) => typeof v === 'string' || isObj(v) || (Array.isArray(v) && v.length === 3), vec3: (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x)),
  dir: (v) => typeof v === 'string' || typeof v === 'number' || (Array.isArray(v) && v.length === 3), strings: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'), color: (v) => typeof v === 'string' || Array.isArray(v), enum: (v) => typeof v === 'string',
};
// Attach a module: attachModule(ctx, {kind, ...params}) -> { kind, ops, sidecar, notes, params (as resolved), bones,
// parts, contract (the module's own fragment), audit? }. Throws with what to fix: an unknown kind lists the kinds, an
// unknown or mistyped param names the closest one, a wrong type says what the param takes.
export function attachModule(ctx, spec) {
  if (!isObj(spec) || typeof spec.kind !== 'string') throw new Error(`attachModule: {kind, ...params}; kinds: ${Object.keys(MODULES).join(', ')}`);
  const { kind, op, ...given } = spec, mod = MODULES[kind];
  if (!mod) throw new Error(`attachModule: unknown kind '${kind}'${suggest(kind, Object.keys(MODULES))}. Kinds: ${Object.entries(MODULES).map(([k, m]) => `${k} (${m.summary.split(':')[0].split('.')[0]})`).join('; ')}`);
  const params = {};
  for (const [k, v] of Object.entries(given)) {
    const def = mod.params[k];
    if (!def) throw new Error(`${kind}: unknown param '${k}'${suggest(k, Object.keys(mod.params))}. Params: ${Object.keys(mod.params).join(', ')}`);
    if (v == null) continue;
    if (!TYPE_OK[def.type](v)) throw new Error(`${kind}.${k}: ${def.type}${def.enum ? ` (${def.enum.join(' | ')})` : ''}, got ${JSON.stringify(v)}. ${def.desc}`);
    if (def.enum && !def.enum.includes(v)) throw new Error(`${kind}.${k}: one of ${def.enum.join(', ')}, got '${v}'${suggest(v, def.enum)}`);
    params[k] = v;
  }
  for (const [k, def] of Object.entries(mod.params)) {
    if (params[k] === undefined && def.default !== undefined) params[k] = JSON.parse(JSON.stringify(def.default));
    if (params[k] === undefined && def.required) throw new Error(`${kind}: '${k}' is required. ${def.desc}`);
  }
  const out = mod.build(normCtx(ctx), params);
  return { kind, params, ...out, ops: JSON.parse(JSON.stringify(out.ops)), sidecar: JSON.parse(JSON.stringify(out.sidecar)) };
}
// the catalogue as text, for guide {topic: 'kit'} and the attach_module op's description
export const moduleDocs = () => Object.entries(MODULES).map(([k, m]) => `${k}: ${m.summary}\n${Object.entries(m.params).map(([n, d]) => `  ${n}${d.required ? '*' : ''} (${d.type}${d.default !== undefined ? `, default ${JSON.stringify(d.default)}` : ''}): ${d.desc}`).join('\n')}`).join('\n\n');
