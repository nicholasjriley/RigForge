# Gesture family: ground

What happens where feet and wheels meet the ground: prints in mud and snow, squashing shoes, dust puffs, flung mud,
puddle splashes, sinking into deep mud, heavy thuds, a trodden meadow, kicked-up leaves, sticky goo strands, stomps,
skids, wheelspin and tyre tracks. 15 kinds, in
`core/gestures/ground.js`. Tests: `node tools/gestures/run.mjs ground`. Demos: `node tools/gestures/demos/ground.mjs`
(writes `models/gx_ground_*.rig.json`; render them with the rig-forge `render` tool, clip = `walk` for the layered
kinds, or the kind name for `skid`, `stomp`, `burnout` and `tyre_tracks`).

## How the family works

- **Steps come from the clip.** Every layered kind takes `into:"walk"` (or `base:`) and samples one loop of it at
  60 fps. It works out each foot's sole (heel under the ankle and the toe tip for a flat foot; just the toe for a
  toe-walking leg such as a dog's hind leg), and finds the stance: the frames where the sole is low **and** either
  still (a travelling walk) or sliding back (an in-place walk). Each step gives the touchdown and lift-off times, the
  planted point, the foot's heading, the toe at lift-off, and the ground speed under the foot. The feet are found by
  role: `foot.L/R`, front paws `hand.L/R` that reach the floor, else foot/toe/paw/hoof leaf bones; `feet` names them.
- **No steps, no effect.** A foot must lift at least 3% of the model height to count as stepping. Layered into a clip
  where no foot lifts (an idle, a pose), a kind throws `clip 'idle' has no steps ... layer it into a walk` instead of
  inventing contacts; a foot that never lifts while others do gets a warning and no effects.
- **Two kinds of walk.**
  - *In place* (`procedural_clip` walk/trot, `gait_clip` without travel): the planted foot slides back, so the ground
    is a treadmill. Prints, puffs, clods and rings ride backwards at the measured stance speed: a print stays under
    the foot that made it and then trails away behind, as if the character were walking forward. `scroll:false`
    keeps them where they were made instead.
  - *Travelling* (`gait_clip travel:true`, any clip with root motion): planted feet are still in the world, so the
    effects stay put in world space (their bones have no parent and ignore root motion). Effects from the previous
    loop are shifted back by one cycle of travel, so after the player carries the root over they line up.
- **Every loop is exact.** Each effect lives at most one loop, on its own bones, and is written over three loops and
  wrapped (`ctx.beats(..., {wrap:true})`), so whatever is in flight at the loop point carries over and every bone ends
  exactly where it starts (the tests check every bone, effects included). A longer trail needs a longer clip, so the
  trail kinds (`footprints`, `snow_prints`, `mud_splat` with its default prints) make the clip the fewest whole loops of
  the walk (at most 4) that hold the trail when no `duration` is given: the walk plays the same, the reply says so (its
  `duration` is the real clip length), and `duration: <one loop>` keeps one loop. A `duration` that is not a whole
  number of loops warns with the right loop length.
- **A jump is never seen.** Clips bake at 30 fps, so an effect that jumps back to the foot for its next go (a kicked
  leaf, a mud clod, a splat) is spread over the frame before the jump; these stay hidden for one bake frame after it
  and grow in from there, so nothing slides in from where it last lay.
- **One-shots don't wrap.** `stomp` and `skid` write each effect once, inside the clip: nothing from a previous take is
  on screen at t = 0 and every effect is over by the end, at any speed. `loop:true` is refused with a reason.
- **Effect bones are controls.** They are made with `ctx.fxBone` and also marked `control` (the engine no longer
  gives skin to fx bones, so this is only belt and braces now). All parts sit on or above the floor at bind, so
  `check` stays at the score of the rig alone on every demo.
- **Smooth effects are flesh.** Solids are flat-shaded, so a round thing made of spheres reads as faceted low-poly.
  The cartoon shoes, the mud clods and the snow chunks are made of rigid flesh shapes on their fx bone, each in its own
  mesh group with its own fine voxel (`settings.groupDetail`) and triangle budget (`groupTris`), so they are smooth,
  blend into one lump, and take no triangles from the body.
- **The ground is the rig's floor.** Prints and rings lie on it. Kinds that bring a surface (a puddle, a snowfield, a
  mud patch) put it above the floor, so a foot that dips below the floor while it is planted reads as pushing into
  the snow, the water or the mud. On a treadmill the surface is a long strip running back under the trail; on a still
  rig it is a round patch. The snowfield, `mud_splat`'s mud, `sink`'s deep mud and the leaf earth stand 12 mm clear
  of the floor (a surface a few millimetres up z-fought with the viewer's floor grid at full-body distance) and are
  one solid (a hull) whose edge slopes gently down to just under the floor, so there is no thin plate with a hard
  edge and a shadow gap that reads as a board.
- **Craft.** Prints press in with an ease-out as the weight lands and dry away. Puffs roll out low and sideways with
  drag (an exponential ease), swell, rise and thin. Clods and droplets fly true ballistic arcs (piecewise-linear
  samples of the parabola, plus the ground drift), stretch along the flight, tumble, squash flat on landing and sink.
  The body kinds anticipate (wind-ups, braces), overshoot and settle (snap), and shudder from the ground up with
  offset timing (torso, then chest, then head and arms). Bones that carry a planted foot never jolt, so feet never
  skid (the thud test checks the planted toes move < 0.1 mm).

## The kinds

### footprints
A print presses into the mud under each planted foot (shoe, bare, paw or hoof outline, oriented with the foot, left
and right mirrored, with a lumpy squished-out rim and tread or toe beans), stays as a trail and dries away.
- Params: `feet`, `style` auto|shoe|bare|paw|hoof (auto: shoe for a flat foot, paw for a toe-walker, hoof for a
  bone named hoof), `stay` 1.6 s, `ground` mud|sand|snow, `color`, `scroll` true.
- Example: `{op:'gesture', kind:'footprints', into:'walk'}` (2 loops of a 1.1 s walk, 4 prints on the ground); a
  longer trail: `{..., duration:3.3, stay:2.4}`.
- Needs: a walk clip on legs that plant (humanoid walk, quadruped trot, gait_clip IK legs).
- Demos: `gx_ground_prints`, `_prints_trail`, `_prints_dog`, `_prints_ik` (travelling), `_prints_ik_inplace` (bare).
- Verdict: **good**. Reads clearly from a 3/4 view; the dog's paw prints with beans are cute.

### shoe_squash
Big cartoon shoes squash flat and wide as the weight lands, stay spread while they carry the body, stretch long at
push-off as the toe peels away, and spring back with a wobble in the air.
- Params: `feet`, `squash` 1, `stretch` 1, `wobble` true, `mode` shoe|flesh (default shoe), `color` (shoe mode).
- `mode:'shoe'` (the default; works on any rig, flesh or not) puts a glossy cartoon shoe on a leaf control under each
  foot and squashes it with scale: on landing it spreads 1.5x wide and drops to 0.55x tall, holds 1.3x wide while it
  carries the weight, and stretches 1.3x long at push-off. The shoe is smooth flesh (a rounded toe box, heel, ankle
  collar and rubber sole blended into one mesh) with three white laces and a bow on the instep; a held blend shape
  (`shoe_in_<foot>`) tucks the real toes inside so they never poke out under it.
- `mode:'flesh'` adds two blend shapes per foot (`squash_<foot>`, `stretch_<foot>`) on the foot's own flesh and keys
  their weights, so the real mesh deforms: a pad about twice the foot's width grows round the front of the foot at
  the height of its axis, the toes spread and press down; the stretch reaches the toe forward. The squash lands a hair
  before the contact and is held through the stance. The foot capsule itself is never shrunk (that tore jagged fins
  at the ankle). Clear close up; at full-body distance a foot is only a few pixels, so it stays subtle there: use the
  shoe mode for distance.
- Example: `{op:'gesture', kind:'shoe_squash', into:'walk'}`, `{..., color:'#2a6fd1'}`, `{..., mode:'flesh'}`.
- Needs: flesh shapes on the feet for `flesh` mode (it says so otherwise).
- Demos: `gx_ground_squash` (default = shoe), `gx_ground_squash_shoe`, `gx_ground_squash_flesh`.
- Review fixes: the old default (flesh) was invisible at full-body framing (the pad was 1.45x the foot's width, sat
  under a toe-down sole and faded at once); the shoes were faceted spheres and cylinders with a flat white chip for a
  lace, and squashed mildly. Verdict now: shoe mode **good** (smooth shoes, a clear SPLAT); flesh mode **rough-good**
  (visibly wider and flat in a front close-up, still small from far away).

### dust_puff
A soft puff of dust bursts out from under each foot as it lands and a smaller one kicks off the toe at push-off.
- Params: `feet`, `size` 1, `color` #c9b79a, `push` true, `scroll`.
- Example: `{op:'gesture', kind:'dust_puff', into:'walk', color:'#e8e8e8'}`.
- Demos: `gx_ground_dust`, `gx_ground_dust_dog`. Verdict: **good**. Each cluster is three translucent lumps (opacity
  0.55) inside a faint bigger haze (0.22), so it reads as soft dust rather than popcorn; the same puffs serve snow
  powder, thud and stomp dust and burnout smoke.

### mud_splat
Walking through mud: wet clods fling off the back of each foot as it peels away: they tumble through an arc, land with
a SPLAT (a flat star of mud with flecks slaps onto the ground round them and spreads), sit flattened and sink away. On a
quick gait the throw is lowered so everything fits one loop. By default the walker is on a strip of wet mud and leaves
muddy prints in it.
- Params: `feet`, `count` 6 (big clods and small flecks), `size` 1, `color` #4a3220, `stay` 0.5, `prints` true,
  `field` true (the mud strip), `scroll`.
- The clods are smooth wet blobs (three blended lumps of flesh with a sheen, mixed sizes) spread in a wide fan behind
  the foot. With prints the clip becomes 2 loops of a 1.1 s walk (the prints' trail).
- Example: `{op:'gesture', kind:'mud_splat', into:'walk'}`; clods only, on your own floor: `{..., prints:false,
  field:false}`.
- Demos: `gx_ground_mud` (defaults), `gx_ground_mud_prints` (prints on a bare floor, `field:false`).
- Review fixes: the clods were glossy faceted pebbles in a tight cluster of 3-4, landed clods stayed round, and mud
  flew off a clean floor. Verdict now: **good** close up (wet blobs, splats, prints in mud); the clods are still small
  at full-body distance.

### splash_step
Every footfall splashes: a crown of water with beaded points jumps up round the foot and slumps, droplets arc out
and fall, two ripple rings spread over a shallow puddle under the walker.
- Params: `feet`, `drops` 7, `size` 1, `color` #8fcfff, `puddle` true, `scroll`.
- Example: `{op:'gesture', kind:'splash_step', into:'walk'}`.
- Demos: `gx_ground_splash`, `gx_ground_splash_dog`. Verdict: **good** (the crown is the star; the render's grid
  draws through the translucent puddle, a viewer artifact).

### snow_prints
Footprints in a snowfield: pale blue-grey prints in a raised crumbly white lip with a shaded inner wall, a powder puff
at each landing, smooth snow chunks flicked off the toe at lift-off.
- Params: `feet`, `style`, `stay` 2.4, `powder` true, `chunks` 3, `field` true, `scroll`.
- Example: `{op:'gesture', kind:'snow_prints', into:'walk'}`.
- The clip becomes whole loops of the walk so the trail really stays (3 loops of a 1.1 s walk for the default
  `stay`: 4-5 prints in a line at once), and the snowfield is only as long as the trail. The prints are 1.15x the sole
  and 1.25x wider still, and stay on the surface all their life.
- Demos: `gx_ground_snow`, `gx_ground_snow_dog`.
- Review fixes: the prints were narrow saturated blue dashes that sank into the field as they aged (so only 2-3 were
  ever seen), there was no visible rim, the grid drew over the field, and the chunks were too small to find. Verdict
  now: **good** (a line of footprints from a 3/4 view, no grid on the snow; paw prints on the dog).

### thud
For something heavy: every footfall sends a shock ring over the ground, pebbles hop, dust lifts, and the body
shudders from the impact up (the torso drops onto the hips with a spine move, chest, neck, head, arms and tail
jiggle a beat later). `cracks:true` splits the ground under each foot.
- Params: `feet`, `weight` 1, `cracks` false, `pebbles` 4, `color` #8f8270, `scroll`.
- Example: `{op:'gesture', kind:'thud', into:'walk', weight:2, cracks:true}`.
- Demos: `gx_ground_thud`, `gx_ground_thud_giant`, `gx_ground_thud_dog`. Verdict: **good**. (Fixed: with
  `cracks:true` the crack star used to sit 1.8 m behind the walker for the whole loop, because its ride had no start
  beat; it now appears under the landing foot and rides away with the ground.)

### grass_step
A meadow: a strip of grass tufts (some with little flowers) on green ground. The tufts round each footfall are trodden
flat, bent away from the foot, as it lands, and spring back up with a wobble after it lifts; the rest sway gently.
Every tuft crosses the strip once a loop at full height: it appears at the far front edge, rides back with the
ground (in place) or stands still while a travelling walker passes it, and goes at the back edge, so nothing sprouts
next to the feet any more.
- Params: `feet`, `tufts` 4 (trodden ones per footfall), `meadow` 30 (filler tufts, kept out of the feet's lanes),
  `height` (9% of the model), `color` #5a9e3a, `flowers` true, `field` true (green ground), `scroll`.
- Example: `{op:'gesture', kind:'grass_step', into:'walk', color:'#c9b45a'}`.
- Demos: `gx_ground_grass`, `gx_ground_grass_dog`, `gx_ground_grass_ik` (travelling). Verdict: **good** (the viewer's
  grid draws over the green strip).

### sink
Deep mud: the walker settles into it with each planted foot (the hips drop with the deepest planted foot, so the
knees stay as bent as in the walk), a rolled lip of mud bulges up round the foot, is sucked up as it pulls out and
slumps; a strand of mud is pulled up from the hole to the sole and snaps; dark pits in lumpy lips are left behind. On
IK legs each target also follows its own foot's depth, kept inside the leg's reach. The mud is one dark wet solid
whose surface stands a little above the floor (the feet are always a little in it) and reaches under it, so a sunk
foot is never seen hanging under the mud; its edge slopes down to the floor, and darker wet patches ride across it
with the ground.
- Params: `feet`, `depth` (3% of the model), `color` #4a3522, `mud` true, `strand` true, `scroll`.
- The strand hangs from the part of the sole that is highest while the foot pulls away (the heel on a heel-up walk
  that drags its toes) and leaves from the middle of the lip.
- Example: `{op:'gesture', kind:'sink', into:'walk'}`.
- Demos: `gx_ground_sink`, `gx_ground_sink_dog`, `gx_ground_sink_ik`.
- Review fixes: the holes were shoe prints with tread lines that showed the grid (drain grates, portholes); the mud
  was a flat tan slab with a raised edge (a board); the strand ran from the dragging toe, a smear along the mud.
  Verdict now: **good** close up (mud, holes, a strand pulled up 8-12 cm to the heel); from full-body distance the
  sinking and the strand are small, as before.

### skid (one-shot, no walk needed)
A skid to a stop: the rig comes in fast, the brakes lock (hinge wheels roll, then stop dead with a shudder; or the
feet plant), it slides to a stop over black skid marks (dirt gouges with a ridge for feet) that stay on the ground,
smoke or dust is left along the slide, the body pitches forward at the stop, rocks back and settles. On two feet the
hips drop into a brace (the knees bend by a two-bone solve so the soles stay on the ground), the body leans back with
arms out, then is flung forward. On four paws all four slide, nothing that carries a paw moves, and the head, neck and
tail act it out.
- Params: `contacts` (default: hinge bones named wheel/tyre/tire, else the feet on the floor), `distance`, `lean` 1,
  `smoke` true, `travel` true (false: on the spot, the ground slides out from under it), `color`, `heading` [0,0,1].
  Default 2.4 s, loop false (loop:true is refused: use burnout for a looping wheelspin).
- The timeline fits the clip: the slide and the settle shrink to fit (`speed:2`, `into` a 1 s clip), and a clip
  too short for any skid gets `skid: needs at least ... s; give duration: 1.2 or a lower speed`.
- Example: `{op:'gesture', kind:'skid'}`.
- Demos: `gx_ground_skid` (go-kart), `gx_ground_skid_feet`, `gx_ground_skid_dog`. Verdict: **good**.

### stomp (one-shot, no walk needed)
A big angry STOMP: the knee winds up high (the body leans back, arms lift), hangs, then the foot slams down: the
ground cracks, a shock ring and a ring of dust burst out, pebbles hop, the body shudders and settles. FK legs, or the
leg's IK target when it has one. On a quadruped the other three paws stay planted: the spine and front legs keep
still (they carry planted paws), the hind leg lifts less, and the head goes up for the wind-up and down with the slam,
the tail flicks up.
- Params: `foot` (default foot.R), `weight` 1, `cracks` true, `color`. Default 1.8 s, loop false.
- Example: `{op:'gesture', kind:'stomp', weight:2}`.
- Demos: `gx_ground_stomp`, `gx_ground_stomp_giant`, `gx_ground_stomp_fast` (speed 2: starts clean),
  `gx_ground_stomp_dog`. Verdict: **good** (the dog's ring and dust are small: its paw is small).

### burnout (loops, no walk needed)
Wheels stuck and spinning: the driven (rear) wheels spin flat out (whole turns per loop), a rooster tail of dirt or
mud sprays up and out behind them, tyre smoke billows, the body squats back and shakes with the engine.
- Params: `wheels` (default: the rear hinge wheels by the heading), `color` #5a4128, `rate` 1, `smoke` true,
  `heading` [0,0,1].
- The squat and the shake are keyed on the bake frames (two engine rates, whole cycles per loop), and every wheel the
  body carries is moved back by the body's own motion, so all four tyres stay on the floor (within 5 mm: the roll
  tips a tyre's edge a hair) while the nose lifts 1.5-5 cm. The spray is about 80 streaks a loop (each drawn out
  along its flight), thrown high and close behind the wheels.
- Example: `{op:'gesture', kind:'burnout', color:'#3b2a1a', rate:1.5}`.
- Demos: `gx_ground_burnout`, `gx_ground_burnout_mud`. Sized by the wheel radius, not the rig height.
- Review fixes: the squat tipped the whole kart, lifting the front tyres 3-4 cm and pushing the rear ones into the
  floor; the rooster tail was a sparse scatter of tiny specks (gnats). Verdict now: **good**.

### tyre_tracks (loops, no walk needed)
Wheels rolling along leave a continuous chevron tread trail in mud, sand, snow or dirt. The wheels roll a whole number
of turns per loop (or keep the roll of `into`, whose speed is read from the wheels), one track per wheel lane is laid
in blocks under the rearmost wheel of the lane, and the blocks slide away behind at the ground speed, tiling the trail
without gaps, then fade into the distance. A strip of that ground lies under the vehicle; the body rumbles a little.
- Params: `wheels` (default every hinge wheel), `ground` mud|sand|snow|dirt, `velocity` m/s (default from the clip,
  else about 9 wheel radii per second; `speed` stays the tempo, as for every gesture), `field` true, `heading`.
- Example: `{op:'gesture', kind:'tyre_tracks'}`, `{..., ground:'snow', velocity:2.5}`.
- Demos: `gx_ground_tracks`, `gx_ground_tracks_snow`. Verdict: **good** (crisp tread chevrons in mud close up).

### leaf_kick
Walking through fallen leaves: a carpet of autumn leaves (pointed outlines with a midrib, five colours) on dark earth
crosses the strip like the meadow, and each foot kicks a few up as its toe scoops forward through them (the lowest
point of its swing; just after lift-off for a walk that steps high): they fly forward and up about 40 cm with a flip,
then flutter down slowly (a slow fall with a sway, the leaf rocking into each swing, the rocking dying away), land flat
and lie as the walker goes on.
- Params: `feet`, `count` 5 (kicked per step), `litter` 70, `colors` (autumn), `size` 1, `field` true, `scroll`.
- Example: `{op:'gesture', kind:'leaf_kick', into:'walk'}`; summer: `{..., colors:['#5c9e31','#7fbf3f']}`.
- Demos: `gx_ground_leaves`, `gx_ground_leaves_dog`.
- Review fixes: the leaves were kicked at lift-off, behind the body, and drifted back with the ground (1-3 cm off the
  toe); the carpet was tiny confetti, and some leaves lay off the strip. Leaves are now ~30% bigger (kicked ones 1.3x
  more), the litter is kept a leaf's length in from the edge. Verdict now: **rough-good**: the kick reads (a spray of
  leaves at knee height between the legs), the fall must fit one loop, so on a quick 1.1 s walk the leaves fall about
  1.9x slower than a stone, not the 4x of a real leaf.

### sticky_step
Something sticky underfoot (slime, gum, tar, honey): each footfall leaves a glossy splat under the part of the sole
that touches the floor, and as the foot lifts, gooey strands stretch from the splat up to the sole (thick at the ends,
thin in the middle, thinning as they stretch), then SNAP and drop back. Gum stretches longest, tar least. Works on any
floor.
- Params: `feet`, `goo` slime|gum|tar|honey, `strands` 3, `color`, `scroll`.
- The strands hang from the part of the sole that rises highest as the foot lifts (the heel on a walk that drags its
  toes), spread round it, and leave from spots spread over the splat.
- Example: `{op:'gesture', kind:'sticky_step', into:'walk', goo:'gum', strands:3}`.
- Demos: `gx_ground_sticky`, `gx_ground_sticky_gum_ik`, `gx_ground_sticky_tar_dog`.
- Review fixes: the splat sat behind the toe (centred between heel and toe of a foot that lands toe-down) and the two
  thin strands ran flat along the floor from the dragging toe. Verdict now: **good** close up (a splat under the
  toes, three thick strands pulled 15-30 cm up to the heel before they snap); at full-body distance the strands are
  thin lines. (The procedural walk now peels the heel up about the ball at push-off, so the strands stretch up from
  the heel instead of running low.)

## Combining

Each layered kind replaces the walk clip with the walk plus its effect, so they stack: `footprints` then
`dust_puff` then `shoe_squash`, all `into:'walk'`, gives a stomping cartoon walk with prints, puffs and squashy shoes.

## Verification

- `node tools/gestures/run.mjs ground`: 197 checks. Every layered kind on the humanoid walk and the dog trot (no
  warnings, every bone ends where it starts, the walk's length or whole loops of it), and into an idle (says it has
  no steps). Measured properties per kind, including the review fixes: thud cracks appear under the landing foot;
  stomp starts and ends clean at speed 1 and 2; the quadruped stomp keeps three paws within 1 cm; skid fits speed 2
  and a 1 s clip, refuses loops and too-short clips, travels with the marks fixed in the world, braces the knees with
  the ankles within 12 mm of the floor height, and keeps four paws down; sink on IK legs bakes exactly with no flips
  between keys; the shoe mode's toe tuck is held; the meadow always has 25+ tufts standing. New kinds: tyre_tracks
  rolls whole turns, slides the track at the ground speed with no gaps, reads the speed from a drive clip;
  leaf_kick flips up, flutters slower than free fall and lands flat; sticky_step strands stretch and snap (gum
  longer than tar). Review fixes (second pass): the default shoes are smooth flesh with laces in their own fine group
  and squash hard (flesh mode: a pad 2x the foot, held through the stance); mud_splat's clods are smooth blobs with a
  splat each, on wet mud with prints; the snowfield is clear of the floor and its prints stay on it (4+ at once);
  sink's mud is one sloped solid, its holes are pits, its strand rises; burnout's wheels stay put (< 1 mm) while the
  body squats, and the spray is dense; leaf_kick's leaves fly 30 cm+ forward of the walker and the litter stays on the
  earth; sticky_step's splat lies under the toes and its strands rise 10 cm+. GLB exact for footprints, shoe_squash
  (morphs and shoes), skid, mud_splat, burnout, sink (IK), grass_step, tyre_tracks, leaf_kick and sticky_step.
- `node tools/glbcheck.mjs gx_ground_<demo>`: all 45 demos are under 1e-4 m on the keys, except the travelling ones
  (`gx_ground_prints_ik`, `gx_ground_grass_ik`) at t = D exactly: the bare travelling gait rig (`gx_ground_base_ik`,
  no gesture) shows the same 0.73 m there (the solve and three.js disagree on which end of the loop t = D is).
- `check` (brief): every demo checked scores the same as its rig alone (`gx_ground_base_walk`, `_base_dog`,
  `_base_ik`, `_base_cart`): 100, or 99 for the kart's unused root bone. (sink's mud body reaches only 18 mm under
  the floor, inside check's 2 cm ground tolerance.)
