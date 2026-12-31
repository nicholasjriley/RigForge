// Tests of add_expressions and face_clip (npm test -- --only=faces): every kind of head has its muscles, nothing folds, teeth and gums stay,
// both sides mirror, layering keeps the base clip, copies, second heads, the GLB, hints and mistakes that explain themselves.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Forge } from '../core/forge.js';
import { REAL_HEADS } from '../core/realhead.js';
import { MOODS, MUSCLES } from '../core/faces.js';

const F = (n, ops) => new Forge(n, { ops }), fails = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message) || e.message; } }, io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const neck = [{ op: 'settings', textures: 'vertex', detail: 0.02, maxTris: 9000 }, { op: 'add_bone', name: 'root', head: [0, 0, -0.34], tail: [0, 0.3, -0.34] }, { op: 'add_bone', name: 'neck', parent: 'root', head: [0, 0.3, -0.34], tail: [0, 1, -0.16] }];
const head = (o = {}) => ({ op: 'add_creature_head', style: 'real', parent: 'neck', size: 1, front: [0, -0.3, 1], detail: 0.013, ...o }), rough = (o = {}) => head({ kind: 'lizard', detail: 0.026, ...o }), last = (f) => f.state.clips.at(-1), clip = (f, n) => f.state.clips.find((c) => c.name === n);
// triangles that turn over or stretch far when a morph is fully on
const folds = (p, m) => { const P = p.positions, I = p.indices; let bad = 0, n = 0; const at = (i, w) => [0, 1, 2].map((a) => P[i * 3 + a] + w * m.dp[i * 3 + a]), nrm = (t, w) => { const [a, b, c] = t.map((i) => at(i, w)), u = b.map((v, k) => v - a[k]), v = c.map((x, k) => x - a[k]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
  for (let k = 0; k < I.length; k += 3) { const t = [I[k], I[k + 1], I[k + 2]]; if (!t.some((i) => m.dp[i * 3] || m.dp[i * 3 + 1] || m.dp[i * 3 + 2])) continue; n++; const a = nrm(t, 0), b = nrm(t, 1), d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (Math.hypot(...a) > 1e-9 && d < 0) bad++; } return [bad, n]; };

export async function runFaceTests(ok0) {
  let t0 = Date.now(); const ok = (c, m) => { const s = (Date.now() - t0) / 1000; t0 = Date.now(); if (process.env.TIMES && s > 1) console.log(s.toFixed(1) + ' s', m.slice(0, 60)); ok0(c, m); };
  const docs = {};
  for (const kind of Object.keys(REAL_HEADS)) { let f; try { f = docs[kind] = F(`f_${kind}`, [...neck, head({ kind }), { op: 'face_clip', mood: 'snarl' }, { op: 'face_clip', mood: 'sad', loop: true }]); } catch (e) { ok(false, `${kind}: ${e.message}`); continue; }
    const names = f.state.morphs.map((m) => m.name), eyes = kind !== 'abyss', beak = kind === 'beaked'; ok(names.includes('snarl.L') && names.includes('grin') && names.includes('mouth_down') && names.includes('brow_down') === eyes && names.includes('lip_low') === !beak, `${kind}: ${names.length} muscles`);
    ok(f.state.morphs.every((m) => m.face.items.every((it) => it.pts.flat().every(Number.isFinite) && (it.d || []).flat().every(Number.isFinite) && it.r > 0)), `${kind}: every pull is a number`); }

  for (const kind of ['dragon', 'viper']) { const b = await docs[kind].build(), skull = b.parts.filter((p) => p.morphs?.length); let bad = 0, n = 0, worst = '';
    for (const p of skull) for (const m of p.morphs) { const [x, y] = folds(p, m); n += y; bad += x; if (x > y * 0.02 && y > 50) worst += ` ${m.name} ${x}/${y}`; }
    ok(skull.length >= 2 && n > 1000 && bad < 0.012 * n && !worst, `${kind}: ${bad} of ${n} moving triangles turn over (${skull.map((p) => p.name).join(', ')})${worst}`);
    const all = Object.keys(MUSCLES).filter((x) => docs[kind].state.morphs.some((m) => m.name === x)), moved = (x) => Math.max(0, ...skull.map((p) => p.morphs.find((m) => m.name === x)?.maxDisp || 0)); ok(all.every((x) => moved(x) > 0.004 && moved(x) < 0.12), `${kind}: every muscle moves the skin (${all.map((x) => `${x} ${(moved(x) * 1000).toFixed(0)} mm`).join(', ')})`);
    ok(!b.problems.some((p) => p.code === 'face-lost' || p.code === 'morph-weak'), `${kind}: no morph warnings`); }

  { const f = docs.dragon, b = await f.build(), p = b.parts.find((x) => x.morphs?.some((m) => m.name === 'snarl.L') && (x.pieces ? x.pieces.some((g) => g.name === 'skull') : x.name === 'skull')), L = p.morphs.find((m) => m.name === 'snarl.L'), R = p.morphs.find((m) => m.name === 'snarl.R'); let l = 0, r = 0, wrong = 0, up = 0;
    for (let i = 0; i < p.positions.length / 3; i++) { const x = p.positions[i * 3], a = Math.hypot(L.dp[i * 3], L.dp[i * 3 + 1], L.dp[i * 3 + 2]), c = Math.hypot(R.dp[i * 3], R.dp[i * 3 + 1], R.dp[i * 3 + 2]); l = Math.max(l, a); r = Math.max(r, c); up = Math.max(up, L.dp[i * 3 + 1]); if ((x < -0.045 && a > 1e-5) || (x > 0.045 && c > 1e-5)) wrong++; }
    ok(up > 0.03 && Math.abs(l - r) < 0.006 && !wrong, `the lip lifts ${(up * 1000).toFixed(0)} mm, left and right alike (${l.toFixed(3)}, ${r.toFixed(3)}), each on its own side (${wrong} strays)`);
    const N = p.normals; let off = 0; for (let i = 0; i < N.length; i += 3) { const n = Math.hypot(N[i] + L.dn[i], N[i + 1] + L.dn[i + 1], N[i + 2] + L.dn[i + 2]); off = Math.max(off, Math.abs(n - 1)); } ok(off < 0.02, `normals stay one long (${off.toFixed(4)})`);
    const teeth = b.parts.flatMap((q) => (q.morphs?.length ? (q.pieces || [{ name: q.name, v0: 0, nv: q.positions.length / 3 }]).filter((g) => /^(tooth|tusk|fang)/.test(g.name)).map((g) => [q, g]) : [])); ok(teeth.every(([q, g]) => q.morphs.every((m) => { for (let i = g.v0 * 3; i < (g.v0 + g.nv) * 3; i++) if (m.dp[i]) return false; return true; })), 'teeth stay with the skull'); }

  { const f = docs.dragon, s = clip(f, 'snarl'), w = (n, t) => { const k = s.morphs[n]; let v = k[0][1]; for (const q of k) if (q[0] <= t) v = q[1]; return v; }; ok(!s.loop && w('snarl.L', 0) === 0 && w('snarl.L', 0.9) > 0.8 && w('snarl.L', s.duration) < 0.02 && s.keys.jaw.some((k) => k[1] > 5), 'a mood comes up, stays and goes, with the jaw');
    const d = clip(f, 'sad'), m = d.morphs.brow_worry; ok(d.loop && Math.abs(m[0][1] - m.at(-1)[1]) < 1e-3 && m.every((k) => k[1] > 0.85) && Math.max(...d.keys['lid.L'].map((k) => k[1])) > Math.max(...[d.keys['lid.L'][0][1]]) + 6, 'a loop holds the mood, closes on itself and blinks once'); }

  { const roar = { op: 'add_clip', name: 'roar', duration: 2, loop: false, keys: { jaw: [[0, 0], [0.5, 40], [2, 0]], neck: [[0, [0, 0, 0]], [1, [10, 0, 0]], [2, [0, 0, 0]]] } }, f = F('f_into', [...neck, head(), roar, { op: 'face_clip', mood: 'fury', into: 'roar', at: 0.2 }]), c = last(f), jaw = (x) => !!x && (x.keys?.jaw || jaw(x.layerOn)); ok(c.name === 'roar' && f.state.clips.length === 1 && c.duration === 2 && c.morphs['snarl.L'] && JSON.stringify(jaw(c)) === JSON.stringify(roar.keys.jaw), 'into: the clip keeps its name, length and its own jaw');
    const k = F('f_blink', [...neck, head(), { op: 'add_clip', name: 'idle', duration: 2, keys: { 'lid.L': [[0, 0], [0.9, 0], [1, 18], [1.1, 0], [2, 0]] } }, { op: 'face_clip', mood: 'glare', into: 'idle' }]), lids = (n) => last(k).keys[n].map((q) => q[1]); ok(Math.max(...lids('lid.L')) > 17 && Math.min(...lids('lid.L')) > 3 && Math.max(...lids('lid.R')) > 14, 'a clip that blinks keeps its blink under a mood');
    const g = F('f_into2', [...neck, head(), roar, { op: 'face_clip', mood: 'fury', into: 'roar', jaw: 12 }]); ok(Math.max(...last(g).keys.jaw.map((k) => k[1])) <= 12.01, 'into with jaw: opens it that far');
    const s1 = last(F('f_side', [...neck, head(), { op: 'face_clip', mood: 'sneer', side: 'R', set: { lid: 0.1 }, amount: 0.8 }])); const mx = (n) => Math.max(0, ...(s1.morphs[n] || []).map((k) => k[1])); ok(mx('snarl.R') > 0.7 && mx('snarl.L') < 0.2, 'side: the sneer goes to the right'); }

  { const f = F('f_two', [...neck, head(), { op: 'add_bone', name: 'neck2', parent: 'root', head: [0.8, 0.3, -0.34], tail: [0.8, 1, -0.16] }, head({ kind: 'brute', parent: 'neck2', as: 'h2' }), { op: 'face_clip', mood: 'grin', head: 'h2_head', name: 'g' }, { op: 'face_clip', mood: 'frown' }]); ok(Object.keys(clip(f, 'g').morphs).every((n) => n.startsWith('h2_')) && Object.keys(clip(f, 'frown').morphs).every((n) => !n.startsWith('h2_')), 'two heads: each has its own muscles');
    const c = F('f_copy', [...neck, rough(), { op: 'face_clip', mood: 'snarl' }, { op: 'copy_body', from: 'root', as: 'b', move: [1.4, 0, 0], turn: 40, scale: 0.6, delay: 0.2 }, { op: 'face_clip', mood: 'sad', head: 'b_head' }]), b = await c.build(), top = (n) => Math.max(0, ...b.parts.flatMap((p) => (p.morphs || []).filter((m) => m.name === n).map((m) => m.maxDisp))), a0 = top('snarl.L'), a1 = top('b_snarl.L');
    ok(a0 > 0.02 && Math.abs(a1 / a0 - 0.6) < 0.08 && clip(c, 'snarl').morphs['b_snarl.L'] && clip(c, 'sad').morphs.b_brow_worry && !clip(c, 'sad').morphs.brow_worry, `copy_body takes the face along, scaled (${a0.toFixed(3)} -> ${a1.toFixed(3)}), and it has moods of its own`); }

  { const f = F('f_dragon', [...neck, rough(), { op: 'face_clip', mood: 'snarl' }]), buf = Buffer.from(await f.glb({})), doc = await io.readBinary(new Uint8Array(buf)), prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => p.listTargets().length), an = doc.getRoot().listAnimations().find((a) => a.getName() === 'snarl'), w = an.listChannels().filter((c) => c.getTargetPath() === 'weights'), sparse = prims.flatMap((p) => p.listTargets()).filter((t) => t.getAttribute('POSITION')?.getSparse()).length;
    ok(prims.length >= 2 && w.length >= 2 && sparse > 5, `the GLB has the shapes and plays them (${prims.length} meshes, ${w.length} weight tracks, ${sparse} stored sparse)`); ok(Buffer.compare(buf, Buffer.from(await F('f_dragon', f.doc.ops).glb({}))) === 0, 'the same doc gives the same bytes'); }

  { const ops = [...neck, rough(), { op: 'add_clip', name: 'nod', duration: 1, keys: { neck: [[0, [0, 0, 0]], [0.5, [10, 0, 0]], [1, [0, 0, 0]]] } }], hint = (r) => r.problems.find((p) => p.code === 'face-still'), a = await F('f_hint', ops).check(), h = hint(a); ok(h && h.severity === 'info' && !h.cost && h.fix?.op === 'face_clip', 'check tells of a face that never changes'); if (h) { const fx = F('f_hint2', [...ops, h.fix]); ok(!hint(await fx.check()), 'and its fix op settles it'); }
    ok(!hint(await F('f_noclip', [...neck, rough()]).check()), 'no clips: no hint'); }

  ok(fails(() => F('e1', [...neck, { op: 'face_clip', mood: 'snarl' }]), /style:'real'/) === true, 'no realistic head: says what to make');
  ok(fails(() => F('e2', [...neck, head(), { op: 'face_clip', mood: 'snarl', set: { brow_dwn: 1 } }]), /did you mean 'brow_down'/) === true, 'a mistyped muscle: names the right one');
  ok(fails(() => F('e3', [...neck, head(), { op: 'face_clip', mood: 'snarl', into: 'walk' }]), /no clip 'walk'/) === true, 'into a clip that is not there');
  ok(fails(() => F('e4', [...neck, head(), { op: 'copy_body', from: 'root', as: 'b', move: [1, 0, 0] }, { op: 'face_clip', mood: 'sad', head: 'b_head' }]), /before the copy_body/) === true, 'a copy made too early: says what to do');
  { const f = F('f_only', [...neck, head(), { op: 'add_expressions', only: ['snarl.L', 'brow_down'], strength: 0.7 }, { op: 'face_clip', mood: 'fury' }]); ok(f.state.morphs.length === 2 && f.log?.length !== 0 && Object.keys(last(f).morphs).length === 2, 'only: just the muscles asked for, and a mood plays with what is there'); }
  ok(Object.values(MOODS).every((m) => Object.keys(m).every((k) => MUSCLES[k] || ['snarl', 'lid', 'lidlow', 'jaw', 'look', 'fan', 'shiver'].includes(k))), 'every mood is made of known parts');
}
