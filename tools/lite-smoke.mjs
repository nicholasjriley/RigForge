// The lite MCP profile end to end, the way a small local model meets it: node tools/lite-smoke.mjs (npm run test:lite)
// Starts mcp/server.js with RF_PROFILE=lite, makes models with new_model, add_part and sloppy apply_ops, reads the
// replies a model would read, and cleans up after itself.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
// its own work folder (models/, out/, renders): never the checkout's or ~/RigForge, so nothing is left behind
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-lite-smoke-'));
const srv = spawn(process.execPath, [path.join(root, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, RF_PROFILE: 'lite', RF_HOME: home, RF_MODELS: path.join(home, 'models') } });
let buf = '', next = 1, fail = 0;
const waiting = new Map();
srv.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); const t = (r.result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n'); return (r.result?.isError ? 'ERROR: ' : '') + (t || JSON.stringify(r.error)); };
const ok = (c, m, detail = '') => { if (!c) { fail++; console.log('FAIL', m, detail.slice(0, 400)); } else console.log('ok  ', m); };
const DOCS = ['lite_smoke_bird', 'lite_smoke_gob', 'lite_smoke_basemk', 'lite_smoke_basenew', 'lite_smoke_gest', 'lite_smoke_g', 'lite_smoke_b', 'lite_smoke_v', 'lite_smoke_v2', 'lite_smoke_v3', 'lite_smoke_w', 'lite_smoke_w2', 'lite_smoke_hand'];
const clean = () => { for (const d of DOCS) { fs.rmSync(path.join(home, 'models', `${d}.rig.json`), { force: true }); fs.rmSync(path.join(home, 'out', `${d}.glb`), { force: true }); } };
clean();
await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'lite-smoke', version: '0' } });
const tools = (await rpc('tools/list', {})).result.tools;
ok(tools.some((t) => t.name === 'new_model') && !tools.some((t) => t.name === 'set_ops') && JSON.stringify(tools).length < 6000, `lite tool list: ${tools.length} tools, ${JSON.stringify(tools).length} chars`);
const g = await tool('guide', {});
ok(/START HERE: new_model/.test(g) && g.length < 7000, `quickstart ${g.length} chars, starts with new_model`);
ok(/not op names: create/.test(await tool('guide', { topic: 'parts', ops: ['create'] })), 'guide never answers empty');
ok(/Make it first: new_model/.test(await tool('add_part', { doc: 'lite_smoke_nothing', part: 'lamp', name: 'x', on: 'hull' })), 'add_part on a missing model says how to make it');
const v = await tool('new_model', { doc: 'lite_smoke_v', type: 'rover' });
ok(/score (99|100)/.test(v) && /4 wheels/.test(v) && /next: add to 'hull'/.test(v), 'new_model vehicle: animated base at 99', v);
const t = await tool('add_part', { doc: 'lite_smoke_v', part: 'turret', name: 'turret', on: 'hull', side: 'top' });
ok(/score (9[5-9]|100)/.test(t) && /gun turret_gun/.test(t) && /turret' has a joint but no clip moves it/.test(t), 'complete turret, and the hint says nothing animates it', t);
const l = await tool('add_part', { doc: 'lite_smoke_v', part: 'headlight', name: 'lamp', on: 'hull', side: 'front', uv: [0.8, 0.6], mirror: true });
ok(/lamp\.L/.test(l) && /lamp\.R/.test(l) && /read as 'lamp'/.test(l), 'mirrored lamp from the word headlight', l);
const c = await tool('apply_ops', { doc: 'lite_smoke_v', ops: JSON.stringify([{ op: 'add_clip', name: 'sweep', duration: 4, keys: { turret: [[0, 0], [2, 60], [4, 0]], turret_gun: [[0, 0], [2, -15], [4, 0]] } }]) });
ok(/ok: 1 ops added/.test(c) && /ops was a JSON string/.test(c) && /next: look/.test(c), 'sloppy apply_ops accepted and reported', c);
const look = await tool('look', { doc: 'lite_smoke_v', view: 'side' });
ok(/side view/.test(look) && /turret/.test(look), 'look returns a text view');
const e = await tool('export_glb', { doc: 'lite_smoke_v' });
ok(/^exported /.test(e) && fs.existsSync(path.join(home, 'out', 'lite_smoke_v.glb')), 'export passes the gate', e);
const w = await tool('new_model', { doc: 'lite_smoke_w', type: 'mech' });
ok(/score (99|100)/.test(w) && /walk/.test(w), 'new_model walker at 99', w);
const h = await tool('new_model', { doc: 'lite_smoke_hand', type: 'prop' });
ok(/score (99|100)/.test(h), 'new_model prop', h);
const bad = await tool('apply_ops', { doc: 'lite_smoke_hand', ops: [{ op: 'add_solid', name: 'sunk', kind: 'box', center: [0, -0.5, 0], size: [0.3, 0.3, 0.3], bone: 'body' }] });
ok(/below-ground|floating/.test(bad) && /next: (fix|this apply_ops brought)/.test(bad), 'a sunk, detached part is reported, pinned on the step that made it', bad);
const gate = await tool('export_glb', { doc: 'lite_smoke_hand' });
ok(/not exported: 'lite_smoke_hand' has .*(below-ground|floating)/.test(gate) && !fs.existsSync(path.join(home, 'out', 'lite_smoke_hand.glb')), 'export refuses a model with visible defects', gate);
// what a 4B model did on a cargo-crane task: a turret on the back face, a boom given a surface, an allow_overlap to
// silence a boom buried in the hull
const tb = await tool('add_part', { doc: 'lite_smoke_w', part: 'turret', name: 'rear_gun', on: 'hull', side: 'back', radius: 0.25 });
ok(/^ok: turret/.test(tb) && /stands on the top of 'hull' by that edge/.test(tb), 'a turret given the back face stands on the top by the back edge', tb);
await tool('new_model', { doc: 'lite_smoke_v2', type: 'truck', wheels: 6, size: [1.8, 0.8, 4] });
const bm = await tool('add_part', { doc: 'lite_smoke_v2', part: 'boom', name: 'crane', on: 'hull', side: 'top', uv: [0.5, 0.2], length: 2.2, stages: 1, size: [0.24, 0.3] });
ok(/^ok: boom/.test(bm) && /score (9\d|100)/.test(bm), 'a boom given on/side stands on that surface', bm);
const wh = await tool('add_part', { doc: 'lite_smoke_hand', part: 'wheel', name: 'castor', on: 'main', side: 'left', uv: [0.5, 0.3], radius: 0.12, width: 0.08 });
ok(/^ok: wheel/.test(wh) && /axle/.test(wh), 'a wheel given a side stands off it on an axle', wh);
const ao = await tool('apply_ops', { doc: 'lite_smoke_v', ops: [{ op: 'allow_overlap', a: 'crane_body', b: 'hull', why: 'attached', max: 260423917 }] });
ok(/would hide a real collision/.test(ao), 'lite refuses an allow_overlap that would hide a collision', ao);
// a creature with rigid parts on it: no auto audit (the parts hang on the skin)
const cr = await tool('new_model', { doc: 'lite_smoke_w2', type: 'humanoid' });
const pl = await tool('add_part', { doc: 'lite_smoke_w2', part: 'plates', name: 'chest_plate', on: 'chest', side: 'front', size: [0.25, 0.2], nu: 2 });
ok(/score (9[5-9]|100)/.test(cr) && !/floating/.test(pl) && !/mech_audit/.test(pl), 'plates on a creature: no false floating report', pl);
// the 4B cargo-crane sequence: a turret 'on the back' as a crane base, a boom on its top
await tool('new_model', { doc: 'lite_smoke_v3', type: 'vehicle', wheels: 6, size: [2.5, 3, 5] });
await tool('add_part', { doc: 'lite_smoke_v3', part: 'turret', name: 'crane_base', on: 'hull', side: 'back' });
const cb = await tool('add_part', { doc: 'lite_smoke_v3', part: 'boom', name: 'crane_boom', on: 'crane_base', side: 'top' });
ok(/^ok: boom/.test(cb) && !/overlap|clash/.test(cb.split('next:')[0]), 'a boom on a crane-base turret on the back: clear of the hull', cb.split('\n').slice(0, 4).join(' / '));
// the 4B walker: plates on the side where the thighs swing
const wp = await tool('add_part', { doc: 'lite_smoke_w', part: 'plates', name: 'side_plates', on: 'hull', side: 'left' });
ok(/^ok: plates/.test(wp) && !/clash|overlap/.test(wp.split('next:')[0]), 'side plates on a walker clear the swinging thighs', wp.split('\n').slice(0, 4).join(' / '));
const ap = await tool('apply_ops', { doc: 'lite_smoke_v2', ops: [{ op: 'add_part', part: 'antenna', name: 'whip', on: 'hull', side: 'top', uv: [0.8, 0.9] }, { op: 'add_clip', name: 'idle', duration: 2, keys: { 'wheel_f.L': [[0, 0], [2, 0]] } }] });
ok(/^ok: /.test(ap) && /expanded/.test(ap), 'add_part written as an op inside apply_ops is expanded', ap.split(String.fromCharCode(10)).slice(0, 3).join(' / '));
// a small model's buggy in LM Studio: seats, then a mirrored turret on the middle of the deck (two turrets in one
// place, 67 overlaps, FIX ops narrowing the turret to +-1 deg), then wheel clips with guessed bone names
await tool('new_model', { doc: 'lite_smoke_b', type: 'buggy' });
await tool('add_part', { doc: 'lite_smoke_b', part: 'container', name: 'seat_box', on: 'hull', side: 'top', uv: [0.7, 0.4], size: [0.4, 0.4, 0.5], mirror: true });
const bt = await tool('add_part', { doc: 'lite_smoke_b', part: 'turret', name: 'turret', on: 'hull', side: 'top', mirror: true });
ok(/score (99|100)/.test(bt) && /mirror made ONE/.test(bt) && /nearest free spot/.test(bt), 'a mirrored turret on a deck with seats: one turret, moved clear of them', bt);
const bw = await tool('apply_ops', { doc: 'lite_smoke_b', ops: [{ op: 'add_clip', name: 'spin', duration: 2, keys: { wheel_fl: [[0, 0], [2, 360]], wheel_front_right: [[0, 0], [2, 360]] } }] });
ok(/read as 'wheel_f\.L'/.test(bw) && /read as 'wheel_f\.R'/.test(bw) && /^ok/.test(bw), 'guessed wheel bone names are mapped to the real ones', bw);
const bs = await tool('add_part', { doc: 'lite_smoke_b', part: 'stowage_box', name: 'crate', on: 'hull', side: 'top', uv: [0.5, 0.67] });
ok(/lands in 'turret/.test(bs) && /this add_part brought/.test(bs), 'a part put where another stands: said at once, and pinned on that step', bs);
// gemma-4-e4b's "off road buggy with a machine gun": a machine gun it could not have, a barrel on the name it gave a
// box, an unnamed cylinder with a box's size, and a buggy no different from a rover
const ob = await tool('new_model', { doc: 'lite_smoke_g', type: 'off road buggy' });
ok(/off-road vehicle/.test(ob) && /score (99|100)/.test(ob), 'an off-road kind gets the off-road build', ob);
const mg = await tool('add_part', { doc: 'lite_smoke_g', part: 'machine_gun', name: 'mg', on: 'hull', side: 'top' });
ok(/score (99|100)/.test(mg) && /read as 'gun'/.test(mg) && /mount mg_mount/.test(mg), 'a machine gun on a pintle mount: connected, clear through its travel', mg);
await tool('add_part', { doc: 'lite_smoke_g', part: 'box', name: 'gun_receiver', on: 'hull', side: 'top', uv: [0.5, 0.25] });
const br = await tool('add_part', { doc: 'lite_smoke_g', part: 'barrel', name: 'barrel', on: 'gun_receiver', side: 'front', length: 0.3 });
ok(/^ok: cylinder/.test(br) && /on gun_receiver front/.test(br), 'a part placed on the name another add_part was given', br);
const uc = await tool('apply_ops', { doc: 'lite_smoke_g', ops: [{ op: 'add_solid', kind: 'cylinder', size: [0.1, 0.1, 1], bone: 'body', center: [0, 2.5, 0] }] });
ok(/^ok/.test(uc) && /no name, so it is 'cylinder_1'/.test(uc) && /read as radius 0\.05/.test(uc), 'an unnamed cylinder given a size is named and sized', uc);
// undo takes back whole steps
const before = (await tool('get_doc', { doc: 'lite_smoke_v2' })).match(/: (\d+) ops/)?.[1];
await tool('add_part', { doc: 'lite_smoke_v2', part: 'light_bar', name: 'bar', on: 'hull', side: 'front', uv: [0.5, 0.7] });
const un = await tool('undo', { doc: 'lite_smoke_v2' });
const after = (await tool('get_doc', { doc: 'lite_smoke_v2' })).match(/: (\d+) ops/)?.[1];
ok(/took back 1 step/.test(un) && /light_bar 'bar'/.test(un) && before === after, `undo takes back a whole add_part (${before} -> ${after} ops)`, un);
ok(/^ok: light_bar/.test(await tool('add_part', { doc: 'lite_smoke_v2', part: 'light_bar', name: 'bar', on: 'hull', side: 'front', uv: [0.5, 0.7] })), 'and the same name can be added again');
ok(/a model type\. Start it with new_model/.test(await tool('guide', { topic: 'creatures', ops: ['walker'] })), 'guide points a model-type word at new_model');
const od = await tool('get_doc', { doc: 'lite_smoke_v' });
ok(/bones \(joint, solids\)/.test(od) && od.length < 3000, `get_doc outline ${od.length} chars`);
// gestures: a catalogue that fits a small context, one kind on request, and the slips a small model makes
const gc = await tool('guide', { ops: ['gesture'] });
ok(/acting: nod, wave/.test(gc) && /fluids: drip/.test(gc) && gc.length < 2500, `guide gesture: the kinds by family in ${gc.length} chars`);
const g1 = await tool('guide', { ops: ['drip'] });
ok(/gesture drip \(fluids\)/.test(g1) && /from \(REQUIRED\)/.test(g1) && g1.length < 1500, `guide drip (one kind): what each param means (${g1.length} chars)`, g1);
const g2 = await tool('guide', { ops: ['drip', 'add_shape'] });
ok(/from\*/.test(g2) && g2.length < 1400, `guide on several at once: names only, light (${g2.length} chars)`, g2);
ok(/gesture kinds with names like that: drip/.test(await tool('guide', { ops: ['drpi'] })), 'guide drpi: did you mean drip');
await tool('new_model', { doc: 'lite_smoke_gest', type: 'humanoid' });
const gw = await tool('apply_ops', { doc: 'lite_smoke_gest', ops: [{ op: 'wave' }, { op: 'gesture', type: 'nod', into: 'walk' }] });
ok(/ok: 2 ops added/.test(gw) && /'wave' is a gesture kind/.test(gw) && /score (9\d|100)/.test(gw), 'apply_ops {op:"wave"} and a nod into the walk', gw);
const gs = await tool('apply_ops', { doc: 'lite_smoke_gest', ops: [{ op: 'sweat', on: 'upperBody', intensity: 0.5 }, { op: 'cackle', on: 'mouth' }] });
ok(/ok: 2 ops added/.test(gs) && /finds its own bones/.test(gs) && /'intensity' read as 'amount'/.test(gs), 'gesture placement slips are dropped with a note, not fatal', gs);
// bases: a shipped goblin, a teaching error for an unknown type, save_base, and the saved base reused
const gob = await tool('new_model', { doc: 'lite_smoke_gob', type: 'goblin' });
ok(/shipped base: a small green goblin/.test(gob) && /score (9\d|100)/.test(gob), 'new_model goblin starts from the shipped goblin base', gob);
const unk = await tool('new_model', { doc: 'lite_smoke_basenew', type: 'zz_lantern_spirit' });
ok(/MAKE ONE/.test(unk) && /save_base/.test(unk), 'an unknown type says how to make and save a base', unk);
await tool('new_model', { doc: 'lite_smoke_basemk', type: 'humanoid' });
const hb = await tool('save_base', { doc: 'lite_smoke_basemk', type: 'humanoid', description: 'a person again' });
ok(/ok: saved base 'humanoid_2' \(not 'humanoid': 'humanoid' is a new_model type/.test(hb), 'save_base on a built-in type name saves under a free name and says so', hb);
fs.rmSync(path.join(home, 'models', 'bases', 'humanoid_2.json'), { force: true });
const sv = await tool('save_base', { doc: 'lite_smoke_basemk', type: 'zz_lantern_spirit', description: 'a test spirit made from a humanoid', aliases: ['zz_lamp_ghost'] });
ok(/ok: saved base 'zz_lantern_spirit'/.test(sv) && /clips idle, walk/.test(sv), 'save_base saves the model as a base', sv);
const reuse = await tool('new_model', { doc: 'lite_smoke_basenew', type: 'zz_lamp_ghosts' });
ok(/your saved base: a test spirit/.test(reuse), 'new_model finds the saved base by an alias, plural or not', reuse);
ok(/zz_lantern_spirit/.test(await tool('guide', {})), 'the quickstart lists the saved base');
fs.rmSync(path.join(home, 'models', 'bases', 'zz_lantern_spirit.json'), { force: true });
// save_base picks a free name instead of refusing (a built-in word, a shipped base's name); only an unchanged copy of
// the base the model started from is refused (IDEAL_TOOL 3.10)
const rv = await tool('save_base', { doc: 'lite_smoke_basemk', type: 'rover', description: 'a rover of my own design' });
ok(/ok: saved base 'rover_2' \(not 'rover'/.test(rv), 'save_base: a built-in word (rover) gets a free name', rv);
const tc = await tool('save_base', { doc: 'lite_smoke_basemk', type: 'Treasure Chest', description: 'a chest of my own design' });
ok(/ok: saved base 'treasure_chest_2' \(not 'treasure_chest': 'treasure_chest' is a shipped base/.test(tc), "save_base: a shipped base's name gets a free name", tc);
const tw = await tool('save_base', { doc: 'lite_smoke_basemk', type: 'rover', description: 'a rover of my own design, again' });
ok(/ok: saved base 'rover_3'/.test(tw), 'save_base: a name already saved gets the next free one', tw);
for (const n of ['rover_2', 'rover_3', 'treasure_chest_2']) fs.rmSync(path.join(home, 'models', 'bases', `${n}.json`), { force: true });
ok(/is the 'goblin' base unchanged/.test(await tool('save_base', { doc: 'lite_smoke_gob', type: 'imp', description: 'the goblin again under another word' })), 'save_base refuses an unchanged copy of the base it started from');
// a whole bird from the bird kit by filling a species card, read leniently
const bd = await tool('new_model', { doc: 'lite_smoke_bird', type: 'duck', species: { color: '#6b5a3a', belly: '#e8e0d0', clips: ['idle', 'walk', 'fly'] } });
ok(/a waterfowl bird from the bird kit/.test(bd) && /type 'duck' read as kind 'waterfowl'/.test(bd) && /clips \[idle, walk, fly\] read as only idle, gait, fly/.test(bd) && /score (9\d|100)/.test(bd), 'new_model bird from a species card', bd);
// add_part: argument shapes read at the boundary, and said
const wx = await tool('add_part', { doc: 'lite_smoke_v', part: 'wheel', name: 'spare', parent: 'body', position: { x: 0, y: 0.9, z: -1.7 }, axis: 'z' });
ok(/position read as at \[0, 0.9, -1.7\]/.test(wx) && /ok: wheel 'spare'/.test(wx), 'add_part reads position {x,y,z} as at, and says so', wx);
const wn = await tool('add_part', { doc: 'lite_smoke_v', part: 'lamp', name: 'roof_lamp', at: 'hull' });
ok(/at 'hull' is a part: read as on 'hull'/.test(wn) && /ok: lamp 'roof_lamp'/.test(wn), 'add_part: at naming a part is read as on', wn);
// a contract: the next hint names its first miss, with the measured value
const ct = await tool('apply_ops', { doc: 'lite_smoke_v', ops: [{ op: 'contract', size: { height: [3, 3.5] } }] });
ok(/next: contract: height 3\.\.3\.5 m at bind - measured [\d.]+ m: make it about x\d/.test(ct), 'the lite next hint names the first contract miss', ct);
clean();
srv.kill();
fs.rmSync(home, { recursive: true, force: true });
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
