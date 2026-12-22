// Shipped bases: the ultra-low-poly crowd agents (lowpoly_person, lowpoly_horse, lowpoly_car...). They were built
// with their own generators (the flow-agents project), which write models/fa_<name>.rig.json; this packs those docs
// as bases, so new_model {type:'lowpoly_horse'} starts from one. The JSON in bases/ is the copy that ships.
// node lowpoly.mjs [--write] [--only=lowpoly_horse] [--from=<folder holding the fa_*.rig.json docs>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, run } from './lib.mjs';

const RF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FROM = (process.argv.find((a) => a.startsWith('--from=')) || '').slice(7) || path.join(RF, 'models');

const FEET = 'planted feet, so it does not slide';
const WHEELS = 'wheels that turn a whole number of times per loop';
const LEAN = 'one-frame turn poses lean_L / lean_R';
// [type, source doc, height m, triangles, what it is, clips, extra aliases]
// (lowpoly_brawler, from fa_brawler, was cut from the shipped library on 2026-12-19: docs/BASES.md "Review")
const AGENTS = [
  ['lowpoly_person', 'fa_person', 1.75, 524, 'a pedestrian', 'idle, walk, run, panic and three run styles', ['lowpoly_pedestrian', 'lowpoly_human']],
  ['lowpoly_cyclist', 'fa_cyclist', 1.7, 700, 'a cyclist on a road bike', 'idle, ride, sprint', ['lowpoly_bicycle', 'lowpoly_bike']],
  ['lowpoly_motorbike', 'fa_motorbike', 1.5, 726, 'a motorbike with its rider', 'idle, ride, fast', ['lowpoly_motorcycle', 'lowpoly_biker']],
  ['lowpoly_car', 'fa_car', 1.4, 484, 'a sedan (4.5 m long)', 'idle, drive, brake, squish, flip, wrecks', ['lowpoly_sedan']],
  ['lowpoly_van', 'fa_van', 2.2, 408, 'a delivery van (4.9 m long)', 'idle, drive, brake, squish, flip, wrecks', ['lowpoly_delivery_van']],
  ['lowpoly_bus', 'fa_bus', 3, 576, 'a city bus (11 m long)', 'idle, drive, brake, squish, flip, wrecks', ['lowpoly_city_bus']],
  ['lowpoly_horse', 'fa_horse', 2.1, 724, 'a horse (1.5 m at the withers)', 'idle, walk, trot, gallop, canter', ['lowpoly_pony']],
  ['lowpoly_bison', 'fa_bison', 1.85, 718, 'a bison with a shaggy front', 'idle, walk, trot, gallop', ['lowpoly_buffalo']],
  ['lowpoly_wildebeest', 'fa_wildebeest', 1.5, 658, 'a wildebeest', 'idle, walk, trot, gallop', ['lowpoly_gnu']],
  ['lowpoly_cow', 'fa_cow', 1.45, 740, 'a black-and-white dairy cow', 'idle (grazing), walk, trot, gallop', ['lowpoly_cattle']],
  ['lowpoly_deer', 'fa_deer', 1.6, 696, 'a white-tailed buck', 'idle, walk, trot, gallop, pronk', ['lowpoly_stag', 'lowpoly_buck']],
  ['lowpoly_sheep', 'fa_sheep', 0.9, 504, 'a woolly sheep', 'idle (grazing), walk, trot, gallop', ['lowpoly_lamb']],
  ['lowpoly_dog', 'fa_dog', 0.7, 590, 'a retriever', 'idle (panting), walk, trot, gallop, bound', ['lowpoly_puppy']],
  ['lowpoly_elephant', 'fa_elephant', 3, 708, 'an elephant', 'idle, walk, amble', ['lowpoly_mammoth']],
  ['lowpoly_pigeon', 'fa_pigeon', 0.3, 258, 'a pigeon', 'idle (pecking), walk, fly, glide', ['lowpoly_bird']],
];

// rigid faceted parts that pass through one another at full stride (the hind feet land where the front ones were):
// accepted on crowd models, and declared so the check does not hold up an export
const CROSS = {
  lowpoly_horse: ['neck_body/blaze', 'neck_body/skull', 'cannon_h.*/hoof_h.*', 'thigh.*/gaskin.*', 'hoof_f.*/hoof_h.*', 'hoof_f.*/cannon_h.*', 'shoulder.*/forearm.*', 'barrel/hoof_f.*'],
  lowpoly_wildebeest: ['hoof_f.*/hoof_h.*', 'rump/barrel', 'barrel/brisket'],
  lowpoly_cow: ['neck_body/blaze', 'patch_barrel.*/gaskin.*'],
  lowpoly_deer: ['hoof_f.*/hoof_h.*', 'hoof_f.*/gaskin.*', 'cannon_f.*/gaskin.*', 'cannon_f.*/cannon_h.*', 'rump/barrel'],
  lowpoly_sheep: ['wool_neck/shoulder.*', 'hoof_f.*/hoof_h.*', 'wool_mid/hoof_f.*', 'wool_rear/cannon_h.*'],
  lowpoly_dog: ['paw_f.*/shank.*', 'barrel/chest_body', 'paw_f.*/paw_h.*', 'paw_f.*/hock.*', 'pastern_f.*/hock.*', 'pastern_f.*/paw_h.*', 'forearm.*/hock.*', 'rump/barrel'],
  lowpoly_elephant: ['foot_pad_f.*/foot_pad_h.*', 'forearm.*/haunch.*', 'forearm.*/shank.*', 'shoulder.*/haunch.*'],
};
const crossing = (type) => (CROSS[type] || []).map((pair) => { const [a, b] = pair.split('/'); return { op: 'allow_overlap', a, b, why: 'low-poly legs and body pieces cross at full stride' }; });

for (const [type, doc, height, tris, what, clips, extra] of AGENTS) {
  const file = path.join(FROM, `${doc}.rig.json`);
  if (!fs.existsSync(file)) { console.log(`${type}: ${file} is not there (its generator in flow-agents/gen writes it); the shipped base is left as it is`); continue; }
  const word = type.replace('lowpoly_', '');
  const ops = JSON.parse(fs.readFileSync(file, 'utf8')).ops;
  const move = /drive|ride/.test(clips) ? WHEELS : FEET;
  base({
    type, height,
    aliases: [`low_poly_${word}`, `crowd_${word}`, ...extra],
    description: `${what}, ultra low poly: ${tris} triangles, faceted, one bone per part (crowd-ready); clips ${clips}; ${move}; ${LEAN}`,
    next: "recolour a part with edit_solid {name, set:{color}} (get_doc lists the parts); export one skinned mesh for a crowd with export_glb {single:true}; guide {topic:'lowpoly'} covers budgets and crowd export. render to see it.",
    ops: [...ops, ...crossing(type)],
  });
}

await run();
