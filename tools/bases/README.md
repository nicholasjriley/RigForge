# Base generators

The shipped bases in `rig-forge/bases/*.json` (what `new_model {type:'cow'}` starts from) are written by the
generators in this folder, one per category. The JSON files are self-contained op lists, so Rig Forge never runs these;
they are for rebuilding or adding bases. See `docs/BASES.md` for the catalogue and the reasoning.

| file | what |
|---|---|
| `lib.mjs` | the harness: `base({type, aliases, description, next, height, ops, gestures, rich})` then `await run()`; its `FIX` table holds the ops the 2026-12-19 review appended to 11 bases (docs/BASES.md "Review") |
| `rich.mjs` | `rich(ops, options)`: an op list written for the plain starter body, moved onto the current one (`rich: {...}` on a base does it) |
| `lowpoly.mjs` | the `lowpoly_*` bases, packed from the crowd agents' docs (`models/fa_*.rig.json`, or `--from=<folder>`) |
| `packed.mjs` | the 13 finished models (dinosaurs, birds, kitten, snake, tank, truck), packed from their docs in the same way |
| `farm.mjs`, `wild.mjs`, `small.mjs`, `fantasy.mjs`, `characters.mjs`, `props.mjs`, `scenery.mjs`, `vehicles.mjs` | the categories |
| `sheet.mjs` + `stitch.py` | contact sheets: renders each base to `data/base-sheets/<type>.png`, then labelled grids |

```
node tools/bases/farm.mjs                 # build every farm base, check it (flex on), try its gestures, report
node tools/bases/farm.mjs --only=cow      # one base
node tools/bases/farm.mjs --write         # ...and write rig-forge/bases/<type>.json
node tools/bases/sheet.mjs [cow,pig]      # render (default: every base), then
python tools/bases/stitch.py 6 5          # data/base-sheets/_sheet_N.png
```

## The starter body under a costume (`rich.mjs`)

People and animals are written against the plain starter (ellipsoid torso, capsule limbs): edit its shapes, remove
some, add the costume. `rich: {...}` moves that onto the current starter body, keeping the base's proportions, colours
and costume. Set it per base where the render says so: `face: false` / `helmet: true` (a covered head), `grip: ['R']`
(fingers round a tool), `beads` / `eyes` (keep its own eyes), `drop` (parts the costume replaces), `keep` (plain parts
that look better), `feet: 'hoof'`, `jaw`. The header of `rich.mjs` lists them all. Golem, treant and gingerbread man
stay on the plain body (their own shapes bury it).

Every run also writes `models/zz_base_<type>.rig.json`, so `render {doc:'zz_base_cow'}` shows the base.

`run()` refuses a type that is a built-in `new_model` word (dog, cat, horse, robot, car...) and drops an alias another
shipped base already has. A rebuild is exact: the same generator gives the same ops (checked 2026-11-26).

## The bar for a base
Reads at a glance in a 3/4 render; check with flex on scores 90+ (85+ for one-piece fused flesh) with no `floating`,
`below-ground`, `overlap` or `clash` (those block export for the user); stands on y = 0 unless it flies or swims; every
part coloured with a material; at least one looping clip; a gesture-friendly rig (humanoid / quadruped / bird / fish
template bone names; a leaf bone `body`/`slime` for wobbly things; effect sources named `wick`, `spout`, `chimney`,
`exhaust`, `nozzle`, `burner`, `canopy`...; moving parts on hinged bones); `next` names only gestures that were tried.

## Lessons (engine limits the build agents worked around)
- Parts thinner than ~2 cm vanish or break into specks at the default mesh resolution: use exact `add_solid` parts,
  make them thicker, or give the group a finer resolution.
- Thin SDF sheets (wings, membranes, flags on a big model) break apart: hull solids rigid on the wing bones, or flesh
  in its own mesh group.
- A rigid bit near a bendy chain (tusks by a trunk) needs `rigid: true` or its own group.
- A prop bone running through flesh steals that flesh's skin weight: start the bone outside it.
- Paint shapes only colour their own mesh group; on tiny shapes give an explicit small `blend` (the 2 cm default fuses
  eyes and pupils into one ball at insect scale).
- An effect gesture baked into a clip stays visible in the rest pose and in every other clip (a whale's spout, a
  rotor blur): leave such effects as verified gestures rather than clips, or accept it.
