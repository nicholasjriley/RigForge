// The lite profile (RF_PROFILE=lite): rig-forge for small local models (4-12B, 8-32k context) over MCP.
// The full profile is unchanged; this one changes what the model has to hold in its head:
//   - 11 tools with short schemas (~1k tokens of tool list instead of ~2.5k), a ~1.5k-token quickstart instead of the
//     22k-token catalog (per-op params and topics on demand)
//   - every reply is short: score, the few problems that matter with their fix, and ONE "next" step
//   - forgiving input: ops as a JSON string or a single object, common field-name slips (start/end, pos, colour),
//     vectors as "0,1,0", 'cube', 'X' are corrected and reported instead of refused
//   - quality guards: a connectivity audit is switched on for machines (floating parts are the commonest small-model
//     fault), export refuses below a score unless forced, text views (look) for models that can't see images
import fs from 'node:fs';
import { learnedBlock, learnedForOps } from './learned.js';
import path from 'node:path';
import { OPS, opDocs } from '../core/ops.js';
import { GESTURES } from '../core/gestures/index.js';
import { crystalPoints } from '../core/gestures/magic.js';
import { listBases, findBase, baseLine } from './bases.js';
import { closestName } from '../core/math.js';
import { TEMPLATES } from '../core/skeleton.js';
import { PARTS, partCatalog } from './parts.js';
import { KINDS as BIRD_KINDS, birdOps } from '../kit/bird.mjs';

export const LITE = process.env.RF_PROFILE === 'lite';
export const EXPORT_MIN_SCORE = 80;
// warnings that are visible defects in the GLB: export refuses them whatever the score (force:true overrides)
export const EXPORT_BLOCKERS = ['floating', 'below-ground', 'overlap', 'clash', 'clip-clash', 'build'];

export const QUICKSTART = `RIG FORGE (lite) - build 3D models that move (rigged, animated GLB files) by sending small JSON ops.

AXES: metres. +Y is up, the ground is y = 0. The model faces +Z (its front). Its LEFT is +X, its right is -X.

START HERE: new_model {doc:'rover', type:'vehicle'} builds a working base in one call (body, wheels, a drive clip).
  types: vehicle (wheels: 4 or 6), buggy (off-road: big wheels, roll bar), walker (a two-legged robot or mech), prop,
  crystal (a floating being of faceted crystals), or a creature: person (a believable human: face, hair, clothes), humanoid (a goblin, a toy),
  quadruped, bird, fish, serpent, spider, crab, insect, octopus. Robots and mechs: walker or vehicle, not humanoid. size:[width, height, length] in metres. Then add to it (steps 3-8).

STEPS - one small step per call. Every reply has the score, the problems that matter and a "next" hint: read it.
1 SKELETON, by hand instead of new_model (bones are the pieces that move).
  Machine: apply_ops {doc:'cart', ops:[{op:'add_bone', name:'root', head:[0,0,0], tail:[0,0.3,0]},
           {op:'add_bone', name:'body', parent:'root', head:[0,0.6,0], tail:[0,0.6,0.5]}]}
  Creature: apply_ops {doc:'wolf', ops:[{op:'new_skeleton', template:'quadruped', flesh:true}]} gives bones AND a body.
           templates: ${Object.keys(TEMPLATES).join(', ')}.
  Head: {op:'add_creature_head', kind:'dragon'} (style:'real': then face_clip). Wings: add_feathered_wing, add_membrane. Scales: add_skin.
  The animal again: {op:'copy_body', from:'hips', as:'b', move:[1,0,0], scale:0.7}.
2 SHAPE. Machines: add_solid on a bone, e.g. {op:'add_solid', name:'hull', kind:'box', center:[0,0.8,0],
  size:[1.2,0.5,2.4], bone:'body', chamfer:0.03}. kinds: box {center,size}, cylinder {from,to,radius},
  sphere {center,radius}, cone {from,to,radius}, hull {points:[[x,y,z],...]} wraps points (sloped armour, cabs),
  crystal {center, length, radius, sides?} a faceted gem or shard (or from/to for its long axis).
  Every solid needs a bone, and must touch the part it hangs on (check reports floating parts).
3 READY-MADE PARTS (fast, detailed, already jointed): add_part {doc, part, name, ...}
  - on a surface you name: add_part {doc:'cart', part:'lamp', name:'headlamp', on:'hull', side:'front', uv:[0.8,0.6], mirror:true}
    side = left | right | top | bottom | front | back; uv = where across that side, 0..1 each.
  - at a point: add_part {doc:'cart', part:'wheel', name:'wheel_f', parent:'body', at:[0.8,0.35,1.0], mirror:true}
  parts: ${Object.keys(PARTS).join(', ')}. guide {topic:'parts'} lists each one's params.
4 JOINTS (how a bone may move): {op:'set_joint', bone:'arm', type:'hinge', axis:'x', min:-45, max:90}.
  hinge = degrees about an axis, slide = metres along it, fixed. add_part wheels, turrets, hatches come jointed.
5 ANIMATION: {op:'add_clip', name:'drive', duration:2, keys:{'wheel_f.L':[[0,0],[2,360]], turret:[[0,0],[1,30],[2,0]]}}
  a key is [seconds, value]. Creatures: {op:'procedural_clip', kind:'walk'} (idle, walk, run, trot, wave...).
  GESTURES do the animation for you by name: {op:'gesture', kind:'wave'}, {op:'gesture', kind:'nod', into:'walk'},
  {op:'gesture', kind:'drip', from:'tap.tail'}, {op:'gesture', kind:'smoke', from:'chimney.tail'}. 138 kinds
  (people, goblins, machines, footprints, liquids, plants, smoke...): guide {ops:['gesture']}. Try one before add_clip.
  A LIGHT that turns on: add_solid {switchable:true, bone} then add_clip {lights:{<solid name>:[[0,0],[0.4,1]]}}.
  A PART that appears or vanishes (a flash, a panel, debris): add_clip {visible:{<solid or 'name_*'>:[[0,true],[0.5,false]]}}.
  LAYERS (doors, lights, damage playing at once): add_clip {layer:'Mechanical'}; check warns layer-clash if two layers key one bone.
  A GLOW that pulses or a FADE: add_clip {materials:{<material>:{emissiveStrength:[[0,1],[0.5,0],[1,1]], opacity:[[0,1],[1,0]]}}}
  (not every engine plays these: an on/off that must work everywhere is a switchable light).
6 SEE IT: look {doc} = text views (front/side/top letter maps, sizes); render {doc} = a picture.
7 check {doc}: score 0-100 and problems, each with its fix. Fix the first one, check again.
8 export_glb {doc} once the score is ${EXPORT_MIN_SCORE}+.

FIXING: undo {doc} takes back your last step (a whole add_part or apply_ops call). A name can be used once; edit_solid {name, set:{...}} changes a solid.
get_doc {doc} lists bones, parts and clips. guide {ops:['add_solid']} gives one op's exact params.
EXAMPLES: example {} lists finished models; example {name} shows one's ops to copy and adapt.
QUALITY: stand it on the ground (lowest point y = 0). Keep left and right symmetric (mirror:true). Make every part
touch the one it hangs on. Give every moving bone a joint with limits. Add at least one clip. Check before export.`;

const TOPICS = {
  parts: () => `ADD_PART: ready-made machine parts. Surface parts take on/side/uv (a point ON that part's real surface, found by
a ray) or at:[x,y,z]; mirror:true builds both sides (.L/.R). The reply lists what was made (bones to animate).\n\n${partCatalog()}`,
  machines: () => `MACHINES (vehicles, robots, turrets):
- root bone at the ground, a body bone above it; every moving piece (wheel, turret, arm, door) gets its own bone
  whose head is the pivot; parent it to what carries it.
- add_solid shapes on bones (box/cylinder/hull...); use add_part for wheels, turrets, hatches, lamps, vents, plates.
- set_joint per moving bone: hinge {axis:'x'|'y'|'z', min, max} (deg), slide {axis, min, max} (m). Spinning wheels: no limits.
- Key hinges and slides with one number per key: keys:{arm:[[0,0],[1,60],[2,0]]}.
- check reports parts that collide when a joint moves (clash: move the part, or use the offered set_joint fix: a when gate on the joint that clears it keeps all the travel), parts that float.
- Rotation signs: about +X a positive angle tips the front down (a boom pointing forward is raised by NEGATIVE
  angles); about +Y positive turns the front toward +X (left); wheels roll forward with positive angles about x.`,
  creatures: () => `CREATURES: start from a template with flesh:true (a ready body) and ik:true (walking legs):
  {op:'new_skeleton', template:'quadruped', flesh:true}. templates: ${Object.entries(TEMPLATES).map(([k, t]) => `${k} (${t.summary})`).join('; ')}.
- procedural_clip {kind:'idle'|'walk'|'run'|'trot'|'wave'|'wag'|'slither'|'swim'|...} makes standard animations.
- A being made of crystal, stone, metal or other HARD pieces is not flesh: new_model {type:'crystal'}, or add_bone + add_solid
  (kind crystal / sphere / box / hull) on the bones, with color and material on each solid.
- GESTURES act it out by name, and stack: one apply_ops can add several to the same clip, e.g.
  [{op:'gesture', kind:'wave', into:'walk'}, {op:'gesture', kind:'footprints', into:'walk'}, {op:'gesture', kind:'sweat', into:'walk'}].
  guide {ops:['gesture']} lists all 134 (people, goblins, footprints, mud, liquids, breath, tails, smoke...).
- Change the body: flesh_bone {bones:['upperLeg.L'], radius:0.08, mirror:true} thickens a limb, add_shape adds a blob (sphere/ellipsoid/capsule) that
  blends in, edit_shape changes one. Keep shapes touching or they come out as separate pieces.
- guide {ops:['new_skeleton']} lists the template params (legs, tail, wings...).`,
  bases: () => { const b = listBases(); return `BASES: ready-made starting models for new_model {doc, type}. Built-in types: ${MODEL_TYPES.join(', ')}.
Saved bases:${b.length ? '\n' + b.map((x) => '- ' + baseLine(x)).join('\n') : ' none yet'}
No base fits your brief? Build it once (new_model with the closest type, reshape it), then save_base {doc, type, description, aliases?}:
new_model {type} starts from it from then on (for you and any later model).`; },
  animation: () => `ANIMATION:
- add_clip {name, duration, keys:{bone:[[t, value], ...]}, loop?:true, interp?:'smooth'|'ease'|'linear'}.
  hinge/slide bones: value = one number (deg or m). Other bones: [x,y,z] euler degrees.
- Named motions and effects: gesture {kind:'wave'} | {kind:'nod', into:'walk'} | {kind:'drip', from:'tap.tail'} |
  {kind:'footprints', into:'walk'} | {kind:'smoke', from:'chimney.tail'}. 138 kinds (acting, goblin, mech, ground,
  fluids, organic, air); it finds the bones itself. guide {ops:['gesture']} lists them. Try this first.
- Your own gesture (tip a hat, wave, pick up, look round): beat_clip {name, duration, base?:'ride', beats:[{bone, at:[start,end], rotate:[x,y,z] | value:n | move:[x,y,z] | reach:'hat.head' | carry:'lowerArm.R' | back:true, ease?:'smooth'|'snap'|'anticipate'|'reach'|'soft'}]}.
  reach takes an IK target to a point on another bone and HOLDS it there while that bone moves; back returns to the base pose. No maths needed.
- A looping clip should end where it starts (same value at 0 and duration).
- Creatures: procedural_clip {kind:'walk'} etc. Legged machines with IK legs (add_part leg): gait_clip {pattern:'walk'}.
- Quadruped crouch with paws planted: add_ik on the 4 legs (orient:'bind', mirror:true), procedural clips ik:false, then
  a beat_clip that moves hips down and pitches the chest (IK on): the paws stay on their targets.
- A row of moving parts: add_bone {name:'flip', pattern:{count:8, step:[0.05,0,0]}} -> flip_1..8, then
  beat_clip beats [{bones:'flip_*', stagger:0.06, rotate:[40,0,0], at:[0,0.2]}, ...]: a wave down the row.
- render {doc, clip, t} or look shows the bind pose only; render shows poses.`,
  fixing: () => `FIXING PROBLEMS (check):
- floating: parts touch nothing that leads to the main body: move them until they touch, or add a bracket.
- overlap: two parts on different bones sit inside each other: move one, or allow_overlap {a, b, why, max} if it is meant (a pin in a hole; max is the overlap in cm^3, 50 at most, and required in this profile).
- clash: a joint at its limit drives a part into another: move the part, or use the offered fix (set_joint, or move_joint when the parts meet at the hinge line).
- z-fight: two declared-overlap parts share a face: apply the offered edit_solid translate (0.5 mm).
- z-fight-faces: solids share a flush face (glass and frame, trim and wall): apply the offered settings {zfightFix:'recess'}.
- hidden-mover: a moving part stays buried in still geometry: move it out; if it is internal by design, settings {internalParts:[name]}.
- below-ground: something goes under y = 0: raise the root or that part.
- clip-seam: a looping clip does not end where it starts: make the last key equal the first.
- too-thin / flex problems (creatures): thicken the flesh (flesh_bone radius) or follow the offered fix op.
Apply an offered fix op exactly as given with apply_ops.`,
  conventions: () => `CONVENTIONS: metres, +Y up, the model faces +Z, its left is +X. Sided names end in .L/.R (left/right).
mirror:true on an op or add_part builds the other side too. Joint refs: "bone.head", "bone.tail", "bone.mid",
"bone@0.3" (0.3 of the way along) can be used instead of [x,y,z] in most ops. Colours: '#rrggbb' or names.`,
  ops: () => `ALL OPS (guide {ops:['name']} for params):\n${Object.entries(OPS).map(([k, o]) => `${k}: ${(o.summary || '').split(/(?<=\.)\s/)[0].slice(0, 110)}`).join('\n')}`,
};
// Never an empty answer: a small model asked guide {topic:'parts', ops:['create']} seventeen times and got {} each time.
// ---------- gestures, sized for a small model's context ----------
// The full catalogue (guide {ops:['gesture']} in the full profile) is ~100k characters: it would fill a 16k context
// several times over. Lite gives the kind names by family, and one kind's params on request.
const firstSentence = (s) => String(s || '').split(/(?<=\.)\s/)[0];
export function gestureCatalog() {
  const by = {};
  for (const [k, d] of Object.entries(GESTURES)) (by[d.family] ||= []).push(k);
  return `GESTURES: finished motion or effect by name; it finds the bones itself. apply_ops {doc, ops:[{op:'gesture', kind, ...}]}.
${Object.entries(by).map(([f, ks]) => `${f}: ${ks.join(', ')}`).join('\n')}
Effects MAKE THEIR OWN PARTS: footprints, mud_splat, snow_prints, sweat, drip, smoke, sparks... add the prints, drops or
puffs themselves, so do not build them with add_shape or add_part. Several stack in one apply_ops.
Every kind takes: into:'walk' (add it to that clip), amount (0.5 small, 2 big), speed, seed.
Examples: {op:'gesture', kind:'wave'} | {op:'gesture', kind:'nod', into:'walk'} | {op:'gesture', kind:'drip', from:'tap.tail'} | {op:'gesture', kind:'footprints', into:'walk'}
Floating things: {op:'gesture', kind:'hover', height:0.3} then {op:'gesture', kind:'orbit', into:'hover', shape:'crystal', count:5} (orbit makes the pieces).
One kind's params: guide {ops:['gesture.drip']}.`;
}
export function gestureOne(kind, level = 'medium') {
  const d = GESTURES[kind];
  if (!d) return null;
  if (level === 'light') return `gesture ${kind} (${d.family}): ${firstSentence(d.summary)}\n  params: ${Object.entries(d.params || {}).map(([n, sp]) => n + (sp.required ? '*' : '')).join(', ') || 'none'} (+ into, amount, speed, seed)\n  e.g. ${JSON.stringify(d.example || { op: 'gesture', kind })}`;
  const ps = Object.entries(d.params || {}).map(([n, sp]) => `  ${n}${sp.required ? ' (REQUIRED)' : ''}${sp.default !== undefined ? ` = ${JSON.stringify(sp.default)}` : ''}${sp.enum ? ` (one of ${sp.enum.join('|')})` : ''}: ${firstSentence(sp.desc)}`);
  return `gesture ${kind} (${d.family}): ${d.summary}
params:${ps.length ? '\n' + ps.join('\n') : ' none of its own'}
  plus into, amount, speed, seed, name, duration, loop${['air', 'fluids'].includes(d.family) ? ", detail ('game' = cheap effect parts), particles (most alive at once), rest ('hidden' = seen only while its clip plays), start, stop (seconds it appears between)" : ''}
example: apply_ops {doc:'my_model', ops:[${JSON.stringify(d.example || { op: 'gesture', kind })}]}`;
}

// ---------- reply levels: light (browsing: what it is, the param names), medium (each param in a line), full (all) ----------
// Every reply stays in the conversation and is resent with each later request, so the default is light.
export const LEVELS = ['light', 'medium', 'full'];
// auto (the default): one op asked about = about to use it = medium; several = browsing = light
export const levelOf = (a, count = 2) => { const l = String(a?.level || process.env.RF_REPLY_LEVEL || 'auto').toLowerCase(); return LEVELS.includes(l) ? l : count === 1 ? 'medium' : 'light'; };
function opDocText(names, level) {
  if (level === 'full') return JSON.stringify(opDocs(names));
  const d = opDocs(names), out = [];
  for (const [n, o] of Object.entries(d)) {
    const ps = Object.entries(o.params || {}).filter(([k]) => !/^(iris|stretchy)$/.test(k) && !(level === 'light' && n === 'add_solid' && k === 'colors')); // (what add_creature_head uses for itself: level 'full' has them)
    if (level === 'light') {
      out.push(`${n}: ${firstSentence(o.summary)}\n  params: ${ps.map(([k, v]) => k + (/\(required\)/.test(v) ? '*' : '')).join(', ') || 'none'}  (* = required)${o.example ? `\n  e.g. ${JSON.stringify(o.example).slice(0, 220)}` : ''}`);
    } else {
      out.push(`${n}: ${o.summary}\n${ps.map(([k, v]) => { const [head, ...rest] = String(v).split(': '); return `  ${k} (${head}): ${firstSentence(rest.join(': ')).slice(0, 110)}`; }).join('\n')}${o.example ? `\n  e.g. ${JSON.stringify(o.example).slice(0, 300)}` : ''}`);
    }
  }
  return out.join('\n') + (level === 'light' ? `\n(level:'medium' says what each param means; level:'full' gives everything)` : '');
}

export function liteGuide(a = {}) {
  const out = [];
  if (a.topic) {
    // several topics at once ("parts|machines|creatures", copied from a topic list): it does not know where to start yet
    const many = String(a.topic).split(/[|,/ ]+/).filter((x) => TOPICS[x.toLowerCase()]).length > 1;
    const tn = many ? '__start' : (String(a.topic).toLowerCase().split(/[|,/ ]+/).find((x) => TOPICS[x] || x.startsWith('gesture')) || String(a.topic).toLowerCase()).trim(), TA = { creature: 'creatures', animal: 'creatures', machine: 'machines', vehicle: 'machines', part: 'parts', anim: 'animation', animations: 'animation', clip: 'animation', clips: 'animation', fix: 'fixing', op: 'ops' };
    if (tn === '__start') { out.push(QUICKSTART); } else if (tn === 'gesture' || tn === 'gestures') { out.push(gestureCatalog()); } else {
    const t = TOPICS[tn] || TOPICS[TA[tn]];
    out.push(t ? t() : `no topic '${a.topic}'. topics: ${Object.keys(TOPICS).join(', ')}, gestures`);
    }
  }
  if (a.ops != null) {
    let names = [a.ops].flat().map(String).filter(Boolean);
    const nAsked = names.length; // (for the level: one op asked about = about to use it)
    // gestures: 'gesture' -> the compact catalogue; 'gesture.drip' or a bare kind name 'drip' -> that kind
    const gk = (n) => { const m = /^gestures?[.:](.+)$/.exec(n); return m ? m[1] : !OPS[n] && GESTURES[n] ? n : null; };
    for (const n of names) {
      if (n === 'gesture' || n === 'gestures') out.push(gestureCatalog());
      else if (gk(n)) { const g = gestureOne(gk(n), levelOf(a, nAsked)); out.push(g || `no gesture kind '${gk(n)}'${closestName(gk(n), Object.keys(GESTURES)) ? `; did you mean '${closestName(gk(n), Object.keys(GESTURES))}'?` : ''}. guide {ops:['gesture']} lists them.`); }
    }
    names = names.filter((n) => n !== 'gesture' && n !== 'gestures' && !gk(n));
    const isType = (n) => MODEL_TYPES.includes(String(n).toLowerCase()) || ['robot', 'mech', 'car', 'truck', 'tank', 'rover'].includes(String(n).toLowerCase());
    const known = names.filter((n) => OPS[n]), parts = names.filter((n) => !OPS[n] && PARTS[n]), types = names.filter((n) => !OPS[n] && !PARTS[n] && isType(n)), other = names.filter((n) => !OPS[n] && !PARTS[n] && !isType(n));
    if (types.length) out.push(`${types.join(', ')}: a model type. Start it with new_model {doc:'name', type:'${types[0]}'}. Types: ${MODEL_TYPES.slice(0, 14).join(', ')}...`);
    if (known.length) out.push(opDocText(known, levelOf(a, nAsked)));
    if (parts.length) out.push(`${parts.join(', ')}: add_part parts, not ops:\n${partCatalog(parts)}`);
    const gHint = other.map((n) => closestName(n, Object.keys(GESTURES))).filter(Boolean);
    if (gHint.length) out.push(`gesture kinds with names like that: ${[...new Set(gHint)].join(', ')} (guide {ops:['gesture.${gHint[0]}']})`);
    if (other.length) out.push(`not op names: ${other.join(', ')}. A model starts with new_model {doc, type} (or apply_ops with add_bone). Op names: ${Object.keys(OPS).join(', ')}.`);
  }
  if (!out.length) out.push([quickstartText(), learnedBlock('lite')].filter(Boolean).join('\n\n') + `\n\nMORE: guide {topic: ${Object.keys(TOPICS).join(' | ')}}`);
  const lessons = a.ops != null ? learnedForOps([a.ops].flat().map(String), 'lite') : [];
  if (lessons.length) out.push(`learned from test runs:\n${lessons.map((t) => '- ' + t).join('\n')}`);
  return { text: out.join('\n\n') };
}

// ---------- new_model: a working base in one call ----------
// The hardest step for a small model is the first: it browsed other docs, chose a quadruped skeleton for a rover and
// put a box under the ground. A scaffold gives it a correct, connected, animated base to add to instead.
// words for a real human: add_person makes the whole of one
const PEOPLE = { human: {}, person: {}, man: { sex: 'male' }, woman: { sex: 'female' }, boy: { sex: 'male', age: 9 }, girl: { sex: 'female', age: 9 }, child: { age: 8 }, kid: { age: 8 }, teenager: { age: 16 }, old_man: { sex: 'male', age: 74 }, old_woman: { sex: 'female', age: 74 } };
const CREATURES = { humanoid: ['humanoid'], character: ['humanoid'], creature: ['humanoid'], goblin: ['humanoid'], orc: ['humanoid'], troll: ['humanoid'], dwarf: ['humanoid'], elf: ['humanoid'], monster: ['humanoid'], zombie: ['humanoid'], quadruped: ['quadruped'], dog: ['quadruped'], wolf: ['quadruped'], horse: ['quadruped'], cat: ['quadruped'], animal: ['quadruped'],
  bird: ['bird'], fish: ['fish'], serpent: ['serpent'], snake: ['serpent'], spider: ['arthropod', 'spider'], crab: ['arthropod', 'crab'], insect: ['arthropod', 'insect'], bug: ['arthropod', 'insect'], scorpion: ['arthropod', 'scorpion'],
  centipede: ['arthropod', 'centipede'], arthropod: ['arthropod', 'crab'], octopus: ['tentacled'], squid: ['tentacled'], tentacled: ['tentacled'] };
// the first gesture a new creature's hint suggests (each checked on its template, into its main clip)
const STARTER = { humanoid: 'wave', quadruped: 'footprints', bird: 'breathe', fish: 'bubbles', serpent: 'tongue_flick', arthropod: 'antenna_whip', tentacled: 'tentacle_curl' };
const CLIP_FOR = { humanoid: ['idle', 'walk'], quadruped: ['idle', 'trot'], bird: ['flap'], fish: ['swim'], serpent: ['slither'], arthropod: ['scuttle'], tentacled: ['undulate'] };
// Proportions for the creature words a builder expects to differ (a dwarf is not a 1.8 m adult), and new_model's size
// [w, h, l] mapped onto the template's own params. Humanoid height is the top of the head; a quadruped's height is the
// withers, about 1/1.45 of the fleshed model's top, and its length the body, about half of nose to tail tip.
const WORD_PARAMS = {
  dwarf: { height: 1.35, headSize: 1.15, legLength: 0.75, neckLength: 0.75, shoulderWidth: 1.3, hipWidth: 1.2 },
  troll: { height: 2.5, headSize: 1.1, armLength: 1.25, shoulderWidth: 1.35, hipWidth: 1.2 },
  elf: { height: 1.9, legLength: 1.1, shoulderWidth: 0.9, hipWidth: 0.9 },
  goblin: { height: 1.0, headSize: 1.6, legLength: 0.85 },
  orc: { height: 1.95, shoulderWidth: 1.25, armLength: 1.1 },
  dog: { height: 0.55, length: 0.8 },
  cat: { height: 0.28, length: 0.45, tailLength: 1.3 },
  horse: { height: 1.55, length: 1.5, neckLength: 1.3 },
};
function creatureParams(word, template, style, size) {
  const params = { ...(style ? { style } : {}), ...(WORD_PARAMS[word] || {}) };
  const h = size?.length === 3 ? size[1] : size?.length === 1 ? size[0] : null, l = size?.length === 3 ? size[2] : null;
  const r2 = (v) => Math.round(v * 1000) / 1000;
  let note = '';
  if (h > 0 && template === 'humanoid') { params.height = r2(h); note = ` (size: ${params.height} m to the top of the head)`; }
  else if (h > 0 && template === 'quadruped') {
    params.height = r2(h / 1.45); if (l > 0) params.length = r2(l / 2);
    note = ` (size: withers ${params.height} m${l > 0 ? `, body ${params.length} m` : ''}, so about ${r2(h)} m tall${l > 0 ? ` and ${r2(l)} m nose to tail tip` : ''}: inspect or look to check)`;
  } else if (size) note = ` (size was not applied to the ${template} template: set new_skeleton params, guide {ops:['new_skeleton']})`;
  else if (WORD_PARAMS[word]) note = ` (${word} proportions: ${Object.entries(WORD_PARAMS[word]).map(([k, v]) => `${k} ${v}`).join(', ')})`;
  return { params, note };
}
const CRYSTAL_WORDS = /^(crystal|crystal_being|gem|gemstone|shard|elemental|crystalline)$/;
export const MODEL_TYPES = ['vehicle', 'walker', 'prop', 'crystal', ...Object.keys(PEOPLE), ...Object.keys(CREATURES)];
const TYPE_WORDS = { car: 'vehicle', truck: 'vehicle', rover: 'vehicle', tank: 'vehicle', cart: 'vehicle', robot: 'walker', mech: 'walker', biped: 'walker', box: 'prop', crate: 'prop', object: 'prop' };
// a word new_model already answers with a built-in base (vehicle, rover, dog, person, crystal...): no saved base may take it
export function builtinWord(w) {
  const t = String(w || '').toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/s$/, '');
  return MODEL_TYPES.includes(t) || !!TYPE_WORDS[t] || !!CREATURES[t] || CRYSTAL_WORDS.test(t) || /bugg|off.?road|jeep|atv|dune|4x4|rally/.test(t);
}
// the quickstart with the bases saved so far (QUICKSTART is fixed at load; a base saved since still shows here)
export function quickstartText() {
  const b = listBases();
  // (names only, once: with a hundred bases the aliases cost ~1k tokens on every request; new_model finds aliases anyway)
  const q = b.length ? QUICKSTART.replace('crystal (a floating being of faceted crystals), or a creature:', 'crystal (a floating being of faceted crystals), one of the READY BASES below, or a creature:') : QUICKSTART;
  // (the crowd models share a prefix: list their words once)
  const names = b.map((x) => x.type).sort(), low = names.filter((n) => n.startsWith('lowpoly_')).map((n) => n.slice(8));
  const listed = names.filter((n) => !n.startsWith('lowpoly_')).join(', ') + (low.length ? `; ultra low poly for crowds, typed lowpoly_<word>: ${low.join(', ')}` : '');
  return q + (b.length ? `\n\nREADY BASES (new_model {type:'<word>'} starts from one; synonyms work too): ${listed}. guide {topic:'bases'} describes them; save_base adds yours.` : '\n\nNo base fits? Build one and save_base it (guide {topic:\'bases\'}).');
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const R3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);
// -> { ops, parts: [add_part args], after: [ops once the parts exist], summary, next }
// A bird from the bird kit (kit/bird.mjs) by filling a species card: the "pick, dress and animate" role a small model
// does well (docs/LOCAL_AI.md). The card is read leniently and what was read is said: a JSON string, a bird word for
// the kind, size for D, one colour for the whole plumage, clips as a list of names.
const BIRD_WORDS = { songbird: 'songbird', robin: 'songbird', sparrow: 'songbird', finch: 'songbird', tit: 'songbird', wren: 'songbird', thrush: 'songbird', starling: 'songbird', jay: 'songbird', blackbird: 'songbird', passerine: 'songbird',
  raptor: 'raptor', eagle: 'raptor', hawk: 'raptor', falcon: 'raptor', buzzard: 'raptor', vulture: 'raptor', condor: 'raptor', osprey: 'raptor',
  waterfowl: 'waterfowl', duck: 'waterfowl', goose: 'waterfowl', swan: 'waterfowl', wader: 'wader', heron: 'wader', stork: 'wader', egret: 'wader', flamingo: 'wader', ibis: 'wader',
  big: 'big', gamebird: 'big', turkey: 'big', chicken: 'big', hen: 'big', rooster: 'big', pheasant: 'big', grouse: 'big', peacock: 'big' };
const PLUMAGE = ['plumage', 'head', 'wing', 'rump', 'scapular', 'tail', 'fan', 'primaries'];
export function birdCard(doc, a = {}, word = '') {
  const notes = [];
  let src = a.species ?? a.card ?? {};
  if (typeof src === 'string') { try { src = JSON.parse(src); notes.push('species was a JSON string: parsed it'); } catch { notes.push(`species '${src}' read as the bird's name`); src = { name: src }; } }
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error("species: a card object, e.g. {name:'robin', kind:'songbird', D:2, colors:{plumage:'#7b6c4c', under:'#ece8de'}}");
  const card = structuredClone(src);
  if (card.kind != null && !BIRD_KINDS[card.kind]) {
    const k = BIRD_WORDS[String(card.kind).toLowerCase()] || closestName(String(card.kind), Object.keys(BIRD_KINDS));
    if (!k) throw new Error(`species.kind: one of ${Object.keys(BIRD_KINDS).join(', ')}`);
    notes.push(`kind '${card.kind}' read as '${k}'`); card.kind = k;
  }
  if (card.kind == null && BIRD_WORDS[word]) { card.kind = BIRD_WORDS[word]; if (word !== card.kind) notes.push(`type '${word}' read as kind '${card.kind}'`); }
  card.kind ??= 'songbird';
  if (card.name == null) card.name = doc;
  if (card.D == null) {
    const sz = a.size != null ? [a.size].flat().map(Number) : null, D = card.length ?? card.size ?? (sz ? (sz.length === 3 ? sz[2] : sz[0]) : null);
    card.D = Number(D) > 0 ? Number(D) : BIRD_KINDS[card.kind].D0;
    notes.push(`D (bill tip to tail tip) ${card.D} m${D == null ? `, the ${card.kind} default` : ''}`);
  } else if (!(Number(card.D) > 0)) throw new Error(`species.D: the length bill tip to tail tip in metres (> 0), got ${JSON.stringify(card.D)}`);
  else card.D = Number(card.D);
  delete card.length; if (typeof card.size !== 'object') delete card.size;
  // one colour for the whole bird, and the belly
  const col = card.color ?? card.colour ?? a.color;
  if (typeof col === 'string') { card.colors = { ...Object.fromEntries(PLUMAGE.map((k) => [k, col])), ...(card.colors || {}) }; notes.push(`color ${col} read as the plumage (${PLUMAGE.join(', ')})`); }
  delete card.color; delete card.colour;
  const belly = card.belly ?? card.under;
  if (typeof belly === 'string') { card.colors = { ...(card.colors || {}), under: belly, throat: belly, undertail: belly }; notes.push(`belly ${belly} read as colors.under, throat, undertail`); }
  delete card.belly; if (typeof card.under === 'string') delete card.under;
  // clips: a list of names keeps those (and drops the kind's others); kind defaults otherwise
  if (Array.isArray(card.clips)) {
    const all = Object.keys(BIRD_KINDS[card.kind].clips), can = card.kind === 'raptor' ? all : [...all, 'run', 'attack', 'display'];
    const ALIAS = card.kind === 'raptor' ? { dive: 'stoop', glide: 'soar', fly: 'flap' } : { walk: 'gait', hop: 'gait', waddle: 'gait', glide: 'fly', flap: 'fly', eat: 'peck' };
    const want = card.clips.map(String), read = want.map((n) => (can.includes(n) ? n : ALIAS[n] || n)), ok = [...new Set(read.filter((n) => can.includes(n)))];
    const bad = want.filter((n, i) => !can.includes(read[i]));
    card.clips = { ...Object.fromEntries(all.map((n) => [n, false])), ...Object.fromEntries(ok.map((n) => [n, {}])) };
    notes.push(`clips [${want.join(', ')}] read as only ${ok.join(', ') || 'none'}${bad.length ? ` (no ${bad.join(', ')}: a ${card.kind} has ${can.join(', ')})` : ''}`);
  }
  return { card, notes };
}
// a built-in word gives a plain starter; where a finished base covers the same subject (its `offer` words), say so
export function scaffold(doc, a = {}) {
  const s = scaffoldFor(doc, a), w = String(a.type || '').toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/s$/, '');
  const b = a.species != null || a.card != null || findBase(a.type) ? null : listBases().find((x) => (x.offer || []).includes(w));
  return b ? { ...s, next: `this is a plain starter; a finished model is ready too: new_model {doc:'${doc}', type:'${b.type}', replace:true} (${b.description.split(':')[0]}). Otherwise: ${s.next}` } : s;
}
function scaffoldFor(doc, a) {
  const t0 = String(a.type || '').toLowerCase().trim();
  const knownWord = (w) => !!(PEOPLE[w] || CREATURES[w] || TYPE_WORDS[w] || MODEL_TYPES.includes(w) || CRYSTAL_WORDS.test(w));
  const t = knownWord(t0) ? t0 : knownWord(t0.replace(/[\s-]+/g, '_')) ? t0.replace(/[\s-]+/g, '_') : t0.replace(/s$/, ''); // ('octopus' is a word, not the plural of 'octopu')
  // an off-road kind gets an off-road build (a small model's "off road buggy" came out the same as a rover)
  const offroad = a.style === 'offroad' || /bugg|off.?road|jeep|atv|dune|4x4|rally|trophy/.test(String(a.type || '').toLowerCase());
  const type = offroad ? 'vehicle' : TYPE_WORDS[t] || t;
  const size = a.size ? [a.size].flat().map(Number) : null;
  const sb = a.species != null || a.card != null ? null : findBase(a.type); // (a species card is a kit bird, whatever the word)
  if (sb) return { ops: structuredClone(sb.ops), parts: [], after: [],
    summary: `a ${sb.type} from ${sb.where === 'yours' ? 'your saved' : 'a shipped'} base: ${sb.description}${size ? ' (bases come at their saved size: size was not applied)' : ''}`,
    next: sb.next || `make it act: gestures by name ({op:'gesture', kind:'nod'}, into:'walk'...: guide {ops:['gesture']}); change it with edit_shape / add_shape; render to see it.` };
  if (CRYSTAL_WORDS.test(type)) {
    // (W is capped by the height: a crystal stays slender whatever box it is given)
    const H = size?.[1] || 1.0, W = Math.min(size?.[0] || H * 0.5, H * 0.6), c = [0, 0.15 + H * 0.5, 0], col = a.color || '#6fd6ff', shards = a.shards != null ? Math.max(0, Math.round(Number(a.shards) || 0)) : 5;
    const solid = (name, from, to, r, color) => ({ op: 'add_solid', name, kind: 'hull', bone: 'body', color, material: 'gloss',
      points: crystalPoints(from.map((v, k) => (v + to[k]) / 2), { length: Math.hypot(...to.map((v, k) => v - from[k])), radius: r, axis: to.map((v, k) => v - from[k]) }) });
    const off = (dx, dy, dz) => [c[0] + dx * W, c[1] + dy * H, c[2] + dz * W];
    return { ops: [
      { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.15, 0] },
      { op: 'add_bone', name: 'body', parent: 'root', head: R3([0, 0.15, 0]), tail: R3([0, 0.15 + H, 0]) },
      solid('crystal_core', off(0, -0.42, 0), off(0, 0.42, 0), W * 0.3, col),
      solid('crystal_left', off(-0.08, -0.15, 0.02), off(-0.6, 0.2, -0.05), W * 0.13, '#9fe9ff'),
      solid('crystal_right', off(0.08, -0.18, 0), off(0.55, 0.22, 0.08), W * 0.14, '#9fe9ff'),
      solid('crystal_front', off(0, -0.22, 0.05), off(0.1, 0.05, 0.5), W * 0.1, '#b8f2ff'),
      { op: 'gesture', kind: 'hover', height: 0.3 },
      ...(shards > 0 ? [{ op: 'gesture', kind: 'orbit', into: 'hover', shape: 'crystal', count: shards, glow: 0.3, color: '#9fe9ff' }] : []),
    ], parts: [], after: [],
      summary: `a floating crystal being: body bone with a faceted core crystal and three smaller ones, hovering 0.3 m up${shards > 0 ? `, ${shards} small crystals circling it` : ''} (clip hover)`,
      next: `add to it: more crystals {op:'add_solid', kind:'crystal', from:[x,y,z], to:[x,y,z], radius:0.05, bone:'body', color:'#9fe9ff'}; a slow turn {op:'gesture', kind:'spin', bone:'body', into:'hover'}${shards > 0 ? '' : `; shards circling it {op:'gesture', kind:'orbit', into:'hover', shape:'crystal', count:5, glow:0.4}`}. (new_model {type:'crystal', shards:N} sets how many circle it, 0 for none.) render to see it.` };
  }
  if (a.species != null || a.card != null || (BIRD_WORDS[type] && !CREATURES[type])) {
    const { card, notes } = birdCard(doc, a, type);
    let made;
    try { made = birdOps(card); } catch (e) { throw new Error(`species card: ${e.message}. A card: {name, kind:'${Object.keys(BIRD_KINDS).join("'|'")}', D (m, bill tip to tail tip), colors:{plumage, under, head, wing, tail, bill...}, clips:[names]}`); }
    const f = made.facts;
    return { ops: [{ op: 'new_skeleton', template: 'bird', species: card }], parts: [], after: [], notes,
      summary: `a ${f.kind} bird from the bird kit (species card '${card.name}'): ${f.D} m bill tip to tail tip, ${f.bones} bones, clips ${f.clips.join(', ')}`,
      next: `change the bird by changing its card: new_model {doc:'${doc}', type:'bird', replace:true, species:{kind:'${card.kind}', D:${card.D}, colors:{plumage:'#..', under:'#..', head:'#..', wing:'#..', tail:'#..', bill:'#..'}, clips:[${f.clips.map((c) => `'${c}'`).join(', ')}]}}; gestures add to its clips ({op:'gesture', kind:'nod', into:'${f.clips[0] || 'idle'}'}). render to see it.` };
  }
  if (PEOPLE[type]) {
    const h = size?.length === 3 ? size[1] : size?.length === 1 ? size[0] : null, seed = a.seed ?? doc; // (the doc's name is the seed: every new person is a different one)
    const op = { op: 'add_person', style: ['natural', 'real', 'stylised', 'lowpoly'].includes(a.style) ? a.style : 'stylised', ...PEOPLE[type], ...(h > 0 ? { height: Math.max(0.6, Math.min(2.3, h)) } : {}), seed };
    return { ops: [op], parts: [], after: [],
      summary: `a person (add_person): body, face, hands, clothes, shoes and hair picked by seed '${seed}', bones with fingers, eyes and jaw, clips idle and walk, face blend shapes`,
      next: `make them who you want with ONE op, any params you like: apply_ops {doc:'${doc}', ops:[{op:'add_person', style:'stylised', age:52, sex:'female', weight:0.4, hair:'bob', hairColor:'grey', top:'shirt', topColor:'#3f6f8f', over:'vest', bottom:'jeans', shoes:'boots', expression:'smile', seed:'${seed}'}]} (guide {ops:['add_person']}: styles natural | real (most lifelike) | stylised | lowpoly, hairstyles, clothes, hats, glasses, face sliders). Then gestures ({op:'gesture', kind:'wave'}) and gear as solids on bones. render to see it.` };
  }
  if (CREATURES[type]) {
    const [template, style] = CREATURES[type];
    const kinds = CLIP_FOR[template];
    const { params, note: sizeNote } = creatureParams(type, template, style, size);
    return { ops: [{ op: 'new_skeleton', template, ...(Object.keys(params).length ? { params } : {}), flesh: true, ...(template === 'humanoid' || template === 'quadruped' ? { body: 2 } : {}), ...(template === 'quadruped' ? { neckTaper: true } : {}) }, ...kinds.map((k) => ({ op: 'procedural_clip', kind: k, ...(['idle', 'walk', 'run', 'trot'].includes(k) ? { planted: true } : {}) }))], parts: [], after: [],
      summary: `a ${WORD_PARAMS[type] ? `${type} (${template})` : style || template} with bones, a body and clip${kinds.length > 1 ? 's' : ''} ${kinds.join(', ')}${sizeNote}`,
      next: `make it act: apply_ops {doc:'${doc}', ops:[{op:'gesture', kind:'${STARTER[template] || 'breathe'}', into:'${kinds.at(-1)}'}]} (guide {ops:['gesture']} lists 138 kinds: nod, wave, footprints, sweat, breathe...).${template === 'bird' ? ` A whole bird with plumage, folded wings and fly/peck clips: new_model {doc:'${doc}', type:'bird', replace:true, species:{kind:'songbird', D:2, colors:{plumage:'#7b6c4c', under:'#ece8de'}}}.` : ''} Change its body: flesh_bone {bones:['${{ tentacled: 'arm1_1.L', arthropod: 'leg1_1.L', serpent: 'spine_2', fish: 'spine_2' }[template] || 'upperLeg.L'}'], radius:0.08, mirror:true}; add_shape adds a part (guide {topic:'creatures'}). look or render to see it.` };
  }
  if (type === 'vehicle') {
    const [w, h, l] = size?.length === 3 ? size : [1.4, 0.6, 2.6];
    // off-road: bigger, wider-set wheels below the body (their stub axles and struts read as suspension arms), more
    // ground clearance, a roll bar with a light bar on it
    const n = a.wheels == null ? 4 : Number(a.wheels), r = clamp(a.wheel_radius ?? l * (offroad ? 0.19 : 0.14), 0.15, offroad ? 0.8 : 0.7), ww = clamp(r * (offroad ? 0.75 : 0.6), 0.1, 0.45);
    const yb = r * (offroad ? 1.05 : 0.8), yc = yb + h / 2, wx = w / 2 + ww / 2 + (offroad ? 0.1 : 0.04);
    const zs = n >= 6 ? [['f', l * 0.36], ['m', 0], ['r', -l * 0.36]] : n >= 4 ? [['f', l * 0.32], ['r', -l * 0.32]] : [];
    const parts = zs.map(([k, z]) => ({ part: 'wheel', name: `wheel_${k}`, parent: 'body', at: R3([wx, r, z]), radius: R3([r])[0], width: R3([ww])[0], mirror: true }));
    // a designed hull, not a box: a sloped glacis at the front, the top a little narrower, a short slope at the back;
    // with detail (default) bolted armour plates on the flanks and hazard stripes on the back. Small models add what
    // the task names and nothing else, so the base carries the finish.
    const x0 = w / 2, x1 = w * 0.46, zf = l / 2, zb = -l / 2, gl = Math.min(h * 0.9, l * 0.18);
    const hullPts = [[x0, yb, zb + 0.06], [x0, yb, zf - 0.08], [x0, yb + h * 0.45, zf], [x0, yb + h * 0.82, zb], [x1, yb + h, zb + h * 0.25], [x1, yb + h, zf - gl]].flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]]);
    if (a.detail !== false) parts.push(
      { part: 'plates', name: 'side_armour', on: 'hull', side: 'left', uv: [0.5, 0.42], size: R3([l * 0.62, h * 0.46]), nu: Math.max(2, Math.round(l / 0.7)), nv: 1, mirror: true },
      { part: 'plates', name: 'glacis_armour', on: 'hull', side: 'front', uv: [0.5, 0.78], size: R3([w * 0.78, Math.min(gl, h * 0.6) * 0.75]), nu: 2, nv: 1 },
      { part: 'hazard', name: 'rear_stripes', on: 'hull', side: 'back', uv: [0.5, 0.5], size: R3([w * 0.6, h * 0.18]), count: 5 },
    );
    const wheels = zs.flatMap(([k]) => [`wheel_${k}.L`, `wheel_${k}.R`]);
    const roll = [];
    if (offroad) { // a hoop over the deck, braced back to it, a light bar on its top
      const top = yb + h, rh = clamp(h * 1.1, 0.45, 1.0), px = x1 - 0.07, pz = -l * 0.12, br = clamp(l * 0.013, 0.025, 0.045), bar = { bone: 'body', color: '#4a5058', material: 'steel', segments: 12 };
      for (const sg of [1, -1]) {
        roll.push({ op: 'add_solid', name: `roll_post${sg > 0 ? 'L' : 'R'}`, kind: 'cylinder', from: R3([sg * px, top - 0.01, pz]), to: R3([sg * px, top + rh, pz]), radius: br, ...bar });
        roll.push({ op: 'add_solid', name: `roll_brace${sg > 0 ? 'L' : 'R'}`, kind: 'cylinder', from: R3([sg * px, top + rh * 0.92, pz]), to: R3([sg * px, top - 0.01, pz - rh * 0.65]), radius: br * 0.8, ...bar });
      }
      roll.push({ op: 'add_solid', name: 'roll_bar_top', kind: 'cylinder', from: R3([-px - br, top + rh, pz]), to: R3([px + br, top + rh, pz]), radius: br, ...bar });
      parts.push({ part: 'light_bar', name: 'roof_lights', on: 'roll_bar_top', side: 'front', uv: [0.5, 0.5], length: R3([px * 1.3])[0], n: 5, r: 0.03 });
    }
    return {
      ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'body', parent: 'root', head: R3([0, yc, 0]), tail: R3([0, yc, 0.5]) },
        { op: 'add_solid', name: 'hull', kind: 'hull', points: hullPts.map(R3), bone: 'body', color: '#c9c6bb', material: 'paint' }, ...roll, { op: 'mech_audit', root: 'auto' }],
      parts, after: wheels.length ? [{ op: 'add_clip', name: 'drive', duration: 2, keys: Object.fromEntries(wheels.map((b) => [b, [[0, 0], [2, 360]]])) }] : [],
      summary: `${offroad ? 'an off-road vehicle (big wheels on struts, high clearance, a roll bar with lights)' : 'a vehicle'}: body bone 'body' with a sloped hull 'hull' (${w} x ${h} x ${l} m, top at y ${R3([yb + h])[0]}${a.detail !== false ? ', armour plates and rear stripes' : ''})${n ? `, ${wheels.length} wheels (${wheels.join(', ')}) and a 'drive' clip` : ''}`,
      next: `add to 'hull': add_part {doc:'${doc}', part:'lamp', name:'headlamp', on:'hull', side:'front', uv:[0.8,0.6], mirror:true}; a turret: add_part {doc:'${doc}', part:'turret', name:'turret', on:'hull', side:'top'}; a sloped cab: add_solid kind 'hull' on bone 'body'.` };
  }
  if (type === 'walker') {
    const [w, h, l] = size?.length === 3 ? size : [1.0, 0.6, 1.2];
    // hips on the hull's sides (the thigh boss ends on the side face: carried, and the thigh swings clear of the hull)
    // the thighs swing 3.5 cm off the hull on hip spacers, so armour on the hull's sides clears them (a 4B model's
    // side plates sat flush where the thighs swing)
    const legH = clamp(a.leg_length ?? 1.4, 0.5, 4), yc = legH + h / 2, lw = clamp(w * 0.2, 0.1, 0.4), hx = w / 2 + lw / 2 + 0.035, hy = legH + h * 0.3;
    return {
      ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'body', parent: 'root', head: R3([0, yc, 0]), tail: R3([0, yc, 0.5]) },
        { op: 'add_solid', name: 'hull', kind: 'box', center: R3([0, yc, 0]), size: R3([w, h, l]), bone: 'body', chamfer: 0.03 }, { op: 'mech_audit', root: 'auto' },
        { op: 'add_solid', name: 'hip_spacer.L', kind: 'cylinder', from: R3([w / 2 - 0.01, hy, 0]), to: R3([hx - lw * 0.6, hy, 0]), radius: R3([lw * 0.42])[0], bone: 'body', color: '#4a5058', mirror: true }],
      parts: [{ part: 'leg', name: 'leg', parent: 'body', hip: R3([hx, hy, 0]), knee: R3([hx, hy * 0.5, 0.18 * legH]), ankle: R3([hx, 0.12, 0]), toe: R3([hx, 0.04, 0.25 * legH]), width: R3([lw])[0], mirror: true }],
      ...(a.detail !== false ? { parts: [{ part: 'leg', name: 'leg', parent: 'body', hip: R3([hx, hy, 0]), knee: R3([hx, hy * 0.5, 0.18 * legH]), ankle: R3([hx, 0.12, 0]), toe: R3([hx, 0.04, 0.25 * legH]), width: R3([lw])[0], mirror: true },
        { part: 'plates', name: 'front_armour', on: 'hull', side: 'front', uv: [0.5, 0.45], size: R3([w * 0.8, h * 0.55]), nu: 2, nv: 1 },
        { part: 'plates', name: 'side_armour', on: 'hull', side: 'left', uv: [0.5, 0.5], size: R3([l * 0.8, h * 0.75]), nu: 3, nv: 1, mirror: true },
        { part: 'light_bar', name: 'front_lights', on: 'hull', side: 'front', uv: [0.5, 0.88], length: R3([w * 0.6])[0] },
        { part: 'vent', name: 'back_vent', on: 'hull', side: 'back', uv: [0.5, 0.5], size: R3([w * 0.5, h * 0.4]) }] } : {}),
      after: [{ op: 'gait_clip', name: 'walk', pattern: 'biped' }],
      summary: `a two-legged walker: body 'hull' at y ${R3([yc])[0]}, legs leg.L / leg.R with IK, a 'walk' clip`,
      next: `add to 'hull': a sensor_head on its top, lamps on its front, plates on its sides (add_part {doc:'${doc}', part, name, on:'hull', side}).` };
  }
  if (type === 'prop') {
    const [w, h, l] = size?.length === 3 ? size : [0.5, 0.5, 0.5];
    return { ops: [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] }, { op: 'add_bone', name: 'body', parent: 'root', head: R3([0, h / 2, 0]), tail: R3([0, h / 2, 0.3]) },
      { op: 'add_solid', name: 'main', kind: 'box', center: R3([0, h / 2, 0]), size: R3([w, h, l]), bone: 'body', chamfer: 0.02 }, { op: 'mech_audit', root: 'auto' }], parts: [], after: [],
      summary: `a prop: box 'main' on bone 'body' (${w} x ${h} x ${l} m) standing on the ground`, next: "shape it: add_solid parts on 'body', or add_part details on 'main'. To start with no box (a desk, a chair), drop the scaffold: set_ops {doc, at: 1, remove: 3, ops: [your bones and solids, then mech_audit]}; ops 1 to 3 are the bone 'body', the box 'main' and the auto mech_audit." };
  }
  const saved = listBases();
  throw new Error(`type '${a.type}': no built-in type or saved base by that name. Built-in: ${MODEL_TYPES.join(', ')}.${saved.length ? ` Saved bases: ${saved.map((b) => b.type).join(', ')}.` : ''}
No base fits? MAKE ONE: new_model with the closest type (person for a human, humanoid for other two-legged ones, quadruped for four legs, prop or crystal for objects), reshape it (edit_shape {id, set:{color, radius}}, add_shape, add_solid, add_bone), then save_base {doc, type:'${String(a.type || 'name').toLowerCase()}', description:'one sentence'}: from then on new_model {type:'${String(a.type || 'name').toLowerCase()}'} starts from it.`);
}

// ---------- forgiving input ----------
const ALIASES = { start: 'head', end: 'tail', begin: 'head', pos: 'center', position: 'center', location: 'center', centre: 'center', origin: 'center',
  dims: 'size', dimensions: 'size', extent: 'size', colour: 'color', col: 'color', type: 'kind', shape: 'kind', r: 'radius', rad: 'radius',
  length_: 'length', parent_bone: 'parent', bone_name: 'bone', target_bone: 'bone', joint: 'type', min_angle: 'min', max_angle: 'max', time: 'duration', clip: 'name' };
const KIND_ALIASES = { orb: 'sphere', cube: 'box', block: 'box', rect: 'box', cuboid: 'box', ball: 'sphere', tube: 'cylinder', cyl: 'cylinder', pipe: 'cylinder', rod: 'cylinder', disc: 'cylinder', disk: 'cylinder', pyramid: 'cone', wedge: 'hull', convex: 'hull' };
const VEC_KEYS = new Set(['head', 'tail', 'center', 'from', 'to', 'at', 'size', 'offset', 'translate', 'rotation']);
const parseVec = (v) => {
  if (typeof v !== 'string') return v;
  if (/^\s*[-\d.\[]/.test(v)) { const m = v.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi); if (m && (m.length === 3 || m.length === 2)) return m.map(Number); }
  return v;
};
// material words models use that are not presets: the nearest preset (+ opacity for see-through ones)
const MATERIAL_WORDS = { glass: ['gloss', 0.35], crystal: ['gloss', 0.6], ice: ['gloss', 0.6], water: ['gloss', 0.55], porcelain: ['ceramic'], china: ['ceramic'],
  clay: ['ceramic'], terracotta: ['ceramic'], marble: ['stone'], concrete: ['stone'], rock: ['stone'], brick: ['stone'], granite: ['stone'], silver: ['chrome'],
  aluminium: ['brushed'], aluminum: ['brushed'], tin: ['brushed'], brass: ['gold'], bronze: ['gold'], copper: ['rust'], timber: ['wood'], bark: ['wood'],
  fabric: ['cloth'], wool: ['cloth'], silk: ['cloth'], velvet: ['cloth'], rubbery: ['rubber'], shiny: ['gloss'], glossy: ['gloss'], neon: ['glow'], light: ['glow'], lava: ['glow'] };
// (never a name the doc defines itself with add_material: 'timber', 'brass' and 'glass' made that way used to be
// replaced by the presets wood / gold / gloss, leaving the custom material unused)
function fixMaterial(o, i, notes, own = null) {
  const tgt = o.set && typeof o.set === 'object' && o.set.material != null ? o.set : o;
  if (typeof tgt.material === 'string' && own?.has(tgt.material)) return;
  const m = typeof tgt.material === 'string' ? tgt.material.toLowerCase() : null, w = m && MATERIAL_WORDS[m];
  if (!w) return;
  tgt.material = w[0];
  if (w[1] != null && tgt.opacity == null) tgt.opacity = w[1];
  notes.push(`op #${i}: material '${m}' is not a preset: read as '${w[0]}'${w[1] != null ? ` with opacity ${w[1]}` : ''}`);
}

// edit_solid {name, set:{kind:'cylinder', ...}}: a solid cannot change kind, so make it remove + add, keeping what the
// old solid had (bone, colour, material, and its place when the new kind can take it). Needs the model's solids.
export function expandKindEdits(ops, stateSolids = [], notes = [], stateShapes = []) {
  const out = [];
  for (const o of ops) {
    // add_solid again under a name that exists: the model is fixing its numbers, so replace the old solid
    if (o && o.op === 'add_solid' && typeof o.name === 'string' && stateSolids.some((s) => s.name === o.name) && !out.some((x) => x.op === 'remove_solid' && x.name === o.name)) { out.push({ op: 'remove_solid', name: o.name }, o); notes.push(`add_solid '${o.name}': a solid by that name exists, so it was replaced (remove_solid + add_solid)`); continue; }
    // edit_solid on a flesh shape's id (and edit_shape on a solid's name): the op that edits that part
    if (o && o.op === 'edit_solid' && typeof o.name === 'string' && !stateSolids.some((s) => s.name === o.name) && stateShapes.some((s) => s.id === o.name)) { { const { name, ...rest } = o; out.push({ ...rest, op: 'edit_shape', id: name }); } notes.push(`edit_solid '${o.name}': it is a flesh shape, so done as edit_shape`); continue; }
    if (o && o.op === 'edit_shape' && typeof o.id === 'string' && !stateShapes.some((s) => s.id === o.id) && stateSolids.some((s) => s.name === o.id)) { { const { id, ...rest } = o; out.push({ ...rest, op: 'edit_solid', name: id }); } notes.push(`edit_shape '${o.id}': it is a solid, so done as edit_solid`); continue; }
    if (!(o && o.op === 'edit_solid' && o.set && typeof o.set === 'object' && o.set.kind != null)) { out.push(o); continue; }
    const old = stateSolids.find((s) => s.name === o.name);
    if (!old) { out.push(o); continue; }
    const { kind, ...rest } = o.set;
    const keep = {}; for (const k of ['bone', 'color', 'material', 'metal', 'rough', 'emissive', 'glow', 'opacity', 'mirror']) if (old[k] != null) keep[k] = old[k];
    const place = {};
    if (old.center && !rest.center && !rest.from) place.center = old.center;
    if (old.size && !rest.size && !rest.radius && /box/.test(kind)) place.size = old.size;
    out.push({ op: 'remove_solid', name: o.name }, { op: 'add_solid', name: o.name, kind, ...keep, ...place, ...rest });
    notes.push(`edit_solid '${o.name}' to kind ${kind}: done as remove_solid + add_solid (bone, colour and material kept)`);
  }
  return out;
}

// strict (the lite profile): guards a small model needs; the full profile takes every op as its docs say
export function normalizeOps(ops, solids = [], materials = [], { strict = LITE } = {}) {
  const notes = [], taken = new Set(solids), ownMats = new Set(materials);
  if (typeof ops === 'string') { try { ops = JSON.parse(ops); notes.push('ops was a JSON string: parsed it'); } catch (e) { throw new Error(`ops: a JSON array of op objects; this string does not parse (${e.message})`); } }
  if (ops && !Array.isArray(ops) && typeof ops === 'object') { ops = Array.isArray(ops.ops) ? ops.ops : [ops]; }
  if (!Array.isArray(ops)) throw new Error('ops: an array of op objects, e.g. [{op:"add_bone", name:"root", head:[0,0,0], tail:[0,0.3,0]}]');
  for (const o of ops) if (o && typeof o === 'object' && (o.op === 'add_material' || o.add_material) && typeof (o.name ?? o.add_material?.name) === 'string') ownMats.add(o.name ?? o.add_material.name); // defined in this batch
  const out = ops.map((o0, i) => {
    let o = typeof o0 === 'string' ? (() => { try { return JSON.parse(o0); } catch { return { op: o0 }; } })() : { ...o0 };
    // {add_bone: {...}} -> {op:'add_bone', ...}
    if (!o.op) { const k = Object.keys(o).find((x) => OPS[x] && o[x] && typeof o[x] === 'object'); if (k) { o = { op: k, ...o[k] }; notes.push(`op #${i}: {${k}: {...}} read as {op:'${k}', ...}`); } }
    if (!o.op && o.type && OPS[o.type]) { o.op = o.type; delete o.type; }
    // a garbled key ("-0.15,0.12,0],kind": the model's JSON ran a value into the next key): keep the name at its end
    for (const k of Object.keys(o)) {
      if (/^[A-Za-z_][\w.]*$/.test(k)) continue;
      const tail = /([A-Za-z_]\w*)\s*$/.exec(k)?.[1];
      if (tail && o[tail] === undefined) { o[tail] = o[k]; notes.push(`op #${i}: garbled key ${JSON.stringify(k)} read as '${tail}'`); }
      delete o[k];
    }
    // no op name, but the params say which: a template is a skeleton, a gesture kind is a gesture
    if (typeof o.op === 'string' && !OPS[o.op] && !GESTURES[o.op]) { const head = /^([a-z_]+)/.exec(o.op)?.[1]; if (head && OPS[head] && head !== o.op) { notes.push(`op #${i}: op '${o.op}' read as '${head}'`); o.op = head; } }
    if (!o.op && typeof o.type === 'string' && /^(hinge|slide|fixed|ball|free)$/.test(o.type) && o.bone) { o.op = 'set_joint'; notes.push(`op #${i}: no op name; a joint type on a bone means {op:'set_joint'}`); }
    if (!o.op && o.name && (o.head || o.tail) && !o.kind) { o.op = 'add_bone'; notes.push(`op #${i}: no op name; a name with head/tail means {op:'add_bone'}`); }
    if (!o.op && typeof o.template === 'string') { o.op = 'new_skeleton'; notes.push(`op #${i}: no op name; a template means {op:'new_skeleton'}`); }
    // a solid or shape written without its op name ({kind:'box', size, bone}): the kind says which (Flash-Lite did this 6 times in 8 runs)
    if (!o.op && typeof o.kind === 'string' && !GESTURES[o.kind]) {
      const k = o.kind.toLowerCase();
      const solid = /^(box|cube|block|cylinder|tube|pipe|rod|disc|disk|cone|pyramid|sphere|ball|orb|hull|extrude|revolve|crystal|gem|shard|octahedron|diamond|wedge)$/.test(k);
      const shape = /^(ellipsoid|capsule|torus|loft|blob)$/.test(k);
      if (shape || (solid && (o.bone || o.name || o.center || o.from || o.points) && !o.id)) {
        o.op = shape ? 'add_shape' : 'add_solid'; notes.push(`op #${i}: no op name; kind '${o.kind}' read as {op:'${o.op}'}`);
        if (o.op === 'add_solid' && !o.name) { let n = k, j = 2; while (taken.has(n)) n = `${k}_${j++}`; o.name = n; taken.add(n); notes.push(`op #${i}: no name: called it '${n}'`); }
      }
      else if (solid && o.id) { o.op = 'add_shape'; notes.push(`op #${i}: no op name; kind '${o.kind}' with an id read as {op:'add_shape'}`); }
    }
    if (o.op === 'add_clip' && o.keys && typeof o.keys === 'object' && !Array.isArray(o.keys)) {
      for (const [bn, ks] of Object.entries(o.keys)) {
        if (!Array.isArray(ks)) continue;
        if (ks.length >= 4 && ks.length % 2 === 0 && ks.every((x) => typeof x === 'number')) {
          o.keys[bn] = Array.from({ length: ks.length / 2 }, (_, j) => [ks[2 * j], ks[2 * j + 1]]); notes.push(`op #${i}: keys.${bn} was a flat list: read as [time, value] pairs`);
        } else if (ks.length && ks.every((k) => Array.isArray(k) && k.length === 3 && typeof k[0] === 'number' && Array.isArray(k[2]) && k[2].length === 3)) {
          o.moves = { ...(o.moves || {}) }; o.moves[bn] = ks.map((k) => [k[0], k[2]]); o.keys[bn] = ks.map((k) => [k[0], k[1]]);
          notes.push(`op #${i}: keys.${bn} had [time, turn, move]: the moves went to moves.${bn}`);
        }
      }
    }
    if (/^(edit|update|modify|set|replace|change)_clip$/.test(String(o.op))) {
      const { op: was, set, ...rest } = o; o = { op: 'add_clip', ...rest, ...(set && typeof set === 'object' ? set : {}) };
      if (o.duration == null && o.keys) { let tmax = 0; for (const ks of Object.values(o.keys)) for (const k of [ks].flat()) if (Array.isArray(k) && typeof k[0] === 'number') tmax = Math.max(tmax, k[0]); if (tmax > 0) o.duration = tmax; }
      notes.push(`op #${i}: there is no ${was}: add_clip with the same name replaces the clip, so it was read as add_clip`);
    }
    if (!o.op && typeof o.kind === 'string' && GESTURES[o.kind]) { o.op = 'gesture'; notes.push(`op #${i}: no op name; kind '${o.kind}' is a gesture`); }
    if (!o.op && o.name && OPS[o.name] && o.params) { o = { op: o.name, ...o.params }; }
    // a procedural clip kind that is really a gesture ({op:'procedural_clip', kind:'jump'} -> the hop gesture)
    if (o.op === 'procedural_clip' && typeof o.kind === 'string' && !['idle', 'walk', 'run', 'wave', 'trot', 'wag', 'slither', 'swim', 'flap', 'undulate', 'scuttle'].includes(o.kind.toLowerCase())) {
      const g = { jump: 'hop', hop: 'hop', hopping: 'hop', leap: 'hop', bounce: 'squash_hop', breathe: 'breathe', float: 'hover', hover: 'hover', spin: 'spin', nod: 'nod', bow: 'bow' }[o.kind.toLowerCase()] || (GESTURES[o.kind] ? o.kind : null);
      if (g && GESTURES[g]) { notes.push(`op #${i}: '${o.kind}' is not a procedural clip: read as {op:'gesture', kind:'${g}'}`); o = { op: 'gesture', kind: g, ...(o.name ? { name: o.name } : {}) }; }
    }
    // motion words that are not kind names: the kind they mean (hop -> squash_hop), or a procedural clip (flap, wag, swim)
    if (o.op === 'gesture' && typeof o.kind === 'string' && !GESTURES[o.kind]) {
      const k = o.kind.toLowerCase(), SYN = { jump: 'hop', leap: 'hop', hopping: 'hop', bounce: 'squash_hop', bouncing: 'squash_hop', dust: 'dust_puff', puff: 'dust_puff', bob: 'hover', float: 'hover', levitate: 'hover', turn: 'spin', rotate: 'spin', spinning: 'spin', circle: 'orbit', orbiting: 'orbit',
        pulse: 'heartbeat', beat: 'heartbeat', glow: 'sparkle', twinkle: 'sparkle', fire: 'flame', burn: 'flame', flicker: 'flame', flickering: 'flame', candle: 'flame', fire_breath: 'flame', breathe_fire: 'flame', breath_fire: 'flame', firebreath: 'flame', dragon_fire: 'flame', fire_breathing: 'flame', drop: 'drip', dripping: 'drip', smoking: 'smoke', steaming: 'steam', footprint: 'footprints', prints: 'footprints', ribbit: 'croak', scan: 'servo_scan', look: 'look_around', laugh_evil: 'cackle', tail_wag: 'tail_swish', wag_tail: 'tail_swish' };
      const PROC = ['idle', 'walk', 'run', 'trot', 'wag', 'slither', 'swim', 'flap', 'undulate', 'scuttle'];
      if (SYN[k] && GESTURES[SYN[k]]) {
        notes.push(`op #${i}: gesture '${o.kind}' read as '${SYN[k]}'`);
        // fire breathed comes out of the mouth and points ahead: flame dir 'forward' (it finds the mouth / jaw unless placed)
        if (/breath|dragon/.test(k) && SYN[k] === 'flame' && o.dir == null) { o.dir = 'forward'; notes.push(`op #${i}: fire breath: the flame points dir:'forward' out of the mouth / jaw, sized from it (give at, dir, size or height to change)`); }
        o.kind = SYN[k];
      }
      else if (PROC.includes(k)) { notes.push(`op #${i}: '${o.kind}' is a procedural clip, not a gesture: read as {op:'procedural_clip', kind:'${k}'}`); o = { op: 'procedural_clip', kind: k }; }
    }
    // a gesture kind written as the op ({op:'wave'}) or the kind given as type / gesture
    if (!OPS[o.op] && typeof o.op === 'string' && GESTURES[o.op]) { notes.push(`op #${i}: '${o.op}' is a gesture kind: read as {op:'gesture', kind:'${o.op}'}`); o = { ...o, kind: o.op, op: 'gesture' }; }
    if (o.op === 'gesture' && o.kind == null) for (const k of ['type', 'gesture', 'name']) if (typeof o[k] === 'string' && GESTURES[o[k]]) { o.kind = o[k]; delete o[k]; notes.push(`op #${i}: gesture ${k} '${o.kind}' read as kind`); break; }
    // a gesture finds its own bones: a place the kind does not take (on:'mouth', bone:'head') is dropped, not fatal;
    // a strength or tempo by another name is read as amount / speed
    if (o.op === 'gesture' && GESTURES[o.kind]) {
      const own = GESTURES[o.kind].params || {}, common = OPS.gesture.params || {};
      const SYN = { intensity: 'amount', strength: 'amount', size: 'amount', scale: 'amount', power: 'amount', tempo: 'speed', rate: 'speed', clip: 'into', layer: 'into', with: 'into', length: 'duration', time: 'duration' };
      for (const k of Object.keys(o)) {
        if (k === 'op' || k === 'kind' || own[k] || common[k]) continue;
        const syn = SYN[k.toLowerCase()];
        if (syn && !own[k] && (common[syn] || own[syn]) && o[syn] === undefined) { o[syn] = o[k]; delete o[k]; notes.push(`op #${i} (gesture ${o.kind}): '${k}' read as '${syn}'`); continue; }
        if (/^(on|at|bone|bones|where|part|target|location|place|body_?part|from|to|joint|limb|side)$/i.test(k)) {
          const pt = Object.entries(own).find(([, sp]) => sp.type === 'point' || sp.type === 'string' && /bone|head|hand|from|at/.test(sp.desc || ''));
          // (a plain name goes across too: the engine reads it as a bone, a bone by its words, or a part by name)
          if (pt && o[pt[0]] === undefined && ((typeof o[k] === 'string' && (/[.@]/.test(o[k]) || (pt[1].type === 'point' && !/^side$/i.test(k) && /^[A-Za-z][\w-]*$/.test(o[k])))) || (Array.isArray(o[k]) && o[k].length === 3 && o[k].every((n) => typeof n === 'number')))) { o[pt[0]] = o[k]; delete o[k]; notes.push(`op #${i} (gesture ${o.kind}): '${k}' read as '${pt[0]}'`); continue; }
          notes.push(`op #${i} (gesture ${o.kind}): it finds its own bones, so ${k}:${JSON.stringify(o[k])} was dropped${Object.keys(own).length ? ` (its params: ${Object.keys(own).join(', ')})` : ''}`); delete o[k];
        }
      }
    }
    fixMaterial(o, i, notes, ownMats);
    // a solid's kind cannot be edited (a box -> a cylinder): say how, rather than 'cannot set kind'
    // (edit_solid that changes a kind is turned into remove + add by the host, which knows the old solid: expandKindEdits)
    if ((o.op === 'edit_solid' || o.op === 'edit_shape') && o.set === undefined) for (const k of ['edit', 'update', 'changes', 'change', 'props', 'values', 'params', 'fields']) if (o[k] && typeof o[k] === 'object') { o.set = o[k]; delete o[k]; notes.push(`op #${i} (${o.op}): '${k}' read as 'set'`); break; }
    const def = OPS[o.op];
    if (!def) return o; // the core error names it, with a did-you-mean
    const params = def.params || {};
    // RF-073 set_joint / move_joint name their bone 'bone'; remove_bone, add_hand, add_head call it 'name'
    if (o.bone !== undefined && o.name === undefined && !params.bone && /^(remove_bone|add_hand|add_head)$/.test(o.op)) { o.name = o.bone; delete o.bone; notes.push(`op #${i} (${o.op}): 'bone' -> 'name' (${o.op} names its bone with name)`); }
    for (const k of Object.keys(o)) {
      if (k === 'op' || params[k]) continue;
      const lk = k.toLowerCase(), a = params[lk] ? lk : params[lk + 's'] && !params[lk] ? lk + 's' : ALIASES[lk];
      if (a && params[a] && o[a] === undefined) { o[a] = o[k]; delete o[k]; notes.push(`op #${i} (${o.op}): '${k}' -> '${a}'`); }
    }
    for (const k of Object.keys(o)) if (VEC_KEYS.has(k)) { const was = o[k], v = parseVec(was); if (v !== was) { o[k] = v; notes.push(`op #${i}: ${k} "${was}" read as [${v.join(', ')}]`); } }
    if (strict && o.op === 'allow_overlap') {
      const mx = Number(o.max);
      if (!(mx > 0) || mx > 50) throw new Error(`op #${i} allow_overlap ${o.a} / ${o.b}: in this profile it only declares a small overlap that is meant (a pin in a hole, an axle in a hub), with max <= 50 cm^3. ${o.max ? `max ${o.max}` : 'No max'} would hide a real collision: move or shrink the part instead (undo, then place it clear).`);
    }
    // a faceted crystal / gem / shard: a hull of a ring prism with pointed ends (center or from/to, length, radius, sides)
    if (o.op === 'add_solid' && typeof o.kind === 'string' && /^(crystal|gem|shard|octahedron|diamond|crystals?_?shard)$/i.test(o.kind)) {
      const from = Array.isArray(o.from) ? o.from.map(Number) : null, to = Array.isArray(o.to) ? o.to.map(Number) : null;
      const sz = Array.isArray(o.size) ? o.size.map(Number) : typeof o.size === 'number' ? [o.size * 0.4, o.size, o.size * 0.4] : null;
      const axis = from && to ? to.map((v, k) => v - from[k]) : o.axis && Array.isArray(o.axis) ? o.axis : [0, 1, 0];
      const length = Number(o.length) || (from && to ? Math.hypot(...axis) : sz ? sz[1] : (Number(o.radius) || 0.08) * 4);
      const radius = Number(o.radius) || (sz ? Math.min(sz[0], sz[2]) / 2 : length / 5);
      const center = from && to ? from.map((v, k) => (v + to[k]) / 2) : Array.isArray(o.center) ? o.center.map(Number) : [0, length / 2, 0];
      const octa = /octahedron|diamond/i.test(o.kind);
      o.points = crystalPoints(center, { length, radius, sides: octa ? 4 : Number(o.sides) || 6, tip: octa ? 0.5 : Number(o.tip) || 0.28, axis });
      notes.push(`op #${i}: a ${o.kind} ${length.toFixed(2)} m long, ${radius.toFixed(2)} m across: made as a faceted hull`);
      o.kind = 'hull';
      for (const k of ['center', 'from', 'to', 'size', 'length', 'sides', 'tip', 'axis', 'radius']) delete o[k];
    }
    if (o.op === 'add_material') {
      const nm = (k) => Object.keys(o).find((x) => x.toLowerCase() === k);
      const mv = (from, to, f = (x) => x) => { const k = nm(from); if (k && o[to] === undefined) { o[to] = f(o[k]); delete o[k]; notes.push(`op #${i} (add_material): '${k}' read as '${to}'`); } };
      mv('roughness', 'rough'); mv('metallic', 'metal'); mv('metalness', 'metal'); mv('alpha', 'opacity'); mv('preset', 'base');
      mv('transmission', 'opacity', (x) => Math.max(0.3, 1 - Number(x)));
      mv('emission', 'emissive'); mv('emissive_strength', 'glow'); mv('emissiveintensity', 'glow');
      // colour lives on the shapes and solids, not the material
      for (const k of Object.keys(o)) if (/^(colou?r|albedo|diffuse|tint)$/i.test(k)) { notes.push(`op #${i} (add_material): a material has no colour (${k}:${JSON.stringify(o[k])} dropped): set color on the shape or solid (add_solid {color}, edit_shape {set:{color}}, edit_solid {set:{color}}); a material sets the surface (base preset, rough, metal, glow, opacity)`); delete o[k]; }
      if (o.base != null && (typeof o.base !== 'string' || !/^[a-z_]+$/i.test(o.base))) { notes.push(`op #${i} (add_material): base is a preset name (gloss, glow, metal, stone...), not a colour: ${JSON.stringify(o.base)} dropped (put the colour on the shape)`); delete o.base; }
    }
    if (o.op === 'add_solid' && /^(cylinder|cone|tube|pipe|rod|disc|disk)$/i.test(String(o.kind))) {
      const v3 = (x) => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number');
      if (!o.from && v3(o.center) && v3(o.to)) { o.from = o.center.map((c, k) => 2 * c - o.to[k]); delete o.center; notes.push(`op #${i}: a ${o.kind} takes from/to: from = the other end through center`); }
      else if (!o.to && v3(o.center) && v3(o.from)) { o.to = o.center.map((c, k) => 2 * c - o.from[k]); delete o.center; notes.push(`op #${i}: a ${o.kind} takes from/to: to = the other end through center`); }
      else if (!o.from && !o.to && v3(o.center) && (o.length || o.height)) { const h = Number(o.length || o.height) / 2; o.from = [o.center[0], o.center[1] - h, o.center[2]]; o.to = [o.center[0], o.center[1] + h, o.center[2]]; delete o.center; delete o.length; delete o.height; notes.push(`op #${i}: an upright ${o.kind} from center and length`); }
    }
    if (o.op === 'add_solid' && /^(sphere|ball|orb)$/i.test(String(o.kind)) && o.radius == null && o.size != null) { const sz = [o.size].flat().map(Number); o.radius = Math.max(...sz) / 2; delete o.size; notes.push(`op #${i}: a sphere takes radius: ${o.radius} from size`); }
    if (o.op === 'add_solid' && /^(cylinder|cone)$/i.test(String(o.kind)) && !o.from && !o.to && Array.isArray(o.center) && Array.isArray(o.size) && o.size.length === 3) {
      const s3 = o.size.map(Number), ax = s3.indexOf(Math.max(...s3)), half = s3[ax] / 2;
      o.from = o.center.map((c, k) => (k === ax ? c - half : c)); o.to = o.center.map((c, k) => (k === ax ? c + half : c));
      if (o.radius == null) o.radius = Math.min(...s3.filter((_, k) => k !== ax)) / 2;
      delete o.center; delete o.size; notes.push(`op #${i}: a ${o.kind} takes from/to and radius: along its long side from center and size, read as radius ${o.radius}`);
    }
    if (o.op === 'add_solid' && /^(cylinder|cone|sphere|tube|pipe|rod|disc|disk|ball|orb)$/i.test(String(o.kind))) for (const k of ['chamfer', 'round']) if (o[k] != null) { notes.push(`op #${i}: ${k} dropped (round solids have no straight edges to bevel)`); delete o[k]; }
    if (o.op === 'add_solid') {
      if (typeof o.kind === 'string') { const kk = o.kind.toLowerCase(), m = kk === 'tube' && Array.isArray(o.points) ? kk : KIND_ALIASES[kk] || kk; // (a tube with a path is the real one)
        if (m !== o.kind) { notes.push(`op #${i}: kind '${o.kind}' -> '${m}'`); o.kind = m; } }
      if (o.kind === 'box' && typeof o.size === 'number') { o.size = [o.size, o.size, o.size]; notes.push(`op #${i}: size ${o.size[0]} -> a cube [s, s, s]`); }
      if (o.kind === 'box' && o.center == null && o.at != null && !params.at) { o.center = o.at; delete o.at; }
      // a cylinder given a box's size: the long side is its length, the short ones its diameter
      if ((o.kind === 'cylinder' || o.kind === 'cone') && o.radius == null && Array.isArray(o.size) && o.size.length === 3) {
        const s = o.size.map(Number), ax = s.indexOf(Math.max(...s));
        if (o.from == null && o.to == null && Array.isArray(o.center)) { o.from = o.center.map((c, k) => (k === ax ? c - s[ax] / 2 : c)); o.to = o.center.map((c, k) => (k === ax ? c + s[ax] / 2 : c)); delete o.center; }
        o.radius = Math.min(...s.filter((_, k) => k !== ax)) / 2; delete o.size;
        notes.push(`op #${i}: a ${o.kind} takes radius (and from/to), not size: read as radius ${o.radius}`);
      }
      // a solid with no name gets one (a small model's barrel failed on "missing required param 'name'")
      if (o.name == null) { let n = 1; while (taken.has(`${o.kind || 'solid'}_${n}`)) n++; o.name = `${o.kind || 'solid'}_${n}`; notes.push(`op #${i}: no name, so it is '${o.name}'`); }
      taken.add(o.name);
    }
    if (typeof o.axis === 'string' && /^[+-]?[XYZ]$/.test(o.axis)) { o.axis = o.axis.toLowerCase().replace('+', ''); }
    if (o.op === 'set_joint' && typeof o.type === 'string') o.type = o.type.toLowerCase();
    return o;
  });
  return { ops: out, notes };
}

// Bone names a model guesses (wheel_fl, wheel_front_right, Wheel_F_L) mapped onto the doc's real ones when exactly one
// bone matches: a small model's wheel clip "kept reporting unknown bones" and it gave the animation up.
const squash = (n) => String(n).toLowerCase().replace(/front/g, 'f').replace(/rear|back/g, 'r').replace(/left/g, 'l').replace(/right/g, 'r').replace(/[^a-z0-9]/g, '');
export function fixBoneNames(ops, known) {
  const names = new Set(known), notes = [];
  for (const o of ops) if (o.op === 'add_bone' && o.name) names.add(o.name);
  const bySquash = new Map();
  for (const n of names) { const k = squash(n); bySquash.set(k, bySquash.has(k) && bySquash.get(k) !== n ? null : n); }
  const map = (n, where) => {
    if (typeof n !== 'string' || names.has(n)) return n;
    const m = bySquash.get(squash(n));
    if (m) { notes.push(`${where}: bone '${n}' read as '${m}'`); return m; }
    return n;
  };
  for (const [i, o] of ops.entries()) {
    for (const k of ['bone', 'parent']) if (o[k] != null) o[k] = map(o[k], `op #${i}`);
    for (const k of ['keys', 'positions', 'quats', 'moves']) if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) o[k] = Object.fromEntries(Object.entries(o[k]).map(([b, v]) => [map(b, `op #${i} ${o.name || o.op}`), v]));
  }
  return notes;
}

// ---------- short replies ----------
const SEV = { error: 0, warn: 1, info: 2 };
// Causes before symptoms: parts buried in each other at rest also clash when they move, and a joint limit cannot cure
// that (a small model applied "turret min -1 max 1" twice and the clash stayed: the two turrets were in one place).
const ORDER = ['build', 'floating', 'overlap', 'below-ground', 'clash', 'clip-clash', 'clip-seam'];
const rank = (p) => (SEV[p.severity] ?? 3) * 100 + (ORDER.includes(p.code) ? ORDER.indexOf(p.code) : ORDER.length);
export const ranked = (rep) => (rep?.problems || []).filter((p) => p.severity !== 'info').sort((a, b) => rank(a) - rank(b));
// a FIX worth offering: not a hinge narrowed to under 10 degrees (that stops the joint rather than freeing it)
// What to do about a WARNING, in place of "undo": models undid good steps (a flower base deliberately set into a cactus
// body, a hop clip dipping under the floor, a round body's skin stretch) because every new problem said "undo".
export function warnAdvice(p) {
  const m = String(p.msg || '');
  switch (p.code) {
    case 'overlap': { const cm3 = Number((/([\d.]+) cm\^3/.exec(m) || [])[1] || 0);
      return cm3 > 50 ? `the parts are buried deep in each other (${cm3.toFixed(0)} cm^3): move one out (edit_solid {name, translate:[x,y,z]} or a smaller size), so they just touch; allow_overlap is only for small fits up to 50 cm^3`
        : "if the parts are meant to sit in each other (a flower set into a body, a joint ball in a hip), declare it: allow_overlap {a, b, why, max: cm^3}; if not, move the part out a little (edit_solid / edit_shape)"; }
    case 'clash': return "at a joint limit one part is driven into another: gate that joint with set_joint when on the joint that clears it (keeps the travel), or narrow its min/max, or move the part a little";
    case 'below-ground': {
      // a solid under the floor at rest: the exact op that lifts it (the clip case needs the keys changed)
      const bind = /bind '([^']+)' ([\d.]+) mm/.exec(m);
      const lift = bind ? `raise it in place: edit_solid {name:'${bind[1]}', translate:[0, ${Math.ceil(Number(bind[2]) + 10) / 1000}, 0]} (or move_joint {bone, end:'both', by:[0, dy, 0]} lifts a bone and what rides on it)` : 'raise the part so it sits on or above the ground (y = 0)';
      return /clip '/.test(m) ? `in that clip a part dips under the floor: lift it there (raise the root or hips in that clip's keys, or start the motion higher)${bind ? `; and at rest ${lift}` : ''}` : lift;
    }
    case 'build': case 'too-thin': return "a thin shape broke up into specks: make it thicker (radius), or put it in its own group (group:'name'); the rest of the step is fine";
    case 'flex': case 'clip-stretch': case 'weight-leak': case 'bone-outside': return "skin stretch and weight warnings are normal on round or blob bodies: use the FIX if one is given, otherwise carry on";
    case 'floating': return "a part touches nothing it hangs on: move it until it touches the body";
    default: return 'read the problem text: fix it if the fix is quick, otherwise carry on';
  }
}
// undo is the right advice only for errors, and for a part placed wrong (add_part: floating, or set inside another part)
export const undoWorthy = (p, label = '') => p.severity === 'error' || (/add_part/.test(label) && ['floating', 'overlap'].includes(p.code));

export function usefulFix(p) {
  const f = p.fix;
  if (!f) return null;
  if (f.op === 'set_joint' && f.type === 'hinge' && f.min != null && f.max != null && f.max - f.min < 10) return null;
  return f;
}
export function topProblems(rep, n = 5) {
  const ps = ranked(rep);
  const cut = (m) => (m.length > 260 ? m.slice(0, 257) + '...' : m);
  const overlapNow = ps.some((p) => p.code === 'overlap');
  const lines = ps.slice(0, n).map((p) => {
    const f = usefulFix(p);
    const why = p.fix && !f ? ' (no joint limit fixes this: the parts are in each other\'s way; move or remove one, or undo the step that put it there)' : '';
    return `${p.severity} ${p.code}: ${cut(p.msg)}${f ? ` FIX: ${JSON.stringify(f)}` : why}${p.code === 'clash' && overlapNow && !why ? ' (fix the overlap first: it is likely the cause)' : ''}`;
  });
  if (ps.length > n) lines.push(`(+${ps.length - n} more: check {doc, detail:true})`);
  return lines;
}

// The first contract line a model misses, as a target: "contract: height 1.8..2.4 m at bind - measured 1.2 m: about
// x1.75 taller ...". A declared number is the easiest thing for a small model to converge on (IDEAL_TOOL 3.10).
const num1 = (s) => { const m = /-?\d*\.?\d+(?:e[-+]?\d+)?/i.exec(String(s)); return m ? Number(m[0]) : null; };
export function contractHint(l, st = {}) {
  const head = `contract: ${l.name} - measured ${l.value}`;
  let m;
  if ((m = /^(height|length|width) (.+) m at bind$/.exec(l.name))) {
    const v = num1(l.value), r = m[2], lo = /^>=/.test(r) ? num1(r) : /\.\./.test(r) ? num1(r) : null, hi = /^<=/.test(r) ? num1(r) : /\.\./.test(r) ? Number(r.split('..')[1]) : null;
    const want = lo != null && hi != null ? (lo + hi) / 2 : lo ?? hi, k = v > 0 && want ? want / v : null;
    const how = m[1] === 'height' ? 'taller: longer legs or body (move_joint, edit_solid size / edit_shape radii), or new_model again with size' : m[1] === 'length' ? 'longer front to back (z)' : 'wider (x)';
    return `${head}: make it about x${k ? Math.round(k * 100) / 100 : '?'} ${k && k < 1 ? how.replace(/^taller/, 'shorter').replace(/^longer/, 'shorter').replace(/^wider/, 'narrower').replace(/longer legs or body/, 'shorter legs or body') : how}; then check`;
  }
  if (/^span /.test(l.name)) return `${head}: spread or reach further (wider wings or limbs in that clip), or pull in if it is over; then check`;
  if (/^sits on the ground at bind/.test(l.name)) { const y = num1(l.value); return `${head}: ${y > 0 ? `move everything down ${Math.round(y * 1000) / 1000} m (the feet or wheels must touch y = 0)` : `lift it ${Math.round(-y * 1000) / 1000} m (nothing may sit under y = 0)`}; then check`; }
  if (/^nothing under the ground/.test(l.name)) return `${head}: that clip dips below y = 0; lower its keys (smaller angles) or raise the root in it, then check`;
  if (/footprint/.test(l.name)) return `${head}: pull the parts named in the value inside the footprint (shorter or closer in), then check`;
  if ((m = /^runtime bone '(.+)'$/.exec(l.name))) return `${head}: ${l.value === 'missing' ? `add_bone {name:'${m[1]}', parent:'${(st.bones || [])[0]?.name || 'root'}', head:[x,y,z], tail:[x,y,z]} where the game drives it` : 'rename it without a dot'}`;
  if ((m = /^no clip animates '(.+)'/.exec(l.name))) return `${head}: take '${m[1]}' out of those clips' keys (the game turns it itself)`;
  if ((m = /^clip '([^']+)'/.exec(l.name))) return `${head}: ${/missing|no clip/.test(l.value) || !(st.clips || []).some((c) => c.name === m[1]) ? `make a clip named '${m[1]}' (procedural_clip, gesture into:'${m[1]}', or add_clip)` : `match its length / looping to the contract (remove_clip and add it again)`}`;
  if (/^loop lengths are whole frames/.test(l.name)) return `${head}: give those clips a duration that is a whole number of frames (30 fps: 1, 1.2, 2...)`;
  if ((m = /^team material (\S+)/.exec(l.name))) return `${head}: paint a big visible part with it, e.g. edit_solid {name:'${(st.solids || [])[0]?.name || 'hull'}', set:{material:'${m[1].replace(/\*/g, '')}'}}`;
  if (/^no .* material$/.test(l.name)) return `${head}: change those parts to another material`;
  if (/^triangles <=/.test(l.name)) return `${head}: settings {maxTris: ${num1(l.name)}} (or fewer, simpler parts)`;
  if (/^bones <=/.test(l.name)) return `${head}: remove_bone the extra ones (or merge small parts onto one bone)`;
  return `${head}: change the model until it holds, then check (check {doc, detail:true} lists every contract line)`;
}
export function nextHint(fg, rep) {
  const st = fg.state, bones = st.bones || [], solids = st.solids?.length || 0, shapes = st.shapes?.length || 0, clips = st.clips || [];
  if (!bones.length) return "add bones: add_bone root at the ground then a body bone, or new_skeleton {template:'quadruped', flesh:true} for a creature";
  if (!solids && !shapes) return "give the bones a body: add_solid on a bone (machines) or new_skeleton flesh:true / flesh_bone (creatures)";
  const ps = ranked(rep);
  // a declared contract: its first miss is the next target (errors still come first: they break the build)
  const miss = rep?.contract && !rep.contract.pass ? rep.contract.lines.find((l) => !l.pass) : null;
  if (miss && !(ps.length && ps[0].severity === 'error')) return contractHint(miss, st);
  if (ps.length) {
    const p = ps[0], f = usefulFix(p);
    if (f) return `fix '${p.code}' first: apply its FIX op (see problems), then check`;
    if (p.severity !== 'error') return `'${p.code}' is a warning, not an error: ${warnAdvice(p)}. Keep your steps unless a render shows they are wrong`;
    if (p.code === 'overlap') return "fix 'overlap' first: two parts sit inside each other. If your last step put one there, undo {doc} takes it back; then place it clear (another uv, side or at)";
    if (p.code === 'floating') return "fix 'floating' first: move the part until it touches the body (the gap is in the message), or undo {doc} and place it on a surface with on/side";
    return `fix '${p.code}' first (see problems): move or remove the part it names, or undo {doc} if your last step caused it; then check`;
  }
  const moving = bones.filter((b) => b.joint && b.joint.type && b.joint.type !== 'fixed');
  // grey models: every solid left without a colour (props came out as plain grey boxes)
  const grey = (st.solids || []).filter((x) => !x.color);
  if (solids >= 2 && grey.length === solids) return `colour it: give each part a color and a material that suit it, e.g. edit_solid {name:'${grey[0].name}', set:{color:'#8a5a2b', material:'wood'}} (wood, stone, metal, gold, cloth, glow...); grey means none was set`;
  if (solids && !moving.length && !clips.length) return "make something move: set_joint on a bone (hinge/slide), or add_part wheel / turret / hatch";
  if (!clips.length) {
    if (shapes && !solids) return "animate it: procedural_clip {kind:'idle'} (and 'walk')";
    const spin = moving.filter((b) => b.joint.type === 'hinge' && b.joint.min == null).map((b) => b.name), swing = moving.find((b) => !spin.includes(b.name));
    const keys = [...spin.slice(0, 4).map((n) => `'${n}':[[0,0],[2,360]]`), ...(swing ? [`'${swing.name}':[[0,0],[1,${swing.joint.type === 'slide' ? Math.round(((swing.joint.max ?? 0.2) / 2) * 100) / 100 : Math.round((swing.joint.max ?? 30) / 2)}],[2,0]]`] : [])];
    return `animate it: add_clip {name:'${spin.length ? 'drive' : 'idle'}', duration:2, keys:{${keys.join(', ') || `'${bones[bones.length - 1].name}':[[0,0],[1,20],[2,0]]`}}}${spin.length ? ' (360 per loop rolls wheels forward)' : ''}`;
  }
  const still = unanimated(st);
  if (still.length) { const b = still[0], half = b.joint.type === 'slide' ? Math.round(((b.joint.max ?? 0.2) / 2) * 100) / 100 : b.joint.min != null && b.joint.min < 0 && Math.abs(b.joint.min) > Math.abs(b.joint.max ?? 0) ? Math.round(b.joint.min / 2) : Math.round((b.joint.max ?? 60) / 2);
    return `'${b.name}' has a joint but no clip moves it${still.length > 1 ? ` (nor ${still.slice(1, 4).map((x) => x.name).join(', ')})` : ''}: add_clip {name:'${b.name.replace(/[^\w]/g, '_')}_move', duration:2, keys:{'${b.name}':[[0,0],[1,${half}],[2,0]]}}`; }
  return 'look {doc} (or render) to check proportions, then export_glb';
}
// Jointed bones no clip keys (IK and aim chains, geared followers and flapping caps excepted): a turret that never turns.
export function unanimated(st) {
  const bones = st.bones || [], clips = st.clips || [];
  if (!clips.length) return [];
  const solved = new Set(bones.flatMap((b) => [...(b.ik?.chain || []), ...(b.aim?.chain || [])]));
  const keyed = new Set(clips.flatMap((c) => ['keys', 'positions', 'quats', 'moves'].flatMap((k) => Object.keys(c[k] || {}))));
  if (clips.some((c) => c.gait)) for (const b of bones) if (b.ik) for (const n of b.ik.chain) keyed.add(n);
  return bones.filter((b) => b.joint?.type && b.joint.type !== 'fixed' && !b.joint.follow && !keyed.has(b.name) && !solved.has(b.name) && !/_cap$/.test(b.name));
}

// The doc outline: bones as a tree with joints and part counts, clips. Small enough for any context.
export function outline(fg, built) {
  const st = fg.state, bones = st.bones || [];
  const parts = new Map();
  for (const s of st.solids || []) parts.set(s.bone, (parts.get(s.bone) || 0) + 1);
  const kids = new Map();
  for (const b of bones) { const p = b.parent || ''; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(b); }
  const lines = [];
  const jt = (j) => (!j || !j.type ? '' : j.type === 'fixed' ? ' fixed' : ` ${j.type} ${Array.isArray(j.axis) ? `[${j.axis}]` : j.axis ?? ''}${j.min != null ? ` ${j.min}..${j.max}` : ''}`);
  const walk = (p, d) => { for (const b of kids.get(p) || []) { if (lines.length > 120) return; lines.push(`${'  '.repeat(d)}${b.name}${jt(b.joint)}${parts.get(b.name) ? ` (${parts.get(b.name)} solids)` : ''}`); walk(b.name, d + 1); } };
  walk('', 0);
  if (bones.length > 120) lines.push(`... ${bones.length} bones in all`);
  const box = built?.stats?.bbox;
  return [`doc '${fg.name}': ${fg.doc.ops.length} ops, ${bones.length} bones, ${st.solids?.length || 0} solids, ${st.shapes?.length || 0} flesh shapes`,
    'bones (joint, solids):', ...lines,
    `clips: ${(st.clips || []).map((c) => `${c.name} ${c.duration}s`).join(', ') || 'none'}`,
    ...(box ? [`size: ${JSON.stringify(box)}`] : [])].join('\n');
}

// Examples: the finished docs in examples/, listed with what they show; one comes back as its op list.
export function examples(ROOT, name, level) {
  const dir = path.join(ROOT, 'examples');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.rig.json'));
  const all = files.map((f) => { const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return { name: f.replace(/\.rig\.json$/, ''), d }; });
  if (!name) return all.map(({ name: n, d }) => `${n}: ${d.ops.length} ops (${[...new Set(d.ops.map((o) => o.op))].slice(0, 8).join(', ')})`).join('\n') + '\nexample {name} returns its ops.';
  const e = all.find((x) => x.name === name);
  if (!e) throw new Error(`no example '${name}': ${all.map((x) => x.name).join(', ')}`);
  const lv = levelOf({ level }), n = lv === 'light' ? 12 : lv === 'medium' ? 40 : e.d.ops.length;
  const kinds = {}; for (const o of e.d.ops) kinds[o.op] = (kinds[o.op] || 0) + 1;
  return { ops: e.d.ops.slice(0, n), note: `${name}: ${e.d.ops.length} ops (${Object.entries(kinds).map(([k, c]) => `${k} ${c}`).join(', ')}).${n < e.d.ops.length ? ` The first ${n} below; level:'${lv === 'light' ? 'medium' : 'full'}' shows more.` : ''} Copy and adapt: apply_ops {doc:'my_${name}', ops:[...]}` };
}

// ---------- the lite tool list ----------
const S = (props, req = ['doc']) => ({ type: 'object', required: req, properties: props });
export const LITE_TOOLS = [
  { name: 'save_base', description: 'Save a model as a base: then new_model {type} starts from it. For when no type fitted and you built one.',
    inputSchema: { type: 'object', required: ['doc', 'type', 'description'], properties: { doc: { type: 'string' }, type: { type: 'string' }, description: { type: 'string' }, aliases: { type: 'array', items: { type: 'string' } }, replace: { type: 'boolean' } } } },
  { name: 'new_model', description: 'A working base. type: vehicle|buggy|walker (robot/mech)|prop|crystal|person|humanoid|quadruped|bird (+species)|fish|serpent|spider|crab|insect|octopus, or a saved base (guide topic bases). size: [w, h, l] m.',
    inputSchema: { type: 'object', required: ['doc', 'type'], properties: { doc: { type: 'string', description: 'new model name' }, type: { type: 'string' }, size: { type: 'array', items: { type: 'number' } }, wheels: { type: 'number' }, replace: { type: 'boolean', description: 'start it over' }, detail: { type: 'boolean', description: 'vehicle: plates, stripes (true)' }, species: { type: 'object', description: "bird card {kind,D,color,belly,clips}" }, shards: { type: 'number', description: 'crystal: orbiting shards (5)' } } } },
  { name: 'guide', description: 'Start here: the quickstart. topic = parts|machines|creatures|animation|gestures|fixing|conventions|ops. ops = [names] for params. level: light|medium|full.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string' }, ops: { type: 'array', items: { type: 'string' } }, level: { type: 'string' } } } },
  { name: 'apply_ops', description: 'Add ops to a model (made if new). All or nothing: an error names the op and the fix; nothing changes. Keep it to ~10 ops per call.',
    inputSchema: S({ doc: { type: 'string', description: 'model name' }, ops: { type: 'array', items: { type: 'object' }, description: 'e.g. [{"op":"add_bone","name":"root","head":[0,0,0],"tail":[0,0.3,0]}]' } }, ['doc', 'ops']) },
  { name: 'add_part', description: 'Add a ready-made part: wheel, turret, gun, hatch, boom, leg, sensor_head, nacelle, exhaust, lamp, light_bar, vent, hazard, antenna, grab_rail, stowage_box, bolts, plates, window, container, or a plain box, cylinder (barrel, post, pipe) or sphere. Put it on a named part\'s surface (on, side, uv) or at a point.',
    inputSchema: { type: 'object', required: ['doc', 'part', 'name'], additionalProperties: true, properties: {
      doc: { type: 'string' }, part: { type: 'string' }, name: { type: 'string', description: 'new name' },
      on: { type: 'string', description: 'part or bone to sit on' }, side: { type: 'string', enum: ['left', 'right', 'top', 'bottom', 'front', 'back'] },
      uv: { type: 'array', items: { type: 'number' }, description: '[u,v] 0..1 on that side' },
      at: { type: 'array', items: { type: 'number' }, description: '[x,y,z] (wheel centre, boom heel...)' }, parent: { type: 'string', description: 'bone it attaches to' },
      mirror: { type: 'boolean', description: 'both sides' } } } },
  { name: 'look', description: 'See the model as text: front, side and top letter maps (a letter per bone) with sizes. Works without image input.',
    inputSchema: S({ doc: { type: 'string' }, view: { type: 'string', enum: ['front', 'side', 'top', 'all'] }, by: { type: 'string', enum: ['bone', 'part'] } }) },
  { name: 'render', description: 'A picture of the model (if you can see images). view: front|right|back|left|3/4|top. clip + t shows a moment of an animation.',
    inputSchema: S({ doc: { type: 'string' }, view: { type: 'string' }, clip: { type: 'string' }, t: { type: 'number' } }) },
  { name: 'check', description: 'Score 0-100 and the problems that matter, each with its fix. detail:true = everything.',
    inputSchema: S({ doc: { type: 'string' }, detail: { type: 'boolean' } }) },
  { name: 'get_doc', description: 'The model outline: bones (joints, solids), clips. ops:true lists the ops (from, count to page).',
    inputSchema: S({ doc: { type: 'string' }, ops: { type: 'boolean' }, from: { type: 'number' }, count: { type: 'number' } }) },
  { name: 'undo', description: 'Take back the last n steps (default 1): each new_model, apply_ops or add_part call (all its ops) is one step.', inputSchema: S({ doc: { type: 'string' }, n: { type: 'number' } }) },
  { name: 'list_docs', description: 'Saved models.', inputSchema: { type: 'object', properties: {} } },
  { name: 'example', description: 'Finished models to learn from: no name = the list, name = its ops.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, level: { type: 'string' } } } },
  { name: 'export_glb', description: `Write the GLB file. It refuses a model scoring under ${EXPORT_MIN_SCORE} or with a visible defect (floating, buried, colliding parts): fix those first (undo takes back the step that caused it).`,
    inputSchema: S({ doc: { type: 'string' } }) }, // (rig / skipClips: settings op; the list stays under its 5000-char budget)
];
