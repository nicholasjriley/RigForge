// Tests of the seven gaps the dragon pack found (npm test -- --only=dragons7): see-through parts of a crowd export, clips that
// sink into the floor, jaws and eyelids, triangle-cap wording, copy_body, export scale / jpeg / pace, add_creature_head.
import fs from 'node:fs';
import { clipSampler, worldPose } from '../core/anim.js';
import { quatRotate, sub } from '../core/math.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Forge } from '../core/forge.js';
import { OPS } from '../core/ops.js';
import { encodeJpeg } from '../core/jpeg.js';
import { paceNote } from '../core/pace.js';
import { CREATURE_HEADS } from '../core/creaturehead.js';
import { clipFrames } from '../core/springs.js';

const J = (g) => { const b = Buffer.from(g); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); };
const F = (name, ops) => new Forge(name, { ops }), codes = (r, c) => r.problems.filter((p) => p.code === c);
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const stick = (extra, clip) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.2, 0] }, { op: 'add_bone', name: 'a', parent: 'root', head: [0, 0.2, 0], tail: [0, 0.6, 0] }, { op: 'add_bone', name: 'b', parent: 'a', head: [0, 0.6, 0], tail: [0, 1, 0] },
  { op: 'add_shape', id: 'body', kind: 'capsule', from: [0, 0.15, 0], to: [0, 0.8, 0], radius: 0.15, bone: 'a', color: '#aa6644' }, ...extra, ...(clip ? [{ op: 'add_clip', name: 'x', duration: 1, loop: true, ...clip }] : [])];

export async function runSevenTests(ok) {
  // 1. one skinned mesh keeps every see-through material at its own opacity, after the solid ones
  {
    const glass = [{ op: 'add_material', name: 'faint', opacity: 0.2 }, { op: 'add_material', name: 'thick', opacity: 0.8 },
      { op: 'add_solid', name: 'big', kind: 'sphere', bone: 'a', center: [0.3, 0.5, 0], radius: 0.2, material: 'thick', color: '#3366ff' }, { op: 'add_solid', name: 'small', kind: 'box', bone: 'b', center: [-0.15, 0.7, 0], size: [0.1, 0.1, 0.1], material: 'faint', color: '#3366ff' }];
    const rep = {}, j = J(await F('s7_glass', [{ op: 'settings', single: true }, ...stick(glass, { keys: { b: [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] } })]).glb(rep));
    const prims = j.meshes.flatMap((m) => m.primitives), mats = prims.map((p) => j.materials[p.material]), al = mats.map((m) => (m.alphaMode === 'BLEND' ? m.pbrMetallicRoughness.baseColorFactor[3] : 1));
    ok(j.meshes.length === 1 && al.length === 3 && al[0] === 1 && al.slice(1).map((v) => v.toFixed(1)).sort().join() === '0.2,0.8', `S7-1 opacities of a single-mesh export: ${al}`);
    ok(rep.crowd?.seeThrough?.length === 2, `S7-1 the report names them: ${JSON.stringify(rep.crowd?.seeThrough)}`);
  }
  // 2. a clip that sinks: said, with a fix that works; quiet when meant, and for a clip that stays up
  {
    const ops = stick([], { moves: { root: [[0, [0, 0, 0]], [0.5, [0, -0.3, 0]], [1, [0, 0, 0]]] } }), r = await F('s7_sink', ops).check({ flex: false }), p = codes(r, 'clip-sinks')[0];
    ok(p && p.severity === 'warn' && p.fix && r.score === 100, `S7-2 clip-sinks: ${JSON.stringify(p)?.slice(0, 200)} score ${r.score}`);
    if (p?.fix) { const r2 = await F('s7_sink2', [...ops, ...[p.fix].flat()]).check({ flex: false }); ok(!codes(r2, 'clip-sinks').length, `S7-2 its fix lifts the clip: ${codes(r2, 'clip-sinks')[0]?.msg}`); }
    ok(!codes(await F('s7_sink3', [...ops, { op: 'contract', ground: { bind: false, clips: { x: false } } }]).check({ flex: false }), 'clip-sinks').length, 'S7-2 a clip meant to go under is quiet');
    ok(!codes(await F('s7_up', stick([], { keys: { b: [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] } })).check({ flex: false }), 'clip-sinks').length, 'S7-2 a clip that stays up is quiet');
  }
  // 3. kind mouth: the jaw may turn inside the head it sits in, and nowhere else
  {
    const head = (kind, extra = []) => [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.4, 0] }, { op: 'add_bone', name: 'head', parent: 'root', head: [0, 0.4, 0], tail: [0, 0.6, 0] }, { op: 'add_bone', name: 'jaw', parent: 'head', head: [0, 0.45, 0], tail: [0, 0.45, 0.3] },
      { op: 'add_solid', name: 'post', kind: 'box', center: [0, 0.2, 0], size: [0.1, 0.42, 0.1], bone: 'root' }, { op: 'add_solid', name: 'skull', kind: 'box', center: [0, 0.55, 0.05], size: [0.3, 0.2, 0.4], bone: 'head' }, { op: 'add_solid', name: 'chin', kind: 'box', center: [0, 0.42, 0.1], size: [0.2, 0.06, 0.36], bone: 'jaw' }, ...extra,
      { op: 'set_joint', bone: 'jaw', type: 'hinge', axis: 'x', min: -10, max: 60, ...(kind ? { kind } : {}) }, { op: 'add_clip', name: 'bite', duration: 1, keys: { jaw: [[0, 0], [0.5, 50], [1, 0]] } }];
    const hit = (r) => r.problems.filter((p) => /clash/.test(p.code) && p.severity !== 'info'), of = (r, n) => hit(r).filter((p) => JSON.stringify(p).includes(n));
    const plain = await F('s7_jaw', head(null)).check({ flex: true }), kind = await F('s7_jawk', head('mouth')).check({ flex: true });
    ok(of(plain, 'skull').length && hit(plain).some((p) => /"kind":"mouth"/.test(JSON.stringify(p.fix ?? '') + p.msg.replace(/kind:\s*'mouth'/g, '"kind":"mouth"'))), `S7-3 the clash offers kind mouth: ${JSON.stringify(hit(plain)).slice(0, 400)}`);
    ok(!of(kind, 'skull').length && kind.score > plain.score, `S7-3 kind mouth: ${plain.score} -> ${kind.score} ${JSON.stringify(of(kind, 'skull')).slice(0, 300)}`);
    const chest = [{ op: 'add_solid', name: 'bib', kind: 'box', center: [0, 0.2, 0.2], size: [0.3, 0.2, 0.2], bone: 'root' }];
    ok(of(await F('s7_jawc', head('mouth', chest)).check({ flex: true }), 'bib').length, 'S7-3 a jaw that goes through the chest is still reported');
    ok(throws(() => F('s7_bad', head('beak')), /kind/) && throws(() => F('s7_slide', [...stick([]), { op: 'set_joint', bone: 'b', type: 'slide', axis: 'y', min: 0, max: 1, kind: 'mouth' }]), /kind/), 'S7-3 an unknown kind, or one on a slide, is refused');
  }
  // 4. the words say whose cap it is
  ok(/ON THAT GROUP/.test(OPS.settings.params.groupTrisHard.desc) && /budget: \{tris/.test(OPS.settings.params.groupTrisHard.desc), 'S7-4 groupTrisHard says it caps a group, not the model');
  // 5a. copy_body keeps the links between joints: a gear, a conditional limit, an interlock, a piston; and the copied clip is not driven twice
  {
    const ops = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] },
      { op: 'add_bone', name: 'arm', parent: 'root', head: [0, 0.3, 0], tail: [0, 0.6, 0] }, { op: 'add_bone', name: 'gear', parent: 'root', head: [0.3, 0.3, 0], tail: [0.3, 0.5, 0] },
      { op: 'add_bone', name: 'rod', parent: 'root', head: [-0.3, 0.3, 0], tail: [-0.3, 0.5, 0] }, { op: 'add_bone', name: 'lock', parent: 'root', head: [0, 0.3, 0.3], tail: [0, 0.5, 0.3] },
      { op: 'add_solid', name: 'a', kind: 'box', bone: 'arm', center: [0, 0.45, 0], size: [0.05, 0.3, 0.05] }, { op: 'add_solid', name: 'g', kind: 'box', bone: 'gear', center: [0.3, 0.4, 0], size: [0.05, 0.2, 0.05] },
      { op: 'set_joint', bone: 'arm', type: 'hinge', axis: 'x', min: -90, max: 90 }, { op: 'set_joint', bone: 'gear', type: 'hinge', axis: 'x', min: -90, max: 90, follow: { bone: 'arm', ratio: -0.5, offset: 5 } },
      { op: 'set_joint', bone: 'rod', type: 'slide', axis: 'y', min: 0, max: 0.2, follow: { bone: 'arm', ratio: 0.002 } },
      { op: 'set_joint', bone: 'lock', type: 'hinge', axis: 'x', min: 0, max: 90, when: [{ bone: 'rod', above: 0.05, max: 10 }], interlock: { rod: 0.04 } },
      { op: 'add_clip', name: 'turn', duration: 1, loop: false, keys: { arm: [[0, 0], [1, 60]] } }];
    const F1 = F('s7_links', [...ops, { op: 'copy_body', from: 'root', as: 'c', move: [2, 0, 0], turn: 90, scale: 0.5 }]), B = F1.state.bones, J = (n) => B.find((b) => b.name === n).joint;
    ok(J('c_gear').follow?.bone === 'c_arm' && J('c_gear').follow.offset === 5 && Math.abs(J('c_rod').follow.ratio - 0.001) < 1e-9 && J('c_lock').when[0].bone === 'c_rod' && Math.abs(J('c_lock').when[0].above - 0.025) < 1e-9 && Math.abs(J('c_lock').interlock.c_rod - 0.02) < 1e-9, `S7-5a links go to the copies, metres scaled: ${JSON.stringify([J('c_gear').follow, J('c_rod').follow, J('c_lock').when, J('c_lock').interlock])}`);
    const s = clipSampler(F1.state.clips[0], B), tip = (W, n) => { const b = B.find((x) => x.name === n), w = W.get(n), v = quatRotate(w.q, sub(b.tail, b.head)); return [Math.hypot(v[0], v[2]), v[1], w.p[1]]; };
    const same = (W) => Math.max(...['arm', 'gear', 'rod', 'lock'].flatMap((n) => { const a = tip(W, n), b = tip(W, `c_${n}`); return a.map((v, i) => Math.abs(v * 0.5 - b[i])); }));
    ok(same(worldPose(B, s.fn(1))) < 1e-4, `S7-5a the copied clip is not driven twice: ${same(worldPose(B, s.fn(1)))}`);
    ok(same(worldPose(B, { rot: { arm: 40, c_arm: 40, lock: 50, c_lock: 50 }, solve: true })) < 1e-4, 'S7-5a in a new pose the gear, the slide and the limit follow on the copy too');
    const dog = JSON.parse(fs.readFileSync(new URL('../examples/cyber_dog.rig.json', import.meta.url))).ops, D = F('s7_dog', [...dog, { op: 'copy_body', from: 'hips', as: 'd', move: [5, 0, 0] }]), cyl = D.state.bones.find((b) => b.name === 'd_knee_f_cyl.L');
    ok(cyl?.aim?.target === 'd_knee_f_rod.L' && cyl.piston?.rod === 'd_knee_f_rod.L', `S7-5a a piston comes along: ${JSON.stringify([cyl?.aim, cyl?.piston])}`);
  }
  // 5. copy_body: the copy moves as the original does, moved, turned and scaled
  {
    const base = [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'add_socket', name: 'back', at: 'chest.mid' }, { op: 'procedural_clip', kind: 'walk' }];
    const fg = F('s7_copy', [...base, { op: 'copy_body', from: 'hips', as: 'b', move: [1.5, 0, 0], turn: 90, scale: 0.5 }]), src = fg.state.bones.filter((b) => !b.copyOf), cp = fg.state.bones.filter((b) => b.copyOf);
    ok(cp.length && cp.every((b) => b.name.startsWith('b_')) && fg.state.sockets.some((s) => s.name === 'b_back'), `S7-5 ${src.length} bones, ${cp.length} copied, sockets ${fg.state.sockets.map((s) => s.name)}`);
    const a0 = src.find((b) => b.name === 'hips').head; let worst = 0, dist = 0;
    const W = clipFrames(fg.state.bones, fg.state.clips.find((c) => c.name === 'walk'), { settings: fg.state.settings });
    for (const w of W.worlds) for (const b of cp) { const o = w.get(b.copyOf).p, c = w.get(b.name).p, d = [o[0] - a0[0], o[1], o[2] - a0[2]], want = [a0[0] + 1.5 + d[2] * 0.5, d[1] * 0.5, a0[2] - d[0] * 0.5]; worst = Math.max(worst, Math.hypot(...want.map((v, i) => v - c[i]))); dist = Math.max(dist, Math.abs(d[2])); }
    ok(worst < 1e-3 && dist > 0.1, `S7-5 copied joints are off by at most ${(worst * 1000).toFixed(3)} mm`);
    const r = await fg.check({ flex: false }), r0 = await F('s7_one', base).check({ flex: false });
    ok(r.score >= r0.score, `S7-5 the copy costs no score: ${r0.score} -> ${r.score}`);
    ok(throws(() => F('s7_twice', [...base, { op: 'copy_body', from: 'hips', as: 'b' }, { op: 'copy_body', from: 'hips', as: 'b' }]), /already|b_hips/) && throws(() => F('s7_nob', [...base, { op: 'copy_body', from: 'hip', as: 'b' }]), /hips/), 'S7-5 the same name twice and a wrong bone are refused with a hint');
  }
  // 7. export: another size, jpeg textures, the real walking speed; the plain file is untouched by either
  {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), fg = F('s7_exp', [{ op: 'new_skeleton', template: 'humanoid', flesh: true }, { op: 'settings', textures: 'bake', textureSize: 512 }, { op: 'add_socket', name: 'back', at: 'chest.mid' }, { op: 'procedural_clip', kind: 'walk' }]);
    const a = await fg.glb({}), info = {}, b = await fg.glb(info, { scale: 2, textureFormat: 'jpeg' }), again = await fg.glb({});
    ok(Buffer.compare(Buffer.from(a), Buffer.from(again)) === 0, 'S7-7 the plain export is the same file before and after');
    const A = await io.readBinary(a), B = await io.readBinary(b), pts = (D) => D.getRoot().listMeshes().flatMap((m) => m.listPrimitives().map((p) => p.getAttribute('POSITION'))), pa = pts(A), pb = pts(B); let e = 0;
    pa.forEach((x, i) => { const X = x.getArray(), Y = pb[i].getArray(); for (let k = 0; k < X.length; k++) e = Math.max(e, Math.abs(X[k] * 2 - Y[k])); });
    ok(pa.length === pb.length && e < 1e-4, `S7-7 scale 2: every vertex twice as far (off by ${e})`);
    const T = B.getRoot().listTextures(); ok(T.length > 1 && T.every((t) => t.getMimeType() === 'image/jpeg' && t.getImage()[0] === 0xff && t.getImage()[1] === 0xd8) && b.byteLength < a.byteLength, `S7-7 jpeg: ${a.byteLength >> 10} -> ${b.byteLength >> 10} KB, ${T.map((t) => t.getMimeType())}`);
    const sharp = (await import('sharp')).default, W = 61, H = 43, px = new Uint8Array(W * H * 3); for (let i = 0; i < W * H; i++) { px[i * 3] = (i % W) * 4; px[i * 3 + 1] = ((i / W) | 0) * 5; px[i * 3 + 2] = 90; }
    const back = await sharp(Buffer.from(encodeJpeg(px, W, H, 88))).raw().toBuffer(), rms = Math.sqrt(px.reduce((s, v, i) => s + (v - back[i]) ** 2, 0) / px.length); ok(rms < 2.5, `S7-7 a picture comes back as it went in: rms ${rms.toFixed(2)}`);
    const p1 = await fg.pace(1), p2 = await fg.pace(2); ok(p1.walk?.metresPerSecond > 0.1 && Math.abs(p2.walk.metresPerSecond - 2 * p1.walk.metresPerSecond) < 0.01, `S7-7 pace: ${JSON.stringify(p1)} ${JSON.stringify(p2)}`);
    const skid = await F('s7_skid', [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'procedural_clip', kind: 'walk' }]).pace(1); ok(skid.walk?.slides && !skid.walk.metresPerSecond && /no speed fits/.test(paceNote(skid)), `S7-7 a walk that skates gets no number: ${JSON.stringify(skid)}`);
    for (const [o, re] of [[{ scale: -1 }, /scale/], [{ textureFormat: 'gif' }, /png \| jpeg/], [{ textureQuality: 5 }, /30 to 100/]]) { let m = ''; try { await fg.glb({}, o); } catch (x) { m = x.message; } ok(re.test(m), `S7-7 refused: ${JSON.stringify(o)} -> ${m}`); }
  }
  // 6. a head of every kind: no complaint, a mouth that opens, lids that cover the eye
  {
    const neck = [{ op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.1, 0] }, { op: 'add_bone', name: 'neck', parent: 'root', head: [0, 0.1, 0], tail: [0, 0.35, 0.02] }, { op: 'add_shape', id: 'neck', kind: 'capsule', from: [0, 0.09, 0], to: 'neck.tail', radius: [0.09, 0.06], bone: 'neck', material: 'skin' }];
    const blink = Object.fromEntries([['lid.L', 118], ['lid.R', 118], ['lidlow.L', 62], ['lidlow.R', 62]].map(([b, v]) => [b, [[0, 0], [0.2, v], [0.4, 0]]]));
    for (const kind of Object.keys(CREATURE_HEADS)) {
      const fg = F(`s7_${kind}`, [...neck, { op: 'add_creature_head', kind, parent: 'neck' }, { op: 'add_clip', name: 'act', duration: 0.4, keys: { jaw: [[0, 0], [0.2, 60], [0.4, 0]], ...blink } }]), r = await fg.check({ flex: true }), bad = r.problems.filter((p) => p.severity !== 'info');
      ok(!bad.length && r.score === 100, `S7-6 ${kind}: ${r.score} ${bad.map((p) => `${p.code} ${p.msg.slice(0, 160)}`).join(' | ')}`);
      ok(['mouth', 'head_top'].every((s) => fg.state.sockets.some((x) => x.name === s)) && fg.state.bones.find((b) => b.name === 'jaw').joint.kind === 'mouth', `S7-6 ${kind}: sockets and jaw`);
    }
    const two = F('s7_two', [{ op: 'new_skeleton', template: 'quadruped', flesh: true }, { op: 'add_creature_head', kind: 'dog' }, { op: 'add_creature_head', as: 'h2', kind: 'cat', parent: 'chest', at: [0.5, 1.2, 0.5], front: [1, 0, 1] }]);
    ok(two.state.bones.filter((b) => /(^|_)head$/.test(b.name)).length === 2 && two.state.bones.some((b) => b.name === 'h2_lid.R'), 'S7-6 a template head replaced and a second head beside it');
    ok(throws(() => F('s7_h', [...neck, { op: 'add_creature_head' }]), /parent/) && throws(() => F('s7_h', [...neck, { op: 'add_creature_head', parent: 'nek' }]), /'neck'/) && throws(() => F('s7_h', [...neck, { op: 'add_creature_head', parent: 'neck' }, { op: 'add_creature_head', parent: 'neck' }]), /as:'h2'/), 'S7-6 what is missing is said with what to do');
  }
}
