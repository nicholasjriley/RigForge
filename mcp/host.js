// Rig Forge MCP worker: everything that imports core/ lives here, in a child process of mcp/server.js.
// server.js (the stdio front) kills and re-forks this worker when core/, mcp/ or server.js change, so the MCP tools
// always run the code on disk. (ES modules can't be unloaded: before this, a session's tools ran the code they
// started with until the whole session restarted.)
// Talks to the front over IPC: {id, kind:'list'|'call', name?, args?} -> {id, result} | {id, error}.
import fs from 'node:fs';
import path from 'node:path';
import { openDoc, listDocs, docListing, spliceOps, ROOT, MODELS, HOME } from '../core/forge.js';
import { LOGS } from '../core/paths.js';
import { compactResult } from '../core/gestures/index.js';
import { opDocs, fitDocs, OPS, COLORS } from '../core/ops.js';
import { TEMPLATES } from '../core/skeleton.js';
import { render, listRenders, sheetGrid, sheetTimes, previewTextureSize, codeGen } from '../core/render.js';
import { romFor, briefReport } from '../core/check.js';
import { inspect } from '../core/inspect.js';
import { importClips } from '../core/retarget.js';
import { sidecar } from '../core/colliders.js';
import { paceNote } from '../core/pace.js';
import { closestName } from '../core/math.js';
import { importTexture } from '../core/textures.js';
import { writeTemplate, writeColoring, importPaint, adjustPaint } from '../core/template.js';
import { writePapercraft } from '../core/papercraft.js';
import { startServer } from '../server.js';
import { asciiViews } from '../core/ascii.js';
import { deconstructDoc } from '../core/deconstruct.js';
import { addPart, partCatalog, PARTS_SUMMARY } from './parts.js';
import { saveBase } from './bases.js';
import { kitCatalog } from './kitdocs.js';
import { learnedBlock, learnedForOps } from './learned.js';
import { warnAdvice, undoWorthy, builtinWord, expandKindEdits } from './lite.js';
import { listBases, findBase, freeBaseName, baseWord, yourBase, RESERVED } from './bases.js';
import { LITE, LITE_TOOLS, EXPORT_MIN_SCORE, EXPORT_BLOCKERS, liteGuide, normalizeOps, topProblems, nextHint, outline, examples, scaffold, unanimated, ranked, usefulFix, fixBoneNames } from './lite.js';
import { LOWPOLY_GUIDE } from '../core/facet.js';
import { GESTURES } from '../core/gestures/index.js';
import { newDefaults, newDefaultsOver, showBody } from '../core/defaults.js';

// ---------- viewer: always our own (so renders use THIS code and THIS models folder) ----------
// Prefer the port the previous worker had (the front passes it), else RF_PORT / 8480, else any free port.
// Never reuse a viewer someone else runs: it may serve another models folder or older code.
const PREF = Number(process.env.RF_VIEWER_PORT || process.env.RF_PORT || 8480);
let viewerP = null, viewerPort = null;
function ensureViewer() {
  viewerP ||= (async () => {
    for (const p of [PREF, 0]) {
      try {
        const srv = await startServer(p, { quiet: true });
        viewerPort = srv.address().port;
        process.send?.({ kind: 'port', port: viewerPort });
        return viewerPort;
      } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    }
  })();
  return viewerP;
}
const viewerUrl = (doc) => (viewerPort ? `http://localhost:${viewerPort}/?doc=${doc}` : undefined);

const GUIDE = `RIG FORGE — build rigged, animated, game-ready GLB characters/props by appending JSON ops.

WORKFLOW
1. apply_ops {doc, ops:[{op:'new_skeleton', template:'humanoid'|'quadruped', params:{...}}]}  — skeleton FIRST.
   Or start from a finished starting model: new_model {doc, type} (dozens of animals, characters, props and vehicles;
   guide {topic:'bases'} lists them). Look there before building a common thing from nothing.
   A PERSON is add_person (one op: body, face, hands, clothes, hair, clips), see PEOPLE.
2. Block out flesh around bones: flesh_bone (tapered capsules: limbs, fingers; NOT necks or tails, see NECKS AND
   TAILS), add_shape (ellipsoid torso, sphere head...).
   Shapes in the same group smooth-blend into ONE watertight mesh. Use group:'eyes' etc. for separate meshes.
   Use joint refs ("chest.mid", "head@0.4", {at:"hand.R.tail", offset:[0,0,0.1]}) so flesh follows the bones.
3. Hard-surface props: add_solid + boolean, attach rigidly with bone:'hand.R'.
4. render {doc} to SEE it (4 views). MANY POSES IN ONE CALL: render {doc, clips:['walk','fly'], frames:4} (or times:[...]
   seconds, views:['right','front']) returns one tiled contact sheet (at most 6 across); fast:true skips the texture bake of a baked
   doc; every image carries the doc hash it shows and render {doc, list:true} marks stale ones. mode:'weights' shows skinning, mode:'bones' + labels:true shows the rig,
   clip:'walk', t:0.3 shows a pose, flex:'lowerArm.L' bends one bone to inspect deformation.
   Camera: view:'top'|'under'|'left'|... (one picture; views:1 is implied), pitch, zoom, focus:['claw.L'] / 'shape-id' / {at, radius}
   to frame one region; quad:'axes' = front/right/top/under in the 4-view. cut:true is a section view: with focus {at} the plane goes
   through that point; with a part or bone focus just in front of it; with no focus through the model's middle.
   inspect {doc} measures instead of guessing from pictures: parts (where each mesh/bone's skin is, bbox + size),
   probe {at} (nearest surface, thickness there vs the voxel size, which shapes/bones own it),
   gap {a, b} (surface-to-surface distance between two shapes/bones, and whether their blend will web them).
5. check {doc} — score, problems, per-bone flex test, clip test, weight leaks. Read the numbers:
   - flex: each bone bent/twisted to a REALISTIC angle for its role (spine 30, shoulder 25, arms 70, legs 60...).
     stretch = 95th-percentile elongation of the skin that deforms (>2.2x = warn, >1.8x = info);
     squash = compression on the inside of the bend (normal for linear-blend skinning; only extreme is reported).
     near = where it happens (bind pose) + which bones own that skin.
   - clip-stretch: the same measure over every clip that ships in the GLB.
   - weight-leak: a bone dragging skin where neither its flesh nor its parent's/child's is.
   - A problem's fix op was SIMULATED before it was offered: 'predicted' is the stretch after applying it. Apply it as is.
     If the message says no weight edit helps, it is geometry (joint placement / flesh shape), not weights.
   - Read the info lines too: beaded-chain = a neck or tail built as a string of balls, segmented-curve = a horn, blade or
     hoop built of straight pieces; each comes with the op that fixes it. ring-turned (a warning at no cost to the score) =
     a tyre, rim or chain link facing the wrong way: a score of 100 does not mean every part is turned right, so look too.
6. procedural_clip (idle/walk/run/wave/trot/wag; bipeds and quadrupeds keep their feet planted). gesture {kind} FIRST for anything with a name: ${Object.keys(GESTURES).length} finished
   motions and effects fitted to this rig by role (acting: nod/wave/shrug/tip_hat/talk...; magic: hover/orbit/spin; goblin fidgets; mech:
   strut_flex/piston_pump/gear_spin...; ground: footprints/shoe_squash/dust_puff/mud_splat...; fluids: drip/boil/
   leak/sweat/tears...; organic: breathe/jiggle/blink/slither...; air: smoke/flame/steam/sparks/confetti...).
   into:'walk' layers it onto a clip, base:'walk' + name makes a new one, amount/speed/seed vary it. Effects (air,
   fluids: puffs, drops) are solids in the GLB: detail:'game' (written for you on new ops) keeps them cheap, 'full' is
   for close renders; check says effects-heavy when they outweigh the model. Also written for you: particles (most
   puffs/drops alive per emitter: fewer = fewer bones) and rest ('hidden': the parts show only while a clip that plays
   the effect runs; to play it in another clip, gesture it again with into:'<clip>'). start / stop (seconds) time what
   appears, e.g. steam only while a lid is open: {kind:'steam', into:'boil', start:1.15, stop:1.75}; on a motion
   (tail_swish, nod) they place it in that window; a pour fits its tip, pour and tip back inside it. Fire breath or a
   nozzle flame: {kind:'flame', dir:'forward'} (from the mouth); a cup's wisps: {kind:'steam', mode:'mist'}.
   guide {ops:['gesture']} lists every kind in a line; guide {ops:['gesture.drip']} one kind.
   When no kind fits: beat_clip (say what each bone does and when: rotate / move / by / scale / reach a point on
   another bone and hold on / carry / back / wiggle; base:'walk' layers it on a loop; rig-forge solves the curves,
   contacts and IK), or add_clip for raw keyframes.
7. export_glb {doc} -> skinned glTF binary with vertex colours + baked animations.
Fix mistakes with undo, edit_shape, edit_solid (set fields / translate), move_joint, or set_ops: {at: i, ops:[...]}
changes one earlier step (get_doc {what:'ops'} shows i), without at it rewrites the script (state is a pure replay). mirror:true results list both sides (id + mirrorId).

NECKS, TAILS, TENTACLES: one capsule per bone, plainly unioned, swells at every joint and reads as a string of balls.
Starter bodies (new_skeleton flesh:true, new_model) and species birds are already smooth: settings.smoothChains meshes
each such chain as one curve, while the per-bone shapes stay editable. For a chain you flesh yourself (flesh_bone) set
it too: {op:'settings', smoothChains:true} (check: beaded-chain). new_skeleton smooth:false keeps the pieces (a
segmented scorpion tail). For a shaped neck or tail (thick root, crop, flat paddle) write ONE loft bent through the
joints and remove_shape the pieces:
  {op:'add_shape', id:'tail', kind:'loft', from:'tail_1.head', via:['tail_2.head','tail_3.head'], to:'tail_3.tail',
   bones:['tail_1','tail_2','tail_3'], sections:[[0,0.06,0.06],[1,0.02,0.02]], rounding:0.007, blend:0.03}
Low poly, or hard (a horn, tusk, claw, hose, a finger, a segment-free tail): ONE add_solid kind 'tube', never a cone or
cylinder per piece: {op:'add_solid', name:'tail', kind:'tube', points:['tail_1.head','tail_2.head','tail_3.head','tail_3.tail'],
radii:[0.05,0.04,0.025,0], bones:['tail_1','tail_2','tail_3'], tipColor:'#333333'}. With bones it bends as one skin; with bone it is rigid.
CURVED BLADES, STRAPS, RIMS, CAPES: the same tube with a profile, never a hull or box per stretch (they notch at each bend).
  scythe: {op:'add_solid', name:'blade', kind:'tube', profile:'blade', points:[[0,0.84,0],[0,0.88,0.2],[0,0.86,0.4],[0,0.76,0.58],[0,0.6,0.72]],
   radii:[[0.009,0.08],[0.009,0.075],[0.009,0.06],[0.009,0.04],0], front:'-y', color:'#787f8d', edgeColor:'#cfe4ee', bone:'root'}
'blade': the path is the back, the edge lies one width toward front, radii [half the thickness, width]. 'sword': both edges
sharp, the path down the middle. 'strap': flat, lying on the path; a list of fronts, one per point, turns it with the body
under it. closed:true joins the ends (a shield rim). An outline of your own [[side,front],...], or one per point, makes the
rest: a crest, a cape (sideColors: a lining). radii 0 at both ends = a crescent.
sections = [t along the way, half-width, half-height, ...]; for a level neck or tail give front:[0,1,0], so the third
number is its height. (Not under style 'faceted', where a loft becomes one hull.) add_chain makes the bones in one op;
settings.chainRings (default 2) keeps bends smooth. inspect {what:'neck'} measures a bird's neck and beak.
A loft ends in a FLAT cap: end a neck loft INSIDE the head and taper its last section (about 0.05 of the body height),
or the cap's top corner pokes out behind the head as a sharp horn. A new quadruped starter already does (neckTaper:true);
keep the taper if you edit its flesh:neck sections or move the neck steeper.

CREATURES: start from the closest template, with flesh:true for a ready starter body and ik:true for walking legs:
  new_skeleton {template:'arthropod', params:{style:'crab'|'spider'|'insect'|'scorpion'|'centipede', ...}, flesh:true, ik:true}
  then gait_clip {pattern:'wave'|'tripod'} (planted feet) or procedural_clip scuttle (FK). A WHOLE BIRD from a species
  card: new_skeleton {template:'bird', species:{name, D: 2.0, kind:'songbird'|'big'|'waterfowl'|'wader'|'raptor',
  wing:{openSpan: 3.0}, colors:{...}, marks:[...], clips:{gait:{kind:'hop'}, fly:{style:'bound'}}}} makes body, wings
  (open span independent of the folded wing), tail, feet, idle / gait / fly / peck clips with planted feet, and a
  contract with its measured moves (guide {topic:'kit', module:'bird'}). Other templates: bird
  (procedural flap), serpent (slither), fish (swim), tentacled (undulate); humanoid/quadruped take wings (span, m) and
  tailBones for angels, dragons, lizardfolk. Every style param can be overridden (legPairs, claws, eyestalks, antennae,
  feeders, tail, wings...). Template bones carry roles (antenna, leg_root, wing_1, fin...) so check bends them
  realistically; add_bone takes role too. Edit the starter body like any other shapes (flesh:<bone>, body, eye.L...).
  Tiny parts go to a 'fine' group with its own voxel: settings.groupDetail {fine: 0.002} (any group can have one).

PEOPLE: any human (worker, soldier, child, grandmother, shopper, a hero's body) is ONE op, add_person, never a figure
built from ellipsoids or lofts: those come out as toys or as uncanny. new_model {doc, type:'person'} writes one to start
from. {style:'natural'|'real'|'stylised'|'lowpoly', age, sex, height, weight, muscle, ancestry, seed} makes a real body and face
(anatomy from measured human data), then hair, beard, top / bottom or dress, over, shoes, hat, glasses and their colours
dress it. What you leave out is picked by seed, so a crowd is one doc per seed. features {'nose-scale-vert': 0.5} has 153
face and body sliders. It brings the humanoid skeleton with fingers, eyes and jaw, clips idle + walk (do not add them),
and blend shapes blink.L/R, jawOpen, smile, frown, browsUp, browsDown, squint, surprised, mouthO, mouthE: use them in
add_clip {morphs} and render {morphs}. gesture (nod, wave, talk, facepalm...), hand_clip, template_sockets and add_ik work
as on any humanoid. To change the person, run add_person again with other params (edit_shape does not reach it). Gear
goes on as solids or includes on its bones: helmet, armour, tool belt, backpack, badge. Use new_skeleton humanoid for
what is NOT human or a monster below: robots, animals on two legs, toys.
MOST LIFELIKE: style:'real' (30k tris) is a natural person groomed for close-ups, with skin pores, freckles:0..1, stubble
(beard:'stubble'), drawn-in brows, hair strands, woven cloth and stitched hems. Pick it when people should look like people
(drama, a serious or deadpan game, faces filling the screen); 'stylised' is the animated-film look, 'lowpoly' the crowd. render
shows it. A three.js game needs two files for it, web/people.js and web/people.jpg (export_glb replies with their path): copy
both and run const look = await peopleLook(gltf) once per loaded GLB. Other engines show the same person in plain colours.
Leave settings.textures at 'vertex' for it. single:true and rig:'static' keep the look (garments, hair and eyes stay apart). One such face near the camera costs little; far away, look.setHair(0).
STRIKING LOOKS (heroic, glamorous, imposing; grown-ups only, 18 and up): build 'hero' (V of shoulders and waist)|'strongman'|'athlete'|
'film_star'|'statuesque' (full figured)|'elegant' (tall, slender), with buildStrength 0..1.5 (1 = the look, 0.5 = a hint). Any build
goes with any sex, skin, style and species. Size is the smaller half of it. The rest is a face ('chiselled'|'soft'|'striking'|
'rugged'|'noble'|'elfin', or a mix such as {soft:0.5, noble:0.5}; each has its own brows and lids and rests in a hint of a smile; expression and features change it), makeup 0..1, a stance for idle ('ease'|'power'|'contrapposto'|'hand_on_hip'|'hands_on_hips'), the
walk (a build brings its own; way 'bold'|'swagger'|'strut'|'poised') and clothes that follow the figure: dress 'sheath'|'mermaid', top
'bodysuit', shoes 'heels', hair 'glamour'|'slick', fit 0..1. Always dressed. Vary them: one body twice is dull. (check's flex warning on a long or narrow skirt is its 60 degree leg test: leave it.) A graceful alien with
a human face: species 'starborn'. For the widest builds, natural and real show muscle best; lowpoly shows only the outline.
SOFT MOVEMENT (jiggle physics) is OFF unless you ask for it: add_person {soft: true} (natural, 0.5), soft: 0..1, or by region
soft: {hair: 0.7, belly: 0.4, clothes: 0.5} (hair, chest, belly, seat, limbs, clothes, parts = tails, ears, trunks; all). Only turn
it on when the user wants it, and say how to turn it off. It is baked into every clip and plays anywhere; {live: true} puts settings in
the GLB instead, for a strength slider in three.js (web/soft.js, off until strength is set). Body regions are for ages 18 and
up; hair and clothes are for everyone. Off adds no bones and no data.
HOW PEOPLE MOVE: clips ['idle','walk','run','stroll','turn'] picks the built-in ones; way sets the manner (easy, child, brisk,
spring, narrow, gentle, stout, smooth, heavy, prowl, stiff, waddle; bold, swagger, strut, poised; picked from age, build and species when left out). Tails,
ears, trunks, wings, tentacles, snakes and hems move by themselves. info gives each walk's ground speed: move the model
that fast and the feet do not slide. Hands hang half curled in every clip that leaves them alone; do not key fingers for that.
A gesture on a person starts from standing at ease and shapes its raised hand itself (point points, fist_shake is a fist).
To HOLD something: hand_clip {into:'walk', pose:'grip', radius:0.015, hands:['hand.R']} (half the handle's thickness) closes
the fingers until they touch it and moves socket grip.R there; then include the prop with socket:'grip.R' (its handle along
+Y, its origin at the grip). Once per clip that carries it.
FORMAL and UNIFORM: over 'tailcoat'|'dinner_jacket'|'frock_coat'|'tunic', waistcoat '#colour', dress 'evening'|'maid', gloves
'#colour' (longGloves), hat 'top_hat'|'bowler'|'peaked_cap'|'toque'|'pillbox', and trims, a list of details laid on the
finished clothes: bow_tie, tie, cravat, buttons, double_buttons, epaulettes, aiguillette, medals, pocket_square, sash,
pearls, brooch, name_badge, cuff_rings, apron. Never model these by hand. White tie: {over:'tailcoat', waistcoat:'#f4f2ea',
trims:['bow_tie','buttons']}. Chef: {hat:'toque', trims:['double_buttons','apron']}.
ALIEN GUESTS, beast folk in clothes: add_person {species} keeps the human body, hands, clothes, clips and skeleton and
swaps the rest: elephantine, cephalopod, avian, stone, moth, four_armed, scaled, fungal, starborn; accent is its second colour.
Mouth and brow blend shapes are for human faces (and four_armed, starborn).
FANTASY MONSTERS (humanoid): one op each, add_person {species:'ogre', style:'lowpoly', seed}. goblin hobgoblin bugbear orc
ogre troll cyclops kobold lizardfolk gnoll minotaur werewolf ratfolk deep_one satyr dark_elf vampire hag gorgon zombie
ghoul mummy skeleton lich wraith banshee demon imp gargoyle stone_golem flesh_golem. Each sets its own build, clothes and
colours; skin, accent, height, weight, muscle, top, bottom, dress override them. Do not model these from capsules or from a
base. Tails, wings, snakes and hems have bones of their own (info lists them); horns and tails are one skin each; hands have
separate fingers and a thumb to curl round a handle (index1..3, middle, ring, little, thumb: .L .R; stone_golem has fists). Weapons and armour: solids on hand.R, chest...

HUMANOID and QUADRUPED starters (new_skeleton flesh:true gives body 2): shaped torso, a face or muzzle, hands or paws,
flat feet, and the clips idle + walk (quadruped also trot) already made: do not add them again. Shape ids: humanoid
chest, belly, pelvis, belt, head, chin, nose, mouth, ear.*, eye.*, iris.*, brow.*, hair, finger1..4.*, thumb.*,
flesh:<bone>; quadruped chest, belly, rump, head, muzzle, jaw, nose, ear.*, eye.*, paw.*, patch_* (light markings),
flesh:<bone>. Make it yours: edit_shape {color}, remove_shape hair / belt / patch_*; torso and limbs are lofts, so resize
them by their sections. fingers:true gives jointed hands. body:1 is the old plain body (the ready bases stand on it).
A quadruped walk / trot / run keeps its paws planted (procedural_clip planted:true, written for you); check says
feet-slide when a walk skates or travels backwards, with the fix.
QUADRUPED CROUCH / SQUAT / POUNCE WIND-UP with paws planted: the planted procedural clips solve the legs themselves and
assume nothing between hips and shoulders turns, so spine or root keys layered on them (add_clip onto, beat_clip base)
drag and sink the paws. Recipe: add_ik on all four legs (front chain ['upperArm.L','lowerArm.L'], hind chain
['upperLeg.L','lowerLeg.L','foot.L'], orient:'bind', mirror:true: each gets a world target that stays where it stands);
remake the procedural clips with ik:false (they keep their own planted solve); then the crouch as its own clip with IK
on: beat_clip {name:'crouch', duration:1.6, beats:[{bone:'hips', move:[0,-0.06,0.02], at:[0.1,0.6]}, {bone:'chest',
rotate:[8,0,0], at:[0.1,0.6]}, {bone:'hips', back:true, at:[1,1.5]}, {bone:'chest', back:true, at:[1,1.5]}]} (or add_clip
with root / moves keys): the paws hold on their targets while the body sinks. render {clip, t} the low point to see it.

BLEND SHAPES (morph targets): add_morph {name, edits:[{ids:'jaw', translate:[0,-0.03,0], rotate?, scale?, set?},
{add:{...shape}}], mirror?} defines an expression or body change as edits to shapes; each vertex rides along with the
shapes that moved and settles on the edited surface (same mesh, standard glTF morph target, names in targetNames).
Key weights in add_clip morphs {jawOpen:[[0,0],[0.2,1]]}; procedural idle/walk/run blink by themselves when a 'blink'
(or blink.L + blink.R) morph exists. Preview with render morphs {jawOpen:1}. Eyelids: give the base mesh lid shapes and
MOVE them in the morph (a shape added only in the morph can push nearby skin out, not slide skin over an eye).
See examples/goblin (blink.L/R, jawOpen, fat, a talk clip).

RETARGETING: import_clips {doc, from:'walk.fbx'|'mocap.bvh'|'anim.glb'|'otherDoc', clips?, inPlace?, map?} puts animation
from another skeleton onto this one. Bones are matched by meaning (Mixamo, VRM/VRoid, Unreal, Blender/Rigify, Biped,
Character Creator, rig-forge names, fingers included); each target bone is turned to point where its source bone
points, so T-pose vs A-pose, proportions, cm vs m and facing are handled. The report lists the mapping; fix misses
with map {sourceBone: targetBone}. The result is a normal clip (quaternion keys) you can render, check, export.

SECONDARY MOTION: add_spring {bones:['tail_*'], stiffness:0.5, tipStiffness:0.3, damping:0.25, gravity:0.1} makes
bones lag, overshoot and settle as the body moves (tails, antennae, ears, ponytails, tentacle tips, fins, wing tips,
a belly bone). Each tip springs toward where the animation puts it, bones keep their length, a chain whips. It is
simulated over every clip (looping clips loop seamlessly) and baked into the GLB, so it plays in any engine.
stiffness 0 floppy .. 1 stiff; damping 0.1 wobbly .. 1 no overshoot; limit = max swing degrees. new_skeleton
springs:true adds sensible ones per template; settings.springs:false bakes without them; remove_spring undoes.
Per clip: add_clip springs:false (none) or 'moved' (only the chains that clip moves).
ROPES, CHAINS, REINS, LEASHES, CABLES, A LAMP ON A CORD: never springs (the far end drifts off its tie and through the floor).
add_rope {name:'chain', look:'chain', from:'wall_ring', to:{bone:'neck', at:[x,y,z]}, length:3, radius:0.015} holds BOTH ends,
sags, drags on the floor, slides over the body and snaps tight in every clip; no to = a free end (load, and hang:0.3 makes a
last bone for the thing on it: keys, a lamp, a flail head). look:'none' = bones to hang your own links on. It never stretches: check
rope-short says when a clip pulls too far. Run it after the flesh.

WIDE / FAT BODIES (dwarves, ogres, barrels): put limb root joints AT the body's surface, not inside it — e.g. set
humanoid shoulderWidth so upperArm.head x ≈ the torso's half-width there (or move_joint shoulder.L tail outward,
mirror:true). Weights: settings.ownership (default 3) keeps torso skin on torso bones; settings.reach (default 3.5)
caps how far a limb's weight spreads, in multiples of its flesh radius — lower it if a limb still drags the belly.

SMALL PARTS (antennae, feeders, fingers, claws): the voxel is the largest model extent / 90 (a 70 cm crab: 7.8 mm),
so flesh under ~0.55 voxel radius breaks up (check: too-thin). Blend is in metres (flesh_bone default 0.03): parts
closer than their blend web together; give small neighbours blend ~ their radius (inspect gap tells you).
Thin RIGID parts (blades, fins, panels, plates) are smooth solids (add_solid box / extrude / hull with round) or
add_shape mesh:'solid' lofts, not voxel flesh: no voxel is fine enough to keep them cheap, and settings.groupTrisHard
stops coarsening such a group before it breaks it (tri-cap then says so).

MATERIALS + TEXTURES: color says what colour; material says what it is made of. material: steel | iron | brushed |
chrome | gold | metal | rust | paint | plastic | gloss | ceramic | rubber | matte | skin | cloth | leather | fur | wood |
stone | bone | chitin | glow (emits its own colour) on add_shape / flesh_bone / add_solid, with overrides metal, rough
(0..1), emissive (a colour or 'self'), glow (strength; above 1 the GLB clamps each channel and the hue washes to white
unless settings {glowStrength:true}: the hue in emissiveFactor, the strength in KHR_materials_emissive_strength; the
tools write glowStrength:true on every new settings op, check glow-washed names a doc without it). assign_material {color:'iron', material:'brushed'} or
{ids:['plate_*','flesh:leg*']} sets many at once (its color SELECTS parts by colour; to recolour use edit_solid /
edit_shape set:{color}); add_material {name, base, metal, rough, emissive, glow} defines your
own; a paint-mode shape with a material paints the surface type too (a metal band, a glowing panel).
settings.textures: 'vertex' (default: vertex colours + one glTF material per surface type, as submeshes), 'uv' (the
same + a UV atlas for painting textures yourself), 'bake' (UV atlas + baked base colour, metal/rough + ambient
occlusion, emissive: ONE material that works in engines that ignore vertex colours; settings textureSize, ao).
export_glb reports the materials, atlas and bake it wrote.
IMAGE TEXTURES: import_texture {name, from: picture path, crop: [x,y,w,h]} turns a swatch of any picture (an old
catalog page, a photo) into a seamless tile; add_material {name, base, texture: name, textureScale: metres per tile}
projects it on every surface of that material (no UVs needed). Default mode 'detail' recolours it with the shape's
colour (sepia fur print -> brown fur); textureMode 'color' uses the image's colours. Needs settings.textures 'bake'.
settings.groupTris {group: tris} reserves triangles for a small group that matters (a face). It comes off maxTris, so
the other groups get less: raise maxTris by as much to keep their share.
Smaller files: export_glb {textureFormat:'jpeg'} (or settings) writes baked textures at a third to a fifth of the size.
Another size: export_glb {scale: 2.5} scales the finished model (bones, clips, sockets, colliders); never put a scale on
the root bone or rescale a whole doc by hand. The export reply gives each walk's real speed in metres a second.

A CREATURE'S HEAD: add_creature_head {kind:'dragon'|'lizard'|'crocodile'|'trex'|'dog'|'cat'|'bear'|'frog'|'horse',
parent:'neck', color} is skull, snout, a mouth that opens, tongue, teeth, eyes, lids, ears and horns in one op, on any neck;
bone:'head' replaces a template's starter head. The reply carries keys for open_mouth and blink: paste them into add_clip.
A REALISTIC one (a hero dragon, a monster): the same op with style:'real' and settings {textures:'bake', textureSize:4096}. Do not default
to a long snout: pick the skull first. Short and deep: dragon (heavy brow, cheek blades, swept horns), brute (flat bulldog face, tusks,
ram horns), beaked (hooked beak, sail crest), maned (lion muzzle, mane, beard, antlers), armoured (blunt box, faceted plates), finned
(fine, whiskers, webbed fans). Long: wyvern, crocodile, lizard, trex, viper (folding fangs), celestial, abyss (no eyes, needles).
Then make it its own: mix:{kind:'trex', amount:0.4}, snout:{length:0.7}, horns, hornSize, frills:1.4, beard, spikes, seed, color,
jawColor, iris. front:[0,-0.3,1] tips the nose down: right for an upright neck. The neck: ONE loft in the reply's material, its end
radius the reply's neckRadius. The keys of the reply also have sleepy, glare and look.
ITS FACE: face_clip {mood:'snarl'} makes a clip, face_clip {mood:'fury', into:'roar'} lays the mood on a clip you have. Do this for every
realistic head: a roar without a snarl looks like a yawn. Moods: snarl, fury, frown, glare, sneer (side:'R'), disgust, grin, smug, worried, sad,
afraid, surprised, pain, sleepy; amount:0..1.5, at, in, hold, out, loop:true, set:{brow_down:0.4, lid:0.5}. The lips lift off the teeth, the
nose wrinkles, brows, lids, jaw and frill move together. add_expressions {strength, only} sets how far the skin goes, or fewer shapes.
A second head: another one with as:'h2', or copy_body {from:'neck', as:'h2', move} for neck and head with their clips.
A FEATHERED WING (bird, griffin, angel, feathered dragon): add_feathered_wing {name:'wing.L', style:'eagle', on:'chest', at:[0.12,1.1,0.1],
span:1.6, mirror:true}, then wing_clip {kind:'flap'}, also glide, rest, fold, unfold, display. Never flat panels or feathers placed one by one.
It makes the arm bones (or dresses wing_1..3 of a template), the arm and every feather in one mesh. at = the shoulder, just inside the skin;
span = shoulder to tip. The feathers fan and fold by themselves: in clips of your own turn only wing_1, wing_2, wing_3. Styles: eagle, falcon,
swan, owl, angel (upright bodies: the feathers hang down), swift. Its own look: colors:['#c8201c','#f0b51e','#1c56b8'] shoulder to tip, or by row;
bars, tips, edge, eyes (peacock), wash, iridescence, glow, ragged, long, tipLong, finger. Big animal: dense:1.6. Standing: wing_clip {kind:'rest', into:'idle'}.
THE SKIN OF A WING, FIN OR FRILL: add_membrane {name:'wing.L', rays:'finger*_1.L', veins:'bat', colors:['#5b2a20','#9c4a30'],
opacity:[1,0.85], fray:0.3, mirror:true}. Never a hull, a wide tube or thin flesh. rays are bone chains in order across the web
(each match runs down its own chain, so give a finger or fin ray two bones); it makes the web and a tapered rod on every ray,
weighted alike, so they fold together. Sewn to the body: end rays with {bones:['chest'], points:[on the flank...]}. Rays that are
flesh already: rods:false. Looks: veins fin|bat|insect|glass, edge scallop|points|straight|round, bands, spots, rim, tears, glow, iridescence.
Stained glass: veins:'glass', panes:{size:0.17, long:2, accents:['#c01f35']}, veinColor:'#1b1712', veinStrength:1, opacity:0.85, through:1.
Gold foil, a solar sail, a rescue blanket: veins:'foil', metal:0.55, rough:0.3. A wing, fan, umbrella or sail that CLOSES: pleats:2, and model it open:
the web gathers in folds as its rays come together, in every clip, by itself (without them it shrinks like rubber: check says web-shrinks).
Its picture is its own in every textures mode. The same name again replaces it. three.js: web/webs.js lets light shine through.
CLOUD, MIST, SMOKE, STEAM that belongs to the model: add_cloud, never a heap of see-through balls. A bank to stand or lie on: {name:'bank',
at:[0,0,0], size:[3,1.2,2.2], on:'root'}. A trail that bends (a cloud mane, a comet's tail, breath): {name:'mane', style:'wisp',
points:['m_1.head','m_1.tail','m_2.tail','m_3.tail'], radius:[0.1,0.2,0.02], bones:['m_1','m_2','m_3']}, and add_spring on those bones: it streams.
Styles: cumulus, storm (dark), wisp, mist (ground fog). color = lit side, shade = under side and folds. render and any engine show soft puffs;
three.js web/clouds.js draws it as true volume that a body sinks into, with storm darkness and lightning. Move, scale or hide it by its bone.
SKIN ONE SEES INTO (a cave fish, a glass frog, a jellyfish, a ghost), or a body LIT FROM INSIDE: add_insides, never opacity on the flesh (its far side
shows and flickers, and there is nothing in it). Pale wet skin first (add_skin kind 'bare', rough 0.25), then {material:'hide', depth:0.03,
veins:{size:0.1}, organs:[{name:'gut', points:['chest@0.5','spine_2@0.5'], radius:[0.05,0.08], color:'#46f0cf', glow:1.5, light:3}]}: bones,
ribs, veins and organs show through, sharp near the surface and soft deeper down; ribs stand dark in front of an organ that glows; light is a
real lamp on the body. glow_clip {clip, level, waves:[{t, dur, width, gain}]} runs a wave of light through it in step with a clip (give each organ
phase:[from,to] along the body; three.js: web/glow.js, other engines show it steady). Judge a glow in the dark: render {dark:true, clip, t}.
IN THE AIR OR IN SPACE (a jump, a fall, a dive, a somersault, a cat that rights itself, a thrown axe, an astronaut, a tumbling ship): key only the
POSES with add_clip or beat_clip, then airborne_clip {clip:'leap', gravity:9.81, from:0.35, to:0.95} (from = the last foot leaves, to = the first lands;
in space only {clip}). It weighs the body and works out how the whole of it turns and travels: the arc fits the time in the air, a tuck spins faster, a tail
swung left turns the body right. Never key the turning or the height yourself. spin:[x,y,z] deg/s = how it starts; pushes:[{t, dur, at:'vent.L',
dir:[1,0,0], speed:0.5}] = thrusters, two opposite ones turn it, the pair reversed stops it, and the GLB says when they fire (scene extras pushes). The
reply says how far it turned. Too low or too high? The time in the air sets the height: change that, not the root keys.
A WHOLE BODY AGAIN: copy_body {from:'root', as:'b', move:[1,0,0], turn:30, scale:0.8, delay:0.3, recolor} copies the
bones below from, with flesh, solids, joints, springs, sockets and every clip (a herd, a litter, twins, a second arm).
JAWS AND EYELIDS turn INSIDE the head on purpose: set_joint {bone:'jaw', type:'hinge', axis:'x', min:0, max:60,
kind:'mouth'} (or kind:'lid') stops the clash reports against the head they sit in, and only those: a jaw that goes
through the chest is still reported. add_creature_head sets it for you.
A CLIP THAT SINKS INTO THE FLOOR: check says clip-sinks with how deep and when, and a ready fix op that lifts the body by
just that much. Meant to go under (a swimmer, a burrow)? contract {ground:{bind:false, clips:{dive:false}}}.

PHYSICS COLLIDERS: add_colliders fits a capsule / sphere / box to the skin each bone drives (hitboxes, ragdoll
bodies; rigid parts get boxes, a .L/.R pair comes out as exact mirrors), one box per bone around its props (helmet,
axe: solids on a skinned bone, fixed to that bone's body), and an upright controller capsule (a box for wide/flat
creatures). Masses share the mesh's real enclosed volume at each part's material density (flesh/cloth 1000, wood 700,
metals ~3000 = a machine part; add_material density for your own; density/propDensity override). Options: bones / skip
patterns ("*finger*"), shapes {pattern: capsule|sphere|box|none}, inflate, format omi (Godot) | khr | both. The GLB
carries them as nodes collider_<bone> under each bone (they follow every clip) with OMI_physics_* / KHR_physics_*
extensions; export_glb also writes <out>.colliders.json: bodies, ragdoll joints (hinge/slide limits from set_joint,
cones from the bone roles), and the overlapping pairs a ragdoll must not collide. render mode:'colliders' draws them.

SOCKETS: add_socket {name, at, up, forward, keep?, surface?, out?, rotate?, scale?, mirror?} is a named attach point exported as an
empty node socket_<name> under its bone (Godot: BoneAttachment3D; three.js/Unity: a transform). A prop modelled in
these conventions (+Y up, front +Z, origin at its grip/base) lines up when parented to it: up = where the prop's +Y
points at bind pose, forward = where its +Z faces (keep:'forward' keeps forward exact: a gun barrel along the hand is
forward:'bone', up:'y', keep:'forward'). surface:[0,0,-1] slides the socket out to the skin (back, hips).
template_sockets adds the standard ones the skeleton has bones for (grip.L/R point a held item forward, head_top,
back, hip.L/R, chest_front; saddle, mouth, tail_tip on quadrupeds; top on creatures). Check placement with render
attach:{"grip.R":"sword"} (any other doc) in any clip; mode:'bones' draws socket axes (x red, y green, z blue).
scale lets one hat, scarf or pack fit a whole cast: model it for a head 0.2 m wide, give each head_top scale: its width / 0.2.

RINGS (tyres, rims, hoops, chain links): add_solid torus {center, radius, thickness, facing}. It lies flat until turned, so
say which way it faces: facing:'x' = a tyre on a car or bike that drives toward +Z, 'z' = seen from the front, or the axis
of its hinge or column as [x,y,z]. As a rotation that is [0,0,90] and [90,0,0]; a y turn does nothing: [0,90,0] still lies
flat, and [90,90,0] faces the front like [90,0,0], so a chain written that way never crosses its links.

HARD SURFACE: add_solid box {chamfer: 0.01} or {round: 0.02} bevels all 12 edges; kind 'extrude' {center, rotation,
profile:[[x,y],...], depth, chamfer|round (outline corners), taper} makes plates/brackets/panels; 'revolve' {from, to,
profile:[[radius,height],...]} makes drums/caps/lamps; 'hull' {points, radius?} wraps points (armour across a joint);
any solid takes pattern {count, step:[dx,dy,dz]} (bolt rows, fins) or {count, axis, center} (bolt circles).
add_text {text, center, height, facing} raises block-capital lettering (labels, serials, keys) as its own solid;
with cut:"panel" it is engraved into that solid instead. edit_solid {set:{text}} re-letters it. Solids
with bone are rigid; a load on a control bone + IK targets parented to it lets one handle move both arms.
A hollow shell, its glass and its doors come from ONE hull: copy_solid {from, name, color?, bone?} before cutting it,
or boolean keepTool:true to use a cutter twice. Don't type the points again.
Soft doors (a curtain of reeds or vines, hanging moss, a bead curtain, leaves over a burrow) open with scale keys, not
hinges: one bone per clump at its top, and add_clip scales:{clump_1:[[0,1],[0.8,[1,0.1,1]]]} draws each up into its
root (stagger the clumps; scaleChildren:true on a bone with children). Leave a dark cavity behind it to show.

GARMENTS: model clothes as their own mesh group, not as blobs on the body. kind 'loft' {from, to, sections:[[t, rx,
rz, power?, ox?, oz?],...], folds?} is a tube with a changing cross-section (coat body, skirt, calf, hat crown, shoe,
lapel band; power 3 = a clothed torso). add_shell {group, thickness, lining} hollows the group so far; subtract shapes
AFTER it cut real openings (hem box, cuff cylinders, neck), add shapes after it are trim (fur collar, cuffs). Give the
body shape bones:['hips','spine','chest','upperLeg.L','upperLeg.R'] so the skirt follows the legs, not the arms.
displace {amp, scale} roughens a shape (fur, hair, a cloth rose). add_material {bump:'grain'|'weave'|'ribs'|
'leather', bumpDepth} gives the baked normal map its fine detail; settings textures:'bake' also bakes colour
per texel, so thin paint (brows, piping) stays sharp. FUR: material:'fur' (or add_material {base:'fur'}) gets strands
that follow the body (away from the nose, down the limbs, out along the tail) in the baked colour and normal map plus
a sheen; it needs textures:'bake' and a shape named nose/snout/muzzle/beak so it knows where the face is. Tune with
add_material {furLength, furContrast, furSheen}; fur:false on a material or in settings turns it off. Also baked only:
material:'wood' has grain along the part and 'brushed' fine brushing; 'worn_metal' (rubbed edges, grime, scratches) and
'chipped_paint' (paint chipped to bare steel on its edges) are worn; add_material {wear:0..1, wearUnder} wears any
material. Edge wear needs sharp edges (solids), not smooth skin. material:'plumage' gives overlapping feathers along the body
(larger on bones named wing/tail, smaller on head/neck) and 'scaly' scales, one size all over; add_material {feathers|scales, featherSize}. Keep a shell >= 2 voxels thick (settings.groupDetail).
SKIN THAT CHANGES OVER THE BODY (dragon, reptile, fish, elephant, cow): add_skin {name:'hide', kind:'dragon', on:'hide', size:0.03,
zones:[{where:'belly', color:'#d8c090'}, {where:'neck', on:'back', kind:'plate', size:3}], mottle:{color:'#2c3a22', amount:0.35}},
after the flesh (on:'hide' dresses all but eyes, teeth, horns, claws), or material:'hide' on new shapes. kind is the animal it starts from (crocodile, snake, lizard, fish, elephant, frog, cattle) or one
kind all over. Zones lie over it, in order: where a zone word, a bone pattern or a place; kind plate|scale|pebble|scute|hair|bare; size,
height, length are multiples, wrinkle 0..1 is creases, metal 0..1 gilds the scales. Each scale is placed by itself and takes one colour, so painted markings follow
the scales. size is a scale's width in metres; 2048 px for a whole body. Baked only (it sets that); render shows it.

FACES (not for add_person, which has its own): add_head {lips, rouge, iris, brows, eyeSize, mouthWidth, smile, jaw, cheeks, gaze, ears} replaces the starter
head with an anatomical one (separate glossy eyes, lids, nose with nostrils, lips, painted brows and lashes) in its own
fine group. Shapes are head:nose_tip, head:lid.L, head:lip_upper...: edit_shape restyles, add_morph animates.
new_skeleton humanoid takes neckLength. add_hand {girth: 1.25} thickens fingers for gloves.

WARDROBE AND PROPS AS DOCS: build a garment on the same skeleton template in its own doc, then include {doc:'coat',
as:'coat'} in the wearer: it refits by bone names and scales with height. A prop doc (origin at its handle) goes on
with include {doc:'purse', socket:'grip.L'} or {bone, at, rotation, scale}. Hold poses: add_control a handle on the
body, add_ik the arm to it, include the prop on the handle.

HANDS: new_skeleton humanoid {fingers:true} (with flesh:true) gives two anatomical hands; add_hand {name:'hand.L',
mirror:true} rebuilds a hand, add_hand {name, parent, at, dir, palm, side, size} grows a new one anywhere (a creature
of hands). Fingers are thumb1..3 / index / middle / ring / little (hand.L -> index2.L; claw.R -> claw_index2.R), all
hinges that curl toward the palm with +degrees. hand_clip {name, pose: fist|point|grab|claw|open|wiggle} animates them;
hand_clip {into:'walk', pose:'wiggle'} layers finger motion onto another clip. Each hand is its own fine mesh group.

LODS: add_lods {levels:[0.5, 0.25, 0.1]} makes lower-triangle copies that bend on the same skeleton, play the same
clips and keep blend shapes and sockets. Each level stays within 0.5% of the model's size (x2 per level) of the
full mesh, measured over the surface both ways (no holes, no bridging slivers, no flipped faces; a part that can't
be simplified cleanly stays full), so small hard parts and antennae don't collapse. An add_person person is built again
for each level instead (people:true, written for you): 0.5 / 0.25 / 0.1 really are that few, clothes stay in order. Merged solids are simplified one
solid at a time, and small solids leave the lower levels (drop; eyes, lenses, lamps, glowing parts and keep:[...] never
do). export_glb writes <out>_LOD1.glb... and embeds the
levels with MSFT_lod (embed:'nodes' = sibling meshes in the scene, 'none'); it reports tris and max deviation (mm,
worst bone) per level. render lod:N shows a level. Faceted low-poly models take levels:['hull_mid','hull_far'].
check {lodClash:true} (opt-in, ~0.3-6 s) runs the rigid clash test on every ratio / game level in the same poses as LOD0
and warns lod-clash for pairs that intersect ONLY there (a simplified wheel, brush, spreader, beacon or roof fan through
its housing): level, parts, clip, t, cm^3 and depth; contacts shallower than a quarter of the level's error are counted.

EXPORT SHAPE (settings, for game engines): rig:'skinned'|'rigid'|'static' (rigid = plain meshes under bones); skipClips;
mergeByMaterial (one mesh per bone, one primitive per material: put it on any vehicle or machine of many parts, check says draw-calls; auditPieces, written for you on new ops, keeps overlap and clash tests on the separate pieces); vertices:'weld'|'flat' (flat = 4-5x smaller GLB, drops
normals on flat-shaded parts, so not for code that reads NORMAL); bakeKeep:[materials] stay vertex colour in a baked
export; settle:true (lowest point exactly on the ground); hideScale:1e-4 (a part hidden by scale 0, a step key or rest
'hidden', is written as a 1e-4 speck: no singular matrix for engines that mind, e.g. Godot; bounds and culling unchanged,
check zero-scale says when it applies).

OTHER TOOLS, easy to miss: deconstruct {file} turns a finished mesh (stl/glb/gltf/obj/ply/fbx) into editable ops.
paint_template makes pictures of the model for an image model or a person to paint, import_paint puts the paint on it
(coloring:true = a coloring book page with a print PDF). papercraft {doc} = a paper kit of the model. look {doc} = text
views when you cannot read images. save_base keeps a good body for new_model. info gives the viewer URL (the person has
edit mode, a paint panel and a kid preview there).

BUILDINGS + DESTRUCTION (see README "Parametric buildings and destruction"):
- add_building {style: office|brick|glass|warehouse|shops|tower|house, footprint:[w,d], floors | height, seed}: a facade
  grammar, not a mesh. Size decides CONTENT: round(length / bay) bays, floors from height, so a bigger footprint gets
  more windows/doors/shops, not bigger ones. Every element is low-poly geometry (windows + frames, doors, shopfronts,
  sign bands, awnings, blade signs, balconies, fire escapes, ledges, fins, parapets, gable/sawtooth roofs, AC units,
  water tanks, stair huts, billboards). Handles: floorHeight, groundHeight, bay, ground, windows, window{w,h,sill},
  roof, pitch, parapet, ledges, fins, fronts, balconies, awnings, signs, billboard, fireEscape, roofItems, stairHut, lit,
  damage, setback, colors{wall,trim,glass,frame,accent,roof,interior,door}, detail 0..2, split, maxChunks, loose,
  at:[x,z], yaw (0/90/180/270). Several in one doc = a block (give each a name). Front = +z. The result's roofs lists
  every roof and setback terrace {y, x0, x1, z0, z1} (building-local) for placing things on them.
- It is cut into CHUNK bones (floor bands x column cells on bay lines, <= maxChunks) whose solids merge into one mesh
  each (settings.mergeSolids). Loose roof/sign parts get their own bones. New add_building / add_prop / add_vehicle /
  add_rubble ops get zfight:'recess' (settings.zfightFix): flush trims, glass and panels do not z-fight in a game.
- destruction_clip {mode: explode|collapse|pancake|topple|blowoff|shear, dir:[x,z] | origin:[x,y,z], strength, ...}
  works on ANY doc whose parts ride on bones (not only buildings). Closed-form physics: flight, one bounce, slide,
  settle tilted and half-buried on a rubble mound. Handles: speed lift spread spin jitter gravity bounce friction
  settle delay waveSpeed scatterDelay stagger keep fraction side shearLevel pile pileSpread bury restTilt ground
  toppleTime toppleAngle breakAt seed. destruction_set {dirs:4|8} bakes explode_n/e/s/w, topple_*, collapse, pancake.
  check skips clash tests on these clips (debris passes through debris by design).
- add_lods {levels:['proxy']} (or [0.5, 'proxy']): a box per chunk with the detailed facade BAKED onto it (rays from
  each texel into the same chunk's detail), ~12 tris a chunk, one texture, same bones and clips. proxy:{texels, ...}.
  proxy:{alpha:true} cuts away what the detail doesn't cover (MASK alpha: spindly legs stop being slabs);
  proxy:{shape:'cards'} uses three crossed baked cards per bone instead of a box (legs, masts, trees).
- City kit: add_vehicle {kind: hatch|sedan|van|bus|schoolbus} (clips drive, squish, flip, wreck_n/e/s/w), add_prop
  {kind: lamp|traffic_light|stop_sign|street_sign|hydrant|bench|bin|barrier|bollard|bus_stop|mailbox|cone|planter|
  tree|meter|phone_box} (clip knock), add_rubble {size:[w,d], colors:{accent}}. All take at, yaw, seed.
- export_glb puts the chunks (bone, centre, half extents, level), the building facts and every destruction clip's
  handles in the scene extras and <out>.chunks.json, so a game can run core/destruct.js itself for any blast
  (planDestruction(chunks, params) -> evalChunk(record, t)).

MECHANICAL RIGS (robot arms, mechs, turrets, pistons; see examples/robot_arm, cyber_dog, turret):
- Skeleton by add_bone (or a template). Parts: add_shape/flesh_bone with rigid:true (moves 100% with its bone, one
  part per bone) or add_solid with bone. Soft parts (cables, a muscle core) stay ordinary skinned flesh.
- set_joint per bone: hinge (axis x|y|z|-x..|roll|[x,y,z], min/max deg), slide (metres), ball (limits {x,y,z}), fixed.
  mirror:true mirrors the axis so the SAME value moves both sides symmetrically. Then key hinges/slides in add_clip
  with ONE number: keys:{elbow:[[0,0],[1,90]]}. interp:'ease' = robotic stop-and-go; 'smooth' = no overshoot.
  What keeps turning (fan, wheel, rotor) gets NO min/max: keyed 0 to 1440 on limits 0..360 it stops after one turn.
- A clip that only returns parts to rest ('shut', 'off'): key them at rest (keys:{door:[[0,0],[0.5,0]]}). The tools add
  holdRest:true, so the GLB keeps the clip; without it a clip that never leaves rest is not in the file (check clip-empty).
- add_ik {chain:[root..tip], tip?, orient:'bind'|[0,-1,0]} makes a world target '<name>_target' ('bind' = flat feet; the
  tools add level:true so they also stay flat while the body rolls); move it with
  add_clip positions:{arm_target:[[t,[x,y,z]],...]}. add_aim {chain:['yaw','pitch']} for turrets/heads.
  add_piston {from, fromBone, to, toBone, radius} for rams; stretch:true = ONE bone that aims and scales to span the
  pins (a spring or coil; from/to along one axis at bind). gait_clip {pattern:'trot'|'walk'|'tripod'...} walks IK
  legs (no target = world targets at the feet). ik:false on a clip = plain FK. All of it is baked into the GLB.
- check: clash (rigid parts collide at a joint's min/max; fix = set_joint when gated on the joint that clears it, keeping
  all the travel, when another joint can; parts that meet at the hinge line get move_joint, the pivot moved across the
  part's thickness; else the simulated safe limit), clip-clash (every pair, in
  mech.clipPairs), ik-reach, ik-snap (a solved joint flips > 30 deg in one frame: route the target around), joint-limit (a warn with the op when much of a keyed move is lost).
  render flex:'<bone>' bends a hinge about its own axis to its max (axis:1 = its min).
- mech_audit {root:['hull*'], free?, chains:[['a','b'],...], contacts:[{bone, at, clip (a name, a list of names, or left out for every clip), from?, to?}], ground?}: put one
  in every machine. check then reports parts connected to nothing (floating), overlap at rest that no allow_overlap
  declares (allow_overlap max: cm^3 limit), clips that pop where they chain or loop (clip-seam), planted wheels/feet that
  skid or lift (contact), parts under the ground (below-ground). These are what an independent review otherwise finds.
  A contact with slide:false (height only) may travel only as far as its bone rolls it: a foot carried by a sliding bone
  is reported as dragging, and the fix is a wheel that rolls, a contact on a bone that does not slide, or add_ik to it.
  A numeric slide tolerance over 5 cm that covers a skid over 5 cm is reported too: the tolerance declares the drag away,
  so plant the contact only in the clip window where it stays put (from/to) or give it a wheel. glide:true = a foot that
  slides on purpose (measured as info). {bone:<the spinning wheel>, wheel:true, radius} tests the rim: lowest point on
  the ground, no slip. root:[..., 'ground'] roots props standing on the ground; skinClash:[{rigid, skin, min?}] tests
  rigid parts against skinned flesh. Each allow_overlap comes back measured (mech.allowedOverlaps[k].measured: bind and
  worst cm^3, clip, t: set max from it), and a declared pair with coincident faces warns z-fight (offset one 0.5 mm).
  z-fight-faces: ANY two solids at rest (merged into one bone or not) whose faces coincide, point the same way and differ
  in colour/material flicker in a game: settings {zfightFix:'recess'} moves the smaller face 0.5 mm in at build.
  hidden-mover: a bone whose only geometry stays 95% inside still geometry through a whole clip (a fan in the floor):
  move it out, or settings {internalParts:['bone or part pattern']} if it is internal by design.
- add_track {linkSolid: {width, length?, thickness?, grouser?, color, material}} hangs a pad '<link>_pad' on every link in the same op;
  loopLength (m) or turns (drive turns per circulation) slides the idler pulley until the loop is that long.
- set_joint follow:{bone, ratio} gears one joint to another (telescopes, counter-rotation); interlock:{bone: value} =
  must travel first; period = the travel after which it looks the same, so a wheel or belt loops without a snap-back.
  add_ik axes:'y' = only the target's height counts (suspension); add_clip disable:[names] switches constraints off in
  one clip.
- add_pose names a pose of the rig and add_solid {pose} models a part as it looks THERE (armour that only closes when
  folded). allow_overlap {a, b, why} declares intended overlaps. opacity on a material or solid = glass.
- attach_module {kind:'kiss_lips', at, scale, facing, door} / {kind:'turret_muzzle', at, radius, footprint} adds a whole
  module (bones, parts, clips, contract lines, key-map sidecar) in one op; guide {topic:'kit', module:'modules'}.
- Buildings by hand: kit/building.mjs (plates by basis, windows, awnings, bulbs, doors with a lane, turret, contract).
- Generators: guide {topic:'kit'} lists every shared kit function (kit/*.mjs); check it before writing a helper.
- Iterate fast: check {clips:['split'], fast:true, brief:true} takes seconds where a full vehicle check takes ~40 s
  (the report says partial; run a full check before export). Generators: kit/mech.mjs (doc builder, wheel, clevis,
  ram sized to its swing, louvres, chevrons, lamp, bolts); verify scripts: kit/verify.mjs (openUnit, U.audit()).

ULTRA LOW POLY (~300-800 tris, animated, crowd-ready): settings {style:'faceted', budget:600} turns every flesh shape
into a convex hull rigid on its bone (exact counts, builds in milliseconds); add_solid {kind:'hull', along:'upperLeg.L',
sections:[[t, rx, rz?], ...], sides} writes faceted parts as rings by hand; settings {single:true, tint:{mat:1}} exports
one skinned mesh with a _TINT channel. Ready ones: new_model {type:'lowpoly_person'} (also lowpoly_horse, _car, _dog,
_elephant... 16 in all, animated; guide {topic:'bases'}). guide {topic:'lowpoly'} before building your own.

NOTHING IS LOST SILENTLY: check.geometry lists each flesh group's triangles at full detail -> shipped, volume kept,
separate pieces before/after and shapes that vanished. Problems name the knob: geometry-loss (fix: settings.groupTris
{group: n}), tri-cap (a reserved groupTris not met: fix groupDetail, or settings.groupTrisHard true = a hard cap on each group
that groupTris names, meshed coarser until it fits; a cap on the WHOLE model is contract {budget:{tris}}), paint-miss (a paint shape that touches no surface of its own group: fix edit_shape group),
paint-lost (paint smaller than the simplified triangles: bake, more triangles, or a mark), slivers, name-clash (a part
named like a bone: the GLB renames its mesh node <name>_mesh), hull-dropped (a hull swallowed an authored point),
grain-lost (wood grain and wear need settings {textures:'bake'}), fold-over (simplifying laid a long triangle
back over the mesh, seen as a dark slit: settings {unfold:true}), morph-torn (a morph changes a shape too much and
tears it: give that part a bone instead), morph-weak (the group was simplified so far that a morph moves under half
what its edit asks, e.g. a blink that no longer closes: the fix reserves groupTris), torn-surface (a panel with openings got too few triangles and smears: the fix
reserves more), draw-calls (every part is a draw call: settings {mergeByMaterial:true}; a warning once the model has a contract).

LIGHTS: a lamp or screen that clips switch is add_solid {switchable:true, bone} (drawn dark) plus add_clip
{lights:{<name>:[[0,0],[0.4,1]]}}; a glow colour on its own is always on. A glow that pulses or dims, a colour shift or a
FADE (glass, a ghost, a hologram) is add_clip {materials:{<material>:{emissiveStrength:[[0,1],[0.5,0.2],[1,1]],
emissive:[[0,'#ffaa33'],[1,'#ff2200']], opacity:[[0,1],[1,0]]}}} (strength x the material as built; a fading material
exports in blend mode; give the piece its own add_material). The GLB carries these as KHR_animation_pointer tracks: Babylon,
Godot 4.4+, Blender 4.3+, UnityGLTF and the viewer play them; stock three.js, Unity glTFast and Unreal show the material at
rest, so an on/off that must play everywhere stays a switchable light. Renders give metals a room with windows to
reflect, so chrome, mirrors and brass read; a flat mirror still needs a camera angle that sees a window or the horizon.

SHOW / HIDE PARTS in a clip (a panel that drops away, a muzzle flash, debris, a deployed ramp): add_clip
{visible:{'panel_*':[[0,true],[0.5,false]]}} on rigid solids. It makes the hidden bone itself (vis_<name>, a child of
the part's bone, out of skinning), moves the solids onto it and keys STEP scale (1 / 0), which every engine plays; no
add_bone rest:'hidden' or scales keys by hand. Rest state: hidden if the track starts false, shown if it starts true
(visibleRest overrides). settings {nodeVisibility:true} also writes KHR_node_visibility + a pointer track per clip
(Babylon, Godot 4.5+, UnityGLTF cull the part; others play the scale keys). Flesh cannot be toggled (use a morph).
LAYERS: add_clip {layer:'Mechanical'} (or settings {clipLayers:{Lighting:['lights_*']}} for clips other ops made): one
clip per layer plays at a time, layers play together; the GLB lists them in scene.extras.animationLayers. check
layer-clash: two layers that can play together key the same bone or material channel (a layer clip made with onto
carries its base's tracks: make it without onto). Layers that never run together: settings {layersApart:[['Structural','Mechanical']]}.

MARKS: paint only colours vertices, so on a simplified mesh a thin band vanishes or washes the panel. Three fixes:
settings {paintEdges:true} (or a list of groups: ['body']) cuts each group's mesh along every paint shape's edge
(bands and spots keep their outline in vertex colours; costs the triangles the cuts add); mark {id, on:'body'|group|solid, kind + the region's shape fields,
color, material, mirror} emits the surface under the region as its own raised part mark_<id> with the skin's weights
(geometry: nothing can blend it away; use it for the marks that identify the thing); add_shape {kind:'loft',
rigid:true, mesh:'solid', segments:8} meshes a thin rigid loft (wing panel, tail feather, blade; and soft props: a
cushion, pillow or mattress, or use a smooth solid {smooth:true, round}) straight from its
sections instead of through voxels (exact outline at ~100 triangles; every add shape of that group must be one).
mark {join: '<id of an earlier mark>'} unions overlapping pieces of one band into one cut. edit_mark {id, set, mirror}
changes a mark; side:'outside' keeps it off the inside wall of a hollow part. A stroke or smile on curved flesh (a mouth
line on a dome, a stripe round a belly) is a mark (or a paint shape) with a torus / capsule / curved loft (via) region,
not a solid: a flat torus solid floats off a dome at its ends.

GAME CONTRACT: put one contract op in every game asset (or build it through a project file that declares it):
contract {footprint:{size:[x,z]} (off-centre: {min:[x,z], max:[x,z]} or {size, center}), yawSweep:'yaw', ground:{clips:{fly:{min:0.2}}}, size:{height:[a,b], span:{target, clip:
'fly'}}, bones:{runtime:['yaw','muzzle'], unkeyed:['yaw']}, clips:{required:{idle:4}, layering:{idle:{never:['door*']},
open:{only:['door*']}, fire:{under:'pitch'}}}, materials:{require:['*_signal']}, budget:{tris}, lanes:[{at:[x,z], width,
doors:['door']}], pads, points:{dock:{at, outside:true}}, moves:[{clip:'walk', kind:'walk', contacts:['toes.L','toes.R']}]}.
A move contact is measured at the bone's TAIL (the sole / toe tip: new ops get contactAt:'tail'; an older op without it
measures the HEAD, the ankle, which lifts at heel-peel and reads as skate). Any other point: contacts:[{bone:'tibia.L',
at:'tibia.L.tail'}] (at = a bind-pose point [x,y,z] or a joint ref).
check then returns contract {pass, passed, total, lines:[{name, pass, value}]}: PASS/FAIL per fact, measured in every frame of every
clip with skinning and scale keys, separate from the score; and meta: sizes, per-clip lowest point / extents / span /
channels, moveRate and foot skate per move, muzzle and door points, material areas. export_glb writes meta into the GLB
(scene extras.rigforge) and <out>.meta.json, so the game reads the numbers instead of a hand-copied table. Verify
scripts: kit/verify.mjs U.contract(), U.skate(), U.span(), U.lowest(), U.footprintEveryFrame(), U.onYaw().
A whole faction at once: node cli.js project build <dir> (generate, build, check, install; README "project build").

CONVENTIONS: metres, +Y up, character faces +Z, character's LEFT is +X. Sided bones end in .L/.R; mirror:true
applies an op to both sides. Bind pose has identity rotations: clip rotations are XYZ euler degrees about
world axes at each joint. +X tips upward bones forward and downward bones (legs) BACKWARD (leg forward = -X), and
bones pointing FORWARD (+Z: a boom, a crane jib, a jaw) DOWN: raise a forward boom with negative angles (or axis '-x').
Left arm: -Z lowers, +Z raises; right arm: opposite.

TEMPLATES: ${Object.entries(TEMPLATES).map(([k, t]) => `${k} — ${t.summary}`).join(' | ')}
COLOURS: hex '#rrggbb', [r,g,b] 0-1, or ${Object.keys(COLORS).join(', ')}.
Detail: settings.maxTris (default 12000; the humanoid starter sets 22000) budgets the FLESH, and settings.detail is the voxel size (m); solids and effects come on top, so a hard whole-model budget is contract {budget:{tris}}. Builds take ~1-5 s.
The tools hot-reload: edits to rig-forge's code apply from the next call (the info tool shows the code version).`;

const opEnum = Object.keys(OPS);
// guide's default op list: one line per op. Params and examples for all of them are ~120k characters, more than a
// tool reply should carry, so they come per name (guide {ops:[...]}) or all at once on request (ops:['all']).
const opIndex = () => {
  const by = {};
  for (const [name, d] of Object.entries(OPS)) {
    const need = Object.entries(d.params).filter(([, s]) => s.required).map(([k]) => k);
    let line = String(d.summary || '').split(/(?<=\.)\s+(?=[A-Z])/)[0];
    if (line.length > 115) line = line.slice(0, 112).replace(/\W+\w*$/, '') + '...';
    (by[d.group] ||= []).push(`  ${name}(${need.join(', ')}): ${line}`);
  }
  return Object.entries(by).map(([g, rows]) => `${g}\n${rows.join('\n')}`).join('\n');
};
const guideOps = (ops) => {
  const names = [ops || []].flat();
  if (names.includes('all')) return fitDocs(opDocs(), Object.keys(OPS));
  if (names.length) {
    const d = fitDocs(opDocs(names), names), l = learnedForOps(names);
    return l.length ? { ...d, learned_from_test_runs: l } : d;
  }
  const lessons = learnedBlock('full'), guide = lessons ? GUIDE.replace('\n\nWORKFLOW', () => `\n\n${lessons}\n\nWORKFLOW`) : GUIDE;
  return `${guide}\n\nOPS (name(required params): what it does), ${opEnum.length} by group:\n${opIndex()}\n\nEvery param and an example, for the ops you will use: guide {ops:['add_solid','boolean']}. A long reply stops at about 40k characters and names the ops to ask for next.`;
};
const FOCUS = { description: 'frame one region: bone name(s) (their skin), a shape id, a part name, or {at: point|joint ref|bone, shape or part name (its centre), radius}' };
const FULL_TOOLS = [
  { name: 'guide', description: "Read FIRST: workflow, conventions, and every op in one line each. Pass ops:[names] for their params + examples (['all'] = all of them; a long reply stops at about 40k characters and names the rest), parts:[names] (or true) for add_part parts. topic:'kit' lists every function of the shared generator kit (kit/*.mjs: doc builder, machine parts, the bird species kit, building parts, attachment modules, verify measures), one line each: read it before writing a helper in a generator or verify script; module:'bird' gives one module in full.",
    inputSchema: { type: 'object', properties: { ops: { type: 'array', items: { type: 'string' } }, parts: { description: 'add_part catalog: true or [names]' }, topic: { type: 'string', enum: ['kit', 'lowpoly', 'bases'], description: "'kit' = the shared kit catalogue; 'lowpoly' = ultra-low-poly crowd models (faceted flesh, ring hulls, budget, crowd export); 'bases' = the ready starting models for new_model" }, module: { type: 'string', description: "with topic 'kit': one module (mech, bird, building, modules, verify, track, fittings, crane, legs, air, detail)" } } } },
  { name: 'list_docs', description: 'Saved model documents: the newest 40 and how many there are. match narrows by name.', inputSchema: { type: 'object', properties: { match: { type: 'string', description: 'part of a name (* allowed)' }, limit: { type: 'number', default: 40 } } } },
  { name: 'apply_ops', description: `Append ops to a doc (created if missing). All-or-nothing: if any op is invalid, or the result fails to build/check, nothing is applied and the error says why. Returns totals, the parts added/changed, warn/error problems and an info count (verbose:true = full stats + every problem). Ops: ${opEnum.join(', ')}. guide {ops:[names]} gives their params.`,
    inputSchema: { type: 'object', required: ['doc', 'ops'], properties: { doc: { type: 'string', description: 'Doc name (letters, digits, _ . -)' }, ops: { type: 'array', items: { type: 'object', required: ['op'], properties: { op: { type: 'string', enum: opEnum } }, additionalProperties: true } }, verbose: { type: 'boolean', description: 'the whole reply: full stats.parts and every problem incl. info (default: totals, parts added/changed, warn/error problems, info counted)' } } } },
  { name: 'get_doc', description: 'Read a doc: summary (bones with joint positions, shapes, solids, clips) and/or the raw op list (with indices i, 40 ops a page: from/count page it, op/name filter it; the reply says which ops it shows of how many).',
    inputSchema: { type: 'object', required: ['doc'], properties: { doc: { type: 'string' }, what: { type: 'string', enum: ['summary', 'ops', 'all'], default: 'summary' },
      from: { type: 'number', description: "what:'ops'|'all': the first op to list, counted among the ops that pass op/name (default 0)" }, count: { type: 'number', description: 'how many ops to list (default 40, at most 200)' },
      op: { description: "only ops of this kind (or kinds), e.g. 'add_clip' or ['add_bone','set_joint']" }, name: { type: 'string', description: 'only ops whose name/id/clip/bone/part contains this (case-insensitive)' } } } },
  { name: 'set_ops', description: 'Rewrite the op list. With at: change ONE earlier step without resending the rest (replaces `remove` ops, default 1, from index at with ops; ops [] deletes; remove 0 inserts). Without at: ops replaces the whole list. All-or-nothing like apply_ops.',
    inputSchema: { type: 'object', required: ['doc', 'ops'], properties: { doc: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } }, at: { type: 'number', description: 'at: 0-based index of the first op to replace (get_doc {what:"ops"} shows i)' }, remove: { type: 'number', description: 'how many ops at that index ops replaces (default 1)' }, verbose: { type: 'boolean', description: 'the whole reply: full stats.parts and every problem incl. info (default: totals, parts added/changed, warn/error problems, info counted)' } } } },
  { name: 'undo', description: "Remove the last n ops; replies with one 'op name' per removed op (verbose:true returns the removed ops in full).", inputSchema: { type: 'object', required: ['doc'], properties: { doc: { type: 'string' }, n: { type: 'number', default: 1 }, verbose: { type: 'boolean', description: 'return the removed op objects in full' } } } },
  { name: 'check', description: 'Full check: score 0-100, problems with SIMULATED fix ops (each has predicted stretch after the fix), per-bone flex test at realistic angles per bone role (stretch = 95th-percentile elongation of the deforming skin, squash, where + who owns it), clip test over every animation, weight-leak test, mechanical clashes and (with mech_audit) connectivity / overlap at rest / clip seams / planted contacts / ground, and geometry: per flesh group what simplification kept (triangles, volume, pieces, vanished shapes; geometry-loss / tri-cap / paint-miss / paint-lost warnings name the setting to change), and with a contract op the game contract as PASS/FAIL lines plus the measured metadata (sizes, per-clip extents, moveRate, skate, points). brief:true = score + one line per problem (vehicles: the full report is long). Info problems are counted, not listed, unless verbose:true. clips:[...] = test only these clips, fast:true = coarser mechanical sampling and no simulated fixes, for iterating (both say partial; run a full check before export).',
    inputSchema: { type: 'object', required: ['doc'], properties: { doc: { type: 'string' }, brief: { type: 'boolean', description: 'score + one line per problem' }, clips: { type: 'array', items: { type: 'string' }, description: 'only these clips in the clip and mechanical tests' }, fast: { type: 'boolean', description: 'mechanical tests at 10 samples/s, no simulated fixes' }, verbose: { type: 'boolean', description: 'list info problems too (default: counted under info) and every part row' }, lodClash: { type: 'boolean', description: 'opt-in (about 0.3 s on a rover, 6 s on a busy arm): also run the rigid clash test on every add_lods level in the same poses (bind + each clip at 10/s) and warn lod-clash (cost 0) for part pairs that intersect only at LODn (a simplified wheel sweeping into its arch, a fan or beacon through its housing), naming level, parts, clip, time, cm^3 and depth; shallower contacts (under a quarter of the level error, min 1 mm, or 0.1 cm^3) are only counted (core check() also takes {depth: metres, cm3, rate}). Result in lodClash.' } } } },
  { name: 'render', description: 'Render the model to an image you can see. Default: 4 views (front/right/back/3-4) shaded. Use view/pitch/zoom/focus to look closely at one region (e.g. focus:["claw.L"], view:"top"), quad:"axes" for front/right/top/under. CONTACT SHEET in one call: clips:["walk","fly"] (+ times:[0,0.2] seconds, or frames:4 evenly spaced poses per clip; + views:["right","front"]) returns ONE tiled, labelled image of clips x times x views on one scale: use it instead of one render per pose. fast:true shows a baked doc as vertex colours without the texture bake (several times quicker; for pose and shape, not fine paint). Every image is stamped with the doc hash it shows; list:true lists this doc\'s renders and marks the stale ones.',
    inputSchema: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string' }, dark: { type: 'boolean', description: 'a black room: only what shines by itself (glow, lamps, add_insides organs) and a faint outline. The studio light drowns a glow: judge it here' }, cut: { type: 'boolean', description: 'section view: remove what is nearer than the focus point {at} (the plane goes through it), or than the front of a focused part / bone, or else than the middle of the model: look into a closed box, cabin or building. Cut solids show their insides' }, views: { description: '1 or 4 (default 4); or a list of view names for a contact sheet, e.g. ["right","front"]', anyOf: [{ type: 'number', enum: [1, 4] }, { type: 'array', items: { type: 'string', enum: ['front', 'right', 'back', 'left', '3/4', 'top', 'under'] } }] },
      clips: { type: 'array', items: { type: 'string' }, description: 'contact sheet: one row per clip ("" = the bind pose; one clip with several views gets a row per view; more than 6 across wraps into a grid; with width and height given, one row of times wraps to fill them)' }, times: { type: 'array', items: { type: 'number' }, description: 'contact sheet: clip times in seconds (default: frames evenly spaced poses per clip)' }, frames: { type: 'number', description: 'contact sheet: poses per clip when times is not given (default 4)' },
      fast: { type: 'boolean', description: 'vertex-colour preview of a baked doc: no texture bake' }, list: { type: 'boolean', description: 'no image: list this doc\'s renders with their doc hash, stale ones marked (staleBy ops = the doc changed; code = drawn by older Rig Forge code)' },
      mode: { type: 'string', enum: ['shaded', 'weights', 'bones', 'wire', 'colliders'], default: 'shaded', description: 'colliders = add_colliders hitboxes as wires over a see-through skin' },
      bone: { type: 'string', description: 'weights mode: heat-map of this bone (omit = colour per bone)' },
      clip: { type: 'string' }, t: { type: 'number', description: 'clip time (s)' },
      flex: { type: 'string', description: 'bend this bone to inspect deformation' }, axis: { type: 'number', enum: [0, 1, 2], description: '0/1 = the two bend axes, 2 = twist' }, deg: { type: 'number', description: 'flex angle (default: the angle check uses for this bone role)' },
      view: { type: 'string', enum: ['front', 'right', 'back', 'left', '3/4', 'top', 'under'], description: 'views=1 camera preset (top = looking down, character front at the bottom of the image)' },
      yaw: { type: 'number', description: "views=1 camera yaw degrees (0 = front, 90 = the character's left side, +X; -90 = its right, like view 'right')" },
      pitch: { type: 'number', description: 'camera elevation degrees (90 = straight down, -90 = from below); applies to every view' },
      zoom: { type: 'number', description: 'closer than the auto-fit (2 = twice as close)' },
      focus: { ...FOCUS, anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }, { type: 'object' }] },
      quad: { type: 'string', enum: ['turn', 'axes'], description: 'views=4 layout: turn = front/right/back/3-4 (default), axes = front/right/top/under' },
      morphs: { type: 'object', description: 'blend-shape weights to show, e.g. {"jawOpen": 1, "blink.L": 1} (applied after any clip)' },
      attach: { type: 'object', description: 'show other docs held by sockets, e.g. {"grip.R": "sword", "back": "shield"} (mode bones draws the socket axes: x red, y green, z blue)' },
      lod: { type: 'number', description: 'render this LOD level (add_lods) instead of the full mesh' },
      labels: { type: 'boolean', description: 'draw bone names' },
      width: { type: 'number', default: 1000 }, height: { type: 'number', default: 750 },
    } } },
  { name: 'inspect', description: 'Measure the built model instead of guessing from renders. what:"parts" (default) = each mesh part and each bone\'s skin: bbox, size, tris; "probe" {at} = nearest surface point, local thickness vs the voxel size, owning shapes and bone weights; "gap" {a, b} = surface-to-surface distance between two shapes/bones/parts (negative = overlapping) and whether their blend webs them together; with clip (and t, or omit t for the whole clip) = the same while it plays: does a held thing stay in its grip; "neck" = a bird\'s neck smoothness (cross-section radius along neck_1..N against a one-bone moving mean: lump, one-sided blob, kink, chain outside the flesh) and beak alignment (yaw and offset off the centre plane, gap to the face, smear in clips), bind pose and every clip (frames per clip, clips [...]): PASS/FAIL with the worst pose per problem; "pose" {clip, t, bones?} = a clip\'s joint angles at one second: per bone the keyed value, the solved local rotation (euler deg) and hinge angle, its head, and any IK miss (needs no mesh).',
    inputSchema: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string' }, what: { type: 'string', enum: ['parts', 'probe', 'gap', 'neck', 'pose'], default: 'parts' },
      frames: { type: 'number', description: 'neck: poses sampled per clip (default 6)' }, clips: { type: 'array', items: { type: 'string' }, description: 'neck: only these clips' },
      at: { description: 'probe: point [x,y,z] or joint ref ("claw.L.mid", {at:"palm.L.tail", offset:[0,0,0.02]})' },
      a: { description: 'gap: shape id, bone name, or part name' }, b: { description: 'gap: shape id, bone name, or part name' },
      clip: { type: 'string', description: 'gap: measure while this clip plays; pose: the clip to read' }, bones: { type: 'array', items: { type: 'string' }, description: 'pose: only these bones (names or * patterns); default every bone the clip moves' }, t: { type: 'number', description: 'pose: the second to read (default 0). gap with clip: at this second; omit for the closest and furthest moment of the whole clip (frames samples, default 13)' },
      each: { type: 'boolean', description: 'gap with clip, no t: list every sample with its gap and near points (nearA, nearB: where on each the minimum is), not just the closest and furthest' },
      near: { description: 'gap: measure only the part of a within radius of a point: {at: [x,y,z] or joint ref (bind pose), radius: m}. One spot of a (a fingertip, a hoof) instead of its closest point anywhere; works with or without clip' },
    } } },
  { name: 'import_clips', description: 'Retarget animation onto this doc\'s skeleton: from a .glb/.gltf, .fbx (Mixamo), .bvh (mocap) file, or another rig-forge doc (its clips, IK and springs included). Bones are matched by meaning (Mixamo, VRM, Unreal, Blender/Rigify, Biped, rig-forge names...); each target bone is turned to point where its source bone points, so T-pose vs A-pose, proportions, units and facing are handled. Adds ordinary add_clip ops (quaternion keys) and reports the bone mapping.',
    inputSchema: { type: 'object', required: ['doc', 'from'], properties: {
      doc: { type: 'string', description: 'target doc' },
      from: { type: 'string', description: 'a file path (.glb .gltf .fbx .bvh) or another doc name' },
      clips: { description: 'clip name(s) to import; omit for all', anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
      as: { type: 'string', description: 'new clip name (when importing one clip)' }, prefix: { type: 'string', description: 'prefix for imported clip names' },
      map: { type: 'object', description: '{sourceBone: targetBone} to add or fix pairs the name matching missed' },
      inPlace: { type: 'boolean', description: 'drop horizontal hips travel (keep the bob): walk cycles that stay put' },
      loop: { type: 'boolean' }, fps: { type: 'number', default: 30 },
    } } },
  { name: 'import_texture', description: 'Make a tileable texture from any picture (an old catalog page, a photo, a scan): crop a swatch, resize, blend its edges so it tiles, and save it as <models>/textures/<name>.png. Use it with add_material {texture: name} (then settings.textures "bake"). Returns a 2x2 tiled preview so you can see the repeat. Tip: crop pure material (no fingers, edges or lettering); a print\'s sepia is fine, the default detail mode recolours it.',
    inputSchema: { type: 'object', required: ['name', 'from'], properties: {
      name: { type: 'string', description: 'Texture name (letters, digits, _ . -)' },
      from: { type: 'string', description: 'Image file path (png, jpg, webp, ...)' },
      crop: { type: 'array', items: { type: 'number' }, description: '[x, y, width, height] in source pixels; omit for the whole image' },
      size: { type: 'number', default: 256, description: 'Tile size in pixels' },
      tile: { type: 'boolean', default: true, description: 'Blend the edges so it repeats seamlessly' },
      gray: { type: 'boolean', default: false, description: 'Store as grayscale' },
    } } },
  { name: 'paint_template', description: 'A paint template for an image model (or a person). Default layout views: PICTURES of the model on one square sheet (front, back, left side, right side, top, underneath and a face close-up, each under its name), every part in its own colour (head, eye, mouth, ear, hand, foot ...), plus a legend. Returns the template and the model\'s current colours on the same sheet. Ask an image model to paint over the sheet keeping every picture exactly in place and the same shape, then import_paint: each point of the model takes its colour from the picture that faces it most squarely; what no picture sees takes the nearest paint. (Layouts paper / cube unfold the outside flat instead.) Files go to <models>/templates/<doc>.template*.png (+ _labels: flat colours, no lines = a segmentation map; _coloring: a coloring book page, black outlines on white with each part named inside its region, to colour by hand or by an image model and import the same way; .json: pieces + legend). coloring: true also returns the coloring book page.',
    inputSchema: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string' },
      size: { type: 'number', default: 1024, description: 'Template size in pixels (also the painted texture size)' },
      layout: { type: 'string', enum: ['views', 'paper', 'cube'], default: 'views', description: 'views = pictures of the model to paint over: front, back, left side, right side, top, underneath and a face close-up (the painting is projected back onto the model: each point from the picture that faces it most squarely); paper = the outside unfolded into a few big pieces per body region (head, torso, leg R); cube = unfolded into more pieces, each named by the side it faces' },
      tris: { type: 'number', default: 600, description: 'paper layout: how coarse the unfolded shell is (fewer = bigger pieces, more stretch inside each)' },
      coloring: { type: 'boolean', default: false, description: 'Also return the coloring book page (outlines + part names, nothing filled in); it is always written to <doc>.template_coloring.png' },
      names: { type: 'boolean', description: 'Coloring book page: write the part names inside the regions (default true; false = outlines only)' },
      lineWidth: { type: 'number', minimum: 1, maximum: 40, description: 'Coloring book page: px width of the outer outlines (lines between parts are ~40% of it); default 3 at 1024, scaled with the size' },
      lineOpacity: { type: 'number', minimum: 0.05, maximum: 1, description: 'Coloring book page: darkness of lines and names, 1 = black (default), 0.3 = light grey to colour over' },
      paper: { type: 'string', enum: ['letter', 'a4', 'none'], description: 'Coloring book page: also a print page of this paper at 300 dpi, <doc>.template_coloring_<paper>.png + .pdf (the drawing cropped and fitted inside half-inch margins, portrait or landscape, whichever is bigger). Default letter (8.5 x 11 in). A coloured-in page scanned or photographed whole imports with import_paint as it is' },
      gap: { type: 'number', minimum: 0, maximum: 3, description: 'Print page: inches between the pictures (default 0.25); each picture is its own tile, all at the one biggest scale that fits' },
      rotate: { type: 'boolean', description: 'Print page: long thin top / underneath views may lie on their side, head left, when that makes the pictures bigger (default true)' },
      recolor: { type: 'boolean', default: false, description: 'Only redraw the coloring book page of the existing template with names / lineWidth / lineOpacity (quick, no rebuild; unset options keep their last values) and return it' },
      mirror: { type: 'string', enum: ['L', 'R'], description: "'L': paint only the model's left side (+x, the .L parts); import_paint copies it onto the right (x -> -x). 'R' = paint the right side instead. Saved with the template, so import_paint mirrors without being told" },
    } } },
  { name: 'papercraft', description: 'The model as a paper model kit: its outside merged into one shell, simplified to a paper-sized triangle count, and unfolded into a few large pieces joined by folds (flattest folds first; a piece never overlaps itself; pieces stay within one body region: head, leg R, tail). Every glued edge is numbered on both sides with a tab on one; folds are dashed (valley) or dash-dot (mountain). The full model is printed onto the paper (eyes, whiskers, markings). Returns the sheet; _labels.png is the same sheet in label colours (a template for an image model). Fewer triangles = fewer, simpler pieces (300: about a dozen; 1200: 35 with scraps).',
    inputSchema: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string' },
      tris: { type: 'number', default: 600, description: 'Paper triangles (200-1500)' },
      size: { type: 'number', default: 2048, description: 'Sheet size in pixels' },
      split: { type: 'string', enum: ['region', 'none'], default: 'region', description: 'region = pieces stop at body-region borders (head, arm L ...); none = as few pieces as fit' },
      tabs: { type: 'boolean', default: true }, numbers: { type: 'boolean', default: true },
    } } },
  { name: 'import_paint', description: 'Use a painted copy of the paint template as the model\'s base colour (a views template: the pictures are projected onto the model; reports the share painted from the pictures / filled from the nearest paint / left as it was): resized to the template, the template\'s outlines and names (image models copy them) painted over from their neighbours, saved as <models>/textures/<name>.png, and a settings op {textures: "bake", paintTexture, paintMix} added to the doc. The GLB then uses the template\'s layout; baked metal/rough, AO and normal maps stay. Warns if the model changed since the template (pieces moved: make a new template). A scan or photo of the printed coloring page is found in the image first (perspective, table round it, a page printed "fit to page"). adjust moves the paint by hand; without from it re-applies the image kept at the last import with the new adjust (merged over the last one). Returns the check picture: what was taken out of the image, the template outlines over it in magenta.',
    inputSchema: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string' },
      from: { type: 'string', description: 'The painted image (png, jpg, webp ...): a square copy of the template, or a scan / photo of the whole printed coloring page. Leave out to re-apply the image kept at the last import with a new adjust' },
      adjust: { type: 'object', description: 'Move the paint by hand: x, y (% of the page or sheet: +x = the paint moves right, +y = down), scaleX, scaleY (or scale: both; 1 = as is, about the middle), rotate (degrees clockwise). Without from: merged over the last adjust; {} with reset keeps none', properties: { x: { type: 'number' }, y: { type: 'number' }, scaleX: { type: 'number' }, scaleY: { type: 'number' }, scale: { type: 'number' }, rotate: { type: 'number' } } },
      reset: { type: 'boolean', default: false, description: 'Without from: start the adjustment from none instead of merging over the last one' },
      align: { type: 'boolean', default: true, description: 'A printed page: find it in the image (false: take the image edge to edge as the page)' },
      name: { type: 'string', description: 'Texture name (default <doc>_paint)' },
      mix: { type: 'number', default: 1, description: 'How much paint over the baked colours, 0..1' },
      keepLines: { type: 'boolean', default: false, description: 'Keep lines and names that match the template (painted on purpose)' },
      mirror: { type: 'string', enum: ['L', 'R', 'none'], description: "Copy one painted side onto the other: 'L' = the left (+x, .L) side is the painted one, 'R' = the right; 'none' = no mirror even if the template asked for it. Default: the template's own mirror" },
    } } },
  { name: 'export_glb', description: 'Write the GLB (skinned and animated unless settings or rig say otherwise). Default path out/<doc>.glb inside rig-forge. rig: skinned (default) | rigid (one-bone parts as plain meshes under their bones, no skinning) | static (bind pose baked: no bones, no clips; set dressing, far LODs). skipClips: clip names left out (e.g. ["collapse"]). scale: 2.5 = the finished model 2.5 times the size (bones, clips, sockets, colliders and all). textureFormat: "jpeg" = baked textures at a third to a fifth of the size. The pace in the reply gives the speed of each walk and run in metres a second. single: true = crowd export, ONE skinned mesh (one primitive lit by vertex colour, one for glowing parts, one per see-through material) instead of a mesh per part; tint: {material: channel 1-4} adds a _TINT vertex attribute a crowd shader recolours by. All override settings.rig / skipClips / single / tint for this file. A doc with a contract op also gets <out>.meta.json (and the same numbers in the GLB scene extras.rigforge): sizes, per-clip extents, moveRate, skate, muzzle/door/dock points.',
    inputSchema: { type: 'object', required: ['doc'], properties: { doc: { type: 'string' }, path: { type: 'string' }, rig: { type: 'string', enum: ['skinned', 'rigid', 'static'] }, skipClips: { type: 'array', items: { type: 'string' } }, scale: { type: 'number', description: 'size multiplier for this file (default 1)' }, textureFormat: { type: 'string', enum: ['png', 'jpeg'] }, textureQuality: { type: 'number', description: 'jpeg 30..100 (default 88)' }, single: { type: 'boolean', description: 'crowd export: ONE skinned mesh (a base primitive + a glow one) instead of a mesh per part' }, tint: { type: 'object', description: 'crowd export: {materialName: channel 1-4} -> a _TINT vertex attribute (0 = keep the colour)' } } } },
  { name: 'add_part', description: `Add a kit machine part (kit/*.mjs) as ordinary ops, all-or-nothing: ${PARTS_SUMMARY}. Place it ON a named part's real surface (on, side: left|right|top|bottom|front|back, uv [0..1, 0..1] across that side; a ray finds the point and normal, so sloped and lofted faces work) or at [x,y,z]. mirror:true builds both sides (.L/.R). Wheels get a stub axle and a strut to the parent when the body is above them. Moving parts make their own bone + joint. guide {parts:[names]} lists params. Returns what it made + notes + the check summary.`,
    inputSchema: { type: 'object', required: ['doc', 'part', 'name'], additionalProperties: true, properties: { doc: { type: 'string' }, part: { type: 'string' }, name: { type: 'string' }, on: { type: 'string' }, side: { type: 'string' }, uv: { type: 'array', items: { type: 'number' } }, at: { type: 'array', items: { type: 'number' } }, parent: { type: 'string' }, mirror: { type: 'boolean' } } } },
  { name: 'deconstruct', description: 'Take a finished mesh file (.stl, .glb/.gltf, .obj, .ply, .fbx) apart into Rig Forge ops: it is voxelised, split into parts (at necks, then by plane cuts where one primitive fits badly), each part fitted with the best sphere / ellipsoid / capsule / cylinder / box / loft (boxy faceted parts become solids), what is still missing found and filled, over-fill carved back (mode subtract), left/right pairs emitted once with mirror:true, and a skeleton made (the rig in the file when it has one, else one bone per main part joined where parts touch, or rig:"none" for one root bone). Writes the doc (all ops, editable like any other) and returns: an account of each part (shape, size, colour, fit, bone), the steps, the fidelity (voxel IoU of the ops against the mesh) and a silhouette diff image (grey = both, red = missing, blue = extra). Units and up axis are guessed (STL = Z-up millimetres; a tiny model is scaled to 1 m tall): override with unit/up/height. More parts = closer but less editable.',
    inputSchema: { type: 'object', required: ['file'], properties: { file: { type: 'string', description: 'path to the mesh file' }, detail: { type: 'string', enum: ['low', 'medium', 'high'], description: 'preset: low = at most 8 shape ops to edit by hand (res 56), medium = the defaults, high = keep adding shapes to voxel IoU 0.95 (res 112, up to 80 shapes, ~3-5x slower); options given alongside win' }, target: { type: 'number', description: 'keep finding shapes until the voxel IoU reaches this (e.g. 0.95; up to 8 rounds and maxShapes)' }, budget: { type: 'number', description: 'at most this many shape ops (a mirrored pair is one; colour patches not counted): the shapes that do least are dropped and the rest refitted' }, details: { type: 'number', description: 'fine details: at most this many extra shapes for thin bits the main voxels miss (ears, straps, spokes), each cluster fitted on its own finer grid and built as its own group with its own voxel (settings.groupDetail). 0 = off; default 16 (low 0, high 40)' }, surface: { type: 'boolean', description: 'measure surface distance mesh <-> ops in metres (default true; ~1-2 s)' }, doc: { type: 'string', description: 'doc name to write (default: from the file name)' }, parts: { type: 'number', description: 'max parts from the first split (default 24)' }, maxShapes: { type: 'number', description: 'max shapes in total incl. found details (default 48)' }, res: { type: 'number', description: 'voxels across the longest side (default 80; higher = slower, catches thinner parts)' }, merge: { type: 'number', description: 'how much a part must improve the fit to exist, as a share of the volume (default 0.005; lower = more, smaller parts)' }, rig: { type: 'string', enum: ['auto', 'source', 'parts', 'none'], description: 'auto = the rig in the file if it has one, else parts' }, style: { type: 'string', enum: ['auto', 'flesh', 'solid'], description: 'auto = flat-faced boxes/cylinders become solids, the rest blended flesh' }, up: { type: 'string', enum: ['auto', 'y', 'z', 'x'] }, unit: { description: "auto | m | cm | mm | in | metres per file unit" }, height: { type: 'number', description: 'scale to this height in metres' }, yaw: { type: 'number', description: 'turn about Y (degrees) so the front faces +Z' }, mirror: { type: 'boolean', description: 'pair left/right parts (default true)' }, carve: { type: 'boolean', description: 'carve over-fill with subtract shapes (default true)' }, plates: { type: 'boolean', description: 'flat sheets as exact extruded plates: true forces, false never; default auto (used when sheets are a quarter of the surface; a model that is also solid volume is tried both ways)' }, paint: { type: 'boolean', description: 'colour patches as mode paint shapes (default true)' }, boards: { type: 'boolean', description: 'hand-made boards (a cart, crate, fence: planks not exactly flat) as extruded solids from paired near-flat faces: true forces, false never; default auto (used when they explain half the surface and 15 points more than exact plates do)' }, symmetry: { type: 'boolean', description: 'left/right symmetry across x = 0: true forces, false never; default auto (used when the mesh matches its mirror image at voxel IoU >= 0.85: fitted to both halves, every side part mirrored, centre parts their own mirror image)' }, replace: { type: 'boolean', description: 'overwrite an existing doc of that name' } } } },
  { name: 'look', description: 'Text views of the bind pose: front / side / top letter maps (one letter per bone, or per part with by:"part"), one scale, with the model box. A proportion check without an image.',
    inputSchema: { type: 'object', required: ['doc'], properties: { doc: { type: 'string' }, view: { type: 'string', enum: ['front', 'side', 'top', 'all'] }, by: { type: 'string', enum: ['bone', 'part'] }, cols: { type: 'number' } } } },
];
// The ready starting models (mcp/bases.js) were lite-only, so a full-profile AI built every goblin and cow from nothing.
const fromLite = (name, description) => ({ ...LITE_TOOLS.find((t) => t.name === name), description });
FULL_TOOLS.push(
  fromLite('new_model', "Start a doc from a ready model instead of from nothing: type is a saved base (guide {topic:'bases'} lists them: animals, characters, props, scenery, vehicles, with idle/walk; lowpoly_* = ultra low poly crowd models) or a built-in scaffold: vehicle|buggy|walker|prop|crystal|person (a believable human, op add_person)|humanoid (a plain body for creatures)|quadruped|bird (+species)|fish|serpent|spider|crab|insect|octopus; dwarf|troll|elf|goblin|orc|dog|cat|horse get their own proportions. size: [w, h, l] metres (a humanoid takes h as its height, a quadruped h and l as its height and nose to tail tip; saved bases keep their size). Then edit it like any doc."),
  fromLite('save_base', 'Save a finished model as a base so new_model {type} starts from it later. For a body no base covers.'),
);
// Both profiles: the AI's own notes for the people who make Rig Forge (kept on this machine; `rig-forge feedback` packs them)
const FEEDBACK_TOOL = { name: 'feedback', description: "Note something for Rig Forge's developers: a bug, a missing op or part, an error message that misled you, a workaround you needed, something slow, or what worked well. Saved on this machine only; the user sends it with `rig-forge feedback`. Use it whenever Rig Forge gets in your way (one note per issue), then carry on.",
  inputSchema: { type: 'object', required: ['note'], properties: { kind: { type: 'string', enum: ['bug', 'missing', 'confusing', 'slow', 'worked', 'other'] }, note: { type: 'string', description: 'What you tried, what happened (tool, op and error text), what you expected, and what you did instead.' }, doc: { type: 'string', description: 'The model it happened on, if any.' } } } };
export const TOOLS = [...(LITE ? LITE_TOOLS : FULL_TOOLS), FEEDBACK_TOOL];

// ---------- usage log + feedback notes, under the work folder ----------
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return '?'; } })();
function appendJsonl(dir, name, rec) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    try { if (fs.statSync(file).size > 2e6) fs.renameSync(file, file + '.1'); } catch {}
    fs.appendFileSync(file, JSON.stringify(rec) + '\n');
  } catch {}
}
const logCall = (rec) => appendJsonl(LOGS, 'tools.jsonl', rec);
function feedbackNote(a) {
  if (!a.note || !String(a.note).trim()) throw new Error('feedback: note is required (what happened, what you expected)');
  const dir = path.join(HOME, 'feedback');
  appendJsonl(dir, 'notes.jsonl', { t: new Date().toISOString(), kind: a.kind || 'other', note: String(a.note).slice(0, 4000), ...(a.doc ? { doc: a.doc } : {}), profile: LITE ? 'lite' : 'full', version: VERSION });
  let n = 0; try { n = fs.readFileSync(path.join(dir, 'notes.jsonl'), 'utf8').trim().split('\n').length; } catch {}
  return text(`noted (${n} note${n === 1 ? '' : 's'} so far, kept for the user to send). Carry on.`);
}

// machines get the connectivity audit without having to ask (the lite profile): floating parts are the commonest fault
// (not on flesh bodies: rigid parts there hang on the skin, which the audit does not count as structure)
function autoAudit(fg, ops) {
  const solids = (fg.state.solids?.length || 0) + ops.filter((o) => o.op === 'add_solid').length;
  const flesh = fg.state.shapes?.length || ops.some((o) => ['add_shape', 'flesh_bone'].includes(o.op) || (o.op === 'new_skeleton' && o.flesh));
  return solids && !flesh && !fg.state.audit && !ops.some((o) => o.op === 'mech_audit') ? [{ op: 'mech_audit', root: 'auto' }] : [];
}
// prev = the problem codes before this step (null: unknown). A problem this step brought is pinned on it: small models
// cannot tell which of their calls caused a clash, and keep patching the symptom.
const liteReply = (fg, rep, head, extra = [], next = null, prev = null, label = 'step') => {
  const probs = topProblems(rep), now = ranked(rep);
  const brought = prev ? now.filter((p) => !prev.includes(p.code)) : [];
  let hint = probs.length || !next ? nextHint(fg, rep) : next;
  // a step that brought an ERROR (or put a part in the wrong place) is worth undoing; one that brought only warnings is not
  const bad = brought.filter((p) => undoWorthy(p, label));
  if (bad.length && !usefulFix(bad[0])) hint = `this ${label} brought ${[...new Set(bad.map((p) => p.code))].join(', ')}: undo {doc:'${fg.name}'} takes it back; then do it another way (another uv, side or at; mirror only for parts off the centre line)`;
  else if (brought.length && !usefulFix(brought[0])) hint = `this ${label} brought ${[...new Set(brought.map((p) => p.code))].join(', ')} (a warning, not an error): ${warnAdvice(brought[0])}. Keep this step; undo only if a render shows it is wrong`;
  return [`${head} score ${rep.score}.`, probs.length ? `problems:\n${probs.map((p) => '- ' + p).join('\n')}` : 'problems: none', `next: ${hint}`, ...extra.filter(Boolean)].join('\n');
};
const prevCodes = (fg) => { const s = Array.isArray(fg.doc.steps) ? fg.doc.steps[fg.doc.steps.length - 1] : null; return s && Array.isArray(s.codes) && fg.doc.steps.reduce((t, x) => t + x.ops, 0) <= fg.doc.ops.length ? s.codes : null; };
const existing = (doc) => { try { return openDoc(doc); } catch { throw new Error(`no model '${doc}' yet. Make it first: new_model {doc:'${doc}', type:'vehicle'} (or walker, prop, quadruped...), or apply_ops {doc:'${doc}', ops:[{op:'add_bone', name:'root', head:[0,0,0], tail:[0,0.3,0]}, ...]}. Then add parts to it.`); } };
// each lite call that adds ops is one step, kept in the doc beside the ops: undo takes back whole calls (a small model
// undid 5 ops of a 9-op light bar, left half of it behind, and could not add it again under the same name)
function step(fg, label, n, reset = false, rep = null) {
  const steps = reset ? [] : Array.isArray(fg.doc.steps) && fg.doc.steps.reduce((s, x) => s + x.ops, 0) <= fg.doc.ops.length - n ? fg.doc.steps : [];
  fg.doc.steps = [...steps, { what: label, ops: n, ...(rep ? { codes: [...new Set(ranked(rep).map((p) => p.code))] } : {}) }];
  fg.save();
}
const madeLine = (m) => `${m.name}: ${Object.entries(m).filter(([k]) => !['name', 'part'].includes(k)).map(([k, v]) => `${k} ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')}`;

// lite tools (RF_PROFILE=lite): short replies; returns null for tools it shares with the full profile as they are
async function callLite(name, a) {
  switch (name) {
    case 'guide': return text(liteGuide(a).text);
    case 'apply_ops': {
      const fg = openDoc(a.doc, { create: true }), prev = prevCodes(fg);
      let { ops: given, notes } = normalizeOps(a.ops, (fg.state.solids || []).map((x) => x.name), Object.keys(fg.state.materials || {}));
      given = expandKindEdits(given, fg.state.solids || [], notes, fg.state.shapes || []);
      notes.push(...fixBoneNames(given, (fg.state.bones || []).map((b) => b.name)));
      // add_part written as an op inside apply_ops (a 4B model did): expand it in place, in order
      let ops = given;
      if (given.some((o) => o.op === 'add_part')) {
        ops = [];
        for (const o of given) {
          if (o.op !== 'add_part') { ops.push(o); continue; }
          const { op, doc, ...pa } = o;
          const r = await addPart(new fg.constructor(a.doc, { ops: [...fg.doc.ops, ...ops] }), pa);
          ops.push(...r.ops); notes.push(`{op:'add_part'} ${r.made[0]?.part || pa.part} '${pa.name}' expanded (${r.ops.length} ops; add_part is also its own tool)`, ...r.notes);
        }
      }
      ops = newDefaults(ops, { glow: fg.state?.settings?.glowStrength === undefined });
      const auto = autoAudit(fg, ops);
      const { rep } = await fg.applyChecked([...ops, ...auto]);
      step(fg, `apply_ops ${given.map((o) => o.op + (o.name ? ' ' + o.name : '')).slice(0, 3).join(', ')}${given.length > 3 ? '...' : ''}`, ops.length + auto.length, false, rep);
      return text(liteReply(fg, rep, `ok: ${ops.length} ops added (${fg.doc.ops.length} in '${a.doc}').`, [notes.length ? `read as: ${notes.join('; ')}` : '', auto.length ? 'switched on mech_audit {root:"auto"}: check now reports parts that float' : ''], null, prev, 'apply_ops'));
    }
    case 'save_base': {
      const fg = openDoc(a.doc);
      if (!fg.doc.ops.length) throw new Error(`no model '${a.doc}' yet: build it first (new_model, then reshape), then save_base`);
      const rep = await fg.check({ flex: false });
      if (rep.score < 60) throw new Error(`'${a.doc}' scores ${rep.score}: fix its problems before saving it as a base (check lists them)`);
      // what save_base is for: a body no base covered. A word new_model already answers, a shipped base's name or one of
      // yours is not refused (115 refusals in 186 lite calls): the base is saved under a free name (want_2...), and the
      // reply says which. Only an unchanged copy of the base the model started from is refused: there is nothing to save.
      const asked = String(a.type || '').toLowerCase().trim(), want = baseWord(asked);
      const first = String((Array.isArray(fg.doc.steps) && fg.doc.steps[0]?.what) || '').replace(/^new_model\s+/, ''), fb = first ? findBase(first) : null;
      if (fb && JSON.stringify(newDefaults(fb.ops, { body: false })) === JSON.stringify(newDefaults(fg.doc.ops, { body: false }))) throw new Error(`save_base: '${a.doc}' is the '${fb.type}' base unchanged (it started from new_model {type:'${first}'}); change it first, or just use new_model {type:'${fb.type}'}`);
      const mine = yourBase(want), keep = !!(a.replace && mine && process.env.RF_BASES !== 'off');
      const name = keep ? want : freeBaseName(want, builtinWord);
      const shipped = listBases().find((b) => b.where === 'shipped' && [b.type, ...(b.aliases || [])].includes(want));
      const why = name === want ? '' : builtinWord(want) || RESERVED.includes(want) ? `'${want}' is a new_model type (new_model {type:'${want}'} builds it)` : shipped ? `'${want}' is a shipped base (${shipped.description.slice(0, 60)})`
        : mine ? `you already saved a base '${want}'${a.replace ? ' and this run started without saved bases' : '; replace:true overwrites it'}` : `'${want}' is another base's name`;
      const clips = (fg.state.clips || []).map((c) => c.name);
      const saved = saveBase({ type: name, aliases: a.aliases, description: a.description, ops: fg.doc.ops, from: a.doc, replace: keep });
      return text(`ok: saved base '${saved.type}'${why ? ` (not '${want}': ${why}; new_model {type:'${saved.type}'} starts from it)` : asked !== want ? ` (type '${asked}' read as '${want}')` : ''}${saved.aliases.length ? ` (also ${saved.aliases.join(', ')})` : ''}${saved.dropped ? ` (not ${saved.dropped.join(', ')}: already other bases)` : ''}: ${fg.doc.ops.length} ops, score ${rep.score}, clips ${clips.join(', ') || 'none'}. From now on new_model {doc, type:'${saved.type}'} starts from it.${clips.length ? '' : ' (It has no clips: new_model bases usually include idle/walk; add procedural_clip and save again with replace:true.)'}`);
    }
    case 'new_model': {
      const sc = scaffold(a.doc, a);
      const fg = openDoc(a.doc, { create: true });
      if (fg.doc.ops.length && !a.replace) throw new Error(`'${a.doc}' already exists (${fg.doc.ops.length} ops). new_model {doc:'${a.doc}', type, replace:true} starts it over; or pick a new name.`);
      // starting an existing doc over keeps a copy first (a small model once replaced someone's goblin by picking its name)
      let kept = null;
      if (fg.doc.ops.length) {
        try {
          const dir = path.join(MODELS, '.replaced'); fs.mkdirSync(dir, { recursive: true });
          kept = path.join(dir, `${a.doc}-${new Date().toISOString().replace(/[:.]/g, '-')}.rig.json`);
          fs.writeFileSync(kept, JSON.stringify(fg.doc, null, 1));
        } catch { kept = null; }
      }
      let { rep } = await fg.commitChecked(newDefaults(sc.ops, { body: false }));
      const made = [], notes = [];
      if (sc.notes?.length) notes.push(`species card read as: ${sc.notes.join('; ')}`);
      if (kept) notes.push(`the old '${a.doc}' is kept in ${path.relative(MODELS, kept).split(path.sep).join('/')}`);
      if (sc.parts.length || sc.after.length) {
        let ops = [];
        for (const p of sc.parts) { const r = await addPart(new (fg.constructor)(a.doc, { ops: [...fg.doc.ops, ...ops] }), p); ops = [...ops, ...r.ops]; made.push(...r.made); notes.push(...r.notes); }
        ({ rep } = await fg.applyChecked([...ops, ...sc.after]));
      }
      step(fg, `new_model ${a.type}`, fg.doc.ops.length, true, rep);
      return text(liteReply(fg, rep, `ok: '${a.doc}' is ${sc.summary} (${fg.doc.ops.length} ops).`, [made.length ? `made:\n${made.map((m) => '- ' + madeLine(m)).join('\n')}` : '', notes.length ? `notes: ${notes.join(' | ')}` : ''], sc.next));
    }
    case 'add_part': {
      const fg = existing(a.doc), prev = prevCodes(fg);
      const named = fixBoneNames([a], (fg.state.bones || []).map((b) => b.name));
      const { ops, made, notes } = await addPart(fg, a);
      notes.unshift(...named);
      const auto = autoAudit(fg, ops);
      const { rep } = await fg.applyChecked([...ops, ...auto]);
      step(fg, `add_part ${made[0]?.part || a.part} '${a.name}'`, ops.length + auto.length, false, rep);
      return text(liteReply(fg, rep, `ok: ${made[0]?.part || a.part} '${a.name}' added (${ops.length} ops).`, [`made:\n${made.map((m) => '- ' + madeLine(m)).join('\n')}`, notes.length ? `notes: ${notes.join(' | ')}` : ''], null, prev, 'add_part'));
    }
    case 'check': {
      const fg = existing(a.doc), r = await fg.check({ flex: true });
      if (a.detail) return text(briefReport(r));
      return text(liteReply(fg, r, `'${a.doc}':`));
    }
    case 'render': return call('render', { doc: a.doc, ...(a.view ? { views: 1, view: a.view } : {}), ...(a.clip ? { clip: a.clip, t: a.t ?? 0 } : {}) }, true);
    case 'get_doc': {
      const fg = openDoc(a.doc);
      if (a.ops) {
        const from = Math.max(0, a.from ?? 0), n = Math.min(80, a.count ?? 40), ops = fg.doc.ops.slice(from, from + n).map(showBody);
        return text(`ops ${from}..${from + ops.length - 1} of ${fg.doc.ops.length}:\n${ops.map((o, i) => `#${from + i} ${JSON.stringify(o)}`).join('\n')}`);
      }
      return text(outline(fg));
    }
    case 'undo': {
      const fg = existing(a.doc), n = Math.max(1, Math.round(a.n || 1)), steps = Array.isArray(fg.doc.steps) ? fg.doc.steps : [];
      const known = steps.reduce((s, x) => s + x.ops, 0) <= fg.doc.ops.length ? steps : [];
      if (known.length) {
        const gone = known.slice(-n), count = gone.reduce((s, x) => s + x.ops, 0);
        fg.doc.steps = known.slice(0, known.length - gone.length);
        fg.undo(count);
        return text(`took back ${gone.length} step(s) (${count} ops): ${gone.reverse().map((x) => x.what).join('; ')}. ${fg.doc.ops.length} ops left${fg.doc.steps.length ? `; last step now: ${fg.doc.steps[fg.doc.steps.length - 1].what}` : ''}.`);
      }
      const removed = fg.undo(n), list = Array.isArray(removed) ? removed : [];
      return text(`removed ${list.length} op(s): ${list.map((o) => o.op + (o.name ? ' ' + o.name : '')).join(', ')}; ${fg.doc.ops.length} left`);
    }
    case 'example': { const r = examples(ROOT, a.name, a.level); return text(typeof r === 'string' ? r : `${r.note}\nops:\n${r.ops.map((o) => JSON.stringify(o)).join('\n')}`); }
    case 'export_glb': {
      const fg = openDoc(a.doc);
      {
        const r = await fg.check({ flex: true });
        // a part that dips under the floor only DURING a clip (a boat rocking on water, a digger) is shown, not blocking;
        // under the floor at rest still blocks
        const clipOnlyLow = (p) => p.code === 'below-ground' && !/bind '/.test(String(p.msg || ''));
        // (info notes never block: a tri-budget note, a 4-vertex speck the build already dropped, an allowed overlap)
        const block = r.problems.filter((p) => p.severity === 'error' || (EXPORT_BLOCKERS.includes(p.code) && p.severity !== 'info' && !clipOnlyLow(p)));
        if (r.score < EXPORT_MIN_SCORE || block.length) return text(liteReply(fg, r, `not exported: '${a.doc}' ${r.score < EXPORT_MIN_SCORE ? `scores ${r.score} (needs ${EXPORT_MIN_SCORE}+)` : `has ${block.map((p) => p.code).join(', ')} (visible in the model)`}. Fix the parts the problems name (move, resize or re-key them), then export again; ${block.some((p) => p.severity === 'error') ? 'undo only takes back a step that broke something' : 'do not undo: these are warnings about parts you can adjust in place'}.`));
      }
      const res = await call('export_glb', { doc: a.doc, ...(a.rig ? { rig: a.rig } : {}), ...(a.skipClips ? { skipClips: a.skipClips } : {}), ...(a.scale != null ? { scale: a.scale } : {}), ...(a.textureFormat ? { textureFormat: a.textureFormat } : {}) }, true), j = JSON.parse(res.content[0].text);
      return text(`exported ${j.path} (${j.kb} KB, ${j.tris} tris, ${j.bones} bones, clips: ${j.clips.join(', ') || 'none'})${j.surface?.pace?.note ? `\n${j.surface.pace.note}` : ''}\nbefore you finish: compare the model with the task (get_doc lists what is there); add anything it asked for that is missing, then export again${j.clips.length ? '' : '\nnote: it has no animation; add_clip and export again if it should move'}${j.clips.length && unanimated(fg.state).length ? `\nnote: no clip moves ${unanimated(fg.state).slice(0, 4).map((b) => `'${b.name}'`).join(', ')}; if the task asked for that motion, add_clip and export again` : ''}`);
    }
    default: return null;
  }
}

// AI-facing output: keep short arrays (vectors, key frames, bone lists) on one line. Plain pretty-printing put every
// number of a 3-vector on its own line, so a 55-bone summary or a 5-op undo cost hundreds of lines of tokens.
const ELEM = String.raw`(?:-?\d[\d.]*(?:[eE][+-]?\d+)?|null|true|false|"[^"\n]{0,48}"|\[[^\[\]\n]*\])`;
const FLAT = new RegExp(String.raw`\[\s*(${ELEM}(?:,\s*${ELEM})*)\s*\]`, 'g');
function compactJSON(o) {
  let s = JSON.stringify(o, null, 1);
  for (let i = 0; i < 4; i++) { const t = s.replace(FLAT, (m, inner) => `[${inner.replace(/,\n\s*/g, ',')}]`); if (t === s) break; s = t; }
  return s;
}
// the contract in a reply: pass or the failing lines (the full table is in check)
const contractBrief = (rep) => (rep.contract ? { contract: rep.contract.pass ? `PASS ${rep.contract.passed}/${rep.contract.total}` : { pass: false, passed: `${rep.contract.passed}/${rep.contract.total}`, fails: rep.contract.lines.filter((l) => !l.pass) } } : {});
// render {clips, times, views: [...], frames}: the cells of a contact sheet, or null for an ordinary render.
// times are seconds; without them each clip gets `frames` (default 4) evenly spaced poses. At most 48 tiles, laid
// out by core/render.js sheetGrid.
function sheetCells(fg, a) {
  const views = Array.isArray(a.views) ? a.views : null, clips = a.clips ? [a.clips].flat() : null, times = a.times ?? null;
  if (!views && !clips && !times && !a.frames) return null;
  const known = fg.state.clips.map((c) => c.name);
  for (const c of clips || []) if (c && !known.includes(c)) { const h = closestName(c, known); throw new Error(`render: no clip '${c}'${h ? `; did you mean '${h}'?` : ` (clips: ${known.join(', ') || 'none'})`}`); }
  const rowsOf = clips && clips.length ? clips : [a.clip || ''], vs = views && views.length ? views : [a.view || '3/4'];
  const dur = (c) => fg.state.clips.find((x) => x.name === c)?.duration ?? 1;
  const grid = sheetGrid(rowsOf.map((c) => ({ clip: c, times: !c ? [0] : sheetTimes(dur(c), a) })), vs, a.width && a.height ? { width: a.width, height: a.height } : null);
  if (grid.cells.length > 48) throw new Error(`render: ${grid.cells.length} tiles is too many for one sheet (48 at most): ask for fewer clips, times or views`);
  return grid.cells.length < 2 && !views ? null : grid;
}
const text = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : compactJSON(o) }] });
// RF-139 short replies (apply_ops / set_ops / check): totals, the parts added or changed since the last build, and the
// warn/error problems; info problems are counted, not listed. verbose:true gives the whole listing as before.
// the last build's parts: name, tris and a cheap shape signature (a resize keeps the tris), null = not built in memory
const builtParts = (fg) => { const ps = fg._build?.result?.parts; if (!ps) return null; return ps.map((p) => { let s = 0; const P = p.positions || []; for (let i = 0; i < P.length; i += 7) s += P[i] * (1 + (i % 3)); return { name: p.name, tris: (p.indices?.length || 0) / 3, sig: Math.round(s * 1e4) }; }); };
function partsDelta(before, after) {
  if (!before || !after) return {};
  const was = new Map(before.map((p) => [p.name, p.tris])), now = new Set(after.map((p) => p.name));
  const added = after.filter((p) => !was.has(p.name)).map((p) => `${p.name} ${p.tris}`);
  const sig = new Map(before.map((p) => [p.name, p.sig]));
  const changed = after.filter((p) => was.has(p.name) && (was.get(p.name) !== p.tris || sig.get(p.name) !== p.sig)).map((p) => (was.get(p.name) !== p.tris ? `${p.name} ${was.get(p.name)}->${p.tris}` : `${p.name} ${p.tris} (reshaped)`));
  const gone = before.filter((p) => !now.has(p.name)).map((p) => p.name);
  const cut = (l) => (l.length > 16 ? [...l.slice(0, 16), `+${l.length - 16} more`] : l);
  return { ...(added.length ? { partsAdded: cut(added) } : {}), ...(changed.length ? { partsChanged: cut(changed) } : {}), ...(gone.length ? { partsRemoved: cut(gone) } : {}) };
}
// (no build of the old op list in memory, e.g. the worker was reloaded for a code change: the parts these ops name)
function partsTouched(ops, after) {
  if (!after || !ops?.length) return {};
  const names = new Set();
  for (const o of ops) {
    for (const k of ['name', 'target', 'tool', 'group', 'on']) if (typeof o?.[k] === 'string') names.add(o[k]);
    if (/shape|flesh|loft|mark/.test(o?.op || '') && !o.group) names.add('body');
  }
  const hit = after.filter((p) => names.has(p.name)).map((p) => `${p.name} ${p.tris}`);
  return hit.length ? { partsTouched: hit.length > 16 ? [...hit.slice(0, 16), `+${hit.length - 16} more`] : hit } : {};
}
function shortStats(stats, before, after, ops = null) {
  if (!stats) return stats;
  const { parts, partsOmitted, ms, ...rest } = stats;
  return { ...rest, parts: after ? after.length : (parts?.length || 0) + (partsOmitted || 0), ...(before ? partsDelta(before, after) : partsTouched(ops, after)) };
}
function shortProblems(problems = []) {
  const info = problems.filter((p) => p.severity === 'info'), codes = {};
  for (const p of info) codes[p.code] = (codes[p.code] || 0) + 1;
  return { problems: problems.filter((p) => p.severity !== 'info'), ...(info.length ? { info: { count: info.length, codes, note: 'info problems cost no score; verbose:true lists them' } } : {}) };
}
// RF-075 set_ops says what it took out ('#2 add_solid main'), and warns when an op of another kind took its place (a
// miscounted index silently overwrote a clip or a joint)
const opLabel = (o) => (o?.op || '?') + (o?.name ? ' ' + o.name : o?.id ? ' ' + o.id : o?.clip ? ' ' + o.clip : o?.bone ? ' ' + o.bone : '');
function setOpsSwap(prevAt, ops, at, prevN, nextN) {
  if (ops == null) return { replaced: `the whole list: ${prevN} ops -> ${nextN}` };
  const out = {};
  if (prevAt.length) out.removed = prevAt.map((o, k) => `#${at + k} ${opLabel(o)}`);
  if (ops.length && !prevAt.length) out.inserted = `${ops.length} op(s) at #${at}`;
  const was = prevAt.map((o) => o?.op).sort().join(','), now = ops.map((o) => o?.op).sort().join(',');
  if (prevAt.length && ops.length && was !== now) out.warning = `set_ops replaced ${prevAt.map((o, k) => `#${at + k} ${opLabel(o)}`).join(', ')} with ${ops.map(opLabel).join(', ')}: a different kind of op. If you meant to insert, put them back: set_ops {at:${at}, remove:${ops.length}, ops: [the removedOps below, then yours]}; get_doc {what:'ops', from:${Math.max(0, at - 2)}, count:6} shows the ops around #${at}`, out.removedOps = prevAt;
  return out;
}
const undoLines = (removed) => (Array.isArray(removed) ? removed : []).map((o) => o.op + (o.name ? ' ' + o.name : o.clip ? ' ' + o.clip : ''));

async function call(name, a, full = false) {
  if (LITE && !full) { const r = await callLite(name, a); if (r) return r; }
  if (name === 'new_model' || name === 'save_base') {
    const r = await callLite(name, a);
    // (their replies can point at lite guide topics the full guide does not have)
    r.content[0].text = r.content[0].text.replace(/ ?\(guide \{topic:'(?!bases|kit|lowpoly)\w+'\}\)/g, '');
    return r;
  }
  switch (name) {
    case 'guide': if (a.topic === 'kit') return text(kitCatalog({ module: a.module || null }));
      if (a.topic === 'bases') return text(liteGuide({ topic: 'bases' }).text);
      if (a.topic === 'lowpoly') return text(LOWPOLY_GUIDE);
      return text(a.parts ? partCatalog(a.parts === true ? null : [a.parts].flat()) : guideOps(a.ops));
    case 'add_part': {
      const fg = openDoc(a.doc);
      const { ops, made, notes } = await addPart(fg, a);
      const { rep } = await fg.applyChecked(ops);
      return text({ ok: true, ops: ops.length, made, ...(notes.length ? { notes } : {}), score: rep.score, problems: rep.problems, viewer: viewerUrl(a.doc) });
    }
    case 'deconstruct': {
      const o = { name: a.doc, replace: !!a.replace };
      for (const k of ['res', 'merge', 'maxShapes', 'rig', 'style', 'up', 'unit', 'height', 'yaw', 'detail', 'target', 'budget', 'details', 'surface', 'boards']) if (a[k] != null) o[k] = a[k];
      if (a.parts != null) o.maxParts = a.parts;
      if (a.mirror === false) o.mirror = false;
      if (a.carve === false) o.subtract = false;
      if (typeof a.plates === 'boolean') o.plates = a.plates;
      if (a.paint === false) o.paint = false;
      if (typeof a.symmetry === 'boolean') o.symmetry = a.symmetry;
      const file = path.isAbsolute(a.file) ? a.file : path.resolve(HOME, a.file);
      if (!fs.existsSync(file)) throw new Error(`no file '${a.file}' (looked at ${file})`);
      const r = await deconstructDoc(file, o);
      const png = fs.readFileSync(r.diff);
      return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: `${r.text}

doc '${r.name}' written (${r.ops.length} ops): render it, edit it like any doc (get_doc {what:'ops'} shows the steps). diff image: front | right side | top.` }] };
    }
    case 'look': {
      const fg = openDoc(a.doc);
      return text(asciiViews(await fg.build(), { views: !a.view || a.view === 'all' ? ['front', 'side', 'top'] : [a.view], by: a.by || 'bone', cols: a.cols || 56 }));
    }
    case 'list_docs': return text(docListing(listDocs(), a));
    case 'apply_ops': {
      const fg = openDoc(a.doc, { create: true });
      // the same repairs as the lite profile (a wrapped {new_skeleton:{...}}, bone for bones, roughness for rough, a gesture
      // kind as the op, kind:'crystal'): they only touch what would fail, and say what they did
      const { ops: given, notes } = normalizeOps(a.ops, (fg.state.solids || []).map((x) => x.name), Object.keys(fg.state.materials || {}));
      const ops = newDefaults(expandKindEdits(given, fg.state.solids || [], notes, fg.state.shapes || []), { glow: fg.state?.settings?.glowStrength === undefined });
      const before = builtParts(fg), { results, rep } = await fg.applyChecked(ops);
      return text({ ok: true, ops: fg.doc.ops.length, ...(notes.length ? { repaired: notes } : {}), results: results.map(compactResult), score: rep.score, ...contractBrief(rep), ...(a.verbose ? { stats: rep.stats, problems: rep.problems } : { stats: shortStats(rep.stats, before, builtParts(fg), ops), ...shortProblems(rep.problems) }), viewer: viewerUrl(a.doc) });
    }
    case 'get_doc': {
      const fg = openDoc(a.doc);
      const w = a.what || 'summary';
      if (w === 'summary') return text({ summary: fg.summary() });
      // RF-066 the op list in pages (a real doc's whole list is 70-90k chars): from/count, filtered by op kind and/or name
      const all = fg.doc.ops.map((o, i) => ({ i, o })), nm = a.name != null ? String(a.name).toLowerCase() : null;
      const kinds = a.op == null ? null : new Set([].concat(a.op).map(String));
      const hit = all.filter(({ o }) => (!kinds || kinds.has(o.op)) && (nm == null || [o.name, o.id, o.clip, o.bone, o.part].some((v) => typeof v === 'string' && v.toLowerCase().includes(nm))));
      const from = Math.max(0, Math.round(a.from ?? 0)), n = Math.max(1, Math.min(200, Math.round(a.count ?? 40))), page = hit.slice(from, from + n);
      const filt = kinds || nm != null ? ` matching${kinds ? ` op ${[...kinds].join('|')}` : ''}${nm != null ? ` name '${a.name}'` : ''}` : '';
      const range = page.length ? `ops ${from}..${from + page.length - 1} of ${hit.length}${filt}${filt ? ` (${all.length} in the doc; i is the op index)` : ''}` : `no ops at from ${from}: ${hit.length}${filt}`;
      const more = from + page.length < hit.length ? `; next page: from:${from + page.length} (count up to 200)` : '';
      const part = page.length < all.length ? '. A partial list: never send it back as set_ops {ops} without at (that replaces the WHOLE list); change one op with set_ops {at: i, ops:[...]}' : '';
      return text({ ...(w !== 'ops' ? { summary: fg.summary() } : {}), range: range + more + part, ops: page.map(({ i, o }) => ({ i, ...showBody(o) })) });
    }
    case 'set_ops': { const fg = openDoc(a.doc, { create: true }); // (a doc keeps building as it did when its own ops are sent back)
      const next = a.at == null ? a.ops : spliceOps(fg.doc.ops, a.ops, a.at, a.remove), prevAt = a.at == null ? [] : fg.doc.ops.slice(a.at, a.at + Math.max(0, Math.round(a.remove ?? 1)));
      const prevN = fg.doc.ops.length, swap = setOpsSwap(prevAt, a.at == null ? null : Array.isArray(a.ops) ? a.ops : [], a.at, prevN, next.length);
      const before = builtParts(fg), { rep } = await fg.commitChecked(newDefaultsOver(next, fg.doc.ops)); return text({ ok: true, ops: next.length, ...swap, score: rep.score, ...contractBrief(rep), ...(a.verbose ? { stats: rep.stats, problems: rep.problems } : { stats: shortStats(rep.stats, before, builtParts(fg), a.at == null ? null : [...(a.ops || []), ...prevAt]), ...shortProblems(rep.problems) }), viewer: viewerUrl(a.doc) }); }
    case 'undo': { const fg = openDoc(a.doc); const removed = fg.undo(a.n || 1); return text(a.verbose ? { ok: true, removed, ops: fg.doc.ops.length } : `removed ${undoLines(removed).length} op(s): ${undoLines(removed).join(', ')}; ${fg.doc.ops.length} left (verbose:true returns the removed ops in full)`); }
    case 'check': { const r = await openDoc(a.doc).check({ flex: true, ...(a.clips ? { clips: a.clips } : {}), ...(a.fast ? { fast: true } : {}), ...(a.lodClash ? { lodClash: a.lodClash } : {}) });
      // (info problems counted unless verbose; the full report keeps every table but only the 12 biggest parts' rows)
      if (a.verbose) return text(a.brief ? briefReport(r) : r);
      const sp = shortProblems(r.problems), r2 = { ...r, problems: sp.problems, ...(sp.info ? { info: sp.info } : {}) };
      if (a.brief) return text(briefReport(r2) + (sp.info ? `\n+ ${sp.info.count} info (${Object.entries(sp.info.codes).map(([k, v]) => `${k} ${v}`).join(', ')}): check {verbose:true} lists them` : ''));
      const ps = r.stats?.parts; return text({ ...r2, stats: ps && ps.length > 12 && !r.stats.partsOmitted ? { ...r.stats, parts: [...ps].sort((x, y) => y.tris - x.tris).slice(0, 12), partsOmitted: ps.length - 12 } : r.stats }); }
    case 'inspect': return text(await inspect(openDoc(a.doc), a));
    case 'import_clips': {
      const fg = openDoc(a.doc);
      const { ops, report } = await importClips(fg, a.from, { ...a, openDoc });
      if (!ops.length) return text({ ok: false, ...report, note: 'nothing to import (every clip was skipped)' });
      const { rep } = await fg.applyChecked(ops);
      return text({ ok: true, imported: ops.map((o) => o.name), ...report, score: rep.score, problems: rep.problems.filter((p) => p.code === 'clip-stretch' || p.severity !== 'info'), viewer: viewerUrl(a.doc) });
    }
    case 'render': {
      const rfg = openDoc(a.doc); // existence check
      // list: the renders made of this doc, each stamped with the op hash it showed; stale = the doc changed since
      if (a.list) { const cur = rfg.hash(), rows = listRenders({ doc: a.doc, hashOf: () => cur }); return text({ doc: a.doc, hash: cur, code: codeGen(), renders: rows.slice(0, 40).map((x) => ({ path: x.path, at: x.at, ...(x.clip ? { clip: x.clip, t: x.t } : {}), stale: x.stale, ...(x.staleBy ? { staleBy: x.staleBy } : {}) })), ...(rows.some((x) => x.stale) ? { note: `${rows.filter((x) => x.stale).length} of ${rows.length} are stale: they show an older op list than the doc has now${rows.some((x) => x.staleBy === 'code') ? ', or were drawn by older Rig Forge code (staleBy:\'code\': the build code changed since, so the same ops may look different now)' : ''}. Render again before judging from them.` } : {}) }); }
      const port = await ensureViewer();
      const o = { ...a, width: a.width || 1000, height: a.height || 750 };
      const jt = o.flex ? rfg.state.bones.find((b) => b.name === o.flex)?.joint : null;
      if (o.flex && o.deg == null && (jt?.type === 'hinge' || jt?.type === 'slide')) o.deg = o.axis === 1 ? (jt.min ?? (jt.type === 'hinge' ? -60 : -0.05)) : (jt.max ?? (jt.type === 'hinge' ? 60 : 0.05)); // a joint flexes to its own limit
      if (o.flex && o.deg == null) { const rom = romFor(rfg.state.bones.find((b) => b.name === o.flex) || o.flex); o.deg = rom ? (o.axis === 2 ? rom.twist || 40 : rom.bend) : 70; }
      // (in the pose being rendered: the clip at t, or every tile of a contact sheet)
      if (o.focus != null) { const cells = a.clip ? [{ clip: a.clip, t: a.t ?? 0 }] : (sheetCells(rfg, a)?.cells || []).filter((x) => x.clip); o.focus = await inspect(rfg, { what: 'focus', focus: o.focus, poses: cells.map((x) => ({ clip: x.clip, t: x.t })), ...(!sheetCells(rfg, a) && (a.views === 1 || (a.views == null && (a.view || a.yaw != null))) ? { view: a.view, yaw: a.yaw, pitch: a.pitch } : {}) }); } // -> {bones} or {box}
      o.hash = rfg.hash(); // refuse a viewer that serves another copy of this doc (would render blank)
      for (const [sk, d] of Object.entries(a.attach || {})) { // attached props: the socket must exist, the doc too (built now, like the model)
        const names = (rfg.state.sockets || []).map((s) => s.name);
        if (!names.includes(sk)) { const h = closestName(sk, names); throw new Error(`render attach: no socket '${sk}'${h ? `; did you mean '${h}'?` : names.length ? ` (sockets: ${names.join(', ')})` : ' (add_socket or template_sockets first)'}`); }
        await openDoc(d).glb();
      }
      // fast: the vertex-colour preview of a baked doc (no texture bake: bird renders were 6-11 s against ~1.7 s)
      if (a.fast && (rfg.state.settings.textures || 'vertex') === 'bake') o.textures = 'vertex';
      // a contact sheet: clips x times x views as tiles of ONE image (one viewer load instead of one render per pose)
      const sheet = sheetCells(rfg, a);
      if (sheet) {
        o.sheet = sheet.cells; o.cols = sheet.cols; o.views = 1; delete o.clip; delete o.t; delete o.view;
        if (!a.width) o.width = Math.min(2400, Math.max(800, sheet.cols * 420));
        if (!a.height) o.height = Math.min(2400, Math.max(450, sheet.rows * Math.round((o.width / sheet.cols) * 0.75)));
      }
      if (a.lod) await rfg.lodGlb(a.lod);
      // a baked texture over 1024 px is still decoding when headless Chrome takes its picture (a blank frame): draw it
      // from a 1024 bake, which is finer than the picture anyway
      if (!o.textures) o.textureSize = previewTextureSize(rfg.state.settings);
      await rfg.glb(null, o.textures ? { textures: o.textures } : o.textureSize ? { textureSize: o.textureSize } : {}); // build (+ bake) now, so headless Chrome's fixed time budget only covers loading the cached GLB
      let shot;
      try { shot = await render(port, a.doc, o); }
      catch (e) {
        // the viewer died or was never reachable: start a fresh one and try once more, inside the tool
        if (!/no rig-forge viewer answers/.test(e.message)) throw e;
        viewerP = null; viewerPort = null;
        shot = await render(await ensureViewer(), a.doc, o);
      }
      const { png, path: p } = shot;
      // (a bind pose without its flame or steam looks like a failed effect: say why)
      const atRest = sheet ? sheet.cells.some((c) => !c.clip) : !o.clip, unlit = atRest && rfg.state.bones.some((b) => b.hideAtRest);
      return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: `${p}\ndoc hash ${o.hash}${o.textures ? ' (vertex-colour preview: paint finer than the mesh shows only in a full render)' : o.textureSize ? ` (drawn with ${o.textureSize} px textures; export_glb writes the ${rfg.state.settings.textureSize} px ones)` : ''}${sheet ? `; sheet ${sheet.cols} x ${sheet.rows}: ${sheet.cells.map((c) => `${c.clip || 'bind'}@${c.t}`).filter((v, i, l) => l.indexOf(v) === i).join(', ')}` : ''}. render {doc, list:true} lists this doc's renders and marks the stale ones.${o.focus?.note ? ` Focus: ${o.focus.note}.` : ''}${unlit ? ' Effect parts are hidden at rest (the bind pose): render {clips:[...]} of the clip that plays them to see them.' : ''}` }] };
    }
    case 'paint_template': {
      const img = (f) => ({ type: 'image', data: fs.readFileSync(f).toString('base64'), mimeType: 'image/png' });
      const cOpts = { names: a.names, lineWidth: a.lineWidth, opacity: a.lineOpacity, paper: a.paper, gap: a.gap, rotate: a.rotate };
      if (a.recolor) { const c = await writeColoring(a.doc, path.join(MODELS, 'templates'), cOpts); return { content: [img(c.file), { type: 'text', text: compactJSON({ ok: true, files: c.files, coloring: c.opts, names: c.labels, print: c.print }) }] }; }
      const fg = openDoc(a.doc), r = await writeTemplate(fg, { size: a.size || 1024, outDir: path.join(MODELS, 'templates'), layout: a.layout || 'views', tris: a.tris || 600, coloring: cOpts, mirror: a.mirror ?? null });
      return { content: [img(r.files.template), img(r.files.look), ...(a.coloring ? [img(r.files.coloring)] : []), { type: 'text', text: compactJSON({ ok: true, pieces: r.json.charts.length, legend: r.json.legend.map((l) => `${l.label} ${l.color}`), files: r.files, howTo: r.json.howTo, ...(r.json.mirrorHowTo ? { mirror: r.json.mirrorHowTo } : {}), prompt: (a.layout || 'views') === 'views' ? 'Repaint this sheet of pictures of one 3D model (front, back, both sides, top, underneath, a face close-up). Keep every picture exactly where it is, the same shape and size, on the same square canvas, on the same plain grey; the same thing seen in two pictures gets the same colours. Flat colours, no cast shadows.' : 'Repaint this texture template for a 3D model. Keep every piece exactly where it is, the same shape and size, on the same square canvas; paint inside each piece only. Each colour is one part (see the names); leave out the outlines and names.' }) }] };
    }
    case 'papercraft': {
      const fg = openDoc(a.doc), r = await writePapercraft(fg, { outDir: path.join(MODELS, 'papercraft'), tris: a.tris || 600, size: a.size || 2048, split: a.split || 'region', tabs: a.tabs !== false, numbers: a.numbers !== false });
      const st = r.stats, png = await (await import('sharp')).default(r.files.sheet).resize(1024).png().toBuffer();
      return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: compactJSON({ ok: true, pieces: r.pieces.map((p) => `${p.name} (${p.tris})`), tris: st.tris, folds: st.folds, gluedEdges: st.cuts, tabs: st.tabs, printed19cm: st.printed19cm, printedNotBuilt: st.dropped.length, files: r.files }) }] };
    }
    case 'import_paint': {
      const fg = openDoc(a.doc);
      const dirs = { outDir: path.join(MODELS, 'templates'), texDir: path.join(MODELS, 'textures') };
      const r = a.from ? await importPaint(fg, path.resolve(HOME, a.from), { name: a.name || null, mix: a.mix ?? 1, keepLines: !!a.keepLines, adjust: a.adjust || null, align: a.align !== false, mirror: a.mirror === 'none' ? false : a.mirror ?? null, ...dirs })
        : await adjustPaint(fg, { name: a.name || null, adjust: a.adjust || null, reset: !!a.reset, ...dirs });
      const st = fg.state.settings, same = st.textures === 'bake' && st.paintTexture === r.op.paintTexture && (st.paintMix ?? 1) === (r.op.paintMix ?? 1);
      if (!same) { fg.apply(r.op); fg.save(); }
      const ck = path.join(dirs.texDir, `${r.op.paintTexture}.check.png`), check = fs.existsSync(ck) ? [{ type: 'image', data: (await (await import('sharp')).default(ck).resize(768).png().toBuffer()).toString('base64'), mimeType: 'image/png' }] : [];
      return { content: [...check, { type: 'text', text: compactJSON({ ok: true, texture: r.op.paintTexture, file: r.file, op: same ? 'already set' : r.op, atlasMatches: r.atlasMatches, ...(r.projected ? { projected: r.projected } : {}), printed: r.printed, ...(r.fit ? { fit: { moved: r.fit.moved, score: r.fit.score, score0: r.fit.score0 } } : {}), adjust: r.adjust, check: fs.existsSync(ck) ? ck : null, notes: r.notes, next: 'the image above is what was taken out of the painting with the template outlines in magenta: if the colours sit off the outlines, call import_paint {doc, adjust: {x, y, scale ...}} (no from) to move it; then render or export_glb' }) }] };
    }
    case 'import_texture': {
      const r = await importTexture(path.join(MODELS, 'textures'), a);
      return { content: [{ type: 'image', data: r.preview.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: compactJSON({ ok: true, texture: a.name, file: r.file, size: r.size, meanLuminance: r.mean, source: r.source, use: { op: 'add_material', name: `${a.name}_mat`, base: 'cloth', texture: a.name, textureScale: 0.08 } }) }] };
    }
    case 'export_glb': {
      const fg = openDoc(a.doc);
      const out = path.resolve(HOME, a.path || path.join('out', `${a.doc}.glb`)); // relative paths land in the work folder
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const surface = {}, ro = { ...(a.scale != null ? { scale: a.scale } : {}), ...(a.textureFormat ? { textureFormat: a.textureFormat } : {}), ...(a.textureQuality != null ? { textureQuality: a.textureQuality } : {}), rig: a.rig || null, skipClips: a.skipClips || null, ...(a.single != null ? { single: a.single } : {}), ...(a.tint ? { tint: a.tint } : {}) };
      const glb = await fg.glb(surface, ro);
      fs.writeFileSync(out, glb);
      const b = await fg.build();
      // physics: the shapes ride in the GLB; joints, limits and ignore pairs (no settled glTF home yet) go in a sidecar
      const { physics, destruction, meta, ...rest } = surface;
      if (meta) { const side = out.replace(/\.glb$/i, '') + '.meta.json'; fs.writeFileSync(side, JSON.stringify(meta, null, 1)); rest.meta = { sidecar: side, contract: meta.contract, ...(meta.moves ? { moves: meta.moves.map((m) => `${m.clip} ${m.moveRate ?? '-'} m/s`) } : {}) }; }
      if (destruction) { const side = out.replace(/\.glb$/i, '') + '.chunks.json'; fs.writeFileSync(side, JSON.stringify(destruction, null, 1)); rest.destruction = { sidecar: side, chunks: destruction.chunks.length, clips: Object.keys(destruction.clips) }; }
      let colliders;
      if (physics) {
        const side = out.replace(/\.glb$/i, '') + '.colliders.json';
        fs.writeFileSync(side, JSON.stringify(sidecar(a.doc, physics), null, 1));
        colliders = { ...rest.colliders, sidecar: side, ...(physics.merged ? { merged: physics.merged } : {}),
          bodies: physics.bodies.map((x) => `${x.name} ${x.shape.type} ${x.mass} kg`) };
        delete rest.colliders;
      }
      // LODs: embedded per add_lods.embed (reported), plus one complete GLB per level when files is on
      let lods;
      if (rest.lods) {
        const files = [];
        if (fg.state.lods.files !== false) for (const L of rest.lods.levels.slice(1)) {
          const f = out.replace(/\.glb$/i, '') + `_LOD${L.level}.glb`, bytes = await fg.lodGlb(L.level, null, ro);
          fs.writeFileSync(f, bytes);
          files.push({ level: L.level, path: f, kb: Math.round(bytes.byteLength / 1024) });
        }
        lods = { embed: rest.lods.embed, coverage: rest.lods.coverage, levels: rest.lods.levels.map((L) => ({ level: L.level, tris: L.tris, ...(L.deviation ? { maxDevMm: +(L.deviation.max * 1000).toFixed(1), p95DevMm: +(L.deviation.p95 * 1000).toFixed(1), worst: L.deviation.worstBone || L.deviation.worstPart, ...(L.deviation.flipped ? { flippedPct: +(L.deviation.flipped * 100).toFixed(2) } : {}) } : {}), ...(L.notes ? { notes: L.notes } : {}), ...(files.find((f) => f.level === L.level) ? { file: files.find((f) => f.level === L.level).path, kb: files.find((f) => f.level === L.level).kb } : {}) })) };
        delete rest.lods;
      }
      if (rest.soft?.live) rest.soft = { bones: rest.soft.bones, live: true, file: path.join(ROOT, 'web', 'soft.js'), use: "three.js: copy the file into the game, import { softBody } from './soft.js', const soft = softBody(gltf), then soft.update(dt) after mixer.update(dt). It starts off: soft.strength = 0.5 turns it on" };
      if (rest.webs) rest.webs = { parts: rest.webs.map((w) => `${w.part} ${w.picture.join('x')} ${w.alpha}`), file: path.join(ROOT, 'web', 'webs.js'), use: "three.js: copy the file into the game, import { websLook } from './webs.js', then websLook(gltf) once after loading and after castShadow is set: light from behind shines through the skin. Without it the web is an ordinary two-sided surface" };
      if (rest.clouds) rest.clouds = { parts: rest.clouds.map((w) => `${w.part} ${w.picture.join('x')} ${w.alpha}`), file: path.join(ROOT, 'web', 'clouds.js'), use: "three.js: copy the file into the game, import { cloudVolume } from './clouds.js', const clouds = cloudVolume(renderer, gltf, { sun: light }), then clouds.render(scene, camera, seconds) instead of renderer.render: true volume that bodies sink into; clouds.storm = 0..1 darkens it. Without it: the soft puffs that render shows" };
      if (rest.insides?.look) rest.insides = { ...rest.insides, look: undefined, file: path.join(ROOT, 'web', 'glow.js'), use: "three.js: copy the file into the game, import { glowLook } from './glow.js', const glow = glowLook(gltf), then glow.update(clipName, seconds) every frame after the mixer: the waves of glow_clip run through the skin and the lamps. Without it: the same glow, steady" };
      if (rest.people) rest.people = { files: ['people.js', 'people.jpg'].map((f) => path.join(ROOT, 'web', f)), use: "three.js: copy both files next to each other into the game, import { peopleLook } from './people.js', then await peopleLook(gltf) once after loading: skin, hair and cloth as render shows them. Without it: the same person in plain colours." };
      const sockets = rest.sockets; delete rest.sockets;
      const rigInfo = rest.rig; delete rest.rig;
      // the clip names the written GLB carries (a clip that moves nothing has no channels and is not in the file)
      const shipped = rigInfo?.rig === 'static' ? [] : rest.clips || fg.state.clips.map((c) => c.name).filter((n) => !(rigInfo?.skippedClips || []).includes(n));
      const empty = rest.emptyClips; delete rest.clips; delete rest.emptyClips;
      // how fast the game must move it so that the feet stay put (core/pace.js); never a reason for an export to fail
      if (rigInfo?.rig !== 'static') try { const P = await fg.pace(a.scale ?? 1), on = Object.fromEntries(Object.entries(P).filter(([n]) => shipped.includes(n))), say = paceNote(on); if (say) rest.pace = { ...on, note: say }; } catch {}
      return text({ ok: true, path: out, kb: Math.round(glb.byteLength / 1024), tris: b.stats.tris, bones: rigInfo?.rig === 'static' ? 0 : b.stats.bones, clips: shipped, ...(empty?.length ? { warning: `clip${empty.length > 1 ? 's' : ''} ${empty.map((n) => `'${n}'`).join(', ')} move${empty.length > 1 ? '' : 's'} nothing (no bone, scale or blend-shape channel), so the GLB does not carry ${empty.length > 1 ? 'them' : 'it'}. Key a bone that moves, remove_clip ${empty.length > 1 ? 'them' : 'it'}, or add holdRest: true to the add_clip: a clip that brings parts back to rest (a door shut) then holds the bones it keys.` } : {}), ...(rigInfo ? { rig: rigInfo } : {}), surface: rest, ...(colliders ? { colliders } : {}), ...(lods ? { lods } : {}), ...(sockets ? { sockets } : {}) });
    }
    default: throw new Error(`unknown tool ${name}`);
  }
}

// ---------- IPC ----------
process.on('message', async (m) => {
  if (!m || m.id == null) return;
  try {
    if (m.kind === 'list') return process.send({ id: m.id, result: { tools: TOOLS, models: MODELS } });
    if (m.kind === 'call') {
      const t0 = Date.now(), a = m.args || {};
      try {
        const result = m.name === 'feedback' ? feedbackNote(a) : await call(m.name, a);
        const err = result?.isError ? (result.content || []).map((c) => c.text || '').join(' ').slice(0, 400) : null;
        logCall({ t: new Date().toISOString(), tool: m.name, ms: Date.now() - t0, ok: !err, ...(a.doc ? { doc: a.doc } : {}), ...(err ? { error: err } : {}) });
        return process.send({ id: m.id, result });
      } catch (e) {
        logCall({ t: new Date().toISOString(), tool: m.name, ms: Date.now() - t0, ok: false, ...(a.doc ? { doc: a.doc } : {}), error: String(e.message).slice(0, 400) });
        throw e;
      }
    }
    process.send({ id: m.id, error: `unknown request ${m.kind}` });
  } catch (e) {
    process.send({ id: m.id, error: e.message });
  }
});
process.on('disconnect', () => process.exit(0)); // the front went away
ensureViewer().catch((e) => console.error('viewer:', e.message));
process.send({ kind: 'ready', pid: process.pid });
