Rig Forge is an AI-first 3D modeling and rigging tool. Your AI app builds, rigs, animates and checks models through MCP, and exports GLB files.

## Which file do I need?

| You use | Download |
|---|---|
| Nothing yet, I just want to look | `rig-forge-viewer.html`, then double-click it. Thirteen models with their levels of detail and animation blends, no install |
| Claude Desktop | `rig-forge-0.14.0.mcpb`, then double-click it |
| Windows 10/11 | `rig-forge-0.14.0-windows-x64.zip` |
| Mac with Apple silicon (M1 and later) | [`rig-forge-0.7.1-macos-arm64.zip`](https://github.com/nicholasjriley/RigForge/releases/download/v0.7.1/rig-forge-0.7.1-macos-arm64.zip) |
| Intel Mac | `rig-forge-0.14.0-macos-x64.zip` |
| Linux on x86-64 | `rig-forge-0.14.0-linux-x64.zip` |
| Linux on ARM | `rig-forge-0.14.0-linux-arm64.zip` |
| Gemini CLI | `rig-forge-gemini-0.14.0.zip` (needs Node.js) |
| Google Antigravity | `rig-forge-antigravity-0.14.0.zip` (needs Node.js) |

The Windows, Mac and Linux packages bring their own Node.js. Unzip one somewhere it can stay, then double-click **Setup**. With Node.js you can also use a git clone. All the steps are in [INSTALL.md](https://github.com/nicholasjriley/RigForge/blob/main/INSTALL.md).

There is no new package for Macs with Apple silicon in this release, so that link is the 0.7.1 one. For 0.14.0 on such a Mac, use a git clone or one of the extensions.

The packages are not code-signed, so Windows or macOS may warn you the first time. `READ ME FIRST.txt` in each package says what to do. `SHA256SUMS.txt` lists the checksums.

## New in 0.14.0

- Ropes, chains, reins, leashes and cables: `add_rope` ties a line at both ends, or hangs a weight on a free one. In every clip it sags, drags on the floor, slides over the body and goes tight, and it plays as ordinary bone rotation in any engine.
- Jumps, falls, somersaults and bodies in space: `airborne_clip` keeps the poses you give it and works out how the whole body travels and turns from its weight. A jump follows its arc, a tuck spins faster, and thrusters can push.
- Skin you can see into: `add_insides` shows bones, ribs, veins and organs through the skin of a cave fish, a glass frog or a ghost. Organs can glow and light the room, and `glow_clip` sends waves of light through the body (the waves play in three.js; other engines show a steady glow).
- Clouds, mist, smoke and steam: `add_cloud` makes a bank to lie on or a trail that streams behind. Any engine shows soft puffs; three.js can draw the same cloud as true volume.
- Wings, fans and sails from `add_membrane` can gather in folds as they close (`pleats`), or be crumpled metal foil.
- `render` has a dark room, to judge anything that glows.
- Four new examples: a lantern fish, a wrecking crane, an acrobat and a whale in a cloud.
- Models you saved with an earlier version build as they did.

## New in 0.13.0

- Realistic creature heads: `add_creature_head` with `style: 'real'` builds a head like an animal's skull, with a brow, lips, gums, uneven teeth, lids and an iris. Thirteen kinds, from a horned dragon and a tusked brute to a beaked one, a T. rex and an eyeless thing from the deep. Any two can be mixed.
- Those heads have moods. `face_clip` plays a snarl, fury, a frown, a sneer, a grin, fear and eight more, alone or laid into a clip you have. The lips lift off the teeth, the nose wrinkles, and brows, lids and jaw move with them. They are ordinary blend shapes, so they play in any engine.
- Feathered wings in one step: `add_feathered_wing` places about 250 painted feathers a wing, in six styles from eagle to angel, and they fan and fold by themselves. `wing_clip` flaps, glides, folds and displays them.
- Wing skin, fins and frills: `add_membrane` stretches a bat wing, a fin, an insect wing or a stained-glass pane between bones, and paints its veins and worn edge.
- Skin that changes over a body: `add_skin` shrinks bony plates into scales and pebbles, gives the belly broad scutes, creases the joints and can gild a part.
- Heroic, glamorous and imposing people, human or not: `add_person` with a `build`, a `face`, makeup, four new walks and closer clothes. Everyone is dressed, and these builds are for grown-ups only.
- Soft movement for hair, bellies, tails and hems, off unless you ask for it with `soft`.
- A new example, `dragon_moods`.
- Models you saved with an earlier version build as they did.

## New in 0.12.0

- Levels of detail now work for people. `add_lods` at a half, a quarter and a tenth turns a 16,000-triangle person into about 8,000, 4,000 and 1,600 triangles, with the same bones, clips and expressions. Before, every level kept about 90% of them. The lowest level is for people far away: it leaves out lashes, teeth and hems.
- A model you saved with `add_lods` on a person exports as it did. `check` points it out and gives the step that changes it (`people: true`).
- Six new examples: a detective, a skeleton butler, an orc, an alien ambassador, a three-headed dog and a duck family.

## New in 0.11.0

- The most lifelike people yet: `add_person` with `style: 'real'` has pores, freckles, stubble, strands of hair, woven cloth and stitched hems. In a three.js game, copy the two files that `export_glb` names; other engines show the same person in plain colors.
- A clip that only brings parts back to rest, such as a door shut or a lamp off, is now in the exported file. It used to be left out. `check` points out older clips that still need it (`holdRest: true`).
- `check` warns, with the fix, when a joint limit cuts off much of a move, such as a fan that stops after one turn. It no longer lists misses that are only rounding.
- `set_joint` with `kind: 'hinge'` now tells you that `hinge` is a `type`.
- Fixed: a contract's layering rules counted hidden parts as animated in clips that never touch them.
- Models you saved with an earlier version export the same shapes and motion. For some models with a contract, the list of animated bones in the file is corrected.

## New in 0.10.0

- Creature heads in one step: `add_creature_head` puts a finished dragon, lizard, crocodile, T. rex, dog, cat, bear, frog or horse head on any neck. The mouth opens and has teeth and a tongue, the eyes look around, the eyelids shut and the ears turn. A body can have two.
- `copy_body` repeats a finished body with its skin, joints, sockets and every clip: a herd, twins, a second head. Copies can be moved, turned, scaled, delayed and recolored.
- Exports can be scaled to the size you want, and baked textures can be saved as JPEG at a third to a fifth of the size. The reply also gives each walk's real speed, so feet don't slide in your game.
- `check` now notices a clip that takes a model under the floor, and a tire or steering wheel that faces the wrong way. Most come with the fix.
- Jaws and eyelids can be marked as such, so `check` no longer calls it a clash when they turn inside the head.
- One hat fits a whole cast: `add_socket` has a `scale`.
- 14 of the ready-made models and examples no longer dip under the floor in their clips.
- Fixed: a model exported as one mesh gave all its see-through parts the same opacity.

## New in 0.9.0

- Curved blades, straps, rims, crests and capes can be one smooth piece, with no notch at each bend. `add_solid` with `kind: 'tube'` now takes a `profile`: a blade, a sword, a strap or an outline of your own. The cutting edge can have its own color, and the ends can join into a ring.
- `check` points out a horn, blade or hoop built from straight pieces and suggests the single piece that replaces it. It does not change the score.
- The skeleton's ribs, the minotaur's nose ring, the hag's hair, the wraith's robe and the banshee's gown are smooth single pieces. One you saved with an earlier version gets the new shapes when it is built again.

## New in 0.8.0

- `add_person` makes more than humans: `species` puts 8 kinds of alien and 31 fantasy monsters (goblins, orcs, trolls, skeletons, demons and more) on the same body, clothes and skeleton.
- Formal wear and uniforms: tailcoat, tunic, waistcoat, gloves, tall hats and 15 trims such as medals, a bow tie or an apron.
- New people walk better. Feet roll from heel to toe, arms hang clear of the hips, and there are 12 manners of walking, picked from age, build and species. They can also run, stroll and turn on the spot. Tails, ears, trunks, wings and tentacles move along.
- Hands hang relaxed instead of flat, take the right shape in gestures, and can close round a handle of any thickness (`hand_clip` with `pose: 'grip'`).
- Tails, horns and hoses can be one smooth skin along a curve (`add_solid` with `kind: 'tube'`).
- Models you saved with an earlier version keep their old clips.

## New in 0.7.1

- Clothes on people from `add_person`: a sweater no longer pokes through the coat over it when an arm or shoulder moves, which showed most at low detail. A person you saved with a coat or jacket on builds slightly differently.
- The eagle's legs trail under its tail in flight and swing forward to strike; they were folded into its belly. The hummingbird's feet lie along its belly.
- The light viewer has the corrected eagle and fisherman.
- Exports with baked textures are faster, and the files are the same.

## New in 0.7.0

- `add_person` builds a believable person in one step: body, face, hands, hair, clothes, skeleton, clips and blend shapes, in natural, stylised and low-poly styles.
- 13 new ready-made starting models: six dinosaurs, an eagle, a songbird, a hummingbird, a kitten, a corn snake, a battle tank and an army truck. That makes 129.
- 16 new examples, among them tanks of three eras, a small army of RTS robots and pieces of a capsule hotel.
- A light viewer in one file: levels of detail side by side or by distance, ready-made animation blends, and your own GLBs.
- Layered clothes stay in order, so a jacket no longer comes through a hood.

Earlier changes are in [CHANGELOG.md](https://github.com/nicholasjriley/RigForge/blob/main/CHANGELOG.md).
