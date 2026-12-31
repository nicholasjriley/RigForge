// Tests of add_skin (npm test -- --only=skinmap): zones, one scale at a time, sizes, colours, the baked maps, checks, include, detail levels
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { Forge } from '../core/forge.js';
import { parseColor } from '../core/ops.js';
import { decodePng } from '../core/textures.js';
import { moveSkin, skinFields, growSeeds, SKIN_PRESETS, CH } from '../core/skinmap.js';
import { furFlow } from '../core/fur.js';

const F = (n, ops) => new Forge(n, { ops }), io = new NodeIO().registerExtensions(ALL_EXTENSIONS), codes = (r, c) => r.problems.filter((p) => p.code === c);
const fails = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message) || e.message; } };
const beast = [{ op: 'new_skeleton', template: 'quadruped', flesh: true, body: 2 }];
const ids = F('b', beast).state.shapes.filter((s) => (s.mode || 'add') === 'add').map((s) => s.id);
const dress = (skin, set = {}) => [...beast, { op: 'add_skin', name: 'hide', kind: 'dragon', ...skin }, { op: 'assign_material', ids, material: 'hide' }, { op: 'settings', textureSize: 512, detail: 0.03, ...set }];
const seedsOf = async (f, texel = 0.002) => {
  const b = await f.build(), parts = b.parts.map((p) => ({ ...p })), hi = Math.max(...parts.flatMap((p) => [p.positions.reduce((a, v) => Math.max(a, v), -9) - p.positions.reduce((a, v) => Math.min(a, v), 9)]));
  const flow = furFlow(f.state.bones, parts, {}), Z = skinFields(f.state.bones, parts, b.materials, flow, { parseColor, bodySize: hi }); return { parts, Z, G: growSeeds(parts, Z, { texel }) };
};
const rows = (G) => { const n = G.D.length / G.n; return Array.from({ length: G.n }, (_, i) => { const d = G.D.subarray(i * n, i * n + n); return { p: [d[0], d[1], d[2]], n: [d[3], d[4], d[5]], a: d[12], b: d[13], kind: d[14], rgb: d[17] < 0 ? null : [d[17], d[18], d[19]] }; }); };

export async function runSkinTests(ok) {
  const f = F('sk', dress({ size: 0.03, zones: [{ where: 'belly', color: '#ff0000', mix: 1 }] })), { parts, G } = await seedsOf(f), S = rows(G);
  ok(G.n > 800 && [0, 1, 2].every((k) => S.some((s) => s.kind === k)), `plates, scales and pebbles, each placed by itself (${G.n})`);
  { // the back carries larger scales than the knees, by the zones' own numbers
    const mean = (l) => l.reduce((a, s) => a + s.a, 0) / Math.max(1, l.length), plates = S.filter((s) => s.kind === 0), pebbles = S.filter((s) => s.kind === 2);
    ok(mean(plates) > 1.6 * mean(pebbles), `plates are larger than pebbles (${mean(plates).toFixed(4)} / ${mean(pebbles).toFixed(4)})`);
    ok(plates.filter((s) => s.n[1] > 0).length > 0.6 * plates.length, 'most plates lie on the upper side'); }
  { // no two scales on the same spot, and no holes: every scaled vertex has a scale near it
    let clash = 0; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const d = Math.hypot(...S[i].p.map((v, k) => v - S[j].p[k])); if (d < 0.5 * (Math.min(S[i].a, S[i].b) + Math.min(S[j].a, S[j].b)) && S[i].n[0] * S[j].n[0] + S[i].n[1] * S[j].n[1] + S[i].n[2] * S[j].n[2] > 0.3) clash++; }
    ok(clash < 0.02 * S.length, `scales keep their distance (${clash} pairs too close)`);
    let bare = 0, all = 0; for (const p of parts) if (p.sk) for (let i = 0; i < p.mats.length; i += 7) { if (p.sk[i * CH + 6] + p.sk[i * CH + 7] + p.sk[i * CH + 8] < 0.95) continue; all++; const q = [0, 1, 2].map((k) => p.positions[i * 3 + k]); if (!S.some((s) => Math.hypot(...s.p.map((v, k) => v - q[k])) < 3.2 * Math.max(s.a, s.b))) bare++; }
    ok(all > 50 && bare < 0.02 * all, `no bald spots (${bare} of ${all})`); }
  { const again = await seedsOf(F('sk', dress({ size: 0.03, zones: [{ where: 'belly', color: '#ff0000', mix: 1 }] }))); ok(Buffer.from(again.G.D.buffer).equals(Buffer.from(G.D.buffer)), 'the same scales every time'); }
  { const red = parts.some((p) => p.sk && Array.from({ length: p.mats.length }, (_, i) => p.sk[i * CH + 12] > 0.9 && p.sk[i * CH + 13] > 0.9 && p.normals[i * 3 + 1] < -0.5).some(Boolean)); ok(red, 'the belly takes its colour underneath'); }
  { // the GLB: one textured material, a normal map with relief, scales counted
    const info = {}, g = await f.glb(info), d = await io.readBinary(new Uint8Array(g)), m = d.getRoot().listMaterials().find((x) => x.getBaseColorTexture()), nm = decodePng(Buffer.from(m.getNormalTexture().getImage()));
    const k = nm.rgb.some((v) => v > 1.5) ? 1 / 255 : 1; let bumpy = 0; for (let i = 0; i < nm.rgb.length; i += 3) if (Math.abs(nm.rgb[i] * k - 0.5) + Math.abs(nm.rgb[i + 1] * k - 0.5) > 0.08) bumpy++;
    ok(info.bake?.skin?.scales > 300 && bumpy > 0.1 * nm.w * nm.h, `baked colour and relief (${info.bake?.skin?.scales} scales, ${Math.round((100 * bumpy) / nm.w / nm.h)}% of the normal map)`);
    ok(Buffer.from(g).equals(Buffer.from(await F('sk', dress({ size: 0.03, zones: [{ where: 'belly', color: '#ff0000', mix: 1 }] })).glb())), 'the same bytes twice'); }
  for (const kind of Object.keys(SKIN_PRESETS)) { const i = {}; await F('sk_' + kind, dress({ kind }, { textureSize: 256, detail: 0.04 })).glb(i); ok(i.bake?.skin?.texels > 1000, `${kind} bakes`); }
  { const i = {}; await F('sk_lod', [...dress({ size: 0.04 }), { op: 'add_lods', levels: [0.5] }]).glb(i); ok(i.bake?.skin?.scales > 200, 'with detail levels'); }
  { // the scales are laid out from the whole animal: eyes and nose count though they wear no skin themselves
    const i = {}, ops = dress({ size: 0.05, zones: [{ where: 'eyes', kind: 'pebble', size: 0.5 }, { where: 'snout', kind: 'pebble', size: 0.5 }] }), eyes = F('sk_eye', ops).state.shapes.filter((s) => /eye/i.test(s.id)); await F('sk_eye', ops).glb(i); if (eyes.length) { const own = [...ops, ...eyes.map((s) => ({ op: 'edit_shape', id: s.id, set: { group: 'eyes', material: 'gloss' } }))], k = {}; await F('sk_eye2', own).glb(k); ok(!k.bake.skin.emptyZones, `eyes in a group of their own still make a zone (${k.bake.skin.emptyZones})`); ok(!(await F('sk_eye2', own).check({ flex: false })).problems.some((p) => p.code === 'skin-zone'), 'and check agrees');
      const g = {}; await F('sk_eye3', [...own, { op: 'settings', mergeByMaterial: true }]).glb(g); ok(!g.bake.skin.emptyZones, `also when parts are merged by bone (${g.bake.skin.emptyZones})`); } else ok(false, 'the test animal has eyes'); }
  { // gilded scales
    const orm = async (metal) => { const d = await io.readBinary(new Uint8Array(await F('sk_gilt', dress({ size: 0.05, zones: [{ where: 'back', metal }] }, { textureSize: 256 })).glb())), t = d.getRoot().listMaterials().map((m) => m.getMetallicRoughnessTexture()).find(Boolean), m = decodePng(Buffer.from(t.getImage())), k = m.rgb.some((v) => v > 1.5) ? 1 / 255 : 1; let n = 0; for (let j = 2; j < m.rgb.length; j += 3) if (m.rgb[j] * k > 0.6) n++; return n; };
    const a = await orm(0), b = await orm(1); ok(a === 0 && b > 500, `metal gilds a zone and only when asked (${a}, ${b} texels)`); }
  // checks
  const chk = async (ops) => (await F('c', ops).check({ flex: false }));
  ok(!(await chk(dress({ size: 0.09 }))).problems.some((p) => /^skin-/.test(p.code)), 'a good skin has nothing to say');
  { const r = codes(await chk(dress({ size: 0.004 })), 'skin-fine'); ok(r.length === 1 && r[0].fix?.textureSize > 512, `scales too fine for the texture: ${JSON.stringify(r[0]?.fix)}`); }
  ok(codes(await chk([...beast, { op: 'add_skin', name: 'hide', kind: 'snake' }]), 'skin-unused').length === 1, 'a skin on nothing');
  ok(codes(await chk(dress({}, { textures: 'vertex' })), 'skin-unbaked').length === 1, 'a skin that is not baked');
  ok(codes(await chk(dress({ size: 0.09, zones: [{ where: { at: [9, 9, 9], radius: 0.1 }, kind: 'plate' }] })), 'skin-zone').length === 1, 'a zone that covers nothing');
  { const g = F('on', [...beast, { op: 'add_skin', name: 'hide', kind: 'dragon', on: 'hide', size: 0.09 }]).state, w = g.shapes.filter((s) => s.material === 'hide'); ok(w.length > 8 && !w.some((s) => /eye|claw|hoof/i.test(s.id)), `on:'hide' dresses the flesh, not the eyes (${w.length})`);
    const r = codes(await chk([...beast, { op: 'add_skin', name: 'hide', kind: 'snake' }]), 'skin-unused')[0]; ok(r.fix.ids.length === w.length, 'and the fix lists the same'); }
  { const m = moveSkin({ kind: 'dragon', size: 0.1, zones: [{ where: ['belly', { at: [1, 0, 0], radius: 0.5 }] }] }, 0.5, (a) => a.map((v) => v + 1)); ok(m.size === 0.05 && m.zones[0].where[0] === 'belly' && m.zones[0].where[1].radius === 0.25 && m.zones[0].where[1].at[0] === 2, 'a skin carried into another model keeps its proportions'); }
  // mistakes explain themselves
  const op = (o) => () => F('m', [...beast, { op: 'add_skin', name: 'hide', kind: 'dragon', ...o }]);
  for (const [o, re, what] of [[{ kind: 'dragoon' }, /dragon/, 'kind'], [{ zones: [{ where: 'bely' }] }, /belly/, 'zone word'], [{ zones: [{ where: 'back', kind: 'feather' }] }, /plate, scale/, 'zone kind'], [{ zones: [{ kind: 'plate' }] }, /needs where/, 'no where'], [{ zones: [{ where: 'back', sise: 2 }] }, /unknown 'sise'/, 'field'], [{ name: 'skin' }, /preset name/, 'preset name'], [{ zones: [{ where: { at: [0, 1, 0] } }] }, /radius/, 'place'], [{ on: ['legg*'] }, /no shape or solid/, 'on'], [{ mottle: { amount: 0.5 } }, /color/, 'mottle']]) { const r = fails(op(o), re); ok(r === true, `mistake: ${what} (${r})`); }
}
