// add_skin: hide that changes across a body, for baked exports. Bony plates on the back shrink into scales on the flanks
// and pebbles at the joints; the belly has broad scutes; a muzzle is bare and creased; short hair thins out over a knee.
//
// 1. Zones. Every vertex gets a mix of kinds, a size, a height, creases and a colour, blended from the zones it lies in
//    (back, belly, sides, joints, head, snout, eyes, neck, trunk, limbs, feet, tail, or bones / a place of your own).
// 2. Seeds. Each scale is placed ONE BY ONE on the surface (growSeeds): from a scale, its six neighbours are proposed in
//    rows along fur's combing direction (core/fur.js furFlow), each as large as its own spot asks for, and kept when
//    nothing stands too close. Rows form by themselves and break where the size or the direction changes, as on a real
//    animal. A scale is one kind, one size and one colour, so a border runs between scales and never through them.
// 3. Texels. skinNear finds the scales round a texel in a grid; skinCell says which one is on top, its shade and height.
//    The colour bake (core/bake.js) and the normal map (core/normals.js) ask the same question, so they line up.
// Creases, hair and bare skin are worked out per texel from the same zone mix. No extra triangles.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { hyp3 } from './math.js';
import { lic, vn, clamp1, furShade, furHeight } from './fur.js';
import { surfaceAt, fbm3 } from './sdf.js';

export const SKIN_KINDS = ['plate', 'scale', 'pebble', 'scute', 'hair', 'bare'];
export const SKIN_ZONES = ['back', 'sides', 'belly', 'joints', 'head', 'snout', 'eyes', 'neck', 'trunk', 'limbs', 'feet', 'tail'];
const PROPS = { size: 1, height: 1, wrinkle: 0, contrast: 1, rough: 0, length: 1, metal: 0 };
// per-vertex channels
const C = { size: 0, height: 1, wrinkle: 2, contrast: 3, rough: 4, length: 5, kind: 6, mix: 12, r: 13, g: 14, b: 15, along: 16, up: 17, metal: 18 };
export const CH = 19, HAIR = C.kind + 4;

// ready-made animals: zones in order, a later one over an earlier one. size = multiples of the skin's own size
export const SKIN_PRESETS = {
  dragon: { base: { kind: 'scale' }, shade: 0.3, zones: [{ where: 'limbs', kind: 'scale', size: 0.8 }, { where: 'back', kind: 'plate', size: 2.3, height: 1.3 }, { where: 'belly', on: ['neck', 'trunk', 'tail'], kind: 'scute', size: 2.4 }, { where: 'head', kind: 'pebble', size: 0.75 }, { where: 'snout', kind: 'pebble', size: 0.5 }, { where: 'eyes', kind: 'pebble', size: 0.35, wrinkle: 0.4 }, { where: 'joints', kind: 'pebble', size: 0.45, wrinkle: 0.7 }, { where: 'feet', kind: 'plate', size: 0.8 }] },
  crocodile: { base: { kind: 'pebble', size: 0.9 }, shade: 0.35, zones: [{ where: 'back', kind: 'plate', size: 2.6, height: 1.6 }, { where: 'belly', kind: 'scale', size: 1.4, height: 0.5 }, { where: 'head', kind: 'bare', wrinkle: 0.5 }, { where: 'joints', kind: 'pebble', size: 0.4, wrinkle: 0.8 }, { where: 'tail', on: 'sides', kind: 'plate', size: 1.7 }] },
  snake: { base: { kind: 'scale', size: 1 }, shade: 0.3, zones: [{ where: 'back', kind: 'scale', size: 0.85, height: 1.2 }, { where: 'belly', kind: 'scute', size: 1.8, height: 0.7 }, { where: 'head', kind: 'plate', size: 1.5, height: 0.6 }] },
  lizard: { base: { kind: 'pebble', size: 0.7 }, shade: 0.25, zones: [{ where: 'back', kind: 'pebble', size: 0.9 }, { where: 'belly', kind: 'scale', size: 1.1, height: 0.6 }, { where: 'head', kind: 'plate', size: 1.1 }, { where: 'joints', kind: 'pebble', size: 0.4, wrinkle: 0.7 }, { where: 'tail', kind: 'scale', size: 1 }] },
  fish: { base: { kind: 'scale', size: 1.2, height: 0.6, rough: -0.15 }, shade: 0.4, zones: [{ where: 'belly', kind: 'scale', size: 0.7, height: 0.4 }, { where: 'head', kind: 'bare', wrinkle: 0.1 }, { where: 'tail', kind: 'scale', size: 0.7 }] },
  elephant: { base: { kind: 'bare', wrinkle: 0.6 }, shade: 0.1, zones: [{ where: 'joints', kind: 'bare', wrinkle: 1 }, { where: 'head', kind: 'bare', wrinkle: 0.8 }, { where: 'belly', kind: 'bare', wrinkle: 0.35 }] },
  frog: { base: { kind: 'bare', wrinkle: 0.1, rough: -0.25 }, shade: 0.35, zones: [{ where: 'back', kind: 'pebble', size: 1, height: 0.8 }, { where: 'belly', kind: 'pebble', size: 0.5, height: 0.4 }] },
  cattle: { base: { kind: 'hair' }, shade: 0.15, zones: [{ where: 'neck', kind: 'hair', wrinkle: 0.55 }, { where: 'joints', kind: 'hair', wrinkle: 0.4, length: 0.6 }, { where: 'head', kind: 'hair', length: 0.55 }, { where: 'belly', kind: 'hair', length: 1.3, contrast: 0.7 }, { where: 'eyes', kind: 'bare', wrinkle: 0.8 }, { where: 'snout', kind: 'bare', wrinkle: 0.4, rough: -0.2 }] },
  bare: { base: { kind: 'bare', wrinkle: 0.25 }, shade: 0.1, zones: [{ where: 'joints', kind: 'bare', wrinkle: 0.8 }] },
  hair: { base: { kind: 'hair' }, shade: 0.1, zones: [] }, scales: { base: { kind: 'scale' }, shade: 0.2, zones: [] }, plates: { base: { kind: 'plate' }, shade: 0.2, zones: [] }, pebbles: { base: { kind: 'pebble' }, shade: 0.2, zones: [] },
};
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const SQ3 = Math.sqrt(3);
function rnd(i, s) { let h = Math.imul(i + 1, 374761393) ^ Math.imul(s + 7, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// ---------------------------------------------------------------------------------------------------- the op
const clean = (z, what, parseColor, list) => {
  if (!z || typeof z !== 'object' || Array.isArray(z)) throw new Error(`add_skin.${what} must be an object like {where:'belly', kind:'scute', size:2}`);
  const known = ['where', 'on', 'kind', 'color', 'mix', 'soft', ...Object.keys(PROPS)], odd = Object.keys(z).find((k) => !known.includes(k));
  if (odd) throw new Error(`add_skin.${what}: unknown '${odd}'. Zone fields: ${known.join(', ')}`);
  if (z.kind != null && !SKIN_KINDS.includes(z.kind)) throw new Error(`add_skin.${what}: no kind '${z.kind}'. Kinds: ${SKIN_KINDS.join(', ')}`);
  for (const k of ['size', 'height', 'length', 'contrast']) if (z[k] != null && !(z[k] >= (k === 'size' ? 0.05 : 0) && z[k] <= 20)) throw new Error(`add_skin.${what}.${k} must be a multiple like 0.5 or 2 (got ${z[k]}); the skin's own size is in metres`);
  for (const k of ['wrinkle', 'mix', 'metal']) if (z[k] != null && !(z[k] >= 0 && z[k] <= 1)) throw new Error(`add_skin.${what}.${k} must be 0..1 (got ${z[k]})`);
  if (z.rough != null && !(z.rough >= -1 && z.rough <= 1)) throw new Error(`add_skin.${what}.rough is added to the material's own: -1..1 (got ${z.rough})`);
  if (z.color != null) parseColor(z.color);
  if (list && z.where == null) throw new Error(`add_skin.${what} needs where: ${SKIN_ZONES.join(', ')}, a bone or pattern ('leg*'), or {at:[x,y,z], radius}`);
};
export const makeSkinOps = (parseColor, { resolvePoint, MATERIAL_PRESETS }) => ({
  add_skin: {
    group: 'materials',
    summary: "Skin that changes across a body: bony plates on the back, scales on the flanks, broad scutes under the belly, pebbles and creases at the joints, a bare muzzle, short hair. Every scale is placed on its own, sized by where it sits. Makes a material: use material:'<name>' on the flesh. Turns on settings.textures 'bake', where it shows.",
    params: {
      name: { type: 'string', required: true, desc: "Material name to use on shapes and solids (material:'hide'). The same name as an earlier material puts this skin on everything that already uses it." },
      kind: { type: 'enum', enum: Object.keys(SKIN_PRESETS), required: true, desc: 'The animal to start from (dragon, crocodile, snake, lizard, fish, elephant, frog, cattle), or one kind all over (bare, hair, scales, plates, pebbles).' },
      size: { type: 'number', desc: 'Width of an ordinary scale in metres (default: the body / 70). Zones multiply it.' },
      zones: { type: 'array', desc: "Your own zones, laid over the animal's: [{where:'neck', kind:'plate', size:3, height:1.5}, {where:'belly', on:'tail', color:'#e8d8b0'}]. where: " + SKIN_ZONES.join(' | ') + ", a bone name or pattern ('leg*'), {at:[x,y,z] or 'bone.tail', radius}, or a list of these. on: only there as well. kind: " + SKIN_KINDS.join(' | ') + '. size, height, length (hair), contrast: multiples. wrinkle 0..1. rough: added to the material. metal 0..1: gilded scales. color + mix 0..1 (default 0.8). soft: how gradual the border is (default 1).' },
      height: { type: 'number', desc: 'Relief of the scales as a multiple (default 1; 2 = rugged, 0.4 = sleek).' },
      wrinkle: { type: 'number', desc: 'Creases across the body, added everywhere, 0..1 (default 0).' },
      contrast: { type: 'number', desc: 'How strongly scales, creases and hair shade the colour (default 1).' },
      shade: { type: 'number', desc: 'Countershading 0..1: darker back, paler belly (default by animal, 0.1 to 0.4).' },
      mottle: { type: 'any', desc: "Natural patches of another colour: {color:'#3a2a1a', amount: 0.4, size: 0.2 (metres)}." },
      snap: { type: 'number', desc: 'Markings follow the scales: each scale takes one colour, 0..1 (default 0.85; 0 = paint runs across the scales).' },
      irregular: { type: 'number', desc: 'How uneven the rows are, 0..1 (default 0.5; 0 = neat rows).' },
      on: { type: 'any', desc: "What to dress now: 'hide' = all flesh here so far but eyes, teeth, horns, claws, hoofs and tongue; or ids and patterns of shapes and solids ['trunk', 'leg*']. Colours stay. Flesh added later: material:'<name>'." },
      base: { type: 'string', desc: 'Material to start from for shine (default skin).' },
      rough: { type: 'number', desc: 'Roughness 0..1 of the material (wet 0.25, dry hide 0.7).' }, metal: { type: 'number', desc: 'Metalness 0..1 (a gold dragon 0.6).' },
    },
    example: { op: 'add_skin', name: 'hide', kind: 'dragon', on: 'hide', size: 0.025, zones: [{ where: 'belly', color: '#d8c090' }, { where: 'neck', on: 'back', kind: 'plate', size: 3 }], mottle: { color: '#2c3a22', amount: 0.35, size: 0.25 } },
    apply(state, p) {
      if (MATERIAL_PRESETS[p.name]) throw new Error(`'${p.name}' is a preset name; pick another name, like '${p.name}_hide'`);
      if (p.base != null && !MATERIAL_PRESETS[p.base] && !state.materials?.[p.base]) throw new Error(`add_skin.base: no material '${p.base}'`);
      if (p.size != null && !(p.size > 0 && p.size < 100)) throw new Error('add_skin.size is the width of a scale in metres, over 0');
      for (const k of ['wrinkle', 'shade', 'snap', 'irregular', 'rough', 'metal']) if (p[k] != null && !(p[k] >= 0 && p[k] <= 1)) throw new Error(`add_skin.${k} must be 0..1 (got ${p[k]})`);
      for (const k of ['height', 'contrast']) if (p[k] != null && !(p[k] >= 0 && p[k] <= 10)) throw new Error(`add_skin.${k} is a multiple, 0..10 (got ${p[k]})`);
      if (p.mottle != null) { if (!p.mottle.color) throw new Error("add_skin.mottle needs a color: {color:'#3a2a1a', amount:0.4, size:0.2}"); parseColor(p.mottle.color); if (p.mottle.amount != null && !(p.mottle.amount >= 0 && p.mottle.amount <= 1)) throw new Error('add_skin.mottle.amount must be 0..1'); if (p.mottle.size != null && !(p.mottle.size > 0)) throw new Error('add_skin.mottle.size must be over 0 (metres)'); }
      const own = (p.zones || []).map((z, i) => {
        clean(z, `zones[${i}]`, parseColor, true); const o = { ...z };
        for (const f of ['where', 'on']) { if (z[f] == null) continue; o[f] = (Array.isArray(z[f]) ? z[f] : [z[f]]).map((w) => {
          if (w && typeof w === 'object') { if (w.at == null || !(w.radius > 0)) throw new Error(`add_skin.zones[${i}].${f}: a place needs at and radius: {at:[0,1,0.5], radius:0.2}`); return { at: resolvePoint(state, w.at), radius: w.radius }; }
          if (SKIN_ZONES.includes(w)) return w;
          const re = glob(w); if (!state.bones.some((b) => re.test(b.name))) throw new Error(`add_skin.zones[${i}].${f}: '${w}' is not a zone (${SKIN_ZONES.join(', ')}) and matches no bone. Bones look like: ${state.bones.slice(0, 12).map((b) => b.name).join(', ')}`);
          return w; }); }
        return o; });
      state.materials ||= {}; const was = state.materials[p.name], from = p.base || (was?.base ?? 'skin');
      const m = { base: from }; for (const k of ['rough', 'metal']) if (p[k] ?? was?.[k] != null) m[k] = p[k] ?? was[k];
      if (was?.opacity != null) m.opacity = was.opacity; if (was?.density != null) m.density = was.density;
      for (const k of ['fur', 'feathers', 'scales']) m[k] = false; // (a skin does its own)
      m.skin = Object.fromEntries(['kind', 'size', 'height', 'wrinkle', 'contrast', 'shade', 'mottle', 'snap', 'irregular'].filter((k) => p[k] != null).map((k) => [k, p[k]])); if (own.length) m.skin.zones = own;
      state.materials[p.name] = m;
      let dressed = null;
      if (p.on != null) {
        const list = Array.isArray(p.on) ? p.on : [p.on], named = (re) => [...state.shapes.filter((s) => re.test(s.id)), ...state.solids.filter((s) => re.test(s.name))]; dressed = new Set();
        for (const w of list) { const l = w === 'hide' || w === 'all' ? hideShapes(state) : named(glob(w)); if (!l.length) throw new Error(`add_skin.on: ${w === 'hide' || w === 'all' ? 'there is no flesh yet; add_skin after it, or give new shapes material:\'' + p.name + '\'' : `no shape or solid matches '${w}'`}`); l.forEach((s) => dressed.add(s)); }
        for (const s of dressed) s.material = p.name;
      }
      const turned = state.settings.textures !== 'bake'; if (turned) state.settings.textures = 'bake';
      return { material: p.name, ...(dressed ? { dressed: dressed.size } : {}), ...(was ? { replaces: 'the earlier material of that name, wherever it is used' } : {}), ...(turned ? { note: "settings.textures is now 'bake' (the skin only shows there)" } : {}) };
    },
  },
});
// the flesh that is hide: not eyes, teeth, horns, claws, nor what has a material of its own kind
const COATS = [undefined, null, 'flesh', 'skin', 'fur', 'hair', 'leather', 'scaly', 'plumage', 'matte'], NOT_HIDE = /eye|iris|pupil|lash|tooth|teeth|fang|tusk|horn|antler|claw|nail|hoof|beak|tongue|mouth|gum|spike/i;
export const hideShapes = (state) => state.shapes.filter((s) => (s.mode || 'add') !== 'subtract' && s.mode !== 'intersect' && COATS.includes(s.material) && !NOT_HIDE.test(s.id) && !NOT_HIDE.test(s.group || ''));
const glob = (s) => new RegExp('^(?:.*[_:])?' + String(s).split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');

// a skin carried into another model (include): its metres and places follow. at(point) -> world point there
export const moveSkin = (s, k, at) => ({ ...s, ...(s.size ? { size: s.size * k } : {}), ...(s.mottle?.size ? { mottle: { ...s.mottle, size: s.mottle.size * k } } : {}), ...(s.zones ? { zones: s.zones.map((z) => { const o = { ...z }; for (const f of ['where', 'on']) if (o[f]) o[f] = o[f].map((w) => (typeof w === 'object' ? { at: at(w.at), radius: w.radius * k } : w)); return o; }) } : {}) });

// What check says about skins: P(severity, code, text, fix op, extra). parts: the built flesh and solids (not webs)
export function skinProblems(P, state, parts, table, { parseColor, furFlow, isNose }) {
  const worn = new Set(parts.flatMap((p) => [...new Set(p.mats || [])])), mine = Object.entries(state.materials || {}).filter(([, m]) => m.skin); if (!mine.length) return;
  const used = table.map((m, i) => (m.skin && worn.has(i) ? i : -1)).filter((i) => i >= 0);
  if (!used.length) { P('warn', 'skin-unused', `The skin ${mine.map(([n]) => `'${n}'`).join(', ')} (add_skin) is on nothing. Give the flesh material:'${mine[0][0]}', run add_skin again with on:'hide', or use the fix.`, { op: 'assign_material', ids: hideShapes(state).map((s) => s.id), material: mine[0][0] }); return; }
  if (state.settings.textures !== 'bake') { P('warn', 'skin-unbaked', "add_skin only shows in a baked export, and settings.textures is not 'bake': the export has plain colours.", { op: 'settings', textures: 'bake' }); return; }
  const all0 = parts.map((p) => ({ ...p })), src = all0.filter((p) => p.mats?.some((m) => table[m].skin)), lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; let area = 0;
  for (const p of src) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
  for (const { positions: A, indices: I } of parts) for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], e = [0, 1, 2].map((k) => A[b + k] - A[a + k]), f = [0, 1, 2].map((k) => A[c + k] - A[a + k]); area += 0.5 * hyp3(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]); }
  const S = state.settings.textureSize || 1024, least = (5.2 * Math.sqrt(area / 0.62)) / S, body = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const F = skinFields(state.bones, all0, table, furFlow(state.bones, all0, { isNose }), { parseColor, bodySize: body });
  for (const i of used) { const D = F.defs[i], n = table[i].name, scaled = D.base.k < 3 || D.zones.some((z) => z.k != null && z.k < 3); let small = 0, all = 0;
    for (const p of src) for (let v = 0; v < p.mats.length; v++) if (p.mats[v] === i && p.sk[v * CH + C.kind] + p.sk[v * CH + C.kind + 1] + p.sk[v * CH + C.kind + 2] > 0.5) { all++; if (p.sk[v * CH] < least) small++; }
    if (scaled && all && small > 0.4 * all) { const to = [2048, 4096].find((x) => x > S && x >= (S * least) / D.size); P('warn', 'skin-fine', `Most scales of '${n}' are smaller than a ${S} px texture can draw on this model (under ${Math.round(least * 1000)} mm), so they come out larger than asked. Use a larger texture or size ${Math.round(least * 1300) / 1000} or more.`, to ? { op: 'settings', textureSize: to } : null); }
    const none = D.zones.filter((z, k) => z.own && !(F.hits[i][k] > 0)).map((z) => z.name); if (none.length) P('warn', 'skin-zone', `'${n}' has zones that cover nothing: ${none.join(', ')}. head, neck, tail, limbs and feet go by bone names, back and belly by the way a bone runs. Name the bones instead (where:'spine*'), or a place: {at:[x,y,z], radius}.`); }
}

// ---------------------------------------------------------------------------------------------------- zones
const CLASS = [['head', /head|skull|jaw|snout|muzzle|face|cheek|brow|beak|lid/i], ['neck', /neck/i], ['tail', /tail/i], ['feet', /foot|feet|paw|hoof|toe|ankle|hand|claw|finger|thumb/i], ['limbs', /leg|arm|thigh|shin|calf|knee|elbow|shoulder|hock|limb|wing|clav/i]];
const LOOSE_BONE = /dewlap|wattle|crop|sac\b|ear|fin\b|frill|barbel|whisker|tongue|udder|mane|tassel/i; // (hangs off the body: no back or belly of its own)
const classOf = (n) => CLASS.find(([, re]) => re.test(n))?.[0] ?? 'trunk';

// Sets p.sk (CH numbers a vertex) on every part that wears a skin. flow: what furFlow returned (parts have .flow).
// table: the export's material table. -> [{material, def}] by table index, and what the zones matched
export function skinFields(bones, parts, table, flow, { parseColor, bodySize }) {
  const defs = table.map((m) => (m.skin ? prepare(m.skin, parseColor, bodySize) : null));
  const reach = flow.path, X = bones.map((b, i) => {
    const s = flow.sign[i] || 1, L = hyp3(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]) || 1e-9, d = [0, 1, 2].map((k) => (s * (b.tail[k] - b.head[k])) / L), from = s > 0 ? b.head : b.tail, mid = Math.abs(b.head[0] + b.tail[0]) < 0.04 * bodySize && Math.abs(d[0]) < 0.5;
    let up = mid ? [0, -d[2], d[1]] : [0.75 * Math.sign(b.head[0] + b.tail[0]), 0.6, 0]; const k = up[0] * d[0] + up[1] * d[1] + up[2] * d[2]; up = up.map((v, a) => v - k * d[a]); let l = hyp3(...up); if (l < 0.1) { up = [0, 1, 0]; l = 1; }
    return { d, from, L, up: up.map((v) => v / l), s0: Math.min(reach.dH[i], reach.dT[i]), cls: classOf(b.name), loose: LOOSE_BONE.test(b.name) && classOf(b.name) === 'trunk' };
  });
  const parent = bones.map((b) => bones.findIndex((x) => x.name === b.parent)), idx = new Map(bones.map((b, i) => [b.name, i]));
  const back = X[idx.get(flow.noseBone)]?.d, eyes = eyeBalls(parts), hits = defs.map((d) => (d ? new Float64Array(d.zones.length) : null));
  for (const p of parts) {
    const used = p.mats ? [...new Set(p.mats)].filter((m) => defs[m]) : []; if (!used.length || !p.positions.length) continue;
    const n = p.positions.length / 3, A = new Float32Array(n * CH), X3 = new Float32Array(n * 3), P = p.positions, N = p.normals, count = new Map(); for (const m of p.mats) if (defs[m]) count.set(m, (count.get(m) || 0) + 1);
    const main = [...count].sort((a, b) => b[1] - a[1])[0][0], one = p.joints ? null : idx.get(p.bone) ?? 0, w = {}, J = new Int32Array(4), W = new Float64Array(4);
    p.skMain = main;
    for (let i = 0; i < n; i++) {
      const mi = defs[p.mats[i]] ? p.mats[i] : main, D = defs[mi], q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
      for (let k = 0; k < 4; k++) { J[k] = one ?? p.joints[i * 4 + k]; W[k] = one != null ? (k ? 0 : 1) : p.weights[i * 4 + k]; }
      for (const z of ['head', 'neck', 'trunk', 'limbs', 'feet', 'tail']) w[z] = 0;
      let up = 0, along = 0, joint = 0;
      for (let k = 0; k < 4; k++) { if (!(W[k] > 0)) continue; const x = X[J[k]], e = [q[0] - x.from[0], q[1] - x.from[1], q[2] - x.from[2]], t = e[0] * x.d[0] + e[1] * x.d[1] + e[2] * x.d[2], r = e.map((v, a) => v - t * x.d[a]), l = hyp3(...r) || 1; 
        w[x.cls] += W[k]; if (x.cls === 'feet') w.limbs += W[k];
        if (!x.loose) up += W[k] * ((0.65 / l) * (r[0] * x.up[0] + r[1] * x.up[1] + r[2] * x.up[2]) + 0.35 * (N[i * 3] * x.up[0] + N[i * 3 + 1] * x.up[1] + N[i * 3 + 2] * x.up[2]));
        for (let a = 0; a < 3; a++) X3[i * 3 + a] += W[k] * x.d[a];
        along += W[k] * ((Number.isFinite(x.s0) ? x.s0 : 0) + Math.max(-0.5 * x.L, Math.min(1.5 * x.L, t)));
        for (let j = k + 1; j < 4; j++) if (W[j] > 0 && (parent[J[k]] === J[j] || parent[J[j]] === J[k])) { const limb = ['limbs', 'feet'].includes(x.cls) && ['limbs', 'feet'].includes(X[J[j]].cls); joint += 4.4 * W[k] * W[j] * (limb ? 1 : ['trunk', 'neck'].includes(x.cls) ? 0.3 : 0.15); } }
      { const off = Math.max(0, 1 - w.limbs); w.back = ss(0.08, 0.7, up) * off; w.belly = ss(0.25, 0.7, -up) * off; w.sides = Math.max(0, off - w.back - w.belly); } w.joints = Math.min(1, joint);
      if (flow.nose) { const e = [q[0] - flow.nose[0], q[1] - flow.nose[1], q[2] - flow.nose[2]], h = back ? Math.min(0, e[0] * back[0] + e[1] * back[1] + e[2] * back[2]) : 0; w.snout = 1 - ss(0.3, 0.62, hyp3(e[0] - h * (back?.[0] || 0), e[1] - h * (back?.[1] || 0), e[2] - h * (back?.[2] || 0)) / (flow.headRadius || 1)); if (h < 0) w.snout *= Math.min(1, 2 * w.head); } else w.snout = 0; // (all that lies ahead of the nose counts)
      w.eyes = 0; for (const e of eyes) w.eyes = Math.max(w.eyes, 1 - ss(1.25, 2.3, hyp3(q[0] - e[0], q[1] - e[1], q[2] - e[2]) / e[3]));
      const o = i * CH, B = D.base; for (const k in PROPS) A[o + C[k]] = B[k]; A[o + C.kind + B.k] = 1; A[o + C.along] = along; A[o + C.up] = up;
      D.zones.forEach((z, zi) => {
        const at = (list) => { let m = 0; for (const s of list) m = Math.max(m, typeof s === 'string' ? w[s] : s.re ? s.re.reduce((a, on, b) => a + (on ? boneShare(J, W, b) : 0), 0) : 1 - ss(0.75, 1.1, hyp3(q[0] - s.at[0], q[1] - s.at[1], q[2] - s.at[2]) / s.radius)); return m; };
        let t = Math.min(1, at(z.where(bones))); if (z.on) t *= Math.min(1, at(z.on(bones))); if (z.soft !== 1) t = z.soft <= 0.01 ? +(t > 0.5) : Math.max(0, Math.min(1, 0.5 + (t - 0.5) / z.soft));
        if (!(t > 0.001)) return; hits[mi][zi] += t;
        for (const k in PROPS) if (z[k] != null) A[o + C[k]] += ((k === 'size' ? z.size * D.size : z[k] * (D.mul[k] ?? 1)) - A[o + C[k]]) * t;
        if (z.k != null) for (let k = 0; k < 6; k++) A[o + C.kind + k] += ((k === z.k ? 1 : 0) - A[o + C.kind + k]) * t;
        if (z.rgb) { const m0 = A[o + C.mix], m1 = z.mix * t, m = m0 + m1 - m0 * m1; for (let k = 0; k < 3; k++) A[o + C.r + k] = m > 0 ? (A[o + C.r + k] * m0 * (1 - m1) + z.rgb[k] * m1) / m : 0; A[o + C.mix] = m; }
      });
      A[o + C.wrinkle] = Math.min(1, A[o + C.wrinkle] + D.wrinkle);
    }
    smooth(p, A, X3); p.sk = A;
  }
  return { defs, hits };
}
// neighbouring vertices averaged (the mesh is triangle soup: corners at one place count as one): the zone mix a little,
// the distance along the body a lot, or the belly plates would wobble with every triangle
// (X3: which way the distance grows. A neighbour's distance is carried over to this point first: a plain average would push it to
// the side where the mesh has more corners, and every seam would zigzag)
function smooth(p, A, X3) {
  const n = p.positions.length / 3, P = p.positions, at = new Map(), id = new Int32Array(n); for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`; let j = at.get(k); if (j == null) at.set(k, (j = at.size)); id[i] = j; }
  const m = at.size, V = new Float64Array(m * CH), cnt = new Float64Array(m), I = p.indices; for (let i = 0; i < n; i++) { cnt[id[i]]++; for (let k = 0; k < CH; k++) V[id[i] * CH + k] += A[i * CH + k]; } for (let j = 0; j < m; j++) for (let k = 0; k < CH; k++) V[j * CH + k] /= cnt[j];
  const pass = (chs) => { const T = new Float64Array(m * chs.length), W = new Float64Array(m); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = id[I[t + e]], b = id[I[t + ((e + 1) % 3)]]; if (a === b) continue; W[a]++; W[b]++; chs.forEach((c, x) => { T[a * chs.length + x] += V[b * CH + c]; T[b * chs.length + x] += V[a * CH + c]; }); } for (let j = 0; j < m; j++) if (W[j]) chs.forEach((c, x) => { V[j * CH + c] = 0.35 * V[j * CH + c] + (0.65 * T[j * chs.length + x]) / W[j]; }); };
  const all = Array.from({ length: CH }, (_, k) => k); for (let i = 0; i < 4; i++) pass(all); 
  { const Q = new Float64Array(m * 3), D = new Float64Array(m * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { Q[id[i] * 3 + k] = P[i * 3 + k]; D[id[i] * 3 + k] += X3[i * 3 + k] / cnt[id[i]]; }
    const E = []; for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = id[I[t + e]], b = id[I[t + ((e + 1) % 3)]]; if (a !== b) E.push(a, b, 0.5 * ((D[a * 3] + D[b * 3]) * (Q[b * 3] - Q[a * 3]) + (D[a * 3 + 1] + D[b * 3 + 1]) * (Q[b * 3 + 1] - Q[a * 3 + 1]) + (D[a * 3 + 2] + D[b * 3 + 2]) * (Q[b * 3 + 2] - Q[a * 3 + 2]))); }
    const T = new Float64Array(m), W = new Float64Array(m); for (let i = 0; i < 36; i++) { T.fill(0); W.fill(0); for (let e = 0; e < E.length; e += 3) { const a = E[e], b = E[e + 1], s = E[e + 2], va = V[a * CH + C.along], vb = V[b * CH + C.along]; T[a] += vb - s; T[b] += va + s; W[a]++; W[b]++; } for (let j = 0; j < m; j++) if (W[j]) V[j * CH + C.along] = 0.35 * V[j * CH + C.along] + (0.65 * T[j]) / W[j]; } }
  for (let i = 0; i < 8; i++) pass([C.up, C.kind + 3]);
  for (let i = 0; i < n; i++) for (let k = 0; k < CH; k++) A[i * CH + k] = V[id[i] * CH + k];
}
const boneShare = (J, W, b) => { let s = 0; for (let k = 0; k < 4; k++) if (J[k] === b) s += W[k]; return s; };
function eyeBalls(parts) { // [x, y, z, radius] of what is called an eye
  const out = [], take = (lo, hi) => { const r = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2; out.push([0, 1, 2].map((k) => (lo[k] + hi[k]) / 2).concat(r)); }, EYE = /(^|_|:)eye(ball)?s?\d*([._]|$)/i;
  for (const p of parts) {
    if (p.sdf) { for (const s of p.sdf.shapes) if (s.aabb && (s.mode || 'add') === 'add' && EYE.test(s.id || '') && ['sphere', 'ellipsoid'].includes(s.kind)) take(s.aabb[0], s.aabb[1]); }
    else if (p.pieces && !EYE.test(p.name || '')) { // merged by bone (settings.mergeByMaterial): the eyes are pieces of the head, a pair often one piece
      for (const q of p.pieces) if (EYE.test(q.name || '')) for (const side of [1, -1]) { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; let n = 0; for (let i = q.v0; i < q.v0 + q.nv; i++) if (p.positions[i * 3] * side > 0) { n++; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i * 3 + k]); hi[k] = Math.max(hi[k], p.positions[i * 3 + k]); } } if (n > 3) take(lo, hi); } }
    else if (EYE.test(p.name || '')) { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); } take(lo, hi); }
  }
  return out;
}
function prepare(s, parseColor, body) {
  const P = SKIN_PRESETS[s.kind], size = s.size ?? body / 70, mul = { height: s.height ?? 1, contrast: s.contrast ?? 1 };
  const pick = (list) => { let got = null; return (bones) => (got ||= list.map((w) => (typeof w === 'string' && !SKIN_ZONES.includes(w) ? { re: bones.map((b) => glob(w).test(b.name)) } : w))); }, arr = (x) => (Array.isArray(x) ? x : [x]);
  const zones = [...P.zones, ...(s.zones || [])].map((z) => ({ ...z, name: [].concat(z.where).map((w) => (typeof w === 'string' ? w : 'a place')).join('+') + (z.on ? ` on ${[].concat(z.on).join('+')}` : ''), own: !P.zones.includes(z), where: pick(arr(z.where)), on: z.on ? pick(arr(z.on)) : null, k: z.kind ? SKIN_KINDS.indexOf(z.kind) : null, soft: z.soft ?? 1, rgb: z.color != null ? parseColor(z.color).slice(0, 3) : null, mix: z.mix ?? 0.8, ...(z.kind && z.size == null ? { size: P.base.size ?? 1 } : {}) }));
  const b = P.base, base = { k: SKIN_KINDS.indexOf(b.kind) }; for (const k in PROPS) base[k] = (b[k] ?? PROPS[k]) * (k === 'size' ? size : mul[k] ?? 1);
  return { size, scute: ([...zones].reverse().find((z) => z.k === 3)?.size ?? 2) * size, mul, base, zones, wrinkle: s.wrinkle ?? 0, shade: s.shade ?? P.shade ?? 0, snap: s.snap ?? 0.85, irregular: s.irregular ?? 0.5, mottle: s.mottle ? { rgb: parseColor(s.mottle.color).slice(0, 3), amount: s.mottle.amount ?? 0.4, size: s.mottle.size ?? size * 9 } : null };
}

// ---------------------------------------------------------------------------------------------------- colour
// a point's own colour through its zone colour, the countershading and the mottling
function dye(c, z, at, up, D) { // c: rgb in place; z(k): zone channel
  const m = z(C.mix); if (m > 0) for (let k = 0; k < 3; k++) c[k] += (z(C.r + k) - c[k]) * m;
  if (D.mottle) { const f = 1 / D.mottle.size, v = 0.62 * vn(at[0] * f + 3.1, at[1] * f + 7.7, at[2] * f) + 0.38 * vn(at[0] * f * 2.7, at[1] * f * 2.7 + 5, at[2] * f * 2.7 + 9), t = ss(0.62 - 0.3 * D.mottle.amount, 0.7 - 0.26 * D.mottle.amount, v) * Math.min(1, D.mottle.amount * 2); for (let k = 0; k < 3; k++) c[k] += (D.mottle.rgb[k] - c[k]) * t; }
  if (D.shade) { const s = D.shade * (up > 0 ? -0.55 * up : -0.6 * up); for (let k = 0; k < 3; k++) c[k] = Math.max(0, Math.min(1, c[k] * (1 + s))); }
}

// ---------------------------------------------------------------------------------------------------- seeds
const MAX_SEEDS = 140000, TILE = 3.5; // (a shingle is this many half-lengths long: three rows deep)
const SHAPE = [[1.12, 1], [1, 0.95], [1, 1]]; // half-length, half-width per kind, x the half size
const LOOSE = [0.16, 0.07, 0.26];

// Scales placed over the parts' skin, largest first. texel: metres a texel covers (nothing is made too small to draw).
// -> typed arrays + the grid the bakes look them up in
export function growSeeds(parts, F, { texel, matIndexOf = null }) {
  const src = parts.filter((p) => p.sk), nt = src.reduce((a, p) => a + p.indices.length / 3, 0); if (!nt) return null;
  const pos = new Float32Array(nt * 9), T = [], cum = new Float64Array(nt); let t0 = 0, area = 0, want = 0, floored = 0;
  const minHalf = 2.6 * texel; src.forEach((p, i) => { p.skId = i + 1; }); // (a scale colours its own part only: two lips that touch keep their own)
  for (const p of src) for (let t = 0; t < p.indices.length; t += 3, t0++) {
    const v = [p.indices[t], p.indices[t + 1], p.indices[t + 2]]; for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) pos[t0 * 9 + c * 3 + k] = p.positions[v[c] * 3 + k];
    const a = pos.subarray(t0 * 9, t0 * 9 + 9), e = [a[3] - a[0], a[4] - a[1], a[5] - a[2]], f = [a[6] - a[0], a[7] - a[1], a[8] - a[2]], ar = 0.5 * hyp3(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
    let s = 0, k = 0; for (const i of v) { s += p.sk[i * CH] / 3; k += (p.sk[i * CH + C.kind] + p.sk[i * CH + C.kind + 1] + p.sk[i * CH + C.kind + 2]) / 3; }
    if (k > 0.3) { area += ar; if (s / 2 < minHalf) floored += ar; want += ar / (2 * SQ3 * Math.max(minHalf, s / 2) ** 2); }
    T.push([p, v, s, k]); cum[t0] = ar;
  }
  if (!(want > 0)) return { n: 0, area, floored: 0, grow: 1 };
  const grow = want > MAX_SEEDS ? Math.sqrt(want / MAX_SEEDS) : 1; // (too many to hold: all of them larger)
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const bvh = new MeshBVH(geo, { indirect: true }), vq = new THREE.Vector3(), hit = {};
  // the skin at a point of triangle t: everything a scale needs to know
  const bary = new Float64Array(3), z = (p, v, k) => bary[0] * p.sk[v[0] * CH + k] + bary[1] * p.sk[v[1] * CH + k] + bary[2] * p.sk[v[2] * CH + k], mixv = (A, v, k) => bary[0] * A[v[0] * 3 + k] + bary[1] * A[v[1] * 3 + k] + bary[2] * A[v[2] * 3 + k];
  const setBary = (t, q) => { const a = t * 9, e = [0, 1, 2].map((k) => pos[a + 3 + k] - pos[a + k]), f = [0, 1, 2].map((k) => pos[a + 6 + k] - pos[a + k]), g = [q[0] - pos[a], q[1] - pos[a + 1], q[2] - pos[a + 2]], ee = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, ff = f[0] ** 2 + f[1] ** 2 + f[2] ** 2, ef = e[0] * f[0] + e[1] * f[1] + e[2] * f[2], ge = g[0] * e[0] + g[1] * e[1] + g[2] * e[2], gf = g[0] * f[0] + g[1] * f[1] + g[2] * f[2], D = ee * ff - ef * ef; if (Math.abs(D) < 1e-24) { bary[0] = 1; bary[1] = bary[2] = 0; return; } bary[1] = Math.max(0, Math.min(1, (ff * ge - ef * gf) / D)); bary[2] = Math.max(0, Math.min(1 - bary[1], (ee * gf - ef * ge) / D)); bary[0] = 1 - bary[1] - bary[2]; };
  const half = (p, v) => Math.max(minHalf, z(p, v, 0) / 2) * grow;
  const S = []; // {x,y,z, nx.., fx.., sx.., a, b, kind, h, t}
  const levels = new Map(), lev = (r) => Math.floor(Math.log2(r) * 1.0), key = (x, y, w) => (x + 1048576) * 4398046511104 + (y + 1048576) * 2097152 + (w + 1048576);
  const clear = (q, n, a, b, r) => {
    for (const [L, g] of levels) { const R = 0.86 * (r + g.max), x0 = Math.floor((q[0] - R) / g.c), x1 = Math.floor((q[0] + R) / g.c), y0 = Math.floor((q[1] - R) / g.c), y1 = Math.floor((q[1] + R) / g.c), z0 = Math.floor((q[2] - R) / g.c), z1 = Math.floor((q[2] + R) / g.c);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let w = z0; w <= z1; w++) { const l = g.m.get(key(x, y, w)); if (!l) continue; for (const i of l) { const s = S[i], ex = q[0] - s.x, ey = q[1] - s.y, ez = q[2] - s.z; if (n[0] * s.nx + n[1] * s.ny + n[2] * s.nz < 0.1) continue; const al = (ex * s.fx + ey * s.fy + ez * s.fz) / (a + s.a), ac = (ex * s.sx + ey * s.sy + ez * s.sz) / (b + s.b), up = (ex * s.nx + ey * s.ny + ez * s.nz) / (a + s.a); if (al * al + ac * ac + up * up < 0.66) return false; } } }
    return true;
  };
  const tryAt = (t, q) => {
    const [p, v] = T[t]; setBary(t, q); let k = 0, best = -1; const id = S.length; for (let j = 0; j < 3; j++) { const w = z(p, v, C.kind + j); k += w; const g = w * (0.8 + 0.4 * rnd(id, 20 + j)); if (g > best) { best = g; bk = j; } }
    const g8 = 1 / (5 * Math.max(minHalf, z(p, v, 0) / 2)); if (k < 0.5 + 0.3 * (rnd(id, 9) - 0.5) + 0.7 * (vn(q[0] * g8 + 11.3, q[1] * g8 + 2.9, q[2] * g8 + 5.1) - 0.5) * (1 - z(p, v, C.kind + 3))) return -1; // (hair, scutes or bare skin has more of a say here: the border wanders)
    const r = half(p, v), n = [mixv(p.normals, v, 0), mixv(p.normals, v, 1), mixv(p.normals, v, 2)], nl = hyp3(...n) || 1; for (let i = 0; i < 3; i++) n[i] /= nl;
    const D = F.defs[p.mats[v[0]]] || F.defs[p.skMain], a = r * SHAPE[bk][0], b = r * SHAPE[bk][1]; if (!clear(q, n, a, b, Math.max(a, b))) return -1;
    let f = [mixv(p.flow, v, 0), mixv(p.flow, v, 1), mixv(p.flow, v, 2)]; const d = f[0] * n[0] + f[1] * n[1] + f[2] * n[2]; f = f.map((x, i) => x - d * n[i]); const fl = hyp3(...f) || 1; f = f.map((x) => x / fl);
    S.push({ x: q[0], y: q[1], z: q[2], nx: n[0], ny: n[1], nz: n[2], fx: f[0], fy: f[1], fz: f[2], sx: n[1] * f[2] - n[2] * f[1], sy: n[2] * f[0] - n[0] * f[2], sz: n[0] * f[1] - n[1] * f[0], a, b, kind: bk, h: r * z(p, v, C.height), t, D, up: z(p, v, C.up), rgb: seedColour(p, v, q, D), part: p.skId });
    const L = lev(Math.max(a, b)); let g = levels.get(L); if (!g) { const max = 2 ** (L + 1); levels.set(L, (g = { max, c: max * 1.2, m: new Map() })); } const kk = key(Math.floor(q[0] / g.c), Math.floor(q[1] / g.c), Math.floor(q[2] / g.c)), l = g.m.get(kk); if (l) l.push(id); else g.m.set(kk, [id]);
    return id;
  };
  let bk = 0;
  function seedColour(p, v, q, D) { // the scale's one colour, from the shapes at its centre
    let c = null; const X = p.sdf;
    if (X) { const l = X.shapes.filter((s) => s.mode !== 'subtract' && s.mode !== 'intersect' && s.mode !== 'shell' && s.aabb && [0, 1, 2].every((k) => q[k] > s.aabb[0][k] - s.k * 2 - 0.002 && q[k] < s.aabb[1][k] + s.k * 2 + 0.002)); if (l.length) { const sf = surfaceAt(l, q, Math.max(0.0004, texel), X.fleshMat, X.shell); const mi = matIndexOf?.get(sf.dom.key); if (mi != null && !F.defs[mi]) return null; c = sf.c.slice(); } }
    c ||= [0, 1, 2].map((k) => mixv(p.colors, v, k)); dye(c, (k) => z(p, v, k), q, z(p, v, C.up), D); return c;
  }
  const DIRS = [[0, 1], [0, -1], [1, 0.5], [1, -0.5], [-1, 0.5], [-1, -0.5]], cand = [0, 0, 0];
  const spread = (id) => { // the six neighbours of a scale, row by row
    for (let q = id; q < S.length; q++) { const s = S[q], j = LOOSE[s.kind] * 2 * s.D.irregular;
      DIRS.forEach(([u, w], di) => {
        if (S.length >= MAX_SEEDS * 1.15) return; let al = u * SQ3 * s.a * (1 + j * (rnd(q, di) - 0.5)), ac = w * 2 * s.b * (1 + j * (rnd(q, di + 6) - 0.5)) + (u ? j * s.b * (rnd(q, di + 12) - 0.5) : 0);
        for (let pass = 0; pass < 2; pass++) {
          cand[0] = s.x + s.fx * al + s.sx * ac; cand[1] = s.y + s.fy * al + s.sy * ac; cand[2] = s.z + s.fz * al + s.sz * ac;
          vq.set(cand[0], cand[1], cand[2]); const far = Math.max(s.a, s.b) * 1.1, h = bvh.closestPointToPoint(vq, hit, 0, far); if (!h) return; const t = h.faceIndex, pt = [h.point.x, h.point.y, h.point.z];
          if (!pass) { const [p, v] = T[t]; setBary(t, pt); const k = (half(p, v) + s.b / SHAPE[s.kind][1]) / (2 * (s.b / SHAPE[s.kind][1])); if (Math.abs(k - 1) > 0.08) { al *= k; ac *= k; continue; } }
          tryAt(t, pt); return;
        }
      }); }
  };
  // start in the middle of the largest scales, then wherever a hole is left
  const order = Array.from({ length: nt }, (_, i) => i).filter((t) => T[t][3] > 0.3 && cum[t] > 0).sort((a, b) => T[b][2] - T[a][2] || a - b);
  for (const t of order) { const tries = Math.min(6, 1 + Math.floor(cum[t] / (T[t][2] * T[t][2] * 0.5))); for (let i = 0; i < tries; i++) { let u = rnd(t * 7 + i, 1), w = rnd(t * 7 + i, 2); if (u + w > 1) { u = 1 - u; w = 1 - w; } if (!i) u = w = 1 / 3; const a = t * 9, id = tryAt(t, [0, 1, 2].map((k) => pos[a + k] * (1 - u - w) + pos[a + 3 + k] * u + pos[a + 6 + k] * w)); if (id >= 0) spread(id); } }
  // a scale left alone among scales of another kind becomes one of them
  for (let pass = 0; pass < 2; pass++) { const to = []; S.forEach((s, i) => { const c = [0, 0, 0], R = 3.2 * Math.max(s.a, s.b); for (const g of levels.values()) { if (g.max * 4 < R) continue; const lo = [s.x, s.y, s.z].map((v) => Math.floor((v - R) / g.c)), hi = [s.x, s.y, s.z].map((v) => Math.floor((v + R) / g.c)); for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let w = lo[2]; w <= hi[2]; w++) for (const j of g.m.get(key(x, y, w)) || []) { const o = S[j]; if (j !== i && (o.x - s.x) ** 2 + (o.y - s.y) ** 2 + (o.z - s.z) ** 2 < R * R) c[o.kind]++; } }
    const all = c[0] + c[1] + c[2], k = c.indexOf(Math.max(...c)); if (all > 2 && k !== s.kind && c[s.kind] < 0.3 * all) to.push([s, k]); }); for (const [s, k] of to) { s.a *= SHAPE[k][0] / SHAPE[s.kind][0]; s.b *= SHAPE[k][1] / SHAPE[s.kind][1]; s.kind = k; } }
  return { ...pack(S), area, floored: floored / Math.max(1e-12, area), grow };
}
const STRIDE = 22; // x y z, normal, flow, side, a, b, kind, height, id, r g b (r < 0: no colour of its own), snap, part
function pack(S) {
  const n = S.length, D = new Float32Array(n * STRIDE); S.forEach((s, i) => D.set([s.x, s.y, s.z, s.nx, s.ny, s.nz, s.fx, s.fy, s.fz, s.sx, s.sy, s.sz, s.a, s.b, s.kind, s.h, rnd(i, 3), ...(s.rgb || [-1, 0, 0]), s.D.snap, s.part], i * STRIDE));
  // every scale is listed in each grid cell it can touch, on a grid as coarse as it is: a texel reads one cell a level
  const cells = new Map(), lv = new Map();
  S.forEach((s, i) => { const c = s.kind === 1 ? s.a * TILE * 0.5 : 0, R = s.kind === 1 ? Math.max(s.a * TILE * 0.56, s.b * 1.2) : 1.55 * Math.max(s.a, s.b), L = Math.ceil(Math.log2(R)), g = 2 ** L * 1.5; lv.set(L, g); const m = [s.x + s.fx * c, s.y + s.fy * c, s.z + s.fz * c], lo = m.map((v) => Math.floor((v - R) / g)), hi = m.map((v) => Math.floor((v + R) / g));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = `${L},${x},${y},${z}`; const l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); } });
  let size = 16; while (size < cells.size * 2) size *= 2; const table = new Int32Array(size * 6), items = new Int32Array([...cells.values()].reduce((a, l) => a + l.length, 0)); let at = 0;
  for (const [k, l] of cells) { const [L, x, y, z] = k.split(',').map(Number); let h = hash(L, x, y, z) & (size - 1); while (table[h * 6 + 5]) h = (h + 1) & (size - 1); table.set([L, x, y, z, at, l.length], h * 6); items.set(l, at); at += l.length; }
  return { n, D, table, items, mask: size - 1, levels: Float64Array.from([...lv].sort((a, b) => a[0] - b[0]).flat()) };
}
const hash = (L, x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(L, 362437); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };

// ---------------------------------------------------------------------------------------------------- texels
const LIST = new Int32Array(256);
// the scales that may cover point q of a surface with normal n -> how many (their numbers are in LIST)
function skinNear(G, q, nx, ny, nz) {
  if (!G?.n) return 0; let c = 0; const { D, table, items, mask, levels } = G;
  for (let l = 0; l < levels.length; l += 2) { const L = levels[l], g = levels[l + 1], x = Math.floor(q[0] / g), y = Math.floor(q[1] / g), z = Math.floor(q[2] / g); let h = hash(L, x, y, z) & mask;
    for (; table[h * 6 + 5]; h = (h + 1) & mask) { const o = h * 6; if (table[o] !== L || table[o + 1] !== x || table[o + 2] !== y || table[o + 3] !== z) continue;
      for (let i = table[o + 4], to = i + table[o + 5]; i < to && c < 256; i++) { const s = items[i] * STRIDE; if (D[s + 3] * nx + D[s + 4] * ny + D[s + 5] * nz > 0.15) LIST[c++] = items[i]; } break; } }
  return c;
}
// a shingle's outline: 0 in its middle, 1 at its edge, more outside. u: 0 root .. 1 tip, v: across in half-widths
const tile = (u, v) => (u < 0.16 ? Math.sqrt(((0.16 - u) / 0.16) ** 2 + (v / 0.91) ** 2) : u < 0.45 ? Math.abs(v) / (0.86 + 0.31 * u) : Math.sqrt(((u - 0.45) / 0.55) ** 2 + v * v));
// The scale on top at q: OUT = [seed or -1, edge 0 (the gap) .. 1 (well inside), along -1..1, across -1..1, distance from the middle]
const OUT = new Float64Array(5), TL = new Float64Array(512);
function skinCell(G, count, q) {
  const D = G.D; let top = -1, tal = -Infinity, tu = 0, tv = 0, te = 0, cnt = 0, b1 = -1, d1 = 9e9, d2 = 9e9, r1 = 1, u1 = 0, v1 = 0;
  for (let i = 0; i < count; i++) { const o = LIST[i] * STRIDE, ex = q[0] - D[o], ey = q[1] - D[o + 1], ez = q[2] - D[o + 2], al = ex * D[o + 6] + ey * D[o + 7] + ez * D[o + 8], ac = ex * D[o + 9] + ey * D[o + 10] + ez * D[o + 11], a = D[o + 12], b = D[o + 13];
    if (D[o + 14] === 1) { const s = al + a * 0.6, u = s / (a * TILE); if (u > -0.06) { const E = tile(u, ac / (b * 1.12)); if (E < 1.35) { TL[cnt] = s; TL[cnt + 1] = E; cnt += 2; if (E < 1 && s > tal) { top = LIST[i]; tal = s; tu = u; tv = ac / (b * 1.12); te = E; } } } }
    const d = Math.sqrt((al / a) ** 2 + (ac / b) ** 2); if (d < d1) { d2 = d1; d1 = d; b1 = LIST[i]; r1 = D[o + 14]; u1 = al / a; v1 = ac / b; } else if (d < d2) d2 = d; }
  if (top >= 0 && (r1 === 1 || d1 > 0.95)) { let e = (1 - te) / 0.26; for (let i = 0; i < cnt; i += 2) if (TL[i] > tal && TL[i + 1] >= 1) e = Math.min(e, (TL[i + 1] - 1) / 0.2); OUT[0] = top; OUT[1] = Math.min(1, e); OUT[2] = tu * 2 - 1; OUT[3] = tv; OUT[4] = Math.abs(tv); return true; }
  if (b1 < 0 || d1 > 1.5 || r1 === 1) { OUT[0] = -1; OUT[1] = 0; return false; }
  OUT[0] = b1; OUT[1] = Math.min(1, (d2 - d1) / 0.42) * (d1 > 1.1 ? Math.max(0, 1 - (d1 - 1.1) / 0.25) : 1); OUT[2] = u1; OUT[3] = v1; OUT[4] = d1; return true;
}
// relief of that scale, 0..1 of its own height
function relief(k, id) {
  const e = OUT[1], u = OUT[2], v = OUT[3], d = OUT[4];
  if (k === 1) return (0.3 + 0.7 * (u * 0.5 + 0.5)) * (1 - 0.4 * v * v) * (0.35 + 0.65 * ss(0, 0.8, e));
  const rim = ss(0, k ? 0.75 : 0.45, e); if (k === 2) return rim * (0.62 + 0.38 * Math.max(0, 1 - d * d));
  return rim * (0.6 + 0.1 * u + 0.4 * (1 - ss(0, 0.5, Math.abs(v + 0.12 * (id - 0.5)))) * (0.7 + 0.3 * u)); // (a keel along the middle)
}
// creases run across the flow f (n x f): the dark lines where averaged noise crosses its middle. 0 = flat skin .. 1 = in a crease
function crease(q, f, n, w, len, seed) {
  const sx = n[1] * f[2] - n[2] * f[1], sy = n[2] * f[0] - n[0] * f[2], sz = n[0] * f[1] - n[1] * f[0];
  const v = lic(q[0], q[1], q[2], sx, sy, sz, w, len, seed) - 0.5, near = 1 - Math.min(1, Math.abs(v) * 13); return near * near * (3 - 2 * near);
}
function folds(q, f, n, amount, size) { // big folds, with finer ones between them, and a few that run along
  if (!(amount > 0.02)) return 0; const a = crease(q, f, n, size * 1.7, size * 9, 4.2), b = crease(q, f, n, size * 0.7, size * 3.4, 17.9), c = crease(q, n.map((_, k) => n[(k + 1) % 3] * f[(k + 2) % 3] - n[(k + 2) % 3] * f[(k + 1) % 3]), n, size * 1.4, size * 5, 40.4);
  return Math.min(1, amount * (0.75 * a + 0.5 * b * (0.4 + 0.6 * amount) + 0.4 * c * amount));
}
const wart = (q, s) => { const v = fbm3(q[0] / s, q[1] / s, q[2] / s, 3); return v; };
// broad belly plates: bands of the distance along the body, bowed at the sides. SC = [in it 0..1, 0..1 from its front edge to its back edge, number]
const SC = new Float64Array(3);
function scute(Z, pitch) { const w = Z[C.kind + 3]; if (w < 0.42) { SC[0] = 0; return; } const s = Z[C.along] / pitch + 0.55 * Math.max(0, 1 + Z[C.up]) ** 1.5; SC[0] = ss(0.44, 0.56, w); SC[2] = Math.floor(s); SC[1] = s - SC[2]; }

// what the bakes need to know about one skin at this atlas: hair needs a strand a texel can hold
export function skinTexel(defs, tpm) { const texel = 1 / Math.max(1, tpm); return defs.map((d) => (d ? { size: d.size, scute: d.scute, shade: d.shade, mottle: d.mottle, flat: { shade: d.shade }, texel, hair: { width: Math.max(1.6 * texel, 0.0015, 2.8 * texel), len: 0, contrast: 0.25, depth: 0 } } : null)); }
const Z = new Float64Array(CH), hairCfg = { width: 0, len: 0, contrast: 0, depth: 0 };
function blend(p, v, w) { const A = p.sk; for (let k = 0; k < CH; k++) Z[k] = w[0] * A[v[0] * CH + k] + w[1] * A[v[1] * CH + k] + w[2] * A[v[2] * CH + k]; }
const setHair = (c, amount) => { const L = Math.max(0.15, Z[C.length]); hairCfg.width = c.hair.width; hairCfg.len = c.hair.width * 7 * L; hairCfg.contrast = c.hair.contrast * Z[C.contrast] * amount; hairCfg.depth = c.hair.width * 0.3 * amount; return hairCfg; };

// Colour bake: changes base and orm at texel o in place -> the shade multiplier. f, n: unit flow and normal
export function skinShade(G, c, p, v, w, q, f, n, base, orm, o) {
  blend(p, v, w); const con = Z[C.contrast], rgb = [base[o * 3], base[o * 3 + 1], base[o * 3 + 2]], hair = Z[C.kind + 4], cells = Z[C.kind] + Z[C.kind + 1] + Z[C.kind + 2];
  let mul = 1, dr = Z[C.rough], cav = 0, own = null; const D = c;
  scute(Z, c.scute);
  if (SC[0] > 0.02) { const u = SC[1], edge = Math.min(u / 0.06, (1 - u) / 0.09, 1), id = rnd(SC[2], 5), rim = 1 - Math.abs(2 * SC[0] - 1); mul += con * SC[0] * (0.09 * (id - 0.5) + 0.12 * (u - 0.4) - 0.42 * (1 - edge)) - con * 0.4 * rim; cav = SC[0] * (1 - edge) * 0.5; dr -= 0.12 * SC[0] * edge; }
  if (SC[0] < 0.98 && cells > 0.08) { const k = 1 - SC[0], cnt = skinNear(G, q, n[0], n[1], n[2]);
    if (cnt && skinCell(G, cnt, q)) { const i = OUT[0], s = i * STRIDE, kind = G.D[s + 14], id = G.D[s + 16], e = OUT[1], hold = ss(1.1, 3, (2 * G.D[s + 13]) / c.texel), gap = 1 - ss(0, kind === 1 ? 0.8 : 0.5, e);
      const t = (id - 0.5) * 0.26 + (kind === 1 ? 0.13 * OUT[2] + 0.1 * (1 - OUT[3] * OUT[3]) - 0.05 : kind === 2 ? 0.16 * Math.max(0, 1 - OUT[4] * OUT[4]) - 0.05 : 0.13 * (1 - ss(0, 0.42, Math.abs(OUT[3] + 0.12 * (id - 0.5)))) + 0.05 * OUT[2] - 0.05) - 0.5 * gap + (kind === 1 ? 0.05 : kind ? 0.06 : 0.17) * wart(q, Math.max(G.D[s + 13] * 0.3, 3 * c.texel));
      mul += con * k * hold * t; cav = Math.max(cav, 0.6 * gap * k * hold); dr += k * hold * (0.18 * gap - 0.08 * (1 - gap)); if (G.D[s + 17] >= 0 && G.D[s + 21] === p.skId) own = [s, G.D[s + 20] * k];
    } else { const g = k * ss(0.62, 0.92, cells); mul -= con * g * 0.3; cav = Math.max(cav, 0.4 * g); } }
  dye(rgb, (k) => Z[k], q, Z[C.up], SC[0] > 0.5 ? D.flat : D);
  if (own) for (let k = 0; k < 3; k++) rgb[k] += (G.D[own[0] + 17 + k] - rgb[k]) * own[1];
  const wr = folds(q, f, n, Z[C.wrinkle], Math.max(D.size, 6 * c.texel)); if (wr > 0) { mul -= con * 0.34 * wr; cav = Math.max(cav, 0.45 * wr); dr += 0.1 * wr; }
  const bare = Math.max(0, Z[C.kind + 5]); if (bare > 0.05) { const g = wart(q, Math.max(D.size * 0.22, 3 * c.texel)), m = wart(q, D.size * 2.2); mul += con * bare * (0.1 * g + 0.08 * m); dr += 0.1 * bare * g; }
  if (hair > 0.05) mul += furShade(q, f, setHair(c, Math.min(1, hair * 1.25))) - 1;
  base[o * 3] = rgb[0]; base[o * 3 + 1] = rgb[1]; base[o * 3 + 2] = rgb[2]; orm[o * 3] *= 1 - cav; if (Z[C.metal] > 0.004) orm[o * 3 + 2] = Math.max(orm[o * 3 + 2], ss(0.25, 0.75, Z[C.metal] * Math.min(1, 2 - 2 * cav)) * Z[C.metal]); orm[o * 3 + 1] = Math.max(0.04, Math.min(1, orm[o * 3 + 1] + dr));
  return Math.max(0.15, Math.min(1.7, mul));
}
export const skinHair = () => Math.max(0, Math.min(1, Z[C.kind + 4])); // (hair at the texel skinShade was last asked about: its sheen)

// Normal map: the slope of the skin at q -> SLOPE = [along f, across]. e: half the step (m)
export const SLOPE = new Float64Array(2); const QQ = [0, 0, 0];
export function skinSlope(G, c, p, v, w, q, f, n, e) {
  blend(p, v, w); const s = [n[1] * f[2] - n[2] * f[1], n[2] * f[0] - n[0] * f[2], n[0] * f[1] - n[1] * f[0]], size = Z[C.size], ht = Z[C.height], cells = Z[C.kind] + Z[C.kind + 1] + Z[C.kind + 2], hair = Math.max(0, Z[C.kind + 4]), bare = Math.max(0, Z[C.kind + 5]);
  scute(Z, c.scute); const sc = SC[0], u = SC[1], cnt = sc < 0.98 && cells > 0.08 ? skinNear(G, q, n[0], n[1], n[2]) : 0, hc = hair > 0.05 ? setHair(c, Math.min(1, hair)) : null, wsize = Math.max(c.size, 6 * c.texel), wd = wsize * 0.16;
  const height = (a, b) => { for (let k = 0; k < 3; k++) QQ[k] = q[k] + f[k] * a + s[k] * b; let h = 0;
    if (cnt && skinCell(G, cnt, QQ)) { const o = OUT[0] * STRIDE, kd = G.D[o + 14]; if (kd !== 1) h += (1 - sc) * G.D[o + 15] * (kd ? 0.03 : 0.07) * wart(QQ, Math.max(G.D[o + 13] * 0.3, 3 * c.texel)); h += (1 - sc) * ss(1.1, 3, (2 * G.D[o + 13]) / c.texel) * G.D[o + 15] * [0.34, 0.26, 0.4][G.D[o + 14]] * relief(G.D[o + 14], G.D[o + 16]); }
    if (sc > 0.02) { const x = u + a / c.scute; h += sc * c.scute * 0.075 * ht * (x < 0 ? 0.95 : x > 1 ? 0.1 : (0.15 + 0.85 * x) * Math.min(1, (1 - x) / 0.1 + 0.2)); }
    if (Z[C.wrinkle] > 0.02) h -= wd * folds(QQ, f, n, Z[C.wrinkle], wsize);
    if (bare > 0.05) h += bare * c.size * 0.02 * wart(QQ, Math.max(c.size * 0.22, 3 * c.texel)); if (hc) h += furHeight(QQ, f, hc); return h; };
  const lim = (x) => Math.max(-1.1, Math.min(1.1, x)); SLOPE[0] = lim((height(e, 0) - height(-e, 0)) / (2 * e)); SLOPE[1] = lim((height(0, e) - height(0, -e)) / (2 * e)); return s;
}
