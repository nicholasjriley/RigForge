// Surface anchors: a point ON a part's real surface, named instead of computed. A small model (or anyone) says
// {on: 'hull', side: 'front', uv: [0.5, 0.7]} and gets the point where a ray from that side first meets the hull, the
// surface normal there, and the bone the hull rides on. Works on boxes, sloped hulls, lofts and skinned flesh alike.
//   side: left (+X) | right (-X) | top (+Y) | bottom (-Y) | front (+Z) | back (-Z), or '+x' ... '-z'
//   uv: where across that side of the part's bounding box, 0..1 each, from the low to the high coordinate:
//       left/right faces u = z (back -> front), v = y (bottom -> top)
//       top/bottom faces u = x (right -> left), v = z (back -> front)
//       front/back faces u = x (right -> left), v = y (bottom -> top)
//   offset: metres out along the normal.
const SIDES = {
  left: [0, 1], right: [0, -1], top: [1, 1], bottom: [1, -1], front: [2, 1], back: [2, -1],
  '+x': [0, 1], '-x': [0, -1], '+y': [1, 1], '-y': [1, -1], '+z': [2, 1], '-z': [2, -1],
  up: [1, 1], down: [1, -1], under: [1, -1], rear: [2, -1], x: [0, 1], y: [1, 1], z: [2, 1],
};
const UV = [[2, 1], [0, 2], [0, 1]]; // per face axis: [u axis, v axis]
export const SIDE_NAMES = ['left', 'right', 'top', 'bottom', 'front', 'back'];
const MIRROR_SIDE = { left: 'right', right: 'left', '+x': '-x', '-x': '+x', x: '-x' };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const r5 = (v) => v.map((x) => Math.round(x * 1e5) / 1e5);
const vtx = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];

export function sideOf(side) {
  const s = SIDES[String(side ?? 'top').toLowerCase()];
  if (!s) throw new Error(`side '${side}': one of ${SIDE_NAMES.join(', ')} (or +x, -x, +y, -y, +z, -z)`);
  return s;
}
export const mirrorSide = (side) => MIRROR_SIDE[String(side).toLowerCase()] ?? side;

function dominant(p, i) { let j = -1, w = 0; for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q] > w) { w = p.weights[i * 4 + q]; j = p.joints[i * 4 + q]; } return j; }

// The triangles of `on`: a part name, a bone name (its rigid parts, else the skin it dominates), or a pattern with *.
export function trianglesOf(built, on) {
  const name = String(on);
  const re = name.includes('*') ? new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`) : null;
  const hit = (n) => (re ? re.test(n) : n === name);
  let parts = built.parts.filter((p) => hit(p.name));
  if (!parts.length) parts = built.parts.filter((p) => p.rigid && hit(p.rigid));
  // the name an add_part was given covers what it made (gun_receiver -> gun_receiver_body, _lid...): a small model put
  // three parts "on" the name it had just used and got "no surface" each time
  if (!parts.length && !re) parts = built.parts.filter((p) => p.name.startsWith(`${name}_`) || p.name.startsWith(`${name}.`));
  const tris = [];
  for (const p of parts) for (let t = 0; t < p.indices.length; t += 3) tris.push([p, t]);
  if (!tris.length) { // skin dominated by that bone
    const j = built.bones.findIndex((b) => hit(b.name));
    if (j >= 0) for (const p of built.parts) if (p.weights) for (let t = 0; t < p.indices.length; t += 3) if (dominant(p, p.indices[t]) === j) tris.push([p, t]);
  }
  if (!tris.length && !built.parts.length) throw new Error(`on '${name}': the model has nothing built yet (no solids or flesh): add a body first (add_solid, or new_model)`);
  if (!tris.length && built.bones.some((b) => hit(b.name))) throw new Error(`on '${name}': bone '${name}' has nothing built on it yet, so there is no surface to sit on. Put it on a part that exists (${built.parts.slice(0, 6).map((p) => p.name).join(', ')}${built.parts.length > 6 ? '...' : ''}), or place it with at:[x,y,z]`);
  if (!tris.length) {
    const names = [...new Set([...built.parts.map((p) => p.name), ...built.bones.map((b) => b.name)])];
    const close = names.filter((n) => n.toLowerCase().includes(name.toLowerCase().replace(/\*/g, ''))).slice(0, 8);
    throw new Error(`on '${name}': no part or bone of that name has a surface${close.length ? `. Close: ${close.join(', ')}` : `. Parts: ${names.slice(0, 12).join(', ')}${names.length > 12 ? '...' : ''}`}`);
  }
  return tris;
}

function boxOfTris(tris) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const [p, t] of tris) for (let k = 0; k < 3; k++) { const v = vtx(p.positions, p.indices[t + k]); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a]); } }
  return { lo, hi };
}

// First hit of the ray o + s d (s > 0) on the triangles: {s, point, normal (facing the ray), part}.
export function rayHit(tris, o, d) {
  let best = null;
  for (const [p, t] of tris) {
    const a = vtx(p.positions, p.indices[t]), b = vtx(p.positions, p.indices[t + 1]), c = vtx(p.positions, p.indices[t + 2]);
    const e1 = sub(b, a), e2 = sub(c, a), pv = cross(d, e2), det = dot(e1, pv);
    if (Math.abs(det) < 1e-14) continue;
    const inv = 1 / det, tv = sub(o, a), u = dot(tv, pv) * inv;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const qv = cross(tv, e1), v = dot(d, qv) * inv;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const s = dot(e2, qv) * inv;
    if (s > 1e-7 && (!best || s < best.s)) best = { s, p, n: cross(e1, e2) };
  }
  if (!best) return null;
  let n = norm(best.n);
  if (dot(n, d) > 0) n = n.map((x) => -x);
  return { s: best.s, point: o.map((x, k) => x + d[k] * best.s), normal: n, part: best.p };
}

const boneOf = (built, part, point) => {
  if (part.rigid) return part.rigid;
  if (!part.weights) return null;
  let bi = 0, bd = Infinity; // the nearest vertex's dominant bone
  for (let i = 0; i < part.positions.length / 3; i++) { const d = Math.hypot(...sub(vtx(part.positions, i), point)); if (d < bd) { bd = d; bi = i; } }
  const j = dominant(part, bi);
  return j >= 0 ? built.bones[j].name : null;
};

// Resolve an anchor {on, side?, uv?, offset?} on the built (bind pose) model.
// Returns { point, normal, along (a tangent: front-back on the sides and top, left-right on the front/back), bone, part, side, uv }.
export function surfacePoint(built, { on, side = 'top', uv = [0.5, 0.5], offset = 0, tris = null } = {}) {
  if (on == null) throw new Error('surface anchor needs on: a part or bone name');
  const [ax, sg] = sideOf(side);
  const T = tris || trianglesOf(built, on);
  const { lo, hi } = boxOfTris(T);
  const [ua, va] = UV[ax];
  const U = Array.isArray(uv) ? uv : [uv, 0.5];
  const o = [0, 0, 0];
  o[ua] = lo[ua] + (hi[ua] - lo[ua]) * Number(U[0] ?? 0.5);
  o[va] = lo[va] + (hi[va] - lo[va]) * Number(U[1] ?? 0.5);
  o[ax] = (sg > 0 ? hi[ax] : lo[ax]) + sg * 0.25;
  const d = [0, 0, 0]; d[ax] = -sg;
  let h = rayHit(T, o, d), moved = null;
  if (!h) { // a hole (a ring's middle) or a gap: the nearest uv that has surface, searched outward in rings
    const at = (du, dv) => { const q = [...o]; q[ua] += (hi[ua] - lo[ua]) * du; q[va] += (hi[va] - lo[va]) * dv; return q; };
    search: for (let r = 0.04; r <= 0.71; r += 0.04) for (let k = 0; k < 16; k++) {
      const du = r * Math.cos((k / 16) * 2 * Math.PI), dv = r * Math.sin((k / 16) * 2 * Math.PI), q = at(du, dv);
      const hh = rayHit(T, q, d);
      if (hh) { h = hh; moved = [Number(U[0] ?? 0.5) + du, Number(U[1] ?? 0.5) + dv].map((x) => Math.round(x * 100) / 100); break search; }
    }
  }
  if (!h) throw new Error(`on '${on}' side ${side}: no surface faces that way (its box spans x ${lo[0].toFixed(2)}..${hi[0].toFixed(2)}, y ${lo[1].toFixed(2)}..${hi[1].toFixed(2)}, z ${lo[2].toFixed(2)}..${hi[2].toFixed(2)})`);
  const point = h.point.map((x, k) => x + h.normal[k] * offset);
  // a tangent: along Z on the left/right/top faces, along X on the front/back faces, made perpendicular to the normal
  const pref = ax === 2 ? [1, 0, 0] : [0, 0, 1];
  let along = sub(pref, h.normal.map((x) => x * dot(pref, h.normal)));
  if (Math.hypot(...along) < 1e-6) along = sub([0, 1, 0], h.normal.map((x) => x * h.normal[1]));
  return { point: r5(point), normal: r5(h.normal), along: r5(norm(along)), bone: boneOf(built, h.part, h.point), part: h.part.name, side, uv: moved || U, ...(moved ? { moved: `nothing at uv [${U.join(', ')}] (a hole or gap there): placed at the nearest surface, uv [${moved.join(', ')}]` } : {}) };
}

// Snap a point onto the same surface along a normal (for the corners of a plate, the feet of a rail): the nearest hit
// within `reach` either way of p along n; p unchanged when nothing is there.
export function snapTo(tris, p, n, reach = 0.3) {
  const o = p.map((x, k) => x + n[k] * reach), h = rayHit(tris, o, n.map((x) => -x));
  return h && h.s < reach * 2 ? h.point : p;
}
