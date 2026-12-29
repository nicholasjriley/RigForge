// How the GLB carries its rig (settings.rig) and which clips go in it (settings.skipClips), applied to the glTF
// document at the end of exportGLB, before it is written (so the physics and MSFT_lod patches still find their nodes).
//
//   skinned (default)  one skin: every vertex carries JOINTS_0 + WEIGHTS_0 and the engine skins it every frame
//   rigid              a mesh whose every vertex rides ONE bone at full weight (solids, buildings, props, kit parts)
//                      moves into that bone's frame and becomes a plain child of the bone node: no skinning, each part
//                      culled on its own, easy to instance; the bone nodes keep their animation channels, so every clip
//                      plays the same. Meshes that blend between bones (smooth flesh) stay skinned.
//   static             the bind pose baked into the vertices: no skin, no bones, no clips, no blend shapes. A model that
//                      only takes up space (set dressing, a far LOD, a collision stand-in). Sockets and colliders keep
//                      their place as plain nodes.
//   skipClips          clips left out of the file by name (e.g. a building's 'collapse': a game runs core/destruct.js
//                      from the .chunks.json sidecar instead). Names that match nothing are reported.
// (A mesh node of a skin is a sibling of the bone tree: under the doc's holder or the scene, never under a bone.)

const mulPoint = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const mulDir = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function mul4(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
// inverse-transpose of the 3x3 part, column-major 4x4 (normals through a scaled matrix)
function normalM(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-12;
  // inverse rows -> transpose = columns
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, 0, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, 0, C / det, -(a * h - b * g) / det, (a * e - b * d) / det, 0, 0, 0, 0, 1];
}
const decompose = (m) => {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz];
  const tr = r[0] + r[4] + r[8];
  let q;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(r[5] - r[7]) / S, (r[6] - r[2]) / S, (r[1] - r[3]) / S, 0.25 * S]; }
  else if (r[0] > r[4] && r[0] > r[8]) { const S = Math.sqrt(1 + r[0] - r[4] - r[8]) * 2; q = [0.25 * S, (r[3] + r[1]) / S, (r[6] + r[2]) / S, (r[5] - r[7]) / S]; }
  else if (r[4] > r[8]) { const S = Math.sqrt(1 + r[4] - r[0] - r[8]) * 2; q = [(r[3] + r[1]) / S, 0.25 * S, (r[7] + r[5]) / S, (r[6] - r[2]) / S]; }
  else { const S = Math.sqrt(1 + r[8] - r[0] - r[4]) * 2; q = [(r[6] + r[2]) / S, (r[7] + r[5]) / S, 0.25 * S, (r[1] - r[3]) / S]; }
  return { t: [m[12], m[13], m[14]], r: q, s: [sx, sy, sz] };
};
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export const RIG_MODES = ['skinned', 'rigid', 'static'];

// doc: a gltf-transform Document; acc(type, array): makes an accessor in the doc's buffer. Returns a report.
export function applyRigMode(doc, { rig = 'skinned', skipClips = [], acc }) {
  const root = doc.getRoot(), out = { rig };
  // ---- clips left out
  if (skipClips?.length) {
    const want = new Set(skipClips), dropped = [];
    for (const a of root.listAnimations()) if (want.has(a.getName())) { dropped.push(a.getName()); disposeAnim(a); }
    out.skippedClips = dropped;
    const missing = [...want].filter((n) => !dropped.includes(n));
    if (missing.length) out.unknownClips = missing;
  }
  if (rig === 'skinned') return out;

  // a fresh accessor holding f(element) for every element of src, made once per (source, key): per-material
  // primitives of one part share their vertex accessors
  const memo = new Map();
  const remap = (src, key, f) => {
    let m = memo.get(src); if (!m) memo.set(src, (m = new Map()));
    if (m.has(key)) return m.get(key);
    const n = src.getCount(), size = src.getElementSize(), arr = new Float32Array(n * size), e = new Array(size);
    for (let i = 0; i < n; i++) { src.getElement(i, e); const r = f(e, i); for (let k = 0; k < size; k++) arr[i * size + k] = r[k] ?? e[k]; }
    const made = acc(src.getType(), arr);
    m.set(key, made);
    return made;
  };
  const skinNodes = root.listNodes().filter((n) => n.getSkin() && n.getMesh());
  const jointMats = new Map(); // skin -> [joint world * inverse bind] at the bind pose
  for (const skin of root.listSkins()) {
    const ibm = skin.getInverseBindMatrices()?.getArray();
    jointMats.set(skin, skin.listJoints().map((j, k) => mul4(j.getWorldMatrix(), ibm ? Array.from(ibm.slice(k * 16, k * 16 + 16)) : IDENT)));
  }

  if (rig === 'rigid') {
    let rigid = 0, kept = 0;
    for (const node of skinNodes) {
      const skin = node.getSkin(), joints = skin.listJoints();
      let joint = null, ok = true;
      for (const prim of node.getMesh().listPrimitives()) {
        const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
        if (!J || !W || prim.getAttribute('JOINTS_1')) { ok = false; break; }
        const jv = [0, 0, 0, 0], wv = [0, 0, 0, 0];
        for (let i = 0, n = J.getCount(); i < n; i++) {
          J.getElement(i, jv); W.getElement(i, wv);
          let b = 0; for (let k = 1; k < 4; k++) if (wv[k] > wv[b]) b = k;
          if (wv[b] < 0.999 || (joint !== null && joint !== jv[b])) { ok = false; break; }
          joint = jv[b];
        }
        if (!ok) break;
      }
      if (!ok || joint === null) { kept++; continue; }
      // into the bone's frame: (bone world)^-1 * (where the skin puts it at bind) = inverse bind (the bone sits at its
      // bind pose in the file, so its world * inverse bind is the identity)
      const ibm = skin.getInverseBindMatrices()?.getArray();
      const M = ibm ? Array.from(ibm.slice(joint * 16, joint * 16 + 16)) : IDENT, N = normalM(M);
      for (const prim of node.getMesh().listPrimitives()) bake(prim, `j${joint}`, M, N, remap, true);
      node.setSkin(null);
      const parent = node.getParentNode();
      if (parent) parent.removeChild(node);
      for (const sc of root.listScenes()) if (sc.listChildren().includes(node)) sc.removeChild(node);
      node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
      joints[joint].addChild(node);
      rigid++;
    }
    for (const skin of root.listSkins()) if (!root.listNodes().some((n) => n.getSkin() === skin)) skin.dispose();
    Object.assign(out, { rigidMeshes: rigid, skinnedMeshes: kept });
    return out;
  }

  if (rig !== 'static') throw new Error(`settings.rig: ${RIG_MODES.join(' | ')}, not '${rig}'`);
  // ---- static: every skinned vertex where the skin puts it at bind (weights blended like a GPU would), skins gone
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  for (const node of skinNodes) {
    const mats = jointMats.get(node.getSkin()), nodeW = node.getWorldMatrix();
    const holderInv = invert(nodeW); // the mesh node stays where it is; skinning ignores its own transform
    // a part wholly on bones scaled to nothing at rest (a hidden effect) is not in a static model
    for (const prim of node.getMesh().listPrimitives()) {
      const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), jv = [0, 0, 0, 0], wv = [0, 0, 0, 0];
      let seen = false;
      for (let i = 0, n = J.getCount(); i < n && !seen; i++) { J.getElement(i, jv); W.getElement(i, wv); seen = wv.some((w, k) => w > 0 && mats[jv[k]] && Math.abs(mats[jv[k]][0]) + Math.abs(mats[jv[k]][5]) + Math.abs(mats[jv[k]][10]) > 1e-9); }
      if (!seen) prim.dispose();
    }
    if (!node.getMesh().listPrimitives().length) { node.getMesh().dispose(); node.dispose(); continue; }
    for (const prim of node.getMesh().listPrimitives()) {
      const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
      const jv = [0, 0, 0, 0], wv = [0, 0, 0, 0];
      const blend = (i) => {
        J.getElement(i, jv); W.getElement(i, wv);
        const m = new Array(16).fill(0); let s = 0;
        for (let k = 0; k < 4; k++) if (wv[k] > 0) { const jm = mats[jv[k]] || IDENT; for (let c = 0; c < 16; c++) m[c] += jm[c] * wv[k]; s += wv[k]; }
        if (s <= 0) return IDENT;
        for (let c = 0; c < 16; c++) m[c] /= s;
        return mul4(holderInv, m);
      };
      const key = `s${node.getName()}`;
      prim.setAttribute('POSITION', remap(prim.getAttribute('POSITION'), key, ([x, y, z], i) => mulPoint(blend(i), x, y, z)));
      for (const sem of ['NORMAL', 'TANGENT']) {
        const a = prim.getAttribute(sem);
        if (a) prim.setAttribute(sem, remap(a, key, (e, i) => { const n = unit(mulDir(normalM(blend(i)), e[0], e[1], e[2])); return sem === 'TANGENT' ? [...n, e[3]] : n; }));
      }
      for (const t of prim.listTargets()) t.dispose();
      prim.setAttribute('JOINTS_0', null).setAttribute('WEIGHTS_0', null);
    }
    node.getMesh().setWeights([]);
    node.setSkin(null);
  }
  for (const skin of root.listSkins()) skin.dispose();
  // no clips
  const clips = root.listAnimations().map((a) => a.getName());
  for (const a of root.listAnimations()) disposeAnim(a);
  // the bones go; anything else that hung on one (a socket, a collider) moves to the scene at its bind-pose place.
  // A mesh hanging on a bone (none in a skinned export) is baked into the scene the same way.
  const scene = root.listScenes()[0];
  let moved = 0;
  for (const j of joints) for (const c of j.listChildren()) {
    if (joints.has(c)) continue;
    const W = c.getWorldMatrix();
    j.removeChild(c);
    if (c.getMesh()) { const N = normalM(W); for (const prim of c.getMesh().listPrimitives()) bake(prim, `n${c.getName()}`, W, N, remap, false); c.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]); }
    else { const d = decompose(W); c.setTranslation(d.t).setRotation(d.r).setScale(d.s); }
    scene.addChild(c);
    moved++;
  }
  for (const j of joints) j.dispose();
  Object.assign(out, { droppedClips: clips, droppedBones: joints.size, movedNodes: moved });
  return out;
}

function disposeAnim(a) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
// one primitive through M (positions), N (normals), morph deltas through M's 3x3; drop the skin attributes
function bake(prim, key, M, N, remap, dropSkin) {
  prim.setAttribute('POSITION', remap(prim.getAttribute('POSITION'), key + 'p', ([x, y, z]) => mulPoint(M, x, y, z)));
  for (const sem of ['NORMAL', 'TANGENT']) {
    const a = prim.getAttribute(sem);
    if (a) prim.setAttribute(sem, remap(a, key + 'n', (e) => { const n = unit(mulDir(N, e[0], e[1], e[2])); return sem === 'TANGENT' ? [...n, e[3]] : n; }));
  }
  for (const t of prim.listTargets()) for (const sem of ['POSITION', 'NORMAL']) { const a = t.getAttribute(sem); if (a) t.setAttribute(sem, remap(a, key + 'd' + sem, ([x, y, z]) => mulDir(M, x, y, z))); }
  if (dropSkin) prim.setAttribute('JOINTS_0', null).setAttribute('WEIGHTS_0', null);
}
function invert(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-12, k = 1 / det;
  const r = [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
  const t = [m[12], m[13], m[14]];
  return [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]), 1];
}

// ---- crowd export: settings.single / settings.tint (export_glb {single, tint}), Dec 2026 ---------------------------------
// What the crowd agents' pack script did to every crowd agent after export, now done here:
//   single  every skinned part reachable from the scene (no blend shapes) joined into ONE mesh on one node: a 'base'
//           primitive (everything lit by its vertex colours) and a 'glow' one (emissive parts: lamps, eyes), so an agent
//           is one or two draw calls (25 for the flow person before). A material with textures (a baked model) stays as
//           it is: its triangles are a 'baked' primitive of their own. See-through parts (add_material opacity) are one
//           primitive per opacity ('clear_20', 'clear_80_glow'), written after the solid ones: joined with the rest they
//           all took one opacity, or came out solid. Parts with blend shapes stay their own meshes.
//   tint    a _TINT vertex attribute (SCALAR float): 0 = keep the colour, 1-4 = a recolourable channel, mapped from the
//           material each triangle was made with, so a crowd shader varies colours per instance.
// Works on the finished document (after rig modes, before writing), so vertex packing (settings.vertices) is kept.
// under: walk only this node's subtree (embed 'nodes' keeps its LOD levels as scene siblings of the LOD0 holder)
// apart: part names whose triangles keep a primitive per part and material, with both names on it (a 'real' person:
//   web/people.js draws skin, hair and each garment by them)
export function applyCrowd(doc, { single = false, tint = null, name = 'model', acc, under = null, apart = null }) {
  const root = doc.getRoot(), out = {};
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const nodes = [];
  const walk = (n) => { if (n.getMesh()) nodes.push(n); for (const c of n.listChildren()) walk(c); };
  if (under) walk(under); else for (const c of scene.listChildren()) walk(c);
  const T = tint || {}, used = new Set();
  const chan = (mat) => {
    const nm = mat?.getName() || '';
    const k = nm in T ? nm : nm.replace(/_\d+$/, '') in T ? nm.replace(/_\d+$/, '') : null;
    if (k == null) return 0;
    used.add(k);
    return T[k];
  };
  // per-vertex tint of one mesh: each vertex takes the channel of the material of a triangle that uses it
  const meshTint = (mesh, nv) => {
    const t = new Float32Array(nv);
    for (const p of mesh.listPrimitives()) { const c = chan(p.getMaterial()), ix = p.getIndices()?.getArray(); if (!c) continue; if (ix) for (const i of ix) t[i] = c; else t.fill(c); }
    return t;
  };
  if (!single) {
    if (tint) for (const n of nodes) {
      const mesh = n.getMesh(), pos = mesh.listPrimitives()[0]?.getAttribute('POSITION');
      if (!pos) continue;
      const a = acc('SCALAR', meshTint(mesh, pos.getCount()));
      for (const p of mesh.listPrimitives()) if (p.getAttribute('POSITION') === pos) p.setAttribute('_TINT', a);
    }
    if (tint) { out.tint = T; const unused = Object.keys(T).filter((k) => !used.has(k)); if (unused.length) out.unusedTint = unused; }
    return out;
  }
  const skinned = nodes.filter((n) => n.getSkin() && !n.getMesh().listPrimitives().some((p) => p.listTargets().length));
  const kept = nodes.filter((n) => !skinned.includes(n)).map((n) => n.getName());
  if (!skinned.length) return { single: false, note: 'single: no skinned parts to join (a rigid or static file has none)' };
  const skin = skinned[0].getSkin();
  if (skinned.some((n) => n.getSkin() !== skin)) throw new Error('single: the parts use more than one skin');
  const glowOf = (m) => !!m && m.getEmissiveFactor().some((v) => v > 0.05);
  // a material with textures (settings.textures 'bake', a texture atlas) holds the look itself: its triangles stay together
  // under that same material (class 'baked'), or the joined mesh would come out white
  const textured = (m) => !!m && !!(m.getBaseColorTexture() || m.getEmissiveTexture() || m.getMetallicRoughnessTexture() || m.getNormalTexture() || m.getOcclusionTexture());
  // (one material holds one opacity: every see-through opacity, and alpha mode, is a class of its own)
  const clearOf = (m) => (!m || m.getAlphaMode() === 'OPAQUE' ? null : `${m.getAlphaMode() === 'MASK' ? 'cut' : 'clear'}_${+(m.getAlpha() * 100).toFixed(1)}`.replace('.', '_'));
  const baked = [], classOf = (m) => { if (!textured(m)) { const c = clearOf(m); return c ? `${c}${glowOf(m) ? '_glow' : ''}` : glowOf(m) ? 'glow' : 'base'; } if (!baked.includes(m)) baked.push(m); const i = baked.indexOf(m); return i ? `baked_${i + 1}` : 'baked'; };
  // which attributes every primitive of a class has (one missing anywhere is left out of the joined mesh, e.g. NORMAL dropped from
  // flat parts by vertices:'flat' while smooth parts keep it)
  const prims = skinned.flatMap((n) => n.getMesh().listPrimitives().map((p) => ({ n, p })));
  const semsOf = (list) => ['POSITION', 'NORMAL', 'COLOR_0', 'TEXCOORD_0', 'TANGENT', 'JOINTS_0', 'WEIGHTS_0', '_EDGE'].filter((s) => list.every((p) => p.getAttribute(s)));
  if (prims.some(({ p }) => p.getAttribute('NORMAL')) && !prims.every(({ p }) => p.getAttribute('NORMAL'))) throw new Error("single: some parts carry normals and some don't (settings.vertices 'flat' drops them from flat-shaded parts only): use vertices 'weld' or 'keep' with single, or make every part faceted");
  // group by class; a mesh's vertex block is copied once per class it has triangles in
  const cls = { base: { blocks: new Map(), idx: [], tris: 0, mats: new Map() }, glow: { blocks: new Map(), idx: [], tris: 0, mats: new Map() } };
  for (const { n, p } of prims) {
    const own = apart?.has(p.getExtras().part) ? p.getExtras().part : null;
    const k = own ? `${own}_${p.getMaterial()?.getName() || 'plain'}` : classOf(p.getMaterial()), C = (cls[k] ??= { blocks: new Map(), idx: [], tris: 0, mats: new Map(), keep: p.getMaterial(), own }), pos = p.getAttribute('POSITION');
    let blk = C.blocks.get(pos);
    if (!blk) { blk = { p, mesh: n.getMesh(), base: [...C.blocks.values()].reduce((a, b) => a + b.count, 0), count: pos.getCount() }; C.blocks.set(pos, blk); }
    const ix = p.getIndices()?.getArray() || Uint32Array.from({ length: blk.count }, (_, i) => i);
    for (const i of ix) C.idx.push(i + blk.base);
    C.tris += ix.length / 3;
    const m = p.getMaterial(); C.mats.set(m, (C.mats.get(m) || 0) + ix.length / 3);
  }
  const mesh = doc.createMesh(name), report = {}, partial = [], seeThrough = [], seen = (k) => /^(clear|cut)_/.test(k);
  for (const [k, C] of Object.entries(cls).sort(([a], [b]) => seen(a) - seen(b))) { // (see-through last: drawn over what is behind them)
    if (!C.idx.length) continue;
    const blocks = [...C.blocks.values()], nv = blocks.reduce((a, b) => a + b.count, 0);
    const prim = doc.createPrimitive();
    const sems = semsOf(blocks.map((b) => b.p));
    for (const s of ['TEXCOORD_0', 'TANGENT']) if (!sems.includes(s) && !partial.includes(s) && blocks.some((b) => b.p.getAttribute(s))) partial.push(s);
    for (const s of sems) {
      const a0 = blocks[0].p.getAttribute(s), size = a0.getElementSize(), Ctor = a0.getArray().constructor;
      const arr = new Ctor(nv * size);
      for (const b of blocks) arr.set(b.p.getAttribute(s).getArray(), b.base * size);
      const a = acc(a0.getType(), arr);
      if (a0.getNormalized()) a.setNormalized(true);
      prim.setAttribute(s, a);
    }
    if (tint) { const t = new Float32Array(nv); for (const b of blocks) t.set(meshTint(b.mesh, b.count), b.base); prim.setAttribute('_TINT', acc('SCALAR', t)); }
    prim.setIndices(acc('SCALAR', nv > 65535 ? Uint32Array.from(C.idx) : Uint16Array.from(C.idx)));
    // the look is in the vertex colours: one material per class, the factors of the one most of its triangles used
    const dom = [...C.mats.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const mat = C.keep || doc.createMaterial(`${name}_${k}`).setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(dom?.getMetallicFactor() ?? 0).setRoughnessFactor(dom?.getRoughnessFactor() ?? 0.8);
    if (seen(k)) seeThrough.push({ primitive: k, opacity: +(C.keep || dom).getAlpha().toFixed(3), materials: [...C.mats.keys()].map((m) => m?.getName()).filter(Boolean), tris: C.tris });
    if (C.keep) { prim.setMaterial(mat).setExtras({ part: C.own || name, kind: 'single', class: k, materials: [mat.getName()].filter(Boolean) }); mesh.addPrimitive(prim); report[k] = C.tris; continue; }
    if (/(^|_)glow$/.test(k) && dom) mat.setEmissiveFactor(dom.getEmissiveFactor());
    if (dom && dom.getAlphaMode() !== 'OPAQUE') mat.setAlphaMode(dom.getAlphaMode()).setAlpha(dom.getAlpha());
    prim.setMaterial(mat).setExtras({ part: name, kind: 'single', class: k, materials: [...C.mats.keys()].map((m) => m?.getName()).filter(Boolean) });
    mesh.addPrimitive(prim);
    report[k] = C.tris;
  }
  const parent = skinned[0].getParentNode() || scene;
  const node = doc.createNode(`${name}_body`).setMesh(mesh).setSkin(skin);
  parent.addChild(node);
  const joined = skinned.map((n) => n.getName());
  // (a disposed mesh leaves its primitives behind holding the old vertex data: dispose them too, so prune drops it)
  for (const n of skinned) { const m = n.getMesh(); n.dispose(); if (m && !m.listParents().some((x) => x.propertyType === 'Node')) { for (const p of m.listPrimitives()) p.dispose(); m.dispose(); } }
  Object.assign(out, { single: true, parts: joined.length, primitives: Object.keys(report).length, tris: report, ...(seeThrough.length ? { seeThrough } : {}), ...(partial.length ? { dropped: partial } : {}), ...(kept.length ? { kept } : {}), ...(apart && Object.values(cls).some((C) => C.own) ? { look: "a 'real' person keeps one primitive per garment, hair and eyes, so that web/people.js can draw them. For one or two draw calls use style 'natural'" } : {}) });
  if (tint) { out.tint = T; const unused = Object.keys(T).filter((k) => !used.has(k)); if (unused.length) out.unusedTint = unused; }
  return out;
}
