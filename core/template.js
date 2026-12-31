// Paint templates: the model's outside, unfolded flat (the same UV atlas the bake uses, in its upright mode), each
// texel coloured by WHAT it is (eye, mouth, ear, hand, foot, head...), outlined and named, so an image model can paint a
// texture onto it; and the way back: a painted image becomes the model's base colour (settings.paintTexture).
//
// Labels, per texel, from the shapes themselves (the bake's own per-texel lookup):
//   1. a paint patch covering it (w > 0.5) whose id names a feature (pupil.L -> eye)
//   2. a cut (subtract shape) whose surface it lies on and whose id names a feature (mouth -> mouth)
//   3. the shape that owns it: a feature by its id or group (ear.L, group 'eyes'), else a body region by its id or its
//      bone's name (flesh:upperArm.L -> arm, skull -> head, Tail3 -> tail), else the bone's own name
// Solids (no SDF) take their name, else their bone. Left/right comes from a .L/.R (or _L, Left) on the shape or bone.
import fs from 'node:fs';
import { noWebs } from './membrane.js';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { unwrapAtlas } from './uv.js';
import { memberships } from './sdf.js';
import { bakeAO, bakeTextures } from './bake.js';
import { decodePng } from './textures.js';

const FEATURES = {
  eye: ['eye', 'eyes', 'eyeball', 'eyeballs', 'pupil', 'pupils', 'iris', 'sclera', 'socket', 'sockets'],
  eyelid: ['lid', 'lids', 'eyelid', 'eyelids'],
  brow: ['brow', 'brows', 'eyebrow', 'eyebrows'],
  mouth: ['mouth', 'lip', 'lips', 'teeth', 'tooth', 'tongue', 'fang', 'fangs', 'tusk', 'tusks', 'maw', 'gums', 'grin'],
  nose: ['nose', 'nostril', 'nostrils', 'snout', 'muzzle', 'beak', 'bill'],
  ear: ['ear', 'ears', 'earlobe'],
  hair: ['hair', 'mane', 'beard', 'mustache', 'moustache', 'fringe', 'bangs', 'tuft', 'ponytail', 'braid', 'forelock', 'whiskers', 'whisker', 'whisk'],
  horn: ['horn', 'horns', 'antler', 'antlers'],
  claw: ['claw', 'claws', 'nail', 'nails', 'talon', 'talons', 'hoof', 'hooves'],
};
const REGIONS = {
  head: ['head', 'skull', 'face', 'cranium', 'cheek', 'cheeks', 'chin', 'forehead', 'jaw', 'helmet'],
  neck: ['neck', 'throat'],
  hand: ['hand', 'hands', 'finger', 'fingers', 'thumb', 'palm', 'wrist', 'fist', 'knuckle', 'knuckles', 'pinky', 'mitten', 'glove'],
  arm: ['arm', 'arms', 'upperarm', 'forearm', 'lowerarm', 'shoulder', 'shoulders', 'clavicle', 'elbow', 'bicep', 'sleeve'],
  foot: ['foot', 'feet', 'toe', 'toes', 'ankle', 'heel', 'paw', 'paws', 'boot', 'shoe'],
  leg: ['leg', 'legs', 'thigh', 'thighs', 'shin', 'knee', 'calf', 'upperleg', 'lowerleg'],
  tail: ['tail'],
  wing: ['wing', 'wings', 'feather', 'feathers'],
  torso: ['spine', 'chest', 'torso', 'belly', 'hips', 'hip', 'pelvis', 'body', 'abdomen', 'back', 'waist', 'root', 'ribs', 'breast', 'trunk', 'stomach'],
};
// fixed colours, so every template reads the same (features loud, regions softer)
const COLORS = {
  eye: '#1565ff', eyelid: '#8fb4ff', brow: '#4a2c17', mouth: '#e0102f', nose: '#ff8a00', ear: '#ffd400', hair: '#7a3e12', horn: '#bdbdbd', claw: '#333333',
  head: '#ffd7a8', neck: '#e3b07e', torso: '#86c98a', arm: '#b9a7e0', hand: '#ff9ec7', leg: '#5b8fd1', foot: '#c2185b', tail: '#b5651d', wing: '#5ec4b0',
};
const EXTRA = ['#2bb5c9', '#9ccc3c', '#d16ae3', '#e6a23c', '#3c8d5f', '#a45f9e', '#6f6fd6', '#d9534f', '#5f9ea0', '#c7b341', '#8d6e63', '#4db6ac', '#f06292', '#7986cb', '#aed581'];
const VIEWS = ['left side', 'right side', 'top', 'underside', 'front', 'back']; // cube faces +x -x +y -y +z -z (the model faces +z; its left is +x)

const words = (s) => String(s || '').replace(/^(flesh|paint|carve|solid):/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
// a compound word counts as its root: earflap, earrim, eyeball-ish, tailtip, footpad (kitten ears are 10 solids so named)
const COMPOUND = /^(ear|eye|nose|mouth|tail|head|hand|foot|paw|leg|arm|wing|horn|claw|toe|finger)(flap|in|inner|outer|rim[a-z]?|tuft|tip|base|ball|white|ring|bridge|corner|pad|stub|back|front)$/;
const match = (table, s) => {
  const w = words(s), lidOk = !!sideOf(s); // a bare 'lid' is a box's lid; 'lid.L' is an eyelid
  for (const [k, list] of Object.entries(table)) if (w.some((x) => (list.includes(x) && (lidOk || (x !== 'lid' && x !== 'lids'))) || (COMPOUND.test(x) && list.includes(x.match(COMPOUND)[1])))) return k;
  return null;
};
const firstWord = (s) => words(s)[0] || '';
// a part's face feature by its name (eye, eyelid, brow, mouth, nose, ear, hair, horn, claw) or null
export const featureOf = (name) => match(FEATURES, name);
const sideOf = (s) => { const t = String(s || ''); if (/([._-]L|Left)(\b|_|\d|$)/.test(t) || /(^|[^a-z])left/i.test(t)) return 'L'; if (/([._-]R|Right)(\b|_|\d|$)/.test(t) || /(^|[^a-z])right/i.test(t)) return 'R'; return ''; };
const baseName = (s) => words(s).filter((w) => w.length > 1 && !['flesh', 'part', 'shape'].includes(w)).join(' ') || 'body';
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function labelOfShape(s, boneName) {
  return match(FEATURES, s.id) || match(FEATURES, s.group) || match(REGIONS, s.id) || match(REGIONS, boneName) || baseName(boneName || s.id);
}

// A fingerprint of the atlas layout: a painted image only fits the atlas it was painted on
export function atlasKey(at) {
  return createHash('sha1').update(JSON.stringify([at.stats.size, at.charts.map((c) => [c.part, c.face, ...c.rect])])).digest('hex').slice(0, 12);
}

// What a point of the surface IS (the rules above), shared by the template and the papercraft (core/papercraft.js).
// prep(part index, lo, hi) narrows the shapes to a box around the points about to be asked; at(ctx, point) ->
// [label id, side 0|1|2]; names[label id] is the label.
const SIDE = { '': 0, L: 1, R: 2 };
const gap = (lo, hi, bb) => Math.hypot(Math.max(bb[0][0] - hi[0], 0, lo[0] - bb[1][0]), Math.max(bb[0][1] - hi[1], 0, lo[1] - bb[1][1]), Math.max(bb[0][2] - hi[2], 0, lo[2] - bb[1][2]));
export function labeller(built) {
  const bones = built.bones || [], names = [], idx = new Map();
  const labelId = (n) => { if (!idx.has(n)) { idx.set(n, names.length); names.push(n); } return idx.get(n); };
  const per = built.parts.map((p) => {
    const sdf = p.sdf || null, cache = new Map(); // shape -> [label id, side]
    const shapeLab = (s) => { let r = cache.get(s); if (!r) { const bn = bones[s.boneIdx]?.name || s.bone || ''; r = [labelId(labelOfShape(s, bn)), SIDE[sideOf(s.id) || sideOf(bn)]]; cache.set(s, r); } return r; };
    // a part with no SDF (a solid): one label for all of it
    // (a region only from the name's FIRST word: basket_body is a basket, not a torso; then the bone's region, else its name)
    const solid = sdf ? null : [labelId(match(FEATURES, p.name) || match(REGIONS, firstWord(p.name)) || match(REGIONS, p.bone) || baseName(p.bone || p.name)), SIDE[sideOf(p.name) || sideOf(p.bone)]];
    const featureCuts = sdf ? sdf.shapes.filter((s) => s.mode === 'subtract' && (match(FEATURES, s.id) || match(FEATURES, s.group))) : [];
    return { sdf, shapeLab, solid, featureCuts };
  });
  const prep = (pi, lo, hi) => {
    const q = per[pi];
    if (!q.sdf) return { q };
    const sdf = q.sdf;
    return { q, te: Math.max(0.0005, sdf.edge * 0.5),
      near: sdf.shapes.filter((s) => s.mode !== 'subtract' && s.mode !== 'intersect' && s.mode !== 'shell' && gap(lo, hi, s.aabb) <= s.k * 2 + sdf.edge * 3),
      cuts: q.featureCuts.filter((s) => gap(lo, hi, s.aabb) <= sdf.edge * 3) };
  };
  const at = (ctx, wp) => {
    const { q } = ctx;
    if (q.solid) return q.solid;
    let L = null;
    if (ctx.near.length) {
      const ms = memberships(ctx.near, wp, ctx.te);
      for (const m of ms) if (m.paint && m.w > 0.5 && (match(FEATURES, m.s.id) || match(FEATURES, m.s.group))) L = q.shapeLab(m.s);
      if (!L) for (const c of ctx.cuts) if (Math.abs(c.f(wp)) <= q.sdf.edge * 1.5) { L = q.shapeLab(c); break; }
      if (!L) { let best = null; for (const m of ms) if (!m.paint && (!best || m.d < best.d)) best = m; if (best) L = q.shapeLab(best.s); }
    }
    return L || [labelId('body'), 0];
  };
  return { names, labelId, prep, at };
}
// a feature belongs to a region (paper pieces split at region borders, not round every eye)
export const REGION_OF = { eye: 'head', eyelid: 'head', brow: 'head', mouth: 'head', nose: 'head', hair: 'head', claw: 'foot' };
export const labelColor = (() => { const extra = new Map(); return (n) => COLORS[n] || (extra.has(n) ? extra.get(n) : (extra.set(n, EXTRA[extra.size % EXTRA.length]), extra.get(n))); })();

// built: forge.build() result. Returns images (PNG buffers) and the legend.
// The template's layout.
//   views (default): pictures of the model, not an unfold: front, back, both sides, top, underneath and a close-up of
//     the face (core/views.js). The painting is projected back onto the upright cube atlas, which nobody sees.
//   paper: the papercraft pieces (core/papercraft.js) as the atlas: a few big upright pieces named by body region.
//   cube: the bake's own cube-face charts, upright (more, smaller pieces named by the side they face).
// All are deterministic: the export rebuilds the same atlas from (size, layout, tris).
export const LAYOUTS = ['views', 'paper', 'cube'];
export async function layoutAtlas(built, { size = 1024, layout = 'views', tris = 600 } = {}) {
  if (!LAYOUTS.includes(layout)) throw new Error(`layout: ${LAYOUTS.join(' | ')}, not '${layout}'`);
  if (layout === 'paper') { const { paperAtlas } = await import('./papercraft.js'); return paperAtlas(built, { size, tris }); }
  return unwrapAtlas(noWebs(built.parts), { size, upright: true });
}

export function makeTemplate(built, { size = 1024, at: atIn = null } = {}) {
  built = { ...built, parts: noWebs(built.parts) }; const parts0 = built.parts;
  const at = atIn || unwrapAtlas(parts0, { size, upright: true });
  const S = size, N = S * S, parts = at.parts;
  const lab = new Int16Array(N).fill(-1), side = new Uint8Array(N), chart = new Int32Array(N).fill(-1);
  const LB = labeller(built), names = LB.names;
  // (paper atlas uvDepth: the shallowest surface keeps a shared texel, as in the bake)
  let zlo = Infinity, zhi = -Infinity; for (const p of parts) for (const x of p.positions) { zlo = Math.min(zlo, x); zhi = Math.max(zhi, x); }
  const zbuf = parts.some((p) => p.uvDepth) ? new Float32Array(N).fill(Infinity) : null, depthTol = (zhi - zlo) * 0.0002;
  parts.forEach((p, pi) => {
    const { uv, indices: I, positions: P, uvDepth: Z } = p;
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12 || p.chartOf[t / 3] < 0) continue; // (-1: a hidden face, parked in the corner)
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const i of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
      const ctx = LB.prep(pi, lo, hi);
      const ch = p.chartOf[t / 3];
      const x0 = Math.max(0, Math.floor(Math.min(...x))), x1 = Math.min(S - 1, Math.ceil(Math.max(...x)));
      const y0 = Math.max(0, Math.floor(Math.min(...y))), y1 = Math.min(S - 1, Math.ceil(Math.max(...y)));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const w1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d, w2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d, w0 = 1 - w1 - w2;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const o = py * S + px;
        if (zbuf) { const z = Z ? w0 * Z[v[0]] + w1 * Z[v[1]] + w2 * Z[v[2]] : 0; if (z > zbuf[o] + depthTol) continue; if (z < zbuf[o]) zbuf[o] = z; }
        chart[o] = ch;
        const wp = [0, 1, 2].map((k) => w0 * P[v[0] * 3 + k] + w1 * P[v[1] * 3 + k] + w2 * P[v[2] * 3 + k]);
        const L = LB.at(ctx, wp);
        lab[o] = L[0]; side[o] = L[1];
      }
    }
  });
  // colours: fixed for the known labels, the rest from a list
  let ex = 0;
  const col = names.map((n) => hex(COLORS[n] || EXTRA[ex++ % EXTRA.length]));
  const used = names.map(() => 0); for (let o = 0; o < N; o++) if (lab[o] >= 0) used[lab[o]]++;
  // charts: named by their main label, side and view
  const charts = at.charts.map((c, i) => ({ id: i, face: c.face, view: c.name ? null : VIEWS[c.face], piece: c.name || null, rect: c.rect, count: new Map() }));
  for (let o = 0; o < N; o++) if (chart[o] >= 0) { const m = charts[chart[o]].count, k = lab[o] * 4 + side[o]; m.set(k, (m.get(k) || 0) + 1); }
  for (const c of charts) {
    let bk = -1, bn = 0; for (const [k, n] of c.count) if (n > bn) { bn = n; bk = k; }
    c.label = bk >= 0 ? names[bk >> 2] : 'body'; c.side = ['', 'L', 'R', ''][bk & 3] || '';
    c.name = c.piece || `${c.label}${c.side ? ` ${c.side}` : ''}, ${c.view}`; // a paper piece keeps its region name
    c.labels = [...new Set([...c.count.keys()].map((k) => names[k >> 2]))];
    delete c.count;
  }
  // lines: black round each chart, a darker line where two labels meet
  const edgeOf = new Uint8Array(N); // 1 = label border, 2 = chart border
  for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
    const o = yy * S + xx; if (lab[o] < 0) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = xx + dx, ny = yy + dy, q = ny * S + nx;
      if (nx < 0 || ny < 0 || nx >= S || ny >= S || lab[q] < 0 || chart[q] !== chart[o]) { edgeOf[o] = 2; break; }
      if (lab[q] !== lab[o] || side[q] !== side[o]) edgeOf[o] = Math.max(edgeOf[o], 1);
    }
  }
  const BG = [128, 128, 128];
  const flat = new Uint8Array(N * 3), lined = new Uint8Array(N * 3);
  for (let o = 0; o < N; o++) {
    const c = lab[o] >= 0 ? col[lab[o]] : BG;
    for (let k = 0; k < 3; k++) { flat[o * 3 + k] = c[k]; lined[o * 3 + k] = edgeOf[o] === 2 ? 0 : edgeOf[o] === 1 ? Math.round(c[k] * 0.4) : c[k]; }
  }
  // the model's current look on the same layout (base colour x ambient occlusion), lined the same way
  const ao = bakeAO(parts, { strength: 1 });
  const tx = bakeTextures(parts, { size: S, ao, dilate: 0, sdfOf: parts0.map((p) => p.sdf || null) });
  const bimg = decodePng(tx.base), oimg = decodePng(tx.orm);
  const look = new Uint8Array(N * 3);
  for (let o = 0; o < N; o++) {
    if (lab[o] < 0) { look.set(BG, o * 3); continue; }
    const a = 0.35 + 0.65 * oimg.rgb[o * 3];
    for (let k = 0; k < 3; k++) look[o * 3 + k] = edgeOf[o] === 2 ? 0 : edgeOf[o] === 1 ? Math.round(col[lab[o]][k] * 0.9) : Math.round(Math.min(1, bimg.rgb[o * 3 + k] * a) * 255);
  }
  const legend = names.map((n, i) => ({ label: n, color: `#${col[i].map((x) => x.toString(16).padStart(2, '0')).join('')}`, share: Math.round((used[i] / Math.max(1, used.reduce((a, b) => a + b, 0))) * 1000) / 1000 })).filter((l) => l.share > 0).sort((a, b) => b.share - a.share);
  return { size: S, atlas: atlasKey(at), stats: at.stats, charts, legend, flat, lined, look };
}

// chart names as SVG text over an image
function textLayer(S, charts) {
  const t = [];
  for (const c of charts) {
    const [x, y, w, h] = c.rect;
    if (w < 40 || h < 16) continue;
    const fs0 = Math.max(9, Math.min(22, Math.round(Math.min(h * 0.18, (w / c.name.length) * 1.7))));
    t.push(`<text x="${x + 3}" y="${y + fs0 + 1}" font-size="${fs0}">${esc(c.name)}</text>`);
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><style>text{font-family:Arial,Helvetica,sans-serif;font-weight:bold;fill:#000;stroke:#fff;stroke-width:3px;paint-order:stroke}</style>${t.join('')}</svg>`);
}
// Coloring book page (Dec 6): the template as black outlines on white, each region's part name written inside it,
// nothing filled in. Outer outlines (round each picture / piece) are thicker than the lines between parts. Built from
// the template's flat label map and lined copy, so it works for every layout. -> { rgb, svg, w, h, labels, opts }
// opts: names (default true: part names inside the regions), lineWidth (px of the outer outlines on the square page;
// lines between parts are ~40%; default 3 at 1024, scaled with the page), opacity (0..1 of the lines and names,
// default 1: black), paper (letter | a4 | none: also a print page of that size at 300 dpi, default letter), gap (inches
// between the pictures on the print page, default 0.25), rotate (default true: long thin views may lie on their side).
// The lines are drawn from distance fields (sampled smoothly), so the page can be drawn bigger than the template
// (`at.scale`) and cropped (`at.crop` [x, y, w, h] in template px) without stair steps: that is the print page.
export const PAPERS = { letter: { name: 'US Letter 8.5 x 11 in', in: [8.5, 11] }, a4: { name: 'A4 210 x 297 mm', in: [210 / 25.4, 297 / 25.4] } };
export const COLORING_DEFAULTS = { names: true, lineWidth: null, opacity: 1, paper: 'letter', gap: 0.25, rotate: true };
export function coloringOpts(o = {}) {
  const c = { ...COLORING_DEFAULTS, ...Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v != null)) };
  if (c.lineWidth != null && !(c.lineWidth >= 1 && c.lineWidth <= 40)) throw new Error(`coloring lineWidth: 1..40 px (got ${c.lineWidth})`);
  if (!(c.opacity > 0 && c.opacity <= 1)) throw new Error(`coloring opacity: above 0, at most 1 (got ${c.opacity})`);
  if (c.paper !== 'none' && !PAPERS[c.paper]) throw new Error(`coloring paper: ${Object.keys(PAPERS).join(' | ')} | none (got ${c.paper})`);
  if (!(Number(c.gap) >= 0 && Number(c.gap) <= 3)) throw new Error(`coloring gap: 0..3 inches between the pictures on the print page (got ${c.gap})`);
  return { names: c.names !== false, lineWidth: c.lineWidth == null ? null : Number(c.lineWidth), opacity: Number(c.opacity), paper: c.paper, gap: Number(c.gap), rotate: c.rotate !== false };
}
// chamfer distance (px) to the nearest pixel where zero(o) is true
function chamfer(S, zero) {
  const N = S * S, d = new Float32Array(N);
  for (let o = 0; o < N; o++) d[o] = zero(o) ? 0 : 1e9;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = y * S + x; if (!d[o]) continue; let v = d[o]; if (x > 0) v = Math.min(v, d[o - 1] + 1); if (y > 0) { v = Math.min(v, d[o - S] + 1); if (x > 0) v = Math.min(v, d[o - S - 1] + 1.414); if (x < S - 1) v = Math.min(v, d[o - S + 1] + 1.414); } d[o] = v; }
  for (let y = S - 1; y >= 0; y--) for (let x = S - 1; x >= 0; x--) { const o = y * S + x; if (!d[o]) continue; let v = d[o]; if (x < S - 1) v = Math.min(v, d[o + 1] + 1); if (y < S - 1) { v = Math.min(v, d[o + S] + 1); if (x < S - 1) v = Math.min(v, d[o + S + 1] + 1.414); if (x > 0) v = Math.min(v, d[o + S - 1] + 1.414); } d[o] = v; }
  for (let o = 0; o < N; o++) if (d[o] > 1e4) d[o] = 1e4;
  return d;
}
export function coloringPage(T, opts = {}, at = {}) {
  const O = coloringOpts(opts);
  const S = T.size, N = S * S, F = T.flat, Ld = T.lined, U = T.unit || S; // (U: the template size auto widths and fonts follow; a tile cut out of it keeps it)
  const k = at.scale || 1, [cx, cy, cw, ch] = at.crop || [0, 0, S, S], W = Math.round(cw * k), H = Math.round(ch * k);
  const keyAt = (o) => (F[o * 3] === 128 && F[o * 3 + 1] === 128 && F[o * 3 + 2] === 128 ? -1 : (F[o * 3] << 16) | (F[o * 3 + 1] << 8) | F[o * 3 + 2]);
  const key = new Int32Array(N); for (let o = 0; o < N; o++) key[o] = keyAt(o);
  // 2 = outer outline (a picture's or piece's edge), 1 = a line between two parts
  const edge = new Uint8Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = y * S + x, kk = key[o];
    const drawn = Ld[o * 3] !== F[o * 3] || Ld[o * 3 + 1] !== F[o * 3 + 1] || Ld[o * 3 + 2] !== F[o * 3 + 2];
    if (kk < 0) { if (drawn) edge[o] = 2; continue; } // (views: the outline is drawn on the empty grey round a picture)
    if (drawn) edge[o] = Ld[o * 3] === 0 && Ld[o * 3 + 1] === 0 && Ld[o * 3 + 2] === 0 ? 2 : 1;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const nx = x + dx, ny = y + dy; if (nx >= S || ny >= S) continue;
      const q = ny * S + nx;
      if (key[q] !== kk) edge[o] = Math.max(edge[o], key[q] < 0 ? 2 : 1);
    }
  }
  // line widths (template px): a pixel is ink within half a width of an edge pixel (outer lineWidth, between parts ~40%)
  const wOut = O.lineWidth ?? 2 * Math.max(1, Math.round(U / 512)) + 1, wIn = Math.max(1, Math.round(wOut * 0.4));
  const dOut = chamfer(S, (o) => edge[o] === 2), dIn = chamfer(S, (o) => edge[o] === 1);
  // drawn bigger than the template: the fields smoothed once (3 x 3), so the lines don't follow the template's pixel steps
  const smooth = (d) => { const e = new Float32Array(N); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let t = 0, n = 0; for (let j = Math.max(0, y - 1); j <= Math.min(S - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(S - 1, x + 1); i++) { t += d[j * S + i]; n++; } e[y * S + x] = t / n; } return e; };
  const sOut = k > 1.5 ? smooth(dOut) : dOut, sIn = k > 1.5 ? smooth(dIn) : dIn;
  const ink = new Uint8Array(N); for (let o = 0; o < N; o++) ink[o] = dOut[o] < wOut / 2 || dIn[o] < wIn / 2 ? 1 : 0;
  // the page: both distance fields sampled bilinearly at each page pixel, an anti-aliased edge one page px wide
  const grey = Math.round(255 * (1 - O.opacity));
  const rgb = new Uint8Array(W * H * 3).fill(255);
  const lerp = (d, x, y) => {
    const x0 = Math.max(0, Math.min(S - 1, Math.floor(x))), y0 = Math.max(0, Math.min(S - 1, Math.floor(y))), x1 = Math.min(S - 1, x0 + 1), y1 = Math.min(S - 1, y0 + 1);
    const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
    return (d[y0 * S + x0] * (1 - fx) + d[y0 * S + x1] * fx) * (1 - fy) + (d[y1 * S + x0] * (1 - fx) + d[y1 * S + x1] * fx) * fy;
  };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const sx = cx + (px + 0.5) / k - 0.5, sy = cy + (py + 0.5) / k - 0.5;
    const cov = Math.max(Math.min(1, Math.max(0, (wOut / 2 - lerp(sOut, sx, sy)) * k + 0.5)), Math.min(1, Math.max(0, (wIn / 2 - lerp(sIn, sx, sy)) * k + 0.5)));
    if (cov > 0) { const v = Math.round(255 - cov * (255 - grey)), o = (py * W + px) * 3; rgb[o] = rgb[o + 1] = rgb[o + 2] = v; }
  }
  // regions: 4-connected pixels of one label between the lines; the name goes at the point furthest from any line
  const nameOf = new Map(T.legend.map((l) => [parseInt(l.color.slice(1), 16), l.label]));
  const inside = (o) => !ink[o] && key[o] >= 0;
  const dist = chamfer(S, (o) => !inside(o)); // (distance to the nearest non-inside pixel; the sheet's border counts as one)
  for (let i = 0; i < S; i++) for (const o of [i, (S - 1) * S + i, i * S, i * S + S - 1]) dist[o] = Math.min(dist[o], 1);
  const comp = new Int32Array(N).fill(-1), stack = [], texts = [];
  const minArea = Math.max(60, U * U * 0.0004), fsMax = Math.max(10, Math.round(U / 48));
  for (let s0 = 0; s0 < N; s0++) {
    if (comp[s0] >= 0 || !inside(s0)) continue;
    const kk = key[s0], id = texts.length; let area = 0, best = s0, x0 = S, x1 = 0;
    comp[s0] = id; stack.push(s0);
    while (stack.length) {
      const o = stack.pop(), x = o % S; area++; if (dist[o] > dist[best]) best = o; x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      for (const q of [x > 0 ? o - 1 : -1, x < S - 1 ? o + 1 : -1, o - S, o + S]) if (q >= 0 && q < N && comp[q] < 0 && inside(q) && key[q] === kk) { comp[q] = id; stack.push(q); }
    }
    const name = nameOf.get(kk);
    texts.push(null);
    if (!name || area < minArea) continue;
    const r = dist[best];
    let fs = Math.min(fsMax, Math.round(r * 0.95));
    fs = Math.min(fs, Math.floor(((x1 - x0) * 0.92) / (0.56 * name.length))); // (fit the region's width)
    if (fs < 8) continue;
    texts[id] = { x: best % S, y: Math.floor(best / S), fs, name };
  }
  const P = (x, y) => [((x - cx) * k).toFixed(1), ((y - cy) * k).toFixed(1)], inCrop = (x, y) => x >= cx && y >= cy && x < cx + cw && y < cy + ch;
  const names = O.names ? texts.filter((v) => v && inCrop(v.x, v.y)) : [];
  const t = names.map((v) => { const [x, y] = P(v.x, v.y); return `<text x="${x}" y="${y}" font-size="${(v.fs * k).toFixed(1)}" text-anchor="middle" dominant-baseline="central">${esc(v.name)}</text>`; });
  // views: each picture's name (front, back ...) in small grey letters at its corner (kept with names off: it says which view is which)
  const vs = Math.max(9, Math.round(U / 80));
  if (T.views && at.titles !== false) for (const c of T.charts) { const [x, y, w, h] = c.rect; if (w > 40 && h > 16 && inCrop(x + 3, y + vs)) { const [X, Y] = P(x + 3, y + vs); t.push(`<text class="v" x="${X}" y="${Y}" font-size="${(vs * k).toFixed(1)}">${esc(c.name)}</text>`); } }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><style>text{font-family:Arial,Helvetica,sans-serif;fill:#000;fill-opacity:${O.opacity}}text.v{fill:#888}</style>${t.join('')}</svg>`);
  return { rgb, svg, w: W, h: H, labels: names.length, opts: O };
}

// The print page (Dec 6): every picture of the template is its own tile, cropped to what is in it; the tiles are packed
// in rows on the page (half-inch margins, `gap` inches between them, each picture's grey name above it) at the one
// biggest scale that fits them all, on the paper turned whichever way gives the bigger scale. Long thin views (top /
// underneath of a long-tailed animal) are turned on their side if that makes everything bigger (`rotate`), head to the
// left like the left side view. Other layouts (paper / cube) are one tile: everything cropped to what is on it.
// -> { paper, name, orientation, W, H, dpi, k, gap, tiles: [{ name, rect, rot, place }] }  (rect: template px of the
// tile; rot 0 | 90 (clockwise) | 270; place: page px where it went: import_paint takes a coloured-in page apart with it)
const isBg = (F, Ld, o) => F[o] === 128 && F[o + 1] === 128 && F[o + 2] === 128 && Ld[o] === 128 && Ld[o + 1] === 128 && Ld[o + 2] === 128;
function contentBox(T, [rx, ry, rw, rh], pad) {
  const S = T.size; let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) if (!isBg(T.flat, T.lined, (y * S + x) * 3)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(S - 1, x1 + pad); y1 = Math.min(S - 1, y1 + pad);
  return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}
// a tile of T as a template of its own (square, padded with the empty grey), turned 0 / 90 / 270 degrees clockwise
function subTemplate(T, [rx, ry, rw, rh], rot) {
  const S = T.size, [w, h] = rot ? [rh, rw] : [rw, rh], M = Math.max(w, h);
  const flat = new Uint8Array(M * M * 3).fill(128), lined = new Uint8Array(M * M * 3).fill(128);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const [nx, ny] = rot === 90 ? [rh - 1 - y, x] : rot === 270 ? [y, rw - 1 - x] : [x, y];
    const o = ((ry + y) * S + rx + x) * 3, q = (ny * M + nx) * 3;
    for (let c = 0; c < 3; c++) { flat[q + c] = T.flat[o + c]; lined[q + c] = T.lined[o + c]; }
  }
  return { size: M, unit: T.unit || S, flat, lined, legend: T.legend, charts: [], views: null, w, h };
}
export function printLayout(T, opts = {}) {
  const O = coloringOpts(opts), S = T.size, dpi = 300, P = PAPERS[O.paper], margin = dpi / 2, foot = 60, gap = Math.round(O.gap * dpi);
  const pad = Math.max(4, Math.round(S * 0.01));
  let items;
  if (T.views) items = T.charts.map((c) => ({ name: c.name, rect: contentBox(T, c.rect, pad) })).filter((t) => t.rect);
  else { const r = contentBox(T, [0, 0, S, S], Math.round(S * 0.015)); items = [{ name: null, rect: r || [0, 0, S, S] }]; }
  const tb = T.views ? 46 : 0; // (the title band above each picture, page px)
  // which way a long thin view turns: its head to the left
  const heads = new Set(T.legend.filter((l) => /^head\b/i.test(l.label)).map((l) => parseInt(l.color.slice(1), 16)));
  const headDown = (r) => { let n = 0, sy = 0; for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) { const o = (y * S + x) * 3; if (heads.has((T.flat[o] << 16) | (T.flat[o + 1] << 8) | T.flat[o + 2])) { n++; sy += y; } } return n ? sy / n > r[1] + r[3] / 2 : true; };
  for (const t of items) t.turn = O.rotate && T.views && /^(top|underneath)$/.test(t.name) && t.rect[3] > 1.4 * t.rect[2] ? (headDown(t.rect) ? 90 : 270) : 0;
  // rows of columns, in order: a picture goes under the last one in the row's last column if it fits in the row's
  // height, else beside it as a new column, else on a new row; -> rows or null
  const pack = (list, k, AW, AH) => {
    const rows = []; let row = null;
    for (const t of list) {
      const iw = t.w * k, ih = t.h * k + tb, col = row?.cols.at(-1);
      if (iw > AW) return null;
      if (col && col.h + gap + ih <= row.h && row.w - col.w + Math.max(col.w, iw) <= AW) { row.w += Math.max(0, iw - col.w); col.w = Math.max(col.w, iw); col.h += gap + ih; col.items.push(t); }
      else if (row && row.w + gap + iw <= AW) { row.w += gap + iw; row.h = Math.max(row.h, ih); row.cols.push({ w: iw, h: ih, items: [t] }); }
      else rows.push((row = { w: iw, h: ih, cols: [{ w: iw, h: ih, items: [t] }] }));
    }
    return rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1) <= AH ? rows : null;
  };
  let best = null;
  for (const turn of O.rotate && items.some((t) => t.turn) ? [true, false] : [false]) { // (turned first: on a tie the long views lie the same way)
    const list0 = items.map((t) => { const rot = turn ? t.turn : 0; return { ...t, rot, w: rot ? t.rect[3] : t.rect[2], h: rot ? t.rect[2] : t.rect[3] }; });
    // (every order of the pictures for up to 7 of them, a few sorted orders past that: rows are filled in order)
    const perms = (l) => (l.length <= 1 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((p) => [x, ...p])));
    const orders = list0.length <= 7 ? perms(list0) : [list0, [...list0].sort((a, b) => b.h - a.h), [...list0].sort((a, b) => b.w - a.w), [...list0].sort((a, b) => b.w * b.h - a.w * a.h)];
    for (const [orientation, wi, hi] of [['portrait', P.in[0], P.in[1]], ['landscape', P.in[1], P.in[0]]]) {
      const W = Math.round(wi * dpi), H = Math.round(hi * dpi), AW = W - 2 * margin, AH = H - 2 * margin - foot;
      for (const list of orders) {
        if (best && !pack(list, best.k * 1.01, AW, AH)) continue; // (can't beat the best so far)
        let lo = best ? best.k : 0, hi2 = 40;
        if (!pack(list, Math.max(lo, 0.01), AW, AH)) continue;
        for (let i = 0; i < 40; i++) { const m = (lo + hi2) / 2; if (pack(list, m, AW, AH)) lo = m; else hi2 = m; }
        if (!best || lo > best.k * 1.01) best = { k: lo, list, orientation, W, H, AW, AH };
      }
    }
  }
  if (!best) throw new Error(`the pictures do not fit on ${P.name} with a ${O.gap} in gap: make the gap smaller`);
  const { k, W, H, AW, AH } = best, rows = pack(best.list, k, AW, AH);
  const tiles = [], total = rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1);
  let y = margin + (AH - total) / 2;
  for (const r of rows) {
    let x = margin + (AW - r.w) / 2;
    for (const c of r.cols) {
      let cy = y + (r.h - c.h) / 2;
      for (const t of c.items) {
        const pw = Math.round(t.w * k), ph = Math.round(t.h * k);
        tiles.push({ name: t.name, rect: t.rect, rot: t.rot, place: [Math.round(x + (c.w - pw) / 2), Math.round(cy + tb), pw, ph] });
        cy += ph + tb + gap;
      }
      x += c.w + gap;
    }
    y += r.h + gap;
  }
  return { paper: O.paper, name: P.name, orientation: best.orientation, W, H, dpi, k: +k.toFixed(4), gap: O.gap, tiles };
}

// A one-page PDF of a grey image filling the page (Flate-compressed, no other dependency): prints at the right size.
function grayPdf(gray, W, H, wPt, hPt) {
  const data = zlib.deflateSync(gray, { level: 9 }), parts = [], offs = [];
  let len = 0; const add = (b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(b); len += b.length; };
  const content = `q ${wPt} 0 0 ${hPt} 0 0 cm /Im0 Do Q`;
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const obj = (n, body, stream) => { offs[n] = len; add(`${n} 0 obj\n${body}\n`); if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); } add('endobj\n'); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`, data);
  obj(5, `<< /Length ${content.length} >>`, Buffer.from(content, 'latin1'));
  const xref = len;
  add(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

// Writes the coloring page(s) of template T: <base>_coloring.png (square, on the template's layout) and, unless
// paper is none, <base>_coloring_<paper>.png (300 dpi) + .pdf. -> { opts, labels, files, print }
async function saveColoring(base, T, opts, docName) {
  const rgbPng = (px, w, h) => sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: w, height: h, channels: 3 } });
  const sq = coloringPage(T, opts), files = { coloring: `${base}_coloring.png` };
  await rgbPng(sq.rgb, sq.w, sq.h).composite([{ input: sq.svg }]).png().toFile(files.coloring);
  for (const p of Object.keys(PAPERS)) for (const ext of ['png', 'pdf']) if (p !== sq.opts.paper) fs.rmSync(`${base}_coloring_${p}.${ext}`, { force: true }); // (another paper's page is stale now)
  if (sq.opts.paper === 'none') return { opts: sq.opts, labels: sq.labels, files, print: null };
  const L = printLayout(T, sq.opts);
  const foot = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${L.W}" height="80"><text x="${L.W / 2}" y="40" font-size="30" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" fill="#999">${esc(docName)} · coloring page</text></svg>`);
  const layers = [];
  for (const t of L.tiles) {
    const sub = subTemplate(T, t.rect, t.rot), pg = coloringPage(sub, sq.opts, { scale: L.k, crop: [0, 0, sub.w, sub.h], titles: false });
    layers.push({ input: await rgbPng(pg.rgb, pg.w, pg.h).composite([{ input: pg.svg }]).png().toBuffer(), left: t.place[0], top: t.place[1] });
    if (t.name) layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.min(L.W - t.place[0], Math.max(200, t.place[2]))}" height="44"><text x="2" y="32" font-size="30" font-family="Arial,Helvetica,sans-serif" fill="#999">${esc(t.name)}</text></svg>`), left: t.place[0], top: t.place[1] - 46 });
  }
  const page = sharp({ create: { width: L.W, height: L.H, channels: 3, background: '#ffffff' } }).composite([...layers, { input: foot, left: 0, top: L.H - 150 - 10 }]);
  const flat = await page.png().toBuffer();
  files.print = `${base}_coloring_${sq.opts.paper}.png`; files.printPdf = `${base}_coloring_${sq.opts.paper}.pdf`;
  await sharp(flat).withMetadata({ density: L.dpi }).png().toFile(files.print);
  const gray = await sharp(flat).greyscale().raw().toBuffer();
  fs.writeFileSync(files.printPdf, grayPdf(gray, L.W, L.H, Math.round((L.W / L.dpi) * 72), Math.round((L.H / L.dpi) * 72)));
  return { opts: sq.opts, labels: sq.labels, files, print: L };
}
function legendImage(legend) {
  const W = 360, H = 24 + legend.length * 26;
  const rows = legend.map((l, i) => `<rect x="12" y="${14 + i * 26}" width="34" height="20" fill="${l.color}" stroke="#000"/><text x="56" y="${30 + i * 26}">${esc(l.label)}  (${Math.round(l.share * 100)}%)</text>`);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><style>text{font-family:Arial,Helvetica,sans-serif;font-size:16px;fill:#000}</style>${rows.join('')}</svg>`);
}

// Writes <out>/<doc>.template.png (labels + lines + names), .template_labels.png (flat labels only: a segmentation
// map), .template_look.png (the current colours, lined and named), .template_legend.png, .template_coloring.png
// (coloring book: black outlines on white, part names inside each region; paint it like the template; options in
// `coloring`: names / lineWidth / opacity, see coloringOpts), .template_lines.png (the lined labels without names: what
// writeColoring redraws the page from) and .template.json.
export async function writeTemplate(forge, { size = 1024, outDir, layout = 'views', tris = 600, coloring = {}, mirror = null }) {
  const side = mirrorSide(mirror);
  if (!LAYOUTS.includes(layout)) throw new Error(`layout: ${LAYOUTS.join(' | ')}, not '${layout}'`);
  const built = await forge.build();
  const T = layout === 'views' ? (await import('./views.js')).makeViewsTemplate(built, { size }) : makeTemplate(built, { size, at: await layoutAtlas(built, { size, layout, tris }) });
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `${forge.name}.template`);
  const raw = (px) => sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: T.size, height: T.size, channels: 3 } });
  const txt = textLayer(T.size, T.charts);
  const files = { template: `${base}.png`, labels: `${base}_labels.png`, look: `${base}_look.png`, legend: `${base}_legend.png`, coloring: `${base}_coloring.png`, lines: `${base}_lines.png`, json: `${base}.json` };
  await raw(T.lined).composite([{ input: txt }]).png().toFile(files.template);
  await raw(T.flat).png().toFile(files.labels);
  await raw(T.look).composite([{ input: txt }]).png().toFile(files.look);
  await sharp(legendImage(T.legend)).png().toFile(files.legend);
  await raw(T.lined).png().toFile(files.lines);
  const CB = await saveColoring(base, T, coloring, forge.name);
  Object.assign(files, CB.files);
  const json = {
    doc: forge.name, hash: forge.hash(), size: T.size, layout, ...(layout === 'paper' ? { tris } : {}), atlas: T.atlas, ...(T.views ? { views: T.views, viewsKey: T.viewsKey } : {}), made: new Date().toISOString(),
    howTo: layout === 'views' ? 'Pictures of the model from the front, back, left side, right side, top and underneath, plus a close-up of the face, each under its name; each colour is one part (see the legend). Grey is empty. Paint over the pictures at the same size, keeping every picture exactly where it is and the same shape (the same thing seen in two pictures should get the same colours), then: rig-forge paint <doc> <image.png> (MCP import_paint). Each point of the model takes its colour from the picture that faces it most squarely.' : 'Each coloured region is one part of the model, unfolded flat and seen from outside, world up at the top of each piece (paper layout: one piece per body region, like a flattened toy; cube layout: the piece name says which way it faces). Grey is unused. Paint the texture on the same layout at the same size, keep every piece in place, then: rig-forge paint <doc> <image.png> (MCP import_paint).',
    ...(side ? { mirror: side, mirrorHowTo: `Paint only the model's ${side === 'L' ? 'left' : 'right'} side (${side === 'L' ? '+x' : '-x'}, where the .${side} parts are); import_paint copies it onto the other side, so whatever is painted there is replaced. The centre line keeps its own paint.` } : {}),
    legend: T.legend, charts: T.charts.map(({ id, name, label, side, view, rect, labels }) => ({ id, name, label, side, view, rect, labels })),
    coloring: CB.opts, ...(CB.print ? { print: CB.print } : {}),
  };
  fs.writeFileSync(files.json, JSON.stringify(json, null, 1));
  return { files, json, stats: T.stats };
}

// Redraws only the coloring book page of an existing template with other options (names on/off, line width, line
// opacity, print paper): no model build, so it is quick. Missing options keep the ones the page was last drawn with.
export async function writeColoring(docName, outDir, opts = {}) {
  const base = path.join(outDir, `${docName}.template`), jf = `${base}.json`, lf = `${base}_labels.png`, nf = `${base}_lines.png`;
  if (!fs.existsSync(jf) || !fs.existsSync(lf)) throw new Error(`no template for '${docName}': make one first (rig-forge template ${docName} / paint_template)`);
  if (!fs.existsSync(nf)) throw new Error(`the template of '${docName}' is older than coloring options: make it again (rig-forge template ${docName} / paint_template)`);
  const json = JSON.parse(fs.readFileSync(jf, 'utf8'));
  const S = json.size;
  const flat = new Uint8Array(await sharp(lf).removeAlpha().raw().toBuffer()), lined = new Uint8Array(await sharp(nf).removeAlpha().raw().toBuffer());
  if (flat.length !== S * S * 3 || lined.length !== S * S * 3) throw new Error(`template files of '${docName}' are not ${S} x ${S}: make it again`);
  const merged = { ...(json.coloring || {}), ...Object.fromEntries(Object.entries(opts || {}).filter(([, v]) => v !== undefined)) };
  const CB = await saveColoring(base, { size: S, flat, lined, legend: json.legend, charts: json.charts, views: json.views }, merged, docName);
  json.coloring = CB.opts;
  if (CB.print) json.print = CB.print; else delete json.print;
  fs.writeFileSync(jf, JSON.stringify(json, null, 1));
  return { file: CB.files.coloring, files: CB.files, opts: CB.opts, labels: CB.labels, print: CB.print };
}

// A painted image onto the template's layout: resized to the template size, saved as <models>/textures/<name>.png
// (+ <name>.paint.json with the atlas it was painted on, <name>.source.<ext>: the image as it came in, and
// <name>.check.png: the pictures as taken out of it with the template's outlines over them in magenta). Returns the
// settings op that uses it.
// A printed page is found in the scan or photo first (align, default on: core/scanfit.js fitPage), so a photo with
// perspective, table round it or a page printed "fit to page" still lands where it was painted; `fit` reuses an earlier
// fit of the same image. `adjust` {x, y (% of the page / sheet), scaleX, scaleY (or scale), rotate (degrees clockwise)}
// then moves the paint by hand. preview: only the check image (a PNG buffer), nothing written, no model build.
export async function importPaint(forge, from, { name = null, mix = 1, keepLines = false, outDir, texDir, adjust = null, align = true, fit = null, preview = false, mirror = null }) {
  const tj = path.join(outDir, `${forge.name}.template.json`);
  if (!fs.existsSync(tj)) throw new Error(`no template for '${forge.name}': make one first (rig-forge template ${forge.name} / paint_template)`);
  const t = JSON.parse(fs.readFileSync(tj, 'utf8'));
  if (!fs.existsSync(from)) throw new Error(`no image at ${from}`);
  const { normAdjust, isNoAdjust, fitPage, extractSheet, homography } = await import('./scanfit.js');
  adjust = normAdjust(adjust);
  const meta = await sharp(from).metadata();
  const notes = [];
  // a printed coloring page (8.5 x 11 / A4, scanned or photographed flat): the drawing is taken back out of where the
  // page put it (json.print: place on the page, crop of the template) onto a white template-sized sheet. (A scan of a
  // letter page on a flatbed is often 8.5 x 11.7 in, and a photo has some table round it: within 8% of the page's shape.)
  const [mw, mh] = (meta.orientation || 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height], pr = t.print;
  const printed = !!pr && Math.abs(mw / mh - pr.W / pr.H) < 0.08 && Math.abs(mw / mh - 1) > 0.1;
  if (pr && !printed && Math.abs(mw / mh - pr.H / pr.W) < 0.08 && Math.abs(mw / mh - 1) > 0.1) notes.push(`the image is shaped like the printed page turned sideways (${pr.orientation} page): turn it ${pr.orientation} first`);
  if (!printed && Math.abs(meta.width / meta.height - 1) > 0.02) notes.push(`the image is ${meta.width} x ${meta.height}, not square: stretched to ${t.size} x ${t.size} (the layout is square; a crop or padding by the image model shifts every piece)`);
  if (t.layout && !LAYOUTS.includes(t.layout)) throw new Error(`template layout '${t.layout}' is not one of ${LAYOUTS.join(', ')}`);
  name ||= `${forge.name}_paint`;
  const S = t.size;
  let img, fitted = null;
  if (printed) {
    // each picture back from where the page is in the image (turned back if it lay on its side) to its place on the
    // template, through the fitted page corners (a homography) and each picture's own small correction
    let { data: rgb, info } = await sharp(from).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const r = Math.min(1, (1.3 * pr.W) / info.width); // (a 12 MP photo is more than the 300 dpi page needs)
    if (r < 1) ({ data: rgb, info } = await sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } }).resize(Math.round(info.width * r), Math.round(info.height * r), { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }));
    const w = info.width, h = info.height, kx = w / mw, ky = h / mh; // (image px of the original -> of this copy)
    const tiles = pr.tiles || [{ rect: pr.crop, rot: 0, place: pr.place }];
    const lp0 = path.join(outDir, `${forge.name}.template_labels.png`);
    if (fit?.corners) fitted = fit;
    else if (align && fs.existsSync(lp0)) {
      const labels = await sharp(lp0).removeAlpha().raw().toBuffer();
      if (labels.length === S * S * 3) {
        const f = await fitPage(rgb, w, h, labels, S, { ...pr, tiles });
        // (kept when it clearly beats the image taken edge to edge as the page, the drawing stands out from the paper round
        // it (score: mean ink inside the silhouettes minus just outside; a coloured-in page ~0.3-0.5), and what is just
        // outside the silhouettes at the fit looks like paper (outInk; the bluejay photo 0.35, colouring past the lines;
        // a page grey round its pictures 0.58: no drawing on white paper, so no fit to trust). Corners stored in the
        // original image's px.)
        if (f.score > f.score0 + 0.01 && f.score > 0.15 && f.outInk < 0.45) fitted = { corners: f.corners.map(([x, y]) => [+(x / kx).toFixed(2), +(y / ky).toFixed(2)]), ...(f.tiles ? { tiles: f.tiles } : {}), score: f.score, score0: f.score0, moved: f.moved };
        else notes.push(`could not find the drawing on the page any better than the image's edges (fit ${f.score} vs ${f.score0}, ink round it ${f.outInk}): taken as the whole page`);
      }
    }
    // (taken out at about one image px per template px: a template px over many image px would alias)
    const e = Math.min(1, 1.5 / (((pr.k || 1) * w) / pr.W)), we = Math.max(1, Math.round(w * e)), he = Math.max(1, Math.round(h * e));
    const rgbE = e < 1 ? await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(we, he, { fit: 'fill' }).raw().toBuffer() : rgb, ex = we / mw, ey = he / mh;
    const H = fitted ? homography([[0, 0], [pr.W, 0], [pr.W, pr.H], [0, pr.H]], fitted.corners.map(([x, y]) => [x * ex, y * ey])) : [we / pr.W, 0, 0, 0, he / pr.H, 0, 0, 0, 1];
    img = extractSheet(rgbE, we, he, { S, tiles, H, pageW: pr.W, pageH: pr.H, adjust, tileFit: fitted?.tiles || null });
    notes.push(`a printed ${pr.name} coloring page: the drawing taken back out of it${fitted ? `, the page found in the image (its corners up to ${fitted.moved}% of the image width from the image's corners${fitted.tiles?.some((q) => q.dx || q.dy || q.s !== 1) ? ', each picture nudged a little more' : ''})` : ''}${isNoAdjust(adjust) ? '' : ', then moved by hand'}`);
  } else if (isNoAdjust(adjust)) img = new Uint8Array(await sharp(from).rotate().removeAlpha().resize(S, S, { fit: 'fill' }).raw().toBuffer()); // a copy
  else { // a copy moved by hand: in template px
    const sq = await sharp(from).rotate().removeAlpha().resize(S, S, { fit: 'fill' }).raw().toBuffer();
    img = extractSheet(sq, S, S, { S, tiles: [{ rect: [0, 0, S, S], rot: 0, place: [0, 0, S, S] }], H: [1, 0, 0, 0, 1, 0, 0, 0, 1], pageW: S, pageH: S, adjust });
  }
  // the check image: what was taken out, the template's outlines over it
  const check = await checkImage(img, S, outDir, forge.name);
  if (preview) return { check, notes, ...(fitted ? { fit: fitted } : {}), adjust };
  // the atlas now: the doc may have changed since the template
  const built = await forge.build();
  const atNow = await layoutAtlas(built, { size: t.size, layout: t.layout || 'cube', tris: t.tris }), now = atlasKey(atNow);
  // (views: the pictures are projected onto the model as it is now, so what matters is whether they still show it the
  // same way, below; an unfolded layout's pieces must not have moved)
  if (now !== t.atlas && t.layout !== 'views') notes.push(`the model changed since the template was made (atlas ${t.atlas} -> ${now}): pieces have moved, so the paint will land in the wrong places. Make a new template and paint again.`);
  let fits = now === t.atlas, atlasNow = t.atlas;
  fs.mkdirSync(texDir, { recursive: true });
  const file = path.join(texDir, `${name}.png`);
  // keep the image as it came in, so the paint can be moved by hand later without importing it again
  const ext = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', tiff: 'tif', heif: 'heic', avif: 'avif' }[meta.format] || 'img';
  const source = path.join(texDir, `${name}.source.${ext}`);
  if (path.resolve(from) !== path.resolve(source)) {
    for (const f of fs.readdirSync(texDir)) if (f.startsWith(`${name}.source.`)) fs.rmSync(path.join(texDir, f));
    fs.copyFileSync(from, source);
  }
  fs.writeFileSync(path.join(texDir, `${name}.check.png`), check);
  // An image model usually copies the template's outlines and piece names: on the model those would be black seams
  // and stray letters. Every pixel where the template differs from the plain label map (lines, names) is refilled
  // from its neighbours of the same label colour. keepLines skips this (lines painted on purpose).
  let cleaned = 0;
  const tp = path.join(outDir, `${forge.name}.template.png`), lp = path.join(outDir, `${forge.name}.template_labels.png`);
  let bled = 0;
  if (fs.existsSync(lp)) {
    const L = await sharp(lp).removeAlpha().raw().toBuffer();
    // (views: its outline and names sit on the empty grey, which is never projected; the thin lines between parts stay if copied)
    if (!keepLines && t.layout !== 'views' && fs.existsSync(tp)) { const T = await sharp(tp).removeAlpha().raw().toBuffer(); if (T.length === S * S * 3 && L.length === S * S * 3) cleaned = fillMasked(img, S, T, L); }
    // the unused grey between pieces: the bake bleeds its colours a few pixels past every piece so texture filtering
    // and mipmaps never pull the gap's colour onto the model (hairline cracks along every seam); a painting needs the same
    if (L.length === S * S * 3 && t.layout !== 'views') bled = bleed(img, S, L, Math.max(4, Math.round(S / 128)));
  }
  // a painting made on the coloring book page: its outlines and the part names written inside regions, refilled the same way
  const cp = path.join(outDir, `${forge.name}.template_coloring.png`);
  if (!keepLines && fs.existsSync(cp) && fs.existsSync(lp)) {
    const L = await sharp(lp).removeAlpha().raw().toBuffer(), C = await sharp(cp).removeAlpha().raw().toBuffer();
    if (L.length === S * S * 3 && C.length === S * S * 3) {
      const T2 = Buffer.from(L);   // the labels, black wherever the page has ink inside a region
      for (let o = 0; o < S * S; o++) if (C[o * 3] < 250 && !(L[o * 3] === 128 && L[o * 3 + 1] === 128 && L[o * 3 + 2] === 128)) T2[o * 3] = T2[o * 3 + 1] = T2[o * 3 + 2] = 0;
      cleaned += fillMasked(img, S, T2, L);
    }
  }
  if (cleaned) notes.push(`${cleaned} pixels of template lines and names painted over from their neighbours (keepLines / --keep-lines keeps them)`);
  // views: the painted pictures onto the model's texture (the upright cube atlas, which the export then uses)
  let out = img, projected = null;
  if (t.layout === 'views') {
    const { projectViews } = await import('./views.js');
    const pr = projectViews(built, img, { size: S });
    fits = !t.viewsKey || pr.viewsKey === t.viewsKey; atlasNow = pr.atlas; // (the texture is on the atlas it was projected onto)
    if (!fits) notes.push('the model changed since the template was made: its pictures now sit in other places than on the template, so the paint lands off. Make a new template and paint again.');
    out = pr.img; projected = pr.stats;
    const free = new Uint8Array(S * S); for (let o = 0; o < S * S; o++) free[o] = pr.used[o] ? 0 : 1;
    bleedFree(out, S, free, Math.max(4, Math.round(S / 128)));
    const pc = (x) => `${Math.round(x * 100)}%`;
    notes.push(`${pc(pr.stats.painted)} of the surface painted from the pictures, ${pc(pr.stats.nearest)} no picture sees filled from the nearest paint, ${pc(pr.stats.own)} left in the model's own colour`);
  }
  // RF-195 mirror: one side painted, the other copies it (import_paint mirror, else the template's own mirror)
  const mside = mirror === false ? null : mirrorSide(mirror) || mirrorSide(t.mirror);
  if (mside) { const m = mirrorAtlas(out, atNow.parts, S, mside); notes.push(`mirrored: ${Math.round(m.share * 100)}% of the texture copied from the ${mside === 'L' ? 'left (+x)' : 'right (-x)'} side onto the other${m.missed ? ` (${m.missed} texels found no twin and kept their own paint)` : ''}`); }
  await sharp(Buffer.from(out.buffer), { raw: { width: S, height: S, channels: 3 } }).png().toFile(file);
  const pj = path.join(texDir, `${name}.paint.json`), prev = fs.existsSync(pj) ? JSON.parse(fs.readFileSync(pj, 'utf8')) : null;
  fs.writeFileSync(pj, JSON.stringify({ doc: forge.name, atlas: atlasNow, size: t.size, layout: t.layout === 'views' ? 'cube' : t.layout || 'cube', ...(t.layout === 'views' ? { source: 'views', projected } : {}), ...(t.tris ? { tris: t.tris } : {}),
    from: path.resolve(from) === path.resolve(source) ? prev?.from || source : path.resolve(from), image: path.basename(source), printed, keepLines: !!keepLines, adjust, ...(mside ? { mirror: mside } : mirror === false ? { mirror: false } : {}), ...(fitted ? { fit: fitted } : {}), template: tj }, null, 1));
  return { file, notes, ...(projected ? { projected } : {}), ...(fitted ? { fit: fitted } : {}), adjust, printed, op: { op: 'settings', textures: 'bake', paintTexture: name, ...(mix !== 1 ? { paintMix: mix } : {}) }, atlasMatches: fits };
}

// The paint moved by hand afterwards: the image kept at import (<name>.source.*) taken out again with a new `adjust`
// (merged over the one it has: only the keys given change; adjust null = back to none), the page fit it had and its
// keepLines. preview: just the check image. -> importPaint's result
export async function adjustPaint(forge, { name = null, adjust = null, reset = false, preview = false, outDir, texDir }) {
  name ||= forge.state.settings?.paintTexture || `${forge.name}_paint`;
  const pm = paintMeta(texDir, name);
  if (!pm) throw new Error(`no paint '${name}' for '${forge.name}': import one first (import_paint / Import PNG)`);
  const src = pm.image && path.join(texDir, pm.image);
  if (!src || !fs.existsSync(src)) throw new Error(`paint '${name}' was imported before Dec 10 and its image was not kept: import it again to move it by hand`);
  const merged = reset ? { ...(adjust || {}) } : { ...(pm.adjust || {}), ...(adjust || {}) };
  if (adjust?.scale != null) { delete merged.scale; merged.scaleX = merged.scaleY = adjust.scale; }
  return importPaint(forge, src, { name, mix: forge.state.settings?.paintTexture === name ? forge.state.settings.paintMix ?? 1 : 1, keepLines: pm.keepLines, outDir, texDir, adjust: merged, fit: pm.fit || null, align: false, preview, mirror: pm.mirror ?? null });
}

// mirror option -> 'L' (paint the +x side, where the .L parts are), 'R' (the -x side) or null
export function mirrorSide(m) {
  if (m == null || m === false) return null;
  if (m === true || m === 'L' || m === 'left' || m === '+x') return 'L';
  if (m === 'R' || m === 'right' || m === '-x') return 'R';
  throw new Error(`mirror: true or 'L' (paint the model's left, +x side), or 'R' (the right, -x side); got ${JSON.stringify(m)}`);
}
// Copy the painted side of an atlas texture onto the other: each texel's surface point (from the atlas triangles) on the
// unpainted side takes the colour of the nearest painted-side texel to its mirror image (x -> -x) that faces the mirrored
// way (so the front of a thin ear does not take the back's colour). Texels within a hair of the centre line keep theirs.
export function mirrorAtlas(img, parts, S, side = 'L') {
  const N = S * S, pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), has = new Uint8Array(N);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]); }
  for (const p of parts) {
    const { uv, indices: I, positions: P } = p, Nn = p.normals;
    if (!uv) continue;
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]], x = v.map((i) => uv[i * 2] * S), y = v.map((i) => uv[i * 2 + 1] * S);
      const d = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
      if (Math.abs(d) < 1e-12) continue;
      const xa = Math.max(0, Math.floor(Math.min(...x))), xb = Math.min(S - 1, Math.ceil(Math.max(...x))), ya = Math.max(0, Math.floor(Math.min(...y))), yb = Math.min(S - 1, Math.ceil(Math.max(...y)));
      for (let py = ya; py <= yb; py++) for (let px = xa; px <= xb; px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const b1 = ((cx - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (cy - y[0])) / d, b2 = ((x[1] - x[0]) * (cy - y[0]) - (cx - x[0]) * (y[1] - y[0])) / d, b0 = 1 - b1 - b2;
        if (b0 < -1e-4 || b1 < -1e-4 || b2 < -1e-4) continue;
        const o = py * S + px; has[o] = 1;
        for (let k = 0; k < 3; k++) { pos[o * 3 + k] = b0 * P[v[0] * 3 + k] + b1 * P[v[1] * 3 + k] + b2 * P[v[2] * 3 + k]; if (Nn) nor[o * 3 + k] = b0 * Nn[v[0] * 3 + k] + b1 * Nn[v[1] * 3 + k] + b2 * Nn[v[2] * 3 + k]; }
      }
    }
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, eps = diag * 0.002, sg = side === 'R' ? -1 : 1;
  let used = 0; for (let o = 0; o < N; o++) used += has[o];
  // a grid of the painted side's texels, cells about 3 texels of surface wide
  const cell = Math.max(diag / 400, Math.sqrt(Math.max(1e-12, (diag * diag) / Math.max(1, used))) * 3), key = (a, b, c) => `${a},${b},${c}`, grid = new Map();
  const ci = (v, k) => Math.floor((v - lo[k]) / cell);
  for (let o = 0; o < N; o++) if (has[o] && pos[o * 3] * sg > eps) { const k = key(ci(pos[o * 3], 0), ci(pos[o * 3 + 1], 1), ci(pos[o * 3 + 2], 2)); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(o); }
  const src = Uint8Array.from(img);
  let copied = 0, missed = 0;
  for (let o = 0; o < N; o++) {
    if (!has[o] || pos[o * 3] * sg >= -eps) continue;
    const q = [-pos[o * 3], pos[o * 3 + 1], pos[o * 3 + 2]], qn = [-nor[o * 3], nor[o * 3 + 1], nor[o * 3 + 2]];
    const gx = ci(q[0], 0), gy = ci(q[1], 1), gz = ci(q[2], 2);
    let best = -1, bd = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = grid.get(key(gx + a, gy + b, gz + c)); if (!l) continue;
      for (const s of l) {
        const dd = (pos[s * 3] - q[0]) ** 2 + (pos[s * 3 + 1] - q[1]) ** 2 + (pos[s * 3 + 2] - q[2]) ** 2;
        const face = nor[s * 3] * qn[0] + nor[s * 3 + 1] * qn[1] + nor[s * 3 + 2] * qn[2];
        const score = dd + (face < 0 ? cell * cell * 4 : 0);
        if (score < bd) { bd = score; best = s; }
      }
    }
    if (best < 0) { missed++; continue; }
    img[o * 3] = src[best * 3]; img[o * 3 + 1] = src[best * 3 + 1]; img[o * 3 + 2] = src[best * 3 + 2]; copied++;
  }
  return { copied, missed, share: used ? copied / used : 0 };
}

// the pictures as taken out of the painting, the coloring page's outlines over them in magenta (at most 1024 px)
async function checkImage(img, S, outDir, docName) {
  const out = Buffer.from(img), cp = path.join(outDir, `${docName}.template_coloring.png`);
  if (fs.existsSync(cp)) {
    const C = await sharp(cp).removeAlpha().raw().toBuffer();
    if (C.length === S * S * 3) for (let o = 0; o < S * S; o++) if (C[o * 3] < 170) { out[o * 3] = 255; out[o * 3 + 1] = 0; out[o * 3 + 2] = 200; }
  }
  let s = sharp(out, { raw: { width: S, height: S, channels: 3 } });
  if (S > 1024) s = s.resize(1024, 1024);
  return s.png().toBuffer();
}

// img (RGB bytes, S x S) is filled in place where T (the lined template) differs from L (the plain labels): grown in
// from unmasked neighbours that share the pixel's label colour, one ring per pass. Returns how many pixels were filled.
function fillMasked(img, S, T, L) {
  const N = S * S, mask = new Uint8Array(N);
  let left = 0;
  for (let o = 0; o < N; o++) {
    const i = o * 3;
    if (Math.abs(T[i] - L[i]) + Math.abs(T[i + 1] - L[i + 1]) + Math.abs(T[i + 2] - L[i + 2]) > 24) { mask[o] = 1; left++; }
  }
  // grow the mask: an image model's copy (or any resize) blurs and shifts each line by a pixel or two
  for (let r = 0, R = Math.max(2, Math.round(S / 400)); r < R; r++) {
    const add = [];
    for (let o = 0; o < N; o++) if (!mask[o]) { const x = o % S; if ((x > 0 && mask[o - 1]) || (x < S - 1 && mask[o + 1]) || (o >= S && mask[o - S]) || (o < N - S && mask[o + S])) add.push(o); }
    for (const o of add) mask[o] = 1; left += add.length;
  }
  const total = left, same =(a, b) => L[a * 3] === L[b * 3] && L[a * 3 + 1] === L[b * 3 + 1] && L[a * 3 + 2] === L[b * 3 + 2];
  for (let pass = 0; pass < 64 && left; pass++) {
    const fill = [];
    for (let o = 0; o < N; o++) {
      if (!mask[o]) continue;
      const x = o % S, y = (o - x) / S;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const q = ny * S + nx; if (mask[q] || (pass < 48 && !same(o, q))) continue; // late passes take any neighbour
        r += img[q * 3]; g += img[q * 3 + 1]; b += img[q * 3 + 2]; n++;
      }
      if (n) fill.push(o, Math.round(r / n), Math.round(g / n), Math.round(b / n));
    }
    if (!fill.length && pass >= 48) break;
    for (let k = 0; k < fill.length; k += 4) { const o = fill[k]; img[o * 3] = fill[k + 1]; img[o * 3 + 1] = fill[k + 2]; img[o * 3 + 2] = fill[k + 3]; mask[o] = 0; left--; }
  }
  return total - left;
}

// img grown out over the template's unused grey (L pixels exactly (128,128,128)) by `passes` rings, each pixel the mean
// of its already-coloured neighbours. Returns how many pixels it coloured.
function bleed(img, S, L, passes) {
  const N = S * S, free = new Uint8Array(N);
  for (let o = 0; o < N; o++) if (L[o * 3] === 128 && L[o * 3 + 1] === 128 && L[o * 3 + 2] === 128) free[o] = 1;
  return bleedFree(img, S, free, passes);
}
// (free: 1 per pixel that may be coloured; changed in place)
function bleedFree(img, S, free, passes) {
  const N = S * S;
  let n = 0;
  for (let p = 0; p < passes; p++) {
    const fill = [];
    for (let o = 0; o < N; o++) {
      if (!free[o]) continue;
      const x = o % S, y = (o - x) / S; let r = 0, g = 0, b = 0, c = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= S || ny >= S) continue;
        const q = ny * S + nx; if (free[q]) continue;
        r += img[q * 3]; g += img[q * 3 + 1]; b += img[q * 3 + 2]; c++;
      }
      if (c) fill.push(o, r / c, g / c, b / c);
    }
    if (!fill.length) break;
    for (let k = 0; k < fill.length; k += 4) { const o = fill[k]; img[o * 3] = Math.round(fill[k + 1]); img[o * 3 + 1] = Math.round(fill[k + 2]); img[o * 3 + 2] = Math.round(fill[k + 3]); free[o] = 0; n++; }
  }
  return n;
}

// Export side: the painted image as base colour (bilinear to the bake size), mixed over the baked one by paintMix.
export function paintedBase(texDir, name, baseRgb01, S, mix = 1) {
  const f = path.join(texDir, `${name}.png`);
  if (!fs.existsSync(f)) throw new Error(`settings.paintTexture '${name}': no ${f} (import_paint writes it)`);
  const img = decodePng(fs.readFileSync(f));
  const out = new Uint8Array(S * S * 3);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = ((x + 0.5) / S) * img.w - 0.5, v = ((y + 0.5) / S) * img.h - 0.5;
    const x0 = Math.max(0, Math.min(img.w - 1, Math.floor(u))), y0 = Math.max(0, Math.min(img.h - 1, Math.floor(v)));
    const x1 = Math.min(img.w - 1, x0 + 1), y1 = Math.min(img.h - 1, y0 + 1), fx = Math.max(0, Math.min(1, u - x0)), fy = Math.max(0, Math.min(1, v - y0));
    const o = y * S + x;
    for (let k = 0; k < 3; k++) {
      const a = img.rgb[(y0 * img.w + x0) * 3 + k] * (1 - fx) + img.rgb[(y0 * img.w + x1) * 3 + k] * fx;
      const b = img.rgb[(y1 * img.w + x0) * 3 + k] * (1 - fx) + img.rgb[(y1 * img.w + x1) * 3 + k] * fx;
      const p = a * (1 - fy) + b * fy, q = baseRgb01 ? baseRgb01[o * 3 + k] : p;
      out[o * 3 + k] = Math.max(0, Math.min(255, Math.round((q + (p - q) * mix) * 255)));
    }
  }
  return out;
}
export function paintMeta(texDir, name) { const f = path.join(texDir, `${name}.paint.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
