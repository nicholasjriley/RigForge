// The look loop through the real MCP server: a contact sheet in one call, the bake-free preview, hash-stamped renders
// and the stale listing, guide {topic:'kit'}. Prints timings (one sheet against the same poses as single renders, a
// baked render against its fast preview). Needs a browser for renders (rig-forge doctor).  node tools/look-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
const srv = spawn(process.execPath, [path.join(root, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, RF_PORT: process.env.RF_PORT || '8497' } });
let buf = '', next = 1, fail = 0;
const waiting = new Map();
srv.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args) => { const t = Date.now(), r = await rpc('tools/call', { name, arguments: args }), c = r.result.content; return { ms: Date.now() - t, err: r.result.isError, txt: c.find((x) => x.type === 'text')?.text || '', img: c.find((x) => x.type === 'image') }; };
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fail++; };
await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'look-smoke', version: '0' } });

const doc = 'look-smoke';
fs.rmSync(path.join(root, 'models', `${doc}.rig.json`), { force: true });
const mk = await tool('apply_ops', { doc, ops: [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'procedural_clip', kind: 'trot' }, { op: 'procedural_clip', kind: 'idle' }, { op: 'settings', textures: 'bake', textureSize: 1024, maxTris: 6000 }] });
ok(!mk.err, `doc built (${mk.ms} ms)`);
const warm = await tool('render', { doc, views: 1 }); // first render pays the bake and the browser start
ok(warm.img && /doc hash [0-9a-f]{12}/.test(warm.txt), `render replies with the doc hash: ${warm.txt.split('\n')[1]?.slice(0, 60)} (${warm.ms} ms, bake + cold browser)`);
// the same 8 poses: eight single renders against one sheet
let singles = 0;
for (const clip of ['trot', 'idle']) for (let i = 0; i < 4; i++) singles += (await tool('render', { doc, views: 1, view: 'right', clip, t: i * 0.1 })).ms;
const sheet = await tool('render', { doc, clips: ['trot', 'idle'], frames: 4, views: ['right'] });
ok(sheet.img && /sheet 4 x 2/.test(sheet.txt) && !sheet.err, `contact sheet 2 clips x 4 poses in ONE call: ${sheet.ms} ms against ${singles} ms for 8 single renders (${(singles / sheet.ms).toFixed(1)}x)`);
const big = await tool('render', { doc, clips: ['trot'], times: [0, 0.2], views: ['right', 'front', 'top'] });
ok(big.img && /sheet 6 x 1/.test(big.txt), `clips x times x views: ${big.txt.split('\n')[1]?.slice(0, 90)}`);
ok((await tool('render', { doc, clips: ['nope'] })).err, 'an unknown clip in a sheet is an error that names the clips');
// bake-free preview: change the model, then look fast vs full
await tool('apply_ops', { doc, ops: [{ op: 'add_shape', id: 'spot', kind: 'sphere', center: 'chest.mid', radius: 0.12, mode: 'paint', color: 'red' }] });
const fast = await tool('render', { doc, views: 1, fast: true }), full = await tool('render', { doc, views: 1 });
ok(fast.img && /vertex-colour preview/.test(fast.txt) && fast.ms < full.ms, `after an edit, fast:true looks in ${fast.ms} ms, the baked render in ${full.ms} ms (${(full.ms / fast.ms).toFixed(1)}x)`);
// stale listing: the earlier renders show an older op list
const ls = await tool('render', { doc, list: true }), L = JSON.parse(ls.txt);
ok(L.renders.length >= 10 && L.renders.filter((x) => x.stale).length >= 9 && L.renders.filter((x) => x.stale === false).length === 2 && /stale/.test(L.note), `render list: ${L.renders.length} renders, ${L.renders.filter((x) => x.stale).length} stale after the edit, 2 current`);
const { renderInfo } = await import('../core/render.js');
const inf = renderInfo(fs.readFileSync(L.renders[0].path));
ok(inf && inf.doc === doc && inf.hash === L.hash, `the PNG itself carries {doc, hash}: ${JSON.stringify(inf)}`);
const kit = await tool('guide', { topic: 'kit' });
ok(/CHECK HERE BEFORE WRITING A HELPER/.test(kit.txt) && /twoLink/.test(kit.txt) && /trackUnit/.test(kit.txt) && /birdOps/.test(kit.txt) && kit.txt.length < 25000, `guide {topic:'kit'}: ${kit.txt.length} chars, lists twoLink, trackUnit, birdOps`);
for (const r of L.renders) fs.rmSync(r.path, { force: true });
fs.rmSync(path.join(root, 'models', `${doc}.rig.json`), { force: true });
console.log(fail ? `${fail} FAILED` : 'look smoke ok');
srv.kill();
process.exit(fail ? 1 : 0);
