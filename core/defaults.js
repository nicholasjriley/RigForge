// What a NEW op gets when an AI writes it through the MCP tool. The core keeps the old behaviour when a field is
// missing, so a saved doc replays exactly as it did; the tools write the newer choice into the op itself.
//   new_skeleton (a fleshed starter or species card): smooth: true, and for humanoid / quadruped flesh body: 2
//   new_skeleton quadruped flesh body 2: neckTaper: true (the neck loft ends in a small cap buried in the head, not a flat
//     one whose corner pokes out behind it)
//   add_person: motion: 2 (heel-to-toe walks on the body's own legs, slack hands in every clip, tails, ears and wings move)
//   procedural_clip walk / trot / run / idle: planted: true (feet stay where they are put)
//   gesture of the air and fluid families (they add solids): detail: 'game' (effect parts within a game budget), at
//     game detail a particle limit, and rest (parts hidden while no clip plays the effect); flame / smoke at game detail
//     low: true (fewer tongues and lumps), steam bright: true (white reads white), pour with start / stop fit: true
//     (lift, tip, pour and tip back inside the window), leak hole: 'effect' (its dark hole hides at rest with the drops),
//     confetti with start tidy: true (in a loop, no bits lie on the floor before the burst)
//   gesture of the air, fluid, mech and ground families: soft: true (puffs shaded round, not flat balls) and reuse:
//     true (the same effect in a second clip keys the parts it already has); mech and ground also get rest (a muzzle
//     flash, gun smoke or a rotor blur disc vanishes while no clip plays it)
//   add_ik orient 'bind': level: true (the tip bone does not roll with the body: a flat foot stays flat)
//   add_morph with an uneven scale [kx,ky,kz]: stretch: true (a sphere becomes an ellipsoid in the morph, not just kx)
//   add_clip onto with ik:false: layerIk: true (the layered clip really plays FK)
//   add_clip onto / beat_clip base without loop: keepLoop: true (a one-time clip layered onto stays one-time)
//   add_clip without onto: dropOrphans: true (a clip made again takes its hidden effect parts with it)
//   add_solid turned, patterned or from-to: grainFit: true (baked grain runs along each piece, not the world box)
//   boolean subtract: paint: 'tool' (the cut faces keep the cutter's colour / material, if it was given one)
//   settings mergeByMaterial: auditPieces: true (overlap and clash tests keep judging the separate pieces)
//   gesture hop: planted: true (the legs bend through the crouch and the landing; the feet stay on the floor)
//   add_shell: even: true (the wall is measured along the surface normal: no holes where a loft tapers fast)
//   settings groupTrisHard: hardSafe: true (coarsening stops before it melts or breaks thin rigid flesh)
//   settings textures 'bake': aoSplit: true (parts on bones that move apart bake no AO onto each other)
//   add_bone rest 'hidden': deform: false (an effect bone never takes skin from the flesh it sits next to)
//   add_clip whose keys are all at rest (a shut door): holdRest: true (it still gets channels, so the GLB carries it)
//   add_clip with scales / beat_clip with a scale beat: scaleChildren: true (a bone with children scales with them carried)
//   contract moves with planted contacts (a walk kind, or contacts given): contactAt: 'tail' (the sole / toe tip, not the
//     ankle that lifts at heel-peel)
//   settings (any new one): glowStrength: true (a glow above 1 keeps its hue in the GLB: KHR_materials_emissive_strength,
//     not each channel clamped at 1), unless this op list sets glowStrength itself or the caller says the doc already
//     does (glow: false)
//   add_building / add_prop / add_vehicle / add_rubble: zfight: 'recess' (settings.zfightFix: flush trims, glass and
//     panels get their smaller coincident face moved 0.5 mm in, so they do not z-fight in a game)
//   add_lods: people: true (an add_person person gets thinner with the levels; it used to stay at almost full detail)
// body: false for ready bases: their ops reshape the version 1 starter shapes and must keep getting them.
import { GESTURES } from './gestures/index.js';
import { restOnly } from './restclip.js';

const PLANTED = ['idle', 'walk', 'run', 'trot'];
const ZFIGHTERS = ['add_building', 'add_prop', 'add_vehicle', 'add_rubble']; // their mergeSolids parts get zfight 'recess'
const EFFECTS = ['air', 'fluids'];
const PUFFING = ['mech', 'ground']; // families that draw smoke or dust among their motions
const LASTING = ['flame', 'campfire', 'flag', 'ooze']; // part of the object's look: only what they switch off hides
const MOST = { sparks: 24, confetti: 40 }; // particles alive at once per emitter (the rest: 12)

function effect(o) {
  const detail = o.detail ?? 'game';
  return {
    ...o, detail,
    ...(o.soft === undefined ? { soft: true } : {}),
    ...(o.reuse === undefined ? { reuse: true } : {}),
    ...(detail === 'game' && o.particles === undefined ? { particles: MOST[o.kind] ?? 12 } : {}),
    ...(o.rest === undefined ? { rest: LASTING.includes(o.kind) ? 'transient' : 'hidden' } : {}),
    // flame / smoke at game detail: the low-triangle look; steam: lit so white reads white; a timed pour fits its window
    ...(detail === 'game' && (o.kind === 'flame' || o.kind === 'smoke') && o.low === undefined ? { low: true } : {}),
    ...(o.kind === 'steam' && o.bright === undefined ? { bright: true } : {}),
    ...(o.kind === 'pour' && (o.start != null || o.stop != null) && o.fit === undefined ? { fit: true } : {}),
    // a leak's dark hole rides its own effect bone, so it hides at rest with the drops
    ...(o.kind === 'leak' && o.hole === undefined ? { hole: 'effect' } : {}),
    // confetti timed into a loop: last loop's bits are gone before the burst
    ...(o.kind === 'confetti' && o.start != null && o.tidy === undefined ? { tidy: true } : {}),
  };
}
const soled = (m) => m && typeof m === 'object' && m.contactAt === undefined && (m.contacts != null || /^(walk|run|hop|waddle|trot|gait)$/.test(m.kind || ''));
const bodied = (o) => o?.op === 'new_skeleton' && o.flesh && (o.template === 'humanoid' || o.template === 'quadruped');

export function newDefaults(ops, { body = true, glow = true } = {}) {
  const glowNew = glow && !ops.some((o) => o?.op === 'settings' && o.glowStrength !== undefined);
  return ops.map((o) => {
    if (o?.op === 'settings' && glowNew && o.glowStrength === undefined) o = { ...o, glowStrength: true };
    if (o?.op === 'settings' && o.groupTrisHard === true && o.hardSafe === undefined) o = { ...o, hardSafe: true };
    if (o?.op === 'settings' && ((o.mergeByMaterial === true && o.auditPieces === undefined) || (o.textures === 'bake' && o.aoSplit === undefined))) return { ...o, ...(o.mergeByMaterial === true && o.auditPieces === undefined ? { auditPieces: true } : {}), ...(o.textures === 'bake' && o.aoSplit === undefined ? { aoSplit: true } : {}) };
    if (o?.op === 'new_skeleton' && (o.flesh || o.species)) {
      return { ...o, ...(o.smooth === undefined ? { smooth: true } : {}), ...(body && bodied(o) && o.body === undefined ? { body: 2 } : {}),
        ...(body && bodied(o) && o.template === 'quadruped' && o.neckTaper === undefined && (o.body ?? 2) >= 2 ? { neckTaper: true } : {}) };
    }
    if (o?.op === 'add_person' && o.motion === undefined) return { ...o, motion: 2 };
    if (o?.op === 'procedural_clip' && o.planted === undefined && PLANTED.includes(o.kind)) return { ...o, planted: true };
    if (o?.op === 'gesture' && o.kind === 'hop' && o.planted === undefined) return { ...o, planted: true };
    if (o?.op === 'gesture' && EFFECTS.includes(GESTURES[o.kind]?.family)) return effect(o);
    if (o?.op === 'gesture' && PUFFING.includes(GESTURES[o.kind]?.family)) return { ...o, soft: o.soft ?? true, reuse: o.reuse ?? true, rest: o.rest ?? (LASTING.includes(o.kind) ? 'transient' : 'hidden') };
    if (o?.op === 'add_solid' && o.grainFit === undefined && (o.rotation || o.pattern || (o.from && o.to))) return { ...o, grainFit: true };
    if (o?.op === 'boolean' && o.mode === 'subtract' && o.paint === undefined) return { ...o, paint: 'tool' };
    if (o?.op === 'add_shell' && o.even === undefined) return { ...o, even: true };
    if (o?.op === 'add_lods' && o.people === undefined) return { ...o, people: true };
    if (ZFIGHTERS.includes(o?.op) && o.zfight === undefined) o = { ...o, zfight: 'recess' };
    if (o?.op === 'add_building' && o.roofItems === 0 && o.stairHut === undefined) return { ...o, stairHut: false };
    if (o?.op === 'add_bone' && o.rest === 'hidden' && o.deform === undefined) return { ...o, deform: false };
    if (o?.op === 'add_ik' && o.orient === 'bind' && o.level === undefined) return { ...o, level: true };
    if (o?.op === 'add_morph' && o.stretch === undefined && Array.isArray(o.edits) && o.edits.some((e) => Array.isArray(e?.scale) && e.scale.length === 3 && !(e.scale[0] === e.scale[1] && e.scale[1] === e.scale[2]))) return { ...o, stretch: true };
    if (o?.op === 'contract' && Array.isArray(o.moves) && o.moves.some(soled)) return { ...o, moves: o.moves.map((m) => (soled(m) ? { ...m, contactAt: 'tail' } : m)) };
    if (o?.op === 'add_clip' && o.scales && o.scaleChildren === undefined) o = { ...o, scaleChildren: true };
    if (o?.op === 'beat_clip' && o.scaleChildren === undefined && Array.isArray(o.beats) && o.beats.some((b) => b?.scale != null || b?.wiggle?.scale != null)) o = { ...o, scaleChildren: true };
    if (o?.op === 'add_clip' && o.onto === undefined && o.holdRest === undefined && restOnly(o)) o = { ...o, holdRest: true };
    if (o?.op === 'add_clip' && o.onto !== undefined && o.ik === false && o.layerIk === undefined) o = { ...o, layerIk: true };
    const over = o?.op === 'add_clip' ? o.onto : o?.op === 'beat_clip' ? o.base : undefined;
    if (over !== undefined && o.loop === undefined && o.keepLoop === undefined) return { ...o, keepLoop: true };
    if (o?.op === 'add_clip' && over === undefined && o.dropOrphans === undefined) return { ...o, dropOrphans: true };
    return o;
  });
}

// set_ops replaces a whole op list: the ops the doc already had come back untouched (get_doc shows them), so only
// what is new gets the newer choices, and a starter the doc already stood on stays the one it was.
export function newDefaultsOver(ops, had) {
  const same = new Set(had.map((o) => JSON.stringify(o)));
  const templates = new Set(had.filter((o) => o.op === 'new_skeleton' && (o.flesh || o.species)).map((o) => o.template));
  // (a doc that already chose glowStrength, in the old list or the new one, keeps its choice)
  const glow = ![...had, ...ops].some((o) => o?.op === 'settings' && o.glowStrength !== undefined);
  return ops.map((o) => (same.has(JSON.stringify(o)) || (o?.op === 'new_skeleton' && templates.has(o.template)) ? o : newDefaults([o], { glow })[0]));
}

// how get_doc shows an old starter, so that copying its ops into another doc builds the same body
export const showBody = (o) => (bodied(o) && o.body === undefined ? { ...o, body: 1 } : o);
