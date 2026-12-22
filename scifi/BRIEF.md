# Sci-fi mechanical units: shared brief

Goal from the user: design three sci-fi units in Rig Forge, push the tool as far as it goes on mechanical models,
note every shortcoming, and fix the ones that stop the work.

1. **Tank** whose one main barrel splits into two barrels for anti-air, as an animation.
2. **Biped robot** that walks on two legs, folds into a rounder shape and launches itself at an enemy.
3. **Futuristic jet** whose wings and engines move for VTOL take-off and landing.

All three are original designs. Do not imitate a specific film, game or toy unit.

## Ground rules

- Work in the Rig Forge checkout. **Do not commit.** Read `README.md` sections
  "Mechanical rigs" and "Hard-surface solids" and call the rig-forge MCP `guide` tool with `ops:[...]` for what you need
  (the full guide is about 75k characters: ask for specific ops).
- **Generator scripts, not hand-written JSON.** Each unit is `scifi/<doc>.gen.mjs`, a Node script that writes
  `models/<doc>.rig.json` (`{format:'rig-forge/1', name, ops:[...]}`). Dimensions are named constants at the top. Track
  links, wheel keys, panels and clips are computed. Then build, check, render, inspect and export with the rig-forge MCP
  tools, which pick the doc up from `models/` (confirm that on your first run).
- **Memory is tight: 15 GB laptop, about 1 GB free, other apps open.** One heavy thing at a time. Prefer the MCP tools
  (one shared worker) over extra Node builds. Prefer `views:1` renders at the default size. No 2048 px bakes. Keep
  `settings.textures` at `vertex` unless you have a reason. Do not launch parallel Chrome or Node jobs. Never kill
  processes you did not start.
- **Keep the build under about 60 s** per doc so iteration stays quick. Hard-surface solids are exact and cheap in
  voxels; use `add_solid` for most parts, and `groupDetail` for any rigid SDF part.
- Units are metres, +Y up, the unit faces +Z, its left is +X. Real-world scale as given below.
- Every moving part is a bone with a `set_joint` (hinge or slide with honest limits). Every part is rigid. There is no
  soft skin on these units unless it is a deliberate cable or boot.

## Shared look

One faction, so the three read as a set: bone-white armour `#c9c6bb`, graphite `#2c3036`, gunmetal `#4a5058`, signal
orange `#e8622a` accents (used sparingly: hazard chevrons, unit marks), cyan glow `#3fe0ff` for sensors and energy seams.
Define these as named materials. Faceted, chamfered armour, visible mechanism at the joints (rams, drums, hinges,
bolts), panel seams. It must read as a designed vehicle from its silhouette and at close range, not as a box blockout.
Aim for at least 60 distinct solids per unit, and spend them where the eye goes.

## Fixing the tool

Finding the tool's limits is half the assignment.

- Log **every** shortcoming you hit in `scifi/SHORTCOMINGS.md` (append; earlier builders' entries stay): what you tried,
  what happened, the impact, and the status: `FIXED` (with what changed), `WORKAROUND` (with the workaround), or `OPEN`.
- **Fix it in the tool** when it blocks the unit or forces a bad result, and the fix is general (useful for any
  mechanical model). Do not special-case one model. Small annoyances with a clean workaround can stay as WORKAROUND.
- A tool fix means: the code in `core/`, the op's params and summary in `core/ops.js` (so `guide` documents it), a short
  README entry, and a regression test in `tools/test.mjs`. The MCP tools hot-reload after a `core/` edit.
- Earlier builders may already have added features. Read `scifi/SHORTCOMINGS.md` first and use them.
- Run `npm test` once when you finish, after your last tool change, and report the result honestly. The baseline passed
  before this work began unless `scifi/BASELINE.md` says otherwise. If you broke something, fix it.

## Verification bar

Do not claim anything you have not measured or looked at.

- Look at renders of every clip at several times, from angles that show the mechanism (`focus`, `view`, `zoom`).
- Write `scifi/<doc>.verify.mjs`: it loads the built doc through `core/` and tests this unit's acceptance numbers below,
  printing PASS/FAIL per item. Reuse the solver, do not re-implement it.
- `node tools/glbcheck.mjs models/<doc>.rig.json` must agree with the solve.
- Clips that chain must join: the last pose of one equals the first pose of the next (max bone position error under
  1 mm, rotation under 0.5 degrees). Looping clips must close the same way. Test this in verify.
- `check` score at least 85, or explain every remaining problem. Clash reports between parts that are meant to nest
  must be looked at and justified, not ignored.
- Export `out/<doc>.glb`. Save contact sheets to `out/scifi/<doc>_<clip>.png` (6 to 8 frames of the clip in one image;
  write one shared helper `scifi/filmstrip.mjs` if it does not exist yet, using `sharp` from node_modules).
- Write `scifi/<doc>.md`: what the unit is, bones/solids/tris, clips with durations and which chain, verify results,
  known weaknesses. Keep working notes in `scifi/<doc>.notes.md` so someone else can continue.

## Unit 1: tank, doc `scifi_tank`

About 7.0 m hull length, 3.6 m wide, 2.7 m to the turret roof. A low wedge hull with sloped armour, track guards and
skirts, a flat angular turret, and one long, thick main gun reaching about 3.5 m past the bow.

**The trick.** The main gun is built lengthwise from two half-barrels (`barrel.L`, `barrel.R`) that meet on the vertical
centre plane, held shut by locking collars. Each half has a channel in its flat inner face with a slimmer autocannon
tube nested in it. To go anti-air: the collars unlock and slide back; the halves part sideways on rails or a spreader
yoke (the linkage must be visible, nothing floats); the inner tubes telescope out past the muzzle; the mount elevates
steeply; a fire-control radar rises from the turret and spins.

**Running gear.** Per side: drive sprocket, idler, at least 5 road wheels on hinged trailing arms, return rollers, and
real individual **track links** that circulate round the loop.

**Clips:** `idle`; `drive` (looping, links circulate seamlessly, wheels and sprocket turn at the matching speed);
`fire_main` (barrel recoil, hull rocks on its suspension); `split` (main gun to AA, at least 4 readable stages, 2.5 to
4 s); `aa_track` (aim follows a sky target through `add_aim` or equivalent); `aa_fire` (alternating recoil of the two
tubes); `merge` (back to the main gun).

**Acceptance numbers:**
- Closed: seam between the halves at most 8 mm; from the front and top it reads as one round barrel; the two halves'
  outer surfaces lie on one cylinder.
- Open: at least 0.25 m of clear air between the barrels along their length; every barrel part remains mechanically
  connected through a visible linkage.
- Elevation in AA mode at least 70 degrees with no part passing through the turret or hull.
- `drive`: link speed equals wheel rim speed within 2%; consecutive links never separate by more than 15% of the pitch;
  no link penetrates a wheel or the hull; the loop closes.

## Unit 2: VTOL jet, doc `scifi_vtol`

About 15 m long, 12 m span in cruise. A blended, stealth-faceted fuselage with a real canopy, canted tails, wing-mounted
tilting engine nacelles, and a tail nozzle that vectors.

**Moving flight surfaces.** Wings sweep on root pivots: swept back in cruise, swinging forward to near straight for
hover so the lift sits around the centre of gravity. Nacelles tilt from horizontal to pointing down, with spinning fans
and fan-blade detail visible in the intake. The tail nozzle vectors down, and a door opens for it. Also elevons or
flaps, rudders, and tricycle landing gear with retraction linkage, doors and sliding oleo struts. An openable canopy.

**Clips:** `cruise` (loop, surfaces trim gently, fans spin); `to_hover` (ordered: slow, sweep, tilt, doors, nozzle, gear
down); `hover` (loop, small station-keeping motion, thrust trim); `land` (descends onto gear, oleos compress, engines
spool down); `parked` (canopy opens); `takeoff` (engines spool, oleos extend, rises, gear up); `to_cruise` (back to
cruise). `root` motion goes on a root bone so the height is real.

**Acceptance numbers:**
- Hover: each nacelle's thrust axis within 3 degrees of straight down; the tail nozzle within 5 degrees of down; the
  combined thrust points balance around the centre of gravity (the mean of the thrust points within 0.3 m of it in
  plan view).
- Cruise: wing sweep at least 35 degrees and nacelles level within 2 degrees.
- No wing, nacelle, door or gear passes through another part anywhere in any clip (explain any exception).
- All wheels touch y = 0 within 1 cm at touchdown and while parked; gear fully inside its bays with doors shut in
  cruise.

## Unit 3: walking robot, doc `scifi_walker`

About 3.4 m tall. Two digitigrade or strongly jointed legs, broad armoured torso, a low sensor head, heavy forearms.

**The trick.** It folds into a near-spherical armoured ball about 2 m in diameter: armour plates on the limbs, torso and
head are made so that **in the folded pose** they are patches of one sphere, helped by hinged flaps that swing out to
close gaps. In the standing pose those same plates read as ordinary chunky armour. Then it launches: the ball spins up,
legs kick or a catapult mechanism fires, it flies a ballistic arc spinning about its own centre, hits the enemy, rebounds
and unfolds. Use a separate `ball` pivot bone at the ball's centre so spin happens about the centre, and give the clips
real root travel.

Authoring plates in the folded pose is likely to need a way to place geometry "as seen in pose X" on a bone. If so, add
it to the tool as a general feature.

**Clips:** `idle`; `walk` (biped `gait_clip`, planted feet, torso motion, arm swing); `fold` (2 to 3 s, staged, feet
leave the ground only at the end); `charge` (loop, ball spinning on the spot, glow seams pulse if possible); `launch`
(catapult kick, ballistic flight, about 10 to 12 m forward, 2 to 4 full turns); `impact` (hit, bounce, settle);
`unfold` (ball back to standing, the reverse in feel but not a mirror).

**Acceptance numbers:**
- Folded: cast at least 500 rays from the ball centre at the posed mesh: at least 97% hit armour within 0.92 to 1.06
  times the ball radius; nothing sticks out past 1.08 times the radius.
- `walk`: planted feet slide under 1 cm and stay on y = 0 within 1 cm; no foot passes through the other leg.
- `launch`: the centre follows a parabola within 3 cm RMS; the ball's lowest point never goes under the ground.
- Spin is about the ball centre: the centre stays on its path while the ball turns.
- The fold and unfold do not leave plates passing through the torso in a way visible from outside (look at this, and
  explain what you accept).
