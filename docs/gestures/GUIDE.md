# Gestures: finished motion by name

`gesture {kind}` turns one word into a finished motion or effect on whatever rig it is given:

```js
{ op: 'gesture', kind: 'wave' }                              // the humanoid waves (right hand, finds the arm itself)
{ op: 'gesture', kind: 'nod', into: 'walk' }                 // nods while it keeps walking
{ op: 'gesture', kind: 'footprints', into: 'walk' }          // prints appear under each planted foot and stay put
{ op: 'gesture', kind: 'drip', from: 'tap.tail' }            // a drop forms, swells, stretches, falls, splats, ripples
{ op: 'gesture', kind: 'strut_flex', mode: 'bump' }          // the buggy's struts compress over a bump, antenna whips
{ op: 'gesture', kind: 'smoke', from: 'chimney.tail' }       // puffs rise, grow, drift and thin
{ op: 'gesture', kind: 'cackle', amount: 1.5, seed: 3 }      // a bigger, different take on the goblin's laugh
```

## Why it exists

Good animation is mostly craft that a big model spends dozens of lines of maths on: timing, arcs, anticipation and
overshoot, contacts that hold (a hand on a hat brim, a foot on the ground), squash and stretch, gravity, effects
that are born, live and vanish, loops that close without a pop. A small local model cannot do that reliably. The
gesture library moves the craft into Rig Forge, so the model only has to pick a word, and maybe a bone:

- **It finds the bones by role** (head, neck, chest, hips, hand.R and its IK target, feet, tail, jaw, ears, eyes...)
  on the humanoid template, creature templates, Rigify/Mixamo-style names and hand-built rigs. When something is
  missing the error says what it looked for, what the rig has, and which param to set.
- **It adds the small effect rigs it needs** (drops, prints, puffs, sparks, bubbles) as **fx bones**: leaf bones that
  may scale, float and vanish. Skinning, check and the mechanical audit leave them alone. A parentless fx bone lives in
  world space, so a footprint stays where it was made while the walker moves on.
- **It writes beats** (`beat_clip`), so the curves, contacts, IK and scale are solved by Rig Forge and baked into a
  plain clip. Export, check and the GLB see ordinary keys; `glbcheck` shows the GLB plays exactly what was solved.

## Using it

| param | what |
|---|---|
| `kind` | which gesture. `guide {ops:['gesture']}` lists all of them; `guide {ops:['gesture.drip']}` one with its params. |
| `into` | layer onto an existing clip (walk, idle, ride): it keeps playing and the gesture adds to it. The result replaces that clip unless `name` says otherwise. A one-shot (a wave) laid into a short loop (a 1.1 s walk) gets whole loops of it, so it is never squeezed; the reply's `duration` is the real length. |
| `base` | play this clip underneath in a NEW clip (`name`). |
| `name` | the clip's name (default: the kind, or the `into` clip). |
| `duration` | seconds (default: the kind's own; with `into`, that clip's length or whole loops of it). |
| `amount` | how big: 0.5 subtle, 2 broad. |
| `speed` | tempo: 2 = twice as fast. |
| `loop` | looping or not (default: the kind's own choice). |
| `seed` | another seed gives a different but similar take (jitter in timing and noise). |

Plus the kind's own params (`from` for a drip, `mode` for strut_flex, `color` for smoke...). Look first with the
render tool at a few times of the clip; `check` should not get worse than the rig without the gesture.

Effects tied to motion read it from the clip they are laid into. Footprints, dust, mud, splashes and shoe squash find
each foot's ground contacts (also on in-place "treadmill" walks, where the planted foot slides back), and drool, sweat
and slosh follow the body as it moves.

## How kinds are built (and what the engine gives them)

A kind is a small function over a `ctx` (`core/gestures/index.js`) that ends in `ctx.beats([...])`. Beats
(`core/beats.js`, also usable directly as `beat_clip`):

- `rotate` / `value` (hinge/slide) / `move` relative to the base clip, `by` from wherever the bone is
  (`by:[0,-h,0]` with ease `in` is exact free fall), `reach` a point on another bone and hold it while that bone
  moves, `carry` with a bone, `back` to the base pose;
- `scale` on leaf bones (0 = vanished), for squash and stretch, swelling, popping, appearing;
- `wiggle` shakes and oscillations (sine or seeded noise, fade, decay, grow; `periodic:true` fits whole cycles so a
  loop has no seam);
- instant beats (`at: t`), and `step: true` on one that should jump (a respawn) rather than slide across a frame;
- morph beats for blend shapes;
- eases: `smooth`, `linear`, `in` (gravity), `out`, `snap` (crisp overshoot), `anticipate` (wind-up), `reach` and
  `soft` (leave from rest and overshoot a little: a hand coming out of a hold without a pop).

Effects whose cycles cross the loop point (a drop still falling when the clip restarts) are written over three loops
and the middle one is kept (`ctx.beats(beats, {wrap:true})`), so the loop is seamless; a seam that still jumps is
reported. Beat times within half a millisecond of a bake frame snap onto it, so an instant change is never a frame
late in the GLB.

Writing a new kind: [docs/gestures/AUTHORING.md](gestures/AUTHORING.md).

## Testing

```
node tools/gestures/run.mjs                 every family + the engine tests
node tools/gestures/run.mjs fluids engine   some
node tools/gestures/demos/<family>.mjs      write the demo docs models/gx_<family>_*.rig.json (render these)
node tools/glbcheck.mjs gx_fluids_drip      the GLB plays the solve (keys < 1e-4 m)
node tools/gestures/catalog.mjs             regenerate this file's catalogue from the registry
```
The gesture tests also run inside `npm test` (`tools/test.mjs`, section "gestures").

## How the library was made

Seven families were written in parallel by separate agents, each reviewed by an independent agent that tried to
break it (renders, probes, edge-case params, rigs it was not written for), then fixed. The engine requests the
families raised were merged into the shared engine (eases, periodic wiggles, frame snapping, whole-loop fitting,
treadmill contacts, seam warnings, fx bones kept out of skinning, an exact GLB rotation readout). A second round
rendered every kind and fixed what did not read at a glance.
