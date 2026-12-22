# scifi_walker: working notes

The report is `scifi_walker.md`. Tool problems are in `SHORTCOMINGS.md`, entries 39 onward.

## Rebuild and test

```
node scifi/scifi_walker.gen.mjs                  # writes models/scifi_walker.rig.json, under 1 s
node scifi/scifi_walker.verify.mjs               # about 2 minutes. --noclash skips the fold overlap pass, --clash lists pairs
node scifi/scifi_walker.verify.mjs --ball        # shell coverage only, seconds
node scifi/scifi_walker.verify.mjs --fit         # what reaches past r 0.905 when folded, and where the rays miss
node scifi/quickcheck.mjs scifi_walker           # check score and one line per problem, about 30 s
node scifi/clashlist.mjs scifi_walker [clips]    # every pair check would count, per clip (check shows only the worst)
node tools/glbcheck.mjs models/scifi_walker.rig.json
node scifi/filmstrip.mjs scifi_walker <port> --views scifi/scifi_walker.views.json   # port from the MCP info tool
```

Export with the MCP `export_glb` tool. Everything comes from the generator: do not edit the JSON.

## Structure

- `root` (root motion) > `ball` (hinge x at the ball centre: all spin) > `torso` (roll) > `waist` (yaw) > `hipy` > `hip` > `thigh` > `shin` > `tarsus` > `foot` > `toe`.
- `torso` > `clav` (slide on the rail) > `uarm` > `farm` > `hand` > `claw`. `torso` > `neck` (slide) > `head_yaw` > `head`. `torso` > `ram1` > `ram2`. `lamp_*` slide radially.
- Lames are hinges through the ball centre, made by `flap()` / `lame()`: `tail`, `keel_f`, `keel_r` on `waist`; `cheek`, `collar` on `torso`; `sh_f`, `sh_a` on `farm`; `kneel` on `shin`; `toel` on `foot`.
- Emission order: materials, bones, joints, constraints, poses, solids, clips. Only the folded pose has `limits: true`.

## Numbers that are tied together

- **Shell layout:** `LAT` bands and the longitude breaks in the `plate` calls must tile the sphere. Main plates are at `R`, lames at `R2`. A lame reaches `OVER` degrees under its neighbour.
- **A lame's swing must keep it under its own main plate and clear of the other lames there.** Forearm: fore and aft lames travel 13 degrees and leave lon 80 to 97 free for the shield rib.
- **Interior limit:** in the folded pose structure must stay inside about r 0.905 where a lame runs (`--fit` lists offenders). The rest may reach 0.945.
- **Folded joints** come from `LF` and `AF`, the leg and arm joint positions inside the ball. The tarsus takes the short way (`+120`) and swings through the straight position.
- **`CROUCH`:** how far the body sinks with feet planted. `thA` 8 keeps the tarsus near vertical, which keeps the hock plate off the shin. Deeper crouches brought plate clashes back.
- **Launch:** `LAUNCH` is solved from the hit point. Ram length must cover `ext0 + S` (1.05 m, available 1.12 m). The firing angle is `beta`; the ball is held there because the ram points along the launch line.
- **Ground height:** the ball rests at `RG`. Raised detail must stay below `RG - R` = 9 mm, or the rolling ball goes under the ground.
- **Clip joins:** `impact` ends a whole number of turns behind where `launch` ended, less `angle0`, so `unfold` starts with the ball upright.

## Tried and dropped

- Hinged keel flaps hanging between the legs, then side-swinging keel halves: both collided with the knee lames. Fore and aft halves work except for the knee pin (see the report).
- Tarsus folding the other way (-240): it swept the foot through the thigh and hip.
- Toes-up foot rotation (-254): toes ran through the hock plate.
- Knee and hock rams: the travel ratio is too big for a ram that also fits inside the ball.

## Ideas not done

- Relief slots in `keel_f_plate` for the knee pins, cut from the pin's swept path, would clear the last two warnings. Coverage has about 1% to spare.
- Guide rails for the lames. An animated emissive channel in the tool for the seam pulse.
- A target prop for `impact`.
