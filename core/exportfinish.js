// What a finished GLB still needed a script of its own for (export_glb scale / textureFormat): the model at another size
// with its skin, clips, sockets and colliders together, and baked textures as JPEG. Works on the glTF document just
// before it is written, so a file that asks for neither is the same byte for byte.
import { decodePng } from './textures.js';
import { encodeJpeg, coverage, spreadPatches } from './jpeg.js';

export const TEXTURE_FORMATS = ['png', 'jpeg'];

// Every length in the file times k. Clip times, rotations and scales stay.
export function scaleDocument(doc, k) {
  const root = doc.getRoot(), seen = new Set();
  // (a fresh array: some accessors share theirs with the build that is kept for the next export)
  const each = (acc, w, f) => { if (!acc || seen.has(acc)) return; seen.add(acc); const a = acc.getArray().slice(); f(a); acc.setArray(a); };
  const all = (a) => { for (let i = 0; i < a.length; i++) a[i] *= k; };
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { each(p.getAttribute('POSITION'), 3, all); for (const t of p.listTargets()) each(t.getAttribute('POSITION'), 3, all); }
  for (const s of root.listSkins()) each(s.getInverseBindMatrices(), 16, (a) => { for (let i = 0; i < a.length; i += 16) { a[i + 12] *= k; a[i + 13] *= k; a[i + 14] *= k; } });
  for (const a of root.listAnimations()) for (const c of a.listChannels()) if (c.getTargetPath() === 'translation') each(c.getSampler().getOutput(), 3, all);
  for (const s of root.listScenes()) { const p = s.getExtras()?.people; if (p) s.setExtras({ ...s.getExtras(), people: { ...p, scale: k, eye: p.eye.map((v) => v * k), span: p.span * k, browH: p.browH * k, brow: p.brow && p.brow.map((b) => b.map((v) => v * k)) } }); }
  for (const n of root.listNodes()) {
    n.setTranslation(n.getTranslation().map((v) => v * k));
    const c = n.getExtras()?.collider; if (c) n.setExtras({ ...n.getExtras(), collider: scaleShape(c, k) });
  }
}
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const scaleShape = (s, k) => { const o = { ...s }; for (const f of ['radius', 'height']) if (o[f] != null) o[f] = r5(o[f] * k); if (Array.isArray(o.size)) o.size = o.size.map((v) => r5(v * k)); if (o.mass != null) o.mass = r5(o.mass * k ** 3); return o; };
// the collider fit (core/colliders.js) at that size: what the physics extension and the sidecar are written from
export function scaleFit(fit, k) {
  const pt = (p) => (Array.isArray(p) ? p.map((v) => r5(v * k)) : p), body = (b) => ({ ...b, center: pt(b.center), shape: scaleShape(b.shape, k), ...(b.mass != null ? { mass: r5(b.mass * k ** 3) } : {}) });
  return { ...fit, bodies: fit.bodies.map(body), totalMass: r5(fit.totalMass * k ** 3), controller: fit.controller ? body(fit.controller) : fit.controller, joints: (fit.joints || []).map((j) => { const o = { ...j }; for (const f of ['anchor', 'pivot', 'at', 'position', 'point']) if (Array.isArray(o[f]) && o[f].length === 3) o[f] = pt(o[f]); if (j.type === 'slide') for (const f of ['min', 'max']) if (typeof o[f] === 'number') o[f] = r5(o[f] * k); return o; }) };
}

// PNG textures -> JPEG (a cut-out silhouette stays PNG: JPEG has no alpha). -> [{texture, png, jpeg}] in KB
export function jpegTextures(doc, quality = 88) {
  const root = doc.getRoot(), normal = new Set(), alpha = new Set(), uses = new Map(), out = [], memo = new Map();
  for (const m of root.listMaterials()) {
    if (m.getNormalTexture()) normal.add(m.getNormalTexture());
    if (m.getAlphaMode() !== 'OPAQUE' && m.getBaseColorTexture()) alpha.add(m.getBaseColorTexture());
    const T = [m.getBaseColorTexture(), m.getMetallicRoughnessTexture(), m.getOcclusionTexture(), m.getEmissiveTexture(), m.getNormalTexture(), ...m.listExtensions().flatMap((e) => (e.getSheenColorTexture ? [e.getSheenColorTexture()] : []))].filter(Boolean);
    for (const t of T) { if (!uses.has(t)) uses.set(t, new Set()); uses.get(t).add(m); }
  }
  for (const t of root.listTextures()) {
    if (t.getMimeType() !== 'image/png' || alpha.has(t)) continue;
    const { rgb, w: W, h: H } = decodePng(Buffer.from(t.getImage())), mats = uses.get(t) || new Set(), key = `${W}x${H}|${[...mats].map((m) => m.getName()).join()}`;
    if (!memo.has(key)) {
      const uvs = [];
      for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (mats.has(p.getMaterial()) && p.getAttribute('TEXCOORD_0')) uvs.push({ uv: p.getAttribute('TEXCOORD_0').getArray(), idx: p.getIndices().getArray() });
      memo.set(key, uvs.length ? coverage(uvs, W, H) : null);
    }
    const on = memo.get(key), px = Uint8Array.from(rgb, (v) => Math.round(v * 255)); if (on) spreadPatches(px, on, W, H);
    // (a normal map shows its blocks as facets in the light: a little less squeezing)
    const jpg = encodeJpeg(px, W, H, normal.has(t) ? Math.min(95, quality + 4) : quality);
    out.push({ texture: t.getName(), png: Math.round(t.getImage().byteLength / 1024), jpeg: Math.round(jpg.byteLength / 1024) });
    t.setImage(new Uint8Array(jpg)).setMimeType('image/jpeg').setURI(t.getURI().replace(/\.png$/i, '.jpg'));
  }
  return out;
}
