# scifi_vtol

A blended, faceted VTOL jet. For cruise the wings sweep back 42 degrees on root pivots, driven by rams on the shoulder deck, while pylons at the wing tips
counter-rotate so the nacelles keep pointing ahead. For hover the wings swing forward past straight to -6 degrees, which puts their area over the centre of
gravity. The nacelles tilt to vertical on rams, a ventral door opens and a three-bearing swivel turns the tail nozzle straight down. Tricycle gear unfolds from
sealed bays, on folding braces, with pinned torque links and oleos that shorten as the leg retracts.

All values below were measured by `node scifi/scifi_vtol.verify.mjs` (39 of 39 passed; output in `out/scifi/scifi_vtol_verify.txt`).

| | |
|---|---|
| Size | 14.65 m overall, nose to nozzle exit. Cruise span 12.51 m overall (every part except plumes), 12.43 m over the cowls. Hover span over the cowls about 13.1 m |
| Mass budget | 17,305 kg, full fuel (named list `MASS` in the generator) |
| Wing | 7.09 m^2 of plan area per wing (6.12 m^2 before, same formula) |
| Bones | 100 (including control and piston bones) |
| Solids | 398 |
| Triangles | 37,212 |
| GLB | `out/scifi_vtol.glb`, 9.0 MB |
| Build / check | build 0.6 s, full `check` about 26 s |
| `check` score | 98, no clashes. Remarks: lowest point y = 1.24 at bind (the gear is stowed in the bind pose, which is intended); `root`, `body_pitch`, `body_roll` carry no mesh (intended) |

## How the mechanism works

- **Wings.** Each wing turns on a fixed pin in the shoulder. A sleeve on the wing turns round the pin, comes up through the skin and carries a crank. A ram on the deck drives the crank through the whole sweep range (-9 to 46 degrees). A slot through the shoulder holds the wing root at every angle.
- **Tip joint.** The outer wing is 17 cm thick at the tip and swells into a pod 0.32 m deep. A 0.125 m radius pin goes through it in double shear, with the pylon's two clevis plates 0.39 m apart. An outrigger arm on the pylon carries a roller on a curved rail on the wing, so the joint is also held at 0.5 m radius. The pylon follows the wing at ratio -1 (`set_joint follow`).
- **Pylon and nacelle.** A deep thrust beam runs forward from the pod to the trunnion, 1.82 m ahead of the pin and 1.2 m outboard. The nacelle holds a 16-blade fan on its own bone, stators that reach the centre body, and a sliding plume.
- **Swivel nozzle.** Three segments with bearing faces that are true circles. The middle bearing is tilted 45 degrees. Turning it 180 degrees while the first bearing turns 90 deflects the nozzle 90 degrees down. The generator solves the angles so the axis stays in the vertical plane throughout.
- **Pitch control.** All-moving tailplanes on the booms, 5.47 m behind the cruise CG. Elevons on the wings, 1.63 m behind it.
- **Airbrakes.** Two dorsal panels behind the wing roots, each raised 52 degrees by a ram from its own well.
- **Tail door.** Two clamshell halves close under the duct between the tail booms and hang open for the nozzle.
- **Main gear.** The leg swings inward through 90 degrees. A two-link side brace, pinned to the leg and solved as a closed loop by IK, folds under it. A ram pulls the leg. The oleo shortens by 0.40 m so the wheels fit. Torque links have steel pins at both lugs and at the knee. Two doors per bay, each with a ram.
- **Nose gear.** The same parts, retracting aft, with the torque link between the twin wheels.
- **Canopy.** A glass shell with three frames, hinged at the rear. Two rams run from clevises on the cockpit walls to ears gusseted into the canopy sill. Below it: seat on a pedestal and rails, pilot with neck and shaped helmet, console on a pedestal with three bezelled displays, HUD on posts, stick and throttle.

## Clips

| Clip | Length | Loops | Content |
|---|---|---|---|
| `cruise` | 6.0 s | yes | root at 14 m, gentle pitch, roll and height, elevons, tailplanes, rudders and flaps trim, fans at 5 rev/s |
| `to_hover` | 10.5 s | no | airbrakes out and fans back to 3.3 rev/s to slow, sweep forward, nacelles tilt, tail door, nozzle, bay doors, gear down, descending to 8 m |
| `hover` | 4.0 s | yes | station keeping at 8 m, nacelle, nozzle and tailplane trim, plume length breathes |
| `land` | 7.0 s | no | descent, mains touch first with the nose 2 degrees up, nose settles about the main wheels, oleos compress, engines spool down, plumes shorten near the ground |
| `parked` | 5.0 s | no | fans stop, control check, canopy opens |
| `takeoff` | 8.0 s | no | canopy shuts, engines spool, oleos extend, rises to 8 m, gear up, doors shut |
| `to_cruise` | 8.5 s | no | nozzle stows, door shuts, nacelles level, wings sweep, climbs to 14 m |

**Chain:** `cruise -> to_hover -> hover -> land -> parked -> takeoff -> to_cruise -> cruise`. Joins are 0.000 mm and 0.000 degrees. `takeoff` ends with the gear up, so it leads to `to_cruise`, not to `hover`, whose pose has the gear down.

## Acceptance results

| Requirement | Measured | Result |
|---|---|---|
| Hover: nacelle axis within 3 degrees of down | worst 2.25 degrees, every 30 fps frame, world frame, body motion included | pass |
| Hover: nozzle within 5 degrees of down | worst 1.20 degrees, every frame | pass |
| Hover: mean of the thrust points within 0.3 m of the CG in plan | worst 0.124 m over the loop. Budget CG z 0.437 m, mean of the thrust points z 0.353 m at t = 0 | pass |
| Cruise: sweep at least 35 degrees | 42.00 degrees | pass |
| Cruise: nacelles level within 2 degrees | worst 0.25 degrees, and 0.00 degrees off the flight path in plan | pass |
| No wing, nacelle, door or gear through another part, any clip | absolute volume, 1,477 poses at 30 per second, plumes included, no unlisted pair. 19 pairs accepted by name: pins in their links and hinge pins in the surfaces they carry (`scifi_vtol.nested.mjs`) | pass |
| Wheels on y = 0 within 1 cm at touchdown and parked | parked 0.0 mm. In `land`, at most 9.2 mm after each tyre's first contact (mains 4.27 s, nose 5.07 s) | pass |
| Gear inside bays, doors shut in cruise | 0 of 21,102 gear vertices outside the bay volumes, door angles 0.000 | pass |
| `check` at least 85 | 98 | pass |
| Clip joins under 1 mm and 0.5 degrees | 0.000 mm, 0.000 degrees; loops close the same | pass |

### Balance and how much it depends on the mass assumptions

The CG now comes from a named budget: structure 4,890 kg (28.3%), fuel 5,620 (32.5%), nacelles with pylons 3,020 (17.5%), core engine and tail 2,200 (12.7%), gear 715, systems 660, crew 200. Each item rides on its bone. The figures are my sizing estimates for an aircraft of this class, not engineering data.

| Case | Thrust mean to CG, plan, hover t = 0 (limit 0.3 m) |
|---|---|
| Full, half or no fuel | 0.084 m in all three: the tanks together are centred on the CG (it moves 1 mm) |
| Forward tank dry / aft tank dry / wing tanks dry | 0.019 / 0.184 / 0.080 m |
| Nacelles +25% / -25% | 0.195 / 0.037 m |
| Core engine +20% | 0.018 m |
| Structure +15% | 0.068 m |
| No pilot | 0.043 m |

The test stays inside 0.3 m for nacelle mass from 0.28 to 1.50 times the budget, which is 5.6% to 24.1% of aircraft mass. For comparison only: treating the solids as filled gives an offset of 0.038 m, and a uniform skin gives 0.012 m. Exact pitch balance needs 32.4% of the thrust at the tail and 33.8% at each nacelle.

### Other measurements

- **Wing and CG.** The wing's area centre is 0.15 m ahead of the CG in hover and 0.44 m behind it in cruise, so swinging forward brings the lift over the CG.
- **Tip joint estimate.** About 57 kN per nacelle at 2.18 m from the pin gives 125 kN m, 318 kN per clevis plate and 6.5 MPa of shear in the pin. This covers the pin only. Wing bending and torsion are not analysed.
- **Contact graph.** All 395 solid parts connect to the fuselage through touching parts in 14 poses, at 10 mm tolerance. 33 named joints (canopy rams, torque links, tip pin, roller on rail, sweep rams, airbrake rams) touch within 5 mm in every pose; the largest gap is 4.27 mm.
- **Wheel slip.** At most 0.53 cm of travel while on the ground (it was 7.5 cm). In `land` the body now pitches about the main wheels.
- **Doors.** At least 0.92 s from 5% to 95% of travel, at most 4.18 degrees per frame.
- **Slow stage.** Airbrakes open 52 degrees and the fans fall from 5.04 to 3.33 rev/s before the wings start to move at 1.93 s.
- **Plumes.** The lowest point in any clip is 58.6 mm above the ground.
- **Surface plates.** 152 plates and seams measured by ray against the skin: all stand at least 7.0 mm proud.
- **Linkages.** Closed-loop residual 0.008 mm at worst. 17 rams keep at least 58.1 mm engaged and 27.3 mm of room.
- **`to_hover` stage starts:** airbrakes 0.27, sweep 1.93, tilt 3.66, tail door 5.32, nozzle 6.45, bay doors 7.78, gear 8.91 s.
- **Oleos and fans.** Main oleo 0.400 m extended, 0.149 m at full compression, 0.260 m parked. Fans 5.45 to 0.70 rev/s in `land`, 0.00 to 5.57 in `takeoff`.

**GLB against the solver** (`node tools/glbcheck.mjs models/scifi_vtol.rig.json`, output in `out/scifi/scifi_vtol_glbcheck.txt`): on the 30 fps keys the largest error in any clip is 5.9e-7 m and 0.032 degrees. Between keys the largest differences are 1.57 mm and 8.23 degrees. The 8 degrees is reported on the plume bones, which are round and only slide; I did not trace its cause.

**Contact sheets:** `out/scifi/scifi_vtol_<clip>.png`, 8 frames each, all opened and looked at. Also looked at in close renders: sweep crank and ram, tip pod with roller and rail, open canopy with rams and cockpit, main gear torque link, open airbrakes, tail and tailplanes, top views for the panel artefacts.

## Review findings: what changed

| Finding | Fix | Proof |
|---|---|---|
| Balance relied on a solid fuselage | Named mass budget, CG from it, sensitivity reported | Table above; every budget case passes |
| Sweep moved the wing away from the CG; no pitch authority | Pivot moved from z 2.9 to 0.6, hover sweep -6, main gear moved aft to make room, tail moved 0.45 m forward, tailplanes added | Wing centre 0.15 m from the CG in hover; tailplane arm 5.47 m |
| Canopy rams unattached | Wall clevises, ears gusseted to the sill, extra frame | Joint test |
| Torque links floating | Pins at both lugs and the knee, lugs reach the link ends | Joint test |
| Engine mount not credible | 17 cm tip, 0.32 m pod, double-shear 0.125 m pin, plates 0.39 m apart, roller and rail, deep beam, sweep ram | Tip joint and joint tests, renders |
| Floating parts | Hinge fittings on all surfaces, stators to the core, horn to the cowl, neck, HUD posts, console and seat mounts | Contact graph: 0 loose parts (it was 20 groups) |
| Wheels skid | Root z keeps the wheels planted while the body pitches | Slip test: 0.53 cm |
| Span and ground tests used narrowed part lists | Both now cover all parts. Strakes shortened. Plumes limited by ground height and included in the clash test | 12.51 m; plumes 58.6 mm clear |
| Doors snap | Door moves lengthened to 1.5 s, `to_hover` to 10.5 s | Door test |
| `slow` was only a pitch change | Airbrakes and a fan spool-down | Slow-stage test |
| Sawtooth panels | Two causes, both fixed: the viewer's fixed near plane (tool) and plates partly buried in non-flat facets (generator) | Top renders are clean, stand-off test |
| Grid-like deck, plain cockpit | Fewer, varied hatches, flush intakes, one nacelle heat shield, new cockpit detail, visible sweep mechanism, larger and deeper wings | Renders |

The reviewer suggested a pivot at z 1.0 to 1.5. I went further, to 0.6: at 0.9 the wing centre was still closer to the CG in cruise than in hover. No finding was wrong.

## Exceptions and decisions

- **Root motion is height only in the air.** Clips chain back to `cruise`, so forward travel would have to be undone somewhere. In `land`, `parked` and `takeoff` root z only cancels the wheels' travel from pitching.
- **The nacelles sit 2.78 m ahead of the CG.** The brief's test is the plain mean of three thrust points, so with the tail nozzle 5.8 m behind the CG the nacelles must be about half that distance ahead. Moving the wing aft could not change this, so the pylon carries them forward.
- **The bind pose is not a flight state.** Gear stowed, doors shut, wings straight, nacelles level. No clip uses it.
- **Piston and control bones have no `set_joint`.** They are driven by constraints. Everything else that moves has a hinge or slide with limits.

## Known weaknesses

- The mass budget is an estimate. No part of it comes from a structural design.
- The nacelle's arm from the tip pin grew from 1.30 m to 2.18 m. The joint is much stronger and reads that way, but only the pin is estimated.
- At 7.09 m^2 each the wings are still small next to the fuselage, because the span is limited to about 12 m.
- The sweep cranks and rams stand in the open on the shoulder. They read well but would need fairings on a real aircraft.
- "Connected" in the contact graph means within 10 mm. Door hinge lines, for example, rely on an 8 mm gap and have no modelled knuckles on the fuselage side.
- The tail doors have no rams.
- The oleo contact and swivel schedule are computed by the generator and keyed. Editing a height or a bearing by hand breaks them; regenerate instead (SHORTCOMINGS 26, 27).
- The nose oleo only compresses to its static length at touchdown. The mains go past it.
- The wheels have hinge joints but no clip turns them: this aircraft lands vertically.
- The canopy well is cut wider than the canopy so the frame clears it while opening, which leaves a visible dark margin around the closed canopy.
- Flaps, elevons and slats are plain hinges with no tracks. There is no seal over the wing slot.
- Fans turn 60 degrees per baked frame in cruise, so they strobe when played at 30 fps.
- The armour renders lighter than its `#c9c6bb` under the viewer's lighting, as on the tank.

## Files

- `scifi/scifi_vtol.gen.mjs`: generator (dimensions and the mass budget are named in it)
- `scifi/scifi_vtol.verify.mjs`: acceptance tests (`--fast`, `--overlaps`, `--balance`)
- `scifi/scifi_vtol.nested.mjs`: the parts allowed to sit inside each other
- `scifi/scifi_vtol.views.json`: cameras for the contact sheets
- `scifi/scifi_vtol.notes.md`: working notes
- `scifi/quickcheck.mjs`: one-line-per-problem `check`
- `out/scifi_vtol.glb`, `out/scifi/scifi_vtol_*`
