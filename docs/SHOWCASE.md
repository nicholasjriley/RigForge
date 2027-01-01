# Showcase: what Rig Forge can make

Every model here is an op list in `examples/`. A fresh install copies them into `~/RigForge/models` on first run, so
they open in the viewer and the MCP tools straight away. In a checkout, `node cli.js import examples/<name>.rig.json`
copies one into `models/`, and `node cli.js build examples/<name>.rig.json` builds it, checks it and writes
`out/<name>.glb`. `npm test` builds every example from its ops. Each must score 85 or more with the flex test on, carry
one skin, and play back in three.js exactly as Rig Forge solved it.

![Showcase gallery](showcase/gallery.jpg)

Thirteen models to turn, animate and save, in one file with nothing to install: [download the viewer](https://github.com/nicholasjriley/RigForge/releases/latest/download/rig-forge-viewer.html).

Eighteen of them moving: the top of the [README on GitHub](https://github.com/nicholasjriley/RigForge#readme).

The numbers come from one fresh Node process per model on the development laptop, run through `tools/lock-run.mjs`
(`check {flex:true}`, build, GLB, then the three.js playback compare). Nothing was cached. Times are seconds for all of it.

| example | shows | score | tris | bones | clips | time (s) | GLB |
|---|---|---|---|---|---|---|---|
| [fisherman](#fisherman-a-person-in-one-op) | person: one `add_person` op, a wave laid into the idle, a talk clip | 94 | 12,480 | 54 | 3 | 2 | 1.2 MB |
| [detective](#detective-a-lifelike-person) | person: `style: 'real'` with pores, stubble and woven cloth, two gestures | 88 | 30,083 | 54 | 4 | 6 | 3.6 MB |
| [skeleton_butler](#monsters-and-aliens) | monster: a skeleton in a tailcoat, a hat made of three solids | 94 | 15,736 | 54 | 4 | 5 | 1.7 MB |
| [orc](#monsters-and-aliens) | monster: tusks, a topknot, rough clothes, a laugh | 94 | 13,933 | 57 | 4 | 4 | 1.9 MB |
| [ambassador](#monsters-and-aliens) | alien: a cephalopod in dress uniform, tentacles that move | 88 | 23,479 | 70 | 4 | 9 | 1.5 MB |
| [dragon_moods](#dragon-moods-a-realistic-head) | creature: a realistic dragon head, ten clips of moods | 100 | 36,040 | 14 | 10 | 38 | 12.0 MB |
| [lantern_fish](#lantern-fish-skin-one-sees-into) | creature: see-through skin with bones, veins and lit organs, glowing fins, waves of light | 100 | 24,882 | 13 | 1 | 11 | 5.6 MB |
| [wrecking_crane](#wrecking-crane-ropes-and-chains) | machine: a ball on a chain and a slack hose, both worked out from one turning joint | 100 | 5,936 | 30 | 1 | 1 | 0.8 MB |
| [acrobat](#acrobat-a-body-in-the-air) | person: a somersault whose arc and spin come from her weight | 100 | 12,998 | 54 | 3 | 3 | 1.5 MB |
| [cloud_whale](#cloud-whale-clouds) | creature: the whale base in a bank of cloud, with cloud for breath | 94 | 20,326 | 12 | 1 | 7 | 1.7 MB |
| [cerberus](#cerberus-and-the-duck-family-heads-and-copies) | creature: a ready-made dog head on the starter body, neck and head copied twice | 100 | 30,316 | 54 | 3 | 10 | 1.8 MB |
| [duck_family](#cerberus-and-the-duck-family-heads-and-copies) | group: one duck base copied, scaled, recolored and out of step | 94 | 47,792 | 88 | 3 | 16 | 1.9 MB |
| [trex](#t-rex-eagle-and-battle-tank-finished-bases) | dinosaur: scaled hide, teeth, planted walk and run, attack, roar | 100 | 8,422 | 32 | 5 | 9 | 2.9 MB |
| [eagle](#t-rex-eagle-and-battle-tank-finished-bases) | bird: feathered wings that fold and beat, soar, flap, stoop | 100 | 7,290 | 23 | 3 | 12 | 2.7 MB |
| [battle_tank](#t-rex-eagle-and-battle-tank-finished-bases) | vehicle: running tracks, turret and gun, recoil, a hatch that opens | 100 | 22,336 | 33 | 7 | 4 | 1.3 MB |
| [light_tank](#tanks-of-three-eras-motor-pool) | vehicle: running tracks, aim, recoil, a cab that opens | 100 | 20,134 | 32 | 7 | 8 | 1.2 MB |
| [tank_2076](#tanks-of-three-eras-motor-pool) | vehicle: uncrewed turret, sensors and a drone bay that deploys | 100 | 25,656 | 43 | 10 | 13 | 1.7 MB |
| [tank_2126](#tanks-of-three-eras-motor-pool) | vehicle: track units on legs, planted walk, rail gun, drones that launch | 100 | 12,710 | 28 | 10 | 7 | 0.8 MB |
| [rts_worker](#rts-robots-a-small-army) | game unit: idle, move, attack, gather, build, spawn, hit, death, explode | 100 | 5,160 | 34 | 9 | 2 | 0.4 MB |
| [rts_gunner](#rts-robots-a-small-army) | game unit: two-legged infantry with a tube gun | 100 | 5,584 | 44 | 7 | 3 | 0.4 MB |
| [rts_steamroller](#rts-robots-a-small-army) | game unit: a heavy that rams, with smoke rings | 100 | 10,674 | 33 | 7 | 5 | 0.6 MB |
| [rts_tower](#rts-robots-a-small-army) | game building: constructs itself, tracks, fires, smokes when damaged | 100 | 10,978 | 45 | 7 | 6 | 0.7 MB |
| [rts_ore_field](#rts-robots-a-small-army) | game resource: chips fly as it is mined, and the crystals run out | 100 | 696 | 24 | 4 | 2 | 0.3 MB |
| [capsule_pod](#capsule-hotel-pieces) | furniture: a sleeping capsule, slatted blind, bed drawer | 100 | 1,174 | 8 | 4 | 1 | 0.1 MB |
| [capsule_bunks](#capsule-hotel-pieces) | furniture: two side-entry bunks, curtains, ladder | 100 | 1,792 | 9 | 2 | 3 | 0.2 MB |
| [claw_machine](#capsule-hotel-pieces) | arcade machine: gantry, cable and three claws, a prize door | 100 | 3,232 | 8 | 3 | 1 | 0.4 MB |
| [lucky_cat](#capsule-hotel-pieces) | prop: a beckoning cat, low poly, one waving paw | 100 | 1,466 | 2 | 1 | 1 | 0.2 MB |
| [understudy](#the-understudy-character) | character: anatomical face, jointed hands, waistcoat garment, spring scarf, blink morph | 100 | 57,506 | 59 | 10 | 34 | 4.5 MB |
| [kitten](#kitten-creature) | creature: stylised kitten, planted IK walk, one mesh per bone | 100 | 7,108 | 29 | 2 | 2 | 0.6 MB |
| [penny_farthing](#penny-farthing-mechanism-and-rider) | mechanism: geared pedals, foot IK on the cranks, a robot rider | 100 | 12,008 | 24 | 3 | 4 | 2.4 MB |
| [pogo_drone](#pogo-drone-springs-and-stunts) | springs (secondary motion), compressing coil, nine stunt clips at 60 fps | 100 | 7,444 | 12 | 9 | 4 | 1.6 MB |
| [strider](#strider-ik-walker) | legged machine: IK legs, gait clips, mechanical audit, parts kit | 100 | 11,568 | 29 | 5 | 4 | 2.5 MB |
| [rover](#rover-vehicle) | vehicle: six wheels on joints, planted wheel contacts, ramp and mast, parts kit | 100 | 12,204 | 21 | 5 | 1 | 2.5 MB |
| [telescope](#telescope-hard-surface-and-bake) | hard surface: revolve, extrude, patterns; pan/tilt hinges, geared slides; baked wood grain and worn brass | 100 | 4,226 | 5 | 3 | 4 | 1.9 MB |
| [corner_shop](#corner-shop-building-and-destruction) | parametric building cut into chunks, three destruction clips, baked proxy LOD | 100 | 3,666 | 21 | 3 | 1 | 0.9 MB |
| [teddy](#teddy-deconstructed-from-a-mesh) | deconstruct: an STL from OpenSCAD taken apart into editable ops and a skeleton, then painted and animated | 100 | 15,892 | 8 | 2 | 3 | 0.6 MB |
| [robot_arm](#robot-arm-6-axis-ik) | 6-axis IK arm, hydraulic balancers, pick-and-place | 94 | 16,748 | 13 | 2 | 17 | 0.8 MB |
| [lowpoly_person](#low-poly-crowd-agents) | ultra low poly crowd agent: exact triangle count, walk/run/lean | 100 | 532 | 21 | 5 | 0.2 | 0.2 MB |
| [lowpoly_dog](#low-poly-crowd-agents) | the same for a quadruped | 100 | 598 | 26 | 5 | 0.2 | 0.06 MB |

More people from `add_person`, with every option: [PEOPLE.md](PEOPLE.md).

The older examples (`goblin`, `dwarf`, `wolf`, `cyber_dog`, `turret`) are still shipped. The test suite reads several
of them by name. `wolf` got a planted trot in this pass: its feet used to skate 33 cm backwards per step.

## Fisherman (a person in one op)
![](showcase/fisherman.png)

One `add_person` op: 62 years old, grey beard, sweater, open yellow coat, boots and a beanie. A second op lays a wave into his
idle clip, and a third adds a talk clip. Those three ops are the whole file.
Why it is in: it is the shortest way from a sentence to an animated character.

## Detective (a lifelike person)
![](showcase/detective.png)

One `add_person` op with `style: 'real'`, then two gestures. Pores, stubble, strands of hair and the weave of the coat are drawn
by a small three.js shader that ships with Rig Forge (`web/people.js`); other engines show him in plain colors.
`add_lods` turns him into 15,000, 7,600 and 3,200 triangles.

## Monsters and aliens
![](showcase/skeleton_butler.png) ![](showcase/orc.png) ![](showcase/ambassador.png)

`add_person` with a `species`: 31 fantasy monsters and 8 kinds of alien. They have the skeleton, clothes and clips of any other
person, so one wardrobe and one set of gestures fits them all. The butler's hat is three solids on his head bone.

## Dragon moods (a realistic head)
![](anim/dragon_moods.gif)

One `add_creature_head` op with `style: 'real'` makes the skull, lips, gums, teeth, lids and horns. Each mood is one `face_clip` op: a snarl, a
frown, a sneer, a grin, worry, sorrow, surprise, sleep, and a fury laid into the roar.

## Lantern fish (skin one sees into)
![](anim/lantern_fish.gif)

One `add_insides` op lays a skeleton with ribs, branching veins, a heart and a gut inside the finished body, and paints them into
the skin as they show through it. The heart and gut glow and carry real lamps. `glow_clip` runs a wave of light from head to tail
in step with the swimming. The wave plays in three.js; other engines show the glow steady. The fins are `add_membrane`.

## Wrecking crane (ropes and chains)
![](anim/wrecking_crane.gif)

The clip keys one thing: the turret turns, stops, and turns back. Two `add_rope` ops do the rest. The chain carries a heavy ball on its
free end, which swings out and lags behind; the hose is tied at both ends and hangs slack between them. In the GLB it is all plain
bone rotation.

## Acrobat (a body in the air)
![](anim/acrobat.gif)

The somersault clip keys poses only: crouch, stretch, tuck, open. `airborne_clip` weighs her and works out how the whole body travels and
turns from the moment her toes leave the floor until her feet land. The time in the air sets the height, and the tuck spins faster.

## Cloud whale (clouds)
![](anim/cloud_whale.gif)

The ready-made whale and two `add_cloud` ops: a heap of cumulus to lie in, and a wisp for breath that follows the blowhole. Any engine shows
these soft puffs. In three.js, `web/clouds.js` can draw the same clouds as true volume.

## Cerberus and the duck family (heads and copies)
![](anim/cerberus.gif) ![](showcase/duck_family.png)

`add_creature_head` puts a finished dog head on the quadruped starter body, with a mouth, eyes and ears that move. Two `copy_body`
ops then copy the neck and the head. The ducklings are copies of the whole duck, smaller, yellow, and each a little later in its
step. Copies keep every clip the original had.

## T. rex, eagle and battle tank (finished bases)
![](showcase/trex.png) ![](showcase/eagle.png) ![](showcase/battle_tank.png)

Three of the 129 bases, saved as examples so they open straight away. `new_model {type:'trex'}` gives the same model to
start from. The T. rex has a baked scale texture and planted feet; the eagle's wings are separate feathers on folding bones;
the tank's tracks run, its turret and gun aim, and the gun recoils.

## Tanks of three eras (motor pool)
![](showcase/light_tank.png) ![](showcase/tank_2076.png) ![](showcase/tank_2126.png)

Three from a bigger motor pool. The light tank is a present-day one. The tank of 2076 has an uncrewed turret and
a bay for a drone. The tank of 2126 stands on four track units on legs: it drives on them or walks, fires a rail gun,
and launches two drones from its turret. All three aim, fire with recoil, and open up.

## RTS robots (a small army)
![](showcase/rts_worker.png) ![](showcase/rts_gunner.png) ![](showcase/rts_steamroller.png) ![](showcase/rts_tower.png) ![](showcase/rts_ore_field.png)

One side of a robot strategy game, built only from cylinders, tubes and rings. Each unit has the clips a game needs, from
`spawn` to `explode`, and every part rides its own bone, so the same clips put a robot together and take it apart. In
those clips the loose pieces pass through each other on purpose, and each such pair is declared with `allow_overlap`. The
red parts share one material (`rts_team`): recolour it for the other team.

## Capsule hotel pieces
![](showcase/capsule_pod.png) ![](showcase/capsule_bunks.png) ![](showcase/claw_machine.png) ![](showcase/lucky_cat.png)

Four pieces of a Japanese capsule hotel kit. They are light enough to place by the dozen, and what should move does: the
blind and the drawer, the curtains, the claw that travels, drops, grabs and lets go, and the cat's paw.

## The Understudy (character)
![](showcase/understudy.png)

A 1.76 m stage actor. Body 2 starter, an `add_head` face (glossy eyes under lids, lips, painted brows), two `add_hand`
hands with hinged fingers, a burgundy waistcoat as its own garment group over a shirt, trousers and boots, and an ochre
scarf whose two tails are spring chains, so they swing in every clip. A `blink` morph plays inside idle and walk. Clips:
idle, walk, run, talk, wave, shrug, nod, bow, look_around, blink.

Why it is in: it uses the most of the character features at once and still passes the full flex check.
Fixed for the showcase: the original is a blend-lab model (53 clips, score 58, 100 s to build and check). The copy keeps 10
clips, bakes 1024 px textures instead of 2048, lowers the hinge limits of three finger joints (middle2 70°, ring2 80°,
little1 75°) and gives the scarf bones ball limits of ±40°. That made it score 100 in 34 s.

## Kitten (creature)
![](showcase/kitten.png)

A calico kitten with a big head, illustrated eyes, whiskers and a planted `gait_clip` walk. It is the `kitten` base.
`settings {mergeByMaterial:true}` gives the GLB one mesh per bone.
Why it is in: a creature that reads at a glance and builds in two seconds.

## Penny farthing (mechanism and rider)
![](showcase/penny_farthing.png)

A penny farthing ridden by a top-hatted brass robot. The pedal cranks and the back wheel are geared to the front wheel
(`set_joint follow`). The rider's legs and arms are IK chains to the pedals and the handlebar, so the feet go round with
the cranks. Spoked wheels, chrome, leather, a gauge on the
chest. Clips: ride, tip_hat (written with `beat_clip`) and coast.
Why it is in: mechanism and character in one rig, solved per frame and baked.

## Pogo drone (springs and stunts)
![](showcase/pogo_drone.png)

A quadrotor on a pogo stick. The coil rings are geared to the plunger, so the spring compresses with it, and the
antenna springs as it moves. Nine 60 fps stunt clips:
bounce, backflip, frontflip, barrel_roll, double_backflip, corkscrew, spin_720, wobble and rocket_boost.
Why it is in: fast motion and secondary motion that loop cleanly.

## Strider (IK walker)
![](showcase/strider.png)

A four-legged cargo walker built from the shared parts kit (`kit/*.mjs`, generator `scifi/kit_strider.gen.mjs`):
IK legs with pistons, walk / trot gaits with planted feet, kneel and rise, a sensor head and a cargo pod. A
`mech_audit` checks that every part stays connected and every planted foot stays put.

## Rover (vehicle)
![](showcase/rover.png)

A six-wheeled rover from the same kit (`scifi/kit_rover.gen.mjs`): wheels and suspension on joints, seven planted
wheel contacts that the audit checks for skid, a rear ramp, and a mast that deploys. It builds in under a second.

## Telescope (hard surface and bake)
![](showcase/telescope.png)

New for this release (`tools/showcase/telescope.mjs`). A brass field telescope on a wooden tripod, made of solids
only. Revolved tubes and hub, extruded fork cheeks, chamfered boxes, a pattern of three legs round the axis and a
pattern of tube bands. The pan and tilt are hinges. The two draw tubes are slides, and the second is geared to the
first (`follow`). `settings.textures:'bake'` turns the materials into a wood grain along each leg and brass with rubbed,
polished edges (`wear`). Every overlap at rest is declared and the mechanical audit passes. Clips: survey, focus and stow.

## Corner shop (building and destruction)
![](showcase/corner_shop.png)

New, in five ops (`tools/showcase/corner_shop.mjs`). One `add_building` (brick walk-up, 12 × 9 m, 4 floors, shops on
two street fronts, fire escape, roof clutter) is cut into 16 chunk bones. Three `destruction_clip`s are baked: explode
from a point, topple and pancake. `add_lods {levels:['proxy']}` adds a far LOD: one box per chunk, with the detailed
facade baked onto it.

## Teddy (deconstructed from a mesh)
![](showcase/teddy.png)

New. `tools/showcase/teddy.scad` is an OpenSCAD teddy bear: unioned spheres and hulls, one grey mesh of 14k triangles.
`node cli.js deconstruct teddy.stl teddy --height 0.4` took it apart into 43 shapes (lofts, ellipsoids, a sphere head,
cylinder foot pads), all mirrored left/right, plus an 8-bone skeleton joined where the parts touch. The voxel IoU
against the mesh was 0.934 and the mean surface distance 1.75 mm. Then 17 more ops: paint shapes for the fur, muzzle,
tummy, pads and ears, glossy eyes and a nose, settings (a finer face group, `unfold`, `paintEdges`), the two weight
fixes check suggested, removing two fragments check flagged, and wave / idle clips.
The doc keeps the `deconstructed` record (fit, voxel size, symmetry).
Why it is in: it shows that a mesh from another tool becomes something you can edit and animate.

## Robot arm (6-axis IK)
![](showcase/robot_arm.png)

The original mechanical example: six hinges solved by IK to a target, hydraulic balancer pistons, a pick-and-place
clip. It scores 94 because one balancer piston pulls apart at the shoulder's max (a known warning, kept as a test).

## Low-poly crowd agents
![](showcase/lowpoly_person.png) ![](showcase/lowpoly_dog.png)

Ultra low poly (`settings {style:'faceted'}` and ring hulls): exact triangle budgets, rigid faceted parts, and crowd
export (`single:true` + `tint`). The same 16 models are bases (`new_model {type:'lowpoly_horse'}`).

## Also made with Rig Forge, not shipped as examples
These look good but would not pass the examples bar (score 85+ under `npm test`), or are too heavy for it:
- **Six dragons** (dark, lava, fairy, two-headed, dumpy, celestial): 78k-109k tris, 7-9 MB GLBs, 40-85 s builds, and check scores of 46-58. Almost all of that comes
  from the flex test bending each wing finger alone to its full limit (membranes stretch 13-18x), which no clip does.
  Reported with the feedback tool. If check learns to flex membrane fingers together, the dark dragon is the first to add.
- **woman_1927** (garments as separate docs via `include`, a catalogue-matched coat): flex check 51 (the shared skirt
  stretches 3x at a 60° thigh bend), and it needs five more docs beside it.
- **flapper**: needs the catalogue texture tiles in `models/textures` (not shipped), and looks inflated.
- **scifi_tank / scifi_vtol / kit_hauler**: score 100 but take 19-69 s and 9-21 MB each. The strider and rover show
  the same kit at a fifth of the cost.
- **scout** (the Understudy's dog) scores 0 on flex, and **mechgob / exosuit / handsperson / revolver** are early
  tests that the examples above replace.

## Rebuilding the pictures
```
node tools/lock-run.mjs node tools/showcase/render.mjs     # docs/showcase/<name>.png (one per tools/showcase/shots.json entry)
python tools/showcase/gallery.py 5                          # docs/showcase/gallery.jpg
node tools/lock-run.mjs node tools/showcase/gif.mjs        # docs/anim/<name>.gif (tools/showcase/clips.json; needs ffmpeg)
node tools/showcase/levels.mjs                               # docs/anim/levels.jpg
```
`render.mjs` copies each example to `models/zz_show_<name>` for the viewer.
