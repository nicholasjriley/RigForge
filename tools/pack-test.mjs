// What another person gets: `npm pack` this folder, install the tarball into an empty temp project (as npx would),
// then drive the INSTALLED copy: CLI doctor, and the MCP server over stdio (initialize, tools/list, guide, list_docs,
// look, export_glb, render). Its work folder is a temp RF_HOME, so nothing here is touched.
//   node tools/pack-test.mjs [--no-render] [--lite] [--keep]      (npm run test:pack)
//   node tools/pack-test.mjs --tarball rig-forge-0.3.0.tgz         test an already-packed tarball (e.g. on another OS)
//   node tools/pack-test.mjs --dir <folder>                        test an unzipped extension (.mcpb, Gemini, Antigravity)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(ROOT, 'out', 'test-logs'); // tests never write into the real call log
const argv = process.argv.slice(2), flag = (f) => argv.includes(f), opt = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-pack-'));
const home = path.join(tmp, 'work'), proj = path.join(tmp, 'proj');
let fails = 0;
// on GitHub a failure is also an annotation: anyone can read those, the log needs a sign-in
const annotate = (what) => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=pack-test::${String(what).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`); };
const ok = (c, what) => { console.log(`${c ? ' ok ' : 'FAIL'}  ${what}`); if (!c) { fails++; annotate(what); } };
process.on('uncaughtException', (e) => { console.error(e); annotate(e.stack || e); process.exit(1); });
const sh = (c, cwd) => execSync(c, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

let tgz = opt('--tarball');
const given = opt('--dir') && path.resolve(opt('--dir'));
if (given) ok(fs.existsSync(path.join(given, 'cli.js')), `${path.basename(given)} has cli.js`);
else if (tgz) tgz = path.resolve(tgz);
else {
  const packed = JSON.parse(sh(`npm pack --json --pack-destination "${tmp}"`, ROOT))[0]; // (GNU tar can't read C:\ paths)
  tgz = path.join(tmp, packed.filename);
  const files = packed.files.map((f) => f.path);
  for (const bad of ['models/', 'out/', 'data/', 'node_modules/', 'tools/', 'scifi/', 'gearfall/', 'refs/', '.git'])
    ok(!files.some((f) => f.startsWith(bad)), `tarball leaves out ${bad}`);
  for (const need of ['cli.js', 'server.js', 'mcp/server.js', 'mcp/host.js', 'core/paths.js', 'web/view.js', 'kit/index.mjs', 'examples/robot_arm.rig.json'])
    ok(files.includes(need), `tarball has ${need}`);
  console.log(`        ${files.length} files`);
}
if (!given) {
const kb = Math.round(fs.statSync(tgz).size / 1024);
ok(kb < 10240, `tarball ${path.basename(tgz)} is ${kb} KB`);

fs.mkdirSync(proj, { recursive: true });
fs.writeFileSync(path.join(proj, 'package.json'), '{"name":"rf-pack-probe","private":true}');
const t0 = Date.now();
sh(`npm install --no-audit --no-fund "${tgz}"`, proj);
ok(true, `npm install of the tarball (${Date.now() - t0} ms)`);
}
const inst = given || path.join(proj, 'node_modules', 'rig-forge');
const cli = path.join(inst, 'cli.js');
const env = { ...process.env, RF_HOME: home, RF_PORT: process.env.RF_PORT || '8491', RF_PROFILE: flag('--lite') ? 'lite' : '' };
delete env.RF_MODELS; delete env.RF_DEV;

// CLI
let doc;
try { doc = execSync(`"${process.execPath}" "${cli}" doctor${flag('--no-render') ? '' : ' --render'}`, { env, encoding: 'utf8', timeout: 180000 }); ok(true, 'rig-forge doctor'); }
catch (e) { doc = (e.stdout || '') + (e.stderr || ''); ok(false, `rig-forge doctor\n${doc.slice(-1500)}`); }
console.log(doc.trimEnd().split('\n').map((l) => `        ${l}`).join('\n'));
ok(!/hot reload on/.test(doc), 'installed copy runs without hot reload');
ok(fs.existsSync(path.join(home, 'models', 'robot_arm.rig.json')), 'first run seeds the examples into RF_HOME/models');

// MCP over stdio, through the installed bin
const srv = spawn(process.execPath, [cli, 'mcp'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '', id = 0, errs = '';
const waiting = new Map();
srv.stderr.on('data', (d) => { errs += d; });
srv.stdout.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    let m; try { m = JSON.parse(line); } catch { ok(false, `stdout line is not JSON-RPC: ${line.slice(0, 80)}`); continue; }
    if (m.id != null && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  }
});
const rpc = (method, params = {}, ms = 120000) => new Promise((res, rej) => {
  const n = ++id; waiting.set(n, res);
  srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  setTimeout(() => { if (waiting.delete(n)) rej(new Error(`${method} timed out`)); }, ms);
});
const call = async (name, args = {}, ms) => { const r = await rpc('tools/call', { name, arguments: args }, ms); return { r: r.result, err: r.result?.isError, txt: (r.result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') }; };
try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pack-test', version: '1' } });
  ok(init.result?.serverInfo?.name === 'rig-forge', `initialize -> ${init.result?.serverInfo?.name} ${init.result?.serverInfo?.version}`);
  srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const tl = await rpc('tools/list');
  const names = tl.result.tools.map((t) => t.name);
  ok(names.length >= 10, `tools/list: ${names.length} tools (${names.join(', ')})`);
  const g = await call('guide'); ok(!g.err && g.txt.length > 200, `guide (${g.txt.length} chars)`);
  const info = await call('info'); ok(/"hotReload": false/.test(info.txt) && info.txt.includes(home.replace(/\\/g, '\\\\')), 'info: no hot reload, models in RF_HOME');
  if (names.includes('list_docs')) { const l = await call('list_docs'); ok(/robot_arm/.test(l.txt), 'list_docs sees the seeded examples'); }
  const lk = await call('look', { doc: 'robot_arm' }); ok(!lk.err && lk.txt.length > 100, `look (text views, no browser): ${lk.err ? lk.txt.slice(0, 120) : 'ok'}`);
  if (names.includes('new_model')) { // lite: a model started from one of the shipped bases (bases/ must be in the package)
    const nb = await call('new_model', { doc: 'pt_owl', type: 'owl' }, 300000);
    ok(!nb.err && fs.existsSync(path.join(home, 'models', 'pt_owl.rig.json')), `new_model from the shipped 'owl' base: ${nb.txt.split('\n')[0].slice(0, 120)}`);
  }
  const ex = await call('export_glb', { doc: 'robot_arm' }, 300000);
  const glb = path.join(home, 'out', 'robot_arm.glb');
  ok(!ex.err && fs.existsSync(glb), `export_glb -> ${fs.existsSync(glb) ? `${glb} ${Math.round(fs.statSync(glb).size / 1024)} KB` : ex.txt.slice(0, 200)}`);
  if (!flag('--no-render')) {
    const rd = await call('render', { doc: 'robot_arm', views: 1 }, 180000);
    const img = rd.r?.content?.find((c) => c.type === 'image');
    ok(!rd.err && img && img.data.length > 10000, `render: ${rd.err ? rd.txt.slice(0, 200) : `${Math.round(img.data.length * 0.75 / 1024)} KB PNG`}`);
    if (img && flag('--keep')) fs.writeFileSync(path.join(tmp, 'render.png'), Buffer.from(img.data, 'base64'));
  }
} catch (e) { ok(false, `${e.message}\n${errs.slice(-1500)}`); }
srv.stdin.end();
await new Promise((r) => { srv.on('exit', r); setTimeout(() => { srv.kill(); r(); }, 5000); });
ok(!fs.existsSync(path.join(inst, 'models')) && !fs.existsSync(path.join(inst, 'out')) && !fs.existsSync(path.join(inst, 'data')), 'nothing written inside the installed package');

if (flag('--keep')) console.log(`kept ${tmp}`); else try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(could not remove ${tmp}: ${e.code})`); }
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
