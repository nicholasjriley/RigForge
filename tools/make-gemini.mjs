// Build dist/rig-forge-gemini-<version>.zip: Rig Forge as a Gemini CLI extension (the Gemini counterpart of the Claude
// Desktop .mcpb). One zip serves every OS: everything is JS/WASM, Gemini CLI itself needs Node so `node` is on PATH.
//   node tools/make-gemini.mjs            (npm run gemini)
// Unzip, then `gemini extensions install ./rig-forge-gemini` (or double-click Install.cmd / Install.command, which
// does that). Gemini copies the extension into ~/.gemini/extensions, so the unzipped folder can be deleted afterwards.
// Renders need a Chromium browser on the machine, or `rig-forge install-browser` (Setup in the portable packages).
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeZip, dirEntries } from '../core/zip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist'), WORK = path.join(DIST, 'gemini-stage'), NAME = 'rig-forge-gemini';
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

// ${extensionPath} and ${/} (the path separator) are Gemini CLI's own variables
fs.writeFileSync(path.join(ext, 'gemini-extension.json'), JSON.stringify({
  name: 'rig-forge',
  version: pkg.version,
  description: 'Build rigged, animated, game-ready 3D models (GLB) by describing them: skeletons, flesh, hard-surface parts, joints, clips, checks and renders.',
  contextFileName: 'GEMINI.md',
  mcpServers: {
    'rig-forge': { command: 'node', args: ['${extensionPath}${/}cli.js', 'mcp'] },
  },
}, null, 2));
fs.writeFileSync(path.join(ext, 'GEMINI.md'), `# Rig Forge

You have the rig-forge tools: they build rigged, animated 3D models and export them as GLB game files.

- Call the \`guide\` tool first, and follow it. Build skeleton, then flesh, then render, then check, then export_glb.
- Start from one of the ready-made bases when one is close to what was asked for (see the guide).
- Look at your work with \`render\` (pictures) or \`look\` (text views) before you export, and run \`check\`.
- If a tool gets in your way (a bug, a missing op, a misleading error), note it with the \`feedback\` tool and carry on.
- Models are saved in the Rig Forge folder in the user's home folder (models/, out/). Say where the GLB went.
- The user can watch the model update live in the viewer at http://localhost:8480.
`);

const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
const files = {
  'Install.cmd': crlf(`@echo off
setlocal
title Install Rig Forge in Gemini CLI
where gemini >nul 2>nul
if errorlevel 1 (
  echo Gemini CLI was not found. Install it first, in a terminal:   npm install -g @google/gemini-cli
  echo Then double-click this file again.
  echo.
  pause
  exit /b 1
)
call gemini extensions uninstall rig-forge >nul 2>nul
call gemini extensions install "%~dp0rig-forge" --consent
echo.
echo If it asked about trusting the folder and you did not say y, run this again and say y.
echo Then start Gemini CLI ^(type gemini in a terminal^) and ask:
echo   Use rig-forge to build a small cartoon goblin with a walk cycle and export it.
echo.
pause
`),
  'Install.command': `#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v gemini >/dev/null 2>&1; then
  echo "Gemini CLI was not found. Install it first, in Terminal:   npm install -g @google/gemini-cli"
  echo "Then double-click this file again."
  printf 'Press Enter to close. '; read _; exit 1
fi
gemini extensions uninstall rig-forge >/dev/null 2>&1
gemini extensions install "$(pwd)/rig-forge" --consent
echo
echo "Done. Start Gemini CLI (type gemini in Terminal) and ask:"
echo "  Use rig-forge to build a small cartoon goblin with a walk cycle and export it."
echo
printf 'Press Enter to close. '
read _
`,
  'READ ME FIRST.txt': `RIG FORGE ${pkg.version} for Gemini CLI

Rig Forge lets an AI build rigged, animated 3D models and export them as GLB files for game engines.
This is the Gemini CLI extension (works on Windows, Mac and Linux). You need Gemini CLI, which needs Node.js 20 or newer:
    npm install -g @google/gemini-cli

1. Unzip this folder anywhere.
2. Install the extension, either way:
     - double-click Install.cmd (Windows) or Install.command (Mac), or
     - in a terminal:   gemini extensions install ./rig-forge
   Gemini asks "Do you want to trust this folder?": type y and press Enter.
   macOS blocks downloaded scripts the first time: right-click Install.command > Open > Open.
   Gemini copies the extension into your ~/.gemini folder, so you can delete this folder afterwards.
3. Start Gemini CLI (type  gemini  in a terminal) and ask something like:
     "Use rig-forge to build a small cartoon goblin with a walk cycle and export it."
   Type /mcp to see that rig-forge is connected. Models and exports go to the RigForge folder in your home folder.
   Watch the model update live at http://localhost:8480.

For model pictures (the render tool) you need Chrome, Edge or Chromium installed. Without one, the AI can still use
the look tool (text views).

To update: install the newer zip the same way. To remove:  gemini extensions uninstall rig-forge

Rig Forge is Apache-2.0 licensed (rig-forge/LICENSE).
`,
};
for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), f.endsWith('.cmd') || f.endsWith('.txt') ? crlf(body) : body, { mode: f.endsWith('.command') ? 0o755 : 0o644 });

const out = path.join(DIST, `${NAME}-${pkg.version}.zip`);
const entries = dirEntries(dir, NAME, (rel) => (/^Install\.command$/.test(rel) ? 0o755 : 0o644));
const size = writeZip(out, entries);
console.log(`\n${path.relative(ROOT, out)}: ${Math.round(size / 2 ** 20)} MB, ${entries.length} files\nInstall: gemini extensions install <unzipped>/rig-forge   (or double-click Install.cmd / Install.command)`);
