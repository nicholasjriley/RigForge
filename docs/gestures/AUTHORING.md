# Writing gesture kinds

The gesture library turns a word into finished motion on any rig: `{op:'gesture', kind:'drip', from:'tap.tail'}`.
The point is to move the craft (timing, arcs, contacts, IK, squash and stretch, effects) **out of the model and into
Rig Forge**, so a small local model gets results close to what a large model would hand-write. Every kind should
work with as few params as possible, find its bones by role, and fail with an error that says exactly what to pass.

## Where things live

| File | What |
|---|---|
| `core/gestures/index.js` | The `gesture` op, `COMMON` params, role finder, the `ctx` API. **Shared: do not edit from a family task.** |
| `core/gestures/<family>.js` | One family's kinds (`acting`, `goblin`, `mech`, `ground`, `fluids`, `organic`, `air`). |
| `core/beats.js` | `beat_clip`, the beat compiler every kind ends in. **Shared: do not edit from a family task.** |
| `tools/gestures/<family>.test.mjs` | The family's tests (`node tools/gestures/run.mjs <family>`). |
| `tools/gestures/demos/<family>.mjs` | Writes demo docs `models/gx_<family>_*.rig.json` to render and check. |
| `tools/gestures/rigs.mjs` | Shared starting rigs (humanoid, humanoidWalk, quadruped, tap). Shared: add rigs in your demo file instead. |
| `docs/gestures/<family>.md` | The family's write-up: each kind, what it does, params, an example, a render note. |

Reference kinds to copy: `nod` in `acting.js` (a pure bone gesture) and `drip` in `fluids.js` (an effect with fx bones,
parts, gravity, squash, and wrapped loop cycles).

## A kind

```js
myKind: {
  summary: 'One or two sentences a small model can choose from.',
  params: { from: { type: 'point', required: true, desc: '...' }, count: { type: 'number', default: 2, min: 1, desc: '...' } },
  duration: 1.6,               // seconds, or (p, ctx) => seconds
  loop: false,                 // default looping (one-shot gestures: false)
  example: { op: 'gesture', kind: 'myKind', from: 'tap.tail' },
  build(ctx, p) { ...; return ctx.beats(beats); },
}
```
Param types: number, string, bool, vec3, point, enum (with `enum: [...]`), strings, object, array, color, any; `min`/`max`.
Common params every kind gets for free: `name, into, base, duration, amount, speed, loop, seed, detail, particles, rest, start, stop` (see index.js). `start` / `stop` are applied after `build`, on the
scale keys of the part-carrying fx leaves: a particle must vanish by scale (not by hiding behind something) to be timed.
`detail: 'game'` sets `ctx.game`: `ctx.part` already gives round solids 8 segments; a kind that stacks several solids per
particle (a cloud of lumps, a haze) should make fewer when `ctx.game`.
`ctx.particles` (0 = no limit) is the most particles alive at once: `schedule` (air) and `pool` (fluids) honour it, so
build streams with those. At game detail a carrier bone that only moves is folded into the bones it carries, so give a
carrier no rotation or scale of its own unless the chain needs it. `rest` is applied after `build`: it marks the leaf fx
bones that carry parts, so a kind has nothing to do for it. Use
`ctx.A(x)` to scale an amplitude by `amount`; `ctx.D` is the final clip length (already divided by speed / fitted to
`into` or `base`); `ctx.rand(key)` is seeded jitter in [-1, 1].

## The ctx API (index.js)

- **Finding bones:** `ctx.find('hand.R', '*hand*.R')` (names, globs, or role words: head, neck, chest, spine, hips, jaw,
  tail, hand.L/R, upperArm.L/R, lowerArm.L/R, foot.L/R, ear.L/R, eye.L/R) -> name or null. `ctx.need(what, ...cands)`
  throws a helpful error instead. `ctx.findAll('tail_*')`. `ctx.ikTarget(bone)` -> the IK target control of the chain
  holding that bone; `ctx.ikTip(target)`. `ctx.children(n)`, `ctx.bone(n)`, `ctx.has(n)`.
- **Geometry:** `ctx.point(ref)` (bind world point), `ctx.refBone(ref)`, `ctx.head(n)`, `ctx.tail(n)`, `ctx.length(n)`,
  `ctx.dir(n)`, `ctx.size` (model height), `ctx.floor` (lowest bone y, <= 0).
- **Effects:** `ctx.fxBone(name, {parent: null|bone, at, dir, length})` makes a LEAF effect bone (may scale, float,
  vanish; checks leave its parts alone; parent null = world space, no root motion). `ctx.part(bone, solidSpec)` adds
  a rigid solid on it (add_solid params: kind sphere|box|cylinder|cone|revolve|extrude|hull, color, material, ...).
  `ctx.op(opName, params)` runs any op (add_material, add_morph, add_spring, set_joint, add_ik...).
  Names are made unique with `ctx.uniq`.
- **Reading clips:** `ctx.clip(name)`, `ctx.world(clip, t)` (solved world pose: Map bone -> {q, p, s?}),
  `ctx.at(W, ref)` (a bind point carried into pose W), `ctx.contacts(clip, ref)` -> ground contacts of a point over the
  clip: `[{t0, t1, tm, p, fwd, wraps?}]` (feet planting during a walk: prints, puffs, shoe squash).
- **Loops:** `ctx.cycles(period)` -> `{n, period}` fitted to the clip. For effects whose cycles cross the loop point,
  write beats over three loops using `ctx.cycleStarts(period)` (all starts in [0, 3D)) and call
  `ctx.beats(beats, {wrap: true})`: the middle loop is kept, so things in flight carry across the seam. The pattern must
  repeat every loop: key any jitter by the cycle's place in the loop (`ctx.rand(`x${i % n}`)`), and give lanes (fx bones
  reused by successive cycles) a count that divides n, or the three loops differ and the seam jumps.
- **Output:** `ctx.beats(beats, {wrap?, name?, base?, loop?})` compiles and returns the beat report. `ctx.note(s)`,
  `ctx.warn(s)` add to the op's reply.

## Beats (core/beats.js)

`{bone, at: [t0, t1] | t, ease?, ...one of}`:
- `rotate: [rx,ry,rz]` (degrees, XYZ about world-aligned axes at the joint; +X pitches a head down/forward) or one
  number for a hinge; `value: n` for a hinge (deg) / slide (m). Relative to the base clip's pose.
- `move: [dx,dy,dz]` (parent frame, relative to base) | `by: [dx,dy,dz]` (from where the bone is when the beat
  starts; `by:[0,-h,0]` with `ease:'in'` is exact free fall) | `reach: point` (IK target / control / fx bone goes to a
  point on another bone and HOLDS it while that bone moves, until `release` or its next placing beat) |
  `carry: bone` (rides rigidly with that bone from the grab until release) | `back: true` (to the base pose, incl. scale).
- `scale: s | [sx,sy,sz]` (LEAF bones only; relative to base; 0 = vanished; 0 on any one axis = vanished too).
- `wiggle: {rotate?, move?, scale?, value?, hz=4, noise=false, decay?, grow?, phase?, fade?, periodic?, seed?}`
  additive shake/oscillation with a fade-in/out envelope; `noise:true` = organic jitter; `periodic:true` fits whole
  cycles over the beat (and no fade), so a wiggle across a looping clip has no seam; `seed` picks another noise.
- Morph beats: `{morph: 'blink', weight: 1, at}` / `{morph, back:true}` / `{morph, wiggle:{weight}}` (needs add_morph).
- Eases: smooth (default), linear, in (accelerate: gravity), out (decelerate), snap (overshoot and settle),
  anticipate (wind up first), reach (~7% overshoot) and soft (~2%), which both leave from rest (no first-frame pop).
Later beats blend from wherever earlier ones left the bone. Wiggles add on top. Instant beats: `at: t`; add
`step: true` when the bone should JUMP there (a respawn, a teleport): a key just before holds the old value, so playback
does not slide across the frame before. Leave it off for a run of per-frame instants that samples a smooth curve.
Beat times within 0.5 ms of a bake frame snap onto it.

## Engine helpers added after the first round

- `ctx.fitLoops(own)`: with `into`/`base` a looping clip, stretch `ctx.D` to whole loops that hold `own` seconds. The
  op already does this for one-shot kinds (`loop: false`) laid `into` a loop, and the reply reports the real length.
- `ctx.need(what, ...cands, {param:'hat'})` names the param in the error and suggests the closest bone.
- `ctx.contacts` also finds stance on in-place (treadmill) walks, where the planted foot slides back.
- `ctx.beats(beats, {wrap:true})` warns `seam: ...` when the kept loop still jumps (vanished particles, whole-turn
  hinges and travelling bases are not seams). `ctx.beats(beats, {fps})` bakes a plain clip faster.
- fx bones never take skin (heat weights, nearest bone), never size the voxel grid, and are not "unused bones".
- A kind's own params may not reuse a common param name (speed, amount...): the registry throws at load.

## Rules of the craft

1. **Fewest params.** Required params only where there is no way to guess (a drip needs a point). Find bones by role.
   Default amplitudes from `ctx.size`. A kind must run on the humanoid template with zero params when it is a body
   gesture, and on the rigs it is for (a strut kind on a rig with a slide joint, etc.).
2. **Good animation principles in the defaults:** anticipation, overshoot and settle (snap), follow-through, arcs,
   offset timing between body parts, squash and stretch on soft or liquid things, holds that read.
3. **Loops close.** A looping clip ends where it starts: end with `back`, or use wrap. The beat report warns otherwise:
   a kind's own demo must produce no warnings.
4. **Layering.** Body gestures must work with `into:'walk'`/`into:'idle'` (they add to the clip). Effects tied to a
   clip (prints, puffs, shoe squash) read contacts from `into`.
5. **Errors teach.** When a bone or point is missing, say what was looked for, what the rig has, and which param to set.
6. **Verify by looking.** Use the rig-forge MCP `render` tool (doc = your demo doc name, `clip`, `t`, `views:1`, small
   width/height like 600x500) at several times per kind, and fix what looks wrong. `check` must not get worse than the
   rig without the gesture. `node tools/glbcheck.mjs <doc>` must show bake errors < 1e-4 m.
7. **Never edit shared files** (index.js, beats.js, ops.js, rigs.mjs, other families). If the engine lacks something,
   work around it and report it as an engine request with a concrete proposal.
8. **Keep the machine light:** short node runs, no background servers, small renders. The laptop is shared and low on
   memory.
