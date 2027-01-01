// Skinned, animated GLB via glTF-Transform. Vertex colours (COLOR_0, linear), 4 influences, baked 30 fps clips.
import { Document, NodeIO, VertexLayout, Logger } from '@gltf-transform/core';
import { prune, join } from '@gltf-transform/functions';
import { clipFrames } from './springs.js';
import { clipSampler } from './anim.js';
import { fitColliders, patchPhysics } from './colliders.js';
import { resolveSockets } from './sockets.js';
import { makeLods, lodPlan, patchLods } from './lod.js';
import { projBake } from './projbake.js';
import { destructionData } from './destruct-ops.js';
import { loadTexture } from './textures.js';
import { computeTangents, bakeNormals, bumpFn } from './normals.js';
import { romFor } from './check.js';
import { add, scale as times3, sub, quatMul, quatInv, quatRotate } from './math.js';
import { unwrapAtlas } from './uv.js';
import { slimPart, VERTEX_MODES } from './slim.js';
import { applyRigMode, applyCrowd, RIG_MODES } from './rigmode.js';
import { scaleDocument, scaleFit, jpegTextures, TEXTURE_FORMATS } from './exportfinish.js';
import { bakeAO, bakeTextures, png as encodePng } from './bake.js';
import { warmPool } from './bakepool.js';
import { atlasKey, paintedBase, paintMeta } from './template.js';
import { paperAtlas } from './papercraft.js';
import { decodePng } from './textures.js';
import { KHRMaterialsSheen, KHRMaterialsEmissiveStrength, KHRMaterialsIridescence, KHRLightsPunctual } from '@gltf-transform/extensions';
import { furConfig, furFlow, furTint } from './fur.js';
import { finishConfig, grainDirs, wearEdges } from './finish.js';
import { featherConfig, featherSizes } from './feathers.js';
import { CH, HAIR, skinFields, skinTexel, growSeeds } from './skinmap.js';
import { featureOf } from './template.js';
import { visBones, patchVisibility } from './visibility.js';
import { layerGroups } from './layers.js';
import { heldAtRest } from './restclip.js';
import { personLook, softLook } from './people/index.js';
import { webPicture, noWebs, pleatWeight } from './membrane.js';
import { parseColor, resolvePoint } from './ops.js';
import { layInsides, phaseOf } from './insides.js';
import { trackedMaterials, prepTracked, addMaterialTracks, patchPointers } from './mattrack.js';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// ---- RF-189 baked AO per material (add_material ao) and settings.aoSplit (no AO between parts that move apart).
// Without either, exactly the old bake (one strength over every part).
export function bakeAOFor(state, bones, parts, table) {
  const S = state.settings?.ao ?? 1, perMat = table.some((m) => m.ao != null), split = !!state.settings?.aoSplit && bones.length > 1;
  if (!perMat && !split) return S > 0 ? bakeAO(parts, { strength: S }) : null;
  if (!(S > 0) && !table.some((m) => m.ao > 0)) return null;
  const raw = split ? splitAO(parts, vertexGroups(parts, moveGroups(state, bones))) : bakeAO(parts, { strength: 1 });
  return parts.map((p, pi) => {
    const r = raw[pi], out = new Float32Array(r.length), M = p.mats;
    for (let i = 0; i < r.length; i++) { const s = (M ? table[M[i]]?.ao : null) ?? S; out[i] = 1 - s * (1 - r[i]); }
    return out;
  });
}
// bone index -> its motion group: the nearest ancestor-or-self that moves against its parent (a root, a bone with a
// joint, or one whose pose relative to its parent changes in some clip). Bones in one group move as one rigid piece.
export function moveGroups(state, bones) {
  const idx = new Map(bones.map((b, i) => [b.name, i])), par = bones.map((b) => (b.parent && idx.has(b.parent) ? idx.get(b.parent) : -1));
  const moves = bones.map((b, i) => par[i] < 0 || !!b.joint);
  const off = (s) => !!s && Math.abs(s[0] - 1) + Math.abs(s[1] - 1) + Math.abs(s[2] - 1) > 1e-6;
  for (const clip of state.clips || []) {
    let fr; try { fr = clipFrames(bones, clip, { settings: state.settings }); } catch { continue; }
    for (const W of fr.worlds) bones.forEach((b, i) => {
      if (moves[i]) return;
      const w = W.get(b.name), pb = bones[par[i]], pw = W.get(pb.name);
      if (!w || !pw) return;
      const rel = quatMul(quatInv(pw.q), w.q), at = quatRotate(pw.q, sub(b.head, pb.head));
      if (Math.abs(Math.abs(rel[3]) - 1) > 1e-6 || Math.hypot(w.p[0] - pw.p[0] - at[0], w.p[1] - pw.p[1] - at[1], w.p[2] - pw.p[2] - at[2]) > 1e-5 || off(w.s) || off(pw.s)) moves[i] = true;
    });
  }
  return bones.map((_, i) => { let j = i; while (!moves[j] && par[j] >= 0) j = par[j]; return j; });
}
// per part, per vertex: the motion group of the bone that weighs most on it
function vertexGroups(parts, grp) {
  return parts.map((p) => {
    const n = p.positions.length / 3, G = new Int32Array(n);
    if (!p.joints || !p.weights) return G;
    for (let i = 0; i < n; i++) { let bj = p.joints[i * 4], bw = -1; for (let k = 0; k < 4; k++) if (p.weights[i * 4 + k] > bw) { bw = p.weights[i * 4 + k]; bj = p.joints[i * 4 + k]; } G[i] = grp[bj] ?? 0; }
    return G;
  });
}
// AO with each motion group casting rays only at its own triangles (a triangle belongs to its first vertex's group).
// A zero-area pair at the model's bounds keeps bakeAO's reach (15% of the model size) the same for every group.
function splitAO(parts, groupOf) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
  const bounds = { positions: Float32Array.from([...lo, ...lo, ...lo, ...hi, ...hi, ...hi]), normals: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2, 3, 4, 5]) };
  const out = parts.map((p) => new Float32Array(p.positions.length / 3).fill(1));
  const groups = new Set(); for (const G of groupOf) for (const g of G) groups.add(g);
  for (const g of groups) {
    const sub = [], back = [];
    parts.forEach((p, pi) => {
      const G = groupOf[pi], keep = new Int32Array(G.length).fill(-1), pos = [], nor = [], idx = [];
      const use = (v) => { if (keep[v] < 0) { keep[v] = pos.length / 3; pos.push(p.positions[v * 3], p.positions[v * 3 + 1], p.positions[v * 3 + 2]); nor.push(p.normals[v * 3], p.normals[v * 3 + 1], p.normals[v * 3 + 2]); } return keep[v]; };
      for (let t = 0; t < p.indices.length; t += 3) if (G[p.indices[t]] === g) idx.push(use(p.indices[t]), use(p.indices[t + 1]), use(p.indices[t + 2]));
      for (let v = 0; v < G.length; v++) if (G[v] === g) use(v);
      if (pos.length) { sub.push({ positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) }); back.push({ pi, keep }); }
    });
    if (!sub.length) continue;
    const r = bakeAO([...sub, bounds], { strength: 1 });
    back.forEach(({ pi, keep }, k) => { const G = groupOf[pi]; for (let v = 0; v < G.length; v++) if (G[v] === g) out[pi][v] = r[k][keep[v]]; });
  }
  return out;
}

// settings.textures: 'vertex' (COLOR_0 + one glTF material per surface material, as submeshes), 'uv' (the same plus a
// UV atlas in TEXCOORD_0), 'bake' (UV atlas + baked base colour / ORM / emissive textures, ONE material, no COLOR_0).
// opts.report (an object) is filled with what was written: mode, materials, atlas + bake stats, lods.
// LOD files (Forge.lodGlb) call this with a level's parts and: lods false (no nested levels), fit + socketParts from
// LOD0 (identical colliders and sockets in every file), textureSize scaled down.
// vertices (else settings.vertices): keep | weld | flat vertex packing (core/slim.js), for this file only.
// rig / skipClips (else settings.rig / settings.skipClips): how the file carries the rig and which clips it leaves out
// (core/rigmode.js): skinned (default), rigid (one-bone meshes as plain children of their bones), static (bind pose
// baked, no bones or clips).
// settings.groupTexels {name or pattern: times finer}: the parts it names carry it to the atlas (core/uv.js)
const finerParts = (parts, want) => { const L = Object.entries(want).map(([n, k]) => [new RegExp('^' + n.split('').map((c) => (c === '*' ? '.*' : c.replace(/[.+?^${}()|[\]\\/]/g, '\\$&'))).join('') + '$'), k]); return parts.map((p) => { const k = L.filter(([re]) => re.test(p.name) || (p.pieces || []).some((q) => re.test(q.name))).reduce((a, [, v]) => Math.max(a, v), 0); return k ? { ...p, texels: k } : p; }); };

export async function exportGLB(state, built, { name = 'model', fps = null, report = null, lods = true, fit: fitIn = null, socketParts = null, textureSize = null, textureDir = null, rig = null, skipClips = null, vertices = null, meta = null, textures = null, single = null, tint = null, scale = null, textureFormat = null, textureQuality = null } = {}) {
  const k = scale ?? 1, fmt = textureFormat || state.settings?.textureFormat || 'png', quality = textureQuality ?? state.settings?.textureQuality ?? 88;
  if (!(k > 0 && Number.isFinite(k))) throw new Error(`export scale: a number above 0, got ${JSON.stringify(scale)}`);
  if (!TEXTURE_FORMATS.includes(fmt)) throw new Error(`textureFormat: ${TEXTURE_FORMATS.join(' | ')}, not '${fmt}'`);
  if (!(quality >= 30 && quality <= 100)) throw new Error(`textureQuality: 30 to 100, got ${quality}`);
  if (k !== 1 && (state.destruction && Object.keys(state.destruction).length || state.buildings?.length)) throw new Error('export scale: this doc carries destruction or building data (chunks, blast origins, floors) in metres, which is not rescaled. Export at 1 and scale the scene node in the engine, or build it at the size you want');
  const rigMode = rig || state.settings?.rig || 'skinned', skip = skipClips || state.settings?.skipClips || [];
  // crowd export (core/rigmode.js applyCrowd): one skinned mesh per agent and a _TINT channel per material
  const crowdSingle = single ?? state.settings?.single ?? false, crowdTint = tint ?? state.settings?.tint ?? null;
  if (!RIG_MODES.includes(rigMode)) throw new Error(`rig: ${RIG_MODES.join(' | ')}, not '${rigMode}'`);
  if (vertices && !VERTEX_MODES.includes(vertices)) throw new Error(`vertices: ${VERTEX_MODES.join(' | ')}, not '${vertices}'`);
  const doc = new Document();
  doc.createBuffer();
  const buf = doc.getRoot().listBuffers()[0];
  const scene = doc.createScene(name);
  doc.getRoot().setDefaultScene(scene);
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buf);

  const { bones } = built;
  // settings.hideScale: a scale under it (a zero-scale hide) is written as it, so no node matrix is singular (0 = as keyed)
  const hideS = state.settings?.hideScale > 0 ? state.settings.hideScale : 0;
  const nodes = new Map();
  for (const b of bones) {
    const parent = b.parent ? bones.find((x) => x.name === b.parent) : null;
    const node = doc.createNode(b.name).setTranslation(parent ? sub(b.head, parent.head) : b.head);
    if (b.hideAtRest) node.setScale([hideS, hideS, hideS]); // effect parts: hidden until a clip that plays them scales them up
    nodes.set(b.name, node);
    if (parent) nodes.get(parent.name).addChild(node); else scene.addChild(node);
  }
  let skin = null;
  if (bones.length) {
    const ibm = new Float32Array(bones.length * 16);
    bones.forEach((b, i) => {
      ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.head[0], -b.head[1], -b.head[2], 1], i * 16);
    });
    skin = doc.createSkin('skin').setInverseBindMatrices(acc('MAT4', ibm));
    for (const b of bones) skin.addJoint(nodes.get(b.name));
    const root = bones.find((b) => !b.parent && !b.control) || bones.find((b) => !b.parent);
    if (root && bones.filter((b) => !b.parent).length === 1) skin.setSkeleton(nodes.get(root.name)); // control bones are extra roots
  }
  // ---- surfaces
  // textures: override settings.textures for this file ('vertex' = a preview of a baked doc with no bake)
  const mode = textures || state.settings?.textures || 'vertex', S = textureSize || state.settings?.textureSize || 1024;
  const info = { mode };
  if (mode === 'bake') warmPool(); // (the bake threads load while the atlas is made)
  // one glTF material per surface material actually used (vertex/uv modes; shared by every LOD level)
  const table = built.materials || [], glMats = new Map(), usedNames = new Set();
  // image textures (add_material texture): loaded once, projected in the bake
  const texs = table.map((m) => (m.tex && mode === 'bake' && textureDir ? { ...m.tex, img: loadTexture(textureDir, m.tex.name) } : null));
  const matIndexOf = new Map(table.map((m, i) => [m.key, i]));
  const nmats = table.map((m, i) => ({ bump: bumpFn(m.bump), tex: texs[i] && m.tex.bump ? { ...texs[i], bump: m.tex.bump } : null }));
  // fur (core/fur.js): materials with fur get strands + sheen in baked exports. (Vertex-colour exports are left alone:
  // sheen there would turn every furry material into a costlier physical material in the engine for a faint rim.)
  const furOn = state.settings?.fur !== false && table.some((m) => m.fur || m.feathers);
  const skinOn = state.settings?.fur !== false && table.some((m) => m.skin);
  const finOn = state.settings?.finish !== false && table.some((m) => m.grain || m.wear);
  // baked exports put every surface into one opaque material. settings.bakeKeep (material names) and see-through
  // materials (opacity) stay their own vertex-colour material instead, so an engine can still tint or fade them
  // (a team-colour band, a wing-blur disc). Only whole parts: a part all made of kept materials.
  const keepRe = (state.settings?.bakeKeep || []).map((g) => new RegExp('^' + String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')); // ('*_signal')
  // (E-07: a material that clips key (add_clip materials) stays its own material too, so its tracks have a target)
  const matTracked = trackedMaterials(state), keepIdx = mode === 'bake' ? new Set(table.map((m, i) => (keepRe.some((r) => r.test(m.name)) || m.opacity != null || matTracked.has(m.name) ? i : -1)).filter((i) => i >= 0)) : new Set();
  const keptParts = [];
  let sheenExt = null;
  const sheen = () => (sheenExt ||= doc.createExtension(KHRMaterialsSheen)).createSheen().setSheenRoughnessFactor(0.55);
  // glow above 1: glTF's emissiveFactor stops at 1 per channel, so #27e0c8 x 1.3 came out #33ffff (the hue washed to
  // white). settings.glowStrength keeps the colour and carries the strength in KHR_materials_emissive_strength.
  let emStrExt = null;
  const emStr = (k) => (emStrExt ||= doc.createExtension(KHRMaterialsEmissiveStrength)).createEmissiveStrength().setEmissiveStrength(k);
  if (table.some((m) => m.tex)) info.textures = table.filter((m) => m.tex).map((m) => `${m.name}: ${m.tex.name} (${m.tex.mode}, ${m.tex.scale} m/tile)${mode === 'bake' ? '' : ' - not shown: needs settings.textures "bake"'}`);
  const matFor = (mi) => {
    if (glMats.has(mi)) return glMats.get(mi);
    const m = table[mi] || { name: 'flesh', metal: 0, rough: 0.75, emissive: [0, 0, 0] };
    let nm = m.name, k = 2; while (usedNames.has(nm)) nm = `${m.name}_${k++}`; usedNames.add(nm);
    const g = doc.createMaterial(nm).setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(m.metal).setRoughnessFactor(m.rough);
    const emMax = Math.max(...m.emissive);
    if (emMax > 1 && state.settings?.glowStrength) g.setEmissiveFactor(m.emissive.map((x) => toLinear(x / emMax))).setExtension('KHR_materials_emissive_strength', emStr(emMax));
    else if (m.emissive.some((x) => x > 0)) g.setEmissiveFactor(m.emissive.map((x) => Math.min(1, toLinear(Math.min(1, x)))));
    if (m.opacity != null) g.setAlphaMode('BLEND').setAlpha(m.opacity);
    if (matTracked.size) prepTracked(g, matTracked.get(m.name), emStr); // (E-07: blend mode for a fade, the strength extension for a glow track)
    glMats.set(mi, g);
    return g;
  };
  // UV atlas (+ bake) for one set of parts: LOD0, or one LOD level (its own atlas and smaller textures)
  // webs (add_membrane) carry a picture of their own in every mode, so they stay out of the atlas and the bake
  const webMats = new Map(); let iriExt = null;
  const webMat = (p) => {
    const lod = p.lod || 0, q = p.web.look, pic = webPicture(lod ? { ...p.web, look: { ...q, textureSize: Math.max(128, (q.textureSize ?? 1024) >> lod) } } : p.web, parseColor), k = `${pic.key}|${p.web.mat.rough}|${p.web.mat.metal}`; if (webMats.has(k)) return webMats.get(k);
    let nm = p.name.replace(/\.[LR]$/, ''), i = 2; const n0 = nm; while (usedNames.has(nm)) nm = `${n0}_${i++}`; usedNames.add(nm);
    const tex = (n, b) => doc.createTexture(`${nm}_${n}`).setImage(new Uint8Array(b)).setMimeType('image/png').setURI(`${nm}_${n}.png`);
    const m = doc.createMaterial(nm).setBaseColorTexture(tex('web', pic.base)).setMetallicFactor(p.web.mat.metal).setRoughnessFactor(p.web.mat.rough).setDoubleSided(!p.web.cloudy).setExtras(p.web.cloudy ? { cloud: q.cloud } : { web: { through: q.through ?? 0.5 } }); if (pic.normal) m.setNormalTexture(tex('web_normal', pic.normal));
    if (pic.self) m.setEmissiveTexture(m.getBaseColorTexture()).setEmissiveFactor([1, 1, 1].map(() => Math.min(1, pic.self))); if (pic.self > 1) m.setExtension('KHR_materials_emissive_strength', emStr(pic.self));
    for (const t of [m.getBaseColorTextureInfo(), m.getNormalTextureInfo(), pic.self && m.getEmissiveTextureInfo()]) t?.setWrapS(33071).setWrapT(33071); // (clamped: a repeat bleeds the root row into the free edge)
    if (!pic.solid) m.setAlphaMode('BLEND'); else if (pic.holes) m.setAlphaMode('MASK').setAlphaCutoff(0.5);
    if (pic.glow) { const g = q.glow; m.setEmissiveTexture(tex('web_glow', pic.glow)); m.getEmissiveTextureInfo().setWrapS(33071).setWrapT(33071); m.setEmissiveFactor([1, 1, 1].map((x) => Math.min(1, g))); if (g > 1) m.setExtension('KHR_materials_emissive_strength', emStr(g)); }
    if (q.iridescence) m.setExtension('KHR_materials_iridescence', (iriExt ||= doc.createExtension(KHRMaterialsIridescence)).createIridescence().setIridescenceFactor(q.iridescence).setIridescenceIOR(1.35).setIridescenceThicknessMinimum(180).setIridescenceThicknessMaximum(420));
    webMats.set(k, m); (p.web.cloudy ? (info.clouds ||= []) : (info.webs ||= [])).push({ part: p.name, picture: [pic.w, pic.h], alpha: m.getAlphaMode() }); return m;
  };
  const surfaces = (all0, size, tag = '') => {
    const parts0 = noWebs(all0), webs = parts0 === all0 ? [] : all0.filter((p) => p.web);
    if (!parts0.length) return { parts: webs, baked: null, atlas: null, bake: null };
    const r = solidSurfaces(parts0, size, tag); return webs.length ? { ...r, parts: [...r.parts, ...webs] } : r;
  };
  const solidSurfaces = (parts0, size, tag = '') => {
    let parts = parts0, baked = null, atlas = null, bake = null;
    if (parts0[0]?.proxy) { // add_lods 'proxy': its own atlas, the detailed model projected onto it (core/projbake.js)
      const px = parts0[0].proxy;
      // atlas only the outside faces; inner faces (touching another chunk) all map to the interior texel at (1, 1)
      const outer = parts0.map((p) => (p.inner ? { ...p, indices: p.indices.filter((_, i) => !p.inner[Math.floor(i / 3)]) } : p));
      const at = unwrapAtlas(outer, { size: px.size, pad: 2 });
      at.parts = at.parts.map((q, k) => {
        const p0 = parts0[k]; if (!p0.inner || !p0.inner.some(Boolean)) return q;
        const nv = q.positions.length / 3, extra = [];
        for (let t = 0; t < p0.indices.length; t += 3) if (p0.inner[t / 3]) extra.push(t);
        const add = extra.length * 3, o = { ...q };
        for (const [key, w] of [['positions', 3], ['normals', 3], ['colors', 3], ['joints', 4], ['weights', 4], ['pbr', 2], ['emis', 3], ['mats', 1], ['uv', 2]]) {
          if (!q[key]) continue;
          const a = new q[key].constructor((nv + add) * w); a.set(q[key]);
          extra.forEach((t, e) => { for (let c = 0; c < 3; c++) { const src = p0.indices[t + c], dst = nv + e * 3 + c; if (key === 'uv') { a[dst * 2] = 1 / px.size; a[dst * 2 + 1] = 1 / px.size; } else if (p0[key]) for (let x = 0; x < w; x++) a[dst * w + x] = p0[key][src * w + x]; } });
          o[key] = a;
        }
        const idx = new Uint32Array(q.indices.length + add); idx.set(q.indices); for (let i = 0; i < add; i++) idx[q.indices.length + i] = nv + i;
        o.indices = idx;
        return o;
      });
      const tx = projBake(at.parts, px.src, { size: px.size, depth: px.depth, samples: px.samples, orm: px.orm, alpha: px.alpha });
      const tex = (n, b) => doc.createTexture(`${name}${tag}_${n}`).setImage(new Uint8Array(b)).setMimeType('image/png').setURI(`${name}${tag}_${n}.png`);
      const m = doc.createMaterial(`${name}${tag}_proxy`).setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(tx.orm ? 1 : 0).setRoughnessFactor(tx.orm ? 1 : 0.85)
        .setBaseColorTexture(tex('basecolor', tx.base));
      if (tx.orm) m.setMetallicRoughnessTexture(tex('orm', tx.orm));
      if (px.alpha) m.setAlphaMode('MASK').setAlphaCutoff(0.5); // alpha proxies: the silhouette is cut out of the box / cards
      if (tx.emissive) m.setEmissiveTexture(tex('emissive', tx.emissive)).setEmissiveFactor([1, 1, 1]);
      return { parts: at.parts, baked: m, atlas: at.stats, bake: { ...tx.stats, proxy: true } };
    }
    // settings.paintTexture: a painted copy of the paint template (core/template.js) replaces the baked base colour.
    // It needs the template's upright atlas at the template's size. LOD levels have other atlases: they keep the bake.
    const paintName = mode === 'bake' && !tag && lods !== false ? state.settings?.paintTexture : null;
    const pm = paintName && textureDir ? paintMeta(textureDir, paintName) : null;
    if (paintName && pm?.size) size = pm.size;
    let at0 = null; if (mode === 'bake' && state.settings?.groupTexels) parts = finerParts(parts, state.settings.groupTexels);
    // a paint made on the paper layout: that atlas (built before surfaces(): it is async), else the cube one upright
    if (mode === 'uv' || mode === 'bake') { at0 = paintName && paperAt ? paperAt : unwrapAtlas(parts, { size, upright: !!paintName }); parts = at0.parts; atlas = at0.stats; }
    if (mode === 'bake') {
      const t0 = Date.now();
      const ao = bakeAOFor(state, bones, parts, table); // (settings.ao; add_material ao and settings.aoSplit when given)
      // fur: one config per furry material at this atlas's texel density, and the combing direction per vertex
      const fcfg = furOn ? table.map((m) => furConfig(m, at0.stats.texelsPerMetre)) : null;
      const flow = fcfg || skinOn ? furFlow(bones, parts, { isNose: (n) => featureOf(n) === 'nose' }) : null;
      const tcfg = furOn && table.some((m) => m.feathers) ? table.map((m) => featherConfig(m, at0.stats.texelsPerMetre)) : null;
      if (tcfg) featherSizes(bones, parts);
      // add_skin (core/skinmap.js): the zones per vertex, and the scales, placed once on the full model for every detail level
      let skin = null;
      if (skinOn) {
        const s0 = seedsFor(), F = skinFields(bones, parts, table, flow, { parseColor, bodySize: s0.bodySize });
        skin = { cfg: skinTexel(F.defs, at0.stats.texelsPerMetre), seeds: s0.seeds, inBase: !paintName, hair: parts.some((p) => p.sk && p.sk.some((x, i) => i % CH === HAIR && x > 0.1)) };
      }
      // grain + wear (core/finish.js): the direction along each part, and its sharp edges for the wear
      let ncfg = null, edges = null;
      if (finOn) {
        let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const p of parts) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
        ncfg = table.map((m) => finishConfig(m, at0.stats.texelsPerMetre, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])));
        grainDirs(bones, parts);
        const wc = ncfg.find((c) => c?.wear);
        if (wc) edges = wearEdges(parts, wc.wear.width * 1.6);
      }
      const tx = bakeTextures(parts, { size, ao, dilate: Math.max(4, Math.round(size / 128)), textures: texs, sdfOf: parts0.map((p) => p.sdf || null), matIndexOf, fur: fcfg ? { cfg: fcfg, feat: tcfg, inBase: !paintName } : null, finish: ncfg ? { cfg: ncfg, edges, inBase: !paintName } : null, skin, ...(insides ? { insides: { D: insides.D, looks: insides.looks, skins: insides.skins } } : {}) });
      bake = { ...tx.stats, ao: !!ao, ...(ao && state.settings?.aoSplit ? { aoSplit: true } : {}), emissive: !!tx.emissive, ms: Date.now() - t0 };
      if (skin) bake.skin = { texels: tx.fur.skin, scales: s1.n || 0, ...s1.said };
      if (ncfg) bake.finish = { grainTexels: tx.fur.grain, wearTexels: tx.fur.wear, wornThrough: tx.fur.worn, ...(edges ? { sharpEdges: edges.segments } : {}) };
      if (tcfg) { const t0 = tcfg.find(Boolean); bake.feathers = { texels: tx.fur.feathers, width: Math.round(t0.width * 10000) / 10000, kind: t0.kind, nose: flow.nose ? flow.nose.map((x) => Math.round(x * 1000) / 1000) : null }; }
      if (fcfg && fcfg.some(Boolean)) { const f0 = fcfg.find(Boolean); bake.fur = { texels: tx.fur.texels, strandWidth: Math.round(f0.width * 10000) / 10000, sheen: !!tx.sheen, nose: flow.nose ? flow.nose.map((x) => Math.round(x * 1000) / 1000) : null, noseBone: flow.noseBone }; }
      if (paintName) {
        if (!textureDir) throw new Error(`settings.paintTexture '${paintName}' needs a texture folder`);
        const mix = state.settings?.paintMix ?? 1, key = atlasKey(at0);
        const rgb = paintedBase(textureDir, paintName, decodePng(tx.base).rgb, size, mix);
        // (the strands go over the painting, so painted markings are furry too and match the normal map)
        if (tx.fur) { const mul = tx.fur.mul; for (let o = 0; o < size * size; o++) if (mul[o] !== 1) for (let k = 0; k < 3; k++) rgb[o * 3 + k] = Math.max(0, Math.min(255, Math.round(rgb[o * 3 + k] * furTint(mul[o], k)))); }
        tx.base = encodePng(rgb, size, size);
        bake.paint = { texture: paintName, mix, size, atlasMatches: pm ? pm.atlas === key : null };
        if (pm && pm.atlas !== key) info.paintWarning = `paintTexture '${paintName}' was painted on another layout: the model changed since its template was made, so the paint will sit in the wrong places. Make a new template and paint again (or remove paintTexture).`;
      }
      // detail normal map (settings.normalMap, default on): the SDF's own fine relief + material bump, in tangent space
      let nrm = null;
      if (state.settings?.normalMap !== false) {
        for (const p of parts) p.tangents = computeTangents(p);
        const nsize = Math.min(size, state.settings?.normalSize || size);
        // (a furry material's own strands replace a hanging fur / hair bump on it)
        let mats = fcfg ? nmats.map((m, i) => (fcfg[i] ? { ...m, bump: ['fur', 'hair'].includes(table[i].bump?.type) ? null : m.bump, fur: fcfg[i] } : m)) : nmats;
        if (ncfg) mats = mats.map((m, i) => (ncfg[i]?.grain ? { ...m, grain: ncfg[i].grain } : m));
        if (tcfg) mats = mats.map((m, i) => (tcfg[i] ? { ...m, feather: tcfg[i] } : m));
        nrm = bakeNormals(parts, { size: nsize, shapesOf: parts0.map((p) => p.sdfShapes || null), materials: mats, dilate: Math.max(4, Math.round(nsize / 128)), texelMat: nsize === size ? tx.texelMat : null, skin });
        bake.normal = nrm.stats;
      }
      const tex = (n, b) => doc.createTexture(`${name}${tag}_${n}`).setImage(new Uint8Array(b)).setMimeType('image/png').setURI(`${name}${tag}_${n}.png`);
      const ormTex = tex('orm', tx.orm);
      baked = doc.createMaterial(`${name}${tag}_baked`).setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(1).setRoughnessFactor(1)
        .setBaseColorTexture(tex('basecolor', tx.base)).setMetallicRoughnessTexture(ormTex);
      if (ao) baked.setOcclusionTexture(ormTex);
      if (tx.emissive) baked.setEmissiveTexture(tex('emissive', tx.emissive)).setEmissiveFactor([1, 1, 1]);
      if (nrm) baked.setNormalTexture(tex('normal', nrm.normal));
      if (tx.sheen) baked.setExtension('KHR_materials_sheen', sheen().setSheenColorFactor([1, 1, 1]).setSheenColorTexture(tex('sheen', tx.sheen)));
    }
    return { parts, baked, atlas, bake };
  };
  // add_insides (core/insides.js): laid out once in the full model, for every detail level
  const insides = mode === 'bake' && state.insides?.length ? layInsides(state, bones, noWebs(built.parts), table, { parseColor, resolvePoint }) : null;
  let paperAt = null, s1 = null;
  function seedsFor() {
    if (s1) return s1;
    const all = noWebs(socketParts || built.parts).map((p) => ({ ...p })), src = all.filter((p) => p.mats?.some((m) => table[m]?.skin)), t0 = Date.now(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; let area = 0;
    for (const p of src) for (let i = 0; i < p.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.positions[i]); hi[i % 3] = Math.max(hi[i % 3], p.positions[i]); }
    for (const { positions: P, indices: I } of all) for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], e = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], f = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; area += 0.5 * Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]); }
    const size = socketParts ? state.settings?.textureSize || 1024 : S, texel = Math.sqrt(area / 0.62) / size, bodySize = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const F = skinFields(bones, all, table, furFlow(bones, all, { isNose: (n) => featureOf(n) === 'nose' }), { parseColor, bodySize }), seeds = growSeeds(src, F, { texel, matIndexOf });
    const r = (x) => Math.round(x * 10000) / 10000, empty = F.defs.flatMap((d, i) => (d ? d.zones.map((z, k) => (z.own && !F.hits[i][k] ? `${table[i].name}: ${z.name}` : null)).filter(Boolean) : []));
    return (s1 = { bodySize, seeds, n: seeds?.n || 0, said: { size: r(F.defs.find(Boolean).size), finest: r(texel * 5.2), ...(seeds?.floored > 0.02 ? { tooFine: `${Math.round(seeds.floored * 100)}% of the scales asked for were too small for the texture and were drawn larger: raise settings.textureSize or size` } : {}), ...(seeds?.grow > 1 ? { capped: `too many scales: all were made ${seeds.grow.toFixed(2)} x larger` } : {}), ...(empty.length ? { emptyZones: empty } : {}), growMs: Date.now() - t0 } });
  }
  { const pn = mode === 'bake' && lods !== false ? state.settings?.paintTexture : null, pm = pn && textureDir ? paintMeta(textureDir, pn) : null;
    if (pm?.layout === 'paper') paperAt = await paperAtlas({ ...built, parts: noWebs(built.parts) }, { size: pm.size, tris: pm.tris || 600 }); }
  const s0 = surfaces(built.parts, S);
  const parts = s0.parts, baked = s0.baked;
  if (s0.atlas) info.atlas = s0.atlas;
  if (s0.bake) info.bake = s0.bake;
  // LOD levels (add_lods) embedded in this GLB: msft = MSFT_lod (levels outside the scene), nodes = in the scene
  const levels = lods && state.lods ? await makeLods(state, built) : [];
  // rigid: the part meshes move under their bones, so LOD levels can't sit in holders: they go to the LOD files only
  const embed = levels.length && rigMode !== 'rigid' ? state.lods.embed || 'msft' : 'none';
  // One named mesh (and node) per part - 'body', 'rigid_upper', 'sword' - so engines can find, hide or swap parts.
  // (It used to be a single mesh named after the doc, so every part loaded as '<doc>', '<doc>'.) All share the one skin.
  // Names never collide with bone names (GLTFLoader looks bones up by name).
  const taken = new Set(bones.map((b) => b.name));
  const uniq = (n) => { let u = taken.has(n) ? `${n}_mesh` : n, i = 2; while (taken.has(u)) u = `${n}_mesh${i++}`; taken.add(u); return u; };
  const holder = parts.length > 1 || embed !== 'none' ? doc.createNode(uniq(embed === 'nodes' ? `${name}_LOD0` : name)) : null; // groups the part nodes under the doc name
  const pleats = []; // webs that gather as their rays close (add_membrane pleats)
  const morphNodes = []; // [{node, names}] meshes with blend shapes, for weight tracks
  if (holder) scene.addChild(holder);
  // settings.vertices (core/slim.js): 'weld' merges identical vertices, 'flat' also drops NORMAL from faceted parts
  const vmode = vertices || state.settings?.vertices || 'keep';
  const vstat = { mode: vmode, before: 0, after: 0, flatParts: [] };
  const visOn = visBones(state), visNodes = [];
  const writeParts = (parts0, baked, parent, suffix = '') => {
    for (const p0 of parts0) {
      const { part: p, flat } = slimPart(p0, vmode);
      if (!suffix) { vstat.before += p0.positions.length / 3; vstat.after += p.positions.length / 3; if (flat) vstat.flatParts.push(p.name); }
      const attrs = { POSITION: acc('VEC3', p.positions) };
      if (p.normals) attrs.NORMAL = acc('VEC3', p.normals);
      const kept = baked && keepIdx.size && p.mats && !p.proxy && p.mats.length && p.mats.every((m) => keepIdx.has(m));
      if (kept && !suffix) keptParts.push(p.name);
      if ((mode !== 'bake' || kept) && !p.proxy && !p.web) { const lin = new Float32Array(p.colors.length); for (let i = 0; i < lin.length; i++) lin[i] = toLinear(p.colors[i]); attrs.COLOR_0 = acc('VEC3', lin); }
      if (p.webTint) attrs.COLOR_0 = acc(p.webTint.length === p.positions.length ? 'VEC3' : 'VEC4', p.webTint); // (feathers: each its own shade, darker where the row above lies on it)
      if (insides?.phased && !p.web && !kept && baked) attrs._GLOW = acc('SCALAR', phaseOf(insides, p, p.mats?.some((m) => insides.skins.some((s) => s.mi.includes(m))))); // (web/glow.js: when a wave of light gets here)
      if (p.edge && attrs.COLOR_0) attrs._EDGE = acc('SCALAR', p.edge); // (style 'real' people: web/people.js)
      if (p.uv && !kept) attrs.TEXCOORD_0 = acc('VEC2', p.uv);
      if (p.tangents && !kept) attrs.TANGENT = acc('VEC4', p.tangents);
      if (skin) { attrs.JOINTS_0 = acc('VEC4', p.joints); attrs.WEIGHTS_0 = acc('VEC4', p.weights); }
      // triangles grouped by surface material (a submesh each; they share the vertex accessors)
      const groups = new Map();
      for (let t = 0; t < p.indices.length; t += 3) {
        const a = p.indices[t], b = p.indices[t + 1], c = p.indices[t + 2];
        const mi = p.web ? 0 : (mode === 'bake' && !kept) || !p.mats ? -1 : (p.mats[b] === p.mats[c] ? p.mats[b] : p.mats[a]);
        if (!groups.has(mi)) groups.set(mi, []);
        groups.get(mi).push(a, b, c);
      }
      const nm = uniq((parts0.length > 1 ? p.name : name) + suffix), mesh = doc.createMesh(nm), big = p.positions.length / 3 > 65535;
      // blend shapes: one glTF morph target per morph that changes this part (names go to mesh.extras.targetNames)
      const thin = (a, m) => { if (m.sparse) { const v = a.getArray(); let k = 0; for (let i = 0; i < v.length; i += 3) if (v[i] || v[i + 1] || v[i + 2]) k++; if (k * 3 < v.length * 0.45) a.setSparse(true); } return a; };
      const morphAcc = (p.morphs || []).map((m) => ({ name: m.name, P: thin(acc('VEC3', m.dp), m), N: p.normals && m.dn ? thin(acc('VEC3', m.dn), m) : null })); // (sparse: only the vertices it moves are stored)
      for (const [mi, ix] of groups) {
        const prim = doc.createPrimitive();
        for (const [k, a] of Object.entries(attrs)) prim.setAttribute(k, a);
        for (const m of morphAcc) prim.addTarget(doc.createPrimitiveTarget(m.name).setAttribute('POSITION', m.P).setAttribute('NORMAL', m.N));
        prim.setIndices(acc('SCALAR', big ? Uint32Array.from(ix) : Uint16Array.from(ix)));
        const mat = p.web ? webMat(p) : (!kept && baked) || (mi >= 0 ? matFor(mi) : matFor(p.kind === 'solid' ? table.findIndex((m) => m.name === 'hard') : 0));
        prim.setMaterial(mat);
        prim.setExtras({ part: p.name, kind: p.kind, ...(p.rigid ? { rigid: p.rigid } : {}), material: mat.getName(), ...(p.lod ? { lod: p.lod } : {}) });
        mesh.addPrimitive(prim);
      }
      const node = doc.createNode(nm).setMesh(mesh); if (p.cloud || p.cloudCore) node.setExtras({ cloud: p.cloud || 'core' }); // (web/clouds.js draws it as volume)
      if (visOn?.has(p0.rigid)) visNodes.push([nm, p0.rigid]); // (settings.nodeVisibility: a part add_clip visible toggles)
      if (p.pleat) pleats.push(p.pleat);
      if (morphAcc.length) { mesh.setWeights(morphAcc.map(() => 0)); morphNodes.push({ node, names: morphAcc.map((m) => m.name) }); }
      if (skin) node.setSkin(skin);
      parent.addChild(node);
    }
  };
  writeParts(parts, baked, holder || scene);
  if (keptParts.length && info.bake) info.bake.kept = keptParts;
  if (vmode !== 'keep') info.vertices = vstat;
  // destruction data (add_building chunks / destruction_clip): what a game needs to run core/destruct.js itself for any
  // blast direction, strength and timing - in the scene's extras and (export_glb / cli build) a <out>.chunks.json sidecar
  // the measured game metadata (a doc with a contract): moveRate, skate, span, points, per-clip extents
  if (meta) { scene.setExtras({ ...(scene.getExtras() || {}), rigforge: meta }); info.meta = meta; }
  // (a real person's parts stay apart in a static or single-mesh file: web/people.js tells skin, hair and each garment by part)
  const who = mode === 'bake' ? null : personLook(state), lookParts = who ? new Set(built.parts.filter((p) => p.person).map((p) => p.name)) : null;
  const softs = softLook(state); if (softs) { scene.setExtras({ ...(scene.getExtras() || {}), soft: softs }); info.soft = { live: softs.live, bones: softs.bones.length, ...(softs.live ? { look: 'web/soft.js' } : {}) }; }
  if (who) { scene.setExtras({ ...(scene.getExtras() || {}), people: who }); info.people = { look: 'web/people.js' }; }
  const dz = destructionData(state);
  if (dz) { scene.setExtras({ ...(scene.getExtras() || {}), destruction: dz }); info.destruction = dz; }
  const lodHolders = [];
  for (const L of embed === 'none' ? [] : levels) { // (embed none: the levels only go to the LOD files)
    const sl = surfaces(L.parts, Math.max(256, S >> L.level), `_LOD${L.level}`);
    const h = doc.createNode(uniq(`${name}_LOD${L.level}`)).setExtras({ lod: L.level, tris: L.tris });
    if (embed === 'nodes') scene.addChild(h); // msft: the levels hang outside the scene; only MSFT_lod points at them
    writeParts(sl.parts, sl.baked, h, `_LOD${L.level}`);
    lodHolders.push(h.getName());
  }
  if (levels.length) {
    const { coverage } = lodPlan(state, built);
    info.lods = { embed, coverage, levels: [{ level: 0, tris: built.stats?.tris ?? parts.reduce((a, p) => a + p.indices.length / 3, 0) }, ...levels.map((L) => ({ level: L.level, ratio: L.ratio, tris: L.tris, ...(L.hull ? { hull: L.hull, verts: L.verts } : {}), deviation: L.dev, ms: L.ms, ...(L.notes ? { notes: L.notes } : {}) }))] };
  }
  info.morphs = [...new Set(morphNodes.flatMap((m) => m.names))];

  // physics colliders (add_colliders): a node per collider, child of its bone so it follows every clip; the physics
  // extensions are patched into the JSON after writing (core/colliders.js). Shape + mass are mirrored in extras.
  let fit = null;
  if (state.colliders) {
    fit = fitIn || fitColliders(state, built, { romFor });
    for (const b of fit.bodies) {
      const bone = bones.find((x) => x.name === b.bone);
      const n = doc.createNode(`collider_${b.name}`).setTranslation(sub(b.center, bone.head)).setRotation(b.rotation)
        .setExtras({ collider: { ...b.shape, mass: b.mass, bone: b.bone, ...(b.props ? { props: b.props } : {}) } });
      nodes.get(b.bone).addChild(n);
    }
    if (fit.controller) (holder || scene).addChild(doc.createNode('collider_controller').setTranslation(fit.controller.center).setExtras({ collider: { ...fit.controller.shape, controller: true } }));
    info.colliders = { format: fit.format, bodies: fit.bodies.length, totalMass: fit.totalMass, controller: !!fit.controller, joints: fit.joints.length, ignorePairs: fit.ignorePairs.length };
    info.physics = fit; // the whole fit, for the sidecar <doc>.colliders.json
  }
  // where and when a body in free flight pushes itself (airborne_clip pushes), for the engine's puffs and flames
  { const jets = Object.fromEntries((state.clips || []).filter((c) => c.airborne?.pushes && !skip.includes(c.name)).map((c) => [c.name, c.airborne.pushes])); if (Object.keys(jets).length) scene.setExtras({ ...(scene.getExtras() || {}), pushes: jets }); }
  // lamps on the body (add_insides organs with light) and the clips' light
  if (insides) {
    const lx = insides.lamps.length ? doc.createExtension(KHRLightsPunctual) : null;
    for (const l of insides.lamps) { const bone = bones.find((x) => x.name === l.bone), nm = uniq(`lamp_${l.name}`); nodes.get(l.bone).addChild(doc.createNode(nm).setTranslation(sub(l.at, bone.head)).setExtras({ lamp: { phase: Math.round(l.phase * 1e4) / 1e4, power: l.power * k * k } }).setExtension('KHR_lights_punctual', lx.createLight(nm).setType('point').setColor(l.rgb.map(toLinear)).setIntensity(l.power * k * k))); }
    const gc = Object.fromEntries(Object.entries(state.glowClips || {}).filter(([c]) => (state.clips || []).some((x) => x.name === c)));
    if (insides.phased || lx) scene.setExtras({ ...(scene.getExtras() || {}), glow: { clips: gc } });
    info.insides = { ...insides.said, ...(Object.keys(gc).length ? { clips: Object.keys(gc) } : {}), ...(insides.phased ? { look: 'web/glow.js' } : {}) };
  }
  // sockets (add_socket / template_sockets): an empty node per socket under its bone, turned so a prop parented to it
  // (modelled +Y up, front +Z, origin at its grip) sits right; extras.socket names it for engines and tools
  const sockets = resolveSockets(state, bones, socketParts || built.parts);
  for (const s of sockets) {
    const bone = bones.find((x) => x.name === s.bone);
    const node = doc.createNode(`socket_${s.name}`).setTranslation(sub(s.position, bone.head)).setRotation(s.rotation).setExtras({ socket: { name: s.name, bone: s.bone } });
    if (s.scale) node.setScale([s.scale, s.scale, s.scale]);
    nodes.get(s.bone).addChild(node);
  }
  if (sockets.length) info.sockets = sockets.map((s) => ({ name: s.name, bone: s.bone, position: s.position, ...(s.notes ? { notes: s.notes } : {}) }));
  info.materials = baked ? [baked.getName()] : [...glMats.values()].map((g) => g.getName());
  if (webMats.size) info.materials.push(...[...webMats.values()].map((g) => g.getName()));

  // animations, baked: every frame is solved on the CPU (joint limits, IK, aim, pistons) and written as plain local
  // rotation/translation tracks, so any engine plays it without a runtime solver.
  const par =bones.map((b) => (b.parent ? bones.findIndex((x) => x.name === b.parent) : -1));
  const restT = bones.map((b, i) => (par[i] < 0 ? b.head : sub(b.head, bones[par[i]].head)));
  for (const clip of state.clips || []) {
    // the solved world pose of every frame, spring bones simulated (core/springs.js; shared with check + glbcheck)
    const { times, worlds } = clipFrames(bones, clip, { fps, settings: state.settings }); // fps null: the clip's own rate
    const n = times.length;
    const R = bones.map(() => new Float32Array(n * 4)), T = bones.map(() => new Float32Array(n * 3)), Sc = bones.map(() => new Float32Array(n * 3).fill(1));
    const movedR = new Uint8Array(bones.length), movedT = new Uint8Array(bones.length), movedS = new Uint8Array(bones.length);
    for (let f = 0; f < n; f++) {
      const W = worlds[f];
      bones.forEach((b, i) => {
        const w = W.get(b.name), pw = par[i] < 0 ? null : W.get(bones[par[i]].name);
        let q = pw ? quatMul(quatInv(pw.q), w.q) : w.q;
        const t = w.lt || (pw ? quatRotate(quatInv(pw.q), sub(w.p, pw.p)) : w.p); // (lt: a child carried by its parent's scale, add_clip scaleChildren: glTF scales it again)
        const l = Math.hypot(...q); q = q.map((x) => x / l);
        if (f > 0) { // keep the quaternion on the same hemisphere as the previous frame (no flips mid-track)
          const o = (f - 1) * 4, d = R[i][o] * q[0] + R[i][o + 1] * q[1] + R[i][o + 2] * q[2] + R[i][o + 3] * q[3];
          if (d < 0) q = q.map((x) => -x);
        }
        R[i].set(q, f * 4); T[i].set(t, f * 3);
        const s = w.ls || w.s || [1, 1, 1], rest = b.hideAtRest ? 0 : 1; // a track wherever the clip leaves the rest scale
        Sc[i].set(hideS ? s.map((x) => (Math.abs(x) < hideS ? (x < 0 ? -hideS : hideS) : x)) : s, f * 3);
        if (Math.abs(s[0] - rest) + Math.abs(s[1] - rest) + Math.abs(s[2] - rest) > 1e-6) movedS[i] = 1;
        if (Math.abs(q[3]) < 1 - 1e-7) movedR[i] = 1;
        if (Math.hypot(t[0] - restT[i][0], t[1] - restT[i][1], t[2] - restT[i][2]) > 1e-6) movedT[i] = 1;
      });
    }
    const anim = doc.createAnimation(clip.name);
    const input = acc('SCALAR', times);
    bones.forEach((b, i) => {
      if (movedR[i]) {
        const s = doc.createAnimationSampler().setInput(input).setOutput(acc('VEC4', R[i])).setInterpolation('LINEAR');
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(b.name)).setTargetPath('rotation').setSampler(s));
      }
      if (movedS[i]) {
        const s = doc.createAnimationSampler().setInput(input).setOutput(acc('VEC3', Sc[i])).setInterpolation(b.vis ? 'STEP' : 'LINEAR'); // (add_clip visible: a switch)
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(b.name)).setTargetPath('scale').setSampler(s));
      }
      if (movedT[i]) {
        const s = doc.createAnimationSampler().setInput(input).setOutput(acc('VEC3', T[i])).setInterpolation('LINEAR');
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(b.name)).setTargetPath('translation').setSampler(s));
      }
    });
    // blend-shape weights: keyed in the clip (add_clip morphs), plus automatic blinks in procedural idle/walk/run
    // when the model has a 'blink' morph (or blink.L + blink.R)
    if (morphNodes.length) {
      const { fn } = clipSampler(clip, bones);
      const names = new Set(morphNodes.flatMap((m) => m.names));
      const blinks = clip.procedural && ['idle', 'walk', 'run'].includes(clip.procedural) ? (names.has('blink') ? ['blink'] : ['blink.L', 'blink.R'].filter((x) => names.has(x))) : [];
      const dur = times[n - 1];
      const blinkAt = (t) => { const c = dur * 0.62, w = Math.min(0.09, dur * 0.06); return Math.max(0, 1 - Math.abs(t - c) / w); };
      const W = Array.from(times, (t) => { const m = { ...(fn(t).morphs || {}) }; for (const b of blinks) if (m[b] == null) m[b] = blinkAt(t); return m; });
      for (const q of pleats) W.forEach((m, f) => { const Wd = worlds[f]; m[q.name] = pleatWeight(q, ({ p, j, w }) => { let o = [0, 0, 0]; for (let e = 0; e < 4; e++) if (w[e] > 0) { const b = bones[j[e]], x = Wd.get(b.name); o = add(o, times3(add(x.p, quatRotate(x.q, sub(p, b.head))), w[e])); } return o; }); });
      for (const { node, names: nn } of morphNodes) {
        if (!nn.some((k) => W.some((m) => m[k]))) continue; // this clip never moves this mesh's morphs
        const out = new Float32Array(n * nn.length);
        W.forEach((m, f) => nn.forEach((k, j) => { out[f * nn.length + j] = Math.max(0, Math.min(1, m[k] || 0)); }));
        const s = doc.createAnimationSampler().setInput(input).setOutput(acc('SCALAR', out)).setInterpolation('LINEAR');
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('weights').setSampler(s));
      }
    }
    // a clip of the rest pose (a shut door): what it keys is held there, or the writer would drop the clip (add_clip holdRest)
    if (clip.holdRest && !anim.listChannels().length) {
      const ends = acc('SCALAR', new Float32Array([times[0], times[n - 1]])), twice = (v) => new Float32Array([...v, ...v]);
      for (const h of heldAtRest(bones, clip)) {
        const node = nodes.get(h.bone), v = h.path === 'rotation' ? node.getRotation() : h.path === 'scale' ? node.getScale() : node.getTranslation();
        const s = doc.createAnimationSampler().setInput(ends).setOutput(acc(v.length === 4 ? 'VEC4' : 'VEC3', twice(v))).setInterpolation(bones.find((b) => b.name === h.bone).vis ? 'STEP' : 'LINEAR');
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(h.path).setSampler(s));
      }
      for (const { node, names: nn } of morphNodes) {
        if (!nn.some((k) => clip.morphs?.[k])) continue;
        const s = doc.createAnimationSampler().setInput(ends).setOutput(acc('SCALAR', new Float32Array(2 * nn.length))).setInterpolation('LINEAR');
        anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('weights').setSampler(s));
      }
    }
    if (clip.loop === false) anim.setExtras({ loop: false });
  }
  doc.getRoot().getAsset().generator = 'rig-forge 0.3';
  if (rigMode !== 'skinned' || skip.length) {
    doc.setLogger(new Logger(Logger.Verbosity.ERROR)); // (its transforms log to stdout: the MCP server talks over stdout)
    info.rig = applyRigMode(doc, { rig: rigMode, skipClips: skip, acc });
    // the replaced vertex data, skin attributes and dropped clips' keys are still in the buffer: drop what nothing uses
    // (leaves kept: sockets and colliders are empty nodes; attributes and extras kept as written)
    await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepExtras: true, keepSolidTextures: true }));
    // static: nothing moves, so the parts under each holder merge into one primitive per material (fewer draw calls)
    if (rigMode === 'static') {
      const before = doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0);
      // (join's own cleanup would also delete the empty socket and collider nodes: off; its merged-away primitives are
      // disposed here, then prune drops their data)
      const hadMesh = doc.getRoot().listNodes().filter((n) => n.getMesh());
      const apart = (n) => !!n.getMesh()?.listPrimitives().some((p) => lookParts?.has(p.getExtras().part));
      await doc.transform(join({ keepNamed: false, cleanup: false, ...(lookParts ? { filter: (n) => !apart(n) } : {}) }));
      for (const p of doc.getRoot().listAccessors().flatMap((x) => x.listParents()).filter((p) => p.propertyType === 'Primitive' && !p.listParents().some((q) => q.propertyType === 'Mesh'))) p.dispose();
      for (const n of hadMesh) { const m = n.getMesh(); if (m && !m.listPrimitives().length) { n.setMesh(null); m.dispose(); if (!n.listChildren().length) n.dispose(); } } // a part merged into a sibling
      await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepExtras: true, keepSolidTextures: true }));
      info.rig.draws = { before, after: doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0) };
    }
    if (rigMode === 'rigid' && levels.length) info.rig.note = 'LOD levels are not embedded in a rigid file: they are the separate _LOD<n>.glb files';
  }
  if (crowdSingle || crowdTint) {
    doc.setLogger(new Logger(Logger.Verbosity.ERROR));
    info.crowd = applyCrowd(doc, { single: crowdSingle, tint: crowdTint, name, acc, under: embed === 'nodes' ? holder : null, apart: lookParts });
    if (crowdSingle && levels.length && embed !== 'none') info.crowd.note = 'the embedded LOD levels stay one mesh per part; the _LOD<n>.glb files are joined like this one';
    if (info.crowd.single) await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepExtras: true, keepSolidTextures: true }));
  }
  // E-07 material tracks (core/mattrack.js): KHR_animation_pointer channels, added after the passes whose prune drops node-less channels
  if (matTracked.size) info.materialTracks = addMaterialTracks(doc, { state, bones, table, glMats, acc, fps, skip, rigMode });
  // the clips the file really carries: a clip that moves nothing has no channels, and the writer drops it
  const anims = doc.getRoot().listAnimations();
  info.clips = anims.filter((x) => x.listChannels().length).map((x) => x.getName());
  const empty = anims.filter((x) => !x.listChannels().length).map((x) => x.getName());
  if (empty.length) info.emptyClips = empty;
  // animation layers (add_clip layer / settings.clipLayers): one clip per group at a time, groups play together
  const lgr = layerGroups(state, info.clips);
  if (lgr) {
    scene.setExtras({ ...(scene.getExtras() || {}), animationLayers: lgr }); info.layers = lgr;
    for (const [L, cs] of Object.entries(lgr.groups)) for (const a of anims) if (cs.includes(a.getName())) a.setExtras({ ...(a.getExtras() || {}), layer: L });
  }
  if (fmt === 'jpeg') { const j = jpegTextures(doc, quality); info.jpeg = j.length ? { quality, kb: j } : { note: "nothing to do: textures are only written with settings.textures 'bake'" }; }
  if (k !== 1) {
    scaleDocument(doc, k); info.scale = k;
    if (fit) { fit = scaleFit(fit, k); info.physics = fit; info.colliders.totalMass = fit.totalMass; }
    if (info.sockets) info.sockets = info.sockets.map((s) => ({ ...s, position: s.position.map((v) => +(v * k).toFixed(5)) }));
    if (meta) scene.setExtras({ ...scene.getExtras(), rigforge: { ...meta, exportScale: k } }), info.meta = { ...meta, exportScale: k };
  }
  if (report) Object.assign(report, info);
  let bytes = await new NodeIO().registerExtensions([KHRMaterialsSheen, KHRMaterialsEmissiveStrength, KHRMaterialsIridescence, KHRLightsPunctual]).setVertexLayout(VertexLayout.SEPARATE).writeBinary(doc);
  if (info.materialTracks?.channels) bytes = patchPointers(bytes);
  if (fit) bytes = patchPhysics(bytes, fit);
  if (embed === 'msft') bytes = patchLods(bytes, { lod0: holder.getName(), levels: lodHolders, coverage: info.lods.coverage });
  if (visOn && visNodes.length) { const v = patchVisibility(bytes, { nodes: visNodes, bones: visOn }); bytes = v.bytes; info.nodeVisibility = v.report; if (report) report.nodeVisibility = v.report; }
  else if (visOn && report) report.nodeVisibility = { nodes: 0, tracks: 0, note: crowdSingle ? 'single: every part is one mesh, so no part can hide on its own (the scale keys still work)' : 'no mesh rides a vis bone' };
  return bytes;
}
