// Feathers and scales for baked exports (settings.textures 'bake'): rows of overlapping tiles laid along fur's combing
// direction (core/fur.js furFlow), in the base colour and the normal map. No unfolded layout: roots sit in a jittered
// 3D grid; a texel looks at the roots near it, lines each tile up with the local direction, and shows the one on top
// (like roof tiles: the tile whose root is furthest upstream covers the others).
// A material gets them from feathers: true | scales: true (presets plumage, scaly; add_material {feathers, scales,
// featherSize, featherContrast}). settings.fur false turns them off with the fur.
const TEXELS = 12; // default tile width in texels: under this a tile is too small to read as one
export const SIZE_CLASS = [0.62, 1, 1.7]; // head + neck, body, wings + tail
const SMALL = /head|skull|neck|jaw|beak|bill|face|crest|eye/i, BIG = /wing|tail|feather|primar|second|fin|plume/i;

export function featherConfig(m, texelsPerMetre) {
  if (!m?.feathers) return null;
  const f = m.feathers, scale = f.kind === 'scale';
  const texel = 1 / Math.max(1, texelsPerMetre || 300);
  const width = Math.max(5 * texel, TEXELS * texel * (f.size ?? 1) * (scale ? 0.75 : 1));
  return { kind: f.kind, width, aspect: scale ? 1.05 : 1.55, contrast: f.contrast ?? 0.3, depth: width * (scale ? 0.1 : 0.07), sheen: scale ? 0 : 0.2 };
}

// Sets p.fsize (0 small / 1 body / 2 large per vertex) from the name of each vertex's main bone.
export function featherSizes(bones, parts) {
  const cls = bones.map((b) => (BIG.test(b.name) ? 2 : SMALL.test(b.name) ? 0 : 1));
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  for (const p of parts) {
    const n = p.positions.length / 3, S = new Uint8Array(n).fill(1);
    const single = p.joints ? null : cls[idx.get(p.bone)] ?? (BIG.test(p.name || '') ? 2 : 1);
    for (let i = 0; i < n; i++) {
      if (!p.joints) { S[i] = single; continue; }
      let k = 0; for (let j = 1; j < 4; j++) if (p.weights[i * 4 + j] > p.weights[i * 4 + k]) k = j;
      S[i] = cls[p.joints[i * 4 + k]] ?? 1;
    }
    p.fsize = S;
  }
}

function h3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s, 362437);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// The tiles that can cover point q: [along, across, id, ...] in metres from each root, in the frame of the flow f
// (unit tangent) and normal n. `out` is reused. -> count
const BUF = new Float64Array(3 * 160);
export function tilesNear(q, f, n, W, out = BUF) {
  const g = W * 0.7, L = W * 2; // (L: the longest tile any aspect here makes)
  const sx = n[1] * f[2] - n[2] * f[1], sy = n[2] * f[0] - n[0] * f[2], sz = n[0] * f[1] - n[1] * f[0];
  // roots lie upstream: centre the search half a tile back along the flow
  const cx = Math.floor((q[0] - f[0] * L * 0.45) / g), cy = Math.floor((q[1] - f[1] * L * 0.45) / g), cz = Math.floor((q[2] - f[2] * L * 0.45) / g);
  let c = 0;
  for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const X = cx + dx, Y = cy + dy, Z = cz + dz;
    const rx = (X + h3(X, Y, Z, 1)) * g, ry = (Y + h3(X, Y, Z, 2)) * g, rz = (Z + h3(X, Y, Z, 3)) * g;
    const ex = q[0] - rx, ey = q[1] - ry, ez = q[2] - rz;
    const dn = ex * n[0] + ey * n[1] + ez * n[2];
    if (dn > g * 0.5 || dn < -g * 0.5) continue; // a slab one cell thick round the surface: one root per cell of area, so tiles overlap ~2.5 deep
    const al = ex * f[0] + ey * f[1] + ez * f[2];
    if (al < -W * 0.2 || al > L) continue;
    const ac = ex * sx + ey * sy + ez * sz;
    if (ac > W * 0.7 || ac < -W * 0.7) continue;
    out[c * 3] = al; out[c * 3 + 1] = ac; out[c * 3 + 2] = h3(X, Y, Z, 4);
    if (++c >= 160) return c;
  }
  return c;
}
// half-width of a tile at u (0 root .. 1 tip), as a share of W/2: full for most of its length, rounded at the tip
const outline = (u) => (u < 0 ? 0 : u < 0.5 ? 0.82 + 0.36 * u : u >= 1 ? 0 : Math.sqrt(1 - ((u - 0.5) / 0.5) ** 2));
// The tile on top at an offset (da along, db across) from the point tilesNear was asked about.
// -> writes TOP = [u, v, id, rim] (rim: 0 at the outline .. 1 well inside) and returns true, or false in a gap
export const TOP = new Float64Array(4);
export function topTile(list, count, da, db, c) {
  const W = c.width, L = W * c.aspect;
  let best = -1, bal = -Infinity;
  for (let i = 0; i < count; i++) {
    const al = list[i * 3] + da; if (al <= bal || al < 0 || al > L) continue;
    const hw = outline(al / L) * W * 0.5, ac = list[i * 3 + 1] + db;
    if (ac > hw || ac < -hw) continue;
    best = i; bal = al;
  }
  if (best < 0) return false;
  const u = bal / L, hw = outline(u) * W * 0.5, ac = list[best * 3 + 1] + db;
  TOP[0] = u; TOP[1] = hw > 0 ? ac / hw : 0; TOP[2] = list[best * 3 + 2];
  TOP[3] = Math.min(1, Math.min(hw - Math.abs(ac), (1 - u) * L) / (W * 0.14));
  return true;
}
// colour multiplier at a point (q, flow f, normal n; cls = SIZE_CLASS index)
export function featherShade(q, f, n, cls, c0) {
  const c = cls === 1 ? c0 : { ...c0, width: c0.width * SIZE_CLASS[cls] };
  const k = tilesNear(q, f, n, c.width);
  if (!topTile(BUF, k, 0, 0, c)) return 1 - c.contrast * 0.45; // a gap: the dark underneath
  const u = TOP[0], v = TOP[1], id = TOP[2], rim = TOP[3];
  let s = (id - 0.5) * 0.7 + (u - 0.6) * 0.5; // each tile its own tone, lighter toward the tip
  if (c.kind === 'scale') s += 0.25 * (1 - v * v) - 0.1; // a scale is lit along its middle
  else {
    const av = Math.abs(v);
    if (av < 0.1) s -= 0.45 * (1 - av / 0.1); // the shaft
    s += 0.12 * Math.sin((u * c.aspect * 9 - av * 5) * Math.PI * 2 / 1.0) * (c.width > 0 ? 1 : 0) * 0.5; // barbs, slanting out from the shaft
  }
  s -= 0.95 * (1 - rim) * (1 - rim); // the outline and the shadow under it
  return 1 + c.contrast * Math.max(-1.4, Math.min(1, s));
}
// relief (m) at offsets around a point: call tilesNear once, then this for each offset
export function featherHeightAt(list, count, da, db, c) {
  if (!topTile(list, count, da, db, c)) return 0;
  const u = TOP[0], v = TOP[1];
  return c.depth * (0.25 + 0.75 * u) * (1 - 0.45 * v * v) * Math.min(1, TOP[3] * 1.5 + 0.35);
}
export const featherClass = (c0, cls) => (cls === 1 ? c0 : { ...c0, width: c0.width * SIZE_CLASS[cls], depth: c0.depth * SIZE_CLASS[cls] });
