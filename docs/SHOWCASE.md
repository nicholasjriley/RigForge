# Showcase: what Rig Forge can make

Every model here is an op list in `examples/`. A fresh install copies them into `~/RigForge/models` on first run, so
they open in the viewer and the MCP tools straight away. In a checkout, `node cli.js import examples/<name>.rig.json`
copies one into `models/`, and `node cli.js build examples/<name>.rig.json` builds it, checks it and writes
`out/<name>.glb`. `npm test` builds every example from its ops. Each must score 85 or more with the flex test on, carry
one skin, and play back in three.js exactly as Rig Forge solved it.

![Showcase gallery](showcase/gallery.png)

The numbers come from one fresh Node process per model on the development laptop, run through `tools/lock-run.mjs`
(`check {flex:true}`, build, GLB, then the three.js playback compare). Nothing was cached. Times are seconds for all of it.

| example | shows | score | tris | bones | clips | time (s) | GLB |
|---|---|---|---|---|---|---|---|
| [understudy](#the-understudy-character) | character: anatomical face, jointed hands, waistcoat garment, spring scarf, blink morph | 100 | 57,506 | 59 | 10 | 34 | 4.5 MB |
| [kitten](#mitten-creature) | creature: stylised kitten, planted IK walk, tool clips, one mesh per bone | 100 | 7,834 | 31 | 5 | 2 | 0.8 MB |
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

People from `add_person` have their own page with a picture: [PEOPLE.md](PEOPLE.md).

The older examples (`goblin`, `dwarf`, `wolf`, `cyber_dog`, `turret`) are still shipped. The test suite reads several
of them by name. `wolf` got a planted trot in this pass: its feet used to skate 33 cm backwards per step.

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

## Mitten (creature)
![](showcase/kitten.png)

A calico kitten engineer from the Gearfall kittens faction (`gearfall/kittens/kt_mitten.gen.mjs`): a big head with
illustrated eyes, whiskers, a planted `gait_clip` walk and the deploy / work / stow clips of its tool pack. This copy
adds `settings {mergeByMaterial:true}`, so the GLB has one mesh per bone instead of 57 parts.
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
The example leaves out the kit unit's Gearfall "kissing mode", the cartoon lips in the nose hatch
(`tools/showcase/no_kiss.mjs`).

## Rover (vehicle)
![](showcase/rover.png)

A six-wheeled rover from the same kit (`scifi/kit_rover.gen.mjs`): wheels and suspension on joints, seven planted
wheel contacts that the audit checks for skid, a rear ramp, and a mast that deploys. It builds in under a second. The kissing mode is left out here too.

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
python tools/showcase/gallery.py 4                          # docs/showcase/gallery.png
```
`render.mjs` copies each example to `models/zz_show_<name>` for the viewer.
