# Bases: ready-made starting models

`new_model {doc, type:'cow'}` starts from a **base**: a finished, rigged, coloured and animated model kept as an op list
in `bases/<type>.json`. Synonyms work (`cattle`, `heifer`), and plurals. Rig Forge ships 129 of them: 101 chunky toy-like ones, 13 [finished
models](#dinosaurs-6) (dinosaurs, birds, a kitten, a snake, a tank, a truck), and 15
[ultra low poly](#ultra-low-poly-15) ones for crowds. A person or a model can add more with `save_base`; those go to
`<models>/bases/` and are listed first.

Why: small models (Gemini Flash-Lite, local models) cannot design a new body, but they dress and animate a base well.
In the Flash-Lite batches, a task with a matching base took 7-10 calls and about a cent; the same task from scratch
usually failed or came out as a grey box. So the library is the lever.

**For a real human, use `add_person`** (`new_model {type:'person'}`, also man, woman, boy, girl, child): body, face, hair
and clothes in one op, see [PEOPLE.md](PEOPLE.md). The characters here (wizard, knight, pirate...) are toy-like figures in
costume, and `lowpoly_person` is the 524-triangle crowd figure.

![sheet 1](bases/sheet_1.png)
![sheet 2](bases/sheet_2.png)
![sheet 3](bases/sheet_3.png)
![sheet 4](bases/sheet_4.png)
![the finished models](bases/sheet_5.png)

## What every base has
- A clean check with flex on (scores 88-100; most 95+), no `floating` / `below-ground` / `overlap` / `clash`.
- Standing on y = 0 (flyers and swimmers hover; their height is in the description).
- Every part coloured, with a material; a chunky, toy-like low-poly look.
- At least one looping clip (idle, walk, trot, flap, swim, float, a prop's own motion).
- A rig that gestures find: humanoid / quadruped / bird / fish bone names; `ear.L/R` bones on animals; a leaf bone
  `body`/`slime` on wobbly things; effect sources named `wick`, `spout`, `chimney`, `exhaust`, `nozzle`, `burner`,
  `canopy`, `wand`/`staff`; moving parts (lids, doors, wheels, rotors, sails) on hinged bones.
- A `next` hint naming only gestures that were tried on it.
- The people and most of the farm and fantasy animals stand on the current starter body (a face, fingered hands, shoes
  or hooves, shaped legs) with planted walks; `tools/bases/rich.mjs` puts a base's costume on it.

The [ultra low poly](#ultra-low-poly-15) set is a different style with its own rules (faceted, exact triangle counts,
rigid parts, crowd export): see the catalogue section.

## Inspiration and licences
The look follows the free low-poly packs that indie game makers use, all CC0 (public domain, no attribution needed):
[Quaternius](https://quaternius.itch.io/quaternius-lowpoly-bundle) (animals, monsters, characters; also a CC0
[Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) in glTF),
[KayKit](https://kaylousberg.itch.io/block-bits) by Kay Lousberg, and Kenney. [Poly Pizza](https://poly.pizza) mixes
CC0 and CC-BY per model (CC-BY needs a credit). Nothing was downloaded or copied: the bases are original op lists built
in Rig Forge, taking only the style (big readable silhouettes, simple primitives, a few flat colours, exaggerated key
features) and the choice of subjects (what those packs find people need). Known characters were avoided on purpose.

Two ways those packs could be used directly later (not done; each needs a download):
- **Animations**: the CC0 Universal Animation Library could feed `import_clips` (GLB/FBX retargeting already exists)
  for the humanoid bases.
- **Meshes**: Rig Forge has no mesh import, so a CC0 model could only be a visual reference today.

## Building and rebuilding
The generators are in `tools/bases/` (README there): one per category, a shared harness that checks each base, tries
its gestures and writes the JSON, and a contact-sheet renderer. Five older bases (campfire, chest, ghost, goblin,
jellyfish) come from earlier scripts named in their `from` field. `rich.mjs` moves an op list written for the plain
starter body onto the current one; `lowpoly.mjs` packs the crowd models from their docs.

## Under the floor (2026-12-27)
`check` now reports a clip that takes a model under the floor (`clip-sinks`), and eleven bases had one the way `new_model` gives
them. Crocodile: its tail swung up and down in the walk, now it sweeps from side to side. Witch and wizard: broom and staff are
held higher. Bush: it sways less. Owl, duck, chicken and turkey (`flap`), seal, penguin and mimic: the body is lifted by what
each moment needs. The rowboat has a contract that says its hull and oars dip under y = 0 on purpose.

## Review (2026-12-19)
All 117 bases were rebuilt the way `new_model` gives them (the ops plus the tools' defaults for new ops), then
checked with flex on, built and exported, each in a fresh process: 233 s for the whole library, 0.1-15 s each. Every
base scored 94 or more, and none has `floating`, `below-ground`, `overlap`, `clash` or `feet-slide`. The score does not
count everything, though. The warnings it carries at no cost showed real faults, and 12 bases were fixed:

| base | fault | fix |
|---|---|---|
| goat | the pupils meshed to nothing: gold eyes without pupils | `groupDetail {pupils: 0.0025}` |
| crocodile | teeth simplified from 5524 to 44 triangles (nubs) | `groupTris {teeth: 900}` |
| owl | talons 5292 to 54 triangles | `groupTris {talons: 1400}` |
| snail, ladybug | eyes lost most of their triangles | `groupTris {eyes: ...}` |
| snowman | stick arms broke into fragments, dark fold slits | `unfold`, `groupTris {sticks: 1600}` |
| witch, yeti | a fold slit across the hair / a hand | `unfold` |
| giraffe, seal | 12 + 3 paint spots that the current body left off the surface (they never showed) | removed |
| alien | no mouth or nostrils: their paint sat 2-4 cm inside the head | moved onto the face |
| cyclops | it read as naked: bare skin with a small loincloth | a fur vest (right shoulder bare) and a knee-length fur kilt |

The fixes are one table, `FIX` in `tools/bases/lib.mjs`, applied after each generator. Before writing, each
regenerated base was compared with the shipped JSON: the shipped ops are an exact prefix of the new ones, so nothing
else changed. The contact sheets were re-rendered.

Cut: `lowpoly_brawler` (a pot-bellied man in a pink bikini, from the crowd set), because in a public library it
can read as a joke at someone's expense. `bases/lowpoly_brawler.json` is gone and `tools/bases/lowpoly.mjs` no longer
packs it; the crowd doc `fa_brawler` in the flow-agents project is untouched. That leaves 116 bases.

Still weak, not changed (each needs a decision or more work than a settings line):
- `ghost`, `jellyfish`, `pig`, `snail`, `whale` score 94. One flex warning each (a fused sheet or bell, a thigh, a
  jaw) is worth a look when those bases are next touched.
- `crocodile`: most teeth now survive, but they sit inside the closed jaw. `cyclops`: the single eye still looks
  stuck on.
- `golem`, `treant`, `gingerbread_man` stay on the plain v1 body (their own shapes cover it). That is fine for their look.
- Many props warn `grain-lost`: a `wood` material whose grain only shows in a baked export. That is expected (bases
  export vertex colours), not a fault.

No base was renamed or deleted.

## Added 2026-12-22: 13 finished models
`tools/bases/packed.mjs` packs models that were built as finished work in other projects. It takes off what belonged to a
game (team colours, leg bands, wing tags, a basket), trims the clip numbers to 5 decimals and lifts the flyers off the
ground. All 13 score 100 with flex on and build in 0.1-7 s. The birds are built large (their size is in the description).

Tried and left out: the big winged dragons and an Eastern dragon (46-88, about a minute to build; lighter copies tore at
the wings), and a retriever whose leg joints flip in its gallop. The older `dragon` base stays.

A base can list `offer` words: built-in `new_model` types it covers better than their plain starter (cat, snake, tank,
truck). `new_model {type:'cat'}` still builds the starter, and its `next` line names the finished kitten.

## How an agent finds them
- The lite quickstart lists the base names once (no aliases: ~100 names cost ~250 tokens, the aliases would be ~1k on
  every request; the low-poly ones as `lowpoly_<word>`).
- The agent loop names the bases a task mentions up front ("THIS TASK HAS A READY BASE"), ranked by where the word
  comes in the task and capped at three; word pairs and triples count ("pirate ship" finds `pirate_ship`). When a
  built-in type comes first ("a dog chewing bones"), it says the subject looks like that type instead.
- `guide {topic:'bases'}` describes every base.

## Catalogue

### Dinosaurs (6)

| type | also answers to | what it is |
|---|---|---|
| trex | tyrannosaurus, t_rex, tyrannosaurus_rex, dinosaur | a Tyrannosaurus rex (7.6 m long, 2.5 m tall): scaly brown hide with dark bands, heavy skull with graded teeth, two-fingered hands; jaw on bone jaw; clips idle, walk, run, attack, roar; planted feet |
| triceratops | ceratopsian | a Triceratops (6.5 m long, 2.3 m tall): barrel body on pillar legs, long brow horns, a rust-coloured frill with bumps round its edge, hooked beak; jaw on bone jaw; clips idle, walk, run (a charge), attack; planted feet |
| velociraptor | raptor, dromaeosaur | a Velociraptor (2.3 m long, 0.8 m tall): slim two-legged hunter with dark bands, feathered forearms, a stiff tail and a raised sickle claw on each foot; jaw on bone jaw; clips idle, walk, run, attack; planted feet |
| stegosaurus | stegosaur | a Stegosaurus (6 m long, 2.7 m to the plate tips): arched green back with two rows of rust and tan plates, four tail spikes, a small low head; clips idle, walk, run, attack (a tail swing); planted feet |
| brachiosaurus | sauropod, long_neck, brontosaurus | a Brachiosaurus (9.2 m long, 8.3 m tall): a giant long-necked plant eater, front legs taller than the back ones, domed nose, pillar legs, a short tail; jaw on bone jaw; clips idle, walk, run, attack; planted feet |
| pteranodon | pterodactyl, pterosaur, flying_dinosaur | a Pteranodon in flight (8 m wingspan, 1.3 m off the ground): skin wings on one long finger each, a toothless beak, a backward head crest; clips soar, flap, attack (it flies: no standing clip) |

### Birds, a kitten and a snake (5)

| type | also answers to | what it is |
|---|---|---|
| eagle | bald_eagle, bird_of_prey, raptor_bird | a bald eagle in flight (built large: 12.5 m wingspan, 1 m off the ground; scale it down where you use it): white head and tail, brown wings with separate fingertip feathers, yellow hooked bill and feet; clips soar, flap, stoop (it flies: no standing clip) |
| songbird | cardinal, red_bird, perching_bird | a northern cardinal (built large: 1.5 m tall, 2.1 m long; scale it down where you use it): red with a pointed crest, black mask, thick orange bill, wings that fold and open on feather blades; clips idle, hop, fly, peck |
| hummingbird | colibri | a ruby-throated hummingbird hovering (built large: 1.5 m long, 0.4 m off the ground; scale it down where you use it): shiny green back, red throat, needle bill, wings that beat inside a faint blur disc; clips hover, fly, jab (it flies: no standing clip) |
| kitten | kitty, cartoon_cat, cute_cat, calico_cat | a cute stylised calico kitten (1.1 m tall, toy proportions): big head, huge glossy eyes with lids that blink, pink ears on bones, whiskers, a springy tail; clips idle, walk; planted feet |
| corn_snake | cartoon_snake, baby_snake, cute_snake | a cute corn snake (0.9 m long): orange with dark red rings and a cream belly, a big soft head with glossy black eyes, a mouth that opens (bone jaw); the body lies on the ground on bones spine_1..8; clips slither, idle, yawn |

### Army vehicles (2)

| type | also answers to | what it is |
|---|---|---|
| battle_tank | main_battle_tank, mbt, army_tank | a modern main battle tank (10.4 m with the gun, 3.8 m wide): turning turret (bone turret), gun that raises and recoils, tracks and road wheels, side skirts, hatches, a roof machine gun, a driver's cab inside; clips drive, fire, aim, cab_open, cab_close, wipe, idle |
| army_truck | cargo_truck, lorry, military_truck | an eight-wheeled army cargo truck (7.3 m long, 3.3 m wide): canvas-covered bed, steering front wheels, opening cab doors, a furnished cab with a wheel and seats, wipers; clips drive, cab_open, cab_close, wipe, idle |

### Farm animals (10)

| type | also answers to | what it is |
|---|---|---|
| chicken | hen, rooster, chook, cockerel, chick | a plump white farm chicken (0.4 m): round body, red comb and wattle, yellow beak and legs, wings folded on bones, upright tail fan; clips idle, walk and flap |
| cow | cattle, heifer, dairy_cow, milk_cow | a black-and-white dairy cow (1.4 m): deep barrel body, patches, pink muzzle and udder, short horns, ears on bones, tufted tail; clips idle and walk |
| donkey | burro, jenny_donkey | a grey donkey (1.2 m to the head, ears above): long ears on bones, pale muzzle and belly, short dark mane, back stripe, tufted tail, dark hooves; clips idle, walk and trot |
| duck | duckling, farm_duck, drake, white_duck | a white farm duck (0.35 m): long boat body, flat orange bill, short orange legs with webbed feet, wings folded on bones, little upturned tail; clips idle, walk (waddle) and flap |
| goat | billy_goat, nanny_goat, kid_goat | a brown farm goat (0.8 m): lean body on thin legs, swept-back horns, white beard, gold eyes, ears on bones, dark back stripe, short upturned tail; clips idle, walk and trot |
| mouse | mice, field_mouse, house_mouse, barn_mouse | a little grey barn mouse (6 cm, 4 cm at the back): round pear body, pointed head with a pink nose, big round ears on bones, pink paws, a long thin tail; clips idle and walk |
| pig | hog, swine, piglet, sow, porker | a round pink farm pig (0.9 m): barrel body on stubby legs, flat snout with nostrils, floppy ears on bones, curly corkscrew tail, dark trotters; clips idle and walk |
| rabbit | bunny, hare, bunny_rabbit, cottontail | a brown rabbit sitting up (0.3 m with ears): long upright ears on bones, big folded hind legs with long feet, cream muzzle and chest, pink nose, white cotton tail; clips idle and hop |
| sheep | ewe, lamb, ram_sheep | a woolly sheep (0.9 m): a bumpy cloud of white fleece, dark face and thin dark legs, woolly cap, ears on bones, short woolly tail; clips idle and walk |
| turkey | tom_turkey, gobbler, wild_turkey, turkey_hen | a farm turkey (0.8 m): big round dark body, a fanned tail of banded feathers, bare blue head with a red snood and wattle, chest beard, wings folded on bones, pink legs; clips idle, walk and flap |

### Wild animals (12)

| type | also answers to | what it is |
|---|---|---|
| bat | fruit_bat, vampire_bat, flying_fox | a bat in flight (0.15 m body, 0.4 m wingspan): round fuzzy body with a pale ruff, big pink-lined ears on bones, tiny fangs, broad membrane wings raised in a V on wing_1..3, with finger bones, a thumb claw and a scalloped trailing edge; clips flap and idle (hovering) |
| bear | brown_bear, grizzly, grizzly_bear | a brown bear on all fours (1.2 m): heavy round body with a shoulder hump, thick legs and dark paws, round ears, a tan muzzle; clips idle and walk |
| crocodile | croc, alligator, gator, caiman | a crocodile (4 m long, 0.45 m high): long low armoured body, sprawled legs, a long toothy snout with a jaw bone, ridged scutes down the back and a long ridged tail (tail_1..6); clips idle and walk |
| deer | stag, red_deer, buck, whitetail | a stag (1.3 m at the shoulder, antler tips at 2.2 m): slim tan body, cream belly, throat and rump, long slim legs with dark hooves, side ears, branching antlers; clips idle, walk and trot |
| elephant | african_elephant, pachyderm, tusker | an African elephant (3 m): massive grey body on pillar legs with toenails, huge flat ears, ivory tusks, and a trunk that is a 6-bone chain (trunk_1..6) so it can curl; clips idle and walk |
| fox | red_fox, vixen | a red fox (0.45 m): orange coat, white bib and chin, black socks, tall pointed ears, a bushy white-tipped tail; clips idle and trot |
| giraffe | camelopard | a giraffe (5 m): very long neck with a short dark mane, brown patches over a golden coat, ossicones with dark knobs, long legs with dark hooves, a tufted tail; clips idle and walk |
| lion | lioness | a male lion (1.1 m): tawny body, a big shaggy dark mane, light muzzle, round ears, padded paws, a long tail with a dark tuft; clips idle and walk |
| monkey | capuchin, macaque | a monkey (0.6 m): brown fur, long arms, short legs, a pale face mask with a round muzzle, big side ears, a long tail that curls up behind (tail_1..5); humanoid bones; clips idle and walk |
| owl | horned_owl, eagle_owl, owlet | a horned owl perched upright (0.35 m): round brown body with a streaked pale front, a pale facial disc with huge yellow eyes, small hooked beak, ear tufts on bones (ear.L/.R), folded wings, feathered legs and talons; clips idle and flap |
| penguin | emperor_penguin, king_penguin | an emperor-style penguin (0.7 m): upright black egg body with a white front, white cheek patches, yellow throat, short beak, flat flippers (wing_1..3), wide orange feet; clips idle and waddle |
| turtle | tortoise, terrapin | a tortoise (0.25 m): a high domed shell with plates, a pale underside and rim, short sprawled legs, a head on a long neck that pokes out the front; clips idle and walk |

### Small creatures and sea life (10)

| type | also answers to | what it is |
|---|---|---|
| bee | bumblebee, honeybee, honey_bee, bumble_bee | a cartoon bumblebee (0.05 m long, about twice life size so it is workable; hovering about 0.04 m up, it does not touch the ground): black fuzzy thorax with a yellow collar, a round yellow abdomen with three black stripes, a stinger on bone stinger, big dark eyes, elbowed antennae antenna_1..2.L/.R, six dangling legs, clear glossy wings on wing_1.L/.R (hinge z, -30..70 deg); clip buzz (wings beat 12 times a second, the body bobs) |
| butterfly | monarch_butterfly | a butterfly in flight (0.1 m wingspan, hovering about 0.05 m up, it does not touch the ground): fuzzy dark body (root thorax, head, abdomen), big dark eyes, a curled proboscis, clubbed antennae antenna_1..2.L/.R, four big black wings with orange panels, black veins and white edge dots; each side is one part on wing_1.L/.R (hinge z, -40..85 deg, 85 = up over the back); clips flap (fast loop) and idle (slow open and close) |
| dolphin | bottlenose, bottlenose_dolphin | a bottlenose dolphin (2.5 m long, 1.1 m to the fin tip; it swims with its belly about 0.25 m above y = 0): sleek grey body with a pale belly, a round melon forehead, a beak with a smiling mouth (lower beak on bone jaw), a blowhole, a hooked dorsal fin on fin_dorsal, flippers on fin_pectoral.L/.R and horizontal flukes on tailfin; fish-template bones spine_1..4 + head; clip swim (up-and-down kick, loops) |
| frog | toad, bullfrog, tree_frog, froggy | a sitting green frog (0.12 m tall): plump body tipped up at the front, big gold eyes on top of a wide flat head, a cheek-to-cheek mouth line, pale belly and throat (jaw bone), dark back spots, folded back legs on webbed feet; root bone body; clips idle (breathing) and hop |
| ladybug | ladybird, lady_beetle, ladybird_beetle | a ladybug (0.03 m long, 0.021 m tall: about 4x life size so it is workable): a red domed back of two hollow wing cases case.L/.R (hinge z, 0..75 deg, they lift open) with black spots, black head with white cheeks and eyes, black pronotum with white sides, short antennae antenna_1..2.L/.R, six black legs on the insect-template leg bones, clear hind wings folded under the cases on wing_1.L/.R; clips walk (scuttle) and fly (cases open, wings swing out and beat, it lifts off: one-shot) |
| seal | harbor_seal, harbour_seal, grey_seal, seal_pup | a harbour seal (1.5 m long, 0.6 m tall to the top of its raised head; lying on the ground, y = 0): plump spotted grey sausage body with a pale belly, propped on its front flippers, round head with big dark eyes, a pale whiskered muzzle (whiskers are thin solids) and black nose, lower jaw on bone jaw; front flippers on upperArm/lowerArm/hand.L/.R, rear flippers on tail_1..2; root bone hips; clips idle (looks about), flop (the galumph on land) and clap (rears up and claps its front flippers) |
| shark | great_white, great_white_shark, reef_shark, mako | a shark (3 m long, 1.1 m from belly to fin tip; it swims with its belly about 0.25 m above y = 0): slate-grey torpedo with a white belly, pointed snout, a toothy grin (lower teeth on bone jaw), gill slits, a tall dorsal fin on fin_dorsal, swept pectorals on fin_pectoral.L/.R, a crescent tail on tailfin; fish-template bones spine_1..5 + head; clips swim (loop) and bite (jaw gapes and snaps shut with a lunge, one-shot) |
| snail | garden_snail, escargot, land_snail | a garden snail (0.08 m tall, 0.11 m long): a soft grey-olive foot on the LEAF bone body (it wobbles and squashes), neck and head with eye stalks eyestalk_1..2.L/.R (eyes on the tips) and two short feelers, a coiled brown shell with a spiral stripe on bone shell; clip glide (slow: the foot ripples, the neck bobs, the eye stalks sway) |
| whale | blue_whale, humpback, humpback_whale, grey_whale | a whale (15 m long, life size; 4 m deep; it swims with its belly about 0.4 m above y = 0): huge dark blue body with a big rounded head, a pale grooved throat on the lower jaw (bone jaw), a long mouth line, small eyes, long flippers on fin_pectoral.L/.R, a small dorsal fin, broad horizontal flukes on tailfin; bone spout on top of the head is the blowhole (fountain and steam find it); fish-template bones spine_1..4 + head; clip swim (slow up-and-down, loops) |
| worm | earthworm, nightcrawler, wormy | a pink earthworm (0.2 m long, 0.017 m thick) lying on the ground: serpent bones spine_1..10 with head forward, a raised ring at every segment, a pale saddle (clitellum) near the front, tiny eyes and a smile; clips wriggle (S-wave) and crawl (a hump rolls along it) |

### Fantasy creatures (12)

| type | also answers to | what it is |
|---|---|---|
| alien | martian, extraterrestrial, little_green_man, space_alien | a little green alien (1.2 m): huge domed head over a narrow chin, big slanted glossy black eyes, two antennae on bones antenna_1..2.L/R with glowing pink tips, thin limbs, a purple suit with a silver collar, cuffs, boots and a glowing belt buckle; humanoid bones; clips idle and walk |
| cyclops | cyclopes, one_eyed_giant | a one-eyed giant cyclops (3 m): one huge green eye under a heavy lid and unibrow, tusks, a tuft of hair, pot belly, a fur vest (right shoulder bare) and a shaggy fur kilt with a rope belt, a knobbly wooden club hanging from the right fist on bone club; humanoid bones; clips idle and walk |
| dragon | wyrm, western_dragon, winged_dragon | a green four-legged dragon (2 m to the wing tops, 1.1 m at the shoulder, 5.3 m nose to tail): big bat wings half-raised over the back on bones wing_1..3.L/R (own mesh groups wing.L / wing.R: arm and finger spars, a dark membrane), ivory horns and claws, a row of dark spikes from the neck down the tail to a spade, cream belly scales, yellow slit eyes, jaw on bone jaw; clips idle, walk and flap |
| gingerbread_man | gingerbread, gingerbread_cookie, ginger_bread_man, gingerbread_person | a gingerbread man cookie (0.3 m tall, 2.6 cm thick): the humanoid template flattened (flat cookie limbs, round flat head), white icing zigzags at wrists and ankles, icing eyes, smile and hair line, red and green gumdrop buttons; humanoid bones; clips idle and walk |
| golem | stone_golem, rock_golem, earth_golem | a chunky stone golem (2.5 m): rough boulder body, boulder shoulders with moss, huge forearms and block fists, a small blocky head with glowing cyan eyes under a heavy brow, a glowing rune on the chest; humanoid bones; clips idle and walk (slow, heavy) |
| griffin | gryphon, griffon | a griffin (1.8 m to the head, 1.15 m at the shoulder): eagle front with a white feathered head and ruff, hooked yellow beak (lower beak on bone jaw), feather ear tufts on bones, scaly yellow front legs with black talons, brown wings folded on bones wing_1..3.L/R (own mesh groups wing.L / wing.R); lion back with a tawny body, hind paws and a tufted tail; clips idle, walk and flap |
| mimic | mimic_chest, chest_monster, treasure_mimic | a mimic (0.6 m), a treasure-chest monster on four stubby clawed legs (bones leg_F/B.L/R): red-stained wood with gold bands and corners, rows of teeth on the box rim, a round barrel lid on bone lid (hinge x at the back, -50..26 deg, 26 = shut) with teeth, two glowing slit eyes and a red mouth inside, a lolling tongue on bones tongue_1..3; clips idle (breathes, tongue sways), chomp (snaps shut twice on its lolling tongue) and walk (scuttles) |
| slime | slime_blob, goo, ooze_blob, gelatinous_blob | a glossy green slime (0.4 m): a wobbly dome on a spreading puddle with drips, big white eyes, a little mouth and a shine spot, all on one leaf bone named slime (wobble, squash_hop and jiggle find it); clip idle (wobbles, loops) |
| snowman | snow_man, frosty_snowman, snow_figure | a snowman (1.6 m): three snowballs on bones hips / chest / head, coal eyes, smile and buttons, a carrot nose, stick arms with twig fingers on bones upperArm/lowerArm/hand.L/R, a red striped scarf and a black top hat with a red band on bone hat; clip idle (sways, looks about) |
| treant | ent, tree_person, tree_man, tree_folk, walking_tree | a treant, a walking tree person (3 m to the brow, 3.4 m to the top of the leaves): grooved bark trunk body, branch arms with twig fingers and leafy twigs, root feet splaying over the ground, hollow glowing eyes, a knot nose and a mossy beard, a leafy crown on bone canopy (falling_leaves finds it); humanoid bones; clips idle and walk (slow) |
| unicorn | unicorns, licorne | a white unicorn (1.6 m at the withers, 2.1 m to the horn tip): a gold spiral horn on bone horn, a pastel pink/lilac/blue flowing mane and tail, gold hooves with white fetlock tufts, ears on bones; clips idle, walk and trot |
| yeti | abominable_snowman, snow_beast | a shaggy white yeti (2.4 m): thick fur all over, very long arms, a blue-grey face with a heavy brow, broad muzzle and fangs, a pointed fur crest, blue-grey hands and big feet; humanoid bones; clips idle and walk |

### Characters (12)

| type | also answers to | what it is |
|---|---|---|
| astronaut | cosmonaut, spaceman, spacewoman, space_explorer | a toy-like astronaut (1.7 m): puffy white space suit, round helmet with a dark glossy visor, life-support backpack with a jet nozzle (bone jetpack), chest control panel with glowing buttons, grey gloves and boots, orange arm patches and cuffs; clips idle and walk |
| chef | cook, head_chef | a toy-like chef (1.7 m): tall puffy white toque (bone hat), white double-breasted jacket with black buttons, red neckerchief, white apron over dark trousers, curly black moustache, a wooden spoon in the right hand (bone spoon); clips idle and walk |
| king | monarch, sovereign | a toy-like king (1.7 m): gold crown with points and rubies (bone crown), long purple robe with ermine trim, a flowing red cape on its own bone chain (cape_1..4), white beard, a gold sceptre with a glowing ruby in the right hand (bone sceptre); clips idle and walk |
| knight | armoured_knight, armored_knight, paladin, soldier_in_armour, warrior | a toy-like knight (1.7 m) in brushed steel plate: round helm with a visor slit, breathing holes and a red plume, big pauldrons, a blue surcoat with a gold cross, a sword held up in the right hand (bone sword) and a blue heater shield with a gold cross on the left arm (bone shield); clips idle and walk |
| mermaid | sea_maiden, mermaiden, merfolk | a toy-like mermaid (1.7 m): human upper body with a coral shell top and long golden hair with a starfish, a blue-violet fish tail on a 5-bone chain (tail_1..5) curling forward to a big two-lobed fluke; clips idle and swim (floats, the tail sweeps) |
| ninja | shinobi | a toy-like ninja (1.7 m): dark suit and hood with only the eyes showing, red headband with trailing tails, red sash belt, grey wraps on forearms and shins, a katana slung across the back; clips idle and walk |
| pirate | buccaneer, corsair, pirate_captain | a toy-like pirate captain (1.7 m): black hat with a skull badge (bone hat), eye patch, black beard, red long coat with gold buttons, a steel hook for a left hand and a wooden peg leg on the right; clips idle and walk |
| scarecrow | strawman, straw_man, tattie_bogle | a toy-like scarecrow (1.8 m) that walks: burlap sack head with button eyes, stitched grin and a carrot nose, floppy straw hat (bone hat), red plaid shirt and blue overalls with patches, straw poking out of the cuffs, collar and trouser legs; clips idle and walk |
| skeleton | skelly, bones, skeletal_warrior | a toy-like walking skeleton (1.7 m): big skull with dark eye holes, nose hole and teeth, open ribcage on a spine column, thin bone-white limbs with knobbly joints; clips idle, walk and rattle (a twitchy bone-rattling idle) |
| viking | norseman, viking_warrior, norse_warrior | a toy-like viking (1.7 m): steel helmet with two big horns and a nose guard (bone helmet), bushy ginger beard with braids, fur mantle, green tunic, bare forearms with leather bracers, a round painted shield on the left arm (bone shield); clips idle and walk |
| witch | hag, sorceress, crone | a toy-like witch (1.7 m): green skin, long pointy nose, black dress with a ragged hem, tall crooked black hat with a purple band (bone hat), long black hair, a broom held bristles-down in the right hand (bone broom); clips idle and walk |
| wizard | sorcerer, mage, warlock, magician | a toy-like wizard (1.7 m): long blue robe with gold trim, tall pointed hat (bone hat), big white beard, a wooden staff with a glowing orb in the right hand (bone staff); clips idle and walk |

### Props (16)

| type | also answers to | what it is |
|---|---|---|
| anvil | smithy_anvil, blacksmith_anvil | a blacksmith's anvil on a tree-stump block (0.4 m to the face): horn, heel and a polished face, a glowing hot bar on it and a hammer resting on the bar (bone hammer, hinge z at the handle end, 0 to -55: negative lifts it); clip strike (the hammer lifts and bangs down on the bar, sparks burst) |
| barrel | cask, keg, hogshead | a bulging oak barrel (0.9 m) with stave seams, four iron hoops, a bung, a hollow inside, a lid on bone lid (hinge x at the back, 0 to -110 deg) and a brass tap on bone tap; clip idle (ale drips from the tap) |
| bell | church_bell, temple_bell, bell_frame | a bronze bell (0.5 m frame, 0.6 m to the ridge) hung on an iron axle in a little wooden A-frame with a red ridge cap: bell on bone bell (hinge x, -45..45), clapper on bone clapper (hinge x, -24..24); clip ring (the bell swings to and fro, the clapper lags behind) |
| book | tome, spellbook, grimoire | a leather-bound spellbook lying flat (0.25 m long, 0.18 wide, 0.05 thick) with gold corners and a glowing blue gem: back cover, spine and pages on bone book, front cover on bone cover (hinge z along the spine, 0..170 deg), one page on bone page (hinge z, flips when the cover is open); clip open (opens, a page turns and back, closes; loops) |
| candle | taper, chamberstick, candlestick | a lit wax candle (0.2 m) in a brass chamberstick with a finger ring, wax drips down its side; the flame sits on bone wick; clip flicker (a calm candle flame, loops) |
| cauldron | witch_cauldron, witches_cauldron | a fat iron witch's cauldron (0.5 m) on three stubby legs over a log fire, with side lugs and rings: hollow pot on bone cauldron (head = inside floor y 0.13, tail = rim), logs and embers on bone logs; clip brew (green brew boils with bubbles and steam, a small fire licks underneath) |
| clock | mantel_clock, mantle_clock, timepiece | an arched wooden mantel clock (0.4 m): cream face with hour ticks and a brass bezel, hands on bones hour_hand and minute_hand (hinge z, set at 10:10; negative = clockwise), a pendulum on bone pendulum (hinge z) behind a brass-framed glass door on bone door (hinge y, 0 to -110); clips tick (the pendulum swings, loops) and time_flies (the hands race round, 12 s loop) |
| lamp | table_lamp, bedside_lamp, reading_lamp | a table lamp (0.5 m): mustard ceramic base, brass stem and harp, a glowing bulb on bone bulb, a cream fabric shade with rust trim, a brass pull chain on bone chain; clip idle (the chain swings, the light pulses softly) |
| lantern | hurricane_lantern, storm_lantern, hand_lantern | an iron lantern (0.35 m): base, four corner posts, amber glass, pyramid roof and a candle inside (flame on bone wick); the bail handle is on bone handle (hinge x, -40..40); clip idle (the handle sways, the flame flickers) |
| mailbox | postbox, letterbox, mail_box | a rural mailbox (1.21 m) on a wooden post: an arched blue tin box (hollow, open at the front) on bone mailbox, its door on bone door (hinge x along the bottom front edge, 0..100 opens it down), a red flag on bone flag (hinge x, 0..90 raises it); clip mail (the door drops open, the flag goes up, both go back) |
| potion | potion_bottle, elixir, philter | a round glass potion flask (0.2 m) of glowing purple brew with a gold neck ring and a cork: glass and brew on bone bottle, bone neck at the mouth, cork on bone cork (slide y 0..0.08); clips idle (bubbles rise in the brew) and pop (the cork pops up and drops back) |
| shield | round_shield, buckler, targe | a round plank shield (0.7 m) standing on its rim: five planks painted red and cream, an iron rim and twelve studs, a domed steel boss (bone boss at its centre), a grip bar at the back; clip idle (rocks gently on its rim) |
| signpost | sign_post, fingerpost, guidepost, waymarker | a wooden crossroads signpost (1.8 m): a capped post on crossed feet with three arrow boards pointing different ways, and a blue painted sign with a gold emblem hanging on chains from an arm (bone sign, hinge x); clip idle (the hanging sign creaks to and fro) |
| sword | longsword, broadsword | a knight's longsword (1.0 m) standing on its point: diamond-section steel blade with a fuller on bone sword, gold crossguard, leather-wrapped grip and gold pommel on bone hilt, a ruby on bone gem; clip idle (turns slowly on its point, the ruby glints) |
| teapot | tea_pot | a round teal ceramic teapot (0.21 m tall, 0.33 m spout to handle) with a cream band and foot: body on bone pot, lid on bone lid (hinge x at the back, 0 to -100 deg), spout on bone spout, loop handle at the back; clip idle (steam from the spout, the lid rattles) |
| torch | brand, pitch_torch, firebrand | a burning pitch torch (0.6 m) in a wrought-iron tripod stand with a prong cup: the stick and tarred cloth head on bone torch (the flame sits on its tip); clip burn (a wild flame with embers floating up) |

### Scenery and buildings (13)

| type | also answers to | what it is |
|---|---|---|
| bush | shrub, berry_bush, shrubbery | a round leafy bush (0.8 m tall, 1.1 m across) with red berries: seven leaf clumps, six on bones leaf_1..leaf_6 (they flutter) and the top one on bone foliage, on a two-bone stem (stem_1, stem_2) with twigs; clip idle (the bush rustles in the wind) |
| cactus | saguaro, saguaro_cactus, desert_cactus | a saguaro cactus (2.5 m) on a sand mound: a ribbed green column on bones trunk_1..3 with rows of pale spines, two arms that bend up (bones arm_L1/arm_L2, arm_R1/arm_R2), a pink flower on top (bone flower) and a pink bud on the right arm (bone flower_2); clip idle (a gentle sway in the hot wind) |
| flower | potted_flower, flowerpot, pot_flower, blossom | a pink flower in a terracotta pot (0.4 m): a 3-bone stem (stem_1..3), two leaves on bones leaf.L/leaf.R, six petals on bones petal_1..6 (modelled open) round a yellow centre on bone stamen, the head on bone flower; clip idle (it sways, the petals and leaves flutter) |
| fountain | garden_fountain, water_fountain, stone_fountain | a round stone garden fountain (1.35 m, 1.76 m across): a hollow basin with a pool of water (solid water, surface y 0.38), a pedestal with an upper bowl and a finial on bone pedestal, a brass nozzle on bone spout (tail y 1.4); clip idle (eight arcs of water rise 0.15 m and fall from the spout into the basin, with ripples, loops) |
| house | cottage, home, small_house | a storybook cottage (5 m to the ridge, 4.4 x 3.6 m): cream walls with dark corner beams on a stone footing, a steep red tiled roof, a brick chimney on bone chimney (its tail is the smoke point), a plank front door on bone door (hinge y on its left edge, 0 to -105 opens it outward), warm lit windows with green shutters and a flower box, a door step and hood; clips idle (smoke curls from the chimney) and open (the door swings open and shut) |
| lighthouse | light_house, beacon_tower, lighthouse_tower | a red-and-white striped lighthouse (10 m) on a rock plinth: tapered tower with a blue door and lit windows, an iron gallery with a railing, a glass lamp room with a glowing lamp, lenses and reflectors on bone lamp (hinge y), a red roof with a lightning rod on bone rod; clip idle (the lamp turns every 8 s and two light beams sweep round) |
| oak_tree | oak, tree, deciduous_tree, shade_tree | a big round oak tree (5 m): a chunky faceted trunk on bones trunk_1..3 with root flares and a knothole, three branches (branch.L, branch.R, branch_back), a round crown of ten leafy clumps on bone canopy (tail = crown centre, ~1.9 m across); clip idle (the tree sways in the wind, a gust once a loop) |
| pine_tree | pine, fir, fir_tree, spruce, evergreen, conifer | a tall pine tree (6 m): a straight trunk on bones trunk_1..4 with five stacked dark-green needle tiers riding the trunk (the middle tier on bone canopy) and a few pine cones; clip idle (sways in the wind) |
| rock | boulder, stone, big_rock | a lumpy grey boulder (0.6 m tall, 1.2 m across) with a mossy cap and a pebble, all on bone rock; three grass tufts at its foot on bones stalk_1..stalk_3 (one with a daisy); clip idle (the grass sways in the breeze; the rock itself is still) |
| sunflower | sun_flower, helianthus | a tall sunflower (1.85 m) on a little soil mound: stem on bones stem_1..5, four big leaves on leaf_1..4, a heavy head facing forward (+z) on bone flower (brown seed disc, green back with sepals) with eighteen yellow petals on petal_1..18 (modelled open); clip idle (it sways in the wind, the leaves and petals flutter) |
| tent | camping_tent, ridge_tent, pup_tent | an orange canvas ridge tent (1.45 m to the ridge, poles 1.6 m; 1.8 x 2.1 m) on a groundsheet: two roof panels and a back wall, two front door flaps on bones flap.L (hinge along its sloping edge, 0..-160 opens) and flap.R (0..160 opens), wooden poles inside (the front one on bone pole), guy ropes to pegs, a blue bedroll inside; clips idle (the flaps stir in the wind) and open (the flaps fold open, hold, and close) |
| well | wishing_well, water_well, stone_well | a round stone well (2.2 m to the ridge, 1.65 m across): a hollow ring of stone blocks with water inside (surface y 0.4), two wooden posts and a red shingled gable roof, a winch with a rope drum and crank on bone winch (hinge x), the rope on bone rope (scales in y as it pays out) and a wooden bucket on bone bucket (slide y, 0 to -0.65); clip draw (the crank turns, the bucket goes down, splashes into the water and is wound back up) |
| windmill | wind_mill, grain_mill, tower_mill | a country windmill (8 m to the top sail): a tapered octagonal cream tower on a stone plinth with a door, windows and trim bands, a red-brown domed cap on bone cap (hinge y, turns it into the wind), four lattice sails with cloth on a hub on bone sails (hinge z, at the front +z); clip turn (the sails go round once every 6 s, loops) |

### Vehicles (11)

| type | also answers to | what it is |
|---|---|---|
| airplane | aeroplane, plane, prop_plane, light_aircraft | a chunky little prop plane (8 m long, 9 m span, 3.3 m tall) on tricycle gear: yellow rounded fuselage with a red cheat line and cowling, low wing with red tips, a bubble canopy, tail fin and tailplane; a two-blade propeller on bone propeller (hinge z), wheels on bones wheel.L / wheel.R / wheel_nose (hinge x, the others follow wheel.L), wingtip lamps lamp.L (green) / lamp.R (red), an exhaust stub on bone exhaust; clips idle (the prop spins as a blur, the airframe buzzes) and taxi (prop and wheels turn) |
| bicycle | bike, push_bike, pushbike, cycle | a classic bicycle (1.7 m long, 1.07 m to the bell) standing on a kickstand: red diamond frame (bone frame), 12-spoke wheels on bones wheel_front / wheel_rear (hinge x, the rear follows the front; + rolls forward), fork, chrome handlebar with leather grips, a bell and a front lamp on bone handlebar (hinge about the head tube, -45..45 steers), cranks and chainring on bone crank (hinge x) with pedals on bones pedal.L / pedal.R (they counter-turn to stay level), chain, leather saddle (top y 0.99, z -0.25); clip ride (wheels and cranks turn; loops) |
| helicopter | chopper, heli, copter, whirlybird | a chunky orange helicopter (9 m long, 3.9 m tall, 9 m rotor) on skids: cabin with a glass bubble nose and two seats, engine cowl, tail boom, cream fin and tailplane; a four-blade main rotor on bone rotor (hinge y), a tail rotor on bone tail_rotor (hinge x), a red beacon on bone beacon atop the fin; clip idle (both rotors spin as blurs, the airframe buzzes) |
| hot_air_balloon | air_balloon, montgolfier, balloon_basket | a hot air balloon (7 m tall): a red envelope with eight cream gores (hollow, open at the mouth) on bone envelope, a leather load ring, four ropes down to a wicker basket (1.3 m, hollow, weave bands, leather rim, four sandbags) on bone basket, a steel burner on bone burner (the flame sits on its tip, burning up into the mouth); clip float (it lifts 1.2 m and bobs gently, the burner flame flickers; loops) |
| pirate_ship | galleon, pirate_galleon, buccaneer_ship | a chunky pirate galleon (12 m long with the bowsprit, 8.2 m to the flagpole): brown hull with a red bottom, gold wale and eight cannons in black ports, a stern castle with glowing windows, a lantern and a helm (bone helm, hinge z), three masts (bones mast_main, mast_fore, mast_mizzen) with four square sails on hinged bones sail_main_1/2, sail_fore_1/2 (hinge x at the yard, + billows forward) and a mizzen sail (bone sail_mizzen, hinge y), a jib, a crow's nest and a black jolly roger (cloth chain flag_1..5 on bone flagpole); everything rides bone hull (pivot at the waterline); clip rock (the hull rolls and pitches, the sails fill and slacken, the helm turns, the flag flutters; loops) |
| rocket | rocketship, rocket_ship, space_rocket | a retro toy rocket (6 m) standing on three red fins on a round launch pad (0.9 m deck on four legs, a hazard rim, a flame hole and a deflector cone; bone pad), 6.85 m in all: cream body with a red nose cone and band, a brass porthole (bone body), a bell nozzle on bone nozzle (points down; flames leave nozzle.tail); clips idle (engine test-fire on the pad: a rocket flame and a rumble; loops) and liftoff (one-shot: the rocket climbs off the pad on its flame, the pad stays) |
| rowboat | rowing_boat, dinghy, skiff, row_boat | a wooden rowboat (3 m long, 0.7 m to the bow): a hollow blue hull with a white gunwale band and strakes, plank floor, three thwarts and a stern seat, brass oarlocks; red-bladed oars on bones oar.L / oar.R (ball joints at the oarlocks), everything rides bone hull (pivot at the waterline); clips rock (the hull rolls and pitches on the water, loops) and row (the oars sweep, dip and pull, the boat surges) |
| submarine | sub, u_boat, submersible | a chunky toy submarine (10 m long, 4 m to the periscope) resting on its keel: orange cigar hull with a cream stripe and ten glowing portholes, a conning tower with a two-stage periscope (slide bones periscope_1 / periscope_2, head on bone scope, hinge y) and a hatch on bone hatch (hinge x, 0 to -110 opens), teal cross tail fins, a three-blade brass propeller on bone propeller (hinge z), a lamp on the nose (bone lamp); clip cruise (the prop spins, the hull bobs, bubbles stream off the prop; loops) |
| tractor | farm_tractor, farmtractor | a chunky farm tractor (3.5 m long, 2.65 m to the canopy): orange hood with a cream stripe, grille and chrome headlamps (bones lamp.L / lamp.R), big rear wheels with tread lugs and cream rims (bones wheel_rear.L/R) and small front wheels (wheel_front.L/R), all hinge x following wheel_rear.L (+ rolls forward), orange fenders, a seat, a steering wheel on bone steering (turns about its column), a roll-bar canopy, an exhaust stack on bone exhaust, a tow hitch; clips idle (the engine ticks over and rumbles, smoke puffs from the stack; loops) and drive (the wheels roll, the steering wheel turns, the stack chuffs; loops) |
| train | locomotive, steam_engine, steam_train, choo_choo, loco | a toy steam locomotive (8 m long, 4 m to the chimney top): red boiler with brass bands, black smokebox and chimney (bone chimney), a brass steam dome and sand dome, a brass whistle (bone whistle), green cab with windows and a black roof, steam cylinders, a steel cowcatcher and red buffer beam, a headlamp (bone lamp); six red driving wheels (wheel_1..3.L/R) and four pony wheels (pony_1..2.L/R) on hinge-x bones that all follow wheel_1.L (+ rolls forward), steel coupling rods on bones rod.L / rod.R; clip chug (the wheels turn, the rods go round on the crank pins, coal smoke puffs from the chimney; loops) |
| ufo | flying_saucer, saucer, spaceship_saucer | a silver flying saucer (5 m across, 2.95 m tall) on three folding legs (bones leg_1..3, hinges about their tangents, + swings the foot out and up, 0..60): a ring of yellow and cyan lights on bone ring (hinge y), a glass dome with a little green alien inside (bone alien), a glowing engine underneath and a green see-through tractor beam cone on bone beam (a leaf: scale it to stretch it); everything rides bone body; clip hover (it hangs 1.4 m up and bobs, legs folded, the light ring spins, the beam stretches to the ground; loops) |

### Ultra low poly (15)

250-740 triangles each, faceted, one bone per part, for thousands on screen. Every one has its moving clips and one-frame
turn poses `lean_L` / `lean_R` for banking into a corner. They come from 15 of the 16 crowd agents in the `flow-agents`
project (the bikini brawler was cut, see the review above). Where legs cross at full stride the base declares it
(`allow_overlap`), so it does not block export.

- Recolour a part: `edit_solid {name, set:{color}}` (`get_doc` lists the parts).
- One skinned mesh per agent: `export_glb {single:true}`.
- Making your own, budgets and detail levels: `guide {topic:'lowpoly'}` and "Ultra low poly" in the README.

| type | also answers to | what it is |
|---|---|---|
| lowpoly_person | low_poly_person, crowd_person, lowpoly_pedestrian, lowpoly_human | a pedestrian, ultra low poly: 524 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, run, panic and three run styles; planted feet, so it does not slide |
| lowpoly_cyclist | low_poly_cyclist, crowd_cyclist, lowpoly_bicycle, lowpoly_bike | a cyclist on a road bike, ultra low poly: 700 triangles, faceted, one bone per part (crowd-ready); clips idle, ride, sprint; wheels that turn a whole number of times per loop |
| lowpoly_motorbike | low_poly_motorbike, crowd_motorbike, lowpoly_motorcycle, lowpoly_biker | a motorbike with its rider, ultra low poly: 726 triangles, faceted, one bone per part (crowd-ready); clips idle, ride, fast; wheels that turn a whole number of times per loop |
| lowpoly_car | low_poly_car, crowd_car, lowpoly_sedan | a sedan (4.5 m long), ultra low poly: 484 triangles, faceted, one bone per part (crowd-ready); clips idle, drive, brake, squish, flip, wrecks; wheels that turn a whole number of times per loop |
| lowpoly_van | low_poly_van, crowd_van, lowpoly_delivery_van | a delivery van (4.9 m long), ultra low poly: 408 triangles, faceted, one bone per part (crowd-ready); clips idle, drive, brake, squish, flip, wrecks; wheels that turn a whole number of times per loop |
| lowpoly_bus | low_poly_bus, crowd_bus, lowpoly_city_bus | a city bus (11 m long), ultra low poly: 576 triangles, faceted, one bone per part (crowd-ready); clips idle, drive, brake, squish, flip, wrecks; wheels that turn a whole number of times per loop |
| lowpoly_horse | low_poly_horse, crowd_horse, lowpoly_pony | a horse (1.5 m at the withers), ultra low poly: 724 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, trot, gallop, canter; planted feet, so it does not slide |
| lowpoly_bison | low_poly_bison, crowd_bison, lowpoly_buffalo | a bison with a shaggy front, ultra low poly: 718 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, trot, gallop; planted feet, so it does not slide |
| lowpoly_wildebeest | low_poly_wildebeest, crowd_wildebeest, lowpoly_gnu | a wildebeest, ultra low poly: 658 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, trot, gallop; planted feet, so it does not slide |
| lowpoly_cow | low_poly_cow, crowd_cow, lowpoly_cattle | a black-and-white dairy cow, ultra low poly: 740 triangles, faceted, one bone per part (crowd-ready); clips idle (grazing), walk, trot, gallop; planted feet, so it does not slide |
| lowpoly_deer | low_poly_deer, crowd_deer, lowpoly_stag, lowpoly_buck | a white-tailed buck, ultra low poly: 696 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, trot, gallop, pronk; planted feet, so it does not slide |
| lowpoly_sheep | low_poly_sheep, crowd_sheep, lowpoly_lamb | a woolly sheep, ultra low poly: 504 triangles, faceted, one bone per part (crowd-ready); clips idle (grazing), walk, trot, gallop; planted feet, so it does not slide |
| lowpoly_dog | low_poly_dog, crowd_dog, lowpoly_puppy | a retriever, ultra low poly: 590 triangles, faceted, one bone per part (crowd-ready); clips idle (panting), walk, trot, gallop, bound; planted feet, so it does not slide |
| lowpoly_elephant | low_poly_elephant, crowd_elephant, lowpoly_mammoth | an elephant, ultra low poly: 708 triangles, faceted, one bone per part (crowd-ready); clips idle, walk, amble; planted feet, so it does not slide |
| lowpoly_pigeon | low_poly_pigeon, crowd_pigeon, lowpoly_bird | a pigeon, ultra low poly: 258 triangles, faceted, one bone per part (crowd-ready); clips idle (pecking), walk, fly, glide; planted feet, so it does not slide |

### Earlier hand-made bases (5)

| type | also answers to | what it is |
|---|---|---|
| campfire | bonfire, fire, camp_fire, firepit | a campfire: a ring of stones, five logs in a tepee and glowing embers, burning with flame, smoke and embers (clip burn) |
| chest | treasure_chest, trunk, coffer, strongbox | a hollow wooden treasure chest with iron bands and a gold lock; the lid hinges at the back (bone lid, hinge x, 0 to -105 deg); clip open (opens, holds, closes) |
| ghost | spook, spirit, phantom, spectre, specter, poltergeist, sheet_ghost | a sheet ghost: round dome, flared skirt with a ragged swaying hem, stubby arms, dark eyes and mouth; clip float (hovers and wobbles) |
| goblin | imp, gremlin, hobgoblin | a small green goblin (0.95 m): big pointed ears, hooked nose, fangs, yellow eyes, belt and ragged skirt; clips idle and walk |
| jellyfish | jelly, medusa, man_o_war | a jellyfish: a soft see-through bell over eight trailing tentacles, pulsing as it swims (clip swim) |
