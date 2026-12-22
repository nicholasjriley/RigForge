# scifi_walker

A 3.4 m digitigrade walker with a broad domed torso, a low sensor head and heavy shielded forearms. It folds into a closed armoured ball 2 m across, spins up, stops at a set angle, fires a catapult ram into the ground, flies about 11 m in a ballistic arc while spinning about its own centre, hits its target, bounces, rolls to a stop and stands up again.

All values below were measured by `node scifi/scifi_walker.verify.mjs` (29 of 29 passed) and `check` when it was built (Nov 2026).

> **Re-checked 2026-12-19: `check` now scores this model 22, not 87.** The clash tests became stricter after it was
> built (every clashing pair per clip, joint limits tested at both ends), and they now count the overlaps described
> under "What `check` still reports": the head core retracts fully into the neck guard in `fold`, knee pins pass through
> shin ribs and plates during the tuck, and seven joint limits drive a part into its neighbour (head yaw, thigh, ankle,
> wrist). Its original ops (commit f503a83) score the same 22, so this is not a regression in the model. It is a study
> of how far one folding machine was pushed, not a clean example: start from `examples/` or a base instead. Re-tuning
> the fold is an open item.

| | |
|---|---|
| Size standing | 3.403 m tall, 2.70 m wide, 2.18 m deep |
| Ball | radius 1.000 m. Raised detail stands up to 8.5 mm proud, so the ball rests with its centre at 1.009 m |
| Bones | 54 (including the two IK foot targets) |
| Solids | 175 rigid parts, 31 of them shell plates |
| Triangles | 49,082 |
| GLB | `out/scifi_walker.glb`, 9.5 MB |
| Build / check | build about 1.4 s, full `check` about 30 s |
| `check` score | 87 when built; 22 with the stricter clash tests of Dec 2026 (see the note above) |

## How the fold works

- **One sphere, authored in place.** Every shell plate is a latitude/longitude patch of a sphere about the ball centre, modelled in the folded pose with the new `add_pose` and `add_solid pose` and carried back to its bone at bind. The plates meet with a 5 mm seam. In the standing pose the same plates are the pauldrons, forearm shields, shin guards, hock plates and foot covers.
- **Two layers.** A patch big enough to close the ball is too big for a standing limb, so the larger areas are split. A main plate rides the limb. Second-layer "lames" 5 cm lower turn about axes through the ball centre, so they stay on their own sphere and slide under the main plate when the walker stands. Lames: chest cheeks, collars, forearm fore and aft, knee, toe, spine strip, and the two halves of the bottom cap.
- **Lanes.** Each leg and arm link runs in its own x lane, with round eyes and steel pins at the joints, so a link can fold past its neighbour. The legs wind round the inside of the shell: knee up at the front, hock low at the back, foot climbing the rear.
- **Shoulders** slide 0.35 m inward on rails. **The head** retracts 0.32 m along its neck into a pocket cut in the core, and its crown becomes part of the shell.
- **Catapult.** A two-stage ram runs down the middle of the body. It fires through a hatch formed by the bottom cap halves and the spine strip.
- **Bind pose** is standing, and the ball centre stays at the torso origin, so a `ball` hinge at that point spins the whole folded machine about its centre.

## Clips

| Clip | Length | Loop | Content | Chains |
|---|---|---|---|---|
| `idle` | 4.0 s | yes | breathing on planted feet (IK), head looks round | into `fold` |
| `walk` | 1.5 s | yes | `gait_clip` biped, 0.80 m stride, 0.86 m/s, torso roll, hip twist, arm swing | stands alone |
| `fold` | 3.0 s | no | arms in, shoulders and head retract, sink and spring on planted feet, feet leave at 2.05 s, legs tuck, ball drops, hatches and lames close | `idle` to `charge` |
| `charge` | 1.0 s | yes | ball spins 2 turns per second on the spot, four light bars pulse in their slots | `fold` to `launch` |
| `launch` | 2.34 s | no | brakes to the firing angle (38 degrees), hatch opens, ram touches down and drives for 0.14 s, 1.67 s of flight, 3 turns | `charge` to `impact` |
| `impact` | 2.62 s | no | hits at 1.33 m centre height, kicks back, three bounces, rolls the last 60 degrees to a head-up stop | `launch` to `unfold` |
| `unfold` | 3.0 s | no | lames retract, ram jacks the ball up, legs come out and plant, it stands, shoulders and arms deploy, head comes up last and looks round | `impact` to `idle` |

`unfold` ends 6.73 m from the start point. Its join to `idle` is measured with that root travel carried over, as a game would apply it.

## Acceptance results

| Item | Result |
|---|---|
| Folded, rays hitting armour within 0.92 to 1.06 R | **98.15%** of 2,000 rays (limit 97%). 37 miss: seams, glow strips, light bars |
| Folded, nothing past 1.08 R | **1.0085 R** |
| `walk`, planted foot slide | **0.01 mm**, in the ground frame |
| `walk`, planted feet on y = 0 | ankle height within 0.02 mm, sole 0 to 1.3 mm below 0 |
| `walk`, foot through the other leg | none at 30 poses |
| `launch`, centre on a parabola | **0.44 mm RMS** to a free fit (fitted g 9.81), 0.97 mm RMS to the design path |
| `launch`, distance and turns | **10.90 m** forward, apex 4.85 m, **3.00 turns** |
| Ball above the ground | lowest point **+0.6 mm** over `charge`, `launch`, `impact` |
| Ram foot on the ground while driving | within 0.9 mm |
| Spin about the centre | plate radii change 0.000 mm in flight; centre within 1.37 mm of the path |
| `fold`, feet stay down until the end | 0.15 mm drift up to 2.05 s of 3.0 s |
| `fold` / `unfold`, under the ground | -0.1 mm / -0.2 mm |
| Clip joins and loops | all under 0.08 mm and 0.003 degrees |
| Plates through torso, pelvis or head | none above 10 cm^3 at 15 poses per second |
| `tools/glbcheck.mjs` | on the keys at most 4.1e-6 m and 0.023 degrees. Between keys, see weaknesses |

**How the ray test is defined.** A ray from the centre meets internal parts first, so each ray takes its outermost hit, which is what you see from outside. It counts only if that surface is armour (`armour`, `graphite`, `signal`, `gunmetal`) at 0.92 to 1.06 R. Glow strips and light bars count as misses.

## What `check` still reports (as built, Nov 2026)

- **`clip-clash` in `fold` (t = 1.47 s) and `unfold` (t = 1.17 s):** the steel knee pin runs through the front bottom-cap plate, `keel_f_plate`, while the walker crouches: 508 cm^3, 25% of the pin. The plate is parked up inside the belly band and the knee passes that spot. I rendered the fold at t = 1.47 s from the front: the belly plate hides it. Three ways of moving the plate each caused a larger clash with the thigh or the knee lame, so this one is accepted, not solved.
- **`unused-bones` note:** `root` carries no geometry. It is the root-motion bone.

Worst-per-clip is all `check` shows. `node scifi/clashlist.mjs scifi_walker` lists every pair. During the leg tuck, plates and links on the same leg still overlap briefly; `verify` counts 108 pairs above 10 cm^3, most of them pins inside their own eyes (the largest, `farm_b` / `palm`, is a wrist eye). Those on the leg happen below the body in a 0.5 s move. Nothing passes through the torso.

## Known weaknesses

- **Lame steps show on the ball.** Lames sit 5 cm below the main plates, so the ball has visible flats and steps at those panels. It reads as overlapping armour, but it is not a clean sphere there.
- **Lames have no modelled guide rails.** They are tucked under the main plates when standing and hidden when folded, so nothing shows, but no part physically carries them.
- **Leg plates are large for the limbs** and each hangs on one rib. Standing, the shin and hock plates look like big separate shells.
- **The glow pulse is mechanical.** The tool cannot animate emissive values, so `charge` moves four light bars in their slots instead of brightening the seams.
- **Fast motion between 30 fps keys.** The ram stroke is off by up to 3.9 cm between keys in `launch` and the bounces by 2.4 cm in `impact`. On the keys it matches.
- **The target is not modelled.** `impact` assumes one at 10.9 m.
- **`walk` is in place** (`gait_clip` has no forward root motion). Feet are planted in the ground frame at 0.86 m/s.
- **No rams on the limbs.** Knee and hock swing more than 100 degrees, so a ram would need more travel than fits. Visible mechanism on the limbs is pins, eyes, shoulder rails and the catapult.

## Files

- `scifi/scifi_walker.gen.mjs`: generator, writes `models/scifi_walker.rig.json`
- `scifi/scifi_walker.verify.mjs`: acceptance tests (`--ball`, `--fit`, `--clash`, `--noclash`)
- `scifi/clashlist.mjs`: every clashing pair per clip, for any doc
- `scifi/scifi_walker.views.json`: cameras for the contact sheets
- `scifi/scifi_walker.notes.md`: working notes
- `out/scifi_walker.glb`, `out/scifi/scifi_walker_<clip>.png`
