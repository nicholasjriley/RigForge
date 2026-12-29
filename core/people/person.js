// add_person's builder: resolved options -> finished, skinned, dressed parts (the build puts them next to its own flesh and
// solids). Order: body -> face masks and blend shapes -> skin, brows, beard, eyes, mouth -> clothes -> shoes -> hair, hat, glasses
// -> triangle budget -> arrays.
import { human } from './data.js';
import { makeBody, ancestryMix, features, rng } from './body.js';
import { P, N, T, split, pick, normals, smooth, hem, simplify, border, area } from './mesh.js';
import { HAIR, skull, cap, tube } from './hair.js';
import { TOPS, OVERS, BOTTOMS, DRESSES, WAISTCOAT, topRegion, pantsRegion, skirtRegion, garment, levelHem, isArm, ARM, armAt, sm } from './wear.js';
import { hideUnder, settle } from './layers.js';
import { SPECIES } from './species.js';
import { lathe, HATS_TALL, trims } from './formal.js';
import { finishPerson } from './finish.js';
import { cross, dot, sub, add, scale, norm, len } from '../math.js';

// blend shapes, each a mix of MakeHuman's face units (x-<ancestry>-<unit>)
export const FACES = {
  'blink.L': { 'eye-left-closure': 1 }, 'blink.R': { 'eye-right-closure': 1 }, jawOpen: { 'mouth-open': 1 },
  smile: { 'mouth-corner-puller': 1.25, 'mouth-upward-retraction': 0.2, 'eye-left-slit': 0.25, 'eye-right-slit': 0.25 }, frown: { 'mouth-depression': 1.2, 'eyebrows-left-inner-up': 0.5, 'eyebrows-right-inner-up': 0.5 },
  browsUp: { 'eyebrows-left-up': 1.2, 'eyebrows-right-up': 1.2 }, browsDown: { 'eyebrows-left-down': 1.3, 'eyebrows-right-down': 1.3 }, squint: { 'eye-left-slit': 1, 'eye-right-slit': 1 },
  surprised: { 'eyebrows-left-up': 1.3, 'eyebrows-right-up': 1.3, 'eye-left-opened-up': 1.4, 'eye-right-opened-up': 1.4, 'mouth-open': 0.45 }, mouthO: { 'mouth-pursing': 0.7, 'mouth-protusion': 0.6, 'mouth-open': 0.4 }, mouthE: { 'mouth-retraction': 0.9, 'mouth-part-later': 0.6, 'mouth-open': 0.12 },
};
export const FACE_NAMES = Object.keys(FACES), K = FACE_NAMES.length;
const LIP = 9, CAV = 10, EAR = 11, XM = 13, XW = XM + K * 3;

let TPL = null;
export function template() { // what is written once on the template: lips, the inside of the mouth, ears
  if (TPL) return TPL;
  const D = human(), n = D.nMesh, lip = new Float32Array(n), ear = new Float32Array(n), cav = new Float32Array(n), t = (nm, out, k) => { const g = D.target(nm); let mx = 0; const m = []; for (let i = 0; i < (g.i ? g.i.length : n); i++) { const v = Math.hypot(g.d[i * 3], g.d[i * 3 + 1], g.d[i * 3 + 2]), j = g.i ? g.i[i] : i; if (j < n) { m.push([j, v]); mx = Math.max(mx, v); } } for (const [j, v] of m) out[j] = Math.min(1, Math.max(out[j], (v / mx) * k)); };
  t('mouth-upperlip-volume-incr', lip, 1.6); t('mouth-lowerlip-volume-incr', lip, 1.6); t('l-ear-wing-incr', ear, 2); t('r-ear-wing-incr', ear, 2);
  const tris = []; { const [a, b] = D.meshes.body.f; for (let f = a; f < b; f++) { const q = D.quads.subarray(f * 4, f * 4 + 4); tris.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); } }
  // covered from the front = inside the mouth or a nostril
  const p = D.pos, face = tris.filter((q) => q.every((i) => Math.abs(p[i * 3]) < 0.7 && p[i * 3 + 1] > 6 && p[i * 3 + 1] < 7.2 && p[i * 3 + 2] > 0.9)), [v0, v1] = D.meshes.body.v;
  for (let i = v0; i < v1; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; if (Math.abs(x) > 0.55 || y < 6.2 || y > 7.02 || z < 0.55) continue;
    for (const [a, b, c] of face) { const ax = p[a * 3] - x, ay = p[a * 3 + 1] - y, bx = p[b * 3] - x, by = p[b * 3 + 1] - y, cx = p[c * 3] - x, cy = p[c * 3 + 1] - y, u = bx * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx, s = u + v + w; if (Math.abs(s) < 1e-9 || u / s < 0 || v / s < 0 || w / s < 0) continue; const zz = (u * p[a * 3 + 2] + v * p[b * 3 + 2] + w * p[c * 3 + 2]) / s; if (zz > z + 0.045) { cav[i] = 1; break; } } }
  // one connected pocket each: the mouth (its back wall is at 0, 6.65, 0.58) and the nostrils; the underside of the jaw is not one
  const nb = new Map(); for (const t of tris) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; (nb.get(a) || nb.set(a, []).get(a)).push(b); }
  const seen = new Uint8Array(n), line = [];
  for (let i = v0; i < v1; i++) if (cav[i] && !seen[i]) { const q = [i]; seen[i] = 1; for (let k = 0; k < q.length; k++) for (const j of nb.get(q[k])) if (cav[j] && !seen[j]) { seen[j] = 1; q.push(j); } const mouth = q.some((j) => Math.abs(p[j * 3 + 1] - 6.65) < 0.08 && p[j * 3 + 2] < 0.7 && Math.abs(p[j * 3]) < 0.2), nose = q.every((j) => p[j * 3 + 1] > 6.78); if (!mouth && !nose) for (const j of q) cav[j] = 0; if (mouth) for (const j of q) for (const k of nb.get(j)) if (!cav[k]) line.push([p[k * 3], p[k * 3 + 1], p[k * 3 + 2]]); }
  return (TPL = { lip, ear, cav, tris, line });
}

const SKINS = ['#f7dfcd', '#ecc3a4', '#d8a47f', '#b87f57', '#8f5a39', '#653f2a', '#422a1e'];
const HAIRS = { black: '#17120f', dark: '#2a1d16', brown: '#4a2f1f', chestnut: '#6b3a22', auburn: '#7d3318', ginger: '#b5541c', blond: '#c99a55', platinum: '#e3d2a8', grey: '#8d8a86', white: '#dedbd5' };
export const HAIR_COLORS = HAIRS;
const CLOTH = ['#2f5d8a', '#a63d2f', '#3f7a57', '#d8a031', '#5b4a7d', '#e6e1d6', '#30343b', '#c46a86', '#4f8f96', '#8a5a3a'], DENIM = ['#2c4566', '#1f2d42', '#4a6a8f', '#2b2d33', '#6b5c48', '#4b5240'];

// ---- options -> everything decided (seed fills in what was not said)
export function resolve(p) {
  const o = { ...p, seed: p.seed ?? 1 }, r = rng('look' + o.seed), any = (l) => l[Math.floor(r() * l.length)], str = (v, d) => (v === true || v == null ? { kind: d } : typeof v === 'string' ? { kind: v } : { ...v, kind: v.kind || d });
  const A = ancestryMix(o.ancestry), dark = (A.african || 0) * 0.78 + (A.asian || 0) * 0.3 + (A.caucasian || 0) * 0.16, male = o.sex === 'male', kid = o.age < 14, old = o.age > 58;
  const pick2 = [r(), r(), r()], tone = typeof o.skin === 'number' ? o.skin : Math.max(0, Math.min(1, dark + (pick2[0] - 0.5) * 0.16));
  if (typeof o.skin !== 'string' && !Array.isArray(o.skin)) { const x = tone * (SKINS.length - 1), i = Math.min(SKINS.length - 2, Math.floor(x)); o.skin = { ramp: [SKINS[i], SKINS[i + 1], x - i] }; }
  const styles = kid ? (male ? ['short', 'crop', 'curly', 'side_part'] : ['pigtails', 'bangs', 'bob', 'ponytail', 'long']) : male ? (old ? ['balding', 'short', 'side_part', 'bald'] : ['short', 'crop', 'side_part', 'quiff', 'curly', 'buzz']) : old ? ['bob', 'curly', 'bun', 'pixie'] : ['long', 'bob', 'ponytail', 'wavy', 'bun', 'pixie', 'bangs', 'curly'];
  const hs = A.african > 0.6 ? styles.map((s) => ({ short: 'buzz', side_part: 'crop', quiff: 'afro', long: 'wavy', bangs: 'afro', bob: 'curly' }[s] || s)) : styles, h0 = any(hs), hc = any(old && r() < 0.85 ? ['grey', 'white', 'grey'] : A.african > 0.5 || A.asian > 0.5 ? ['black', 'black', 'dark'] : ['dark', 'brown', 'brown', 'chestnut', 'blond', 'auburn', 'ginger', 'black']);
  o.hair = str(o.hair, h0); o.hair.color ??= HAIRS[hc]; if (HAIRS[o.hair.color]) o.hair.color = HAIRS[o.hair.color];
  o.beard = o.beard ? str(o.beard, 'beard') : null; const c1 = any(CLOTH), c2 = any(DENIM), c3 = any(CLOTH);
  if (o.dress) { o.dress = str(o.dress, 'dress'); o.dress.color ??= c1; o.top = o.bottom = null; } else {
    o.top = o.top === 'none' ? (male && o.age >= 18 ? null : { kind: 'tank', short: !kid && o.age >= 18, color: o.bare?.top }) : str(o.top, 'tee'); if (o.top) o.top.color ??= c1;
    o.bottom = o.bottom === 'none' ? { kind: 'briefs', color: o.bare?.bottom } : str(o.bottom, 'jeans'); o.bottom.color ??= c2;
  }
  o.over = o.over && o.over !== 'none' ? str(o.over, 'jacket') : null; if (o.over) o.over.color ??= c3 === c1 ? '#30343b' : c3;
  o.waistcoat = o.waistcoat ? str(o.waistcoat, 'waistcoat') : null; if (o.waistcoat) o.waistcoat.color ??= '#e9e6df';
  o.shoes = o.shoes === 'none' || o.shoes === 'barefoot' ? null : str(o.shoes, 'sneakers'); if (o.shoes) o.shoes.color ??= o.shoes.kind === 'sneakers' ? any(['#e9e6df', '#2b2d33', '#a63d2f']) : '#33241a';
  o.hat = o.hat && o.hat !== 'none' ? str(o.hat, 'cap') : null; if (o.hat) o.hat.color ??= o.hat.kind === 'hard_hat' ? '#f0b51e' : c3;
  o.glasses = o.glasses && o.glasses !== 'none' ? str(o.glasses, 'round') : null; if (o.glasses) o.glasses.color ??= '#22201f';
  if (o.species) { o.plan = SPECIES[o.species].plan; for (const k of ['sclera', 'blush']) if (SPECIES[o.species][k]) o[k] ??= SPECIES[o.species][k]; }
  if (o.plan?.headless) { o.hair = { kind: 'bald', color: o.hair.color }; o.beard = o.glasses = o.hat = null; }
  o.eyes = o.eyes ?? any(A.caucasian > 0.5 ? ['#4a7a9c', '#5a3b22', '#4f6b3c', '#5a3b22'] : ['#3a2415', '#4a2f1c']);
  o.tris = o.tris ?? { natural: 16000, real: 30000, stylised: 13000, lowpoly: 1800 }[o.style];
  return o;
}

// only the upper row of teeth: a drawn mouth shows one clean band, and the lower molars read as fangs from the side
function upperRow(m) {
  const to = m.rows.map((_, i) => i), find = (i) => { while (to[i] !== i) i = to[i] = to[to[i]]; return i; };
  for (const [a, b, c] of m.tris) { to[find(a)] = find(b); to[find(b)] = find(c); }
  const sum = new Map(); m.rows.forEach((r, i) => { const k = find(i), s = sum.get(k) || [0, 0]; s[0] += r[7]; s[1]++; sum.set(k, s); });
  const mid = m.rows.reduce((a, r) => a + r[7], 0) / m.rows.length;
  return pick(m, (_, k) => { const s = sum.get(find(m.tris[k][0])); return s[0] / s[1] > mid; });
}

// parse(colour) -> [r, g, b]
export function buildPerson(p, parse) {
  const o = resolve(p), plan = o.plan || {}, D = human(), tpl = template(), low = o.style === 'lowpoly', lite = o.lite || 0, few = low || lite > 0, far = lite > 1, // (lite: a level of detail, see personLevel; far: hems and cuffs are thinner than a pixel, and all edge, so they would take the cloth's triangles)
    real = o.style === 'real', sty = o.style !== 'natural' && !real, A = ancestryMix(o.ancestry);
  const lived = Math.max(0, Math.min(1, (o.age - 22) / 34)), feat = { 'mouth-angles': sty ? 0.5 : 0.42, ...(real && lived ? { 'mouth-laugh-lines': 0.7 * lived, 'eye-bag': 0.6 * lived } : {}), ...(o.features || {}) }; // (a real face shows its years)
  if (o.hair.kind !== 'bald' && HAIR[o.hair.kind]?.side != null) { feat['ear-wing'] ??= -1; feat['ear-scale'] ??= -1; }
  const body = makeBody({ ...o, features: feat }), { bones, B, s } = body, nm = D.nMesh, bx = new Map(D.bones.map((b, i) => [b, i])), joint = new Map(bones.map((b) => [b.name, b]));
  const col = (c) => (c?.ramp ? parse(c.ramp[0]).map((x, i) => x + (parse(c.ramp[1])[i] - x) * c.ramp[2]) : parse(c)), mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

  // ---- blend shapes: template units, turned and scaled with the head they sit on
  const deltas = FACE_NAMES.map((name) => { const d = new Float64Array(D.n * 3), amp = name.startsWith('blink') ? 1 : sty ? 1.25 : 1; for (const [r, w] of Object.entries(A)) if (w) for (const [u, k] of Object.entries(FACES[name])) D.add(d, `x-${r}-${u}`, w * k * amp); const hit = new Map(); for (let i = 0; i < nm; i++) if (Math.abs(d[i * 3]) + Math.abs(d[i * 3 + 1]) + Math.abs(d[i * 3 + 2]) > 1e-3) hit.set(i, body.xform(i, [d[i * 3], d[i * 3 + 1], d[i * 3 + 2]])); return hit; });
  for (const [name, w] of Object.entries(o.expression || {})) for (const [i, d] of deltas[FACE_NAMES.indexOf(name)]) for (let c = 0; c < 3; c++) body.P[i * 3 + c] += d[c] * w;
  const rows = []; for (let i = 0; i < nm; i++) { const r = new Float64Array(XW + B); for (let c = 0; c < 3; c++) { r[c] = body.P[i * 3 + c]; r[T + c] = body.T[i * 3 + c]; } r[LIP] = tpl.lip[i]; r[CAV] = tpl.cav[i]; r[EAR] = tpl.ear[i]; for (let q = 0; q < 4; q++) r[XW + D.wj[i * 4 + q]] += D.ww[i * 4 + q] / 255; rows.push(r); }
  { const arm = D.bones.map((b) => /^(upperArm|lowerArm|hand|thumb|index|middle|ring|little)/.test(b)); for (const r of rows) for (let b = 0; b < B; b++) if (arm[b]) r[ARM] += r[XW + b]; }
  const meshOf = (name) => { const [a, b] = D.meshes[name].f, tris = []; for (let f = a; f < b; f++) { const q = D.quads.subarray(f * 4, f * 4 + 4); tris.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); } return { rows, tris, tag: tris.map(() => 0) }; };
  const own = (m) => { const map = new Map(), rs = []; const tris = m.tris.map((t) => t.map((i) => { let k = map.get(i); if (k == null) { map.set(i, k = rs.length); rs.push(m.rows[i]); } return k; })); return { rows: rs, tris, tag: [...m.tag] }; };
  let skin = own(meshOf('body'));
  if (body.style.relax) smooth(skin, body.style.relax, 0.5, (r) => (r[7] < 5.3 && r[7] > -7.3 && !(isArm(r) && armAt(r) > 0.92) ? 1 : 0));
  normals(skin);

  // ---- eyes: balls with crisp iris rings, riding eye.L / eye.R; the lids are made to close over them
  const eyes = {};
  for (const sd of ['L', 'R']) {
    const [a, b] = D.meshes[sd === 'L' ? 'eyeL' : 'eyeR'].v, c = [0, 0, 0]; for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) c[k] += rows[i][k] / (b - a); let r = 0; for (let i = a; i < b; i++) r += len(sub(rows[i], c)) / (b - a); r = Math.max(r, 1e-4); eyes[sd] = { c, r };
    const k = FACE_NAMES.indexOf('blink.' + sd), hit = deltas[k], near = skin.tris.filter((t) => t.some((i) => len(sub(skin.rows[i], c)) < r * 3.2) && t.every((i) => skin.rows[i][2] > c[2])), idOf = new Map(); { const [v0, v1] = D.meshes.body.v; for (let i = v0; i < v1; i++) idOf.set(rows[i], i); }
    const at = (i, g) => { const q = skin.rows[i], d = hit.get(idOf.get(q)); return d ? [q[0] + d[0] * g, q[1] + d[1] * g, q[2] + d[2] * g] : q; };
    const open = (g) => { const tr = near.map((t) => t.map((i) => at(i, g))); let bare = 0; for (const x of [-0.45, 0, 0.45]) for (let y = -0.7; y <= 0.71; y += 0.1) { const px = c[0] + x * r, py = c[1] + y * r, zz = c[2] + Math.sqrt(Math.max(0, r * r * (1 - x * x - y * y))); let top = -1; for (const [p0, p1, p2] of tr) { const ax = p0[0] - px, ay = p0[1] - py, bx2 = p1[0] - px, by = p1[1] - py, cx = p2[0] - px, cy = p2[1] - py, u = bx2 * cy - by * cx, v = cx * ay - cy * ax, w = ax * by - ay * bx2, q = u + v + w; if (Math.abs(q) < 1e-14 || u / q < 0 || v / q < 0 || w / q < 0) continue; top = Math.max(top, (u * p0[2] + v * p1[2] + w * p2[2]) / q); } if (top < zz - r * 0.35) bare++; } return bare; };
    let g = 1; while (g < 2.4 && open(g) > 0) g += 0.1; eyes[sd].gain = g + 0.08;
    for (const [i, d] of hit) { const q = rows[i], e = [0, 1, 2].map((n) => q[n] + d[n] * g), v = sub(e, c), l = len(v), min = r * 1.035; const t = l < min && v[2] > 0 ? add(c, scale(v, min / l)) : e; hit.set(i, sub(t, q)); }
  }
  deltas.forEach((hit, k) => { for (const [i, d] of hit) for (let c = 0; c < 3; c++) rows[i][XM + k * 3 + c] = d[c]; });

  // ---- the skin as something to stand on: nearest skin vertex, keep clear of it, borrow its weights
  const cell = 0.035, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`; for (const r of skin.rows) { const k = key(r[0], r[1], r[2]); (grid.get(k) || grid.set(k, []).get(k)).push(r); }
  const nearest = (q, n = null, max = 8) => { const X = [0, 1, 2].map((c) => Math.floor(q[c] / cell)); let best = null, bd = Infinity; for (let s2 = 0; s2 <= max; s2++) { if (best && bd < ((s2 - 1) * cell) ** 2) break; for (let x = -s2; x <= s2; x++) for (let y = -s2; y <= s2; y++) for (let z = -s2; z <= s2; z++) { if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== s2) continue; const l = grid.get(`${X[0] + x},${X[1] + y},${X[2] + z}`); if (l) for (const r of l) { if (n && r[3] * n[0] + r[4] * n[1] + r[5] * n[2] < 0.1) continue; const d = (r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2 + (r[2] - q[2]) ** 2; if (d < bd) { bd = d; best = r; } } } } return best; };
  const ctx = { clear: (r, min) => { const k = nearest(r, [r[3], r[4], r[5]], 4); if (!k) return; const d = (r[0] - k[0]) * k[3] + (r[1] - k[1]) * k[4] + (r[2] - k[2]) * k[5]; if (d < min) for (let c = 0; c < 3; c++) r[c] += k[3 + c] * (min - d); } };
  const blank = (q) => { const r = new Float64Array(XW + B); r[0] = q[0]; r[1] = q[1]; r[2] = q[2]; return r; };
  const on = (bone) => (q) => { const r = blank(q); r[XW + bx.get(bone)] = 1; return r; };
  const skinned = (q) => { const r = blank(q), k = nearest(q); if (k) for (let i = 0; i < B; i++) r[XW + i] = k[XW + i]; else r[XW + bx.get('chest')] = 1; return r; };

  const out = []; // {part, m, pal: [{color, material}] by tag, shade, w: triangle priority, focus}
  const put = (part, m, pal, x = {}) => { if (m.tris.length) out.push({ part, m, pal: Array.isArray(pal) ? pal : [pal], ...x }); };
  const H0 = { chin: 6.0, crown: 8.49 }, land = (x, y, z) => { let b = null, bd = 9; for (const r of skin.rows) { const d = (r[6] - x) ** 2 + (r[7] - y) ** 2 + (r[8] - z) ** 2; if (d < bd) { bd = d; b = r; } } return [b[0], b[1], b[2]]; };
  const headRows = skin.rows.filter((r) => r[7] > 7.3), crown = Math.max(...headRows.map((r) => r[1])), chin = land(0, H0.chin, 1.38), HH = crown - chin[1];

  // ---- what covers the skin (its triangles are left out)
  const cover = [], hides = (layer, f) => cover.push({ layer, f });
  // ---- clothes
  const suit = own(meshOf('tights')); if (body.style.relax) smooth(suit, body.style.relax, 0.5, (r) => (r[7] < 5.3 && r[7] > -7.3 && !(isArm(r) && armAt(r) > 0.92) ? 1 : 0)); normals(suit);
  const legZ = (sg) => { const u = joint.get(`upperLeg.${sg}`), l = joint.get(`lowerLeg.${sg}`); return (y) => { const a = y > l.head[1] ? [u.head, u.tail] : [l.head, l.tail], t = Math.max(0, Math.min(1, (y - a[0][1]) / (a[1][1] - a[0][1] || 1))); return [a[0][0] + (a[1][0] - a[0][0]) * t, a[0][2] + (a[1][2] - a[0][2]) * t]; }; }, L = legZ('L'), R = legZ('R');
  const torsoZ = (joint.get('chest').head[2] + joint.get('hips').head[2]) / 2 + 0.01, torso = () => [0, torsoZ], cm = s * 10; // (cm: template decimetres -> metres here)
  const drapesTop = (g) => [{ axis: torso, taper: g.taper, side: 0.9, ok: (r) => r[ARM] < 0.12 && r[7] < 4.1, reach: 5 }], drapesLeg = (g) => [{ axis: L, taper: g.taper, ok: (r) => r[6] > 0 && r[7] < -0.5 }, { axis: R, taper: g.taper, ok: (r) => r[6] < 0 && r[7] < -0.5 }];
  const S = Math.max(0.55, Math.min(1.1, (joint.get('head').head[1]) / 1.5)); // cloth thickness goes with the wearer
  const trim = (m, region, extra, tag, base, keep) => { if ((low || far) && !(tag === 2)) return null; let t = pick(split({ rows: base.rows.map((r) => Float64Array.from(r)), tris: base.tris, tag: base.tris.map(() => 0) }, region, 1), (q) => q & 1); if (!t.tris.length) return null; for (const r of t.rows) { const e = typeof extra === 'function' ? extra(r) : extra; for (let c = 0; c < 3; c++) r[c] += r[3 + c] * e * S; } if (keep) keep(t); hem(t, 0.006 * S); t.tag = t.tag.map(() => tag); return t; };
  const join = (list) => { const m = { rows: [], tris: [], tag: [] }; for (const q of list) if (q) { const o2 = m.rows.length; for (const r of q.rows) m.rows.push(r); q.tris.forEach((t, i) => { m.tris.push(t.map((x) => x + o2)); m.tag.push(q.tag[i]); }); } return m; };
  const upper = (part, spec, g, over, layer = part === 'over' ? 3 : 2) => {
    const o1 = { ...g, ease: g.ease * S }, reg = topRegion(o1), m = garment(suit, reg, o1, ctx, { over: over * S, drapes: drapesTop(o1), soft: g.ease > 0.02 ? 5 : 3, level: part === 'dress' ? null : g.hem, cm: s, ease: (r) => o1.ease * (isArm(r) ? 0.55 + 0.5 * armAt(r) : 1) }), list = [m], c2 = spec.trim ? col(spec.trim) : null, base = { rows: m.rows.map((r) => Float64Array.from(r)), tris: m.tris.map((t) => [...t]) };
    // collar, cuffs, placket: raised bands of the same cloth
    let lapel = null; const col0 = g.collar, nk = (r) => { const q = { ...g, open: null, sleeve: 9, hem: -20 }; return isArm(r) ? 9 : topRegion(q)(r); }, back = (r) => Math.max(0, 0.6 - r[8]) * 0.004, under = o.waistcoat && (part === 'top' || (part === 'waistcoat' && o.over)) ? (h, r) => h + (0.0012 - h) * (1 - sm(0.35, 0.95, r[8])) : (h) => h; // (a collar lies flat at the back where the next layer covers it)
    if (col0 === 'shirt') list.push(trim(m, (r) => Math.min(0.36 - nk(r), Math.abs(r[6]) + Math.max(0, r[8] < 0.4 ? 1 : 0) - 0.05), (r) => under(0.006 + back(r), r), 1, base)); else if (col0 === 'lapel' || col0 === 'stand') lapel = (trim(m, (r) => (r[7] < (g.vee ?? 4.6) ? -1 : (col0 === 'lapel' ? 0.55 : 0.42) - nk(r)), (r) => under(0.008, r), 1, base)); else if (col0 !== 'high' && col0 !== 'hood') list.push(trim(m, (r) => 0.17 - nk(r), 0.0038, 1, base)); else if (col0 === 'high') list.push(trim(m, (r) => 0.5 - nk(r), 0.007, 1, base));
    if (g.band) list.push(trim(m, (r) => (r[8] < 0.3 || r[7] > (g.vee ?? 9) + 0.2 ? -1 : Math.min(r[6] + 0.04, 0.17 - r[6])), 0.0025, 1, base));
    if (g.placket) list.push(trim(m, (r) => (r[8] < 0.3 ? -1 : 0.13 - Math.abs(r[6])), 0.0025, 1, base)); if (g.sleeve > 0.9) list.push(trim(m, (r) => (isArm(r) ? armAt(r) - g.sleeve + (g.bands ? 0.08 : 0.055) : -1), g.bands ? -0.004 : 0.0035, 1, base)); if (g.bands || part === 'dress') list.push(trim(m, (r) => (isArm(r) ? -1 : g.hem + (g.bands ? 0.42 : 0.3) - r[7]), 0.0035, 1, base));
    if (g.open != null) list.push(trim(m, (r) => (r[8] < 0 || r[7] > 6.3 || isArm(r) ? -1 : g.open * (0.35 + 0.65 * Math.max(0, Math.min(1, (4.5 - r[7]) / 4))) + 0.1 - Math.abs(r[6])), 0.003, 1, base));
    if (!far) hem(m, Math.min(0.012, g.ease) * S); const all = join(list);
    if (col0 === 'hood') { const nb = joint.get('neck'), pts = [], rad = [], n = 12, on2 = o.over ? OVERS[o.over.kind].ease * S * 0.9 : 0, w = 0.105 * S * (1 + 0.25 * (o.weight > 0 ? o.weight : 0)) + on2, y0 = land(0.5, 5.5, 0.3)[1] + on2; // (a hood lies over the jacket)
      for (let i = 0; i <= n; i++) { const e = on2 ? 1.8 : 2.35, a = (-1 + (2 * i) / n) * e, f = Math.cos((a / e) * Math.PI / 2); pts.push([Math.sin(a) * w, y0 + 0.012 * S + f * 0.02 * S - (1 - f) * (on2 ? 0.02 : 0.045) * S, nb.head[2] + 0.012 * S - Math.cos(a) * w * 1.08]); rad.push(((on2 ? 0.006 : 0.016) + 0.03 * f ** 0.8) * S); } const h = tube(pts, rad, 9, skinned, { squash: 0.85 }); h.tag = h.tag.map(() => 1); put(part, h, [spec, { ...spec, color: spec.trim || spec.color }], { w: 0.6 }); }
    const lift = col0 === 'round' || col0 === 'scoop' ? 0.12 : 0.3; void c2; hides(layer, (r) => Math.min(reg(r) - (low && part !== 'over' ? 0.6 : 0.32), isArm(r) ? 9 : r[7] - g.hem - 0.85) - (isArm(r) ? 0.1 : 0) - (r[7] > 4 ? lift - 0.12 : 0));
    put(part, all, [spec, { ...spec, color: spec.trim || spec.color, dim: spec.trim ? 0 : 0.1 }], { w: 1, layer, lining: part === 'over' });
    if (lapel) put(part, lapel, [spec, { ...spec, color: spec.trim || spec.color, dim: spec.trim ? 0 : 0.1 }], { w: 1, layer: layer + 0.1, lining: part === 'over', piece: 'lapel' }); // a layer of its own: it lies on the coat, whatever the triangle budget
    return m;
  };
  const lower = (part, spec, g, over) => {
    const o1 = { ...g, ease: g.ease * S }, reg = pantsRegion(o1), m = garment(suit, reg, o1, ctx, { over: over * S, drapes: drapesLeg(o1) }); for (const r of m.rows) if (r[7] < -0.6) r[0] = r[6] > 0 ? Math.max(r[0], 0.002) : Math.min(r[0], -0.002);
    const base = { rows: m.rows.map((r) => Float64Array.from(r)), tris: m.tris.map((t) => [...t]) }; if (!far) hem(m, Math.min(0.01, g.ease) * S);
    const list = [m, trim(m, (r) => (r[7] > 0.5 ? r[7] - g.waist + 0.3 : -1), 0.003, spec.belt ? 2 : 1, base)]; if (!/leggings|briefs/.test(spec.kind)) list.push(trim(m, (r) => g.cuff + 0.2 - r[7], 0.0015, 1, base));
    hides(tucked ? 2.5 : 1, (r) => reg(r) - 0.3); put(part, join(list), [spec, { ...spec, dim: 0.12 }, { color: spec.belt || '#2a1d16', material: 'leather' }], { w: 0.9, layer: tucked ? 2.5 : 1 });
  };
  const skirt = (part, spec, g, over) => {
    const o1 = { ...g, ease: g.ease * S }, reg = skirtRegion(o1), hipY = land(1.7, 0.4, 0.2)[1], src = own(meshOf('skirt')); normals(src); let m = pick(split({ ...src, rows: src.rows.map((r) => Float64Array.from(r)) }, reg, 1), (t) => t & 1); m.tag = m.tag.map(() => 0); smooth(m, 3, 0.5, (r) => (r[7] > 1.3 ? 0 : 1));
    const h = Math.max(...m.rows.map((r) => r[1])), lo = Math.min(...m.rows.map((r) => r[1])), gz = torsoZ; for (const r of m.rows) { const k = sm(0, 1, (h - r[1]) / Math.max(0.05, h - hipY)), a = Math.atan2(r[0], r[2] - gz), ru = 1 + (o1.flare || 0) * 0.22 * Math.sin(a * 9) * ((h - r[1]) / Math.max(0.1, h - lo)); const w = (o1.flare || 0) * Math.max(0, h - r[1]) * ru, e = o1.ease + over * S; r[0] += Math.sin(a) * (w + e * (0.6 + 0.4 * k)); r[2] += Math.cos(a) * (w + e * (0.6 + 0.4 * k)); } normals(m); for (const r of m.rows) ctx.clear(r, o1.ease * 0.9 + over * S); levelHem(m, g.length, s, 3);
    const base = { rows: m.rows.map((r) => Float64Array.from(r)), tris: m.tris.map((t) => [...t]) }; if (!far) hem(m, 0.01 * S); const b = part === 'over' ? null : trim(m, (r) => r[7] - g.waist + 0.28, 0.003, 1, base), layer = part === 'over' ? 3 : tucked ? 2.5 : 1; hides(layer, (r) => Math.min(g.waist - r[7] - 0.3, r[7] - Math.max(g.length + 1.6, -1.5), g.open != null && r[8] > 0 ? Math.abs(r[6]) - g.open - 0.9 : 9, g.flap != null ? -1 : 9, g.tails ? -0.25 - r[8] : 9, g.tails ? Math.abs(r[6]) - 0.4 : 9)); put(part, join([m, b]), [spec, { ...spec, color: spec.belt || spec.color, dim: spec.belt ? 0 : 0.12 }], { w: 0.8, layer, lining: true });
  };
  const tucked = o.top && (o.top.tucked ?? (BOTTOMS[o.bottom?.kind]?.flare != null)), bk = o.bottom && (o.bottom.kind === 'briefs' ? { cuff: -0.75, waist: 1.35, ease: 0.004, taper: 9 } : { ...BOTTOMS[o.bottom.kind], ...(o.bottom.length != null && BOTTOMS[o.bottom.kind].flare == null ? { cuff: -0.6 - 6.85 * o.bottom.length } : o.bottom.length != null ? { length: 1.2 - 8.4 * o.bottom.length } : {}) });
  if (bk?.kind === 'briefs' || o.bottom?.kind === 'briefs') bk.brief = true;
  if (bk?.flap != null) lower('bottom', o.bottom, { cuff: -0.75, waist: 1.35, ease: 0.004, taper: 9 }, 0); // (a loincloth: two flaps over a wrap)
  if (o.bottom && !(plan.skinless && o.bottom.kind === 'briefs')) (bk.flare != null ? skirt : lower)('bottom', o.bottom, bk, tucked ? TOPS[o.top.kind].ease * 0.7 : 0);
  if (o.top) { const g = { ...TOPS[o.top.kind], ...(o.top.sleeve != null ? { sleeve: o.top.sleeve } : {}), ...(o.top.short ? { hem: 3.1 } : {}) }; if (tucked) g.hem = 1.2; else if (o.waistcoat) g.hem = Math.max(g.hem, 1.05); else if (bk?.flare != null) g.hem = Math.max(g.hem, 1.15); upper('top', o.top, g, tucked ? 0 : (o.bottom ? Math.max(low ? 0.01 : 0.007, (bk?.ease || 0) + 0.004 - g.ease) : 0)); }
  if (o.dress) { const g = { ...DRESSES[o.dress.kind] }; if (o.dress.length != null) g.length = 1.2 - 8.4 * o.dress.length; skirt('dress', o.dress, { ...g, waist: 1.95, ease: 0.004 }, 0); upper('dress', o.dress, { ...g, hem: 1.25 }, 0.004); }
  if (o.waistcoat) upper('waistcoat', o.waistcoat, WAISTCOAT, 0.006, 2.7);
  if (o.over) { const g = { ...OVERS[o.over.kind], ...(o.over.sleeve != null ? { sleeve: o.over.sleeve } : {}) }; if (g.tail != null) skirt('over', o.over, { waist: g.tails ? 2.15 : 1.75, length: g.tail, ease: g.ease * 0.95, flare: 0.07, open: g.tails ? null : g.open * 1.05, tails: g.tails }, 0.004); upper('over', o.over, g, low ? 0.02 : 0.007); }

  // ---- shoes: a loft measured from this foot
  if (o.shoes) for (const sd of [1, -1]) {
    const boot = o.shoes.kind === 'boots', flat = o.shoes.kind === 'flats', topT = flat ? -7.72 : -7.38, F = skin.rows.filter((r) => r[6] * sd > 0 && r[7] < topT + 0.06 && r[7] < -7), mx = F.reduce((a, r) => a + r[0], 0) / F.length, mz = F.reduce((a, r) => a + r[2], 0) / F.length; let xx = 0, xz = 0, zz = 0; for (const r of F) { const x = r[0] - mx, z = r[2] - mz; xx += x * x; xz += x * z; zz += z * z; }
    const th = 0.5 * Math.atan2(2 * xz, zz - xx), c = Math.cos(th), sn = Math.sin(th), loc = F.map((r) => [(r[0] - mx) * c - (r[2] - mz) * sn, r[1], (r[0] - mx) * sn + (r[2] - mz) * c]), u = cm / 10 * body.style.feet, z0 = Math.min(...loc.map((v) => v[2])) - 0.1 * u, z1 = Math.max(...loc.map((v) => v[2])) + 0.17 * u, n = 18, seg = 22, sole = (flat ? 0.1 : 0.22) * u, rs = [], tris = [], tag = [], side = sd > 0 ? 'L' : 'R', foot = joint.get(`foot.${side}`), toe = joint.get(`toes.${side}`), ball = (foot.tail[0] - mx) * sn + (foot.tail[2] - mz) * c; void toe;
    const wt = (q, z) => { const r = blank(q), t = sm(ball - 0.018, ball + 0.018, z); r[XW + bx.get(`toes.${side}`)] = t; r[XW + bx.get(`foot.${side}`)] = 1 - t; return r; };
    for (let i = 0; i <= n; i++) { const f = i / n, z = z0 + (z1 - z0) * (0.5 - 0.5 * Math.cos(Math.PI * f)), near = loc.filter((v) => Math.abs(v[2] - z) < 0.28 * u), xs = near.map((v) => v[0]); if (!xs.length) xs.push(0); const g = (z - z0) / (z1 - z0), tip = Math.sqrt(Math.max(0, 1 - Math.max(0, (g - 0.72) / 0.28) ** 2.4)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (0.12 - g) / 0.12) ** 2.5)), lo = Math.min(...xs) - 0.08 * u, hi = Math.max(...xs) + 0.08 * u, cx = (lo + hi) / 2, hw = ((hi - lo) / 2) * (0.12 + 0.88 * tip), top = Math.max(sole * 1.3, (Math.max(sole, ...near.map((v) => v[1])) + 0.09 * u) * (0.35 + 0.65 * tip));
      for (let k = 0; k < seg; k++) { const a = (k / seg) * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), out2 = sa < 0.12 && sa > -0.9 ? 1.045 : 1, X = cx + hw * out2 * Math.sign(ca) * Math.abs(ca) ** 0.7, Y = sa > 1e-6 ? sole + (top - sole) * sa ** 0.85 : sole * (1 + Math.sign(sa) * Math.abs(sa) ** 0.4); rs.push(wt([X * c + z * sn + mx, Math.max(0, Y), -X * sn + z * c + mz], z)); } }
    for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg), low2 = Math.sin(((k + 0.5) / seg) * 2 * Math.PI) < 0 ? 1 : 0; tris.push([a, b, a + seg], [b, b + seg, a + seg]); tag.push(low2, low2); }
    for (const i of [0, n]) { const q = [0, 0, 0]; for (let k = 0; k < seg; k++) for (let e = 0; e < 3; e++) q[e] += rs[i * seg + k][e] / seg; q[1] = sole; const id = rs.push(wt(q, i ? 1 : -1)) - 1; for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg); tris.push(i ? [id, a, b] : [id, b, a]); tag.push(Math.sin(((k + 0.5) / seg) * 2 * Math.PI) < 0 ? 1 : 0); } }
    const m = { rows: rs, tris, tag }; normals(m); let flip = 0; for (const r of rs) flip += (r[1] - 0.03) * r[4]; if (flip < 0) { m.tris = tris.map(([a, b, c2]) => [a, c2, b]); normals(m); }
    const pal = [{ material: 'leather', ...o.shoes }, { color: o.shoes.sole || (o.shoes.kind === 'sneakers' ? '#ece8df' : '#1d1814'), material: 'rubber' }]; put('shoes', m, pal, { w: 0.7 });
    if (sd > 0) { if (boot) { const g = { cuff: -7.42, waist: -6.1, ease: 0.012 * S, taper: 0.1 }, reg = (r) => (r[7] > 0 ? -1 : pantsRegion(g)(r)), sh = garment(suit, reg, g, ctx, { drapes: drapesLeg(g), over: (bk && bk.flare == null ? bk.ease * S : 0) + 0.004 }); hem(sh, 0.01 * S); put('shoes', sh, pal, { w: 0.4, outside: bk && bk.flare == null ? 1.5 : 0 }); hides(1.5, (r) => (r[7] > -6.4 ? -1 : 1)); } else hides(0.5, (r) => (r[7] > 0 ? -1 : topT - 0.12 - r[7])); }
  }

  const hairC = col(o.hair.color), beardC = o.beard ? (o.beard.color ? col(HAIRS[o.beard.color] || o.beard.color) : mix(hairC, [0.1, 0.06, 0.04], 0.15)) : null, stub = o.beard?.kind === 'stubble' ? beardC : null;
  const beardF = (() => {
    const full = (r) => { const ax = Math.abs(r[6]), z = r[8]; if (z < 0.42 || r[7] < 5.4 || r[7] > 7.2 || r[CAV] > 0.5 || r[EAR] > 0.03) return -1; const mouth = Math.hypot(r[6] / 0.28, (r[7] - 6.6) / 0.118) - 1, up = Math.max(6.52 + Math.max(0, ax - 0.25) * 0.95, ax < 0.36 ? 6.86 - ax * 0.35 : 0) - r[7], under = r[7] - (5.72 + Math.max(0, 1.35 - z) * 0.62); return Math.min(up, under, mouth * 0.13, z - 0.42); };
    return { goatee: (r) => Math.min(full(r), 0.34 - Math.abs(r[6])), moustache: (r) => Math.min(full(r), r[7] - 6.62 + Math.abs(r[6]) * 0.1, 0.36 - Math.abs(r[6])) }[o.beard?.kind] || full;
  })();
  // ---- skin: lips and the mouth's inside cut in, covered parts dropped
  const sk0 = skin, dress = (m, layer = 0) => { const v = m.rows.map((r) => cover.some((c) => c.layer > layer && c.f(r) > 0)); return pick(m, (_, k) => !m.tris[k].every((i) => v[i])); }, face = (r) => r[7] > 6 && r[8] > 0.9;
  // the lips, round the real line of this mouth (y 6.61, corners at x 0.25)
  const lipF = (r) => { if (r[8] < 1.2 || r[7] < 6.4 || r[7] > 6.8) return -1; const x = Math.abs(r[6]), t = Math.min(1, x / 0.255), full = (o.lips || o.sex === 'female' ? 1.08 : 0.9), top = 6.61 + (0.088 - 0.016 * Math.exp(-((x / 0.035) ** 2))) * full * (1 - t ** 1.9), bot = 6.61 - 0.118 * full * (1 - t ** 2.3) ** 0.8; return Math.min(top - r[7], r[7] - bot, (0.255 - x) * 0.5); };
  let sk = split(split(sk0, (r) => (face(r) ? lipF(r) : -1), 1), (r) => (r[CAV] ? r[CAV] - 0.5 : -1), 2); const skinC = col(o.skin), dk = 1 - (skinC[0] + skinC[1] + skinC[2]) / 3;
  if (stub && !real) sk = split(sk, beardF, 4, (t) => t === 0); // (real: the shader draws each hair of it)
  if (o.gloves) sk = split(sk, (r) => (isArm(r) ? armAt(r) - (o.gloves.long ? 0.56 : 0.95) : -1), 8, (t) => t === 0);
  if (plan.headless) sk = pick(split(sk, (r) => r[7] - (plan.neckCut ?? 5.95), 16), (t) => !(t & 16)); if (plan.shanks) sk = pick(split(sk, (r) => (isArm(r) ? -1 : plan.shanks - r[7]), 16), (t) => !(t & 16));
  if (plan.cut) sk = pick(split(sk, plan.cut, 16), (t) => !(t & 16));
  const longHair = HAIR[o.hair.kind]?.side != null || o.hair.kind === 'afro'; sk = dress(sk); void longHair;
  const lipC = o.lips ? col(o.lips) : mix(skinC, [0.68, 0.24, 0.24], sty ? 0.42 : 0.34 - dk * 0.1), eyeT = [0.31, 7.28], blush = mix(skinC, o.blush ? col(o.blush) : [0.86, 0.32, 0.26], 0.35);
  const face2 = (r, c) => { if (r[7] < 5.9) return c; const ax = Math.abs(r[6]); let q = mix(c, blush, (sty ? 0.55 : 0.32) * Math.exp(-((ax - 0.52) ** 2 + (r[7] - 6.86) ** 2) / 0.05) * (r[8] > 0.8 ? 1 : 0)); q = mix(q, blush, 0.3 * r[EAR] + (Math.exp(-(ax * ax * 14 + (r[7] - 7.0) ** 2 * 30)) * (r[8] > 1.5 ? 0.3 : 0))); if (o.age > 55) q = mix(q, c.map((x) => x * 0.86), 0.25); return q; };
  if (!plan.skinless) put('skin', sk, [{ rgb: skinC, material: plan.skin || 'skin' }, { rgb: lipC, material: 'skin', rough: 0.45, is: 'lips' }, { rgb: [0.2, 0.055, 0.055], material: 'skin' }, { rgb: [0.2, 0.055, 0.055], material: 'skin' }, ...(stub ? [{ rgb: mix(skinC, stub, real ? 0 : 0.27), material: 'skin', rough: 0.8 }] : []), ...(o.gloves ? [...Array(stub ? 3 : 4), { color: o.gloves.color, material: 'cloth' }] : [])], { w: 1.6, focus: (r) => (r[7] > 5.9 ? (r[8] > 0.7 ? 7 : 2.4) : isArm(r) && armAt(r) > 0.95 ? 2.2 : 1), hold: 3, shade: (r, c, t) => (t === 0 ? (plan.tint ? plan.tint(r, face2(r, c), mix, o) : face2(r, c)) : c), skin: true });

  // brows, beard, lashes: thin shells of the face itself, so they move with every expression
  const shell = (region, h, tagName, pal, x) => { let m = pick(split({ rows: sk0.rows.map((r) => (r[7] > 5.5 ? Float64Array.from(r) : r)), tris: sk0.tris, tag: sk0.tris.map(() => 0) }, region, 1), (t) => t & 1); if (!m.tris.length) return; for (const r of m.rows) { const e = typeof h === 'function' ? h(r) : h; for (let c = 0; c < 3; c++) r[c] += r[3 + c] * e; } normals(m); hem(m, (x?.deep ?? 0.003) * HH / 0.23); m.tag = m.tag.map(() => 0); put(tagName, m, pal, x); };
  const browC = o.brows ? col(o.brows) : mix(hairC, [0.12, 0.08, 0.06], (hairC[0] + hairC[1] + hairC[2]) / 3 > 0.55 ? 0.35 : 0.15), bw = (o.sex === 'female' ? 0.8 : 1.12) * (sty ? 1.55 : real ? 0.78 : 1) * (o.browWeight ?? 1) * (o.age < 14 ? 0.8 : 1);
  if (!plan.headless && !plan.browless) shell((r) => { if (r[8] < 0.95 || r[7] < 7.3) return -1; const dx = Math.abs(r[6]) - eyeT[0], y = eyeT[1] + (sty ? 0.315 : 0.27) + 0.03 * Math.cos((dx - 0.05) * 4.4) + Math.max(0, 0.06 - dx) * 0.05 - Math.max(0, dx - 0.05) * 0.2 - (o.sex === 'male' ? 0.02 : 0), t = 0.034 * bw * (1 - sm(0.02, 0.27, dx) * 0.5); return Math.min(t - Math.abs(r[7] - y), dx + 0.19, 0.27 - dx); }, 0.0016 * HH / 0.23 * (sty ? 1.6 : 1), real ? 'brows' : 'hair', { rgb: browC, material: 'fur', rough: 0.85 }, { w: 1.5, min: low ? 16 : 40, deep: 0.004 });
  if (o.beard && !stub) {
    const kind = o.beard.kind, bc = beardC, k = HH / 0.23, F = beardF, th = { moustache: 0.007, goatee: 0.01, beard: 0.012, long: 0.016 }[kind];
    shell(F, (r) => { const e = Math.max(0, Math.min(1, F(r) / 0.12)), low3 = Math.max(0, 6.3 - r[7]); return k * (0.0008 + th * Math.sqrt(e) * (1 + low3 * (kind === 'long' ? 5 : 0.9)) + 0.0012 * e * Math.sin(r[6] * 40) * Math.sin(r[7] * 34)); }, real ? 'beard' : 'hair', { rgb: bc, material: 'fur' }, { w: 1.3, min: 60 });
  }
  if (!low && lite < 2 && !plan.headless && o.lashes !== false) { const m = own(meshOf('lashes')), dark = [0.07, 0.045, 0.035], keep = o.sex === 'female' || o.lashes ? () => true : (r) => r[7] > 7.3, q = pick({ ...m, rows: m.rows.map((r) => Float64Array.from(r)) }, (_, k) => m.tris[k].every((i) => keep(m.rows[i]) && m.rows[i][7] > 7.27)); normals(q); const back = lite ? [] : q.tris.map(([a, b, c]) => [a + q.rows.length, c + q.rows.length, b + q.rows.length]); if (!lite) q.rows.push(...q.rows.map((r) => { const z = Float64Array.from(r); for (let c = 3; c < 6; c++) z[c] *= -1; return z; })); q.tris.push(...back); q.tag = q.tris.map(() => 0); put('lashes', q, { rgb: dark, material: 'matte' }, { fixed: true }); }
  if (!low && lite < 2 && !plan.headless) { for (const [n, rgb, material] of [['teeth', [0.9, 0.87, 0.8], 'gloss'], ['tongue', [0.66, 0.27, 0.27], 'skin']]) { let m = own(meshOf(n)); if (n === 'teeth') m = upperRow(m); m.rows = m.rows.map((r) => { const q = Float64Array.from(r); q[2] -= 0.016 * HH; q[0] *= 0.9; if (n === 'teeth') q[1] -= 0.008 * HH; return q; }); normals(m); put('mouth', m, { rgb, material }, n === 'teeth' ? { w: 0.5, min: lite ? 70 : 260 } : { w: 0.12 }); } }

  // eyeballs
  const irisC = col(o.eyes), irisK = sty ? 1.16 : 1;
  for (const sd of ['L', 'R']) {
    const { c, r } = eyes[sd], tiny = low || far, seg = far ? 6 : tiny ? 10 : lite ? 14 : 24, A2 = far ? [0, 0.3, 0.62, 1.9] : tiny ? [0, 0.3, 0.62, 1.25, 1.9] : lite ? [0, 0.23 * irisK, 0.48 * irisK, 0.56 * irisK, 1.1, 1.95] : [0, 0.12, 0.23 * irisK, 0.24 * irisK, 0.4 * irisK, 0.5 * irisK, 0.55 * irisK, 0.6 * irisK, 0.85, 1.15, 1.5, 1.95], pupil = tiny ? 0.3 : 0.23 * irisK, iris = tiny ? 0.62 : 0.55 * irisK, mk = on(`eye.${sd}`), rs = [], tris = [], tag = [], turn2 = (sd === 'L' ? 1 : -1) * 0.05; // (a hair wall-eyed, as eyes at rest are: dead parallel eyes stare)
    const pt = (a, b, R2 = r) => { const q = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)], x = q[0] * Math.cos(turn2) + q[2] * Math.sin(turn2), z = -q[0] * Math.sin(turn2) + q[2] * Math.cos(turn2), e = mk([c[0] + x * R2, c[1] + q[1] * R2, c[2] + z * R2]); e[3] = x; e[4] = q[1]; e[5] = z; return e; };
    rs.push(pt(0, 0)); for (let i = 1; i < A2.length; i++) for (let k = 0; k < seg; k++) rs.push(pt(A2[i], (k / seg) * 2 * Math.PI)); const id = (i, k) => (i ? 1 + (i - 1) * seg + (k % seg) : 0);
    for (let i = 0; i + 1 < A2.length; i++) for (let k = 0; k < seg; k++) { const mid = (A2[i] + A2[i + 1]) / 2, g = mid < pupil ? 1 : mid < iris * 0.88 ? 2 : mid < iris * 1.02 ? 3 : 0; if (i) { tris.push([id(i, k), id(i + 1, k), id(i + 1, k + 1)], [id(i, k), id(i + 1, k + 1), id(i, k + 1)]); tag.push(g, g); } else { tris.push([0, id(1, k), id(1, k + 1)]); tag.push(g); } }
    if (plan.headless || plan.eyeless) continue;
    const white = o.sclera ? col(o.sclera) : sty ? [0.95, 0.94, 0.92] : [0.88, 0.86, 0.83]; put('eyes', { rows: rs, tris, tag }, [{ rgb: white, material: 'gloss' }, { rgb: [0.015, 0.012, 0.012], material: 'gloss' }, { rgb: irisC, material: 'gloss' }, { rgb: irisC.map((x) => x * 0.45), material: 'gloss' }], { fixed: true });
    if (!real && !far) { const g = { rows: [], tris: [], tag: [] }, n = few ? 5 : 10, a0 = 0.27, b0 = 2.2, rr = (sty ? 0.12 : 0.07), ctr = pt(a0, b0, r * 1.012); g.rows.push(ctr); const nn = [ctr[3], ctr[4], ctr[5]], x1 = norm(cross([0, 1, 0], nn)), y1 = cross(nn, x1); for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI, q = mk([0, 1, 2].map((e) => ctr[e] + (x1[e] * Math.cos(a) + y1[e] * Math.sin(a)) * rr * r)); q[3] = nn[0]; q[4] = nn[1]; q[5] = nn[2]; g.rows.push(q); g.tris.push([0, 1 + k, 1 + ((k + 1) % n)]); g.tag.push(0); } put('eyes', g, { rgb: [1, 1, 1], material: 'glow', glow: 0.6 }, { fixed: true }); }
  }

  // ---- hair, hat, glasses: fitted to this skull
  const m = (x, y, z) => land(x, y, z), marks = { hairline: m(0.25, 7.98, 1.32), temple: m(0.69, 7.72, 0.78), sideburn: m(0.71, 7.05, 0.66), ear: m(0.7, 7.42, 0.42), behind: m(0.72, 6.9, 0.12), nape: m(0, real ? 6.74 : 6.5, -0.2), brow: m(0.3, 7.52, 1.4), chin }, zs = headRows.map((r) => r[2]);
  const headTris = sk0.tris.filter((t) => t.every((i) => { const r = sk0.rows[i]; return r[7] > 3.4 && r[EAR] < 0.02 && !r[CAV] && !(isArm(r) && armAt(r) > 0.25); })).map((t) => t.map((i) => [sk0.rows[i][0], sk0.rows[i][1], sk0.rows[i][2]]));
  const h = { tris: headTris, C: [0, m(0.69, 7.55, 0.5)[1], (Math.min(...zs) + Math.max(...zs)) / 2], H: HH, marks };
  const neckY = joint.get('neck').head[1], hw = (q) => { const r = blank(q), a = sm(neckY - 0.02, chin[1] + 0.25 * HH, q[1]), b = sm(neckY - 0.06, neckY + 0.04, q[1]); r[XW + bx.get('head')] = a; r[XW + bx.get('neck')] = (1 - a) * b; r[XW + bx.get('chest')] = (1 - a) * (1 - b); return r; };
  const spec = HAIR[o.hair.kind], hairPal = { rgb: hairC, material: 'fur', rough: 0.72 }, shine = (r, c) => { const y = (r[1] - h.C[1]) / HH; return c.map((x) => x * (0.88 + 0.22 * sm(-0.3, 0.45, y))); };
  let hatTop = null;
  if (o.hat) {
    const kind = o.hat.kind, C = h.C, eH = (up) => C[1] + up * HH, k = skull(h); h.skull = k; const lineF = marks.hairline[1] - (kind === 'beanie' ? 0.06 : 0.12) * HH * 0.6, lineB = kind === 'beanie' ? marks.behind[1] + 0.14 * HH : marks.ear[1] + 0.1 * HH, pts = [[0, lineF], [1.1, lineF - 0.01 * HH], [1.7, Math.max(lineB, marks.ear[1] + 0.05 * HH)], [Math.PI, lineB - 0.02 * HH]], vol = { cap: 0.085, beanie: 0.1, hard_hat: 0.17, wide_brim: 0.12, bucket: 0.1 }[kind] ?? 0.075;
    void eH; const top2 = (f) => { let q = 0; for (let e = 0; e < 1.3; e += 0.1) q = Math.max(q, f(e)); return q; }, gap = vol * HH, st = { vol, sides: 1, dome: [top2((e) => k.up(1.57, e) * Math.cos(e)) * 1.03 + gap * 0.7, k.up(0, 1.57) + gap, top2((e) => Math.max(k.up(0, e), k.up(3.14, e)) * Math.cos(e)) * 1.03 + gap * 0.7, { wide_brim: 3.4, bucket: 3, beanie: 2.3 }[kind] || 2.6] }, hm = cap(h, st, on('head'), { seg: 36, rings: 10, hemPts: pts, thick: (q, a, u) => { const x = [...q]; if (kind === 'hard_hat' || kind === 'bucket' || kind === 'wide_brim') { const e = vol * HH * 0.75; const rr = Math.hypot(x[0], x[2] - C[2]) || 1; const e2 = e * 0.3 * sm(0.55, 1, u); x[0] += (x[0] / rr) * e2; x[2] += ((x[2] - C[2]) / rr) * e2; if (kind !== 'hard_hat') x[1] += (u < 0.35 ? 0.035 * HH : 0); } else { const e = (kind === 'beanie' ? 0.06 : 0.045) * HH * sm(0.6, 1, u), rr = Math.hypot(x[0], x[2] - C[2]) || 1; x[0] += (x[0] / rr) * e; x[2] += ((x[2] - C[2]) / rr) * e; } return x; } });
    if (!HATS_TALL[kind]) put('hat', hm, { material: kind === 'hard_hat' ? 'plastic' : 'cloth', ...o.hat }, { w: 0.8, lining: true });
    const rimAt = (a) => { const f = Math.abs(a) > Math.PI ? 2 * Math.PI - Math.abs(a) : Math.abs(a), y = (() => { for (let i = 1; i < pts.length; i++) if (f <= pts[i][0]) { const t = (f - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]), q = t * t * (3 - 2 * t); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * q; } return pts.at(-1)[1]; })(), el = Math.asin(Math.max(-0.9, Math.min(0.9, (y - C[1]) / (HH * 0.45)))), rr = Math.max(k.up(a, el) * Math.cos(el), (Math.abs(Math.sin(a) / st.dome[0]) ** st.dome[3] + Math.abs(Math.cos(a) / st.dome[2]) ** st.dome[3] + Math.abs(Math.tan(el) / st.dome[1]) ** st.dome[3]) ** (-1 / st.dome[3])) + 0.02 * HH; return [rr, y]; };
    const brim = (a0, a1, L2, droop, n, closed) => { const g = { rows: [], tris: [], tag: [] }, w = 4, t = 0.022 * HH, mk = on('head'); for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, [rr, y] = rimAt(a), e = closed ? 1 : Math.sqrt(Math.max(0, 1 - ((2 * i) / n - 1) ** 2)); for (let j = 0; j <= w; j++) { const f = j / w, R2 = rr - 0.02 * HH + L2 * HH * e * f, yy = y + (kind === 'hard_hat' ? 0.035 : 0.02) * HH - droop * HH * f * f * (closed ? 1 + (kind === 'wide_brim' ? -1.7 * Math.abs(Math.sin(a)) : 0) : 1 - 0.5 * Math.abs((2 * i) / n - 1)); g.rows.push(mk([Math.sin(a) * R2, yy, C[2] + Math.cos(a) * R2])); } } const W2 = w + 1, up = g.rows.length; for (let i = 0; i < up; i++) { const q = Float64Array.from(g.rows[i]); q[1] -= t; g.rows.push(q); } for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) { const a = i * W2 + j, b = a + W2; g.tris.push([a, a + 1, b + 1], [a, b + 1, b], [up + a, up + b + 1, up + a + 1], [up + a, up + b, up + b + 1]); } for (let i = 0; i < n; i++) { const a = i * W2 + w, b = a + W2; g.tris.push([a, up + a, up + b], [a, up + b, b]); } g.tag = g.tris.map(() => 0); normals(g); return g; };
    const bp = { material: kind === 'hard_hat' ? 'plastic' : 'cloth', ...o.hat, color: o.hat.trim || o.hat.color }; if (kind === 'cap') put('hat', brim(-0.95, 0.95, 0.34, 0.07, 16, false), bp, { w: 0.5 }); if (kind === 'hard_hat') { put('hat', brim(-Math.PI, Math.PI, 0.05, 0.01, 32, true), bp, { w: 0.5 }); put('hat', brim(-0.9, 0.9, 0.2, 0.06, 14, false), bp, { w: 0.4 }); } if (kind === 'wide_brim') put('hat', brim(-Math.PI, Math.PI, 0.42, 0.06, 32, true), bp, { w: 0.6 }); if (kind === 'bucket') put('hat', brim(-Math.PI, Math.PI, 0.2, 0.17, 32, true), bp, { w: 0.6 });
    if (HATS_TALL[kind]) for (const q of lathe(HATS_TALL[kind], { rimAt, HH, C, row: on('head'), brim, seg: low ? 16 : 32 })) put('hat', q.m, { material: 'cloth', ...o.hat, ...(q.look === 'trim' ? { color: o.hat.trim || '#1a1a1d' } : q.look === 'peak' ? { color: '#141416', material: 'gloss' } : q.look === 'badge' ? { color: o.hat.badge || '#d9b45a', material: 'gold' } : {}) }, { w: q.w, min: q.min });
    hatTop = (a, el, sk2) => (C[1] + Math.sin(el) * sk2 > rimAt(a)[1] - 0.03 * HH ? sk2 + 0.03 * HH : Infinity);
  }
  if (spec) {
    const st = { ...spec, ...(o.hair.volume != null ? { vol: spec.vol * (0.4 + 1.2 * o.hair.volume) } : {}), ...(o.hair.length != null && spec.len != null ? { len: 1.5 * o.hair.length, side: Math.max(-0.05, 1.5 * o.hair.length - 0.25) } : {}) };
    if (st.tint) { const cm2 = cap(h, st, hw, { seg: 32, rings: 12, seed: o.seed, cover: hatTop }); put('hair', cm2, { ...hairPal, rgb: mix(skinC, hairC, 0.78) }, { w: 0.6, shade: shine }); } else put('hair', cap(h, st, hw, { seg: low ? 26 : 44, rings: low ? 11 : 18, seed: o.seed, cover: hatTop, cloth: Math.max(o.top ? TOPS[o.top.kind]?.ease || 0 : 0, o.dress ? 0.011 : 0, o.over ? (OVERS[o.over.kind]?.ease || 0) + 0.008 : 0) * S * 1.25 + (o.top?.kind === 'hoodie' ? 0.03 : low ? 0.022 : 0.004) * S }), hairPal, { w: 2, shade: shine, lining: spec.side != null });
    const kz = h.skull, back = (el, x = 0) => { const a = Math.PI + x, R2 = kz.up(a, el); return [Math.sin(a) * Math.cos(el) * R2, h.C[1] + Math.sin(el) * R2, h.C[2] + Math.cos(a) * Math.cos(el) * R2]; };
    const strand = (p0, dir, L2, r0, droop, sway = 0) => { const pts = [], rad = [], n = 9; for (let i = 0; i <= n; i++) { const t = i / n; pts.push([p0[0] + dir[0] * L2 * (0.35 * Math.sqrt(t)) + sway * Math.sin(t * 5) * 0.03 * HH, p0[1] + dir[1] * 0.12 * HH * Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.8) - droop * L2 * t * t ** 0.35, p0[2] + dir[2] * L2 * (0.35 * Math.sqrt(t))]); rad.push(r0 * (0.55 + 1.0 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.62)) * (1 - 0.86 * t ** 3.2)); } return tube(pts, rad, low ? 7 : 12, hw, { squash: 0.8 }); };
    const len2 = o.hair.length != null ? 0.5 + 1.8 * o.hair.length : 1.25; if (st.tail === 'one') put('hair', strand(back(0.75), [0, 1, -0.75], len2 * HH, 0.115 * HH, 0.95), hairPal, { w: 0.8, shade: shine }); if (st.tail === 'two') for (const x of [-1, 1]) put('hair', strand(back(0.1, -x * 0.95), [x * 0.75, 0.5, -0.35], 0.8 * len2 * HH, 0.1 * HH, 0.95), hairPal, { w: 0.6, shade: shine });
    if (st.tail === 'bun') { const c = back(0.85), r0 = 0.19 * HH, g = { rows: [], tris: [], tag: [] }, U = 14, V = 9; c[2] -= 0.07 * HH; c[1] += 0.07 * HH; for (let j = 0; j <= V; j++) for (let i = 0; i < U; i++) { const a = (i / U) * 2 * Math.PI, e = (j / V - 0.5) * Math.PI, rr = r0 * (1 + 0.05 * Math.sin(a * 3 + j * 1.3)); g.rows.push(hw([c[0] + Math.cos(e) * Math.sin(a) * rr, c[1] + Math.sin(e) * rr * 0.85, c[2] + Math.cos(e) * Math.cos(a) * rr])); } for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const a = j * U + i, b = j * U + ((i + 1) % U); g.tris.push([a, b, b + U], [a, b + U, a + U]); } g.tag = g.tris.map(() => 0); normals(g); put('hair', g, hairPal, { w: 0.4, shade: shine }); }
    if (st.crest) { const g = { rows: [], tris: [], tag: [] }, n = 20, hgt = 0.42 * HH; for (let i = 0; i <= n; i++) { const t = i / n, el = 0.75 + t * 2.75, a = el > Math.PI / 2 ? Math.PI : 0, e2 = el > Math.PI / 2 ? Math.PI - el : el, R2 = kz.up(a, e2) || 0.4 * HH, dir = [0, Math.sin(el), Math.cos(el)], hh = hgt * Math.sin(Math.min(1, t * 1.7 + 0.12) * Math.PI * 0.5) * (1 - 0.55 * t) * (1 + 0.1 * (i % 2 ? 1 : -1)); for (const [x, y] of [[-0.065, -0.01], [0.065, -0.01], [0.03, hh / HH], [-0.03, hh / HH]]) g.rows.push(hw([x * HH, h.C[1] + dir[1] * (R2 + y * HH), h.C[2] + dir[2] * (R2 + y * HH)])); } for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4); g.tris.push([a, b, b + 4], [a, b + 4, a + 4]); } g.tris.push([0, 2, 1], [0, 3, 2], [n * 4, n * 4 + 1, n * 4 + 2], [n * 4, n * 4 + 2, n * 4 + 3]); g.tag = g.tris.map(() => 0); normals(g); let f = 0; for (const r of g.rows) f += r[3] * r[0]; if (f < 0) { g.tris = g.tris.map(([a, b, c]) => [a, c, b]); normals(g); } put('hair', g, hairPal, { w: 0.5 }); }
  }
  if (o.glasses) {
    const kind = o.glasses.kind, mk = on('head'), eL = eyes.L, r0 = Math.max(eL.r * 1.75, 0.085 * HH), zf = Math.max(...sk0.rows.filter((r) => Math.abs(Math.abs(r[6]) - 0.31) < 0.2 && Math.abs(r[7] - 7.32) < 0.3).map((r) => r[2])) + 0.012 * HH, gp = { color: o.glasses.color, material: 'plastic', rough: 0.25 }, th = (kind === 'thin' ? 0.007 : 0.014) * HH, sq = kind === 'round' || kind === 'thin' ? 2 : 3.6, wx = kind === 'round' ? 1 : 1.18, hy2 = kind === 'square' ? 0.86 : kind === 'shades' ? 0.9 : 1, dy = -0.012 * HH, n = far ? 8 : few ? 10 : 24;
    const xc = Math.max(Math.abs(eL.c[0]), r0 * wx + 0.03 * HH), ring = (x, k = 1, back2 = 0) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), X = x * xc + Math.sign(c) * Math.abs(c) ** (2 / sq) * r0 * wx * k, Y = eL.c[1] + dy + Math.sign(q) * Math.abs(q) ** (2 / sq) * r0 * hy2 * k; return [X, Y, zf - Math.max(0, Math.abs(X) - 0.08 * HH) ** 2 * (1.1 / HH) - back2]; });
    for (const x of [1, -1]) { put('glasses', tube(ring(x), th, far ? 3 : few ? 4 : 7, mk, { closed: true }), gp, { w: 0.3, min: far ? 48 : few ? 60 : 200 }); const L2 = ring(x, 0.98), ctr = [0, 1, 2].map((e) => L2.reduce((a, q) => a + q[e], 0) / n), g = { rows: [mk([ctr[0], ctr[1], ctr[2] + 0.006 * HH]), ...L2.map(mk)], tris: [], tag: [] }; for (let i = 0; i < n; i++) g.tris.push([0, 1 + i, 1 + ((i + 1) % n)]); g.tag = g.tris.map(() => 0); normals(g); put('lenses', g, kind === 'shades' ? { rgb: [0.03, 0.03, 0.035], material: 'gloss' } : { color: '#dfeaf0', material: 'gloss', opacity: 0.16 }, { fixed: true });
      const out2 = ring(x)[x > 0 ? 0 : n / 2], ea = m(x * 0.74, 7.38, 0.42); put('glasses', tube([out2, [x * Math.max(Math.abs(out2[0]), Math.abs(ea[0]) + 0.012 * HH), out2[1] + 0.02 * HH, out2[2] * 0.8 + ea[2] * 0.2], [ea[0] + x * 0.02 * HH, ea[1] + 0.02 * HH, ea[2]], [ea[0] + x * 0.012 * HH, ea[1] - 0.08 * HH, ea[2] - 0.09 * HH]], th * 0.85, few ? 3 : 5, mk), gp, { w: 0.2, min: few ? 12 : 30 }); }
    const a = ring(1)[n / 2], b = ring(-1)[0]; put('glasses', tube([a, [0, a[1] + 0.03 * HH, zf + 0.008 * HH], b], th, few ? 4 : 6, mk), gp, { w: 0.1, min: 16 });
  }

  for (const q of out) if (q.layer) q.m = dress(q.m, q.layer); // an outer garment hides what it covers of the one under it
  const worn = () => out.filter((q) => q.part === 'skin' || q.layer || q.outside).map((q) => ({ m: q.m, part: q.part + (q.piece || ''), layer: q.part === 'skin' ? 0 : q.layer || q.outside, lining: q.lining })), out3 = (r) => { const k = nearest(r); return k && [k[3], k[4], k[5]]; };
  hideUnder(worn(), out3, 0.031 * S);
  // ---- triangles: fixed parts keep theirs, the rest share the budget by surface and importance
  const fixed = out.filter((q) => q.fixed).reduce((a, q) => a + q.m.tris.length, 0); let left = Math.max(300, o.tris - fixed), todo = out.filter((q) => !q.fixed);
  for (const q of todo) q.need = Math.max(q.min || (few ? 20 : 60), 1) && Math.sqrt(area(q.m)) * q.w; for (;;) { const sum = todo.reduce((a, q) => a + q.need, 0), done = todo.filter((q) => q.m.tris.length <= Math.max(q.min || 0, (left * q.need) / sum)); if (!done.length || done.length === todo.length) { for (const q of todo) q.quota = Math.max(q.min || (few ? 16 : 40), Math.floor((left * q.need) / sum)); break; } for (const q of done) { q.quota = q.m.tris.length; left -= q.quota; } todo = todo.filter((q) => !done.includes(q)); if (!todo.length) break; }
  // open cloth, hats and long hair get an inside: a second skin just under the first, facing in (half the budget each)
  if (far) for (const q of out) if (q.part !== 'over') q.lining = false;
  for (const q of out) { const n = q.lining ? Math.ceil(q.quota / 2) : q.quota; if (!q.fixed && q.m.tris.length > n) q.m = simplify(q.m, n, q.focus, q.hold ?? 12); }
  settle(worn(), out3, { gap: 0.003 * S, edge: 0.031 * S });
  if (far) for (const q of out) if (q.part === 'skin') normals(q.m); // (the fine face's shading on so few triangles reads as bruises)
  if (o.trims) for (const t of trims(o.trims, { out, land, isArm, armAt, joint, S, s, HH, o, low: few, XW, tube, normals, OVERS })) put('trim', t.m, t.pal, { fixed: true });
  for (const q of out) { if (q.lining) { const m = q.m, k = m.rows.length, t = m.tris.length; for (let i = 0; i < k; i++) { const r = Float64Array.from(m.rows[i]); for (let c = 0; c < 3; c++) { r[c] -= r[3 + c] * 0.0015; r[3 + c] *= -1; } m.rows.push(r); } for (let i = 0; i < t; i++) { const [a, b, c] = m.tris[i]; m.tris.push([a + k, c + k, b + k]); m.tag.push(m.tag[i] + 8); } q.pal = [...q.pal, ...Array.from({ length: 8 - q.pal.length }, () => null), ...q.pal.map((p) => ({ ...p, dim: 1 - (1 - (p.dim || 0)) * 0.72 }))]; } }

  // ---- arrays, one part per name; vertices split where the colour changes
  if (body.arm2) for (const q of out.slice()) if (q.part === 'skin' || q.layer) { const m = pick(q.m, (_, k) => q.m.tris[k].every((i) => isArm(q.m.rows[i]) && armAt(q.m.rows[i]) > 0.04)); if (m.tris.length) out.push({ ...q, twin: true, m: { ...m, rows: m.rows.map((r) => { const e = Float64Array.from(r); e.set(body.arm2.at(r[6] > 0 ? 'L' : 'R', [r[0], r[1], r[2]]), 0); e.set(body.arm2.turn(r[6] > 0 ? 'L' : 'R', [r[3], r[4], r[5]]), 3); return e; }) } }); }
  const parts = [], names = [...new Set(out.map((q) => q.part))];
  const boneIx = new Map(bones.map((b, i) => [b.name, i])), boneAt = (n) => boneIx.get(n);
  for (const name of names) {
    const V = [], idx = [], looks = [];
    for (const q of out) if (q.part === name) { const map = new Map(); q.m.tris.forEach((t, k) => { const g = q.pal[q.m.tag[k]] ? q.m.tag[k] : q.m.tag[k] > 7 ? 8 : 0; const A3 = q.m.rows[t[0]], B3 = q.m.rows[t[1]], C3 = q.m.rows[t[2]]; if (len(cross(sub(B3, A3), sub(C3, A3))) < 1e-12) return; for (const i of t) { const kk = i * 16 + g; let v = map.get(kk); if (v == null) { map.set(kk, v = V.length); V.push([q.m.rows[i], q, g]); } idx.push(v); } }); }
    void looks; const n = V.length, part = { name, person: true, positions: new Float32Array(n * 3), normals: new Float32Array(n * 3), colors: new Float32Array(n * 3), indices: Uint32Array.from(idx), look: new Array(n), W: new Float32Array(n * bones.length), morphs: [] };
    V.forEach(([r, q, g], i) => { const pal = q.pal[g]; let c = pal.rgb || col(pal.color); if (pal.dim) c = c.map((x) => x * (1 - pal.dim)); if (q.shade) c = q.shade(r, c, g); part.colors.set(c, i * 3); part.look[i] = pal; const l = Math.hypot(r[3], r[4], r[5]) || 1; for (let e = 0; e < 3; e++) { part.positions[i * 3 + e] = r[e]; part.normals[i * 3 + e] = r[3 + e] / l; } let sum = 0; for (let b = 0; b < B; b++) sum += r[XW + b]; for (let b = 0; b < B; b++) if (r[XW + b] > 1e-4) part.W[i * bones.length + boneAt(q.twin ? body.arm2.name(D.bones[b]) : D.bones[b])] = r[XW + b] / (sum || 1); });
    const geo = (pos) => { const nn = new Float32Array(n * 3), byP = new Map(), rep = V.map(([r]) => { let k = byP.get(r); if (k == null) byP.set(r, k = byP.size); return k; }), acc = new Float64Array(byP.size * 3); for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], u = [0, 1, 2].map((e) => pos[b * 3 + e] - pos[a * 3 + e]), v = [0, 1, 2].map((e) => pos[c * 3 + e] - pos[a * 3 + e]), x = cross(u, v); for (const i of [a, b, c]) for (let e = 0; e < 3; e++) acc[rep[i] * 3 + e] += x[e]; } for (let i = 0; i < n; i++) { const k = rep[i] * 3, l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1; for (let e = 0; e < 3; e++) nn[i * 3 + e] = acc[k + e] / l; } return nn; }; let g0 = null;
    FACE_NAMES.forEach((mn, k) => { const dp = new Float32Array(n * 3); let mx = 0, moved = 0; V.forEach(([r], i) => { const d = Math.hypot(r[XM + k * 3], r[XM + k * 3 + 1], r[XM + k * 3 + 2]); if (d > 2e-5) { moved++; mx = Math.max(mx, d); for (let e = 0; e < 3; e++) dp[i * 3 + e] = r[XM + k * 3 + e]; } }); if (mx < 3e-4) return; g0 ||= geo(part.positions); const g1 = geo(part.positions.map((x, i) => x + dp[i])), dn = g1.map((x, i) => x - g0[i]); part.morphs.push({ name: mn, dp, dn, maxDisp: mx, moved, unreached: 0 }); });
    parts.push(part);
  }
  const look = real ? finishPerson(parts, { eyes, o }) : null;
  return { ...(look ? { look } : {}), parts, bones, o, HH, height: crown, lids: [eyes.L.gain, eyes.R.gain], tris: parts.reduce((a, q) => a + q.indices.length / 3, 0) };
}
export { features };
