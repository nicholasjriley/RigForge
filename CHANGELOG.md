# Changelog

Rig Forge's releases. Each version is the `version` in package.json; the portable packages, the Claude Desktop
extension (`.mcpb`) and the Gemini / Antigravity zips carry the same number. Saved docs (`*.rig.json`) from any earlier
version replay unchanged: new behaviour only goes into new ops (core/defaults.js `newDefaults`).

## 0.14.0 (2027-01-01)

- `add_cloud {name, style}`: cloud, mist, smoke or steam that belongs to a model. A bank to lie on (`at`, `size`) or a trail that bends with its bones (`points`, `radius`,
  `bones`: a cloud mane, a comet's tail). `cumulus`, `storm`, `wisp` or `mist`. Soft puffs in any engine; `web/clouds.js` draws the same cloud as true volume in three.js,
  with bodies sinking into it, a storm level and lightning. `check` gains the hint `hand-cloud`.
- `add_insides {material, organs}`: skin one sees into. Bones, ribs, veins and organs are laid inside the finished body and painted into its skin, sharp near the surface and soft
  deeper down; an organ with `glow` shines through the flesh, and with `light` carries real lamps. `glow_clip` runs waves of light through the body in step with a clip
  (three.js: `web/glow.js`). `check` gains the hints `see-through-flesh` and `glow-clip`.
- `add_rope {name, from, to, length, look}`: ropes, chains, reins, leashes and cords held at both ends, or with a weight on a free one. In every clip they sag, drag on the floor, slide over
  the body and go tight, and the GLB plays it as plain bone turns. `remove_rope` takes one away. `check` gains `rope-short` and the hint `hand-rope`.
- `airborne_clip {clip, gravity, from, to, spin, pushes}`: jumps, falls, somersaults, thrown things and bodies in space. It keeps the poses of a clip and works out how the whole body
  turns and travels from its mass, so momentum is kept, a jump follows its arc and a tuck spins faster. Thruster pushes travel in the GLB. `check` gains the hint `hang-time`.
- `add_membrane {pleats}`: a wing, fan or sail gathers in folds as it closes instead of shrinking; `veins: 'foil'`: crumpled metal foil. `check` gains the hint `web-shrinks`.
- `render {dark: true}`: a black room, to judge anything that glows.
- `web/webs.js` adds to a material's own shader changes instead of replacing them, so it works together with `web/glow.js`.
- New examples: `lantern_fish`, `wrecking_crane`, `acrobat` and `cloud_whale`.
- Long curved lofts (`via`: a serpent's body, a neck, a tail) build faster; the result is the same to the bit.

## 0.13.0 (2026-12-31)

- `add_creature_head {style: 'real'}`: heads built like an animal's skull, with a brow and cheekbones, lips, gums, seated uneven teeth, a tongue
  on bones, thick lids and an iris with fibres. Thirteen kinds: short and deep (`dragon`, `brute`, `beaked`, `maned`, `armoured`, `finned`) or long
  (`wyvern`, `crocodile`, `lizard`, `trex`, `viper`, `celestial`, `abyss`), and `mix` makes one between any two. New with it: `horns` (ram, antlers, swept...), `hornSize`,
  `frills`, `beard`, `spikes`, `whiskers`. The cartoon heads are as they were.
- `face_clip {mood}`: snarl, fury, frown, glare, sneer, disgust, grin, smug, worried, sad, afraid, surprised, pain or sleepy on a `style: 'real'` head, as a clip or laid
  `into` one. The lips lift off the gums, the nose wrinkles, and brows, nostrils, lids, jaw, eyes and frill move together. `add_expressions` makes the ten
  muscles behind it as blend shapes (glTF morph targets), which play in any engine. `copy_body` takes them along. `check` gains the hint `face-still`.
- An eye painted with a real iris: `add_shape {mode: 'paint', kind: 'sphere', iris: {...}}`. Tubes take `colors` from root to tip and `stretchy`.
  `settings.groupTexels` gives a part a bigger share of the texture, `settings.groupBones` says which bones a flesh group may follow.

- `add_skin {name, kind, size, zones}`: skin that changes over a body. Bony plates on the back shrink into scales and pebbles, the belly has
  broad scutes, joints crease, a muzzle is bare, hair thins into scale, and a zone can be gilded (`metal`). Every scale is placed by itself, and painted markings follow the scales.
  Eight animals to start from. `check` gains `skin-unused`, `skin-unbaked`, `skin-fine` and `skin-zone`.
- `add_feathered_wing {name, style}`: a wing feather by feather, in one op: `eagle`, `falcon`, `swan`, `owl`, `angel` or `swift`. It makes the arm, about 250
  feathers in one mesh with one draw call, and a painted picture (vanes, barbs, shafts, splits; `bars`, `tips`, `edge`, peacock `eyes`, `wash`, `glow`,
  `iridescence`, `ragged`). The feathers fan open and shut by themselves as the three arm bones turn, in any clip, and that motion is in the GLB.
- `wing_clip {kind}`: `flap`, `glide`, `rest`, `fold`, `unfold` and `display` for those wings, as a clip or laid `into` one. `check` gains `wing-loose` (a shoulder
  outside the body) and the hints `hand-feathers` and `wing-still`.
- `add_membrane {name, rays}`: the skin of a bat or dragon wing, a fin, a frill, an insect wing or a webbed foot, stretched between
  bone chains, with a tapered rod down each. Skin and rods share their weights, so a fan folds without tearing. It paints itself:
  veins (`fin`, `bat`, `insect`) or leaded stained glass (`glass`, with `panes`), soft colours from root to edge, bands, spots, a rim, a frayed edge, tears, see-through, glow and
  an oil-film shimmer. `web/webs.js` lets light shine through it in three.js. `check` gains `web-stretch`: a clip that pulls it past 2.6x.
- `add_person {build}`: heroic, glamorous and imposing grown-ups, human or not. `hero`, `strongman`, `athlete`, `film_star`, `statuesque`
  and `elegant`, with `buildStrength` 0 to 1.5, go with any sex, skin, style and species. New with them: `face` (chiselled, soft, striking,
  rugged, noble, elfin, or a mix, each with its own brows and lids), `makeup`, `fit`, `stance`, the walks `bold`, `swagger`, `strut` and `poised`, the clothes `bodysuit`,
  `sheath`, `mermaid` and `heels`, and the hair `glamour` and `slick`. Everyone is dressed, and the builds refuse ages under 18.
- `add_person {species: 'starborn'}`: a graceful alien with a human face, jewel-coloured skin and a swept crest.
- Soft movement ("jiggle physics") for people, **off by default**: `soft: true`, a strength from 0 to 1, or by region
  (`soft: {hair: 0.7, belly: 0.4}`; hair, chest, belly, seat, limbs, clothes, parts). It is baked into the clips and plays in any engine.
  `live: true` leaves it to `web/soft.js` in three.js, with a strength that starts at 0. Leave `soft` out, or set it to false, to turn it off.
  The body regions refuse ages under 18; hair and clothes are for everyone.
- People made with the options of 0.12.0 come out byte for byte the same.

## 0.12.0 (2026-12-29)

- `add_lods` thins people. Levels of 0.5, 0.25 and 0.1 of a 16,000-triangle person now have about 8,000, 4,000 and 1,600 triangles;
  they had 14,900, 14,500 and 14,200, because skin and clothes are open surfaces that the simplifiers refuse. Each level is the same
  person built again with fewer triangles, so clothes stay in order, on the same bones, clips and blend shapes. The game levels
  `lite` and `far` do it too, within their error. The tools write `people: true` on new `add_lods` ops; a saved doc exports as it did,
  and `check` says `lod-person` (a warning, no score) with the op that changes it.
- Six new examples: a detective (`style: 'real'`), a skeleton butler, an orc, an alien ambassador, Cerberus (`add_creature_head` and
  `copy_body`) and a duck family. The top of the README and docs/SHOWCASE.md show them.

## 0.11.0 (2026-12-28)

- `add_person {style: 'real'}`: the most lifelike people yet. Natural proportions with 30,000 triangles, smooth hems and hairlines, a face
  that shows its age, and a three.js shader that ships with Rig Forge (`web/people.js` + `people.jpg`): pores, `freckles`, stubble, brows
  made of hairs, hair strands, knit, twill, denim and leather, stitched hems. The viewer and `render` show it, `export_glb` says where the
  two files are. `natural`, `stylised` and `lowpoly` people are unchanged, byte for byte. `single: true` and `rig: 'static'` keep the look,
  and so do the levels of `add_lods`.
- `add_clip {holdRest}`: a clip that only brings parts back to rest (a door shut, a lamp off) is now in the GLB, with the bones it keys
  held at rest. Such a clip has no movement, so it used to be left out. The tools write it on new clips whose keys are all at rest.
- `check` reports `clip-empty` (a warning, no score): a clip that the GLB will not carry, with what to do about it.
- `joint-limit` is a warning with a ready `set_joint` (no score) when much of a keyed move is lost: a fan keyed four turns on limits
  0 to 360 stood still after the first, and only an info line said so. Limits missed by a rounding error are no longer listed.
- `set_joint {kind: 'hinge'}` says that `hinge` is a `type`. It used to suggest an eyelid for `'slide'`.
- Fixed: contract `layering` counted every bone hidden at rest as animated in every clip, and missed the clips that show one. It now
  lists the same bones as the GLB's channels, so the `channels` in a contract's metadata can change for such a model.

## 0.10.0 (2026-12-27)

- `add_solid {kind: 'torus', facing}`: say which way a ring faces (`'x'` = a tyre, `'z'` = seen from the front, or `[x,y,z]`) in
  place of working out a rotation. `edit_solid` takes it too. Rings with a `rotation` build as before.
- `check` reports `ring-turned` (a warning, no score): a tyre lying flat round its spokes, a steering rim across its column, a
  wheel that wobbles on its hinge, and a ring whose y turn does nothing (`[90, 90, 0]` faces the front like `[90, 0, 0]`, so a
  chain written that way never crosses its links). Most come with the op that fixes them.
- `add_socket {scale}`: what hangs there is drawn at that size, so one hat or pack fits a whole cast. `include` uses it too.
- `add_creature_head {kind, parent}`: a finished head on any neck in one op: a mouth that opens, tongue, teeth, eyes that look,
  eyelids that shut, ears that turn, horns. Dragon, lizard, crocodile, trex, dog, cat, bear, frog, horse; `as: 'h2'` for a second.
- `copy_body {from, as, move, turn, scale, delay, recolor}`: a finished body again with its flesh, solids, joints, sockets and
  every clip: a herd, twins, a second head. Gears, interlocks, conditional limits and pistons work on the copy too.
- `set_joint {kind: 'mouth' | 'lid'}`: a jaw or an eyelid turns inside its head on purpose. `check` no longer reports that, still
  reports everything else the part goes through, and offers the kind when it sees one without it.
- `check` reports `clip-sinks` (no score): a clip that takes the body under the floor, how deep and when, with the op that
  lifts it by just that much (tried first). It used to need a contract.
- `export_glb {scale, textureFormat: 'jpeg'}` (`rig-forge build --scale 2.5 --textures-as jpeg`): the finished model at another
  size, and baked textures at a third to a fifth of the bytes. The reply gives each walk's speed in metres a second.
- 14 of the stock models no longer dip under the floor in a clip: the crocodile sweeps its tail from side to side, the witch and
  the wizard hold broom and staff higher, six animals and the mimic stay up, the bush sways less, and the pieces of the three
  robot units land on the ground when they fall apart. The rowboat's contract says that its oars dip on purpose.
- Fixed: `single: true` gave every see-through part the opacity of one of them. Each opacity now has its own primitive.
- The help for `groupTrisHard` says that it caps each group `groupTris` names, not the model (`contract {budget: {tris}}` does).

## 0.9.0 (2026-12-24)

- `add_solid {kind: 'tube'}` makes curved blades, straps, rims, crests and capes in one skin, where a hull or box per stretch
  left a notch at every bend. `profile`: `'blade'`, `'sword'`, `'strap'`, an outline of your own, or one outline per point.
  `edgeColor` paints the ground edge and `sideColors` any side; `closed: true` joins the ends; `front` can be one direction per
  point; radius 0 at both ends makes a crescent; a bone may come twice in `bones`. Plain round tubes are unchanged, byte for byte.
- `check` reports `segmented-curve` (info, no score): a horn, blade or hoop built of straight solids end to end, with the one
  tube that replaces it.
- Monsters: each skeleton rib, the minotaur's nose ring, each lock of the hag's hair, the wraith's robe and the banshee's gown
  are one skin. A saved doc with one of these gets the new shapes when it is built again.

## 0.8.0 (2026-12-24)

- `add_person {species}`: 8 alien guests and 31 fantasy monsters on the same body, clothes and skeleton, each with its own
  head, skin and extra parts. Formal wear and uniforms: tailcoat, tunic, waistcoat, gloves, tall hats and 15 trims.
- People walk better. New people get `motion: 2`: feet roll from heel to toe on the body's own legs, arms hang clear of the
  hips, and `way` sets the manner (12 of them, picked from age, build and species). Also `run`, `stroll` and `turn`, and each
  clip's ground speed. Tails, ears, trunks, wings, tentacles, snakes, hair and hems move. Saved docs keep their old clips.
- Hands hang half curled instead of flat, in every clip. Gestures on a person start from standing at ease, and the raised
  hand takes the right shape: `point` points, `fist_shake` makes a fist.
- `hand_clip {pose: 'grip', radius}` closes a hand round a handle of that thickness and puts the `grip` socket there.
- Fixed: `hand_clip {into}` on a procedural clip did nothing and said nothing. On a person it now plays; elsewhere it warns.
- `add_solid {kind: 'tube'}`: one smooth skin along a curve, for tails, horns and hoses.

## 0.7.1 (2026-12-23)

- Exports with baked textures (`textures: 'bake'`) are faster: the bakes run on up to 4 helper threads. The GLBs are the same,
  byte for byte. It costs more CPU time in total; `RF_THREADS=2` uses fewer threads, `RF_THREADS=0` turns them off.
- `add_person`: the sweater no longer comes through the coat where a shoulder lifts or an arm comes down, which showed most at
  few triangles. Cloth well inside a coat is left out before the cloth is simplified, the strip that stays lies deeper, and a
  lapel is a layer of its own. Saved docs with an outer garment get a slightly different mesh from this fix.
- The eagle's legs trail under its tail in `soar` and `flap` and swing forward from there in `stoop`; they were folded into its
  belly. The hummingbird's feet lie along its belly; they ran up inside its chest.

## 0.7.0 (2026-12-22)

- `add_person`: believable people in one op (body, face, hands, hair, clothes, skeleton, clips, blend shapes), in natural,
  stylised and lowpoly styles. `new_model {type: 'person'}` now starts from it (also human, man, woman, boy, girl, child);
  `humanoid` is still the plain starter body for goblins, robots and toys. Saved docs are unchanged. Guide: docs/PEOPLE.md.
- 13 new bases from finished models: T. rex, triceratops, velociraptor, stegosaurus, brachiosaurus, pteranodon, eagle,
  songbird, hummingbird, kitten, corn snake, battle tank and army truck. That makes 129. Asking for a cat, snake, tank or
  truck still gives the plain starter, and now also names the finished one.
- New examples: a fisherman made by one `add_person` op, a T. rex, an eagle, a battle tank, three more tanks (today, 2076,
  2126), five RTS pieces (worker, gunner, steamroller, gun tower, ore field) and four from a capsule hotel (capsule, bunks,
  claw machine, lucky cat). `tools/showcase/packed.mjs` makes those twelve. The README shows twelve models moving; `tools/showcase/gif.mjs` records them.
- A light viewer in one HTML file, `rig-forge-viewer.html`, attached to each release: thirteen models, their LOD levels (side
  by side, or by distance), ready-made animation blends, GLB download, and your own GLBs by drag and drop. It opens with a
  double-click and needs no server or network. `npm run viewer:light` builds it (`tools/viewer/`), `npm run test:viewer`
  tests it.
- `single: true` keeps the textures of a baked model (`textures: 'bake'`). They were dropped, so the GLB came out white.
- Rotation keys typed with a few decimals (not quite unit length) play the same in Rig Forge and in the GLB.
- The first picture of a model that takes more than about 5 s to build no longer waits out a 60 s timeout.
- Renders work on Windows machines without a GPU (servers, virtual machines): when the GPU path draws nothing, the picture
  is taken in software instead of being refused as blank.
- A render whose GPU context is lost halfway (a busy machine) is taken again, instead of returning an empty page with a white
  box on it.
- Layered clothes stay in order: a jacket, coat or vest is moved clear of what is under it, and a hood lies over the jacket.
- The package grows by about 1.9 MB (the body data, `core/people/human.bin`, and the guide's picture), so the size limit in
  `npm run test:pack` is now 10 MB.

## 0.6.1 (2026-12-20)

From the Estuary 2126 feedback (an outside AI's 300-model city pack):
- New checks:
  - `z-fight-faces` finds flush, same-facing faces across every rigid solid, including solids merged into one bone.
    `settings.zfightFix: 'recess'` fixes them, and new building, prop, vehicle and rubble ops get it.
  - `hidden-mover` flags a moving part buried in still geometry (`settings.internalParts` exempts parts meant to be
    inside).
  - `check {lodClash: true}` finds clashes that only a lower LOD level adds.
  - `zero-scale` notes hiding by scale 0 (`settings.hideScale` bakes a tiny scale instead).
- New clip features:
  - `add_clip visible` shows and hides parts, with an optional `KHR_node_visibility`.
  - `add_clip materials` animates glow and opacity through `KHR_animation_pointer` (the viewer plays them;
    `materialSwap` is a fallback for engines that skip pointer tracks).
  - `add_clip layer` tags animation layers, with a `layer-clash` check.
- New settings ops get `glowStrength: true`.
- Scores can drop a few points where real flush faces are found (rover 94, corner_shop and strider 96).

## 0.6.0 (2026-12-19)

**Install**
- A git clone is the main install route: `git clone`, `npm ci`, `node cli.js setup` (see [INSTALL.md](INSTALL.md)).
- Rig Forge is not on npm yet, so the docs mark every `npx -y rig-forge` line as "not published yet".
- The portable packages and the Claude Desktop extension remain the routes that need no Node.js.
- A fresh clone works without a `models/` folder: the first save creates it and copies in the examples.
- The repo ships the tool, `examples/` and `bases/` only; work folders and game content are no longer tracked.

**New in the tool**
- A build is drawn in the viewer as it runs.
- `deconstruct` turns a finished mesh file into Rig Forge ops.
- Paint templates and paint import:
  - paint from a scan or photo of a printed page;
  - a coloring-book print page.
- Baked surface looks.
- Ultra-low-poly flesh and ring hulls, and crowd export.
- Richer starter bodies, smooth necks and planted walks, and 16 low-poly bases.
- Export is shaped for game engines.
- The lite profile, for small local models, is driven by contracts.
- From the 2026-12-19 feature batch:
  - flame direction;
  - helix solids;
  - `edit_mark`;
  - glob removal;
  - bone patterns;
  - wheel rims in contracts;
  - `weight_edit` box and hard falloff;
  - brief replies, with `verbose: true` for the full listing;
  - and more.

**Fixes**
- About 170 issues from the pre-release triage are fixed or partly fixed, including
  every silent wrong result found:
  - wheels that read 0 turns;
  - tri reservations that shipped short;
  - Euler keys that crossed ±180;
  - focus boxes;
  - `set_ops` replacing ops without saying so;
  - morphs lost to simplify.
- New check lines (all cost 0 points): `glow-washed`, `tri-short`, `skin-fold`, `morph-weak`, `settle-drift`,
  `blend-melts`, `tri-total`.
- `skin-not-own-bone` is a warning.
- `get_doc {what: 'ops'}` (full profile) returns pages of 40 ops.
- A few scores can change on re-check:
  - follower joints are no longer flexed on their own;
  - a chain that wraps whole periods is no longer flagged;
  - names like `wheel_R.L` no longer get a false symmetry warning.

## 0.5.0 (2026-11-30)
Mac portable packages and the Claude Desktop extension, rebuilt for testers.

## 0.4.0 (2026-11-28)
Packaging fixes: the bases ship, agent files go to the work folder, and every portable package has a Viewer launcher.

## 0.3.0 (2026-11-19; portable packages 11-21)
Mechanical rigs at scale, the parts kit, the lite profile for local models, portable per-OS packages and the feedback
command.

## 0.2 and 0.1 (2026-11-16 to 11-17)
The first versions: op log, SDF flesh, heat weights, checks, GLB export, the viewer and the MCP server; then skinning
through tailored garments.
