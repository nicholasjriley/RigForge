// Shipped bases packed from finished models: dinosaurs, birds, a kitten, a snake, a tank, a truck. Those models were
// built with their own generators in other projects; this takes their docs (models/<doc>.rig.json, or --from=<folder>),
// takes off what belonged to a game (team colours, leg bands, wing tags, a basket), trims the numbers in the clips, and
// packs the rest as a base. The JSON in bases/ is the copy that ships.
//   node tools/bases/packed.mjs [--write] [--only=trex] [--from=<folder holding the docs>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, run } from './lib.mjs';
import { pack as packOps, r5 } from './pack.mjs';

const RF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FROM = (process.argv.find((a) => a.startsWith('--from=')) || '').slice(7) || path.join(RF, 'models');
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

const DINO = 'recolour with edit_shape {id, set:{color}} (get_doc lists the parts); gestures footprints {into:\'walk\'}, look_around, breath_fog; render clip \'run\' to see it move.';
const FLYER = 'recolour with edit_shape {id, set:{color}} (get_doc lists the parts); render clip \'flap\' to see the wings beat.';
const BIRD = 'recolour with edit_shape {id, set:{color}} (get_doc lists the parts); render each clip to see the wings open. For another species, new_model {type:\'bird\'} builds one from a species card.';
const ARMY = 'recolour with edit_solid {name, set:{color}} (get_doc lists the parts); gesture engine_start; render clip \'cab_open\' to see inside the cab.';
const plates = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`plate${i}`, { color: '#b5763f' }]));

const wave = (bone, amp, phase, axis = 1) => [bone, Array.from({ length: 9 }, (_, i) => { const v = [0, 0, 0]; v[axis] = r5(amp * Math.sin(i / 4 * Math.PI + phase)); return [i * 0.4, v]; })];
const SNAKE_IDLE = { op: 'add_clip', name: 'idle', duration: 3.2, loop: true, keys: Object.fromEntries([wave('spine_1', 4, 0), wave('head', 5, 0.8), wave('spine_5', 3, 1.4), wave('spine_6', 4, 2.1), wave('spine_7', 6, 2.8), wave('spine_8', 8, 3.5)]) };

// Legs of a bird in flight: carried back under the tail, feet trailing (trail: the turn of each leg bone about X, in
// degrees). The finished model folded them up into the belly. Where a clip swings the legs to strike, the same swing now
// starts and ends in the trailed pose.
export function trailLegs(ops, trail) {
  const deg = (q) => 2 * Math.atan2(q[0], q[3]) * 180 / Math.PI, turn = (a) => r5([Math.sin(a * Math.PI / 360), 0, 0, Math.cos(a * Math.PI / 360)]);
  return ops.map((o) => {
    if (o.op !== 'add_clip' || !o.quats) return o;
    const quats = { ...o.quats };
    for (const sd of ['L', 'R']) {
      const hip = o.quats[`upperLeg.${sd}`]; if (!hip) continue;
      const rest = deg(hip[0][1]), far = hip.map(([, q]) => deg(q)).reduce((a, b) => (Math.abs(b - rest) > Math.abs(a - rest) ? b : a)), strikes = Math.abs(far - rest) > 1, at = hip.findIndex(([, q]) => deg(q) === far);
      for (const [bone, a] of Object.entries(trail)) {
        const id = `${bone}.${sd}`, there = o.quats[id] ? deg(o.quats[id][at][1]) : 0;
        quats[id] = strikes ? hip.map(([t, q]) => [t, turn(a + (there - a) * (deg(q) - rest) / (far - rest))]) : [[0, turn(a)], [o.duration, turn(a)]];
      }
    }
    return { ...o, quats };
  });
}

// A small bird's feet, tucked but in sight: the legs laid again from the hip, the foot back along the belly, the toes past
// it (heel, foot, toes: [y, z]; back: the hind toe's length as a share of the others). The finished model's toes ran up
// inside the chest, and only their tips showed.
export function layFeet(ops, { heel, foot, toes, back }) {
  const n = (y, z, l = Math.hypot(y, z)) => [y / l, z / l], d = n(toes[0] - foot[0], toes[1] - foot[1]), L = Math.hypot(toes[0] - foot[0], toes[1] - foot[1]);
  return ops.map((o) => {
    const [name, sd] = (o.id || o.bone || '').split('.'), at = (x, [y, z]) => r5([x, y, z]), side = sd === 'R' ? -1 : 1;
    if (o.op === 'move_joint') {
      const x = o.to[0], to = { 'lowerLeg tail': heel, 'foot head': heel, 'foot tail': foot, 'toes head': foot, 'toes tail': toes }[`${name} ${o.end}`];
      return to ? { ...o, to: at(x, to) } : o;
    }
    if (o.op !== 'add_shape' || !/^(L|R)$/.test(sd || '')) return o;
    const m = /^(toe|claw)(\d)$/.exec(name);
    if (name === 'tarsus') return { ...o, from: at(o.from[0], heel), to: at(o.to[0], foot) };
    if (name === 'heel') return { ...o, center: at(o.center[0], heel) };
    if (name === 'tibia') { const u = n(o.from[1] - heel[0], o.from[2] - heel[1]); return { ...o, to: at(o.to[0], [heel[0] + u[0] * 0.008, heel[1] + u[1] * 0.008]) }; }
    if (!m) return o;
    const k = Number(m[2]), hind = k === 3, x0 = side * 0.063, l = hind ? -L * back : L, tip = hind ? [foot[0] + d[0] * l * 0.4 + d[1] * L * back, foot[1] + d[1] * l * 0.4 - d[0] * L * back] : [foot[0] + d[0] * l, foot[1] + d[1] * l], fan = hind ? 0 : side * (k - 1) * L * 0.42;
    if (m[1] === 'toe') return { ...o, from: at(x0, foot), to: at(x0 + fan, tip) };
    const e = n(tip[0] - foot[0], tip[1] - foot[1]); // the claw goes on the way the toe goes
    return { ...o, from: at(x0 + fan * 0.97, [tip[0] - e[0] * 0.002, tip[1] - e[1] * 0.002]), to: at(x0 + fan * 1.2, [tip[0] + e[0] * 0.01, tip[1] + e[1] * 0.01]) };
  });
}

const MODELS = [
  { type: 'trex', doc: 'dn_trex', height: 2.5, aliases: ['tyrannosaurus', 't_rex', 'tyrannosaurus_rex', 'dinosaur'], next: DINO,
    description: 'a Tyrannosaurus rex (7.6 m long, 2.5 m tall): scaly brown hide with dark bands, heavy skull with graded teeth, two-fingered hands; jaw on bone jaw; clips idle, walk, run, attack, roar; planted feet',
    material: ['dn_', 'dino_'], cut: ['stripe', 'stripe_neck', 'brow'] },
  { type: 'triceratops', doc: 'dn_triceratops', height: 2.3, aliases: ['ceratopsian'], next: DINO,
    description: 'a Triceratops (6.5 m long, 2.3 m tall): barrel body on pillar legs, long brow horns, a rust-coloured frill with bumps round its edge, hooked beak; jaw on bone jaw; clips idle, walk, run (a charge), attack; planted feet',
    material: ['dn_', 'dino_'], set: { frill_signal: { color: '#a5623a', material: 'dn_hide' } } },
  { type: 'velociraptor', doc: 'dn_velociraptor', height: 0.8, aliases: ['raptor', 'dromaeosaur'], next: DINO,
    description: 'a Velociraptor (2.3 m long, 0.8 m tall): slim two-legged hunter with dark bands, feathered forearms, a stiff tail and a raised sickle claw on each foot; jaw on bone jaw; clips idle, walk, run, attack; planted feet',
    material: ['dn_', 'dino_'], cut: ['stripe', 'stripe_neck'] },
  { type: 'stegosaurus', doc: 'dn_stegosaurus', height: 2.7, aliases: ['stegosaur'], next: DINO,
    description: 'a Stegosaurus (6 m long, 2.7 m to the plate tips): arched green back with two rows of rust and tan plates, four tail spikes, a small low head; clips idle, walk, run, attack (a tail swing); planted feet',
    material: ['dn_', 'dino_'], set: plates },
  { type: 'brachiosaurus', doc: 'dn_brachiosaurus', height: 8.3, aliases: ['sauropod', 'long_neck', 'brontosaurus'], next: DINO.replace("footprints {into:'walk'}, ", ''),
    description: 'a Brachiosaurus (9.2 m long, 8.3 m tall): a giant long-necked plant eater, front legs taller than the back ones, domed nose, pillar legs, a short tail; jaw on bone jaw; clips idle, walk, run, attack; planted feet',
    material: ['dn_', 'dino_'], set: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`stripe${i}`, { color: '#4b4638' }])), add: [{ op: 'settings', groupTris: { skull: 1300 } }] },
  { type: 'pteranodon', doc: 'dn_pteranodon', height: 2.2, aliases: ['pterodactyl', 'pterosaur', 'flying_dinosaur'], next: FLYER,
    description: 'a Pteranodon in flight (8 m wingspan, 1.3 m off the ground): skin wings on one long finger each, a toothless beak, a backward head crest; clips soar, flap, attack (it flies: no standing clip)',
    material: ['dn_', 'dino_'], set: { crest: { color: '#b5582e' }, 'band.L': { color: '#55524b' }, 'band.R': { color: '#55524b' } }, lift: 1.6, add: [{ op: 'settings', unfold: true }] },
  { type: 'eagle', doc: 'bn_eagle', height: 2.6, aliases: ['bald_eagle', 'bird_of_prey', 'raptor_bird'], next: BIRD,
    description: 'a bald eagle in flight (built large: 12.5 m wingspan, 1 m off the ground; scale it down where you use it): white head and tail, brown wings with separate fingertip feathers, yellow hooked bill and feet; clips soar, flap, stoop (it flies: no standing clip)',
    material: ['bn_', 'bird_'], cut: ['tag.L', 'tag.R', 'nape_white'], add: [{ op: 'settings', zfightFix: 'recess' }], lift: 1.8, trail: { upperLeg: 60, lowerLeg: -14, foot: 86, toes: 40 } },
  { type: 'songbird', doc: 'bn_cardinal', height: 1.5, aliases: ['cardinal', 'red_bird', 'perching_bird'], next: BIRD,
    description: 'a northern cardinal (built large: 1.5 m tall, 2.1 m long; scale it down where you use it): red with a pointed crest, black mask, thick orange bill, wings that fold and open on feather blades; clips idle, hop, fly, peck',
    material: ['bn_', 'bird_'], cut: ['band.L', 'band.R'] },
  { type: 'hummingbird', doc: 'bn_hummingbird', height: 1.2, aliases: ['colibri'], next: BIRD,
    description: 'a ruby-throated hummingbird hovering (built large: 1.5 m long, 0.4 m off the ground; scale it down where you use it): shiny green back, red throat, needle bill, wings that beat inside a faint blur disc; clips hover, fly, jab (it flies: no standing clip)',
    material: ['bn_', 'bird_'], cut: ['band.L', 'band.R'], lift: 0.8, perch: { heel: [0.678, 0.044], foot: [0.6, 0.004], toes: [0.572, -0.028], back: 0.6 } },
  { type: 'kitten', offer: ['cat'], doc: 'kt_mitten', height: 1.1, aliases: ['kitty', 'cartoon_cat', 'cute_cat', 'calico_cat'],
    next: "make it act: gestures tail_swish {into:'idle'}, ear_flick {into:'idle'}, look_around, footprints {into:'walk'}; recolour the fur with edit_shape {id, set:{color}} (get_doc lists the parts).",
    description: 'a cute stylised calico kitten (1.1 m tall, toy proportions): big head, huge glossy eyes with lids that blink, pink ears on bones, whiskers, a springy tail; clips idle, walk; planted feet',
    material: ['kt_', 'cat_'], cut: [/^basket/, 'lid', 'lid_top', 'lid_knob', 'deploy', 'work', 'stow'] },
  { type: 'battle_tank', offer: ['tank'], doc: 'mm_mbt', height: 3, aliases: ['main_battle_tank', 'mbt', 'army_tank'], next: ARMY,
    description: 'a modern main battle tank (10.4 m with the gun, 3.8 m wide): turning turret (bone turret), gun that raises and recoils, tracks and road wheels, side skirts, hatches, a roof machine gun, a driver\'s cab inside; clips drive, fire, aim, cab_open, cab_close, wipe, idle',
    material: ['mm_', 'army_'], cut: [/^team(_\d+)?$/] },
  { type: 'army_truck', offer: ['truck'], doc: 'mm_cargo_truck', height: 3.3, aliases: ['truck', 'cargo_truck', 'lorry', 'military_truck'], next: ARMY,
    description: 'an eight-wheeled army cargo truck (7.3 m long, 3.3 m wide): canvas-covered bed, steering front wheels, opening cab doors, a furnished cab with a wheel and seats, wipers; clips drive, cab_open, cab_close, wipe, idle',
    material: ['mm_', 'army_'], cut: [/^team(_\d+)?$/], add: [{ op: 'settings', zfightFix: 'recess' }], set: { in_wheel_mark: { color: '#c9c4b0', material: 'mm_matte' } } },
  { type: 'corn_snake', offer: ['snake'], doc: 'snake_baby_pip', height: 0.14, aliases: ['cartoon_snake', 'baby_snake', 'cute_snake'],
    next: "make it act: gesture tongue_flick {into:'idle'}, look_around; recolour with edit_shape {id:'head', set:{color}}, the rings are band_1..6; render clip 'slither' to see it move.",
    description: 'a cute corn snake (0.9 m long): orange with dark red rings and a cream belly, a big soft head with glossy black eyes, a mouth that opens (bone jaw); the body lies on the ground on bones spine_1..8; clips slither, idle, yawn',
    cut: [/^goggle/, /^lens/, 'strap', 'key', /^key_/], clips: ['slither', 'yawn'], set: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`band_${i}`, { color: '#8a2f1c', material: 'skin' }])), add: [SNAKE_IDLE] },
];

for (const { type, offer = [], doc, height, aliases, description, next, trail, perch, ...how } of MODELS) {
  if (only.length && !only.includes(type)) continue;
  if (!fs.existsSync(path.join(FROM, `${doc}.rig.json`))) { console.log(`${type}: ${doc}.rig.json is not in ${FROM}; the shipped base is left as it is`); continue; }
  const packed = packOps(JSON.parse(fs.readFileSync(path.join(FROM, `${doc}.rig.json`), 'utf8')).ops, how), ops = trail ? trailLegs(packed, trail) : perch ? layFeet(packed, perch) : packed, has = (c) => ops.some((o) => /clip$/.test(o.op) && o.name === c), named = (k) => next.includes(k);
  const gestures = ['footprints', 'look_around', 'breath_fog', 'engine_start', 'tail_swish', 'ear_flick', 'tongue_flick'].filter(named).map((kind) => ({ op: 'gesture', kind, ...(kind === 'footprints' ? { into: 'walk' } : /swish|ear|tongue/.test(kind) && has('idle') ? { into: 'idle' } : {}) }));
  base({ type, aliases, offer, description, next, height, ops, gestures });
}

await run();
