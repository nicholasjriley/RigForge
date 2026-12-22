# Rig Forge shortcomings found building the sci-fi units

Append only. Each entry: what was tried, what happened, the impact, the status (`FIXED` with what changed, `WORKAROUND`
with the workaround, `OPEN`). Regression tests for the fixes below are in `tools/test.mjs` ("tracks (add_track)...").

## Unit 1: scifi_tank

### 1. No way to build a track, chain or belt: FIXED
- **Tried:** the brief's plan, keying every link bone per frame from the generator.
- **Happened:** 160 links x 138 frames x position and rotation is roughly 44,000 keys for `drive` alone, and the same again
  for any clip where the suspension moves. Links would not follow a moved wheel, and every clip that rocks the hull would
  need the track re-baked by hand.
- **Fix:** new op `add_track` (`core/mech.js`, solver `solveTrack` / `trackPath` / `trackLinks` in `core/rig.js`). Links
  circulate round pulley bones, the loop is recomputed each frame from the real pulley positions, one keyed hinge drives
  it, and other hinged pulleys spin at belt speed. `drive` went from about 44,000 link keys to 2 keys per side. Documented
  in ops and README.

### 2. A taut belt cannot bend away from a pulley: FIXED (found through verify)
- **Tried:** road wheels riding up over bumps while the belt followed all of them.
- **Happened:** links kinked backwards round the raised wheel, the track length changed, links jammed (338 cm^3 of overlap
  with neighbours) and cut into tyres.
- **Fix:** `trackPath` now drops any pulley the belt would have to bend away from and re-solves, which is what a taut
  track does. **Consequence for authors:** to make a wheel carry the track, press it down. The tank's `drive` terrain is
  therefore dips, not bumps. Return rollers must be crowned or they get bridged.

### 3. One-hinge suspension arms could not use IK: FIXED
- **Tried:** `add_ik` on a single trailing-arm hinge with the wheel as tip, so hull motion would not need arm keys.
- **Happened:** a one-hinge chain cannot reach a 3D point: the wheel's fore-and-aft shift showed up as a permanent miss.
- **Fix:** `add_ik axes:'y'` (any subset of x, y, z). Only those world components count. Keying the target's `y` runs a
  wheel over terrain.

### 4. Constraints were all-or-nothing per clip: FIXED
- **Tried:** `add_aim` for `aa_track`, with keyed gun moves in `split` and `fire_main`.
- **Happened:** the aim runs in every clip, and `ik:false` also turns off the suspension IK.
- **Fix:** `add_clip disable:[constraint names]`.

### 5. The joint-limit clash test ignores mechanism order: FIXED
- **Tried:** barrel halves that may only part after the collars have slid clear.
- **Happened:** `check` tested each joint alone from the bind pose, so it reported the halves ramming their own locked
  collars and suggested limiting them to 2% of their travel.
- **Fix:** `set_joint interlock:{bone: value}`: joints that must already be there. `clip-clash` still tests the real sequence.

### 6. `check` was slow and its report too big for a vehicle: FIXED
- **Happened:** 768 rigid parts is about 295,000 pairs per pose tested one by one, and the MCP `check` result came back at
  111,000 characters (the tool refused to return it), most of it the per-part list.
- **Fix:** sweep-and-prune over posed bounding boxes (`boxPairs` in `core/mech-check.js`), about 8 s for the whole tank.
  The report keeps the 12 largest parts once there are more than 40. Links of one track are no longer tested against each
  other (they share pins by design); `scifi_tank.verify.mjs` tests neighbouring links exactly, in the real `drive` clip.

### 7. The viewer showed frame 0 at `t = duration`: FIXED
- **Happened:** `render {clip, t: 3.8}` on a 3.8 s clip showed the bind pose: `mixer.setTime` wrapped. It looked as if the
  clip did nothing.
- **Fix:** `web/view.js` clamps just inside the end, so the last pose is what you see.

### 8. `glbcheck` mis-measured one-shot clips: FIXED
- **Happened:** `merge` reported a 72.8 m "between keys" error. When a key sample landed exactly on the end of a one-shot
  clip, the mixer action finished and paused, so every later sample read frame 0.
- **Fix:** `tools/glbcheck.mjs` resets the action before each measuring pass and now names the worst bone between keys.

### 9. A boolean keeps one colour: WORKAROUND
- `boolean` union gives the result the target's colour and material. A track link therefore cannot be one solid with a
  rubber pad and a steel carrier. **Workaround:** two solids per link (`_pad`, `_core`), so 320 of the 768 parts are link
  halves. Per-primitive colours through CSG would halve the part count.

### 10. No instancing of a solid onto many bones: WORKAROUND
- Every link repeats its geometry ops, 8 per link. It works (the doc is about 400 KB and builds in under a second) but
  the GLB holds 160 copies of the same mesh: 18 MB, mostly unwelded flat-shaded vertices.
- **Workaround:** none needed for correctness. A real instancing path (`EXT_mesh_gpu_instancing` or shared accessors for
  identical parts) would cut the file several times over.

### 11. No gear or follower relation between joints: WORKAROUND
- A spreader rail's moving stage must travel half as far as its barrel half. There is no "this joint = ratio x that joint",
  so the generator keys both, and a hand edit could desynchronise them. `add_track` covers pulleys only.

### 12. `render focus` frames the bind pose: WORKAROUND
- `focus` by bone or part uses bind-pose positions, so a part that has moved (a raised gun) falls outside the frame.
  **Workaround:** `focus:{at:[x,y,z], radius}` at the posed location.

### 13. No per-clip bake rate: OPEN
- Clips bake at a fixed 30 fps. The main gun recoils 0.42 m in 0.05 s, so playback between two baked keys can be up to
  about 5 cm from the solve (`glbcheck` "between keys"). On the keys themselves it matches. A per-clip `fps` would fix it.

### 14. Track length is not conserved: OPEN
- The solver spreads the links evenly over whatever the loop length is, and there is no tensioner solve. In `drive` the
  length moves within about 0.2%, so link pitch breathes by the same amount (well inside the 15% limit, but not physical).
  An idler that takes up the slack would need a length constraint in `add_track`. (Fixed later: see 15.)

### 15. Track length was not conserved (entry 14): FIXED
- **Happened:** an independent review measured link speed per frame and found up to 3.74% error against the wheel rims. The
  earlier test had looked at one frame. The loop breathed between 15.191 and 15.225 m.
- **Fix:** `add_track tensioner:<bone>`. A slide or hinge bone carrying a pulley is solved every frame to hold the bind
  length (`solveTrack` in `core/rig.js`). `check` reports `track-tension` if the joint's limits stop it. The tank's loop is
  now 15.2000 m in every frame.

### 16. The belt was pinned at an arbitrary point of the loop: FIXED
- **Tried:** the tensioner alone. The length became constant but link speed was still 4.18% off.
- **Happened:** link positions were counted from wherever the path started, so any wheel moving between that point and a
  link pushed the link along. Pinning at one road wheel was no better (8.8%): its contact point rolls round the wheel as
  the wrap changes.
- **Fix:** `add_track anchor:[pulleys]`. The belt is pinned on the average contact point of those pulleys, and if the loop
  changes length the links spread from there. Default remains the drive pulley. With all road wheels listed the tank's
  worst frame is 1.61% in world speed and 0.97% along the link.

### 17. `clip-clash` sampled 12 poses per clip: FIXED
- **Happened:** two collars ran through each other for 0.17 s in `merge`, between samples 0.3 s apart. `check` said 0 clashes.
- **Fix:** 30 samples per second, 12 to 150 per clip (`clipSamples`). `pairOverlap` remembers each pair's last relative
  placement, so parts that did not move cost nothing. **Cost:** the tank's full `check` went from about 10 s to 41 s.

### 18. Nothing tested piston travel: FIXED
- **Happened:** the elevating rams pulled apart at the joint limit and the recoil rods ran 23 cm past the far pin. `check`
  was silent because the piston halves are excluded from clash tests.
- **Fix:** `add_piston` records its lengths and `check` reports `piston-travel` for a piston that pulls apart or runs past
  its far pin, in any clip or at any joint limit.

### 19. `check` subtracts the bind-pose overlap: WORKAROUND
- **Happened:** a part built permanently inside another (a suspension pin through the idler crank, 1,723 cm^3) is invisible
  to `check`, because only overlap beyond the bind pose counts.
- **Workaround:** `scifi_tank.verify.mjs` measures absolute overlap in every clip and accepts only pairs named, with a reason
  and a volume limit, in `scifi_tank.nested.mjs`. A general `nested` declaration in the tool would let `check` do this.

### 20. No test that a mechanism is connected: WORKAROUND
- **Happened:** the breech floated free in anti-air mode and every check passed. Bones only say what follows what, not what
  physically touches.
- **Workaround:** verify walks part contacts outward from the turret in 12 poses with Manifold `minGap`. It would be
  useful as a general `check` option, given a list of root parts and a tolerance.

### 21. A joint's limit cannot depend on another joint: OPEN
- `interlock` poses other joints for the limit test, but the solver has no conditional limit. The tank's gun may go to -4
  degrees when closed and must stay at or above 0 when parted. The clips respect that, and nothing enforces it.

## Unit 2: scifi_vtol

### 22. No gear or follower relation between joints (entry 11): FIXED
- **Tried:** the wing sweeps 42 degrees and the tip nacelle must keep pointing ahead, so its pylon has to turn the opposite way by
  exactly the wing's angle. Keying both, as the tank did with its spreader stages, would let a hand edit put a nacelle out of line.
- **Fix:** `set_joint follow:{bone, ratio, offset}` (`Pose.syncFollowers` in `core/rig.js`, documented in `core/mech.js` and README).
  Own keys are a trim, the follower's limits clamp and are reported, an IK-solved leader works, `mirror` maps the name. Measured:
  nacelles 0.00 degrees off the flight path in every `cruise` frame. Tests in `tools/test.mjs` ("set_joint follow").

### 23. No see-through material: FIXED
- **Tried:** a real canopy with a cockpit under it.
- **Happened:** every surface was opaque, so the brief's canopy could only be a painted lump.
- **Fix:** `opacity` on materials and solids, exported as glTF alpha blend, and the viewer keeps it (`web/view.js` used to force
  opacity 1 in every shaded view). Also used for the thrust plumes.

### 24. The limit test tore closed linkages apart: FIXED
- **Tried:** folding gear braces and torque links as two-bone `add_ik` chains whose targets ride on the strut and the piston.
- **Happened:** `check` moved each link to its limits alone and left the IK off when it moved the strut, so the loop came apart in
  every test: 18 `clash` entries on the link joints alone, for a mechanism that worked in the clips, and most of the limits it proposed kept under 11% of the travel.
- **Fix:** the limit test now solves IK chains whose target has a parent bone, skips the links of those loops, and skips followers
  (their leader's test moves them). World-target chains stay off as before, so legged rigs are tested as they were.

### 25. A planar closed loop can land on the wrong branch: WORKAROUND
- The solver has no memory between frames and starts from the keyed pose, so a two-link brace seeded from bind may fold the other way.
- **Workaround:** the generator solves each loop analytically, keys those angles as the seed and sets joint limits from the sampled
  range. IK then only polishes: worst residual 0.009 mm over all clips. A built-in two-link solve with a declared bend side would remove the keys.

### 26. `follow` is linear, the swivel nozzle is not: WORKAROUND
- A three-bearing swivel stays in the vertical plane only if its first bearing follows a non-linear function of the middle one.
- **Workaround:** `swivelAt()` in the generator computes all three angles and keys them at 15 per second. A hand edit of one bearing
  would swing the nozzle sideways. A `follow` with a curve (a table of leader to follower values) would cover this.

### 27. Nothing keeps a wheel on the ground: WORKAROUND
- A one-axis `add_ik` on the oleo would hold the wheel at y = 0, but the same constraint is unreachable in the air (false `ik-reach`) and
  meaningless once the strut has swung up. There is no "only while in contact" constraint.
- **Workaround:** the generator computes the oleo extension from root height and pitch. Measured at most 8.8 mm from y = 0 after first
  contact. Changing the height keys means regenerating, not editing the clip.

### 28. No loft solid: WORKAROUND
- A fuselage is a run of cross-sections. `hull` of a whole body would fill its waist, so each pair of stations is a hull and they are
  unioned (12 booleans). This suits a faceted body. A `loft` kind through section polygons would be shorter and could go concave.

### 29. No way to author a part in another pose: WORKAROUND
- The gear is modelled stowed at bind, so that doors and bays close flush at bind and `check` starts from a clean pose, but it is easier to
  think about deployed. **Workaround:** a strut frame (`G(a, b, n)`) that places everything along the strut in stowed coordinates. The hinge
  sweep of the canopy well is made from rotated copies of the canopy points. The brief's Unit 3 will want this as a real feature.

### 30. Piston eyes count as clashes with their own mounts: WORKAROUND
- `add_piston` puts a sphere at each pin. A lug modelled through the pin is reported when the piston swings.
- **Workaround:** every lug and bracket stops at the eye's surface. A mount option on `add_piston` that builds a matching clevis would look better.

### 31. The `check` result is too long to read on a vehicle: WORKAROUND
- The MCP result for this doc was tens of thousands of characters, mostly flex and clip tables for rigid parts that cannot stretch.
- **Workaround:** `scifi/quickcheck.mjs <doc>` prints the score and one line per problem.

### 32. Contact sheets lose a flying model: FIXED (helper)
- With 14 m of root height a fixed camera shows a speck. `scifi/filmstrip.mjs` now takes `follow:{at, radius}` in a view: the camera rides with the
  clip's root motion.

### 33. `check` still subtracts bind overlap (entry 19): WORKAROUND
- As on the tank, `scifi_vtol.verify.mjs` measures absolute overlap at 30 poses per second and accepts only pairs named in `scifi_vtol.nested.mjs`.

### 34. Thin panels turned into sawteeth in renders: FIXED
- **Happened:** the review saw jagged edges on hull panels at normal viewing distance. The viewer used a fixed near plane (1 cm, and 1 mm for shots), which leaves millimetres of depth resolution at 30 m, about the height of a raised panel.
- **Fix:** `fitDepth` in `web/view.js` sets near and far from the camera distance, in both shot and interactive views. Test in `tools/test.mjs`; README entry. A second cause was in the generator: plates on non-flat facets were partly buried, so they are now lifted by the facet's bulge and verify measures their stand-off.

### 35. The contact-sheet follow camera did nothing (entry 32 was wrong): FIXED (helper)
- **Happened:** `scifi/filmstrip.mjs` passed `focus:{at, radius}` to `core/render.js`, which only understands `box` and `bones`; the MCP tool is what converts `{at, radius}`. The focus was dropped without an error, so flying clips were framed on the whole scene. Entry 32 said this worked.
- **Fix:** the helper now passes a box. `core/render.js` still ignores an unknown focus silently (OPEN, small).

### 36. No mass properties in the tool: WORKAROUND
- **Tried:** the first balance test took the CG from the solids at material density. A model's closed solids say little about mass: the fuselage was 78% of it, and a different distribution failed the test.
- **Workaround:** a named `MASS` list in the generator (item, kg, bone, point) that verify carries through the pose, with fuel flags and sensitivity cases. An `add_mass` op with a CG report in `check` would make this general.

### 37. The contact graph is still written per unit (entry 20): WORKAROUND
- `scifi_vtol.verify.mjs` repeats the tank's walk over Manifold `minGap`, now for all 395 parts and 14 poses, plus a list of named joints. Before it existed, 20 separate groups of parts passed every other test. It belongs in `check`, given root parts and a tolerance.

### 38. Pitching on the ground needs a moving root: WORKAROUND
- Body pitch pivots at the CG, so wheels on the ground skidded 7.5 cm during de-rotation, and nothing reported it. The generator now computes root z from pitch and oleo length. Like entry 27, it would be better as a contact constraint: a planted point that the solver keeps fixed.

## Unit 3: scifi_walker

### 39. No way to author a part in another pose (entry 29): FIXED
- **Tried:** armour that forms one sphere only when the walker has folded, on limbs that end up in very different places.
- **Happened:** solids could only be placed in bind coordinates, so every plate would have needed its transform worked out by hand through the whole chain.
- **Fix:** new op `add_pose` (joint values, or a clip and time) and `add_solid pose:<name>` (`core/ops.js`, `poseWorlds` and `solidManifold` in `core/build.js`). Coordinates and joint refs mean "here, in that pose"; the build carries the solid back to the bind pose on its bone. `boolean` refuses to merge a posed solid onto another bone, `edit_solid set.bone` keeps the transform right, `include` reports posed solids as unsupported. The ball closed on the first render. README section, tests in `tools/test.mjs`.

### 40. The joint-limit test is meaningless for a folding machine: FIXED
- **Tried:** limits that allow the folded angles.
- **Happened:** `check` pushes each joint to its limit alone from bind, so a thigh at its fold angle hit parts that have long moved away by then. About 30 false `clash` warnings, score 0, and advice to cut the travel to 0%.
- **Fix:** `add_pose limits:true`. A joint's limit on that side of the pose is tested with the rig in that pose. `interlock` (entry 5) would have needed the whole fold listed on every joint.

### 41. No way to declare parts that are meant to overlap (entries 19 and 33): FIXED
- **Happened:** telescoping ram stages count as clashing as soon as they extend.
- **Fix:** op `allow_overlap {a, b, why}` with `*` patterns. `check` skips those pairs and returns the list in `mech.allowedOverlaps`. Used only for the catapult ram stages. The absolute-overlap audit of entries 19 and 33 is still not in the tool: `check` still subtracts bind overlap.

### 42. `check` shows only the worst clash per clip: WORKAROUND
- **Happened:** fixing one pair revealed the next, at 30 s or more per round.
- **Workaround:** `scifi/clashlist.mjs <doc> [clips]` lists every pair over the thresholds, per clip, using the same functions as `check`. An option on `check` would be better.

### 43. `ik-snap` fires on clips with no IK and blames the solver: OPEN
- **Happened:** a keyed foot hinge in an `ik:false` clip moving more than 30 degrees per frame was reported as "the solver flipped to another solution". There was no solver involved. It was a real fast move, and I slowed it down, but the message sends you the wrong way.

### 44. An orientation goal that the chain cannot reach shows up only as a small position miss: WORKAROUND
- **Happened:** with the pelvis yawing in `walk`, a leg of pure pitch hinges could not keep the foot pointing ahead. The feet missed by 7.6 mm and slid 15 mm. `check` stays quiet below 1% of leg length and `gait_clip` gives only `maxFootError`.
- **Workaround:** a hip yaw joint in the chain (`hipy`). Miss now 0.03 mm. A residual orientation error in the report would have pointed straight at it.

### 45. Emissive values cannot be animated: WORKAROUND
- **Tried:** glow seams that pulse in `charge`.
- **Happened:** morphs work on flesh only and materials have no animated channel.
- **Workaround:** four glow bars on slide joints rise and sink in slots. A material animation channel (`KHR_animation_pointer`) would allow a real pulse.

### 46. No spherical patch solid: WORKAROUND
- **Workaround:** each plate is a revolved latitude band intersected with two revolved half-spaces, whose profiles carry the edge chamfer. Three solids and two booleans per plate, from one generator function. A `patch` kind would suit any domed armour.

### 47. No per-clip bake rate (entry 13), again: OPEN
- The catapult stroke takes 0.14 s. Between 30 fps keys the ram is up to 3.9 cm from the solve, and the ball is 2.4 cm off at the bounces in `impact`. On the keys it matches.

## The speed-up work (after the three units; see scifi/SPEEDUP.md and the README section "Mechanical audit, parts kit and fast iteration")

### 48. Every unit re-wrote the same audits in its verify script (entries 19, 20, 33, 37): FIXED
- **Fix:** op `mech_audit` (`core/mech-audit.js`), run by check. It covers:
  - connectivity to declared root parts in every pose;
  - overlap at rest that no `allow_overlap` declares;
  - clip seams and loops;
  - planted contacts;
  - ground.
  The measuring is on the 30 fps frames the GLB carries, and each warning names its worst frame. `allow_overlap` takes `max` (cm^3).
- **Proof:** `scifi/seeded-faults.mjs` catches a removed linkage, a buried pin, a 3-degree seam and a sunk hull on the tank, and the
  unmutated tank is clean. On first run the audit also found real faults that the tank's two reviews missed. All were fixed in the generator:
  - skirts 12.5 mm off the hull;
  - bump stops 10 to 14 mm off it;
  - wheel bolts 23 mm off the dished hub face;
  - a return-roller stub 10 mm short;
  - a hatch, a lens and a rail standing off their mounts.

### 49. `check` showed only the worst clash per clip (entry 42): FIXED
- `mech.clipPairs` lists every clashing pair per clip (20 shown, with the total), and the warning names the next few.

### 50. `ik-snap` blamed the solver in clips with no solver (entry 43): FIXED
- A joint no IK or aim moves in that clip (`ik:false`, `disable`) gets an info `fast-key` that says it is a fast keyed move.

### 51. The check report was too long on a vehicle (entry 31): FIXED
- MCP `check {brief: true}`: the score and one line per problem. `check {clips: [...], fast: true}` limits and coarsens the
  expensive clip tests. On the tank a one-clip fast check takes 1.3 s, against about 36 s for a full check. `ms` in every report
  says where the time went.

### 52. Joint-limit tests from a folded pose repeated that pose's own clash for every joint: FIXED
- **Happened:** on the walker, one head-in-neck-guard clash that the folded pose already had was reported for about 20 joints.
- **Fix:** a limit tested from an `add_pose limits` pose is measured against that pose as well as bind.

### 53. A declared overlap over its max was re-reported at every joint limit and clip frame: FIXED
- Motion is blamed only for what it adds past the larger of the allowance and the overlap at rest. An allowance that is already
  exceeded at rest is reported once, by the audit.

### 54. A partial check reported chains naming the left-out clips as unknown: FIXED (found in testing)
- Chains and contacts naming a clip outside `check clips` are skipped. Only names that exist nowhere are warned.

### 55. The full test suite was the only test command (210 s): FIXED
- `npm run test:mech` runs the mechanical sections in 26 s (the full suite takes 120 to 210 s). `--only=<tags>` picks sections, and each section prints its time.

### 56. No shared generator code: FIXED (kit)
- `kit/mech.mjs` holds the doc builder and parts: `wheel`, `clevis` / ear, `ram` sized to its swing, `louvres`, `chevrons`, `lamp`
  and bolts. `kit/verify.mjs` is the harness, with `openUnit` and `U.audit()`.
- The tank generator was ported to the kit with a byte-identical model file.
- The tank verify script went from 351 to 264 lines, and its nesting file went away.
- The kit's ram guard refused an impossible ram in the rover trial before anything was built.

### 57. Viewer opened with `play=1` in the URL shows nothing: OPEN
- `?doc=scifi_tank&clip=split&play=1` loaded (title "ready") but drew no model. The same page without `play=1`, then the Play
  button, works. Not diagnosed. A suspect is the first `clock.getDelta()` covering the whole load time.

### 58. The jet and the walker have audit findings that are not fixed: OPEN
- Audited as copies with declared roots and chains:
  - jet: gear doors and their rams 8 mm off the fuselage; fan rotors touch nothing; 32 undeclared nested pairs (hinge fittings,
    gear pins) that its own nesting list covers;
  - walker: a gyro 18 mm off its core, a neck guard and glow bars that leave their slots, 108 undeclared nested pairs, and its
    known fold clashes.
- Their generators do not declare `mech_audit` yet.

### 59. A long background job sleeps with the laptop: WORKAROUND
- **Happened:** the tank build lost 2 h 5 min to standby, 12:59 to 15:04.
- **Workaround:** request keep-awake before a background run. A closed lid still sleeps.

## Second round of kit units: tracked crane, quadruped walker, tilt-fan dropship (kit/track, crane, fittings, legs, air)

Built to grow reusable parts. Every finding below came from `check` / `mech_audit` on a first draft, and each was fixed in
the kit part, so the next unit gets it right. Units: `scifi/kit_hauler`, `kit_strider`, `kit_dropship` (each score 99, a clean audit, and
verify 15/15, 14/14, 15/15). `npm test` rebuilds all four kit units.

### 60. A return roller under a long span is bridged, and the span's sag then droops through it: WORKAROUND (kit), OPEN (core)
- **Happened:** the hauler's first roller sat 8 mm below the straight sprocket-to-roller-2 line. `trackPath` dropped it as bridged, and
  then the 3.2 m span's sag hung 13 cm down, straight through it. The links ran through the roller axle in `drive`, with 780 clashing pairs.
- **Kit:** `trackUnit` puts rollers on the sprocket-to-idler line, crowned 12 mm, and throws if the solved belt passes inside any roller.
- **Core (open):** after applying sag, `trackPath` should re-test bridged pulleys against the sagged span.

### 61. A linear `follow` cannot sequence a gear door: WORKAROUND (kit)
- A door must open before its leg swings and shut after it is in. Geared linearly, it was half shut as the wheel passed (16 clashing pairs).
- **Kit:** `gearLeg.move()` writes sequenced keys for the leg and door. A `follow` with a curve, which entry 26 also wants, would make this a
  joint property.

### 62. One piston cannot model a long winch cable or antenna: FIXED (kit)
- A piston spans about 1.8:1, and the hook's 0.40 to 1.45 m is 3.6:1.
- **Fix:** `telescope()` makes N segments on slides geared to the leader with ratios (k-1)/N, using `set_joint follow`. They spread evenly at
  any range, and the last one ends inside the part it enters.

### 63. The sided IK target name was not documented: FIXED
- `add_ik` names an implicit target `<base>_target.<side>` (`leg_f.L` makes `leg_f_target.L`), but its summary said `<name>_target`. The kit's leg returned
  the wrong name, and the verify script crashed on it. The op summary now says so.

### 64. `add_piston` takes a colour but no material: OPEN (minor)
- Kit rams therefore export with the default `hard` material instead of the faction's.

### 65. Part flaws the audit found in first drafts, all fixed in the kit
- **Exhaust:** the rain-cap hinge axis was reversed, so opening drove the lid into the pipe. When open, the cap touched nothing until a lug and barrel were added.
- **Hatch:** the lid was buried half its thickness in the roof (1,312 cm^3). The hinge line is now raised by one knuckle radius.
- **Boom:**
  - the heel boss was buried in the house;
  - the heel pin ran through the boom foot;
  - stages sat inside non-adjacent sections (declared);
  - the cable ran through the boom at 55 degrees (fixed with a head piece);
  - a sliding stage hit the ram's rod clevis (shallower root).
- **Mech leg:**
  - a straight knee ram between the pins cut the bent shells (now outboard, on ear lugs);
  - toes followed the ankle slope and went 137 mm into the ground (horizontal forward now).
- **Sensor head:** the box tilted into its base (now a yoke at the head's centre). Its base was buried 6 mm in the mount, and its cheeks
  overhung the base, so the head floated 23 mm.
- **Nacelle:** the tilt drum ran 9 cm into the wing tip. It is now sized from the distance to the structure.
- **Gear leg:** the bay covered only the two end positions, so the axle and fork cut the hull mid-swing. The bay now covers the swept volume. With
  the bay cut, the trunnion touched nothing, so trunnion bearings now sit in the bay walls. The folded wheel poked 3 cm through the shut door (higher pivot).
- **Layout errors caught at authoring time**, before any build:
  - a 70-link track that no idler position could close;
  - a luffing ram with no feasible single-stage stroke (pins found by a search instead);
  - a winch range too long for one cable stage.

## Open issues closed (2026-11-19, "please handle the open issues")

Tests for each: tools/test.mjs, section "open issues (Nov 19)".

### 66. Entries 13 and 47 (no per-clip bake rate): FIXED
- `add_clip fps` and `settings.fps` set the rate. `clipFrames`, export and glbcheck all use the clip's own rate. The tank's
  `fire_main` and `aa_fire`, and the walker's `launch` and `impact`, now bake at 60 fps.

### 67. Entry 21 (a joint's limit cannot depend on another joint): FIXED
- `set_joint when: [{bone, above | below, min, max}]` narrows the range while the other joint is past the threshold. Clamps are
  reported like any limit. The tank's gun may not go below level once its barrels have parted. IK bounds still use the plain min/max.

### 68. Entries 26 and 61 (follow is linear only): FIXED
- `set_joint follow.curve: [[leader, follower], ...]` is a schedule: linear between points, held past the ends.
- `gearLeg` doors now follow their leg on a curve (open, then shut over the last 15% of the fold), so any clip that moves the
  leg moves the door correctly, both ways.
- The jet's swivel nozzle could use it too. Its generator still writes keys.

### 69. Entry 35 (render ignored a focus it did not understand): FIXED
- A focus string (6 numbers = a box, or bone names) works. An unusable object is an error naming the accepted forms.

### 70. Entry 57 (viewer blank with play=1): not reproduced; a framing fault found and FIXED
- On current code `?play=1` draws and animates in the visible pane. The earlier blank was most likely a pane that had not been composited
  yet.
- While testing, the camera framed only the clip's first pose, so the tank's raised AA barrels left the top of the view. A clip with no time
  is now framed over its whole motion (9 samples), changing clip re-frames, and the first animation step is capped at 0.1 s.

### 71. Entry 58 (the jet's audit findings): FIXED
- Piano-hinge barrels now sit on the door hinge axes; the doors had hung an 8 mm door gap off the keel and chine. Fan shafts now reach
  the centre bodies; the rotors had touched nothing. The nose-gear lug now closes on its brace (it stopped 6 mm short). The four nesting rules
  are now `allow_overlap` declarations, and a `mech_audit` was added.
- Score 98, clean audit.
- The walker's findings (a gyro, a neck guard and glow bars standing off their mounts, 108 undeclared nests, fold clashes) are not
  fixed. That build was stopped part way through its fixes at the user's word.

### 72. Entry 60 (a sagging span ran through a bridged roller): FIXED in core
- After sag, `trackPath` puts back any bridged pulley the sagged belt would pass inside, and keeps it. The belt rests on it, and both
  shorter spans droop less. The hauler's original layout now clears roller 1 by 4 mm, where it had run 13 cm through it. The kit
  still crowns rollers by default.

### 73. Entry 64 (`add_piston` had no material): FIXED
- `material` / `rodMaterial`; the kit's `ram` passes the faction materials.

## Refinement pass (2026-11-19, "these newer scifi things are a bit more basic")

New kit module `kit/detail.mjs` (loftHull, platePanels, antenna, grabRail, lightBar, stowageBox) plus greaves and thigh
plates in `mechLeg` and a lip and graphite bands on `tiltNacelle`. Dropship: lofted chined fuselage with windscreen, side
screens, plated flanks, crew door, spine with intakes. Strider: lofted body, plated flanks, chine band, winch pod, straps.
Rover: plated flanks, chamfer band, front wheel arches, bumper on brackets, light bar, deck boxes, antennas, rear handles.
Hauler: plated skirts and slew house, house louvres and work lamps, cab visor, roof light bar, mirror, glacis and rear
plates, tow eyes, pintle, fender boxes, boom hazard stripes. All four score 99, audits clean, verifies pass, GLBs re-exported.

### 74. Placing detail by hand on sloped or lofted faces is the slow part
- Every fitting needs a point on the real surface and its normal. `loftHull` returns facets for that; on hand-built hulls
  the facet quad has to be worked out from the hull's points (rover nose, hauler house sides). A part placed by guess either
  floats (the audit catches it) or is buried (nothing catches it; only a render shows it).
