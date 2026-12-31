// Tests of add_feathered_wing and wing_clip (npm test -- --only=plumage): rest pose, mirroring, folding, export modes, templates, copies,
// detail levels, replacement, hints and mistakes that explain themselves.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Forge } from '../core/forge.js';
import { decodePng } from '../core/textures.js';
import { worldPose } from '../core/anim.js';
import { quatRotate, sub, add, scale, len, dot, norm } from '../core/math.js';

const F = (n, ops) => new Forge(n, { ops }), more = (f, ...ops) => new Forge(f.name, { ops: [...f.doc.ops, ...ops] }), // (never apply(): that saves to models/)
  codes = (r, c) => r.problems.filter((p) => p.code === c), io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const fails = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message) || e.message; } };
const body = [{ op: 'add_bone', name: 'hips', head: [0, 1, -0.28], tail: [0, 1, 0] }, { op: 'add_bone', name: 'chest', parent: 'hips', head: [0, 1, 0], tail: [0, 1.02, 0.3] },
  { op: 'add_shape', id: 'trunk', kind: 'loft', from: [0, 1, -0.45], to: [0, 1.02, 0.35], sections: [[0, 0.04, 0.04], [0.5, 0.14, 0.14], [1, 0.06, 0.06]], bones: ['hips', 'chest'], color: '#775544' }];
const wing = (o = {}) => ({ op: 'add_feathered_wing', name: 'wing.L', on: 'chest', at: [0.09, 1.05, 0.1], span: 1.1, textureSize: 256, mirror: true, ...o });
const solved = (bones, quats, t) => worldPose(bones, { quats, solve: true, t }), tipOf = (W, b) => { const x = W.get(b.name); return add(x.p, scale(quatRotate(x.q, sub(b.tail, b.head)), 1)); };
const at = (clip, t) => Object.fromEntries(Object.entries(clip.quats).map(([b, l]) => [b, l.reduce((a, k) => (Math.abs(k[0] - t) < Math.abs(a[0] - t) ? k : a))[1]]));

export async function runPlumageTests(ok) {
  const fg = F('fw', [...body, wing(), ...['flap', 'fold', 'rest'].map((kind) => ({ op: 'wing_clip', kind }))]), built = await fg.build(), B = built.bones, L = built.parts.find((p) => p.name === 'wing.L'), R = built.parts.find((p) => p.name === 'wing.R'), clip = (n) => fg.state.clips.find((c) => c.name === n);
  ok(L && R && B.filter((b) => b.fan).length === 22 && ['wing_1.L', 'wing_2.L', 'wing_3.L', 'wing_1.R'].every((n) => B.some((b) => b.name === n)), `both wings, their arms and 22 fan bones: ${B.length} bones`);
  { let bad = 0, far = 0; for (let i = 0; i < L.weights.length; i += 4) if (Math.abs(L.weights[i] + L.weights[i + 1] + L.weights[i + 2] + L.weights[i + 3] - 1) > 1e-5) bad++; for (const x of [...L.positions, ...L.normals]) if (!Number.isFinite(x)) far++; ok(!bad && !far, `weights sum to 1 and every number is finite (${bad}, ${far})`); }
  { let worst = 0; for (let i = 0; i < L.positions.length; i += 3) worst = Math.max(worst, Math.abs(L.positions[i] + R.positions[i]), Math.abs(L.positions[i + 1] - R.positions[i + 1]), Math.abs(L.positions[i + 2] - R.positions[i + 2])); ok(worst < 1e-4, `the .R wing is the mirror image (${worst})`); }
  { const W = solved(B, {}); let worst = 0; for (const b of B) if (b.fan) { const q = W.get(b.name).q; worst = Math.max(worst, 1 - Math.abs(q[3])); } ok(worst < 1e-6, `at rest the solver turns no feather (${worst})`); }
  { const fans = B.filter((b) => b.fan && b.fan.side > 0), spread = (W) => { const d = (b) => norm(quatRotate(W.get(b.name).q, sub(b.tail, b.head))); return Math.acos(Math.max(-1, Math.min(1, dot(d(fans[0]), d(fans.at(-1)))))) * 57.3; }, reach = (W) => Math.max(...fans.map((b) => tipOf(W, b)[0])), c = clip('fold'), open = solved(B, at(c, 0)), shut = solved(B, at(c, c.duration));
    ok(spread(open) > 60 && spread(shut) < 25, `the fan shuts by itself: ${spread(open).toFixed(0)} to ${spread(shut).toFixed(0)} degrees`); ok(reach(shut) < reach(open) * 0.45, `the shut wing lies by the body: ${reach(open).toFixed(2)} to ${reach(shut).toFixed(2)} m`);
    const mirrored = fans.every((b) => { const r = B.find((x) => x.name === b.name.replace('.L', '.R')), p = tipOf(shut, b), q = tipOf(shut, r); return len([p[0] + q[0], p[1] - q[1], p[2] - q[2]]) < 2e-3; }); ok(mirrored, 'both wings fold alike'); }
  { const c = clip('flap'), q = c.quats['wing_1.L']; ok(c.loop !== false && len(sub(q[0][1], q.at(-1)[1])) < 1e-4, 'the beat closes its loop'); ok(!Object.keys(c.quats).some((b) => !/^wing_/.test(b)), 'a flap keys only wing bones'); }
  const rep = await fg.check({ flex: true }); ok(rep.score >= 96 && !['unused-bones', 'bone-outside', 'web-stretch', 'wing-still', 'hand-feathers'].some((c) => codes(rep, c).length), `a clean check: ${rep.score} ${rep.problems.map((p) => p.code)}`);
  for (const textures of ['vertex', 'uv', 'bake']) {
    const g = await F('fw_' + textures, [...body, wing({ glow: textures === 'uv' ? 1 : undefined }), { op: 'wing_clip', kind: 'fold' }, { op: 'settings', textures, textureSize: 256 }]).glb(), d = await io.readBinary(new Uint8Array(g)), prims = d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => p.getMaterial()?.getAlphaMode() === 'MASK'), m = prims[0]?.getMaterial();
    ok(prims.length === 2 && m.getBaseColorTexture() && m.getNormalTexture() && prims.every((p) => p.getAttribute('COLOR_0') && p.getAttribute('TEXCOORD_0')), `${textures}: each wing is one masked primitive with its picture (${prims.length})`); ok(prims[0].getMaterial().getBaseColorTexture() === prims[1].getMaterial().getBaseColorTexture(), `${textures}: the pair shares one picture`); if (textures === 'uv') ok(!!m.getEmissiveTexture(), 'glow has its own map');
    const ch = d.getRoot().listAnimations()[0].listChannels().filter((c) => /fan/.test(c.getTargetNode().getName()) && c.getTargetPath() === 'rotation'); ok(ch.length === 22, `${textures}: the GLB holds the solved feathers (${ch.length} channels)`);
    if (textures === 'vertex') { const b = Buffer.from(m.getBaseColorTexture().getImage()), im = decodePng(b); ok(im.w === 256 && b[25] === 6, `the picture has see-through edges and the size asked for (${im.w})`); }
  }
  { let t = F('fw_bird', [{ op: 'new_skeleton', template: 'bird', flesh: true }]); const had = t.state.shapes.some((s) => /^wing:wing_1/.test(s.id)); if (had) { t = more(t, { op: 'add_feathered_wing', name: 'wing.L', style: 'falcon', textureSize: 256, mirror: true }); ok(!t.state.shapes.some((s) => /^wing:/.test(s.id)) && t.state.solids.filter((s) => s.csg?.prim?.kind === 'feathers').length === 2, 'a template bird: its own wing bones are dressed, its flat panels go'); await t.build(); } else ok(true, 'the template has no flat panels'); }
  { const n = fg.state.bones.length, g = more(fg, wing({ style: 'owl' })); ok(g.state.bones.length === n && g.state.solids.filter((s) => s.csg?.prim?.kind === 'feathers').length === 2 && g.state.solids.find((s) => s.name === 'wing.L').csg.prim.style === 'owl', 'the same name again replaces the wing and keeps the arm'); }
  { const c = F('fw_copy', [...body, wing({ colors: ['#ff0000'] }), { op: 'wing_clip', kind: 'fold' }, { op: 'copy_body', from: 'hips', as: 'b', move: [3, 0, 0], turn: 90 }]), b = await c.build(), k = b.bones.filter((x) => x.fan); ok(k.length === 44 && k.every((x) => x.fan.arm.every((n) => b.bones.some((y) => y.name === n))), `a copy's feathers follow the copy's arm (${k.length})`);
    const W = solved(b.bones, {}); ok(k.every((x) => 1 - Math.abs(W.get(x.name).q[3]) < 1e-6), 'a turned copy is still at rest'); }
  { const g = F('fw_lod', [...body, wing(), { op: 'add_lods', levels: [0.25] }]), info = {}; await g.glb(info); const w = (await g.build())._lods?.levels[0].parts.find((p) => p.name === 'wing.L'); ok(w && w.indices.length < L.indices.length * 0.5, `a coarser wing for the detail level: ${L.indices.length / 3} to ${w?.indices.length / 3} triangles`); }
  { let s = F('fw_still', [...body, wing(), { op: 'add_clip', name: 'nod', duration: 1, keys: { chest: [[0, [0, 0, 0]], [0.5, [5, 0, 0]], [1, [0, 0, 0]]] } }]); ok(codes(await s.check({ flex: false }), 'wing-still').length === 1, 'check says when no clip moves the wing');
    s = more(s, { op: 'wing_clip', kind: 'flap', into: 'nod' }); ok(s.state.clips.length === 1 && !!s.state.clips[0].quats?.['wing_1.L'], 'into lays the wings on a clip that exists'); s = more(s, { op: 'wing_clip', kind: 'glide', into: 'nod', wing: 'wing.R' }); ok(!codes(await s.check({ flex: false }), 'wing-still').length, 'a wing moved by a lower layer of a clip is not called still'); }
  { const r = await F('fw_loose', [...body, wing({ at: [0.09, 1.45, 0.1] })]).check({ flex: false }); ok(codes(r, 'wing-loose').length === 2, 'check says when the shoulder is outside the body'); ok(!codes(rep, 'wing-loose').length, 'and not when it is inside'); }
  const T = (o, re) => fails(() => F('x', [...body, wing(o)]), re);
  ok(T({ at: undefined }, /at:\[x,y,z\]/) === true, 'no wing bones and no place: it asks for the shoulder'); ok(T({ on: 'nope' }, /no bone 'nope'/) === true, 'an unknown bone'); ok(T({ colors: { tail: '#fff' } }, /no row 'tail'/) === true, 'an unknown row'); ok(T({ bars: { count: 3 } }, /bars/) === true, 'bars without a colour'); ok(T({ bones: ['hips', 'chest'], at: undefined }, /three bones/) === true, 'an arm of two bones'); ok(T({ name: 'wing' }, /needs a side/) === true, 'a mirror without a side');
  ok(fails(() => F('x', [...body, { op: 'wing_clip', kind: 'flap' }]), /add_feathered_wing first/) === true, 'a clip without a wing');
}
