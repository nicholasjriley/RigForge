// Smaller GLB meshes: settings.vertices 'keep' (default) | 'weld' | 'flat'.
//
// A built part stores every triangle with its own three vertices (solids are faceted, and flesh corners are copies
// too), so a box-heavy building carries ~3 vertices per triangle where its shape has well under one.
//   weld: merge vertices whose EVERY attribute is bit-identical (position, normal, colour, skin, uv, materials,
//         morph deltas). Nothing changes on screen; a faceted part still keeps one vertex per face at each corner,
//         because the faces' normals differ, so the saving is small (~20%).
//   flat: weld too, and first drop NORMAL from every part that is flat-shaded (each corner's normal is its triangle's
//         face normal). glTF says a viewer MUST compute flat normals when NORMAL is absent (three.js GLTFLoader turns
//         on material.flatShading), so those parts look the same and their corners collapse: ~4-5x smaller files.
//         Smooth parts (flesh), parts with blend shapes and baked parts (tangents + normal map) keep their normals
//         and are only welded.
// Triangle order is kept, so per-triangle data (part.inner, material groups) still lines up.
import { ATTR_WIDTH } from './uv.js';

const WIDTH = { ...ATTR_WIDTH, uv: 2, tangents: 4 };

// true when every non-degenerate triangle's corner normals point along its face normal
export function isFlat(p, tol = 0.999) {
  const { positions: P, normals: N, indices: I } = p;
  if (!N) return false;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue; // degenerate: says nothing
    nx /= l; ny /= l; nz /= l;
    for (const v of [a, b, c]) {
      const m = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1;
      if ((N[v] * nx + N[v + 1] * ny + N[v + 2] * nz) / m < tol) return false;
    }
  }
  return true;
}

export const VERTEX_MODES = ['keep', 'weld', 'flat'];
// one part -> { part, flat } with shared vertices merged (and NORMAL dropped when flat)
export function slimPart(p, mode) {
  if (!mode || mode === 'keep') return { part: p, flat: false };
  const flat = mode === 'flat' && !p.tangents && !(p.morphs && p.morphs.length) && isFlat(p);
  const n = p.positions.length / 3;
  // per-vertex arrays to compare (and to carry), as raw bits so -0/+0 or NaN never merge by accident
  const arrays = [];
  for (const [k, w] of Object.entries(WIDTH)) {
    const a = p[k];
    if (!a || (flat && k === 'normals') || a.length !== n * w) continue;
    arrays.push({ k, w, a, bits: a.BYTES_PER_ELEMENT === 4 && a.buffer ? new Uint32Array(a.buffer, a.byteOffset, a.length) : a });
  }
  const morphs = (p.morphs || []).map((m) => ({ ...m }));
  for (const m of morphs) for (const k of ['dp', 'dn']) if (m[k] && m[k].length === n * 3) arrays.push({ morph: m, k, w: 3, a: m[k], bits: new Uint32Array(m[k].buffer, m[k].byteOffset, m[k].length) });
  const map = new Uint32Array(n), first = [], seen = new Map();
  for (let i = 0; i < n; i++) {
    let key = '';
    for (const { w, bits } of arrays) for (let x = 0; x < w; x++) key += bits[i * w + x] + ',';
    let j = seen.get(key);
    if (j === undefined) { j = first.length; seen.set(key, j); first.push(i); }
    map[i] = j;
  }
  if (first.length === n && !flat) return { part: p, flat: false }; // nothing to merge
  const out = { ...p, indices: p.indices.map((v) => map[v]) };
  if (flat) out.normals = null;
  for (const { k, w, a, morph } of arrays) {
    const b = new a.constructor(first.length * w);
    first.forEach((src, dst) => { for (let x = 0; x < w; x++) b[dst * w + x] = a[src * w + x]; });
    if (morph) morph[k] = b; else out[k] = b;
  }
  if (morphs.length) out.morphs = morphs;
  return { part: out, flat };
}
