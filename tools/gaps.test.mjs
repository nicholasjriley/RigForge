// Tests of what a review of the asset packs found (npm test -- --only=packgaps): clips of the rest pose, keyed moves cut off by
// a limit, set_joint {kind:'hinge'}, contract layering next to hidden bones, a real person in a single or static file.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Forge } from '../core/forge.js';
import { newDefaults, newDefaultsOver } from '../core/defaults.js';

const J = (g) => { const b = Buffer.from(g); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); };
const F = (name, ops) => new Forge(name, { ops }), codes = (r, c) => r.problems.filter((p) => p.code === c);
const why = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
const bone = (name, parent, head, tail, x = {}) => ({ op: 'add_bone', name, ...(parent ? { parent } : {}), head, tail, ...x }), box = (name, b, center, size, x = {}) => ({ op: 'add_solid', name, kind: 'box', bone: b, center, size, ...x });
const hinge = { op: 'set_joint', bone: 'door', type: 'hinge', axis: 'y', min: -90, max: 90 };
const door = [bone('root', null, [0, 0, 0], [0, 0.2, 0]), bone('door', 'root', [0, 0.5, 0], [0, 1, 0]), bone('bolt', 'root', [1, 0.5, 0], [1, 1, 0]), box('base', 'root', [0, 0.1, 0], [1, 0.2, 1]),
  box('leaf', 'door', [0, 0.8, 0], [0.1, 1, 0.5]), box('pin', 'bolt', [1, 0.6, 0], [0.05, 0.05, 0.05]), box('flash', 'door', [0, 1.4, 0], [0.05, 0.05, 0.05]), hinge, { op: 'set_joint', bone: 'bolt', type: 'slide', axis: 'x', min: 0, max: 0.2 }];
const clip = (name, x) => ({ op: 'add_clip', name, duration: 1, ...x });
const chans = (j, n) => { const a = (j.animations || []).find((x) => x.name === n); return a ? a.channels.map((c) => `${j.nodes[c.target.node].name}.${c.target.path}`).sort().join() : null; };

export async function runGapTests(ok) {
  // 1. a clip of the rest pose
  {
    const clips = [clip('shut', { loop: false, keys: { door: [[0, 0], [1, 0]], bolt: [[0, 0]] } }), clip('open', { keys: { door: [[0, 0], [1, 80]] } }), clip('dark', { visible: { flash: [[0, false]] } }), clip('lit', { visible: { flash: [[0, false], [0.2, true]] } }), clip('none', {})];
    const old = {}, now = {}, a = J(await F('g_old', [...door, ...clips]).glb(old)), nd = newDefaults([...door, ...clips]), b = J(await F('g_new', nd).glb(now));
    ok(old.emptyClips.join() === 'shut,dark,none' && !a.animations.find((x) => x.name === 'shut')?.channels.length, `G-1 an old doc exports as it did: ${old.emptyClips}`);
    ok(chans(b, 'shut') === 'bolt.translation,door.rotation' && chans(b, 'dark') === 'vis_flash.scale' && now.emptyClips.join() === 'none', `G-1 holdRest: shut ${chans(b, 'shut')}, dark ${chans(b, 'dark')}, empty ${now.emptyClips}`);
    ok(chans(b, 'open') === chans(a, 'open') && nd.filter((o) => o.holdRest).map((o) => o.name).join() === 'shut,dark', `G-1 only clips at rest get it: ${nd.filter((o) => o.holdRest).map((o) => o.name)}`);
    ok(newDefaultsOver(clips, clips).every((o) => !o.holdRest) && newDefaults([{ ...clips[0], holdRest: false }])[0].holdRest === false, 'G-1 set_ops leaves the ops a doc had, and holdRest: false stays');
    // the held values are the rest pose
    const d = await new NodeIO().registerExtensions(ALL_EXTENSIONS).readBinary(new Uint8Array(await F('g_new', nd).glb()));
    const held = d.getRoot().listAnimations().find((x) => x.getName() === 'shut').listChannels();
    ok(held.length === 2 && held.every((c) => { const v = [...c.getSampler().getOutput().getArray()], n = c.getTargetNode(), r = c.getTargetPath() === 'rotation' ? n.getRotation() : n.getTranslation(); return v.length === 2 * r.length && v.every((x, i) => Math.abs(x - r[i % r.length]) < 1e-6); }), 'G-1 held at rest, first key and last');
    const r = await F('g_old', [...door, ...clips]).check({ flex: false }), e = codes(r, 'clip-empty')[0], r2 = await F('g_new', nd).check({ flex: false });
    ok(e?.severity === 'warn' && /'shut', 'dark', 'none'/.test(e.msg) && /holdRest/.test(e.fix) && r.score === r2.score, `G-1 check says clip-empty, no score: ${r.score} ${e?.msg}`);
    ok(codes(r2, 'clip-empty')[0]?.fix.op === 'remove_clip' && !/'shut'/.test(codes(r2, 'clip-empty')[0].msg), 'G-1 a clip with no keys: remove it');
    // blend shapes: a clip of zeros is held too, one that blinks was never empty
    const face = [bone('root', null, [0, 0, 0], [0, 0.5, 0]), { op: 'add_shape', id: 'ball', kind: 'sphere', bone: 'root', center: [0, 0.3, 0], radius: 0.2 }, { op: 'add_morph', name: 'puff', edits: [{ ids: 'ball', translate: [0, 0.05, 0] }] },
      clip('calm', { morphs: { puff: [[0, 0], [1, 0]] } }), clip('up', { morphs: { puff: [[0, 0], [1, 1]] } })], fr = {};
    const m = J(await F('g_face', newDefaults(face)).glb(fr));
    ok(!fr.emptyClips && m.animations.every((x) => x.channels.length === 1 && x.channels[0].target.path === 'weights'), `G-1 blend shapes: ${JSON.stringify(m.animations.map((x) => x.channels.map((c) => c.target.path)))}`);
    ok(/'calm'/.test(codes(await F('g_face', face).check({ flex: false }), 'clip-empty')[0]?.msg || '') && !codes(await F('g_face', newDefaults(face)).check({ flex: false }), 'clip-empty').length, 'G-1 check knows blend shapes');
  }
  // 2. a keyed move that a limit cuts off
  {
    const lim = async (j, keys, x = []) => { const ops = [...door.slice(0, -2), { op: 'set_joint', bone: 'door', ...j }, ...x, clip('c', { loop: false, keys: { door: keys } })], r = await F('g_lim', ops).check({ flex: false }), p = codes(r, 'joint-limit')[0]; return { ops, r, p }; };
    const fan = await lim({ type: 'hinge', axis: 'y', min: 0, max: 360 }, [[0, 0], [1, 1440]]);
    ok(fan.p?.severity === 'warn' && fan.p.fix?.op === 'set_joint' && fan.p.fix.min === undefined && fan.p.fix.max === undefined && fan.r.score === 100, `G-2 fan: ${fan.p?.severity} ${JSON.stringify(fan.p?.fix)} score ${fan.r.score}`);
    ok(!codes(await F('g_lim', [...fan.ops.slice(0, -1), fan.p.fix, fan.ops.at(-1)]).check({ flex: false }), 'joint-limit').length, 'G-2 the fix op clears it');
    const far = await lim({ type: 'hinge', axis: 'y', min: -90, max: 60, period: 45 }, [[0, 0], [1, 150]]);
    ok(far.p?.severity === 'warn' && far.p.fix.max === 150 && far.p.fix.min === -90 && far.p.fix.period === 45, `G-2 a door keyed 150 on 60: ${JSON.stringify(far.p?.fix)}`);
    ok((await lim({ type: 'hinge', axis: 'y', min: -90, max: 60 }, [[0, 0], [1, 80]])).p?.severity === 'info', 'G-2 20 degrees over is an info line');
    ok((await lim({ type: 'slide', axis: 'x', min: 0, max: 0.1 }, [[0, 0], [1, 0.5]])).p?.fix?.max === 0.5, 'G-2 a slide');
    ok(!(await lim({ type: 'slide', axis: 'x', min: 0, max: 0.5216 }, [[0, 0], [1, 0.52163]])).p, 'G-2 a rounding error is not reported');
    ok((await lim({ type: 'hinge', axis: 'y', min: -90, max: 180, when: [{ bone: 'bolt', below: 0.1, max: 0 }] }, [[0, 0], [1, 150]], [door.at(-1)])).p?.severity === 'info', 'G-2 a gate (when) holds a joint on purpose');
  }
  // 3. a joint type given as its kind
  {
    const k = (kind) => why(() => F('g_kind', [...door, { op: 'set_joint', bone: 'door', kind }]));
    ok(/type:'hinge'/.test(k('hinge')) && /type:'slide'/.test(k('slide')) && !/lid'\?/.test(k('slide')), `G-3 ${k('slide')}`);
    ok(/did you mean 'lid'/.test(k('li')), 'G-3 a misspelt kind still gets its hint');
  }
  // 4. contract layering next to a bone that is hidden at rest: the channels of the GLB
  {
    const ops = [...door, bone('puff', 'door', [0, 2, 0], [0, 2.1, 0], { rest: 'hidden' }), bone('bit', 'puff', [0, 2.1, 0], [0, 2.2, 0]), box('smoke', 'puff', [0, 2, 0], [0.1, 0.1, 0.1]), clip('open', { keys: { door: [[0, 0], [1, 80]] } }), clip('blast', { scales: { puff: [[0, 0], [0.5, 1], [1, 0]] } }),
      { op: 'contract', clips: { layering: { open: { only: ['door*'] }, blast: { never: ['puff'] } } } }];
    const f = F('g_layer', newDefaults(ops)), c = (await f.check({ flex: false })).contract, line = (n) => c.lines.find((l) => l.name.startsWith(`'${n}'`)), j = J(await f.glb());
    ok(line('open').pass && line('open').value === 'door', `G-4 open: ${line('open').value}`);
    ok(!line('blast').pass, 'G-4 a clip that shows the hidden bone does animate it');
    const M = j.scenes[0].extras.rigforge;
    ok(['open', 'blast'].every((n) => [...M.clips[n].channels].sort().join() === [...new Set(chans(j, n).split(',').map((x) => x.replace(/[.][a-z]+$/, '')))].join()), `G-4 the metadata lists the GLB's bones: ${JSON.stringify(M.clips.blast.channels)}`);
  }
  // 5. a real person keeps what web/people.js goes by in a single-mesh and a static file, and in its LOD files
  {
    const P = { op: 'add_person', style: 'real', seed: 23, sex: 'male', beard: 'stubble', top: 'shirt', over: 'jacket', bottom: 'jeans', hair: 'side_part' };
    const look = (j) => { const s = new Set(); for (const m of j.meshes) for (const p of m.primitives) if (p.extras?.part !== 'crate') s.add(`${p.extras?.part}|${j.materials[p.material].name}|${p.attributes._EDGE !== undefined}`); return [...s].sort().join(' '); };
    const make = (x, id = 'g_real') => F(id, [P, { op: 'add_solid', name: 'crate', kind: 'box', bone: 'chest', center: [0, 1.3, 0.4], size: [0.1, 0.1, 0.1], color: '#883311' }, ...(x ? [{ op: 'settings', ...x }] : [])]);
    const tris = (j) => j.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + j.accessors[p.indices].count / 3, 0), 0);
    const rep = {}, [a, s, t] = [J(await make().glb()), J(await make({ single: true }).glb(rep)), J(await make({ rig: 'static' }).glb())];
    ok(/eyes[|]gloss/.test(look(a)) && look(s).replace(/ ?g_real[|]\S+/g, '') === look(a), `G-5 single: ${look(s)}`);
    ok(s.meshes.length < a.meshes.length && tris(s) === tris(a) && /natural/.test(rep.crowd.look), `G-5 still one mesh for what has no blend shapes: ${a.meshes.length} -> ${s.meshes.length}, ${rep.crowd.look}`);
    ok(look(t) === look(a) && tris(t) === tris(a) && !t.skins, `G-5 static: ${look(t)}`);
    const n = J(await F('g_nat', [{ ...P, style: 'natural' }, { op: 'settings', single: true }]).glb());
    ok(!n.meshes.some((m) => m.primitives.some((p) => ['top', 'over', 'bottom'].includes(p.extras?.part))), 'G-5 a natural person joins as before');
    const L = F('g_lod', [P, { op: 'add_lods', levels: [0.4] }, { op: 'settings', single: true }]);
    ok(/top[|]cloth[|]/.test(look(J(await L.lodGlb(1)))), `G-5 a LOD file: ${look(J(await L.lodGlb(1)))}`);
    // every attribute of a level has one value per vertex (the shoes kept the full mesh's _EDGE, 920 values for 329 vertices)
    const uneven = (j) => j.meshes.flatMap((m) => m.primitives.flatMap((p) => Object.entries(p.attributes).filter(([, a]) => j.accessors[a].count !== j.accessors[p.attributes.POSITION].count).map(([k]) => `${m.name} ${k}`)));
    const Q = F('g_lod2', [P, { op: 'add_lods', levels: [0.4, 0.1], embed: 'nodes' }]), un = [await Q.glb(), await Q.lodGlb(1), await Q.lodGlb(2)].flatMap((g) => uneven(J(g)));
    ok(!un.length, `G-5 attribute counts in LOD levels: ${un}`);
  }
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/gaps.test.mjs')) {
  let n = 0, bad = 0; await runGapTests((c, msg) => { n++; if (!c) { bad++; console.log('FAIL', msg); } });
  console.log(bad ? `${bad} of ${n} FAILED` : `gaps: all ${n} ok`); process.exit(bad ? 1 : 0);
}
