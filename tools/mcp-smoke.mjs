// Drives mcp/server.js like an MCP client would. node tools/mcp-smoke.mjs
// Builds models/wolf-smoke from scratch, renders, checks, exports. Prints a compact transcript.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
const srv = spawn(process.execPath, [path.join(root, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '', next = 1;
const waiting = new Map();
srv.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    waiting.get(m.id)?.(m); waiting.delete(m.id);
  }
});
const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args) => {
  const r = await rpc('tools/call', { name, arguments: args });
  const c = r.result.content;
  const txt = c.find((x) => x.type === 'text')?.text || '';
  const img = c.find((x) => x.type === 'image');
  return { err: r.result.isError, txt, img, json: (() => { try { return JSON.parse(txt); } catch { return null; } })() };
};

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
console.log('server:', init.result.serverInfo.name, init.result.protocolVersion);
const list = await rpc('tools/list', {});
console.log('tools:', list.result.tools.map((t) => t.name).join(', '));
const g = await tool('guide', {});
console.log('guide chars:', g.txt.length);

const doc = 'wolf-smoke';
fs.rmSync(path.join(root, 'models', `${doc}.rig.json`), { force: true });
// a deliberate mistake first: AI-friendly error?
const bad = await tool('apply_ops', { doc, ops: [{ op: 'new_skeleton', template: 'quadruped' }, { op: 'flesh_bone', bones: ['upperarm.L'], radius: 0.05 }] });
console.log('expected error ->', bad.txt);

const r1 = await tool('apply_ops', { doc, ops: [
  { op: 'new_skeleton', template: 'quadruped', params: { height: 0.75, length: 1.1, tailBones: 5 } },
  { op: 'add_shape', id: 'ribcage', kind: 'ellipsoid', center: 'chest.mid', radii: [0.17, 0.2, 0.3], blend: 0.08, color: 'fur', bone: 'chest' },
  { op: 'add_shape', id: 'belly', kind: 'ellipsoid', center: 'spine.mid', radii: [0.14, 0.15, 0.28], blend: 0.08, color: 'fur', bone: 'spine' },
  { op: 'add_shape', id: 'haunch', kind: 'ellipsoid', center: 'hips.mid', radii: [0.15, 0.16, 0.2], blend: 0.07, color: 'fur', bone: 'hips' },
  { op: 'flesh_bone', bones: ['neck'], radius: [0.11, 0.08], blend: 0.06, color: 'fur' },
  { op: 'add_shape', id: 'skull', kind: 'ellipsoid', center: 'head@0.25', radii: [0.1, 0.09, 0.12], blend: 0.04, color: 'fur', bone: 'head' },
  { op: 'add_shape', id: 'snout', kind: 'capsule', from: 'head@0.3', to: 'head.tail', radius: [0.06, 0.035], blend: 0.04, color: 'fur', bone: 'head' },
  { op: 'add_shape', id: 'nose', kind: 'sphere', center: 'head.tail', radius: 0.03, mode: 'paint', color: 'black' },
  { op: 'add_shape', id: 'ear.L', kind: 'cone', from: { at: 'head@0.1', offset: [0.06, 0.06, -0.02] }, to: { at: 'head@0.05', offset: [0.08, 0.17, -0.04] }, radius: 0.04, tipRadius: 0.006, blend: 0.02, color: 'fur', bone: 'head', mirror: true },
  { op: 'flesh_bone', bones: ['upperArm.L', 'upperLeg.L'], radius: [0.07, 0.045], color: 'fur', mirror: true },
  { op: 'flesh_bone', bones: ['lowerArm.L', 'lowerLeg.L'], radius: [0.04, 0.032], color: 'fur', mirror: true },
  { op: 'flesh_bone', bones: ['hand.L', 'foot.L', 'toes.L'], radius: [0.032, 0.035], color: 'grey', mirror: true },
  { op: 'flesh_bone', bones: ['tail_1', 'tail_2', 'tail_3', 'tail_4', 'tail_5'], radius: [0.05, 0.04], blend: 0.04, color: 'fur' },
  { op: 'add_shape', id: 'eye.L', kind: 'sphere', group: 'eyes', center: { at: 'head@0.28', offset: [0.055, 0.035, 0.06] }, radius: 0.018, color: 'gold', bone: 'head', mirror: true },
  { op: 'procedural_clip', kind: 'trot' },
  { op: 'procedural_clip', kind: 'wag' },
] });
console.log('apply_ops:', r1.err ? r1.txt : JSON.stringify({ score: r1.json.score, tris: r1.json.stats.tris, problems: r1.json.problems.map((p) => `${p.severity}:${p.code}:${p.msg}`) }, null, 1));

// v0.2: a mirrored solid + edit_solid, then set_ops must return the SAME full check (flex included) as apply_ops
const r2 = await tool('apply_ops', { doc, ops: [
  { op: 'add_solid', name: 'collar', kind: 'cylinder', from: { at: 'neck@0.3', offset: [0, -0.02, 0] }, to: { at: 'neck@0.3', offset: [0, 0.02, 0] }, radius: 0.12, segments: 12, color: 'leather', bone: 'neck' },
  { op: 'edit_solid', name: 'collar', translate: [0, 0.01, 0], set: { color: 'red' } },
] });
console.log('edit_solid:', r2.err ? r2.txt : `ok, results ${JSON.stringify(r2.json.results)}, score ${r2.json.score}`);
const opsNow = (await tool('get_doc', { doc, what: 'ops' })).json.ops.map(({ i, ...o }) => o);
const r3 = await tool('set_ops', { doc, ops: opsNow });
console.log('set_ops score', r3.json?.score, 'vs apply_ops score', r2.json?.score, r3.json?.score === r2.json?.score ? '(same)' : '(DIFFERENT)');
const ck = await tool('check', { doc });
console.log('check: flex top', ck.json.flex.slice(0, 3).map((f) => `${f.bone}@${f.deg}deg:${f.stretch}x`).join(' '), '| clips', ck.json.clips.map((c) => `${c.clip}:${c.stretch}x`).join(' '));

for (const [label, args] of [['shaded', {}], ['weights', { mode: 'weights' }], ['trot', { views: 1, clip: 'trot', t: 0.2, yaw: 70 }], ['flex', { views: 1, flex: 'upperLeg.L', yaw: 60 }]]) {
  const r = await tool('render', { doc, ...args });
  if (r.err) { console.log('render error', r.txt); continue; }
  const f = path.join(root, 'out', `${doc}-${label}.png`);
  fs.writeFileSync(f, Buffer.from(r.img.data, 'base64'));
  console.log('render', label, '->', f, Math.round(r.img.data.length * 0.75 / 1024), 'KB');
}
const ex = await tool('export_glb', { doc });
console.log('export:', ex.txt);
srv.stdin.end();
