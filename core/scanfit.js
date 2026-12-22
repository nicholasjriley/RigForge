// Scanned / photographed coloring pages (Dec 10). A printed page never comes back exactly as it was printed: a phone
// photo has perspective and some table round the paper, a printer's "fit to page" shrinks everything a few percent, a
// flatbed scan is a little bigger than the paper and the sheet sits a few mm off the corner. Taking each picture back
// out of where the page *should* be (the image edge to edge = the page edge to edge) puts all the paint "off by a bit".
//
// fitPage finds where the page really is: the four page corners in the image (a homography, so perspective too),
// chosen so the template's silhouettes (labels png placed as the print page placed them) land on the coloured-in ink
// and the band just outside them on clean paper. A coarse search (scale, shift) at 1/8 of print resolution, then a
// climb of the eight corner coordinates at 1/8 and 1/4.
//
// extractSheet takes the template-sized picture sheet back out of the image through that homography, with a manual
// `adjust` on top: { x, y } shift in % of the sheet's width / height, { scaleX, scaleY } about the sheet's centre,
// { rotate } degrees clockwise. The adjustment moves the paint: x +1 = the paint lands 1% of the page further right.
import sharp from 'sharp';

// --- homographies: 3x3 row-major, h[8] = 1 ---
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) { // Gaussian elimination, partial pivoting
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('degenerate corners');
    for (let r = 0; r < 8; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let q = c; q < 8; q++) A[r][q] -= k * A[c][q]; b[r] -= k * b[c]; }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}
export const project = (H, x, y) => { const w = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };

// --- manual adjustment ---
export const NO_ADJUST = Object.freeze({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 });
export function normAdjust(a) {
  if (a == null) return { ...NO_ADJUST };
  if (typeof a !== 'object') throw new Error('adjust: {x, y, scaleX, scaleY, rotate}');
  const o = { ...NO_ADJUST };
  for (const k of Object.keys(a)) if (!(k in NO_ADJUST) && k !== 'scale') throw new Error(`adjust: unknown '${k}' (x, y, scaleX, scaleY, scale, rotate)`);
  if (a.scale != null) o.scaleX = o.scaleY = Number(a.scale);
  for (const k of Object.keys(NO_ADJUST)) if (a[k] != null) o[k] = Number(a[k]);
  if (!(Math.abs(o.x) <= 25 && Math.abs(o.y) <= 25)) throw new Error('adjust x / y: -25..25 (% of the page or sheet)');
  if (!(o.scaleX >= 0.5 && o.scaleX <= 2 && o.scaleY >= 0.5 && o.scaleY <= 2)) throw new Error('adjust scaleX / scaleY: 0.5..2');
  if (!(Math.abs(o.rotate) <= 45)) throw new Error('adjust rotate: -45..45 degrees');
  for (const k of Object.keys(o)) o[k] = +o[k].toFixed(4);
  return o;
}
export const isNoAdjust = (a) => !a || Object.keys(NO_ADJUST).every((k) => (a[k] ?? NO_ADJUST[k]) === NO_ADJUST[k]);
// -> (x, y) on the output sheet -> where to read it on the unadjusted sheet
function adjustInverse(a, W, H) {
  const cx = W / 2, cy = H / 2, tx = (a.x / 100) * W, ty = (a.y / 100) * H, t = (a.rotate * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return (x, y) => {
    const dx = x - cx - tx, dy = y - cy - ty;
    const rx = c * dx + s * dy, ry = -s * dx + c * dy; // (inverse of a clockwise turn on y-down)
    return [cx + rx / a.scaleX, cy + ry / a.scaleY];
  };
}

// a tile of the print page (json.print.tiles: rect on the template, rot, place on the page): template px <-> page px
function tileMaps(t) {
  const [rx, ry, rw, rh] = t.rect, [px, py, pw, ph] = t.place, rot = t.rot || 0, [w, h] = rot ? [rh, rw] : [rw, rh];
  const toPage = (lx, ly) => { const [nx, ny] = rot === 90 ? [rh - ly, lx] : rot === 270 ? [ly, rw - lx] : [lx, ly]; return [px + (nx * pw) / w, py + (ny * ph) / h]; };
  const toTpl = (X, Y) => { const nx = ((X - px) / pw) * w, ny = ((Y - py) / ph) * h; const [lx, ly] = rot === 90 ? [ny, rh - nx] : rot === 270 ? [rw - ny, nx] : [nx, ny]; return [rx + lx, ry + ly]; };
  return { toPage, toTpl };
}

// --- the fit ---
const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
// ink: anything that isn't paper (colouring, lines, the table round the page), 0..1
function inkMap(rgb, w, h) {
  const n = w * h, lum = new Float32Array(n), sat = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]; lum[i] = lumOf(r, g, b); sat[i] = Math.max(r, g, b) - Math.min(r, g, b); }
  const paper = Float32Array.from(lum).sort()[Math.floor(n * 0.9)];
  const ink = new Float32Array(n);
  for (let i = 0; i < n; i++) ink[i] = Math.max(0, Math.min(1, (paper - lum[i] + 0.6 * sat[i] - 8) / 90));
  return ink;
}
function boxBlur(a, w, h, r) {
  if (r < 1) return a;
  // (box blur of radius r along x then y, twice: close to a gaussian; edges average what is there)
  const horiz = (src) => { const out = new Float32Array(src.length); for (let y = 0; y < h; y++) { const row = y * w; let s = 0, c = 0; for (let x = -r; x < w; x++) { if (x + r < w) { s += src[row + x + r]; c++; } if (x - r - 1 >= 0) { s -= src[row + x - r - 1]; c--; } if (x >= 0) out[row + x] = s / c; } } return out; };
  const vert = (src) => { const out = new Float32Array(src.length); for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let y = -r; y < h; y++) { if (y + r < h) { s += src[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= src[(y - r - 1) * w + x]; c--; } if (y >= 0) out[y * w + x] = s / c; } } return out; };
  return vert(horiz(vert(horiz(a))));
}
// What the page should look like at scale f (page px -> work px), as points: inside the silhouettes, and in a band just
// outside them. tiles: which of pr.tiles (default all).
function expected(labels, S, pr, f, band, tiles = pr.tiles) {
  const Wp = Math.round(pr.W * f), Hp = Math.round(pr.H * f), M = new Uint8Array(Wp * Hp), inTile = new Uint8Array(Wp * Hp);
  const grey = (o) => labels[o] === 128 && labels[o + 1] === 128 && labels[o + 2] === 128;
  for (const t of tiles) {
    const { toTpl } = tileMaps(t), [px, py, pw, ph] = t.place;
    for (let wy = Math.floor(py * f); wy < Math.ceil((py + ph) * f) && wy < Hp; wy++) for (let wx = Math.floor(px * f); wx < Math.ceil((px + pw) * f) && wx < Wp; wx++) {
      const X = (wx + 0.5) / f, Y = (wy + 0.5) / f; if (X < px || Y < py || X >= px + pw || Y >= py + ph) continue;
      const [tx, ty] = toTpl(X, Y), ix = Math.min(S - 1, Math.max(0, Math.floor(tx))), iy = Math.min(S - 1, Math.max(0, Math.floor(ty)));
      if (!grey((iy * S + ix) * 3)) M[wy * Wp + wx] = 1;
    }
  }
  // the band: 2..band px outside the silhouettes (chessboard distance; the ring touching the outline holds the drawn line)
  let D = Uint8Array.from(M);
  const out = [], inn = [];
  for (let r = 1; r <= band; r++) {
    const next = Uint8Array.from(D);
    for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) { const o = y * Wp + x; if (D[o]) continue; if ((x > 0 && D[o - 1]) || (x < Wp - 1 && D[o + 1]) || (y > 0 && D[o - Wp]) || (y < Hp - 1 && D[o + Wp])) next[o] = 1; }
    for (let o = 0; o < next.length; o++) if (next[o] && !D[o] && r > 1) out.push(o);
    D = next;
  }
  for (let o = 0; o < M.length; o++) if (M[o]) inn.push(o);
  const pts = (list) => { const a = new Float32Array(list.length * 2); list.forEach((o, i) => { a[i * 2] = (o % Wp) + 0.5; a[i * 2 + 1] = Math.floor(o / Wp) + 0.5; }); return a; };
  return { Wp, Hp, inPts: pts(inn), outPts: pts(out) };
}
function sampler(map, w, h, outside = 0.3) {
  return (u, v) => {
    u -= 0.5; v -= 0.5;
    if (u < 0 || v < 0 || u > w - 1 || v > h - 1) return outside;
    const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = u - x0, fy = v - y0;
    const a = map[y0 * w + x0] * (1 - fx) + map[y0 * w + x1] * fx, b = map[y1 * w + x0] * (1 - fx) + map[y1 * w + x1] * fx;
    return a * (1 - fy) + b * fy;
  };
}
// how well the page fits: colour inside the silhouettes and not just outside them. map(x, y) -> [x, y]: work page ->
// work image. (Tried Dec 10: also scoring the printed grey outlines where the colouring left them showing. In a phone
// photo they are under a pixel wide and mostly coloured over, too faint to steer anything.)
function fitScore(E, at, map, stride = 1) {
  const mean = (P) => { let s = 0, n = 0; for (let i = 0; i < P.length; i += 2 * stride) { const [u, v] = map(P[i], P[i + 1]); s += at(u, v); n++; } return n ? s / n : 0; };
  return mean(E.inPts) - mean(E.outPts);
}
function cornerScore(E, at, stride = 1) {
  const pageC = [[0, 0], [E.Wp, 0], [E.Wp, E.Hp], [0, E.Hp]];
  return (c) => { let H; try { H = homography(pageC, [[c[0], c[1]], [c[2], c[3]], [c[4], c[5]], [c[6], c[7]]]); } catch { return -9; } return fitScore(E, at, (x, y) => project(H, x, y), stride); };
}
function climb(score, c0, steps) {
  let c = c0.slice(), best = score(c);
  for (const st of steps) {
    for (let it = 0; it < 60; it++) {
      let moved = false;
      const tries = [];
      for (let k = 0; k < 8; k++) for (const d of [st, -st]) { const n = c.slice(); n[k] += d; tries.push(n); }
      for (const d of [st, -st]) {
        tries.push(c.map((v, i) => (i % 2 ? v : v + d)), c.map((v, i) => (i % 2 ? v + d : v))); // shift
        const cx = (c[0] + c[2] + c[4] + c[6]) / 4, cy = (c[1] + c[3] + c[5] + c[7]) / 4, k = 1 + d / Math.max(1, c[2] - c[0]);
        tries.push(c.map((v, i) => (i % 2 ? cy + (v - cy) * k : cx + (v - cx) * k))); // scale
      }
      for (const n of tries) { const s = score(n); if (s > best + 1e-6) { best = s; c = n; moved = true; } }
      if (!moved) break;
    }
  }
  return { c, score: best };
}

// rgb: the image (raw RGB, w x h, already turned upright); labels: the template's label map (S x S x 3); pr: json.print.
// -> { corners: page corners (top-left, top-right, bottom-right, bottom-left) in image px, H (page px -> image px),
//      tiles: per picture { dx, dy (page px), s } on top of H, score, score0 (the image taken as the page edge to
//      edge), outInk (0..1: ink just outside the silhouettes at the fit), moved (how far the corners went, % of the image width) }
export async function fitPage(rgb, w, h, labels, S, pr) {
  const s0 = Math.min(w / pr.W, h / pr.H); // (image px per page px when the page just fits in the image)
  const was = [[0, 0], [w, 0], [w, h], [0, h]]; // (where the page was assumed to be: the image edge to edge)
  const raw = () => sharp(Buffer.from(rgb.buffer, rgb.byteOffset, rgb.byteLength), { raw: { width: w, height: h, channels: 3 } });
  const level = async (f, band) => {
    const g = f / s0, ww = Math.max(8, Math.round(w * g)), hh = Math.max(8, Math.round(h * g));
    const ink = inkMap(await raw().resize(ww, hh, { fit: 'fill' }).raw().toBuffer(), ww, hh);
    const at = (r) => sampler(boxBlur(ink, ww, hh, r), ww, hh);
    return { f, band, ww, hh, sx: ww / w, sy: hh / h, at: [at(0), at(1), at(3)], E: (tiles) => expected(labels, S, pr, f, band, tiles) };
  };
  // 1/8 of print resolution: a coarse search of scale and shift, then the corners
  const A = await level(1 / 8, 4), EA = A.E();
  const init = [0, 0, A.ww, 0, A.ww, A.hh, 0, A.hh];
  const score0 = cornerScore(EA, A.at[0])(init);
  const coarse = cornerScore(EA, A.at[2], 3);
  let best = { s: -9, c: init };
  for (let s = 0.86; s <= 1.0601; s += 0.02) for (let tx = -0.08; tx <= 0.0801; tx += 0.01) for (let ty = -0.08; ty <= 0.0801; ty += 0.01) {
    const n = init.map((v, i) => (i % 2 ? A.hh / 2 + (v - A.hh / 2) * s + ty * A.hh : A.ww / 2 + (v - A.ww / 2) * s + tx * A.ww)), sc = coarse(n);
    if (sc > best.s) best = { s: sc, c: n };
  }
  let c = climb(coarse, best.c, [2, 1]).c;
  c = climb(cornerScore(EA, A.at[1]), c, [1, 0.5]).c;
  // 1/4 (or the image's own resolution if lower): the corners finer
  const B = await level(Math.min(1 / 4, s0), 6), EB = B.E();
  c = c.map((v, i) => (i % 2 ? (v / A.sy) * B.sy : (v / A.sx) * B.sx));
  c = climb(cornerScore(EB, B.at[1]), c, [1, 0.5]).c;
  let score;
  ({ c, score } = climb(cornerScore(EB, B.at[0]), c, [0.5, 0.25]));
  const corners = [0, 1, 2, 3].map((i) => [+(c[i * 2] / B.sx).toFixed(2), +(c[i * 2 + 1] / B.sy).toFixed(2)]);
  // (how inky the band just outside the silhouettes is at the fit: paper round a drawing is near 0; well over a third
  // means this is no drawing on white paper, and the fit is not to be trusted)
  const Hb = homography([[0, 0], [EB.Wp, 0], [EB.Wp, EB.Hp], [0, EB.Hp]], [0, 1, 2, 3].map((i) => [c[i * 2], c[i * 2 + 1]]));
  let outInk = 0; for (let i = 0; i < EB.outPts.length; i += 2) { const [u, v] = project(Hb, EB.outPts[i], EB.outPts[i + 1]); outInk += B.at[0](u, v); }
  outInk /= Math.max(1, EB.outPts.length / 2);
  const PW = EB.Wp / B.f, PH = EB.Hp / B.f; // (the work page rounds to whole px: keep exactly its scale)
  const H = homography([[0, 0], [PW, 0], [PW, PH], [0, PH]], corners);
  const moved = (Math.max(...corners.map(([x, y], i) => Math.hypot(x - was[i][0], y - was[i][1]))) / w) * 100;
  // then each picture on its own, a little (paper that isn't flat, a lens): a shift of up to 1.5% of the page and a
  // scale of 0.98..1.02 about the picture's middle, kept only where it clearly helps (colouring past the lines pulls
  // the scale up, so it stays small)
  const tiles = [];
  if (pr.tiles.length > 1) {
    const Hw = homography([[0, 0], [EB.Wp, 0], [EB.Wp, EB.Hp], [0, EB.Hp]], [0, 1, 2, 3].map((i) => [c[i * 2], c[i * 2 + 1]]));
    const lim = 0.015 * pr.W * B.f;
    for (const t of pr.tiles) {
      const E = B.E([t]), [px, py, pw, ph] = t.place, cx = (px + pw / 2) * B.f, cy = (py + ph / 2) * B.f, k1 = 1 / (Math.max(pw, ph) * B.f);
      const sc = (at) => (p) => (Math.abs(p[0]) > lim || Math.abs(p[1]) > lim || Math.abs(p[2]) > 0.02 ? -9
        : fitScore(E, at, (x, y) => project(Hw, cx + (x - cx) * (1 + p[2]) + p[0], cy + (y - cy) * (1 + p[2]) + p[1])));
      const base = sc(B.at[0])([0, 0, 0]);
      let p = [0, 0, 0];
      for (const [at, steps] of [[B.at[1], [1, 0.5]], [B.at[0], [0.5, 0.25]]]) {
        const f = sc(at);
        for (const st of steps) for (let it = 0; it < 40; it++) {
          let bs = f(p), moved2 = false;
          for (const [k, d] of [[0, st], [0, -st], [1, st], [1, -st], [2, st * k1], [2, -st * k1]]) { const n = p.slice(); n[k] += d; const s = f(n); if (s > bs + 1e-6) { bs = s; p = n; moved2 = true; } }
          if (!moved2) break;
        }
      }
      const after = sc(B.at[0])(p);
      tiles.push(after > base + 0.01 && E.inPts.length > 200 ? { dx: +(p[0] / B.f).toFixed(1), dy: +(p[1] / B.f).toFixed(1), s: +(1 + p[2]).toFixed(4) } : { dx: 0, dy: 0, s: 1 });
    }
  }
  return { corners, H, ...(tiles.length ? { tiles } : {}), score: +score.toFixed(4), score0: +score0.toFixed(4), outInk: +outInk.toFixed(4), moved: +moved.toFixed(2) };
}

// The picture sheet (S x S, white where no tile is) out of the image: each template pixel of each tile -> its place on
// the page -> (adjust) -> image px through H, sampled bilinearly. tiles default to one tile that is the whole sheet.
// tileFit: fitPage's per-picture corrections (same order as tiles).
export function extractSheet(rgb, w, h, { S, tiles, H, pageW, pageH, adjust = null, tileFit = null }) {
  const out = new Uint8Array(S * S * 3).fill(255), inv = adjust && !isNoAdjust(adjust) ? adjustInverse(normAdjust(adjust), pageW, pageH) : null;
  for (const [ti, t] of tiles.entries()) {
    const { toPage } = tileMaps(t), [rx, ry, rw, rh] = t.rect, tf = tileFit?.[ti], [px, py, pw, ph] = t.place, cx = px + pw / 2, cy = py + ph / 2;
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
      let [X, Y] = toPage(x - rx + 0.5, y - ry + 0.5);
      if (inv) [X, Y] = inv(X, Y);
      if (tf) { X = cx + (X - cx) * tf.s + tf.dx; Y = cy + (Y - cy) * tf.s + tf.dy; }
      let [u, v] = project(H, X, Y); u -= 0.5; v -= 0.5;
      const o = (y * S + x) * 3;
      if (u < -0.5 || v < -0.5 || u > w - 0.5 || v > h - 0.5) continue; // (off the image: white paper)
      u = Math.max(0, Math.min(w - 1, u)); v = Math.max(0, Math.min(h - 1, v));
      const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = u - x0, fy = v - y0;
      for (let k = 0; k < 3; k++) {
        const a = rgb[(y0 * w + x0) * 3 + k] * (1 - fx) + rgb[(y0 * w + x1) * 3 + k] * fx, b = rgb[(y1 * w + x0) * 3 + k] * (1 - fx) + rgb[(y1 * w + x1) * 3 + k] * fx;
        out[o + k] = Math.round(a * (1 - fy) + b * fy);
      }
    }
  }
  return out;
}
