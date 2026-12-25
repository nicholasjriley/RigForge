// destruction_clip / destruction_set: bake core/destruct.js plans into clips on ANY doc whose parts ride on bones.
// Chunks come from add_building's record when there is one (exact chunk volumes), otherwise from the doc itself:
// every bone (not the root) that carries rigid solids / shapes, with its subtree, sized from the solids' own extents.
// The doc keeps only the op's handles; the keys are recomputed at replay, so changing a handle re-plans the clip.
// (No import of ops.js: ops imports this file.)
import { planDestruction, bakeKeys, summarise, MODES, DEFAULTS } from './destruct.js';
import { quatFromEuler, quatRotate, lerp, add, closestName } from './math.js';
import { textPolygons, textQuat, facingVec } from './font.js';

// --- a point param without ops.js: [x,y,z], "bone.head|tail|mid", "bone@t", {at, offset}
function pt(byName, a) {
  if (Array.isArray(a)) return a.map(Number);
  if (a && typeof a === 'object') return add(pt(byName, a.at), a.offset || [0, 0, 0]);
  const m = /^(.+)\.(head|tail|mid)$/.exec(a) || /^(.+)@(-?[\d.]+)$/.exec(a);
  const b = m && byName.get(m[1]);
  if (!b) return [0, 0, 0];
  const t = m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : m[2] === 'mid' ? 0.5 : Number(m[2]);
  return lerp(b.head, b.tail, t);
}
// axis-aligned bounds of a solid's CSG tree (approximate for rotated/patterned prims: their corners)
function primBounds(byName, node) {
  if (!node.prim) {
    const op = Object.keys(node)[0], kids = node[op].map((c) => primBounds(byName, c));
    if (op === 'subtract' || op === 'intersect') return kids[0];
    return kids.reduce(joinB, null);
  }
  const p = node.prim, corners = [];
  const boxCorners = (c, h, rot) => {
    const q = rot ? quatFromEuler(rot) : null;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const o = [sx * h[0], sy * h[1], sz * h[2]];
      corners.push(add(c, q ? quatRotate(q, o) : o));
    }
  };
  if (p.kind === 'box') boxCorners(pt(byName, p.center), p.size.map((v) => v / 2), p.rotation);
  else if (p.kind === 'sphere') boxCorners(pt(byName, p.center), [p.radius, p.radius, p.radius]);
  else if (p.kind === 'extrude') {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of p.profile) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const c = pt(byName, p.center), q = p.rotation ? quatFromEuler(p.rotation) : null;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [-p.depth / 2, p.depth / 2]) corners.push(add(c, q ? quatRotate(q, [x, y, z]) : [x, y, z]));
  } else if (p.kind === 'text') {
    const { width, height } = textPolygons(p.text, p), c = pt(byName, p.center), q = p.rotation ? quatFromEuler(p.rotation) : textQuat(facingVec(p.facing || 'z'));
    for (const x of [-width / 2, width / 2]) for (const y of [-height / 2, height / 2]) for (const z of [-p.depth / 2, p.depth / 2]) corners.push(add(c, quatRotate(q, [x, y, z])));
  } else if (p.kind === 'hull') {
    const r = p.radius || 0;
    for (const q of p.points) boxCorners(pt(byName, q), [r, r, r]);
  } else if (p.kind === 'tube') {
    const o = Array.isArray(p.profile) ? Math.max(...p.profile.flat(2).map(Math.abs)) : 1;
    p.points.forEach((q, i) => { const r = Math.max(...[p.radii?.[i] ?? 1].flat()) * o; boxCorners(pt(byName, q), [r, r, r]); });
  } else { // cylinder / cone / revolve: the two ends +- the largest radius
    const r = p.kind === 'revolve' ? Math.max(...p.profile.map((q) => q[0])) : Math.max(p.radius || 0, p.tipRadius || 0);
    boxCorners(pt(byName, p.from), [r, r, r]); boxCorners(pt(byName, p.to), [r, r, r]);
  }
  let b = corners.reduce((a, c) => joinB(a, { mn: c, mx: c }), null);
  if (p.pattern && b) { // the copies' bounds
    const q = p.pattern;
    if (q.step) b = joinB(b, { mn: b.mn.map((v, k) => v + q.step[k] * (q.count - 1)), mx: b.mx.map((v, k) => v + q.step[k] * (q.count - 1)) });
    else { const c = q.center != null ? pt(byName, q.center) : [0, 0, 0], r = Math.max(...b.mn.map((v, k) => Math.abs(v - c[k])), ...b.mx.map((v, k) => Math.abs(v - c[k]))); b = joinB(b, { mn: c.map((v) => v - r), mx: c.map((v) => v + r) }); }
  }
  return b;
}
const joinB = (a, b) => (!a ? b : !b ? a : { mn: a.mn.map((v, k) => Math.min(v, b.mn[k])), mx: a.mx.map((v, k) => Math.max(v, b.mx[k])) });

// The doc's chunks: [{name, c, e, level, head}] + notes.
export function chunksOf(state, { building = null, bones = null } = {}) {
  const byName = new Map(state.bones.map((b) => [b.name, b]));
  const notes = [];
  const blds = (state.buildings || []).filter((b) => !building || b.name === building);
  if (building && !blds.length) { const h = closestName(building, (state.buildings || []).map((b) => b.name)); throw new Error(`no building '${building}'${h ? `; did you mean '${h}'?` : ''}`); }
  if (blds.length && !bones) {
    return { chunks: blds.flatMap((b) => b.chunks.map((c) => ({ name: c.bone, c: c.c, e: c.e, level: c.level, head: byName.get(c.bone)?.head || c.c }))), notes, from: 'building' };
  }
  // generic: geometry per bone, rolled up to the chunk bones
  const geo = new Map();
  for (const s of state.solids) if (s.bone) geo.set(s.bone, joinB(geo.get(s.bone), primBounds(byName, s.csg)));
  for (const s of state.shapes || []) if (s.bone && s.mode !== 'subtract' && s.mode !== 'paint') {
    const c = pt(byName, s.center ?? s.from ?? `${s.bone}.mid`), r = Math.max(...[].concat(s.radius ?? 0), ...(s.radii || [0]), ...(s.size || [0]).map((v) => v / 2), 0.05);
    geo.set(s.bone, joinB(geo.get(s.bone), { mn: c.map((v) => v - r), mx: c.map((v) => v + r) }));
  }
  const roots = new Set(state.bones.filter((b) => !b.parent).map((b) => b.name));
  let pick;
  if (bones) {
    for (const n of bones) if (!byName.has(n)) { const h = closestName(n, [...byName.keys()]); throw new Error(`destruction: no bone '${n}'${h ? `; did you mean '${h}'?` : ''}`); }
    pick = bones;
  } else {
    // chunk bones: carry geometry, are not a root, and no ancestor is already a chunk (the subtree rides along)
    const has = (n) => geo.has(n);
    const anc = (n) => { const out = []; for (let b = byName.get(n)?.parent; b; b = byName.get(b)?.parent) out.push(b); return out; };
    pick = state.bones.filter((b) => !roots.has(b.name) && has(b.name) && !anc(b.name).some((a) => !roots.has(a) && has(a))).map((b) => b.name);
  }
  const chunks = [];
  for (const n of pick) {
    const b = byName.get(n);
    if (b.joint && (b.joint.type === 'hinge' || b.joint.type === 'slide')) { notes.push(`${n}: a ${b.joint.type} joint takes one number per key, not a free rotation: left out`); continue; }
    // the bone's own geometry plus its subtree's
    let bb = null; const stack = [n];
    while (stack.length) { const x = stack.pop(); bb = joinB(bb, geo.get(x)); for (const c of state.bones) if (c.parent === x) stack.push(c.name); }
    if (!bb) { notes.push(`${n}: no geometry`); continue; }
    chunks.push({ name: n, c: bb.mn.map((v, k) => (v + bb.mx[k]) / 2), e: bb.mn.map((v, k) => Math.max(0.02, (bb.mx[k] - v) / 2)), head: b.head });
  }
  if (!chunks.length) throw new Error('destruction: no chunks (bones below the root that carry solids or rigid shapes). Give each breakable piece its own bone, or name them in bones.');
  // levels: 3 m storeys from the lowest point
  const y0 = Math.min(...chunks.map((c) => c.c[1] - c.e[1]));
  for (const c of chunks) c.level = Math.max(0, Math.floor((c.c[1] - c.e[1] - y0) / 3 + 0.25));
  return { chunks, notes, from: 'bones' };
}

const H = {}; // handle params, from destruct.js DEFAULTS
const DESC = {
  dir: 'Blast / fall direction on the ground [x, z]: where the debris goes (default [0, 1] = toward +z).',
  origin: 'Point blast centre [x, y, z]: chunks fly away from it (overrides dir per chunk).',
  strength: 'Speed multiplier: 0.3 nudge, 1 big blast, 2+ nuke.', speed: 'm/s of a strength-1 explode at the top (14).', lift: 'Upward share of the push (1).',
  spread: 'Outward scatter from the centre (1).', spin: 'Tumble rate multiplier (1).', jitter: 'Per-chunk randomness 0..1 (0.35).', gravity: 'm/s^2 (9.81).',
  bounce: 'Restitution of the one bounce (0.25).', friction: 'Slide friction (0.6).', settle: 'Seconds to roll onto the nearest face (0.6).', delay: 'Start time (s).',
  waveSpeed: 'm/s of a passing shock wave: each chunk starts when it arrives (0 = all at once).', scatterDelay: 'Random extra start delay per chunk (0.12 s).',
  stagger: 'pancake: crush front slower than free fall by this (1.6).', keep: 'Levels below this stay standing (a stump).', fraction: 'Share of chunks that break (1).',
  side: 'blowoff: only chunks facing the blast more than this (-1..1).', shearLevel: 'shear: height share where the top breaks off (0.5).', pile: 'Rubble mound height / model height (0.12).',
  pileSpread: 'Mound radius / footprint radius (1.4).', bury: 'Share of a settled chunk sunk into the rubble (0.35).', restTilt: 'Random tilt (deg) a settled chunk keeps (25).', ground: 'Ground height (0).', toppleTime: 'topple: seconds to swing down (0 = from height).', toppleAngle: 'topple: swing degrees before impact (82).', breakAt: 'topple: share of the swing where it breaks up (0.8).',
};
for (const k of Object.keys(DEFAULTS)) if (k !== 'mode' && k !== 'dir' && k !== 'origin') H[k] = { type: 'number', desc: DESC[k] || k };
H.dir = { type: 'array', desc: DESC.dir }; H.origin = { type: 'array', desc: DESC.origin };

export function makeClip(state, p, name) {
  const { chunks, notes, from } = chunksOf(state, { building: p.building, bones: p.bones });
  const params = { mode: p.mode, seed: p.seed ?? 1 };
  for (const k of Object.keys(H)) if (p[k] != null) params[k] = p[k];
  if (params.dir && !(Array.isArray(params.dir) && params.dir.length === 2 && params.dir.every(Number.isFinite))) throw new Error('destruction.dir: [x, z] numbers');
  if (params.origin && !(Array.isArray(params.origin) && params.origin.length === 3 && params.origin.every(Number.isFinite))) throw new Error('destruction.origin: [x, y, z] numbers');
  const plan = planDestruction(chunks, params);
  const heads = Object.fromEntries(chunks.map((c) => [c.name, c.head]));
  const { quats, moves } = bakeKeys(plan, heads, { fps: p.keyRate ?? 20 });
  const duration = p.duration ?? plan.duration;
  state.clips = state.clips.filter((c) => c.name !== name);
  state.clips.push({ name, duration, loop: false, keys: {}, quats, moves, fps: p.fps ?? 15, destruction: { mode: p.mode, from } });
  state.destruction ||= {};
  state.destruction[name] = { ...params, chunks: chunks.length, duration };
  const broken = plan.records.filter((r) => !r.still).length;
  return { clip: name, mode: p.mode, chunks: chunks.length, broken, duration, pile: plan.pile, ...(notes.length ? { notes } : {}) };
}

const COMMON = {
  building: { type: 'string', desc: 'Which add_building (default: every building in the doc).' },
  bones: { type: 'strings', desc: 'Chunk bones to use instead (any rigged doc: each bone + its subtree is one rigid piece).' },
  seed: { type: 'number', default: 1, desc: 'Variation seed.' },
  keyRate: { type: 'number', desc: 'Keys per second while a chunk moves (20; impacts are keyed exactly).' },
  fps: { type: 'number', desc: 'GLB bake rate of the clip (15: debris arcs need few keys; a game can also evaluate core/destruct.js itself).' },
  ...H,
};

export const DESTRUCT_OPS = {
  destruction_clip: {
    group: 'buildings',
    summary: 'A one-shot destruction clip on ANY doc whose parts ride on bones (add_building chunks, a car\'s panels, a robot\'s plates): explode (blown along dir / out of origin), collapse (crumbles down and out), pancake (floors drop top-first and stack), topple (swings over the base edge toward dir, then breaks up), blowoff (only the blast-facing side goes), shear (the top breaks off and slides). Closed-form physics (core/destruct.js: flight, one bounce, slide, settle onto a face, rubble mound); the same file evaluates any direction/strength at runtime. Every handle has a default.',
    params: { name: { type: 'string', desc: 'Clip name (default the mode).' }, mode: { type: 'enum', enum: MODES, required: true, desc: MODES.join(' | ') }, duration: { type: 'number', desc: 'Clip length (default: until the last chunk settles).' }, ...COMMON },
    example: { op: 'destruction_clip', mode: 'explode', dir: [1, 0], strength: 1.2 },
    apply(state, p) { return makeClip(state, p, p.name || p.mode); },
  },
  destruction_set: {
    group: 'buildings',
    summary: 'The standard set of destruction clips for engines that only play baked clips: explode_<dir> and topple_<dir> for 4 (n e s w) or 8 directions, plus collapse and pancake, all with the same handles. Names: explode_n = blown toward +z ... (n +z, e +x, s -z, w -x).',
    params: { dirs: { type: 'number', default: 4, desc: '4 or 8 directions.' }, modes: { type: 'strings', default: ['explode', 'topple', 'collapse', 'pancake'], desc: 'Which modes; explode / topple / blowoff / shear get one clip per direction.' }, ...COMMON },
    apply(state, p) {
      if (![4, 8].includes(p.dirs)) throw new Error('destruction_set.dirs: 4 or 8');
      const D = p.dirs === 4 ? { n: [0, 1], e: [1, 0], s: [0, -1], w: [-1, 0] } : { n: [0, 1], ne: [0.7071, 0.7071], e: [1, 0], se: [0.7071, -0.7071], s: [0, -1], sw: [-0.7071, -0.7071], w: [-1, 0], nw: [-0.7071, 0.7071] };
      const out = [];
      for (const m of p.modes) {
        if (!MODES.includes(m)) throw new Error(`destruction_set.modes: '${m}' is not one of ${MODES.join(', ')}`);
        if (['explode', 'topple', 'blowoff', 'shear'].includes(m)) for (const [k, d] of Object.entries(D)) out.push(makeClip(state, { ...p, mode: m, dir: d }, `${m}_${k}`).clip);
        else out.push(makeClip(state, { ...p, mode: m }, m).clip);
      }
      return { clips: out };
    },
  },
};
export { summarise };

// For export: chunks (bone, centre, half extents, level), building facts and the baked clips' handles, or null.
export function destructionData(state) {
  if (!state.buildings?.length && !state.destruction) return null;
  let chunks = [];
  try { chunks = chunksOf(state).chunks.map((c) => ({ bone: c.name, c: c.c.map(r4), e: c.e.map(r4), level: c.level })); } catch { /* no breakable parts */ }
  return {
    solver: 'rig-forge core/destruct.js', version: 1, chunks,
    buildings: (state.buildings || []).map(({ proxy, chunks: _c, ...b }) => b),
    clips: state.destruction || {},
  };
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
