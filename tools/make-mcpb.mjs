// Build dist/rig-forge-<version>.mcpb: a one-click Claude Desktop extension (Claude Desktop ships its own Node on
// macOS and Windows, so users install nothing else). Stages the npm package's files + production node_modules, writes
// manifest.json (MCPB manifest 0.3), then packs with the official mcpb CLI.
//   node tools/make-mcpb.mjs            (npm run bundle)
// One bundle serves every platform: everything is JS/WASM; sharp gets its WebAssembly build added (see below).
// Renders need a Chromium browser on the machine, or `rig-forge install-browser` (`node cli.js install-browser`).
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const DIST = path.join(ROOT, 'dist'), STAGE = path.join(DIST, 'mcpb-stage');
const run = (c, cwd) => execSync(c, { cwd, stdio: 'inherit' });

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
for (const f of [...pkg.files, 'package.json', 'README.md', 'LICENSE', 'NOTICE'].map((x) => x.replace(/\/$/, ''))) {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(STAGE, f), { recursive: true });
}
const stagePkg = { ...pkg, optionalDependencies: undefined, scripts: undefined };
fs.writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify(stagePkg, null, 2));
run('npm install --omit=dev --no-audit --no-fund --no-package-lock', STAGE);
// sharp (pulled in by manifold-3d -> glTF-Transform functions; only import_texture uses it) has a native build for
// THIS machine only. Add its WebAssembly build, which sharp falls back to anywhere else, so one bundle reads pictures
// on every platform. npm skips it on install (cpu: wasm32), so copy it, plus its runtime, from this checkout.
for (const m of ['@img/sharp-wasm32', '@emnapi/runtime', 'tslib']) {
  const src = path.join(ROOT, 'node_modules', m), dst = path.join(STAGE, 'node_modules', m);
  if (!fs.existsSync(src)) { console.warn(`(no ${m} in ./node_modules: import_texture will only work on ${process.platform}-${process.arch}. Fix: npm i --no-save --force @img/sharp-wasm32)`); continue; }
  if (!fs.existsSync(dst)) fs.cpSync(src, dst, { recursive: true });
}

const manifest = {
  manifest_version: '0.3',
  name: 'rig-forge',
  display_name: 'Rig Forge',
  version: pkg.version,
  description: 'Build rigged, animated, game-ready 3D models (GLB) by describing them: skeletons, flesh, hard-surface parts, joints, clips, checks and renders.',
  long_description: 'Rig Forge is a 3D modeling and rigging tool made for an AI to drive. A model is a JSON list of operations; Rig Forge replays it into a skinned mesh, checks how it deforms, renders it, and exports a GLB for game engines. Start with the guide tool. Models are saved in your Rig Forge folder.',
  author: { name: 'Rig Forge' },
  keywords: pkg.keywords,
  ...(pkg.license ? { license: pkg.license } : {}),
  server: {
    type: 'node',
    entry_point: 'cli.js',
    mcp_config: {
      command: 'node',
      args: ['${__dirname}/cli.js', 'mcp'],
      env: { RF_HOME: '${user_config.work_folder}', RF_PROFILE: '${user_config.profile}', RF_CHROME: '${user_config.chrome}' },
    },
  },
  tools_generated: true,
  user_config: {
    work_folder: { type: 'directory', title: 'Work folder', description: 'Where models, exported GLBs and renders are saved.', default: '${HOME}/RigForge', required: true },
    profile: { type: 'string', title: 'Tool profile', description: "'full' (all tools, for large models like Claude) or 'lite' (13 short tools, for small local models).", default: 'full' },
    chrome: { type: 'file', title: 'Browser for renders (optional)', description: 'Only if renders say no browser was found: a Chrome, Chromium, Edge or Brave executable.', required: false },
  },
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: pkg.engines.node } },
};
fs.writeFileSync(path.join(STAGE, 'manifest.json'), JSON.stringify(manifest, null, 2));

const out = path.join(DIST, `rig-forge-${pkg.version}.mcpb`);
run(`npx -y @anthropic-ai/mcpb pack "${STAGE}" "${out}"`, ROOT);
console.log(`\nbundle: ${out}\nInstall: double-click it (or Claude Desktop > Settings > Extensions > Install Extension).`);
