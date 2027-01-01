// include: build a character from separate docs. A wardrobe of garments and a box of props, each modelled once.
//   wear (default): the other doc is a GARMENT (or hair, armour, a body part) authored on the same kind of skeleton.
//     Its shapes are refitted to THIS skeleton: every point becomes bone-relative (joint refs stay; loose [x,y,z]
//     points are re-expressed against the garment's own skeleton), and sizes scale with the height ratio. So one coat
//     doc dresses a tall mannequin and a short one, and follows later move_joint edits.
//   prop (socket, or bone + at): the other doc is an OBJECT in its own space (origin at its grip / base, +Y up,
//     front +Z). It is placed at the socket's frame and rides that bone rigidly (a purse in a hand, a corsage).
// Included shapes are ordinary shapes with ids <as>:<id> in groups <as>..., so they export as their own meshes
// (swap or hide an outfit in the engine) and edit_shape / remove_shape work on them.
// (No import of ops.js: ops imports this file and hands it replay.)
import { moveSkin } from './skinmap.js';
import fs from 'node:fs';
import path from 'node:path';
import { MODELS } from './paths.js';
import { tubeFront } from './tube.js';
import { add, sub, scale, dot, len, lerp, closestName, quatMul, quatRotate, quatFromEuler } from './math.js';
import { quatToEuler } from './rig.js';
import { resolveSockets } from './sockets.js';
import { freeRays, recolorWeb } from './membrane.js';

export const modelsDir = () => process.env.RF_MODELS || MODELS;
let replayFn = null;
export const setReplay = (fn) => { replayFn = fn; };
const stack = [];
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const REF = /^(.+)\.(head|tail|mid)$|^(.+)@(-?[\d.]+)$/;
export const refBone = (a) => { const m = typeof a === 'string' && REF.exec(a); return m ? m[1] || m[3] : null; };
export { resolve as resolveRef };
function resolve(byName, a) {
  if (Array.isArray(a)) return a.map(Number);
  if (a && typeof a === 'object') return add(resolve(byName, a.at), a.offset || [0, 0, 0]);
  const m = REF.exec(a), b = byName.get(m[1] || m[3]);
  if (!b) throw new Error(`unknown bone '${m[1] || m[3]}' in '${a}'`);
  return lerp(b.head, b.tail, m[2] ? (m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : 0.5) : Number(m[4]));
}
const yExtent = (bones) => { let lo = Infinity, hi = -Infinity; for (const b of bones) if (!b.control) for (const q of [b.head, b.tail]) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); } return hi - lo || 1; };

export function loadDoc(name) {
  if (!/^[\w.-]{1,64}$/.test(name)) throw new Error(`bad doc name '${name}'`);
  const f = path.join(modelsDir(), `${name}.rig.json`);
  if (!fs.existsSync(f)) {
    const have = fs.existsSync(modelsDir()) ? fs.readdirSync(modelsDir()).filter((x) => x.endsWith('.rig.json')).map((x) => x.replace(/\.rig\.json$/, '')) : [];
    const h = closestName(name, have);
    throw new Error(`include: no doc '${name}'${h ? `; did you mean '${h}'?` : ''}`);
  }
  if (stack.includes(name)) throw new Error(`include: '${name}' includes itself (${[...stack, name].join(' -> ')})`);
  stack.push(name);
  try { return { state: replayFn(JSON.parse(fs.readFileSync(f, 'utf8')).ops).state, mtime: fs.statSync(f).mtimeMs }; }
  finally { stack.pop(); }
}

// scale every length of a shape / solid primitive by k (points are handled by `pt`)
export function scaleDims(q, k) {
  for (const f of ['radius', 'radii', 'size', 'thickness', 'rounding', 'blend', 'tipRadius', 'chamfer', 'round', 'depth'])
    if (q[f] != null) q[f] = Array.isArray(q[f]) ? q[f].map((v) => (Array.isArray(v) ? v.map((x) => r5(x * k)) : r5(v * k))) : r5(q[f] * k);
  if (q.sections) q.sections = q.sections.map((s) => s.map((v, i) => (i === 1 || i === 2 || i === 4 || i === 5 ? r5(v * k) : v)));
  if (q.profile && (q.kind !== 'tube' || (!q.radii && Array.isArray(q.profile)))) q.profile = Array.isArray(q.profile[0][0]) ? q.profile.map((o) => o.map((s) => s.map((v) => r5(v * k)))) : q.profile.map((s) => s.map((v) => r5(v * k)));
  if (q.spots?.size != null) q.spots = { ...q.spots, size: r5(q.spots.size * k) };
  if (q.displace) q.displace = { ...q.displace, amp: r5(q.displace.amp * k), ...(q.displace.scale != null ? { scale: r5(q.displace.scale * k) } : {}) };
  if (q.pattern?.step) q.pattern = { ...q.pattern, step: q.pattern.step.map((v) => r5(v * k)) };
}

function include(state, p) {
  if (!replayFn) throw new Error('include: not initialised');
  const src = loadDoc(p.doc), S = src.state, as = p.as || p.doc;
  if (S.person) throw new Error(`include: '${p.doc}' is a person (add_person), and a person is the model itself, not a part of one. Do it the other way round: start from the person and include the prop or garment there (include {doc:'sword', socket:'grip.R'}), or export both and place them side by side in the scene.`);
  if (!/^[\w.-]+$/.test(as)) throw new Error(`include.as: '${as}' may use letters, digits, _ . - only`);
  if (state.shapes.some((s) => String(s.id).startsWith(`${as}:`)) || state.solids.some((s) => s.name.startsWith(`${as}_`))) throw new Error(`include: something is already included as '${as}' (pass another "as", or remove it first)`);
  const host = new Map(state.bones.map((b) => [b.name, b])), sb = new Map(S.bones.map((b) => [b.name, b]));
  const notes = [];
  const prop = p.socket != null || p.bone != null;
  // ---- where each source point goes
  let pt, k, rotOf = null, vec = null, propBone = null;
  if (prop) {
    let O, q, grown = 1; // (a socket's own scale)
    if (p.socket != null) {
      const all = resolveSockets(state, state.bones, null), sk = all.find((x) => x.name === p.socket);
      if (!sk) { const h = closestName(p.socket, all.map((x) => x.name)); throw new Error(`include: no socket '${p.socket}'${h ? `; did you mean '${h}'?` : all.length ? ` (sockets: ${all.map((x) => x.name).join(', ')})` : ' (add_socket or template_sockets first)'}`); }
      if (state.sockets.find((x) => x.name === p.socket).surface) notes.push(`socket '${p.socket}' sits on the skin, which is only known after a build: the prop is placed at its joint point (give the socket an explicit at/offset for a baked-in prop)`);
      O = sk.position; q = sk.rotation; propBone = sk.bone; grown = sk.scale || 1;
    } else {
      if (!host.has(p.bone)) { const h = closestName(p.bone, [...host.keys()]); throw new Error(`include: unknown bone '${p.bone}'${h ? `; did you mean '${h}'?` : ''}`); }
      propBone = p.bone; O = p.at != null ? resolve(host, p.at) : host.get(p.bone).head; q = [0, 0, 0, 1];
    }
    if (p.rotation) q = quatMul(q, quatFromEuler(p.rotation));
    if (p.offset) O = add(O, quatRotate(q, p.offset));
    k = (p.scale || 1) * grown;
    const bh = host.get(propBone).head;
    pt = (a) => ({ at: `${propBone}.head`, offset: sub(add(O, quatRotate(q, scale(resolve(sb, a), k))), bh).map(r5) });
    rotOf = (e) => quatToEuler(quatMul(q, quatFromEuler(e || [0, 0, 0]))).map((v) => Math.round(v * 100) / 100);
    vec = (v) => quatRotate(q, v).map(r5);
  } else {
    if (!S.bones.length) throw new Error(`include: '${p.doc}' has no skeleton to fit by; to place an object give socket (or bone + at)`);
    k = (yExtent(state.bones) / yExtent(S.bones)) * (p.scale || 1);
    const body = S.bones.filter((b) => !b.control);
    const need = (bn, what) => { if (!host.has(bn)) throw new Error(`include: '${p.doc}' ${what} uses bone '${bn}', which this skeleton does not have${closestName(bn, [...host.keys()]) ? ` (nearest: '${closestName(bn, [...host.keys()])}')` : ''}. Garments fit skeletons with the same bone names`); return bn; };
    pt = (a, hint) => {
      if (typeof a === 'string') { need(refBone(a), 'a point'); return a; }
      if (a && typeof a === 'object' && !Array.isArray(a)) { const inner = pt(a.at, hint); return typeof inner === 'string' ? { at: inner, offset: (a.offset || [0, 0, 0]).map((v) => r5(v * k)) } : { at: inner.at, offset: add(inner.offset, (a.offset || [0, 0, 0]).map((v) => v * k)).map(r5) }; }
      // a loose point: re-express it against the garment's own skeleton (its owner bone, else the nearest)
      let b = hint && sb.get(hint);
      // (a point on the centre line belongs to a centre bone: a hem point must not hang off the left shin)
      const pool = Math.abs(a[0]) < 1e-4 && body.some((c) => Math.abs(c.head[0]) < 1e-6 && Math.abs(c.tail[0]) < 1e-6) ? body.filter((c) => Math.abs(c.head[0]) < 1e-6 && Math.abs(c.tail[0]) < 1e-6) : body;
      if (!b) { let bd = Infinity; for (const c of pool) { const ab = sub(c.tail, c.head), t = Math.max(0, Math.min(1, dot(sub(a, c.head), ab) / (dot(ab, ab) || 1e-12))), d = len(sub(a, lerp(c.head, c.tail, t))); if (d < bd) { bd = d; b = c; } } }
      const ab = sub(b.tail, b.head), t = Math.max(-0.5, Math.min(1.5, dot(sub(a, b.head), ab) / (dot(ab, ab) || 1e-12)));
      need(b.name, 'a point');
      return { at: `${b.name}@${r5(t)}`, offset: sub(a, lerp(b.head, b.tail, t)).map((v) => r5(v * k)) };
    };
  }
  // ---- groups, materials
  const want = (g) => (!p.only || p.only.includes(g)) && !(p.skip || []).includes(g);
  const srcGroups = [...new Set(S.shapes.map((s) => s.group || 'body'))];
  for (const g of [...(p.only || []), ...(p.skip || [])]) if (!srcGroups.includes(g)) throw new Error(`include: '${p.doc}' has no group '${g}' (groups: ${srcGroups.join(', ') || 'none'})`);
  const live = srcGroups.filter(want);
  const groupName = (g) => (live.length === 1 || g === 'body' ? as : `${as}_${g}`);
  const matMap = new Map();
  const mat = (name) => {
    if (name == null || !S.materials?.[name]) return name; // a preset
    if (matMap.has(name)) return matMap.get(name);
    let to = name;
    if (state.materials[name] && JSON.stringify(state.materials[name]) !== JSON.stringify(S.materials[name])) to = `${as}_${name}`;
    state.materials[to] = { ...S.materials[name], ...(S.materials[name].base && S.materials[S.materials[name].base] ? { base: mat(S.materials[name].base) } : {}) };
    if (state.materials[to].skin) state.materials[to].skin = moveSkin(state.materials[to].skin, k, (a) => resolve(host, pt(a)).map(r5));
    matMap.set(name, to);
    return to;
  };
  const recolor = (c) => (c != null && p.recolor && typeof c === 'string' && p.recolor[c] != null ? p.recolor[c] : c);
  // ---- shapes
  let nShapes = 0, nSolids = 0;
  const groups = new Set();
  for (const s0 of S.shapes) {
    const g0 = s0.group || 'body';
    if (!want(g0)) continue;
    const s = structuredClone(s0);
    s.id = `${as}:${s0.id}`; s.group = groupName(g0); groups.add(s.group);
    if (s.mode === 'shell') { s.thickness = r5(s.thickness * k); s.lining = recolor(s.lining); if (s.liningMaterial) s.liningMaterial = mat(s.liningMaterial); state.shapes.push(s); nShapes++; continue; }
    for (const f of ['center', 'from', 'to']) if (s[f] != null) s[f] = pt(s[f], s0.bone);
    if (Array.isArray(s.via)) s.via = s.via.map((q) => pt(q, s0.bone));
    scaleDims(s, k);
    s.color = recolor(s.color); if (s.material) s.material = mat(s.material);
    if (prop) {
      s.bone = propBone; delete s.bones; s.rigid = true;
      if (s.rotation || ['box', 'ellipsoid', 'torus'].includes(s.kind)) s.rotation = rotOf(s.rotation);
      if (s.kind === 'loft') s.front = vec(typeof s.front === 'string' ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }[s.front] : s.front || [0, 0, 1]);
    } else {
      if (s.bone) s.bone = host.has(s.bone) ? s.bone : (() => { throw new Error(`include: shape '${s0.id}' of '${p.doc}' is on bone '${s0.bone}', which this skeleton does not have. Garments fit skeletons with the same bone names`); })();
      if (s.bones) s.bones = s.bones.filter((b) => host.has(b));
    }
    state.shapes.push(s); nShapes++;
  }
  // ---- solids
  const walk = (n, fn) => { if (n.prim) fn(n.prim); else for (const c of Object.values(n)[0]) walk(c, fn); };
  for (const d0 of S.solids) {
    const d = structuredClone(d0);
    d.name = `${as}_${d0.name}`; if (d.web) d.web = `${as}_${d.web}`;
    walk(d.csg, (q) => {
      if (q.pose != null) throw new Error(`include: solid '${d0.name}' of '${p.doc}' is authored in pose '${q.pose}'. Posed solids can't be included yet (the pose belongs to that doc's skeleton)`);
      for (const f of ['center', 'from', 'to']) if (q[f] != null) q[f] = pt(q[f], d0.bone);
      const f0 = q.kind === 'tube' && prop ? q.front ?? tubeFront(q.points.slice(0, 2).map((a) => resolve(sb, a))) : null;
      if (q.points) q.points = q.points.map((a) => pt(a, d0.bone));
      if (q.pattern?.center != null) q.pattern = { ...q.pattern, center: pt(q.pattern.center, d0.bone) };
      scaleDims(q, k);
      for (const f of ['tipColor', 'edgeColor']) if (q[f] != null) q[f] = recolor(q[f]);
      for (const f of ['sideColors', 'colors']) if (q[f]) q[f] = q[f].map(recolor);
      if (q.kind === 'membrane' || q.kind === 'feathers' || q.kind === 'cloud') recolorWeb(q, recolor);
      if (f0) {
        const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }, turn = (f) => vec(typeof f === 'string' ? AX[f] : f);
        q.front = Array.isArray(f0) && typeof f0[0] !== 'number' ? f0.map(turn) : turn(f0);
      }
      if (prop) {
        if (q.rotation || ['box', 'extrude'].includes(q.kind)) q.rotation = rotOf(q.rotation);
        if (q.pattern?.step) q.pattern = { ...q.pattern, step: vec(q.pattern.step) };
        if (q.pattern?.axis) q.pattern = { ...q.pattern, axis: vec(typeof q.pattern.axis === 'string' ? { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[q.pattern.axis] : q.pattern.axis) };
      }
    });
    d.color = recolor(d.color); if (d.material) d.material = mat(d.material);
    if (prop) { d.bone = propBone; delete d.bones; }
    else if (d.bones?.some((b) => !host.has(b))) throw new Error(`include: solid '${d0.name}' of '${p.doc}' bends along ${d0.bones.join(', ')}, which this skeleton does not all have`);
    else if (d.bone && !host.has(d.bone)) throw new Error(`include: solid '${d0.name}' of '${p.doc}' is on bone '${d0.bone}', which this skeleton does not have`);
    state.solids.push(d); nSolids++;
  }
  if (!prop) for (const b of S.bones) if (b.fan && host.get(b.name) && !host.get(b.name).fan) Object.assign(host.get(b.name), { fan: structuredClone(b.fan), noSkin: true }); // (feathers fold by themselves here too)
  if (!prop) freeRays(state, S.solids.filter((d) => d.web && d.csg.prim?.kind === 'tube').flatMap((d) => d.bones || []));
  if (!nShapes && !nSolids) throw new Error(`include: '${p.doc}' has nothing to include${p.only || p.skip ? ' in those groups' : ''}`);
  // ---- the garment's own mesh settings travel with it (its fine voxels, its triangle reserve)
  const gd = {}, gt = {};
  for (const g of live) {
    const e = S.settings.groupDetail?.[g] ?? S.settings.detail;
    if (e) gd[groupName(g)] = r5(e * k);
    if (S.settings.groupTris?.[g]) gt[groupName(g)] = S.settings.groupTris[g];
  }
  if (Object.keys(gd).length) state.settings.groupDetail = { ...gd, ...(state.settings.groupDetail || {}) };
  if (Object.keys(gt).length) state.settings.groupTris = { ...gt, ...(state.settings.groupTris || {}) };
  if (S.insides?.length) notes.push(`the insides of '${p.doc}' (add_insides) were not carried over: run add_insides here on the included material`);
  if (S.morphs?.length) notes.push(`${S.morphs.length} morphs of '${p.doc}' were not carried over`);
  if (prop && S.bones.length > 1) notes.push(`'${p.doc}' has ${S.bones.length} bones of its own; as a baked-in prop it rides '${propBone}' in one piece (attach it at runtime to keep its moving parts)`);
  state.includes = [...(state.includes || []), { doc: p.doc, as, mtime: src.mtime }, ...(S.includes || [])]; // (and whatever it included)
  return { included: p.doc, as, mode: prop ? 'prop' : 'wear', ...(prop ? { bone: propBone } : { scale: r5(k) }), shapes: nShapes, solids: nSolids, groups: [...groups], ...(matMap.size ? { materials: [...matMap.values()] } : {}), ...(notes.length ? { notes } : {}) };
}

export const INCLUDE_OPS = {
  include: {
    group: 'compose',
    summary: 'Compose from separate docs: clothing, hair, armour and props are modelled once and reused. WEAR (default): a garment doc authored on a skeleton with the same bone names is refitted to this one (points become bone-relative, sizes scale with the height ratio). PROP (socket, or bone + at): an object doc (origin at its grip, +Y up, front +Z) is placed at that socket and rides its bone rigidly. Shapes arrive as <as>:<id> in groups <as>..., so each garment is its own mesh in the GLB and can still be edited here. Solids come too, as <as>_<name> (edit_solid / remove_solid by that name) on the bones of the same names (a prop\'s solids ride the bone it is placed on); a solid authored in a pose cannot be included.',
    params: {
      doc: { type: 'string', required: true, desc: 'The doc to include.' },
      as: { type: 'string', desc: 'Prefix for its ids and mesh groups (default the doc name).' },
      socket: { type: 'string', desc: 'PROP: place it at this socket of this doc.' },
      bone: { type: 'string', desc: 'PROP: or ride this bone...' },
      at: { type: 'point', desc: '...at this point (default the bone head).' },
      rotation: { type: 'vec3', desc: 'PROP: extra euler degrees XYZ in the socket frame.' },
      offset: { type: 'vec3', desc: 'PROP: extra shift in the socket frame (metres).' },
      scale: { type: 'number', desc: 'Size multiplier (wear: on top of the automatic height ratio; a looser fit = 1.05).' },
      only: { type: 'strings', desc: 'Just these groups of the doc.' },
      skip: { type: 'strings', desc: 'All but these groups.' },
      recolor: { type: 'object', desc: 'Colour swaps {from: to} on its shapes (the same coat in another colourway).' },
    },
    example: { op: 'include', doc: 'coat_buxkin', as: 'coat', recolor: { '#b08a5c': '#27344d' } },
    apply: include,
  },
};

// Has any doc this state included changed on disk since it was replayed?
export function includesChanged(state) {
  for (const i of state.includes || []) {
    const f = path.join(modelsDir(), `${i.doc}.rig.json`);
    if (!fs.existsSync(f) || fs.statSync(f).mtimeMs !== i.mtime) return true;
  }
  return false;
}
