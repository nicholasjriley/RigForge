// Build stand-alone Rig Forge packages to hand to testers: one zip per OS/CPU, each with its own Node runtime, so
// nothing needs installing first. Unzip, double-click Setup, use it from Claude Desktop / Cursor / LM Studio /
// Claude Code, then double-click Feedback and send the zip it makes.
//   node tools/make-portable.mjs [windows-x64 macos-arm64 ...]      (npm run portable)
// Default: every target but macos-arm64 (Apple silicon), which is built only when named.
// Output: dist/share/rig-forge-<version>-<target>.zip (+ the Claude Desktop .mcpb when dist/ has one).
// Works on any OS: Node runtimes come from nodejs.org (SHA-256 checked, cached in dist/cache); the zips are written
// by core/zip.js with Unix modes, so node and the launchers stay executable on macOS and Linux.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeZip, dirEntries, untgz } from '../core/zip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist'), CACHE = path.join(DIST, 'cache'), WORK = path.join(DIST, 'portable'), SHARE = path.join(DIST, 'share');
const NODE_LINE = 'latest-v24.x'; // Node LTS line the packages carry

const TARGETS = {
  'windows-x64': { node: 'win-x64', os: 'win32', cpu: 'x64' },
  'macos-arm64': { node: 'darwin-arm64', os: 'darwin', cpu: 'arm64' }, // Apple silicon (M1 and later)
  'macos-x64': { node: 'darwin-x64', os: 'darwin', cpu: 'x64' }, // Intel Macs
  'linux-x64': { node: 'linux-x64', os: 'linux', cpu: 'x64', libc: 'glibc' },
  'linux-arm64': { node: 'linux-arm64', os: 'linux', cpu: 'arm64', libc: 'glibc' },
};
const want = process.argv.slice(2).filter((a) => !a.startsWith('-'));
for (const t of want) if (!TARGETS[t]) throw new Error(`unknown target ${t}: ${Object.keys(TARGETS).join(', ')}`);
const targets = want.length ? want : Object.keys(TARGETS).filter((t) => t !== 'macos-arm64');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

async function fetchBuf(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
// SHASUMS256.txt of the Node line, then each file cached and checked against it
let sums = null, nodeVersion = null;
async function nodeFile(rel) {
  if (!sums) {
    const txt = (await fetchBuf(`https://nodejs.org/dist/${NODE_LINE}/SHASUMS256.txt`)).toString('utf8');
    sums = new Map(txt.trim().split('\n').map((l) => { const [h, f] = l.trim().split(/\s+/); return [f, h]; }));
    nodeVersion = [...sums.keys()].map((f) => /^node-(v[\d.]+)\.tar\.gz$/.exec(f)?.[1]).find(Boolean);
  }
  const name = rel.replace('{v}', nodeVersion);
  const want = sums.get(name);
  if (!want) throw new Error(`nodejs.org ${NODE_LINE} has no ${name}`);
  const f = path.join(CACHE, nodeVersion, name.replace(/\//g, '_'));
  if (fs.existsSync(f) && sha256(fs.readFileSync(f)) === want) return fs.readFileSync(f);
  process.stdout.write(`  downloading node ${name} ... `);
  const b = await fetchBuf(`https://nodejs.org/dist/${nodeVersion}/${name}`);
  if (sha256(b) !== want) throw new Error(`${name}: SHA-256 mismatch`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, b);
  console.log(`${Math.round(b.length / 2 ** 20)} MB, checksum ok`);
  return b;
}

const README = (t, dir) => {
  const win = t.os === 'win32', mac = t.os === 'darwin';
  const setup = win ? 'Setup.cmd' : mac ? 'Setup.command' : 'setup.sh', fb = win ? 'Feedback.cmd' : mac ? 'Feedback.command' : 'feedback.sh';
  const viewer = win ? 'Viewer.cmd' : mac ? 'Viewer.command' : 'viewer.sh';
  const cli = win ? 'rig-forge.cmd' : './rig-forge';
  return `RIG FORGE ${pkg.version} (${dir.replace(/^rig-forge-[\d.]+-/, '')}) - thanks for trying it!

Rig Forge lets an AI (Claude, Cursor, a local model in LM Studio...) build rigged, animated 3D models and export
them as GLB files for game engines. Everything it needs is in this folder, including its own Node.js.

1. MOVE THIS FOLDER where it will stay (Documents, say) before step 2. Your AI app will be pointed at it, so
   moving it later means running Setup again.

2. Double-click ${setup}.
${mac ? `   macOS blocks downloaded scripts the first time: right-click ${setup} > Open > Open. If it still refuses,
   open Terminal and run:  xattr -dr com.apple.quarantine <drag this folder here>  then try again.
` : ''}${win ? '   If Windows SmartScreen warns about it: "More info" > "Run anyway".\n' : ''}${!win && !mac ? `   (or in a terminal:  ./setup.sh)
` : ''}   It checks this computer, offers a small browser download if you have no Chrome or Edge (for model
   pictures), and asks before adding Rig Forge to each AI app it finds: Claude Desktop, Cursor, LM Studio, Gemini CLI, Antigravity.
   For Claude Code it prints the one command to run.

3. Restart your AI app and ask something like:
     "Use rig-forge to build a small cartoon goblin with a walk cycle and export it."
   Double-click ${viewer} to watch it work in your browser (http://localhost:8480): the model updates live
   as the AI builds. Your models and exports go to the RigForge folder in your home folder (models/, out/).
   The viewer also opens any Rig Forge doc (.rig.json) or glTF model (.glb) from your computer: drop the file
   on the page or use Open file. Press ? in the viewer for its controls.

4. When you are done, double-click ${fb}. It asks a few questions and makes one zip file (your answers, notes
   the AI left about problems, which tools failed, and your models if you say yes). Send that zip back.
   Nothing is ever sent automatically.

Other commands (in a terminal, in this folder):
  ${cli} doctor --render     check everything works, including a real render
  ${cli} config <app>        print the config for claude-desktop, claude-code, cursor, vscode or lm-studio
  ${cli} install-browser     download the headless browser for renders
${!win && !mac ? `
Linux: if renders say a library is missing (libnss3...), install it:  sudo apt-get install -y libnss3
` : ''}
Rig Forge is Apache-2.0 licensed (app/LICENSE). Node.js is MIT licensed (node/LICENSE).
`;
};

const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
function launchers(t) {
  if (t.os === 'win32') {
    // pause: 'always' keeps the window to read; 'error' only when it failed (the viewer exits at once when one runs)
    const run = (cmd, pause) => crlf(`@echo off\nsetlocal\ntitle Rig Forge ${cmd}\nset "RF_PORTABLE=1"\n"%~dp0node\\node.exe" "%~dp0app\\cli.js" ${cmd}\n${pause === 'always' ? 'echo.\npause\n' : 'if errorlevel 1 pause\n'}`);
    return {
      'rig-forge.cmd': crlf('@echo off\nsetlocal\nset "RF_PORTABLE=1"\n"%~dp0node\\node.exe" "%~dp0app\\cli.js" %*\n'),
      'Setup.cmd': run('setup', 'always'), 'Feedback.cmd': run('feedback', 'always'), 'Viewer.cmd': run('viewer', 'error'),
    };
  }
  const sh = '#!/bin/sh\nDIR="$(cd "$(dirname "$0")" && pwd)"\nRF_PORTABLE=1 exec "$DIR/node/node" "$DIR/app/cli.js" "$@"\n';
  const run = (cmd) => `#!/bin/sh\ncd "$(dirname "$0")" || exit 1\n./rig-forge ${cmd}\necho\nprintf 'Press Enter to close. '\nread _\n`;
  return t.os === 'darwin'
    ? { 'rig-forge': sh, 'Setup.command': run('setup'), 'Feedback.command': run('feedback'), 'Viewer.command': run('viewer') }
    : { 'rig-forge': sh, 'setup.sh': run('setup'), 'feedback.sh': run('feedback'), 'viewer.sh': run('viewer') };
}
const EXEC = /^(node\/node|rig-forge|[^/]+\.(command|sh))$/;

// app/: the npm package's files + production node_modules for THAT os/cpu (npm --os/--cpu picks sharp's binary)
function stageApp(t, appDir) {
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(appDir, { recursive: true });
  for (const f of [...pkg.files, 'package.json', 'README.md', 'LICENSE', 'NOTICE'].map((x) => x.replace(/\/$/, ''))) {
    const src = path.join(ROOT, f);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(appDir, f), { recursive: true });
  }
  fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ ...pkg, scripts: undefined }, null, 2));
  fs.writeFileSync(path.join(appDir, '.portable'), `rig-forge ${pkg.version} portable package\n`);
  const flags = [`--os=${t.os}`, `--cpu=${t.cpu}`, ...(t.libc ? [`--libc=${t.libc}`] : [])].join(' ');
  execSync(`npm install --omit=dev --ignore-scripts --no-audit --no-fund --no-package-lock ${flags}`, { cwd: appDir, stdio: ['ignore', 'ignore', 'inherit'] });
  fs.rmSync(path.join(appDir, 'node_modules', '.bin'), { recursive: true, force: true });
  const sharpBin = path.join(appDir, 'node_modules', '@img', `sharp-${t.os}-${t.cpu}`);
  if (!fs.existsSync(sharpBin)) console.warn(`  warning: no ${path.basename(sharpBin)} (import_texture won't work in this package)`);
  for (const d of fs.readdirSync(path.join(appDir, 'node_modules', '@img'))) // drop other platforms' binaries
    if (/^sharp-(libvips-)?(?!wasm)/.test(d) && !d.includes(`${t.os}-${t.cpu}`)) fs.rmSync(path.join(appDir, 'node_modules', '@img', d), { recursive: true, force: true });
}

fs.mkdirSync(SHARE, { recursive: true });
const made = [];
for (const name of targets) {
  const t = TARGETS[name], dir = `rig-forge-${pkg.version}-${name}`, root = path.join(WORK, dir);
  console.log(`${dir}`);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, 'node'), { recursive: true });
  // node runtime + its license
  const lic = untgz(await nodeFile('node-{v}-linux-x64.tar.gz')).find((f) => /^node-v[\d.]+-linux-x64\/LICENSE$/.test(f.name));
  fs.writeFileSync(path.join(root, 'node', 'LICENSE'), lic.data);
  if (t.os === 'win32') fs.writeFileSync(path.join(root, 'node', 'node.exe'), await nodeFile(`${t.node}/node.exe`));
  else {
    const bin = untgz(await nodeFile(`node-{v}-${t.node}.tar.gz`)).find((f) => /^node-v[\d.]+-[\w-]+\/bin\/node$/.test(f.name));
    fs.writeFileSync(path.join(root, 'node', 'node'), bin.data, { mode: 0o755 });
  }
  stageApp(t, path.join(root, 'app'));
  for (const [f, body] of Object.entries(launchers(t))) fs.writeFileSync(path.join(root, f), body, { mode: EXEC.test(f) ? 0o755 : 0o644 });
  const readme = README(t, dir);
  fs.writeFileSync(path.join(root, 'READ ME FIRST.txt'), t.os === 'win32' ? crlf(readme) : readme);
  const out = path.join(SHARE, `${dir}.zip`);
  const entries = dirEntries(root, dir, (rel) => (EXEC.test(rel) ? 0o755 : 0o644));
  const size = writeZip(out, entries);
  made.push({ out, size, files: entries.length });
  console.log(`  -> ${path.relative(ROOT, out)} (${Math.round(size / 2 ** 20)} MB, ${entries.length} files, node ${nodeVersion})`);
}
const mcpb = path.join(DIST, `rig-forge-${pkg.version}.mcpb`);
if (fs.existsSync(mcpb)) { fs.copyFileSync(mcpb, path.join(SHARE, path.basename(mcpb))); console.log(`  + ${path.basename(mcpb)} (Claude Desktop one-click, any OS)`); }
console.log(`\n${made.length} package(s) in ${path.relative(ROOT, SHARE)}/`);
