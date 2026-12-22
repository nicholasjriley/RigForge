// Image textures for materials: add_material {texture: '<name>'} projects a tileable image onto every surface made of
// that material (triplanar: no UVs needed, works on any SDF shape) when the GLB is baked (settings.textures 'bake').
//   mode 'detail' (default): the image's light/dark modulates the shape's own colour. A sepia catalog print of fur
//     becomes brown fur on a brown shape, black plush on a black coat: one swatch, any colour.
//   mode 'color': the image's colours replace the shape colour (strength blends).
// import_texture (MCP tool) crops a swatch from any picture (an old catalog page, a photo), makes it tile seamlessly
// and saves <models>/textures/<name>.png. Textures are files next to the docs, so the op log stays a pure replay.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

// ---------------------------------------------------------------- PNG (8-bit gray / RGB / RGBA, not interlaced)
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let o = 8, w = 0, h = 0, ct = 0, bd = 0, il = 0;
  const idat = [];
  while (o < buf.length) {
    const n = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + n);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; il = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + n;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct];
  if (bd !== 8 || !ch || il) throw new Error(`PNG ${w}x${h}: only 8-bit gray/RGB/RGBA non-interlaced (got depth ${bd}, colour type ${ct}${il ? ', interlaced' : ''})`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, px = new Uint8Array(w * h * ch);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[dst + x - ch] : 0, b = y ? px[dst - stride + x] : 0, c = x >= ch && y ? px[dst - stride + x - ch] : 0, v = raw[src + x];
      let r;
      if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + b; else if (f === 3) r = v + ((a + b) >> 1);
      else { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      px[dst + x] = r & 255;
    }
  }
  // -> linear-ish 0..1 RGB floats + luminance stats
  const rgb = new Float32Array(w * h * 3), lum = new Float32Array(w * h);
  let mean = 0;
  for (let i = 0; i < w * h; i++) {
    const r = px[i * ch] / 255, g = ch >= 3 ? px[i * ch + 1] / 255 : r, b = ch >= 3 ? px[i * ch + 2] / 255 : r;
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b; mean += lum[i];
  }
  return { w, h, rgb, lum, mean: mean / (w * h) };
}

const cache = new Map(); // path -> {mtime, img}
export function loadTexture(dir, name) {
  const f = path.join(dir, `${name}.png`);
  if (!fs.existsSync(f)) {
    const have = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.png')).map((x) => x.slice(0, -4)) : [];
    throw new Error(`texture '${name}' not found in ${dir}${have.length ? ` (have: ${have.join(', ')})` : ' (import_texture makes one)'}`);
  }
  const m = fs.statSync(f).mtimeMs, c = cache.get(f);
  if (c && c.m === m) return c.img;
  const img = decodePng(fs.readFileSync(f));
  cache.set(f, { m, img });
  return img;
}

// bilinear, wrapping
function sample(img, u, v, out) {
  const { w, h, rgb } = img;
  const x = (((u % 1) + 1) % 1) * w - 0.5, y = (((v % 1) + 1) % 1) * h - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const X0 = ((x0 % w) + w) % w, X1 = (X0 + 1) % w, Y0 = ((y0 % h) + h) % h, Y1 = (Y0 + 1) % h;
  for (let k = 0; k < 3; k++) {
    const a = rgb[(Y0 * w + X0) * 3 + k], b = rgb[(Y0 * w + X1) * 3 + k], c = rgb[(Y1 * w + X0) * 3 + k], d = rgb[(Y1 * w + X1) * 3 + k];
    out[k] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  return out;
}
// triplanar: three projections blended by the normal (sharpened), so no seams and no UVs
const tmp = [new Float32Array(3), new Float32Array(3), new Float32Array(3)];
export function triplanar(tex, p, n, out) {
  const s = 1 / tex.scale;
  let wx = Math.abs(n[0]) ** 4, wy = Math.abs(n[1]) ** 4, wz = Math.abs(n[2]) ** 4;
  const t = wx + wy + wz || 1; wx /= t; wy /= t; wz /= t;
  // (the image's "up" runs along world +Y on the side projections: fur strokes and plush nap hang the way they were drawn)
  sample(tex.img, p[2] * s, -p[1] * s, tmp[0]);
  sample(tex.img, p[0] * s, p[2] * s, tmp[1]);
  sample(tex.img, p[0] * s, -p[1] * s, tmp[2]);
  for (let k = 0; k < 3; k++) out[k] = tmp[0][k] * wx + tmp[1][k] * wy + tmp[2][k] * wz;
  return out;
}
// apply to a texel colour in place
const smp = new Float32Array(3);
export function applyTexture(tex, base, o, p, n) {
  triplanar(tex, p, n, smp);
  const st = tex.strength;
  if (tex.mode === 'color') { for (let k = 0; k < 3; k++) base[o * 3 + k] = base[o * 3 + k] * (1 - st) + smp[k] * st; return; }
  const L = 0.2126 * smp[0] + 0.7152 * smp[1] + 0.0722 * smp[2];
  const f = Math.max(0, Math.min(2.6, 1 + st * (L / Math.max(0.03, tex.img.mean) - 1)));
  for (let k = 0; k < 3; k++) base[o * 3 + k] = Math.min(1, base[o * 3 + k] * f);
}

// ---------------------------------------------------------------- import: crop -> seamless tile -> PNG
// Uses sharp (an optional dependency, already in node_modules via glTF-Transform's toolchain) for decoding any image
// format (webp, jpg, png...) and resizing.
function sharpLib() {
  try { return createRequire(import.meta.url)('sharp'); }
  catch { throw new Error('import_texture needs the sharp package (npm i sharp)'); }
}
export async function importTexture(dir, { name, from, crop = null, size = 256, tile = true, gray = false }) {
  if (!/^[\w.-]+$/.test(name)) throw new Error(`import_texture: name '${name}' may use letters, digits, _ . - only`);
  if (!fs.existsSync(from)) throw new Error(`import_texture: no file '${from}'`);
  const sharp = sharpLib();
  const meta = await sharp(from).metadata();
  const [x, y, w, h] = (crop || [0, 0, meta.width, meta.height]).map(Math.round);
  if (x < 0 || y < 0 || w < 4 || h < 4 || x + w > meta.width || y + h > meta.height) throw new Error(`import_texture: crop [${crop}] is outside the ${meta.width}x${meta.height} image`);
  // Seamless by overlap: read a band past the right and bottom edges too, then cross-fade the tile's left/top band
  // into it. The pixel after the tile's last column is then the source pixel that really followed it, so the wrap
  // continues the picture instead of ghosting a shifted copy (the half-offset blend showed square patches).
  const bx = tile ? Math.min(Math.round(w * 0.25), meta.width - (x + w)) : 0, by = tile ? Math.min(Math.round(h * 0.25), meta.height - (y + h)) : 0;
  const ox = Math.round((size * bx) / w), oy = Math.round((size * by) / h), W2 = size + ox, H2 = size + oy;
  const { data } = await sharp(from).extract({ left: x, top: y, width: w + bx, height: h + by }).resize(W2, H2, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const ext = new Float32Array(W2 * H2 * 3);
  for (let i = 0; i < ext.length; i++) ext[i] = data[i] / 255;
  if (gray) for (let i = 0; i < W2 * H2; i++) { const l = 0.2126 * ext[i * 3] + 0.7152 * ext[i * 3 + 1] + 0.0722 * ext[i * 3 + 2]; ext[i * 3] = ext[i * 3 + 1] = ext[i * 3 + 2] = l; }
  const at = (X, Y, k) => ext[(Y * W2 + X) * 3 + k], sm = (t) => t * t * (3 - 2 * t);
  // rows first (over the extended height), then columns
  const rowsDone = new Float32Array(size * H2 * 3);
  for (let Y = 0; Y < H2; Y++) for (let X = 0; X < size; X++) for (let k = 0; k < 3; k++) {
    const t = ox && X < ox ? sm(X / ox) : 1;
    rowsDone[(Y * size + X) * 3 + k] = t < 1 ? t * at(X, Y, k) + (1 - t) * at(X + size, Y, k) : at(X, Y, k); // (only read past the edge inside the band: 0 * undefined is NaN)
  }
  let px = new Float32Array(size * size * 3);
  for (let Y = 0; Y < size; Y++) for (let X = 0; X < size; X++) for (let k = 0; k < 3; k++) {
    const t = oy && Y < oy ? sm(Y / oy) : 1, a = rowsDone[(Y * size + X) * 3 + k];
    px[(Y * size + X) * 3 + k] = t < 1 ? t * a + (1 - t) * rowsDone[((Y + size) * size + X) * 3 + k] : a;
  }
  // no room past the crop (it touches the image edge): fall back to the half-offset blend for that axis
  if (tile && (!ox || !oy)) {
    const rolled = new Float32Array(px.length), Hh = size >> 1, out = new Float32Array(px.length);
    for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) for (let k = 0; k < 3; k++) rolled[(yy * size + xx) * 3 + k] = px[(((yy + (oy ? 0 : Hh)) % size) * size + ((xx + (ox ? 0 : Hh)) % size)) * 3 + k];
    for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
      const ex = ox ? 1 : Math.min(xx + 0.5, size - xx - 0.5) / Hh, ey = oy ? 1 : Math.min(yy + 0.5, size - yy - 0.5) / Hh;
      const m = Math.min(1, Math.min(ex, ey)), wgt = m * m * (3 - 2 * m);
      for (let k = 0; k < 3; k++) { const i2 = (yy * size + xx) * 3 + k; out[i2] = px[i2] * wgt + rolled[i2] * (1 - wgt); }
    }
    px = out;
  }
  const bytes = Buffer.from(Uint8Array.from(px, (v) => Math.max(0, Math.min(255, Math.round(v * 255)))));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await sharp(bytes, { raw: { width: size, height: size, channels: 3 } }).png().toFile(file);
  // a 2x2 preview shows whether the tile is seamless
  const preview = await sharp({ create: { width: size * 2, height: size * 2, channels: 3, background: '#000' } })
    .composite([[0, 0], [size, 0], [0, size], [size, size]].map(([l, t]) => ({ input: file, left: l, top: t }))).png().toBuffer();
  cache.delete(file);
  const img2 = decodePng(fs.readFileSync(file));
  return { file, size, mean: Math.round(img2.mean * 1000) / 1000, preview, source: { width: meta.width, height: meta.height, crop }, seam: tile ? (ox && oy ? 'overlap' : 'half-offset blend (crop touches the image edge)') : 'none' };
}
