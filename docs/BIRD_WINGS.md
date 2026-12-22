# Bird wings and legs: joins, the wing methods, a standard (2026-12-12)

The 72 Gearfall bird docs (`gearfall/{birds,eubirds,sabirds,asbirds,afbirds,aubirds}`) were checked for two faults
and fixed in the kit, and their wings were surveyed. Measured with `tools/bird_legjoin.mjs` and
`tools/bird_wingjoin.mjs` (both take doc names, or no args for every bird).

## 1. Legs that did not reach the body: thigh meat

Walking each leg from hip to heel found a stretch of air between belly and leg flesh on 14 birds (flamingo 27 cm,
heron 24, sarus 14, stork 13, toucan 10, then hoatzin, shoebill, kookaburra, cockatoo, drongo, magpie, blue magpie,
cardinal, hornero). Most others left the belly as a bare stick (leg radius under 17% of the body half-width).

`bodyJoins(ops)` in `kit/bird.mjs` adds `haunch.L/R`: a tapered, feathered drumstick where the leg line leaves the
belly, its top buried in the belly, coloured like the body shape it leaves.
- Its own rigid part (an exact `mesh:'solid'` loft, ~80 tris a side) on the leg bone: `lowerLeg`, or `upperLeg` when
  the leg leaves the body above the knee (waders). In the body group it made the belly skin follow the leg (the
  stork's hip-bend check stretched it 2.4x, score 81).
- A gap also pulls the leg's top capsule (`tibia`) up into the body.
- It stops short of the heel by as far as the team-colour band reaches up a tucked tarsus (a swan's band was
  swallowed at rest).
- Declared overlaps: belly, bare leg, band (tucked feet), folded wing feathers (a heron's hang over the thigh).
- Skipped where the leg is already thick (ostrich, emu, cassowary, rhea, hornbills, macaw...) and on raptors in
  flight (legs tucked inside).

## 2. Wings that came off the body in flight: wing roots

Every folded-wing bird (about 50) lifted its wing off the body on the upstroke: up to 36 cm on the flamingo, 12-17 cm
on stork, swan, sarus, 5-9 cm on the songbirds. The raptors never did.

Why: the folded wing hinges its arm panel at the bend, out on the flank (`wing_2` turns `alpha` about that hinge),
while the wingbeat is `wing_1` turning `phi` about the body axis at the shoulder. On the upstroke the panel's inner
edge swings up over the back with nothing joining it. Open-in-bind wings (raptors) are rooted at the shoulder, inside
the body, so they stay joined.

`bodyJoins` adds `wroot.L/R` (`wroot.L2`, ... one per pair of stations): sharp convex hulls (~12 tris each) riding
`wing_1`, from just under the shoulder axis out past where the arm panel's inner edge sits when OPEN (read from the
most open frame of the clips that beat the wings, in `wing_1`'s frame). Because they ride `wing_1`, they turn with
every wingbeat about an axis inside the body, so the wing stays joined at any `phi`. They are kept only as far back as
they stay hidden inside the body and under the folded wing at rest. (Open, the inner edge is NOT on the hinge line:
the folded panel follows the flank inward toward the tail, up to 47 cm on the crowned crane, and opening turns that
into a droop. So the root is built where the edge really is, not around the hinge.)

Both joins run at save time on the finished op list (`bn_kit.mjs save`, `au_kit.mjs auSave`) and at the end of
`birdOps` (so a `new_skeleton {template:'bird', species}` doc gets them too). Idempotent; `RF_BIRD_JOINS=0` skips.
Each join adds a separate solid part: the thighs on top of `maxTris` (+160), the roots ~12 tris a hull.

Result (all 72 regenerated and built Dec 12, `out/`; NOT yet copied into Gearfall): no leg gap left; 48 birds got
wing roots and all of them stay joined through every flapping clip. Scores held or rose (stork 81 -> 99, robin
94 -> 100), except `as_drongo` 100 -> 94: a toe-skin stretch in its flight tuck that was already 2.11x (now 2.38x,
over the warning line) once the thighs ride `upperLeg`. Not fixed: `au_cockatoo` still lifts its wing 18 cm on the
upstroke. Its open edge stays 5-10 cm off the body even mid-beat, and a root that reached it showed as flaps on the
resting bird's shoulders, so `bodyJoins` skips it (report `wing.skipped`). The kit tests (`--only=kits`) pass.

## 3. The wing methods

| family | birds | built as | opens by | joined in flight | cost / side |
|---|---|---|---|---|---|
| A folded SDF panels (`bn_kit wingShapes`: arm, hand, 1 fan) | 26 songbirds, perching birds | three rigid SDF lofts | alpha / sigma / phi on wing_2 / wing_3 / fan | was not; root now | ~1400-1650 tris |
| B folded arm + feather fans (`bigbird`: SDF arm, `solidify` hand, `featherFans` blades) | 16 big ground birds: goose, swan, stork, cranes, heron, turkey, peafowl, flamingo... | one SDF loft + extruded feather blades on `wing_pf` bones | same, blades fan out from the wrist | was not; root now | arm 500-950 + ~36 a blade |
| C kit/bird.mjs folded (leaf bones `wing_arm` / `wing_hand`) | 9 Australian ground birds (7 that fly, plus emu, cassowary) | as A/B, panels on leaf bones that scale | as A, panels grow to `wing.openSpan` | was not; root now | ~800-950 |
| D open aircraft wing (`airWingShapes`) | 5 small fliers: hummingbird, kingfisher, swordbill, roller, paradise-flycatcher | SDF arm + pointed hand blade, open in bind | phi / twist / sweep | yes (shoulder-rooted) | ~670-860 |
| E broad raptor wing (`broadWings`) | 13 raptors (eagles, hawks, owl, condor, harpy...) | arm + inner hand + slotted fingers, layered solids | phi / twist / sweep | yes (shoulder-rooted) | ~700 |
| F special | ostrich, rhea (`plumes`), penguin (`paddle`) | extruded plume / flipper solids | display / swim clips | n/a | ~100-170 |

What is better:
- **For birds that fold and fly: B on C.** B's open wing is a real broad wing of separate primaries (A's single hand +
  fan opens "wasp-waisted"), and an extruded blade costs ~36 tris where an SDF panel costs 450-700 that the
  simplifier cannot reduce (a thin panel keeps its voxel tris). C's leaf bones let the open span be set apart from
  what fits folded on the body (`wing.openSpan`), which A and B cannot. kit/bird.mjs already carries `featherFans`
  and `solidify`, so B-on-C exists as code; only the cards do not ask for it.
- **For birds that are always airborne: E.** It is A-to-D's only shoulder-rooted design with a proper silhouette; D is
  a simpler E (no fingers) and could be E with `fingers: []` and a pointed hand.
- F stays special: flightless display parts, not wings.

## 4. A standard

One wing per bird kind, all from `kit/bird.mjs`:
1. **Folding birds** (songbird, big, waterfowl, wader): arm panel as an SDF loft (smooth coverts that take paint
   marks), hand and primaries as `featherFans` extruded blades (fans 3-8 by size), on the `wing_arm` / `wing_hand`
   leaf bones with `wing.openSpan`; `bodyJoins` adds the root.
2. **Raptors / always-airborne**: `broadWings` (`fingers: []` for a pointed falcon or swift-like hand); no root needed.
3. **Flightless**: plumes / paddle as now.

Getting there is per-generator work, not a kit change: 26 family-A and 5 family-D generators would move to cards
(each needs its fan count, lengths and colours re-tuned and looked at), and the 59 bn_kit/bn_bigkit generators onto
`kit/bird.mjs` (they share its maths already: it is their merged copy). Do it a faction at a time, with
`tools/bird_wingjoin.mjs` + renders before/after each bird.

## 5. Second pass (Dec 12, after looking at the robin and magpie in flight)
Three faults were still showing: the open wings looked like flippers, the roots showed as flaps on some resting
birds, and the legs looked bent backwards in flight. All three are fixed in the kits, so every bird picks them up.

**Feather blades for the songbirds (families A and C).** The folded panels are leaf-shaped so they sit on the flank,
and opened out that leaf is a flipper. Seen from above, the robin's, jay's and magpie's open wings were narrow
claw-like stubs, while the stork's and goose's (family B, feather blades) were broad wings. The panels did lie flat
in the downstroke (0.8-1.0 of horizontal), so the outline was the fault, not the angle. Now:
- `bn_kit.mjs songbird()`: a non-aircraft bird on the default single SDF fan (`fans` unset or above 0, no
  `feathers`) gets five extruded blades instead (`songFeathers`, list `SONG_FEATHERS` in `kit/bird.mjs`, override
  with `wing.songFeathers`, turn off with `wing.autoFeathers: false` or `RF_BIRD_FEATHERS=0`). They are copies of
  the hand panel that fan back from the wrist as the hand spreads, up to 59 degrees, narrow at the root
  (`featherTaper` 0.35). `makePoser` turns the `wing_pf<k>` bones (`bigPoser` already did). Birds that set `fans: 0`
  or their own `feathers` are unchanged. Blades are ~36 tris each, cheaper than the SDF fan they replace.
- `kit/bird.mjs bird()`: a flying card without `feathers` gets the same blades through the existing `featherFans`
  (the Australian cards had `fans: 0`, so the magpie's open wing was the arm paddle plus a thin hand spike). The
  `wing_pf` bones are open-wing leaves, so `openSpan` stretches them with the panels.

**Wing roots hidden at rest.** Built to reach the OPEN panel's inner edge, the roots stuck out of nearly every
resting bird by 3-15 cm. They show as black flaps on a white-backed magpie and hide
on dark birds. Now each side's root rides its own leaf bone `wing_root.<s>` (child of `wing_1`, head at the
shoulder pivot, inside the body). It is drawn shrunk toward that head by the largest factor `c` that hides every
hull corner in the body or under the folded wing. `bodyJoins` then writes scale keys into every clip: scale 1
(shrunk) while the arm panel is under 35% open, up to `1/c` (full size) from 80% open, measured per frame from the
`wing_1`-to-arm angle. A `weight_edit` keeps the body skin off the bone (without it the robin's shoulder flex scored
94). `bird_wingjoin.mjs` maps the root through that bone, scale included. Report: `wing.restShrink`, `keyedClips`.

**Legs trailed in flight.** 37 birds (all of `flyClip`'s default users) put the foot under the belly at standing
height with a forward-leaning tarsus. The heel then swung 0.3 leg-lengths behind the hip, the knee behind it too,
and the toes pointed straight down. `flyClip(..., { legs = 'trail', trail = {} })` in
both kits now uses `trailFeet(PO, { reach, drop, lie, toes })`:
- the heel sits behind and below the hip (78% of thigh + shin, 38 degrees below the backward body axis), with the
  knee bent forward;
- the tarsus lies back 10 degrees below the body line;
- the toes point back.

`legs: 'tuck'` gives the old pose. Big birds (`bigFly`) already trailed their legs, and the raptors and small
aircraft tuck them forward; neither changed.
