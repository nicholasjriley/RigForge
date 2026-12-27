// Sockets: named attach points on bones (grip.R, head_top, back, saddle...) for weapons, hats, riders, effects.
// In the GLB each one is an empty node socket_<name>, a child of its bone node, placed and turned so that a prop
// modelled in rig-forge's conventions (+Y up, front +Z, origin at its grip / base) drops in by parenting it to the
// socket: Godot imports it as a BoneAttachment3D, Unity/three.js as a transform under the bone.
// (No import from ops.js: ops imports this file for SOCKET_OPS, and the cycle would break whichever loads first.)
import { add, sub, dot, cross, norm, len, lerp, mirrorName, closestName, quatMul, quatFromEuler, segClosest, r4 } from './math.js';

const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const isDir = (v) => v === 'bone' || v === '-bone' || v in AX || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number') && Math.hypot(...v) > 1e-9);
const mirDir = (v) => (Array.isArray(v) ? [-v[0], v[1], v[2]] : v === 'x' ? '-x' : v === '-x' ? 'x' : v);
const mirAt = (a) => (Array.isArray(a) ? [-a[0], a[1], a[2]] : typeof a === 'string' ? mirrorName(a) : a && typeof a === 'object' ? { at: mirAt(a.at), ...(a.offset ? { offset: [-a.offset[0], a.offset[1], a.offset[2]] } : {}) } : a);
const refBone = (a) => (typeof a === 'string' ? (/^(.+)\.(head|tail|mid)$/.exec(a) || /^(.+)@(-?[\d.]+)$/.exec(a) || [])[1] || null : a && typeof a === 'object' && !Array.isArray(a) ? refBone(a.at) : null);
function point(byName, a) {
  if (Array.isArray(a)) return a.map(Number);
  if (a && typeof a === 'object') return add(point(byName, a.at), a.offset || [0, 0, 0]);
  const m = /^(.+)\.(head|tail|mid)$/.exec(a) || /^(.+)@(-?[\d.]+)$/.exec(a);
  if (!m) throw new Error(`bad point '${a}': use [x,y,z], "bone.head|tail|mid", "bone@0.3" or {at, offset}`);
  const b = byName.get(m[1]);
  if (!b) { const h = closestName(m[1], [...byName.keys()]); throw new Error(`unknown bone '${m[1]}' in '${a}'${h ? `; did you mean '${h}'?` : ''}`); }
  const t = m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : m[2] === 'mid' ? 0.5 : Number(m[2]);
  return lerp(b.head, b.tail, t);
}
function frameQuat(x, y, z) { // columns (x, y, z) -> quaternion [x, y, z, w]
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z, tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const l = Math.hypot(...q); return q.map((v) => v / l);
}

// ---------------------------------------------------------------- ops
export function addSocket(state, p) {
  state.sockets ||= [];
  const names = state.bones.map((b) => b.name), byName = new Map(state.bones.map((b) => [b.name, b]));
  if (!/^[\w.-]+$/.test(p.name)) throw new Error(`add_socket: name '${p.name}' may use letters, digits, _ . - only`);
  point(byName, p.at); // validates the ref now (resolved again at export, so it follows move_joint)
  const bone = p.bone || refBone(p.at);
  if (bone && !byName.has(bone)) { const h = closestName(bone, names); throw new Error(`add_socket ${p.name}: unknown bone '${bone}'${h ? `; did you mean '${h}'?` : ''}`); }
  // (a control bone is fine: a carried load rides the 'cargo' handle that the hands' IK targets hang from)
  for (const k of ['up', 'forward']) if (p[k] != null && !isDir(p[k])) throw new Error(`add_socket.${k}: expected [x,y,z], an axis ("x", "-z"...) or "bone"`);
  if (p.surface && Math.hypot(...p.surface) < 1e-9) throw new Error('add_socket.surface: give a direction, e.g. [0,0,-1] for the back');
  const s = { name: p.name, at: p.at, ...(bone ? { bone } : {}) };
  for (const k of ['surface', 'out', 'up', 'forward', 'rotate']) if (p[k] != null) s[k] = p[k];
  if (p.keep === 'forward') s.keep = 'forward';
  if (p.scale != null) { if (!(p.scale > 0 && Number.isFinite(p.scale))) throw new Error(`add_socket ${p.name}: scale is a number above 0`); if (p.scale !== 1) s.scale = p.scale; }
  const i = state.sockets.findIndex((x) => x.name === s.name);
  if (i >= 0) state.sockets[i] = s; else state.sockets.push(s); // same name = replace (handy while tuning)
  return { socket: s.name, ...(i >= 0 ? { replaced: true } : {}) };
}
function mirrorSocket(p) {
  const m = { ...p, name: mirrorName(p.name), at: mirAt(p.at) };
  if (p.bone) m.bone = mirrorName(p.bone);
  for (const k of ['surface', 'up', 'forward']) if (p[k] != null) m[k] = mirDir(p[k]);
  if (p.rotate) m.rotate = [p.rotate[0], -p.rotate[1], -p.rotate[2]];
  return m;
}

// Standard sockets per skeleton: what a game usually hangs things on. Only those whose bones exist are added.
//   grip: a held item's +Y (blade, staff, torch flame) points forward (+Z) out of the fist, its +Z up
//   back / hip / chest: on the skin surface, prop +Y up, +Z facing outward from the body
const PRESETS = [
  { name: 'grip.L', at: 'hand.L@0.55', up: 'z', forward: 'y', note: 'held item: its +Y points forward out of the fist' },
  { name: 'grip.R', at: 'hand.R@0.55', up: 'z', forward: 'y' },
  { name: 'head_top', at: 'head.mid', surface: [0, 1, 0], up: 'y', forward: 'z', note: 'hat, crown, halo' },
  { name: 'back', at: 'chest.mid', surface: [0, 0, -1], up: 'y', forward: '-z', note: 'sheathed weapon, backpack, wings' },
  { name: 'hip.L', at: 'hips.mid', surface: [1, 0, 0], up: 'y', forward: 'x', note: 'belt items, holster' },
  { name: 'hip.R', at: 'hips.mid', surface: [-1, 0, 0], up: 'y', forward: '-x' },
  { name: 'chest_front', at: 'chest.mid', surface: [0, 0, 1], up: 'y', forward: 'z', note: 'badge, lamp, hit-effect origin' },
  { name: 'saddle', at: 'spine.mid', surface: [0, 1, 0], up: 'y', forward: 'z', quadruped: true, note: 'rider, pack, saddle' },
  { name: 'mouth', at: 'jaw.tail', up: 'z', forward: 'y', note: 'carried item, breath effect' },
  { name: 'tail_tip', at: '<last tail>.tail', up: 'bone', forward: 'y' },
  { name: 'top', at: '<root>.mid', surface: [0, 1, 0], up: 'y', forward: 'z', creature: true, note: 'rider, pack, marker on a creature without a chest (crab, fish, octopus)' },
];
export const SOCKET_OPS = {
  add_socket: {
    group: 'sockets',
    summary: 'A named attach point on a bone (grip.R, head_top, back...), exported as an empty node socket_<name> under the bone in the GLB: parent a weapon / hat / rider / effect to it in the engine and it follows every clip. A prop modelled in rig-forge conventions (+Y up, front +Z, origin at its grip or base) lines up with no extra rotation; render attach previews it.',
    params: {
      name: { type: 'string', required: true, desc: 'Socket name (grip.R, head_top...). The same name again replaces it.' },
      at: { type: 'point', required: true, desc: 'Where: a joint ref "hand.R.mid" / "spine@0.3", [x,y,z], or {at, offset}.' },
      bone: { type: 'string', desc: 'Bone it rides (default: the bone in the at ref, else the nearest bone).' },
      surface: { type: 'vec3', desc: 'Push the socket out along this direction onto the skin (e.g. [0,0,-1] = the back surface; resolved on the built mesh).' },
      out: { type: 'number', desc: 'With surface: metres beyond the skin (a scabbard standoff); negative = sunk in.' },
      up: { type: 'dir', default: 'y', desc: 'World direction (bind pose) the attached prop\'s +Y points: [x,y,z], an axis "x".."-z", or "bone" (along the bone, head to tail).' },
      forward: { type: 'dir', default: 'z', desc: 'World direction the prop\'s +Z (its front) faces; made perpendicular to up (or keep:"forward").' },
      keep: { type: 'enum', enum: ['up', 'forward'], default: 'up', desc: 'Which direction stays exact; the other is tilted to be perpendicular. forward = aim the prop exactly, e.g. a gun barrel along the hand: forward:"bone", up:"y", keep:"forward".' },
      rotate: { type: 'vec3', desc: 'Extra euler degrees XYZ in the socket\'s own frame (fine-tuning after a render with attach).' },
      scale: { type: 'number', desc: 'Whatever is parented here is drawn at this size (default 1), so ONE hat, scarf or pack fits a whole cast: model it for a head of a set width, and give each character its own head width / that width.' },
      mirror: { type: 'bool', default: false, desc: 'Also add the mirrored socket (.L <-> .R, x -> -x).' },
    },
    example: { op: 'add_socket', name: 'grip.R', at: 'hand.R@0.55', up: 'z', forward: 'y', mirror: true },
    apply(state, p) {
      const r = addSocket(state, p);
      if (!p.mirror) return r;
      const m = mirrorSocket(p);
      if (m.name === p.name) throw new Error(`add_socket mirror: '${p.name}' has no side (.L/.R) to mirror`);
      return { ...r, mirror: addSocket(state, m).socket };
    },
  },
  remove_socket: {
    group: 'sockets', summary: 'Remove sockets by name (patterns allowed: "grip.*").',
    params: { name: { type: 'strings', required: true, desc: 'Socket name(s) or patterns.' } },
    apply(state, p) {
      const pats = p.name.map((g) => new RegExp('^' + g.split('').map((c) => (c === '*' ? '.*' : c.replace(/[.+^${}()|[\]\\/?]/g, '\\$&'))).join('') + '$'));
      const before = (state.sockets || []).length;
      state.sockets = (state.sockets || []).filter((s) => !pats.some((re) => re.test(s.name)));
      if (state.sockets.length === before) { const h = closestName(p.name[0], (state.sockets || []).map((s) => s.name)); throw new Error(`remove_socket: no socket matches '${p.name.join("', '")}'${h ? `; did you mean '${h}'?` : ''}`); }
      return { removed: before - state.sockets.length };
    },
  },
  template_sockets: {
    group: 'sockets',
    summary: `The standard sockets this skeleton has bones for: ${PRESETS.map((s) => s.name).join(', ')} (grips point a held item forward; back/hip/chest/head/saddle sit on the skin). Tune any of them with add_socket (same name replaces).`,
    params: {
      only: { type: 'strings', desc: 'Just these presets (names).' },
      skip: { type: 'strings', desc: 'Leave these out.' },
    },
    apply(state, p) {
      const byName = new Map(state.bones.map((b) => [b.name, b])), quad = state.template === 'quadruped';
      const tails = state.bones.filter((b) => /^tail_?\d+$/.test(b.name)).map((b) => b.name).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
      for (const n of [...(p.only || []), ...(p.skip || [])]) if (!PRESETS.some((s) => s.name === n)) { const h = closestName(n, PRESETS.map((s) => s.name)); throw new Error(`template_sockets: no preset '${n}'${h ? `; did you mean '${h}'?` : ''} (presets: ${PRESETS.map((s) => s.name).join(', ')})`); }
      const added = [];
      for (const pr of PRESETS) {
        if (p.only && !p.only.includes(pr.name)) continue;
        if (p.skip?.includes(pr.name)) continue;
        if (pr.quadruped && !quad) continue;
        if (pr.creature && ['humanoid', 'quadruped'].includes(state.template)) continue;
        const root = state.bones.find((b) => !b.parent && !b.control);
        const at = pr.at.replace('<last tail>', tails[tails.length - 1] || '?').replace('<root>', root?.name || '?');
        if (!byName.has(refBone(at)) || byName.get(refBone(at)).control) continue;
        // a quadruped's "back" is its saddle, and its hips point backwards: skip the biped body sockets
        if (quad && ['back', 'hip.L', 'hip.R', 'chest_front', 'grip.L', 'grip.R'].includes(pr.name)) continue;
        const { name, up, forward, surface } = pr;
        addSocket(state, { name, at, up, forward, ...(surface ? { surface } : {}) });
        added.push(name);
      }
      if (!added.length) throw new Error('template_sockets: this skeleton has none of the preset bones (hand.L/R, head, chest, hips, spine, jaw, tail_N, or a root bone for top); add sockets with add_socket');
      return { sockets: added };
    },
  },
};

// ---------------------------------------------------------------- resolve (bind pose, world space)
// bones: resolved bones (build or resolveBones). parts (optional): built parts, for surface sockets.
export function resolveSockets(state, bones, parts = null) {
  if (!state.sockets?.length) return [];
  const byName = new Map(bones.map((b) => [b.name, b]));
  const body = bones.filter((b) => !b.control);
  return state.sockets.map((s) => {
    const notes = [];
    let pos = point(byName, s.at);
    let bone = s.bone || refBone(s.at);
    if (!bone || !byName.has(bone)) { // nearest body bone to the point
      let bd = Infinity;
      for (const b of body) { const d = len(sub(pos, segClosest(pos, b.head, b.tail)[1])); if (d < bd) { bd = d; bone = b.name; } }
    }
    const b = byName.get(bone);
    const along = norm(sub(b.tail, b.head));
    const dir = (v) => (v === 'bone' ? along : v === '-bone' ? along.map((x) => -x) : typeof v === 'string' ? AX[v] : norm(v));
    let hit = null;
    if (s.surface && parts) {
      const d = norm(s.surface);
      hit = raycast(parts, pos, d);
      if (hit) pos = add(hit.point, d.map((x) => x * (s.out || 0)));
      else notes.push(`no skin along surface ${JSON.stringify(s.surface)} from ${JSON.stringify(pos.map(r4))}: left at the joint`);
    }
    // one direction stays exact (keep), the other is tilted to be perpendicular to it
    const ortho = (v, a) => sub(v, a.map((x) => x * dot(v, a)));
    const fix = (main, other) => {
      let o = ortho(other, main);
      if (len(o) < 1e-3) { // parallel: fall back to +Z, then +X
        notes.push(`${s.keep === 'forward' ? 'up' : 'forward'} is parallel to ${s.keep === 'forward' ? 'forward' : 'up'}; used another axis`);
        o = ortho([0, 0, 1], main);
        if (len(o) < 1e-3) o = ortho([1, 0, 0], main);
      }
      return norm(o);
    };
    let up = dir(s.up ?? 'y'), fw = dir(s.forward ?? 'z');
    if (s.keep === 'forward') up = fix(fw, up); else fw = fix(up, fw);
    let q = frameQuat(cross(up, fw), up, fw);
    if (s.rotate) q = quatMul(q, quatFromEuler(s.rotate));
    return { name: s.name, bone, position: pos.map(r4), rotation: q.map(r4), ...(s.scale ? { scale: s.scale } : {}), ...(hit ? { surface: r4(hit.t) } : {}), ...(notes.length ? { notes } : {}) };
  });
}
// Where a ray from inside the body leaves the skin. Hits are walked in order; the socket goes to the first EXIT
// (surface facing along the ray) that is followed by open air (>= 1.5 cm to the next surface, or nothing): a hip
// socket stops at the hip, not on the hand hanging beside it, while armour sitting on the skin is passed through.
// Moller-Trumbore over every triangle: a handful of sockets x ~20k tris.
function raycast(parts, o, d, gap = 0.015) {
  const hits = [];
  for (const p of parts) {
    const X = p.positions, I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const e1 = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]], e2 = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]];
      const pv = cross(d, e2), det = dot(e1, pv);
      if (Math.abs(det) < 1e-12) continue;
      const tv = [o[0] - X[a], o[1] - X[a + 1], o[2] - X[a + 2]], u = dot(tv, pv) / det;
      if (u < 0 || u > 1) continue;
      const qv = cross(tv, e1), v = dot(d, qv) / det;
      if (v < 0 || u + v > 1) continue;
      const tt = dot(e2, qv) / det;
      if (tt > 1e-5) hits.push({ t: tt, exit: dot(cross(e1, e2), d) > 0 });
    }
  }
  if (!hits.length) return null;
  hits.sort((x, y) => x.t - y.t);
  let pick = hits[hits.length - 1];
  for (let i = 0; i < hits.length; i++) if (hits[i].exit && (i === hits.length - 1 || hits[i + 1].t - hits[i].t >= gap)) { pick = hits[i]; break; }
  return { t: pick.t, point: add(o, d.map((x) => x * pick.t)) };
}
