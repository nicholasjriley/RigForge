# People: `add_person`

One op makes a whole human: body, face, hands, hair, clothes, shoes, skeleton, skin weights, an idle and a walk, and
face blend shapes. Use it for any person, and for the classic fantasy monsters ([below](#monsters)). Robots, toys and other
things on two legs still start from
`new_skeleton {template: 'humanoid'}` or a [base](BASES.md).

![Fourteen people, one op each](people.png)

## Start

Ask your AI for the person you want ("a 60-year-old fisherman in a yellow coat, stylised"), or write the op:

```js
new_model { doc: 'ann', type: 'person' }     // also human, man, woman, boy, girl, child, teenager, old_man, old_woman

{ op: 'add_person', style: 'stylised', age: 60, sex: 'male', weight: 0.3, beard: 'beard', beardColor: 'grey',
  top: 'sweater', over: 'coat', overColor: '#e8b923', bottom: 'trousers', shoes: 'boots', hat: 'beanie', seed: 12 }
```

- It replaces the skeleton, so it goes **first** in a doc.
- To change the person, run it **again** with other params. `edit_shape` does not reach a person.
- What you leave out is picked by `seed` (a number or a word). The same seed is always the same person, so a crowd is one
  doc per seed.

## Styles

| style | triangles | look |
|---|---|---|
| `natural` | 16,000 | real proportions |
| `real` | 30,000 | natural, groomed for close-ups, with skin, hair and cloth drawn by a shader ([below](#real-people)) |
| `stylised` (default) | 13,000 | bigger head, eyes and hands, simpler forms, like an animated film |
| `lowpoly` | 1,800 | a crowd figure that still reads as a person |

`tris` sets another budget (500 or more). `shape {head, eyes, hands, feet, legs, relax}` changes the proportions of a style.

### Real people

![Six real people](people_real.jpg)

`style: 'real'` is for people who should look like people: close-ups, drama, a game that keeps a straight face.

```js
{ op: 'add_person', style: 'real', age: 46, sex: 'male', ancestry: 'european', hair: 'side_part', beard: 'stubble',
  freckles: 0.2, top: 'shirt', over: 'jacket', bottom: 'jeans', shoes: 'boots', seed: 23 }
```

- **The model:** natural proportions with more triangles. Hems, cuffs and hairlines are smoothed into clean curves. The face shows
  its age. The GLB also carries where this face has its eyes, nose, lips and brows, and how far each point is from a seam or from
  the hairline.
- **The look:** `web/people.js` reads that and draws pores, blotches, `freckles` (0 to 1), stubble (`beard: 'stubble'`), brows made
  of hairs, hair in strands with a short fuzz, knit, twill, denim and leather, and a row of stitches along every hem. It needs no UVs.
  The viewer and `render` show it.
- **In a three.js game** (WebGL2): copy `web/people.js` and `web/people.jpg` next to each other, then

```js
import { peopleLook, cloneMaterial } from './people.js';
const gltf = await new GLTFLoader().loadAsync('ray.glb');
const look = await peopleLook(gltf);      // once per GLB; other models are left alone
scene.add(gltf.scene);                    // SkeletonUtils.clone(gltf.scene) keeps the look
look.setHair(0);                          // layers of short hair (12): 0 for someone far away, or on a phone
```

  Options: `peopleLook(gltf, {hair, age, freckles, stubble, texture})`. `cloneMaterial(m)` copies a material with its shader, for a
  game that fades or tints one person.
- **In other engines** (Blender, Godot, Unity): the same person in plain vertex colours, with ordinary mesh eyebrows and no stubble.
- Keep `settings.textures` at `vertex`: a baked model is one material, and the shader needs to know skin from cloth.
- `settings {single: true}` and `rig: 'static'` keep the look: garments, hair and eyes stay separate primitives with their names, so
  such a file has about as many draw calls as the ordinary one. For a crowd in one or two draw calls use `style: 'natural'`.
- It works on [species](#species) with human skin too: a `real` orc or hag has pores.

## Body and face

| param | values |
|---|---|
| `age` | 1 to 95 years; children get a child's body |
| `sex` | female, male |
| `height` | 0.6 to 2.3 m; left out: natural for the age and body |
| `weight`, `muscle` | -1 to 1 |
| `proportions` | -1 to 1, ordinary to idealised |
| `bust` | -1 to 1, adult female bodies only |
| `ancestry` | european, african, asian, mixed (default), or a mix such as `{african: 0.6, european: 0.4}` |
| `variety` | 0 to 2, how far the seed varies the face |
| `skin` | #rrggbb, or 0 (palest) to 1 (darkest) |
| `eyes`, `lips`, `brows` | #rrggbb; `browWeight` 0.3 to 2.5; `freckles` 0 to 1 (style `real`) |
| `features` | the 153 fine sliders [below](#fine-sliders) |

## Hair and wardrobe

| param | choices | goes with |
|---|---|---|
| `hair` | bald, buzz, short, crop, side_part, quiff, balding, curly, afro, pixie, bob, bangs, long, wavy, ponytail, pigtails, bun, mohawk | `hairColor`, `hairLength`, `hairVolume` |
| `beard` | none, stubble, moustache, goatee, beard, long (age 16 and up) | `beardColor` |
| `top` | none, tee, longsleeve, tank, shirt, polo, sweater, turtleneck, hoodie, blouse | `topColor`, `topTrim`, `sleeve`, `tucked` |
| `bottom` | none, jeans, trousers, wide, leggings, shorts, skirt, long_skirt | `bottomColor`, `legLength`, `belt` |
| `dress` | dress, gown, sundress, evening, maid (in place of top and bottom) | `dressColor`, `legLength` |
| `over` | none, jacket, blazer, vest, coat (worn open), dinner_jacket, tailcoat, frock_coat, tunic | `overColor`, `overTrim` |
| `waistcoat` | #rrggbb: a waistcoat of that colour, under the jacket | |
| `shoes` | sneakers, shoes, boots, flats, barefoot | `shoeColor`, `soleColor` |
| `hat` | none, cap, beanie, hard_hat, wide_brim, bucket, top_hat, bowler, peaked_cap, toque, pillbox | `hatColor`, `hatTrim` (band) |
| `gloves` | #rrggbb | `longGloves` (above the elbow) |
| `trims` | the [formal details](#formal-wear-and-uniforms) below | |
| `glasses` | none, round, square, thin, shades | `glassesColor` |

`hairColor` is #rrggbb or black, dark, brown, chestnut, auburn, ginger, blond, platinum, grey, white. Clothes are cut from the
body's own surface, so they fit every body and bend with it.

## Formal wear and uniforms

`trims` lays small details on the finished clothes, so they sit right on every body. Give a list, or `{name: '#colour'}`:
bow_tie, tie, cravat, buttons, double_buttons, epaulettes, aiguillette, medals, pocket_square, sash, pearls, brooch,
name_badge, cuff_rings, apron.

```js
// white tie
{ op: 'add_person', sex: 'male', age: 58, top: 'shirt', topColor: '#f7f5ee', over: 'tailcoat', overColor: '#15161c',
  waistcoat: '#f4f2ea', bottom: 'trousers', bottomColor: '#15161c', shoes: 'shoes', hat: 'top_hat', trims: ['bow_tie', 'buttons', 'pocket_square'], seed: 3 }
// a ship's officer
{ op: 'add_person', over: 'tunic', overColor: '#f2f0ea', hat: 'peaked_cap', trims: { buttons: '#d8b36c', epaulettes: '#1c2440', medals: true }, seed: 9 }
// evening dress
{ op: 'add_person', sex: 'female', dress: 'evening', dressColor: '#0f6b66', gloves: '#f4f2ea', longGloves: true, trims: ['pearls'], seed: 5 }
```

## Species

`species` keeps the body, hands, clothes, skeleton and clips of a person and changes the rest. Leave it out for a human.

| species | what it is |
|---|---|
| `elephantine` | 2.5 m and massive: fan ears, a trunk, capped tusks |
| `cephalopod` | an octopus head: a swept-back mantle, golden eyes, a beard of tentacles, a water collar |
| `avian` | a crested bird: hooked beak, feathered neck and hands, taloned feet, tail feathers |
| `stone` | slabs of basalt over a molten core that glows through the seams |
| `moth` | dark eyes, feathered antennae, a fur ruff, patterned wings folded like a cloak |
| `four_armed` | tall, four arms, a long neck, two horns; a human face with all its expressions |
| `scaled` | a small pangolin: long snout, overlapping scales down to the tail tip |
| `fungal` | a pale stalk with a mild face under a broad spotted cap, and a frilled collar |

- `skin` is the main colour and `accent` the second one (crest, wings, cap). Every clothing option and trim works.
- Hair, beard, hats and glasses are for human heads (`four_armed` can wear hair and glasses).
- Expressions and mouth blend shapes work on human faces and on `four_armed`.
- The parts it adds are named `sp_...`; running `add_person` again replaces them. Species are adults.
- `four_armed` has `upperArmB`, `lowerArmB` and `handB` (`.L`, `.R`) for the lower pair: animate them with `add_clip`.

### Monsters

The same option makes 31 humanoid fantasy monsters. They were drawn for `style: 'lowpoly'`, and that is where they look best:

```json
{ "op": "add_person", "species": "ogre", "style": "lowpoly", "seed": 4 }
```

| kind | species |
|---|---|
| goblins | `goblin`, `hobgoblin`, `bugbear` |
| orcs and giants | `orc`, `ogre`, `troll`, `cyclops` |
| beast folk | `kobold`, `lizardfolk`, `gnoll`, `minotaur`, `werewolf`, `ratfolk`, `deep_one`, `satyr` |
| nearly human | `dark_elf`, `vampire`, `hag`, `gorgon` |
| undead | `zombie`, `ghoul`, `mummy`, `skeleton`, `lich`, `wraith`, `banshee` |
| fiends and constructs | `demon`, `imp`, `gargoyle`, `stone_golem`, `flesh_golem` |

- Each one sets its own build, height, clothes and colours. Anything you give (`height`, `weight`, `muscle`, `skin`, `top`,
  `bottom`, `dress`) wins, so three orcs are three seeds and three outfits.
- `skin` recolours the creature and `accent` its second colour (mane, moss, horns, wings).
- Horns, tails, ribs, hair strands and gowns are one closed skin each (`add_solid` kind `tube`), so they bend as curves.
  Make their gear the same way: `profile: 'blade' | 'sword' | 'strap'`, or an outline of your own, on one path.
- Hands have four separate fingers and a thumb on the usual finger bones, so they can close round a handle. Only `stone_golem`
  has fists, and `skeleton`, `lich` and the other bony ones have finger bones instead of flesh.
- Some add bones to animate: tails (`sp_tail1` and on), wings, snakes, a wraith's hem, a banshee's hair. `info` lists them.
- Weapons and armour go on as solids on the hand, chest and head bones.

## Expressions, clips and gestures

- **At rest:** `expression: 'smile'`, or a mix such as `{smile: 0.5, browsUp: 0.3}`.
- **Animated:** the same names are blend shapes for `add_clip {morphs}` and `render {morphs}`, and they are in the GLB:
  blink.L, blink.R, jawOpen, smile, frown, browsUp, browsDown, squint, surprised, mouthO, mouthE.
- **Clips:** `idle` and `walk` come with the person and both blink (`clips: false` leaves them out). A list picks them:
  `clips: ['idle', 'walk', 'run', 'stroll', 'turn']`; `procedural_clip` adds one later (`speed`, `amount`, `way`).
- **Way of walking:** `way` is `easy`, `child`, `brisk`, `spring`, `narrow`, `gentle`, `stout`, `smooth`, `heavy`, `prowl`, `stiff`
  or `waddle`. Left out, it follows the age, the build and the species: an ogre is heavy, a golem stiff, a goblin springs.
  The feet roll from heel to toe on this body's own leg length, and the arms hang clear of its own hips and belly.
- **Ground speed:** `info` gives each walk's speed in metres per second. Move the model that fast and no foot slides.
- **Moving parts:** tails, ears, trunks, wings, tentacles, snakes, long hair and hems move in all of these clips.
- **Hands:** fingers hang half curled under every clip that leaves them alone, and a gesture shapes the hand it raises.
- **Holding things:** `hand_clip {into: 'walk', pose: 'grip', radius: 0.015, hands: ['hand.R']}` closes the fingers until they
  touch a handle of that radius and moves the `grip.R` socket to it. Do it for each clip that carries the thing.
- **Saved models** keep their old clips. `motion: 2` on the `add_person` op gives them these; new people get it by themselves.
- **Gestures** find everything they need: `{op: 'gesture', kind: 'wave'}`, talk, nod, facepalm... ([GESTURES.md](GESTURES.md)).
  `hand_clip`, `template_sockets`, `add_ik` and `add_colliders` work as on any humanoid.
- **Levels of detail:** `add_lods {levels: [0.5, 0.25, 0.1]}`. Each level is the same person built again with that share of
  the triangles (16,000: 8,000 / 4,000 / 1,600), on the same bones, clips and blend shapes, so clothes stay in the right order.
  - Eyes, teeth and glasses get plainer at a quarter. At a tenth, lashes, teeth, hems, cuffs and lapels are left out.
  - The game levels `'lite'` and `'far'` use the fewest triangles that stay within their error (`'far'` stops at a quarter).
  - `people: true` on the op does this. The tools write it on new ones; without it (docs from before 0.12) a person stays at
    almost full detail, and `check` says `lod-person` with the op that changes it.
- A small `tris` on `add_person` itself is for a person who is never seen close up. A long coat starts to tear below about
  6,000 there; the `lowpoly` style is made for less.
- **Bones:** the humanoid names, plus three per finger (`index1.L`...), `eye.L`, `eye.R` and `jaw`.

## Gear

Add solids on the bones, or bring a prop from its own doc into a hand:

```js
{ op: 'add_solid', name: 'badge', kind: 'box', center: [0.08, 1.2, 0.2], size: [0.05, 0.05, 0.02], bone: 'chest', color: '#ffcc33' }
{ op: 'template_sockets' }
{ op: 'include', doc: 'sword', socket: 'grip.R' }
```

## Limits

- One person per model, and a person cannot be `include`d into another model. Export each and place them side by side.
- Clothes bend with the body but do not simulate. Jackets and coats are always worn open.
- Up close, some hairlines and hems are slightly jagged, coats can show a faint seam at the waist, and a collar can
  graze the one it stands in.
- Shape settings (`voxel`, `detail`, faceted style, paint shapes) only affect flesh you add, not the person.
- Under-18s are always clothed, and `bust`, `buttocks-volume` and `stomach-pregnant` are refused for them.

## Fine sliders

`features: {'nose-scale-vert': 0.5, 'chin-width': -0.4}`, each -1 to 1, where 0 leaves the body as it is. A wrong name lists
the close ones. Put the group in front of the name: `nose-` + `hump` = `nose-hump`.

| group | sliders |
|---|---|
| `cheek-` | bones, inner, trans, volume |
| `chin-` | bones, cleft, height, jaw-drop, prognathism, prominent, triangle, width |
| `ear-` | flap, lobe, rot, scale, scale-depth, scale-vert, shape-pointed, shape-round, shape-square, shape-triangle, trans, wing |
| `eyebrows-` | angle, trans |
| `eye-` | bag, bag-height, corner1, corner2, epicanthus, eyefold-angle, eyefold, height1, height2, height3, push1, push2, scale, trans |
| `forehead-` | nubian, scale-vert, temple, trans |
| `head-` | age, angle, back-scale-depth, diamond, fat, invertedtriangular, oval, rectangular, round, scale-depth, scale-horiz, scale-vert, square, trans, triangular |
| `mouth-` | angles, cupidsbow, cupidsbow-width, dimples, laugh-lines, lowerlip-ext, lowerlip-height, lowerlip-middle, lowerlip-volume, lowerlip-width, philtrum-volume, scale-depth, scale-horiz, scale-vert, trans, upperlip-ext, upperlip-height, upperlip-middle, upperlip-volume, upperlip-width |
| `neck-` | back-scale-depth, double, scale-depth, scale-horiz, scale-vert, trans |
| `nose-` | base, compression, curve, flaring, greek, hump, nostrils-angle, nostrils-width, point, point-width, scale-depth, scale-horiz, scale-vert, septumangle, trans, volume, width1, width2, width3 |
| `hip-` | scale-depth, scale-horiz, scale-vert, trans, waist |
| `torso-` | muscle-dorsi, muscle-pectoral, scale-depth, scale-horiz, scale-vert, trans, vshape |
| `foot-` | scale, scale-depth, scale-horiz, scale-vert, trans |
| `hand-` | fingers-diameter, fingers-distance, fingers-length, scale, trans |
| `leg-` | valgus |
| `lowerarm-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `lowerleg-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `upperarm-` | fat, muscle, scale-depth, scale-horiz, scale-vert, shoulder-muscle |
| `upperleg-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `lowerlegs-` | height |
| `upperlegs-` | height |
| `buttocks-` | volume |
| `stomach-` | pregnant, tone |

## Where it comes from

The body, its sliders and its skin weights are data from [MakeHuman](http://www.makehumancommunity.org), released by its makers
as CC0 (public domain). None of MakeHuman's program code is used. `tools/bake-human.mjs` packs that data into
`core/people/human.bin`. The code is in `core/people/` (file by file in the [README](../README.md#files)). Tests:
`npm test -- --only=people`, or `node tools/people.test.mjs core`, `hair` and `wardrobe` side by side.
