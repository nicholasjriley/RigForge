// A small baseline JPEG writer (4:4:4, no dependencies), for export_glb {textureFormat: 'jpeg'}: a baked 1024 atlas is a
// few MB as PNG and a tenth of that as JPEG. Colour is kept at full resolution: the usual half-size colour planes smear
// one patch of an atlas into its neighbour. spreadPatches fills the empty space round the patches first, or the blocks
// that straddle an edge ring, and smaller mip levels draw a dark line along every seam.
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const QL = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const QC = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
// Huffman tables (JPEG Annex K): code counts per length, then the symbols
const DC_L = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], DC_C = [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const hex = (s) => s.match(/../g).map((x) => parseInt(x, 16));
const AC_L = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], hex('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa')];
const AC_C = [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], hex('0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa'.replace(/ /g, ''))];
const codes = ([n, v]) => { const T = []; let c = 0, k = 0; n.forEach((m, l) => { for (let i = 0; i < m; i++) T[v[k++]] = [c++, l + 1]; c <<= 1; }); return T; };
const COS = Float64Array.from({ length: 64 }, (_, i) => { const u = i >> 3, x = i & 7; return (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16); });

// rgb: 3 bytes per pixel -> a JPEG file (Buffer). quality 1..100
export function encodeJpeg(rgb, W, H, quality = 90) {
  const s = quality < 50 ? 5000 / quality : 200 - quality * 2, table = (Q) => Q.map((q) => Math.max(1, Math.min(255, Math.floor((q * s + 50) / 100)))), q = [table(QL), table(QC)];
  const out = [], seg = (id, b) => out.push(Buffer.from([0xff, id, (b.length + 2) >> 8, (b.length + 2) & 255]), Buffer.from(b));
  out.push(Buffer.from([0xff, 0xd8]));
  seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  q.forEach((t, i) => seg(0xdb, [i, ...ZZ.map((z) => t[z])]));
  seg(0xc0, [8, H >> 8, H & 255, W >> 8, W & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  [[0x00, DC_L], [0x10, AC_L], [0x01, DC_C], [0x11, AC_C]].forEach(([id, [n, v]]) => seg(0xc4, [id, ...n, ...v]));
  seg(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]);
  let buf = Buffer.alloc(Math.max(4096, W * H)), at = 0, acc = 0, bits = 0;
  const put = (v, n) => { acc = (acc << n) | v; bits += n; while (bits >= 8) { const b = (acc >>> (bits - 8)) & 255; if (at + 2 > buf.length) buf = Buffer.concat([buf, Buffer.alloc(buf.length)]); buf[at++] = b; if (b === 255) buf[at++] = 0; bits -= 8; acc &= (1 << bits) - 1; } };
  const dc = [codes(DC_L), codes(DC_C)], ac = [codes(AC_L), codes(AC_C)], last = [0, 0, 0], F = new Float64Array(64), G = new Float64Array(64), B = [new Float64Array(64), new Float64Array(64), new Float64Array(64)], Z = new Int32Array(64);
  const size = (v) => 32 - Math.clz32(Math.abs(v)), val = (v, n) => put(v < 0 ? v + (1 << n) - 1 : v, n);
  for (let by = 0; by < H; by += 8) for (let bx = 0; bx < W; bx += 8) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const o = (Math.min(H - 1, by + y) * W + Math.min(W - 1, bx + x)) * 3, r = rgb[o], g = rgb[o + 1], b = rgb[o + 2], i = y * 8 + x; B[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128; B[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b; B[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b; }
    for (let c = 0; c < 3; c++) {
      const P = B[c], t = c ? 1 : 0, Q = q[t];
      for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let a = 0; for (let x = 0; x < 8; x++) a += COS[u * 8 + x] * P[y * 8 + x]; F[y * 8 + u] = a; }
      for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let a = 0; for (let y = 0; y < 8; y++) a += COS[v * 8 + y] * F[y * 8 + u]; G[v * 8 + u] = a; }
      let end = 0; for (let i = 0; i < 64; i++) { Z[i] = Math.round(G[ZZ[i]] / Q[ZZ[i]]); if (Z[i]) end = i; }
      const d = Z[0] - last[c], n = size(d); last[c] = Z[0]; put(...dc[t][n]); if (n) val(d, n);
      let run = 0;
      for (let i = 1; i <= end; i++) { if (!Z[i]) { run++; continue; } while (run > 15) { put(...ac[t][0xf0]); run -= 16; } const m = size(Z[i]); put(...ac[t][(run << 4) | m]); val(Z[i], m); run = 0; }
      if (end < 63) put(...ac[t][0]);
    }
  }
  if (bits) put((1 << (8 - bits)) - 1, 8 - bits);
  return Buffer.concat([...out, buf.subarray(0, at), Buffer.from([0xff, 0xd9])]);
}

// Which texels a set of triangles covers: uvs = [{uv: Float32Array, idx}], a byte per texel
export function coverage(uvs, W, H) {
  const on = new Uint8Array(W * H);
  for (const { uv, idx } of uvs) for (let i = 0; i < idx.length; i += 3) {
    const p = [0, 1, 2].map((k) => [uv[idx[i + k] * 2] * W, uv[idx[i + k] * 2 + 1] * H]), [a, b, c] = p, D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(D) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, u = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / D, v = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / D; if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) on[y * W + x] = 1; }
  }
  return on;
}
// Every patch's colour runs on into the empty space round it (push and pull: averaged down a pyramid, filled from the
// coarser level). rgb is changed in place; what the bake already spread by a few texels is overwritten with the same colours.
export function spreadPatches(rgb, on, W, H) {
  const top = { w: W, h: H, c: Float32Array.from(rgb), m: Float32Array.from(on) }, lv = [top];
  for (let i = 0; i < W * H; i++) if (!on[i]) top.c[i * 3] = top.c[i * 3 + 1] = top.c[i * 3 + 2] = 0;
  while (lv.at(-1).w > 1 && lv.at(-1).h > 1) {
    const p = lv.at(-1), w = p.w >> 1, h = p.h >> 1, c = new Float32Array(w * h * 3), m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let n = 0; const o = y * w + x; for (let k = 0; k < 4; k++) { const i = (y * 2 + (k >> 1)) * p.w + x * 2 + (k & 1); if (!p.m[i]) continue; n++; for (let j = 0; j < 3; j++) c[o * 3 + j] += p.c[i * 3 + j]; } if (n) { m[o] = 1; for (let j = 0; j < 3; j++) c[o * 3 + j] /= n; } }
    lv.push({ w, h, c, m });
  }
  for (let l = lv.length - 2; l >= 0; l--) { const p = lv[l], n = lv[l + 1]; for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const i = y * p.w + x; if (p.m[i]) continue; const o = Math.min(n.h - 1, y >> 1) * n.w + Math.min(n.w - 1, x >> 1); for (let j = 0; j < 3; j++) p.c[i * 3 + j] = n.c[o * 3 + j]; } }
  for (let i = 0; i < W * H; i++) if (!on[i]) for (let j = 0; j < 3; j++) rgb[i * 3 + j] = Math.max(0, Math.min(255, Math.round(top.c[i * 3 + j])));
  return rgb;
}
