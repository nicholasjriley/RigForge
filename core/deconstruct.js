// Deconstruct: read a finished mesh (STL, GLB/GLTF, OBJ, PLY, FBX) and rebuild it as Rig Forge ops: a skeleton, flesh
// shapes (sphere, ellipsoid, capsule, cylinder, box, loft) and hard solids, in the order an author would write them.
//
//   mesh -> triangles in metres, +Y up, front +Z, standing on y = 0 (units, up axis and centre normalised)
//        -> voxels (inside by ray parity per connected shell, voted over 3 axes; open sheets keep their surface voxels)
//        -> distance to the outside per voxel -> parts: a watershed from the thickest points that splits only at NECKS
//           (a saddle thinner than `split` x the smaller part's thickest point), tiny parts merged into a neighbour
//        -> per part: candidate primitives in several frames (PCA, world axes, the part's dominant face normals),
//           scored on the voxels (+ covered part voxels, - covered empty voxels, - a little for neighbours' voxels),
//           nudged by coordinate descent; the simplest within a whisker of the best wins
//        -> what the union still misses becomes new parts (watershed again on the residue); what it over-fills
//           becomes subtract shapes, kept only when the whole model scores better
//        -> mirror pairs (.L/.R, emitted once with mirror:true), a skeleton (from the source rig, or one bone per part
//           joined where the parts touch, or one root), colours from vertex colours / material / texture
//        -> ops + a report (what each part is, how well it fits, the steps) + a silhouette diff image.
// Fidelity is measured with Rig Forge's own SDF code (sdf.js) on the ops as replayed (ops.js), so the number is what
// the build will mesh, not what this file thinks it emitted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { prepShape, makeField } from './sdf.js';
import { replay } from './ops.js';
import { quatRotate as quatRot } from './math.js';

const r3 = (x) => Math.round(x * 1000) / 1000;
const r4 = (x) => Math.round(x * 10000) / 10000;
const rv3 = (v) => v.map(r4);
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a) => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const lin2srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

// ------------------------------------------------------------------------------------------------ loading
let loadersReady = null;
async function loaders() {
  loadersReady ||= (async () => {
    // No DOM in Node: three's image loads become empty textures (texture pixels are read from the file instead)
    // GLTFLoader turns an embedded image into a blob URL through self.URL (a browser global): give it Node's URL
    if (typeof self === 'undefined') globalThis.self = { URL };
    THREE.TextureLoader.prototype.load = function (url, onLoad) { const t = new THREE.Texture(); if (onLoad) setTimeout(() => onLoad(t), 0); return t; };
    const [g, f, s, o, p] = await Promise.all(['GLTFLoader', 'FBXLoader', 'STLLoader', 'OBJLoader', 'PLYLoader'].map((n) => import(`three/addons/loaders/${n}.js`)));
    return { GLTFLoader: g.GLTFLoader, FBXLoader: f.FBXLoader, STLLoader: s.STLLoader, OBJLoader: o.OBJLoader, PLYLoader: p.PLYLoader };
  })();
  return loadersReady;
}

const GENERIC = /^(mesh|object|node|geometry|group|polysurface|default|untitled|scene|root|model|body\d+|part|shape|solid|stl|obj|sketchfab|gltf|rootnode|defaultmaterial|material)?[\s_\-.:]*\d*$/i;
const cleanName = (s) => String(s || '').replace(/\.(stl|obj|ply|glb|gltf|fbx)$/i, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'p$1').slice(0, 32).toLowerCase();

// Texture pixels for a glTF material's base colour map (three's loader in Node leaves the image empty).
async function textureSampler(gltf, map, dir) {
  try {
    const a = gltf.parser.associations.get(map);
    const ti = a?.textures ?? a?.index;
    const tex = gltf.parser.json.textures?.[ti];
    const img = tex && gltf.parser.json.images?.[tex.source ?? tex.extensions?.EXT_texture_webp?.source ?? tex.extensions?.KHR_texture_basisu?.source];
    if (!img) return null;
    let bytes;
    if (img.bufferView != null) bytes = Buffer.from(await gltf.parser.getDependency('bufferView', img.bufferView));
    else if (img.uri?.startsWith('data:')) bytes = Buffer.from(img.uri.split(',')[1], 'base64');
    else if (img.uri) bytes = fs.readFileSync(path.join(dir, decodeURIComponent(img.uri)));
    else return null;
    return await imageSampler(bytes);
  } catch { return null; }
}
// RGB lookup by UV (glTF convention: v down from the top) for any image bytes sharp can read
async function imageSampler(bytes, flipV = false) {
  try {
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(bytes).removeAlpha().resize({ width: 256, height: 256, fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, C = info.channels;
    return (u, v) => {
      if (flipV) v = 1 - v;
      let x = Math.floor((u - Math.floor(u)) * W), y = Math.floor((v - Math.floor(v)) * H);
      x = Math.min(W - 1, Math.max(0, x)); y = Math.min(H - 1, Math.max(0, y));
      const i = (y * W + x) * C;
      return [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    };
  } catch { return null; }
}

// -> { tris Float64Array(9/tri), color Float32Array(3/tri, sRGB), src Int32Array (mesh index), triBone Int32Array|null,
//      meshes [{name, metal, rough}], bones [{name, parent, pos}] | null, format }
export async function loadMesh(file) {
  const ext = path.extname(file).toLowerCase(), buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const L = await loaders();
  let root, gltf = null, linearVC = false;
  if (ext === '.glb' || ext === '.gltf' || ext === '.vrm') {
    gltf = await new L.GLTFLoader().parseAsync(ext === '.gltf' ? buf.toString('utf8') : ab, path.dirname(file) + path.sep);
    root = gltf.scene; linearVC = true;
  } else if (ext === '.fbx') root = new L.FBXLoader().parse(ab, path.dirname(file) + path.sep);
  else if (ext === '.stl') root = new THREE.Mesh(new L.STLLoader().parse(ab), new THREE.MeshStandardMaterial({ color: 0xbdb6aa }));
  else if (ext === '.ply') root = new THREE.Mesh(new L.PLYLoader().parse(ab), new THREE.MeshStandardMaterial({ color: 0xbdb6aa }));
  else if (ext === '.obj') root = new L.OBJLoader().parse(buf.toString('utf8'));
  else throw new Error(`can't read '${ext}' meshes: use .stl, .glb, .gltf, .obj, .ply or .fbx`);
  if (ext === '.stl' || ext === '.ply' || ext === '.obj') root.name = path.basename(file);
  root.updateMatrixWorld(true);

  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position && o.visible !== false) meshes.push(o); });
  if (!meshes.length) throw new Error(`${path.basename(file)}: no meshes in it`);
  const T = [], C = [], S = [], B = [], info = [];
  const boneIndex = new Map(), bones = [];
  const v = new THREE.Vector3(), uv = new THREE.Vector2();
  for (const [mi, m] of meshes.entries()) {
    const g = m.geometry, pos = g.attributes.position, nV = pos.count;
    const W = new Float64Array(nV * 3);
    for (let i = 0; i < nV; i++) {
      if (m.isSkinnedMesh || g.morphAttributes?.position) m.getVertexPosition(i, v); else v.fromBufferAttribute(pos, i);
      v.applyMatrix4(m.matrixWorld);
      W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z;
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const samplers = await Promise.all(mats.map(async (mt) => {
      if (!mt?.map) return null;
      if (gltf) return textureSampler(gltf, mt.map, path.dirname(file));
      // OBJ/FBX: three leaves the image empty in Node; find the file (its own name, else one named like the model)
      const dir = path.dirname(file), base = path.basename(file, path.extname(file)).toLowerCase();
      const named = [mt.map.name, mt.map.userData?.fileName, mt.map.source?.data?.src].filter((x) => typeof x === 'string' && x).map((x) => path.join(dir, path.basename(x.split(String.fromCharCode(92)).join('/'))));
      let img = named.find((f) => fs.existsSync(f));
      if (!img) { const imgs = fs.readdirSync(dir).filter((f) => /[.](png|jpe?g|webp|tga|bmp)$/i.test(f)); img = imgs.find((f) => f.toLowerCase().startsWith(base)) || (imgs.length === 1 ? imgs[0] : null); if (img) img = path.join(dir, img); }
      return img ? imageSampler(fs.readFileSync(img), true) : null;
    }));
    const base = mats.map((mt) => {
      const c = mt?.color ? [mt.color.r, mt.color.g, mt.color.b] : [0.74, 0.71, 0.67];
      return linearVC || mt?.color ? c.map(lin2srgb) : c; // three keeps material colours linear
    });
    const col = g.attributes.color, uvA = g.attributes.uv;
    const idx = g.index ? g.index.array : null, nT = (idx ? idx.length : nV) / 3;
    const groups = g.groups?.length ? g.groups : [{ start: 0, count: nT * 3, materialIndex: 0 }];
    const sk = m.isSkinnedMesh ? m.skeleton : null, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (sk) for (const b of sk.bones) if (!boneIndex.has(b.uuid)) { boneIndex.set(b.uuid, bones.length); bones.push(b); }
    for (const gr of groups) {
      const mIdx = Math.min(gr.materialIndex ?? 0, mats.length - 1);
      for (let t = gr.start / 3; t < Math.min(nT, (gr.start + gr.count) / 3); t++) {
        const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        for (const k of [a, b, c]) T.push(W[k * 3], W[k * 3 + 1], W[k * 3 + 2]);
        let cc = base[mIdx].slice();
        if (col) {
          const vc = [0, 0, 0];
          for (const k of [a, b, c]) { vc[0] += col.getX(k) / 3; vc[1] += col.getY(k) / 3; vc[2] += col.getZ(k) / 3; }
          cc = cc.map((x, i) => x * (linearVC ? lin2srgb(vc[i]) : vc[i]));
        }
        if (samplers[mIdx] && uvA) {
          let u = 0, w = 0;
          for (const k of [a, b, c]) { uv.fromBufferAttribute(uvA, k); u += uv.x / 3; w += uv.y / 3; }
          const px = samplers[mIdx](u, w);
          cc = cc.map((x, i) => x * px[i]);
        }
        C.push(cc[0], cc[1], cc[2]); S.push(mi);
        if (sk && si && sw) { // the bone with the most weight on this triangle
          const acc = new Map();
          for (const k of [a, b, c]) for (let j = 0; j < 4; j++) { const w = sw.getComponent(k, j); if (w > 0) { const bi = si.getComponent(k, j); acc.set(bi, (acc.get(bi) || 0) + w); } }
          let best = -1, bw = 0; for (const [bi, w] of acc) if (w > bw) { bw = w; best = bi; }
          B.push(best >= 0 && sk.bones[best] ? boneIndex.get(sk.bones[best].uuid) : -1);
        } else B.push(-1);
      }
    }
    const mt = mats[0] || {};
    const named = [m.name, m.parent?.name, mt.name].map(cleanName).find((n) => n && !GENERIC.test(n)) || null;
    info.push({ name: named, metal: mt.metalness ?? 0, rough: mt.roughness ?? 1 });
  }
  // a rig in the file (skinned meshes): its bones in world rest pose
  let rig = null;
  if (bones.length) {
    const set = new Set(bones);
    const P = new THREE.Vector3();
    const real = (b) => { const a = gltf?.parser.associations.get(b); const n = a?.nodes != null ? gltf.parser.json.nodes[a.nodes]?.name : null; return n || b.name; };
    rig = bones.map((b) => { b.getWorldPosition(P); let p = b.parent; while (p && !set.has(p)) p = p.parent; return { name: real(b), parent: p ? real(p) : null, pos: [P.x, P.y, P.z] }; });
  }
  return { tris: Float64Array.from(T), color: Float32Array.from(C), src: Int32Array.from(S), triBone: B.some((x) => x >= 0) ? Int32Array.from(B) : null, meshes: info, bones: rig, format: ext.slice(1), file };
}

// ------------------------------------------------------------------------------------------------ normalising
// up 'y' | 'z' | 'x' | 'auto'; unit 'auto' | 'm' | 'cm' | 'mm' | 'in' | number (metres per file unit); height = scale to it
export function normalise(M, { up = 'auto', unit = 'auto', height = null, yaw = 0 } = {}) {
  const t = M.tris, n = t.length / 3, notes = [];
  const bbox = () => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const x = t[i * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } return { lo, hi, ext: hi.map((h, k) => h - lo[k]) }; };
  if (up === 'auto') up = M.format === 'stl' || M.format === '3mf' ? 'z' : 'y'; // printers and CAD are Z-up; glTF/OBJ/FBX are Y-up
  const rot = (f) => { for (let i = 0; i < n; i++) { const p = f(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]); t[i * 3] = p[0]; t[i * 3 + 1] = p[1]; t[i * 3 + 2] = p[2]; } for (const b of M.bones || []) b.pos = f(...b.pos); };
  if (up === 'z') { rot((x, y, z) => [x, z, -y]); notes.push('Z-up file: turned so +Y is up (its -Y side now faces +Z, the front)'); }
  else if (up === 'x') { rot((x, y, z) => [-y, x, z]); notes.push('X-up file: turned so +Y is up'); }
  if (yaw) { const c = Math.cos(yaw * Math.PI / 180), s = Math.sin(yaw * Math.PI / 180); rot((x, y, z) => [c * x + s * z, y, -s * x + c * z]); notes.push(`turned ${yaw} deg about Y`); }
  let b = bbox();
  const big = Math.max(...b.ext);
  let k = 1;
  if (typeof unit === 'number') k = unit;
  else if (unit === 'mm') k = 0.001; else if (unit === 'cm') k = 0.01; else if (unit === 'in') k = 0.0254; else if (unit === 'm') k = 1;
  else if (M.format === 'stl' || M.format === 'obj' || M.format === 'ply' ? big > 8 : big > 200) { k = 0.001; notes.push(`no units in the file and it is ${r3(big)} units across: read as millimetres`); }
  if (M.format === 'fbx' && unit === 'auto' && big > 20) { k = 0.01; notes.push('FBX in centimetres: scaled to metres'); }
  if (height) { k = height / (b.ext[1] || big); notes.push(`scaled to ${height} m tall`); }
  else if (big * k < 0.1) { const k2 = 1 / (b.ext[1] * k || big * k); notes.push(`${r3(big * k * 1000)} mm across is tiny for a game model: scaled to 1 m tall (pass height or unit to choose)`); k *= k2; }
  const cx = (b.lo[0] + b.hi[0]) / 2, cz = (b.lo[2] + b.hi[2]) / 2, y0 = b.lo[1];
  const f = (x, y, z) => [(x - cx) * k, (y - y0) * k, (z - cz) * k];
  rot(f);
  b = bbox();
  return { notes, scale: k, up, bbox: b };
}

// ------------------------------------------------------------------------------------------------ shells
// connected triangle shells (vertices welded on a grid of 1e-5 of the diagonal)
function shells(M, diag) {
  const t = M.tris, nT = t.length / 9, q = diag / 131072 || 1e-9;
  const key = new Map(), vid = new Int32Array(nT * 3);
  let nv = 0;
  for (let i = 0; i < nT * 3; i++) {
    const k = (Math.round(t[i * 3] / q) + 70000) * 140001 * 140001 + (Math.round(t[i * 3 + 1] / q) + 70000) * 140001 + (Math.round(t[i * 3 + 2] / q) + 70000);
    let id = key.get(k); if (id === undefined) { id = nv++; key.set(k, id); } vid[i] = id;
  }
  const par = new Int32Array(nv); for (let i = 0; i < nv; i++) par[i] = i;
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let i = 0; i < nT; i++) { const a = find(vid[i * 3]), b = find(vid[i * 3 + 1]), c = find(vid[i * 3 + 2]); par[b] = a; par[find(c)] = a; }
  const map = new Map(), comp = new Int32Array(nT);
  for (let i = 0; i < nT; i++) { const r = find(vid[i * 3]); let c = map.get(r); if (c === undefined) { c = map.size; map.set(r, c); } comp[i] = c; }
  return { comp, n: map.size };
}

// ------------------------------------------------------------------------------------------------ voxels
function makeGrid(bbox, res) {
  const h = Math.max(...bbox.ext) / res;
  const d = bbox.ext.map((e) => Math.ceil(e / h) + 3);
  const o = bbox.lo.map((x, k) => x + bbox.ext[k] / 2 - (d[k] * h) / 2); // centred: column x mirrors to nx-1-x
  return { h, o, nx: d[0], ny: d[1], nz: d[2], N: d[0] * d[1] * d[2] };
}
const center = (G, v) => { const x = v % G.nx, y = Math.floor(v / G.nx) % G.ny, z = Math.floor(v / (G.nx * G.ny)); return [G.o[0] + (x + 0.5) * G.h, G.o[1] + (y + 0.5) * G.h, G.o[2] + (z + 0.5) * G.h]; };
const vIndex = (G, x, y, z) => x + G.nx * (y + G.ny * z);
function voxelOf(G, p) { const x = Math.floor((p[0] - G.o[0]) / G.h), y = Math.floor((p[1] - G.o[1]) / G.h), z = Math.floor((p[2] - G.o[2]) / G.h); return x < 0 || y < 0 || z < 0 || x >= G.nx || y >= G.ny || z >= G.nz ? -1 : vIndex(G, x, y, z); }

// inside = ray parity per shell, along each axis; a voxel is in when 2 of 3 axes say so. Shells that enclose
// (almost) nothing are open sheets: their surface voxels count instead.
function voxelize(G, M, sh, { clip = false } = {}) {
  const t = M.tris, nT = t.length / 9, dims = [G.nx, G.ny, G.nz];
  const votes = new Uint8Array(G.N), shellOf = new Int32Array(G.N).fill(-1), shellVol = new Float64Array(sh.n), shellArea = new Float64Array(sh.n);
  const ep = [0.000137, 0.000291]; // irrational-ish ray offsets (fractions of a voxel): no ray grazes a CAD edge
  for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3, w = (ax + 2) % 3, nu = dims[u], nw = dims[w];
    const cols = new Map();
    for (let i = 0; i < nT; i++) {
      const A = [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]], B = [t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], Cc = [t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]];
      const au = (A[u] - G.o[u]) / G.h, aw = (A[w] - G.o[w]) / G.h, bu = (B[u] - G.o[u]) / G.h, bw = (B[w] - G.o[w]) / G.h, cu = (Cc[u] - G.o[u]) / G.h, cw = (Cc[w] - G.o[w]) / G.h;
      const den = (bw - cw) * (au - cu) + (cu - bu) * (aw - cw);
      if (Math.abs(den) < 1e-14) continue;
      const u0 = Math.max(0, Math.ceil(Math.min(au, bu, cu) - 0.5 - ep[0])), u1 = Math.min(nu - 1, Math.floor(Math.max(au, bu, cu) - 0.5 - ep[0]));
      const w0 = Math.max(0, Math.ceil(Math.min(aw, bw, cw) - 0.5 - ep[1])), w1 = Math.min(nw - 1, Math.floor(Math.max(aw, bw, cw) - 0.5 - ep[1]));
      for (let iu = u0; iu <= u1; iu++) for (let iw = w0; iw <= w1; iw++) {
        const pu = iu + 0.5 + ep[0], pw = iw + 0.5 + ep[1];
        const l1 = ((bw - cw) * (pu - cu) + (cu - bu) * (pw - cw)) / den, l2 = ((cw - aw) * (pu - cu) + (au - cu) * (pw - cw)) / den, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const pa = ((l1 * A[ax] + l2 * B[ax] + l3 * Cc[ax]) - G.o[ax]) / G.h;
        const key = iu + nu * iw;
        let c = cols.get(key); if (!c) { c = []; cols.set(key, c); }
        c.push(pa, sh.comp[i], den > 0 ? 1 : -1); // (which way the face points along the ray: for the winding count)
      }
    }
    const mark = new Uint8Array(G.N);
    for (const [key, c] of cols) {
      const iu = key % nu, iw = Math.floor(key / nu), by = new Map();
      for (let j = 0; j < c.length; j += 3) { let l = by.get(c[j + 1]); if (!l) { l = []; by.set(c[j + 1], l); } l.push([c[j], c[j + 2]]); }
      for (const [s, l] of by) {
        l.sort((a, b) => a[0] - b[0]);
        // inside = winding count non-zero (overlapping closed parts welded into one shell: a plank through a post) or
        // odd parity (a part modelled inside out); a column whose winding does not come back to 0 (an open sheet)
        // uses parity alone
        const closed = l.reduce((a, h) => a + h[1], 0) === 0;
        let wind = 0;
        for (let j = 0; j + 1 < l.length; j++) {
          wind += l[j][1];
          if (!((j % 2 === 0) || (closed && wind !== 0))) continue;
          const a0 = Math.max(0, Math.ceil(l[j][0] - 0.5)), a1 = Math.min(dims[ax] - 1, Math.floor(l[j + 1][0] - 0.5));
          for (let ia = a0; ia <= a1; ia++) {
            const ix = [0, 0, 0]; ix[ax] = ia; ix[u] = iu; ix[w] = iw;
            const v = vIndex(G, ix[0], ix[1], ix[2]);
            if (!mark[v]) { mark[v] = 1; votes[v]++; }
            if (shellOf[v] < 0) shellOf[v] = s;
            if (ax === 1) shellVol[s] += 1;
          }
        }
      }
    }
  }
  const occ = new Uint8Array(G.N);
  for (let v = 0; v < G.N; v++) if (votes[v] >= 2) occ[v] = 1;
  // open sheets (a cape or leaf modelled as one surface): their own surface voxels
  for (let i = 0; i < nT; i++) {
    const e1 = sub3([t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]]), e2 = sub3([t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]], [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]]);
    shellArea[sh.comp[i]] += len3(cross3(e1, e2)) / 2;
  }
  const open = new Set();
  for (let s = 0; s < sh.n; s++) if (shellArea[s] > 0 && shellVol[s] < (shellArea[s] / (G.h * G.h)) * 0.25) open.add(s);
  if (open.size) for (let i = 0; i < nT; i++) {
    if (!open.has(sh.comp[i])) continue;
    if (clip) { let out = false; for (let e = 0; e < 3; e++) { const a = t[i * 9 + e], b = t[i * 9 + 3 + e], c = t[i * 9 + 6 + e], g0 = G.o[e], g1 = G.o[e] + [G.nx, G.ny, G.nz][e] * G.h; if (Math.max(a, b, c) < g0 || Math.min(a, b, c) > g1) out = true; } if (out) continue; }
    const A = [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]], B = [t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], Cc = [t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]];
    const m = Math.max(1, Math.ceil(Math.max(len3(sub3(B, A)), len3(sub3(Cc, A)), len3(sub3(Cc, B))) / (G.h * 0.5)));
    for (let a = 0; a <= m; a++) for (let b = 0; a + b <= m; b++) {
      const p = [0, 1, 2].map((k) => A[k] + (B[k] - A[k]) * (a / m) + (Cc[k] - A[k]) * (b / m));
      const v = voxelOf(G, p); if (v >= 0) { occ[v] = 1; if (shellOf[v] < 0) shellOf[v] = sh.comp[i]; }
    }
  }
  return { occ, shellOf, openShells: open.size };
}

// exact Euclidean distance (in voxels) from every voxel with mask=1 to the nearest voxel with mask=0 (Felzenszwalb)
function edt(G, mask) {
  const INF = 1e12, f = new Float64Array(G.N);
  for (let v = 0; v < G.N; v++) f[v] = mask[v] ? INF : 0;
  const dims = [G.nx, G.ny, G.nz], strides = [1, G.nx, G.nx * G.ny];
  const n = Math.max(...dims), z = new Float64Array(n + 1), vv = new Int32Array(n), line = new Float64Array(n), out = new Float64Array(n);
  for (let ax = 0; ax < 3; ax++) {
    const len = dims[ax], st = strides[ax], o1 = (ax + 1) % 3, o2 = (ax + 2) % 3;
    for (let a = 0; a < dims[o1]; a++) for (let b = 0; b < dims[o2]; b++) {
      const base = a * strides[o1] + b * strides[o2];
      for (let i = 0; i < len; i++) line[i] = f[base + i * st];
      let k = 0; vv[0] = 0; z[0] = -INF; z[1] = INF;
      const S = (q, p) => ((line[q] + q * q) - (line[p] + p * p)) / (2 * q - 2 * p);
      for (let q = 1; q < len; q++) {
        let s = S(q, vv[k]);
        while (k > 0 && s <= z[k]) { k--; s = S(q, vv[k]); }
        k++; vv[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const p = vv[k]; out[q] = (q - p) * (q - p) + line[p]; }
      for (let i = 0; i < len; i++) f[base + i * st] = out[i];
    }
  }
  const d = new Float32Array(G.N);
  for (let v = 0; v < G.N; v++) d[v] = Math.sqrt(f[v]);
  return d;
}

const NB26 = [];
for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) NB26.push([dx, dy, dz]);
function neighbours(G, v, fn, six = false) {
  const x = v % G.nx, y = Math.floor(v / G.nx) % G.ny, z = Math.floor(v / (G.nx * G.ny));
  for (const [dx, dy, dz] of NB26) {
    if (six && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) !== 1) continue;
    const X = x + dx, Y = y + dy, Z = z + dz;
    if (X < 0 || Y < 0 || Z < 0 || X >= G.nx || Y >= G.ny || Z >= G.nz) continue;
    fn(vIndex(G, X, Y, Z));
  }
}

// connected components of mask (26-connected) -> { lab Int32Array (-1 = none), sizes }
function components(G, mask) {
  const lab = new Int32Array(G.N).fill(-1), sizes = [], stack = [];
  for (let v = 0; v < G.N; v++) {
    if (!mask[v] || lab[v] >= 0) continue;
    const id = sizes.length; let n = 0;
    lab[v] = id; stack.push(v);
    while (stack.length) { const a = stack.pop(); n++; neighbours(G, a, (b) => { if (mask[b] && lab[b] < 0) { lab[b] = id; stack.push(b); } }); }
    sizes.push(n);
  }
  return { lab, sizes };
}

// Watershed from the thickest points: grow regions in order of distance-to-outside, merge two regions where they
// meet unless the meeting point (a saddle) is thinner than split x the smaller region's peak: parts split at necks.
// -> { label Int32Array (-1 = not in mask; region ids from idBase), regions [{id, peak, size}] }
function segment(G, mask, dt, { split = 0.72, minSize = 8, maxParts = 32, idBase = 0, label = null } = {}) {
  const list = [];
  for (let v = 0; v < G.N; v++) if (mask[v]) list.push(v);
  list.sort((a, b) => dt[b] - dt[a] || a - b);
  const lab = new Int32Array(G.N).fill(-1);
  const par = [], peak = [], size = [];
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const join = (a, b) => { a = find(a); b = find(b); if (a === b) return a; if (peak[a] < peak[b]) [a, b] = [b, a]; par[b] = a; size[a] += size[b]; return a; };
  for (const v of list) {
    const d = dt[v], roots = new Set();
    neighbours(G, v, (b) => { if (lab[b] >= 0) roots.add(find(lab[b])); });
    let r;
    if (!roots.size) { r = par.length; par.push(r); peak.push(d); size.push(0); }
    else {
      const rs = [...roots].sort((a, b) => peak[b] - peak[a]);
      r = rs[0];
      for (const o of rs.slice(1)) {
        const ra = find(r), rb = find(o);
        if (ra === rb) continue;
        if (d >= split * Math.min(peak[ra], peak[rb])) r = join(ra, rb); // (surface bumps survive this; mergeRegions absorbs them)
      }
      r = find(r);
    }
    lab[v] = r; size[r]++;
  }
  for (const v of list) lab[v] = find(lab[v]);
  if (process.env.RF_DC_DEBUG) { const m = new Map(); for (const v of list) m.set(lab[v], (m.get(lab[v]) || 0) + 1); console.error('segment raw', par.length, 'seeds ->', m.size, 'regions', [...m].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([r, n]) => `${n}@${peak[r].toFixed(1)}`).join(' ')); }
  // small regions -> the neighbour they touch most; then cap the count (smallest first)
  const count = () => { const m = new Map(); for (const v of list) m.set(lab[v], (m.get(lab[v]) || 0) + 1); return m; };
  const absorb = (rid) => {
    const touch = new Map();
    for (const v of list) if (lab[v] === rid) neighbours(G, v, (b) => { if (lab[b] >= 0 && lab[b] !== rid) touch.set(lab[b], (touch.get(lab[b]) || 0) + 1); });
    let best = -1, bn = 0; for (const [k, n] of touch) if (n > bn) { bn = n; best = k; }
    if (best < 0) return false;
    for (const v of list) if (lab[v] === rid) lab[v] = best;
    peak[best] = Math.max(peak[best], peak[rid]);
    return true;
  };
  let sizes = count();
  for (const [rid, n] of [...sizes].sort((a, b) => a[1] - b[1])) if (n < minSize && sizes.size > 1) { if (absorb(rid)) sizes = count(); }
  while (sizes.size > maxParts) { const [rid] = [...sizes].sort((a, b) => a[1] - b[1])[0]; if (!absorb(rid)) break; sizes = count(); }
  // renumber
  const ids = new Map(), out = label || new Int32Array(G.N).fill(-1), regions = [];
  for (const [rid, n] of [...sizes].sort((a, b) => b[1] - a[1])) { ids.set(rid, idBase + ids.size); regions.push({ id: idBase + ids.size - 1, peak: peak[rid], size: n }); }
  for (const v of list) out[v] = ids.get(lab[v]);
  return { label: out, regions };
}

// ------------------------------------------------------------------------------------------------ fitting
// symmetric 3x3 eigen (Jacobi) -> axes sorted by variance, descending; right-handed
function eig3(m) {
  const a = [[m[0], m[1], m[2]], [m[1], m[3], m[4]], [m[2], m[4], m[5]]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 60; it++) {
    let p = 0, q = 1;
    if (Math.abs(a[0][2]) > Math.abs(a[p][q])) { p = 0; q = 2; }
    if (Math.abs(a[1][2]) > Math.abs(a[p][q])) { p = 1; q = 2; }
    if (Math.abs(a[p][q]) < 1e-18) break;
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
  }
  const out = [0, 1, 2].map((i) => ({ val: Math.max(0, a[i][i]), vec: [V[0][i], V[1][i], V[2][i]] })).sort((x, y) => y.val - x.val);
  out[2].vec = cross3(out[0].vec, out[1].vec);
  return out;
}

// a frame [ex, ey, ez] -> the same axes re-labelled/signed to sit closest to world x, y, z (small, readable rotations)
function tidyFrame(F) {
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let best = null, bs = -1;
  for (const p of perms) { const s = p.reduce((acc, a, i) => acc + Math.abs(F[a][i]), 0); if (s > bs) { bs = s; best = p; } }
  const out = best.map((a, i) => (F[a][i] < 0 ? mul3(F[a], -1) : F[a].slice()));
  out[2] = cross3(out[0], out[1]); // right-handed
  return { frame: out, perm: best };
}
const isWorld = (F) => F.every((e, i) => Math.abs(e[i]) > 0.99985); // within ~1 deg
function eulerOf(F) {
  if (isWorld(F)) return null;
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...F[0]), new THREE.Vector3(...F[1]), new THREE.Vector3(...F[2]));
  const e = new THREE.Euler().setFromRotationMatrix(m, 'XYZ');
  return [e.x, e.y, e.z].map((r) => Math.round(r * 180 / Math.PI * 100) / 100);
}

// statistics of one part's voxels
function partStats(G, vox) {
  const n = vox.length, c = [0, 0, 0], P = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { const p = center(G, vox[i]); P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  c[0] /= n; c[1] /= n; c[2] /= n;
  const m = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) { const x = P[i * 3] - c[0], y = P[i * 3 + 1] - c[1], z = P[i * 3 + 2] - c[2]; m[0] += x * x; m[1] += x * y; m[2] += x * z; m[3] += y * y; m[4] += y * z; m[5] += z * z; }
  for (let k = 0; k < 6; k++) m[k] /= n;
  const e = eig3(m);
  return { n, P, c, eig: e, pca: [e[0].vec, e[1].vec, e[2].vec] };
}
// extents of the part along a frame (centres; +h for the voxel)
function extents(S, F, h) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < S.n; i++) { const p = [S.P[i * 3] - S.c[0], S.P[i * 3 + 1] - S.c[1], S.P[i * 3 + 2] - S.c[2]]; for (let k = 0; k < 3; k++) { const d = dot3(p, F[k]); if (d < lo[k]) lo[k] = d; if (d > hi[k]) hi[k] = d; } }
  return { lo: lo.map((x) => x - h / 2), hi: hi.map((x) => x + h / 2) };
}

// the frame of a part's dominant flat faces (hard-surface parts: PCA of a cube is arbitrary, its faces are not)
function normalFrame(tris, ids) {
  if (!ids || ids.length < 4) return null;
  const N = [], A = [];
  for (const i of ids) {
    const a = [tris[i * 9], tris[i * 9 + 1], tris[i * 9 + 2]];
    const n = cross3(sub3([tris[i * 9 + 3], tris[i * 9 + 4], tris[i * 9 + 5]], a), sub3([tris[i * 9 + 6], tris[i * 9 + 7], tris[i * 9 + 8]], a));
    const ar = len3(n); if (ar < 1e-14) continue;
    N.push(mul3(n, 1 / ar)); A.push(ar);
  }
  if (N.length < 4) return null;
  if (N.length > 6000) { const k = Math.ceil(N.length / 6000); for (let i = 0, j = 0; i < N.length; i += k, j++) { N[j] = N[i]; A[j] = A[i]; } N.length = A.length = Math.ceil(N.length / k); }
  const tot = A.reduce((s, x) => s + x, 0);
  const dominant = (ok) => {
    let best = null, bw = 0;
    const step = Math.max(1, Math.floor(N.length / 400)); // candidate directions: a sample of the normals
    for (let i = 0; i < N.length; i += step) {
      if (!ok(N[i])) continue;
      let w = 0; for (let j = 0; j < N.length; j++) if (Math.abs(dot3(N[i], N[j])) > 0.985 && ok(N[j])) w += A[j];
      if (w > bw) { bw = w; best = N[i]; }
    }
    if (!best) return null;
    let m = [0, 0, 0]; // refine: area-weighted mean of the normals near it (folded to one hemisphere)
    for (let j = 0; j < N.length; j++) { const d = dot3(best, N[j]); if (Math.abs(d) > 0.985 && ok(N[j])) m = add3(m, mul3(N[j], A[j] * Math.sign(d))); }
    return { n: norm3(m), w: bw / tot };
  };
  const d1 = dominant(() => true);
  if (!d1 || d1.w < 0.12) return null;
  const d2 = dominant((n) => Math.abs(dot3(n, d1.n)) < 0.1);
  let e2 = d2 ? d2.n : norm3(cross3(d1.n, Math.abs(d1.n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  e2 = norm3(sub3(e2, mul3(d1.n, dot3(e2, d1.n))));
  const flat = (d1.w + (d2?.w || 0)); // share of the surface on the two dominant face directions
  return { frame: [d1.n, e2, cross3(d1.n, e2)], flat };
}

// prepShape, with lofts evaluated from a 129-entry table of their section profile (same field to well under a voxel;
// the profile spline was most of the time spent fitting). Fidelity is still measured with prepShape itself.
function prepFast(shape) {
  const s = prepShape(JSON.parse(JSON.stringify(shape)));
  s.inn = (p) => s.f(p) <= 0;
  // inside tests without the distance (scans only ask in or out): rotation as a matrix, squares instead of hypot/pow
  const R = s._qi ? (() => { const c = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => quatRot(s._qi, e)); return [c[0][0], c[1][0], c[2][0], c[0][1], c[1][1], c[2][1], c[0][2], c[1][2], c[2][2]]; })() : null;
  if (!s.displace && !s.folds && (s.kind === 'sphere' || s.kind === 'ellipsoid' || (s.kind === 'box' && !s.rounding))) {
    const c = s.center, r = s.kind === 'sphere' ? [s.radius, s.radius, s.radius] : s.kind === 'box' ? s.size.map((x) => x / 2) : s.radii;
    const i0 = 1 / (r[0] * r[0]), i1 = 1 / (r[1] * r[1]), i2 = 1 / (r[2] * r[2]), box = s.kind === 'box';
    s.inn = (p) => {
      let x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
      if (R) { const a = R[0] * x + R[1] * y + R[2] * z, b = R[3] * x + R[4] * y + R[5] * z; z = R[6] * x + R[7] * y + R[8] * z; x = a; y = b; }
      return box ? Math.abs(x) <= r[0] && Math.abs(y) <= r[1] && Math.abs(z) <= r[2] : x * x * i0 + y * y * i1 + z * z * i2 <= 1;
    };
  }
  if (s.kind !== 'loft' || s.folds || s.displace) return s;
  const { a, x, y, z, L, at } = s._loft, NT = 128, tab = new Float64Array((NT + 1) * 5);
  for (let i = 0; i <= NT; i++) { const S = at(i / NT); for (let k = 0; k < 5; k++) tab[i * 5 + k] = S[k]; }
  const rd = s.rounding || 0;
  s.f = (p) => {
    const qx = p[0] - a[0], qy = p[1] - a[1], qz = p[2] - a[2];
    const v = qx * y[0] + qy * y[1] + qz * y[2];
    let t = (v / L) * NT; t = t < 0 ? 0 : t > NT ? NT : t;
    const i = Math.min(NT - 1, t | 0), u = t - i, o0 = i * 5, o1 = o0 + 5;
    const rx = tab[o0] + (tab[o1] - tab[o0]) * u, rz = tab[o0 + 1] + (tab[o1 + 1] - tab[o0 + 1]) * u, n = tab[o0 + 2] + (tab[o1 + 2] - tab[o0 + 2]) * u;
    const lu = qx * x[0] + qy * x[1] + qz * x[2] - (tab[o0 + 3] + (tab[o1 + 3] - tab[o0 + 3]) * u), lw = qx * z[0] + qy * z[1] + qz * z[2] - (tab[o0 + 4] + (tab[o1 + 4] - tab[o0 + 4]) * u);
    const au = Math.abs(lu) / rx, aw = Math.abs(lw) / rz, g = Math.pow(au, n) + Math.pow(aw, n);
    let ds;
    if (g < 1e-9) ds = -Math.min(rx, rz);
    else { const f = Math.pow(g, 1 / n), k = f / g, gu = (k * Math.pow(au, n - 1)) / rx, gw = (k * Math.pow(aw, n - 1)) / rz; ds = Math.max((f - 1) / Math.hypot(gu, gw), -Math.min(rx, rz)); }
    const dv = Math.max(-v, v - L) + rd, e = ds + rd;
    return Math.min(Math.max(e, dv), 0) + Math.hypot(Math.max(e, 0), Math.max(dv, 0)) - rd;
  };
  if (!rd) s.inn = (p) => {
    const qx = p[0] - a[0], qy = p[1] - a[1], qz = p[2] - a[2];
    const v = qx * y[0] + qy * y[1] + qz * y[2];
    if (v < 0 || v > L) return false;
    const t = (v / L) * NT, i = Math.min(NT - 1, t | 0), u = t - i, o0 = i * 5, o1 = o0 + 5;
    const rx = tab[o0] + (tab[o1] - tab[o0]) * u, rz = tab[o0 + 1] + (tab[o1 + 1] - tab[o0 + 1]) * u, n = tab[o0 + 2] + (tab[o1 + 2] - tab[o0 + 2]) * u;
    const au = Math.abs(qx * x[0] + qy * x[1] + qz * x[2] - (tab[o0 + 3] + (tab[o1 + 3] - tab[o0 + 3]) * u)) / rx;
    if (au > 1) return false;
    const aw = Math.abs(qx * z[0] + qy * z[1] + qz * z[2] - (tab[o0 + 4] + (tab[o1 + 4] - tab[o0 + 4]) * u)) / rz;
    if (aw > 1) return false;
    return n === 2 ? au * au + aw * aw <= 1 : Math.pow(au, n) + Math.pow(aw, n) <= 1;
  };
  return s;
}

// score a candidate shape on the voxels: + this part's voxels covered, - empty voxels covered, - wOther x other parts'
function scorer(G, occ, label) {
  return (shape, mine, nMine, wOther = 0.3, stride = 1) => {
    const s = prepFast(shape);
    const lo = s.aabb[0].map((x, k) => Math.max(0, Math.floor((x - G.o[k]) / G.h - 0.5))), hi = s.aabb[1].map((x, k, a) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((x - G.o[k]) / G.h - 0.5)));
    let tp = 0, fp = 0, ot = 0;
    const p = [0, 0, 0];
    const k = stride;
    for (let z = lo[2]; z <= hi[2]; z += k) { p[2] = G.o[2] + (z + 0.5) * G.h; for (let y = lo[1]; y <= hi[1]; y += k) { p[1] = G.o[1] + (y + 0.5) * G.h; for (let x = lo[0]; x <= hi[0]; x += k) {
      p[0] = G.o[0] + (x + 0.5) * G.h;
      if (!s.inn(p)) continue;
      const v = x + G.nx * (y + G.ny * z);
      if (mine(v)) tp++; else if (!occ[v]) fp++; else ot++;
    } } }
    const w = k * k * k;
    return { score: (w * (tp - fp - wOther * ot)) / nMine, tp: tp * w, fp: fp * w, ot: ot * w };
  };
}

const KIND_COST = { sphere: 0, ellipsoid: 0.01, capsule: 0.01, cylinder: 0.012, box: 0.012, loft: 0.035 };
// superellipse area / bounding rectangle for exponent p, inverted by table
const PW = [1.5, 2, 2.5, 3, 4, 5, 6, 8].map((p) => { const g = (x) => Math.exp(lgamma(x)); return [p, g(1 + 1 / p) ** 2 / g(1 + 2 / p)]; });
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const k of c) s += k / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
function powerFor(fill) {
  if (fill <= PW[0][1]) return PW[0][0];
  for (let i = 1; i < PW.length; i++) if (fill <= PW[i][1]) { const [p0, f0] = PW[i - 1], [p1, f1] = PW[i]; return p0 + (p1 - p0) * (fill - f0) / (f1 - f0); }
  return 8;
}

// Candidate shapes for one part. Each: { kind, shape (add_shape params), dims, make(dims) }
function candidates(S, G, nf, quick = false) {
  const h = G.h, out = [];
  const frames = quick ? [{ tag: 'pca', F: tidyFrame(S.pca).frame }] : [{ tag: 'pca', F: tidyFrame(S.pca).frame }, { tag: 'world', F: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }];
  if (nf) frames.push({ tag: 'faces', F: tidyFrame(nf.frame).frame });
  // ellipsoid + sphere: PCA radii (solid ellipsoid: variance = r^2/5)
  {
    const { frame: F, perm } = tidyFrame(S.pca);
    const R = perm.map((a) => Math.sqrt(5 * S.eig[a].val) + h * 0.3);
    const rot = eulerOf(F);
    const make = ([cx, cy, cz, rx, ry, rz]) => ({ kind: 'ellipsoid', center: [cx, cy, cz], radii: [rx, ry, rz], ...(rot ? { rotation: rot } : {}) });
    out.push({ kind: 'ellipsoid', dims: [...S.c, ...R], scaleIdx: [3, 4, 5], make, frame: F });
    const r = Math.cbrt(R[0] * R[1] * R[2]);
    out.push({ kind: 'sphere', dims: [...S.c, r], scaleIdx: [3], make: ([cx, cy, cz, rr]) => ({ kind: 'sphere', center: [cx, cy, cz], radius: rr }) });
  }
  // boxes in every frame
  for (const { F } of frames) {
    const E = extents(S, F, h), mid = [0, 1, 2].map((k) => (E.lo[k] + E.hi[k]) / 2), c = add3(S.c, add3(add3(mul3(F[0], mid[0]), mul3(F[1], mid[1])), mul3(F[2], mid[2])));
    const rot = eulerOf(F);
    const make = ([cx, cy, cz, sx, sy, sz]) => ({ kind: 'box', center: [cx, cy, cz], size: [sx, sy, sz], ...(rot ? { rotation: rot } : {}) });
    out.push({ kind: 'box', dims: [...c, ...[0, 1, 2].map((k) => E.hi[k] - E.lo[k])], scaleIdx: [3, 4, 5], make, frame: F });
  }
  // cylinders and capsules along each axis of each frame; lofts along the long axes
  const axes = quick ? [S.pca[0]] : [];
  if (!quick) for (const { F } of frames) for (const a of F) if (!axes.some((b) => Math.abs(dot3(a, b)) > 0.995)) axes.push(a);
  for (const ax of axes) {
    // slice the part along ax: per voxel t, perpendicular offsets
    const perp1 = norm3(Math.abs(ax[1]) < 0.9 ? cross3(ax, [0, 1, 0]) : cross3(ax, [1, 0, 0])), perp2 = cross3(ax, perp1);
    let tmin = Infinity, tmax = -Infinity;
    const T = new Float64Array(S.n), U = new Float64Array(S.n), W = new Float64Array(S.n);
    for (let i = 0; i < S.n; i++) { const p = [S.P[i * 3] - S.c[0], S.P[i * 3 + 1] - S.c[1], S.P[i * 3 + 2] - S.c[2]]; T[i] = dot3(p, ax); U[i] = dot3(p, perp1); W[i] = dot3(p, perp2); if (T[i] < tmin) tmin = T[i]; if (T[i] > tmax) tmax = T[i]; }
    const L = tmax - tmin + h;
    // cylinder: radius from the mean squared distance (solid disc: R^2 / 2), centred on the mean offset
    let mu = 0, mw = 0; for (let i = 0; i < S.n; i++) { mu += U[i]; mw += W[i]; } mu /= S.n; mw /= S.n;
    let r2 = 0; for (let i = 0; i < S.n; i++) r2 += (U[i] - mu) ** 2 + (W[i] - mw) ** 2; r2 /= S.n;
    const R = Math.sqrt(2 * r2) + h * 0.3;
    const base = add3(S.c, add3(mul3(perp1, mu), mul3(perp2, mw)));
    const A0 = add3(base, mul3(ax, tmin - h / 2)), A1 = add3(base, mul3(ax, tmax + h / 2));
    out.push({ kind: 'cylinder', dims: [...A0, ...A1, R], scaleIdx: [6], make: (d) => ({ kind: 'cylinder', from: d.slice(0, 3), to: d.slice(3, 6), radius: d[6] }), axis: ax });
    // capsule: end centres from the first / last fifth, radii from those ends
    if (L > 2.2 * R) {
      const endStats = (lo, hi) => { let n = 0, u = 0, w = 0; for (let i = 0; i < S.n; i++) if (T[i] >= lo && T[i] <= hi) { n++; u += U[i]; w += W[i]; } if (!n) return null; u /= n; w /= n; let rr = 0; for (let i = 0; i < S.n; i++) if (T[i] >= lo && T[i] <= hi) rr += (U[i] - u) ** 2 + (W[i] - w) ** 2; return { u, w, r: Math.sqrt(2 * rr / n) + h * 0.3 }; };
      const f = (tmax - tmin) * 0.22, e0 = endStats(tmin, tmin + f), e1 = endStats(tmax - f, tmax);
      if (e0 && e1) {
        const P0 = add3(S.c, add3(mul3(ax, tmin - h / 2 + e0.r), add3(mul3(perp1, e0.u), mul3(perp2, e0.w))));
        const P1 = add3(S.c, add3(mul3(ax, tmax + h / 2 - e1.r), add3(mul3(perp1, e1.u), mul3(perp2, e1.w))));
        out.push({ kind: 'capsule', dims: [...P0, ...P1, e0.r, e1.r], scaleIdx: [6, 7], make: (d) => ({ kind: 'capsule', from: d.slice(0, 3), to: d.slice(3, 6), radius: Math.abs(d[6] - d[7]) < 0.08 * Math.max(d[6], d[7]) ? (d[6] + d[7]) / 2 : [d[6], d[7]] }), axis: ax });
      }
    }
    // loft: stations along the axis, superellipse sections (rx, rz, power, ox, oz) measured from the slice
    if (L > 3 * h && (Math.abs(dot3(ax, S.pca[0])) > 0.99 || Math.abs(ax[1]) > 0.99)) {
      const front = Math.abs(dot3(ax, [0, 0, 1])) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const z = norm3(sub3(front, mul3(ax, dot3(front, ax)))), x = cross3(ax, z);
      const K = Math.max(2, Math.min(7, Math.round(L / (3 * h))));
      const X = new Float64Array(S.n), Z = new Float64Array(S.n);
      for (let i = 0; i < S.n; i++) { const p = [S.P[i * 3] - S.c[0], S.P[i * 3 + 1] - S.c[1], S.P[i * 3 + 2] - S.c[2]]; X[i] = dot3(p, x); Z[i] = dot3(p, z); }
      const t0 = tmin - h / 2, span = L, secs = [];
      const B = Array.from({ length: K }, () => ({ n: 0, xl: Infinity, xh: -Infinity, zl: Infinity, zh: -Infinity }));
      for (let i = 0; i < S.n; i++) {
        const b = B[Math.min(K - 1, Math.max(0, Math.round(((T[i] - t0) / span) * (K - 1))))];
        b.n++; if (X[i] < b.xl) b.xl = X[i]; if (X[i] > b.xh) b.xh = X[i]; if (Z[i] < b.zl) b.zl = Z[i]; if (Z[i] > b.zh) b.zh = Z[i];
      }
      for (let k = 0; k < K; k++) {
        const tk = k / (K - 1), lo = t0 + span * Math.max(0, tk - 0.5 / (K - 1)), hi = t0 + span * Math.min(1, tk + 0.5 / (K - 1));
        const { n, xl, xh, zl, zh } = B[k];
        if (!n) continue;
        const rx = (xh - xl + h) / 2, rz = (zh - zl + h) / 2, layers = Math.max(1, (hi - lo) / h);
        const fill = Math.min(1, n / (layers * (2 * rx / h) * (2 * rz / h)));
        secs.push([tk, rx, rz, powerFor(fill), (xl + xh) / 2, (zl + zh) / 2]);
      }
      if (secs.length >= 2) {
        const from = add3(S.c, mul3(ax, t0)), to = add3(S.c, mul3(ax, t0 + span));
        const sec0 = secs.map((q) => q.slice());
        // dims: side / front scales of the section radii, then the axis ends (so refinement can grow, shrink and tilt it)
        out.push({ kind: 'loft', axis: ax, dims: [1, 1, ...from, ...to], scaleIdx: [0, 1], make: ([kx, kz, ...e]) => ({ kind: 'loft', from: e.slice(0, 3), to: e.slice(3, 6), front: z, sections: sec0.map(([t, rx, rz, pw, ox, oz]) => [t, rx * kx, rz * kz, pw, ox * kx, oz * kz]) }) });
      }
    }
  }
  return out;
}

// Over-split, then merge: start from the watershed's many small regions and keep joining the touching pair whose
// union one primitive covers about as well as the two did apart (cost = missed + over-filled voxels; every part
// costs `lambda` voxels more, so a part must earn its place). Merges past maxParts are forced, cheapest first.
function mergeRegions(G, occ, label, regions, { lambda, maxParts, force = true }) {
  const score = scorer(G, occ, label);
  const vox = new Map(regions.map((r) => [r.id, []]));
  for (let v = 0; v < G.N; v++) if (label[v] >= 0 && vox.has(label[v])) vox.get(label[v]).push(v);
  const cost = (ids) => {
    const set = new Set(ids), list = ids.flatMap((i) => vox.get(i));
    return { cost: quickCost(G, occ, score, list, (v) => set.has(label[v])) };
  };
  const own = new Map(regions.map((r) => [r.id, cost([r.id]).cost]));
  const touch = () => {
    const m = new Map();
    for (let v = 0; v < G.N; v++) { const a = label[v]; if (a < 0 || !vox.has(a)) continue; neighbours(G, v, (b) => { const lb = label[b]; if (lb > a && vox.has(lb)) m.set(`${a},${lb}`, 1); }, true); }
    return [...m.keys()].map((k) => k.split(',').map(Number));
  };
  const pairCost = new Map();
  const size = (i) => vox.get(i).length;
  // a union one primitive covers badly (under half) is no part: never merge into it unless forced past maxParts
  const delta = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!pairCost.has(k)) { const c = cost([a, b]).cost; pairCost.set(k, c > 0.5 * (size(a) + size(b)) ? (force ? 1e6 + c : Infinity) : c - own.get(a) - own.get(b) - lambda); } return pairCost.get(k); };
  for (let guard = 0; guard < 400; guard++) {
    const pairs = touch();
    if (!pairs.length) break;
    let best = null, bd = Infinity;
    for (const [a, b] of pairs) { const d = delta(a, b); if (d < bd) { bd = d; best = [a, b]; } }
    if (!best || bd === Infinity || (bd >= 0 && vox.size <= maxParts)) break;
    const [a, b] = best;
    for (const v of vox.get(b)) label[v] = a;
    vox.set(a, vox.get(a).concat(vox.get(b))); vox.delete(b); own.delete(b);
    for (const k of [...pairCost.keys()]) { const [x, y] = k.split(',').map(Number); if (x === a || y === a || x === b || y === b) pairCost.delete(k); }
    own.set(a, cost([a]).cost);
  }
  return [...vox].map(([id, l]) => ({ id, size: l.length })).sort((x, y) => y.size - x.size);
}

// quick cost of covering a voxel list with one primitive (ellipsoid, box, capsule, loft along the long axis):
// missed + over-filled voxels. Scored on every other voxel for big lists (x8), which is plenty to rank cuts.
function quickCost(G, occ, score, list, mine) {
  if (list.length < 4) return list.length;
  const S = partStats(G, list);
  let best = Infinity;
  for (const c of candidates(S, G, null, true)) {
    if (c.kind === 'sphere' || c.kind === 'cylinder') continue;
    const r = score(c.make(c.dims), mine, S.n, 0.3, list.length > 1500 ? 2 : 1);
    best = Math.min(best, S.n * (1 - r.score));
  }
  return best;
}

// Top-down: split any region that one primitive covers badly with the plane cut (across a PCA axis or world Y, at a
// neck, a sudden change of width, or a quantile) whose pieces (connected components on each side) cost least.
// A split must save more than lambda per extra piece. Regions relabelled in place; returns the new region list.
// scratch per thread (each worker has its own module)
let _inSet = null, _side = null;
function costOfList(G, occ, score, list) {
  if (!_inSet || _inSet.length !== G.N) _inSet = new Uint8Array(G.N);
  for (const v of list) _inSet[v] = 1;
  const c = quickCost(G, occ, score, list, (v) => _inSet[v] === 1);
  for (const v of list) _inSet[v] = 0;
  return c;
}
// the plane cut of one region whose pieces cost least (or null)
function bestSplitOf(G, occ, score, list, { minSize, lambda, axis = -1 }) {
  if (!_side || _side.length !== G.N) _side = new Int8Array(G.N);
  const side = _side, costOf = (l) => costOfList(G, occ, score, l);
  if (list.length < minSize * 2) return null;
  const S = partStats(G, list), axes = [...S.pca];
  if (axes.every((a) => Math.abs(a[1]) < 0.97)) axes.push([0, 1, 0]);
  let best = null;
  for (const ax of axis >= 0 ? axes.slice(axis, axis + 1) : axes) { // (one axis: a worker's share of a big region)
    const T = new Float64Array(list.length); let tmin = Infinity, tmax = -Infinity;
    for (let i = 0; i < list.length; i++) { const p = center(G, list[i]); T[i] = dot3(p, ax); if (T[i] < tmin) tmin = T[i]; if (T[i] > tmax) tmax = T[i]; }
    const nb = Math.max(2, Math.round((tmax - tmin) / G.h) + 1);
    if (nb < 4) continue;
    const hist = new Float64Array(nb); for (let i = 0; i < list.length; i++) hist[Math.min(nb - 1, Math.round((T[i] - tmin) / G.h))]++;
    const cuts = new Set();
    for (let b = 2; b < nb - 1; b++) { // necks (local minima of the slice area) and steps (area jumps by 2x)
      if (hist[b] <= hist[b - 1] && hist[b] <= hist[b + 1] && hist[b] < 0.8 * Math.max(...hist)) cuts.add(b);
      const r = (hist[b] + 1) / (hist[b - 1] + 1); if (r > 2 || r < 0.5) cuts.add(b);
    }
    for (const q of [0.2, 0.35, 0.5, 0.65, 0.8]) cuts.add(Math.max(1, Math.min(nb - 1, Math.round(q * (nb - 1)))));
    const sorted = [...cuts].sort((a, b) => a - b).filter((b, i, a) => i === 0 || b - a[i - 1] >= 2); // cuts a voxel apart rank the same
    for (const b of sorted) {
      const c = tmin + (b - 0.5) * G.h;
      for (let i = 0; i < list.length; i++) side[list[i]] = T[i] < c ? 1 : 2;
      // connected pieces per side (26-connected, within the region)
      const pieces = [], seen = new Set();
      for (const v0 of list) {
        if (seen.has(v0)) continue;
        const s = side[v0], piece = [v0]; seen.add(v0);
        for (let k = 0; k < piece.length; k++) neighbours(G, piece[k], (w) => { if (side[w] === s && !seen.has(w)) { seen.add(w); piece.push(w); } });
        pieces.push(piece);
      }
      for (const v of list) side[v] = 0;
      const big = pieces.filter((p) => p.length >= minSize);
      if (big.length < 2) continue;
      // crumbs go with the biggest piece (cost them as missed voxels instead of fitting them)
      const crumbs = pieces.filter((p) => p.length < minSize).reduce((a, p) => a + p.length, 0);
      let cost = crumbs + lambda * (big.length - 1);
      for (const p of big) { cost += costOf(p); if (best && cost >= best.cost) break; }
      if (!best || cost < best.cost) best = { cost, pieces: big, crumbs: pieces.filter((p) => p.length < minSize) };
    }
  }
  return best;
}
// one region's own cost and best split (the same here and in a worker: regions are read from the label grid)
function splitJob(C, label, { id, minSize, lambda, axis = -1 }) {
  const { G, occ } = C, list = [];
  for (let v = 0; v < G.N; v++) if (label[v] === id) list.push(v);
  const score = scorer(G, occ, label), t0 = Date.now();
  const own = axis > 0 ? Infinity : costOfList(G, occ, score, list); // (an axis share: the axis-0 job costs the whole region)
  const best = bestSplitOf(G, occ, score, list, { minSize, lambda, axis });
  if (process.env.RF_DC_JOBS) console.error(`splitJob ${id} n=${list.length} ${Date.now() - t0} ms`);
  return { id, own, best: best && best.cost < own ? best : null };
}

// Top-down: split any region that one primitive covers badly with the plane cut (across a PCA axis or world Y, at a
// neck, a sudden change of width, or a quantile) whose pieces (connected components on each side) cost least.
// A split must save more than lambda per extra piece. Regions relabelled in place; returns the new region list.
// pool: worker threads for the per-region search (same answers, in parallel)
async function splitRegions(G, occ, label, regions, { lambda, maxParts, minSize, pool = null }) {
  const vox = new Map(regions.map((r) => [r.id, []]));
  for (let v = 0; v < G.N; v++) if (label[v] >= 0 && vox.has(label[v])) vox.get(label[v]).push(v);
  let nextId = Math.max(...vox.keys()) + 1;
  const own = new Map(), cache = new Map();
  const evalIds = async (ids) => {
    // a big region's cut search is shared out by axis (one job per axis), so it is not the one job everyone waits on
    const jobs = ids.flatMap((id) => { const n = vox.get(id).length; return pool && n > 6000 ? [0, 1, 2, 3].map((axis) => ({ id, minSize, lambda, axis, n: n / 4 })) : [{ id, minSize, lambda, n }]; });
    const out = pool && jobs.length > 1 ? await pool.run('split', label, jobs) : jobs.map((j) => splitJob({ G, occ }, label, j));
    const by = new Map();
    out.forEach((r, i) => { const j = jobs[i], m = by.get(r.id) || { own: Infinity, best: null }; if (j.axis === undefined || j.axis <= 0) m.own = r.own; if (r.best && (!m.best || r.best.cost < m.best.cost)) m.best = r.best; by.set(r.id, m); });
    for (const [id, m] of by) { own.set(id, m.own); cache.set(id, m.best && m.best.cost < m.own ? m.best : null); }
  };
  await evalIds([...vox.keys()]);
  while (vox.size < maxParts) {
    let pick = null, gain = 0;
    for (const id of vox.keys()) { const sp = cache.get(id); if (sp && own.get(id) - sp.cost > gain) { gain = own.get(id) - sp.cost; pick = id; } }
    if (pick == null) break;
    const sp = cache.get(pick);
    const [keep, ...rest] = sp.pieces.sort((a, b) => b.length - a.length);
    vox.set(pick, keep.concat(...sp.crumbs).sort((a, b) => a - b));
    const ids = [pick];
    for (const p of rest) { const id = nextId++; for (const v of p) label[v] = id; vox.set(id, p.slice().sort((a, b) => a - b)); ids.push(id); }
    await evalIds(ids);
    if (process.env.RF_DC_DEBUG) console.error(`split ${pick} -> ${sp.pieces.length} pieces (gain ${Math.round(gain)} voxels), now ${vox.size}`);
  }
  return [...vox].map(([id, l]) => ({ id, size: l.length })).sort((x, y) => y.size - x.size);
}

// fit one voxel set; returns the best { kind, shape, score, ... } (style: auto | flesh | solid)
function fitPart(G, occ, score, S, mine, nf, { style = 'auto', allowLoft = true } = {}) {
  const cands = candidates(S, G, nf).filter((c) => allowLoft || c.kind !== 'loft');
  cands.forEach((c, i) => { c.ix = i; });
  const st = S.n > 2000 ? 2 : 1; // rank on every other voxel when big; polish and the final number on all
  for (const c of cands) { c.shape = c.make(c.dims); c.res = score(c.shape, mine, S.n, undefined, st); }
  cands.sort((a, b) => b.res.score - a.res.score);
  // polish the best few: coordinate descent on size (x0.93 / x1.08) and position (+-h/2)
  const top = [];
  for (const c of cands) { if (!top.some((t) => t.kind === c.kind)) top.push(c); if (top.length >= 3) break; }
  for (const c of top) c.res = score(c.shape, mine, S.n);
  for (const c of top) {
    for (let pass = 0; pass < 3; pass++) {
      for (const i of [...c.scaleIdx, ...(c.kind === 'loft' ? [2, 3, 4] : [0, 1, 2])]) {
        const steps = c.scaleIdx.includes(i) ? (pass ? [1.03, 0.97] : [1.08, 0.93]) : [G.h / 2, -G.h / 2];
        for (const st of steps) {
          const d = c.dims.slice();
          if (c.scaleIdx.includes(i)) d[i] *= st;
          else if (c.kind === 'cylinder' || c.kind === 'capsule') { d[i] += st; d[i + 3] += st; } else if (c.kind === 'loft') { d[i] += st; d[i + 3] += st; } else d[i] += st;
          const sh = c.make(d), r = score(sh, mine, S.n);
          if (r.score > c.res.score + 1e-4) { c.dims = d; c.shape = sh; c.res = r; }
        }
      }
    }
  }
  cands.sort((a, b) => b.res.score - a.res.score);
  const best = cands[0];
  // the simplest shape within a whisker of the best
  const pick = cands.filter((c) => c.res.score >= best.res.score - 0.03).sort((a, b) => (b.res.score - KIND_COST[b.kind]) - (a.res.score - KIND_COST[a.kind]))[0];
  let solid = false;
  if (style === 'solid') solid = ['box', 'cylinder', 'sphere'].includes(pick.kind);
  else if (style === 'auto') solid = (pick.kind === 'box' || pick.kind === 'cylinder') && pick.res.score > 0.88 && (nf?.flat || 0) > 0.55;
  return { ...pick, solid, fit: pick.res.score, alternatives: cands.slice(0, 4).map((c) => `${c.kind} ${r3(c.res.score)}`) };
}

// a shape mirrored across x = 0 (what an op's mirror:true makes)
function mirrorShape(S) {
  const o = { ...S };
  for (const k of ['center', 'from', 'to']) if (o[k]) o[k] = [-o[k][0], o[k][1], o[k][2]];
  if (o.rotation) o.rotation = [o.rotation[0], -o.rotation[1], -o.rotation[2]];
  if (Array.isArray(o.front)) o.front = [-o.front[0], o.front[1], o.front[2]];
  if (Array.isArray(o.sections)) o.sections = o.sections.map((q) => (q.length > 4 ? [q[0], q[1], q[2], q[3], -q[4], ...q.slice(5)] : q));
  return o;
}
// the nearest shape that is its own mirror image (a part on the centre line of a symmetric model): centre and axis on
// x = 0 (or, for an axis that crosses the plane, ends mirrored about it), turns about y and z snapped to 90 deg
function symProject(S) {
  const o = { ...S }, mx = (p) => [-p[0], p[1], p[2]];
  if (o.center) o.center = [0, o.center[1], o.center[2]];
  if (o.from && o.to) {
    const L = len3(sub3(o.from, o.to));
    if (Math.abs(o.from[0] - o.to[0]) < 0.7 * L) { o.from = [0, o.from[1], o.from[2]]; o.to = [0, o.to[1], o.to[2]]; if (Array.isArray(o.sections)) o.sections = o.sections.map((q) => (q.length > 4 ? [q[0], q[1], q[2], q[3], 0, ...q.slice(5)] : q)); }
    else {
      const a = mul3(add3(o.from, mx(o.to)), 0.5); o.from = a; o.to = mx(a);
      if (Array.isArray(o.radius)) o.radius = [(o.radius[0] + o.radius[1]) / 2, (o.radius[0] + o.radius[1]) / 2];
      if (Array.isArray(o.sections)) { const q = o.sections, n = q.length; if (q.every((x, i) => Math.abs(x[0] + q[n - 1 - i][0] - 1) < 1e-3)) o.sections = q.map((x, i) => { const y = q[n - 1 - i]; return [x[0], (x[1] + y[1]) / 2, (x[2] + y[2]) / 2, ...(x.length > 3 ? [(x[3] + y[3]) / 2] : []), ...x.slice(4)]; }); }
    }
  }
  if (Array.isArray(o.front)) { const fr = [0, o.front[1], o.front[2]], n = Math.hypot(fr[1], fr[2]); if (n > 0.2) o.front = [0, fr[1] / n, fr[2] / n]; }
  if (o.rotation) { const s90 = (a) => Math.round(a / 90) * 90; o.rotation = [o.rotation[0], s90(o.rotation[1]), s90(o.rotation[2])]; if (o.rotation.every((a) => Math.abs(a) < 1e-9)) delete o.rotation; }
  return o;
}

// one region's fit, as plain data (candidate index + numbers): the same here and in a worker
function fitJob(C, label, { rid, residue = false, style = 'auto' }) {
  const { G, occ, t, triVox } = C, vox = [];
  for (let v = 0; v < G.N; v++) if (label[v] === rid) vox.push(v);
  if (vox.length < 4) return null;
  const S = partStats(G, vox), ids = [];
  for (let i = 0; i < triVox.length; i++) if (triVox[i] >= 0 && label[triVox[i]] === rid) ids.push(i);
  const nf = normalFrame(t, ids), score = scorer(G, occ, label), mine = (v) => label[v] === rid;
  const sc = residue ? (shape, m, n, _w, st) => score(shape, m, n, 0, st) : score;
  const t0 = Date.now(), f = fitPart(G, occ, sc, S, mine, nf, { style });
  if (process.env.RF_DC_JOBS) console.error(`fitJob ${rid} n=${vox.length} ${Date.now() - t0} ms`);
  return { rid, ix: f.ix, dims: f.dims, fit: f.fit, solid: f.solid, alternatives: f.alternatives, res: f.res, nf };
}
export const _internal = { fitJob, splitJob, shells: (...a) => shells(...a), voxelize: (...a) => voxelize(...a), makeGrid: (...a) => makeGrid(...a) };

// Global refinement: tune each primitive against what the OTHERS leave uncovered (gain = occupied voxels it alone
// covers - empty voxels it alone fills), by coordinate descent on its own numbers (sizes x1.06/x1.03, every coordinate
// +-h/2, +-h/4). A primitive whose own gain drops under keepMin is dropped. parts: [{dims, scaleIdx, make, shape}]
function refineGlobal(G, occ, parts, { passes = 2, keepMin = 0 } = {}) {
  const cnt = new Uint8Array(G.N);
  const scan = (shape, fn) => {
    const sp = prepFast(shape);
    const lo = sp.aabb[0].map((x, k) => Math.max(0, Math.floor((x - G.o[k]) / G.h - 0.5))), hi = sp.aabb[1].map((x, k) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((x - G.o[k]) / G.h - 0.5)));
    const p = [0, 0, 0];
    for (let z = lo[2]; z <= hi[2]; z++) { p[2] = G.o[2] + (z + 0.5) * G.h; for (let y = lo[1]; y <= hi[1]; y++) { p[1] = G.o[1] + (y + 0.5) * G.h; for (let x = lo[0]; x <= hi[0]; x++) { p[0] = G.o[0] + (x + 0.5) * G.h; if (sp.inn(p)) fn(x + G.nx * (y + G.ny * z)); } } }
  };
  const inside = (shape) => { const out = []; scan(shape, (v) => out.push(v)); return out; };
  const J0 = (shape) => { let j = 0; scan(shape, (v) => { if (!cnt[v]) j += occ[v] ? 1 : -1; }); return j; };
  for (const p of parts) { p.inside = inside(p.shape); for (const v of p.inside) cnt[v]++; }
  const dropped = [];
  for (let pass = 0; pass < passes; pass++) {
    for (const p of parts.slice().sort((a, b) => b.inside.length - a.inside.length)) {
      if (dropped.includes(p) || p.follow) continue;
      const fo = p.mate && p.mate.follow === p ? p.mate : null; // its mirror image (symmetric models)
      for (const v of p.inside) cnt[v]--;
      if (fo) for (const v of fo.inside) cnt[v]--;
      const J = fo ? (sh) => J0(sh) + J0(mirrorShape(sh)) : J0;
      let best = J(p.shape);
      const idx = [...new Set([...p.scaleIdx, ...p.dims.map((_, i) => i)])];
      for (const [ks, kp] of [[1.06, 0.5], [1.03, 0.25]]) {
        for (const i of idx) {
          const isScale = p.scaleIdx.includes(i);
          for (const st of isScale ? [ks, 1 / ks] : [G.h * kp, -G.h * kp]) {
            const d = p.dims.slice(); if (isScale) d[i] *= st; else d[i] += st;
            const sh = p.make(d), j = J(sh);
            if (j > best) { best = j; p.dims = d; p.shape = sh; }
          }
        }
      }
      p.gain = fo ? best / 2 : best;
      if (p.gain < keepMin) { dropped.push(p); p.inside = []; if (fo) { dropped.push(fo); fo.inside = []; } continue; }
      p.inside = inside(p.shape); for (const v of p.inside) cnt[v]++;
      if (fo) { fo.dims = p.dims; fo.shape = mirrorShape(p.shape); fo.inside = inside(fo.shape); for (const v of fo.inside) cnt[v]++; }
    }
  }
  return dropped;
}

// ------------------------------------------------------------------------------------------------ plates
// Flat-pack / laser-cut / sheet models: a plate is a set of coplanar triangles facing +n with an opposite set facing -n
// a small thickness behind it. Its face's boundary edges chain into loops (outer outline + holes); each becomes an
// extrude solid {profile, depth, rotation with local z = n}; holes are extruded and subtracted (boolean).
function douglas(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let far = -1, fd = tol;
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay);
    for (let i = a + 1; i < b; i++) { const d = L < 1e-9 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > fd) { fd = d; far = i; } }
    if (far >= 0) { keep[far] = 1; st.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const polyArea = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
function inPoly(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }

export function findPlates(M, diag, { maxThick = diag * 0.06, minArea = 0.0005 } = {}) {
  const t = M.tris, nT = t.length / 9, q = diag / 131072;
  const tri = []; let total = 0;
  for (let i = 0; i < nT; i++) {
    const a = [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]];
    const n = cross3(sub3([t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], a), sub3([t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]], a));
    const A = len3(n) / 2; total += A; if (A < 1e-14) continue;
    const u = mul3(n, 0.5 / A); tri.push({ i, n: u, d: dot3(u, a), A });
  }
  // coplanar sets (same facing): bucket by quantised normal, then by offset within diag/2000
  const sets = new Map();
  for (const x of tri) {
    const key = x.n.map((v) => Math.round(v * 400)).join(',');
    if (!sets.has(key)) sets.set(key, []);
    const list = sets.get(key);
    let s = list.find((c) => Math.abs(c.d - x.d) < diag / 2000);
    if (!s) { s = { n: x.n, d: x.d, A: 0, ids: [] }; list.push(s); }
    s.ids.push(x.i); s.A += x.A;
  }
  const planes = [...sets.values()].flat().filter((s) => s.A >= total * minArea);
  // outline loops of one coplanar set in a 2D frame (x, y in the plane)
  const frameOf = (n) => { let x = sub3([1, 0, 0], mul3(n, n[0])); if (len3(x) < 0.3) x = sub3([0, 0, 1], mul3(n, n[2])); x = norm3(x); return [x, cross3(n, x), n]; };
  const loopsOf = (s, F) => {
    const vk = (j) => `${Math.round(t[j * 3] / q)},${Math.round(t[j * 3 + 1] / q)},${Math.round(t[j * 3 + 2] / q)}`;
    const pos = new Map(), edges = new Map();
    for (const i of s.ids) {
      const k = [0, 1, 2].map((c) => { const key = vk(i * 3 + c); if (!pos.has(key)) { const p = [t[i * 9 + c * 3], t[i * 9 + c * 3 + 1], t[i * 9 + c * 3 + 2]]; pos.set(key, [dot3(p, F[0]), dot3(p, F[1])]); } return key; });
      for (let e = 0; e < 3; e++) { const a = k[e], b = k[(e + 1) % 3], ek = a < b ? `${a}|${b}` : `${b}|${a}`; if (edges.has(ek)) edges.delete(ek); else edges.set(ek, [a, b]); }
    }
    const next = new Map(); for (const [a, b] of edges.values()) { if (!next.has(a)) next.set(a, []); next.get(a).push(b); }
    const loops = [], used = new Set();
    for (const [a0] of next) {
      if (used.has(a0)) continue;
      const loop = []; let a = a0;
      for (let g = 0; g < 100000; g++) { if (used.has(a)) break; used.add(a); loop.push(pos.get(a)); const nx = (next.get(a) || []).find((b) => !used.has(b)); if (!nx) break; a = nx; }
      if (loop.length >= 3) loops.push(douglas([...loop, loop[0]], diag * 0.0008).slice(0, -1));
    }
    return loops.filter((L) => L.length >= 3);
  };
  const plates = [], usedSets = new Set();
  for (const A of planes.sort((x, y) => y.A - x.A)) {
    if (usedSets.has(A)) continue;
    // its back: facing -n, behind it by under maxThick
    let B = null, bt = Infinity;
    for (const C of planes) {
      if (C === A || usedSets.has(C) || dot3(C.n, A.n) > -0.9995) continue;
      const th = A.d + C.d; // A: n.x = A.d, C: -n.x = C.d -> n.x = -C.d
      if (th > 1e-6 && th < maxThick && th < bt && Math.abs(C.A - A.A) < 0.35 * A.A) { bt = th; B = C; }
    }
    if (!B) continue;
    const F = frameOf(A.n), loops = loopsOf(A, F);
    if (!loops.length) continue;
    usedSets.add(A); usedSets.add(B);
    const sgn = loops.map(polyArea);
    const outers = loops.map((L, i) => ({ L, a: sgn[i] })).filter((x) => x.a > 0), holes = loops.map((L, i) => ({ L, a: sgn[i] })).filter((x) => x.a < 0);
    for (const o of outers) {
      const hs = holes.filter((h) => inPoly(o.L, h.L[0][0], h.L[0][1])).map((h) => h.L);
      plates.push({ n: A.n, frame: F, mid: A.d - bt / 2, thick: bt, outline: o.L, holes: hs, area: o.a, tris: A.ids.length + B.ids.length });
    }
  }
  const plateArea = plates.reduce((s, p) => s + p.area * 2, 0);
  return { plates, share: plateArea / total, total };
}

// Boards: hand-made planks are not exactly flat (a cart, a crate, a fence), so plates miss them. The welded mesh is
// grown into near-flat facets (neighbours within `ang` deg of the facet's mean normal and near its plane); a facet with
// an opposite one close behind it (normals within `pairAng` deg of opposite, overlapping once projected) is a board:
// the convex outline of both, the measured thickness between them, as a plate. Every facet lying inside a board (a
// post's other sides, its ends, the grooves of a plank) is used up by it, so a post is one board, not two.
function hull2(P) { // convex hull, counter-clockwise (monotone chain)
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const segDist = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; const u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
const nearPoly = (P, x, y, tol) => inPoly(P, x, y) || P.some((a, i) => segDist(x, y, a, P[(i + 1) % P.length]) <= tol);
export function findBoards(M, diag, { maxThick = diag * 0.06, ang = 15, pairAng = 20, minArea = 0.0004 } = {}) {
  const t = M.tris, nT = t.length / 9, q = diag / 131072;
  const key = new Map(), vid = new Int32Array(nT * 3), P = [];
  for (let i = 0; i < nT * 3; i++) {
    const k = (Math.round(t[i * 3] / q) + 70000) * 140001 * 140001 + (Math.round(t[i * 3 + 1] / q) + 70000) * 140001 + (Math.round(t[i * 3 + 2] / q) + 70000);
    let id = key.get(k); if (id === undefined) { id = P.length; key.set(k, id); P.push([t[i * 3], t[i * 3 + 1], t[i * 3 + 2]]); } vid[i] = id;
  }
  const nv = P.length, nrm = [], area = new Float64Array(nT), cen = [];
  let total = 0;
  for (let i = 0; i < nT; i++) {
    const a = P[vid[i * 3]], b = P[vid[i * 3 + 1]], c = P[vid[i * 3 + 2]], n = cross3(sub3(b, a), sub3(c, a)), A = len3(n) / 2;
    area[i] = A; total += A; nrm.push(A > 1e-14 ? mul3(n, 0.5 / A) : [0, 0, 0]); cen.push(mul3(add3(add3(a, b), c), 1 / 3));
  }
  const edges = new Map();
  for (let i = 0; i < nT; i++) for (let e = 0; e < 3; e++) { const a = vid[i * 3 + e], b = vid[i * 3 + (e + 1) % 3], k = a < b ? a * nv + b : b * nv + a; const l = edges.get(k); if (l) l.push(i); else edges.set(k, [i]); }
  const nbr = (i, f) => { for (let e = 0; e < 3; e++) { const a = vid[i * 3 + e], b = vid[i * 3 + (e + 1) % 3]; for (const j of edges.get(a < b ? a * nv + b : b * nv + a)) if (j !== i) f(j); } };
  // facets: region growing from the biggest triangles
  const cosA = Math.cos(ang * Math.PI / 180), planeTol = diag * 0.004, fac = new Int32Array(nT).fill(-1), facets = [];
  const order = [...Array(nT).keys()].filter((i) => area[i] > 0).sort((a, b) => area[b] - area[a]);
  for (const s of order) {
    if (fac[s] >= 0) continue;
    const F = { id: facets.length, ids: [s], ns: mul3(nrm[s], area[s]), ds: dot3(nrm[s], cen[s]) * area[s], A: area[s] };
    fac[s] = F.id; facets.push(F);
    for (let k = 0; k < F.ids.length; k++) nbr(F.ids[k], (j) => {
      if (fac[j] >= 0 || area[j] <= 0) return;
      const n = norm3(F.ns);
      if (dot3(nrm[j], n) < cosA || Math.abs(dot3(n, cen[j]) - F.ds / F.A) > planeTol) return;
      fac[j] = F.id; F.ids.push(j); F.ns = add3(F.ns, mul3(nrm[j], area[j])); F.ds += dot3(nrm[j], cen[j]) * area[j]; F.A += area[j];
    });
  }
  for (const F of facets) { F.n = norm3(F.ns); const vs = new Set(); for (const i of F.ids) for (let c = 0; c < 3; c++) vs.add(vid[i * 3 + c]); F.v = [...vs]; F.c = mul3(F.ids.reduce((a, i) => add3(a, mul3(cen[i], area[i])), [0, 0, 0]), 1 / F.A); }
  const frameOf = (Z, pts) => { // in-plane axes by 2D PCA of the points
    let X = sub3([1, 0, 0], mul3(Z, Z[0])); if (len3(X) < 0.3) X = sub3([0, 0, 1], mul3(Z, Z[2])); X = norm3(X); let Y = cross3(Z, X);
    let sxx = 0, syy = 0, sxy = 0, mx = 0, my = 0;
    for (const p of pts) { mx += dot3(p, X); my += dot3(p, Y); } mx /= pts.length; my /= pts.length;
    for (const p of pts) { const x = dot3(p, X) - mx, y = dot3(p, Y) - my; sxx += x * x; syy += y * y; sxy += x * y; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), X2 = norm3(add3(mul3(X, Math.cos(th)), mul3(Y, Math.sin(th))));
    return [X2, cross3(Z, X2), Z];
  };
  const big = facets.filter((F) => F.A >= total * minArea).sort((a, b) => b.A - a.A);
  const cosP = Math.cos(pairAng * Math.PI / 180), used = new Uint8Array(facets.length), boards = [];
  let usedA = 0;
  for (const A of big) {
    if (used[A.id]) continue;
    const FA = frameOf(A.n, A.v.map((v) => P[v])), hA = hull2(A.v.map((v) => [dot3(P[v], FA[0]), dot3(P[v], FA[1])]));
    // the faces behind it (facing away, mostly inside its outline), grouped by depth: the thinnest group that covers a
    // quarter of it (a plank's underside is broken up by the beams under it; those are deeper, a group of their own)
    const cands = [];
    for (const C of big) {
      if (C === A || used[C.id] || dot3(C.n, A.n) > -cosP) continue;
      const th = dot3(A.n, sub3(A.c, C.c));
      if (th <= planeTol * 0.25 || th > maxThick) continue;
      let inA = 0; for (const i of C.ids) if (inPoly(hA, dot3(cen[i], FA[0]), dot3(cen[i], FA[1]))) inA += area[i];
      if (inA >= 0.6 * C.A) cands.push({ C, th, a: inA });
    }
    cands.sort((x, y) => x.th - y.th);
    let grp = null;
    for (const c0 of cands) { const g = cands.filter((c) => c.th >= c0.th && c.th <= c0.th * 1.3 + planeTol); if (g.reduce((q, c) => q + c.a, 0) >= 0.25 * A.A) { grp = g; break; } }
    if (!grp) continue;
    const gA = grp.reduce((q, c) => q + c.C.A, 0), gn = norm3(grp.reduce((q, c) => add3(q, mul3(c.C.n, c.C.A)), [0, 0, 0]));
    const Z = norm3(sub3(A.n, gn)), pts = [...A.v, ...grp.flatMap((c) => c.C.v)].map((v) => P[v]), F = frameOf(Z, pts);
    const simp = (L) => douglas([...L, L[0]], diag * 0.0015).slice(0, -1);
    let outline = simp(hull2(pts.map((p) => [dot3(p, F[0]), dot3(p, F[1])])));
    if (outline.length < 3 || polyArea(outline) <= 0) continue;
    // the face's own boundary loops when the convex outline would fill it (a wheel's rim and spokes, an L-shaped
    // plank): the biggest is the outline, the clockwise ones inside it holes; else (a plain plank) the convex outline of
    // both faces, which keeps the bevels
    let holes = [];
    {
      const bnd = new Map(); // boundary edges of A: used once within it
      for (const i of A.ids) for (let e = 0; e < 3; e++) { const a = vid[i * 3 + e], b = vid[i * 3 + (e + 1) % 3], k = a < b ? a * nv + b : b * nv + a; if (bnd.has(k)) bnd.delete(k); else bnd.set(k, [a, b]); }
      const next = new Map(); for (const [a, b] of bnd.values()) { if (!next.has(a)) next.set(a, []); next.get(a).push(b); }
      const seen = new Set(), loops = [];
      for (const [a0] of next) {
        if (seen.has(a0)) continue;
        const L = []; let a = a0;
        for (let g = 0; g < 100000 && !seen.has(a); g++) { seen.add(a); L.push([dot3(P[a], F[0]), dot3(P[a], F[1])]); const nx = (next.get(a) || []).find((b) => !seen.has(b)); if (nx === undefined) break; a = nx; }
        if (L.length >= 3) { const s2 = simp(L); if (s2.length >= 3) loops.push(s2); }
      }
      const ha = polyArea(outline), outer = loops.filter((L) => polyArea(L) > 0).sort((x, y) => polyArea(y) - polyArea(x))[0];
      const hs = outer ? loops.filter((L) => polyArea(L) < -diag * diag * 2e-5 && inPoly(outer, L[0][0], L[0][1])) : [];
      const oa = outer ? polyArea(outer) : 0, hsA = -hs.reduce((q, H) => q + polyArea(H), 0);
      if (outer && oa > 0.1 * ha && oa <= 1.05 * ha && (oa < 0.5 * ha || hsA > 0.05 * oa)) { outline = outer; holes = hs; } // (concave, or holed: the hull would fill it)
    }
    const top = dot3(A.c, Z), bot = grp.reduce((q, c) => q + dot3(c.C.c, Z) * c.C.A, 0) / gA;
    const thick = top - bot; if (thick <= 0) continue;
    const mid = (top + bot) / 2, tol = Math.max(thick * 0.2, planeTol);
    // use up every facet inside this board
    for (const G2 of facets) {
      if (used[G2.id]) continue;
      let inn = 0; for (const v of G2.v) { const p = P[v], z = dot3(p, Z) - mid, x = dot3(p, F[0]), y = dot3(p, F[1]); if (Math.abs(z) <= thick / 2 + tol && nearPoly(outline, x, y, tol) && !holes.some((H) => inPoly(H, x, y) && !H.some((q, i) => segDist(x, y, q, H[(i + 1) % H.length]) <= tol))) inn++; }
      if (inn >= 0.85 * G2.v.length) { used[G2.id] = 1; usedA += G2.A; }
    }
    used[A.id] = 1; for (const c of grp) used[c.C.id] = 1;
    boards.push({ n: Z, frame: F, mid, thick, outline, holes, area: polyArea(outline) + holes.reduce((q, H) => q + polyArea(H), 0), tris: A.ids.length + grp.reduce((q, c) => q + c.C.ids.length, 0), board: true });
  }
  return { plates: boards, share: usedA / total, total, facets: facets.length };
}

// a plate as ops (extrude + subtracted holes), its centre and a voxel inside test (half-thickness at least h/2)
function plateOps(p, name, h, color) {
  const xs = p.outline.map((v) => v[0]), ys = p.outline.map((v) => v[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const [X, Y, Z] = p.frame, c = add3(add3(mul3(X, cx), mul3(Y, cy)), mul3(Z, p.mid));
  const rot = eulerOf([X, Y, Z]);
  const prof = (L) => L.map(([x, y]) => [r4(x - cx), r4(y - cy)]);
  const base = { kind: 'extrude', center: rv3(c), profile: prof(p.outline), depth: r4(p.thick), ...(rot ? { rotation: rot } : {}) };
  const ops = [{ op: 'add_solid', name, ...base, color }];
  p.holes.forEach((H, i) => { ops.push({ op: 'add_solid', name: `${name}_hole${i + 1}`, ...base, profile: prof(H.slice().reverse()), depth: r4(p.thick * 1.6) }, { op: 'boolean', target: name, tool: `${name}_hole${i + 1}`, mode: 'subtract' }); });
  const half = Math.max(p.thick / 2, h / 2);
  const inside = (pt) => { const z = dot3(pt, Z) - p.mid; if (Math.abs(z) > half) return false; const x = dot3(pt, X), y = dot3(pt, Y); return inPoly(p.outline, x, y) && !p.holes.some((H) => inPoly(H, x, y)); };
  return { ops, center: c, inside };
}

// Colours: k-means over the triangle colours (area-weighted), clusters closer than 0.08 merged. Each part takes the
// mean colour of its dominant cluster; the other clusters' patches on it (eyes, boots, a belt) become paint shapes:
// one flat ellipsoid per connected patch, sized from the patch's own spread.
function palette(M, t, parts, triVox, label, G) {
  const nT = t.length / 9, C = M.color, area = new Float64Array(nT);
  let total = 0;
  for (let i = 0; i < nT; i++) { const a = [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]]; area[i] = len3(cross3(sub3([t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], a), sub3([t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]], a))) / 2; total += area[i]; }
  const col = (i) => [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // centres: farthest-point from a sample, then 8 rounds of weighted k-means on the sample
  const step = Math.max(1, Math.floor(nT / 20000)), sample = [];
  for (let i = 0; i < nT; i += step) sample.push(i);
  const cen = [col(sample.reduce((b, i) => (area[i] > area[b] ? i : b), sample[0]))];
  while (cen.length < 8) {
    let far = -1, fd = 0.01; // stop when every colour is within 0.1 of a centre
    for (const i of sample) { const d = Math.min(...cen.map((c) => d2(c, col(i)))); if (d > fd) { fd = d; far = i; } }
    if (far < 0) break; cen.push(col(far));
  }
  for (let it = 0; it < 8; it++) {
    const acc = cen.map(() => [0, 0, 0, 0]);
    for (const i of sample) { let k = 0, bd = Infinity; cen.forEach((c, j) => { const d = d2(c, col(i)); if (d < bd) { bd = d; k = j; } }); const w = area[i] + 1e-12; acc[k][0] += C[i * 3] * w; acc[k][1] += C[i * 3 + 1] * w; acc[k][2] += C[i * 3 + 2] * w; acc[k][3] += w; }
    acc.forEach((a, j) => { if (a[3] > 0) cen[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  for (let a = 0; a < cen.length; a++) for (let b = cen.length - 1; b > a; b--) if (d2(cen[a], cen[b]) < 0.0064) cen.splice(b, 1);
  const cl = new Uint8Array(nT);
  for (let i = 0; i < nT; i++) { let k = 0, bd = Infinity; cen.forEach((c, j) => { const d = d2(c, col(i)); if (d < bd) { bd = d; k = j; } }); cl[i] = k; }
  const meanOf = (ids) => { const a = [0, 0, 0]; let w = 0; for (const i of ids) { a[0] += C[i * 3] * area[i]; a[1] += C[i * 3 + 1] * area[i]; a[2] += C[i * 3 + 2] * area[i]; w += area[i]; } return w ? a.map((x) => x / w) : null; };
  return {
    clusters: cen.length,
    partColor(p) {
      if (cen.length < 2) return null;
      const by = new Map(); for (const i of p.tris) by.set(cl[i], (by.get(cl[i]) || 0) + area[i]);
      let k = 0, bw = -1; for (const [j, w] of by) if (w > bw) { bw = w; k = j; }
      p.mainCluster = k;
      return (p.colArr = meanOf(p.tris.filter((i) => cl[i] === k)));
    },
    patches(parts, { groupOf, boneOfPart, h, max }) {
      if (cen.length < 2) return [];
      const out = [], minArea = total * 0.0015;
      const pure = [...cen, ...parts.map((x) => x.colArr).filter(Boolean)];
      // a seam where two colours blend (two shapes meeting) is not a painted patch: its colour is near the part's
      // own, or on the line between the part's colour and another pure colour
      const blendOf = (c, own) => {
        if (!own || d2(c, own) < 0.0144) return true;
        for (const q of pure) {
          const dq = sub3(q, own), L = dot3(dq, dq); if (L < 0.01) continue;
          const u = dot3(sub3(c, own), dq) / L;
          if (u > 0.02 && u < 0.85 && d2(c, add3(own, mul3(dq, u))) < 0.0025) return true;
        }
        return false;
      };
      for (const p of parts) {
        if (p.solid || p.side === 'R') continue; // (a mirrored part's paint comes with its mirror)
        const others = new Map();
        for (const i of p.tris) if (cl[i] !== p.mainCluster) { if (!others.has(cl[i])) others.set(cl[i], []); others.get(cl[i]).push(i); }
        for (const [k, ids] of others) {
          if (ids.reduce((a, i) => a + area[i], 0) < minArea) continue;
          // connected patches: triangles whose voxels touch
          const byVox = new Map(); for (const i of ids) { const v = triVox[i]; if (v < 0) continue; if (!byVox.has(v)) byVox.set(v, []); byVox.get(v).push(i); }
          const seen = new Set();
          for (const v0 of byVox.keys()) {
            if (seen.has(v0)) continue;
            const q = [v0], tris = []; seen.add(v0);
            for (let j = 0; j < q.length; j++) { tris.push(...byVox.get(q[j])); neighbours(G, q[j], (w) => { if (byVox.has(w) && !seen.has(w)) { seen.add(w); q.push(w); } }); }
            const A = tris.reduce((a, i) => a + area[i], 0);
            if (A < minArea) continue;
            const c = [0, 0, 0]; for (const i of tris) for (let e = 0; e < 3; e++) c[e] += ((t[i * 9 + e] + t[i * 9 + 3 + e] + t[i * 9 + 6 + e]) / 3) * area[i];
            for (let e = 0; e < 3; e++) c[e] /= A;
            const m = [0, 0, 0, 0, 0, 0];
            for (const i of tris) { const x = (t[i * 9] + t[i * 9 + 3] + t[i * 9 + 6]) / 3 - c[0], y = (t[i * 9 + 1] + t[i * 9 + 4] + t[i * 9 + 7]) / 3 - c[1], z = (t[i * 9 + 2] + t[i * 9 + 5] + t[i * 9 + 8]) / 3 - c[2], w = area[i] / A; m[0] += x * x * w; m[1] += x * y * w; m[2] += x * z * w; m[3] += y * y * w; m[4] += y * z * w; m[5] += z * z * w; }
            const e = eig3(m), { frame, perm } = tidyFrame([e[0].vec, e[1].vec, e[2].vec]);
            const radii = perm.map((a) => Math.max(Math.sqrt(3 * e[a].val) * 1.15, h * 1.2)); // (a filled disc: variance = r^2/4; patches are rarely that full)
            const rot = eulerOf(frame), colr = meanOf(tris);
            if (blendOf(colr, p.colArr)) continue;
            const g = groupOf(p);
            out.push({ area: A, group: g, op: { op: 'add_shape', id: `paint_${out.length + 1}`, kind: 'ellipsoid', center: rv3(c), radii: rv3(radii), ...(rot ? { rotation: rot } : {}), mode: 'paint', blend: r4(h * 0.5), color: hex(colr), ...(g !== 'body' ? { group: g } : {}), ...(p.pair ? { mirror: true } : {}) } });
          }
        }
      }
      return out.sort((a, b) => b.area - a.area).slice(0, max).map((x, i) => ({ ...x, op: { ...x.op, id: `paint_${i + 1}` } }));
    },
  };
}

// ------------------------------------------------------------------------------------------------ main
// worker threads for fitting and splitting: shared grids (occupancy, labels, triangles), one job per message.
// Used for big models only (a worker costs ~0.3 s to start and ~60 MB); workers:0 turns it off.
async function poolFor(holder, G, occ, o, nOcc) {
  let n = o.workers;
  if (n == null) {
    if (nOcc < 15000) return null;
    const cpu = (os.availableParallelism?.() ?? os.cpus().length) - 1;
    n = Math.max(0, Math.min(4, cpu, Math.floor((os.freemem() - 0.8e9) / 0.25e9)));
  }
  if (!holder || n < 2) return null;
  const { Worker } = await import('node:worker_threads');
  const shared = (arr) => { const b = new SharedArrayBuffer(arr.byteLength); new arr.constructor(b).set(arr); return b; };
  const occB = shared(occ), labB = new SharedArrayBuffer(G.N * 4), lab = new Int32Array(labB);
  const ws = Array.from({ length: n }, () => new Worker(new URL('./deconstruct-worker.js', import.meta.url)));
  const Gp = { h: G.h, o: G.o, nx: G.nx, ny: G.ny, nz: G.nz, N: G.N };
  for (const w of ws) w.postMessage({ type: 'ctx', G: Gp, occ: occB, label: labB });
  let seq = 0;
  const pool = {
    size: n,
    tris(t, triVox) { const tt = ArrayBuffer.isView(t) ? t : Float64Array.from(t), tb = shared(tt), vb = shared(triVox); for (const w of ws) w.postMessage({ type: 'tris', t: tb, tType: tt.constructor.name, triVox: vb }); }, // (same precision as here: same answers)
    run(type, label, jobs) {
      if (label !== lab) lab.set(label);
      const order = jobs.map((j, i) => i).sort((a, b) => (jobs[b].n || 0) - (jobs[a].n || 0)), out = new Array(jobs.length);
      return new Promise((resolve, reject) => {
        let next = 0, done = 0, failed = false;
        const give = (w) => {
          if (next >= order.length) return;
          const i = order[next++], id = ++seq;
          const on = (m) => {
            if (m.id !== id) return;
            w.off('message', on);
            if (m.error) { failed = true; return reject(new Error('deconstruct worker: ' + m.error)); }
            out[i] = m.out; done++;
            if (done === jobs.length) resolve(out); else if (!failed) give(w);
          };
          w.on('message', on);
          w.postMessage({ type, id, job: jobs[i] });
        };
        if (!jobs.length) return resolve(out);
        for (const w of ws) give(w);
      });
    },
    close() { for (const w of ws) w.terminate(); },
  };
  holder.pool = pool;
  return pool;
}

// plates 'auto' on a model that is part sheets, part solid volume (a car's panels round a body) is tried both ways and
// the better fit kept: flat plates are exact for flat-pack but approximate curved panels badly
export async function deconstruct(file, opts = {}) {
  const h1 = {};
  const a = await deconstructOnce(file, opts, h1).finally(() => h1.pool?.close());
  if (opts.plates === true || opts.plates === false || !a.report.plates || !a.mixed || a.report.fidelity.iou >= 0.95) return a;
  const h2 = {};
  const b = await deconstructOnce(file, { ...opts, plates: false }, h2).finally(() => h2.pool?.close());
  if (b.report.fidelity.iou <= a.report.fidelity.iou + 0.005) { a.report.normalised.notes.push(`plates tried both ways: with plates ${a.report.fidelity.iou}, without ${b.report.fidelity.iou}`); return a; }
  b.report.normalised.notes.push(`${a.report.plates} flat plates found, but the model fits better without them (${b.report.fidelity.iou} vs ${a.report.fidelity.iou}); pass plates true to force them`);
  return b;
}
// detail presets (any option given alongside wins): low = few shapes to edit by hand, high = as close as it gets
const DETAIL = {
  low: { res: 56, budget: 8, subtract: false, maxPaints: 8, details: 0 },
  medium: {},
  high: { res: 112, target: 0.95, maxShapes: 80, merge: 0.003, details: 40 },
};
async function deconstructOnce(file, opts = {}, holder = null) {
  const t0 = Date.now();
  const o = { res: 80, split: 0.9, merge: 0.005, maxParts: 24, maxShapes: 48, style: 'auto', rig: 'auto', mirror: true, subtract: true, ...(DETAIL[opts.detail] || {}), ...opts };
  if (opts.detail && !DETAIL[opts.detail]) throw new Error(`detail '${opts.detail}': low | medium | high`);
  const tick = (what) => { if (process.env.RF_DC_DEBUG) console.error(`[${Date.now() - t0} ms] ${what}`); };
  const M = await loadMesh(file); tick('loaded');
  const nTris = M.tris.length / 9;
  const N = normalise(M, o);
  const diag = Math.hypot(...N.bbox.ext);
  const sh = shells(M, diag);
  const G = makeGrid(N.bbox, o.res);
  const vx = voxelize(G, M, sh), openShells = vx.openShells;
  let occ = vx.occ, occAll = vx.occ;
  // plates (flat-pack, sheet parts): exact extrude solids; the volume pipeline gets what is left
  let plates = [];
  if (o.plates !== false) {
    let fp = findPlates(M, diag);
    // not flat enough for plates: hand-made boards (paired near-flat faces), when they explain half the surface and
    // clearly more than real plates do (plates of 6+ triangles: a wobbly plank's triangles pair up as tiny junk plates),
    // or asked. Real plates over 60% of the surface (flat-pack) are kept without a look.
    const realShare = fp.plates.filter((p) => p.tris >= 6).reduce((a, p) => a + p.area * 2, 0) / (fp.total || 1);
    if (o.boards === true || (o.boards !== false && o.plates !== true && realShare < 0.6 && nTris <= 300000)) {
      const fb = findBoards(M, diag);
      tick(`${fb.plates.length} boards (${Math.round(fb.share * 100)}% of the surface, ${fb.facets} facets) vs plates ${Math.round(fp.share * 100)}% (${Math.round(realShare * 100)}% real)`);
      if (fb.plates.length && (o.boards === true || (fb.share >= 0.5 && fb.share > realShare + 0.15))) fp = fb;
    }
    if (fp.plates.length && (o.plates === true || fp.share >= 0.25)) {
      plates = fp.plates.map((p) => ({ p, ...plateOps(p, 'plate', G.h, '#000000') }));
      const mask = new Uint8Array(G.N);
      for (const it of plates) {
        const [X, Y, Z] = it.p.frame, half = Math.max(it.p.thick / 2, G.h / 2), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const [x, y] of it.p.outline) for (const z of [it.p.mid - half, it.p.mid + half]) { const w = add3(add3(mul3(X, x), mul3(Y, y)), mul3(Z, z)); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); } }
        const a = lo.map((x, k) => Math.max(0, Math.floor((x - G.o[k]) / G.h - 0.5))), b = hi.map((x, k) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((x - G.o[k]) / G.h - 0.5)));
        for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) { const v = vIndex(G, x, y, z); if (!mask[v] && it.inside(center(G, v))) mask[v] = 1; }
      }
      occAll = new Uint8Array(G.N); occ = new Uint8Array(G.N);
      for (let v = 0; v < G.N; v++) { occAll[v] = vx.occ[v] | mask[v]; if (vx.occ[v] && !mask[v]) { let near = false; neighbours(G, v, (w) => { if (mask[w]) near = true; }); if (!near) occ[v] = 1; } }
      tick(`${plates.length} plates (${Math.round(fp.share * 100)}% of the surface)`);
    }
  }
  // left/right symmetry: the mesh against its own mirror image across x = 0
  const mirV = (v) => { const x = v % G.nx; return v - x + (G.nx - 1 - x); };
  let sym = null;
  {
    let i = 0, u = 0;
    for (let v = 0; v < G.N; v++) { const a = occAll[v], b = occAll[mirV(v)]; if (a && b) i++; if (a || b) u++; }
    const mi = u ? i / u : 0;
    if (o.symmetry === true || (o.symmetry !== false && o.mirror !== false && mi >= (o.symmetryMin ?? 0.85))) {
      sym = { iou: r3(mi) };
      const so = new Uint8Array(G.N); for (let v = 0; v < G.N; v++) so[v] = occ[v] | occ[mirV(v)]; occ = so;
    } else sym = mi >= 0.5 || o.symmetry === false ? { iou: r3(mi), off: o.symmetry === false || o.mirror === false ? 'asked' : 'low' } : null;
    tick(`mirror IoU ${r3(mi)}${sym && !sym.off ? ': fitted as left/right symmetric' : ''}`);
  }
  if (sym?.off) sym = { iou: sym.iou, used: false, ...(sym.off === 'asked' ? { off: true } : {}) }; else if (sym) sym.used = true;
  let nOcc = 0; for (let v = 0; v < G.N; v++) nOcc += occ[v];
  let nAll = 0; for (let v = 0; v < G.N; v++) nAll += occAll[v];
  if (plates.length && nOcc < Math.max(30, nAll * 0.03)) { occ = new Uint8Array(G.N); nOcc = 0; } // all plates: no volume parts
  tick(`voxels ${G.nx}x${G.ny}x${G.nz}, ${nOcc} inside`);
  if (nOcc < 8 && !plates.length) throw new Error(`${path.basename(file)}: almost nothing inside it at res ${o.res} (is it a flat sheet? try a higher res)`);
  const minSize = Math.max(6, Math.round(nOcc * 0.0025));
  const dt = edt(G, occ);
  const seg = segment(G, occ, dt, { split: o.split, minSize: Math.max(4, Math.round(nOcc * 0.0008)), maxParts: 160 });
  const label = seg.label;
  const lambda = nOcc * o.merge;
  seg.regions = mergeRegions(G, occ, label, seg.regions, { lambda, maxParts: o.maxParts }); tick('merged');
  const pool = await poolFor(holder, G, occ, o, nOcc);
  seg.regions = await splitRegions(G, occ, label, seg.regions, { lambda, maxParts: o.maxParts, minSize, pool });
  seg.regions = mergeRegions(G, occ, label, seg.regions, { lambda, maxParts: o.maxParts });
  const score = scorer(G, occ, label);
  const pieces = components(G, occ); // separate pieces -> separate mesh groups

  // triangles -> an inside voxel (the one under the triangle's centre, else a neighbour); a part's triangles are those
  // whose voxel carries its label at the time it is fitted (residue parts relabel voxels)
  const t = M.tris, nT = nTris, triVox = new Int32Array(nT).fill(-1);
  for (let i = 0; i < nT; i++) {
    const c = [(t[i * 9] + t[i * 9 + 3] + t[i * 9 + 6]) / 3, (t[i * 9 + 1] + t[i * 9 + 4] + t[i * 9 + 7]) / 3, (t[i * 9 + 2] + t[i * 9 + 5] + t[i * 9 + 8]) / 3];
    const v = voxelOf(G, c); if (v < 0) continue;
    if (occ[v]) { triVox[i] = v; continue; }
    let f = -1; neighbours(G, v, (b) => { if (f < 0 && occ[b]) f = b; }); triVox[i] = f;
  }
  const trisOf = (pid) => { const out = []; for (let i = 0; i < nT; i++) if (triVox[i] >= 0 && label[triVox[i]] === pid) out.push(i); return out; };

  // --- fit every part
  const parts = [];
  const C = { G, occ, t, triVox };
  if (pool) pool.tris(t, triVox);
  // fit regions (in parallel when there is a pool); the parts come back in the order asked, not yet in parts
  const fitRegions = async (rids, { residue = false } = {}) => {
    const jobs = rids.map((rid) => ({ rid, residue, style: o.style, n: 0 }));
    const outs = pool && jobs.length > 1 ? await pool.run('fit', label, jobs) : jobs.map((j) => fitJob(C, label, j));
    return outs.map((out, i) => {
      if (!out) return null;
      const rid = rids[i], vox = []; for (let v = 0; v < G.N; v++) if (label[v] === rid) vox.push(v);
      const S = partStats(G, vox), c = candidates(S, G, out.nf)[out.ix];
      return { ...c, id: rid, vox, S, tris: trisOf(rid), piece: pieces.lab[vox[Math.floor(vox.length / 2)]], residue, dims: out.dims, shape: c.make(out.dims), solid: out.solid, fit: out.fit, res: out.res, alternatives: out.alternatives };
    });
  };
  tick('split + merged'); for (const p of await fitRegions(seg.regions.map((r) => r.id))) if (p) parts.push(p); tick('fitted');

  // --- residue rounds: what the union misses becomes new parts
  const shapesNow = () => parts.map((p) => ({ ...p.shape, mode: 'add', blend: p.blend ?? G.h * 0.5 }));
  const coverage = (extraSubs = []) => {
    const cov = new Uint8Array(G.N);
    const field = makeField([...shapesNow(), ...extraSubs].map((s) => prepShape(JSON.parse(JSON.stringify(s)))));
    for (let v = 0; v < G.N; v++) { if (field(center(G, v)) <= 0) cov[v] = 1; }
    return cov;
  };
  const iou = (cov) => { let i = 0, u = 0, miss = 0, extra = 0; for (let v = 0; v < G.N; v++) { if (occ[v] && cov[v]) i++; if (occ[v] || cov[v]) u++; if (occ[v] && !cov[v]) miss++; if (!occ[v] && cov[v]) extra++; } return { iou: u ? i / u : 1, miss: miss / Math.max(1, nOcc), extra: extra / Math.max(1, nOcc) }; };
  // symmetric model: a part on the centre line becomes its own mirror image; every other part is paired with one on
  // the other side (the better fit leads, the other is its mirror) or, alone, gets a mirror copy
  let ghostId = 1 << 28;
  const symmetrise = () => {
    if (!sym?.used) return;
    for (const p of parts) {
      if (p.symDone) continue;
      p.symDone = true;
      const set = new Set(p.vox); let self = 0; for (const v of p.vox) if (set.has(mirV(v))) self++;
      if (self >= 0.4 * p.vox.length) { p.symC = true; const mk = p.make; p.make = (d) => symProject(mk(d)); p.shape = symProject(p.shape); }
    }
    const tol = Math.max(G.h * 3, diag * 0.04);
    const ext = (p) => { let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.S.n; i++) for (let k = 0; k < 3; k++) { const x = p.S.P[i * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } return hi.map((x, k) => x - lo[k] + G.h); };
    const side = parts.filter((p) => !p.symC && !p.mate);
    for (const a of side) {
      if (a.mate) continue;
      const ea = ext(a); let best = null, bd = Infinity;
      for (const b of side) {
        if (b === a || b.mate || b.solid !== a.solid || !!b.detail !== !!a.detail || Math.sign(b.S.c[0]) === Math.sign(a.S.c[0])) continue;
        const d = len3(sub3([-b.S.c[0], b.S.c[1], b.S.c[2]], a.S.c)), eb = ext(b);
        const sz = Math.max(...ea.map((x, k) => Math.abs(x - eb[k]) / Math.max(x, eb[k])));
        if (d < tol && sz < 0.45 && d < bd) { bd = d; best = b; }
      }
      if (best) {
        const [L, F] = (a.fit ?? 0) >= (best.fit ?? 0) ? [a, best] : [best, a];
        Object.assign(F, { kind: L.kind, solid: L.solid, dims: L.dims.slice(), scaleIdx: L.scaleIdx, make: (d) => mirrorShape(L.make(d)), shape: mirrorShape(L.shape), fit: L.fit, follow: L, mate: L, alternatives: L.alternatives });
        L.mate = F;
      } else { // alone: a mirror copy on the other side
        const mv = a.vox.map(mirV), ms = new Set(mv), id = ghostId++;
        const tris = []; for (let i = 0; i < nT; i++) if (triVox[i] >= 0 && ms.has(triVox[i])) tris.push(i);
        for (const v of a.vox) if (label[v] === a.id) label[mirV(v)] = id;
        const g = { ...a, id, vox: mv, S: partStats(G, mv), tris, piece: pieces.lab[mv[Math.floor(mv.length / 2)]], dims: a.dims.slice(), make: (d) => mirrorShape(a.make(d)), shape: mirrorShape(a.shape), follow: a, mate: a, symDone: true, ghost: true, inside: [] };
        a.mate = g; parts.push(g);
      }
    }
  };
  let cov = coverage(), q = iou(cov);
  const history = [{ step: 'parts', parts: parts.length, ...q }];
  let keepNow = minSize / 2; // a shape that does less than this is dropped (smaller while chasing a target)
  const refine = (label) => {
    symmetrise();
    const gone = refineGlobal(G, occ, parts, { keepMin: keepNow });
    for (const p of gone) parts.splice(parts.indexOf(p), 1);
    cov = coverage(); q = iou(cov);
    history.push({ step: label, parts: parts.length, ...q });
    tick(label);
  };
  refine('refined');
  let nextId = Math.max(...seg.regions.map((r) => r.id)) + 1;
  const opsCount = () => parts.filter((p) => !p.follow).length; // a mirrored pair is one op
  for (let round = 0; round < (o.target ? 8 : 3) && parts.length < o.maxShapes && !(o.budget && opsCount() >= o.budget); round++) {
    if (o.target && q.iou >= o.target) break;
    // chasing a target, each round looks at smaller pieces (half the size, down to 8 voxels)
    const rMin = o.target ? Math.max(8, Math.round(minSize / 2 ** Math.max(0, round - 1))) : minSize;
    keepNow = Math.min(keepNow, rMin / 2);
    const miss = new Uint8Array(G.N); let nm = 0;
    for (let v = 0; v < G.N; v++) if (occ[v] && !cov[v]) { miss[v] = 1; nm++; }
    if (process.env.RF_DC_DEBUG) console.error(`residue round ${round}: ${nm} missing voxels`);
    if (nm < rMin) break;
    const mdt = edt(G, miss);
    const rs = segment(G, miss, mdt, { split: o.split, minSize: rMin, maxParts: 80, idBase: nextId });
    if (!rs.regions.length) break;
    rs.regions = mergeRegions(G, occ, rs.label, rs.regions, { lambda, maxParts: 80, force: false });
    // a bent thin piece (a leg with its foot) wants two shapes: split residue pieces at a small per-part cost
    rs.regions = await splitRegions(G, occ, rs.label, rs.regions.slice(0, 16), { pool, lambda: rMin / 2, maxParts: 24, minSize: Math.max(4, rMin / 3) });
    rs.regions = rs.regions.slice(0, 16);
    // each residue part is kept only if it covers more missing voxels than empty ones it fills (by at least minSize/2)
    const added = [], cand = rs.regions.filter((r) => r.size >= rMin), cset = new Set(cand.map((r) => r.id)), saved = new Map();
    for (let v = 0; v < G.N; v++) { const id = rs.label[v]; if (cset.has(id)) { if (!saved.has(id)) saved.set(id, []); saved.get(id).push(v, label[v]); label[v] = id; } }
    const fitted = cand.length ? await fitRegions(cand.map((r) => r.id), { residue: true }) : [];
    for (let ri = 0; ri < cand.length; ri++) {
      const r = cand[ri], p = parts.length < o.maxShapes ? fitted[ri] : null, back = saved.get(r.id) || [];
      let gain = -Infinity;
      if (p) {
        const sp = prepFast(p.shape);
        const lo = sp.aabb[0].map((x, k) => Math.max(0, Math.floor((x - G.o[k]) / G.h - 0.5))), hi = sp.aabb[1].map((x, k) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((x - G.o[k]) / G.h - 0.5)));
        gain = 0;
        for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
          const v = vIndex(G, x, y, z); if (cov[v]) continue;
          if (sp.inn(center(G, v))) gain += occ[v] ? 1 : -1;
        }
      }
      if (process.env.RF_DC_DEBUG) console.error(`residue region ${r.id} size ${r.size} -> ${p ? p.kind + ' fit ' + p.fit.toFixed(2) : 'none'} gain ${gain}`);
      if (p && gain >= rMin / 2) { added.push(p); p.gain = gain; parts.push(p); }
      else for (let i = 0; i < back.length; i += 2) label[back[i]] = back[i + 1];
    }
    nextId += rs.regions.length;
    if (!added.length) break;
    const was = q.iou;
    refine(`residue ${round + 1} + refine`);
    if (q.iou - was < (o.target ? 0.001 : 0.006)) break; // the next round would help less still
  }
  // --- budget: drop the shape that does least (its gain against the others) until the doc fits it
  if (o.budget) {
    const val = (p) => (p.gain ?? 0) * (p.mate && p.mate.follow === p ? 2 : 1);
    for (let guard = 0; opsCount() > o.budget && parts.length > 1 && guard < 200; guard++) {
      const worst = parts.filter((p) => !p.follow).reduce((a, b) => (val(b) < val(a) ? b : a));
      parts.splice(parts.indexOf(worst), 1);
      if (worst.mate && parts.includes(worst.mate)) parts.splice(parts.indexOf(worst.mate), 1);
      if (opsCount() <= o.budget || guard % 3 === 2) refine(`pruned to ${opsCount()}`); // refit the rest (every few drops while far over)
    }
  }

  // --- over-fill: carve it back with subtract shapes when that helps the whole model
  const subs = [];
  if (o.subtract) {
    const extra = new Uint8Array(G.N); let ne = 0;
    for (let v = 0; v < G.N; v++) if (cov[v] && !occ[v]) { extra[v] = 1; ne++; }
    if (ne >= minSize * 2) {
      const comps = components(G, extra);
      const order = comps.sizes.map((n, i) => [i, n]).filter(([, n]) => n >= minSize * 2).sort((a, b) => b[1] - a[1]).slice(0, o.budget ? Math.max(0, Math.min(6, o.budget - opsCount())) : 6);
      for (const [ci] of order) {
        const vox = []; for (let v = 0; v < G.N; v++) if (comps.lab[v] === ci) vox.push(v);
        const S = partStats(G, vox), mine = (v) => comps.lab[v] === ci;
        const sc = (shape, m, n) => score(shape, m, n, 1.0); // carving into real flesh costs fully
        const f = fitPart(G, occ, sc, S, mine, null, { style: 'flesh', allowLoft: false });
        if (f.fit < 0.3) continue;
        const sub = { ...f.shape, mode: 'subtract', blend: G.h * 0.5 };
        const cov2 = coverage([...subs, sub]), q2 = iou(cov2);
        if (q2.iou > q.iou + 0.003) { subs.push(sub); cov = cov2; q = q2; }
      }
      if (subs.length) history.push({ step: 'carve', subtracts: subs.length, ...q });
    }
  }

  // --- fine details: mesh the main voxels missed (ears, straps, spokes, a stirrup) found again on a local grid at
  // their own scale. Triangles whose centre is outside the rebuild by over half a voxel are clustered in space; each
  // cluster's box is voxelised finely (the whole mesh, clipped to the box), the part of it outside the rebuild is cut
  // at bends (the same plane-cut search) and each piece fitted there; kept when it covers clearly more than it
  // overfills. Each cluster becomes its own flesh group with its own build voxel (settings.groupDetail).
  const detailCap = o.details ?? 16, detailEdges = {};
  let nDetails = 0;
  if (detailCap > 0 && nOcc && !plates.length && !o.budget) { // (plates and boards: skipped; a budget is a cap on shapes)
    const before = parts.length, qBefore = q;
    let tVox = 0, tFit = 0;
    const fieldNow = makeField([...shapesNow(), ...subs].map((x) => prepShape(JSON.parse(JSON.stringify(x)))));
    const area = new Float64Array(nT); let totalA = 0;
    const cen = (i) => [(t[i * 9] + t[i * 9 + 3] + t[i * 9 + 6]) / 3, (t[i * 9 + 1] + t[i * 9 + 4] + t[i * 9 + 7]) / 3, (t[i * 9 + 2] + t[i * 9 + 5] + t[i * 9 + 8]) / 3];
    for (let i = 0; i < nT; i++) { const o9 = i * 9; area[i] = len3(cross3([t[o9 + 3] - t[o9], t[o9 + 4] - t[o9 + 1], t[o9 + 5] - t[o9 + 2]], [t[o9 + 6] - t[o9], t[o9 + 7] - t[o9 + 1], t[o9 + 8] - t[o9 + 2]])) / 2; totalA += area[i]; }
    // uncovered triangles, bucketed by main voxel cell; cells joined to their 26 neighbours = clusters
    const cells = new Map(), K = (x, y, z) => (x + 1024) + 4096 * ((y + 1024) + 4096 * (z + 1024));
    for (let i = 0; i < nT; i++) {
      if (area[i] <= 0) continue;
      const c = cen(i); if (fieldNow(c) <= G.h * 0.5) continue;
      const k = K(Math.floor((c[0] - G.o[0]) / G.h), Math.floor((c[1] - G.o[1]) / G.h), Math.floor((c[2] - G.o[2]) / G.h));
      if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i);
    }
    const keys = [...cells.keys()], idx = new Map(keys.map((k, i) => [k, i])), par = keys.map((_, i) => i);
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (const k of keys) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = idx.get(k + dx + 4096 * (dy + 4096 * dz)); if (j !== undefined) par[find(j)] = find(idx.get(k)); }
    const clusters = new Map();
    keys.forEach((k, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, { tris: [], area: 0 }); const cl = clusters.get(r); for (const tr of cells.get(k)) { cl.tris.push(tr); cl.area += area[tr]; } });
    const order = [...clusters.values()].filter((c) => c.area >= totalA * 0.0004).sort((a, b) => b.area - a.area);
    const symTol = G.h * 2;
    let tried = 0, dId = 1 << 27, gk = 0;
    for (const cl of order) {
      if (nDetails >= detailCap || tried >= detailCap * 2) break;
      const cc = [0, 0, 0]; for (const i of cl.tris) { const c = cen(i); for (let e = 0; e < 3; e++) cc[e] += c[e] * area[i]; } for (let e = 0; e < 3; e++) cc[e] /= cl.area;
      if (sym?.used && cc[0] < -symTol) continue; // (its mirror on +x is fitted and mirrored)
      tried++;
      if (process.env.RF_DC_DEBUG) console.error(`cluster ${tried}: ${cl.tris.length} tris, area ${r3(cl.area / totalA * 100)}% at [${cc.map(r3)}]`);
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const i of cl.tris) for (let q = 0; q < 3; q++) for (let e = 0; e < 3; e++) { const x = t[i * 9 + q * 3 + e]; if (x < lo[e]) lo[e] = x; if (x > hi[e]) hi[e] = x; }
      for (let e = 0; e < 3; e++) { lo[e] -= G.h * 1.5; hi[e] += G.h * 1.5; }
      const ext = hi.map((x, e) => x - lo[e]), vol = ext[0] * ext[1] * ext[2];
      const hL = Math.min(G.h * 0.6, Math.max(G.h / 8, Math.cbrt(vol / 120000)));
      const Gl = makeGrid({ lo, ext }, Math.max(...ext) / hL);
      let tq = Date.now();
      const occL = voxelize(Gl, M, sh, { clip: true }).occ;
      tVox += Date.now() - tq; tq = Date.now();
      const labelL = new Int32Array(Gl.N).fill(-1), mineL = new Uint8Array(Gl.N); let nm = 0;
      for (let v = 0; v < Gl.N; v++) if (occL[v] && fieldNow(center(Gl, v)) > 0) { mineL[v] = 1; nm++; }
      if (nm < 8) continue;
      const scoreL = scorer(Gl, occL, labelL), sc = (shape, m, n, _w, st) => scoreL(shape, m, n, 0, st);
      const comps = components(Gl, mineL), group = `detail_${++gk}`;
      let made = 0, nextL = 0;
      const big = comps.sizes.map((n, i) => [i, n]).filter(([, n]) => n >= Math.max(8, nm * 0.05)).sort((a, b) => b[1] - a[1]).slice(0, 4);
      for (const [ci, n] of big) {
        const id0 = nextL++;
        for (let v = 0; v < Gl.N; v++) if (comps.lab[v] === ci) labelL[v] = id0;
        const regs = await splitRegions(Gl, occL, labelL, [{ id: id0, size: n }], { lambda: Math.max(8, n * 0.06), maxParts: 4, minSize: Math.max(6, Math.round(n * 0.12)) });
        nextL = Math.max(nextL, ...regs.map((r) => r.id + 1));
        for (const rg of regs) {
          if (nDetails >= detailCap) break;
          const vox = []; for (let v = 0; v < Gl.N; v++) if (labelL[v] === rg.id) vox.push(v);
          if (vox.length < 6) continue;
          const S = partStats(Gl, vox);
          const near = cl.tris.filter((i) => { const c = cen(i); return c.every((x, e) => x >= S.c[e] - ext[e] && x <= S.c[e] + ext[e]); });
          const fp = fitPart(Gl, occL, sc, S, (v) => labelL[v] === rg.id, normalFrame(t, near), { style: o.style });
          const gain = fp.res.tp - fp.res.fp;
          if (process.env.RF_DC_DEBUG) console.error(`detail ${group} piece ${rg.id}: ${vox.length} voxels of ${r3(hL * 100)} cm -> ${fp.kind} fit ${r3(fp.fit)} gain ${Math.round(gain)}`);
          if (fp.fit < 0.3 || gain < Math.max(6, S.n * 0.3)) continue;
          const sp = prepFast(fp.shape), mainVox = [...new Set(vox.map((v) => voxelOf(G, center(Gl, v))).filter((v) => v >= 0))];
          const tris = near.filter((i) => sp.f(cen(i)) <= hL * 1.5);
          const anchor = mainVox.find((v) => occ[v]);
          // how thick it is (twice the deepest inside point): a thin one gets its own group meshed at a quarter of
          // that; a thick one (a gap the main fit left) joins its piece's group at the main voxel
          let inR = 0; for (const v of vox) inR = Math.max(inR, -sp.f(center(Gl, v)));
          const thin = inR * 2 < G.h * 1.5, edge = Math.min(G.h * 0.5, Math.max(hL * 0.8, inR / 2, 0.0008));
          if (thin) detailEdges[group] = r4(Math.min(detailEdges[group] ?? Infinity, edge));
          parts.push({ ...fp, id: dId++, vox: mainVox, S, tris, piece: anchor != null ? pieces.lab[anchor] : 0, residue: true, detail: true, ...(thin ? { dgroup: group, blend: r4(Math.max(Math.min(hL, inR) * 0.5, 0.0008)) } : {}), gain });
          made++; nDetails++;
        }
      }
      tFit += Date.now() - tq;
    }
    if (nDetails) {
      symmetrise(); // (a side detail of a symmetric model gets its mirror copy)
      cov = coverage(subs); q = iou(cov);
      if (q.iou < qBefore.iou - 0.003) { // (they cost more over-fill than they found)
        parts.length = before; nDetails = 0; for (const k in detailEdges) delete detailEdges[k];
        cov = coverage(subs); q = iou(cov);
      } else history.push({ step: 'details', parts: parts.length, ...q });
      tick(`${nDetails} fine details (voxelise ${tVox} ms, fit ${tFit} ms)`);
    }
  }

  // --- colours, names, mirror pairs, skeleton, ops
  let rigMode = o.rig;
  if (rigMode === 'auto') rigMode = M.bones?.length ? 'source' : plates.length && nOcc < nAll * 0.5 ? 'none' : 'parts';
  if (!parts.length && rigMode === 'parts') rigMode = 'none';
  const notes = [...N.notes];
  if (rigMode === 'source' && !M.bones?.length) { notes.push('rig source: the file has no skeleton; made one from the parts'); rigMode = 'parts'; }
  const nameMap = new Map();
  if (rigMode === 'source') {
    const taken = new Set();
    const safe = (n) => { const s = String(n).replace(/^mixamorig[0-9]*[:_]?/i, '').replace(/[^A-Za-z0-9_.]+/g, '_') || 'bone'; let k = s, i = 2; while (taken.has(k)) k = `${s}_${i++}`; taken.add(k); return k; };
    for (const b of M.bones) nameMap.set(b.name, safe(b.name));
  }
  const stripSide = (n) => n.replace(/([._-](L|R|l|r)|Left|Right|_left|_right)$/, '').replace(/^(Left|Right|left|right|L_|R_|l_|r_)/, '').replace(/[._-]+$/, '') || n;
  const col = (p) => {
    const acc = [0, 0, 0]; let w = 0;
    for (const i of p.tris) { const a = [t[i * 9], t[i * 9 + 1], t[i * 9 + 2]]; const ar = len3(cross3(sub3([t[i * 9 + 3], t[i * 9 + 4], t[i * 9 + 5]], a), sub3([t[i * 9 + 6], t[i * 9 + 7], t[i * 9 + 8]], a))); for (let k = 0; k < 3; k++) acc[k] += M.color[i * 3 + k] * ar; w += ar; }
    return w ? acc.map((x) => x / w) : [0.74, 0.71, 0.67];
  };
  const pal = palette(M, t, parts, triVox, label, G);
  for (const p of parts) {
    p.color = hex(pal.partColor(p) || col(p));
    const srcArea = new Map(); for (const i of p.tris) srcArea.set(M.src[i], (srcArea.get(M.src[i]) || 0) + 1);
    let bs = -1, bn = 0; for (const [s, n] of srcArea) if (n > bn) { bn = n; bs = s; }
    p.src = M.meshes.length > 1 && bs >= 0 && bn >= 0.6 * p.tris.length ? M.meshes[bs] : null; // (one mesh: its name is the file's, not a part's)
    p.metal = p.src?.metal ?? 0; p.rough = p.src?.rough ?? 1;
    if (rigMode === 'source' && M.triBone) { // the source bones that own its triangles, biggest share first
      const acc = new Map(); let tot = 0;
      for (const i of p.tris) { const bi = M.triBone[i]; if (bi >= 0) { acc.set(bi, (acc.get(bi) || 0) + 1); tot++; } }
      p.srcBones = [...acc].sort((a, b) => b[1] - a[1]).map(([bi, n]) => ({ name: nameMap.get(M.bones[bi].name), share: n / Math.max(1, tot) }));
    }
    const c = p.S.c; p.center = c;
    p.size = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.S.n; i++) { const x = p.S.P[i * 3 + k]; if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo + G.h; });
  }
  // adjacency (shared voxel faces) between parts
  const touch = new Map(), keyOf = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let v = 0; v < G.N; v++) {
    const a = label[v]; if (a < 0) continue;
    neighbours(G, v, (b) => { const lb = label[b]; if (lb >= 0 && lb !== a && lb > a) { const k = keyOf(a, lb); touch.set(k, (touch.get(k) || 0) + 1); } }, true);
  }
  const contact = (a, b) => touch.get(keyOf(a, b)) || 0;
  // mirror pairs: mirrored position and size within tolerance (flesh may differ in kind: one leg a cylinder, the other a
  // loft; the pair is emitted as the better-fitting side's shape)
  for (const p of parts) if (p.mate && parts.includes(p.mate)) { p.pair = p.mate; p.side = p.S.c[0] > 0 || (p.S.c[0] === 0 && !p.follow) ? 'L' : 'R'; }
  for (const p of parts) if (p.pair && p.side === p.pair.side) p.pair.side = p.side === 'L' ? 'R' : 'L';
  const tol = Math.max(G.h * 1.6, diag * 0.02);
  // a pair is emitted as one averaged op, so the two must really be mirror images (legs mid-stride are not)
  const shapeIoU = (A, B) => {
    const a = prepFast(A), b = prepFast(B), lo = [0, 1, 2].map((k) => Math.max(0, Math.floor((Math.min(a.aabb[0][k], b.aabb[0][k]) - G.o[k]) / G.h))), hi = [0, 1, 2].map((k) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((Math.max(a.aabb[1][k], b.aabb[1][k]) - G.o[k]) / G.h)));
    let i = 0, u = 0; const p = [0, 0, 0];
    for (let z = lo[2]; z <= hi[2]; z++) { p[2] = G.o[2] + (z + 0.5) * G.h; for (let y = lo[1]; y <= hi[1]; y++) { p[1] = G.o[1] + (y + 0.5) * G.h; for (let x = lo[0]; x <= hi[0]; x++) { p[0] = G.o[0] + (x + 0.5) * G.h; const ia = a.inn(p), ib = b.inn(p); if (ia && ib) i++; if (ia || ib) u++; } } }
    return u ? i / u : 0;
  };
  for (const a of parts) {
    if (o.mirror === false) break;
    if (a.pair || a.center[0] < tol * 0.5) continue;
    let best = null, bd = Infinity;
    for (const b of parts) {
      if (b === a || b.pair || (a.solid && b.kind !== a.kind) || b.solid !== a.solid || b.center[0] > -tol * 0.5) continue;
      const d = len3(sub3([-b.center[0], b.center[1], b.center[2]], a.center));
      const sz = Math.max(...a.size.map((s, k) => Math.abs(s - b.size[k]) / Math.max(s, b.size[k])));
      if (d < tol && sz < 0.3 && d < bd) { bd = d; best = b; }
    }
    const agree = best ? shapeIoU(a.shape, mirrorShape(best.shape)) : 0;
    if (process.env.RF_DC_DEBUG && best) console.error(`pair ${a.id}/${best.id}: mirrored shapes agree ${r3(agree)}`);
    if (best && agree >= 0.8) { a.pair = best; best.pair = a; a.side = 'L'; best.side = 'R'; }
  }
  // names: the source mesh's name when it is meaningful, else a guessed role
  const H = N.bbox.ext[1] || 1;
  const byVol = parts.slice().sort((a, b) => b.S.n - a.S.n);
  const root = byVol[0];
  const used = new Map();
  const nameOf = (p) => {
    if (p.side === 'R') return null;
    let base;
    const sb = p.srcBones?.[0];
    if (sb && sb.share >= 0.4) base = stripSide(sb.name);
    else if (p === root) base = p.src?.name || 'body';
    else if (p.src?.name && p.src.name !== root.src?.name) base = p.src.name;
    else if (rigMode === 'none') base = p.residue ? 'detail' : 'part';
    else {
      const top = p.center[1] + p.size[1] / 2, bottom = p.center[1] - p.size[1] / 2;
      const long = Math.max(...p.size) / Math.max(1e-9, Math.min(...p.size.filter((s) => s > 0)));
      const roundish = p.kind === 'sphere' || (p.kind === 'ellipsoid' && long < 1.7);
      if (roundish && p.center[1] > root.center[1] + root.size[1] * 0.25 && top > H * 0.7 && !parts.some((x) => x !== p && x.center[1] > p.center[1] && x.S.n > p.S.n)) base = 'head';
      else if (bottom < H * 0.06 && long > 1.6 && p.center[1] < root.center[1]) base = 'leg';
      else if (long > 2.2) base = p.residue ? 'detail' : 'limb';
      else base = p.residue ? 'detail' : 'part';
    }
    const n = (used.get(base) || 0) + 1; used.set(base, n);
    return n === 1 && (['body', 'head'].includes(base) || p.pair || (sb && sb.share >= 0.4)) ? base : `${base}_${n}`;
  };
  // name the bigger parts first so body/head/leg_1 go to the main pieces
  // an unpaired part on a sided source bone keeps that bone's side
  const sideOf = (p) => { const b = p.srcBones?.[0]; if (!b || b.share < 0.4) return ''; const m = /(?:[._-](L|R)|(Left|Right))$|^(Left|Right)/.exec(b.name); return m ? `.${(m[1] || m[2] || m[3])[0]}` : ''; };
  for (const p of byVol) { const n = nameOf(p); if (n) p.name = p.side ? `${n}.L` : n + sideOf(p); }
  for (const p of parts) if (p.side === 'R') p.name = p.pair.name.replace(/\.L$/, '.R');
  // re-number left-to-right consistent names (stable order by volume is fine)

  // groups: one mesh per separate piece of the model
  const pieceSize = new Map(); for (const p of parts) pieceSize.set(p.piece, (pieceSize.get(p.piece) || 0) + p.S.n);
  const pieceOrder = [...pieceSize].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const groupOf = (p) => { if (p.dgroup) return p.dgroup; const i = pieceOrder.indexOf(p.piece); if (i <= 0) return 'body'; const big = parts.filter((x) => x.piece === p.piece).sort((a, b) => b.S.n - a.S.n)[0]; return (big.name || big.pair?.name || `piece_${i + 1}`).replace(/\.[LR]$/, '').replace(/\./g, '_') + (big.side ? `_${big.side}` : ''); };

  // --- skeleton
  const bones = [], boneOfPart = new Map(), bonesOfPart = new Map();
  if (rigMode === 'source') {
    const kids = new Map(); for (const b of M.bones) if (b.parent) { if (!kids.has(b.parent)) kids.set(b.parent, []); kids.get(b.parent).push(b); }
    for (const b of M.bones) {
      const ch = kids.get(b.name) || [];
      let tail;
      if (ch.length) { tail = [0, 0, 0]; for (const c of ch) tail = add3(tail, mul3(c.pos, 1 / ch.length)); }
      const par = b.parent ? M.bones.find((x) => x.name === b.parent) : null;
      if (!tail || len3(sub3(tail, b.pos)) < diag * 0.004) { const d = par ? sub3(b.pos, par.pos) : [0, 1, 0]; tail = add3(b.pos, mul3(norm3(len3(d) > 1e-9 ? d : [0, 1, 0]), Math.max(diag * 0.03, len3(d) * 0.5))); }
      bones.push({ name: nameMap.get(b.name), parent: b.parent ? nameMap.get(b.parent) : null, head: rv3(b.pos), tail: rv3(tail) });
    }
    for (const p of parts) { // the source bone owning most of its triangles; several when no one bone has 70%
      const sb = p.srcBones || [];
      if (sb.length && sb[0].share < 0.7) bonesOfPart.set(p, sb.filter((x) => x.share >= 0.12).map((x) => x.name));
      boneOfPart.set(p, sb[0]?.name || bones[0].name);
    }
  } else if (rigMode === 'parts') {
    // a tree over the parts by how much they touch (the biggest is the root); bone = from the contact to the far end
    const inTree = new Set([root]), parentOf = new Map(), order = [root];
    while (inTree.size < parts.length) {
      let best = null, bw = 0;
      // (a left part never hangs off a right one: its bone is mirrored to make the right side, which would then hang
      // off the left)
      for (const a of inTree) for (const b of parts) { if (inTree.has(b) || (a.side && b.side && a.side !== b.side)) continue; const w = contact(a.id, b.id); if (w > bw) { bw = w; best = [a, b]; } }
      if (!best) { // a separate piece: hang it off the root
        const b = parts.filter((x) => !inTree.has(x)).sort((x, y) => y.S.n - x.S.n)[0]; best = [root, b];
      }
      parentOf.set(best[1], best[0]); inTree.add(best[1]); order.push(best[1]);
    }
    // small parts (residue details) ride their parent's bone instead of getting one
    const boneName = new Map();
    for (const p of order) {
      const par = parentOf.get(p);
      const small = p !== root && (p.residue || p.S.n < nOcc * 0.006);
      if (small && par) { boneName.set(p, boneName.get(par)); continue; }
      const nm = p.name.replace(/\.(L|R)$/, '') + (p.side ? `.${p.side}` : '');
      boneName.set(p, nm);
      let head, tail;
      if (!par) { head = [p.center[0], p.center[1] - p.size[1] * 0.25, p.center[2]]; tail = [p.center[0], p.center[1] + p.size[1] * 0.25, p.center[2]]; }
      else {
        const cv = []; for (const v of p.vox) { let c = false; neighbours(G, v, (b) => { if (label[b] === par.id) c = true; }, true); if (c) cv.push(v); }
        head = cv.length ? mul3(cv.reduce((a, v) => add3(a, center(G, v)), [0, 0, 0]), 1 / cv.length) : p.center;
        let d = sub3(p.center, head);
        if (len3(d) < G.h) d = p.S.pca[0];
        d = norm3(d);
        let far = 0; for (let i = 0; i < p.S.n; i++) far = Math.max(far, dot3(sub3([p.S.P[i * 3], p.S.P[i * 3 + 1], p.S.P[i * 3 + 2]], head), d));
        tail = add3(head, mul3(d, Math.max(G.h * 2, far * 0.85)));
      }
      bones.push({ name: nm, parent: par ? boneName.get(par) : null, head: rv3(head), tail: rv3(tail), part: p });
    }
    for (const p of parts) boneOfPart.set(p, boneName.get(p));
  } else {
    bones.push({ name: 'root', parent: null, head: [0, 0, 0], tail: [0, r4(Math.max(0.1, H * 0.25)), 0] });
    for (const p of parts) boneOfPart.set(p, 'root');
  }

  // --- ops
  const ops = [], steps = [];
  const boneOps = [];
  const boneByName = new Map(bones.map((b) => [b.name, b]));
  for (const b of bones) {
    if (/\.R$/.test(b.name) && boneByName.has(b.name.replace(/\.R$/, '.L'))) continue; // made by the .L op's mirror
    const mirror = /\.L$/.test(b.name) && boneByName.has(b.name.replace(/\.L$/, '.R'));
    let { head, tail } = b;
    if (mirror) { const r = boneByName.get(b.name.replace(/\.L$/, '.R')); head = rv3(mul3(add3(head, [-r.head[0], r.head[1], r.head[2]]), 0.5)); tail = rv3(mul3(add3(tail, [-r.tail[0], r.tail[1], r.tail[2]]), 0.5)); }
    boneOps.push({ op: 'add_bone', name: b.name, ...(b.parent ? { parent: b.parent } : {}), head, tail, ...(mirror ? { mirror: true } : {}) });
  }
  { // parents first: the contact tree can hang a .L part off a .R one, which only exists once its .L op has mirrored
    const known = new Set(), out = [], pend = boneOps.slice();
    while (pend.length) {
      const i = pend.findIndex((x) => !x.parent || known.has(x.parent));
      const x = pend.splice(i < 0 ? 0 : i, 1)[0];
      out.push(x); known.add(x.name); if (x.mirror) known.add(x.name.replace(/\.L$/, '.R'));
    }
    boneOps.splice(0, boneOps.length, ...out);
  }
  ops.push(...boneOps);
  // build voxel: a static prop's one short root bone would set it (bone extent / 90, a quarter of the model: 8x finer
  // than needed and minutes per build), so it is given from the model's own size
  const setOp = { ...(rigMode === 'none' ? { detail: r4(Math.max(...N.bbox.ext) / 90) } : {}), ...(Object.keys(detailEdges).length ? { groupDetail: detailEdges } : {}) };
  if (Object.keys(setOp).length) ops.push({ op: 'settings', ...setOp });
  steps.push({ what: `skeleton: ${bones.length} bones (${rigMode === 'source' ? "the file's own rig" : rigMode === 'parts' ? 'one per main part, joined where the parts touch' : 'one root: a static prop'})`, ops: boneOps.length });

  if (plates.length) {
    // mirror pairs: same thickness and area, mirrored centre; then names plate_1.. (biggest first)
    const isB = plates[0].p.board, tol = diag * (isB ? 0.015 : 0.004), list = plates.slice().sort((a, b) => b.p.area - a.p.area);
    for (const a of list) {
      if (a.pair || a.center[0] < tol) continue;
      const b = list.find((x) => !x.pair && x !== a && x.center[0] < -tol && len3(sub3([-x.center[0], x.center[1], x.center[2]], a.center)) < tol && (isB ? Math.abs(x.p.thick - a.p.thick) < 0.2 * a.p.thick && Math.abs(x.p.area - a.p.area) < 0.2 * a.p.area : Math.abs(x.p.thick - a.p.thick) < 1e-4 && Math.abs(x.p.area - a.p.area) < 0.02 * a.p.area));
      if (b) { a.pair = b; b.pair = a; b.skip = true; }
    }
    const pOps = []; let k = 0, mirrored = 0;
    const bone = bones[0]?.name || 'root';
    for (const it of list) {
      if (it.skip) continue;
      k++;
      const ids = []; // colour: the mesh triangles inside this plate
      const c = [0, 0, 0]; let w = 0;
      for (let i = 0; i < nT; i++) { const m = [(t[i * 9] + t[i * 9 + 3] + t[i * 9 + 6]) / 3, (t[i * 9 + 1] + t[i * 9 + 4] + t[i * 9 + 7]) / 3, (t[i * 9 + 2] + t[i * 9 + 5] + t[i * 9 + 8]) / 3]; if (Math.abs(dot3(m, it.p.frame[2]) - it.p.mid) <= it.p.thick / 2 + 1e-6 && inPoly(it.p.outline, dot3(m, it.p.frame[0]), dot3(m, it.p.frame[1]))) { c[0] += M.color[i * 3]; c[1] += M.color[i * 3 + 1]; c[2] += M.color[i * 3 + 2]; w++; } }
      const pre = isB ? 'board' : 'plate', name = it.pair ? `${pre}_${k}.L` : `${pre}_${k}`;
      const made = plateOps(it.p, name, G.h, hex(w ? c.map((x) => x / w) : [0.74, 0.71, 0.67]));
      made.ops.forEach((op) => { if (op.op === 'add_solid') op.bone = bone; if (it.pair) op.mirror = true; });
      if (it.pair) mirrored++;
      pOps.push(...made.ops);
    }
    ops.push(...pOps);
    steps.push({ what: `${isB ? `boards: ${k} outline${k === 1 ? '' : 's'} of paired near-flat faces, extruded to their measured thickness` : `plates: ${k} extruded outline${k === 1 ? '' : 's'} (exact thickness)`}${mirrored ? `, ${mirrored} mirrored` : ''}${pOps.some((x) => x.op === 'boolean') ? ', holes cut with boolean' : ''}`, ops: pOps.length });
  }
  const clean = (s) => { const out = {}; for (const [k, v] of Object.entries(s)) out[k] = Array.isArray(v) ? (Array.isArray(v[0]) ? v.map((q) => q.map(r4)) : v.map(r4)) : typeof v === 'number' ? r4(v) : v; return out; };
  // a mirror pair becomes one op: the .L side, averaged with the mirrored .R side
  const mirrorAvg = (a, b) => {
    const A = a.shape, out = { ...A };
    const m = (p) => [-p[0], p[1], p[2]];
    let B = b.shape;
    if (A.kind !== B.kind) return (a.fit ?? 0) >= (b.fit ?? 0) ? A : mirrorShape(B);
    if (A.from && B.from && len3(sub3(A.from, m(B.from))) > len3(sub3(A.from, m(B.to)))) { // fitted the other way round
      if (A.kind === 'loft') return A;
      B = { ...B, from: B.to, to: B.from, ...(Array.isArray(B.radius) ? { radius: [B.radius[1], B.radius[0]] } : {}) };
    }
    if (Array.isArray(A.radius) && Array.isArray(B.radius)) out.radius = A.radius.map((x, i) => (x + B.radius[i]) / 2);
    for (const k of ['center', 'from', 'to']) if (A[k] && B[k]) out[k] = mul3(add3(A[k], m(B[k])), 0.5);
    for (const k of ['radii', 'size']) if (A[k] && B[k]) out[k] = A[k].map((x, i) => (x + B[k][i]) / 2);
    if (typeof A.radius === 'number' && typeof B.radius === 'number') out.radius = (A.radius + B.radius) / 2;
    return out;
  };
  const blend = r4(Math.max(G.h * 0.5, 0.002));
  const groups = new Map();
  // a mirrored op mirrors its bone too (x.L -> x.R): a pair whose bone has no other side (a small part riding a side
  // part's bone) is written as two plain ops instead
  const boneNames = new Set(bones.map((b) => b.name));
  const mirrorable = (p) => [boneOfPart.get(p), ...(bonesOfPart.get(p) || [])].every((b) => !b || !/\.[LR]$/.test(b) || boneNames.has(b.replace(/\.([LR])$/, (_, s) => (s === 'L' ? '.R' : '.L'))));
  for (const p of byVol) if (p.pair && p.side === 'L' && !mirrorable(p)) { p.pair.pair = null; p.pair.side = null; p.pair = null; p.side = null; }
  for (const p of byVol) {
    if (p.side === 'R') continue;
    const shape = p.pair ? mirrorAvg(p, p.pair) : p.shape;
    const bone = boneOfPart.get(p);
    const mat = p.metal > 0.5 ? { material: 'metal' } : {};
    if (p.solid) {
      const s = clean(shape); const { kind, ...rest } = s;
      groups.set('#solids', [...(groups.get('#solids') || []), { op: 'add_solid', name: p.name.replace(/\./g, '_').replace(/_([LR])$/, '.$1'), kind, ...rest, color: p.color, ...mat, bone, ...(p.pair ? { mirror: true } : {}) }]);
    } else {
      const g = groupOf(p);
      const many = bonesOfPart.get(p);
      groups.set(g, [...(groups.get(g) || []), { op: 'add_shape', id: p.name, ...clean(shape), blend: p.blend ?? blend, color: p.color, ...mat, ...(many?.length > 1 ? { bones: many } : { bone }), ...(g !== 'body' ? { group: g } : {}), ...(p.pair ? { mirror: true } : {}) }]);
    }
  }
  subs.forEach((s, i) => { // carve: into the group whose parts it overlaps most (the main body when unsure)
    const { mode, blend: _b, ...rest } = s;
    let sh = rest, mir = false;
    if (sym?.used) { const x = sh.center ? sh.center[0] : sh.from ? (sh.from[0] + sh.to[0]) / 2 : 0; if (Math.abs(x) < G.h * 2) sh = symProject(sh); else { mir = true; if (x < 0) sh = mirrorShape(sh); } }
    groups.set('body', [...(groups.get('body') || []), { op: 'add_shape', id: `carve_${i + 1}`, ...clean(sh), mode: 'subtract', blend, ...(mir ? { mirror: true } : {}) }]);
  });
  const paints = o.paint === false ? [] : pal.patches(parts, { groupOf, boneOfPart, h: G.h, max: o.maxPaints ?? 24 });
  for (const pt of paints) groups.set(pt.group, [...(groups.get(pt.group) || []), pt.op]);
  const dl = [];
  for (const [g, list] of groups) {
    if (g === '#solids') continue;
    ops.push(...list);
    if (g.startsWith('detail_')) { dl.push(...list); continue; }
    const adds = list.filter((x) => !x.mode), cuts = list.filter((x) => x.mode === 'subtract').length, pnt = list.filter((x) => x.mode === 'paint').length;
    steps.push({ what: `flesh group '${g}': ${adds.length} shape${adds.length === 1 ? '' : 's'} (${[...new Set(adds.map((x) => x.kind))].join(', ')})${adds.some((x) => x.mirror) ? `, ${adds.filter((x) => x.mirror).length} mirrored` : ''}${cuts ? `, then ${cuts} carve${cuts === 1 ? '' : 's'} (mode subtract)` : ''}${pnt ? `, then ${pnt} colour patch${pnt === 1 ? '' : 'es'} (mode paint)` : ''}`, ops: list.length });
  }
  if (dl.length) { const adds = dl.filter((x) => !x.mode); steps.push({ what: `fine details: ${adds.length} shape${adds.length === 1 ? '' : 's'} (${[...new Set(adds.map((x) => x.kind))].join(', ')}) in ${Object.keys(detailEdges).length} groups, each meshed at its own voxel (settings.groupDetail)${adds.some((x) => x.mirror) ? `, ${adds.filter((x) => x.mirror).length} mirrored` : ''}`, ops: dl.length + 1 }); }
  if (groups.has('#solids')) { const l = groups.get('#solids'); ops.push(...l); steps.push({ what: `hard parts: ${l.length} solid${l.length === 1 ? '' : 's'} (${[...new Set(l.map((x) => x.kind))].join(', ')}), rigid on their bones`, ops: l.length }); }

  // final fit per part: its voxels vs its final shape alone (Jaccard)
  for (const p of parts) {
    if (p.detail) continue; // (fitted on its own finer grid: that number stands)
    const own = new Set(p.vox); let tp = 0, out = 0;
    const sp = prepFast(p.shape);
    const lo = sp.aabb[0].map((x, k) => Math.max(0, Math.floor((x - G.o[k]) / G.h - 0.5))), hi = sp.aabb[1].map((x, k) => Math.min([G.nx, G.ny, G.nz][k] - 1, Math.ceil((x - G.o[k]) / G.h - 0.5)));
    for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) { const v = vIndex(G, x, y, z); if (sp.inn(center(G, v))) { if (own.has(v)) tp++; else if (!occ[v]) out++; } }
    p.fit = tp / (p.vox.length + out);
  }
  // --- fidelity of the ops as Rig Forge replays them
  const st = replay(ops).state;
  const fid = fidelity(G, occAll, st, nAll, plates.map((x) => x.inside));
  if (process.env.RF_DC_DEBUG) { const qq = iou(coverage()); for (const sh of st.shapes) { if (sh.mode === 'paint') continue; const op = ops.find((x) => x.op === 'add_shape' && x.id === sh.id); const k = ['center', 'from', 'to', 'radii', 'radius', 'rotation', 'front']; const d = k.filter((q) => op && JSON.stringify(op[q]) !== JSON.stringify(sh[q])); if (!op || d.length) console.error(`  replay changed ${sh.id}: ${d.map((q) => q + ' ' + JSON.stringify(op?.[q]) + ' -> ' + JSON.stringify(sh[q])).join('; ')}${op ? '' : ' (no op)'}`); }
    console.error(`pipeline shapes IoU ${r3(qq.iou)} (parts ${parts.length}) vs replayed ops ${fid.summary.iou} (shapes ${st.shapes.filter((x) => x.mode !== 'paint').length}, solids ${st.solids.length})`); }
  if (o.surface !== false) {
    const sd = surfaceDistance(G, M.tris, fid.inside, fid.cov, { occ: occAll });
    const r5 = (x) => Math.round(x * 1e5) / 1e5;
    if (sd) fid.summary.surface = { mean: r5(sd.mean), p95: r5(sd.p95), max: r5(sd.max), meshToOps: { mean: r5(sd.meshToOps.mean), p95: r5(sd.meshToOps.p95) }, opsToMesh: { mean: r5(sd.opsToMesh.mean), p95: r5(sd.opsToMesh.p95) }, far: r3(sd.far), reach: r5(sd.reach), ofSize: r4(sd.mean / diag), hidden: r3(sd.hidden) };
    tick('surface distance');
  }
  const report = {
    file: path.basename(file), format: M.format, triangles: nTris, meshes: M.meshes.length, shells: sh.n, openShells,
    normalised: { notes, scale: r4(N.scale), up: N.up, size: N.bbox.ext.map(r3) },
    ...(sym ? { symmetry: sym } : {}),
    voxels: { res: o.res, size: r4(G.h), inside: nAll }, plates: plates.length, ...(plates[0]?.p.board ? { boards: true } : {}),
    rig: rigMode, bones: bones.length,
    parts: byVol.map((p) => ({ name: p.name, kind: p.solid ? `solid ${p.kind}` : p.kind, fit: r3(p.fit), size: p.size.map(r3), at: p.center.map(r3), color: p.color, bone: boneOfPart.get(p), ...(p.residue ? { found: 'residue' } : {}), ...(p.pair ? { mirror: p.pair.name } : {}), alternatives: p.alternatives })),
    carves: subs.length,
    history: history.map((x) => ({ ...x, iou: r3(x.iou), miss: r3(x.miss), extra: r3(x.extra) })),
    fidelity: fid.summary, steps, ms: Date.now() - t0,
    ...(o.target ? { target: { want: o.target, got: fid.summary.iou, reached: fid.summary.iou >= o.target - 0.005 } } : {}),
    ...(o.budget ? { budget: { want: o.budget, got: opsCount() } } : {}),
    ...(opts.detail ? { detail: opts.detail } : {}),
  };
  return { ops, report, grid: G, occ: occAll, cov: fid.cov, mixed: plates.length > 0 && nOcc > nAll * 0.3 };
}

// IoU of the replayed state's flesh fields + solids against the source voxels
export function fidelity(G, occ, state, nOcc, insideFns = []) {
  const groups = new Map();
  for (const s of state.shapes || []) { if (s.mode === 'paint') continue; const g = s.group || 'body'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(prepShape(JSON.parse(JSON.stringify(s)))); }
  const fields = [...groups.values()].map((l) => makeField(l));
  const solids = (state.solids || []).filter((s) => s.csg?.prim && s.csg.prim.kind !== 'extrude').map((s) => { const prim = s.csg.prim; try { return prepShape(JSON.parse(JSON.stringify({ ...prim, kind: prim.kind }))); } catch { return null; } }).filter(Boolean);
  const cov = new Uint8Array(G.N);
  const inAt = (p) => { for (const f of fields) if (f(p) <= 0) return true; for (const s of solids) if (s.f(p) <= 0) return true; for (const f of insideFns) if (f(p)) return true; return false; };
  let i = 0, u = 0, miss = 0, extra = 0;
  for (let v = 0; v < G.N; v++) {
    const p = center(G, v);
    const inside = inAt(p);
    if (inside) cov[v] = 1;
    if (occ[v] && inside) i++; if (occ[v] || inside) u++; if (occ[v] && !inside) miss++; if (!occ[v] && inside) extra++;
  }
  return { cov, inside: inAt, summary: { iou: r3(i / u), missing: r3(miss / nOcc), extra: r3(extra / nOcc) } };
}

// Surface distance between the mesh and the rebuild, both ways, in metres (what the eye sees; voxel IoU cannot see a
// ridge under a voxel high). Rebuild surface points: every voxel face whose two sides differ, bisected to 1/64 voxel
// along the edge; their distance to the mesh is exact (BVH closest point). Mesh points: area-weighted samples, each
// measured to the rebuild along its normal (bisected sign change) or to the nearest rebuild point, whichever is closer.
export function surfaceDistance(G, tris, inside, cov, { samples = 8000, seed = 7, occ = null } = {}) {
  let rnd = seed >>> 0; const rand = () => { rnd = (rnd + 0x6d2b79f5) >>> 0; let x = rnd; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const bis = (a, b, ina) => { let lo = a, hi = b; for (let k = 0; k < 6; k++) { const m = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; if (inside(m) === ina) lo = m; else hi = m; } return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; };
  // rebuild surface points, hashed by voxel
  const pts = [], cell = new Map();
  for (let v = 0; v < G.N; v++) {
    const x = v % G.nx, y = Math.floor(v / G.nx) % G.ny, z = Math.floor(v / (G.nx * G.ny));
    for (const [w, ok] of [[v + 1, x + 1 < G.nx], [v + G.nx, y + 1 < G.ny], [v + G.nx * G.ny, z + 1 < G.nz]]) {
      if (!ok || cov[v] === cov[w]) continue;
      const p = bis(center(G, v), center(G, w), cov[v] === 1);
      pts.push(p);
      const k = voxelOf(G, p); if (k >= 0) { if (!cell.has(k)) cell.set(k, []); cell.get(k).push(p); }
    }
  }
  if (!pts.length) return null;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(tris instanceof Float32Array ? tris : Float32Array.from(tris), 3));
  const bvh = new MeshBVH(geo), tgt = { point: new THREE.Vector3(), distance: 0 }, q = new THREE.Vector3();
  const opsToMesh = [];
  const step = Math.max(1, Math.floor(pts.length / samples));
  for (let i = 0; i < pts.length; i += step) { q.set(pts[i][0], pts[i][1], pts[i][2]); bvh.closestPointToPoint(q, tgt); opsToMesh.push(tgt.distance); }
  // mesh samples
  const nT = tris.length / 9, cdf = new Float64Array(nT); let tot = 0;
  for (let i = 0; i < nT; i++) { const o = i * 9, ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2], vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2]; tot += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; cdf[i] = tot; }
  const R = G.h * 10, meshToOps = [];
  const nearest = (p) => {
    const c = [0, 1, 2].map((k) => Math.floor((p[k] - G.o[k]) / G.h));
    let best = Infinity;
    for (let r = 0; r <= 10; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const X = c[0] + dx, Y = c[1] + dy, Z = c[2] + dz; if (X < 0 || Y < 0 || Z < 0 || X >= G.nx || Y >= G.ny || Z >= G.nz) continue;
        const l = cell.get(vIndex(G, X, Y, Z)); if (!l) continue;
        for (const s of l) { const d = Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]); if (d < best) best = d; }
      }
      if (best <= (r - 1) * G.h) break; // nothing in a further ring can be closer
    }
    return best;
  };
  // a mesh point buried in the solid (its voxel and all 26 neighbours inside: seats in a car, inner faces) is hidden,
  // not a surface the rebuild should follow: skipped and counted
  const buried = (p) => { if (!occ) return false; const v = voxelOf(G, p); if (v < 0 || !occ[v]) return false; let all = true; neighbours(G, v, (w) => { if (!occ[w]) all = false; }); return all; };
  let hidden = 0;
  for (let k = 0, tries = 0; k < samples && tries < samples * 4; tries++) {
    const r = rand() * tot; let lo = 0, hi = nT - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; }
    const o = lo * 9; let a = rand(), b = rand(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const P = [0, 1, 2].map((e) => tris[o + e] + a * (tris[o + 3 + e] - tris[o + e]) + b * (tris[o + 6 + e] - tris[o + e]));
    const u = [0, 1, 2].map((e) => tris[o + 3 + e] - tris[o + e]), w = [0, 1, 2].map((e) => tris[o + 6 + e] - tris[o + e]);
    const n = norm3(cross3(u, w));
    if (buried(P)) { hidden++; continue; }
    k++;
    const s0 = inside(P); let dn = Infinity;
    for (const sg of [1, -1]) {
      let prev = P;
      for (let t = G.h / 2; t <= R; t += G.h / 2) {
        const Q = [P[0] + n[0] * t * sg, P[1] + n[1] * t * sg, P[2] + n[2] * t * sg];
        if (inside(Q) !== s0) { const X = bis(prev, Q, s0); dn = Math.min(dn, Math.hypot(X[0] - P[0], X[1] - P[1], X[2] - P[2])); break; }
        prev = Q; if (t >= dn) break;
      }
    }
    meshToOps.push(Math.min(dn, nearest(P)));
  }
  const stat = (a) => { const s = Float64Array.from(a.filter(Number.isFinite)).sort(); const far = a.length - s.length; return { mean: s.reduce((x, y) => x + y, 0) / Math.max(1, s.length), p95: s[Math.floor(s.length * 0.95)] ?? 0, max: s[s.length - 1] ?? 0, far: far / Math.max(1, a.length) }; };
  const A = stat(meshToOps), B = stat(opsToMesh);
  return { meshToOps: A, opsToMesh: B, mean: (A.mean + B.mean) / 2, p95: Math.max(A.p95, B.p95), max: Math.max(A.max, B.max), far: A.far, reach: R, hidden: hidden / Math.max(1, hidden + meshToOps.length) };
}

// silhouettes of the source (occ) and the rebuild (cov) from the front, the right side and the top:
// grey = both, red = only the source (missing), blue = only the rebuild (extra). -> PNG bytes
export async function diffImage(G, occ, cov, px = 240) {
  const views = [
    { w: G.nx, h: G.ny, at: (a, b) => [a, G.ny - 1 - b], depth: G.nz, ray: (a, b, d) => vIndex(G, a, b, d) }, // front: x right, y up
    { w: G.nz, h: G.ny, at: (a, b) => [a, G.ny - 1 - b], depth: G.nx, ray: (a, b, d) => vIndex(G, d, b, G.nz - 1 - a) }, // right side
    { w: G.nx, h: G.nz, at: (a, b) => [a, b], depth: G.ny, ray: (a, b, d) => vIndex(G, a, d, b) }, // top: front at the bottom
  ];
  const k = Math.max(1, Math.floor(px / Math.max(G.nx, G.ny, G.nz))), pad = 6;
  const W = views.reduce((s, v) => s + v.w * k + pad, pad), Hh = Math.max(...views.map((v) => v.h * k)) + pad * 2;
  const img = Buffer.alloc(W * Hh * 3, 255);
  let x0 = pad;
  for (const V of views) {
    for (let a = 0; a < V.w; a++) for (let b = 0; b < V.h; b++) {
      let s = false, r = false, sd = -1;
      for (let d = 0; d < V.depth; d++) { const v = V.ray(a, b, d); if (occ[v]) { s = true; if (sd < 0) sd = d; } if (cov[v]) r = true; }
      if (!s && !r) continue;
      const shade = sd >= 0 ? 1 - 0.45 * (sd / V.depth) : 1;
      const c = s && r ? [190 * shade, 190 * shade, 190 * shade] : s ? [220, 60, 50] : [60, 110, 230];
      const [ix, iy] = V.at(a, b);
      for (let dx = 0; dx < k; dx++) for (let dy = 0; dy < k; dy++) { const o = ((pad + iy * k + dy) * W + x0 + ix * k + dx) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; }
    }
    x0 += V.w * k + pad;
  }
  const sharp = (await import('sharp')).default;
  return sharp(img, { raw: { width: W, height: Hh, channels: 3 } }).png().toBuffer();
}

// A readable account: what was found and the steps that rebuild it.
export function describe(report) {
  const R = report, L = [];
  L.push(`${R.file}: ${R.triangles.toLocaleString()} triangles in ${R.meshes} mesh${R.meshes === 1 ? '' : 'es'}, ${R.shells} shell${R.shells === 1 ? '' : 's'}${R.openShells ? ` (${R.openShells} open sheet${R.openShells === 1 ? '' : 's'})` : ''}.`);
  for (const n of R.normalised.notes) L.push(`  ${n}`);
  L.push(`  size ${R.normalised.size.join(' x ')} m (x wide, y tall, z deep); voxels of ${r3(R.voxels.size * 100)} cm`);
  if (R.symmetry) L.push(R.symmetry.used ? `  left/right symmetric (mirror IoU ${R.symmetry.iou}): fitted to both halves at once, every side part mirrored, centre parts their own mirror image (symmetry false to turn off)` : R.symmetry.off ? `  mirror IoU ${R.symmetry.iou}: symmetry turned off` : `  mirror IoU ${R.symmetry.iou}: not symmetric enough to enforce it (symmetry true forces it)`);
  L.push(`Parts (${R.parts.length}), biggest first:`);
  for (const p of R.parts) L.push(`  ${p.name.padEnd(14)} ${p.kind.padEnd(16)} ${p.size.map((x) => x.toFixed(3)).join(' x ')} m  at [${p.at.map((x) => x.toFixed(2)).join(', ')}]  ${p.color}  fit ${p.fit.toFixed(2)}  bone ${p.bone}${p.mirror ? `  (mirrors ${p.mirror})` : ''}${p.found ? '  (found in the residue)' : ''}`);
  L.push(`Steps:`);
  R.steps.forEach((s, i) => L.push(`  ${i + 1}. ${s.what}  [${s.ops} op${s.ops === 1 ? '' : 's'}]`));
  L.push(`Fidelity (voxel IoU of the ops vs the mesh): ${R.fidelity.iou} - missing ${Math.round(R.fidelity.missing * 100)}%, extra ${Math.round(R.fidelity.extra * 100)}%`);
  if (R.target) L.push(R.target.reached ? `  target ${R.target.want}: reached` : `  target ${R.target.want} not reached (${R.target.got}): what is left is thinner than the voxels or wants more shapes - raise res or maxShapes`);
  if (R.budget) L.push(`  budget: ${R.budget.got} shape ops (at most ${R.budget.want}; colour patches not counted)`);
  const sf = R.fidelity.surface;
  if (sf) {
    const u = (m) => (m < 0.1 ? `${(m * 1000).toFixed(m < 0.01 ? 2 : 1)} mm` : `${(m * 100).toFixed(1)} cm`);
    L.push(`Surface distance: mean ${u(sf.mean)}, 95% within ${u(sf.p95)}, worst ${u(sf.max)} (mean ${(sf.ofSize * 100).toFixed(2)}% of the model's size; mesh to ops ${u(sf.meshToOps.mean)}, ops to mesh ${u(sf.opsToMesh.mean)})${sf.far > 0.001 ? `; ${(sf.far * 100).toFixed(1)}% of the mesh is over ${u(sf.reach)} from any shape (lost detail)` : ''}${sf.hidden > 0.01 ? `; ${Math.round(sf.hidden * 100)}% of the mesh is buried inside the solid (interior faces) and not measured` : ''}`);
  }
  L.push(`  progress: ${R.history.map((h) => `${h.step} ${h.iou}`).join(' -> ')}`);
  return L.join('\n');
}

// Deconstruct a file into a saved doc: <models>/<name>.rig.json (its ops + a `deconstructed` record of the source and
// the fit), <HOME>/out/<name>.deconstruct.png (silhouette diff) and .deconstruct.txt (the account). Refuses to replace
// an existing doc unless replace:true.
export async function deconstructDoc(file, { name, replace = false, dry = false, ...opts } = {}) {
  const { MODELS, HOME } = await import('./paths.js');
  name = name || cleanName(path.basename(file)) || 'deconstructed';
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error(`doc name '${name}': letters, digits, _ . - only`);
  const docFile = path.join(MODELS, `${name}.rig.json`);
  if (!dry && !replace && fs.existsSync(docFile)) throw new Error(`a doc '${name}' already exists: pass another name, or replace:true`);
  const r = await deconstruct(file, opts);
  const text = describe(r.report);
  const outDir = path.join(HOME, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const diffPath = path.join(outDir, `${name}.deconstruct.png`);
  fs.writeFileSync(diffPath, await diffImage(r.grid, r.occ, r.cov));
  fs.writeFileSync(path.join(outDir, `${name}.deconstruct.txt`), text + '\n');
  if (!dry) {
    fs.mkdirSync(MODELS, { recursive: true });
    const { parts, history, ...brief } = r.report;
    fs.writeFileSync(docFile, JSON.stringify({ format: 'rig-forge/1', name, deconstructed: { source: path.resolve(file), at: new Date().toISOString(), options: opts, ...brief }, ops: r.ops }, null, 1));
  }
  return { name, doc: dry ? null : docFile, diff: diffPath, ops: r.ops, report: r.report, text };
}
