# Rig Forge with local models (LM Studio, Ollama, any MCP client)

Rig Forge's MCP server has two profiles. The **full** profile (default) is what a large model uses: every tool, the
complete op catalog in `guide`, full reports. The **lite** profile (`RF_PROFILE=lite`) is for small local models
(4-12B parameters, 8-32k context): same engine, same docs, same GLBs, but a different conversation.

| What a model has to hold | full | lite |
| --- | --- | --- |
| tool list, sent with every request | ~2,900 tokens, 15 tools | ~1,100 tokens, 13 tools |
| `guide` (read first) | ~22,000 tokens (whole catalog) | ~900 tokens (quickstart; topics and per-op params on demand) |
| `get_doc` on a 1,200-part vehicle | ~31,000 tokens | ~1,000 tokens (outline; ops paged) |
| a typical `apply_ops` reply | JSON with every problem | 3-6 lines: score, problems that matter with their fix, one `next:` step |

`tools/lite-measure.mjs [--profile=lite]` prints these numbers.

## Set it up

LM Studio (0.3.17+): from a git clone, `node cli.js setup` adds Rig Forge for you, and `node cli.js config lm-studio --lite` prints
the entry with this machine's paths. By hand, put this in `~/.lmstudio/mcp.json` (Program > Install > Edit mcp.json),
with your own path to the clone (on Windows, doubled backslashes: `"C:\\path\\to\\rig-forge\\cli.js"`):

```json
{
  "mcpServers": {
    "rig-forge": {
      "command": "node",
      "args": ["/path/to/rig-forge/cli.js", "mcp"],
      "env": { "RF_PROFILE": "lite" }
    }
  }
}
```

Load the model with a context of **16k or more** (LM Studio's default 4k is too small for any tool use), and give it
the system prompt below. Any other MCP client takes the same command, args and env.

System prompt that works:

> You are a 3D modelling agent. You build models with the rig-forge tools, one small step per tool call. Start by
> calling guide. After every call read the reply: fix any problem it lists before adding more, and follow its "next"
> hint. Use add_part for wheels, turrets, hatches, lamps and other machine parts. Use look to see the model as text.
> When the model is complete, animated and check scores 80 or more, call export_glb.

## What the lite profile does for quality

- **`new_model {doc, type}` builds a working base in one call**: a vehicle (a sloped hull with bolted glacis and
  flank plates and rear hazard stripes, 4 or 6 wheels on axles, a `drive` clip; `detail:false` for a bare hull), a
  two-legged walker (hull, IK mech legs on its sides, a `walk` clip), a prop, or a creature from a template with its
  body and clips (humanoid, person = a dressed human from `add_person`, see [PEOPLE.md](PEOPLE.md), quadruped/dog/horse, bird, fish, serpent, spider, crab, insect, octopus...). Every base
  scores 99-100. The first step was where a 4B model failed: it browsed other docs, picked a quadruped skeleton for a
  rover and put a box under the ground. With `new_model` it starts from something correct, and since a small model
  adds what the task names and nothing more, the base carries the finish.
- **`undo` takes back whole steps**: each `new_model`, `apply_ops` or `add_part` call is one step, kept in the doc.
  Counting raw ops, a 4B model undid 5 ops of a 9-op light bar, left half of it behind, could not add it again under
  the same name, and spent the rest of its turns on that.
- **One `next:` step in every reply**, worked out from the doc: add bones, give them a body, make something move,
  animate it (wheels get a rolling clip suggestion, swinging joints a half-range swing), fix the first problem, name
  any jointed bone no clip moves (the turret that never turns), export.
- **Forgiving input, reported back.** Ops sent as a JSON string or a single object; `start`/`end` for head/tail,
  `position` for center, `dims` for size, `type` for kind, `colour`; vectors as `"0,1,0"`; `cube`, `ball`, `tube`;
  axis `'X'`; a box `size: 0.4`. Each correction is listed under `read as:` so the model learns the real names.
- **Ready-made parts by name** (`add_part`): 19 kit parts (wheel, turret, hatch, boom, leg, sensor_head, nacelle,
  exhaust, lamp, light_bar, vent, hazard, antenna, grab_rail, stowage_box, bolts, plates, window, container) placed
  **on a named part's real surface** (`on`, `side`, `uv`: a ray finds the point and the normal, sloped faces included)
  or at a point, with `mirror:true` for both sides. Parts come complete: a turret is ring + house + gun on an
  elevation hinge (its barrel shortened to clear a cab ahead of it), a wheel has its axle (and a strut up to the body
  when the body is above it), a boom its heel bracket. Wheels, booms and nacelles take a surface as well as a point; a
  boom put "on the back" stands on the top by the back edge and reaches forward over the body, as a truck crane does,
  instead of sticking out behind. A surface with a hole there (a ring) moves the part to the nearest surface and says
  so; a part placed at a point with no bone rides on the nearest part's bone. The words a model reaches for
  (headlight, door, crane, tyre, aerial, armour, windscreen...) map to the right part.
- **`guide` never answers empty**: a topic, op names, part names, model types and unknown words in one call each get
  an answer (a 4B model asked `guide {topic:'parts', ops:['create']}` seventeen times and got `{}`).
- **Errors say what to do next**: a part on a model that does not exist yet gives the `new_model` call to make it; a
  part on a bone with nothing built gives the parts it could sit on.
- **Floating parts are caught**: on a machine, the first solid switches on `mech_audit {root: "auto"}` (the biggest
  part on the bone nearest the root is the structure), so check reports anything that touches nothing. Not on flesh
  bodies, where plates and bolts hang on the skin, which the audit does not count as structure.
- **The checker can't be silenced**: `allow_overlap` is accepted only for a small, meant overlap (max 50 cm^3: a pin
  in a hole; a lite-only limit, the full profile takes any `max` or none, as the op's docs say). A 4B model once declared a boom buried in its hull with `max: 260423917` to make the warning go away.
- **Export is gated**: score 80+, no errors, and none of the warnings that are visible in the model (floating,
  below-ground, buried overlap, clash, clip-clash), since two warnings can leave a sunk, detached box at 90. `force:true`
  overrides. The reply also says when a model has no animation, or when a jointed bone is never moved by any clip.
- **`look`**: front, side and top views as letter maps (one letter per bone, same scale, with sizes) for models that
  cannot see images. `render` still returns the picture for vision models.
- **`example`**: the finished example docs, listed and returned as op lists to copy and adapt.

The full profile gets `add_part` and `look` too (they are just as useful to a large model); everything else in it is
unchanged.

## Gestures (2026-11-24)

Animation is where small models struggled most (timing, contacts, loops that close). The gesture library does it by
name: `{op:'gesture', kind:'wave'}`, `{op:'gesture', kind:'footprints', into:'walk'}`, `{op:'gesture', kind:'drip',
from:'tap.tail'}`. In the lite profile:
- `guide {ops:['gesture']}` gives the 134 kind names by family in about 1.7k characters (the full catalogue is ~100k and
  would swamp a 16k context); `guide {ops:['gesture.drip']}` or just `['drip']` gives one kind's params (~900 chars);
  a typo gets a did-you-mean.
- `apply_ops` reads the slips small models make: `{op:'wave'}` (a kind used as the op) and `{op:'gesture', type:'nod'}`
  become `{op:'gesture', kind:...}`, with a note in the reply.
- The quickstart names gestures under step 5, so a model meets them before it reaches for `add_clip`.
See [GESTURES.md](GESTURES.md) for what each kind does.

## The Agent panel, and Gemini (2026-11-25)

> Dec 2026: the Agent panel was taken out of the viewer (the viewer is now only for looking at models). Everything below
> still runs from the command line with `tools/local-agent.mjs`; `mcp/agent.js` and the `/api/agent/*` routes remain.

The viewer (`npm start`, http://localhost:8480/) has an **Agent** button: pick who builds (LM Studio, or Google Gemini
with an API key from aistudio.google.com), pick the model, say what to build, and watch each tool call while the model
appears in the viewer. The same loop runs from the command line:
```
node tools/local-agent.mjs --provider=gemini --model=gemini-3.5-flash-lite --doc=my_goblin --task="..."   (key: GEMINI_API_KEY or --key=)
node tools/local-agent.mjs --usage      tokens and cost per model
```
- **Counts and cost.** Every request's tokens (in; out including thinking tokens, which bill as output) go to
  `data/agent-usage.jsonl` with their cost at that day's price. The panel shows live counters per run, and "Usage & cost"
  totals per model and per run, plus what the same tokens would cost on every other priced model.
- **Prices** (`mcp/prices.js`) were read from Google's pricing page on 2026-11-25, with the dated price rises already
  written in (Gemini 4 Argon/Carbon double on Dec 1 2026; 3.8/3.6 Flash on Jan 1 2027). Edit them in the panel (saved to
  `data/agent-prices.json`). Most Flash models have a free tier: within its limits a run costs $0, and the panel shows the
  paid-rate figure beside it.
- **The key** goes only to the local viewer and on to Google for the run. It is never logged or saved, unless you tick
  "remember in this browser" (then it sits in that browser's storage for localhost). The agent endpoints refuse calls
  from other websites' pages.
- **Gemini sees.** With "sees renders" on, a `render` result goes back to the model as a picture, so it can judge its
  own work; local text-only models get `look`'s text views.

What to keep in mind with a light frontier model such as Flash-Lite:
- **Keep the lite profile.** Flash-Lite is far stronger than a 4B local model, but the lite profile's guard rails (one
  doc per call, the next-step hints, the export gate, sloppy-op repair) cost nothing and still prevent mistakes. Switch
  to `full` when a task needs ops lite does not expose.
- **Let it look.** Vision is the big gain over local models: one render per check is enough (only the newest picture is
  kept in the conversation, so tokens stay low).
- **Rate limits.** The free tier allows only a few requests a minute; the loop waits and retries on 429s, so a run
  can pause. A paid key removes most of that.
- **Cost is mostly input.** Each step resends the conversation, so input tokens grow with the number of steps; a
  20-step run is typically tens of thousands of input tokens. Fewer, bigger steps (several ops or gestures in one
  apply_ops) cost less than many small ones.
- **It can still claim work it did not do.** Read the verdict (check score, exported) and the tool log, not only the
  summary.

### What a Flash-Lite run taught (2026-11-25)

The first real runs (gemini-3.5-flash-lite, "a being made from faceted crystals with several small ones rotating; they
hover about a foot off the ground") with the FULL profile and no vision made 11 errors in 19 calls and a capsule serpent.
What changed:
- Full-profile `apply_ops` now runs the same repairs as lite (wrapped ops, `bone` for `bones`, `roughness` for `rough`,
  a material given a colour, an op with only a `template`) and lists them under `repaired`.
- The agent loop puts the lite QUICKSTART into the system prompt (the model jumped straight to a topic and never saw
  the model types or the gestures), and asks the model ONCE, before it may finish, to check each thing the task asks for
  against the model and add what is missing (it used to claim hover and orbit it never built).
- New: `hover`, `orbit`, `spin` gestures (docs/gestures/magic.md), `add_solid {kind:'crystal'}`, `new_model {type:'crystal'}`.
- Cost now prices cached input at the cache rate (most of each step's resent conversation is cached): the first runs
  were shown at about double their real cost.

Same task after the changes, lite profile, sees renders: 6 calls, 0 errors, about $0.009, a floating faceted crystal being
with five shards circling it. A goblin-in-mud task: 9 calls, 0 errors, $0.0135, a walker with footprints, sweat and a
cackle (but a plain humanoid body: a goblin look is still missing, and "mud" was read as plain footprints).

### Bases: when no new_model type fits (2026-11-25)

`new_model {type}` also starts from **saved bases**: JSON op lists in `rig-forge/bases/` (shipped: `goblin`, with
imp / gremlin / hobgoblin) and `<models>/bases/` (yours). `save_base {doc, type, description, aliases?}` saves a model
as one (score 60+; a built-in type, shipped base or one of yours under that word gets a free name, see below), so the next `new_model {type:'that word'}` starts from it. An unknown
type's error says how: start from the closest type, reshape, save_base. `guide {topic:'bases'}` lists them; the
quickstart names them beside the built-in types; the agent loop tells the model up front when the task names a saved
base ("goblin-like" -> `new_model {type:'goblin'}`), and its self-review asks it to save_base a body it had to build.

Results: the goblin-in-mud task went from a plain humanoid to the green goblin with footprints and mud splats (9 calls,
0 errors, $0.013). A task with no base (a mushroom creature) is still beyond these models: Flash-Lite kept a humanoid
and put a sphere on its head; gemini-3.8-flash rebuilt the body properly but ran out of 40 steps ($0.19, not exported).
Making a NEW body from shape ops is the hard part; the practical answer is more ready bases (built once by a stronger
model or a person, then save_base), so these models only pick, dress and animate.

### Targets, species cards, lenient arguments, free base names (Dec 2026, IDEAL_TOOL 3.10)

- **A contract-driven `next:`.** When the doc has a `contract` op, the lite reply's `next:` names its first FAIL line
  with the measured value and what to change: `contract: height 1.8..2.4 m at bind - measured 1.2 m: make it about
  x1.75 taller: longer legs or body (move_joint, edit_solid size / edit_shape radii)...`. Size, ground, footprint,
  runtime bones, unkeyed bones, required clips, whole-frame loops, team material, triangle and bone budgets each get
  their own advice (`mcp/lite.js contractHint`). An error still comes first (it breaks the build); a contract miss
  comes before warnings. A declared number is the easiest thing for a small model to converge on.
- **Birds by filling a species card.** `new_model {doc, type:'bird', species:{kind, D, color, belly, clips}}` (or a
  bird word: `type:'eagle'`, `'duck'`, `'heron'`, `'turkey'`, `'robin'`... with a card, even `{}`) builds the whole bird
  from `kit/bird.mjs` as one `new_skeleton {template:'bird', species}` op: plumage, folded wings, tail, legs, clips with
  planted feet, mech_audit and a bird contract. The card is read leniently and the reply says what it read: a JSON
  string is parsed; the word sets `kind` (songbird, big, waterfowl, wader, raptor); `size` or `length` sets `D` (bill
  tip to tail tip, else the kind's default); one `color` paints the plumage, `belly` the underparts; `clips` as a list
  keeps only those (`walk`/`hop` -> gait, `dive` -> stoop...). A species card wins over a shipped base of the same
  word. The pick-dress-animate role: the small model fills in a card, the kit does the anatomy.
- **Argument shapes read at the boundary.** The commonest lite error was `at: expected [x, y, z], got undefined` (64
  `add_part wheel` calls). `add_part` now reads `{x,y,z}`, `"x,y,z"`, `"x=1 y=2 z=3"`; `position` / `pos` / `center` /
  `location` / `point` as `at`; `at` naming a part as `on`; `on` given a point as `at`; `uv {u,v}`; and with no place
  at all it goes on the biggest part (on its parent bone if one is given) by the part's default side. Every reading is
  in the reply's notes (`position read as at [0, 0.9, -1.7]`), so the model learns the shape.
- **`save_base` picks a free name** instead of refusing (115 refusals in 186 calls): a built-in type word, a shipped
  base's name or one of your saved bases gets `<word>_2`, `_3`... and the reply says which and why (`ok: saved base
  'rover_2' (not 'rover': 'rover' is a new_model type...)`). `replace:true` still overwrites your own base. Only an
  unchanged copy of the base the model started from is refused: there is nothing new to save.

Tested by `npm run test:lite` (the MCP server end to end) and the lite section of `npm test`; not yet re-run against a
real LM Studio model.

## Test it with a local model

`tools/local-agent.mjs` is a minimal agent loop: it starts the MCP server, gives a local model (LM Studio's
OpenAI-compatible server on port 1234) the tools, runs the task, then checks the result from outside.

```
lms load qwen3.5-9b --context-length 16384 --gpu max --identifier rf-local -y
node tools/local-agent.mjs --model=rf-local --doc=la_rover --fresh --task="a four-wheeled rover with a turret"
```

It prints one line per tool call and the final check, and writes the conversation to `out/agent-logs/<doc>.md`.
Options: `--profile=full` to compare, `--steps`, `--ctx` (characters of history kept; older tool replies shrink),
`--temp`, `--url` for another server.

## What a 4B model did with it (qwen3.5-4b, 16k context, LM Studio, 2026-11-19)

The same three tasks, rerun as each round of fixes went in. Logs: `out/agent-logs/`.

| profile version | rover with turret | two-legged mech walker | six-wheeled crane hauler |
| --- | --- | --- | --- |
| first lite version | 40 calls, 12 errors, score 92: a box on a quadruped skeleton, under the ground; not exported | | |
| + `new_model`, guide never empty, clear errors | 9 calls, 0 errors, 99, exported (but the turret never moved) | | |
| + complete turret, "no clip moves it" hint | 11 calls, 0 errors, 99, exported, turret and gun animated | chose `humanoid`; 30 calls of undo churn, not exported | 22 calls, 6 errors; silenced a boom buried in the hull with `allow_overlap max 260423917` |
| + allow_overlap guard, step undo, booms and turrets on walls stand on the top | 11 calls, 0 errors, 99, exported | 8 calls, 0 errors, 99, exported; claimed plates and lamps it never added | 22 calls, 1 error; forced a buried boom past the export gate |
| + no `force` in lite, walker base with plates and lights, "compare with the task" on export, no gun on a crane base | (unchanged: 11 calls, 0 errors, 99) | 8 calls, 0 errors, 99, exported, but only the sensor head added | not exported: a turret by the back edge of a tall, sloped hull tilted, its boom went into the hull |
| + edge placement finds the flat of the top, walker hips on spacers so side armour clears the thighs | | **19 calls, 2 errors, 99, exported, everything the task named** (sensor head, side plates, lamps, walk and sensor clips) | 30 calls, 9 errors: hand-built bones instead of the boom part, not finished (it also wrote add_part inside apply_ops, which is now expanded) |

Run to run a 4B model varies: the same task can go cleanly one time and wander the next. What made the difference, in order: a correct first step (`new_model`), parts that arrive complete and connected, one
concrete `next:` in every reply, `undo` that matches how the model thinks (a call, not an op), and no way to switch
the checker off. Context size was never the limit once the guide and replies were short: a whole build fits in 16k.

## A smaller model's buggy in LM Studio (2026-11-19, from a pasted transcript)

The model asked for a buggy with a turret, seats and spinning wheels; export refused it at score 81 with 67 buried
overlaps and two clashes, the model "fixed" the clash by narrowing the turret to +-1 deg twice, gave up on the wheel
animation ("unknown bones"), and then reported that it had exported. Reproduced step by step, every symptom came from
one call: `add_part turret ... mirror:true` on the middle of the deck (copied from the lamp example in the hint) made
two turrets in one place, inside the seats it had put there before. What changed:

- **Mirror on the centre line builds one copy**: a dry run of the first copy says whether it reaches across X = 0, and
  the reply says why only one was made.
- **A part never lands inside another by default**: without `uv`, a spot that is taken (or where the part would hang
  off the edge: turrets, boxes and heads need surface under their whole base) moves to the nearest free one, and the
  reply names what was in the way. With `uv` given it stays, and the reply says what it lands in.
- **The turret's default size comes from its deck** (a third of the narrower span, 0.2-0.6 m), not a fixed 0.6 m.
- **Causes before symptoms**: problems are ranked build, floating, overlap, below-ground, then clash. A FIX op that
  narrows a hinge to under 10 deg is not offered; the reply says no joint limit fixes parts that are in each other's way.
- **New problems are pinned on the step that made them**: each step records its problem codes, and when a call brings
  a new one the `next:` hint says "this add_part brought overlap: undo takes it back; then do it another way".
- **Guessed bone names are read**: `wheel_fl`, `wheel_front_right`, `Wheel_F_L` become `wheel_f.L` / `wheel_f.R` when
  exactly one bone matches (in clip keys, `bone`, `parent`), and the reply lists each reading.

Its closing claim to have exported is the model's own: the tool's reply began "not exported". The export reply now
also asks the model to compare the result with the task before it finishes, which helps, but a small model can still
misreport; `tools/local-agent.mjs` checks the result from outside for that reason.
