# Gesture family: organic

Living, squishy, plant and creature motion: breathing, heartbeats, jelly wobble, a slime hopping, gulps, tails, snakes,
worms, tentacles, fern fiddleheads, plants in the wind (and wilting), flowers blooming, mushrooms puffing spores, blinks,
tongue flicks, a frog's croak and a jellyfish swimming. 19 kinds in `core/gestures/organic.js`. Every kind finds its bones by role or name and needs at most one
param on the rig it is made for; most need none.

```js
{ op: 'gesture', kind: 'squash_hop' }                      // a slime hops (one leaf bone, head at the floor)
{ op: 'gesture', kind: 'breathe', style: 'heavy', into: 'walk' }
{ op: 'gesture', kind: 'heartbeat', show: true, bpm: 110 } // a cartoon heart pounds out of the chest
{ op: 'gesture', kind: 'spore_puff', color: '#b8f070' }    // toxic toadstool
{ op: 'gesture', kind: 'sway', wind: [1, 0, 0.3] }
{ op: 'gesture', kind: 'croak' }                           // a throat sac balloons under the chin
{ op: 'gesture', kind: 'wilt', mode: 'cycle' }             // droops, hangs, perks back up
```

Common params (every kind): `name, into, base, duration, amount, speed, loop, seed` (see AUTHORING.md).

## How the family works

- **Squash and stretch is scale on a leaf bone**, kept near volume-preserving (`sy` down, `sx = sz = 1/sqrt(sy)`).
  Scale is about the bone's HEAD in world-aligned bind axes, so a blob whose bone starts at the floor squashes onto the
  floor, and a mushroom cap whose bone starts at the top of the stem squashes onto the stem. A squishy part therefore
  needs to be a **leaf** bone; the errors say so and list the rig's leaf bones.
- **Hidden effect parts.** Lids, the cartoon heart, spores, the gulp lump and tongues are rigid parts on fx bones that
  are built at 1/K of their size *inside* the flesh. At bind and in every other clip they are invisible specks; the
  gesture's own clip scales them up by K (and moves them out). So adding `blink` does not leave the character with its
  eyes shut in its walk, and `heartbeat show:true` does not leave a heart floating in front of it.
- **fx bones inside flesh are also flagged `control`** (`fxInside`). The engine now never gives skin to fx bones, so
  this is no longer needed; it is harmless and kept (the first blink render, before that engine fix, had a giant
  eyeball).
- **Chains** (tails, snakes, tentacles, stems) are found from a first bone (`tail_1`, `spine_1`, `arm*_1.*`, `stem*`...)
  and followed down the child that best continues the direction (`chainFrom`), or a glob (`"tail_*"`) restricted to the
  matching bones. Waves are periodic wiggles with a phase lag per bone (a travelling wave: offset timing and
  follow-through for free), at whole-loop rates (`fade: 0`), so loops close exactly.
- **Timing.** Looping kinds repeat whole cycles of their own period inside the clip (`cyc`), so `speed`, `duration` and
  `into` keep the choreography. Layered `into` a short clip (a 1.1 s walk), a kind takes the **whole number of loops of
  that clip** nearest its own length (a calm breath gets 3 walk loops, a gulp 2) and says so in a note.
- **Bodies stay out of the floor and legs stay planted.** A LYING torso (a dog, a snake) never pitches its chest to
  breathe or thump: its legs hang off the chest with no IK and would swing, and a long body would lift. Instead a leaf
  bone is made at the centre of the chest flesh (`ribs`, and `belly` / `ribs_2` from the neighbouring torso bones), takes
  that shape over (`edit_shape`), and swells. In every other clip the leaf rides its parent rigidly. Flesh that rests on
  the floor (a snake) swells up from its underside. `peristalsis` lifts the chain's first bone by the hump height there,
  so the body never sinks; a grounded octopus arm draws back sideways for its wind-up and lands without a downward
  overshoot; `slither`'s bend lift is one-sided.
- **One-shots never replace a loop.** A kind that ends away from where it starts (`unfurl`, `bloom` open / close,
  `wilt` / `perk`) layered `into` a looping clip makes a NEW one-shot clip `<into>_<kind>` over it (a note says so), so
  the walk keeps looping instead of popping at the seam. Give `name` to choose the clip.
- **Wrong rig, clear feedback.** `slither` / `peristalsis` throw on an upright spine (a humanoid); `peristalsis` throws
  on a legged body and `slither` warns; `sway` / `wilt` warn when there is no stem and the root chain carries limbs;
  `spore_puff` warns when it falls back to a head. Unknown bone params that have a no-param path say what leaving them
  out does (`jiggle.bone`, `blink.eyes`, `heartbeat.heart`, `tongue_flick.tongue`).
- A timing guard throws a clear internal error if any beat time is ever not a number (two early bugs produced `NaN`
  instant times that the beat compiler accepted; see engine requests).

## Kinds

### squash_hop
A blob hops: squashes down to wind up (anticipation), stretches tall as it springs off, rounds out at the top, stretches
again as it falls, splats flat on landing (1.5x wide) and wobbles back into shape (snap settle + decaying wobble and a
little lean). In place, loops. Rise and fall are `ease out` / `ease in` on a move (an exact parabola), with 0.55 g
"cartoon gravity" for a floatier, readable hop. The time to the top has a 0.14 s floor, so a tiny hop (`height:0.005`,
or a 2 cm slime) still has room for its beats; `amount:0` holds still.
- Params: `bone` (the squishy leaf; default blob / slime / jelly / body / the only bone), `height` (default 0.9 x model
  height x amount), `count` (hops per loop).
- Example: `{op:'gesture', kind:'squash_hop'}`
- Needs: a leaf bone whose head sits at the floor; the rig's root is what moves up.
- Render note (`gx_organic_hop`): **good**. Squash, stretch and splat read clearly in stills.

### jiggle
A bump and a wobble: the body squashes (24%), springs back tall past round and hangs there a moment, squashes again
smaller, and quivers to a stop (a decaying volume-kept scale wobble still ~6-9% half a second in), with a lagging ~7 deg
sway on top (keyed swing by swing); the parent bone takes the bump. A body whose bone starts at the floor (a blob) is
lifted by exactly the dip of its leaning base, so it never sinks into the floor. `count` bumps per loop.
- Params: `bone`, `count` (2), `hz` (5.5).
- Example: `{op:'gesture', kind:'jiggle', count:2}`
- Needs: a leaf belly / blob bone. **On the humanoid template** it adds a leaf `belly` bone under `spine` and gives it
  the `belly` shape (note in the reply). A belly made this way gets 1.5x the squash and a forward bounce (2 cm out, a
  little back, a decaying in/out quiver), so it reads from the side.
- Render note (`gx_organic_jiggle`, `gx_organic_jiggle_human`): **fixed (review 2)**: the quiver frames used to look like
  bind (a 16% squash, 4 deg sway, gone by 0.25 s); now t 0.25 is tall and leaning back, t 0.4 squat and wide, t 0.55
  still visibly squashed. On the humanoid the pot belly bulges out in the side view (modest from the front: the
  template's belly is slim; not re-rendered this round).

### wobble
A jelly idle: three periodic layers on a soft leaf (a slow volume-kept squash, a faster quiver, and a lean whose x and
z are a quarter turn apart so it rolls round). Loops seamlessly.
- Params: `bone`, `hz` (1.6).
- Example: `{op:'gesture', kind:'wobble'}`
- Needs: a soft leaf bone.
- Render note (`gx_organic_wobble`): **good** (motion; a still shows a lean and a squash).

### breathe
In-breath, then a longer, softer out-breath and a rest. `style`: `calm` (3.6 s), `heavy` (1.6 s, 2.6x bigger), `pant`
(0.36 s, shallow; with a jaw the mouth is open the whole loop and a wide pink tongue lolls out of the front of the mouth,
hangs past the chin and flaps with each pant).
- An **upright** torso (humanoid): the chest rises and opens (3.2 deg x style), the spine a little, the shoulders lift a
  beat later (3.2 deg x style), the neck counters so the head stays level, and the **rib cage swells** (calm 6.5%, heavy
  13%, wider and deeper): a leaf `ribs` bone at the centre of the chest flesh takes the middle of that skin by a soft
  `weight_edit` (the chest shape stays on the chest, so check sees no weight leak; moving the shape onto the leaf made
  the shoulders' weight on it a sibling's, and check dropped 100 -> 98). A belly or blob swells too.
- A **lying** torso (quadruped, serpent, frog): the chest does NOT pitch. Its rib cage swells sideways and up (a `ribs`
  leaf made from the chest flesh), the belly a beat behind (a `belly` leaf from the spine's flesh); a snake's forebody
  swells over three segments. Heavy and pant add a small head bob at the neck. The paws and the tail do not move.
- Params: `style`, `chest`, `belly`.
- Example: `{op:'gesture', kind:'breathe', style:'heavy', into:'walk'}`
- Needs: a chest (chest / spine_3 / torso / spine / body) or a soft leaf body; a lying chest needs flesh to swell.
- Render note (`gx_organic_breathe`, `gx_organic_breathe_quad`, `gx_organic_pant`, `gx_organic_breathe_walk`): **fixed
  (review 2)**: heavy now shows the chest filling out, the shoulders heaving and the neck shortening framed on the
  torso; calm shows the chest pushing forward and the shoulder rising in an A/B with rest (still calm: subtle by
  design). Check stays 100 (= the bare humanoid) on breathe and breathe_walk. **The quadruped's barrel swells with all four feet planted (fixed)**; the pant tongue
  comes out of the front of the muzzle and hangs below the chin (fixed: it used to poke out of the top of the snout). The
  tongue is a hull, so it is slightly faceted.

### heartbeat
Lub-DUB, rest, lub-DUB: two quick thumps of the chest (the second bigger), snap settle. A leaf `heart` bone, if the rig
has one, pumps. `show:true` adds a glossy cartoon heart (two lobes and a point) that pumps (up to 1.35x) and pounds
outward on each DUB. It is placed just past the flesh (found by marching out of the shapes): out of the front of an
upright chest (+Z), out of the right flank (-X, facing the right and 3/4 views) of a lying one. A lying chest thumps by
swelling a `ribs` leaf, so the legs do not swing.
- Params: `bpm` (80), `show` (false), `chest`, `heart`, `size` (9% of height), `color`.
- Example: `{op:'gesture', kind:'heartbeat', show:true, bpm:110}`
- Needs: any body bone (chest / spine / the root).
- Render note (`gx_organic_heartbeat`, `gx_organic_heartbeat_quad`): **good** on both (the quadruped's heart used to sit
  inside its body).

### blink
Quick lid-down (0.07 s), a hair of a hold, slower lid-up (0.13 s), at uneven gaps; with `count >= 2` the last is a
double blink. `speed` makes the blinks come more often; the blink itself keeps its real-time length (it only shortens,
to at most half, when the cycles get too short to hold a double blink). Uses, in order: a blink morph (`blink`,
`eyesClosed`, or `blink.L` + `blink.R`); leaf eye bones (squashed shut); or **eyelids it adds** over the eye shapes: a
skin-coloured cap per eye (30 segments) that grows down from the brow, covering pupils too. On a soft leaf body (a blob)
the lids are world fx bones that ride the body (`carry`), so the body stays a leaf and can still squash.
- Params: `count` (2), `eyes`, `morph`.
- Example: `{op:'gesture', kind:'blink'}`
- Needs: eyes (morph, eye bones or eye shapes with ids like `eye.L`).
- Render note (`gx_organic_blink`, `gx_organic_blink_blob`): **good**; the half-closed blob reads as a sleepy lid.

### tail_swish
A wave from the root to the tip (each bone a beat behind), with an up/down layer at twice the rate so the tip draws a
figure-eight (about 4 cm of vertical travel on the quadruped). `style`: `swish` (lazy cat, 2.4 s), `wag` (fast,
root-driven, held a little up, the hips wag too), `lash` (angry: 1.6x the swish amplitude, held high, a third harmonic
for the snap at each end).
- Params: `tail` (first bone or glob), `style`.
- Example: `{op:'gesture', kind:'tail_swish', style:'wag'}`
- Needs: a tail chain (`tail_1`, `tail`, `*tail*`).
- Render note (`gx_organic_tail_swish`, clips tail_swish / wag / lash): **good**; the lash is held high and curls.

### slither
An S-wave from the head down the body (lag = 360 deg x `waves` / bones; per-bone swing sized so the heading swings ~35
deg), the tail swings widest, the head counter-turns to stay pointed ahead, and the bends lift a touch: every other bone
rises straight up (a move along Y, which commutes with the yaw wave) and the next cancels it, one-sided, so the belly
never dips into the floor. In place, loops.
- Params: `chain`, `waves` (1.2), `hz` (0.8).
- Example: `{op:'gesture', kind:'slither'}`
- Needs: a lying chain of 3+ bones (the serpent template's `spine_1..n`). An upright spine throws; a chain with legs
  warns (a lizard: the legs swing with the wave).
- Render note (`gx_organic_slither`): **good** from the top.

### peristalsis
A worm crawl: a hump rises at the tail, rolls forward and sets down at the head (each bone's world angle follows a
travelling cosine bump, keyed densely and solved per frame, with `asin` so every joint lands exactly at the hump
height), so the tail draws in as the hump passes; the head stays level and lifts to probe as the wave reaches the front.
The chain's first bone is lifted by the hump height there, so **the body never sinks into the floor** (it did: the whole
worm went under every cycle). A big hump widens so its slope stays below 0.8. In place, loops.
- Params: `chain`, `every` (1.6 s), `height` (9% of body length).
- Example: `{op:'gesture', kind:'peristalsis'}`
- Needs: a lying, legless chain of 4+ bones, head end first (errors otherwise).
- Render note (`gx_organic_peristalsis`, a pink earthworm with bands and a saddle): **good**; on the floor all loop.

### tentacle_curl
After a little wind-up, a curl rolls from the root to the tip until each arm is a spiral, holds with a writhe, then
unrolls root first with a springy settle. Several arms ripple one after another. On a body **standing on its arms** (6+
arms lying on the floor, the octopus template) it curls every other arm **round each side, starting behind the front
arms**: the arms nearest the face (found from the eye shapes, else +Z) stay planted, so a raised arm never crosses the
face, and the choice is left/right symmetric (`chains:"arm*"` curls them all). A grounded arm curls up and over in one
smooth arc at ~25 deg a joint (tighter toward the tip, 0.85-1.15x), so its tip ends above its own root region, short of
the mantle; its wind-up draws back sideways along the floor, and it lands with an upward bounce instead of an overshoot
into the floor. `dir:'down'` on a grounded arm lifts it from the root and curls the tip under, away from the body (an S;
it unrolls tip first so the curled tip never swings into the floor). Free arms (hanging, a tail) curl 42 deg per bone
(300 max), evenly on short arms.
- Params: `chains` (default every `arm*_1.*` / `tentacle*_1` / tail chain), `curl` (default 300 on free arms, 25 per
  bone on grounded ones), `dir` (up / down; default up).
- Example: `{op:'gesture', kind:'tentacle_curl', chains:['arm1_1.L','arm1_1.R']}`
- Needs: one or more chains.
- Render note (`gx_organic_tentacle_curl`, tentacled template): **fixed (review 2)**: at full curl the arms were
  polygonal hooks (42-50 deg a joint) whose tips pressed into the mantle top, and one crossed the face. Now the 2nd and
  4th arm pairs rise in smooth arcs round the mantle (sharpest joint < 35 deg, tips > 1.15 mantle radii out), the front
  pair and the 3rd pair stay planted, and the face is clear. With 6-bone arms it is an arc, not a tight spiral.

### unfurl
A wound thing unrolls: starts as a spiral (tightest at the tip, the base nearly upright), trembles, then unrolls from
the root to the tip, each bone overshooting a hair, and settles straight. One-shot; `into` a loop it makes
`<into>_unfurl` instead of replacing the loop.
- Params: `chains` (default frond* / fern* / stem* / arm* / tail), `curl` (420 deg), `dir` (down = fiddlehead).
- Example: `{op:'gesture', kind:'unfurl', chains:['frond_1']}`
- Needs: a chain; more bones = a smoother spiral (the demo fern has 12).
- Render note (`gx_organic_unfurl`): **good**; reads as a fern fiddlehead.

### sway
A plant in the wind: a small steady lean downwind, three whole-loop waves (slow, medium, quick) running up each stem
with a phase lag, a smaller cross-wind sway, leaves fluttering on their own rates, and one gust per loop that bends it
further and springs back past upright (snap). Several stems are offset.
- Params: `stems`, `leaves`, `wind` ([1,0,0]), `gust` (true).
- Example: `{op:'gesture', kind:'sway', wind:[1,0,0.3]}`
- Needs: stems (stem* / stalk* / trunk* / frond*, else the chain up from the root); leaves found by name (leaf / petal /
  frond / blade / needle).
- Render note (`gx_organic_sway` flower, `gx_organic_fern_sway`): **good**.

### bloom
`open` (default, one-shot): a closed bud (each petal turned toward the flower axis, worked out from the modelled-open
petals), the bud trembles, then the petals open every-other-one first, each a little past open (snap) and settling;
the flower head lifts and the stamen pops. `close` folds it shut; `cycle` loops open / hold / close.
- Params: `petals` (default `petal*`), `mode`.
- Example: `{op:'gesture', kind:'bloom'}`
- Needs: 2+ petal bones, modelled open; their common parent is the flower head.
- Render note (`gx_organic_bloom`): **good**; the bud, the staggered opening and the open flower all read.

### spore_puff
The cap squashes slowly (wind-up), then POOF: it springs up, a dusty cloud of spores (default 56 small motes, 5% of the
cap radius each, 0.6-1.4x) bursts out of the top over a quarter second (golden-angle spread, from a low ring to
straight up), billows out for half a second, then drifts up and spreads with turbulence, each mote thinning out at its
own time, so the cloud keeps changing (t 1.4 is higher, wider and sparser than t 0.95); the cap wobbles and the stem
rocks. Loops.
- Params: `cap`, `count` (56, max 120), `every` (2.6 s, min 1.2: shorter used to crash inside beat_clip), `color`,
  `size`.
- Example: `{op:'gesture', kind:'spore_puff', color:'#b8f070'}`
- Needs: a leaf cap bone (cap / *cap* / a leaf head; the head fallback warns).
- Render note (`gx_organic_spore_puff`, a toadstool with a face): **fixed (review 2)**: the spores were 18 faceted balls an
  eighth of the cap wide (tennis balls, grapes) and the cloud held still from 1.0 to 1.4 s; now a dust of motes that
  rises and thins. Rig fixes: the cap's white spots now sit on its surface (several were buried too deep to paint) with
  a crisp edge, and the mouth is a small dark shape in the face group (painted on the stem it smeared into a pink
  wedge: the stem's simplified mesh is long vertical slivers). Check 94 = the bare toadstool.

### gulp
The head tips back (24 deg) and the jaw opens wide and quick, snaps shut (GULP), and a flesh-coloured lump slides down
the throat (an upright neck: a bulge at the front, like an Adam's apple; a lying body: a lump all round, a snake's egg),
the neck rippling as it passes; the head **stays tipped up** (11 deg) and the neck stretched while it swallows, the lump
sinks into the body and the chest settles. A thick neck under a small head (a bird: neck radius > 0.75 x the head's)
swallows a bigger lump (1.0 x the neck radius, standing ~1 cm+ out of its front) with a 30 deg beak-open. The lump is a
64-segment sphere. One-shot.
- Params: `chain` (default the neck bones under the head; a snake: 60% of its body), `size`, `color`.
- Example: `{op:'gesture', kind:'gulp'}`
- Needs: a head with a neck (or body chain) under it.
- Render note (`gx_organic_gulp` bird, `gx_organic_gulp_human`, `gx_organic_gulp_snake`): **fixed (review 2)** on the
  bird: the lump was a tiny bump and the tip-back did not show; now a round lump stands out of the front of the neck
  with the head tipped up. The bird's beak is jagged **at bind too** (the template's small beak cone at the default voxel
  size), not from the gulp. The human's Adam's-apple lump is smoother (64 segments) but still faceted up close; the snake
  was already good.

### tongue_flick
A forked tongue darts out, flickers up and down (13 Hz), snaps back, twice, then a pause; the head lifts to taste. Uses a
leaf tongue bone if the rig has one (slides it out along itself), else adds a forked tongue (hidden in the mouth between
flicks) at the MOUTH: between the jaws of a lying head (from inside the muzzle tip, along the jaw), or low on the face of
an upright head (the face direction comes from the eye shapes, the lips from marching out of the head flesh), 40% of the
head length long there (a blep). It used to fire out of the top of a humanoid's skull.
- Params: `tongue`, `count` (2), `color`, `length`.
- Example: `{op:'gesture', kind:'tongue_flick'}`
- Needs: a head (and a jaw, if any, to open a touch).
- Render note (`gx_organic_tongue_flick`, `gx_organic_tongue_human`): **good**; thin, so at full-body framing it is a red
  flick rather than a visible fork.

### croak
A frog croaks: it draws a breath (the chin lifts), the throat sac balloons out under the chin (ease out, a snap past
full), buzzes while it holds (a 21 Hz scale quiver) with the body shivering, and snaps flat; twice per loop, every
other one bigger. The sac is added: a 96-segment sphere on a hidden fx bone hung at the throat skin under the CHIN
(head@0.62, found by marching out of the head flesh: down and a little forward under a lying head, forward and down
under an upright one), in a paler version of the throat colour, scaled [1.15, 0.85, 1] (wider than tall) so it reads as
a balloon. By default it is about two thirds of the head's width at its fullest and is shrunk if its bottom would come
within 12% of the head radius of the floor. Loops.
- Params: `count` (2), `size` (0.5 x head flesh radius), `color`.
- Example: `{op:'gesture', kind:'croak'}`
- Needs: a head. Works on the frog demo, the quadruped, the humanoid (a bullfrog impression).
- Render note (`gx_organic_croak`, a little sitting frog): **fixed (review 2)**: the sac was wider than the head, hung to
  the floor and swallowed the front arms (0.85 x head radius, under the back of the head), with visible facets; now a
  smooth balloon under the chin, in front of and between the arms, clear of the floor. Rig fixes: the pupils show (the
  default 2 cm smooth union swallowed the 1 cm pupils: eyes and pupils now blend 0.002, and the eyes group meshes at
  1.2 mm) and a wide mouth line runs cheek to cheek (crisp paint). Check 83 = the bare frog.

### wilt
A plant wilts: one last little lift back, then the top gives way and the stem sags over joint by joint (more at the
top, ease in: gravity takes it), the flower head hangs, petals sag half shut toward the flower's axis and leaves droop,
and it bobs to a stop. `perk` starts wilted, sags a touch more (wind-up), then springs up root first, each joint
overshooting a hair, with a happy little shake. `cycle` wilts, hangs swaying sadly, and perks up (loops).
- Params: `mode` (wilt / perk / cycle), `stems`, `side` (which way it sags; default the way it leans, else +Z),
  `droop` (105 deg in total).
- Example: `{op:'gesture', kind:'wilt', mode:'cycle'}`
- Needs: a stem chain (stem* / stalk* / trunk* / frond*, else the chain from the root). One-shots into a loop make
  `<into>_wilt`.
- Render note (`gx_organic_wilt` flower, `gx_organic_wilt_fern`): **good**; the hanging flower reads as sad. The demo
  flower's stem has only 4 bones, so its bend shows joints.

### jellyfish_pulse
A jellyfish swims: the bell squeezes tall and narrow (volume kept), jetting the body up (ease out), relaxes wide past
round (snap) and settles while it coasts and sinks back; the tentacles trail in a wave from root to tip, swinging out
after the jet (follow-through) and drifting. Loops in place.
- Params: `bell` (leaf; default bell / *bell* / dome / cap / blob / jelly / body), `tentacles` (default every chain
  hanging off the bell's parent), `every` (1.5 s), `rise` (10% of height).
- Example: `{op:'gesture', kind:'jellyfish_pulse'}`
- Needs: a LEAF bell bone (its head at the rim) with the tentacles hanging from its parent; keep the parent out of the
  bell flesh, or it shares the bell's skin and the squeeze is muted (the demo's first version did this).
- Render note (`gx_organic_jellyfish_pulse`): **good**; squeeze vs relax reads clearly and the tentacles splay.

## Demo rigs (tools/gestures/demos/organic.mjs)

`blobRig()` (a one-bone slime with googly eyes in their own group), `wormRig()` (serpent template, pink, banded, with a
saddle), `fernRig()` (a 12-bone frond with leaflets in a pot), `flowerRig()` (a 4-bone stem, two leaves, six loft petals
modelled open, a stamen, a pot), `mushroomRig()` (a toadstool with a face: eight white spots centred on the cap
surface, a dark mouth shape in the face group, mesh detail 3 mm), `frogRig()` (a sitting frog: body, a wide jawless
head, bulging eyes with crisp pupils in a 1.2 mm eyes group, a cheek-to-cheek mouth line, folded legs), `jellyfishRig()` (a root under a hollow leaf bell, eight 6-bone tentacles and
four oral arms), plus the humanoid, quadruped, serpent, tentacled and bird templates. `node
tools/gestures/demos/organic.mjs` writes 42 docs `models/gx_organic_*.rig.json`, including the bare rigs (`blob`,
`human`, `quad`, `snake`, `worm`, `octopus`, `fern`, `flower`, `mushroom`, `bird`, `frog`, `jellyfish`) as check
baselines. Every gesture demo's `check` score equals its bare rig's (quad 100 for breathe_quad, pant and
heartbeat_quad; frog 83 = croak; jellyfish 92 = jellyfish_pulse; the rest as before: blob, human, snake, worm,
octopus, fern 100, flower 99, mushroom 94, bird 99). The frog's and jellyfish's own scores come from the rigs (legs
buried in the frog's body, the jellyfish's bell bend test), not from the gestures.

## Testing

`node tools/gestures/run.mjs organic`: 376 checks, about 35 s (with `engine`: 402). Every kind runs with no params and with its example on
its home rig, with no warnings, no NaN times, and loops closed (position, rotation and scale at 0 and D); and again at
speed 2, amount 0.4 and 2, and duration 1.3. Measured per kind, as before (hop, jiggle, wobble, breathe, heartbeat,
blink, tails, slither, peristalsis, tentacles, unfurl, sway, bloom, spores, gulp, tongue), plus the review fixes:
- peristalsis on the worm and the serpent at amount 2: no spine bone below its rest height (< 1 mm);
- slither: no bone dips (< 3 mm) and the bends lift (> 4 mm);
- breathe calm / heavy / pant on the quadruped: the ribs swell and all four paws stay within 5 mm (they are exact);
  the serpent's tail does not move; the pant tongue root is under the head line and hangs 3 cm+ below the jaw tip;
- heartbeat on the quadruped: the heart is outside the flank and the paws do not move;
- tongue_flick on the humanoid: the tip is in front of the face and below the eyes, never out of the crown;
- tentacle_curl on the octopus: no arm below its rest height, four arms stay planted, `chains:"arm*"` curls all;
- spore_puff every 1.2 / 1.5 clean, 0.8 a param error; squash_hop amount 0, height 0.005 / 0.01 clean (amount 0 still);
- unfurl / bloom into a loop make a new one-shot clip and leave the loop looping;
- jiggle on the humanoid: the made belly bounces out 1.5 cm+ and squashes below 0.8;
- tail_swish: lash 1.3x+ wider and held 10 cm+ higher than swish; the tip travels 3 cm+ up/down;
- blink at speed 2 keeps its shut time; errors name globs that matched nothing and say when a param can be left out;
- croak: two puffs, hidden at the seam, under the chin above the floor, under the chin on a humanoid;
- wilt: the flower head sags below 0.4 m, a lift before it gives way, leaves droop, one-shot ends wilted, perk ends
  upright, works on the fern, vertical side errors;
- jellyfish_pulse: lifts 5 cm+, squeezes tall (> 1.15) and relaxes wide, tentacle tips swing out after the jet.

Review 2 (stills that read):
- jiggle: the quiver is > 5% at 0.45-0.65 s and the lean > 5 deg; the leaning blob's base never sinks below where it
  would sit upright (< 3 mm);
- breathe (humanoid): one `ribs` leaf under the chest, the chest shape stays on the chest, a weight edit gives the leaf
  its skin; the ribs swell calm > 5%, heavy > 10%;
- tentacle_curl (octopus): the front and 3rd arm pairs stay planted, the 2nd and 4th curl; no joint bends more than 35
  deg at full curl; curled tips stay > 1.15 mantle radii from its centre; `dir:'down'` is clean, closes, no arm dips;
- spore_puff: 50+ motes, each < 8% of the cap radius; from 0.95 to 1.4 s the cloud rises 3 cm+, spreads and thins;
- gulp (bird): the lump radius > 22 mm (64 segments) and stands 1 cm+ out of the neck; the head tips back > 20 deg and is
  still up > 8 deg at 1.0 s;
- croak (frog): at its fullest the sac is < 75% of the head's width, its bottom above the floor, 96 segments.
`t.glbExact` for squash_hop, heartbeat, blink, spore_puff, gulp and croak; slither and jellyfish_pulse are checked with
exact positions and rotations within 0.25 deg (float32 quaternions near identity on long chains read about 0.12 deg
with no child moving: their positions match to 3e-7 m). `node tools/glbcheck.mjs` on all 42 demos: worst baked bone
error 5.5e-6 m (blink).

## Known limits

- `breathe` / `heartbeat` on a lying body make leaf bones (`ribs`, `belly`, `ribs_2`) and move the flesh shapes onto
  them. That changes heat weights a little: on the frog, whose legs start inside the body, a `breathe` made the legs
  drag more body skin (check 83 -> 76), so the croak demo leaves breathe out. On the quadruped and serpent check is
  unchanged (100).
- `breathe calm` is subtle in stills (by design, though it now swells the rib cage 6.5%); the humanoid jiggle is
  modest from the front.
- Spores, lids, the heart, the lump, the pant tongue and the croak sac are rigid solids, and rigid solids are
  **flat-shaded** (the build hands each triangle its own vertices, so vertexNormals cannot smooth them; see engine
  request 8). The gulp lump (64 segments) and the croak sac (96) hide most of it; up close the facets still show.
- The bird template's beak is jagged at bind (a small cone at the default voxel size); gulp's open beak shows it.
- `slither`, `peristalsis`, `squash_hop` and `jellyfish_pulse` are in place (they move the root, no root-motion channel).
- With 6-bone arms, `tentacle_curl` makes smooth arcs round the mantle rather than tight spirals (a spiral needs more
  bones: at ~25 deg a joint the joints barely show; at 42+ they read as elbows); the wilt of a 4-bone stem shows its
  joints.
- The blob `wobble` lean (3.5 deg about the blob's base point) still dips the base edge into the floor at the extreme of
  the lean (soft, so it reads as squish; not fixed). `jiggle` lifts the blob by the dip instead (fixed).

## Engine requests

1. ~~Heat weights should skip fx bones~~ (done in the engine; `fxInside` still flags them control, harmlessly).
2. ~~beat_clip should reject a non-finite instant time~~ (done in the engine).
3. **Hidden-at-bind effect parts.** DONE for air and fluid effects (Dec 13: gesture `rest`, bone `hideAtRest`); organic
   kinds still build at 1/K size. The note was: fx parts are visible at bind and in every clip that does not key them (a drip's
   drop hangs at the spout in the walk). Proposal: an fx bone option `hidden: true` that exports the bone with scale 0 in
   the bind pose/rest and lets clips that key it scale it up, so families need not build parts at 1/K size.
4. **Non-uniform morph scale on spheres.** `add_morph` `scale: [1, 0.1, 1]` on a sphere shape uses only the first
   component (spheres have one radius), so a morph cannot squash a sphere eye shut. Proposal: let a morph edit set
   `kind: 'ellipsoid'` (or convert a sphere to an ellipsoid when scaled non-uniformly).
5. **Scale a bone's own skin without its children.** Swelling a rib cage or a throat needs scale on a leaf, so this
   family makes leaf bones (`ribs`, `belly`) and moves flesh shapes onto them, which shifts heat weights on some rigs
   (the frog). Proposal: a beat channel `swell: s | [sx,sy,sz]` on ANY bone that scales only the vertices weighted to
   that bone about its head (children unaffected), exported as a tiny helper leaf at GLB time.
6. ~~Let a kind set the reply's duration~~ (done in the engine: the reply's duration is the real clip length).
7. **Kind names across families.** `shake_off` (fluids) and `shiver` (acting) exist; this family nearly added a third
   wet-dog shake. Proposal: `guide {ops:['gesture']}` already lists them; a `test.mjs` check that fails on near-duplicate
   summaries (or a short registry of reserved words in AUTHORING.md) would stop parallel authors colliding.
8. **Smooth normals on round rigid solids.** A solid's mesh comes from Manifold with every triangle's vertices split
   (a 40-segment sphere: 800 triangles, 2400 vertices), so `vertexNormals` in core/build.js yields flat normals (7 deg
   facets on a sphere) and every glossy effect part (croak sac, gulp lump, heart, spores) looks low-poly however many
   segments it has. Proposal: in the solids loop of `build`, weld vertices by position before `vertexNormals`, with an
   angle threshold (e.g. 40 deg) so boxes keep hard edges.
9. **Check's weight-leak test and split leaves.** `leakTest` (core/check.js) treats only parent/child as related, so
   moving a shape from a bone onto a new LEAF child (to scale that flesh on its own) turns the siblings' existing,
   unchanged weight on it into a "leak" (breathe's first rib-cage try: humanoid 100 -> 98, shoulder.L/R on 'ribs').
   Workaround here: the leaf takes the skin by `weight_edit` and the shape stays put. Proposal: treat bones that share a
   parent as related when one of them is a leaf.
