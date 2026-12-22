// What a small local model pays to use rig-forge over MCP: the tool list it carries in every request, the guide, and the
// size of typical tool results. node tools/lite-measure.mjs [--profile=lite]   (~4 chars per token)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
const profile = (process.argv.find((a) => a.startsWith('--profile=')) || '').split('=')[1];
const env = { ...process.env, ...(profile ? { RF_PROFILE: profile } : {}) };
const srv = spawn(process.execPath, [path.join(root, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'ignore'], env });
let buf = '', next = 1;
const waiting = new Map();
srv.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); }
});
const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); return (r.result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') || JSON.stringify(r.error || r.result); };
const tok = (s) => Math.round(s.length / 4);
const row = (k, s) => console.log(`${k.padEnd(34)} ${String(s.length).padStart(7)} chars  ~${String(tok(s)).padStart(6)} tokens`);

await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'measure', version: '0' } });
const list = await rpc('tools/list', {});
const tools = list.result.tools;
console.log(`profile: ${profile || 'full'}; ${tools.length} tools: ${tools.map((t) => t.name).join(', ')}`);
row('tools/list (sent with every turn)', JSON.stringify(tools));
for (const t of tools) row(`  ${t.name}`, JSON.stringify(t));
const names = tools.map((t) => t.name);
if (names.includes('guide')) row('guide()', await tool('guide', {}));
const doc = 'zz_lite_measure';
fs.rmSync(path.join(root, 'models', `${doc}.rig.json`), { force: true });
const ops = [
  { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
  { op: 'add_bone', name: 'body', parent: 'root', head: [0, 0.5, 0], tail: [0, 0.5, 0.4] },
  { op: 'add_solid', name: 'hull', kind: 'box', center: [0, 0.6, 0], size: [1, 0.4, 1.8], bone: 'body' },
];
if (names.includes('apply_ops')) row('apply_ops (3 ops)', await tool('apply_ops', { doc, ops }));
if (names.includes('check')) { row('check full', await tool('check', { doc })); row('check brief', await tool('check', { doc, brief: true })); }
if (names.includes('get_doc')) row('get_doc summary', await tool('get_doc', { doc }));
row('get_doc summary (kit_hauler)', names.includes('get_doc') ? await tool('get_doc', { doc: 'kit_hauler' }) : '');
fs.rmSync(path.join(root, 'models', `${doc}.rig.json`), { force: true });
srv.kill();
process.exit(0);
