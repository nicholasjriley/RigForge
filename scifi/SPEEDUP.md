# Making mechanical units faster to build, at the same quality

## Results (2026-11-19)

| What | Before | After |
|---|---|---|
| Laptop asleep during a background build | 2 h 5 min lost on the tank | keep-awake requested for background runs (a closed lid still sleeps) |
| Mechanical tests | full suite only, 120 to 210 s depending on load | `npm run test:mech` 26 s |
| Checking one clip of the tank | full check about 36 s | `check {clips, fast}` 1.3 to 4.7 s |
| Faults a review found (floating parts, buried parts, popping clips, skids) | found by the reviewer after the build | reported by `check` on every build (`mech_audit`) |
| Tank verify script | 351 lines + 17-line nesting file | 264 lines on `kit/verify.mjs` |
| Tank generator | 731 lines | 683 lines on `kit/mech.mjs`, same model file byte for byte |
| A new unit (`kit_rover`, 77 solids) | n/a | about 7 min from empty file to 17/17 verified; not comparable to the tank |

- Seeded faults on the tank (removed linkage, buried pin, 3-degree seam, sunk hull) are all caught, and the clean tank is
  silent: `node scifi/seeded-faults.mjs scifi_tank`.
- The audit found real faults in the tank that its two reviews had missed, and they are fixed (score 99). It also finds
  faults in the jet and the walker, which are not fixed (SHORTCOMINGS 58).
- Not measured: a like-for-like rebuild of a tank-class unit with the new loop. That is the only honest number for "how
  much faster", and it would cost a builder run of an hour or more.

## What the sci-fi run measured

| Stage (tank) | Minutes |
|---|---|
| Laptop asleep (12:59 to 15:04) | 125 |
| First build, awake | 56 |
| Independent review | 16 |
| Fixing the review's findings | 49 |

About 70 of the 120 awake minutes were the model thinking and writing. The tank's generator is 63 KB and its verify script
29 KB; the jet's are 90 KB and 31 KB; the walker's 66 KB and 20 KB. Each repeats the same helpers and the same audits.

The review earned its time. The tank passed 23 of 23 of its own tests and the reviewer still found two blockers: a floating
breech and a speed error only visible when every frame is measured. **Do not remove independent review.** Make the builder
find this class of fault itself, so the review starts from a better model.

## Rules for this work

- Project: the Rig Forge checkout. **Do not commit.** One heavy job at a time: free RAM is
  under 1 GB at times. Never kill processes you did not start.
- The three existing units are the test bed. Do not change how they look or move. `scifi_walker` was stopped part way
  through its fixes on purpose: leave its generator alone apart from refactors that keep its output identical.
- Every feature gets `core/ops.js` or `core/mech.js` docs where it is an op, a README entry and a regression test.
- Measure before and after. Report real numbers, including ones that miss the target.

## Work packages

### 1. Mechanical audit inside `check`

Move the checks that every unit re-implemented into the tool (SHORTCOMINGS 19, 20, 33, 37, 41, 42, 43, 31):

- **Connectivity.** Declare the root part(s) and tolerance. In the bind pose, at declared poses and across clips, walk part
  contacts outward and report any part or group not connected to the root, naming it and the pose. Parts can be declared
  free (a plume, a projectile).
- **Absolute overlap.** Report overlap that exists at bind as well, not only overlap beyond bind. Parts meant to nest are
  declared with `allow_overlap` (extend it with an optional volume limit), and each declaration needs a reason.
- **Clip graph.** Declare which clips chain and which loop. `check` reports a seam whose pose error exceeds 1 mm or 0.5 degrees.
- **Planted contacts.** Declare a contact point on a bone (wheel, foot) and the clip ranges where it should stay planted.
  `check` reports slide and height error, worst frame.
- **Every problem measured at the worst frame**, not a sample, unless the report says how it sampled.
- **All offending pairs**, not only the worst per clip (a capped list with a total).
- `ik-snap` must not blame the solver in a clip with no IK.
- **Compact and fast modes.** `check {brief:true}` returns the score and one line per problem. `check {clips:[...]}` limits
  the clip tests. A fast pass for iteration on the tank should take under 10 s (full check is about 41 s today).

Audits must be silent on a correct model and must catch a seeded fault. Prove both on all three units:
remove a linkage part (connectivity), bury a part in another (overlap), nudge a clip's last key (seam), make a wheel skid (contact).

### 2. Shared verify harness and a fast test subset

- `kit/verify.mjs`: load a doc through `core/`; posed world transforms; every-frame iteration at 30 fps; worst-of reporting
  with bone, clip and time; PASS/FAIL table with JSON output; ground-clearance, chain/loop, contact and connectivity helpers
  that reuse the tool's code. A unit's verify script should contain only what is unique to that unit.
- Port `scifi_tank.verify.mjs` generic sections to it and show the same items still pass and that the seeded faults still fail.
  Report the line count before and after.
- `npm run test:mech`: mechanical sections of `tools/test.mjs` only, target under 45 s (full suite is about 170 s). `npm test`
  stays the full suite and must still run everything.

### 3. Shared parts kit

`kit/mech.mjs`: extract what the three generators already wrote and proved, rather than inventing a new style.

- A doc builder: ops list, rounding, bones, hinges, slides, primitive solids, booleans, named materials and the faction
  palette, mirroring, writing the doc.
- Parts: chamfered armour panel, bolt rows, hinge knuckle and clevis, ram with proper mounts, road wheel on a trailing arm,
  gear strut, vents, hazard chevrons, sensor lamps, panel seams.

Port the shared preamble of the tank generator to the kit. **The written `models/scifi_tank.rig.json` must stay byte-identical**,
or every difference must be explained and shown harmless. Report the lines saved.

### 4. Trial unit

Build `kit_rover` with the kit, the harness and the new checks, following the same brief standard (`scifi/BRIEF.md`):
a six-wheeled scout rover, about 4.5 m long, with rocker suspension, steering front and rear wheels, a pop-up sensor mast and a
rear ramp. Clips `idle`, `drive`, `deploy_mast`, `ramp_down`, `ramp_up`, chained and declared. At least 120 solids. This is the
end-to-end proof, not a showpiece. Record which kit parts were missing and add them.

### 5. Independent review

A reviewer who did not build any of this tries to break the audits (false passes and false alarms), the harness and the kit, and
checks that the claimed timings are real.
