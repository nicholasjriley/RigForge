// Pack MakeHuman's CC0 base mesh, targets and skin weights into core/people/human.bin (what add_person builds from).
//   node tools/bake-human.mjs [makehuman/data dir]    (default ~/people-data/mh/makehuman/data)
// Get the data with a sparse clone of github.com/makehumancommunity/makehuman: makehuman/data/{targets,rigs,3dobjs}.
// Only its DATA is used (CC0 since September 2020, its LICENSE.ASSETS.md); none of its program code (AGPL) is.
//
// File: 'RFHM', u32 header length, header JSON, then one brotli block holding every array back to back:
//   pos i32 (base mesh, 1/STEP units) | quads u16 | joint/weight table | targets. Offsets are quantised to STEP, stored as
//   the difference from the previous kept vertex, zigzag, low bytes then high bytes (smooth fields: they pack ~8:1).
// Kept vertices: the body, eyes, teeth, tongue, lashes, the tights / skirt / hair helper meshes, then ONE virtual vertex per
// joint (the centre of its marker cube; a target moves it by the mean of the cube's offsets, so joints follow every body).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
const SRC = process.argv[2] || path.join(os.homedir(), 'people-data', 'mh', 'makehuman', 'data');
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'core', 'people', 'human.bin');
const OBJ = fs.existsSync(path.join(SRC, '3dobjs', 'base.obj')) ? path.join(SRC, '3dobjs', 'base.obj') : path.join(os.homedir(), 'alpha-guide-data', 'downloads', 'makehuman', 'base.obj');
const STEP = 0.002; // decimetres: 0.2 mm
const lines = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/);

const V = [], G = {}; let cur = '';
for (const l of lines(OBJ)) {
  if (l.startsWith('v ')) V.push(l.trim().split(/\s+/).slice(1, 4).map(Number));
  else if (l.startsWith('g ')) cur = l.slice(2).trim();
  else if (l.startsWith('f ')) (G[cur] ||= []).push(l.slice(2).trim().split(/\s+/).map((t) => parseInt(t, 10) - 1));
}
const MESHES = { body: ['body'], eyeL: ['helper-l-eye'], eyeR: ['helper-r-eye'], teeth: ['helper-upper-teeth', 'helper-lower-teeth'], tongue: ['helper-tongue'],
  lashes: ['helper-l-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-1', 'helper-r-eyelashes-2'], tights: ['helper-tights'], skirt: ['helper-skirt'], hair: ['helper-hair'] };
const keep = [], slot = new Int32Array(V.length).fill(-1), meshes = {}, quads = [];
for (const [name, gs] of Object.entries(MESHES)) {
  const fs_ = gs.flatMap((g) => G[g]), ids = [...new Set(fs_.flat())].sort((a, b) => a - b), v0 = keep.length;
  for (const i of ids) { slot[i] = keep.length; keep.push([i]); }
  meshes[name] = { v: [v0, keep.length], f: [quads.length / 4, 0] };
  for (const f of fs_) quads.push(...f.map((i) => slot[i]));
  meshes[name].f[1] = quads.length / 4;
}
const nMesh = keep.length;
// joints: the rig's bone ends (each a list of marker vertices)
const skel = JSON.parse(fs.readFileSync(path.join(SRC, 'rigs', 'default.mhskel'), 'utf8')), joints = {};
const jv = (b, e) => skel.joints[skel.bones[b][e]];
const addJoint = (name, ids) => { joints[name] = keep.length; keep.push(ids); };
for (const g of Object.keys(G)) if (g.startsWith('joint-')) addJoint(g.slice(6), [...new Set(G[g].flat())]);
const LR = (f) => { f('L'); f('R'); };
LR((s) => { for (const b of ['clavicle', 'upperarm01', 'lowerarm01', 'wrist', 'upperleg01', 'lowerleg01', 'foot', 'eye', ...[1, 2, 3, 4, 5].flatMap((f) => [1, 2, 3].map((k) => `finger${f}-${k}`))]) for (const e of ['head', 'tail']) addJoint(`${b}.${s}.${e}`, jv(`${b}.${s}`, e)); addJoint(`ball.${s}`, jv(`toe3-1.${s}`, 'head')); addJoint(`toetip.${s}`, jv(`toe2-3.${s}`, 'tail')); });
for (const b of ['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck03', 'head', 'jaw']) for (const e of ['head', 'tail']) addJoint(`${b}.${e}`, jv(b, e));
const N = keep.length, mean = (row) => (ids) => ids.reduce((a, i) => { const r = row(i); return r ? a.map((x, k) => x + r[k] / ids.length) : a; }, [0, 0, 0]);

// ---- skin weights: the 163-bone rig folded onto Rig Forge's humanoid bones
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', ...['L', 'R'].flatMap((s) => [`eye.${s}`, `shoulder.${s}`, `upperArm.${s}`, `lowerArm.${s}`, `hand.${s}`, ...['thumb', 'index', 'middle', 'ring', 'little'].flatMap((f) => [1, 2, 3].map((k) => `${f}${k}.${s}`)), `upperLeg.${s}`, `lowerLeg.${s}`, `foot.${s}`, `toes.${s}`]), 'jaw'];
const FING = ['', 'thumb', 'index', 'middle', 'ring', 'little'];
const toOurs = (b) => {
  const [, n, , s] = /^(.*?)(\.([LR]))?$/.exec(b); let m; const S = s ? '.' + s : '';
  if (n === 'root' || n === 'spine05' || n === 'pelvis') return 'hips';
  if (n === 'spine04' || n === 'spine03') return 'spine';
  if (n === 'spine02' || n === 'spine01' || n === 'breast') return 'chest';
  if (/^neck/.test(n)) return 'neck';
  if (n === 'clavicle' || n === 'shoulder01') return 'shoulder' + S;
  if (/^upperarm/.test(n)) return 'upperArm' + S; if (/^lowerarm/.test(n)) return 'lowerArm' + S;
  if (n === 'wrist' || /^metacarpal/.test(n)) return 'hand' + S;
  if ((m = /^finger(\d)-(\d)$/.exec(n))) return `${FING[m[1]]}${m[2]}${S}`;
  if (/^upperleg/.test(n)) return 'upperLeg' + S; if (/^lowerleg/.test(n)) return 'lowerLeg' + S;
  if (n === 'foot') return 'foot' + S; if (/^toe/.test(n)) return 'toes' + S;
  if (n === 'eye') return 'eye' + S;
  // (the lower lip, chin and tongue hang from the jaw in the source rig; the rest of the face rides the head)
  let k = b; while (k) { if (k === 'jaw') return 'jaw'; if (k === 'head') return 'head'; k = skel.bones[k]?.parent; }
  return 'head';
};
const wsrc = JSON.parse(fs.readFileSync(path.join(SRC, 'rigs', 'default_weights.mhw'), 'utf8')).weights, acc = Array.from({ length: V.length }, () => ({}));
for (const [b, list] of Object.entries(wsrc)) { const j = BONES.indexOf(toOurs(b)); if (j < 0) throw new Error(b); for (const [i, w] of list) acc[i][j] = (acc[i][j] || 0) + w; }
const wj = new Uint8Array(nMesh * 4), ww = new Uint8Array(nMesh * 4);
for (let k = 0; k < nMesh; k++) {
  const top = Object.entries(acc[keep[k][0]]).map(([j, w]) => [+j, w]).sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, x) => a + x[1], 0);
  if (!(s > 0)) throw new Error(`vertex ${keep[k][0]} has no weight`);
  let left = 255; top.forEach(([j, w], q) => { const x = q === top.length - 1 ? left : Math.min(left, Math.round((w / s) * 255)); wj[k * 4 + q] = j; ww[k * 4 + q] = x; left -= x; });
}

// ---- targets
const T = path.join(SRC, 'targets'), files = [];
const dir = (d, name = (f) => f, ok = () => true) => { for (const f of fs.readdirSync(path.join(T, d)).sort()) if (f.endsWith('.target') && ok(f)) files.push([path.join(T, d, f), name(f.slice(0, -7))]); };
dir('macrodetails', (f) => (f.startsWith('universal-') ? f.replace('universal-', 'u-') : 'r-' + f));
for (const d of ['height', 'proportions']) dir(`macrodetails/${d}`, (f) => (d === 'height' ? 'h-' : 'p-') + f.replace('-averagemuscle-averageweight', ''), (f) => /-averagemuscle-averageweight-/.test(f));
for (const d of ['cheek', 'chin', 'ears', 'eyebrows', 'eyes', 'forehead', 'head', 'mouth', 'neck', 'nose', 'hip', 'torso', 'armslegs', 'buttocks']) dir(d);
dir('stomach', (f) => f, (f) => /tone|pregnant/.test(f));
dir('breast', (f) => 'b-' + f.replace(/^female-|-averagemuscle|-averageweight|-averagefirmness/g, ''), (f) => /^female-(young|old)-averagemuscle-averageweight-(min|max)cup-averagefirmness/.test(f));
for (const r of ['caucasian', 'african', 'asian']) dir(`expression/units/${r}`, (f) => `x-${r}-${f}`);

const chunks = [], heads = [];
let off = 0; const push = (buf) => { const o = off; chunks.push(buf); off += buf.length; return [o, buf.length]; };
const zig = (vals) => { const lo = Buffer.alloc(vals.length), hi = Buffer.alloc(vals.length); vals.forEach((v, i) => { const z = v >= 0 ? v * 2 : -v * 2 - 1; if (z > 65535) throw new Error('range ' + v); lo[i] = z & 255; hi[i] = z >> 8; }); return Buffer.concat([lo, hi]); };
const delta = (cols) => zig([0, 1, 2].flatMap((c) => { let p = 0; return cols.map((r) => { const d = r[c] - p; p = r[c]; return d; }); }));
const q3 = (r) => r.map((x) => Math.round(x / STEP));
const posQ = keep.map((ids) => q3(mean((i) => V[i])(ids)));
const H = { v: 1, source: 'MakeHuman base mesh, targets and default rig weights (CC0 1.0), github.com/makehumancommunity/makehuman', step: STEP, n: N, nMesh, meshes, joints, bones: BONES, targets: {} };
H.pos = push(delta(posQ)); H.quads = push(zig(quads.map((x, i) => x - (i > 3 ? quads[i - 4] : 0)))); H.nQuads = quads.length / 4; H.wj = push(Buffer.from(wj)); H.ww = push(Buffer.from(ww));
for (const [file, name] of files) {
  const m = new Map(); for (const l of lines(file)) { if (!l || l[0] === '#') continue; const [i, x, y, z] = l.trim().split(/\s+/).map(Number); if (z !== undefined) m.set(i, [x, y, z]); }
  const rows = []; keep.forEach((ids, k) => { const q = q3(mean((i) => m.get(i))(ids)); if (q[0] || q[1] || q[2]) rows.push([k, q]); });
  if (!rows.length) { heads.push(name + ' (empty)'); continue; }
  const dense = rows.length > N * 0.7;
  if (dense) { const full = Array.from({ length: N }, () => [0, 0, 0]); for (const [k, q] of rows) full[k] = q; H.targets[name] = { d: push(delta(full)) }; }
  else { let p = 0; H.targets[name] = { n: rows.length, i: push(zig(rows.map(([k]) => { const d = k - p; p = k; return d; }))), d: push(delta(rows.map((r) => r[1]))) }; }
}
const raw = Buffer.concat(chunks), z = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
const hj = Buffer.from(JSON.stringify(H)), h8 = Buffer.alloc(8); h8.write('RFHM', 0); h8.writeUInt32LE(hj.length, 4);
fs.writeFileSync(OUT, Buffer.concat([h8, hj, z]));
console.log(`${path.relative(process.cwd(), OUT)}: ${N} vertices (${nMesh} mesh + ${N - nMesh} joints), ${quads.length / 4} quads, ${Object.keys(H.targets).length} targets; ${(raw.length / 1e6).toFixed(1)} MB raw -> ${((z.length + hj.length) / 1e6).toFixed(2)} MB${heads.length ? `; empty: ${heads.join(', ')}` : ''}`);
