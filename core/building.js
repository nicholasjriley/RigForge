// Parametric buildings (add_building). A building is a facade grammar, not a mesh: its footprint, floor count and
// bay width decide how many floors, bays, windows, doors, shopfronts, signs, balconies, fire-escape landings and roof
// units it gets, so stretching it adds content instead of stretching it ("grows in scale, not size").
// Every element is real geometry (low-poly boxes, a few prisms and 6-sided tanks) so buildings vary and break well;
// the cheap far-away version is a box per chunk with the detailed facade baked onto it (add_lods levels ['proxy'],
// core/projbake.js).
// Breaking: the building is cut into chunks (floor bands x column cells snapped to bay boundaries), each a bone with
// its walls, slabs and facade elements, so destruction_clip (core/destruct.js) can fly, drop or topple them.
// Writes bones, materials and solids straight into the state (no import of ops.js: ops imports this file) and records
// state.buildings[] = {name, chunks: [{bone, c, e, level, col}], proxy: [{bone, prim}], ...} for proxies, clips, export.

import { quatToEuler } from './rig.js';
import { quatFromEuler, quatMul } from './math.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const rv = (v) => v.map(r3);
function rng(seed) { let a = (seed | 0) + 0x9e3779b9; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Shared materials (same names in every building, so a game can batch a whole city per material).
export const BUILDING_MATERIALS = {
  bld_wall: { base: 'stone', rough: 0.92 },
  bld_trim: { base: 'stone', rough: 0.8 },
  bld_glass: { base: 'gloss', metal: 0.3, rough: 0.12 },
  bld_lit: { base: 'glow', emissive: '#ffd98a', glow: 0.9 }, // one fixed glow colour: every building shares the material
  bld_metal: { base: 'paint', rough: 0.55 },
  bld_sign: { base: 'plastic' },
  bld_neon: { base: 'glow', emissive: '#ffffff', glow: 0.45 },
  bld_roof: { base: 'stone', rough: 1 },
};

// Style presets: every value is a default for a handle of the same name; lists are palettes the seed picks from.
export const STYLES = {
  office: { ground: 'lobby', windows: 'band', roof: 'flat', ledges: 'floors', fins: true, floorHeight: 3.6, groundHeight: 4.6, bay: 3, floors: 6,
    wall: ['#a9a59c', '#9c9a94', '#b8b1a3', '#8f8c86', '#c4bba9'], trim: ['#d6d2c8', '#6f6d69'], glass: ['#3d5466', '#2f4a5c', '#46606e'], frame: ['#2b2d30', '#8a8f95'],
    accent: ['#c8352e', '#2f6fb3', '#e0a42a'], balconies: 0, awnings: 0, signs: 0.35, roofItems: 0.8, billboard: 0.15, fireEscape: 0, lit: 0.3 },
  brick: { ground: 'shops', windows: 'pair', roof: 'flat', ledges: 'top', floorHeight: 3.1, groundHeight: 4.0, bay: 3.2, floors: 4,
    wall: ['#8a4433', '#9b5a3e', '#7a3b2c', '#a0664a', '#6e4a3a'], trim: ['#d8cfbf', '#5b4a3e', '#c9b9a0'], glass: ['#2c3640', '#323e48'], frame: ['#e8e2d6', '#2b2622', '#3e5a4a'],
    accent: ['#2f6b4f', '#7a2430', '#22345e', '#c47b2a'], balconies: 0, awnings: 0.6, signs: 0.9, roofItems: 0.7, billboard: 0.1, fireEscape: 0.7, lit: 0.25 },
  glass: { ground: 'lobby', windows: 'curtain', roof: 'flat', ledges: 'none', floorHeight: 3.8, groundHeight: 5, bay: 3, floors: 14,
    wall: ['#6f7a80', '#7d8487', '#5e666b'], trim: ['#b9c0c4', '#3c4247'], glass: ['#4d7a94', '#3f6f7c', '#5c8aa0', '#2f5468'], frame: ['#c9d0d4', '#2c3136'],
    accent: ['#e0a42a', '#c8352e'], balconies: 0, awnings: 0, signs: 0.2, roofItems: 0.6, billboard: 0, fireEscape: 0, lit: 0.35, setback: 'auto' },
  warehouse: { ground: 'warehouse', windows: 'strip', roof: 'sawtooth', ledges: 'none', floorHeight: 5, groundHeight: 6, bay: 5, floors: 1,
    wall: ['#9b8f78', '#7f8a7a', '#a39886', '#6f7a83', '#8c6f58'], trim: ['#4d4a45', '#c9bfa8'], glass: ['#3a4a52', '#566a72'], frame: ['#3a3c3e', '#8a8f95'],
    accent: ['#d89a2a', '#3567c8', '#c8352e'], balconies: 0, awnings: 0, signs: 0.5, roofItems: 0.5, billboard: 0.2, fireEscape: 0, lit: 0.1 },
  shops: { ground: 'shops', windows: 'single', roof: 'flat', ledges: 'top', floorHeight: 3.1, groundHeight: 4.2, bay: 3.4, floors: 2,
    wall: ['#d8c9a8', '#c9a98a', '#e0d6c0', '#b8c4b0', '#d4b0a0', '#a8b8c4'], trim: ['#f2f0ea', '#6b5a4a'], glass: ['#2c3640', '#34424c'], frame: ['#f2f0ea', '#2b2622', '#7a2430'],
    accent: ['#c8352e', '#2f6b4f', '#e0a42a', '#3567c8', '#7a44b0', '#e07b28'], balconies: 0, awnings: 0.8, signs: 1, roofItems: 0.6, billboard: 0.3, fireEscape: 0, lit: 0.35 },
  tower: { ground: 'lobby', windows: 'single', roof: 'flat', ledges: 'none', floorHeight: 3, groundHeight: 4.2, bay: 3.4, floors: 12,
    wall: ['#d8d2c4', '#c4bfb2', '#b0b4b0', '#e2dccc'], trim: ['#8d8f94', '#f2f0ea'], glass: ['#3d5466', '#46606e'], frame: ['#f2f0ea', '#5d6066'],
    accent: ['#2f6fb3', '#c8352e'], balconies: 0.55, awnings: 0, signs: 0.2, roofItems: 0.8, billboard: 0, fireEscape: 0, lit: 0.4 },
  house: { ground: 'plain', windows: 'single', roof: 'gable', ledges: 'none', floorHeight: 2.9, groundHeight: 3, bay: 3.6, floors: 2,
    wall: ['#e2dccc', '#c9b99a', '#b8c4b0', '#d8b8a0', '#a8a49c'], trim: ['#f2f0ea', '#5b4a3e'], glass: ['#2c3640'], frame: ['#f2f0ea', '#2b2622'],
    accent: ['#7a2430', '#22345e', '#2f6b4f'], roofColor: ['#5b3a2e', '#3e4247', '#6e3a2a', '#4a4a3e'], balconies: 0, awnings: 0, signs: 0, roofItems: 0.2, billboard: 0, fireEscape: 0, lit: 0.3 },
};
export const GROUNDS = ['shops', 'lobby', 'warehouse', 'garage', 'plain'];
export const WINDOWS = ['single', 'pair', 'tall', 'band', 'curtain', 'strip', 'none'];
export const ROOFS = ['flat', 'gable', 'sawtooth', 'none'];
export const LEDGES = ['none', 'floors', 'top', 'both'];
const FACES = { z: { n: [0, 0, 1] }, '-z': { n: [0, 0, -1] }, x: { n: [1, 0, 0] }, '-x': { n: [-1, 0, 0] } };

// zfight 'recess' (new ops written by the tools get it, core/defaults.js): the op turns settings.zfightFix on, so the
// flush trims, glass, frames and roof panels it makes do not z-fight; ops saved without it build as before
export const ZFIGHT_PARAM = { zfight: { type: 'enum', enum: ['recess', 'keep'], desc: "recess = turn on settings.zfightFix 'recess' for the doc: solids of this op (and any others) that share coincident faces get the smaller face moved 0.5 mm in, so they do not z-fight (flicker) in a game. New ops written by the tools get it; keep (or left out, as in docs saved before it) = as built." } };
export const BUILDING_PARAMS = {
  name: { type: 'string', default: 'bld', desc: 'Prefix for its bones and solids (the root bone is this name).' },
  style: { type: 'enum', enum: Object.keys(STYLES), default: 'brick', desc: 'Preset for every other handle: office (concrete, ribbon windows, fins), brick (walk-up, shops below, fire escape), glass (curtain-wall tower, setbacks), warehouse (sawtooth roof, roller doors), shops (2-floor high street), tower (residential, balconies), house (gable roof).' },
  footprint: { type: 'array', required: true, desc: '[width x, depth z] in metres. More width = more bays (not wider ones).' },
  floors: { type: 'number', desc: 'Number of floors (default from the style, or from height).' },
  height: { type: 'number', desc: 'Target height in metres instead of floors: the floor count that fits.' },
  floorHeight: { type: 'number', desc: 'Upper floor height (m).' }, groundHeight: { type: 'number', desc: 'Ground floor height (m).' },
  bay: { type: 'number', desc: 'Target bay width (m): the facade gets round(length / bay) bays.' },
  ground: { type: 'enum', enum: GROUNDS, desc: 'Ground floor on the front facades: shops (shopfronts, doors, sign bands, awnings), lobby (entrance + canopy), warehouse / garage (roller doors), plain (door + windows).' },
  windows: { type: 'enum', enum: WINDOWS, desc: 'Upper windows: single, pair, tall, band (ribbon per floor + mullions), curtain (glass wall + spandrels), strip (high strip), none.' },
  window: { type: 'object', desc: 'Window shape: {w: share of the bay (0.45), h: share of the floor (0.45), sill: m above the floor (0.9)}.' },
  roof: { type: 'enum', enum: ROOFS, desc: 'flat (with parapet), gable (pitched, ridge along the longer side), sawtooth (factory north lights), none.' },
  pitch: { type: 'number', default: 0.35, desc: 'Gable / sawtooth roof height as a share of the span.' },
  parapet: { type: 'number', default: 1, desc: 'Flat roof parapet height (m).' },
  ledges: { type: 'enum', enum: LEDGES, desc: 'Horizontal ledges: floors (at every floor line), top (cornice), both, none.' },
  fins: { type: 'bool', desc: 'Vertical fins at every bay line (office look).' },
  fronts: { type: 'strings', default: ['z'], desc: 'Street facades that get the ground treatment and doors: any of z, -z, x, -x (z = front).' },
  balconies: { type: 'number', desc: 'Chance 0..1 a bay of an upper floor on a street facade has a balcony.' },
  awnings: { type: 'number', desc: 'Chance 0..1 a shop has an awning.' },
  signs: { type: 'number', desc: 'Sign density 0..1: shop sign bands, blade signs on corners, lit lettering.' },
  billboard: { type: 'number', desc: 'Chance 0..1 of a rooftop billboard.' },
  fireEscape: { type: 'number', desc: 'Chance 0..1 of a fire escape (landings + ladders) on a side facade.' },
  roofItems: { type: 'number', desc: 'Roof clutter density 0..1: AC units, water tank, stair hut, antenna. 0 = a bare roof (new ops get stairHut:false with it).' },
  stairHut: { type: 'bool', desc: 'The stair hut on a flat roof of 3+ floors. Unset = always (as docs saved before it); new ops with roofItems 0 are written stairHut:false.' },
  lit: { type: 'number', desc: 'Share 0..1 of windows lit (emissive).' },
  damage: { type: 'number', default: 0, desc: 'Pre-damage 0..1: broken dark windows, missing awnings and signs (a ruin that still stands).' },
  setback: { type: 'any', desc: "Upper-floor setbacks [[floor, metres], ...]: from that floor the footprint shrinks by that much on every side (snapped to whole bays). 'auto' (string) in the glass style: setbacks every third of a tall tower." },
  colors: { type: 'object', desc: 'Override any palette colour: {wall, trim, glass, frame, accent, roof, interior, door}.' },
  detail: { type: 'number', default: 1, desc: 'Element detail: 0 = glass and doors only (lowest poly), 1 = + frames, ledges, base course, 2 = + sills, door frames, roller-door ribs, parapet caps.' },
  split: { type: 'array', desc: 'Chunk columns [nx, nz] (default from the footprint: 1 under 9 m, 2, 3 from 28 m). Split lines fall on bay boundaries, so no window straddles two chunks.' },
  maxChunks: { type: 'number', default: 24, desc: 'Most chunk bones: floors are grouped into bands so bands x columns fits.' },
  loose: { type: 'bool', default: true, desc: 'Signs, billboards, water tanks and stair huts on their own bones (they fly off separately). Counted against maxChunks only loosely (up to 6).' },
  segments: { type: 'number', default: 6, desc: 'Sides of round things (tanks, antennae).' },
  seed: { type: 'number', default: 1, desc: 'Variation seed: palette, which bays get shops / balconies / lit windows, roof clutter.' },
  at: { type: 'array', desc: 'Place it at [x, z] (several buildings in one doc: a block, a street).' },
  yaw: { type: 'number', default: 0, desc: 'Turn it 0, 90, 180 or 270 degrees about +Y (front +z turns toward +x at 90).' },
  ...ZFIGHT_PARAM,
};

// ---------- placement: move / turn everything one add_building made ----------
export function place(state, bone0, solid0, chunks, proxy, at, yaw) {
  if (![0, 90, 180, 270].includes(((yaw % 360) + 360) % 360)) throw new Error('add_building.yaw: 0, 90, 180 or 270');
  if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error('add_building.at: [x, z] numbers');
  const a = (yaw * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  const P = (v) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number') ? rv([v[0] * c + v[2] * s + at[0], v[1], -v[0] * s + v[2] * c + at[1]]) : v);
  const qy = quatFromEuler([0, yaw, 0]);
  const R = (rot) => (yaw ? quatToEuler(quatMul(qy, quatFromEuler(rot || [0, 0, 0]))).map(r3) : rot);
  const swap = (e) => (s ? [e[2], e[1], e[0]] : e);
  for (const b of state.bones.slice(bone0)) { b.head = P(b.head); b.tail = P(b.tail); }
  const done = new Set(); // a roof prism is shared by its solid and its proxy entry: move it once
  const prim = (q) => {
    if (done.has(q)) return; done.add(q);
    for (const k of ['center', 'from', 'to']) if (q[k]) q[k] = P(q[k]);
    if (q.points) q.points = q.points.map(P);
    if (yaw && (q.kind === 'box' || q.kind === 'extrude')) q.rotation = R(q.rotation);
  };
  for (const sd of state.solids.slice(solid0)) prim(sd.csg.prim);
  for (const ch of chunks) { ch.c = P(ch.c); ch.e = swap(ch.e); }
  for (const x of proxy) prim(x.prim);
}

// ---------- the generator ----------
export function applyBuilding(state, p) {
  const st = STYLES[p.style];
  const H = (k) => (p[k] ?? st[k]);
  const rnd = rng((p.seed ?? 1) * 7919 + p.footprint[0] * 131 + p.footprint[1] * 17);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  if (!Array.isArray(p.footprint) || p.footprint.length !== 2 || p.footprint.some((v) => !(v >= 3 && v <= 300))) throw new Error('add_building.footprint: [width, depth], each 3..300 m');
  const [W, D] = p.footprint, fh = H('floorHeight'), gh = H('groundHeight'), bayT = H('bay');
  for (const [k, v] of [['floorHeight', fh], ['groundHeight', gh], ['bay', bayT]]) if (!(v >= 1.5 && v <= 30)) throw new Error(`add_building.${k}: 1.5..30 m, got ${v}`);
  let floors = p.floors ?? (p.height != null ? Math.max(1, Math.round((p.height - gh) / fh) + 1) : st.floors);
  if (!(Number.isInteger(floors) && floors >= 1 && floors <= 120)) throw new Error(`add_building.floors: an integer 1..120, got ${floors}`);
  const fronts = p.fronts || ['z'];
  for (const f of fronts) if (!FACES[f]) throw new Error(`add_building.fronts: '${f}' is not one of z, -z, x, -x`);
  const det = Math.max(0, Math.min(2, Math.round(p.detail ?? 1)));
  const col = { wall: pick(st.wall), trim: pick(st.trim), glass: pick(st.glass), frame: pick(st.frame), accent: st.accent, roof: st.roofColor ? pick(st.roofColor) : '#5d5a55', interior: '#77736c', door: '#2a2826', ...(p.colors || {}) };
  const accent = () => (Array.isArray(col.accent) ? pick(col.accent) : col.accent);
  const win = { w: 0.45, h: 0.45, sill: 0.9, ...(p.window || {}) };
  const name = p.name || 'bld', seg = Math.max(4, Math.round(p.segments ?? 6));
  if (state.bones.some((b) => b.name === name)) throw new Error(`add_building: bone '${name}' already exists (give each building its own name)`);
  state.materials ||= {};
  for (const [k, v] of Object.entries(BUILDING_MATERIALS)) state.materials[k] ||= { ...v };

  // bay grids along x and z; every floor's footprint is a whole number of bays
  const nbx = Math.max(1, Math.round(W / bayT)), nbz = Math.max(1, Math.round(D / bayT)), bwx = W / nbx, bwz = D / nbz;
  // setbacks: floor -> bays inset per side
  let setback = p.setback ?? st.setback ?? null;
  if (setback === 'auto') setback = floors >= 9 ? [[Math.round(floors * 0.55), Math.max(bwx, bwz)], [Math.round(floors * 0.8), 2 * Math.max(bwx, bwz)]] : null;
  if (setback != null && (!Array.isArray(setback) || setback.some((s) => !Array.isArray(s) || s.length !== 2 || !Number.isFinite(s[0]) || !Number.isFinite(s[1])))) throw new Error("add_building.setback: [[floor, metres], ...] or 'auto'");
  const inset = []; // per floor: [kx, kz] bays inset per side
  for (let i = 0; i < floors; i++) {
    let m = 0; for (const [f, v] of setback || []) if (i >= f) m = Math.max(m, v);
    let kx = Math.round(m / bwx), kz = Math.round(m / bwz);
    kx = Math.min(kx, Math.floor((nbx - 1) / 2)); kz = Math.min(kz, Math.floor((nbz - 1) / 2));
    inset.push([kx, kz]);
  }
  const fpOf = (i) => ({ x0: -W / 2 + inset[i][0] * bwx, x1: W / 2 - inset[i][0] * bwx, z0: -D / 2 + inset[i][1] * bwz, z1: D / 2 - inset[i][1] * bwz });
  const yOf = (i) => (i === 0 ? 0 : gh + (i - 1) * fh), hOf = (i) => (i === 0 ? gh : fh);
  const top = yOf(floors - 1) + hOf(floors - 1);

  // chunk columns on bay boundaries
  const auto = (L) => (L < 9 ? 1 : L < 28 ? 2 : 3);
  const [cx, cz] = p.split || [auto(W), auto(D)];
  if (![cx, cz].every((v) => Number.isInteger(v) && v >= 1 && v <= 6)) throw new Error('add_building.split: [nx, nz] integers 1..6');
  const cutsX = [-W / 2], cutsZ = [-D / 2];
  for (let k = 1; k < cx; k++) cutsX.push(-W / 2 + Math.round((nbx * k) / cx) * bwx); cutsX.push(W / 2);
  for (let k = 1; k < cz; k++) cutsZ.push(-D / 2 + Math.round((nbz * k) / cz) * bwz); cutsZ.push(D / 2);
  const cellOf = (cuts, v) => { for (let k = 0; k < cuts.length - 2; k++) if (v < cuts[k + 1] - 1e-6) return k; return cuts.length - 2; };
  // bands: floors grouped so bands x cells <= maxChunks, never across a setback
  const cells = (cutsX.length - 1) * (cutsZ.length - 1), maxBands = Math.max(1, Math.floor((p.maxChunks ?? 24) / cells));
  const per = Math.max(1, Math.ceil(floors / maxBands)), band = [];
  for (let i = 0, b = -1, run = 0; i < floors; i++) {
    const brk = i === 0 || run >= per || inset[i][0] !== inset[i - 1][0] || inset[i][1] !== inset[i - 1][1] || (i === 1 && per > 1 && floors > 2 && false);
    if (brk) { b++; run = 0; }
    band.push(b); run++;
  }
  const nBands = band[floors - 1] + 1;
  const bandFloors = (b) => band.reduce((a, v, i) => (v === b ? [...a, i] : a), []);

  // ---- bones and solids
  const bone0 = state.bones.length, solid0 = state.solids.length;
  state.bones.push({ name, parent: null, head: [0, 0, 0], tail: [0, 0.5, 0] });
  const chunkInfo = new Map(); // bone -> {box min/max}
  const boneOf = (b, ix, iz) => `${name}_b${b}_${ix}${iz}`;
  let n = 0;
  const solid = (bone, prim, color, material) => state.solids.push({ name: `${name}_${n++}`, csg: { prim }, color, bone, material });
  const box = (bone, c, s, color, material = 'bld_wall', rot = null) => {
    if (s.some((v) => !(v > 0.005))) return;
    solid(bone, { kind: 'box', center: rv(c), size: rv(s), ...(rot ? { rotation: rv(rot) } : {}) }, color, material);
  };
  const ensureChunk = (b, ix, iz, mn, mx) => {
    const bn = boneOf(b, ix, iz);
    if (!chunkInfo.has(bn)) {
      const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
      state.bones.push({ name: bn, parent: name, head: rv(c), tail: rv([c[0], c[1] + 0.5, c[2]]), role: 'body' });
      chunkInfo.set(bn, { mn, mx, level: b, col: [ix, iz] });
    }
    return bn;
  };
  // the chunk an element at world point q (on floor i) belongs to
  const chunkAt = (i, q) => {
    const b = band[i], ix = cellOf(cutsX, q[0]), iz = cellOf(cutsZ, q[2]), bn = boneOf(b, ix, iz);
    return chunkInfo.has(bn) ? bn : [...chunkInfo.keys()].find((k) => chunkInfo.get(k).level === b) || name;
  };
  const T = 0.3; // wall thickness

  // foundation on the root (stays behind as the footprint when the rest goes)
  box(name, [0, 0.075, 0], [W + 0.4, 0.15, D + 0.4], '#6e6a64', 'bld_trim');

  // chunk volumes: walls + slabs per band x cell
  const roofFlat = p.roof ?? st.roof;
  for (let b = 0; b < nBands; b++) {
    const fl = bandFloors(b), f0 = fl[0], f1 = fl[fl.length - 1], fp = fpOf(f0);
    const y0 = yOf(f0), y1 = yOf(f1) + hOf(f1);
    const isTop = b === nBands - 1, terrace = !isTop && (inset[f1 + 1][0] !== inset[f1][0] || inset[f1 + 1][1] !== inset[f1][1]);
    const par = (isTop && roofFlat === 'flat') || terrace ? p.parapet ?? 1 : 0;
    for (let ix = 0; ix < cutsX.length - 1; ix++) for (let iz = 0; iz < cutsZ.length - 1; iz++) {
      const x0 = Math.max(cutsX[ix], fp.x0), x1 = Math.min(cutsX[ix + 1], fp.x1), z0 = Math.max(cutsZ[iz], fp.z0), z1 = Math.min(cutsZ[iz + 1], fp.z1);
      if (x1 - x0 < 0.5 || z1 - z0 < 0.5) continue;
      const bn = ensureChunk(b, ix, iz, [x0, y0 + (b === 0 ? 0.15 : 0), z0], [x1, y1 + par, z1]);
      const wy0 = y0 + (b === 0 ? 0.15 : 0), wy1 = y1 + par, wh = wy1 - wy0, wc = (wy0 + wy1) / 2;
      const onZ1 = Math.abs(z1 - fp.z1) < 1e-6, onZ0 = Math.abs(z0 - fp.z0) < 1e-6, onX1 = Math.abs(x1 - fp.x1) < 1e-6, onX0 = Math.abs(x0 - fp.x0) < 1e-6;
      if (onZ1) box(bn, [(x0 + x1) / 2, wc, z1 - T / 2], [x1 - x0, wh, T], col.wall);
      if (onZ0) box(bn, [(x0 + x1) / 2, wc, z0 + T / 2], [x1 - x0, wh, T], col.wall);
      const za = z0 + (onZ0 ? T : 0), zb = z1 - (onZ1 ? T : 0); // side walls stop short of the front/back walls
      if (onX1) box(bn, [x1 - T / 2, wc, (za + zb) / 2], [T, wh, zb - za], col.wall);
      if (onX0) box(bn, [x0 + T / 2, wc, (za + zb) / 2], [T, wh, zb - za], col.wall);
      // floor slabs inside the walls (what you see when it breaks), and the roof / terrace slab
      const ix0 = x0 + (onX0 ? T : 0), ix1 = x1 - (onX1 ? T : 0), iz0 = z0 + (onZ0 ? T : 0), iz1 = z1 - (onZ1 ? T : 0);
      for (const i of fl) if (i > 0) box(bn, [(ix0 + ix1) / 2, yOf(i) - 0.125, (iz0 + iz1) / 2], [ix1 - ix0, 0.25, iz1 - iz0], col.interior, 'bld_trim');
      if (isTop || terrace) box(bn, [(ix0 + ix1) / 2, y1 - 0.15, (iz0 + iz1) / 2], [ix1 - ix0, 0.3, iz1 - iz0], col.roof, 'bld_roof');
      if (par && det >= 2) { // parapet coping
        if (onZ1) box(bn, [(x0 + x1) / 2, wy1 + 0.05, z1 - T / 2], [x1 - x0 + (onX0 ? 0.1 : 0) + (onX1 ? 0.1 : 0), 0.1, T + 0.12], col.trim, 'bld_trim');
        if (onZ0) box(bn, [(x0 + x1) / 2, wy1 + 0.05, z0 + T / 2], [x1 - x0 + (onX0 ? 0.1 : 0) + (onX1 ? 0.1 : 0), 0.1, T + 0.12], col.trim, 'bld_trim');
        if (onX1) box(bn, [x1 - T / 2, wy1 + 0.05, (za + zb) / 2], [T + 0.12, 0.1, zb - za], col.trim, 'bld_trim');
        if (onX0) box(bn, [x0 + T / 2, wy1 + 0.05, (za + zb) / 2], [T + 0.12, 0.1, zb - za], col.trim, 'bld_trim');
      }
    }
  }

  // ---- facades: walk every floor's four facades bay by bay
  // facade frame: origin at the facade's left end (seen from outside), u along it, n outward
  const facade = (f, fp) => {
    if (f === 'z') return { L: fp.x1 - fp.x0, o: [fp.x0, 0, fp.z1], u: [1, 0, 0], n: [0, 0, 1] };
    if (f === '-z') return { L: fp.x1 - fp.x0, o: [fp.x1, 0, fp.z0], u: [-1, 0, 0], n: [0, 0, -1] };
    if (f === 'x') return { L: fp.z1 - fp.z0, o: [fp.x1, 0, fp.z1], u: [0, 0, -1], n: [1, 0, 0] };
    return { L: fp.z1 - fp.z0, o: [fp.x0, 0, fp.z0], u: [0, 0, 1], n: [-1, 0, 0] };
  };
  const along = (F, s, y, out) => [F.o[0] + F.u[0] * s + F.n[0] * out, y, F.o[2] + F.u[2] * s + F.n[2] * out];
  const sizeOn = (F, su, sy, sn) => (F.n[0] !== 0 ? [sn, sy, su] : [su, sy, sn]);
  // tilt about the facade's u axis so the outer edge goes down by deg
  const tilt = (F, deg) => (F.n[2] > 0 ? [deg, 0, 0] : F.n[2] < 0 ? [-deg, 0, 0] : F.n[0] > 0 ? [0, 0, -deg] : [0, 0, deg]);
  // an element: centre at (s along, y up, out from the wall face), size (along, up, out)
  const el = (i, F, s, y, out, su, sy, sn, color, mat, opts = {}) => {
    const c = along(F, s, y, out);
    const bone = opts.bone || chunkAt(i, along(F, s, y, -T));
    box(bone, c, sizeOn(F, su, sy, sn), color, mat, opts.rot || null);
    return bone;
  };
  const glassColor = (lit) => (lit ? pick(['#f2c46e', '#e8b85a', '#f6d48a', '#b8cfe0']) : col.glass);
  const broken = () => rnd() < (p.damage || 0);
  const pane = (i, F, s, yc, w, h) => { // glass + frame (+ sill)
    const dark = broken(), lit = !dark && rnd() < (p.lit ?? st.lit);
    el(i, F, s, yc, 0.03, w, h, 0.06, dark ? '#141414' : glassColor(lit), dark ? 'bld_trim' : lit ? 'bld_lit' : 'bld_glass');
    if (det >= 1) el(i, F, s, yc, 0.015, w + 0.14, h + 0.14, 0.03, col.frame, 'bld_metal');
    if (det >= 2) el(i, F, s, yc - h / 2 - 0.09, 0.06, w + 0.24, 0.08, 0.12, col.trim, 'bld_trim');
  };
  const door = (i, F, s, w = 1.1, h = 2.3, color = col.door) => {
    el(i, F, s, 0.15 + h / 2, 0.03, w, h, 0.06, color, 'bld_metal');
    if (det >= 2) el(i, F, s, 0.15 + h / 2 + 0.05, 0.015, w + 0.2, h + 0.1, 0.03, col.frame, 'bld_metal');
  };
  const groundKind = p.ground ?? st.ground, winKind = p.windows ?? st.windows;
  const ledges = p.ledges ?? st.ledges, fins = p.fins ?? st.fins ?? false;
  const P = (k) => Math.max(0, Math.min(1, p[k] ?? st[k] ?? 0));
  const signs = [];
  for (let i = 0; i < floors; i++) {
    const fp = fpOf(i), y0 = yOf(i), h = hOf(i), lastOfBand = i === floors - 1 || band[i + 1] !== band[i];
    for (const f of ['z', '-z', 'x', '-x']) {
      const F = facade(f, fp), nb = Math.max(1, Math.round(F.L / (f === 'z' || f === '-z' ? bwx : bwz))), bw = F.L / nb;
      const street = fronts.includes(f);
      // segments of this facade per chunk column (for ribbons and ledges that run along a whole chunk)
      const cuts = (f === 'z' || f === '-z' ? cutsX : cutsZ), segs = [];
      { let a = 0; for (let k = 1; k <= nb; k++) { const sMid = (k - 0.5) * bw, q = along(F, sMid, y0, -1), cell = cellOf(cuts, f === 'z' || f === '-z' ? q[0] : q[2]);
        const next = k < nb ? cellOf(cuts, f === 'z' || f === '-z' ? along(F, (k + 0.5) * bw, y0, -1)[0] : along(F, (k + 0.5) * bw, y0, -1)[2]) : -1;
        if (next !== cell) { segs.push([a * bw, k * bw]); a = k; } } }
      if (i === 0) {
        // base course
        if (det >= 1) for (const [a, b2] of segs) el(i, F, (a + b2) / 2, 0.45, 0.025, b2 - a + (f === 'z' || f === '-z' ? 0.1 : -0.0), 0.6, 0.05, col.trim, 'bld_trim');
        if (street && groundKind === 'shops') {
          // shops of 1-2 bays: bulkhead, window, door, sign band, awning
          for (let k = 0; k < nb;) {
            const span = Math.min(nb - k, 1 + (rnd() < 0.4 ? 1 : 0)), s0 = k * bw, sw = span * bw, sc = s0 + sw / 2, acc = accent();
            const doorAt = s0 + (rnd() < 0.5 ? 0.9 : sw - 0.9);
            const gw = sw - 2.2 - 0.3, gs = doorAt < sc ? s0 + 1.9 + gw / 2 : s0 + 0.3 + gw / 2;
            if (gw > 0.6) { el(i, F, gs, 0.15 + 0.3, 0.05, gw, 0.6, 0.1, col.trim, 'bld_trim'); pane(i, F, gs, 0.75 + (gh - 2.3) / 2, gw, gh - 2.3); }
            door(i, F, doorAt, 1.2, 2.4, broken() ? '#141414' : col.glass);
            if (rnd() < P('signs') && !broken()) { const lit = rnd() < 0.4; signs.push(el(i, F, sc, gh - 0.65, 0.1, sw - 0.3, 0.7, 0.2, lit ? acc : acc, lit ? 'bld_neon' : 'bld_sign')); }
            if (rnd() < P('awnings') && !broken()) el(i, F, sc, gh - 1.25, 0.75, sw - 0.4, 0.08, 1.5, acc, 'bld_sign', { rot: tilt(F, 16) });
            k += span;
          }
        } else if (street && groundKind === 'lobby') {
          const mid = Math.floor(nb / 2);
          for (let k = 0; k < nb; k++) {
            const sc = (k + 0.5) * bw;
            if (k === mid) {
              door(i, F, sc - 0.65, 1.2, 2.6, col.glass); door(i, F, sc + 0.65, 1.2, 2.6, col.glass);
              if (gh - 2.9 > 0.5) pane(i, F, sc, 2.95 + (gh - 3.1) / 2, bw - 0.4, gh - 3.3);
              el(i, F, sc, 3.0, 1.0, Math.min(bw * 1.4, 5), 0.22, 2.0, col.trim, 'bld_trim');
            } else pane(i, F, sc, 0.7 + (gh - 1.2) / 2, bw - 0.5, gh - 1.4);
          }
        } else if (street && (groundKind === 'warehouse' || groundKind === 'garage')) {
          for (let k = 0; k < nb; k++) {
            const sc = (k + 0.5) * bw, dw = Math.min(bw - 0.8, groundKind === 'warehouse' ? 4.2 : 3), dh = Math.min(gh - 1, groundKind === 'warehouse' ? 4.5 : 2.6);
            if (k % 3 === 1 && nb > 2) { door(i, F, sc, 1.1, 2.3); pane(i, F, sc, 3.4, bw * 0.4, 1.0); continue; }
            el(i, F, sc, 0.15 + dh / 2, 0.03, dw, dh, 0.06, broken() ? '#141414' : '#7d8287', 'bld_metal');
            if (det >= 2) for (let r = 1; r < 5; r++) el(i, F, sc, 0.15 + (dh * r) / 5, 0.07, dw, 0.06, 0.04, '#5d6066', 'bld_metal');
            if (det >= 1) el(i, F, sc, 0.15 + dh + 0.1, 0.05, dw + 0.3, 0.2, 0.1, accent(), 'bld_sign');
          }
        } else {
          const dk = street ? Math.floor(nb / 2) : -1;
          for (let k = 0; k < nb; k++) {
            const sc = (k + 0.5) * bw;
            if (k === dk) { door(i, F, sc); if (det >= 1) el(i, F, sc, 2.75, 0.4, 1.8, 0.1, 0.8, col.trim, 'bld_trim'); }
            else if (winKind !== 'none' && (!street || groundKind !== 'warehouse')) pane(i, F, sc, win.sill + (h * win.h) / 2, bw * win.w, h * win.h);
          }
        }
      } else {
        // upper floors
        if (winKind === 'band' || winKind === 'curtain' || winKind === 'strip') {
          for (const [a, b2] of segs) {
            const L = b2 - a, sc = (a + b2) / 2, inset2 = 0.25;
            if (winKind === 'band') pane(i, F, sc, y0 + 0.95 + (h * 0.42) / 2, L - inset2 * 2, h * 0.42);
            else if (winKind === 'strip') pane(i, F, sc, y0 + h - 1.3, L - 0.8, 0.9);
            else { // curtain wall: a pane per bay (the wall between them reads as the mullions), a spandrel band at the slab
              const nk = Math.max(1, Math.round(L / bw)), kw = L / nk;
              for (let k = 0; k < nk; k++) {
                const dark = broken(), lit = !dark && rnd() < (p.lit ?? st.lit);
                el(i, F, a + (k + 0.5) * kw, y0 + 0.25 + (h - 0.5) / 2, 0.03, kw - 0.14, h - 0.5, 0.06, dark ? '#141414' : glassColor(lit), dark ? 'bld_trim' : lit ? 'bld_lit' : 'bld_glass');
              }
              if (det >= 1) el(i, F, sc, y0 + 0.1, 0.05, L, 0.3, 0.1, col.frame, 'bld_metal');
            }
            if (winKind === 'band' && det >= 1) for (let k = 1; k < Math.round(L / bw); k++) el(i, F, a + k * bw, y0 + 0.95 + (h * 0.42) / 2, 0.07, 0.1, h * 0.42 + 0.1, 0.08, col.frame, 'bld_metal');
          }
        } else if (winKind !== 'none') {
          for (let k = 0; k < nb; k++) {
            const sc = (k + 0.5) * bw;
            if (street && rnd() < P('balconies')) { // balcony: slab, railing, a tall door
              const bwid = bw * 0.82;
              pane(i, F, sc, y0 + 0.1 + (h * 0.72) / 2, bw * 0.5, h * 0.72);
              el(i, F, sc, y0 + 0.075, 0.6, bwid, 0.15, 1.2, col.trim, 'bld_trim');
              el(i, F, sc, y0 + 0.6, 1.17, bwid, 0.95, 0.06, col.frame, 'bld_metal');
              for (const sd of [-1, 1]) el(i, F, sc + (sd * (bwid - 0.06)) / 2, y0 + 0.6, 0.6, 0.06, 0.95, 1.1, col.frame, 'bld_metal');
              continue;
            }
            const wh = h * (winKind === 'tall' ? 0.68 : win.h), sill = winKind === 'tall' ? 0.45 : win.sill;
            if (winKind === 'pair') for (const sd of [-1, 1]) pane(i, F, sc + sd * bw * 0.2, y0 + sill + wh / 2, bw * 0.28, wh);
            else pane(i, F, sc, y0 + sill + wh / 2, bw * (winKind === 'tall' ? 0.42 : win.w), wh);
            if (!street && rnd() < 0.08 * P('roofItems')) el(i, F, sc + bw * 0.25, y0 + 0.45, 0.3, 0.7, 0.5, 0.55, '#c9c9c4', 'bld_metal'); // window AC unit
          }
        }
      }
      // ledges and fins (per chunk segment, so each piece breaks with its chunk)
      const zFace = f === 'z' || f === '-z';
      if (det >= 1 && i > 0 && (ledges === 'floors' || ledges === 'both')) for (const [a, b2] of segs) el(i, F, (a + b2) / 2, y0 + 0.05, 0.07, b2 - a + (zFace ? 0.28 : 0), 0.18, 0.14, col.trim, 'bld_trim');
      if (det >= 1 && i === floors - 1 && (ledges === 'top' || ledges === 'both')) for (const [a, b2] of segs) el(i, F, (a + b2) / 2, y0 + h - 0.25, 0.17, b2 - a + (zFace ? 0.68 : 0), 0.4, 0.34, col.trim, 'bld_trim');
      if (fins && det >= 1 && i > 0 && lastOfBand) {
        const fl = bandFloors(band[i]), ya = yOf(fl[0]), yb = y0 + h;
        for (let k = 1; k < nb; k++) el(i, F, k * bw, (ya + yb) / 2, 0.09, 0.22, yb - ya, 0.18, col.trim, 'bld_trim');
      }
    }
  }

  // ---- fire escape on a side facade: a landing + railing per upper floor, ladders between them
  if (floors >= 3 && rnd() < P('fireEscape')) {
    const side = fronts.includes('x') ? '-x' : 'x', fp0 = fpOf(0), F = facade(side, fp0), nb = Math.max(1, Math.round(F.L / bwz)), bw = F.L / nb;
    const s0 = bw * Math.min(nb - 1, 1 + Math.floor(rnd() * Math.max(1, nb - 2))), w2 = Math.min(F.L - 0.6, bw * 1.6), iron = '#2b2d30';
    for (let i = 1; i < floors; i++) {
      if (inset[i][0] || inset[i][1]) break;
      const y = yOf(i);
      el(i, F, s0, y + 0.05, 0.55, w2, 0.1, 1.1, iron, 'bld_metal');
      if (det >= 1) el(i, F, s0, y + 0.55, 1.08, w2, 0.9, 0.05, iron, 'bld_metal');
      const ang = (Math.atan2(fh - 0.1, w2 * 0.8) * 180) / Math.PI * (F.n[2] !== 0 ? 1 : 1);
      if (i < floors - 1) {
        const rot = F.n[0] !== 0 ? [F.n[0] > 0 ? -ang : ang, 0, 0] : [0, 0, F.n[2] > 0 ? ang : -ang];
        el(i, F, s0, y + fh / 2, 0.65, Math.hypot(fh, w2 * 0.8), 0.06, 0.5, iron, 'bld_metal', { rot });
      }
    }
  }

  // ---- roof
  const fpT = fpOf(floors - 1), roofY = top, topBand = band[floors - 1], loose = p.loose !== false;
  const extra = []; // loose bones made here
  const looseBone = (label, c, e) => {
    if (!loose || extra.length >= 6) return chunkAt(floors - 1, c);
    const bn = `${name}_${label}${extra.length}`;
    state.bones.push({ name: bn, parent: name, head: rv(c), tail: rv([c[0], c[1] + 0.5, c[2]]), role: 'body' });
    chunkInfo.set(bn, { mn: [c[0] - e[0], c[1] - e[1], c[2] - e[2]], mx: [c[0] + e[0], c[1] + e[1], c[2] + e[2]], level: topBand, col: [-1, -1], loose: true });
    extra.push(bn);
    return bn;
  };
  const proxyExtra = [];
  const rw = fpT.x1 - fpT.x0, rd = fpT.z1 - fpT.z0;
  if (roofFlat === 'gable' || roofFlat === 'sawtooth') {
    const alongX = rw >= rd, span = alongX ? rd : rw, rh = span * (p.pitch ?? 0.35), cutsR = alongX ? cutsX : cutsZ;
    const lo = alongX ? fpT.x0 : fpT.z0, hi = alongX ? fpT.x1 : fpT.z1;
    const ov = roofFlat === 'gable' ? 0.35 : 0;
    for (let k = 0; k < cutsR.length - 1; k++) {
      const a = Math.max(lo, cutsR[k]) - (k === 0 ? ov : 0), b2 = Math.min(hi, cutsR[k + 1]) + (k === cutsR.length - 2 ? ov : 0);
      if (b2 - a < 0.3) continue;
      const mid = (a + b2) / 2;
      const prism = (prof, cAcross, colr) => { // prof in (across, up) coords relative to the centre
        const center = alongX ? [mid, roofY, cAcross] : [cAcross, roofY, mid];
        const prim = alongX ? { kind: 'extrude', center: rv(center), rotation: [0, 90, 0], profile: prof.map(([z, y]) => rv([-z, y])), depth: r3(b2 - a) }
          : { kind: 'extrude', center: rv(center), profile: prof.map(([x, y]) => rv([x, y])), depth: r3(b2 - a) };
        const q = alongX ? [mid, roofY + 0.3, cAcross] : [cAcross, roofY + 0.3, mid];
        const bone = chunkAt(floors - 1, [q[0], q[1], q[2]]);
        solid(bone, prim, colr, 'bld_roof');
        proxyExtra.push({ bone, prim });
      };
      const c0 = alongX ? (fpT.z0 + fpT.z1) / 2 : (fpT.x0 + fpT.x1) / 2, half = span / 2;
      if (roofFlat === 'gable') { // two slopes, split at the ridge (each half its own chunk when split across)
        prism([[-half - ov, 0], [0, 0], [0, rh]], c0 - 0.001, col.roof);
        prism([[0, 0], [half + ov, 0], [0, rh]], c0 + 0.001, col.roof);
        // gable end walls are the triangles under the roof at the two ends
        if (k === 0 || k === cutsR.length - 2) {
          const endS = k === 0 ? a + ov : b2 - ov, wallProf = [[-half, 0], [half, 0], [0, rh * 0.98]];
          const center = alongX ? [endS + (k === 0 ? T / 2 : -T / 2), roofY, c0] : [c0, roofY, endS + (k === 0 ? T / 2 : -T / 2)];
          const prim = alongX ? { kind: 'extrude', center: rv(center), rotation: [0, 90, 0], profile: wallProf.map(([z, y]) => rv([-z, y])), depth: T }
            : { kind: 'extrude', center: rv(center), profile: wallProf.map(([x, y]) => rv([x, y])), depth: T };
          solid(chunkAt(floors - 1, [center[0], roofY - 0.5, center[2]]), prim, col.wall, 'bld_wall');
        }
      } else { // sawtooth: teeth across the span, steep glazed face toward -across
        const teeth = Math.max(1, Math.round(span / 6)), tw = span / teeth, th = Math.min(3, tw * 0.45);
        for (let t = 0; t < teeth; t++) {
          const ca = c0 - half + t * tw + tw / 2;
          prism([[-tw / 2, 0], [tw / 2, 0], [-tw / 2, th]], ca, col.roof);
          const gc = alongX ? [mid, roofY + th / 2, ca - tw / 2 + 0.05] : [ca - tw / 2 + 0.05, roofY + th / 2, mid];
          const gs = alongX ? [b2 - a - 0.4, th * 0.7, 0.06] : [0.06, th * 0.7, b2 - a - 0.4];
          box(chunkAt(floors - 1, [gc[0], roofY - 0.3, gc[2]]), gc, gs, col.glass, 'bld_glass');
        }
      }
    }
  } else if (roofFlat === 'flat') {
    // clutter on a coarse grid of free cells
    const items = Math.round(P('roofItems') * Math.max(1, (rw * rd) / 40));
    const taken = [];
    const place = (sx, sz) => {
      for (let t = 0; t < 12; t++) {
        const x = fpT.x0 + 1 + sx / 2 + rnd() * Math.max(0, rw - 2 - sx), z = fpT.z0 + 1 + sz / 2 + rnd() * Math.max(0, rd - 2 - sz);
        if (rw - 2 < sx || rd - 2 < sz) return null;
        if (taken.every((q) => Math.abs(q[0] - x) > (q[2] + sx) / 2 + 0.5 || Math.abs(q[1] - z) > (q[3] + sz) / 2 + 0.5)) { taken.push([x, z, sx, sz]); return [x, z]; }
      }
      return null;
    };
    if (floors >= 3 && rw > 6 && rd > 6 && p.stairHut !== false) { // stair hut
      const q = place(2.6, 3.2);
      if (q) {
        const c = [q[0], roofY + 1.4, q[1]], bn = looseBone('hut', c, [1.3, 1.4, 1.6]);
        box(bn, c, [2.6, 2.8, 3.2], col.wall); box(bn, [q[0], roofY + 2.85, q[1]], [2.8, 0.15, 3.4], col.trim, 'bld_trim');
        if (det >= 1) box(bn, [q[0], roofY + 1.1, q[1] + 1.62], [0.9, 2, 0.06], col.door, 'bld_metal');
        proxyExtra.push({ bone: bn, prim: { kind: 'box', center: rv(c), size: [2.6, 2.8, 3.2] } });
      }
    }
    if (floors >= 4 && rnd() < 0.6 * P('roofItems') * 1.6) { // water tank on legs
      const q = place(2.6, 2.6);
      if (q) {
        const c = [q[0], roofY + 2.4, q[1]], bn = looseBone('tank', c, [1.2, 1.6, 1.2]);
        for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) box(bn, [q[0] + dx, roofY + 0.7, q[1] + dz], [0.15, 1.4, 0.15], '#3e3a36', 'bld_metal');
        solid(bn, { kind: 'cylinder', from: rv([q[0], roofY + 1.4, q[1]]), to: rv([q[0], roofY + 3.4, q[1]]), radius: 1.2, segments: seg }, '#7a5a3e', 'bld_trim');
        solid(bn, { kind: 'cone', from: rv([q[0], roofY + 3.4, q[1]]), to: rv([q[0], roofY + 4.0, q[1]]), radius: 1.25, segments: seg }, '#4a3a2e', 'bld_trim');
        proxyExtra.push({ bone: bn, prim: { kind: 'cylinder', from: rv([q[0], roofY + 1.4, q[1]]), to: rv([q[0], roofY + 3.4, q[1]]), radius: 1.2, segments: seg } });
      }
    }
    for (let k = 0; k < items; k++) { // AC units
      const q = place(1.2, 1.6); if (!q) break;
      const bn = chunkAt(floors - 1, [q[0], roofY - 0.5, q[1]]);
      box(bn, [q[0], roofY + 0.55, q[1]], [1.2, 1.1, 1.6], '#b8b8b2', 'bld_metal');
      if (det >= 1) box(bn, [q[0], roofY + 1.12, q[1]], [0.9, 0.06, 0.9], '#5d6066', 'bld_metal');
    }
    if (floors >= 5 && rnd() < 0.4 * P('roofItems')) { // antenna
      const q = place(0.6, 0.6);
      if (q) solid(chunkAt(floors - 1, [q[0], roofY - 0.5, q[1]]), { kind: 'cylinder', from: rv([q[0], roofY, q[1]]), to: rv([q[0], roofY + 6, q[1]]), radius: 0.06, segments: 4 }, '#8d8f94', 'bld_metal');
    }
    if (rnd() < P('billboard') && rw >= 6) { // rooftop billboard facing the front
      const bwid = Math.min(rw - 1, 9), bh = 3.2, z = fpT.z0 + rd * 0.35, c = [0, roofY + 1.6 + bh / 2, z];
      const bn = looseBone('board', c, [bwid / 2, bh / 2, 0.2]);
      for (const sx of [-1, 1]) box(bn, [sx * bwid * 0.35, roofY + 0.8 + (1.6 + bh) / 2 - 0.8, z - 0.1], [0.2, 1.6 + bh, 0.2], '#3e3a36', 'bld_metal');
      box(bn, c, [bwid, bh, 0.2], '#e8e2d6', 'bld_sign');
      box(bn, [c[0], c[1], z + 0.12], [bwid - 0.4, bh - 0.4, 0.05], accent(), rnd() < 0.5 ? 'bld_neon' : 'bld_sign');
      proxyExtra.push({ bone: bn, prim: { kind: 'box', center: rv(c), size: rv([bwid, bh, 0.3]) } });
    }
  }
  // blade signs on the front corners (vertical, sticking out), lit some of the time
  if (floors >= 2) for (const f of fronts) {
    if (rnd() > P('signs') * 0.6) continue;
    const F = facade(f, fpOf(1)), s = rnd() < 0.5 ? 0.6 : F.L - 0.6, y = gh + Math.min(2, floors - 1) * fh * 0.5;
    const c = along(F, s, y, 0.75), lit = rnd() < 0.6;
    const bn = looseBone('blade', c, [0.6, 1.6, 0.6]);
    el(1, F, s, y, 0.75, 0.25, Math.min(3.2, fh * Math.min(2, floors - 1) * 0.8), 1.3, accent(), lit ? 'bld_neon' : 'bld_sign', { bone: bn });
  }

  // ---- record what the building is
  const chunks = [...chunkInfo].map(([bone, ci]) => ({ bone, c: rv(ci.mn.map((v, k) => (v + ci.mx[k]) / 2)), e: rv(ci.mn.map((v, k) => (ci.mx[k] - v) / 2)), level: ci.level, col: ci.col, ...(ci.loose ? { loose: true } : {}) }));
  const proxy = [...chunkInfo].filter(([, ci]) => !ci.loose).map(([bone, ci]) => ({ bone, prim: { kind: 'box', center: rv(ci.mn.map((v, k) => (v + ci.mx[k]) / 2)), size: rv(ci.mn.map((v, k) => ci.mx[k] - v)) } }));
  proxy.push(...proxyExtra, { bone: name, prim: { kind: 'box', center: [0, 0.075, 0], size: rv([W + 0.4, 0.15, D + 0.4]) } });
  if (p.at || p.yaw) place(state, bone0, solid0, chunks, proxy, p.at || [0, 0], p.yaw || 0);
  state.buildings ||= [];
  // roofs: every band top open to the sky (the top roof and each setback terrace), in building-local coords (before at/yaw):
  // {y, x0, x1, z0, z1, floor}; a terrace's rect is its band's footprint, and the band above (under) stands on its middle
  const roofs = [];
  for (let b = 0; b < nBands; b++) {
    const fl = bandFloors(b), f1 = fl[fl.length - 1], fp = fpOf(f1), isTop = b === nBands - 1;
    if (!isTop && inset[f1 + 1][0] === inset[f1][0] && inset[f1 + 1][1] === inset[f1][1]) continue;
    roofs.push({ y: r3(yOf(f1) + hOf(f1)), x0: r3(fp.x0), x1: r3(fp.x1), z0: r3(fp.z0), z1: r3(fp.z1), floor: f1, ...(isTop ? { top: true } : { under: (() => { const u = fpOf(f1 + 1); return { x0: r3(u.x0), x1: r3(u.x1), z0: r3(u.z0), z1: r3(u.z1) }; })() }) });
  }
  const rec = { name, style: p.style, footprint: [W, D], floors, height: r3(top), roofs, ...(p.at ? { at: p.at } : {}), ...(p.yaw ? { yaw: p.yaw } : {}), bays: [nbx, nbz], bayWidth: [r3(bwx), r3(bwz)], bands: nBands, split: [cutsX.length - 1, cutsZ.length - 1], chunks, proxy, elements: n };
  state.buildings.push(rec);
  state.settings.mergeSolids = true; // one mesh per chunk (per material), not one per window
  if (p.zfight === 'recess') state.settings.zfightFix = 'recess';
  return { building: name, floors, height: rec.height, bays: rec.bays, chunks: chunks.length, solids: n, roofs };
}

export const BUILDING_OPS = {
  add_building: {
    group: 'buildings',
    summary: 'A parametric building: footprint + floors (or height) + style decide how many bays, windows, doors, shopfronts, signs, balconies, fire-escape landings and roof units it has, so a bigger footprint gets MORE of them, not bigger ones. All elements are low-poly geometry. It is cut into chunk bones (floor bands x column cells on bay lines, <= maxChunks) for destruction_clip, and add_lods levels:["proxy"] gives a box-per-chunk far LOD with the detailed facade baked on. Front = +z, ground at y=0, centred on the origin.',
    params: BUILDING_PARAMS,
    example: { op: 'add_building', style: 'brick', footprint: [16, 12], floors: 5, seed: 3 },
    apply(state, p) { return applyBuilding(state, p); },
  },
};
