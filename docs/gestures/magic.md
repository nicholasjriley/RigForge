# magic: hover, orbit, spin

Added 2026-11-25 after a Gemini Flash-Lite run on "a being made from faceted crystals with several small ones rotating;
they hover about a foot off the ground" built a capsule serpent: nothing in the library floated or circled.

| kind | what | key params |
|---|---|---|
| `hover` | The whole model floats above the ground and bobs, tilting a little (root / hips / body moves up). | `height` = 0.3 m, `bob`, `period` = 2.4 s, `tilt` = 3 deg, `root` |
| `orbit` | Small pieces circle the model (or a point), each turning as it goes. It MAKES the pieces. | `around`, `count` = 5, `radius`, `shape` crystal / orb / cube / rock, `size`, `color`, `material`, `glow`, `period` = 4 s, `spin` = 2, `tilt` = 12 deg |
| `spin` | One bone turns round and round about its axis. | `bone` (required), `axis` = y, `period` = 3 s, `reverse` |

Typical: `{op:'gesture', kind:'hover', height:0.3}` then `{op:'gesture', kind:'orbit', into:'hover', shape:'crystal', count:5, glow:0.4}`.

A full turn is written as chained thirds (one rotate beat cannot say 360: it equals 0). Orbit pieces are fx bones on a
pivot fx bone (so they never take skin); each piece turns about its own axis, alternating direction, and bobs out of
step. Loops close exactly (whole laps per clip).

Related shortcuts outside the gesture op:
- `add_solid {kind:'crystal', center, length, radius, sides?}` (or `from`/`to` for the long axis) becomes the hull of a
  faceted, double-terminated gem (`crystalPoints()` in core/gestures/magic.js); `octahedron`/`diamond` give 4-sided ones.
- `new_model {type:'crystal', shards?}` (lite profile): a body bone with a faceted core and three side crystals,
  hovering 0.3 m up, with `shards` (default 5) small crystals orbiting it.

Tests: `node tools/gestures/run.mjs magic`.
