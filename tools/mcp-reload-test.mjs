// Hot reload + inspect + camera, through the real MCP front. node tools/mcp-reload-test.mjs
// Uses a scratch models folder (RF_MODELS) with a copy of examples/robot_arm, and its own viewer port.
// 1. info/tools list, 2. a code change re-forks the worker (new pid), 3. a broken file reports its error and the
//    next call after the fix recovers, 4. inspect parts/probe/gap, 5. render with view/focus/quad (non-blank PNGs).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
const models = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-reload-')), home = path.join(models, '.home'); // (home: out/ and renders stay in the scratch folder too)
for (const f of ['robot_arm', 'goblin']) fs.copyFileSync(path.join(root, 'examples', `${f}.rig.json`), path.join(models, `${f}.rig.json`));
const srv = spawn(process.execPath, [path.join(root, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, RF_HOME: home, RF_MODELS: models, RF_PORT: process.env.RF_PORT || '8489' } });
srv.stderr.on('data', () => {});
let buf = '', next = 1, listChanged = 0;
const waiting = new Map();
srv.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.method === 'notifications/tools/list_changed') listChanged++;
    waiting.get(m.id)?.(m); waiting.delete(m.id);
  }
});
const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name, args = {}) => {
  const r = await rpc('tools/call', { name, arguments: args });
  const c = r.result.content, txt = c.find((x) => x.type === 'text')?.text || '', img = c.find((x) => x.type === 'image');
  return { err: !!r.result.isError, txt, img, json: (() => { try { return JSON.parse(txt); } catch { return null; } })() };
};
let fail = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A PNG is "blank" if its decoded pixels are (nearly) one colour. Parse IDAT -> inflate -> count distinct bytes.
function pngVariety(b64) {
  const b = Buffer.from(b64, 'base64'); const chunks = []; let o = 8;
  while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8); if (t === 'IDAT') chunks.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(chunks)); const seen = new Set();
  for (let i = 0; i < raw.length; i += 97) seen.add(raw[i]);
  return seen.size;
}

try {
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'reload-test', version: '0' } });
  const list = await rpc('tools/list', {});
  const names = list.result.tools.map((t) => t.name);
  ok(names.includes('inspect') && names.includes('info'), `tools: ${names.join(', ')}`);
  const i1 = (await tool('info')).json;
  ok(i1.worker > 0 && i1.reloads === 0 && i1.viewer, `info: worker ${i1.worker}, viewer ${i1.viewer}, models ${i1.models}`);

  // 2. hot reload on a code change (a new file in core/ is enough to mark the worker stale)
  const probe = path.join(root, 'core', '_reload_probe.js');
  fs.writeFileSync(probe, '// temporary file written by tools/mcp-reload-test.mjs\nexport const x = 1;\n');
  await sleep(400);
  const i2 = (await tool('info')).json;
  ok(i2.worker !== i1.worker && i2.reloads === 1, `code change -> new worker ${i2.worker} (reloads ${i2.reloads})`);
  fs.rmSync(probe, { force: true });
  await sleep(400);

  // 3. a broken source file: the error is reported, and the next call after the fix recovers
  const victim = path.join(root, 'core', 'inspect.js'), good = fs.readFileSync(victim, 'utf8');
  try {
    fs.writeFileSync(victim, good + '\n)) syntax error on purpose ((\n');
    await sleep(400);
    const bad = await tool('list_docs');
    ok(bad.err && /failed to load/.test(bad.txt), `broken code -> ${bad.txt.split('\n')[0].slice(0, 90)}`);
  } finally { fs.writeFileSync(victim, good); }
  await sleep(400);
  const back = await tool('list_docs');
  ok(!back.err && back.json?.total === 2, 'fixed code -> tools work again');

  // 4. inspect
  const parts = (await tool('inspect', { doc: 'goblin' })).json;
  ok(parts?.parts?.length >= 1 && parts.bones.length > 10 && parts.voxel > 0, `inspect parts: ${parts.parts.map((p) => `${p.part}:${p.size}`).join(' ')}`);
  const pr = (await tool('inspect', { doc: 'goblin', what: 'probe', at: 'lowerArm.L.mid' })).json;
  ok(pr?.thickness > 0 && pr.weights.length, `probe lowerArm.L.mid: thickness ${pr?.thickness}, voxel ${pr?.voxel}, weights ${pr?.weights?.join(', ')}`);
  const gp = (await tool('inspect', { doc: 'goblin', what: 'gap', a: 'upperLeg.L', b: 'upperLeg.R' })).json;
  ok(gp && typeof gp.gap === 'number', `gap upperLeg.L/R: ${gp?.verdict}`);
  const typo = await tool('inspect', { doc: 'goblin', what: 'gap', a: 'upperleg.L', b: 'upperLeg.R' });
  ok(typo.err && /did you mean 'upperLeg.L'/.test(typo.txt), `typo -> ${typo.txt.slice(0, 80)}`);

  // 4b. materials + baked textures through the tools
  const badMat = await tool('apply_ops', { doc: 'goblin', ops: [{ op: 'assign_material', color: 'goblin', material: 'chrom' }] });
  ok(badMat.err && /did you mean 'chrome'/.test(badMat.txt), `material typo -> ${badMat.txt.slice(0, 70)}`);
  const setBake = await tool('apply_ops', { doc: 'goblin', ops: [{ op: 'settings', textures: 'bake', textureSize: 512 }] });
  ok(!setBake.err, 'settings textures:bake applied');
  const exp = (await tool('export_glb', { doc: 'goblin', path: path.join(models, 'goblin.glb') })).json;
  ok(exp?.surface?.mode === 'bake' && exp.surface.bake?.overlapTexels === 0 && exp.surface.materials?.length === 1, `export_glb surface: ${JSON.stringify(exp?.surface?.atlas)}`);
  const ip = (await tool('inspect', { doc: 'goblin' })).json;
  ok(ip?.parts?.[0]?.materials?.some((m) => /^skin/.test(m)), `inspect parts materials: ${ip?.parts?.[0]?.materials?.join('; ')}`);
  const rb = await tool('render', { doc: 'goblin', views: 1, view: '3/4' });
  ok(!rb.err && pngVariety(rb.img.data) > 8, `render baked goblin -> ${rb.err ? rb.txt : rb.txt.trim()}`);

  // 4c. a creature template, the way an AI would use it: one op for a fleshed crab with IK legs, then a walk
  const crab = await tool('apply_ops', { doc: 'crabby', ops: [{ op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' }, flesh: true, ik: true }, { op: 'gait_clip', name: 'walk', pattern: 'wave', duration: 1.2 }] });
  ok(!crab.err && crab.json?.score >= 90, `crab template + gait through MCP: score ${crab.json?.score}, ${crab.json?.stats?.bones} bones`);
  const cr = await tool('render', { doc: 'crabby', views: 1, view: 'top', clip: 'walk', t: 0.4 });
  ok(!cr.err && pngVariety(cr.img.data) > 8, `render crab walking (top view) -> ${cr.err ? cr.txt : cr.txt.trim()}`);

  // 4d. retargeting through the tool: another doc's clip, and a BVH mocap file
  await tool('apply_ops', { doc: 'hum', ops: [{ op: 'new_skeleton', template: 'humanoid', flesh: true }] });
  const imp = await tool('import_clips', { doc: 'hum', from: 'goblin', clips: 'wave' });
  ok(!imp.err && imp.json?.imported?.[0] === 'wave' && imp.json.score >= 85, `import_clips goblin wave -> humanoid: ${imp.err ? imp.txt : `score ${imp.json.score}, ${Object.keys(imp.json.mapping).length} bones mapped`}`);
  const mocap = await tool('import_clips', { doc: 'hum', from: path.join(root, 'tools', 'fixtures', 'walk.bvh'), as: 'mocap', inPlace: true });
  ok(!mocap.err && mocap.json?.imported?.[0] === 'mocap', `import_clips BVH -> humanoid: ${mocap.err ? mocap.txt : JSON.stringify(mocap.json.clips[0]).slice(0, 90)}`);
  const badImp = await tool('import_clips', { doc: 'hum', from: 'goblin', clips: 'moonwalk' });
  ok(badImp.err && /Clips: idle/.test(badImp.txt), 'import_clips unknown clip -> lists the clips');

  // 4e. blend shapes: the goblin example's face morphs through render
  const face = await tool('render', { doc: 'goblin', views: 1, focus: 'skull', morphs: { jawOpen: 1, 'blink.L': 1 } });
  ok(!face.err && pngVariety(face.img.data) > 8, `render goblin with morphs jawOpen + blink.L -> ${face.err ? face.txt : face.txt.trim()}`);

  // 4f. physics colliders: apply, export (GLB + sidecar), render the overlay, a pattern typo
  const col = await tool('apply_ops', { doc: 'goblin', ops: [{ op: 'add_colliders', format: 'both' }] });
  ok(!col.err, `add_colliders -> ${col.err ? col.txt.slice(0, 90) : 'ok'}`);
  const cexp = (await tool('export_glb', { doc: 'goblin', path: path.join(models, 'goblin_col.glb') })).json;
  const sideFile = cexp?.colliders?.sidecar, side = sideFile && fs.existsSync(sideFile) ? JSON.parse(fs.readFileSync(sideFile, 'utf8')) : null;
  ok(cexp?.colliders?.bodies?.length > 10 && side?.bodies?.length === cexp.colliders.bodies.length && side.joints.length && !cexp.surface.physics, `export_glb colliders: ${cexp?.colliders?.bodies?.length} bodies, sidecar ${sideFile ? path.basename(sideFile) : 'missing'}`);
  const cr2 = await tool('render', { doc: 'goblin', views: 1, mode: 'colliders', clip: 'walk', t: 0.3 });
  ok(!cr2.err && pngVariety(cr2.img.data) > 8, `render colliders overlay -> ${cr2.err ? cr2.txt : cr2.txt.trim()}`);
  const ctypo = await tool('apply_ops', { doc: 'goblin', ops: [{ op: 'add_colliders', shapes: { 'uperArm*': 'box' } }] });
  ok(ctypo.err && /did you mean 'upperArm\*'/.test(ctypo.txt), `collider pattern typo -> ${ctypo.txt.slice(0, 80)}`);

  // 4g. sockets + attach preview, LODs: export writes the level files, render shows a level
  const sw = await tool('apply_ops', { doc: 'sword', ops: [
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.7, 0] },
    { op: 'add_solid', name: 'blade', kind: 'box', center: [0, 0.42, 0], size: [0.045, 0.56, 0.008], color: 'steel', bone: 'root' },
    { op: 'add_solid', name: 'grip', kind: 'cylinder', from: [0, -0.06, 0], to: [0, 0.12, 0], radius: 0.016, color: 'leather', bone: 'root' }] });
  ok(!sw.err, `sword prop doc -> ${sw.err ? sw.txt.slice(0, 80) : 'ok'}`);
  const ts = await tool('apply_ops', { doc: 'goblin', ops: [{ op: 'template_sockets' }, { op: 'add_lods', levels: [0.5, 0.2] }] });
  ok(!ts.err, `template_sockets + add_lods -> ${ts.err ? ts.txt.slice(0, 90) : 'ok'}`);
  const att = await tool('render', { doc: 'goblin', views: 1, view: '3/4', attach: { 'grip.R': 'sword', back: 'sword' }, mode: 'bones', labels: true });
  ok(!att.err && pngVariety(att.img.data) > 8, `render attach sword to grip.R + back -> ${att.err ? att.txt : att.txt.trim()}`);
  const badAtt = await tool('render', { doc: 'goblin', views: 1, attach: { 'grip.X': 'sword' } });
  ok(badAtt.err && /no socket 'grip.X'/.test(badAtt.txt), `attach to a missing socket -> ${badAtt.txt.slice(0, 80)}`);
  const lexp = (await tool('export_glb', { doc: 'goblin', path: path.join(models, 'goblin_lods.glb') })).json;
  const lfiles = (lexp?.lods?.levels || []).filter((l) => l.file);
  ok(lfiles.length === 2 && lfiles.every((l) => fs.existsSync(l.file)) && lexp.sockets?.length === 7, `export_glb LODs: ${(lexp?.lods?.levels || []).map((l) => `${l.tris}${l.maxDevMm != null ? `/${l.maxDevMm}mm` : ''}`).join(', ')}; ${lexp?.sockets?.length} sockets`);
  const rl = await tool('render', { doc: 'goblin', views: 1, mode: 'wire', lod: 2 });
  ok(!rl.err && pngVariety(rl.img.data) > 8, `render lod 2 -> ${rl.err ? rl.txt : rl.txt.trim()}`);

  // 4h. import_texture: crop a swatch from a picture -> tileable PNG in <models>/textures + a 2x2 preview
  {
    const { createRequire } = await import('node:module');
    const sharp = createRequire(import.meta.url)('sharp');
    const pic = path.join(models, 'swatch-src.png');
    await sharp({ create: { width: 120, height: 90, channels: 3, background: '#806040', noise: { type: 'gaussian', mean: 120, sigma: 40 } } }).png().toFile(pic);
    const it = await tool('import_texture', { name: 'noise_swatch', from: pic, crop: [10, 10, 60, 50], size: 64 });
    ok(!it.err && it.img && /"texture":"noise_swatch"/.test(it.txt.replace(/\s/g, '')) && fs.existsSync(path.join(models, 'textures', 'noise_swatch.png')), `import_texture -> ${it.err ? it.txt.slice(0, 90) : 'file + 2x2 preview'}`);
    const bad = await tool('import_texture', { name: 'x', from: pic, crop: [100, 80, 60, 50] });
    ok(bad.err && /outside the 120x90 image/.test(bad.txt), `import_texture crop outside -> ${bad.txt.slice(0, 70)}`);
  }

  // 5. renders with the new camera
  const shots = [
    ['top', { doc: 'robot_arm', views: 1, view: 'top' }],
    ['focus gripper', { doc: 'robot_arm', views: 1, focus: ['hand', 'finger.L', 'finger.R'], view: '3/4' }],
    ['quad axes', { doc: 'goblin', quad: 'axes' }],
    ['focus point zoom', { doc: 'goblin', views: 1, focus: { at: 'head.mid', radius: 0.12 }, zoom: 1.2 }],
  ];
  for (const [label, a] of shots) {
    const r = await tool('render', a);
    if (r.err && /not a shape id, bone or part/.test(r.txt)) { // the arm's bone names may differ: retry with its parts
      const p = (await tool('inspect', { doc: a.doc })).json;
      a.focus = p.bones.slice(-3).map((b) => b.bone);
      const r2 = await tool('render', a);
      ok(!r2.err && pngVariety(r2.img.data) > 8, `render ${label} (focus ${a.focus.join(',')}) -> ${r2.err ? r2.txt : r2.txt.trim()}`);
      continue;
    }
    ok(!r.err && r.img && pngVariety(r.img.data) > 8, `render ${label} -> ${r.err ? r.txt : r.txt.trim()} (${r.img ? pngVariety(r.img.data) : 0} levels)`);
  }
} finally {
  srv.stdin.end();
  await sleep(500);
  srv.kill();
  fs.rmSync(models, { recursive: true, force: true });
}
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
