// Detail levels of add_person people (npm test -- --only=personlods): add_lods {people: true} builds the person again per level.
import { Forge } from '../core/forge.js';
import { makeLods } from '../core/lod.js';
import { newDefaults, newDefaultsOver } from '../core/defaults.js';

const J = (g) => { const b = Buffer.from(g); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); };
const tris = (parts) => parts.reduce((a, p) => a + p.indices.length / 3, 0), W = { normals: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1, edge: 1 };
const P = (x) => ({ op: 'add_person', style: 'natural', motion: 2, ...x }), L = (x = {}) => ({ op: 'add_lods', people: true, ...x });
const COAT = { seed: 5, over: 'coat', top: 'sweater', hat: 'beanie', glasses: 'round', beard: 'beard' }, FROCK = { seed: 8, sex: 'male', over: 'frock_coat', top: 'shirt', waistcoat: '#884433', hat: 'top_hat', trims: ['bow_tie', 'medals', 'buttons'] };
// counts that don't fit, wrong blend shape lists, bad numbers, weights that don't add up
function faults(b, l) {
  const bad = [];
  for (const p of l.parts) {
    const n = p.positions.length / 3, q = b.parts.find((x) => x.name === p.name); if (!q) { bad.push('new part ' + p.name); continue; }
    for (const [k, w] of Object.entries(W)) if (q[k] ? p[k]?.length !== n * w : p[k]) bad.push(p.name + '.' + k);
    if ((q.morphs || []).map((m) => m.name).join() !== (p.morphs || []).map((m) => m.name).join() || (p.morphs || []).some((m) => m.dp.length !== n * 3 || m.dn.length !== n * 3)) bad.push(p.name + '.morphs');
    if (p.positions.some((x) => !Number.isFinite(x)) || p.indices.some((i) => i >= n)) bad.push(p.name + ' numbers');
    for (let i = 0; i < n; i++) { const s = p.weights[i * 4] + p.weights[i * 4 + 1] + p.weights[i * 4 + 2] + p.weights[i * 4 + 3]; if (Math.abs(s - 1) > 0.01) { bad.push(p.name + ' weights'); break; } }
  }
  return bad;
}
const uneven = (j) => j.meshes.flatMap((m) => m.primitives.filter((p) => new Set([...Object.values(p.attributes), ...(p.targets || []).flatMap((t) => Object.values(t))].map((a) => j.accessors[a].count)).size > 1).map(() => m.name));

export async function runPersonLodTests(ok) {
  // each level has the triangles it was asked for, and stays the same shape (a coat used to turn into a tent at a tenth)
  for (const [name, x, far] of [['plain', { seed: 3 }, 40], ['coat', COAT, 60], ['frock coat', FROCK, 90], ['real', { seed: 3, style: 'real' }, 40], ['stylised', { seed: 3, style: 'stylised' }, 60]]) {
    const f = new Forge('pl', { ops: [P(x), L({ levels: [0.5, 0.25, 0.1] })] }), b = await f.build(), before = b.materials.length, ls = await makeLods(f.state, b), full = tris(b.parts);
    ok(ls.every((l, i) => Math.abs(tris(l.parts) / (full * [0.5, 0.25, 0.1][i]) - 1) < 0.16 && l.tris === tris(l.parts)), `L-1 ${name}: ${full} -> ${ls.map((l) => l.tris)}`);
    ok(ls.every((l, i) => l.dev.max * 1000 < [40, 45, far][i] && l.dev.p95 * 1000 < [4, 12, 25][i]), `L-1 ${name} strays ${ls.map((l) => (l.dev.max * 1000).toFixed(0) + ' (95%: ' + (l.dev.p95 * 1000).toFixed(1) + ')')} mm`);
    ok(!ls.flatMap((l) => faults(b, l)).length && b.materials.length === before, `L-1 ${name}: ${ls.flatMap((l) => faults(b, l))}`);
  }
  // a level's file: same clips, blend shapes and bones, no broken primitive, one mesh when asked
  {
    const f = new Forge('pl', { ops: [P({ seed: 3, style: 'real' }), L({ embed: 'nodes' })] }), js = [await f.glb(), await f.lodGlb(1), await f.lodGlb(3)].map(J), names = (j) => j.animations.map((a) => a.name).sort().join();
    ok(!js.flatMap(uneven).length && js.every((j) => names(j) === names(js[0]) && j.skins[0].joints.length === js[0].skins[0].joints.length), `L-2 level files: ${js.flatMap(uneven)}`);
    const one = J(await new Forge('pl', { ops: [P({ seed: 3, style: 'real' }), { op: 'settings', single: true }, L()] }).lodGlb(2));
    ok(one.meshes.length < 6 && !uneven(one).length && !!one.scenes[0].extras.people && one.meshes.flatMap((m) => m.primitives).some((p) => p.extras?.part === 'hair' && p.attributes._EDGE != null), 'L-2 a level with single: true keeps the real look (parts with blend shapes stay apart)');
  }
  // what the doc adds: weight edits, solids, a model settled on the ground
  {
    const ops = [P({ seed: 3, top: 'none', sex: 'male', age: 30 }), { op: 'weight_edit', bone: 'head', center: [0, 1.2, 0.1], radius: 0.12, amount: 1, falloff: 'hard' }, { op: 'add_solid', name: 'pack', kind: 'box', bone: 'chest', center: [0, 1.25, -0.2], size: [0.3, 0.4, 0.15] }, { op: 'settings', settle: true }];
    const f = new Forge('pl', { ops: [...ops, L()] }), b = await f.build(), ls = await makeLods(f.state, b), head = b.index.get('head');
    const share = (p) => { let n = 0; for (let i = 0; i < p.positions.length / 3; i++) if (Math.hypot(p.positions[i * 3], p.positions[i * 3 + 1] - 1.2, p.positions[i * 3 + 2] - 0.1) < 0.08) for (let k = 0; k < 4; k++) if (p.joints[i * 4 + k] === head && p.weights[i * 4 + k] > 0.5) n++; return n; };
    ok(share(b.parts.find((p) => p.name === 'skin')) > 0 && share(ls[0].parts.find((p) => p.name === 'skin')) > 0, 'L-3 a weight_edit reaches the levels');
    const low = (ps) => Math.min(...ps.map((p) => { let y = 9; for (let i = 1; i < p.positions.length; i += 3) y = Math.min(y, p.positions[i]); return y; }));
    ok(ls.every((l) => l.parts.some((p) => p.name === 'pack') && Math.abs(low(l.parts) - low(b.parts)) < 0.02), `L-3 solids and the ground: ${ls.map((l) => low(l.parts).toFixed(3))}`);
  }
  // game levels stay within their error; a saved doc exports as it did; check offers the change
  {
    const f = new Forge('pl', { ops: [P({ seed: 3 }), L({ levels: ['lite', 'far'] })] }), b = await f.build(), ls = await makeLods(f.state, b);
    ok(ls[0].tris < tris(b.parts) * 0.6 && ls[1].tris < tris(b.parts) * 0.3 && ls[0].dev.max < 0.0105, `L-4 game levels: ${ls.map((l) => l.tris + ' at ' + (l.dev.max * 1000).toFixed(0) + ' mm')}`);
    const old = { op: 'add_lods', levels: [0.5, 0.1] }, g = new Forge('pl', { ops: [P({ seed: 3 }), old] }), r = await g.check({ flex: false }), w = r.problems.filter((p) => p.code === 'lod-person');
    ok(r.lods[1].tris > 12000 && w.length === 1 && w[0].fix?.people === true && w[0].fix.levels.length === 2, `L-4 an old doc keeps its levels and check offers people: true: ${w[0]?.msg}`);
    const now = await new Forge('pl', { ops: [P({ seed: 3 }), w[0].fix] }).check({ flex: false });
    ok(now.score === r.score && !now.problems.some((p) => p.code === 'lod-person') && now.lods[1].tris < 1800, `L-4 the offered op works: ${now.lods?.map((l) => l.tris)}`);
    ok(newDefaults([old])[0].people === true && newDefaultsOver([old], [old])[0].people === undefined && newDefaults([{ ...old, people: false }])[0].people === false, 'L-4 only new ops get people: true');
  }
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/personlods.test.mjs')) {
  let n = 0, bad = 0; await runPersonLodTests((c, msg) => { n++; if (!c) { bad++; console.log('FAIL', msg); } else if (process.argv.includes('-v')) console.log('ok  ', msg); });
  console.log(bad ? `${bad} of ${n} FAILED` : `person lods: all ${n} ok`); process.exit(bad ? 1 : 0);
}
