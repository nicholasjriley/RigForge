// add_person: a believable human. One sculpted body with one topology (MakeHuman's CC0 base mesh and shape targets, packed
// in human.bin) whose sliders give any age, sex, build and face; clothes, shoes and hair made to fit that body; Rig Forge's
// humanoid skeleton with hands, eyes and a jaw on the body's own joints; artist skin weights; and face blend shapes.
// The doc keeps the op's few numbers; build() asks personParts() for the finished meshes.
// (No import of ops.js: ops imports this file.)
import { STYLES, ANCESTRY, features, makeBody, targetsFor } from './body.js';
import { HAIR } from './hair.js';
import { TOPS, OVERS, BOTTOMS, DRESSES, SHOES } from './wear.js';
import { buildPerson, resolve, FACE_NAMES, HAIR_COLORS } from './person.js';
import { TRIMS, HATS_TALL } from './formal.js';
import { SPECIES, SPECIES_NAMES, speciesDefaults, speciesParts } from './species.js';
import { BUILDS, BUILD_NAMES, FACE_LOOKS, FACE_LOOK_NAMES } from './builds.js';
import { human } from './data.js';
import { softOptions, softBones, softParts, softWeights, softLook } from './soft.js';
import { WAYS, MOVES, STANCES, personMotion } from './motion.js';
import { cross, dot, norm, sub, scale, add, closestName } from '../math.js';

export const BEARDS = ['stubble', 'moustache', 'goatee', 'beard', 'long'], HATS = ['cap', 'beanie', 'hard_hat', 'wide_brim', 'bucket', ...Object.keys(HATS_TALL)], GLASSES = ['round', 'square', 'thin', 'shades'];
const ADULT = ['buttocks-volume', 'stomach-pregnant']; // (features refused under 18, like bust)
const LIMITS = { finger: [[-20, 90], [0, 100], [-5, 75]], thumb: [[-15, 50], [-10, 60], [-15, 75]] }; // (as core/hands.js)
const r5 = (x) => Math.round(x * 1e5) / 1e5, rv = (v) => v.map(r5);

let parse = null; export const usePeopleColors = (f) => { parse = f; }; // (ops.js hands over parseColor)
let runOp = null; export const usePeopleOps = (f) => { runOp = f; }; // (and a way to run one op on a state)
const cache = new Map();
function built(o) { // the last few people, built once each
  if (o.soft) { o = { ...o }; delete o.soft; } // (soft movement changes no mesh)
  const k = JSON.stringify(o); let r = cache.get(k); if (r) { cache.delete(k); cache.set(k, r); return r; }
  r = buildPerson(o, parse); cache.set(k, r); if (cache.size > 6) cache.delete(cache.keys().next().value); return r;
}

// -> flesh parts for build(): the arrays a meshed group has, with joints and weights done. bones: the build's bones
export function personParts(state, bones, { parseColor, resolveMaterial, matIndex, packWeights }) {
  const R = built(state.person), B = bones.length, index = new Map(bones.map((b, i) => [b.name, i])), up = new Map(R.bones.map((b) => [b.name, b.parent]));
  // a bone the doc took out hands its skin to the nearest one above it that is left
  const to = R.bones.map((b) => { let n = b.name; while (n && !index.has(n)) n = up.get(n); return n ? index.get(n) : 0; });
  return R.parts.map((q) => {
    const n = q.positions.length / 3, dense = new Float32Array(n * B), target = new Int32Array(n), pbr = new Float32Array(n * 2), emis = new Float32Array(n * 3), mats = new Uint16Array(n), looks = new Map(), nb = R.bones.length;
    for (let i = 0; i < n; i++) {
      let best = 0; for (let b = 0; b < nb; b++) { const w = q.W[i * nb + b]; if (w) { dense[i * B + to[b]] += w; if (w > best) { best = w; target[i] = to[b]; } } }
      let m = looks.get(q.look[i]); if (!m) { const { rgb, color, material, metal, rough, emissive, glow, opacity } = q.look[i]; const sm = resolveMaterial(state, { color: rgb || color, material: material || 'cloth', metal, rough, emissive, glow, opacity }, 'flesh', parseColor); looks.set(q.look[i], m = { sm, i: matIndex(sm) }); }
      mats[i] = m.i; pbr[i * 2] = m.sm.metal; pbr[i * 2 + 1] = m.sm.rough; emis.set(m.sm.emissive, i * 3);
    }
    if (state.person.soft) softWeights(dense, q.positions, q.name, bones);
    const packed = packWeights(dense, n, B, state.settings.maxInfluences, state.settings.minWeight, target);
    return { name: q.name, kind: 'flesh', person: true, positions: Float32Array.from(q.positions), normals: Float32Array.from(q.normals), colors: Float32Array.from(q.colors), indices: Uint32Array.from(q.indices), pbr, emis, mats, joints: packed.joints, weights: packed.weights, dense, target, ...(q.edge ? { edge: Float32Array.from(q.edge) } : {}),
      ...(q.morphs.length ? { morphs: q.morphs.map((m) => ({ ...m, dp: Float32Array.from(m.dp), dn: Float32Array.from(m.dn) })) } : {}) };
  });
}
// A level of detail (add_lods {people: true}, core/lod.js): the same person built again with fewer triangles, so clothes stay
// in order and hems whole, which thinning the finished meshes can't promise. lite: how plain it gets. Eyes, lashes, teeth, glasses
// and hems don't shrink with the budget, and at a tenth of it they left the body and the cloth nothing.
export const personLevel = (state, bones, tris, kit) => personParts({ ...state, person: { ...state.person, tris: Math.max(200, Math.round(tris)), lite: tris < 2600 ? 2 : tris < 6500 ? 1 : 0 } }, bones, kit);
// style 'real': what web/people.js reads from the GLB's scene extras (face landmarks, hair colour, cloth kinds); else null
export const personLook = (state) => (state.person?.style === 'real' ? built(state.person).look : null);
export { softLook };
// the state the voxel mesher and the checks see: without the person's guide shapes and built-in faces
export const withoutPerson = (state) => (state.person ? { ...state, shapes: state.shapes.filter((s) => !s.guide), morphs: (state.morphs || []).filter((m) => !m.builtin) } : state);

const N = (min, max, desc, def) => ({ type: 'number', min, max, ...(def != null ? { default: def } : {}), desc: `${desc} (${min}..${max})` });
const E = (list, desc) => ({ type: 'enum', enum: list, desc: `${desc.replace(/\.$/, '')}: ${list.join(' | ')}.` }); // (the guide prints desc, so the choices are in it)
const C = (desc) => ({ type: 'color', desc: `${desc} (#rrggbb).` });
const params = {
  species: { type: 'enum', enum: ['human', ...SPECIES_NAMES], desc: `Leave out for a human. People of other shapes on the same body, clothes, hands and skeleton: ${SPECIES_NAMES.map((n) => `${n} (${SPECIES[n].about})`).join('; ')}. Every clothing option works; hair, beard, hat and glasses are for human heads (four_armed can wear hair and glasses). The fantasy monsters (goblin to satyr) look best with style 'lowpoly'.` }, accent: C('species: second colour (crest, wings, mushroom cap)'),
  style: { type: 'enum', enum: Object.keys(STYLES), desc: 'natural: real proportions (16k tris). real: the most lifelike: natural, groomed for close-ups (clean hems and hairline, 30k), and drawn with pores, freckles, stubble, hair strands and woven cloth by the shader that ships in web/people.js (guide PEOPLE). stylised: bigger head, eyes, hands, simpler forms, like an animated film (13k). lowpoly: a game crowd figure that still reads as a person (1.8k).', default: 'stylised' },
  age: N(1, 95, 'Years. Children get a child\'s body, not a small adult\'s.', 30), sex: { type: 'enum', enum: ['female', 'male'], default: 'female', desc: 'Body type.' },
  height: N(0.6, 2.3, 'Metres, floor to crown; left out: the natural height for the age and body'), weight: N(-1, 1, 'Thin to heavy', 0), muscle: N(-1, 1, 'Slight to muscular', 0),
  proportions: N(-1, 1, 'Ordinary to idealised proportions', 0.3), bust: N(-1, 1, 'Adult female bodies only'),
  build: { type: 'enum', enum: BUILD_NAMES, desc: `An exaggerated grown-up figure, for heroes, stars and good-looking aliens: ${BUILD_NAMES.map((n) => `${n} (${BUILDS[n].about.replace(/^[^:]*: /, '')})`).join('; ')}. Works on either sex, every ancestry and style, and on species. It brings its own stance, walk and closer-cut clothes (way, fit). Adults only (18 and up), always dressed.` }, buildStrength: N(0, 1.5, 'How far the build goes: 0 ordinary, 1 as drawn, 1.5 a cartoon', 1),
  face: { type: 'any', desc: `A face with character, on any sex and build (adults): ${FACE_LOOK_NAMES.map((n) => `${n} (${FACE_LOOKS[n].about})`).join('; ')}; or a mix {chiselled: 0.6, soft: 0.4}. It sets face sliders and a calm look at rest; features and expression of your own go on top.` }, makeup: N(0, 1, 'Eye liner, shadow, lipstick and blush (adults; lips sets the colour)'), fit: N(0, 1, 'How close shirts, jackets and trousers are cut: 0 as designed (they hang from the widest point), 1 tailored to the waist'),
  ancestry: { type: 'any', desc: "Face and body features: 'european', 'african', 'asian', 'mixed' (default), or a mix {african: 0.6, european: 0.4}. Skin and hair colour follow it unless you set them." },
  seed: { type: 'any', desc: 'Any number or word: the same seed is the same person. It varies the face and picks every colour, hairstyle and garment you did not name. A crowd = one op per seed.', default: 1 },
  variety: N(0, 2, 'How far the seed varies the face', 1),
  features: { type: 'object', desc: "Face and body sliders, each -1..1 (0 = as is): {'nose-scale-vert': 0.5, 'chin-width': -0.4}. A wrong name lists the close ones; add_person {features: {list: 1}} lists all." },
  skin: { type: 'any', desc: 'Skin colour: #rrggbb, or 0 (palest) .. 1 (darkest).' }, eyes: C('Iris colour'), lips: C('Lip colour (lipstick); left out: from the skin'), brows: C('Brow colour; left out: from the hair'), browWeight: N(0.3, 2.5, 'Brow thickness', 1), freckles: N(0, 1, "Freckles over the nose and cheeks, style 'real' only"),
  hair: E(Object.keys(HAIR), 'Hairstyle, fitted to this head.'), hairColor: { type: 'string', desc: `#rrggbb or ${Object.keys(HAIR_COLORS).join(', ')}.` }, hairLength: N(0, 1, 'For long, wavy, bob, bangs, ponytail, pigtails'), hairVolume: N(0, 1, 'Flat to full (0.5 = as designed)'),
  beard: E(['none', ...BEARDS], 'Facial hair.'), beardColor: { type: 'string', desc: 'Left out: a little darker than the hair.' },
  top: E(['none', ...Object.keys(TOPS)], 'Shirt.'), topColor: C('Shirt colour'), topTrim: C('Collar, cuff and hem colour'), sleeve: N(0, 1, 'Sleeve length, shoulder to wrist'),
  bottom: E(['none', ...Object.keys(BOTTOMS)], 'Trousers or skirt.'), bottomColor: C('Trouser or skirt colour'), belt: C('Adds a belt of this colour'), legLength: N(0, 1, 'Hem, from the hip to the ankle'), tucked: { type: 'bool', desc: 'Shirt tucked in.' },
  dress: E(Object.keys(DRESSES), 'In place of top and bottom.'), dressColor: C('Dress colour'), over: E(['none', ...Object.keys(OVERS)], 'Over the shirt. jacket, blazer, vest, coat, frock_coat and tailcoat are worn open; dinner_jacket and tunic (a uniform) are buttoned.'), overColor: C('Jacket colour'), overTrim: C('Jacket collar and cuffs'),
  shoes: E(SHOES, 'Footwear.'), shoeColor: C('Shoe colour'), soleColor: C('Sole colour'), hat: E(['none', ...HATS], 'Hat; the hair is pressed down under it.'), hatColor: C('Hat colour'), hatTrim: C('Hat band colour'),
  waistcoat: C('Adds a waistcoat of this colour, under the jacket (shows under tailcoat, or alone)'), gloves: C('Gloves of this colour'), longGloves: { type: 'bool', desc: 'Gloves to above the elbow.' },
  trims: { type: 'any', desc: `Formal details laid on the finished clothes: a list, or {name: '#colour'}. Names: ${Object.keys(TRIMS).join(', ')}. White tie: over 'tailcoat', waistcoat, trims ['bow_tie', 'buttons', 'pocket_square']. Officer: over 'tunic', hat 'peaked_cap', trims ['buttons', 'epaulettes', 'medals'].` }, glasses: E(['none', ...GLASSES], 'Glasses.'), glassesColor: C('Frame colour'),
  expression: { type: 'any', desc: `The face at rest: a name or a mix, e.g. 'smile' or {smile: 0.5, browsUp: 0.3}. Names: ${FACE_NAMES.join(', ')}. The same names are blend shapes for add_clip {morphs} and render {morphs}.` },
  shape: { type: 'object', desc: 'Proportions over the style: {head, eyes, hands, feet, legs, relax}. head / hands / feet / legs are multipliers, eyes 0..2 (bigger eyes), relax 0..20 (smoother body).' },
  tris: { type: 'number', desc: 'Triangle budget for the whole person (min 500); the face and hands get the most.' },
  clips: { type: 'any', default: true, desc: `true: idle and walk with planted feet (both blink); false: none; or a list from ${MOVES.join(', ')}.` },
  way: E(Object.keys(WAYS), `How this one stands and walks (${Object.entries(WAYS).map(([k, v]) => `${k}: ${v.about}`).join('; ')}). Left out: picked from the age, build and species.`),
  soft: { type: 'any', desc: 'Soft movement (jiggle), OFF unless you ask: hair, belly, chest, seat, limbs, clothes, tails and ears lag and settle. true = natural (0.5), 0..1 = strength, or by region {hair: 0.7, belly: 0.4, all: 0.3}. Baked into every clip; {live: true} leaves it to web/soft.js instead. Body regions are for ages 18 and up; children can have {hair, clothes}. Left out: no extra bones or data.' },
  stance: E(Object.keys(STANCES), `How this one stands in idle (${Object.entries(STANCES).map(([k, v]) => `${k}: ${v.about}`).join('; ')}).`),
  motion: { type: 'number', desc: 'Version of the built-in clips: 2 (what new people get) walks heel to toe on this body\'s own legs, hangs the arms clear of the trunk, leaves the hands slack in every clip (gestures too) and moves tails, ears, trunks, wings, tentacles, long hair and loose cloth. Without it, the plain clips of saved docs.' },
};

export function personOptions(p) {
  const alien = p.species && p.species !== 'human'; if (alien) { if (!SPECIES[p.species]) throw new Error(`add_person: no species '${p.species}'${closestName(p.species, SPECIES_NAMES) ? ` (did you mean '${closestName(p.species, SPECIES_NAMES)}'?)` : ''}. Species: human, ${SPECIES_NAMES.join(', ')}`); if (p.age < 18) throw new Error('add_person: species are adults (age 18 and up)'); p = speciesDefaults(p); }
  const bad = (m) => { throw new Error(`add_person: ${m}`); };
  for (const [k, d] of Object.entries(params)) if (d.type === 'number' && d.min != null && p[k] != null && !(p[k] >= d.min && p[k] <= (alien && k === 'height' ? 4.5 : d.max))) bad(`${k} must be ${d.min}..${d.max} (got ${p[k]})`);
  const o = { style: p.style, age: p.age, sex: p.sex, weight: p.weight, muscle: p.muscle, proportions: p.proportions, seed: p.seed, variety: p.variety };
  if (alien) { o.species = p.species; if (p.accent) o.accent = p.accent; }
  for (const k of ['height', 'skin', 'eyes', 'lips', 'brows', 'browWeight', 'freckles']) if (p[k] != null) o[k] = p[k];
  if (p.tris != null) { if (!(p.tris >= 500)) bad('tris must be at least 500'); o.tris = Math.round(p.tris); }
  if (p.bust != null) { if (p.sex !== 'female' || p.age < 18) bad('bust is for adult female bodies'); o.bust = p.bust; }
  if (p.age < 18) for (const k of ['build', 'face', 'makeup']) if (p[k] != null) bad(`${k} is for grown-ups: age must be 18 or more (got ${p.age}). Leave ${k} out for children and teenagers`);
  if (p.build != null) { if (!BUILDS[p.build]) bad(`no build '${p.build}'${closestName(p.build, BUILD_NAMES) ? ` (did you mean '${closestName(p.build, BUILD_NAMES)}'?)` : ''}. Builds: ${BUILD_NAMES.join(', ')}`); if (p.buildStrength !== 0) o.build = { kind: p.build, k: p.buildStrength ?? 1 }; }
  if (p.face != null) { const f = typeof p.face === 'string' ? { [p.face]: 1 } : p.face; for (const [k, v] of Object.entries(f)) { if (!FACE_LOOKS[k]) bad(`no face '${k}'${closestName(k, FACE_LOOK_NAMES) ? ` (did you mean '${closestName(k, FACE_LOOK_NAMES)}'?)` : ''}. Faces: ${FACE_LOOK_NAMES.join(', ')}`); if (!(v >= 0 && v <= 1.3)) bad(`face ${k} must be 0..1`); } o.face = f; }
  { const s = softOptions(p, bad); if (s) o.soft = s; }
  if (p.makeup) o.makeup = p.makeup; if (p.fit != null) o.fit = p.fit;
  if (typeof p.skin === 'number' && !(p.skin >= 0 && p.skin <= 1)) bad('skin as a number is 0 (palest) .. 1 (darkest)');
  if (p.ancestry != null) { const names = Object.keys(ANCESTRY); if (typeof p.ancestry === 'string' ? ![...names, 'mixed'].includes(p.ancestry) : typeof p.ancestry !== 'object' || !Object.keys(p.ancestry).length || Object.entries(p.ancestry).some(([k, v]) => !names.includes(k) || !(v >= 0)) || !(Object.values(p.ancestry).reduce((a, b) => a + b, 0) > 0)) bad(`ancestry is ${names.join(', ')}, mixed, or a mix like {african: 0.6, european: 0.4}`); o.ancestry = p.ancestry; }
  if (p.features) { const F = features(), names = [...F.keys()]; if ('list' in p.features) bad(`features: ${names.join(', ')}`); for (const [k, v] of Object.entries(p.features)) { if (!F.has(k)) { const w = k.split(/[-_ ]/)[0], near = names.filter((n) => n.startsWith(w)); bad(`no feature '${k}'. ${near.length ? `Close: ${near.join(', ')}` : `All: ${names.join(', ')}`}`); } if (!(v >= -1.5 && v <= 1.5)) bad(`feature ${k} must be -1..1 (got ${v})`); if (p.age < 18 && ADULT.includes(k)) bad(`feature ${k} is for adult bodies`); } o.features = p.features; }
  if (p.expression != null) { const e = typeof p.expression === 'string' ? { [p.expression]: 1 } : p.expression; for (const [k, v] of Object.entries(e)) { if (!FACE_NAMES.includes(k)) bad(`no expression '${k}'${closestName(k, FACE_NAMES) ? ` (did you mean '${closestName(k, FACE_NAMES)}'?)` : ''}. Names: ${FACE_NAMES.join(', ')}`); if (!(v >= 0 && v <= 1.5)) bad(`expression ${k} must be 0..1`); } o.expression = e; }
  if (p.shape) { for (const [k, v] of Object.entries(p.shape)) { const lim = { head: [0.7, 2], eyes: [0, 2], hands: [0.6, 1.8], feet: [0.6, 1.8], legs: [0.6, 1.3], relax: [0, 20] }[k]; if (alien && k in SPECIES[p.species].person.shape && !lim) continue; if (!lim) bad(`shape has head, eyes, hands, feet, legs, relax (got '${k}')`); if (!(v >= lim[0] && v <= lim[1])) bad(`shape.${k} must be ${lim[0]}..${lim[1]}`); } o.shape = p.shape; }
  const wear = (kind, extra) => { const e = Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null)); return kind == null && !Object.keys(e).length ? undefined : { ...(kind != null ? { kind } : {}), ...e }; };
  const set = (k, v) => { if (v !== undefined) o[k] = v; };
  set('hair', wear(p.hair, { color: p.hairColor, length: p.hairLength, volume: p.hairVolume })); if (p.beard && p.beard !== 'none') o.beard = wear(p.beard, { color: p.beardColor });
  if (p.beard && p.beard !== 'none' && p.age < 16) bad('beard: this person is too young for one');
  if (p.age < 18 && p.shoes === 'heels') bad('shoes heels are for grown-ups: age must be 18 or more');
  if (p.dress && (p.top || p.bottom)) bad('dress takes the place of top and bottom; leave those out');
  if (p.age < 18 && (p.top === 'none' || p.bottom === 'none')) bad('people under 18 are always dressed: name a top and a bottom, or leave them out');
  if (p.dress) o.dress = wear(p.dress, { color: p.dressColor, length: p.legLength }); else { set('top', p.top === 'none' ? 'none' : wear(p.top, { color: p.topColor, trim: p.topTrim, sleeve: p.sleeve, tucked: p.tucked })); set('bottom', p.bottom === 'none' ? 'none' : wear(p.bottom, { color: p.bottomColor, belt: p.belt, length: p.legLength })); }
  o.bare = { top: p.top === 'none' ? p.topColor : null, bottom: p.bottom === 'none' ? p.bottomColor : null }; // (what is worn under nothing may still be given a colour)
  if (p.over && p.over !== 'none') o.over = wear(p.over, { color: p.overColor, trim: p.overTrim }); if (p.shoes === 'barefoot') o.shoes = 'none'; else set('shoes', wear(p.shoes, { color: p.shoeColor, sole: p.soleColor }));
  if (p.hat && p.hat !== 'none') o.hat = wear(p.hat, { color: p.hatColor, trim: p.hatTrim }); if (p.glasses && p.glasses !== 'none') o.glasses = wear(p.glasses, { color: p.glassesColor });
  if (p.waistcoat) o.waistcoat = { kind: 'waistcoat', color: p.waistcoat }; if (p.gloves) o.gloves = { color: p.gloves, long: !!p.longGloves };
  if (p.trims) { const t = Array.isArray(p.trims) ? Object.fromEntries(p.trims.map((k) => [k, true])) : typeof p.trims === 'string' ? { [p.trims]: true } : p.trims; for (const [k, v] of Object.entries(t)) { if (!(k in TRIMS)) bad(`no trim '${k}'${closestName(k, Object.keys(TRIMS)) ? ` (did you mean '${closestName(k, Object.keys(TRIMS))}'?)` : ''}. Names: ${Object.keys(TRIMS).join(', ')}`); if (v !== true) { try { parse(v); } catch { bad(`trim ${k}: bad colour '${v}' (use #rrggbb or true)`); } } } o.trims = t; }
  return o;
}

// skeleton + hands from a body's joints
function skeleton(bones) {
  const by = new Map(bones.map((b) => [b.name, b])), hands = [];
  const list = bones.map((b) => ({ name: b.name, parent: b.parent, head: rv(b.head), tail: rv(b.tail) })), out = new Map(list.map((b) => [b.name, b]));
  for (const b of out.values()) if (/B\d?\.[LR]$/.test(b.name) && /^(thumb|index|middle|ring|little)/.test(b.name)) b.role = 'finger';
  for (const s of ['L', 'R']) {
    const hand = by.get(`hand.${s}`), A = norm(sub(hand.tail, hand.head)), W = sub(by.get(`index1.${s}`).head, by.get(`little1.${s}`).head), palm = norm(scale(cross(A, W), s === 'L' ? 1 : -1)), side = norm(sub(W, scale(A, dot(W, A)))), fingers = {};
    const down = palm[1] < 0 ? palm : scale(palm, -1);
    for (const f of ['thumb', 'index', 'middle', 'ring', 'little']) fingers[f] = [1, 2, 3].map((k) => { const n = `${f}${k}.${s}`, b = by.get(n), d = norm(sub(b.tail, b.head)), to = f === 'thumb' ? norm(add(scale(down, 0.55), scale(side, -0.85))) : down, ax = norm(cross(d, sub(to, scale(d, dot(to, d))))), [min, max] = LIMITS[f === 'thumb' ? 'thumb' : 'finger'][k - 1]; Object.assign(out.get(n), { joint: { type: 'hinge', axis: rv(ax), min, max }, role: 'finger' }); return n; });
    const tip = by.get(`middle3.${s}`).tail; hands.push({ name: `hand.${s}`, side: s, size: r5(Math.hypot(...sub(tip, hand.head))), fingers });
  }
  out.get('jaw').joint = { type: 'hinge', axis: [1, 0, 0], min: -4, max: 28 };
  return { list, hands };
}

export const PEOPLE_OPS = {
  add_person: {
    group: 'skeleton',
    summary: 'A believable human, whole in one op: body, face, hands, clothes, shoes, hair, skeleton (the humanoid bone names, plus fingers, eyes and a jaw), skin weights, idle and walk clips, and face blend shapes. Use it for ANY person (worker, knight\'s body, child, crowd): people built from ellipsoids look wrong. Replaces the skeleton, so it goes first; add solids (armour, tools, badges) on its bones after it. One person per model; run it again to change them.',
    params,
    example: { op: 'add_person', style: 'stylised', age: 34, sex: 'male', weight: 0.3, ancestry: 'european', hair: 'side_part', beard: 'stubble', top: 'shirt', topColor: '#c8553d', bottom: 'jeans', shoes: 'boots', expression: { smile: 0.4 }, seed: 7 },
    apply(state, p) {
      const o = personOptions(p); for (const [k, d] of Object.entries(params)) if (p[k] != null && (d.type === 'color' || ((k === 'skin' || k.endsWith('Color')) && typeof p[k] === 'string' && !HAIR_COLORS[p[k]]))) { try { parse(p[k]); } catch { throw new Error(`add_person.${k}: bad colour '${p[k]}' (use #rrggbb)`); } }
      const r = resolve(o), body = makeBody(r), { list, hands } = skeleton(body.bones), mine = new Set(list.map((b) => b.name));
      const shapes = guides(body, r), ids = new Set(shapes.map((s) => s.id));
      state.shapes = state.shapes.filter((s) => !String(s.id).startsWith('sp_')); state.solids = state.solids.filter((s) => !s.name.startsWith('sp_')); // (the last species' parts, when the op is run again)
      state.person = o; state.bones = list; state.template = 'humanoid'; state.hands = hands;
      state.shapes = [...state.shapes.filter((s) => !s.guide && !ids.has(s.id) && !(s.bone && !mine.has(s.bone))), ...shapes];
      state.morphs = [...(state.morphs || []).filter((m) => !FACE_NAMES.includes(m.name)), ...FACE_NAMES.map((name) => ({ name, edits: [], builtin: true }))];
      if (p.motion === 2) motion2(state, p, r, shapes);
      else if (p.clips !== false) for (const kind of ['idle', 'walk']) if (!state.clips.some((c) => c.name === kind)) state.clips.push({ name: kind, procedural: kind, speed: 1, amount: kind === 'walk' ? 0.74 : 1, loop: true, planted: true });
      if (r.species) speciesParts(r, body, (op) => runOp(state, op));
      if (o.soft) { const more = softBones(o.soft, body, r, built(state.person), list.find((b) => b.name === 'head').tail[1]); state.bones.push(...more); softParts(o.soft, state.bones); }
      const tris = r.tris * (r.species ? 1.6 : 1); if (state.settings.maxTris < tris * 1.15) state.settings.maxTris = Math.ceil((tris * 1.15) / 500) * 500;
      const D = body.D, [a, b] = D.meshes.body.v; let hi = 0; for (let i = a; i < b; i++) hi = Math.max(hi, body.P[i * 3 + 1]);
      return { bones: list.length, height: Math.round(hi * 1000) / 1000, tris, wearing: Object.fromEntries(['hair', 'beard', 'top', 'bottom', 'dress', 'over', 'shoes', 'hat', 'glasses'].filter((k) => r[k]).map((k) => [k, `${r[k].kind} ${r[k].color ?? ''}`.trim()])), morphs: FACE_NAMES, clips: state.clips.map((c) => c.name), ...(o.soft ? { soft: `on: ${Object.entries(o.soft).filter(([k, v]) => k !== 'live' && v).map(([k, v]) => `${k} ${v}`).join(', ')}${o.soft.live ? '; live, played by web/soft.js' : '; baked into every clip'}. Run add_person again without soft to turn it off` } : {}), parts: 'skin, eyes, hair, top, bottom...: whole meshes, not shapes; run add_person again to change them' };
    },
  },
};

const EXTRA = ['stance', 'arms', 'hold', 'narrow']; // (what a build, a stance or a close skirt adds to the clips)
// the clips of motion 2; run again on the same doc, the ones it made follow the new body
const WAY_OF = { elephantine: 'heavy', stone: 'stiff', avian: 'smooth', cephalopod: 'smooth', fungal: 'waddle', moth: 'smooth', ogre: 'heavy', troll: 'heavy', cyclops: 'heavy', minotaur: 'heavy', bugbear: 'heavy', stone_golem: 'stiff', flesh_golem: 'stiff', skeleton: 'stiff', zombie: 'stiff', mummy: 'stiff', goblin: 'spring', kobold: 'spring', imp: 'spring', ratfolk: 'prowl', werewolf: 'prowl', gnoll: 'prowl', ghoul: 'prowl', gargoyle: 'prowl', dark_elf: 'smooth', vampire: 'smooth', lich: 'smooth', wraith: 'smooth', banshee: 'smooth', hag: 'gentle', satyr: 'spring', orc: 'stout', hobgoblin: 'brisk' };
const grown = (age, way) => { if (age < 18) throw new Error(`way '${way}' is a grown-up's walk: age must be 18 or more (got ${age}). Try 'spring' or 'easy'`); };
export const wayOf = (p) => p.way || (p.build && p.buildStrength !== 0 ? BUILDS[p.build].way : null) || WAY_OF[p.species] || (p.age < 13 ? 'child' : p.age >= 68 ? 'gentle' : p.weight > 0.55 ? 'stout' : 'easy');
function motion2(state, p, r, shapes) {
  const kinds = p.clips === false ? [] : p.clips === true || p.clips == null ? ['idle', 'walk'] : [p.clips].flat(); for (const k of kinds) if (!MOVES.includes(k)) throw new Error(`add_person.clips: no clip '${k}'. true, false or a list from ${MOVES.join(', ')}`);
  const wide = Math.max(...['hips', 'belly'].map((id) => shapes.find((s) => s.id === id)?.radii[0] || 0)), girth = r5(wide * (r.over || r.dress ? 1.12 : 1.04) + 0.02), way = wayOf(p), B = state.person.build, G = (id) => shapes.find((s) => s.id === id), pad = 0.03 + (r.over ? 0.03 : 0); if (way === 'strut') grown(p.age, 'strut');
  const own = { ...(DRESSES[r.dress?.kind]?.hug ? { narrow: r.dress.kind === 'mermaid' ? 0.78 : 0.72 } : {}), ...(p.stance && p.stance !== 'ease' ? { stance: p.stance } : {}), ...(B && BUILDS[B.kind].arms ? { arms: r5(BUILDS[B.kind].arms * Math.min(1, B.k)) } : {}), ...(STANCES[p.stance]?.hands ? { hold: rv([G('hips').center[0] + (G('hips').radii[0] * 0.55 + G('belly').radii[0] * 0.45) + pad, G('hips').center[1] * 0.4 + G('belly').center[1] * 0.6, G('hips').center[2] + 0.015]) } : {}) }; state.person = { ...state.person, motion: 2, way, girth, ...own };
  // the second pair's fingers get hinges like the first pair's: they curl toward the palm that faces down as drawn
  const by = new Map(state.bones.map((b) => [b.name, b]));
  for (const s of ['L', 'R']) { const h = by.get(`handB.${s}`), i = by.get(`indexB1.${s}`), l = by.get(`littleB1.${s}`); if (!h || !i || !l) continue;
    const A = norm(sub(h.tail, h.head)), W = sub(i.head, l.head), palm = norm(cross(A, W)), down = palm[1] < 0 ? palm : scale(palm, -1), side = norm(sub(W, scale(A, dot(W, A))));
    for (const f of ['thumb', 'index', 'middle', 'ring', 'little']) for (const k of [1, 2, 3]) { const b = by.get(`${f}B${k}.${s}`); if (!b || b.joint) continue; const d = norm(sub(b.tail, b.head)), to = f === 'thumb' ? norm(add(scale(down, 0.55), scale(side, -0.85))) : down, [min, max] = LIMITS[f === 'thumb' ? 'thumb' : 'finger'][k - 1]; b.joint = { type: 'hinge', axis: rv(norm(cross(d, sub(to, scale(d, dot(to, d)))))), min, max }; } }
  for (const b of state.bones) if (b.role === 'finger' && b.joint) b.slack = true;
  for (const c of state.clips) if (c.motion === 2) { for (const k of EXTRA) delete c[k]; Object.assign(c, { way: c.ownWay || way, girth, ...own }); }
  for (const k of kinds) if (!state.clips.some((c) => c.name === k)) state.clips.push(motionClip(state, { kind: k }));
}
export function motionClip(state, p) {
  const c = { name: p.name || p.kind, procedural: p.kind, speed: p.speed ?? 1, amount: p.amount ?? 1, loop: true, planted: true, motion: 2, way: p.way || state.person.way, girth: state.person.girth, ...Object.fromEntries(EXTRA.filter((k) => state.person[k] != null).map((k) => [k, state.person[k]])), ...(p.way ? { ownWay: p.way } : {}) }; if (c.way === 'strut') grown(state.person.age, 'strut');
  const m = personMotion(c.procedural, new Map(state.bones.map((b) => [b.name, b])), c); if (!m) throw new Error(`${c.name}: this skeleton lost a bone that walking needs (hips, spine, chest, neck, head, both arms and legs)`);
  return Object.assign(c, { ground: { stride: m.stride, speed: m.speed } });
}
export { WAYS as PERSON_WAYS, MOVES as PERSON_MOVES };

// guide shapes: never meshed; gestures read where the eyes, head, trunk and limbs are from them
function guides(body, o) {
  const D = body.D, W = D.ww, J = D.wj, P = body.P, T = body.T, bones = new Map(body.bones.map((b) => [b.name, b])), box = (ok, r = D.meshes.body.v) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = r[0]; i < r[1]; i++) if (ok(T[i * 3], T[i * 3 + 1], T[i * 3 + 2])) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i * 3 + c]); hi[c] = Math.max(hi[c], P[i * 3 + c]); } return { c: lo.map((x, c) => (x + hi[c]) / 2), r: lo.map((x, c) => (hi[c] - x) / 2) }; };
  void o; const out = [], S = (id, s) => out.push({ id, mode: 'add', guide: true, group: 'person_guide', ...s });
  for (const s of ['L', 'R']) { const e = box(() => true, D.meshes[s === 'L' ? 'eyeL' : 'eyeR'].v); S(`eye.${s}`, { kind: 'sphere', center: rv(e.c), radius: r5(Math.max(...e.r)), bone: `eye.${s}` }); }
  const h = box((x, y, z) => y > 6 && Math.abs(x) < 0.76 && (y > 6.7 || z > 0.4)); S('head', { kind: 'ellipsoid', center: rv(h.c), radii: rv(h.r), bone: 'head' });
  for (const [id, bone, y, k] of [['hips', 'hips', 0.7, 1.3], ['belly', 'spine', 2.1, 1.3], ['chest', 'chest', 4.2, 1.5]]) { const b = box((x, yy) => Math.abs(yy - y) < 0.2 && Math.abs(x) < 1.75), m = body.s * k; S(id, { kind: 'ellipsoid', center: rv(b.c), radii: rv([b.r[0] * 1.05, m, b.r[2] * 1.05]), bone }); }
  const bi = new Map(D.bones.map((b, i) => [b, i]));
  for (const n of ['neck', ...['L', 'R'].flatMap((x) => ['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot'].map((q) => `${q}.${x}`))]) {
    const b = bones.get(n), d = norm(sub(b.tail, b.head)), L = Math.hypot(...sub(b.tail, b.head)), k = bi.get(n), l = [];
    for (let i = D.meshes.body.v[0]; i < D.meshes.body.v[1]; i++) { let w = 0; for (let q = 0; q < 4; q++) if (J[i * 4 + q] === k) w += W[i * 4 + q]; if (w < 150) continue; const v = sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], b.head), t = dot(v, d); if (t > 0.15 * L && t < 0.85 * L) l.push(Math.hypot(...sub(v, scale(d, t)))); }
    l.sort((a, b2) => a - b2); S(`limb:${n}`, { kind: 'capsule', from: `${n}.head`, to: `${n}.tail`, radius: r5(l.length ? l[Math.floor(l.length * 0.6)] : L * 0.2), bone: n });
  }
  return out;
}
export { human, targetsFor };
