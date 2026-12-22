# scifi_tank: working notes

How to pick this up. The report is `scifi_tank.md`; tool problems are in `SHORTCOMINGS.md`.

## Rebuild and test

```
node scifi/scifi_tank.gen.mjs                 # writes models/scifi_tank.rig.json (about 2 s)
node scifi/scifi_tank.verify.mjs              # acceptance numbers, about 30 s; --overlaps lists every unaccepted overlap
node tools/glbcheck.mjs models/scifi_tank.rig.json
node scifi/filmstrip.mjs scifi_tank <port> --views scifi/scifi_tank.views.json   # port from the MCP `info` tool
```

Export the GLB with the MCP `export_glb` tool. Everything is regenerated from the generator: do not edit the JSON.

## Structure

- Bones: `root > chassis_heave (slide y) > chassis_pitch (hinge x) > hull (hinge z)`. On the hull: 7 `arm_i` + `wheel_i` per
  side, 3 `roller_i`, `sprocket`, `idler_slide > idler`, 80 `track_NNN` links, dampers, and
  `turret (y) > cradle (-x) > gun (slide z)`. On the cradle: `flap.L/R`. On the gun: `barrel.L/R (slide x) > tube_a > tube_b`
  and `muzzle_door.L/R`, `collar_k (slide z) > latch_k.L/R`, `spreader_k.L/R (slide x)`. On the turret: `mast (hinge x) > radar (roll)`.
- Constraints: `susp_i` (one-hinge IK, y only, target `wheel_target_i`), `track.L/R` (`add_track` with `tensioner: idler_slide`
  and `anchor`: all road wheels), `gun_aim` (turret + cradle at `aim_target`, used only by `aa_track`, disabled in the other
  clips), pistons for dampers, recoil, elevation and mast.

## Numbers that are tied together (change one, recheck the others)

- `LINKS * PITCH` = 15.2 m. The **idler z is solved** so the loop is exactly that long at bind; the carrier holds it there.
- Every spinning part must make a whole number of turns per circulation or `drive` will not close:
  wheel rim `L / (2 pi 8)`, roller rim `L / (2 pi 20)`, sprocket and idler pin circle `10 * PITCH / (2 pi)`.
- `LINK_IN`, `RIM_CLEAR`, `ROLLER_CLEAR` set how close rims come to the links. Links are straight chords, so on any wrap
  their middle comes nearer the pulley than the pin circle suggests; that is why the clearances are 15 to 16 mm.
- Sprocket teeth sit in the windows at **link centres**. They are slim because the belt is pinned on the road wheels and so
  drifts a little against the sprocket.
- Return rollers must stand proud of the line to their neighbours (`ROLLER_TOP`), or the taut belt bridges them.
- Gun section: `R_BORE`, `TUBE_X`, `TUBE_Y`, `CHANNEL_R` share the flat face. The strip between bore and channel is 16 mm.
- `LATCH_OPEN` must stay under 137 degrees or the dog swings into its collar.
- Under the gun, side to side: keel 0.055, guideways to 0.0955, rail bases to 0.235, strakes to 0.225, buffer eyes from
  0.2386. The recoil path passes all of these through the mantlet opening; flaps start at x = 0.24.
- The keel's rear corner, breech and cradle must stay inside about 0.475 m of the trunnion or they hit the well floor at
  mid elevation.
- `elev_ram` lengths are at the tool's 0.95 fraction limit. Engagement at 82 degrees is 47 mm, room at the shortest is 23 mm.
- Parted gun: elevation 0 or more only (the shoes meet the rams below that).

## Clip chain

`idle -> split -> aa_track / aa_fire -> merge -> idle`, and `idle <-> drive`, `idle <-> fire_main`. All of them start and
end on the poses verify compares. `aim_target` is keyed in `split`, `aa_fire` and `merge` only so it also joins.
Order that matters: flaps open before the collars pass the mantlet, doors open before the tubes extend, and in `merge`
the doors close after the tubes are in, the front collar leads, and the flaps close after the collars have gone forward.

## Ideas not done

- Conditional joint limit, so the parted gun cannot depress.
- A gear relation so spreader stages follow the halves (SHORTCOMINGS 11).
- Muzzle flash and tracer effects, ejected casings, a modelled breech.
- Turret-mounted secondary weapon; crew figures.
- LODs: the links are the obvious first thing to merge at distance.
