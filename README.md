# Rig Forge

**Ask your AI for a 3D model and get one back rigged, animated and game-ready.** Rig Forge is a modeling and rigging tool
made for AIs to drive. It plugs into Claude, Gemini and other AI apps over MCP, and exports **GLB** files for game engines.

### [Download the viewer and play with the examples](https://github.com/nicholasjriley/RigForge/releases/latest/download/rig-forge-viewer.html)

One file, 14 MB, nothing to install: download it and double-click. Thirteen rigged models are inside: dinosaurs, tanks, RTS
robots, a fisherman, pieces of a capsule hotel. Turn them round, step through their levels of detail, mix their animations (a
T. rex that roars on the run, a robot that welds as it rolls) and save any of them as a GLB. Your own GLB files open in it too.

[![The Rig Forge viewer: a T. rex roaring on the run, with its levels of detail and blends](docs/viewer.jpg)](https://github.com/nicholasjriley/RigForge/releases/latest/download/rig-forge-viewer.html)

<table>
<tr>
<td align="center"><img src="docs/anim/trex.gif" width="270" alt="T. rex: a dinosaur base, roaring"><br><b>T. rex</b><br>a dinosaur base, roaring</td>
<td align="center"><img src="docs/anim/detective.gif" width="270" alt="Detective: a lifelike person from one op"><br><b>Detective</b><br>a lifelike person from one op</td>
<td align="center"><img src="docs/anim/dragon_moods.gif" width="270" alt="Dragon moods: a realistic head in a fury"><br><b>Dragon moods</b><br>a realistic head in a fury</td>
</tr>
<tr>
<td align="center"><img src="docs/anim/lantern_fish.gif" width="270" alt="Lantern fish: skin one sees into, lit from inside"><br><b>Lantern fish</b><br>skin one sees into, lit from inside</td>
<td align="center"><img src="docs/anim/wrecking_crane.gif" width="270" alt="Wrecking crane: the chain and ball swing by themselves"><br><b>Wrecking crane</b><br>the chain and ball swing by themselves</td>
<td align="center"><img src="docs/anim/acrobat.gif" width="270" alt="Acrobat: her weight decides the arc and the spin"><br><b>Acrobat</b><br>her weight decides the arc and the spin</td>
</tr>
<tr>
<td align="center"><img src="docs/anim/skeleton_butler.gif" width="270" alt="Skeleton butler: one of 31 fantasy monsters"><br><b>Skeleton butler</b><br>one of 31 fantasy monsters</td>
<td align="center"><img src="docs/anim/eagle.gif" width="270" alt="Eagle: feathered wings, in flight"><br><b>Eagle</b><br>feathered wings, in flight</td>
<td align="center"><img src="docs/anim/battle_tank.gif" width="270" alt="Battle tank: turret, gun and tracks"><br><b>Battle tank</b><br>turret, gun and tracks</td>
</tr>
<tr>
<td align="center"><img src="docs/anim/penny_farthing.gif" width="270" alt="Penny farthing: geared pedals, IK rider"><br><b>Penny farthing</b><br>geared pedals, IK rider</td>
<td align="center"><img src="docs/anim/ambassador.gif" width="270" alt="Ambassador: an alien guest in dress uniform"><br><b>Ambassador</b><br>an alien guest in dress uniform</td>
<td align="center"><img src="docs/anim/corner_shop.gif" width="270" alt="Corner shop: a building, then its destruction"><br><b>Corner shop</b><br>a building, then its destruction</td>
</tr>
<tr>
<td align="center"><img src="docs/anim/duck_family.gif" width="270" alt="Duck family: one duck, copied three times"><br><b>Duck family</b><br>one duck, copied three times</td>
<td align="center"><img src="docs/anim/orc.gif" width="270" alt="Orc: a monster with a sense of humor"><br><b>Orc</b><br>a monster with a sense of humor</td>
<td align="center"><img src="docs/anim/strider.gif" width="270" alt="Strider: an IK walker with planted feet"><br><b>Strider</b><br>an IK walker with planted feet</td>
</tr>
<tr>
<td align="center"><img src="docs/anim/rts_worker.gif" width="270" alt="RTS worker: one of a robot army, with nine game clips"><br><b>RTS worker</b><br>one of a robot army, with nine game clips</td>
<td align="center"><img src="docs/anim/tank_2126.gif" width="270" alt="Tank of 2126: tracks on legs, a rail gun"><br><b>Tank of 2126</b><br>tracks on legs, a rail gun</td>
<td align="center"><img src="docs/anim/cloud_whale.gif" width="270" alt="Cloud whale: at rest in a soft bank of cloud"><br><b>Cloud whale</b><br>at rest in a soft bank of cloud</td>
</tr>
</table>

Every model above ships in [`examples/`](examples), and each is a plain list of steps that you or your AI can change.
More of them, with numbers: **[docs/SHOWCASE.md](docs/SHOWCASE.md)**.

- **People in one step:** age, build, face, hair and clothes, with a skeleton, clips and expressions, in four styles from low
  poly to lifelike. 31 fantasy monsters and 9 kinds of alien wear the same clothes and play the same clips
  ([docs/PEOPLE.md](docs/PEOPLE.md)).
- **Creatures, cartoon or lifelike:** finished heads for any neck, with lips, teeth and 14 moods; feathered wings that fan and
  fold, bat wings and fins; scales that change over the body. Copy a whole animal into a herd with all its clips.
- **Motion that obeys physics:** ropes, chains, reins and leashes that sag, drag and snap tight. Jumps, falls and somersaults
  whose arc and spin come from the body's own weight. You give the poses, Rig Forge works out the rest.
- **Light and weather:** glassy skin with bones, veins and glowing organs inside, and banks or trails of cloud, mist and steam.
- **Levels of detail for everything**, people too: the same skeleton and clips with fewer triangles.
- **129 ready-made starting models**, from dinosaurs and birds to wizards, vehicles and buildings ([docs/BASES.md](docs/BASES.md)).
- **Checks its own work:** every build is scored for floating parts, clashes, sliding feet and joints that tear, and most
  problems come with a suggested fix. The AI also gets pictures to look at.
- **Animation built in:** walk cycles, IK, springs, tracks, gears, destruction and a library of 138 named gestures.

![The detective at four levels of detail: 30,083, 15,134, 7,616 and 3,164 triangles](docs/anim/levels.jpg)

The detective again, with one more op: `add_lods` builds him with half, a quarter and a tenth of the triangles.

## Made with Rig Forge

Seven asset packs, modeled and animated with Rig Forge. They are free on itch.io, as GLB files you can use in your own games,
commercial ones too.

<table>
<tr>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/luxury-starliner"><img src="docs/anim/packs/luxury_starliner.jpg" width="400" alt="Luxury Starliner: the grand atrium of a space liner"></a><br><b><a href="https://nicholasjriley.itch.io/luxury-starliner">Luxury Starliner</a></b><br>The inside of a giant space liner: 788 pieces, 426 animated, and 48 people</td>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/silver-slug-arcade-kit"><img src="docs/anim/packs/silver_slug.jpg" width="400" alt="Silver Slug: a neon arcade in a shopping mall"></a><br><b><a href="https://nicholasjriley.itch.io/silver-slug-arcade-kit">Silver Slug</a></b><br>A mall arcade to build and furnish in five looks: 439 pieces, 320 animated</td>
</tr>
<tr>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/pet-grooming-shop-kit"><img src="docs/anim/packs/pet_grooming.jpg" width="400" alt="Pet Grooming Shop Kit: a soapy corgi in a steel tub"></a><br><b><a href="https://nicholasjriley.itch.io/pet-grooming-shop-kit">Pet Grooming Shop &amp; Pet Store</a></b><br>Dogs you can really wash, a grooming shop and a pet store: 406 pieces, 233 animated</td>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/vend-when"><img src="docs/anim/packs/vend_when.jpg" width="400" alt="Vend When: a mummy, a snack machine and a flying saucer"></a><br><b><a href="https://nicholasjriley.itch.io/vend-when">Vend When</a></b><br>117 working vending machines, from the Stone Age to the last day on Earth, and 153 things to buy</td>
</tr>
<tr>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/yoakashi-netcafe-capsule-kit"><img src="docs/anim/packs/yoakashi.jpg" width="400" alt="YOAKASHI 夜明かし: a net café with walls of manga, seen from above"></a><br><b><a href="https://nicholasjriley.itch.io/yoakashi-netcafe-capsule-kit">YOAKASHI 夜明かし</a></b><br>A Japanese net café and capsule hotel: 257 pieces, 126 animated, three example buildings</td>
<td align="center" valign="top" width="50%"><a href="https://nicholasjriley.itch.io/tidemark-alpha-oil-rig-kit"><img src="docs/anim/packs/tidemark_alpha.jpg" width="400" alt="TIDEMARK ALPHA: the assembled platform at sea"></a><br><b><a href="https://nicholasjriley.itch.io/tidemark-alpha-oil-rig-kit">TIDEMARK ALPHA</a></b><br>A modular oil rig: 252 pieces, 146 animated, and a whole platform built from them</td>
</tr>
<tr>
<td align="center" valign="top" colspan="2"><a href="https://nicholasjriley.itch.io/robot-rts-pack"><img src="docs/anim/packs/robot_rts.jpg" width="400" alt="Three-Faction Robot RTS Pack: one robot from each of the three armies"></a><br><b><a href="https://nicholasjriley.itch.io/robot-rts-pack">Three-Faction Robot RTS Pack</a></b><br>54 units and buildings, each with an upgrade: 866 clips, from construction to explosion</td>
</tr>
</table>

More at **[nicholasjriley.itch.io](https://nicholasjriley.itch.io)**.

## Quick start

1. **Install it.** Download the package for your system from the
   [latest release](https://github.com/nicholasjriley/RigForge/releases/latest) and double-click **Setup**, or double-click
   the `.mcpb` file for Claude Desktop. With Node.js 20.9 or later you can use a clone instead: `git clone`, `npm ci`,
   `node cli.js setup`. Every way is in **[INSTALL.md](INSTALL.md)**. Rig Forge is not on npm yet.
2. **Ask your AI** for something: *"Use rig-forge to build a small cartoon goblin with a walk cycle and export it."* For a
   human, just describe them: *"a 60-year-old fisherman in a yellow coat"*. The GLB lands in `out/` in your work folder
   (`~/RigForge`, or the clone itself).
3. **Watch it work:** `rig-forge viewer` opens the live viewer (from a clone: `node cli.js viewer`).

If something is wrong, `rig-forge doctor --render` checks the machine (from a clone: `node cli.js doctor --render`). Using a
small local model? See [docs/LOCAL_AI.md](docs/LOCAL_AI.md).

## How it works

A model is a **list of JSON ops**. This is most of the detective above:

```json
{ "op": "add_person", "style": "real", "age": 44, "sex": "male", "hair": "side_part", "beard": "stubble", "top": "shirt",
  "trims": { "tie": "#7c2230" }, "over": "coat", "overColor": "#a98a5c", "shoes": "shoes", "hat": "wide_brim" },
{ "op": "gesture", "kind": "think" }
```

The model is always a replay of that list, so an AI can add, undo or rewrite any step. Every build gives numbers and
pictures back: a check score, problems with suggested fix ops, a bend test for each bone, and renders.

```
new_skeleton ─► flesh_bone / add_shape (SDF, smooth-blended) ─► manifold levelSet (watertight) ─► simplify to budget
                add_solid + boolean (exact CSG, rigid to a bone)  ─────────────────────────────────┐
                                     heat-diffusion skin weights (Baran–Popović) + weight_edit ◄───┘
                                     procedural_clip / add_clip ─► check ─► render ─► export GLB
```

**The rest of this file** is the developer reference and build log: how each part works and what changed, section by
section with dates. You do not need it to use Rig Forge.

## Run

**Using Rig Forge from your own AI on Windows, macOS or Linux? Read [INSTALL.md](INSTALL.md)** (a git clone plus
`node cli.js setup`, or the one-click Claude Desktop extension built by `npm run bundle`). The rest of this file is for working on Rig Forge.
A git checkout keeps models in `./models` and hot-reloads, as below. An installed copy saves work to `~/RigForge`
(`RF_HOME`) and does not hot-reload. `npm run test:pack` installs the packed tarball into a temp folder and drives it
like a user would.

```bash
npm install
npm start                                   # viewer + API on http://localhost:8480
node cli.js build examples/goblin.rig.json  # build + check + out/goblin.glb (no server needed)
node cli.js import examples/wolf.rig.json   # copy an example into models/ (shows up in the viewer)
node tools/shot.mjs goblin out/g.png mode=weights views=4   # headless render (server must be running)
npm test                                    # examples build, score >= 85, GLB re-reads + plays back = solve, op edge cases, fix predictions exact, mechanical rigs
npm test -- --part=1/4                       # a quarter of it: run 1/4 to 4/4 in four windows for the whole suite
node tools/glbcheck.mjs examples/robot_arm.rig.json   # GLB playback (three.js) vs rig-forge's solve, per clip
node tools/mcp-smoke.mjs                    # drives the MCP server like a client: builds a wolf from scratch
npm run test:mcp                            # hot reload (new worker on a code change, load errors, recovery), inspect, camera renders
```
Each MCP worker runs its own viewer (8480 if free, else any free port), so smoke tests no longer need `RF_PORT`.

### Use it from Claude Code (MCP)

```bash
claude mcp add rig-forge -- node /path/to/rig-forge/cli.js mcp   # a git checkout (node cli.js config claude-code prints it)
# once Rig Forge is on npm (not yet): claude mcp add rig-forge -- npx -y rig-forge mcp
```

Tools: `guide` (read first), `list_docs` (newest 40; `match` narrows), `apply_ops`, `get_doc`, `set_ops` (the whole
list, or `at` for one step), `undo`, `check`, `render` (returns
an image), `inspect` (measure: parts / probe / gap), `export_glb`, `info` (which code is loaded, the viewer URL).
Each MCP server also serves its own live viewer (8480 if free, else a free port; `info` and `apply_ops` give the URL),
so you can watch the model change. Docs are saved as `models/<name>.rig.json`.
The tools **hot-reload**: edit anything in `core/`, `mcp/` or `server.js` and the next tool call runs the new code (see
"Inspection and hot reload" below). Only a change to `mcp/server.js` itself still needs a session restart.

## The viewer

`rig-forge viewer` (a git checkout: `npm start` or `viewer.cmd`; a portable package: double-click **Viewer**) opens
http://localhost:8480. Every MCP worker serves one too (`info` gives its URL). It shows two kinds of file the same way:

- **Rig Forge docs** (`.rig.json`): built by the server from their ops, and reloaded live when an AI (or anything
  else) changes them.
- **Any glTF model** (`.glb`, or a `.gltf` with its data inside): shown as it is, with no doc behind it. Its clips,
  blend shapes, Rig Forge colliders and sockets (node extras) and levels of detail (`MSFT_lod` or `add_lods` nodes)
  all work.

Three ways to open either: the **Models** list (your docs, then the GLB files exported into `out/`; type to filter,
`/` jumps to the box), **Open file…** in the top bar, or drag the file anywhere onto the page. A `.rig.json` from
elsewhere is built in memory (`POST /api/open`) and is **not saved** until you press **Save to my models**; if your
models already hold the same ops under that name, that doc opens instead, and a different doc of the same name opens as
`<name>_file`. Until it is saved, the tools that write a doc (edit, undo, paint import, templates) refuse it.

The layout, top to bottom (every control has a tooltip saying what it does):

| Where | What |
|---|---|
| Top bar | model name and kind (doc / doc from a file / GLB file), Save to my models, Open file…, Screenshot (PNG of the view, labels included), ? (help) |
| Models | the list and its Find box |
| Model info | triangles, vertices, size, file size, draws, materials, bones, clips, morphs, sockets, colliders (hover a row for what it means); Run check (docs) |
| Display | Shaded, Wireframe, Weights (pick one bone to see only its weights), Bones, Colliders, Sockets; greyed out when the model has none. 1 view / 4 views, bone names, Detail level (LODs) |
| Camera | Front, Back, Left, Right, 3/4, Top, Under, Reset; turn around the model |
| Scene | background, lighting (studio / soft / flat / dramatic), brightness, grid and shadow. Kept in this browser; headless renders always use the defaults |
| Materials | each material's colour, finish and texture maps (click one to open it full size); hover a row to light up where it is used; show textures on/off |
| Blend shapes | a slider per morph target (only when the model has some) |
| Advanced tools | Edit the model, Paint template, Build (watch it being made, rebuild), Export variant (rig, vertices, textures), Kid preview, Op log. Docs only, except Kid preview |
| Playback bar | clip, play/pause, scrub, time, speed (0.1-2x), loop |

Keys: Space play/pause, 1-7 camera presets, F reset the camera, W wireframe, `[` `]` detail levels, `/` find, P
screenshot, H hide the side panel, ? help. The URL follows what is on show (`doc` or `glb`, `mode`, `clip`, `play`,
`view`, `views`, `labels`, `lod`, `rig`, `vertices`, `textures`, `kid`), so a reload or a shared link opens the same view.

Headless use (`core/render.js`, `tools/shot.mjs`, `tools/watchcap.mjs`) drives the same page with `hud=0`: the 3D view
alone, the whole window, no live reload. The URL parameters it uses are listed at the top of `web/view.js` (`doc`,
`views`, `mode` incl. `sockets`, `bone`, `clip`, `t`, `play`, `flex`/`axis`/`deg`, `yaw`, `view`, `pitch`, `zoom`,
`quad`, `fbones`, `fbox`, `cut`, `cutat`, `morph`, `attach`, `lod`, `rig`, `vertices`, `textures`, `textureSize`,
`sheet`/`cols`, `labels`, `vw`, `kid`, `watch`); `glb=<url>` shows a GLB file the browser can fetch (the exported ones
are at `/api/glbfile/<file>`). Server routes the page uses: `/api/docs`, `/api/glbs`, `/api/glbfile/<file>`,
`/api/open`, `/api/doc/<name>[/summary|glb|glbinfo|watch|check|pick|edit|undo|template|templatefile|paint|save]`.

The viewer used to carry an **Agent** panel (an AI building in the page, with a cost ledger). It was taken out in
Dec 2026 to keep the viewer about looking at models. The agent loop is still there for the command line
(`tools/local-agent.mjs`, `mcp/agent.js`, `npm run test:agent`), and so are the `/api/agent/*` routes.

## Conventions

Units are metres. +Y is up, the character faces +Z, and the character's left is +X. Sided bones end in `.L`/`.R`, and
`mirror: true` applies an op to both sides. Points can be `[x,y,z]`, or joint refs: `"chest.mid"`, `"head@0.4"`
(a fraction along the bone), or `{at: "hand.R.tail", offset: [0,0,0.1]}`. Flesh that uses refs re-flows when you
`move_joint`. Bind pose has identity rotations, so clip keys are XYZ euler degrees about world axes at each joint
(leg forward = -X; left arm: -Z lowers it).
A bone with a `set_joint` hinge or slide is keyed with one number instead (degrees about / metres along its axis).

## Files

| Path | What |
|---|---|
| `core/ops.js` | Op registry: typed params, defaults, examples, "did you mean" errors, mirror, replay |
| `core/skeleton.js` | `humanoid` (VRM-style names, optional fingers, `neckLength`) and `quadruped` templates |
| `core/sdf.js` | SDF shapes (sphere, ellipsoid, capsule/round-cone, cone, box, cylinder, torus, `loft`) + smooth CSG, `displace` noise, garment shells, `surfaceAt` (colour + material at a surface point, shared by the build and the bake) |
| `core/build.js` | Polygonise (manifold `levelSet`), simplify, project back onto the surface, SDF-gradient normals, colours, solids, skinning |
| `core/font.js` | Stroke font for `add_text` (block capitals, chamfered corners); shared with the viewer's Text ghost |
| `core/weights.js` | Heat-diffusion weights: cotan Laplacian + bone visibility (three-mesh-bvh) + CG solve per bone; shape-aware targets, `ownership`, `reach` cap, soft `minWeight` cut-off |
| `core/anim.js` | Procedural clips (idle/walk/run/wave/trot/wag), keyed clips (euler, hinge/slide numbers, moves, positions, ease/smooth), gait sampling, `worldPose`, CPU linear-blend skinning |
| `core/rig.js` | Joint types + limits, the pose evaluator, IK (damped least squares) / aim / piston solver, gait phases + foot paths |
| `core/mech.js` | Mechanical ops: `set_joint`, `add_control`, `add_ik`, `add_aim`, `add_piston`, `gait_clip`; `clipReport` (IK misses, limit clamps, snaps) |
| `core/mech-check.js` | Rigid-part clash test (exact manifold intersection) at joint limits and in clips with simulated limit fixes; ik-reach / snap / joint-limit / soft-solid |
| `core/building.js`, `core/destruct.js`, `core/destruct-ops.js`, `core/projbake.js` | Parametric buildings (add_building), the destruction solver + destruction_clip / destruction_set, the proxy LOD's projected facade bake |
| `core/mech-audit.js` | `mech_audit`: connectivity to the structure in every pose, overlap at rest, clip seams and loops, planted contacts, ground |
| `kit/mech.mjs`, `kit/verify.mjs` | Generator parts kit (doc builder, wheel, clevis, ram, louvres, chevrons, lamp, bolts) and the verify harness for unit acceptance scripts |
| `kit/track.mjs`, `crane.mjs`, `fittings.mjs`, `legs.mjs`, `air.mjs`, `index.mjs` | More kit parts: tracked running gear; boom, hook and telescope; slewing ring, hatch, handrail, exhaust, glass; mech leg, canopy, sensor head, container; tilt nacelle, landing gear. `index.mjs` exports them all |
| `core/check.js` | Score, problems + SIMULATED fix ops (`predicted`), flex test at realistic per-role angles, clip test, weight-leak test |
| `core/export.js` | GLB via glTF-Transform (separate vertex layout, COLOR_0 linear, 4 influences, 30 fps clips baked from the solved pose: rotation + translation tracks) |
| `tools/glbcheck.mjs` | Plays a doc's GLB with three.js's AnimationMixer and compares every bone to the solve (on and between the baked keys) |
| `core/forge.js` | Doc files, atomic apply, undo, build cache |
| `core/watch.js`, `web/watch.js` | Watching a build: progress events (ghost shapes, surfaces, solids, skin) streamed to the viewer, which draws them while it waits |
| `server.js`, `web/` | HTTP API + three.js viewer for docs and GLB files (see The viewer: `web/view.js`, `web/panels.js`, `web/docsearch.js`, edit mode `web/edit.js` + `core/pick.js`, `web/watch.js`, `web/unfold.js`) |
| `mcp/server.js` | stdio MCP front, no SDK dependency: forks `mcp/host.js`, re-forks it when the code changes (hot reload), `info` tool |
| `mcp/host.js` | The MCP tools (guide text, tool schemas, handlers) and this worker's own viewer |
| `core/inspect.js` | `inspect`: parts (bbox per part and per bone's skin), probe (surface, thickness vs voxel, owners), gap (shape/bone/part distance + webbing verdict), render focus |
| `core/render.js` | Headless-Chrome screenshot of the viewer (camera: view, pitch, zoom, focus, quad) |
| `core/creatures.js` | Creature templates (arthropod styles, bird, serpent, fish, tentacled), wings/tails for humanoid + quadruped, starter flesh for every template, IK leg lists, bone roles |
| `core/people/` | `add_person`: believable humans. `human.bin` (MakeHuman's CC0 body, sliders and skin weights, packed by `tools/bake-human.mjs`), `body.js` (sliders to a body and its skeleton), `mesh.js` (cutting, hems, simplifying), `hair.js`, `wear.js` (clothes cut from the body surface), `layers.js` (what is worn over stays over), `person.js` (face, eyes, blend shapes, assembly), `formal.js` (tall hats and trims), `species.js` (people who are not human), `index.js` (the op) |
| `core/morphs.js` | Blend shapes: `add_morph` / `remove_morph`, shape edits, per-vertex morph targets (carry with moved shapes, settle on the edited surface) |
| `core/retarget.js` | Retargeting: loads .glb/.gltf/.fbx/.bvh (three.js loaders in Node) or another doc, matches bones by meaning, world-space pose matching, root-motion scaling, facing detection; `import_clips` |
| `tools/fixtures/walk.bvh` | A small CMU/Mixamo-style mocap walk (T-pose, cm) for tests; regenerate with `node tools/make-bvh-fixture.mjs` |
| `core/springs.js` | Secondary motion: spring bones simulated over each clip (`clipFrames`, shared by export, check and glbcheck), `add_spring` / `remove_spring`, per-template spring presets |
| `core/material.js` | Material presets (steel, chrome, rubber, glow...), resolving a shape/solid's material + overrides |
| `core/uv.js` | UV atlas: cube-face charts (smoothed borders, star charts split at bone borders, rotated to tight boxes), skyline packing into one atlas, seam vertices duplicated |
| `core/bake.js` | Bakes base colour / ORM (AO, roughness, metalness) / emissive into the atlas; per-vertex ray-cast AO (three-mesh-bvh); edge dilation; built-in PNG encoder |
| `core/colliders.js` | Physics colliders: `add_colliders` / `remove_colliders`, per-bone capsule/sphere/box fits (mirror-pooled pairs, props, volume-true masses), controller, ragdoll joints + ignore pairs, OMI/KHR GLB patch, sidecar JSON |
| `core/rings.js` | Rings turned the wrong way (check code `ring-turned`): against their hinge and spokes, the rod they go round, or with a y turn that does nothing |
| `core/sockets.js` | Sockets: `add_socket` / `remove_socket` / `template_sockets`, bind-pose frames (up/forward, rotate), surface placement by ray to the skin, mirror |
| `core/gestures/` | The gesture library: `gesture {kind}` (index.js: the op, common params, role finder, the `ctx` API a kind builds with) and seven families of kinds (acting, goblin, mech, ground, fluids, organic, air; 134 kinds). See `docs/GESTURES.md`; writing kinds: `docs/gestures/AUTHORING.md`; tests `node tools/gestures/run.mjs [family]` |
| `core/beats.js` | `beat_clip`: a clip written as beats (rotate / value / move / reach a point on another bone and hold on / carry / back, eased, layered on a `base` clip), compiled to a plain sampled clip by solving the real pose each frame; reports the timeline, how well each reach held, and loops that don't close |
| `core/hands.js` | Anatomical five-fingered hands: `add_hand` (bones with hinge joints + sculpted flesh in a fine group per hand), `hand_clip` (fist / point / grab / claw / open / wiggle, or merged `into` another clip); the humanoid template's `fingers: true` uses it |
| `core/textures.js` | Image textures: PNG decoder, `import_texture` (crop any picture, overlap-blended seamless tile), triplanar projection baked per material (`add_material texture`, detail / color modes) |
| `core/template.js` | Paint templates: the upright atlas labelled per texel (eye, mouth, head, hand ... from the doc's shapes and bones), outlines + names + legend PNGs; `import_paint` (cleans copied lines) and the painted base colour used by the bake (`settings.paintTexture`) |
| `core/views.js` | The views paint template: six straight-on pictures of the model + a face close-up on one sheet (z-buffer rasteriser), and the projection of a painted sheet back onto the atlas |
| `core/papercraft.js` | Papercraft: union shell, `simplifyPaper` (sliver-free quadric collapse), ray-probed colours + labels, overlap-free unfold across folds (region pieces), tabs/numbers/mountain-valley lines, packed sheet PNG/SVG |
| `core/lod.js` | LODs: `add_lods` / `remove_lods`, per-part simplify (quadric and manifold, the better one) within a measured error cap, attribute transfer from LOD0 (weights, colour, material, normals, morphs), deviation report, MSFT_lod patch |
| `core/facet.js` | Ultra low poly: ring hulls (`add_solid {kind:'hull', sections}`), `settings.style 'faceted'` (flesh shapes -> rigid convex hulls sized to `settings.budget`), per-face paint, automatic joint overlaps (`settings.overlapNeighbours`), the `guide {topic:'lowpoly'}` text. The crowd export (`single`, `tint`) is `applyCrowd` in `core/rigmode.js` |
| `core/hulllod.js` | Hull detail levels (`add_lods` `'hull_mid'` / `'hull_far'` / `{kind:'hull'}`): every rigid part cut into pieces, small ones dropped, alike ones on a bone merged, each swapped for a greedy few-corner hull grown back inside its own box, smooth-shaded; called from `core/lod.js makeLods` |
| `core/fur.js` | Fur for baked exports: the combing direction per vertex (away from the nose through the skeleton), strand noise along it for the base colour and normal map, sheen settings |
| `core/feathers.js` | Feathers and scales for baked exports: overlapping tiles from a jittered 3D root grid laid along fur's flow, size classes by bone name |
| `core/finish.js` | Wood grain, brushed metal and wear for baked exports: the direction along each part, sharp-edge finder, per-texel wear (edges, grime, scratches) |
| `core/normals.js` | Normal-map bake: per-vertex tangents, SDF-gradient detail + material bump (grain, weave, fur, hair, ribs, leather, noise, or an image's brightness), tangent-space PNG |
| `core/heads.js` | `add_head`: anatomical head and face in head units, separate glossy eyes, painted brows / lashes / rouge, `smile` |
| `core/creaturehead.js` | `add_creature_head`: an animal or monster head on any neck (mouth, teeth, eyes, lids, ears, horns), nine kinds |
| `core/realhead.js` | `add_creature_head {style:'real'}`: thirteen kinds built like an animal's skull, as tables of measurements |
| `core/iris.js` | the iris paint of an eye: fibres, a dark ring, a round, slit or bar pupil |
| `core/faces.js` | `add_expressions` and `face_clip`: the muscles of a realistic head as blend shapes, and the moods made of them |
| `core/plumage.js` | `add_feathered_wing` and `wing_clip`: feather layout, mesh and picture, the solver that fans the feathers (`solveFans`), and the wing motions |
| `core/clouds.js` | `add_cloud`: banks, trails, storms and mist: the balls, the soft puffs and opaque inside, and the painted picture (`web/clouds.js`: the same cloud as true volume) |
| `core/airborne.js` | `airborne_clip`: mass lumps from flesh and solids, and the motion of a body that touches nothing (momentum kept, an arc, pushes) worked out from its poses |
| `core/ropes.js` | `add_rope` / `remove_rope`: ropes and chains held at both ends, worked out over each clip (gravity, floor, friction, the body under them) and baked into bone turns; called by `clipFrames` |
| `core/insides.js` | `add_insides` and `glow_clip`: bones, ribs, veins and organs laid inside the finished body and painted as they show through the skin, lamps and light waves (`web/glow.js`: the moving light) |
| `core/membrane.js` | `add_membrane`: the skin of a wing, fin or frill between bone chains, with its rods, weights and painted veins (`web/webs.js`: light through it) |
| `core/skinmap.js` | `add_skin`: hide that changes over a body (plates, scales, pebbles, scutes, hair, bare and creased skin), every scale placed by itself |
| `core/copybody.js` | `copy_body`: a finished body again (bones, flesh, solids, joints, sockets, every clip), moved, turned, scaled, recoloured |
| `core/jointkinds.js` | `set_joint {kind: 'mouth' \| 'lid'}`: which overlaps a jaw or an eyelid is allowed |
| `core/restclip.js` | `add_clip {holdRest}`: a clip of the rest pose (a shut door) keeps its channels; check `clip-empty` |
| `core/sinks.js` | check `clip-sinks`: a clip that goes under the floor, and the op that lifts it |
| `core/pace.js` | the speed at which each walk's feet stay put, for the export reply |
| `core/exportfinish.js`, `core/jpeg.js` | `export_glb {scale, textureFormat}`: the GLB at another size, baked textures as JPEG |
| `core/include.js` | `include`: wear a garment doc (refitted by bone names, scaled) or place a prop doc at a socket or bone; change detection for included files |
| `tools/mcp-reload-test.mjs` | `npm run test:mcp`: hot reload, load-error recovery, inspect, new camera renders through the real MCP front |
| `tools/selftest.mjs`, `mcp/learned.js`, `mcp/learned.json` | Self-test runs (measure a fresh AI's build, compare rounds, ledger) and the lessons they leave, shown at startup and in `guide`. See "Self-test runs" |

## Skinning and checks (v0.2, Nov 2026)

Changed after an end-to-end MCP test build of a stubby dwarf, where the v0.1 check could not be satisfied and its
fixes did nothing (`models/dwarf_axe.rig.json`, now also `examples/dwarf.rig.json` as the fat-body regression).

- **Shape-aware heat weights.** Build records, per vertex, the bones whose flesh shapes pass by it (`part.near`). Heat
  diffusion targets one of those (bones that own no shape — e.g. a shoulder without a capsule — count via their
  parent/child), never just the nearest bone, so a barrel torso isn't aimed at the arm beside it.
- **`settings.ownership`** (default 3): heat-weight multiplier for shape-confirmed vertices, so torso skin sticks to
  torso bones. **`settings.reach`** (default 3.5): each bone's weight fades out past reach x its flesh radius — a 10%
  weight tail 0.3 m from a joint still smears skin under linear-blend skinning. `packWeights` now cuts `minWeight` softly
  (w − minWeight), so dropping a tail leaves no step. Set `ownership: 1, reach: 0` for v0.1 weights.
- **Flex test** bends each bone to a realistic angle for its role (`ROM` in check.js: spine/chest 30, shoulder 25,
  arms 70, upperLeg 60...) instead of 70 for everything; measures only edges that deform; reports `stretch`
  (95th percentile, warn > 2.2) separately from `squash` (compression, normal for LBS), plus `near` (bind-pose hot spot)
  and which bones own that skin.
- **Simulated fixes.** For each flagged bend or clip, check tries a few local `weight_edit`s (smooth, or remove a
  far-away tail) on a copy of the dense weights and only offers one that lowers the stretch by >= 7%, with `predicted`.
  The prediction equals a rebuild with the op appended (tested). Otherwise the message says it is geometry and names the
  joint to move. v0.1 fixes were spheres at `bone.head` that often touched no vertex at all.
- **clip-stretch** (every clip that ships, 16 samples) and **weight-leak** problems. `set_ops` now returns the same full
  check as `apply_ops`. `render flex:` defaults to the role angle.
- **Ops:** `edit_solid` (set colour/bone/segments; primitive fields; `translate` works after booleans). Mirrored ops
  return both sides (`id` + `mirrorId`). Fixed: `edit_shape {id:'x.L', set:{radius}, mirror:true}` silently skipped
  `x.R` whenever nothing in `set` was sided.
- Viewer: per-bone weight colours use Kelly's max-contrast set (v0.1's golden-ratio hues gave near-identical neighbours).

## Mechanical rigs (v0.3, Nov 2026)

Robot arms, legged robots, turrets and pistons: `examples/robot_arm.rig.json` (6-axis arm + parallel gripper +
balancer rams, pick-and-place by IK), `examples/cyber_dog.rig.json` (soft core under rigid armour plates, hinged IK legs
with knee rams, trot/walk gaits, head aiming at a look target), `examples/turret.rig.json` (yaw/pitch aim chain,
barrel recoil on a slide joint, unlimited radar spin). Everything the solver does is **baked into plain FK tracks**:
the GLB plays in any engine with no IK runtime (`npm test` plays every example's GLB with three.js's AnimationMixer and
compares each bone to the solve on every 30 fps key: error ~1e-7 m).

- **Rigid parts.** `add_shape {..., bone, rigid:true}` / `flesh_bone {..., rigid:true}`: the mesh moves 100% with its bone
  (no blended skin at the joint, no heat-weight solve). Rigid shapes default to one group per bone (`rigid_<bone>`), so
  each bone's shapes smooth-blend into one watertight part. `add_solid {bone}` was already rigid. Rigid parts are left
  out of the skin tests (flex, clip-stretch, weight-leak, bone-outside).
- **Joints: `set_joint`.** `hinge` (1 axis, degrees, `min`/`max`), `slide` (metres along an axis: pistons, telescopes,
  gripper fingers), `ball` (`limits: {x,y,z}` XYZ-euler degrees), `fixed`, `free` (default). Axes are named
  (`x`/`-y`/... in the parent's frame = world at bind, or `roll` = along the bone, for turntables and wrist roll) or
  `[x,y,z]`. With `mirror:true` the .R axis is mirrored so the **same value is the mirrored motion**. Limits clamp keyed
  values (add_clip reports it) and bound IK. A hinge given an euler/quat key is projected onto its axis.
- **Keys for joints.** In `add_clip`, a hinge/slide bone takes ONE number per key (`elbow: [[0, 0], [1, 90]]`).
  `moves` = translation offsets, `positions` = absolute world points (joint refs allowed) for target bones.
  `interp`: `linear` (default), `ease` (stop-and-go: zero speed at every key, robot moves), `smooth` (monotone cubic:
  passes the keys, never overshoots, so a 0 -> 25 -> 0 hinge never dips below 0). `ik:false` = pure FK clip.
  Euler keys interpolate **per channel, as typed** (like Blender/Maya euler curves): `[0,0,0] -> [0,200,0]` turns +200.
  (v0.2 slerped the quaternions, which took the short way, -160, and broke turntables.)
- **Clip validation.** `add_clip`/`gait_clip` check every key list up front: non-empty, `[time, value]` pairs, numeric
  increasing times, value shapes per family (euler `[3]`, one number only on a hinge/slide joint, `root`/`moves` `[3]`,
  `positions` points), `duration > 0`; keys outside `0..duration` are a warning in the op result. (Bad keys used to pass
  replay and crash check later.) The sampler also skips malformed key lists in older saved docs instead of crashing.
  `procedural_clip` errors when the skeleton has none of the bones that kind moves (it used to make a silent
  root-bob-only clip) and warns which ones are missing when some are.
- **Constraints**, solved every frame of every clip in skeleton order, pistons last:
  - `add_ik {chain, target?, tip?, orient?, pole?}`: damped-least-squares over the chain's joint DOFs (hinge angle,
    slide, 3 rotations for a free/ball joint) within limits; goals = tip position (+ tip direction with `orient`:
    `'bind'` keeps the tip bone's direction (flat feet, a level gripper) and with `level: true`, which the MCP tools
    write on new ops, its roll too (a waddling body does not tip the feet); `[0,-1,0]` points straight down, `'target'`
    follows the target's rotation). No target = a world control bone `<name>_target` at the tip. A joint parked on a limit (elbow straight at
    `min:0`) is nudged inside first, so chains only bend the way their limits allow. `pole` swings a free-rooted chain.
  - `add_aim {bone | chain, target?, axis?}`: turret yaw -> pitch, heads, searchlights. One free bone swings directly;
    hinge chains turn within their limits.
  - `add_piston {name, from, fromBone, to, toBone, radius?}`: `<name>_cyl` + `<name>_rod` bones that aim at each other,
    so the rod telescopes as the joint between the two bones moves; `radius` adds rigid cylinder/rod/eye solids.
  - `add_control {name, at, parent?}`: an explicit target/handle bone (no parent = world space, ignores root motion).
    Control bones export as extra glTF joint roots with no vertices.
- **`gait_clip`** (`trot`, `walk`, `pace`, `bound`, `tripod`, `wave`, `biped`, or `phases`): each IK foot target is
  planted for the stance and swung forward (lift arc) for the rest; phases come from the targets' side/front-back, so it
  works for 2, 4 or 6 legs. In-place loop; the result gives the matching forward `speed`, the auto `crouch` (body drop
  so every leg reaches both ends of the stride) and `maxFootError`. `keys` layer extra FK (tail, head) on top.
  `travel: true` gives real root motion: the root moves along `heading` at that speed and a planted foot stays fixed in
  the world. The clip then ends one cycle ahead of its start, so a looping player carries the root over.
- **Mechanical checks** (`core/mech-check.js`, part of `check`):
  - `clash`: each limited hinge/slide is posed at its min and max (pistons follow) and every pair of rigid parts is
    intersected exactly (manifold booleans); extra overlap vs bind > 4% of the smaller part = warn. The fix is a
    **simulated** safe limit (bisection; `npm test` rebuilds with it and asserts it clears). When another joint can gate
    the clash (a back folding out of a seat that is still in), the first fix is a `set_joint` `when` on that joint, which
    keeps all the travel outside the zone; the limit is the alternative. `clip-clash`: the same over
    every clip at 30 samples per second (12 to 150 per clip). `piston-travel`: a piston whose rod leaves its cylinder, or
    whose rod or cylinder runs past the far pin, in any clip or at any joint limit.
  - `ik-reach` (a target out of reach / blocked by limits), `aim-limit`, `joint-limit` (a clip asks past a limit:
    clamped; a warning with a ready `set_joint`, at no score, when a hinge loses 45 degrees or more or a slide half its keyed
    travel; rounding is not reported), `clip-empty` (a clip that never leaves the rest pose is not in the GLB:
    `add_clip {holdRest: true}` keeps it, and the tools write that on new ops), `ik-snap` (a solved joint jumps > 30 deg between two 30 fps frames: the per-frame solve flipped
    solutions, e.g. a target crossing behind a turret past its yaw limit), `soft-solid` (a solid with no bone gets
    skinned like flesh and bends). Mirrored .L/.R twins are reported once with `mirror:true` on the fix.
  - Flex test: a hinge bends only about its axis, to its limits; ball joints to their limits; fixed/slide are skipped.
- **Fixed on the way:** keyed clips returned the raw euler (not a quaternion) before the first key and after the last:
  NaN clip-stretch in check and garbage first/last frames in the GLB. `bone-outside` fired for every bone that only
  carries rigid parts (a robot scored 0). The GLB now bakes from the solved world pose (local rotation + translation
  per bone, hemisphere-continuous quaternions), so constraints, slides and pistons export. The GLB has one named
  mesh + node per part (`body`, `rigid_upper`, `sword`; `<part>_mesh` if a bone has that name) under a node named after
  the doc, all on one skin (it used to be one mesh named after the doc, so every part loaded as '<doc>').
- **Limits of the approach:** each frame is solved from that frame's keyed pose with no memory of the previous frame,
  so a chain can't "wind" past +-180 deg or remember which way it went round; `ik-snap` flags it. 30 fps baking
  differs from the solve by up to ~1 cm between keys on fast swings (`node tools/glbcheck.mjs <doc>` prints both).
  Pistons are free swings (no twist). No collision avoidance in IK (the clash check reports instead).

## Tracks, suspension and sequenced mechanisms (Nov 2026)

Added while building the sci-fi tank (`scifi/`); all of it is general.

- **`add_track {name, frame, drive, pulleys:[{bone, radius, spinRadius?}], links, sag?, phase?, tensioner?, anchor?}`**: a closed chain of `links`
  bones (`track_000.L`...) circulating round pulley bones. `radius` is the circle the link *pins* ride on; link k runs from
  pin k to pin k+1, so neighbours share a pin. The loop is rebuilt **every frame from where the pulleys are**, so suspension
  travel moves the track, and it is solved after IK and before pistons. You key one number, the drive pulley's hinge; the
  links move and every other hinged pulley spins at belt speed over its `spinRadius`. It bakes to plain FK.
  - **`tensioner`**: a slide or hinge bone carrying a pulley (an idler on a sliding carrier). It is solved every frame so the
    loop keeps its bind length; `check` warns (`track-tension`) if its limits stop it. **`anchor`**: the pulleys whose average
    place on the belt stays fixed (default: the drive). List the road wheels on a vehicle, so the links on the ground hold
    rim speed while the free spans absorb the difference.
  - The belt is **taut**: a pulley it would have to bend away from (a road wheel lifted above its neighbours, a roller
    under the line) is bridged. To make a wheel carry the track, press it *down*. `sag` droops upward-facing spans.
  - **Seamless loops:** the op returns `loopDegrees` (drive angle for one full circulation) and each pulley's
    `turnsPerLoop`; choose radii so those are whole numbers and a clip keyed `0 -> loopDegrees` closes on every bone.
  - `check` does not clash-test links of one track against each other (they meet at their pins by design); anything else
    in their way is reported as usual.
- **`add_ik axes:'y'`**: only those world components of the target count. A one-hinge suspension arm keeps its wheel at a
  height while the hull heaves and pitches; keying the target's `y` runs the wheel over terrain.
- **`add_clip disable:[names]`**: switch named constraints off for one clip while the others keep solving (a turret that
  plays keyed moves here and tracks a target there, with the suspension IK on throughout).
- **`set_joint interlock:{bone: value}`**: joints that must already be there before this one travels (a collar slid clear
  before the barrel halves part). The limit test in `check` poses them; `clip-clash` still tests the real sequence.
- `check` finds rigid-part pairs with a sweep over posed bounding boxes, so a 770-part vehicle checks in under 10 s, and
  its report keeps only the 12 biggest parts once there are more than 40.

## Geared joints, closed linkages and glass (Nov 2026)

Added while building the sci-fi VTOL (`scifi/scifi_vtol.*`); all of it is general.

- **`set_joint follow:{bone, ratio = 1, offset = 0}`**: a hinge or slide geared to another hinge or slide. Its value is
  `ratio x leader + offset`, plus any keys of its own as a trim, clamped to its own limits (a clamp is reported). It works in every
  clip and when `check` moves the leader to a limit, follows an IK-solved leader, and may follow another follower. `mirror:true`
  mirrors the leader's name. Uses: a pylon that counter-rotates so a nacelle stays pointed ahead while the wing sweeps (ratio -1),
  a two-stage telescope (0.5), gear trains, a rack (metres per degree). It is linear: a schedule that is not a straight line is keyed.
- **Closed linkages.** An `add_ik` chain whose target rides on another bone (a folding brace pinned to a landing-gear strut, torque
  links pinned to the oleo piston) is a closed loop. The joint-limit test in `check` keeps those loops assembled while it moves the
  driving joint, and no longer moves a link of the loop, or a follower, on its own. `check` warns (`follow`) about a follower whose
  leader does not exist or is not a hinge or slide.
- **`opacity`** on `add_material`, `add_solid` and `assign_material`: below 1 the surface is see-through (glTF `alphaMode: BLEND`, also
  in the viewer): canopies, visors, thrust plumes. Boolean the inside out of glass, so that what stands behind it is not inside it.
  `settings.textures: "bake"` has one opaque material and ignores it.
- **Viewer depth range** follows the camera distance (`fitDepth` in `web/view.js`). The fixed 1 cm (shots: 1 mm) near plane left only
  millimetres of depth resolution at vehicle distance, which turned thin raised panels into sawteeth.

## Parts authored in another pose (Nov 2026)

Added for the sci-fi walker (`scifi/scifi_walker.*`), whose armour only forms one sphere when it has folded up; all of it is general.

- **`add_pose {name, joints | moves | root | clip + t, ik?, limits?}`** names a pose of the rig: joint values directly, or the pose a clip
  reaches at time `t` (default its end; the clip may come later in the op list).
- **`add_solid {..., bone, pose: "<name>"}`** models a solid as it should look in that pose. Every coordinate, and any joint ref, means
  "here, when the rig stands in that pose"; the build carries the solid back to the bind pose on `bone`. Booleans work as usual, as long as
  everything merged rides the same bone (`boolean` refuses otherwise). `edit_solid {set: {bone}}` re-derives the transform. A posed solid
  cannot be pulled in by `include` yet (the pose belongs to the other doc's skeleton).
- **`add_pose limits: true`**: the limit test in `check` poses the whole rig there for joint limits on that side of the pose. Joints that only reach
  their fold limit with everything else folded no longer report nonsense clashes from the bind pose.
- **`allow_overlap {a, b, why}`** declares two parts (names or `*` patterns) that are meant to interpenetrate, such as telescope stages. `check` skips
  those pairs and returns the list under `mech.allowedOverlaps`. A name may be any part check names (a solid, a flesh group such as `sack` or
  `rigid_<bone>`, a merged part, `mark_<id>`) or a bone (every rigid part on it); an unknown name gets a did-you-mean over all of those (Dec 2026).

## Hard-surface solids (Nov 2026)

`add_solid` (exact CSG through manifold) now covers what an OpenSCAD-style modeller does, with the results rigid on
their bones like every solid:

- **`box` + `chamfer: c` / `round: r`:** every one of the 12 edges bevelled at 45° or rounded. It is the intersection
  of three extrusions of the face outline (an octagon or a rounded rectangle), one per axis. The volume is exact
  (test: within 0.01% of V − c²/2·Σedges + 6c³).
- **`extrude`:** a 2D `profile` [[x,y],...] in the solid's local XY plane (`center`, `rotation`), extruded `depth`
  along local Z.
  - `chamfer` / `round` treat every corner of the outline, convex and concave; `taper` shrinks the far face into a
    wedge.
  - Plates, brackets, armour panels, hazard stripes, a roll hoop. `mirror: true` mirrors the outline.
- **`revolve`:** a [radius, height] `profile` spun round the `from` → `to` axis (`degrees` for a partial sweep):
  caps, drums, wheels, lamps, a hard hat. The outline closes with a straight edge from its last point back to its
  first, so start and end it on the axis (radius 0) for a solid body; a profile that ends off the axis (a gown hem)
  spins that closing edge into a hollow cone.
- **`hull`:** the convex hull of `points` (joint refs or [x,y,z]), sharp; or with `radius`, of spheres at them,
  rounded. Good for armour that spans a joint, such as pauldrons.
- **`pattern`:** `{count, step}` makes copies in a row and `{count, axis, center, degrees}` copies round an axis,
  unioned: bolt rows, bolt circles, cooling fins, slats. Works on any kind.
- `edit_solid` can set every new field. `translate` moves hull points and pattern centres too.

Example: `models/exosuit`, a load-carrying exoskeleton worn by a humanoid operator (score 100). It has 45 hard-surface
parts riding the operator's bones:
- chamfered back frame and power pack with a fin pattern and hazard-stripe pattern;
- extruded roll hoop with a revolved work light;
- hull pauldrons, extruded hip belt and boot plates;
- outboard limb struts with revolved joint drums;
- side-mounted knee rams;
- revolved hard hat.

The crate (`models/cargo_crate`) rides a `cargo` control bone with a socket. The hands' IK targets are children of
`cargo`, so animating the load alone moves the arms. Clips: `carry` (biped gait_clip with the crate steady), `lift`
(squat with IK legs planted, crate from pallet height to the chest) and `carry_idle`. Sockets may now sit on control
bones, for exactly this.

**Lights** (`add_solid {switchable: true}`): the solid is drawn dark (`off` picks the colour) and a glowing copy
waits on the hidden bone `<name>_lit`; `add_clip {lights: {<name>: [[t, 0|1]]}}` switches it. It is ordinary bone
scale in the GLB, so every engine plays it.

**Where this stops and CAD starts:** these are exact meshes, not B-rep. There are no fillets on arbitrary edges after a
boolean, no sketch constraints or parametric history, no tolerances or assemblies with mates, and no STEP export. For
parts that must be manufactured, use a CAD kernel (OpenSCAD for printable CSG, CadQuery/build123d or FreeCAD for B-rep
with fillets and STEP) and bring the mesh in for rigging.

## Bedroom batch fixes (Dec 14)

- Parts hidden at rest (effects, lit copies) no longer count in the size, height or ground checks.
- A gesture that makes an effect in a second clip keys the parts it already has (`reuse`, written on new ops).
- Lights switch from clips (see "Hard-surface solids").
- Pictures: metals reflect a room with windows and a horizon; a doc baked above 1024 px is drawn from a 1024 bake
  (the export keeps its size), where it used to come back blank.
- `inspect {what:'gap', clip}` measures a shape skinned over several bones.
- `settings.unfold` opens triangles that simplifying folded over; check names them (`fold-over`).
- New warnings: `grain-lost`, `fold-over`, `morph-torn`. They cost no score.

## Effects, soft parts and cut faces (Dec 14, from five models built at once)

- **Hand-made effects:** `add_bone {rest:'hidden'}` makes a leaf bone whose parts are gone at bind and in every clip
  that does not key its scale. Clash and overlap tests leave it alone; check warns if no clip ever shows it.
- **One-off effects with `start`:** recoil, poof, confetti and the like happen at that second. Looping effects still
  just show from then on.
- **Smooth solids:** `add_solid {smooth:true}` shades round at low segments. New effect ops also get
  `soft:true` (round puffs with a faint shell, a see-through poof; puffs already faint, such as stink fumes, stay
  plain); saved ones replay as they were.
- **Cut faces:** a new `boolean` subtract keeps the cutter's colour and material (`paint:'tool'`) when the cutter was
  given one. Saved docs replay as before.
- **Soft clash** (`core/softclash.js`): check warns, at no score cost, when a hanging part (beard, hair, tail, tentacle)
  sinks further into another mesh during a clip than at rest. Parts inside one mesh are not tested.
- **Glow colours:** check notes when several glTF materials exist only because their glow colours differ.
- **Help replies** stop at about 40k characters and name the ops to ask for next. Test tools log their calls to
  `out/test-logs` (`RF_LOGS`), not the real call log.

## Image textures (Nov 2026)

Any picture can become a material texture. The first ones were cropped from a 1920s mail-order catalog page (fur
trim, black plush, felt, a brocade lining, suede, corded tucks; refs/ + `models/textures/catalog_*`).

- **`import_texture {name, from, crop?, size, tile, gray}`** (MCP tool, `core/textures.js`; uses `sharp`, already in
  node_modules) crops a swatch and writes `<models>/textures/<name>.png`. It returns a 2×2 tiled preview so you can
  see the repeat.
  - Tiling is **overlap-blended**: a band past the crop's right and bottom edges is read, and the tile's left and top
    bands cross-fade into it. The pixel after the last column is the source pixel that really came next.
  - A half-offset blend (the usual trick) left square ghost patches on fur. When the crop touches the image edge it
    falls back to that blend.
- **`add_material {texture, textureScale (m per tile, default 0.1), textureMode, textureStrength}`** projects the image
  on every surface of that material, triplanar from world position and normal, so it needs no UVs and works on any
  SDF shape.
  - It is baked into the atlas, so set **`settings.textures: 'bake'`**; other modes list the texture in the export
    report as not shown.
  - `detail` (default): the image's light/dark modulates the shape's own colour (capped at 0–2.6×). One sepia print
    of fur becomes brown marmot on a brown shape or black coney on a black one.
  - `color`: the image's colours replace the shape colour by `textureStrength`.
- **Textures are files** next to the docs, so the op log stays a pure replay. A missing texture fails the export and
  lists the ones that exist.
- **`settings.groupTris {group: tris}`** reserves a triangle budget for a group whose area wouldn't earn it. Example:
  a face under a hat beside a long coat got 1.4k tris by area and 7.3k with `{head: 9000}`.
- **Render guard:** a screenshot of one flat colour (the page never drew the model; seen with a 2048² bake on a
  machine low on memory) is retried with a longer budget. If it is still blank it is an error that says so, instead
  of a blank image that looks like success.
- **Example:** `models/flapper` is the centre woman of the catalog page: a Peco plush coat (`catalog_plush`) with a
  marmot coney shawl collar and bell cuffs (`catalog_fur`), a felt cloche (`catalog_felt`), a bob, silk stockings,
  pointed shoes and anatomical hands. Its `catalog` clip holds the illustration's stance; the arm pose is computed as
  quaternions from target directions. Score 95.
- **Measured** (npm test):
  - PNG decode is exact;
  - an imported tile's wrap step equals its neighbour step (0.022 vs 0.022);
  - a textured ball's baked grain is 0.35 vs 0.00 plain, and detail mode keeps the shape's hue.
- **Limits:**
  - triplanar only (no UV-mapped images);
  - small painted features (eyes, lips) blur at 1024² on a full figure, since atlas texels are spread by area;
  - 2048² bakes need memory for headless renders.

## Hands (Nov 2026)

`add_hand {name, parent?, at?, dir?, palm?, side?, size?, curl, spread, flesh, color, nails, detail, mirror}` builds a
complete five-fingered hand. On an existing bone (`hand.L`) it rebuilds that hand. With `parent` + `at` + `dir` it
grows a new one anywhere: a creature made of hands is a handful of `add_hand` ops.

- **Bones:** a palm (wrist → middle knuckle) plus thumb, index, middle, ring and little at 3 bones each.
  - Proportions come from real hands (fractions of the hand length S): palm 53%, palm width 82% of the palm, fingers
    middle 44% > ring 41% > index 38.5% > little 32.5%, phalanges 46 / 30 / 24%.
  - The knuckles lie on an arc (the little knuckle sits lower), the fingers fan slightly (`spread`), and every joint
    has a little rest curl (`curl`).
  - The thumb starts low on the palm side, 42° out and 16° toward the palm. It flexes *across* the palm, so in a fist
    it lies over the index and middle fingers. An earlier version flexed toward the palm and hooked back to the wrist.
  - Every finger joint is a **hinge** about the axis across its finger, and +angle curls toward the palm. Limits:
    MCP -20..90, PIP 0..100, DIP -5..75; thumb -15..50 / -10..60 / -15..75. Clips key each joint with one number.
- **Flesh** (`flesh: true`), in a group of its own per hand (`skin_<name>`), at a voxel of 1.3% of S (about 2.5 mm
  on an adult hand). Each hand samples only its own small box, so a body with hands still builds in about 10 s.
  - A slim rounded palm core plus one metacarpal capsule per finger, so the hand is narrow at the wrist and wide at
    the knuckles; a plain box read as a mitten.
  - Thenar and hypothenar pads, knuckle bumps, and tapered phalanges with small blends, so the fingers stay apart
    (check: inspect gap).
  - Raised nails in their own colour (`nails`, gloss).
  - A wrist sized to the forearm's flesh. Its capsule is pulled back to @0.93 so its cap hides inside the wrist, and a
    starter `flesh:<hand>` capsule is replaced.
- **`hand_clip {name | into, pose, hands?, duration, hold, amount, phase}`:** poses `fist`, `point`, `grab` (holding
  a bar), `claw`, `open` and `wiggle` (fingers ripple in turn).
  - The result is an ordinary clip of hinge keys.
  - `into: 'walk'` merges finger keys into an existing clip, such as a gait_clip walk with rippling paws; `phase` puts
    hands out of step.
- **Template:** `new_skeleton humanoid {fingers: true}` now builds these hands (and fleshes them with `flesh: true`),
  where it used to make straight finger stubs: equal lengths, all knuckles at one point, no flesh.
- **Examples:** `models/handsperson` is a 1.75 m humanoid with two hands and fist / point / wiggle clips (score 93).
  `models/handbeast` is a creature of seven hands:
  - four walk on their palms at the ends of arched arms (3-bone IK legs, `gait_clip` trot with rippling fingers);
  - a crown hand on a stalk has an eye in its palm;
  - two small hands grab at the front.

  It has 128 bones and scores 85; the build takes about 45 s.
- **Measured** (npm test): middle finger 8.4 cm on a 19 cm hand, 3.9k tris per hand, fingertips 11 mm apart (no
  webbing). A fist closes every fingertip toward the palm, and the GLB plays back exactly.
- **Limits:**
  - each hand is its own mesh, so there's a faint seam at the wrist (like a cuff);
  - fingers spread only by their rest fan (MCP is a hinge, not a ball);
  - full finger bends stretch the knuckle skin about 2× (check notes it; real skin does too);
  - the creature takes about 45 s to build.

## Mech-goblin spin fixes (Nov 2026)

A goblin with mechanical legs and a revolver, built entirely through the MCP tools, turned up four rough edges:

- **Socket aiming:** `add_socket keep: 'forward'` (see Sockets).
- **Clash advice:** a front knee ram swung through the thigh at full bend, and the only offered fix was "knee max 5°".
  - The clash message now says how much of the travel the safe limit keeps.
  - Under 40%, it calls the limit the wrong fix. For a piston it says to re-add it offset along the hinge axis, so it
    rides beside the joint, or anchored on the side that opens. For other parts it says to trim or move them on the
    fold side.
  - Problems carry `keeps`.
- **Triangle budget:** `maxTris` used to be shared by RAW triangle count. A group on a finer `groupDetail` voxel has
  far more raw triangles for the same area, so the goggles took 3.8k against the body's 4.7k, and thin hoses dropped
  the body to 3.5k (score 90 → 74).
  - It is now shared by surface area, finest groups first. A fine group keeps what it can't shed, with a note instead
    of a warning, and the coarser groups share the rest. The mech goblin's body went from 4.7k to 7.9k tris (score 95).
  - Build's simplify loop also stopped treating "no change yet" as a reason to stop. Only a count that gets worse
    ends the search, the same fix as in LODs.
- **Masses:** per-material densities (see Physics colliders).

## Build/check robustness (crab shakedown, Nov 2026)

From a 55-bone crab built with no template (`models/crab.rig.json`):

- `apply_ops` / `set_ops` are all-or-nothing **including build and check crashes** (`Forge.applyChecked` /
  `commitChecked` save only after both succeed; a crashing batch used to be saved and brick the doc).
- Flesh debris islands (specks where flesh is thinner than the voxel) are dropped, with a build warning naming the shape.
- `too-thin` / `thin-tips` checks: shapes thinner than the voxel size allows, and tapered capsules whose tips break off,
  with the `settings.detail` that would keep them.
- `settings.detail` has a cost guard: a build estimated over ~2 min is refused with a suggested detail (`opts.slowOk`
  skips it). A crab at 0.0012 m had blocked the tool for 7 minutes.
- Simplify keeps its best result (manifold's simplify is not monotonic in tolerance); `tri-budget` suggests a detail.
- The sampling grid is snapped to multiples of the voxel edge, so mirrored models get mirror-symmetric meshes and checks.
- MCP output is compact JSON (short arrays on one line).
- `render` refuses a viewer on `RF_PORT` that does not serve the doc (another `RF_MODELS` folder) or serves a different
  copy of it (op hash differs); that used to return a blank PNG as success.

## Inspection and hot reload (Nov 2026)

- **Hot reload.** `mcp/server.js` is a thin stdio front; the tools run in a worker (`mcp/host.js`). A watcher on
  `core/`, `mcp/` and `server.js` marks the worker stale on any change, and the next tool call re-forks it (in-flight
  calls finish first), so an agent fixing rig-forge sees its fix on the next call instead of after a session restart.
  If the new code fails to load, the call returns the load error and nothing else changes; fix it and call again.
  When the tool list changes the front sends `notifications/tools/list_changed`. `info` shows the worker pid, when it
  loaded, the reload count, pending changes, the viewer URL and the models folder.
- **Own viewer per worker.** Renders are made by the worker's own viewer (`RF_PORT`/8480 if free, else any free port,
  kept across reloads), so they always use the current code and models folder. It used to reuse whatever viewer held
  8480, which could be another session's, with other docs or older code.
- **Cut view.** `render {cut:true}` removes everything nearer than the focus point `{at}` (or than the front of a focused
  part or bone; without a focus, in front of
  the model's middle): a closed box, cabin or building seen from inside. Cut solids show their insides; shadows are off.
- **Camera** (`render` and the viewer URL): `view` = front/right/back/left/3-4/top/under (top: looking down with the
  character's front at the bottom); `pitch` (deg; works on every view); `zoom`; `focus` = bone name(s) (frames their
  skin **in the rendered pose**, so a flexed claw stays in frame), a shape id, a part name, or `{at, radius}`;
  `quad:'axes'` = front/right/top/under in the 4-view. Cameras fit the region exactly (every box corner in view).
  Views from below hide the floor grid and add a fill light from underneath.
- **`inspect`** measures instead of guessing from pictures:
  - `parts`: every mesh part and every bone's dominated skin as bbox centre + size, plus the voxel size.
  - `probe {at}`: nearest surface point, thickness straight through it (vs the voxel: "only 0.67 voxels thick here"),
    the shapes and bone weights there; warns when the point is inside a shape but nothing was built near it.
  - `gap {a, b}`: signed surface-to-surface distance between two shapes, bones (their shapes) or parts, sampled on the
    primitives themselves (so buried or blended surfaces still measure), plus the verdict: overlapping, webbed by the
    blend (with the blend that would separate them), bridged under one voxel, or separate. Solids and built parts have
    no such field and are measured on their triangles (vertex to face and edge to edge; negative when they overlap).
    With `clip` (and `t`) the model is posed first, skinned flesh included: does a held thing stay in its grip. Without
    `t` it samples the whole clip (`frames`, default 13) and reports the closest and furthest moment and when the two
    touch.
  On the crab it found what the renders only hinted at: feeders 2.8 mm apart with a 4 mm blend (webbed), leg bases
  webbed, and the claw's moving finger overlapping the fixed one (the cause of its high flex stretch).

## Materials, UVs and baked textures (Nov 2026)

- **Materials.** `color` says what colour; `material` says what the surface is made of. Presets: steel, iron, brushed,
  chrome, gold, metal, rust, paint, plastic, gloss, ceramic, rubber, matte, skin, cloth, leather, fur, wood, stone, bone,
  chitin, glow (emits its own colour), plus the defaults flesh (shapes) and hard (solids). Any shape, `flesh_bone` or
  solid takes `material` and the overrides `metal`, `rough` (0..1), `emissive` (a colour or `'self'`) and `glow`
  (strength). Typos get "did you mean".
- **`add_material {name, base, metal, rough, emissive, glow}`** defines a named material; **`assign_material`** sets
  one on many shapes/solids at once by colour (`{color:'iron', material:'brushed'}`), by id pattern
  (`{ids:['plate_*','flesh:leg*']}`), or both. A paint-mode shape with a material paints the surface type too.
  Every example now has materials (e.g. the cyber dog: `armour` plastic, rubber, brushed and steel joints, glowing visor).
- **Per vertex**, metal/rough/emissive blend across shapes exactly like colour, and each vertex records its dominant
  material. `inspect parts` lists each part's materials with their share.
- **`settings.textures`** decides what the GLB carries:
  - `vertex` (default): vertex colours + one glTF material per surface material (metallic/roughness/emissive
    factors), each a submesh sharing the part's vertex data. Material borders follow triangles.
  - `uv`: the same plus a UV atlas (`TEXCOORD_0`), for painting textures by hand in another tool.
  - `bake`: UV atlas + baked textures in ONE material, no vertex colours: base colour, ORM (R ambient occlusion,
    G roughness, B metalness) and emissive (only if something glows). Works in engines that ignore vertex colours.
    `textureSize` (default 1024) and `ao` (strength, default 1). About 1-2 s per model; the GLB is cached per op hash.
- **UV atlas** (`core/uv.js`, no dependency): each triangle takes the cube face it points at most; ragged borders
  are smoothed; charts that fill under 45% of their box (a whole spread-limbed front) are split along skinning-bone
  borders, so seams land at joints; each chart is turned to its tightest box and skyline-packed into one square atlas
  at the largest even texel density that fits. Typical coverage 0.44-0.49 (goblin, dwarf, wolf, robot arm), no
  overlapping charts. `export_glb` reports charts, coverage, texels per metre and bake stats.
- **AO** is ray-cast per vertex (32 cosine rays against the whole model, bind pose) and interpolated: AO is
  low-frequency, so this is ~50x cheaper than per texel with no visible difference at game resolutions.
- **Viewer:** shows the GLB's own materials and textures under a dim studio environment (so metals reflect something);
  the weights view swaps in a plain matte surface so weight colours read on baked models too.
- **Tests:** `npm test` checks preset values and glow in vertex mode, and in bake mode: one material with all three
  textures, UVs inside 0..1, no overlap, coverage > 0.3, and that the goblin's head UVs sample goblin green from the
  decoded texture (2049/2049). `npm run test:mcp` drives a material typo, `textures:'bake'`, `export_glb`'s surface
  report, `inspect` materials and a baked render through the MCP tools.
- **Limits:** cube-face projection stretches triangles that face 45-60 degrees off their face by up to ~1.7x (fine for
  colour gradients; a hand-painted texture would want a proper unwrap). No normal or detail maps. `glow` above 1 is
  clamped (no KHR_materials_emissive_strength yet). Transparent glass isn't supported.

### Fur: strands that follow the body (Dec 5)

A furry material used to be lumps (`displace`) plus an optional `bump: 'fur'` whose strands all hang straight down,
so they ran across a back or a tail. Now a material with **`fur: true`** (the `fur` preset has it) gets, in a baked
export (`settings.textures: 'bake'`), strands that follow the body in the **base colour** and the **normal map**, and
a **sheen** layer. No triangles are added. `core/fur.js`.

- **Combing direction** (`furFlow`): fur lies away from the nose. Each bone gets a sign: + (head to tail) when its tail
  is further from the nose through the skeleton than its head, else -. So the spine chain runs toward the hips, and
  limbs, tail and ears run to their tips. A vertex blends its bones' directions by skin weight; within the head's
  radius of the nose the direction is straight away from the nose; a little gravity is added; the result is laid flat
  on the surface. The nose is a shape or solid named nose / snout / muzzle / beak / bill (the frontmost), else the
  frontmost skin of a bone named like a head; with neither, the flow is bones + gravity.
- **Strands** (`strand`): a 3D noise averaged along a short straight line in the flow direction (a line integral
  convolution), at two widths, plus wider clumps. Points along the flow share most of their line, so they agree;
  points across it don't. Nothing depends on a global coordinate, so streaks stay clean where the flow turns.
- **Width** defaults to 3 texels of the baked texture (8 mm on a 0.9 m kitten at 1024 px; finer needs a larger
  `textureSize`), never under 1.6. Streaks are 8 widths long.
- **Colour**: the base colour is multiplied by 1 +- `furContrast` (0.3); the dark between strands is warm (blue drops
  most), so white fur shades to cream, not grey. With a painted texture (`paintTexture`) the strands go over the paint.
- **Normal map**: the wide strands only (the thin ones are under two texels and ripple), `furDepth` deep (0.3 x width).
  Painted marks of another material (a skin nose on a fur head) keep their own relief: the normal bake reads the
  colour bake's per-texel material. A hanging `bump: 'fur' | 'hair'` on a furry material is dropped.
- **Sheen**: a `KHR_materials_sheen` colour texture (the fur's colour, lightened, x `furSheen` 0.35; black elsewhere),
  roughness 0.55. three.js and Blender read it; a viewer without the extension ignores it. Baked exports only: a
  vertex-colour export is left as it was.
- **Controls**: `add_material {fur, furLength, furWidth, furContrast, furDepth, furSheen}`; `settings {fur: false}`
  turns it off for a doc. The export report has `bake.fur {texels, strandWidth, sheen, nose, noseBone}`.
- **Cost** (kt_mitten at 1024): bake 3.7 s -> 4.7 s; GLB 1.66 MB -> 2.86 MB (noisy PNGs compress badly: colour
  128 K -> 745 K, normal 219 K -> 697 K, sheen 79 K).
- **Limits**: the outline is still smooth (no shells, cards or tufts); strands are as coarse as the texture; where the
  flow points straight out of the skin (a tail tip, a crown) they swirl; LOD levels bake their own, wider strands.
- **Tests**: `npm test -- --only=fur`: a dog on all fours (back runs to the tail, legs down, tail to its tip, crown
  back from the nose; unit and tangent), streaks along the flow, export with and without (`settings.fur`, a material
  with `fur: false`, vertex colours), op checks.

### Keeping parts out of the bake: `settings.bakeKeep` (Dec 6)

A baked export puts every surface into one opaque material, so a game can no longer tint a team-colour part or fade a
see-through one. `settings {bakeKeep: ['team_signal']}` keeps the parts made wholly of those materials as their own
vertex-colour material (COLOR_0, no UVs); see-through materials (`opacity`) are always kept. Report: `bake.kept`
(part names). A part that mixes a kept material with others is baked whole. Tests: `npm test -- --only=bakekeep`.
First user: the Gearfall Birds of North America (team-colour leg bands, the hummingbird's wing blur), which also export
their game lite + far levels with `add_lods {levels: [{like: 'lite', error: 0.015}, 'far']}`: each level gets its own UV
layout and bake, because a baked mesh's UV seams stop a later simplifier.

### Feathers and scales (Dec 6)

Overlapping rows of feathers or scales for baked exports (`settings.textures: 'bake'`), laid along fur's combing
direction (away from the beak), in the base colour and the normal map. `core/feathers.js`.

- **How:** roots sit in a jittered 3D grid (cell 0.7 x the feather width), kept to a slab one cell thick round the
  surface. A texel looks at the 125 cells near it, puts each root's tile in the frame of the local flow and normal,
  and shows the tile whose root is furthest upstream: roof tiles. No unfolded layout, so it follows the flow round
  bends like fur does.
- **A feather:** 1.55 widths long, rounded at the tip, its own tone, lighter toward the tip, a dark shaft, faint
  slanting barbs, a dark outline with the shadow under it. **A scale** (`scales: true`): 1.05 long, no shaft, lit
  along its middle, no sheen.
- **Size:** 12 texels wide by default (4 cm at 300 texels per metre; `featherSize` multiplies), x0.62 on bones named
  like a head or neck, x1.7 on bones named wing / tail / fin (`featherSizes`).
- **Normal map:** one root scan per texel, then the top tile's height at four offsets; a tile rises toward its tip
  and steps down at its edge.
- **Sheen** 0.2 for feathers (the fur sheen texture).
- **Presets** `plumage` and `scaly`; any material: `add_material {feathers | scales, featherSize, featherContrast}`.
  `settings {fur: false}` turns them off with the fur. Report: `bake.feathers {texels, width, kind, nose}`.
- **Limits:** a pattern on the surface, not separate flight feathers; tiles are as coarse as the texture (2048 halves
  them); size classes switch abruptly at a bone border; on tight curves a tile can be cut short (its root leaves the
  slab); the same swirl as fur where the flow points out of the skin.
- **Tests:** `npm test -- --only=feathers`.

### Wood grain, brushed metal and wear (Dec 5)

Three more finishes for baked exports (`settings.textures: 'bake'`), built on the fur streak noise. `core/finish.js`.

- **Wood grain** (`grain: 'wood'`, on in the `wood` preset): lines of two widths plus slow bands, along the part, in
  the colour (`grainContrast` 0.28), the roughness and the normal map.
- **Brushed metal** (`grain: 'brushed'`, on in the `brushed` preset): fine brushing along the part, mostly in the
  roughness and relief, a little in the colour.
- **Wear** (`wear: 0..1`): three things at once.
  - Sharp outward edges are rubbed through, broken up by noise so they chip. What shows is `wearUnder`: `polish`
    (the same metal, brighter and smoother: default for metals), `pale` (a lighter, rougher colour: default
    otherwise) or `metal` (bare steel, metalness 1: paint over metal).
  - Grime where the baked ambient occlusion is dark (so `settings.ao` 0 means no grime).
  - A few thin scratches along the part, in patches.
- **New presets:** `worn_metal` (bare metal, wear 0.6, brushed) and `chipped_paint` (paint, wear 0.6, bare steel
  under). Any material: `add_material {grain, grainScale, grainContrast, wear, wearUnder}`; `grain: 'none'` switches
  it off on a material based on wood or brushed. `settings {finish: false}` turns all of it off for a doc.
- **Direction** (`grainDirs`): a solid runs along the longest side of its own box (a plank, a bar); skin runs along
  its bones.
- **Turned pieces** (`add_solid {grainFit: true}`, written by the tools on new turned, patterned and from-to solids):
  each separate piece is brushed along its own main axis, so every slat of a row and a slanted brace run true.
- **Long streaks:** fur's averaged noise reaches about 9 cells, because its taps must stay a cell apart. The rest
  of a grain line's length comes from squashing space along the direction first (`streak`). That is exact where the
  direction is constant (a solid) and a mild shear where it turns.
- **Edges** (`wearEdges`): two faces meeting at more than 35 degrees and pointing outward, plus open borders, found
  per part after welding by position, kept in a grid for per-texel distance. Wear reaches 1.2% of the model's
  diagonal in from an edge (never under 2.5 texels).
- **Cost** (a crate with all three, 1024): bake 0.8 s -> 3.1 s; GLB 0.33 MB -> 1.40 MB.
- **Limits:** edge wear needs real sharp edges, so smooth SDF skin (a robot modelled as flesh) gets grime and
  scratches only; a turned part (a cylinder) is brushed along its length, not round it; pieces fused into one (a
  unioned frame) share one direction, and a saved solid without `grainFit` keeps the world-box one; a painted texture (`paintTexture`) keeps the grain but replaces the wear.
- **Tests:** `npm test -- --only=finish`.

### Paint templates: a texture painted by an image model (Dec 4)

The idea: hand an image model (or a person) something to paint over, and use the painting as the model's colours
(`core/template.js`). Since Dec 5 the default is **pictures of the model, not an unfold** (`core/views.js`): an
unfolded skin is a puzzle however it is cut.

**The views layout (default).**
- The template is one square sheet of straight-on pictures, each under its name: front, back, left side, right side,
  top, underneath (one scale), and a close-up of the face (1.25-2.5x, whichever fills the sheet best; left out when
  the head is over 80% of the front view). kt_mitten at 1024: 292 px/m, the face at 511, made in ~2 s.
- `.template.png` is the sheet in part colours (a thin darker line where two parts meet), `_look.png` the model's
  own colours, lightly shaded so its shape reads. The outline and names sit on the empty grey.
- **Import** projects the painting back: every texel of the model's texture (the upright cube atlas, which nobody
  sees) takes its colour from the pictures that see it, weighted by how squarely they face it (cube of the cosine),
  less at a picture's edges and depth steps, the face close-up counting extra. A texel no picture sees takes the
  nearest painted texel within 2% of the model's size, else it keeps the model's own colour.
- kt_mitten: 67% of the surface painted from the pictures, 20% from the nearest paint, 13% own (mostly surfaces
  inside other parts). Import takes ~1.4 s. A hue-rotated copy of `_look.png` comes back clean on the model, eyes
  and face included.
- **Limits:** the same thing seen in two pictures has to be painted the same, or the blend between them goes soft;
  detail is limited by the picture size (use 2048 for small features away from the face); the sheet's bottom
  quarter is often empty (the packer); no left/right mirror option yet; thin parts (whiskers) come out dashed.
- The unfolded layouts below (`paper`, `cube`) are still there: `--layout paper|cube`.

- **`paint_template {doc, size, layout, tris}`** (MCP) / **`rig-forge template <doc|file.rig.json> [--size 1024]
  [--layout views|paper|cube] [--tris 600] [--out dir]`**
  writes to `<models>/templates/`:
  - `<doc>.template.png`: each part filled with its own colour, black outlines round each piece, and the piece's name
    ("head, front", "ear L, back", "foot R, underside").
  - `_labels.png`: the same colours with no lines or names, i.e. a segmentation map.
  - `_look.png`: the model's current colours on the same layout.
  - `_legend.png`: the colour key.
  - `_coloring.png` (Dec 6): a **coloring book page**: outlines on white with each part's name inside its region,
    nothing filled in. Colour it by hand or with an image model and import it like the template (its lines and names
    are painted over from the neighbouring colour unless *keep lines*). Options, kept in the `.json` as `coloring`:
    `names` (false = outlines only; the small grey view titles stay), `lineWidth` (px of the outer outlines, 1..40;
    lines between parts are ~40% of it; default 3 at 1024, scaled with the size), `lineOpacity` (0..1, how dark the
    lines and names are; 0.3 = light grey that vanishes under the colouring). MCP: `paint_template {names, lineWidth,
    lineOpacity}`, and `recolor: true` redraws only that page (no rebuild, unset options keep their last values).
    CLI: `--no-names --line-width 5 --line-opacity 0.3`, with `--coloring-only` to redraw just the page. Panel: on the
    *Coloring book* tab, a names box and line width / darkness selects redraw it in about a second
    (`POST /api/doc/<doc>/template?coloring=1 {names, lineWidth ('auto' = default), opacity}`).
  - `_coloring_letter.png` + `.pdf` (Dec 6): the coloring page **for printing**, 8.5 x 11 in at 300 dpi. Every
    picture is its own tile, cropped to what is in it, with its grey name above it. The tiles are packed in rows (a
    row may stack short pictures in a column beside a tall one) at the one biggest scale that fits them all inside
    half-inch margins, trying every order of the pictures and both ways round of the paper. `gap` (inches between the
    pictures, default 0.25): more space, smaller pictures. `rotate` (default true): long thin top / underneath views
    (a long tail) may lie on their side, head to the left like the left side view; on a tie they do. The lines are
    drawn at print size from smoothed distance fields, not blown up, so they stay smooth. Paper / cube layouts print as
    one tile (everything cropped to what is on it). Option `paper`: `letter` (default) | `a4` (2480 x 3508) | `none`.
    Where each tile went is kept in the `.json` as `print.tiles` (`rect` on the template, `rot` 0 / 90 / 270,
    `place` on the page). **A coloured-in page comes back in as it is:** scan or photograph the whole page straight
    and import it (`import_paint` / *Import PNG…*). An image shaped like the page is recognised, and each picture is
    taken back out of where the page put it and turned back (any resolution; JPEG is fine). Panel: the *Print page*
    tab shows it; paper, gap and *turn long views* sit beside the other page options; *Print 8.5×11 PNG / PDF*
    downloads. CLI `--paper a4 --gap 0.5 --no-rotate`; MCP `paper`, `gap`, `rotate`. The PDF is written by hand
    (`grayPdf`: one Flate-compressed grey image, no dependency).
  - `_lines.png`: the part colours with the lines and no names, which the coloring page is redrawn from. Templates
    made before Dec 6 lack it: make them again to change their page's options.
  - `.json`: pieces, legend, the atlas fingerprint and how to use it.
- **In the viewer:** the *Paint template* panel under the stats (`web/unfold.js`). Pick the layout, size and
  (paper) piece count, press *Make template*, then flip between Template / Colours / Labels / Legend, click the
  image for full size, or download any of the PNGs and the JSON. It says when the model has changed since the
  template was made. Server: `POST /api/doc/<doc>/template {layout, size, tris}` (this viewer's pages only),
  `GET .../template` (what is there, `stale`, the doc's `paint`), `GET .../templatefile?kind=template|look|labels|legend|json[&dl=1]`.
  - **Import PNG…** (or drop the image on the picture) brings a painted copy back: the same as `import_paint`, with
    the mix (100 / 75 / 50%) and *keep lines* beside it. The model reloads with the paint (baking takes a few
    seconds). *Stop using it* sets `paintTexture: ''` (the texture file stays; the doc keeps `textures: 'bake'`).
    Server: `POST /api/doc/<doc>/paint?mix=&keepLines=1&name=` with the image as the body (64 MB at most, this
    viewer's pages only); `?paint=off` stops it. The same image under the same name again leaves the doc as it is and
    the viewer fetches the GLB again (its cache key has the texture's file time).
- **The two unfolded layouts.** Both keep world up at the top of every piece, seen from outside, never mirrored: that's what lets
  an image model recognise a face, a foot, an ear.
  - `paper`: the papercraft unfold (below) used only as a way to organise the texture, not to
    be built. A few big pieces, one per body region (head, torso, leg R, tail ...): the whole face is one piece with
    both eyes and the nose on it. See "The paper layout as the texture atlas".
  - `cube`: the bake atlas in an upright mode (`unwrapAtlas {upright}`): more, smaller pieces named by the side they
    face ("head, front", "ear L, back").
  - The template's json records the layout (and `tris`); `import_paint` and the export rebuild the same atlas from
    it. Paint made before Dec 4 has no layout recorded and stays on `cube`.
- **Labels come from the doc.** Each texel takes:
  1. the feature paint over it (eye, eyelid, brow, mouth, nose, ear, hair, horn, claw);
  2. otherwise a feature cut within 1.5 voxels (eye sockets, mouths);
  3. otherwise the shape that dominates there, by its id, group and bone (head, neck, hand, arm, foot, leg, tail,
     wing, torso).

  Other names keep their own words, with L/R from `.L`/`.R`. Solids are labelled by name and bone.
- **`import_paint {doc, from, name?, mix?, keepLines?, adjust?, align?}`** (MCP) / **`rig-forge paint <doc> <painted.png> [--name]
  [--mix] [--keep-lines]`** (finding a printed page in a scan or photo and moving the paint by hand: see "Scanned and
  photographed pages" below):
  - Resizes the painting to the template size and saves it as `<models>/textures/<name>.png` (default
    `<doc>_paint`), plus a `.paint.json` recording the atlas it was painted on.
  - Paints over the template's outlines and names from neighbours of the same label colour. Image models copy those
    lines; on the model they'd be black seams. The mask is grown 2 px to catch blurred copies.
  - Then bleeds the painting out over the grey gaps between pieces (max(4, size/128) passes), so filtering and
    mipmaps at a piece's edge pick up its own colour, not grey hairlines.
  - Adds `settings {textures: 'bake', paintTexture, paintMix}`. It skips that if the doc already has it.
- **On export**, `paintTexture` swaps the baked base colour for the painting, mixed by `paintMix` (0..1, default 1).
  - The bake then uses the template's layout (paper or upright cube) at the template's size.
  - Metal/rough, AO, emissive and normal maps are still baked.
  - LOD levels have their own atlases and keep the plain bake.
  - The GLB cache key includes the texture file's time, so a re-import under the same name shows up.
- **A changed model** has a different atlas fingerprint. `import_paint` notes it and `export_glb` reports
  `paintWarning`: make a new template and paint again.
- **Tried:**
  - Goblin example, 1024 px: 125 pieces, 12 labels (torso, leg, head, arm, foot, hand, ear, eye, mouth, nose, eyelid,
    neck), 3.6 s.
  - A round trip renders as expected: the look image with red and green swapped, resized to 900 px and imported,
    gives tan skin, green clothes and yellow-green eyes, each in its right place.
  - Horse (deconstructed): 330 pieces, but labels only as good as its bone names (torso, foot, limb, rear upper,
    neck, head, tail). A deconstructed mesh has no feature shapes, so no eyes.
- **Limits:**
  - Upright packing uses ~37% of the image (vs ~45% for the turned bake atlas).
  - Small pieces (fingers, eyelids) come out as many specks.
  - Re-importing `_look.png` doubles the AO, which is already in it.
  - The paint covers each piece's outside only. Seams between pieces are where an image model will be least
    consistent.
- **Tests:** `npm test -- --only=paint`. A small critter (body, head, two eyes) is checked for:
  - an upright atlas (every side triangle keeps world up);
  - labels head/eye and an "eye L/R" piece;
  - importing the lined template itself: over 95% of piece pixels come back to the plain label colour;
  - the exported base colour equals the painting, at the template size;
  - `paintMix 0` gives back the bake;
  - a changed model warns;
  - a missing texture folder fails clearly.

### Scanned and photographed pages: finding the page, moving the paint by hand (Dec 10)

A coloured-in print page came back "all off by a bit" (bn_bluejay, a phone photo). **Why:** the import took the
image, edge to edge, as the page. A photo isn't that: there was table showing on the right and below, the top of the
page was cut off, and the camera wasn't square on. The pictures sat about 3-5% of the page away from where the importer
cut them out, so the top and underneath views were badly off and the rest a few mm off. A flatbed scan does the same in a
smaller way (the glass is bigger than the paper, the sheet sits a few mm off the corner). So does a page printed with
"fit to page" (a few % smaller, centred).

- **The page is found in the image now** (`core/scanfit.js`, on by default for a printed page). It finds the four page
  corners in the image (a homography, so perspective and a slight turn are included). It fits them so that the
  template's silhouettes, placed as the print page placed them, land on the colouring, with clean paper just outside
  them. It searches scale and shift at 1/8 of print resolution, then climbs the eight corner coordinates at 1/8 and
  1/4. Each picture then gets its own small correction: up to 1.5% of the page in shift and 2% in scale, kept only
  where it clearly helps (for paper that isn't flat). About 4 s for a phone photo. The fit is kept only if it beats
  edge to edge; otherwise a note says so.
  - On the bluejay photo the corners moved up to 4.8% of the image width.
  - Known bias: colouring past the lines pulls the fit a little larger, so per-picture scale is held to 2%.
  - Tried and dropped: also scoring the printed grey outlines. In a phone photo they are under a pixel wide and mostly
    coloured over, too faint to steer anything.
  - The page is recognised by its shape, within 8% of the paper's aspect ratio (was 3%): a letter page on an
    8.5 x 11.7 in flatbed, or a photo with some table showing.
  - `align: false` / `--no-align` / the panel's *find page* box: the old edge-to-edge reading.
- **The paint can be moved by hand**: `adjust {x, y, scaleX, scaleY (or scale), rotate}`.
  - `x` and `y` are % of the page (or of the square sheet for a non-printed copy): +x = the paint moves right, +y = down.
  - Scale is about the middle of the page (1 = as is). `rotate` is degrees clockwise.
  - For a printed page it applies on the page, before the fit (so all pictures move together, as a printer's offset
    would move them).
  - Limits: x / y within ±25, scale 0.5..2, rotate within ±45.
- **What is kept**, next to the texture in `<models>/textures/`:
  - `<name>.source.<ext>`: the image as it came in, so the paint can be moved again without importing it again;
  - `<name>.check.png`: the pictures as taken out of the image, with the template's outlines over them in magenta.
    Where the colours sit off the magenta lines, the paint is off;
  - `<name>.paint.json`: gains `image`, `printed`, `keepLines`, `adjust` and `fit` (`corners` in image px, per-picture
    `tiles` {dx, dy, s}, `score` vs `score0`, `moved`).

  The texture PNG is made with the adjustment, so the export and the GLB carry it with nothing else to set.
- **Viewer** (*Paint template* panel):
  - *Import PNG…* now shows the **Check** tab after an import, and has a *find page* box.
  - Under *Stop using it*, a **Move** block (when the paint's image was kept): ← → ↑ ↓ buttons with a step (0.1-1%),
    x / y boxes, w / h scale in % (*together* ties them), turn in degrees, and *Reset*.
  - The Check picture redraws as you change them (~0.4 s, nothing saved). About a second after the last change the
    model gets the moved paint (a re-import from the kept image, ~10 s on a 2048 template), then reloads.
  - Server: `POST /api/doc/<doc>/paint?adjust=1 {adjust, reset, preview}` (preview answers with the PNG);
    `GET .../templatefile?kind=check`; `GET .../template` → `paint.{printed, adjust, fit, adjustable, checkStamp}`.
    `POST .../paint?align=0` turns the page finding off.
- **MCP** `import_paint {doc, from?, adjust?, reset?, align?}`. Without `from` it re-applies the kept image with the
  new `adjust`, merged over the last one (`reset: true` starts from none). Every call returns the check picture.
  **CLI** `rig-forge paint <doc> [<image>] [--shift x,y] [--scale s|sx,sy] [--rotate deg] [--reset] [--no-align]`.
- **A second cause, in the export: it changed the cached build** (`core/lod.js`, fixed).
  - The LOD checks build a `MeshBVH` on each part, and `MeshBVH` sorts the geometry's index in place. `units()` handed
    it the build's own `indices` for a part it didn't slice, so the first GLB export of a doc with `add_lods` reordered
    the triangles of its rigid parts (bluejay: wings, hands, tail fans, leg bands).
  - The texture atlas depends on triangle order. So any atlas unwrapped after an export came out laid out differently
    from one before it: a paint template, an import's projection, the next GLB. Which atlas the paint was read through
    depended on whether that process had exported yet. The viewer mostly had (template and import agreed); a fresh
    `export_glb` / CLI run and the first GLB after the import's settings op had not.
  - Bluejay: `b19b98…` before an export, `4c354…` after. Now every unit gets its own copy of the index (it already
    did when a part is sliced into pieces).
  - Test: the turret example with an LOD level keeps its triangle order and paint atlas through an export. Without the
    fix both turret and cyber_dog change.
  - Paint imported in the viewer after an export of a doc with LODs was laid out on the reordered atlas. Exports now
    warn `paintWarning` for it: import that painting again.
- **"The model changed since the template" for a pictures (views) template** is now about the pictures, not the atlas.
  The pictures are projected onto the model as it is at import, so the texture's `.paint.json` now records the atlas
  it was projected onto (export compares against that), and the import warns only if the pictures would now come
  out somewhere else (the template's `viewsKey`). The bluejay's pictures today are pixel for pixel the printed ones.
- **Tests** (`--only=paint`):
  - a coloured-in critter page made into a "photo" (turned 1.5°, table showing right and below, top cut off) comes
    back mostly in its label colours when the page is found, clearly better than edge to edge;
  - a page drawn 1% to the right comes back with `adjust {x: -1}`. That adjust is kept in `.paint.json`, re-applying
    from the kept image gives the same texture as importing with it, merge / reset / preview work, bad values are
    refused, and the export's base colour is the moved paint.
  - `--only=watch` (the viewer server): preview PNG, apply, info, the Check file, a bad rotate refused.
- **Limits:** the fit needs some colouring (an empty page has only thin lines to go on); a picture coloured far past
  its lines pulls toward the colouring; strong lens bend beyond the per-picture correction needs the hand adjustment,
  which moves all pictures together. There is no per-picture hand adjustment yet.

### Papercraft: the outside as a paper model kit (Dec 4)

`rig-forge papercraft <doc> [--tris 600] [--size 2048] [--split region|none] [--no-tabs] [--no-numbers]` (MCP
`papercraft`) writes these to `<models>/papercraft/` (`core/papercraft.js`):
- `<doc>.papercraft.png`: the model's colours, printable.
- `_labels.png`: label colours, a template for an image model.
- `.svg`: colours as an image under vector lines, so it prints sharp.
- `.json`: pieces, legend, stats and how to build it.

How it works:

1. **Shell.** Every part with at least 0.2% of the model's volume is welded and unioned (manifold) into one
   watertight mesh. Whiskers, glints and mouth lines are too small to cut, so they are only printed.
2. **Simplify for paper** (`simplifyPaper`): quadric edge collapse down to `tris`.
   - It never flips a face, never breaks the manifold (link condition), and never makes a sliver (quality floor 0.18,
     where 1 is equilateral).
   - manifold's own simplify stopped at 1,544 triangles on the kitten, and left fans of slivers that unfolded into
     confetti.
3. **Labels.** Each paper triangle probes the full model with a ray along its normal; the outermost hit wins, so an
   eye in front of the head skin wins. It takes that hit's colour and its label (the paint template's rules,
   `labeller()` in core/template.js). Features count toward a region: eye/mouth/nose go to head.
4. **Unfold.**
   - Pieces grow across shared edges, flattest fold first. Each new triangle is placed at its true edge lengths on the
     far side of the fold.
   - A triangle that would overlap its own piece (separating-axis test on a grid) waits for another edge, or starts
     a new piece.
   - `split: 'region'` (default) keeps a piece within one body region (head, leg R, tail ...).
   - Tiny leftover pieces are then hung rigidly on a neighbour wherever they fit.
5. **Sheet.**
   - Each piece is turned world-up: the area-weighted image of world up in its triangles. A cap with no up gets its
     tightest box instead.
   - One scale for every piece, skyline-packed onto a square.
   - Cut lines are solid and folds are dashed (valley) or dash-dot (mountain). Folds flatter than 3° are not drawn.
   - Every glued edge has the same number on both sides and a grey tab on one. A tab is shortened or dropped where it
     would cover its own piece.

**Fewer triangles make it much easier.** On `kt_mitten` (kitten in a basket, 7,834 model triangles, 2 s each):

| tris | pieces | glued edges |
|---|---|---|
| 300 | 13 | 163 |
| 600 | 21 | 321 |
| 1200 | 35 (a dozen one-triangle scraps) | 634 |

At 600 the head is one piece with both eyes and the nose printed on it. The calico patches land where they are on
the model. Printed 19 cm wide, the kitten stands ~6 cm tall (print larger over several pages for a real build).

**Label fixes this needed** (template.js, also used by paint templates):
- Compound words count as their root: earflap and earrim are ear, tailtip is tail.
- A bare `lid` (a basket's) is not an eyelid; `lid.L` still is.
- A solid takes a region only from its name's first word (`basket_body` is a basket, not a torso), then from its
  bone.

**Limits:**
- Pieces can have slits (cut edges inside a piece where it wraps round a leg), which are glued shut when built.
- One-triangle scraps remain at high counts.
- The sheet is square, not A4.
- A deconstructed doc's labels are only its bone names.
- (Done Dec 4: the paper layout as the model's UV atlas, below.)

### The paper layout as the texture atlas (Dec 4)

Not for building: the unfold is a metaphor for laying out a texture in big, recognisable, upright pieces
(`paperAtlas` in core/papercraft.js, what `paint_template` uses by default). Differences from the paper sheet:
- **Growth is round** (`grow: 'round'`: distance from the seed + 0.5 × the fold angle) and seeds are front-facing
  first, so a piece is a compact patch centred on the face, not a long strip.
- **Region rule:** features join their region with no side (eye, brow, mouth, nose, hair → head; claw → foot), and
  only limbs, wings, ears and horns split L/R. The face is one piece.
- **Every full-res triangle** takes the UVs of the paper triangle its centre projects onto (along its normal; the
  closest one if none). Each corner then picks the paper triangle's plane nearest to it within 3 px; a corner that
  would land across a slit gets its own copy of the vertex (`slitCopies`), so nothing streaks across a cut.
- **Small parts the shell left out** (whiskers, glints, a basket's weave) become "decoration" charts: each one
  viewed along its thinnest world axis, packed with the pieces.
- **Face features stay out of the shell** (`FACE_FEATURES`: parts named as eyes, eyelids, brows, mouths, and noses
  under a tenth of the model across). Each gets its own chart, seen from the side most of it is seen from (rays
  from ±x, ±y, ±z), not mirrored: kt_mitten's eyes are round 56 px charts seen from the front, a horse's eyes
  would be seen from the side. A 600-triangle shell can't follow a bulging eye: its triangles projected onto
  overlapping paper planes and came out in shards.
- **Depth per vertex** (`uvDepth`): how far below the paper surface (a decoration: behind its outer side). Where
  two surfaces share texels (skin in an eye socket under the face skin, the back of an ear behind its front), the
  bake (`bakeTextures`) and the template keep the shallowest, so a hidden surface's dark shading never lands on the
  one that is seen.
- **Faces nothing can see** (inside the union) take the uv of the piece under them like the rest, but 1 m deeper,
  so they show whatever is painted there and never win a texel (`chartOf -1`). They used to share one grey 4 px
  block, and the eyelids round a bulging eye, which the hidden test also catches, came out as grey wedges.
- kt_mitten at 1024: 72 charts (22 pieces + 50 decorations), ~32% of the image used (cube: ~37%), 331 of 7,834
  triangles hidden, ~600 slit copies, ~2 s.
- **Outer surface showing another surface's texels** (a sample whose texel was written from more than 1 cm away):
  kt_mitten 0.65% → 0.04%, kt_floof 0.92% → 0.11% (Dec 4: depth rule, then features out of the shell).
- **Round trip** (template → a hue-rotated "painting" → import → export → render): the paint lands where it was
  painted (`atlasMatches: true`), eyes included. Left: thin pale slivers at the ear rims (tiny decoration charts).

**Tests** (`--only=paint`):
- A 1,520-triangle sphere simplifies to ≤ 200 triangles, still closed, worst triangle quality > 0.15.
- It unfolds to at most 8 pieces, every edge at its true length (error < 1e-9), with no piece overlapping itself.
- The critter's sheet has head and torso pieces, an eye label, folds, glued edges and tabs.
- The critter's paper atlas: the same key twice, over 90% of visible triangles within 2.5× of the median texel
  density (no streaks), hidden faces 1 m deep and seen ones under it; eyes in a flesh group of their own become a
  front-view chart; template (paper) → import → export gives back the paint.
- The views layout: six named pictures on one sheet, no overlap, the same twice; importing the label-colour sheet
  itself brings over 85% of texels back in their own label's colour; the export's base colour is the paint.
- The bake's depth rule: two quads on the same texels, the front one keeps them whichever is baked last.

## Ship parts for Fleet Forge (Nov 2026)

Fleet Forge (a separate project, not in this repo) imports a Rig Forge GLB as a ship part whose clips play in its viewer, BROADSIDE
battles and QUARTERDECK: `node tools/import-glb.mjs part.glb` there, or its Parts page, **⬆ GLB…**. Each clip is played as a
loop, a scrub (doors, gear, guns deploying) or once per shot (recoil), and a bone can turn to the target. Build in
Fleet Forge part space: metres, origin at the mount point, +Y out of the hull, +Z to the bow. Moving parts must be
rigid, and materials named `ff_<role>` (hull, armour, bare, dark, glass, emissive...) take the faction's colours. A harness
and five worked parts (turret, hangar bay, sensor mast, missile pod, landing leg) live with that project.

## Rigid, static and clip-picked GLBs: `settings.rig`, `settings.skipClips` (Nov 2026)

How the GLB carries its rig, and which clips go in it. Set them for every export with the `settings` op, or for one file
with `export_glb {doc, rig, skipClips}` (the arguments win). `core/rigmode.js` applies them to the glTF document at the
end of `exportGLB`, before writing, so the physics and MSFT_lod patches still find their nodes; unused data is pruned.

| rig | what the file holds | for |
|---|---|---|
| `skinned` (default) | one skin; every vertex carries JOINTS_0 + WEIGHTS_0 | characters, anything with blended flesh |
| `rigid` | each part that rides ONE bone at full weight becomes a plain mesh under that bone; the bones keep their clips. Blended flesh stays skinned. LOD levels go to the `_LOD<n>.glb` files only (they can't sit in holders) | machines, buildings, props: no skinning cost, each part culled on its own, easy to instance |
| `static` | the bind pose baked into the vertices; no bones, skin, clips or blend shapes; parts merged into one primitive per material; sockets and colliders kept at their bind-pose places | set dressing, far LODs, things that only take up space |

`skipClips: ['collapse']` leaves clips out by name; names that match nothing come back in the report (`rig.unknownClips`).
A building's destruction still goes to the `.chunks.json` sidecar, so a game can run `core/destruct.js` itself.

Measured (three.js plays every file; `node tools/test.mjs --only=rig`): rigid plays every clip vertex for vertex like
skinned, and static matches the skinned bind pose.

| model | skinned | rigid | static |
|---|---|---|---|
| ffp_twin_turret | 40 KB | 26 KB | 17 KB, 16 -> 7 draws |
| mist_clock_tower | 62 KB | 40 KB | 31 KB, 12 -> 5 draws |
| goblin (flesh stays skinned) | 466 KB | 459 KB | 286 KB |

### One mesh per bone, one primitive per material: `settings.mergeByMaterial` (Dec 2026)

What a game engine wants from a machine or a building, done in the tool where `check` can see it instead of at load
time (gearfall `src/assets.js` merged every part per material on load; the bird building kits union-merged solids
with `K.join` and paid 2-4x the triangles).

- `settings {mergeSolids: true}` (now a real settings param; add_building / add_prop / add_vehicle still set it):
  every solid on a bone becomes one part named after the bone, its materials kept as primitives.
- `settings {mergeByMaterial: true}`: the same for EVERY part that rides one bone: solids, rigid flesh groups
  (`rigid: true` shapes) and marks on them. One mesh per bone, one primitive per material, by concatenation (no boolean
  union: the triangle count does not change). Skinned flesh that blends between bones and parts with blend shapes stay
  as they are. LODs still simplify each merged piece on its own (`part.pieces`, with each piece's kind).
- With `settings.rig: 'rigid'` that is one plain mesh per bone under its bone node. robot_arm: 14 parts -> 12,
  16,748 tris either way; rigid export 12 plain meshes, 20 primitives, every clip plays the same as the skinned file.
- Overlaps between parts merged into one are no longer reported (they are one part).
- Declarations written by solid name keep holding after the merge: `allow_overlap`, `mech_audit` `root` / `free` /
  `clash` match the pieces inside a merged part. When several declarations meet one merged pair their `max` volumes add.
- `settings {auditPieces: true}` (written on new merge ops, and by the `draw-calls` fix): the overlap and clash tests
  judge the parts as they were before merging, so limits mean the same and merging only changes the file. Without it
  (saved docs) a merged pair's contacts are summed: a door's trim, pull and knuckle together could pass the knuckle's
  limit.

## Smaller GLBs: `settings.vertices` (Nov 2026)

Every built triangle has its own three corners, so a faceted model (solids, buildings, props) stores ~3 vertices per
triangle where its shape has well under one. `{op:'settings', vertices: ...}` packs them at export (`core/slim.js`):

- `keep` (default): as before.
- `weld`: merges vertices whose every attribute is identical. Looks exactly the same; ~10-20% smaller, because a
  faceted corner still differs by its normal on each face.
- `flat`: also drops `NORMAL` from every part that is flat-shaded (each corner's normal is its triangle's face normal),
  so its corners merge too. glTF requires a viewer to compute flat normals when `NORMAL` is missing; three.js's
  GLTFLoader does it by turning on `material.flatShading`. Smooth flesh, parts with blend shapes and baked parts
  (tangents + normal map) keep their normals and are only welded. `export_glb`'s report has
  `vertices {before, after, flatParts}`.

Measured on the Above the Mist buildings: glass tower 1.89 MB -> 387 KB (30,840 -> 6,600 vertices), clock tower
269 -> 62 KB, paraglider 478 -> 147 KB; three.js renders of keep vs flat differ in at most 140 of 176,400 pixels, none
by more than rounding. Use `flat` for a game that loads with three.js or any spec-following glTF loader; keep the
default for code that reads `NORMAL` itself (e.g. alpha's QUARTERDECK crew models merge GLB geometry by hand).

## Creature templates (Nov 2026)

A crab built by hand took 55 bones and a dozen fixes; now it's one op:
`new_skeleton {template:'arthropod', params:{style:'crab'}, flesh:true, ik:true}` then `gait_clip {pattern:'wave'}`.

- **Templates** (`core/creatures.js`):
  - `arthropod`, with `style` crab / spider / insect / scorpion / centipede setting every other param, each
    overridable: `size`, `bodyWidth`, `bodyHeight`, `legPairs`, `legSegments` (2-4), `legLength`, `segments` (1 body,
    2 cephalothorax+abdomen, 3 head+thorax+abdomen, 4+ = a centipede chain with a leg pair per segment), `claws`,
    `eyestalks`, `antennae`, `feeders`, `mandibles` (fangs on a spider), `tail` + `stinger`, `wings`. Legs fan from
    front to back, go up and out to a knee, then down; the body height is solved so the feet land on y = 0.
  - `bird` (spread wings wing_1..3, neck chain, beak jaw, backward-knee legs, tail), `serpent` (spine chain lying on
    the ground, head + jaw), `fish` (spine chain, head + jaw, tailfin, pectoral + dorsal fins), `tentacled`
    (mantle + arm<i>_1..n tentacles resting on the floor).
  - `humanoid` and `quadruped` gain `wings` (span per side in metres; wing_1..3 from the back / shoulders) and, on the
    humanoid, `tailBones`. Their defaults are unchanged (same bones as before).
- **`flesh: true`** adds a starter body built for the lessons of the crab shakedown: radii never below ~0.7 voxel
  (tips and flat panels too), blends kept under each part's own radius (neighbouring legs and feeders don't web),
  claws with a real gap between the fixed and moving finger, insect wings as their own mesh, colours + materials
  (chitin, fur, cloth...) and eyes. Antennae, feeders and mandibles thinner than the body's voxel go to a `fine`
  group with its own detail (below).
- **`ik: true`** makes every leg an IK chain with a world target at its foot, so `gait_clip` walks it (8 crab legs in
  a `wave` gait plant within 1 cm).
- **`settings.groupDetail {group: voxel}`** gives one group its own voxel size, so tiny parts are fine without making
  the whole body slow (it's what the crab's antennae needed). `too-thin` now judges each shape by its group's voxel and
  suggests a groupDetail instead of a global detail.
- **Bone roles.** Template bones carry `role` (leg_root, leg_mid, leg_tip, antenna, eyestalk, feeder, mandible, claw,
  pincer, wing_1..3, fin, tailfin, tentacle, spine, tail, stinger...); check bends each to a realistic angle (antenna 50,
  leg root 35, wing root 70, fin 35...). Hand-made bones get the same by name (`antenna_*`, `leg3_1.L`...) or by
  `add_bone {role}`.
- **Procedural clips:** `slither` (serpent), `swim` (fish: body wave growing to the tail, fins paddling), `flap`
  (any wing_1..3), `undulate` (tentacles), `scuttle` (arthropod legs, FK; feet slide, use ik + gait_clip for planted
  feet). Each errors on a skeleton without its chain.
- **Check fixes found on the way:** `bone-outside` looks at every flesh group (each as its own field, so one group's
  subtract can't carve another); a debris speck of a few vertices (a flat panel's rim) is an info note, not a warning.
- **Scores** (npm test builds all of them with flesh, full check): crab 99, spider 98, beetle 99, scorpion 100,
  centipede 100, bird 99, snake 100, fish 99, octopus 100, angel 100, dragon 99.
- **Limits:** starter bodies are blockouts to edit, not finished art (wings are flat panels, the humanoid starter is
  plain). Insect wings are single bones (they don't `flap`; that clip drives wing_1..3 chains).

### Smooth necks and tails: `settings.smoothChains` (Dec 12)

A neck, tail, trunk or tentacle fleshed one capsule per bone swells at every joint (a string of balls). With
`smoothChains` each such chain (2+ bones in a row, pieces of one colour and material) is meshed as one loft curved
through the joints. Only the SURFACE changes: the per-bone shapes stay in the doc (`edit_shape flesh:tail_2` works) and
colour and skin weights are still taken from them (`core/chains.js`).

- On for new starter bodies, ready bases and species birds: the MCP tools write `smooth: true` on a `new_skeleton` they
  add. An op without it builds exactly as before, so saved docs do not change. The Australian bird generators set it too.
- `new_skeleton {smooth: false}` keeps the pieces (a segmented scorpion tail).
- An older doc: `check` says `beaded-chain` and offers `{op:'settings', smoothChains:true}`.
- Style `faceted` ignores it. Test: `npm test -- --only=smooth`.
- **A loft ends in a flat cap** (Dec 16, batch b1215). The quadruped starter's neck loft used to end as wide as the head,
  with its top-back corner outside the skull: a sharp horn behind the head, worse once a neck was moved steeper or the
  head shrunk (barflow, ploopy). `new_skeleton {neckTaper: true}` (written on new quadruped starters) tapers the last
  section to 0.05 H so the corner is buried; an op without it builds as before. A neck loft you write yourself should
  end inside the head and taper the same way. Test: `npm test -- --only=neckcap`.

### People: add_person (Dec 21)

How to use it, with every option: **[docs/PEOPLE.md](docs/PEOPLE.md)**. What it is and how it is built:

People built from ellipsoids and lofts came out as toys or as uncanny near-humans, so a person is now one op on real
anatomy: `{op: 'add_person', style: 'stylised', age: 34, sex: 'male', hair: 'side_part', beard: 'stubble', top: 'shirt',
bottom: 'jeans', shoes: 'boots', expression: 'smile', seed: 7}` (or `new_model {type: 'person'}`).

- **Body:** MakeHuman's base mesh, body sliders and skin weights, which its makers released as CC0 (public domain). Only
  that data is used, none of its program. Age, sex, height, weight, muscle, ancestry, and 153 named face and body sliders
  (`features`). A build takes about a second.
- **Styles:** `natural` (16k triangles), `stylised` (13k, bigger head, eyes and hands), `lowpoly` (1.8k, for crowds), and `real` (30k):
  natural, with clean hems and hairline (`core/people/finish.js`) and pores, freckles, stubble, hair strands and woven cloth from a
  three.js shader that ships with it (`web/people.js`, texture made by `tools/people-detail.mjs`). See [Real people](docs/PEOPLE.md#real-people).
- **Seed:** whatever is not named is picked by `seed`: face, colours, hairstyle, clothes. The same seed is the same person.
- **Wardrobe:** clothes are cut from the body's own surface, so they fit every body and bend with it. Skin that clothes
  cover is left out, so it cannot poke through. Each garment is then moved clear of the ones under it, on the finished triangles, and cloth
  that is well covered is left out too (`core/people/layers.js`).
- **Rig:** the humanoid bone names plus fingers, `eye.L/R` and `jaw`. Gestures, `hand_clip`, sockets, IK, LODs and
  colliders work on it. Clips `idle` and `walk` come with it, and idle blinks.
- **Face:** 11 blend shapes (blink, smile, frown, jawOpen, mouthO...) for `add_clip {morphs}`; `expression` sets the face at rest.
- **Limits:** one person per model. Clothes and hair are whole meshes: run `add_person` again to change them, `edit_shape`
  does not reach them. Cloth does not simulate. Shape settings such as `voxel`, `detail` and paint shapes do not apply to
  the person, only to flesh you add. Under-18s are always clothed, and `bust`, `buttocks-volume` and `stomach-pregnant` are refused for them.
- **Formal wear (Dec 23):** tailcoat, dinner jacket, frock coat, tunic, waistcoat, gloves, tall hats and 15 `trims` (bow tie, medals, apron...).
- **Species (Dec 23):** `species` puts nine kinds of alien on the same body, clothes and skeleton (`core/people/species.js`).
- **Monsters (Dec 24):** 31 fantasy monsters work the same way, best with `style: 'lowpoly'` (`core/people/monsters.js`).
- **Movement (Dec 24):** heel-to-toe walks in 12 manners (`way`), `run`, `stroll`, `turn`, relaxed hands and moving tails, ears and wings
  (`core/people/motion.js`). New people get it (`motion: 2`); saved docs keep their old clips.
- **Builds (Dec 29):** six heroic and glamorous grown-up `build`s with `face`, `stance` and clothes to match (`core/people/builds.js`), and
  soft movement, `soft`, which is off by default (`core/people/soft.js`; played live by `web/soft.js`). See [Builds and looks](docs/PEOPLE.md#builds-and-looks).
- Test: `npm test -- --only=people`, or `node tools/people.test.mjs core|real|hair|wardrobe|species|monsters|motion|builds|soft` side by side.

### Humanoid and quadruped starters, and planted walks (Dec 12)

`new_skeleton {template: 'humanoid'|'quadruped', flesh: true, body: 2}` (`core/starterbody.js`) is the starter built the
way the good rigs are: torso and limbs as lofts, a face (humanoid) or muzzle, jaw and nose (quadruped), hands with
fingers or paws, flat feet, and `idle` / `walk` clips (quadruped also `trot`). About 21k triangles for a person, 12k for
an animal. A humanoid's hip joints default to 0.66 of the template's width (`params.hipWidth` still wins).

- The MCP tools write `body: 2` on a fleshed starter they ADD. An op without it builds the old body, so saved docs and
  the ready bases (which reshape the old shapes by id) do not change. `body: 1` asks for the old one.
- `procedural_clip {planted: true}` (also written by the tools) plants a quadruped's paws in walk / trot / run / idle
  and a biped's feet in idle. Without it the four legs only swing: paws slid 25-90 cm and the animal travelled backwards.
- `check` warns `feet-slide` (no score cost) for any walk, trot or run whose planted feet wander.
- Test: `npm test -- --only=starter`.

## Secondary motion (Nov 2026)

`add_spring {bones:['tail_*'], stiffness:0.5, tipStiffness:0.3, damping:0.25, gravity:0.1}` makes bones lag,
overshoot and settle as the body moves: tails, antennae, ears, ponytails, tentacle tips, fins, wing tips, a belly bone.
`new_skeleton {springs: true}` adds sensible ones per template (antennae, eyestalks, feeders, tails, outer tentacles,
fins, wing tips); `remove_spring` undoes; `settings.springs: false` bakes everything rigidly.

- **Model** (`core/springs.js`): each spring bone's tip is a point mass pulled toward where the animation puts it in
  the world (natural frequency from `stiffness`: 0 = 0.5 Hz floppy, 1 = 6 Hz stiff; damping ratio `damping`;
  optional `gravity`), its bone length kept as a constraint and its swing capped at `limit` degrees from the animated
  direction. Damping is relative to how the animated body carries the tip, so steady motion doesn't drag a spring;
  only changes swing it. A chain whips because each bone hangs from its parent's actual tip.
  `tipStiffness` grades stiffness root to tip within each chain (tail_1..n, antenna_1..n.L and .R separately).
- **Baked**, like IK: springs make a clip stateful, so `clipFrames()` simulates the whole clip at the bake rate (with
  substeps for stiff springs). Looping clips run three cycles and keep the last, ending exactly on their first frame.
  Export, check's clip test and `tools/glbcheck.mjs` all read the same frames, so the GLB plays the springs in any
  engine with no physics runtime (glbcheck: 1e-7 m on the keys).
- **Two models that didn't work, kept as notes:** a spring aiming relative to its (lagging) parent compounded the
  lag down a chain, and a soft 4-bone tail curled ~180 degrees on a 40 degree turn. Springing toward a point measured
  from the swinging parent let the parent pump its child, and the chain rang for seconds. Springing to the animated
  world pose with length constraints settles properly.
- **Measured** (npm test, 4-bone tail, the body snaps 40 degrees in 0.15 s): a soft tail (0.45 to 0.25) lags 34
  degrees, overshoots 46, settles to 0.4 by 2 s; a stiff one (1.0) lags 3. Every template with `springs:true` keeps
  its score (crab 99, dragon 100, octopus 100).
- **Limits:** no collisions (a tail can swing through a leg; `limit` keeps swings sane). Springs respond to the
  animation, not to an engine's runtime movement (root motion in the game itself won't swing them; the baked clip does).

## Retargeting (Nov 2026)

`import_clips {doc, from, clips?, as?, prefix?, map?, inPlace?, loop?, fps?}` (MCP tool; `importClips()` in
`core/retarget.js`) puts animation from another skeleton onto a rig-forge one.

- **Sources:** `.glb` / `.gltf` (incl. VRM animation), `.fbx` (Mixamo's native download: parsed with three.js's
  FBXLoader in Node, textures skipped), `.bvh` mocap, or another rig-forge doc by name (its solved frames: procedural
  clips, IK, gaits and springs included).
- **Bone matching by meaning:** names are split into words (camelCase, `_ . : | -`, `Bip01 L UpperArm`), side words
  removed, prefixes ignored, and the rest matched to slots: Mixamo (`mixamorig:LeftUpLeg`), VRM / VRoid
  (`leftUpperArm`, `J_Bip_L_UpperArm`), Unreal (`upperarm_l`, `calf_r`, `clavicle_l`, `ball_l`), Blender / Rigify
  (`DEF-thigh.L`, `forearm.R`), 3ds Max Biped (`Bip01 R Calf`), Character Creator (`CC_Base_L_Forearm`), and
  rig-forge's own names, even as three.js mangles them (`upperArmL`). Fingers map by number or proximal/
  intermediate/distal. Spine, neck and tail chains map first-to-first and last-to-last (Mixamo's 3 spine bones onto
  rig-forge's 2). End/nub/twist/IK helper bones are skipped. `map {sourceBone: targetBone}` adds or fixes pairs.
- **Pose matching in world space:** each mapped target bone turns so it points where its source bone points:
  `target world = (source world(t) x inverse(source rest)) x C`, where C takes the target's rest direction onto the
  source's. T-pose sources on A-pose targets, different proportions and skipped intermediate bones all drop out.
  Unmapped target bones keep their rest relative to their parent.
- **Root motion:** hips travel is scaled by the ratio of hip heights (this also converts cm to m); `inPlace` keeps
  only the vertical bob. The source's facing is read from its hips (left to right) and turned to +Z, snapped to a
  clean 90 degrees when within 4.
- **Output:** an ordinary `add_clip` with the new `quats` key family (`{bone: [[t, [x,y,z,w]], ...]}`, slerped),
  keys reduced where slerping their neighbours reproduces them within 0.25 degrees. If the target has IK/aim
  constraints the clip is FK (`ik: false`) so they don't override the retargeted legs. Mixamo's one-frame
  "mixamo.com" bind clip is reported as a pose, not a motion.
- **Measured:** a real Mixamo FBX (65 bones, cm, T-pose) driven by a known motion maps 51/51 bones (fingers
  included) onto a fingered humanoid and every bone points within 0.01 degrees of its source, with the source turned
  0, 90 or 180 degrees. npm test: goblin to dwarf (doc and GLB routes) within 0.6 degrees, the BVH walk within 0.25
  degrees, its 60 cm of travel scaled to the target's hip height.
- **Limits:** no foot-plant correction (feet can slide a little when proportions differ a lot; add_ik + positions
  can pin them); twist around a bone's own axis follows the source's rotation, which is right for limbs but can
  look odd on bones whose rest twist differs a lot between rigs; non-humanoid sources map only where names say so.

## Blend shapes (Nov 2026)

`add_morph {name, edits, mirror?}` defines a morph target (expression, viseme, body change, corrective shape) as edits to
the SDF shapes: `{ids: 'jaw' | ['brow*'], translate, rotate (deg, added), scale (k or [kx,ky,kz] on radius/radii/size),
set (shape fields)}` and/or `{add: {...shape}}` for a shape present only in the morph. `mirror: true` makes `name.R`
from `name.L`. The goblin example has `blink.L`/`blink.R` (eyelids), `jawOpen`, `fat` and a `talk` clip.

- **How the target is computed** (`core/morphs.js`): the mesh never changes topology. Each vertex near an edited
  shape first rides along with the shapes that moved, turned or scaled, weighted by how much each owns it (a
  capsule's points slide with its end points, an ellipsoid's points scale with its radii), then settles onto the
  edited surface with Newton steps along the field gradient. Vertices nothing touches get exactly zero delta. The
  result is a glTF morph target (POSITION + NORMAL deltas from the edited field's gradient) on every primitive of the
  part, with names in `mesh.extras.targetNames`, weights 0 at rest.
- **Animation:** `add_clip morphs {name: [[t, w], ...]}` keys weights (exported as glTF `weights` tracks). Procedural
  idle / walk / run blink on their own when the model has a `blink` (or `blink.L` + `blink.R`) morph.
- **Preview:** `render {morphs: {jawOpen: 1, 'blink.L': 1}}` (viewer URL `morph=jawOpen:1,blink.L:1`), applied after
  any clip.
- **Checks:** a morph whose vertices can't reach the edited surface (too big or too far for a blend shape) and a
  morph that changes nothing are build warnings. UV / bake exports carry the targets onto seam-split vertices.
- **Lesson (eyelids):** a lid added only in the morph can only push nearby skin outward (projection moves each
  vertex to the nearest point of the new surface); around an eye socket there's no skin in front of the eyeball to
  push, so the blink did nothing. Give the base mesh lid shapes and MOVE them in the morph: the lid's own vertices
  ride down over the eye. That's how the goblin blinks.
- **Measured** (npm test): a ball moved 5 cm and a ball grown 20% land exactly (0.00 mm error), far vertices have
  zero delta; the goblin's four morphs move 240-2500 vertices each with 0-3 unreached.
- **Limits:** quality follows mesh density (a 1 cm voxel gives a faceted mouth corner); no sculpted (hand-drawn)
  deltas; solids (CSG parts) don't take morphs.

## Physics colliders (Nov 2026)

`add_colliders {bones?, skip?, shapes?, density, propDensity, inflate, controller, props, format}` puts hitboxes /
ragdoll bodies into the GLB; `remove_colliders` takes them out. Everything is fitted at export time from the built
mesh, so it follows any later edit.

- **Fitting** (`core/colliders.js`): every skin vertex belongs to its strongest bone, so the skin splits into one
  region per bone. Each region gets a frame along its bone, with the axis moved to the points' centre (a belly sits in
  front of the spine), and a 2D PCA of the cross-section. Then: rigid (mechanical) parts and flat cross-sections
  (> 1.45:1) get a **box**; stubby regions (length < 2.2 radii) a **sphere**; the rest a **capsule** (radius = 75th
  percentile distance from the axis). `shapes {pattern: capsule|sphere|box|none}` overrides the choice.
  - A `.L/.R` pair whose bones mirror is fitted from both sides' points together. The two colliders are exact mirrors,
    and the pair chooses its shape together.
  - Bodies too small to matter (pair-averaged under 0.15% of the total) fold into their parent; check names them.
- **Props:** solids on a skinned bone (helmet, axe, dagger) are left out of the bone's body. Each bone gets one
  oriented box (PCA) around all its props, fixed to that bone's body. Its mass is the props' exact mesh volume × their
  material's density. A solid on a bone with no skin (a robot finger) *is* that bone's body.
- **Mass:** fitted shapes overlap and boxes overfill, so the meshes' true enclosed volume (divergence theorem on the
  closed level-set / CSG meshes) is shared out in proportion to the fitted volumes.
  - Each body's density is the mean of its skin's **material densities**: flesh, skin, cloth, leather and fur 1000;
    wood 700; bone 1900; stone 2500; ceramic 2400. Metals are about 3000, the effective density of a machine part
    (shells, tubes, frames), not solid steel at 7850.
  - `add_material {density}` sets your own. `density` / `propDensity` on add_colliders override every body / prop.
  - Before this, iron mech legs weighed as much as flesh (1.2 kg a segment); now 3–4 kg.
- **Controller:** an upright capsule around the whole model (80th-percentile horizontal radius). A wide/flat or long
  creature (radius > 0.6 × height: crab, serpent) gets a box.
- **GLB:** one node `collider_<bone>` (and `<bone>_props`) per body, a child of its bone node. Its translation and
  rotation place the shape, so colliders follow every clip. `extras.collider` mirrors shape + mass, and the JSON chunk
  is patched with **OMI_physics_shape / OMI_physics_body** (Godot 4 imports them; capsule `height` = mid-height between
  the cap centres) and/or **KHR_implicit_shapes / KHR_physics_rigid_bodies** (`format: 'khr' | 'both'`). The
  extensions are listed as used, never required, and bodies are kinematic with their mass.
- **Sidecar:** export_glb writes `<out>.colliders.json` (`rig-forge-colliders/1`). It holds:
  - bodies with their GLB node names;
  - the controller;
  - **ragdoll joints**: each body hangs from its nearest ancestor body. Hinges and slides take `set_joint`'s world
    axis and min/max, limited balls their limits, everything else a cone from the bone role's flex range;
  - **ignorePairs**: non-adjacent bodies that overlap at rest, which a ragdoll must not collide or it explodes on frame 1.
- **Preview / check:** `render {mode: 'colliders'}` (viewer button *Colliders*) draws them as wires over a see-through
  skin, in any clip pose. `check` returns `colliders {bodies, totalMass, controller, joints, ignorePairs}` and notes
  merged bones or a ragdoll that falls apart into unconnected pieces.
- **Fixed during the build:**
  - Box frames were left-handed: `w = d × u` is a mirror, and its "quaternion" stood the crab's carapace box on end.
    The test now checks world extents and det = 1.
  - Ownership by weight ≥ 0.5 left the goblin's belly with no body; it now goes to the strongest bone.
  - A near-threshold thigh came out a capsule on one side and a box on the other; pairs now decide and fit together.
  - Solids inflated the dwarf's head to 105 kg; they are props now.
- **Measured** (npm test):
  - a 5 cm capsule arm fits r 0.0507;
  - a rigid 30×10×40 cm box comes back 0.30×0.09×0.40 in world space (2nd-98th percentile extents);
  - total mass = enclosed volume × density;
  - equal wood and iron boxes weigh 700 : 3000, and an add_material at 7850 weighs 7850;
  - goblin: 22 bodies, 45.5 kg, 21 joints, 20 ignore pairs, mirror-exact;
  - robot arm: all boxes, hinge axes from its joints;
  - crab: box controller.
- **Limits:**
  - one shape per bone (no compound/convex-hull bodies);
  - props on a bone share one box (an axe = one slab);
  - the joint limits are a starting point, not tuned;
  - the controller doesn't follow root motion (the game moves it).

## Sockets (Nov 2026)

`add_socket {name, at, bone?, up, forward, keep?, surface?, out?, rotate?, scale?, mirror?}` is a named attach point, for weapons,
hats, riders and effect origins. `remove_socket {name: 'grip.*'}` removes sockets. `template_sockets {only?, skip?}`
adds the standard sockets for the bones the skeleton has:
- humanoid: `grip.L/R`, `head_top`, `back`, `hip.L/R`, `chest_front`;
- quadruped: `head_top`, `saddle`, `mouth`, `tail_tip`;
- other creatures: `top` on the root bone (crab, fish, octopus).

- **Frame:** `up` is the world direction the attached prop's +Y points at bind pose and `forward` the direction its
  +Z faces. Each is a vector, an axis name (`'-z'`) or `'bone'`.
  - Forward is made perpendicular to up. `keep: 'forward'` keeps forward exact and tilts up instead: a gun barrel
    along the hand is `forward: 'bone', up: 'y', keep: 'forward'`. Before this, the goblin's gun needed a
    hand-computed up vector.
  - A prop modelled in rig-forge conventions (+Y up, front +Z, origin at its grip / base) lines up just by being
    parented to the socket.
  - Grips point a held item's +Y forward out of the fist, matching the goblin's dagger.
  - `rotate` (euler degrees in the socket frame) fine-tunes, e.g. `[0,0,180]` hangs a back sword blade-down.
- **One hat for a whole cast:** `scale` is the size anything parented to the socket is drawn at. Model the hat for a head
  0.2 m wide and give each character's `head_top` its own head width / 0.2. `include {socket}` uses it too.
- **Surface sockets:** `surface: [0,0,-1]` casts a ray from `at` onto the built skin and `out` adds a standoff. The
  socket stops at the first exit followed by open air, so a hip socket lands on the hip, not on the hand hanging
  beside it. A ray that finds no skin leaves the socket at its joint, and check says so.
- **GLB:** an empty node `socket_<name>` under its bone node with `extras.socket` (Godot imports it as a
  BoneAttachment3D). Socket refs resolve at export, so they follow `move_joint`. The same name again replaces a
  socket (handy while tuning). LOD files carry identical sockets.
- **Preview:** `render {attach: {"grip.R": "sword", "head_top": "hat"}}` (viewer `attach=grip.R:sword`) parents other
  docs' GLBs to the sockets in any clip pose. `mode: 'bones'` draws socket axes (x red, y green, z blue), with names
  when `labels` is on.

## LODs (Nov 2026)

`add_lods {levels: [0.5, 0.25, 0.1], coverage?, files, embed, minTris, drop, keep, people}`: each level is a fraction of the
full triangle count or a count. `remove_lods` removes them.

- **How** (`core/lod.js`): each part's finished LOD0 mesh goes into manifold and is simplified by edge collapse. Solids
  are welded first and flat-shaded again after.
  - Every LOD vertex then takes its attributes from the closest point on LOD0 (three-mesh-bvh, barycentric): skin
    weights (blended, top 4, normalised; rigid parts keep their one bone), colour, metal/rough/emissive, material,
    smooth normals and morph deltas.
  - So a level bends on the same skeleton, plays the same clips and keeps its blend shapes. Texture modes give each
    level its own atlas and bake at half the texture size per level.
- **Error cap:** manifold's tolerance is not an error bound. At a 17 mm tolerance a crab antenna's rings collapsed to a
  line and the antenna vanished (157 mm off). So the candidates are bisected on *measured* error against a cap of
  0.5% of the model's diagonal at LOD1, doubling per level.
  - Small, already-lean parts (an axe head's bevel, eyes, antennae) stay denser instead of changing shape.
  - Export notes when that keeps a level well above its ratio.
- **The check is two-way, on the surface** (Nov 29). Before, it measured only LOD0's *vertices* to the candidate. A
  flat wall's vertices are its corners, so a wall whose corners survived but whose face was gone or turned inside out
  measured ~0. On `wc_district_c` LOD1 the building reported 64 mm, while in fact it had a 2.3 m hole and triangles
  bridging 5.5 m off the building (6.7% of its area). A candidate must now pass all three tests:
  - **holes:** LOD0 surface samples (area-weighted) and vertices to the candidate, within the cap;
  - **bridges:** the candidate's surface samples back to LOD0, within the cap (long triangles spanning a gap);
  - **flips:** at most 0.5% of the candidate's area may face against every LOD0 face where it lies (folded or
    inside-out faces, which a game culls and shows as missing). Coincident back-to-back faces don't count.
  - When no candidate passes, the part stays at full detail; the level's notes list those parts.
- **People are built again, not simplified** (`people: true`, Dec 2026; the tools write it on new ops). A person's skin and
  clothes are open surfaces, which neither simplifier takes, so a level kept about 90% of the triangles.
  - `makePerson` asks the person builder (`personAt`, `personLevel`) for the same person at the level's share. A plainer
    `lite` setting also shrinks what has a fixed size: eyes, lashes, teeth, glasses, hems and cuffs.
  - Blend shapes keep LOD0's list and order, so clip weights fit every level. The doc's `weight_edit`s carry over.
  - Solids on the person (armour, tools) are simplified as usual, and the person makes up for what they kept.
- **Merged solids are simplified one solid at a time.** `mergeSolids` (add_building, the walking-city kit) joins every
  rigid solid on a bone into one part by concatenation, not a boolean union. Edge-collapsing that soup worked across
  overlapping boxes, and that is what tore the walls out. `mergeByBone` now records each solid's range (`part.pieces`);
  each solid is simplified on its own as the closed shell it is, then the pieces are joined again.
- **`drop`** (default true): solids whose largest side is under 2× the level's cap leave that level. That is 1% of the
  model's diagonal at LOD1, doubling per level.
  - `drop: 0.5` sets the size in metres at LOD1 (doubling); `drop: false` keeps every solid.
  - Never dropped: flesh, and solids, parts or bones named like eyes, pupils, irises, lenses, visors, lamps, lights,
    glow, beacons, mouths, teeth, noses, ears, brows or lids (matched per word: `eye_l`, `leftEye`, `head_lamp`; not
    `gear`). Also anything emissive, anything with blend shapes, and `keep: ["antenna*", ...]` (wildcards).
  - The level's `dropped` lists them, and the notes say how many and under what size.
- **Game levels: `'lite'` and `'far'`** (Dec 2026), the levels gearfall's `tools/slim.mjs` makes for the game, now made
  and checked by export: `add_lods {levels: ['lite', 'far']}` (mixable with fractions and `'proxy'`).
  - `lite`: an ABSOLUTE error of 1 cm (the game camera is the same for every model; a size-relative error let the 20 m
    Colossus lose its round lights), capped per piece at 15% of its thinnest side (a 5 mm lamp lens flattened and
    z-fought its housing); bill / jaw / beak / mandible parts keep every triangle.
  - `far`: 6 cm, 80% of the thinnest side, stops at a quarter of a part's triangles, and drops every part (solid,
    flesh group or merged piece) whose box diagonal is under 0.3 m. A game level never keeps more of a part than the
    game level before it (a ratio is where the simplifier stops, so `far` could otherwise come out denser than `lite`).
  - Tune one with an object: `{like: 'far', error: 0.03, thin: 0.5, ratio: 0.2, dropBelow: 0.2, keepBills: true}`.
  - The error is a measured bound (the same two-way surface `fits()` test), not a tolerance.
  - check reports each game level's `droppedParts` and `tintLost`, with problems `lod-dropped` (info) and `lod-tint`
    (warn: a team-tint material, the contract's `materials.require` or else `*_signal` / `*_armour` / `team*`, keeps
    under 75% of its area). Neither costs score.
  - robot_arm (detail 0.016): lite 1 cm, far drops the fingers, pads, wrist and balancers (all under 0.3 m) and flags
    the chrome they carried. Making both levels adds ~10 s to a check on that arm.
- **Measured after the fix** (wc_district_c, 4,304 tris, 90 m; 0.5 / 0.25 / proxy):
  - LOD1: 2,670 tris, max 386 mm, 0.05% of faces flipped, nothing dropped, building intact.
  - LOD2: 2,530 tris, max 469 mm; drops the two gangway posts and four leg ferrules (under 1.8 m).
  - mechgob LOD1–3: flipped 0–0.14%, its `eyes` group kept at every level (256 → 108 → 62 → 62 tris). LOD3 drops
    the 67 mm gauge.
- **Output:**
  - `export_glb` writes `<out>_LOD1.glb`... (`files`): complete GLBs with the same skeleton, clips, morphs, sockets
    and colliders.
  - `embed: 'msft'` (default) puts the levels in the main GLB with **MSFT_lod**: the level holders hang outside the
    scene, so loaders that ignore it show LOD0 only. `MSFT_screencoverage` defaults to 0.6×√(next ratio), culling
    below 1%.
  - `'nodes'` puts `<doc>_LOD0`, `<doc>_LOD1`... groups in the scene sharing the skin, for your own LOD group;
    viewers that ignore LODs draw them overlapping.
  - `'none'` writes the files only.
  - Export reports per level: tris, max / p95 deviation (both ways, including dropped solids), the worst bone and the
    flipped share (`flippedPct`).
- **Preview / check:** `render {lod: 2}` (viewer `lod=2`, server `/api/doc/<doc>/glb?lod=2`). `check` returns
  `lods: [{level, tris, maxDevMm, worst, flippedPct, dropped}]`.
- **Viewer version switcher** (`web/view.js`): one view, flipped in place, keeping the camera, the clip and its time.
  - **LOD** row: *Full*, *LOD1*…, *Proxy*. The `[` and `]` keys step through the levels.
  - A doc with no `add_lods` gets the default levels (0.5, 0.25, 0.1) as a *preview* (`Forge.lodPreview()`: the doc's
    ops plus a default `add_lods`, never saved, sharing the doc's build and full GLB). The row says *preview*, the
    Version line says *(preview: no add_lods)*, and only the export of a doc with `add_lods` carries the levels.
  - **Export** row: `rig` (skinned / rigid / static) and `vertices` (keep / weld / flat). *(doc)* marks the doc's own
    setting; the others override it for the file shown, as `export_glb {rig}` does.
  - The URL keeps the choice (`?doc=mechgob&lod=2&rig=static&vertices=weld`).
  - Each version is fetched once per op hash and flips back instantly.
  - The info grid follows the version shown:
    - *Version* (level, ratio, rig, vertices);
    - triangles as a share of the full mesh;
    - *Off by*: max / p95 deviation and the worst bone;
    - *Shown*: the screen-height band from the coverage, and where the last level is culled;
    - the level's notes.
  - On the full model the GLB row says how much of the file is embedded levels that three.js never draws (mechgob:
    715 KB of 1.9 MB). `embed: 'nodes'` levels are hidden, so the counts are LOD0's.
  - Server: `/api/doc/<doc>/glb?lod=&rig=&vertices=` returns the GLB; `/api/doc/<doc>/glbinfo` with the same query
    returns what that export reported (bytes, rig, vertices, the level's tris and deviation, the coverage and levels).
  - `Forge.glb` / `lodGlb` take `{rig, skipClips, vertices}` and cache each variant on its own.
  - `window.__rf.view()` returns the camera, target, clip and time, for checks.

- **Two simplifiers, the better per part** (`add_lods {simplify: 'best' | 'quadric' | 'manifold'}`, Dec 4).
  - `quadric` is `simplifyPaper` from the papercraft work (core/papercraft.js): quadric edge collapse with no flipped
    faces, no slivers, watertight. One run per part goes down to the target, keeping a copy every 10% on the way; the
    coarsest copy that passes `fits()` wins. It lands on the asked-for count; manifold's simplify jumps past it.
  - `best` (default) runs both per part. When both are on budget (at most 10% over the target), the one closer to the
    full mesh wins; otherwise the one nearer the budget. `manifold` is the old behaviour. About twice the time.
  - Bodies alone, at the same counts, quadric has about half manifold's error and no slivers (kt_floof at 10%:
    36.5 / 18.8 mm max / p95 vs 215 / 132 mm, 5.6% slivers).
  - Whole models, the default levels (max / p95 mm, tris):

    | doc | manifold (before) | best (now) |
    |---|---|---|
    | goblin LOD1 / 2 / 3 | 6.7·1.7 / 12.9·3.2 / 19.9·9.4 | 3.7·1.7 / 8.9·3.2 / 11.6·5.4 (1,392 → 1,254 tris) |
    | cyber_dog LOD1 / 2 / 3 | 5.6·1.6 / 11.9·4.2 / 22.5·11.2 | 4.0·1.3 / 6.5·3.2 / 13.1·5.4 |
    | kt_mitten LOD3 | 36.2·14.4, 2,410 tris | 29.7·12.4, 1,996 tris |
    | kt_floof LOD3 | 88.1·25.7, 2,414 tris | 82.5·20.1, 2,018 tris |
    | dwarf LOD1 | 7.4·1.8, 7,600 tris | 9.7·2.8, 8,144 tris (worse) |
    | dwarf LOD3 | 40.0·12.9, 1,626 tris | 40.0·7.8, 1,844 tris |

  - Time: 1.6-3.1 s for three levels (was 0.6-1.4 s).

- **Measured** (npm test, goblin 0.5 / 0.25 / 0.1):
  - 9922 → 4980 → 2510 → 1028 tris, max deviation 3.6 / 6.9 / 14.2 mm (cap 8 / 16 / 32 mm on a 1.6 m diagonal; with
    manifold alone, before Dec 4: 6.7 / 15.4 / 22.0 mm);
  - LOD1 posed mid-walk lies on the posed full mesh;
  - goblin levels build in ~0.1 s each.
- **Limits:**
  - one simplifier (manifold's edge collapse; no quadric/attribute-aware meshoptimizer);
  - weights come from LOD0, not re-solved;
  - LOD files duplicate the clips (each is standalone).

### Edit mode in the viewer (Nov 29)

For fixing a detail by hand rather than building from scratch: a button, a plate, a thin rod, a label, a part that
came out wrong. *Edit the model* under the viewer's Advanced tools (`web/edit.js`) puts the model in its bind pose; ops are written there.

- **Select:** click the model. The viewer raycasts the shown mesh, and the server (`POST /api/doc/<doc>/pick`,
  `core/pick.js`) finds the closest full-detail surface.
  - On a merged part it names the solid there (the `pieces` recorded by `mergeByBone`); on flesh it names the shape
    whose field is lowest at the point.
  - It returns the bone, colour, the primitive (while it is still a single one) and the bounding box. Solids are
    outlined.
- **Solid actions:** *Move* by a step (buttons, or arrow keys; shift+up/down for Y), *−10% / +10%* (box, sphere,
  cylinder, cone, text), recolour, *Delete* (or the Delete key), *Mirror copy* (x → −x, `.L` ↔ `.R` bone; refused on the
  centre line).
- **Text actions:** type new letters in the box next to the size buttons and press Enter (`edit_solid {set:{text}}`).
  *Mirror copy* lays the text out afresh facing the other way, so the copy reads forwards too.
- **Shape actions:** recolour, delete.
- **Add on the surface:** *Button* (a short cylinder standing on the clicked point, sunk 30% so it never floats),
  *Plate* (a thin box lying flat on the surface, its long side level), *Rod* (a cylinder between two clicks),
  *Text* (type the letters, click the surface; *engrave* cuts them into the solid clicked instead of raising them).
  - Each rides the bone of what it sits on, so it animates with it.
  - A ghost shows it first; *Add* or Enter keeps it, Esc drops it.
  - *both sides* adds it with `mirror: true` (`button_1.L` and `.R`).
  - Default sizes come from the model's size (2% / 1% / 0.4% of its diagonal; text 3% tall). Each tool keeps its own
    sizes while you switch.
- **Every change is an ordinary op** (`add_solid`, `add_text`, `edit_solid`, `remove_solid`, `edit_shape`, `remove_shape`) sent
  to `POST /api/doc/<doc>/edit`. That route applies it all-or-nothing with a build and check: a change that breaks
  the build is refused with the build's message, and the doc stays as it was.
  - *Undo* takes back the doc's last op. The op log, the MCP agent and `export_glb` all see the same ops.
- **Live LODs:** the version switcher stays on its level and rebuilds from the edit. A button on `wc_calf`: LOD1
  went 1,592 → 1,612 tris, about 1.7 s round trip. Live reloads now keep the camera.
- `window.__rfEdit` drives it without a mouse (`clickAt`, `clickScreen`, `ndcOf`, `select`, `confirm`), for checks.
- **Not yet:** dragging with handles, moving flesh shapes, a highlight for shapes, and
  editing in a clip pose.

### Lettering: `add_text` (Nov 29)

`add_text {text, center, height, facing}` makes block-capital lettering (labels, serial numbers, key caps, signs) as a
solid of its own, in its own colour, riding `bone`.

- **The font** (`core/font.js`) is a stroke font on a 4 × 6 grid: A-Z (lower case comes out as capitals), 0-9,
  space, newlines and `. , : ; ! ? ' " - + = _ / * # % ( ) < > & ^`. An unknown character is refused by name.
  - Each stroke is a rectangle with an octagon at every joint; their union is extruded. So corners come out chamfered,
    in the same hard-surface style as `chamfer` boxes.
  - The build (prim kind `text` in `core/build.js`) and the viewer's ghost (served at `/font.js`) use the same
    outline.
- **Placement:** `center` is the middle of the lettering and of its thickness. `facing` (default +Z) is where the
  letters face; they read upright, with up = +Y, or on a face looking up or down, away from the viewer.
  `rotation` (Euler XYZ) overrides it.
- **Size:** `height` is the cap height, outside edge to outside edge (default 4 cm). `depth` defaults to 0.2 ×
  height. `weight` is the stroke width as a share of height (0.15), `spacing` the letter-gap multiplier, `align`
  lines up several lines. The op returns the `size` [width, height].
- **Engraved:** `cut: 'panel'` subtracts the lettering from that solid, which keeps its name, colour and bone. Centred
  on the surface, it cuts depth/2 deep.
- **Mirror:** `mirror: true` lays the other side out afresh facing −x, so both copies read forwards. The text itself
  is not renamed.
- **Edit:** `edit_solid {set: {text, height, depth, weight, spacing, align, facing}}` re-letters a raised text solid;
  `translate` moves it.
- **Cost:** about 135 triangles per letter ('RIG FORGE 0123456789' at 5 cm: 2,708 tris).

## Tailored garments, faces and the detail bake (Nov 2026)

Built while making `woman_1927` (the right-hand figure of a 1920s catalog page: suede coat, coney shawl collar and
cuffs, cloche, rose, clutch). The first catalog figure looked "made from balloons"; these are the causes that were
found and what each one got.

| Cause of the balloon look | What the tool has now |
|---|---|
| Clothes were blended ellipsoids: no tailored silhouette | `loft` shape kind |
| Garments were closed solids: no hem, cuff or neck opening, no inside | `add_shell` + cutters after it, with a lining |
| Fur and hair were smooth blobs | `displace` on any shape |
| A coat's skirt was skinned by whichever bone was nearest (arms, one thigh) | `bones` list on a shape |
| Colour and paint were per vertex: brows, an iris, piping blurred to the mesh | per-texel colour bake |
| No fine surface detail: cloth, fur and leather all shaded the same | baked normal map (shape detail + material `bump`) |
| The face was a painted egg | `add_head` |
| The humanoid's neck could not be shortened; glove fingers could not be thickened | `neckLength`; `add_hand girth` (limited, see below) |
| One long op list for body + clothes + props | `include` (garment and prop docs) |
| Flat viewer light | studio lighting in shaded renders |

**`loft`** is a tube whose cross-section changes along an axis: `from`, `to`, and `sections [[t, rx, rz, power?, ox?,
oz?], ...]` (t 0..1 along the axis; half-widths to the side and to the front; power 2 = ellipse, 3 = a clothed torso,
4+ = boxy; ox/oz shift the centre, so the tube can lean or curve). Sections are interpolated smoothly. `front` says
which way local z faces (default +Z; a shoe along +Z uses `front: 'y'`). `folds {count, depth, from, to, phase}` adds
vertical folds that fade in between two stations (a skirt below the hip). `rounding` rounds the end edges. A calf, a
coat body, a cloche crown, a shoe upper, a heel and a lapel band are all lofts.

**`loft` with `via`** (Dec 2026) bends the axis: it runs through `[from, ...via, to]` as a smooth (centripetal
Catmull-Rom) curve, `t` is arc length along it, and the cross-section keeps a parallel-transported frame (no twist).
It is for a neck or a tail: ONE tube through the chain's joints, with `bones: [neck_1, ...]`, instead of a tube per bone.
Smooth-unioned per-bone tubes swell by about blend/4 at every joint (a ring per joint) and leave a corner on the outside of every
bend. Along a curved loft each bone owns the middle 40% of its own stretch (the first and last bones own right up to the
ends), and heat diffusion fills the joints, so a bend is a smooth fold. `settings.chainRings` (default 2, 0 = off) adds
vertices along the chain after simplifying, so the long triangles of a smooth tube do not crease when the neck bends;
the rings come out of the group's triangle budget (a reserved `groupTris` too). A curved loft cannot be `mesh:'solid'`.
Gearfall's dino kits (`dn_quad`, `dn_theropod`) and big-bird kit (`bn_bigkit`) build necks and tails this way; `DN_CURVE=0` /
`RF_BIRD_CURVE=0` (or `neck.curve: false` in a card) switch back. Measure with `node tools/neckbeak.mjs <doc> --profile`.

**`add_shell {group, thickness, lining, liningMaterial}`** turns everything in the group so far into a hollow skin of
that thickness. Shapes added after it are not hollowed: subtract shapes after the shell cut real openings (a box for
the hem, cylinders for the cuffs and neck, a loft for the V of a wrap front), and add shapes after it are trim (a fur
collar, cuffs, buttons). The inside takes the lining colour and material. Heat weights see through a shell's own wall,
so the cloth follows the bones inside it, and `check` judges "bone outside the flesh" against the garment before it was
hollowed. The shell must be at least ~2 voxels thick (the build warns).

**`displace {amp, scale, octaves?, stretch?, seed?}`** on any shape roughens its surface with noise (fur pile, a
rolled-cloth rose, hair locks); it fades out within 3 x amp of the surface, so it never moves anything else.

**`bones: [...]`** on a shape names the bones that may own its skin (a coat body: hips, spine, chest, both upper legs).
Along a loft the owner is chosen by position on the axis, so a skirt panel does not jump to an arm that happens to be
nearer. Control bones (IK handles) never take skin weight.

**Detail bake** (with `settings.textures: 'bake'`): colour and material are evaluated per texel from the shapes
themselves, not interpolated from the vertices, so paint is as sharp as the texture (a 4 mm line on a 2 cm mesh
survives). A tangent-space **normal map** is baked alongside from two sources: the SDF's own gradient (detail the
simplified mesh lost: fur displacement, grooves, a mouth line) and the material's `bump` (`add_material {bump: 'grain' |
'weave' | 'fur' | 'hair' | 'ribs' | 'leather' | 'noise', bumpScale, bumpDepth}`, or `textureBump` to use an image
texture's brightness as height). Vertices get a `TANGENT` attribute. `settings.normalMap: false` turns it off;
`settings.normalSize` caps its resolution.

**`add_head`** builds an anatomical head on a head bone in head units (chin to crown = 1): cranium, face, cheekbones
(the face is ~85% of the skull's breadth there), jaw, chin, a nose with bridge / tip / wings / nostrils, carved sockets
holding separate glossy eyeballs under lids with an almond opening, lips in a centre piece plus ends that follow the
dental arch (a real mouth is ~0.2 head-heights wide and wraps the muzzle), a mouth line, philtrum, ears, neck, and
painted brows, lashes, lid shadow, rouge, irises, pupils and catch lights. Params: `skin`, `lips`, `lipMaterial`,
`iris`, `brows`, `browWeight`, `lashes`, `shadow`, `rouge`, `eyeSize`, `eyeOpen`, `gaze`, `noseSize`, `lipFullness`,
`mouthWidth`, `smile`, `jaw`, `chin`, `cheeks`, `ears`, `neck`, `neckWidth`. The head and the eyes are fine-voxel
groups of their own (~2 mm), so the body stays coarse. Every shape has an id (`head:nose_tip`, `head:lid.L`), so
`edit_shape` restyles it and `add_morph` animates it. The humanoid template also takes `neckLength`.

**`add_hand girth`** thickens the fingers on the same bones. Real fingers sit close together, so above about 1.03
(at the default spread and voxel size) neighbours touch and fuse into a mitten that bends as one; the op's result
carries a note naming the pair and the largest girth that keeps a voxel of air between them.

**`include {doc, as}`** brings another doc in. Two modes:

- *Wear* (the included doc has the same bone names): its shapes are re-expressed relative to the bones they sit on and
  scaled by the height ratio, so a coat modelled on a 1.7 m figure fits a 1.36 m one. Materials, per-group detail and
  triangle reserves come along. `only` / `skip` pick groups; `recolor` swaps colours.
- *Prop* (`socket`, or `bone` + `at`, with `rotation`, `scale`): the doc is placed rigidly at that frame and rides the
  bone (a purse on an IK handle, a rose on the chest).

Included docs are re-read when their files change. A garment doc keeps its own skeleton, so it can be opened, rendered
and checked alone.

**Lighting**: shaded renders use a key light with soft shadows, a fill light, a shadow-catching floor and neutral
tone mapping, so form reads without flat-lit guesswork.

Measured on `woman_1927` (host + `w27_coat`, `w27_cloche`, `w27_shoes`, `w27_purse`, `w27_rose`): 60,234 triangles,
53 bones, build ~2 min, 2048 px bake 14 s for colour + ORM and 8.5 s for the normal map, GLB 7.6 MB. Full `check`
scores 51: bending a thigh 60 degrees stretches the skirt 3x and raising an arm 70 degrees stretches the sleeve 2.6x
(a skinned coat, not cloth); its two clips (`catalog`, `walk`) stay under 1.62x with IK on target in every frame. The generator script is not in this repo.

Known limits:

- Garments are skinned shells, not simulated cloth: a skirt shared by two thighs stretches between them in a long
  stride, and a folded elbow pinches a wide sleeve.
- The face has no teeth, tongue or eyelid morphs yet (`add_morph` can add blinks by editing `head:eyeslit.*`).
- Hair is sculpted masses with a strand normal map, not cards or strands.
- A shell thinner than ~2 voxels tears; thin tips (a hat's crown point) need a fuller last section.
- Build time grows with fine groups: the coat at 4.5 mm voxels is most of the two minutes.

## Mechanical audit, parts kit and fast iteration (Nov 2026)

Built after the sci-fi run (`scifi/`: tank, VTOL jet, folding walker; `scifi/SPEEDUP.md` has the measurements). The tank
took about 4 hours, of which 2 h 5 min was the laptop asleep. Of the 2 working hours, about 70 minutes went on writing
generators and test scripts, and about 65 went on an independent review plus fixes. The tank passed 23 of 23 of its own
tests and the review still found two blockers. So the work moved the faults a review finds into the tool, and moved the code every unit
rewrote into a kit.

**`mech_audit`** (`core/mech-audit.js`, run by `check`): declare what a machine must satisfy, and every build measures it
on the frames the GLB carries (30 fps), reporting the worst frame.

- `root: ['hull*']`: **connectivity.** Every rigid part must connect to these through parts that touch (within `gap`,
  default 5 mm). This is tested in the bind pose, each `add_pose`, and every `every` seconds of each clip. Links of an
  `add_track` count as pinned to each other and to each wheel's biggest part. `free` lists parts meant to float
  (plumes). One `floating` warning names each loose group, the first pose where it is loose and how far it sits from
  the structure; every group is listed in `mech.audit.connectivity`.
- `overlap` (on by default): **overlap at rest.** Parts on different bones buried in each other at bind are reported
  unless `allow_overlap` declares the pair. `clash` only sees overlap a pose ADDS, so a pin through a crank at rest was
  invisible to it. `allow_overlap` takes `max` (cm^3): over it, the pair is reported again.
- `chains: [['split','aa_track'], {from, to, root:'xz'}]` and `loops` (on by default): **clip seams.** The last frame
  of one clip must equal the first of the next, and a looping clip must close (1 mm / 0.5 deg; `poseMm`, `poseDeg`).
  `root: 'xz'` / `travel` forgive deliberate root travel. A `set_joint` period counts for chains as for loops. The
  warning names the worst-moved bone and the highest bone whose own pose differs (the one to re-key), with its keys.
  Spring bones are simulated per clip, so a seam only the springs break is said as such; `{from, to, springs: false}`
  compares the keyed poses without springs (an engine that crossfades).
- `contacts: [{bone, at, clip, from, to, slide, height}]`: **planted points.** A wheel or foot that must not skid or lift.
  Put it on a non-spinning bone (axle, strut, knuckle). `slide: false` (height only) lets the point travel only as far as
  its bone rolls it: a foot carried by a sliding seat is reported as dragging, in mm. A numeric `slide` tolerance over 5 cm
  that covers a skid over 5 cm is reported too, since the tolerance would otherwise declare the drag away.
- `ground` (on by default, `{y, tol, skip}` or `false`): no rigid part under the ground in any frame.

**Overlap, clash and clip fixes (Dec 2026, IDEAL_TOOL 3.9).** The small things that cost NONSENSE builds a round trip each:
- **`allow_overlap` names** any part or a bone (see Hard-surface solids). Before, only solid names or `*` patterns were
  accepted, though check's own messages named flesh groups and merged parts (8 feedback notes).
- **Scale keys in the clash tests.** A clip's `scales` on a bone scale its parts in the clip-clash test, the ground test
  and connectivity; a part scaled under 0.05 on every axis counts as hidden (no clash, not floating). A held prop scaled
  to 0.02 used to be tested at full size (`below-ground` 80 mm under, clashes with the bill).
- **`set_joint when` in the limit test.** An end that a conditional limit narrows at bind is tested where the condition
  lets the joint reach it: the leader joint is posed at the threshold (`mech.clashes[].with`, and the warning says so),
  and the clash is blamed only for what this joint adds there. Before, the end was clamped and the report named a value
  the test never posed.
- **`mech_audit chains` for overlays:** `{from:'idle', to:'pucker', layer:true}` compares only the bones the overlay keys
  (the one-shot of the two; else the one keying fewer bones; a tie: `to`), each in its parent's frame; `{bones:[...]}`
  names them. A pucker over an idle crouch no longer has to re-key the crouch and the IK legs to seam.
- **`mech_audit clash: [['lips_*', 'pip_f*']]`**: pairs kept under the limit and clip-clash tests even when
  `allow_overlap`, `free` or an effect bone would skip them (the door flapping into free kissing lips).
- **`contacts rootSpeed`** (m/s, or `[x,y,z]`): the clip walks in place and the game moves the root, so the planted point
  must slide back with the ground. Tests the real walk clip; the `walk_travel` copy + `skipClips` workaround goes.
- **`set_joint slide {period}`**: a belt moving one cassette pitch per loop closes the loop test without a snap-back key.
- **Mirroring:** `edit_solid {mirror}` flips `set.points` (hulls) and `set.profile` (extrudes) to the other side, as
  `add_solid` mirror does; a side tag mid-name mirrors (`legF_hip.L_drum` -> `legF_hip.R_drum`).
- **`pattern {count: 1}`** is the one solid (generators compute counts from sizes). **`add_solid {kind:'torus', center,
  radius, thickness, facing | rotation}`**, flat in XZ until turned: `facing: 'x'` is a tyre, `'z'` a ring seen from the
  front, `[x,y,z]` the axis of its hinge or column. (As a rotation: `[0,0,90]`, `[90,0,0]`; a y turn does nothing, so
  `[90,90,0]` faces the front too.) `check` says `ring-turned` (`core/rings.js`, no score) when a ring lies across the
  spokes on its hinge, a wheel wobbles on it, or a y turn was lost. An unknown enum value (`kind:'tor'`) is reported before any unknown
  param, with the valid values and a prefix-aware did-you-mean.
- **`add_clip {onto: 'wave'}`** layers keyed tracks onto any clip (a gesture, a procedural walk, a gait_clip): a bone
  this clip keys follows these keys, every other bone plays the base; root keys add; morphs, scales and disabled
  constraints merge. `duration` defaults to the base's. The base is copied, so the layered clip does not follow later
  edits of the base.
- **Infos cost no score.** Warnings cost 6 and errors 30 as before (and the geometry-accounting warnings 0); infos are
  still listed, and counted in `check {brief}`. Agents chased points instead of defects: `muzzle drives no vertices` cost
  a point on every turret, coarser voxels "lifted the score to 98".
- **Scale keys grow free effects:** a part `mech_audit free` lists (a pour stream, falling drops, petals) is not a
  clip-clash while its scale keys grow or shrink it: kits author such effects tiny at bind and scale them x100 into the
  bin they pour into. A part that is not free is tested at its scaled size.
- **On the 44-doc regression set** (tools/regress.mjs, Dec 2026): geometry and GLB hashes identical in all 44. Scores
  rose in 29 docs (+43 points in all), each point an info problem that used to cost 1 (name-clash, unused-bones, ground,
  build, flex, clip-stretch...); 14 were unchanged (at 100, or their infos already cost 0); one fell: `mf_house` 100 -> 94,
  a new clip-clash the scale-aware test found (its porch lamp globe swells into the bay window in `meeting`). Seven
  buildings whose pour streams, drops, petals and feathers grow from nothing (all `free` in their audits) would have
  gained a clip-clash without the free-effect rule above.
- `kit/mech.mjs createDoc {order:'kind'}` sorts `add_text`, `add_shape` and `mark` with the solids, before
  `allow_overlap` (an allow naming an `add_text` part failed with "unknown solid").

**check, also changed:**
- `clip-clash` lists every clashing pair per clip (`mech.clipPairs`), not only the worst, so fixing one no longer
  reveals the next.
- A joint tested at its limit from an `add_pose limits` pose is blamed only for what it adds beyond that pose. On the
  walker, about 20 identical warnings came from one clash the folded pose already had.
- A declared overlap is blamed only for what a motion adds past its `max` and its overlap at rest.
- A fast keyed move in a clip with no solver is an info `fast-key`, not an `ik-snap` that blames the solver.
- `check {clips: [...]}` limits the clip and mechanical tests to those clips. Chains and contacts naming other clips
  are skipped, and an unknown name is warned.
- `check {fast: true}` samples clip clashes at 10 per second, tests connectivity at clip ends only, and skips
  simulated fixes. Both options mark the report `partial`.
- `ms` in the report says where the time went. MCP `check {brief: true}` returns the score and one line per problem;
  the tank's full report was tens of thousands of characters.
- Measured on the tank (903 parts):
  - full check about 36 s, 30 of them clip clashes;
  - fast 13 to 18 s;
  - one clip (`split`) 1.8 s, or 1.3 s fast.

**`npm run test:mech`**: the mechanical sections of `tools/test.mjs` (joints, IK, tracks, solids, posed parts,
audit, kit, mechanical examples) take 26 s; the full suite takes 120 to 210 s depending on load. Each section prints its time.
`node tools/test.mjs --only=lods,mech` picks sections by tag.

**Parts kit** (`kit/mech.mjs`, see `kit/README.md`): the doc builder every sci-fi generator had written for itself.
- Bones, joints, primitive solids, plates on each axis, facet plates and bolts, materials and the faction palette,
  `order: 'kind'` emission (write a part's bone, joint, solids and keys together), and staged keys.
- Parts:
  - `wheel` (bolts seated on the hub face, stub axle with its overlap declared);
  - `clevis` (cheeks either side of an eye, or a single-shear ear when the lug grows along the pin);
  - `ram` (piston + clevis mounts, sized from its `swing` so it never pulls apart or bottoms out, and refuses a
    swing no single-stage ram covers);
  - `louvres`, `chevrons`, `lamp`, `boltRow`, `boltCircle`.
- `npm test` builds every part on a moving rig and requires a clean audit.
- The tank generator was ported to it with a byte-identical model file (731 to 683 lines).

**Verify harness** (`kit/verify.mjs`): `openUnit(doc)` gives posed-geometry helpers, every-frame worst-of
accumulators, an overlap scan that honours the doc's `allow_overlap`, and `audit()`, which turns check into one
PASS/FAIL line per family. `scifi/scifi_tank.verify.mjs` went from 351 lines plus a 17-line nesting file to 264 lines:
37 of 37 pass.

**Seeded faults** (`node scifi/seeded-faults.mjs scifi_tank`): it removes a linkage, buries an undeclared pin, nudges
a clip end by 3 degrees and sinks the tank. Each is caught with the right code, and the unmutated tank is clean.

**What the audit found in models that had passed two reviews:**
- tank: side skirts 12.5 mm clear of the hull, bump stops 10 to 14 mm off it, wheel bolts 23 mm off the dished hub
  face, a return-roller stub 10 mm short, a hatch, a lens and a rail standing off their mounts (all fixed in the
  generator, score 99);
- jet: gear doors and their rams 8 mm off the fuselage, fan rotors touching nothing (not fixed);
- walker: a gyro 18 mm off its core, a neck guard and glow bars that leave their slots (not fixed: that build was
  stopped part way through its fixes).

**Trial:** `scifi/kit_rover` (rocker-bogie, steering, folding telescopic mast, ramp) went from an empty file to 17 of
17 verified in about 7 minutes: a 118-line generator and a 25-line verify script. Its first check (1.8 s) listed every
mistake of the first draft at once. It is a far simpler unit than the tank (77 solids), so this shows the pipeline
works end to end, not the speed-up on a tank.

**Second round: three more units built to grow the kit.** Each part was written for a real unit, and the audit's findings
on first drafts were fixed in the part, not the unit (`kit/README.md` has the catalog, `scifi/SHORTCOMINGS.md` 60 to 65
the lessons). Every unit scores 99, with a clean audit and its own acceptance tests passing (`scifi/kit_units.verify.mjs`).
`npm test` rebuilds all four kit units.
- **`kit_hauler`:** a tracked crane carrier.
  - Parts: `trackUnit` (the tank's running gear made parametric), `turretRing`, a telescopic `boom` with a luffing ram,
    a plumb `hookBlock` on a segmented `telescope` cable, `hatch`, `handrail`, `exhaust`, `glassPane`.
  - 1,030 solids; clips idle, drive, deploy, work and stow.
- **`kit_strider`:** a four-legged cargo walker.
  - Parts: `mechLeg` (IK legs that `gait_clip` walks as built), `canopy`, `sensorHead`, `container`.
  - Clips: walk, trot, kneel and rise, with planted feet held to 0.02 mm.
- **`kit_dropship`:** a four-fan tilt-rotor.
  - Parts: `tiltNacelle`, `gearLeg` with swept bays, trunnion bearings and sequenced doors, and a ramp `hatch` that rests
    on the ground.
  - Nine chained clips from parked to cruise and back. Every seam closes and the wheels stay planted.

**Not changed:** a long background build still needs the machine awake. The Claude app holds it awake through a turn,
but a background job after the turn needs a keep-awake request, and a closed lid still sleeps.

## Bases: 129 ready-made starting models (Nov 2026)

`new_model {type:'cow'}` (or wizard, pirate_ship, teapot, dragon...) starts from a finished, rigged, animated base, the
way small models get good results. 15 of them are ultra low poly crowd models (`lowpoly_person`, `lowpoly_horse`,
`lowpoly_car`...). Catalogue, contact sheets, licences and how they were built: **docs/BASES.md**; generators in
`tools/bases/`.

## Local models: the lite MCP profile, add_part, look (Nov 2026)

Full write-up, LM Studio setup and measurements: **docs/LOCAL_AI.md**.

- `RF_PROFILE=lite` in the MCP server's env gives small local models (4-12B, 16k context) their own conversation with
  the same engine: 13 short tools (~1.1k tokens of tool list), a ~900-token quickstart instead of the 22k-token catalog,
  replies of a few lines ending in one `next:` step, forgiving input (aliases and vector strings corrected and
  reported), `new_model` scaffolds (vehicle, walker, prop, creatures: a correct, animated base in one call), an export
  gate at score 80, and notes when a jointed bone is never animated. The full profile (default) is unchanged apart
  from two new tools.
- `add_part` (both profiles, `mcp/parts.js`): 19 kit parts by name, placed on a named part's real surface
  (`on`/`side`/`uv`, `core/surface.js` ray-casts for the point and normal) or at a point, `mirror:true` for both sides.
  Parts arrive complete and connected (wheel axles and struts, turret house and gun with a barrel fitted to clear what
  is ahead, boom heel bracket).
- Parts gallery: `npm run gallery` -> models/parts_gallery, every add_part part on a labelled plinth with a looping
  `showcase` clip (viewer: `?doc=parts_gallery&clip=showcase&labels=1`); the lite test section builds and checks it.
- `look` (both profiles, `core/ascii.js`): front/side/top letter maps at one scale for models that cannot see images.
- `mech_audit {root: "auto"}`: the biggest part on the bone nearest the root is the structure (lite switches it on
  with the first solid).
- `tools/local-agent.mjs --provider=gemini` (the viewer's Agent panel until Dec 2026) runs LM Studio or Google Gemini models against
  the tools, with live token counts and a cost analysis per model (`mcp/agent.js`, `mcp/prices.js`; `npm run test:agent`).
  See docs/LOCAL_AI.md.
- `tools/local-agent.mjs` runs a local model (LM Studio's OpenAI-compatible server) against the MCP server and checks
  the result; `tools/lite-measure.mjs` prints the token cost of each profile. Tests: `node tools/test.mjs --only=lite`.
- **Dec 2026 (IDEAL_TOOL 3.10):** with a `contract` op, lite's `next:` names the first contract miss with the measured
  value and what to change (`contract: height 1.8..2.4 m at bind - measured 1.2 m: make it about x1.75 taller...`);
  `new_model {type:'bird', species:{kind, D, color, belly, clips}}` (or `type:'eagle'`, `'duck'`... with a card) builds
  a whole kit bird (`kit/bird.mjs`) from a leniently read species card; `add_part` reads `{x,y,z}`, `"x,y,z"`,
  `position`/`center` as `at`, `at:'hull'` as `on`, and with no place puts the part on the biggest part, saying each
  reading; `save_base` saves under a free name (`rover_2`) instead of refusing a taken one. Details in
  docs/LOCAL_AI.md; tests `npm run test:lite` and `node tools/test.mjs --only=lite`.

## Parametric buildings and destruction (Nov 2026)

Built for a destructible city in Gearfall: hundreds of buildings that a robot's death shock wave knocks down at once.
Three pieces, each usable on its own.

**`add_building`** (`core/building.js`): a facade grammar, not a mesh. Footprint, floor count (or `height`) and bay width
decide the content: a facade gets `round(length / bay)` bays, so a building twice as wide has twice the windows, doors
and shops, not wider ones ("grows in scale, not size").
- Styles (`STYLES`; every value is a default for a handle of the same name): `office` (concrete, ribbon windows, fins,
  lobby), `brick` (walk-up, shops below, fire escape, cornice, water tank), `glass` (curtain wall, setbacks on tall
  towers), `warehouse` (roller doors, high strip windows, sawtooth roof), `shops` (two-floor high street, awnings,
  sign bands), `tower` (residential, balconies), `house` (gable roof).
- Every element is real low-poly geometry: windows (glass + frame + sill by `detail` 0-2), doors, shopfronts, sign
  bands (some glowing), awnings, blade signs, balconies, fire-escape landings and ladders, ledges, fins, parapets,
  gable / sawtooth roofs, AC units, water tanks, stair huts, antennae, rooftop billboards. Lit windows use one fixed
  glow material; all buildings share the same eight materials (`bld_wall`, `bld_trim`, `bld_glass`, `bld_lit`,
  `bld_metal`, `bld_sign`, `bld_neon`, `bld_roof`), so a game can batch a whole city per material.
- Handles: `floorHeight groundHeight bay ground windows window{w,h,sill} roof pitch parapet ledges fins fronts
  balconies awnings signs billboard fireEscape roofItems lit damage setback colors detail split maxChunks loose
  segments seed at yaw`. `at`/`yaw` (0/90/180/270) place several buildings in one doc (a block).
- **Chunks.** The building is cut into floor bands x column cells. The cuts fall on bay boundaries, so no window
  straddles two chunks, and bands never cross a setback. Bands are grouped so bands x cells <= `maxChunks` (24).
  Each chunk is a bone holding its walls, its floor slabs (seen when it breaks), its facade elements and its roof
  clutter. `loose` puts signs, billboards, water tanks and stair huts on bones of their own (they fly off
  separately). The foundation stays on the root bone as the footprint of the ruin.
- `settings.mergeSolids` (set by add_building; a settings param of its own since Dec 2026): every solid on a bone becomes ONE part named after the bone (its
  materials stay submeshes). A 4-floor brick block: 351 solids -> 20 meshes, 4.2k tris, built in ~30 ms.
- `state.buildings[]` records floors, bays, chunk volumes and proxy boxes; `get_doc` lists solids per bone.

**Destruction** (`core/destruct.js`, no imports, so a game can ship the file as is; ops in `core/destruct-ops.js`).
- `planDestruction(chunks, params)` -> one record per chunk; `evalChunk(record, t)` -> `{p, q}` (centre, world rotation)
  at any time. Every phase is closed form: rest -> (topple: rigid swing about the base edge) -> flight (parabola +
  tumble) -> one bounce (restitution, friction) -> slide (constant deceleration) while settling onto its nearest face,
  keeping a random tilt and half buried (`bury`) in a rubble mound round the footprint (`pile`, `pileSpread`).
- Modes: `explode` (pushed along `dir` or out of `origin`, the top flies furthest), `collapse` (falls down and out),
  `pancake` (a crush front starts at the top and works down slower than free fall; floors stack), `topple` (swings
  over the base edge toward `dir`, breaks up at `breakAt` of the swing), `blowoff` (only the side facing the blast),
  `shear` (the top above `shearLevel` breaks off and slides).
- Handles (all defaulted, `DEFAULTS`): `dir origin strength speed lift spread spin jitter gravity bounce friction
  settle delay waveSpeed scatterDelay stagger keep fraction side shearLevel pile pileSpread bury restTilt ground
  toppleTime toppleAngle breakAt seed`. `waveSpeed` makes a passing shock wave reach each chunk in turn; `keep`
  leaves a stump; `fraction` < 1 only chips a building.
- `destruction_clip {mode, ...handles}` bakes a plan into a one-shot clip (quaternion + move keys, 20 keys/s while a
  chunk moves, impacts keyed exactly, GLB at 15 fps) on ANY doc whose parts ride on bones. Chunks come from
  add_building when there is one, else every non-root bone with solids or rigid shapes (its subtree rides along;
  hinge/slide bones are left out, since they take one number per key). `destruction_set {dirs: 4|8, modes}` bakes
  `explode_n/e/s/w`, `topple_*`, `collapse`, `pancake` for engines that only play clips. The doc keeps the handles,
  not the keys, so a changed handle re-plans at replay. check skips clash tests on these clips.
- Export writes `scene.extras.destruction` = {chunks (bone, centre, half extents, level), buildings, clips (each
  clip's handles)} and the same as `<out>.chunks.json` (export_glb, `cli.js build`): everything a game needs to
  run the solver itself for any direction, strength and timing.

- **GPU form** for hundreds at once: `packRecord(rec)` packs a planned chunk into 60 floats (15 vec4); `DESTRUCT_GLSL`
  is `destructEval(t, out pos, out quat)` for a vertex shader (define `DESTRUCT_FETCH(i)` to read vec4 i of the
  record from a float texture); `evalPacked` is the same code in JS and the tests hold it equal to `evalChunk`.
  Plan on the CPU when a blast arrives (cheap, once), animate on the GPU with no per-frame CPU work.

**Proxy LOD** (`add_lods {levels: ['proxy']}`, or after other levels: `[0.5, 'proxy']`; `core/lod.js`, `core/projbake.js`).
- A box per chunk (plus roof prisms, stair huts and tanks; for a non-building doc a box per rigid bone), built as
  solids on the same bones, so it plays the same clips. A rigid bone's box is fitted along the bone (head -> tail, the
  other two axes the parts' spread across it) when that is smaller than the world-aligned box (Dec 2026): a slanted
  9 m leg beam is a 0.4 x 9 x 0.4 m box, not a 6 x 6 x 3 m slab. 4.2k tris -> 248 for the brick block, 7k -> ~300 for a tower.
- The facade is **baked from the detailed model**: each texel casts 4 rays from 1.6 m outside (`proxy.depth`, past
  balconies and awnings) back along the face normal into the detailed mesh of the SAME bone, and keeps the colour
  and glow it hits; faces that stand out are darkened by how much they face away and recesses by depth. Faces that
  touch another chunk (seen only once it breaks) share one interior texel instead of atlas space. Texture size from
  `proxy.texels` (6 px/m) as a power of two in [`minSize` 64, `maxSize` 1024]: the brick block gets 512 px. No vertex
  colours, one material, emissive only if something glows (`proxy.orm: true` adds a metal/rough map).
- **See-through proxies** (Nov 29), for the really blocky ones: a box round a walker's leg is mostly air.
  - `proxy: {alpha: true}`: each texel's rays cross the bone's whole detail, from just outside its far side to just
    past its near side. Texels whose rays all miss are transparent: the base colour is RGBA and the material uses
    **MASK** alpha (cutoff 0.5), so each box keeps only the model's silhouette from that side. Colour is the average
    of the rays that hit, unshaded by depth. Transparent texels round the shape take their neighbours' colour, so
    the cut-out edge never filters in black. The interior texel (inner chunk faces) stays opaque.
  - `proxy: {shape: 'cards'}`: three crossed cards per rigid bone through the centre of its box, one per axis
    (alpha on). Each card has two faces back to back, each baked from its own side, so it reads correctly from both
    sides. That's still ~12 tris a bone. A card much smaller than the bone's largest (the edge-on card of a flat
    plate) is left out.
  - **Which to use:** alpha boxes suit blocky bodies (a house stays a house from every side, with see-through gaps).
    Cards suit spindly or organic parts (legs, masts, trees). A boxy body on cards looks narrower from 45° and shows
    its top-view card as a slab at mid-height.
  - **`wc_calf` proxy** (2,700 tris full): box 204 tris, solid slabs for legs; alpha box 204 tris, thin legs and
    the house's own outline; cards 188 tris. Each exports in ~2 s.
  - The level reports `alpha` / `shape`, the bake stats `clearTexels`, and the viewer's Version row says
    "Proxy (LOD1) · alpha" or "· cards".
**City kit** (`core/city.js`).
Shared `city_*` materials; `at` / `yaw` / `seed` on all of them.
- `add_vehicle {kind: hatch | sedan | van | bus | schoolbus, color, trim, glass, length, width, height, wheelRadius}`:
  body, cabin (glass block + roof + pillars), hood / trunk lids, doors and wheels on their own bones, 400-600 tris.
  Clips: `drive` (wheels roll one turn a second; the reply gives moveRate = 2 pi r m/s), `squish` (stepped on: the cabin
  sinks into the body, wheels splay, hood and trunk buckle, doors spring; marked so check ignores the crush),
  `flip` (rolls onto its roof), `wreck_n/e/s/w` (destruction_clip explode of the cabin, lids, doors and wheels; the
  body stays as the burnt shell). `clips: false` for a parked prop, `clipPrefix` for several in one doc.
- `add_prop {kind}`: lamp, traffic_light, stop_sign, street_sign, hydrant, bench, bin, barrier, bollard, bus_stop,
  mailbox, cone, planter, tree, meter, phone_box (22-128 tris), on a bone pivoting at the base, with a `knock` clip
  (topple, `knockDir`). Handles `color`, `height`, `length`.
- `add_rubble {size: [w, d], height, density, rebar, colors: {dust, concrete, rebar, accent}}`: a lumpy hull mound
  with tilted slabs, blocks (some in the building's colours) and rebar, 110-280 tris.
- A game can copy `core/destruct.js` (it imports nothing) and evaluate the GPU form itself; the RTS Gearfall does.
- Fix found on the way: topple's carried swing ignored `spin`, so a knocked jersey barrier rolled on onto its back.

- Tests: `node tools/test.mjs --only=buildings` (bays grow with the footprint, chunk volumes, placement, every mode
  starts at bind / never ends underground / is deterministic / continuous, wave order, stump, keys follow the
  solver, GLB playback, the proxy texture is brick and window colours, extras, a generic doc).

## Nothing lost silently: geometry accounting (Nov 30)

A build used to drop geometry without a word: a group simplified to its share of `maxTris` lost its thin parts, a paint
band on the wrong group coloured nothing, a reserved `groupTris` was quietly exceeded. Each case scored 96-100 and was
found in a render, or shipped. The build now measures every flesh group before and after simplification
(`core/account.js`) and `check` reports the result:

- **`check.geometry`**: one row per flesh group: `rawTris` (full detail) -> `tris` (shipped), `budget`, `voxel`,
  `volumeKept` (0..1), `pieces` `[before, after]` (separate closed pieces), `vanished` (shapes that owned skin at full
  detail and own none now, and whose surface is no longer near the mesh), `slivers` (share of sliver triangles, when
  over 30%).
- **Problems** (one per kind, listing every group or shape it covers, each naming the knob):

| code | severity | when | knob it names |
|---|---|---|---|
| `geometry-loss` | warn | a group meshes to nothing; loses separate pieces (1 of up to 5, or 20%); keeps under half its volume (under 70% for a one-piece group of 200+ tris); or a shape leaves no surface | `settings.groupTris {group: n}` (the fix op), `groupDetail` for a vanished group, or solids |
| `tri-cap` | warn | a reserved `groupTris` is exceeded by over 10% | `groupDetail` with the voxel that would meet it (the fix op), or `groupTrisHard` |
| `paint-miss` | warn | a paint shape reaches no surface of its own group | `edit_shape {set:{group}}`, with the group it does cover |
| `paint-lost` | warn | a paint shape falls between the vertices of the simplified mesh (vertex and uv modes; a bake paints per texel) | `textures: 'bake'`, `groupTris`, a bigger shape, or a `mark` |
| `slivers` | warn | over half of a group's 100+ triangles are over 20x longer than wide | `groupDetail`, or a solid |
| `name-clash` | warn / info | a part has a bone's name (the GLB renames the mesh node `<name>_mesh`); a warning for a rigid part on another bone, an info when it rides that very bone or is skinned | rename one |
| `hull-dropped` | info | a hull of up to 16 authored points left one more than 1 cm (and 1% of its size) inside | `extrude`, or two hulls |
| `grain-lost` | warn | a material has wood grain or wear and textures are not baked (brushing alone is not reported; `finish: false` silences it) | `settings.textures: 'bake'` |
| `fold-over` | warn | simplifying laid a long triangle back over its neighbour (a dark hairline) | `settings.unfold: true` (the fix op) |
| `morph-torn` | warn | over 5% of the triangles a morph moves fold or stretch threefold | a bone and a rigid group, or a smaller change |
| `morph-weak` | warn | a morph moves the shipped mesh under half as far as its edit moves the surface (the group was simplified too far: a blink that no longer closes) | `settings.groupTris` for that group (the fix op), or its own group |

- **`settings.groupTrisHard: true`** makes each number in `groupTris` a cap on that group (not on groups it does not
  name, and never on the whole model: that is `contract {budget: {tris: N}}`, solids included). A group that cannot simplify down to it is meshed
  again on voxels 1.25x coarser a step (up to 6x) and the best result is kept. Off by default, so existing docs build
  the same triangles as before.
- **Fixed:** `apply_ops` no longer "repairs" a material name the doc defines itself (`add_material {name:'timber'}`
  followed by `material:'timber'` used to become the preset `wood`).

These are new warnings on old docs, by design: a model that lost its wing bars now says so in every reply. They carry
`cost: 0`, so they do **not** move the score: every score gate and old report stays comparable (`tri-cap` costs what the
message it replaces cost). Read the problems list, not the score, for loss.
`node tools/regress.mjs snapshot <dir> a.json`, change the code, `snapshot <dir> b.json`, then `compare a.json b.json`
shows which docs changed in score, geometry (a hash per part) or problems; each doc builds in its own process.

## The game contract: declared once, measured every build, exported with the GLB (Nov 30)

Every faction used to measure the same game-facing facts in its own verify script (footprint in every frame, lowest
point per clip, door lanes, wing span, foot skate, moveRate) and copy the numbers into the game by hand. The `contract`
op declares them once; `check` measures them on every build and `export_glb` ships the numbers.

```json
{ "op": "contract", "class": "building",
  "footprint": { "size": [14, 14] }, "yawSweep": "yaw",
  "ground": { "tol": 0.005, "clips": { "fly": { "min": 0.2 } } },
  "size": { "height": [12, 14.5], "span": { "target": 5.6, "tol": 0.1, "clip": "fly" } },
  "bones": { "runtime": ["yaw", "pitch", "muzzle"], "unkeyed": ["yaw"] },
  "clips": { "required": { "idle": 4, "open": 1.2, "fire": { "loop": false } },
             "layering": { "idle": { "never": ["door*"] }, "open": { "only": ["door*"] }, "fire": { "under": "pitch" } },
             "chains": [["deploy", "work"]] },
  "materials": { "require": ["*_signal"], "forbid": ["*_lips"] },
  "budget": { "tris": 20000 },
  "lanes": [{ "name": "door", "at": [3.5, 1.0], "width": 1.4, "height": 3, "doors": ["door"] }],
  "pads": [{ "center": [0, 0], "radius": 3, "above": 1.2 }],
  "points": { "dock": { "at": [-3.5, 8], "outside": true } },
  "moves": [{ "clip": "hop", "kind": "hop", "metresPerLoop": 0.95, "contacts": ["toes.L", "toes.R"], "maxSkateMm": 10 }],
  "facts": { "seatHeight": 0.62 } }
```

- **`check.contract`** is `{pass, passed, total, lines: [{name, pass, value}]}`: one PASS / FAIL line per declared fact,
  each with the measured value and where the worst frame is. It is **separate from the score**; `check {brief:true}`,
  `apply_ops` and `rig-forge build` print the failing lines. A later `contract` op merges over an earlier one field by
  field, so a project file can declare the faction contract and a doc only its own sizes.
- **Measured the way the GLB plays:** every frame of every clip at the bake rate, springs simulated, skinned vertices
  through their weights, **scale keys included** (the old kit `bounds` carried rotation and translation only).
  Layering is measured on the channels the GLB animation carries (a rotation that leaves identity, a translation that
  leaves rest, a scale that leaves 1), which is what layers in an engine.
- **`check.meta`** (also `<out>.meta.json` and the GLB's `scenes[0].extras.rigforge`): `size` (height, length, width,
  span, lowest), `footprint` (worst half-extents and where), per clip `seconds`, `frames`, `loop`, `lowest`, `top`,
  `halfX/Z`, `span`, `channels`; `moves` (`seconds`, `metresPerLoop`, `moveRate`, `skateMm`, `plantedFrames`,
  `measuredSpeed`, wheel turns and rim error); `points` (muzzle and other runtime bones at bind, door and dock points);
  `materials` (area per material); `facts`; and the contract result. The game reads moveRate and door points from the
  GLB instead of from a hand-copied table.
- **Moves.** For planted contacts the clip is the in-place one: the ground goes back at `metresPerLoop / seconds` and
  skate is how far a planted point (within `plant` of its bind height) wanders from that. With no `metresPerLoop` the
  planted points give the speed (least squares). A root-motion clip's distance is the root's travel. `wheels:
  [{bone, radius}]` gives turns x circumference and the rim error. A legacy top-level `moves` list in a rig.json (the
  bird generators wrote one) is measured when the contract declares none.
- **Loop lengths must be whole frames** (`clips.wholeFrames`, on by default): a 0.62 s loop is 18.6 frames at 30 fps
  and pops at the seam; the line says to use 0.6333.
- **Runtime bones stop costing score:** bones in `bones.runtime` (muzzle, yaw) drive no vertices by design and are
  left out of `unused-bones`.
- `rig-forge build doc.rig.json --meta` writes the measured `meta.json` for a doc with no contract.

### `kit/verify.mjs` does the measuring

`openUnit(doc)` now has the measures every faction verify re-implemented: `U.contract()` (the contract as test
lines), `U.meta()`, `U.lowest(clip)`, `U.span(clip)`, `U.footprintEveryFrame()`, `U.onYaw(bone)`, `U.skate(move)`,
`U.keyedBones(clip)`, `U.channels(clip)`, `U.skinned(clip, t)`. `U.bounds` and `U.carry` honour scale keys and skinned
parts, `U.frames().times` is a plain array, and `U.done({out})` takes a folder or file (it wrote to `out/scifi` only).
A verify script for a faction is then: `const U = await openUnit(doc); await U.audit({minScore: 95}); U.contract();
U.done({out: 'out/birds'});`.

## Marks that survive simplification, thin panels that mesh (Nov 30)

Six bird hand-over notes said the same thing: paint in the middle of a simplified panel "all but vanishes" or washes
the whole panel, and a thin rigid loft will not mesh below ~700 triangles. Three additions, all opt-in (existing docs
build the same triangles):

- **`settings.paintEdges: true`** (colour-aware meshing). After a group is simplified, its triangles are cut along
  every paint shape's edge: where the paint passes between vertices each crossed edge gets a vertex at the paint's
  deepest point, then the mesh is cut at the two ends of the paint's colour ramp. A 12 cm band across a box face of
  two triangles goes from 0 coloured vertices to a band with its authored outline for about 70 extra triangles.
  `check.geometry[].paintTris` reports the cost; the allowance is the group's own triangle count (at least 400), and
  `paint-edges` warns when it runs out. The mesh stays closed.
- **`mark {id, on, kind, ...region, color, material, raise, mirror}`**: a field mark that is geometry. The surface of
  part `on` (a flesh group or a solid) inside the region (any shape kind, placed like a paint shape) is cut out exactly
  at the region's edge, lifted `raise` (default 0.2 x the group voxel, at least 1.5 mm) and emitted as a part of its own,
  `mark_<id>`, in the mark's colour and material, with the skin weights of the surface under it (so it bends with it; on
  a rigid part it rides the same bone). It cannot be simplified or blended away. A spot smaller than the triangles it
  lies on is refined until it is round. `mark-miss` (warn) when the region meets no surface; `mark-small` (info) when it
  is under 1.4 x the voxel across. `remove_mark {id}` deletes one. Marks stay at full detail in LOD levels (a mark is an
  open patch; the part under it simplifies as usual) and are left out of clash tests. **Cost**: the triangles under the
  region plus the cut at its edge, and each mark is its own cut: on a thin part that is 80-120 triangles a mark, and
  overlapping marks double the triangles where they overlap. Make a band ONE `loft` region whose sections follow the
  edge, not a chain of capsules; or give the pieces `join: '<id of the first>'`, which unions them into that mark's cut
  (one part `mark_<first id>`, its colour, material and raise; same `on`; with `mirror` the twin joins the twin). Five
  overlapping capsules along a back: 523 triangles as five marks, 86 joined.
- **`add_shape {kind:'loft', rigid:true, mesh:'solid', segments?, rings?}`**: the loft is meshed straight from its
  sections (`segments` points round, `rings` between stations, flat ends) instead of through voxels. A 4 cm wing plate
  that 5 cm voxels lose completely is 112 triangles with its exact outline. Every add shape in the group must be such a
  loft (they are unioned; paint, `paintEdges` and marks work on them); otherwise `mesh-solid` warns why and the group is
  voxel-meshed as before. Such a group is not simplified and takes its triangles off the flesh budget.

## Promoted kits: the bird species card, track pads, the kit catalogue (Nov 30)

About a third of the faction generator code was the same helpers forked with a new prefix, and the shared parts that
did exist went unused because nobody found them. Fixes now go into the shared kit, so every user of it gets them.

- **`new_skeleton {template:'bird', species:{...}}`** makes a complete bird from one op: the species card below is
  expanded by `kit/bird.mjs` at replay (so the doc stays one op and a kit fix reaches every bird that is rebuilt), and
  a `contract` is added with the bird's measured moves and its muzzle as a runtime bone. `species` with any other
  template is refused; `params`, `flesh`, `ik` and `springs` are ignored with it.
- **`add_track {linkSolid: {width, length?, thickness?, offset?, grouser?, color, material}}`** hangs a pad
  `<link>_pad` on every link in the same op (four factions recomputed the loop layout by hand to do this).
- **`guide {topic:'kit'}`** lists every function the shared kit exports, one line each, read from `kit/*.mjs`
  themselves (signature plus the first sentence of the comment above it), so it cannot go stale. `module:'bird'` gives
  one module in full. Read it before writing a helper: `trackUnit` and `twoLink` had no users in 19 faction folders.

### `kit/bird.mjs`: birds from a species card

**Body joins (Dec 12):** every bird gets `bodyJoins(ops)` (end of `birdOps`, and the Gearfall faction save
functions): a feathered thigh (`haunch.L/R`) where a leg left the belly as a stick or with a gap, and wing roots
(`wroot.L/R...`, hulls on `wing_1`) that keep a folded-wing bird's open wing joined to the body on the upstroke.
`RF_BIRD_JOINS=0` skips. The wing methods compared, and a proposed standard: docs/BIRD_WINGS.md. Checks:
`node tools/bird_legjoin.mjs`, `node tools/bird_wingjoin.mjs`.

One module builds every bird: a plain-JSON **species card** goes in, the whole op list comes out (skeleton, flesh,
marks, sampled clips, a `mech_audit` with the planted feet). Only `name` and `D` are required; the `kind` supplies
every other proportion, scaled to `D`.

```js
import { birdOps, doc } from '../kit/bird.mjs';
const { ops, moves, facts } = birdOps({
  name: 'eu_erobin', D: 2.0,               // D = display length, bill tip to tail tip, metres (model m = game m)
  kind: 'songbird',                         // songbird | big | waterfowl | wader | raptor
  materialPrefix: 'eu_',                    // bird_plumage -> eu_plumage ... (team colour = <prefix>signal)
  body: { pitch: 34, len: 0.76, depth: 0.62, width: 0.6 },
  head: { size: 1.0, pitch: -4 },           // or r: [halfW, halfH, halfLen], c: [y, z]
  neck: { stretch: 1.0 },                   // long necks: { bones: 5, via: [[y, z], ...], radii: [base, top] }
  bill: { len: 0.15, depth: 0.048, width: 0.046, kind: 'thin', drop: 4, color: '#2a241f' },
  eye: { r: 0.038, color: '#0a0807' },
  crest: { len: 0.2, base: 0.08, thick: 0.03, angle: 35 },        // omit for none
  tail: { len: 0.72, width: 0.15, angle: 14, tip: 'notched' },    // + fan: { n: 9, open: 84, rest: 14, bands: [...] }
  wing: { len: 0.64, depth: 0.29, projection: 0.14,   // FOLDED wing: bend to tip, panel height, primary projection
          openSpan: 3.0, spread: 84 },                // OPEN wing: tip to tip (or openLen: one wing), independent
  legs: { len: 0.37, toe: 0.2, hallux: 0.15, band: { at: 0.34, len: 0.3 }, split: false },  // toeSet: 'zygo' for cuckoos
  muzzle: 'bill',                           // 'talons' puts the muzzle control between the toes (raptors' default)
  colors: { plumage: '#7b6c4c', under: '#ece8de', throat: '#dd5f24', wing: '#76664a', tail: '#6d5c42', leg: '#7d6553' },
  marks: [                                  // use: any of MARKS (default 'mark'); the rest are that helper's options
    { id: 'pt_breast', frame: 'body', at: [0, 0.5, -0.58], radii: [1.02, 0.86, 0.9], color: '#dd5f24', blend: 0.02 },
    { use: 'wingStrip', id: 'wbar', panel: 'arm', t: [0.1, 0.55], s: [0.34, 0.44], color: '#9c8a62' },
  ],
  clips: {                                  // an options object, true (defaults) or false (none) each
    idle: {}, gait: { kind: 'hop', T: 0.4, dist: 0.95 },         // hop | walk | run | waddle
    fly: { style: 'bound', beats: 3 },                             // bound | steady | soar | hover
    peck: {}, attack: false, run: false, display: false,           // display needs tail.fan
  },
});
fs.writeFileSync('models/eu_erobin.rig.json', JSON.stringify(doc('eu_erobin', ops, { moves }), null, 1));
```

- **Card fields are metres and degrees**; anything a faction spec (`songbird(P)` / `bigbird(P)`) took is accepted
  unchanged (`body.c`, `wing.armLen`, `wing.feathers`, `legs.web`, `broad`, `groupTris`...), so an old generator's
  spec is already a card. Card-only fields: `kind`, `materialPrefix`, `wing.len / depth / projection / openSpan /
  openLen / spread / solid / skin`, `legs.len / split / band:false`, `head.size`, `neck.stretch`, `tail.fan`,
  `bill.rigid`, `muzzle`, `tags` (raptor patagial tags), `marks`, `clips`.
- **Kinds**: `songbird` (robin proportions; idle, hop, bounding fly, peck), `big` (turkey-like gamebird; walk),
  `waterfowl` (goose; waddle, steady fly, webbed feet), `wader` (heron; walk, steady fly), `raptor` (open-winged
  aircraft; `soar`, `flap`, `stoop`, talons as muzzle).
- **`moves`**: `[{clip, kind, metresPerLoop, seconds, moveRate, style?, lift?}]`, the list the generators wrote into
  the rig.json; planted feet slide back at exactly `metresPerLoop / seconds` (`measureMove` reads 0.1-0.4 mm skate).
- **`facts`**: `{name, kind, D, bones, extraBones, clips, wing: {foldedLen, naturalSpan, openSpan, openLen, openK},
  tailFan, muzzle, materialPrefix, warnings}`. `warnings` lists pose keys the poser could not use.
- **Open wing**: `openSpan` is the tip-to-tip distance with the wings level and spread. The folded panels ride leaf
  bones (`wing_arm`, `wing_hand`, `wing_fan<k>`, `wing_pf<k>`) that are scaled as the wing opens, and `wing_3` is moved
  out to match, so the bind pose does not change with it. A fast beat sampled at 30 fps rarely lands on the level
  frame: the measured fly-clip span is about 6% under `openSpan`.
- **Lower level** (for a generator that needs more than a card): `bird(card) -> B`, then `applyMarks`, `makePoser(B)`,
  `sampleClip(B, PO, name, T, fn)`. `speciesSpec(card) -> P` shows what a card resolves to.

Exported helpers:
- entry / card: `bird`, `birdOps`, `speciesSpec`, `KINDS`, `MARKS`, `applyMarks`, `materials`, `doc`, `songbird`,
  `bigbird`, `raptor`;
- marks and paint: `mark`, `wingMark`, `wingStrip`, `tailMark`, `eyeArcs`, `pupils`, `bodyBars`, `stripe`, `foldPlate`,
  `handBars`, `collar`, `sidePockets`, `ladderTail`, `wingPaint`, `wingPlate`, `fingerPaint`, `patagialTag`;
- parts: `tailFan`, `trainFan`, `BILLS`, `replaceBill`, `parrotBill`, `toucanBill`, `rigidBills`, `billProp`, `paddle`,
  `plumes`, `fringe`, `planeSolid`, `curveBlade`, `bezier2`, `solidify`, `loftSolids`, `noWingSkin`, `splitLegs`,
  `relay`, `dropShapes`, `dropClip`, `ZYGO`;
- posing and clips: `makePoser`, `sampleClip`, `snapT`, `gaitClip`, `hopClip`, `runClip`, `walkClip`, `flightClip`,
  `flyClip`, `bigFly`, `soarClip`, `raptorClips`, `displayClip`, `idleClip`, `peckClip`, `footContacts`, `headTurn`,
  `neckSpec`, `neckReach`, `neckChain`, `addPitch`, `leanPose`, `solveDepth`, `solveReach`, `tipOf`, `holdBone`,
  `beat`, `unfold`, `wmix`, `FOLDED`, `wingPre`, `sideQ`, `both`, `track`, `bump`, `ease`, `wave`;
- geometry and maths: `surfaceHit`, `snapToSurface`, `surfN`, `wingFrame`, `loftFrame`, `loftSections`, `knee`,
  `onEllipsoid`, `plateRot`, `ring`, the vector helpers (`add sub mul dot cross len norm lerp lerp3 mirX clamp smooth
  r4`) and quaternion helpers (`QI QX QY QZ qAxis qMul qInv qRot qMir qArc qSlerp qFromBasis qToEulerXYZ`), `DEG`, `SIDES`.

What changed against the faction kits (`gearfall/birds/bn_kit.mjs`, `bn_bigkit.mjs`, `sabirds/sa_bigkit.mjs`, which stay
as they are): the open wing length is independent of the folded wing (`wing.openSpan` / `openLen`); the tail fan opens
to the angle asked (the old `tailFan` reached about 70 deg for an asked 84); air-wing `sweep` is + back; there is one
`makePoser`, which keys any bone and records keys it cannot use instead of dropping them; loop lengths snap to whole
frames; `noWingSkin` is on by default; feet are isolated from the other leg's bones.

## Attachment modules and building parts (Nov 30)

`attach_module {kind, ...params}` adds a module to a doc in one op: its bones, joints, materials, parts, clips, overlap
declarations and contract lines, and keeps the key-map sidecar the game reads in the exported metadata
(`check.meta.modules`, `<out>.meta.json`, the GLB scene extras). The module checks its own params (an unknown kind or
param names the closest valid one). `guide {topic:'kit', module:'modules'}` documents every param.

### Attachment modules and building parts (`kit/modules.mjs`, `kit/building.mjs`)

Check here before forking a faction kit. Twelve factions each copied a "kiss kit" and nine a building kit; both are
now shared.

**A module** is a rig many units share, returned as plain data: ordinary ops (bones, joints, materials, solids,
clips, `allow_overlap`, a `contract` fragment, a merged `mech_audit`) and the sidecar the game reads. It is pure and
deterministic and writes no files.

```js
import { attachModule, ctxFromOps } from '../kit/modules.mjs';
const { ops, sidecar, notes } = attachModule(ctxFromOps(K.doc().ops), {
  kind: 'kiss_lips',
  bone: 'head', at: [0, 1.0, 0.3], scale: 0.6,      // the stowed bud's centre, inside the head; lips 0.94 x scale m wide
  facing: 'z', fold: 'up',                           // 'back' = a long low bud for low bodies
  door: { kind: 'hinge', center: [0, 1.15, 0.662], size: [0.5, 0.4, 0.03], edge: 'top', open: 95, hide: ['head_box'] },
  //     or { bone: 'visor', open: 95 } for a bone the unit already has, or 'none'
  hide: ['head_*'],                                  // parts the bud sits inside (declared overlaps)
  rootHold: [0, -0.03, 0],                           // the idle crouch every kiss clip holds
  swoon: { keys: { antenna: [[0, 0], [0.5, 22], [1.5, 0]] } }, victory: { keys: {} },   // the unit's own reaction
  controls: { swing: { bone: 'head', axis: [0, 1, 0], degrees: [-45, 45], speed: 1.4 }, lift: null, reach: null, grab: 'antenna' },
  unit: 'rover', model: 'kit_rover' });
for (const o of ops) K.O(o.op, o);                   // (K.O spreads the fields; the op key is overwritten with itself)
fs.writeFileSync(`${GAME}/assets/kiss/rover.json`, JSON.stringify(sidecar, null, 2));
```

It adds bones `lips`, `lips.L`, `lips.R` (and the door), materials `<prefix>lips` / `<prefix>lipline` (prefix guessed
from the doc's materials), the five play-once clips (`pucker` 0.4 s, `smooch` 0.35, `swoon` 1.5, `victory` 2,
`unpucker` 0.5; pucker's last frame is full pucker + door open and keys nothing else), and a contract fragment:
`lips` and the door as runtime bones, the five clips required with their lengths, `pucker` / `smooch` / `unpucker`
animating only `lips*` and the door, `idle` never animating them. Pass `ctx.contract` and `ctx.audit` (both
`ctxFromOps` and `ctxFromState` do) so the fragment is merged with what the doc already declares.
`attachModule` validates: an unknown kind lists the kinds, a mistyped param names the closest, a wrong type quotes the
param's description. `turret_muzzle` is the second module (yaw / pitch / muzzle as runtime bones, the yaw sweep in the
contract, refuses a turret that leaves `footprint`). `doorPart` is the shared door (hinge, slide or an existing bone).

**Building parts** work on `K` from `createDoc`, like `kit/fittings.mjs`. A wall face is a point plus a basis
(`faceBasis('x')` gives `{u, v, n}` for an axis-aligned face); the building faces +Z and units leave along +Z.

```js
import { createDoc } from '../kit/mech.mjs';
import { BLDG, block, faceBasis, windowRow, awning, sign, door, turret, buildingContract, sway } from '../kit/building.mjs';
const K = createDoc('depot', { palette: BLDG.colors, prefix: 'dp_', order: 'kind', maxTris: 20000 });
K.materials(BLDG.materials);
K.bone('root', null, [0, 0, 0], [0, 1, 0]);
block(K, 'base', 'root', [-3.5, 3.5], [0, 0.3], [-3.5, 3.5], 'stone');
block(K, 'walls', 'root', [-3, 3], [0.3, 3.3], [-3, 3], 'wall');
const side = faceBasis('x'), front = faceBasis('z');
windowRow(K, 'win', 'root', [3, 2, 0], side.u, side.v, 3, 1.7, 0.9, 1.0);        // 3 windows 1.7 m apart, 8 solids
awning(K, 'awn', 'root', [0, 3.3, 3], front.u, front.v, 3, { out: 0.9, drop: 0.3 });
sign(K, 'name', 'root', [2.2, 1.6, 3], 'z', 'DEPOT', 0.3);                        // add_text on a backing board
const D = door(K, 'door', 'root', [0, 0.3, 3], { width: 1.8, height: 2.4, cut: ['walls'] });  // doorway, leaf, open / close clips
const T = turret(K, 'root', [0, 3.3, 0], { radius: 0.9, footprint: [8, 8] });     // THROWS if its sweep leaves 8 x 8
// ... build the superstructure on T.yaw / T.pitch, then T.check() again
K.O('add_clip', { name: 'idle', duration: 4, keys: { flag: sway(4, 20, 2) } });
K.O('contract', buildingContract({ footprint: [8, 8], height: [4, 4.6], doors: [D], turret: T, clips: { idle: 4 }, team: '*_signal', budget: 20000 }));
```

`door()` returns the lane (`{name, at: [x, z], width, height, y0, back, doors}`) and the layering
(`idle: {never: [door]}`, `open: {only: [door]}`, `close: {only: [door]}`); `turret()` returns `yawSweep` and the
runtime / unkeyed bones; `buildingContract` merges them into one op's fields, so `check.contract` reports the lane
clear at bind and at the end of `open`, and the footprint at every yaw heading. With several doors pass
`clips: false` to each and call `doorClips(K, [d1, d2])` once. Key shapes: `hold`, `seq`, `sway`, `wave`, `pulse`,
`spin`.

## A cheaper look loop, and project batch builds (Nov 30)

Rendering was 87% of the time spent in Rig Forge's tools, most of it one cold render per clip and frame.

- **Contact sheets in one call.** `render {doc, clips:['walk','fly'], frames: 4}` (or `times: [0, 0.2]` in seconds;
  optionally `views: ['right','front']`) returns ONE tiled, labelled image of clips x times x views, all on one scale:
  the viewer page draws every cell (`?sheet=clip@t@view;...&cols=N`). Up to 48 tiles; a row per clip (one clip seen
  from several views: a row per view), more than 6 across wraps into a grid (five or six of one row too), and with
  `width` and `height` given one row of times wraps to fill that canvas (`core/render.js sheetGrid`). Measured on a baked quadruped:
  8 poses in 1.5 s against 11.7 s for eight single renders.
- **`render {fast:true}`** shows a baked doc as vertex colours with no texture bake (`?textures=vertex`; `Forge.glb(null,
  {textures:'vertex'})` caches the variant apart from the baked GLB). For pose and shape; paint finer than the mesh
  shows only in a full render.
- **Hash-stamped renders.** Every PNG is named `<doc>-<hash>-<time>.png` and carries a `tEXt` chunk `rigforge` =
  `{doc, hash, at, clip?, t?}`; the render reply prints the hash. `render {doc, list:true}` (and `rig-forge renders
  [doc] [file.png ...]`) lists renders and marks the ones made from an older op list **stale**.
- **A viewer that comes back.** "no rig-forge viewer answers" was 44 of 57 failed renders: the render now waits for a
  viewer that is starting, and the tool starts a fresh one and retries once when it has died.
- **`core/render.js` takes `focus: {at: [x,y,z], radius}`** as the MCP tool does.

### `rig-forge project build`

A `rig-forge.project.json` declares a faction (or any set of docs); one command generates, builds, checks, measures
and installs it, and prints the hand-over table.

```json
{ "name": "eubirds", "prefix": "eu_", "generators": "eu_*.gen.mjs",
  "minScore": 95, "memoryMb": 3072,
  "install": { "dir": "C:/game/assets/units", "backup": ".prev.glb.bak", "meta": true },
  "contract": { "budget": { "tris": 20000 } },
  "classes": { "building": { "match": ["eu_church", "eu_*table"], "contract": { "materials": { "require": ["eu_signal"] } } } },
  "docsContract": { "eu_church": { "footprint": { "size": [14, 14] }, "lanes": [{ "at": [3.5, 1], "doors": ["door"] }] } } }
```

`rig-forge project build [dir] [--only a,b] [--changed] [--no-gen] [--install] [--force] [--no-flex]`:

- runs each generator (`node <doc>.gen.mjs` from the work folder), then builds, checks and exports the doc in **its own
  child process** with `--max-old-space-size=memoryMb`, one at a time: peak memory is one model, and a crash or an
  out-of-memory is a row in the table, not the end of the run;
- contract layers merge in order: project, each matching class, the doc's own `contract` ops, `docsContract`;
- writes `<out>/<doc>.glb`, `.check.json`, `.meta.json` and `<out>/<name>.handover.md` / `.json`: per doc score,
  contract PASS/FAIL, tris, bones, clips, height, span, lowest point, footprint, muzzle, moves (m/loop, moveRate,
  skate), then every failing contract line and warning;
- `--changed` skips docs whose rig.json, inherited contract and code did not change; `--install` copies what passes
  (contract and `minScore`) into `install.dir` with its `meta.json`, keeping an existing copy as `<doc>.prev.glb.bak`;
  `--force` installs failures too. The exit code is 1 when any doc errors or fails.

One game faction (not in this repo) builds this way: 18 docs in 74 s, replacing
`eu_verify.mjs`, `eu_big_verify.mjs`, `eu_bldg_verify.mjs`, `eu_big_span.mjs` (246 lines) and the three build scripts
(82 lines), which are left in place.

`node tools/look-smoke.mjs` drives the look loop through the real MCP server and prints the timings.

## Bird necks and beaks: `inspect {what:'neck'}` (Dec 1)

A long bird neck is a chain of tapered capsules (`kit/bird.mjs`, `neck.bones` 3-8), smooth-unioned with
`blend = radius x neck.blend`. A big blend (0.8-1.0, the old default) swells every joint: the necks read as a string of
beads. Nothing measured it, so it was found by eye, one bird at a time. `core/neckbeak.js` measures it on the GLB:

- **neck**: cross-sections perpendicular to a smoothed chain tangent (12 per bone, 24 rays each), cast onto the flesh
  the neck bones own. `lump` = the median radius against the mean over one bone length centred on it (blind to
  anything repeating once per bone, which is exactly the bulge); `blob` = the same per ray direction (a one-sided
  swelling: wattles, ruffs; a warning); `kink` = the section centre's step between stations, over the radius;
  `outside` = stations whose chain point is outside the flesh. Only the exposed neck counts (from where it leaves the
  body to one radius short of the skull); two-bone necks are buried in the feathers and are not profiled.
- **beak** (parts `bill*`, `jaw*`): `yaw` and `lateral` (tip and base off the centre plane, x = 0), `gap` (bill to the
  face; a bill sunk into the face is attached whatever the vertex spacing), and in clips `smear` (bill vertices leaving
  their bone: weights leaking into the neck).
- Verdict: `lump` 0.08 (the necks fixed by a smaller blend measured 0.11-0.12 before, 0.03-0.06 after), beak yaw 5 deg,
  lateral 4% of the bill, gap max(4% of the bill, 1.5 voxels). Neck tests in clip poses are warnings: a neck folded
  onto itself (a heron in flight) defeats the cross-sections, so look at those.

```bash
node tools/neckbeak.mjs a.glb b.glb ... [--frames=6] [--clips=walk,peck] [--json=out.json] [--profile]   # or a models/ doc name
node tools/neckbeak.test.mjs                                   # synthetic necks and bills + one 5-bone wader
```
`inspect {doc, what:'neck', frames?, clips?}` runs it on a doc's export. `tools/neckbeak-sheet.html?names=a,b&base=<url>`
is a contact sheet (side / front / top of every head and neck, the gait and the attack pose; `&poses=clip@t;...` for
chosen poses, `&report=<json>` prints the verdicts beside each bird), served next to `node_modules/three`.

First sweep (Gearfall's 71 birds, Dec 1): necks fixed with `neck.blend` 0.35 on the heron, goose, stork, sarus crane,
grey crowned crane, secretary bird, shoebill, rhea, emu and cassowary; the peregrine's bill needed `groupTris.bill`
420 (the simplifier bent a 200-triangle hooked bill 7 deg off the middle). Gearfall's own lite level bent small bills
the same way (swallow 17 deg); its `tools/slim.mjs` now leaves bill and jaw parts unsimplified.

## Watching a build (Dec 2)

A doc that is not built yet used to load as a blank wait (heron 4-6 s, the example dwarf 10 s). Measured: SDF meshing
(`levelSet`) is 65-77% of a build, simplifying 20-28%, skin weights under 10%, the GLB export 1-3%. Now the viewer
draws the build while the server runs it:

- **bones** grow in op order; a coarse **ghost of every SDF shape** (16-48 voxels across, meshed on its own) pops in
  at its op; a **scan plane** sweeps the flesh group being meshed, driven by the real progress (field calls counted
  inside `levelSet`); each group's **real surface** (vertex colours) replaces its ghosts; **solids** drop in one by one;
  the **skin** flashes each vertex's strongest bone (the Weights view's colours); then the GLB replaces it all.
- A ticker under the view: the stages (Bones, Shapes, Flesh n/N, Solids n/N, Skin, GLB), what the server is doing now
  with a progress bar, and the op list with the op being drawn. **Skip** (or Esc) stops drawing; the model still loads.
- **Advanced tools → Build** in the viewer: *watch when slow* (default: only for a build that is not cached and takes over 0.5 s),
  *always watch*, *don't watch* (localStorage `rf.watchBuilds`, or `?watch=auto|always|off`). **Rebuild and watch** builds
  the shown doc again and draws it. Headless renders (`hud=0`) never draw it. The drawing keeps within ~3 s of the
  server and plays out the rest in about half a second once the build is done.
- Presentation only: `build(state, {onProgress})` hands each stage what it has (`core/build.js`, `tick`) and, with a
  listener, yields to the event loop every ~40 ms; nothing it hands over is changed, and the test checks the parts and
  GLB bytes are identical watched or not. `Forge.build()` always listens (one build per op hash: a second caller waits
  for the same build) into a `BuildWatch` (`core/watch.js`) that keeps raw events and makes JSON only for listeners, so
  a viewer that joins halfway (an MCP tool started the build) gets it all replayed. `replay(ops, afterOp)` tags each
  bone, shape and solid with its op. Watching adds ~0.3 s for the ghosts on an 89-shape bird.
- `GET /api/doc/<name>/watch[?lod=&rig=&vertices=&textures=&rebuild=1]`: server-sent events ending in `done` once that
  GLB version is ready (`cached` at once if it is; `rebuild=1` drops the doc's build first). Events: `plan` (op labels,
  bones), `shapes` (ghosts), `mesh`/`meshing`/`simplify`/`surface` per flesh group, `solid`, `weights`, `skinned`,
  `built`, `export`, `done`/`error`. Meshes are base64 (Float32 positions, Uint16/32 indices, Uint8 sRGB colours).
  The writes uncork the socket, so `meshing` goes out during a long synchronous `levelSet`.
- `node tools/watchcap.mjs <doc> [out.png] [every=250] [fresh=1]` (RF_PORT): a contact sheet of a watched build in
  headless Chrome. `npm test -- --only=watch` runs its tests.

## Deconstruct: a finished mesh into ops (Dec 4)

`core/deconstruct.js` takes a mesh file (.stl, .glb/.gltf, .obj, .ply, .fbx) apart into an ordinary Rig Forge doc: a
skeleton, flesh shapes, solids, plates, carves and paint, editable like any hand-made doc, plus a written account.

```
node cli.js deconstruct <mesh> [name] [--detail low|medium|high] [--target 0.95] [--budget 10] [--details 16] [--boards|--no-boards] [--res 80] [--parts 24] [--split 0.9] [--merge 0.005] [--shapes 48] [--style auto|flesh|solid]
     [--rig auto|parts|source|none] [--up auto|y|z|x] [--unit auto|m|cm|mm|in] [--height m] [--yaw deg]
     [--no-mirror] [--no-carve] [--plates|--no-plates] [--symmetry|--no-symmetry] [--no-paint] [--no-surface] [--workers 4] [--replace] [--dry] [--json]
```

MCP tool `deconstruct` (full profile only; same options incl. `detail`, `target`, `budget`; `carve`/`mirror`/`plates`/
`paint`/`symmetry`/`surface` booleans) returns the account and the diff image. Writes `models/<name>.rig.json` (default name from the file; the doc keeps a `deconstructed` record: source,
options, fidelity, steps), `out/<name>.deconstruct.png` and `out/<name>.deconstruct.txt`. `--dry` writes only the image.

How it works:

1. **Load and normalise**: three.js loaders (textures sampled with sharp: glTF images, or an image beside an FBX/OBJ);
   up axis (STL = Z-up), units (a big unitless STL is millimetres; FBX in cm), a tiny model scaled to 1 m tall, centred
   on x/z, standing on y = 0. Bone names come from the glTF JSON (the loader strips the dots).
2. **Plates** (flat-pack): coplanar triangle sets with an opposite set close behind become exact `extrude` solids
   (outline by Douglas-Peucker, windows cut with `boolean`). Used when sheets are a quarter of the surface; a model
   that is also solid volume (a car's panels round a body) is run both ways and the better fit kept (unless the plates
   already fit at 0.95). **Boards** (hand-made planks, not exactly flat: a cart, a crate, a fence) take their place
   when they explain half the surface and 15 points more than real plates (6+ triangles; a wobbly plank's triangles
   pair up as tiny junk plates); see below.
3. **Voxels**: welded shells, ray-parity inside test (2 of 3 axes), open sheets keep their surface voxels; distance
   transform; a persistence watershed splits at necks; an MDL merge (a part must pay for itself, `merge`), then
   top-down plane cuts where one primitive fits badly. The grid is centred on the model, so voxel column x mirrors to
   nx-1-x. **Symmetry**: when the mesh matches its own mirror image across x = 0 at voxel IoU >= 0.85 (`symmetry`
   true forces, false never), the parts are fitted to the union of both halves; a part on the centre line becomes its
   own mirror image (on x = 0, or with ends mirrored about it; turns about y/z snapped to 90 deg); every other part is
   paired with one on the other side (the better fit leads, the other follows as its mirror) or, alone, gets a mirror
   copy; refinement moves a pair as one; carves are mirrored or centred too. Fidelity is still measured against the
   real mesh.
4. **Fit**: every part tries sphere, ellipsoid, capsule, cylinder, box and loft in PCA, world and face-normal frames,
   polished by coordinate descent; the simplest within 0.03 of the best wins; flat-faced boxes/cylinders become solids.
   A global refinement fits each shape against what the others leave uncovered; residue rounds find what is still
   missing; over-fill is carved with subtract shapes.
5. **Colour**: k-means on the vertex/texture colours; each part takes its main cluster; other clusters' patches on it
   become `mode:'paint'` ellipsoids (blend seams between two parts' colours are skipped).
6. **Pairs and skeleton**: left/right parts (mirrored position and size; the kinds may differ, and then the better fit
   is used) become one op with `mirror:true`, but only when the two shapes really are mirror images (voxel IoU >= 0.8
   once mirrored: a horse's legs mid-stride are not, and averaging them cost it 0.884 -> 0.86). `mirror:false` turns
   pairing off. Skeleton: the file's rig (`source`, parts named after their main bone,
   multi-bone parts get `bones`), else one bone per main part joined where parts touch, else a single root.
7. **Fidelity**, two numbers: the ops are replayed and the **voxel IoU** against the mesh measured with the build's
   own SDF (the diff image shows front | right | top silhouettes: grey both, red missing, blue extra), and the
   **surface distance** in metres, both ways: rebuild-surface points (every voxel face whose sides differ, bisected to
   1/64 voxel) to the mesh by BVH closest point, and area-weighted mesh samples to the rebuild (along the normal, or to
   the nearest rebuild point). Mean, 95th percentile, worst, and the mean as a share of the model's size. IoU cannot
   see a ridge under a voxel high; the distance can. Mesh faces buried in the solid (a car's seats, inner faces) are
   skipped and counted. On a 0.5 m sphere mesh it reads the fitted radius error (3.5 mm) to a tenth of a mm.

**The fidelity dial.** `detail` presets (options given alongside win): `low` = res 56, at most 8 shape ops, no
carves (a starting point to edit by hand); `medium` = the defaults; `high` = res 112, `target` 0.95, up to 80 shapes.
`target: 0.95` keeps finding shapes (up to 8 residue rounds, each looking at pieces half the size of the last, down to
8 voxels) until the voxel IoU gets there; `budget: N` drops the shape that does least (its gain against the others,
a mirrored pair counting once) and refits the rest until there are N shape ops (colour patches not counted). Turtle:

| setting | shape ops | IoU | surface mean | time |
|---|---|---|---|---|
| `detail low` | 8 | 0.889 | 1.73 mm | 4 s |
| `budget 6` | 6 | 0.861 | 2.04 mm | 6 s |
| default | 14 | 0.928 | 1.12 mm | 8 s |
| `target 0.94` | 32 | 0.945 | 0.97 mm | 25 s |
| `detail high` | 36 | 0.954 | 0.75 mm | 36 s |

**Fine details** (`details: N`, default 16, `low` 0, `high` 40). A single grid cannot hold an ear, a strap or an
antenna thinner than its voxel. After the main fit, mesh triangles whose centre is more than half a voxel outside the
rebuild are bucketed by voxel cell and joined into clusters; each cluster's box (plus 1.5 voxels) is voxelised again
on its own grid (about 120k voxels, so a quarter to an eighth of the main voxel), the part still outside the rebuild
is cut at bends by the same plane-cut search (up to 4 pieces per component) and each piece fitted there. A piece is
kept when it covers clearly more than it overfills (gain >= 30% of its voxels). Its thickness (twice the deepest point
inside it) decides where it goes: a thin one into the cluster's own flesh group `detail_k`, built at a quarter of that
thickness by one `settings.groupDetail` op (so the main body is not rebuilt finely); a thick one (a gap the main fit
left) into its piece's group. On a symmetric model only +x clusters are fitted and the -x side mirrored. The pass is
skipped with plates (exact already) and under a `budget`, and rolled back if it costs voxel IoU (over 0.003).
Measured, details 0 -> default 16 (voxel IoU, surface mean / p95, deconstruct time, build time of the ops):

| model | IoU | surface mean | surface p95 | deconstruct | build |
|---|---|---|---|---|---|
| horse GLB | 0.884 -> 0.891 | 15.4 -> 13.3 mm | 51 -> 42 mm | 5 -> 10 s | 3 -> 4 s |
| horse_cart GLB | 0.696 -> 0.712 | 25.9 -> 22.6 mm | 134 -> 104 mm | 17 -> 26 s | 55 -> 69 s |
| turtle STL | 0.928 -> 0.936 | 1.1 -> 1.0 mm | 3.4 -> 3.0 mm | 8 -> 17 s | 9 -> 15 s |
| goblin GLB | 0.903 -> 0.913 | 4.9 -> 4.5 mm | 13.3 -> 12.3 mm | 3 -> 8 s | 3 -> 6 s |
| Character_01 FBX | 0.897 -> 0.895 | 6.4 -> 5.8 mm | 20.9 -> 18.2 mm | 3 -> 8 s | 2 -> 10 s |
| 28 mm chicken STL | 0.855 -> 0.861 | 9.7 -> 7.3 mm | 54.9 -> 28.6 mm | 13 -> 24 s | 6 -> 8 s |
| demo car GLB | rolled back (cost IoU) | same | same | 8 -> 16 s | same |

A thin antenna (1.2 cm across, under the main voxel) is lost at details 0 and comes back as a mirrored capsule in its
own group (tested). Honest limits: on the horse every detail found was thick (gaps; the reins and bridle were not found, probably because they lie close to
the body surface, within half a voxel of the rebuild, so they are never flagged); the cart's
planks and spokes are one welded shell of stylised, not-quite-flat boards, which blended primitives fit badly at any
voxel (plates need exactly coplanar faces): a hard-surface board/OBB fitter would be the next step there. `details: 0` gives back the old speed.

**Boards** (`boards`: true forces, false never; default auto). A low-poly cart is one welded shell of stylised planks:
no face exactly flat, so plates find only junk, and blended primitives turn it to mush at any voxel size (0.712 at
best). `findBoards` grows the welded mesh into near-flat facets (each triangle within 15 deg of the facet's mean
normal and within 0.4% of the model's size of its plane), then, biggest first, pairs a facet with the faces behind it
(facing within 20 deg of opposite, 60% inside its outline once projected), grouped by depth: the thinnest group that
covers a quarter of it (a floor plank's underside is broken up by the beams below; they are deeper, a group of their
own). The board is extruded along the mean of the two normals to the measured thickness; its outline is the convex
hull of both faces (keeps the bevels), or the face's own boundary loops when the hull would fill it (loop under half
the hull, or holes over 5%: a wheel's rim and spokes). Every facet inside a board (a post's other sides, its ends) is
used up by it, so a post is one board, not two. Boards go through the plates path (voxels masked, extrude ops, mirror
pairs within 1.5% of the size and 20% of thickness and area) and are named `board_k`. Skipped over 300k triangles (a
scan; the 1 M-tri chicken took 14 s just to grow facets). Measured: horse_cart GLB 0.712 / 22.6 mm (p95 104 mm) in 26 s + a 69 s build -> 68 boards, 0.813 / 10.7 mm (p95 49 mm) in 7 s + a 1 s build: the bed, posts, rails, shafts with their iron bands, and both wheels with rim, spokes and hub. The test crate (8 planks, every face a nudged 3 x 3 grid) 0.819 / 4.7 mm as 111 junk plates -> 0.977 / 1.7 mm as 8 boards. Gimlet (real plates 80%) and the demo car (boards 49%) are unchanged; organic models never reach half (horse 8%, goblin 23%). The cart's voxel IoU stays low-ish because its 6-12 cm planks are 2-3 voxels deep: half a voxel off costs a layer, spread thinly along every seam; the surface distance is the fairer number there.

Two fixes found on the way: a static prop's skeleton is one root bone a quarter of its height, and the build sizes
its voxel from the bones (extent / 90), so every static deconstruct built 8x finer than meant (the cart: 58 M voxels,
over 2 minutes); a static prop now gets `settings.detail` = its size / 90 (cart build 184 s -> 1 s). And the
`parts` skeleton could hang a left part off its own right twin (a cycle once mirrored, replay failed): side parts
now hang only from their own side or the centre, bones are written parents first, and a mirrored shape whose bone
has no other side is written as two plain ops.

**Speed.** Scans only ask in or out, so every shape has a fast inside test (`prepFast(...).inn`: a rotation matrix and
squares, no hypot/pow; lofts from the section table with early outs), checked against the SDF on 200k points; this
alone took the turtle from 20 s to 12 s (refinement 17.8 s to 2.5 s under the profiler). Fitting and split searches run
in **worker threads** (`core/deconstruct-worker.js`, grids in SharedArrayBuffers, one job per message, a big region's cut
search shared out by axis) and give exactly the same ops as one thread (tested). Auto: up to 4 workers for models over
15k inside voxels, fewer when free memory is low; `workers: 0` turns them off. `detail high` on the turtle: 58 s to 36 s.
The refinement itself is still one thread (each shape is tuned against the others in turn).

Measured (res 80, defaults, workers auto): turtle STL 0.928 / 1.1 mm in 8 s (20 s before), goblin GLB 0.903 / 5.0 mm
in 3 s, demo car 0.918 in 8 s (37 mm mean: open window sheets; 16% of its faces are interior), Character_01 FBX 0.897
/ 6.4 mm in 3 s, 28 mm chicken STL (1 M tris, mirror IoU 0.83 so not symmetric) 0.855 / 9.7 mm in 13 s (40 s before),
Gimlet flat-pack STL 0.903 / 3.5 mm as 76 plates in 2 s, textured horse GLB (its 23-bone rig, mid-stride so not
symmetric) 0.884 / 15 mm in 5 s, or with `detail high` 0.911 / 12 mm, 80 shapes, in 30 s (ears, muzzle and tail read).
Embedded glTF textures need a `self.URL` in Node (GLTFLoader makes blob URLs): set when the loaders load. Known gaps: the mirror plane is x = 0 only (a model whose length runs along x, like the Gimlet, is not found
symmetric: pass yaw 90), some angled plate strips are missed, an STL's front is guessed as -Y, residue shapes can
leave shallow ridges on a smooth surface, and the split is sensitive to res (the test figure scores 0.89 at res 56,
0.95 at 64). `RF_DC_DEBUG=1` prints stage timings. `npm test -- --only=deconstruct`
runs its tests (a figure GLB round trip with symmetry, surface distance, budget, target, presets and workers; thin
antennae as fine details; a millimetre plates STL; a crate of wobbly planks as boards; a sphere mesh for the surface
measure), about 35 s. `RF_DC_JOBS=1` logs each fit/split job's time.

## Small fixes from the dinosaur builds (Dec 7)

The builders of the 85 STOMPING GROUND models (`gearfall/dino`) logged these with the feedback tool; each has a test in
`npm test -- --only=fixes`.

- **Whole-frame loops at 4 decimals.** `loop lengths are whole frames` failed 0.3333 / 0.3667 s (10 / 11 frames at
  30 fps) and then suggested the same value. A duration within the 4-decimal rounding of a whole frame now passes
  (`wholeFrames` in `core/contract.js`), and the suggestion is a value that passes.
- **Seam angles on normalised quaternions.** mech_audit compared a quat with itself as 0.5-1 deg when keys at 6
  decimals were a little under unit length and springs kept the products down a leg chain (`angDeg`, mech-audit.js).
- **Team material on the visible surface.** The contract's `materials` share (`minArea`) leaves out downward faces lying
  on the ground (a slab's underside) and surface buried inside another closed part (a signal plate around a thicker
  core shows only its rim). Triangles near another part are sampled (jittered, a fixed seed per triangle) by ray parity;
  merged parts piece by piece. The line says how much was not counted. `meta.materials` still has every face's area.
- **`tri-reserve` (warn, cost 0).** `maxTris` is shared out only after `groupTris` reservations (and directly meshed
  groups), with at least 200 per other group, so reservations near `maxTris` push the flesh past it and lowering
  `maxTris` changes nothing. When the flesh ends over `maxTris` the build says so with the sums and a scaled-down
  `groupTris` fix.
- **Say where.** `N vertices had no weight` gives each vertex's position, the bone it fell back to and its biggest heat
  weight (under `minWeight`), with a `weight_edit` to paste. `dropped N loose fragments` gives each fragment's centre,
  size, vertex count and nearest bone (and names the thin-sheet-over-a-ground-cut trap). `meta.contract.fails` (meta.json,
  GLB extras) keeps the measured detail (`"nothing under the ground ...: work -0.0159 at t=1.13 ('claw.L')"`); the
  ground line names the lowest part.
- **render focus `{at: 'jaw'}`.** A bare bone, shape or part name in `at` is its centre (a bone's mid). A bare bone name
  where an op wants a point says to write `jaw.head` / `jaw@0.5` (it threw a TypeError).
- **mech_audit `ground.clips`.** `{swim: false}` skips a clip, `{dig: {tol: 0.05}}` gives it its own tolerance, and
  the contract's `ground.clips` counts too (an amphibian's swim clip no longer costs 6 points). `mech.audit.groundSkipped`
  lists them.
- **`add_clip springs`.** `false` bakes the clip with no secondary motion; `'moved'` simulates only the spring bones the
  clip moves (keyed, or carried by a bone that moves), so an overlay roar keying the upper body bakes no tail channels
  from spring gravity. On a clip another op made: `add_clip {name, onto: name, springs}`.

None of these change a GLB that built before, except `meta.contract.fails` of a doc that fails its contract (it now
carries the detail) and a doc whose team-material line changes verdict.

## Builder asks from the dinosaur builds (Dec 7)

- **`add_solid {kind:'torus', tubeSegments}`**: points round the tube cross-section, apart from `segments` (the ring
  gets `segments` x 1.5, the tube `segments` unless `tubeSegments` is given). A 2 cm water ripple ring at 20 segments
  was 1200 triangles; with `tubeSegments: 6` it is 360 and keeps its round 30-gon. `edit_solid set:{tubeSegments}` too.
- **`settings {settle: true | y}`**: after meshing, the whole mesh moves up or down so its lowest bind point sits exactly
  on the ground (y = 0, or the contract's `ground.y`; a number = that height). The voxel grid puts the lowest point a
  few mm off the authored floor, and moving the model moves it non-linearly (+3 mm moved it +4.8 mm on Deinosuchus),
  so per-model offsets were trial and error. Only the mesh moves: bones, clips and sockets stay, and each part's shapes
  move with it, so the bake, the normal map, the paint template and fur still sample the surface where it now is. It
  corrects meshing error, not modelling: a shift over 2 voxels (at least 2 cm) is refused with a `settle` info. The
  build says how far it moved (`notes`, `built.settle`). Default off, so existing GLBs are unchanged.
- **`mark {join}`** and the mark cost notes (see `mark` above). add_lods now says a mark stays at full detail as
  "mark_x: a mark (an open patch on 'body', which simplifies as usual)"; "not watertight" read as if the body had
  stopped simplifying (it never did: only the mark part is kept whole).

## Kid preview in the viewer (Dec 7)

*Kid preview* under the viewer's Advanced tools (or `?kid=0..1` in the URL) shows the loaded model as a youngster without building anything:
the whole model at 60%, `head` x[1.45, 1.45, 1.25], eye bones a further 1.15x, ground-contact leaf bones (toes, paws:
leaves in the lowest 15% of the model, not tail / jaw / wing / finger) x[1.3, 1, 1.3] so they stay flat on the floor,
and the first tail bone 0.85x. The lower jaw (a `jaw` / `mandible` child of `head`) grows less than the head,
[1.25, 1.1, 1.25] (as long as the snout, not as deep), and its hinge stays near the adult's place (1.05x its drop below
the head's pivot instead of 1.45x); the neck bone holding the head grows 1.15x. Without that, a jaw made as its own
solid (dn_adalatherium) hung below the neck as a step. Each factor is against the adult; a bone gets it divided by its
nearest scaled ancestor's. The slider goes from the adult (0) to the full recipe (1); the camera stays put, so the
size change shows against the grid. A line under the slider names the bones it scaled. It is a runtime kid recipe: what a game can do per unit with the adult GLB (bone scales only; clips that animate
rotation and root position keep playing). Edit turns it off (picks are in doc coordinates). Headless check:
`window.__rf.kid()` returns the amount, the model scale and each scaled bone. Code: `web/view.js` (`KID`,
`findKidBones`, `applyKid`).

## Finding a model by name in the viewer (Dec 10)

*Find* above the Doc list filters it as you type. Every word must appear in the name, in any order (`mbt 2076` finds
`mm_mbt_2076`; `_ - .` count as spaces). Best matches come first (the exact name, then names starting with it, then names
where each word starts a part of the name, then anywhere), newest first within each. The counter says `32 of 1390`.
Enter opens the top match, Esc clears the box, ↓ moves to the list, and `/` anywhere outside a text field jumps to the
box. While a search is on, the model on show stays at the top of the list above a `── N matches ──` line, so the list
never names a model that is not loaded. Code: `web/docsearch.js`. Since the viewer redo the list also holds the GLB files in `out/` (see The viewer).

## Ultra low poly: faceted flesh, ring hulls, crowd export (Dec 10)

About 300-800 triangles per model, animated, for crowds of thousands. This is promoted from 16 crowd agents
built around Rig Forge in a separate project.

**Why a separate path.** SDF flesh can't get there: below about 4k triangles thin parts tear or vanish. So a low-poly
model is made of exact convex hulls, each riding one bone rigidly. Every vertex has weight 1 on one bone, which lets a
crowd shader skin it as `p' = rotate(q, p) + t`. A hull of V points has exactly 2V - 4 triangles, so every count is
known before the build. `guide {topic:'lowpoly'}` is the agent-facing version of this section. Code: `core/facet.js`.

**15 ready-made bases.** `new_model {type:'lowpoly_horse'}` starts from a finished one: `lowpoly_` + person,
cyclist, motorbike, car, van, bus, horse, bison, wildebeest, cow, deer, sheep, dog, elephant or pigeon (250-740
triangles, with clips and turn poses). See **docs/BASES.md**.

### Faceted flesh: `settings {style:'faceted', budget: 600}`

Every flesh add-shape becomes the convex hull of rings sampled from its own surface (rays from the axis to the shape's
own field), rigid on its bone. That covers capsule, cone, cylinder, sphere, ellipsoid, box and loft, which includes the
starter body of `new_skeleton {flesh:true}`.

- **No voxels and no heat weights.** A faceted build takes 5-50 ms, and a full check with a walk 75-180 ms.
- **One facet length for the whole model.** It is solved by bisection, so the model fits the budget minus the
  authored solids. `settings.facet: 0.08` fixes the length instead, which keeps one look across a set of models.
  - Each part's sides and rings follow its size.
  - Heads get facets 0.75x as long, up to 9 sides x 4 rings.
  - Big round parts stop at 10 x 5.
  - Specks become octahedra (8 tris).
  - Limbs keep 4-8 sides and 2-5 rings.
- **What the build does to each part, as the flow agents did by hand:**
  - limb ends are pushed half a radius past their joints, so a bend never opens a gap;
  - rings are widened to the circle's area (a hexagon is 83% of its circle), but clamped to the shape's own lowest
    point, so feet don't sink;
  - an odd ring on the centre line puts a vertex at the front, so it stays symmetric;
  - a `.R` shape whose `.L` twin mirrors it reuses the twin's points, reflected exactly.
- **Shapes over several bones are cut per bone.** This covers `bones: [...]`, or a loft with no bone. Neighbouring
  pieces share a ring, and the pieces are named `<id>/<bone>`.
- **Naming.** A part is named by its shape id, or `<id>_hull` when the id is also a bone's name (`chest`, `head`).
  `allow_overlap` accepts these names in a faceted doc.
- **Per shape:** `facet {sides, rings, over}` sets its own detail, and `facet: false` leaves it out.
- **Nothing is lost silently:**
  - subtract and shell shapes are left out (`facet-skipped`);
  - blend shapes have no faceted form (`facet-morphs`);
  - a hull fills in a shape with a waist or a hole (`facet-concave`);
  - paint colours whole faces, decided by each face's centre, and paint that holds no face centre is reported
    (`paint-lost`).

Measured, starter bodies at budget 600:

| model | tris | parts | check |
|---|---|---|---|
| humanoid | 554 | 23 | score 100 with a procedural walk |
| quadruped | 594 | 28 | score 100 with `gait_clip trot` |

The starter bodies keep their look: the trunk is the three ellipsoids they are made of, and the quadruped template
sits 1.3 cm under the ground and dips 3.8 cm in its walk, exactly as the smooth model does.

### Ring hulls: `add_solid {kind:'hull', along | from+to, sections, sides, phase, front}`

This writes faceted parts by hand as rings instead of point lists:
`{kind:'hull', along:'upperLeg.L', sections:[[-0.1, 0.09], [1.1, 0.066]], sides:6, mirror:true}` is the flow agents'
`limb()`, 20 tris riding `upperLeg.L`.

- **Sections** are the loft's `[t, rx, rz?, power?, ox?, oz?]`:
  - `t` may run past 0..1, to overlap a joint;
  - radius 0 gives one point (a crown, a muzzle tip);
  - 4 sides, phase 0.125 and power 100 make a `rx x rz` rectangle (a shoe).
- **The axis** is a bone (`along`, which is also the default `bone`) or `from`/`to`. Use joint refs with offsets for a
  torso of horizontal rings up a vertical axis.
- **`sides`** is one number, or one per ring (a head: `[6, 8, 8, 8, 1]`). **`points`** mix in anything else.
- **Following the rig.** Rings re-flow on `move_joint`. `mirror` reflects the finished points, so even a 5-sided ring
  is an exact mirror image. `edit_solid` sets `sections`, `sides` and `along`, and `translate` turns `along` into
  `from`/`to` refs with the offset, so the part stays on its bone.
- A ring that ends up inside the hull is reported (`hull-dropped`: asked for N corners, got M).

### Budget, joint overlaps, crowd export

- **`settings.budget`**, in any style, gives check a `lowpoly` table: budget, tris, triangles left, and every part's
  triangles biggest first (with the shape, sides and rings it came from). Over budget is the warning
  `lowpoly-budget`. A contract's `budget: {tris}` makes it a pass/fail line.
- **`settings.overlapNeighbours`** is on by default with style faceted. It allows a part's bone to overlap its nearest
  ancestor that carries geometry, and the next one up when their parts already overlap at rest (an upper arm through a
  small shoulder part into the chest). `check.mech.autoOverlaps` lists the pairs. On the ring-hull person it replaces
  every `allow_overlap` its flow original declared. Pairs further apart still need `allow_overlap`: limb roots under
  a belly, a trot's overreaching paws.
- **`settings {single: true, tint: {coat: 1, ears: 2}}`**, or `export_glb {single, tint}`, gives one file
  for instanced crowds.
  - Every skinned part becomes ONE mesh: a `base` primitive lit by vertex colour, plus a `glow` one for emissive
    parts. Parts with blend shapes stay separate. A `style: 'real'` person keeps a primitive per garment, hair and eyes,
    because `web/people.js` draws each differently.
  - A `_TINT` vertex attribute is mapped from material names: 0 keeps the colour, 1-4 are channels a shader recolours
    per instance. Unknown names are reported (`crowd.unusedTint`). `tint` without `single` tags every part's mesh.
  - With `vertices: 'flat'`, the faceted person exports as 23 meshes and 146 KB as is, or as 1 primitive and 35 KB.
    The joined mesh plays every clip vertex for vertex like the per-part file (three.js).

### Detail levels: `add_lods {levels: ['hull_mid', 'hull_far']}`

A simplifier has nothing to collapse on a 600-triangle model of 12-60-triangle hulls, and `minTris` keeps each such
part whole, so ratio levels hardly change a faceted model. Hull levels swap each part for a cheaper hull of its own
corners instead. Built into `add_lods`. Code: `core/hulllod.js`.

1. **Units.** Every part riding one bone at weight 1 is cut into pieces: each solid of a part merged per bone, and
   each run of triangles joined through shared corners (two eyeballs in one `eyes` part are two units).
2. **Drop.** Units whose box diagonal is under `drop` of the model's largest side leave the level (3% mid, 9% far).
   Glowing units and `add_lods keep` names stay. Name-based keeps (eyes, lamps) don't apply here, because an eye is
   one pixel at 24 px. Check lists every dropped part (`lod-dropped`).
3. **Merge.** Alike units on one bone merge, biggest first, while the joint hull is at most `merge` times their
   summed volumes (1.15 mid, 1.5 far). That joins a head and its muzzle but not two horns.
   - Mid needs the same colour and material, so windows stay windows.
   - Far needs the same `settings.tint` channel in any shade. Untinted units (glass, tyres, eyes) merge only with
     their own colour, and glow merges only with glow.
4. **Hull.** Each unit becomes the hull of k of its own corners, with k from `points` by size: mid 10/7/5, far
   6/5/4, for units over 25%, over 8% and under 8% of the model.
   - Corners are picked greedily: each next one is the corner farthest outside the hull so far.
   - Up to two extra corners are added while one further out than half the unit's thinnest side is still missing, so
     a box keeps its 8 corners and a wheel stays round.
   - A unit with at most k + 2 corners stays exact.
5. **Grow and shade.** The hull grows back toward the unit's volume, at most 1.5x. It never grows thin shells, and
   never grows past the unit's own box, so a wheel doesn't sink into the road. Shading is smooth per unit, because
   flat few-point hulls look like crumpled paper.
6. **Kept as they are:** skinned parts, parts with blend shapes, and concave units. A concave unit is one whose hull
   is over 1.25x its volume, such as a torus or a CSG cut-out.

Measured on the 16 flow agents:

| level | vertices kept | triangles | worst deviation |
|---|---|---|---|
| mid | 10-17.5% | 196-894 | 21-186 mm |
| far | 6-14% | 138-572 | 33-310 mm |

Flipped faces are at most 3.2%, and each doc takes about 150 ms. The flow tool's own levels kept 6-16% and 5-12% of
the vertices. For the bone-texture crowd shader, vertices are the cost.

**Greedy picking against farthest-point sampling.** Greedy picking alone ties the flow tool's sampling. The extra
corners are what help. On the 7 docs compared:
- the car's far body is a box (worst deviation 158 mm instead of 323);
- far-level flips fell from up to 4.2% to at most 3%;
- far levels grew by 2-34 triangles.

**Screen coverage.** A hull level takes over at its own screen share (`at`): mid at 0.075 and far at 0.022, the flow
viewer's 80 px and 24 px of a 1080 px screen. Below about 3 px (0.003) the model is culled, so a crowd's far end
stays.

**Files.** The `_LOD<n>.glb` files follow `single` / `tint`: the dog's are one mesh each, 237 and 126 vertices,
49 KB and 41 KB, and they trot on the ground in three.js. The viewer's LOD picker previews hull levels on a faceted
doc.

**Tuning one level:** `{kind: 'hull', like: 'far', drop, merge (false | ratio), match ('colour' | 'channel'),
points: [big, mid, small], grow, shade ('smooth' | 'flat'), at}`. Hull, ratio and game levels can be mixed in one
list.

### Examples, tests

Both examples are written at the op level, with no hand-placed point lists. Their clips are the flow agents' baked
planted-feet gaits (`add_clip` keys from `gen/biped.mjs` and `gen/quad.mjs`).

| example | built from | tris | check | contract |
|---|---|---|---|---|
| `examples/lowpoly_person` | the flow pedestrian rewritten as 23 ring hulls on joint refs, plus two box eyes | 532 | score 100 | 6/6 (walk, run, budget) |
| `examples/lowpoly_dog` | the flow dog's skeleton, its body as 30 plain flesh shapes (capsules, ellipsoids, spheres) made faceted; exported single + tinted, 56 KB | 598 | score 100 | 6/6 |

`node tools/test.mjs --only=lowpoly` runs in about 11 s. It covers:
- ring counts and errors, exact mirrors, re-flow and `edit_solid`;
- faceted budgets, rigidity, symmetry, the ground clamp, per-bone cuts, paint, and skipped shapes and morphs;
- budget warnings and `overlapNeighbours`;
- both examples;
- single and tint playback in three.js;
- hull levels:
  - counts and vertex shares, rigidity, and every vertex inside its bone's LOD0 box;
  - deviation, drops and the check report, coverage;
  - the merge rules (shade, tint channel, glass), concave and skinned parts, and pieces;
  - tuning and validation;
  - the dog's single-mesh LOD files trotting in three.js;
- every `models/fa_*` doc still an exact convex hull per part (2V - 4), rigid, and passing its contract, with hull
  levels inside the flow tool's vertex shares. The fa docs are not in this repo (the test skips them when absent) and may change, so it prints their
  counts and scores instead of pinning them.

**Not yet** (the handoff's ranked list):
- `export_vat` bone textures;
- a planted-feet gait op (`gait_clip` bends two joints per quadruped leg and its toes dip; the procedural walk crouches
  as the stride grows);
- `add_lean` turn poses;
- baked jiggle;
- the wheel-turn contract bug.

## Self-test runs (Dec 13)

A loop that improves Rig Forge from real builds: a fresh AI builds a brief with the MCP tools, `tools/selftest.mjs`
measures the round (calls, errors, undos, tool time, check score and warnings, contract fails, the builder's `feedback`
notes), the faults are fixed with a test each, and the same brief is built again and compared. Steps, rules and the
builder prompt: [docs/SELFTEST.md](docs/SELFTEST.md). In Claude Code: `/rig-brief test <idea>`.

```sh
node tools/selftest.mjs history      # past runs, and causes that came back after a fix
```

`close` refuses a run until every `fixed` issue names its test, where a builder AI now hears of it, and what text was
rewritten. Records are kept in `selftest/` (not in git).

**Lessons at startup:** `mcp/learned.json` holds one line per thing an AI would not guess. The MCP server's startup
instructions name the newest three, `guide {}` lists the newest 12, and `guide {ops:[...]}` repeats those about the ops
asked for (`mcp/learned.js`; the lite profile shows only lessons marked `lite` or `both`).

## Seven gaps the dragon pack found (Dec 27)

Fifty dragons built in Rig Forge needed the same scripts again and again. Each of these is now in the tool. Tests:
`node tools/test.mjs --only=dragons7` (`tools/seven.test.mjs`).

- **`add_creature_head {kind, parent | bone, as, size, front, color, ...}`**. The skull and snout are flesh in group `skull`,
  the jaw in group `jaw_flesh` on bone `jaw` (hinge at the back of the lip line, kind `mouth`). The jaw takes the skull's own
  underside, so a closed mouth has no gap. Eyes: `eye.L` turns to look; `lid.L` 118 and `lidlow.L` 62 degrees meet across it.
  The reply has these as ready keys. `bone` replaces a template's starter head; `as: 'h2'` puts `h2_` before every name.
- **`copy_body {from, as, move, turn, scale, parent, delay, clips, recolor}`** bakes the copied motion into every clip, so IK
  and procedural clips come out the same. A shape is copied when at least half of its bones are. The mesh detail is held at
  what the model had, and is finer for a smaller copy.
- **Joint kinds** (`core/jointkinds.js`) allow a jaw or lid to overlap its parent bone and what is fixed to that, nothing else.
- **`clip-sinks`** is quiet for a doc with a contract (which measures the ground itself), for effects, for destruction clips and
  for a model that does not stand on the floor. Meant to go under: `contract {ground: {bind: false, clips: {dive: false}}}`.
- **`export_glb {scale}`** scales the finished document (vertices, bones, keys, sockets, colliders); the saved doc stays as it is.
  A doc with destruction or building data is refused, because its chunk facts are in metres.
- **`textureFormat: 'jpeg'`** writes 4:4:4 baseline JPEG (quality 88) with the empty atlas space filled from its neighbours. An
  atlas with alpha stays PNG.
- **`pace`** in the export reply follows the soles while they are down. A walk whose feet skate by themselves gets no number.

## Realistic heads (Dec 31)

The nine cartoon heads are a ball with a snout. `style: 'real'` builds one the way a skull is built. Tests:
`node tools/test.mjs --only=realhead` (`tools/realhead.test.mjs`).

- **A kind is a table** (`REAL_HEADS` in `core/realhead.js`): rows of half width, crown, lip line and squareness along the skull, rows for the
  jaw, and where the eye, nostril, mouth corner and teeth sit, all as shares of the head's length. Bone round the eye, brow, cheekbone,
  jaw muscle, lids, lips, gums, palate and tongue follow from it. `mix` blends two tables row by row, so any two kinds give a third.
- **Six are short and deep** (dragon, brute, beaked, maned, armoured, finned), seven long (wyvern, crocodile, lizard, trex, viper, celestial,
  abyss). `short` in a table, or `snout: {length}`, shortens the muzzle and leaves the skull; `size` stays the whole length.
- **What a kind can carry**: `leaves` (blades of hide in rows round the skull, or a mane), `browfin`, `chin`, `beard` (locks on bones), `beak`,
  `tusks`, `frill` and `crest` (`add_membrane` on rays of their own), `folds`, horns with growth rings, folding viper fangs. `frills` scales the blades and webs.
- **Both sides are one side**: a place on the skin is found once and mirrored. Finding it again for the right side went wrong, because
  the left one had been carved by then (a nostril came loose, always the right one).
- **It writes these settings** where the doc has none: `groupDetail`, `groupTris`, `groupTexels` (a group's share of the texture: eyes 4 times sharper),
  `groupBones` (which bones a flesh group may follow: the snout never the jaw), `aoSplit` (an open mouth without the shade of the shut one), `unfold` and `mergeByMaterial`.
- **Its face moves.** `face_clip {mood, into}` plays a mood, `add_expressions` makes the muscles (`core/faces.js`). Tests: `--only=faces`.
  A muscle is a set of pulls on the finished surface, along a curve or at a point, with ridges where the skin bunches up. No shape is edited, so nothing
  tears, and each normal is turned by the slope of the same field. The upper lip slides off the gum and leaves teeth and palate where they are; plates and
  thorns ride the skin at their root as stiff pieces. The two sides of the face share the middle, so both at once do not pull it twice. Targets are
  stored sparse (only the vertices that move) and the op sets `vertices: 'weld'`. `beaked` has no lip to lift, `abyss` no brows.
- **Tubes** gained `colors` (root to tip, each shading into the next) and `stretchy` (skin meant to stretch between bones: judged by the clips, as a web is).

## Wings and fins (Dec 30)

Three stress-test dragons showed there was no good way to make a web: a tube with a wide outline drifts off its rays, changes colour in
hard zigzags and has no veins or worn edge. Tests: `node tools/test.mjs --only=membrane` (`tools/membrane.test.mjs`).

- **`add_membrane {name, rays, ...}`** (`core/membrane.js`). `rays` is a pattern (`'finger*_1.L'`: each match runs down its only children)
  or a list of first bones, bone lists, or `{bones, points, rod: false}` for an edge sewn to the body. The web is one two-sided sheet;
  a vertex takes the weights its two rays have at that height, blended straight across. The rods use the same rule.
- **Its picture** (colour with alpha, a normal map, a glow map) is painted at export from the web's rest shape, in every
  `settings.textures` mode, outside the baked atlas and the paint template. A mirrored pair shares one. Worn leather is alpha-masked;
  `opacity` under 1 is blended. An atlas saved as JPEG leaves it PNG.
- **`veins: 'glass'`** paints leaded panes, each one colour: `panes: {size, long, accents, amount}`. With `opacity` under 1 and `through: 1`
  a wing is a stained-glass window.
- **Bones** that carry only a rod no longer take skin from the body beside them (no `bone-outside`).
- **`check`** leaves webs out of the one-bone flex test and measures them in the clips instead (`web-stretch`, past 2.6x).
- **Detail levels** build the web again on fewer steps, with a smaller picture.
- **`web/webs.js`** (three.js): light from behind shines through, by `through`, and shadows follow the frayed edge.

## Bodies in the air and in space (Dec 31)

A keyed clip also keys, by accident, how the whole body turns and travels. With nothing to push against, that is not free to choose. Tests: `node tools/test.mjs --only=airborne`
(`tools/airborne.test.mjs`; one of them against a sum done by hand).

- **`airborne_clip {clip, gravity, from, to, spin, drift, pushes, land, travel, mass, as}`** (`core/airborne.js`) keeps every pose and replaces the motion of the root bones. The body is
  weighed (volume x material density, webs by area; `mass` multiplies bones), its angular momentum stays what it was, and its centre of mass goes straight or along a parabola.
  So a tuck spins faster, a cat rights itself by twisting, a swung tail turns the trunk, and a jump is as high as its time in the air says.
- **`from`, `to`**: only that window flies. A jump and a loop arrive in the pose they have at the end: the one steady spin that brings them there is solved for.
- **`pushes`**: thrusters at a socket, or plain `{spin, drift}`. The GLB's scene extras hold `pushes: {clip: [{t, dur, node, dir, speed}]}`, so a game can draw the puffs.
- **Limits**: the result is ordinary keys, so blending two such clips in an engine is not physics any more. Not for procedural walks or layered clips. Springs are not weighed.
- **`add_membrane pleats`**: a closing web gathers in folds instead of shrinking like rubber (a blend shape `pleat_<name>`, keyed from the distance between its rays). `veins: 'foil'` is crumpled metal foil.
- `check` hints `hang-time` (a jump that hangs or snaps back, with the op that settles it) and `web-shrinks`.

## Ropes and chains (Jan 1)

A row of spring bones is held at its root only: on a chained animal the far end strayed 4 to 8 m from the collar and hung 3 m under the floor. Tests: `node tools/test.mjs --only=ropes`
(`tools/ropes.test.mjs`; a catenary and a pendulum against their formulas).

- **`add_rope {name, from, to, length | slack, look, radius, width, count, colors, material, bend, load, hang, floor, friction, drag, avoid, mirror}`** (`core/ropes.js`) ties a line to a bone,
  a socket or a fixed point at each end. Every clip, made before or after, gets its motion: it sags, drags on the floor with friction, slides over the body and goes tight.
- **`look`**: `rope` (one skinned cord), `chain` (a real link on each bone) or `none` (bones only, for parts of your own).
- **A free end**: leave out `to`. `load` weighs it down; `hang` adds a last bone as long as the thing on it (keys, a lamp, a flail head).
- **The body**: a capsule per bone, as thick as the flesh it carries when the op runs, so run it after the flesh. `avoid` narrows it down or turns it off.
- It is ordinary bone rotation in the GLB. Pieces keep their exact length; a clip that pulls the ends too far apart leaves a gap, and `check` says `rope-short` with the length it needs.
- **Limits**: the rope does not pull the body (stop the animal yourself when its leash is out), does not touch other ropes or itself, and two blended clips blend its bones, not its physics.
- `check` hint `hand-rope`: springs named like a rope.

## Skin one sees into (Dec 31)

See-through flesh was `opacity` on a material: an empty bag whose far side shows through and flickers. Tests: `node tools/test.mjs --only=insides` (`tools/insides.test.mjs`).

- **`add_insides {material, depth, skeleton, veins, organs}`** (`core/insides.js`) lays a skeleton (vertebrae under the back, ribs under the skin, limb bones), branching veins
  and the organs you name inside the finished body, measured from its real surface, and paints them into the baked skin: sharp just under it, blurred and faded with depth.
  The skin stays opaque, so nothing needs sorting and every engine shows it.
- **Light from inside**: an organ with `glow` shines through the flesh, takes on its colour on the way (`flesh`), and has the ribs dark in front of it. `light` also hangs real lamps
  on the bones (KHR_lights_punctual), so the creature lights the room it is in.
- **`glow_clip {clip, level, waves}`** sends waves of light along the body in step with a clip, by each organ's `phase`. It plays in three.js: `glowLook(gltf).update(clip, seconds)`
  from `web/glow.js`, which also keeps lamps from burning the creature's own legs white (`near`), and has `pulse()` for a wave at any moment. Other engines show a steady glow.
- **`render {dark: true}`** is a black room: only what shines by itself and a faint outline. The studio light drowns a glow.
- **Limits**: baked exports only; painted as seen from straight in front of each spot, so the bones do not shift as the camera moves; no skull is drawn.
- `check` hints `see-through-flesh`, with the op that replaces it, and `glow-clip` when the light belongs to a clip that is not there.

## Clouds (Dec 31)

A cloud was a heap of see-through balls. Tests: `node tools/test.mjs --only=clouds` (`tools/clouds.test.mjs`).

- **`add_cloud {name, style, ...}`** (`core/clouds.js`): a heap with a flat base (`at` + `size`) or a trail along `points` with a `radius` list, on one bone or along
  several (`bones`, weighted like a tube), so a cloud mane streams with `add_spring`. Styles `cumulus`, `storm`, `wisp`, `mist`; `color`, `shade`, `opacity`, `glow`, `lump`, `puffs`.
- **What any engine shows**: soft puffs with one painted picture (four puffs marched through noise, lit from above; clouds of one look share it), shaded as one round body.
  Cumulus and storm also have an opaque inside, `<name>_core`, so the far side never shows through; their puffs lie on it, facing out. It looks painted, not photographed.
- **What three.js can show**: the balls travel in the GLB (node extras `cloud`), and `web/clouds.js` draws them as volume: `cloudVolume(renderer, gltf, {sun})`, then
  `clouds.render(scene, camera, seconds)`. Bodies sink in, light fades inside, the sun's shadows fall on it, `storm` darkens it, `lamps` are lightning. The grain follows the bones.
  A slice of the volume holds 90 balls; past that it warns in the console and leaves some out.
- **Detail levels** keep fewer puffs. `check` hints `hand-cloud` at a cloud made of balls, with the op that replaces it.

## Feathered wings (Dec 31)

A feathered wing was three flat panels, or hundreds of blades placed by hand (the angel of the stress test had 286). Tests:
`node tools/test.mjs --only=plumage` (`tools/plumage.test.mjs`).

- **`add_feathered_wing {name, style, ...}`** (`core/plumage.js`) makes three arm bones from `on`, `at` and `span`, or dresses the ones a template or
  `bones` gives (a template's flat panels go). Primaries, secondaries, tertials, a thumb, and rows of coverts above and below are one two-sided,
  alpha-masked mesh of about 6,000 triangles a wing.
- **Feathers find their own place.** Eleven fan bones a side carry them. Each points between "back along the body" and "along the hand", by its own share
  (`bone.fan`, `solveFans`, called last in `core/rig.js solveConstraints`). Bend the wrist and the fan closes. Any clip that turns `wing_1..3` gets it, and the GLB
  holds the solved rotations, so it plays in every engine. A fan bone's own keys are a trim on top.
- **Its picture**: sixteen feathers side by side with colour, alpha, a normal map and, with `glow`, a glow map. Painted at export in every textures mode; a mirrored pair shares it.
  `COLOR_0` holds each feather's own shade, the shadow under the row above, and `wash`.
- **`trail`**: `'back'` for a flying animal, `'down'` for an upright body, chosen from the skeleton.
- **`wing_clip {kind, into, ...}`** turns only the arm bones, with a little give at the feather tips. `flap` bends the wrist on the way up and takes its time from the size.
- **Not there yet:** a single feather does not bend along its length during a beat; it keeps its curve.

## Skin that changes over a body (Dec 30)

`scaly` has one tile at one size everywhere, and a repeated texture shows its repeat. A real hide changes from place to place.
Tests: `node tools/test.mjs --only=skinmap` (`tools/skin.test.mjs`).

- **`add_skin {name, kind, size, zones, ...}`** (`core/skinmap.js`) makes a material. `kind` is an animal (dragon, crocodile, snake, lizard, fish,
  elephant, frog, cattle) or one kind all over; `zones` lie over it in order. It turns on `settings.textures: 'bake'`.
- **Zones** come from the skeleton: back and belly from the way each bone runs away from the nose, joints from shared weights, head, neck,
  limbs, feet and tail from bone names, the snout from the nose, eyes from eye shapes. Also a bone pattern or `{at, radius}`.
- **Every scale is placed by itself**, in rows that grow over the surface along the body, each as large as its own spot asks. A scale has one
  kind, one size and one colour, so borders run between scales and markings follow them. One left alone joins its neighbours. The
  detail levels use the same scales. At most 140,000; past that all are made larger.
- **A zone's `metal`** (0 to 1) gilds its scales and leaves the gaps between them dull.
- **The colour and the normal map** ask the same function which scale is on top, so they line up. Hair, creases and pores are per texel.
- **`check`**: `skin-unused`, `skin-unbaked`, `skin-fine` (scales the texture cannot draw), `skin-zone` (a zone that covers nothing). The export reply's
  `bake.skin` counts the scales.

## Roadmap (from the Nov 2026 library survey)

- **Rig imported meshes:** a `import_mesh` op (glTF/OBJ) with heat weights already works on any mesh. Add SkinTokens/TokenRig
  (MIT, ONNX export exists) as a learned skeleton + weights option.
- **Blender bridge:** headless `bpy` 5.1 needs Python 3.13 (this machine has 3.14). Use it for Rigify, FBX export and retopology.
- **Retopology:** AutoRemesher 1.1 CLI (MIT) for quad meshes; TRELLIS.2 (MIT) image→mesh as an import source.
- **Textures:** done in-house (see "Materials, UVs and baked textures"); xatlas would still give lower-distortion
  charts if a hand-painted workflow needs them. **Retargeting:** done (see "Retargeting").
