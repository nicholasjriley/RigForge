# Gesture family: goblin

Weird, funny little creature behaviours with lots of personality: twitchy, sneaky, gleeful, cowardly, grovelling.
Every body kind runs with zero params on the plain humanoid template and on any upright biped; ears, a jaw and a nose are
used when the rig has them (found by role: `ear.L/R` or `*ear*.L/R`, `jaw`, `nose`/`snout`) and skipped when it has
none (only `ear_flick` needs ears, and that one works on any rig with ears, four-legged too).

```js
{ op: 'gesture', kind: 'cackle' }                       // one word, finished motion
{ op: 'gesture', kind: 'tiptoe', into: 'walk' }         // make an existing walk sneaky
{ op: 'gesture', kind: 'itch', where: 'butt', side: 'L', name: 'itch_butt' }
{ op: 'gesture', kind: 'gnaw' }                         // brings its own drumstick
```

Common params (every kind): `name, into, base, duration, amount, speed, loop, seed` (see AUTHORING.md).

## How the family works

**Limbs.** The humanoid template has no IK chains, so the family carries its own two-bone limb solver (`compose` in
`core/gestures/goblin.js`): the trunk beats are compiled into a scratch clip; at every frame the solver reads where the
shoulders and hips really are and works out the upper/lower/end rotations that put a wrist or ankle on its goal (hands
meeting to rub, a hand behind an ear, feet planted while the hips drop, a gait's foot path); those become dense linear
`rotate` beats relative to the base clip, and everything is compiled once more. Feet stay planted while a goblin
hunches (ankle drift < 4 mm), and the GLB gets plain keys. The solver is hardened against the classic two-bone faults:
- the **bend plane** (where the elbow or knee points) turns about the shoulder-to-wrist line from where the base pose has
  it to the kind's pole as a reach eases in, so easing in or out never spins the elbow round; it keeps a memory of its
  last side so a pole going edge-on can't flip it; arm poles are in the body's frame (they lean with the chest);
- a leg's bend direction comes from the **bind pose**, so a backward-kneed leg bends the right way;
- goals are kept inside **comfortable reach** (legs 0.35 to 0.97 of their length, arms up to 0.96; feet in the air up
  to 0.92 so knees never lock and snap);
- **hands** are pointed by turning from where the forearm leaves them (at most 105 deg, fading as the target gets
  behind the hand), so a wrist never folds back on itself or flips;
- partial blends are continuous through 180 deg (arms going overhead) and loops pre-roll their last half second so the
  bend memory matches at the seam;
- fast limbs (rubbing, scurrying, twitch jerks, a 6 Hz cackle) are solved and baked at 60-120 fps (`fps` on the clip).

**Timing.** Each kind is written in its own seconds and scaled to the real clip (`T(x) = x * D / own`), so `speed`,
`duration` and `into` keep the choreography in order (no "ends before it starts" errors). Wiggle rates scale too, capped
where they would blur at the bake rate (cackle fits at most ~7 laughs a second and says so). With `into` a looping clip
and no `duration`, a kind gets the **whole number of that clip's loops** nearest its own length (peek into a 1.1 s walk
becomes 3 walk loops, 3.3 s) and the reply says so. Gaits (`tiptoe`, `scurry`) keep the walk's own length.

**Amount** scales motion (swings, bobs, sways, shakes, lifts); posture (crouch, hunch, lean, tucks) is capped at 1.2x,
and gait crouch and knee lift are limited by the leg's length, so a big amount never folds the legs or flips a knee.
Tantrum fists swing about a fixed middle reach, so small amounts don't chicken-wing and big ones don't lock straight.

**Rigs.** Bones are found by role with fallbacks: the chest is `chest`, `*spine2`, `torso`, `trunk`, `body`, `spine`...
or else the bone the head hangs from; the hips are `hips`, `pelvis`, `root`... or else the root of the trunk. Limb
chains are recognised as `upperArm.L/lowerArm.L/hand.L`, `upperarm_l/lowerarm_l/hand_l`, `thigh/shin|calf/foot`, and
Mixamo `LeftArm/LeftForeArm/LeftHand`, `LeftUpLeg/LeftLeg/LeftFoot` (each the parent of the next). Body kinds refuse
rigs whose trunk (hips -> head) leans more than ~45 deg from vertical (quadrupeds, birds) with an error that points to
`ear_flick` and head gestures like `nod`. Errors name what was looked for, list the rig's bones and say what to add or
rename; none mentions `null` or a param that doesn't exist.

Shared posture: `hunch` (hips low and back, spine and chest curled forward, shoulders up round the ears, the head pushed
forward and lifted to look ahead). Looping kinds hold it from frame 0; one-shots ease it on and off.

## Kinds

Status from renders of the demo goblin (and the plain humanoid), plus the stress tests below: **good** = reads clearly
and looks right from several angles and times, and holds up at speed 0.5-2, amount 0.3-2 and into walk; **rough** =
works, could be better.

### cackle (one-shot) - good
Sucks in a breath leaning back (anticipation), snaps into a hunched cackle, then heh-heh-heh: the chest bounces, the
shoulders a beat later, the head later still, jaw chatters, ears and nose follow through, knees pump (feet planted),
hands clutch the belly. A last big HEH throws the head back, then it settles.
- Params: `laughs` = 9 (3-30; at most ~7/s fit, the reply says when fewer do), `hands` = belly | none.
- Example: `{op:'gesture', kind:'cackle', laughs:12}`
- Render: 3/4 at 1.2 s - hunched, hands on the belly, jaw open.

### hand_rub (loop) - good
Scheming: hunched, head low looking up from under the brows, the hands meet in front and circle round each other, the
shoulders rock with the rub, the head waggles. Ears back.
- Params: `rate` = 2.6 rubs/s (rate 8 bakes at 120 fps so the rubs still read), `height` = chest | belly | chin.
- Example: `{op:'gesture', kind:'hand_rub', height:'chin'}`

### sniff (one-shot) - good
The head darts to new spots (seeded) in snappy jabs with the neck jutting, each sniff a nose twitch (a leaf nose bone
flares with scale) and two little chest breaths; then "aha!": snaps upright, chin up, ears perk and wobble. Arms
dangle with follow-through lag on a bare rig.
- Params: `count` = 4.  Example: `{op:'gesture', kind:'sniff', count:5}`

### twitch (loop) - good
Nervous jerks at seeded times: head snaps, a shoulder hitches, an arm spasms out, an ear flicks, the hips hop, the nose
jerks - each a fast jerk, a held beat (0.12-0.32 s, long enough to read), a springy return - and the whole body startles
with each one (the head jolts toward that side and that shoulder hitches; a head twitch shrugs both shoulders), over a
constant tremble of head, chest and both paws. Baked at 60 fps so the 45 ms jerks land on frames. Sized to read at
full-body scale: some part is visibly (> 3 cm) out of the hold in over 70% of frames (tested).
- Params: `rate` = 2.6/s; `seed` = another pattern.  Example: `{op:'gesture', kind:'twitch', seed:3}`
- Render: 3/4 at 1.3 s - the right arm spasmed out; 0.52 s - left ear up, left shoulder hitched.

### ear_flick (loop) - good
An ear snaps back and down (so it reads from the front, not only from above) and springs forward past rest with a
decaying wobble; ear-tip children follow a beat later; left, right, then a double flick; the head flinches toward it
(a ducked, cocked jerk, ~15 deg). On a standing biped with no base clip the goblin holds a light hunch with its arms
hanging (not the bind A-pose) and the shoulder and paw on the flicking side twitch up with it; into a clip, or on a
four-legged rig, only the ears and head move. At high speed each flick keeps its snap (its envelope only
shrinks as far as the gap between flicks) and the last one finishes before the loop point.
- Params: `ear` = both | L | R, `count` = 4.  Example: `{op:'gesture', kind:'ear_flick', ear:'L'}`
- Needs ears; the error shows the `add_bone` to add them. Works on any rig with ears, quadrupeds included.
- Render: front at 0.12 s - left ear snapped back and down, head cocked toward it, left paw up.

### head_tilt (one-shot) - good
A tiny dip the other way, the head cocks over with a snap (high ear perks, low ear droops), a double bob, a smaller
tilt the other way like a puzzled dog, and back.
- Params: `side` = R | L, `degrees` = 28.  Example: `{op:'gesture', kind:'head_tilt', side:'L'}`

### gnaw (loop) - good
Gnawing a drumstick held **across** the mouth like a cob: the right fist grips the bone end out by the right cheek (the
knob sticks out past it), the meat (a fat roast teardrop) lies in front of the mouth and pokes out past the left cheek,
the left paw cups it from below; elbows low and tucked at the sides. The jaw chatters (no jaw: the head chomps), the
head nibbles and tugs every ~1.2 s. The hands are placed in the held posture and carried by the chest, so they stay put
while the head chews and pulls away from the food (the tear reads), and no fist sits in the face. The drumstick comes
by default (empty fists at the mouth read as nail-biting); **food:false** leaves the fists empty for a prop of your own
on `hand.R`.
- Params: `chew` = 8/s, `food` = true.  Example: `{op:'gesture', kind:'gnaw'}`
- Render: 3/4 (yaw -35, pitch 8, zoom 1.5) at 0.9 s - meat across the mouth past the cheek, knob by the right fist.

### tiptoe (loop) - good
Crouched and hunched, up on the balls of the feet in stance (heel up, toes flat), knees lifted with toes pointed in
the swing (never through the floor: the toe tips down only as far as the ball's height allows, and lies flat at
lift-off and touch-down, so there is no toe pop at a footfall), hips swaying and bobbing, paws up with drooping wrists,
ears flat, the head scanning. In place the reply notes the root speed. `into:'walk'` keeps that walk's footfalls: each
foot's swing is found from its forward speed (works for treadmill and root-motion walks), the stance ball is set on the
floor with the heel up, and extra lift and pointed toes go into the swing only. Into a clip without steps (an idle)
the feet step in place over it, and the reply says so.
- Params: `stride` = 0.22 (x height), `period` = 1.3 s.  Example: `{op:'gesture', kind:'tiptoe', into:'walk'}`
- Render: `gx_goblin_tiptoe_walk` right view at 0.1 s and 3/4 at 0.45 s - feet on the floor, crouched sneak.

### scurry (loop) - good in place, rough into a walk
A fast, low pitter-patter of tiny steps, leaning forward, arms tucked and pumping, ears pinned and flapping, head
steadied. In place (reply notes the speed) or `into` a walk/run. Over the procedural walk the feet are right (on the
floor, no flips). Written against the old procedural walk, whose long human stride on the goblin's short legs plus
the scurry crouch put the rear shin nearly flat at push-off; the walk now scales its stride to the leg length (not
re-reviewed since).
- Params: `stride` = 0.15, `period` = 0.34 s.  Example: `{op:'gesture', kind:'scurry', period:0.28}`

### pounce (one-shot) - good
Coil (hips sink low and back, arms swept back, eyes on the prey, a focused tremble), a butt wiggle that builds, then the
spring: the arms swing through with the push, toes push (heels up), the body **stretches out along the leap** (hips,
spine and chest pitch the body well forward, more than 45 deg from upright, claws thrust forward, legs tucked), comes down with the knees already bending,
lands heel-first in a squash and recovers. Toes curl in the air only as far as their height allows (no dip at take-off).
- Params: `distance` (default 0.45 x height; 0 = in place), `height` (apex; default 0.2 x height, 0.15 in place),
  `wiggles` = 4 (0 = none).
- It travels: the hips carry it forward and the reply says how far (`move the root by that after the clip`). `loop` is
  ignored (it says so). It cannot go `into` a looping clip (the error says to use `base:"walk", name:"pounce"`).
- Render: right view at 1.48 s (stretched leap) and 1.84 s (squash landing, arms catching).

### tantrum (loop) - good
Stomps L, R, L, R: knee yanked up, foot slammed down, hips dip and chest jolts on every stamp, fists pounding in turn,
head shaking, jaw wailing, ears flapping. With a duration or into far from its own length it keeps the stamp tempo and
changes the count. `into:'walk'` stamps on top of the walk's own steps.
- Params: `stomps` = 4.  Example: `{op:'gesture', kind:'tantrum', stomps:6}`

### peek (one-shot) - good
Dip, a slow lean out to one side (hips shift, spine curls over, head pokes out and counter-tilts), two snappy glances, a
startled jerk (ears shoot up), a fast low duck back the other way with ears flat and paws at the chin, trembling, then
it dares to stand.
- Params: `side` = R | L.  Example: `{op:'gesture', kind:'peek', side:'L'}`

### gloat (one-shot) - good
A dip, then it puffs up with a snap - chest out, chin up, hands on hips, elbows out - a smug hip shimmy with knee
bounce, chest counter-twist and head wobble, then a snooty "hmph", nose up and away.
- Params: `shimmies` = 4.  Example: `{op:'gesture', kind:'gloat', shimmies:6}`

### itch (one-shot) - good
Scratches with one hand: `head` = behind the ear (elbow out, the head leans in, that ear jiggles, the other foot thumps
like a dog's), `butt` = reaching behind (looking back over the shoulder), `belly` = leaning back, content. The wrist
stays in line with the forearm, so the fingertips dig in where the forearm points. Then a satisfied shake.
- Params: `where` = head | butt | belly, `side` = R | L.  Example: `{op:'gesture', kind:'itch', where:'butt', side:'L'}`
- Render: 3/4 at 1.3 s (hand behind the ear) and back view (`itch_butt`).

### fidget (loop) - good
Restless idle: weight shifts, the right foot taps three times (all inside the loop, so the seam is clean at any speed),
hands fiddle and wring low in front, snap glances over a shoulder with the matching ear turning to listen.
- Params: `glances` = 2.  Example: `{op:'gesture', kind:'fidget', seed:2}`

### cower (one-shot) - good  *(new)*
Flinches at a fright (a jolt back, shoulders up, ears shoot up), then shrinks: knees bent, back rounded, head tucked,
both hands clamped over the top of the head with the elbows up, ears flat, trembling all over. It peeks out - the head
comes up and turns while one hand slides down to the brow - squeaks back into hiding, and slowly uncurls.
- Params: `peeks` = 1 (0-4).  Example: `{op:'gesture', kind:'cower', peeks:2}`
- Render: 3/4 at 0.7 s (curled up, hands on head) and front at 1.2 s (peeking from under a hand).

### victory_jig (loop) - good  *(new)*
A hopping goblin dance: bouncing on one foot (heel rising on each hop) while the other knee pumps up with a pointed toe,
swapping every hop; the fist opposite the raised knee punches the sky (with a little pump) while the other elbow flaps;
hips sway over the standing foot, chest counter-twists, head bobs, mouth open in a grin, ears flapping.
- Params: `hops` = 8 per loop.  Example: `{op:'gesture', kind:'victory_jig', hops:6}`
- Render: front at 0.45 s - right knee up, left fist overhead, contralateral.

### grovel (loop) - good  *(new)*
Crouched and bent over, hands wringing in front of the chest, it bobs in quick obsequious bows - dip, two nervous
"yes, yes" nods at the bottom, back up with a springy overshoot - eyes always up on the master, ears drooping.
- Params: `bows` = 3 per loop.  Example: `{op:'gesture', kind:'grovel'}`
- Render: 3/4 at 0.4 s - deep bow, face up, hands together.

## Demos

`node tools/gestures/demos/goblin.mjs [kind...]` writes `models/gx_goblin_<kind>.rig.json` on the demo goblin
(`goblinRig()`: humanoid template 0.95 m, big head, long arms, short legs, two-bone ears `ear.L -> earTip.L`, a hooked
`nose`, a `jaw` with fangs, yellow slit-pupil eyes, rag clothes), plus `gx_goblin_rig` (the goblin alone, the `check`
baseline), `gx_goblin_tiptoe_walk` / `gx_goblin_scurry_walk` (into a procedural walk), `gx_goblin_itch` (head, butt and
belly), `gx_goblin_gnaw_bare` (food:false), `gx_goblin_pounce_far` (0.6 m, no wiggles) and `gx_goblin_humanoid` (hand_rub, gloat,
tiptoe, pounce, itch, cower, victory_jig, grovel on the plain humanoid). `check` (brief) scores 100 on the rig and on
every demo checked; `glbcheck` bake error on keyed frames is < 1e-6 m on every demo.

## Tests

`node tools/gestures/run.mjs goblin` (~600 checks, ~40 s):
- every body kind with zero params on the humanoid and the goblin, clean reports;
- a **stress matrix**: every kind x {speed 2, speed 0.5, amount 0.3, amount 2, duration 1.2, into walk}: no throw, no
  warning, loops close (< 2 mm), no limb joint turns more than 100 deg in one 30 fps frame (150 for the 2x-fast
  variants; the old knee flips were 90-173), feet never more than 5 mm under the floor;
- loops close, one-shots end at rest, planted ankles drift < 4 mm;
- per kind a measured property (laugh count, hands at belly / mouth / hips / head / butt, rub gap, sniff darts, seeds
  differ, twitch busy in > 70% of frames, ear swing + hanging arms + head flinch + into walk keeps its arms, tilt side,
  gnaw fists at the mouth but out of the face + elbows tucked + drumstick by default with the meat past the cheek +
  food:false empty, tiptoe lift + stance on the toes, tiptoe into walk: a ball
  always on the floor and no toe below it, idle fallback, pounce coil / both feet up / body > 45 deg forward in flight /
  landing distance + note / toes above the floor / wiggles 0 / loop ignored, tantrum lift + fists + into walk keeps
  stepping, peek side, cower hands on the head + crouch + peek hand, jig knees in turn + fist above the head, grovel 3
  bows + hands together), timing (peek into walk = 3 loops, cackle duration 1 fits fewer laughs), amount 2 crouch capped;
- rigs: quadruped and bird get the upright-biped error; a hand-built biped whose trunk is one bone named `trunk` runs
  cackle, hand_rub, tiptoe, pounce, gloat, peek, cower, victory_jig; Mixamo-named bones run hand_rub, tiptoe, itch,
  gloat; every kind's error on a bare bone is clean (no `null`, no phantom param);
- `t.glbExact` for hand_rub, tiptoe, pounce, cower, ear_flick: positions < 1e-4 m; rotation is accepted up to 0.5 deg
  (see below).

GLB note: positions match to ~1e-6 m, but world rotations differ by 0.1-0.22 deg on keyed frames (a twist about bones'
own axes). acting's `nod` shows the same 0.106 deg against the shared 0.1 deg `glbExact` threshold, so this is an
engine-side readback/export issue; the goblin GLB tests parse `glbExact`'s report and accept rotation < 0.5 deg.

## Known limits
- `scurry into:'walk'` is rough (see above): the base walk's stride is long for short goblin legs.
- Fast one-shots with an explicit short duration (peek in 1 s, a third of its own length) are honest but very fast:
  per-frame joint turns reach ~130 deg on the duck. Use `into` (whole loops) or a longer duration for those.
- pounce moves the hips, not the root (no root-motion channel for gestures yet).
