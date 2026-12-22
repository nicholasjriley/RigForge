# Acting gestures

What a character does with its head, arms and body to say something: 27 kinds in `core/gestures/acting.js`.
Every kind runs with **zero params** on the humanoid template (`new_skeleton {template:'humanoid'}`), finds its bones
by name (template, Rigify `upper_arm/forearm`, Mixamo `RightArm/RightForeArm`, `arm/forearm/hand`, `_l/_r`, `L_`...),
and layers onto any clip: `into:'idle'` / `into:'walk'` keep that clip playing underneath (the walk keeps walking while
the hat is tipped). Tests: `node tools/gestures/run.mjs acting`. Demos: `node tools/gestures/demos/acting.mjs` writes
`models/gx_acting_<kind>.rig.json` (the kind alone, `<kind>_idle`, `<kind>_walk`) plus variant docs:

| doc | what |
|---|---|
| `gx_acting_base` | no gesture: the check baseline |
| `gx_acting_ik` | arms with IK chains (point, salute, clap, tip_hat, wave, think into idle) |
| `gx_acting_chibi` | big head, short arms |
| `gx_acting_goblin` | a round goblin: one body bone with a big belly ellipsoid, short `arm/forearm/hand` arms (laugh, think, arms_crossed, talk, fist_shake, cheer, shiver, facepalm, salute, scratch_head, listen) |
| `gx_acting_rigify` | Rigify-style names: `shoulder.R` is the clavicle, `upper_arm.R > forearm.R > hand.R` |
| `gx_acting_amount` | amount 0.3 cheer and wave, amount 2 look_around (held to 90 deg) and bow (held to 80), a point at a target behind |
| `gx_acting_quad` | quadruped template: the head kinds (listen, nod, look_around) |
| `gx_acting_params` | courtly bow, a hatless tip, left-handed wave on the walk, a point at the ground, a big fast cheer |

```js
{ op: 'gesture', kind: 'wave' }                                   // right hand, 3 waves
{ op: 'gesture', kind: 'tip_hat', into: 'walk' }                  // finds the hat bone under the head, the walk goes on
{ op: 'gesture', kind: 'point', target: 'door.mid' }              // picks the hand on the door's side, the eyes track it
{ op: 'gesture', kind: 'bow', style: 'courtly', depth: 55 }
{ op: 'gesture', kind: 'talk', into: 'idle' }                     // a conversation loop
{ op: 'gesture', kind: 'wave', arm: 'RightArm' }                  // name the upper arm on an odd rig
```

Common params (every kind): `name, into, base, duration, amount (0.5 subtle .. 2 broad), speed, loop, seed`.
Bone params: every kind takes `head`; one-armed kinds take `arm` (the upper-arm bone; the other arm, when used, is its
mirror) and two-armed kinds `arms` (two upper-arm bones, sorted left/right by position). Counts are rounded to whole
numbers (with a note).

## How the arms work (the performer)

Arm kinds describe **key poses in the character's own frame** (the chest: +Z forward, +Y up, +X the character's
left), never euler angles:

- directions: `{up, low, hand?, roll?}` (upper arm, forearm, hand), or `{world:true, ...}` for arms that hang under
  gravity while the body bends (bow);
- contacts: `{tip: point-on-a-bone, hand, elbow, palm?}`: the fingertips (or the point `palm` of the way along the
  hand) go to a landmark and **stay on it while that bone moves** (the hand on the face rides the drooping head in a
  facepalm, the fingers stay on the brim while the hat lifts). Head landmarks (brow, temple, mouth, chin, top, face)
  come from the head's own flesh ellipsoid; **body landmarks come from the trunk's flesh**: `trunkPt` marches in from
  the front to the surface of the add-mode ellipsoids / spheres / capsules on hips..chest (a capsule estimate on a
  fleshless rig) and adds half a hand's thickness, so a goblin's hand lands ON its big belly. A tip may read another
  arm solved earlier in the same frame (think: the propping palm goes under the chin arm's elbow);
- aims: `{aim: point}`: the arm straight at a target (point).

At every bake frame the pose is solved to FK rotations **on top of whatever the base clip is doing** (A-pose bind,
hanging idle arms or swinging walk arms all reach the same pose). Between keys:

- the WRIST travels on an arc round the shoulder while the elbow angle is interpolated (so an arm never snaps straight
  at full reach); the hand keeps its bend at the wrist;
- each key's **elbow plane is carried round with the wrist direction** and the two are blended weighted by how bent
  each key is, so the plane never lines up with the wrist line and flips sides (that flip was the 46-137 deg one-frame
  forearm pops of the first version), and a nearly straight base arm (a walk swing) never makes the plane jump;
- overlapping action: an arm that folds bends its elbow a little early (`r*1.25`), one that straightens unfurls late,
  both with a plain smooth ease (no overshoot on the elbow);
- arm key eases start from rest (`reach`: ease in, ~7% overshoot, settle; `soft`: ~2%); keys land on bake frames (a
  clap's contact is never blended away between two frames);
- **the elbow, forearm and hand are pushed out of the trunk's flesh**: per frame, the bend plane turns outward about
  the shoulder-wrist line by the least that clears; if that is not enough (short arms round a big belly) the wrist also
  comes forward. The push is measured against the base clip's own arm (an idle arm resting on the flank is not
  pushed), smoothed over +-4 frames (it leads in and out), and fades out where the arm is back on the base (one-shots
  still end exactly on the base). Return paths that would sweep a hand through the body have explicit via keys (shush,
  think, scratch_head; stretch goes up through the front and down out to the sides);
- `amount < 1` blends direction poses toward the base arm (a subtle cheer is a small cheer); contacts stay put.

**IK arms:** if the arm is in an IK chain (add_ik), the kind moves the chain's IK target to where the FK pose puts the
tip, keys the FK rotations too (they seed the solve), and re-aims the hand against the IK-solved forearm.

**Timing:** layered onto a clip shorter than the gesture (a 1.1 s walk under a 2.5 s wave), the clip becomes whole
loops of it (2.2 s; a note starting `clip length 2.20 s` says so, and the op reply's `duration` is the real clip
length); onto a much longer one (a 3 s idle under a 1.25 s nod) the gesture plays at
its own pace at the start and the rest is the base. Looping kinds (shiver, talk, listen, arms_crossed) fill the clip
with whole repeats of their cycle. One-shot kinds end exactly on the base pose, so `into` clips loop seamlessly.

**Rigs that are not humanoids:** arm kinds (and bow) refuse a rig whose spine runs horizontally (quadrupeds, birds)
with an error naming the head kinds that do work there (nod, head_shake, look_around, listen), instead of treating the
front legs as arms. A bird's error lists its wings and how to name one as the arm.

## The kinds

Rig needs: "arm" = an upper-arm bone with a forearm child (a hand child for the hand moves). Every other bone is
optional. Status: **good** = looked right in renders at several times on idle, walk and bind, passes the per-frame
speed (< 30 deg/frame, < 40 for strikes) and trunk-penetration tests.

| kind | what it does | params (defaults) | example | needs | status |
|---|---|---|---|---|---|
| nod | Head dips count times with a snap, the neck and chest follow a beat behind, chin lifts a touch first. | head, count=2 | `{kind:'nod', count:3}` | head (or neck) | good |
| head_shake | Broad turns left/right (38 deg dying to ~25, the head rolling with each turn) so 'no' reads on a round head, the neck drags, the chest counter-turns, chin down. | head, count=3 | `{kind:'head_shake'}` | head (or neck) | good (a face feature such as a nose sells it: the demo adds one) |
| look_around | Eyes lead (if eye bones), head turns one way, holds, sweeps to the other, back; chest and spine follow later and less. The whole turn from the hips is held to 90 deg (note when clamped). | head, angle=55, hold=0.5 | `{kind:'look_around', angle:70}` | head | good |
| wave | Arm swings up (overshoot), the forearm waves side to side, the hand flaps a beat behind; shoulder lifts, head tilts toward it. | side=R, count=3, arm, head | `{kind:'wave', side:'L'}` | arm | good |
| beckon | Arm reaches forward palm up; on each of count curls the upper arm stays forward, the elbow folds only ~25 deg (the wrist stays at chest height out in front) and the HAND flicks up and back toward the body (~100 deg at the wrist); head tilts, chest leans back. | side=R, count=3, arm, head | `{kind:'beckon', count:2}` | arm | good (no fingers on the template: the hand flick stands in for them; palm roll invisible on stick hands) |
| point | Hand draws in, then the arm strikes out at the target and holds; head and chest turn to look. Picks the hand on the target's side; a target behind turns the chest and spine (up to 75 deg) and the head toward the pointing side; a moving bone target is tracked by the arm and the eyes. | side (auto), target (ahead), hold=1.2, arm, head | `{kind:'point', target:[-2,1.5,3]}` | arm | good |
| shrug | Shoulders pop up, forearms swing out palms up, head tilts, hold, drop with a settle. | hold=0.6, arms, head | `{kind:'shrug'}` | at least one arm | good |
| bow | Hinges at the hips (the thighs counter-turn so the feet stay planted), spine/chest/neck/head trail; arms hang under gravity; head comes up last. courtly: right hand on the belly surface, left arm swept back. depth x amount held to 80. | depth=45, style=simple, hold=0.6, arms, head | `{kind:'bow', style:'courtly'}` | upright spine/chest/head | good |
| tip_hat | Hand to the brim, the hat lifts and tips forward with a nod, holds, goes back, hand drops. The hat is found under the head by anchored names (hat, cap, helmet, bonnet, crown, beret...; never cape, hatch, chain) and named in a note; none: fingers touch the brow. | side=R, hat, hold=0.5, arm, head | `{kind:'tip_hat', into:'walk'}` | head, arm | good |
| salute | Hand snaps to the temple, flat and tilted palm-down, elbow out; chest lifts, chin up, hold, hand cuts away forward. | side=R, hold=0.9, arm, head | `{kind:'salute'}` | head, arm | good |
| clap | Hands swing together **palm to palm** in front of the chest (palm centres meet a palm's thickness apart, hands parallel), accelerating into each clap and bouncing off; chest and head bob. | count=4, every=0.3, arms, head | `{kind:'clap', count:6, every:0.25}` | both arms | good |
| laugh | Head throws back, then chest, shoulders, head (and jaw) bounce at hz, one hand on the belly surface, the laugh folds the body forward, settles. | side=R, hz=5, arm, head | `{kind:'laugh'}` | an arm | good |
| sigh | Slow breath in (chest up, shoulders up, chin up), a beat, long breath out slumping lower than it started, slow recovery. | head | `{kind:'sigh', into:'idle'}` | chest, spine or head | good (subtle by nature) |
| facepalm | Hand comes to the face, the head drops into it and rolls in disbelief (the hand rides the head), chest slumps. | side=R, hold=1, arm, head | `{kind:'facepalm'}` | head, arm | good |
| cheer | Knee-bend crouch (hips drop ~8 cm, feet planted; standing bases only) with fists low by the hips, both arms shoot up into a V, chest arches, chin up, fists pump, settle. | count=2, arms, head | `{kind:'cheer', count:3}` | both arms | good |
| flinch | Head whips away and shoulders hunch in ~0.12 s, ~0.2 s later the forearms cross up in front of the face, a tremble, a peek, slow recovery. | from=front (L/R: where the scare is), arms, head | `{kind:'flinch', from:'L'}` | head; arms for the guard | good |
| shiver | Loops: a tight cold hunch (shoulders up round the ears, neck and head sunk into them, chest curled), the hands grip high on the outside of the opposite upper arms with the forearms in a steep X and rub up and down in turn, knees pressed together (standing bases; feet stay put); chest/head/shoulders tremble fast and unevenly (whole cycles: seamless), teeth chatter if a jaw. | hz=11, rub=2.5 (rubs/s, 0 = still), arms, head | `{kind:'shiver', into:'idle'}` | chest/head; both arms for the hug | good |
| scratch_head | Hand to the side of the head, elbow up, fingers scrub, head tilts, chest leans; the hand comes forward before it drops. | side=R, hold=1, arm, head | `{kind:'scratch_head', side:'L'}` | head, arm | good |
| think | Knuckles under the chin stroking it, the elbow down in front of the ribs resting in the other palm (the other forearm across the body), head tilts, eyes up (if eye bones). | side=R, hold=1.6, arm, head | `{kind:'think'}` | head, arm (other arm optional) | good |
| yawn | Slow deep breath tipping the head back and lifting the shoulders, the hand covers the mouth (jaw drops if any), slack release that falls straight down (via keys: elbow drops with the wrist at the chest, then the forearm falls forward-down, then the base), a little head shake. | side=R, arm, head | `{kind:'yawn'}` | head, arm | good |
| stretch | Both arms go up through the front to a locked-out reach overhead (fingers meeting), back arches, side bends each way with the arms leaning along, arms drop out to the sides with a loose shoulder shake. | arms, head | `{kind:'stretch'}` | both arms | good |
| shush | Finger to the lips, head and chest lean in with a little "shh" push, hold, the hand comes forward and drops. | side=R, hold=1, arm, head | `{kind:'shush'}` | head, arm | good |
| fist_pump | Fist cocks up by the shoulder, then yanks down and back with the elbow past the hip, body crunches, head nods hard; count pumps. | side=R, count=1, arm, head | `{kind:'fist_pump', count:2}` | arm | good (quick by design) |
| **talk** | Loops: conversational gesticulation. An open palm offered out, two beats of emphasis, a raised finger, a hand to the chest ("me"), a spread of both hands; the head nods with the words and tilts toward the busy hand, the chest turns, the jaw moves if any. | hands=both (R/L: one hand talks, the other keeps the base), arms, head | `{kind:'talk', into:'idle'}` | an arm | good |
| **listen** | Loops: head tilts one way with interest, two small nods, tilts the other way, one nod; the chest leans in and breathes. Head and chest only: works on quadrupeds (a curious-dog tilt). | head | `{kind:'listen', into:'idle'}` | head (or neck) | good |
| **arms_crossed** | Loops: forearms folded across the chest, the top one in front, hands tucked by the opposite upper arms; an impatient toe tap (standing bases), a sideways glance, a breath. | side=R (top arm), tap=true, arms, head | `{kind:'arms_crossed', into:'idle'}` | both arms | good (rests on the belly on a goblin) |
| **fist_shake** | The fist goes up by the crown, elbow out and forward, forearm leaning back over the head, the hand curled hard forward at the wrist (~100 deg: a hooked stick hand reads as a fist, a straight one as a wave), and shakes hard (noise); spine and chest hunch in toward the target while the neck and head crane up to glare at the fist, both shoulders hunch, the other arm is bent and tense with the fist curled under and trembling; then it drops. | side=R, hold=1.2, arm, head | `{kind:'fist_shake'}` | arm | good |

Errors name what was looked for, what the rig has, and the param to set, e.g.
`gesture wave: needs a right arm to wave (an upper-arm bone such as upperArm.R, upper_arm.R or RightArm, whose child is
the forearm); this rig has arm bones ...; To fix: pass arm:"<upper-arm bone>" or side:"L" (that arm is there: upperArm.L)`
(side is only suggested when the kind has it and the other arm exists); `gesture salute.head: no bone 'haed'; did you
mean 'head'?`; `gesture point.target: unknown bone ...; did you mean 'chest'?`; quadrupeds: `gesture wave: is for upright
characters ... Head kinds work on it: nod, head_shake, look_around, listen`.

## Render notes

- Front view = the character's face (its right hand on the image's left). The MCP `right` view looks at the
  character's right side (camera on -X); for a three-quarter look at a right-handed gesture use a negative yaw
  (`yaw:-55`..`-70`; yaw 90 is the character's left side).
- think (yaw -50, idle t=1.5): the textbook thinker: upper arm down in front of the ribs, elbow in the other palm,
  knuckles at the chin; on the walk too. Goblin: the arm wraps round the belly to the chin, both arms visible.
- clap (top view, t=0.6): two parallel hands, palm to palm. stretch (front, t=1.5): locked arms overhead, side bend.
  cheer (3/4, t=0.3): knees bent, fists low; t=0.72 a V. point_behind: chest turned right, arm out back-right, head
  looking back. look_big (amount 2): head in profile at 90 deg, not backwards. talk t=3.0: raised finger + hand on chest.
  arms_crossed: a proper fold (the template's long stick hands poke past the far arm a little). Goblin arms_crossed:
  the forearms rest on top of the belly. quad listen: a curious-dog head tilt. rigify salute: hand at the brow.
- Reviewed fixes (2026-11-24): head_shake (front, t=0.38, framed on the head): the face in near-profile, the nose
  (demo only) pointing aside, the head rolled with the turn; top view shows it too. beckon (yaw 70, t=0.78): the arm
  out in front at chest height, the hand flicked up toward the body (not a chin touch). shiver (front, t=0.7): a
  steep X of forearms with the hands up on the far shoulders, shoulders round the ears, head sunk, knees together;
  the light bands on the belly are the forearms' cast shadows (they move with the rub), not a mesh fault. yawn
  (3/4, t=1.4) the yawn; t=2.05-2.4 the hand falls past the chest to the belly (no raised forearm). fist_shake
  (yaw -35, t=0.9): the hooked hand reads as a fist above the crown, the head tipped up, the body hunched in, the
  low arm bent.
- Measured (tools/gestures/acting.test.mjs, 350 checks): every kind on bind/idle/walk: no warnings, loops close, arm
  bones < 30 deg per 1/30 s (< 40 for point/cheer/fist_pump/flinch; worst now ~32-36 on the strikes, 25-27 elsewhere,
  was 46-137), forearms/hands never inside the chest/belly/pelvis ellipsoids (normalised distance > 0.9); palms meet
  within 8 cm (centres a palm apart) at < 30 deg; think knuckles < 7 cm from the chin with the elbow 10+ cm in front
  of the chest; goblin hands sit on the belly surface (0.95-1.3 radii); a cape bone is not a hat; Rigify / Mixamo /
  named arms; amount 0.3 cheer stays below the head; IK arms still clap.
- `check` (brief): 100 on base, think, talk, cheer, params, amount, chibi and **100 on the IK-arm rig** (was 70 with
  five ik-snap flags; now none), and on head_shake, shiver and fist_shake; the goblin is 98 (two infos: the belly
  skin stretches 1.8x where its shoulders, which sit inside the belly, raise the short arms for the cheer and reach
  them up to the far shoulders for the shiver hug).
- GLB (`node tools/glbcheck.mjs gx_acting_*`): on every baked key the bone error is < 3e-6 m. Between keys the IK
  demo shows up to 1 cm (the IK target moves linearly between frames while the solve bends: bake resolution, an
  engine property). With the engine's fixed rotation readout the baked keys read <= 0.0003 deg, so the family's GLB
  tests use the shared 0.1 deg bar again.

## For other families

`perform, fit, loopFit, armOf, hasArm, bodyOf, headOf, headPts, trunkPt, trunkFlesh, crouch, V, K, EASE` and the
param specs `SIDE, ARM, ARMS, HEAD` are exported, so goblin/organic kinds can pose arms the same way (contacts that
respect the belly, push-out, IK arms).
