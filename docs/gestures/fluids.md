# Gesture family: fluids

Things that drip, leak, pour, boil, splash, slosh, ooze, cry, blow snot bubbles and erupt: 17 kinds in
`core/gestures/fluids.js`. Tests: `node tools/gestures/run.mjs fluids` (151 checks). Demos: `node tools/gestures/demos/fluids.mjs [filter]`
writes `models/gx_fluids_*.rig.json` (render them with the rig-forge `render` tool; clip = the kind name unless noted).
The demo file also exports its little rigs (`pot`, `barrel`, `fountainBowl`, `fishStatue`, `jugHolder`, `bucket`,
`bucketCarrier`, `waterTank`) for the tests.

## How the family works

- **Drops fly true parabolas.** One beat lerps all three axes of a bone, so a single bone cannot do "linear sideways
  plus gravity down". Every flying drop is a pair: a CARRIER fx bone that moves in a straight line (`by: v*T`, ease
  `linear`) and a LEAF blob under it that falls (`by: [0, -g T^2/2, 0]`, ease `in`). Together that is the exact
  ballistic path for any launch velocity (`drop()`, `fly()`, `launch()` in the file).
- **Streams read as streams.** A drop in a stream is stretched along its velocity and turned to follow the arc as it
  curves (rotation about one fixed axis, so it never flips over the top). In `pour` and `leak` each drop also draws out
  as it speeds up (`streak`), so the gaps between drops close and the stream thins as it falls, like real water.
- **Standing water is geometry.** A fountain's arcs are a standing shape: each jet is one leaf bone carrying a glossy
  tube of tapering cones along the parabola (thinner as the water speeds up), shimmering with a periodic scale
  wiggle; lighter "sparkle" drops fly along it for motion. Cheap (one bone per jet) and it looks continuous.
- **Loops are seamless.** Continuous effects are written over three loops and wrapped (`ctx.beats(..., {wrap:true})`).
  `pool()` picks the emissions per loop and the number of LANES (bones reused by successive drops) together, as
  lanes x emissions-per-lane, so the three-loop pattern repeats exactly; jitter is keyed by the emission's place in
  the loop. Surface jiggles use `loopWig()`: sines with a whole number of cycles per loop and no fade (noise wiggles
  are not periodic and would jump at the seam).
- **Effects fit the clip.** An effect must be gone before its lane comes round again, so on a short base clip (a 1.1 s
  walk) drips swell faster, sweat beads and drool strands run quicker, goop bubbles hurry, bubbles rise faster and
  fountain ripples are quicker; the reply says so in a note. Without `into`/`base`, `speed` raises the RATE (drip,
  fountain, soaked pick a loop of whole periods long enough for one drop's fall) instead of breaking the loop.
  Gestures that cannot be squeezed (sneeze, pour: about 2.4 / 3.4 s) refuse a clip shorter than that with the exact
  op to write instead (`base:'walk'` plays them over whole loops of the walk).
- **Small-model guard rails (every kind).** A bone typo in a point param gets "did you mean" and the bone list; a bare
  bone name (`from:'tap'`) means its tip; `amount:0` means nothing happens (the reply says so), not amount 1.
- **Bodies are solid.** `bodyPrims()` reads the flesh shapes and solids (ellipsoids, capsules, revolves, boxes);
  `surfaceBelow()` finds the body under a point (drool lands ON a person's chest and slides; soaked's chin drips land
  on the chest), and `surfaceOut()` finds a bone's skin along a direction (a leak from `barrel@0.3` is moved out of
  the barrel to its surface, with a dark hole).
- **Footfalls.** `stances()` gives one stance per stride from the engine's `ctx.contacts` (which finds the stance of a
  walk in place too: the toe low and sliding backward), else from `footfalls()` (the first low point after each swing
  peak): the touchdown time, the sole under the shoe, its heading, and the ground's speed under the foot. On a walk in
  place the stance foot slides back, so whatever lies on the ground (a splash and its puddle, a wet print) rides a
  ground that slides back with it: it stays under the shoe while the foot stands and then trails away behind.
  `feetOf()` adds an animal's front paws. (The old `footfalls()` alone picked the bottom of the procedural walk's
  forward swing, so splashes and prints landed beside the shoe.)
- **Planted feet.** `pinFeet()` solves a two-bone IK for every leg each frame so the feet stay exactly where they
  stand while the body above moves (shake_off on its own). Straight legs cannot reach, so the body sinks into them
  first (a braced crouch).
- **Moving emitters.** Drops leave the point where it is at that moment in the base clip (`emitterAt`), at the
  velocity turned by the bone's rotation: a drip on a walking head, bubbles from a swimming fish.
- **Bodies react.** `sneeze`, `shake_off`, `snot_bubble` (the sniff) and `tears` (the sobs) animate the body too
  (anticipation, a snap, follow-through, settle) and read their own solved pose (`probe()`: the beats compiled into a
  scratch clip) to launch the spray from the nose, fur, bubble or eyes as they actually move. shake_off pins the feet
  (above); sneeze on an animal moves only the head and neck.
- **Physics where it shows.** `slosh` reads the container's acceleration over the clip (smoothed) and runs the first
  sloshing mode of a round tank (a damped spring of the surface tilt toward "level against the push", natural
  frequency from the radius), simulated to its steady state so the loop closes; the surface stays level in the
  world as the container tilts. A soft limit keeps it below the rim.
- **Containers are measured.** `boil` and `slosh` read the container's revolve solid and put the liquid surface just
  inside the inner wall at its height (`vesselRadius`).
- **Effect bones never take skin.** The engine's skinning now skips fx bones; every bone a fluids kind makes is still
  marked `control` after it is built (harmless, from before that fix). soaked's skin beads ride fx bones parented to
  each body bone.
- **No jump is ever blended while seen.** A bone that jumps back (a print, a riding ground) jumps more than a bake
  frame before anything on it shows, so no in-between frame draws it sliding across the floor.
- Liquids are `gloss` with low roughness and slightly varied drop sizes (+-20 to 40%); steam and mist are puffs of
  three overlapping see-through `matte` spheres (opacity about 0.3) that swell and then shrink away (there is no
  opacity track to fade).

## Kinds

### drip
Drops gather at a point, swell (with a wobble), stretch as they let go, fall with gravity, splat flat with a ripple
ring, and the next one forms. Follows the point while the drop forms.
- `from` (required), `every` (1.1 s), `size` (scaled by sqrt(amount)), `floor`, `ripple` (true), `color`, `material`.
- Example: `{op:'gesture', kind:'drip', from:'tap.tail'}`; `{op:'gesture', kind:'drip', from:'head.tail', into:'walk'}`
- Needs: a point above the floor. Clear error if it is on the floor. `speed:3` drips three times as often.
- Render (`gx_fluids_drip`): good.

### boil
A pot on the boil: bubbles rise from under the surface as domes, wobble and pop with a squash, a ripple ring and
(every other one) a spat droplet that falls back in; the surface jiggles; steam wisps curl up, swell, draw out and
fade. If there is a lid it rattles in bursts (lifts on one side, chatters, drops back with a clank and a buzz) and
puffs steam out from under its rim on the side that lifts.
- `pot` (by name: pot, cauldron, kettle, pan, bucket, bowl, cup...), `at` (surface centre; default 85% up the pot
  bone), `radius` (default: the inner wall of the pot's revolve solid), `lid` (by name, or "none"), `heat`
  (simmer | boil | rolling | goop), `bubbles` (default: on without a lid), `steam` (true), `color`, `steamColor`.
  `heat:'goop'` is a thick boil (mud pot, porridge, lava): a few big lazy bubbles that dome up, stretch tall and burp
  a blob, a slow heavy jiggle and the odd wisp; its default colour is mud.
- Example: `{op:'gesture', kind:'boil'}`; a witch's brew: `{op:'gesture', kind:'boil', heat:'rolling', color:'#7bd13a', steamColor:'#c8f59a'}`;
  a mud pot: `{op:'gesture', kind:'boil', heat:'goop'}`; lava: `{..., heat:'goop', color:'#ff6a1f'}`
- A gentle `amount` (0.1 to 0.3) is safe: spat droplets too slow to show are left out (this used to crash).
- Needs: a container bone from its inside floor (head) to its rim (tail). A lid is any bone named lid/cover (free:
  hops and tilts; hinge: flaps by its value).
- Render (`gx_fluids_boil`, `_brew`, `_lid`, `_goop`): good. Bubbles and ripples read clearly from above; the lid
  visibly tips and the steam escapes from the lifted side; goop's big domes burp with a ring. Steam reads as soft
  puffs (still roundish, and they cast shadows: engine request 6).

### leak
A hole squirts a pulsing stream (two surges a second) of small drops that arcs out and splats into a shimmering puddle.
- `from` (required), `dir` (default: straight out from the bone's axis through the hole, tipped up 12 degrees), `force`
  (m/s; default lands about as far out as the hole is high), `every` (0.03 s), `pulse` (0.2), `size`, `floor`,
  `puddle`, `color`.
- Example: `{op:'gesture', kind:'leak', from:'barrel@0.3'}` (a point on the axis is moved out to the barrel's
  surface, with a note and a dark hole part); `{op:'gesture', kind:'leak', from:{at:'barrel@0.3', offset:[0,0,0.32]}}`
- Needs: a point above the floor; the bone it sits on gives the outward direction. Lands on a `*water*` solid below
  if there is one.
- Render (`gx_fluids_leak`, from `barrel@0.28`): good; the stream leaves the barrel's skin and lands clear of it in
  the puddle. It reads as a dashed stream of streaking drops.

### fountain
A fountain: `jet` (a column shoots up and an umbrella of spray rains down round it), `arc` (one arc, e.g. a stone fish
spouting), `ring` (`jets` arcs out all round, a garden fountain). Ripples where the drops land.
- `from` (default: tail of a bone named spout/nozzle/fountain/jet), `mode`, `height` (default 40% of the model),
  `dir` (arc), `jets` (6), `every`, `size`, `floor` (default: the top of a solid named water/liquid/pond/pool below
  the nozzle, so it lands on the basin's water; else the lowest bone), `ripples`, `color`.
- Example: `{op:'gesture', kind:'fountain', mode:'ring'}`
- A nozzle that moves in the clip (a whale's blowhole on a walk) gets no standing arc (it would swing like a stick):
  the water is all streaking drops. Ripples have their own lanes, each gone before it is reused (no pop at the seam).
- `jet` is a glossy column that swells only a little as it slows and ends in a rounded head breaking into blobs that
  mushroom out at the peak; nine see-through falling sheets curl over from the head and down to the water (an
  umbrella), with a churning broken ring of foam where they land; bigger drops fly the same paths, and the ripples are
  wider, thicker rings.
- Render (`gx_fluids_fountain`, `_ring`, `_arc`): good. Ring and arc look like real fountains (standing tubes +
  sparkle drops); jet now reads as a column breaking at its peak into an umbrella of falling water (before: a stiff
  cone widening to a flat cut-off top, with a sparse spray and thin rings).

### pour
Pouring: the vessel lifts a touch (anticipation), tips, a stream leaves the spout (thin at first, steady, thinning
to last drips as it tips back), the vessel settles with a small wobble, and a puddle spreads from nothing. One-shot.
- `from` (default: tail of a bone named spout/nozzle/lip), `tilt` (default: the jug/kettle/bottle/can... the spout
  hangs off, else its parent), `angle` (60), `flow` (0.8 m/s), `every`, `size`, `floor`, `puddle`, `color`.
- Example: `{op:'gesture', kind:'pour'}` on a rig with a `jug` bone carrying a `spout` bone.
- A jug held in a hand: the wrist turns a third of the tip and the jug the rest (the spout path follows both).
  `loop:true` finishes the pour earlier and the puddle soaks away before the loop. Into a clip shorter than 2.5 s it
  refuses with the `base` op to write instead.
- Needs: a spout bone (pointing out of the lip) on a free or hinge bone that tips. The stream follows the spout
  exactly while it tips (the drop positions use the same eases as the tip).
- Render (`gx_fluids_pour`: a person holding a jug out): good; a continuous thin stream, detaching cleanly at the end.

### splash
A splash: a thin crown of liquid leaps up, its rim broken into points with a bead on each (a milk-drop coronet), the
droplets let go of the points in arcs as it slumps outward, a rebound jet rises in the middle and pinches off a bead,
two rings spread, over a thin irregular puddle about as wide as the crown. At a point once per loop, or with
`into:'walk'` and no `at`, under every footfall (stomping through puddles).
- `at`, `when`, `drops` (14), `height` (default 9% of the model; footfalls 60%), `size`, `puddle`, `feet`, `color`.
- Example: `{op:'gesture', kind:'splash', at:[0,0,0.5]}`; `{op:'gesture', kind:'splash', into:'walk', color:'#7a5634'}` (mud)
- Needs: `at`, or a clip with feet. One splash per footfall (the stance from `stances()`; two per stride on a
  person, four paws on an animal), centred under the shoe as it lands; the crown rings the shoe. On a walk in place
  it rides the ground sliding back with the stance foot (the reply says how fast), and the puddle slides in from
  ahead, lies under the shoe at the touchdown and passes away behind. Dark liquids (mud, coffee) get only slightly
  lighter crowns and rings and hardly ripple, so mud is not hard tan discs.
- Render (`gx_fluids_splash`, `gx_fluids_splash_walk`): good. A crown of points with beads, droplets flying off them,
  the rebound jet; the puddle is a thin see-through blob a little wider than the crown (before: a smooth glass-like
  cup on a wide plate). Under a foot the crown rings the landing shoe and stays round it as it slides. The walk demo's
  mud is darker (#5a3b22) so it does not match the tan shoes.

### sweat
Nervous sweat: beads well up on the forehead (wobbling), creep then slide down over the brow, hang a moment and drip
off. `mode:'anime'`: one big cartoon teardrop pops onto the temple (snap), trembles, slides down slowly and blinks out.
Rides the head; layers into any clip.
- `head`, `mode` (beads | anime), `every` (0.45 s), `side` (anime: L | R), `size`, `color`.
- Example: `{op:'gesture', kind:'sweat', into:'idle'}`
- Needs: a head bone; its flesh ellipsoid (if any) gives the face surface, the eyes give "forward". Beads run down
  the temples or the middle of the brow and hang on the brow ridge above the eyes (measured from the eye shapes),
  then drip off with a little forward kick. Into a short clip (a 1.1 s walk) the beads run quicker; no seam.
- Render (`gx_fluids_sweat`, `_walk`, `_anime`): good; comic-readable beads above the eyes and one dripping off.

### drool
A gooey strand oozes from the mouth with a blob on the end, sags, stretches (accelerating, gooey), swings like a
pendulum at its own length's frequency, then snaps: the blob drops and splats, the strand springs back up past its
root and shrinks away; the next one forms.
- `from` (default: the jaw tip, else low on the front of the head), `every` (2.4 s), `length`, `size`, `floor`, `color`.
- Example: `{op:'gesture', kind:'drool'}` on the quadruped; `{op:'gesture', kind:'drool', into:'idle'}`
- With a body under the mouth (a person's chest) the strand stops short of it and the blob plops ON the chest, clings,
  slides a little and soaks in. Into a short clip the strand forms quicker (a note says so).
- Render (`gx_fluids_drool_dog`, `gx_fluids_drool`): good. The person's blob now lands on the chest instead of
  passing through; the dog's strand is thin but reads.

### sneeze
Ah... ah... CHOO: the head tips back in two catches (the chest too on an upright body), trembles, then whips forward
(snap) while droplets spray out of the nose in a cone and a see-through puff of mist shoots forward and fades; the
head shakes it off and settles. One-shot; layers into a clip.
- `head`, `drops` (26), `mist` (true), `size`, `color`.
- Example: `{op:'gesture', kind:'sneeze'}`; `{op:'gesture', kind:'sneeze', into:'idle'}` (keeps its own pace, the
  rest of the idle plays on; the mist goes back so the loop closes).
- Into a clip shorter than 1.8 s it refuses with the op to write: `{kind:'sneeze', base:'walk', name:'walk_sneeze'}`.
- Render (`gx_fluids_sneeze`, `_dog`, `_idle`): good. The mist starts a nose-length in front of the face. On animals
  only the head and neck move, so the legs stay planted.

### bubbles
Underwater bubbles: little bursts leave the mouth, blurp out, zig-zag and wobble up, swell as they rise, and pop at
the surface (or fade). Follows a moving mouth.
- `from` (default: the jaw tip, else the mouth), `every` (0.6 s), `burst` (5: one big, then small and middling),
  `rise`, `surface`, `size` (default 21% of the head), `color` (a tint: the bubbles are see-through).
- Example: `{op:'gesture', kind:'bubbles', base:'swim', name:'swim_bubbles', duration:3}`
- Needs: a head or jaw. On a short clip (a 1 s swim) the bursts come quicker and the bubbles rise faster (up to 4x)
  so they still travel about half the model's length (note in the reply); base + duration gives the full rise.
- Bubbles are clear: a faint see-through ball (opacity 0.26) with a bright window glint up top and a small bounce glint
  low on the far side, so they no longer read as grey chrome ball-bearings.
- The demo stands the fish in a little tank (`waterTank()` in the demo file: sand, see-through water, a surface;
  `surface` set to it), so it reads as underwater and the frame holds the whole rise.
- Render (`gx_fluids_bubbles`, `gx_fluids_bubbles_diver`): good; a steady stream of clear bubbles (about 8 on
  screen at once) rising to the surface of the tank.

### slosh
Liquid in a container sloshes as the container moves: tips against every push, swings back past level, rings down;
stays level in the world as the container tilts. With `into` it reacts to that clip (a bucket carried on a walk);
alone it shoves the container (wind-up, hard shove, hold, shove back) and sloshes.
- `container` (by name: bucket, cup, mug, pot, bowl, tank, glass...), `at` (default 77% up the bone), `radius`
  (default: the inner wall at that height), `push`, `damping` (0.12), `hang` (true), `color`.
- What reads in a still: the surface has a pale meniscus ring at the wall; as it tips the liquid rides up the high
  wall in a crest (a lip of overlapping lumps, its height scaled with the tilt, never above the rim); the strongest
  surges throw a few drops up off that wall that fall back in; and on its own the bucket leans into each shove (7
  degrees, pivoting on its leading bottom edge, never through the floor) and settles back.
- `hang` (with `into`): a container whose parent is a hand hangs plumb from the hand's tip and swings like a damped
  pendulum driven by the hand's motion (at most about 15 degrees), instead of turning rigidly with the arm (which
  swung a carried bucket 40 degrees into the leg). `hang:false` keeps the old rigid carry.
- Example: `{op:'gesture', kind:'slosh', into:'walk'}`
- Needs: a container bone (base to rim). Alone it must be free or a slide (it is shoved).
- The demo carrier holds a smaller pail with a wire bail arching fore and aft to a wooden grip in the hand.
- Render (`gx_fluids_slosh`, `gx_fluids_slosh_walk`): good from a raised camera (pitch 25 or more; an opaque bucket
  hides its liquid from eye level, as a real one does): the bucket leans into the shove, the crest rides up the wall
  and spray leaps off it. Carried, the pail hangs under the hand, clear of the leg, and swings a little.

### ooze
A slime blob creeps along by itself: reaches forward (long and low), pulls its back end in (bunched and tall), settles
with a jelly jiggle; its eyes lag the reach and bob past it; inner bubbles drift; it blinks once a loop; a glistening
trail dries behind it. Needs nothing from the rig.
- `at`, `size` (0.15 m), `path` (circle | line | still), `distance`, `eyes`, `trail`, `color`.
- Example: `{op:'gesture', kind:'ooze'}` (on an empty doc); `{op:'gesture', kind:'ooze', path:'line', color:'#b04cff'}`
- The trail pieces overlap (one smear, not stepping stones) and are re-placed only while dried away.
- Render (`gx_fluids_ooze`, `gx_fluids_ooze_line`): good, and cute.

### shake_off
Shakes off water like a wet dog: braces (head down, a hunch), then shakes in a wave from the hips to the head (tail
and ears follow later still), flinging droplets off tangentially in the direction it is swinging, then a last little
head shake. Humanoids twist about the vertical; animals roll along their spine. On its own the body first sinks into
its legs (a braced crouch) and every foot is pinned by IK each frame, so the paws stay planted (under 1 cm); over a
clip (`into`) the legs turn back against the whole roll above them instead. One-shot.
- `drops` (55), `hz` (6), `size`, `color`.
- Example: `{op:'gesture', kind:'shake_off'}`
- Needs: a body chain by role (hips/spine/chest/neck/head).
- Render (`gx_fluids_shake_off`, `gx_fluids_shake_off_dog`): good; a convincing spray burst round the body, and the
  dog's legs bend under the rolling body with the paws planted.

### soaked
Dripping wet: drops gather and fall from every low point at once, each at its own pace. A person: fingertips, elbows,
the nose tip, the chin, the crotch, the fronts of the knees; an animal: chin, tail tip, ear tips, chest and belly
(never a paw on the ground). The pace defaults to about nine drops falling at once (more with `amount`). A drop over
the body (a chin over the chest) lands on the body. The skin itself is beaded with water: about 200 glossy beads, a
third of them with a rivulet trailing down the skin above them, on fx bones riding each body bone. With
`into:'walk'` the drips ride along and each footfall leaves a dark wet shoe print (ball and heel, with a faint wet
rim) under the shoe; on a walk in place it rides the ground back with the stance foot and trails away behind, drying.
- `points` (default: found), `every` (default: from the point count), `size` (1.1% of the height), `floor`,
  `prints` (true), `beads` (true), `color`.
- Example: `{op:'gesture', kind:'soaked', into:'walk'}`
- Render (`gx_fluids_soaked`, `gx_fluids_soaked_dog`): good. The body is beaded and streaked with water and several
  bigger drops are always falling; prints lie under the shoe as it stands and trail behind (dark prints are subtle on
  the dark default floor). Combine with `shake_off` for a wet dog.

### snot_bubble
A goblin snot bubble: a glossy, see-through bubble (with a glint) swells out of one nostril with every breath out and
shrinks back a little with every breath in, bigger each time, sagging with its weight and wobbling; at its biggest it
trembles and strains... then POPS in a little spray of droplets and the head jerks back in a sniff and settles.
Loops; rides the head, so it layers into idle.
- `head`, `side` (L | R), `breaths` (3), `size` (its biggest radius; default 40% of the head), `color` (#c9e88c).
- Example: `{op:'gesture', kind:'snot_bubble', into:'idle'}`; a goblin: `{..., color:'#9be05a', breaths:4}`
- Needs: a head. On an upright head the nostril is low on the face; on an animal it is the top of the muzzle tip
  (the jaw bone's end).
- Render (`gx_fluids_snot_bubble`, `gx_fluids_snot_bubble_dog`): good and very comic; the pop spray reads.

### tears
Crying. `mode:'tears'`: tears well on each lower eyelid, spill over, run down a wet glossy streak on each cheek,
gather at the jaw and drip off; the head hangs and the chest hitches in irregular sobs (`sob`). `mode:'waterfall'`:
anime waterfall tears: a standing glossy gush arcs out of each eye with drops pouring along it into two shimmering
puddles. Loops; layers into idle.
- `head`, `mode` (tears | waterfall), `every` (0.8 s per eye), `sob` (true), `size`, `color`.
- Example: `{op:'gesture', kind:'tears', into:'idle'}`; `{op:'gesture', kind:'tears', mode:'waterfall'}`
- Needs: a head (its eye shapes place the tears; else a guess).
- Render (`gx_fluids_tears`, `gx_fluids_tears_waterfall`): good. The streaks are simple cones (they cut a little into
  the cheek on one side); the waterfall is unmistakable.

### geyser
Needs no rig. A crusty vent with a steaming pool burbles quietly; the ground rumbles (the mound shudders) and the pool
domes up; two false spurts; then the column ERUPTS, snapping up past its height and settling, a churning white core
inside a flaring spray sleeve with foam on top; an umbrella of drops rains back round the vent with ripples while
steam billows up; it collapses and the pool settles. Loops (6 s).
- `at` (the vent; default [0, floor, 0]), `height` (1.6 m; next to a model 85% of its height), `color`, `steamColor`.
- Example: `{op:'gesture', kind:'geyser'}`; a toxic one beside a character: `{..., at:[0.9,0,0.3], color:'#b8e05a'}`
- Render (`gx_fluids_geyser`, `gx_fluids_geyser_toxic`): good; reads as a geyser at every phase.

## Engine requests

1. **Skinning skips fx bones.** DONE in the engine (heat weights and nearest-bone never skin fx bones; check's
   unused-bones skips fx). The fluids `control` marking is kept (harmless).
2. **glbcheck rotation metric.** DONE in the engine (held turns read 0.000 deg). The fluids GLB tests now use
   `t.glbExact` (0.1 mm, 0.1 deg).
3. **Footfalls on FK walks.** DONE in the engine: `ctx.contacts` finds the stance of a walk in place. fluids uses it
   in `stances()` (with `footfalls()` as the fallback), which also gives the ground's slide speed under the foot.
4. **An opacity beat.** Steam and mist can only shrink away (scale) because nothing animates a material's alpha.
   Proposal: `{bone, fade: 0..1, at}` beats that bake a per-part alpha track (KHR_animation_pointer, or a morph to a
   shrunken copy as fallback).
5. **Effects longer than a loop.** With the lane scheme an effect must be gone within one loop (a bone carries one
   effect at a time and the pattern must repeat every D). Kinds now fit their effects to the loop; documented as a
   limit, not a bug.
6. **See-through parts should not cast solid shadows.** Steam puffs (opacity 0.3) cast dark shadows on the floor.
   Proposal: in the renderer and GLB export, `castShadow = false` for parts with `opacity < 0.6` (or a `shadow:false`
   add_solid param).
7. **Leg pinning as a beat.** `pinFeet()` here solves a two-bone IK per frame and keys the result, because a gesture
   cannot add IK to the user's rig without changing every other clip. Proposal: a beat `{bone: footBone, plant: true,
   at}` that holds the end of the chain where it is (an IK solve inside compileBeats for that chain only), so any
   family can keep feet planted under body motion (shake_off, sneezes, hops).
8. **Group voxel size from flesh only.** A big effect next to a character (a 2 m geyser beside a 1.8 m person) grows
   the model's bounds, which coarsens the flesh voxel size until check reports the eyes as too thin (score 100 -> 93).
   Proposal: size the voxel grid from the skinned flesh shapes, not from rigid parts on fx/control bones. Workaround:
   the geyser's default height next to a rig is 85% of the rig's height.
