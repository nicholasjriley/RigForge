// Soft movement worked out while the model plays: for a GLB made with add_person {soft: {..., live: true}} (or any whose scene
// extras hold `soft`). The other way, soft without live, is baked into the clips and needs nothing here.
//
//   import { softBody } from './soft.js';
//   const soft = softBody(gltf);            // null when the GLB carries no live soft movement
//   soft.strength = 0;                      // it starts OFF; 1 = as the model asks, 0.5 = half of it
//   each frame:  mixer.update(dt); soft.update(dt);
//
// Same springs as core/springs.js: a bone's tip is pulled toward where the animation puts it, keeps its length and its
// limit, and only the share `amount x strength` of the swing is shown. No collisions: limits are small instead.
import { Quaternion, Vector3 } from 'three';

const MAX_DT = 1 / 15, STEP = 1 / 240;
export function softBody(gltf, { strength = 0, force = false } = {}) {
  const scene = gltf.scene || gltf, find = (o) => o.userData?.soft || o.children.map((c) => c.userData?.soft).find(Boolean), cfg = find(scene); if (!cfg?.bones?.length || (!cfg.live && !force)) return null;
  const by = new Map(); scene.traverse((o) => { by.set(o.userData?.name || o.name, o); if (!by.has(o.name)) by.set(o.name, o); });
  const clean = (n) => n.replace(/\s/g, '_').replace(/[[\].:/]/g, ''); // (GLTFLoader takes dots out of node names)
  const S = cfg.bones.map((b) => { const node = by.get(b.name) || by.get(clean(b.name)); return node && { node, tip: new Vector3(...b.tip), w: 2 * Math.PI * 0.5 * 12 ** b.stiffness, z: b.damping, lim: (b.limit * Math.PI) / 180, amount: b.amount, base: node.quaternion.clone(), wrote: node.quaternion.clone(), x: null, v: new Vector3(), was: new Vector3(), from: new Vector3() }; }).filter(Boolean);
  const depth = (o) => { let d = 0; for (let p = o; p; p = p.parent) d++; return d; }; S.sort((a, b) => depth(a.node) - depth(b.node)); // (parents first)
  const q = new Quaternion(), pq = new Quaternion(), swing = new Quaternion(), one = new Quaternion(), aim = new Vector3(), head = new Vector3(), want = new Vector3(), c = new Vector3(), d = new Vector3(), a = new Vector3(), scl = new Vector3(), vd = new Vector3(), old = new Vector3();
  const me = {
    strength, bones: S.map((s) => s.node.name),
    reset() { for (const s of S) s.x = null; }, // (after a jump: a teleport, a clip cut)
    update(dt) {
      // take our own turn off again: a bone no clip keys would otherwise keep it, and add the next on top
      for (const s of S) { if (s.node.quaternion.equals(s.wrote)) s.node.quaternion.copy(s.base); else s.base.copy(s.node.quaternion); }
      if (!me.strength) { for (const s of S) { s.wrote.copy(s.base); s.x = null; } return; }
      scene.updateWorldMatrix(true, true);
      // where the ANIMATION has every tip, before any spring moves its parent
      for (const s of S) { s.node.matrixWorld.decompose(head, q, scl); s.goalQ = (s.goalQ || new Quaternion()).copy(q); s.goal = (s.goal || new Vector3()).copy(s.tip).multiply(scl).applyQuaternion(q).add(head); }
      const h = Math.min(dt, MAX_DT), n = Math.max(1, Math.ceil(h / STEP)), k = h / n;
      for (const s of S) {
        s.node.parent.updateWorldMatrix(true, false); s.node.parent.matrixWorld.decompose(a, pq, scl); head.copy(s.node.position).applyMatrix4(s.node.parent.matrixWorld); // (the parent may have swung)
        aim.copy(s.tip).multiply(scl).applyQuaternion(s.goalQ); const L = aim.length(); want.copy(aim).normalize();
        if (!s.x || dt > 0.25) { s.x = s.goal.clone(); s.v.set(0, 0, 0); s.was.copy(s.goal); }
        vd.copy(s.goal).sub(s.was).divideScalar(h || 1); old.copy(s.was);
        for (let i = 1; i <= n && h > 0; i++) {
          c.copy(old).lerp(s.goal, i / n); // (the goal glides from the last frame's place to this one's)
          d.copy(s.x); a.copy(c).sub(s.x).multiplyScalar(s.w * s.w).addScaledVector(vd.clone().sub(s.v), 2 * s.z * s.w); s.v.addScaledVector(a, k); s.x.addScaledVector(s.v, k);
        }
        s.was.copy(s.goal);
        // its length and its limit, once a frame
        d.copy(s.x).sub(head).normalize(); const ang = d.angleTo(want); if (ang > s.lim) d.lerp(want, 1 - s.lim / ang).normalize(); a.copy(d).multiplyScalar(L).add(head); if (a.distanceTo(s.x) > 0.25 * L) s.v.multiplyScalar(0.5); s.x.copy(a);
        swing.setFromUnitVectors(want, d); q.copy(one).slerp(swing, Math.min(1, s.amount * me.strength)).multiply(s.goalQ);
        s.node.quaternion.copy(pq.invert().multiply(q)); s.wrote.copy(s.node.quaternion); s.node.updateWorldMatrix(false, false);
      }
    },
  };
  return me;
}
