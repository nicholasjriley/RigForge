// Test an UNZIPPED portable package the way a tester would use it, with nothing but what is inside it:
// its launcher (doctor --render, config), the MCP server launched exactly as `config` tells an AI app to, a few tool
// calls (feedback note, look, export_glb, render), then the feedback command. Work folder = a temp RF_HOME.
//   <pkg>/node/node[.exe] tools/portable-test.mjs <unzipped package folder> [--no-render]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const dir = path.resolve(process.argv[2] || '.'), noRender = process.argv.includes('--no-render');
const win = process.platform === 'win32';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-portable-'));
const env = { ...process.env, RF_HOME: home, RF_PORT: process.env.RF_PORT || '8494' };
for (const k of ['RF_MODELS', 'RF_DEV', 'RF_PROFILE', 'RF_PORTABLE']) delete env[k];
let fails = 0;
// on GitHub a failure is also an annotation: anyone can read those, the log needs a sign-in
const annotate = (what) => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=portable-test::${String(what).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`); };
const ok = (c, what) => { console.log(`${c ? ' ok ' : 'FAIL'}  ${what}`); if (!c) { fails++; annotate(what); } };
process.on('uncaughtException', (e) => { console.error(e); annotate(e.stack || e); process.exit(1); });
const launcher = path.join(dir, win ? 'rig-forge.cmd' : 'rig-forge');
const run = (...a) => execFileSync(launcher, a, { env, encoding: 'utf8', timeout: 240000, shell: win });

ok(fs.existsSync(launcher), `launcher ${path.basename(launcher)}`);
if (!win) ok((fs.statSync(launcher).mode & 0o111) && (fs.statSync(path.join(dir, 'node', 'node')).mode & 0o111), 'launcher and node are executable after unzip');
let doc = '';
try { doc = run('doctor', ...(noRender ? [] : ['--render'])); ok(true, 'doctor'); } catch (e) { doc = `${e.stdout || ''}${e.stderr || ''}`; ok(false, `doctor\n${doc.slice(-1500)}`); }
console.log(doc.trimEnd().split('\n').map((l) => `        ${l}`).join('\n'));
ok(doc.includes(path.join(dir, 'app')), 'runs the app inside the package');

const cfgOut = run('config', 'claude-desktop');
const entry = JSON.parse(cfgOut.slice(cfgOut.indexOf('{'))).mcpServers['rig-forge'];
ok(entry.command.startsWith(path.join(dir, 'node')), `config points the AI app at the bundled node: ${entry.command}`);

const srv = spawn(entry.command, entry.args, { env: { ...env, ...(entry.env || {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '', id = 0, errs = '';
const waiting = new Map();
srv.stderr.on('data', (d) => { errs += d; });
srv.stdout.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch { ok(false, `non-JSON on stdout: ${l.slice(0, 80)}`); } }
});
const rpc = (method, params = {}, ms = 180000) => new Promise((res, rej) => { const n = ++id; waiting.set(n, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); setTimeout(() => { if (waiting.delete(n)) rej(new Error(`${method} timed out`)); }, ms); });
const call = async (name, args = {}) => { const r = (await rpc('tools/call', { name, arguments: args })).result; return { r, err: r?.isError, txt: (r?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') }; };
try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'portable-test', version: '1' } });
  ok(init.result?.serverInfo?.name === 'rig-forge', 'MCP initialize');
  const names = (await rpc('tools/list')).result.tools.map((t) => t.name);
  ok(names.includes('feedback') && names.length >= 10, `${names.length} tools incl. feedback`);
  const fb = await call('feedback', { kind: 'missing', note: 'portable-test note', doc: 'robot_arm' }); ok(!fb.err && /noted/.test(fb.txt), 'feedback tool');
  const lk = await call('look', { doc: 'robot_arm' }); ok(!lk.err, 'look');
  const bad = await call('apply_ops', { doc: 'robot_arm', ops: [{ op: 'nope' }] }); ok(bad.err, 'a failing call is reported as an error');
  const ex = await call('export_glb', { doc: 'robot_arm' }); ok(!ex.err && fs.existsSync(path.join(home, 'out', 'robot_arm.glb')), 'export_glb into the work folder');
  if (!noRender) { const rd = await call('render', { doc: 'robot_arm', views: 1 }); const img = rd.r?.content?.find((c) => c.type === 'image'); ok(!rd.err && img?.data.length > 10000, `render ${rd.err ? rd.txt.slice(0, 160) : `${Math.round(img.data.length * 0.75 / 1024)} KB`}`); }
} catch (e) { ok(false, `${e.message}\n${errs.slice(-1200)}`); }
srv.stdin.end();
await new Promise((r) => { srv.on('exit', r); setTimeout(() => { srv.kill(); r(); }, 5000); });

const fo = run('feedback', '--yes');
const zip = /Saved (.+\.zip)/.exec(fo)?.[1];
ok(zip && fs.existsSync(zip), `feedback zip ${zip ? path.basename(zip) : fo.slice(0, 200)}`);
if (zip) { const z = fs.readFileSync(zip); ok(z.includes(Buffer.from('portable-test note')) || z.length > 1000, `feedback zip ${Math.round(z.length / 1024)} KB`); }

// the Viewer launcher's command: starts a viewer (browser opening switched off), which serves the models (+ the /api/agent routes the CLI agent shares)
{
  const vport = String(Number(env.RF_PORT) + 1);
  const v = spawn(launcher, ['viewer', '--port', vport], { env: { ...env, RF_NO_OPEN: '1' }, stdio: 'ignore', shell: win });
  let docs = null, prov = null;
  for (let i = 0; i < 40 && !docs; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { docs = await (await fetch(`http://localhost:${vport}/api/docs`)).json(); prov = await (await fetch(`http://localhost:${vport}/api/agent/providers`)).json(); } catch {}
  }
  ok(Array.isArray(docs) && docs.length >= 6, `viewer serves ${docs?.length ?? 0} models`);
  ok(prov?.providers && Object.keys(prov.providers).length >= 1, `agent API providers: ${Object.keys(prov?.providers || {}).join(', ')}`);
  if (win) execFileSync('taskkill', ['/pid', String(v.pid), '/t', '/f'], { stdio: 'ignore' }); else v.kill();
}
// the shipped bases come with the package
ok(fs.existsSync(path.join(dir, 'app', 'bases')) && fs.readdirSync(path.join(dir, 'app', 'bases')).filter((f) => f.endsWith('.json')).length >= 100, 'ships the 100+ bases');
ok(!fs.existsSync(path.join(dir, 'app', 'models')) && !fs.existsSync(path.join(dir, 'app', 'out')), 'nothing written inside the package');
try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(could not remove ${home}: ${e.code})`); }
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
