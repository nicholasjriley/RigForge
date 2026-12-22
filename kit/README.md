# Rig Forge kit: generators and verify scripts for machines

A machine (vehicle, robot, mechanism) is best written as a Node script that writes `models/<doc>.rig.json`, with its
dimensions as named constants, and checked by a short verify script. This folder holds what such scripts share.

**Check here before writing a helper.** `guide {topic:'kit'}` (MCP) lists every function of every module below, one
line each. Birds: `bird.mjs` (a species card -> a complete bird; README "Promoted kits"). Fixes belong in these
files, not in a faction fork: every generator that imports them gets the fix on its next build.

## `mech.mjs`: the generator kit

```js
import { createDoc, FACTION, SIDES, wheel, ram, clevis, louvres, chevrons, lamp, boltRow, boltCircle, stage } from '../kit/mech.mjs';
const K = createDoc('rover', { prefix: 'rv_', order: 'kind' }); // order 'kind': ops sorted so bones precede joints, solids, clips
// (createDoc {maxSegments: 12} caps every solid's segments, kit parts that hard-code 28 or 40 included: a low-poly unit)
K.materials(FACTION.materials);                                  // the sci-fi faction palette as named materials
K.bone('body', null, [0, 1, 0], [0, 1, 0.5]);
K.hinge('mast', 'x', -90, 0); K.slide('stage', 'roll', 0, 0.75); K.fixed('root');
K.box('deck', 'body', [0, 1.4, 0], [1.2, 0.04, 2.6], 'graphite', { chamfer: 0.01 });
wheel(K, 'wheel_f.L', 'wheel_f.L', [1.1, 0.38, 1.5], [1, 0, 0], { radius: 0.38, width: 0.3, axle: { bone: 'steer_f.L', to: [0.88, 0.38, 1.5] } });
ram(K, 'lift', { from, fromBone, fromRoot, to, toBone, toRoot, axis: 'x', radius: 0.04, swing: { pivot, axis: 'x', min: -10, max: 50 } });
K.allow('pin', 'lug', 'pivot pin through its lug', 120);       // allow_overlap, with a cm^3 limit
K.audit({ root: ['body'], chains: [['idle', 'drive']], contacts: [...] }); // mech_audit
K.write();
```

- **Helpers** (`K.*`): `bone`, `hinge`, `slide`, `fixed`, `box`, `cyl`, `rev`, `hull`, `cut`, `join`, `plateX/Y/Z`
  (extruded outlines), `facetPlate` / `facetBolts` (plates on a hull facet), `allow`, `audit`, `materials`, `O` (any op).
  Colours are palette names (`'armour'`), and each solid gets the matching `<prefix><name>` material. Coordinates are
  rounded to 0.01 mm, so regenerated docs are stable.
- **Maths:** `add`, `sub`, `scale`, `cross`, `norm`, `ring`, `arc`, `perp`, `rotateAbout`, `twoLink` (a planar linkage
  solve), `both` / `fx` / `SIDES` (mirroring), `stage` (a joint moving between two times in a clip), `smooth`, `steps`.
- **Parts.** Each touches what carries it and declares the overlaps it means. `npm test` builds them all on a moving rig
  and requires a clean `mech_audit`.
  - `wheel`: tyre, dish, hub cap, and a bolt circle seated on the hub face. `axle: {bone, to}` adds a stub axle from the
    carrier.
  - `clevis`: two cheeks either side of an eye with a pin through, or a single-shear ear when the lug grows along the
    pin.
  - `ram`: `add_piston` with a clevis at each end. With `swing`, the cylinder and rod lengths are chosen so it never
    pulls apart or bottoms out over the joint's range. It throws when no single-stage ram can cover the range: move the
    pins, split the travel, or use a motor.
  - `louvres`, `chevrons` (hazard stripes), `lamp` (housing + glowing lens), `boltRow`, `boltCircle`.

## `verify.mjs`: measures built in

Check here before writing a helper in a verify script: `openUnit(doc)` gives `U.contract()` (the doc's `contract` op
as PASS/FAIL lines), `U.meta()`, `U.lowest(clip)`, `U.span(clip)`, `U.footprintEveryFrame()`, `U.onYaw(bone)`,
`U.skate({clip, metresPerLoop, contacts})`, `U.keyedBones(clip)`, `U.channels(clip)`, `U.skinned(clip, t)`, scale-aware
`U.bounds(re, W)` / `U.carry(W, bone, p)`, `U.overlaps(W)`, `U.audit()`, and `U.done({out})`. All of them walk the frames
the GLB carries, with skinning and scale keys.

## More parts (second round: tracked crane, quadruped walker, tilt-fan dropship)

Import everything with `import { ... } from '../kit/index.mjs'`. Each part below was built for a real unit
(`scifi/kit_hauler`, `kit_strider`, `kit_dropship`). The audit's findings then drove a fix in the part, not in the unit,
and `npm test` rebuilds all three units and requires a clean audit.

| Part | Module | What it builds | Lessons built in |
|---|---|---|---|
| `trackUnit` | `track.mjs` | One side of tracked running gear: sprocket, idler on a tensioner slide, road wheels on IK-held trailing arms, return rollers, and individual links on `add_track`. `driveKeys(T)` gives one full circulation. | The link count must be a multiple of the teeth, and radii come from whole turns, so every loop closes. The idler is solved for an exact loop length. Rollers sit on the sprocket-to-idler line, crowned: a bridged roller under a long sagging span had the belt run through it. |
| `turretRing` | `fittings.mjs` | Slewing ring: a fixed race and a turning ring on a new hinge bone, with a bolt circle. Build the superstructure on the returned bone. | |
| `hatch` | `fittings.mjs` | Hinged panel with knuckles and a pin. `toward` picks which side of the hinge the panel lies on (a ramp hinged at its bottom). `restOn: y` solves the opening angle so it rests on the ground. `joint` passes extra set_joint fields. | The hinge line rides one knuckle radius above the surface, so the closed lid lies on it rather than in it. |
| `handrail`, `exhaust`, `glassPane` | `fittings.mjs` | Posts and rail. A stack with flange, heat ring and a flapping rain cap on a hinge lug. A glass pane (on-demand faction glass). | The cap hinges at its own edge about `e1 x U`, so opening lifts it away from the pipe; a lug and barrel keep it carried. |
| `boom` | `crane.mjs` | Luffing telescopic boom: a clevis heel, stages each 85% inside the one before (slides), a head piece with sheave, and a luffing ram sized from the swing. `extendKeys`. | The sheave sits ahead on a head piece, or the hanging cable runs through the boom at steep luff. The ram's rod clevis stays shallow so stages slide past it. |
| `hookBlock`, `telescope` | `crane.mjs` | A hook that hangs plumb (its swing joint follows the boom, ratio -1) on a winch cable. `follow: [jib, boom]` chains one swing hinge per luffing leader; `swing: null` = no swing limit; `hook: 'faceted'` = a low-tri hook; a leaf bone `<name>_tip` sits at the bottom of the bowl (`tip: false` leaves it out). `telescope` is any long cable or antenna: N segments on slides geared to a leader with ratios (k-1)/N. | A piston spans about 1.8:1; a telescope spans any range. |
| `mechLeg` | `legs.mjs` | Thigh, shin and foot hinges, an IK chain ready for `gait_clip`, armour shells, joint drums, a toed foot, and a knee ram on ear lugs beside the leg. | The knee direction is read from the points and the shin may only bend that way, so IK never flips it. The foot's forward is horizontal. The ram rides outboard, because a straight ram between the pins cuts the bent shells. |
| `canopy`, `sensorHead`, `container` | `legs.mjs` | A glass canopy with sill and hoops. A pan-and-tilt head with lamp eyes. A ribbed cargo box with corner castings. | The head tilts about its own centre in a yoke (clevis), and its base stands on the surface, wide enough to carry the yoke. |
| `tiltNacelle` | `air.mjs` | Ducted fan tilting about its centre: duct, liner, centre body, stator struts, fan with twisted blades, glow ring, and a tilt drum in a bearing on the structure. Returns `hover`, the tilt that points the exhaust down. | One load path from blades to structure (the jet's fans floated). The drum and bearing are sized from the distance to the structure, and it refuses one mounted too close. |
| `gearLeg` | `air.mjs` | Landing-gear leg: retract hinge, strut and trunnion, sliding oleo, fork, wheel and stub axle. `bay: {part}` cuts a bay holding the whole swept volume, with trunnion bearings in its walls. `door` adds a bay door. `move(T, t0, t1, up0, up1)` / `hold(T, up)` key leg and door together. | The door opens before the leg moves and shuts after it is in; a door geared linearly to the leg is half shut while the wheel passes. A bay sized to the ends alone let the axle cut the hull mid-swing. |

## Surface and shape detail (refinement pass): `detail.mjs`

What turns a blockout into a designed machine: a shaped body, plating with seams, and small fittings. All four kit units were
refined with these (rover, hauler, strider, dropship), each still at score 99 with a clean audit.

| Part | What it builds | Notes |
| --- | --- | --- |
| `loftHull(K, name, bone, sections, m, {mirror})` | A faceted body lofted through cross-sections along Z (`[{z, pts: [[x, y], ...]}]`, convex, same point count). `mirror: true` takes the +X half from the top centre round to the keel. | Returns `quad(i, j)`, `normalOut(i, j)`, `at(i, j, u, v)`: facet `j` of segment `i`, so plates, glass, lights and gear doors are placed on the real surface, not guessed. |
| `platePanels(K, name, bone, quad, outward, {nu, nv, margin, gap, h, m, bolts, skip})` | nu x nv armour plates tiled on a facet with seams, each sunk 4 mm so it touches; optional corner bolts. | `skip: ['a,b']` leaves a cell out for a door, a vent or a pivot. On a mirrored loft the cell indices run the other way on the -X side. |
| `surfaceOf(ops, group)` | A flesh group's real surface, its field built once (`bird.mjs`, also exported by `building.mjs` and `index.mjs`): `{hit(from, dir, {maxT}), snap(p), normal(p), field}`. | For many placements on one body: `surfaceHit` / `snapToSurface` replay the ops on every call. Cached per ops list and group; rebuilt when ops grow (`{fresh: true}` after editing an op in place). |
| `antenna` | Whip antenna: base boss, mast, tip ball. | Stand it on the actual surface height (the audit flags one floating over a chamfer). |
| `grabRail` | A U-shaped rail standing off a surface. | Keep it clear of anything that articulates past it (a rocker's bogie boss swept through the first placement). |
| `lightBar` | A housing strip with n lamps looking along `normal`. | |
| `stowageBox` | Box, lid with seam, two latches, on a surface. | |

Lessons from the pass: bumpers and fenders need a bracket into the body (a chamfered bumper floated 7 mm off the nose); a
fender over a steered, sprung wheel must clear the kingpin top at the suspension limit, so it sits flat at deck level over
the kingpin and only drops outboard of it; decals on a tapered boom sit on the tapered face (92% width at its end).

## The kit over MCP: `add_part`

Nineteen of these parts are also an MCP tool (`mcp/parts.js`, both profiles): `add_part {doc, part, name, on, side, uv, mirror, ...}`
expands a part into ordinary ops, placed on a named part's real surface (`core/surface.js` ray-casts for the point and
normal) or at a point. It adds what a generator script would otherwise work out by hand: wheel axles (and a strut up
to a body above them), a complete turret (house, gun on an elevation hinge, barrel fitted to clear what is ahead), a
boom heel bracket on the surface below it, nacelle pylons. To see them all: `npm run gallery` builds models/parts_gallery (every part on its own plinth, the moving ones in a looping
`showcase` clip; open it in the viewer with `?doc=parts_gallery&clip=showcase&labels=1`, each plinth labelled cell_<part>).
It is also a test (`node tools/test.mjs --only=lite`): a part that stops building, floats, sinks into its stand or hits
itself through its travel fails it. Mirrored point parts (legs, nacelles, wheels) mirror about their parent's own centre,
not world x = 0, so they work on an off-centre stand too. Kit edits reach the MCP tools only when the worker restarts
(it watches core/ and mcp/): touch a file in mcp/ after changing kit/.

## `verify.mjs`: the acceptance-test harness

```js
import { openUnit } from '../kit/verify.mjs';
const U = await openUnit('rover');
const up = U.bounds(/^mast_dome/, U.poseAt('deploy_mast'));
U.check('mast head at least 3 m up', up.hi[1] >= 3, `${U.fix(up.hi[1])} m`);
await U.audit();  // check's mech_audit, clashes, piston travel, IK reach: one PASS/FAIL line each
U.done();         // summary, out/scifi/<doc>_verify.json, exit code
```

`U.frames(clip)` gives the frames the GLB carries. `U.carry(W, bone, p)` gives a posed point. `U.worst()` is an
every-frame worst-of accumulator. `U.overlaps(W)` scans for overlap the doc's `allow_overlap` does not cover. A unit's
verify script then holds only the unit's own numbers.

## The loop that keeps a unit fast

1. Generator first, with `K.audit({...})` declared from the start.
2. Iterate with `check {clips: ['the clip you are editing'], fast: true, brief: true}`: about 1 to 5 s on a 900-part
   tank, where a full check takes about 36 s.
3. Run `npm run test:mech` (26 s) after a tool change. Run `npm test` once at the end.
4. Write the verify script with `openUnit` for the unit's own numbers. The audit covers the generic mechanics.
5. Run a full check, glbcheck, export, and then the independent review.
