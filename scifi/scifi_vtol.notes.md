# scifi_vtol: working notes

The report is `scifi_vtol.md`. Tool problems are in `SHORTCOMINGS.md`, entries 22 onward.

## Rebuild and test

```
node scifi/scifi_vtol.gen.mjs                    # writes models/scifi_vtol.rig.json, under 1 s
node scifi/scifi_vtol.verify.mjs                 # 1 to 2 minutes. --fast = 10 clash poses per second, --overlaps lists every pair, loose part, open joint and low plate
node scifi/scifi_vtol.verify.mjs --balance       # stops after the size, mass and balance tests, a few seconds
node scifi/quickcheck.mjs scifi_vtol             # check score and one line per problem, about 26 s
node tools/glbcheck.mjs models/scifi_vtol.rig.json
node scifi/filmstrip.mjs scifi_vtol <port> --views scifi/scifi_vtol.views.json   # port from the MCP `info` tool
```

Export with the MCP `export_glb` tool. Do not edit the JSON: everything comes from the generator.

## Structure

- `root` (height, plus z on the ground, through clip `root` keys) > `body_pitch` > `body_roll` (both at `CG`) > `airframe`, which carries all fixed parts.
- `wing.L/R` > `flap`, `elevon`, `slat`, `pylon` (follows the wing at -1) > `nacelle` > `fan`, `plume`.
- `stab.L/R` tailplanes, `abrake.L/R` airbrakes, `rudder.L/R`, `canopy`, `tdoor.L/R`.
- `sw1 > sw2 > sw3 > plume_t`: the swivel.
- Gear, `mg.L/R` and `ng`: strut > `_oleo` (slide) > `_wheel`. `_bu > _bl` is the brace, `_tu > _tl` the torque link, both closed by IK onto controls `_bt` and `_tt`.
- Doors: `mdoor_a`, `mdoor_b`, `ndoor`. Rams: `swp_ram`, `tilt_ram`, `can_ram`, `ab_ram`, `mg_ram`, `ng_ram`, `mda_ram`, `mdb_ram`, `nd_ram`.
- The generator fills lists by kind and emits materials, bones, joints, constraints, solids, clips in that order. `addTo()` unions small same-colour plates into one part.

## Numbers that are tied together

- **Balance:** `(2 x nacelle z + nozzle exit z) / 3` must sit near the budget CG. Nacelle z in hover is `WING.z + PYLON_UV` rotated by `SWEEP_HOVER` + `NAC_OFF[2]`. The nozzle exit in hover is at `SW_Z1`. After changing mass or geometry run `--balance`, then set `CG` to the printed budget CG (it is the pitch and roll pivot).
- **Wing over the CG:** the wing area centre must be nearer the CG in hover than in cruise. That is what keeps `WING.z` this far aft.
- **Wing slot and main bay:** the slot behind the wing root must stay ahead of `BAY.z1` where the bay roof is above the slot floor (x under about 1.9). That is why `GEAR_M_P[2]` is -2.0.
- **Stations 8 and 9** (z -1.15, -2.75) must stay identical below the chine and enclose the main bay, and stations 3 to 5 must keep a straight belly: the bay doors are flat plates lying on those facets (`belly()`, `lowerFacetY()`).
- **Main gear:** `L0 = pivot y - tyre radius - static extension`, so root 0 puts the wheels on y = 0. The stowed wheel centre is at x = 2.3 - L0, so a longer leg makes the two wheels meet.
- **Tip joint:** `POD.r` < `BEAM[0]`. Ram line at 0.72 inboard of the trunnion runs between the beam and the cowl, with about 1 cm to spare on each side. The rail radius `RAIL_R` and `RAIL_TOP` set the roller position; the arc is computed from the sweep limits.
- **Sweep ram:** `CRANK.r`, the anchor 1.25 m behind the pivot and the lengths 0.86 of the bind distance are matched to the -9 to 46 degree range.
- **Tilt ram:** horn and anchor both stay below the trunnion so the ram never crosses it. Pin distance 2.2 to 1.2 m is near the limit of a two-part ram.
- **Plates:** `plateOn`, `stripOn` and `chevron` lift by the facet's bulge. Keep them off the wing-slot band of side facet 2.
- **Clips:** every trim is measured from its value at t = 0, so clips join. Fan keys scale to whole turns. Root z in contact clips follows pitch and main oleo length.

## Ideas not done

- Forward root travel with a matching world offset between clips.
- Curve-driven `follow` for the swivel, and a contact constraint for the oleos.
- A boarding ladder, weapon bays, wing-slot seals, tail door rams, fairings over the sweep cranks.
- Moving the contact graph and mass budget into the tool (SHORTCOMINGS 36, 37).
