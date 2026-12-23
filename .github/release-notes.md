Rig Forge is an AI-first 3D modeling and rigging tool. Your AI app builds, rigs, animates and checks models through MCP, and exports GLB files.

## Which file do I need?

| You use | Download |
|---|---|
| Nothing yet, I just want to look | `rig-forge-viewer.html`, then double-click it. Thirteen models with their levels of detail and animation blends, no install |
| Claude Desktop | `rig-forge-0.7.1.mcpb`, then double-click it |
| Windows 10/11 | `rig-forge-0.7.1-windows-x64.zip` |
| Mac with Apple silicon (M1 and later) | `rig-forge-0.7.1-macos-arm64.zip` |
| Intel Mac | `rig-forge-0.7.1-macos-x64.zip` |
| Linux on x86-64 | `rig-forge-0.7.1-linux-x64.zip` |
| Linux on ARM | `rig-forge-0.7.1-linux-arm64.zip` |
| Gemini CLI | `rig-forge-gemini-0.7.1.zip` (needs Node.js) |
| Google Antigravity | `rig-forge-antigravity-0.7.1.zip` (needs Node.js) |

The Windows, Mac and Linux packages bring their own Node.js. Unzip one somewhere it can stay, then double-click **Setup**. With Node.js you can also use a git clone. All the steps are in [INSTALL.md](https://github.com/nicholasjriley/RigForge/blob/main/INSTALL.md).

The packages are not code-signed, so Windows or macOS may warn you the first time. `READ ME FIRST.txt` in each package says what to do. `SHA256SUMS.txt` lists the checksums.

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
