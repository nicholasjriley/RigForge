// node tools/people-detail.mjs  -> web/people.jpg: the six tiling surfaces web/people.js lays over a person, 512 px each, one above
// the other: blotches, twill, knit, leather, skin, strands. red = height, green and blue = slope along u and v.
// Every surface is worked out here; nothing is downloaded.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeJpeg } from '../core/jpeg.js';

const N = 512, TAU = Math.PI * 2, out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web/people.jpg');
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const md = (a, n) => ((a % n) + n) % n, sm = (t) => t * t * t * (t * (t * 6 - 15) + 10), fr = (x) => x - Math.floor(x), mix = (a, b, t) => a + (b - a) * t;
const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// value noise that repeats every (px, py) cells, and its octaves
const vn = (x, y, px, py, s) => { const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j), h = (a, b) => hash(md(a, px), md(b, py), s); return mix(mix(h(i, j), h(i + 1, j), u), mix(h(i, j + 1), h(i + 1, j + 1), u), v); };
const fb = (x, y, px, py, s, o = 4) => { let a = 0.5, r = 0, t = 0; for (let k = 0; k < o; k++) { r += a * vn(x * px, y * py, px, py, s + k); t += a; a *= 0.5; px *= 2; py *= 2; } return r / t; };
// nearest and second nearest scattered point, and which one
const wo = (x, y, p, q, s) => { x *= p; y *= q; const i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, id = 0; for (let k = -1; k < 2; k++) for (let l = -1; l < 2; l++) { const cx = md(i + k, p), cy = md(j + l, q), d = Math.hypot(i + k + hash(cx, cy, s) - x, j + l + hash(cx, cy, s + 9) - y); if (d < a) { b = a; a = d; id = hash(cx, cy, s + 5); } else if (d < b) b = d; } return [a, b, id]; };
const LAYERS = [
  (x, y) => 0.5 + (fb(x, y, 6, 6, 1, 6) - 0.5) * 0.7 - st(0.03, 0, wo(x, y, 20, 20, 4)[0]) * 0.3, // blotches
  (x, y) => { const n = 64, a = fr((x + y) * n), u = Math.sin(a * Math.PI), t = Math.sin((x - y) * n * TAU * 0.5) * 0.5 + 0.5; return 0.3 + u * 0.4 + t * 0.12 + (vn(x * 128, y * 128, 128, 128, 3) - 0.5) * 0.25 + (fb(x, y, 6, 6, 9, 3) - 0.5) * 0.2; }, // twill
  (x, y) => { const n = 26, r = Math.floor(y * n), u = fr(x * n), v = fr(y * n - Math.abs(u - 0.5) * 0.9), k = Math.sin(v * Math.PI) * st(0, 0.2, Math.min(u, 1 - u)) * st(0.02, 0.12, Math.abs(u - 0.5)); return 0.2 + k * 0.55 + (vn(x * 200, y * 200, 200, 200, r + 1) - 0.5) * 0.12 + (fb(x, y, 60, 60, 9, 2) - 0.5) * 0.25; }, // knit
  (x, y) => { const w = wo(x + fb(x, y, 8, 8, 3, 2) * 0.02, y, 34, 34, 6); return 0.3 + st(0, 0.35, w[1] - w[0]) * 0.45 + (fb(x, y, 6, 6, 3, 5) - 0.5) * 0.5; }, // leather
  (x, y) => { const w = wo(x, y, 44, 44, 5), c = wo(x + 0.01 * fb(x, y, 9, 9, 7, 2), y, 26, 26, 8); return 0.62 - st(0.26, 0.02, w[0]) * 0.42 * (0.4 + w[2]) + st(0, 0.3, c[1] - c[0]) * 0.16 + (fb(x, y, 7, 7, 4, 4) - 0.5) * 0.35; }, // skin
  (x, y) => { const b = (fb(x, y, 3, 3, 2, 2) - 0.5) * 0.06; return 0.1 + 0.5 * vn((x + b) * 128, y * 4, 128, 4, 3) + 0.35 * vn((x + b * 1.4) * 40, y * 3, 40, 3, 8) + 0.15 * vn(x * 256, y * 8, 256, 8, 12); }, // strands
];
const px = new Uint8Array(N * N * LAYERS.length * 3), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
LAYERS.forEach((f, l) => {
  const h = new Float32Array(N * N), gx = new Float32Array(N * N), gy = new Float32Array(N * N), all = []; let sum = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) sum += h[j * N + i] = f(i / N, j / N);
  const at = (i, j) => h[md(j, N) * N + md(i, N)]; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; gx[k] = at(i + 1, j) - at(i - 1, j); gy[k] = at(i, j + 1) - at(i, j - 1); if (k % 7 === 0) all.push(Math.abs(gx[k]), Math.abs(gy[k])); }
  all.sort((a, b) => a - b); const g = all[(all.length * 0.975) | 0] || 1, mean = sum / N / N, sd = Math.sqrt(h.reduce((a, v) => a + (v - mean) ** 2, 0) / N / N);
  for (let k = 0; k < N * N; k++) { const o = (l * N * N + k) * 3; px[o] = byte(127.5 + ((h[k] - mean) / sd) * 42); px[o + 1] = byte(127.5 + (gx[k] / g) * 100); px[o + 2] = byte(127.5 + (gy[k] / g) * 100); }
});
const jpg = encodeJpeg(px, N, N * LAYERS.length, 88); fs.writeFileSync(out, jpg); console.log(`web/people.jpg ${N} x ${N * LAYERS.length}, ${(jpg.length / 1024).toFixed(0)} KB`);
