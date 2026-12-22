// Build dist/rig-forge-antigravity-<version>.zip: Rig Forge as an Antigravity plugin (IDE and `agy` CLI): plugin.json +
// mcp_config.json (a Node stdio server, started with `node` and ${PLUGIN_ROOT}) + one skill. One zip serves every OS.
//   node tools/make-antigravity.mjs            (npm run antigravity)
// Unzip, then `agy plugin install ./rig-forge` (CLI) or `/plugin install <full path to the rig-forge folder>` in the
// IDE's agent chat. Antigravity copies the plugin into ~/.gemini/config/plugins. Needs Node on PATH (the portable
// packages bring their own Node and their Setup adds Rig Forge to Antigravity by absolute path instead).
// Renders need a Chromium browser on the machine, or `rig-forge install-browser` (Setup in the portable packages).
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeZip, dirEntries } from '../core/zip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist'), WORK = path.join(DIST, 'antigravity-stage'), NAME = 'rig-forge-antigravity';
const dir = path.join(WORK, NAME);
const run = (c, cwd) => execSync(c, { cwd, stdio: 'inherit' });

fs.rmSync(WORK, { recursive: true, force: true });
const ext = path.join(dir, 'rig-forge'); // the extension itself; the zip's launcher scripts sit beside it
fs.mkdirSync(ext, { recursive: true });
for (const f of [...pkg.files, 'package.json', 'README.md', 'LICENSE', 'NOTICE'].map((x) => x.replace(/\/$/, ''))) {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(ext, f), { recursive: true });
}
fs.writeFileSync(path.join(ext, 'package.json'), JSON.stringify({ ...pkg, optionalDependencies: undefined, scripts: undefined }, null, 2));
run('npm install --omit=dev --no-audit --no-fund --no-package-lock', ext);
// sharp's WebAssembly build, so import_texture works on every platform (same trick as make-mcpb.mjs)
for (const m of ['@img/sharp-wasm32', '@emnapi/runtime', 'tslib']) {
  const src = path.join(ROOT, 'node_modules', m), dst = path.join(ext, 'node_modules', m);
  if (!fs.existsSync(src)) { console.warn(`(no ${m} in ./node_modules: import_texture will only work on ${process.platform}-${process.arch})`); continue; }
  if (!fs.existsSync(dst)) fs.cpSync(src, dst, { recursive: true });
}
fs.rmSync(path.join(ext, 'node_modules', '.bin'), { recursive: true, force: true });

// ${PLUGIN_ROOT} expands in args (docs: args, cwd, env); the server key is namespaced as rig-forge_forge at runtime
fs.writeFileSync(path.join(ext, 'plugin.json'), JSON.stringify({
  $schema: 'https://antigravity.google/schemas/v1/plugin.json',
  name: 'rig-forge',
  displayName: 'Rig Forge',
  description: 'Build rigged, animated, game-ready 3D models (GLB) by describing them: skeletons, flesh, hard-surface parts, joints, clips, checks and renders.',
  version: pkg.version,
  license: pkg.license,
  keywords: pkg.keywords,
}, null, 2));
fs.writeFileSync(path.join(ext, 'mcp_config.json'), JSON.stringify({
  mcpServers: { forge: { command: 'node', args: ['${PLUGIN_ROOT}/cli.js', 'mcp'], timeoutSeconds: 600 } },
}, null, 2));
fs.mkdirSync(path.join(ext, 'skills', 'rig-forge'), { recursive: true });
fs.writeFileSync(path.join(ext, 'skills', 'rig-forge', 'SKILL.md'), `---
name: rig-forge
description: Build rigged, animated 3D models (GLB game assets) with the Rig Forge MCP tools. Use when asked to model, rig, animate, render or export a creature, vehicle, building or prop.
---

# Rig Forge

You have the Rig Forge MCP tools (the server is named rig-forge_forge): they build rigged, animated 3D models and export GLB files.

- Call the \`guide\` tool first, and follow it. Build skeleton, then flesh, then render, then check, then export_glb.
- Start from one of the ready-made bases when one is close to what was asked for (the guide lists them).
- Look at your work with \`render\` (pictures) or \`look\` (text views) before you export, and run \`check\`.
- If a tool gets in your way (a bug, a missing op, a misleading error), note it with the \`feedback\` tool and carry on.
- Models are saved in the Rig Forge folder in the user's home folder (models/, out/). Say where the GLB went.
- The user can watch the model update live in the viewer at http://localhost:8480.
`);

const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
const files = {
  'Install.cmd': crlf(`@echo off
setlocal
title Install Rig Forge in Antigravity
where agy >nul 2>nul
if errorlevel 1 (
  echo The agy command was not found. If you use the Antigravity IDE instead, see READ ME FIRST.txt ^(step 2^).
  echo.
  pause
  exit /b 1
)
call agy plugin uninstall rig-forge >nul 2>nul
call agy plugin install "%~dp0rig-forge"
echo.
echo Done. Start agy ^(or open Antigravity^) and ask: Use rig-forge to build a small cartoon goblin with a walk cycle and export it.
echo.
pause
`),
  'Install.command': `#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v agy >/dev/null 2>&1; then
  echo "The agy command was not found. If you use the Antigravity IDE instead, see READ ME FIRST.txt (step 2)."
  printf 'Press Enter to close. '; read _; exit 1
fi
agy plugin uninstall rig-forge >/dev/null 2>&1
agy plugin install "$(pwd)/rig-forge"
echo
echo "Done. Start agy (or open Antigravity) and ask: Use rig-forge to build a small cartoon goblin with a walk cycle and export it."
echo
printf 'Press Enter to close. '
read _
`,
  'READ ME FIRST.txt': `RIG FORGE ${pkg.version} for Antigravity

Rig Forge lets an AI build rigged, animated 3D models and export them as GLB files for game engines.
This is an Antigravity plugin (Antigravity IDE and the agy command line; Windows, Mac and Linux). It starts its server
with Node.js, so Node.js 20 or newer must be installed (nodejs.org). No Node? Use the Mac/Windows portable package
instead: its Setup adds Rig Forge to Antigravity using its own Node.

1. Unzip this folder anywhere. Keep the rig-forge folder inside it until the install is done.
2. Install the plugin:
     - Antigravity IDE: open the agent chat and type   /plugin install   followed by the full path of the rig-forge
       folder inside this one (or /plugin, then "Install from local directory...").
     - agy command line: double-click Install.cmd (Windows) or Install.command (Mac; right-click > Open the first
       time), or in a terminal:   agy plugin install ./rig-forge
3. Ask something like:
     "Use rig-forge to build a small cartoon goblin with a walk cycle and export it."
   Models and exports go to the RigForge folder in your home folder. Watch it live at http://localhost:8480.

If the plugin route gives you trouble, add the server by hand instead: in the IDE agent panel choose ... > MCP Servers >
Manage MCP Servers > View raw config and add:
   "rig-forge": { "command": "node", "args": ["<full path>/rig-forge/cli.js", "mcp"] }

For model pictures (the render tool) you need Chrome, Edge or Chromium installed. Without one the AI can still use the
look tool (text views).

To update: install the newer zip the same way. To remove:  agy plugin uninstall rig-forge

Rig Forge is Apache-2.0 licensed (rig-forge/LICENSE).
`,
};
for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), f.endsWith('.cmd') || f.endsWith('.txt') ? crlf(text) : text, { mode: f.endsWith('.command') ? 0o755 : 0o644 });

const out = path.join(DIST, `${NAME}-${pkg.version}.zip`);
const entries = dirEntries(dir, NAME, (rel) => (/^Install\.command$/.test(rel) ? 0o755 : 0o644));
const size = writeZip(out, entries);
console.log(`\n${path.relative(ROOT, out)}: ${Math.round(size / 2 ** 20)} MB, ${entries.length} files\nInstall: agy plugin install <unzipped>/rig-forge   (or /plugin install <path> in the IDE)`);
