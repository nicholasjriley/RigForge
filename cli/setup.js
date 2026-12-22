// `rig-forge setup`: a guided first run for someone who was just handed Rig Forge. Checks the machine, offers the
// browser download, and offers to add Rig Forge to each AI app it finds (asking first, backing up the file).
// `rig-forge config <client>` prints the same entries without writing anything.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { ROOT, DEV, HOME, PORTABLE } from '../core/paths.js';

// How an MCP client should launch this copy: through npx when it came from npm (it lives under node_modules, and npx
// updates it); this exact node and cli.js for anything else: a git checkout, a portable package (RF_PORTABLE=1, set
// by its launchers), or a folder unzipped from GitHub's "Download ZIP" (no .git, and not on npm under this path).
export const fromNpm = (root = ROOT) => root.split(/[\\/]/).includes('node_modules');
export function mcpEntry(lite = false) {
  const env = lite ? { RF_PROFILE: 'lite' } : null;
  const local = DEV || PORTABLE || !fromNpm();
  const base = local ? { command: process.execPath, args: [path.join(ROOT, 'cli.js'), 'mcp'] }
    : process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', '-y', 'rig-forge', 'mcp'] }
      : { command: 'npx', args: ['-y', 'rig-forge', 'mcp'] };
  return { ...base, ...(env ? { env } : {}) };
}

// The JSON-config clients, where their file lives on this OS, and whether the app looks installed.
export function clients() {
  const home = os.homedir(), appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const claudeDirs = process.platform === 'darwin' ? [path.join(home, 'Library', 'Application Support', 'Claude')]
    : process.platform === 'win32' ? [
      path.join(appData, 'Claude'),
      // the Microsoft Store build keeps its roaming data inside its package folder
      ...(() => { try { return fs.readdirSync(path.join(local, 'Packages')).filter((d) => /^(Anthropic|Claude)/i.test(d)).map((d) => path.join(local, 'Packages', d, 'LocalCache', 'Roaming', 'Claude')); } catch { return []; } })(),
    ] : [path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude')];
  const claudeDir = claudeDirs.find((d) => fs.existsSync(d)) || claudeDirs[0];
  return [
    { id: 'claude-desktop', name: 'Claude Desktop', file: path.join(claudeDir, 'claude_desktop_config.json'), installed: fs.existsSync(claudeDir), key: 'mcpServers', lite: false },
    { id: 'cursor', name: 'Cursor', file: path.join(home, '.cursor', 'mcp.json'), installed: fs.existsSync(path.join(home, '.cursor')), key: 'mcpServers', lite: false },
    { id: 'gemini', name: 'Gemini CLI', file: path.join(home, '.gemini', 'settings.json'), installed: fs.existsSync(path.join(home, '.gemini')), key: 'mcpServers', lite: false },
    { id: 'antigravity', name: 'Google Antigravity', file: path.join(home, '.gemini', 'config', 'mcp_config.json'), installed: [path.join(home, '.gemini', 'antigravity'), path.join(home, '.gemini', 'config'), path.join(home, '.antigravity'), path.join(local, 'Programs', 'Antigravity'), '/Applications/Antigravity.app'].some((d) => fs.existsSync(d)), key: 'mcpServers', lite: false },
    { id: 'lm-studio', name: 'LM Studio', file: path.join(home, '.lmstudio', 'mcp.json'), installed: fs.existsSync(path.join(home, '.lmstudio')), key: 'mcpServers', lite: true },
  ];
}

export function printConfig(client = 'claude-desktop', lite = false) {
  const entry = mcpEntry(lite);
  if (client === 'claude-code') {
    const q = (s) => (/\s/.test(s) ? `"${s}"` : s);
    console.log(`claude mcp add --scope user rig-forge${lite ? ' --env RF_PROFILE=lite' : ''} -- ${[entry.command, ...entry.args].map(q).join(' ')}`);
    return;
  }
  if (client === 'vscode') {
    console.log('// .vscode/mcp.json in your workspace (or "MCP: Add Server" in the command palette)');
    console.log(JSON.stringify({ servers: { 'rig-forge': { type: 'stdio', ...entry } } }, null, 2));
    return;
  }
  const c = clients().find((x) => x.id === client);
  if (!c) { console.log(`unknown client '${client}': one of claude-desktop, claude-code, cursor, vscode, gemini, antigravity, lm-studio`); process.exitCode = 1; return; }
  console.log(`// ${c.file}  (merge into the file if it already has servers)`);
  console.log(JSON.stringify({ mcpServers: { 'rig-forge': entry } }, null, 2));
}

// Add (or replace) the rig-forge entry in a client's JSON config. Backs the old file up; refuses a file it can't parse.
export function addToClient(c, lite) {
  let cfg = {};
  if (fs.existsSync(c.file)) {
    const raw = fs.readFileSync(c.file, 'utf8');
    try { cfg = raw.trim() ? JSON.parse(raw) : {}; } catch (e) { throw new Error(`${c.file} is not valid JSON (${e.message}); not touching it. Add this by hand:\n${JSON.stringify({ [c.key]: { 'rig-forge': mcpEntry(lite) } }, null, 2)}`); }
    fs.copyFileSync(c.file, `${c.file}.before-rig-forge.bak`);
  }
  const had = !!cfg[c.key]?.['rig-forge'];
  cfg[c.key] = { ...(cfg[c.key] || {}), 'rig-forge': mcpEntry(lite) };
  fs.mkdirSync(path.dirname(c.file), { recursive: true });
  fs.writeFileSync(c.file, JSON.stringify(cfg, null, 2));
  return had ? 'replaced' : 'added';
}

export async function setup({ yes = false } = {}) {
  const tty = process.stdin.isTTY && !yes;
  const rl = tty ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
  const ask = async (q, def = true) => {
    if (!rl) return def;
    const a = (await rl.question(`${q} ${def ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase();
    return a ? a.startsWith('y') : def;
  };
  try {
    console.log(`\nRig Forge setup. Your models will be saved in ${HOME}\n`);
    const { findChrome, lddMissing, missingLibs } = await import('../core/render.js');
    let chrome = findChrome();
    if (chrome) console.log(`Renders will use: ${chrome}`);
    else if (await ask('No Chrome, Edge or Chromium found. Download a small headless browser for model pictures (about 100 MB)?')) {
      const { installBrowser } = await import('./browser.js');
      await installBrowser(); chrome = findChrome();
    } else console.log('Skipped: the AI can still use the look tool (text views). Run `rig-forge install-browser` any time.');
    const libs = lddMissing(chrome);
    if (libs.length) console.log(`\nNote: ${missingLibs(chrome, libs.map((l) => `error while loading shared libraries: ${l}:`).join(' ')).message}`);

    console.log('');
    const done = [];
    for (const c of clients()) {
      if (!c.installed) continue;
      if (!(await ask(`Add Rig Forge to ${c.name}?`))) continue;
      const lite = c.lite ? await ask(`  Use the lite tool set in ${c.name} (best for small local models)?`, true) : false;
      try { const how = addToClient(c, lite); console.log(`  ${how} in ${c.file}${fs.existsSync(`${c.file}.before-rig-forge.bak`) ? ' (old file kept as .before-rig-forge.bak)' : ''}`); done.push(c.name); }
      catch (e) { console.log(`  ${e.message}`); }
    }
    if (fs.existsSync(path.join(os.homedir(), '.claude.json')) || fs.existsSync(path.join(os.homedir(), '.claude'))) {
      console.log('\nClaude Code: run this once in a terminal:');
      printConfig('claude-code');
    }
    if (!done.length && !clients().some((c) => c.installed)) {
      console.log('No Claude Desktop, Cursor or LM Studio found. For another MCP app, use:');
      printConfig('claude-desktop');
    }
    console.log(`\n${done.length ? `Restart ${done.join(' and ')}, then ` : 'Then '}ask your AI something like:\n  "Use rig-forge to build a small cartoon goblin with a walk cycle and export it."`);
    console.log('Watch it work at http://localhost:8480 while it builds.');
    console.log('\nAfterwards, run `rig-forge feedback` (or the Feedback launcher) and send the zip it makes. Thank you!\n');
  } finally { rl?.close(); }
}
