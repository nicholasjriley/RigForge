// Tests of add_creature_head {style:'real'} (npm test -- --only=realhead): every kind builds its bones and mirrors, short kinds are
// short, the snout never follows the jaw, mixing, second heads, mistakes that explain themselves, and the guide's recipe checks clean.
import { Forge } from '../core/forge.js';
import { REAL_HEADS, REAL_HORNS } from '../core/realhead.js';

const F = (n, ops) => new Forge(n, { ops }), fails = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message) || e.message; } };
const neck = [{ op: 'settings', textures: 'bake', textureSize: 512, detail: 0.02, maxTris: 9000 }, { op: 'add_bone', name: 'root', head: [0, 0, -0.34], tail: [0, 0.3, -0.34] }, { op: 'add_bone', name: 'neck', parent: 'root', head: [0, 0.3, -0.34], tail: [0, 1, -0.16] }];
const head = (o = {}) => ({ op: 'add_creature_head', style: 'real', parent: 'neck', size: 1, front: [0, -0.3, 1], detail: 0.013, ...o });
const SHORT = ['dragon', 'brute', 'finned', 'beaked', 'maned', 'armoured'];

export async function runRealHeadTests(ok) {
  const kinds = Object.keys(REAL_HEADS), docs = {};
  for (const kind of kinds) { let f; try { f = docs[kind] = F(kind, [...neck, head({ kind })]); } catch (e) { ok(false, `${kind}: ${e.message}`); continue; }
    const S = f.state, B = new Set(S.bones.map((b) => b.name)), eyes = kind !== 'abyss'; ok(['head', 'jaw', 'tongue_1', 'tongue_3', ...(eyes ? ['eye.L', 'eye.R', 'lid.L', 'lidlow.R'] : [])].every((b) => B.has(b)), `${kind}: bones of a head`);
    // every flesh piece of one side is the mirror of the other
    let bad = []; const pt = (q) => (q == null ? null : Array.isArray(q) ? q : q.offset); for (const a of S.shapes) { if (!/\.L$/.test(a.id)) continue; const b = S.shapes.find((x) => x.id === a.id.replace(/L$/, 'R')); if (!b) { bad.push(a.id); continue; } for (const k of ['center', 'from', 'to']) { const p = pt(a[k]), q = pt(b[k]); if (p && (Math.abs(p[0] + q[0]) > 2e-4 || Math.abs(p[1] - q[1]) > 2e-4 || Math.abs(p[2] - q[2]) > 2e-4)) { bad.push(`${a.id}.${k}`); break; } } } ok(!bad.length, `${kind}: left and right match (${bad.slice(0, 4)})`); }
  { // the reply of the tool: keys, the neck's radius, the material
    const f = F('r', neck), r = f.apply([head({ kind: 'dragon' })]), t = JSON.stringify(r); ok(/open_mouth/.test(t) && /neckRadius/.test(t) && /hide/.test(t), `the reply has keys, neckRadius and material: ${t.slice(0, 300)}`); }
  { // short and long: eye to snout against the depth of the skull
    const ratio = (k) => { const S = docs[k].state, s = S.shapes.find((x) => x.id === 'skull'), e = S.bones.find((b) => b.name === 'eye.L').head, tip = S.bones.find((b) => b.name === 'head'), z = [0, -0.3 / Math.hypot(0.3, 1), 1 / Math.hypot(0.3, 1)], to = s.to.offset.map((v, i) => v + tip.head[i]); return to.reduce((a, v, i) => a + (v - e[i]) * z[i], 0); };
    const s = ['dragon', 'maned', 'armoured'].map(ratio), l = ['wyvern', 'crocodile', 'trex'].map(ratio); ok(Math.max(...s) < 0.5 && Math.min(...l) > 0.52, `eye to snout as a share of the head: short ${s.map((v) => v.toFixed(2))}, long ${l.map((v) => v.toFixed(2))}`); }
  ok(docs.finned.state.shapes.length > 20 && docs.finned.state.solids.some((x) => x.web), 'finned has webs'); ok(docs.beaked.state.solids.some((x) => x.name === 'beak') && !docs.beaked.state.solids.some((x) => /^tooth/.test(x.name)), 'beaked has a beak and no teeth');
  ok(docs.brute.state.solids.filter((x) => /^tusk/.test(x.name)).length === 2, 'brute has two tusks'); ok(docs.maned.state.bones.some((b) => b.name === 'beard_3'), 'maned has a beard on bones');
  { // later shapes win: the hide's marks must lie under the gum, and nothing may be laid over a socket that is already carved
    const wrong = []; for (const k of kinds) { const id = docs[k].state.shapes.map((x) => x.id), before = (a, b) => { const i = id.indexOf(a), j = id.indexOf(b); if (i >= 0 && j >= 0 && i > j) wrong.push(`${k}: ${a} after ${b}`); }; before('jaw_coat', 'jaw_in'); before('pale', 'mouth_in'); before('snout_mark', 'mouth_in'); for (const x of id) if (/^(bridge|jowl|frown)/.test(x)) before(x, 'socket.L'); }
    ok(!wrong.length && docs.brute.state.shapes.some((x) => /^bridge/.test(x.id)), `gum over hide, folds under sockets: ${wrong.slice(0, 4).join(', ')}`); }
  for (const horns of REAL_HORNS) ok(!!F('h', [...neck, head({ kind: 'wyvern', horns })]), `horns ${horns}`);
  { const n = (o) => F('o', [...neck, head({ kind: 'maned', ...o })]).state.solids.length; ok(n({ frills: 0 }) < n({}) - 20, 'frills 0 takes the mane away'); ok(n({ teeth: 'none' }) < n({}), 'teeth none'); }
  { const f = F('m', [...neck, head({ kind: 'dragon', mix: { kind: 'viper', amount: 0.5 } })]); ok(f.state.bones.some((b) => b.name === 'jaw'), 'a mix builds'); }
  { const f = F('two', [...neck, head({ kind: 'dragon', at: [-0.7, 1, 0] }), head({ kind: 'brute', as: 'h2', at: [0.7, 1, 0] })]); ok(f.state.bones.some((b) => b.name === 'h2_jaw'), 'a second head'); }
  for (const [o, re] of [[{ kind: 'dog' }, /real/], [{ kind: 'dragon', style: 'cartoon', mix: { kind: 'trex', amount: 0.5 } }, /real/], [{ kind: 'dragon', mix: { kind: 'trex' } }, /mix/], [{ kind: 'dragon', horns: 'curled' }, /horns/], [{ kind: 'dragon', frills: 9 }, /frills/], [{ kind: 'brute', style: 'cartoon' }, /real/]]) { const r = fails(() => F('x', [...neck, head(o)]), re); ok(r === true, `explains ${JSON.stringify(o)}: ${r}`); }
  { const r = fails(() => F('x', [...neck, { op: 'add_solid', name: 's', kind: 'tube', points: [[0, 1, 0], [0, 1.2, 0]], radii: [0.02, 0.01], bone: 'neck', stretchy: true }]), /stretchy/); ok(r === true, `stretchy needs bones: ${r}`); }
  { // the guide's recipe, with the mouth opened: clean, and the snout stays where it is
    const f = F('g', [...neck, head({ kind: 'dragon' }), { op: 'add_shape', id: 'neck', kind: 'loft', from: 'neck.head', to: 'neck.tail', sections: [[0, 0.34, 0.36], [1, 0.21, 0.21]], bones: ['neck'], material: 'hide', color: '#5d4436' }, { op: 'add_clip', name: 'roar', duration: 0.6, keys: { jaw: [[0, 0], [0.3, 40], [0.6, 0]] } }]), b = await f.build(), jaw = b.bones.findIndex((x) => x.name === 'jaw'), of = (g) => b.parts.filter((p) => p.kind !== 'solid' && p.name.includes(g));
    const on = (p) => { let s = 0; for (let i = 0; i < p.weights.length; i++) if (p.joints[i] === jaw) s = Math.max(s, p.weights[i]); return s; }; const sk = of('skull')[0], jw = of('jaw_flesh')[0]; ok(sk && on(sk) < 1e-6, `the skull never follows the jaw (${sk && on(sk)})`); ok(jw && (on(jw) > 0.99 || b.bones[jaw].name === jw.bone), 'the jaw does');
    const r = await f.check({ flex: true }), w = r.problems.filter((p) => p.severity !== 'info' && !/^tri-/.test(p.code)); ok(!w.length && r.score >= 94, `checks clean (${r.score}): ${w.map((p) => `${p.code} ${p.msg}`.slice(0, 160)).join(' | ')}`); }
}
