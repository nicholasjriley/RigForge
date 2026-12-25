# Installing Rig Forge

Rig Forge is an MCP server: your AI (Claude, Cursor, a local model in LM Studio...) gets tools to build rigged,
animated 3D models and export them as GLB files. It runs on Windows, macOS and Linux.

Only want to look first? [Download the viewer](https://github.com/nicholasjriley/RigForge/releases/latest/download/rig-forge-viewer.html) and double-click it: thirteen
finished models in one file, nothing to install.

There are two ways to get it:
- **A git clone** (the main route). Needs Node.js 20.9 or newer ([nodejs.org](https://nodejs.org)).
- **No Node.js?** Use a portable package or the Claude Desktop extension. Both bring their own Node.

Rig Forge is **not on npm yet**, so `npx rig-forge` does not work. See "npm (not published yet)" at the end.

For pictures of the model (the `render` tool) you also need a Chromium-based browser: Chrome, Edge, Chromium or Brave.
Without one, run `node cli.js install-browser` once.

## From a git clone
In a terminal:
```
git clone https://github.com/nicholasjriley/RigForge.git rig-forge
cd rig-forge
npm ci
node cli.js doctor --render
node cli.js setup
```
- `doctor --render` checks Node, the browser, a test build and a real render.
- `setup` asks before adding Rig Forge to each AI app it finds: Claude Desktop, Cursor, LM Studio, Gemini CLI and
  Antigravity. For Claude Code it prints the one command to run.
- The entry it writes runs this folder's own `node cli.js mcp`, so keep the folder where it is. If you move it, run
  `setup` again.
- `npm link` inside the folder puts the `rig-forge` command on your PATH. After that, `rig-forge doctor`,
  `rig-forge viewer` and the rest work from anywhere.
- A clone keeps its work (models, exported GLBs, renders) inside the folder. `RF_HOME` moves it (see "Where things
  go").

GitHub's "Download ZIP" works the same way: unzip it, then run the last three lines inside the folder. That copy keeps
its work in `~/RigForge` instead.

To update, run `git pull` and then `npm ci`. Your AI app picks up the new code the next time it starts Rig Forge.

## No Node.js: portable packages and the Claude Desktop extension

### Portable packages
Each zip has its own Node.js. Get yours from the [latest release](https://github.com/nicholasjriley/RigForge/releases/latest).
1. Unzip it and move the folder somewhere it will stay.
2. Double-click **Setup** (`Setup.cmd` on Windows, `Setup.command` on macOS, `setup.sh` on Linux). Setup checks the
   machine, offers the browser download, and asks before adding Rig Forge to each AI app it finds.

**Viewer** opens the live viewer, and **Feedback** packs a report to send back. `READ ME FIRST.txt` inside walks
through it.

| Package | For |
|---|---|
| `rig-forge-<v>-windows-x64.zip` | Windows 10/11 |
| [`rig-forge-0.7.1-macos-arm64.zip`](https://github.com/nicholasjriley/RigForge/releases/download/v0.7.1/rig-forge-0.7.1-macos-arm64.zip) | Macs with Apple silicon (M1 and later) |
| `rig-forge-<v>-macos-x64.zip` | Intel Macs |
| `rig-forge-<v>-linux-x64.zip` | Linux on x86-64 |
| `rig-forge-<v>-linux-arm64.zip` | Linux on ARM (Raspberry Pi 4/5 with a 64-bit OS, ARM servers) |

The Apple silicon package is not made for every release, so that link stays on the last version that has one. For the
newest version on such a Mac, use a git clone or one of the extensions.

Build them from a clone with `npm run portable` (on any OS); for Apple silicon, `npm run portable -- macos-arm64`. `node tools/portable-test.mjs <unzipped folder>` tests
one using only what is inside it.

### Claude Desktop extension
Download `rig-forge-<version>.mcpb` from the [latest release](https://github.com/nicholasjriley/RigForge/releases/latest) and double-click it, or go to Settings > Extensions > Install Extension. It asks for
a work folder (default `~/RigForge`) and a tool profile: `full`, or `lite` for small local models. Claude Desktop runs
it with its own Node. Build it from a clone with `npm run bundle`.

## Giving feedback
After trying it, run `node cli.js feedback` (or double-click **Feedback** in a portable package). It asks a few
questions and writes `RigForge-feedback-<date>.zip` in your Rig Forge folder. The zip holds:
- your answers and a system summary;
- notes the AI left with its `feedback` tool when something got in its way;
- which tool calls failed and why;
- your models, if you say yes.

Nothing is sent automatically. Send the zip to whoever gave you Rig Forge.

## 1. Connect it to your AI
`node cli.js setup` does this for you. To add one app by hand, `node cli.js config <client>` prints its entry with
this machine's paths. The clients are `claude-code`, `claude-desktop`, `cursor`, `vscode`, `gemini`, `antigravity` and
`lm-studio`; add `--lite` for small local models.

### Claude Code
`node cli.js config claude-code` prints the exact line. It looks like this.

macOS and Linux:
```
claude mcp add --scope user rig-forge -- node /path/to/rig-forge/cli.js mcp
```
Windows:
```
claude mcp add --scope user rig-forge -- "C:\Program Files\nodejs\node.exe" C:\path\to\rig-forge\cli.js mcp
```
A portable package's Setup prints the same line, pointing at its own Node.

### Claude Desktop, Cursor, LM Studio and others
Add this to the client's MCP config file, with your own path to the clone:
```json
{
  "mcpServers": {
    "rig-forge": { "command": "node", "args": ["/path/to/rig-forge/cli.js", "mcp"] }
  }
}
```
On Windows, write paths with doubled backslashes (`"C:\\path\\to\\rig-forge\\cli.js"`). If the app cannot find
`node`, give its full path as `command`; `node cli.js config <client>` prints both paths for you.

| Client | Config file |
|---|---|
| Claude Desktop | macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json` |
| Cursor | `~/.cursor/mcp.json` |
| Gemini CLI | `~/.gemini/settings.json` (or install the extension, below) |
| Antigravity | `~/.gemini/config/mcp_config.json` (or the plugin, below) |
| LM Studio | `~/.lmstudio/mcp.json` (Program tab > Install > Edit mcp.json) |
| VS Code | `.vscode/mcp.json`, using `"servers"` instead of `"mcpServers"` and adding `"type": "stdio"` |

**Small local models** (about 4B to 14B parameters): add `"env": { "RF_PROFILE": "lite" }`. That gives a short tool
set, a small guide and scaffolds. See [docs/LOCAL_AI.md](docs/LOCAL_AI.md).

### Gemini CLI
From a clone, `node cli.js setup` or `node cli.js config gemini` adds it to `~/.gemini/settings.json`.

There is also an extension zip, `rig-forge-gemini-<version>.zip`, in the [latest release](https://github.com/nicholasjriley/RigForge/releases/latest):
1. Unzip it, then double-click **Install.cmd** (Windows) or **Install.command** (Mac). Or run
   `gemini extensions install ./rig-forge` from the unzipped folder.
2. Gemini asks whether to trust the folder: answer `y`.
3. Start `gemini` and type `/mcp` to see rig-forge connected.

One zip serves every OS, and it needs Node.js on your PATH. Build it from a clone with `npm run gemini`.

### Google Antigravity (IDE and `agy`)
From a clone, `node cli.js setup` adds it, or paste what `node cli.js config antigravity` prints. In the IDE that goes
under agent panel > ... > MCP Servers > Manage MCP Servers > View raw config.

There is also a plugin zip, `rig-forge-antigravity-<version>.zip`, in the [latest release](https://github.com/nicholasjriley/RigForge/releases/latest). Unzip it, then either:
- run `agy plugin install ./rig-forge` (or double-click **Install.cmd** / **Install.command**), or
- in the IDE's agent chat, type `/plugin install <full path of the rig-forge folder>`.

The plugin needs Node.js 20+ on your PATH. Without Node, use a portable package: its Setup adds Rig Forge to
Antigravity using the package's own Node. Build the zip from a clone with `npm run antigravity`. These steps were
written from Antigravity's docs and have not yet been run in Antigravity itself.

## 2. Check it works
```
node cli.js doctor --render
```
This checks Node, the work folder, the browser, a test build and a real render. After `npm link`, the command is
`rig-forge doctor --render`. In a portable package, run `./rig-forge doctor --render` (`rig-forge.cmd` on Windows).

## 3. Use it
Ask your AI something like *"Use rig-forge to build a small cartoon goblin with a walk cycle and export it."* It calls
`guide` first. Then it builds, renders, checks and exports. It can start from one of 129 ready-made bases (an owl,
a tractor, a knight, a dragon...; see [docs/BASES.md](docs/BASES.md)).

**Watch it in the viewer:** `node cli.js viewer` (`rig-forge viewer` after `npm link`, or double-click **Viewer** in a
portable package) opens http://localhost:8480 in your browser. It starts the viewer first if no AI app has one
running. The model updates live as the AI works.

**Look at any model:** the viewer opens Rig Forge docs (`.rig.json`) and any glTF model (`.glb`). Pick one from the
Models list, use **Open file…**, or drop the file on the page. You can play its clips, check its skeleton, weights,
colliders, sockets and levels of detail, and save a screenshot. Press **?** in the viewer for the controls.

## Where things go
| | Default | Change with |
|---|---|---|
| Work folder (models, `out/` GLBs, renders) | a git clone: the clone itself; a portable package, the extensions or a Download ZIP: `~/RigForge` | `RF_HOME` |
| Models (`*.rig.json`) | `<work folder>/models` | `RF_MODELS` |
| Viewer port | 8480, or a free port if that is taken | `RF_PORT` |
| Browser for renders | found automatically | `RF_CHROME=/path/to/chrome` |
| GPU mode for renders | Windows `d3d11`, macOS default, Linux `swiftshader` (software) | `RF_ANGLE` |
| Tool profile | `full` | `RF_PROFILE=lite` |
| Helper threads for baked textures | up to 4 | `RF_THREADS=2`, or `0` for none |

The first run copies the example models in `examples/` into the models folder (see [docs/SHOWCASE.md](docs/SHOWCASE.md)).

## Troubleshooting
- **Renders fail or come back blank.** Try `RF_ANGLE=swiftshader` (software WebGL, which works without a GPU), or
  run `node cli.js install-browser`. The `look` tool gives text views of the model with no browser at all.
- **Linux: "can't start: this system lacks libnss3.so" (or similar).** A bare Ubuntu, Debian, WSL or container system
  lacks Chrome's libraries, and `doctor` and `install-browser` name the missing ones.
  - On Ubuntu/Debian, run `sudo apt-get install -y libnss3`. That was all a fresh WSL Ubuntu 26.04 needed; if more
    are missing, the message lists the rest.
  - Rig Forge adds `--no-sandbox` for you when it runs as root.
- **`import_texture` says it needs sharp.** Run `npm i sharp` in the rig-forge folder. Only that tool uses it.
- **Builds are slow.** Big organic models can take a minute or more, and fine voxel settings take longer.

## npm (not published yet)
Rig Forge will be on npm later. When it is, the one-line route will be:
```
claude mcp add --scope user rig-forge -- npx -y rig-forge mcp
```
Until then that line fails, because there is no `rig-forge` package on npm. Use a git clone or a portable package
instead. A copy installed from npm will keep its work in `~/RigForge`, and `config` will point the AI app at `npx`.

## Tested on
- Windows 11, Node 24, with Chrome (GPU) and with SwiftShader (software).
- Ubuntu 26.04 (WSL2, running as root), Node 24, with chrome-headless-shell from `install-browser` (SwiftShader).
- Portable packages:
  - The windows-x64 zip (0.6.0) and the linux-x64 zip (0.4.0) were unzipped and run end to end with only their own
    Node: setup config, the MCP tools, a render and the feedback zip.
  - The macOS zips (0.6.0) were checked for the right Node binary, executable launchers and image library, but not run.
- The 0.6.0 Claude Desktop, Gemini and Antigravity extensions each started their server and built, checked and
  exported a model, outside the apps themselves.
- macOS has not been tried by hand yet. `.github/workflows/ci.yml` runs the install test on macOS (Intel), Ubuntu and Windows.

## License
Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
