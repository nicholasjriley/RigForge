# scifi_tank

A low wedge-hulled tank whose single main gun is really two half-barrels held shut by locking collars. On command the
mantlet flaps lift, the muzzle doors flip up, the collars unlock and run back to the breech, the halves part sideways on
spreader rails, two telescoping autocannon tubes come out of channels in the halves' flat faces, the mount elevates to
75 degrees and a radar rises from the turret and spins.

All measured values below come from `node scifi/scifi_tank.verify.mjs` (43 of 43 passed; output in
`out/scifi/scifi_tank_verify.txt`). The same script run on the model as it stood before this round is in
`out/scifi/scifi_tank_verify_before_fixes.txt` (31 of 43, with the tool's new track code already loaded).

| | |
|---|---|
| Size | hull 7.00 m long (fenders overhang to 7.34 m), 3.60 m wide over the skirts, turret roof 2.60 m (roof fittings to 2.71 m, whip antennae to 3.65 m) |
| Gun | muzzle 3.50 m past the bow, barrel radius 0.225 m, one open 160 mm main bore |
| Bones | 287 (160 are track links) |
| Solids | 879 (559 excluding track links) |
| Triangles | 89,568 |
| GLB | `out/scifi_tank.glb`, 20.2 MB |
| Build / check | build 1.0 s, full `check` 41 s |
| `check` score | 99, 0 clashes. Only remark: `root`, `chassis_heave` and `chassis_pitch` carry no mesh, which is intended |

## How the mechanism works

- **Gun section.** Each half is a D-section. Its flat face holds half of the main bore and, above that, a U channel with
  that half's autocannon tube. Closed, the bore is clear from the breech to the muzzle, and doors in the muzzle face hide
  the channels, so the front shows one round bore.
- **Load path.** Turret, trunnions, cradle, two guideways, keel, then breech saddle and yoke. The keel runs from under the
  barrel back to the breech and slides between the guideways in recoil. Rail bases on the keel carry two-stage spreader
  rails, and each half rides them on three shoes. Parked collars sit on the breech sleeve with 4 mm of clearance.
- **Recoil.** Buffer cylinders are fixed to the cradle and the breech yoke pulls their rods out (pins 0.80 to 1.25 m).
- **Elevation.** Two rams with clevis mounts at both ends (pins 0.652 to 1.212 m, cylinder and rod 0.629 m each).
- **Mantlet.** A brow and chin on the cradle, plus two flaps that close the wide slot while the gun is one barrel.
- **Running gear.** Per side: rear drive sprocket (10 teeth), front idler on a sliding carrier, 7 road wheels on trailing
  arms with dampers, 3 return rollers and 80 links. `add_track` solves the carrier to hold the loop at 15.200 m and pins
  the belt on the average contact of the road wheels.

## Clips

| Clip | Length | Loops | Content |
|---|---|---|---|
| `idle` | 4.0 s | yes | engine shiver, turret drifts 2.5 degrees each way |
| `drive` | 4.6 s | yes | one full track circulation, wheels ride through dips, hull answers. In place (no root travel) |
| `fire_main` | 2.4 s | no | 0.42 m recoil and run-out, hull rocks, wheels stay planted |
| `split` | 3.8 s | no | flaps and doors open, unlatch, collars back, halves part, tubes extend, mast up, elevate, radar spins up |
| `aa_track` | 8.0 s | yes | aim constraint follows a sky target: 30 degrees each way in azimuth, 70 to 75 degrees elevation |
| `aa_fire` | 1.2 s | yes | tubes recoil alternately, 0.20 m, three shots each |
| `merge` | 3.6 s | no | back to the main gun, front collar leading, flaps close last |

**Chains:** `idle -> split -> aa_track -> aa_fire -> merge -> idle`, plus `idle <-> drive` and `idle <-> fire_main`.

## Acceptance results

| Requirement | Measured | Result |
|---|---|---|
| Closed seam at most 8 mm | 4.00 mm (0.8 mm at the muzzle brake) | pass |
| Outer surfaces on one cylinder | radius 0.2250 m, max deviation 0.17 mm, each half spans 179 degrees | pass |
| Reads as one barrel from the front | 2 mm depth raster along the axis: opening reaches r 76.4 mm, 0 blocked pixels inside r 70 mm, 0 open pixels outside r 85 mm, 0 pixels showing a tube. Render looked at | pass |
| Main bore open | 140 mm probe from breech to muzzle meets 0.00 cm^3 of any part | pass |
| Open: at least 0.25 m clear air | 0.444 m minimum | pass |
| Open: every part connected | contact graph from the turret outward: all 132 gun and radar parts reached at 5 mm tolerance in 12 poses (closed, six stages of `split`, AA, full recoil, AA firing, two of `merge`). Rail engagement at least 5.5 cm; tube A 2.47 m in its channel; tube B 1.80 m in tube A | pass |
| AA elevation at least 70 degrees | joint limit 82, AA pose 75 | pass |
| Nothing enters anything while elevating | parted gun 0 to 82 degrees, closed gun -4 to 82 degrees, 25 steps each: no unlisted overlap | pass |
| Link speed = rim speed within 2% | **every one of 138 frames, both tracks**: worst 1.61% in world speed, 0.97% along the link in the hull frame. This is the mean over the bottom-run links in each frame | pass |
| All pulleys at one rim speed | 0.000% difference, 3.304 m/s | pass |
| Track length constant | 15.2000 m in every frame | pass |
| Links separate at most 15% of pitch | 3.06 mm, 1.6% of the 190 mm pitch | pass |
| No link penetrates a wheel or the hull | 0.000 cm^3 over all 138 frames | pass |
| Collars never meet | minimum centre spacing 0.160 m against a 0.14 m width, every 1/60 s of `split` and `merge` | pass |
| Pistons engaged and not bottomed | all 19, all clips and joint limits: at least 47.1 mm engaged, at least 22.8 mm of room | pass |
| No part inside another | absolute volume, nothing subtracted, 575 poses: 0 unlisted overlaps. 22 nested pairs are accepted by name in `scifi_tank.nested.mjs` (pins in bearings, piston eyes in mounts, the turret ring in its race) | pass |
| Loops close, chained clips join | at most 0.008 mm / 0.001 degrees | pass |
| `split` 2.5 to 4 s, at least 4 stages | 3.8 s, 6 measured stage starts | pass |

**GLB against the solver** (`node tools/glbcheck.mjs`, output in `out/scifi/scifi_tank_glbcheck.txt`): on the 30 fps keys
the largest error in any clip is 2.0e-6 m and 0.045 degrees.

**Contact sheets:** `out/scifi/scifi_tank_<clip>.png`, 8 frames each, all looked at.

## What the independent review found, and what changed

| Finding | Fix | Proof |
|---|---|---|
| Breech and parked collars connected to nothing | Keel extended to the breech, saddle and yoke added, keel slides in cradle guideways, collar clearance 4 mm | contact-graph test failed with 23 loose parts before, 0 now |
| Link speed off by up to 3.74% | Tensioner and belt pinning added to `add_track` | every-frame test. Holding the length alone was not enough (still 4.18%): the belt also had to be pinned on the road wheels instead of at one point of the loop |
| Collars collide in `merge` | Front collar starts first | 0.089 m minimum spacing before, 0.160 m now |
| Two tubes visible in the bore | New section: true central bore, tubes in channels above it, muzzle doors, dark bore liner | raster and probe tests, front render |
| Rams pull apart | Longer cylinder and rod, clevis mounts, base raised | engagement -87.3 mm before, +47.1 mm now |
| Recoil buffers do not fit | Reversed: cylinder on the cradle, rod pulled by the yoke | room -227.6 mm before, positive now |
| Hidden interpenetrations | Idler crank replaced, latch dogs reshaped with pockets in the barrel, radar stowage well, mast raised, deck panel shortened, inner tube runs in a real bore | absolute scan with a named list |
| Close-range soft spots | Mantlet with flaps, cheek panels, roof and deck vents, grab rails, ribs and housing on the radar's back, strakes under the barrel | renders looked at |

## Exceptions to the brief

- **Track links have no `set_joint`.** Their position comes from the `add_track` constraint. Piston bones and control bones
  are also constraint-driven. Every other moving part has a hinge or slide with limits.
- **`drive` terrain is dips, not bumps.** The wheel targets go down by up to 4.5 cm, so the bottom run briefly goes below
  y = 0 there. A taut track cannot follow a wheel that rises above its neighbours.

## Known weaknesses

- **The parted gun must not go below level.** The elevation joint allows -4 degrees, which only the closed gun may use: the
  spread shoes reach the elevating rams there. No clip does it, but nothing in the rig enforces it.
- The speed test is a mean over the bottom run per frame. Single links near the idler and sprocket differ from it by a
  little more while they change direction.
- The sprocket teeth were slimmed so they stay clear while the belt is pinned on the road wheels. Overlap is measured at
  zero, but tooth centring in the link window was not measured.
- The contact graph proves parts touch or nearly touch (5 mm). It is not a load calculation. The keel runs in its guideways
  with 0.5 mm of side clearance and has no visible retainer against lifting out.
- Between 30 fps keys, fast motion is approximated: up to 5.3 cm in `fire_main` (the recoil) and 3.8 cm in `aa_fire`.
- Spreader stages, flaps and doors follow their keys only. No constraint couples them to the barrel halves.
- From the side the strakes close most of the line under the barrel, but the shoes and rail stations still show between
  them, so the "one round barrel" reading is strongest from the front and top.
- The tubes sit above the centre of each half when deployed, because the bore takes the middle of the flat face.
- The main bore is blind at the sleeve. There is no modelled breech mechanism, muzzle flash, tracer or ejected case.
- The GLB is large for its triangle count: flat-shaded, unwelded vertices and 160 unshared copies of the link mesh.
- The armour renders lighter than its `#c9c6bb` under the viewer's lighting.

## Files

- `scifi/scifi_tank.gen.mjs`: generator (all dimensions are named constants at the top)
- `scifi/scifi_tank.verify.mjs`: acceptance tests (`--overlaps` lists every unaccepted overlap)
- `scifi/scifi_tank.nested.mjs`: the parts allowed to sit inside each other, with reasons and volume limits
- `scifi/scifi_tank.views.json`: camera and frame times for the contact sheets
- `scifi/scifi_tank.notes.md`: working notes for continuing
- `scifi/filmstrip.mjs`: shared contact-sheet helper
- `scifi/SHORTCOMINGS.md`: tool problems found and what was done about them
