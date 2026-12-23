// For the tests: a built model in a pose, and what a straight look at it meets first.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Forge } from '../core/forge.js';
import { resolveBones } from '../core/build.js';
import { clipSampler, worldPose } from '../core/anim.js';

const M = (w) => new THREE.Matrix4().compose(new THREE.Vector3(...w.p), new THREE.Quaternion(...w.q), new THREE.Vector3(...(w.s || [1, 1, 1])));
// {parts, bones, at(clip, t)}: at() gives every part's points with the skeleton in that pose ({} without a clip: rest)
export async function posed(ops) {
  const f = new Forge('seen_t', { ops }), b = await f.build(), { bones } = resolveBones(f.state), rest = worldPose(bones, {}), inv = bones.map((x) => M(rest.get(x.name)).invert());
  return { parts: b.parts, bones, clips: f.state.clips.map((c) => c.name), at(clip, t = 0) {
    const W = worldPose(bones, clip ? clipSampler(f.state.clips.find((c) => c.name === clip), bones).fn(t) : {}), mats = bones.map((x, i) => M(W.get(x.name)).multiply(inv[i]));
    return b.parts.map((p) => { const out = new Float32Array(p.positions.length), v = new THREE.Vector3(), a = new THREE.Vector3(); for (let i = 0; i < out.length / 3; i++) { a.set(0, 0, 0); for (let j = 0; j < 4; j++) { const w = p.weights[i * 4 + j]; if (w) a.addScaledVector(v.fromArray(p.positions, i * 3).applyMatrix4(mats[p.joints[i * 4 + j]]), w); } a.toArray(out, i * 3); } return { ...p, positions: out }; });
  } };
}
// look(from, dir): {part, back, d, point} of the first surface met (back: seen from its inside), or null
export function looker(parts, keep = () => true) {
  const pos = [], ix = [], who = []; let off = 0;
  for (const p of parts) { for (const v of p.positions) pos.push(v); for (let t = 0; t < p.indices.length; t += 3) { const tri = [p.indices[t], p.indices[t + 1], p.indices[t + 2]]; if (!keep(p, tri)) continue; ix.push(...tri.map((i) => i + off)); who.push(p.name); } off += p.positions.length / 3; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(ix);
  const bvh = new MeshBVH(g, { indirect: true }), ray = new THREE.Ray();
  return (from, dir) => { ray.origin.set(...from); ray.direction.set(...dir).normalize(); const h = bvh.raycastFirst(ray, THREE.DoubleSide); return h ? { part: who[h.faceIndex], back: h.face.normal.dot(ray.direction) > 0, d: h.distance, point: h.point.toArray() } : null; };
}
