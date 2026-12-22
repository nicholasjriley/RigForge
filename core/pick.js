// What is at a point on the model (the viewer's edit mode clicks the bind pose): the closest LOD0 surface, then the
// solid it belongs to (a merged part's pieces, build.js mergeByBone) or the flesh shape that owns it. Returns what an
// edit needs: the solid/shape record, its bone, colour, its primitive when it is still a single one (so size and
// radius can be edited), and its bounding box.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { r4 } from './math.js';

function bvhOf(built, p) {
  built._pick ||= new Map();
  if (!built._pick.has(p)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.indices), 1)); // (a copy: MeshBVH reorders its index)
    built._pick.set(p, new MeshBVH(g));
  }
  return built._pick.get(p);
}
const box = (P, v0, nv) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = v0 * 3; i < (v0 + nv) * 3; i++) { const k = i % 3; lo[k] = Math.min(lo[k], P[i]); hi[k] = Math.max(hi[k], P[i]); }
  return [lo.map(r4), hi.map(r4)];
};
// one solid of a built part: its record and where it is
function describeSolid(state, p, piece, out) {
  const name = piece ? piece.name : p.name, s = state.solids.find((x) => x.name === name);
  if (!s) return { ...out, kind: 'part', name: p.name, bbox: box(p.positions, 0, p.positions.length / 3) };
  const prim = s.csg?.prim || null;
  return { ...out, kind: 'solid', name, bone: s.bone || null, color: s.color || null, material: s.material || null,
    prim: prim ? { ...prim } : null, editable: !!prim && !prim.pose, booleaned: !prim,
    bbox: piece ? box(p.positions, piece.v0, piece.nv) : box(p.positions, 0, p.positions.length / 3) };
}

// point: [x,y,z] in model space (bind pose). part: optional part name to look in first (the mesh the viewer hit).
// name: a solid's name instead of a point (follow a selection after an edit moved or resized it).
export function pickAt(state, built, point, { part = null, name = null } = {}) {
  if (name) {
    for (const p of built.parts) {
      const piece = p.pieces?.find((r) => r.name === name) || null;
      if (piece || (p.kind === 'solid' && p.name === name)) return describeSolid(state, p, piece, { part: p.name });
    }
    return null;
  }
  const q = new THREE.Vector3(...point), hit = {};
  let best = null;
  const cands = part ? built.parts.filter((p) => p.name === part) : [];
  for (const p of cands.length ? cands : built.parts) {
    const bvh = bvhOf(built, p);
    bvh.closestPointToPoint(q, hit);
    if (!best || hit.distance < best.d) best = { d: hit.distance, p, face: hit.faceIndex, bvh };
  }
  if (!best) return null;
  const { p } = best, v = best.bvh.geometry.index.array[best.face * 3];
  const out = { part: p.name, distance: r4(best.d), point: point.map(r4) };
  if (p.kind === 'solid') return describeSolid(state, p, p.pieces?.find((r) => v >= r.v0 && v < r.v0 + r.nv) || null, out);
  // flesh: the shape whose field is lowest here (the surface is the field's zero set, so the owner is nearest 0)
  const shapes = (p.sdfShapes || []).filter((s) => s.mode !== 'subtract' && s.mode !== 'paint' && s.f);
  let own = null;
  for (const s of shapes) { const d = s.f(point); if (!own || d < own.d) own = { d, s }; }
  const rec = own && state.shapes.find((x) => x.id === own.s.id);
  if (!rec) return { ...out, kind: 'part', name: p.name };
  return { ...out, kind: 'shape', name: rec.id, bone: rec.bone || null, color: rec.color || null, shapeKind: rec.kind, group: rec.group || 'body' };
}
