// The human the people are made from: core/people/human.bin (tools/bake-human.mjs packs it from MakeHuman's CC0 base
// mesh, targets and skin weights). One mesh topology for every body, so a region (a hairline, a sleeve) or a skin weight
// written once on the template holds for all of them. Loaded on the first add_person, then kept.
import fs from 'node:fs';
import zlib from 'node:zlib';

let D = null;
export function human() {
  if (D) return D;
  const f = fs.readFileSync(new URL('./human.bin', import.meta.url));
  if (f.toString('latin1', 0, 4) !== 'RFHM') throw new Error('core/people/human.bin is not a packed human (tools/bake-human.mjs makes it)');
  const hl = f.readUInt32LE(4), H = JSON.parse(f.toString('utf8', 8, 8 + hl)), raw = zlib.brotliDecompressSync(f.subarray(8 + hl));
  const unzig = ([o, len], out) => { const n = len / 2; for (let i = 0; i < n; i++) { const z = raw[o + i] | (raw[o + n + i] << 8); out[i] = z & 1 ? -(z + 1) / 2 : z / 2; } return out; };
  // columns x, y, z, each running differences
  const undelta = (at) => { const n = at[1] / 6, c = unzig(at, new Int32Array(n * 3)), out = new Float32Array(n * 3); for (let k = 0; k < 3; k++) { let p = 0; for (let i = 0; i < n; i++) { p += c[k * n + i]; out[i * 3 + k] = p * H.step; } } return out; };
  const q = unzig(H.quads, new Int32Array(H.nQuads * 4)); for (let i = 4; i < q.length; i++) q[i] += q[i - 4];
  const cache = new Map();
  D = {
    n: H.n, nMesh: H.nMesh, pos: undelta(H.pos), quads: q, meshes: H.meshes, joints: H.joints, bones: H.bones, source: H.source,
    wj: raw.subarray(H.wj[0], H.wj[0] + H.wj[1]), ww: raw.subarray(H.ww[0], H.ww[0] + H.ww[1]),
    names: Object.keys(H.targets), has: (n) => n in H.targets,
    target(name) { // -> {i: Int32Array | null (null = every vertex), d: Float32Array xyz}
      let t = cache.get(name); if (t) return t;
      const h = H.targets[name]; if (!h) return null;
      t = { i: null, d: undelta(h.d) };
      if (h.i) { t.i = unzig(h.i, new Int32Array(h.n)); let p = 0; for (let k = 0; k < t.i.length; k++) t.i[k] = p += t.i[k]; }
      cache.set(name, t); return t;
    },
    add(P, name, w) { // P += w x target
      if (!w) return; const t = this.target(name); if (!t) return;
      const { i, d } = t;
      if (!i) for (let k = 0; k < d.length; k++) P[k] += d[k] * w;
      else for (let k = 0; k < i.length; k++) { const a = i[k] * 3; P[a] += d[k * 3] * w; P[a + 1] += d[k * 3 + 1] * w; P[a + 2] += d[k * 3 + 2] * w; }
    },
  };
  return D;
}
