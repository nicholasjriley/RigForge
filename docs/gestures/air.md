# Gesture family: air

Smoke, steam, fire, sparks, cartoon symbols and other things in the air: 20 kinds in `core/gestures/air.js`.
Tests: `node tools/gestures/run.mjs air` (255 checks, about 40 s). Demos: `node tools/gestures/demos/air.mjs [filter]`
writes `models/gx_air_*.rig.json` (render them with the rig-forge `render` tool; the clip is the kind name unless the
demo says `into`/`name`). `node tools/gestures/demos/air.mjs base` writes the demo rigs WITHOUT any gesture
(`gx_air_base_*`) to compare `check` scores against. The demo file exports its rigs (`cottage`, `campfire`, `candle`,
`steamPipe`, `grinder`, `anvil`, `tractor`, `smoker`, `wizard`, `teslaCoils`, `flagpole`, `tree`, `stinkySock`,
`attic`, `rocket`, `jetpacker`, `torchWalker`, `capeWalker`) and the `DEMOS` table for the tests.

| kind | one line | needs from the rig | status |
|---|---|---|---|
| smoke | chimney smoke: sooty puffs rise, swell, bend downwind, pale away | a chimney / stack / flue / pipe bone (or `from`) | good |
| flame | flickering stacked flame with tongues and licks; calm = candle; upright on a carried torch | a fire / torch / candle / wick / logs bone (or `at`) | good |
| embers | glowing chips float up, flicker, tumble, burn out | a fire / torch / brazier bone (or `from`) | good |
| campfire | flame + embers + smoke + glowing ember bed in one word | a fire / campfire / logs bone (or `at`) | good |
| steam | a hiss cone on the nozzle that billows into soft clouds; wisps trail up between blasts (hiss / steady / whoosh) | a vent / valve / nozzle / spout / pipe bone (or `from`) | good (reworked) |
| sparks | ballistic streaks that bounce once and die (stream / burst / crackle) | a grinder / anvil / blade / sword / fuse bone (or `from`) | good |
| exhaust | rhythmic chuffs from a tailpipe, pipe kick, optional backfire | an exhaust / tailpipe / pipe / stack bone (or `from`) | good |
| smoke_ring | soft lumpy rings pop out, glide, widen, wobble, fade; steer clear of a pipe in the mouth | a mouth / pipe / chimney bone (or `from`) | good (reworked) |
| sparkle | magic glints orbit and twinkle, shedding fairy dust; sized to read at full-body framing | a wand / staff / orb / gem bone (or `at`) | good (reworked) |
| confetti | a burst that flutters down round the body and lands flat (one-shot) | nothing (popper bone, else above the head, else the ground) | good |
| electric_arc | a jagged re-jittering arc with forks and glowing contacts | two electrode / terminal bones, or two raised hands, or one point (strikes the floor) | good |
| dust_motes | specks drift and twinkle; beam adds a light shaft | nothing | good |
| fireflies | glowing bugs wander in loops and blink, staying out of solid things | nothing | good (reworked; no night scene) |
| flag | a travelling wave down a cloth chain; builds a flag on a pole; a hanging chain billows like a cape | a flag_* / banner_* / cape_* chain, or a pole / mast / staff bone | good (cape good; limp rough) |
| falling_leaves | leaves shiver loose, swing down like pendulums, land flat (petals, snow) | a canopy / tree / branch bone (or `from`) | good |
| stink | corkscrew stink lines, faint fumes, buzzing flies | a sock / cheese / bin / trash bone, else behind the hips | good |
| **thruster** | a rocket / jet / ion engine flame along any bone, flickering, surging or igniting | a thruster / engine / nozzle / jet / rocket bone (or `from`) | good (new) |
| **poof** | a cartoon cloud burst that hides a body, then breaks up (teleport, vanish) | nothing | good (new) |
| **breath_fog** | cold breath puffs on each exhale, turning with the head | a mouth / nose / snout / jaw bone, else the front of the head | good (new) |
| **symbols** | cartoon zzz / hearts / notes / anger / ? / dizzy stars from a head | a head bone (or `at`) | good (new) |

## How the family works

- **Particles are lanes of fx bones.** Each particle is a CARRIER fx bone (world space, so smoke trails behind a
  moving emitter), a RISER under it, and LEAVES under that which carry the parts. The carrier and riser split one
  path into two eases: carrier `by` linear + riser/leaf `by` ease `in` is an exact ballistic parabola (sparks);
  carrier ease `in` (the wind takes it more as it rises) + riser ease `smooth` is a plume that rises and bends
  downwind (smoke); carrier ease `out` along the nozzle + riser ease `in` upward is a jet that slows and then
  floats (steam, exhaust, breath, the thruster's smoke trail).
- **No respawn ghosts.** A clip is baked at 30 fps and played back with linear interpolation, so an instant
  teleport (a particle dying and reappearing at its emitter) would show the particle sliding back across the frame.
  `hop(ctx)` is one bake frame plus a hair: a particle is put back (`resetP`) one hop AFTER its scale reached 0, and
  placed at its next spawn point one hop BEFORE it starts to grow, so on every baked frame round a jump it is at
  scale 0. `schedule()` keeps lanes at least two hops plus 10 ms apart. The tests count visible leaf jumps of more
  than 5 cm in 1/240 s (scale above 0.08): 0 in every particle demo (sparks had 241, steam 118 before).
- **Seamless loops for irregular patterns.** `schedule()` packs one loop's emissions (any times: even, bursty, a
  hiss with gaps) onto lanes by greedy cyclic interval packing, so the SAME particle rides the SAME lane every loop.
  Beats are written over three loops and wrapped (`ctx.beats(..., {wrap:true})`), so at the loop point the same
  particles are in flight at t = 0 and t = D. All jitter is keyed by the particle's place in the loop. The tests
  check that every demo's clip ends exactly where it starts on every channel.
- **Lives never outlast their lane.** In a short loop (a 1.1 s walk) a particle could live longer than the loop.
  Every builder now plans with the life the lane can hold: falling leaves shorten the shiver, rest and fade, fall up
  to 2x faster, and if they still cannot land they fade out in the air (the reply says so, with the duration that
  would let them land); sparks land without the bounce, cut the bounce short, or burn out in the air.
- **Per-frame following.** A flame on a carried torch and an electric arc between moving hands are re-placed on
  every bake frame from where their bones are (instant beats a hair before each frame time, never rounded past it).
- **Periodic noise.** The beat compiler's `noise` wiggles are seeded by beat index and are not periodic, so they
  cannot be used in wrapped or looping effects. `pwig()` sums three sine wiggles at unrelated WHOLE numbers of cycles
  per loop with seeded phases (no fade): it reads as irregular flicker (flames, ember beds, contact glows, the
  thruster's roar) but the loop is exact. `wander()` does the same for lazy drifting paths (motes, fireflies, flies).
- **Colour changes are crossfades.** There is no opacity or colour track, so smoke has two leaves on one riser: a
  dark sooty core that shrinks away while a pale see-through cloud swells around it. Everything vanishes by shrinking.
- **Glow that stays saturated.** The viewer tone-maps (Neutral), so a bright diffuse colour plus emission washes to
  pastel. `hot(color)` gives a dark diffuse base and the colour as emission instead.
- **Spins.** Rotate beats slerp the shortest way, so a full turn is chained absolute targets 120 degrees apart
  (`spin()`); glint orbits and the dizzy-star ring are whole turns per loop.
- **Effects ride their emitter.** `emitter()` gives a point's world position, its bone's direction and its turn at
  any clip time through the base clip, so sparks leave a swinging blade, smoke leaves a bobbing pipe, breath turns
  with the head.
- **Bones are found by whole words.** `findWord()` splits a bone name on `_ . -`, digits and camelCase and wants the
  word (or its plural) as one of the pieces: `chimney_top`, `Torch2`, `leftNozzle` match, but `shoulderblade` is no
  blade, `orbit` no orb, `cabin` no bin, `street` no tree, `fish` no longer stinks, and a car's `wheel` is not a
  spark source. The reply notes which bone was picked (`sparks: from sword.tail (found by its name; ...)`).
- **Body-aware defaults.** `facing()` (the feet's direction, else head ahead of hips) and `fleshOf()` (a bone's flesh
  ellipsoid / capsule) let kinds place things OUTSIDE a character: stink wafts from behind the hips, confetti
  drifts out round the body, breath leaves the front of the head, an anger mark sits on the temple, a hand-to-hand
  arc bows out in front of the hips.
- **Hidden while nothing plays them.** `rest: 'hidden'` (written on new ops; `'transient'` for flame, campfire and flag)
  marks the part-carrying effect leaves: they export with scale 0 and `core/anim.js` keeps them at 0 in every clip that
  keys nothing on them, procedural and later ones too. An op saved without `rest` behaves as before: a scale-0 track in
  each of the doc's other KEYED clips that existed at that point, nothing at bind or in procedural or later clips.
- **Effect bones never take skin.** Every fx bone is marked `control` after the kind is built. The flag is the
  exception by design: its chain is real bones with a skinned cloth sheet, with ball joints (x/z 40 degrees, y about
  the hoist line 75 degrees) so `check` flexes it like cloth and it can pleat.
- **Keeping out of solid things.** `obstacles()` turns the rig's solids (and, if asked, its flesh shapes) into simple
  bits: segments with a radius (cylinders, cones, revolves, spheres, capsules), axis boxes and ellipsoids;
  `clearance()` is the distance from a point to the nearest. Fireflies pick homes with room and cut their wander to
  it; smoke rings test the path a widening ring sweeps and tilt off anything they would thread round.
- **Sizes come from the rig.** `boneWidth()` measures how far a bone's rigid parts reach from its axis and every kind
  scales from that, else from the model height. Amount scales sizes by sqrt(amount); amount 0 does nothing and says
  so. Point params are checked: `[0,1]` gets "expected a point [x,y,z]".

## Kinds

### smoke
Puffs leave the flue every `every` s: a dark core pops out (snap) inside a pale cloud, the puff rises (smooth: quick
in the middle, settling as it spreads), the wind bends the plume over (carrier ease `in`), the cloud swells about 3x,
rolls, sways, the sooty core thins away, and the puff shrinks out. A slanted flue gives each puff a short push along
it first. Trails behind a moving pipe.
- `from`, `every` (0.22), `size` (from the flue width), `rise` (12 puff radii), `wind` (m/s, like every air kind;
  default a light breeze scaled to the puff: about [0.35,0,0.08] on a house chimney, [0.07,0,0.02] on a pipe),
  `color` (#55555c; #e8e8ee white wood smoke, #2a2420 coal).
- Example: `{op:'gesture', kind:'smoke'}`; a pipe on an idle: `{op:'gesture', kind:'smoke', from:{at:'pipe.tail', offset:[0,0.05,0]}, into:'idle'}`
- Needs: a chimney / stack / flue / funnel / exhaust / pipe bone, else `from`. Error lists the rig's bones.
- Render (`gx_air_smoke`, `gx_air_smoke_pipe`): good: a continuous cartoon plume that bends downwind.

### flame
A main tongue of three stacked glowing teardrops (each with a hot core) on a swaying chain (each link lags the one
below, so the lean travels up as a lick), 4 side tongues leaning out with their own rhythms, and small licks that
pinch off the tip and rise, shrinking. All flicker with periodic pseudo-noise. `calm` = one tall teardrop with a slim
tip (a candle); `gas` = calm on a blue base. The flame's root is a WORLD bone: on a carried torch it follows the tip
on every baked frame, stays upright (fire points up whatever the torch does), and leans back against the torch's
motion (up to 12 degrees, with a 60 ms lag: follow-through). `follow:false` leaves it put.
- `at`, `size` (a fire bowl / log pile: 62% of its spread; a thin stick: 2x its radius (calm 4x), between 2% and
  5.5% of the model height: a torch flame, not a fireball), `height` (2.8 x size; calm 4x), `style` (fire | calm |
  gas), `color` (#ff5a14), `core` (#ffd23a), `follow` (true).
- Example: `{op:'gesture', kind:'flame'}`; candle: `{op:'gesture', kind:'flame', style:'calm'}`; a walking torch:
  `{op:'gesture', kind:'flame', into:'walk'}` (with a `torch` bone in the hand)
- Render (`gx_air_flame`, `gx_air_flame_candle`, `gx_air_flame_torch`): good. On the walking torch (front and left
  views, t 0.3 / 0.8) the flame stands upright while the stick swings back and forth. The root tilt over the walk is
  2 to 12 degrees (it rode the torch to 48 before).

### embers
Glowing chips (a tumbling box + soft halo) rise from a bed of radius `area`, slow as they climb (ease out), wander
on the heat, flicker fast, cool (shrink) and wink out.
- `from`, `area`, `every` (0.12), `rise` (5 x area), `size`, `color` (#ff7a22), `wind`.
- Example: `{op:'gesture', kind:'embers'}`
- Render (`gx_air_embers`): good.

### campfire
`flame` + `embers` + a thin pale `smoke` from the flame tip + a breathing glowing ember bed, in one clip.
- `at`, `size`, `smoke` (true), `embers` (true), `color`, `wind` ([0.1,0,0.03]).
- Example: `{op:'gesture', kind:'campfire'}`
- Render (`gx_air_campfire`): good: reads as a lit campfire at a glance.

### steam
The hiss is a narrow see-through cone fixed to the nozzle (`steam_jet`, a whiter core inside) that fans out over
about 60% of the reach: it spits on, snaps to full, flutters while it blows and chokes off. Puffs are shot along it
(ease out), billow out of its far end into soft clouds, then buoyancy lifts them (ease in) and they drift and thin
away. Steam's own look: each puff has a fainter, bigger haze cloud round it that comes up late and outlives it, so
the edges are soft (the smoke kinds have a sooty core instead). Between blasts the vent never goes dead: small
wisps dribble out and curl straight up quickly, so the cloud that drifted off stays joined to the pipe by a thin
rising trail. `hiss` = bursts about a second long with a spit and a choke, then a pause; `steady` = never stops;
`whoosh` = one big blast per loop, then wisps.
- `from`, `dir`, `mode` (hiss), `reach` (9 x nozzle radius), `size`, `wind`, `color`.
- Example: `{op:'gesture', kind:'steam'}`; `{op:'gesture', kind:'steam', mode:'whoosh'}`
- Render (`gx_air_steam`, `gx_air_steam_whoosh`): good after the review fix. Before: near the nozzle a dotted line
  of separate balls, and in a hiss pause one cloud hanging 0.6 m above the vent with nothing joining it. Now (front,
  t 0.6) a continuous cone fans out of the vent into soft billows; in the pause (3/4, t 1.4) a wisp trail rises
  from the vent to the cloud. About 45k triangles for the demo (soft clouds are many spheres).

### sparks
Bright chips launched in a cone fly exact parabolas, each stretched into a streak along its velocity, white-hot to
orange. On the floor they flash, bounce once and die; sparks that would take too long to land burn out in the air.
In a short loop (into a walk) a spark never outlives its lane: it lands without the bounce, cuts the hop short, or
burns out. `stream` = a grinder spray, `burst` = one strike per loop, `crackle` = a sparkler.
- `from`, `dir`, `spread` (32 deg), `mode` (stream), `rate`, `velocity`, `floor`, `size`, `color` (#ff9a1f), `bounce`.
- Example: `{op:'gesture', kind:'sparks', from:'grinder.tail'}`; `{op:'gesture', kind:'sparks', from:'anvil.tail', mode:'burst'}`
- Render (`gx_air_sparks`, `gx_air_sparks_anvil`): good. Before the fix, a full-size streak flew a metre back up to
  the wheel in one baked frame; now there are no ghost streaks.

### exhaust
Puffs chuff out on a beat (whole chuffs per loop), soot core in a grey cloud, billow and float up; the pipe bone
jolts on each chuff (only a bone named like a pipe); `backfire: N` spits a flame flash every Nth chuff, counted over
the whole run: the chuffs per loop are refitted to a multiple of N (the reply says so), so `backfire: 8` really
flashes every 8th chuff. A fractional N below 1 is a teaching error.
- `from`, `dir`, `period` (0.45), `size`, `backfire` (0), `kick` (true), `color` (#3e3e44), `wind`.
- Example: `{op:'gesture', kind:'exhaust', backfire:4}`
- Render (`gx_air_exhaust`): good.

### smoke_ring
A ring pops out squeezed (anticipation), snaps open, glides away slowing, drifts up, widens and thins, wobbles and
shrinks away. A ring is soft smoke, not a hoop: a faint thin core torus, eleven see-through lumps round it (their
overlaps read darker, the outline breaks up) and a fainter fat haze torus. A mouth blows small rings (2.2% of the
model height, gliding 16 x their size). The path a ring sweeps (squeezed small as it leaves, widening as it goes) is
tested against the rig's solids (not the emitter's own): if a ring would thread round something (a pipe held in
the mouth), the default direction is tilted off it, the smallest tilt that clears and the most upward among
equals, up to 42 degrees (the reply says so). An explicit `dir` is kept as given.
- `from` (mouth / pipe / chimney), `dir`, `every` (1.3), `size`, `travel` (14 x size; 16 x from a mouth), `color` (#d6d6dc).
- Example: `{op:'gesture', kind:'smoke_ring', from:'mouth'}`
- Render (`gx_air_smoke_ring`): good after the review fix. Before: hard grey metal-looking tori, and the newest ring
  threaded round the pipe bowl and stem. Now (yaw 35, t 2.3) soft beaded rings rise clear of the pipe (the demo
  tilts 18 degrees). Close up the lumps can read as a string of beads.

### sparkle
Glints orbit the point on crossing great circles (whole turns per loop), each twinkling with a sharp flash and a
twist, shedding fairy dust from where the glint is. `speed` now applies once (2 = twice the orbit speed; it was 4x).
Sized to read at full-body framing: the orbit is 6% of the model height (at least 5 cm), stars are about half the
orbit radius, 7 of them, never dimmer than 42% between twinkles, round a small pulsing glow at the tip. The wand's
own stick runs back from the tip, so every orbit plane is tilted to stay at least about 49 degrees off the stick's
line: no glint passes through the shaft (at peak twinkle a star's rays can still cross it).
- `at`, `count` (7), `radius` (6% of height), `color`, `color2`, `dust` (true).
- Example: `{op:'gesture', kind:'sparkle', at:'wand.tail', into:'idle'}`
- Render (`gx_air_sparkle`): good after the review fix. Before: a few white dots by the hand in a full-body view,
  and a glint sitting on the shaft. Now (front, full body, t 1.3) clear four-point stars and dust round the wand
  tip; close up (3/4, t 0.5) no glint is on the stick. The demo's wand still pokes out of a stump-like hand (the
  demo rig).

### confetti
Paper bits and streamers shoot up in a cone, slow to a stop (drag), then flutter down at a terminal speed, swinging,
tilting, tumbling, and land flat. Over a character the cone is hollow (no bit goes straight up) and each bit drifts
OUT fast as it starts to fall (its carrier eases out while its riser falls), so the bits flutter down round the body:
in the demo no bit is ever inside the head or torso flesh. One-shot by default; `loop:true` bursts once per loop. A
loop under 3 s is a teaching error: "the 'walk' clip loops every 1.10 s. Use base:"walk", name:"party" ..., or give
duration: 4".
- `from`, `count` (40), `height`, `spread` (32), `dir`, `colors`, `size`, `floor`.
- Example: `{op:'gesture', kind:'confetti'}`; a walking party: `{op:'gesture', kind:'confetti', base:'walk', name:'party', loop:true}`
- Render (`gx_air_confetti`, `gx_air_confetti_party`): good: at t 2.0 (front) the bits fall round the shoulders
  and arms, not through the face and chest.

### electric_arc
A jagged chain of glowing segments between two points, re-made by midpoint displacement, with side forks and
glowing contact points. It is re-fitted between where its ends are on EVERY baked frame, so it never lags a moving
hand (it drifted up to 6.6 cm before). The jitter pattern changes every `round(30 / rate)` whole frames, so each
pattern holds before it jumps. Between two raised hands it bows out in front of the body (38% of its length), so it
no longer runs through the hips. The hands are used only when they are well off the floor: on a quadruped it gives
a teaching error ("the hands are down at the floor (front paws?)").
- `from`, `to`, `mode` (arc | zap), `jag` (0.32), `branches` (2), `width`, `color` (#8fe3ff), `rate` (15/s).
- Example: `{op:'gesture', kind:'electric_arc'}` on two electrode bones; `{op:'gesture', kind:'electric_arc', into:'walk'}` on a humanoid.
- Render (`gx_air_electric_arc`, `gx_air_electric_arc_hands`, `gx_air_electric_arc_walk`): good. On the walk (3/4 at
  t 0.33, left at t 0.7) the arc loops out in front of the legs from hand to hand. It can skim a thigh when a hand
  swings back.

### dust_motes
Tiny warm specks hang in a ball of air, drift and twinkle; `beam:true` adds a soft slanting shaft of light.
- `at`, `radius`, `count` (40), `size`, `color` (#fff1d0), `beam` (false).
- Example: `{op:'gesture', kind:'dust_motes', beam:true}` (runs on an empty doc too)
- Render (`gx_air_dust_motes`): good.

### fireflies
Bugs with a glowing lantern abdomen (so even between blinks each is a yellow-green dot, not a grey speck) and a
three-layer halo wander looping paths and blink on their own phase: each blink lasts about a second and fades to a
soft ember (42%), never out, and blinks may cross the loop point (written over three loops and wrapped), so about
half the swarm is lit at any moment. They keep out of solid things: each bug's home is picked with room from the
rig's solids and flesh (and the floor), and its wander is cut to that room (the reply counts the bugs that wander
less).
- `at`, `radius`, `count` (12), `color` (#d6ff5a).
- Example: `{op:'gesture', kind:'fireflies'}`
- Render (`gx_air_fireflies`): good after the review fix. Before: 2 or 3 of 12 glowing, the rest grey specks, and a
  bug on the canopy's underside (the demo's wander ball round [0,1,0] r 1 crosses trunk and canopy). Now (3/4, t
  5.0) every bug is a glowing dot, about half have the big halo, and none enters the tree (closest 18 cm). In a
  lit scene they are still small; there is no night scene by default (a viewer matter).

### flag
A wave travels from the pole to the free edge (a yaw wave about the hoist line with growing amplitude and a phase
lag per joint, a twist about the chain, and a faster small ripple). It never bends within the cloth's own plane
(the old in-plane "flap" is gone). Animates an existing chain or builds a flag on a pole.
- **Cape mode.** A chain that HANGS down (a cape, a hanging banner) billows out away from what it hangs on (behind
  the back): the top barely lifts and each joint down curls a little more, so the hem flies highest. It ripples top
  to bottom with a little twist, and there is no yaw and no sideways rocking. It billows more and faster on a clip
  named walk / run / trot... (or a gait clip).
- **Limp** (`wind` < 1): the flag swings round toward the pole and pleats (panels alternate up to 70 degrees about
  the hoist line), and the wave is quieter. The skin blends the pleats into soft folds bunched by the pole. It
  still hangs at full height: a single row of bones cannot droop without bending in its own plane.
- `chain`, `pole`, `length`, `height`, `dir` ([1,0,0]), `color`, `segments` (6), `wind` (1).
- Example: `{op:'gesture', kind:'flag'}`; a cape on a walk: `{op:'gesture', kind:'flag', into:'walk'}` (with a `cape_*` chain)
- Render (`gx_air_flag`, `gx_air_flag_cape`, `gx_air_flag_limp`): flag good (S-wave). Cape good: at t 0.75 (left)
  it trails out behind the walker in a gentle curve; at t 0.4 (back) it hangs square with a small ripple. Limp is
  rough: folded and bunched, but not drooping.

### falling_leaves
Leaves appear round the underside of the canopy, shiver loose, fall swinging like pendulums (tilt leading the
swing), turn, land flat, lie a moment and fade. In a short loop they fade out in the air instead of being yanked
back mid-fall (the reply gives the duration needed to see them land). `petals`, `snow`.
- `from`, `radius`, `every` (0.35), `style` (leaves | petals | snow), `colors`, `size`, `floor`, `wind`.
- Example: `{op:'gesture', kind:'falling_leaves'}`; `{op:'gesture', kind:'falling_leaves', style:'petals', duration:8}`
- Render (`gx_air_falling_leaves`, `gx_air_falling_petals`): good.

### stink
Corkscrew stink lines unfurl with a snap, curl up, wriggle and stretch away; faint fumes; flies buzz in erratic
loops. On a character with no sock / cheese / bin bone, it wafts from BEHIND the hips (a cartoon pong): the source is
pushed out past the pelvis flesh along the rig's back direction, the lines rise from a fan behind the body and drift
away from it, and the flies' whole wander stays clear of it (on a quadruped: from under the tail).
- `from` (sock / cheese / bin / trash / boot..., else behind the hips), `radius`, `every` (0.45), `flies` (2), `color`.
- Example: `{op:'gesture', kind:'stink'}`; on a goblin: `{op:'gesture', kind:'stink', into:'idle'}`
- Render (`gx_air_stink`, `gx_air_stink_goblin`): good. On the humanoid (right at t 1.2, back at t 2.2) the green
  squiggles and a fly rise behind the back. Measured: 0 of 800 samples inside the body.

### thruster (new)
A rocket / jet engine flame along ANY direction (out of its bone's tip). It has an outer plume, a hotter middle
flame and a white-hot core (revolves along the axis), a glowing nozzle ring, and shock diamonds (`jet`). It roars:
fast length flicker, width breathing and a slight wobble from periodic noise, plus an engine rumble on the nozzle
bone when it belongs to a bigger rig. `rocket` streams a smoke trail off the plume's end (world-space puffs that
follow the nozzle's turn); `ion` is a steady pale glow. `throttle`: `steady`; `surge` (swells to full burn with a
snap and eases off every ~2 s); `ignite` (one-shot: two sputters, a bang that overshoots to 1.7x, a snap settle,
the nozzle kicks, the diamonds appear, the roar starts).
- `from`, `dir`, `size` (nozzle radius from its parts), `length` (7 x size; jet 9.5x), `style` (rocket | jet | ion),
  `throttle` (steady | surge | ignite), `color`, `core`.
- Example: `{op:'gesture', kind:'thruster'}` on an `engine` bone; a jetpack: `{op:'gesture', kind:'thruster', style:'jet', into:'idle'}`
- Render (`gx_air_thruster`, `gx_air_thruster_jet`, `gx_air_thruster_ignite`): good. A toy rocket with a glowing
  yellow-orange plume and a smoke trail behind; a jetpack with a blue afterburner and white core, diamonds faintly
  inside; the ignite bang at t 0.95 is a long blue flame that then settles.

### poof (new)
A cartoon POOF. A bright pinch at the centre (anticipation), then 11 lumpy cloud puffs on a flattened Fibonacci
ball burst out from the middle (move snap: they overshoot and settle) and pop (scale snap). They swell, drift apart
and roll, and break up one by one (staggered shrink). Speed-line streaks shoot out, a ring rolls out over the floor
when it is near, and four stars twinkle as it clears. It hides whatever is inside: pair it with moving or hiding the
character for a teleport. One-shot; `loop:true` closes (every part goes back unseen).
- `at` (default the model's middle, a little up), `size` (45% of the model height), `count` (11), `color`
  (#f6f3ec; #b98cff magic, #8a8a90 a sooty bang, #c8f59a a stink bomb), `stars` (true).
- Example: `{op:'gesture', kind:'poof'}`
- Render (`gx_air_poof`): good. At t 0.35 a big white cartoon cloud hides the body (feet showing below) with a ring
  on the floor and streaks flying off. At t 1.1 the puffs drift apart and shrink.

### breath_fog (new)
Cold breath. On each exhale (after a quiet inhale) five puffs stream out of the mouth or nose (weakest first and
last), forward and a little down, turning with the head. They billow, float up and fade. Breaths are whole cycles
of the clip.
- `from` (mouth / nose / snout / muzzle / beak / jaw, else the front of the head's flesh), `dir`, `period` (3 s),
  `size` (2.2% of the model height), `color` (#eef3fa).
- Example: `{op:'gesture', kind:'breath_fog', into:'idle'}`
- Render (`gx_air_breath_fog`): good. Puffs leave the front of the face (t 1.5) and a small cloud drifts off (t 1.8).

### symbols (new)
Cartoon symbols from a head, flat extruded glyphs facing the way the rig faces:
- `zzz`: Zs pop in small, drift up and to the side growing, swaying and tilting.
- `hearts`: pop (squash and stretch), float up swaying and pulse.
- `notes`: eighth notes bounce up a wavy path, alternating sides, tilting into each swing.
- `anger`: the four-bracket anger mark pops at the temple (on the head's surface) and throbs.
- `question`: a ? squashes, springs up, wobbles with decay, then tilts.
- `stars`: dizzy stars (crossed, so they read from the side) ride a tilted ring round the crown, whole turns per
  loop, bobbing and twinkling.
- `style` (zzz), `at`, `size` (8% of the model height), `color` (by style), `every` (by style), `count` (stars, 4).
- Example: `{op:'gesture', kind:'symbols', style:'zzz', into:'idle'}`
- Render (`gx_air_symbols_*`, all six): good. The Zs, hearts and notes are clearly readable above the head. The
  anger mark sat half inside the head at first and now sits on the temple. The ? is clean, and the stars circle the
  crown.

## Verification

- `node tools/gestures/run.mjs air`: 255 checks. Every demo (40) runs with no warnings, every looping demo closes on
  every channel, and effect bones are control. Per kind a measured property, plus the review fixes:
  - no respawn ghosts in sparks / steam / petals / sparkle / smoke_pipe / thruster;
  - no lane is yanked in short loops (leaves duration 1.5, sparks into walk);
  - sparkle orbit speed is linear in `speed`;
  - confetti: no bit inside the body, and the walk-loop error;
  - stink: nothing inside a humanoid's body, and behind the rump on a quadruped;
  - flame: follows the torch tip on frames (< 2 mm), stays upright (< 15 degrees) and is torch-sized;
  - cape: the hem flies out behind with no sideways rocking; the limp flag pleats toward the pole;
  - arc: on the hand on every frame, bowed in front, and the quadruped error;
  - parts are hidden in another clip; exhaust backfire 8 flashes; `[0,1]` point error; smoke wind in m/s;
    whole-word bone names.
  - New kinds: the thruster roars, its smoke streams behind and the plume points out of the bone; jet diamonds;
    ignite is dark, bangs and settles; the poof surrounds the body and clears; loop closes; breath comes in
    exhales in front of the face; Zs rise, anger stays at the temple, stars circle; teaching errors. GLB exact for
    smoke, flame, steam, sparks, confetti, electric_arc, flag, thruster, poof, symbols.
  - Second review (2026-11-24): steam has a hiss cone on in blasts and off in pauses, is never dead between blasts
    (wisps), and its wisps rise 20+ cm; smoke rings never thread round the smoker's pipe, an explicit dir is kept,
    rings are lumps round a core; sparkle spikes are 3+ cm and no glint comes within 5 cm of the wand stick;
    fireflies: a third or more of the swarm lit on average, no bug inside the demo tree, loop closes.
- `node tools/glbcheck.mjs gx_air_<demo>`: all 40 demos bake within 1.4e-5 m on the keys (most < 3e-6 m). Between
  keys about 1e-3 m on the fastest particles (bake resolution on curved paths; no teleports).
- `check` (brief): demos score the same as their rigs without the gesture: thruster 99 = rocket base 99 (it floats
  above y=0), flag_cape 93 = capeWalker base 93 (the cape chain's own flesh), flame_torch 94 = torchWalker base 94
  (the torch bone outside the flesh). poof, stink_goblin, symbols, breath_fog, arc walk, jet, sparks, confetti party
  and flag score 100.

## Engine requests

1. **Wrap mode hides seams.** `ctx.beats(..., {wrap:true})` drops the "loops, but ends away" warning, so a pattern
   that differs between the three loops pops at the loop point with no warning. Proposal: in wrap mode, compare the
   uncropped frames at D and 2D and warn `seam: <bone> differs by ...`. Workaround: the air tests check every
   channel's first and last key.
2. **Periodic, seedable noise wiggles.** Proposal: `wiggle.seed` and `wiggle.periodic: true` (whole cycles of the
   clip, integer harmonics). Workaround: `pwig()`.
3. **Opacity / tint beats.** Proposal: `{bone, fade: 0..1, at}` and `{bone, tint: color, at}` beats baked to
   KHR_animation_pointer material tracks, with a scale fallback. Workaround: crossfading two leaves; shrink to vanish.
4. **A spin beat.** Proposal: `{bone, spin: {axis, turns}, at}` compiled to chained targets. Workaround: `spin()`.
5. **The glow preset washes out** under Neutral tone mapping. Proposal: `glow` darkens the diffuse (~20%) and keeps
   the colour as emission. Workaround: `hot()`.
6. **Effect parts at rest / in other clips.** DONE (Dec 13, gesture `rest`). The proposal was: an fx bone flag `rest: 'hidden'` (bind scale 0), and at
   export every clip without a track for such a bone gets a scale-0 track (that also covers clips made later and
   procedural clips). Workaround: air adds scale-0 tracks to the doc's other KEYED clips at build time and notes
   procedural ones.
7. **Snap keys (step interpolation) for teleports.** A respawn or a jitter-pattern change can only happen between
   two baked frames, and glTF LINEAR morphs across that frame: an arc's zig-zag morphs into the next for 1/30 s
   instead of snapping. Proposal: `{bone, ..., at, snap: true}` emits a duplicate key 1e-4 s before the frame (or a
   STEP sampler for scale/translation of fx bones). Workaround: hide a frame either side of every teleport
   (`hop()`); arcs hold each pattern for whole frames.
8. **Instant beats are applied after a frame time rounded past it.** A beat `at: r4(t)` on a computed frame time
   can land 3e-5 s after that frame and miss it, so the frame shows the previous value (the walking torch flame was
   3.5 cm off on every 4th frame). Proposal: beat_clip snaps instant beat times within 1e-3 s of a bake frame onto
   that frame. Workaround: per-frame beats are placed 1e-4 s early.
9. **Skinning skips fx bones** (as fluids #1): every air fx bone is marked `control` after build.
10. **glbcheck rotation metric** (as fluids #2): reads 0.1 to 0.17 deg on perfect matches; the air tests accept 0.25.
11. **ctx.op bones are not reported.** Bones made through `ctx.op('add_chain')` (the flag) are not in `made.bones`.
    Proposal: `ctx.op` diffs the bone list and records new ones.
12. **The point param check accepts any array.** In `index.js` `checkParams`, `'at' in v` is true for every array
    (`Array.prototype.at`), so `from:[0,1]` passes and crashes deep inside add_solid. Proposal:
    `!Array.isArray(v) && Object.hasOwn(v, 'at')`. Workaround: air's `fixPoint` rejects arrays that are not three
    finite numbers, with an `[x,y,z]` hint.
13. **Whole-word role finding.** `ctx.find` globs like `*blade*` match `shoulderblade`. Proposal: a `ctx.findWord`
    (the air `findWord`: name split on `_ . -`, digits and camelCase) for families to share.
